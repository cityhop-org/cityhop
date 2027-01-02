"""Buildings in parts: domes, towers, steps and spires, as the map has them: python -m pipeline.parts [county code ...]

On OpenStreetMap volunteers draw the shape of many well-known buildings piece by piece, as outlines tagged "building:part" with a height,
the height they begin at and the shape of their roof. The county files leave those out, so they come from the original US file once, a few
minutes, and are kept per county in raw/us/parts/<code>.jsonl. Writes us/<code>.parts.json.gz, see docs/tile-format.md.

It is a file of its own beside the map. A building in it is named by the first corner of its outline and how many corners that has, not by
its place in the list: when the map is built again and the building is still the same, it still fits, and when not, it stays a plain block.

Only what gives a building another shape is kept. Houses are left out: one state has drawn 300,000 of them in parts, all flat."""

import argparse
import collections
import contextlib
import functools
import gzip
import json
import math
import os
import re
import subprocess

import numpy as np
import osmium

from . import around, borders, decks, match, sources, tiles
from .buildings import FIXED, HOUSE, OFFICE, PLACE, TOWNHOUSES, number
from .county import Terrain as CountyTerrain
from .gates import CREDIT, date_of
from .geo import TILE, Projection, decimetres, delta_line, inside, signed_area, smallest_rect, tile_of
from .match import corners
from .relations import with_holes

RAW, SOURCE = "raw/us", "raw/bulk/osm/us.osm.pbf"
SOME, SHAPES, OUT = f"{RAW}/pbf/parts.osm.pbf", f"{RAW}/pbf/parts.jsonl", f"{RAW}/parts"
WANTED = ("wr/building:part",)

DECKS = "decks.json"  # the lifted bridges, by county

SHAPE = [
    "flat",
    "pyramid",
    "dome",
    "onion",
    "gabled",
    "hipped",
    "skillion",
    "round",
    "mansard",
]  # new ones go at the end
CALLED = {  # what people call them on the map
    **{k: "pyramid" for k in ("pyramidal", "pyramid", "cone", "conical", "round_pyramidal", "quadruple_saltbox")},
    **{k: "dome" for k in ("dome", "half-dome")},
    **{k: "gabled" for k in ("gabled", "pitched", "saltbox", "double_saltbox", "crosspitched")},
    **{k: "hipped" for k in ("hipped", "half-hipped", "side_hipped", "hipped-and-gabled")},
    **{k: "round" for k in ("round", "round_gabled", "rounded")},
    **{k: "mansard" for k in ("gambrel", "mansard")},
    "onion": "onion",
    "skillion": "skillion",
}
PLAIN, WINDOWS, GLASS, GUESSED = (
    0,
    1,
    2,
    4,
)  # how it looks. GUESSED is added when its roof is from a rule, not from the map
# What has no windows, by the value of building, man_made, historic, tourism or amenity
BLIND = {
    "obelisk", "tower", "chimney", "silo", "storage_tank", "water_tower", "cooling_tower", "monument", "memorial",
    "lighthouse", "church", "cathedral", "chapel", "temple", "mosque", "synagogue", "column", "bridge", "gasometer",
    "digester", "ruins", "statue", "pagoda", "place_of_worship", "pier", "pylon", "arch",
}  # fmt: skip
# Worth a shape of their own without any parts
ALONE = {"obelisk", "chimney", "silo", "storage_tank", "water_tower", "tower", "lighthouse", "monument"}
OPEN = {
    "roof", "canopy", "steps", "column", "porch", "deck", "balcony", "carport", "ramp", "stairs", "pillar", "arch",
    "railing",
}  # fmt: skip
COLOURS = {
    "marble": 0xE6E2D8,
    "limestone": 0xD3C8B0,
    "sandstone": 0xC4A67F,
    "granite": 0xB3ACA4,
    "stone": 0xD6CFC0,
    "concrete": 0xC3BFB6,
    "cement_block": 0xB9B4AA,
    "masonry": 0xC9BCA4,
    "plaster": 0xDDD5C4,
    "stucco": 0xDDD0B8,
    "brick": 0x96563F,
    "wood": 0x8D6B4A,
    "metal": 0xB4B9BC,
    "steel": 0xB4B9BC,
    "aluminium": 0xC3C8CB,
    "stainless_steel": 0xC3C8CB,
    "glass": 0x8FA3AD,
    "copper": 0x7FA393,
    "bronze": 0x5B5546,
    "gold": 0xD4AA3A,
    "slate": 0x5D6165,
    "asphalt": 0x6B6B6B,
    "tar_paper": 0x6B6B6B,
    "roof_tiles": 0xA05A3E,
    "grass": 0x7C8A56,
}
NAMES = {  # of the colours of web pages, the ones that are on the map
    "white": 0xF2F2EE,
    "black": 0x26282B,
    "gray": 0x808080,
    "lightgray": 0xD3D3D3,
    "darkgray": 0x8A8A8A,
    "silver": 0xC0C0C0,
    "brown": 0x7A4B30,
    "red": 0xB0392B,
    "maroon": 0x7A2A2A,
    "tan": 0xD2B48C,
    "beige": 0xE6DFC8,
    "yellow": 0xE0C341,
    "gold": 0xD4AA3A,
    "orange": 0xD0803A,
    "green": 0x4F7B55,
    "darkgreen": 0x2F5138,
    "teal": 0x3C7F7F,
    "blue": 0x3F6EA0,
    "lightblue": 0xA9C4D4,
    "darkblue": 0x2A3C66,
    "navy": 0x2B3A5C,
    "purple": 0x6E4A80,
    "pink": 0xDCA6AC,
    "cream": 0xEFE7CF,
    "ivory": 0xF1ECDC,
    "wheat": 0xE8D6AE,
    "sandybrown": 0xD9A066,
}
STOREY = 3.5  # metres, where only floors are known
SMALL = 0.3  # square metres
MOST = 250  # parts in one building, the largest ones
HIGHER = 4  # metres between two parts that make it worth drawing them
GAP = 0.15  # share of a building that no part covers before its own block fills it
ABOVE = 10  # metres: a part that belongs to no building has to be this high, such as the tower of a bridge
BEHIND = 0.3  # metres between two walls that would lie in one plane
HEAVY = 250_000  # bytes of one county's file
TIP = 0.1  # of an obelisk is its point


# From the US file to a list per county


def prepare():
    for made, command in (
        (SOME, ["tags-filter", SOURCE, *WANTED]),
        (
            SHAPES,
            ["export", "-f", "geojsonseq", "-x", "print_record_separator=false", "-u", "type_id"]
            + ["--geometry-types=polygon", SOME],
        ),
    ):
        if not os.path.exists(made):
            part = f"{made}.part{made[made.index('.') :]}"
            subprocess.run(["osmium", command[0], "--no-progress", "-O", "-o", part, *command[1:]], check=True)
            os.replace(part, made)


def ways(feature):
    """One element for each separate piece of an outline. osmium calls an outline twice its number, and a relation twice its number plus one."""
    n, shape = int(feature["id"][1:]), feature["geometry"]
    pieces = shape["coordinates"] if shape["type"] == "MultiPolygon" else [shape["coordinates"]]
    return [
        {"id": f"{'r' if n % 2 else 'w'}{n // 2}", "tags": feature["properties"], "line": with_holes(p[0], p[1:])}
        for p in pieces
    ]


def beside(counties, at, reach=0.03):
    """The closest county to a spot in the water, such as the tower of a bridge: borders follow the shore. None more than 3 km away."""
    x, y = at[0]
    k, away = math.cos(math.radians(y)), {}
    for c in counties.near((x - reach, y - reach, x + reach, y + reach)):
        away[c] = min(np.hypot((r[:, 0] - x) * k, r[:, 1] - y).min() for r in counties.rings[c])
    best = min(away, key=away.get, default=None)
    return best if best and away[best] < reach else None


def county_finder():
    """A function from a spot as (lon, lat) to (the code of its county, the point its map is measured from)."""
    found = borders.read(borders.COUNTIES, "NAMELSAD")
    counties = around.Counties(found)

    def county_at(spot):
        at = np.array([spot], float)
        code = next((c for c in counties.near((*spot, *spot)) if around.inside(at, counties.rings[c])[0]), None)
        code = code or beside(counties, at)
        return code, borders.middle(found[code])

    return county_at


class Ground(sources.Terrain):
    """The height of the land as the county files have it, without loading whole squares."""

    def __init__(self, projection):
        super().__init__(f"{RAW}/terrain", projection)
        self.coarse = CountyTerrain(f"{RAW}/terrain", projection)

    def height(self, x, y):
        return self.coarse.grid(int(x // TILE), int(y // TILE))(x, y)


def split():
    """raw/us/parts/<code>.jsonl for every county with parts."""
    prepare()
    counties = around.Counties(borders.read(borders.COUNTIES, "NAMELSAD"))
    found, last, lost = {}, None, 0
    with open(SHAPES) as f:
        for line in f:
            feature = json.loads(line)
            if feature["properties"].get("building:part", "no") == "no":
                continue
            for way in ways(feature):
                at = np.array(way["line"], float).mean(0)[None]
                near = ([last] if last else []) + counties.near((*at[0], *at[0]))
                last = next((c for c in near if around.inside(at, counties.rings[c])[0]), None) or beside(counties, at)
                if last:
                    found.setdefault(last, []).append(json.dumps(way, separators=(",", ":")) + "\n")
                else:
                    lost += 1
    os.makedirs(OUT, exist_ok=True)
    for code, lines in found.items():
        with open(f"{OUT}/{code}.jsonl", "w") as f:
            f.writelines(lines)
    everything = [json.loads(line) for lines in found.values() for line in lines]
    with open(f"{OUT}/{DECKS}", "w") as f:
        json.dump(decks.find(everything, part_of, county_finder(), Ground), f)
    print(f"{sum(map(len, found.values())):,} parts in {len(found):,} counties, {lost} outside any", flush=True)


# What the tags of one part say


def metres(text):
    """A height as people write it: 12, 12.5 m, 40', 40 ft, 6'2". None when it is no such thing."""
    text = (text or "").strip().lower().replace(",", ".")
    if m := re.fullmatch(r"(\d+(?:\.\d+)?)\s*(?:'|ft|feet)\s*(?:(\d+(?:\.\d+)?)\s*(?:\"|in)?)?", text):
        return (float(m[1]) + float(m[2] or 0) / 12) * 0.3048
    m = re.fullmatch(r"(\d+(?:\.\d+)?)\s*(?:m|metres|meters)?", text)
    return float(m[1]) if m and float(m[1]) < 1000 else None


def colour(tags, *keys):
    """0xRRGGBB from the first of these tags that names a colour or a material, else None."""
    for key in keys:
        text = (tags.get(key) or "").strip().lower().replace(" ", "").replace("grey", "gray")
        if m := re.fullmatch(r"#?([0-9a-f]{6})", text):
            return int(m[1], 16)
        if m := re.fullmatch(r"#([0-9a-f])([0-9a-f])([0-9a-f])", text):
            return int("".join(c * 2 for c in m.groups()), 16)
        found = (COLOURS if key.endswith("material") else NAMES).get(text)
        if found is not None:
            return found
    return None


COMPASS = ["n", "nne", "ne", "ene", "e", "ese", "se", "sse", "s", "ssw", "sw", "wsw", "w", "wnw", "nw", "nnw"]


def facing(text):
    """The way a roof runs down, in degrees clockwise from north."""
    text = (text or "").strip().lower()
    return COMPASS.index(text) * 22.5 if text in COMPASS else metres(text.removesuffix("°"))


def kinds_of(tags):
    """What the map calls it. A "tower" with many floors is full of flats, offices or hotel rooms, unless people come to see the tower."""
    keys = ["man_made", "historic", "tourism", "amenity", "bridge:support", "memorial", "building:shape", "building"]
    found = {k: tags.get(k) for k in keys}
    if found["building"] == "tower":
        found["building"] = None
    if (
        found["man_made"] == "tower"
        and number(tags.get("building:levels"), 200) > 8
        and found["tourism"] != "attraction"
    ):
        found["man_made"] = None
    return set(found.values()) - {None}


def levels(tags, key):
    n = number(tags.get(key), 200)
    return n * STOREY if n else None


class Part:
    """One piece, in metres: a wall from low to high on the line, and a roof from high to top."""

    def __init__(self, tags, line, low, high, top, shape="flat", turn=0, guessed=False):
        self.tags, self.line, self.low, self.high, self.top = tags, line, low, high, top
        self.shape, self.turn, self.guessed = shape, turn, guessed
        self.area = abs(signed_area(line))
        self.box = box_of(line)
        self.spot = spot_of(line)  # as it is on the map, whatever becomes of the line

    @property
    def upright(self):
        """Where its last upright wall ends: a roof with open ends has one at either end."""
        return self.top if self.shape in ("gabled", "skillion", "round") else self.high

    def holds(self, point):
        x, y = point
        return self.box[0] <= x <= self.box[2] and self.box[1] <= y <= self.box[3] and inside(point, self.line)


def box_of(line):
    xs, ys = [p[0] for p in line], [p[1] for p in line]
    return min(xs), min(ys), max(xs), max(ys)


def roof_of(tags, line, body):
    """(shape, metres high, turn, whether that is a guess) of the roof of a part whose walls and roof together are body metres high."""
    u, _, depth, _ = smallest_rect(line)
    shape = CALLED.get((tags.get("roof:shape") or "").strip().lower(), "flat")
    told = metres(tags.get("roof:height")) or levels(tags, "roof:levels")
    if shape == "flat" and "obelisk" in kinds_of(tags):
        return "pyramid", body * TIP, 0, True
    if shape == "onion" and len(line) < 8:
        shape = "pyramid"  # a bulb on a square is not what stands there
    usual = {"pyramid": 0.5, "dome": 0.5, "onion": 1, "gabled": 0.3, "hipped": 0.2, "skillion": 0.15, "round": 0.5}
    high = depth * usual.get(shape, 0.2)
    if shape in ("gabled", "hipped", "mansard"):
        high = min(high, 5)
    turn = math.degrees(math.atan2(u[1], u[0]))
    if shape == "skillion":
        turn = facing(tags.get("roof:direction"))
    elif tags.get("roof:orientation") == "across":
        turn += 90
    if shape == "flat" or turn is None:
        return "flat", 0, 0, False
    return shape, told or high, turn, False


def part_of(tags, line):
    """A Part from an outline in metres, or None when the map does not say how high it is."""
    if len(line) < 3 or abs(signed_area(line)) < SMALL:
        return None
    if signed_area(line) < 0:
        line = line[::-1]
    top = metres(tags.get("height")) or levels(tags, "building:levels")
    low = metres(tags.get("min_height")) or levels(tags, "building:min_level") or 0
    if not top or top <= low:
        return None
    shape, rise, turn, guessed = roof_of(tags, line, top - low)
    if shape == "pyramid" and rise > top - low and metres(tags.get("roof:height")):
        return Part(tags, line, low, top, top + rise, shape, turn)  # its height was meant without the roof
    return Part(tags, line, low, max(low, top - rise), top, shape, turn, guessed)


# From parts to a building


def spots(line, most=24):
    """Points all over the inside of an outline."""
    x0, y0, x1, y1 = box_of(line)
    step = max(x1 - x0, y1 - y0) / most
    found = (
        (x0 + (i + 0.5) * step, y0 + (j + 0.5) * step)
        for i in range(int((x1 - x0) / step) + 1)
        for j in range(int((y1 - y0) / step) + 1)
    )
    return [p for p in found if inside(p, line)] or [
        (sum(p[0] for p in line) / len(line), sum(p[1] for p in line) / len(line))
    ]


def seen(parts):
    """The parts that can be seen, each only from where it comes out of another one. What stands inside another is hidden up to the roof of
    that one, and two walls in one plane would flicker."""
    out = []
    for p in sorted(parts, key=lambda p: (-p.area, -p.top)):
        x, y = (p.box[0] + p.box[2]) / 2, (p.box[1] + p.box[3]) / 2
        inner = spots(p.line, 7) + [(a + (x - a) * 0.03, b + (y - b) * 0.03) for a, b in p.line]
        for q in sorted(out, key=lambda q: q.low):
            if q.high <= p.low or q.low >= p.top or sum(map(q.holds, inner)) < 0.97 * len(inner):
                continue
            if q.low <= p.low + 0.1:
                p.low = q.high
            elif p.shape == "flat" and p.top <= q.high:  # a column below something larger, which hides the rest of it
                p.high = p.top = q.low
        if p.top - p.low > 0.2:
            p.high = max(p.high, p.low)
            clear(p, out)
            if signed_area(p.line) > SMALL / 3:  # what is left of it
                out.append(p)
    return out


def clear(p, others):
    """Moves the walls of a part until none lies in one plane with a wall of the others."""
    exact = lambda line: [(round(x, 1), round(y, 1)) for x, y in line]  # as the file has them
    p.line = exact(p.line)
    for n in range(20):  # back from one wall it can come into the plane of another
        line = exact(set_back(p, others))
        if line == p.line:
            return
        if signed_area(line) < 0.5 * p.area:  # a column is too thin for that: it gets a little smaller all round
            (x0, y0, x1, y1), k = box_of(p.line), 0.9 if n < 6 else 0.97
            x, y = (x0 + x1) / 2, (y0 + y1) / 2
            line = [(x + (a - x) * k, y + (b - y) * k) for a, b in p.line]
        p.line = exact(line)


def set_back(p, others):
    """The outline of a part, with each side that lies in one plane with a wall of another part a little behind it: the graphics chip would
    draw now one of them and now the other."""
    line, n = list(p.line), len(p.line)
    for i in range(n):
        (ax, ay), (bx, by) = p.line[i], p.line[(i + 1) % n]
        long = math.hypot(bx - ax, by - ay)
        if long < 0.3:
            continue
        ux, uy = (bx - ax) / long, (by - ay) / long
        behind = [0.0]
        for q in others:
            if min(p.upright, q.upright) - max(p.low, q.low) < 0.04 or not boxes_touch(p.box, q.box):
                continue
            for (cx, cy), (dx, dy) in zip(q.line, q.line[1:] + q.line[:1]):
                wide = math.hypot(dx - cx, dy - cy)
                if wide < 0.3 or ((dx - cx) * ux + (dy - cy) * uy) / wide < 0.999:
                    continue
                from_, to = (cx - ax) * ux + (cy - ay) * uy, (dx - ax) * ux + (dy - ay) * uy
                off = (cy - ay) * ux - (cx - ax) * uy  # how far the other wall is behind this one
                if min(long, to) - max(0, from_) > 0.3 and -BEHIND < off < BEHIND * 3:
                    behind.append(off + BEHIND)
        if (d := max(behind)) > 0:
            for k in (i, (i + 1) % n):
                line[k] = line[k][0] - uy * d, line[k][1] + ux * d
    return line


def boxes_touch(a, b):
    return a[0] < b[2] + 1 and b[0] < a[2] + 1 and a[1] < b[3] + 1 and b[1] < a[3] + 1


def filled(own, height, parts):
    """The block of the building itself as one more part, where the parts leave a hole. As high as the lowest of them that stands on the
    ground, or as the whole building when they only add to it."""
    points, size = spots(own), abs(signed_area(own))
    bare = sum(not any(p.top > 2.5 and p.holds(q) for p in parts) for q in points) / len(points)
    if bare <= GAP or not height:
        return []
    if bare < 1 - 3 * GAP:
        height = min([height] + [p.high for p in parts if p.low < 3 and p.high > 2.5 and p.area > 0.1 * size])
    return [Part({}, own, 0, height, height)]


def worth(parts, kind=OFFICE):
    """Do these parts give a building another shape than we draw? Shops, churches, banks and so on have a look of their own, with doors and
    signs, so a single sloped roof is no reason to lose that."""
    if kind != OFFICE and len(parts) < 3 and not any(p.shape in ("dome", "onion") or p.top > 25 for p in parts):
        return False
    tops = [p.top for p in parts if p.area > 4]
    return any(p.shape != "flat" or p.low > 2.5 for p in parts) or (len(tops) > 1 and max(tops) - min(tops) >= HIGHER)


def look(part, whole, domes):
    """PLAIN, WINDOWS or GLASS. Windows only where there is a wall for them, in what is used as a building."""
    _, _, depth, _ = smallest_rect(part.line)
    drum = (
        part.low > 2
        and part.high - part.low < 2 * depth
        and any(d.low >= part.high - 1 and part.holds(smallest_rect(d.line)[3]) for d in domes)
    )
    if (
        (kinds_of(part.tags) | whole) & BLIND
        or part.tags.get("building:part") in OPEN
        or part.high - part.low < 3
        or depth < 6
        or part.area < 60
        or drum  # what carries a dome
    ):
        return PLAIN
    return GLASS if part.tags.get("building:material") in ("glass", "mirror") else WINDOWS


def stately(tags):
    """Old or public, such as a city hall. When the map has no colour for it, stone is a better guess than a tower of glass."""
    return (
        bool({"historic", "heritage"} & tags.keys())
        or tags.get("amenity") in ("townhall", "courthouse", "library", "place_of_worship")
        or tags.get("building") in ("government", "public", "civic", "cathedral", "church", "palace")
    )


def encode(part, tags, whole, domes, ox, oy):
    """[low, high, top, shape, turn, wall, roof, look, line]: lengths in dm, colours as numbers, -1 when the map has none."""
    wall = colour(part.tags, "building:colour", "building:material")
    if wall is None:
        wall = colour(tags, "building:colour", "building:material")
    if wall is None and stately(tags):
        wall = COLOURS["stone"]
    roof = colour(part.tags, "roof:colour", "roof:material")
    if roof is None and not part.tags:
        roof = colour(tags, "roof:colour", "roof:material")
    if roof is None and part.shape not in ("flat", "skillion"):
        roof = wall
    return [
        *(decimetres(v) for v in (part.low, part.high, part.top)),
        SHAPE.index(part.shape),
        round(part.turn) % (360 if part.shape == "skillion" else 180),
        -1 if wall is None else wall,
        -1 if roof is None else roof,
        look(part, whole, domes) + GUESSED * part.guessed,
        delta_line(part.line, ox, oy),
    ]


class Block:
    """A building of a finished county: its square, its entry there, its outline in metres from the county's origin."""

    def __init__(self, i, j, entry):
        self.i, self.j, self.entry = i, j, entry
        self.line = [(x + i * TILE, y + j * TILE) for x, y in corners(entry)]
        self.key = [entry[3][0], entry[3][1], len(entry[3]) // 2]
        self.spot = spot_of(self.line)
        self.area = abs(signed_area(self.line))
        self.box = box_of(self.line)

    holds = Part.holds


def spot_of(line):
    """The same for an outline in metres and for that outline in tenths of a metre, nearly always."""
    return len(line), round(line[0][0], 1), round(line[0][1], 1)


def group(block, tags, parts, others, stepped=False):
    """[x, y, corners, [more buildings that are in it, ...], [part, ...]] of one building, or None when its parts add nothing."""
    whole, ox, oy = kinds_of(tags), block.i * TILE, block.j * TILE
    height = block.entry[0] / 10
    if worth(parts, block.entry[1]):
        parts = parts + filled(block.line, height, parts)
    elif whole & ALONE:
        parts = [part_of({**tags, "height": tags.get("height") or str(height)}, block.line)]
    else:
        return None
    parts = sorted(seen([p for p in parts if p]), key=lambda p: -p.area * (p.top - p.low))[:MOST]
    domes = [p for p in parts if p.shape in ("dome", "onion") and p.low > 2.5]
    same = {p.spot for p in parts}  # another building of the map that is one of these parts
    also = [
        o.key for o in others if o is not block and (stepped or o.spot in same) and (o.i, o.j) == (block.i, block.j)
    ]
    return [*block.key, also, [encode(p, tags, whole, domes, ox, oy) for p in parts]] if parts else None


def cell(point):
    return int(point[0] // 64), int(point[1] // 64)


def larger(block, cells):
    """Does another building hold all of this one?"""
    points = spots(block.line, 5)
    return any(
        o is not block and o.area > 1.1 * block.area and all(map(o.holds, points))
        for o in cells.get(cell(points[0]), ())
    )


def cells_of(blocks):
    cells = collections.defaultdict(list)
    for b in blocks:
        for i in range(int(b.box[0] // 64), int(b.box[2] // 64) + 1):
            for j in range(int(b.box[1] // 64), int(b.box[3] // 64) + 1):
                cells[i, j].append(b)
    return cells


def home_of(part, cells):
    """The building a part belongs to: the smallest one that holds most of it."""
    points = spots(part.line, 6)
    found = {id(b): b for x, y in points[:: max(1, len(points) // 5)] for b in cells.get(cell((x, y)), ())}
    fits = [b for b in found.values() if b.area > 0.8 * part.area and sum(map(b.holds, points)) > 0.6 * len(points)]
    return min(fits, key=lambda b: b.area, default=None)


def choose(blocks, elements, tags_at, projection, stepped=False):
    """{(i, j): [group, ...]} from a county's buildings and its list of parts. tags_at(block) gives the map's tags of a building.
    stepped: the towers among them are in steps already, each a building of its own inside the lowest one."""
    blocks = [b for b in blocks if not (b.entry[1] == PLACE and b.entry[4] in FIXED)]
    pieces = [part_of(e["tags"], [projection.to_local(lat, lon) for lon, lat in e["line"][:-1]]) for e in elements]
    pieces = [p for p in pieces if p]
    everyone, known = cells_of(blocks), {p.spot for p in pieces}
    # A building that is a part of a larger one goes with that one.
    within = {id(b) for b in blocks if (stepped or b.spot in known) and larger(b, everyone)}
    blocks = [b for b in blocks if id(b) not in within]
    cells, mine, alone, out = cells_of(blocks), collections.defaultdict(list), [], collections.defaultdict(list)
    for part in pieces:
        if home := home_of(part, cells):
            mine[id(home)].append(part)
        elif part.top >= ABOVE and "bridge:support" in part.tags:
            alone.append(part)
    for b in blocks:
        parts, tags = mine.get(id(b), []), tags_at(b)
        if not (parts and b.entry[1] != HOUSE or kinds_of(tags) & ALONE):
            continue
        others = {id(o): o for p in parts for o in everyone.get(cell(p.line[0]), ())}
        if stepped:
            near = {id(o): o for q in spots(b.line, 9) for o in everyone.get(cell(q), ()) if id(o) in within}
            others = {k: o for k, o in near.items() if all(map(b.holds, spots(o.line, 5)))}
        if found := group(b, tags, parts, others.values(), stepped):
            out[b.i, b.j].append(found)
    for spot, parts in together(alone).items():
        i, j = tile_of(*spot)
        out[i, j].append([0, 0, 0, [], [encode(p, {}, {"bridge"}, [], i * TILE, j * TILE) for p in seen(parts)]])
    return dict(out)


def together(parts, reach=40):
    """Parts without a building that stand beside each other, such as the legs of one tower of a bridge, by the place of the largest."""
    out = {}
    for p in sorted(parts, key=lambda p: -p.area):
        at = smallest_rect(p.line)[3]
        out.setdefault(next((s for s in out if math.dist(s, at) < reach), at), []).append(p)
    return out


def tagged(path, blocks, projection, extra=()):
    """The tags of the map's buildings, as a function of the block. Reads the file once and keeps only these."""
    wanted = {b.spot: {} for b in blocks}
    box = [f(b.box[k] for b in blocks) for k, f in enumerate((min, min, max, max))] if blocks else [0] * 4

    def add(tags, points):
        line = [projection.to_local(*p) for p in points[:-1]]
        if len(line) > 2:
            k = spot_of(line[::-1] if signed_area(line) < 0 else line)
            if k in wanted:
                wanted[k] = tags

    for o in osmium.FileProcessor(path).with_locations().with_filter(osmium.filter.KeyFilter("building")):
        if o.is_way() and len(o.nodes) > 3 and o.nodes[0].location.valid():
            x, y = projection.to_local(o.nodes[0].location.lat, o.nodes[0].location.lon)
            if box[0] - 9 < x < box[2] + 9 and box[1] - 9 < y < box[3] + 9:
                add(dict(o.tags), [(n.location.lat, n.location.lon) for n in o.nodes if n.location.valid()])
    for e in extra:
        add(e["tags"], [(p["lat"], p["lon"]) for p in e["geometry"]])
    return lambda b: wanted[b.spot]


def blocks_of(index, pack, squares):
    """The buildings of these squares, without rows of townhouses: nobody draws those in parts."""
    out = []
    for key in squares:
        pack.seek(index[key][0])
        i, j = map(int, key.split("_"))
        found = json.loads(gzip.decompress(pack.read(index[key][1])))["b"]
        out += [Block(i, j, b) for b in found if b[1] != TOWNHOUSES and b[3]]
    return out


@functools.cache
def index_of(us, code):
    return match.read(f"{us}/{code}.json.gz")


def has_square(us, code, ring):
    """Does this county have the square in which the first corner of a ring lies?"""
    with contextlib.suppress(FileNotFoundError):
        index = index_of(us, code)
        i, j = tile_of(*Projection(*index["origin"]).to_local(*ring[0][::-1]))
        return f"{i}_{j}" in index["squares"]
    return False


def decks_in(us, code):
    """The pieces of deck that this county draws: its own, and those of a county that has no square there, as in the middle of the water."""
    path = f"{OUT}/{DECKS}"
    if not os.path.exists(path):
        return []
    with open(path) as f:
        found = json.load(f)
    return found.get(code, []) + [
        piece
        for other, pieces in found.items()
        for piece in pieces
        if other != code and has_square(us, code, piece[0]) and not has_square(us, other, piece[0])
    ]


def lifted(found, projection):
    """{(i, j): group} of pieces of deck, see decks.py. Their heights count from the sea and not from the ground below."""
    out = {}
    for ring, low, start, end, tags in found:
        line = [projection.to_local(lat, lon) for lon, lat in ring]
        (ax, ay), (bx, by) = line[:2] if start >= end else line[1::-1]
        i, j = tile_of(*line[0])
        sloped = abs(start - end) > 0.04
        part = Part(tags, line, low, min(start, end), max(start, end), "skillion" if sloped else "flat")
        part.turn = math.degrees(math.atan2(bx - ax, by - ay)) % 360
        out.setdefault((i, j), [0, 0, 0, [[0]], []])[4].append(encode(part, {}, {"bridge"}, [], i * TILE, j * TILE))
    return out


def write(path, chosen, updated):
    squares = {f"{i}_{j}": groups for (i, j), groups in sorted(chosen.items())}
    size = tiles.write_json(path, {**CREDIT, "updated": updated, "shapes": SHAPE, "squares": squares})
    groups = [g for s in squares.values() for g in s]
    count = sum(len(g[4]) for g in groups)
    print(f"{path}: {len(groups)} buildings of {count} parts, {len(squares)} squares, {size / 1e3:.1f} KB", flush=True)


def lines(path):
    if not os.path.exists(path):
        return []
    with open(path) as f:
        return [json.loads(line) for line in f]


def light(chosen, limit=HEAVY):
    """What fits in a file of this size: everyone who comes near the county loads all of it. Where people have drawn thousands of small
    buildings in parts, the tiny pieces go first, and then the lowest buildings stay blocks."""

    def size(c):
        return len(gzip.compress(json.dumps([*c.values()], separators=(",", ":")).encode()))

    if size(chosen) <= limit:
        return chosen
    chosen, least = {k: [g if not g[2] else brief(g) for g in groups] for k, groups in chosen.items()}, 0
    while size(chosen) > limit:
        least += 10
        high = {k: [g for g in groups if not g[2] or max(p[2] for p in g[4]) >= least] for k, groups in chosen.items()}
        chosen = {k: groups for k, groups in high.items() if groups}
    return chosen


def county(code, updated, us="us", out=None):
    with gzip.open(f"{us}/{code}.json.gz") as f:
        index = json.load(f)
    projection = Projection(*index["origin"])
    with open(f"{us}/{code}.pack", "rb") as pack:
        blocks = blocks_of(index["squares"], pack, index["squares"])
    tags = tagged(f"{RAW}/counties/{code}.osm.pbf", blocks, projection, lines(f"{RAW}/relations/{code}.jsonl"))
    chosen = choose(blocks, lines(f"{OUT}/{code}.jsonl"), tags, projection)
    for square, deck in lifted(decks_in(us, code), projection).items():
        chosen.setdefault(square, []).append(deck)
    chosen = {k: g for k, g in chosen.items() if f"{k[0]}_{k[1]}" in index["squares"]}
    chosen = light(chosen)
    if chosen:
        write(f"{out or us}/{code}.parts.json.gz", chosen, updated)
    return chosen


TALL = 210  # metres: of a town only such buildings are kept, and domes of many parts. Its file is part of everyone's first visit
FAMOUS = 20  # parts
SPECK = 0.006  # share of a building below which a part is left out there, unless it reaches higher than the rest


def brief(group):
    """A building of a town without its smallest pieces."""
    *key, parts = group
    big = [(abs(signed_area(corners([0, 0, 0, p[8]]))), p) for p in parts]
    whole = sum(a * (p[2] - p[0]) for a, p in big)
    kept, top = [], 0
    for a, p in sorted(big, key=lambda q: -q[0] * (q[1][2] - q[1][0])):
        if a * (p[2] - p[0]) > SPECK * whole or p[2] > top + 50:
            kept.append(p)
        top = max(top, p[2])
    return [*key, kept]


def town(name, updated, code="36061", data="public-data", out=None):
    """The same for a town with squares of its own. Its towers have steps already (towers.py), as buildings beside each other: those are
    among the parts again, and are named so that they are not drawn twice. Where flats were sold the building stays as it is, because they
    light up on its walls."""
    with open(f"pipeline/towns/{name}.json") as f:
        projection = Projection(*json.load(f)["origin"])
    blocks, sold = [], set()
    for file in sorted(os.listdir(f"{data}/{name}")):
        if m := re.fullmatch(r"(-?\d+)_(-?\d+)\.json\.gz", file):
            with gzip.open(f"{data}/{name}/{file}") as f:
                square = json.load(f)
            lit = {n for n, *_ in square.get("s", ())}
            for n, b in enumerate(square["b"]):
                if b[1] != TOWNHOUSES and b[3]:
                    blocks.append(Block(int(m[1]), int(m[2]), b))
                    if n in lit:
                        sold.add((blocks[-1].i, blocks[-1].j, *blocks[-1].key))
    tags = tagged(f"{RAW}/counties/{code}.osm.pbf", blocks, projection, lines(f"{RAW}/relations/{code}.jsonl"))
    chosen = choose(blocks, lines(f"{OUT}/{code}.jsonl"), tags, projection, stepped=True)

    def wanted(square, g):
        if any((*square, *key) in sold for key in (g[:3], *g[3])):
            return False
        domed = any(SHAPE[p[3]] in ("dome", "onion") for p in g[4])
        return len(g[4]) > 4 and max(p[2] for p in g[4]) > 10 * TALL or domed and len(g[4]) >= FAMOUS

    kept = {k: [brief(g) for g in groups if wanted(k, g)] for k, groups in chosen.items()}
    write(f"{out or f'{data}/{name}'}/parts.json.gz", {k: g for k, g in kept.items() if g}, updated)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("codes", nargs="*")
    parser.add_argument("--us", default="us", help="folder with the finished counties")
    parser.add_argument("--out", help="folder to write to, if another")
    a = parser.parse_args()
    if not os.path.isdir(OUT):
        split()
    day = date_of(SOURCE)
    if a.codes == ["nyc"]:
        town("nyc", day)
        raise SystemExit
    for c in a.codes or sorted(n[:5] for n in os.listdir(a.us) if n == f"{n[:5]}.json.gz"):
        county(c, day, a.us, a.out)
