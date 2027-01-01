"""State and county borders from the Census cartographic files."""

import io
import zipfile

import shapefile

COUNTIES, STATES = "raw/us/counties.geojson.zip", "raw/us/states.zip"
SKIP = {"60", "66", "69", "72", "78"}  # islands that are not in the US map file


def read(path, name, only=None):
    """{Census code: {name, state, polygons}}, coordinates as [lon, lat]. only: these codes, which is a lot faster."""
    with zipfile.ZipFile(path) as z:
        parts = {
            n.rsplit(".", 1)[1]: io.BytesIO(z.read(n)) for n in z.namelist() if n.endswith((".shp", ".dbf", ".shx"))
        }
    out = {}
    for item in shapefile.Reader(**parts).iterShapeRecords():
        r = item.record.as_dict()
        if r["STATEFP"] in SKIP or only and r["GEOID"] not in only:
            continue
        shape = item.shape.__geo_interface__
        polygons = shape["coordinates"] if shape["type"] == "MultiPolygon" else [shape["coordinates"]]
        out[r["GEOID"]] = {
            "name": r[name],
            "state": r["STUSPS"],
            "polygons": [[[[round(x, 5), round(y, 5)] for x, y in ring] for ring in p] for p in polygons],
        }
    return out


def middle(county):
    """[lat, lon] that a county's squares are measured from. Everything about a county must use the same point."""
    xs = [p[0] for polygon in county["polygons"] for p in polygon[0]]
    ys = [p[1] for polygon in county["polygons"] for p in polygon[0]]
    return round((min(ys) + max(ys)) / 2, 5), round((min(xs) + max(xs)) / 2, 5)
