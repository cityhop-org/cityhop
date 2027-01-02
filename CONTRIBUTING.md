# Contributing

Thanks for helping. Small fixes are welcome without asking first. For something big, open an issue so we can agree on it before you spend a weekend.

## The easiest way to help

**Fix the map.** If a building or shop is missing or wrong, correct it on [openstreetmap.org](https://www.openstreetmap.org). Cityhop picks it up the next time that city is built, and everyone else who uses the map gets it too.

## Set up

You need Node 24 or newer (`.nvmrc` has the version, for fnm and nvm), [pnpm](https://pnpm.io) (`npm install -g pnpm@12`; an older one cannot switch to the version in `package.json`), [uv](https://docs.astral.sh/uv/), Google Chrome for the browser test, and [gitleaks](https://github.com/gitleaks/gitleaks).

    make hooks    # once: checks each commit and push for keys and passwords
    make format   # lays out the code the same way everywhere; CI checks it
    make lint     # only the types and rules, about two seconds
    make test     # types, Python and TypeScript, a few seconds, no network
    make browser  # once: a browser for the tests, so they leave your own Chrome alone
    make smoke    # rides through the game in Chrome
    make look     # pictures of every screen at three sizes, and a list of layout problems
    make video    # the README's video, from the real game; make pictures for its pictures
    make brand    # after changing web/logo.svg: redraws the share card and icons from it

## Build the maps

    make build    # a town of your own, see below
    make nyc      # Manhattan
    make serve    # http://127.0.0.1:8932, New York first; add ?town=local for your own. Change the code, load the page again

The first build downloads the original data into `raw/`. Later ones reuse it.

## Change something

1. Make a branch and keep the change to one idea. Call it `type/issue-short-name`, in small letters with dashes: `feat/135-county-lines`, `fix/115-small-map`. No issue? Leave the number out. The types are `feat` (something new), `fix` (a bug), `refactor` (same behaviour, better code), `docs`, `test` and `chore` (tools, versions, settings). On a fork any name is fine. In the pull request write `Closes #115`, or `Part of #115` when more is to come: a check asks for it, so make an issue first if there is none.
2. Add or update a test when behaviour changes.
3. Run `make test` and `make smoke`. CI also checks test coverage and how heavy the game is (`make perf`).
4. Open a pull request that says what changed and why. Add a screenshot if it looks different.

Changing how it looks? Run `make look` before and after. With Claude Code, `/ui-check` does that and suggests improvements.

**Golden pictures.** GitHub compares eight pictures with the approved ones in `tests/golden/`. If the check `golden` fails, open the pictures in its artifact. Not what you meant? Fix it. Meant to change? Push your commit, wait for the check, run `make golden-accept`, and commit the new pictures. The pull request then shows before and after. More in [golden pictures](docs/golden.md).

**Where the checks run.** GitHub has few Macs, so a pull request asks for one: the job `rides`, with the golden pictures, the ride tests and the speed. The browser tests named in `tools/smoke-files.mjs` run on Linux, where a machine is free at once but draws only a few pictures a second. A new test runs on the Mac. Move it to Linux when it only looks at cards, texts, lists or counts, and passed there three times. When GitHub has no Mac, the checks start again by themselves. A check that ran and failed never does.

Once merged to `main`, it goes live by itself after the tests pass. The Mac is not asked again when the pull request tested exactly the same files. The code of earlier versions stays online for a day (at most 50 of them), so that people who are playing can go on.

## Add a city

1. Copy `pipeline/towns/nyc.json` to `local/town.json` and set the name, centre and area.
2. Build it:

       uv run python -m pipeline.build pipeline/towns/<name>.json --raw raw/<name> --out web/data/<name>

3. Add it to `TOWNS` in `web/src/town.ts`, and to `towns` in `pipeline/publish.py`.
4. Run `make public-data`, and look at the city in the browser.

Aerials and hills cover the US only for now.

## Add data to a city

Point at a public table and choose its columns, in one settings file: [Adding a data source](docs/adding-sources.md). For something that needs its own script, see [Layers](docs/how-it-works.md#layers-adding-your-own-data).

## Rules for data

- Only use sources that allow reuse, and add them to [DATA.md](DATA.md).
- No names of owners or residents, and no copied listing or street photos.
- Don't add race, religion, health or similar figures about areas. Next to homes they steer people, which fair housing law is there to prevent.
- Say in the interface when something is estimated or simulated.

## License

Your contributions are shared under the project's license, the [GNU AGPL 3.0](LICENSE).
