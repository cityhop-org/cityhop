# How Cityhop works

The same story, with live numbers, is in the game under Menu, How it works.

## From open data to your screen

```mermaid
flowchart LR
  A["Open data"] --> B["Map builder<br/>pipeline/"] --> C["Map files<br/>public-data/"]
  L["Extra data<br/>layers/"] --> C
  C --> G["GitHub"] --> D["GitHub tests<br/>and privacy check"] --> E["Live site"] --> F["Your browser"]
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

### The whole US, and new data

R2 and the sync step are planned. Building the counties works today: `make us`.

```mermaid
flowchart TD
  subgraph Sources
    O["US map file<br/>refreshed now and then"]
    N["New data<br/>sales, schools, prices"]
  end
  O --> CUT["Cut by county"] --> B["Build each county"]
  N --> CH["Check licence, source, date"] --> LAY["Layer files, per county"]
  B --> P["County pack, 1 to 100 MB<br/>all its squares in one file"]
  P --> H{"Changed since<br/>last upload?"}
  LAY --> H
  H -- "no" --> SKIP["Skip"]
  H -- "yes" --> R["R2 storage"]
  R -- "only the bytes for<br/>squares near you" --> BR["Your browser"]
```

- **One pack per county.** The index beside it says at which byte each square starts, so a browser asks for a few KB from the middle of the file and never downloads the rest.
- **Sync compares fingerprints.** The same input gives the same file, so an unchanged county has the same hash and is skipped.
- **Data that changes often stays out of the packs.** New prices are a small layer file. The county's shapes are not touched.

## What comes next

Real heights, walls and street lights, without sending pictures: [the plan](detail.md).

## Schema: what is in the map files

```mermaid
erDiagram
  CITY ||--|{ SQUARE : "is cut into"
  SQUARE ||--o{ BUILDING : has
  SQUARE ||--o{ ROAD : has
  SQUARE ||--o{ PLACE : has
  SQUARE ||--o{ TREE : has
  BUILDING ||--o{ SALE : "New York only"
  CITY {
    list squares
    map streets
    map zips
  }
  SQUARE {
    grid ground_heights
    image aerial_photo
  }
  BUILDING {
    number height
    number kind
    color roof
    line outline
  }
  ROAD {
    number width
    text name
    line path
  }
  PLACE {
    point position
    text name
    text category
  }
  TREE {
    point position
  }
  SALE {
    text unit
    number floor
    number price
    text month
  }
```

| File | One per | Holds |
|---|---|---|
| `index.json.gz` | city | the list of squares, streets and zip areas |
| `i_j.json.gz` | square | ground, buildings, roads, places, trees |
| `i_j.webp` | square | aerial photo; `i_j_s.webp` is the sharper one where it exists |
| `layers.json.gz` | city | extra data, such as school results, with source and last update |
| `destinations.json.gz`, `minimap.json.gz`, `prices.json.gz` | city | search, the small map, typical prices |

More diagrams, how Cloudflare serves it, and how to add your own data: [how it works](docs/how-it-works.md).

Every field is in the [file format](tile-format.md).

## Monthly updates

On the 6th of each month GitHub builds New York again from fresh public data (`pipeline/refresh.py`). It compares the result with what is live: buildings, sales, prices, trees. If something moved more than a month can explain, it stops and changes nothing. Otherwise it opens an issue with a before and after table and a link to review. Nothing goes live until someone merges it.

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

Layers of towns are points for now. Flood zones and wildfire are shaded areas with code of their own, see [flood-and-fire.md](flood-and-fire.md).

**Think before adding data about people or safety.** Figures on race, religion, health and similar are not accepted, because next to homes they steer people. Crime figures are easy to misread: use areas and not addresses, say the period and source, and set `"on": false`.
