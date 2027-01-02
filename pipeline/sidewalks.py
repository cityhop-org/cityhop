"""Which side of a street has a sidewalk, as far as OpenStreetMap says: python -m pipeline.sidewalks <county> [...]

Run like that it only counts: for how much of the streets the map says so. The builder (tiles.py) uses the rest. A street says it in its
own tags, or the sidewalk is drawn as a path of its own beside it, or nobody has written anything down. The last is the usual case, so
it is kept apart from "there is none". Format: `sw` in docs/tile-format.md."""

import json
import math
import sys
from collections import Counter, defaultdict

UNKNOWN, NONE, YES, APART = range(4)  # of one side. APART: there is one, and the map has it as a path of its own
SOMEWHERE = "g"  # there is one, but not on which side
SAYS = {"yes": YES, "separate": APART, "no": NONE, "none": NONE}
SIDES = {"both": (YES, YES), "left": (YES, NONE), "right": (NONE, YES), "no": (NONE, NONE), "none": (NONE, NONE)}
ROADWAYS = ("motorway", "motorway_link")  # nobody looks for a sidewalk there
CELL = 32  # metres
STEP = 10  # metres between the spots where we look beside a street
ALONG = 0.8  # a path that runs beside this much of a street is its sidewalk
VERGE = 7  # metres: the most between the edge of a street and the middle of its sidewalk


def told(tags):
    """What the tags of a street say: (left, right, whether there is one on a side they don't name). Left is as the line runs."""
    general = tags.get("sidewalk")
    sides = list(SIDES.get(general, (UNKNOWN, UNKNOWN)))
    for n, name in enumerate(("left", "right")):
        said = tags.get(f"sidewalk:{name}") or tags.get("sidewalk:both")
        if said:
            sides[n] = SAYS.get(said, UNKNOWN)
    there = SAYS.get(general) if general in ("yes", "separate") else None
    if there and NONE in sides and UNKNOWN in sides:  # it is not on the one side, so it is on the other
        sides[sides.index(UNKNOWN)] = there
    return (*sides, bool(there) and sides == [UNKNOWN, UNKNOWN])


def is_sidewalk(tags):
    """A path that the map calls a sidewalk, or the crossing that joins two of them."""
    return tags.get("highway") in ("footway", "path", "cycleway") and (
        tags.get("footway") in ("sidewalk", "crossing") or "sidewalk" in (tags.get("path"), tags.get("cycleway"))
    )


class Beside:
    """Finds the sidewalks that are paths of their own beside a street."""

    def __init__(self):
        self.cells = defaultdict(list)
        self.close = {}  # the pieces in a cell and the eight around it, kept because a street asks for the same ones again

    def add(self, points):
        for a, b in zip(points, points[1:]):
            length = math.dist(a, b)
            if length < 0.5:
                continue
            piece = (*a, (b[0] - a[0]) / length, (b[1] - a[1]) / length, length)
            n = math.ceil(length / CELL)
            cells = {
                (int((a[0] + (b[0] - a[0]) * k / n) // CELL), int((a[1] + (b[1] - a[1]) * k / n) // CELL))
                for k in range(n + 1)
            }
            for cell in cells:
                self.cells[cell].append(piece)

    def at(self, x, y, ux, uy, far):
        """Whether one runs along (left, right) of this spot of a street that goes towards ux, uy."""
        left = right = False
        for px, py, vx, vy, length in self.around(int(x // CELL), int(y // CELL)):
            if abs(vx * ux + vy * uy) < 0.9:
                continue
            along = (x - px) * vx + (y - py) * vy
            if not -1 <= along <= length + 1:
                continue
            off = (py + vy * along - y) * ux - (px + vx * along - x) * uy
            if 2 < abs(off) < far:
                left, right = left or off > 0, right or off < 0
        return left, right

    def around(self, i, j):
        if (i, j) not in self.close:
            cells = ((i + di, j + dj) for di in (-1, 0, 1) for dj in (-1, 0, 1))
            self.close[i, j] = list({piece for cell in cells for piece in self.cells.get(cell, ())})
        return self.close[i, j]

    def along(self, points, width):
        """Whether one runs along nearly all of the (left, right) of a street."""
        looks, hits = 0, [0, 0]
        for a, b in zip(points, points[1:]):
            length = math.dist(a, b)
            n = max(1, round(length / STEP)) if length > 0.5 else 0
            for k in range(n):
                f = (k + 0.5) / n
                spot = a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f
                found = self.at(*spot, (b[0] - a[0]) / length, (b[1] - a[1]) / length, width / 2 + VERGE)
                looks += 1
                hits = [hits[0] + found[0], hits[1] + found[1]]
        return tuple(looks > 0 and hit >= ALONG * looks for hit in hits)


def settle(walk, points, width, beside):
    """What the tags say, and the paths beside the street where they say nothing. A side that has a path of its own is not drawn twice."""
    left, right, somewhere = walk
    if beside.cells and (UNKNOWN in (left, right) or YES in (left, right)):
        found = beside.along(points, width)
        left, right = (APART if there and side in (UNKNOWN, YES) else side for side, there in zip((left, right), found))
    return left, right, somewhere and left == right == UNKNOWN


def code(walk):
    """One character for a street. "0" is not known."""
    left, right, somewhere = walk
    return SOMEWHERE if somewhere else f"{left + 4 * right:x}"


def answer(walk):
    """The same as sidewalkOf() in web/src/sidewalks.ts says on the home card."""
    left, right, somewhere = walk
    if somewhere or max(left, right) >= YES:
        return "yes"
    return "no" if left == right == NONE else "not known"


def count(elements, projection):
    """How many metres of street are of each kind: by their tags alone, and by what the game can say with the paths beside them."""
    from .tiles import PATHS, ROAD_WIDTH

    beside, streets, by_tags, by_all, paths = Beside(), [], Counter(), Counter(), 0
    for e in elements:
        tags = e["tags"]
        kind = tags.get("highway")
        if e["type"] != "way" or kind not in ROAD_WIDTH or tags.get("tunnel") == "yes" or tags.get("area") == "yes":
            continue
        points = [projection.to_local(p["lat"], p["lon"]) for p in e["geometry"]]
        length = sum(math.dist(a, b) for a, b in zip(points, points[1:]))
        if is_sidewalk(tags):
            beside.add(points)
            paths += length if "crossing" != tags.get("footway") else 0
        elif kind not in PATHS and kind not in ROADWAYS and ROAD_WIDTH[kind] >= 7:
            streets.append((told(tags), points, ROAD_WIDTH[kind], length))
    for walk, points, width, length in streets:
        left, right, somewhere = walk
        if APART in (left, right):
            name = "separate"
        elif somewhere:
            name = "side not said"
        elif YES in (left, right):
            name = "both" if left == right else "left" if left == YES else "right"
        elif left == right == NONE:
            name = "none"
        else:
            name = "nothing"
        by_tags[name] += length
        by_all[answer(settle(walk, points, width, beside))] += length
    return by_tags, by_all, paths


def main(codes):
    from .borders import middle
    from .county import RAW, read
    from .geo import Projection

    with open(f"{RAW}/counties.json") as f:
        counties = json.load(f)
    for c in codes:
        by_tags, by_all, paths = count(read(f"{RAW}/counties/{c}.osm.pbf"), Projection(*middle(counties[c])))
        total = sum(by_tags.values()) or 1
        share = lambda by: ", ".join(f"{k} {100 * v / total:.1f}%" for k, v in by.most_common())
        print(
            f"{c} {counties[c]['name']}: {total / 1000:.0f} km of streets, {paths / 1000:.0f} km of sidewalks as paths"
        )
        print(f"  tags: {share(by_tags)}\n  the card: {share(by_all)}", flush=True)


if __name__ == "__main__":
    main(sys.argv[1:])
