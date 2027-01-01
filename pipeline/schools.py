"""Public schools in Manhattan with the city's own results: python -m pipeline.schools <github name>

Writes layers/nyc/schools.json. Only whole-school figures are asked for, never results by race, sex or disability."""

import json
import sys

from .sources import new_york

RESULTS = "dnpx-dfnc"  # School Quality Reports
PLACES = "wg9x-4ke6"  # school locations, the last list that has coordinates
METRICS = {"rating_mean_ela_all": "reading", "rating_mean_mth_all": "math", "grad_pct_4_all": "grad"}


def describe(found):
    """'Reading 3.7, math 3.7 of 4.5' or 'Graduation 99%', whichever the school has."""
    parts = []
    if "reading" in found and "math" in found:
        parts.append(f"Reading {found['reading']:.1f}, math {found['math']:.1f} of 4.5")
    if "grad" in found:
        parts.append(f"Graduation {found['grad'] * 100:.0f}%")
    return ", ".join(parts)


def join(places, results):
    """Records for schools that have both a place and a result."""
    found = {}
    for r in results:
        if r.get("metric_value") is not None:
            found.setdefault(r["dbn"], {"name": r["school_name"]})[METRICS[r["metric_variable_name"]]] = float(
                r["metric_value"]
            )
    out = []
    for p in places:
        school = found.get(p["system_code"].strip())
        text = describe(school) if school else ""
        if text:
            out.append(
                {
                    "lat": float(p["latitude"]),
                    "lon": float(p["longitude"]),
                    "name": " ".join(school["name"].split()),
                    "value": text,
                }
            )
    return sorted(out, key=lambda r: r["name"])


def main(who):
    south, west, north, east = json.load(open("pipeline/towns/nyc.json"))["box"]
    places = new_york(
        "raw/nyc",
        "school_places",
        PLACES,
        f"latitude between '{south}' and '{north}' and longitude between '{east}' and '{west}'",
        "system_code,latitude,longitude",
    )
    places = [
        p for p in places if p["system_code"].strip()[2:3] == "M"
    ]  # M is Manhattan; the box also holds its neighbours
    codes = ",".join(f"'{p['system_code'].strip()}'" for p in places)
    metrics = ",".join(f"'{m}'" for m in METRICS)
    results = new_york(
        "raw/nyc",
        "school_results",
        RESULTS,
        f"report_year=2025 and metric_variable_name in({metrics}) and dbn in({codes})",
        "dbn,school_name,metric_variable_name,metric_value",
    )
    records = join(places, results)
    with open("layers/nyc/schools.json", "w") as f:
        json.dump(
            {
                "name": "School results",
                "about": "The city's 2025 report. Reading and math are the average state test level, from 1 to 4.5. High schools show the share who graduate in four years. Locations are from the 2019-20 list. One number never tells the whole story of a school.",
                "source": "NYC Open Data, School Quality Reports",
                "url": f"https://data.cityofnewyork.us/d/{RESULTS}",
                "license": "NYC Open Data terms of use",
                "share": True,
                "updated": "2026-04-09",
                "updated_by": who,
                "records": records,
            },
            f,
            indent=1,
            ensure_ascii=False,
        )
        f.write("\n")
    print(f"{len(records)} of {len(places)} school sites have results")


if __name__ == "__main__":
    main(sys.argv[1])
