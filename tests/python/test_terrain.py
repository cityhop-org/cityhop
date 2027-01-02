"""Ground that cannot be real, as it is in the source: holes of -32768 and 32767, and pits along the coasts."""

import numpy as np

from pipeline.terrain import mend


def hills(n=256):
    y, x = np.mgrid[0:n, 0:n].astype(np.float32)
    return 200 + 60 * np.sin(x / 30) + 40 * np.cos(y / 22)


def test_good_ground_is_left_as_it_is():
    h = hills()
    assert mend(h) is h
    valley = h + 900 * np.clip(np.abs(np.arange(256) - 128) / 16 - 0.5, 0, 1).astype(np.float32)  # as deep as Yosemite
    assert mend(valley) is valley


def test_a_hole_is_filled_from_around_it():
    h, rng = hills(), np.random.default_rng(1)
    broken = h.copy()
    broken[100:130, 90:125] = np.where(rng.random((30, 35)) < 0.5, -32768, 32767)
    broken[99, 90:125] = 0  # the rim is a mix
    mended = mend(broken)
    assert np.abs(mended - h).max() < 60
    far = np.ones(h.shape, bool)
    far[95:135, 85:130] = False
    assert (mended[far] == h[far]).all()


def test_a_pit_at_the_coast_goes_and_the_sea_beside_it_stays():
    h = np.zeros((256, 256), np.float32)
    h[:, 128:] = -3
    broken = h.copy()
    broken[40:52, 60:71] = -19525
    broken[40:52, 71] = -7990
    broken[200:203, 200:203] = -600
    assert np.abs(mend(broken) - h).max() < 4


def test_a_hole_at_the_edge_of_a_tile():
    h = hills()
    broken = h.copy()
    broken[245:, 226:241] = -32768
    assert np.abs(mend(broken) - h).max() < 60


def test_a_tile_with_nothing_right_in_it_does_not_hang():
    assert mend(np.tile(np.float32([-32768, 32767]), (256, 128))).shape == (256, 256)
