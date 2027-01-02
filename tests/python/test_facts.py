"""Facts about homes from tax records: made-up homes, streets and numbers only. No network."""

import collections
import datetime
import gzip
import json
import os

import pytest

from pipeline import coverage, facts, sync, tiles
from pipeline.geo import Projection, signed_area

PROJECTION = Projection(40, -100)
SETTINGS = {
    "name": "Test County",
    "url": "https://example.org",
    "licence": "CC0",
    "licence_url": "https://creativecommons.org/publicdomain/zero/1.0/",
    "says": "cc-zero",
    "kind": "ckan",
    "counties": {
        "00001": {"address": "https://example.org/api/3/action/datastore_search", "package": "p", "table": "t"}
    },
    "columns": {
        "lon": "X",
        "lat": "Y",
        "type": "USE",
        "year": "BUILT",
        "area": "SQFT",
        "beds": "BEDS",
        "baths": "FULL",
        "half_baths": "HALF",
        "storeys": "STYLE",
        "wall": "EXT",
        "address": ["NO", "ST"],
    },
    "types": {"HOUSE": "house", "DUPLEX": "2", "CONDO": "flat"},
    "storeys": r"(\d+)( 1/2)? Story",
    "walls": {"Brick": "brick"},
    "added_by": "test",
}


def test_the_sources_in_the_repository_are_allowed():
    import glob

    paths = glob.glob("sources/homes/*.json")
    assert paths
    for path in paths:
        with open(path) as f:
            facts.check(json.load(f), path)


@pytest.mark.parametrize(
    "change, why",
    [
        ({"licence": "Public"}, "licence"),
        ({"licence_url": ""}, "licence"),
        ({"says": " "}, "licence"),
        ({"kind": "html"}, "kind"),
        ({"columns": {"year": "BUILT", "owner": "X"}}, "unknown"),
        ({"columns": {"year": "BUILT", "address": "OWNER_NAME"}}, "people"),
        ({"columns": {"year": "BUILT", "address": ["NO", "MAIL_ADDR1"]}}, "people"),
        ({"places": {"columns": {"key": "TAXPAYER"}}}, "people"),
        ({"counties": {"00001": {"columns": {"address": "GRANTOR"}}}}, "people"),
        ({"counties": {"00001": {"where": "OWNERNAME1 LIKE 'A%'"}}}, "people"),
        ({"counties": {"1": {}}}, "five digits"),
        ({"walls": {"Gold": "gold"}}, "walls"),
    ],
)
def test_a_source_without_a_licence_or_with_people_is_refused(change, why):
    with pytest.raises(ValueError, match=why):
        facts.check({**SETTINGS, **change})
    facts.check(SETTINGS)


def test_a_licence_that_changed_stops_the_run(tmp_path, monkeypatch):
    monkeypatch.setitem(facts.READERS, "ckan", (lambda at: ("other-closed", ""), None))
    with pytest.raises(RuntimeError, match="no longer says"):
        list(facts.table(SETTINGS, {}, [], str(tmp_path / "x")))


def test_only_the_named_columns_are_asked_for_and_pages_are_kept(tmp_path, monkeypatch):
    asked = []
    monkeypatch.setattr(facts, "get", lambda url, **q: asked.append(q) or {"result": {"records": [{"BUILT": 1950}]}})
    monkeypatch.setitem(facts.READERS, "ckan", (lambda at: ("cc-zero", "2026-01-02"), facts.ckan))
    at, columns = SETTINGS["counties"]["00001"], facts.wanted(SETTINGS["columns"])
    for _ in range(2):  # the second time from the folder
        assert list(facts.table(SETTINGS, at, columns, str(tmp_path / "x"))) == [{"BUILT": 1950}]
    assert len(asked) == 1 and asked[0]["fields"] == "X,Y,USE,BUILT,SQFT,BEDS,FULL,HALF,STYLE,EXT,NO,ST"


def row(x, y, **more):
    lat, lon = PROJECTION.to_latlon(x, y)
    return {"X": lon, "Y": lat, "USE": "HOUSE", "BUILT": "1950", "SQFT": "1500", "NO": "12", "ST": "OAK ST", **more}


def test_a_row_is_read_and_what_cannot_be_true_is_left_out():
    r = row(0, 0, BEDS=3, FULL=2, HALF=1, STYLE="STRY 1 1/2 Story With Basement", EXT="Brick")
    assert facts.read(r, SETTINGS) == {
        "year": 1950, "area": 1500, "beds": 3, "baths": 2.5, "storeys": 1.5, "wall": 2
    }  # fmt: skip
    assert facts.read({"BUILT": "0", "SQFT": "1", "BEDS": 0, "FULL": None, "STYLE": "Barn", "EXT": "?"}, SETTINGS) == {}
    assert facts.read({"BUILT": "9999", "SQFT": "1,200"}, SETTINGS) == {"area": 1200}


def test_rows_that_are_no_home_or_say_nothing_are_counted():
    rows = [
        row(1, 2),
        row(0, 0, USE="SHOP"),
        row(0, 0, BUILT=0, SQFT=0),
        {**row(0, 0), "X": None},
        row(5, 5, USE="DUPLEX"),
    ]
    homes, left = facts.homes_in(rows, SETTINGS, PROJECTION)
    assert [(h.kind, h.homes, h.address) for h in homes] == [("house", 1, "12 Oak St"), ("house", 2, "12 Oak St")]
    assert homes[0].spot == pytest.approx((1, 2), abs=0.01)
    assert dict(left) == {"not a home": 1, "neither year nor size": 1, "no position": 1}


def test_an_address_can_be_cut_out_of_a_code():
    s = {"columns": {"address": "A"}, "address": r"^\d{4} 0*([1-9]\d*)[A-Z]? +(.*?) *([A-Z]{2})[\dA-Z]{4}$"}
    assert facts.address({"A": "0000 0025 MADE UP          TE0000"}, s) == "25 Made Up Te"
    assert facts.address({"A": "nothing"}, s) == ""


def square(x, y, w, d=None):
    d = d or w
    return [(x, y), (x + w, y), (x + w, y + d), (x, y + d)]


def house(x, y, w=10, d=None, row=-1):
    ring = square(x, y, w, d)
    return facts.Building("0_0", ring, facts.middle(ring), abs(signed_area(ring)), row)


def record(ring=None, spot=(0, 0), kind="house", homes=1, **values):
    return facts.Record([ring] if ring is not None else None, spot, kind, {"year": 1950, **values}, homes, "1 Oak St")


def test_the_middle_lies_inside_a_bent_building():
    bent = [(0, 0), (30, 0), (30, 30), (25, 30), (25, 5), (0, 5)]
    assert facts.inside(facts.middle(bent), bent)
    assert facts.middle(square(0, 0, 10)) == pytest.approx((5, 5))


def test_a_house_alone_on_its_land_is_matched():
    found = [house(10, 10), house(25, 25, 7)]  # and a garage
    given, left = facts.by_land([record(square(0, 0, 40))], found)
    assert list(given) == [0] and not left


@pytest.mark.parametrize(
    "found, why",
    [
        ([house(10, 10), house(25, 25)], "two large buildings on the land"),
        ([house(36, 10)], "no building on the land"),  # its middle is next door
        ([house(33, 10)], "a building that is partly on other land"),
        ([], "no building on the land"),
    ],
)
def test_doubt_about_the_land_means_no_match(found, why):
    given, left = facts.by_land([record(square(0, 0, 40))], found)
    assert not given and dict(left) == {why: 1}


def test_land_listed_twice_in_another_shape_is_not_used():
    given, left = facts.by_land([record(square(0, 0, 40)), record(square(0, 0, 41))], [house(10, 10)])
    assert not given and left["a building that is partly on other land"] == 2


def test_a_point_counts_only_inside_a_building():
    found = [house(0, 0), house(20, 0)]
    given, left = facts.by_point([record(spot=(5, 5)), record(spot=(15, 5))], found)
    assert list(given) == [0] and dict(left) == {"the point is not in a building": 1}


def test_flats_share_only_what_is_the_same_for_all():
    flats = [record(kind="flat", beds=2, wall=2), record(kind="flat", beds=3, wall=2)]
    out, _ = facts.certain({0: flats}, [house(0, 0)])
    assert out == {0: ({"year": 1950, "wall": 2}, 2, "")}
    out, left = facts.certain({0: [record(), record()]}, [house(0, 0)])
    assert not out and left["several homes, but not flats"] == 1
    out, left = facts.certain({0: [record(kind="flat")]}, [house(0, 0)])
    assert not out and left["one flat of a building"] == 1


def test_a_size_that_does_not_fit_means_another_building():
    fits = lambda area, **more: bool(facts.certain({0: [record(area=area, **more)]}, [house(0, 0)])[0])
    assert fits(1500) and fits(1500, storeys=1) and not fits(9000) and not fits(100) and not fits(4000, storeys=1)
    assert facts.certain({0: [record(area=9000, homes=6)]}, [house(0, 0)])[0]


def test_a_row_counts_only_when_every_home_has_its_record():
    row = [house(n * 7.5, 0, 7.5, 12, row=4) for n in range(3)]
    given = {n: [record(area=1200)] for n in range(3)}
    assert len(facts.certain(given, row)[0]) == 3
    del given[1]
    out, left = facts.certain(given, row)
    assert not out and left["a row that is split in another way"] == 2


def test_a_row_is_split_as_the_page_does():
    homes = facts.outline([90, 2, 0, [500, 500, 300, 100, 0, 1]])
    assert len(homes) == 4 and abs(signed_area(homes[0])) == pytest.approx(75)
    assert sorted(round(sum(x for x, _ in h) / 4, 2) for h in homes) == [38.75, 46.25, 53.75, 61.25]
    assert len(facts.outline([90, 2, 0, [500, 500, 300, 100, 0, 1, 6]])) == 6


def test_a_county_from_start_to_finish(tmp_path, monkeypatch, capsys):
    us, out = tmp_path / "us", tmp_path / "out"
    us.mkdir()
    # Two houses in the square north-east of the middle: 10 by 10 m at (100, 100), and one at (200, 100).
    shapes = [[x, 1000, 100, 0, 0, 100, -100, 0] for x in (1000, 2000)]
    data = gzip.compress(json.dumps({"b": [[60, 1, 0, s] for s in shapes]}).encode())
    (us / "00001.pack").write_bytes(data)
    tiles.write_json(us / "00001.json.gz", {"origin": [40, -100], "squares": {"0_0": [0, len(data)]}})
    rows = [row(105, 105, BEDS=3), row(150, 105, BEDS=4)]
    monkeypatch.setitem(
        facts.READERS, "ckan", (lambda at: ("cc-zero", "2026-01-02"), lambda at, columns, folder, done: iter([rows]))
    )
    facts.county(SETTINGS, "test", "00001", (str(us), str(tmp_path / "raw"), str(out)))
    about = json.loads(gzip.decompress((out / "00001.facts.json.gz").read_bytes()))
    assert about["count"] == 1 and about["known"] == {"year": 1, "area": 1, "beds": 1}
    assert about["source"]["date"] == "2026-01-02" and about["sure"] == "recorded" and about["match"] == "point"
    at, length, homes = about["squares"]["0_0"]
    piece = json.loads(gzip.decompress((out / "00001.facts.pack").read_bytes()[at : at + length]))
    assert homes == 1 and piece == {
        "x": [1050], "y": [1050], "year": [1950], "area": [1500], "beds": [3], "address": ["12 Oak St"]
    }  # fmt: skip
    assert "50%" in capsys.readouterr().out


def server(rows, most=2, count=None):
    """A made-up map server that names at most so many row numbers at once."""

    def ask(url, **query):
        if not query:
            return {"maxRecordCount": 2, "objectIdField": "ID"}
        if "returnCountOnly" in query:
            return {"count": count or len(rows)}
        if "returnIdsOnly" in query:
            after = int(query["where"].split(">")[1]) if ">" in query["where"] else 0
            order = sorted if query.get("orderByFields") == "ID" else list
            return {"objectIds": [n for n in order(rows) if n > after][:most] or None}
        assert query["outFields"] == "BUILT"
        some = [int(n) for n in query["objectIds"].split(",")]
        return {"features": [{"attributes": {"BUILT": n}, "geometry": {"rings": []}} for n in some if n in rows]}

    return ask


def test_a_map_server_is_read_by_row_number_to_the_end(monkeypatch):
    monkeypatch.setattr(facts, "PAUSE", 0)
    at = {"address": "https://example.org/0"}
    monkeypatch.setattr(facts, "ask", server([7, 5, 9, 12, 11]))
    assert [[r["BUILT"] for r in page] for page in facts.arcgis(at, ["BUILT"])] == [[5, 7], [9, 11], [12]]
    monkeypatch.setattr(facts, "ask", server([5, 7], count=4))
    with pytest.raises(RuntimeError, match="4 rows but names only 2"):
        list(facts.arcgis(at, ["BUILT"]))


def test_terms_on_a_page_of_their_own_are_read_there(tmp_path, monkeypatch):
    s = {**SETTINGS, "licence": "Own terms", "terms_at": "https://example.org/terms", "says": "you may share"}
    monkeypatch.setitem(
        facts.READERS, "ckan", (lambda at: ("", ""), lambda at, columns, folder, done: iter([[{"A": 1}]]))
    )
    monkeypatch.setattr(facts, "download", lambda *a, **k: b"<p>Here <b>you</b> may&nbsp;share it</p>")
    assert list(facts.table(s, {}, [], str(tmp_path / "a"))) == [{"A": 1}]
    monkeypatch.setattr(facts, "download", lambda *a, **k: b"Ask us first")
    with pytest.raises(RuntimeError, match="no longer says"):
        list(facts.table(s, {}, [], str(tmp_path / "b")))


def test_homes_on_the_same_outline_are_flats():
    homes = [record(square(0, 0, 40)), record(square(0, 0, 40))]
    homes[1].address = "3 Oak St"
    given, _ = facts.by_land(homes, [house(10, 10)])
    assert facts.certain(given, [house(10, 10)])[0] == {0: ({"year": 1950}, 2, "")}


def test_a_house_listed_with_its_shed_is_one_house():
    land = square(0, 0, 40)
    one = lambda *homes: {n: (len(g), g[0].values) for n, g in facts.by_land(list(homes), [house(10, 10)])[0].items()}
    main = record(land, area=1500)
    assert one(main, record(land, area=1500)) == {}, "listed twice, or two homes side by side"
    assert one(*(record(land, kind="flat", area=900) for _ in range(3))) == {0: (3, {"year": 1950, "area": 900})}
    assert one(record(land, area=300), main, record(land, area=800)) == {0: (1, {"year": 1950, "area": 1500})}
    assert one(main, record(land, area=1400)) == {}, "two houses: which of them is this?"
    assert one(record(land, area=120), record(land, area=300)) == {}, "only sheds"


def test_flats_can_be_told_by_a_word_in_the_type():
    s = {**SETTINGS, "types": None, "flats": "condo"}
    homes, _ = facts.homes_in([row(0, 0, USE="Condo NL"), row(0, 0, USE="Single"), row(0, 0, USE=None)], s, PROJECTION)
    assert [h.kind for h in homes] == ["flat", "house", "house"]


def test_a_number_of_homes_is_not_about_people():
    facts.check({**SETTINGS, "columns": {"year": "BUILT", "units": "Occupancy"}})  # Connecticut's word for it
    with pytest.raises(ValueError, match="people"):
        facts.check({**SETTINGS, "columns": {"year": "BUILT", "units": "OWNER_OCCUPIED"}})


def test_without_a_word_for_the_type_every_record_is_a_house():
    columns = {k: v for k, v in SETTINGS["columns"].items() if k != "type"}
    homes, _ = facts.homes_in([row(0, 0)], {**SETTINGS, "types": None, "columns": columns}, PROJECTION)
    assert homes[0].kind == "house"


def test_whole_numbers_are_written_without_a_point():
    assert json.dumps(facts.read({"BUILT": "1950", "FULL": "2.0", "STYLE": "2 Story"}, SETTINGS)) == (
        '{"year": 1950, "baths": 2, "storeys": 2}'
    )


def settings(tmp_path, monkeypatch, **more):
    """Two made-up sources: county 01001, and 01003 with these settings."""
    (tmp_path / "sources/homes").mkdir(parents=True)
    for code, s in (("01001", SETTINGS), ("01003", {**SETTINGS, **more})):
        text = json.dumps({**s, "counties": {code: SETTINGS["counties"]["00001"]}})
        (tmp_path / f"sources/homes/{code}.json").write_text(text)
    monkeypatch.chdir(tmp_path)


def put(folder, code, **source):
    folder.mkdir(exist_ok=True)
    (folder / f"{code}.facts.pack").write_bytes(b"x")
    credit = {k: SETTINGS[k] for k in ("name", "url", "licence", "licence_url")}
    tiles.write_json(folder / f"{code}.facts.json.gz", {"count": 1, "source": {**credit, **source}})


def test_a_source_that_waits_for_a_yes_stays_here(tmp_path, monkeypatch):
    settings(tmp_path, monkeypatch, upload=False)
    for code in ("01001", "01003", "01005"):  # the last is of no source we know
        put(tmp_path / "facts", code)
    assert facts.ready("facts") == {"01": ["01001"]}
    store = Store({"versions/01.json": b'{"01001":{"map":"aaaaaaaaaa"}}'})
    assert facts.upload(store)[0] == 2
    live = json.loads(store["versions/01.json"])["01001"]
    assert live["map"] == "aaaaaaaaaa" and f"facts/01001/{live['facts']}.facts.pack" in store
    assert not any(k.startswith("facts/") and "01001" not in k for k in store)


def test_a_file_without_its_source_or_terms_does_not_go_online(tmp_path, monkeypatch):
    settings(tmp_path, monkeypatch)
    put(tmp_path / "facts", "01001")
    put(tmp_path / "facts", "01003", licence_url="")
    with pytest.raises(ValueError, match="01003.*under which terms"):
        facts.upload(Store())


class Store(dict):
    size = lambda self: 0

    def read(self, key):
        return self.get(key), None

    def replace(self, key, body, cache, tag):
        self[key] = body
        return "tag"

    def put(self, key, body, cache):
        self[key] = body


def test_portland_gets_its_whole_credit_line(request):
    with open(request.config.rootpath / "sources/homes/portland.json") as f:
        credit = json.load(f)["credit"]
    assert credit.startswith("Regional Land Information System data are a product of Metro and made publicly available")
    assert credit in (request.config.rootpath / "DATA.md").read_text()


def test_the_window_about_sources_counts_them(tmp_path):
    paths = [str(tmp_path / f"24031.{e}") for e in facts.PART["facts"]]
    (tmp_path / "24031.facts.pack").write_bytes(b"x")
    tiles.write_json(paths[1], {"count": 7, "source": {"date": "2026-12-04"}})
    live = {"24031": {"facts": sync.fingerprint(paths, {})}}
    assert coverage.counties(live, {"facts": str(tmp_path)}, {}, {})["24031"]["facts"][:2] == [7, "2026-12-04"]


def test_a_stopped_run_goes_on_where_it_was_unless_the_table_changed(tmp_path, monkeypatch):
    monkeypatch.setattr(facts, "PAUSE", 0)
    asked, broken, whole = [], [True], server([5, 7, 9, 12, 11])

    def ask(url, **query):
        if "objectIds" in query:
            if broken[0] and len(asked) == 1:
                raise OSError("busy")
            asked.append(query["objectIds"])
        return whole(url, **query)

    monkeypatch.setattr(facts, "ask", ask)
    day = ["2026-01-02"]
    monkeypatch.setitem(facts.READERS, "arcgis", (lambda at: ("cc-zero", day[0]), facts.arcgis))
    get = lambda: [
        r["BUILT"]
        for r in facts.table({**SETTINGS, "kind": "arcgis"}, {"address": "x"}, ["BUILT"], str(tmp_path / "a"))
    ]
    with pytest.raises(OSError, match="busy"):
        get()
    broken[0] = False
    assert get() == [5, 7, 9, 11, 12] and asked == ["5,7", "9,11", "12"]
    (tmp_path / "a/done.json").unlink()
    day[0] = "2026-02-03"
    assert get() == [5, 7, 9, 11, 12] and asked[3:] == ["5,7", "9,11", "12"]


def test_land_and_points_together_and_flats_share_the_land_of_one():
    found = [house(10, 10), house(110, 10), house(210, 10)]
    land = [record(square(0, 0, 40)), record(square(100, 0, 40), kind="flat")]
    dots = [
        record(spot=(115, 15), kind="flat"),
        record(spot=(215, 15), kind="flat"),
        record(spot=(15, 15), kind="flat"),
    ]
    given, left = facts.give(land + dots, found)
    assert {n: len(g) for n, g in given.items()} == {0: 1, 1: 2, 2: 1}
    assert left["a point on land that has a record"] == 1


def test_the_outlines_may_be_of_another_server_with_its_own_terms(tmp_path, monkeypatch):
    asked = []
    at = {"kind": "arcgis", "address": "y", "says": "freely", "columns": {"key": "ID"}, "where": "C=1"}
    lon, lat = zip(*(PROJECTION.to_latlon(x, y)[::-1] for x, y in [(0, 0), (40, 0), (40, 40), (0, 40), (0, 0)]))
    rows = [{"ID": 7, "rings": [list(zip(lon, lat))]}]
    monkeypatch.setitem(
        facts.READERS,
        "arcgis",
        (lambda at: asked.append(at["where"]) or ("may be Freely used", ""), lambda *a: iter([rows])),
    )
    places = facts.spots(SETTINGS, at, str(tmp_path / "p"), PROJECTION)
    assert asked == ["C=1"] and places["7"][0][0][2] == pytest.approx((40, 40), abs=0.01)
    homes, left = facts.homes_in(
        [{**row(0, 0), "K": 7}, {**row(5, 5), "K": 8}, {**row(5, 5, USE="CONDO"), "K": 8}],
        {**SETTINGS, "columns": {**SETTINGS["columns"], "key": "K"}},
        PROJECTION,
        places,
    )
    assert [bool(h.rings) for h in homes] == [True, False] and left["no position"] == 1


def test_a_record_of_a_shed_is_not_used_for_the_house():
    homes, left = facts.homes_in(
        [row(0, 0, SQFT=96), row(0, 0, SQFT=0), row(0, 0, SQFT=380, USE="CONDO")], SETTINGS, PROJECTION
    )
    assert [h.values for h in homes] == [{"year": 1950}, {"year": 1950, "area": 380}]
    assert left == {"smaller than a home": 1}


def test_stories_are_whole_or_half():
    of = lambda text: facts.read({"BUILT": 1950, "STYLE": text}, {**SETTINGS, "storeys": None}).get("storeys")
    assert [of(s) for s in ("2.1", "1.8", "1.75", "1", "0", None)] == [2, 2, 2, 1, None, None]
    assert of("1.5") == 1.5


def money(**more):
    """Settings of a source that also has the lot, the value for tax and the tax."""
    own = {"lot": "LOT", "worth": ["LAND", "HOUSE"], "worth_year": "ROLL", "tax": "TAX", "tax_year": "TAXYR"}
    return {**SETTINGS, "columns": {**SETTINGS["columns"], **own}, "note": "What the county thinks.", **more}


def test_lot_value_and_tax_are_read_with_their_year():
    given = {"LOT": "6214", "LAND": 200_000, "HOUSE": 212_400, "ROLL": "2026.01", "TAX": 5120.4, "TAXYR": 2025}
    found = facts.read(given, money())
    assert found == {"lot": 6210, "worth": 412_000, "worth_year": 2026, "tax": 5120, "tax_year": 2025}
    assert "worth" not in facts.read({**given, "HOUSE": 0}, money()), "a sum with a hole in it is too small"
    assert facts.read({"LOT": 0.25}, money(lot_in="acres")) == {"lot": 10_900}
    by_row = money(units_of_land={"A": "acres", "S": "sqft"})
    by_row["columns"]["lot_unit"] = "UNIT"
    assert facts.read({"LOT": "1.5", "UNIT": "A"}, by_row) == {"lot": 65_300}
    assert facts.read({"LOT": "7000", "UNIT": "S"}, by_row) == {"lot": 7000}


def test_a_copy_from_before_the_roll_is_ready_has_the_values_of_the_year_before():
    at = lambda *day: datetime.datetime(*day, 12, tzinfo=datetime.UTC).timestamp() * 1000
    assert facts.year_of(at(2026, 12, 3)) == 2026
    assert facts.year_of(at(2026, 2, 3)) == 2025
    assert facts.year_of(None) is None and facts.year_of(0) is None


def test_money_needs_a_year_and_a_note():
    for change in ({"note": " "}, {"columns": {**SETTINGS["columns"], "tax": "TAX"}}):
        with pytest.raises(ValueError, match=r"needs (a note|the year)"):
            facts.check(money(**change))
    facts.check(money())


def test_a_year_that_is_said_for_the_whole_source_counts_only_while_it_is_true():
    s = money(years={"worth": 2026, "until": "2027-06-30"})
    fresh, old = record(worth=412_000), record(worth=412_000, year=1956)
    facts.dated([fresh], s, "2027-01-01", "2027-01-02")
    facts.dated([old], s, "2027-07-02", "2027-07-02")
    assert fresh.values == {"year": 1950, "worth": 412_000, "worth_year": 2026}
    assert old.values == {"year": 1956}


def test_one_year_for_all_is_said_once():
    matched = {n: ({"worth": 1, "worth_year": 2026, "tax": 2, "tax_year": 2024 + n}, 1, "") for n in range(2)}
    assert facts.one_year(matched) == {"worth": 2026}
    assert [v for v, _, _ in matched.values()] == [{"worth": 1, "tax": 2, "tax_year": 2024 + n} for n in range(2)]


def test_a_lot_that_does_not_fit_its_outline_is_left_out():
    left, rings = collections.Counter(), [[(0, 0), (20, 0), (20, 30), (0, 30)]]  # 600 square metres, 6,458 square feet
    for lot, kept in ((6000, True), (600, False), (60_000, False)):
        values = {"lot": lot}
        facts.measure(values, rings, {}, left)
        assert ("lot" in values) == kept
    assert sum(left.values()) == 2
    values = {}
    facts.measure(values, rings, {"lot_from": "outline"}, left)
    assert values == {"lot": 6460}


def test_columns_added_later_are_asked_for_alone_and_only_a_row_that_is_the_same_gets_them(tmp_path, monkeypatch):
    c = SETTINGS["columns"]
    address = c["address"] if isinstance(c["address"], str) else c["address"][0]
    folder = f"{tmp_path}/01001"
    os.makedirs(folder)
    first = [{address: f"{n} MAPLE ST", "rings": [[n]]} for n in range(100)]
    tiles.write_json(f"{folder}/00000.json.gz", first)
    with open(f"{folder}/done.json", "w") as f:
        json.dump({"pages": 1, "changed": "", "fetched": "2027-01-01", "columns": facts.wanted(c)}, f)
    asked, new = [], [{address: f"{n} MAPLE ST", "LOT": 5000 + n} for n in range(100)]
    new[3] = {address: "3 OAK ST", "LOT": 1}

    def read(at, columns, folder, done):
        asked.append((at.get("bare"), columns))
        yield new

    monkeypatch.setitem(facts.READERS, SETTINGS["kind"], (lambda at: (SETTINGS["says"], ""), read))
    s = {**SETTINGS, "columns": {**c, "lot": "LOT"}}
    rows = list(facts.whole(s, {}, folder))
    found = {r["rings"][0][0]: r.get("LOT") for r in rows}
    assert found == {n: None if n == 3 else 5000 + n for n in range(100)}
    assert list(facts.whole(s, {}, folder)) == rows and len(asked) == 1, "kept after that"
    assert asked[0][0] and "LOT" in asked[0][1] and len(asked[0][1]) < len(facts.wanted(c)) + 1
    assert "LOT" not in next(facts.whole(s, {}, f"{tmp_path}/01001", kept_only=True))
    with open(f"{folder}/more/done.json") as f:
        assert json.load(f)["pages"] == 1
    tiles.write_json(f"{folder}/more/00000.json.gz", [*new[50:], *new[:50]])
    moved = {r[address]: r.get("LOT") for r in facts.whole(s, {}, folder)}
    assert moved == {r[address]: r.get("LOT") for r in rows}, "in another order, an address still finds its own"
    tiles.write_json(f"{folder}/more/00000.json.gz", [{address: "5 MAPLE ST", "LOT": n} for n in range(100)])
    with pytest.raises(RuntimeError, match="has changed"):
        list(facts.whole(s, {}, folder))


@pytest.mark.parametrize(
    ("values", "kept"),
    [
        ({"worth": 412_000, "worth_year": 2021}, True),
        ({"worth": 412_000, "worth_year": 2020}, False),
        ({"worth": 412_000, "worth_year": 2027}, True),
        ({"tax": 5120, "tax_year": 2026}, True),
        ({"tax": 5120, "tax_year": 2027}, False),
    ],
)
def test_old_money_and_a_tax_that_may_only_be_proposed_are_left_out(values, kept):
    home = record(**values)
    facts.dated([home], money(), "2026-12-30", "2027-01-02")
    assert home.values == {"year": 1950, **(values if kept else {})}
