"""Small pieces of four counties for the tests, so GitHub can start in them too: uv run python tools/cut_places.py

Takes the squares around each starting point from us/, which only a computer that builds the counties has, and writes them to
tests/fixtures/counties/ in the same form. Run it again when the tile format changes. The places are also in tools/places.json."""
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


def read(path):
    with gzip.open(path) as f:
        return json.load(f)


def near(x, y, key):
    i, j = map(int, key.split("_"))
    return math.hypot(max(i * TILE - x, 0, x - i * TILE - TILE), max(j * TILE - y, 0, y - j * TILE - TILE)) < REACH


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
    for folder in (US, f"{ROOT}/us"):       # everyday places, somewhat further out because the nearest may not be next door
        if os.path.exists(f"{folder}/{code}.near.json.gz"):
            near_ = read(f"{folder}/{code}.near.json.gz")
            tiles.write_json(f"{OUT}/{code}.near.json.gz", {**near_, "kinds": {k: [p for p in v if math.hypot(p[0] - x, p[1] - y) < 3 * REACH] for k, v in near_["kinds"].items()}})
    return len(squares)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    with open(f"{ROOT}/tools/places.json") as f:
        for name, (code, lat, lon) in json.load(f).items():
            n = cut(code, lat, lon)
            print(f"{name}: {n} squares, {sum(os.path.getsize(f'{OUT}/{e}') for e in os.listdir(OUT) if e.startswith(code)) / 1e3:.0f} KB")
