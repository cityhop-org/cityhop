# pipeline/: the map builder

Python that downloads open data and turns it into the small files the game loads, and `site.py`, which puts the website together. What each file does is in [docs/code-map.md](../docs/code-map.md).

## May depend on

- The packages in `pyproject.toml`. `site.py` only on Python itself and Node, since GitHub runs it on every push.
- `schemas/`, for the long record of a building (`world.py`).
- `web/`: only `site.py` copies it, and `streets.py` and `names.py` ask its search box how a name is spelled, so that both agree. `live.py` asks its checks, through `tools/opens.mjs`, whether it can open a file.

## Easy to break

- **The format has two sides.** A change goes in three places together: here, `web/src/formats.ts` (the check refuses what it does not know) and [docs/tile-format.md](../docs/tile-format.md). Old files stay online, so a new field must be one that may be missing.
- **What goes by a building's place in the list** (roof colours, measured heights) only fits the version of the square it was made for. `match.py` and `printOf` in `web/src/square.ts` must give the same number.
- **Ids.** A building has the id OpenStreetMap gives it: a number for a simple outline, `r123` or `r123/2` for a part of a relation. `cut.py` gives only the points new numbers. Don't use an id to decide anything but a made-up roof colour.
- **Before you build a county again,** have its `roofs` and `photo` files in `us/`, or their values are lost: see [docs/storage.md](../docs/storage.md#files-that-go-by-a-buildings-place).
- **Nothing private in public files.** `publish.py` copies what may be shared and `site.py` stops the build on anything else. Never work around it.
- **A new job that fetches or uploads** gets an entry in `JOBS` in `records.py` and runs inside `with records.job(...)`. A test looks for that. Nothing but numbers, dates and fixed sentences goes into a record: it is public. To let GitHub run it by itself, add one line to `JOBS` in `jobs.py`: see [docs/data-jobs.md](../docs/data-jobs.md).
- **A list in storage that others change too** (`versions/`, `status/jobs.json`) is written with `store.replace` and the tag it had, never with `put`. And a new kind of map file needs a line in `tools/opens.mjs`, or its upload stops.
- **Data rules** are in [CONTRIBUTING.md](../CONTRIBUTING.md#rules-for-data): a source must allow reuse and be listed in [DATA.md](../DATA.md).
- Be a polite guest: one request at a time, and keep downloads in `raw/`.
- Some commands take hours (`make us`, `make photos`) or upload (`make sync`, `make upload`, which needs a key). Do not start those without being asked.

## Check it

    make test-py    # no network
    make format     # ruff lays out the code
    make public     # the website in dist/, as GitHub builds it
