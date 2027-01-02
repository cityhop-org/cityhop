"""Exact house numbers from official address points, by way of OpenAddresses.

python -m pipeline.openaddresses survey <folder with the OpenAddresses repository>   which sources may be used. Downloads nothing
python -m pipeline.openaddresses <source.json> [county code]                         one county, into us/<code>.points.*
python -m pipeline.openaddresses measure <county code> ...                           how far off the Census ranges are there
A whole state at once: whole_states.py.

With --out <folder> first, the new files go there and not into us/.

OpenAddresses (https://github.com/openaddresses/openaddresses) keeps a description of each official source: where it is, which column
is what, and the licence. Its data is not used, only the description. Only number, street and zip are asked for, with the position:
never names, editors or notes. Only whole counties are asked for, slowly, and kept in raw/us/openaddresses/.

Only a source with a known licence that allows sharing, and a link to it, is used, and the publisher's own page has to name that licence
too. Where that page is silent, read what the link leads to. --unconfirmed then makes the files for a trial. Don't upload those.

Writes us/<code>.points.pack and us/<code>.points.json.gz, see docs/tile-format.md. Where a street is missing in it, the ranges in
us/<code>.addr.json.gz still count."""

import collections
import glob
import gzip
import json
import math
import os
import re
import sys
import time
import urllib.parse

import numpy as np
import urllib3

from . import records, sources, tiles
from .geo import Projection

RAW, US, OUT = "raw/us/openaddresses", "us", "us"
AGENT = {"User-Agent": "open-data-fetch/1.0"}
PAUSE = 0.5  # seconds between two requests
TOGETHER = 300  # metres: the same number on the same street closer than this is one address with several flats
LETTERS = 3  # pieces of the pack go by this many first letters, as in the list of US streets

# What a licence may look like, the strict ones first: a text with any of REFUSED is never used.
REFUSED = re.compile(
    r"\bnc\b|by-nc|non-?commercial|not for commercial|\bnd\b|no-?deriv|resale|no person shall|"
    r"\b(not|without|prior)\b[^.]{0,40}(redistribut|resell|written (permission|consent))",
    re.I,
)
KNOWN = [
    ("CC0", r"\bcc[ -]?0\b|cc zero|publicdomain/zero|public-domain/#cc0"),
    ("PDDL", r"\bpddl\b|public domain dedication"),
    ("CC BY-SA", r"\bcc[ -]by-sa|licenses/by-sa"),
    ("CC BY", r"\bcc[ -]by\b|licenses/by/|creative commons attribution"),
    ("ODbL", r"\bodbl\b|licenses/odbl"),
    ("ODC-BY", r"\bodc-by\b"),
    ("Public domain", r"^\s*(pd|public domain)\b(?!.*(indemn|\+))"),
]
PRIVATE = re.compile(
    r"own(er|n)|editor|edited|creat|updat|note|comment|remark|phone|e?mail|resid|occup|tenant|taxpay", re.I
)


def licence(layer):
    """(kind, link) of an OpenAddresses layer, or (None, the reason it is left out)."""
    said = layer.get("license")
    if not said:
        return None, "no licence given"
    if isinstance(said, str):
        said = {"url": said} if said.startswith("http") else {"text": said}
    if said.get("presumed"):
        return None, "licence only presumed"
    text, link = said.get("text") or "", said.get("url") or ""
    if REFUSED.search(f"{text} {link}"):
        return None, "licence does not allow sharing"
    kind = next((k for k, words in KNOWN if re.search(words, text, re.I) or re.search(words, link, re.I)), None)
    if not kind:
        return None, "licence unclear"
    return (kind, link) if link else (None, f"{kind} without a link to it")


def layers(path):
    """(coverage, [address layers still in use]) of one source description."""
    with open(path) as f:
        source = json.load(f)
    return source["coverage"], [a for a in source.get("layers", {}).get("addresses", []) if not a.get("skip")]


# Which column is what. OpenAddresses calls this the conform, and gives a column, several to join, or a function.
def column(row, rule):
    """The text a rule makes of a row."""
    get = lambda f: str(row[f.lower()]).strip() if row.get(f.lower()) not in (None, "") else ""
    if not rule:
        return ""
    if isinstance(rule, str):
        return get(rule)
    if isinstance(rule, list):
        return " ".join(filter(None, map(get, rule)))
    kind, text = rule["function"], get(rule.get("field", ""))
    if kind == "join":
        return rule.get("separator", " ").join(filter(None, map(get, rule["fields"])))
    if kind == "first_non_empty":
        return next(filter(None, map(get, rule["fields"])), "")
    if kind == "prefixed_number":
        found = re.match(r"\s*(\d+(?:[ -]\d/\d)?(?:-\d+|-?[A-Z])?)\s", text, re.I)
        return found.group(1) if found else ""
    if kind == "postfixed_street":
        return re.sub(r"^\s*\d+(?:[ -]\d/\d)?(?:-\d+|-?[A-Z])?\s+", "", text, flags=re.I)
    if kind == "regexp":
        found = re.search(rule["pattern"], text)
        if not found:
            return ""
        return (
            found.expand(re.sub(r"\$(\d)", r"\\\1", rule["replace"]))
            if "replace" in rule
            else "".join(g or "" for g in found.groups())
        )
    raise ValueError(f"cannot read the function {kind} yet")


def columns(rule):
    """The names of the columns a rule needs."""
    if not rule:
        return []
    if isinstance(rule, (str, list)):
        return [rule] if isinstance(rule, str) else rule
    return rule.get("fields") or [rule["field"]]


def needed(conform, there):
    """The columns to ask for, as the server spells them. Never one that may hold a person's name or a remark."""
    known = {f.lower(): f for f in there}
    want = dict.fromkeys(f.lower() for part in ("number", "street", "postcode") for f in columns(conform.get(part)))
    if bad := [f for f in want if PRIVATE.search(f)]:
        raise ValueError(f"not asked for, may be about people: {bad}")
    if gone := [f for f in want if f not in known]:
        raise ValueError(f"the source no longer has {gone}")
    return [known[f] for f in want]


# One connection is kept for all requests to a server. When it is busy, we wait as long as it says.
SERVERS = urllib3.PoolManager(
    ssl_context=sources.CERTIFICATES,
    timeout=120,
    retries=urllib3.Retry(4, connect=0, read=0, backoff_factor=3, status_forcelist=sources.BUSY, allowed_methods=None),
)
FORM = {"Content-Type": "application/x-www-form-urlencoded", "Accept-Encoding": "gzip"}
came = collections.Counter()  # bytes downloaded by this run


def ask(url, **query):
    """JSON from an ArcGIS server, which reports errors with status 200."""
    body = urllib.parse.urlencode({"f": "json", **query}).encode()
    for attempt in range(1, 6):
        try:
            reply = SERVERS.request("POST", url, body=body, headers={**AGENT, **FORM})
            came["bytes"] += reply.tell()  # as they came, still packed
            answer = reply.json()
            if "error" not in answer:
                return answer
            problem = RuntimeError(f"{url}: {answer['error'].get('message')}")
        except (OSError, ValueError, urllib3.exceptions.HTTPError) as error:
            problem = error
        time.sleep(PAUSE * 4**attempt / 2)
    raise problem


def terms(about):
    """What the publisher's own page says about the licence, "" when it is silent or there is none."""
    item = about.get("serviceItemId")
    try:
        page = ask(f"https://www.arcgis.com/sharing/rest/content/items/{item}") if item else {}
    except (RuntimeError, OSError, ValueError):
        page = {}
    return " ".join(
        re.sub(r"<[^>]*href='?\"?([^'\" >]+)[^>]*>|<[^>]+>", r" \1 ", page.get("licenseInfo") or "").split()
    )


def fetch(layer, folder, box=None):
    """({about the source}, rows as (number, street, zip, lon, lat)) of a whole layer. Each page is kept, so a stopped run goes on."""
    os.makedirs(folder, exist_ok=True)
    kept = f"{folder}/about.json"
    if os.path.exists(kept):
        with open(kept) as f:
            about = json.load(f)
    else:
        found = ask(layer["data"])
        if found.get("geometryType") != "esriGeometryPoint":
            raise ValueError("not a layer of points")
        about = {
            "columns": needed(layer["conform"], [f["name"] for f in found["fields"]]),
            "id": found.get("objectIdField")
            or next(f["name"] for f in found["fields"] if f["type"] == "esriFieldTypeOID"),
            "page": min(found.get("maxRecordCount") or 1000, 2000),
            "edited": (found.get("editingInfo") or {}).get("dataLastEditDate")
            or (found.get("editingInfo") or {}).get("lastEditDate"),
            "terms": terms(found),
            # All the row numbers first: asking for rows by number is fast, also in a part of a large layer.
            "ids": sorted(ask(f"{layer['data']}/query", where="1=1", returnIdsOnly="true", **(box or {}))["objectIds"]),
        }
        with open(kept, "w") as f:
            json.dump(about, f)
    if REFUSED.search(about["terms"]):
        raise ValueError(f"the publisher's own page does not allow sharing: {about['terms'][:200]}")
    rows, ids, conform = [], about["ids"], layer["conform"]
    for n, at in enumerate(range(0, len(ids), about["page"])):
        path = f"{folder}/{n:05}.json.gz"
        if os.path.exists(path):
            page = load(path)
        else:
            time.sleep(PAUSE)
            answer = ask(
                f"{layer['data']}/query",
                objectIds=",".join(map(str, ids[at : at + about["page"]])),
                outFields=",".join([about["id"], *about["columns"]]),
                outSR=4326,
                geometryPrecision=6,
            )
            if answer.get("exceededTransferLimit"):
                raise RuntimeError(f"{layer['data']} gives fewer rows at once than it says")
            page = [
                [f["attributes"], *([f["geometry"]["x"], f["geometry"]["y"]] if usable(f) else [None, None])]
                for f in answer["features"]
            ]
            tiles.write_json(f"{path}.part", page)
            os.replace(f"{path}.part", path)
        for facts, lon, lat in page:
            if lon is not None:
                row = {k.lower(): v for k, v in facts.items()}
                rows.append((*(column(row, conform.get(k)) for k in ("number", "street", "postcode")), lon, lat))
        if n % 50 == 49:
            print(f"{len(rows)} of {len(ids)}", file=sys.stderr, flush=True)
    return about, rows


def usable(feature):
    g = feature.get("geometry") or {}
    return all(isinstance(g.get(k), (int, float)) and math.isfinite(g[k]) for k in "xy")


def title(name):
    """ "N MAIN ST" to "N Main St". A name that is not all capitals stays as it is."""
    name = " ".join(name.split())
    if name != name.upper():
        return name
    return " ".join(
        w if re.fullmatch(r"N|S|E|W|NE|NW|SE|SW|[IVX]{2,}|FM|RM|CR|US|SH|IH", w) else w[:1] + w[1:].lower()
        for w in name.split(" ")
    )


def lying_in(points, zips):
    """The zip code each point lies in, "" for none. zips: {code: [flat ring, ...]}, as in around.json.gz."""
    from .around import inside

    where = [""] * len(points)
    for code, flat in zips.items():
        rings = [np.array(r, float).reshape(-1, 2) for r in flat]
        corners = np.concatenate(rings)
        near = np.flatnonzero(((points >= corners.min(0)) & (points <= corners.max(0))).all(1))
        for at in range(0, len(near), 2000):  # every point against every corner: not too many at once
            some = near[at : at + 2000]
            for n in some[inside(points[some], rings)]:
                where[n] = code
    return where


def gather(rows, projection, zips):
    """({(street, zip): [(number, x, y), ...] by number}, {why: rows left out}). One point for each address, however many flats it has."""
    found, left = collections.defaultdict(lambda: collections.defaultdict(list)), collections.Counter()
    good = []
    for number, street, code, lon, lat in rows:
        plain = re.fullmatch(r"0*([1-9]\d{0,5})(\.0)?", number.strip())
        loose = plain or re.fullmatch(r"0*([1-9]\d{0,5})\s?-?(?:[A-Z]{1,2}|\d/\d)", number.strip(), re.I)
        if not loose:
            left["no number, or one we cannot use such as 12-34"] += 1
        elif not re.search(r"[A-Za-z]|\d", street):
            left["no street"] += 1
        else:
            good.append((int(loose[1]), not plain, title(street), code.strip()[:5], *projection.to_local(lat, lon)))
    at = np.array([g[4:] for g in good], float).reshape(-1, 2)
    inside = lying_in(at, zips) if any(not re.fullmatch(r"\d{5}", g[3]) for g in good) else [""] * len(good)
    for (number, loose, street, code, x, y), lies in zip(good, inside):
        code = code if re.fullmatch(r"\d{5}", code) else lies
        found[street, code][number].append((loose, x, y))
    out = {}
    for key, numbers in found.items():
        out[key] = [(n, *p) for n in sorted(numbers) for p in places(numbers[n])]
    return out, left


def places(points):
    """[(x, y)] for all the points of one number: 12A only counts where there is no 12, and flats are one place."""
    points = [(x, y) for loose, x, y in points if not loose] or [(x, y) for _, x, y in points]
    groups = []
    for x, y in points:
        near = next((g for g in groups if math.dist(g[0], (x, y)) < TOGETHER), None)
        near.append((x, y)) if near else groups.append([(x, y)])
    out = []
    for g in groups:
        middle = [sum(c) / len(g) for c in zip(*g)]
        x, y = min(g, key=lambda p: math.dist(p, middle))
        out.append((round(x), round(y)))
    return out


def steps(values):
    """Each value as the step from the one before, the first from 0."""
    return [b - a for a, b in zip([0, *values], values)]


def pack(streets, keys):
    """(bytes, {first letters: [where, how long]}): the streets in gzipped pieces, one after another. N Main St and Main St S are both
    under "mai", because people leave out the part of town."""
    from .streets import start

    groups, out, index = collections.defaultdict(list), b"", {}
    for (name, code), points in sorted(streets.items()):
        groups[start(parts(keys[name])[0], LETTERS)].append(
            [name, code, *(steps([p[k] for p in points]) for k in range(3))]
        )
    for letters, group in sorted(groups.items()):
        piece = gzip.compress(json.dumps(group, separators=(",", ":"), ensure_ascii=False).encode(), 9, mtime=0)
        index[letters] = [len(out), len(piece)]
        out += piece
    return out, index


def load(path):
    with gzip.open(path) as f:
        return json.load(f)


def county_of(coverage, borders):
    """The five digit code of the county a source covers, "" when it covers something else. The name has the last word."""
    place = coverage.get("US Census", {})
    name, state = simple(place.get("name") or coverage.get("county") or ""), coverage.get("state", "").upper()
    if coverage.get("city") or not coverage.get("county") and len(str(place.get("geoid", ""))) != 5:
        return ""
    return next((c for c, v in borders.items() if v["state"] == state and simple(v["name"]) == name), "")


def simple(name):
    return re.sub(
        r"[^a-z]",
        "",
        re.sub(r"\b(county|parish|borough|census area|city and|of)\b", "", name.lower()).replace("saint", "st"),
    )


def within(rows, rings):
    """The rows that lie in a county."""
    from .around import inside

    out = []
    for at in range(0, len(rows), 2000):
        some = rows[at : at + 2000]
        out += [r for r, hit in zip(some, inside(np.array([r[3:] for r in some]), rings)) if hit]
    return out


def confirmed(about):
    """Whether the publisher's own page names a licence we know, and not only OpenAddresses."""
    return any(re.search(words, about["terms"], re.I) for _, words in KNOWN)


def county(path, code=None, trial=False):
    """Reads one source and writes the two files of one county."""
    with open("raw/us/counties.json") as f:
        borders = json.load(f)
    coverage, found = layers(path)
    own = county_of(coverage, borders)
    code = code or own
    if not code:
        sys.exit(
            "This source is not one county. Say which: python -m pipeline.openaddresses <source.json> <county code>"
        )
    why, layer = "no layer of addresses", None
    for a in found:
        kind, why = licence(a)
        if kind and a["protocol"] == "ESRI":
            layer = a
            break
        why = why if not kind else f"{a['protocol']}: would bring every column, so it is not fetched"
    if not layer:
        sys.exit(f"{path}: {why}")
    ring = np.array([p for polygon in borders[code]["polygons"] for p in polygon[0]])
    box = None
    if own != code:
        box = {
            "geometry": ",".join(f"{v:.5f}" for v in (*ring.min(0), *ring.max(0))),
            "geometryType": "esriGeometryEnvelope",
            "inSR": 4326,
        }
    about, rows = fetch(layer, f"{RAW}/{code}", box)
    if not confirmed(about) and not trial:
        sys.exit(
            f"{path}: OpenAddresses says {kind}, the publisher's own page does not. It says: {about['terms'][:400] or 'nothing'}"
        )
    (west, south), (east, north) = ring.min(0) - 0.05, ring.max(0) + 0.05
    near = [r for r in rows if west < r[3] < east and south < r[4] < north]
    if box:  # a state's list: the box also holds some of the neighbours
        near = within(near, [np.array(r) for polygon in borders[code]["polygons"] for r in polygon])
    return write(code, near, source_of(layer, kind, why, about["edited"], borders[code]), len(rows) - len(near))


def source_of(layer, kind, link, edited, border):
    """Who made the points and under which licence, for the index."""
    said = layer["license"] if isinstance(layer["license"], dict) else {}
    return {
        "name": said.get("attribution name") or f"{border['name']}, {border['state']}",
        "url": layer.get("website") or layer["data"],
        "licence": kind,
        "licence_url": link,
        "edited": edited
        if isinstance(edited, str)
        else time.strftime("%Y-%m-%d", time.gmtime((edited or 0) / 1000))
        if edited
        else "",
    }


def write(code, rows, source, outside=0):
    """Makes the two files of one county from its rows (number, street, zip, lon, lat)."""
    from .streets import spelled

    projection, zips = Projection(*load(f"{US}/{code}.json.gz")["origin"]), load(f"{US}/{code}.around.json.gz")["zips"]
    streets, left = gather(rows, projection, zips)
    left["outside the county"] = outside
    data, index = pack(streets, spelled(sorted({n for n, _ in streets})))
    with open(f"{OUT}/{code}.points.pack.part", "wb") as f:
        f.write(data)
    os.replace(f"{OUT}/{code}.points.pack.part", f"{OUT}/{code}.points.pack")
    count = sum(map(len, streets.values()))
    size = tiles.write_json(f"{OUT}/{code}.points.json.gz", {"source": source, "count": count, "pieces": index})
    lengths = sorted(n for _, n in index.values()) or [0]
    print(
        f"{code} {source['name']}: {len(rows)} rows, {count} addresses on {len(streets)} streets. Pack {len(data) / 1e3:.0f} KB in {len(index)} pieces, "
        f"middle {lengths[len(lengths) // 2] / 1e3:.1f} KB, largest {lengths[-1] / 1e3:.0f} KB, index {size / 1e3:.1f} KB. {source['licence']}. Left out: {dict(+left)}. Downloaded {came['bytes'] / 1e6:.0f} MB",
        flush=True,
    )
    return code


# The survey: which sources may be used, and how many people live there.
def people(folder=RAW):
    """({county code: people}, {(state code, city): {county code: people}}), from the Census estimates."""
    import csv
    import io

    def table(name, where):
        path = f"{folder}/{name}.csv"
        if not os.path.exists(path):
            os.makedirs(folder, exist_ok=True)
            base = "https://www2.census.gov/programs-surveys/popest/datasets/2020-2024"
            with open(path, "wb") as f:
                f.write(sources.download(f"{base}/{where}/totals/{name}.csv", timeout=180))
        with open(path, "rb") as f:
            return list(csv.DictReader(io.StringIO(f.read().decode("latin-1"))))

    counties = {
        r["STATE"] + r["COUNTY"]: int(r["POPESTIMATE2024"])
        for r in table("co-est2024-alldata", "counties")
        if r["SUMLEV"] == "050"
    }
    cities = collections.defaultdict(dict)
    for r in table("sub-est2024", "cities"):
        if r["SUMLEV"] in ("157", "061") and r["FUNCSTAT"] != "F" and not r["NAME"].startswith("Balance of"):
            name = re.sub(r" (city|town|village|borough|township|municipality|\(pt\.\))", "", r["NAME"]).strip()
            at = cities[r["STATE"], simple(name)]
            at[r["STATE"] + r["COUNTY"]] = max(at.get(r["STATE"] + r["COUNTY"], 0), int(r["POPESTIMATE2024"]))
    return counties, cities


def survey(repository, borders, counties, cities):
    """[{source, covers, state, kind, why, protocol}] for every address layer of the US."""
    state_code = {v["state"]: c[:2] for c, v in borders.items()}
    out = []
    for path in sorted(glob.glob(f"{repository}/sources/us/**/*.json", recursive=True)):
        coverage, found = layers(path)
        state = coverage.get("state", "").upper()
        code = county_of(coverage, borders)
        if code:
            covers = {code: counties.get(code, 0)}
        elif coverage.get("city"):
            covers = cities.get((state_code.get(state, ""), simple(str(coverage["city"]))), {})
        elif not coverage.get("county") and os.path.basename(path) == "statewide.json":
            covers = {c: n for c, n in counties.items() if c[:2] == state_code.get(state)}
        else:
            covers = {}
        for a in found:
            kind, why = licence(a)
            out.append(
                {
                    "source": path.split("sources/us/")[1][:-5],
                    "covers": covers,
                    "whole": not coverage.get("city"),
                    "kind": kind,
                    "why": why,
                    "protocol": a["protocol"],
                }
            )
    return out


def covered(found, counties):
    """(counties with the whole of it, people) when these sources are put together: a county's own or its state's, else the sum of its cities."""
    whole, parts = set(), collections.defaultdict(dict)
    for s in found:
        for c, n in s["covers"].items():
            if s["whole"]:
                whole.add(c)
            else:
                parts[c][s["source"]] = n
    total = sum(counties.get(c, 0) for c in whole)
    return len(whole), total + sum(min(counties.get(c, 0), sum(p.values())) for c, p in parts.items() if c not in whole)


def report(repository):
    with open("raw/us/counties.json") as f:
        borders = json.load(f)
    counties, cities = people()
    found, everyone = survey(repository, borders, counties, cities), sum(counties.values())
    say = lambda name, some: print(
        "| {} | {} | {} | {:.1f} % |".format(
            name, len(some), *(f(v) for f, v in zip((str, lambda p: 100 * p / everyone), covered(some, counties)))
        )
    )
    print("| Licence | Sources | Whole counties | People |\n|---|---:|---:|---:|")
    for kind, _ in KNOWN:
        say(kind, [s for s in found if s["kind"] == kind])
    say("**All that qualify**", [s for s in found if s["kind"]])
    say("of those, ready for this importer", [s for s in found if s["kind"] and s["protocol"] == "ESRI"])
    for why, _ in collections.Counter(s["why"] for s in found if not s["kind"]).most_common():
        say(f"Left out: {why}", [s for s in found if not s["kind"] and s["why"] == why])
    say("Any address source at all", found)
    largest = sorted(
        (s for s in found if s["kind"] and len(s["covers"]) == 1 and s["whole"]),
        key=lambda s: -sum(s["covers"].values()),
    )
    print("\nLargest counties with a source of their own that qualifies:")
    for s in largest[:25]:
        print(f"{s['source']}\t{next(iter(s['covers']))}\t{sum(s['covers'].values())}\t{s['kind']}\t{s['protocol']}")
    with open(f"{RAW}/survey.json", "w") as f:
        json.dump(found, f, indent=1)
    print(f"\nEvery source with its reason: {RAW}/survey.json")


# How good the Census ranges are, measured with the exact points. Only totals are printed, never an address.
SIDES = {"north", "south", "east", "west", "northeast", "northwest", "southeast", "southwest"}


def parts(key):
    """The street and the part of town it is in, as in fit() of the search box."""
    words = key.split(" ")
    if len(words) > 2 and words[0] in SIDES:
        return " ".join(words[1:]), words[0]
    if len(words) > 2 and words[-1] in SIDES:
        return " ".join(words[:-1]), words[-1]
    return key, ""


def census_answer(ranges, number):
    """Where the search box puts a number today: [x, y], or None. ranges: [(exact name, pieces)] of the street in its zip code."""
    best = None
    for exact, p in ranges:
        for i in range(0, len(p), 7):
            a, step = p[i], p[i + 1]
            if not min(a, a + step) <= number <= max(a, a + step) or (number - a) % 2 and step % 2 == 0:
                continue
            t = (number - a) / step if step else 0.5
            x, y = p[i + 3] + (p[i + 5] - p[i + 3]) * t, p[i + 4] + (p[i + 6] - p[i + 4]) * t
            order = (not exact, math.hypot(x, y))
            if best is None or order < best[0]:
                best = order, (x, y)
    return best and best[1]


def unpack(code):
    """{(street, zip): [(number, x, y), ...]} from the two files."""
    index, out = load(f"{OUT}/{code}.points.json.gz"), {}
    with open(f"{OUT}/{code}.points.pack", "rb") as f:
        data = f.read()
    for at, length in index["pieces"].values():
        for name, zip_code, *lists in json.loads(gzip.decompress(data[at : at + length])):
            out[name, zip_code] = list(zip(*(np.cumsum(v).tolist() for v in lists)))
    return out


def measure(code):
    """Totals for one county: how the Census answer compares with the exact points, and which streets get numbers for the first time."""
    from .streets import spelled

    points, ranges, find = unpack(code), load(f"{US}/{code}.addr.json.gz"), load(f"{US}/{code}.find.json.gz")["streets"]
    service = lanes(code)
    keys = spelled(sorted({n for n, _ in points} | {r[0] for r in ranges} | set(find) | set(service)))
    by = collections.defaultdict(list)
    for name, zip_code, p in ranges:
        by[parts(keys[name])[0], zip_code].append((keys[name], p))
    off, lost, no_street = [], 0, 0
    for (name, zip_code), list_ in points.items():
        key = keys[name]
        side = parts(key)[1]
        same = [
            (k == key, p)
            for k, p in by.get((parts(key)[0], zip_code), ())
            if not side or not parts(k)[1] or parts(k)[1] == side
        ]
        for number, x, y in list_:
            at = census_answer(same, number)
            if at:
                off.append(math.hypot(at[0] - x, at[1] - y))
            else:
                lost += 1
                no_street += not same
    street = lambda names: {parts(keys[n])[0] for n in names}
    numbered, exact = street(r[0] for r in ranges), street(n for n, _ in points)
    without, hidden = street(find) - numbered, street(service) - numbered
    off = np.array(off or [0])
    return {
        "addresses": len(off) + lost,
        "found today": len(off),
        "median m": round(float(np.median(off))),
        "90 % within m": round(float(np.percentile(off, 90))),
        "over 150 m": int((off > 150).sum()),
        "not found today": lost,
        "of those, street unknown to the Census": no_street,
        "streets on the map without Census numbers": len(without),
        "of those, now with numbers": len(without & exact),
        "service roads without Census numbers": len(hidden),
        "of those, now with exact numbers": len(hidden & exact),
    }


def lanes(code):
    """Names of the service roads people live on."""
    from . import lanes as service

    path = f"{service.RAW}/{code}.osm.pbf"
    return {tags["name"] for tags, _ in service.read(path) if tiles.is_lane(tags)} if os.path.exists(path) else set()


def main(args):
    global OUT
    if args[:1] == ["--out"]:
        OUT, args = args[1], args[2:]
        os.makedirs(OUT, exist_ok=True)
    if args[:1] == ["survey"]:
        return report(args[1])
    if args[:1] == ["measure"]:
        for code in args[1:]:
            print(code, json.dumps(measure(code)), flush=True)
        return None
    if not args:
        sys.exit(__doc__)
    trial = "--unconfirmed" in args
    return county(*[a for a in args if a != "--unconfirmed"][:2], trial=trial)


if __name__ == "__main__":
    fetching = sys.argv[1:2] not in ([], ["--out"], ["survey"], ["measure"])
    with records.job("points", real=fetching):
        main(sys.argv[1:])
