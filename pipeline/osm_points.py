"""Exact house numbers from OpenStreetMap: python -m pipeline.osm_points <county code> [folder]

For a county whose own list may not be used. Reads the map file that the county was built from and downloads nothing. A number on a
building is put in the middle of it. Few places have all numbers on the map, so the Census ranges stay in use for the rest.
Writes the same two files as openaddresses.py, and never over those of a county that publishes its own."""

import os
import sys

import osmium

from . import openaddresses as oa

MAP, WHOLE = "raw/us/counties", "raw/bulk/osm/us.osm.pbf"


def read(path):
    """(rows as (number, street, zip, lon, lat), the day of the map)."""
    rows = []
    wanted = osmium.filter.KeyFilter("addr:housenumber")
    for o in osmium.FileProcessor(path).with_locations().with_filter(wanted):
        number, street = o.tags["addr:housenumber"], o.tags.get("addr:street", "")
        if o.is_node():
            lon, lat = o.lon, o.lat
        elif o.is_way():
            ring = [(n.lon, n.lat) for n in o.nodes if n.location.valid()]
            if not ring:
                continue
            lon, lat = ((min(v) + max(v)) / 2 for v in zip(*ring))
        else:
            continue
        rows.append((number, street, o.tags.get("addr:postcode", ""), round(lon, 6), round(lat, 6)))
    return rows, day(path) or day(WHOLE)


def day(path):
    """The day a map file was true, "" when it does not say. A county cut out of the whole country has lost it."""
    if not os.path.exists(path):
        return ""
    return osmium.io.Reader(path).header().get("osmosis_replication_timestamp", "")[:10]


def county(code):
    there = f"{oa.OUT}/{code}.points.json.gz"
    if os.path.exists(there) and oa.load(there)["source"]["licence"] != "ODbL":
        sys.exit(f"{code} has exact numbers from {oa.load(there)['source']['name']} already")
    rows, when = read(f"{MAP}/{code}.osm.pbf")
    return oa.write(
        code,
        rows,
        {
            "name": "OpenStreetMap contributors",
            "url": "https://www.openstreetmap.org/copyright",
            "licence": "ODbL",
            "licence_url": "https://opendatacommons.org/licenses/odbl/1-0/",
            "edited": when,
        },
    )


if __name__ == "__main__":
    oa.OUT = sys.argv[2] if len(sys.argv) > 2 else oa.OUT
    os.makedirs(oa.OUT, exist_ok=True)
    county(sys.argv[1])
