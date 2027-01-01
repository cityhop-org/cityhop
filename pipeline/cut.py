"""Cut one map file of the whole US into a file per county: python -m pipeline.cut

Needs osmium-tool, raw/bulk/osm/us.osm.pbf and the two Census border files in raw/us/. Goes by way of states, because osmium
keeps a list of every kept point for each piece: 3,000 at once would need far more memory than any laptop has.
Finished steps are skipped, so it can be stopped and started again."""

import json
import os
import subprocess
import time

from . import borders

RAW = "raw/us"
KEEP = (
    "w/building w/highway w/natural w/landuse w/leisure w/amenity w/waterway=riverbank "
    "n/natural=tree n/shop n/amenity n/office"
).split()
AT_ONCE = 3  # states in one pass over the big file. Each needs 1 to 2 GB of memory
COUNTIES_AT_ONCE = (
    25  # in one pass over a state. Each needs 0.2 GB: a bit for every way number there is, up to 1.5 billion
)


def run(*command):
    subprocess.run(["osmium", *command, "--no-progress", "-O"], check=True)


def say(*words):
    print(time.strftime("%H:%M:%S"), *words, flush=True)


def extract(source, pieces, folder, name):
    """pieces: {file name: polygons}. Cut all of them out of source in one pass."""
    with open(f"{RAW}/{name}.json", "w") as f:
        json.dump(
            {
                "directory": os.path.abspath(folder),
                "extracts": [{"output": k, "multipolygon": v} for k, v in pieces.items()],
            },
            f,
        )
    run("extract", "-s", "complete_ways", "-c", f"{RAW}/{name}.json", source)


def main():
    for folder in ("pbf", "states", "counties"):
        os.makedirs(f"{RAW}/{folder}", exist_ok=True)
    small = f"{RAW}/pbf/us.osm.pbf"
    if not os.path.exists(small):
        run("tags-filter", "-o", f"{RAW}/pbf/part.osm.pbf", "raw/bulk/osm/us.osm.pbf", *KEEP)
        os.replace(f"{RAW}/pbf/part.osm.pbf", small)
        say("kept", round(os.path.getsize(small) / 1e9, 1), "GB")
    counties = borders.read(borders.COUNTIES, "NAMELSAD")
    with open(f"{RAW}/counties.json", "w") as f:
        json.dump(counties, f)
    states = borders.read(borders.STATES, "NAME")
    left = [s for s in sorted(states) if not os.path.exists(f"{RAW}/states/{s}.done")]
    for n in range(0, len(left), AT_ONCE):
        group = left[n : n + AT_ONCE]
        need = [s for s in group if not os.path.exists(f"{RAW}/states/{s}.osm.pbf")]
        if need:
            extract(small, {f"{s}.part.osm.pbf": states[s]["polygons"] for s in need}, f"{RAW}/states", "cut_states")
            for s in need:
                os.replace(f"{RAW}/states/{s}.part.osm.pbf", f"{RAW}/states/{s}.osm.pbf")
            say("states out:", *(states[s]["state"] for s in need))
        for s in group:
            # Small numbers for the points keep osmium's lists of them short. Ways and relations keep the map's own ids, so that
            # a building has the same id each time the map is cut. See docs/world.md.
            run("renumber", "-t", "node", "-o", f"{RAW}/states/compact.osm.pbf", f"{RAW}/states/{s}.osm.pbf")
            mine = [c for c in counties if c.startswith(s)]
            for k in range(0, len(mine), COUNTIES_AT_ONCE):
                some = {f"{c}.osm.pbf": counties[c]["polygons"] for c in mine[k : k + COUNTIES_AT_ONCE]}
                extract(f"{RAW}/states/compact.osm.pbf", some, f"{RAW}/counties", "cut_counties")
            open(f"{RAW}/states/{s}.done", "w").close()
            os.remove(f"{RAW}/states/{s}.osm.pbf")
            say(states[s]["name"], len(mine), "counties")
    say("all cut:", len(os.listdir(f"{RAW}/counties")), "counties")


if __name__ == "__main__":
    main()
