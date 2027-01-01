"""Buildings with courtyards or several parts: python -m pipeline.relations

OpenStreetMap stores these as relations: a list of lines that together make one outline. The county files hold simple outlines
only, so these come from the original US file once, a few minutes, and are kept per county in raw/us/relations/<code>.jsonl in
the form county.py reads. A tile's outline is one line, so a courtyard is reached by a cut from the outer wall: in along it, round
the courtyard and back out the same way. The viewer draws no wall on the cut.

Such a building has the id r123, and r123/2 for the second part of the relation, so it is never taken for the simple outline 123."""

import collections
import json
import math
import os
import subprocess

import numpy as np

from . import around, borders

RAW, SOURCE = "raw/us", "raw/bulk/osm/us.osm.pbf"
SOME, SHAPES, OUT = f"{RAW}/pbf/relations.osm.pbf", f"{RAW}/pbf/relations.jsonl", f"{RAW}/relations"


LEAST = 60  # square metres: smaller holes are light shafts, which nobody would see
MOST = 12  # holes in one building


def size(ring):
    """Square metres, near enough. ring is (lon, lat) and closed."""
    k = 111320**2 * math.cos(math.radians(ring[0][1]))
    return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(ring, ring[1:]))) / 2 * k


def turn(ring, left):
    """ring, running counter-clockwise when left is true."""
    return ring if (sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(ring, ring[1:])) > 0) == left else ring[::-1]


def with_holes(outer, holes):
    """One closed line around the building and its courtyards. Each cut is the shortest there is."""
    line = turn([tuple(p) for p in outer], True)[:-1]
    for hole in sorted((h for h in holes if size(h) >= LEAST), key=size, reverse=True)[:MOST]:
        hole = turn([tuple(p) for p in hole], False)[:-1]
        a, b = np.array(line), np.array(hole)
        i, j = np.unravel_index(((a[:, None] - b[None]) ** 2).sum(2).argmin(), (len(a), len(b)))
        line = line[: i + 1] + hole[j:] + hole[: j + 1] + line[i:]
    return [*line, line[0]]


def holds(ring, point):
    return bool(around.inside(np.array([point], float), [np.array(ring, float)])[0])


def prepare():
    if not os.path.exists(SOME):
        subprocess.run(
            ["osmium", "tags-filter", "--no-progress", "-O", "-o", SOME + ".part.osm.pbf", SOURCE, "r/building"],
            check=True,
        )
        os.replace(SOME + ".part.osm.pbf", SOME)
    if not os.path.exists(SHAPES):
        subprocess.run(
            [
                "osmium",
                "export",
                "--no-progress",
                "-O",
                "-f",
                "geojsonseq",
                "-x",
                "print_record_separator=false",
                "-u",
                "type_id",
                "--geometry-types=polygon",
                "-o",
                SHAPES + ".part",
                SOME,
            ],
            check=True,
        )
        os.replace(SHAPES + ".part", SHAPES)


def stitched(lines):
    """Closed rings from lines that share end points, in any order and direction. What does not close is dropped."""
    lines, rings = [list(line) for line in lines if len(line) > 1], []
    while lines:
        ring = lines.pop()
        while ring[0] != ring[-1]:
            n = next((n for n, line in enumerate(lines) if ring[-1] in (line[0], line[-1])), None)
            if n is None:
                break
            line = lines.pop(n)
            ring += line[1:] if line[0] == ring[-1] else line[-2::-1]
        if ring[0] == ring[-1] and len(ring) > 3:
            rings.append(ring)
    return rings


def flat(elements):
    """Elements from the map server, with each building relation turned into simple outlines."""
    out, extra = [e for e in elements if e["type"] != "relation"], []
    for e in elements:
        if e["type"] == "relation" and "building" in e.get("tags", {}):
            rings, holes = (
                stitched(
                    [(p["lon"], p["lat"]) for p in m["geometry"]]
                    for m in e.get("members", [])
                    if (m.get("role") == "inner") == inner and m.get("geometry")
                )
                for inner in (False, True)
            )
            if rings:
                extra += ways(
                    {
                        "id": f"a{e['id'] * 2 + 1}",
                        "properties": e["tags"],
                        "geometry": {
                            "type": "MultiPolygon",
                            "coordinates": [[r, *(h for h in holes if holds(r, h[0]))] for r in rings],
                        },
                    }
                )
    return out + new(extra, out)


def ways(feature):
    """One element, as if it were a simple outline, for each separate part of a relation. [] for anything else. Only the largest
    part keeps the name and business, so that a hospital of five wings has one sign."""
    kind, number = feature["id"][0], int(feature["id"][1:])
    tags = feature["properties"]
    if kind != "a" or number % 2 == 0 or tags.get("building", "no") == "no":  # even numbers are simple outlines
        return []
    shape = feature["geometry"]
    parts = sorted(
        shape["coordinates"] if shape["type"] == "MultiPolygon" else [shape["coordinates"]], key=lambda p: -size(p[0])
    )
    rest = {k: v for k, v in tags.items() if k not in ("name", "shop", "amenity", "office")}
    return [
        {
            "type": "way",
            "id": f"r{number // 2}/{n + 1}" if n else f"r{number // 2}",
            "tags": rest if n else tags,
            "geometry": [{"lat": y, "lon": x} for x, y in with_holes(p[0], p[1:])],
        }
        for n, p in enumerate(parts)
    ]


def corners(way):
    """The same for two copies of one outline, wherever each starts."""
    return frozenset((round(p["lat"], 6), round(p["lon"], 6)) for p in way["geometry"])


def new(found, elements):
    """The ones of `found` that `elements` does not have as a simple outline. The outer wall holds the westernmost corner, which
    tells it from a separate building that fills the courtyard."""
    have = collections.defaultdict(list)
    for e in elements:
        if e["type"] == "way" and "building" in e.get("tags", {}) and "geometry" in e:
            c = corners(e)
            have[min(c, key=lambda p: p[::-1])].append(c)
    return [
        w for w in found if not any(h <= c for c in [corners(w)] for h in have.get(min(c, key=lambda p: p[::-1]), ()))
    ]


def of(code, elements):
    """The county's extra buildings, without those that `elements` already has as a simple outline."""
    path = f"{OUT}/{code}.jsonl"
    if not os.path.exists(path):
        return []
    with open(path) as f:
        found = [json.loads(line) for line in f]
    if any(isinstance(w["id"], int) for w in found):  # one number for two buildings: r123/2 was 124 then
        raise RuntimeError(f"{path} is from before ids that last. Run python -m pipeline.relations, a few minutes")
    return new(found, elements)


def main():
    prepare()
    counties = around.Counties(borders.read(borders.COUNTIES, "NAMELSAD"))
    sorted_, lost = collections.defaultdict(list), 0
    with open(SHAPES) as f:
        for line in f:
            for way in ways(json.loads(line)):
                at = np.array([[p["lon"], p["lat"]] for p in way["geometry"]]).mean(0)[None]
                code = next(
                    (c for c in counties.near((*at[0], *at[0])) if around.inside(at, counties.rings[c])[0]), None
                )
                if code:
                    sorted_[code].append(way)
                else:
                    lost += 1
    os.makedirs(OUT, exist_ok=True)
    for code, found in sorted_.items():
        with open(f"{OUT}/{code}.jsonl", "w") as f:
            f.writelines(json.dumps(w, separators=(",", ":")) + "\n" for w in found)
    print(f"{sum(map(len, sorted_.values())):,} buildings in {len(sorted_):,} counties, {lost} outside any")


if __name__ == "__main__":
    main()
