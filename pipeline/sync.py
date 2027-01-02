"""Keep the finished counties in R2 up to date.

python -m pipeline.sync              upload what changed, once
python -m pipeline.sync watch        the same every two minutes, while counties are being built
python -m pipeline.sync lists        only the lists for the search box: streets and places
python -m pipeline.sync dates 13     which earlier versions of a state exist. 13 is Georgia, see docs/storage.md
python -m pipeline.sync back 13 <date>   make an earlier version live again
python -m pipeline.sync unused [13]  lists files that no version needs. Only reads
python -m pipeline.sync clean [13] --delete   deletes those. There is no way back

Files are never overwritten: a changed county gets a new name, made from its content, and versions/<state>.json says which
names are live. That list goes up last, so a stopped upload is never visible. The list it replaces is kept in history/.
Several uploads may run at once: a list is only replaced when it is still the one that was read, else the change is made again on the
new one (publish). Then some of the new files are fetched from the live site. When they are broken, the version from before goes back.
The key comes from the environment (R2_ACCOUNT, R2_BUCKET, R2_KEY_ID, R2_SECRET) and should only reach this one bucket.
Everything sent here is public, so gitleaks looks for keys and passwords in it first."""

import contextlib
import datetime
import gzip
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor

from . import live as site
from . import match, records
from .records import Trouble

US, PLACES, MEMORY = "us", "web/us-places.json.gz", "raw/us/sync.json"
PARTS = {
    "map": ("pack", "json.gz"),
    "find": ("find.json.gz",),
    "around": ("around.json.gz",),
    "photo": ("photo.pack", "photo.json.gz"),
    "water": ("water.json.gz",),
    "addr": ("addr.json.gz",),
    "points": ("points.pack", "points.json.gz"),
    "objects": ("objects.json.gz",),
    "roofs": ("roofs.json.gz",),
    "origins": ("origins.json.gz",),
    "near": ("near.json.gz",),
    "schools": ("schools.json.gz",),
    "districts": ("districts.json.gz",),
    "zones": ("zones.json.gz",),
    "people": ("people.json.gz",),
    "ethnicity": ("ethnicity.json.gz",),
    "gates": ("gates.json.gz",),
    "parts": ("parts.json.gz",),
    "trees": ("trees.pack", "trees.json.gz"),
    "ways": ("ways.pack", "ways.json.gz"),
    "roads": ("roads.json.gz",),
}  # what goes up together
KINDS = {
    "map": "Streets and buildings",
    "find": "Search inside a county",
    "around": "Prices, zip codes, small map",
    "photo": "Aerial photos",
    "water": "Water and beaches",
    "addr": "House numbers",
    "points": "Exact house numbers",
    "objects": "Street lights, signs and bins",
    "roofs": "Measured heights",
    "origins": "Where heights and trees are from",
    "near": "What's nearby",
    "schools": "Schools",
    "districts": "School districts",
    "zones": "School zones",
    "people": "Around here, from the Census",
    "ethnicity": "Race and ethnicity of areas, from the Census",
    "gates": "Gates",
    "parts": "Buildings in parts",
    "trees": "Measured trees",
    "ways": "Streets as a network",
    "roads": "Main roads as a network",
    "sold": "Homes sold",
    "facts": "Size, rooms and year built",
    "streets": "Search list of streets",
    "names": "Search list of places",
    "versions": "Lists of what is live",
    "history": "Earlier lists of what was live",
    "status": "Live numbers",
}  # the first folder of a file's name, in words for the page with live numbers
STORED = "status/storage.json"
FOREVER = "public, max-age=31536000, immutable"
SHORT = "public, max-age=60"
FITTING = {"map", *match.KINDS}  # these go by a building's place in the map, so they have to come from the same build
KEEP_DAYS, KEEP_LAST = (
    90,
    5,
)  # an earlier version can come back for so many days after it was replaced, and the last few always
WAIT_DAYS = 7  # a file younger than this may belong to an upload that is still running
MOST_GB = 40  # stop before the bucket holds more than this: under a dollar a month. R2 has no limit of its own


def check(paths):
    """Stops when one of these files holds something that looks like a key. Packs are left out: they are numbers and pictures."""
    paths = [p for p in paths if not p.endswith(".pack")]
    if not paths:
        return
    if not shutil.which("gitleaks"):
        raise Trouble(
            records.NOT_CHECKED, "gitleaks is not installed, so the files cannot be checked for keys. Nothing was sent"
        )
    scan = subprocess.Popen(
        ["gitleaks", "stdin", "--redact", "--no-banner", "--log-level", "error", "--exit-code", "9"],
        stdin=subprocess.PIPE,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        for path in paths:
            with open(path, "rb") as f:
                body = f.read()
            scan.stdin.write(gzip.decompress(body) if path.endswith(".gz") else body)
            scan.stdin.write(b"\n")
        scan.stdin.close()
    except BrokenPipeError:  # it stopped reading: its exit code says why
        pass
    code = scan.wait()
    if code == 9:
        raise Trouble(
            records.KEY_FOUND,
            f"Something in these {len(paths)} files looks like a key or password. Nothing of them was sent. First: {paths[0]}",
        )
    if code:
        raise Trouble(records.NOT_CHECKED, f"gitleaks could not check the files ({code}). Nothing was sent")


class R2:
    check, opens, seen = staticmethod(check), staticmethod(site.opens), staticmethod(site.seen)

    def __init__(self):
        import boto3
        from botocore.config import Config

        missing = [k for k in ("R2_ACCOUNT", "R2_BUCKET", "R2_KEY_ID", "R2_SECRET") if not os.environ.get(k)]
        if missing:
            sys.exit("Not set: " + ", ".join(missing) + ". See docs/storage.md")
        self.bucket = os.environ["R2_BUCKET"]
        self.s3 = boto3.client(
            "s3",
            endpoint_url=f"https://{os.environ['R2_ACCOUNT']}.r2.cloudflarestorage.com",
            region_name="auto",
            aws_access_key_id=os.environ["R2_KEY_ID"],
            aws_secret_access_key=os.environ["R2_SECRET"],
            config=Config(retries={"max_attempts": 6, "mode": "standard"}),
        )

    def get(self, key):
        return self.read(key)[0]

    def read(self, key):
        """(what is in it, its tag), or (None, None) when it is not there. The tag changes with the content."""
        try:
            found = self.s3.get_object(Bucket=self.bucket, Key=key)
        except self.s3.exceptions.NoSuchKey:
            return None, None
        return found["Body"].read(), found["ETag"]

    def replace(self, key, body, cache, tag):
        """Writes only when the file still has this tag, or with None when there is no such file. Returns the new tag, or None when somebody
        else was quicker. R2 compares and writes in one step, and answers 412 when the tag is another:
        https://developers.cloudflare.com/r2/api/s3/conditional-operations/"""
        for turn in range(records.TRIES):
            try:
                return self.put(key, body, cache, **({"IfMatch": tag} if tag else {"IfNoneMatch": "*"}))["ETag"]
            except self.s3.exceptions.ClientError as error:
                code = error.response["ResponseMetadata"]["HTTPStatusCode"]
                if code == 429:  # one file takes about one write a second
                    records.wait(turn)
                    continue
                if code != 412:
                    raise
            # A write whose answer got lost is sent again by boto3, and then it is our own that is in the way.
            there, now = self.read(key)
            return now if there == body else None
        raise Trouble(records.STORAGE, f"{key} could not be written: too many writes at once")

    def delete(self, key):
        self.s3.delete_object(Bucket=self.bucket, Key=key)

    def changed(self, key):
        """When it was last written, None when it is gone."""
        try:
            return self.s3.head_object(Bucket=self.bucket, Key=key)["LastModified"]
        except self.s3.exceptions.ClientError as error:
            if error.response["ResponseMetadata"]["HTTPStatusCode"] == 404:
                return None
            raise

    def put(self, key, body, cache, **only_if):
        return self.s3.put_object(
            Bucket=self.bucket,
            Key=key,
            Body=body,
            CacheControl=cache,
            ContentType="application/json" if key.endswith(".json") else "application/octet-stream",
            **only_if,
        )

    def listed(self):
        """(name, size, when it was written) of every file."""
        pages = self.s3.get_paginator("list_objects_v2").paginate(Bucket=self.bucket)
        return ((o["Key"], o["Size"], o["LastModified"]) for page in pages for o in page.get("Contents", []))

    def size(self):
        return sum(size for _, size, _ in self.listed())

    def names(self, prefix):
        pages = self.s3.get_paginator("list_objects_v2").paginate(Bucket=self.bucket, Prefix=prefix)
        return sorted(o["Key"] for page in pages for o in page.get("Contents", []))


def fingerprint(paths, known):
    """Ten characters that change when any of these files do. known remembers files that were not touched since."""
    marks = [[p, os.path.getsize(p), os.stat(p).st_mtime_ns] for p in paths]
    old = known.get(paths[0])
    if old and old["marks"] == marks:
        return old["print"]
    h = hashlib.sha256()
    for p in paths:
        with open(p, "rb") as f:
            while block := f.read(1 << 20):
                h.update(block)
    known[paths[0]] = {"marks": marks, "print": h.hexdigest()[:10]}
    return known[paths[0]]["print"]


def finished(folder):
    """{state code: [county codes]} with every file in place. The index is written after the pack, so it means "done"."""
    out = {}
    for name in sorted(os.listdir(folder)):
        code = name[:5]
        if name == f"{code}.json.gz" and all(os.path.exists(f"{folder}/{code}.{e}") for e in ("pack", "find.json.gz")):
            out.setdefault(code[:2], []).append(code)
    return out


def missing(folder, code, live, parts, known):
    """A file about single buildings that is online but not here, when the map here is another than the one online. Nobody
    carried its values over to that map, see match.carried."""
    if "map" not in parts or "map" not in live:
        return None
    gone = [
        p for p in match.MEASURED if p in live and not all(os.path.exists(f"{folder}/{code}.{e}") for e in parts[p])
    ]
    changed = gone and fingerprint([f"{folder}/{code}.{e}" for e in parts["map"]], known) != live["map"]
    return " and ".join(gone) if changed else None


def packed(live):
    return json.dumps(live, separators=(",", ":"), sort_keys=True).encode()


def difference(old, new):
    """{county: {part: its new mark, or None when it goes}} for what differs between two lists of a state."""
    out = {}
    for code in old.keys() | new.keys():
        a, b = old.get(code, {}), new.get(code, {})
        if parts := {p: b.get(p) for p in a.keys() | b.keys() if a.get(p) != b.get(p)}:
            out[code] = parts
    return out


def changed(live, ours):
    """A list with this difference made to it."""
    out = {code: dict(parts) for code, parts in live.items()}
    for code, parts in ours.items():
        parts = {p: m for p, m in {**out.get(code, {}), **parts}.items() if m}
        out.pop(code, None)
        if parts:
            out[code] = parts
    return out


def clash(ours, theirs):
    """Counties where two uploads at once brought things that have to fit each other, such as a new map and heights for the old one."""
    fitting = lambda change, code: {p: m for p, m in change.get(code, {}).items() if p in FITTING}
    pairs = ((code, fitting(ours, code), fitting(theirs, code)) for code in sorted(ours))
    return [code for code, a, b in pairs if a and b and a != b and ("map" in a or "map" in b)]


def publish(store, state, raw, tag, new, now=None):
    """Makes `new` the live list of a state, made from `raw`, which had this tag. When somebody else has changed the list since, only what
    we changed is added to theirs. Returns (the list this replaced, the tag of ours), or (None, None) when there was nothing left to do."""
    name, old = f"versions/{state}.json", json.loads(raw) if raw else {}
    ours = difference(old, new)
    for turn in range(records.TRIES):
        if turn:
            records.wait(turn)
            raw, tag = store.read(name)
            live = json.loads(raw) if raw else {}
            if codes := clash(ours, difference(old, live)):
                raise Trouble(
                    records.CLASH,
                    f"{state}: another upload changed the map of {', '.join(codes)} at the same time, and ours may not fit it. Ours is not live. Run it again",
                )
            new = changed(live, ours)
            if raw and new == live:
                return None, None
        if raw:
            keep(store, state, raw, now)
        if made := store.replace(name, packed(new), SHORT, tag):
            return raw, made
        print(f"{state}: somebody else changed the list at the same time. Trying again with theirs", flush=True)
    raise Trouble(records.BUSY, f"Other uploads kept changing the list of {state}. Ours is not live. Run it again")


def keep(store, state, raw, now=None):
    """A list that is about to be replaced goes into history, never in place of another one from the same second."""
    name = f"history/{state}/{now or f'{datetime.datetime.now(datetime.UTC):%Y-%m-%dT%H%M%SZ}'}"
    while not store.replace(f"{name}.json", raw, FOREVER, None):
        name += "b"  # comes after the one without it


def look_again(store, state, files, raw, tag):
    """Some files of a list that just went live, as the live site gives them out. Broken ones: the list from before (raw) goes back, unless
    somebody else has published since. The broken list is not kept in history, so that nobody goes back to it."""
    if not files or not hasattr(store, "seen"):
        return
    broken, unsure = store.seen(files)
    if broken:
        what = f"{state}: the live site does not give out {', '.join(broken)} as it was sent."
        if tag and store.replace(f"versions/{state}.json", raw or b"{}", SHORT, tag):
            raise Trouble(records.WENT_BACK, f"{what} The version from before is live again")
        raise Trouble(
            records.NOT_BACK,
            f"{what} Somebody else has published since, so nothing was put back. Look at it, and if needed: python -m pipeline.sync back {state} <date>",
        )
    if unsure:
        raise Trouble(
            records.NOT_SEEN,
            f"{state} is live, but the site gave no answer about {', '.join(unsure)}, so they are not checked. Nothing was put back, and no other state was sent",
        )


def zones_near(jobs):
    """School zones far from their school: two schools with one name had become one, and that was live. Looks at every file, not at some."""
    for _, path in (j for j in jobs if j[0].startswith("zones/")):
        from . import us_zones  # which needs this file itself

        with gzip.open(path) as f:
            us_zones.believable(json.load(f), path)


def sync(store, folder=US, known=None, now=None, parts=PARTS, ready=finished, touched=None):
    """Upload what changed. Returns (files sent, bytes sent). touched: a set that learns which counties changed."""
    known = {} if known is None else known
    sent, held = [0, 0], store.size()
    for state, codes in ready(folder).items():
        raw, tag = store.read(f"versions/{state}.json")
        live = json.loads(raw) if raw else {}
        new, jobs = {code: dict(parts) for code, parts in live.items()}, []
        for code in codes:
            if gone := missing(folder, code, live.get(code, {}), parts, known):
                print(
                    f"{code}: not sent. {gone} is online and not in {folder}/, and may not fit the new map. Put it",
                    end=" ",
                )
                print("there and build the county again, so that its values are carried over", flush=True)
                continue
            for part, ends in parts.items():
                paths = [f"{folder}/{code}.{e}" for e in ends]
                if not all(map(os.path.exists, paths)):
                    continue
                mark = fingerprint(paths, known)
                if part in match.KINDS and (
                    live.get(code, {}).get(part) != mark
                    or live.get(code, {}).get("map") != new.get(code, {}).get("map")
                ):
                    if not os.path.exists(f"{folder}/{code}.pack"):
                        print(f"{code}: {part} has no map beside it to compare it with, left out", flush=True)
                        continue
                    if bad := match.unfit(folder, code, part):
                        print(
                            f"{code}: {part} was made for another version of the map ({len(bad)} squares), left out. Make it again",
                            flush=True,
                        )
                        new.get(code, {}).pop(part, None)
                        continue
                if live.get(code, {}).get(part) != mark:
                    new[code] = {**new.get(code, {}), part: mark}
                    jobs += [(f"{part}/{code}/{mark}.{e}", p) for e, p in zip(ends, paths)]

        more = sum(os.path.getsize(p) for _, p in jobs)
        if held + more > MOST_GB * 1e9:
            raise Trouble(
                records.TOO_LARGE,
                f"{state} would bring the bucket to {(held + more) / 1e9:.1f} GB, over the limit of {MOST_GB} GB. Nothing of it was sent",
            )
        held += more
        getattr(store, "check", lambda _: None)([p for _, p in jobs])
        zones_near(jobs)
        few = site.some(jobs) if hasattr(store, "seen") else []
        getattr(store, "opens", lambda _: None)(few)

        def send(job):
            with open(job[1], "rb") as f:
                body = f.read()
            store.put(job[0], body, FOREVER)
            return len(body)

        with ThreadPoolExecutor(6) as pool:
            sizes = list(pool.map(send, jobs))  # raises here if one failed, before the list changes
        if new != live:
            look_again(store, state, few, *publish(store, state, raw, tag, new, now))
            if touched is not None:
                touched |= {c for c in new if new[c] != live.get(c)}
            print(f"{state}: {len(jobs)} files, {sum(sizes) / 1e6:.1f} MB, {len(new)} counties live", flush=True)
        sent[0] += len(jobs)
        sent[1] += sum(sizes)
    return tuple(sent)


def streets(store, folder=US, places=PLACES, what="streets"):
    """Upload the list of US streets, or of places ("names"), that the page asks for. Its folder is named after its content, so only
    missing files are sent."""
    with gzip.open(places) as f:
        mark = json.load(f).get(what)
    if not mark or not os.path.isdir(f"{folder}/{what}/{mark}"):
        return 0
    there = set(store.names(f"{what}/{mark}/"))
    jobs = [n for n in sorted(os.listdir(f"{folder}/{what}/{mark}")) if f"{what}/{mark}/{n}" not in there]
    size = sum(os.path.getsize(f"{folder}/{what}/{mark}/{n}") for n in jobs)
    if jobs and store.size() + size > MOST_GB * 1e9:
        raise Trouble(
            records.TOO_LARGE,
            f"The list of {what} would bring the bucket over the limit of {MOST_GB} GB. Nothing of it was sent",
        )

    getattr(store, "check", lambda _: None)([f"{folder}/{what}/{mark}/{n}" for n in jobs])

    def send(name):
        with open(f"{folder}/{what}/{mark}/{name}", "rb") as f:
            store.put(f"{what}/{mark}/{name}", f.read(), FOREVER)

    with ThreadPoolExecutor(16) as pool:
        list(pool.map(send, jobs))
    return len(jobs)


def back(store, state, when, now=None):
    """Make the newest version from before or at `when` live. The one it replaces goes into history too. What somebody else publishes at the
    same moment stays."""
    choices = [n for n in store.names(f"history/{state}/") if n.split("/")[-1][: len(when)] <= when]
    if not choices:
        raise ValueError(f"no version of {state} from {when} or before")
    raw, tag = store.read(f"versions/{state}.json")
    publish(store, state, raw, tag, json.loads(store.get(choices[-1])), now)
    return choices[-1]


def needed(store, state, now):
    """(what the live list and the kept earlier ones of a state name, the earlier lists that are not kept). None when it has no live list:
    its first upload may be running."""
    raw = store.get(f"versions/{state}.json")
    if raw is None:
        return None, []
    earlier = store.names(f"history/{state}/")
    last = f"{now - datetime.timedelta(days=KEEP_DAYS):%Y-%m-%d}"
    # A name starts with the day it was replaced. One that does not is kept.
    old = [n for n in earlier[:-KEEP_LAST] if re.match(r"\d{4}-\d\d-\d\d", day := n.split("/")[-1]) and day[:10] < last]
    used = set()
    for body in (raw, *(store.get(n) for n in earlier if n not in old)):
        used |= {f"{part}/{code}/{mark}" for code, parts in json.loads(body).items() for part, mark in parts.items()}
    return used, old


def unused(store, states=(), now=None):
    """{state: [(name, size, when it was written)]} of what no live or kept version needs: first the lists that are too old to be kept, then the
    files. Only reads. Files that no list of a state could name, such as the search lists of the whole US, are never in it."""
    now = now or records.now()
    files = {}
    for name, size, at in store.listed():  # before the lists: what is published from here on is not in it
        if m := re.match(r"history/(\d\d)/|[a-z]+/(\d\d)\d{3}/[0-9a-f]{10}\.", name):
            files.setdefault(m[1] or m[2], []).append((name, size, at))
    out = {}
    for state in sorted(files):
        if states and state not in states:
            continue
        used, old = needed(store, state, now)
        if used is None:
            continue
        gone = lambda f: f[0] in old or (not f[0].startswith("history/") and f[0].split(".")[0] not in used)
        young = now - datetime.timedelta(days=WAIT_DAYS)
        if found := [f for f in files[state] if gone(f) and f[2] < young]:
            out[state] = sorted(found, key=lambda f: (not f[0].startswith("history/"), f[0]))
    return out


def clean(store, states=(), now=None):
    """Deletes what unused() finds, and returns (files, bytes). The lists of a state are read again right before, and each file is looked at once
    more: an upload may have brought it back."""
    now, count, total = now or records.now(), 0, 0
    for state, found in unused(store, states, now).items():
        used, old = needed(store, state, now)
        for name, size, at in found:  # the lists first: then a stopped run leaves no list whose files are gone
            needless = (
                name in old if name.startswith("history/") else used is not None and name.split(".")[0] not in used
            )
            written = store.changed(name) if needless else None
            if written and written.replace(microsecond=0) == at.replace(
                microsecond=0
            ):  # one file's own answer knows no milliseconds
                store.delete(name)
                count, total = count + 1, total + size
    return count, total


def count(store, now=None):
    """Writes status/storage.json: how many files of each kind there are and how large, earlier versions included. The name of a kind
    that is not in KINDS is not given away."""
    found = {}
    for key, size, _ in store.listed():
        name = KINDS.get(key.split("/")[0], "Other")
        files, total = found.get(name, (0, 0))
        found[name] = files + 1, total + size
    kinds = [{"name": k, "files": n, "bytes": size} for k, (n, size) in sorted(found.items())]
    made = records.stamp(now or records.now())
    store.put(STORED, json.dumps({"made": made, "kinds": kinds}, separators=(",", ":")).encode(), SHORT)


@contextlib.contextmanager
def recorded(store, name):
    """Around an upload: its record goes up with those of the jobs before it. When only that fails, the upload still counts."""
    try:
        with records.job(name) as done:
            yield done
    finally:
        try:
            if records.send(store):  # so not after a round of `watch` that found nothing: counting lists every file
                count(store)
        except Exception as error:
            print(f"The records or the count were not sent, they go with the next upload ({error})", flush=True)


def main(args):
    if args[:1] == ["clean"] and "--delete" not in args:
        sys.exit("Nothing was deleted. Look at the list of `unused` first, then add --delete. There is no way back")
    if args[:1] in (["clean"], ["unused"]) and not all(re.fullmatch(r"\d\d|--delete", a) for a in args[1:]):
        sys.exit("A state is two digits, such as 13")
    store = R2()
    if args[:1] == ["dates"]:
        print(
            "\n".join(n.split("/")[-1].removesuffix(".json") for n in store.names(f"history/{args[1]}/")) or "none yet"
        )
        return
    if args[:1] == ["back"]:
        print("live again:", back(store, args[1], args[2]))
        return
    if args[:1] == ["unused"]:
        found = unused(store, args[1:])
        for name, size, at in (f for of_state in found.values() for f in of_state):
            print(f"{at:%Y-%m-%d} {size:>12,} {name}")
        sizes = [size for of_state in found.values() for _, size, _ in of_state]
        print(
            f"{len(sizes):,} files that no live or kept version needs, {sum(sizes) / 1e6:,.1f} MB. Nothing was deleted"
        )
        return
    if args[:1] == ["clean"]:
        print("{:,} files deleted, {:,} bytes".format(*clean(store, [a for a in args[1:] if a != "--delete"])))
        return
    known, first, watching = {}, True, args[:1] == ["watch"]
    if os.path.exists(MEMORY):
        with open(MEMORY) as f:
            known = json.load(f)
    while True:
        with recorded(store, "upload") as done:
            files, size, touched = 0, 0, set()
            if first:
                for what in ("streets", "names"):
                    sent = streets(store, what=what)
                    print(sent, f"files of the list of {what} sent", flush=True)
                    files += sent
            if args[:1] != ["lists"]:
                found = sync(store, known=known, touched=touched)
                with open(MEMORY, "w") as f:
                    json.dump(known, f)
                print(time.strftime("%H:%M"), f"{found[0]} files, {found[1] / 1e6:.0f} MB sent", flush=True)
                files, size = files + found[0], found[1]
            done.changed(len(touched), files, size)
            done.skip = (
                watching and not files and not touched
            )  # else a quiet night would push out every run worth reading
        first = False
        if not watching:
            break
        time.sleep(120)


if __name__ == "__main__":
    main(sys.argv[1:])
