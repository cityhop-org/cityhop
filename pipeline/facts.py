"""Size, rooms, year built, walls, lot, tax value and tax of homes, from public tax records: python -m pipeline.facts <source> [county code ...]
Then: python -m pipeline.facts upload

sources/homes/<name>.json says where an assessor publishes them. Only the columns named there are asked for, and never one about people:
no owner, no mailing address. A source without a clear licence is refused, and each run asks the source whether its licence is the same.

Writes <out>/<code>.facts.pack and <out>/<code>.facts.json.gz, see docs/tile-format.md. Downloads stay in
raw/us/homes/, so a stopped run goes on. --us, --raw and --out name other folders. See docs/home-facts.md."""

import argparse
import collections
import datetime
import glob
import gzip
import html
import itertools
import json
import math
import os
import re
import sys
import time
import urllib.parse
import urllib.request
from dataclasses import dataclass

from . import match, records, sync, tiles
from .fetch import PEOPLE
from .geo import TILE, Projection, signed_area
from .measured import inside
from .openaddresses import AGENT, ask, terms, title
from .sources import download

RAW, US, OUT = "raw/us/homes", "us", "facts"
PART = {"facts": ("facts.pack", "facts.json.gz")}  # what goes up together
PAUSE = 0.5  # seconds between two requests
LICENCES = (
    "CC0",
    "PDDL",
    "Public domain",
    "CC BY",
    "CC BY-SA",
    "ODbL",
    "Own terms",
)  # own terms: when they say that anyone may share it
NEED = {"name", "url", "licence", "licence_url", "says", "kind", "counties", "columns", "added_by"}
# One value of each, and the address in one or more columns. `worth` is the value for tax: of several columns, such as land and house, the sum. "key" joins the table to the one that says where each parcel is.
COLUMNS = {"key", "address", "type", "year", "area", "beds", "baths", "half_baths", "storeys", "wall", "units", "lon", "lat", "point", "shape",
           "lot", "lot_unit", "worth", "worth_year", "tax", "tax_year"}  # fmt: skip
NAMES = re.compile(
    PEOPLE.pattern
    + r"|mail|grant[eo]|buyer|seller|deed|legal|homestead|occupant|tax_?(name|add)|change_?notice|contact",
    re.IGNORECASE,
)
WALLS = (
    "",
    "siding",
    "brick",
    "brick and siding",
    "block",
    "stucco",
    "vinyl",
    "stone",
)  # the numbers of `w` in a square
CREDIT = (
    "name",
    "credit",
    "url",
    "licence",
    "licence_url",
)  # goes with every file. credit: the exact words a source asks for
VALUES = ("year", "area", "beds", "baths", "storeys", "wall", "lot", "worth", "tax")
DATED = ("worth", "tax")  # money, which says nothing without its year
OLDEST = 2021  # money of an earlier year is no use to anyone who looks for a home
ACRE = 43_560  # square feet
FOOT = 0.3048**2  # square metres in a square foot
ROW = 2  # the kind of a row of townhouses in a square
HOME = 7.5  # metres: how townhouse.ts splits a row into homes
HOUSE = 400  # square feet: a smaller building in the records is a shed
SMALL = 40  # square metres: less is a shed
CELL = 64  # metres, for looking up what is near


def check(s, path="source"):
    """Refuse a source that is unlicensed or asks for people."""
    if missing := NEED - set(s):
        raise ValueError(f"{path}: missing {', '.join(sorted(missing))}")
    if s["licence"] not in LICENCES or not s["licence_url"].startswith("https://") or not s["says"].strip():
        raise ValueError(f"{path}: needs a licence that lets anyone reuse it, a link to it, and the source's own words")
    if s["kind"] not in READERS:
        raise ValueError(f"{path}: kind must be {', '.join(READERS)}")
    if unknown := set(s["columns"]) - COLUMNS:
        raise ValueError(f"{path}: unknown columns {', '.join(sorted(unknown))}")
    asked = wanted(s.get("places", {}).get("columns", {}))
    asked += [f for code in s["counties"] for f in wanted(of(s, code)["columns"])]
    asked += re.findall(r"\w+", " ".join(str(t.get("where", "")) for t in tables(s)))
    if bad := [c for c in asked if NAMES.search(c)]:
        raise ValueError(f"{path}: columns about people are not allowed: {', '.join(bad)}")
    if not all(re.fullmatch(r"\d{5}", c) for c in s["counties"]):
        raise ValueError(f"{path}: counties must be five digits")
    for code in s["counties"]:
        own = of(s, code)
        for k in DATED:
            if k in own["columns"] and f"{k}_year" not in own["columns"] and k not in own.get("years", {}):
                raise ValueError(f"{path}: {k} needs the year it is of")
        if "worth" in own["columns"] and not own.get("note", "").strip():
            raise ValueError(f"{path}: needs a note that says what the value for tax means there")
    if not set(s.get("walls", {}).values()) <= set(WALLS[1:]):
        raise ValueError(f"{path}: walls must be {', '.join(WALLS[1:])}")


def of(s, code):
    """The settings of one county: what it says itself goes before what the source says for all."""
    own = s["counties"][code]
    columns = {**s["columns"], **own.get("columns", {})}
    return {
        **s,
        **{k: own[k] for k in ("types", "walls", "date", "years", "note", "lot_from") if k in own},
        "columns": columns,
    }


def tables(s):
    return [{**s.get("table", {}), **own} for own in s["counties"].values()] + ([s["places"]] if "places" in s else [])


def wanted(columns):
    """The names of the columns to ask for."""
    return list(dict.fromkeys(f for c in columns.values() for f in ([c] if isinstance(c, str) else c)))


def get(url, **query):
    time.sleep(PAUSE)
    url = f"{url}?{urllib.parse.urlencode(query)}" if query else url
    return json.loads(download(urllib.request.Request(url, headers=AGENT), timeout=180))


def day(seconds):
    return datetime.datetime.fromtimestamp(seconds, datetime.UTC).date().isoformat() if seconds else ""


def words(page):
    """The text of a web page, without its tags."""
    return " ".join(html.unescape(re.sub(r"<[^>]+>", " ", page)).split())


# Three kinds of server. Each gives (what the publisher says about the licence, the day of the last change) and pages of rows {column: value, "rings": [[lon, lat], ...]}.
def socrata_says(at):
    site, table = re.fullmatch(r"(https://[\w.-]+)/resource/(\w{4}-\w{4})\.json", at["address"]).groups()
    about = get(f"{site}/api/views/{table}.json")
    return (about.get("license") or {}).get("name") or "", day(about.get("rowsUpdatedAt"))


def socrata(at, columns, folder=None, done=0, size=50_000):
    start = done * size
    while True:
        page = get(
            at["address"],
            **{
                "$select": ",".join(columns),
                "$where": at.get("where", "1=1"),
                "$order": ":id",
                "$limit": size,
                "$offset": start,
            },
        )
        yield [flat(r) for r in page]
        start += len(page)
        if len(page) < size:
            return


def flat(row):
    """A row whose shape or point becomes `rings` or `spot`."""
    out = {}
    for k, v in row.items():
        if not isinstance(v, dict):
            out[k] = v
        elif v.get("type") == "Point":
            out["spot"] = v["coordinates"]
        elif v.get("type") in ("Polygon", "MultiPolygon"):
            parts = [v["coordinates"]] if v["type"] == "Polygon" else v["coordinates"]
            out["rings"] = [[[round(x, 6), round(y, 6)] for x, y, *_ in r] for p in parts for r in p]
    return out


def arcgis_says(at):
    edited = (ask(at["address"]).get("editingInfo") or {}).get("dataLastEditDate")
    return terms({"serviceItemId": at["item"]}), day((edited or 0) / 1000)


def numbers(at, about):
    """The numbers of all rows. A server may give only the first million at once, without saying so, so ask on until there are no more."""
    row = about.get("objectIdField") or next(f["name"] for f in about["fields"] if f["type"] == "esriFieldTypeOID")
    where, ids = at.get("where", "1=1"), []
    while True:
        after = f"({where}) AND {row} > {ids[-1]}" if ids else where
        # In order, or the first million is any million.
        more = ask(f"{at['address']}/query", where=after, returnIdsOnly="true", orderByFields=row).get("objectIds")
        if not more:
            break
        ids += sorted(more)
        time.sleep(PAUSE)
    many = ask(f"{at['address']}/query", where=where, returnCountOnly="true")["count"]
    if len(ids) < 0.999 * many:
        raise RuntimeError(f"{at['address']} says it has {many} rows but names only {len(ids)}")
    return ids


OUTLINE = {"outSR": 4326, "geometryPrecision": 6, "maxAllowableOffset": 0.000003}


def arcgis(at, columns, folder=None, done=0):
    """All row numbers first, then the rows by number: that stays fast deep inside a table of ten million rows. The numbers are kept beside
    the pages, so a run that goes on later cuts the table at the same places."""
    about = ask(at["address"])
    size = min(about.get("maxRecordCount") or 1000, at.get("page", 2000))  # fewer at once for a server that is slow
    list_of = folder and f"{folder}/rows.json.gz"
    if done and list_of and os.path.exists(list_of):
        size, ids = match.read(list_of)
    else:
        done, ids = 0, numbers(at, about)
        if list_of:
            tiles.write_json(list_of, [size, ids])
    for start in range(done * size, len(ids), size):
        time.sleep(PAUSE)
        some = ids[start : start + size]
        rows = ask(
            f"{at['address']}/query",
            objectIds=",".join(map(str, some)),
            outFields=",".join(columns),
            **({"returnGeometry": "false"} if at.get("bare") else OUTLINE),
        )["features"]
        if len(rows) < 0.9 * len(some):  # a few may have been deleted since
            raise RuntimeError(f"{at['address']} gives {len(rows)} rows when asked for {len(some)}")
        yield [{**f["attributes"], "rings": (f.get("geometry") or {}).get("rings")} for f in rows]


def ckan_says(at):
    site = at["address"].split("/api/")[0]
    about = get(f"{site}/api/3/action/package_show", id=at["package"])["result"]
    changed = next((r.get("last_modified") for r in about["resources"] if r["id"] == at["table"]), "")
    return about.get("license_id") or "", (changed or "")[:10]


def ckan(at, columns, folder=None, done=0, size=30_000):
    start = done * size
    while True:
        page = get(
            at["address"], resource_id=at["table"], fields=",".join(columns), sort="_id", limit=size, offset=start
        )["result"]["records"]
        yield page
        start += len(page)
        if len(page) < size:
            return


READERS = {"socrata": (socrata_says, socrata), "arcgis": (arcgis_says, arcgis), "ckan": (ckan_says, ckan)}


def kept(folder, changed):
    """How many pages are here from a run that was stopped. None when the table has changed since: its rows may be in other places."""
    path = f"{folder}/going.json"
    pages = glob.glob(f"{folder}/[0-9]*.json.gz")
    if os.path.exists(path):
        with open(path) as f:
            if json.load(f) == changed:
                return len(pages)
    for page in pages:
        os.remove(page)
    with open(path, "w") as f:
        json.dump(changed, f)
    return 0


def table(s, at, columns, folder):
    """Every row of a table. Each page is kept, so a stopped run goes on where it was, unless the table changed since."""
    says, read = READERS[s["kind"]]
    done = f"{folder}/done.json"
    if not os.path.exists(done):
        os.makedirs(folder, exist_ok=True)
        said, changed = says(at)
        if "terms_at" in s:  # the page with the publisher's own terms, which the table only links to
            said = words(download(urllib.request.Request(s["terms_at"], headers=AGENT), timeout=60).decode())
        if s["says"].lower() not in said.lower():
            raise RuntimeError(
                f"{s['name']}: the source no longer says {s['says']!r} about its licence but {said[:300]!r}"
            )
        n = kept(folder, changed)
        for page in read(at, columns, folder, n):
            tiles.write_json(f"{folder}/part", page)
            os.replace(f"{folder}/part", f"{folder}/{n:05}.json.gz")
            n += 1
            if n % 20 == 0:
                print(f"{n} pages", file=sys.stderr, flush=True)
        with open(done, "w") as f:
            json.dump({"pages": n, "changed": changed, "fetched": day(time.time()), "columns": columns}, f)
    with open(done) as f:
        about = json.load(f)
    for n in range(about["pages"]):
        with gzip.open(f"{folder}/{n:05}.json.gz") as f:
            yield from json.load(f)


def whole(s, at, folder, kept_only=False):
    """The rows of a county with every column of its settings. A column that was added after the download is asked for alone, without the
    outlines, which are nearly all of it, and kept in `more`. Its rows mostly come in the same order. The address and the kind are asked for
    again, to be sure of that, and a row that is not found for certain gets nothing. kept_only: for a slow server, do without them."""
    c = s["columns"]
    asked = wanted(c)
    done = f"{folder}/done.json"
    if not os.path.exists(done):
        yield from table(s, at, asked, folder)
        return
    with open(done) as f:
        have = json.load(f).get("columns")
    if have is None:
        with gzip.open(f"{folder}/00000.json.gz") as f:
            have = {k for row in json.load(f) for k in row}
    added = [k for k in asked if k not in have and k not in (c.get("shape"), c.get("point"))]
    if not added or kept_only:
        yield from table(s, at, asked, folder)
        return
    same = [k for k in wanted({k: c[k] for k in ("address", "type") if k in c}) if k not in added]
    more = table(s, {**at, "bare": True}, [*same, *added], f"{folder}/more")
    of = lambda row: tuple(row.get(k) for k in same)
    give = lambda row, new: {**row, **{k: new.get(k) for k in added}}
    rows, old, late = 0, [], []
    for row, new in itertools.zip_longest(table(s, at, asked, folder), more):
        rows += row is not None
        if row and new and of(row) == of(new):
            yield give(row, new)
        else:
            old += [row] if row else []
            late += [new] if new else []
    # The rest came in another order. An address that is there once in both is the same home.
    often = collections.Counter(map(of, old))
    by, count = {of(new): new for new in late}, collections.Counter(map(of, late))
    strange = 0
    for row in old:
        k = of(row)
        sure = any(k) and often[k] == count[k] == 1
        strange += not sure
        yield give(row, by[k]) if sure else row
    print(f"{folder}: {', '.join(added)} added to {rows - strange:,} of {rows:,} rows", flush=True)
    if strange > 0.02 * rows:
        raise RuntimeError(
            f"{folder}: the table has changed since the download. Move the folder away and fetch it again"
        )


@dataclass
class Record:
    """What the tax office says about one home, and where: the outline of its land, or only a point."""

    rings: list | None  # rings of local metres, the first corner not repeated
    spot: tuple  # x, y
    kind: str  # house, or flat: one of several homes in a building
    values: dict  # only what is known
    homes: int = 1
    address: str = ""


def number(value, low, high, whole=False):
    """A number between two bounds, or None: assessors write 0 for what they do not know."""
    try:
        n = float(str(value).replace(",", ""))
    except ValueError:
        return None
    if not low <= n <= high:
        return None
    return round(n) if whole or n == round(n) else round(n, 2)


def storeys(text, pattern):
    """'2 1/2 Story' is 2.5, with a pattern such as (\\d+)( 1/2)? Story."""
    if not pattern or text is None:
        return text
    found = re.search(pattern, str(text))
    return float(found[1]) + (0.5 if found.lastindex > 1 and found[2] else 0) if found else None


def halves(n):
    """2.1 and 1.8 are ways to write an attic. Nobody says that of a house: 2, or 2 and a half."""
    return n and number(round(2 * n) / 2, 1, 110)


def year_of(value):
    """2026 of 2026, of "2026.01", and of the milliseconds of a map server. Those are the day of a county's copy in Utah, where the tax roll
    of a year is ready on 22 May: a copy from before that day holds the values of the year before."""
    try:
        n = float(value)
    except (TypeError, ValueError):
        return None
    if n > 1e11:
        at = day(n / 1000)
        n = int(at[:4]) - (at[5:] < "05-22")
    return number(int(n), 1990, datetime.date.today().year + 1, True)


def rough(n):
    """Three digits say enough about a piece of land, and pack better."""
    return n and round(round(n, 2 - math.floor(math.log10(n))))


def lot(value, unit):
    """Square feet of land. A record in another unit than it says is found later, by the outline of the land."""
    n = number(value, 0.001, 1e9)
    return rough(number(n * (ACRE if unit == "acres" else 1), 300, 1000 * ACRE)) if n else None


def dollars(row, columns, low, high, step):
    """The sum of these columns. One that is empty or 0 would make it too small, so then there is none."""
    parts = [number(row.get(k), 1, high) for k in ([columns] if isinstance(columns, str) else columns)]
    total = number(sum(parts), low, high) if parts and all(parts) else None
    return total and round(total / step) * step


def read(row, s):
    """{value: number} of a row. What is missing or cannot be true is left out."""
    c = s["columns"]
    has = lambda k: row.get(c[k]) if k in c else None
    full, half = number(has("baths"), 0.5, 30), number(has("half_baths"), 1, 20) or 0
    found = {
        "year": number(has("year"), 1620, datetime.date.today().year, True),
        "area": number(has("area"), 200, 40_000, True),
        "beds": number(has("beds"), 1, 30, True),
        "baths": number(full + half / 2, 0.5, 30) if full else None,  # 2, not 2.0
        "storeys": halves(number(storeys(has("storeys"), s.get("storeys")), 1, 110)),
        "wall": WALLS.index(s["walls"][has("wall")]) if has("wall") in s.get("walls", {}) else None,
        "lot": lot(has("lot"), s.get("units_of_land", {}).get(has("lot_unit"), s.get("lot_in", "sqft"))),
        "worth": dollars(row, c.get("worth", []), 10_000, 2e8, 1000),
        "tax": dollars(row, c.get("tax", []), 50, 5e6, 1),
        "worth_year": year_of(has("worth_year")),
        "tax_year": year_of(has("tax_year")),
    }
    return {k: v for k, v in found.items() if v is not None}


def address(row, s):
    columns = s["columns"].get("address", [])
    words = [str(row.get(c) or "").strip() for c in ([columns] if isinstance(columns, str) else columns)]
    text = " ".join(" ".join(words).split())
    if pattern := s.get("address"):  # San Francisco writes "0000 2801 LEAVENWORTH         ST0000"
        found = re.search(pattern, text)
        text = " ".join(filter(None, found.groups())) if found else ""
    return title(re.sub(r"^0+(?=\d)", "", text))


def homes_in(rows, s, projection, places=None):
    """(the homes among the rows, {why: rows left out})."""
    out, left = [], collections.Counter()
    c, types = s["columns"], s.get("types")
    for row in rows:
        word = " ".join(str(row.get(c.get("type", "")) or "").split())
        flat = "flats" in s and re.search(s["flats"], word, re.IGNORECASE)
        kind = types.get(word) if types else "flat" if flat else "house"
        if not kind:
            left["not a home"] += 1
            continue
        values = read(row, s)
        if not values.keys() & {"year", "area"}:
            left["neither year nor size"] += 1
            continue
        if kind != "flat" and number(row.get(c.get("area", "")), 1, HOUSE - 1):
            left["smaller than a home"] += 1  # the record is of a shed or a garage, and so is its year
            continue
        at = places.get(str(row[c["key"]])) if places is not None else place(row, c, projection)
        if not at and kind == "flat":  # its land is often listed once for the whole building, so a point has to do
            at = place(row, c, projection)
        if not at:
            left["no position"] += 1
            continue
        if at[0]:
            measure(values, at[0], s, left)
        homes = int(kind) if kind.isdigit() else number(row.get(c.get("units", "")), 1, 5000, True) or 1
        out.append(Record(*at, "flat" if kind == "flat" else "house", values, homes, address(row, s)))
    return out, left


def measure(values, rings, s, left):
    """Put the size of the land beside its outline: one that is half or twice as large is of other land too, or in another unit."""
    feet = abs(sum(signed_area(r) for r in rings)) / FOOT  # a hole runs the other way round
    if s.get("lot_from") == "outline":
        if size := lot(feet, "sqft"):
            values["lot"] = size
    elif "lot" in values and not feet / 2 <= values["lot"] <= feet * 2:
        del values["lot"]
        left["(only the lot) does not fit the outline of the land"] += 1


def dated(homes, s, changed, fetched):
    """Give money the year it is of, where the source says that once for all of it. `until` is when that stops being true. Money of a year
    long gone is left out, and so is the tax of a year that had not ended at the download: it may only be proposed."""
    years = s.get("years", {})
    good = years.get("from", "") <= changed <= years.get("until", "9999")
    for h in homes:
        for k in DATED:
            if f"{k}_year" not in h.values and k in years and good:
                h.values[f"{k}_year"] = years[k]
            year = h.values.get(f"{k}_year", 0)
            if k not in h.values or year < OLDEST or (k == "tax" and year >= int(fetched[:4])):
                h.values.pop(k, None)
                h.values.pop(f"{k}_year", None)


def one_year(matched):
    """{"worth": 2026} where all of a county is of one year. It is then said once, and not for each home."""
    out = {}
    for k in DATED:
        all_years = {v[f"{k}_year"] for v, _, _ in matched.values() if k in v}
        if len(all_years) == 1:
            out[k] = all_years.pop()
            for v, _, _ in matched.values():
                v.pop(f"{k}_year", None)
    return out


def place(row, c, projection):
    """(rings, spot) of a row in local metres, or None."""
    if row.get("rings"):
        rings = [[projection.to_local(lat, lon) for lon, lat in r[:-1]] for r in row["rings"] if len(r) > 3]
        return (rings, rings[0][0]) if rings else None
    lon, lat = row.get("spot") or (row.get(c.get("lon", "")), row.get(c.get("lat", "")))
    try:
        lon, lat = float(lon), float(lat)
    except (TypeError, ValueError):
        return None
    return (None, projection.to_local(lat, lon)) if abs(lat) > 1 and abs(lon) > 1 else None


@dataclass
class Building:
    """A building of a square, or one home of a row of townhouses."""

    square: str
    ring: list  # local metres, the first corner not repeated
    spot: tuple  # a point inside
    area: float
    row: int = -1  # the same number for all homes of a row


def outline(b):
    """Corners of a building in metres from the corner of its square: one list, or one for each home of a row."""
    if b[1] != ROW:
        steps = itertools.accumulate(b[3][::2]), itertools.accumulate(b[3][1::2])
        return [[(x / 10, y / 10) for x, y in zip(*steps)]]
    x, y, length, depth, angle, side = (v / 10 if n < 4 else v for n, v in enumerate(b[3][:6]))
    homes = b[3][6] if len(b[3]) > 6 else max(2, math.floor(length / HOME + 0.5))
    u, v, wide = -math.cos(angle) * side, -math.sin(angle) * side, length / homes
    edge = lambda a, d: (x + a * u - d * v, y + a * v + d * u)
    return [
        [edge(a, -depth / 2), edge(a + wide, -depth / 2), edge(a + wide, depth / 2), edge(a, depth / 2)]
        for a in (n * wide - length / 2 for n in range(homes))
    ]


def middle(ring):
    """A point well inside: the centre of the area, or where a building bends, the middle of its widest part at that height."""
    x0, y0 = ring[0]
    sx = sy = total = 0
    for (x, y), (u, v) in zip(ring, ring[1:] + ring[:1]):
        cross = (x - x0) * (v - y0) - (u - x0) * (y - y0)
        total += cross
        sx += (x + u - 2 * x0) * cross
        sy += (y + v - 2 * y0) * cross
    if not total:
        return ring[0]
    at = x0 + sx / total / 3, y0 + sy / total / 3
    if inside(at, ring):
        return at
    hits = sorted(
        x + (at[1] - y) * (u - x) / (v - y)
        for (x, y), (u, v) in zip(ring, ring[1:] + ring[:1])
        if (y > at[1]) != (v > at[1])
    )
    _, a, b = max(((b - a, a, b) for a, b in zip(hits[::2], hits[1::2])), default=(0, *ring[0]))
    return ((a + b) / 2, at[1]) if hits else ring[0]


def box(ring):
    xs, ys = zip(*ring)
    return min(xs), min(ys), max(xs), max(ys)


def buildings(folder, code):
    """Every building of a county big enough to be a home."""
    squares = match.read(f"{folder}/{code}.json.gz")["squares"]
    out, rows = [], 0
    for key, found in match.buildings(folder, code, squares):
        i, j = (int(n) * TILE for n in key.split("_"))
        for b in found:
            rows += b[1] == ROW
            for ring in outline(b) if b[3] else []:
                ring = [(x + i, y + j) for x, y in ring]
                if (area := abs(signed_area(ring))) >= SMALL:
                    out.append(Building(key, ring, middle(ring), area, rows if b[1] == ROW else -1))
    return out


def grid(things, ring):
    """{cell: [number of each thing that touches it]}. ring(thing) is its outline."""
    cells = collections.defaultdict(list)
    for n, t in enumerate(things):
        x0, y0, x1, y1 = (int(v // CELL) for v in box(ring(t)))
        if (x1 - x0) * (y1 - y0) > 10_000:
            continue  # a forest or a ranch of 40 square kilometres
        for x in range(x0, x1 + 1):
            for y in range(y0, y1 + 1):
                cells[x, y].append(n)
    return cells


def cell(point):
    return int(point[0] // CELL), int(point[1] // CELL)


def share(b, rings):
    """How much of a building lies on a piece of land, by its middle and its corners, each pulled in."""
    x, y = b.spot
    points = [b.spot, *((x + INNER * (u - x), y + INNER * (v - y)) for u, v in b.ring)]
    return sum(on_land(p, rings) for p in points) / len(points)


def on_land(point, rings):
    return sum(inside(point, r) for r in rings) % 2 == 1  # a second ring is a hole, or another piece


INNER = 0.7  # corners are pulled in this far: two maps are often a metre apart, which is a lot on a narrow city plot
ON = 0.8  # so many of these points must lie on the land
SECOND = 0.6  # the next building on the same land must be smaller than this share of the first


def one_home(group):
    """The records of one piece of land, as what they are: flats, or one house. Some offices list each shed of a house as a building. The
    house is then the largest by far. Where none is, nobody knows which one it is."""
    if len(group) == 1:
        return group
    if any(h.kind == "flat" for h in group) or len({h.address for h in group}) > 1:
        for h in group:
            h.kind = "flat"
        return group
    first, second, *_ = sorted(group, key=lambda h: -h.values.get("area", 0))
    large = first.values.get("area", 0)
    return [first] if large >= HOUSE and second.values.get("area", 0) <= SECOND * large else []


def by_land(homes, found):
    """{number of a building: [records]} where the outline of the land is known, and {why: pieces of land left out}."""
    land = collections.defaultdict(list)
    for h in homes:
        land[tuple((round(x, 1), round(y, 1)) for x, y in h.rings[0])].append(
            h
        )  # flats of one building often repeat the same outline
    left = collections.Counter()
    for key, group in list(land.items()):
        land[key] = one_home(group)
        if not land[key]:
            del land[key]
            left["several buildings in the records of one home"] += 1
    land = list(land.values())
    cells = grid(land, lambda group: group[0].rings[0])
    on, strange = collections.defaultdict(list), set()
    for n, b in enumerate(found):
        here = [g for g in cells[cell(b.spot)] if on_land(b.spot, land[g][0].rings)]
        if len(here) == 1:
            enough = share(b, land[here[0]][0].rings) >= ON
            (on[here[0]].append(n) if enough else strange.add(here[0]))
        else:
            strange.update(here)  # two pieces of land on top of each other
    out = {}
    for g, group in enumerate(land):
        first, *rest = sorted(on[g], key=lambda n: -found[n].area) or [None]
        if first is None:
            left["a building that is partly on other land" if g in strange else "no building on the land"] += 1
        elif g in strange:
            left["a building that is partly on other land"] += 1
        elif rest and found[rest[0]].area > SECOND * found[first].area:
            left["two large buildings on the land"] += 1
        else:
            out[first] = group
    return out, left


def by_point(homes, found):
    """The same where only a point is known. It counts only inside a building: beside one it may be the neighbour's."""
    cells = grid(found, lambda b: b.ring)
    out, left = collections.defaultdict(list), collections.Counter()
    for h in homes:
        here = [n for n in cells[cell(h.spot)] if inside(h.spot, found[n].ring)]
        if len(here) == 1:
            out[here[0]].append(h)
        else:
            left["the point is not in a building" if not here else "two buildings at the point"] += 1
    return out, left


def certain(given, found):
    """{number of a building: (values, homes, address)}, where nothing speaks against the match, and {why: buildings left out}."""
    out, left = {}, collections.Counter()
    for n, group in given.items():
        b = found[n]
        if len(group) > 1:
            if any(h.kind != "flat" for h in group):
                left["several homes, but not flats"] += 1
                continue
            # Their rooms and sizes differ, so only what holds for all of them is kept.
            same = {k: {h.values.get(k) for h in group} for k in ("year", "wall")}
            values = {k: v.copy().pop() for k, v in same.items() if len(v) == 1 and None not in v}
            out[n] = values, sum(h.homes for h in group), ""
        else:
            h = group[0]
            if h.kind == "flat":
                left["one flat of a building"] += 1
                continue
            if "area" in h.values and h.homes == 1:
                floors = h.values.get("storeys", 3)
                metres = h.values["area"] * FOOT
                # Living area cannot be larger than the floors with a cellar, nor so small that the building is another one.
                if not 0.25 * b.area <= metres <= 1.25 * b.area * (math.ceil(floors) + 1):
                    left["the size does not fit the building"] += 1
                    continue
            if h.values.get("lot", math.inf) * FOOT < 0.8 * b.area:
                del h.values["lot"]  # the house is larger than its land: a share of a yard, or another unit
                left["(only the lot) is smaller than the building"] += 1
            out[n] = h.values, h.homes, h.address
    # A row is split into homes by a rule. It is right only when every piece has a record of its own.
    rows = collections.Counter(b.row for b in found if b.row >= 0)
    have = collections.Counter(found[n].row for n in out if found[n].row >= 0)
    for n in [n for n in out if found[n].row >= 0 and have[found[n].row] < rows[found[n].row]]:
        del out[n]
        left["a row that is split in another way"] += 1
    return {n: v for n, v in out.items() if v[0]}, left


def pack(matched, found):
    """(bytes, {square: [where, how long, homes]}): each square gzipped on its own, one after another."""
    squares, out, index = collections.defaultdict(list), b"", {}
    for n, (values, homes, where) in matched.items():
        b = found[n]
        i, j = map(int, b.square.split("_"))
        squares[b.square].append(
            (round((b.spot[0] - i * TILE) * 10), round((b.spot[1] - j * TILE) * 10), values, homes, where)
        )
    for key, rows in sorted(squares.items()):
        rows.sort(key=lambda r: (re.sub(r"^\S+ ", "", r[4]), r[4], r[:2]))  # by street: that packs best
        piece = {"x": [r[0] for r in rows], "y": [r[1] for r in rows]}
        for name in (*VALUES, *(f"{k}_year" for k in DATED)):
            if any(name in r[2] for r in rows):
                piece[name] = [r[2].get(name, 0) for r in rows]
        if any(r[3] > 1 for r in rows):
            piece["homes"] = [r[3] for r in rows]
        piece["address"] = [r[4] for r in rows]
        data = gzip.compress(json.dumps(piece, separators=(",", ":"), ensure_ascii=False).encode(), 9, mtime=0)
        index[key] = [len(out), len(data), len(rows)]
        out += data
    return out, index


def spots(s, at, folder, projection):
    """{key: (rings, spot)} from the table that says where each parcel is, when that is another one. It may be of another publisher, with
    terms of its own."""
    c, out = at["columns"], {}
    s = {k: v for k, v in s.items() if k != "terms_at"} | {k: at[k] for k in ("kind", "says", "terms_at") if k in at}
    for row in table(s, at, wanted(c), folder):
        if found := place(row, c, projection):
            out[str(row[c["key"]])] = found
    return out


def give(homes, found):
    """{number of a building: [records]}, and {why: left out}: by the outline of the land where we have it, and by a point for the rest."""
    given, left = by_land([h for h in homes if h.rings], found)
    more, why = by_point([h for h in homes if not h.rings], found)
    for n, group in more.items():
        if n not in given:
            given[n] = group
        elif all(h.kind == "flat" for h in (*group, *given[n])):  # one flat stands for the land of all
            given[n] = [*given[n], *group]
        else:
            left["a point on land that has a record"] += len(group)
    left.update(why)
    return given, left


def county(s, name, code, folders, kept_only=False):
    us, raw, out = folders
    projection = Projection(*match.read(f"{us}/{code}.json.gz")["origin"])
    at, s = {**s.get("table", {}), **s["counties"][code]}, of(s, code)
    places = None
    if "places" in s:
        where = {**s["places"], **s["counties"][code].get("places", {})}
        own = f"{code}-places" if "places" in s["counties"][code] else "places"
        places = spots(s, where, f"{raw}/{name}/{own}", projection)
    folder = f"{raw}/{name}/{code}"
    homes, left = homes_in(whole(s, at, folder, kept_only), s, projection, places)
    with open(f"{folder}/done.json") as f:
        run = json.load(f)
    dated(homes, s, run["changed"] or run["fetched"], run["fetched"])
    found = buildings(us, code)
    given, why = give(homes, found)
    matched, more = certain(given, found)
    left.update(why)
    left.update(more)
    years = one_year(matched)
    data, index = pack(matched, found)
    source = {k: s[k] for k in CREDIT if k in s} | {
        "date": s.get("date") or run["changed"],
        "fetched": run["fetched"],
    }
    known = {k: n for k in VALUES if (n := sum(k in v for v, _, _ in matched.values()))}
    about = {
        "source": source,
        "sure": "recorded",
        "match": "land" if any(h.rings for h in homes) else "point",  # how a record was given to a building
        "count": len(matched),
        "known": known,
        **({"years": years} if years else {}),
        **({"note": s["note"]} if "worth" in known else {}),
        **({"lot": "outline"} if s.get("lot_from") == "outline" else {}),
        "squares": index,
    }
    os.makedirs(out, exist_ok=True)
    with open(f"{out}/{code}.facts.pack", "wb") as f:
        f.write(data)
    small = tiles.write_json(f"{out}/{code}.facts.json.gz", about)
    lengths = sorted(n for _, n, _ in index.values()) or [0]
    print(
        f"{code}: {len(homes):,} homes in the records, {sum(len(given[n]) for n in matched):,} of them on {len(matched):,} buildings "
        f"({sum(len(given[n]) for n in matched) / max(1, len(homes)):.0%}). Known: {about['known']}. Pack {len(data) / 1e6:.1f} MB, a square {lengths[len(lengths) // 2] / 1e3:.1f} KB, "
        f"largest {lengths[-1] / 1e3:.1f} KB, index {small / 1e3:.0f} KB. Left out: {dict(left.most_common())}",
        flush=True,
    )


def ready(folder):
    """{state: [county codes]} that may go online. A source with "upload": false waits for the owner's yes to its terms. A file that does
    not say whom to credit, and under which terms, stops all of it."""
    may = set()
    for path in glob.glob("sources/homes/*.json"):
        with open(path) as f:
            s = json.load(f)
        check(s, path)
        if s.get("upload", True):
            may |= set(s["counties"])
    out = {}
    for name in sorted(os.listdir(folder)):
        if name.endswith(".facts.json.gz") and name[:5] in may:
            source = match.read(f"{folder}/{name}").get("source", {})
            if not all(source.get(k) for k in CREDIT if k != "credit"):
                raise ValueError(f"{name} does not say whose data it is, or under which terms")
            out.setdefault(name[:2], []).append(name[:5])
    return out


def upload(store, folder=OUT, touched=None):
    return sync.sync(store, folder, parts=PART, ready=ready, touched=touched)


def main(given=None):
    parser = argparse.ArgumentParser(prog="python -m pipeline.facts")
    parser.add_argument("source")
    parser.add_argument("codes", nargs="*", help="county codes, or all of the source")
    for name, folder in (("--us", US), ("--raw", RAW), ("--out", OUT)):
        parser.add_argument(name, default=folder)
    parser.add_argument("--kept", action="store_true", help="ask for no columns that were added after the download")
    a = parser.parse_args(given)
    path = f"sources/homes/{a.source}.json"
    with open(path) as f:
        s = json.load(f)
    check(s, path)
    with records.job("facts", lambda files: records.inside(files, lambda d: d["source"]["date"]), real=a.out == OUT):
        for code in a.codes or s["counties"]:
            county(s, a.source, code, (a.us, a.raw, a.out), a.kept)


if __name__ == "__main__":
    if sys.argv[1:] == ["upload"]:
        store = sync.R2()
        with sync.recorded(store, "facts-upload") as done:
            sent = upload(store, touched=(changed := set()))
            done.changed(len(changed), *sent)
            print(f"{sent[0]} files, {sent[1]} bytes sent")
    else:
        main()
