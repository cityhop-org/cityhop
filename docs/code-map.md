# Code map

The map builder (`pipeline/`, Python) and the viewer (`web/`, TypeScript without a framework) share only the tile file format, described in [tile-format.md](tile-format.md). Keep it that way.

A plan for one description of the world behind those files, with the source of each value: [world.md](world.md).

A plan for how long it takes to get to work, school and groceries: [commute.md](commute.md).

    pipeline/towns/        one small config per town: name, origin, OpenStreetMap area
    pipeline/build.py      entry point, runs the steps in order
    pipeline/sources.py    downloads, kept in raw/
    pipeline/elevation.py  ground heights of the counties, from the 10 m model of USGS
    pipeline/geo.py        coordinates, cutting roads at tile borders, rectangles
    pipeline/terrain.py    finds ground heights that cannot be real, and fills them in from the ground around
    pipeline/buildings.py  decides house, townhouse row or commercial
    pipeline/places.py     finds petrol stations, churches, parking decks and other places with a known shape
    pipeline/world.py      the long record of a building, with the source of each value, and a check of it. Not used by the builder yet
    schemas/world/         what such a record may hold, as JSON Schema, with TypeScript types and examples
    tools/world.ts         reads and checks one in TypeScript, for tools and tests
    tools/schema-types.mjs makes those types: make schema
    pipeline/tiles.py      sorts the map into tiles and writes them
    web/src/town.ts        which town or county this is, and where its files are
    web/src/formats.ts     what is in the map files: square, building, road, sale, a check for each, and what is left out when a part is bad
    web/src/read.ts        the small checks those are made of
    web/src/types.ts       what every part shares, such as a loaded square. Nothing of it reaches the browser
    web/src/*.d.ts         types of the library and of what browsers can do beyond the official list
    web/src/net.ts         fetching and the byte counter
    web/src/files.ts       where each kind of file lives, and the loaders for whole files
    web/src/square.ts      one square: from packed bytes to numbers, with only the sources that are on
    web/src/sources.ts     every source in one list: what loads it, what switches it off
    web/src/sourcepanel.ts the switches for them, in "What covers this place"
    web/src/debug-panel.ts "Look inside", the button beside the menu: the X-ray switch and the speed. Loaded with the first click, does nothing while closed
    web/src/xray.ts        the X-ray view: colours everything by where it comes from, counts it, and answers a click
    web/src/origins-file.ts  what the builder wrote down about that, its check and its loader. Only X-ray asks for it
    web/src/xray-trees.ts  tells real trees from filled-in ones, one by one
    web/src/origins.ts     what the map files say about where each thing comes from: measured, map or photo, a guess, or unknown
    web/src/keys.ts        who gets a key while a panel is open: the ride, or the control in focus
    web/src/world.ts       which tiles are loaded, height and street lookups
    web/src/border-lines.ts  the lines where counties, cities and zip codes end, in the city. Each has a switch
    web/src/areas.ts       where those lines are, each once, and which area a spot is in
    web/src/home-facts.ts  what the tax office wrote down about a home: size, rooms, year built (pipeline/facts.py)
    web/src/districts.ts   school districts: the file of a county, and which serve a home
    web/src/border-looks.ts  solid, dashed or dotted, and the colours
    web/src/border-paint.ts  the same on the ground, and the curtain
    web/src/border-signs.ts  the names of both sides
    web/src/border-tap.ts  whether a click is on a line
    web/src/school-zones.ts  school zones: the file of a county, and which schools a home belongs to
    web/src/risk-part.ts   flood zone and wildfire of a home, as one line on its card, and what they mean
    web/src/risk-words.ts  the ways to say both in one line, from long to short
    web/src/risk-files.ts  their two files for a county, and what they say about a spot
    web/src/risk-kinds.ts  the words for each zone and class, and how each looks
    web/src/risk-layer.ts  both as layers on the ground and on the small map
    web/src/risk-paint.ts  draws their patterns and the legend
    web/src/school-part.ts  the two lines about schools on the home card, and what a click on them opens
    web/src/people.ts      who lives around a home, from the Census: the file of a county, and the numbers in words
    web/src/people-part.ts that as a part of the home card: one line, the table behind it, and the switch for race and ethnicity
    web/src/both-sides.ts  what is known about the two sides of a line: prices, homes sold, districts, schools
    web/src/sides-panel.ts the panel that shows it, fetched with the first click on a line or its sign
    web/src/border-map.ts  the same lines on the small map
    web/src/crossing.ts    "Now in DeKalb County", once
    web/src/county.ts      the county the rider is in, and who wants to know when that changes
    web/src/border.ts      watches how far the county line is, and fetches the next file when it is close
    web/src/beyond.ts      lines.ts and what it needs, as one file to fetch
    web/src/lines.ts       riding over it: which counties are here, and what the squares of this page are made of
    web/src/seam.ts        one square from the squares of several counties
    web/src/shift.ts       from one county's metres to another's
    web/src/horizon.ts     plain land or water where no square stands, or none yet, so that the ground never ends in the sky. rider.ts rides over it
    web/src/appear.ts      lets the houses and trees of a square that comes while you ride rise out of its ground
    web/src/tile-mesh.ts   tile data to meshes
    web/src/buildings/     houses, townhouses, offices, shops, signs, trees
    web/src/buildings/sheet.ts  the letters and icons of all shop signs, on one picture. signs.ts says which ones a sign has, mSign in materials.ts puts them together
    web/src/chip.ts        lets go of the numbers of a shape once the graphics chip has them
    web/src/device.ts      whether this device can do less, and then sees less far
    web/src/buildings/desert.ts   palms, walls around yards and lit hotels, loaded only for a desert or a casino city
    web/src/buildings/finish.ts   what a tall building is made of: the map's color and glass first, then a guess
    web/src/planting.ts    where hedges, trees, parked cars and other estimated things stand, by rules, in the worker
    web/src/garden.ts      draws the ones close by. P switches them off
    web/src/places/        those places, one file per family, and car parks (lots.ts)
    web/src/materials.ts   textures and shaders, all drawn in code
    web/src/rider.ts       every ride in one list (RIDES), most of their models, controls, camera
    web/src/rides/         models with a file of their own: falcon.ts
    web/src/listings.ts    pins for homes for rent and sale, from data/listings.json if there is one
    web/src/geo.ts         lat/lon and zip lookups
    web/src/about.ts       the "How it works" window
    web/src/system.ts      the live system diagram inside that window
    web/style.css          the interface look
    web/ui.json            default on-screen setup: edit this for your own copy
    web/src/config.ts      on-screen setup, with each person's own choices on top
    web/src/settings.ts    the "Customize" window, with its first click
    web/src/graphics.ts    the graphics setting: fetches High and Ultra when picked, and offers a step down when they are slow
    web/src/fine/          what those add: looks.ts has their numbers, index.ts draws each frame, light.ts and detail.ts change the materials,
                           shadows.ts, corners.ts, mirror.ts, heaven.ts and glow.ts make shadows, darker corners, reflections, the sky and the glow
    web/src/fine/extra/    what only Ultra needs: what is really there in glass, depth in walls, wind in the leaves
    web/src/more.ts        how much farther one sees on the higher settings
    web/src/wardrobe.ts    changes to a material's shader that come and go, for those and for the weather
    web/src/filter.ts      which records show, and the colour for how long ago a home sold
    web/src/filterpanel.ts the panel for what shows over homes, built from the lists in lenses.ts and filter.ts
    web/src/lenses.ts      what can show over homes, one at a time: names, steps and colors
    web/src/over-need.ts   which of them shows now, and whether the next three are needed. Everybody has this one
    web/src/over-homes.ts  keeps the squares colored by it, with the labels and the legend. Loaded with the first choice that needs it
    web/src/home-lens.ts   finds the value of each home for it, and what a place has no data for
    web/src/paint.ts       puts the colors on the meshes that stand, and takes them off again
    web/src/markers.ts     icons and names over places
    web/src/datatab.ts     the live Data tab: disk, network, graphics memory
    web/src/stack.ts       "Build a street": the sources piling up, one by one
    web/src/goal.ts        "What's next": a building that gets closer to the real one (docs/detail.md)
    web/src/frames.ts      frame times, pauses and what caused them
    web/src/framestrip.ts  the same as a rolling graph on screen, G shows it
    web/src/testride.ts    ?test in the address: flies by itself and counts late frames
    web/src/compass.ts     the direction strip under the search box
    web/src/street-objects.ts   street lights, poles, signals and signs near you, from pipeline/mapillary.py
    web/src/water.ts       sea, lakes, rivers and beaches on the ground
    web/src/level.ts       makes the ground level where the water is
    web/src/buildings/overlap.ts  buildings that stand in one another: which is not drawn, and which stands back
    web/src/addresses.ts   finds a house number: the exact one where a county publishes them, else from the Census ranges
    web/src/streets.ts     suggests addresses anywhere in the US, pipeline/streets.py makes its list
    pipeline/openaddresses.py  exact house numbers from counties that publish them, and which of those may be used
    pipeline/osm_points.py     the same from OpenStreetMap, for a county whose own list may not be used
    pipeline/whole_states.py   the same for every county of a state at once, from the descriptions in pipeline/points/
    pipeline/gdb.py            reads chosen columns of a zipped Esri geodatabase on a server, without saving it
    pipeline/lanes.py      adds named service roads to the search of counties that are already built
    web/src/names.ts       finds places, streets and states anywhere in the US, pipeline/names.py makes its list
    tools/find-check.mjs   checks that about 70 known places are found
    tools/live-addresses.mjs  asks for the real public addresses in tools/addresses.json: make live
    web/src/howaddress.ts  explains both in How it works
    web/src/buildings/region.ts   how homes usually look in each part of the US
    pipeline/laser.py      wall heights and roof shapes from USGS laser scans, for a test area
    pipeline/trees.py      single trees from the same scans, for a test area
    web/src/roof-trees.ts  takes trees off roofs that reach over from the next square
    web/src/parts-signs.ts takes away the names of towers that would hang in the air where their building is drawn in parts
    web/src/real-trees.ts  where their trunks stand, in the worker, in place of the estimated trees
    pipeline/origins.py    where each height, type and tree is from: the map, a city's list, a laser scan, or our rules
    pipeline/parts.py      buildings in parts: domes, towers, steps and spires, from OpenStreetMap
    web/src/parts.ts       puts them in place of the plain block, also for clicks and solid walls
    pipeline/decks.py      lifts the deck of a bridge where the map gives a piece of it a height, so far the Golden Gate Bridge
    web/src/deck.ts        what makes such a deck a street: its lines, its height for cars and people
    web/src/parts-file.ts  what is in their file, and the check of it
    web/src/buildings/part-shapes.ts  draws one part: its walls and its roof
    web/src/fountains.ts   jets of water where the map has a fountain
    web/src/landmark-list.ts  landmarks made by hand, a recipe of a few hundred bytes each, see docs/landmarks.md
    web/src/buildings/landmark-shapes.ts  draws one: a pyramid, a ball, a tower of iron, a mast with a pod, a wheel
    web/src/landmarks.ts   puts those near you in place of their block, and makes their lights move
    pipeline/gates.py      gates across streets and driveways, and bollards, from OpenStreetMap
    web/src/gates.ts       draws those near you and opens them for riders and cars
    pipeline/ways.py       streets and paths as a network, for how long a trip takes, in squares
    tools/ways-check.mjs   looks at those files as the game does, and tries two trips in each
    tools/roads-check.mjs  the same for the files of roads.py: drives three trips in each county, over them and over all streets
    tools/ways-read.mjs    reads a county's street files whole, for that check and the tests
    web/src/ways-file.ts   what is in those files, and the check for them
    web/src/walks.ts       real walks to what is nearby, and the guess where there are no streets to follow
    pipeline/roads.py      the main roads of each county in one small file, from the squares of ways.py
    pipeline/commute.py    where each county is and how much longer the rush hour makes a trip, from sources/rush.csv
    web/src/my-places.ts   one or two places that matter to someone, kept in their browser only
    web/src/my-places-panel.ts   where they enter them, and lookup.ts, which finds the spot of an address or a place
    web/src/own-trips.ts   their place on the home card. It loads the rest only for someone who has entered a place
    web/src/drive-part.ts  the trips by car on the card, and drive-words.ts, what is said about them
    web/src/trips.ts       works each trip out once, for the card and for the saved homes
    web/src/drive.ts       which files a trip needs, and how long it takes. commute-file.ts checks the one for the whole US
    web/src/route.ts       asks how long a trip takes: fetches the squares of streets around it and hands the question to the worker
    web/src/route-worker.ts  the worker, packed on its own, so that nobody downloads it before the first question
    web/src/route-graph.ts   joins squares, also of several counties, and finds the quickest way. The speeds are in here
    pipeline/water.py, addresses.py, photos.py   the extra parts of a county
    tools/golden.mjs       compares the look with the approved pictures in tests/golden/ (docs/golden.md)
    tools/graphics.mjs     pictures and cost of each graphics setting, or of one part of it, at the same spots
    tools/perf.mjs         fails when the game gets heavier than tools/perf-limits.json allows
    tools/places-check.mjs  opens some 220 places all over the US, those of tools/spots.json, and says where no first picture came
    tools/cut_places.py    cuts the pieces of counties that the tests use, from tools/places.json and tools/lines.json
    tools/three.mjs        makes our copy of three.js, with only the parts the code uses: make three
    tools/bundle.mjs       packs the code for the website: three files for the start, one for second.ts, and one for each part that comes on demand; pipeline/site.py runs it. tools/published.mjs serves the result to measure it
    tools/long-ride.mjs    rides away and back for minutes, fast, and says whether memory grows and how smooth it is: make long-ride, PHONE=1 as on a phone, with the limits in tools/phone-limits.json. tools/gpu-count.mjs counts what is on the graphics chip
    tools/bench.mjs        times opening a place and flying through it: make bench
    web/src/prices.ts      typical home values and rents by area
    web/src/searchbox.ts   the search box and its list (search.ts does the matching)
    web/src/links.ts       buttons to Zillow and Redfin for the zip you are in
    web/src/quality.ts     how good the data is at each spot, and the overlay for it
    web/src/coverage.ts    "What covers this place", from web/coverage.json.gz, made by pipeline/coverage.py
    web/src/hover.ts       the light outline around the home under the mouse
    web/src/numbers.ts     "Live numbers": people, requests, jobs, storage, counties and version. See docs/live-numbers.md
    web/src/graphs.ts      its graphs: columns, a line over time, runs of jobs, and the number under the finger
    web/src/graph-words.ts what they show: days and hours with their names, and the sentence over each
    web/src/here.ts        says "still here" about once a minute, so that people can be counted without knowing who
    web/src/states.ts      the names of the states by their Census code
    worker/people.ts       adds up who is here, and asks Cloudflare how much we use
    web/src/tile-shape.ts  from a square's numbers to its triangles. Runs in worker.ts, which shapes.ts hands the work
    web/src/walls.ts       solid buildings: what stops a rider, and roofs to land on
    web/src/physics.ts     gravity, jumps, thrust, hills
    web/src/flight.ts      quick rocket settings in the panel
    web/src/switches.ts    gravity and walls: two buttons, F and R, and what they say
    web/src/sound-switch.ts  sound on or off: the button and the key V. Waits for the first click, and loads nothing before
    web/src/sound/         every sound, made by the browser itself: live.ts (volume, background, clicks), sound.ts (all together),
                           riding.ts (wind, steps, engines), places.ts (cars, birds, water, people, rain), around.ts (what is near),
                           ears.ts (distance and side), desk.ts (the parts of Web Audio), noise.ts
    web/src/tips.ts        the tooltip of every button that has a title
    web/src/way-out.ts     puts someone who is inside a building on the street beside it
    web/src/map-labels.ts  prices and names on the small map
    web/src/minimap.ts     the small map: near, city, county
    web/src/sky.ts         time of day and weather: sun, light, haze and the colour of the sky
    web/src/skybutton.ts   the button for both: a sign for what is on, and the time
    web/src/weatherpanel.ts  its panel, with the slider and the kinds of weather
    web/src/weather.ts     clouds, wet streets, snow, drops and flakes. Comes when someone picks a weather
    web/src/zones.ts       what time it is in a county
    web/src/there.ts       the real time and weather at the place, until someone picks their own. Tests add ?real for it
    worker/weather.ts      what the weather is there, from the National Weather Service, for everyone within a few miles at once
    web/src/traffic.ts     simulated cars; the driving rules are in traffic-model.ts
    web/src/cars.ts        the shapes of cars, and your own
    web/src/main.ts        the start: wires together what the first picture needs, and runs the frames
    web/src/second.ts      what comes right after it, as one file: traffic, names and prices over places, search, the small map
    web/src/page.ts        finds a part of the page
    web/src/element.ts     el(), the one way to make a piece of the page
    web/src/panel.ts       what every panel and large window shares: title, X, Escape, focus, one open at a time
    tests/                 python/, js/ and smoke/ (browser)
    web/src/full-address.ts  whether what is typed is a full US address, and where to look for it
    web/src/anywhere.ts    a full US address, looked up in whichever county it is in
    web/src/target.ts      the glow and pin on the house someone looked up, and the spot on the street in front of it
    web/src/sold.ts        New York flats sold in the last year: whose they are and their colours, and the pins to show of all homes sold
    web/src/flat-mesh.ts   lights those flats up and makes their pins. It comes right after the first picture, with second.ts
    web/src/flat-rules.ts  what the name of a flat says: 12C is line C on floor 12
    web/src/flat-walls.ts  which windows of a building belong to a line
    web/src/lit-flats.ts   the pieces of wall to light, one for each flat, or a line around the floor
    web/src/flat-card.ts   which lit flat was clicked, and what the card says about its place
    web/src/buildings/bays.ts   how many windows a wall has, for the walls and for the flats
    web/src/sold-homes.ts  homes sold elsewhere: finds the house, its glow and its pin
    web/src/homes.ts       which building was clicked, and what we know about it
    web/src/home-card.ts   the card about a home; openAt(x, y) opens it from anywhere
    pipeline/sidewalks.py  which streets have a sidewalk, from OpenStreetMap, and how many streets nobody has said that of: make sidewalks
    web/src/sidewalks.ts   what the letters for that mean, and where to draw one
    web/src/home-sidewalk.ts  the sidewalk of the street a home stands on, for the card
    web/src/home-place.ts  the town, state and zip code a home stands in
    web/src/home-look.ts   how the card looks, loaded with it
    web/src/home-icons.ts  the small grey pictures in the card
    web/src/home-words.ts  what the card and the label say, short enough to read at a glance
    web/src/home-far.ts    the card of a home far away as one line, with the way back
    web/src/home-label.ts  the label over the roof of that home
    web/src/home-outline.ts  the thin line around it
    web/src/saved.ts       homes someone saved, in their browser only: what is kept, how it is checked, and how many
    web/src/saved-words.ts the rows that compare them, and the list as plain text
    web/src/saved-home.ts  the button on the card, the count in the top bar, and going back to a saved home
    web/src/saved-panel.ts the panel: the list, and two to four side by side
    web/src/saved-look.ts  its styles, which come with the first use
    web/src/home-parts.ts  small pieces of the card, such as the ~ that marks an estimate
    web/src/tap.ts         tells a tap from a drag
    web/src/project.ts     links to the code and to donate
    pipeline/towers.py     New York's measured heights, building years and stepped towers
    pipeline/relations.py  buildings with courtyards or several parts, which the county files leave out
    pipeline/sold.py       homes sold in other places, one file per county
    pipeline/deals.py      finds one price that was paid for many homes, and prices far from all others
    pipeline/tables.py     reads public tables from Socrata, ArcGIS and CKAN, and checks their licence
    pipeline/facts.py      size, rooms, year built and walls of homes from tax records, one file per county (docs/home-facts.md)
    pipeline/sales.py      matches New York sales to buildings and floors
    pipeline/publish.py    copies the map files anyone may see into public-data/
    pipeline/site.py       assembles the public website
    pipeline/keep.py       adds the code of earlier versions to a release, for pages that are still open. GitHub runs it before publishing
    pipeline/layers.py     checks and packs layers/<town>/*.json
    pipeline/schools.py    New York school results, as a layer
    web/src/layers.ts      draws layers and their switches
    web/src/howdata.ts     the Cloudflare and Data tabs of "How it works"
    web/src/cities.ts      search across cities, and links that land at a spot in another one
    web/src/share.ts       a link to exactly where you are, and landing on one
    web/src/hop.ts         melts one city into the next while it loads
    pipeline/around.py     zip borders, prices and small maps for every county
    pipeline/beside.py     which counties lie around each, for riding on into the next one: web/beside.json.gz
    pipeline/gazetteer.py  every US town and zip code, for the search box
    pipeline/sync.py       uploads finished counties to R2, goes back to earlier versions, and finds files nobody needs
    pipeline/live.py       are the new files of an upload good? Asks the game's checks before and the live site after
    tools/opens.mjs        can the game open these map files? For pipeline/live.py
    pipeline/records.py    what each job did, for anyone to read, and the issue when one fails or its data gets old
    pipeline/match.py      whether heights and roof colours belong to this version of a square
    worker/index.ts        answers for county files, from R2
    pipeline/nearby.py     grocery stores, parks, schools and more for "What's nearby", one file per county
    pipeline/us_schools.py public and private schools of every county, one file each
    web/src/schools.ts     the closest elementary, middle and high school in the home card. Loaded with the card
    web/src/map-schools.ts the same schools as dots on the small map, instead of those of OpenStreetMap
    pipeline/us_districts.py  borders of school districts, one file per county
    pipeline/us_zones.py   school zones, where a publisher lets anyone reuse them, one file per county
    pipeline/us_people.py  who lives around a home, by census tract: two small files per county, see around-here.md
    sources/zones/         one settings file per publisher of school zones, see school-zones.md
    pipeline/us_flood.py   flood zones of FEMA, one file per county, see flood-and-fire.md
    sources/flood/         one settings file per server that hands out FEMA's flood zones
    pipeline/us_fire.py    wildfire risk from the US Forest Service, one file per county
    web/src/nearby.ts      the closest of each, in the home card or for the spot you are at (B)
    tools/needs-mac.mjs    which checks on a Mac a pull request needs, by the files it changes
    tools/pr-issue.mjs     asks every pull request for its issue and a proper branch name, on GitHub
    tools/chrome.mjs       which browser the tests start, so they leave your own Chrome alone
    tools/serve.mjs        the game on your computer: make serve, or as it runs online
    tools/ts.mjs           takes the types out of a file, for browsers. Node does that by itself
    tools/need-node.mjs    says so when Node is too old
    tools/video.mjs        the README's video and pictures, from the real game with made-up homes: make video, make pictures
    tools/share.mjs        the packed game in a folder, for make share

## TypeScript

Browsers cannot run TypeScript, so the types are taken out on the way: by `tools/serve.mjs` for each file it sends, by `tools/bundle.mjs` for the website. Taking out is all they do. Only `make lint` checks.

- Import with the real name, `./net.ts`, and types with `import type`.
- Nothing that becomes code: no `enum`, no `namespace`. `tsc` refuses them.
- In a class write `declare n: number;`. Without `declare` the field is made again, empty, and the code behaves differently.
- No casts: no `as` but `as const`, no `any`, no `!`. Give the thing its real type, or check it. `make lint` refuses them.
- What comes from outside (map files, the address bar, saved settings) is `unknown` until a check in `web/src/formats.ts` has looked at it. `web/src/read.ts` has the small checks to build one from.
- A function too long or nested too deep? Cut it into small ones with names, as the rest is. There is no list of exceptions: code that breaks a rule is fixed, and the rule stays.

## Over a county line

Every county is a map of its own, with its own middle and its own grid of squares, and its file holds all that touches the county. The page counts its metres from the county it was opened with, and goes on doing so. When another county is close, `lines.ts` fetches its lists, and a square of this page that it reaches into is made from both: `seam.ts` puts the other county's buildings, streets, trees, water and heights into it, and leaves out what came twice. The rest of the code sees ordinary squares.

How high the ground is at a spot goes by the spot alone, never by the square that asks: the spot's own county says it, else the first county with a square there, else the closest square of any. So two squares side by side are equally high along their edge. `planOf()` in `lines.ts` works out from the lists alone which squares that takes, and a square is made again when a county that comes or goes changes its plan.

- **A loader in `files.ts`** takes a county's code, and without one means the county the rider is in. What it gives is in the metres of this page. Only what becomes a link stays in the county's own metres: `numbersOf()`.
- **Something that is about the place the rider is in** asks `now.county` or `placeNow()` from `county.ts` each time it needs it, and uses `onEnter()` to hear about a new one. `county` in `town.ts` is only where the page was opened.
- **A new fact in a square** also needs a line in `seam.ts`, or it stops at the line.
- New York's own map takes part in the same way. Its code is `''`.

## Where new things go in a square

A square is built in two steps, so that most of the work runs in a worker (`web/src/worker.ts`, handed its work by `shapes.ts`):

1. `tile-shape.ts` turns the map's numbers into triangles. It must not touch the page, the scene or other squares, and a building's plan may only depend on its entry, its place in the list and the tile (`ctx`): close to the rider it is made again, alone.
2. `tile-mesh.ts` makes the meshes from that, and adds what belongs to the page: signs, sold homes, gates.

- **A new type of building** is a file with `plan()` and `draw()` in `buildings/` or `places/`, chosen in `plan` inside `plans()` in `tile-shape.ts`. Nothing else has to know it.
- **A new fact about buildings** (such as `roofs`) goes in three places: where it is loaded in `files.ts`, `ctx` in `tile-shape.ts`, and `part()` in `shapes.ts`, which is all the worker gets to see.
- **Things on the ground that are part of the square** (paths, planting, car parks) belong in `shape()`. Flat ones go through `strip()` or `road.v()`. Anything else returns a geometry, goes out with `pack()`, and `build()` in `tile-mesh.ts` gives it a material with `add()`. Many copies of one thing go out as matrices, like `grow()` in `buildings/trees.ts`.
- **Anything drawn outside the squares** gets a `name` such as `estimated hedge` or `seen light`, so that the X-ray view knows what it is: see `named()` in `origins.ts`.
- **Things that come from a file of their own** and only show near the rider are not part of a square: see `street-objects.ts` and `gates.ts`.

## Adding a source

Add one line to `SOURCES` in `web/src/sources.ts`. That gives it a switch, a place in "Only the bones" and "Everything", and a count of its bytes.

- It has a file of its own: give `file` (a county's) or `town`, and ask `on(id)` before fetching it, as the loaders in `files.ts` do. If its address is new, add it to `KIND` so its bytes are counted under its name.
- It comes inside the squares: give `square:true` and `without`, which takes it out of a square's numbers. Nothing else is needed.
- It is made up here, such as plants: give `extra:true`, so P switches it too, and ask `on(id)` where it is drawn. Add `square:true` if it is drawn while a square is built.

Use `onSource(id, f)` to hear about a switch while riding. Switched off must mean no requests: `tests/smoke/sources.test.mjs` tries every source that has a file.
