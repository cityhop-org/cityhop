"""Single trees from USGS laser scans: uv run --group scans python -m pipeline.trees [--us FOLDER] [--out FOLDER] 13089 [-- i_j ...]

The scans of laser.py hit trees too: whatever stands well above the ground, belongs to no building and is not smooth like a roof or lets part
of the light through. This lays those points on a grid of square metres, where every cell belongs to the highest spot near it, and keeps
what has the shape of a crown. A wood becomes the tops seen from above, not every trunk in it.

Writes <code>.trees.pack, each square's trees packed on their own and glued together, and <code>.trees.json.gz, which says where each one is:
{"source", "scan", "flown", "updated", "squares": {"i_j": [first byte, bytes, trees]}}. A square is [[x, ...], [y, ...], [height, ...],
[width, ...]], all whole metres, x and y from its south-west corner. Trees are in the order of x, and each x is the step from the one before.
A square in the list with 0 trees was scanned and has none. One that is not in the list was never looked at: keep the estimate there."""

import argparse
import datetime
import gzip
import json
import math
import os
import time

import numpy as np

from . import records, tiles
from .geo import TILE, Projection
from .laser import SCANS, Scan, Standing, grid, inside, outline, slopes, to_edge

AROUND = 12  # metres around a square that are read too, for crowns on its edge
SIDE = TILE + 2 * AROUND  # cells of one metre, in both directions
LOW, HIGH = 2, 60  # metres above the ground between which points may be part of a tree
SHORT, NARROW = 4, 2.6  # metres: a lower or thinner thing is a bush, a car, a sign or a street light
WALL = 2  # metres around an outline that still count as the building: eaves, and outlines that are off
ROUGH, THROUGH = 0.35, 0.15  # metres off a smooth surface, or the share of pulses that went on: either one means leaves
REACH = 0.12  # a tree's top is the highest spot within this share of its height, and 1 to 4 m
SLENDER = 0.3  # thickness of a crown from above over its length: below this it is a wire or a wall
FULL = 0.55  # share of a crown's ellipse that has points in it
ABOVE, ENOUGH = 1.9, 200  # times what 90% of the trees stay under, and from how many trees on that says something
TALL = 30  # metres: a tree up to here is never too tall
DEEP = 0.2  # share of its height over which a tree has points. A wire has them at one height only


def ring_of(building):
    """The outline in metres, also of a row of townhouses."""
    if building[1] != 2:
        return outline(building[3])
    x, y, length, depth, angle = building[3][:5]
    u, v = math.cos(angle) / 20, math.sin(angle) / 20
    return [
        (x / 10 + s * u * length - t * v * depth, y / 10 + s * v * length + t * u * depth)
        for s, t in ((-1, -1), (1, -1), (1, 1), (-1, 1))
    ]


def built(buildings, points):
    """Which cells belong to a building, each outline laid on what the scan shows, as laser.py does."""
    mask, rings = np.zeros((SIDE, SIDE), bool), [ring_of(b) for b in buildings]
    if not rings:
        return mask
    stands = Standing(points)
    all_, _ = stands.shift(rings)
    for ring in rings:
        own, gain = stands.shift([ring], all_, 1.5)
        ring = np.asarray(ring) + (own if gain > 0.05 else all_)
        low = np.maximum(np.floor(ring.min(0) + AROUND - WALL).astype(int), 0)
        high = np.minimum(np.ceil(ring.max(0) + AROUND + WALL).astype(int), SIDE)
        if (high > low).all():
            i, j = (a.ravel() for a in np.meshgrid(*map(np.arange, low, high), indexing="ij"))
            x, y = i + 0.5 - AROUND, j + 0.5 - AROUND
            mask[i, j] |= inside(ring, x, y) | (to_edge(ring, x, y) < WALL)
    return mask


def ground_under(points, size=4):
    """Height of the ground as a function of x and y, also under what stands on it."""
    g, a, b = grid(points[:, 0], points[:, 1], points[:, 2], size)
    while np.isnan(g).any():
        near = np.stack([np.roll(g, d, axis) for d in (1, -1) for axis in (0, 1)])
        has = ~np.isnan(near)
        mean = np.where(has, near, 0).sum(0) / np.maximum(has.sum(0), 1)
        g = np.where(np.isnan(g) & has.any(0), mean, g)

    def at(x, y):
        u, v = (np.clip(q / size - 0.5 - c, 0, n - 1.001) for q, c, n in ((x, a, g.shape[0]), (y, b, g.shape[1])))
        i, j = u.astype(int), v.astype(int)
        u, v = u - i, v - j
        return (g[i, j] * (1 - v) + g[i, j + 1] * v) * (1 - u) + (g[i + 1, j] * (1 - v) + g[i + 1, j + 1] * v) * u

    return at


def blur(a, weights):
    for axis in (0, 1):
        a = sum(np.roll(a, n - len(weights) // 2, axis) * w for n, w in enumerate(weights))
    return a


def tops(height):
    """For every cell, the number of the cell that is the top of its tree: step to the highest one near, until there is none higher."""
    smooth = blur(height, np.exp(-(np.arange(-3, 4) ** 2) / 2) / 2.5066)
    smooth += np.random.default_rng(1).random(smooth.shape) * 1e-6  # so that no two are the same
    number = np.arange(height.size).reshape(height.shape)
    best, to, reach = smooth.copy(), number.copy(), np.clip(1 + REACH * height, 1.5, 4)
    for a in range(-4, 5):
        for b in range(-4, 5):
            other = np.roll(smooth, (a, b), (0, 1))
            up = (math.hypot(a, b) <= reach) & (other > best)
            best, to = np.where(up, other, best), np.where(up, np.roll(number, (a, b), (0, 1)), to)
    to = to.ravel()
    while (to[to] != to).any():
        to = to[to]
    return to


def find(points, buildings):
    """[[x, y, height, width of the crown], ...] in metres, for points as laser.Scan gives them, from the square's corner.
    None where the scan has nothing."""
    ground = points[points[:, 3] > 0]
    if len(ground) < 3:
        return None
    p = points[points[:, 3] == 0]
    i, j = (np.floor(p[:, a] + AROUND).astype(int) for a in (0, 1))
    up = p[:, 2] - ground_under(ground)(p[:, 0], p[:, 1])
    ok = (up > LOW) & (up < HIGH) & (np.minimum(i, j) >= 0) & (np.maximum(i, j) < SIDE)
    i, j, up, through = i[ok], j[ok], up[ok], p[ok, 4] == 0
    top, bottom, hits, soft = (np.full((SIDE, SIDE), v) for v in (0.0, 99.0, 0.0, 0.0))
    np.maximum.at(top, (i, j), up)
    np.minimum.at(bottom, (i, j), up)
    np.add.at(hits, (i, j), 1)
    np.add.at(soft, (i, j), through)
    off = np.nan_to_num(slopes(np.where(top > 0, top, np.nan))[2], nan=9)  # too few neighbours for a roof
    leaves = (off > ROUGH) | (blur(soft, [1, 1, 1]) > THROUGH * blur(hits, [1, 1, 1]))
    height = np.where((top > 0) & leaves & ~built(buildings, points), top, 0)

    # One number per tree from here on, counted at the cell of its top.
    cell = np.flatnonzero(height)
    tree, h = tops(height)[cell], height.ravel()[cell]
    tall, base = np.zeros(height.size), np.full(height.size, 99.0)
    np.maximum.at(tall, tree, h)
    crown = h > 0.3 * tall[tree]  # not the bushes at its foot
    cell, tree = cell[crown], tree[crown]
    np.minimum.at(base, tree, bottom.ravel()[cell])
    there, tree, cells = np.unique(tree, return_inverse=True, return_counts=True)
    tall, base = tall[there], base[there]
    mean = lambda v: np.bincount(tree, v, len(there)) / cells
    x, y = cell // SIDE + 0.5 - AROUND, cell % SIDE + 0.5 - AROUND
    mx, my = mean(x), mean(y)
    xx, yy, xy = mean(x * x) - mx * mx + 1 / 12, mean(y * y) - my * my + 1 / 12, mean(x * y) - mx * my
    middle, differ = (xx + yy) / 2, np.hypot((xx - yy) / 2, xy)
    slender = np.sqrt((middle - differ) / (middle + differ))
    full = cells / (4 * math.pi * np.sqrt(xx * yy - xy * xy))
    width = 2 * np.sqrt(cells / math.pi)
    good = (tall >= SHORT) & (width >= NARROW) & (slender > SLENDER) & (full > FULL) & (tall - base > DEEP * tall)
    good &= (np.minimum(mx, my) >= 0) & (np.maximum(mx, my) < TILE)
    return np.column_stack([mx, my, tall, width])[good]


def too_tall(heights):
    """From which height on something is no tree here but a crane, a mast or the corner of a tower, in metres. Trees of one place are about as
    tall as each other: where most stay under 17 m, one of 45 m is a crane, and among the oaks of Atlanta it is a tree."""
    return max(TALL, ABOVE * float(np.percentile(heights, 90))) if len(heights) >= ENOUGH else math.inf


def packed(trees):
    """A square's trees as bytes for the pack."""
    t = np.column_stack([np.floor(trees[:, :2]), np.round(trees[:, 2:])]).astype(int)
    t = t[np.lexsort((t[:, 1], t[:, 0]))]
    t[1:, 0] = np.diff(t[:, 0])
    return gzip.compress(json.dumps(t.T.tolist(), separators=(",", ":")).encode(), 9, mtime=0)


def main(code, wanted=(), us="us", out=None, say=print):
    name, flown = SCANS[code]
    with gzip.open(f"{us}/{code}.json.gz") as f:
        index = json.load(f)
    projection, scan, listed, at, start = Projection(*index["origin"]), Scan(name), {}, 0, time.time()
    squares = [k for k in index["squares"] if not wanted or k in wanted]
    squares.sort(key=lambda k: [int(n) for n in k.split("_")])  # side by side, so files are shared
    path = f"{out or us}/{code}.trees"
    found = {}
    with open(f"{us}/{code}.pack", "rb") as pack:
        for key in squares:
            first, size, *_ = index["squares"][key]
            pack.seek(first)
            buildings = json.loads(gzip.decompress(pack.read(size)))["b"]
            x, y = (int(n) * TILE for n in key.split("_"))
            points = scan.points(projection, x - AROUND, y - AROUND, x + TILE + AROUND, y + TILE + AROUND)
            read = time.time()
            points = points.astype("f8") - [x, y, 0, 0, 0]
            trees = find(points, buildings)
            if trees is None:
                say(f"{key}: not in the scan", flush=True)
                continue
            found[key] = trees
            say(
                f"{key}: {len(trees)} trees, {time.time() - read:.1f} s to find them, "
                f"{time.time() - start:.0f} s and {scan.bytes / 1e6:.0f} MB read so far",
                flush=True,
            )
    most = too_tall(np.concatenate([t[:, 2] for t in found.values()] or [[]]))
    with open(f"{path}.part", "wb") as to:
        for key, trees in found.items():
            trees = trees[trees[:, 2] <= most]
            data = packed(trees)
            to.write(data)
            listed[key] = [at, len(data), len(trees)]
            at += len(data)
    os.replace(f"{path}.part", f"{path}.pack")
    about = {"source": "USGS 3DEP", "scan": name, "flown": flown, "updated": datetime.date.today().isoformat()}
    tiles.write_json(f"{path}.json.gz", {**about, "squares": listed})
    say(f"{code}: {sum(n for *_, n in listed.values())} trees in {len(listed)} squares, {at / 1e3:.1f} KB")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("code", choices=sorted(SCANS))
    parser.add_argument("squares", nargs="*")
    parser.add_argument("--us", default="us", help="folder with the county's pack")
    parser.add_argument("--out", help="folder to write to, if another")
    a = parser.parse_args()
    with records.job("trees", real=a.us == "us" and not a.out):
        main(a.code, set(a.squares), a.us, a.out)
