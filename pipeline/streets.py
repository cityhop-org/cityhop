"""Every street in the US, by how its name starts: python -m pipeline.streets [--find <folder>] [--out <folder>] [--places <file>]

Lets the search box suggest an address in another state while it is being typed. Made from the finished us/<code>.addr.json.gz, and for
streets without any house number there from us/<code>.find.json.gz: those have 0 as lowest and highest number.
--find names a folder with newer find files, --out and --places write elsewhere than us/streets and web/us-places.json.gz.
Writes us/streets/<print>/<start>.json.gz, where start is the first three letters of the name as the search box spells it, with _ for
anything that is not a letter or a digit: {name: [[county, zip, lowest number, highest number], ...]}. When that would be too much for
one download the file holds only {"": n}: look again with the first n letters. <print> changes with the content and is also written
to web/us-places.json.gz, so the page always asks for the list it was made with."""

import collections
import glob
import gzip
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys

import numpy as np

from . import records, tiles

OUT, PLACES = "us/streets", "web/us-places.json.gz"
FIRST, STEP, DEEPEST, MOST = 3, 3, 24, 20000  # letters, letters more each time, and rows in one file


def spelled(names):
    """{name: how the search box spells it}. Asks the search box's own code, so the two can never disagree."""
    script = (
        "import {streetKey} from './web/src/addresses.ts';let s='';for await(const c of process.stdin)s+=c;"
        "process.stdout.write(JSON.stringify(JSON.parse(s).map(streetKey)))"
    )
    done = subprocess.run(
        ["node", "--input-type=module", "-e", script],
        input=json.dumps(names),
        stdout=subprocess.PIPE,
        text=True,
        check=True,
    )
    return dict(zip(names, json.loads(done.stdout)))


def start(key, letters):
    return re.sub(r"[^a-z0-9]", "_", key[:letters].ljust(letters, "_"))


def rows(streets):
    """[name, zip, lowest, highest] for each street of one county."""
    for name, zip_code, p in streets:
        ends = [n for i in range(0, len(p), 7) for n in (p[i], p[i] + p[i + 1])]
        if ends:
            yield name, zip_code, min(ends), max(ends)


def unnumbered(find, numbered, zips, keys):
    """[name, zip, 0, 0] for the streets on the map that the Census has no number for. zips: {code: [flat ring, ...]}, as in around.json.gz."""
    from .around import inside

    known = {keys[n] for n in numbered}
    left = [n for n in find if keys[n] not in known]
    points, where = np.array([find[n][:2] for n in left], float).reshape(-1, 2), [""] * len(left)
    for code, flat in zips.items():
        rings = [np.array(r, float).reshape(-1, 2) for r in flat]
        corners = np.concatenate(rings)
        near = np.flatnonzero(((points >= corners.min(0)) & (points <= corners.max(0))).all(1))
        for n in near[inside(points[near], rings)] if len(near) else ():
            where[n] = code
    return [(name, code, 0, 0) for name, code in zip(left, where) if code]


def split(names, keys, letters=FIRST):
    """{start: content} for {name: rows}, cut finer where there is too much."""
    groups, out = collections.defaultdict(dict), {}
    for name, r in names.items():
        groups[start(keys[name], letters)][name] = r
    for s, group in groups.items():
        if sum(map(len, group.values())) > MOST and letters + STEP <= DEEPEST:
            out[s] = {"": letters + STEP}
            out.update(split(group, keys, letters + STEP))
        else:
            out[s] = group
    return out


def load(path):
    if not os.path.exists(path):
        return {}
    with gzip.open(path) as f:
        return json.load(f)


def main(args=()):
    options = dict(zip(args[::2], args[1::2]))
    newer, target, places_to = options.get("--find", "us"), options.get("--out", OUT), options.get("--places", PLACES)
    names, counties = collections.defaultdict(list), {}
    files = sorted(glob.glob("us/*.addr.json.gz"))
    for path in files:
        code = os.path.basename(path)[:5]
        counties[code] = list(rows(load(path)))
    finds = {
        c: (load(f"{newer}/{c}.find.json.gz") or load(f"us/{c}.find.json.gz")).get("streets", {}) for c in counties
    }
    keys = spelled(list({n for r in counties.values() for n, *_ in r} | {n for f in finds.values() for n in f}))
    without = 0
    for code, numbered in counties.items():
        more = unnumbered(
            finds[code], [r[0] for r in numbered], load(f"us/{code}.around.json.gz").get("zips", {}), keys
        )
        without += len(more)
        for name, *row in numbered + more:
            names[name].append([code, *row])
    if not names:
        sys.exit("No house numbers in us/. Run: make addresses")
    out = split(names, keys)
    mark = hashlib.sha256(json.dumps(out, sort_keys=True).encode()).hexdigest()[:10]
    building = f"{target}/{mark}.part"
    shutil.rmtree(building, ignore_errors=True)
    os.makedirs(building)
    sizes = [tiles.write_json(f"{building}/{s}.json.gz", content) for s, content in out.items()]
    shutil.rmtree(f"{target}/{mark}", ignore_errors=True)
    os.rename(building, f"{target}/{mark}")
    tiles.write_json(places_to, {**load(PLACES), "streets": mark})
    print(
        f"{mark}: {len(names)} street names, {without} streets without numbers, in {len(files)} counties, {len(out)} files, {sum(sizes) / 1e6:.1f} MB, largest {max(sizes) / 1e3:.0f} KB"
    )
    return mark


def scheduled(codes, part, now):
    """For pipeline/jobs.py. Returns the name of the list."""
    return main()


if __name__ == "__main__":
    from .addresses import YEAR

    with records.job("streets", newest=lambda _: str(YEAR), real="--out" not in sys.argv):
        main(sys.argv[1:])
