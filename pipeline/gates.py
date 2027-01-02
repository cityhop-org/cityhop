"""Gates and bollards across streets, driveways and paths: python -m pipeline.gates [county code ...] [--us FOLDER] [--out FOLDER]   (no codes: every finished county)

OpenStreetMap has them as points on the way they close. Writes <code>.gates.json.gz:
{"source", "url", "licence", "updated", "types": [name, ...], "squares": {"i_j": [[type, x, y, heading, width], ...]}} with type a position
in types, x and y in tenths of a metre from the square's south-west corner, heading the way through the gate in whole degrees clockwise from
north, 0 to 179 since it has no front, and width the opening in tenths of a metre. Only gates on ways that the squares have too:
one on a farm track, which is not drawn, would stand in a field for no reason. And bollards only where they are a point of the way itself:
the many beside streets and squares do not stand across anything."""

import argparse
import collections
import gzip
import itertools
import json
import math
import os

import numpy as np
import osmium

from . import tiles
from .geo import TILE, Projection, tile_of

CREDIT = {"source": "OpenStreetMap", "url": "https://www.openstreetmap.org/copyright", "licence": "ODbL"}
TYPES = [
    "gate",
    "swing",
    "sliding",
    "lift",
    "foot",
    "bollard",
]  # "gate" when the map does not say which. foot: on a path. New ones go at the end
BESIDE = 5  # metres from the middle of a way within which a gate that is not part of one still belongs to it
SAME = 2  # metres within which two gates are one


def type_of(barrier, highway):
    if barrier == "bollard":
        return barrier
    for name in ("lift", "sliding", "swing"):
        if f"{name}_gate" in barrier:
            return name
    return "foot" if highway in tiles.PATHS or "wicket" in barrier or "kissing" in barrier else "gate"


def metres(text):
    """A width as people write it: "3", "3.5 m". None for anything else."""
    try:
        value = float((text or "").lower().removesuffix("m").strip())
    except ValueError:
        return None
    return value if 0.5 <= value <= 30 else None


def drawn(tags):
    return tags.get("highway") in tiles.ROAD_WIDTH and tags.get("tunnel") != "yes"


def read(path):
    """({node: (lat, lon, tags)} of every gate, [(tags, [node, ...], [(lat, lon), ...])] of every street and path)."""
    gates, ways = {}, []
    for o in osmium.FileProcessor(path).with_locations().with_filter(osmium.filter.KeyFilter("barrier", "highway")):
        barrier = o.tags.get("barrier", "")
        if o.is_node() and ("gate" in barrier or barrier == "bollard"):
            gates[o.id] = o.location.lat, o.location.lon, dict(o.tags)
        elif o.is_way() and "highway" in o.tags:
            nodes = [n for n in o.nodes if n.location.valid()]
            ways.append((dict(o.tags), [n.ref for n in nodes], [(n.location.lat, n.location.lon) for n in nodes]))
    return gates, ways


def date_of(path):
    """Day the map was true. Only the original file says so, those cut from it per county do not."""
    with osmium.io.Reader(path, osmium.osm.NOTHING) as reader:  # nothing but the first lines: the whole US is 12 GB
        return reader.header().get("osmosis_replication_timestamp")[:10]


def place(gates, ways, projection):
    """([(type, x, y, heading, width), ...], why the others were left out)."""
    spots = {n: projection.to_local(lat, lon) for n, (lat, lon, _) in gates.items()}
    on, hidden, segments, owner = {}, set(), [], []
    for tags, nodes, points in ways:
        if not drawn(tags):
            hidden.update(n for n in nodes if n in gates)
            continue
        points = [projection.to_local(*p) for p in points]
        wide = tiles.ROAD_WIDTH[tags["highway"]]
        for a, b in itertools.pairwise(points):
            segments.append((*a, *b))
            owner.append(tags)
        for k, n in enumerate(nodes):
            # Where a street and a driveway meet, the gate closes the way that goes on through it, else the wider one.
            rank = 0 < k < len(nodes) - 1, wide
            if n in gates and len(points) > 1 and (n not in on or rank > on[n][0]):
                on[n] = rank, points[max(0, k - 1)], points[min(len(points) - 1, k + 1)], tags
    lost, out, cells = collections.Counter(), [], collections.defaultdict(list)
    segments = np.array(segments, "f8").reshape(-1, 4)
    for n in sorted(gates):
        x, y = spots[n]
        if n in on:
            _, a, b, tags = on[n]
        elif n in hidden:
            lost["on a way we do not draw"] += 1
            continue
        elif gates[n][2]["barrier"] == "bollard":
            lost["a bollard beside a way"] += 1
            continue
        else:  # part of a fence, or of nothing
            a, d = segments[:, :2], segments[:, 2:] - segments[:, :2]
            t = np.clip((([x, y] - a) * d).sum(1) / np.maximum((d * d).sum(1), 1e-9), 0, 1)
            away = np.hypot(*(a + d * t[:, None] - [x, y]).T)
            if not len(away) or away.min() > BESIDE:
                lost["no street or path near"] += 1
                continue
            a, b, tags = segments[away.argmin(), :2], segments[away.argmin(), 2:], owner[away.argmin()]
        if math.dist(a, b) < 0.05:
            lost["no direction"] += 1
            continue
        if any(
            math.dist((x, y), s) < SAME
            for i in (-1, 0, 1)
            for j in (-1, 0, 1)
            for s in cells[x // SAME + i, y // SAME + j]
        ):
            lost["the same one again"] += 1
            continue
        cells[x // SAME, y // SAME].append((x, y))
        own = gates[n][2]
        width = next(
            filter(None, (metres(own.get(k)) for k in ("maxwidth:physical", "width", "maxwidth"))),
            metres(tags.get("width")) or tiles.ROAD_WIDTH[tags["highway"]],
        )
        heading = math.degrees(math.atan2(b[0] - a[0], b[1] - a[1]))
        out.append((type_of(own["barrier"], tags["highway"]), x, y, heading, width))
    return out, lost


def pack(things, updated, wanted):
    """The file, and how many gates lie in no square of the county."""
    squares, outside = {}, 0
    for name, x, y, heading, width in sorted(things):
        i, j = tile_of(x, y)
        if f"{i}_{j}" not in wanted:
            outside += 1
            continue
        squares.setdefault(f"{i}_{j}", []).append(
            [
                TYPES.index(name),
                *(round(v * 10) for v in (x - i * TILE, y - j * TILE)),
                round(heading) % 180,
                round(width * 10),
            ]
        )
    return {**CREDIT, "updated": updated, "types": TYPES, "squares": squares}, outside


def build(code, updated, raw="raw/us/counties", us="us", out=None):
    with gzip.open(f"{us}/{code}.json.gz") as f:
        index = json.load(f)
    gates, ways = read(f"{raw}/{code}.osm.pbf")
    things, lost = place(gates, ways, Projection(*index["origin"]))
    data, lost["no square there"] = pack(things, updated, index["squares"])
    size = tiles.write_json(f"{out or us}/{code}.gates.json.gz", data)
    kinds = collections.Counter(TYPES[g[0]] for s in data["squares"].values() for g in s)
    print(
        f"{code}: {len(gates)} gates, {kinds.total()} kept in {len(data['squares'])} squares, {size / 1e3:.1f} KB",
        flush=True,
    )
    print("  kept:", dict(kinds.most_common()), "left out:", dict(lost.most_common()), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("codes", nargs="*")
    parser.add_argument("--raw", default="raw/us/counties", help="folder with the map files")
    parser.add_argument(
        "--map", default="raw/bulk/osm/us.osm.pbf", help="file the counties were cut from, for its date"
    )
    parser.add_argument("--us", default="us", help="folder with the finished counties")
    parser.add_argument("--out", help="folder to write to, if another")
    a = parser.parse_args()
    updated = date_of(a.map)
    for code in a.codes or sorted(n[:5] for n in os.listdir(a.us) if n == f"{n[:5]}.json.gz"):
        build(code, updated, a.raw, a.us, a.out)
