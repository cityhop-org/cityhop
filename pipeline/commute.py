"""What trips by car need to know of the whole US: python -m pipeline.commute

Writes web/commute.json.gz: the box around every county, so that a browser knows through which ones a trip may lead, and how much longer the
rush hour makes it in 55 metro areas. See docs/tile-format.md.

sources/rush.csv has those numbers. They are from the Urban Congestion Report of the Federal Highway Administration, which comes every three
months: "usual" is its travel time index and "bad" its planning time index, a day worse than 19 of 20. Each area has the counties that the
Census counts to it. To bring it up to date, copy the two columns from the newest report and change WHEN. Needs raw/us/counties.geojson.zip."""

import csv
import math

from . import borders, tiles

OUT, TABLE = "web/commute.json.gz", "sources/rush.csv"
WHEN, URL = "July to September 2026", "https://ops.fhwa.dot.gov/perf_measurement/ucr/"


def box(county):
    """[west, south, east, north] in hundredths of a degree, a little too large. None for the one that crosses the 180 degree line."""
    points = [p for polygon in county["polygons"] for p in polygon[0]]
    (west, south), (east, north) = (tuple(pick(c) for c in zip(*points)) for pick in (min, max))
    if east - west > 90:
        return None
    return [math.floor(west * 100), math.floor(south * 100), math.ceil(east * 100), math.ceil(north * 100)]


def rush(rows, known):
    """rows: {"area", "usual", "bad", "counties": "13089 13121"}. known: codes of all counties."""
    areas, counties = [], {}
    for n, row in enumerate(rows):
        usual, bad = float(row["usual"]), float(row["bad"])
        if not 1 <= usual <= bad < 9:
            raise ValueError(f"{row['area']}: {usual} and {bad} cannot be right")
        areas.append([row["area"], usual, bad])
        for code in row["counties"].split():
            if code not in known:
                raise ValueError(f"{row['area']}: there is no county {code}")
            counties[code] = n
    return {"when": WHEN, "url": URL, "areas": areas, "counties": dict(sorted(counties.items()))}


def main():
    found = borders.read(borders.COUNTIES, "NAMELSAD")
    with open(TABLE) as f:
        made = rush(csv.DictReader(f), found)
    boxes = {code: b for code in sorted(found) if (b := box(found[code]))}
    print(
        f"{len(boxes)} counties, {len(made['areas'])} areas, {tiles.write_json(OUT, {'boxes': boxes, 'rush': made})} bytes"
    )


if __name__ == "__main__":
    main()
