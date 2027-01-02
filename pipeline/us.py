"""Build every county that has been cut and is not built yet: python -m pipeline.us [workers]

Runs beside pipeline.cut and waits for it. Each county gets a fresh process, so memory goes back to the system. Safe to stop and start: finished counties are skipped. Log: raw/us/log/built.jsonl

"again 10" builds counties once more where pipeline.relations found at least ten buildings they lack."""

import json
import os
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor

from . import records, relations

RAW, OUT = "raw/us", "us"
BUDGET = 60e6  # bytes of map files open at once. Reading one takes roughly 60 times its size in memory.
# A larger county, such as Los Angeles, is read in strips and counts as this much
LOG = f"{RAW}/log/built.jsonl"


def built(code):
    return os.path.exists(f"{OUT}/{code}.json.gz")


def build(code):
    r = subprocess.run([sys.executable, "-m", "pipeline.county", code], capture_output=True, text=True)
    line = (
        r.stdout.strip()
        if r.returncode == 0
        else json.dumps(
            {"code": code, "error": (r.stderr.strip().splitlines() or ["no message"])[-1][:300], "exit": r.returncode}
        )
    )
    with open(LOG, "a") as f:
        f.write(line + "\n")
    return r.returncode == 0


def ready():
    """Counties whose whole state has been cut."""
    states = {f[:2] for f in os.listdir(f"{RAW}/states") if f.endswith(".done")}
    return [f[:5] for f in sorted(os.listdir(f"{RAW}/counties")) if f.endswith(".osm.pbf") and f[:2] in states]


def again(least=10, workers=5):
    """Build the counties once more where relations.py found at least this many buildings since. Safe to stop and start."""
    code_of = lambda name: name[:5]
    found = {code_of(f): f"{relations.OUT}/{f}" for f in os.listdir(relations.OUT)}
    late = [
        c
        for c, path in found.items()
        if built(c)
        and os.path.getmtime(f"{OUT}/{c}.json.gz") < os.path.getmtime(path)
        and sum(1 for _ in open(path)) >= least
    ]
    print(len(late), "counties to build again", time.strftime("%H:%M"), flush=True)
    return main(workers, late)


def main(workers=5, codes=None):
    """Big and small counties side by side, so that the map files being read at once stay under BUDGET."""
    size = lambda c: min(BUDGET, os.path.getsize(f"{RAW}/counties/{c}.osm.pbf"))
    tried, running, failed = set(), {}, 0
    with ThreadPoolExecutor(workers) as pool:
        while True:
            for c in [c for c, job in running.items() if job.done()]:
                failed += not running.pop(c).result()
            all_cut = len([f for f in os.listdir(f"{RAW}/states") if f.endswith(".done")]) >= 51
            waiting = sorted(
                (
                    c
                    for c in (codes if codes is not None else ready())
                    if c not in tried and (codes is not None or not built(c))
                ),
                key=size,
                reverse=True,
            )
            for c in waiting:
                if len(running) < workers and (not running or sum(map(size, running)) + size(c) <= BUDGET):
                    tried.add(c)
                    running[c] = pool.submit(build, c)
            if (all_cut or codes is not None) and not waiting and not running:
                break
            time.sleep(1)
    print(
        "finished",
        len([f for f in os.listdir(OUT) if f.endswith(".pack") and not f.endswith(".photo.pack")]),
        "counties",
        time.strftime("%H:%M"),
    )
    return failed


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    from .gates import date_of

    with records.job("map", newest=lambda _: date_of("raw/bulk/osm/us.osm.pbf")) as done:
        if sys.argv[1:2] == ["again"]:
            done.missed(again(*map(int, sys.argv[2:])))
        else:
            done.missed(main(*map(int, sys.argv[1:])))
