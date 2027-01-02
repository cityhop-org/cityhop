"""Flood zones of one or more counties from FEMA itself, on a machine of GitHub: python data/fema.py 48201 ...

Only on the branch data/217-flood-build, which is never merged. One request after the other, with a pause between them, to the public map
server that FEMA offers for this (https://hazards.fema.gov, NFHL). If it refuses, this stops and says so: nothing is tried another way.
Writes out/<county>.flood.json.gz as pipeline/us_flood.py does, and out/report.json with what was asked, found and compared."""

import gzip
import json
import os
import random
import sys
import time
import urllib.error
import urllib.request

import numpy as np

sys.path.insert(0, os.getcwd())
from pipeline import facts, tiles, us_flood
from pipeline.geo import Projection
from pipeline.openaddresses import AGENT, ask

SERVER = "https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer"
ZONES = f"{SERVER}/28"
PANELS = f"{SERVER}/3"
PAUSE = 1.0
SPOTS = 300
COLUMNS = ("DFIRM_ID", "FLD_ZONE", "ZONE_SUBTY")


def first():
    """The first question, asked once. Anything but an answer ends the run."""
    try:
        with urllib.request.urlopen(urllib.request.Request(f"{SERVER}?f=json", headers=AGENT), timeout=60) as r:
            about = json.load(r)
    except (urllib.error.URLError, OSError, ValueError) as e:
        sys.exit(f"FEMA did not answer: {type(e).__name__} {e}. Stopped, nothing else was tried.")
    if "layers" not in about:
        sys.exit(f"FEMA answered something else: {str(about)[:300]}")
    print("FEMA answers.", "Terms on the server:", repr((about.get("copyrightText") or "")[:300]), flush=True)
    print("About:", facts.words(about.get("serviceDescription") or about.get("description") or "")[:900], flush=True)
    print("Layers:", [(x["id"], x["name"]) for x in about["layers"]], flush=True)
    return about


def fetch(where, folder):
    os.makedirs(folder, exist_ok=True)
    plan = f"{folder}/plan.json"
    if not os.path.exists(plan):
        ids = facts.numbers({"address": ZONES, "where": where}, ask(ZONES))
        with open(plan, "w") as f:
            json.dump(ids, f)
    with open(plan) as f:
        ids = json.load(f)
    print(len(ids), "shapes", flush=True)
    for n, start in enumerate(range(0, len(ids), us_flood.PAGE)):
        path = f"{folder}/{n:05}.json.gz"
        if not os.path.exists(path):
            time.sleep(PAUSE)
            some = ",".join(map(str, ids[start : start + us_flood.PAGE]))
            rows = ask(f"{ZONES}/query", objectIds=some, outFields=",".join(COLUMNS), outSR=4326, geometryPrecision=7)
            rows = [
                {
                    "map": r["attributes"]["DFIRM_ID"],
                    "zone": r["attributes"]["FLD_ZONE"],
                    "kind": r["attributes"]["ZONE_SUBTY"],
                    "rings": (r.get("geometry") or {}).get("rings"),
                }
                for r in rows["features"]
            ]
            tiles.write_json(path + ".part", rows)
            os.replace(path + ".part", path)
        with gzip.open(path) as f:
            yield from json.load(f)


def dates(code):
    """When the sheets of the paper map came into force: (oldest, newest, how many)."""
    rows = ask(f"{PANELS}/query", where=f"DFIRM_ID LIKE '{code}%'", outFields="EFF_DATE", returnGeometry="false")
    days = [time.gmtime(v / 1000) for r in rows["features"] if (v := r["attributes"]["EFF_DATE"]) and v > 0]
    days = [time.strftime("%Y-%m-%d", d) for d in days]
    return (min(days), max(days), len(days)) if days else None


def said(data, x, y):
    """What our file says about a spot, as web/src/risk-files.ts works it out."""
    found = []
    for kind, zone, at in data["zones"]:
        hit = False
        for n in at:
            p = np.cumsum(np.array(data["lines"][n]).reshape(-1, 2), 0)
            a, b = p[:-1], p[1:]
            c = (a[:, 1] > y) != (b[:, 1] > y)
            left = (b[c, 0] - a[c, 0]) * (y - a[c, 1]) / (b[c, 1] - a[c, 1]) + a[c, 0]
            hit ^= bool((x < left).sum() % 2)
        if hit:
            found.append([us_flood.KINDS[kind], zone])
    return found


def compare(data, projection, seed):
    """Asks FEMA for the zone at random spots, half of them within some 40 m of a line, and looks the same up in our file."""
    rng = random.Random(seed)
    spots = []
    lines = [np.cumsum(np.array(v).reshape(-1, 2), 0) for v in data["lines"]]
    low, high = np.concatenate(lines).min(0), np.concatenate(lines).max(0)
    for n in range(SPOTS):
        if n % 2:
            x, y = rng.choice(rng.choice(lines).tolist())
            spots.append((x + rng.gauss(0, 40), y + rng.gauss(0, 40)))
        else:
            spots.append((rng.uniform(low[0], high[0]), rng.uniform(low[1], high[1])))
    same, off, outside = 0, [], 0
    for x, y in spots:
        time.sleep(PAUSE)
        lat, lon = projection.to_latlon(x, y)
        rows = ask(
            f"{ZONES}/query",
            geometry=f"{lon:.7f},{lat:.7f}",
            geometryType="esriGeometryPoint",
            inSR=4326,
            spatialRel="esriSpatialRelIntersects",
            outFields=",".join(COLUMNS),
            returnGeometry="false",
        )["features"]
        if not rows or not all(r["attributes"]["DFIRM_ID"].startswith(data["code"]) for r in rows):
            outside += 1
            continue
        there = []
        for r in rows:
            k = us_flood.kind(r["attributes"]["FLD_ZONE"], r["attributes"]["ZONE_SUBTY"])
            if k:
                there.append([k, r["attributes"]["FLD_ZONE"] if k not in ("water", "unmapped") else ""])
        ours = said(data, x, y)
        if sorted(there) == sorted(ours):
            same += 1
            continue
        far = min(
            float(
                np.hypot(
                    *(
                        a
                        + np.clip(
                            ((np.array([x, y]) - a) * (b - a)).sum(1) / np.maximum(((b - a) ** 2).sum(1), 1e-9), 0, 1
                        )[:, None]
                        * (b - a)
                        - [x, y]
                    ).T
                ).min()
            )
            for p in lines
            for a, b in [(p[:-1].astype(float), p[1:].astype(float))]
        )
        off.append({"fema": there, "ours": ours, "metres from a line": round(far, 1)})
    return {"spots": SPOTS, "same": same, "in another county or none": outside, "different": off}


def main(codes):
    with open("data/origins.json") as f:
        origins = json.load(f)
    os.makedirs("out", exist_ok=True)
    report = {"asked": time.strftime("%Y-%m-%d %H:%M UTC", time.gmtime()), "counties": {}}
    first()
    for code in codes:
        start = time.time()
        shapes, maps, zones = [], set(), {}
        for row in fetch(f"DFIRM_ID LIKE '{code}%'", f"raw/fema/{code}"):
            maps.add(row["map"])
            k = us_flood.kind(row["zone"], row["kind"])
            key = f"{row['zone']} {row['kind'] or ''}".strip()
            zones[key] = zones.get(key, 0) + 1
            rings = [us_flood.snapped(np.array(r, float)) for r in row["rings"] or []]
            rings = [r for r in rings if len(r) > 3 and us_flood.surface(r) > us_flood.SPECK]
            if k and rings:
                shapes.append(((k, row["zone"].strip() if k not in ("water", "unmapped") else ""), rings))
        fetched = time.time() - start
        s = {
            "name": "FEMA National Flood Hazard Layer",
            "url": "https://www.fema.gov/flood-maps/national-flood-hazard-layer",
            "licence": "CC0",
            "licence_url": "https://catalog.data.gov/dataset/national-flood-hazard-layer-nfhl-9a87f",
            "published": time.strftime("%Y-%m-%d", time.gmtime()),
        }
        projection = Projection(*origins[code])
        data = us_flood.of(s, us_flood.state_of_map(code, maps), shapes, projection)
        size = tiles.write_json(f"out/{code}.flood.json.gz", data)
        entry = {
            "maps": sorted(maps),
            "mapped": data["mapped"],
            "zones": zones,
            "bytes": size,
            "lines": len(data["lines"]),
            "sheets in force": dates(code),
            "seconds to fetch": round(fetched),
            "raw bytes": sum(os.path.getsize(f"raw/fema/{code}/{p}") for p in os.listdir(f"raw/fema/{code}")),
        }
        print(code, json.dumps(entry), flush=True)
        if data["lines"]:
            entry["compared with FEMA"] = compare({**data, "code": code}, projection, code)
            print("compared:", json.dumps(entry["compared with FEMA"]), flush=True)
        report["counties"][code] = entry
        with open("out/report.json", "w") as f:
            json.dump(report, f, indent=1)


if __name__ == "__main__":
    main(sys.argv[1:])
