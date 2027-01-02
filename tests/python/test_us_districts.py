import io
import zipfile

import numpy as np
import pytest
import shapefile

from pipeline import sync, us_districts
from pipeline.geo import Projection

STEP = 0.0001  # degrees, some 11 m


def border(n=200):
    """A crooked line from south to north at about lon 0.05."""
    rng = np.random.default_rng(3)
    lat = np.linspace(0, 0.1, n)
    return np.column_stack([0.05 + np.cumsum(rng.normal(0, STEP / 6, n)), lat])


def ring(*parts):
    r = np.vstack([np.array(p, float) for p in parts])
    return np.vstack([r, r[:1]])


@pytest.fixture
def two():
    """Two districts on either side of that line, the east one cut again in two at lat 0.04, where three of them meet."""
    line = border()
    k = 80
    west = ring([[0, 0]], line, [[0, 0.1]])
    south = ring(line[: k + 1][::-1], [[0.1, 0], [0.1, line[k][1]]])
    north = ring([[0.1, line[k][1]], [0.1, 0.1]], line[k:][::-1])
    return line, [west, south, north]


def metres(ring):
    return ring * us_districts.DEGREE


def farthest(points, ring):
    p, r = metres(points), metres(ring)
    return max(min(us_districts.distances(q[None], a, b)[0] for a, b in zip(r[:-1], r[1:])) for q in p)


def test_a_border_gets_simpler_and_stays_shared(two):
    line, rings = two
    west, south, north = us_districts.simplify(rings)
    assert len(west) < len(rings[0]) / 3
    for before, after in zip(rings, (west, south, north)):
        assert farthest(before, after) <= us_districts.ERROR + 0.01
        assert np.array_equal(after[0], after[-1])
    inner = {tuple(p) for p in west} & {tuple(p) for p in line}
    both = {tuple(p) for p in np.vstack([south, north])} & {tuple(p) for p in line}
    assert inner == both
    assert tuple(line[80]) in inner, "the corner where three meet stays"


def test_an_island_in_another_district_fits_its_hole():
    around = np.linspace(0, 2 * np.pi, 90)[:-1]
    island = ring(np.column_stack([0.05 + 0.01 * np.cos(around), 0.05 + 0.01 * np.sin(around)]))
    hole = np.roll(island[:-1][::-1], 31, 0)
    hole = np.vstack([hole, hole[:1]])
    outer = ring([[0, 0], [0.1, 0], [0.1, 0.1], [0, 0.1]])
    _, a, b = us_districts.simplify([outer, hole, island])
    assert {tuple(p) for p in a} == {tuple(p) for p in b}
    assert len(b) < 70


def packed(path, rows):
    parts = {k: io.BytesIO() for k in ("shp", "shx", "dbf")}
    w = shapefile.Writer(**parts, shapeType=shapefile.POLYGON)
    names = ("STATEFP", "GEOID", "NAME", "LOGRADE", "HIGRADE", "MTFCC")
    for n in names:
        w.field(n, "C", 60)
    for values, rings in rows:
        w.poly([r.tolist() for r in rings])
        w.record(*values)
    w.close()
    with zipfile.ZipFile(path, "w") as z:
        for k, v in parts.items():
            z.writestr(f"x/districts.{k}", v.getvalue())


def square(x0, y0, x1, y1):
    return ring([[x0, y0], [x0, y1], [x1, y1], [x1, y0]])


def test_reading_leaves_out_what_is_no_district(tmp_path):
    a = square(0, 0, 0.1, 0.1)
    packed(
        tmp_path / "d.zip",
        [
            (("00", "0000001", "OAK VALLEY USD", "PK", "12", "G5420"), [a, square(0.2, 0.2, 0.2001, 0.2001)]),
            (("00", "0099997", "School District Not Defined", "PK", "12", "G5420"), [a]),
            (("50", "5000007", "Elm Supervisory Union", "PK", "12", "G5430"), [a]),
            (("00", "0000002", "Elm High School District", "09", "12", "G5410"), [a]),
        ],
    )
    found = us_districts.read(tmp_path / "d.zip")
    assert list(found) == ["00"]
    oak, elm = found["00"]
    assert (oak["name"], oak["low"], oak["high"], len(oak["rings"])) == ("Oak Valley USD", "PK", "12", 1)
    assert (elm["low"], elm["high"]) == ("9", "12")


def test_a_county_gets_its_districts_and_those_right_beside_it():
    counties = us_districts.Counties(
        {
            "00001": {"polygons": [[square(0, 0, 0.1, 0.1).tolist()]]},
            "00003": {"polygons": [[square(0.1, 0, 0.2, 0.1).tolist()]]},
        }
    )
    found = [
        {"code": n, "rings": [square(*b)]}
        for n, b in {
            "whole": (-1, -1, 1, 1),
            "west": (0, 0, 0.1, 0.1),
            "near": (-0.05, 0, -0.001, 0.1),
            "far": (-0.05, 0, -0.01, 0.1),
        }.items()
    ]
    here = {c: [d["code"] for d in found] for c, found in us_districts.touching(counties, found).items()}
    assert here["00001"] == ["whole", "west", "near"]
    assert here["00003"] == ["whole", "west"]


def test_the_file_of_a_county():
    d = {"code": "0000001", "name": "Oak", "low": "K", "high": "8", "rings": [square(0, 0, 0.01, 0.01)]}
    data = us_districts.of([d], Projection(0, 0))
    code, name, low, high, [ring_] = data["districts"][0]
    assert (code, name, low, high) == ("0000001", "Oak", "K", "8")
    assert ring_[:2] == [0, 0]
    assert ring_[2:4] == [0, 1113]
    assert sum(ring_[2::2]) == sum(ring_[3::2]) == 0
    assert data["year"] and data["error"] == us_districts.ERROR
    assert sync.PARTS["districts"] == ("districts.json.gz",)
