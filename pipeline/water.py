"""Sea, lakes, rivers and beaches: python -m pipeline.water [county code ...]   (no codes: every finished county, then New York)

Water comes from the Census AREAWATER files, one per county, public domain. They hold whole coasts and large lakes, which
OpenStreetMap stores as relations that the map build does not read. Beaches come from OpenStreetMap. Writes us/<code>.water.json.gz:
{"squares": {"i_j": [[kind, ring, ring, ...], ...]}} with kind 0 water, 1 sand, 2 sea, and rings as whole metres from the square's
south-west corner. A point inside an odd number of rings is in the shape, so islands are simply more rings."""

import functools
import gzip
import io
import json
import os
import subprocess
import sys
import zipfile
from concurrent.futures import ProcessPoolExecutor

import shapefile

from . import records, sources, tiles
from .geo import TILE, Projection

RAW, OUT = "raw/us", "us"
YEAR = 2024
BEACHES = f"{RAW}/water/beaches.jsonl"
WATER, SAND, SEA = 0, 1, 2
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
    for kind, rings in shapes:
        for (i, j), parts in by_square([local(r) for r in rings], wanted).items():
            squares.setdefault(f"{i}_{j}", []).append([kind, *parts])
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
