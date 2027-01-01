"""Plain blocks of 250 to 1300 m2: townhouses, flats, a flat office or a small brick office? The map often says only building=yes.

settle() decides for equal neighbours together, so a row of the same blocks is never of two kinds. A measured height decides where there is
one. Otherwise the clues around a block do: land use, parking lots, shops and offices near it, large roads, houses. The weights were
checked against what DeKalb County, Georgia, publishes about its buildings: with 3 points or more 80 to 94 of 100 are businesses, below 2
about 10 to 20 (many of those are blocks of flats, which count as a business there)."""

import collections
import math

from .buildings import HOUSE, OFFICE, PLACE, ROW_TAGS, TOWNHOUSES, garage_side, join_rows
from .geo import distance_to_segment, smallest_rect

BRICK = "brick_office"  # one storey, brick, a hipped roof and porches: small offices and other low rows
HOMES = ("apartments", "terrace", "residential")
TRADE = ("commercial", "retail", "industrial")
NEAR, CELL = 120, 64
LOW, TALL = 5.2, 7.4  # metres, top of the walls: below one storey, above three
Block = collections.namedtuple("Block", "b u length depth centre")


def block(b):
    """The rectangle of a building this file decides about, else None."""
    if b.business or b.name or b.levels or b.measured or b.tag not in ROW_TAGS or not 250 < b.area < 1300:
        return None
    if b.kind not in (HOUSE, OFFICE, TOWNHOUSES) and b.place != "flats":
        return None
    u, length, depth, centre = smallest_rect(b.ring)
    fits = 9 < depth < 22 and length > max(24, 1.25 * depth) and b.area > 0.8 * length * depth
    return Block(b, u, length, depth, centre) if fits else None


def equal(p, q):
    return abs(p.length - q.length) < 2 and abs(p.depth - q.depth) < 1.5


def groups(blocks):
    """Blocks of one size that stand together, each list one group."""
    grid, seen, out = collections.defaultdict(list), set(), []
    for k in blocks:
        grid[int(k.centre[0] // NEAR), int(k.centre[1] // NEAR)].append(k)
    for first in blocks:
        if id(first.b) in seen:
            continue
        seen.add(id(first.b))
        group = [first]
        for k in group:  # grows while it is read
            i, j = int(k.centre[0] // NEAR), int(k.centre[1] // NEAR)
            for q in (q for di in (-1, 0, 1) for dj in (-1, 0, 1) for q in grid.get((i + di, j + dj), ())):
                if id(q.b) not in seen and equal(first, q) and math.dist(k.centre, q.centre) < NEAR:
                    seen.add(id(q.b))
                    group.append(q)
        out.append(group)
    return out


def nearest(roads, at, wanted):
    return min(
        (distance_to_segment(at, p, q) for r in roads if wanted(r) for p, q in zip(r.points, r.points[1:])), default=999
    )


def trade(k, roads, around):
    """Points for a business, and how far the next parking aisle is."""
    aisle, zone = nearest(roads, k.centre, lambda r: r.aisle), k.b.zone
    points = 3 if zone in TRADE else -3 if zone == "residential" else 0
    points += 3 if aisle < 25 else 2 if aisle < 45 else 0
    points += min(2, sum(o.business for o in around))
    points += nearest(roads, k.centre, lambda r: r.width >= 13) < 100
    return points - 4 * (k.b.tag in HOMES), aisle


def decide(k, points, aisle, houses, many, height=0, pitched=None):
    """(kind, place, height) for a block. height and pitched are measured, 0 and None where nobody did."""
    long = k.b.area > 400 and k.depth < 19 and k.length > max(32, 2.1 * k.depth)
    suburban = k.b.zone not in ("industrial", "retail") and k.b.area < 1200
    if height:
        if height < LOW and points < 2 and not long and k.b.kind == HOUSE:
            return HOUSE, "", height
        if height < LOW:  # the laser often sees a flat middle behind a sloped edge, so a flat roof says little here
            return (
                (PLACE, BRICK, height) if suburban and (points < 3 or houses >= 3 or many > 1) else (OFFICE, "", height)
            )
        if points >= 3 and not (
            height >= TALL and pitched and aisle >= 25
        ):  # high, sloped and no car park: homes, whatever the zone says
            return OFFICE, "", height
        if height >= TALL and pitched and aisle >= 25 and k.depth < 19:
            return TOWNHOUSES, "", height
        if k.b.kind == HOUSE and not long and height < TALL:
            return HOUSE, "", height
        return (PLACE, "flats", height) if aisle < 40 and not k.b.kind == TOWNHOUSES else (TOWNHOUSES, "", height)
    if points >= 2:
        return (PLACE, BRICK, 4) if suburban and houses >= 8 else (OFFICE, "", 5 if k.b.area < 700 else 7)
    if not long:
        return k.b.kind if k.b.kind != TOWNHOUSES else HOUSE, k.b.place, k.b.height
    if k.b.tag == "terrace":
        return TOWNHOUSES, "", 9
    if aisle < 40:  # homes around a car park: flats. Townhouses have their cars at the door
        return PLACE, "flats", 9
    return (TOWNHOUSES, "", 9) if many > 1 or k.b.zone == "residential" or k.b.tag in HOMES else (PLACE, "flats", 6)


def same_complex(blocks, measured):
    """A low plain office near brick ones, about as deep and as high, belongs to them. Returns how many."""
    brick = [k for k in blocks if k.b.place == BRICK]
    more = [
        k
        for k in blocks
        if k.b.kind == OFFICE
        and k.b.zone not in ("industrial", "retail")
        and k.b.area < 1200
        and any(
            math.dist(k.centre, q.centre) < 140
            and abs(k.depth - q.depth) < 5
            and 0 < measured(k.b)[0] < LOW
            and measured(q.b)[0] > 0
            for q in brick
        )
    ]
    for k in more:
        k.b.kind, k.b.place, k.b.height = PLACE, BRICK, measured(k.b)[0]
    return len(more)


def settle(buildings, roads_near, measured=lambda b: (0, None)):
    """Give every plain block its kind. roads_near(b): the roads around it. measured(b): (height of the walls, whether the roof slopes) or
    (0, None). Call it once every building has its first kind. Returns how many changed, by what they are now."""
    blocks = [k for k in map(block, buildings) if k]
    grid = collections.defaultdict(list)
    for b in buildings if blocks else ():
        grid[int(b.centre[0] // CELL), int(b.centre[1] // CELL)].append(b)
    changed = collections.Counter()

    def become(k, kind, place, height, roads):
        b = k.b
        if (b.kind, b.place) != (kind, place):
            changed[place or kind] += 1
        b.kind, b.place, b.height, b.row = kind, place, height, None
        if kind == TOWNHOUSES:
            b.row, b.signs = (k.u, k.length, k.depth, k.centre, garage_side(k.u, k.depth, k.centre, roads)), []

    for group in groups(blocks):
        facts = []
        for k in group:
            i, j = int(k.centre[0] // CELL), int(k.centre[1] // CELL)
            around = [
                b
                for di in range(-2, 3)
                for dj in range(-2, 3)
                for b in grid.get((i + di, j + dj), ())
                if math.dist(b.centre, k.centre) < NEAR
            ]
            roads = roads_near(k.b)
            facts.append(
                (
                    *trade(k, roads, around),
                    sum(b.kind == HOUSE and 90 < b.area < 330 for b in around),
                    *measured(k.b),
                    roads,
                )
            )
        known = sorted(f[3] for f in facts if f[3])
        slopes = [f[4] for f in facts if f[4] is not None]
        # Three or more alike are more often homes than the clues around them say.
        points, aisle, houses = (
            sum(f[0] for f in facts) / len(facts) - 2 * (len(group) > 2),
            min(f[1] for f in facts),
            max(f[2] for f in facts),
        )
        common = known[len(known) // 2] if known else 0
        slope = sum(slopes) * 2 >= len(slopes) if slopes else None
        towns = any(k.b.kind == TOWNHOUSES for k in group)
        for k, (_, _, _, own, pitched, roads) in zip(group, facts):
            if towns and k.b.kind in (OFFICE, HOUSE, PLACE):
                k.b.kind = TOWNHOUSES  # as its neighbours were, so that the same question is asked about all
            # A block that is clearly lower or higher than the rest of its row is the exception. An unmeasured one follows the row.
            become(
                k,
                *decide(
                    k,
                    points,
                    aisle,
                    houses,
                    len(group),
                    own or common,
                    pitched if own and pitched is not None else slope,
                ),
                roads,
            )
    changed["same complex"] = same_complex(blocks, measured)
    join_rows([b for b in buildings if measured(b)[0] == 0 or measured(b)[0] >= LOW], roads_near)
    return changed
