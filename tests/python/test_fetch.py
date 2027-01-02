import glob
import json

import pytest

from pipeline import fetch

GOOD = {
    "name": "Benches",
    "about": "Where to sit.",
    "source": "City",
    "url": "https://example.org",
    "license": "CC0",
    "share": True,
    "kind": "csv",
    "address": "https://example.org/benches.csv",
    "columns": {"lat": "y", "lon": "x", "name": "{park}", "value": "{seats} seats"},
    "added_by": "someone",
}
BOX = 40.7, -74.0, 40.8, -73.9


def test_rows_become_places_and_the_rest_is_dropped():
    found = [
        {"y": "40.75", "x": "-73.95", "park": " Main  Park ", "seats": "4"},
        {"y": "41.9", "x": "-73.95", "park": "Far", "seats": "4"},
        {"y": "", "x": "-73.95", "park": "Lost", "seats": "4"},
        {"y": "40.75", "x": "-73.95", "park": "Unknown", "seats": None},
    ]
    assert fetch.records(GOOD, found, BOX) == [{"lat": 40.75, "lon": -73.95, "name": "Main Park", "value": "4 seats"}]


def test_a_csv_file_is_read_with_only_the_wanted_columns(monkeypatch):
    monkeypatch.setattr(fetch, "download", lambda *a, **k: "y,x,park,seats,secret\n40.75,-73.95,Main,4,hush\n".encode())
    assert fetch.rows(GOOD, BOX) == [{"y": "40.75", "x": "-73.95", "park": "Main", "seats": "4"}]


@pytest.mark.parametrize(
    "change",
    [
        {"share": False},
        {"kind": "website"},
        {"address": "http://example.org/a.csv"},
        {"columns": {"lat": "y"}},
        {"columns": {**GOOD["columns"], "value": "{OwnerName}"}},
        {"columns": {**GOOD["columns"], "name": "{phone}"}},
    ],
)
def test_unlicensed_or_personal_sources_are_refused(change):
    with pytest.raises(ValueError):
        fetch.check({**GOOD, **change})


def test_every_source_in_the_repo_is_valid():
    for path in set(glob.glob("sources/*/*.json")) - {
        p for own in ("sold", "homes", "zones", "flood") for p in glob.glob(f"sources/{own}/*.json")
    }:
        with open(path) as f:
            fetch.check(json.load(f), path)
