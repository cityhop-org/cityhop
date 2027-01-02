"""What each source covers, how much of it there is and how old it is: python -m pipeline.coverage [--sold FOLDER] [--facts FOLDER]

Writes web/coverage.json.gz for the "What covers this place" window. Nothing in it is typed by hand:
- whether a county has a source comes from the live lists of the site, us/versions/<state>.json
- how much comes from our own files, and only when they are the very files that are live (same fingerprint)
- "data" is the date of the data itself, as the source gives it. "built" is the day we made the file: its modification time, which is
  right because the build writes each file in place and never copies one. Both are null when not known.

{"made": day, "dates": [text, ...], "sources": [{id, name, by, url, unit, about, part, planned}, ...],
 "places": {code or town: {"name", "state", "in": county of a town, "has": {position in sources: [how much, position in dates, position in dates]}}},
 "shapes": {code: [[x, y, step, step, ...], ...]}, "size": [width, height]}

A new source needs one entry in SOURCES, and a file per county or town."""

import argparse
import collections
import datetime
import functools
import glob
import gzip
import json
import math
import os
from concurrent.futures import ProcessPoolExecutor

from . import facts, sync, tiles, water
from .sources import download

US, SOLD, FACTS, TOWN_DATA, OUT = "us", "sold", "facts", "public-data", "web/coverage.json.gz"
SITE, MEMORY = "https://cityhop.cityhop.workers.dev/us", "raw/us/coverage.json"
TOWNS = {"nyc": {"name": "New York (Manhattan, part)", "state": "NY", "county": "36061"}}
WIDE = 1100  # units across the map of the US


def read(path):
    with gzip.open(path) as f:
        return json.load(f)


@functools.cache
def osm_date():
    """The moment the US map file was true, from the file itself."""
    import osmium

    return osmium.io.Reader("raw/bulk/osm/us.osm.pbf").header().get("osmosis_replication_timestamp")[:10]


def with_price(d):
    return sum("value" in z for z in d.get("prices", {}).get("zips", {}).values())


def with_value(d):
    return sum(a[0] is not None for a in d.get("prices", {}).get("areas", []))


def objects(d):
    return sum(map(len, d["squares"].values()))


class Town:
    """A town that is published with the site, read from its own files."""

    def __init__(self, folder):
        self.folder = folder
        found = read(f"{folder}/dates.json.gz")
        self.dates, self.built = {r["what"]: r["date"] for r in found["rows"]}, found["built"]

    @functools.cached_property
    def squares(self):
        return [read(p) for p in glob.glob(f"{self.folder}/*_*.json.gz")]

    def file(self, name):
        path = f"{self.folder}/{name}.json.gz"
        return read(path) if os.path.exists(path) else {}


# part: what the live list calls it. file: the ending of our own file of it. count(content) gives how much, 0 meaning none, and
# date(content) the date of the data. town(Town) gives both for a town, or "county": the same as the county around it.
SOURCES = [
    {
        "id": "map",
        "name": "Streets and buildings",
        "by": "OpenStreetMap",
        "url": "https://www.openstreetmap.org/copyright",
        "unit": "buildings",
        "about": "Streets, outlines, shops and some heights, mapped by volunteers",
        "part": "map",
        "file": "json.gz",
        "count": lambda d: d["buildings"],
        "date": lambda d: osm_date(),
        "town": lambda t: (sum(len(s["b"]) for s in t.squares), t.dates.get("Streets, buildings, shops")),
    },
    {
        "id": "hills",
        "name": "Hills",
        "by": "USGS and AWS Terrain Tiles",
        "url": "https://registry.opendata.aws/terrain-tiles/",
        "unit": "squares",
        "about": "Ground heights from several public surveys of different years",
        "part": "map",
        "file": "json.gz",
        "count": lambda d: len(d["squares"]),
        "date": lambda d: None,
        "town": lambda t: (len(t.squares), None),
    },
    {
        "id": "water",
        "name": "Water and beaches",
        "by": "US Census, OpenStreetMap",
        "url": "https://www.census.gov/geographies/mapping-files/time-series/geo/tiger-line-file.html",
        "unit": "squares with water",
        "about": "Sea, lakes and rivers. Beaches, fountains and the ponds that the Census leaves out are from OpenStreetMap",
        "part": "water",
        "file": "water.json.gz",
        "count": lambda d: len(d["squares"]),
        "date": lambda d: str(water.YEAR),
        "town": lambda t: (len(t.file("water").get("squares", {})), str(water.YEAR)),
    },
    {
        "id": "addr",
        "name": "House numbers",
        "by": "US Census",
        "url": "https://www.census.gov/geographies/mapping-files/time-series/geo/tiger-line-file.html",
        "unit": "streets",
        "about": "First and last number of each block",
        "part": "addr",
        "file": "addr.json.gz",
        "count": len,
        "date": lambda d: str(water.YEAR),
        "town": "county",
    },
    {
        "id": "prices",
        "name": "Typical home prices",
        "by": "Zillow Research",
        "url": "https://www.zillow.com/research/data/",
        "unit": "zip codes",
        "about": "Typical for a zip code, not the price of a home",
        "part": "around",
        "file": "around.json.gz",
        "count": with_price,
        "date": lambda d: d["prices"]["month"],
        "town": lambda t: (with_price({"prices": t.file("prices")}), t.dates.get("Typical prices")),
    },
    {
        "id": "values",
        "name": "Home values by neighbourhood",
        "by": "US Census",
        "url": "https://www.census.gov/programs-surveys/acs",
        "unit": "areas",
        "about": "Five-year averages from a survey",
        "part": "around",
        "file": "around.json.gz",
        "count": with_value,
        "date": lambda d: d["prices"]["years"],
        "town": lambda t: (with_value({"prices": t.file("prices")}), t.file("prices").get("years")),
    },
    {
        "id": "sold",
        "name": "Homes sold",
        "by": "Public sale records",
        "url": "https://github.com/cityhop-org/cityhop/blob/main/docs/housing.md",
        "unit": "sales",
        "about": "Only where a government lets anyone reuse its records",
        "part": "sold",
        "file": "sold.json.gz",
        "count": lambda d: d["count"],
        "date": lambda d: d["newest"],
        "town": lambda t: (
            sum(len(sales) for s in t.squares for *_, sales in s.get("s", [])),
            t.dates.get("Condo and co-op sales"),
        ),
    },
    {
        "id": "facts",
        "name": "Size, rooms and year built",
        "by": "State and county tax offices",
        "url": "https://github.com/cityhop-org/cityhop/blob/main/docs/home-facts.md",
        "unit": "buildings",
        "about": "Only where a tax office lets anyone reuse its records, and only where a record surely is of that building",
        "part": "facts",
        "file": "facts.json.gz",
        "count": lambda d: d["count"],
        "date": lambda d: d["source"]["date"],
        "town": lambda t: (0, None),
    },
    {
        "id": "schools",
        "name": "Schools",
        "by": "National Center for Education Statistics",
        "url": "https://nces.ed.gov/ccd/",
        "unit": "schools",
        "about": "Public schools, and the private ones that answered a survey two years older. No test results",
        "part": "schools",
        "file": "schools.json.gz",
        "count": lambda d: sum(len(s) == 10 for s in d["schools"]),  # a longer one stands in another county
        "date": lambda d: d["years"]["public"].replace("-", " to 20"),  # the page would read 2025-26 as a month
        "town": "county",
    },
    {
        "id": "districts",
        "name": "School districts",
        "by": "National Center for Education Statistics",
        "url": "https://nces.ed.gov/programs/edge/Geographic/DistrictBoundaries",
        "unit": "districts",
        "about": "Their borders, drawn up to 5 m off. Counts those right beside a county too. Near a border, ask the district",
        "part": "districts",
        "file": "districts.json.gz",
        "count": lambda d: len(d["districts"]),
        "date": lambda d: d["year"].replace("-", " to 20"),
        "town": "county",
    },
    {
        "id": "zones",
        "name": "School zones",
        "by": "States, cities and school districts",
        "url": "https://github.com/cityhop-org/cityhop/blob/main/docs/school-zones.md",
        "unit": "zones",
        "about": "Which school an address belongs to. Only where the publisher lets anyone reuse it, and never older than three years",
        "part": "zones",
        "file": "zones.json.gz",
        "count": lambda d: len(d["zones"]),
        "date": lambda d: d["year"].replace("-", " to 20"),
        "town": "county",
    },
    {
        "id": "flood",
        "name": "Flood zones",
        "by": "FEMA",
        "url": "https://github.com/cityhop-org/cityhop/blob/main/docs/flood-and-fire.md",
        "unit": "kinds of zone",
        "about": "FEMA's National Flood Hazard Layer, drawn up to 10 m off. Some counties have no digital map, and then the card says so",
        "part": "flood",
        "file": "flood.json.gz",
        "count": lambda d: len(d["zones"]),
        "date": lambda d: d["published"],
        "town": lambda t: (0, None),
    },
    {
        "id": "fire",
        "name": "Wildfire risk",
        "by": "US Forest Service",
        "url": "https://wildfirerisk.org",
        "unit": "squares",
        "about": "Squares of 240 m, compared with the rest of the country. For an area, not for one home",
        "part": "fire",
        "file": "fire.json.gz",
        "count": lambda d: sum(len(r) - r.count(".") for r in d["rows"]),
        "date": lambda d: d["made"],
        "town": lambda t: (0, None),
    },
    {
        "id": "people",
        "name": "Around here",
        "by": "US Census, American Community Survey",
        "url": "https://github.com/cityhop-org/cityhop/blob/main/docs/around-here.md",
        "unit": "areas",
        "about": "Own or rent, ages, households, income and the way to work, as averages of five years for areas of about 4,000 people",
        "part": "people",
        "file": "people.json.gz",
        "count": lambda d: len(d["rings"]),
        "date": lambda d: d["years"],
        "town": "county",
    },
    {
        "id": "photo",
        "name": "Aerial photos",
        "by": "USGS",
        "url": "https://www.usgs.gov/programs/national-geospatial-program/national-map",
        "unit": "squares",
        "about": "Ground and roof colours, from flights of different years. Elsewhere they are painted from the map",
        "part": "photo",
        "file": "photo.json.gz",
        "count": lambda d: len(d["squares"]),
        "date": lambda d: None,
        "town": lambda t: (len(glob.glob(f"{t.folder}/*[0-9].webp")), None),
    },
    {
        "id": "towers",
        "name": "Measured heights and building years",
        "by": "NYC Open Data",
        "url": "https://opendata.cityofnewyork.us",
        "unit": "buildings",
        "about": "Elsewhere a height is from the map or estimated",
        "part": None,
        "town": lambda t: (
            sum(1 for s in t.squares for y in s.get("y", []) if y),
            t.dates.get("Building heights and years"),
        ),
    },
    {
        "id": "trees",
        "name": "Trees counted one by one",
        "by": "NYC Open Data",
        "url": "https://opendata.cityofnewyork.us",
        "unit": "trees",
        "about": "Elsewhere trees are from the map, or estimated",
        "part": None,
        "town": lambda t: (sum(len(s.get("t", [])) // 2 for s in t.squares), t.dates.get("Trees")),
    },
    {
        "id": "scan",
        "name": "Trees from laser scans",
        "by": "USGS",
        "url": "https://www.usgs.gov/3d-elevation-program",
        "unit": "trees",
        "about": "Place, height and width of each, in a few test areas. The kind of tree is a guess",
        "part": "trees",
        "file": "trees.json.gz",
        "count": lambda d: sum(n for *_, n in d["squares"].values()),
        "date": lambda d: d["flown"],
        "town": lambda t: (0, None),
    },
    {
        "id": "gates",
        "name": "Gates and bollards",
        "by": "OpenStreetMap",
        "url": "https://www.openstreetmap.org/copyright",
        "unit": "gates",
        "about": "Across streets, driveways and paths. What they look like is mostly a guess",
        "part": "gates",
        "file": "gates.json.gz",
        "count": objects,
        "date": lambda d: d["updated"],
        "town": lambda t: (0, None),
    },
    {
        "id": "parts",
        "name": "Domes, towers and spires",
        "by": "OpenStreetMap",
        "url": "https://www.openstreetmap.org/copyright",
        "unit": "buildings",
        "about": "Buildings that someone drew piece by piece, with the heights and roofs they gave",
        "part": "parts",
        "file": "parts.json.gz",
        "count": objects,
        "date": lambda d: d["updated"],
        "town": lambda t: (objects(t.file("parts") or {"squares": {}}), (t.file("parts") or {}).get("updated")),
    },
    {
        "id": "objects",
        "name": "Street lights, signs and bins",
        "by": "Mapillary",
        "url": "https://www.mapillary.com",
        "unit": "objects",
        "about": "Found in street photos that people upload",
        "part": "objects",
        "file": "objects.json.gz",
        "count": objects,
        "date": lambda d: d["updated"],
        "town": lambda t: (objects(t.file("objects") or {"squares": {}}), t.file("objects").get("updated")),
    },
]


def live_lists():
    """{county: {part: fingerprint}} of what the site serves now."""
    out = {}
    for path in sorted({c[:2] for c in borders()}):
        out.update(json.loads(download(f"{SITE}/versions/{path}.json")))
    return out


@functools.cache
def borders():
    with open("raw/us/counties.json") as f:
        return json.load(f)


def measure(job):
    """[how much, date of the data] of each source that reads this file."""
    path, ids = job
    content = read(path)
    found = {}
    for s in SOURCES:
        if s["id"] in ids:
            n = s["count"](content)
            found[s["id"]] = [n, s["date"](content) if n else None]
    return path, found


def day(path):
    return datetime.datetime.fromtimestamp(os.path.getmtime(path), datetime.UTC).date().isoformat()


def counties(live, folders, known, memory):
    """{county: {source: [how much, data, built]}}. A file of ours that is not the live one says nothing: null three times."""
    jobs, out = collections.defaultdict(list), {c: {} for c in live}
    for code, parts in live.items():
        for s in SOURCES:
            if s["part"] not in parts:
                continue
            base = f"{folders.get(s['part'], US)}/{code}"
            paths = [f"{base}.{e}" for e in (sync.PARTS | facts.PART).get(s["part"], (s["file"],))]
            out[code][s["id"]] = [None, None, None]
            if all(map(os.path.exists, paths)) and sync.fingerprint(paths, known) == parts[s["part"]]:
                jobs[f"{base}.{s['file']}"].append((code, s["id"]))
    todo = []
    for path, who in jobs.items():
        mark = [os.path.getsize(path), os.stat(path).st_mtime_ns, sorted(i for _, i in who)]
        if memory.get(path, {}).get("mark") != mark:
            memory[path] = {"mark": mark}
            todo.append((path, mark[2]))
    if len(todo) < 50:
        memory |= {path: memory[path] | {"found": found} for path, found in map(measure, todo)}
    else:
        with ProcessPoolExecutor(3) as pool:
            for path, found in pool.map(measure, todo, chunksize=8):
                memory[path]["found"] = found
    for path, who in jobs.items():
        for code, name in who:
            n, date = memory[path]["found"][name]
            if n:
                out[code][name] = [n, date, day(path)]
            else:
                del out[code][name]  # the file is there and holds nothing of this
    return out


def town(key, around_it):
    """({source: [how much, data, built]}, layers of the town as sources of their own)."""
    t, out, more = Town(f"{TOWN_DATA}/{key}"), {}, []
    for s in SOURCES:
        if s["town"] == "county":
            if s["id"] in around_it:
                out[s["id"]] = around_it[s["id"]]
            continue
        n, date = s["town"](t)
        if n:
            out[s["id"]] = [n, date, t.built if s["part"] != "objects" else None]
    for layer in t.file("layers"):
        more.append(
            {
                "id": "layer-" + layer["id"],
                "name": layer["name"],
                "by": layer["source"],
                "url": layer["url"],
                "unit": "places",
                "about": layer["about"],
                "part": None,
            }
        )
        out[more[-1]["id"]] = [len(layer["records"]), layer["updated"], None]
    return out, more


def project(lon, lat):
    """Albers, as most maps of the US use it, with Alaska and Hawaii moved below the south-west."""

    def albers(lon, lat, lon0, lat0, a, b):
        r = math.radians
        n = (math.sin(r(a)) + math.sin(r(b))) / 2
        c = math.cos(r(a)) ** 2 + 2 * n * math.sin(r(a))
        p, p0 = (math.sqrt(c - 2 * n * math.sin(r(v))) / n for v in (lat, lat0))
        return p * math.sin(n * r(lon - lon0)), p0 - p * math.cos(n * r(lon - lon0))

    if lat > 50:
        x, y = albers(lon - 360 if lon > 0 else lon, lat, -154, 50, 55, 65)
        return x * 0.35 - 0.307, y * 0.35 - 0.264
    if lon < -130:
        x, y = albers(lon, lat, -157, 13, 8, 18)
        return x - 0.205, y - 0.3
    return albers(lon, lat, -96, 37.5, 29.5, 45.5)


def shapes(found, wide=WIDE):
    """({county: rings of whole numbers, each point a step from the one before}, [width, height]). Neighbours round the same points the
    same way, so no gaps appear between them."""
    # The far end of the Aleutians would push everything else into a corner.
    near = {
        c: [p[0] for p in v["polygons"] if all(-171 < lon < 0 for lon, _ in p[0])] or [v["polygons"][0][0]]
        for c, v in found.items()
    }
    flat = {c: [[project(*p) for p in ring] for ring in rings] for c, rings in near.items()}
    xs, ys = zip(*(p for rings in flat.values() for ring in rings for p in ring))
    k, x0, y1, out = wide / (max(xs) - min(xs)), min(xs), max(ys), {}
    for code, rings in flat.items():
        kept = []
        for ring in rings:
            points = []
            for x, y in ring:
                q = round((x - x0) * k), round((y1 - y) * k)
                if not points or q != points[-1]:
                    points.append(q)
            if len(points) > 3:
                kept.append(points)
        if not kept:  # a city smaller than a dot still gets one
            x, y = rings[0][0]
            x, y = round((x - x0) * k), round((y1 - y) * k)
            kept = [[(x, y), (x + 1, y), (x + 1, y + 1), (x, y + 1), (x, y)]]
        out[code] = [
            [
                v
                for i, p in enumerate(ring[:-1])
                for v in (p if not i else (p[0] - ring[i - 1][0], p[1] - ring[i - 1][1]))
            ]
            for ring in kept
        ]
    return out, [wide, round((y1 - min(ys)) * k)]


def pack(places, sources, made):
    """Dates are few and repeat, so each is written once."""
    dates, at = [], {}

    def place_of(date):
        if date is None:
            return None
        if date not in at:
            at[date] = len(dates)
            dates.append(date)
        return at[date]

    order = {s["id"]: n for n, s in enumerate(sources)}
    there = {i for p in places.values() for i in p["has"]}
    return {
        "made": made,
        "dates": dates,
        "sources": [
            {k: s[k] for k in ("id", "name", "by", "url", "unit", "about", "part")} | {"planned": s["id"] not in there}
            for s in sources
        ],
        "places": {
            code: {k: p[k] for k in ("name", "state", "in") if k in p}
            | {"has": {order[i]: [n, place_of(d), place_of(b)] for i, (n, d, b) in p["has"].items()}}
            for code, p in places.items()
        },
    }


def remember(path):
    if not os.path.exists(path):
        return {}
    with open(path) as f:
        return json.load(f)


def main(sold=SOLD, taxes=FACTS):
    memory, known = remember(MEMORY), remember(sync.MEMORY)
    found = borders()
    has = counties(live_lists(), {"sold": sold, "facts": taxes}, known, memory)
    with open(MEMORY, "w") as f:
        json.dump(memory, f)
    places = {c: {"name": found[c]["name"], "state": found[c]["state"], "has": has.get(c, {})} for c in sorted(found)}
    sources = list(SOURCES)
    for key, t in TOWNS.items():
        rows, more = town(key, has.get(t["county"], {}))
        sources += more
        places[key] = {"name": t["name"], "state": t["state"], "in": t["county"], "has": rows}
    data = pack(places, sources, datetime.date.today().isoformat())
    data["shapes"], data["size"] = shapes(found)
    size = tiles.write_json(OUT, data)
    print(f"{OUT}: {len(places)} places, {size / 1000:.0f} KB")
    for s in sources:
        here = [p["has"][s["id"]] for p in places.values() if s["id"] in p["has"]]
        print(
            f"  {s['name']}: {len(here)} places, {sum(h[0] or 0 for h in here):,} {s['unit']}, {sum(h[0] is None for h in here)} not counted"
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--sold", default=SOLD, help="folder with the files of make sold")
    parser.add_argument("--facts", default=FACTS, help="folder with the files of make facts")
    a = parser.parse_args()
    main(a.sold, a.facts)
