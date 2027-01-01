"""Keep the code of earlier versions online: python3 -m pipeline.keep <address of the live site> [--out dist]

Cloudflare serves only the files of the newest release. Someone who is playing while a new one goes online still needs the files of the
version they opened, for a window they open for the first time. So each release also carries the code of the versions before it. Run this
after pipeline.site and before publishing: it asks the live site for versions.json, the list of what it carries, and copies those files.

A version stays for DAY after it was replaced, and never more than MOST of them. Source maps are left out, they are most of the bytes.
Nothing here may stop a release: what cannot be fetched is left out, with a warning."""

import argparse
import hashlib
import json
import os
import re
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor

LIST = "versions.json"
DAY = 24 * 3600
MOST = 50
PATIENCE = 60  # seconds for all files together; after that the rest is left out
BIGGEST = 5_000_000  # bytes in one file
MARK = re.compile(r"[0-9a-f]{10}")
NAME = re.compile(r"style\.css|src/[\w-]+\.js")
SUM = re.compile(r"[0-9a-f]{64}")


def print_of(body):
    return hashlib.sha256(body).hexdigest()


def write_list(out, versions):
    with open(f"{out}/{LIST}", "w") as f:
        json.dump({"versions": versions}, f, separators=(",", ":"))


def start_list(out, mark):
    """versions.json with only the version just built. replaced: when the next one went online, in seconds since 1970."""
    home, files = f"{out}/v/{mark}", {}
    for folder, _, names in os.walk(home):
        for name in names:
            path = os.path.relpath(f"{folder}/{name}", home).replace(os.sep, "/")
            if NAME.fullmatch(path):
                with open(f"{home}/{path}", "rb") as f:
                    files[path] = print_of(f.read())
    write_list(out, [{"mark": mark, "replaced": None, "files": dict(sorted(files.items()))}])


def is_version(v):
    """The list comes over the network and its names become files here, so only the exact shape passes."""
    return (
        isinstance(v, dict)
        and isinstance(v.get("mark"), str)
        and bool(MARK.fullmatch(v["mark"]))
        and (v.get("replaced") is None or type(v["replaced"]) is int)
        and isinstance(v.get("files"), dict)
        and all(NAME.fullmatch(n) and isinstance(s, str) and SUM.fullmatch(s) for n, s in v["files"].items())
    )


def still_wanted(versions, mark, now):
    """The earlier versions to carry on, newest first. The one that is live now is replaced at this moment."""
    old = [{**v, "replaced": now if v["replaced"] is None else v["replaced"]} for v in versions if v["mark"] != mark]
    fresh = [v for v in old if now - v["replaced"] < DAY]
    return sorted(fresh, key=lambda v: -v["replaced"])[:MOST]


def fetcher(site, patience=PATIENCE):
    """A function that gets one file of the live site. It tries twice, and gives up at once when the time for all is over."""
    end = time.monotonic() + patience

    def get(path):
        for last in (False, True):
            if time.monotonic() > end:
                raise TimeoutError("out of time")
            try:
                ask = urllib.request.Request(f"{site.rstrip('/')}/{path}", headers={"User-Agent": "cityhop-release"})
                with urllib.request.urlopen(ask, timeout=10) as answer:
                    return answer.read(BIGGEST)
            except urllib.error.HTTPError as e:
                if last or e.code == 404:
                    raise
            except OSError:
                if last:
                    raise

    return get


def keep(out, get, now):
    """Copy the earlier versions into out. Returns their marks."""
    with open(f"{out}/{LIST}") as f:
        own = json.load(f)["versions"][0]
    try:
        versions = json.loads(get(LIST))["versions"]
        if not isinstance(versions, list) or not all(map(is_version, versions)):
            raise ValueError("it has another shape")
    except (OSError, ValueError, KeyError, TypeError) as e:
        print(f"::warning::No earlier versions kept, the live site gave no list of them: {e}")
        return []
    wanted = still_wanted(versions, own["mark"], now)
    # Most files are the same in many versions. Each is fetched once.
    where = {s: f"v/{v['mark']}/{name}" for v in wanted for name, s in v["files"].items()}

    def fetch(item):
        s, path = item
        try:
            body = get(path)
        except OSError as e:
            print(f"{path}: {e}")
            return s, None
        return s, body if print_of(body) == s else None

    with ThreadPoolExecutor(16) as pool:
        bodies = dict(pool.map(fetch, where.items()))
    kept = [v for v in wanted if all(bodies[s] is not None for s in v["files"].values())]
    for v in kept:
        for name, s in v["files"].items():
            path = f"{out}/v/{v['mark']}/{name}"
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path, "wb") as f:
                f.write(bodies[s])
    write_list(out, [own, *kept])
    size = sum(len(b) for b in bodies.values() if b is not None)
    print(f"{len(kept)} earlier versions kept, {len(where)} files fetched, {size / 1e6:.1f} MB")
    if len(kept) < len(wanted):
        print(f"::warning::{len(wanted) - len(kept)} earlier versions left out, some of their files did not come")
    return [v["mark"] for v in kept]


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("site")
    parser.add_argument("--out", default="dist")
    args = parser.parse_args()
    keep(args.out, fetcher(args.site), int(time.time()))
