from pipeline import homes
from pipeline.buildings import read_building
from pipeline.geo import Projection

P = Projection(33.9, -84.3)


def rect(x, y, w, h):
    return [(x, y), (x + w, y), (x + w, y + h), (x, y + h), (x, y)]


def record(ring, pid, assessed, year=1998, wall="2", beds=4):
    return {
        "attributes": {
            "PARCELID": pid,
            "CNTASSDVAL": assessed,
            "YRBLT": year,
            "EXTWALL": wall,
            "RMBED": beds,
            "SITEADDRESS": "12  MAIN ST",
        },
        "geometry": {"rings": [[[lon, lat] for lat, lon in (P.to_latlon(*p) for p in ring)]]},
    }


def house(n, ring, tag="house"):
    return read_building({"id": n, "tags": {"building": tag}}, list(ring))


def test_value_is_market_value_and_prefers_the_later_table():
    (_, a), (_, b) = homes.read(
        [record(rect(0, 0, 40, 40), "A", 200000), record(rect(50, 0, 40, 40), "B", 200000)], {"B": 220000}, P
    )
    assert (a.value, b.value, a.year, a.beds, a.wall) == (500000, 550000, 1998, 4, 2)
    assert a.address == "12 Main St"


def test_land_without_a_home_is_left_out():
    assert homes.read([record(rect(0, 0, 40, 40), "A", 5000, year=None)], {}, P) == []


def test_home_goes_to_the_house_not_the_shed():
    big, shed = house(1, rect(5, 5, 16, 10)), house(2, rect(30, 30, 7, 7))
    walls, found = homes.match([shed, big], homes.read([record(rect(0, 0, 40, 40), "A", 200000)], {}, P))
    assert walls == {1: 2} and len(found) == 1 and (found[0].x, found[0].y) == big.centre


def test_condos_in_one_building_become_one_tag():
    block = house(1, rect(0, 0, 40, 30), "apartments")
    units = [record(rect(i * 10 + 1, 5, 8, 8), str(i), 40000 + i * 4000) for i in range(3)]
    _, found = homes.match([block], homes.read(units, {}, P))
    assert len(found) == 1 and found[0].units == 3 and found[0].value == 110000


def test_public_values_use_only_the_licensed_table():
    ring = [[lon, lat] for lat, lon in (P.to_latlon(*p) for p in rect(0, 0, 40, 40))]
    row = lambda **a: {
        "attributes": {"TOTAPR1": 512100, "CNTASSDVAL": 1, "CLASSDSCRP": "R3", "SITEADDRES": "12  MAIN ST", **a},
        "geometry": {"rings": [ring]},
    }
    found = homes.read_open([row(), row(TOTAPR1=0, CNTASSDVAL=200000), row(CLASSDSCRP="C3")], P)
    assert [(h.value, h.address, h.year, h.beds, h.wall) for _, h in found] == [
        (512100, "12 Main St", 0, 0, 0),
        (500000, "12 Main St", 0, 0, 0),
    ]
