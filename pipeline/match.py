"""Does an extra file belong to this version of a square? python -m pipeline.match stamp 06073 [--us FOLDER]

Roof heights and photo colours list buildings by their place in a square. After a county is built again that place may belong to another
building. So each square in such a file carries the fingerprint of the buildings it was made for, and both the page (square.js) and the
uploader (sync.py) leave out what does not fit. Files from before this have none, and only their number of buildings is compared.

"stamp" adds fingerprints to older files that were made after the map beside them, which is the only time we can be sure."""

import argparse
import gzip
import json
import math
import os

from . import tiles

# part: where in a square's entry the fingerprint is, and how many buildings the entry is about
KINDS = {"roofs": (3, lambda e: e[0]), "photo": (3, lambda e: e[1] // 3)}


def print_of(buildings):
    """A number that changes when a building is added, left out, moved or listed elsewhere. Not when its height, type or colour does.
    printOf in web/src/square.js does the same."""
    h = 2166136261
    for b in buildings:
        shape = b[3][:5] if b[1] == 2 else b[3]
        for v in (len(shape), *shape):
            h = ((h ^ (math.floor(v * 1000 + 0.5) & 0xFFFFFFFF)) * 16777619) & 0xFFFFFFFF
    return h


def read(path):
    with gzip.open(path) as f:
        return json.load(f)


def buildings(folder, code, keys):
    """(square, its buildings) for these squares of a finished county, None for a square that is not in it."""
    index = read(f"{folder}/{code}.json.gz")["squares"]
    with open(f"{folder}/{code}.pack", "rb") as pack:
        for key in keys:
            if key not in index:
                yield key, None
                continue
            pack.seek(index[key][0])
            yield key, json.loads(gzip.decompress(pack.read(index[key][1])))["b"]


def spot(b):
    """The middle of a building's corners, in metres from the corner of its square."""
    if b[1] == 2:
        return b[3][0] / 10, b[3][1] / 10
    x = y = sx = sy = 0
    for dx, dy in zip(b[3][::2], b[3][1::2]):
        x, y = x + dx, y + dy
        sx, sy = sx + x, sy + y
    return sx / len(b[3]) / 5, sy / len(b[3]) / 5


def same(before, spots, near=3, row=10):
    """Is this the same list of buildings in the same order? Their types may have changed. A row of townhouses
    is kept by its middle, which lies further from the average of its corners."""
    return len(before) == len(spots) and all(
        math.dist(spot(b), s) < (row if b[1] == 2 else near) for b, s in zip(before, spots)
    )


def refit(folder, code, keys):
    """After a county is built again: new fingerprints for the measured roofs of these squares, which were checked with same(). The rest goes."""
    path = f"{folder}/{code}.roofs.json.gz"
    if not os.path.exists(path):
        return 0
    data = read(path)
    data["squares"] = {
        key: [*data["squares"][key][:3], print_of(here)]
        for key, here in buildings(folder, code, sorted(keys))
        if here is not None
    }
    tiles.write_json(path, data)
    return len(data["squares"])


def unfit(folder, code, part):
    """Squares of this file that were made for another version of the map in the same folder."""
    at, count = KINDS[part]
    entries = read(f"{folder}/{code}.{part}.json.gz")["squares"]
    return [
        key
        for key, here in buildings(folder, code, entries)
        if here is None
        or count(entries[key]) != len(here)
        or len(entries[key]) > at
        and entries[key][at] != print_of(here)
    ]


def stamp(folder, code):
    """Add the missing fingerprints. Returns {part: squares stamped}."""
    done = {}
    for part, (at, _) in KINDS.items():
        path = f"{folder}/{code}.{part}.json.gz"
        if not os.path.exists(path):
            continue
        if os.path.getmtime(path) < os.path.getmtime(f"{folder}/{code}.pack"):
            raise ValueError(f"{path} is older than the map beside it, so nobody knows whether it fits. Make it again")
        if bad := unfit(folder, code, part):
            raise ValueError(f"{path} does not fit the map beside it, in {len(bad)} squares. Make it again")
        data = read(path)
        for key, here in buildings(folder, code, data["squares"]):
            data["squares"][key] = [*data["squares"][key][:at], print_of(here)]
        tiles.write_json(path, data)
        done[part] = len(data["squares"])
    return done


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("what", choices=["stamp"])
    parser.add_argument("codes", nargs="+")
    parser.add_argument("--us", default="us")
    a = parser.parse_args()
    for c in a.codes:
        print(c, stamp(a.us, c))
