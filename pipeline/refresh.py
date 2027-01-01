"""The monthly update: python -m pipeline.refresh   (run by .github/workflows/update.yml)

Builds New York again from today's sources, fetches the newest typical prices for every city, and puts the result in
public-data/. Stops with an error, changing nothing, when the new data looks wrong next to the old."""

import glob
import gzip
import json
import os
import shutil
import statistics
import sys

from . import build, dates, fetch, layers, prices, publish, records

NEW = "web/data/nyc"
OLD = "public-data/nyc"
# (measure, how far it may move in a month, as a share of the old number)
LIMITS = {
    "buildings": 0.15,
    "sales": 0.4,
    "middle sale price": 0.3,
    "trees": 0.3,
    "streets": 0.15,
    "middle home value": 0.15,
    "middle rent": 0.2,
}


def read(path):
    with gzip.open(path) as f:
        return json.load(f)


def measure(folder):
    """The numbers a person would look at first."""
    tiles = [read(p) for p in glob.glob(f"{folder}/*_*.json.gz")]
    sold = [s[2] for t in tiles for _, _, found in t.get("s", []) for s in found]
    typical = read(f"{folder}/prices.json.gz")["zips"].values()
    middle = lambda key: statistics.median([z[key] for z in typical if key in z] or [0])
    return {
        "buildings": sum(len(t["b"]) for t in tiles),
        "sales": len(sold),
        "middle sale price": statistics.median(sold or [0]),
        "trees": sum(len(t["t"]) for t in tiles) // 2,
        "streets": len(read(f"{folder}/index.json.gz")["streets"]),
        "middle home value": middle("value"),
        "middle rent": middle("rent"),
    }


def problems(old, new):
    """What moved more than it should in a month, in words."""
    return [
        f"{k}: {old[k]:,.0f} before, {new[k]:,.0f} now"
        for k, limit in LIMITS.items()
        if abs(new[k] - old[k]) > limit * max(old[k], 1)
    ]


def summary(old, new, rows):
    lines = ["| | Before | Now |", "|---|---|---|"] + [
        f"| {k.capitalize()} | {old[k]:,.0f} | {new[k]:,.0f} |" for k in LIMITS
    ]
    return "\n".join(
        [
            "New York",
            "",
            *lines,
            "",
            "| Data | Last updated |",
            "|---|---|",
            *(f"| {r['what']} | {r['date']} |" for r in rows),
        ]
    )


def newest_sale(_):
    """New York's sales come out each month, so their date shows first that something stopped. The map is always of today."""
    return next(r["date"] for r in read(f"{OLD}/dates.json.gz")["rows"] if "sales" in r["what"])


def main(report):
    with open("pipeline/towns/nyc.json") as f:
        town = json.load(f)
    build.build(town, "raw/nyc", NEW, {"buildings": {}, "props": []})
    prices.main("pipeline/towns/nyc.json", "raw/nyc", NEW)
    fetch.main([])
    layers.main()
    dates.main()
    old, new = measure(OLD), measure(NEW)
    wrong = problems(old, new)
    rows = read(f"{NEW}/dates.json.gz")["rows"]
    with open(report, "w") as f:
        f.write(summary(old, new, rows) + "\n")
    print(summary(old, new, rows))
    if wrong:
        raise records.Refused(
            records.LOOKS_WRONG, "This does not look right, so nothing was changed:\n" + "\n".join(wrong)
        )
    for name in ("water", "near"):  # made on their own, from sources too large to fetch each month
        if os.path.exists(f"{OLD}/{name}.json.gz") and not os.path.exists(f"{NEW}/{name}.json.gz"):
            shutil.copy(f"{OLD}/{name}.json.gz", NEW)
    shutil.rmtree(OLD)
    publish.copy_town(NEW, OLD)


if __name__ == "__main__":
    os.makedirs("raw/nyc", exist_ok=True)
    with records.job("new-york", newest=newest_sale):
        main(sys.argv[1] if len(sys.argv) > 1 else "raw/update.md")
