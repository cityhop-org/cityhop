"""What each job did, for anyone to read: one small record when a job ends, also when it fails.

    with records.job("water") as done: ...      around the work of a job. Writes raw/records/<job>-<start>.json
    python -m pipeline.records send             adds the waiting records to status/jobs.json in storage. pipeline.sync does this by itself
    python -m pipeline.records tell sold=failure    opens an issue for a job in trouble, and closes it when all is well again

The last ten runs of each job are kept, newest first. A new job needs one entry in JOBS. A record holds only numbers, dates and words
from the lists in this file, never the text of an error: that could name a folder, a person or an address with a key in it.

status/jobs.json: {"made": time, "jobs": [{"id", "name", "where", "old_after": days or null, "runs": [{"start": time, "seconds",
"ok", "reason": text or null, "counties", "files", "bytes": numbers or null, "newest": date in the data or null, "next": day or null}]}]}"""

import contextlib
import datetime
import glob
import gzip
import hashlib
import http.client
import json
import os
import random
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request

WAITING, KEY = "raw/records", "status/jobs.json"
LIVE = "https://cityhop.cityhop.workers.dev/us/" + KEY
KEEP = 10  # runs of each job
PATIENCE = 3  # days a scheduled job may be late: GitHub starts them when it has room
SAME_RUN = datetime.timedelta(hours=4)  # a record younger than this is from the workflow that is running now
TRIES = 8  # how often an upload tries to change a list that others change too
GITHUB, HAND = "On GitHub", "By hand"


def about(name, cron=None, files=(), old_after=None, how=""):
    """cron: as in the workflow, for a job that GitHub starts. files: what it writes. old_after: days after which its newest data is
    older than it should be, None when the source gives no date. how: what to run."""
    return {"name": name, "cron": cron, "files": files, "old_after": old_after, "how": how}


SOLD, NEW_YORK = "41 8 8 * *", "17 9 6 * *"
JOBS = {
    # Connecticut publishes once a year, and then up to a year late.
    "sold": about("Homes sold", SOLD, ["sold/?????.sold.json.gz"], 730, "make sold"),
    "sold-upload": about("Homes sold, upload", SOLD, how="the workflow data ingestion"),
    "new-york": about("New York", NEW_YORK, ["public-data/nyc/*"], 120, "the workflow monthly data update"),
    "upload": about("Upload to storage", how="make sync"),
    "map": about("Streets and buildings", None, ["us/?????.pack", "us/?????.json.gz"], 200, "make us"),
    "water": about("Water and beaches", None, ["us/?????.water.json.gz"], 730, "make water"),
    "addr": about("House numbers", None, ["us/?????.addr.json.gz"], 730, "make addresses"),
    "points": about(
        "Exact house numbers", None, ["us/?????.points.pack", "us/?????.points.json.gz"], how="make points"
    ),
    "streets": about("Search list of streets", None, ["us/streets/*/*.json.gz"], 730, "make addresses"),
    "names": about("Search list of places", None, ["us/names/*/*.json.gz"], 200, "make names"),
    "around": about("Typical prices and zip codes", None, ["us/?????.around.json.gz"], 100, "make around"),
    "near": about("What's nearby", None, ["us/?????.near.json.gz"], 200, "make nearby"),
    "schools": about("Schools", None, ["us/?????.schools.json.gz"], 730, "make schools"),
    "districts": about("School districts", None, ["us/?????.districts.json.gz"], 730, "make districts"),
    "zones": about("School zones", None, ["us/?????.zones.json.gz"], 730, "make zones"),
    "people": about(
        "Around here, from the Census",
        None,
        ["us/?????.people.json.gz", "us/?????.ethnicity.json.gz"],
        1460,
        "make people",
    ),
    "photo": about("Aerial photos", None, ["us/?????.photo.pack", "us/?????.photo.json.gz"], how="make photos"),
    "objects": about("Street lights, signs and bins", None, ["us/?????.objects.json.gz"], how="pipeline.mapillary"),
    "roofs": about("Measured heights", None, ["us/?????.roofs.json.gz"], how="pipeline.laser"),
    "trees": about("Measured trees", None, ["us/?????.trees.pack", "us/?????.trees.json.gz"], how="pipeline.trees"),
    "roads": about("Main roads as a network", None, ["us/?????.roads.json.gz"], 200, "make roads"),
    "ways": about("Streets as a network", None, ["us/?????.ways.pack", "us/?????.ways.json.gz"], 200, "make ways"),
    "facts": about(
        "Size, rooms and year built", None, ["facts/?????.facts.pack", "facts/?????.facts.json.gz"], 1100, "make facts"
    ),
    "facts-upload": about("Size, rooms and year built, upload", how="pipeline.facts upload"),
    "layers": about("Map layers of towns", None, ["layers/*/*.json"], how="make sources"),
}

# Why a job did not work, in the only words that are ever published.
LOOKS_WRONG = "the new data looked wrong beside the old"
OLD = "the new data was older than what is live"
NEWER = "a newer edition is out, and the code has to be told about it"
LICENCE = "the source changed its licence"
TOO_LARGE = "storage would grow past our limit"
KEY_FOUND = "a file looked as if it held a key"
NOT_CHECKED = "the files could not be checked for keys"
NO_ANSWER = "a source did not answer"
STORAGE = "storage did not take the files"
BUSY = "other uploads kept changing the same list"
CLASH = "another upload changed the map of the same county"
WENT_BACK = "new files were broken on the site, so the version from before is live again"
NOT_BACK = "new files were broken on the site, and somebody else had published since, so nothing went back"
NOT_SEEN = "the new files are live, but the site could not be asked whether they are good"
STOPPED = "it was stopped by hand"
BROKE = "it stopped with an error"
CUT_OFF = "it ended before it could say why"
LATER_STEP = "a later step failed"
WORDS = {
    LOOKS_WRONG,
    OLD,
    NEWER,
    LICENCE,
    TOO_LARGE,
    KEY_FOUND,
    NOT_CHECKED,
    NO_ANSWER,
    STORAGE,
    BUSY,
    CLASH,
    WENT_BACK,
    NOT_BACK,
    NOT_SEEN,
    STOPPED,
    BROKE,
    CUT_OFF,
    LATER_STEP,
}
WITH_NUMBER = re.compile(r"a source answered \d{3}|\d{1,5} count(y|ies) did not work")
DATE = re.compile(r"\d{4}(-\d{2}(-\d{2})?)?")
TIME = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z")


class Trouble(RuntimeError):
    """Stops a job. why is one of the words above and is published, the text is only for whoever reads the log."""

    def __init__(self, why, text):
        super().__init__(text)
        self.why = why


class Refused(SystemExit):
    """The same for what is no mistake in our code, so without the list of where it happened."""

    def __init__(self, why, text):
        super().__init__(text)
        self.why = why


def wait(turn):
    """Before trying again. Not the same for two uploads, or they would meet again."""
    time.sleep(random.uniform(1, 2 + turn))


def reason(error):
    if why := getattr(error, "why", None):
        return why
    if isinstance(error, KeyboardInterrupt):
        return STOPPED
    if isinstance(error, urllib.error.HTTPError):
        return f"a source answered {error.code}"
    library = type(error).__module__.split(".")[0]
    if (
        isinstance(error, (urllib.error.URLError, TimeoutError, ConnectionError, http.client.HTTPException))
        or library == "urllib3"
    ):
        return NO_ANSWER
    if library in ("botocore", "boto3"):
        return STORAGE
    return BROKE


def now():
    return datetime.datetime.now(datetime.UTC)


def stamp(moment):
    return moment.strftime("%Y-%m-%dT%H:%M:%SZ")


def moment(text):
    return datetime.datetime.strptime(text, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=datetime.UTC)


def next_run(cron, after):
    """The day GitHub starts it next. Our schedules are all "minute hour day * *"."""
    if not cron:
        return None
    minute, hour, day = map(int, cron.split()[:3])
    at = after.replace(day=day, hour=hour, minute=minute, second=0, microsecond=0)
    if at <= after:
        at = at.replace(year=at.year + at.month // 12, month=at.month % 12 + 1)
    return at.date().isoformat()


def last_day(date):
    """The last day that '2025', '2025-09' or '2025-09-30' can mean."""
    parts = [int(p) for p in date.split("-")]
    if len(parts) == 3:
        return datetime.date(*parts)
    year, month = parts[0], parts[1] if len(parts) == 2 else 12
    if not 1 <= month <= 12:
        raise ValueError(date)
    return datetime.date(year + month // 12, month % 12 + 1, 1) - datetime.timedelta(days=1)


def is_date(x):
    try:
        return isinstance(x, str) and bool(DATE.fullmatch(x)) and bool(last_day(x))
    except ValueError:
        return False


def clean(run):
    """The record with only the fields and words that may be public, or None when it is no record."""
    number = lambda x: x if type(x) is int and x >= 0 else None
    why = run.get("reason") if isinstance(run, dict) else None
    if not isinstance(run, dict) or not isinstance(run.get("start"), str) or not TIME.fullmatch(run["start"]):
        return None
    if type(run.get("ok")) is not bool:
        return None
    return {
        "start": run["start"],
        "seconds": number(run.get("seconds")) or 0,
        "ok": run["ok"],
        "reason": None if run["ok"] else why if why in WORDS or WITH_NUMBER.fullmatch(str(why)) else BROKE,
        **{k: number(run.get(k)) for k in ("counties", "files", "bytes")},
        "newest": run.get("newest") if is_date(run.get("newest")) else None,
        "next": run.get("next") if is_date(run.get("next")) else None,
    }


def look(name):
    """{file: what tells this version of it from another}. New York's files are few and are all written again, so there it is the content."""
    found = {}
    for path in (p for pattern in JOBS[name]["files"] for p in glob.glob(pattern)):
        if name == "new-york":
            with open(path, "rb") as f:
                found[path] = hashlib.sha256(f.read()).digest()
        else:
            s = os.stat(path)
            found[path] = s.st_size, s.st_mtime_ns
    return found


class Done:
    """What a job can say about itself while it runs."""

    def __init__(self):
        self.counties = self.files = self.bytes = self.newest = self.why = None
        self.skip = False  # nothing worth a record happened

    def changed(self, counties, files, size):
        self.counties, self.files, self.bytes = counties, files, size

    def missed(self, count):
        """So many counties failed while the others went on."""
        if count:
            self.why = f"{count} {'county' if count == 1 else 'counties'} did not work"


def put(name, run):
    os.makedirs(WAITING, exist_ok=True)
    with open(f"{WAITING}/{name}-{re.sub('[^0-9]', '', run['start'])}.json", "w") as f:
        json.dump({"job": name, **run}, f)


@contextlib.contextmanager
def job(name, newest=None, real=True):
    """Writes the record of what happens inside. newest(files written) gives the newest date in the data. real=False, for a trial that
    writes somewhere else, leaves no record."""
    done, start, clock = Done(), now(), time.monotonic()
    before = look(name) if real else {}

    def end(why):
        if not real or (done.skip and not why):
            return
        try:
            wrote = [p for p, mark in look(name).items() if before.get(p) != mark]
            if JOBS[name]["files"]:
                codes = {m[0] for p in wrote if (m := re.match(r"\d{5}(?=\.)", os.path.basename(p)))}
                done.changed(len(codes) or None, len(wrote), sum(map(os.path.getsize, wrote)))
            if newest and wrote and not why:
                try:
                    done.newest = newest(sorted(wrote))
                except Exception as error:  # a date we cannot read must not turn good work into a failure
                    print(f"{name}: no date found in the data ({error})", flush=True)
            run = {
                "start": stamp(start),
                "seconds": round(time.monotonic() - clock),
                "ok": not why,
                "reason": why,
                "counties": done.counties,
                "files": done.files,
                "bytes": done.bytes,
                "newest": done.newest,
                "next": next_run(JOBS[name]["cron"], now()),
            }
            put(name, clean(run))
        except OSError as error:
            print(f"{name}: its record could not be written ({error})", flush=True)

    try:
        yield done
    except BaseException as error:
        end(None if isinstance(error, SystemExit) and not error.code else reason(error))
        raise
    end(done.why)


def waiting():
    """[(file, job, record)] not sent yet, oldest first. A file that is no record is passed over."""
    out = []
    for path in glob.glob(f"{WAITING}/*.json"):
        try:
            with open(path) as f:
                found = json.load(f)
        except (OSError, ValueError):
            continue
        run = clean(found)
        if run and found.get("job") in JOBS:
            out.append((path, found["job"], run))
    return sorted(out, key=lambda r: r[2]["start"])


def read(body):
    """{job: its runs, newest first} from status/jobs.json. Nothing when there is none yet or it cannot be read."""
    try:
        jobs = json.loads(body)["jobs"] if body else []
        return {j["id"]: [r for r in map(clean, j["runs"]) if r] for j in jobs}
    except (ValueError, KeyError, TypeError):
        print("The list of jobs cannot be read, so it starts again", flush=True)
        return {}


def add(runs, more):
    """more: [(job, record)]. The same run never counts twice."""
    out = {k: list(v) for k, v in runs.items()}
    for name, run in more:
        out[name] = [r for r in out.get(name, []) if r["start"] != run["start"]] + [run]
    return {k: sorted(v, key=lambda r: r["start"], reverse=True)[:KEEP] for k, v in out.items()}


def planned(name, runs):
    """Whether GitHub starts it. The jobs of jobs.py have no cron of their own: their last run says when the next one is, if it was no run by hand."""
    return bool(JOBS[name]["cron"] or runs and runs[0]["next"])


def public(runs, at):
    jobs = [
        {
            "id": k,
            "name": j["name"],
            "where": GITHUB if j["cron"] or planned(k, runs.get(k)) else HAND,
            "old_after": j["old_after"],
            "runs": runs.get(k, []),
        }
        for k, j in JOBS.items()
    ]
    return {"made": stamp(at), "jobs": jobs}


def settle(runs, results, at):
    """results: {job: how its part of the workflow ended}. GitHub knows about a failure that the job itself could not write down."""
    for name, result in results.items():
        if result not in ("failure", "cancelled"):
            continue
        last = next(iter(runs.get(name, [])), None)
        if last and at - moment(last["start"]) > SAME_RUN:
            last = None
        if last and not last["ok"]:
            continue  # it said so itself
        blank = {"start": stamp(at), "next": next_run(JOBS[name]["cron"], at)}
        runs = add(runs, [(name, clean({**(last or blank), "ok": False, "reason": LATER_STEP if last else CUT_OFF}))])
    return runs


def send(store, results=None, at=None):
    """Adds the waiting records to the public list. Returns how many runs it learned something new about."""
    at, new = at or now(), waiting()
    for turn in range(TRIES):
        body, tag = store.read(KEY)
        old = read(body)
        runs = settle(add(old, [(name, run) for _, name, run in new]), results or {}, at)
        fresh = sum(r not in old.get(k, []) for k, v in runs.items() for r in v)
        text = json.dumps(public(runs, at), separators=(",", ":")).encode()
        if not fresh or store.replace(KEY, text, "public, max-age=60", tag):
            break
        wait(turn)  # another upload was quicker: add ours to its list
    else:
        raise Trouble(BUSY, "Other uploads kept changing the list of jobs")
    for path, *_ in new:
        os.remove(path)
    return fresh


def inside(files, get):
    """The newest date in these files. get finds it in the content of one."""
    found = []
    for path in files:
        if path.endswith(".json.gz"):
            with gzip.open(path) as f:
                found.append(get(json.load(f)))
    return max(found)


def troubles(name, runs, at):
    """What is wrong with a job, in words. An empty list: nothing. None: we do not know."""
    if not runs:
        return None
    j, last, out = JOBS[name], runs[0], []
    # A run by hand in between is no reason to forget when GitHub should have started it.
    due = next((r["next"] for r in runs if r["next"]), None)
    if planned(name, runs) and not last["ok"]:
        out.append(f"The run of {last['start'][:10]} did not work: {last['reason']}.")
    if due and last["start"][:10] < due and at.date() > last_day(due) + datetime.timedelta(days=PATIENCE):
        out.append(f"It should have run on {due}, and did not.")
    newest = next((r["newest"] for r in runs if r["newest"]), None)
    if j["old_after"] and newest and (at.date() - last_day(newest)).days > j["old_after"]:
        out.append(f"Its newest data is from {newest}. It should be at most {j['old_after']} days old.")
    return out


def gh(*args, text=None):
    return subprocess.run(["gh", *args], input=text, capture_output=True, text=True, check=True).stdout


def log():
    """Where the log of this run on GitHub is."""
    return "{}/{}/actions/runs/{}".format(
        *(os.environ.get(f"GITHUB_{k}", "") for k in ("SERVER_URL", "REPOSITORY", "RUN_ID"))
    )


def tell(runs, at, gh=gh, log="", mine=()):
    """One open issue for each job in trouble, brought up to date when its trouble changes, and closed when it is well again. A job we know
    nothing about is left as it is. mine: the jobs of jobs.py that ran just now."""
    found = json.loads(gh("issue", "list", "--state", "open", "--limit", "1000", "--json", "number,title,author,body"))
    # Anyone can open an issue with our title. Only our own count.
    ours = [(i["title"], i["number"]) for i in found if i["author"].get("login") == "app/github-actions"]
    said = {i["number"]: i.get("body") or "" for i in found}
    for name, j in JOBS.items():
        wrong, title = troubles(name, runs.get(name), at), f"Data job needs a look: {j['name']}"
        numbers = [str(n) for t, n in ours if t == title]
        how = (
            j["how"]
            if j["cron"] or not planned(name, runs.get(name))
            else f"the workflow data jobs, with the name {name}"
        )
        lines = [
            *(wrong or []),
            "",
            f"Run again: {how}.",
            *([f"What it said: {log}"] if log and (not mine or name in mine) else []),
        ]
        lines += ["", "This issue closes by itself when a later check finds all well. See docs/storage.md."]
        if wrong and not numbers:
            gh("issue", "create", "--title", title, "--label", "data", "--body-file", "-", text="\n".join(lines))
            print("opened:", title)
        for n in numbers if wrong else []:
            if not all(line in said[int(n)] for line in wrong):
                gh("issue", "edit", n, "--body-file", "-", text="\n".join(lines))
                print("brought up to date:", title)
        if wrong == []:
            for n in numbers:
                gh("issue", "close", n, "--comment", "It works again." + (f" {log}" if log else ""))
                print("closed:", title)


def live():
    """The public list, for the check on GitHub, which has no key. Nothing when the site has none yet."""
    try:
        ask = urllib.request.Request(LIVE, headers={"User-Agent": "cityhop-check"})
        with urllib.request.urlopen(ask, timeout=30) as answer:
            return answer.read(1_000_000)
    except OSError as error:
        print(f"The public list did not come: {error}")
        return None


def main(args):
    results, at = dict(a.split("=", 1) for a in args[1:]), now()
    if args[:1] == ["send"]:
        from . import sync

        print(send(sync.R2(), results, at), "records sent")
    elif args[:1] == ["tell"]:
        runs = add(read(live()), [(name, run) for _, name, run in waiting()])
        tell(settle(runs, results, at), at, log=log())
    else:
        sys.exit(__doc__)


if __name__ == "__main__":
    main(sys.argv[1:])
