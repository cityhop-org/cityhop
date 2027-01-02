"""The whole-US builder, end to end on one made-up county next to another: map file in, packed county, borders and search out."""

import gzip
import io
import json
import os
import zipfile

import numpy as np
import osmium
import pytest
import shapefile
from made_up_town import elements, projection, rect, way
from osmium.osm.mutable import Node, Way
from PIL import Image

from pipeline import around, borders, county, cut, elevation, gazetteer, lanes, match, photos, tiles, us
from pipeline.geo import TILE


def corner(x, y):
    return projection.to_latlon(x, y)[::-1]


def write_map(path, also=()):
    extra = [
        way(20, rect(-300, -300, 160, 160), natural="wood"),
        way(21, rect(200, 200, 90, 90), natural="water"),
        {
            "type": "node",
            "id": 22,
            "lat": projection.to_latlon(-60, 100)[0],
            "lon": projection.to_latlon(-60, 100)[1],
            "tags": {"natural": "tree"},
        },
    ]
    nodes, ways, n = [], [], 1000
    for e in elements() + extra + list(also):
        if e["type"] == "node":
            nodes.append(Node(id=e["id"], location=(e["lon"], e["lat"]), tags=e["tags"]))
            continue
        closed, refs = e["geometry"][0] == e["geometry"][-1], []
        for p in e["geometry"][:-1] if closed else e["geometry"]:
            n += 1
            nodes.append(Node(id=n, location=(p["lon"], p["lat"])))
            refs.append(n)
        ways.append(Way(id=e["id"], nodes=refs + refs[:1] * closed, tags=e["tags"]))
    with osmium.SimpleWriter(str(path)) as w:
        for o in sorted(nodes, key=lambda o: o.id):
            w.add_node(o)
        for o in sorted(ways, key=lambda o: o.id):
            w.add_way(o)


def write_shapes(path, fields, rows):
    parts = {k: io.BytesIO() for k in ("shp", "shx", "dbf")}
    w = shapefile.Writer(**parts, shapeType=shapefile.POLYGON)
    for f in fields:
        w.field(f, "N" if f == "ALAND" else "C", 40)
    for values, ring in rows:
        w.poly([ring[::-1]])  # the format wants outer rings clockwise
        w.record(*values)
    w.close()
    with zipfile.ZipFile(path, "w") as z:
        for k, b in parts.items():
            z.writestr(f"x.{k}", b.getvalue())


@pytest.fixture
def usa(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    for d in ("raw/us/counties", "raw/us/terrain", "raw/us/states", "raw/us/census", "raw/us/log", "us", "web"):
        (tmp_path / d).mkdir(parents=True)
    write_map(tmp_path / "raw/us/counties/01001.osm.pbf")
    ours, next_door = (
        [corner(*p) for p in rect(-1000, -1000, 2000, 2000)],
        [corner(*p) for p in rect(1000, -1000, 2000, 2000)],
    )
    write_shapes(
        borders.COUNTIES,
        ["STATEFP", "GEOID", "NAMELSAD", "STUSPS"],
        [
            (("01", "01001", "Test County", "AL"), ours),
            (("01", "01003", "Next County", "AL"), next_door),
            (("72", "72001", "Island", "PR"), ours),
        ],
    )
    write_shapes("raw/us/census/zips.zip", ["ZCTA5CE20"], [(("00501",), ours), (("00502",), next_door)])
    write_shapes("raw/us/census/tracts.zip", ["GEOID"], [(("01001000100",), ours), (("01001000200",), ours)])
    write_shapes(
        "raw/us/census/places.zip",
        ["NAME", "STUSPS", "ALAND"],
        [
            (("Smallville", "AL", 5), [corner(*p) for p in rect(1500, 0, 300, 300)]),
            (("Testville", "AL", 900), [corner(*p) for p in rect(-400, -400, 800, 800)]),
        ],
    )
    (tmp_path / "raw/us/census/b25077.dat").write_text(
        "GEO_ID|E|M\n1400000US01001000100|250000|9\n1400000US01001000200|-666666666|9\n"
    )
    (tmp_path / "raw/us/census/b25064.dat").write_text("GEO_ID|E|M\n1400000US01001000100|1200|9\n")
    for name, n in (("value", 300000), ("rent", 1500)):
        (tmp_path / f"raw/us/census/{name}.csv").write_text(f"RegionID,RegionName,2026-10-31,2026-11-30\n1,501,1,{n}\n")
    slope = np.zeros((256, 256, 3), np.uint8)
    slope[..., 0], slope[..., 1] = 129, 44  # 300 m everywhere
    monkeypatch.setattr(county.sources, "fetch_image", lambda url, path: Image.fromarray(slope).save(path, "PNG"))
    monkeypatch.setattr(elevation, "fetch", lambda url, first, size: None)  # the better model knows nothing here
    return tmp_path


def unpack(path):
    return json.loads(gzip.decompress(path.read_bytes()))


def test_a_county_is_packed_so_that_every_square_can_be_cut_out(usa):
    found = borders.read(borders.COUNTIES, "NAMELSAD")
    assert sorted(found) == ["01001", "01003"], "islands without map data are left out"
    report = county.build("01001", found["01001"])
    index, pack = unpack(usa / "us/01001.json.gz"), (usa / "us/01001.pack").read_bytes()
    assert (index["name"], index["state"], index["bytes"]) == ("Test County", "AL", len(pack))
    assert index["buildings"] == report["buildings"] >= 4 and index["origin"] == pytest.approx([40, -100], abs=1e-4)
    end = seen = 0
    for at, shapes, picture in index["squares"].values():
        assert at == end, "no gaps and no overlaps"
        square = json.loads(gzip.decompress(pack[at : at + shapes]))
        seen += len(square["b"])
        assert Image.open(io.BytesIO(pack[at + shapes : at + shapes + picture])).size == (county.GROUND, county.GROUND)
        end = at + shapes + picture
    assert end == len(pack) and seen == index["buildings"]
    assert len(index["start"]) == 3 and not list((usa / "us").glob("*.part"))
    find = unpack(usa / "us/01001.find.json.gz")
    assert "Long Street" in find["streets"]


def test_a_named_service_road_is_found_and_a_driveway_is_not(usa):
    def road(n, y, **tags):
        return way(n, [(-50, y), (50, y)], highway="service", **tags)

    roads = [
        road(90, 60, name="Oak Trace", access="private"),
        road(91, 70, name="Elm Glen", service="driveway"),
        road(92, 80, name="Long Street"),
        road(93, 90),
        road(94, 95, name="Bank Driveway"),
        road(95, 96, name="School", service="driveway"),
        road(96, 97, name="Row 7", service="parking_aisle"),
        road(97, 98, name="12"),
    ]
    (usa / "raw/us/counties/01001.osm.pbf").unlink()
    write_map(usa / "raw/us/counties/01001.osm.pbf", roads)
    county.build("01001", borders.read(borders.COUNTIES, "NAMELSAD")["01001"])
    path = usa / "us/01001.find.json.gz"
    built, streets = path.read_bytes(), unpack(path)["streets"]
    assert streets["Oak Trace"][1] == 60 and streets["Long Street"][1] == 10, "a street keeps its name"
    assert streets.keys() & {"Elm Glen", "Bank Driveway", "School", "Row 7", "12"} == {"Elm Glen"}
    # The quick pass over a county built before gives the same file as a full build.
    tiles.write_json(
        path, {**unpack(path), "streets": {n: at for n, at in streets.items() if n not in ("Oak Trace", "Elm Glen")}}
    )
    assert lanes.county(("01001", "us")) == ("01001", 2, len(built)) and path.read_bytes() == built
    assert lanes.county(("01001", "us")) == ("01001", 0, 0)


FLATS = {
    "building": "apartments",
    "name": "The Elms",
    "building__levels": "3",
}  # as long and narrow as a row of townhouses


def buildings_of(usa):
    """{square: its buildings} of the finished county."""
    keys = unpack(usa / "us/01001.json.gz")["squares"]
    return dict(match.buildings("us", "01001", keys))


def test_a_building_keeps_its_id_when_the_map_gets_a_new_one_before_it(usa):
    """Cut from the same country twice, the second time with one more building that has a lower number."""
    write_shapes(
        borders.STATES,
        ["STATEFP", "GEOID", "NAME", "STUSPS"],
        [(("01", "01", "Alabama", "AL"), [corner(*p) for p in rect(-1000, -1000, 4000, 2000)])],
    )
    (usa / "raw/us/pbf").mkdir()
    elms = way(900, rect(300, 100, 50, 12), **FLATS)
    found = []
    for also in ([elms], [elms, way(500, rect(300, 200, 12, 12), building="house")]):
        for old in (usa / "raw/us/pbf/us.osm.pbf", usa / "raw/us/states/01.done"):
            old.unlink(missing_ok=True)
        write_map(usa / "raw/us/pbf/us.osm.pbf", also)
        cut.main()
        elements = county.read("raw/us/counties/01001.osm.pbf")
        county.build("01001", borders.read(borders.COUNTIES, "NAMELSAD")["01001"])
        found.append(({e["id"]: e for e in elements if e["type"] == "way"}, buildings_of(usa)["0_0"]))
        points = [n for o in osmium.FileProcessor("raw/us/counties/01001.osm.pbf") if o.is_way() for n in o.nodes]
        assert max(n.ref for n in points) < 1000, "points have small numbers, which osmium needs"
    (before, squares), (after, more) = found
    assert before.keys() == {1, 2, 3, 4, 5, 6, 8, 9, 20, 21, 900} and after.keys() == before.keys() | {500}
    assert all(after[i] == e for i, e in before.items())
    assert len(more) == len(squares) + 1 and all(b in more for b in squares), "and with the id, its colour"


def test_another_id_changes_the_colour_of_a_roof_and_nothing_else(usa):
    """Once a made-up light roof said "not townhouses", so the id decided what a building was."""
    seen = []
    for n in range(900, 900 + len(county.FLAT)):
        (usa / "raw/us/counties/01001.osm.pbf").unlink()
        write_map(usa / "raw/us/counties/01001.osm.pbf", [way(n, rect(300, 100, 50, 12), **FLATS)])
        county.build("01001", borders.read(borders.COUNTIES, "NAMELSAD")["01001"])
        seen.append(buildings_of(usa)["0_0"])
    plain = [[b[:2] + b[3:] for b in s] for s in seen]
    assert all(s == plain[0] for s in plain) and [90, 4] in [b[:2] for b in plain[0]]
    assert len({str(s) for s in seen}) == len(county.FLAT)


def test_a_part_of_a_relation_is_not_the_outline_with_the_same_number():
    roof = lambda n, kind=0: county.made_up(type("B", (), {"id": n, "kind": kind, "top": None}))
    assert roof("r123") == roof(123) and roof("r123/2") == roof(124), "the colours they had before"
    assert {roof(n, 1) for n in range(50)} == set(county.ROOFS)


def test_building_twice_gives_the_same_bytes(usa):
    found = borders.read(borders.COUNTIES, "NAMELSAD")["01001"]
    files = [usa / f"us/01001.{e}" for e in ("pack", "json.gz", "find.json.gz")]
    county.build("01001", found)
    first = [f.read_bytes() for f in files]
    county.build("01001", found)
    assert first == [f.read_bytes() for f in files], "otherwise every update would upload the whole country again"


def test_woods_and_water_reach_the_ground_picture(usa):
    painted, trees = county.land(county.read("raw/us/counties/01001.osm.pbf"), projection)
    assert [woods for *_, woods in painted[-1, -1]] == [True] and [woods for *_, woods in painted[0, 0]] == [False]
    assert len(trees[-1, 0]) == 1
    picture = Image.open(io.BytesIO(county.ground(painted[0, 0], None, 0, 0, False))).convert("RGB")
    k = county.GROUND / TILE
    r, g, b = picture.getpixel((int(245 * k), int(county.GROUND - 245 * k)))
    assert b > r, "the pond is blue"


def test_what_surrounds_a_county(usa):
    around.main()
    d = unpack(usa / "us/01001.around.json.gz")
    assert (
        "00501" in d["zips"]
        and d["prices"]["zips"]["00501"] == {"value": 300000, "rent": 1500}
        and d["prices"]["month"] == "2026-11"
    )
    assert [a[:2] for a in d["prices"]["areas"]] == [[250000, 1200]], "an area without any figure is left out"
    assert [c[0] for c in d["map"]["counties"]] == ["Test", "Next"] and [c[0] for c in d["map"]["cities"]] == [
        "Testville"
    ]


def test_every_town_and_zip_finds_its_county(usa):
    gazetteer.main()
    d = unpack(usa / "web/us-places.json.gz")
    assert [(t[0], t[2]) for t in d["towns"]] == [("Testville", "01001"), ("Smallville", "01003")], "large towns first"
    assert (
        d["zips"]["00501"][0] == "01001"
        and d["zips"]["00502"][0] == "01003"
        and d["counties"]["01003"] == "Next County, AL"
    )


def test_holes_do_not_count_as_inside():
    ring = lambda a, b: np.array([(a, a), (b, a), (b, b), (a, b), (a, a)], float)
    assert around.inside(np.array([(1, 1), (5, 5), (20, 20)], float), [ring(0, 10), ring(4, 6)]).tolist() == [
        True,
        False,
        False,
    ]


def test_the_us_build_skips_finished_counties_and_takes_large_ones_too(usa, monkeypatch):
    monkeypatch.setattr(us, "BUDGET", 100)
    monkeypatch.setattr(us.time, "sleep", lambda s: None)
    for n in range(51):
        (usa / f"raw/us/states/{n + 1:02}.done").touch()
    for code, size in (("01001", 500), ("02001", 60), ("02003", 60), ("03001", 10)):
        (usa / f"raw/us/counties/{code}.osm.pbf").write_bytes(b"x" * size)
    (usa / "us/03001.json.gz").touch()
    tried = []
    monkeypatch.setattr(us, "build", tried.append)
    monkeypatch.setattr(us, "built", lambda c: c in tried or c == "03001")
    us.main(2)
    assert sorted(tried) == ["01001", "02001", "02003"]


def test_a_county_that_fails_is_written_down_and_the_rest_go_on(usa, monkeypatch):
    monkeypatch.setattr(
        us.subprocess,
        "run",
        lambda *a, **k: type("R", (), {"returncode": 1, "stdout": "", "stderr": "trace\nValueError: odd height"}),
    )
    us.build("01001")
    assert json.loads((usa / us.LOG).read_text()) == {"code": "01001", "error": "ValueError: odd height", "exit": 1}


class Never:
    def wait(self):
        pass


def test_aerial_photos_are_added_without_touching_the_map(usa, monkeypatch):
    county.build("01001", borders.read(borders.COUNTIES, "NAMELSAD")["01001"])
    before = (usa / "us/01001.pack").read_bytes()
    monkeypatch.setattr(photos.squares, "__defaults__", (1,))

    def fake(url, path):
        Image.new("RGB", (256, 256), (200, 80, 40)).save(path, "PNG")
        return Image.open(path).convert("RGB")

    monkeypatch.setattr(photos.sources, "fetch_image", fake)
    photos.build("01001", Never())
    assert (usa / "us/01001.pack").read_bytes() == before
    listed, pack = unpack(usa / "us/01001.photo.json.gz"), (usa / "us/01001.photo.pack").read_bytes()
    _, found = photos.squares("01001")
    assert sorted(listed["squares"]) == sorted(f"{i}_{j}" for i, j in found) and listed["squares"]
    for key, (at, colours, size, mark) in listed["squares"].items():
        assert colours == 3 * len(found[tuple(map(int, key.split("_")))]) and mark == match.print_of(
            found[tuple(map(int, key.split("_")))]
        )
        assert tuple(pack[at : at + 3]) == (200, 80, 40), "the roof has the colour of the photo"
        assert Image.open(io.BytesIO(pack[at + colours : at + colours + size])).size == (256, 256)
    assert not (usa / "raw/us/aerials/01001").exists(), "the downloads are cleaned up"


def test_no_photo_file_is_written_when_many_pictures_fail(usa, monkeypatch):
    county.build("01001", borders.read(borders.COUNTIES, "NAMELSAD")["01001"])
    monkeypatch.setattr(photos.squares, "__defaults__", (1,))

    def broken(url, path):
        raise OSError("server is down")

    monkeypatch.setattr(photos.sources, "fetch_image", broken)
    with pytest.raises(RuntimeError, match="run it again"):
        photos.build("01001", Never())
    assert not (usa / "us/01001.photo.json.gz").exists()


def test_the_middle_of_a_building_and_the_pace(monkeypatch):
    assert photos.middle([60, 1, 0, [100, 200, 100, 0, 0, 50, -100, 0]]) == (15, 22.5)
    assert photos.middle([90, 2, 0, [300, 400, 100, 80, 0, 1]]) == (30, 40)
    slept, clock = [], iter([10, 10, 10])
    monkeypatch.setattr(photos.time, "monotonic", lambda: next(clock))
    monkeypatch.setattr(photos.time, "sleep", slept.append)
    pace = photos.Slowly(2)
    for _ in range(3):
        pace.wait()
    assert slept == [0, 0.5, 1]


def test_the_largest_counties_come_first_and_finished_ones_not_again(usa):
    from pipeline.tiles import write_json

    for code, n in (("01001", 5), ("01003", 50), ("01005", 500)):
        write_json(f"us/{code}.json.gz", {"buildings": n})
    write_json("us/01005.photo.json.gz", {})
    write_json("us/01005.find.json.gz", {})
    assert photos.biggest(5) == ["01003", "01001"]


def test_a_huge_county_built_in_strips_is_the_same_county(usa):
    found = borders.read(borders.COUNTIES, "NAMELSAD")["01001"]
    county.build("01001", found)

    def squares():
        index, pack = unpack(usa / "us/01001.json.gz"), (usa / "us/01001.pack").read_bytes()
        return {k: pack[at : at + a + b] for k, (at, a, b) in index["squares"].items()}, index

    whole, index = squares()
    streets = unpack(usa / "us/01001.find.json.gz")["streets"]
    size = (usa / "raw/us/counties/01001.osm.pbf").stat().st_size
    county.build("01001", found, most=size / 4)
    cut, again = squares()
    assert cut == whole
    assert again["start"] == index["start"] and again["buildings"] == index["buildings"]
    assert unpack(usa / "us/01001.find.json.gz")["streets"].keys() == streets.keys()


def test_water_is_cut_into_squares_with_its_islands(usa, monkeypatch):
    from pipeline import water

    county.build("01001", borders.read(borders.COUNTIES, "NAMELSAD")["01001"])
    (usa / "raw/us/water").mkdir()
    lake, island = [corner(*p) for p in rect(-200, -200, 400, 400)], [corner(*p) for p in rect(100, 100, 50, 50)]
    parts = {k: io.BytesIO() for k in ("shp", "shx", "dbf")}
    w = shapefile.Writer(**parts, shapeType=shapefile.POLYGON)
    w.field("MTFCC", "C", 5)
    w.poly([lake[::-1], island])
    w.record("H2030")
    w.poly([[corner(*p) for p in rect(-5000, -5000, 9000, 9000)][::-1]])
    w.record("H2081")  # a glacier
    w.close()
    with zipfile.ZipFile("raw/us/water/01001.zip", "w") as z:
        for k, b in parts.items():
            z.writestr(f"x.{k}", b.getvalue())
    beach = {"geometry": {"type": "Polygon", "coordinates": [[corner(*p) for p in rect(20, 220, 60, 20)]]}}
    (usa / water.BEACHES).write_text(json.dumps(beach) + "\n")
    water.all_beaches.cache_clear()
    code, squares, size = water.county("01001")
    found = unpack(usa / "us/01001.water.json.gz")["squares"]
    water.all_beaches.cache_clear()
    assert set(found) == {"-1_-1", "-1_0", "0_-1", "0_0"} & set(
        unpack(usa / "us/01001.json.gz")["squares"]
    ) and squares == len(found)
    kinds = {s[0]: s[1:] for s in reversed(found["0_0"])}  # the first of each: after the lake comes a pond of the map
    assert sum(s[0] == water.WATER for s in found["0_0"]) == 2, "the pond is water too"
    assert sorted(kinds) == [water.WATER, water.SAND] and len(kinds[water.WATER]) == 2, "the island is a second ring"
    xs, ys = kinds[water.WATER][0][::2], kinds[water.WATER][0][1::2]
    assert (min(xs), max(xs), min(ys), max(ys)) == (0, 200, 0, 200)
    assert all(0 <= v <= TILE for s in found.values() for shape in s for ring in shape[1:] for v in ring)


def test_a_shape_that_covers_a_whole_square():
    from pipeline import water

    out = water.by_square([[(-2000, -2000), (2000, -2000), (2000, 2000), (-2000, 2000)]], {0: {0}})
    assert list(out) == [(0, 0)] and sorted(zip(out[0, 0][0][::2], out[0, 0][0][1::2])) == [
        (0, 0),
        (0, 512),
        (512, 0),
        (512, 512),
    ]


def test_house_numbers_keep_their_street_side_and_place(usa):
    from pipeline import addresses

    county.build("01001", borders.read(borders.COUNTIES, "NAMELSAD")["01001"])
    parts = {k: io.BytesIO() for k in ("shp", "shx", "dbf")}
    w = shapefile.Writer(**parts, shapeType=shapefile.POLYLINE)
    fields = ("FULLNAME", "LFROMHN", "LTOHN", "RFROMHN", "RTOHN", "ZIPL", "ZIPR")
    for f in fields:
        w.field(f, "C", 40)
    w.line([[corner(0, 10), corner(200, 10)]])
    w.record("Long St", "101", "199", "100", "198", "00501", "00501")
    w.line([[corner(200, 10), corner(300, 10)]])
    w.record("Long St", "A1", "A9", "", "", "00501", "")  # numbers with letters are skipped
    w.close()
    (usa / "raw/us/addr").mkdir()
    with zipfile.ZipFile("raw/us/addr/01001.zip", "w") as z:
        for k, b in parts.items():
            z.writestr(f"x.{k}", b.getvalue())
    assert addresses.county("01001")[:2] == ("01001", 1)
    assert unpack(usa / "us/01001.addr.json.gz") == [
        ["Long St", "00501", [101, 98, 0, 0, 10, 200, 10, 100, 98, 1, 0, 10, 200, 10]]
    ]


def test_only_counties_that_lack_buildings_are_built_again(tmp_path, monkeypatch):
    (tmp_path / "us").mkdir()
    (tmp_path / "extra").mkdir()
    monkeypatch.setattr(us, "OUT", str(tmp_path / "us"))
    monkeypatch.setattr(us.relations, "OUT", str(tmp_path / "extra"))
    for code, lines, age in (
        ("01001", 12, 50),
        ("01003", 3, 50),
        ("01005", 12, 150),
    ):  # enough and older, too few, newer
        (tmp_path / f"extra/{code}.jsonl").write_text("{}\n" * lines)
        os.utime(tmp_path / f"extra/{code}.jsonl", (100, 100))
        (tmp_path / f"us/{code}.json.gz").write_text("x")
        os.utime(tmp_path / f"us/{code}.json.gz", (age, age))
    asked = []
    monkeypatch.setattr(us, "main", lambda workers, codes: asked.extend(codes))
    us.again(10)
    assert asked == ["01001"]


def test_a_tidal_river_can_be_drawn_as_sea(tmp_path, monkeypatch):
    import io
    import zipfile

    import shapefile
    from pipeline import water

    parts = {k: io.BytesIO() for k in ("shp", "shx", "dbf")}
    w = shapefile.Writer(**parts)
    for name in ("MTFCC", "FULLNAME"):
        w.field(name, "C", 40)
    for kind, name in (("H2051", "Upper New York Bay"), ("H3010", ""), ("H2030", "The Pond")):
        w.poly([[(0, 0), (0, 1), (1, 1), (0, 0)]])
        w.record(kind, name)
    w.close()
    (tmp_path / "water").mkdir()
    with zipfile.ZipFile(tmp_path / "water/00001.zip", "w") as z:
        for k, f in parts.items():
            z.writestr(f"a.{k}", f.getvalue())
    monkeypatch.setattr(water, "RAW", str(tmp_path))
    assert [sea for sea, _ in water.areas("00001", water.TIDAL)] == [True, True, False]
    assert [sea for sea, _ in water.areas("00001")] == [False] * 3, "elsewhere a stream may run down a hill"
