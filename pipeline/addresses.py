"""House numbers for every county: python -m pipeline.addresses [county code ...]   (no codes: every finished county)

From the Census ADDRFEAT files, public domain: for each piece of street, the numbers at both ends of either side. A house is
found by going the same share of the way along the street, so it is usually right to within a few houses. No names or people are
in this data. Writes us/<code>.addr.json.gz, loaded only when someone types a number: [[street, zip, [first, step to last, side,
x0, y0, x1, y1, first, ...]], ...] with whole metres and side 0 left, 1 right."""

import collections
import gzip
import io
import json
import os
import sys
import zipfile
from concurrent.futures import ProcessPoolExecutor

import shapefile

from . import records, sources, tiles
from .geo import Projection

RAW, OUT = "raw/us/addr", "us"
YEAR = 2024


def fetch(code):
    path = f"{RAW}/{code}.zip"
    if not os.path.exists(path):
        os.makedirs(RAW, exist_ok=True)
        data = sources.download(
            f"https://www2.census.gov/geo/tiger/TIGER{YEAR}/ADDRFEAT/tl_{YEAR}_{code}_addrfeat.zip", timeout=180
        )
        zipfile.ZipFile(io.BytesIO(data)).testzip()
        with open(path, "wb") as f:
            f.write(data)
    return path


def ranges(path, projection):
    streets = collections.defaultdict(list)
    with zipfile.ZipFile(path) as z:
        parts = {
            n.rsplit(".", 1)[1]: io.BytesIO(z.read(n)) for n in z.namelist() if n.endswith((".shp", ".dbf", ".shx"))
        }
    for item in shapefile.Reader(**parts).iterShapeRecords():
        r, points = item.record, item.shape.points
        if len(points) < 2 or not r["FULLNAME"]:
            continue
        ends = [round(v) for lon, lat in (points[0], points[-1]) for v in projection.to_local(lat, lon)]
        for side, letter in enumerate("LR"):
            first, last = r[f"{letter}FROMHN"], r[f"{letter}TOHN"]
            if first and last and first.isdigit() and last.isdigit():
                streets[r["FULLNAME"], r[f"ZIP{letter}"]] += [int(first), int(last) - int(first), side, *ends]
    return [[name, code, pieces] for (name, code), pieces in sorted(streets.items())]


def county(code):
    try:
        with gzip.open(f"{OUT}/{code}.json.gz") as f:
            projection = Projection(*json.load(f)["origin"])
        found = ranges(fetch(code), projection)
        return code, len(found), tiles.write_json(f"{OUT}/{code}.addr.json.gz", found)
    except Exception as error:  # one county must not stop the rest
        return code, -1, str(error)[:120]


def main(codes):
    codes = codes or sorted(
        n[:5] for n in os.listdir(OUT) if n == f"{n[:5]}.json.gz" and not os.path.exists(f"{OUT}/{n[:5]}.addr.json.gz")
    )
    total = failed = 0
    with ProcessPoolExecutor(3) as pool:
        for n, (code, streets, size) in enumerate(pool.map(county, codes), 1):
            if streets < 0:
                failed += 1
                print(code, "not done:", size, flush=True)
            else:
                total += size
            if n % 100 == 0 or n == len(codes):
                print(f"{n} of {len(codes)} counties, {total / 1e6:.1f} MB, {failed} failed", flush=True)
    return failed


if __name__ == "__main__":
    with records.job("addr", newest=lambda _: str(YEAR)) as done:
        done.missed(main(sys.argv[1:]))
