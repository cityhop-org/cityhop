import json

import pytest

from pipeline import nearby
from pipeline.geo import Projection


@pytest.mark.parametrize(
    "tags, kind",
    [
        ({"shop": "supermarket"}, "grocery"),
        ({"shop": "shoes"}, None),
        ({"shop": "wholesale", "name": "Costco"}, "grocery"),
        ({"shop": "wholesale", "name": "Tile World"}, None),
        ({"amenity": "kindergarten"}, "daycare"),
        ({"amenity": "clinic"}, "doctor"),
        ({"amenity": "clinic", "healthcare": "hospital"}, "hospital"),
        ({"leisure": "fitness_centre"}, "gym"),
        ({"leisure": "fitness_centre", "access": "private"}, None),
        ({"leisure": "park"}, "park"),
        ({"amenity": "school", "name": "Oak School (historical)"}, None),
        ({"railway": "station"}, "train"),
        ({"railway": "station", "usage": "tourism"}, None),
        ({"highway": "bus_stop"}, "bus"),
        ({"shop": "chemist", "name": "CVS"}, "pharmacy"),
        ({"shop": "chemist", "name": "Sephora"}, None),
    ],
)
def test_kinds(tags, kind):
    assert nearby.kind_of(tags) == kind


def test_one_place_mapped_twice_counts_once():
    a, b, far = (
        (-84.3, 33.9, "Oak School", None),
        (-84.301, 33.9, "Oak school", None),
        (-84.4, 33.9, "Oak School", None),
    )
    assert nearby.once([(-84.3, 33.9001, "", None), a], 400) == [a]
    assert nearby.once([a, b, far, (-84.3, 33.9, "Elm School", None)], 400) == [
        a,
        far,
        (-84.3, 33.9, "Elm School", None),
    ]


def test_an_outline_keeps_its_shape_with_fewer_points():
    ring = [(x / 50, 0) for x in range(51)] + [(1, 1), (0, 1), (0, 0)]
    assert sorted(nearby.simpler(ring, 4)) == [(0, 0), (0, 1), (1, 0), (1, 1)]


def test_a_county_knows_the_nearest_across_its_border_and_not_the_rest():
    def square(x):
        return [[[[x, 0], [x + 0.1, 0], [x + 0.1, 0.1], [x, 0.1], [x, 0]]]]

    counties = {"00001": {"polygons": square(0)}, "00003": {"polygons": square(0.1)}}
    found = {k: [] for k in nearby.KINDS}
    found["grocery"] = [(0.01, 0.05, "Home", None), (0.101, 0.05, "Over", None)] + [
        (0.19, 0.001 * n, f"Deep {n}", None) for n in range(99)
    ]
    found["park"] = [(0.15, 0.05, "Green", [(0.11, 0.04), (0.19, 0.04), (0.19, 0.06)])]
    data = nearby.Places(found, counties).of("00001", Projection(0, 0), "2027-01-01")
    names = {r[2]: r[3:] for r in data["kinds"]["grocery"]}
    assert names["Home"] == [] and names["Over"] == ["00003"] and len(names) < 50
    x, y, name, other, outline = data["kinds"]["park"][0]
    assert other == "00003" and abs(outline[0] - 12245) < 5 and len(outline) == 6
    assert data["kinds"]["gym"] == [] and json.dumps(data)


def test_a_map_file_is_read(tmp_path):
    (
        tmp_path / "a.osm"
    ).write_text("""<osm version="0.6"><node id="1" lat="0" lon="0" version="1"/><node id="2" lat="0" lon="0.002" version="1"/><node id="3" lat="0.002" lon="0.002" version="1"/>
      <node id="4" lat="0.01" lon="0.01" version="1"><tag k="amenity" v="cafe"/><tag k="name" v="Bean"/></node><node id="5" lat="0.01" lon="0.02" version="1"><tag k="amenity" v="cafe"/></node>
      <way id="6" version="1"><nd ref="1"/><nd ref="2"/><nd ref="3"/><nd ref="1"/><tag k="leisure" v="park"/></way></osm>""")
    found = nearby.read(str(tmp_path / "a.osm"))
    assert [p[2] for p in found["cafe"]] == ["Bean"] and len(found["park"]) == 1 and len(found["park"][0][3]) == 3
