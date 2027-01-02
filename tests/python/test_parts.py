"""Buildings in parts: what their tags say, which of them can be seen, and which building they belong to."""

import json

import numpy as np
import pytest

from pipeline import parts
from pipeline.geo import TILE, Projection, delta_line

projection = Projection(40, -100)


def rect(x, y, w, h):
    return [(x, y), (x + w, y), (x + w, y + h), (x, y + h)]


def part(x=0, y=0, w=20, h=20, **tags):
    return parts.part_of({k.replace("__", ":"): str(v) for k, v in tags.items()}, rect(x, y, w, h))


def block(line, height=20, kind=0, more=()):
    """A building as a finished county has it, in square 0_0."""
    return parts.Block(0, 0, [height * 10, kind, 0x888888, delta_line(line), *more])


def element(line, **tags):
    ring = [projection.to_latlon(*p)[::-1] for p in [*line, line[0]]]
    return {
        "id": "w1",
        "line": ring,
        "tags": {"building:part": "yes", **{k.replace("__", ":"): str(v) for k, v in tags.items()}},
    }


def test_heights_as_people_write_them():
    for text, want in (
        ("12", 12),
        ("12.5 m", 12.5),
        ("40'", 12.192),
        ("40 ft", 12.192),
        ("6'2\"", 1.88),
        ("7-7", None),
        ("", None),
        (None, None),
    ):
        assert parts.metres(text) == (want if want is None else pytest.approx(want, abs=0.01))


def test_colours_by_name_number_and_material():
    assert parts.colour({"building:colour": "#1a2B3c"}, "building:colour") == 0x1A2B3C
    assert parts.colour({"building:colour": "#abc"}, "building:colour") == 0xAABBCC
    assert parts.colour({"building:colour": "Light Grey"}, "building:colour") == parts.NAMES["lightgray"]
    stone = {"building:colour": "as the sea", "building:material": "marble"}
    assert parts.colour(stone, "building:colour", "building:material") == parts.COLOURS["marble"]
    assert parts.colour({}, "building:colour") is None


def test_a_dome_takes_its_height_from_the_part():
    p = part(height=50, min_height=30, roof__shape="dome", roof__height=12)
    assert (p.low, p.high, p.top, p.shape) == (30, 38, 50, "dome")
    assert part(height=50, roof__shape="dome").high == 40, "without a height of its own it is half a ball"
    assert part(height=3, roof__shape="dome", roof__height=12).high == 0, "and never below where the part begins"


def test_a_pyramid_that_is_higher_than_its_part_stands_on_it():
    p = part(height=60, min_height=30, roof__shape="pyramidal", roof__height=200)
    assert (p.low, p.high, p.top) == (30, 60, 260)


def test_what_cannot_be_drawn_is_left_out():
    assert part() is None and part(height=5, min_height=5) is None and part(height=9, w=0.01) is None
    assert part(height=9, roof__shape="skillion").shape == "flat", "nobody knows which way it runs down"
    assert part(height=9, roof__shape="skillion", roof__direction="SW").turn == 225
    assert part(height=9, roof__shape="onion").shape == "pyramid", "no bulb on a square"


def test_the_point_of_an_obelisk_is_a_guess():
    p = part(height=100, man_made="obelisk")
    assert (p.shape, p.high, p.guessed) == ("pyramid", 90, True)
    assert parts.encode(p, {}, {"obelisk"}, [], 0, 0)[7] == parts.PLAIN + parts.GUESSED


def test_only_what_comes_out_of_another_part_is_drawn():
    base, tower, inner = part(height=20), part(5, 5, 8, 8, height=60), part(5, 5, 5, 5, height=10)
    found = parts.seen([inner, tower, base])
    assert [(p.low, p.top) for p in found] == [(0, 20), (20, 60)]


def test_a_column_ends_where_something_larger_hides_it():
    top, column = part(0, 0, 20, 20, height=60), part(5, 5, 8, 8, height=60)
    top.low = 30
    found = parts.seen([column, top])
    assert [(p.low, p.top) for p in found] == [(30, 60), (0, 30)]


def test_two_walls_never_lie_in_one_plane():
    wide, high = part(0, 0, 20, 20, height=20), part(10, 0, 20, 10, height=40)
    wide, high = parts.seen([wide, high])
    front = lambda p: min(y for _, y in p.line)
    assert front(high) - front(wide) == pytest.approx(parts.BEHIND)
    assert max(y for _, y in high.line) == 10, "its other sides stay"


def test_a_hole_is_filled_with_the_building_itself():
    own = rect(0, 0, 40, 20)
    half = part(0, 0, 20, 20, height=12)
    [fill] = parts.filled(own, 30, [half])
    assert fill.top == 12, "as high as the part beside it"
    [fill] = parts.filled(own, 30, [part(0, 0, 4, 4, height=50)])
    assert fill.top == 30, "a mast on a roof does not change the building below it"
    assert parts.filled(own, 30, [half, part(20, 0, 20, 20, height=90, min_height=80)]) == [], "open below is open"


def test_a_plain_block_is_no_reason():
    assert not parts.worth([part(height=10), part(height=12)])
    assert parts.worth([part(height=10), part(height=16)]) and parts.worth([part(height=10, min_height=5)])
    gabled = part(height=10, roof__shape="gabled")
    assert parts.worth([gabled]) and not parts.worth([gabled], parts.PLACE), "a church has a look of its own"


def test_parts_find_their_building_and_take_others_along():
    own, tower = rect(100, 100, 60, 40), rect(110, 110, 12, 12)
    blocks = [block(own), block(tower, 50), block(rect(300, 100, 30, 30)), block(rect(400, 400, 20, 9), 6, kind=1)]
    tall = {"height": 70, "min_height": 0, "building__colour": "white"}
    elements = [
        element(own, height=20),
        element(tower, **tall),
        element(rect(400, 400, 20, 9), height=9, roof__shape="dome"),
    ]
    chosen = parts.choose(blocks, elements, lambda b: {}, projection)
    [[x, y, corners, also, found]] = chosen[0, 0]
    assert [x, y, corners] == blocks[0].key and also == [blocks[1].key], "a house is left out"
    assert [p[:3] for p in found] == [[0, 200, 200], [200, 700, 700]]
    assert found[1][5] == parts.NAMES["white"] and found[1][7] == parts.WINDOWS


def test_a_tower_of_a_bridge_needs_no_building():
    legs = [element(rect(x, 50, 5, 5), height=200, bridge__support="pier") for x in (100, 120)]
    chosen = parts.choose([], [*legs, element(rect(9, 9, 5, 5), height=200)], lambda b: {}, projection)
    [[*key, also, found]] = chosen[0, 0]
    assert key == [0, 0, 0] and also == [] and len(found) == 2 and all(p[7] == parts.PLAIN for p in found)


def test_a_monument_without_parts_loses_its_windows():
    chosen = parts.choose([block(rect(50, 50, 16, 16), 169)], [], lambda b: {"man_made": "obelisk"}, projection)
    [[*_, [point]]] = chosen[0, 0]
    assert point[:4] == [0, 1521, 1690, parts.SHAPE.index("pyramid")]


def test_a_tower_of_hotel_rooms_keeps_its_windows():
    hotel = {"man_made": "tower", "building": "tower", "building:levels": "38"}
    assert not parts.kinds_of(hotel) and parts.kinds_of({**hotel, "tourism": "attraction"}) & parts.BLIND
    assert parts.kinds_of({"man_made": "tower"}) & parts.ALONE and not parts.kinds_of({"building": "tower"})


def test_a_tower_in_the_water_goes_to_the_closest_county():
    class Counties:
        rings = {"a": [np.array([(0, 0), (1, 0), (1, 1)], float)], "b": [np.array([(1.03, 0), (2, 0), (2, 1)], float)]}

        def near(self, box):
            return ["a", "b"]

    assert parts.beside(Counties(), np.array([[1.02, 0.0]])) == "b"
    assert parts.beside(Counties(), np.array([[5.0, 5.0]])) is None


def test_the_file_of_a_county(tmp_path):
    chosen = parts.choose([block(rect(50, 50, 16, 16), 40)], [], lambda b: {"building": "silo"}, projection)
    parts.write(str(tmp_path / "1.parts.json.gz"), chosen, "2026-12-29")
    data = parts.gzip.open(tmp_path / "1.parts.json.gz").read()
    assert json.loads(data)["squares"].keys() == {"0_0"} and json.loads(data)["licence"] == "ODbL"
    assert TILE == 512


def test_a_city_hall_without_a_colour_is_of_stone():
    p = part(height=60)
    wall = lambda tags: parts.encode(p, tags, set(), [], 0, 0)[5]
    assert wall({"amenity": "townhall"}) == parts.COLOURS["stone"] == wall({"heritage": "2"})
    assert wall({"amenity": "townhall", "building:colour": "red"}) == parts.NAMES["red"] and wall({}) == -1


def test_a_county_with_thousands_of_low_ones_keeps_the_high_ones():
    line = [0, 0, 300, 0, 0, 300, -300, 0]

    def groups(tops):
        return [[n, n * 7 % 91, 4, [], [[0, t, t, 0, 0, -1, -1, 1, line]]] for n, t in enumerate(tops)]

    deck = [0, 0, 0, [[0]], [[5, 9, 9, 0, 0, -1, -1, 0, line]]]
    chosen = {(0, 0): [*groups(range(50, 90)), deck], (0, 1): groups([700, 60]), (0, 2): groups([55])}
    assert parts.light(chosen) is chosen, "a small file stays as it is"
    less = parts.light(chosen, 190)
    assert less[0, 1][0][4][0][2] == 700 and deck in less[0, 0], "the tower and the bridge stay"
    assert (0, 2) not in less and len(less[0, 0]) < 41
