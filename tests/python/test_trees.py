"""Made-up trees, scanned from above: are they found, and is everything else left alone?"""

import gzip
import json
import math

import numpy as np

from pipeline import trees
from pipeline.laser import inside

GROUND = 20.0
HOUSE = [[60, 1, 0, [2000, 2000, 200, 0, 0, 120, -200, 0]]]  # 20 x 12 m, from 200, 200


def scan(things=(), box=(180, 180, 260, 260), each=6, slope=0.0):
    """Points of a piece of land. A thing is (which x, y it covers, lowest, highest point over the ground there, share of pulses that go on)."""
    r = np.random.default_rng(3)
    n = int((box[2] - box[0]) * (box[3] - box[1]) * each)
    x, y = r.uniform(box[0], box[2], n), r.uniform(box[1], box[3], n)
    up, ground, last = np.zeros(n), np.ones(n), np.ones(n)
    for covers, low, high, through in things:
        hit = covers(x, y)
        up = np.where(hit, r.uniform(low(x, y), high(x, y) + 0.02), up)
        ground[hit] = 0
        last[hit] = r.random(hit.sum()) > through
    return np.column_stack([x, y, GROUND + slope * x + up + r.normal(0, 0.03, n), ground, last])


def tree(x, y, height, width):
    off = lambda a, b: np.hypot(a - x, b - y) / (width / 2)
    return (
        lambda a, b: off(a, b) < 1,
        lambda a, b: np.full(len(a), height * 0.4),
        lambda a, b: height * (1 - 0.4 * np.minimum(off(a, b), 1) ** 2),
        0.5,
    )


def solid(covers, height, low=None):
    flat = lambda z: lambda a, b: np.full(len(a), z)
    return covers, flat(height if low is None else low), flat(height), 0


def test_trees_of_all_sizes_are_found_where_they_stand_also_on_a_slope():
    real = [(200, 200, 8, 5), (215, 203, 14, 9), (240, 230, 25, 12)]
    found = trees.find(scan([tree(*t) for t in real], slope=0.2), [])
    assert len(found) == 3
    for x, y, height, width in real:
        near = found[np.hypot(found[:, 0] - x, found[:, 1] - y).argmin()]
        assert np.hypot(near[0] - x, near[1] - y) < 1 and abs(near[2] - height) < 1 and abs(near[3] - width) < 1.5


def test_two_crowns_that_touch_are_two_trees():
    assert len(trees.find(scan([tree(210, 210, 12, 8), tree(217.5, 210, 11, 8)]), [])) == 2


def test_empty_land_has_no_trees_and_no_scan_is_not_the_same_as_none():
    assert len(trees.find(scan(), [])) == 0
    assert trees.find(np.zeros((0, 5)), []) is None


def test_bushes_cars_poles_and_wires_are_not_trees():
    bush = tree(200, 200, 2.5, 4)
    car = solid(lambda x, y: (abs(x - 220) < 1) & (abs(y - 200) < 2.3), 1.6)
    pole = solid(lambda x, y: np.hypot(x - 240, y - 200) < 0.5, 9, 0)
    wire = (lambda x, y: abs(y - 230) < 0.5, *(lambda a, b, z=z: np.full(len(a), z) for z in (8.0, 8.3)), 0.9)
    assert len(trees.find(scan([bush, car, pole, wire]), [])) == 0


def test_a_building_is_no_tree_mapped_or_not():
    ring = [(200, 200), (220, 200), (220, 212), (200, 212)]
    roof = solid(lambda x, y: inside(ring, x, y), 7)
    assert len(trees.find(scan([roof]), HOUSE)) == 0
    assert len(trees.find(scan([roof]), [])) == 0  # smooth, so it is no tree either
    beside = trees.find(scan([roof, tree(230, 206, 10, 7)]), HOUSE)
    assert len(beside) == 1 and abs(beside[0][0] - 230) < 1


def test_the_outline_of_a_row_of_townhouses():
    ring = trees.ring_of([56, 2, 0, [300, 260, 200, 120, 0, 1]])
    assert sorted((round(x), round(y)) for x, y in ring) == [(20, 20), (20, 32), (40, 20), (40, 32)]
    ring = trees.ring_of([56, 2, 0, [300, 260, 200, 120, np.pi / 2, 1]])
    assert sorted((round(x), round(y)) for x, y in ring) == [(24, 16), (24, 36), (36, 16), (36, 36)]


def unpack(data):
    x, y, height, width = json.loads(gzip.decompress(data))
    return list(zip(np.cumsum(x).tolist(), y, height, width))


def test_the_small_numbers():
    data = trees.packed(np.array([[300.9, 7.2, 12.4, 5.6], [10.2, 511.9, 8.0, 3.0]]))
    assert unpack(data) == [(10, 511, 8, 3), (300, 7, 12, 6)]
    assert json.loads(gzip.decompress(trees.packed(np.zeros((0, 4))))) == [[], [], [], []]


def test_a_county(tmp_path, monkeypatch):
    square = gzip.compress(json.dumps({"b": []}).encode())
    (tmp_path / "13089.pack").write_bytes(square * 3)
    places = {k: [n * len(square), len(square), 0] for n, k in enumerate(["0_0", "1_0", "2_0"])}
    with gzip.open(tmp_path / "13089.json.gz", "wt") as f:
        json.dump({"origin": [33.8, -84.2], "squares": places}, f)

    class Scan:
        bytes = 0

        def __init__(self, name):
            pass

        def points(self, projection, x0, y0, x1, y1):
            if x0 > 1000:
                return np.zeros((0, 5), "f4")
            p = scan([tree(200, 200, 12, 8)] if x0 > 0 else [])
            p[:, 0] += x0 + trees.AROUND
            return p.astype("f4")

    monkeypatch.setattr(trees, "Scan", Scan)
    trees.main("13089", us=str(tmp_path), say=lambda *a, **k: None)
    with gzip.open(tmp_path / "13089.trees.json.gz") as f:
        index = json.load(f)
    assert index["flown"] == "2019" and list(index["squares"]) == ["0_0", "1_0"]  # 2_0 is outside the scan
    assert index["squares"]["0_0"][2] == 0
    at, size, count = index["squares"]["1_0"]
    found = unpack((tmp_path / "13089.trees.pack").read_bytes()[at : at + size])
    assert count == len(found) == 1 and abs(found[0][0] - 200) <= 1 and found[0][2] == 12


def test_cranes_among_palms_are_no_trees_and_tall_oaks_are():
    palms, oaks = np.linspace(4, 20, 300), np.linspace(12, 38, 300)
    assert 30 <= trees.too_tall([*palms, 45, 60]) < 45
    assert trees.too_tall(oaks) > 48
    assert trees.too_tall(np.linspace(3, 6, 300)) == 30, "one old tree among young ones stays"
    assert trees.too_tall([5, 6, 58]) == math.inf, "a few say nothing"
