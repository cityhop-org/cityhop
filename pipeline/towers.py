"""Real heights, years and stepped shapes for New York, where the city's own building list and the map share a number.

The map (OpenStreetMap) is right about most heights, but some buildings have none, and some famous towers are mapped as their base only,
with the tower above as a separate "building:part". The city's list has one measured roof height for each building, taken from the
air, which for a few is of a lower roof. So: the map's height stands unless it is missing or clearly lower than the city's and no
part explains the difference. Parts then give a building its steps: each one stands on the ground, and what is inside another is
never seen. Parts that hang in the air are therefore drawn too heavy; there are few."""

import collections
from dataclasses import replace

from .buildings import OFFICE, number, read_building
from .measured import FEET, inside

TABLE, COLUMNS, NUMBER, YEAR = "5zhs-2jue", "bin,height_roof,construction_year", "nycdoitt:bin", "cityhop:year"
CLOSE = 5  # metres: a smaller difference is two ways of measuring the same roof
SMALL = 120  # square metres: smaller parts are lift sheds, masts and corners, which cost more to draw than they show
MOST = 7  # parts in one building, the largest ones
LOW = 4  # metres: a smaller step is not worth a block of its own
COVER = 0.6  # share of a building its ground-level parts must cover before its own block gives way to them


def centre(points):
    return sum(p[0] for p in points) / len(points), sum(p[1] for p in points) / len(points)


def metres(tags, key="height"):
    return number(tags.get(key, "").removesuffix("m"), 1000)


def heights(elements, rows):
    """Write the city's heights and years into the tags of the map's buildings. Returns (heights added, heights raised, years)."""
    city = {r["bin"]: r for r in rows if r.get("bin")}
    ways = [e for e in elements if e["type"] == "way" and len(e.get("geometry", ())) > 3]
    tallest, parts = collections.Counter(), collections.defaultdict(list)
    for e in ways:
        tags = e.get("tags", {})
        if "building" in tags and tags.get(NUMBER):
            tallest[tags[NUMBER]] = max(tallest[tags[NUMBER]], metres(tags))
        elif "building:part" in tags:
            at = centre([(p["lon"], p["lat"]) for p in e["geometry"][:-1]])
            parts[round(at[0], 2), round(at[1], 2)].append((at, metres(tags)))
    added = raised = years = 0
    for e in ways:
        tags = e.get("tags", {})
        row = city.get(tags.get(NUMBER)) if "building" in tags else None
        if not row:
            continue
        year, roof, own = (
            int(number(row.get("construction_year"), 2100)),
            number(row.get("height_roof"), 2000) * FEET,
            metres(tags),
        )
        if year > 1600:
            tags[YEAR], years = str(year), years + 1
        if roof < 3:
            continue
        if not own:
            tags["height"], added = f"{roof:.1f}", added + 1
        elif max(own, tallest[tags[NUMBER]]) < roof - CLOSE:
            ring = [(p["lon"], p["lat"]) for p in e["geometry"][:-1]]
            x, y = centre(ring)
            near = [
                q
                for dx in (-0.01, 0, 0.01)
                for dy in (-0.01, 0, 0.01)
                for q in parts.get((round(round(x, 2) + dx, 2), round(round(y, 2) + dy, 2)), ())
            ]
            if not any(h > own + CLOSE and inside(at, ring) for at, h in near):
                tags["height"], raised = f"{roof:.1f}", raised + 1
    return added, raised, years


def read_parts(elements, projection):
    """[(building, height its underside is at)] for each mapped part with a height."""
    out = []
    for e in elements:
        tags = e.get("tags", {})
        if e["type"] != "way" or "building:part" not in tags or "building" in tags or len(e.get("geometry", ())) < 4:
            continue
        height = metres(tags) or number(tags.get("building:levels"), 200) * 3.8
        b = (
            read_building(
                {"id": e["id"], "tags": {"building": "office", "height": str(height)}},
                [projection.to_local(p["lat"], p["lon"]) for p in e["geometry"]],
            )
            if height
            else None
        )
        if b and b.area >= SMALL:
            b.kind = OFFICE
            out.append((b, metres(tags, "min_height") or number(tags.get("building:min_level"), 200) * 3.8))
    return out


def step(buildings, parts, whole=()):
    """Give buildings their parts. whole: ids of buildings to leave in one piece, such as those whose floors light up. Returns
    the parts to add, and lowers the building they stand in to its base."""
    added = []
    for b in buildings:
        xs, ys = [p[0] for p in b.ring], [p[1] for p in b.ring]
        own = [
            (p, low)
            for p, low in parts
            if min(xs) <= p.centre[0] <= max(xs)
            and min(ys) <= p.centre[1] <= max(ys)
            and p.area < b.area * 1.05
            and inside(p.centre, b.ring)
        ]
        if not own or b.id in whole or b.kind != OFFICE:
            continue
        ground = [p for p, low in own if low < 4]
        if sum(p.area for p in ground) >= COVER * b.area:
            b.height = min(b.height, min(p.height for p in ground))
        added += [
            replace(p, roof=b.roof, tag=b.tag, year=b.year)
            for p, _ in sorted(own, key=lambda o: -o[0].area)[:MOST]
            if p.height > b.height + LOW
        ]
    return added
