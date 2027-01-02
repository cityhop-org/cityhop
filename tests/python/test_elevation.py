"""The ground of a county, from a made-up piece of the USGS model."""

import struct
import urllib.error
import zlib

import numpy as np
import pytest
from PIL import Image

from pipeline import county, elevation, parts
from pipeline.geo import TILE, Projection

SIDE, PIXEL = 1024, 1 / 1000  # a file of 2 x 2 blocks, a bit wider than a degree, with a height about every 100 m


def hill(lat, lon):
    """A straight slope, and a steep bank of 20 m where it crosses this line."""
    return 300 + 1000 * (lat - 33.5) + 500 * (lon + 84.5) + 20 * (lon > -84.4)


def tiff(heights, north, west, at_end=False):
    """Packed with zip and not as USGS does it, but laid out in the same way: blocks of 512, the corner and the size of a pixel."""
    blocks = [heights[r : r + 512, c : c + 512] for r in (0, 512) for c in (0, 512)]
    data = [zlib.compress(b.astype("<f4").tobytes()) for b in blocks]
    lists = 8 + sum(map(len, data)) if at_end else 8
    after = lists + 2 + 12 * 14 + 4
    first = 8 if at_end else after + 72 + 32
    starts = [first + sum(map(len, data[:n])) for n in range(4)]
    shorts = {256: SIDE, 257: SIDE, 258: 32, 259: 8, 262: 1, 277: 1, 317: 1, 322: 512, 323: 512, 339: 3}
    tags = [(tag, 3, 1, v) for tag, v in shorts.items()]
    tags += [(33550, 12, 3, after), (33922, 12, 6, after + 24), (324, 4, 4, after + 72), (325, 4, 4, after + 88)]
    if at_end:  # such a file also leaves out the tag for "as it is"
        tags = [(0, *t[1:]) if t[0] == 317 else t for t in tags]
    found = struct.pack("<H", 14) + b"".join(struct.pack("<HHII", *t) for t in sorted(tags)) + bytes(4)
    found += struct.pack("<9d", PIXEL, PIXEL, 0, 0, 0, 0, west, north, 0) + struct.pack("<8I", *starts, *map(len, data))
    body = b"".join(data)
    return b"II*\0" + struct.pack("<I", lists) + (body + found if at_end else found + body)


@pytest.fixture
def model(monkeypatch):
    """Two files side by side, n34w085 and n34w086, and nothing anywhere else. Every request goes on a list."""
    files, asked = {}, []
    for west in (-85, -86):
        corner = 34 + 12 * PIXEL, west - 12 * PIXEL
        lat = corner[0] - (np.arange(SIDE) + 0.5) * PIXEL
        lon = corner[1] + (np.arange(SIDE) + 0.5) * PIXEL
        files[elevation.name(34, -west)] = [hill(*np.meshgrid(lat, lon, indexing="ij")), *corner]

    def fetch(url, first, size):
        asked.append((url, first))
        found = files.get(url.rsplit("/", 2)[1])
        return tiff(*found)[first : first + size] if found else None

    monkeypatch.setattr(elevation, "fetch", fetch)
    return files, asked


@pytest.fixture
def old_source(monkeypatch):
    """The AWS tiles of before: 50 m below the sea everywhere, unless a test says otherwise."""
    colour = [127, 206, 0]
    monkeypatch.setattr(
        county.sources, "fetch_image", lambda url, path: Image.new("RGB", (256, 256), tuple(colour)).save(path, "PNG")
    )
    return colour


def terrain(folder, *origin):
    (folder / "terrain").mkdir(exist_ok=True)
    return county.Terrain(str(folder), Projection(*origin))


def heights(ground, i, j):
    at = ground.grid(i, j)
    return np.array([[at(i * TILE + c * 16, j * TILE + r * 16) for c in range(33)] for r in range(33)])


def truth(projection, i, j):
    return np.array(
        [[hill(*projection.to_latlon(i * TILE + c * 16, j * TILE + r * 16)) for c in range(33)] for r in range(33)]
    )


def test_a_square_has_the_heights_of_the_better_model(tmp_path, model, old_source):
    ground = terrain(tmp_path, 33.5, -84.5)
    assert np.abs(heights(ground, 1, 2) - truth(ground.projection, 1, 2)).max() < 0.02  # the source before says -50


def test_a_file_with_its_list_of_blocks_at_the_end(tmp_path, model, old_source):
    """Hawaii has such files."""
    model[0]["n34w085"].append(True)
    ground = terrain(tmp_path, 33.5, -84.5)
    assert np.abs(heights(ground, 1, 2) - truth(ground.projection, 1, 2)).max() < 0.02
    assert (tmp_path / "elevation/n34w085/list").exists()


def test_a_square_over_two_files_has_no_step_between_them(tmp_path, model, old_source):
    ground = terrain(tmp_path, 33.5, -85.001)
    ground.fetch_for([(0, 0)])
    got = heights(ground, 0, 0)
    assert np.abs(got - truth(ground.projection, 0, 0)).max() < 0.02
    assert len({url for url, _ in model[1]}) == 2


def test_two_counties_agree_on_the_ground_between_them(tmp_path, model, old_source):
    """Their squares do not line up, so the same place is asked for by way of two origins. One place also lies beyond the model."""
    model[0].pop("n34w086")
    a, b = terrain(tmp_path, 33.3, -84.2), terrain(tmp_path, 33.7, -84.9)
    for lat, lon in ((33.5, -84.45), (33.41, -84.4005), (33.6, -85.3)):
        (ax, ay), (bx, by) = a.projection.to_local(lat, lon), b.projection.to_local(lat, lon)
        one, other = a.model.heights(*a.places([ax], [ay])), b.model.heights(*b.places([bx], [by]))
        assert one == pytest.approx(other, abs=1e-6, nan_ok=True)
        assert np.isnan(one).all() == (lon < -85.1)


def test_the_old_source_fills_what_the_model_leaves_out(tmp_path, model, old_source):
    old_source[:] = 129, 44, 0  # 300 m
    model[0]["n34w085"][0][:, :600] = -999999  # as the file marks a place without a height
    ground = terrain(tmp_path, 33.5, -84.5)
    assert heights(ground, -2, 0) == pytest.approx(300)
    east = terrain(tmp_path, 33.5, -84.2)
    assert np.abs(heights(east, 0, 0) - truth(east.projection, 0, 0)).max() < 0.02
    nowhere = terrain(tmp_path, 31, -116)  # no file at all, like Mexico
    nowhere.fetch_for([(0, 0)])
    assert heights(nowhere, 0, 0) == pytest.approx(300)


def test_a_bridge_begins_on_the_same_ground_as_the_county(tmp_path, model, old_source, monkeypatch):
    monkeypatch.setattr(parts, "RAW", str(tmp_path))
    ground = terrain(tmp_path, 33.5, -84.5)
    at = TILE + 5 * 16, 2 * TILE + 7 * 16
    assert parts.Ground(ground.projection).height(*at) == heights(ground, 1, 2)[7, 5]


def test_the_floor_of_the_sea_is_not_taken_for_ground(tmp_path, model, old_source):
    assert heights(terrain(tmp_path, 31, -116), 0, 0) == pytest.approx(0)


def test_nothing_is_asked_twice_and_a_county_gets_all_it_needs_at_once(tmp_path, model, old_source):
    _, asked = model
    ground = terrain(tmp_path, 33.49, -84.49)
    squares = [(i, j) for i in range(-3, 3) for j in range(-3, 3)]
    ground.fetch_for(squares)
    before = len(asked)
    assert before == len(set(asked)) == 5  # the start of the file, and its four blocks
    first = [heights(ground, *s) for s in squares]
    again = terrain(tmp_path, 33.49, -84.49)
    assert all((heights(again, *s) == h).all() for s, h in zip(squares, first))
    assert len(asked) == before


def test_heights_keep_their_centimetres_on_disk():
    a = np.array([[0, 4000.04, -86.27], [np.nan, 12.344, np.nan], [0.01, -0.01, 6190.5]], "f4")
    back = elevation.unpack(elevation.pack(a), 3)
    assert (np.isnan(back) == np.isnan(a)).all() and np.nanmax(np.abs(back - a)) < 0.006


def test_only_a_clear_no_means_there_is_no_file(monkeypatch):
    def answer(code):
        def urlopen(*args, **kwargs):
            raise urllib.error.HTTPError("x", code, "", {}, None)

        monkeypatch.setattr(elevation.urllib.request, "urlopen", urlopen)

    monkeypatch.setattr(elevation.time, "sleep", lambda s: None)
    answer(404)
    assert elevation.fetch("https://example.com/x", 0, 9) is None
    answer(403)  # refused for now: kept as "no file", a whole degree would stay coarse for good
    with pytest.raises(urllib.error.HTTPError):
        elevation.fetch("https://example.com/x", 0, 9)
