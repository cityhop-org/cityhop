"""Every street with house numbers in the US, by how its name starts: python -m pipeline.streets

Lets the search box suggest an address in another state while it is being typed. Made from the finished us/<code>.addr.json.gz.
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

from . import tiles

OUT, PLACES = "us/streets", "web/us-places.json.gz"
FIRST, STEP, DEEPEST, MOST = 3, 3, 24, 20000  # letters, letters more each time, and rows in one file


def spelled(names):
    """{name: how the search box spells it}. Asks the search box's own code, so the two can never disagree."""
    script = (
        "import {streetKey} from './web/src/addresses.js';let s='';for await(const c of process.stdin)s+=c;"
        "process.stdout.write(JSON.stringify(JSON.parse(s).map(streetKey)))"
    )
    done = subprocess.run(
        ["node", "--input-type=module", "-e", script],
        input=json.dumps(names),
        capture_output=True,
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


def main():
    names = collections.defaultdict(list)
    files = sorted(glob.glob("us/*.addr.json.gz"))
    for path in files:
        code = os.path.basename(path)[:5]
        with gzip.open(path) as f:
            for name, zip_code, low, high in rows(json.load(f)):
                names[name].append([code, zip_code, low, high])
    if not names:
        sys.exit("No house numbers in us/. Run: make addresses")
    out = split(names, spelled(list(names)))
    mark = hashlib.sha256(json.dumps(out, sort_keys=True).encode()).hexdigest()[:10]
    building = f"{OUT}/{mark}.part"
    shutil.rmtree(building, ignore_errors=True)
    os.makedirs(building)
    sizes = [tiles.write_json(f"{building}/{s}.json.gz", content) for s, content in out.items()]
    shutil.rmtree(f"{OUT}/{mark}", ignore_errors=True)
    os.rename(building, f"{OUT}/{mark}")
    with gzip.open(PLACES) as f:
        places = json.load(f)
    tiles.write_json(PLACES, {**places, "streets": mark})
    print(
        f"{mark}: {len(names)} street names in {len(files)} counties, {len(out)} files, {sum(sizes) / 1e6:.1f} MB, largest {max(sizes) / 1e3:.0f} KB"
    )


if __name__ == "__main__":
    main()
