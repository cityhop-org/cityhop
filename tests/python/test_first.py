import gzip
import json

from pipeline import first

INDEX = {
    "start": [-10.0, 300.0, 1.5],
    "squares": {"-1_0": [0, 900, 90], "0_0": [1000, 500, 50], "1_0": [9000, 700, 70], "-1_2": [99000, 10, 1]},
}


def test_the_squares_are_those_the_first_picture_waits_for():
    assert first.near(INDEX["squares"], INDEX["start"]) == ["-1_0", "0_0"]
    assert first.near(INDEX["squares"], [-10.0, 1000.0]) == ["-1_2"]


def test_neighbours_in_the_pack_come_in_one_piece():
    assert first.joined([(1000, 50), (0, 90)]) == [[0, 1050]]
    assert first.joined([(0, 10), (30_000, 10)]) == [[0, 10], [30_000, 10]]
    assert first.joined([(0, 1_999_990), (1_999_995, 10)]) == [[0, 1_999_990], [1_999_995, 10]], "never too large"


def test_only_counties_that_changed_are_read_again(tmp_path):
    marks = {"13001": {"map": "a" * 10, "water": "b" * 10, "find": "c" * 10, "photo": "d" * 10}}
    asked = []

    def fetch(name):
        asked.append(name)
        if name == "versions/13.json":
            return json.dumps(marks).encode()
        if name.startswith("versions/"):
            raise first.live.urllib.error.HTTPError(name, 404, "", None, None)
        body = {"squares": {"0_0": [7000, 300, 800, "x"]}} if name.startswith("photo/") else INDEX
        return gzip.compress(json.dumps(body).encode())

    out = str(tmp_path)
    assert first.refresh(out, fetch) == 1
    want = {
        "map": "a" * 10,
        "photo": "d" * 10,
        "water": "b" * 10,
        "squares": [[0, 1550]],
        "photos": [[7000, 1100]],
    }
    assert first.read(out, "13") == {"13001": want}
    asked.clear()
    marks["13001"]["water"] = "e" * 10  # new water does not move the squares
    assert first.refresh(out, fetch) == 0
    assert first.read(out, "13") == {"13001": want | {"water": "e" * 10}}
    assert all(name.startswith("versions/") for name in asked)
    marks["13001"]["map"] = "f" * 10
    assert first.refresh(out, fetch) == 1
