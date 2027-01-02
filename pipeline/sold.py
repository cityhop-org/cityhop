"""Homes sold, from public records: python -m pipeline.sold [source ...]     then: python -m pipeline.sold upload

sources/sold/<name>.json says where a state, county or city publishes its sales. This fetches them, checks them and writes one file
per county, sold/<code>.sold.json.gz. Only the columns named in the settings are asked for, so names of buyers and sellers are
never downloaded. A source without a licence is refused. Without names it leaves out the sources marked "slow". See docs/housing.md."""

import collections
import datetime
import glob
import gzip
import json
import math
import os
import re
import statistics
import sys

from . import deals, records, sync, tables, tiles
from .fetch import PEOPLE
from .geo import TILE, Projection, tile_of
from .sources import download

OUT = "sold"
SITE = "https://cityhop.cityhop.workers.dev/us"
TABLE = {"source", "url", "license", "share", "kind", "address", "columns"}
NEED = TABLE | {"name", "months", "counties", "types", "added_by"}
MORE = {"where", "since", "date_format", "late", "step", "look_up", "slow", "terms", "credit"}
LOOK_UP = TABLE | {"by", "where", "terms", "types", "near", "pages_at_once"}
TEXTS = ("address", "street", "zip", "parcel", "deed")
KINDS = ("house", "condo", "multi")
LOWEST, HIGHEST = 20_000, 100_000_000  # outside this it is a family transfer, a parking space or a typing error
MOST = 60_000  # sales in one county's file, the newest ones, so that a large county still loads fast
SAME = 60  # metres: places with the same address further apart than this are not certain, so none of them counts
MOST_CHANGE = {"count": 0.5, "middle": 0.3}  # how far a county may move between two runs, as a share of the old number
FEW = 200  # counties with fewer sales than this jump around by themselves
PRIVATE = re.compile(f"{PEOPLE.pattern}|(?<![a-z])own_|buyer|seller|grant[eo]|mail|agent|preparer|fidu", re.I)
# "12 Main St Unit 3", and "12 Main St 3B", where a number after the kind of street is a flat.
ENDS = r"st|street|ave|avenue|rd|road|dr|drive|blvd|boulevard|pl|place|ct|court|ln|lane|ter|terrace|pkwy|parkway|cir|circle|way"
FLAT = re.compile(rf"(\b(?:{ENDS})\b\.?(?:\s+[nsew]{{1,2}}\b)?)\s+#?\w*\d\w*$", re.I)
NUMBER = re.compile(r"0*[1-9]")  # an address starts with a house number. "No situs", "R/W" or "0 Main St" is not one
# "4760 S Wadsworth Blvd Spc 12" is where somebody parks, not a home.
ROOM = re.compile(
    r"\b(spc|prk\w*|misc|gar|garage|parking|pkg|storage|locker|slip|dock|cabana|apprx)\b(?!\.? (st|street|rd|road|ave|avenue|dr|drive|ln|lane|ct|way|pl)\b)",
    re.I,
)
UNIT = re.compile(r"\s*(?:,|#|\b(?:unit|apt|apartment|ste|suite|lot|bldg|fl|floor|rm|ph)\b).*$", re.I)


def check_table(t, path, known):
    """Refuse a table that is unlicensed or asks for people."""
    if missing := TABLE - set(t):
        raise ValueError(f"{path}: missing {', '.join(sorted(missing))}")
    if odd := set(t) - known:
        raise ValueError(f"{path}: cannot read {', '.join(sorted(odd))}")
    if t["share"] is not True or not t["license"].strip():
        raise ValueError(f"{path}: needs a licence that lets anyone reuse it, and 'share' set to true")
    if t["kind"] not in tables.ADDRESSES or not re.fullmatch(tables.ADDRESSES[t["kind"]], t["address"]):
        raise ValueError(f"{path}: {t['kind']} at {t['address']} is not a table we can read")
    pages = t.get("terms", [])
    if t["kind"] != "socrata" and not pages:
        raise ValueError(f"{path}: 'terms' must say where the publisher gives its licence, and quote it")
    if not all(p["url"].startswith("https://") and len(p["says"]) >= 3 for p in pages):
        raise ValueError(f"{path}: each of the terms needs a link and the words to find there")
    asked = [*wanted(t), t.get("where", ""), t.get("since", "")]
    if PRIVATE.search(" ".join(asked)):
        raise ValueError(f"{path}: columns about people are not allowed")
    if not {kind for *_, kind in rules(t)} <= {*KINDS, None}:
        raise ValueError(f"{path}: types must be {', '.join(KINDS)}")


def check(s, path="source"):
    if missing := NEED - set(s):
        raise ValueError(f"{path}: missing {', '.join(sorted(missing))}")
    check_table(s, path, NEED | MORE)
    has = set(s["columns"])
    for t in s.get("look_up", []):
        check_table(t, path, LOOK_UP)
        if t.get("by") not in ("parcel", "street") or t["by"] not in t["columns"] or t["by"] not in has:
            raise ValueError(f"{path}: a look_up goes by parcel or street, and both tables need that column")
        has |= set(t["columns"])
    steps = [s, *s.get("look_up", [])]
    if not {"price", "date"} <= set(s["columns"]):
        raise ValueError(f"{path}: columns must have a price and a date")
    if gone := {"point", "address"} - {c for t in steps for c in t["columns"]}:
        raise ValueError(f"{path}: nothing gives the {' or the '.join(sorted(gone))}")
    if odd := {c for t in steps for c in t["columns"]} - {
        "point",
        "address",
        "price",
        "date",
        "type",
        "parcel",
        "deed",
        "street",
        "zip",
    }:
        raise ValueError(f"{path}: columns cannot have {', '.join(sorted(odd))}")
    if not all(re.fullmatch(r"\d{5}", c) for c in s["counties"]):
        raise ValueError(f"{path}: counties are five digits")


def rules(t):
    """[(column, pattern, kind)]. {"Single Family": "house"} is short for the whole word in the type column."""
    types = t.get("types") or []
    if isinstance(types, dict):
        return [(t["columns"]["type"], re.escape(words), kind) for words, kind in types.items()]
    return [tuple(rule) for rule in types]


def wanted(t):
    """Every column the settings name."""
    asked = [*t["columns"].values(), *(column for column, *_ in rules(t))]
    return sorted({c for rule in asked for c in tables.columns_of(rule)})


def kind_of(row, t):
    """The first rule whose whole pattern fits says what it is. None: not a home we know."""
    for column, pattern, kind in rules(t):
        if re.fullmatch(pattern, tables.text_of(row, column), re.I):
            return kind
    return None


def rows(s):
    """Sales since so many months ago. Some places publish late, so more is asked for than is used."""
    days = round((s["months"] + s.get("late", 0)) * 30.44)
    first = (datetime.date.today() - datetime.timedelta(days=days)).replace(day=1)  # tomorrow's question is the same
    since = (s.get("since") or "{column} > '{first}'").format(first=first, column=s["columns"]["date"])
    return tables.read(s, s["name"], wanted(s), f"({s.get('where', '1=1')}) AND {since}")


def sales(s, found):
    """[{price, day, kind, address, at, parcel, street, zip}], newest first, one for each home. What is unclear is left out."""
    c, out = s["columns"], []
    steps = [t for t in s.get("look_up", []) if t.get("types")]
    for row in found:
        try:
            price = float(row[c["price"]])
        except (KeyError, TypeError, ValueError):
            continue
        day, kind = tables.day_of(row, c["date"], s.get("date_format")), kind_of(row, s)
        if not LOWEST <= price <= HIGHEST or not day or day > datetime.date.today() or not (kind or steps):
            continue
        text = {name: tables.text_of(row, rule) for name, rule in c.items() if name in TEXTS}
        at = tables.point_of(row, c["point"]) if "point" in c else None
        out.append({**dict.fromkeys(TEXTS, ""), **text, "price": price, "day": day, "kind": kind, "at": at})
    for t in s.get("look_up", []):
        look_up(s, t, out)
    return honest(s, out)


def honest(s, out):
    """(the sales that say where a home is and what it cost, {why: how many are left out})."""
    left = collections.Counter(filter(None, map(why, out)))
    rows = [r for r in out if not why(r)]
    good = deals.one_each(rows)
    left["the same sale again"] = len(rows) - len(good)
    for reason, find in (
        ("one price for several homes", deals.whole_prices),
        ("far from every price around", deals.odd_prices),
    ):
        bad = find(good)
        left[reason] = len(bad)
        good = [r for r in good if id(r) not in bad]
    return newest(s, good), left


def why(r):
    """What a sale lacks, or None."""
    for lack, name in (("no kind", "kind"), ("no place", "at")):
        if not r[name]:
            return lack
    street = r["address"].partition(" ")[2]
    return "no address" if not NUMBER.match(r["address"]) else "not a home" if ROOM.search(street) else None


def newest(s, found):
    """The newest sale of each home, in the last so many months before the newest one. A lonely date after all others is a typing error."""
    if not found:
        return []
    found.sort(key=lambda r: (r["day"], r["price"]), reverse=True)
    last = found[len(found) // 500]["day"] + datetime.timedelta(days=31)
    found = [r for r in found if r["day"] <= last]
    first = found[0]["day"] - datetime.timedelta(days=round(s["months"] * 30.44))
    seen = set()
    home = lambda r: (r["address"].upper(), round(r["at"][0], 3), round(r["at"][1], 3))
    return [r for r in found if r["day"] > first and not (home(r) in seen or seen.add(home(r)))]


def streets(pairs):
    """{(address, zip): (number, street as the search box spells it, zip)}. The unit is left off: a whole building has one place."""
    from .streets import spelled

    split = {}
    for address, zip_code in set(pairs):
        number, _, street = FLAT.sub(r"\1", UNIT.sub("", address).strip()).partition(" ")
        if re.fullmatch(r"\d+(-\d+)?[A-Z]?", number, re.I) and street:
            split[address, zip_code] = number.upper().lstrip("0"), street, zip_code.split(".")[0][:5]
    names = spelled(sorted({street for _, street, _ in split.values()}))
    return {k: (number, names[street], zip_code) for k, (number, street, zip_code) in split.items()}


def look_up(s, t, found):
    """Adds what sales lack, such as their place, from a second table, by parcel number or by street address."""
    lack = [r for r in found if r[t["by"]] and not (r["at"] and r["kind"] and r["address"])]
    c, places = t["columns"], collections.defaultdict(list)
    zips = "zip" in c and any(r["zip"] for r in lack)
    start = lambda text, zip_code: (text.partition(" ")[0].upper(), zip_code[:5] if zips else "")
    needed = {start(r[t["by"]], r["zip"]) for r in lack}
    for box in boxes(s, t, lack):
        for row in tables.read(t, s["name"], wanted(t), t.get("where", "1=1"), box):
            if start(tables.text_of(row, c[t["by"]]), tables.text_of(row, c["zip"]) if zips else "") not in needed:
                continue
            place = {k: tables.text_of(row, c[k]) for k in TEXTS if k in c}
            place["at"] = tables.point_of(row, c["point"]) if "point" in c else None
            place["kind"] = kind_of(row, t)
            places[place[t["by"]], place.get("zip", "") if zips else ""].append(place)
    own = lambda r: (r[t["by"]], r["zip"] if zips else "")
    same = lambda key: key
    if t["by"] == "street":
        same = streets([*places, *map(own, lack)]).get
        joined = collections.defaultdict(list)
        for key, list_ in places.items():
            joined[same(key)] += list_
        places = joined
    for r in lack:
        key = same(own(r))
        certain(r, places.get(key) if key else None)


def certain(r, places):
    """Fills in what all the places with this number agree on."""
    if not places:
        return
    at = [p["at"] for p in places if p["at"]]
    if at and not r["at"]:
        (south, west), (north, east) = map(min, zip(*at)), map(max, zip(*at))
        if max((north - south) * 111_000, (east - west) * 85_000) <= SAME:
            r["at"] = at[0]
    for name in ("kind", "address", "street", "zip"):
        said = {p.get(name) for p in places} - {None, ""}
        if not r.get(name) and len(said) == 1:
            r[name] = said.pop()


def boxes(s, t, lack):
    """The whole table, or with "near" only the parts of the country where the source's counties are, as west,south,east,north."""
    if not t.get("near"):
        return [None]
    cells = {c for code in s["counties"] if lack for c in cells_of(county(code))}
    return [f"{x / 4},{y / 4},{(x + 1) / 4},{(y + 1) / 4}" for x, y in sorted(cells)]


def cells_of(index):
    """The quarter degrees of longitude and latitude that a county's squares lie in."""
    projection, out = Projection(*index["origin"]), set()
    for name in index["squares"]:
        i, j = map(int, name.split("_"))
        lat, lon = projection.to_latlon((i + 0.5) * TILE, (j + 0.5) * TILE)
        out.add((math.floor(lon * 4), math.floor(lat * 4)))
    return out


def place(found, index):
    """{square: [[x, y, price in $1000, month, kind, address], ...]} for the sales inside one county's squares."""
    projection, out, left = Projection(*index["origin"]), {}, MOST
    for r in found:
        if any(abs(a - b) > 3 for a, b in zip(r["at"], index["origin"])):  # quicker than the exact answer
            continue
        x, y = projection.to_local(*r["at"])
        i, j = tile_of(x, y)
        if f"{i}_{j}" in index["squares"] and left:
            left -= 1
            r["files"] = r.get("files", 0) + 1  # a square on a county line is in the files of both counties
            out.setdefault(f"{i}_{j}", []).append(
                [
                    round(x - i * TILE),
                    round(y - j * TILE),
                    round(r["price"] / 1000),
                    r["day"].isoformat()[:7],
                    KINDS.index(r["kind"]),
                    tidy(r["address"]),
                ]
            )
    return dict(sorted(out.items()))


def tidy(address):
    """'633 DANBURY RD UNIT 27' to '633 Danbury Rd Unit 27'."""
    words = address.split()
    if len(words) > 2 and words[-1] == words[-2].lstrip("#"):  # "Unit 7 7": some tables give the flat twice
        words.pop()
    return " ".join(w if re.search(r"\d", w) else w.capitalize() for w in words)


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
    for t in [s, *s.get("look_up", [])]:
        tables.confirm(t)
    got = rows(s)
    found, left = sales(s, got)
    if not found:
        raise RuntimeError(f"{s['name']}: no sales found. {dict(left)}")
    last = found[0]["day"].isoformat()
    print(f"{s['name']}: {len(got):,} rows, {len(found):,} homes kept, newest {last}. {dict(left)}", flush=True)
    out = {}
    for code in s["counties"]:
        squares = place(found, county(code))
        prices = [r[2] for rows in squares.values() for r in rows]
        if prices:
            out[code] = {
                "source": (s.get("credit") or s["source"]).replace("{today}", datetime.date.today().isoformat()),
                "url": s["url"],
                "license": s["license"],
                "newest": last,
                "count": len(prices),
                "middle": round(statistics.median(prices)),
                "squares": squares,
            }
    once, all_rows = sum("files" in r for r in found), sum(r.get("files", 0) for r in found)
    print(
        f"{s['name']}: {once:,} different homes in the files, as {all_rows:,} rows: {all_rows - once:,} on a county line are in two",
        flush=True,
    )
    return out


def chosen(only):
    """The settings files: those named, or else all that are quick enough for the monthly run."""
    for path in sorted(glob.glob("sources/sold/*.json")):
        with open(path) as f:
            slow = json.load(f).get("slow")
        if os.path.basename(path)[:-5] in only or not only and not slow:
            yield path


def main(only):
    tables.tidy_up()
    wrong, silent, paths = [], [], list(chosen(only))
    for path in paths:
        try:
            made = make(path)
        except OSError as error:  # a server that does not answer today keeps last month's files, and the others go on
            print(f"{path}: {error}", file=sys.stderr, flush=True)
            silent.append(error)
            continue
        odd = [line for code, new in made.items() for line in problems(code, before(code), new)]
        wrong += odd
        if odd:
            continue
        os.makedirs(OUT, exist_ok=True)
        for code, new in made.items():
            size = tiles.write_json(f"{OUT}/{code}.sold.json.gz", new)
            print(f"{code}: {new['count']:,} sold, middle price ${new['middle']}K, {size / 1000:.0f} KB", flush=True)
    if wrong:
        raise records.Refused(
            records.LOOKS_WRONG,
            "This does not look right, so nothing of that source was written:\n" + "\n".join(wrong),
        )
    if silent and len(silent) == len(paths):
        raise silent[0]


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
