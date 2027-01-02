# tests/

    python/       the builder, with a small made-up town (made_up_town.py)
    js/           the game's code without a browser, and the Worker
    smoke/        the game in Chrome: a ride, the start in five places, looking up an address, riding over county lines, land whose squares are still on their way, and a page opened while a new version goes online
    one-plane.mjs finds walls of two buildings in one place, in Node and in the page
    fixtures/     pieces of real counties, cut by tools/cut_places.py, those in lines/ for riding from one into the next, lint/, mistakes that make
                  lint must notice, and ways/, the streets of two places across a county border with 60 trips (pipeline/ways.py --box)
    golden/       the approved pictures, see docs/golden.md

## Rules

- No network in `python/` and `js/`, and no wait for a real clock where a fake one will do.
- Import the real code. Node runs `.ts` files by itself.
- The code checks what it loads. A made-up file must be a whole one: a sale is `[x, y, price, month, kind, address]`, not `[x, y]`.
- Count things rather than time them. Counts are the same on every machine.
- Made-up names and addresses only. The one exception are the public buildings in `tools/addresses.json`, such as libraries and city halls. Never a home.
- Never accept a golden picture to make a job pass. Look at it first: `make golden-accept` is for changes that were meant.
- A wait for a fixed time is for what must *not* happen. For all else wait until it has happened: `waitForFunction`, `waitForSelector`.
- At GitHub the files named in `tools/smoke-files.mjs` run on Linux without a graphics chip, the others on a Mac. Both start the browser with `DRAW` from `tools/chrome.mjs`, or the same arguments.
- Coverage may not fall below the limits in `.github/workflows/tests.yml`.

## Run them

    make test       # lint, Python and JavaScript
    make browser    # once: a browser of their own for the tests. With the installed Chrome, its icon opens no window while tests run
    make smoke
    node --test tests/js/geo.test.mjs    # one file
    uv run pytest -q tests/python/test_geo.py
