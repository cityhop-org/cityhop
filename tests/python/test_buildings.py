import pytest
import math

from made_up_town import projection

from pipeline import buildings, county, tiles
from pipeline.buildings import HOUSE, OFFICE, SHOP, TOWNHOUSES, add_place, classify, join_rows, read_building
from pipeline.tiles import Road, encode_building

GREY, WHITE = (110, 105, 100), (235, 235, 230)


def building(w, h, tag="yes", **tags):
    ring = [(0, 0), (w, 0), (w, h), (0, h), (0, 0)]
    return read_building({"id": 1, "tags": {"building": tag, **tags}}, ring)


def test_explicit_townhouse_count():
    b = building(32, 22)
    classify(b, GREY, override={"town": True, "units": 2})
    assert b.kind == TOWNHOUSES
    assert encode_building(b, 0, 0)[3][6] == 2


def road(y, width=8):
    return Road([(-50, y), (100, y)], width, "", "residential")


def test_normal_house_stays_a_house():
    for tag in ("yes", "house"):
        b = building(14, 11, tag)
        classify(b, GREY)
        assert (b.kind, b.height, b.row) == (HOUSE, 5.6, None)


def test_white_roofed_shop_is_commercial():
    b = building(18, 15)
    classify(b, WHITE)
    assert (b.kind, b.height, b.row) == (OFFICE, 5, None)


def test_white_roof_on_a_tagged_house_changes_nothing():
    b = building(14, 11, "house")
    classify(b, WHITE)
    assert b.kind == HOUSE


def with_place(b, **tags):
    add_place(b, {"name": "Test Place", **tags}, 4, 5)
    classify(b, GREY)
    return b


def test_own_tag_makes_a_shop():
    b = building(18, 15, shop="bakery", name="Test Bakery")
    classify(b, GREY)
    assert (b.kind, b.height, b.signs) == (SHOP, 5, [(9, 7.5, "Test Bakery", "shop")])
    b = building(18, 15, amenity="bank")
    classify(b, GREY)
    assert (b.kind, b.signs) == (SHOP, [])


def test_shop_height():
    assert with_place(building(50, 40), shop="toys").height == 7
    assert with_place(building(18, 15, **{"building:levels": "2"}), shop="toys").height == 7.6


def test_places_that_are_not_storefronts():
    for amenity in ("school", "place_of_worship", "fire_station", "library", "community_centre"):
        b = with_place(building(18, 15), amenity=amenity)
        assert (b.kind, b.signs) == (OFFICE, []), amenity
    assert with_place(building(14, 11), amenity="atm").kind == HOUSE
    assert with_place(building(18, 15, "roof"), amenity="fuel").kind == OFFICE


def test_office_inside_homes_changes_nothing():
    for tag in ("apartments", "yes"):
        b = with_place(building(50, 12, tag), office="company")
        assert (b.kind, b.signs) == (TOWNHOUSES, []), tag
    b = with_place(building(40, 30, "apartments"), office="company")
    assert (b.kind, b.signs) == (OFFICE, [])


def test_mixed_use_keeps_its_height_and_gets_signs():
    b = with_place(building(18, 15, **{"building:levels": "4"}), amenity="cafe")
    assert (b.kind, b.height, b.signs) == (OFFICE, 15.2, [(4, 5, "Test Place", "cafe")])
    b = with_place(building(50, 12, "apartments"), shop="toys")
    assert (b.kind, b.height, len(b.signs)) == (OFFICE, 11, 1)


def test_apartments_row_becomes_townhouses():
    b = building(50, 12, "apartments")
    assert b.kind == OFFICE
    classify(b, GREY)
    assert (b.kind, b.height) == (TOWNHOUSES, 9)
    assert b.row[1:3] == (50, 12)


@pytest.mark.parametrize(
    "w,h,roof,tags",
    [
        (40, 30, GREY, {}),  # too deep
        (24, 18, GREY, {}),  # too short for its depth
        (50, 12, WHITE, {}),  # flat white roof
        (50, 12, GREY, {"office": "company"}),
    ],
)
def test_other_apartments_stay_as_they_are(w, h, roof, tags):
    b = building(w, h, "apartments", **tags)
    classify(b, roof)
    assert (b.kind, b.row) == (OFFICE, None)


def test_garages_face_the_nearest_small_road():
    sides = []
    for roads in ([road(-10)], [road(22)], [road(-10), road(20, width=14)]):  # wide roads do not count
        b = building(50, 12, "apartments")
        classify(b, GREY, roads)
        sides.append(b.row[4])
    assert sides == [-1, 1, -1]


def test_overrides_force_a_row_and_its_garage_side():
    b = building(20, 12, "house")
    classify(b, WHITE, [road(-10)], {"town": True, "garage": "N"})
    assert b.kind == TOWNHOUSES and b.row[4] == 1
    classify(b, WHITE, [road(-10)], {"town": True, "garage": "S"})
    assert b.row[4] == -1


def test_reading_tags_and_shape():
    assert building(3, 3) is None
    assert building(50, 40).kind == OFFICE
    assert building(5, 5, "shed").height == 3
    assert building(14, 11, "house", **{"building:levels": "3"}).height == 9
    assert building(14, 11, "house", **{"building:levels": "two"}).height == 5.6
    clockwise = read_building({"id": 1, "tags": {"building": "yes"}}, [(0, 0), (0, 9), (9, 9), (9, 0), (0, 0)])
    assert clockwise.area == 81 and clockwise.ring == [(9, 0), (9, 9), (0, 9), (0, 0)]


def test_big_city_trusts_heights_on_the_map():
    from pipeline.buildings import HOUSE, OFFICE, PLACE, SHOP, big_city, read_building

    ring = [(0, 0), (8, 0), (8, 20), (0, 20), (0, 0)]

    def made(kind, place="", **tags):
        b = read_building({"id": 1, "tags": {"building": "yes", **tags}}, list(ring))
        b.kind, b.place, b.height = kind, place, 5
        big_city(b)
        return b.kind, b.height

    assert made(HOUSE, height="16.4") == (OFFICE, 16.4)
    assert made(SHOP, height="60") == (OFFICE, 60)
    assert made(SHOP, height="5.5") == (SHOP, 5.5)
    assert made(PLACE, "canopy", height="40") == (PLACE, 5)
    assert made(SHOP, height="tall") == (SHOP, 5)


def test_nonsense_numbers_on_the_map_are_ignored():
    from pipeline.buildings import number

    assert [number(t, 1000) for t in ("12.5", "12.5 ", None, "", "nan", "inf", "-3", "tall", "99999")] == [
        12.5,
        12.5,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
    ]


def test_a_short_block_in_line_with_townhouses_is_one_too():
    def block(x, y, length, depth, n, turn=0, **tags):
        c, s = math.cos(turn), math.sin(turn)
        ring = [
            (x + a * c - b * s, y + a * s + b * c)
            for a, b in ((0, 0), (length, 0), (length, depth), (0, depth), (0, 0))
        ]
        b = read_building({"id": n, "tags": {"building": "yes", **tags}}, ring)
        classify(b, (110, 105, 100))
        return b

    row, short, turned, far, home = (
        block(0, 0, 40, 15, 1),
        block(0, 25, 26, 16, 2),
        block(60, 0, 26, 16, 3, 1),
        block(0, 300, 26, 16, 4),
        block(44, 0, 15, 12, 5),
    )
    shop = block(0, 45, 26, 16, 6, shop="convenience")
    assert row.kind == TOWNHOUSES and short.kind == HOUSE
    assert join_rows([row, short, turned, far, home, shop], lambda b: []) == 1
    assert (short.kind, short.height) == (TOWNHOUSES, 9) and round(short.row[1]) == 26
    assert [b.kind for b in (turned, far, home)] == [HOUSE] * 3 and shop.kind != TOWNHOUSES


def test_colours_people_write_on_the_map():
    assert buildings.colour("#FFD700") == (255, 215, 0) and buildings.colour("#fff") == (255, 255, 255)
    assert buildings.colour(" Gold ") == buildings.COLOURS["gold"]
    for odd in (None, "", "#12", "#zzzzzz", "nice"):
        assert buildings.colour(odd) is None


def test_what_the_map_says_about_looks_goes_into_the_square():
    hotel = building(
        60, 40, "hotel", **{"building:colour": "gold", "building:material": "mirror", "roof:colour": "#102030"}
    )
    plain, casino = building(14, 11), building(60, 40, "yes", amenity="casino")
    assert county.made_up(hotel) == (16, 32, 48), "the map knows its roof"
    square = tiles.encode_tile(tiles.Tile(buildings=[plain, hotel, casino]), 0, 0, lambda x, y: 0, [])
    assert square["c"] == [[1, 0xD4A83C, 1, 1], [2, -1, 0, 1]]
    assert "c" not in tiles.encode_tile(tiles.Tile(buildings=[plain]), 0, 0, lambda x, y: 0, [])


def placed(x, y, w, h):
    return read_building(
        {"id": 1, "tags": {"building": "yes"}}, [(x, y), (x + w, y), (x + w, y + h), (x, y + h), (x, y)]
    )


def test_a_full_square_of_houses_is_no_downtown():
    # New neighborhoods in Las Vegas have more than 30 percent of the ground built on.
    alone = [placed(18 * i, 24 * j, 15, 20) for i in range(20) for j in range(20)]
    rows = [placed(15 * i, 24 * j, 15, 20) for i in range(20) for j in range(20)]  # wall to wall
    halls = [placed(110 * i, 110 * j, 100, 100) for i in range(4) for j in range(4)]
    assert not county.is_dense(alone)
    assert county.is_dense(rows) and county.is_dense(halls)
    assert not county.is_dense(rows[:50])


def test_streets_for_feet_are_there_and_a_long_covered_one_has_a_roof():
    def street(n, y, length, **tags):
        points = [projection.to_latlon(10, y), projection.to_latlon(10 + length, y)]
        tags = {"highway": "pedestrian", "name": f"Made-up Walk {n}", **tags}
        return {"type": "way", "id": n, "geometry": [{"lat": a, "lon": b} for a, b in points], "tags": tags}

    ways = [
        street(1, 50, 200, covered="yes"),
        street(2, 90, 200),
        street(3, 130, 20, covered="yes"),
        street(4, 170, 200, area="yes"),
    ]
    found, *_ = tiles.sort_into_tiles(ways, projection)
    square = tiles.encode_tile(found[0, 0], 0, 0, lambda x, y: 0, [])
    assert [r[:1] + r[2:3] for r in square["r"]] == [[60, 1]] * 3, "for feet, and a square is no street"
    assert square["a"] == [[100, 500, 2000, 0]]


def test_a_house_as_high_as_a_mountain_gets_the_usual_height():
    """One in Georgia had its house number as its number of floors, and stood 3,285 m high."""
    ring = [(0, 0), (12, 0), (12, 10), (0, 10), (0, 0)]
    made = lambda **tags: read_building({"id": 1, "tags": {k.replace("_", ":"): v for k, v in tags.items()}}, ring)
    for levels in ("1095", "101", "-1", "11"):
        assert made(building="house", building_levels=levels).height == made(building="house").height == 5.6, levels
    assert made(building="house", height="330").height == 5.6
    assert made(building="house", height="330").measured == 0  # or it would come back for a dense city
    assert made(building="house", building_levels="4").height == 12
    assert made(building="residential", building_levels="30").height == 90  # a tower with homes
