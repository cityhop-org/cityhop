"""Streets and paths as a network, to work out how long a trip takes: python -m pipeline.ways 36029 [...] [--out FOLDER]

"all" stands for every county, the largest first. What is there already is skipped, so it can be stopped and started again.
"water" comes first: it looks for the bridges that are in no county's map file, because all of them is over water, and keeps them.

The squares are for drawing. They do not say which streets are one-way, how fast they are or where a tunnel goes, so this is a file of its
own, <code>.ways.pack with <code>.ways.json.gz beside it, described in docs/tile-format.md. web/src/ways-file.ts checks it.

Counties are joined where a street crosses the border. The map file of a county holds such a street whole, and so does its neighbour's, so
both files have its two ends, at exactly the same spot."""

import argparse
import collections
import gzip
import itertools
import json
import math
import os
import re
import sys

import numpy as np
import osmium

from . import borders, records, tiles
from .gates import CREDIT, date_of
from .geo import Projection

KINDS = [  # the kinds of way, as OpenStreetMap names them. New ones go at the end
    *("motorway", "motorway_link", "trunk", "trunk_link", "primary", "primary_link", "secondary", "secondary_link"),
    *("tertiary", "tertiary_link", "unclassified", "residential", "living_street", "service"),
    *("track", "pedestrian", "footway", "cycleway", "path", "bridleway", "steps"),
]
TAGS = (  # what use_of() and road_of() look at
    *("highway", "service", "area", "junction", "oneway", "oneway:bicycle", "cycleway", "maxspeed", "access"),
    *("vehicle", "motor_vehicle", "motorcar", "bicycle", "foot"),
)
CARS = KINDS[:14]
FAST = ("motorway", "motorway_link")  # nobody walks or cycles there
FEET = ("pedestrian", "footway", "steps")  # bicycles are pushed here
# What `use` is made of. Forward is from the first end to the second.
CAR, CAR_BACK, BIKE, BIKE_BACK, FOOT, CAR_PRIVATE, FOOT_PRIVATE = (1 << n for n in range(7))
CLOSED = {"no", "agricultural", "forestry", "emergency", "military", "use_sidepath", "dismount"}
PRIVATE = {
    "private",
    "destination",
    "customers",
    "delivery",
    "permit",
    "residents",
}  # to get there, not to drive through
WATER = "over-water.json.gz"
BEND = 15  # metres a street may lie off the straight line before it gets a point in between
CAUSEWAY = 0.1  # degrees, about 10 km: so much road may lie between the bridges of one crossing
SQUARE = 1024  # metres
DRIVEWAY = 60  # metres
PART = (
    30  # crossings. A smaller piece that hangs together with nothing is left out, unless it goes on in the next county
)


def limit_of(text):
    """A speed limit in km/h: "35 mph" is 56. 0 when it does not say, or says what cannot be: somebody typed 302 mph."""
    found = re.fullmatch(r"(\d{1,3})(?:\.\d+)?\s*(mph|km/h)?", (text or "").strip())
    limit = round(int(found[1]) * (1.609344 if found[2] == "mph" else 1)) if found else 0
    return limit if 8 <= limit <= 140 else 0


def access(tags, *names):
    """ "no", "private" or "yes": the first of these tags that is there decides."""
    value = next((tags[n] for n in names if n in tags), "yes")
    return "no" if value in CLOSED else "private" if value in PRIVATE else "yes"


def use_of(tags):
    """Who may use a way and in which direction, 0 when nobody."""
    kind = tags.get("highway")
    if kind not in KINDS or tags.get("area") == "yes" or tags.get("service") == "emergency_access":
        return 0
    use, round_ = 0, tags.get("junction") in ("roundabout", "circular")
    way = tags.get("oneway", "yes" if round_ or kind in FAST else "no")
    ahead, back = way not in ("-1", "reverse"), way not in ("yes", "true", "1")
    car = access(tags, "motorcar", "motor_vehicle", "vehicle", "access") if kind in CARS else "no"
    if car != "no" and way not in ("reversible", "alternating"):
        use |= CAR * ahead | CAR_BACK * back
        if car == "private" or tags.get("service") in ("parking_aisle", "drive-through"):
            use |= CAR_PRIVATE
    foot = access(tags, "foot", "access")
    bike = foot if kind in FEET and "bicycle" not in tags else access(tags, "bicycle", "vehicle", "access")
    if kind in FAST:
        foot = bike = "no"
    if foot != "no":
        use |= FOOT
    if bike != "no":
        both = tags.get("oneway:bicycle") == "no" or "opposite" in tags.get("cycleway", "")
        use |= BIKE * (ahead or both) | BIKE_BACK * (back or both)
    if "private" in (foot, bike):
        use |= FOOT_PRIVATE
    return use


def road_of(tags):
    """(kind, limit). A footway where a sign welcomes bicycles counts as a path: there nobody has to push."""
    kind = tags["highway"]
    if kind in FEET[:2] and tags.get("bicycle") in ("yes", "designated"):
        kind = "path"
    return KINDS.index(kind), limit_of(tags.get("maxspeed"))


def turned(use):
    """The same way seen from its other end."""
    return use & ~15 | (use & 5) << 1 | (use & 10) >> 1


def read(path):
    """([(tags, [node, ...]), ...], {node: (lat, lon)}) of every street and path."""
    ways, spots = [], {}
    wanted = osmium.filter.KeyFilter("highway")
    for o in osmium.FileProcessor(path).with_locations().with_filter(wanted):
        if not o.is_way() or o.tags["highway"] not in KINDS:
            continue
        nodes = [n for n in o.nodes if n.location.valid()]
        if len(nodes) > 1:
            ways.append((dict(o.tags), [n.ref for n in nodes]))
            spots.update((n.ref, (n.location.lat, n.location.lon)) for n in nodes)
    return ways, spots


def key(spot):
    """A place as the map keeps it. The files of two counties give the same point different numbers, but never another place."""
    return tuple(round(v * 1e7) for v in spot)


def over_water(path, area):
    """[[tags, [[lat, lon], ...]], ...] of the ways in this file with no point in any county. area: of all counties together. Reads one way
    at a time, for the larger roads of the whole US do not fit in memory."""
    out, built = [], []
    for o in osmium.FileProcessor(path).with_locations().with_filter(osmium.filter.KeyFilter("highway")):
        if not o.is_way() or o.tags["highway"] not in KINDS:
            continue
        points = [(n.location.lat, n.location.lon) for n in o.nodes if n.location.valid()]
        if len(points) > 1 and not any(p in area for p in points):
            out.append([{t.k: t.v for t in o.tags if t.k in TAGS}, points])
            built.append(any(o.tags.get(k, "no") != "no" for k in ("bridge", "tunnel")))
    return crossings(out, built)


def crossings(ways, built):
    """Only the ones in groups that are mostly bridge or tunnel, or that are short, such as a causeway in the Florida Keys. The others are
    roads in Mexico and Canada, which the map file has too: with them a trip from El Paso could lead through another country. built: for
    each way whether it is a bridge or a tunnel."""
    at = Water(ways).at
    left, out = set(range(len(ways))), []
    while left:
        group, todo = [], [left.pop()]
        while todo:
            k = todo.pop()
            group.append(k)
            for p in ways[k][1]:
                near = [n for n in at[key(p)] if n in left]
                left.difference_update(near)
                todo += near
        size = [0, 0]  # of road, and of bridge and tunnel
        for k in group:
            size[built[k]] += sum(math.dist(a, b) for a, b in itertools.pairwise(ways[k][1]))
        if size[1] > size[0] or size[0] < CAUSEWAY:
            out += group
    return [ways[k] for k in sorted(out)]


class Water:
    """The bridges over water, found by any point of them."""

    def __init__(self, ways=()):
        self.ways, self.at = ways, collections.defaultdict(list)
        for k, (_, points) in enumerate(ways):
            for p in points:
                self.at[key(p)].append(k)


def with_bridges(ways, spots, water):
    """Adds those that lead on from a street of this county, and those that lead on from them. The county across gets the same ones."""
    known = {key(spot): n for n, spot in spots.items()}
    ways, spots, todo, added = list(ways), dict(spots), list(known) if water.ways else [], set()
    while todo:
        for k in water.at.get(todo.pop(), ()):
            if k in added:
                continue
            added.add(k)
            tags, points = water.ways[k]
            for spot in points:
                if key(spot) not in known:
                    known[key(spot)] = -len(known) - 1  # the map's own numbers are above 0
                    spots[known[key(spot)]] = tuple(spot)
            ways.append((tags, [known[key(spot)] for spot in points]))
            todo += map(key, points)
    return ways, spots


class Area:
    """Is a point inside a county? The map is cut into small cells. Only in those that the border runs through is the point itself looked at."""

    CELL = 0.01  # degrees

    def __init__(self, polygons):
        self.rows, self.edge, self.known = collections.defaultdict(list), set(), {}
        for ring in (r for p in polygons for r in p):
            for (x, y), (u, v) in itertools.pairwise(ring):
                columns = range(self.cell(min(x, u)), self.cell(max(x, u)) + 1)
                for k in range(self.cell(min(y, v)), self.cell(max(y, v)) + 1):
                    self.rows[k].append((x, y, u, v))
                    self.edge.update((k, c) for c in columns)

    def cell(self, degrees):
        return math.floor(degrees / self.CELL)

    def __contains__(self, spot):
        cell = self.cell(spot[0]), self.cell(spot[1])
        if cell in self.edge:
            return self.inside(*spot)
        if cell not in self.known:
            self.known[cell] = self.inside(*spot)
        return self.known[cell]

    def inside(self, lat, lon):
        odd = False
        for x, y, u, v in self.rows.get(self.cell(lat), ()):
            if (y > lat) != (v > lat) and lon < (u - x) * (lat - y) / (v - y) + x:
                odd = not odd
        return odd


def bends(points, off=BEND):
    """Places in a line that have to stay, so that it is nowhere further than this from the real one."""
    keep, todo = {0, len(points) - 1}, [(0, len(points) - 1)]
    while todo:
        i, j = todo.pop()
        (ax, ay), (bx, by) = points[i], points[j]
        dx, dy = bx - ax, by - ay
        size = dx * dx + dy * dy
        worst, at = off, None
        for k in range(i + 1, j):
            px, py = points[k][0] - ax, points[k][1] - ay
            t = max(0, min(1, (px * dx + py * dy) / size)) if size else 0
            away = math.hypot(px - t * dx, py - t * dy)
            if away > worst:
                worst, at = away, k
        if at is not None:
            keep.add(at)
            todo += [(i, at), (at, j)]
    return sorted(keep)


def uses(ways):
    """{node: how many ways go through it}, and one more for each that ends there."""
    times = collections.Counter()
    for _, nodes in ways:
        times.update(nodes)
        times.update((nodes[0], nodes[-1]))
    return times


def without_driveways(ways, at):
    """Leaves out the short ones that lead to one house. A trip starts at the street in front, and they are a fifth of the file."""
    times = uses(ways)

    def short(tags, nodes):
        return (
            tags.get("service") == "driveway"
            and sum(times[n] - (n in (nodes[0], nodes[-1])) > 1 for n in set(nodes)) < 2
            and sum(math.dist(at[a], at[b]) for a, b in itertools.pairwise(nodes)) < DRIVEWAY
        )

    return [w for w in ways if not short(*w)]


def pieces(ways, stay):
    """[[nodes, road, use], ...] from crossing to crossing. road is (kind, limit). Nodes in `stay` always end a piece."""
    times = uses(ways)
    out = []
    for tags, nodes in ways:
        use = use_of(tags)
        if not use:
            continue
        road = road_of(tags)
        start = 0
        for k in range(1, len(nodes)):
            if times[nodes[k]] > 1:
                out.append([nodes[start : k + 1], road, use])
                start = k
    return joined(out, stay)


def joined(parts, stay):
    """The same with two pieces made one where nothing else meets them, as where a bridge begins."""
    at = collections.defaultdict(list)
    for k, (nodes, _, _) in enumerate(parts):
        at[nodes[0]].append(k)
        at[nodes[-1]].append(k)
    for n, here in at.items():
        if len(here) != 2 or here[0] == here[1] or n in stay:
            continue
        a, b = (parts[k] for k in here)
        if a[0][-1] != n:
            a = [a[0][::-1], a[1], turned(a[2])]
        if b[0][0] != n:
            b = [b[0][::-1], b[1], turned(b[2])]
        if a[1:] != b[1:]:
            continue
        parts[here[0]], parts[here[1]] = [a[0] + b[0][1:], *a[1:]], None
        end = at[b[0][-1]]
        end[end.index(here[1])] = here[0]
    return [p for p in parts if p]


def connected(links, stay):
    """Without the small parts that cannot be reached: {node: True} of what stays."""
    up = {}

    def top(n):
        while up.setdefault(n, n) != n:
            up[n] = up[up[n]]
            n = up[n]
        return n

    for a, b, *_ in links:
        up[top(a)] = top(b)
    sizes = collections.Counter(top(n) for n in list(up))
    good = {top(n) for n in stay if n in up} | {t for t, size in sizes.items() if size >= PART}
    good.update(t for t, _ in sizes.most_common(1))
    return {n for n in list(up) if top(n) in good}


def curve(x, y):
    """A number that is close for places that are close, which makes the file smaller."""
    x, y, out = int(x // 4) + (1 << 20), int(y // 4) + (1 << 20), 0
    for i in range(21):
        out |= (x >> i & 1) << 2 * i | (y >> i & 1) << 2 * i + 1
    return out


def steps(values):
    return np.diff(np.array(values, "i8"), prepend=0).tolist()


def network(ways, spots, area, projection):
    """The file without its credits."""
    across = [nodes for _, nodes in ways if any(spots[n] not in area for n in nodes)]
    stay = {n for nodes in across for n in (nodes[0], nodes[-1])}
    at = {n: projection.to_local(*spot) for n, spot in spots.items()}
    links = []  # (first node, second node, metres, road, use)
    for nodes, road, use in pieces(without_driveways(ways, at), stay):
        points = [at[n] for n in nodes]
        for i, j in itertools.pairwise(bends(points)):
            far = sum(math.dist(p, q) for p, q in itertools.pairwise(points[i : j + 1]))
            if nodes[i] != nodes[j]:
                links.append((nodes[i], nodes[j], far, road, use))
    good = connected(links, stay)
    order = {n: k for k, n in enumerate(sorted(good, key=lambda n: (curve(*at[n]), n)))}
    x, y = ([round(at[n][axis]) for n in order] for axis in (0, 1))
    roads = {r: k for k, (r, _) in enumerate(collections.Counter(k[3] for k in links if k[0] in good).most_common())}
    rows = []
    for a, b, far, road, use in links:
        if a not in good:
            continue
        i, j = order[a], order[b]
        if i > j:
            i, j, use = j, i, turned(use)
        rows.append((i, j, max(0, round(far) - round(math.hypot(x[i] - x[j], y[i] - y[j]))), roads[road], use))
    rows.sort()
    first, second, more, road, use = (list(c) for c in zip(*rows)) if rows else ([], [], [], [], [])
    return {
        "origin": projection.origin,
        "kinds": KINDS,
        "roads": list(roads),
        "x": steps(x),
        "y": steps(y),
        "from": steps(first),
        "to": [b - a for a, b in zip(first, second)],
        "more": more,
        "road": road,
        "use": use,
        "edge": [[order[n], *(round(v * 1e7) for v in spots[n])] for n in sorted(stay & good, key=order.get)],
    }


def cut(made):
    """The network in squares of SQUARE metres, so that a browser fetches only those around a home: (what they share, [((i, j), square)]).
    A piece of street is in the square of its first end. A crossing that is in several squares has the same number in `seam` of each."""
    x, y, first = (list(itertools.accumulate(made[k])) for k in ("x", "y", "from"))
    last = [a + b for a, b in zip(first, made["to"])]
    squares, places = collections.defaultdict(list), collections.Counter()
    for k, a in enumerate(first):
        squares[x[a] // SQUARE, y[a] // SQUARE].append(k)
    nodes = {at: sorted({n for k in rows for n in (first[k], last[k])}) for at, rows in squares.items()}
    for here in nodes.values():
        places.update(here)
    border, out = {n: spot for n, *spot in made["edge"]}, []
    # In blocks, so that the squares around a home lie close together in the pack and come with few requests.
    for i, j in sorted(squares, key=lambda at: curve(at[0] * 4, at[1] * 4)):
        here, rows = nodes[i, j], squares[i, j]
        order = {n: k for k, n in enumerate(here)}
        seam = [n for n in here if places[n] > 1]
        out.append(
            (
                (i, j),
                {
                    "x": steps([x[n] - i * SQUARE for n in here]),
                    "y": steps([y[n] - j * SQUARE for n in here]),
                    "from": steps([order[first[k]] for k in rows]),
                    "to": [order[last[k]] - order[first[k]] for k in rows],
                    **{name: [made[name][k] for k in rows] for name in ("more", "road", "use")},
                    "seam": [steps([order[n] for n in seam]), steps(seam)],
                    "edge": [[order[n], *border[n]] for n in here if n in border],
                },
            )
        )
    return {name: made[name] for name in ("origin", "kinds", "roads")}, out


def write(path, made, updated):
    """Writes <path>.pack and <path>.json.gz, which says where each square is. Returns the bytes of both."""
    shared, squares = cut(made)
    packed = [gzip.compress(json.dumps(s, separators=(",", ":")).encode(), 9, mtime=0) for _, s in squares]
    with open(f"{path}.pack.part", "wb") as f:
        f.writelines(packed)
    index = {
        **CREDIT,
        "updated": updated,
        **shared,
        "size": SQUARE,
        "i": steps([i for (i, _), _ in squares]),
        "j": steps([j for (_, j), _ in squares]),
        "bytes": [len(p) for p in packed],
    }
    size = tiles.write_json(f"{path}.json.gz.part", index)
    for end in ("pack", "json.gz"):  # a run that is stopped leaves no half a file, and the index comes last
        os.replace(f"{path}.{end}.part", f"{path}.{end}")
    return sum(index["bytes"]), size


def build(code, county, updated, raw="raw/us/counties", out="us", box=None, water=None):
    """county: one of borders.read(). box: [south, west, north, east], for a piece of it that the tests use."""
    ways, spots = read(f"{raw}/{code}.osm.pbf")
    ways, spots = with_bridges(ways, spots, water or Water())
    if box:
        south, west, north, east = box
        ways = [w for w in ways if any(south < spots[n][0] < north and west < spots[n][1] < east for n in w[1])]
    made = network(ways, spots, Area(county["polygons"]), Projection(*borders.middle(county)))
    pack, index = write(f"{out}/{code}.ways", made, updated)
    print(
        f"{code}: {len(made['x'])} crossings and bends, {len(made['to'])} pieces, {len(made['edge'])} ends over the border, {pack / 1e3:.0f} KB and {index / 1e3:.0f} KB to find them",
        flush=True,
    )


def everything(raw):
    """Every county with a map file, the largest first: then a problem with memory shows at once."""
    size = {n[:5]: os.path.getsize(f"{raw}/{n}") for n in os.listdir(raw) if re.fullmatch(r"\d{5}\.osm\.pbf", n)}
    return sorted(size, key=lambda c: (-size[c], c))


def find_water(bridges, border, out):
    """bridges: a map file with the bridges, tunnels and larger roads of the US."""
    counties = borders.read(border, "NAMELSAD").values()
    found = over_water(bridges, Area([p for c in counties for p in c["polygons"]]))
    tiles.write_json(f"{out}/{WATER}", found)
    print(f"{len(found)} ways over or under water that no county has", flush=True)


def main(codes, raw, border, source, out, box=None):
    """Builds these one after another. Returns {code: what went wrong}."""
    water = Water()
    if os.path.exists(f"{out}/{WATER}"):
        with gzip.open(f"{out}/{WATER}") as f:
            water = Water(json.load(f))
    again = codes != ["all"]
    codes = codes if again else everything(raw)
    counties = borders.read(border, "NAMELSAD", codes)
    updated, failed = date_of(source), {}
    for code in codes:
        if not again and all(os.path.exists(f"{out}/{code}.ways.{end}") for end in ("pack", "json.gz")):
            continue
        try:
            build(code, counties[code], updated, raw, out, box, water)
        except Exception as e:  # one county must not stop three thousand others
            failed[code] = f"{type(e).__name__}: {e}"
            print(f"{code}: FAILED, {failed[code]}", flush=True)
    return failed


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("codes", nargs="+")
    parser.add_argument("--raw", default="raw/us/counties", help="folder with the map files")
    parser.add_argument("--borders", default=borders.COUNTIES, help="the county borders they were cut along")
    parser.add_argument("--map", default="raw/bulk/osm/us.osm.pbf", help="file they were cut from, for its date")
    parser.add_argument("--out", default="us", help="folder to write to")
    parser.add_argument("--box", type=float, nargs=4, help="only the streets in here: south west north east")
    parser.add_argument(
        "--bridges",
        default="raw/us/ways/bridges.osm.pbf",
        help="for water: the bridges, tunnels and larger roads of the US. See make ways",
    )
    a = parser.parse_args()
    if a.codes == ["water"]:
        find_water(a.bridges, a.borders, a.out)
        sys.exit()
    with records.job("ways", newest=lambda _: date_of(a.map), real=a.out == "us" and not a.box):
        failed = main(a.codes, a.raw, a.borders, a.map, a.out, a.box)
    sys.exit(1 if failed else 0)
