"""Typical home values and rents, free: python -m pipeline.prices

By zip code from Zillow Research (monthly, free for public use with credit), and by neighbourhood from the Census
American Community Survey (five-year averages). These are typical figures for an area, not prices of actual homes."""

import csv
import io
import json
import sys

from . import sources, tiles
from .geo import Projection
from .minimap import line

ZILLOW = "https://files.zillowstatic.com/research/public_csvs/"
FILES = {
    "value": "zhvi/Zip_zhvi_uc_sfrcondo_tier_0.33_0.67_sm_sa_month.csv",
    "rent": "zori/Zip_zori_uc_sfrcondomfr_sm_month.csv",
}
CENSUS = "https://www2.census.gov/programs-surveys/acs/summary_file/{y}/table-based-SF/data/5YRData/acsdt5y{y}-{t}.dat"
YEAR = 2024


def latest_by_zip(text, zips):
    """{zip: newest number} and its month, from a Zillow file with one column per month."""
    rows = csv.reader(io.StringIO(text))
    head = next(rows)
    at = head.index("RegionName")
    return {r[at]: round(float(r[-1])) for r in rows if r[at] in zips and r[-1]}, head[-1]


def by_area(text, prefixes):
    """{block group id: dollars} from a Census table, for the states whose codes are in prefixes. Negative numbers mean the Census has no figure."""
    out = {}
    for row in text.splitlines()[1:]:
        place, value, *_ = row.split("|")
        if place.startswith("1500000US") and place[9:11] in prefixes and float(value or -1) > 0:
            out[place[9:]] = int(float(value))
    return out


def areas(features, values, rents, projection):
    """[value or None, rent or None, rings] for each block group with a figure."""
    out = []
    for f in features:
        key = f["attributes"]["GEOID"]
        if key in values or key in rents:
            rings = [[projection.to_local(lat, lon) for lon, lat in ring] for ring in f["geometry"]["rings"]]
            out.append([values.get(key), rents.get(key), [line(r) for r in rings]])
    return out


def main(town="local/town.json", raw="raw", out="web/data"):
    with open(town) as f:
        town = json.load(f)
    projection = Projection(*town["origin"])
    elements = sources.fetch_json(f"{raw}/osm.json", "elements", "")
    zips = {
        str(f["attributes"].get("ZCTA5") or f["attributes"].get("BASENAME"))
        for f in sources.zip_features(raw, elements, town.get("box"))
    }
    result, months = {z: {} for z in sorted(zips)}, []
    for name, path in FILES.items():
        found, month = latest_by_zip(sources.download(ZILLOW + path, timeout=180).decode(), zips)
        months.append(month)
        for z, number in found.items():
            result[z][name] = number
    south, west, north, east = sources.extent(elements, town.get("box"))
    groups = sources.census(
        raw,
        "block_groups",
        "Tracts_Blocks/MapServer/1",
        (west, south, east, north),
        "esriGeometryEnvelope",
        0.0001,
        "GEOID",
    )
    groups = [
        g for g in groups if g["attributes"]["GEOID"].startswith(town.get("county", ""))
    ]  # a box also holds the neighbours
    states = {g["attributes"]["GEOID"][:2] for g in groups}  # New York's box touches New Jersey
    value, rent = (
        by_area(sources.download(CENSUS.format(y=YEAR, t=t), timeout=120).decode(), states)
        for t in ("b25077", "b25064")
    )
    data = {
        "zips": {z: v for z, v in result.items() if v},
        "month": min(months)[:7],
        "years": f"{YEAR - 4} to {YEAR}",
        "areas": areas(groups, value, rent, projection),
    }
    size = tiles.write_json(f"{out}/prices.json.gz", data)
    print(f"{len(result)} zips to {data['month']}, {len(data['areas'])} neighbourhoods, {size / 1e3:.0f} KB")


if __name__ == "__main__":
    main(*sys.argv[1:])
