# Landmarks made by hand

The map has most buildings as an outline and a height. That is not enough for a few that everyone looks for: a pyramid, a ball, a big wheel. Those are short recipes in [`web/src/landmark-list.ts`](../web/src/landmark-list.ts), a few hundred bytes each, drawn by `web/src/buildings/landmark-shapes.ts`.

If a building is made of plain pieces, such as a tower with steps and a spire, draw it in OpenStreetMap as [building parts](https://wiki.openstreetmap.org/wiki/Simple_3D_Buildings) instead. Then it is in the game with the next build of its county, and in every other map too.

## Add one

1. Copy the line that looks most like it, and give it an `id` and a name.
2. `at` is its middle. It must lie inside its building on the map: that block is taken away, and its walls, clicks and home card go to the new shape. When the map has no building there, such as for a wheel, write `open: true`.
3. Fill in the sizes, in metres from the ground beside it. Measure them in a laser scan where there is one (`pipeline/laser.py` reads its points), or else take those of the map. `size` says which of the two it was, and X-ray shows that. What nobody measured goes into `guess`, in words.
4. `colors` are for the day, `light` for the night.
5. Run `node --test tests/js/landmarks.test.mjs` and look at it by day and by night, from the street and from the air.

| Shape | Its numbers |
|---|---|
| `pyramid` | half its side, its height, how far its beam of light goes |
| `ball` | its radius, how high its middle is, the low hall around its foot |
| `lattice` | half its width at some heights, how far up it stands on four legs, its floors |
| `mast` | the radius of its shaft, legs, pod and needle at some heights |
| `wheel` | the height of its hub, its radius, its cabins, where its legs stand |

A new kind of shape is a function of its own in `landmark-shapes.ts`. It says what of it is solid, and it may have up to 20,000 triangles.

## What we leave out

No names, signs or logos on it, and no picture that someone else made. What moves on a screen is our own: simple colors that drift. Only sources that are free to use, see [DATA.md](../DATA.md).

## How it gets on the page

The list comes with `second.ts`, right after the first picture, and the code that draws only within 4 km of a landmark. Should the list ever grow past some 20 KB, give it a file of its own by area. `parts.ts` then puts it in place of the block, before what the map has of that building in parts. People can switch them off under "Landmarks made by hand".
