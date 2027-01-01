"""Street lights, poles, signals, bins, hydrants and a few signs: python -m pipeline.mapillary [nyc | county code ...] [--raw FOLDER]

Mapillary finds them in street photos people upload, and gives a type and a spot. This asks its official API for those, never for the
photos. Data: Mapillary, CC BY-SA 4.0, so it stays in a file of its own: <code>.objects.json.gz holds
{"source", "url", "licence", "updated", "types": [name, ...], "squares": {"i_j": [[type, x, y, heading], ...]}} with type a position in
types, x and y in tenths of a metre from the square's south-west corner, and heading in degrees: along the nearest street, with the street
on the left, as for someone driving past on the right.
Needs MAPILLARY_TOKEN, unless the answers are already in the raw folder. Keep it in a password manager that passes it to the command."""

import argparse
import collections
import datetime
import gzip
import json
import math
import os
import urllib.parse
import urllib.request

from . import records, sources, tiles
from .geo import TILE, Projection

API = "https://graph.mapillary.com/map_features"
CREDIT = {"source": "Mapillary", "url": "https://www.mapillary.com", "licence": "CC BY-SA 4.0"}
# Where to look: [south, west, north, east], and the folder of the town. A county reads its squares from us/.
AREAS = {
    "nyc": ([40.7379, -73.9950, 40.7469, -73.9828], "public-data/nyc"),
    "06073": ([32.978, -117.277, 33.008, -117.238], None),
    "13089": ([33.910, -84.365, 33.972, -84.270], None),
}
CELL, FULL = 0.005, 2000  # degrees asked for at once, and how many answers mean that there may be more

# name: (how Mapillary calls it, years it is trusted after it was last seen, metres within which two are the same one)
KINDS = {
    "light": (("object--street-light",), 10, 9),
    "pole": (("object--support--utility-pole",), 10, 7),
    "signal": (("object--traffic-light--general-",), 10, 11),
    "bin": (("object--trash-can",), 5, 4),
    "hydrant": (("object--fire-hydrant",), 10, 8),
    "stop": (("regulatory--stop--",), 8, 12),
    "yield": (("regulatory--yield--",), 8, 12),
    "no entry": (("regulatory--no-entry--",), 8, 12),
}
LIMITS = range(15, 70, 5)  # speed limits become "speed 25" and so on
PAVEMENT = 0.9  # metres from the kerb to where things stand
NEAR, PATH = 16, 6  # how far from a street, or from a footpath in a park, a thing may be
BY_PATH = ("light", "bin")  # what parks have too


def kind_of(value):
    for name, (starts, *_) in KINDS.items():
        if value.startswith(starts):
            return name
    if value.startswith("regulatory--maximum-speed-limit-"):
        number = value.split("-limit-")[1].split("-")[0]
        if number.isdigit() and int(number) in LIMITS:
            return f"speed {number}"
    return None


def rule(name):
    return KINDS.get(name, (None, 8, 12))[1:]


def ask(box, token, fetch=sources.download):
    """Everything in a box, cut in four where there is too much for one answer."""
    south, west, north, east = box
    query = urllib.parse.urlencode(
        {
            "bbox": f"{west:.6f},{south:.6f},{east:.6f},{north:.6f}",
            "limit": FULL,
            "fields": "id,object_value,geometry,last_seen_at",
        }
    )
    # The token goes in a header, so it is never part of an address that ends up in an error or a log.
    found = json.loads(fetch(urllib.request.Request(f"{API}?{query}", headers={"Authorization": "OAuth " + token})))[
        "data"
    ]
    if len(found) < FULL or north - south < CELL / 30:
        return found
    y, x = (south + north) / 2, (west + east) / 2
    return [
        f
        for b in ((south, west, y, x), (south, x, y, east), (y, west, north, x), (y, x, north, east))
        for f in ask(b, token, fetch)
    ]


def features(name, box, raw):
    path = f"{raw}/{name}.json"
    if not os.path.exists(path):
        token = os.environ.get("MAPILLARY_TOKEN") or exit("MAPILLARY_TOKEN is not set, see docs/adding-sources.md")
        south, west, north, east = box
        found = {}
        for i in range(math.ceil((north - south) / CELL)):
            for j in range(math.ceil((east - west) / CELL)):
                y, x = south + i * CELL, west + j * CELL
                found.update((f["id"], f) for f in ask((y, x, min(north, y + CELL), min(east, x + CELL)), token))
        os.makedirs(raw, exist_ok=True)
        with open(path, "w") as f:
            json.dump(list(found.values()), f)
    with open(path) as f:
        return json.load(f)


class Ground:
    """The streets and buildings around a spot, from the finished squares."""

    def __init__(self, squares):
        self.ways, self.walls = collections.defaultdict(list), collections.defaultdict(list)
        for (i, j), square in squares.items():
            for width, _, path, line in square["r"]:
                points = self.line(line, i, j)
                for a, b in zip(points, points[1:]):
                    if a != b:
                        for cell in self.cells([a, b], NEAR + width / 20):
                            self.ways[cell].append((a, b, width / 20, path == 1))
            for b in square["b"]:
                if b[1] != 2:
                    ring = self.line(b[3], i, j)
                    for cell in self.cells(ring, 1):
                        self.walls[cell].append(ring)

    @staticmethod
    def line(d, i, j):
        x, y, out = i * TILE, j * TILE, []
        for a, b in zip(d[::2], d[1::2]):
            x, y = x + a / 10, y + b / 10
            out.append((x, y))
        return out

    @staticmethod
    def cells(points, reach):
        xs, ys = zip(*points)
        return [
            (a, b)
            for a in range(int((min(xs) - reach) // 32), int((max(xs) + reach) // 32) + 1)
            for b in range(int((min(ys) - reach) // 32), int((max(ys) + reach) // 32) + 1)
        ]

    def near(self, x, y, footpath=False):
        """[(metres to the edge, x and y on the middle line, direction, half the width)], nearest first."""
        out = []
        for a, b, half, foot in self.ways.get((int(x // 32), int(y // 32)), ()):
            if foot == footpath:
                dx, dy = b[0] - a[0], b[1] - a[1]
                length = math.hypot(dx, dy)
                t = min(1, max(0, ((x - a[0]) * dx + (y - a[1]) * dy) / length**2))
                px, py = a[0] + dx * t, a[1] + dy * t
                out.append((math.hypot(x - px, y - py) - half, px, py, (dx / length, dy / length), half))
        return sorted(out)

    def built(self, x, y):
        for ring in self.walls.get((int(x // 32), int(y // 32)), ()):
            inside = False
            for (ax, ay), (bx, by) in zip(ring, ring[1:] + ring[:1]):
                if (ay > y) != (by > y) and x < (bx - ax) * (y - ay) / (by - ay) + ax:
                    inside = not inside
            if inside:
                return True
        return False


def stand(name, x, y, ground):
    """(x, y, heading) where a thing stands, or why it cannot be placed. Cameras see it from the road, so the spot is often in the road."""
    streets = ground.near(x, y)
    if name in ("stop", "yield"):  # at a corner it is the smaller street that has to wait
        streets.sort(key=lambda w: (w[0] > 6, w[4], w[0]))
    foot = False
    if not streets or streets[0][0] > NEAR:
        streets = [w for w in ground.near(x, y, True) if w[0] < PATH] if name in BY_PATH else []
        foot = True
    if not streets:
        return "no street near"
    _, px, py, (ux, uy), half = streets[0]
    side = 1 if (x - px) * uy - (y - py) * ux >= 0 else -1  # 1 is right of the line as drawn
    away = math.hypot(x - px, y - py)
    kerb = half + (0.4 if foot else PAVEMENT)
    if away < kerb:
        x, y = px + uy * side * kerb, py - ux * side * kerb
        if any(
            w[0] < 0.3 for w in ground.near(x, y)
        ):  # it only moved into the next street of a crossing: try the corner
            for other in ground.near(x, y)[:3]:
                if other[0] < 0.3:
                    vx, vy = other[3]
                    s = 1 if (x - other[1]) * vy - (y - other[2]) * vx >= 0 else -1
                    x, y = other[1] + vy * s * (other[4] + PAVEMENT), other[2] - vx * s * (other[4] + PAVEMENT)
            if any(w[0] < 0.3 for w in ground.near(x, y)):
                return "in the roadway"
    if ground.built(x, y):
        x, y = px + uy * side * kerb, py - ux * side * kerb
        if ground.built(x, y) or any(w[0] < 0.3 for w in ground.near(x, y)):
            return "inside a building"
    return x, y, math.degrees(math.atan2(ux * side, uy * side)) % 360


def place(found, projection, ground, today=None):
    """([(name, x, y, heading), ...], why things were left out)."""
    today = today or datetime.date.today()
    lost, groups = collections.Counter(), collections.defaultdict(list)
    for f in found:
        name = kind_of(f["object_value"])
        if not name:
            lost["a kind we do not draw"] += 1
            continue
        seen = (f.get("last_seen_at") or "")[:10]
        if not seen:
            lost["no date"] += 1
            continue
        if (today - datetime.date.fromisoformat(seen)).days > rule(name)[0] * 365.25:
            lost["last seen too long ago"] += 1
            continue
        lon, lat = f["geometry"]["coordinates"]
        x, y = projection.to_local(lat, lon)
        groups[name].append((seen, x, y))
    out = []
    for name, spots in groups.items():
        kept = []
        for _, x, y in sorted(spots, reverse=True):  # the one seen last decides where it is
            spot = stand(name, x, y, ground)
            if isinstance(spot, str):
                lost[spot] += 1
            elif any(math.hypot(spot[0] - a, spot[1] - b) < rule(name)[1] for a, b, _ in kept):
                lost["the same one again"] += 1
            else:
                kept.append(spot)
        out += [(name, *spot) for spot in kept]
    return out, lost


def pack(things, updated, wanted):
    types = sorted({t[0] for t in things})
    squares = {}
    for name, x, y, heading in sorted(things):
        i, j = int(x // TILE), int(y // TILE)
        if (i, j) in wanted:
            squares.setdefault(f"{i}_{j}", []).append(
                [types.index(name), round((x - i * TILE) * 10), round((y - j * TILE) * 10), round(heading) % 360]
            )
    return {**CREDIT, "updated": updated, "types": types, "squares": squares}


def read(path):
    with gzip.open(path) as f:
        return json.load(f)


def build(name, raw="raw/mapillary", us="us", out=None, today=None):
    box, folder = AREAS[name]
    index = read(f"{folder}/index.json.gz" if folder else f"{us}/{name}.json.gz")
    projection = Projection(*index["origin"])
    (x0, y0), (x1, y1) = projection.to_local(*box[:2]), projection.to_local(*box[2:])
    keys = {tuple(map(int, k.split("_"))) for k in (index["tiles"] if folder else index["squares"])}
    near = [
        k
        for k in keys
        if x0 - TILE < (k[0] + 1) * TILE
        and k[0] * TILE < x1 + TILE
        and y0 - TILE < (k[1] + 1) * TILE
        and k[1] * TILE < y1 + TILE
    ]
    squares = {}
    if folder:
        squares = {k: read(f"{folder}/{k[0]}_{k[1]}.json.gz") for k in near}
    else:
        with open(f"{us}/{name}.pack", "rb") as f:
            for k in near:
                at, size = index["squares"][f"{k[0]}_{k[1]}"][:2]
                f.seek(at)
                squares[k] = json.loads(gzip.decompress(f.read(size)))
    south, west, north, east = box
    found = [
        f
        for f in features(name, box, raw)
        if west <= f["geometry"]["coordinates"][0] <= east and south <= f["geometry"]["coordinates"][1] <= north
    ]
    things, lost = place(found, projection, Ground(squares), today)
    updated = max(((f.get("last_seen_at") or "")[:10] for f in found), default="")
    path = out or (f"{folder}/objects.json.gz" if folder else f"{us}/{name}.objects.json.gz")
    size = tiles.write_json(path, pack(things, updated, keys))
    print(f"{name}: {len(found)} found, {len(things)} kept, {size / 1e3:.1f} KB in {path}")
    print("  kept:", dict(collections.Counter(t[0] for t in things).most_common()))
    print("  left out:", dict(lost.most_common()))
    return path


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("names", nargs="*", default=list(AREAS))
    parser.add_argument("--raw", default="raw/mapillary")
    parser.add_argument("--us", default="us")
    parser.add_argument("--out")
    a = parser.parse_args()
    with records.job("objects", newest=lambda files: records.inside(files, lambda d: d["updated"]), real=not a.out):
        for name in a.names:
            build(name, a.raw, a.us, a.out)
