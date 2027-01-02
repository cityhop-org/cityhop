# One description of the world

A proposal, not what runs today. It is the first step of [issue 84](https://github.com/cityhop-org/cityhop/issues/84). No code changes with this page. Numbers marked *measured* were counted on 1 January 2027, on files we had built or on old versions of OpenStreetMap.

**In short:** the builder keeps one long, readable record for each building. It says where each value came from. The small files for the browser are made from it and stay as they are.

## 1. Why

**A guess looks the same as a fact.** When the map gives a house no height and no number of floors, we draw it 5.6 m high. In our test area in Solana Beach, California, that is 2,462 of 2,961 buildings. The laser scan gave a height for 2,759 of the 2,961. For half of those, what we drew was more than 2.3 m off (*measured*). In the file, 5.6 is just a number. Nobody can see that it was a guess.

**Facts hang on a place in a list.** A measured height belongs to "building 24 of this square". Add one building before it and 24 is another building. Since [#75](https://github.com/cityhop-org/cityhop/issues/75) a fingerprint notices this, so no height lands on the wrong house. But then the whole square loses its heights. One year of normal map edits would do that to this many buildings (*measured*, in parts of three cities):

| | Buildings | In a square that changed |
|---|---|---|
| Solana Beach | 4,988 | 25% |
| Downtown Denver | 7,295 | 29% |
| Midtown Manhattan | 4,167 | 96% |

**The builder runs in a circle.** `laser.py` reads finished squares to find the buildings. Then `county.py` reads the laser file to decide which blocks are townhouses. That can change the squares, and then the fingerprints no longer fit. We have two builds of DeKalb County, Georgia, from before and after work on those rules. 3,596 buildings changed their kind, and the fingerprint changed in 695 of 3,070 squares (*measured*).

## 2. Three forms

| Form | What it is | Who reads it |
|---|---|---|
| Observation | what one source says about one thing | the builder |
| Entity | our best answer for one real thing, with the source of each value | the builder, later an API |
| Tile | short lists of numbers, for drawing | the browser |

```mermaid
flowchart LR
  O["OpenStreetMap"] --> B["Observations<br/>one file per source"]
  L["Laser scans"] --> B
  A["Aerial photos"] --> B
  R["Our own rules<br/>for what nobody knows"] --> B
  B --> E["Entities<br/>one best answer per value"]
  E --> T["Tiles and side files<br/>as today"]
  T --> W["Browser"]
  E -.-> I["API, later"]
```

Here is Solana Beach City Hall in all three. The values are real. The shape of the first two is the proposal.

**Observations.** Two sources speak about its height:

```json
{"about": "osm:w1237389116", "field": "wall_height_m", "value": 7.0, "source": "rule", "sure": "estimated"}
{"about": "osm:w1237389116", "field": "wall_height_m", "value": 8.0, "source": "usgs-laser", "date": "2014", "sure": "measured"}
```

**Entity.** The measured one wins. The other stays in the observations.

```json
{
  "schema": "building/1",
  "id": "osm:w1237389116",
  "outline": {"value": [[-117.2701711, 32.9834373], "36 more corners", [-117.2701995, 32.9835619]], "source": "osm", "date": "2025-12-25", "sure": "mapped"},
  "name": {"value": "Solana Beach City Hall", "source": "osm", "date": "2025-12-25", "sure": "mapped"},
  "kind": {"value": "office", "source": "rule", "sure": "estimated"},
  "wall_height_m": {"value": 8.0, "source": "usgs-laser", "date": "2014", "sure": "measured"},
  "roof_shape": {"value": "flat", "source": "usgs-laser", "date": "2014", "sure": "measured"},
  "roof_colour": {"value": "#585d5c", "source": "usgs-aerial", "sure": "measured"}
}
```

The aerial photo has no date, because the source does not give one. We leave it out and do not invent one.

**Tile.** Square `-79_-8`, building 24, as it is today. 70 is the estimate in tenths of a metre, 0 means office, then the roof colour and the outline in steps:

```json
[70, 0, 11578532, [1532, 567, 63, 12, 4, -18, 66, 0, "and so on"]]
```

The measured 80 and the photo colour come in two side files, `roofs` and `photo`. That stays so.

## 3. Buildings first

Each value has `value`, `source` and `sure`. It has `date` when the source gives one: the day the fact was true, not the day we downloaded it.

`sure` is one of five words: `measured`, `recorded` (an official record), `mapped` (a person drew it), `seen` (read from a street photo) or `estimated`. We use no percentages, because we have nothing to base them on. The same words can colour the X-ray view ([#111](https://github.com/cityhop-org/cityhop/issues/111)).

What each field may hold is written down in [schemas/world/building.schema.json](../schemas/world/building.schema.json). Who can say it:

| Field | Type | Who can say it, best first |
|---|---|---|
| `id` | text | section 4 |
| `outline` | corners, in degrees as the map has them | OpenStreetMap |
| `kind` | office, house, townhouses, shop, place | map tags, then our rules |
| `place` | church, school, bank and so on | map tags, then our rules |
| `name` | text | OpenStreetMap |
| `wall_height_m` | metres | hand correction, laser or county measurement, city record, map, floors times a storey, rule |
| `roof_shape` | flat, gable, hip | laser, county |
| `roof_rise_m`, `ridge_deg` | metres, degrees from east | laser |
| `roof_colour` | `#rrggbb` | aerial photo |
| `wall` | brick, siding, stucco and so on | record, street photo |
| `year_built` | year | city or county record |

- **Only `id`, `outline`, `kind` and `wall_height_m` must be there.** A field that is missing means nobody knows. The browser then guesses, as today.
- **`wall_height_m` is the top of the walls above the middle of the slope.** Tiles and laser files mean the same. A `height` on OpenStreetMap includes the roof, so it only fits a building with a flat roof. Today we use it for both. The schema makes that visible.
- **Corners keep the map's own digits.** Rounding them again could move a wall by 10 cm in a tile.

Left out for now: building parts of towers, shops inside, entrances, windows, floors, prices and sales. Owners and other people are left out for good.

## 4. Ids that last

Counties cut before this changed have none. `cut.py` gave every object a new small number to save memory. City Hall is 1237389116 on OpenStreetMap and was 12361148 in our county file. That number shifted when anything before it was added. The guessed roof colour is picked with it, so even the colours shifted with a new map. Now only the points get new numbers.

I compared three kinds of id, with the map as it was on 1 January 2024 and 2026 against today. The table says how many old buildings are found again (*measured*, simple outlines only):

| | OpenStreetMap id | Outlines overlap by half | Middle in the same 1 m |
|---|---|---|---|
| Solana Beach, 1 year | 99.4% | 99.4% | 99.0% |
| Denver, 1 year | 99.96% | 99.96% | 99.8% |
| Midtown, 1 year | 99.5% | 99.4% | 96.7% |
| Solana Beach, 3 years | 97.9% | 97.3% | 91.2% |
| Denver, 3 years | 98.9% | 98.7% | 96.1% |
| Midtown, 3 years | 98.1% | 98.0% | 92.2% |

The rest were mostly removed from the map, so no id could find them.

**Recommendation: the OpenStreetMap id**, written `osm:w123` for an outline and `osm:r123` for a building of several outlines, with `/2` for its second part. It is the best of the three, needs no list of our own, and anyone can look it up.

Overlap gets two smaller jobs:

- **Linking sources without such an id,** such as a county's own outlines.
- **A safety check.** In three years, 4 to 20 buildings per area kept their id but got quite another outline. So a measurement remembers the outline it was made on. When less than half still overlaps, it no longer counts.

The browser never gets these ids. The builder turns them into places in the list each time it writes the files.

## 5. When sources disagree

| Case | Rule |
|---|---|
| A person corrected it by hand | The correction wins |
| Measured against estimated | Measured wins |
| Measured against the map's height | Measured wins |
| New York: city record against the map | As today: the map, unless it is missing or more than 5 m too low |
| The building is newer than the measurement | The measurement does not count |
| Two of the same rank | The newer one wins |
| Two measurements more than 3 m apart | The newer one wins, and it goes on a list for a person to look at |
| A model reading a photo is not sure | It says nothing, and the estimate stays |
| A source is taken away | Its observations go, and the next best wins |

Losing values stay in the builder, so "5.6 m before, 11.8 m now" can be shown later.

## 6. What each source allows

This is our reading, not legal advice. Each source gets these four answers in one list. The uploader refuses what is not a clear yes.

| Source | Draw | Share files | Serve by an API | Read by a model |
|---|---|---|---|---|
| OpenStreetMap, ODbL | yes, credit | yes, same licence | yes, same licence | **unclear** what licence the answers get |
| USGS laser and aerial photos | yes | yes | yes | yes |
| County heights under CC BY, such as DeKalb | yes, credit | yes, credit | yes, credit | yes, credit |
| NYC Open Data | yes | yes | **check the terms** | **check the terms** |
| County records without a licence | only on your own computer | no | no | no |
| Mapillary objects, CC BY-SA | yes, credit | yes, in a file of their own | **unclear** when mixed with others | not needed |
| Mapillary photos | not drawn | no, we keep none | no | **check their terms before [#56](https://github.com/cityhop-org/cityhop/issues/56)** |
| Our own rules | yes | yes | yes | yes |

An entity mixes sources. With an outline from OpenStreetMap, we treat the whole file as ODbL when we share it. Mapillary asks for a different licence, so its facts stay out of that file until this is clear.

## 7. One schema for every language

**Recommendation: JSON Schema, in a new folder `schemas/world/`.** It is a text file that says which fields exist and what they may hold. Python, TypeScript and Rust all have tools for it.

**(a) The long form**

| | For | Against |
|---|---|---|
| **JSON Schema** | every language reads it, people can too | wordy to write |
| TypeScript first | nice to write | Python would need a build step in another language to know its own data |
| Protobuf, FlatBuffers | small and fast | not readable by eye, and speed does not matter here |

TypeScript types for tools and tests are made from it. I tried a small building schema and got clean types, with no casts.

**(b) The small files**

| | Size of a square | Added to the download |
|---|---|---|
| **As today: zipped JSON, checks by hand** | 100% | 0 |
| Protobuf | about 85% | 13 to 16 KB |
| FlatBuffers | 95 to 99% | 1 to 3 KB |
| A checker for JSON Schema in the browser (Ajv) | 100% | 41 KB |

*Measured* on 600 squares of three counties. The sizes are of the same numbers packed in each way, without the real tools. The downloads are packed and zipped, before any code for our own types.

Keep today's format. Checking a square takes 0.09 ms, so there is little speed to win. Protobuf would save some bytes, but every old file and the reader would have to change. That is worth a look only if the download becomes a problem.

- **The browser does not load the schema.** `web/src/formats.ts` stays written by hand, and "no casts" stays.
- **The small files get a schema too,** for tests and for other viewers ([#99](https://github.com/cityhop-org/cityhop/issues/99)). Types cannot be made from it well: for lists like `[70, 0, ...]` the tool I tried gave `unknown`. So `formats.ts` is not generated.
- **Shared examples keep them equal.** Python, the schema and `formats.ts` read the same good and broken files and must agree. I tried a draft on all 95 squares in `tests/fixtures/`: all three accepted them. I then broke one building in each of the 88 squares that have any. The schema and `formats.ts` refused all 88.

A Rust viewer would read the same JSON and can use the same examples.

## 8. Where it runs and how big it is

It runs where counties are built now: on one computer, before the upload. I wrote a rough long form for two whole counties, with about seven values for each building (*measured*, with made-up sources):

| County | Buildings | Entities | Entities zipped | All observations zipped | Squares today |
|---|---|---|---|---|---|
| DeKalb, Georgia | 193,671 | 132 MB | 10 MB | 15 MB | 12 MB |
| San Diego, California | 563,351 | 462 MB | 46 MB | 60 MB | 58 MB |

Writing took 12 and 49 seconds. Building these counties takes about 35 seconds and 4 minutes today. For all 78.6 million buildings we have, expect 4 to 6 GB of zipped entities, and 6 to 8 GB of observations.

- **Form:** zipped text, one building per line, one file per county and source. No database.
- **Place:** a folder `world/` beside `us/`, ignored by git.
- **The browser never downloads it.** It is not in the public storage, and the Worker refuses every address that is not on its list.

## 9. Steps

**First place: Solana Beach.** It is small, about 5,000 buildings. It has laser heights, aerial photos and street objects already. Pieces of it are in `tests/fixtures/`, and the golden picture `suburb` shows it. New York comes second, because its towers have rules of their own.

Each step is one pull request.

| | Step | Test that proves it |
|---|---|---|
| 1 | Done: keep the map's own ids in `cut.py` and renumber only the points | The same building has the same id after the map gets a new one before it |
| 2 | Done: `schemas/world/` with buildings, and City Hall as the example | Python writes it, TypeScript reads it, both refuse broken ones |
| 3 | `county.py` makes entities, and squares from those | Every square of Solana Beach is the same, byte for byte |
| 4 | Laser heights become observations with an id. The `roofs` file is made from them at each build | Add a building, build again: all other heights are still there |
| 5 | The list of what each source allows | The uploader refuses a file with a source that says no |
| 6 | A schema and a version number for the small files | The shared examples |

The same bytes mean the same pictures and the same speed. We still run `make golden` and `make bench` against the version before.

Step 1 is the exception. Guessed roof colours are picked with the id, so they change once, in places without aerial photos. After that they stay. It is a step of its own, so nothing else can hide in that change.

What step 1 showed (*measured*):

- **Memory.** osmium keeps a bit for every way number there is, for each county in a pass. All 159 counties of Georgia at once asked for 34 GB instead of 5. So `cut.py` takes 25 counties at a time: 5 to 7 GB, also for California and Texas.
- **The guessed colour decided more than the colour.** A light roof meant "not townhouses", also when we had made it up. A new id would have turned some flats into townhouses by chance. Now a made-up colour decides nothing. That changes the kind of about 1 in 2,000 buildings, once.
- **Two buildings with one number.** The second part of relation 123 was 124, which could be another building, and then it got that one's tags. It is `r123/2` now.

Roads, places, trees and street objects follow one at a time, each with its own issue.

## 10. Which folder may depend on which

| Folder | May depend on |
|---|---|
| `schemas/` | nothing |
| `pipeline/` | `schemas/`, and `web/` as today |
| `web/` | nothing new. It does not read `schemas/` |
| `worker/` | nothing |
| `tools/`, `tests/` | everything |

Inside `pipeline/`, things go one way: a source writes observations, one file turns them into entities, and `tiles.py` reads only entities. A source never reads finished squares. Today `laser.py`, `photos.py` and `mapillary.py` do.

No big move of folders now. `apps/` and `packages/` make sense when a second program in this repository, such as an API, shares code with the first. A shared schema alone is no reason.

## 11. Questions for the owner

1. **May the guessed roof colours change once, so that ids last from then on?** I recommend yes. They already change today whenever the map is downloaded again.
2. **Where should the long form be kept?** I recommend only on the computer that builds the map for now. A second, private storage bucket can come when someone else needs it.
3. **Should facts from Mapillary stay in a file of their own, apart from the entities?** I recommend yes, until the licence question is answered. It costs us nothing now.
4. **Is Solana Beach the right first place?** I recommend yes, because its tests and golden picture exist already.
