"""The main roads of a county as one small file, for trips by car: python -m pipeline.roads 36029 [...] [--us FOLDER] [--out FOLDER]

"all" stands for every county with streets. What is there already is skipped, so it can be stopped and started again.

Made from <code>.ways.pack, see pipeline/ways.py, and read together with it: a trip starts and ends in the small streets of a few of its
squares, and the way between is in here. Where only small streets meet a main road there is no crossing in this file, only a count of how
many were passed. That makes all main roads of Los Angeles County about 300 KB. Writes <code>.roads.json.gz, see docs/tile-format.md."""

import argparse
import collections
import gzip
import itertools
import json
import math
import os
import shutil
from concurrent.futures import ThreadPoolExecutor

from . import records, tiles
from .ways import CAR, CAR_BACK, CAR_PRIVATE, CREDIT, curve, steps

MAIN = 10  # the first so many kinds in ways.KINDS: motorway to tertiary, with their ramps
APART = 1000  # metres at most from one crossing to the next, so that the small streets around a home always find one
BOTH = CAR | CAR_BACK


def read(path):
    """(index, x, y, pieces, {node: (lat, lon)} at the county line) of a county's street files. x and y are metres from its origin, and a
    piece is (first node, second node, metres, road, use)."""
    with gzip.open(f"{path}.json.gz") as f:
        index = json.load(f)
    x, y, pieces, edge, known = [], [], [], {}, {}
    with open(f"{path}.pack", "rb") as pack:
        for i, j, size in zip(itertools.accumulate(index["i"]), itertools.accumulate(index["j"]), index["bytes"]):
            s = json.loads(gzip.decompress(pack.read(size)))
            seam = dict(zip(*(itertools.accumulate(k) for k in s["seam"])))
            names = []
            for n, (u, v) in enumerate(zip(itertools.accumulate(s["x"]), itertools.accumulate(s["y"]))):
                name = known.get(seam.get(n))
                if name is None:
                    name = len(x)
                    x.append(u + i * index["size"])
                    y.append(v + j * index["size"])
                if n in seam:
                    known[seam[n]] = name
                names.append(name)
            edge.update((names[n], spot) for n, *spot in s["edge"])
            for a, to, more, road, use in zip(itertools.accumulate(s["from"]), s["to"], s["more"], s["road"], s["use"]):
                a, b = names[a], names[a + to]
                pieces.append((a, b, round(math.hypot(x[a] - x[b], y[a] - y[b])) + more, road, use))
    return index, x, y, pieces, edge


def turned(piece):
    """The same piece from its other end."""
    a, b, metres, road, use, past = piece
    return b, a, metres, road, (use & CAR) << 1 | (use & CAR_BACK) >> 1, past


def joined(pieces, meet, stay):
    """Main roads with two pieces made one where no other main road joins. meet: {node: streets of any kind that meet there}."""
    at = collections.defaultdict(list)
    for k, (a, b, *_) in enumerate(pieces):
        at[a].append(k)
        at[b].append(k)
    for n, here in at.items():
        if len(here) != 2 or here[0] == here[1] or n in stay:
            continue
        a, b = (pieces[k] for k in here)
        a, b = a if a[1] == n else turned(a), b if b[0] == n else turned(b)
        if a[3:5] != b[3:5] or a[0] == b[1] or a[2] + b[2] > APART:
            continue
        pieces[here[0]] = a[0], b[1], a[2] + b[2], a[3], a[4], a[5] + b[5] + (meet[n] > 2)
        pieces[here[1]] = None
        end = at[b[1]]
        end[end.index(here[1])] = here[0]
    return [p for p in pieces if p]


def main_roads(index, x, y, pieces, edge):
    """The file without its credits."""
    meet = collections.Counter(n for p in pieces for n in p[:2])
    wide = [
        (a, b, metres, road, use & BOTH, 0)
        for a, b, metres, road, use in pieces
        if index["roads"][road][0] < MAIN and use & BOTH and not use & CAR_PRIVATE
    ]
    wide = joined(wide, meet, edge)
    spots = collections.Counter(zip(x, y))
    nodes = sorted({n for p in wide for n in p[:2]}, key=lambda n: (curve(x[n], y[n]), n))
    order = {n: k for k, n in enumerate(nodes)}
    kept = sorted({p[3] for p in wide})
    rows = sorted(
        (order[a], order[b], max(0, metres - round(math.hypot(x[a] - x[b], y[a] - y[b]))), kept.index(road), use, past)
        for a, b, metres, road, use, past in (p if order[p[0]] <= order[p[1]] else turned(p) for p in wide)
    )
    first, second, more, road, use, past = (list(c) for c in zip(*rows)) if rows else ([], [], [], [], [], [])
    return {
        "origin": index["origin"],
        "kinds": index["kinds"],
        "roads": [index["roads"][k] for k in kept],
        "x": steps([x[n] for n in nodes]),
        "y": steps([y[n] for n in nodes]),
        "from": steps(first),
        "to": [b - a for a, b in zip(first, second)],
        "more": more,
        "road": road,
        "use": use,
        "past": past,
        # A bridge can have a bend at the very metre where a street below has one. Those are not one crossing.
        "apart": steps([order[n] for n in nodes if spots[x[n], y[n]] > 1]),
        "edge": [[order[n], *edge[n]] for n in nodes if n in edge],
    }


def build(code, us="us", out="us"):
    index, *streets = read(f"{us}/{code}.ways")
    made = main_roads(index, *streets)
    path = f"{out}/{code}.roads.json.gz"
    size = tiles.write_json(f"{path}.part", {**CREDIT, "updated": index["updated"], **made})
    os.replace(f"{path}.part", path)
    print(f"{code}: {len(made['x'])} crossings, {len(made['to'])} pieces, {size / 1e3:.0f} KB", flush=True)
    return index["updated"]


def scheduled(codes, part, now):
    """For pipeline/jobs.py: only the counties whose streets are newer than their main roads. The files of the others stay as they are live."""
    from . import jobs

    os.makedirs(jobs.BEFORE, exist_ok=True)

    todo, have = [], [c for c in codes if "roads" in now[c]]
    with ThreadPoolExecutor(4) as pool:  # one after the other takes half an hour
        list(
            pool.map(
                lambda c: jobs.take(f"roads/{c}/{now[c]['roads']}.roads.json.gz", f"{jobs.BEFORE}/{c}.roads.json.gz"),
                have,
            )
        )
    for code in codes:
        if "ways" not in now[code]:
            continue
        with gzip.open(f"us/{code}.ways.json.gz") as f:
            updated = json.load(f)["updated"]
        if "roads" in now[code] and jobs.before("roads", code, now, "roads.json.gz")["updated"] >= updated:
            shutil.copy(f"{jobs.BEFORE}/{code}.roads.json.gz", f"us/{code}.roads.json.gz")
        else:
            todo.append(code)
    print(f"{len(todo)} counties have newer streets", flush=True)
    for code in todo:
        pack = f"us/{code}.ways.pack"
        jobs.take(f"ways/{code}/{now[code]['ways']}.ways.pack", pack)
        build(code)
        os.remove(pack)  # all of them together are 1.4 GB


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("codes", nargs="+")
    parser.add_argument("--us", default="us", help="folder with the street files")
    parser.add_argument("--out", default="us", help="folder to write to")
    a = parser.parse_args()
    every = a.codes == ["all"]
    codes = sorted(n[:5] for n in os.listdir(a.us) if n.endswith(".ways.pack")) if every else a.codes
    updated = []  # the dates of the street files
    with records.job("roads", newest=lambda _: max(updated, default=None), real=a.out == "us"):
        for code in codes:
            if not every or not os.path.exists(f"{a.out}/{code}.roads.json.gz"):
                updated.append(build(code, a.us, a.out))
