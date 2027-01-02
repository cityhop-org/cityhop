import json

import numpy as np
import pytest

from pipeline import sync, us_flood
from pipeline.geo import Projection

HERE = Projection(42.0, -71.0)
M = 1 / 111320  # a metre, in degrees to the north


def square(x, y, side=400):
    """A closed ring that starts at x, y, in metres from HERE."""
    wide = M / np.cos(np.radians(42.0))
    corners = [(0, 0), (0, 1), (1, 1), (1, 0), (0, 0)]
    return np.array([(-71.0 + (x + a * side) * wide, 42.0 + (y + b * side) * M) for a, b in corners])


def test_every_source_says_its_terms_and_its_date(request):
    for path in (request.config.rootpath / "sources/flood").glob("*.json"):
        us_flood.check(json.loads(path.read_text()), path.name)


@pytest.mark.parametrize("change", [{"licence": "?"}, {"licence_url": ""}, {"says": " "}, {"published": "2025"}])
def test_a_source_without_terms_or_a_day_is_refused(request, change):
    good = json.loads((request.config.rootpath / "sources/flood/massachusetts.json").read_text())
    with pytest.raises(ValueError):
        us_flood.check(good | change)
    with pytest.raises(ValueError):
        us_flood.check({k: v for k, v in good.items() if k != "dated"})


def test_zones_of_fema():
    assert us_flood.kind("AE", None) == us_flood.kind("A", "") == us_flood.kind("AO", None) == "high"
    assert us_flood.kind("A12", None) == us_flood.kind("A99", None) == "high"
    assert us_flood.kind("AE", "FLOODWAY") == "floodway"
    assert us_flood.kind("VE", "RIVERINE FLOODWAY SHOWN IN COASTAL ZONE") == "coast"
    assert us_flood.kind("X", "0.2 PCT ANNUAL CHANCE FLOOD HAZARD") == "moderate"
    assert us_flood.kind("X", "1 PCT DEPTH LESS THAN 1 FOOT") == "moderate"
    assert us_flood.kind("X", "AREA WITH REDUCED FLOOD RISK DUE TO LEVEE") == "levee"
    assert us_flood.kind("D", None) == "unknown"
    assert us_flood.kind("AREA NOT INCLUDED", None) == us_flood.kind("NP", None) == "unmapped"
    assert us_flood.kind("X", "AREA OF MINIMAL FLOOD HAZARD") is None
    with pytest.raises(ValueError):  # never guess: it could be a dangerous one
        us_flood.kind("X", "SOMETHING NEW")


def test_a_shared_border_is_there_once_and_not_at_all_between_two_of_a_kind():
    shapes = [(("high", "AE"), [square(0, 0)]), (("moderate", "X"), [square(400, 0)])]
    lines, used = us_flood.lines_of(shapes)
    assert len(lines) == 3
    assert len(set(used["high", "AE"]) & set(used["moderate", "X"])) == 1
    same = [(("high", "AE"), [square(0, 0)]), (("high", "AE"), [square(400, 0)])]
    lines, used = us_flood.lines_of(same)
    assert len(lines) == 1 and used["high", "AE"] == [0]  # one ring around both
    assert np.array_equal(lines[0][0], lines[0][-1])


def test_a_county_without_a_map_says_so_and_has_no_zones():
    assert us_flood.state_of_map("25017", {"25017C", "25025C"}) == "all"
    assert us_flood.state_of_map("25015", {"250156"}) == "part"
    assert us_flood.state_of_map("25011", {"25017C"}) == "none"
    s = {"name": "Made-up", "url": "u", "licence": "CC0", "licence_url": "l", "published": "2026-01-02"}
    data = us_flood.of(s, "none", [], HERE)
    assert data["mapped"] == "none" and data["zones"] == [] == data["lines"]


def test_the_file_is_in_metres_of_the_county():
    s = {"name": "Made-up", "url": "u", "licence": "CC0", "licence_url": "l", "published": "2026-01-02"}
    data = us_flood.of(s, "all", [(("coast", "VE"), [square(1000, 2000)])], HERE)
    assert data["zones"] == [[us_flood.KINDS.index("coast"), "VE", [0]]]
    x, y, *_ = data["lines"][0]
    assert abs(x - 1000) < 5 and abs(y - 2000) < 5  # a square keeps its corners
    assert sync.PARTS["flood"] == ("flood.json.gz",) and sync.PARTS["fire"] == ("fire.json.gz",)


def test_a_border_drawn_twice_a_few_centimetres_apart_is_one():
    rings = [us_flood.snapped(square(x, 0) + off) for x, off in ((0, 0), (400, 1e-7))]
    lines, used = us_flood.lines_of([(("high", "AE"), rings[:1]), (("moderate", "X"), rings[1:])])
    assert len(lines) == 3 and len(set(used["high", "AE"]) & set(used["moderate", "X"])) == 1
