"""Measured building heights from a county footprint layer, matched to our OpenStreetMap outlines."""

import collections

from .buildings import FIXED, HIGHEST, HOUSE, OFFICE, PLACE, TOWNHOUSES
from .geo import signed_area

FEET = 0.3048
CELL = 64  # metres, for the lookup grid


def inside(point, ring):
    x, y = point
    hit = False
    for (ax, ay), (bx, by) in zip(ring, ring[1:] + ring[:1]):
        if (ay > y) != (by > y) and x < (bx - ax) * (y - ay) / (by - ay) + ax:
            hit = not hit
    return hit


class Heights:
    def __init__(self, features, projection):
        """features: ArcGIS features with BLDGHEIGHT, EAVEHEIGHT (feet) and ROOFFORM, outlines in lat/lon."""
        self.cells = collections.defaultdict(list)
        for f in features:
            a = f["attributes"]
            rings = (f.get("geometry") or {}).get("rings")
            if not rings or not a.get("BLDGHEIGHT"):
                continue
            ring = [projection.to_local(lat, lon) for lon, lat in rings[0][:-1]]
            pitched = a.get("ROOFFORM") in ("Hip", "Gable") and a.get("EAVEHEIGHT")
            wall = (a["EAVEHEIGHT"] if pitched else a["BLDGHEIGHT"]) * FEET
            centre = sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring)
            xs, ys = [p[0] for p in ring], [p[1] for p in ring]
            item = ring, abs(signed_area(ring)), centre, wall
            for cx in range(int(min(xs) // CELL), int(max(xs) // CELL) + 1):
                for cy in range(int(min(ys) // CELL), int(max(ys) // CELL) + 1):
                    self.cells[cx, cy].append(item)

    def wall_height(self, ring, centre):
        """Top of the walls above the lowest ground, in metres, or None. The largest overlapping building wins."""
        xs, ys = [p[0] for p in ring], [p[1] for p in ring]
        near = {
            id(item): item
            for cx in range(int(min(xs) // CELL), int(max(xs) // CELL) + 1)
            for cy in range(int(min(ys) // CELL), int(max(ys) // CELL) + 1)
            for item in self.cells[cx, cy]
        }
        found = [i for i in near.values() if inside(centre, i[0]) or inside(i[2], ring)]
        wall = max(found, key=lambda i: i[1])[3] if found else None
        return wall if wall and wall > 2.2 else None


def apply(buildings, heights, ground):
    """Replace guessed heights. The viewer adds half the slope under a building, so take that off here."""
    done = 0
    for b in buildings:
        if b.kind == PLACE and b.place in FIXED:
            continue  # open on all sides: keep the height a car fits under
        wall = heights.wall_height(b.ring, b.centre)
        if wall is None:
            continue
        levels = [ground(*p) for p in b.ring]
        wall -= (max(levels) - min(levels)) / 2
        if b.kind in (HOUSE, TOWNHOUSES, PLACE) and wall < 0.6 * b.height:
            continue  # a porch, a garage or a bad match: this low is less likely than our estimate
        if b.kind == PLACE and wall > HIGHEST.get(b.place, 999):
            continue
        if b.kind == HOUSE and wall > 13:
            b.kind = OFFICE  # nobody's house is this tall
        b.height = max(2.4, wall)
        done += 1
    return done
