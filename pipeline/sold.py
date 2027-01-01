"""Homes sold, from public records: python -m pipeline.sold [source ...]     then: python -m pipeline.sold upload

sources/sold/<name>.json says where a state or county publishes its sales. This fetches them, checks them and writes one file
per county, sold/<code>.sold.json.gz. Only the columns named in the settings are asked for, so names of buyers and sellers are
never downloaded. A source without a licence is refused. See docs/housing.md."""

import datetime
import glob
import gzip
import json
import os
import re
import statistics
import sys
import time
import urllib.parse

from . import records, sync, tiles
from .fetch import PEOPLE
from .geo import TILE, Projection, tile_of
from .sources import download

OUT = "sold"
SITE = "https://cityhop.cityhop.workers.dev/us"
NEED = {
    "name",
    "source",
    "url",
    "license",
    "share",
    "kind",
    "address",
    "months",
    "counties",
    "columns",
    "types",
    "added_by",
}
KINDS = ("house", "condo", "multi")
LOWEST, HIGHEST = 20_000, 100_000_000  # outside this it is a family transfer, a parking space or a typing error
PAGE = 50_000
PAUSE = 1  # seconds between two requests to the same source
MOST_CHANGE = {"count": 0.5, "middle": 0.3}  # how far a county may move between two runs, as a share of the old number
FEW = 200  # counties with fewer sales than this jump around by themselves


def check(s, path="source"):
    """Refuse a source that is unlicensed or asks for people."""
    if missing := NEED - set(s):
        raise ValueError(f"{path}: missing {', '.join(sorted(missing))}")
    if s["share"] is not True or not s["license"].strip():
        raise ValueError(f"{path}: needs a licence that lets anyone reuse it, and 'share' set to true")
    if s["kind"] != "socrata" or not re.fullmatch(r"https://[\w.-]+/resource/\w{4}-\w{4}\.json", s["address"]):
        raise ValueError(f"{path}: only Socrata tables are understood so far")
    if set(s["columns"]) != {"point", "address", "price", "date", "type"}:
        raise ValueError(f"{path}: columns must be point, address, price, date and type")
    if PEOPLE.search(" ".join(s["columns"].values())) or re.search(
        "buyer|seller|grant[eo]", " ".join(s["columns"].values()), re.I
    ):
        raise ValueError(f"{path}: columns about people are not allowed")
    if not set(s["types"].values()) <= set(KINDS) or not all(re.fullmatch(r"\d{5}", c) for c in s["counties"]):
        raise ValueError(f"{path}: types must be {', '.join(KINDS)}, and counties five digits")


def ask(url, **query):
    time.sleep(PAUSE)
    return json.loads(download(f"{url}?{urllib.parse.urlencode({'$' + k: v for k, v in query.items()})}", timeout=180))


def licence(s):
    """What the source itself says today. A licence that was changed or withdrawn stops the run."""
    said = (json.loads(download(s["address"].replace("/resource/", "/api/views/"))).get("license") or {}).get("name")
    if said != s["license"]:
        raise records.Trouble(
            records.LICENCE, f"{s['name']}: the source now says its licence is {said!r}, not {s['license']!r}"
        )


def rows(s):
    """Sales from the last so many months, counted back from the newest one: some places publish a year late."""
    c, where = s["columns"], s.get("where", "1=1")
    newest = ask(s["address"], select=f"max({c['date']}) as d", where=where)[0]["d"][:10]
    first = (datetime.date.fromisoformat(newest) - datetime.timedelta(days=round(s["months"] * 30.44))).isoformat()
    found = []
    while True:
        page = ask(
            s["address"],
            select=",".join(sorted(set(c.values()))),
            where=f"({where}) AND {c['date']} > '{first}'",
            order=":id",
            limit=PAGE,
            offset=len(found),
        )
        found += page
        if len(page) < PAGE:
            return found


def sales(s, found):
    """[(lat, lon, price, 2025-09-30, kind, address)], newest first, one for each home. What is unclear is left out."""
    c, out, seen = s["columns"], [], set()
    for row in found:
        try:
            lon, lat = row[c["point"]]["coordinates"]
            price, day, kind = float(row[c["price"]]), row[c["date"]][:10], s["types"][row[c["type"]]]
            address = " ".join(row[c["address"]].split())
        except (KeyError, TypeError, ValueError):
            continue
        if LOWEST <= price <= HIGHEST and address:
            out.append((lat, lon, price, day, kind, address))
    out.sort(key=lambda r: (r[3], r[2]), reverse=True)
    home = lambda r: (r[5].upper(), round(r[0], 3), round(r[1], 3))
    return [r for r in out if not (home(r) in seen or seen.add(home(r)))]


def place(found, index):
    """{square: [[x, y, price in $1000, month, kind, address], ...]} for the sales inside one county's squares."""
    projection, out = Projection(*index["origin"]), {}
    for lat, lon, price, day, kind, address in found:
        x, y = projection.to_local(lat, lon)
        i, j = tile_of(x, y)
        if f"{i}_{j}" in index["squares"]:
            out.setdefault(f"{i}_{j}", []).append(
                [
                    round(x - i * TILE),
                    round(y - j * TILE),
                    round(price / 1000),
                    day[:7],
                    KINDS.index(kind),
                    tidy(address),
                ]
            )
    return dict(sorted(out.items()))


def tidy(address):
    """'633 DANBURY RD UNIT 27' to '633 Danbury Rd Unit 27'."""
    return " ".join(w if re.search(r"\d", w) else w.capitalize() for w in address.split())


def county(code, folder="us"):
    """The county's index: from this computer, or else from the live site."""
    path = f"{folder}/{code}.json.gz"
    if os.path.exists(path):
        with gzip.open(path) as f:
            return json.load(f)
    mark = live(code[:2]).get(code, {}).get("map")
    if not mark:
        raise RuntimeError(f"{code} is neither here nor on the live site")
    return json.loads(gzip.decompress(download(f"{SITE}/map/{code}/{mark}.json.gz")))


def live(state, memory={}):  # noqa: B006, asked once per run
    if state not in memory:
        memory[state] = json.loads(download(f"{SITE}/versions/{state}.json"))
    return memory[state]


def before(code):
    """This county's sold file on the live site, or None."""
    mark = live(code[:2]).get(code, {}).get("sold")
    return json.loads(gzip.decompress(download(f"{SITE}/sold/{code}/{mark}.sold.json.gz"))) if mark else None


def problems(code, old, new):
    """What moved more than it should between two runs, in words."""
    if not old or old["count"] < FEW:
        return []
    return [
        f"{code} {k}: {old[k]:,} before, {new[k]:,} now"
        for k, most in MOST_CHANGE.items()
        if abs(new[k] - old[k]) > most * old[k]
    ]


def make(path):
    with open(path) as f:
        s = json.load(f)
    check(s, path)
    licence(s)
    got = rows(s)
    found = sales(s, got)
    print(f"{s['name']}: {len(got):,} rows, {len(found):,} homes kept, newest {found[0][3]}", flush=True)
    out = {}
    for code in s["counties"]:
        squares = place(found, county(code))
        prices = [r[2] for rows in squares.values() for r in rows]
        if prices:
            out[code] = {
                "source": s["source"],
                "url": s["url"],
                "license": s["license"],
                "newest": found[0][3],
                "count": len(prices),
                "middle": round(statistics.median(prices)),
                "squares": squares,
            }
    return out


def main(only):
    made, wrong = {}, []
    for path in sorted(glob.glob("sources/sold/*.json")):
        if not only or os.path.basename(path)[:-5] in only:
            made.update(make(path))
    for code, new in made.items():
        wrong += problems(code, before(code), new)
    if wrong:
        raise records.Refused(
            records.LOOKS_WRONG, "This does not look right, so nothing was written:\n" + "\n".join(wrong)
        )
    os.makedirs(OUT, exist_ok=True)
    for code, new in made.items():
        size = tiles.write_json(f"{OUT}/{code}.sold.json.gz", new)
        print(f"{code}: {new['count']:,} sold, middle price ${new['middle']}K, {size / 1000:.0f} KB")


def ready(folder):
    out = {}
    for name in sorted(n for n in os.listdir(folder) if n.endswith(".sold.json.gz")):
        out.setdefault(name[:2], []).append(name[:5])
    return out


def upload(store, folder=OUT, touched=None):
    return sync.sync(store, folder, parts={"sold": ("sold.json.gz",)}, ready=ready, touched=touched)


if __name__ == "__main__":
    if sys.argv[1:] == ["upload"]:
        store = sync.R2()
        with sync.recorded(store, "sold-upload") as done:
            sent = upload(store, touched=(touched := set()))
            done.changed(len(touched), *sent)
            print("%d files, %d bytes sent" % sent)
    else:
        with records.job("sold", newest=lambda files: records.inside(files, lambda d: d["newest"])):
            main(sys.argv[1:])
