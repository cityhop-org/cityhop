# web/: the game

What the browser loads: one page, one stylesheet, and TypeScript in `src/` with three.js as the only library. Which file does what is in [docs/code-map.md](../docs/code-map.md), and so is where a new building, fact or object goes.

## May depend on

- `web/vendor/` and the files in the map format. No npm packages: everything here is downloaded by every visitor. Our copy of three.js has only the parts the code names: run `make three` after using a new one.
- Not on `pipeline/`, `worker/` or `tools/`.

## Easy to break

- **No casts.** No `as` but `as const`, no `any`, no `!`, no switched-off rules (a test refuses the comment). Give the thing its real type. What comes from outside is `unknown` until a check in `src/formats.ts` has looked at all of it.
- **Class fields need `declare`**: `declare n: number;`. Without it the field is made again, empty.
- **Import with the real name**, `./net.ts`, and types with `import type`.
- **The worker.** `src/tile-shape.ts` and what it imports also run in `src/worker.ts`, where there is no page. A new field of a square has to be passed on in `part()` in `src/shapes.ts`, and a new source of facts gets a line in `src/sources.ts`, so that it can be switched off.
- **The same numbers in the same order.** A building's look comes from a random generator with a fixed seed. One call more or less, and every building after it changes.
- **Code that runs each frame** makes no new objects or lists if it can be helped. A square is built in a worker, with a time budget for what is left.
- **The first picture within a second.** `main.ts` and what it imports is all that a visitor waits for, so it only has what the first picture needs. What people see or use right after it goes in `second.ts`, which comes by itself. The rest is loaded on first use with `import()`. `tests/js/start.test.mjs` has the list of what may not be in the start, and `make perf` the limits.
- **One of each.** A piece of the page is made with `el()` from `src/element.ts`. A panel beside the city is `panel()` from `src/panel.ts`, and a large window `dialog()`: they bring the title, the X or the way back, Escape, the focus, and that only one is open. Only the contents and their styles are yours. Something else that needs an X takes `shutter()`, or `closer()` in a corner. `tests/js/shared.test.mjs` fails for a second one.
- **Say what is estimated or simulated**, in the interface itself.
- `index.html` names `src/main.ts` and asks early for the first files. `pipeline/site.py` and `tools/bundle.mjs` look for some lines word for word, and stop the build when they are gone.

## Check it

    make serve      # http://127.0.0.1:8932, load the page again after a change
    make lint       # types and rules
    make test-js    # unit tests
    make look       # pictures of every screen at three sizes
    make golden     # the look against the approved pictures, see docs/golden.md
    make perf       # size, triangles and draw calls against the limits
