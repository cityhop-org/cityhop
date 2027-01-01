"""The long form of a building. tests/js/schema.test.mjs reads the same examples, so that both languages agree."""

import json
from pathlib import Path

import pytest

from pipeline import buildings, match, world
from pipeline.geo import TILE, Projection, delta_line

ROOT = Path(__file__).parents[2]
EXAMPLES = ROOT / "schemas/world/examples"
GOOD = ["city-hall", "every-field", "least"]


def read(name):
    return json.loads((EXAMPLES / f"{name}.json").read_text())


def test_python_writes_city_hall_as_the_example_has_it():
    hall, fact = read("city-hall"), world.fact
    written = world.building(
        1237389116,
        outline=fact(hall["outline"]["value"], "osm", "mapped", "2025-12-25"),
        name=fact("Solana Beach City Hall", "osm", "mapped", "2025-12-25"),
        kind=fact("office", "rule", "estimated"),
        wall_height_m=fact(8.0, "usgs-laser", "measured", "2014"),
        roof_shape=fact("flat", "usgs-laser", "measured", "2014"),
        roof_colour=fact("#585d5c", "usgs-aerial", "measured"),
        year_built=None,
    )
    assert written == hall and json.loads(world.line(written)) == hall
    assert world.line(written).count("\n") == 1


def test_city_hall_is_building_24_of_its_square():
    """The corners in the example, put into the tile format, are the ones the game draws."""
    folder = str(ROOT / "tests/fixtures/counties")
    [(_, square)] = match.buildings(folder, "06073", ["-79_-8"])
    projection = Projection(*match.read(f"{folder}/06073.json.gz")["origin"])
    ring = [projection.to_local(lat, lon) for lon, lat in read("city-hall")["outline"]["value"]]
    assert delta_line(ring, -79 * TILE, -8 * TILE) == square[24][3]


@pytest.mark.parametrize("name", GOOD)
def test_good_examples_pass(name):
    assert world.problems(read(name)) == []


@pytest.mark.parametrize("bad", read("broken"), ids=lambda b: b["why"])
def test_broken_examples_are_refused_for_the_right_reason(bad):
    assert bad["at"] in [where for where, _ in world.problems(bad["building"])]
    with pytest.raises(ValueError):
        world.line(bad["building"])


def test_every_field_has_an_example():
    with open(world.SCHEMA) as f:
        schema = json.load(f)
    assert schema["properties"].keys() == read("every-field").keys()
    assert sorted(p.stem for p in EXAMPLES.glob("*.json")) == sorted([*GOOD, "broken"])


def test_the_schema_knows_every_place_the_builder_does():
    with open(world.SCHEMA) as f:
        known = json.load(f)["properties"]["place"]["properties"]["value"]["enum"]
    assert set(known) == {*buildings.HEIGHT, "brick_office"}


def test_ids():
    assert world.name_of(123) == "osm:w123" and world.name_of("r123/2") == "osm:r123/2"
    with pytest.raises(ValueError, match="not on the map"):
        world.name_of(0)
    with pytest.raises(ValueError):
        world.line({**read("least"), "wall_height_m": world.fact(float("nan"), "rule", "estimated")})
