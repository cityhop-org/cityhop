# Housing data

How homes and their prices get into Cityhop, and what is allowed in.

```mermaid
flowchart LR
  A["Settings file<br/>sources/sold/ct.json"] --> B["Fetch<br/>only the named columns"] --> C["Clean<br/>newest sale of each home"] --> D["Place<br/>county and 512 m square"] --> E["Check<br/>against last month"] --> F["Storage<br/>one small file per county"] --> G["Browser<br/>loads the county you are in"]
```

## What goes in

| | |
|---|---|
| Yes | Tables that a government publishes under a licence that lets anyone reuse them |
| Ask first | Public tables without a stated licence. "Anyone can view it" is not enough: write to the office and link its answer |
| Never | Listing sites, anything behind a login or a robot check, names of owners, buyers or sellers |

The code holds to this. `pipeline/sold.py` refuses a source without a licence and columns about people. On every run it also asks the source what its licence is, and stops if that changed.

Homes for sale or rent right now are not public records. They belong to listing services and need an agreement, so they stay out of this pipeline.

## Where we are

| Place | State | Why |
|---|---|---|
| Connecticut | Working | Public domain, with a map position for most sales. Published once a year, so the newest sale can be over a year old (September 2025, seen in December 2026) |
| New York City | Condos and co-ops, in `pipeline/sales.py` | Reads the floor from the unit number, which nobody else needs yet |
| Cook County, IL (Chicago) | Ask first | Fresh and complete, but states no licence. The table also holds buyers' and sellers' names |
| Philadelphia | Ask first | The city's listing says it reserves all rights |
| Texas, Utah and about ten other states | Not possible | Sale prices are not public there. Typical prices by zip code still show |

## Adding a place

Copy `sources/sold/ct.json`, fill it in and run `make sold ONLY=<name>`. Only Socrata tables with a map position in each row work so far, which covers many US states and cities. `counties` are Census codes, `months` counts back from the newest sale, and `types` turns the source's words into `house`, `condo` or `multi`. A type that is not listed is left out.

Size, rooms and year built come from another kind of record, with an importer and a list of sources of its own: [home-facts.md](home-facts.md).

## Being a polite guest

One request at a time, a second apart, up to 50,000 rows each: Connecticut takes three. When a server says it is busy, we wait as long as it asks. Runs are monthly.

## The file

`sold/<county>.sold.json.gz` holds `source`, `url`, `license`, `newest`, `count`, `middle` (price in $1000) and `squares`: `{"i_j": [[x, y, price in $1000, "2025-09", kind, address], ...]}`, newest first. `x, y` are whole metres in the square, `kind` is 0 house, 1 condo, 2 two to four homes. The position is where the source puts the address, often at the street in front, so `web/src/sold-homes.ts` gives each sale the nearest building within 45 m. Once the county's house numbers are loaded, after the first view, it prefers the side of the street with such numbers, odd or even. It is still sometimes the house next door; the address on the pin is the one from the records.

Clicking a building opens a card with its sale (`web/src/homes.ts`), and a label over its roof with the same address and price (`web/src/home-words.ts`). Without a sale both give the typical price of the zip code and say so. A `~` marks an estimate, and a click on it says why. A sale that lies outside the building it was given is marked that way, and never makes an office a home. One whose number belongs across the street does not name the home. When three or more homes in a building have the same price and month, the card and the pin give no price: it may be one deal, written down for each.

![A building in New York with a thin outline, a label over its roof and the card beside it](images/home-card.jpg)

It is a separate file so that a new month of sales never touches the maps. Upload and going back to an earlier version work as in [storage](storage.md).

## Filters and colours

The button beside the search box opens one panel that decides which homes show, in the 3D view, on the price pins and on the small map. It offers only filters that this place has data for: New York's sales do not say what kind of home it is, so that filter is missing there.

- **A filter is one line** in `FILTERS` in `web/src/filter.ts`: its name, a choice or a range, which records it is for and how to read the value. The panel, the count and saving it need no more code. A field that a source never has is left out of its records. A record that does not say, `null`, is hidden by a filter on that field.
- **Everything asks two functions:** `passes(record)` and `colourOf(month)`. A new source makes records like `{of: 'sold', price, month, home}` and draws what passes.
- **Colour is how long ago it sold**, from bright to dark green: 1, 3, 6, 12 months and older, counted from the newest record and not from today, because Connecticut's come out a year late. The panel names the real months. One hue that only gets darker also works for colour-blind people, and keeps clear of the yellow of a chosen home.
- **Choosing recolours, it never rebuilds.** Squares get new colours a few at a time, 2 ms a frame.

Homes for sale and for rent are not in yet, and the panel says so.

## Where a flat lights up in New York

A sale names the flat, such as 12C. That gives the floor and the line, not the side of the building. No public record says that, so the place is a guess and the card says so.

- **The name** (`flat-rules.ts`): `12C` and `1203` are a line on floor 12. `12CD` and `12C/D` are flats made into one, next to each other. `4/5B` is one flat on two floors. `PHB` is B on the top floor. In a building with room for few flats, `F` and `R` are the front and the rear, and `N`, `E`, `S`, `W` the sides.
- **The wall** (`flat-walls.ts`): an outer wall with windows, not one that a neighbour of at least a third of the height touches, and never a courtyard. A flat starts and ends between two windows and may go round a corner.
- **How many on a floor:** one for each 90 m² of the outline, with at least two windows each. Measured: in buildings whose sales show six lines or more it is 99 m² in the middle. If the letters that sold go further than that, they decide the width. The number of homes in a building is not in our New York files.
- **The same place, always:** it follows from the building and the letter alone. A is at the street and the others follow around the building. A letter beyond the expected number takes the far part of someone's place, so a new month of sales can make a flat narrower but moves none.
- **The wall that is drawn:** where a building stands 40 cm behind its outline (`buildings/overlap.ts`), its flats do too.
- **When it is not clear,** or the walls are drawn without windows, a thin line marks the floor. So does the second of two names that lead to the same place, such as `9B` and `902`. Without a floor nothing lights up.

Buildings with such sales are drawn with the city's number of floors, so that a lit flat covers a row of windows.

## Uploading by itself

`.github/workflows/ingest.yml` is for every kind of data that goes to storage; homes sold are the first. It runs on the 8th of each month. Its first job fetches and checks, and has no keys. Its second job uploads, and is off until someone with access does this once:

1. In Cloudflare, make an R2 key named `github-ingestion` that can read and write objects in the map bucket only.
2. In the repository settings, make an environment named `map-storage`, limited to the `main` branch, with secrets `R2_ACCOUNT`, `R2_BUCKET`, `R2_KEY_ID` and `R2_SECRET`.
3. Add a repository variable `INGESTION` with the value `on`.

The same switch lets this workflow and the monthly update of New York write down how they went, see [what each job did](storage.md#what-each-job-did). A failed run opens an issue, also without it.

GitHub switches scheduled jobs off after 60 days without activity in a public repository. The Actions page has a button to switch them on again.
