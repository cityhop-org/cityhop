<h1 align="center"><img src="web/logo.svg" width="44" alt=""> Cityhop</h1>

<p align="center"><b>See a place before you go.</b> Look up any US address, explore the neighborhood, and find out if you'd want to live there.</p>

<p align="center"><a href="https://cityhop.org"><b>Play now</b></a>, free in your browser. Nothing to install, no account.</p>

<!-- The video goes here, in place of the picture: drop local/video/cityhop.mp4 (make video) into this file in GitHub's editor. Its link has to stand on a line of its own. -->
<p align="center"><a href="https://cityhop.org"><img src="docs/images/start.jpg" width="800" alt="A bunny above the Strip in Las Vegas at night, with the words: See a place before you go"></a></p>

<p align="center">
  <a href="https://github.com/cityhop-org/cityhop/actions/workflows/tests.yml"><img src="https://github.com/cityhop-org/cityhop/actions/workflows/tests.yml/badge.svg?branch=main" alt="Tests"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-24123a" alt="License: AGPL 3.0"></a>
</p>

## What you can do

<!-- Change when the new sale records are live: "In Manhattan and Connecticut" below, and the row "Homes sold" in the table further down. About 1.25 million homes in 15 places are on their way. -->

| | |
|---|---|
| ![The search box with an address in Las Vegas typed in New York](docs/images/address.jpg) | **Look up an address.** Or a street, a place, a town or a zip code, anywhere in the US. You land in front of it, and can walk, ride or fly on from there, also over the county line. |
| ![New York with the floors lit where an apartment was sold](docs/images/sold.jpg) | **See what homes sold for.** In Manhattan and Connecticut, colored by how long ago, with filters. Elsewhere you see typical prices and rents. |
| ![The card of a home, with the closest shops, parks and schools](docs/images/nearby.jpg) | **Click a home.** What is known about it, and what is nearby: groceries, parks and coffee with walking times along real streets, the school district, and the closest schools with their grades and sizes. In 42 counties also the year it was built, its size, bedrooms and bathrooms. Save homes and compare up to four side by side. They are kept in your browser only. |
| ![The panel with map layers beside a park in New York](docs/images/layers.jpg) | **Switch map layers on and off.** See what each source adds, and which ones this place has. |
| ![A street in New York in the rain, and the panel for time and weather](docs/images/weather.jpg) | **Change the time and the weather.** You start with the real local time and weather. Then see it at night, in rain, snow or fog. |

The homes sold, their prices and the home's address in these pictures are made up.

## How we choose

Useful first, then fast, then realistic.

**What we don't do:** try to look exactly like real life, slow things down for looks, or pass off a guess as a fact.

## What is real, and what is a guess

| | Real | A guess |
|---|---|---|
| **Streets and buildings** | Streets and outlines, in every county | Windows, doors and walls. Many heights and building types |
| **Addresses** | Exact in 420 counties so far, such as the one around Las Vegas | Elsewhere, to within a few houses |
| **Homes sold** | Public records: apartments in Manhattan, homes in Connecticut | Which side of a floor an apartment is on |
| **A home's year, size, beds and baths** | Tax records, in 42 counties so far | Not shown elsewhere |
| **Typical prices** | By zip code and area, nearly everywhere | They say little about one home |
| **What is nearby** | Places on OpenStreetMap. Schools and school districts from national records | Minutes: walks follow real streets, but the pace is an average. Drives are worked out from the distance |
| **Time and weather** | The local time, and the weather from the National Weather Service | How the rain and snow look |
| **Trees** | The city's own count in Manhattan | Most others, and hedges and parked cars |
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
