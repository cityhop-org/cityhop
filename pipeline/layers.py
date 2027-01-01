"""Extra data anyone can add as one file: python -m pipeline.layers

layers/<town>/<name>.json describes itself (where it is from, whether it may be shared, when it was updated and by whom)
and lists its places. All layers of a town become one layers.json.gz, which the viewer reads. See docs/how-it-works.md."""

import datetime
import json
import os

from .geo import Projection
from .tiles import write_json

TEXT = ("name", "about", "source", "url", "license", "updated", "updated_by")
TOWNS = {"nyc": "web/data/nyc"}


def check(layer, path="layer"):
    """Raise when a layer is missing something riders or the licence need."""
    for key in TEXT:
        if not isinstance(layer.get(key), str) or not layer[key].strip():
            raise ValueError(f"{path}: {key!r} is missing")
    datetime.date.fromisoformat(layer["updated"])
    if not layer["url"].startswith("https://"):
        raise ValueError(f"{path}: url must start with https://")
    if layer.get("share") is not True:
        raise ValueError(f"{path}: 'share' must be true, meaning the licence lets anyone reuse it")
    if not layer.get("records"):
        raise ValueError(f"{path}: no records")
    for r in layer["records"]:
        if not (
            -90 <= r["lat"] <= 90 and -180 <= r["lon"] <= 180 and r["name"].strip() and isinstance(r["value"], str)
        ):
            raise ValueError(f"{path}: bad record {r}")


def compile_town(folder, projection):
    out = []
    for name in sorted(os.listdir(folder)) if os.path.isdir(folder) else []:
        if not name.endswith(".json"):
            continue
        with open(f"{folder}/{name}") as f:
            layer = json.load(f)
        check(layer, f"{folder}/{name}")
        points = [(projection.to_local(r["lat"], r["lon"]), r) for r in layer["records"]]
        out.append(
            {
                "id": name[:-5],
                **{k: layer[k] for k in TEXT},
                "share": True,
                "on": layer.get("on", True) is not False,
                "records": [[round(x), round(y), r["name"], r["value"]] for (x, y), r in points],
            }
        )
    return out


def main():
    for town, data in TOWNS.items():
        if not os.path.isdir(data):
            continue
        with open(f"{os.path.dirname(__file__)}/towns/{town}.json") as f:
            layers = compile_town(f"layers/{town}", Projection(*json.load(f)["origin"]))
        write_json(f"{data}/layers.json.gz", layers)
        print(f"{town}: " + (", ".join(f"{x['name']} ({len(x['records'])})" for x in layers) or "no layers"))


if __name__ == "__main__":
    main()
