import osmium
import pytest
from osmium.osm.mutable import Node, Way

from pipeline import openaddresses as oa
from pipeline import osm_points, tiles
from pipeline.geo import Projection


@pytest.fixture
def land(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    for folder in ("us", "raw/us/counties"):
        (tmp_path / folder).mkdir(parents=True)
    tiles.write_json("us/01001.json.gz", {"origin": Projection(40, -100).origin})
    tiles.write_json("us/01001.around.json.gz", {"zips": {}})
    monkeypatch.setattr("pipeline.streets.spelled", lambda names: {n: n.lower() for n in names})
    tags = {"addr:street": "Oak Trace", "addr:postcode": "00501"}
    with osmium.SimpleWriter("raw/us/counties/01001.osm.pbf") as w:
        w.add_node(Node(id=1, location=(-100, 40), tags={"addr:housenumber": "12", **tags}))
        w.add_node(Node(id=2, location=(-100, 40), tags={"addr:housenumber": "14"}))
        for n, (x, y) in enumerate(((0, 0), (0.001, 0), (0.001, 0.001), (0, 0.001)), 3):
            w.add_node(Node(id=n, location=(-100 + x, 40 + y)))
        w.add_way(Way(id=1, nodes=[3, 4, 5, 6, 3], tags={"building": "yes", "addr:housenumber": "16", **tags}))


def test_numbers_on_the_map_become_exact_points(land):
    osm_points.county("01001")
    assert oa.load("us/01001.points.json.gz")["source"]["licence"] == "ODbL"
    (first, second) = oa.unpack("01001")["Oak Trace", "00501"]
    assert first == (12, 0, 0) and second == (16, 43, 56), "the middle of the building"


def test_a_countys_own_numbers_are_not_written_over(land):
    tiles.write_json("us/01001.points.json.gz", {"source": {"licence": "CC0", "name": "The County"}})
    with pytest.raises(SystemExit, match="The County"):
        osm_points.county("01001")
