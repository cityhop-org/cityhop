"""Places people recognise by shape: petrol stations, churches, parking decks and so on. Only what tags support.

mark() reads the tags, before heights are known. finish() adds the types that depend on height: blocks of flats, towers."""

import math
from collections import defaultdict

from .buildings import HOUSE, OFFICE, PLACE, STOREFRONTS, Building
from .geo import TILE, distance_to_segment, inside, signed_area, smallest_rect, tile_of

NEAR_FUEL = 40  # metres from a pump roof or fuel point to its store
TENANTS = STOREFRONTS + ("place_of_worship", "fire_station", "school")
ANCHORS = ("supermarket", "department_store")


class Nearby:
    """Shapes by the 256 m cells they touch, so a question about one spot looks at a few of them and not at all."""

    def __init__(self, items, points):
        """points(item) gives the shape's corners."""
        self.cells = defaultdict(list)
        for n, item in enumerate(items):
            xs, ys = zip(*points(item))
            for i in range(int(min(xs) // 256), int(max(xs) // 256) + 1):
                for j in range(int(min(ys) // 256), int(max(ys) // 256) + 1):
                    self.cells[i, j].append((n, item))

    def at(self, spot, reach=0):
        """Those whose cells come within reach metres, in their first order."""
        x, y = spot
        found = {
            n: item
            for i in range(int((x - reach) // 256), int((x + reach) // 256) + 1)
            for j in range(int((y - reach) // 256), int((y + reach) // 256) + 1)
            for n, item in self.cells.get((i, j), ())
        }
        return [found[n] for n in sorted(found)]


def mark(tiles, elements, projection):
    """Set place, and name, on every building whose tags, or the point inside it, name a known type."""
    tags = {e["id"]: e["tags"] for e in elements if e["type"] == "way" and "building" in e.get("tags", {})}
    points = [
        (projection.to_local(e["lat"], e["lon"]), e["tags"])
        for e in elements
        if e["type"] == "node" and ("amenity" in e.get("tags", {}) or "shop" in e.get("tags", {}))
    ]
    tenants = defaultdict(list)
    for at, t in points:
        around = [b for b in near(tiles, at) if inside(at, b.ring)]
        if around:
            tenants[min(around, key=lambda b: b.area).id].append(t)
    zones = [
        (e["tags"]["landuse"], [projection.to_local(p["lat"], p["lon"]) for p in e["geometry"]])
        for e in elements
        if e["type"] == "way" and e.get("tags", {}).get("landuse") and "geometry" in e
    ]
    lanes = [
        (e["tags"], [projection.to_local(p["lat"], p["lon"]) for p in e["geometry"]])
        for e in elements
        if e["type"] == "way" and e.get("tags", {}).get("highway") == "service" and "geometry" in e
    ]

    zones, lanes = Nearby(zones, lambda z: z[1]), Nearby(lanes, lambda l: l[1])
    everything = [b for t in list(tiles.values()) for b in t.buildings]
    for b in everything:
        if b.tag in ("yes", "residential"):
            b.zone = next((kind for kind, ring in zones.at(b.centre) if inside(b.centre, ring)), "")
        b.place, name, b.drive = place_type(tags[b.id], tenants[b.id], b.area)
        b.name = b.name or name
    roads = Nearby([r for t in tiles.values() for r in t.roads if r.width >= 7], lambda r: r.points)
    fuel_stations(tiles, everything, tags, tenants, points, lanes, roads)


def near(tiles, at):
    i, j = tile_of(*at)
    return [
        b
        for di in (-1, 0, 1)
        for dj in (-1, 0, 1)
        if (i + di, j + dj) in tiles
        for b in tiles[i + di, j + dj].buildings
    ]


def place_type(own, inside_it, area):
    """(type or "", name, has a drive-through) from the building's own tags, else those of its only tenant."""
    tenants = [t for t in inside_it if t.get("shop", "vacant") != "vacant" or t.get("amenity") in TENANTS]
    tag, t = own["building"], own
    if not (own.get("amenity") or own.get("shop") or own.get("tourism")) and len(tenants) == 1:
        t = tenants[0]
    amenity, drive = t.get("amenity"), t.get("drive_through") == "yes"
    name = t.get("name") or next((o["name"] for o in tenants if o.get("name") and o.get("amenity") == amenity), "")
    if tag == "roof":
        return ("canopy" if amenity == "fuel" else "roof"), name, False
    if amenity == "fuel":  # a point in a large building says nothing about that building
        return ("store" if t is own or area < 700 else ""), name, False
    if tag == "parking" or own.get("amenity") == "parking":
        return "parking", own.get("name", ""), False
    if tag in ("church", "chapel", "cathedral") or amenity == "place_of_worship":
        # building=church is by definition a Christian building, unless the religion tag says something else
        christian = t.get("religion", "christian" if tag != "yes" else "") == "christian"
        return ("church" if christian else "worship"), name, False
    if amenity == "fire_station" or tag == "fire_station":
        return "fire_station", name, False
    if amenity == "school" or tag == "school":
        return "school", name, False
    if tag == "hotel" or own.get("tourism") in ("hotel", "motel"):
        return "hotel", name, False
    if amenity == "bank" and area < 1200:
        return "bank", name, drive
    if amenity == "fast_food" and area < 1000:
        return "fast_food", name, drive
    anchors = [a for a in [own] + tenants if a.get("shop") in ANCHORS]
    if anchors and area > 1200 and own.get("shop") != "mall":
        return "market", anchors[0].get("name", ""), False
    if tag == "apartments" and not tenants:
        return "flats", name, False
    return "", "", False


def fuel_stations(tiles, buildings, tags, tenants, points, lanes, roads):
    """Each station gets a pump roof, when the map shows where it is, and its store."""
    for b in [b for b in buildings if b.place == "store"]:
        if any(length_inside(line, b.ring) > 5 for _, line in lanes.at(b.centre, 60) if touches(line, b.centre, 60)):
            b.place = "canopy"  # cars drive through it, so it is not the store
    loose = [
        (at, t)
        for at, t in points
        if t.get("amenity") == "fuel"
        and not any(b.place in ("canopy", "store") and inside(at, b.ring) for b in near(tiles, at))
    ]
    for at, t in loose:  # a fuel point beside its pump roof
        roofs = [b for b in near(tiles, at) if b.place == "roof" and gap(at, b.ring) < NEAR_FUEL]
        if roofs:
            roof = min(roofs, key=lambda b: gap(at, b.ring))
            roof.place, roof.name = "canopy", roof.name or t.get("name", "")
        else:
            add_roof(tiles, open_ground(tiles, at, roads), t.get("name", ""))
    stores = [b for b in buildings if b.place == "store"]
    for b in stores:  # a store without a mapped roof: pump lanes tagged "covered" show where it is
        if not any(c.place == "canopy" and gap(b.centre, c.ring) < NEAR_FUEL for c in near(tiles, b.centre)):
            ring = roof_over(
                [
                    line
                    for t, line in lanes.at(b.centre, 60)
                    if t.get("covered") == "yes" and touches(line, b.centre, 60)
                ]
            )
            add_roof(tiles, ring or open_ground(tiles, b.centre, roads), b.name)
    buildings = [b for t in tiles.values() for b in t.buildings]
    for canopy in [b for b in buildings if b.place == "canopy"]:
        close = [b for b in near(tiles, canopy.centre) if gap(canopy.centre, b.ring) < NEAR_FUEL and b is not canopy]
        if any(b.place == "store" for b in close):
            continue
        shops = [b for b in close if tags.get(b.id, {}).get("shop") == "convenience"]
        plain = [
            b
            for b in close
            if not b.place
            and b.tag in ("yes", "retail", "commercial")
            and 40 < b.area < 600
            and not b.business
            and not tenants[b.id]
        ]
        if shops or plain:
            store = min(shops or plain, key=lambda b: gap(canopy.centre, b.ring))
            store.place, store.name = "store", store.name or canopy.name


def add_roof(tiles, ring, name):
    """A pump roof the map does not have. Its id is 0."""
    if ring:
        centre = sum(p[0] for p in ring) / 4, sum(p[1] for p in ring) / 4
        tiles[tile_of(*centre)].buildings.append(
            Building(0, ring, signed_area(ring), centre, "roof", True, OFFICE, 0, 5, name, place="canopy")
        )


def open_ground(tiles, at, roads, size=(18, 9)):
    """The nearest spot to at, within 40 m, where a modest pump roof stands clear of buildings and streets, or None."""
    around = [b for b in near(tiles, at) if gap(at, b.ring) < 70]
    streets = [(r.width / 2 + 3, r.points) for r in roads.at(at, 70) if touches(r.points, at, 70)]
    sides = [(b[0] - a[0], b[1] - a[1]) for o in around[:1] for a, b in zip(o.ring, o.ring[1:])] or [(1, 0)]
    ux, uy = max(sides, key=lambda s: math.hypot(*s))
    n = math.hypot(ux, uy) or 1
    ux, uy = ux / n, uy / n
    for r in range(0, NEAR_FUEL + 1, 4):
        for turn in range(16 if r else 1):
            cx, cy = at[0] + r * math.cos(turn * math.pi / 8), at[1] + r * math.sin(turn * math.pi / 8)
            for vx, vy in ((ux, uy), (-uy, ux)):
                spot = lambda s, t: (cx + s * vx - t * vy, cy + s * vy + t * vx)
                grid = [spot(s * size[0] / 4, t * size[1] / 2) for s in range(-2, 3) for t in (-1, 0, 1)]
                if not any(gap(p, b.ring) < 3 for p in grid for b in around) and not any(
                    touches(line, p, clear) for p in grid for clear, line in streets
                ):
                    x, y = size[0] / 2, size[1] / 2
                    return [spot(-x, -y), spot(x, -y), spot(x, y), spot(-x, y)]
    return None


def roof_over(lanes):
    """Rectangle over parallel covered lanes, counter-clockwise, or None when there are fewer than two."""
    if len(lanes) < 2:
        return None
    a, b = max(((l[0], l[-1]) for l in lanes), key=lambda s: math.dist(*s))
    n = math.dist(a, b) or 1
    ux, uy = (b[0] - a[0]) / n, (b[1] - a[1]) / n
    s = [x * ux + y * uy for l in lanes for x, y in l]
    t = [y * ux - x * uy for l in lanes for x, y in l]
    s0, s1, t0, t1 = min(s), max(s), min(t) - 4, max(t) + 4
    return [(p * ux - q * uy, p * uy + q * ux) for p, q in ((s0, t0), (s1, t0), (s1, t1), (s0, t1))]


def gap(p, ring):
    return 0 if inside(p, ring) else min(distance_to_segment(p, a, b) for a, b in zip(ring, ring[1:] + ring[:1]))


def touches(line, p, distance):
    return any(distance_to_segment(p, a, b) < distance for a, b in zip(line, line[1:]))


def length_inside(line, ring):
    """Metres of the line inside the ring, to about half a metre."""
    total = 0
    for a, b in zip(line, line[1:]):
        n = math.ceil(math.dist(a, b) * 2) or 1
        total += (
            math.dist(a, b)
            / n
            * sum(
                inside((a[0] + (b[0] - a[0]) * (k + 0.5) / n, a[1] + (b[1] - a[1]) * (k + 0.5) / n), ring)
                for k in range(n)
            )
        )
    return total


def finish(tiles):
    """Types that need the final height. Run after measured heights are in."""
    blocks = defaultdict(list)
    for t in tiles.values():
        for b in t.buildings:
            if b.kind == OFFICE and b.tag in ("office", "commercial") and b.height >= 20:
                b.kind, b.place = PLACE, "tower"
            elif could_be_flats(b):
                _, length, depth, centre = smallest_rect(b.ring)
                blocks[int(centre[0] // TILE), int(centre[1] // TILE)].append((b, length, depth, centre))
    for (i, j), some in blocks.items():
        around = [o for di in (-1, 0, 1) for dj in (-1, 0, 1) for o in blocks.get((i + di, j + dj), ())]
        for b, length, depth, centre in some:
            twin = any(
                o[0] is not b and abs(o[1] - length) < 1.5 and abs(o[2] - depth) < 1.5 and math.dist(o[3], centre) < 200
                for o in around
            )
            if twin or (b.kind == HOUSE and b.height >= 8.5):
                b.kind, b.place = PLACE, "flats"


def could_be_flats(b):
    """A large plain rectangle where people live. Big houses have wings and bays; blocks of flats rarely do."""
    if b.business or b.name or b.kind not in (HOUSE, OFFICE) or b.tag not in ("yes", "residential"):
        return False
    if b.zone in ("commercial", "retail", "industrial") or (b.kind == OFFICE and b.zone != "residential"):
        return False
    if not 380 <= b.area <= 2500 or b.height < 4:
        return False
    _, length, depth, _ = smallest_rect(b.ring)
    return length >= 28 and 11 <= depth <= 22 and b.area > 0.93 * length * depth
