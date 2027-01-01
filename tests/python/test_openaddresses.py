"""Exact house numbers: made-up sources, streets and numbers only. No network."""

import json

import pytest

from pipeline import openaddresses as oa
from pipeline import tiles
from pipeline.geo import Projection

BY = {"url": "https://creativecommons.org/licenses/by/4.0/", "text": "CC BY 4.0", "attribution name": "Test County"}
LAYER = {
    "protocol": "ESRI",
    "data": "https://example.org/0",
    "license": BY,
    "conform": {"number": ["PRE", "NUM"], "street": "FULLNAME", "postcode": "ZIP", "unit": "UNIT"},
}


@pytest.mark.parametrize(
    "said, kind",
    [
        (BY, "CC BY"),
        ({"url": "https://creativecommons.org/licenses/by/4.0/"}, "CC BY"),
        ({"url": "https://example.org/terms", "text": "CC0 1.0"}, "CC0"),
        ("https://opendatacommons.org/licenses/pddl/1-0/", "PDDL"),
        ({"url": "https://example.org", "text": "CC BY-SA 4.0"}, "CC BY-SA"),
        ({"url": "https://example.org", "text": "Public Domain"}, "Public domain"),
        ({"text": "Public Domain"}, None),
        ({**BY, "presumed": True}, None),
        ({"url": "https://creativecommons.org/licenses/by-nc-sa/4.0/", "text": "CC BY-NC-SA 4.0"}, None),
        ({"url": "https://example.org", "text": "Indemnification"}, None),
        ({"url": "https://example.org", "text": "CC BY. Not for commercial use or resale"}, None),
        ("Unknown", None),
        (None, None),
    ],
)
def test_only_a_known_licence_with_a_link_is_enough(said, kind):
    assert oa.licence({"license": said})[0] == kind


def test_columns_are_read_as_the_description_says():
    row = {"num": 12, "pre": None, "dir": "N", "name": "MAIN ST", "full": "12 N MAIN ST"}
    assert oa.column(row, ["DIR", "NAME"]) == "N MAIN ST" and oa.column(row, "pre") == "" and oa.column(row, None) == ""
    assert oa.column(row, {"function": "prefixed_number", "field": "FULL"}) == "12"
    assert oa.column(row, {"function": "postfixed_street", "field": "FULL"}) == "N MAIN ST"
    assert (
        oa.column(row, {"function": "regexp", "field": "FULL", "pattern": r"^(\d+) (.*)", "replace": "$2"})
        == "N MAIN ST"
    )
    assert oa.column(row, {"function": "regexp", "field": "FULL", "pattern": r"^(\d+)"}) == "12"
    assert oa.column(row, {"function": "regexp", "field": "FULL", "pattern": "^x"}) == ""
    assert oa.column(row, {"function": "join", "fields": ["DIR", "NAME"], "separator": "-"}) == "N-MAIN ST"
    assert oa.column(row, {"function": "first_non_empty", "fields": ["PRE", "NUM"]}) == "12"
    with pytest.raises(ValueError, match="cannot read"):
        oa.column(row, {"function": "chain", "field": "FULL"})


def test_only_number_street_and_zip_are_asked_for():
    assert oa.needed(LAYER["conform"], ["Pre", "Num", "FullName", "Zip", "Unit", "OwnerName"]) == [
        "Pre",
        "Num",
        "FullName",
        "Zip",
    ]
    for street in ("OWNERNME1", "NOTES", "LASTEDITOR"):
        with pytest.raises(ValueError, match="about people"):
            oa.needed({"number": "NUM", "street": street}, ["NUM", street])
    with pytest.raises(ValueError, match="no longer has"):
        oa.needed({"number": "NUM", "street": "ROAD"}, ["NUM"])


PROJECTION = Projection(40, -100)
ZIPS = {"00501": [[-5000, -5000, 5000, -5000, 5000, 5000, -5000, 5000, -5000, -5000]]}


def at(x, y):
    lat, lon = PROJECTION.to_latlon(x, y)
    return lon, lat


def test_one_point_for_each_address():
    rows = [
        ("12", "OAK TRACE", "00502", *at(0, 0)),
        ("12", "OAK TRACE", "00502", *at(10, 0)),  # flats
        ("12", "OAK TRACE", "00502", *at(20, 0)),
        ("12", "OAK TRACE", "00502", *at(0, 2000)),  # another street of that name
        ("12A", "OAK TRACE", "00502", *at(40, 0)),
        ("14 B", "OAK TRACE", "00502", *at(60, 0)),
        ("16", "1ST AVE NE", "", *at(100, 100)),
        ("12-34", "Elm St", "00501", *at(0, 0)),
        ("0", "Elm St", "00501", *at(0, 0)),
        ("5", " ", "00501", *at(0, 0)),
    ]
    streets, left = oa.gather(rows, PROJECTION, ZIPS)
    assert streets == {
        ("Oak Trace", "00502"): [(12, 10, 0), (12, 0, 2000), (14, 60, 0)],
        ("1st Ave NE", "00501"): [(16, 100, 100)],
    }, "the zip is read off the map where the source has none"
    assert sum(left.values()) == 3


def test_a_piece_can_be_cut_out_of_the_pack():
    streets = {
        ("Oak Trace", "00501"): [(3, 5, -7), (12, 9, 1)],
        ("Oak Ct", "00501"): [(1, 0, 0)],
        ("N Elm St", "00501"): [(1, 2, 3)],
    }
    data, index = oa.pack(streets, {"Oak Trace": "oak trace", "Oak Ct": "oak court", "N Elm St": "north elm street"})
    assert sorted(index) == ["elm", "oak"] and sum(n for _, n in index.values()) == len(data)
    start, length = index["oak"]
    assert json.loads(oa.gzip.decompress(data[start : start + length])) == [
        ["Oak Ct", "00501", [1], [0], [0]],
        ["Oak Trace", "00501", [3, 9], [5, 4], [-7, 8]],
    ]


@pytest.fixture
def server(monkeypatch):
    """Five points on a server that gives two at a time."""
    features = [
        {
            "attributes": {"FID": n, "PRE": None, "NUM": str(10 + n), "FULLNAME": "OAK TRACE", "ZIP": "00501"},
            "geometry": {"x": at(n * 10, 0)[0], "y": at(n * 10, 0)[1]},
        }
        for n in range(1, 5)
    ] + [{"attributes": {"FID": 5, "PRE": None, "NUM": "99", "FULLNAME": "OAK TRACE", "ZIP": "00501"}}]
    asked = []

    def ask(url, **query):
        asked.append(query)
        if "sharing" in url:
            return {"licenseInfo": ask.terms}
        if not query:
            fields = [
                {"name": n, "type": "esriFieldTypeString"}
                for n in ("FID", "PRE", "NUM", "FULLNAME", "ZIP", "OWNER", "NOTES")
            ]
            return {
                "geometryType": "esriGeometryPoint",
                "objectIdField": "FID",
                "maxRecordCount": 2,
                "serviceItemId": "a",
                "fields": fields,
                "editingInfo": {"lastEditDate": 1748864166809},
            }
        if "returnIdsOnly" in query:
            return {"objectIds": [f["attributes"]["FID"] for f in features][::-1]}
        ids = query["objectIds"].split(",")
        assert len(ids) <= 2
        return {"features": [f for f in features if str(f["attributes"]["FID"]) in ids]}

    ask.terms = "<a href='https://creativecommons.org/licenses/by/4.0/'>CC BY</a>"
    ask.asked = asked
    monkeypatch.setattr(oa, "ask", ask)
    monkeypatch.setattr(oa, "PAUSE", 0)
    return ask


def test_a_layer_comes_in_pages_that_are_kept(server, tmp_path):
    about, rows = oa.fetch(LAYER, str(tmp_path / "a"))
    assert [r[0] for r in rows] == ["11", "12", "13", "14"] and about["ids"] == [1, 2, 3, 4, 5], "one has no place"
    assert {q["outFields"] for q in server.asked if "outFields" in q} == {"FID,PRE,NUM,FULLNAME,ZIP"}
    assert about["terms"].startswith("https://creativecommons.org")
    before = len(server.asked)
    assert oa.fetch(LAYER, str(tmp_path / "a"))[1] == rows and len(server.asked) == before, "the second time from disk"


def test_the_publisher_has_the_last_word(server, tmp_path):
    server.terms = "Data may not be redistributed"
    with pytest.raises(ValueError, match="does not allow"):
        oa.fetch(LAYER, str(tmp_path / "a"))


@pytest.fixture
def built(server, tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    (tmp_path / "us").mkdir()
    (tmp_path / "raw/us").mkdir(parents=True)
    ring = [at(x, y) for x, y in ((-5000, -5000), (5000, -5000), (5000, 5000), (-5000, 5000), (-5000, -5000))]
    (tmp_path / "raw/us/counties.json").write_text(
        json.dumps({"01001": {"name": "Test County", "state": "AL", "polygons": [[ring]]}})
    )
    tiles.write_json("us/01001.json.gz", {"origin": PROJECTION.origin})
    tiles.write_json("us/01001.around.json.gz", {"zips": ZIPS})
    tiles.write_json(
        "us/01001.find.json.gz", {"streets": {"Oak Trace": [0, 0, 0], "Elm Street": [0, 0, 0]}, "places": {}}
    )
    # The Census: 11 is 20 m off, 12 on the spot, 13 and 14 not there.
    tiles.write_json("us/01001.addr.json.gz", [["Oak Trce", "00501", [11, 0, 1, 30, 0, 30, 0, 12, 0, 0, 20, 0, 20, 0]]])
    monkeypatch.setattr(
        "pipeline.streets.spelled", lambda names: {n: n.lower().replace("trce", "trace") for n in names}
    )
    monkeypatch.setattr(oa, "lanes", lambda code: {"Oak Trace"})
    source = tmp_path / "test.json"
    source.write_text(json.dumps({"coverage": {"state": "al", "county": "Test"}, "layers": {"addresses": [LAYER]}}))
    return source


def test_a_county_from_source_to_files_and_back(built, capsys):
    oa.main([str(built)])
    index = oa.load("us/01001.points.json.gz")
    assert index["count"] == 4
    assert index["source"] == {
        "name": "Test County",
        "url": "https://example.org/0",
        "licence": "CC BY",
        "licence_url": BY["url"],
        "edited": "2025-06-02",
    }
    assert oa.unpack("01001") == {("Oak Trace", "00501"): [(11, 10, 0), (12, 20, 0), (13, 30, 0), (14, 40, 0)]}
    found = oa.measure("01001")
    assert (found["addresses"], found["found today"], found["median m"], found["not found today"]) == (4, 2, 10, 2)
    assert (found["streets on the map without Census numbers"], found["of those, now with numbers"]) == (1, 0)
    assert "Oak" not in capsys.readouterr().out, "only totals are printed"


def test_of_a_states_list_only_the_county_is_kept(built, server):
    source = json.loads(built.read_text())
    source["coverage"] = {"state": "al"}
    built.write_text(json.dumps(source))
    with pytest.raises(SystemExit, match="Say which"):
        oa.main([str(built)])
    lon, lat = at(25, 0)
    ring = [[lon, lat - 0.01], [lon + 0.1, lat - 0.01], [lon + 0.1, lat + 0.01], [lon, lat + 0.01], [lon, lat - 0.01]]
    with open("raw/us/counties.json", "w") as f:
        json.dump({"01001": {"name": "Test County", "state": "AL", "polygons": [[ring]]}}, f)
    oa.main([str(built), "01001"])
    assert [n for n, *_ in oa.unpack("01001")["Oak Trace", "00501"]] == [13, 14]
    assert any("geometry" in q for q in server.asked)


def test_what_only_openaddresses_says_is_for_a_trial(built, server):
    server.terms = "Provided as is"
    with pytest.raises(SystemExit, match="own page does not"):
        oa.main([str(built)])
    assert oa.main([str(built), "--unconfirmed"]) == "01001"


def test_a_source_that_may_not_be_used_makes_no_file(built):
    source = json.loads(built.read_text())
    source["layers"]["addresses"][0]["license"] = None
    built.write_text(json.dumps(source))
    with pytest.raises(SystemExit, match="no licence given"):
        oa.main([str(built)])


def test_the_survey_counts_people_once(tmp_path):
    borders = {
        "01001": {"name": "Test County", "state": "AL"},
        "01003": {"name": "Next County", "state": "AL"},
        "01005": {"name": "St. Ann County", "state": "AL"},
    }
    counties, cities = {"01001": 100, "01003": 50, "01005": 50}, {("01", "bigcity"): {"01003": 30}}
    folder = tmp_path / "sources/us/al"
    folder.mkdir(parents=True)
    wrong = {"geoid": "01099", "name": "Saint Ann County", "state": "Alabama"}
    for name, coverage, said in (
        ("test", {"state": "al", "county": "Test"}, BY),
        ("ann", {"state": "al", "county": "Saint Ann", "US Census": wrong}, None),
        ("big_city", {"state": "al", "city": "Big City"}, BY),
        ("statewide", {"state": "al"}, {"text": "CC0"}),
    ):
        (folder / f"{name}.json").write_text(
            json.dumps({"coverage": coverage, "layers": {"addresses": [{**LAYER, "license": said}]}})
        )
    found = {s["source"]: s for s in oa.survey(str(tmp_path), borders, counties, cities)}
    assert found["al/ann"]["covers"] == {"01005": 50} and len(found["al/statewide"]["covers"]) == 3
    assert oa.covered([s for s in found.values() if s["kind"]], counties) == (1, 130)
    assert oa.covered(found.values(), counties) == (3, 200)
