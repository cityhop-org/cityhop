import math

import pytest

from pipeline.geo import Projection, delta_line, runs_by_tile, signed_area, smallest_rect, split_at_tiles

TOWN = Projection(40.0, -100.0)


def undo(deltas):
    points, x, y = [], 0, 0
    for dx, dy in zip(deltas[::2], deltas[1::2]):
        x, y = x + dx, y + dy
        points.append((x / 10, y / 10))
    return points


@pytest.mark.parametrize("point", [(0, 0), (1234.5, -987.6), (-4000, 5000)])
def test_coordinates_round_trip(point):
    assert TOWN.to_local(*TOWN.to_latlon(*point)) == pytest.approx(point, abs=1e-6)


def test_origin_is_zero_and_north_is_up():
    assert TOWN.to_local(40.0, -100.0) == (0, 0)
    x, y = TOWN.to_local(40.01, -99.99)
    assert x == pytest.approx(853, abs=2) and y == pytest.approx(1113, abs=2)


def test_split_adds_points_at_borders_in_order():
    assert split_at_tiles([(500, 5), (1100, 5)]) == [(500, 5), (512, 5), (1024, 5), (1100, 5)]
    assert split_at_tiles([(1100, 5), (500, 5)]) == [(1100, 5), (1024, 5), (512, 5), (500, 5)]
    assert split_at_tiles([(-10, -20), (20, 10)]) == [(-10, -20), (0, -10), (10, 0), (20, 10)]


def test_split_leaves_lines_inside_or_ending_on_a_border_alone():
    for line in ([(1, 1), (511, 400)], [(0, 5), (512, 5)], [(5, 5), (5, 5)]):
        assert split_at_tiles(line) == line


def test_road_runs_join_up_across_tiles():
    runs = runs_by_tile([(-100, 10), (100, 10), (100, 600)])
    assert [tile for tile, _ in runs] == [(-1, 0), (0, 0), (0, 1)]
    assert runs[0][1][-1] == runs[1][1][0] == (0, 10)
    assert runs[1][1][-1] == runs[2][1][0] == (100, 512)


def test_road_that_leaves_and_comes_back_makes_three_runs():
    assert [tile for tile, _ in runs_by_tile([(500, 5), (520, 5), (500, 9)])] == [(0, 0), (1, 0), (0, 0)]


def test_delta_encoding():
    assert delta_line([(10, 20), (10.5, 19), (10.5, 19)]) == [100, 200, 5, -10, 0, 0]
    assert delta_line([(522, 1034)], 512, 1024) == [100, 100]


def test_delta_encoding_does_not_drift():
    points = [(i * 0.333, -i * 0.777) for i in range(500)]
    for (x, y), (a, b) in zip(points, undo(delta_line(points))):
        assert abs(x - a) <= 0.0501 and abs(y - b) <= 0.0501


def turned(w, h, angle, cx=50, cy=-20):
    c, s = math.cos(angle), math.sin(angle)
    return [
        (cx + x * c - y * s, cy + x * s + y * c)
        for x, y in ((-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2))
    ]


@pytest.mark.parametrize("w,h", [(30, 12), (12, 30)])
@pytest.mark.parametrize("angle", [0, 0.4, 2.5])
def test_smallest_rect_of_a_turned_rectangle(w, h, angle):
    u, length, depth, centre = smallest_rect(turned(w, h, angle))
    assert (length, depth) == pytest.approx((30, 12))
    assert centre == pytest.approx((50, -20))
    along = angle if w > h else angle + math.pi / 2
    assert abs(u[0] * math.cos(along) + u[1] * math.sin(along)) == pytest.approx(1)


@pytest.mark.parametrize(
    "radius,corners",
    [
        (10, 24),
        (3, 60),  # every side is about 30 cm
        (0.2, 40),  # every side is under the 5 cm limit
    ],
)
def test_smallest_rect_of_round_and_tiny_buildings(radius, corners):
    ring = [
        (radius * math.cos(2 * math.pi * i / corners), radius * math.sin(2 * math.pi * i / corners))
        for i in range(corners)
    ]
    _, length, depth, centre = smallest_rect(ring)
    assert length == pytest.approx(2 * radius, rel=0.02) and depth == pytest.approx(2 * radius, rel=0.02)
    assert centre == pytest.approx((0, 0), abs=0.01 * radius)


def test_smallest_rect_survives_repeated_points():
    _, length, depth, _ = smallest_rect([(0, 0), (0, 0), (8, 0), (8, 5), (0, 5)])
    assert (length, depth) == pytest.approx((8, 5))
    assert smallest_rect([(3, 4)] * 4)[1:] == (0, 0, (3, 4))


def test_signed_area():
    assert signed_area([(0, 0), (4, 0), (4, 3), (0, 3)]) == 12
    assert signed_area([(0, 3), (4, 3), (4, 0), (0, 0)]) == -12
