"""Ground heights from a finished ground model of USGS, read in parts: a file is hundreds of MB, and a county needs a few blocks of it.

The model has a height about every 10 m (1/3 arc second) for all 50 states, in metres above sea level (NAVD88; Alaska and Hawaii have
their own zero). Files are one degree wide, in blocks of 512 x 512 heights, about 4 x 5 km. The sea is 0 and lakes are flat."""

import collections
import io
import math
import os
import struct
import time
import urllib.error
import urllib.request
import zlib
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image

from .sources import CERTIFICATES

MODEL = "https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/13/TIFF/current/{0}/USGS_13_{0}.tif"
AGENT = {"User-Agent": "cityhop-map-builder/1.0"}
KINDS = {3: "H", 4: "I", 12: "d"}  # of numbers in a TIFF
HEAD = 1 << 16  # bytes: the lists of blocks are at the start of a file
AT_ONCE = 8  # requests side by side
OPEN = 150  # blocks of a file in memory, 1 MB each: enough for a column of squares from south to north
NOTHING = -(10**6)  # centimetres: no height known there


def fetch(url, first, size):
    """Some bytes of a file, or None when there is no such file. Only a clear 404 counts as that."""
    headers = {**AGENT, "Range": f"bytes={first}-{first + size - 1}"}
    for n in range(5):
        time.sleep(3 * n)
        try:
            request = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(request, timeout=60, context=CERTIFICATES) as answer:
                if answer.status != 206:  # it would send all of it
                    raise ValueError(f"{url} can not be read in parts")
                return answer.read()
        except urllib.error.HTTPError as error:
            if error.code == 404:
                return None
            if n == 4:
                raise
        except OSError:
            if n == 4:
                raise


def pack(heights):
    """Heights in whole centimetres, a third of the size they come in: what each is off its neighbours, packed byte by byte."""
    a = np.where(np.isnan(heights), NOTHING, np.round(np.nan_to_num(heights) * 100)).astype("<i4")
    a[:, 1:] -= a[:, :-1].copy()
    a[1:] -= a[:-1].copy()
    return zlib.compress(a.view("u1").reshape(-1, 4).T.tobytes(), 6)


def unpack(data, side):
    a = np.frombuffer(zlib.decompress(data), "u1").reshape(4, -1).T.copy().view("<i4").reshape(-1, side)
    a = a.cumsum(0, dtype="i4").cumsum(1, dtype="i4")
    return np.where(a == NOTHING, np.nan, a / 100).astype("f4")


class Sheet:
    """One GeoTIFF, a block at a time. What was read is kept on disk."""

    def __init__(self, url, keep):
        self.url, self.keep, self.blocks = url, keep, collections.OrderedDict()
        head = self.kept("head", lambda: fetch(url, 0, HEAD) or b"")
        self.there = bool(head)
        if not head:
            return
        if head[:4] != b"II*\0":
            raise ValueError(f"{url} is another kind of TIFF")
        at, tags = struct.unpack_from("<I", head, 4)[0], {}
        start = 0
        if at > len(head) // 2:  # a few files, such as those of Hawaii, have their list of blocks at the end
            head, start = self.kept("list", lambda: fetch(url, at, HEAD)), at
        at -= start
        for n in range(struct.unpack_from("<H", head, at)[0]):
            tag, kind, many = struct.unpack_from("<HHI", head, at + 2 + 12 * n)
            if kind in KINDS:
                form, place = f"<{many}{KINDS[kind]}", at + 10 + 12 * n
                if struct.calcsize(form) > 4:
                    place = struct.unpack_from("<I", head, place)[0] - start
                tags[tag] = struct.unpack_from(form, head, place)
        self.tags = tags
        self.width, self.height, self.block = (tags[n][0] for n in (256, 257, 322))
        self.pixel, (self.left, self.top) = tags[33550][0], tags[33922][3:5]

    def kept(self, name, make):
        path = f"{self.keep}/{name}"
        if os.path.exists(path):
            with open(path, "rb") as f:
                return f.read()
        data = make()
        os.makedirs(self.keep, exist_ok=True)
        mine = f"{path}.{os.getpid()}"
        with open(mine, "wb") as f:  # counties are built side by side: never show a half-written file
            f.write(data)
        os.replace(mine, path)
        return data

    def read(self, i, j):
        """Heights of a block as USGS packed them. Pillow opens it as a small picture of its own, so no library for maps is needed."""
        k, t = j * math.ceil(self.width / self.block) + i, self.tags
        data = fetch(self.url, t[324][k], t[325][k])
        if data is None or len(data) != t[325][k]:
            raise OSError(f"{self.url} changed while we read it")
        head = [(n, 3, t.get(n, (1,))[0]) for n in (258, 259, 262, 277, 317, 322, 323, 339)]  # 317 may be missing
        head += [(256, 3, self.block), (257, 3, self.block), (325, 4, len(data)), (324, 4, 8 + 2 + 12 * 12 + 4)]
        entries = b"".join(struct.pack("<HHII", n, kind, 1, v) for n, kind, v in sorted(head))
        picture = b"II*\0" + struct.pack("<IH", 8, len(head)) + entries + bytes(4) + data
        a = np.array(Image.open(io.BytesIO(picture)), "f4")
        a[a < -500] = np.nan
        return pack(a)

    def packed(self, i, j):
        return self.kept(f"{i}_{j}", lambda: self.read(i, j))

    def part(self, i, j):
        """Heights of block i to the right and j down, nan where nothing is known."""
        if (i, j) not in self.blocks:
            self.blocks[i, j] = unpack(self.packed(i, j), self.block)
            if len(self.blocks) > OPEN:
                self.blocks.popitem(last=False)
        self.blocks.move_to_end((i, j))
        return self.blocks[i, j]

    def around(self, x, y):
        """For each point the pixel up and left of it, and how far it is on the way to the next one."""
        x, y = (x - self.left) / self.pixel - 0.5, (self.top - y) / self.pixel - 0.5
        ix, iy = np.floor(x).astype(int), np.floor(y).astype(int)
        return ix, iy, x - ix, y - iy

    def needs(self, x, y):
        """The blocks that hold the four pixels around each point."""
        ix, iy, _, _ = self.around(x, y)
        found = set()
        for a in (0, 1):
            for b in (0, 1):
                i = np.clip(ix + a, 0, self.width - 1) // self.block
                j = np.clip(iy + b, 0, self.height - 1) // self.block
                found |= set(zip(i.ravel().tolist(), j.ravel().tolist()))
        return found

    def heights(self, x, y):
        """Heights between the four nearest pixels. nan where one of them is not known."""
        ix, iy, fx, fy = self.around(x, y)
        out = np.zeros(x.shape)
        for a, b, share in (
            (0, 0, (1 - fx) * (1 - fy)),
            (1, 0, fx * (1 - fy)),
            (0, 1, (1 - fx) * fy),
            (1, 1, fx * fy),
        ):
            px, py = np.clip(ix + a, 0, self.width - 1), np.clip(iy + b, 0, self.height - 1)
            z, i, j = np.empty(x.shape), px // self.block, py // self.block
            for bi, bj in set(zip(i.ravel().tolist(), j.ravel().tolist())):
                here = (i == bi) & (j == bj)
                z[here] = self.part(bi, bj)[py[here] % self.block, px[here] % self.block]
            out += z * share
        return out


def name(north, west):
    """A file is called by its north-west corner."""
    return f"n{north:02d}{'w' if west >= 0 else 'e'}{abs(west):03d}"


class Model:
    """The 10 m model at any point, by latitude and longitude."""

    def __init__(self, raw):
        self.raw, self.sheets = raw, {}

    def sheet(self, north, west):
        if (north, west) not in self.sheets:
            file = name(north, west)
            self.sheets[north, west] = Sheet(MODEL.format(file), f"{self.raw}/{file}")
        return self.sheets[north, west]

    def split(self, lat, lon):
        """(sheet, which of the points lie in it) for every file these points need."""
        north, west = np.ceil(lat).astype(int), np.ceil(-lon).astype(int)
        for n, w in sorted(set(zip(north.ravel().tolist(), west.ravel().tolist()))):
            sheet = self.sheet(n, w)
            if sheet.there:
                yield sheet, (north == n) & (west == w)

    def fetch_for(self, lat, lon):
        """Everything heights() needs for these points, a few requests at a time."""
        need = [(sheet, b) for sheet, here in self.split(lat, lon) for b in sheet.needs(lon[here], lat[here])]
        with ThreadPoolExecutor(AT_ONCE) as pool:
            list(pool.map(lambda n: n[0].packed(*n[1]), need))

    def heights(self, lat, lon):
        """nan where the model says nothing."""
        out = np.full(lat.shape, np.nan)
        for sheet, here in self.split(lat, lon):
            out[here] = sheet.heights(lon[here], lat[here])
        return out
