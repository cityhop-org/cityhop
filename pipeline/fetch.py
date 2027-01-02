"""Turn source files into layers: python -m pipeline.fetch [town/name ...]

sources/<town>/<name>.json says where public data is, whether it may be shared and which columns to show. This reads it and
writes layers/<town>/<name>.json. Three kinds of address are understood: a Socrata table (most US city data sites), an ArcGIS
layer (most US counties) and a plain CSV file. See docs/adding-sources.md."""

import csv
import datetime
import glob
import io
import json
import os
import re
import sys
import urllib.parse

from . import layers, records
from .sources import download

MOST = 20000  # places in one layer
PEOPLE = re.compile(r"own(er|ername)|taxpayer|resident(?!ial)|tenant|e-?mail|phone|birth|ssn|race|ethnic|religio", re.I)
NEED = ("name", "about", "source", "url", "license", "share", "kind", "address", "columns", "added_by")


def check(s, path="source"):
    """Refuse a source that is unlicensed, unsafe or would show people instead of places."""
    missing = [k for k in NEED if k not in s]
    if missing:
        raise ValueError(f"{path}: missing {', '.join(missing)}")
    if s["share"] is not True:
        raise ValueError(f"{path}: 'share' must be true, meaning the licence lets anyone reuse it")
    if s["kind"] not in ("socrata", "arcgis", "csv") or not s["address"].startswith("https://"):
        raise ValueError(f"{path}: kind must be socrata, arcgis or csv, and address must start with https://")
    if set(s["columns"]) != {"lat", "lon", "name", "value"}:
        raise ValueError(f"{path}: columns must be lat, lon, name and value")
    if PEOPLE.search(" ".join(fields(s))):
        raise ValueError(f"{path}: columns about people are not allowed")


def fields(s):
    """The source's column names used by the settings: 'lat' names one, the texts hold them in {braces}."""
    c = s["columns"]
    return sorted({c["lat"], c["lon"], *re.findall(r"{([^{}]+)}", c["name"] + c["value"])} - {"@y", "@x"})


def rows(s, box):
    """Plain dictionaries, only the wanted columns. ArcGIS places come with @x and @y, from their shape."""
    south, west, north, east = box
    wanted = fields(s)
    if s["kind"] == "socrata":
        query = {"$select": ",".join(wanted), "$limit": MOST + 1, **({"$where": s["where"]} if s.get("where") else {})}
        return json.loads(download(f"{s['address']}?{urllib.parse.urlencode(query)}", timeout=120))
    if s["kind"] == "arcgis":
        found = []
        while len(found) <= MOST:
            page = json.loads(
                download(
                    f"{s['address']}/query?"
                    + urllib.parse.urlencode(
                        {
                            "where": s.get("where", "1=1"),
                            "geometry": f"{west},{south},{east},{north}",
                            "geometryType": "esriGeometryEnvelope",
                            "inSR": 4326,
                            "outSR": 4326,
                            "outFields": ",".join(wanted),
                            "returnGeometry": "true",
                            "resultOffset": len(found),
                            "f": "json",
                        }
                    ),
                    timeout=120,
                )
            )
            if "features" not in page:
                raise RuntimeError(str(page)[:200])
            found += [
                {**f["attributes"], "@x": f["geometry"].get("x"), "@y": f["geometry"].get("y")}
                for f in page["features"]
                if f.get("geometry")
            ]
            if not page.get("exceededTransferLimit"):
                break
        return found
    text = download(s["address"], timeout=120).decode("utf-8-sig")
    return [{k: r.get(k) for k in wanted} for r in csv.DictReader(io.StringIO(text))]


def fill(text, row):
    """'{seats} seats' with this row's values, or '' when one is missing."""
    values = {k: str(row[k]).strip() for k in re.findall(r"{([^{}]+)}", text) if row.get(k) not in (None, "")}
    if len(values) < len(set(re.findall(r"{([^{}]+)}", text))):
        return ""
    return " ".join(re.sub(r"{([^{}]+)}", lambda m: values[m[1]], text).split())[:120]


def records(s, found, box):
    south, west, north, east = box
    out = []
    for row in found:
        try:
            lat, lon = float(row[s["columns"]["lat"]]), float(row[s["columns"]["lon"]])
        except (KeyError, TypeError, ValueError):
            continue
        name, value = fill(s["columns"]["name"], row), fill(s["columns"]["value"], row)
        if south <= lat <= north and west <= lon <= east and name and value:
            out.append({"lat": round(lat, 6), "lon": round(lon, 6), "name": name, "value": value})
    return sorted(out, key=lambda r: (r["name"], r["lat"], r["lon"]))


def age(s):
    """The day the data last changed, where the source says so. Otherwise today, the day it was fetched."""
    if s["kind"] == "socrata" and (m := re.fullmatch(r"(https://[^/]+)/resource/([\w-]+)\.json", s["address"])):
        seconds = json.loads(download(f"{m[1]}/api/views/{m[2]}.json"))["rowsUpdatedAt"]
    elif s["kind"] == "arcgis":
        info = json.loads(download(f"{s['address']}?f=json")).get("editingInfo") or {}
        seconds = info.get("dataLastEditDate", info.get("lastEditDate", 0)) / 1000
    else:
        seconds = 0
    return (
        datetime.datetime.fromtimestamp(seconds or datetime.datetime.now().timestamp(), datetime.UTC).date().isoformat()
    )


def make(path, town):
    with open(path) as f:
        s = json.load(f)
    check(s, path)
    box = town["box"]
    found = records(s, rows(s, box), box)
    if not 0 < len(found) <= MOST:
        raise ValueError(f"{path}: {len(found)} places inside this city, expected 1 to {MOST}")
    layer = {
        **{k: s[k] for k in ("name", "about", "source", "url", "license", "share")},
        "updated": s.get("updated") or age(s),
        "updated_by": s["added_by"],
        "on": s.get("on", False),
        "records": found,
    }
    layers.check(layer, path)
    return layer


def main(only):
    for path in sorted(glob.glob("sources/*/*.json")):
        town, name = path[:-5].split("/")[1:]
        if town in (
            "sold",
            "homes",
            "zones",
            "flood",
        ):  # these have their own rules, see sold.py, facts.py and us_zones.py
            continue
        if only and f"{town}/{name}" not in only:
            continue
        with open(f"pipeline/towns/{town}.json") as f:
            layer = make(path, json.load(f))
        os.makedirs(f"layers/{town}", exist_ok=True)
        with open(f"layers/{town}/{name}.json", "w") as f:
            json.dump(layer, f, indent=1, ensure_ascii=False)
            f.write("\n")
        print(
            f"{town}/{name}: {len(layer['records'])} places, such as {layer['records'][0]['name']} ({layer['records'][0]['value']})"
        )


if __name__ == "__main__":
    with records.job("layers"):
        main(sys.argv[1:])
