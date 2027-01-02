import json

import pytest

from pipeline import relations

RING = [[0, 0], [0, 2], [2, 2], [2, 0], [0, 0]]
COURT = [[0.5, 0.5], [1.5, 0.5], [1.5, 1.5], [0.5, 1.5], [0.5, 0.5]]
SMALL = [[5, 5], [5, 6], [6, 6], [6, 5], [5, 5]]


def feature(number, shape, coordinates, **tags):
    return {"id": f"a{number}", "geometry": {"type": shape, "coordinates": coordinates}, "properties": tags}


def test_a_courtyard_stays_open_and_a_light_shaft_does_not():
    shaft = [[1.5, 1.5], [1.5, 1.50001], [1.50001, 1.5], [1.5, 1.5]]
    [w] = relations.ways(feature(21, "Polygon", [RING, COURT, shaft], building="yes", name="Town Hall"))
    line = [(p["lon"], p["lat"]) for p in w["geometry"]]
    assert w["id"] == "r10" and w["tags"]["name"] == "Town Hall" and line[0] == line[-1] and len(line) == 4 + 4 + 2 + 1
    assert (
        abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(line, line[1:]))) / 2 == 3
    )  # 2 x 2 less the 1 x 1 courtyard
    assert relations.holds(line, (0.25, 0.3)) and not relations.holds(line, (1, 1.1))


def test_simple_outlines_are_left_to_the_county_file():
    assert (
        relations.ways(feature(20, "Polygon", [RING], building="yes"))
        == []
        == relations.ways(feature(21, "Polygon", [RING], leisure="park"))
    )


def test_only_the_largest_part_has_the_name():
    parts = relations.ways(
        feature(21, "MultiPolygon", [[SMALL], [RING]], building="hospital", name="General", height="30")
    )
    assert [p["id"] for p in parts] == ["r10", "r10/2"], "10 alone is a simple outline, and 11 another relation"
    assert [p["tags"] for p in parts] == [
        {"building": "hospital", "name": "General", "height": "30"},
        {"building": "hospital", "height": "30"},
    ]


def test_a_building_the_county_already_has_is_not_added_twice(tmp_path, monkeypatch):
    monkeypatch.setattr(relations, "OUT", str(tmp_path))
    found = [relations.ways(feature(n, "Polygon", [r], building="yes"))[0] for n, r in ((21, RING), (31, SMALL))]
    (tmp_path / "08031.jsonl").write_text("".join(json.dumps(w) + "\n" for w in found))
    turned = {
        "type": "way",
        "id": 1,
        "tags": {"building": "yes"},
        "geometry": found[0]["geometry"][2:] + found[0]["geometry"][1:3],
    }
    assert [w["id"] for w in relations.of("08031", [turned, {"type": "node", "tags": {}}])] == ["r15"]
    assert relations.of("99999", []) == []
    (tmp_path / "08031.jsonl").write_text(json.dumps({**found[0], "id": 10}) + "\n")
    with pytest.raises(RuntimeError, match="pipeline.relations"):
        relations.of("08031", [])


def test_pieces_from_the_map_server_are_joined_in_any_direction():
    line = lambda *points: [{"lon": x, "lat": y} for x, y in points]
    member = lambda role, *points: {"type": "way", "role": role, "geometry": line(*points)}
    whole = {
        "type": "relation",
        "id": 7,
        "tags": {"building": "yes", "name": "Terminal"},
        "members": [
            member("outer", (0, 0), (0, 2), (2, 2)),
            member("outer", (0, 0), (2, 0), (2, 2)),
            member("inner", (1, 1), (1, 1.5), (1.5, 1), (1, 1)),
        ],
    }
    broken = {
        "type": "relation",
        "id": 8,
        "tags": {"building": "yes"},
        "members": [member("outer", (0, 0), (0, 2), (2, 2))],
    }
    node = {"type": "node", "id": 1, "tags": {"building": "yes"}}
    kept, joined = relations.flat([whole, broken, node])
    assert kept is node and joined["tags"]["name"] == "Terminal" and joined["id"] == "r7"
    assert relations.corners(joined) == {(0, 0), (2, 0), (2, 2), (0, 2), (1, 1), (1.5, 1), (1, 1.5)}
    assert len(relations.flat([{**joined, "id": 1}, whole])) == 1


def test_a_small_building_in_the_courtyard_does_not_hide_the_one_around_it():
    [w] = relations.ways(feature(21, "Polygon", [RING, COURT], building="yes"))
    simple = lambda ring: {
        "type": "way",
        "id": 1,
        "tags": {"building": "yes"},
        "geometry": [{"lon": x, "lat": y} for x, y in ring],
    }
    assert relations.new([w], [simple(COURT)]) == [w] and relations.new([w], [simple(RING)]) == []
