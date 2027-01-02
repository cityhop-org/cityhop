<p align="center"><a href="https://cityhop.org"><img src="web/preview.jpg" width="720" alt="Cityhop: try a city before you move"></a></p>

<h1 align="center">Cityhop</h1>

<p align="center"><b>Walk, ride or fly through a real city in your browser, and see what it is like to live there before you move.</b></p>

<p align="center">
  <a href="https://cityhop.org"><b>Play now</b></a> ·
  <a href="CONTRIBUTING.md">Help build it</a> ·
  <a href="docs/how-it-works.md">How it works</a> ·
  <a href="https://github.com/cityhop-org/cityhop/issues/new/choose">Ask for your city</a>
</p>

<p align="center">
  <a href="https://github.com/cityhop-org/cityhop/actions/workflows/tests.yml"><img src="https://github.com/cityhop-org/cityhop/actions/workflows/tests.yml/badge.svg?branch=main" alt="Tests"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-24123a" alt="License: AGPL 3.0"></a>
</p>

![Riding down Fifth Avenue in New York, then flying over the rooftops](docs/images/ride.webp)

A map tells you a place is ten minutes away. It doesn't show you the hill, the six-lane road or the park on the way. Cityhop builds the real streets from open data and lets you go and look. It is free, with nothing to install and no account.

## What you can do

| | |
|---|---|
| ![A Manhattan tower with lit floors and sold prices](docs/images/sold-floors.jpg) | **See what homes cost.** In New York, floors light up where a flat sold in the last year. Everywhere else you see typical prices and rents for the area. |
| ![South Beach in Miami, with sand and sea](docs/images/beach.jpg) | **Get a feel for the streets.** Run, cycle, drive, or take a rocket bike over the rooftops. Shops, schools, parks and trees are where they really are. |

- Search any street, shop, address or zip code, in any city we have
- Set the time of day and the weather, and watch the light and the traffic change
- Switch extra data on and off, such as school results

**Where:** any US county that has been built, which is most of them. Midtown Manhattan has the most detail. Type a town or zip code in the search box.

## Run it yourself

You need Node 24 or newer, pnpm (`npm install -g pnpm@12`) and Python 3. The map of Midtown Manhattan is included.

```sh
git clone https://github.com/cityhop-org/cityhop.git
cd cityhop
make public
python3 -m http.server 8000 -d dist
```

Open http://127.0.0.1:8000. To build maps from the original data, or add a city, see [CONTRIBUTING.md](CONTRIBUTING.md).

## How it works

```mermaid
flowchart LR
  A["Open data<br/>maps, photos, heights,<br/>trees, sales"] --> B["Map builder<br/>Python"] --> C["Small files<br/>one per 512 m square"] --> D["Your browser<br/>loads what is near<br/>and draws it"]
```

There is no database and no server code. The first view needs less than 1 MB of map files, because your device draws the buildings itself. [More, with diagrams and the schema](docs/how-it-works.md).

## Real or guessed?

| Real | Guessed |
|---|---|
| Streets, building outlines, hills, shop names | Windows, doors, wall materials |
| Heights, where a county or the map has them | Other heights and some building types |
| New York sales, trees and school results | Which side of a floor a flat is on |
| Water, beaches and typical prices | House numbers, to within a few houses |
| | Traffic and people, which are simulated |

Please don't judge a commute by the traffic yet.

## Help out

You don't need to write code. Fixing a shop on [OpenStreetMap](https://www.openstreetmap.org) fixes it here at the next build. You can also [add data to a city](docs/how-it-works.md#layers-adding-your-own-data) with a single file, report a place that looks wrong, or build your own town. Start with [CONTRIBUTING.md](CONTRIBUTING.md).

## Data and license

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), under the ODbL. Every source and its terms are in [DATA.md](DATA.md).

The code is under the [GNU AGPL 3.0](LICENSE): use it, change it, share it. If you run a changed version for others, share your changes too.
