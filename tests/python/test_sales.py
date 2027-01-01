import pytest

from pipeline import sources
from pipeline.buildings import read_building
from pipeline.geo import Projection
from pipeline.sales import floor_of, is_home, match, plain
from pipeline.tiles import place_trees

P = Projection(40.75, -73.98)


def rect(x, y, w, h):
    return [(x, y), (x + w, y), (x + w, y + h), (x, y + h), (x, y)]


def building(n, ring, height, **tags):
    b = read_building({"id": n, "tags": {"building": "apartments", **tags}}, list(ring))
    b.height = height
    return b


def sale(
    address,
    price="900000",
    unit="",
    block="5",
    lot="1001",
    date="2026-07-02T00:00:00.000",
    category="13 CONDOS - ELEVATOR APARTMENTS",
):
    return {
        "borough": "1",
        "block": block,
        "lot": lot,
        "address": address,
        "apartment_number": unit,
        "building_class_category": category,
        "sale_price": price,
        "sale_date": date,
    }


def lot(bbl, address, x, y, floors):
    lat, lon = P.to_latlon(x, y)
    return {
        "bbl": f"{bbl}.00000000",
        "address": address,
        "latitude": str(lat),
        "longitude": str(lon),
        "numfloors": str(floors),
    }


@pytest.mark.parametrize(
    "unit, floor",
    [
        ("15A", 15),
        ("603", 6),
        ("1019", 10),
        ("W8C", 8),
        ("S4M", 4),
        ("10-P", 10),
        ("2B-N", 2),
        ("PH3", 20),
        ("12", 0),
        ("3", 0),
        ("GF", 0),
        ("RES", 0),
        ("", 0),
        ("21A", 20),
        ("45A", 0),
    ],
)
def test_floor_from_unit_in_a_20_floor_building(unit, floor):
    assert floor_of(unit, 20) == floor


def test_address_spellings_agree():
    assert plain("516 West 47th Street, 4M") == plain("516 W 47 ST") == plain("516 WEST 47 STREET")
    assert plain("525 AVENUE OF THE AMERICAS, 5H") == plain("525 Sixth Avenue")


def test_shops_offices_and_whole_buildings_are_not_homes():
    assert is_home("10 COOPS - ELEVATOR APARTMENTS") and is_home("17 CONDO COOPS")
    assert not is_home("46 CONDO STORE BUILDINGS") and not is_home("07 RENTALS - WALKUP APARTMENTS")


def test_sales_find_their_building_by_address_or_lot():
    tower, coop = building(1, rect(0, 0, 30, 30), 66), building(2, rect(100, 0, 20, 20), 20)
    lots = [lot(1000057501, "10 EAST 1 STREET", 15, 15, 20), lot(1000060001, "", 110, 10, 6)]
    records = [
        sale("10 East 1st Street, 15A", "1,500,000", "15A"),
        sale("10 EAST 1 STREET", "2000000", "603", date="2026-09-01T00:00:00.000"),
        sale("99 NOWHERE LANE, 5C", block="6", lot="1", category="10 COOPS - ELEVATOR APARTMENTS"),
        sale("10 EAST 1 STREET", "0", "9A"),
        sale("1 ELSEWHERE", "800000", "2A", block="900"),
    ]
    found, usable = match([tower, coop], [], lots, records, P)
    assert usable == 4  # the $0 transfer is left out
    floors, sold = found[1]
    assert floors == 20 and [(s.unit, s.floor, s.price, s.month) for s in sold] == [
        ("603", 6, 2000000, "2026-09"),
        ("15A", 15, 1500000, "2026-07"),
    ]
    assert [(s.unit, s.floor) for s in found[2][1]] == [("5C", 5)]


def test_floor_count_that_cannot_fit_the_height_is_ignored():
    annex = building(1, rect(0, 0, 30, 30), 10)
    found, _ = match(
        [annex], [], [lot(1000057501, "10 EAST 1 STREET", 15, 15, 40)], [sale("10 EAST 1 STREET", unit="28B")], P
    )
    assert found[1][0] == 3 and found[1][1][0].floor == 0


def test_only_standing_living_trees_are_used(monkeypatch):
    tree = lambda x, y, **more: {
        "location": {"coordinates": list(reversed(P.to_latlon(x, y)))},
        "tpstructure": "Full",
        "tpcondition": "Good",
        **more,
    }
    monkeypatch.setattr(
        sources,
        "new_york",
        lambda *_: [tree(10, 20), tree(1, 1, tpstructure="Stump"), tree(2, 2, tpcondition="Dead"), {}],
    )
    (point,) = sources.city_trees("raw", (0, 0, 1, 1), P)
    assert point == pytest.approx((10, 20), abs=0.01) and place_trees([(530, 21)], 1, 0) == [9, 10]


def test_large_city_tables_come_in_pages(tmp_path, monkeypatch):
    import json
    import urllib.parse

    from pipeline import sources

    asked = []

    def download(url, timeout=0):
        at = int(urllib.parse.parse_qs(urllib.parse.urlparse(url).query)["$offset"][0])
        asked.append(at)
        return json.dumps([{"n": n} for n in range(at, min(at + 3, 7))]).encode()

    monkeypatch.setattr(sources, "download", download)
    monkeypatch.setattr(sources, "PAGE", 3)
    assert [r["n"] for r in sources.new_york(str(tmp_path), "t", "x", "1=1", "n")] == list(range(7)) and asked == [
        0,
        3,
        6,
    ]
