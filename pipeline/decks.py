"""Bridges whose deck the map gives a height: what parts.py adds to its files for them.

Streets lie on the ground, and under a bridge the ground is water. A few bridges are drawn in parts on OpenStreetMap, and where a piece of
the deck has a height, the whole deck can be lifted: from the ground at one end, over the pieces with a height, to the ground at the other.
The line is that of the street. Cables are on no map, so there are none."""

import collections
import json
import math
import os
import subprocess

import numpy as np
import osmium

from .geo import Projection, inside

ROADS = ("motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential")
SOURCE, BRIDGES = "raw/us/pbf/us.osm.pbf", "raw/us/pbf/bridges.osm.pbf"
THICK = 4  # metres: a piece of deck is thinner
LEAST = 10  # metres above the ground
NEAR = 80  # metres from a piece of deck to a pier of the same bridge
STEP, LONG = 10, 90  # metres of one piece, where it slopes and where it is level
CELL = 0.01  # degrees
LAP = 0.15  # metres that a piece reaches over the next, or water shows between them
LANES = 0.6  # share of the width on either side that is driven on


def pieces(elements, part_of):
    """Pieces of deck among the parts of the map: thin, high up, and beside the pier of a bridge. [(outline as lon and lat, part), ...]"""
    thin, piers = [], collections.defaultdict(list)
    for e in elements:
        lon, lat = e["line"][0]
        if "bridge:support" in e["tags"]:
            piers[int(lon // CELL), int(lat // CELL)].append((lon, lat))
            continue
        k = math.cos(math.radians(lat)) * 111320
        part = part_of(e["tags"], [((a - lon) * k, (b - lat) * 111320) for a, b in e["line"][:-1]])
        if part and part.low >= LEAST and part.top - part.low < THICK and part.area > 50:
            thin.append((e["line"], part, k))

    def held(line, k):
        lon, lat = line[0]
        i, j = int(lon // CELL), int(lat // CELL)
        close = (p for a in (-1, 0, 1) for b in (-1, 0, 1) for p in piers[i + a, j + b])
        return any(math.hypot((p[0] - lon) * k, (p[1] - lat) * 111320) < NEAR for p in close)

    return [(line, part) for line, part, k in thin if held(line, k)]


def streets(found):
    """The bridges of the US as [(nodes, [(lon, lat), ...])], only those close to a piece of deck. The file is made once, in a minute."""
    if not os.path.exists(BRIDGES):
        part = BRIDGES.replace(".osm", ".part.osm")
        subprocess.run(["osmium", "tags-filter", "--no-progress", "-O", "-o", part, SOURCE, "w/bridge"], check=True)
        os.replace(part, BRIDGES)
    cells = {
        (int(p[0] // CELL) + a, int(p[1] // CELL) + b)
        for line, _ in found
        for p in line
        for a in (-3, -2, -1, 0, 1, 2, 3)
        for b in (-3, -2, -1, 0, 1, 2, 3)
    }
    out = []
    for o in osmium.FileProcessor(BRIDGES).with_locations().with_filter(osmium.filter.KeyFilter("bridge")):
        if o.is_way() and o.tags.get("bridge") != "no" and o.tags.get("highway") in ROADS:
            nodes = [n for n in o.nodes if n.location.valid()]
            if len(nodes) > 1 and any(
                (int(n.location.lon // CELL), int(n.location.lat // CELL)) in cells for n in nodes
            ):
                out.append(([n.ref for n in nodes], [(n.location.lon, n.location.lat) for n in nodes]))
    return out


def joined(ways, first):
    """The way `first` with all that go on from its ends, one after another."""
    starts, ends = {}, {}
    for w in ways:
        starts.setdefault(w[0][0], w)
        ends.setdefault(w[0][-1], w)
    nodes, points = list(first[0]), list(first[1])
    seen = {id(first)}
    while (w := starts.get(nodes[-1])) and id(w) not in seen:
        seen.add(id(w))
        nodes, points = nodes + w[0][1:], points + w[1][1:]
    while (w := ends.get(nodes[0])) and id(w) not in seen:
        seen.add(id(w))
        nodes, points = w[0][:-1] + nodes, w[1][:-1] + points
    return points


class Line:
    """A street as a line in metres: how far along it a point is, and how far to its left."""

    def __init__(self, points):
        self.p = np.array(points, float)
        d = np.diff(self.p, axis=0)
        self.long = np.hypot(*d.T)
        self.u = d / np.maximum(self.long, 1e-9)[:, None]
        self.s = np.concatenate([[0], np.cumsum(self.long)])

    def of(self, x, y):
        v = np.array([x, y]) - self.p[:-1]
        t = np.clip((v * self.u).sum(1), 0, self.long)
        away = np.hypot(*(v - self.u * t[:, None]).T)
        n = away.argmin()
        left = self.u[n, 0] * v[n, 1] - self.u[n, 1] * v[n, 0]
        return self.s[n] + t[n], left

    def at(self, s, left=0):
        """The point s metres along and so far to the left, and the way the line runs there, as a mean of what is around it."""
        x, y = (np.interp(s, self.s, self.p[:, k]) for k in (0, 1))
        a, b = (
            np.array([np.interp(np.clip(s + d, 0, self.s[-1]), self.s, self.p[:, k]) for k in (0, 1)]) for d in (-8, 8)
        )
        u = (b - a) / max(1e-9, math.dist(a, b))
        return float(x - u[1] * left), float(y + u[0] * left)


def level(knots, same=30):
    """Pieces beside each other, such as the sidewalk and the street at one tower, as one height."""
    out = []
    for s, h in sorted(knots):
        if out and s - out[-1][0][0] < same:
            out[-1].append((s, h))
        else:
            out.append([(s, h)])
    return [tuple(sum(v) / len(v) for v in zip(*near)) for near in out]


def deck(line, held, ground):
    """[(corners counterclockwise, low, height at its start, height at its end), ...] in metres above the sea. held: [(corners, part)]
    of its pieces with a height, which count from the water. ground(x, y): the height of the land, which is where both ends lie."""
    knots, left, right, thick = [], 0, 0, 1
    for corners, part in held:
        spots = [line.of(*p) for p in corners]
        if max(abs(s[1]) for s in spots) < 60:
            left, right = max([left] + [s[1] for s in spots]), min([right] + [s[1] for s in spots])
            thick = max(thick, part.top - part.low)
            knots.append((sum(s[0] for s in spots) / len(spots), part.top))
    # As low as the land on its lower side, so that there is no step: on the other side the land lies over it for a few metres.
    middle, half = (left + right) / 2, (left - right) / 2 * LANES
    edge = lambda s: min(ground(*line.at(s, v)) for v in (middle - half, middle, middle + half))
    knots += [(0, edge(0)), (line.s[-1], edge(line.s[-1]))]
    along, high = zip(*level(knots))
    out, s = [], 0.0
    while s < line.s[-1] - 0.5:
        slope = abs(np.interp(s + STEP, along, high) - np.interp(s, along, high))
        bend = (
            math.dist(line.at(s + LONG / 2), np.mean([line.at(s), line.at(s + LONG)], axis=0))
            if s + LONG < line.s[-1]
            else 9
        )
        flat = slope < 0.01 and bend < 0.15 and abs(np.interp(s + LONG, along, high) - np.interp(s, along, high)) < 0.01
        e = min(line.s[-1], s + (LONG if flat else STEP))
        a, b = (float(np.interp(q, along, high)) for q in (s, e))
        on = min(line.s[-1], e + LAP)
        ring = [line.at(s, right), line.at(on, right), line.at(on, left), line.at(s, left)]
        out.append((ring, min(a, b) - thick, a, b))
        s = e
    return out


def find(elements, part_of, county_at, terrain):
    """{county code: [[[lon, lat] of four corners], low, start, end, tags], ...]} of every deck that has a height. county_at((lon, lat)): (its code, its middle).
    terrain(projection): something with a height(x, y)."""
    found, out = pieces(elements, part_of), collections.defaultdict(list)
    ways, used = streets(found) if found else [], []
    for way in ways:
        if any(way[1][0] in u for u in used):
            continue
        k = math.cos(math.radians(way[1][0][1]))
        flat = lambda ring: [(a * k, b) for a, b in ring]
        if not any(inside(p, flat(line[:-1])) for line, _ in found for p in between(flat(way[1]))):
            continue
        points = joined(ways, way)
        _, middle = county_at(points[len(points) // 2])
        projection = Projection(*middle)
        local = lambda ring: [projection.to_local(b, a) for a, b in ring]
        line = Line(local(points))
        held = [(local(ring[:-1]), part) for ring, part in found]
        held = [(c, part) for c, part in held if abs(line.of(*c[0])[1]) < 30 and 0 < line.of(*c[0])[0] < line.s[-1]]
        if not held or any(near(points, u) for u in used):
            continue
        used.append(points)
        tags = max(held, key=lambda h: h[1].area)[1].tags  # of the street, which gives the deck its colours
        for corners, low, a, b in deck(line, held, terrain(projection).height):
            ring = [projection.to_latlon(*p)[::-1] for p in corners]
            out[county_at(ring[0])[0]].append([ring, low, a, b, tags])
    return dict(out)


def between(points):
    """Points along a line, close enough to meet a piece of deck."""
    for (a, b), (c, d) in zip(points, points[1:]):
        n = max(1, int(math.hypot(c - a, d - b) / 5e-5))
        yield from ((a + (c - a) * i / n, b + (d - b) * i / n) for i in range(n))


def near(a, b):
    """Is this the other direction of the same bridge? It runs along that one."""
    x, y = a[len(a) // 2]
    return min(math.hypot((x - p[0]) * 0.8, y - p[1]) for p in between(b)) < 4e-4


def save(path, decks):
    with open(path, "w") as f:
        json.dump(decks, f)
