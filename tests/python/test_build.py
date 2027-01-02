"""Runs the whole build on the made-up town and reads the files back."""

import gzip
import json

import made_up_town
import numpy as np
import pytest
from PIL import Image

from pipeline import sources
from pipeline.buildings import HOUSE, PLACE, SHOP
from pipeline.tiles import classify_tile, encode_building, encode_tile, sort_into_tiles, zip_rings


@pytest.fixture(scope="module")
def out(tmp_path_factory):
    folder = tmp_path_factory.mktemp("town")
    made_up_town.make(folder)
    return folder / "data"


def read(path):
    return json.loads(gzip.decompress(path.read_bytes()))


def test_index(out):
    index = read(out / "index.json.gz")
    assert index["tiles"] == ["-1_0", "0_-1", "0_0"]  # nothing is built in the fourth corner
    assert index["origin"] == [40.0, -100.0]
    assert index["streets"] == {"Long Street": [-500, 10, 1.57], "Cross Road": [10, -500, 0]}
    assert index["zips"] == {"00001": [[-600, -600, 600, -600, 600, 600, -600, 600, -600, -600]]}


def test_tile(out):
    tile = read(out / "0_0.json.gz")
    assert set(tile) == {"base", "h", "b", "r", "names", "p", "t", "g", "w", "v", "sw"}
    house, row = tile["b"]
    assert house[:2] == [56, 1] and house[3] == [600, 300, 140, 0, 0, 100, -140, 0]
    assert row[:2] == [90, 2] and row[3][:4] == [1250, 460, 500, 120] and len(row[3]) == 6
    assert [[w, tile["names"][n], foot] for w, n, foot, _ in tile["r"]] == [
        [80, "Long Street", 0],
        [130, "Cross Road", 0],
    ]
    assert tile["p"] == [[200, 40, "Test Cafe", "cafe"]]
    assert tile["g"] == [["gate", 100, 20, 0, 10]]


@pytest.mark.parametrize(
    "x,tags,kind,rest",
    [
        (512 + 8, {"amenity": "cafe"}, SHOP, [[[520, 105, "Test Place", "cafe"]]]),  # in the next tile, still inside
        (524, {"amenity": "cafe"}, HOUSE, None),  # two metres outside
        (505, {"amenity": "school"}, PLACE, ["school", "Test Place", []]),
    ],
)
def test_place_inside_a_building_decides_its_kind(x, tags, kind, rest):
    p = made_up_town.projection
    lat, lon = p.to_latlon(x, 105)
    node = {"type": "node", "id": 2, "lat": lat, "lon": lon, "tags": {"name": "Test Place", **tags}}
    tiles, *_ = sort_into_tiles([node, made_up_town.way(1, made_up_town.rect(500, 100, 22, 12), building="yes")], p)
    tile = tiles[0, 0] if tiles[0, 0].buildings else tiles[1, 0]
    where = (0, 0) if tile is tiles[0, 0] else (1, 0)
    classify_tile(tiles, *where, np.full((512, 512, 3), 100.0), {})
    entry = encode_building(tile.buildings[0], 0, 0)
    assert entry[1] == kind and entry[4:] == (rest or [])
    assert [t[2] for t in tiles[x // 512, 0].places] == ["Test Place"]  # the pin stays


def test_shop_in_the_files(out):
    shop = read(out / "-1_0.json.gz")["b"][0]
    assert shop[:2] == [50, 3] and shop[4] == [[442, 55, "Corner Store", "shop"]]


def test_petrol_station_in_the_files(out):
    roof, store = read(out / "0_-1.json.gz")["b"]
    assert roof[:2] == [50, 4] and roof[4:] == ["canopy", "Test Fuel", []]
    assert store[:2] == [45, 4] and store[4:] == ["store", "Test Fuel", []]


def test_parking_aisle_is_marked():
    p = made_up_town.projection
    ways = [
        made_up_town.way(1, [(20, 20), (60, 20)], highway="service", service="parking_aisle"),
        made_up_town.way(2, [(20, 60), (60, 60)], highway="service"),
        made_up_town.way(3, [(20, 80), (60, 80)], highway="footway"),
    ]
    tiles, *_ = sort_into_tiles(ways, p)
    tile = encode_tile(tiles[0, 0], 0, 0, lambda x, y: 300, [])
    assert [(r[0], r[2]) for r in tile["r"]] == [(45, 2), (45, 0), (18, 1)]


def test_heights(out):
    tile = read(out / "0_0.json.gz")
    heights, h = [], tile["base"]
    for step in tile["h"]:
        h += step
        heights.append(h / 10)
    assert len(heights) == 33 * 33 and min(heights) == tile["base"] / 10
    assert all(300 <= h <= 364 for h in heights)
    assert heights[:33] == heights[33:66]  # this slope only runs east


def test_trees_stay_off_roads_and_buildings(out):
    trees = read(out / "0_0.json.gz")["t"]
    trees = [(x * 2 + 1, y * 2 + 1) for x, y in zip(trees[::2], trees[1::2])]
    assert len(trees) > 1000
    assert not [t for t in trees if max(t) < 495 and (abs(t[1] - 10) < 4 or abs(t[0] - 10) < 6)]
    assert not [t for t in trees if 60 < t[0] < 74 and 30 < t[1] < 40]


def test_photos_are_small_squares(out):
    assert Image.open(out / "0_0.webp").size == (256, 256)


def test_second_build_gives_the_same_bytes(out, tmp_path):
    made_up_town.make(tmp_path)
    for path in out.iterdir():
        assert path.read_bytes() == (tmp_path / "data" / path.name).read_bytes(), path.name


def test_zip_rings_keep_holes_and_find_the_code():
    p = made_up_town.projection
    outer, hole = ([p.to_latlon(*c)[::-1] for c in made_up_town.rect(*r)] for r in ((0, 0, 90, 90), (30, 30, 9, 9)))
    features = [{"attributes": {"ZCTA5": None, "BASENAME": 12345}, "geometry": {"rings": [outer, hole]}}]
    assert zip_rings(features, p) == {
        "12345": [[0, 0, 90, 0, 90, 90, 0, 90, 0, 0], [30, 30, 39, 30, 39, 39, 30, 39, 30, 30]]
    }


def test_query_is_filled_in_with_the_town_area():
    query = sources.osm_query(made_up_town.TOWN["osm_area"])
    assert query.count('["name"="Testville"]') == 2 and "AREA" not in query


def test_empty_download_is_not_cached(tmp_path, monkeypatch):
    monkeypatch.setattr(sources, "download", lambda *args: b'{"elements": []}')
    with pytest.raises(RuntimeError):
        sources.osm_elements(tmp_path, "")
    assert not list(tmp_path.iterdir())


def test_a_town_can_end_at_its_border():
    from pipeline.build import within
    from pipeline.geo import TILE

    square = [(10, 10), (2 * TILE - 10, 10), (2 * TILE - 10, TILE - 10), (10, TILE - 10)]
    assert within([square]) == {(0, 0), (1, 0)}
    hole = [(TILE, 0), (2 * TILE, 0), (2 * TILE, TILE), (TILE, TILE)]
    assert within([square, hole]) == {(0, 0)}


def test_park_trees_are_only_added_where_the_city_lists_none():
    from pipeline.build import in_parks

    park = [(0, 0), (300, 0), (300, 300), (0, 300)]
    assert in_parks([10, 10, 100, 100, 200, 200], [12, 12], [park], 0, 0) == [
        100,
        100,
    ]  # beside a listed one, alone, outside
