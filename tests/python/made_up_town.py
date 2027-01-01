"""A tiny made-up town: fills a raw folder with fake downloads, so the real build runs without a network.

Also used by the browser test: python tests/python/made_up_town.py <empty folder>"""

import json
import os
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "../.."))
from pipeline import build, sources  # noqa: E402
from pipeline.geo import TILE, Projection  # noqa: E402

TOWN = {"name": "Testville", "origin": [40.0, -100.0], "osm_area": '["name"="Testville"]'}
OVERRIDES = {
    "buildings": {"4": {"town": True, "garage": "N"}},
    "props": [{"type": "gate", "x": 100, "y": 20, "a": 0, "w": 10}],
}
TILES = [(i, j) for i in (-1, 0) for j in (-1, 0)]
GREEN = 60, 90, 50
projection = Projection(*TOWN["origin"])


def rect(x, y, w, h):
    return [(x, y), (x + w, y), (x + w, y + h), (x, y + h), (x, y)]


def way(id, points, **tags):
    lat_lon = [projection.to_latlon(*p) for p in points]
    return {
        "type": "way",
        "id": id,
        "geometry": [{"lat": a, "lon": b} for a, b in lat_lon],
        "tags": {k.replace("__", ":"): v for k, v in tags.items()},
    }


def elements():
    lat, lon = projection.to_latlon(200, 40)
    return [
        way(1, [(-500, 10), (500, 10)], highway="residential", name="Long Street"),
        way(2, [(10, -500), (10, 500)], highway="secondary", name="Cross Road"),
        way(3, rect(60, 30, 14, 10), building="house"),
        way(4, rect(100, 40, 50, 12), building="apartments"),
        way(5, rect(-90, 40, 40, 30), building="retail", shop="convenience", name="Corner Store"),
        way(6, [(50, 0), (60, -40), (90, -60)], highway="footway"),
        way(8, rect(100, -60, 30, 12), building="roof", amenity="fuel", name="Test Fuel"),
        way(9, rect(105, -90, 18, 10), building="yes"),
        {"type": "node", "id": 7, "lat": lat, "lon": lon, "tags": {"amenity": "cafe", "name": "Test Cafe"}},
    ]


def write_raw(raw):
    os.makedirs(raw, exist_ok=True)
    with open(f"{raw}/osm.json", "w") as f:
        json.dump({"elements": elements()}, f)
    ring = [projection.to_latlon(*p)[::-1] for p in rect(-600, -600, 1200, 1200)]
    with open(f"{raw}/zips.json", "w") as f:
        json.dump({"features": [{"attributes": {"ZCTA5": "00001"}, "geometry": {"rings": [ring]}}]}, f)
    for name, title in (("county_own", "Test"), ("county_near", "Next"), ("cities", TOWN["name"].split(",")[0])):
        with open(f"{raw}/{name}.json", "w") as f:
            json.dump({"features": [{"attributes": {"BASENAME": title}, "geometry": {"rings": [ring]}}]}, f)
    aerials = sources.Aerials(raw, projection)
    for x, y in {n for t in TILES for n in aerials.map_tiles_for(*t)}:
        Image.new("RGB", (256, 256), GREEN).save(f"{raw}/u_{x}_{y}.jpg")
    # A gentle slope up to the east: 300 m plus 1 m per 4 pixels. Terrarium red 129 = 256 m.
    slope = np.zeros((256, 256, 3), np.uint8)
    slope[..., 0], slope[..., 1] = 129, 44 + np.arange(256) // 4
    corners = [projection.to_pixel(x, y, sources.TERRAIN_ZOOM) for x in (-TILE, TILE) for y in (-TILE, TILE)]
    xs, ys = zip(*corners)
    for x in range(int(min(xs) // 256) - 1, int(max(xs) // 256) + 2):
        for y in range(int(min(ys) // 256) - 1, int(max(ys) // 256) + 2):
            Image.fromarray(slope).save(f"{raw}/t_{x}_{y}.png")


def make(folder):
    write_raw(f"{folder}/raw")
    return build.build(TOWN, f"{folder}/raw", f"{folder}/data", OVERRIDES)


if __name__ == "__main__":
    make(sys.argv[1])
