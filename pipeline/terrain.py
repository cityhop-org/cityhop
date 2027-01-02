"""Ground that cannot be real. The worldwide height tiles (AWS terrain tiles) have broken spots: holes filled with -32768 and 32767, and along
the coasts pits of hundreds of metres or of many kilometres. mend() finds them and fills them in from the ground around."""

import numpy as np

LOWEST, HIGHEST = (
    -11000,
    6200,
)  # metres: the floor of the deepest sea, and a little above the highest mountain of the US
STEP = 450  # metres from one pixel to the next, some 30 m away. No cliff is that steep, and without such a step nothing is changed
WIDE = 20  # pixels: what is off is narrower than twice this, so the ground on both sides of it shows
OFF = 1200  # metres below or above both sides. Yosemite Valley is 900 m deep
BESIDE = 250  # the same right at such a step
RIM = 2  # pixels around it that are a mix of right and wrong


def around(a, reach, pick, outside):
    """The most, or the least, within so many pixels of each. pick is np.max or np.min, outside what lies beyond the edge."""
    for axis in (0, 1):
        wide = np.pad(a, [(reach, reach) if k == axis else (0, 0) for k in (0, 1)], constant_values=outside)
        a = pick(np.lib.stride_tricks.sliding_window_view(wide, 2 * reach + 1, axis=axis), axis=-1)
    return a


def steps(h):
    """Which pixels are at a step that cannot be."""
    found = np.zeros(h.shape, bool)
    for a, b in ((np.s_[1:], np.s_[:-1]), (np.s_[:, 1:], np.s_[:, :-1])):
        high = np.abs(h[a] - h[b]) > STEP
        found[a] |= high
        found[b] |= high
    return found


def wrong(h):
    """Which pixels cannot be real, with a rim around them."""
    at_step = steps(h)
    if not at_step.any():
        return at_step
    unreal = (h < LOWEST) | (h > HIGHEST)
    # The ground with its narrow pits filled, and the same with its narrow peaks taken off.
    filled = around(around(np.where(unreal, -np.inf, h), WIDE, np.max, -np.inf), WIDE, np.min, np.inf)
    shaved = around(around(np.where(unreal, np.inf, h), WIDE, np.min, np.inf), WIDE, np.max, -np.inf)
    off = np.maximum(filled - h, h - shaved)
    return around(unreal | (off > OFF) | (at_step & (off > BESIDE)), RIM, np.max, False)


def mend(h):
    """Heights of one tile, with what cannot be real filled in from its edge inwards: each pixel takes the average of those around it that are known."""
    bad = wrong(h)
    if not bad.any() or bad.all():
        return h
    h, known = np.where(bad, 0, h), ~bad
    rows, columns = h.shape
    spots = [np.s_[y : y + rows, x : x + columns] for y in range(3) for x in range(3)]
    while not known.all():
        here, heights = np.pad(known, 1), np.pad(h, 1)
        count = sum(here[s].astype(h.dtype) for s in spots)
        new = ~known & (count > 0)
        h[new] = sum(heights[s] for s in spots)[new] / count[new]
        known |= new
    return h
