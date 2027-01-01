import datetime
import json
import os

import pytest

from pipeline import coverage, sync
from pipeline.tiles import write_json

LAND = {
    "01001": [[-86.0, 32.0], [-85.0, 32.0], [-85.0, 33.0], [-86.0, 33.0], [-86.0, 32.0]],
    "01003": [[-85.0, 32.0], [-84.0, 32.0], [-84.0, 33.0], [-85.0, 33.0], [-85.0, 32.0]],
}


@pytest.fixture
def usa(tmp_path, monkeypatch):
    """One county with files that are live, and one whose files here are not the live ones."""
    monkeypatch.chdir(tmp_path)
    os.makedirs("us")
    for code in LAND:
        (tmp_path / f"us/{code}.pack").write_bytes(b"squares")
        write_json(f"us/{code}.json.gz", {"buildings": 12, "squares": {"0_0": [0, 1, 1], "0_1": [1, 1, 1]}})
        write_json(
            f"us/{code}.around.json.gz",
            {
                "prices": {
                    "month": "2026-11",
                    "years": "2020 to 2024",
                    "zips": {"1": {"value": 5}, "2": {"rent": 1}},
                    "areas": [[None, 1, []]],
                }
            },
        )
    write_json("us/01001.objects.json.gz", {"updated": "2026-12-01", "squares": {"0_0": [[0, 1, 1, 0]] * 3}})
    os.utime("us/01001.json.gz", (1798675200, 1798675200))
    monkeypatch.setattr(coverage, "osm_date", lambda: "2026-12-30")
    marks = {
        p: sync.fingerprint([f"us/01001.{e}" for e in ends], {})
        for p, ends in {
            "map": ("pack", "json.gz"),
            "around": ("around.json.gz",),
            "objects": ("objects.json.gz",),
        }.items()
    }
    return {"01001": marks, "01003": {"map": "something else"}}


def test_counts_and_dates_come_from_the_live_files(usa):
    has = coverage.counties(usa, {}, {}, {})
    assert has["01001"]["map"] == [
        12,
        "2026-12-30",
        datetime.datetime.fromtimestamp(1798675200, datetime.UTC).date().isoformat(),
    ]
    assert has["01001"]["hills"][:2] == [2, None]  # nobody says how old the hills are
    assert has["01001"]["prices"][:2] == [1, "2026-11"]  # a rent alone is not a price
    assert "values" not in has["01001"]  # the file is there, without any value in it
    assert has["01001"]["objects"][:2] == [3, "2026-12-01"]


def test_a_file_that_is_not_the_live_one_is_not_counted(usa):
    assert coverage.counties(usa, {}, {}, {})["01003"] == {"map": [None] * 3, "hills": [None] * 3}


def test_an_unchanged_file_is_not_read_twice(usa, monkeypatch):
    memory = {}
    first = coverage.counties(usa, {}, {}, memory)
    again = json.loads(json.dumps(memory))
    monkeypatch.setattr(coverage, "measure", None)
    assert coverage.counties(usa, {}, {}, again) == first


def test_a_source_is_planned_until_some_place_has_it():
    place = {"name": "A", "state": "AL"}
    packed = coverage.pack(
        {"01001": place | {"has": {"map": [5, "2026-12-30", "2026-12-30"]}}}, coverage.SOURCES, "2027-01-01"
    )
    planned = {s["id"]: s["planned"] for s in packed["sources"]}
    assert not planned["map"] and planned["objects"] and packed["dates"] == ["2026-12-30"]
    assert packed["places"]["01001"]["has"] == {0: [5, 0, 0]}
    packed = coverage.pack({"01001": place | {"has": {"objects": [5, None, None]}}}, coverage.SOURCES, "2027-01-01")
    assert not {s["id"]: s["planned"] for s in packed["sources"]}["objects"]


def test_a_town_brings_its_layers_and_the_numbers_of_its_county(tmp_path, monkeypatch):
    folder = tmp_path / "public-data/nyc"
    folder.mkdir(parents=True)
    write_json(
        str(folder / "dates.json.gz"),
        {
            "built": "2027-01-01",
            "rows": [
                {"what": "Streets, buildings, shops", "date": "2026-12-31"},
                {"what": "Trees", "date": "2026-12-24"},
            ],
        },
    )
    write_json(
        str(folder / "0_0.json.gz"), {"b": [1, 2, 3], "t": [1, 1, 2, 2], "y": [1900, 0, 1950], "s": [[0, 5, [1, 2]]]}
    )
    write_json(
        str(folder / "layers.json.gz"),
        [
            {
                "id": "schools",
                "name": "Schools",
                "source": "City",
                "url": "https://x.test",
                "about": "",
                "updated": "2026-04-09",
                "records": [1],
            }
        ],
    )
    monkeypatch.chdir(tmp_path)
    rows, more = coverage.town("nyc", {"addr": [7, "2024", "2026-12-31"]})
    assert (
        rows["map"] == [3, "2026-12-31", "2027-01-01"]
        and rows["trees"][:2] == [2, "2026-12-24"]
        and rows["towers"][0] == 2
    )
    assert (
        rows["addr"] == [7, "2024", "2026-12-31"]
        and rows["layer-schools"] == [1, "2026-04-09", None]
        and "objects" not in rows
    )
    assert rows["sold"][:2] == [2, None] and [s["id"] for s in more] == ["layer-schools"]


def test_neighbours_share_their_border_on_the_map():
    found = {c: {"polygons": [[ring]]} for c, ring in LAND.items()}
    shapes, (wide, high) = coverage.shapes(found, 200)

    def points(code):
        x = y = 0
        out = set()
        for dx, dy in zip(*[iter(shapes[code][0])] * 2):
            x, y = x + dx, y + dy
            out.add((x, y))
        return out

    assert wide == 200 and 80 < high < 200 and len(points("01001") & points("01003")) == 2
