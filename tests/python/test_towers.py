import pytest

from pipeline import towers
from pipeline.buildings import read_building
from pipeline.geo import Projection

P = Projection(40.75, -73.98)
TOWER = {"building": "office", "nycdoitt:bin": "1"}


def box(number, x, y, size, **tags):
    """A square in metres from the origin, as the map server sends it."""
    k = 111320 * 0.7576
    corner = lambda a, b: {"lat": 40.75 + b / 111320, "lon": -73.98 + a / k}
    return {
        "type": "way",
        "id": number,
        "tags": {k.replace("_part", ":part"): v for k, v in tags.items()},
        "geometry": [corner(x, y), corner(x + size, y), corner(x + size, y + size), corner(x, y + size), corner(x, y)],
    }


def row(feet, year="1958"):
    return [{"bin": "1", "height_roof": str(feet), "construction_year": year}]


@pytest.mark.parametrize(
    "own, feet, expected",
    [("", 328.084, "100.0"), ("20", 328.084, "100.0"), ("98", 328.084, "98"), ("246", 157, "246")],
)
def test_the_citys_height_fills_in_and_raises_but_never_lowers(own, feet, expected):
    b = box(1, 0, 0, 50, height=own)
    b["tags"] |= TOWER
    towers.heights([b], row(feet))
    assert b["tags"]["height"] == expected and b["tags"][towers.YEAR] == "1958"


def test_a_base_stays_low_when_a_part_is_the_tower():
    base, part = box(1, 0, 0, 50, height="20"), box(2, 10, 10, 30, building_part="yes", height="160")
    base["tags"] |= TOWER
    assert towers.heights([base, part], row(530))[:2] == (0, 0) and base["tags"]["height"] == "20"


def buildings(*ways):
    out = [read_building(w, [P.to_local(p["lat"], p["lon"]) for p in w["geometry"]]) for w in ways]
    for b in out:
        b.kind, b.roof, b.year = 0, (1, 2, 3), 1958
    return out


def test_parts_make_steps_and_the_block_gives_way():
    low, high = (
        box(2, 1, 1, 48, building_part="yes", height="30"),
        box(3, 10, 10, 20, building_part="yes", height="150", min_height="30"),
    )
    parts = towers.read_parts(
        [low, high, box(4, 0, 0, 3, building_part="yes", height="200"), box(5, 0, 0, 40, building_part="yes")], P
    )
    assert len(parts) == 2, "no lift sheds, and nothing without a height"
    (b,) = buildings(box(1, 0, 0, 50, building="office", height="150"))
    more = towers.step([b], parts)
    assert b.height == 30 and [p.height for p in more] == [150] and more[0].roof == (1, 2, 3) and more[0].year == 1958
    (sold,) = buildings(box(1, 0, 0, 50, building="office", height="150"))
    assert towers.step([sold], parts, {1}) == [] and sold.height == 150
    (other,) = buildings(box(1, 200, 0, 50, building="office", height="150"))
    assert towers.step([other], parts) == []


def test_stations_under_the_street_are_not_buildings():
    assert buildings_or_none(building="train_station", location="underground") is None
    assert buildings_or_none(building="train_station", layer="-1") is None
    assert buildings_or_none(building="church", layer="-1") and buildings_or_none(building="train_station", layer="2")


def buildings_or_none(**tags):
    w = box(1, 0, 0, 50, **tags)
    return read_building(w, [P.to_local(p["lat"], p["lon"]) for p in w["geometry"]])
