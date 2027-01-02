"""Water that only OpenStreetMap has: ponds, large pools and fountains. tests/python/test_county.py has the Census and the squares."""

import numpy as np
import osmium

from pipeline import water

K = 1 / 100000


def box(x, y, w, h):
    return [(x, y), (x + w, y), (x + w, y + h), (x, y + h), (x, y)]


def test_water_all_year_under_the_sky():
    assert water.is_wet({"natural": "water"}) and water.is_wet({"leisure": "swimming_pool"})
    assert water.is_wet({"natural": "water", "basin": "retention", "intermittent": "no"})
    for dry in (
        {"natural": "water", "intermittent": "yes"},
        {"natural": "water", "basin": "detention"},
        {"landuse": "basin"},
        {"leisure": "swimming_pool", "indoor": "yes"},
        {"amenity": "fountain", "fountain": "splash_pad"},
        {"natural": "wood"},
    ):
        assert not water.is_wet(dry), dry


def test_only_what_the_census_does_not_have():
    lake = [box(0, 0, 200, 200), box(80, 80, 40, 40)]  # with an island
    same, pond, tiny, beside = box(10, 10, 180, 180), box(400, 0, 30, 30), box(500, 0, 5, 5), box(190, 0, 100, 50)
    assert water.missing([same, pond, tiny, beside], [lake]) == [pond, beside]
    assert water.missing([pond], []) == [pond]


def test_a_shore_gets_fewer_points():
    a = np.linspace(0, 2 * np.pi, 400)
    ring = [(100 * np.cos(t), 100 * np.sin(t)) for t in a[:-1]]
    ((*line,),) = water.missing([[*ring, ring[0]]], [])
    assert 8 < len(line) < 60 and line[0] == line[-1]


def test_ponds_and_fountains_are_read_from_the_map(tmp_path, monkeypatch):
    monkeypatch.setattr(water, "RAW", str(tmp_path))
    (tmp_path / "counties").mkdir()
    nodes, ways = [], []

    def way(tags, ring):
        first = len(nodes) + 1
        nodes.extend((first + n, x * K, y * K, {}) for n, (x, y) in enumerate(ring[:-1]))
        ways.append((len(ways) + 1, [*range(first, first + len(ring) - 1), first], tags))

    way({"natural": "water"}, box(0, 0, 50, 50))
    way({"natural": "water", "intermittent": "yes"}, box(100, 0, 50, 50))
    way({"amenity": "fountain"}, box(200, 0, 40, 40))
    nodes += [
        (900, 10 * K, 10 * K, {"amenity": "fountain", "fountain": "nozzle"}),
        (901, 12 * K, 10 * K, {"amenity": "fountain", "fountain": "bubbler"}),
        (902, 12 * K, 10 * K, {"amenity": "fountain", "indoor": "yes"}),
    ]
    with osmium.SimpleWriter(str(tmp_path / "counties/01001.osm.pbf")) as out:
        for n, lon, lat, tags in nodes:
            out.add_node(osmium.osm.mutable.Node(id=n, location=(lon, lat), tags=tags))
        for n, refs, tags in ways:
            out.add_way(osmium.osm.mutable.Way(id=n, nodes=refs, tags=tags))
    rings, jets = water.mapped("01001")
    assert len(rings) == 2, "the pond and the fountain's basin"
    # The one on the map, and one in the middle of the basin that has none.
    assert np.allclose(sorted(jets), [(10 * K, 10 * K), (220 * K, 20 * K)], atol=1e-7)
    assert water.mapped("99999") == ([], [])
