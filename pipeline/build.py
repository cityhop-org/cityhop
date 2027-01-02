"""Build ride tiles for one town: python -m pipeline.build [town.json] [--raw raw] [--out web/data]

Sources are OpenStreetMap, USGS aerials, AWS terrain tiles and US Census zip areas."""

import argparse
import json
import math
import os
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image

from . import homes, kinds, measured, minimap, origins, places, relations, sales, sources, tiles as tile_files, towers
from .buildings import big_city
from .destinations import destinations
from .geo import TILE, Projection, inside, tile_of

HERE = os.path.dirname(__file__)


def read_json(path, default):
    if not os.path.exists(path):
        return default
    with open(path) as f:
        return json.load(f)


def within(outline, every=8):
    """The squares that an outline, a list of rings, touches. Looks at a grid of points in each."""
    xs, ys = [p[0] for r in outline for p in r], [p[1] for r in outline for p in r]
    squares = (
        (i, j)
        for i in range(int(min(xs) // TILE), int(max(xs) // TILE) + 1)
        for j in range(int(min(ys) // TILE), int(max(ys) // TILE) + 1)
    )
    spots = [TILE * (n + 0.5) / every for n in range(every)]
    return {
        (i, j)
        for i, j in squares
        if any(sum(inside((i * TILE + x, j * TILE + y), r) for r in outline) % 2 for x in spots for y in spots)
    }


def in_parks(seen, listed, parks, i, j, near=15):
    """Trees seen in the photo, inside a park and with no listed tree nearby. The city does not list those of Central Park."""
    spots, out = (
        {(x // near, y // near) for x, y in zip([2 * v for v in listed[::2]], [2 * v for v in listed[1::2]])},
        [],
    )
    for x, y in zip(seen[::2], seen[1::2]):
        u, v = 2 * x + 1, 2 * y + 1
        if not any((u // near + a, v // near + b) in spots for a in (-1, 0, 1) for b in (-1, 0, 1)) and any(
            inside((i * TILE + u, j * TILE + v), r) for r in parks
        ):
            out += [x, y]
    return out


def build(town, raw, out, overrides):
    """Write every tile and the index. Returns {tile: [json bytes, photo bytes, buildings, trees]}."""
    os.makedirs(raw, exist_ok=True)
    os.makedirs(out, exist_ok=True)
    projection = Projection(*town["origin"])
    terrain, aerials = sources.Terrain(raw, projection), sources.Aerials(raw, projection)
    sharp_bytes = 0
    sharp = []  # tiles with a 0.5 m aerial, loaded only when the rider is near
    elements = relations.flat(
        sources.osm_elements(raw, town.get("osm_area"), None if town.get("osm_area") else town.get("box"))
    )
    if town.get("towers"):
        south, west, north, east = town["box"]
        listed = sources.new_york(
            raw,
            "buildings",
            towers.TABLE,
            f"within_box(the_geom,{north + 0.003},{west - 0.003},{south - 0.003},{east + 0.003})",
            towers.COLUMNS,
        )
        print("city heights: %d added, %d raised, years for %d buildings" % towers.heights(elements, listed))
    tiles, streets, lanes = tile_files.sort_into_tiles(elements, projection)
    streets.update(lanes)
    heights = (
        measured.Heights(sources.county_buildings(raw, elements, town["heights"]["layer"]), projection)
        if town.get("heights")
        else None
    )
    known = 0
    keys = sorted(key for key, t in tiles.items() if t.buildings or t.roads)
    counties, cities = sources.county_and_cities(raw, *projection.origin)
    if town.get(
        "county"
    ):  # the town is a whole county: up to its border, rivers too, and no stubs of bridges beyond it
        keys = sorted(
            within([[projection.to_local(lat, lon) for lon, lat in r] for r in counties[0]["geometry"]["rings"]])
        )
    print(f"{town['name']}: {len(keys)} tiles")
    with ThreadPoolExecutor(5) as pool:  # fill the cache; the loop below then reads from disk
        list(pool.map(lambda c: aerials.map_tile(*c), sorted({n for k in keys for n in aerials.map_tiles_for(*k)})))

    sizes, photos = {}, {}
    search_tiles = []
    for i, j in keys:  # first every building, since some types depend on their neighbours
        metre = aerials.photo(i, j)  # building types and trees always come from this one: the sharp set is brighter
        if aerials.has_sharp(i, j):
            best = aerials.sharp_photo(i, j)
            sharp_bytes += tile_files.write_photo(f"{out}/{i}_{j}_s.webp", best)
            sharp.append(f"{i}_{j}")
        else:
            best = metre
        photos[i, j] = metre, best.resize((256, 256), Image.LANCZOS)
        tile_files.classify_tile(tiles, i, j, np.asarray(metre, float), overrides["buildings"])
        if town.get("city"):
            for b in tiles[i, j].buildings:
                big_city(b)
        if heights:
            known += measured.apply(tiles[i, j].buildings, heights, terrain.height)
    places.finish(tiles)
    if not town.get("city"):
        kinds.settle(
            [b for t in tiles.values() for b in t.buildings],
            lambda b: [r for t in tile_files.neighbours(tiles, *tile_of(*b.centre)) for r in t.roads],
        )
    walls, tagged, shared = {}, {}, {}
    if town.get("homes"):
        walls, found = homes.match(
            [b for t in tiles.values() for b in t.buildings], homes.load(raw, elements, town["homes"], projection)
        )
        for h in found:
            tagged.setdefault(tile_of(h.x, h.y), []).append(h)
        print(f"tax records for {len(found)} homes, wall type for {len(walls)} buildings")
        _, found = homes.match(
            [b for t in tiles.values() for b in t.buildings], homes.load_open(raw, elements, town["homes"], projection)
        )
        for h in found:
            shared.setdefault(tile_of(h.x, h.y), []).append(h)
        print(f"values that may be published for {len(found)} homes")
    sold = {}
    if town.get("sales"):
        sold, usable = sales.load(raw, town, elements, [b for t in tiles.values() for b in t.buildings], projection)
        records = [s for _, found in sold.values() for s in found]
        print(
            f"{len(records)} of {usable} condo and co-op sales placed in {len(sold)} buildings, floor known for {sum(s.floor > 0 for s in records)}"
        )
    if town.get("towers"):
        parts, added = towers.read_parts(elements, projection), 0
        for key in keys:
            near = [
                p
                for p in parts
                if tile_of(*p[0].centre) in {(key[0] + x, key[1] + y) for x in (-1, 0, 1) for y in (-1, 0, 1)}
            ]
            more = towers.step(tiles[key].buildings, near, sold)
            tiles[key].buildings += more
            added += len(more)
        print(f"{added} of {len(parts)} mapped parts used")
    known_trees, parks = (
        None,
        [
            [projection.to_local(p["lat"], p["lon"]) for p in e["geometry"]]
            for e in elements
            if e["type"] == "way" and e.get("tags", {}).get("leisure") == "park" and len(e.get("geometry", ())) > 3
        ],
    )
    if town.get("trees"):  # the city lists its trees, so there is no need to guess from the photo
        known_trees = {}
        for x, y in sources.city_trees(raw, town["box"], projection):
            known_trees.setdefault(tile_of(x, y), []).append((x, y))
    for i, j in keys:
        (metre, picture), tile = photos.pop((i, j)), tiles[i, j]
        photo = np.asarray(metre, float)
        if known_trees is None:
            trees = tile_files.find_trees(photo, tile_files.occupied(tile, i * TILE, j * TILE), i, j)
        else:
            trees = tile_files.place_trees(known_trees.get((i, j), ()), i, j)
            here = [
                r
                for r in parks
                if min(p[0] for p in r) < (i + 1) * TILE
                and max(p[0] for p in r) > i * TILE
                and min(p[1] for p in r) < (j + 1) * TILE
                and max(p[1] for p in r) > j * TILE
            ]
            if here:
                trees += in_parks(
                    tile_files.find_trees(photo, tile_files.occupied(tile, i * TILE, j * TILE), i, j), trees, here, i, j
                )
        data = tile_files.encode_tile(
            tile,
            i,
            j,
            terrain.height,
            trees,
            overrides["props"],
            walls,
            tagged.get((i, j), ()),
            sold,
            shared.get((i, j), ()),
        )
        search_tiles.append(((i, j), {k: data[k] for k in ("r", "names", "v", "p")}))
        sizes[f"{i}_{j}"] = [
            tile_files.write_json(f"{out}/{i}_{j}.json.gz", data),
            tile_files.write_photo(f"{out}/{i}_{j}.webp", picture),
            len(tile.buildings),
            len(trees) // 2,
        ]

    if heights:
        print(f"measured heights for {known} buildings")
    zips = tile_files.zip_rings(sources.zip_features(raw, elements, town.get("box")), projection)
    if town.get("county"):  # a box also holds the neighbours
        some = [b.centre for k in keys for b in tiles[k].buildings][::20]
        shapes = {z: [list(zip(r[::2], r[1::2])) for r in rings] for z, rings in zips.items()}
        zips = {z: zips[z] for z, rings in shapes.items() if any(inside(p, r) for p in some for r in rings)}
    tile_files.write_json(
        f"{out}/destinations.json.gz", destinations(search_tiles)
    )  # fetched when the search box is first used
    index = {
        "tiles": list(sizes),
        "sharp": sharp,
        "streets": streets,
        "origin": projection.origin,
        "zips": zips,
        "bytes": {
            "shapes": sum(s[0] for s in sizes.values()),
            "photos": sum(s[1] for s in sizes.values()),
            "sharp": sharp_bytes,
        },
    }
    if town.get("city"):
        index["city"] = True  # the viewer paves the ground and uses city wall colours
    if town.get("start"):  # latitude, longitude, compass heading
        lat, lon, heading = town["start"]
        index["start"] = [round(v, 1) for v in projection.to_local(lat, lon)] + [round(math.radians(heading), 3)]
    roads = [(r.width, r.points) for k in keys for r in tiles[k].roads if r.name]
    map_bytes = tile_files.write_json(f"{out}/minimap.json.gz", minimap.make(town, roads, counties, cities, projection))
    print(f"minimap {map_bytes / 1e3:.0f} KB")
    index_bytes = tile_files.write_json(f"{out}/index.json.gz", index)
    print(f"index {index_bytes / 1e3:.0f} KB, {len(streets)} streets, zips {' '.join(zips)}")
    return sizes


def report(sizes):
    shapes, photos, buildings, trees = (sum(column) for column in zip(*sizes.values()))
    km2 = len(sizes) * (TILE / 1000) ** 2
    print(
        f"{km2:.1f} km2, shapes {shapes / 1e6:.2f} MB, aerials {photos / 1e6:.2f} MB, "
        f"{(shapes + photos) / 1e3 / km2:.0f} KB/km2, {buildings} buildings, {trees} trees"
    )


def main():
    parser = argparse.ArgumentParser(description="Build ride tiles for one town.")
    parser.add_argument("town", nargs="?", default="local/town.json")
    parser.add_argument("--raw", default="raw", help="folder for downloads")
    parser.add_argument("--out", default="web/data", help="folder for tile files")
    parser.add_argument("--overrides", default="local/overrides.json", help="hand corrections for this town")
    args = parser.parse_args()
    overrides = read_json(args.overrides, {"buildings": {}, "props": []})
    town = read_json(args.town, None)
    sizes = build(town, args.raw, args.out, overrides)
    if town.get("towers"):
        origins.town(town, args.raw, args.out)  # where its heights and trees are from, for the X-ray view
    with open(f"{args.raw}/sizes.json", "w") as f:
        json.dump(sizes, f)
    report(sizes)


if __name__ == "__main__":
    main()
