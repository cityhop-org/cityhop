"""Adds the named service roads to the search files of counties that are already built: python -m pipeline.lanes [--out <folder>] [county ...]

A full build does this by itself (tiles.sort_into_tiles). This reads only the service roads of each county's map file, so it takes
minutes instead of hours and touches nothing but us/<code>.find.json.gz. Running it again changes nothing. With --out the new files go
to another folder and us/ stays as it is. Needs the osmium tool."""

import gzip
import json
import os
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ProcessPoolExecutor

import osmium

from . import tiles
from .geo import Projection

RAW, US = "raw/us/counties", "us"
AT_ONCE = 4


def read(path):
    """{name: [x, y, heading]} needs these: [(tags, [(lat, lon), ...])] of the service roads with a name."""
    with tempfile.TemporaryDirectory() as folder:
        part = f"{folder}/service.osm.pbf"
        subprocess.run(
            ["osmium", "tags-filter", "--no-progress", "-o", part, path, "w/highway=service"],
            check=True,
            capture_output=True,
        )
        out = []
        for o in osmium.FileProcessor(part).with_locations().with_filter(osmium.filter.KeyFilter("name")):
            if o.is_way():
                points = [(n.location.lat, n.location.lon) for n in o.nodes if n.location.valid()]
                if len(points) > 1:
                    out.append((dict(o.tags), points))
        return out


def county(job):
    """(code, roads added, bytes of the new file, 0 when nothing changed)."""
    code, out = job
    with gzip.open(f"{US}/{code}.find.json.gz") as f:
        find = json.load(f)
    with gzip.open(f"{US}/{code}.json.gz") as f:
        projection = Projection(*json.load(f)["origin"])
    lanes = {
        tags["name"]: tiles.halfway([projection.to_local(*p) for p in points])
        for tags, points in read(f"{RAW}/{code}.osm.pbf")
        if tiles.is_lane(tags)
    }
    new = {n: at for n, at in lanes.items() if n not in find["streets"]}
    if not new:
        return code, 0, 0
    path = f"{out}/{code}.find.json.gz"
    size = tiles.write_json(f"{path}.part", {**find, "streets": {**new, **find["streets"]}})
    os.replace(f"{path}.part", path)  # an upload may be reading the folder
    return code, len(new), size


def main(args):
    out = US
    if args[:1] == ["--out"]:
        out, args = args[1], args[2:]
        os.makedirs(out, exist_ok=True)
    codes = args or sorted(n[:5] for n in os.listdir(US) if n.endswith(".find.json.gz"))
    began, files, roads, size = time.time(), 0, 0, 0
    with ProcessPoolExecutor(AT_ONCE) as pool:
        for n, (code, more, written) in enumerate(pool.map(county, [(c, out) for c in codes], chunksize=4), 1):
            files, roads, size = files + bool(more), roads + more, size + written
            if n % 500 == 0 or n == len(codes):
                print(
                    f"{n} of {len(codes)} counties, {files} files changed, {roads} roads added, {size / 1e6:.1f} MB, {time.time() - began:.0f} s",
                    flush=True,
                )


if __name__ == "__main__":
    main(sys.argv[1:])
