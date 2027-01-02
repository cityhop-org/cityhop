"""Whole states: a made-up geodatabase and a made-up map server. No network, and no real address."""

import io
import json
import struct
import zipfile

import pytest

from pipeline import gdb, tiles, whole_states
from pipeline import openaddresses as oa
from pipeline.geo import Projection

CONE = (
    'PROJCS["NAD_1983_StatePlane_Connecticut_FIPS_0600_Feet",GEOGCS["GCS_North_American_1983",DATUM["D_North_American_1983",'
    'SPHEROID["GRS_1980",6378137.0,298.257222101]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],'
    'PROJECTION["Lambert_Conformal_Conic"],PARAMETER["False_Easting",999999.999996],PARAMETER["False_Northing",499999.999998],'
    'PARAMETER["Central_Meridian",-72.75],PARAMETER["Standard_Parallel_1",41.2],PARAMETER["Standard_Parallel_2",41.86666666666667],'
    'PARAMETER["Latitude_Of_Origin",40.83333333333334],UNIT["Foot_US",0.3048006096012192]]'
)
DEGREES = 'GEOGCS["GCS_WGS_1984",UNIT["Degree",0.0174532925199433]]'
SCALE = 1e7


def varint(n):
    out = b""
    while n > 127:
        out += bytes([n & 127 | 128])
        n >>= 7
    return out + bytes([n])


def table(rows, system=DEGREES):
    """The bytes of a table with a number, a secret, a street, a zip, a date, an id and a place."""
    name = lambda s: bytes([len(s)]) + s.encode("utf-16-le")
    column = lambda s, kind, rest: name(s) + name("") + bytes([kind]) + rest
    text = lambda s: column(s, gdb.STRING, struct.pack("<IB", 50, 1) + b"\0")
    wkt = system.encode("utf-16-le")
    shape = b"\0\1" + struct.pack("<H", len(wkt)) + wkt + b"\1" + struct.pack("<ddd", -400, -400, SCALE) + bytes(8 + 32)
    columns = [
        column("OBJECTID", gdb.OID, b"\4\2"),
        column("Shape", gdb.SHAPE, shape + b"\0\1\0\0\0" + bytes(8)),
        column("Num", 1, b"\4\1\0"),
        text("Secret"),
        text("Street"),
        text("Zip"),
        column("Day", 5, b"\10\1\0"),
        column("Id", gdb.GLOBAL, b"\46\1"),
    ]
    body = struct.pack("<IIH", 4, 0x101, len(columns)) + b"".join(columns)
    out = b""
    for lon, lat, number, street, code in rows:
        point = b"\1" + varint(round((lon + 400) * SCALE) + 1) + varint(round((lat + 400) * SCALE) + 1)
        empty = 0b100000 | (street is None) << 3
        data = bytes([empty]) + varint(len(point)) + point + struct.pack("<i", number)
        for s in ("do not read me", street, code):
            data += b"" if s is None else varint(len(s.encode())) + s.encode()
        out += struct.pack("<i", len(data) + 16) + data + bytes(16)
    gone = struct.pack("<i", -3) + b"xxx"
    head = struct.pack("<IIIIQQQ", 3, len(rows), 99, 5, 0, 0, 40)
    return head + struct.pack("<I", len(body)) + body + gone + out


def zipped(data, name="a.gdb/a00000009.gdbtable"):
    file = io.BytesIO()
    with zipfile.ZipFile(file, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("a.gdb/a00000001.gdbtable", b"small")
        z.writestr(name, data)
    return file.getvalue()


@pytest.fixture
def web(monkeypatch):
    """Puts a file on a made-up server that gives pieces."""

    class Answer(io.BytesIO):
        status = 206

    def put(data):
        def urlopen(request, **_):
            first, last = request.get_header("Range")[6:].split("-")
            at, end = (max(0, len(data) - int(last)), len(data)) if not first else (int(first), int(last) + 1)
            answer = Answer(data[at:end])
            answer.headers = {"Content-Range": f"bytes {at}-{end - 1}/{len(data)}"}
            return answer

        monkeypatch.setattr(gdb.urllib.request, "urlopen", urlopen)

    return put


ROWS = [(-72.5, 41.5, 12, "Oak Trace", "00501"), (-72.6, 41.6, 14, None, "00501")]


def test_only_the_wanted_columns_of_a_geodatabase_are_read(web):
    web(zipped(table(ROWS)))
    found, remote = gdb.table("https://example.org/a.zip", ["Num", "Street", "Zip"], {})
    first, second = found
    assert first == {
        "Num": 12,
        "Street": "Oak Trace",
        "Zip": "00501",
        "x": pytest.approx(-72.5),
        "y": pytest.approx(41.5),
    }
    assert "Street" not in second and "Secret" not in first and remote.got > 0
    with pytest.raises(ValueError, match="no longer has"):
        list(gdb.table("https://example.org/a.zip", ["Road"], {})[0])


def test_a_closed_or_cut_off_table_is_refused(web):
    web(zipped(table(ROWS), "a.gdb/a00000009.gdbtable.sdc"))
    with pytest.raises(ValueError, match="compressed"):
        gdb.table("https://example.org/a.zip", ["Num"], {})
    web(zipped(table(ROWS)[:-40]))
    with pytest.raises(ValueError, match="ends after 1 of 2"):
        list(gdb.table("https://example.org/a.zip", ["Num"], {})[0])


def test_the_maps_own_feet_become_degrees():
    degrees = gdb.inverse(CONE)
    assert degrees(999999.999996, 499999.999998) == pytest.approx((-72.75, 40 + 50 / 60), abs=1e-9)
    # One minute of latitude is 1851 m there, and the scale on a standard parallel is exactly 1.
    (_, a), (_, b) = degrees(1e6, 6.5e5), degrees(1e6, 6.5e5 + 1000 / 0.3048006096)
    assert (b - a) * 60 * 1851 == pytest.approx(1000, rel=2e-3)
    west, east = degrees(9e5, 6.3e5), degrees(1.1e6, 6.3e5)
    assert west[1] == pytest.approx(east[1]) and west[0] + east[0] == pytest.approx(-145.5)
    with pytest.raises(ValueError, match="cannot read places"):
        gdb.inverse('PROJCS["x",PROJECTION["Transverse_Mercator"]]')


def test_the_licence_is_found_wherever_the_page_says_it():
    assert whole_states.words({"a": [{"license": {"name": "Public Domain"}}], "title": "CC0"}) == "Public Domain"
    assert whole_states.words({"license_name": "CC0", "x": 3}) == "CC0"


@pytest.fixture
def land(tmp_path, monkeypatch):
    """A state with two counties side by side."""
    monkeypatch.chdir(tmp_path)
    (tmp_path / "us").mkdir()
    (tmp_path / "raw/us").mkdir(parents=True)
    square = lambda x: [[[[x, 41], [x + 1, 41], [x + 1, 42], [x, 42], [x, 41]]]]
    borders = {
        "01001": {"name": "West County", "state": "AL", "polygons": square(-73)},
        "01003": {"name": "East County", "state": "AL", "polygons": square(-72)},
    }
    (tmp_path / "raw/us/counties.json").write_text(json.dumps(borders))
    for code, lon in (("01001", -72.5), ("01003", -71.5)):
        tiles.write_json(f"us/{code}.json.gz", {"origin": Projection(41.5, lon).origin})
        tiles.write_json(f"us/{code}.around.json.gz", {"zips": {}})
    monkeypatch.setattr("pipeline.streets.spelled", lambda names: {n: n.lower() for n in names})
    monkeypatch.setattr(oa, "PAUSE", 0)
    page = {"license": "Public Domain"}
    monkeypatch.setattr(whole_states.sources, "download", lambda request: json.dumps(page).encode())
    layer = {
        "protocol": "ESRI",
        "data": "https://example.org/0",
        "terms": "https://example.org/terms",
        "edited": "2026-01-02",
        "license": {"text": "Public Domain", "url": "https://example.org/terms", "attribution name": "The State"},
        "conform": {"number": "Num", "street": "Street", "postcode": "Zip"},
    }

    def write():
        (tmp_path / "al.json").write_text(json.dumps({"coverage": {"state": "al"}, "layers": {"addresses": [layer]}}))
        return str(tmp_path / "al.json")

    return layer, page, write


PLACES = [
    (-72.5, 41.5, 12, "Oak Trace", "00501"),
    (-71.5, 41.5, 14, "Elm Glen", "00502"),
    (-60, 41.5, 16, "Far Lane", "00503"),
]


def check():
    assert oa.unpack("01001") == {("Oak Trace", "00501"): [(12, 0, 0)]}
    assert oa.unpack("01003") == {("Elm Glen", "00502"): [(14, 0, 0)]}
    assert oa.load("us/01001.points.json.gz")["source"]["name"] == "The State"


def test_a_state_from_a_map_server(land, tmp_path, monkeypatch, capsys):
    asked = []

    def ask(url, **query):
        asked.append(query)
        if "outStatistics" in query:
            return {"features": [{"attributes": {"MIN": 1.0, "MAX": 5.0}}]}
        if not query:
            fields = [{"name": n, "type": "x"} for n in ("Num", "Street", "Zip", "Owner")]
            return {"fields": [{"name": "FID", "type": "esriFieldTypeOID"}, *fields], "maxRecordCount": 2}
        first = int(query["where"].split(">=")[1].split(" ")[0])
        rows = [(n, p) for n, p in zip((1, 2, 5), PLACES) if first <= n < first + 2]
        return {
            "features": [
                {"attributes": {"Num": p[2], "Street": p[3], "Zip": p[4]}, "geometry": {"x": p[0], "y": p[1]}}
                for _, p in rows
            ]
        }

    monkeypatch.setattr(oa, "ask", ask)
    path = land[2]()
    whole_states.state(path)
    check()
    assert {q["outFields"] for q in asked if "outFields" in q} == {"Num,Street,Zip"}
    assert "1 of them in no county" in capsys.readouterr().out
    before = len(asked)
    whole_states.state(path)
    assert len(asked) == before, "the second time from disk"
    assert sorted(p.name for p in (tmp_path / "raw/us/openaddresses/al").iterdir()) == [
        "00000.json.gz",
        "00001.json.gz",
        "00002.json.gz",
        "about.json",
    ]


def test_a_state_from_a_geodatabase_leaves_nothing_behind(land, tmp_path, web):
    layer, _, write = land
    layer["protocol"], layer["conform"]["format"] = "http", "gdb"
    web(zipped(table(PLACES)))
    whole_states.state(write())
    check()
    assert not list((tmp_path / "raw/us/openaddresses/al").iterdir())


def test_the_states_own_page_has_to_name_the_licence(land):
    _, page, write = land
    page["license"] = "As is"
    with pytest.raises(SystemExit, match="names no licence"):
        whole_states.state(write())
