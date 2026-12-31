"""The small map: town streets, plus the county, its neighbours and its cities from the Census, all in local metres."""
from .geo import delta_line, signed_area

METRES = 10     # delta_line writes tenths, so dividing by this first stores whole metres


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
    return simplify(points[:at + 1], tolerance)[:-1] + simplify(points[at:], tolerance)


def make(town, roads, counties, cities, projection):
    """roads: (width, points). counties and cities: Census features; the first county is the town's own."""
    name = lambda f: f["attributes"]["BASENAME"]
    own = town["name"].split(",")[0]
    return {
        "town": own,
        "main": [line(simplify(p, 6)) for w, p in roads if w >= 10],
        "side": [line(simplify(p, 6)) for w, p in roads if 7 <= w < 10],
        "counties": [[name(f), middle(f, projection), outline(f, projection)] for f in counties],
        "cities": [[name(f), middle(f, projection), outline(f, projection)] for f in cities],
    }
