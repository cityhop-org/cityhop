"""Assemble the public website: python3 -m pipeline.site [--out dist]

Copies the viewer and the committed map files in public-data/. GitHub runs this on every push, so it needs only
Python itself, and Node with the packages of `pnpm install` to pack the code. `make public-data` is the step before it, run by hand on the machine that has the full data."""

import argparse
import gzip
import hashlib
import json
import os
import re
import shutil
import subprocess
import time

from pipeline.keep import start_list

TILE = re.compile(r"-?\d+_-?\d+\.json\.gz$")
PHOTO = re.compile(r"-?\d+_-?\d+(_s)?\.webp$")
SHARED = (
    "index.json.gz",
    "minimap.json.gz",
    "prices.json.gz",
    "destinations.json.gz",
    "layers.json.gz",
    "dates.json.gz",
    "water.json.gz",
    "objects.json.gz",
    "origins.json.gz",
    "near.json.gz",
    "parts.json.gz",
    "schools.json.gz",
    "districts.json.gz",
    "zones.json.gz",
    "people.json.gz",
    "ethnicity.json.gz",
)
PRIVATE_KEYS = ("v", "vp", "w")  # full home records, their public copy, wall types
CODE = (
    "index.html",
    "style.css",
    "ui.json",
    "logo.svg",
    "icon.png",
    "preview.jpg",
    "us-places.json.gz",
    "beside.json.gz",
    "commute.json.gz",
    "coverage.json.gz",
    "robots.txt",
    "src",
    "vendor",
)
HEADERS = """/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  X-Frame-Options: DENY
/data/*
  Cache-Control: public, max-age=86400
/v/*
  Cache-Control: public, max-age=31536000, immutable
/lib/*
  Cache-Control: public, max-age=31536000, immutable
"""


def check(data):
    """Stop the build rather than put a private file online."""
    for folder, _, names in os.walk(data):
        for name in names:
            path = f"{folder}/{name}"
            if TILE.match(name):
                with gzip.open(path) as f:
                    tile = json.load(f)
                # Homes may show value, units and address. A year or bedrooms mean the unlicensed table got in.
                if "w" in tile or "vp" in tile or any(home[3] or home[4] for home in tile.get("v", [])):
                    raise RuntimeError(f"{path} holds private fields")
            elif name == "layers.json.gz":
                with gzip.open(path) as f:
                    if any(layer.get("share") is not True for layer in json.load(f)):
                        raise RuntimeError(f"{path} holds a layer that may not be shared")
            elif not (PHOTO.match(name) or name in SHARED):
                raise RuntimeError(f"{path} is not on the list of public files")


def version():
    """(day, commit) of the code being published, empty outside a git checkout."""
    try:
        commit, stamp = subprocess.run(
            ["git", "log", "-1", "--format=%H %ct"], capture_output=True, text=True, check=True
        ).stdout.split()
        return time.strftime("%Y.%m.%d", time.gmtime(int(stamp))), commit
    except (OSError, ValueError, subprocess.CalledProcessError):
        return "", ""


def version_folder(out, commit):
    """Move the code to v/<commit>/, so a page never mixes files of two versions while a new one is being published. The library
    stays where it is: it hardly ever changes and is most of the download."""
    if not commit:
        return
    home = f"v/{commit[:10]}"
    os.makedirs(f"{out}/{home}")
    for name in ("src", "style.css"):
        shutil.move(f"{out}/{name}", f"{out}/{home}/{name}")
    for folder, _, names in os.walk(f"{out}/{home}/src"):
        for name in names:
            with open(f"{folder}/{name}") as f:
                text = f.read()
            with open(f"{folder}/{name}", "w") as f:
                f.write(text.replace("../vendor/", "../../../vendor/"))
    with open(f"{out}/index.html") as f:
        text = f.read()
    for old in ('href="style.css"', 'src="src/main.js"'):
        if text.count(old) != 1:
            raise RuntimeError(f"index.html no longer says {old}: update pipeline/site.py")
        text = text.replace(old, old.replace('="', f'="{home}/'))
    text = text.replace('rel="modulepreload" href="src/', f'rel="modulepreload" href="{home}/src/')
    with open(f"{out}/index.html", "w") as f:
        f.write(text)


def name_library(out):
    """A second visit asked whether the library is still the same, and the code waited for the answer. So it gets a folder named after
    its content, and browsers keep it. The plain name stays too: the code of earlier versions, see pipeline/keep.py, still asks for it."""
    for name in os.listdir(f"{out}/vendor"):
        if not name.endswith(".js"):
            continue
        with open(f"{out}/vendor/{name}", "rb") as f:
            mark = hashlib.sha256(f.read()).hexdigest()[:10]
        os.makedirs(f"{out}/lib/{mark}", exist_ok=True)
        shutil.copyfile(f"{out}/vendor/{name}", f"{out}/lib/{mark}/{name}")
        for folder, _, names in os.walk(out):
            for file in names:
                if not file.endswith((".js", ".html")) or folder.startswith((f"{out}/vendor", f"{out}/lib")):
                    continue
                with open(f"{folder}/{file}") as f:
                    text = f.read()
                if f"vendor/{name}" in text:
                    with open(f"{folder}/{file}", "w") as f:
                        f.write(text.replace(f"vendor/{name}", f"lib/{mark}/{name}"))


def put_setup_in(out):
    """ui.json goes into the page: it is some hundred bytes, every start waits for it, and browsers asked for it on every visit."""
    ask = "ask('ui.json')"
    with open(f"{out}/index.html") as f:
        text = f.read()
    if text.count(ask) != 1:
        raise RuntimeError(f"index.html no longer says {ask}: update pipeline/site.py")
    with open(f"{out}/ui.json") as f:
        setup = json.dumps(json.load(f), separators=(",", ":")).replace("<", "\\u003c")
    with open(f"{out}/index.html", "w") as f:
        f.write(text.replace(ask, f"early['ui.json']=Promise.resolve(new Response({json.dumps(setup)}))"))


def pack(out):
    """One file of code in place of some sixty, see tools/bundle.mjs. Returns the files main.js needs at once."""
    done = subprocess.run(["node", "tools/bundle.mjs", out], stdout=subprocess.PIPE, text=True)
    if done.returncode:
        raise RuntimeError("Could not pack the code. Run: pnpm install")
    return done.stdout.split()


def preload(out, names):
    """Name the packed code in the page, so that all of it is asked for together and not one after the other."""
    main = '<script type="module" src="src/main.ts">'
    with open(f"{out}/index.html") as f:
        text = f.read()
    if text.count("</head>") != 1 or text.count(main) != 1:
        raise RuntimeError("index.html has another shape now: update pipeline/site.py")
    links = "".join(f'<link rel="modulepreload" href="src/{n}">' for n in ["main.js", *names])
    with open(f"{out}/index.html", "w") as f:
        f.write(text.replace("</head>", links + "</head>").replace(main, main.replace(".ts", ".js")))


def assemble(web, data, out, packed=True):
    check(data)
    if os.path.exists(out):
        shutil.rmtree(out)
    os.makedirs(out)
    for name in CODE:
        (shutil.copytree if os.path.isdir(f"{web}/{name}") else shutil.copyfile)(f"{web}/{name}", f"{out}/{name}")
    day, commit = version()
    stamp = {"src/project.ts": [("{ day: '', commit: '' }", f"{{ day: '{day}', commit: '{commit}' }}")]}
    for name, changes in stamp.items():
        with open(f"{out}/{name}") as f:
            text = f.read()
        for old, new in changes:
            if text.count(old) != 1:
                raise RuntimeError(f"{name} no longer says {old!r}: update pipeline/site.py")
            text = text.replace(old, new)
        with open(f"{out}/{name}", "w") as f:
            f.write(text)
    if packed:
        preload(out, pack(out))
        put_setup_in(out)
    version_folder(out, commit)
    if packed:
        name_library(out)
    if commit:
        start_list(out, commit[:10])
    with open(f"{out}/_headers", "w") as f:
        f.write(HEADERS)
    shutil.copytree(data, f"{out}/data")
    if os.path.isdir("hints"):  # where the first squares of each county are, see pipeline/first.py
        shutil.copytree("hints", f"{out}/data/first")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", default="dist")
    assemble("web", "public-data", parser.parse_args().out)
