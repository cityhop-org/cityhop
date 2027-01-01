"""Every place in the US by name, for the search box: python -m pipeline.names

Neighbourhoods, landmarks, parks, stadiums, airports and so on from the US map file, and the places of each finished county
(us/<code>.find.json.gz). Streets are in the list that pipeline/streets.py makes, and towns, zips and states in web/us-places.json.gz.

Writes us/names/<print>/<start>.json.gz, where start is the first letters of the name as the search box spells it, like the street
list: {name: [[county, x, y, direction, kind, fame], ...]}. x, y and direction are where to stand, on a street and facing the place, in
the county's own metres; kind and fame are left out for a shop. A well-known name is also listed under its other words, so that
"wrigley" and "field" both lead to it. Too much for one download is cut finer: that file holds {"": n}, look again with the first n
letters, and the best known names, so that a few letters already find something. <print> also goes to web/us-places.json.gz as "names".

Fame is counted, not chosen: in how many languages the map has the name, whether Wikipedia has an article, what it is and how large.
A chain has none and goes by distance. Run after counties are built: osmium tool needed, about ten minutes."""

import collections
import gzip
import hashlib
import json
import math
import os
import re
import shutil
import subprocess
import sys
from concurrent.futures import ProcessPoolExecutor

from . import records, tiles
from .geo import TILE, Projection
from .streets import start

US, OUT, PLACES = "us", "us/names", "web/us-places.json.gz"
MAP, FOUND, RAW = "raw/bulk/osm/us.osm.pbf", "raw/search/named.osm.pbf", "raw/search/found.json.gz"
WANTED = """nwr/wikidata
nwr/wikipedia
nwr/tourism=attraction,theme_park,museum,zoo,aquarium,viewpoint
nwr/leisure=stadium,park,nature_reserve,water_park,marina
nwr/place=neighbourhood,suburb,quarter,borough,city,town,island,islet,square
nwr/aeroway=aerodrome
nwr/historic=monument,memorial,fort,ruins,castle
nwr/natural=beach,peak
nwr/boundary=national_park
nwr/amenity=university,college
nwr/man_made=lighthouse,bridge
"""
PLACE, HOOD, CITY, PARK, STADIUM, SIGHT, MUSEUM, NATURE, SCHOOL, AIRPORT, STATION, BRIDGE, BUILDING, ISLAND, STREET = (
    range(15)
)  # the page has a word for each
FIRST, STEP, DEEPEST, MOST, BEST = (
    3,
    2,
    21,
    1500,
    40,
)  # letters, letters more each time, rows in a file, and names kept where it is cut
KNOWN = 3  # from this fame on, a name is found by any of its words
SMALL = set(
    "the of and at in on a an for to de la el los las san santa saint street north south east west new park center centre national memorial state county city house building school high church".split()
)


def main_article(t):
    """Whether Wikipedia's article has just this name, so this is the one people mean: "La Jolla", and not "La Jolla, Placentia, California"."""
    return t.get("wikipedia", "").split(":", 1)[-1].replace("_", " ") == t.get("name")


def kind(t):
    """What something is, from its tags. None for what nobody would search for here: borders, roads, rivers, bus routes."""
    g = t.get
    if g("place") in ("neighbourhood", "suburb", "quarter", "borough"):
        return (
            None if g("boundary") == "administrative" and g("type") == "boundary" else HOOD
        )  # a border: the point has the facts
    if g("place") in ("city", "town"):
        return CITY
    if g("place") in ("island", "islet", "archipelago"):
        return ISLAND
    if g("man_made") == "bridge" or g("bridge") and (g("highway") or g("railway")):
        return BRIDGE
    if g("highway") in (
        "primary",
        "secondary",
        "tertiary",
        "residential",
        "unclassified",
        "living_street",
        "pedestrian",
    ) and main_article(t):
        return STREET
    if (
        g("highway")
        or g("route")
        or g("type") in ("route", "route_master", "waterway", "associatedStreet", "network")
        or g("waterway")
        or g("power")
    ):
        return None
    if g("leisure") == "stadium" or g("building") == "stadium":
        return STADIUM
    if g("tourism") in ("museum", "gallery"):
        return MUSEUM
    if (
        g("tourism") in ("attraction", "theme_park", "zoo", "aquarium", "viewpoint", "artwork")
        or g("leisure") == "water_park"
    ):
        return SIGHT
    if g("boundary") in ("national_park", "protected_area") or g("leisure") in (
        "park",
        "nature_reserve",
        "garden",
        "golf_course",
        "dog_park",
    ):
        return PARK
    if g("boundary") or g("admin_level") or g("type") == "boundary":
        return None
    if g("aeroway") in ("aerodrome", "heliport"):
        return AIRPORT
    if (
        g("railway") in ("station", "halt", "stop")
        or g("public_transport")
        or g("amenity") in ("bus_station", "ferry_terminal")
    ):
        return STATION
    if g("railway"):
        return None
    if g("amenity") in ("university", "college", "school", "library"):
        return SCHOOL
    if g("historic") or g("memorial"):
        return SIGHT
    if g("natural") or g("leisure") == "marina" or g("landuse") == "reservoir":
        return NATURE
    if g("place") == "square":
        return SIGHT
    if g("place"):
        return None
    return BUILDING


WORTH = {HOOD: 1, STADIUM: 4, MUSEUM: 1, SIGHT: 1}


def fame(t, what, metres=0):
    """0 for a name only its neighbours know, about 3 with an article in Wikipedia, and up to 40 for the Statue of Liberty."""
    known = bool(t.get("wikidata")), bool(t.get("wikipedia"))
    languages = sum(k.startswith("name:") for k in t)
    points = known[0] + 2 * known[1] + 2 * main_article(t) + min(languages, 30)
    if points:
        people = re.sub(r"\D", "", t.get("population", "").split(".")[0])
        points += (
            WORTH.get(what, 0)
            + 5 * (t.get("tourism") == "theme_park")
            + (min(10, max(0, 4 * math.log10(int(people) / 1e4))) if what == HOOD and int(people or 0) else 0)
            + 3 * (t.get("boundary") == "national_park")
        )
        points += (
            3 * bool(t.get("iata"))
            if what == AIRPORT
            else min(3, math.log10(metres / 1000))
            if what in (PARK, SIGHT) and metres > 1000
            else 0
        )
    return round(points)


def collect(path=FOUND):
    """Everything with a name worth finding: [name, other names, lat, lon, kind, fame, people living there]."""
    import osmium

    boxes, out = {}, []

    def grow(box, x, y):
        box[0], box[1], box[2], box[3] = min(box[0], x), min(box[1], y), max(box[2], x), max(box[3], y)

    untagged = osmium.filter.EmptyTagFilter().enable_for(osmium.osm.NODE)  # the corners of everything, millions of them
    for o in osmium.FileProcessor(path).with_locations().with_filter(untagged):
        box = [999.0, 999.0, -999.0, -999.0]
        if o.is_node():
            grow(box, o.lon, o.lat)
        elif o.is_way():
            for n in o.nodes:
                if n.location.valid():
                    grow(box, n.lon, n.lat)
            if box[0] < 999:
                boxes[o.id] = tuple(box)
        else:
            for m in o.members:
                b = boxes.get(m.ref) if m.type == "w" else None
                if b:
                    grow(box, b[0], b[1])
                    grow(box, b[2], b[3])
        if box[0] > 900 or not len(o.tags) or "name" not in o.tags:
            continue
        t = dict(o.tags)
        what = kind(t)
        wide = (box[2] - box[0]) * 111320 * math.cos(math.radians(box[1])) + (box[3] - box[1]) * 110900
        score = fame(t, what, wide) if what is not None else 0
        if what is None or not score and (what in (BUILDING, STATION, SCHOOL, NATURE) or t.get("historic")):
            continue  # without an article these are in the county's own list, or known to nobody
        others = (
            [
                t[k]
                for k in ("alt_name", "official_name", "short_name", "name:en", "old_name")
                if t.get(k) and t[k] != t["name"]
            ]
            if score >= KNOWN
            else []
        )
        people = re.sub(r"\D", "", t.get("population", "").split(".")[0])
        out.append(
            [
                t["name"],
                [n.strip() for o_ in others for n in o_.split(";") if n.strip()][:5],
                round((box[1] + box[3]) / 2, 6),
                round((box[0] + box[2]) / 2, 6),
                what,
                score,
                int(people or 0),
            ]
        )
    return out


def extract():
    if not os.path.exists(FOUND):
        os.makedirs(os.path.dirname(FOUND), exist_ok=True)
        with open("raw/search/filter.txt", "w") as f:
            f.write(WANTED)
        subprocess.run(
            [
                "osmium",
                "tags-filter",
                "-O",
                "--no-progress",
                "-e",
                "raw/search/filter.txt",
                "-o",
                "raw/search/part.osm.pbf",
                MAP,
            ],
            check=True,
        )
        os.replace("raw/search/part.osm.pbf", FOUND)
    if not os.path.exists(RAW):
        tiles.write_json(RAW, collect())
    with gzip.open(RAW) as f:
        return json.load(f)


def by_county(found):
    """{county: [found, ...]}, by looking each up in the county borders."""
    import numpy as np

    from . import borders
    from .around import Counties, inside

    counties = Counties(borders.read(borders.COUNTIES, "NAMELSAD"))
    cells, out = collections.defaultdict(list), collections.defaultdict(list)
    for q in found:
        cells[math.floor(q[3] * 4), math.floor(q[2] * 4)].append(q)
    for (i, j), group in cells.items():
        points = np.array([[q[3], q[2]] for q in group])
        left = np.ones(len(group), bool)
        near = counties.near([i / 4, j / 4, (i + 1) / 4, (j + 1) / 4])
        for c in near:
            if left.any():
                hit = inside(points, counties.rings[c]) & left
                left &= ~hit
                for n in np.flatnonzero(hit):
                    out[c].append(group[n])
        # Just off the coast, such as a pier or an island the border file leaves out: the closest county.
        for n in np.flatnonzero(left):
            best = min(
                near,
                key=lambda c: min(float(np.hypot(*(r - points[n]).T).min()) for r in counties.rings[c]),
                default=None,
            )
            if best:
                out[best].append(group[n])
    return out


def stand(x, y, square):
    """[x, y, direction] on the closest named street within about 700 m, facing x, y. None when there is none. square(i, j) gives a tile."""
    i, j = int(x // TILE), int(y // TILE)
    best, found = 1e9, None
    for u in range(i - 1, i + 2):
        for v in range(j - 1, j + 2):
            t = square(u, v)
            for w, n, path, delta in t["r"] if t else ():
                if path or not t["names"][n] or w >= 150:  # a path, a road without a name, a motorway
                    continue
                a, b = u * TILE + delta[0] / 10, v * TILE + delta[1] / 10
                for k in range(2, len(delta), 2):
                    dx, dy = delta[k] / 10, delta[k + 1] / 10
                    if dx or dy:
                        s = min(1, max(0, ((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy)))
                        d = math.hypot(x - a - s * dx, y - b - s * dy)
                        if d < best:
                            best, found = d, (a + s * dx, b + s * dy)
                    a, b = a + dx, b + dy
    return found and [*found, math.atan2(x - found[0], y - found[1])]


def county(job):
    """Rows of one county: [(name, other names, [county, x, y, direction, kind, fame])]."""
    code, found, town = job
    with gzip.open(f"{US}/{code}.json.gz") as f:
        index = json.load(f)
    with gzip.open(f"{US}/{code}.find.json.gz") as f:
        find = json.load(f)
    projection, kept, rows = Projection(*index["origin"]), {}, {}
    # Manhattan has a map of its own, which opens first and has more in it. Its places are counted from that map's middle.
    other = Projection(*town["origin"]) if town else None

    def put(p):
        x, y, a = p
        if other:
            x, y = other.to_local(*projection.to_latlon(x, y))
        return [round(x), round(y), round(a, 1)]

    with open(f"{US}/{code}.pack", "rb") as pack:

        def square(i, j):
            k = f"{i}_{j}"
            if k not in kept:
                where = index["squares"].get(k)
                if where:
                    pack.seek(where[0])
                    t = json.loads(gzip.decompress(pack.read(where[1])))
                    kept[k] = {"r": t["r"], "names": t["names"]}
                else:
                    kept[k] = None
            return kept[k]

        for name, others, lat, lon, what, score, _ in sorted(found, key=lambda q: (math.floor(q[3] * 200), q[2])):
            if len(kept) > 400:
                kept.clear()
            x, y = projection.to_local(lat, lon)
            p = stand(x, y, square)
            if not p:  # far from any street: the closest beginning of one
                s = min(find["streets"].values(), key=lambda s: math.hypot(s[0] - x, s[1] - y), default=None)
                if not s:
                    continue
                p = [s[0], s[1], math.atan2(x - s[0], y - s[1])]
            row = [code, *put(p), what, score]
            if name not in rows or rows[name][1][5] < score:
                rows[name] = others, row
    for name, p in find["places"].items():
        if name not in rows and not re.match(r"\d+\s", name):  # an address, which the street list finds
            rows[name] = [], [code, *put(p)]
    return [(n, *r) for n, r in rows.items()]


def spelled(names):
    """{name: how the search box spells it}. Asks the search box's own code, so the two can never disagree."""
    script = (
        "import {nameKey} from './web/src/names.ts';let s='';for await(const c of process.stdin)s+=c;"
        "process.stdout.write(JSON.stringify(JSON.parse(s).map(nameKey)))"
    )
    done = subprocess.run(
        ["node", "--input-type=module", "-e", script],
        input=json.dumps(names),
        stdout=subprocess.PIPE,
        text=True,
        check=True,
    )
    return dict(zip(names, json.loads(done.stdout)))


def entries(names, keys):
    """[(a key it is found by, name)]: the whole name, and for a well-known one also from each of its other words on."""
    for name, rows in names.items():
        words = keys[name].split(" ")
        yield keys[name], name
        if max((r[5] for r in rows if len(r) > 5), default=0) >= KNOWN:
            for n in range(1, len(words)):
                if words[n] not in SMALL and len(words[n]) > 2:
                    yield " ".join(words[n:]), name


def top(rows):
    return max((r[5] for r in rows if len(r) > 5), default=0)


def split(listed, names, letters=FIRST):
    """{start: content} for [(key, name)], cut finer where there is too much."""
    groups, out = collections.defaultdict(dict), {}
    for key, name in listed:
        groups[start(key, letters)].setdefault(name, []).append(key)
    for s, group in groups.items():
        if sum(len(names[n]) for n in group) > MOST and len(group) > 1 and letters + STEP <= DEEPEST:
            best = sorted((n for n in group if top(names[n])), key=lambda n: -top(names[n]))[:BEST]
            out[s] = {"": letters + STEP, **{n: [r for r in names[n] if len(r) > 5][:5] for n in best}}
            out.update(split([(k, n) for n, ks in group.items() for k in ks], names, letters + STEP))
        else:
            out[s] = {n: names[n] for n in group}
    return out


def states(found):
    """{"TX": ["Texas", county, lat, lon]}: a state, and its largest city to arrive in."""
    import zipfile
    import io
    import shapefile
    from . import borders

    with zipfile.ZipFile(borders.STATES) as z:
        parts = {
            n.rsplit(".", 1)[1]: io.BytesIO(z.read(n)) for n in z.namelist() if n.endswith((".shp", ".dbf", ".shx"))
        }
    by = {
        r["STATEFP"]: [r["STUSPS"], r["NAME"]] for r in (i.as_dict() for i in shapefile.Reader(**parts).iterRecords())
    }
    out = {}
    for code, group in found.items():
        for q in group:
            if q[4] == CITY and code[:2] in by:
                short, name = by[code[:2]]
                if short not in out or q[6] > out[short][4]:
                    out[short] = [name, code, round(q[2], 4), round(q[3], 4), q[6]]
    return {k: v[:4] for k, v in sorted(out.items())}


def big(found, people=100000):
    """["Austin, TX", ...]: cities that must not lose to a neighbourhood with the same name."""
    from . import borders

    state = {c: v["state"] for c, v in borders.read(borders.COUNTIES, "NAMELSAD").items()}
    return sorted(
        {
            f"{q[0]}, {state[c]}"
            for c, group in found.items()
            for q in group
            if q[4] == CITY and q[6] >= people and c in state
        }
    )


def main():
    found = by_county(extract())
    print(f"{sum(map(len, found.values()))} places with a name from the map file", flush=True)
    with open("pipeline/towns/nyc.json") as f:
        nyc = json.load(f)
    codes = sorted(n[:5] for n in os.listdir(US) if n.endswith(".find.json.gz"))
    names = collections.defaultdict(list)
    also = []
    with ProcessPoolExecutor(3) as pool:
        for n, rows in enumerate(
            pool.map(
                county,
                [
                    (c, [q for q in found.get(c, []) if q[4] != CITY], nyc if c == nyc.get("county") else None)
                    for c in codes
                ],
                chunksize=8,
            ),
            1,
        ):
            for name, others, row in rows:
                names[name].append(row)
                also += [(o, row) for o in others]
            if n % 500 == 0 or n == len(codes):
                print(f"{n} of {len(codes)} counties", flush=True)
    for name, row in also:  # other names, where nothing better has that name already
        if not any(len(r) > 5 and r[0] == row[0] for r in names.get(name, ())):
            names[name].append(row)
    for rows in names.values():
        rows.sort(key=lambda r: (-(r[5] if len(r) > 5 else 0), r[0]))
    out = split(list(entries(names, spelled(list(names)))), names)
    mark = hashlib.sha256(json.dumps(out, sort_keys=True).encode()).hexdigest()[:10]
    building = f"{OUT}/{mark}.part"
    shutil.rmtree(building, ignore_errors=True)
    os.makedirs(building)
    sizes = sorted(tiles.write_json(f"{building}/{s}.json.gz", content) for s, content in out.items())
    shutil.rmtree(f"{OUT}/{mark}", ignore_errors=True)
    os.rename(building, f"{OUT}/{mark}")
    with gzip.open(PLACES) as f:
        places = json.load(f)
    size = tiles.write_json(PLACES, {**places, "names": mark, "states": states(found), "big": big(found)})
    print(
        f"{mark}: {len(names)} names, {sum(map(len, names.values()))} places, {len(out)} files, {sum(sizes) / 1e6:.1f} MB, middle {sizes[len(sizes) // 2]} bytes, "
        f"19 of 20 under {sizes[int(len(sizes) * 0.95)] / 1e3:.1f} KB, largest {sizes[-1] / 1e3:.0f} KB. {PLACES} {size / 1e3:.0f} KB"
    )


if __name__ == "__main__":
    from .gates import date_of

    with records.job("names", newest=lambda _: date_of("raw/bulk/osm/us.osm.pbf")):
        main()
