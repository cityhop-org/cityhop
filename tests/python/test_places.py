"""Which buildings become a recognisable place, and which must not."""

import pytest
from made_up_town import projection, rect, way

from pipeline import measured, places
from pipeline.buildings import HOUSE, OFFICE, PLACE, SHOP, TOWNHOUSES, classify
from pipeline.tiles import sort_into_tiles

GREY = (110, 105, 100)


def node(id, x, y, **tags):
    lat, lon = projection.to_latlon(x, y)
    return {"type": "node", "id": id, "lat": lat, "lon": lon, "tags": tags}


def town(*elements, wall=None):
    """{building id: building} after every step. wall: measured height for all of them, in metres."""
    tiles, *_ = sort_into_tiles(elements, projection)
    found = [b for t in tiles.values() for b in t.buildings]
    for b in found:
        classify(b, GREY)
    if wall:

        class Same:
            wall_height = staticmethod(lambda ring, centre: wall)

        measured.apply(found, Same, lambda x, y: 0)
    places.finish(tiles)
    return {b.id: b for b in found + [b for t in tiles.values() for b in t.buildings]}


def one(w=20, h=15, wall=None, points=(), **tags):
    return town(way(1, rect(50, 50, w, h), **{"building": "yes", **tags}), *points, wall=wall)[1]


@pytest.mark.parametrize(
    "tags,size,place",
    [
        ({"building": "roof", "amenity": "fuel"}, (30, 10), "canopy"),
        ({"building": "roof"}, (30, 10), "roof"),
        ({"amenity": "fuel"}, (30, 15), "store"),
        ({"building": "church"}, (30, 15), "church"),
        ({"building": "church", "religion": "jewish"}, (30, 15), "worship"),
        ({"amenity": "place_of_worship", "religion": "christian"}, (30, 15), "church"),
        ({"amenity": "place_of_worship"}, (30, 15), "worship"),
        ({"building": "parking"}, (60, 40), "parking"),
        ({"amenity": "parking"}, (60, 40), "parking"),
        ({"amenity": "fast_food"}, (25, 12), "fast_food"),
        ({"amenity": "bank"}, (25, 12), "bank"),
        ({"shop": "supermarket"}, (60, 50), "market"),
        ({"building": "school"}, (60, 50), "school"),
        ({"amenity": "fire_station"}, (25, 20), "fire_station"),
        ({"tourism": "hotel"}, (60, 20), "hotel"),
        ({"building": "apartments"}, (60, 25), "flats"),
    ],
)
def test_tags_give_the_type(tags, size, place):
    b = one(*size, **tags)
    assert (b.kind, b.place) == (PLACE, place)


@pytest.mark.parametrize(
    "tags,size,kind",
    [
        ({}, (14, 11), HOUSE),
        ({}, (60, 40), OFFICE),
        ({"building": "commercial"}, (30, 20), OFFICE),
        ({"amenity": "restaurant", "name": "Test Grill"}, (25, 12), SHOP),
        ({"shop": "mall", "building": "retail"}, (90, 90), SHOP),
        ({"shop": "supermarket"}, (20, 15), SHOP),  # a corner shop, not a big box
    ],
)
def test_no_type_without_a_supporting_tag(tags, size, kind):
    b = one(*size, **tags)
    assert (b.kind, b.place) == (kind, "")


def test_drive_through_only_when_tagged():
    assert one(amenity="fast_food", drive_through="yes").drive
    assert not one(amenity="fast_food").drive


def test_only_tenant_decides_but_a_shared_building_stays_a_shop():
    burger = node(2, 55, 55, amenity="fast_food", name="Test Burger")
    b = one(points=[burger])
    assert (b.place, b.name) == ("fast_food", "Test Burger")
    b = one(points=[burger, node(3, 60, 55, amenity="cafe", name="Test Cafe")])
    assert (b.kind, b.place) == (SHOP, "")


def test_fuel_point_beside_a_roof_and_its_store():
    found = town(
        way(1, rect(50, 50, 30, 10), building="roof"),
        way(2, rect(55, 25, 18, 10), building="yes"),
        way(3, rect(200, 25, 18, 10), building="yes"),
        node(4, 65, 62, amenity="fuel", name="Test Fuel"),
    )
    assert [(found[i].place, found[i].name) for i in (1, 2, 3)] == [
        ("canopy", "Test Fuel"),
        ("store", "Test Fuel"),
        ("", ""),
    ]


def test_store_is_not_a_house_or_a_car_wash():
    found = town(
        way(1, rect(50, 50, 30, 10), building="roof", amenity="fuel"),
        way(2, rect(55, 25, 18, 10), building="house"),
        way(3, rect(85, 50, 10, 7), building="commercial"),
        node(4, 90, 53, amenity="car_wash"),
    )
    assert not found[2].place and not found[3].place


def test_covered_pump_lanes_show_where_the_roof_is():
    lanes = [way(10 + i, [(80, 50 + 9 * i), (98, 50 + 9 * i)], highway="service", covered="yes") for i in range(4)]
    found = town(way(1, rect(50, 50, 16, 34), building="yes", amenity="fuel", name="Test Fuel"), *lanes)
    roof = found[0]
    assert found[1].place == "store" and roof.place == "canopy" and roof.name == "Test Fuel"
    assert roof.area == pytest.approx(18 * 35, abs=1) and roof.centre == pytest.approx((89, 63.5), abs=0.1)


def test_every_station_gets_a_roof_on_open_ground():
    street = way(5, [(0, 40), (300, 40)], highway="residential", name="Long Street")
    alone = town(way(1, rect(50, 60, 16, 14), building="yes", amenity="fuel"), street)
    assert alone[0].place == "canopy" and alone[1].place == "store"
    strip = town(
        way(1, rect(50, 60, 90, 20), building="retail"), node(2, 60, 70, amenity="fuel", name="Test Fuel"), street
    )
    assert strip[1].kind != PLACE and strip[0].name == "Test Fuel"  # a strip of shops stays one
    for found in (alone, strip):
        assert all(y > 45 for _, y in found[0].ring)
        assert not any(
            places.inside(p, found[1].ring) or places.inside(q, found[0].ring)
            for p in found[0].ring
            for q in found[1].ring
        )


def test_a_fuel_building_cars_drive_through_is_the_roof():
    lane = way(2, [(65, 30), (65, 90)], highway="service")
    assert town(way(1, rect(50, 50, 30, 12), building="yes", amenity="fuel"), lane)[1].place == "canopy"


def test_measured_heights_keep_the_type_and_skip_open_roofs():
    assert one(30, 10, wall=18, building="roof", amenity="fuel").height == 5
    assert one(60, 40, wall=9, building="parking").height == 9
    assert one(60, 40, wall=70, building="parking").height == 12  # that is the tower next door
    assert one(30, 15, wall=8, building="church").place == "church"


def test_tall_offices_are_towers():
    assert one(50, 40, wall=40, building="office").place == "tower"
    assert one(50, 40, wall=12, building="office").kind == OFFICE
    assert one(50, 40, wall=40).kind == OFFICE  # no tag says what it is


def test_repeated_plain_rectangles_are_flats():
    pair = [way(i, rect(50, 50 + 40 * i, 32, 16), building="yes") for i in (1, 2)]
    assert [b.place for b in town(*pair, wall=6).values()] == ["flats", "flats"]
    assert one(32, 15, wall=6).kind == HOUSE  # alone and low: a big house
    assert one(32, 15, wall=11).place == "flats"  # three storeys
    offices = way(9, rect(0, 0, 400, 400), landuse="commercial")
    assert not any(b.place for b in town(*pair, offices, wall=6).values())


def test_big_house_with_wings_stays_a_house():
    shape = [(0, 0), (30, 0), (30, 14), (20, 14), (20, 22), (12, 22), (12, 14), (0, 14), (0, 0)]
    twins = [way(i, [(x + 50, y + 60 * i) for x, y in shape], building="yes") for i in (1, 2)]
    assert {b.kind for b in town(*twins, wall=9).values()} == {HOUSE}


def test_a_row_tagged_apartments_stays_a_row():
    assert one(45, 13, building="apartments").kind == TOWNHOUSES
