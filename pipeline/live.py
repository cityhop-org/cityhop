"""Are new files good? Looks at some of an upload, before and after. pipeline/sync.py asks it, it is not run by itself.

opens(files)   can the game open them? Its own checks look at them here, before anything is sent
seen(files)    does the live site give out the very same bytes? Asked after they are live

A file is a pair (name in storage, path here). Files go by names made from their content, so an old copy in a cache can never be mistaken for
a new file. The lists under versions/ do change and are kept for a minute by browsers, so they are not looked at here."""

import http.client
import json
import os
import subprocess
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor

from . import records
from .records import Trouble

SITE = "https://cityhop.cityhop.workers.dev/us"
END = 1 << 16  # bytes looked at on both ends of a pack, which the site gives out in pieces only
WAITS = (2, 5, 15, 40)  # seconds before asking again. Together longer than the minute for which an answer may be kept


def some(files):
    """Of each kind the smallest and the largest county, with all files it has of that kind."""
    counties = {}
    for name, path in files:
        part, code, _ = name.split("/")
        counties.setdefault(part, {}).setdefault(code, []).append((name, path))
    out = []
    for of_kind in counties.values():
        by_size = sorted(of_kind.values(), key=lambda pair: sum(os.path.getsize(p) for _, p in pair))
        out += by_size[0] + (by_size[-1] if len(by_size) > 1 else [])
    return out


def opens(files):
    """Stops when the game could not open one of them. Node gets no key: it sees nothing of our environment but where programs are."""
    of = lambda name: name.rsplit("/", 1)[0]  # its kind and county
    packs = {of(name): os.path.abspath(path) for name, path in files if name.endswith(".pack")}
    ask = [
        (name.split("/")[0], os.path.abspath(path), packs.get(of(name)))
        for name, path in files
        if not name.endswith(".pack")
    ]
    if not ask:
        return
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    try:
        done = subprocess.run(
            ["node", f"{root}/tools/opens.mjs"],
            input=json.dumps(ask),
            capture_output=True,
            text=True,
            env={"PATH": os.environ.get("PATH", "")},
        )
        wrong = json.loads(done.stdout) if done.returncode == 0 else None
    except (OSError, ValueError) as error:
        raise Trouble(records.BROKE, f"The game's checks did not run ({error}). Nothing was sent") from error
    if wrong is None:
        raise Trouble(records.BROKE, f"The game's checks did not run. Nothing was sent. {done.stderr.strip()[-600:]}")
    if wrong:
        said = "\n".join(f"{path} {why}" for path, why in wrong)
        raise Trouble(records.LOOKS_WRONG, f"The game could not open these files. Nothing was sent\n{said}")


def fetch(name, span=None):
    """(bytes, size of the whole file) from the live site. span: first and last byte."""
    ask = urllib.request.Request(f"{SITE}/{name}", headers={"User-Agent": "cityhop-check", "Cache-Control": "no-cache"})
    if span:
        ask.add_header("Range", f"bytes={span[0]}-{span[1]}")
    with urllib.request.urlopen(ask, timeout=60) as answer:
        body = answer.read()
        return body, int(answer.headers["Content-Range"].split("/")[-1]) if span else len(body)


def same(name, path, fetch):
    size = os.path.getsize(path)
    spans = [(0, min(END, size) - 1), (max(0, size - END), size - 1)] if name.endswith(".pack") else [None]
    with open(path, "rb") as f:
        for span in spans:
            f.seek(span[0] if span else 0)
            if fetch(name, span) != (f.read(span[1] - span[0] + 1 if span else -1), size):
                return False
    return True


def seen(files, fetch=fetch):
    """(broken, unsure): names the site gives out wrong or not at all, and names it gave no answer about. Only when it stays like that for
    a minute. No answer, a busy site and a used up number of requests say nothing about a file."""

    def look(file):
        for wait in (*WAITS, None):
            try:
                found = "good" if same(*file, fetch) else "broken"
            except urllib.error.HTTPError as error:
                found = "broken" if error.code == 404 else "unsure"
            except (OSError, ValueError, TypeError, AttributeError, http.client.HTTPException):
                found = "unsure"
            if found == "good" or wait is None:
                return found
            time.sleep(wait)

    with ThreadPoolExecutor(4) as pool:
        all_found = list(zip(files, pool.map(look, files)))
    return tuple([name for (name, _), found in all_found if found == what] for what in ("broken", "unsure"))
