"""The street network of a made-up town: what joins, who may use it, and where it goes on in the next county."""

import gzip
import itertools
import json
import math

import pytest

from pipeline import ways
from pipeline.geo import Projection

HERE = Projection(43.0, -78.9)
WIDE = [[[[-79, 42.9], [-78.8, 42.9], [-78.8, 43.1], [-79, 43.1], [-79, 42.9]]]]


def town(*streets, polygons=WIDE, part=1):
    """streets: ({number: (x, y)}, kind, tags). Returns the file, and its pieces as {((x, y), (x, y)): (kind, limit, metres, use)}."""
    spots = {n: HERE.to_latlon(*p) for nodes, *_ in streets for n, p in nodes.items()}
    rows = [({"highway": kind, **tags}, list(nodes)) for nodes, kind, tags in streets]
    before, ways.PART = ways.PART, part
    try:
        made = ways.network(rows, spots, ways.Area(polygons), HERE)
    finally:
        ways.PART = before
    return made, unpacked(made)


def unpacked(made):
    at = list(zip(itertools.accumulate(made["x"]), itertools.accumulate(made["y"])))
    out = {}
    for first, step, more, road, use in zip(
        itertools.accumulate(made["from"]), made["to"], made["more"], made["road"], made["use"]
    ):
        a, b = at[first], at[first + step]
        kind, limit = made["roads"][road]
        out[min((a, b), (b, a))] = (
            ways.KINDS[kind],
            limit,
            round(math.dist(a, b)) + more,
            use if a < b else ways.turned(use),
        )
    return out


def street(*points, kind="residential", start=0, **tags):
    return {start + k: p for k, p in enumerate(points)}, kind, tags


BOTH = ways.CAR | ways.CAR_BACK | ways.BIKE | ways.BIKE_BACK | ways.FOOT


def test_streets_join_only_where_they_share_a_point():
    main = {1: (0, 0), 2: (100, 0), 3: (200, 0)}, "residential", {}
    side = {2: (100, 0), 4: (100, 80)}, "residential", {}
    bridge = (
        {5: (50, -50), 6: (50, 50)},
        "primary",
        {"bridge": "yes"},
    )  # over the main street, without a point in common
    made, pieces = town(main, side, bridge)
    assert pieces == {
        ((0, 0), (100, 0)): ("residential", 0, 100, BOTH),
        ((100, 0), (200, 0)): ("residential", 0, 100, BOTH),
        ((100, 0), (100, 80)): ("residential", 0, 80, BOTH),
        ((50, -50), (50, 50)): ("primary", 0, 100, BOTH),
    }
    assert made["edge"] == [] and made["origin"] == [43.0, -78.9]


def test_a_bend_keeps_its_length_and_its_shape():
    _, flat = town(street((0, 0), (50, 8), (100, 0)))
    assert flat == {((0, 0), (100, 0)): ("residential", 0, 101, BOTH)}  # too slight to draw, but counted
    _, sharp = town(street((0, 0), (50, 50), (100, 0)))
    assert [p[2] for p in sharp.values()] == [71, 71]


def test_a_street_cut_in_two_on_the_map_is_one_piece_again():
    first, second = {1: (0, 0), 2: (100, 0)}, {3: (200, 0), 2: (100, 0)}  # drawn towards each other
    _, pieces = town((first, "residential", {}), (second, "residential", {}))
    assert list(pieces) == [((0, 0), (200, 0))]
    _, pieces = town((first, "residential", {}), (second, "residential", {"maxspeed": "25 mph"}))
    assert sorted(p[1] for p in pieces.values()) == [0, 40]
    _, pieces = town((first, "residential", {"oneway": "yes"}), (second, "residential", {"oneway": "-1"}))
    assert [p[3] for p in pieces.values()] == [ways.CAR | ways.BIKE | ways.FOOT]


def test_a_circle_stays():
    nodes = [2, 3, 4, 5, 2]
    spots = {n: HERE.to_latlon(*p) for n, p in {2: (60, 0), 3: (90, 40), 4: (120, 0), 5: (90, -40)}.items()}
    made = ways.network([({"highway": "residential"}, nodes)], spots, ways.Area(WIDE), HERE)
    assert sum(p[2] for p in unpacked(made).values()) == 200


@pytest.mark.parametrize(
    "tags, use",
    [
        ({"highway": "residential"}, BOTH),
        ({"highway": "residential", "oneway": "yes"}, ways.CAR | ways.BIKE | ways.FOOT),
        ({"highway": "residential", "oneway": "-1"}, ways.CAR_BACK | ways.BIKE_BACK | ways.FOOT),
        ({"highway": "residential", "oneway": "yes", "oneway:bicycle": "no"}, BOTH - ways.CAR_BACK),
        ({"highway": "tertiary", "junction": "roundabout"}, ways.CAR | ways.BIKE | ways.FOOT),
        ({"highway": "motorway"}, ways.CAR),
        ({"highway": "motorway", "oneway": "no"}, ways.CAR | ways.CAR_BACK),
        ({"highway": "motorway", "oneway": "reversible"}, 0),
        ({"highway": "footway"}, ways.FOOT | ways.BIKE | ways.BIKE_BACK),
        ({"highway": "footway", "bicycle": "no"}, ways.FOOT),
        ({"highway": "cycleway", "foot": "no"}, ways.BIKE | ways.BIKE_BACK),
        ({"highway": "service", "access": "private"}, BOTH | ways.CAR_PRIVATE | ways.FOOT_PRIVATE),
        ({"highway": "residential", "motor_vehicle": "destination"}, BOTH | ways.CAR_PRIVATE),
        ({"highway": "service", "service": "parking_aisle"}, BOTH | ways.CAR_PRIVATE),
        ({"highway": "service", "service": "emergency_access"}, 0),
        ({"highway": "residential", "access": "no", "foot": "yes"}, ways.FOOT),
        ({"highway": "pedestrian", "area": "yes"}, 0),
        ({"highway": "proposed"}, 0),
    ],
)
def test_who_may_use_it(tags, use):
    assert ways.use_of(tags) == use


def test_seen_from_the_other_end():
    for use in range(128):
        assert ways.turned(ways.turned(use)) == use
    assert ways.turned(ways.CAR | ways.BIKE_BACK | ways.FOOT_PRIVATE) == ways.CAR_BACK | ways.BIKE | ways.FOOT_PRIVATE


def test_speed_limits():
    texts = ("35 mph", "50", "50 km/h", "25mph", "signals", "", None, "302 mph", "1", "35 mph;45 mph")
    assert [ways.limit_of(t) for t in texts] == [56, 50, 50, 40, 0, 0, 0, 0, 0, 0]


def test_a_path_for_bicycles_is_not_a_footway():
    assert ways.KINDS[ways.road_of({"highway": "footway", "bicycle": "designated"})[0]] == "path"
    assert ways.KINDS[ways.road_of({"highway": "footway", "bicycle": "no"})[0]] == "footway"


def test_a_short_driveway_is_left_out_and_a_shared_one_is_not():
    main = {1: (0, 0), 2: (100, 0), 3: (200, 0)}, "residential", {}
    drive = lambda *nodes: (dict(nodes), "service", {"service": "driveway"})
    _, pieces = town(main, drive((2, (100, 0)), (4, (100, 30))))
    assert list(pieces) == [((0, 0), (200, 0))]
    _, pieces = town(main, drive((2, (100, 0)), (4, (100, 90))))
    assert len(pieces) == 3
    _, pieces = town(main, drive((2, (100, 0)), (4, (100, 30))), drive((4, (100, 30)), (5, (130, 30))))
    assert len(pieces) == 3  # the second still leads to one house only


def test_small_parts_that_hang_together_with_nothing_go():
    main, island = street((0, 0), (100, 0), (100, 100), (0, 100)), street((900, 900), (950, 900), start=10)
    assert len(town(main, island, part=3)[1]) == 3
    assert len(town(main, island, part=2)[1]) == 4


def test_two_counties_meet_in_the_ends_of_a_street_that_crosses():
    # The border is the line x = 0. Each county has the streets that touch it, whole.
    lon = HERE.to_latlon(0, 0)[1]
    west, east = ([[[[a, 42.9], [b, 42.9], [b, 43.1], [a, 43.1], [a, 42.9]]]] for a, b in ((-79, lon), (lon, -78.8)))
    across = {1: (-300, 0), 2: (-100, 0), 3: (200, 0)}, "residential", {}
    left, right = ({2: (-100, 0), 4: (-100, 90)}, "residential", {}), ({3: (200, 0), 5: (200, 90)}, "residential", {})
    a, pieces = town(across, left, polygons=west)
    b, _ = town(across, right, polygons=east)
    assert {tuple(e[1:]) for e in a["edge"]} == {tuple(e[1:]) for e in b["edge"]} and len(a["edge"]) == 2
    assert ((-300, 0), (-100, 0)) in pieces  # the side street in the west still joins it
    lat, lon = HERE.to_latlon(200, 0)
    assert [round(lat * 1e7), round(lon * 1e7)] in [e[1:] for e in a["edge"]]


def test_inside_a_county_with_a_hole():
    hole = [[-78.95, 42.95], [-78.85, 42.95], [-78.85, 43.05], [-78.95, 43.05], [-78.95, 42.95]]
    area = ways.Area([[WIDE[0][0], hole]])
    assert [spot in area for spot in ((42.92, -78.9), (43.0, -78.9), (43.0, -78.97), (43.2, -78.9))] == [
        True,
        False,
        True,
        False,
    ]
    assert (42.92, -78.9001) in area  # known by now


OSM = """<osm version="0.6">
<node id="1" lat="43.0" lon="-78.9" version="1"/><node id="2" lat="43.001" lon="-78.9" version="1"/>
<node id="3" lat="43.02" lon="-78.9" version="1"/><node id="4" lat="43.021" lon="-78.9" version="1"/>
<way id="1" version="1"><nd ref="1"/><nd ref="2"/><tag k="highway" v="residential"/></way>
<way id="2" version="1"><nd ref="3"/><nd ref="4"/><tag k="highway" v="footway"/></way>
<way id="3" version="1"><nd ref="1"/><nd ref="3"/><tag k="highway" v="proposed"/></way>
<way id="4" version="1"><nd ref="1"/><nd ref="4"/><tag k="building" v="yes"/></way></osm>"""


def opened(path):
    """(index, {(i, j): square}) as the game reads them."""
    with gzip.open(f"{path}.json.gz") as f:
        index = json.load(f)
    with open(f"{path}.pack", "rb") as f:
        squares = [json.loads(gzip.decompress(f.read(size))) for size in index["bytes"]]
        assert f.read() == b""
    return index, dict(zip(zip(itertools.accumulate(index["i"]), itertools.accumulate(index["j"])), squares))


def test_the_files_of_a_county(tmp_path, monkeypatch):
    (tmp_path / "36029.osm.pbf").write_text(OSM)
    monkeypatch.setattr(
        ways.osmium, "FileProcessor", lambda path, p=ways.osmium.FileProcessor: p(ways.osmium.io.File(path, "osm"))
    )
    monkeypatch.setattr(ways, "PART", 1)
    made = lambda **more: ways.build("36029", {"polygons": WIDE}, "2026-12-30", tmp_path, tmp_path, **more)
    made()
    index, squares = opened(tmp_path / "36029.ways")
    assert index["licence"] == "ODbL" and index["updated"] == "2026-12-30" and index["size"] == ways.SQUARE
    assert sum(len(s["to"]) for s in squares.values()) == 2
    made(box=[42.99, -79, 43.01, -78])
    assert sum(len(s["to"]) for s in opened(tmp_path / "36029.ways")[1].values()) == 1
    assert not [p for p in tmp_path.iterdir() if p.suffix == ".part"]


def test_cut_in_squares_it_is_still_the_same_network(monkeypatch):
    monkeypatch.setattr(ways, "SQUARE", 100)
    main = street((-150, 10), (50, 10), (250, 10), (250, 210))
    side = {1: (50, 10), 9: (50, 190)}, "footway", {"foot": "yes"}
    made, pieces = town(main, side)
    shared, squares = ways.cut(made)
    assert shared["origin"] == made["origin"] and [at for at, _ in squares] == [(-2, 0), (0, 0), (2, 0)]
    found, seams = {}, {}
    for (i, j), s in squares:
        whole = {**made, **s, "x": list(s["x"]), "y": list(s["y"])}
        whole["x"][0] += i * 100
        whole["y"][0] += j * 100
        found.update(unpacked(whole))
        at = list(zip(itertools.accumulate(whole["x"]), itertools.accumulate(whole["y"])))
        for node, number in zip(*map(itertools.accumulate, s["seam"])):
            seams.setdefault(number, set()).add(at[node])
        assert min(s["x"][:1] + s["y"][:1]) > -1000
    assert found == pieces
    assert all(len(spots) == 1 for spots in seams.values()) and len(seams) == 2  # one number, one place


def test_all_goes_on_where_it_stopped_and_one_bad_county_stops_nothing(tmp_path, monkeypatch, capsys):
    raw, out = tmp_path / "raw", tmp_path / "out"
    raw.mkdir()
    out.mkdir()
    for code, size in (("01001", 1), ("06037", 9), ("36061", 5)):
        (raw / f"{code}.osm.pbf").write_bytes(b"x" * size)
    (raw / "notes.txt").write_text("not a county")
    for end in ("pack", "json.gz"):
        (out / f"01001.ways.{end}").write_bytes(b"there already")
    counties = {c: {"polygons": WIDE} for c in ("01001", "06037", "36061")}
    monkeypatch.setattr(ways.borders, "read", lambda path, name, only: {c: counties[c] for c in only})
    monkeypatch.setattr(ways, "date_of", lambda path: "2026-12-30")
    asked = []

    def read(path):
        asked.append(path[-13:-8])
        if "06037" in path:
            raise ValueError("no such thing")
        return [({"highway": "residential"}, [1, 2])], {1: HERE.to_latlon(0, 0), 2: HERE.to_latlon(99, 0)}

    monkeypatch.setattr(ways, "read", read)
    failed = ways.main(["all"], str(raw), "borders", "map", str(out))
    assert failed == {"06037": "ValueError: no such thing"} and "06037: FAILED" in capsys.readouterr().out
    assert asked == ["06037", "36061"]  # the largest first
    assert (out / "01001.ways.json.gz").read_bytes() == b"there already"
    assert sorted(p.name for p in out.iterdir()) == [
        "01001.ways.json.gz",
        "01001.ways.pack",
        "36061.ways.json.gz",
        "36061.ways.pack",
    ]
    asked.clear()
    ways.main(["all"], str(raw), "borders", "map", str(out))
    assert asked == ["06037"]
    ways.main(["36061"], str(raw), "borders", "map", str(out))  # asked for by name: made again
    assert asked == ["06037", "36061"]


def test_a_bridge_all_over_water_leads_on_from_both_sides(tmp_path):
    # Land, a bridge of two ways over open water, land. No county has any point of the bridge but its two ends.
    at = [HERE.to_latlon(x, 0) for x in (0, 1000, 4000, 7000, 8000)]
    lon = [HERE.to_latlon(x, 0)[1] for x in (1100, 6900)]
    box = lambda a, b: [[[[a, 42.9], [b, 42.9], [b, 43.1], [a, 43.1], [a, 42.9]]]]
    west, east = box(-79, lon[0]), box(lon[1], -78.7)
    tags = {"highway": "trunk", "bridge": "yes", "name": "Long Bridge"}
    far = {"highway": "trunk"}, [[10.0, 10.0], [10.1, 10.0]]
    water = ways.Water([({"highway": "trunk"}, [at[1], at[2]]), ({"highway": "trunk"}, [at[2], at[3]]), far])

    def side(first, second, polygons):
        rows, spots = ways.with_bridges([({"highway": "trunk"}, [7, 8])], {7: at[first], 8: at[second]}, water)
        return ways.network(rows, spots, ways.Area(polygons), HERE)

    a, b = side(0, 1, west), side(3, 4, east)
    length = lambda made: sum(p[2] for p in unpacked(made).values())
    assert (
        length(a) == length(b) == 7000
    )  # its own kilometre and the six of the bridge, and not the one in the far south
    ends = [{tuple(e[1:]) for e in made["edge"]} for made in (a, b)]
    assert {ways.key(at[1]), ways.key(at[3])} <= ends[0] & ends[1]
    same = [({"highway": "trunk"}, [7, 8])], {7: at[0], 8: at[1]}
    assert ways.with_bridges(*same, ways.Water()) == same

    nodes = "".join(f'<node id="{k + 1}" lat="{p[0]}" lon="{p[1]}" version="1"/>' for k, p in enumerate(at))
    rows = "".join(
        f'<way id="{k}" version="1"><nd ref="{k}"/><nd ref="{k + 1}"/>{"".join(f"""<tag k="{t}" v="{v}"/>""" for t, v in tags.items())}</way>'
        for k in range(1, 5)
    )
    (tmp_path / "bridges.osm").write_text(f'<osm version="0.6">{nodes}{rows}</osm>')
    # A way that begins on land is in the file of that county, whole.
    found = ways.over_water(
        str(tmp_path / "bridges.osm"), ways.Area(box(-79, lon[0] - 0.01) + box(lon[1] + 0.01, -78.7))
    )
    assert [(t, len(p)) for t, p in found] == [({"highway": "trunk"}, 2)] * 2


def test_roads_in_another_country_are_no_crossings():
    line = lambda *x: [{"highway": "primary"}, [[43.0, v] for v in x]]
    pier = [line(1, 2), line(2, 2.5), line(2.5, 4)]  # bridge, island, tunnel
    abroad = [line(10, 11), line(11, 14), line(14, 19)]  # a bridge over the border river and the roads behind it
    assert ways.crossings(pier + abroad, [True, False, True, True, False, False]) == pier
    causeway = [line(30, 30.05)]
    assert ways.crossings(causeway, [False]) == causeway
    assert ways.crossings([], []) == []
