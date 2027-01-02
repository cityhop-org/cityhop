"""School districts of every US county: python -m pipeline.us_districts [--out us] [nyc | county code ...]   (none: every finished county)

Borders, names and grades are the yearly file of the National Center for Education Statistics (NCES EDGE), which the Census draws and the
states check. Writes us/<code>.districts.json.gz, see docs/tile-format.md. Keeps the download, 210 MB, in raw/us/districts/.

The borders are made simpler, never by more than ERROR metres. Two districts that share a border still share it point for point afterwards:
each stretch between two corners where three districts meet is made simpler once, for both."""

import argparse
import glob
import gzip
import json
import os
import time
import zipfile

import numpy as np
import shapefile

from . import records, sources, tiles
from .around import Counties, box, inside
from .geo import Projection
from .minimap import line
from .sources import download
from .us_schools import tidy

YEAR = "2025-26"
# A new year has a new name: https://nces.ed.gov/programs/edge/Geographic/DistrictBoundaries
URL = "https://nces.ed.gov/programs/edge/data/EDGE_SCHOOLDISTRICT_TL26_SY2526.zip"
LATER = "https://nces.ed.gov/programs/edge/data/EDGE_SCHOOLDISTRICT_TL{b}_SY{a}{b}.zip"  # the next year
RAW, US, TOWN = "raw/us/districts", "us", "public-data/nyc"
ERROR = 5  # metres. The source itself is off by about as much
SPECK = 2000  # square metres. A smaller piece of a district, or hole in it, is a slip of the pen
GRADES = {"PK": "PK", "KG": "K"} | {f"{n:02}": str(n) for n in range(1, 13)}
OVERSIGHT = "G5430"  # Vermont's supervisory unions lie over the real districts
NONE = "99997"  # "School District Not Defined", such as open water
DEGREE = 111320  # metres
BESIDE = 0.003  # degrees, some 300 m


def distances(p, a, b):
    """How far these points are from the straight piece between a and b."""
    d = b - a
    t = np.clip(((p - a) @ d) / ((d @ d) or 1), 0, 1)
    return np.hypot(*(a + t[:, None] * d - p).T)


def simpler(points, most):
    """Which points to keep so that none of the others is farther than `most` from the line (Douglas-Peucker). points: metres."""
    keep = np.zeros(len(points), bool)
    keep[[0, -1]] = True
    todo = [(0, len(points) - 1)]
    while todo:
        i, j = todo.pop()
        if j - i < 2:
            continue
        far = distances(points[i + 1 : j], points[i], points[j])
        n = int(far.argmax())
        if far[n] > most:
            n += i + 1
            keep[n] = True
            todo += [(i, n), (n, j)]
    return np.flatnonzero(keep)


def corners(rings):
    """For each ring, which of its points are corners: there the borders of all rings part ways, or one of them ends."""
    key = [np.round(r[:-1] * 1e6).astype(np.int64) @ np.array([1 << 30, 1]) for r in rings]
    here, one, other = (np.concatenate(q) for q in zip(*((k, np.roll(k, 1), np.roll(k, -1)) for k in key)))
    low, high = np.minimum(one, other), np.maximum(one, other)
    order = np.argsort(here, kind="stable")
    same = here[order][1:] == here[order][:-1]
    parts = same & ((low[order][1:] != low[order][:-1]) | (high[order][1:] != high[order][:-1]))
    found = np.unique(here[order][1:][parts])
    return [np.isin(k, found) for k in key]


def simplify(rings, most=ERROR):
    """The same rings with fewer points. Each is closed: its first point comes again at the end."""
    out = []
    for r, at in zip(rings, corners(rings)):
        cuts = np.flatnonzero(at)
        if not len(cuts):  # an island: start where every ring around it would
            cuts = np.array([np.lexsort(r[:-1].T)[0]])
        r = np.roll(r[:-1], -cuts[0], 0)
        r = np.vstack([r, r[:1]])
        cuts = np.append(cuts - cuts[0], len(r) - 1)
        kept = []
        for i, j in zip(cuts[:-1], cuts[1:]):
            part = r[i : j + 1]
            turned = tuple(part[0]) > tuple(part[-1])  # the neighbour goes the other way, so both do as the same one
            if i == 0 and j == len(r) - 1:
                turned = tuple(part[1]) > tuple(part[-2])
            if turned:
                part = part[::-1]
            flat = part * DEGREE * [np.cos(np.radians(part[0][1])), 1]
            if np.array_equal(part[0], part[-1]):  # a ring has no straight line from end to end to begin with
                n = int(np.hypot(*(flat - flat[0]).T).argmax())
                few = np.unique(np.concatenate([simpler(flat[: n + 1], most), n + simpler(flat[n:], most)]))
            else:
                few = simpler(flat, most)
            part = part[few]
            kept.append((part[::-1] if turned else part)[:-1])
        out.append(np.vstack([*kept, r[:1]]))
    return out


def surface(ring):
    """Square metres, about."""
    x, y = (ring * DEGREE * [np.cos(np.radians(ring[0][1])), 1]).T
    return abs(np.dot(x[:-1] - x[0], y[1:] - y[0]) - np.dot(x[1:] - x[0], y[:-1] - y[0])) / 2


def read(path):
    """{state: [{code, name, low, high, rings}]}, rings as in the file, [lon, lat]."""
    with zipfile.ZipFile(path) as z:
        parts = {
            n.rsplit(".", 1)[1].lower(): z.open(n) for n in z.namelist() if n.lower().endswith((".shp", ".dbf", ".shx"))
        }
        out = {}
        for item in shapefile.Reader(**parts).iterShapeRecords():
            a = item.record.as_dict()
            if a["MTFCC"] == OVERSIGHT or a["GEOID"][2:] == NONE:
                continue
            points, starts = np.array(item.shape.points)[:, :2], [*item.shape.parts, len(item.shape.points)]
            rings = [points[i:j] for i, j in zip(starts, starts[1:])]
            out.setdefault(a["STATEFP"], []).append(
                {
                    "code": a["GEOID"],
                    "name": tidy(a["NAME"]),
                    "low": GRADES.get(a["LOGRADE"], ""),
                    "high": GRADES.get(a["HIGRADE"], ""),
                    "rings": [r for r in rings if len(r) > 3 and surface(r) > SPECK],
                }
            )
    return out


def simple(found, most=ERROR):
    """The districts of one state with fewer points, all at once, or neighbours would drift apart."""
    rings = [r for d in found for r in d["rings"]]
    done = iter(simplify(rings, most))
    for d in found:
        d["rings"] = [r for r in (next(done) for _ in d["rings"]) if len(r) > 3]
    return [d for d in found if d["rings"]]


def of(districts, projection):
    """The file of one county."""
    local = lambda ring: [projection.to_local(lat, lon) for lon, lat in ring]
    return {
        "source": "National Center for Education Statistics, EDGE",
        "url": "https://nces.ed.gov/programs/edge/Geographic/DistrictBoundaries",
        "licence": "US government, public domain",
        "year": YEAR,
        "error": ERROR,
        "districts": [
            [d["code"], d["name"], d["low"], d["high"], [line(local(r)) for r in d["rings"]]]
            for d in sorted(districts, key=lambda d: d["code"])
        ],
    }


def touching(counties, found):
    """{county: [districts with land in it or right beside it]}. Those beside it are what a home near the county line has to be told about."""
    out = {}
    for d in found:
        x0, y0, x1, y1 = box(d["rings"])
        for c in counties.near((x0 - BESIDE, y0 - BESIDE, x1 + BESIDE, y1 + BESIDE)):
            if touches(d["rings"], counties.rings[c]):
                out.setdefault(c, []).append(d)
    return out


def touches(rings, county):
    """Whether any point of a district is in a county or up to BESIDE from it, or the county lies inside the district."""
    x0, y0, x1, y1 = box(county)
    points = np.concatenate([r[:-1] for r in rings] + [(r[:-1] + r[1:]) / 2 for r in rings])
    points = points[((points > [x0 - BESIDE, y0 - BESIDE]) & (points < [x1 + BESIDE, y1 + BESIDE])).all(1)]
    around = BESIDE * np.array([[0, 0], [0, 1], [1, 0], [0, -1], [-1, 0]])
    for a in around:
        for part in np.array_split(points, len(points) // 200 + 1):
            if len(part) and inside(part + a, county).any():
                return True
    return bool(inside(county[0][:1], rings).any())


def fetch(folder=RAW):
    """Downloads the file when it is missing."""
    path = f"{folder}/{os.path.basename(URL)}"
    if not os.path.exists(path):
        os.makedirs(folder, exist_ok=True)
        print("downloading", URL, flush=True)
        with open(path + ".part", "wb") as f:
            f.write(download(URL, timeout=900))
        zipfile.ZipFile(path + ".part").close()  # refuse an error page
        os.replace(path + ".part", path)
    return path


def edition():
    """The year in which the newest school year that is out began. From then on this program uses that one: the names of the files count on."""
    global YEAR, URL
    while sources.exists(url := LATER.format(a=int(YEAR[:4]) % 100 + 1, b=int(YEAR[:4]) % 100 + 2)):
        YEAR, URL = f"{int(YEAR[:4]) + 1}-{int(YEAR[:4]) % 100 + 2}", url
    return YEAR[:4]


def scheduled(codes, part, now):
    """For pipeline/jobs.py."""
    main([*codes, "nyc"])


def main(names=(), out=US, us=US, folder=RAW):
    start = time.time()
    path = fetch(folder)
    with open("raw/us/counties.json") as f:
        counties = Counties(json.load(f))
    names = list(names) or sorted(os.path.basename(p)[:5] for p in glob.glob(f"{us}/?????.json.gz"))
    codes = {n: "36061" if n == "nyc" else n for n in names}
    # A county at a state line has those of the next state beside it, so all states are read.
    found = read(path)
    os.makedirs(out, exist_ok=True)
    here, sizes, none = {}, [], []
    for state in sorted(found):
        for c, list_ in touching(counties, simple(found.pop(state))).items():
            here.setdefault(c, []).extend(list_)
        print(f"{state}, {time.time() - start:.0f} s", flush=True)
    for name, code in codes.items():
        if code not in here:
            none.append(name)
            continue
        town = name == "nyc"
        with gzip.open(f"{TOWN}/index.json.gz" if town else f"{us}/{name}.json.gz") as f:
            origin = json.load(f)["origin"]
        file = f"{TOWN if out == US else out}/districts.json.gz" if town else f"{out}/{name}.districts.json.gz"
        sizes.append((tiles.write_json(file, of(here[code], Projection(*origin))), name, len(here[code])))
    sizes.sort()
    if sizes:
        print(f"{len(sizes)} files, {sum(s[0] for s in sizes) / 1e6:.1f} MB")
        print(f"half are under {sizes[len(sizes) // 2][0] / 1e3:.1f} KB, the largest are", sizes[-3:], "none:", none)
    return sizes


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("names", nargs="*")
    parser.add_argument("--out", default=US)
    args = parser.parse_args()
    with records.job("districts", newest=lambda _: YEAR[:4], real=args.out == US):
        main(**vars(args))
