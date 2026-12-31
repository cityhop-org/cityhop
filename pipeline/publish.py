"""The map files anyone may see: python -m pipeline.publish [--out public-data]

Copies only the data files named in site.py, so a new private file can never slip out by itself.
Left out: listings and the private start point, and county home records (values, beds, year, address, wall type) until the
county confirms how they may be reused."""
import argparse
import gzip
import json
import os
import shutil

from .destinations import destinations
from .site import PHOTO, PRIVATE_KEYS, SHARED, TILE
from .tiles import write_json


def read(path):
    with gzip.open(path) as f:
        return json.load(f)


def copy_town(source, out):
    os.makedirs(out, exist_ok=True)
    tiles = []
    for name in sorted(os.listdir(source)):
        if TILE.match(name):
            tile = {k: v for k, v in read(f"{source}/{name}").items() if k not in PRIVATE_KEYS}
            write_json(f"{out}/{name}", tile)
            tiles.append((tuple(map(int, name.split(".")[0].split("_"))), tile))
        elif PHOTO.match(name) or name in SHARED:
            shutil.copyfile(f"{source}/{name}", f"{out}/{name}")
    write_json(f"{out}/destinations.json.gz", destinations(tiles))      # places and streets, no home addresses


def publish(data, out, towns=("", "nyc")):
    if os.path.exists(out):
        shutil.rmtree(out)
    for town in towns:      # the first town sits in the folder itself, the others in folders inside it
        copy_town(f"{data}/{town}".rstrip("/"), f"{out}/{town}".rstrip("/"))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", default="public-data")
    publish("web/data", parser.parse_args().out)
