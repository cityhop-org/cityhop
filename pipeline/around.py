"""What surrounds the buildings in every US county: python -m pipeline.around

Zip code borders, typical home values and rents, and the small map (county, neighbours, towns), written as one small file per
county, us/<code>.around.json.gz. All from national files in raw/us/census/, so it takes minutes and touches no map pack.
Values are typical for an area (Zillow Research by zip, Census five-year averages by tract), not prices of actual homes."""

import collections
import io
import json
import os
import time
import zipfile

import numpy as np
import shapefile

from . import borders, records, tiles
from .geo import Projection
from .minimap import line
from .prices import latest_by_zip

RAW, OUT = "raw/us/census", "us"
YEARS = "2020 to 2024"


def shapes(name):
    """[(attributes, [outer and inner rings as lon/lat arrays])] from a zipped Census file."""
    with zipfile.ZipFile(f"{RAW}/{name}.zip") as z:
        parts = {
            n.rsplit(".", 1)[1]: io.BytesIO(z.read(n)) for n in z.namelist() if n.endswith((".shp", ".dbf", ".shx"))
        }
    out = []
    for item in shapefile.Reader(**parts).iterShapeRecords():
        g = item.shape.__geo_interface__
        polygons = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
        out.append((item.record.as_dict(), [np.array(ring)[:, :2] for p in polygons for ring in p]))
    return out


def box(rings):
    a = np.concatenate(rings)
    return *a.min(0), *a.max(0)


def inside(points, rings):
    """Which of these points lie within the rings, holes left out."""
    x, y = points[:, 0][:, None], points[:, 1][:, None]
    hit = np.zeros(len(points), bool)
    for r in rings:
        a, b = r[:-1], r[1:]
        cross = (a[:, 1] > y) != (b[:, 1] > y)
        with np.errstate(divide="ignore", invalid="ignore"):
            left = x < (b[:, 0] - a[:, 0]) * (y - a[:, 1]) / (b[:, 1] - a[:, 1]) + a[:, 0]
        hit ^= (cross & left).sum(1) % 2 == 1
    return hit


class Counties:
    def __init__(self, found):
        self.rings = {c: [np.array(r) for p in v["polygons"] for r in p] for c, v in found.items()}
        self.box = {c: box(r) for c, r in self.rings.items()}
        self.cells = collections.defaultdict(list)
        for c, (x0, y0, x1, y1) in self.box.items():
            for i in range(int(x0 // 1), int(x1 // 1) + 1):
                for j in range(int(y0 // 1), int(y1 // 1) + 1):
                    self.cells[i, j].append(c)

    def near(self, b):
        """Counties whose box touches this one."""
        found = {
            c
            for i in range(int(b[0] // 1), int(b[2] // 1) + 1)
            for j in range(int(b[1] // 1), int(b[3] // 1) + 1)
            for c in self.cells[i, j]
        }
        return sorted(
            c
            for c in found
            if self.box[c][0] <= b[2] and b[0] <= self.box[c][2] and self.box[c][1] <= b[3] and b[1] <= self.box[c][3]
        )

    def holding(self, rings, most=40):
        """Counties that contain part of a shape, judged by points along its edge and its middle."""
        points = np.concatenate(rings)
        points = np.vstack([points[:: max(1, len(points) // most)], points.mean(0)])
        return [c for c in self.near(box(rings)) if inside(points, self.rings[c]).any()]


def by_tract(name):
    """{tract code: dollars}. The Census writes a negative number when it has no figure."""
    out = {}
    with open(f"{RAW}/{name}.dat") as f:
        for row in f:
            if row.startswith("1400000US"):
                place, value, *_ = row.split("|")
                if value and float(value) > 0:
                    out[place[9:]] = int(float(value))
    return out


def main():
    start = time.time()
    found = borders.read(borders.COUNTIES, "NAMELSAD")
    counties = Counties(found)
    typical, months = collections.defaultdict(dict), []
    everything = type("All", (), {"__contains__": lambda *_: True})()
    for key in ("value", "rent"):
        with open(f"{RAW}/{key}.csv") as f:
            numbers, month = latest_by_zip(f.read(), everything)
        months.append(month[:7])
        for z, n in numbers.items():
            typical[z.zfill(5)][key] = n
    zips, tracts, towns = (collections.defaultdict(list) for _ in range(3))
    for a, rings in shapes("zips"):
        for c in counties.holding(rings):
            zips[c].append((a["ZCTA5CE20"], rings))
    values, rents = by_tract("b25077"), by_tract("b25064")
    for a, rings in shapes("tracts"):
        if a["GEOID"] in values or a["GEOID"] in rents:
            tracts[a["GEOID"][:5]].append((values.get(a["GEOID"]), rents.get(a["GEOID"]), rings))
    for a, rings in shapes("places"):
        for c in counties.holding(rings, 12):
            towns[c].append((a["NAME"], rings))
    print(f"sorted into counties in {time.time() - start:.0f} s", flush=True)
    total = 0
    for code, county in found.items():
        projection = Projection(*borders.middle(county))
        local = lambda ring: [projection.to_local(lat, lon) for lon, lat in ring]
        area = lambda n, rings: [
            n,
            [
                round(v)
                for v in projection.to_local(
                    *[(b[0] + b[1]) / 2 for b in (lambda q: ((q[1], q[3]), (q[0], q[2])))(box(rings))]
                )
            ],
            [line(local(r)) for r in rings],
        ]
        beside = [c for c in counties.near(counties.box[code]) if c != code]
        data = {
            "zips": {z: [[round(v) for p in local(r) for v in p] for r in rings] for z, rings in zips[code]},
            "prices": {
                "zips": {z: typical[z] for z, _ in zips[code] if z in typical},
                "month": min(months),
                "years": YEARS,
                "areas": [[v, r, [line(local(ring)) for ring in rings]] for v, r, rings in tracts[code]],
            },
            "map": {
                "town": county["name"],
                "main": [],
                "side": [],
                "whole": True,
                "counties": [
                    area(found[c]["name"].removesuffix(" County"), counties.rings[c]) for c in [code, *beside]
                ],
                "cities": [area(n, rings) for n, rings in towns[code]],
            },
        }
        total += tiles.write_json(f"{OUT}/{code}.around.json.gz", data)
    print(f"{len(found)} counties, {total / 1e6:.0f} MB, {time.time() - start:.0f} s")


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    with records.job("around", newest=lambda files: records.inside(files[:1], lambda d: d["prices"]["month"])):
        main()
