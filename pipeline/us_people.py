"""Who lives around a home, roughly: python -m pipeline.us_people [--out us] [--go-on] [nyc | county code ...]   (none: every finished county)

Own or rent, ages, households, how long people stay, income and the way to work, from the American Community Survey of the US Census, as
five-year averages. By census tract, which is about 4,000 people, and never for one home. Writes us/<code>.people.json.gz, and race and
ethnicity by themselves in us/<code>.ethnicity.json.gz, which the game only asks for when somebody turned that on. See docs/around-here.md.
Keeps the downloads, 900 MB, in raw/us/people/<year>/.

Every number comes with the margin of error of the Census. Where that is too wide the file holds nothing, so nobody can show it."""

import argparse
import collections
import glob
import gzip
import io
import json
import os
import time
import zipfile

import numpy as np
import shapefile

from . import records, sources, tiles
from .geo import Projection
from .minimap import line
from .sources import download
from .us_districts import simplify, surface

YEAR = 2024  # the last of five. A newer one: https://www.census.gov/programs-surveys/acs/news/data-releases.html
TABLES = "https://www2.census.gov/programs-surveys/acs/summary_file/{y}/table-based-SF/data/5YRData/acsdt5y{y}-{t}.dat"
TRACTS = "https://www2.census.gov/geo/tiger/GENZ{y}/shp/cb_{y}_us_tract_500k.zip"
LABELS = "https://www2.census.gov/programs-surveys/acs/summary_file/{y}/table-based-SF/documentation/ACS{y}5YR_Table_Shells.txt"
RAW, US, TOWN = "raw/us/people", "us", "public-data/nyc"
NEW_YORK = ("36061", "36005", "36047", "36081", "36085")
# What these columns have to be called, or the years on the card would be wrong: the Census moves them on now and then.
CALLED = {
    "B25038_003": "Moved in 2023 or later",
    "B25038_004": "Moved in 2020 to 2022",
    "B25038_005": "Moved in 2010 to 2019",
    "B25038_006": "Moved in 2000 to 2009",
    "B25034_002": "Built 2020 or later",
    "B25034_004": "Built 2000 to 2009",
    "B25034_005": "Built 1990 to 1999",
    "B25034_008": "Built 1960 to 1969",
    "B25034_009": "Built 1950 to 1959",
    "B11012_003": "With children of the householder under 18 years",
    "B08301_021": "Worked from home",
    "B03002_012": "Hispanic or Latino:",
}
ERROR = 5  # metres that a border may move when it is made simpler
SPECK = 2000  # square metres
CREDIT = {
    "source": "US Census Bureau, American Community Survey",
    "url": "https://www.census.gov/programs-surveys/acs",
    "licence": "US government, public domain",
}

# What is too unsure to show. The margins of the Census are for 90 in 100 cases, and the standard error is the margin / 1.645. The Census
# calls its key numbers for tracts good enough when that error is at most 30% of the number, see docs/around-here.md.
SURE = 1.645
MOST = 0.3  # of the number itself: dollars, people, people in a home
POINTS = 15  # of a hundred: shares
SPAN = 10  # years: ages, and the years of a median
# As the Census writes a margin: a median at the open end of its scale, and a number it takes from its own count of people, which is exact here.
OPEN, EXACT = -333333333, -555555555

# Men and women of some ages: the columns of the women are 24 after those of the men.
ages = lambda first, last: [n + k for k in (0, 24) for n in range(first, last + 1)]
SHARES = {
    "own": ("b25003", [2]),
    "under18": ("b01001", ages(3, 6)),
    "to34": ("b01001", ages(7, 12)),
    "to64": ("b01001", ages(13, 19)),
    "over65": ("b01001", ages(20, 25)),
    "alone": ("b11012", [9, 14]),
    "family": ("b11012", [3, 6]),  # a couple, married or not, with children of their own
    "couple": ("b11012", [4, 7]),
    "parent": ("b11012", [10, 15]),
    "others": ("b11012", [11, 12, 16, 17]),
    "since2020": ("b25038", [3, 4, 10, 11]),
    "since2010": ("b25038", [5, 12]),
    "before2010": ("b25038", [6, 7, 8, 13, 14, 15]),
    "built2000": ("b25034", [2, 3, 4]),
    "built1960": ("b25034", [5, 6, 7, 8]),
    "older": ("b25034", [9, 10, 11]),
    "car": ("b08301", [2]),
    "transit": ("b08301", [10]),
    "foot": ("b08301", [18, 19]),
    "home": ("b08301", [21]),
    "ways": ("b08301", [16, 17, 20]),
}  # name: table, the columns to add up. The first column is what they are a share of
MEDIANS = {
    "people": ("b01001", 1, MOST),
    "age": ("b01002", 10, None),
    "size": ("b25010", 10, MOST),
    "moved": ("b25039", 1, None),
    "built": ("b25035", 1, None),
    "income": ("b19013", 0.01, MOST),
    "rent": ("b25071", 1, MOST),
}  # name: table, how many of our steps are in one of theirs, and how unsure it may be. None: SPAN
# In the words and in the order of the Census, table B03002.
ETHNICITY = {
    "white": ("b03002", [3]),
    "black": ("b03002", [4]),
    "native": ("b03002", [5]),
    "asian": ("b03002", [6]),
    "pacific": ("b03002", [7]),
    "other": ("b03002", [8]),
    "two": ("b03002", [9]),
    "hispanic": ("b03002", [12]),
}


def years(year=YEAR):
    return f"{year - 4} to {year}"


def read(path):
    """{code: numbers} of the counties and tracts of one table: estimate, margin, estimate, margin, ... What is missing is nan."""
    out = {}
    with open(path) as f:
        next(f)
        for row in f:
            if row.startswith(("0500000US", "1400000US")):
                place, *values = row.rstrip("\n").split("|")
                out[place[9:]] = np.array([float(v) if v not in ("", ".") else np.nan for v in values])
    return out


def same_labels(path):
    """Stops when a column means something else than it did."""
    with open(path, encoding="utf-8") as f:
        rows = [r.rstrip("\n").split("|") for r in f]
    found = {r[3]: r[4] for r in rows if len(r) > 4}
    if moved := [f"{k} is {found.get(k)!r}, not {v!r}" for k, v in CALLED.items() if found.get(k) != v]:
        raise records.Trouble(records.NEWER, "The Census changed its columns: " + "; ".join(moved))


def total(row, columns):
    """The sum of some columns and its margin. Of those that are zero only the widest margin counts, as the Census advises."""
    at = 2 * (np.array(columns) - 1)
    numbers, margins = row[at], np.maximum(row[at + 1], 0)
    empty = margins[numbers == 0].max(initial=0)
    return numbers.sum(), float(np.hypot(np.sqrt((margins[numbers != 0] ** 2).sum()), empty))


def share(row, columns):
    """[percent, margin in points], or None where that is too unsure."""
    if row is None or not row[0] > 0:
        return None
    (part, a), (whole, b) = total(row, columns), total(row, [1])
    p = part / whole
    under = a * a - p * p * b * b
    margin = np.sqrt(under if under >= 0 else a * a + p * p * b * b) / whole * 100
    return [round(100 * p), round(margin)] if margin <= POINTS else None


def median(row, steps, most):
    """[number, margin] in our steps. The margin is None at the open end of the scale, such as an income over $250,000."""
    if row is None or not row[0] > 0 or not (row[1] >= 0 or row[1] in (OPEN, EXACT)):
        return None
    number, margin = row[0], 0 if row[1] == EXACT else row[1]
    if margin == OPEN:
        return [round(number * steps), None]
    if margin > (SPAN if most is None else most * SURE * number):
        return None
    return [round(number * steps), round(margin * steps)]


def columns(tables, places, shares, medians=()):
    """The numbers of some places, one list for each kind, and their margins."""
    found = {k: [median(tables[t].get(c), n, most) for c in places] for k, (t, n, most) in dict(medians).items()}
    found |= {k: [share(tables[t].get(c), at) for c in places] for k, (t, at) in shares.items()}
    values = {k: [v and v[0] for v in all_] for k, all_ in found.items()}
    return {"values": values, "margins": {k: [v and v[1] for v in all_] for k, all_ in found.items()}}


def outlines(path):
    """{county: {tract: (hectares of land, rings)}}, simpler, and still shared point for point by neighbours."""
    with zipfile.ZipFile(path) as z:
        parts = {
            n.rsplit(".", 1)[1]: io.BytesIO(z.read(n)) for n in z.namelist() if n.endswith((".shp", ".dbf", ".shx"))
        }
    states = collections.defaultdict(list)
    for item in shapefile.Reader(**parts).iterShapeRecords():
        points, starts = np.array(item.shape.points)[:, :2], [*item.shape.parts, len(item.shape.points)]
        rings = [points[i:j] for i, j in zip(starts, starts[1:])]
        code = item.record["GEOID"]
        states[code[:2]].append(
            (code, round(item.record["ALAND"] / 1e4), [r for r in rings if len(r) > 3 and surface(r) > SPECK])
        )
    out = collections.defaultdict(dict)
    for tracts in states.values():
        done = iter(simplify([r for _, _, rings in tracts for r in rings], ERROR))
        for code, land, rings in tracts:
            out[code[:5]][code] = (land, [r for r in (next(done) for _ in rings) if len(r) > 3])
    return out


def of(tables, names, tracts, projection, year=YEAR):
    """The two files of one county, or of a town that lies in several. names: {code of a county: its name}."""
    codes = sorted(c for c in tracts if tracts[c][1] and c in tables["b01001"])
    places = [*names, *codes]
    about = {**CREDIT, "years": years(year), "places": places}
    local = lambda ring: [projection.to_local(lat, lon) for lon, lat in ring]
    return {
        **about,
        "names": list(names.values()),
        "land": [tracts[c][0] for c in codes],
        **columns(tables, places, SHARES, MEDIANS),
        "rings": [[line(local(r)) for r in tracts[c][1]] for c in codes],
    }, {**about, **columns(tables, places, ETHNICITY)}


def near(tracts, projection, box):
    """Those that reach into a box of metres."""
    out = {}
    for code, (land, rings) in tracts.items():
        points = np.array([projection.to_local(lat, lon) for r in rings for lon, lat in r]).reshape(-1, 2)
        if len(points) and (points.max(0) >= box[:2]).all() and (points.min(0) <= box[2:]).all():
            out[code] = (land, rings)
    return out


def fetch(year=YEAR, folder=RAW):
    """Downloads what is missing, one file after the other. {table: path}, and the path of the outlines."""
    folder = f"{folder}/{year}"
    os.makedirs(folder, exist_ok=True)
    names = sorted({t for t, *_ in [*SHARES.values(), *MEDIANS.values(), *ETHNICITY.values()]})
    want = {
        "labels": (f"{folder}/shells.txt", LABELS.format(y=year))
    }  # first, and looked at before the large ones come
    want |= {t: (f"{folder}/{t}.dat", TABLES.format(y=year, t=t)) for t in names}
    want["tracts"] = (f"{folder}/tracts.zip", TRACTS.format(y=year))
    for name, (path, url) in want.items():
        if not os.path.exists(path):
            print("downloading", url, flush=True)
            with open(path + ".part", "wb") as f:
                f.write(download(url, timeout=900))
            os.replace(path + ".part", path)
        if name == "labels":
            same_labels(path)
    return {t: want[t][0] for t in names}, want["tracts"][0]


def town_box(index):
    """The metres that New York's own map covers."""
    at = np.array([[int(v) for v in k.split("_")] for k in index["tiles"]])
    return [*(at.min(0) * tiles.TILE), *((at.max(0) + 1) * tiles.TILE)]


def edition():
    """The last of the five years of the newest tables that are out. From then on this program uses those. same_labels() stops it when a
    column means something else in them."""
    global YEAR
    while sources.exists(TABLES.format(y=YEAR + 1, t="b25003")) and sources.exists(TRACTS.format(y=YEAR + 1)):
        YEAR += 1
    return str(YEAR)


def scheduled(codes, part, now):
    """For pipeline/jobs.py."""
    main([*codes, "nyc"])


def main(names=(), out=US, us=US, folder=RAW, go_on=False):
    start = time.time()
    with open("raw/us/counties.json") as f:
        known = {c: v["name"] for c, v in json.load(f).items()}
    names = list(names) or sorted(os.path.basename(p)[:5] for p in glob.glob(f"{us}/?????.json.gz"))
    if go_on:
        names = [n for n in names if not os.path.exists(f"{out}/{n}.ethnicity.json.gz")]
    paths, shapes = fetch(YEAR, folder)
    tables = {t: read(p) for t, p in paths.items()}
    print(f"read {len(tables)} tables, {time.time() - start:.0f} s", flush=True)
    found = outlines(shapes)
    print(f"made the borders simpler, {time.time() - start:.0f} s", flush=True)
    os.makedirs(out, exist_ok=True)
    sizes, none, unsure = [], [], collections.Counter()
    for name in names:
        town = name == "nyc"
        with gzip.open(f"{TOWN}/index.json.gz" if town else f"{us}/{name}.json.gz") as f:
            index = json.load(f)
        projection = Projection(*index["origin"])
        codes = NEW_YORK if town else (name,)
        tracts = {k: v for c in codes for k, v in found.get(c, {}).items()}
        if town:
            tracts = near(tracts, projection, town_box(index))
            codes = [c for c in codes if any(k.startswith(c) for k in tracts)]
        if not tracts:
            none.append(name)
            continue
        files = of(tables, {c: known[c] for c in codes}, tracts, projection, YEAR)
        for kind, d in zip(("people", "ethnicity"), files):
            path = f"{TOWN if out == US else out}/{kind}.json.gz" if town else f"{out}/{name}.{kind}.json.gz"
            sizes.append((tiles.write_json(path, d), name, kind))
        unsure["areas"] += len(files[0]["rings"])
        for d in files:
            for k, v in d["values"].items():
                unsure[k] += v[len(codes) :].count(None)
    for kind in ("people", "ethnicity"):
        some = sorted(s for s in sizes if s[2] == kind)
        if some:
            print(f"{len(some)} files of {kind}, {sum(s[0] for s in some) / 1e6:.1f} MB", end=", ")
            print(f"half are under {some[len(some) // 2][0] / 1e3:.1f} KB, the largest are", some[-3:])
    areas = unsure.pop("areas", 0)
    print(f"{areas} areas. Not known in so many of 100:", {k: round(100 * n / areas, 1) for k, n in unsure.items()})
    print("without a file:", none, f"{time.time() - start:.0f} s")
    return sizes


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("names", nargs="*")
    parser.add_argument("--out", default=US)
    parser.add_argument("--us", default=US, help="where the maps of the counties are")
    parser.add_argument("--go-on", action="store_true", help="leave the files that are there")
    args = parser.parse_args()
    with records.job("people", newest=lambda _: str(YEAR), real=args.out == US):
        main(**vars(args))
