import math

from pipeline import kinds
from pipeline.buildings import HOUSE, OFFICE, PLACE, TOWNHOUSES, classify, read_building
from pipeline.tiles import Road


def block(x, y, length=45, depth=16, n=1, zone="", roof=(110, 105, 100), **tags):
    ring = [(x, y), (x + length, y), (x + length, y + depth), (x, y + depth), (x, y)]
    b = read_building({"id": n, "tags": {"building": "yes", **tags}}, ring)
    classify(b, roof)
    b.zone = zone
    return b


def what(b):
    return b.place or b.kind


AISLE = [Road([(-50, -15), (200, -15)], 4.5, "", "service", True)]


def settle(blocks, roads=(), heights={}):
    kinds.settle(blocks, lambda b: list(roads), lambda b: heights.get(b.id, (0, None)))
    return [what(b) for b in blocks]


def test_equal_neighbours_get_one_kind_whatever_the_colour_of_the_roof():
    row = [block(0, 40 * n, n=n, roof=(90, 90, 90) if n % 2 else (200, 200, 200)) for n in range(4)]
    assert len({what(b) for b in row}) == 2  # a guess by roof colour splits them
    assert settle(row) == [TOWNHOUSES] * 4


def test_a_business_zone_with_a_car_park_is_an_office_and_homes_are_not():
    assert settle([block(0, 0, zone="commercial")], AISLE) == [OFFICE]
    assert settle([block(0, 0, zone="residential"), block(0, 60, n=2, zone="residential")]) == [TOWNHOUSES] * 2
    assert settle([block(0, 0, zone="residential")], AISLE) == ["flats"]
    assert settle([block(0, 0, building="apartments")]) == [TOWNHOUSES]


def test_small_offices_among_houses_are_brick_ones():
    houses = [block(20 * n - 90, 60, 14, 11, 10 + n) for n in range(9)]
    assert all(b.kind == HOUSE for b in houses)
    assert settle([block(0, 0, zone="commercial"), *houses], AISLE)[0] == kinds.BRICK


def test_a_measured_height_decides():
    low, high = (4.1, False), (12, True)
    assert (
        settle([block(0, 40 * n, n=n, zone="commercial") for n in range(2)], heights={0: low, 1: low})
        == [kinds.BRICK] * 2
    )
    assert (
        settle([block(0, 40 * n, n=n, zone="commercial") for n in range(2)], heights={0: high, 1: high})
        == [TOWNHOUSES] * 2
    )
    b = block(0, 0, zone="commercial")
    settle([b], AISLE, {1: (12, True)})
    assert (what(b), b.height) == (OFFICE, 12)  # the same height beside a car park is an office
    row = [block(0, 40 * n, n=n, zone="residential") for n in range(3)]
    settle(row, heights={0: (4.2, True), 1: (11, True)})
    assert [what(b) for b in row] == [kinds.BRICK, TOWNHOUSES, TOWNHOUSES] and row[
        2
    ].height == 11  # an unmeasured one follows its row


def test_a_low_office_belongs_to_the_brick_ones_beside_it():
    a, b = block(0, 0, zone="commercial"), block(0, 60, 52, 20, 2, zone="commercial")
    assert (
        settle([a, b, block(0, 200, n=3, zone="commercial")], AISLE, {1: (4.1, False), 2: (4.2, False), 3: (4, False)})
        == [OFFICE] * 3
    )  # alone by a car park: a plain office
    houses = [block(20 * n - 90, -60, 14, 11, 10 + n) for n in range(4)]
    assert settle([a, b, *houses], AISLE, {1: (4.1, False), 2: (4.2, False)})[:2] == [kinds.BRICK] * 2


def test_tags_and_odd_shapes_are_left_alone():
    shop, church = block(0, 0, shop="convenience"), block(0, 60, n=2)
    church.kind, church.place = PLACE, "church"
    bent = read_building(
        {"id": 3, "tags": {"building": "yes"}},
        [(0, 200), (40, 200), (40, 240), (30, 240), (30, 212), (0, 212), (0, 200)],
    )
    before = [what(b) for b in (shop, church, bent)]
    assert settle([shop, church, bent], AISLE) == before


def test_groups_hold_neighbours_of_one_size():
    some = [
        kinds.block(b)
        for b in (
            block(0, 0),
            block(0, 40, n=2),
            block(0, 80, 46, 15.5, 3),
            block(0, 120, 60, 16, 4),
            block(500, 0, n=5),
        )
    ]
    assert sorted(len(g) for g in kinds.groups(some)) == [1, 1, 3] and math.isclose(some[0].length, 45)
