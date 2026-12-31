"""Build every county that has been cut and is not built yet: python -m pipeline.us [workers]

Runs beside pipeline.cut and waits for it. Each county gets a fresh process, so memory goes back to the system. Large
counties run alone at the end. Safe to stop and start: finished counties are skipped. Log: raw/us/log/built.jsonl"""
import json
import os
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor

RAW, OUT = "raw/us", "us"
LARGE = 45e6        # bytes of map file; a county this size needs many GB while it is built
LOG = f"{RAW}/log/built.jsonl"


def built(code):
    return os.path.exists(f"{OUT}/{code}.json.gz")


def build(code):
    r = subprocess.run([sys.executable, "-m", "pipeline.county", code], capture_output=True, text=True)
    line = r.stdout.strip() if r.returncode == 0 else json.dumps({"code": code, "error": (r.stderr.strip().splitlines() or ["no message"])[-1][:300], "exit": r.returncode})
    with open(LOG, "a") as f:
        f.write(line + "\n")


def ready():
    """Counties whose whole state has been cut."""
    states = {f[:2] for f in os.listdir(f"{RAW}/states") if f.endswith(".done")}
    return [f[:5] for f in sorted(os.listdir(f"{RAW}/counties")) if f.endswith(".osm.pbf") and f[:2] in states]


def main(workers=5):
    tried, large = set(), set()
    size = lambda c: os.path.getsize(f"{RAW}/counties/{c}.osm.pbf")
    with ThreadPoolExecutor(workers) as pool:
        while True:
            everything = len([f for f in os.listdir(f"{RAW}/states") if f.endswith(".done")]) >= 51
            new = [c for c in ready() if c not in tried and not built(c)]
            large |= {c for c in new if size(c) > LARGE}
            batch = [c for c in new if c not in large]
            tried |= set(new)
            list(pool.map(build, sorted(batch, key=size, reverse=True)))
            if everything and not batch:
                break
            if not batch:
                time.sleep(20)
    for c in sorted(large, key=size):
        build(c)
    print("finished", len([f for f in os.listdir(OUT) if f.endswith(".pack")]), "counties", time.strftime("%H:%M"))


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    main(*map(int, sys.argv[1:]))
