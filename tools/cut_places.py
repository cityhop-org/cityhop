"""Small pieces of four counties for the tests, so GitHub can start in them too: uv run python tools/cut_places.py

Takes the squares around each starting point from us/, which only a computer that builds the counties has, and writes them to
tests/fixtures/counties/ in the same form. Run it again when the tile format changes. The places are also in tools/places.json.

And both sides of the county lines in tools/lines.json, into tests/fixtures/lines/, for riding from one county into the next."""
import gzip
import json
import math
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from pipeline import tiles  # noqa: E402
from pipeline.geo import TILE, Projection  # noqa: E402

US = next(f for f in (f"{ROOT}/us", f"{ROOT}/../../../us") if os.path.exists(f"{f}/06073.pack"))
OUT, REACH = f"{ROOT}/tests/fixtures/counties", 1100     # metres around the start: what the game loads before anyone moves
LINES, SIDE = f"{ROOT}/tests/fixtures/lines", 620        # less around a line: enough to ride over it and see both sides


def read(path):
    with gzip.open(path) as f:
        return json.load(f)


def near(x, y, key, reach=REACH):
    i, j = map(int, key.split("_"))
    return math.hypot(max(i * TILE - x, 0, x - i * TILE - TILE), max(j * TILE - y, 0, y - j * TILE - TILE)) < reach


def cut(code, lat, lon):
    index = read(f"{US}/{code}.json.gz")
    x, y = Projection(*index["origin"]).to_local(lat, lon)
    squares, size = {}, 0
    with open(f"{US}/{code}.pack", "rb") as whole, open(f"{OUT}/{code}.pack", "wb") as part:
        for key, (at, shapes, picture, *_) in index["squares"].items():
            if near(x, y, key):
                whole.seek(at)
                part.write(whole.read(shapes + picture))
                squares[key] = [size, shapes, picture]
                size += shapes + picture
    tiles.write_json(f"{OUT}/{code}.json.gz", {**index, "start": [round(x, 1), round(y, 1), 0], "bytes": size, "squares": squares})
    found = read(f"{US}/{code}.find.json.gz")
    tiles.write_json(f"{OUT}/{code}.find.json.gz", {kind: {n: p for n, p in all_.items() if math.hypot(p[0] - x, p[1] - y) < REACH} for kind, all_ in found.items()})
    water = read(f"{US}/{code}.water.json.gz")
    tiles.write_json(f"{OUT}/{code}.water.json.gz", {**water, "squares": {k: v for k, v in water.get("squares", {}).items() if k in squares}})
    for folder in (US, f"{ROOT}/us"):       # street objects and laser heights exist for very few counties
        for part in ("objects", "roofs"):
            if os.path.exists(f"{folder}/{code}.{part}.json.gz"):
                things = read(f"{folder}/{code}.{part}.json.gz")
                tiles.write_json(f"{OUT}/{code}.{part}.json.gz", {**things, "squares": {k: v for k, v in things["squares"].items() if k in squares}})
    if code == "06073" and os.path.exists(f"{US}/{code}.districts.json.gz"):    # school districts, whole: a border has no piece
        tiles.write_json(f"{OUT}/{code}.districts.json.gz", read(f"{US}/{code}.districts.json.gz"))
    for folder in (US, f"{ROOT}/us"):       # everyday places, somewhat further out because the nearest may not be next door
        if os.path.exists(f"{folder}/{code}.near.json.gz"):
            near_ = read(f"{folder}/{code}.near.json.gz")
            tiles.write_json(f"{OUT}/{code}.near.json.gz", {**near_, "kinds": {k: [p for p in v if math.hypot(p[0] - x, p[1] - y) < 3 * REACH] for k, v in near_["kinds"].items()}})
        if os.path.exists(f"{folder}/{code}.schools.json.gz"):
            all_ = read(f"{folder}/{code}.schools.json.gz")
            tiles.write_json(f"{OUT}/{code}.schools.json.gz", {**all_, "schools": [s for s in all_["schools"] if math.hypot(s[0] - x, s[1] - y) < 6 * REACH]})
    return len(squares)


def crosses(ring, x, y, reach=3000):
    """Whether a border, a first point and then steps, comes close to a spot."""
    a = b = 0
    for dx, dy in zip(ring[::2], ring[1::2]):
        a, b = a + dx, b + dy
        if math.hypot(a - x, b - y) < reach:
            return True
    return False


def side(code, others, lat, lon):
    """One county's part of a line. Its small map keeps the names of all counties around, because their order says which is which, but
    only the borders of those that are cut too."""
    index = read(f"{US}/{code}.json.gz")
    x, y = Projection(*index["origin"]).to_local(lat, lon)
    squares, size = {}, 0
    with open(f"{US}/{code}.pack", "rb") as whole, open(f"{LINES}/{code}.pack", "wb") as part:
        for key, (at, shapes, picture, *_) in index["squares"].items():
            if near(x, y, key, SIDE):
                whole.seek(at)
                part.write(whole.read(shapes + picture))
                squares[key] = [size, shapes, picture]
                size += shapes + picture
    tiles.write_json(f"{LINES}/{code}.json.gz", {**index, "start": [round(x, 1), round(y, 1), 0], "bytes": size, "squares": squares})
    if code in ("08031", "08059"):
        tiles.write_json(f"{LINES}/{code}.districts.json.gz", read(f"{US}/{code}.districts.json.gz"))
    water = read(f"{US}/{code}.water.json.gz")
    tiles.write_json(f"{LINES}/{code}.water.json.gz", {"squares": {k: v for k, v in water.get("squares", {}).items() if k in squares}})
    found = read(f"{US}/{code}.find.json.gz")
    tiles.write_json(f"{LINES}/{code}.find.json.gz", {kind: {n: p for n, p in all_.items() if math.hypot(p[0] - x, p[1] - y) < SIDE} for kind, all_ in found.items()})
    around = read(f"{US}/{code}.around.json.gz")
    zips = {z: rings for z, rings in around["zips"].items() if any(math.hypot(a - x, b - y) < 1500 for r in rings for a, b in zip(r[::2], r[1::2]))}
    prices, map_ = around["prices"], around["map"]
    tiles.write_json(f"{LINES}/{code}.around.json.gz", {
        "zips": zips,
        "prices": {**prices, "zips": {z: p for z, p in prices["zips"].items() if z in zips}, "areas": [a for a in prices["areas"] if any(crosses(r, x, y, 900) for r in a[2])]},
        "map": {**map_, "cities": [], "counties": [[n, at, rings if k == 0 or n in others else []] for k, (n, at, rings) in enumerate(map_["counties"])]},
    })
    return len(squares)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(LINES, exist_ok=True)
    with open(f"{ROOT}/tools/lines.json") as f:
        for name, (codes, lat, lon) in json.load(f).items():
            names = [read(f"{US}/{c}.json.gz")["name"].removesuffix(" County") for c in codes]
            n = [side(c, names, lat, lon) for c in codes]
            print(f"{name}: {n} squares, {sum(os.path.getsize(f'{LINES}/{e}') for e in os.listdir(LINES) if e[:5] in codes) / 1e3:.0f} KB")
    if "lines" in sys.argv:
        sys.exit()
    with open(f"{ROOT}/tools/places.json") as f:
        for name, (code, lat, lon) in json.load(f).items():
            n = cut(code, lat, lon)
            print(f"{name}: {n} squares, {sum(os.path.getsize(f'{OUT}/{e}') for e in os.listdir(OUT) if e.startswith(code)) / 1e3:.0f} KB")
