"""Public tables of facts, read from three kinds of server: Socrata, ArcGIS and CKAN.

A table is described by settings: its kind and address, the columns to ask for and a filter. Only those columns are ever asked for.
confirm() asks the publisher what its terms are, in its own words, and stops when the words the settings quote are no longer there.
Each answer is kept in raw/us/sold/, so a stopped run goes on where it was."""

import datetime
import glob
import hashlib
import html
import json
import os
import re
import sys
import time
import urllib.parse

from . import records, tiles
from .openaddresses import REFUSED, load
from .openaddresses import ask as arcgis
from .sources import download

RAW = "raw/us/sold"
KEEP = 20  # days an answer is used again, so that the next monthly run asks anew
PAUSE = 1  # seconds between two requests
PAGE = 50_000
ADDRESSES = {
    "socrata": r"https://[\w.-]+/resource/\w{4}-\w{4}\.json",
    "arcgis": r"https://[\w./()-]+/(Feature|Map)Server/\d+",
    "ckan": r"https://[\w.-]+/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}",
}


def words(text):
    """The words of a page: no tags, no scripts, one space between them."""
    text = re.sub(r"(?s)<(script|style)\b.*?</\1>", " ", text)
    text = re.sub(r"<[^>]*\bhref\s*=\s*['\"]?([^'\" >]+)[^>]*>|<[^>]+>", r" \1 ", text)
    return " ".join(html.unescape(text).replace("\u200b", "").split())


def terms(url):
    """What a publisher says about reuse: a page, or the licence of an item on ArcGIS Online, whose description does not count."""
    time.sleep(PAUSE)
    text = download(url, timeout=120).decode("utf-8", "replace")
    if re.search(
        r"/sharing/rest/content/items/\w+/data\b", url
    ):  # a page of an ArcGIS site, which is a program without it
        return words(json.dumps(json.loads(text), ensure_ascii=False))
    if "/sharing/rest/content/items/" in url:
        said = words(json.loads(text).get("licenseInfo") or "")
        if REFUSED.search(said):
            raise records.Trouble(records.LICENCE, f"{url} does not allow sharing: {said[:200]}")
        return said
    return words(text)


def confirm(t):
    """The licence, asked at the source. One that was changed or withdrawn stops the run."""
    if t["kind"] == "socrata":
        about = json.loads(download(t["address"].replace("/resource/", "/api/views/")))
        said = (about.get("license") or {}).get("name")
        if said != t["license"] and not ("terms" in t and said is None):
            raise records.Trouble(
                records.LICENCE, f"{t['source']}: the source now says its licence is {said!r}, not {t['license']!r}"
            )
    for page in t.get("terms", []):
        if page["says"].lower() not in terms(page["url"]).lower():
            raise records.Trouble(records.LICENCE, f"{t['source']}: {page['url']} no longer says {page['says']!r}")


def kept(ask):
    """An answer that is kept for some weeks, by the question."""

    def again(folder, *question, **query):
        name = hashlib.sha256(json.dumps([ask.__name__, question, query], sort_keys=True).encode()).hexdigest()[:24]
        path = f"{RAW}/{folder}/{name}.json.gz"
        if os.path.exists(path) and time.time() - os.path.getmtime(path) < KEEP * 86400:
            return load(path)
        time.sleep(PAUSE)
        answer = ask(*question, **query)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        tiles.write_json(f"{path}.part", answer)
        os.replace(f"{path}.part", path)
        return answer

    return again


@kept
def page_of(url, **query):
    return json.loads(download(f"{url}?{urllib.parse.urlencode(query)}", timeout=300))


@kept
def ids_of(url, where, box=None):
    """The numbers of all rows that fit. Asking for rows by number is fast, also in a large layer."""
    near = {"geometry": box, "geometryType": "esriGeometryEnvelope", "inSR": 4326} if box else {}
    return sorted(arcgis(f"{url}/query", where=where, returnIdsOnly="true", **near).get("objectIds") or [])


@kept
def last_id(url, field):
    most = json.dumps([{"statisticType": "max", "onStatisticField": field, "outStatisticFieldName": "most"}])
    return arcgis(f"{url}/query", where="1=1", outStatistics=most)["features"][0]["attributes"]["most"]


def in_steps(folder, t, where, columns, shape):
    """Every row of a layer so large that the server gives up on a filter or a list of numbers: so many of its rows at a time."""
    step, field, out = t["step"], t.get("id", "OBJECTID"), []
    last = last_id(folder, t["address"], field)
    for at in range(0, last + 1, step):
        out += between(folder, t["address"], field, at, at + step, where, columns, shape)
        if at // step % 50 == 49:
            print(f"{folder}: looked through {at + step:,} of {last:,} rows", file=sys.stderr, flush=True)
    return out


def between(folder, url, field, first, end, where, columns, shape):
    """The rows from one number to another. When they are too many for one answer, or for the server, each half is asked for, and a
    stopped run that starts again goes to the halves at once."""
    split = f"{RAW}/{folder}/{first}-{end}.split"
    if not os.path.exists(split):
        try:
            return rows_of(folder, url, f"{field} >= {first} AND {field} < {end} AND {where}", columns, shape)
        except (OSError, RuntimeError, ValueError):
            if end - first < 500:
                raise
            os.makedirs(os.path.dirname(split), exist_ok=True)
            with open(split, "w"):
                pass
    half = (first + end) // 2
    return [
        row for a, b in ((first, half), (half, end)) for row in between(folder, url, field, a, b, where, columns, shape)
    ]


def ids_in(folder, t, where, box, deep=3):
    """The numbers in a box. When it holds too many for the server, its four quarters are asked for."""
    try:
        return ids_of(folder, t["address"], where, box=box)
    except (OSError, RuntimeError, ValueError):
        if not box or not deep:
            raise
    west, south, east, north = map(float, box.split(","))
    x, y = (west + east) / 2, (south + north) / 2
    quarters = [(west, south, x, y), (x, south, east, y), (west, y, x, north), (x, y, east, north)]
    return sorted({n for q in quarters for n in ids_in(folder, t, where, ",".join(map(str, q)), deep - 1)})


@kept
def rows_of(url, which, columns, shape, factor=1):
    """The facts and the position of some rows, by their numbers or by a filter. Of an outline only its middle is kept."""
    answer = arcgis(
        f"{url}/query",
        **({"where": which} if isinstance(which, str) else {"objectIds": ",".join(map(str, which))}),
        outFields=",".join(columns),
        outSR=4326,
        geometryPrecision=6,
        returnGeometry="true" if shape in ("point", "outline") else "false",
        **({"returnCentroid": "true"} if shape == "middle" else {}),
        **({"maxRecordCountFactor": factor} if factor > 1 else {}),
        **({"maxAllowableOffset": 0.00001} if shape == "outline" else {}),
    )
    if answer.get("exceededTransferLimit"):
        raise RuntimeError(f"{url} gives fewer rows at once than it says")
    return [{**f["attributes"], "": middle(f.get("centroid") or f.get("geometry"))} for f in answer["features"]]


def middle(shape):
    """[lon, lat] of a point, or of the largest ring of an outline, in the words of ArcGIS or of GeoJSON. None for nothing."""
    if not shape:
        return None
    if "x" in shape:
        return [shape["x"], shape["y"]] if isinstance(shape["x"], (int, float)) else None
    if shape.get("type") == "Point":
        return shape["coordinates"][:2]
    rings = shape.get("rings") or [
        r for p in ([shape["coordinates"]] if shape["type"] == "Polygon" else shape["coordinates"]) for r in p
    ]
    best = (0, None)
    for ring in rings:
        (x0, y0), area, sx, sy = ring[0][:2], 0, 0, 0
        for (ax, ay, *_), (bx, by, *_) in zip(ring, ring[1:]):  # from the first corner, or the small numbers get lost
            cross = (ax - x0) * (by - y0) - (bx - x0) * (ay - y0)
            area, sx, sy = area + cross, sx + (ax + bx - 2 * x0) * cross, sy + (ay + by - 2 * y0) * cross
        if abs(area) > best[0]:
            best = (abs(area), [x0 + sx / area / 3, y0 + sy / area / 3])
    return best[1]


def columns_of(rule):
    """The columns a rule needs: one name, a list of names, or a text with {names} in it."""
    if isinstance(rule, list):
        return rule
    return re.findall(r"\{(\w+)", rule) if "{" in rule else [rule]


def text_of(row, rule):
    """The text a rule makes of a row."""
    said = {c: " ".join(str(row.get(c) if row.get(c) is not None else "").split()) for c in columns_of(rule)}
    return (
        rule.format(**said) if isinstance(rule, str) and "{" in rule else " ".join(filter(None, said.values()))
    ).strip()


def point_of(row, rule):
    """(lat, lon) of a row: two columns, one with a shape, or "" for the place the map server gives. None when it has none."""
    try:
        lon, lat = (
            [row[c] for c in reversed(rule)]
            if isinstance(rule, list)
            else row[rule]
            if rule == ""
            else middle(row[rule])
        )
        lat, lon = float(lat), float(lon)
    except (KeyError, TypeError, ValueError):
        return None
    return (lat, lon) if 15 < lat < 72 and -180 < lon < -60 else None


def read(t, folder, wanted, where="1=1", box=None):
    """Every row that fits as {column: value}, with its place under "" when it comes from a map server."""
    wanted = sorted({c for c in wanted if c})
    if t["kind"] == "arcgis":
        about = page_of(folder, t["address"], f="json")
        shape = {"esriGeometryPoint": "point", "esriGeometryPolygon": "outline"}.get(about.get("geometryType"), "none")
        if shape == "outline" and (about.get("advancedQueryCapabilities") or {}).get(
            "supportsReturningGeometryCentroid"
        ):
            shape = "middle"
        if "step" in t:
            return in_steps(folder, t, where, wanted, shape)
        ids = ids_in(folder, t, where, box)
        size = min(about.get("maxRecordCount") or 1000, 2000)
        factor, out = t.get("pages_at_once", 1), []
        for at in range(0, len(ids), size * factor):
            out += rows_of(folder, t["address"], ids[at : at + size * factor], wanted, shape, factor)
        return out
    out = []
    while True:
        if t["kind"] == "socrata":
            query = {"select": ",".join(wanted), "where": where, "order": ":id", "limit": PAGE, "offset": len(out)}
            page = page_of(folder, t["address"], **{f"${k}": v for k, v in query.items()})
        else:
            host, table = t["address"].rsplit("/", 1)
            names = ",".join(f'"{c}"' for c in wanted)
            sql = f'SELECT {names} FROM "{table}" WHERE {where} ORDER BY "_id" LIMIT {PAGE} OFFSET {len(out)}'
            page = page_of(folder, f"{host}/api/3/action/datastore_search_sql", sql=sql)["result"]["records"]
        out += page
        if not page or len(page) < PAGE and (t["kind"] == "socrata" or len(page) < 32_000):
            return out


def tidy_up():
    """Answers that are too old to be used again."""
    for path in glob.glob(f"{RAW}/*/*"):
        if time.time() - os.path.getmtime(path) > KEEP * 86400:
            os.remove(path)


def day_of(row, rule, pattern=None):
    """The date of a row: one column, or year and month. ArcGIS counts in milliseconds. None when it is not a date."""
    try:
        if isinstance(rule, list):
            year, month = (int(float(row[c])) for c in rule)
            return datetime.date(year, month, 1)
        value = row[rule]
        if isinstance(value, str) and re.fullmatch(r"-?\d{11,13}(\.0)?", value):
            value = float(value)
        if isinstance(value, (int, float)):
            return (datetime.datetime(1970, 1, 1) + datetime.timedelta(milliseconds=value)).date()
        return (
            datetime.datetime.strptime(value.strip(), pattern).date()
            if pattern
            else datetime.date.fromisoformat(value[:10])
        )
    except (KeyError, TypeError, ValueError, AttributeError, OverflowError):
        return None
