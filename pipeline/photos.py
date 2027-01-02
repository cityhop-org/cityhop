"""Aerial photos for finished counties: python -m pipeline.photos 13121 [...]   or   python -m pipeline.photos top 50
or only some squares of one county: python -m pipeline.photos 32003 -- -36_40 -36_41 [...]

Gets USGS photos (about 2 m per pixel) for the squares where people live and writes us/<code>.photo.pack and its list,
us/<code>.photo.json.gz. The map packs are read, never changed. The public server is shared with everyone, so this asks for a
few pictures a second at most and takes hours for a large county. Stop and start it freely: pictures already here are kept."""

import gzip
import io
import json
import os
import shutil
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image

from . import records, sources, tiles
from .buildings import TOWNHOUSES
from .geo import TILE, Projection
from .match import print_of

RAW, OUT = "raw/us/aerials", "us"
LIVED_IN = 25  # buildings in a square. Four in five buildings are in such squares, though few squares are like that
A_SECOND = 3  # requests


class Slowly:
    """Lets one caller through at a time, no more often than so many times a second."""

    def __init__(self, a_second):
        self.gap, self.next, self.lock = 1 / a_second, 0, threading.Lock()

    def wait(self):
        with self.lock:
            now = time.monotonic()
            at = max(now, self.next)
            self.next = at + self.gap
        time.sleep(at - now)


def squares(code, least=LIVED_IN, *, only=()):
    """{(i, j): its buildings} for the squares with enough of them, or for those in only, as i_j."""
    with gzip.open(f"{OUT}/{code}.json.gz") as f:
        index = json.load(f)
    found = {}
    with open(f"{OUT}/{code}.pack", "rb") as pack:
        for key, (at, size, _) in index["squares"].items():
            pack.seek(at)
            buildings = json.loads(gzip.decompress(pack.read(size)))["b"]
            if key in only if only else len(buildings) >= least:
                found[tuple(map(int, key.split("_")))] = buildings
    return index, found


def middle(building):
    """Middle of a building in metres from the square's south-west corner."""
    kind, shape = building[1], building[3]
    if kind == TOWNHOUSES:
        return shape[0] / 10, shape[1] / 10
    x, y = np.cumsum(np.array(shape).reshape(-1, 2), axis=0).T / 10
    return (x.min() + x.max()) / 2, (y.min() + y.max()) / 2


def roofs(photo, buildings):
    """Three bytes a building: the typical colour around its middle. photo has one pixel per metre, north up."""
    out = bytearray()
    for b in buildings:
        x, y = middle(b)
        px, py = (int(min(TILE - 1, max(0, v))) for v in (x, TILE - y))
        patch = photo[max(0, py - 3) : py + 4, max(0, px - 3) : px + 4].reshape(-1, 3)
        out += bytes(int(v) for v in np.median(patch, axis=0))
    return bytes(out)


def build(code, slowly, only=()):
    start = time.time()
    index, found = squares(code, only=only)
    raw = f"{RAW}/{code}"
    os.makedirs(raw, exist_ok=True)
    aerials = sources.Aerials(raw, Projection(*index["origin"]))
    need = sorted({t for key in found for t in aerials.map_tiles_for(*key)})
    missing = [t for t in need if not os.path.exists(f"{raw}/u_{t[0]}_{t[1]}.jpg")]
    print(
        f"{code} {index['name']}: {len(found)} of {len(index['squares'])} squares, {len(missing)} pictures to get",
        flush=True,
    )
    failed = set()

    def get(tile):
        slowly.wait()
        try:
            aerials.map_tile(*tile)
        except Exception:  # tried four times by then
            failed.add(tile)

    with ThreadPoolExecutor(6) as pool:
        for n, _ in enumerate(pool.map(get, missing), 1):
            if n % 500 == 0:
                print(
                    f"  {n} of {len(missing)}, {len(failed)} failed, {(time.time() - start) / 60:.0f} min", flush=True
                )
    if len(failed) > len(need) * 0.05:
        raise RuntimeError(f"{len(failed)} of {len(need)} pictures failed, run it again later")
    listed, at = {}, 0
    with open(f"{OUT}/{code}.photo.part", "wb") as pack:
        for key, buildings in found.items():
            if failed.intersection(aerials.map_tiles_for(*key)):
                continue  # keeps its painted ground
            photo = aerials.photo(*key)
            buffer = io.BytesIO()
            photo.resize((256, 256), Image.LANCZOS).save(buffer, "WEBP", quality=60, method=6)
            colours = roofs(np.asarray(photo), buildings)
            pack.write(colours + buffer.getvalue())
            listed[f"{key[0]}_{key[1]}"] = [at, len(colours), len(buffer.getvalue()), print_of(buildings)]
            at += len(colours) + len(buffer.getvalue())
    os.replace(f"{OUT}/{code}.photo.part", f"{OUT}/{code}.photo.pack")
    tiles.write_json(f"{OUT}/{code}.photo.json.gz", {"source": "USGS", "squares": listed})
    shutil.rmtree(raw)  # only the downloads of this county, which the pack replaces
    print(f"{code} done: {len(listed)} squares, {at / 1e6:.1f} MB, {(time.time() - start) / 60:.0f} min", flush=True)


def biggest(count):
    """The finished counties with the most buildings that have no photos yet."""
    size = {}
    for name in os.listdir(OUT):
        code = name[:5]
        if name == f"{code}.json.gz" and not os.path.exists(f"{OUT}/{code}.photo.json.gz"):
            with gzip.open(f"{OUT}/{name}") as f:
                size[code] = json.load(f)["buildings"]
    return sorted(size, key=size.get, reverse=True)[:count]


def main(args):
    slowly, failed = Slowly(A_SECOND), 0
    if "--" in args:
        at = args.index("--")
        if at != 1:
            raise SystemExit("One county at a time when you name squares")
        build(args[0], slowly, set(args[2:]))
        return 0
    for code in biggest(int(args[1])) if args[:1] == ["top"] else args:
        try:
            build(code, slowly)
        except Exception as error:  # one county must not stop the rest
            print(f"{code} not done: {error}", flush=True)
            failed += 1
    return failed


if __name__ == "__main__":
    with records.job("photo") as done:
        done.missed(main(sys.argv[1:]))
