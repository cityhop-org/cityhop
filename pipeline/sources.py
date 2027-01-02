"""Downloads, each kept in the raw folder and fetched only once."""

import http.client
import io
import json
import math
import os
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request

import certifi
import numpy as np
from PIL import Image

from .geo import TILE
from .terrain import mend

HERE = os.path.dirname(__file__)
TERRAIN_ZOOM = 14  # about 8 m per pixel
AERIAL_ZOOM = 16  # about 2 m per pixel


CERTIFICATES = ssl.create_default_context(cafile=certifi.where())  # macOS's own list is missing some current ones


PAGE = 50000  # rows of New York open data in one request
BUSY = {429, 502, 503, 504}  # "too many requests" and "try again later", also from a machine in between
AGENT = {"User-Agent": "open-data-fetch/1.0"}


def download(url, data=None, timeout=60, tries=4):
    """The file at url. When the server says it is busy, waits as long as it asks for, up to two minutes, and tries again. Also when the
    connection broke."""
    request = url if isinstance(url, urllib.request.Request) else urllib.request.Request(url, data, AGENT)
    for attempt in range(1, tries + 1):
        try:
            return urllib.request.urlopen(request, timeout=timeout, context=CERTIFICATES).read()
        except urllib.error.HTTPError as error:
            if error.code not in BUSY or attempt == tries:
                raise
            asked = error.headers.get("Retry-After") or ""
            time.sleep(min(int(asked) if asked.isdigit() else 5 * 3 ** (attempt - 1), 120))
        except (OSError, http.client.HTTPException):
            if attempt == tries:
                raise
            time.sleep(5 * 3 ** (attempt - 1))


def exists(url):
    """Whether there is such a file, without fetching it. The Census answers 401 for tables that are not out yet."""
    try:
        download(urllib.request.Request(url, headers=AGENT, method="HEAD"))
    except urllib.error.HTTPError as error:
        if error.code in (401, 404):
            return False
        raise
    return True


def fetch_image(url, path):
    if not os.path.exists(path):
        for attempt in range(4):
            try:
                data = download(url)
                Image.open(io.BytesIO(data)).load()  # refuse error pages and cut-off files
                with open(path, "wb") as f:
                    f.write(data)
                break
            except Exception:
                if attempt == 3:
                    raise
                time.sleep(2 * (attempt + 1))
    return Image.open(path).convert("RGB")


def fetch_json(path, key, url, data=None, timeout=60):
    """Read path, downloading it first if needed. The answer must have something under key."""
    if not os.path.exists(path):
        answer = json.loads(download(url, data, timeout))
        if not answer.get(key):
            raise RuntimeError(f"no {key} in the answer for {path}: {str(answer)[:300]}")
        with open(path, "w") as f:
            json.dump(answer, f)
    with open(path) as f:
        return json.load(f)[key]


def osm_query(area, box=None):
    """Everything inside a named boundary or, for part of a city, inside box = south, west, north, east."""
    with open(f"{HERE}/query.overpass") as f:
        text = f.read()
    if box:
        text = text.replace("areaAREA->.a;", "").replace("relationAREA;", "")
        return text.replace("(area.a)", "(" + ",".join(map(str, box)) + ")")
    return text.replace("AREA", area)


def osm_elements(raw, area, box=None):
    data = urllib.parse.urlencode({"data": osm_query(area, box)}).encode()
    return fetch_json(f"{raw}/osm.json", "elements", "https://overpass-api.de/api/interpreter", data, 180)


def extent(elements, box=None):
    """South, west, north, east of the town: its box, or else that of everything on its map."""
    if box:
        return box
    points = [p for e in elements if e["type"] == "way" for p in e.get("geometry", [])]
    lats, lons = [p["lat"] for p in points], [p["lon"] for p in points]
    return min(lats), min(lons), max(lats), max(lons)


def zip_features(raw, elements, box=None):
    """Census zip areas (ZCTA) that touch the town."""
    south, west, north, east = extent(elements, box)
    url = (
        "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/PUMA_TAD_TAZ_UGA_ZCTA/MapServer/1/query"
        f"?where=1%3D1&geometry={west},{south},{east},{north}"
        "&geometryType=esriGeometryEnvelope&inSR=4326&outSR=4326&outFields=*&maxAllowableOffset=0.00005&f=json"
    )
    return fetch_json(f"{raw}/zips.json", "features", url)


def census(raw, name, layer, geometry, kind, tolerance, fields="BASENAME"):
    url = (
        "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/"
        + layer
        + "/query?where=1%3D1&geometry="
        + ",".join(f"{v:.5f}" for v in geometry)
        + f"&geometryType={kind}&inSR=4326&outSR=4326&outFields={fields}"
        f"&maxAllowableOffset={tolerance}&geometryPrecision=5&f=json"
    )
    return fetch_json(f"{raw}/{name}.json", "features", url)


def county_and_cities(raw, lat, lon):
    """The county at a point first, then the counties around it, and the cities in and near it."""
    layer = "State_County/MapServer/1"
    own = census(raw, "county_own", layer, (lon, lat), "esriGeometryPoint", 0.0006)
    points = [p for ring in own[0]["geometry"]["rings"] for p in ring]
    lons, lats = [p[0] for p in points], [p[1] for p in points]
    around = min(lons), min(lats), max(lons), max(lats)
    name = own[0]["attributes"]["BASENAME"]
    others = census(raw, "county_near", layer, around, "esriGeometryEnvelope", 0.0015)
    cities = census(raw, "cities", "Places_CouSub_ConCity_SubMCD/MapServer/4", around, "esriGeometryEnvelope", 0.0006)
    return own + [f for f in others if f["attributes"]["BASENAME"] != name], cities


class Terrain:
    """Ground height in metres, from AWS terrain tiles (terrarium png)."""

    zoom = TERRAIN_ZOOM

    def __init__(self, raw, projection):
        self.raw, self.projection, self.tiles = raw, projection, {}

    def tile(self, tx, ty):
        if (tx, ty) not in self.tiles:
            url = f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{self.zoom}/{tx}/{ty}.png"
            a = np.asarray(fetch_image(url, f"{self.raw}/t_{tx}_{ty}.png"), float)
            self.tiles[tx, ty] = mend(a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768)
        return self.tiles[tx, ty]

    def height(self, x, y):
        px, py = self.projection.to_pixel(x, y, self.zoom)
        px, py = px - 0.5, py - 0.5
        ix, iy = math.floor(px), math.floor(py)
        fx, fy = px - ix, py - iy
        at = lambda a, b: self.tile(a // 256, b // 256)[b % 256, a % 256]
        return (at(ix, iy) * (1 - fx) + at(ix + 1, iy) * fx) * (1 - fy) + (
            at(ix, iy + 1) * (1 - fx) + at(ix + 1, iy + 1) * fx
        ) * fy


class Aerials:
    """USGS aerial photos, cut to our tiles."""

    def __init__(self, raw, projection):
        self.raw, self.projection = raw, projection

    def map_tile(self, tx, ty):
        url = (
            "https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/"
            f"{AERIAL_ZOOM}/{ty}/{tx}"
        )
        return fetch_image(url, f"{self.raw}/u_{tx}_{ty}.jpg")

    def box(self, i, j):
        left, top = self.projection.to_pixel(i * TILE, (j + 1) * TILE, AERIAL_ZOOM)
        right, bottom = self.projection.to_pixel((i + 1) * TILE, j * TILE, AERIAL_ZOOM)
        return left, top, right, bottom

    def map_tiles_for(self, i, j):
        left, top, right, bottom = self.box(i, j)
        return [
            (x, y)
            for x in range(int(left // 256), int(right // 256) + 1)
            for y in range(int(top // 256), int(bottom // 256) + 1)
        ]

    def photo(self, i, j):
        """One pixel per metre."""
        left, top, right, bottom = self.box(i, j)
        need = self.map_tiles_for(i, j)
        (x0, y0), (x1, y1) = need[0], need[-1]
        sheet = Image.new("RGB", (256 * (x1 - x0 + 1), 256 * (y1 - y0 + 1)))
        for x, y in need:
            sheet.paste(self.map_tile(x, y), ((x - x0) * 256, (y - y0) * 256))
        box = left - x0 * 256, top - y0 * 256, right - x0 * 256, bottom - y0 * 256
        return sheet.resize((TILE, TILE), Image.BICUBIC, box=box)

    def has_sharp(self, i, j):
        return os.path.exists(f"{self.raw}/n_{i}_{j}.jpg")

    def sharp_photo(self, i, j):
        """Two pixels per metre. Slow to download, see sharpen.py."""
        corners = (
            *self.projection.to_mercator(i * TILE, j * TILE),
            *self.projection.to_mercator((i + 1) * TILE, (j + 1) * TILE),
        )
        url = (
            "https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer/exportImage?bbox="
            + ",".join(f"{v:.2f}" for v in corners)
            + "&bboxSR=3857&imageSR=3857&size=1024,1024&format=jpg&f=image"
        )
        return fetch_image(url, f"{self.raw}/n_{i}_{j}.jpg")


def county_buildings(raw, elements, layer):
    """Building outlines with measured heights, from an ArcGIS layer. Cached in raw/county.json."""
    path = f"{raw}/county.json"
    if not os.path.exists(path):
        points = [p for e in elements if e["type"] == "way" for p in e.get("geometry", [])]
        lats, lons = [p["lat"] for p in points], [p["lon"] for p in points]
        found = []
        while True:
            query = urllib.parse.urlencode(
                {
                    "where": "1=1",
                    "geometry": f"{min(lons)},{min(lats)},{max(lons)},{max(lats)}",
                    "geometryType": "esriGeometryEnvelope",
                    "inSR": 4326,
                    "outSR": 4326,
                    "geometryPrecision": 6,
                    "outFields": "OBJECTID,BLDGHEIGHT,EAVEHEIGHT,ROOFFORM,ROOFDIR",
                    "orderByFields": "OBJECTID",
                    "resultOffset": len(found),
                    "resultRecordCount": 2000,
                    "f": "json",
                }
            )
            page = json.loads(download(f"{layer}/query?{query}"))
            if "features" not in page:
                raise RuntimeError(f"county buildings: {page}")
            found += page["features"]
            if not page["features"] or not page.get("exceededTransferLimit"):
                break
        with open(path, "w") as f:
            json.dump(found, f)
    with open(path) as f:
        return json.load(f)


def new_york(raw, name, dataset, where, columns):
    """Every matching row of a New York City open data table."""
    path = f"{raw}/{name}.json"
    if not os.path.exists(path):
        data, page = [], None
        while page is None or len(page) == PAGE:
            query = urllib.parse.urlencode(
                {"$select": columns, "$where": where, "$limit": PAGE, "$offset": len(data), "$order": ":id"}
            )
            page = json.loads(download(f"https://data.cityofnewyork.us/resource/{dataset}.json?{query}", timeout=180))
            data += page
        with open(path, "w") as f:
            json.dump(data, f)
    with open(path) as f:
        return json.load(f)


def city_trees(raw, box, projection):
    """Living street and park trees from the city's own list, as local (x, y)."""
    south, west, north, east = box
    found = new_york(
        raw,
        "trees",
        "hn5i-inap",
        f"within_box(location,{north},{west},{south},{east})",
        "location,dbh,tpstructure,tpcondition,genusspecies",
    )
    return [
        projection.to_local(*reversed(t["location"]["coordinates"]))
        for t in found
        if t.get("location") and t.get("tpstructure") == "Full" and t.get("tpcondition") != "Dead"
    ]
