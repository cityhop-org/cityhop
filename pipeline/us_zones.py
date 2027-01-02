"""School zones, which school an address belongs to: python -m pipeline.us_zones <source> [--out us]   (none: every source)

There is no current map of them for the whole country, so sources/zones/<name>.json names a state, a city or a district that publishes its own
and lets anyone reuse it. Each run asks the publisher whether its terms are still the same. Writes <out>/<code>.zones.json.gz, see
docs/tile-format.md and docs/school-zones.md. Downloads stay in raw/us/zones/.

A zone names its school. The list of schools (pipeline/us_schools.py) says where that one stands, when exactly one fits the name."""

import argparse
import collections
import glob
import gzip
import json
import os
import re
import sys
import time
import urllib.request

import numpy as np

from . import facts, records, tiles, us_districts
from .around import Counties, inside
from .geo import Projection
from .minimap import line
from .openaddresses import AGENT, ask
from .sources import download
from .us_districts import ERROR, SPECK, simplify, surface, touching
from .us_schools import tidy

RAW, US, SOURCES, TOWN = "raw/us/zones", "us", "sources/zones", "public-data/nyc"
NEED = {"name", "url", "licence", "licence_url", "says", "year", "kind", "layers", "note", "added_by"}
READERS = ("arcgis", "socrata")
LEVELS = ("Elementary", "Middle", "High")
USUAL = [(1, 5), (6, 8), (9, 12)]  # grades that a school of each level has at least one of
BOROUGHS = {
    "M": "36061",
    "X": "36005",
    "K": "36047",
    "Q": "36081",
    "R": "36085",
}  # the letter in a New York school's number
CHOICE = re.compile(r"choice|no zoned school", re.IGNORECASE)
# Words that say what kind of school it is and not which one.
PLAIN = set(
    "elementary elem el school sch schools es hs ms middle mid high intermediate inter junior jr senior sr".split()
)
PLAIN |= set("secondary sec primary public the of and for at ps is jhs".split())
# Some of them say which grades. Two that are not the same must be in ALIKE to mean one school.
KINDS = {w: kind for kind, words in {
    "primary": "primary",
    "elementary": "elementary elem el es",
    "intermediate": "intermediate inter",
    "middle": "middle mid ms",
    "junior": "junior jr jhs",
    "high": "high senior sr hs",
    "secondary": "secondary sec",
}.items() for w in words.split()}  # fmt: skip
ALIKE = {"primary elementary", "intermediate middle", "intermediate junior", "middle junior", "middle secondary", "junior secondary", "high secondary"}  # fmt: skip
ON_LEVEL = [{"primary", "elementary", "intermediate"}, {"intermediate", "middle", "junior", "secondary"}, {"high", "secondary"}]  # fmt: skip
PLAINLY = [{"primary", "elementary"}, {"middle", "junior"}, {"high"}]
# A zone called King is not for King David Kalakaua Middle School: of a name that is only such a word, nothing may be left over.
TITLES = set(
    "king queen prince princess governor president mayor general admiral saint st new north south east west le la lake".split()
)
NEAR = 2500  # metres from its zone within which a school of that name is believed
# Large districts have parts far from a school: 77 km in northern Minnesota. Beyond FAR we say so, and beyond TOO_FAR it is a mistake.
FAR, TOO_FAR = 25_000, 100_000  # metres
# Words that say nothing about which district it is. The list of schools writes them in other ways than the publishers of zones.
OFFICE = set("public school schools district dist schl area community the of".split())


def check(s, path="source"):
    """Refuse a source whose terms are not written down."""
    if missing := NEED - set(s):
        raise ValueError(f"{path}: missing {', '.join(sorted(missing))}")
    if (
        s["licence"] not in (*facts.LICENCES, "CC BY-SA")
        or not s["licence_url"].startswith("https://")
        or not s["says"].strip()
    ):
        raise ValueError(f"{path}: needs a licence that lets anyone reuse it, a link to it, and the source's own words")
    if s["kind"] not in READERS:
        raise ValueError(f"{path}: kind must be {' or '.join(READERS)}")
    if not re.fullmatch(r"20\d\d-\d\d", s["year"]) or int(s["year"][2:4]) + 1 != int(s["year"][5:]):
        raise ValueError(f"{path}: year must be a school year, such as 2026-27")
    if bool(s.get("counties")) == bool(s.get("states")):
        raise ValueError(f"{path}: needs counties or states")
    asked = [c for at in s["layers"] for c in columns(at)]
    if bad := [c for c in asked if facts.NAMES.search(c)]:
        raise ValueError(f"{path}: columns about people are not allowed: {', '.join(bad)}")


def columns(at):
    """The names of the columns of a layer to ask for."""
    found = [
        v for z in at["zones"] for k in ("name", "number", "label", "choice", "grades", "where") if (v := z.get(k))
    ]
    return list(dict.fromkeys(c for v in found for c in ([v] if isinstance(v, str) else v)))


def whole(at, names):
    """The rows of an ArcGIS layer with every point of their borders, or neighbours would no longer share them."""
    about = ask(at["address"])
    size, ids = min(about.get("maxRecordCount") or 1000, 200), facts.numbers(at, about)
    for start in range(0, len(ids), size):
        time.sleep(facts.PAUSE)
        some = ",".join(map(str, ids[start : start + size]))
        rows = ask(f"{at['address']}/query", objectIds=some, outFields=",".join(names), outSR=4326, geometryPrecision=7)
        yield [{**f["attributes"], "rings": (f.get("geometry") or {}).get("rings")} for f in rows["features"]]


def rows_of(s, at, folder):
    """Every row of a layer, kept once all of it is there. Kept rows that lack a column we want by now are fetched again."""
    path = f"{folder}/{re.sub(r'[^A-Za-z0-9]+', '-', at['address'].split('//')[1])[-80:]}.json.gz"
    names = columns(at) + ([at["shape"]] if "shape" in at else [])
    if os.path.exists(path):
        with gzip.open(path) as f:
            data = json.load(f)
        if data.get("columns") == names:
            return data
    says, read = facts.READERS[s["kind"]]
    said, changed = says(at)
    if "terms_at" in s:
        page = download(urllib.request.Request(s["terms_at"], headers=AGENT), timeout=60)
        said = facts.words(page.decode("utf-8", "replace"))
    if s["says"].lower() not in said.lower():
        raise RuntimeError(f"{s['name']}: the source no longer says {s['says']!r} about its terms but {said[:300]!r}")
    rows = [r for page in (whole if s["kind"] == "arcgis" else read)(at, names) for r in page]
    os.makedirs(folder, exist_ok=True)
    data = {"changed": changed, "columns": names, "rows": rows}
    tiles.write_json(path, data)
    return data


def span(text):
    """'K, 1, 2, 3' is ('K', '3'). Also of two values in a list, and of 'K-4'."""
    words = [str(w) for w in text] if isinstance(text, list) else re.split(r"[,\s-]+", str(text or ""))
    found = [w.strip().lstrip("0").upper().replace("KG", "K") for w in words if w and str(w).strip()]
    found = [w for w in found if re.fullmatch(r"PK|K|\d{1,2}", w)]
    return (found[0], found[-1]) if found else ("", "")


def grades(text):
    low, high = span(text)
    return low if low == high else f"{low}-{high}"


def turned(name):
    """'Harris, C. W' is C. W Harris."""
    last, _, first = name.partition(", ")
    return f"{first} {last}" if first else last


def named(row, z):
    """[(name, number, grades), ...] of the schools of one zone. None when it is no zone, [] when families choose."""
    get = lambda k: [row.get(c) for c in z[k]] if isinstance(z.get(k), list) else row.get(z.get(k, ""))
    if "number" in z:  # New York: '19K938,19K159' with the label '938 (K-4), 159 (5)'
        numbers = [n.strip() for n in str(get("number") or "").split(",") if n.strip()]
        if not numbers:
            return [] if CHOICE.search(str(get("choice") or "")) else None
        said = {int(n): g for n, g in re.findall(r"(\d+)\s*\(([^)]*)\)", str(get("label") or ""))}
        return [
            ("", n, grades(said.get(int(n[3:]), ""))) for n in numbers if re.fullmatch(r"\d\d[MXKQR]\d{3}", n)
        ] or None
    name = str(get("name") or "").strip()
    if not name:
        return None
    if "skip" in z and re.search(z["skip"], name):
        return None
    parts = re.split(z["many"], name) if "many" in z else [name]
    return [(turned(tidy(p.strip())), "", grades(get("grades"))) for p in parts if p.strip()]


def called(z, level, name, number):
    """What a school is called that is not in the list. 'Primary' says nothing without its district, which z["where"] has where the source does."""
    if number:
        return f"{('PS', 'IS', 'School')[level]} {int(number[3:])}"
    return f"{name}, {z['where']}" if z.get("where") else name


def key(name):
    """The words of a name that say which school it is. 'W. E. Cundiff' and 'W E Cundiff' are the same."""
    words = re.findall(r"[a-z0-9]+", name.lower().replace("'", "").replace(".", ""))
    joined = re.sub(r"\b([a-z]) (?=[a-z]\b)", r"\1", " ".join(words)).split()
    return [w.lstrip("0") or w for w in joined if w not in PLAIN]


def kinds(name):
    """What a name says about the grades: 'Cambridge Primary' is {primary}, 'South Junior High' {junior}, 'Fairmont Jr./Sr. High' both."""
    words = re.findall(r"[a-z0-9]+", name.lower())
    found = {KINDS[w] for w in words if w in KINDS}
    return found - {"high"} if "junior" in found and not {"senior", "sr"} & set(words) else found


def alike(one, other):
    """Whether what two names say can be true of one school. One that says nothing is no contradiction."""
    return not one or not other or any(a == b or {f"{a} {b}", f"{b} {a}"} & ALIKE for a in one for b in other)


def office(name):
    """The words that say which district it is: 'Detroit Lakes Public School Dist.' and '... District' are the same."""
    return frozenset(re.findall(r"[a-z0-9]+", name.lower())) - OFFICE


def years(text):
    """(-1, 8) for 'PK-8', None when it does not say."""
    low, high = (-1 if g == "PK" else 0 if g == "K" else int(g) if g else None for g in span(text))
    return None if low is None else (low, high)


def away(lonlat, rings):
    """How far a spot is from a zone, in metres, about. 0 inside it."""
    if inside(np.array([lonlat]), rings)[0]:
        return 0
    scale = us_districts.DEGREE * np.array([np.cos(np.radians(lonlat[1])), 1])
    p = np.array([lonlat]) * scale
    return min(us_districts.distances(p, a, b)[0] for r in rings for a, b in zip(r[:-1] * scale, r[1:] * scale))


class Schools:
    """The public schools of some counties, {code: (the list, its projection)}, to find the one that a zone means."""

    def __init__(self, counties, districts=()):
        """districts: the names of those that have zones of their own in this source."""
        self.districts = {office(d) for d in districts if d}
        # Without those online and for special groups, for no address belongs to them, and without those that stand in another county.
        self.all = []
        for code, (data, projection) in counties.items():
            for x in data["schools"]:
                if x[8] is None or set(x[7]) & set("pcvsa") or len(x) > 10:
                    continue
                lat, lon = projection.to_latlon(x[0], x[1])
                own = office(data["districts"][x[8]][1]) if "districts" in data else frozenset()
                self.all.append(
                    {"name": x[2], "grades": x[4], "at": (lon, lat), "county": code, "key": key(x[2]), "district": own}
                )

    def find(self, name, number, level, taught, rings, where=""):
        """The one school that fits, or None when there is none or two are equally good. where: the district of the zone. A school of another
        district that has zones itself is not meant. Some schools are listed under an office that several districts share, so a name we don't
        know is no reason to refuse one."""
        home = office(where)
        want = [str(int(number[3:]))] if number else key(name)
        if not want:
            return None
        loose = not set(want) <= TITLES and any(len(w) > 2 for w in want)
        low, high = years(taught) or USUAL[level]
        found = []
        for s in self.all:
            span_ = years(s["grades"])
            if home and s["district"] != home and s["district"] in self.districts:
                continue
            if not span_ or span_[0] > USUAL[level][1] or span_[1] < USUAL[level][0]:
                continue
            # its name is that of another level, and it shares only one of several grades with the zone
            off = thin = False
            if not number:
                if not alike(kinds(name), kinds(s["name"])):
                    continue
                off = bool(kinds(s["name"])) and not kinds(s["name"]) & ON_LEVEL[level]
                both = min(high, span_[1]) - max(low if taught or level else 0, span_[0]) + 1  # kindergarten counts
                thin = both < min(2, high - low + 1, span_[1] - span_[0] + 1)
                if off and thin:
                    continue
            if number:
                fits = s["county"] == BOROUGHS[number[2]] and s["key"][:1] == want
            else:
                fits = set(want) <= set(s["key"]) if loose else want == s["key"]
            if fits and (number or away(s["at"], rings) <= NEAR):
                more = len(s["key"]) - len(want) if not number else 0
                # Of two that fit, such as a primary and an intermediate school, only grades the source itself gives can decide.
                closer = abs(span_[0] - low) + abs(span_[1] - high) if taught or number else 0
                found.append((more, off, closer, thin, s))
        found.sort(key=lambda f: f[:4])
        if not found or len(found) > 1 and found[0][:4] == found[1][:4]:
            return None
        # One has grade 6 and another the rest: then only one that is called a middle school or a junior high is meant.
        split = any(f[3] for f in found if f[0] == found[0][0]) and len(found) > 1
        if split and (found[0][3] or not kinds(found[0][4]["name"]) & PLAINLY[level]):
            return None
        return found[0][4]


def schools_of(codes, us, districts=()):
    """Those lists that are here, each with its projection."""
    out = {}
    for code in codes:
        path = f"{us}/{code}.schools.json.gz"
        if os.path.exists(path) and os.path.exists(f"{us}/{code}.json.gz"):
            with gzip.open(path) as f:
                out[code] = json.load(f), Projection(*origin_of(code, us))
    return Schools(out, districts)


def zones_of(s, folder):
    """([{level, schools, rings}], the day of the last change). Zones of one school are one, and rings are made simpler together."""
    found, changed = collections.OrderedDict(), ""
    shapes = []  # rings as numbers, each once although three zones may use it
    for at in s["layers"]:
        data = rows_of(s, at, folder)
        changed = max(changed, data["changed"] or "")
        for row in data["rows"]:
            rings = [np.array(r, float) for r in row.get("rings") or []]
            first = len(shapes)
            shapes += [r for r in rings if len(r) > 3 and surface(r) > SPECK]
            for z in at["zones"]:
                who = named(row, z)
                if who is None:
                    continue
                where = tidy(str(row.get(z.get("where", "")) or ""))
                start = {"level": z["level"], "schools": who, "where": where, "rings": []}
                zone = found.setdefault((z["level"], where, *who), start)
                zone["rings"] += range(first, len(shapes))
    few = simplify(shapes)
    out = []
    for z in found.values():
        z["rings"] = [(n, few[n]) for n in z["rings"] if len(few[n]) > 3]
        if z["rings"]:
            out.append({**z, "shapes": dict(z["rings"]), "rings": [r for _, r in z["rings"]]})
    return out, changed


def match(zones, schools):
    """Gives each zone its schools as [name, grades, (lon, lat) or None]. Returns how many were found in the list, and those that were not.
    Adds zones to the list: where the source names no district, a part far from the school may be that of another school with this name."""
    found, lost = 0, []
    for z in zones:  # also those that are added on the way
        who = []
        for name, number, taught in z["schools"]:
            hit = schools.find(name, number, z["level"], taught, z["rings"], z["where"])
            said = called(z, z["level"], name, number)
            who.append([hit["name"], taught or hit["grades"], hit["at"]] if hit else [said, taught, None])
            found += bool(hit)
            if not hit:
                lost.append((z["level"], name or number))
        z["who"] = who
        spots = [at for _, _, at in who if at]
        if not who or z["where"] or any(number for _, number, _ in z["schools"]):
            continue
        # Without a school two may fit, each beside some of the parts. Then the parts are looked at by themselves, if that finds one.
        shapes, places = z["shapes"], spots or [next(iter(z["shapes"].values()))[0]]
        around = holes(shapes)
        far = {n for n, r in shapes.items() if n not in around and min(away(at, [r]) for at in places) > FAR}
        far |= {n for n in around if around[n] in far}
        if not far:
            continue
        two = [only(z, set(shapes) - far), only(z, far)]
        fits = lambda part: any(schools.find(n, "", z["level"], taught, part["rings"]) for n, _, taught in z["schools"])
        if spots:
            z.update(two[0])
            zones.append(two[1])
        elif any(map(fits, two)):
            z.update(shapes={}, rings=[])
            zones += two
    zones[:] = [z for z in zones if z["shapes"]]
    return found, lost


def holes(rings):
    """{number of a ring: that of the one it lies in}, from {number: ring}. The land of a zone may go around that of another district."""
    out = {}
    for n, r in rings.items():
        middles = (r[:-1] + r[1:]) / 2  # of its sides, and most of them, for two rings may touch
        for m, other in rings.items():
            if m != n and len(other) and inside(middles, [other]).mean() > 0.5:
                out[n] = m
    return out


def only(z, numbers):
    """A zone with just these of its parts, not matched yet."""
    shapes = {n: r for n, r in z["shapes"].items() if n in numbers}
    return {**z, "shapes": shapes, "rings": list(shapes.values())}


def far_parts(data):
    """[(metres, name of the school)] of each zone in a county's file that has a part farther than FAR from all its schools."""
    rings, out = [], []
    for r in data["rings"]:
        steps = np.array(r, float).reshape(-1, 2)
        points = np.cumsum(steps, 0)
        rings.append(np.vstack([points, points[:1]]))
    for _, who, parts in data["zones"]:
        spots = [np.array([x, y], float) for _, _, x, y in who if x is not None]
        if spots and parts:
            far = {n: min(metres(at, rings[n]) for at in spots) for n in parts}
            if max(far.values()) > FAR:  # seldom, so only then
                far = {n: far[n] for n in set(far) - set(holes({n: rings[n] for n in parts}))}
            worst = max(far.values())
            if worst > FAR:
                out.append((round(worst), who[0][0]))
    return sorted(out, reverse=True)


def metres(at, ring):
    """How far a spot is from a ring, 0 inside it."""
    if inside(at[None], [ring])[0]:
        return 0
    return min(us_districts.distances(at[None], a, b)[0] for a, b in zip(ring, ring[1:]))


def believable(data, file):
    """Stops at a zone that lies so far from its school that two schools with one name must have become one. Returns what is only FAR away."""
    far = far_parts(data)
    if far and far[0][0] > TOO_FAR:
        some = ", ".join(f"{name} {m / 1000:.0f} km" for m, name in far if m > TOO_FAR)
        raise records.Trouble(records.LOOKS_WRONG, f"{file}: zones too far from their schools: {some}")
    return far


def of(s, zones, changed, projection):
    """The file of one county."""
    numbers, rings, rows = {}, [], []
    local = lambda spot: projection.to_local(spot[1], spot[0])
    for z in sorted(zones, key=lambda z: (z["level"], z["schools"])):
        for n, ring in z["shapes"].items():
            if n not in numbers:
                numbers[n] = len(rings)
                rings.append(line([local(p) for p in ring]))
        who = [
            [name, taught, *([round(v) for v in local(at)] if at else [None, None])] for name, taught, at in z["who"]
        ]
        rows.append([z["level"], who, [numbers[n] for n in z["shapes"]]])
    credit = {k: s[k] for k in ("url", "licence", "licence_url", "year", "note", "must_say") if k in s}
    return {"source": s["name"], **credit, "changed": changed, "error": ERROR, "zones": rows, "rings": rings}


def origin_of(name, us):
    with gzip.open(f"{TOWN}/index.json.gz" if name == "nyc" else f"{us}/{name}.json.gz") as f:
        return json.load(f)["origin"]


def make(name, counties, out=US, us=US, folder=RAW):
    """Writes the files of one source. Returns [(bytes, county, zones)]."""
    path = f"{SOURCES}/{name}.json"
    with open(path) as f:
        s = json.load(f)
    check(s, path)
    zones, changed = zones_of(s, f"{folder}/{name}")
    mine = lambda c: c in s.get("counties", ()) or c[:2] in s.get("states", ())
    sizes, far = [], {}
    here = [c for c in touching(counties, zones) if mine(c)]
    mine_too = {z["where"] for z in zones}
    found, lost = match(zones, schools_of(here, us, mine_too))
    here = {c: z for c, z in touching(counties, zones).items() if mine(c)}  # again, for a zone may have become two
    for code, some in sorted(here.items()):
        for place in [code, *(["nyc"] if code == "36061" else [])]:
            town = place == "nyc"
            if not town and not os.path.exists(f"{us}/{code}.json.gz"):
                continue
            data = of(s, some, changed, Projection(*origin_of(place, us)))
            far |= {school: m for m, school in reversed(believable(data, code))}
            file = f"{TOWN if out == US else out}/zones.json.gz" if town else f"{out}/{code}.zones.json.gz"
            sizes.append((tiles.write_json(file, data), place, len(data["zones"])))
    print(
        f"{name}: {len(zones)} zones, {len(sizes)} files, {sum(z[0] for z in sizes) / 1e3:.0f} KB, largest"
        f" {max(sizes)[0] / 1e3:.0f} KB, {found} of {found + len(lost)} schools found in the list, changed {changed}",
        flush=True,
    )
    if far:
        some = ", ".join(f"{k} {m / 1000:.0f} km" for k, m in sorted(far.items(), key=lambda f: -f[1])[:10])
        print(
            f"{name}: zones of {len(far)} schools have a part over {FAR // 1000} km away. Farthest: {some}", flush=True
        )
    return sizes


def main(names=(), out=US, us=US, folder=RAW):
    with open("raw/us/counties.json") as f:
        counties = Counties(json.load(f))
    os.makedirs(out, exist_ok=True)
    names = list(names) or sorted(os.path.basename(p)[:-5] for p in glob.glob(f"{SOURCES}/*.json"))
    return {n: make(n, counties, out, us, folder) for n in names}


def newest():
    """The year in which the newest school year among the sources began."""
    years_ = []
    for path in glob.glob(f"{SOURCES}/*.json"):
        with open(path) as f:
            years_.append(json.load(f)["year"][:4])
    return max(years_)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("names", nargs="*")
    parser.add_argument("--out", default=US)
    args = parser.parse_args()
    if args.out != US:
        sys.exit(not main(**vars(args)))
    with records.job("zones", newest=lambda _: newest()):
        main(**vars(args))
