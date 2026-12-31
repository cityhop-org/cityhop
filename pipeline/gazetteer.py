"""Every US town and zip code with its county, for the search box: python -m pipeline.gazetteer

Writes web/us-places.json.gz from the Census files that around.py uses. {"towns": [[name, state, county, lat, lon], ...],
"zips": {code: [county, lat, lon]}, "counties": {code: "Name, ST"}}. Loaded only when someone searches."""
import gzip
import json
import os

import numpy as np

from . import borders, tiles
from .around import Counties, box, shapes


def middle(rings):
    """The middle of the largest ring's box, which for towns is close enough to find a street from."""
    x0, y0, x1, y1 = box([max(rings, key=len)])
    return (y0 + y1) / 2, (x0 + x1) / 2


def county_of(counties, rings):
    """The county that holds most of a shape's edge and middle."""
    from .around import inside
    points = np.concatenate(rings)
    lat, lon = middle(rings)
    points = np.vstack([points[:: max(1, len(points) // 30)], [[lon, lat]] * 5])
    scores = {c: int(inside(points, counties.rings[c]).sum()) for c in counties.near(box(rings))}
    best = max(scores, key=scores.get, default=None)
    return best if best and scores[best] else None


def main():
    found = borders.read(borders.COUNTIES, "NAMELSAD")
    counties = Counties(found)
    towns, zips = [], {}
    for a, rings in shapes("places"):
        code = county_of(counties, rings)
        if code:
            lat, lon = middle(rings)
            towns.append([a["NAME"], a["STUSPS"], code, round(lat, 4), round(lon, 4), a["ALAND"]])
    for a, rings in shapes("zips"):
        code = county_of(counties, rings)
        if code:
            lat, lon = middle(rings)
            zips[a["ZCTA5CE20"]] = [code, round(lat, 4), round(lon, 4)]
    towns.sort(key=lambda t: -t[5])         # large towns first, so Denver, Colorado comes before Denver, Iowa
    names = {c: f"{v['name']}, {v['state']}" for c, v in found.items()}
    path, streets = "web/us-places.json.gz", {}
    if os.path.exists(path):
        with gzip.open(path) as f:
            old = json.load(f)
        streets = {"streets": old["streets"]} if "streets" in old else {}      # the list of streets that goes with the page, see streets.py
    size = tiles.write_json(path, {"towns": [t[:5] for t in towns], "zips": zips, "counties": names, **streets})
    print(f"{len(towns)} towns, {len(zips)} zips, {len(names)} counties, {size / 1e3:.0f} KB")


if __name__ == "__main__":
    main()
