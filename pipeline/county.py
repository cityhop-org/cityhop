"""One US county from an offline map file into one packed file: python -m pipeline.county <code> [...]

raw/us/counties/<code>.osm.pbf in, us/<code>.pack and us/<code>.json.gz out. The pack is every square's two files glued
together; the index says where each one starts, so a browser can ask for just the bytes it needs. There are no aerial photos
here: roof colours are made up, and the ground is painted from the map (woods, water, grass, paving)."""

import gc
import gzip
import io
import json
import math
import os
import random
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import osmium
from PIL import Image, ImageDraw

from . import kinds, match, origins, places, relations, sources
from . import tiles as tile_files
from .borders import middle
from .buildings import HOUSE, big_city, classify
from .destinations import destinations
from .geo import TILE, Projection, distance_to_segment, inside, tile_of
from .terrain import mend

RAW, OUT = "raw/us", "us"
TERRAIN_ZOOM = 12  # about 30 m per pixel, like the source data in most of the US
AT_ONCE = 60e6  # bytes of map file read in one go; a larger county is built in strips
MARGIN = 2  # squares that strips overlap on each side
GROUND = 128  # pixels across a square's ground picture
ROOFS = [(112, 104, 98), (92, 88, 86), (124, 104, 86), (100, 104, 110), (134, 124, 114), (84, 78, 74), (118, 92, 78)]
FLAT = [(168, 166, 160), (150, 148, 144), (176, 172, 164), (128, 126, 122)]
TYPICAL = {True: 100, False: 165}  # how bright the roof of a house is, and any other
PAINT = [  # (tag, values, colour), later ones on top
    ("landuse", {"residential"}, (118, 126, 84)),
    ("landuse", {"commercial", "retail", "industrial", "railway"}, (150, 147, 138)),
    ("landuse", {"farmland", "farmyard", "orchard", "vineyard"}, (156, 146, 96)),
    ("landuse", {"meadow", "grass", "cemetery", "recreation_ground", "village_green"}, (112, 134, 74)),
    ("landuse", {"forest"}, (72, 92, 54)),
    ("natural", {"wood", "scrub"}, (72, 92, 54)),
    ("natural", {"sand", "beach"}, (208, 194, 154)),
    ("natural", {"bare_rock", "scree"}, (142, 136, 126)),
    ("leisure", {"park", "golf_course", "garden", "dog_park"}, (106, 134, 72)),
    ("leisure", {"pitch", "playground"}, (98, 138, 78)),
    ("amenity", {"parking", "school", "university"}, (140, 138, 132)),
    ("natural", {"wetland"}, (104, 118, 84)),
    ("natural", {"water"}, (74, 104, 122)),
    ("waterway", {"riverbank"}, (74, 104, 122)),
    ("landuse", {"reservoir", "basin"}, (74, 104, 122)),
]
SPECKS = np.random.default_rng(7).integers(-6, 7, (2 * GROUND, 2 * GROUND, 1), np.int16)
WOODS = {("landuse", "forest"), ("natural", "wood")}


def read(path):
    """The file's features in the form the rest of the pipeline knows from the map server."""
    out = []
    for o in osmium.FileProcessor(path).with_locations().with_filter(osmium.filter.EmptyTagFilter()):
        if o.is_node():
            if len(o.tags):
                out.append(
                    {"type": "node", "id": o.id, "lat": o.location.lat, "lon": o.location.lon, "tags": dict(o.tags)}
                )
        elif o.is_way() and len(o.tags):
            points = [{"lat": n.location.lat, "lon": n.location.lon} for n in o.nodes if n.location.valid()]
            if len(points) > 1:
                out.append({"type": "way", "id": o.id, "tags": dict(o.tags), "geometry": points})
    return out


class Terrain(sources.Terrain):
    """Coarser heights than for a single town, shared between counties."""

    def fetch(self, tx, ty):
        path = f"{self.raw}/{tx}_{ty}.png"
        if not os.path.exists(path):  # neighbouring counties build at the same time: never show a half-written file
            mine = f"{path}.{os.getpid()}"
            sources.fetch_image(
                f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{TERRAIN_ZOOM}/{tx}/{ty}.png", mine
            )
            os.replace(mine, path)
        return path

    def fetch_for(self, squares):
        """Everything these squares need, many at a time: one by one, waiting for them took longer than the building."""
        need = set()
        for i, j in squares:
            left, top = self.projection.to_pixel(i * TILE, (j + 1) * TILE, TERRAIN_ZOOM)
            right, bottom = self.projection.to_pixel((i + 1) * TILE, j * TILE, TERRAIN_ZOOM)
            need |= {
                (x, y)
                for x in (int(left - 2) // 256, int(right + 2) // 256)
                for y in (int(top - 2) // 256, int(bottom + 2) // 256)
            }
        with ThreadPoolExecutor(16) as pool:
            list(pool.map(lambda t: self.fetch(*t), sorted(need)))

    def tile(self, tx, ty):
        if (tx, ty) not in self.tiles:
            a = np.asarray(Image.open(self.fetch(tx, ty)).convert("RGB"), np.float32)
            self.tiles[tx, ty] = mend(a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768)
        return self.tiles[tx, ty]

    def grid(self, i, j):
        """Heights at the 33 x 33 points of a square, as a function of x, y."""
        n = tile_files.GRID
        rows = []
        left, top = self.projection.to_pixel(i * TILE, (j + 1) * TILE, TERRAIN_ZOOM)
        right, bottom = self.projection.to_pixel((i + 1) * TILE, j * TILE, TERRAIN_ZOOM)
        x0, y0 = math.floor(left - 1), math.floor(top - 1)
        w, h = math.ceil(right + 1) - x0 + 1, math.ceil(bottom + 1) - y0 + 1
        sheet = np.empty((h, w), np.float32)
        for ty in range(y0 // 256, (y0 + h - 1) // 256 + 1):
            for tx in range(x0 // 256, (x0 + w - 1) // 256 + 1):
                a, b = max(x0, tx * 256), max(y0, ty * 256)
                c, d = min(x0 + w, tx * 256 + 256), min(y0 + h, ty * 256 + 256)
                sheet[b - y0 : d - y0, a - x0 : c - x0] = self.tile(tx, ty)[
                    b - ty * 256 : d - ty * 256, a - tx * 256 : c - tx * 256
                ]
        px = left - 0.5 - x0 + np.arange(33) * (right - left) / 32
        py = bottom - 0.5 - y0 + np.arange(33) * (top - bottom) / 32
        ix, iy = np.floor(px).astype(int), np.floor(py).astype(int)
        fx, fy = (px - ix)[None, :], (py - iy)[:, None]
        rows = (sheet[np.ix_(iy, ix)] * (1 - fx) + sheet[np.ix_(iy, ix + 1)] * fx) * (1 - fy) + (
            sheet[np.ix_(iy + 1, ix)] * (1 - fx) + sheet[np.ix_(iy + 1, ix + 1)] * fx
        ) * fy
        return lambda x, y: float(rows[int(y - j * TILE) // n, int(x - i * TILE) // n])


def land(elements, projection):
    """{square: [(colour, ring, is woods), ...]} in painting order, and trees the map knows one by one."""
    out, trees = {}, {}
    for e in elements:
        tags = e["tags"]
        if e["type"] == "node":
            if tags.get("natural") == "tree":
                x, y = projection.to_local(e["lat"], e["lon"])
                trees.setdefault(tile_of(x, y), []).append((x, y))
            continue
        if "building" in tags or "highway" in tags or len(e["geometry"]) < 4 or e["geometry"][0] != e["geometry"][-1]:
            continue
        for order, (key, values, colour) in enumerate(PAINT):
            if tags.get(key) in values:
                ring = [projection.to_local(p["lat"], p["lon"]) for p in e["geometry"][:-1]]
                xs, ys = [p[0] for p in ring], [p[1] for p in ring]
                for i in range(int(min(xs) // TILE), int(max(xs) // TILE) + 1):
                    for j in range(int(min(ys) // TILE), int(max(ys) // TILE) + 1):
                        out.setdefault((i, j), []).append((order, colour, ring, (key, tags[key]) in WOODS))
                break
    for painted in out.values():
        painted.sort(key=lambda p: p[0])
    return out, trees


def ground(painted, tile, i, j, dense):
    """A small picture of the ground, webp."""
    image = Image.new("RGB", (GROUND, GROUND), (152, 149, 141) if dense else (124, 130, 88))
    draw = ImageDraw.Draw(image)
    k = GROUND / TILE
    pixels = lambda ring: [((x - i * TILE) * k, GROUND - (y - j * TILE) * k) for x, y in ring]
    for _, colour, ring, _ in painted:
        draw.polygon(pixels(ring), fill=colour)
    at = (i * 37 + j * 101) % GROUND  # a different piece of one speckled sheet for each square
    a = np.asarray(image, np.int16) + SPECKS[at : at + GROUND, at : at + GROUND]
    buffer = io.BytesIO()
    Image.fromarray(a.clip(0, 255).astype(np.uint8)).save(buffer, "WEBP", quality=42, method=1)
    return buffer.getvalue()


def plant(painted, known, tile, i, j, dense):
    """Trees: the mapped ones, woods filled in, and some in the yards of houses. In 2 m steps, like tiles.find_trees."""
    ox, oy, rng = i * TILE, j * TILE, random.Random((i + 5000) * 10007 + j)
    mask = Image.new("1", (TILE // 4, TILE // 4))
    draw = ImageDraw.Draw(mask)
    for _, _, ring, woods in painted:
        draw.polygon([((x - ox) / 4, (y - oy) / 4) for x, y in ring], fill=int(woods))
    woods = np.asarray(mask)
    taken = np.asarray(tile_files.occupied(tile, ox, oy))
    spots = [(x - ox, y - oy) for x, y in known]
    if woods.any():
        for _ in range(int(woods.mean() * 1100)):
            x, y = rng.random() * (TILE - 1), rng.random() * (TILE - 1)
            if woods[int(y / 4), int(x / 4)]:
                spots.append((x, y))
    if not dense:
        for b in tile.buildings:
            if b.kind == HOUSE and rng.random() < 0.55:
                angle, far = rng.random() * 6.283, math.sqrt(b.area) * 0.5 + 5 + rng.random() * 9
                spots.append((b.centre[0] - ox + math.cos(angle) * far, b.centre[1] - oy + math.sin(angle) * far))
    out = []
    for x, y in spots:
        if 0 <= x < TILE and 0 <= y < TILE and not taken[TILE - 1 - int(y), int(x)]:
            out += [int(x) // 2, int(y) // 2]
    return out


def start_point(squares, keys):
    """The middle of a named street where the most places are, usually the main street of the biggest town: (how busy, [x, y, a])."""
    busy = lambda k: 3 * len(squares[k].places) + len(squares[k].buildings)
    for key in sorted(keys, key=lambda k: -busy(k))[:40]:
        named = [r for r in squares[key].roads if r.name and 6 <= r.width <= 14 and len(r.points) > 1]
        if named:
            points = max(named, key=lambda r: (r.width, math.dist(r.points[0], r.points[-1]))).points
            a, b = points[(len(points) - 1) // 2], points[(len(points) - 1) // 2 + 1]
            return busy(key), [
                round((a[0] + b[0]) / 2, 1),
                round((a[1] + b[1]) / 2, 1),
                round(math.atan2(b[0] - a[0], b[1] - a[1]), 3),
            ]
    return -1, None


def strips(county, projection, count):
    """The county's columns of squares in this many strips: [(first column, column after the last), ...]"""
    xs = [projection.to_local(lat, lon)[0] for polygon in county["polygons"] for lon, lat in polygon[0]]
    first, last = int(min(xs) // TILE) - MARGIN, int(max(xs) // TILE) + 1 + MARGIN
    edges = [first + (last - first) * n // count for n in range(count + 1)]
    return list(zip(edges, edges[1:]))


def cut_strip(path, projection, first, after, out):
    """The part of a map file around some columns, a little wider so that buildings at the edge know their neighbours."""
    (_, west), (_, east) = (
        projection.to_latlon((first - MARGIN) * TILE, 0),
        projection.to_latlon((after + MARGIN) * TILE, 0),
    )
    subprocess.run(
        [
            "osmium",
            "extract",
            "--no-progress",
            "--overwrite",
            "-s",
            "complete_ways",
            "-b",
            f"{west:.6f},-85,{east:.6f},85",
            "-o",
            out,
            path,
        ],
        check=True,
        capture_output=True,
    )


def worth_keeping(squares):
    """Squares with buildings or a named road, and the ones around any with a few buildings, so towns don't end at a cliff."""
    keep = {k for k, t in squares.items() if t.buildings or any(r.name and r.width >= 8 for r in t.roads)}
    for i, j in [k for k, t in squares.items() if len(t.buildings) > 4]:
        keep |= {(i + di, j + dj) for di in (-1, 0, 1) for dj in (-1, 0, 1)}
    for k in keep:
        squares[k]  # makes the empty ones
    return sorted(keep)


def build(code, county, most=AT_ONCE):
    """A map file larger than `most` bytes is read in strips, because reading takes about 60 times its size in memory."""
    start = time.time()
    path = f"{RAW}/counties/{code}.osm.pbf"
    projection = Projection(*middle(county))
    count = math.ceil(os.path.getsize(path) / most)
    index, streets, lanes, search, starts, features = {}, {}, {}, [], [], 0
    os.makedirs(OUT, exist_ok=True)
    with open(f"{OUT}/{code}.part", "wb") as pack, tempfile.TemporaryDirectory(dir=RAW) as folder:
        if count == 1:
            features = add(code, path, projection, None, pack, index, streets, lanes, search, starts)
        else:
            for n, (first, after) in enumerate(strips(county, projection, count)):
                cut_strip(path, projection, first, after, f"{folder}/strip.osm.pbf")
                features += add(
                    code,
                    f"{folder}/strip.osm.pbf",
                    projection,
                    range(first, after),
                    pack,
                    index,
                    streets,
                    lanes,
                    search,
                    starts,
                )
                print(
                    f"{code}: strip {n + 1} of {count}, {len(index)} squares, {time.time() - start:.0f} s",
                    file=sys.stderr,
                    flush=True,
                )
        at = pack.tell()
    kept = match.carried(OUT, code, index)  # asks the map this one replaces
    os.replace(f"{OUT}/{code}.part", f"{OUT}/{code}.pack")
    buildings = sum(n for *_, n in index.values())
    tile_files.write_json(
        f"{OUT}/{code}.find.json.gz", {"streets": {**lanes, **streets}, "places": destinations(search)}
    )
    size = tile_files.write_json(
        f"{OUT}/{code}.json.gz",
        {
            "name": county["name"],
            "state": county["state"],
            "origin": projection.origin,
            "start": max(starts, key=lambda s: s[0])[1],
            "bytes": at,
            "buildings": buildings,
            "squares": {k: v[:3] for k, v in index.items()},
        },
    )
    for part, data in kept.items():
        tile_files.write_json(f"{OUT}/{code}.{part}.json.gz", data)
    origins.county(code, origins.today(), OUT, raw=RAW)  # where its heights and trees are from, for the X-ray view
    return {
        "code": code,
        "name": f"{county['name']}, {county['state']}",
        "squares": len(index),
        "buildings": buildings,
        "bytes": at + size,
        "features": features,
        "seconds": round(time.time() - start, 1),
    }


def made_up(b):
    """A roof colour for a building nobody has a photo of: the one on the map, else made up, always the same one, because it is picked with the map's id."""
    relation, _, part = str(b.id).removeprefix("r").partition("/")
    colours = ROOFS if b.kind == HOUSE else FLAT
    if b.top:
        return b.top  # the map knows
    return colours[(int(relation) + int(part or 1) - 1) % 1009 % len(colours)]


def scanned(code, squares):
    """Measured walls and roofs of an earlier laser run, see laser.py, as a function of the building: (metres or 0, whether the roof slopes
    or None). That file lists buildings by their place in the square, so it counts only where the map it was made for, still in the folder, has the
    same buildings in the same order."""
    try:
        found = match.read(f"{OUT}/{code}.roofs.json.gz")["squares"]
        before = dict(match.buildings(OUT, code, found))
    except FileNotFoundError:
        found = before = {}
    known = {}
    for (i, j), tile in squares.items():
        key, old = f"{i}_{j}", before.get(f"{i}_{j}")
        entry = found.get(key)
        if (
            entry
            and old is not None
            and (len(entry) < 4 or entry[3] == match.print_of(old))
            and match.same(old, [tile_files.encode_building(b, i * TILE, j * TILE) for b in tile.buildings])
        ):
            heights, roofs = entry[1:3]
            # laser.py leaves the slope out (0) for what is drawn flat anyway, and writes 1 for a roof that is flat
            known.update(
                (id(b), (h / 10, None if not h else r > 1 if r else None if b.kind == HOUSE else True))
                for b, h, r in zip(tile.buildings, heights, roofs)
            )
    return lambda b: known.get(id(b), (0, None))


def is_dense(buildings):
    """Whether a square is a dense city: 30 percent of it is built on, and not with houses that stand alone. New neighborhoods in the
    Southwest are that full too, and they are no downtown."""
    if sum(b.area for b in buildings) <= 0.3 * TILE * TILE:
        return False
    alone = sum(b.area for b in buildings if b.kind == HOUSE and stands_alone(b, buildings))
    return alone < 0.5 * sum(b.area for b in buildings)


def stands_alone(b, buildings, gap=0.6):
    """No other building is closer than this, in metres. Houses in a row share a wall."""
    (x0, y0), (x1, y1) = (tuple(f(p[a] for p in b.ring) for a in (0, 1)) for f in (min, max))
    for o in buildings:
        if o is b:
            continue
        near = [p for p in o.ring if x0 - 60 < p[0] < x1 + 60 and y0 - 60 < p[1] < y1 + 60]
        if near and any(
            distance_to_segment(p, q, r) < gap
            for ps, ring in ((near, b.ring), (b.ring, o.ring))
            for p in ps
            for q, r in zip(ring, [*ring[1:], ring[0]])
        ):
            return False
    return True


def add(code, path, projection, columns, pack, index, streets, lanes, search, starts):
    """Read one map file and append its squares to the pack, only those in these columns if any are given."""
    elements = read(path)
    elements += relations.of(code, elements)
    squares, *named = tile_files.sort_into_tiles(elements, projection)
    painted, known = land(elements, projection)
    features = len(elements)
    del elements
    keys = [k for k in worth_keeping(squares) if columns is None or k[0] in columns]
    for kept, found in zip((streets, lanes), named):
        kept.update((n, at) for n, at in found.items() if columns is None or at[0] // TILE in columns)
    terrain = Terrain(f"{RAW}/terrain", projection)
    terrain.fetch_for(keys)
    for i, j in keys if columns is None else list(squares):  # a strip also needs the types of its neighbours' buildings
        roads = [r for t in tile_files.neighbours(squares, i, j) for r in t.roads]
        for b in squares[i, j].buildings:
            classify(b, made_up(b), roads, brightness=TYPICAL[b.kind == HOUSE])
    places.finish(squares)
    kinds.settle(
        [b for t in squares.values() for b in t.buildings],
        lambda b: [r for t in tile_files.neighbours(squares, *tile_of(*b.centre)) for r in t.roads],
        scanned(code, squares),
    )
    starts.append(start_point(squares, keys))
    for i, j in keys:
        tile, here = squares[i, j], painted.get((i, j), [])
        dense = is_dense(tile.buildings)
        for b in tile.buildings:
            if dense:
                big_city(b)
            elif b.measured and b.kind != HOUSE:
                b.height = max(3, min(b.measured, 450))
        data = tile_files.encode_tile(
            tile, i, j, terrain.grid(i, j), plant(here, known.get((i, j), ()), tile, i, j, dense)
        )
        shapes = tile_files.gzip.compress(json.dumps(data, separators=(",", ":")).encode(), 9, mtime=0)
        picture = ground(here, tile, i, j, dense)
        index[f"{i}_{j}"] = [pack.tell(), len(shapes), len(picture), len(tile.buildings)]
        pack.write(shapes + picture)
        search.append(((i, j), {k: data[k] for k in ("r", "names", "v", "p")}))
    return features


if __name__ == "__main__":
    gc.disable()  # millions of small objects and no loops between them: looking for loops took half the time
    os.makedirs(f"{RAW}/terrain", exist_ok=True)
    with open(f"{RAW}/counties.json") as f:
        borders = json.load(f)
    for code in sys.argv[1:]:
        print(json.dumps(build(code, borders[code])), flush=True)
