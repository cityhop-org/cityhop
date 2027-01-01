import gzip
import json

import pytest

from pipeline import streets, sync
from tests.python.test_sync import Fake


def test_rows_hold_the_lowest_and_highest_number():
    assert list(
        streets.rows(
            [["Main St", "00501", [101, 98, 0, 0, 0, 0, 9, 98, -96, 1, 0, 0, 0, 9]], ["No Numbers Rd", "00501", []]]
        )
    ) == [("Main St", "00501", 2, 199)]


def test_a_piece_that_is_too_big_is_cut_by_more_letters(monkeypatch):
    monkeypatch.setattr(streets, "MOST", 2)
    names = {"Oak St": [1, 2], "Oakland Ave": [3], "Elm St": [4]}
    keys = {"Oak St": "oak street", "Oakland Ave": "oakland avenue", "Elm St": "elm street"}
    assert streets.split(names, keys) == {
        "oak": {"": 6},
        "oak_st": {"Oak St": [1, 2]},
        "oaklan": {"Oakland Ave": [3]},
        "elm": {"Elm St": [4]},
    }


def test_a_street_is_spelled_as_the_search_box_spells_it():
    assert streets.spelled(["Cmt Arenoso", "N Main St"]) == {
        "Cmt Arenoso": "caminito arenoso",
        "N Main St": "north main street",
    }


def test_only_missing_pieces_go_up(tmp_path, monkeypatch):
    places, folder, store = tmp_path / "places.gz", tmp_path / "streets/0123456789", Fake()
    folder.mkdir(parents=True)
    for name in ("oak.json.gz", "elm.json.gz"):
        (folder / name).write_bytes(b"x")
    places.write_bytes(gzip.compress(json.dumps({}).encode()))
    assert sync.streets(store, str(tmp_path), str(places)) == 0
    places.write_bytes(gzip.compress(json.dumps({"streets": "0123456789"}).encode()))
    assert sync.streets(store, str(tmp_path), str(places)) == 2 and "streets/0123456789/oak.json.gz" in store
    del store["streets/0123456789/oak.json.gz"]
    assert sync.streets(store, str(tmp_path), str(places)) == 1
    store.clear()
    monkeypatch.setattr(sync, "MOST_GB", 0)
    with pytest.raises(RuntimeError):
        sync.streets(store, str(tmp_path), str(places))
    assert not store
