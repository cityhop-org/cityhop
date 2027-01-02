"""The data jobs that GitHub runs by itself, see docs/data-jobs.md and .github/workflows/data-jobs.yml.

python -m pipeline.jobs plan [job]         which jobs are due today, as JSON. With a name: that one, whatever the day
python -m pipeline.jobs build <job> [part] [--anyway]   fetches, builds and checks. No key, nothing is sent. What may go up lies in made/<job>-<part>/ after
python -m pipeline.jobs upload <plan>      sends what the checks let through, one job after the other. The only step with the storage key
python -m pipeline.jobs review <plan>      takes over files that live in this repository, for a branch that a person looks at
python -m pipeline.jobs tell <plan>        one issue for each job in trouble. Needs no storage key

A new job is one line in JOBS, beside its entries in records.JOBS and sync.PARTS. `plan`, `review` and `tell` need nothing but Python.

Each job runs on a machine that starts empty, so build first takes what it needs of the finished counties from our own public site. It
then compares every new file with the live one: see problems()."""

import collections
import datetime
import glob
import gzip
import importlib
import json
import os
import re
import shutil
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass

from . import records
from .records import Refused, Trouble

US, TOWN, PLACES = "us", "public-data/nyc", "web/us-places.json.gz"
# What a build leaves in <job>-<part>/, its record, what was live before, and the records of finished jobs
MADE, NOTES, BEFORE, DONE = "made", "notes", "before", "done"
ALL_WELL = "checked.txt"  # in the folder of a build whose checks passed
SITE = "https://cityhop.cityhop.workers.dev/us"
BORDERS = "https://www2.census.gov/geo/tiger/GENZ2023/shp/cb_2023_us_county_500k.zip"
EVERY, QUARTER = range(1, 13), (2, 5, 8, 11)
PAUSES = (60, 300, 900)  # seconds before a build is tried again after a network error. What it has downloaded is kept
AGAIN = 2  # days on which a job that could not reach something starts once more, by itself
LOST, FEWER, HALF, FEW = (
    0.02,
    0.1,
    0.5,
    50,
)  # shares that may go: of the counties, of all things together, of those in one county that had at least FEW


@dataclass
class Job:
    day: int  # of the month, one that no other job has
    run: str  # the function that makes the files: module:name. It gets the county codes and the part
    count: object  # how many things a file holds, to notice when many are gone
    date: object  # the date of the data in a file
    months: object = EVERY
    parts: tuple = ("all",)  # each runs on a machine of its own, and one that fails does not stop the others
    needs: tuple = ()  # files of the finished counties to take from our site first, as endings. "origin": only the point they are measured from
    covers: object = None  # (part) -> the county codes, or the first digits of them, that a part is about. None: all
    edition: str = (
        ""  # module:name of a function that says which yearly edition is out. The same as the live one: nothing to do
    )
    town: tuple = ()  # kinds that New York has too. Its files live in this repository
    lists: bool = False  # makes the search list of streets and not files of counties
    ready: str = ""  # module:name of a function that says which files may go online, as in sync.finished


def homes(part):
    return tuple(settings(f"sources/homes/{part}.json")["counties"])


def zones(part):
    s = settings(f"sources/zones/{part}.json")
    return tuple(s.get("counties") or s["states"])


def state(part):
    return ({"dc": "11", "ky": "21", "tx": "48", "ut": "49"}[part],)


def settings(path):
    with open(path) as f:
        return json.load(f)


# Left out on purpose, each with its reason in docs/data-jobs.md: whatever reads the file of Geofabrik (its robots.txt keeps programs away
# from it), Allegheny County (the same), Florida (too slow for one run) and Connecticut's addresses (a file from 2021).
ADDRESSES = ("dc", "ky", "tx", "ut")
HOMES = ("bexar", "boston", "cleveland", "connecticut", "denver", "los-angeles", "maryland", "napa", "new-jersey", "portland", "san-francisco", "sonoma", "twin-cities", "utah", "worcester")  # fmt: skip
ZONES = ("chicago", "hawaii", "minnesota", "new-york", "roanoke-county", "washington-dc")
size = lambda name: lambda d: len(d[name])
JOBS = {
    "districts": Job(1, "us_districts:scheduled", size("districts"), lambda d: d["year"][:4], needs=("origin",), edition="us_districts:edition", town=("districts",)),
    "zones": Job(4, "us_zones:scheduled", size("zones"), lambda d: d["changed"] or d["year"][:4], parts=ZONES, needs=("origin", "schools.json.gz"), covers=zones, town=("zones",)),
    "schools": Job(10, "us_schools:scheduled", size("schools"), lambda d: d["years"]["public"][:4], needs=("origin",), edition="us_schools:edition", town=("schools",)),
    "points": Job(13, "whole_states:scheduled", lambda d: d["count"], lambda d: d["source"]["edited"], QUARTER, ADDRESSES, ("origin", "around.json.gz"), state),
    "facts": Job(17, "facts:scheduled", lambda d: d["count"], lambda d: d["source"]["date"], QUARTER, HOMES, ("pack", "json.gz"), homes, ready="facts:ready"),
    "people": Job(20, "us_people:scheduled", size("places"), lambda d: d["years"][-4:], needs=("origin",), edition="us_people:edition", town=("people", "ethnicity")),
    "roads": Job(23, "roads:scheduled", size("to"), lambda d: d["updated"], needs=("ways.json.gz",)),
    "streets": Job(26, "streets:scheduled", None, None, needs=("addr.json.gz", "find.json.gz", "around.json.gz"), lists=True),
}  # fmt: skip


def function(name):
    module, _, what = name.partition(":")
    return getattr(importlib.import_module(f"{__package__}.{module}"), what)


def endings(name):
    """{kind: its files} of what a job writes, from its entry in records.JOBS: "us/?????.near.json.gz" is the kind near."""
    out = {}
    for pattern in records.JOBS[name]["files"]:
        if m := re.fullmatch(r"\w+/\?{5}\.((\w+)\.(?:json\.gz|pack))", pattern):
            out.setdefault(m[2], []).append(m[1])
    return {kind: tuple(ends) for kind, ends in out.items()}


# When.
def due_on(job, day):
    return day.day == job.day and day.month in job.months


def next_day(job, after):
    """The next day after this one on which a job starts, as text."""
    day = after
    while True:
        day += datetime.timedelta(days=1)
        if due_on(job, day):
            return day.isoformat()


def may_pass(run):
    """Whether a run failed in a way that can be over tomorrow."""
    why = run["reason"] or ""
    busy = (records.NO_ANSWER, records.STORAGE, records.BUSY, records.NOT_SEEN, records.CUT_OFF, records.LATER_STEP)
    return why in busy or bool(re.fullmatch(r"a source answered (429|5\d\d)", why))


def due(name, runs, today):
    """Whether a job starts today: on its day, and on the AGAIN days after it when it has not run since or could not reach something. runs: its
    records, newest first, or None when we could not ask."""
    job = JOBS[name]
    if due_on(job, today):
        return True
    for n in range(1, AGAIN + 1):
        day = today - datetime.timedelta(days=n)
        if due_on(job, day) and runs is not None:
            since = [r for r in runs if r["start"][:10] >= day.isoformat()]
            return not since or not since[0]["ok"] and may_pass(since[0])
    return False


def plan(only="", today=None, body=None):
    """[{"job", "part"}] for today. body: the public list of what each job did."""
    if only:
        if only not in JOBS:
            sys.exit(f"There is no job with this name. There are: {', '.join(JOBS)}")
        names = [only]
    else:
        runs = records.read(body) if body else None
        today = today or records.now().date()
        names = [n for n in JOBS if due(n, None if runs is None else runs.get(n, []), today)]
    return [{"job": n, "part": p} for n in names for p in JOBS[n].parts]


# What is live.
POOL = []


def site(name, span=None):
    """A file of our own public site. span: only these bytes, first and last. Four connections at most, and patient."""
    import urllib3

    from .openaddresses import AGENT
    from .sources import CERTIFICATES

    if not POOL:
        again = urllib3.Retry(6, backoff_factor=2, status_forcelist=(429, 500, 502, 503, 504))
        POOL.append(urllib3.PoolManager(maxsize=4, ssl_context=CERTIFICATES, timeout=120, retries=again))
    ask = {**AGENT, **({"Range": f"bytes={span[0]}-{span[1]}"} if span else {})}
    try:
        reply = POOL[0].request("GET", f"{SITE}/{name}", headers=ask)
    except urllib3.exceptions.HTTPError as error:
        raise Trouble(records.NO_ANSWER, f"{name}: {error}") from error
    if reply.status not in (200, 206):
        raise Trouble(f"a source answered {reply.status}", f"{name}: our site answered {reply.status}")
    return reply.data, int(reply.headers["Content-Range"].split("/")[-1]) if span else len(reply.data)


PIECE = 4_000_000  # bytes of a pack asked for at once: the most our Worker gives out in one answer


def take(name, path):
    """Saves a file of the site. Packs only come in pieces."""
    if os.path.exists(path):
        return
    with open(f"{path}.part", "wb") as f:
        if name.endswith(".pack"):
            at, whole = 0, 1
            while at < whole:
                body, whole = site(name, (at, at + PIECE - 1))
                f.write(body)
                at += len(body)
        else:
            f.write(site(name)[0])
    os.replace(f"{path}.part", path)


def states():
    """The codes of all states, from the county borders."""
    return sorted({c[:2] for c in settings("raw/us/counties.json")})


def live(of=None):
    """{county: {kind: mark}} of what is live."""
    with ThreadPoolExecutor(4) as pool:
        found = pool.map(lambda s: json.loads(site(f"versions/{s}.json")[0]), of or states())
    return {code: parts for lists in found for code, parts in lists.items()}


def borders():
    """The list of counties that most jobs look places up in."""
    from . import borders as shapes
    from .sources import download

    if not os.path.exists(shapes.COUNTIES):
        os.makedirs(os.path.dirname(shapes.COUNTIES), exist_ok=True)
        body = download(BORDERS, timeout=300)
        with open(f"{shapes.COUNTIES}.part", "wb") as f:
            f.write(body)
        os.replace(f"{shapes.COUNTIES}.part", shapes.COUNTIES)
    if not os.path.exists("raw/us/counties.json"):
        with open("raw/us/counties.json.part", "w") as f:
            json.dump(shapes.read(shapes.COUNTIES, "NAMELSAD"), f)
        os.replace("raw/us/counties.json.part", "raw/us/counties.json")


def mine(job, part, codes):
    """Those counties that a part is about."""
    about = tuple(job.covers(part)) if job.covers else ("",)
    return sorted(c for c in codes if c.startswith(about))


def origins(codes, now):
    """Instead of the map's index, a small file with only the county's origin. That follows from the borders, so nothing has to come for it. Each
    hundredth county is compared with the real one."""
    from . import borders as shapes

    counties = settings("raw/us/counties.json")
    os.makedirs(US, exist_ok=True)
    for n, code in enumerate(codes):
        if os.path.exists(f"{US}/{code}.json.gz"):
            continue
        origin = list(shapes.middle(counties[code]))
        if n % 100 == 0 and unzipped(site(f"map/{code}/{now[code]['map']}.json.gz")[0])["origin"] != origin:
            raise Trouble(records.NEWER, f"{code}: the live map is measured from another point than its borders say")
        with open(f"{US}/{code}.json.gz", "wb") as f:
            f.write(gzip.compress(json.dumps({"origin": origin}).encode(), mtime=0))


def bring(job, codes, now):
    """Takes the files that a job needs, for these counties. Kinds that a county does not have are passed over."""
    if "origin" in job.needs:
        origins(codes, now)
    kind = lambda end: "map" if end in ("pack", "json.gz") else end.split(".")[0]
    wanted = [
        (f"{kind(end)}/{code}/{now[code][kind(end)]}.{end}", f"{US}/{code}.{end}")
        for code in codes
        for end in job.needs
        if end != "origin" and kind(end) in now[code]
    ]
    os.makedirs(US, exist_ok=True)
    began = time.time()
    with ThreadPoolExecutor(4) as pool:
        for n, _ in enumerate(pool.map(lambda w: take(*w), wanted), 1):
            if n % 1000 == 0:
                print(f"{n} of {len(wanted)} files, {time.time() - began:.0f} s", flush=True)
    print(f"{len(wanted)} files of {len(codes)} counties from our site, {time.time() - began:.0f} s", flush=True)


# Is it good?
def newest(dates):
    """The latest of some dates, or None. '2026' and '2026-12-03' are compared by the last day they can mean."""
    return max((d for d in dates if records.is_date(d)), key=records.last_day, default=None)


def problems(old, new, job):
    """What speaks against publishing, in words. old and new: {county: the file}, old with every county that has one now."""
    out = []
    if not new:
        return ["nothing was made"]
    gone = sorted(set(old) - set(new))
    if len(gone) > LOST * len(old):
        out.append(f"{len(gone)} of {len(old)} counties are gone, such as {', '.join(gone[:5])}")
    both = [(c, job.count(old[c]), job.count(new[c])) for c in sorted(set(old) & set(new))]
    before, after = sum(b for _, b, _ in both), sum(a for *_, a in both)
    if after < (1 - FEWER) * before:
        out.append(f"{before:,} before, {after:,} now")
    out += [f"{c}: {b:,} before, {a:,} now" for c, b, a in both if b >= FEW and a < HALF * b][:20]
    return out


def older(old, new, job):
    """Whether the newest date in the new files is before that of the live ones, in words."""
    was, now = (newest(map(job.date, files.values())) for files in (old, new))
    if was and not now:
        return [f"no date in the new data, and {was} in what is live"]
    return [f"the data is from {now}, and what is live from {was}"] if was and records.last_day(now) < records.last_day(was) else []  # fmt: skip


def unzipped(body):
    return json.loads(gzip.decompress(body))


def before(kind, code, now, end):
    """A file as it is live. Kept, so that it is fetched once."""
    os.makedirs(BEFORE, exist_ok=True)
    take(f"{kind}/{code}/{now[code][kind]}.{end}", f"{BEFORE}/{code}.{end}")
    return load(f"{BEFORE}/{code}.{end}")


def load(path):
    with open(path, "rb") as f:
        return unzipped(f.read())


def unchanged(old, new):
    """Whether a file says the same as the live one. When a table was fetched is no news."""
    plain = lambda d: {**d, "source": {**d["source"], "fetched": ""}} if isinstance(d.get("source"), dict) else d
    return plain(old) == plain(new)


def compare(name, part, codes, now):
    """Looks at every new file beside the live one. Stops when something is wrong. Returns ({county: [files to send]}, the date of the
    data), without what says the same as before."""
    job, send, dates = JOBS[name], collections.defaultdict(list), []
    for kind, ends in endings(name).items():
        index = next(e for e in ends if e.endswith(".json.gz"))
        made = {c: f"{US}/{c}.{index}" for c in codes if os.path.exists(f"{US}/{c}.{index}")}
        with ThreadPoolExecutor(4) as pool:
            has = [c for c in codes if kind in now[c]]
            old = dict(zip(has, pool.map(lambda c: before(kind, c, now, index), has)))
        new = {c: load(p) for c, p in made.items()}
        dates += map(job.date, new.values())
        if late := older(old, new, job) if new else []:
            raise Refused(records.OLD, f"{name} {part}, {kind}: nothing may go up. {'; '.join(late)}")
        if wrong := problems(old, new, job):
            raise Refused(
                records.LOOKS_WRONG, "\n".join([f"{name} {part}, {kind}: this does not look right, so nothing may go up:", *wrong])
            )  # fmt: skip
        fresh = [c for c in new if c not in old or not unchanged(old[c], new[c])]
        count = lambda files: sum(map(job.count, files.values()))
        print(f"{kind}: {len(new)} counties with {count(new):,}, live are {len(old)} with {count(old):,}. {len(fresh)} changed", flush=True)  # fmt: skip
        for c in fresh:
            send[c] += [f"{US}/{c}.{e}" for e in ends]
    return send, newest(dates)


def same_edition(name, now, out):
    """Whether what is live is of this edition and no county waits for its first file. Then there is nothing to do."""
    job, kinds = JOBS[name], endings(name)
    for kind, (index, *_) in kinds.items():
        has = [c for c in sorted(now) if kind in now[c]]
        if len(has) < (1 - LOST) * len(now):
            return False
        for code in (has[0], has[len(has) // 2], has[-1]):
            if job.date(before(kind, code, now, index)) != out:
                return False
    return True


def patiently(work):
    """Does it again after a network error, with longer and longer pauses. What is downloaded already is kept, so it goes on from there."""
    for pause in (*PAUSES, None):
        try:
            return work()
        except Exception as error:
            if pause is None or not may_pass({"reason": records.reason(error)}):
                raise
            print(f"{records.reason(error)}: {error}. Again in {pause} s", flush=True)
            time.sleep(pause)


def build(name, part="all", anyway=False):
    """Makes the files of one part and checks them. Only when all went well is there a folder in made/, so nothing else can go up."""
    if name not in JOBS or part not in JOBS[name].parts:
        sys.exit(
            f"There is no such job or part. There are: {', '.join(f'{n} ({", ".join(j.parts)})' for n, j in JOBS.items())}"
        )
    folder, began = f"{MADE}/{name}-{part}", records.stamp(records.now())
    shutil.rmtree(folder, ignore_errors=True)
    try:
        with records.job(name) as done:
            work(name, part, anyway, f"{folder}.part", done)
        with open(f"{folder}.part/{ALL_WELL}", "w") as f:
            f.write(part)
        os.rename(f"{folder}.part", folder)
    finally:
        os.makedirs(NOTES, exist_ok=True)
        for path, job, run in records.waiting():
            if job == name and run["start"] >= began:
                shutil.copy(path, f"{NOTES}/{name}-{part}.json")


def work(name, part, anyway, folder, done):
    job = JOBS[name]
    shutil.rmtree(folder, ignore_errors=True)
    os.makedirs(f"{folder}/us")
    patiently(borders)
    now = patiently(live)
    if job.edition:
        done.newest = patiently(function(job.edition))
        print(f"{name}: the newest edition is {done.newest}", flush=True)
        if not anyway and patiently(lambda: same_edition(name, now, done.newest)):
            print(f"{name}: nothing new", flush=True)
            return
    codes = [c for c in mine(job, part, now) if "map" in now[c]]
    patiently(lambda: bring(job, codes, now))
    list_before = load(PLACES).get("streets") if job.lists else None
    town = {p: load(p) for kind in job.town if os.path.exists(p := f"{TOWN}/{kind}.json.gz")}
    made = patiently(lambda: function(job.run)(codes, part, now))
    if job.lists:
        new_list(list_before, made, folder)
        return
    send, done.newest = patiently(lambda: compare(name, part, codes, now))
    for path in (p for files in send.values() for p in files):
        shutil.copy(path, f"{folder}/us")
    for path, old in town.items():  # New York, whose files live in this repository
        new = load(path)
        if unchanged(old, new):
            continue
        if wrong := older({"nyc": old}, {"nyc": new}, job) + problems({"nyc": old}, {"nyc": new}, job):
            raise Refused(records.LOOKS_WRONG, f"{name}: {path} does not look right, so nothing may go up: {wrong}")
        os.makedirs(f"{folder}/repo", exist_ok=True)
        shutil.copy(path, f"{folder}/repo")
    print(f"{name} {part}: files of {len(send)} counties may go up", flush=True)


SAMPLE = 60  # files of the search list that are compared: so many of the largest, and as many from a to z


def new_list(old, mark, out):
    """The search list of streets beside the live one. Its folder is named after what is in it, so the same name means the same list."""
    if mark == old:
        print("streets: the list is the same as before", flush=True)
        return
    folder = f"{US}/streets/{mark}"
    names = sorted(os.listdir(folder))
    large = sorted(names, key=lambda n: -os.path.getsize(f"{folder}/{n}"))[:SAMPLE]
    picked = sorted({*large, *names[:: max(1, len(names) // SAMPLE)]})
    count, both = lambda d: len(d) - ("" in d), []
    for n in picked:
        try:
            both.append(
                (count(unzipped(patiently(lambda n=n: site(f"streets/{old}/{n}")[0]))), count(load(f"{folder}/{n}")))
            )
        except Trouble as error:
            if error.why != "a source answered 404":  # a beginning that no street had before
                raise
    was, now = (sum(c) for c in zip(*both)) if both else (0, 0)
    print(f"streets: {len(names):,} files. In {len(both)} of them {was:,} names before, {now:,} now", flush=True)
    if len(both) < len(picked) / 2 or now < (1 - FEWER) * was:
        raise Refused(records.LOOKS_WRONG, "The search list of streets lost too many names, so nothing may go up")
    shutil.copytree(folder, f"{out}/us/streets/{mark}")
    os.makedirs(f"{out}/repo")
    with open(f"{out}/repo/streets.txt", "w") as f:
        f.write(mark)


# Publishing. Nothing of what a build says about itself is believed here but files with names we know.
def codes_in(folder, ends):
    """{state: [county codes]} of the files of one kind in a folder."""
    out = {}
    for n in sorted(os.listdir(folder)):
        if m := re.fullmatch(rf"((\d\d)\d{{3}})\.{re.escape(ends[0])}", n):
            out.setdefault(m[2], []).append(m[1])
    return out


def noted(path):
    """The record in a file, or None."""
    try:
        with open(path) as f:
            return records.clean(json.load(f))
    except (OSError, ValueError):
        return None


def together(name, parts, at):
    """One record of a job from those of its parts. A part without any ended before it could say why."""
    found, missing = [], []
    for part in parts:
        run = noted(f"{NOTES}/{name}-{part}.json")
        found.append(run) if run else missing.append(part)
    failed = [r for r in found if not r["ok"]]
    blank = {"start": records.stamp(at), "seconds": 0}
    return {
        **blank,
        "start": min((r["start"] for r in found), default=blank["start"]),
        "seconds": sum(r["seconds"] for r in found),
        "ok": not failed and not missing,
        "reason": failed[0]["reason"] if failed else records.CUT_OFF if missing else None,
        "newest": newest(r["newest"] for r in found),
        "next": next_day(JOBS[name], at.date()),
    }


def send(store, name, part, touched):
    """Uploads the files of one part. Returns (files, bytes)."""
    from . import sync

    job, folder = JOBS[name], f"{MADE}/{name}-{part}/us"
    if not os.path.exists(f"{MADE}/{name}-{part}/{ALL_WELL}"):
        raise Trouble(records.LATER_STEP, "what was built did not arrive here")
    if not os.path.isdir(folder) or not os.listdir(folder):  # nothing new. An empty folder is not handed over at all
        return 0, 0
    if job.lists:
        (mark,) = [n for n in os.listdir(f"{folder}/streets") if re.fullmatch(r"[0-9a-f]{10}", n)]
        os.makedirs("raw", exist_ok=True)
        with gzip.open("raw/places.json.gz", "wt") as f:
            json.dump({"streets": mark}, f)
        sizes = [os.path.getsize(p) for p in glob.glob(f"{folder}/streets/{mark}/*")]
        files = sync.streets(store, folder, "raw/places.json.gz")
        return files, sum(sizes) if files else 0
    sent = [0, 0]
    allowed = {c for c in mine(job, part, [n[:5] for n in os.listdir(folder)])}
    for kind, ends in endings(name).items():
        index = tuple(e for e in ends if e.endswith(".json.gz"))

        def ready(at, index=index):
            found = function(job.ready)(at) if job.ready else codes_in(at, index)
            return {s: some for s, codes in found.items() if (some := [c for c in codes if c in allowed])}

        files, size = sync.sync(store, folder, parts={kind: sync.PARTS.get(kind, ends)}, ready=ready, touched=touched)
        sent = [sent[0] + files, sent[1] + size]
    return tuple(sent)


def upload(store, planned, at=None):
    """Sends the files of all parts, and then the records. One that fails does not stop the others. Returns the jobs that failed."""
    from . import sync

    at, failed = at or records.now(), []
    parts = collections.defaultdict(list)
    for p in planned:
        if p["job"] in JOBS and p["part"] in JOBS[p["job"]].parts:
            parts[p["job"]].append(p["part"])
    os.makedirs(DONE, exist_ok=True)
    good = []
    for name, some in parts.items():
        run, touched, sent = together(name, some, at), set(), [0, 0]
        for part in some:
            run_of_part = noted(f"{NOTES}/{name}-{part}.json")
            if not run_of_part or not run_of_part["ok"]:
                continue
            try:
                files, size = send(store, name, part, touched)
                sent = [sent[0] + files, sent[1] + size]
            except Exception as error:
                print(f"{name} {part}: {error}", flush=True)
                run.update(ok=False, reason=records.reason(error))
        run.update(counties=len(touched) or None, files=sent[0], bytes=sent[1])
        print(f"{name}: {sent[0]} files, {sent[1] / 1e6:.1f} MB sent, {len(touched)} counties", flush=True)
        records.put(name, run)
        with open(f"{DONE}/{name}.json", "w") as f:
            json.dump({"job": name, **run}, f)
        (good if run["ok"] else failed).append(name)
    records.send(store, at=at)
    sync.count(store)
    with open(f"{DONE}/good.txt", "w") as f:
        f.write("\n".join(good))
    return failed


def review(planned):
    """Puts the files that live in this repository in their places, after the rest is in storage. Returns whether there are any."""
    with open(f"{DONE}/good.txt") as f:
        good = f.read().split()
    found = []
    for name in sorted({p["job"] for p in planned} & set(good) & set(JOBS)):
        for part in JOBS[name].parts:
            folder = f"{MADE}/{name}-{part}/repo"
            if JOBS[name].lists and os.path.exists(f"{folder}/streets.txt"):
                with open(f"{folder}/streets.txt") as f:
                    mark = f.read()
                if not re.fullmatch(r"[0-9a-f]{10}", mark):
                    sys.exit("This is no name of a search list")
                body = json.dumps({**load(PLACES), "streets": mark}, separators=(",", ":")).encode()
                with open(PLACES, "wb") as f:
                    f.write(gzip.compress(body, 9, mtime=0))
                found.append(PLACES)
            for kind in JOBS[name].town:
                if os.path.exists(f"{folder}/{kind}.json.gz"):
                    json.dumps(load(f"{folder}/{kind}.json.gz"))  # a whole file, or it stops here
                    shutil.copy(f"{folder}/{kind}.json.gz", f"{TOWN}/{kind}.json.gz")
                    found.append(f"{TOWN}/{kind}.json.gz")
    print("\n".join(found))
    return found


def tell(planned, at=None, gh=records.gh, log=""):
    """One issue for each job in trouble. Without a record from the upload, a job that was planned has failed."""
    at, new = at or records.now(), []
    for name in sorted({p["job"] for p in planned} & set(JOBS)):
        late = {"start": records.stamp(at), "ok": False, "reason": records.CUT_OFF, "next": next_day(JOBS[name], at.date())}  # fmt: skip
        new.append((name, noted(f"{DONE}/{name}.json") or records.clean(late)))
    runs = records.add(records.read(records.live()), new)
    records.tell(runs, at, gh=gh, log=log, mine={name for name, _ in new})


def main(args):
    what, rest = args[:1], args[1:]
    if what == ["plan"]:
        only = rest[0] if rest else ""
        print(json.dumps(plan(only, body=None if only else records.live()), separators=(",", ":")))
    elif what == ["build"] and rest:
        build(*[a for a in rest if a != "--anyway"][:2], anyway="--anyway" in rest)
    elif what == ["upload"] and rest:
        from . import sync

        if failed := upload(sync.R2(), json.loads(rest[0])):
            sys.exit(f"Did not work: {', '.join(failed)}. What was live before is still there")
    elif what == ["review"] and rest:
        review(json.loads(rest[0]))
    elif what == ["tell"]:
        tell(json.loads(rest[0]) if rest and rest[0] else [], log=records.log())
    else:
        sys.exit(__doc__)


if __name__ == "__main__":
    main(sys.argv[1:])
