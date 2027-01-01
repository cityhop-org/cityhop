import gzip
import json
import math
import struct
import zlib

import numpy as np
import pytest

from pipeline import ground
from pipeline.geo import TILE

M = np.arange(TILE + 1.0)


def hill(x, y):
    """A round hill of 40 m with a wall of 2 m across it."""
    return 100 + 40 * np.exp(-((x - 200) ** 2 + (y - 260) ** 2) / 20000) + 2 * (x > 301)


@pytest.fixture
def fine():
    return hill(M[None, :], M[:, None])


@pytest.fixture
def base():
    """What the game has today: every 16 m, softer and 1 m too high, in our units."""
    at = M[::16]
    soft = 101 + 35 * np.exp(-((at[None, :] - 200) ** 2 + (at[:, None] - 260) ** 2) / 26000)
    return np.round(soft * 10).astype(int) * ground.DM


def test_each_step_gets_closer_and_gives_back_the_exact_heights(base, fine):
    packed = ground.encode(base, fine)
    assert [len(packed[s]) for s in ground.STEPS] == [1, 4, 16, 64]
    gaps = [ground.off(base, 16, fine).mean()]
    for step in ground.STEPS:
        heights = ground.decode(base, packed, step)
        assert np.abs(heights * ground.UNIT / 100 - fine[::step, ::step]).max() <= ground.UNIT / 200 + 1e-9
        gaps.append(ground.off(heights, step, fine).mean())
    assert gaps == sorted(gaps, reverse=True) and gaps[0] > 0.9 and gaps[-1] < 0.01


def test_flat_ground_costs_nothing():
    flat = np.full((33, 33), 1000)
    packed = ground.encode(flat, np.full((513, 513), 20.0))
    assert not any(any(parts) for parts in packed.values())
    assert (ground.decode(flat, packed, 1) == 1000).all()


def test_a_hole_in_the_model_keeps_the_coarser_ground(base, fine):
    fine[:, 256:] = np.nan
    heights = ground.decode(base, ground.encode(base, fine), 8)
    assert (heights[:, 32:] == ground.double(base)[:, 32:]).all()
    assert np.abs(heights[:, :32] * 0.02 - fine[::8, :256:8]).max() < 0.011


def test_big_and_negative_differences_survive():
    patch = np.zeros((65, 65), int)
    patch[1, 1], patch[3, 2], patch[64, 63] = -20000, 300, -1
    assert (ground.unzipped(ground.zipped(patch, 2), 2) == patch).all()


def test_drawn_uses_the_triangles_of_the_game():
    heights = np.zeros((33, 33))
    heights[1, 1] = 16
    on = ground.drawn(heights, 16)
    assert on[16, 16] == 16 and on[8, 8] == 0 and on[12, 12] == 8  # the fold runs from south-east to north-west


def test_utm_agrees_with_a_known_place():
    # A survey mark in San Francisco, as its own record (HT3042) gives it in both.
    east, north = ground.utm(37.7515862750, -122.4477215111, 10)
    assert east == pytest.approx(548651.873, abs=0.01) and north == pytest.approx(4178397.144, abs=0.01)


def tiff(heights):
    """A GeoTIFF as USGS makes them, but packed with zip: one block of 512 pixels of 1 m, its corner at 500000 east, 4010000 north."""
    data = zlib.compress(heights.astype("<f4").tobytes())
    shorts = {256: 512, 257: 512, 258: 32, 259: 8, 262: 1, 277: 1, 317: 1, 322: 512, 323: 512, 339: 3}
    after = 8 + 2 + 12 * 14 + 4
    entries = [(tag, 3, 1, v) for tag, v in shorts.items()]
    entries += [(324, 4, 1, after + 72), (325, 4, 1, len(data)), (33550, 12, 3, after), (33922, 12, 6, after + 24)]
    head = b"II*\0" + struct.pack("<IH", 8, 14) + b"".join(struct.pack("<HHII", *e) for e in sorted(entries)) + bytes(4)
    return head + struct.pack("<9d", 1, 1, 0, 0, 0, 0, 500000, 4010000, 0) + data


def test_reads_parts_of_a_model_once_and_writes_a_county(tmp_path, monkeypatch):
    # Zone 11: the middle line is 117 degrees west. The square begins a little inside the made-up sheet.
    rows = np.arange(512.0)
    sheet = tiff(300 - 0.1 * np.repeat(rows[:, None], 512, 1))  # lower to the south
    asked = []

    def fetch(url, first, size):
        asked.append(url)
        return sheet[first : first + size] if "x50y401_" in url else None

    monkeypatch.setattr(ground, "fetch", fetch)
    n = 4009700 / 0.9996 / 6367449.0
    lat = math.degrees(n)
    for _ in range(20):  # the latitude of a point 300 m south of the sheet's edge
        lat += (4009700 - float(ground.utm(lat, -117, 11)[1])) / 111000
    square = {"base": 2700, "h": [0] * 1089}
    data = gzip.compress(json.dumps(square).encode())
    (tmp_path / "06073.pack").write_bytes(data)
    with gzip.open(tmp_path / "06073.json.gz", "wt") as f:
        json.dump({"origin": [lat, -117], "squares": {"0_0": [0, len(data), 0]}}, f)
    run = lambda: ground.main(
        "06073", ["0_0"], tmp_path, tmp_path / "raw", tmp_path / "out", True, lambda *a, **k: None
    )
    run()
    with gzip.open(tmp_path / "out/06073.ground.json.gz") as f:
        index = json.load(f)
    at, size, front, empty = index["squares"]["0_0"]
    pack = (tmp_path / "out/06073.ground.pack").read_bytes()
    assert at == 0 and size == len(pack) and 30 < empty < 60  # the sheet ends 300 m to the north
    sizes = struct.unpack_from("<85H", pack)
    assert 170 + sum(sizes) == size and 170 + sum(sizes[:5]) == front
    first = ground.unzipped(pack[170 : 170 + sizes[0]], 8)
    assert 2700 * ground.DM + first[0, 1] == pytest.approx(270 * 50, abs=3)
    assert first[10, 1] - first[0, 1] == pytest.approx(8 * 50, abs=3)  # 80 m north is 8 m up
    before = len(asked)
    run()
    assert len(asked) == before  # all kept on disk


def test_a_server_that_sends_the_whole_file_is_refused(monkeypatch):
    class Whole:
        status = 200
        __enter__ = lambda self: self
        __exit__ = lambda *a: None

    monkeypatch.setattr(ground, "PAUSE", 0)
    monkeypatch.setattr(ground.urllib.request, "urlopen", lambda *a, **k: Whole())
    with pytest.raises(ValueError, match="in parts"):
        ground.fetch("https://example.com/a.tif", 0, 10)


def test_an_older_file_with_its_list_at_the_end(tmp_path, monkeypatch):
    new = tiff(np.full((512, 512), 7.0))
    data, moved = new[8:], 200000
    count = struct.unpack_from("<H", data)[0]
    entries = [list(struct.unpack_from("<HHII", data, 2 + 12 * n)) for n in range(count)]
    for e in entries:
        if e[0] in (324, 33550, 33922):
            e[3] += moved
    listed = data[:2] + b"".join(struct.pack("<HHII", *e) for e in entries) + data[2 + 12 * count :]
    old = b"II*\0" + struct.pack("<I", 8 + moved) + bytes(moved) + listed
    monkeypatch.setattr(ground, "fetch", lambda url, first, size: old[first : first + size])
    sheet = ground.Sheet("x", tmp_path / "x")
    assert sheet.heights(np.array([500100.0]), np.array([4009900.0])) == 7
