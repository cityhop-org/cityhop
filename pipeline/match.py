"""Does an extra file belong to this version of a square? python -m pipeline.match stamp 06073 [--us FOLDER]

Roof heights and photo colours list buildings by their place in a square. After a county is built again that place may belong to another
building. So each square in such a file carries the fingerprint of the buildings it was made for, and both the page (square.ts) and the
uploader (sync.py) leave out what does not fit. Files from before this have none, and only their number of buildings is compared.

"stamp" adds fingerprints to older files that were made after the map beside them, which is the only time we can be sure."""

import argparse
import gzip
import json
import math
import os

from . import tiles
from .geo import smallest_rect

# part: where in a square's entry the fingerprint is, and how many buildings the entry is about
KINDS = {"roofs": (3, lambda e: e[0]), "photo": (3, lambda e: e[1] // 3), "origins": (2, lambda e: len(e[0]))}
MEASURED = (
    "roofs",
    "photo",
)  # these stay when a county is built again. What the others say comes from the map, so it is made again


def print_of(buildings):
    """A number that changes when a building is added, left out, moved or listed elsewhere. Not when its height, type or colour does.
    printOf in web/src/square.ts does the same."""
    h = 2166136261
    for b in buildings:
        shape = b[3][:5] if b[1] == 2 else b[3]
        for v in (len(shape), *shape):
            h = ((h ^ (math.floor(v * 1000 + 0.5) & 0xFFFFFFFF)) * 16777619) & 0xFFFFFFFF
    return h


def read(path):
    with gzip.open(path) as f:
        return json.load(f)


def contents(folder, code, keys, index=None, end="pack"):
    """(square, what is in it) for these squares of a finished county, None for a square that is not in it."""
    index = index or read(f"{folder}/{code}.json.gz")["squares"]
    with open(f"{folder}/{code}.{end}", "rb") as pack:
        for key in keys:
            if key not in index:
                yield key, None
                continue
            pack.seek(index[key][0])
            yield key, json.loads(gzip.decompress(pack.read(index[key][1])))


def buildings(folder, code, keys, index=None, end="pack"):
    """(square, its buildings), in the same way."""
    for key, square in contents(folder, code, keys, index, end):
        yield key, square and square["b"]


def corners(b):
    """Its corners, in metres from the corner of its square."""
    x = y = 0
    out = []
    for dx, dy in zip(b[3][::2], b[3][1::2]):
        x, y = x + dx, y + dy
        out.append((x / 10, y / 10))
    return out


def middle(b):
    """The middle of the smallest rectangle around it, which is all that is kept of a row of townhouses."""
    return (b[3][0] / 10, b[3][1] / 10) if b[1] == 2 else smallest_rect(corners(b))[3]


def spot(b):
    """The average of its corners. Less work than the middle, but elsewhere."""
    points = corners(b)
    return sum(p[0] for p in points) / len(points), sum(p[1] for p in points) / len(points)


def same(before, after, near=3):
    """Is this the same list of buildings in the same order? Their types may have changed: a house is the same as the row of
    townhouses it became, so the two are compared by what both have."""
    return len(before) == len(after) and all(
        math.dist(*map(middle if 2 in (a[1], b[1]) else spot, (a, b))) < near for a, b in zip(before, after)
    )


def fits(entry, part, here):
    """Was this entry of an extra file made for this list of buildings?"""
    at, count = KINDS[part]
    return here is not None and count(entry) == len(here) and (len(entry) <= at or entry[at] == print_of(here))


def carried(folder, code, index):
    """Before a county just built (.part) replaces the one in the folder: what becomes of the measured roofs and the photos, which list
    buildings by their place. {part: new content} for the files that change. A square whose buildings are still the same ones
    in the same order gets the new fingerprint. Any other goes, as its values would land on the wrong roofs."""
    out = {}
    for part in MEASURED:
        at = KINDS[part][0]
        try:
            data = read(f"{folder}/{code}.{part}.json.gz")
            before = buildings(folder, code, data["squares"])
            after = buildings(folder, code, data["squares"], index, "part")
            squares = {
                key: [*data["squares"][key][:at], print_of(new)]
                for (key, old), (_, new) in zip(before, after)
                if new is not None and fits(data["squares"][key], part, old) and same(old, new)
            }
        except FileNotFoundError:
            continue
        if squares != data["squares"]:
            out[part] = {**data, "squares": squares}
    return out


def unfit(folder, code, part):
    """Squares of this file that were made for another version of the map in the same folder."""
    entries = read(f"{folder}/{code}.{part}.json.gz")["squares"]
    return [key for key, here in buildings(folder, code, entries) if not fits(entries[key], part, here)]


def stamp(folder, code):
    """Add the missing fingerprints. Returns {part: squares stamped}."""
    done = {}
    for part in MEASURED:
        at = KINDS[part][0]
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
