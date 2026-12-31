![Cityhop: try a city before you move there](web/preview.jpg)

# Cityhop

**Try a city before you move there.** Walk, ride, drive or fly through real streets in your browser, and see what is near, how far things are and what homes cost.

**[Play it at cityhop.org](https://cityhop.org)**. Free, built from open data, no account and no install.

| Fly beside a tower and see which floors sold, and for how much | Ride down an ordinary suburban street |
|---|---|
| ![A Manhattan apartment tower with lit floors and sold prices](docs/images/sold-floors.jpg) | ![A tree-lined road in Dunwoody, Georgia](docs/images/dunwoody.jpg) |

## What you can do

- Walk, cycle, drive, or take a rocket bike over the rooftops
- Search for a street or place and land there
- See shops, restaurants, schools and typical home prices around you
- In New York, see condo and co-op sales from the last year on the floor where they happened
- Change the time of day, with traffic that follows the clock

**Cities so far:** part of Manhattan (about 14th to 59th Street), and Dunwoody, Georgia.

## Run it on your computer

| | You need | What to do |
|---|---|---|
| **Play with the included maps** | Node 20+, Python 3 | `make public`, then `python3 -m http.server 8000 -d dist` and open http://127.0.0.1:8000 |
| **Build the maps yourself** | also [uv](https://docs.astral.sh/uv/) | `make build` for Dunwoody or `make nyc` for Manhattan, then `make serve` and open http://127.0.0.1:8932 (New York opens first; add `?town=dunwoody` for Dunwoody) |
| **Add your own city** | also some patience | Follow [Add a city](CONTRIBUTING.md#add-a-city) |

Start with a copy of the repo. Both cities are in it, about 25 MB:

    git clone https://github.com/cityhop-org/cityhop.git
    cd cityhop

`git pull` brings newer maps when a city has been rebuilt. As more cities arrive, the map files will move out of the repo into one download per city.

## How it works

```mermaid
flowchart LR
  A["Open data<br/>maps, aerials, heights,<br/>trees, sales"] --> B["Map builder<br/>pipeline/, Python"]
  B --> C["Map files<br/>512 m squares"]
  C --> D["Static website<br/>no server code"]
  D --> E["Your browser<br/>loads nearby squares,<br/>draws the buildings"]
```

The first view loads under 1 MB. There is no database: a city is a folder of small files.

### What is in the map files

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

More diagrams, how Cloudflare serves it, and how to add your own data: [how it works](docs/how-it-works.md). Every field is in the [file format](docs/tile-format.md), and the [code map](docs/code-map.md) says what each source file does.

## What is real and what is a guess

| Real | Guessed |
|---|---|
| Streets, building outlines, hills, shop names | Windows, doors, wall materials |
| Building heights, where a county or the map has them | Some building types and heights |
| New York trees and sale prices | Trees elsewhere, read from aerial photos |
| | Traffic and pedestrians, which are simulated |

Floors in New York are read from unit numbers, so some are a floor off. Don't use the simulated traffic to judge a commute.

## Data and credits

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), under the ODbL. Every source and its terms are listed in [DATA.md](DATA.md).

## License

The code is under the [GNU AGPL 3.0](LICENSE): use it, change it, share it. If you run a changed version for others, share your changes too. Map files built from OpenStreetMap are under the ODbL, and other sources keep their own terms, listed in [DATA.md](DATA.md).
