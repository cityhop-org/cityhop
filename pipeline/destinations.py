"""Local search destinations. Snap each address to a nearby street facing the home."""

import math
from collections import defaultdict
from .geo import TILE


def destinations(tiles):
    roads = defaultdict(list)
    targets = []
    for (i, j), tile in tiles:
        ox, oy = i * TILE, j * TILE
        for w, n, kind, delta in tile["r"]:
            if kind or not tile["names"][n] or w >= 150:
                continue
            x, y = ox, oy
            for k in range(0, len(delta), 2):
                dx, dy = delta[k] / 10, delta[k + 1] / 10
                if k and (dx or dy):
                    roads[i, j].append((tile["names"][n], x, y, dx, dy))
                x, y = x + dx, y + dy
        for x, y, *_, address in tile.get("v", []):
            if address:
                targets.append((address, ox + x, oy + y))
        for x, y, name, _ in tile.get("p", []):
            if name:
                targets.append((name, ox + x, oy + y))
    found = {}
    for name, x, y in targets:
        best = 181
        for i in range(x // TILE - 1, x // TILE + 2):
            for j in range(y // TILE - 1, y // TILE + 2):
                for street, a, b, dx, dy in roads.get((i, j), ()):
                    t = min(1, max(0, ((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy)))
                    u, v = a + t * dx, b + t * dy
                    distance = math.hypot(x - u, y - v)
                    score = distance + (0 if street.lower() in name.lower() else 60)
                    if score < best:
                        best = score
                        found[name] = [round(u, 1), round(v, 1), round(math.atan2(x - u, y - v), 3)]
    return found
