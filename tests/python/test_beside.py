"""Which counties are next door, for riding over a county line."""

import gzip
import json

from pipeline import beside


def county(name, x, y, size=1):
    ring = [[x, y], [x + size, y], [x + size, y + size], [x, y + size], [x, y]]
    return {"name": name, "state": "XX", "polygons": [[ring]]}


FOUND = {
    "01001": county("Left County", 0, 0),
    "01003": county("Right County", 1, 0),
    "01005": county("Far Parish", 5, 5),
}


def test_neighbours_in_the_order_of_the_small_map():
    assert beside.beside(FOUND) == {"01001": ["01003"], "01003": ["01001"], "01005": []}


def test_a_town_names_its_counties():
    assert beside.of_town(["Right", "Far Parish"], FOUND, ["01003", "01005"]) == ["01003", "01005"]


def test_the_file_has_every_county_and_goes_both_ways():
    with gzip.open("web/beside.json.gz") as f:
        made = json.load(f)
    assert len(made) > 3100
    assert all(code in made[other] for code, around in made.items() if code != "nyc" for other in around)
    with gzip.open("public-data/nyc/minimap.json.gz") as f:
        assert len(made["nyc"]) == len(json.load(f)["counties"]) - 1
