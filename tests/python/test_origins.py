import json
import os

import pytest

from pipeline import borders, county, match, origins, sync, towers
from pipeline.geo import TILE, Projection
from pipeline.tiles import write_json
from tests.python.test_county import usa  # noqa: F401  the made-up county
from tests.python.test_towers import P, box, row


def source(*elements, rows=()):
    s = origins.Source(P, rows)
    for e in elements:
        s.outline(e["tags"], [(p["lat"], p["lon"]) for p in e["geometry"]])
    return s


def entry(s, height, kind=0, *more):
    """The only building of s as it would stand in a square: (i, j, entry)."""
    i, j, x, y, _ = next(iter(s.buildings))
    size = round(s.size * 10)
    return i, j, [height, kind, 1, [x, y, size, 0, 0, size, -size, 0], *more]


def read(s, *what, **more):
    code = ord(origins.of_building(*entry(s, *what), s, **more)) - 65
    return code // 4, code % 4


def one(size=20, rows=(), **tags):
    s = source(box(1, 40, 40, size, **tags), rows=rows)
    s.size = size
    return s


@pytest.mark.parametrize(
    "tags, height, expected",
    [
        ({"height": "31.4"}, 314, origins.MAP),
        ({"height": "31.4 m"}, 314, origins.MAP),
        ({"height": "2"}, 30, origins.MAP),  # the builder never draws less than 3 m
        ({"height": "31.4"}, 70, origins.RULE),  # a rule of ours had the last word
        ({"building:levels": "4"}, 152, origins.FLOORS),
        ({"building:levels": "4"}, 120, origins.FLOORS),
        ({"building:levels": "4", "height": "15.2"}, 152, origins.MAP),
        ({}, 70, origins.RULE),
        ({"height": "tall"}, 70, origins.RULE),
    ],
)
def test_a_height_is_from_the_map_only_when_that_number_stands_in_the_square(tags, height, expected):
    assert read(one(building="yes", **tags), height)[0] == expected


def test_the_citys_list_and_the_laser_count_where_their_number_was_taken():
    tags = {"building": "office", towers.NUMBER: "1"}
    assert read(one(rows=row(328.084), **tags), 1000)[0] == origins.CITY
    assert read(one(rows=row(328.084), **tags, height="100.0"), 1000)[0] == origins.MAP, "both say so: the map stood"
    assert read(one(rows=row(328.084), **tags, height="98"), 980)[0] == origins.MAP
    assert read(one(building="yes"), 83, measured=83)[0] == origins.LASER
    assert read(one(building="yes"), 83, measured=85)[0] == origins.RULE


@pytest.mark.parametrize(
    "tag, what, expected",
    [
        ("apartments", (0,), origins.TAGGED),
        ("yes", (0,), origins.GUESSED),
        ("house", (0,), origins.GUESSED),  # the map says house, and we drew something else
        ("house", (1,), origins.TAGGED),
        ("yes", (1,), origins.GUESSED),
        ("yes", (3, []), origins.TAGGED),
        ("church", (4, "church", "", []), origins.TAGGED),
        ("yes", (4, "brick_office", "", []), origins.GUESSED),
        ("yes", (4, "flats", "", []), origins.GUESSED),
        ("apartments", (4, "flats", "", []), origins.TAGGED),
        ("office", (4, "tower", "", []), origins.TAGGED),
    ],
)
def test_a_type_is_from_the_map_when_its_tags_say_so(tag, what, expected):
    kind, *more = what
    assert read(one(building=tag), 70, kind, *more)[1] == expected


def test_a_business_inside_a_building_can_say_what_it_is():
    s = one(building="yes")
    assert read(s, 50, 4, "bank", "", [])[1] == origins.GUESSED
    at = box(2, 50, 50, 1)["geometry"][0]
    s.point({"amenity": "bank"}, at["lat"], at["lon"])
    assert read(s, 50, 4, "bank", "", [])[1] == origins.TAGGED


def test_what_is_not_on_the_map_is_unknown_or_ours():
    s = one(building="yes")
    i, j, b = entry(s, 70)
    b[3][0] += 300
    assert origins.of_building(i, j, b, s) == "A"
    assert (
        ord(origins.of_building(i, j, [50, 4, 1, b[3], "canopy", "", []], s)) - 65 == 4 * origins.RULE + origins.ADDED
    )
    assert origins.of_building(i, j, [0, 0, 0, []], s) == "A", "an empty spot"


def test_a_tower_has_the_height_of_its_lowest_part_also_over_the_edge_of_a_square():
    base = box(1, 440, 40, 60, building="office", height="200")
    part = box(2, 445, 45, 50, building_part="yes", height="30")
    s = source(base, part, rows=[{"bin": "9"}])
    i, j, x, y, _ = origins.keys_of([P.to_local(p["lat"], p["lon"]) for p in base["geometry"]])[0]
    line = [x, y, 600, 0, 0, 600, -600, 0]
    assert (ord(origins.of_building(i, j, [300, 0, 1, line], s)) - 65) // 4 == origins.MAP
    key = next(k for k, v in s.buildings.items() if v[0].part)
    beside = (key[0] - 1, key[1], key[2] + 10 * TILE, key[3], key[4])
    assert s.named(beside) == s.buildings[key]


def test_trees_count_as_real_until_the_first_one_that_is_ours():
    known = [(10.2, 20.9), (30, 40)]
    assert origins.listed([5, 10, 15, 20, 7, 7, 5, 10], known) == 2
    assert origins.listed([7, 7, 5, 10], known) == 0 and origins.listed([], known) == 0


def test_the_builder_writes_it_beside_a_county_and_it_fits(usa):  # noqa: F811
    county.build("01001", borders.read(borders.COUNTIES, "NAMELSAD")["01001"])
    made = match.read("us/01001.origins.json.gz")
    squares = dict(match.contents("us", "01001", match.read("us/01001.json.gz")["squares"]))
    assert made["squares"] and match.unfit("us", "01001", "origins") == []
    real = {k: v[1] for k, v in made["squares"].items() if v[1]}
    assert real == {"-1_0": 1}, "one tree is on the map, the wood is filled in by us"
    assert abs(squares["-1_0"]["t"][0] * 2 - (TILE - 60)) < 4 and len(squares["-1_0"]["t"]) >= 2
    assert sum(len(s["t"]) // 2 for s in squares.values()) > 1
    letters = "".join(v[0] for v in made["squares"].values())
    assert "A" not in letters, "every building of the county is found on its map"
    assert {(ord(c) - 65) // 4 for c in letters} <= {origins.MAP, origins.FLOORS, origins.RULE}


def test_it_is_never_carried_over_to_a_new_map():
    assert "origins" in match.KINDS and "origins" not in match.MEASURED
    assert sync.PARTS["origins"] == ("origins.json.gz",) and "origins" in sync.KINDS


def test_a_town_needs_the_downloads_it_was_built_from(tmp_path):
    about = {"origin": [40.75, -73.98], "box": [40, -75, 41, -73], "osm_area": "x"}
    with pytest.raises(FileNotFoundError, match="--raw"):
        origins.town(about, str(tmp_path), str(tmp_path))
    here = box(1, 40, 40, 20, building="yes", height="12", **{towers.NUMBER: "1"})
    at = here["geometry"][0]
    tree = {"location": {"coordinates": [at["lon"], at["lat"]]}, "tpstructure": "Full", "tpcondition": "Good"}
    for name, data in (("osm", {"elements": [here]}), ("buildings", row(39.37)), ("trees", [tree])):
        (tmp_path / f"{name}.json").write_text(json.dumps(data))
    i, j, x, y, _ = origins.keys_of([P.to_local(p["lat"], p["lon"]) for p in here["geometry"]])[0]
    spot = [int(v - o * TILE) // 2 for v, o in zip(Projection(40.75, -73.98).to_local(at["lat"], at["lon"]), (i, j))]
    square = {"b": [[120, 0, 1, [x, y, 200, 0, 0, 200, -200, 0]]], "t": [*spot, 200, 200]}
    write_json(str(tmp_path / f"{i}_{j}.json.gz"), square)
    origins.town(about, str(tmp_path), str(tmp_path))
    made = match.read(str(tmp_path / "origins.json.gz"))
    assert made["trees"] == ["city", "photo"] and os.path.exists(tmp_path / "origins.json.gz")
    (letters, real, print_) = made["squares"][f"{i}_{j}"]
    assert (letters, real, print_) == (origins.letter(origins.MAP, origins.GUESSED), 1, match.print_of(square["b"]))
