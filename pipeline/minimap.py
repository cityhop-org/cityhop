"""The small map: town streets, plus the county, its neighbours and its cities from the Census, all in local metres."""

import math

from .geo import delta_line, signed_area

METRES = 10  # delta_line writes tenths, so dividing by this first stores whole metres


def line(points):
    return delta_line([(x / METRES, y / METRES) for x, y in points])


def outline(feature, projection, smallest=2e5):
    """Rings of a Census feature, without specks."""
    rings = ([projection.to_local(lat, lon) for lon, lat in ring] for ring in feature["geometry"]["rings"])
    return [line(r) for r in rings if abs(signed_area(r[:-1])) > smallest]


def middle(feature, projection):
    ring = max(feature["geometry"]["rings"], key=len)
    x, y = zip(*(projection.to_local(lat, lon) for lon, lat in ring))
    return [round((min(x) + max(x)) / 2), round((min(y) + max(y)) / 2)]


def simplify(points, tolerance):
    """Drop points that sit within tolerance of the line around them (Douglas-Peucker)."""
    if len(points) < 3:
        return points
    from .geo import distance_to_segment

    far, at = max((distance_to_segment(p, points[0], points[-1]), i) for i, p in enumerate(points[1:-1], 1))
    if far <= tolerance:
        return [points[0], points[-1]]
    return simplify(points[: at + 1], tolerance)[:-1] + simplify(points[at:], tolerance)


def joined(lines):
    """Lines that start where another ends, made into one. Roads are cut at every square and crossing, which is much to store."""
    key = lambda p: (round(p[0]), round(p[1]))
    lines = [list(p) for p in lines if len(p) > 1]
    starts = {}
    for n, p in enumerate(lines):
        starts.setdefault(key(p[0]), []).append(n)
    used, out = set(), []
    ends = {key(p[-1]) for p in lines}
    for first in sorted(range(len(lines)), key=lambda n: key(lines[n][0]) in ends):  # begin where nothing leads in
        if first in used:
            continue
        used.add(first)
        whole = lines[first]
        while True:
            a, b = whole[-2], whole[-1]
            way = lambda n: math.cos(
                math.atan2(b[1] - a[1], b[0] - a[0])
                - math.atan2(lines[n][1][1] - lines[n][0][1], lines[n][1][0] - lines[n][0][0])
            )
            on = max((n for n in starts.get(key(b), ()) if n not in used), key=way, default=None)
            if on is None or way(on) < 0.5:  # a turn is another street
                break
            used.add(on)
            whole = whole + lines[on][1:]
        out.append(whole)
    return out


def make(town, roads, counties, cities, projection):
    """roads: (width, points). counties and cities: Census features; the first county is the town's own."""
    name = lambda f: f["attributes"]["BASENAME"]
    own = town["name"].split(",")[0]
    fine, rough = (
        (10, 16) if town.get("county") else (6, 6)
    )  # metres: a whole county is drawn smaller, so it can do with fewer points
    chains = lambda low, high, off: [line(simplify(p, off)) for p in joined([p for w, p in roads if low <= w < high])]
    return {
        "town": own,
        "main": chains(10, 1e9, fine),
        "side": chains(7, 10, rough),
        "counties": [[name(f), middle(f, projection), outline(f, projection)] for f in counties],
        "cities": [[name(f), middle(f, projection), outline(f, projection)] for f in cities],
    }
