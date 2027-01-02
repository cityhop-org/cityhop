"""Schools of every US county: python -m pipeline.us_schools [--out us] [nyc | county code ...]   (none: every finished county)

Public schools are the yearly list of the National Center for Education Statistics (NCES): name, level, grades, pupils, teachers, district
and position. Private schools are its survey of every second year, which about three in four of them answer. Writes
us/<code>.schools.json.gz, see docs/tile-format.md. Takes a few minutes, and keeps what it downloads in raw/us/schools/.

Whole-school figures only. The same files also count pupils by race, sex, religion and lunch money: those columns are never read.
There is no score and no test result in it, because no source has one that means the same in every state: see docs/tile-format.md."""

import argparse
import csv
import glob
import gzip
import io
import json
import os
import re
import time
import zipfile

import numpy as np

from . import nearby, records, sources, tiles
from .geo import Projection
from .sources import download

YEARS = {"public": "2025-26", "private": "2023-24"}
RAW, US, TOWN = "raw/us/schools", "us", "public-data/nyc"
CCD, NCES = "https://nces.ed.gov/ccd/Data/zip", "https://nces.ed.gov"
# A new year has new names: https://nces.ed.gov/ccd/files.asp, .../programs/edge/Geographic/SchoolLocations and .../surveys/pss/pssdata.asp
FILES = {
    "list": f"{CCD}/ccd_sch_029_2526_w_1a_072926.zip",
    "pupils": f"{CCD}/ccd_sch_052_2526_l_1a_072926.zip",
    "teachers": f"{CCD}/ccd_sch_059_2526_l_1a_072926.zip",
    "online": f"{CCD}/ccd_sch_129_2526_w_1a_072926.zip",
    "places": f"{NCES}/programs/edge/data/EDGE_GEOCODE_PUBLICSCH_2526.zip",
    "private": f"{NCES}/surveys/pss/zip/pss2324_pu_csv.zip",
}
PAUSE = 5  # seconds between two downloads

OPEN = {"Open", "New", "Reopened", "Added", "Changed Boundary/Agency"}  # the others are closed, or not open yet
LEVELS = ["", "prekindergarten", "elementary", "middle", "high", "secondary", "other", "ungraded", "adult education"]
MARKS = {"Special Education School": "s", "Career and Technical School": "t", "Alternative School": "a"}
ONLINE = {"Exclusively virtual", "Primarily virtual"}  # its position is an office, not a place to go to school
SANE = (1, 60)  # pupils per teacher. Outside this the teachers are nearly always counted at another school
TOTAL = "Derived - Education Unit Total minus Adult Education Count"  # the one row of a school that is not split by race or sex
# What the private survey calls its lowest and highest grade. 4 and 5 are in-between years, before kindergarten and first grade end
GRADES = {2: "PK", 3: "K", 4: "K", 5: "1"} | {n: str(n - 5) for n in range(6, 18)}

UPPER = set(
    "II III IV VI VII VIII IX XI XII ISD CISD CUSD USD CSD CCSD RSU MSAD ES HS MS PS IS JHS SHS SCHS KIPP IDEA STEM STEAM NYC DC"
    " PK DAEP JJAEP ALC CTE PCS LLC SST ESE AISD MISD UISD YES BASIS".split()
)
SMALL = {"of", "the", "and", "for", "at", "in", "on", "to", "with"}
SHORT = {
    "ST",
    "DR",
    "JR",
    "SR",
    "MT",
    "FT",
    "CTR",
    "SCH",
    "SCHL",
    "CTY",
    "MR",
    "MRS",
    "HTS",
    "PT",
    "TWP",
    "BLVD",
    "PKWY",
    "RD",
}


def tidy(name):
    """A name that is all capitals, written the normal way. Any other name stays as the school wrote it."""
    name = " ".join(name.replace(" ? ", " - ").split())
    if not name.isupper():
        return name

    def word(m):
        w, before = m[0], name[: m.start()]
        if before[-1:].isdigit():
            return w.lower() if w in ("ST", "ND", "RD", "TH") else w
        if w in UPPER or len(w) == 1 or not re.search("[AEIOUY]", w) and len(w) < 6 and w not in SHORT:
            return w
        if w.lower() in SMALL and before.strip():
            return w.lower()
        if re.match("MC[A-Z]{3}", w):
            return "Mc" + w[2:].capitalize()
        first, *rest = w.split("'")
        return "'".join([first.capitalize(), *(r.capitalize() if len(r) > 2 else r.lower() for r in rest)])

    return re.sub("[A-Z]+(?:'[A-Z]+)*", word, name)


def grades(low, high):
    """'K-5', or one grade, or '' when it has none or does not say."""
    low, high = (str(g).lstrip("0").replace("KG", "K") for g in (low, high))
    fine = re.compile(r"PK|K|\d+")
    if not (fine.fullmatch(low) and fine.fullmatch(high)):
        return ""
    return low if low == high else f"{low}-{high}"


def ratio(pupils, teachers):
    """Pupils for each teacher, or None when one is missing or the two do not belong together."""
    each = pupils / teachers if pupils and teachers else 0
    return round(each, 1) if SANE[0] <= each <= SANE[1] else None


def kept(folder, name):
    return f"{folder}/{os.path.basename(FILES[name])}"


def table(path, only=None):
    """The rows of a zipped table. only: read just the lines that hold this text, without looking into the others."""
    with zipfile.ZipFile(path) as z:
        name = next(n for n in z.namelist() if n.lower().endswith(".csv"))
        with z.open(name) as f:
            lines = io.TextIOWrapper(f, "utf-8", "replace", newline="")
            if only:
                lines = (line for n, line in enumerate(lines) if not n or only in line)
            yield from csv.DictReader(lines)


def positions(path):
    """{school: (lat, lon, county)}. Counted from the end of the line, because some schools have the separator in their name."""
    with zipfile.ZipFile(path) as z:
        text = z.read(next(n for n in z.namelist() if n.lower().endswith(".txt"))).decode("utf-8", "replace")
    rows = (line.split("|") for line in text.splitlines() if line)
    return {r[0]: (float(r[-11]), float(r[-10]), r[-14]) for r in rows}


def public(folder):
    """Every public school that is open: {id, name, level, grades, pupils, ratio, marks, district, lat, lon, county}."""
    where = positions(kept(folder, "places"))
    pupils = {
        r["NCESSCH"]: int(r["STUDENT_COUNT"])
        for r in table(kept(folder, "pupils"), only=TOTAL)
        if r["STUDENT_COUNT"] and r["TOTAL_INDICATOR"] == TOTAL
    }
    teachers = {r["NCESSCH"]: float(r["TEACHERS"]) for r in table(kept(folder, "teachers")) if r["TEACHERS"]}
    online = {r["NCESSCH"] for r in table(kept(folder, "online")) if r["VIRTUAL_TEXT"] in ONLINE}
    out = []
    for r in table(kept(folder, "list")):
        key = r["NCESSCH"]
        if r["UPDATED_STATUS_TEXT"] not in OPEN or key not in where:
            continue
        level, (lat, lon, county) = r["LEVEL"].lower(), where[key]
        marks = ("c" if r["CHARTER_TEXT"] == "Yes" else "") + ("v" if key in online else "")
        out.append(
            {
                "id": key,
                "name": tidy(r["SCH_NAME"]),
                "level": level if level in LEVELS else "",
                "grades": grades(r["GSLO"], r["GSHI"]),
                # A school with 0 pupils is open, but they are counted at the school they come from
                "pupils": pupils.get(key) or None,
                "ratio": ratio(pupils.get(key), teachers.get(key)),
                "marks": marks + MARKS.get(r["SCH_TYPE_TEXT"], ""),
                "district": (r["LEAID"], tidy(r["LEA_NAME"])),
                "lat": lat,
                "lon": lon,
                "county": county,
                "state": r["ST"],
            }
        )
    return out


def private(folder):
    """Private schools that answered the survey. Without those in somebody's home, and without day care that ends at kindergarten."""
    out = []
    for r in table(kept(folder, "private")):
        low, high = int(r["LOGR2024"]), int(r["HIGR2024"])
        if r["P425"] != "2" or 1 < high < 6 or not r["LATITUDE24"]:
            continue
        span = grades(GRADES.get(low, ""), GRADES.get(high, ""))
        pupils = (
            int(r["P305"]) if r["P305"] and r["F_P305"] == "0" else None
        )  # F: a number filled in for a missing answer
        each = float(r["STTCH_RT"]) if pupils and r["STTCH_RT"] else 0
        level = {"1": "elementary", "2": "high" if low >= 14 else "secondary"}.get(r["LEVEL"], "other")
        out.append(
            {
                "id": r["PPIN"],
                "name": tidy(r["PINST"]),
                "level": "ungraded" if high == 1 else level,
                "grades": span,
                "pupils": pupils,
                "ratio": round(each, 1) if SANE[0] <= each <= SANE[1] else None,
                "marks": "p" + {"4": "s", "5": "t"}.get(r["P415"], ""),
                "district": None,
                "lat": float(r["LATITUDE24"]),
                "lon": float(r["LONGITUDE24"]),
                "county": r["PSTANSI"] + r["PCNTY"],
                "state": r["PSTABB"],
            }
        )
    return out


def group(s):
    """Of which kind of school the nearest across the county's border matter. None: only its own county lists it."""
    if "v" in s["marks"]:
        return None
    if "p" in s["marks"]:
        return "private"
    return {"secondary": "high"}.get(s["level"], s["level"]) if s["level"] in LEVELS[2:6] else None


class Schools:
    """All schools, and the county each one stands in."""

    def __init__(self, schools, counties):
        self.schools = schools
        found = {k: [] for k in ("elementary", "middle", "high", "private", "rest")}
        for n, s in enumerate(schools):
            found[group(s) or "rest"].append((s["lon"], s["lat"], n, None))
        self.places = nearby.Places(found, counties)
        self.lost = []  # in no county at all
        for kind, codes in self.places.code.items():
            for i in np.flatnonzero(codes == ""):  # on a pier or just off a simplified coast: believe the source
                s = schools[found[kind][i][2]]
                if s["county"] in counties:
                    codes[i] = s["county"]
                else:
                    self.lost.append(s)

    def of(self, code, projection):
        """The file of one county."""
        rows, districts = [], {}
        for kind, found in self.places.of(code, projection, "")["kinds"].items():
            for x, y, n, *other in found:
                if kind != "rest" or not other:
                    rows.append((x, y, self.schools[n], other))
        for key in sorted({s["district"] for _, _, s, _ in rows if s["district"]}):
            districts[key] = len(districts)
        rows = [
            [
                x,
                y,
                s["name"],
                LEVELS.index(s["level"]),
                s["grades"],
                s["pupils"],
                s["ratio"],
                s["marks"],
                districts.get(s["district"]),
                s["id"][7:] if s["district"] else s["id"],  # the rest of a public one is the code of its district
                *other,
            ]
            for x, y, s, other in rows
        ]
        return {
            "source": "National Center for Education Statistics",
            "url": "https://nces.ed.gov/ccd/schoolsearch/",
            "licence": "US government, public domain",
            "years": YEARS,
            "levels": LEVELS,
            "districts": [list(d) for d in districts],
            "schools": sorted(rows, key=lambda r: (r[0], r[1], r[2], r[9])),
        }


def fetch(folder=RAW):
    """Downloads what is missing, one file at a time. About 260 MB."""
    os.makedirs(folder, exist_ok=True)
    for name, url in FILES.items():
        path = kept(folder, name)
        if not os.path.exists(path):
            print("downloading", url, flush=True)
            data = download(url, timeout=300)
            zipfile.ZipFile(io.BytesIO(data)).close()  # refuse an error page
            with open(path + ".part", "wb") as f:
                f.write(data)
            os.replace(path + ".part", path)
            time.sleep(PAUSE)


def edition():
    """The year in which the school year of these files began. Stops when a newer list is out: the names of the files hold the day on which
    each was made, and the private survey names its columns after the year, so somebody has to write the new ones down here."""
    a, b = int(YEARS["public"][2:4]) + 1, int(YEARS["private"][2:4]) + 2
    later = [
        f"{NCES}/programs/edge/data/EDGE_GEOCODE_PUBLICSCH_{a}{a + 1}.zip",
        f"{NCES}/surveys/pss/zip/pss{b}{b + 1}_pu_csv.zip",
    ]
    if out := [url for url in later if sources.exists(url)]:
        raise records.Trouble(records.NEWER, f"Newer files are out: {', '.join(out)}. Change YEARS and FILES")
    return YEARS["public"][:4]


def scheduled(codes, part, now):
    """For pipeline/jobs.py."""
    main([*codes, "nyc"])


def main(names=(), out=US, us=US, folder=RAW):
    start = time.time()
    fetch(folder)
    with open("raw/us/counties.json") as f:
        counties = json.load(f)
    schools = Schools(public(folder) + private(folder), counties)
    print(
        f"{len(schools.schools)} schools, {len(schools.lost)} outside every county, {time.time() - start:.0f} s",
        flush=True,
    )
    names, total = list(names) or sorted(os.path.basename(p)[:5] for p in glob.glob(f"{us}/?????.json.gz")), []
    os.makedirs(out, exist_ok=True)
    for n, name in enumerate(names, 1):
        town = name == "nyc"
        with gzip.open(f"{TOWN}/index.json.gz" if town else f"{us}/{name}.json.gz") as f:
            origin = json.load(f)["origin"]
        data = schools.of("36061" if town else name, Projection(*origin))
        path = f"{TOWN if out == US else out}/schools.json.gz" if town else f"{out}/{name}.schools.json.gz"
        total.append(tiles.write_json(path, data))
        if len(names) < 20 or n % 500 == 0 or n == len(names):
            size = f"{total[-1] / 1e3:.1f} KB; {sum(total) / 1e6:.1f} MB in all"
            print(f"{n} of {len(names)}: {name}, {size}, {time.time() - start:.0f} s", flush=True)
    return schools


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("names", nargs="*")
    parser.add_argument("--out", default=US)
    args = parser.parse_args()
    with records.job("schools", newest=lambda _: YEARS["public"][:4], real=args.out == US):
        main(**vars(args))
