"""Gates of a made-up map: which are kept, which way they face and how wide they are."""

import gzip
import json

from pipeline import gates
from pipeline.geo import Projection

HERE = Projection(33.8, -84.2)


def at(x, y):
    return HERE.to_latlon(x, y)


def way(nodes, highway="service", **tags):
    """nodes: {number: (x, y)}"""
    return {"highway": highway, **tags}, list(nodes), [at(*p) for p in nodes.values()]


def gate(x, y, barrier="gate", **tags):
    return (*at(x, y), {"barrier": barrier, **tags})


def place(found, ways):
    things, lost = gates.place(found, ways, HERE)
    return [(t, round(x), round(y), round(h) % 180, w) for t, x, y, h, w in things], dict(lost)


def test_a_gate_faces_along_its_driveway_and_is_as_wide():
    east, north = way({1: (0, 0), 2: (10, 0), 3: (20, 0)}), way({4: (50, 0), 5: (50, 10), 6: (50, 20)}, "residential")
    assert place({2: gate(10, 0), 5: gate(50, 10, "lift_gate")}, [east, north])[0] == [
        ("gate", 10, 0, 90, 4.5),
        ("lift", 50, 10, 0, 8),
    ]


def test_the_kinds():
    assert [gates.type_of(b, "service") for b in ("gate", "swing_gate", "sliding_gate", "lift_gate;gate")] == [
        "gate",
        "swing",
        "sliding",
        "lift",
    ]
    assert gates.type_of("gate", "footway") == gates.type_of("kissing_gate", "service") == "foot"


def test_bollards_only_where_they_are_part_of_the_way():
    path = way({1: (0, 0), 2: (10, 0), 3: (20, 0)}, "footway")
    found, lost = place({2: gate(10, 0, "bollard"), 7: gate(15, 1, "bollard")}, [path])
    assert found == [("bollard", 10, 0, 90, 1.8)] and lost == {"a bollard beside a way": 1}


def test_a_width_that_is_mapped_wins():
    road = way({1: (0, 0), 2: (10, 0), 3: (20, 0)}, width="6 m")
    assert place({2: gate(10, 0)}, [road])[0][0][4] == 6
    assert place({2: gate(10, 0, width="3.5")}, [road])[0][0][4] == 3.5
    assert place({2: gate(10, 0, width="wide", maxwidth="400")}, [road])[0][0][4] == 6


def test_at_a_corner_it_closes_the_way_that_goes_on():
    street = way({1: (0, 0), 2: (10, 0), 3: (20, 0)}, "residential")
    drive = way({2: (10, 0), 4: (10, 15)})
    assert place({2: gate(10, 0)}, [drive, street])[0] == [("gate", 10, 0, 90, 8)]
    assert place({4: gate(10, 15)}, [drive, street])[0] == [("gate", 10, 15, 0, 4.5)]  # the end of a way


def test_beside_a_way_or_nowhere():
    road = way({1: (0, 0), 3: (40, 0)})
    found, lost = place({7: gate(10, 3), 8: gate(10, 30)}, [road])
    assert found == [("gate", 10, 3, 90, 4.5)] and lost == {"no street or path near": 1}


def test_left_out():
    road, track = way({1: (0, 0), 2: (10, 0), 3: (20, 0)}), way({4: (0, 50), 5: (10, 50), 6: (20, 50)}, "track")
    found, lost = place({2: gate(10, 0), 3: gate(20, 0), 5: gate(10, 50), 9: gate(10.5, 1)}, [road, track])
    assert len(found) == 2 and lost == {"on a way we do not draw": 1, "the same one again": 1}
    assert place({2: gate(0, 0)}, [way({1: (0, 0), 2: (0, 0)})]) == ([], {"no direction": 1})
    assert place({2: gate(0, 0)}, []) == ([], {"no street or path near": 1})


def test_from_a_map_file_to_squares(tmp_path, monkeypatch, capsys):
    lines = ["<osm version='0.6'>"]
    spots = {1: (500, 20), 2: (520, 20), 3: (540, 20), 4: (-10, -10), 5: (-20, -10)}
    for n, p in spots.items():
        lat, lon = at(*p)
        tag = "<tag k='barrier' v='swing_gate'/>" if n in (2, 4) else ""
        lines.append(f"<node id='{n}' version='1' lat='{lat:.7f}' lon='{lon:.7f}'>{tag}</node>")
    for n, nodes in ((10, (1, 2, 3)), (11, (4, 5))):
        refs = "".join(f"<nd ref='{k}'/>" for k in nodes)
        lines.append(f"<way id='{n}' version='1'>{refs}<tag k='highway' v='service'/></way>")
    (tmp_path / "13089.osm").write_text("\n".join([*lines, "</osm>"]))
    with gzip.open(tmp_path / "13089.json.gz", "wt") as f:
        json.dump({"origin": HERE.origin, "squares": {"1_0": [0, 0, 0]}}, f)
    read = gates.read
    monkeypatch.setattr(gates, "read", lambda path: read(path.removesuffix(".pbf")))
    gates.build("13089", "2026-12-30", str(tmp_path), str(tmp_path))
    with gzip.open(tmp_path / "13089.gates.json.gz") as f:
        data = json.load(f)
    assert data["squares"] == {"1_0": [[1, 80, 200, 90, 45]]} and data["types"][1] == "swing"
    assert data["updated"] == "2026-12-30"
    assert "'no square there': 1" in capsys.readouterr().out
