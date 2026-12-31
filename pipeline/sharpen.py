"""Download the sharp aerials (0.5 m per pixel) for every tile of a built town: python -m pipeline.sharpen

The server is slow, about 20 seconds a photo, so this is separate from the build. Stop and restart it freely:
photos already in raw/ are skipped, and the next build uses whatever is there."""
import json
import os
import sys
from concurrent.futures import ThreadPoolExecutor

from . import sources
from .geo import Projection


def main(town="pipeline/towns/dunwoody.json", raw="raw"):
    with open(town) as f:
        aerials = sources.Aerials(raw, Projection(*json.load(f)["origin"]))
    with open(f"{raw}/sizes.json") as f:
        keys = [tuple(map(int, key.split("_"))) for key in json.load(f)]
    missing = [key for key in keys if not aerials.has_sharp(*key)]
    failed = []

    def fetch(key):
        try:
            aerials.sharp_photo(*key)
        except Exception as error:
            failed.append((key, str(error)[:80]))
    with ThreadPoolExecutor(3) as pool:
        list(pool.map(fetch, missing))
    print(f"{len(missing) - len(failed)} downloaded, {len(failed)} failed {failed[:3]}")


if __name__ == "__main__":
    main(*sys.argv[1:])
