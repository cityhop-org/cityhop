"""What the county's tax records say about each home: value, year built, bedrooms and outside wall and street address.

Only those columns are requested; owners' names are in the same public tables and are never downloaded."""

import collections
import json
import os
import statistics
import urllib.parse
from dataclasses import dataclass

from . import sources
from .buildings import TOWNHOUSES
from .measured import CELL, inside

# The county does not publish a key. These follow the usual codes of its tax software and fit homes we could check.
WALLS = {"1": "siding", "2": "brick", "3": "brick and siding", "4": "block", "5": "stucco", "6": "vinyl", "7": "stone"}
MARKET = 2.5  # Georgia taxes homes on 40% of their market value


@dataclass
class Home:
    x: float
    y: float
    value: int  # dollars
    year: int
    beds: int
    wall: int
    address: str = ""
    units: int = 1  # more than one: a condo building, and value is the middle one


def rows(raw, name, layer, fields, elements, shapes):
    """Every record in the town's box, page by page, kept in raw/."""
    path = f"{raw}/{name}.json"
    if not os.path.exists(path):
        points = [p for e in elements if e["type"] == "way" for p in e.get("geometry", [])]
        lats, lons = [p["lat"] for p in points], [p["lon"] for p in points]
        found = []
        while True:
            page = json.loads(
                sources.download(
                    f"{layer}/query?"
                    + urllib.parse.urlencode(
                        {
                            "where": "CNTASSDVAL > 0",
                            "geometry": f"{min(lons)},{min(lats)},{max(lons)},{max(lats)}",
                            "geometryType": "esriGeometryEnvelope",
                            "inSR": 4326,
                            "outSR": 4326,
                            "outFields": ",".join(fields),
                            "returnGeometry": str(shapes).lower(),
                            "geometryPrecision": 6,
                            "maxAllowableOffset": 0.000005,
                            "orderByFields": fields[0],
                            "resultOffset": len(found),
                            "resultRecordCount": 2000,
                            "f": "json",
                        }
                    )
                )
            )
            if "features" not in page:
                raise RuntimeError(f"{name}: {page}")
            found += page["features"]
            if not page["features"] or not page.get("exceededTransferLimit"):
                break
        with open(path, "w") as f:
            json.dump(found, f)
    with open(path) as f:
        return json.load(f)


def read(records, newest, projection):
    """[(ring, Home)] for parcels with a home on them. newest: {parcel id: assessed value} from the later table."""
    out = []
    for r in records:
        a, rings = r["attributes"], (r.get("geometry") or {}).get("rings")
        if not rings or not a.get("YRBLT"):
            continue
        ring = [projection.to_local(lat, lon) for lon, lat in max(rings, key=len)[:-1]]
        x, y = zip(*ring)
        value = newest.get(a["PARCELID"], a["CNTASSDVAL"]) * MARKET
        wall = str(a.get("EXTWALL") or "")
        out.append(
            (
                ring,
                Home(
                    (min(x) + max(x)) / 2,
                    (min(y) + max(y)) / 2,
                    round(value),
                    int(a["YRBLT"]),
                    int(a.get("RMBED") or 0),
                    int(wall) if wall in WALLS else 0,
                    " ".join((a.get("SITEADDRESS") or "").split()).title(),
                ),
            )
        )
    return out


def match(buildings, parcels):
    """({building id: wall code}, homes placed on their buildings)."""
    cells = collections.defaultdict(list)
    for ring, home in parcels:
        xs, ys = zip(*ring)
        for cx in range(int(min(xs) // CELL), int(max(xs) // CELL) + 1):
            for cy in range(int(min(ys) // CELL), int(max(ys) // CELL) + 1):
                cells[cx, cy].append((ring, home))
    walls, homes, taken = {}, [], set()
    for b in sorted(buildings, key=lambda b: -b.area):  # the house before its shed
        cx, cy = int(b.centre[0] // CELL), int(b.centre[1] // CELL)
        near = {id(h): (r, h) for dx in (-1, 0, 1) for dy in (-1, 0, 1) for r, h in cells[cx + dx, cy + dy]}.values()
        if b.kind == TOWNHOUSES:
            here = [h for r, h in near if inside((h.x, h.y), b.ring) or any(inside(p, b.ring) for p in r)]
        else:
            here = [h for r, h in near if inside(b.centre, r) or inside((h.x, h.y), b.ring)]
        here = [h for h in here if id(h) not in taken]
        if not here or b.area < 45:
            continue
        taken.update(map(id, here))
        code = collections.Counter(h.wall for h in here if h.wall).most_common(1)
        if code:
            walls[b.id] = code[0][0]
        if b.kind == TOWNHOUSES:
            homes += here
        elif len(here) == 1:
            here[0].x, here[0].y = b.centre
            homes += here
        else:
            homes.append(
                Home(
                    *b.centre,
                    round(statistics.median(h.value for h in here)),
                    here[0].year,
                    0,
                    0,
                    here[0].address,
                    len(here),
                )
            )
    return walls, homes


def load(raw, elements, config, projection):
    parcels = rows(
        raw,
        "homes",
        config["records"],
        ["OBJECTID", "PARCELID", "CNTASSDVAL", "YRBLT", "RMBED", "EXTWALL", "SITEADDRESS"],
        elements,
        True,
    )
    latest = rows(raw, "values", config["values"], ["FID", "PARCELID", "CNTASSDVAL"], elements, False)
    return read(parcels, {r["attributes"]["PARCELID"]: r["attributes"]["CNTASSDVAL"] for r in latest}, projection)


def read_open(records, projection):
    """Like read, from the county's Parcels table alone. That one is CC BY 4.0, so these may be published.
    It has the county's market value and the street address, but no year, bedrooms or walls."""
    out = []
    for r in records:
        a, rings = r["attributes"], (r.get("geometry") or {}).get("rings")
        value = a.get("TOTAPR1") or (a.get("CNTASSDVAL") or 0) * MARKET
        if not rings or not value or not (a.get("CLASSDSCRP") or "").startswith("R"):  # R: residential
            continue
        ring = [projection.to_local(lat, lon) for lon, lat in max(rings, key=len)[:-1]]
        x, y = zip(*ring)
        out.append(
            (
                ring,
                Home(
                    (min(x) + max(x)) / 2,
                    (min(y) + max(y)) / 2,
                    round(value),
                    0,
                    0,
                    0,
                    " ".join((a.get("SITEADDRES") or "").split()).title(),
                ),
            )
        )
    return out


def load_open(raw, elements, config, projection):
    fields = ["FID", "TOTAPR1", "CNTASSDVAL", "CLASSDSCRP", "SITEADDRES"]
    return read_open(rows(raw, "parcels_open", config["values"], fields, elements, True), projection)
