"""Building heights and roof shapes from USGS laser scans: uv run --group scans python -m pipeline.laser 06073 [i_j ...]

Planes measured the country with lasers, and the points on a roof say how high it is and how it slopes. This reads the public
Entwine copy of those scans, only the part a square needs, and writes us/<code>.roofs.json.gz:
{"source", "scan", "updated", "squares": {"i_j": [buildings, [wall height, ...], [roof, ...], fingerprint, see match.py]}}, in the order of the buildings in the square.
A height is in 10 cm steps and means the same as in the square: top of the walls above the middle of the slope. 0: not sure, keep the estimate.
A roof is 0 not known, 1 flat, else rise * 16 + 8 when hipped + the direction of the ridge in steps of 22.5 degrees from east.
Needs laspy, which only this job uses: it is in the dependency group "scans"."""

import argparse
import collections
import concurrent.futures
import datetime
import gzip
import io
import json
import math
import os
import urllib.request

import numpy as np

from . import records, tiles
from .buildings import FIXED
from .geo import TILE, Projection
from .match import print_of

BUCKET = "https://s3-us-west-2.amazonaws.com/usgs-lidar-public/"
# Which scan covers a county, and when it was flown. Buildings that are newer keep their estimate.
SCANS = {
    "06073": ("CA_SanDiegoQL2_2014", "2014"),
    "13089": ("GA_Statewide_B3_2018", "2019"),  # ordered in 2018, but its points say March and April 2019
    "32003": ("NV_ClarkCo_2_B22", "2022"),  # the valley of Las Vegas, July 2022. The older one is from 2016
}
US, LAST = "us", "roofs.json.gz"
AROUND = 8  # metres around a square that are read too, for buildings on its edge
GROUND = 2  # class of the points that are ground
LOW_NOISE, HIGH_NOISE = 7, 18  # and of those that are birds, clouds and mistakes
TOWER = 400  # decimetres: a height like this is never one of our guesses, so the map knows it
FLAT, STEEP = 9, 60  # degrees: below is flat, above is a wall or a tree
FEW = 25  # fewer points than this is too little to say anything
SHARE = 0.25  # of a flat roof that one level must hold to count as the height of the building


def fetch(url):
    for n in range(4):
        try:
            return urllib.request.urlopen(url, timeout=60).read()
        except OSError:
            if n == 3:
                raise


class Scan:
    """One scan in the bucket. Points come as metres from a town's origin."""

    def __init__(self, name):
        self.base = f"{BUCKET}{name}/"
        self.bounds = json.loads(fetch(self.base + "ept.json"))["bounds"]
        self.nodes, self.bytes = json.loads(fetch(self.base + "ept-hierarchy/0-0-0-0.json")), 0
        self.kept = collections.OrderedDict()  # files read last: squares side by side share many

    def wanted(self, box):
        """Names of the files that touch a box in web mercator."""
        out, todo = [], ["0-0-0-0"]
        while todo:
            key = todo.pop()
            d, i, j, k = map(int, key.split("-"))
            size = (self.bounds[3] - self.bounds[0]) / 2**d
            x, y = self.bounds[0] + i * size, self.bounds[1] + j * size
            if x > box[2] or x + size < box[0] or y > box[3] or y + size < box[1]:
                continue
            n = self.nodes.get(key)
            if n == -1:
                self.nodes.update(json.loads(fetch(f"{self.base}ept-hierarchy/{key}.json")))
                n = self.nodes.get(key)
            if not n:
                continue
            out.append(key)
            todo += [f"{d + 1}-{2 * i + (c & 1)}-{2 * j + (c >> 1 & 1)}-{2 * k + (c >> 2)}" for c in range(8)]
        return out

    def points(self, projection, x0, y0, x1, y1):
        """[x, y, z, is ground, is the last return of its pulse] of every point in a box of local metres."""
        import laspy

        a, b = projection.to_mercator(x0, y0), projection.to_mercator(x1, y1)
        box = (*a, *b)

        def read(key):
            las = self.kept.get(key)
            size = 0
            if las is None:
                data = fetch(f"{self.base}ept-data/{key}.laz")
                las, size = laspy.read(io.BytesIO(data)), len(data)
                self.kept[key] = las
            x, y = np.asarray(las.x), np.asarray(las.y)
            keep = (x >= box[0]) & (x <= box[2]) & (y >= box[1]) & (y <= box[3])
            keep &= np.asarray(las.classification) != LOW_NOISE
            return size, np.column_stack(
                [
                    (x[keep] - projection.x0) * projection.k,
                    (y[keep] - projection.y0) * projection.k,
                    np.asarray(las.z)[keep],
                    np.asarray(las.classification)[keep] == GROUND,
                    (np.asarray(las.return_number) >= np.asarray(las.number_of_returns))[keep],
                    np.asarray(las.classification)[keep] == HIGH_NOISE,
                ]
            ).astype("f4")

        with concurrent.futures.ThreadPoolExecutor(8) as pool:
            parts = list(pool.map(read, self.wanted(box)))
        self.bytes += sum(n for n, _ in parts)
        while len(self.kept) > 400:
            self.kept.popitem(last=False)
        return without_birds(np.concatenate([p for _, p in parts])) if parts else np.zeros((0, 5), "f4")


def without_birds(points, side=2.0, least=6):
    """Points without those marked as noise high up, except where many lie together at one height. Whoever sorted the scan of Las Vegas
    took everything above about 150 m for noise, and with it the roofs of the highest hotels. A bird is alone."""
    high = points[:, 5] > 0
    if high.any():
        cells = np.floor(points[high, :3].astype("f8") / side).astype(int)
        _, which, count = np.unique(cells, axis=0, return_inverse=True, return_counts=True)
        high[high] = count[which.ravel()] < least
    return points[~high, :5]


def inside(ring, x, y):
    """Which of many points lie in a ring."""
    ring, hit = np.asarray(ring, "f8"), np.zeros(len(x), bool)
    for (ax, ay), (bx, by) in zip(ring, np.roll(ring, -1, 0)):
        if ay != by:
            hit ^= ((ay > y) != (by > y)) & (x < (bx - ax) * (y - ay) / (by - ay) + ax)
    return hit


def to_edge(ring, x, y):
    """Distance of many points to the outline."""
    ring, best = np.asarray(ring, "f8"), np.full(len(x), 1e9)
    for (ax, ay), (bx, by) in zip(ring, np.roll(ring, -1, 0)):
        dx, dy = bx - ax, by - ay
        t = np.clip(((x - ax) * dx + (y - ay) * dy) / ((dx * dx + dy * dy) or 1), 0, 1)
        best = np.minimum(best, np.hypot(ax + dx * t - x, ay + dy * t - y))
    return best


def grid(x, y, z, size=1.0):
    """{(i, j): middle height} of square metres with a point in them, as a masked array and its corner."""
    i, j = np.floor(x / size).astype(int), np.floor(y / size).astype(int)
    i0, j0 = i.min() - 1, j.min() - 1
    out = np.full((i.max() - i0 + 2, j.max() - j0 + 2), np.nan)
    order = np.lexsort((z, j, i))
    i, j, z = i[order] - i0, j[order] - j0, z[order]
    starts = np.flatnonzero(np.r_[True, (np.diff(i) != 0) | (np.diff(j) != 0)])
    ends = np.r_[starts[1:], len(z)]
    out[i[starts], j[starts]] = z[(starts + ends - 1) // 2]
    return out, i0, j0


def slopes(g):
    """For each cell the plane through it and its neighbours: east slope, north slope, and how far they are off it. nan where too few."""
    pads = np.stack([np.roll(np.roll(g, -a, 0), -b, 1) for a in (-1, 0, 1) for b in (-1, 0, 1)])
    a, b = (np.array([v for v in (-1, 0, 1) for _ in range(3)]), np.array([-1, 0, 1] * 3))
    has = ~np.isnan(pads)
    n, z = has.sum(0), np.where(has, pads, 0)
    A, B = a[:, None, None] * has, b[:, None, None] * has
    sa, sb, sz = A.sum(0), B.sum(0), z.sum(0)
    with np.errstate(all="ignore"):
        caa, cbb, cab = (A * A).sum(0) - sa * sa / n, (B * B).sum(0) - sb * sb / n, (A * B).sum(0) - sa * sb / n
        caz, cbz = (A * z).sum(0) - sa * sz / n, (B * z).sum(0) - sb * sz / n
        det = caa * cbb - cab * cab
        u, v = (caz * cbb - cbz * cab) / det, (cbz * caa - caz * cab) / det
        mid = sz / n
        off = np.sqrt(
            (has * (pads - (mid + u * (a[:, None, None] - sa / n) + v * (b[:, None, None] - sb / n))) ** 2 * 1.0)
            .astype(float)
            .sum(0, where=has)
            / n
        )
    bad = (n < 5) | (np.abs(det) < 1e-6) | np.isnan(g)
    return tuple(np.where(bad, np.nan, q) for q in (u, v, off))


def measure(ring, points, ground):
    """{"wall": metres above the middle of the slope, "top", "roof": None, "flat", "gable" or "hip", "ridge": radians, "rise", "cells"} or why not."""
    ring = np.asarray(ring, "f8")
    x0, y0 = ring.min(0)
    x1, y1 = ring.max(0)
    p = points[(points[:, 0] > x0) & (points[:, 0] < x1) & (points[:, 1] > y0) & (points[:, 1] < y1)]
    if len(ground) < 3:
        return "no ground"
    corners = []
    for c in ring:  # the ground beside each corner
        d = np.hypot(ground[:, 0] - c[0], ground[:, 1] - c[1])
        near = np.argsort(d)[:5]
        if d[near[0]] < 15:
            corners.append(np.median(ground[near, 2]))
    if not corners:
        return "no ground"
    level = (min(corners) + max(corners)) / 2
    p = p[inside(ring, p[:, 0], p[:, 1])]
    p = p[to_edge(ring, p[:, 0], p[:, 1]) > 0.4]  # not the wall itself, nor the ground at its foot
    if len(p) < FEW:
        return "too few points"
    roof = p[
        (p[:, 4] > 0) & (p[:, 3] == 0) & (p[:, 2] > level + 1.8)
    ]  # trees let part of a pulse through, roofs do not
    if len(roof) < FEW:
        return (
            "nothing stood here" if (p[:, 3] > 0).mean() > 0.5 or np.median(p[:, 2]) < level + 1.8 else "too few points"
        )
    g, i0, j0 = grid(roof[:, 0], roof[:, 1], roof[:, 2])
    all_cells = np.count_nonzero(~np.isnan(grid(p[:, 0], p[:, 1], p[:, 2])[0]))
    u, v, off = slopes(g)
    tilt = np.degrees(np.arctan(np.hypot(u, v)))
    smooth = (off < 0.25) & (tilt < STEEP)
    cells, good = np.count_nonzero(~np.isnan(g)), np.count_nonzero(smooth)
    if cells < 0.5 * all_cells:
        return "nothing stood here"
    if good < 8 or good < 0.35 * np.count_nonzero(~np.isnan(off)):
        return "too rough"  # a tree over it, or a roof full of things
    z = g[smooth]
    flat = np.count_nonzero(tilt[smooth] < FLAT) / good
    out = {
        "cells": int(cells),
        "flat": float(flat),
        "level": float(level),
        "top": float(np.percentile(g[~np.isnan(g)], 97) - level),
    }
    if flat > 0.6:
        # A building is drawn with one height: the highest level that holds a fair share of the roof. Lift houses and tanks on it hold less,
        # and a low wing around a tower must not pull the tower down.
        low = np.sort(z[tilt[smooth] < FLAT])
        n = np.searchsorted(low, low + 1.5, side="right") - np.arange(len(low))  # cells within 1.5 m above each
        most = np.flatnonzero(n >= SHARE * len(low))
        first = most[-1] if len(most) else n.argmax()
        level_cells = low[first : first + n[first]]
        out.update(roof="flat", wall=float(np.median(level_cells) - level), rise=0.0, ridge=0.0)
        return out
    pitched = smooth & (tilt >= FLAT)
    pu, pv, pz = u[pitched], v[pitched], g[pitched]
    steep = np.hypot(pu, pv)
    i, j = np.nonzero(pitched)
    edge = to_edge(ring, i + i0 + 0.5, j + j0 + 0.5)
    # Downhill directions, folded so that opposite sides of a roof count as one: two opposite sides are a gable, four are a hip.
    way = np.arctan2(-pv, -pu)
    main = 0.5 * math.atan2(np.sin(2 * way).sum(), np.cos(2 * way).sum())
    fold = np.hypot(np.sin(2 * way).mean(), np.cos(2 * way).mean())
    along = np.abs(np.cos(way - main))
    ends = np.count_nonzero(along < 0.5) / len(way)
    # Where a side reaches the wall: follow it down from each cell.
    foot = pz - steep * edge
    sides = along > 0.8
    eave = np.percentile(pz[edge < 2], 20) if np.count_nonzero(edge < 2) > 5 else np.percentile(pz, 5)
    foot = np.median(foot[sides & (edge < 2)]) if np.count_nonzero(sides & (edge < 2)) > 5 else eave
    wall, ridge = min(eave, foot + 0.3), np.percentile(pz, 97)
    out.update(
        roof="gable" if fold > 0.72 and ends < 0.2 else "hip" if ends >= 0.12 and fold < 0.9 else None,
        wall=float(wall - level),
        rise=float(ridge - wall),
        ridge=float((main + math.pi / 2) % math.pi),
        fold=float(fold),
        ends=float(ends),
    )
    return out


class Near:
    """Points in cells of 16 m, so that a building looks at those around it only."""

    SIDE = 16

    def __init__(self, points):
        i, j = (np.floor(points[:, a] / self.SIDE).astype(int) for a in (0, 1))
        order = np.lexsort((j, i))
        self.points, i, j = points[order], i[order], j[order]
        starts = np.flatnonzero(np.r_[True, (np.diff(i) != 0) | (np.diff(j) != 0)]) if len(i) else []
        self.cells = {(i[a], j[a]): (a, b) for a, b in zip(starts, [*starts[1:], len(i)])}

    def box(self, x0, y0, x1, y1):
        s = self.SIDE
        found = [
            self.points[slice(*self.cells[i, j])]
            for i in range(int(x0 // s), int(x1 // s) + 1)
            for j in range(int(y0 // s), int(y1 // s) + 1)
            if (i, j) in self.cells
        ]
        return np.concatenate(found) if found else np.zeros((0, 5))


class Standing:
    """Where something taller than a person stands, in square metres. Outlines are laid on this, because maps drawn from photos are often a metre or two off."""

    def __init__(self, points):
        ground, last = points[points[:, 3] > 0], points[points[:, 4] > 0]
        self.i0 = self.j0 = -32
        n = TILE + 64
        self.high = np.full((n, n), 0.5)  # half: no points there
        if not len(ground) or not len(last):
            return
        rough, a, b = grid(ground[:, 0], ground[:, 1], ground[:, 2], 8)
        while np.isnan(rough).any():  # spread the ground under the buildings
            near = np.stack([np.roll(rough, d, axis) for d in (1, -1) for axis in (0, 1)])
            has = ~np.isnan(near)
            fill = np.where(has, near, 0).sum(0) / np.maximum(has.sum(0), 1)
            rough = np.where(np.isnan(rough) & has.any(0), fill, rough)
        z, i0, j0 = grid(last[:, 0], last[:, 1], last[:, 2])
        i, j = np.nonzero(~np.isnan(z))
        x, y = i + i0, j + j0
        level = rough[np.clip(x // 8 - a, 0, rough.shape[0] - 1), np.clip(y // 8 - b, 0, rough.shape[1] - 1)]
        ok = (x >= self.i0) & (x < self.i0 + n) & (y >= self.j0) & (y < self.j0 + n)
        self.high[x[ok] - self.i0, y[ok] - self.j0] = (z[i, j] - level > 1.8)[ok]

    def at(self, xy):
        n = len(self.high) - 1
        return self.high[
            np.clip(np.floor(xy[:, 0]).astype(int) - self.i0, 0, n),
            np.clip(np.floor(xy[:, 1]).astype(int) - self.j0, 0, n),
        ]

    def shift(self, rings, about=(0, 0), far=4.0):
        """(east, north) that lays these outlines best on what stands there: tall inside, low just outside."""
        inner, outer = [], []
        for ring in rings:
            r = np.asarray(ring, "f8")
            x, y = (
                q.ravel()
                for q in np.meshgrid(
                    np.arange(r[:, 0].min() - 2, r[:, 0].max() + 2), np.arange(r[:, 1].min() - 2, r[:, 1].max() + 2)
                )
            )
            hit, edge = inside(r, x, y), to_edge(r, x, y)
            inner.append(np.column_stack([x, y])[hit & (edge < 3)])
            outer.append(np.column_stack([x, y])[~hit & (edge < 2)])
        inner, outer = np.concatenate(inner), np.concatenate(outer)
        if len(inner) < 10 or len(outer) < 10:
            return about, 0.0
        steps = np.arange(-far, far + 0.1, 0.5)
        # A small cost for moving, so that nothing moves without a reason.
        score = {
            (about[0] + dx, about[1] + dy): self.at(inner + (about[0] + dx, about[1] + dy)).mean()
            - self.at(outer + (about[0] + dx, about[1] + dy)).mean()
            - 0.01 * math.hypot(dx, dy)
            for dx in steps
            for dy in steps
        }
        best = max(score, key=score.get)
        return best, score[best] - score[about[0], about[1]]


def outline(line):
    """A line of the tile format as points in metres."""
    x, y = line[0], line[1]
    out = [(x / 10, y / 10)]
    for k in range(2, len(line), 2):
        x, y = x + line[k], y + line[k + 1]
        out.append((x / 10, y / 10))
    return out


def packed(m, kind):
    """(wall, roof) of a measured building as the file has them. 0 where it is not sure enough to replace the estimate."""
    if isinstance(m, str) or not 2 <= m["wall"] < 600:
        return 0, 0
    wall = round(m["wall"] * 10)
    if m["roof"] == "flat":
        return wall, 1
    rise = round(m["rise"] * 10)
    if kind != 1 and m["rise"] > 0:  # these are drawn flat: half way up the slope looks closest
        return round(wall + rise / 2), 0
    if m["roof"] is None or not 4 <= rise <= 60:
        return wall, 0
    return wall, rise * 16 + 8 * (m["roof"] == "hip") + round(m["ridge"] / (math.pi / 8)) % 8


def square(buildings, points, newer=None):
    """[how many buildings, walls, roofs] of one square, and why the others were left alone. points from the square's corner."""
    near, ground = Near(points), Near(points[points[:, 3] > 0])
    walls, roofs, why = [], [], {}
    rings = [None if b[1] == 2 else outline(b[3]) for b in buildings]
    stands = Standing(points)
    all_, _ = stands.shift([r for r in rings if r]) if any(rings) else ((0, 0), 0)
    for n, b in enumerate(buildings):
        if b[1] == 2 or b[1] == 4 and b[4] in FIXED or newer and newer[n]:
            m = (
                "row of townhouses"
                if b[1] == 2
                else "open on all sides"
                if b[1] == 4 and b[4] in FIXED
                else "newer than the scan"
            )
        else:
            own, gain = stands.shift([rings[n]], all_, 1.5)
            dx, dy = own if gain > 0.05 else all_
            ring = [(x + dx, y + dy) for x, y in rings[n]]
            x, y = [q[0] for q in ring], [q[1] for q in ring]
            box = min(x), min(y), max(x), max(y)
            m = measure(ring, near.box(*box), ground.box(box[0] - 16, box[1] - 16, box[2] + 16, box[3] + 16))
        wall, roof = packed(m, b[1])
        if b[0] >= TOWER and wall < 0.6 * b[0]:
            m, wall, roof = "lower than the map says", 0, 0  # the scan saw the halls below a tower
        name = m if isinstance(m, str) else "kept" if wall else "not believable"
        why[name] = why.get(name, 0) + 1
        walls.append(wall)
        roofs.append(roof)
    why["outlines moved"] = all_
    return [len(buildings), walls, roofs, print_of(buildings)], why


def main(code, wanted=(), us=US, say=print):
    name, flown = SCANS[code]
    with gzip.open(f"{us}/{code}.json.gz") as f:
        index = json.load(f)
    projection, scan, total = Projection(*index["origin"]), Scan(name), collections.Counter()
    out, squares = {}, [k for k in index["squares"] if not wanted or k in wanted]
    squares.sort(key=lambda k: [int(n) for n in k.split("_")])  # side by side, so files are shared
    with open(f"{us}/{code}.pack", "rb") as pack:
        for key in squares:
            at, size, *_ = index["squares"][key]
            pack.seek(at)
            buildings = json.loads(gzip.decompress(pack.read(size)))["b"]
            if not buildings:
                continue
            i, j = map(int, key.split("_"))
            x, y = i * TILE, j * TILE
            points = scan.points(projection, x - AROUND, y - AROUND, x + TILE + AROUND, y + TILE + AROUND).astype("f8")
            points[:, 0] -= x
            points[:, 1] -= y
            found, why = square(buildings, points)
            moved = why.pop("outlines moved")
            total.update(why)
            if any(found[1]):
                out[key] = found
            say(
                f"{key}: {len(buildings)} buildings, {why.get('kept', 0)} measured, outlines moved {moved[0]:g}, {moved[1]:g} m, {scan.bytes / 1e6:.0f} MB read so far",
                flush=True,
            )
    size = tiles.write_json(
        f"{us}/{code}.{LAST}",
        {
            "source": "USGS 3DEP",
            "scan": name,
            "flown": flown,
            "updated": datetime.date.today().isoformat(),
            "squares": out,
        },
    )
    say(f"{code}: {dict(total)}, {size / 1e3:.1f} KB, {scan.bytes / 1e6:.0f} MB read")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("code", choices=sorted(SCANS))
    parser.add_argument("squares", nargs="*")
    parser.add_argument("--us", default=US, help="folder with the county's pack")
    a = parser.parse_args()
    with records.job("roofs", real=a.us == US):
        main(a.code, set(a.squares), a.us)
