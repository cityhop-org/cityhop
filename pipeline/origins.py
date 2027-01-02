"""Where the height and the type of each building come from, and which trees are real: python -m pipeline.origins [county code ... | nyc]

The squares hold one number for a height, whoever said it: somebody on OpenStreetMap, a city, a laser scan, or our own rule for what nobody
knows. This looks up what the map says of each building in a finished square and compares it with the height that stands there. When both are
the same number, that is where it is from. When the map has none, or we drew another one, it is our estimate. So nothing has to be built again,
and nothing can be claimed that the squares do not hold.

Writes us/<code>.origins.json.gz, and origins.json.gz for a town, see docs/tile-format.md. Only the X-ray view of the game asks for it."""

import argparse
import collections
import datetime
import itertools
import json
import os
import re

import osmium

from . import match, relations, sources, tiles, towers
from .buildings import FIXED, HOUSE, HOUSE_TAGS, OFFICE, PLACE, ROW_TAGS, SHOP, STOREY, TOWNHOUSES, number
from .gates import CREDIT, date_of
from .geo import TILE, Projection, decimetres, inside, signed_area, smallest_rect, tile_of
from .measured import FEET
from .places import place_type

RAW, SOURCE = "raw/us", "raw/bulk/osm/us.osm.pbf"
# Both are in one letter for each building: A plus four times the height plus the type. New ones would go at the end.
UNKNOWN, MAP, CITY, LASER, FLOORS, RULE = range(
    6
)  # of a height. FLOORS: the number of floors is on the map, and we say how high one is
TAGGED, GUESSED, ADDED = (
    1,
    2,
    3,
)  # of a type. ADDED: the whole building is ours, such as the roof over the pumps of a petrol station
HOMES = ("house", "detached")  # what is called a house there. "residential" can be anything people live in
Known = collections.namedtuple("Known", "tags city part")


def letter(height, type_):
    return chr(65 + 4 * height + type_)


def keys_of(ring):
    """How a square names this outline: by its first corner and how many it has, and by its middle for when it became a row of townhouses.
    ring is in metres and closed."""
    ring = ring[:-1]
    if len(ring) < 3:
        return []
    area = signed_area(ring)
    if area < 0:
        ring = ring[::-1]
    i, j = tile_of(sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring))
    at = lambda p: (decimetres(p[0] - i * TILE), decimetres(p[1] - j * TILE))
    out = [(i, j, *at(ring[0]), len(ring))]
    if 250 < abs(area) < 1300:
        out.append((i, j, *at(smallest_rect(ring)[3]), 0))
    return out


def key_of(i, j, b):
    return (i, j, b[3][0], b[3][1], 0 if b[1] == TOWNHOUSES else len(b[3]) // 2)


class Source:
    """What the map says of a place: the tags of its buildings, its businesses, its trees and, in New York, the parts of its towers."""

    def __init__(self, projection, rows=()):
        self.local = projection.to_local
        self.city = {r["bin"]: number(r.get("height_roof"), 2000) * FEET for r in rows if r.get("bin")}
        self.buildings = collections.defaultdict(list)
        self.points, self.parts, self.trees = (collections.defaultdict(list) for _ in range(3))

    def outline(self, tags, points):
        """points: (lat, lon)."""
        part = "building" not in tags
        if part and not self.city:  # only a town's builder draws the parts of a tower
            return
        ring = [self.local(*p) for p in points]
        known = Known(tags, self.city.get(tags.get(towers.NUMBER), 0), part)
        for key in keys_of(ring):
            self.buildings[key].append(known)
        if part:
            x, y = towers.centre(ring[:-1])
            self.parts[tile_of(x, y)].append((x, y, heights_of(known)))

    def point(self, tags, lat, lon):
        x, y = self.local(lat, lon)
        if tags.get("natural") == "tree":
            self.trees[tile_of(x, y)].append((x, y))
        if "amenity" in tags or "shop" in tags:
            self.points[tile_of(x, y)].append((x, y, tags))

    def named(self, key):
        """Those with this key. A part of a tower is kept in the square of its building, also when its own middle lies in the next one."""
        i, j, x, y, corners = key
        around = ((i + u, j + v, x - u * 10 * TILE, y - v * 10 * TILE, corners) for u in (0, -1, 1) for v in (0, -1, 1))
        return next((self.buildings[k] for k in around if k in self.buildings), ())

    def tenants(self, i, j, ring):
        around = itertools.product((i - 1, i, i + 1), (j - 1, j, j + 1))
        return [t for key in around for x, y, t in self.points.get(key, ()) if inside((x, y), ring)]


def heights_of(known):
    """{height as it would stand in a square: where it is from}, for what the map and the city say of a building."""
    tags, out = known.tags, {}
    floors = number(tags.get("building:levels"), 200)
    for storey in {3, 3.8, *STOREY.values()} if floors else ():
        out[decimetres(max(3, floors * storey))] = FLOORS
    for value, origin in ((known.city if known.city >= 3 else 0, CITY), (towers.metres(tags), MAP)):
        if value:
            out |= {decimetres(h): origin for h in (round(value, 1), max(3, min(value, 450)))}
    return out


def height_from(b, known, measured=0, base=()):
    """base: what the parts of a tower give, for a building that was lowered to the lowest of them."""
    found = heights_of(known).get(b[0])
    if found in (MAP, CITY):
        return found
    if measured and measured == b[0]:
        return LASER
    return found or next((h[b[0]] for h in base if b[0] in h), RULE)


def type_from(b, known, tenants=lambda: []):
    """Whether the map says what a building is, or we worked it out from its size and what stands around it."""
    if known.part:
        return 0
    tag = known.tags["building"]
    if b[1] == PLACE:
        area = abs(signed_area(match.corners(b)))
        named = b[4] == "tower" and tag in ("office", "commercial")
        return TAGGED if named or place_type(known.tags, tenants(), area)[0] == b[4] else GUESSED
    called = {
        SHOP: True,  # only ever from a shop or a business on the map
        HOUSE: tag in HOMES,
        TOWNHOUSES: tag == "terrace",
        OFFICE: tag not in (*HOUSE_TAGS, *ROW_TAGS, "roof") or tag == "apartments",
    }
    return TAGGED if called.get(b[1]) else GUESSED


def of_building(i, j, b, source, measured=0):
    ours = letter(RULE, ADDED) if b[1] == PLACE and b[4] in FIXED else letter(UNKNOWN, 0)
    if not b[3]:
        return letter(UNKNOWN, 0)
    known = source.named(key_of(i, j, b))
    if not known:
        return ours
    ring = [(x + i * TILE, y + j * TILE) for x, y in match.corners(b)] if b[1] != TOWNHOUSES else []
    base = [h for x, y, h in source.parts.get((i, j), ()) if ring and inside((x, y), ring)]
    # Two outlines can begin in the same corner, such as a tower and its lowest part. The one whose height stands there is meant.
    best = min(known, key=lambda k: (height_from(b, k, measured, base) == RULE, k.part))
    return letter(
        height_from(b, best, measured, base), type_from(b, best, lambda: source.tenants(i, j, ring) if ring else [])
    )


def listed(cells, known):
    """How many trees at the start of a square's list are from `known`, as (x, y) in metres of the square. The ones we add come after them."""
    have = {(int(x) // 2, int(y) // 2) for x, y in known}
    return sum(1 for _ in itertools.takewhile(have.__contains__, zip(cells[::2], cells[1::2])))


def of_square(i, j, square, source, scan=None):
    """[a letter for each building, how many trees are real, fingerprint]"""
    b = square["b"]
    tops = scan[1] if scan and match.fits(scan, "roofs", b) else [0] * len(b)
    return [
        "".join(of_building(i, j, q, source, top) for q, top in zip(b, tops)),
        listed(square["t"], [(x - i * TILE, y - j * TILE) for x, y in source.trees.get((i, j), ())]),
        match.print_of(b),
    ]


def read_map(path, source, extra=()):
    """Looks through a map file once and keeps only what is needed of it, so that the largest county fits in memory."""
    wanted = osmium.filter.KeyFilter("building", "amenity", "shop", "natural")
    for o in osmium.FileProcessor(path).with_locations().with_filter(wanted):
        if o.is_node():
            source.point(dict(o.tags), o.location.lat, o.location.lon)
        elif o.is_way() and "building" in o.tags:
            source.outline(dict(o.tags), [(n.location.lat, n.location.lon) for n in o.nodes if n.location.valid()])
    for e in extra:
        source.outline(e["tags"], [(p["lat"], p["lon"]) for p in e["geometry"]])


def write(path, squares, updated, trees):
    """trees: what the first ones of a square are from, and the rest."""
    size = tiles.write_json(path, {**CREDIT, "updated": updated, "trees": trees, "squares": squares})
    count = collections.Counter("".join(s[0] for s in squares.values()))
    sums = lambda part: dict(
        sorted(
            sum((collections.Counter({part(ord(c) - 65): n}) for c, n in count.items()), collections.Counter()).items()
        )
    )
    print(
        f"{path}: {sum(count.values())} buildings, {size / 1e3:.0f} KB, heights {sums(lambda c: c // 4)}, types {sums(lambda c: c % 4)}"
    )
    return size


def today():
    """The day the map was true, "" when the original file is not here."""
    return date_of(SOURCE) if os.path.exists(SOURCE) else ""


def county(code, updated, us="us", out=None, raw=RAW):
    index = match.read(f"{us}/{code}.json.gz")
    source = Source(Projection(*index["origin"]))
    extra = []
    if os.path.exists(path := f"{relations.OUT}/{code}.jsonl"):
        with open(path) as f:
            extra = [json.loads(line) for line in f]
    read_map(f"{raw}/counties/{code}.osm.pbf", source, extra)
    scans = match.read(path)["squares"] if os.path.exists(path := f"{us}/{code}.roofs.json.gz") else {}
    squares = {}
    for key, square in match.contents(us, code, index["squares"], index["squares"]):
        if square["b"] or square["t"]:
            squares[key] = of_square(*map(int, key.split("_")), square, source, scans.get(key))
    return write(f"{out or us}/{code}.origins.json.gz", squares, updated, ["map", "rule"])


def town(about, raw, data, out=None):
    """The same for a town with squares of its own, from the downloads it was built from."""
    projection = Projection(*about["origin"])
    for needed in ("osm", "buildings", "trees"):  # a fresh download would not be what these squares were made from
        if not os.path.exists(f"{raw}/{needed}.json"):
            raise FileNotFoundError(f"{raw}/{needed}.json, which the town was built from. Give its folder with --raw")
    with open(f"{raw}/buildings.json") as f:
        source = Source(projection, json.load(f))
    for e in relations.flat(sources.osm_elements(raw, about.get("osm_area"))):
        tags = e.get("tags", {})
        if e["type"] == "node" and ("amenity" in tags or "shop" in tags):
            source.point({k: v for k, v in tags.items() if k != "natural"}, e["lat"], e["lon"])
        elif e["type"] == "way" and ("building" in tags or "building:part" in tags) and len(e.get("geometry", ())) > 3:
            source.outline(tags, [(p["lat"], p["lon"]) for p in e["geometry"]])
    for x, y in sources.city_trees(raw, about["box"], projection):
        source.trees[tile_of(x, y)].append((x, y))
    squares = {}
    for file in sorted(os.listdir(data)):
        if m := re.fullmatch(r"(-?\d+)_(-?\d+)\.json\.gz", file):
            square = match.read(f"{data}/{file}")
            squares[f"{m[1]}_{m[2]}"] = of_square(int(m[1]), int(m[2]), square, source)
    day = datetime.date.fromtimestamp(os.path.getmtime(f"{raw}/osm.json")).isoformat()
    return write(f"{out or data}/origins.json.gz", squares, day, ["city", "photo"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("codes", nargs="*")
    parser.add_argument("--us", default="us", help="folder with the finished counties")
    parser.add_argument("--out", help="folder to write to, if another")
    parser.add_argument("--raw", default="raw/nyc", help="the downloads New York was built from")
    parser.add_argument("--data", default="web/data/nyc", help="folder with its squares")
    a = parser.parse_args()
    if a.codes == ["nyc"]:
        with open("pipeline/towns/nyc.json") as f:
            town(json.load(f), a.raw, a.data, a.out)
        raise SystemExit
    day = today()
    for c in a.codes or sorted(n[:5] for n in os.listdir(a.us) if n == f"{n[:5]}.json.gz"):
        county(c, day, a.us, a.out)
