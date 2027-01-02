# tools/: for development only

Nothing here reaches the browser. What each file does is in [docs/code-map.md](../docs/code-map.md).

## May depend on

The packages in `package.json`, all pinned. Add one with `pnpm add -D <name>`: it takes no version younger than a day, and `pnpm-workspace.yaml` says why. It may read everything, and writes only to folders git ignores, except `make brand`, `make golden-accept` and `make perf-limits`, which change files on purpose.

## Easy to break

- **Browsers cannot run TypeScript.** Every small web server in here and in `tests/smoke/` sends files through `read()` from `ts.mjs`. A new one has to as well.
- **The addresses of the Web Workers.** Rolldown does not see them, so `bundle.mjs` changes them by hand. Get that wrong and the game still runs, but stutters. `tests/smoke/release.test.mjs` counts the workers.
- `bench.mjs` and `perf.mjs` measure the packed site. `golden.mjs` and `look.mjs` run the code as it is.
- Times depend on the machine: compare runs made together, `make bench AGAINST=<another checkout>`.
- **The lint.** No rule about casts, `any`, `!` or unsafe values may be weakened, and there is no list of exceptions. A new rule in `.oxlintrc.json` gets a mistake in `tests/fixtures/lint/`.
- **Node's version** is in `.nvmrc`, which GitHub reads too, and in `engines` in `package.json`. Raise them together.

## Check it

    make lint
    make golden && make perf
    node tools/places-check.mjs --line=shuffled     # does the first picture come, in some 220 places of the live map? After a change to how squares load
    pnpm run build && node tools/share.mjs local/share
