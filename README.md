<h1 align="center"><img src="web/logo.svg" width="44" alt=""> Cityhop</h1>

<p align="center"><b>Get a feel for a place before you go.</b> Look up any US address, explore the neighborhood, and find out if you'd want to live there.</p>

<p align="center"><a href="https://cityhop.org"><b>Play now</b></a>, free in your browser. Nothing to install, no account.</p>

<!-- Short reels cut from the video that `make video` records: WebP, 30 pictures a second, 2 to 6 seconds. -->
<p align="center"><a href="https://cityhop.org"><img src="docs/images/ride.webp" width="800" alt="Hopping through Las Vegas at night, past the Capitol in Washington, DC, and the Golden Gate Bridge, with the words: Get a feel for a place before you go"></a></p>

<p align="center">
  <a href="https://github.com/cityhop-org/cityhop/actions/workflows/tests.yml"><img src="https://github.com/cityhop-org/cityhop/actions/workflows/tests.yml/badge.svg?branch=main" alt="Tests"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-24123a" alt="License: AGPL 3.0"></a>
</p>

## What you can do

| | |
|---|---|
| ![An address in Las Vegas is typed into the search box, and the ride goes on in front of it](docs/images/address.webp) | **Look up an address.** Or a street, a place, a town or a zip code, anywhere in the US. You land in front of it, and can walk, ride or fly on from there, also over the county line. |
| ![Flying over a street in Denver with the prices of homes that sold](docs/images/sold.webp) | **See what homes sold for.** Real sales from public records, in 243 counties and Manhattan so far, colored by how long ago, with filters. Elsewhere you see typical prices and rents. |
| ![The card of an example home opens, with the time to work and the closest shops, parks and schools, and it is saved](docs/images/nearby.webp) | **Click a home.** What is known about it, and what is nearby: groceries, parks and coffee with walking times along real streets, and the closest schools with their grades and sizes. Add the place where you work, and it says how long the drive is. In 100 counties and New York it also names the schools the home is zoned for. In 98 counties also what tax records say: mostly the year it was built and its size, and in 15 of them bedrooms and bathrooms. Save homes with the heart, and compare up to four side by side. They are kept in your browser only. |
| ![Map layers go off and on again around the Flatiron Building in New York](docs/images/layers.webp) | **Switch map layers on and off.** See what each source adds, and which ones this place has. |
| ![New York from day to a night with snow](docs/images/weather.webp) | **Change the time and the weather.** You start with the real local time and weather. Then see it at night, in rain, snow or fog. |

The sales in these reels are real, and none of them says which home it was. The home on the card is only an example.

## How we choose

Useful first, then fast, then realistic.

**What we don't do:** try to look exactly like real life, slow things down for looks, or pass off a guess as a fact.

## What is real, and what is a guess

| | Real | A guess |
|---|---|---|
| **Streets and buildings** | Streets and outlines, in every county. Domes, towers and some bridges in their real shape, in 16 counties so far | Windows, doors and walls. Many heights and building types |
| **Addresses** | Exact in 420 counties so far, such as the one around Las Vegas | Elsewhere, to within a few houses |
| **Homes sold** | Public records: more than 1.2 million sales in 243 counties, and apartments in Manhattan | Which side of a floor an apartment is on |
| **Flood and wildfire risk** | FEMA's flood zones in Massachusetts so far, and wildfire classes of the US Forest Service in 18 counties. Made for areas, not for one home | Nothing is guessed: what is not mapped says so |
| **A home's year and size** | Tax records, in 98 counties so far. Beds and baths in 15 of them | Not shown elsewhere |
| **Typical prices** | By zip code and area, nearly everywhere | They say little about one home |
| **Time to work** | The quickest way by car on real streets | Rush hour: an average for the whole metro area |
| **Schools** | Schools and districts from national records. School zones in 100 counties and New York | Ask the district to be sure |
| **What is nearby** | Places on OpenStreetMap | Minutes: walks follow real streets, but the pace is an average. Drives are worked out from the distance |
| **Time and weather** | The local time, and the weather from the National Weather Service | How the rain and snow look |
| **Trees** | The city's own count in Manhattan. Laser scans in parts of three counties | Most others, and hedges and parked cars |
| **Traffic and people** | | All of it. Please don't judge a commute by it |

In the game a `~` or the word "about" marks an estimate, and "What covers this place" in the menu lists what we have there and how old it is. Every source and its terms: [DATA.md](DATA.md).

Homes for sale or rent right now are not in Cityhop.

## Run it yourself

You need Node 24 or newer, pnpm 12 (`npm install -g pnpm@12`) and Python 3.

```sh
git clone https://github.com/cityhop-org/cityhop.git && cd cityhop
make public
python3 -m http.server 8000 -d dist
```

Open http://127.0.0.1:8000. Manhattan is included. Other counties are not in the repository yet ([#112](https://github.com/cityhop-org/cityhop/issues/112)), but you can [build a place yourself](CONTRIBUTING.md#build-the-maps).

## Help out

- **Without code:** fix a shop or a building on [OpenStreetMap](https://www.openstreetmap.org), and it is right here after the next build. Or [tell us what looks wrong, or which data we should add](https://github.com/cityhop-org/cityhop/issues/new/choose).
- **With code:** start with [CONTRIBUTING.md](CONTRIBUTING.md), then [where things are](docs/code-map.md) and [how it works](docs/how-it-works.md), with diagrams. You can [add data to a city](docs/how-it-works.md#layers-adding-your-own-data) with a single file.
- **What comes next** is the [list of issues](https://github.com/cityhop-org/cityhop/issues). P0 comes first, then P1 and P2.

## License

The code is under the [GNU AGPL 3.0](LICENSE): use it, change it, share it. If you run a changed version for others, share your changes too.

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), under the ODbL. The other sources are in [DATA.md](DATA.md).
