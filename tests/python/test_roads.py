"""The main roads of a made-up county: what is merged, what stays, and that they still fit the squares they were made from."""

import gzip
import itertools
import json

import pytest

from pipeline import borders, commute, roads, ways
from pipeline.geo import Projection

HERE = Projection(43.0, -78.9)
WIDE = [[[[-79.5, 42.5], [-78.3, 42.5], [-78.3, 43.5], [-79.5, 43.5], [-79.5, 42.5]]]]


def county(tmp_path, *streets, code="36029"):
    """streets: ({number: (x, y)}, kind, tags). Writes the street files of ways.py and returns the folder."""
    spots = {n: HERE.to_latlon(*p) for nodes, *_ in streets for n, p in nodes.items()}
    rows = [({"highway": kind, **tags}, list(nodes)) for nodes, kind, tags in streets]
    before, ways.PART = ways.PART, 1
    try:
        made = ways.network(rows, spots, ways.Area(WIDE), HERE)
    finally:
        ways.PART = before
    ways.write(f"{tmp_path}/{code}.ways", made, "2026-12-30")
    return str(tmp_path)


def pieces(made):
    """{(x, y), (x, y): (metres, use, past)}, with use as seen from the first of both."""
    at = list(zip(itertools.accumulate(made["x"]), itertools.accumulate(made["y"])))
    out = {}
    for a, to, more, use, past in zip(
        itertools.accumulate(made["from"]), *(made[k] for k in ("to", "more", "use", "past"))
    ):
        p, q = at[a], at[a + to]
        long = round(((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2) ** 0.5) + more
        out[min((p, q), (q, p))] = long, use if p < q else roads.turned((0, 0, 0, 0, use, 0))[4], past
    return out


def made(tmp_path, *streets):
    return roads.main_roads(*roads.read(f"{county(tmp_path, *streets)}/36029.ways"))


MAIN = {1: (0, 0), 2: (300, 0), 3: (600, 0), 4: (900, 0)}, "primary", {}


def test_small_streets_are_only_counted(tmp_path):
    side = [({n: p, n + 10: (p[0], 90)}, "residential", {}) for n, p in ((2, (300, 0)), (3, (600, 0)))]
    assert pieces(made(tmp_path, MAIN, *side)) == {((0, 0), (900, 0)): (900, 3, 2)}


def test_main_roads_meet_and_keep_their_direction(tmp_path):
    across = {2: (300, 0), 12: (300, 400)}, "tertiary", {"oneway": "yes"}
    found = pieces(made(tmp_path, MAIN, across))
    assert found[(300, 0), (300, 400)] == (400, ways.CAR, 0)
    assert sorted(found) == [((0, 0), (300, 0)), ((300, 0), (300, 400)), ((300, 0), (900, 0))]


def test_a_long_road_keeps_a_crossing_each_kilometre(tmp_path):
    long = {n: (n * 400, 0) for n in range(12)}, "primary", {}
    sides = [({n: (n * 400, 0), n + 20: (n * 400, 80)}, "residential", {}) for n in range(1, 11)]
    found = pieces(made(tmp_path, long, *sides))
    assert sum(p[0] for p in found.values()) == 4400 and max(p[0] for p in found.values()) <= roads.APART
    assert sum(p[2] for p in found.values()) + len(found) - 1 == 10  # every crossing is counted once


def test_private_roads_and_paths_are_not_in_it(tmp_path):
    gate = {4: (900, 0), 5: (900, 500)}, "tertiary", {"access": "private"}
    path = {1: (0, 0), 6: (0, 500)}, "path", {}
    assert list(pieces(made(tmp_path, MAIN, gate, path))) == [((0, 0), (900, 0))]


def test_a_bridge_at_the_same_metre_as_a_street_stays_apart(tmp_path):
    bridge = {7: (300, 0), 8: (300, 700)}, "primary", {"bridge": "yes"}  # its end lies over point 2
    side = {2: (300, 0), 12: (300, -90)}, "residential", {}
    m = made(tmp_path, MAIN, bridge, side)
    at = list(zip(itertools.accumulate(m["x"]), itertools.accumulate(m["y"])))
    assert [at[n] for n in itertools.accumulate(m["apart"])] == [(300, 0)]
    assert made(tmp_path, MAIN, side)["apart"] == []


def test_the_squares_give_the_network_back(tmp_path, monkeypatch):
    monkeypatch.setattr(ways, "SQUARE", 250)
    index, x, y, all_, edge = roads.read(f"{county(tmp_path, MAIN)}/36029.ways")
    assert len(x) == 2 and [p[2] for p in all_] == [900] and edge == {}
    assert sorted(zip(x, y)) == [(0, 0), (900, 0)]


def test_the_file(tmp_path, capsys):
    folder = county(tmp_path, MAIN)
    roads.build("36029", folder, folder)
    with gzip.open(f"{folder}/36029.roads.json.gz") as f:
        d = json.load(f)
    assert d["licence"] == "ODbL" and d["updated"] == "2026-12-30" and d["origin"] == [43.0, -78.9]
    assert "1 pieces" in capsys.readouterr().out


def test_the_box_of_a_county():
    assert commute.box({"polygons": WIDE}) == [-7950, 4250, -7830, 4350]
    assert commute.box({"polygons": [[[[-179.2, 51], [179.8, 51], [179, 52], [-179.2, 51]]]]}) is None


def test_rush_hour_numbers_that_cannot_be_right_stop_it():
    row = {"area": "Maple City, NY", "usual": "1.2", "bad": "1.9", "counties": "36029 36063"}
    found = commute.rush([row], {"36029", "36063"})
    assert found["areas"] == [["Maple City, NY", 1.2, 1.9]] and found["counties"] == {"36029": 0, "36063": 0}
    for change in ({"usual": "2.1"}, {"usual": "0.9"}, {"bad": "19"}, {"counties": "99999"}):
        with pytest.raises(ValueError):
            commute.rush([{**row, **change}], {"36029", "36063"})


def test_the_table_has_every_area_once_and_the_site_has_it():
    import csv

    with open(commute.TABLE) as f:
        rows = list(csv.DictReader(f))
    codes = [c for r in rows for c in r["counties"].split()]
    assert len(rows) == 55 and len(codes) == len(set(codes))
    with gzip.open(commute.OUT) as f:
        made = json.load(f)
    assert made["rush"] == commute.rush(rows, set(codes))
    assert borders.SKIP.isdisjoint(c[:2] for c in made["boxes"])
