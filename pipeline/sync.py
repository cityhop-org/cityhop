"""Keep the finished counties in R2 up to date.

python -m pipeline.sync              upload what changed, once
python -m pipeline.sync watch        the same every two minutes, while counties are being built
python -m pipeline.sync lists        only the lists for the search box: streets and places
python -m pipeline.sync dates GA     which earlier versions of a state exist
python -m pipeline.sync back GA <date>   make an earlier version live again

Files are never overwritten: a changed county gets a new name, made from its content, and versions/<state>.json says which
names are live. That list goes up last, so a stopped upload is never visible. The list it replaces is kept in history/.
The key comes from the environment (R2_ACCOUNT, R2_BUCKET, R2_KEY_ID, R2_SECRET) and should only reach this one bucket.
Everything sent here is public, so gitleaks looks for keys and passwords in it first."""

import contextlib
import datetime
import gzip
import hashlib
import json
import os
import shutil
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor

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
    check = staticmethod(check)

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
        try:
            return self.s3.get_object(Bucket=self.bucket, Key=key)["Body"].read()
        except self.s3.exceptions.NoSuchKey:
            return None

    def put(self, key, body, cache):
        self.s3.put_object(
            Bucket=self.bucket,
            Key=key,
            Body=body,
            CacheControl=cache,
            ContentType="application/json" if key.endswith(".json") else "application/octet-stream",
        )

    def listed(self):
        """(name, size) of every file."""
        pages = self.s3.get_paginator("list_objects_v2").paginate(Bucket=self.bucket)
        return ((o["Key"], o["Size"]) for page in pages for o in page.get("Contents", []))

    def size(self):
        return sum(size for _, size in self.listed())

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


def sync(store, folder=US, known=None, now=None, parts=PARTS, ready=finished, touched=None):
    """Upload what changed. Returns (files sent, bytes sent). touched: a set that learns which counties changed."""
    known = {} if known is None else known
    now = now or datetime.datetime.now(datetime.UTC).strftime("%Y-%m-%dT%H%M%SZ")
    sent, held = [0, 0], store.size()
    for state, codes in ready(folder).items():
        raw = store.get(f"versions/{state}.json")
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

        def send(job):
            with open(job[1], "rb") as f:
                body = f.read()
            store.put(job[0], body, FOREVER)
            return len(body)

        with ThreadPoolExecutor(6) as pool:
            sizes = list(pool.map(send, jobs))  # raises here if one failed, before the list changes
        if new != live:
            if raw:
                store.put(f"history/{state}/{now}.json", raw, FOREVER)
            store.put(f"versions/{state}.json", json.dumps(new, separators=(",", ":"), sort_keys=True).encode(), SHORT)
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
    """Make the newest version from before or at `when` live. The one it replaces goes into history too."""
    now = now or datetime.datetime.now(datetime.UTC).strftime("%Y-%m-%dT%H%M%SZ")
    choices = [n for n in store.names(f"history/{state}/") if n.split("/")[-1][: len(when)] <= when]
    if not choices:
        raise ValueError(f"no version of {state} from {when} or before")
    old = store.get(choices[-1])
    store.put(f"history/{state}/{now}.json", store.get(f"versions/{state}.json"), FOREVER)
    store.put(f"versions/{state}.json", old, SHORT)
    return choices[-1]


def count(store, now=None):
    """Writes status/storage.json: how many files of each kind there are and how large, earlier versions included. The name of a kind
    that is not in KINDS is not given away."""
    found = {}
    for key, size in store.listed():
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
    store = R2()
    if args[:1] == ["dates"]:
        print(
            "\n".join(n.split("/")[-1].removesuffix(".json") for n in store.names(f"history/{args[1]}/")) or "none yet"
        )
        return
    if args[:1] == ["back"]:
        print("live again:", back(store, args[1], args[2]))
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
