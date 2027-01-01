from pipeline import measured
from pipeline.geo import Projection

P = Projection(33.9, -84.3)


def feature(x, y, size, height, eave=None, roof="Flat"):
    corners = [(x, y), (x + size, y), (x + size, y + size), (x, y + size), (x, y)]
    ring = [[lon, lat] for lat, lon in (P.to_latlon(*c) for c in corners)]
    return {"attributes": {"BLDGHEIGHT": height, "EAVEHEIGHT": eave, "ROOFFORM": roof}, "geometry": {"rings": [ring]}}


def square(x, y, size):
    return [(x, y), (x + size, y), (x + size, y + size), (x, y + size)], (x + size / 2, y + size / 2)


def test_flat_roof_uses_full_height_and_pitched_uses_eaves():
    h = measured.Heights([feature(0, 0, 20, 100), feature(100, 0, 20, 30, 20, "Hip")], P)
    assert abs(h.wall_height(*square(1, 1, 18)) - 30.48) < 0.01
    assert abs(h.wall_height(*square(101, 1, 18)) - 6.096) < 0.01


def test_no_match_or_silly_height_gives_none():
    h = measured.Heights([feature(0, 0, 20, 2)], P)
    assert h.wall_height(*square(0, 0, 20)) is None
    assert h.wall_height(*square(500, 500, 20)) is None


def test_largest_overlapping_building_wins():
    h = measured.Heights([feature(0, 0, 40, 100), feature(15, 15, 5, 300)], P)
    assert abs(h.wall_height(*square(0, 0, 40)) - 30.48) < 0.01


def test_slope_is_taken_off():
    class B:
        ring, centre = square(0, 0, 20)
        height, kind = 5, 0

    b = B()
    assert measured.apply([b], measured.Heights([feature(0, 0, 20, 100)], P), lambda x, y: x / 10) == 1
    assert abs(b.height - 29.48) < 0.01


def test_unlikely_heights_for_homes():
    class B:
        ring, centre = square(0, 0, 20)
        height, kind = 9, 2

    low, tall = B(), B()
    flat = lambda x, y: 0
    assert measured.apply([low], measured.Heights([feature(0, 0, 20, 9)], P), flat) == 0 and low.height == 9
    tall.kind = 1
    measured.apply([tall], measured.Heights([feature(0, 0, 20, 100)], P), flat)
    assert tall.kind == 0
