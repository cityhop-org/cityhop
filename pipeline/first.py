"""Where the first picture of each county is: uv run python -m pipeline.first

A start needs the lists of a county, and then the squares around its start point. Who knows only the code of the county has to ask for
versions/, then for the lists, then for the squares, one after another, and storage takes up to a second for each when nobody was there
lately. So hints/<state>.json, which goes online as data/first/<state>.json, says beforehand for every county the names of its files and
which bytes of the packs hold those squares. The page asks for everything at once with it, see web/index.html.

It is only a hint. The game goes by versions/ and the lists, so after an upload the old hint shows nothing wrong: the start is as slow as
without one, until this has run again. Reads the live site, and only the counties that changed since the last time.
--local <folder> reads counties built here, all with the mark 0000000000, for tools/published.mjs."""

import argparse
import contextlib
import gzip
import json
import os
import re
from concurrent.futures import ThreadPoolExecutor

from . import live

OUT = "hints"  # not in web/ or public-data/: they name files of the live site, which a server on this computer does not have
KINDS = ("map", "photo", "water", "roofs", "trees")  # the lists every start reads, as in web/index.html
SIDE = 512  # metres, one square
START = 200  # metres: the first picture waits for the squares this close, see START in web/src/world.ts
GAP = 24_000  # bytes: joined() in web/src/net.ts asks for two pieces as one when no more lie between them
MOST = 2_000_000  # and when they are not larger together
ENTRY = {"map": "json.gz", "photo": "photo.json.gz"}
STATES = range(1, 57)


def near(squares, start):
    """The squares the first picture waits for."""
    x, y = start[:2]
    out = []
    for k in squares:
        i, j = (int(n) * SIDE for n in k.split("_"))
        if max(i - x, 0, x - i - SIDE) ** 2 + max(j - y, 0, y - j - SIDE) ** 2 < START**2:
            out.append(k)
    return out


def joined(pieces):
    """[[at, bytes]] with neighbours in one, by the same rule as the game: else it asks for other pieces than these."""
    out = []
    for at, size in sorted(pieces):
        last = out[-1] if out else None
        if last and at - sum(last) <= GAP and at + size - last[0] <= MOST:
            last[1] = max(last[1], at + size - last[0])
        else:
            out.append([at, size])
    return out


def hint(marks, index, photos):
    """What the page is told of one county. marks: its line in versions/. photos: {square: [at, colours, picture, ...]}."""
    close = near(index["squares"], index["start"]) if index.get("start") else []
    out = {k: marks[k] for k in KINDS if k in marks}
    out["squares"] = joined([(at, a + b) for at, a, b in (index["squares"][k][:3] for k in close)])
    seen = [photos[k] for k in close if k in photos]
    if seen:
        out["photos"] = joined([(p[0], p[1] + p[2]) for p in seen])
    return out


def write(out, state, counties):
    os.makedirs(out, exist_ok=True)
    with open(f"{out}/{state}.json", "w") as f:
        json.dump(dict(sorted(counties.items())), f, separators=(",", ":"))


def read(out, state):
    with contextlib.suppress(OSError, ValueError), open(f"{out}/{state}.json") as f:
        return json.load(f)
    return {}


def refresh(out, fetch=lambda name: live.fetch(name)[0]):
    """Brings the files in `out` up to date with the live site. Returns how many counties were read again."""

    def one(code, marks):
        lists = {
            k: json.loads(gzip.decompress(fetch(f"{k}/{code}/{marks[k]}.{end}")))
            for k, end in ENTRY.items()
            if k in marks
        }
        return hint(marks, lists["map"], lists.get("photo", {}).get("squares", {}))

    again = 0
    with ThreadPoolExecutor(12) as pool:
        for state in (f"{n:02}" for n in STATES):
            try:
                versions = json.loads(fetch(f"versions/{state}.json"))
            except live.urllib.error.HTTPError as error:
                if error.code == 404:  # there is no such state
                    continue
                raise
            old, new, asked = read(out, state), {}, {}
            for code, marks in versions.items():
                if "map" not in marks:
                    continue
                was = old.get(code, {})
                if all(was.get(k) == marks.get(k) for k in ENTRY):  # the squares are where they were
                    new[code] = {k: marks[k] for k in KINDS if k in marks} | {
                        k: was[k] for k in ("squares", "photos") if k in was
                    }
                else:
                    asked[code] = pool.submit(one, code, marks)
            new |= {code: job.result() for code, job in asked.items()}
            again += len(asked)
            write(out, state, new)
    return again


def local(folder, out):
    """The same of counties on this computer, which have no marks yet."""
    states = {}
    for name in sorted(os.listdir(folder)):
        m = re.fullmatch(r"(\d{5})\.pack", name)
        if not m:
            continue
        code, lists = m[1], {}
        for kind, end in ENTRY.items():
            with contextlib.suppress(OSError), gzip.open(f"{folder}/{code}.{end}") as f:
                lists[kind] = json.load(f)
        if "map" not in lists:
            continue
        there = {k: "0" * 10 for k in KINDS if os.path.exists(f"{folder}/{code}.{ENTRY.get(k, k + '.json.gz')}")}
        states.setdefault(code[:2], {})[code] = hint(there, lists["map"], lists.get("photo", {}).get("squares", {}))
    for state, counties in states.items():
        write(out, state, counties)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--local")
    parser.add_argument("--out", default=OUT)
    args = parser.parse_args()
    if args.local:
        local(args.local, args.out)
    else:
        print(f"{refresh(args.out)} counties read again")
