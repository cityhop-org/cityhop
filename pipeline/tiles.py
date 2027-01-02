"""Sorts the map into 512 m tiles and turns each into its two files. Format: docs/tile-format.md."""

import gzip
import io
import json
import math
import re
from collections import defaultdict
from dataclasses import dataclass, field

import numpy as np
from PIL import Image, ImageDraw

from . import places, sidewalks
from .buildings import HOUSE, PLACE, SHOP, add_place, classify, read_building
from .geo import TILE, decimetres, delta_line, inside, runs_by_tile, tile_of

GRID = 16  # metres between height samples, so 33 x 33 per tile
ROAD_WIDTH = {
    "motorway": 15,
    "motorway_link": 7,
    "trunk": 14,
    "primary": 14,
    "secondary": 13,
    "secondary_link": 7,
    "tertiary": 10,
    "residential": 8,
    "unclassified": 8,
    "living_street": 7,
    "service": 4.5,
    "pedestrian": 6,  # a street that is for feet only
    "footway": 1.8,
    "cycleway": 2.5,
    "path": 1.5,
}
PATHS = ("footway", "cycleway", "path", "pedestrian")
STREET = re.compile(
    r"\b(street|st|avenue|ave|road|rd|drive|dr|lane|ln|court|ct|circle|cir|place|pl|way|trace|trail|terrace|boulevard|blvd|parkway|square|walk|"
    r"row|alley|mews|crossing|close|loop|run|path|point|ridge|glen|cove|landing|commons|plaza)( (north|south|east|west)+| [nsew]{1,2})?$",
    re.I,
)
NOT_A_STREET = re.compile(
    r"^\d+ |driveway|parking|entrance|entry|\bexit|\bramp|access|service r(oa)?d|maintenance|fire (road|lane)|bus (lane|loop)|drop.?off|"
    r"drive.?(thru|through)|private|aqueduct|campground|loading|car wash|residence",
    re.I,
)
LONG = 60  # metres: a covered street shorter than this is a passage through a building
APRON = 17  # metres: a parking aisle with a row of cars on each side


@dataclass
class Road:
    points: list
    width: float
    name: str
    highway: str
    aisle: bool = False  # the lane between two rows of parked cars
    covered: bool = False  # a street for feet with a roof over it, such as Fremont Street
    walk: tuple = (0, 0, False)  # its sidewalks: left, right, or on a side nobody names. See sidewalks.py


@dataclass
class Tile:
    buildings: list = field(default_factory=list)
    roads: list = field(default_factory=list)
    places: list = field(default_factory=list)  # (x, y, name, category)


def halfway(points):
    """[x, y, heading] in the middle of a road: where someone who looks for it is put down."""
    a, b = points[len(points) // 2 - 1], points[len(points) // 2]
    return [round(a[0]), round(a[1]), round(math.atan2(b[0] - a[0], b[1] - a[1]), 2)]


def is_lane(tags):
    """A service road that people give as their address, such as one inside a townhouse complex. Not a driveway, a ramp or a car park."""
    name, kind = tags.get("name", ""), tags.get("service")
    if (
        tags.get("highway") != "service"
        or tags.get("tunnel") == "yes"
        or not re.search("[^\\W\\d_]{3}", name)
        or NOT_A_STREET.search(name)
    ):
        return False
    return kind in (None, "alley") or kind == "driveway" and bool(STREET.search(name))


def sort_into_tiles(elements, projection):
    """OSM elements to ({(i, j): Tile}, {street name: [x, y, heading]}, the same for named service roads that share no street's name)."""
    tiles, streets, lanes, points_of_interest = defaultdict(Tile), {}, {}, []
    beside = sidewalks.Beside()
    for e in elements:
        tags = e.get("tags", {})
        if e["type"] == "node":
            if not tags.get("name") or not (tags.get("shop") or tags.get("amenity") or tags.get("office")):
                continue
            x, y = projection.to_local(e["lat"], e["lon"])
            points_of_interest.append((x, y, tags))
            if tags.get("shop") or tags.get("amenity"):
                category = "shop" if tags.get("shop") else tags["amenity"]
                tiles[tile_of(x, y)].places.append((x, y, tags["name"], category))
        elif e["type"] == "way" and "geometry" in e:
            points = [projection.to_local(p["lat"], p["lon"]) for p in e["geometry"]]
            if "building" in tags and len(points) > 3:
                b = read_building(e, points)
                if b:
                    tile = tiles[tile_of(*b.centre)]
                    tile.buildings.append(b)
                    if b.name and b.kind != HOUSE:
                        tile.places.append((*b.centre, b.name, "building"))
            elif (
                tags.get("highway") in ROAD_WIDTH
                and tags.get("tunnel") != "yes"
                and len(points) > 1
                and tags.get("area") != "yes"
            ):
                width, name = ROAD_WIDTH[tags["highway"]], tags.get("name", "")
                if name and width >= 6:
                    streets[name] = halfway(points)
                elif is_lane(tags):
                    lanes[name] = halfway(points)
                roofed = (
                    tags["highway"] == "pedestrian"
                    and tags.get("covered") == "yes"
                    and sum(math.dist(a, b) for a, b in zip(points, points[1:])) > LONG
                )
                if sidewalks.is_sidewalk(tags):
                    beside.add(points)
                walk = (0, 0, False) if tags["highway"] in PATHS else sidewalks.told(tags)
                for key, run in runs_by_tile(points):
                    tiles[key].roads.append(
                        Road(run, width, name, tags["highway"], tags.get("service") == "parking_aisle", roofed, walk)
                    )
    for road in (r for t in tiles.values() for r in t.roads):
        if road.width >= 7 and road.highway not in sidewalks.ROADWAYS:
            road.walk = sidewalks.settle(road.walk, road.points, road.width, beside)
    for x, y, tags in points_of_interest:
        around = [b for t in neighbours(tiles, *tile_of(x, y)) for b in t.buildings if inside((x, y), b.ring)]
        if around:  # outlines can overlap: a store inside a mall belongs to the store
            add_place(min(around, key=lambda b: b.area), tags, x, y)
    places.mark(tiles, elements, projection)
    return tiles, streets, {n: at for n, at in lanes.items() if n not in streets}


def neighbours(tiles, i, j):
    """The tile and the eight around it, as far as they exist."""
    near = [(i + di, j + dj) for di in (-1, 0, 1) for dj in (-1, 0, 1)]
    return [tiles[key] for key in near if key in tiles]


def classify_tile(tiles, i, j, photo, overrides):
    """photo: height x width x 3 array, one pixel per metre, north up."""
    roads = [r for t in neighbours(tiles, i, j) for r in t.roads]
    for b in tiles[i, j].buildings:
        px = int(min(TILE - 1, max(0, b.centre[0] - i * TILE)))
        py = int(min(TILE - 1, max(0, TILE - (b.centre[1] - j * TILE))))
        patch = photo[max(0, py - 4) : py + 5, max(0, px - 4) : px + 5].reshape(-1, 3)
        classify(b, np.median(patch, axis=0), roads, overrides.get(str(b.id), {}))


def occupied(tile, ox, oy):
    """Mask of where trees may not stand: buildings, driveways and roads."""
    mask = Image.new("L", (TILE, TILE))
    draw = ImageDraw.Draw(mask)
    pixels = lambda points: [(x - ox, TILE - (y - oy)) for x, y in points]
    for b in tile.buildings:
        if b.row:
            u, length, depth, c, side = b.row
            mx, my = c[0] - u[1] * side * (depth / 2 + 3), c[1] + u[0] * side * (depth / 2 + 3)
            ends = [(mx + u[0] * s * length / 2, my + u[1] * s * length / 2) for s in (-1, 1)]
            draw.line(pixels(ends), fill=1, width=8)
        draw.polygon(pixels(b.ring), fill=1)
        draw.line(pixels(b.ring + b.ring[:1]), fill=1, width=5)
    for r in tile.roads:
        draw.line(pixels(r.points), fill=1, width=int(APRON + 2 if r.aisle else r.width + 5))
    return np.asarray(mask)


def find_trees(photo, mask, i, j):
    """One try per 8 m square; a tree wherever the photo is dark green. Same result on every run."""
    trees, rng = [], np.random.default_rng((i + 500) * 1000 + j + 500)
    for row in range(TILE // 8):
        for col in range(TILE // 8):
            x = min(TILE - 1, int(col * 8 + rng.integers(0, 8)))
            y = min(TILE - 1, int(row * 8 + rng.integers(0, 8)))
            if mask[y, x]:
                continue
            r, g, b = photo[max(0, y - 2) : y + 3, max(0, x - 2) : x + 3].reshape(-1, 3).mean(0)
            if g > r * 1.02 and g > b * 1.02 and g < 118:
                trees += [x // 2, (TILE - 1 - y) // 2]
    return trees


def place_trees(points, i, j):
    """Known trees of one tile in the same form find_trees gives."""
    return [c for x, y in points for c in (int(x - i * TILE) // 2, int(y - j * TILE) // 2)]


def encode_building(b, ox, oy):
    rgb = (int(b.roof[0]) << 16) | (int(b.roof[1]) << 8) | int(b.roof[2])
    if b.row:
        u, length, depth, c, side = b.row
        shape = [
            decimetres(c[0] - ox),
            decimetres(c[1] - oy),
            decimetres(length),
            decimetres(depth),
            round(math.atan2(u[1], u[0]), 3),
            side,
        ]
        if b.row_units:
            shape.append(b.row_units)
    else:
        shape = delta_line(b.ring, ox, oy)
    signs = [[round(x - ox), round(y - oy), name, category] for x, y, name, category in b.signs]
    if b.kind == PLACE:
        return [decimetres(b.height), PLACE, rgb, shape, b.place, b.name, signs] + ([1] if b.drive else [])
    return [decimetres(b.height), b.kind, rgb, shape] + ([signs] if signs or b.kind == SHOP else [])


def encode_homes(homes, ox, oy):
    return [
        [round(h.x - ox), round(h.y - oy), round(h.value / 1000), h.year, h.beds, h.units, h.address] for h in homes
    ]


def encode_tile(tile, i, j, height, trees, props=(), walls={}, homes=(), sold={}, shared=()):
    ox, oy = i * TILE, j * TILE
    heights = [decimetres(height(ox + c * GRID, oy + r * GRID)) for r in range(33) for c in range(33)]
    base = min(heights)
    names = sorted({r.name for r in tile.roads})
    data = {
        "base": base,
        "h": [heights[0] - base] + [b - a for a, b in zip(heights, heights[1:])],
        "b": [encode_building(b, ox, oy) for b in tile.buildings],
        "w": "".join(str(walls.get(b.id, 0)) for b in tile.buildings),
        "v": encode_homes(homes, ox, oy),
        "r": [
            [
                decimetres(r.width),
                names.index(r.name),
                2 if r.aisle else int(r.highway in PATHS),
                delta_line(r.points, ox, oy),
            ]
            for r in tile.roads
        ],
        "names": names,
        "sw": "".join(sidewalks.code(r.walk) for r in tile.roads).rstrip("0"),  # "" too: asked, and nothing is known
        "p": [[round(x - ox), round(y - oy), name, category] for x, y, name, category in tile.places],
        "t": trees,
        "g": [
            [g["type"], round(g["x"] - ox, 1), round(g["y"] - oy, 1), g["a"], g["w"]]
            for g in props
            if tile_of(g["x"], g["y"]) == (i, j)
        ],
    }
    if shared:  # the homes the public site may show; publish.py puts them in place of v
        data["vp"] = encode_homes(shared, ox, oy)
    covered = [
        delta_line(r.points, ox, oy) for r in tile.roads if r.covered and math.dist(r.points[0], r.points[-1]) > 2
    ]
    if covered:
        data["a"] = covered
    looks = [
        [n, (b.wall[0] << 16 | b.wall[1] << 8 | b.wall[2]) if b.wall else -1, int(b.glass), int(b.hotel)]
        for n, b in enumerate(tile.buildings)
        if b.wall or b.glass or b.hotel
    ]
    if looks:
        data["c"] = looks
    if any(b.year for b in tile.buildings):
        data["y"] = [b.year for b in tile.buildings]
    if sold:  # [building number, floors, [[unit, floor or 0, price in thousands, "2026-07"], ...]]
        data["s"] = [
            [n, sold[b.id][0], [[s.unit, s.floor, round(s.price / 1000), s.month] for s in sold[b.id][1]]]
            for n, b in enumerate(tile.buildings)
            if b.id in sold
        ]
    return data


def zip_rings(features, projection):
    """{zip code: [flat ring x, y, x, y, ...]} in whole local metres."""
    out = {}
    for f in features:
        code = next(str(f["attributes"][n]) for n in ("ZCTA5", "ZCTA5CE20", "BASENAME") if f["attributes"].get(n))
        out[code] = [
            [round(c) for lon, lat, *_ in ring for c in projection.to_local(lat, lon)]
            for ring in f["geometry"]["rings"]
        ]
    return out


def write_json(path, value):
    """Returns the file size. mtime=0 so the same input always gives the same file."""
    data = gzip.compress(json.dumps(value, separators=(",", ":")).encode(), 9, mtime=0)
    with open(path, "wb") as f:
        f.write(data)
    return len(data)


def write_photo(path, image):
    buffer = io.BytesIO()
    image.save(buffer, "WEBP", quality=60, method=6)
    with open(path, "wb") as f:
        f.write(buffer.getvalue())
    return len(buffer.getvalue())
