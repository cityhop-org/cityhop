"""Exact house numbers for every county of a state at once: python -m pipeline.whole_states pipeline/points/tx.json [folder]

A state's list is too large to hold in memory, so it goes through the disk: the rows come in pages, each row goes to the county it
lies in, and then the counties are made one after another. Only number, street, zip and place are ever written down. A map server
is asked for just those columns. From a file with every column, gdb.py reads just those, and the file itself is never saved.

The files go into the folder, or into us/. The pages of a map server are kept in raw/us/openaddresses/<state>/, so a stopped run goes on."""

import collections
import json
import os
import shutil
import sys
import time
import urllib.request

import numpy as np

from . import gdb, records, sources, tiles
from . import openaddresses as oa
from .around import inside


def words(page):
    """Everything a page says under a name such as license or licenseId, in one text."""
    if isinstance(page, list):
        return " ".join(filter(None, map(words, page)))
    if not isinstance(page, dict):
        return ""
    flat = lambda v: " ".join(map(flat, v.values())) if isinstance(v, dict) else v if isinstance(v, str) else ""
    return " ".join(filter(None, (flat(v) if "licen" in k.lower() else words(v) for k, v in page.items())))


def pages(layer, folder):
    """Rows (number, street, zip, lon, lat) from a map server, as lists. Asked for by ranges of row numbers."""
    os.makedirs(folder, exist_ok=True)
    kept, conform = f"{folder}/about.json", layer["conform"]
    if os.path.exists(kept):
        with open(kept) as f:
            about = json.load(f)
    else:
        found = oa.ask(layer["data"])
        number = next(f["name"] for f in found["fields"] if f["type"] == "esriFieldTypeOID")
        ends = [{"statisticType": k, "onStatisticField": number, "outStatisticFieldName": k} for k in ("min", "max")]
        answer = oa.ask(f"{layer['data']}/query", where="1=1", outStatistics=json.dumps(ends))
        ends = {k.lower(): v for k, v in answer["features"][0]["attributes"].items()}
        about = {
            "columns": oa.needed(conform, [f["name"] for f in found["fields"]]),
            "id": number,
            "page": min(found.get("maxRecordCount") or 1000, 2000),
            "first": int(ends["min"]),
            "last": int(ends["max"]),
            "edited": (found.get("editingInfo") or {}).get("dataLastEditDate"),
        }
        with open(kept, "w") as f:
            json.dump(about, f)
    starts, began, asked = range(about["first"], about["last"] + 1, about["page"]), time.time(), 0
    for n, at in enumerate(starts):
        path = f"{folder}/{n:05}.json.gz"
        if os.path.exists(path):
            yield oa.load(path)
            continue
        time.sleep(oa.PAUSE)
        answer = oa.ask(
            f"{layer['data']}/query",
            where=f"{about['id']}>={at} AND {about['id']}<{at + about['page']}",
            outFields=",".join(about["columns"]),
            outSR=4326,
            geometryPrecision=6,
        )
        if answer.get("exceededTransferLimit"):
            raise RuntimeError(f"{layer['data']} gives fewer rows at once than it says")
        page = [
            row(f["attributes"], conform, f["geometry"]["x"], f["geometry"]["y"])
            for f in answer["features"]
            if oa.usable(f)
        ]
        tiles.write_json(f"{path}.part", page)
        os.replace(f"{path}.part", path)
        yield page
        asked += 1
        if asked % 100 == 0:
            left = (len(starts) - n) * (time.time() - began) / asked / 60
            print(f"page {n + 1} of {len(starts)}, {left:.0f} minutes left", file=sys.stderr, flush=True)


def row(facts, conform, lon, lat):
    facts = {k.lower(): v for k, v in facts.items()}
    return [*(oa.column(facts, conform.get(k)) for k in ("number", "street", "postcode")), lon, lat]


def streamed(layer, size=20000):
    """The same from a zipped geodatabase, straight from the server and never saved."""
    conform = layer["conform"]
    want = list(dict.fromkeys(c for part in ("number", "street", "postcode") for c in oa.columns(conform.get(part))))
    oa.needed(conform, want)  # stops at a column that may be about people
    found, remote = gdb.table(layer["data"], want, oa.AGENT)
    page = []
    for facts in found:
        if "x" in facts:
            page.append(row(facts, conform, round(facts["x"], 6), round(facts["y"], 6)))
        if len(page) == size:
            yield page
            page = []
    yield page
    oa.came["bytes"] += remote.got


def split(found, borders, folder):
    """Each row into the file of the county it lies in. Returns {county: rows}, with "" for those that lie in none."""
    rings = {c: [np.array(r) for polygon in v["polygons"] for r in polygon] for c, v in borders.items()}
    boxes = {c: (np.concatenate(r).min(0), np.concatenate(r).max(0)) for c, r in rings.items()}
    count = collections.Counter()
    shutil.rmtree(folder, ignore_errors=True)
    os.makedirs(folder)
    for page in found:
        if not page:
            continue
        points = np.array([r[3:] for r in page], float)
        where = np.full(len(page), "", "U5")
        for code, (low, high) in boxes.items():
            near = np.flatnonzero((where == "") & (points >= low).all(1) & (points <= high).all(1))
            for at in range(0, len(near), 2000):
                some = near[at : at + 2000]
                where[some[inside(points[some], rings[code])]] = code
        for code in np.unique(where):
            mine = np.flatnonzero(where == code)
            count[str(code)] += len(mine)
            if code:
                with open(f"{folder}/{code}.jsonl", "a") as f:
                    f.writelines(json.dumps(page[n], ensure_ascii=False) + "\n" for n in mine)
    return count


def edited(layer, folder, page):
    """The day the points last changed: as the server said when its pages were fetched, or the publisher's page, or else the settings.
    page: what is behind "terms"."""
    day = lambda ms: time.strftime("%Y-%m-%d", time.gmtime(ms / 1000))
    if os.path.exists(f"{folder}/about.json"):
        with open(f"{folder}/about.json") as f:
            if at := json.load(f).get("edited"):
                return day(at)
        if records.is_date(page.get("publication_date")):
            return page["publication_date"]
        if isinstance(page.get("modified"), int):
            return day(page["modified"])
    return layer["edited"]


def scheduled(codes, part, now):
    """For pipeline/jobs.py."""
    state(f"pipeline/points/{part}.json")


def state(path):
    """Writes the two files of every county of a state."""
    with open("raw/us/counties.json") as f:
        borders = json.load(f)
    coverage, found = oa.layers(path)
    short, layer = coverage["state"].upper(), found[0]
    kind, link = oa.licence(layer)
    if not kind:
        sys.exit(f"{path}: {link}")
    page = json.loads(sources.download(urllib.request.Request(layer["terms"], headers=oa.AGENT)))
    said = words(page).replace("_", " ")
    if oa.REFUSED.search(said) or not oa.confirmed({"terms": said}):
        raise records.Refused(
            records.LICENCE,
            f"{path}: the publisher's own page names no licence that allows sharing. It says: {said[:400]}",
        )
    print(f"The publisher's page says: {said}", flush=True)
    mine, folder = {c: v for c, v in borders.items() if v["state"] == short}, f"{oa.RAW}/{short.lower()}"
    rows = streamed(layer) if layer["conform"].get("format") == "gdb" else pages(layer, folder)
    count = split(rows, mine, f"{folder}/counties")
    changed = edited(layer, folder, page if isinstance(page, dict) else {})
    print(f"{sum(count.values())} rows, {count['']} of them in no county of the state", flush=True)
    for code in sorted(c for c in count if c):
        name = f"{folder}/counties/{code}.jsonl"
        with open(name) as f:
            oa.write(code, [json.loads(line) for line in f], oa.source_of(layer, kind, link, changed, mine[code]))
        os.remove(name)
    os.rmdir(f"{folder}/counties")


if __name__ == "__main__":
    oa.OUT = sys.argv[2] if len(sys.argv) > 2 else oa.OUT
    os.makedirs(oa.OUT, exist_ok=True)
    state(sys.argv[1])
