import glob
import gzip
import io
import json
import urllib.error

import pytest
from test_sync import Fake

from pipeline import sold, sources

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
INDEX = {"origin": [41.0, -73.0], "squares": {"0_0": [0, 1, 1]}}


def row(**change):
    return {
        "spot": {"type": "Point", "coordinates": [-72.999, 41.001]},
        "address": "12  MAIN ST",
        "amount": "415000",
        "day": "2025-09-30T00:00:00.000",
        "residentialtype": "Single Family",
        **change,
    }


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
        {"columns": {**GOOD["columns"], "name": "x"}},
    ],
)
def test_unlicensed_or_personal_sources_are_refused(change):
    sold.check(GOOD)
    with pytest.raises(ValueError):
        sold.check({**GOOD, **change})


def test_every_source_in_the_repo_is_valid():
    paths = glob.glob("sources/sold/*.json")
    assert paths
    for path in paths:
        with open(path) as f:
            sold.check(json.load(f), path)


def test_unclear_sales_are_dropped_and_only_the_newest_of_a_home_stays():
    found = [
        row(day="2024-01-02"),
        row(),
        row(address="14 MAIN ST", amount="1"),
        row(address="15 MAIN ST", residentialtype="Boat"),
        row(address="16 MAIN ST", spot=None),
        row(address=""),
        row(address="17 MAIN ST UNIT 2", residentialtype="Condo", day="2025-01-05"),
    ]
    assert [(s[2], s[3], s[4], s[5]) for s in sold.sales(GOOD, found)] == [
        (415000, "2025-09-30", "house", "12 MAIN ST"),
        (415000, "2025-01-05", "condo", "17 MAIN ST UNIT 2"),
    ]


def test_a_sale_lands_in_its_square_and_outside_the_county_is_left_out():
    far = row(address="1 FAR RD", spot={"coordinates": [-70, 41]})
    assert sold.place(sold.sales(GOOD, [row(), far]), INDEX) == {"0_0": [[84, 111, 415, "2025-09", 0, "12 Main St"]]}


def test_a_changed_licence_stops_the_run(monkeypatch):
    monkeypatch.setattr(sold, "download", lambda *a, **k: b'{"license": {"name": "Public Domain"}}')
    sold.licence(GOOD)
    monkeypatch.setattr(sold, "download", lambda *a, **k: b"{}")
    with pytest.raises(RuntimeError):
        sold.licence(GOOD)


def test_only_the_named_columns_are_asked_for_page_by_page(monkeypatch):
    asked = []

    def answer(url, **query):
        asked.append(query)
        return [{"d": "2025-09-30T00"}] if "max" in query["select"] else [row()] * (2 if query["offset"] == 0 else 1)

    monkeypatch.setattr(sold, "ask", answer)
    monkeypatch.setattr(sold, "PAGE", 2)
    assert len(sold.rows(GOOD)) == 3
    assert (
        asked[1]["select"] == "address,amount,day,residentialtype,spot"
        and "day > '2024-09-30'" in asked[1]["where"]
        and asked[2]["offset"] == 2
    )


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
