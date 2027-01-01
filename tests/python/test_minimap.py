from pipeline import minimap
from pipeline.geo import Projection

P = Projection(33.9, -84.3)


def feature(name, half):
    ring = [
        [lon, lat]
        for lat, lon in (
            P.to_latlon(*c) for c in [(-half, -half), (half, -half), (half, half), (-half, half), (-half, -half)]
        )
    ]
    return {"attributes": {"BASENAME": name}, "geometry": {"rings": [ring]}}


def test_simplify_keeps_corners_and_drops_straight_points():
    assert minimap.simplify([(0, 0), (50, 1), (100, 0), (100, 100)], 6) == [(0, 0), (100, 0), (100, 100)]


def test_make_sorts_roads_and_stores_whole_metres():
    out = minimap.make(
        {"name": "Here, GA"},
        [(13, [(0, 0), (100, 0)]), (8, [(0, 0), (0, 40)]), (2, [(0, 0), (9, 9)])],
        [feature("Big", 5000)],
        [feature("Here", 1000), feature("Speck", 50)],
        P,
    )
    assert out["town"] == "Here" and out["main"] == [[0, 0, 100, 0]] and out["side"] == [[0, 0, 0, 40]]
    assert out["counties"][0][0] == "Big" and out["counties"][0][1] == [0, 0]
    assert len(out["cities"][0][2]) == 1 and out["cities"][1][2] == []


def test_pieces_of_a_street_become_one_line():
    from pipeline.minimap import joined

    street = [[(0, 0), (100, 0)], [(200, 5), (300, 0)], [(100, 0), (200, 5)]]
    corner = [(100, 0), (100, 90)]
    found = joined([*street, corner])
    assert sorted(map(len, found)) == [2, 4]
    assert [(0, 0), (100, 0), (200, 5), (300, 0)] in found
    loop = [[(0, 0), (50, 20)], [(50, 20), (60, 70)], [(60, 70), (0, 0)]]
    assert sum(len(p) - 1 for p in joined(loop)) == 3  # a ring has no beginning, and nothing may be lost
