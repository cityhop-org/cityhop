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

The code holds to this. `pipeline/sold.py` refuses a source without a licence and columns about people, also in its filters. On every run `pipeline/tables.py` asks each publisher what its terms are and stops if they changed: on Socrata the name of the licence, elsewhere the words that the settings quote from the publisher's own page.

Homes for sale or rent right now are not public records. They belong to listing services and need an agreement, so they stay out of this pipeline.

## Where we are

| Place | People | Homes | Newest | Updated | Licence |
|---|---:|---:|---|---|---|
| [Florida](https://floridarevenue.com/property/Pages/DataPortal.aspx) | 23.35 M | 482,836 | 2026-06-01 | Once a year | No restrictions on the use of tax rolls, Florida Department of Revenue |
| [Illinois](https://illinois-edp.data.socrata.com/d/it54-y4c6) | 12.42 M | 205,897 | 2026-12-23 | Weekly | Public Domain |
| [New Jersey](https://www.arcgis.com/home/item.html?id=533599bbfbaa4748bf39faf1375a8a9c) | 9.50 M | 131,342 | 2025-01-23 | About once a year | Anyone may view, copy or distribute, State of New Jersey conditions of use |
| [New York City](https://data.cityofnewyork.us/d/usep-8jbt) | 6.82 M | 28,617 | 2026-11-30 | Monthly | No restrictions on use, NYC Administrative Code 23-502 |
| [Maryland](https://opendata.maryland.gov/d/ed4q-f8tm) | 6.26 M | 120,701 | 2026-11-30 | Monthly | Public Domain |
| [Connecticut](https://data.ct.gov/d/5mzw-sjtu) | 3.68 M | 60,768 | 2025-09-30 | Once a year | Public Domain |
| [Around Minneapolis and St. Paul](https://www.arcgis.com/home/item.html?id=9c1267487c5e48c287262c21665d0389) | 3.20 M | 77,360 | 2026-09-28 | Not stated | Public domain under the Minnesota Government Data Practices Act |
| [Around Portland, Oregon](https://www.arcgis.com/home/item.html?id=b3cabe5845ec47eab61c54e0c631313c) | 1.83 M | 40,275 | 2026-10-01 | Every three months | RLIS Open Database End User License Agreement |
| [Allegheny County, Pennsylvania](https://data.wprdc.org/dataset/real-estate-sales) | 1.23 M | 18,621 | 2026-11-13 | Daily | CC0 |
| [Denver](https://data.colorado.gov/d/tsdg-z9uy) | 0.73 M | 16,652 | 2026-12-23 | Daily | Public Domain |
| [Washington, DC](https://www.arcgis.com/home/item.html?id=ee35b5aa5ca643679fb37c141c532a92) | 0.70 M | 8,691 | 2026-12-17 | Daily | CC BY 4.0 |
| [Cleveland](https://www.arcgis.com/home/item.html?id=44bd466d14ce4d90bc0671c524bf16c2) | 0.37 M | 11,586 | 2026-12-25 | Weekly | ODbL |
| [Ottawa County, Michigan](https://www.arcgis.com/home/item.html?id=d0d8cad4b70f40119c8f8773c8c5400b) | 0.31 M | 6,256 | 2026-12-23 | Not stated | Ottawa County open data terms: copy, modify, publish and distribute, with credit |
| [Worcester, Massachusetts](https://www.arcgis.com/home/item.html?id=14aa69447036464ab7301d57616a32de) | 0.21 M | 2,718 | 2026-11-12 | Not stated | May be freely distributed, with credit to the City of Worcester |
| [Pitkin County, Colorado](https://www.arcgis.com/home/item.html?id=61a4e9c245214fe9aea167cae4fdd943) | 0.02 M | 779 | 2026-09-03 | Not stated | CC BY 4.0 |
| **All** | **71 M, 21 % of the US** | **1,213,099** | | | |

Seen on 1 and 2 January 2027. "People" is everyone who lives there, in the Census estimate for 2024, without counties where hardly any sale could be placed. Each home counts once, with its newest sale. The files hold more rows, because a square on a county line is in the files of both counties. Sales are from 24 months: 12 in New York and 18 in Florida, where the source holds no more. All have a price, a day or month, and an address. Manhattan is not in this table: it has its own file, made by `pipeline/sales.py`.

A few Illinois counties stay almost empty, such as Champaign, because the address list that places the sales has no addresses there. Connecticut and New Jersey come out late, and the filter panel says so: "Newest record: Jan 2025, 2 years ago".

**What is left out.** Prices under $20,000 everywhere, which takes out the $0 and $1 deeds. Where the source says more, we use it:

| Place | Kept |
|---|---|
| Connecticut | sales without a "non-use" code |
| Florida | qualification codes 01 and 02, which the state calls arm's length |
| Illinois | one parcel, not between relatives, no exemption claimed |
| Maryland | "Private arms-length transfer, Improved" |
| Washington, DC | qualified sales |
| Allegheny County | "Valid sale" |
| Ottawa County | the table holds arm's length sales only; one parcel |
| Denver | warranty and bargain-and-sale deeds |
| New York City | $100,000 and more, because the city marks no family transfers |
| New Jersey, Minneapolis and St. Paul, Portland, Cleveland, Worcester, Pitkin County | the source does not say, so some family or multi-parcel deeds may be among them |

**One sale, many rows.** Florida's table has a row for each shape of a parcel, so one flat came up to 29 times, each at another point. Rows with one address, price and month are one sale, on the middle one of its points, unless parcel number and deed both say otherwise.

The files of 2 January 2027 were made before Florida was asked for parcel and deed numbers, because its server answered too slowly. So about two hundred flats without a number in their address may be missing there. In 409,003 Florida sales that we did get with a deed, no deed covered homes at two addresses.

**One price for many homes.** Who buys forty homes with one deed pays one price, and the records often give it to each of the forty. `pipeline/deals.py` leaves such sales out:

- homes on the same deed, with the same day and price, where the source gives the number of the deed: Florida, Illinois, New Jersey, Maryland, Allegheny County, Denver, Pitkin County. A flat and its parking space at one address count as one home
- elsewhere, three homes or more with one day and price, when chance cannot explain it and they lie apart or cost 1.6 times what homes around them do. Eight new houses in one street at the usual price stay
- two neighbours with one price of 1.6 times the usual

Then it leaves out what costs less than a tenth, or more than 25 times, what homes of its kind within about 1.5 km do: half a house, a parking space or a typing error. Villas among villas stay.

| | Same sale again | One deal | Too far from every price around |
|---|---:|---:|---:|
| Florida | 7,863 | 28 | 361 |
| Illinois | 2 | 12 | 542 |
| New Jersey | 302 | 674 | 383 |
| New York City | 2 | 944 | 19 |
| Maryland | 13 | 16 | 87 |
| Connecticut | 5 | 0 | 40 |
| Around Minneapolis and St. Paul | 52 | 1,306 | 89 |
| Around Portland, Oregon | 0 | 199 | 78 |
| Allegheny County, Pennsylvania | 4 | 0 | 2 |
| Denver | 8 | 413 | 8 |
| Washington, DC | 1 | 2 | 1 |
| Cleveland | 1 | 540 | 1 |
| Ottawa County, Michigan | 20 | 0 | 4 |
| Worcester, Massachusetts | 1 | 98 | 20 |
| Pitkin County, Colorado | 130 | 39 | 24 |
| **All** | 8,404 | 4,271 | 1,659 |

What has no house number, such as "R/W" or "No situs", and parking and storage spaces are left out too.

**Places by address.** Illinois and Washington, DC give no position. They are looked up in the US [National Address Database](https://www.transportation.gov/gis/national-address-database). A sale counts only when number, street and, where given, zip code are the same and all such addresses lie within 60 m. New York and Allegheny County go by lot or parcel number first. What is not certain is left out.

## Ask first

These publish prices and dates, but no clear permission to reuse them. Nothing of theirs is downloaded. A friendly letter may be enough.

| Place | People | What it says |
|---|---:|---|
| Massachusetts, [all parcels](https://www.arcgis.com/home/item.html?id=73d4c766167848b795f1048cad3919c7) | 7.1 M | Nothing about reuse there. Its site says the data are public records; we could not open that page |
| New York State outside the city, SalesWeb | 11.4 M | Terms not found |
| Indiana, [sales disclosures](https://www.stats.indiana.edu/about/sdf.asp) | 6.9 M | No terms, and whole files hold names |
| Wisconsin, [transfer returns](https://www.revenue.wi.gov/Pages/ERETR/data-home.aspx) | 6.0 M | We could not read the page |
| King County, WA (Seattle) | 2.3 M | "Any sale of this map or information on this map is prohibited except by written permission". Lists of people not for commercial use |
| Philadelphia | 1.6 M | "Reserves all rights in the database" |
| Franklin County, OH (Columbus) | 1.4 M | States no licence |
| Mecklenburg County, NC (Charlotte) | 1.2 M | States no licence |
| Fairfax County, VA | 1.2 M | "All rights are reserved", internal or personal use only |
| Snohomish County, WA | 0.9 M | No commercial use of lists of people |
| Detroit | 0.6 M | States no licence |
| Stark County, OH; Norfolk, VA; Arlington, VA; St. Louis | 1.1 M | No licence stated, or none we could confirm. Norfolk's older table is public domain but ends in March 2023 |

Cook County's own table (Chicago) states no licence either, but the state's table covers it.

**Open, but not usable yet.** Wake, Buncombe and Pitt counties in North Carolina, Jefferson County in Colorado, Winchester, Roanoke County and Charlottesville in Virginia, and Gilpin and Montezuma counties in Colorado name an open licence, but their servers did not answer us. Santa Monica (April 2024), Mesa County (November 2024) and Sarpy County (2023) are open but old. Spokane County allows no commercial use.

**Not possible.** In Alaska, Idaho, Kansas, Louisiana, Mississippi, Missouri (most counties), Montana, New Mexico, North Dakota, Texas, Utah and Wyoming prices are not public. Typical prices by zip code still show. This list is from real estate guides, not from each state's law.

## Adding a place

Copy a file in `sources/sold/`, fill it in, add a made-up row of it to `tests/fixtures/sold.json` and run `make sold ONLY=<name>`.

| Setting | |
|---|---|
| `kind`, `address` | `socrata`, `arcgis` (a layer, its number at the end) or `ckan` |
| `license`, `terms` | what it is called, and where the publisher says so: `[{"url", "says"}]` with its own words. Only Socrata with a named licence needs no `terms` |
| `columns` | `address`, `price`, `date`, and `point`: one column, `[latitude, longitude]`, or `""` for the place on the map server. Several columns are a list, or a text such as `"{number} {street}"`. A date can be `[year, month]` |
| `types` | `{"Single Family": "house"}`, or rules tried in order: `[[column, pattern, "house", "condo", "multi" or null]]`. What no rule names is left out |
| `where`, `since` | filters in the server's own language. `{first}` is the first day to ask for |
| `months`, `late` | how far back to go from the newest sale, and how many months late the source may be |
| `look_up` | a second table that gives what is missing, found by `parcel` or `street`. It needs a licence too |
| `step` | for a very large layer: look through so many rows at a time |
| `slow` | takes more than an hour: only runs when it is named |
| `credit` | the line to show, when it is more than `source`. `{today}` is the day it was fetched |

Size, rooms and year built come from another kind of record, with an importer and a list of sources of its own: [home-facts.md](home-facts.md).

## Being a polite guest

One request at a time to a source, a second apart. When a server says it is busy, we wait as long as it asks. Answers are kept in `raw/us/sold/` for 20 days, so a stopped run goes on where it was. Runs are monthly, except for Florida and Illinois: run those by hand, with `make sold ONLY="fl il"`. They take many hours on a slow day, and Florida changes once a year.

## The file

`sold/<county>.sold.json.gz` holds `source`, `url`, `license`, `newest`, `count`, `middle` (price in $1000) and `squares`: `{"i_j": [[x, y, price in $1000, "2025-09", kind, address], ...]}`, newest first, and no more than the newest 60,000. Only Cook County (Chicago) has more: it goes back to August 2025. `x, y` are whole metres in the square, `kind` is 0 house, 1 condo, 2 two to four homes. The position is where the source puts the address, often at the street in front, so `web/src/sold-homes.ts` gives each sale the nearest building within 45 m. Once the county's house numbers are loaded, after the first view, it prefers the side of the street with such numbers, odd or even. It is still sometimes the house next door; the address on the pin is the one from the records.

Clicking a building opens a card with its sale (`web/src/homes.ts`), and a label over its roof with the same address and price (`web/src/home-words.ts`). Without a sale both give the typical price of the zip code and say so. A `~` marks an estimate, and a click on it says why. A sale that lies outside the building it was given is marked that way, and never makes an office a home. One whose number belongs across the street does not name the home. When three or more homes in a building have the same price and month, the card and the pin give no price: it may be one deal, written down for each.

![A building in New York with a thin outline, a label over its roof and the card beside it](images/home-card.jpg)

It is a separate file so that a new month of sales never touches the maps. Upload and going back to an earlier version work as in [storage](storage.md).

## What shows over homes

The button beside the search box opens one panel. In it one thing is chosen that colors and labels the homes, and then filters narrow it down.

| Choice | From | Exact? |
|---|---|---|
| Sold price and when | the sales files. The start, where there are any | yes |
| Year built, size | the [tax records](home-facts.md), in New York the city's list of buildings | yes |
| Typical price of the area | Zillow, by zip code | marked with `~` |
| School zone, school district | their [borders](school-zones.md) | the panel says to ask the school |
| Minutes to work, or to another place someone saved | the streets of the map, by car without traffic | marked with `~` |
| Nothing | | |

- **Only homes and places, never people.** Nothing about who lives somewhere may color, label, filter or sort homes: no age, family, income, race or ethnicity. That would steer people, which fair housing law is about. `tests/js/over-homes.test.mjs` looks at the words of every choice and filter.
- **A choice is one entry** in `LENSES` in `web/src/lenses.ts`, and a line in `say()` in `web/src/home-lens.ts` that finds the value of a home. What a place has no data for can't be picked and says why, see `missing()` there.
- **Painted homes.** The homes themselves take the color, and what is not known or filtered out turns pale grey (`web/src/paint.ts`). The meshes that stand get one more list, a color for each corner, and a second version of the material of buildings reads it, 3 ms a frame. So no square is built again and nothing more is drawn. Homes sold keep their glow.
- **At most eight labels,** the nearest homes that are not hidden. For areas it is one label for each.
- **Over a county line** each home goes by the records of its own county. Where the county someone is in has none, the legend says so, and the homes behind keep their color.
- **The colors** of a scale go from light to dark, so that the lightness alone tells the steps apart. Four others are for areas, and two areas side by side never share one.
- **Nothing of it is fetched at the start.** `web/src/over-homes.ts` comes with the first choice that needs it, tax records only for the squares that stand, and streets only for minutes.
- **Kept and shared.** The choice stays in the browser. A shared link carries it, `&show=year&only=year.2000.`, for that visit only: the own choice comes back with the next one. Someone's places are never in a link.

![Homes in Denver colored by the year they were built](images/over-homes.jpg)

**Filters**

- **A filter is one entry** in `FILTERS` in `web/src/filter.ts`: its name, a choice or a range, which records it is for and how to read the value. The panel, the count and saving it need no more code. A field that a source never has is left out of its records, and filters nothing. A record that does not say, `null`, is hidden by a filter on that field.
- **Year, size and bedrooms** are looked up for the homes in the squares around the rider. With such a filter on, the small map shows only sales there.
- **Everything asks two functions:** `passes(record)` and `colourOf(month, newest)`. A new source makes records like `{of: 'sold', since, price, month, home}` and draws what passes.
- **Each place counts from its own newest month.** `since` in a record is the newest month of the county its file is of, or of New York. So "within 12 months" can mean since December 2025 on one side of a county line and since February 2024 on the other, in one view. The panel names the month of the county the rider is in.
- **The color of a sale is how long ago it was**, from bright to dark green: 1, 3, 6, 12 months and older, counted from the newest record of that place and not from today, because Connecticut's come out a year late. The panel names the real months. One hue that only gets darker also works for color-blind people, and keeps clear of the yellow of a chosen home.
- **Choosing recolors, it never rebuilds.** Squares get new colors a few at a time, 2 ms a frame.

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
