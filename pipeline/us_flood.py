"""Flood zones of FEMA's National Flood Hazard Layer: python -m pipeline.us_flood [source ...] [--out us]   (none: every source)

sources/flood/<name>.json names who hands out the layer, its terms, and how old it is. Each run asks whether the terms and the date are still
the same. Writes <out>/<code>.flood.json.gz for each county of that source, see docs/tile-format.md and docs/flood-and-fire.md. A county
that is not on the digital map gets a file too, which says so: "not mapped" is never "no risk". Downloads stay in raw/us/flood/, page by page,
so a stopped run goes on where it was.

Zones that touch share their border. It is in the file once, as a line, and each kind of zone lists the lines around it. Where two zones of
the same kind meet there is no line. Lines are made simpler by at most ERROR metres, for both sides at once."""

import argparse
import collections
import glob
import gzip
import json
import os
import re
import sys
import time

import numpy as np

from . import borders, facts, records, tiles
from .geo import Projection
from .openaddresses import ask
from .us_districts import DEGREE, corners, simpler, surface

RAW, US, SOURCES = "raw/us/flood", "us", "sources/flood"
NEED = {"name", "url", "licence", "licence_url", "says", "published", "dated", "states", "address", "item", "columns", "added_by"}  # fmt: skip
ERROR = 10  # metres. FEMA draws on a base map that may be off by 38 feet, so a finer line would promise too much
SPECK = 400  # square metres: smaller than the land of most homes
PAGE = 200  # shapes in one request
HIGH = re.compile(r"A|AE|A1?\d|A[1-3]\d|AH|AO|AR|A99|V|VE|V[1-3]?\d")
# What a file may say about a place. The words for people are in web/src/flood.ts.
KINDS = ("coast", "high", "floodway", "moderate", "levee", "unknown", "water", "unmapped")


def check(s, path="source"):
    """Refuse a source whose terms or date are not written down."""
    if missing := NEED - set(s):
        raise ValueError(f"{path}: missing {', '.join(sorted(missing))}")
    if s["licence"] not in facts.LICENCES or not s["licence_url"].startswith("https://") or not s["says"].strip():
        raise ValueError(f"{path}: needs a licence that lets anyone reuse it, a link to it, and the source's own words")
    if not re.fullmatch(r"20\d\d-\d\d-\d\d", s["published"]):
        raise ValueError(f"{path}: published must be a day, such as 2026-07-18")


def kind(zone, more):
    """Which of KINDS a zone of FEMA is, None for zone X without more: the map calls it an area of minimal flood hazard."""
    zone, more = (str(v or "").strip().upper() for v in (zone, more))
    if re.fullmatch(r"V|VE|V\d+", zone):
        return "coast"
    if HIGH.fullmatch(zone):
        return "floodway" if "FLOODWAY" in more else "high"
    if zone == "D":
        return "unknown"
    if zone == "OPEN WATER":
        return "water"
    if zone in ("NP", "AREA NOT INCLUDED", ""):
        return "unmapped"
    if zone == "B" or zone == "X" and ("0.2 PCT" in more or "1 PCT" in more):
        return "moderate"
    if zone == "X" and "LEVEE" in more:
        return "levee"
    if zone == "C" or zone == "X" and more in ("", "AREA OF MINIMAL FLOOD HAZARD"):
        return None
    raise ValueError(f"a zone nobody has looked at yet: {zone!r} {more!r}")


def fetch(s, folder):
    """Every shape of a source, page by page: [{map, zone, kind, rings}]."""
    os.makedirs(folder, exist_ok=True)
    plan = f"{folder}/plan.json"
    if not os.path.exists(plan):
        item = ask(f"https://www.arcgis.com/sharing/rest/content/items/{s['item']}")
        said = facts.words(f"{item.get('licenseInfo') or ''} {item.get('description') or ''}")
        for words in (s["says"], s["dated"]):
            if words.lower() not in re.sub(r"\s+", " ", said).lower():
                raise RuntimeError(f"{s['name']}: the source no longer says {words!r}")
        ids = facts.numbers(s, ask(s["address"]))
        with open(plan + ".part", "w") as f:
            json.dump(ids, f)
        os.replace(plan + ".part", plan)
    with open(plan) as f:
        ids = json.load(f)
    names = s["columns"]
    for n, start in enumerate(range(0, len(ids), PAGE)):
        path = f"{folder}/{n:05}.json.gz"
        if not os.path.exists(path):
            time.sleep(facts.PAUSE)
            some = ",".join(map(str, ids[start : start + PAGE]))
            # Every point, or neighbours would no longer share their border.
            rows = ask(
                f"{s['address']}/query",
                objectIds=some,
                outFields=",".join(names.values()),
                outSR=4326,
                geometryPrecision=7,
            )
            rows = [
                {
                    **{k: f["attributes"].get(c) for k, c in names.items()},
                    "rings": (f.get("geometry") or {}).get("rings"),
                }
                for f in rows["features"]
            ]
            tiles.write_json(path + ".part", rows)
            os.replace(path + ".part", path)
            if n % 20 == 0:
                print(f"{start + PAGE} of {len(ids)} shapes", flush=True)
        with gzip.open(path) as f:
            yield from json.load(f)


def pieces(ring, at):
    """A closed ring cut at its corners, each piece in the same direction whoever it is for."""
    cuts = np.flatnonzero(at)
    if not len(cuts):
        cuts = np.array([np.lexsort(ring[:-1].T)[0]])
    r = np.roll(ring[:-1], -cuts[0], 0)
    r = np.vstack([r, r[:1]])
    cuts = np.append(cuts - cuts[0], len(r) - 1)
    for i, j in zip(cuts[:-1], cuts[1:]):
        part = r[i : j + 1]
        whole = np.array_equal(part[0], part[-1])
        turned = tuple(part[1]) > tuple(part[-2]) if whole else tuple(part[0]) > tuple(part[-1])
        yield part[::-1] if turned else part


def fewer(part, most=ERROR):
    flat = part * DEGREE * [np.cos(np.radians(part[0][1])), 1]
    if not np.array_equal(part[0], part[-1]):
        return part[simpler(flat, most)]
    n = int(np.hypot(*(flat - flat[0]).T).argmax())
    return part[np.unique(np.concatenate([simpler(flat[: n + 1], most), n + simpler(flat[n:], most)]))]


def joined(parts):
    """[(line, who has it)] with lines end to end as one, where only these two meet and the same zones have them."""
    at = collections.defaultdict(list)
    name = lambda p: tuple(np.round(p * 1e6).astype(np.int64).tolist())
    ends = [(name(line[0]), name(line[-1])) for line, _ in parts]
    for n, (a, b) in enumerate(ends):
        at[a].append(n)
        at[b].append(n)
    used, out = set(), []

    def go_on(n, end):
        """The lines that follow after this one from that end, each with whether it has to be turned."""
        while len(at[end]) == 2:
            m = at[end][0] if at[end][1] == n else at[end][1]
            if m in used or parts[m][1] != parts[n][1]:
                return
            used.add(m)
            turned = ends[m][0] != end
            yield parts[m][0][::-1] if turned else parts[m][0]
            n, end = m, ends[m][0] if turned else ends[m][1]

    for n, (line, whose) in enumerate(parts):
        if n in used:
            continue
        used.add(n)
        after = list(go_on(n, ends[n][1]))
        before = [p[::-1] for p in go_on(n, ends[n][0])][::-1]
        whole = [*before, line, *after]
        out.append((np.vstack([whole[0], *(p[1:] for p in whole[1:])]), whose))
    return out


def lines_of(shapes, most=ERROR):
    """[(kind, zone), rings] of a county to ([line, ...], {(kind, zone): [which lines]}). A line that two shapes of one kind share is left out."""
    whose = [(k, r) for k, rings in shapes for r in rings]
    if not whose:
        return [], {}
    found = {}  # a line by its points: (the line, how often each kind has it)
    for (k, ring), at in zip(whose, corners([r for _, r in whose])):
        for part in pieces(ring, at):
            name = np.round(part * 1e6).astype(np.int64).tobytes()
            found.setdefault(name, (part, collections.Counter()))[1][k] += 1
    odd = [(part, frozenset(k for k, n in counts.items() if n % 2)) for part, counts in found.values()]
    lines, used = [], collections.defaultdict(list)
    for part, kinds in joined([o for o in odd if o[1]]):
        few = fewer(part, most)
        if len(few) < 3 and np.array_equal(few[0], few[-1]):
            continue
        for k in sorted(kinds):
            used[k].append(len(lines))
        lines.append(few)
    return lines, dict(used)


def steps(line, projection):
    """A first point and steps, in whole metres from the county's origin."""
    at = np.round([projection.to_local(lat, lon) for lon, lat in line]).astype(int)
    keep = np.append(True, (np.diff(at, axis=0) != 0).any(1))
    at = at[keep] if keep.sum() > 1 else at[:2]
    return [*at[0].tolist(), *np.diff(at, axis=0).ravel().tolist()]


def of(s, mapped, shapes, projection):
    """The file of one county. mapped: all, part or none."""
    lines, used = lines_of(shapes)
    credit = {k: s[k] for k in ("url", "licence", "licence_url", "published")}
    return {
        "source": s["name"],
        **credit,
        "mapped": mapped,
        "error": ERROR,
        "zones": [[KINDS.index(k), zone, at] for (k, zone), at in sorted(used.items())],
        "lines": [steps(line, projection) for line in lines],
    }


def snapped(ring):
    """To a grid of about a metre: some neighbours draw their border a few centimetres apart, and then it would be there twice."""
    r = np.round(ring, 5)
    return r[np.append(True, (np.diff(r, axis=0) != 0).any(1))]


def read(s, folder):
    """({county: [(key, rings)]}, {the codes of all maps}). The code of a map starts with that of its county."""
    out, maps = collections.defaultdict(list), set()
    for row in fetch(s, folder):
        maps.add(row["map"])
        k = kind(row["zone"], row["kind"])
        rings = [snapped(np.array(r, float)) for r in row["rings"] or []]
        rings = [r for r in rings if len(r) > 3 and surface(r) > SPECK]
        if k and rings:
            zone = str(row["zone"]).strip().upper() if k not in ("water", "unmapped") else ""
            out[row["map"][:5]].append(((k, zone), rings))
    return out, maps


def state_of_map(code, maps):
    """A map of a whole county is called 25017C. Without one there may be maps of single towns, called 250156."""
    return "all" if f"{code}C" in maps else "part" if any(m[:5] == code for m in maps) else "none"


def make(name, origins, out=US, folder=RAW, only=()):
    """Writes the files of one source. Returns [(bytes, county)]."""
    path = f"{SOURCES}/{name}.json"
    with open(path) as f:
        s = json.load(f)
    check(s, path)
    found, maps = read(s, f"{folder}/{name}")
    print(f"{name}: {sum(map(len, found.values()))} shapes, {len(maps)} maps", flush=True)
    sizes = []
    for code in sorted(c for c in origins if c[:2] in s["states"] and (not only or c in only)):
        mapped = state_of_map(code, maps)
        data = of(s, mapped, found.get(code, []), Projection(*origins[code]))
        sizes.append((tiles.write_json(f"{out}/{code}.flood.json.gz", data), code, mapped))
        print(f"{code}: {mapped}, {len(data['lines'])} lines, {sizes[-1][0] / 1e3:.0f} KB", flush=True)
    return sizes


def main(names=(), out=US, folder=RAW, only=(), places="raw/us/counties.json"):
    with open(places) as f:
        found = json.load(f)
    origins = {c: borders.middle(v) for c, v in found.items()}
    os.makedirs(out, exist_ok=True)
    names = list(names) or sorted(os.path.basename(p)[:-5] for p in glob.glob(f"{SOURCES}/*.json"))
    return {n: make(n, origins, out, folder, only) for n in names}


def newest():
    """The day of the newest map among the sources."""
    days = []
    for path in glob.glob(f"{SOURCES}/*.json"):
        with open(path) as f:
            days.append(json.load(f)["published"])
    return max(days)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("names", nargs="*")
    parser.add_argument("--out", default=US)
    parser.add_argument("--only", nargs="*", default=(), help="county codes")
    args = parser.parse_args()
    if args.out != US:
        sys.exit(not main(**vars(args)))
    with records.job("flood", newest=lambda _: newest()):
        main(**vars(args))
