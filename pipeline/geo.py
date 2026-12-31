"""Coordinates and shapes. Pure functions, no files and no network.

Local coordinates are metres from the town origin: x east, y north."""
import math

TILE = 512              # tile side in metres
EARTH = 6378137         # web mercator radius
WORLD = 2 * math.pi * EARTH


def mercator(lat, lon):
    return EARTH * math.radians(lon), EARTH * math.asinh(math.tan(math.radians(lat)))


class Projection:
    """Latitude/longitude to local metres and back. web/src/geo.js does the same sums."""

    def __init__(self, lat, lon):
        self.origin = [lat, lon]
        self.k = math.cos(math.radians(lat))    # mercator stretches distances by 1/k here
        self.x0, self.y0 = mercator(lat, lon)

    def to_local(self, lat, lon):
        x, y = mercator(lat, lon)
        return (x - self.x0) * self.k, (y - self.y0) * self.k

    def to_mercator(self, x, y):
        return x / self.k + self.x0, y / self.k + self.y0

    def to_latlon(self, x, y):
        mx, my = self.to_mercator(x, y)
        return math.degrees(math.atan(math.sinh(my / EARTH))), math.degrees(mx / EARTH)

    def to_pixel(self, x, y, zoom):
        """Position in the world image made of 256-pixel map tiles. y runs down."""
        mx, my = self.to_mercator(x, y)
        size = WORLD / 2**zoom
        return (mx + math.pi * EARTH) / size * 256, (math.pi * EARTH - my) / size * 256


def tile_of(x, y):
    return int(x // TILE), int(y // TILE)


def signed_area(ring):
    """Positive when the ring runs counter-clockwise."""
    return sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(ring, ring[1:] + ring[:1])) / 2


def split_at_tiles(points):
    """Add a point wherever the line crosses a tile border."""
    out = [points[0]]
    for p, q in zip(points, points[1:]):
        cuts = []
        for axis in (0, 1):
            if p[axis] != q[axis]:
                low, high = sorted((p[axis], q[axis]))
                n = math.floor(low / TILE) + 1
                while n * TILE < high:
                    cuts.append((n * TILE - p[axis]) / (q[axis] - p[axis]))
                    n += 1
        out += [(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t) for t in sorted(cuts)] + [q]
    return out


def runs_by_tile(points):
    """Cut a line into (tile, points) runs. Neighbouring runs share their border point."""
    runs = []
    points = split_at_tiles(points)
    for p, q in zip(points, points[1:]):
        tile = tile_of((p[0] + q[0]) / 2, (p[1] + q[1]) / 2)
        if not runs or runs[-1][0] != tile:
            runs.append((tile, [p]))
        runs[-1][1].append(q)
    return runs


def smallest_rect(ring):
    """Smallest rectangle around a ring: (long direction, long side, short side, centre)."""
    directions = []
    for a, b in zip(ring, ring[1:] + ring[:1]):
        length = math.hypot(b[0] - a[0], b[1] - a[1])
        if length >= .05:       # shorter edges, or repeated points, give no usable direction
            directions.append(((b[0] - a[0]) / length, (b[1] - a[1]) / length))
    best = None
    for u in directions or [(1.0, 0.0)]:
        s = [p[0] * u[0] + p[1] * u[1] for p in ring]
        t = [-p[0] * u[1] + p[1] * u[0] for p in ring]
        w, h = max(s) - min(s), max(t) - min(t)
        if best is None or w * h < best[0]:
            cs, ct = (max(s) + min(s)) / 2, (max(t) + min(t)) / 2
            best = w * h, u, w, h, (cs * u[0] - ct * u[1], cs * u[1] + ct * u[0])
    _, u, w, h, centre = best
    return (u, w, h, centre) if w >= h else ((-u[1], u[0]), h, w, centre)


def inside(point, ring):
    """Is the point inside the ring? Counts how often a line running east from it crosses the ring."""
    x, y = point
    hit = False
    for a, b in zip(ring, ring[1:] + ring[:1]):
        if (a[1] > y) != (b[1] > y) and x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]:
            hit = not hit
    return hit


def distance_to_segment(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    t = max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / ((dx * dx + dy * dy) or 1)))
    return math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1])


def decimetres(v):
    return int(round(v * 10))


def delta_line(points, ox=0, oy=0):
    """[x, y, dx, dy, ...] in decimetres from (ox, oy). Rounds positions, not steps, so errors never add up."""
    out = []
    px = py = 0
    for x, y in points:
        a, b = decimetres(x - ox), decimetres(y - oy)
        out += [a - px, b - py]
        px, py = a, b
    return out
