"""Everyday places for "What's nearby": python -m pipeline.nearby [nyc | county code ...]   (none: New York and every county)

Grocery stores, pharmacies, schools, parks and so on from OpenStreetMap, each kind in a list of its own, so that the nearest one is found
far beyond the squares on screen. Writes us/<code>.near.json.gz, and public-data/nyc/near.json.gz for New York:
{"updated": date of the map, "kinds": {kind: [[x, y, name], ...]}} in whole metres from the county's origin, name "" when the map has none.
A county also holds the places just outside that are the nearest to some spot inside it. Those end with the code of their own county.
A park ends with its outline instead of being one point, because its middle can be far from its gate: [x, y, name, county or 0, [x, y, step, ...]].
Names and kinds only, nothing about people. Reads the whole US map file once, which takes a few minutes, and keeps what it found in raw/."""

import collections
import glob
import gzip
import json
import math
import os
import re
import subprocess
import sys
import time

import numpy as np
import osmium

from . import records, tiles
from .geo import Projection

SOURCE, FOUND = "raw/bulk/osm/us.osm.pbf", "raw/near.osm.pbf"
US, TOWN = "us", "public-data/nyc"
WANTED = (
    "nwr/shop=supermarket,grocery,wholesale,chemist",
    "nwr/amenity=restaurant,cafe,pharmacy,school,kindergarten,childcare,doctors,clinic,hospital,gym,bus_station",
    "nwr/healthcare=hospital,doctor,clinic,pharmacy",
    "nwr/leisure=park,playground,fitness_centre",
    "nwr/highway=bus_stop",
    "nwr/railway=station,halt,tram_stop",
)
# kind: metres within which two of the same name are one place, mapped twice
KINDS = {
    "grocery": 150,
    "pharmacy": 150,
    "cafe": 60,
    "restaurant": 60,
    "gym": 100,
    "park": 0,
    "playground": 30,
    "school": 400,
    "daycare": 150,
    "doctor": 100,
    "hospital": 600,
    "train": 300,
    "bus": 15,
}
NAMELESS = ("playground", "park", "bus")  # what is useful without a name. A nameless shop is often one that closed
PARK, OUTLINE = 1500, 24  # m2 a park without a name must have, and points its outline may have
REACH, DENSE, BEST = (
    40_000,
    4000,
    4,
)  # metres to look past the border at first, spots tried in a county, places kept for each


def kind_of(t):
    """The kind of place these tags describe, or None."""
    amenity, leisure, rail, health = (t.get(k) for k in ("amenity", "leisure", "railway", "healthcare"))
    if (
        t.get("access") in ("private", "no")
        or "historical" in t.get("name", "").lower()
        or t.get("disused") == "yes"
        or t.get("abandoned") == "yes"
    ):
        return None
    if t.get("shop") in ("supermarket", "grocery", "wholesale"):
        return (
            None
            if t.get("shop") == "wholesale" and not re.search(r"costco|sam's|bj's", t.get("name", "").lower())
            else "grocery"
        )
    if amenity == "hospital" or health == "hospital":
        return "hospital"
    if amenity in ("doctors", "clinic") or health in ("doctor", "clinic"):
        return "doctor"
    # Mappers often call a CVS or Walgreens a chemist, which elsewhere is a shop without a pharmacist.
    if (
        amenity == "pharmacy"
        or health == "pharmacy"
        or t.get("shop") == "chemist"
        and re.search(r"cvs|walgreens|rite aid|duane reade|pharmac|drug", t.get("name", "").lower())
    ):
        return "pharmacy"
    if amenity in ("kindergarten", "childcare"):
        return "daycare"
    if amenity in ("restaurant", "cafe", "school"):
        return amenity
    if leisure in ("park", "playground"):
        return leisure
    if leisure == "fitness_centre" or amenity == "gym":
        return "gym"
    if rail in ("station", "halt", "tram_stop") and t.get("usage") != "tourism" and t.get("station") != "miniature":
        return "train"
    if t.get("highway") == "bus_stop" or amenity == "bus_station":
        return "bus"
    return None


def simpler(ring, most=OUTLINE):
    """The outline with at most this many points, dropping those that matter least (the corner with the smallest triangle)."""
    p = [tuple(q) for q in (ring[:-1] if tuple(ring[0]) == tuple(ring[-1]) else ring)]
    if len(p) > 400:
        p = p[:: len(p) // 400 + 1]
    while len(p) > max(3, most):
        n = len(p)
        size = [
            abs(
                (p[i][0] - p[i - 1][0]) * (p[(i + 1) % n][1] - p[i - 1][1])
                - (p[(i + 1) % n][0] - p[i - 1][0]) * (p[i][1] - p[i - 1][1])
            )
            for i in range(n)
        ]
        p.pop(size.index(min(size)))
    return p


def area(ring):
    """m2 of a ring of lon, lat."""
    k = 111_320 * math.cos(math.radians(ring[0][1]))
    x, y = [(a - ring[0][0]) * k for a, _ in ring], [(b - ring[0][1]) * 110_950 for _, b in ring]
    return abs(sum(x[i - 1] * y[i] - x[i] * y[i - 1] for i in range(len(x)))) / 2


def read(path):
    """{kind: [(lon, lat, name, outline or None), ...]} from a map file that holds little else."""
    out = {k: [] for k in KINDS}

    def add(kind, lon, lat, name, ring=None):
        if name or kind in NAMELESS:
            out[kind].append((lon, lat, name, ring))

    for o in osmium.FileProcessor(path).with_areas():
        if not o.tags or o.is_way() and o.is_closed() and o.tags.get("area") != "no" or o.is_relation():
            continue  # closed ways and relations come again, as areas
        kind = kind_of(tags := dict(o.tags))
        if not kind:
            continue
        name = " ".join(tags.get("name", "").split())
        if o.is_node():
            add(kind, o.location.lon, o.location.lat, name)
        elif o.is_area():
            rings = [[(n.lon, n.lat) for n in r if n.location.valid()] for r in o.outer_rings()]
            rings = sorted((r for r in rings if len(r) > 3), key=area, reverse=True)
            if not rings:
                continue
            for ring in rings[:3] if kind == "park" else rings[:1]:
                if kind == "park" and not name and area(ring) < PARK:
                    continue
                lons, lats = zip(*ring)
                add(
                    kind,
                    (min(lons) + max(lons)) / 2,
                    (min(lats) + max(lats)) / 2,
                    name,
                    simpler(ring) if kind == "park" else None,
                )
        elif o.is_way():
            at = [(n.lon, n.lat) for n in o.nodes if n.location.valid()]
            if at:
                add(kind, *at[len(at) // 2], name)
    return {k: once(v, KINDS[k]) for k, v in out.items()}


def once(places, near):
    """Without the second of two places with one name, such as a school and its grounds, or of one that has a name and one without."""
    if not near:
        return places
    kept, cells, cell = [], collections.defaultdict(list), near / 111_000 * 1.5
    for p in sorted(places, key=lambda p: not p[2]):  # those with a name first
        key, i, j = re.sub(r"\W", "", p[2].lower()), int(p[0] // cell), int(p[1] // cell)
        k = math.cos(math.radians(p[1]))
        if any(
            (key == q or not key) and math.hypot((p[0] - a) * k, p[1] - b) * 111_000 < near
            for u in (i - 1, i, i + 1)
            for v in (j - 1, j, j + 1)
            for a, b, q in cells[u, v]
        ):
            continue
        cells[i, j].append((p[0], p[1], key))
        kept.append(p)
    return kept


def inside(rings, lon, lat):
    """Which of these points lie in the rings. Arrays; holes work because every ring turns the answer around."""
    hit = np.zeros(len(lon), bool)
    for ring in rings:
        a = np.asarray(ring, float)
        for (x0, y0), (x1, y1) in zip(a, np.roll(a, -1, 0)):
            if y0 != y1:
                up = (lat < y0) != (lat < y1)
                hit ^= up & (lon < (x1 - x0) * (lat - y0) / (y1 - y0) + x0)
    return hit


class Places:
    """Everything that was found, and which county each place is in."""

    def __init__(self, found, counties):
        self.found = found
        self.at = {k: np.array([p[:2] for p in v], float).reshape(-1, 2) for k, v in found.items()}
        self.code = {k: np.full(len(v), "", "U5") for k, v in found.items()}
        self.rings = {c: [r for poly in d["polygons"] for r in poly] for c, d in counties.items()}
        for c, rings in self.rings.items():
            box = np.concatenate([np.asarray(r, float) for r in rings])
            (x0, y0), (x1, y1) = box.min(0), box.max(0)
            for k, at in self.at.items():
                near = np.flatnonzero(
                    (at[:, 0] >= x0) & (at[:, 0] <= x1) & (at[:, 1] >= y0) & (at[:, 1] <= y1) & (self.code[k] == "")
                )
                if len(near):
                    self.code[k][near[inside(rings, *at[near].T)]] = c

    def of(self, code, projection, updated):
        """The file of one county."""
        rings = self.rings[code]
        box = np.concatenate([np.asarray(r, float) for r in rings])
        low, high = box.min(0), box.max(0)
        k = math.cos(math.radians((low[1] + high[1]) / 2)) * 111_320
        step = max(1000, math.sqrt((high[0] - low[0]) * k * (high[1] - low[1]) * 110_950 / DENSE))
        lon, lat = np.meshgrid(
            np.arange(low[0], high[0] + step / k, step / k), np.arange(low[1], high[1] + step / 110_950, step / 110_950)
        )
        spots = np.stack([lon.ravel(), lat.ravel()], 1)
        within = inside(rings, *spots.T)
        edge = box[:: len(box) // 800 + 1]  # the border itself, where the next county matters most
        spots = np.concatenate([spots[within], edge])
        out = {}
        for kind, at in self.at.items():
            mine = np.flatnonzero(self.code[kind] == code)
            keep = {int(i): 0 for i in mine}
            for reach in (REACH, REACH * 5):
                near = np.flatnonzero(
                    (np.abs(at[:, 0] - (low[0] + high[0]) / 2) * k < (high[0] - low[0]) * k / 2 + reach)
                    & (np.abs(at[:, 1] - (low[1] + high[1]) / 2) * 110_950 < (high[1] - low[1]) * 110_950 / 2 + reach)
                )
                if len(near) >= BEST:
                    break
            if len(near):
                for part in np.array_split(spots, len(spots) // 500 + 1):
                    d = ((part[:, None] - at[near][None]) * (k, 110_950)) ** 2
                    for i in np.unique(np.argpartition(d.sum(2), min(BEST, len(near)) - 1, 1)[:, :BEST]):
                        keep.setdefault(int(near[i]), str(self.code[kind][near[i]]))
            rows = []
            for i, other in keep.items():
                x0, y0, name, ring = self.found[kind][i]
                x, y = (round(v) for v in projection.to_local(y0, x0))
                row = [x, y, name]
                if kind == "park":
                    row += [other or 0]
                    if ring:
                        p = [tuple(round(v) for v in projection.to_local(b, a)) for a, b in ring]
                        row.append([*p[0], *(v for q, r in zip(p, p[1:]) for v in (r[0] - q[0], r[1] - q[1]))])
                elif other:
                    row.append(other)
                rows.append(row)
            out[kind] = sorted(rows, key=lambda r: (r[0], r[1], r[2]))
        return {"updated": updated, "kinds": out}


def collect(source=SOURCE, found=FOUND):
    """The few kinds we want, out of the large file. Kept, because reading it takes minutes."""
    if not os.path.exists(found) or os.path.getmtime(found) < os.path.getmtime(source):
        subprocess.run(
            ["osmium", "tags-filter", "--no-progress", "-O", source, *WANTED, "-o", found + ".part.osm.pbf"], check=True
        )
        os.replace(found + ".part.osm.pbf", found)
    stamp = subprocess.run(
        ["osmium", "fileinfo", "-g", "header.option.osmosis_replication_timestamp", source],
        capture_output=True,
        text=True,
    ).stdout.strip()
    return found, stamp[:10] or time.strftime("%Y-%m-%d", time.gmtime(os.path.getmtime(source)))


def main(names, us=US, out=None, source=SOURCE, found=FOUND):
    start = time.time()
    with open("raw/us/counties.json") as f:
        counties = json.load(f)
    path, updated = collect(source, found)
    places = Places(read(path), counties)
    print({k: len(v) for k, v in places.found.items()}, f"{time.time() - start:.0f} s", flush=True)
    names, total = names or ["nyc", *sorted(os.path.basename(p)[:5] for p in glob.glob(f"{us}/?????.json.gz"))], []
    os.makedirs(out or us, exist_ok=True)
    for n, name in enumerate(names, 1):
        town = name == "nyc"
        with gzip.open(f"{TOWN}/index.json.gz" if town else f"{us}/{name}.json.gz") as f:
            origin = json.load(f)["origin"]
        data = places.of("36061" if town else name, Projection(*origin), updated)
        total.append(tiles.write_json(f"{TOWN}/near.json.gz" if town else f"{out or us}/{name}.near.json.gz", data))
        if len(names) < 20 or n % 200 == 0 or n == len(names):
            print(
                f"{n} of {len(names)}: {name}, {total[-1] / 1e3:.0f} KB; {sum(total) / 1e6:.1f} MB in all, {time.time() - start:.0f} s",
                flush=True,
            )


if __name__ == "__main__":
    with records.job("near", newest=lambda files: records.inside(files[:1], lambda d: d["updated"])):
        main(sys.argv[1:])
