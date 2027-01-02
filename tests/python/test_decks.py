"""A bridge whose deck has a height at one tower is lifted from shore to shore."""

import json
import math

import pytest

from pipeline import decks, parts, tiles
from pipeline.geo import Projection

projection = Projection(40, -100)
TAGS = {"building:part": "yes", "height": "50", "min_height": "48", "roof:material": "asphalt"}


def lonlat(x, y):
    return projection.to_latlon(x, y)[::-1]


def element(x, y, w, h, **tags):
    ring = [(x, y), (x + w, y), (x + w, y + h), (x, y + h), (x, y)]
    return {"line": [lonlat(*p) for p in ring], "tags": tags}


DECK = element(495, -12, 20, 24, **TAGS)
PIER = element(500, -10, 5, 5, **{"building:part": "yes", "bridge:support": "pier", "height": "90"})
THERE = ([1, 2, 3], [lonlat(x, 3) for x in (0, 600, 1000)])
BACK = ([9, 8], [lonlat(x, -3) for x in (1000, 0)])


def test_only_a_thin_piece_high_up_beside_a_pier_is_deck():
    assert len(decks.pieces([DECK, PIER], parts.part_of)) == 1
    assert decks.pieces([DECK], parts.part_of) == []
    low = {**DECK, "tags": {**TAGS, "height": "5", "min_height": "4"}}
    thick = {**DECK, "tags": {**TAGS, "min_height": "20"}}
    assert decks.pieces([low, thick, PIER], parts.part_of) == []


@pytest.fixture
def bridge(monkeypatch):
    monkeypatch.setattr(decks, "streets", lambda found: [THERE, BACK])
    shore = type("Land", (), {"height": lambda self, x, y: 20.0 if x < 500 else 30.0})
    return decks.find([DECK, PIER], parts.part_of, lambda spot: ("06075", (40, -100)), lambda p: shore())


def test_the_deck_goes_from_shore_to_shore_over_the_height_it_has(bridge):
    [pieces] = bridge.values()
    assert pieces[0][2] == pytest.approx(20) and pieces[-1][3] == pytest.approx(30)
    assert max(p[3] for p in pieces) == pytest.approx(50, abs=0.5), "and both directions of the street are one deck"
    for (ring, _, _, end, _), (after, _, start, _, _) in zip(pieces, pieces[1:]):
        assert end == pytest.approx(start) and math.dist(ring[1], after[0]) < 3e-6, "no step and no gap"
        assert abs(end - start) < 1.2
    x, y = zip(*(projection.to_local(*p[::-1]) for p in pieces[3][0]))
    assert max(y) - min(y) == pytest.approx(24, abs=0.2), "as wide as the piece on the map"


def test_what_the_file_says_of_it(bridge, tmp_path, monkeypatch):
    monkeypatch.setattr(parts, "OUT", str(tmp_path))
    assert parts.decks_in(str(tmp_path), "06075") == []
    with open(tmp_path / parts.DECKS, "w") as f:
        json.dump(bridge, f)
    [own] = bridge.values()
    assert parts.decks_in(str(tmp_path), "06075") == json.loads(json.dumps(own))
    found = parts.lifted(own, projection)
    assert set(found) == {(0, 0), (0, -1), (1, 0), (1, -1)} & set(found)
    first = found[next(k for k in found if k[0] == 0)]
    assert first[:4] == [0, 0, 0, [[0]]], "counted from the sea"
    low, high, top, shape, turn = first[4][0][:5]
    assert (high, parts.SHAPE[shape], turn) == (200, "skillion", 270) and low < high < top, (
        "down to the west, where it begins"
    )


def test_heights_of_one_tower_are_one():
    assert decks.level([(0, 10), (500, 75), (512, 74), (900, 20)]) == [(0, 10), (506, 74.5), (900, 20)]


def test_over_open_water_the_county_that_has_the_square_draws_the_deck(bridge, tmp_path, monkeypatch):
    monkeypatch.setattr(parts, "OUT", str(tmp_path))
    with open(tmp_path / parts.DECKS, "w") as f:
        json.dump(bridge, f)
    for code, squares in (("06075", ["0_0", "0_-1"]), ("06041", ["0_0", "0_-1", "1_0", "1_-1"])):
        tiles.write_json(str(tmp_path / f"{code}.json.gz"), {"origin": [40, -100], "squares": dict.fromkeys(squares)})
    [own] = bridge.values()
    extra = parts.decks_in(str(tmp_path), "06041")
    assert 0 < len(extra) < len(own)
    assert all(projection.to_local(*p[0][0][::-1])[0] >= 511 for p in extra), "only where the other county has none"


def test_it_begins_as_low_as_the_land_on_its_lower_side():
    """The land falls off to one side by 3 m, which nobody can ride up."""
    line = decks.Line([(0, 0), (1000, 0)])
    piece = (
        [(495, -12), (515, -12), (515, 12), (495, 12)],
        parts.part_of(TAGS, [(495, -12), (515, -12), (515, 12), (495, 12)]),
    )
    found = decks.deck(line, [piece], lambda x, y: 20 + y / 8)
    assert found[0][2] == pytest.approx(20 - 12 * 0.6 / 8) == found[-1][3]
