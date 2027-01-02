# schemas/: what the long records hold

One description for every language, in [JSON Schema](https://json-schema.org). Why it exists is in [docs/world.md](../docs/world.md). So far there is one: `world/building.schema.json`.

    world/building.schema.json    the fields of a building and what they may hold
    world/building.ts             the same as TypeScript types, made by make schema. Never change it by hand
    world/examples/               good buildings, and broken.json: what must be refused, why, and where the mistake is

## May depend on

Nothing. `pipeline/`, `tools/` and `tests/` read it. `web/` and `worker/` do not: the browser only gets the small files of [docs/tile-format.md](../docs/tile-format.md).

## Easy to break

- **All languages read the same examples.** `pipeline/world.py` checks with jsonschema, `tools/world.ts` with Ajv, and the tests ask both about every example. Write a new rule so that both understand it: draft 7, and plain patterns without `\d`.
- **A new field** gets a place in `examples/every-field.json`, and a mistake in `examples/broken.json`. Then run `make schema`.
- **A new field that may be missing** keeps the version, `building/1`. Anything that makes old records wrong, or gives a field another meaning, needs a new one.
- **No owners or other people,** ever. No prices or sales either.

## Check it

    make schema     # the types, after a change
    make test
