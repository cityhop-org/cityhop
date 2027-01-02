"""Wildfire risk around every spot of a US county: python -m pipeline.us_fire [county code ...] [--out us]   (none: every finished county)

From Wildfire Risk to Communities of the US Forest Service, its map of Risk to Potential Structures: "What would be the relative risk to a
house if one existed here?" Writes <out>/<code>.fire.json.gz, see docs/tile-format.md and docs/flood-and-fire.md. Keeps what it downloads in
raw/us/fire/, one picture per county, so a stopped run goes on where it was.

The Forest Service says its data are "best for considering risk as aggregated across a community and are not designed for considering risk at
the individual home scale", and its model of how often a place burns has squares of 270 m. So this keeps the average of squares of CELL
metres, in the classes of the Forest Service itself, which compare a place with the rest of the country."""

import argparse
import glob
import io
import json
import math
import os
import sys
import time
import urllib.parse
import urllib.request

import numpy as np
from PIL import Image, UnidentifiedImageError

from . import borders, records, tiles
from .around import Counties
from .geo import Projection, mercator
from .openaddresses import AGENT
from .sources import download

RAW, US = "raw/us/fire", "us"
SERVER = "https://imagery.geoplatform.gov/iipp/rest/services/Fire_Aviation/USFS_EDW_RMRS_WRC_RiskToPotentialStructures/ImageServer"
CELL = 240  # metres
PIXEL = 30  # metres of the server's own map, which are shorter on the ground the farther north
NONE = 65535  # what the server writes where it has no number
MOST = 4000  # pixels along one side of one request
PAUSE = 1  # seconds between two requests
# Where the classes begin, in the numbers of this server. Read off the server's own drawing of them, see docs/flood-and-fire.md, and named as
# on https://wildfirerisk.org/about/methods/: low is under the 40th percentile of the country, medium under the 70th, high under the 90th.
LIMITS = (0.5, 1.5, 9.5, 40.5)
UNKNOWN, OUTSIDE = "-", "."


def fetch(box, width, height):
    """The numbers of a part of the map. box: in Web Mercator."""
    query = urllib.parse.urlencode(
        {
            "bbox": ",".join(f"{v:.2f}" for v in box),
            "bboxSR": 3857,
            "imageSR": 3857,
            "size": f"{width},{height}",
            "format": "tiff",
            "compression": "LZ77",
            "pixelType": "U16",
            "noData": NONE,
            "interpolation": "RSP_NearestNeighbor",
            "f": "image",
        }
    )
    for attempt in range(1, 5):
        data = download(urllib.request.Request(f"{SERVER}/exportImage?{query}", headers=AGENT), timeout=300)
        try:
            a = np.array(Image.open(io.BytesIO(data)))
            if a.shape == (height, width):
                return a.astype(np.uint16), len(data)
        except (UnidentifiedImageError, OSError):
            pass
        time.sleep(PAUSE * 4**attempt)
    raise RuntimeError(f"no picture from the Forest Service for {box}: {data[:200]!r}")


def picture(code, rings, folder=RAW):
    """(numbers, west, north) of a county and a little around it, in squares of PIXEL. Kept once all of it is there."""
    path = f"{folder}/{code}.npz"
    if os.path.exists(path):
        with np.load(path) as f:
            return f["a"], *f["corner"].tolist()
    points = np.concatenate(rings)
    (x0, y0), (x1, y1) = (mercator(lat, lon) for lat, lon in (points.min(0)[::-1], points.max(0)[::-1]))
    west, north = (math.floor(x0 / PIXEL) - 12) * PIXEL, (math.ceil(y1 / PIXEL) + 12) * PIXEL
    width, height = math.ceil((x1 - west) / PIXEL) + 12, math.ceil((north - y0) / PIXEL) + 12
    a, came = np.full((height, width), NONE, np.uint16), 0
    for top in range(0, height, MOST):
        for left in range(0, width, MOST):
            h, w = min(MOST, height - top), min(MOST, width - left)
            x, y = west + left * PIXEL, north - top * PIXEL
            a[top : top + h, left : left + w], size = fetch((x, y - h * PIXEL, x + w * PIXEL, y), w, h)
            came += size
            time.sleep(PAUSE)
    os.makedirs(folder, exist_ok=True)
    np.savez_compressed(path + ".part.npz", a=a, corner=np.array([west, north]))
    os.replace(path + ".part.npz", path)
    print(f"{code}: {came / 1e6:.1f} MB downloaded", flush=True)
    return a, west, north


def grid(a, west, north, rings, projection):
    """(x, y of its north-west corner, rows of letters from north to south). One letter a square, see docs/tile-format.md."""
    local = np.array([projection.to_local(lat, lon) for r in rings for lon, lat in r])
    x0, y0 = (np.floor(local.min(0) / CELL) * CELL).astype(int)
    x1, y1 = (np.ceil(local.max(0) / CELL) * CELL).astype(int)
    columns, rows = (x1 - x0) // CELL, (y1 - y0) // CELL
    # Nine by nine spots in every square, as far apart as the pixels are or closer.
    n = 9
    step = CELL / n
    xs = x0 + (np.arange(columns * n) + 0.5) * step
    ys = y1 - (np.arange(rows * n) + 0.5) * step
    i = np.floor((xs / projection.k + projection.x0 - west) / PIXEL).astype(int)
    j = np.floor((north - (ys / projection.k + projection.y0)) / PIXEL).astype(int)
    out = []
    middles = x0 + (np.arange(columns) + 0.5) * CELL
    for row in range(rows):
        part = a[np.clip(j[row * n : (row + 1) * n], 0, a.shape[0] - 1)][:, np.clip(i, 0, a.shape[1] - 1)]
        part = part.reshape(n, columns, n).astype(float)
        known = part != NONE
        count = known.sum((0, 2))
        mean = np.where(known, part, 0).sum((0, 2)) / np.maximum(count, 1)
        letters = np.searchsorted(LIMITS, mean, side="right").astype(str)
        letters[count * 2 < n * n] = UNKNOWN
        y = y1 - (row + 0.5) * CELL
        out.append((letters, y))
    # A square is the county's when its middle or a corner is: nobody at the county line should find nothing.
    lonlat = lambda x, y: projection.to_latlon(x, y)[::-1]
    ours = np.zeros((rows, columns), bool)
    for dx, dy in ((0, 0), (-0.5, -0.5), (0.5, -0.5), (-0.5, 0.5), (0.5, 0.5)):
        for row, (_, y) in enumerate(out):
            lat = lonlat(0, y + dy * CELL)[1]
            lons = np.array([lonlat(x0, 0)[0], lonlat(x1, 0)[0]])
            where = (middles + dx * CELL - x0) / (x1 - x0) * (lons[1] - lons[0]) + lons[0]
            ours[row] |= inside_row(where, lat, rings)
    return int(x0), int(y1), ["".join(np.where(ours[r], out[r][0], OUTSIDE)) for r in range(rows)]


def inside_row(lons, lat, rings):
    """Which of these spots, all on one latitude, lie within the rings."""
    cuts = []
    for r in rings:
        a, b = r[:-1], r[1:]
        c = (a[:, 1] > lat) != (b[:, 1] > lat)
        cuts.append((b[c, 0] - a[c, 0]) * (lat - a[c, 1]) / (b[c, 1] - a[c, 1]) + a[c, 0])
    return np.searchsorted(np.sort(np.concatenate(cuts)), lons) % 2 == 1


def of(x, y, rows):
    return {
        "source": "USDA Forest Service, Wildfire Risk to Communities",
        "url": "https://wildfirerisk.org",
        "licence": "CC0",
        "licence_url": "https://www.arcgis.com/home/item.html?id=b67f6b56887f4bd595bc48ca59b4dd68",
        "made": "2024",
        "land": "2022",
        "cell": CELL,
        "x": x,
        "y": y,
        "rows": rows,
    }


def main(names=(), out=US, us=US, folder=RAW, places="raw/us/counties.json"):
    with open(places) as f:
        found = json.load(f)
    counties = Counties(found)
    names = list(names) or sorted(os.path.basename(p)[:5] for p in glob.glob(f"{us}/?????.json.gz"))
    os.makedirs(out, exist_ok=True)
    sizes = []
    for code in names:
        start, rings = time.time(), counties.rings[code]
        if counties.box[code][2] - counties.box[code][0] > 180:
            print(f"{code}: left out, it lies on both sides of the date line", flush=True)
            continue
        data = of(*grid(*picture(code, rings, folder), rings, Projection(*borders.middle(found[code]))))
        sizes.append((tiles.write_json(f"{out}/{code}.fire.json.gz", data), code))
        text = "".join(data["rows"])
        share = {k: round(text.count(k) / max(1, len(text) - text.count(OUTSIDE)), 3) for k in "01234-"}
        print(f"{code}: {sizes[-1][0] / 1e3:.1f} KB, {time.time() - start:.0f} s, {share}", flush=True)
    return sizes


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("names", nargs="*")
    parser.add_argument("--out", default=US)
    args = parser.parse_args()
    if args.out != US:
        sys.exit(not main(**vars(args)))
    with records.job("fire", newest=lambda _: "2024"):
        main(**vars(args))
