"""Which counties lie next to each county: python -m pipeline.beside

Writes web/beside.json.gz, {county code: [codes of the counties around it]}. The small map in us/<code>.around.json.gz draws those
counties but only has their names, in this same order, so the two together say which county is behind a line. See web/src/lines.ts.
Needs raw/us/counties.geojson.zip, as pipeline.around does. Run it again when the Census changes its counties, after that one."""

from . import borders, tiles
from .around import Counties

OUT = "web/beside.json.gz"


def beside(found):
    """The same counties in the same order as in the small map: those whose box touches this one's."""
    counties = Counties(found)
    return {code: [c for c in counties.near(counties.box[code]) if c != code] for code in sorted(found)}


if __name__ == "__main__":
    made = beside(borders.read(borders.COUNTIES, "NAMELSAD"))
    print(f"{len(made)} counties, {tiles.write_json(OUT, made)} bytes")
