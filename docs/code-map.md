# Code map

The map builder (`pipeline/`, Python) and the viewer (`web/`, plain JavaScript, no build step) share only the tile file format, described in [tile-format.md](tile-format.md). Keep it that way.

    pipeline/towns/        one small config per town: name, origin, OpenStreetMap area
    pipeline/build.py      entry point, runs the steps in order
    pipeline/sources.py    downloads, kept in raw/
    pipeline/geo.py        coordinates, cutting roads at tile borders, rectangles
    pipeline/buildings.py  decides house, townhouse row or commercial
    pipeline/places.py     finds petrol stations, churches, parking decks and other places with a known shape
    pipeline/tiles.py      sorts the map into tiles and writes them
    web/src/town.js        which town or county this is, and where its files are
    web/src/net.js         fetching and the byte counter
    web/src/files.js       where each kind of file lives, and the loaders for whole files
    web/src/square.js      one square: from packed bytes to numbers, with only the sources that are on
    web/src/sources.js     every source in one list: what loads it, what switches it off
    web/src/sourcepanel.js the switches for them, in "What covers this place"
    web/src/world.js       which tiles are loaded, height and street lookups
    web/src/tile-mesh.js   tile data to meshes
    web/src/buildings/     houses, townhouses, offices, shops, signs, trees
    web/src/planting.js    where hedges, trees, parked cars and other estimated things stand, by rules, in the worker
    web/src/garden.js      draws the ones close by. P switches them off
    web/src/places/        those places, one file per family, and car parks (lots.js)
    web/src/materials.js   textures and shaders, all drawn in code
    web/src/rider.js       every ride in one list (RIDES), most of their models, controls, camera
    web/src/rides/         models with a file of their own: falcon.js
    web/src/listings.js    pins for homes for rent and sale, from data/listings.json if there is one
    web/src/geo.js         lat/lon and zip lookups
    web/src/about.js       the "How it works" window
    web/src/system.js      the live system diagram inside that window
    web/style.css          the interface look
    web/ui.json            default on-screen setup: edit this for your own copy
    web/src/config.js      on-screen setup, with each person's own choices on top
    web/src/settings.js    the "Customize" window
    web/src/filter.js      which records show, and the colour for how long ago a home sold
    web/src/filterpanel.js the panel for both, built from the list in filter.js
    web/src/markers.js     icons and names over places
    web/src/datatab.js     the live Data tab: disk, network, graphics memory
    web/src/stack.js       "Build a street": the sources piling up, one by one
    web/src/goal.js        "What's next": a building that gets closer to the real one (docs/detail.md)
    web/src/frames.js      frame times, pauses and what caused them
    web/src/framestrip.js  the same as a rolling graph on screen, G shows it
    web/src/testride.js    ?test in the address: flies by itself and counts late frames
    web/src/compass.js     the direction strip under the search box
    web/src/street-objects.js   street lights, poles, signals and signs near you, from pipeline/mapillary.py
    web/src/water.js       sea, lakes, rivers and beaches on the ground
    web/src/addresses.js   finds a house number
    web/src/streets.js     suggests addresses anywhere in the US, pipeline/streets.py makes its list
    pipeline/openaddresses.py  exact house numbers from counties that publish them, and which of those may be used
    pipeline/lanes.py      adds named service roads to the search of counties that are already built
    web/src/names.js       finds places, streets and states anywhere in the US, pipeline/names.py makes its list
    tools/find-check.mjs   checks that about 70 known places are found
    tools/live-addresses.mjs  asks for the real public addresses in tools/addresses.json: make live
    web/src/howaddress.js  explains both in How it works
    web/src/buildings/region.js   how homes usually look in each part of the US
    pipeline/laser.py      wall heights and roof shapes from USGS laser scans, for a test area
    pipeline/water.py, addresses.py, photos.py   the extra parts of a county
    tools/golden.mjs       compares the look with the approved pictures in tests/golden/ (docs/golden.md)
    tools/perf.mjs         fails when the game gets heavier than tools/perf-limits.json allows
    tools/cut_places.py    cuts the pieces of four counties that the tests use, from tools/places.json
    tools/bundle.mjs       packs the code for the website, pipeline/site.py runs it. tools/published.mjs serves the result to measure it
    tools/bench.mjs        times opening a place and flying through it: make bench
    web/src/prices.js      typical home values and rents by area
    web/src/searchbox.js   the search box and its list (search.js does the matching)
    web/src/links.js       buttons to Zillow and Redfin for the zip you are in
    web/src/quality.js     how good the data is at each spot, and the overlay for it
    web/src/coverage.js    "What covers this place", from web/coverage.json.gz, made by pipeline/coverage.py
    web/src/hover.js       the light outline around the home under the mouse
    web/src/tile-shape.js  from a square's numbers to its triangles. Runs in worker.js, which shapes.js hands the work
    web/src/walls.js       solid buildings: what stops a rider, and roofs to land on
    web/src/physics.js     gravity, jumps, thrust, hills
    web/src/flight.js      quick rocket settings in the panel
    web/src/map-labels.js  prices and names on the small map
    web/src/minimap.js     the small map: near, city, county
    web/src/sky.js         time of day
    web/src/traffic.js     simulated cars; the driving rules are in traffic-model.js
    web/src/main.js        wires it together
    tests/                 python/, js/ and smoke/ (browser)
    web/src/anywhere.js    a full US address, looked up in whichever county it is in
    web/src/target.js      the glow and pin on the house someone looked up
    web/src/sold.js        New York flats sold in the last year, on their floor
    web/src/sold-homes.js  homes sold elsewhere: finds the house, its glow and its pin
    web/src/homes.js       which building was clicked, and what we know about it
    web/src/home-card.js   the card about a home and the light around it; openAt(x, y) opens it from anywhere
    web/src/tap.js         tells a tap from a drag
    web/src/project.js     links to the code and to donate
    pipeline/towers.py     New York's measured heights, building years and stepped towers
    pipeline/relations.py  buildings with courtyards or several parts, which the county files leave out
    pipeline/sold.py       homes sold in other places, one file per county
    pipeline/sales.py      matches New York sales to buildings and floors
    pipeline/publish.py    copies the map files anyone may see into public-data/
    pipeline/site.py       assembles the public website
    pipeline/layers.py     checks and packs layers/<town>/*.json
    pipeline/schools.py    New York school results, as a layer
    web/src/layers.js      draws layers and their switches
    web/src/howdata.js     the Cloudflare and Data tabs of "How it works"
    web/src/cities.js      search across cities, and links that land at a spot in another one
    web/src/share.js       a link to exactly where you are, and landing on one
    web/src/hop.js         melts one city into the next while it loads
    pipeline/around.py     zip borders, prices and small maps for every county
    pipeline/gazetteer.py  every US town and zip code, for the search box
    pipeline/sync.py       uploads finished counties to R2
    pipeline/match.py      whether heights and roof colours belong to this version of a square
    worker/index.js        answers for county files, from R2
    pipeline/nearby.py     grocery stores, parks, schools and more for "What's nearby", one file per county
    web/src/nearby.js      the closest of each, in the home card or for the spot you are at (B)
    tools/serve.mjs        the site as it runs online, on your computer

## Where new things go in a square

A square is built in two steps, so that most of the work runs in a worker (`web/src/worker.js`, handed its work by `shapes.js`):

1. `tile-shape.js` turns the map's numbers into triangles. It must not touch the page, the scene or other squares, and a building's plan may only depend on its entry, its place in the list and the tile (`ctx`): close to the rider it is made again, alone.
2. `tile-mesh.js` makes the meshes from that, and adds what belongs to the page: signs, sold homes, gates.

- **A new type of building** is a file with `plan()` and `draw()` in `buildings/` or `places/`, chosen in `plan` inside `plans()` in `tile-shape.js`. Nothing else has to know it.
- **A new fact about buildings** (such as `roofs`) goes in three places: where it is loaded in `files.js`, `ctx` in `tile-shape.js`, and `part()` in `shapes.js`, which is all the worker gets to see.
- **Things on the ground that are part of the square** (paths, planting, car parks) belong in `shape()`. Flat ones go through `strip()` or `road.v()`. Anything else returns a geometry, goes out with `pack()`, and `build()` in `tile-mesh.js` gives it a material with `add()`. Many copies of one thing go out as matrices, like `grow()` in `buildings/trees.js`.
- **Things that come from a file of their own** and only show near the rider are not part of a square: see `street-objects.js`.

## Adding a source

Add one line to `SOURCES` in `web/src/sources.js`. That gives it a switch, a place in "Only the bones" and "Everything", and a count of its bytes.

- It has a file of its own: give `file` (a county's) or `town`, and ask `on(id)` before fetching it, as the loaders in `files.js` do. If its address is new, add it to `KIND` so its bytes are counted under its name.
- It comes inside the squares: give `square:true` and `without`, which takes it out of a square's numbers. Nothing else is needed.
- It is made up here, such as plants: give `extra:true`, so P switches it too, and ask `on(id)` where it is drawn. Add `square:true` if it is drawn while a square is built.

Use `onSource(id, f)` to hear about a switch while riding. Switched off must mean no requests: `tests/smoke/sources.test.mjs` tries every source that has a file.
