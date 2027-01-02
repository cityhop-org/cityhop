"""Sea, lakes, rivers and beaches: python -m pipeline.water [county code ...]   (no codes: every finished county, then New York)

Water comes from the Census AREAWATER files, one per county, public domain. They hold whole coasts and large lakes, which
OpenStreetMap stores as relations that the map build does not read. But the Census leaves out most water that people made: ponds in parks,
the lake before a hotel, large pools. Those come from OpenStreetMap, where the Census has nothing. So do beaches and fountains.

Writes us/<code>.water.json.gz: {"squares": {"i_j": [[kind, ring, ring, ...], ...]}} with kind 0 water, 1 sand, 2 sea, 3 fountains, and
rings as whole metres from the square's south-west corner. A point inside an odd number of rings is in the shape, so islands are simply more
rings. The one ring of kind 3 is no outline: each of its points is a jet of water, and they have one decimal."""

import functools
import gzip
import io
import json
import os
import subprocess
import sys
import zipfile
from concurrent.futures import ProcessPoolExecutor

import numpy as np
import osmium
import shapefile

from . import around, records, sources, tiles
from .geo import TILE, Projection, signed_area, tile_of
from .minimap import simplify

RAW, OUT = "raw/us", "us"
YEAR = 2024
BEACHES = f"{RAW}/water/beaches.jsonl"
WATER, SAND, SEA, JETS = 0, 1, 2, 3
LEAST = 300  # square metres. Home pools are smaller: thousands of them, in a file that the first picture waits for
ROUND = 1.5  # metres that a shore may be off: the game draws water in spots of 2
SHARE = 0.3  # of a water on the map that the Census has too. Then it is the same one, and the Census knows its islands
DRY = {"detention", "infiltration", "dry"}  # basins that only fill up after rain
NO_JET = {
    "bubbler",
    "drinking",
    "bottle_refill",
    "stone_block",
    "splash_pad",
}  # called fountains, without water to look at
NOT_WATER = {"H2025", "H2081"}  # swamps and glaciers
TOWNS = (("raw/nyc", "web/data/nyc", ["36061", "36047", "36081", "36005", "34017", "34003"]),)
TIDAL = {
    "Hudson Riv",
    "East Riv",
    "Harlem Riv",
    "Upper New York Bay",
    "New York Bay",
    "Wallabout Bay",
    "Morris Canal Basin",
}  # around Manhattan, drawn as sea: it goes on past the last square
CREEK = "H3010"  # streams and canals. Around Manhattan all of them rise and fall with the sea, and some have no name


def areas(code, tidal=()):
    """[(is sea, [ring of (lon, lat), ...])] of a county."""
    path = f"{RAW}/water/{code}.zip"
    if not os.path.exists(path):
        os.makedirs(f"{RAW}/water", exist_ok=True)
        data = sources.download(
            f"https://www2.census.gov/geo/tiger/TIGER{YEAR}/AREAWATER/tl_{YEAR}_{code}_areawater.zip"
        )
        zipfile.ZipFile(io.BytesIO(data)).testzip()
        with open(path, "wb") as f:
            f.write(data)
    with zipfile.ZipFile(path) as z:
        parts = {
            n.rsplit(".", 1)[1]: io.BytesIO(z.read(n)) for n in z.namelist() if n.endswith((".shp", ".dbf", ".shx"))
        }
    out = []
    for item in shapefile.Reader(**parts).iterShapeRecords():
        kind = item.record["MTFCC"]
        if kind not in NOT_WATER:
            starts = [*item.shape.parts, len(item.shape.points)]
            out.append(
                (
                    kind == "H2053" or bool(tidal) and (kind == CREEK or item.record["FULLNAME"] in tidal),
                    [item.shape.points[a:b] for a, b in zip(starts, starts[1:])],
                )
            )
    return out


def beaches():
    """[(box, [ring of (lon, lat), ...])] for the whole US. Most large beaches are relations, which the county files leave out,
    so they come from the original file once: several minutes the first time."""
    if not os.path.exists(BEACHES):
        some = BEACHES.replace(".jsonl", ".osm.pbf")
        subprocess.run(
            ["osmium", "tags-filter", "--no-progress", "-O", "-o", some, "raw/bulk/osm/us.osm.pbf", "wr/natural=beach"],
            check=True,
        )
        subprocess.run(
            [
                "osmium",
                "export",
                "--no-progress",
                "-O",
                "-f",
                "geojsonseq",
                "-x",
                "print_record_separator=false",
                "--geometry-types=polygon",
                "-o",
                BEACHES,
                some,
            ],
            check=True,
        )
    out = []
    with open(BEACHES) as f:
        for line in f:
            shape = json.loads(line)["geometry"]
            for rings in shape["coordinates"] if shape["type"] == "MultiPolygon" else [shape["coordinates"]]:
                xs, ys = zip(*rings[0])
                out.append(((min(xs), min(ys), max(xs), max(ys)), rings))
    return out


@functools.cache
def all_beaches():
    return beaches()


def clip(ring, axis, low, high):
    """The part of a ring between two lines across one axis (Sutherland and Hodgman)."""
    for limit, keep in ((low, lambda v: v >= low), (high, lambda v: v <= high)):
        out = []
        for a, b in zip([ring[-1], *ring[:-1]], ring):
            if keep(a[axis]) != keep(b[axis]):
                t = (limit - a[axis]) / (b[axis] - a[axis])
                out.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
            if keep(b[axis]):
                out.append(b)
        ring = out
        if len(ring) < 3:
            return []
    return ring


def by_square(rings, wanted):
    """{square: [flat ring, ...]} for one shape, only for squares we have."""
    out = {}
    for ring in rings:
        xs = [p[0] for p in ring]
        for i in range(int(min(xs) // TILE), int(max(xs) // TILE) + 1):
            if i not in wanted:
                continue
            column = clip(ring, 0, i * TILE, (i + 1) * TILE)
            if not column:
                continue
            ys = [p[1] for p in column]
            for j in range(int(min(ys) // TILE), int(max(ys) // TILE) + 1):
                if j in wanted[i]:
                    flat = []
                    for x, y in clip(column, 1, j * TILE, (j + 1) * TILE):
                        p = [round(x - i * TILE), round(y - j * TILE)]
                        if flat[-2:] != p:
                            flat += p
                    if len(flat) >= 6:
                        out.setdefault((i, j), []).append(flat)
    return out


def is_wet(tags):
    """Whether an outline on the map is water all year round, under the open sky. In a desert most basins are dry."""
    if tags.get("intermittent") == "yes" or tags.get("seasonal", "no") != "no" or tags.get("basin") in DRY:
        return False
    if {tags.get("indoor"), tags.get("covered"), tags.get("tunnel")} & {"yes", "culvert"}:
        return False
    return (
        tags.get("natural") == "water"
        or tags.get("landuse") == "reservoir"
        or tags.get("leisure") == "swimming_pool"
        or (tags.get("amenity") == "fountain" and tags.get("fountain") not in NO_JET)
    )


def mapped(code):
    """([ring of (lon, lat), ...] of every water on the map of a county, [(lon, lat), ...] of every jet of a fountain)."""
    path = f"{RAW}/counties/{code}.osm.pbf"
    rings, jets, basins = [], [], []
    if not os.path.exists(path):
        return rings, jets
    found = osmium.FileProcessor(path).with_locations()
    for o in found.with_filter(osmium.filter.KeyFilter("natural", "landuse", "leisure", "amenity")):
        tags = dict(o.tags)
        fountain = tags.get("amenity") == "fountain" and tags.get("fountain") not in NO_JET
        if o.is_node():
            if fountain and tags.get("indoor") != "yes":
                jets.append((o.location.lon, o.location.lat))
        elif o.is_way() and o.is_closed() and len(o.nodes) > 3 and is_wet(tags):
            if all(n.location.valid() for n in o.nodes):
                rings.append([(n.location.lon, n.location.lat) for n in o.nodes])
                if fountain:
                    basins.append(rings[-1])
    # A fountain that is drawn as a basin only has one jet, in its middle.
    some = np.array(jets, float).reshape(-1, 2)
    for ring in basins:
        if not around.inside(some, [np.array(ring, float)]).any():
            jets.append(tuple(np.mean(ring[:-1], axis=0)))
    return rings, jets


def missing(rings, known):
    """Those of the rings that are large enough and mostly lie outside the shapes we know. All in metres."""
    boxes = [(r := np.concatenate([np.array(p, float) for p in rings_]), r.min(0), r.max(0))[1:] for rings_ in known]
    low = np.array([b[0] for b in boxes]).reshape(-1, 2)
    high = np.array([b[1] for b in boxes]).reshape(-1, 2)
    out = []
    for ring in rings:
        if abs(signed_area(ring[:-1])) < LEAST:
            continue
        own = np.array(ring, float)
        a, b = own.min(0), own.max(0)
        spots = np.stack(np.meshgrid(*(np.linspace(a[k], b[k], 14)[1:-1] for k in (0, 1))), -1).reshape(-1, 2)
        spots = spots[around.inside(spots, [own])]
        if not len(spots):
            spots = own[:-1]
        wet = np.zeros(len(spots), bool)
        for n in np.flatnonzero((low < b).all(1) & (high > a).all(1)):
            wet |= around.inside(spots, [np.array([*p, p[0]], float) for p in known[n]])
        if wet.mean() <= SHARE:
            line = simplify(ring, ROUND)
            out.append(line if len(line) > 3 else ring)
    return out


def build(keys, projection, codes, tidal=()):
    wanted, squares = {}, {}
    for i, j in keys:
        wanted.setdefault(i, set()).add(j)
    local = lambda ring: [projection.to_local(lat, lon) for lon, lat in ring]
    (south, west), (north, east) = (
        projection.to_latlon(*(f(k[a] for k in keys) * TILE + m for a in (0, 1))) for f, m in ((min, 0), (max, TILE))
    )
    shapes = [
        (SAND, rings) for b, rings in all_beaches() if b[0] <= east and b[2] >= west and b[1] <= north and b[3] >= south
    ]
    shapes += [(SEA if sea else WATER, rings) for code in codes for sea, rings in areas(code, tidal)]
    shapes = [(kind, [local(r) for r in rings]) for kind, rings in shapes]
    found = [mapped(code) for code in codes]
    known = [rings for kind, rings in shapes if kind != SAND]
    shapes += [(WATER, [ring]) for ring in missing([local(r) for rings, _ in found for r in rings], known)]
    for kind, rings in shapes:
        for (i, j), parts in by_square(rings, wanted).items():
            squares.setdefault(f"{i}_{j}", []).append([kind, *parts])
    jets = {}
    for x, y in sorted({tuple(round(v, 1) for v in p) for _, points in found for p in local(points)}):
        i, j = tile_of(x, y)
        if j in wanted.get(i, ()):
            jets.setdefault(f"{i}_{j}", []).extend((round(x - i * TILE, 1), round(y - j * TILE, 1)))
    for key, ring in jets.items():
        squares.setdefault(key, []).append([JETS, ring])
    return {"squares": squares}


def county(code):
    with gzip.open(f"{OUT}/{code}.json.gz") as f:
        index = json.load(f)
    keys = [tuple(map(int, k.split("_"))) for k in index["squares"]]
    data = build(keys, Projection(*index["origin"]), [code])
    return code, len(data["squares"]), tiles.write_json(f"{OUT}/{code}.water.json.gz", data)


def try_county(code):
    try:
        return county(code)
    except Exception as error:  # one county must not stop the rest
        return code, -1, str(error)[:120]


def town(raw, out, codes):
    with gzip.open(f"{out}/index.json.gz") as f:
        index = json.load(f)
    keys = [tuple(map(int, k.split("_"))) for k in index["tiles"]]
    return tiles.write_json(f"{out}/water.json.gz", build(keys, Projection(*index["origin"]), codes, TIDAL))


def main(codes):
    everything = not codes
    if everything:
        codes = sorted(
            n[:5]
            for n in os.listdir(OUT)
            if n == f"{n[:5]}.json.gz" and not os.path.exists(f"{OUT}/{n[:5]}.water.json.gz")
        )
    all_beaches()  # before the other processes start, so that only one of them makes the file
    total = failed = 0
    with ProcessPoolExecutor(3) as pool:
        for n, (code, squares, size) in enumerate(pool.map(try_county, codes), 1):
            if squares < 0:
                failed += 1
                print(code, "not done:", size, flush=True)
            else:
                total += size
            if n % 100 == 0 or n == len(codes):
                print(f"{n} of {len(codes)} counties, {total / 1e6:.1f} MB, {failed} failed", flush=True)
    if everything:
        for args in TOWNS:
            print(args[1], town(*args), "bytes")
    return failed


if __name__ == "__main__":
    with records.job("water", newest=lambda _: str(YEAR)) as done:
        done.missed(main(sys.argv[1:]))
