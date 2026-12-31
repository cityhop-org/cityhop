# How Cityhop works

The same story, with live numbers, is in the game under Menu, How it works.

## From open data to your screen

```mermaid
flowchart LR
  A["Open data"] --> B["Map builder<br/>pipeline/"] --> C["Map files<br/>public-data/"]
  L["Extra data<br/>layers/"] --> C
  C --> G["GitHub"] --> D["Cloudflare build<br/>tests, privacy check"] --> E["Live site"] --> F["Your browser"]
```

Heavy work happens once, on one computer. The site is only files: no database and no server program.

## What happens when you ride

```mermaid
sequenceDiagram
  participant B as Your browser
  participant C as Cloudflare, near you
  B->>C: page and code
  C-->>B: under 1 MB together with the first squares
  B->>C: index.json.gz
  C-->>B: list of squares and streets
  loop as you move
    B->>C: i_j.json.gz and i_j.webp for squares ahead of you
    C-->>B: small files
    B->>B: unpack, build shapes, draw
  end
  B->>C: layers, prices, search list, after the first picture
```

## Where the files live

| | Now | Later, with many cities |
|---|---|---|
| Page and code | Cloudflare, as static files | the same |
| Map files | in the repo, published with the site | R2, Cloudflare's file storage |
| Who can change them | a reviewed pull request | the build uploads after a reviewed pull request |
| Cost | free | storage and file requests; no fee for downloads |

R2 is planned, not built. The move is worth it when the repo gets slow to clone or the site nears Cloudflare's limit on the number of files.

## Schema

[tile-format.md](tile-format.md) describes every field of the map files. The README has a diagram.

## Layers: adding your own data

A layer is one file, `layers/<town>/<name>.json`. It says what it is, where it came from and who last updated it.

```json
{
  "name": "School results",
  "about": "What the numbers mean, in a sentence or two.",
  "source": "NYC Open Data, School Quality Reports",
  "url": "https://data.cityofnewyork.us/d/dnpx-dfnc",
  "license": "NYC Open Data terms of use",
  "share": true,
  "updated": "2026-04-09",
  "updated_by": "your-github-name",
  "on": true,
  "records": [
    {"lat": 40.7383, "lon": -73.9813, "name": "A school", "value": "Graduation 92%"}
  ]
}
```

| Field | Meaning |
|---|---|
| `share` | `true` only if the licence lets anyone reuse it. Anything else is refused |
| `updated` | the date of the data itself, not of your upload |
| `updated_by` | who last changed the file. Git keeps the full history |
| `on` | whether riders see it at first. Optional, `true` when left out |
| `value` | short text shown next to the name |

1. Write the file, by hand or with a small script. `pipeline/schools.py` is an example.
2. Run `make public-data`. It checks the layer and packs it.
3. Look at it in the game: it gets its own switch in the menu, with the source and date.
4. Open a pull request.

Layers are points for now. Shaded areas, such as flood zones, still need code.

**Think before adding data about people or safety.** Figures on race, religion, health and similar are not accepted, because next to homes they steer people. Crime figures are easy to misread: use areas and not addresses, say the period and source, and set `"on": false`.
