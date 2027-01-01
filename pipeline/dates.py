"""How old each kind of data in a town is: python -m pipeline.dates

Reads "dates" in the town's config and writes dates.json.gz beside its map files. The date is that of the data itself, asked
from the source where it can be, not the day we downloaded it."""

import datetime
import gzip
import json
import os

from .layers import TOWNS
from .sources import download
from .tiles import write_json


def day(seconds):
    return datetime.datetime.fromtimestamp(seconds, datetime.UTC).date().isoformat()


def date_of(how, raw, data):
    """how: a date, or where to find one: osm, sales, prices, arcgis:<layer address>, socrata:<table>."""
    kind, _, where = how.partition(":")
    if kind == "osm":
        with open(f"{raw}/osm.json") as f:
            return json.load(f)["osm3s"]["timestamp_osm_base"][:10]
    if kind == "sales":
        with open(f"{raw}/sales.json") as f:
            return max(s["sale_date"] for s in json.load(f))[:10]
    if kind == "prices":
        with gzip.open(f"{data}/prices.json.gz") as f:
            return json.load(f)["month"]
    if kind == "arcgis":
        return day(json.loads(download(f"{where}?f=json"))["editingInfo"]["dataLastEditDate"] / 1000)
    if kind == "socrata":
        return day(json.loads(download(f"https://data.cityofnewyork.us/api/views/{where}.json"))["rowsUpdatedAt"])
    datetime.date.fromisoformat(how)
    return how


def main():
    for town, data in TOWNS.items():
        raw = "raw" if data == "web/data" else f"raw/{town}"
        if not os.path.exists(f"{raw}/osm.json"):
            continue
        with open(f"{os.path.dirname(__file__)}/towns/{town}.json") as f:
            wanted = json.load(f).get("dates", [])
        rows = [{"what": w["what"], "source": w["source"], "date": date_of(w["from"], raw, data)} for w in wanted]
        write_json(f"{data}/dates.json.gz", {"built": datetime.date.today().isoformat(), "rows": rows})
        print(f"{town}: " + ", ".join(f"{r['what']} {r['date']}" for r in rows))


if __name__ == "__main__":
    main()
