# worker/: county files from Cloudflare

One small Cloudflare Worker, `index.ts`. It answers `/us/...` with map files from storage, whole or in pieces. Two other things live here. `people.ts` counts who is here (`/us/here`, `/us/status/live.json`), see [live numbers](../docs/live-numbers.md). And there is `/us/weather/<lat>,<lon>.json`, in `weather.ts`: what the weather is at a place now, asked from the National Weather Service. Everything else on the site is a plain file and never gets here (`run_worker_first` in `wrangler.jsonc`).

## May depend on

Nothing: no packages, nothing from `web/`. It declares the little it needs of the storage itself.

## Easy to break

- **Only map files go out.** The list of allowed addresses at the top of `index.ts` is what keeps other files in the bucket private. A new kind of file needs a line there and a test that its neighbours are still refused.
- **Files with a mark in their name never change**, so they may be kept for a year. The lists under `versions/` and `status/` do change. Mixing those up shows people old maps.
- **The weather is no way through to other addresses.** Only places in the US, in steps of 0.1 degree, and we build each question ourselves: nothing from an answer or from the person goes into an address unchecked.
- **Cloudflare's cache is on for the entrypoint `Weather` alone.** Switched on for the default one it takes the ranges out of questions, and no county loads any more.
- **Nothing about a person is stored, and no key leaves.** `people.ts` keeps totals only: no address, no list of pages. A new field needs a reason and a line in docs/live-numbers.md. Its keys are secrets of the Worker. They go into no answer and no log.
- **Check-ins share the free requests with the maps.** Before one comes more often, do the sum in docs/live-numbers.md again.
- A whole pack is refused on purpose: one can be tens of megabytes.
- No casts, see [web/AGENTS.md](../web/AGENTS.md).

## Check it

    make lint
    node --test tests/js/worker.test.mjs tests/js/people.test.mjs
    node tools/serve.mjs    # the same Worker on http://127.0.0.1:8933, with files from us/, which `make us` builds

A merge to `main` publishes it. Do not deploy by hand.
