import glob
import gzip
import io
import json
import os
import urllib.error
import urllib.parse
from pathlib import Path

import pytest
from test_sync import Fake

from pipeline import sold, sources, tables

GOOD = {
    "name": "Sales",
    "source": "State",
    "url": "https://example.org",
    "license": "Public Domain",
    "share": True,
    "kind": "socrata",
    "address": "https://example.org/resource/abcd-1234.json",
    "months": 12,
    "counties": ["09190"],
    "added_by": "someone",
    "columns": {"point": "spot", "address": "address", "price": "amount", "date": "day", "type": "residentialtype"},
    "types": {"Single Family": "house", "Condo": "condo"},
}
TERMS = [{"url": "https://example.org/terms", "says": "free to reuse"}]
MAP = {"kind": "arcgis", "address": "https://example.org/arcgis/rest/services/Sales/FeatureServer/0", "terms": TERMS}
PLACES = {
    **{k: GOOD[k] for k in ("source", "url", "license", "share", "kind", "address")},
    "by": "street",
    "columns": {"point": ["lat", "lon"], "street": "{number} {name}", "zip": "zip"},
}
BY_STREET = {
    **GOOD,
    "columns": {"address": "address", "street": "address", "zip": "zip", "price": "amount", "date": "day"},
    "types": [["address", ".* unit .*", "condo"], ["address", ".*", "house"]],
    "look_up": [PLACES],
}
INDEX = {"origin": [41.0, -73.0], "squares": {"0_0": [0, 1, 1]}}


@pytest.fixture(autouse=True)
def nothing_is_kept_or_waited_for(tmp_path, monkeypatch):
    monkeypatch.setattr(tables, "RAW", str(tmp_path / "raw"))
    monkeypatch.setattr(tables, "PAUSE", 0)


def row(**change):
    return {
        "spot": {"type": "Point", "coordinates": [-72.999, 41.001]},
        "address": "12  MAIN ST",
        "amount": "415000",
        "day": "2025-09-30T00:00:00.000",
        "residentialtype": "Single Family",
        **change,
    }


def kept(s, *found):
    return [(r["price"], str(r["day"]), r["kind"], r["address"]) for r in sold.sales(s, found)[0]]


@pytest.mark.parametrize(
    "change",
    [
        {"share": False},
        {"license": " "},
        {"kind": "website"},
        {"address": "https://www.example.org/homes"},
        {"counties": ["9190"]},
        {"types": {"Boat": "boat"}},
        {"columns": {**GOOD["columns"], "address": "owner_address"}},
        {"columns": {**GOOD["columns"], "address": "buyer_name"}},
        {"columns": {**GOOD["columns"], "address": ["number", "MAIL_ADDR"]}},
        {"columns": {**GOOD["columns"], "address": "{number} {GRANTEE}"}},
        {"columns": {**GOOD["columns"], "name": "x"}},
        {"columns": {k: v for k, v in GOOD["columns"].items() if k != "point"}},
        {"types": [["OWN_NAME", ".*", "house"]]},
        {"where": "seller_name IS NULL"},
        {**MAP, "terms": []},
        {"terms": [{"url": "http://example.org", "says": "free to reuse"}]},
        {"look_up": [{**PLACES, "license": ""}]},
        {"look_up": [{**PLACES, "by": "parcel"}]},
        {"wehre": "a = 1"},
    ],
)
def test_unlicensed_or_personal_sources_are_refused(change):
    for good in (GOOD, {**GOOD, **MAP}, BY_STREET):
        sold.check(good)
    with pytest.raises(ValueError):
        sold.check({**GOOD, **change})


def settings():
    out = {}
    for path in glob.glob("sources/sold/*.json"):
        with open(path) as f:
            out[os.path.basename(path)[:-5]] = json.load(f)
    return out


def test_every_source_in_the_repo_is_valid():
    assert len(settings()) > 5
    for name, s in settings().items():
        sold.check(s, name)


# One made-up row of each source, in its own words, and what should come of it.
@pytest.mark.parametrize("example", json.loads(Path("tests/fixtures/sold.json").read_text()), ids=lambda e: e["source"])
def test_each_source_reads_its_own_words(example, monkeypatch):
    s = settings()[example["source"]]
    tables_ = {t["address"]: rows for t, rows in zip([*s.get("look_up", [])], example.get("look_up", []))}
    monkeypatch.setattr(sold.tables, "read", lambda t, folder, columns, where, box: tables_[t["address"]])
    monkeypatch.setattr(sold, "boxes", lambda *a: [None])
    for facts, expect in example["rows"]:
        assert set(facts) - {""} <= set(sold.wanted(s)), "the fixture has a column that is not asked for"
        found = kept(s, facts)
        assert found == ([tuple(expect)] if expect else []), facts


def test_every_source_has_an_example():
    examples = {e["source"] for e in json.loads(Path("tests/fixtures/sold.json").read_text())}
    assert examples == set(settings()) - {"ct"}


def test_unclear_sales_are_dropped_and_only_the_newest_of_a_home_stays():
    found = [
        row(day="2025-01-02"),
        row(),
        row(address="14 MAIN ST", amount="1"),
        row(address="15 MAIN ST", residentialtype="Boat"),
        row(address="16 MAIN ST", spot=None),
        row(address=""),
        row(address="18 MAIN ST", day="2999-01-01"),
        row(address="19 MAIN ST", day="2024-01-02"),
        row(address="17 MAIN ST UNIT 2", residentialtype="Condo", day="2025-01-05"),
    ]
    assert kept(GOOD, *found) == [
        (415000, "2025-09-30", "house", "12 MAIN ST"),
        (415000, "2025-01-05", "condo", "17 MAIN ST UNIT 2"),
    ]


def test_one_wrong_date_after_all_others_does_not_move_the_period():
    good = [row(address=f"{n} MAIN ST", day="2025-02-01") for n in range(1, 600)]
    assert len(kept(GOOD, *good, row(address="700 MAIN ST", day="2026-06-01"))) == 599


def test_a_sale_lands_in_its_square_and_outside_the_county_is_left_out():
    far = row(address="1 FAR RD", spot={"type": "Point", "coordinates": [-70, 41]})
    found, _ = sold.sales(GOOD, [row(), far])
    assert sold.place(found, INDEX) == {"0_0": [[84, 111, 415, "2025-09", 0, "12 Main St"]]}


def test_a_large_county_keeps_its_newest_sales(monkeypatch):
    monkeypatch.setattr(sold, "MOST", 1)
    found, _ = sold.sales(GOOD, [row(address="1 OLD RD", day="2025-01-01"), row()])
    assert [r[5] for r in sold.place(found, INDEX)["0_0"]] == ["12 Main St"]


def test_a_changed_licence_stops_the_run(monkeypatch):
    monkeypatch.setattr(tables, "download", lambda *a, **k: b'{"license": {"name": "Public Domain"}}')
    tables.confirm(GOOD)
    monkeypatch.setattr(tables, "download", lambda *a, **k: b"{}")
    with pytest.raises(RuntimeError):
        tables.confirm(GOOD)


def test_the_publishers_page_has_to_say_it(monkeypatch):
    source = {**GOOD, **MAP}
    monkeypatch.setattr(tables, "download", lambda *a, **k: b"<p>You are <b>Free to\nreuse</b> this.</p>")
    tables.confirm(source)
    monkeypatch.setattr(tables, "download", lambda *a, **k: b"<script>free to reuse</script> All rights reserved")
    with pytest.raises(RuntimeError, match="no longer says"):
        tables.confirm(source)
    item = {**source, "terms": [{**TERMS[0], "url": "https://www.arcgis.com/sharing/rest/content/items/1?f=json"}]}
    for said in ("Free to reuse, not for commercial use", ""):
        about = json.dumps({"licenseInfo": said, "description": "free to reuse"}).encode()
        monkeypatch.setattr(tables, "download", lambda *a, _said=about, **k: _said)
        with pytest.raises(RuntimeError):
            tables.confirm(item)


def test_only_the_named_columns_are_asked_for_page_by_page(monkeypatch):
    asked = []

    def answer(url, **_):
        query = dict(urllib.parse.parse_qsl(url.split("?")[1]))
        asked.append(query)
        return json.dumps([row()] * (2 if query["$offset"] == "0" else 1)).encode()

    monkeypatch.setattr(tables, "download", answer)
    monkeypatch.setattr(tables, "PAGE", 2)
    assert len(sold.rows(GOOD)) == 3
    assert asked[0]["$select"] == "address,amount,day,residentialtype,spot" and "day > '20" in asked[0]["$where"]
    assert asked[1]["$offset"] == "2"
    sold.rows(GOOD)
    assert len(asked) == 2, "an answer is kept and not asked for again"


@pytest.mark.parametrize(
    ("layer", "shape"),
    [
        ({"geometryType": "esriGeometryPoint"}, {"geometry": {"x": -73, "y": 41}}),
        (
            {"geometryType": "esriGeometryPolygon"},
            {"geometry": {"rings": [[[-74, 40], [-74, 42], [-72, 42], [-72, 40], [-74, 40]]]}},
        ),
        (
            {
                "geometryType": "esriGeometryPolygon",
                "advancedQueryCapabilities": {"supportsReturningGeometryCentroid": True},
            },
            {"centroid": {"x": -73, "y": 41}},
        ),
    ],
)
def test_a_map_server_gives_rows_by_number_with_their_place(layer, shape, monkeypatch):
    asked = []

    def answer(url, **query):
        asked.append(query)
        if "where" in query:
            return {"objectIds": [3, 1, 2]}
        return {"features": [{"attributes": {"price": int(n)}, **shape} for n in query["objectIds"].split(",")]}

    monkeypatch.setattr(tables, "arcgis", answer)
    monkeypatch.setattr(tables, "download", lambda *a, **k: json.dumps({**layer, "maxRecordCount": 2}).encode())
    found = tables.read({**GOOD, **MAP}, "x", ["price", ""], "a = 1")
    assert [(r["price"], tables.point_of(r, "")) for r in found] == [(n, (41, -73)) for n in (1, 2, 3)]
    assert [q["outFields"] for q in asked[1:]] == ["price", "price"], "never all columns"


def test_a_very_large_layer_is_looked_through_in_steps(monkeypatch):
    asked = []

    def answer(url, where="", **query):
        if "outStatistics" in query:
            return {"features": [{"attributes": {"most": 2500}}]}
        first, end = (int(part.split()[-1]) for part in where.split(" AND ")[:2])
        asked.append((first, end))
        too_many = first == 1000 and end == 2000
        return {"features": [{"attributes": {"n": first}}], "exceededTransferLimit": too_many}

    monkeypatch.setattr(tables, "arcgis", answer)
    found = tables.in_steps("x", {**MAP, "step": 1000}, "a = 1", ["n"], "none")
    assert [r["n"] for r in found] == [0, 1000, 1500, 2000], "no row twice, and none left out"
    assert asked == [(0, 1000), (1000, 2000), (1000, 1500), (1500, 2000), (2000, 3000)]


def test_a_box_with_too_many_rows_is_asked_for_in_quarters(monkeypatch):
    def answer(url, geometry, **_):
        west, south, east, north = map(float, geometry.split(","))
        if east - west > 1:
            raise OSError("took too long")
        return {"objectIds": [int(west * 10 + south), 99]}

    monkeypatch.setattr(tables, "arcgis", answer)
    assert tables.ids_in("x", {**GOOD, **MAP}, "1=1", "0,0,2,2") == [0, 1, 10, 11, 99]
    with pytest.raises(OSError, match="too long"):
        tables.ids_in("x", {**GOOD, **MAP}, "1=1", "0,0,2,2", deep=0)


def test_a_ckan_table_is_asked_for_named_columns(monkeypatch):
    asked = []

    def answer(url, **_):
        asked.append(urllib.parse.unquote_plus(url))
        return b'{"result": {"records": [{"PRICE": "1"}]}}'

    monkeypatch.setattr(tables, "download", answer)
    table = {"kind": "ckan", "address": "https://example.org/00000000-0000-0000-0000-000000000000"}
    assert tables.read(table, "x", ["PRICE"]) == [{"PRICE": "1"}] and 'SELECT "PRICE" FROM' in asked[0]


def by_street(monkeypatch, places, *found):
    monkeypatch.setattr(tables, "read", lambda *a: places)
    return [(r["address"], r["at"]) for r in sold.sales(BY_STREET, found)[0]]


def test_a_place_is_found_by_address_only_when_it_is_certain(monkeypatch):
    spot = lambda number, name, lat=41.001, code="06001": {
        "number": number,
        "name": name,
        "zip": code,
        "lat": lat,
        "lon": -73,
    }
    places = [
        spot("12", "North Main Street"),
        spot("12", "North Main Street", 41.0012),
        spot("14", "North Main Street"),
        spot("14", "North Main Street", 41.02),
        spot("16", "North Main Street", code="06002"),
        spot("18", "South Main Street"),
    ]
    sale = lambda address: {**row(address=address), "zip": "06001-1234"}
    found = by_street(monkeypatch, places, *map(sale, ["12 N MAIN ST", "14 N MAIN ST", "16 N MAIN ST", "18 N MAIN ST"]))
    assert found == [("12 N MAIN ST", (41.001, -73.0))], (
        "two places far apart, another zip code and another street are not certain"
    )


def test_a_flat_has_the_place_of_its_building(monkeypatch):
    places = [{"number": "12", "name": "Oak Avenue", "zip": "06001", "lat": 41.001, "lon": -73}]
    addresses = ["12 OAK AVE UNIT 3", "12 OAK AVE #4B", "12 OAK AVE, 5", "12 OAK AVE 6C"]
    found = by_street(monkeypatch, places, *({**row(address=a), "zip": "06001"} for a in addresses))
    assert sorted(a for a, _ in found) == sorted(addresses)


def test_only_the_parts_of_the_map_with_counties_are_asked_for(monkeypatch):
    monkeypatch.setattr(sold, "county", lambda code: {"origin": [41.1, -73.1], "squares": {"0_0": 1, "1_0": 1}})
    assert sold.boxes(GOOD, {"near": True}, [row()]) == ["-73.25,41.0,-73.0,41.25"]
    assert sold.boxes(GOOD, {"near": True}, []) == [] and sold.boxes(GOOD, {}, []) == [None]


@pytest.mark.parametrize(
    ("value", "pattern", "day"),
    [
        ("2025-09-30T00:00:00.000", None, "2025-09-30"),
        ("2025.09.30", "%Y.%m.%d", "2025-09-30"),
        ("250930", "%y%m%d", "2025-09-30"),
        (1759190400000, None, "2025-09-30"),
        ("1759190400000.0", None, "2025-09-30"),
        ("soon", None, "None"),
        (None, None, "None"),
    ],
)
def test_dates_in_all_their_spellings(value, pattern, day):
    assert str(tables.day_of({"d": value}, "d", pattern)) == day


def test_slow_sources_wait_until_they_are_named():
    slow = {name for name, s in settings().items() if s.get("slow")}
    names = lambda only: {os.path.basename(p)[:-5] for p in sold.chosen(only)}
    assert slow and names([]) == set(settings()) - slow and names(list(slow)) == slow


def test_a_big_jump_writes_nothing(tmp_path, monkeypatch):
    new = {"count": 900, "middle": 700, "squares": {}}
    monkeypatch.chdir(tmp_path)
    (tmp_path / "sources/sold").mkdir(parents=True)
    (tmp_path / "sources/sold/x.json").write_text("{}")
    monkeypatch.setattr(sold, "make", lambda path: {"09190": new})
    monkeypatch.setattr(sold, "before", lambda code: {"count": 1000, "middle": 400})
    with pytest.raises(SystemExit):
        sold.main([])
    assert not (tmp_path / "sold").exists()
    monkeypatch.setattr(sold, "before", lambda code: None)
    sold.main(["x"])
    with gzip.open(tmp_path / "sold/09190.sold.json.gz") as f:
        assert json.load(f) == new
    assert sold.problems("09190", {"count": 50, "middle": 1}, new) == []


def test_upload_adds_sales_and_leaves_the_maps_alone(tmp_path):
    store = Fake({"versions/09.json": b'{"09190":{"map":"aaaaaaaaaa"}}'})
    (tmp_path / "09190.sold.json.gz").write_text("sales")
    assert sold.upload(store, str(tmp_path))[0] == 1
    live = json.loads(store["versions/09.json"])["09190"]
    assert live["map"] == "aaaaaaaaaa" and f"sold/09190/{live['sold']}.sold.json.gz" in store


def test_a_busy_server_is_given_the_time_it_asks_for(monkeypatch):
    waits, answers = [], [429, 503, 200]

    def reply(request, **_):
        code = answers.pop(0)
        if code != 200:
            raise urllib.error.HTTPError(
                request.full_url, code, "busy", {"Retry-After": "7"} if code == 429 else {}, None
            )
        return io.BytesIO(b"ok")

    monkeypatch.setattr(sources.urllib.request, "urlopen", reply)
    monkeypatch.setattr(sources.time, "sleep", waits.append)
    assert sources.download("https://example.org") == b"ok" and waits == [7, 15]
    answers[:] = [404]
    with pytest.raises(urllib.error.HTTPError):
        sources.download("https://example.org")


def test_a_silent_server_does_not_stop_the_other_sources(tmp_path, monkeypatch, capsys):
    def make(path):
        if path == "silent":
            raise TimeoutError("no answer")
        return {"09190": {"count": 1, "middle": 400, "squares": {}}}

    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr(sold, "make", make)
    monkeypatch.setattr(sold, "before", lambda code: None)
    monkeypatch.setattr(sold, "chosen", lambda only: ["silent", "good"])
    sold.main([])
    assert (tmp_path / "sold/09190.sold.json.gz").exists() and "silent: no answer" in capsys.readouterr().err
    monkeypatch.setattr(sold, "chosen", lambda only: ["silent"])
    with pytest.raises(TimeoutError):
        sold.main([])


def test_places_without_a_house_number_and_parking_spaces_are_left_out():
    odd = ["R/W", "N/A COOPER STREET", "NO SITUS", "0 MAIN ST", "MAIN ST", "12 ELM ST SPC 4", "12 ELM ST GAR 2"]
    good = ["12 GARAGE RD", "12A ELM ST", "0012 OAK ST", "12-34 OAK ST"]
    assert sorted(r[3] for r in kept(GOOD, *(row(address=a) for a in odd + good))) == sorted(good)
    assert sold.tidy("5 ELM ST UNIT 7 7") == "5 Elm St Unit 7" and sold.tidy("5 ELM ST #7 7") == "5 Elm St #7"


def test_what_was_left_out_is_counted_by_reason():
    found, left = sold.sales(GOOD, [row(), row(address="R/W"), row(residentialtype="Boat"), row(spot=None)])
    assert len(found) == 1 and +left == {"no address": 1, "no place": 1}
