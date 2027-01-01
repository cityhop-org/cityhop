"""Finer ground from the finished 1 m ground models of USGS: uv run python -m pipeline.ground 06073 -- -78_-9 [i_j ...]

A test for issue 173. The game does not read its files yet, and nothing uploads them. What it showed is in docs/ground.md.

Planes measured the country with lasers, and USGS makes ground models from the points, with buildings, trees and bridges taken out.
This reads the parts of those models that a square needs, by byte range. Beside the 16 m heights in the square it writes steps of 8, 4, 2
and 1 m, each as the difference to the coarser one, into raw/us/ground/made/<code>.ground.pack and .ground.json.gz. docs/tile-format.md says how.

--check also says how far each step is off the model."""

import argparse
import datetime
import gzip
import io
import json
import math
import os
import struct
import time
import urllib.error
import urllib.request
import zlib

import numpy as np
from PIL import Image

from . import tiles
from .geo import TILE, Projection

BUCKET = "https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/1m/Projects/"
AGENT = {"User-Agent": "cityhop-map-builder/1.0"}
# The newest model of a county: its name, its UTM zone, and the year it was flown.
MODELS = {
    "06073": ("CA_SanDiegoCo_D24", 11, "2024"),
    "06075": ("CA_SanFrancisco_B23", 10, "2023"),
    "13089": ("GA_Statewide_2018_B18_DRRA", 16, "2019"),
}
US, RAW, OUT = "us", "raw/us/ground", "raw/us/ground/made"
STEPS = (8, 4, 2, 1)  # metres between two heights. Each halves the one before, and the first halves the square's own 16
SIDE = 65  # points along a patch, whatever its step, both edges included
UNIT = 2  # centimetres. In whole decimetres a 1 m step could only slope by 0, 6, 11 ... degrees
DM = 10 // UNIT
SHEET = 10000  # metres: side of one file of a model
KINDS = {3: "H", 4: "I", 12: "d"}  # of numbers in a TIFF
PAUSE = 0.1  # seconds between two requests


def fetch(url, first, size):
    """Some bytes of a file, or None when there is no such file."""
    headers = {**AGENT, "Range": f"bytes={first}-{first + size - 1}"}
    for n in range(4):
        time.sleep(PAUSE if n == 0 else 3 * n)
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=60) as answer:
                if answer.status != 206:  # the whole file, hundreds of MB
                    raise ValueError(f"{url} can not be read in parts")
                return answer.read()
        except urllib.error.HTTPError as e:
            if e.code in (403, 404):
                return None
            if n == 3:
                raise
        except OSError:
            if n == 3:
                raise


def utm(lat, lon, zone):
    """Degrees to metres east and north in a UTM zone, good to a millimetre. For numbers and for arrays."""
    a, f = 6378137.0, 1 / 298.257222101
    n = f / (2 - f)
    e = 2 * math.sqrt(n) / (1 + n)
    s, away = np.sin(np.radians(lat)), np.radians(np.asarray(lon) - (zone * 6 - 183))
    t = np.sinh(np.arctanh(s) - e * np.arctanh(e * s))
    xi, eta = np.arctan2(t, np.cos(away)), np.arcsinh(np.sin(away) / np.hypot(t, np.cos(away)))
    series = (
        n / 2 - 2 * n**2 / 3 + 5 * n**3 / 16,
        13 * n**2 / 48 - 3 * n**3 / 5,
        61 * n**3 / 240,
    )
    x, y = eta, xi
    for k, c in enumerate(series, 1):
        x = x + c * np.cos(2 * k * xi) * np.sinh(2 * k * eta)
        y = y + c * np.sin(2 * k * xi) * np.cosh(2 * k * eta)
    size = 0.9996 * a / (1 + n) * (1 + n**2 / 4 + n**4 / 64)
    return 500000 + size * x, size * y


class Sheet:
    """One GeoTIFF of a model, read a block at a time. Blocks are kept on disk."""

    def __init__(self, url, keep):
        self.url, self.keep, self.blocks = url, keep, {}
        os.makedirs(keep, exist_ok=True)
        head = self.kept("head", 0, 1 << 16)
        self.there = bool(head)
        if not head:
            return
        if head[:4] != b"II*\0":
            raise ValueError(f"{url} is another kind of TIFF")
        tags, at = {}, struct.unpack_from("<I", head, 4)[0]
        start = 0
        if at > len(head) // 2:  # some older files have their list of blocks at the end
            head, start = self.kept("list", at, 1 << 16), at
        at -= start
        for n in range(struct.unpack_from("<H", head, at)[0]):
            tag, kind, count = struct.unpack_from("<HHI", head, at + 2 + 12 * n)
            if kind in KINDS:
                form = f"<{count}{KINDS[kind]}"
                place = at + 10 + 12 * n
                if struct.calcsize(form) > 4:
                    place = struct.unpack_from("<I", head, place)[0] - start
                tags[tag] = struct.unpack_from(form, head, place)
        self.tags = tags
        self.width, self.height, self.block = tags[256][0], tags[257][0], tags[322][0]
        self.pixel, self.left, self.top = tags[33550][0], tags[33922][3], tags[33922][4]

    def kept(self, name, first, size):
        path = f"{self.keep}/{name}"
        if os.path.exists(path):
            with open(path, "rb") as f:
                return f.read()
        data = fetch(self.url, first, size) or b""
        with open(f"{path}.part", "wb") as f:  # never leave half a file behind
            f.write(data)
        os.replace(f"{path}.part", path)
        return data

    def part(self, i, j):
        """Heights of block i to the right and j down."""
        if (i, j) not in self.blocks:
            k, t = j * math.ceil(self.width / self.block) + i, self.tags
            data = self.kept(f"{i}_{j}", t[324][k], t[325][k])
            # Pillow unpacks it, so that no library for maps is needed: the block as a small picture of its own.
            head = [(n, 3, t[n][0]) for n in (258, 259, 262, 277, 317, 322, 323, 339)]
            head += [(256, 3, self.block), (257, 3, self.block), (325, 4, len(data)), (324, 4, 8 + 2 + 12 * 12 + 4)]
            entries = b"".join(struct.pack("<HHII", n, kind, 1, v) for n, kind, v in sorted(head))
            picture = b"II*\0" + struct.pack("<IH", 8, len(head)) + entries + bytes(4) + data
            a = np.array(Image.open(io.BytesIO(picture)), "f4")
            a[a < -500] = np.nan  # nothing known there
            self.blocks[i, j] = a
        return self.blocks[i, j]

    def heights(self, east, north):
        """Heights at these points, between the four nearest pixels. nan where there is none."""
        x, y = (east - self.left) / self.pixel - 0.5, (self.top - north) / self.pixel - 0.5
        ix, iy = np.floor(x).astype(int), np.floor(y).astype(int)
        out, fx, fy = np.zeros(x.shape), x - ix, y - iy
        for a, b, share in (
            (0, 0, (1 - fx) * (1 - fy)),
            (1, 0, fx * (1 - fy)),
            (0, 1, (1 - fx) * fy),
            (1, 1, fx * fy),
        ):
            px, py = np.clip(ix + a, 0, self.width - 1), np.clip(iy + b, 0, self.height - 1)
            z, bi, bj = np.empty(x.shape), px // self.block, py // self.block
            for i, j in np.unique(np.stack([bi.ravel(), bj.ravel()], 1), axis=0):
                here = (bi == i) & (bj == j)
                z[here] = self.part(i, j)[py[here] % self.block, px[here] % self.block]
            out += z * share
        return out


class Model:
    """A ground model: files of 10 x 10 km that overlap by a few metres."""

    def __init__(self, name, zone, raw=RAW):
        self.name, self.zone, self.raw, self.sheets = name, zone, raw, {}

    def sheet(self, x, y):
        if (x, y) not in self.sheets:
            name = f"USGS_1M_{self.zone}_x{x}y{y}_{self.name}"
            self.sheets[x, y] = Sheet(f"{BUCKET}{self.name}/TIFF/{name}.tif", f"{self.raw}/{name}")
        return self.sheets[x, y]

    def heights(self, lat, lon):
        east, north = utm(lat, lon, self.zone)
        x, y = (east // SHEET).astype(int), (north // SHEET).astype(int) + 1  # a file is called by its upper edge
        out = np.full(east.shape, np.nan)
        for a, b in np.unique(np.stack([x.ravel(), y.ravel()], 1), axis=0):
            here, sheet = (x == a) & (y == b), self.sheet(a, b)
            if sheet.there:
                out[here] = sheet.heights(east[here], north[here])
        return out


def sample(model, projection, i, j):
    """The model at every metre of a square, as 513 x 513 heights: rows to the north, from the south-west corner."""
    x, y = i * TILE + np.arange(TILE + 1), j * TILE + np.arange(TILE + 1)
    lon = np.array([projection.to_latlon(v, 0)[1] for v in x])
    lat = np.array([projection.to_latlon(0, v)[0] for v in y])
    return model.heights(*np.meshgrid(lat, lon, indexing="ij"))


def today(square):
    """The square's own 33 x 33 heights, in our units."""
    return (np.cumsum(square["h"]).reshape(33, 33) + square["base"]) * DM


def double(a):
    """Twice as many points: the middle of two, or of four. Whole numbers, rounded down, so that every reader gets the same."""
    out = np.empty((2 * len(a) - 1,) * 2, a.dtype)
    out[::2, ::2] = a
    out[::2, 1::2] = (a[:, :-1] + a[:, 1:]) >> 1
    out[1::2, ::2] = (a[:-1] + a[1:]) >> 1
    out[1::2, 1::2] = (a[:-1, :-1] + a[:-1, 1:] + a[1:, :-1] + a[1:, 1:]) >> 2
    return out


def new(step):
    """Which points of a patch the coarser step does not have. The first step has to correct all: today's heights are from elsewhere."""
    fresh = np.ones((SIDE, SIDE), bool)
    fresh[::2, ::2] = step == STEPS[0]
    return fresh


def zipped(patch, step):
    """The new points of a patch of differences: all low bytes, then all high bytes, packed without a header. Nothing when all are 0."""
    values = patch[new(step)].astype("<i2")
    if not values.any():
        return b""
    pack = zlib.compressobj(9, zlib.DEFLATED, -15)
    return pack.compress(values.view("u1").reshape(-1, 2).T.tobytes()) + pack.flush()


def unzipped(data, step):
    patch = np.zeros((SIDE, SIDE), int)
    if data:
        low, high = np.frombuffer(zlib.decompress(data, -15), "u1").reshape(2, -1)
        patch[new(step)] = (low | high.astype(int) << 8).astype("<u2").view("<i2")
    return patch


def patches(step):
    """(column, row) of the patches of a step, from the south-west, west to east, then north."""
    many = TILE // (step * (SIDE - 1))
    return [(c, r) for r in range(many) for c in range(many)]


def corner(c, r):
    """Where a patch lies in the heights of its step. Neighbours share the points on their edge."""
    return slice(r * (SIDE - 1), (r + 1) * (SIDE - 1) + 1), slice(c * (SIDE - 1), (c + 1) * (SIDE - 1) + 1)


def encode(base, fine):
    """{step: [patch, ...]} from today's heights and the model at every metre. Where the model has a hole, the coarser step stays."""
    out, ground = {}, np.asarray(base, int)
    known = ~np.isnan(fine)
    units = np.where(known, np.round(np.where(known, fine, 0) * 100 / UNIT), 0).astype(int)
    for step in STEPS:
        guess = double(ground)
        ground = np.where(known[::step, ::step], units[::step, ::step], guess)
        out[step] = [zipped((ground - guess)[corner(*p)], step) for p in patches(step)]
    return out


def decode(base, packed, finest):
    """Heights in our units down to this step, as the game would put them together."""
    ground = np.asarray(base, int)
    for step in STEPS:
        ground = double(ground)
        for p, data in zip(patches(step), packed[step]):
            part = unzipped(data, step)
            c, r = p
            # An edge belongs to both patches and both say the same, so it is added once.
            part[0, :] *= r == 0
            part[:, 0] *= c == 0
            ground[corner(*p)] += part
        if step == finest:
            return ground


def drawn(ground, step):
    """Heights at every metre on the triangles of a step, split as in hgt of web/src/tile-shape.ts."""
    at = np.arange(TILE + 1) / step
    i = np.minimum(at.astype(int), TILE // step - 1)
    f = at - i
    x, y = f[None, :], f[:, None]
    a, b, c, d = (ground[np.ix_(i + r, i + k)].astype(float) for r, k in ((0, 0), (0, 1), (1, 0), (1, 1)))
    return np.where(x + y <= 1, a + (b - a) * x + (c - a) * y, d + (c - d) * (1 - x) + (b - d) * (1 - y))


def off(ground, step, fine):
    """How far the drawn ground is off the model at each metre it knows, in metres."""
    gap = np.abs(drawn(ground, step) * UNIT / 100 - fine)
    return gap[~np.isnan(gap)]


def main(code, wanted, us=US, raw=RAW, out=OUT, check=False, say=print):
    name, zone, flown = MODELS[code]
    with gzip.open(f"{us}/{code}.json.gz") as f:
        index = json.load(f)
    projection, model = Projection(*index["origin"]), Model(name, zone, raw)
    os.makedirs(out, exist_ok=True)
    squares, gaps, at = {}, {}, 0
    with open(f"{us}/{code}.pack", "rb") as source, open(f"{out}/{code}.ground.pack", "wb") as pack:
        for key in wanted:
            first, size, *_ = index["squares"][key]
            source.seek(first)
            base = today(json.loads(gzip.decompress(source.read(size))))
            fine = sample(model, projection, *map(int, key.split("_")))
            if np.isnan(fine).all():
                say(f"{key}: not in the model")
                continue
            packed = encode(base, fine)
            sizes = [len(p) for step in STEPS for p in packed[step]]
            body = struct.pack(f"<{len(sizes)}H", *sizes) + b"".join(p for step in STEPS for p in packed[step])
            pack.write(body)
            front = 2 * len(sizes) + sum(len(p) for step in (8, 4) for p in packed[step])
            squares[key] = [at, len(body), front, round(100 * float(np.isnan(fine).mean()))]
            at += len(body)
            say(f"{key}: " + ", ".join(f"{s} m {sum(map(len, packed[s])) / 1e3:.1f} KB" for s in STEPS), flush=True)
            if check:
                gaps.setdefault(16, []).append(off(base, 16, fine))
                for step in STEPS:
                    gaps.setdefault(step, []).append(off(decode(base, packed, step), step, fine))
    for step, parts in gaps.items():
        middle, worst = np.percentile(np.concatenate(parts), (50, 95))
        say(f"{'today' if step == 16 else f'{step} m'}: middle {middle:.2f} m off, worst 5% more than {worst:.2f} m")
    tiles.write_json(
        f"{out}/{code}.ground.json.gz",
        {
            "source": "USGS 3DEP 1 m",
            "model": name,
            "flown": flown,
            "updated": datetime.date.today().isoformat(),
            "unit": UNIT,
            "steps": STEPS,
            "squares": squares,
        },
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("code", choices=sorted(MODELS))
    parser.add_argument("squares", nargs="+")
    parser.add_argument("--us", default=US, help="folder with the county's pack")
    parser.add_argument("--raw", default=RAW, help="where downloads are kept")
    parser.add_argument("--out", default=OUT)
    parser.add_argument("--check", action="store_true", help="say how far each step is off the model")
    a = parser.parse_args()
    main(a.code, a.squares, a.us, a.raw, a.out, a.check)
