"""Made-up roofs, scanned from above: does the measuring find what was built?"""

import math

import numpy as np

from pipeline import laser


def scan(height, box=(0, 0, 60, 60), ring=None, moved=(0, 0), ground=10.0, each=5, seed=1):
    """Points as a laser scan has them: height(x, y) inside the ring, ground around it, a few centimetres of noise."""
    r = np.random.default_rng(seed)
    n = int((box[2] - box[0]) * (box[3] - box[1]) * each)
    x, y = r.uniform(box[0], box[2], n), r.uniform(box[1], box[3], n)
    hit = laser.inside(ring, x - moved[0], y - moved[1])
    z = np.where(hit, ground + height(x - moved[0], y - moved[1]), ground) + r.normal(0, 0.03, n)
    return np.column_stack([x, y, z, ~hit, np.ones(n)])


HOUSE = [(20, 20), (40, 20), (40, 32), (20, 32)]  # 20 m along x, 12 m deep


def measure(points, ring=HOUSE):
    return laser.measure(ring, points, points[points[:, 3] > 0])


def test_flat_roof():
    m = measure(scan(lambda x, y: np.full(len(x), 6.0), ring=HOUSE))
    assert m["roof"] == "flat" and abs(m["wall"] - 6) < 0.1


def test_gable_with_the_ridge_along_the_long_side():
    m = measure(scan(lambda x, y: 3 + 0.4 * (6 - abs(y - 26)), ring=HOUSE))
    assert m["roof"] == "gable" and abs(m["wall"] - 3) < 0.4 and abs(m["rise"] - 2.4) < 0.6
    assert min(m["ridge"], math.pi - m["ridge"]) < 0.1


def test_hip_roof():
    m = measure(scan(lambda x, y: 3 + 0.5 * np.minimum(6 - abs(y - 26), 10 - abs(x - 30)), ring=HOUSE))
    assert m["roof"] == "hip" and abs(m["wall"] - 3) < 0.5


def test_a_lift_house_or_a_low_wing_does_not_decide_the_height():
    assert abs(measure(scan(lambda x, y: np.where((x < 24) & (y < 24), 23.0, 20.0), ring=HOUSE))["wall"] - 20) < 0.2
    assert abs(measure(scan(lambda x, y: np.where(x < 30, 6.0, 40.0), ring=HOUSE))["wall"] - 40) < 0.2


def test_not_sure_says_so():
    empty = scan(lambda x, y: np.zeros(len(x)), ring=HOUSE)
    empty[:, 3] = 1
    assert measure(empty) == "nothing stood here"
    assert measure(scan(lambda x, y: np.full(len(x), 6.0), ring=HOUSE, each=0.05)) == "too few points"
    crown = scan(lambda x, y: np.full(len(x), 6.0), ring=HOUSE)
    top = laser.inside(HOUSE, crown[:, 0], crown[:, 1])
    crown[top, 2] += np.random.default_rng(2).uniform(0, 8, top.sum())
    assert measure(crown) == "too rough"


def test_an_outline_that_is_off_is_moved_onto_the_building():
    line = [200, 200, 200, 0, 0, 120, -200, 0]  # HOUSE in the tile format
    points = scan(lambda x, y: np.full(len(x), 6.0), ring=HOUSE, moved=(2, -1))
    found, why = laser.square([[56, 1, 0, line]], points)
    assert abs(why["outlines moved"][0] - 2) <= 0.5 and abs(why["outlines moved"][1] + 1) <= 0.5
    assert found == [1, [60], [1]] or abs(found[1][0] - 60) <= 1


def test_rows_canopies_and_newer_buildings_keep_what_they_have():
    line, points = [200, 200, 200, 0, 0, 120, -200, 0], scan(lambda x, y: np.full(len(x), 6.0), ring=HOUSE)
    b = [[56, 2, 0, [300, 260, 200, 120, 0, 1]], [50, 4, 0, line, "canopy", "", []], [56, 1, 0, line]]
    assert laser.square(b, points, [False, False, True])[0][:3] == [3, [0, 0, 0], [0, 0, 0]]


def test_the_small_numbers():
    m = {"wall": 3.02, "rise": 2.41, "ridge": math.pi / 2, "roof": "gable"}
    assert laser.packed(m, 1) == (30, 24 * 16 + 4)
    assert laser.packed({**m, "roof": "hip"}, 1) == (30, 24 * 16 + 8 + 4)
    assert laser.packed(m, 0) == (42, 0)  # drawn flat: half way up
    assert laser.packed({**m, "wall": 0.8}, 1) == (0, 0) and laser.packed("too rough", 1) == (0, 0)


def test_a_roof_taken_for_noise_counts_and_a_bird_does_not():
    r = np.random.default_rng(3)
    roof = np.column_stack([r.uniform(0, 20, 2000), r.uniform(0, 20, 2000), 180 + r.normal(0, 0.05, 2000)])
    birds = np.column_stack([r.uniform(0, 400, 60), r.uniform(0, 400, 60), r.uniform(100, 400, 60)])
    low = np.column_stack([r.uniform(0, 20, 50), r.uniform(0, 20, 50), np.zeros(50)])
    rest = lambda p, noise: np.column_stack([p, np.zeros(len(p)), np.ones(len(p)), np.full(len(p), noise)])
    kept = laser.without_birds(np.concatenate([rest(roof, 1), rest(birds, 1), rest(low, 0)]))
    assert kept.shape[1] == 5 and (kept[:, 2] < 1).sum() == 50
    assert ((kept[:, 2] > 179) & (kept[:, 2] < 181)).sum() > 1900
    assert len(kept) < 2055


def test_halls_below_a_tower_are_not_the_tower():
    line = [200, 200, 200, 0, 0, 120, -200, 0]
    points = scan(lambda x, y: np.full(len(x), 15.0), ring=HOUSE)
    found, why = laser.square([[1500, 0, 0, line]], points)
    assert found[1] == [0] and why["lower than the map says"] == 1, "the map knows it is 150 m high"
    assert abs(laser.square([[70, 0, 0, line]], points)[0][1][0] - 150) < 2, "7 m was our guess"
