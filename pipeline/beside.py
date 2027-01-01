"""Which counties lie next to each county: python -m pipeline.beside

Writes web/beside.json.gz, {county code: [codes of the counties around it]}. The small map in us/<code>.around.json.gz draws those
counties but only has their names, in this same order, so the two together say which county is behind a line. See web/src/lines.ts.
Needs raw/us/counties.geojson.zip, as pipeline.around does. Run it again when the Census changes its counties, after that one."""

import gzip
import json

from . import borders, tiles
from .around import Counties

OUT = "web/beside.json.gz"


def beside(found):
    """The same counties in the same order as in the small map: those whose box touches this one's."""
    counties = Counties(found)
    return {code: [c for c in counties.near(counties.box[code]) if c != code] for code in sorted(found)}


# New York has a map of its own, made of Manhattan. Its small map draws the counties around it in an order of its own.
TOWN, ITS_COUNTY, ITS_MAP = "nyc", "36061", "public-data/nyc/minimap.json.gz"


def of_town(names, found, near):
    """The codes of these counties, by name."""
    codes = {found[c]["name"].removesuffix(" County"): c for c in near}
    return [codes[n] for n in names]


def main():
    found = borders.read(borders.COUNTIES, "NAMELSAD")
    made = beside(found)
    with gzip.open(ITS_MAP) as f:
        names = [c[0] for c in json.load(f)["counties"][1:]]
    made[TOWN] = of_town(names, found, made[ITS_COUNTY])
    print(f"{len(made)} places, {tiles.write_json(OUT, made)} bytes")


if __name__ == "__main__":
    main()
