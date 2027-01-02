# Tile format

The contract between `pipeline/` (writes) and `web/` (reads). Change both sides and this page together.

## Ground rules

- Local coordinates: metres from the town origin, x east, y north, in web mercator scaled by `cos(origin latitude)`.
- Tiles are 512 m squares. Tile `i_j` covers x from `i*512` to `(i+1)*512` and y from `j*512` to `(j+1)*512`. Both can be negative.
- Positions inside a tile are measured from its south-west corner. Shapes may stick out over the edge: a building belongs to the tile holding its centre.
- **dm** below means whole decimetres (10 cm). Divide by 10 for metres.
- **Line** means `[x, y, dx, dy, dx, dy, ...]` in dm: the first point, then the step to each next point.
- Headings (`a` in streets and props) are radians clockwise from north.
- JSON files are gzipped, and the viewer unpacks them itself. Serve them as plain files, without a `Content-Encoding` header.

## `index.json.gz`, one per town

| Key | Value |
|---|---|
| `tiles` | `["i_j", ...]`, every tile that exists |
| `sharp` | `["i_j", ...]`, tiles that also have a sharp aerial |
| `streets` | `{name: [x, y, heading]}`, a start point on each named street, whole metres from the origin |
| `origin` | `[lat, lon]` |
| `zips` | `{code: [ring, ...]}`, each ring `[x, y, x, y, ...]` in whole metres, not steps. A point is inside when it is inside an odd number of rings, so holes work |

## `i_j.json.gz`, shapes

| Key | Value |
|---|---|
| `base` | lowest ground height in the tile, dm above sea level |
| `h` | 1089 ground heights, dm: 33 x 33 points 16 m apart, from the south-west corner, west to east, then north. The first is measured from `base`, each other one from the point before it. Counties have them from the 10 m model of USGS (`pipeline/elevation.py`), the towns from AWS Terrain Tiles |
| `b` | buildings, `[height, kind, colour, shape]`, plus `signs` for shops and more for places, below |
| `r` | roads, `[width, name, path, line]`: width in dm, `name` is a position in `names`, `path` is 1 for footways, cycleways and paths, 2 for a parking aisle (the lane between two rows of parked cars; the viewer paves about 17 m along it), else 0. Roads are cut at tile borders |
| `sw` | sidewalks, one character for each road in `r`, see below. Left out of files from before January 2027 |
| `a` | streets for feet with a roof over them, such as Fremont Street in Las Vegas: a line each, like those in `r`, which has them too. Left out when there is none |
| `c` | what the map says about the looks of some buildings, `[[building, colour, glass, hotel], ...]`: its place in `b`, the walls as `0xRRGGBB` or -1, 1 for walls of glass or mirrors, 1 for a hotel or casino. Left out when nothing is known |
| `w` | outside wall of each building in `b`, one digit each, from tax records: 0 unknown, 1 siding, 2 brick, 3 brick and siding, 4 block, 5 stucco, 6 vinyl, 7 stone |
| `y` | New York only, the year each building in `b` was built, 0 when not known |
| `s` | New York only, flats sold in the last year: `[building number, floors, [[unit, floor or 0, price in $1000, "2026-07"], ...]]`, newest first |
| `v` | homes with a tax record: `[x, y, value in $1000, year built, bedrooms, units, street address]`, whole metres in the tile. More than one unit means a condo building and its middle value. In the public files year and bedrooms are 0, meaning not included |
| `vp` | never published: the same list from the licensed table only, which becomes `v` in the public files |
| `names` | road names used in this tile, `""` for unnamed |
| `p` | places, `[x, y, name, category]` in whole metres |
| `t` | trees, `[x, y, x, y, ...]` in 2 m steps, not steps from the last tree. The tree stands at `x*2+1, y*2+1` metres |
| `g` | props from `overrides.json`, `[type, x, y, heading, width]` in metres. The only type so far is `gate` |

`sw` is what OpenStreetMap says about the sidewalks of each road, in the order of `r`. Each side is 0 not known, 1 none, 2 there is one, 3 there is one and it is in `r` as a path of its own. Left is as the line runs, and the character is left + 4 * right as a hexadecimal digit. `g` means there is one, but not on which side. A reader takes any other character as not known. Zeros at the end are left out, so a square where nothing is known has `""`. Without `sw` nobody asked, and the home card says nothing.

- It comes from the tags of the street (`sidewalk`, `sidewalk:left` and so on). Where they say nothing, a path that the map calls a sidewalk, within 7 m of the edge of the street and along at least 80% of the piece, counts as the sidewalk of that side. What a tag says wins: `pipeline/sidewalks.py`.
- The game draws a 2 along the street. How wide it is and how far from the street are ours. A 3 is drawn already, as a path. For anything else nothing is drawn.
- **Most streets are not known**, and that is not "none". Measured on the files of December 2026 with `make sidewalks COUNTY="06075 13089"`, by length, without driveways and motorways:

| County | Tags say nothing | Not known, with the paths beside streets | Yes | No |
|---|---|---|---|---|
| San Francisco, CA | 34% | 19% | 79% | 2% |
| King (Seattle), WA | 72% | 64% | 31% | 6% |
| Clark (Las Vegas), NV | 90% | 77% | 22% | 1% |
| Polk (Des Moines), IA | 92% | 77% | 23% | 1% |
| DeKalb (Atlanta), GA | 94% | 85% | 13% | 2% |
| Autauga, AL | 99.8% | 99.8% | 0% | 0.2% |

Buildings: height in dm, colour is the roof as one number (`0xRRGGBB`), and `kind` decides the shape:

| `kind` | Meaning | `shape` |
|---|---|---|
| 0 | office, apartments, school, other commercial | line around the footprint, counter-clockwise, first point not repeated |
| 1 | house | same |
| 2 | row of townhouses | `[x, y, length, depth, angle, side]`, or with a seventh number, `homes`: centre and size in dm, `angle` of the long side in radians counter-clockwise from east, `side` 1 if the garages are to the left when looking along `angle`, -1 if to the right. `homes` is how many there are, only when `overrides.json` says so; otherwise the viewer works it out from the length |
| 3 | shop: anything with a storefront, such as a store, restaurant or bank, that is not one of the places below | same as 0 |
| 4 | place: a type people recognise by its shape | same as 0 |

`signs` is `[[x, y, name, category], ...]`: position in whole metres from the tile corner, name from OpenStreetMap, and category `shop`, `office` or the amenity, such as `cafe`. The position is where the map puts the business, usually inside the building, not on its wall. Kind 3 always has `signs`, but the list is empty when no name is known. Kind 0 has it only for tall or apartment buildings with shops in them. The same places also stay in `p`.

A place is `[height, 4, colour, shape, type, name, signs]`, with a last `1` when it has a drive-through. `name` may be `""`, and `signs` may be empty. A viewer that does not know a `type` should draw it as kind 0. The types, set in `pipeline/places.py`:

| `type` | From these tags |
|---|---|
| `canopy` | pump roof of a petrol station: `amenity=fuel` with `building=roof`, or crossed by a service road, or the roof next to a fuel point. Where no roof is mapped: over `covered=yes` pump lanes, else 18 x 9 m on the nearest open ground, which is a guess. Always 5 m high |
| `store` | the station's shop: a `shop=convenience`, else the nearest small untagged building within 40 m |
| `roof` | any other `building=roof`. Always 4 m high |
| `brick_office` | Small brick offices in a row, found by size, neighbours and businesses close by, or by a measured height. See pipeline/kinds.py |
| `church`, `worship` | `church` when the tags say Christian or `building=church`, otherwise `worship`, drawn without steeple or cross |
| `parking` | `building=parking`, or `amenity=parking` on a building |
| `fast_food`, `bank` | that amenity, as the building's own tag or its only business, up to 1000 and 1200 m2 |
| `market` | holds a `supermarket` or `department_store`, over 1200 m2, not a mall. Other shops in it are in `signs`. One over 15 m high is drawn as kind 0 with its name as a sign: people live or work above the store |
| `school`, `fire_station`, `hotel` | those tags |
| `tower` | `building=office` or `commercial`, at least 20 m high |
| `flats` | `building=apartments`; or a plain untagged or residential rectangle of 380 to 2500 m2, not on commercial land, that has a twin within 200 m or is a house-like building with walls over 8.5 m |

## `i_j.webp`, aerial photo

The same square, north up. 256 x 256 pixels (2 m each). Tiles listed under `sharp` in the index also have `i_j_s.webp`, 1024 x 1024 (0.5 m), which the viewer loads near the rider.

## `origins.json.gz`, where heights, types and trees are from

One per county (`us/<code>.origins.json.gz`) and one for New York, made by `pipeline/origins.py`. A square has one number for a height, whoever said it. This file says who. Only the X-ray view fetches it, when it is switched on. A page that does not know it, or a county without it, loses nothing: then it is unknown.

| Key | Value |
|---|---|
| `source`, `url`, `licence`, `updated` | as for gates |
| `trees` | `[the first, the rest]`: what the trees at the start of a square's list are from, and those after them. `["map", "rule"]` in a county, `["city", "photo"]` in New York |
| `squares` | `{"i_j": [letters, trees, fingerprint]}` |

`letters` has one letter for each building, in the order of the square: `A` plus four times where its height is from, plus where its type is from. `trees` is how many trees at the start of `t` are the first kind. The fingerprint is as in the roofs file (`pipeline/match.py`): a square that was built again since does not fit, and counts as unknown.

| Height | Where it is from |
|---|---|
| 0 | unknown: the building is not in the map file it was built from |
| 1 | a height on OpenStreetMap |
| 2 | the city's own list, measured from the air (New York) |
| 3 | a laser scan, when it also decided what the building is |
| 4 | the number of floors on the map, times what is usual for one |
| 5 | our rules, from its size and type |

| Type | |
|---|---|
| 0 | unknown, such as a part of a tower |
| 1 | its tags on the map, or those of the business in it, say so |
| 2 | worked out from its size and what stands around it |
| 3 | the whole building is ours: the roof over the pumps of a petrol station that the map does not have |

**It claims only what the square shows.** The height in the square is compared with what the map and the city say. Is it the same number? Then it is from there. Does the map say another one, because a rule of ours had the last word? Then it is ours. The heights of `roofs.json.gz` come on top: where that file has one, it is from the scan.

## `gates.json.gz`, gates and bollards across streets, driveways and paths

One per county (`us/<code>.gates.json.gz`), made by `pipeline/gates.py` from OpenStreetMap.

| Key | Value |
|---|---|
| `source`, `url`, `licence` | whom to credit |
| `updated` | date of the OpenStreetMap file |
| `types` | `["gate", "swing", "sliding", "lift", "foot", "bollard"]`. `gate` when the map does not say which kind, which is nearly always. `foot` is a gate on a path. `bollard` is one or a row of them across a way, only where it is a point of the way itself |
| `squares` | `{"i_j": [[type, x, y, heading, width], ...]}`: position in `types`, x and y in dm from the corner of the square, the direction of the way through the gate in whole degrees clockwise from north, and the opening in dm |

A gate has no front, so the heading is 0 to 179. The gate itself stands across it. The width is the one on the map, else that of the street as the squares have it. Only gates on ways that are in the squares are in the file, or within 5 m of one.

## `parts.json.gz`, buildings in parts

One per county with such buildings (`us/<code>.parts.json.gz`), and one for New York, made by `pipeline/parts.py` from the outlines that OpenStreetMap calls `building:part`. The game fetches it after the first picture and draws these buildings in place of their block. A page that does not know it loses nothing.

| Key | Value |
|---|---|
| `source`, `url`, `licence`, `updated` | as for gates |
| `shapes` | the names of the roof shapes, by their number |
| `squares` | `{"i_j": [[x, y, corners, also, parts], ...]}` |

A building is named by what the square itself says of it: `x` and `y` are the first two numbers of its line, `corners` is how many points that line has. So nothing here depends on the order of the list, and a building that changed on the map keeps its block. `also` lists other buildings of the square, in the same way, that are in this one and are not drawn either. `[0, 0, 0, [], parts]` is no building, such as the tower of a bridge. `[0, 0, 0, [[z]], parts]` is the deck of a bridge (`pipeline/decks.py`): its heights count from `z` dm above the sea and not from the land below, each part is one piece of street with its right side first, and the page draws lines on it and takes the street below away.

Each of the `parts` is `[low, high, top, shape, turn, wall, roof, look, line]`:

- `low`, `high` and `top` in dm above the middle of the slope the building stands on: where its walls begin and end, and the top of its roof. A roof that is flat has `top` the same as `high`.
- `shape`: 0 flat, 1 pyramid or cone, 2 dome, 3 onion, 4 gabled, 5 hipped, 6 skillion, 7 round, 8 mansard. New ones go at the end, and a page draws one it does not know as gabled.
- `turn` in degrees: for a skillion the way it runs down, clockwise from north, else the ridge, counterclockwise from east.
- `wall` and `roof`: colours as numbers, from the colour or the material on the map. -1 when it has neither.
- `look`: 0 plain, 1 with windows, 2 glass. Monuments, churches, towers, tanks and what carries a dome are plain. 4 more when the roof is a rule of ours: the point of an obelisk is a tenth of its height.
- `line` in dm from the corner of the square, counterclockwise, as for buildings.

What stands inside another part begins at the roof of that one, and no two walls lie in one plane. Houses are left out, and so is a building whose parts would look like the block we draw. A county's file is at most 250 KB: where people have drawn thousands of small buildings in parts, the tiny pieces go first, and then the lowest buildings stay blocks.

## `trees.pack` and `trees.json.gz`, trees from laser scans

Two per county (`us/<code>.trees.pack`), for test areas, made by `pipeline/trees.py`. The pack is every square's trees glued together, each gzipped on its own, so a browser asks for the squares near the rider only.

| Key in `trees.json.gz` | Value |
|---|---|
| `source`, `scan` | `USGS 3DEP` and the name of the scan |
| `flown` | the year the plane flew. Trees planted or cut since are wrong |
| `updated` | the day the file was made |
| `squares` | `{"i_j": [first byte, bytes, trees]}` in the pack |

A square in the pack is four lists of whole metres, `[[x, ...], [y, ...], [height, ...], [width, ...]]`: where the middle of the crown is, the top above the ground, and how wide the crown is. Trees are in the order of x. The first x is measured from the west side, each other one from the tree before it.

- A square with 0 trees was scanned and has none. A square that is not listed was not scanned: keep the estimate there.
- Trees are at least 4 m high and 2.6 m wide. In a wood these are the tops seen from above, not every trunk.
- About 1 in 30 has the middle of its crown over a roadway. Its trunk stands beside it.
- The trees do not depend on the order of the buildings, so there is no fingerprint (`pipeline/match.py`).

## `ways.pack` and `ways.json.gz`, streets as a network

Two per county (`us/<code>.ways.pack`), made by `pipeline/ways.py` from OpenStreetMap, to work out how long a trip takes. The home card uses them for walks, and only once it is open. The squares for drawing cannot do this: they do not say which streets are one-way, how fast they are or where a tunnel goes.

The pack is the streets in squares of 1024 m glued together, each gzipped on its own. A browser asks for those around a home only: at most about 300 KB with the index, in Los Angeles too. New York uses the files of its county, 36061.

| Key in `ways.json.gz` | Value |
|---|---|
| `source`, `url`, `licence`, `updated` | whom to credit, and the date of the OpenStreetMap file |
| `origin` | `[lat, lon]`, the same as in the county's index |
| `roads` | `[kind, limit]`: a position in `kinds` and the speed limit in km/h, 0 when the map does not say |
| `kinds` | the kinds of way as OpenStreetMap names them, such as `residential`. New ones go at the end |
| `size` | the side of a square in metres |
| `i`, `j`, `bytes` | the squares in the order of the pack: column and row, each measured from the square before, and how many bytes. They come in blocks, so that neighbours lie close together and need few requests |

| Key in a square | Value |
|---|---|
| `x`, `y` | crossings and bends in whole metres from the south-west corner, each measured from the one before |
| `from`, `to` | the two ends of each piece of street, as positions in `x` and `y`. `from` is measured from the piece before, `to` from `from` |
| `more` | how many metres a piece is longer than the straight line between its ends |
| `road` | for each piece a position in `roads` |
| `use` | who may use a piece, added up: 1 cars from the first end to the second, 2 cars back, 4 and 8 the same for bicycles, 16 feet, 32 cars only to get there and not to drive through, 64 the same for feet and bicycles |
| `seam` | `[positions, numbers]` of crossings that are in another square of the county too. Both are measured from the one before. A crossing has the same number in all of them |
| `edge` | `[position, lat, lon]` of places where the next county goes on, in degrees times ten million |

- **Joining squares.** A piece of street is in the square of its first end, and brings its other end along when that lies in the next one. Equal numbers in `seam` are one crossing.
- **Joining two counties.** A street that crosses the county line is whole in both. Its two ends are in the `edge` of both, with exactly the same numbers. So find equal pairs and treat them as one crossing. The street is then there twice, which does no harm.
- A piece ends at each crossing, and where a street bends more than 15 m off the straight line.
- **Left out:** driveways shorter than 60 m that lead to one house, pieces that hang together with nothing, turns that are not allowed, and ferries.
- **Bridges over water.** Counties end at the shore, so a bridge, causeway or tunnel with no point on land is in no county's map file: the Seven Mile Bridge, for one. `pipeline/ways.py water` finds those in the map of the whole US, and each county that one of them starts from gets it.
- A footway has the bits for bicycles unless they are forbidden: there one is pushed. Where a sign welcomes them it counts as `path`.
- `limit` leaves out what cannot be. Somebody typed 302 mph.


## `roads.json.gz`, the main roads of a county

One per county (`us/<code>.roads.json.gz`), made by `pipeline/roads.py` from `ways.pack` and read together with it. A trip by car begins and ends in the squares around its two ends, and the way between is in here: motorway to tertiary, with their ramps. That of Los Angeles County is about 260 KB. Fetched only for someone who entered a place of their own.

It has `source`, `url`, `licence`, `updated`, `origin`, `kinds`, `roads`, `x`, `y`, `from`, `to`, `more`, `road`, `use` and `edge` as above, but for the whole county and counted from its origin. Besides that:

| Key | Value |
|---|---|
| `past` | for each piece, how many crossings with small streets it passes. Those are not in this file, and each costs a moment |
| `apart` | positions of crossings at the same metre as another one that they have nothing to do with, such as a bend in a bridge over a street. Each is measured from the one before |

- **Joining it with the squares.** Both count in whole metres from the same origin. So a crossing in here is the one in a square at the very same metre, unless it is in `apart`.
- A piece is at most about 1 km long where nothing else ends it, so the squares around a home always hold some of its crossings.
- A bend has no point of its own, so these pieces are no line to draw.

## `commute.json.gz`, for trips by car in the whole US

One for the whole site, in `web/`, made by `pipeline/commute.py`.

| Key | Value |
|---|---|
| `boxes` | `{code: [west, south, east, north]}` of every county in hundredths of a degree, to know which ones a trip may lead through. Without Aleutians West, which crosses the 180 degree line |
| `rush.areas` | `[name, usual, bad]`: how many times longer a trip takes in the rush hour, weekdays 6 to 9 and 4 to 7, on a usual day and on one worse than 19 of 20 |
| `rush.counties` | `{code: position in areas}` for the counties of those metro areas |
| `rush.when`, `rush.url` | the three months it is from, and the report: Urban Congestion Report, Federal Highway Administration |

## Optional files, never in git

- `spawn.json`: private start point, `{"x": 0, "y": 0, "a": 0}` in metres and radians.
- `listings.json`: homes to highlight, format in `web/src/listings.ts`.

The viewer works without either.

## `near.json.gz`, everyday places

One per county (`us/<code>.near.json.gz`) and one for New York, fetched when someone opens "What's nearby". Made by `pipeline/nearby.py`.

| Key | Value |
|---|---|
| `updated` | date of the OpenStreetMap file |
| `kinds` | `{kind: [[x, y, name], ...]}`, whole metres from the origin. The kinds are `grocery`, `pharmacy`, `cafe`, `restaurant`, `gym`, `park`, `playground`, `school`, `daycare`, `doctor`, `hospital`, `train`, `bus` |

A fourth value is the code of the county the place is in, when that is another one. A park has it always, 0 for this county, and then its outline: a first point and steps, at most 24 points. The squares still keep their own rough list `p`, which the labels and the small map use.

## `schools.json.gz`, public and private schools

One per county (`us/<code>.schools.json.gz`), made by `pipeline/us_schools.py`. Fetch it only when someone opens a card with schools or asks for them. Half of the counties are under 3 KB, Los Angeles is the largest with 80 KB. It is a file of its own, apart from `near.json.gz`, because it comes from another source, changes once a year, and would otherwise be sent to everyone who opens "What's nearby".

| Key | Value |
|---|---|
| `source`, `url`, `licence` | whom to credit |
| `years` | `{"public": "2025-26", "private": "2023-24"}`, the school year of every number. Show it beside the numbers |
| `levels` | the names that the fourth value of a school points to. The first is `""`, not known |
| `districts` | `[[code, name], ...]`, seven-digit NCES codes |
| `schools` | `[[x, y, name, level, grades, pupils, ratio, marks, district, id], ...]`, whole metres from the origin |

| Value of a school | Meaning |
|---|---|
| `level` | position in `levels` |
| `grades` | `"PK-5"`, `"9-12"`, one grade such as `"PK"`, or `""`. PK is before kindergarten, K is kindergarten |
| `pupils` | `null` when not known. Also when the school reported none: shared career centres are open, but their pupils are counted at the school they come from |
| `ratio` | pupils for each full-time teacher, `null` when not known. That is not the size of a class. Below 1 and above 60 it is left out, because then the teachers are counted elsewhere. New Mexico and Tennessee have none for 2025-26: the source withheld them |
| `marks` | letters, often none: `p` private, `c` charter, `v` all or mostly online, `s` special education, `t` career and technical, `a` alternative |
| `district` | position in `districts`, `null` for a private school. A charter school is often a district of its own |
| `id` | the last five digits of the NCES number of a public school, after the code of its district. For a private school the whole number |

An eleventh value is the code of the county the school is in, when that is another one. Of those only the nearest few elementary, middle, high and private schools to some spot in this county are there, so never count them as schools of this county.

- **The nearest school is not the assigned one.** Nothing here says which school serves an address. `district` is the district that runs the school, not the one that a home next to it is in.
- The position of an online school (`v`) is an office. Do not offer it as a school nearby.
- Private schools are those that answered a survey, about three in four, so the list has gaps. The small map shows this list in place of the schools of OpenStreetMap, so a private school that did not answer is not on it. Left out: schools in somebody's home, and day care that ends at kindergarten.
- Names written all in capitals are put in normal writing, which can go wrong for an abbreviation.
- **No results, and no score.** Every state has its own test and its own pass mark, so the share of pupils who pass says nothing across a state line. Within one state it follows family income closely: it tells who goes to a school more than how well it teaches. The share who finish high school in four years has one definition for all states, but the newest copy of it per school that we found open to programs is of 2019-20.

## `districts.json.gz`, school districts

One per county (`us/<code>.districts.json.gz`) and one for New York, made by `pipeline/us_districts.py`. Fetched when the lines of school districts are switched on, or a home card opens. Half of the counties are under 18 KB, the largest, on the coast of Louisiana, has 520 KB.

| Key | Value |
|---|---|
| `source`, `url`, `licence` | whom to credit |
| `year` | `"2025-26"`, the school year. Show it beside the name |
| `error` | 5, how many metres a border may be off from the one in the source, because it was made simpler |
| `districts` | `[[code, name, lowest grade, highest grade, [ring, ...]], ...]`. The code is the seven-digit one of NCES, as in `schools.json.gz`. Grades are `PK`, `K`, `1` to `12`, or `""`. A ring is a first point and steps, in whole metres from the county's origin. A spot is inside when it is inside an odd number of rings |

- **Two districts can serve one address**: one for elementary and middle school, one for high school. The grades tell which. One with grades from `PK` or `K` to `12` does it all.
- Whole districts are in the file, also what lies in the next county, and so are those within about 300 m of the county. So a home at a county line can be told about the district over there.
- Neighbours share their border point for point, give or take the rounding.
- Left out: Vermont's supervisory unions, which lie over the real districts, and areas that belong to no district, such as open water.
- **Near a border it is a hint, not an answer.** The source is a few metres off too, and districts let some children in from elsewhere. Say "ask the district".

## `zones.json.gz`, school zones

One per county (`us/<code>.zones.json.gz`) and one for New York, made by `pipeline/us_zones.py`, and only where somebody publishes zones that anyone may reuse: see [school-zones.md](school-zones.md). Fetched when the lines of school zones are switched on, or a home card opens. At most 139 KB.

| Key | Value |
|---|---|
| `source`, `url`, `licence`, `licence_url` | whom to credit, and the terms |
| `must_say` | words the publisher wants to see wherever its data is shown. May be missing |
| `year` | `"2026-27"`, the school year. Show it beside the name |
| `note` | what there is to choose besides the school of the zone, one or two sentences |
| `changed` | the day the publisher last changed its map, `""` when it does not say |
| `error` | 5, how many metres a border may be off from the one in the source |
| `zones` | `[[level, [[school, grades, x, y], ...], [ring, ...]], ...]`. The level is 0 for elementary, 1 for middle and 2 for high school. No school at all: families choose. Several: the publisher names them all. Grades are like `"K-5"`, or `""`. `x` and `y` are `null` when the school is not on our list for certain. A ring is a position in `rings` |
| `rings` | `[[x, y, dx, dy, ...], ...]`, a first point and steps, in whole metres from the county's origin. Levels often share them. A spot is inside a zone when it is inside an odd number of its rings |

- **It is not a promise.** Publishers say so themselves. Always say "ask the district".
- Zones that touch the county are in the file as a whole, so a home at a county line can be told about the one over there.
- A spot without a zone is not "no school": nobody has published one there.

## `flood.json.gz`, flood zones

One per county (`us/<code>.flood.json.gz`), made by `pipeline/us_flood.py`, see [flood-and-fire.md](flood-and-fire.md). Fetched when a home card opens or the layer is on. A county without a file is one we know nothing about, which is not the same as `mapped: "none"`.

| Key | Value |
|---|---|
| `source`, `url`, `licence`, `licence_url` | whom to credit, and the terms |
| `published` | `"2025-07-18"`, the day the source says its copy of FEMA's layer is from |
| `mapped` | `all`: outside every zone is zone X, minimal hazard. `part`: only some towns have a digital map, so outside every zone nothing is known. `none`: FEMA has no digital map of this county |
| `error` | 10, how many metres a line may be off from the one in the source |
| `zones` | `[[kind, zone, [line, ...]], ...]`. The kind is a place in `coast, high, floodway, moderate, levee, unknown, water, unmapped`. The zone is FEMA's, such as `"AE"`, or `""`. A line is a position in `lines` |
| `lines` | `[[x, y, dx, dy, ...], ...]`, a first point and steps, in whole metres from the county's origin |

- Lines are not rings. A spot is in a zone when a line from it to the east crosses the lines of that zone an odd number of times. Two zones that touch share the line between them, and where two of one kind touch there is none.
- A file that is not whole is refused, never mended: a zone that went missing would read as minimal hazard.

## `fire.json.gz`, wildfire risk

One per county (`us/<code>.fire.json.gz`), made by `pipeline/us_fire.py`. Fetched at the same times.

| Key | Value |
|---|---|
| `source`, `url`, `licence`, `licence_url` | whom to credit, and the terms |
| `made`, `land` | `"2024"`, the edition, and `"2022"`, the year at whose end the land looked that way |
| `cell` | 240, metres along one side of a square |
| `x`, `y` | the north-west corner, in metres from the county's origin |
| `rows` | one text for each row, from north to south, and one letter for each square, from west to east. `1` low, `2` medium, `3` high, `4` very high, `0` none or almost none, which is told as low. `-`: the source has no number. `.`: in another county |

## `people.json.gz`, who lives around a home

One per county (`us/<code>.people.json.gz`) and one for New York, made by `pipeline/us_people.py` from the American Community Survey. Fetched when a home card opens. About an area of some 4,000 people, never about one home: see [around-here.md](around-here.md).

| Key | Value |
|---|---|
| `source`, `url`, `licence` | whom to credit |
| `years` | `"2020 to 2024"`. Show it beside the numbers |
| `places` | codes of the Census: first the county, with five digits, then its tracts, with eleven. New York has several counties |
| `names` | of the counties |
| `land` | hectares of each tract |
| `rings` | of each tract, `[[x, y, dx, dy, ...], ...]` in whole metres from the county's origin. A spot is inside when it is inside an odd number of them. Neighbours share their border, made simpler by at most 5 m |
| `values` | `{name: [number, ...]}`, one for each of `places`. `null`: too unsure to show |
| `margins` | the same for the margin of error, in the same steps. `null` beside a number: it is at the open end of the scale of the Census, such as an income over $250,000 |

Shares are whole percents, years are years. `people` is a count, `age` and `size` (people in a home) are in tenths, `income` in hundreds of dollars, `rent` is the percent of income that goes to rent. Which columns of the Census each name adds up is in `SHARES` and `MEDIANS` in the builder.

## `ethnicity.json.gz`

Race and ethnicity of the same places, table B03002: `source`, `url`, `licence`, `years`, `places`, `values` and `margins` as above. A file of its own so that nobody gets it who did not turn it on. It has no borders and is of no use without the other one.

## `<county>.points.pack` and `<county>.points.json.gz`, exact house numbers

Only for counties that publish their address points under a licence that allows sharing (`pipeline/openaddresses.py`). They stand beside `addr.json.gz`, which has the Census ranges of every county and stays as it is. A reader that does not know these two files loses nothing.

`points.json.gz` is the index:

| Key | Value |
|---|---|
| `source` | `name`, `url`, `licence`, `licence_url` and `edited` ("2025-06-02" or `""`). Show the name wherever an address from it is shown |
| `count` | addresses in the pack |
| `pieces` | `{"oak": [where, length]}`, in bytes. The key is the first three letters of the street as the search box spells it, without a part of town at either end, and with `_` for anything that is not a letter or a digit. So `N Main St` and `Main St SE` are both under `mai`: `start(parts(streetKey(name))[0], 3)` with the functions of the search box |

Each piece of the pack is a gzipped list of streets, `[name, zip, numbers, xs, ys]`. The three lists are equally long and hold steps: each value is measured from the one before it, the first from 0. Numbers go up. x and y are whole metres from the county's origin.

- One point for each number, however many flats it has. `12A` and `12 1/2` are left out where there is a 12, and count as 12 where there is none. Numbers such as `12-34` are left out.
- The same number twice in a street means two places more than 300 m apart: two roads with one name in one zip code. Offer both.
- A road that runs through two zip codes is there twice.
- No names, flats or remarks are in it.

To find an address: take the piece of its street. The number is there: that is the place, and it is exact. It is not there, or the street is not: use the Census range and say that it is an estimate.

The search box does this in `exactFirst` in `web/src/addresses.ts`. A county and the Census do not always agree on the zip code, so a range gives way to an exact number on the same street within 300 m too. The point mostly lies in the building: `settle` in `web/src/target.ts` puts the rider on the street in front.

## `beside.json.gz`, which counties are next door

One for the whole site, in `web/`, made by `pipeline/beside.py`: `{code: [code, ...]}`, the counties whose box touches this one's. They are in the same order as in `map.counties` of `us/<code>.around.json.gz`, which has their names and borders and starts with the county itself. `nyc` is New York's own map, in the order of its `minimap.json.gz`. The viewer compares the name of a county with the one on the small map before it uses it.

## status/jobs.json

One for the whole site, in storage only, made by `pipeline/records.py`. Plain JSON, kept for a minute by browsers.

`{"made": "2027-01-08T09:00:00Z", "jobs": [{"id", "name", "where", "old_after", "runs": [...]}, ...]}`. `where` is "On GitHub" or "By hand". `old_after` is how many days old its newest data may be, `null` when there is no limit. A job without a record yet has no `runs`.

A run, newest first and ten at most: `start` (time, UTC), `seconds`, `ok`, `reason` (a sentence when it failed, else `null`), `counties`, `files` and `bytes` it wrote, `newest` (the newest date in the data: a year, month or day) and `next` (the day GitHub starts it again). `null` in any of the last five: not known.

## status/storage.json

`{"made": time, "kinds": [{"name", "files", "bytes"}, ...]}`, made by `count` in `pipeline/sync.py` after an upload. The names are as the page shows them.

## status/live.json

No file: `worker/people.ts` answers it. `online` (`null`: paused for today), `today` and `month` (visits), `since` (the day counting began), `states` (`[[code, visits], ...]`, from ten up), `connected` (whether the Worker has a key to ask Cloudflare) and `cloud`: `null`, or `at` (when Cloudflare was asked), `requests` (today), `reads` and `writes` (this month), `files` and `bytes`, each `null` when not known. Days and months are in UTC.

For the graphs, oldest first and without holes, `null` where nobody counted: `days` with `first` (a day), `visits`, `requests` and `bytes`, equally long and 400 at most, the last one today. And `hours` with `first` (a time) and `online`, the most people at once in each of the last 48 hours, the last one this hour.

## `<county>.facts.pack` and `<county>.facts.json.gz`, facts about homes

Only for counties whose tax office lets anyone reuse its records, made by `pipeline/facts.py` and read by `web/src/home-facts.ts`. The page asks for them when somebody opens a home, not before: the index once, and the one square with that home.

`facts.json.gz` is the index:

| Key | Value |
|---|---|
| `source` | `name`, `credit` (the exact words it asks for, mostly missing), `url`, `licence`, `licence_url`, `date` (when the publisher last changed the table, or the year of the tax roll) and `fetched`. Show the name and the date beside the facts |
| `sure` | `recorded`, one of the five words in [world.md](world.md#3-buildings-first) |
| `match` | how a record was given to a building: `land` by the outline of its land, or `point` because a point lies in the building. By a point it is sometimes the neighbour's, so its address is then only shown when it agrees with the one we had |
| `count`, `known` | buildings in the file, and how many of them have each value: `{"year": 900, "beds": 850}` |
| `years` | `{"worth": 2026, "tax": 2025}` where all of the county is of one year. Else each square has lists of its own |
| `note` | what `worth` means there, a sentence or two to show with it |
| `lot` | `outline` when the lots were measured on the map of the land. Missing: the office wrote them down |
| `squares` | `{"i_j": [first byte, bytes, buildings]}` in the pack |

A square in the pack is gzipped on its own. It is one object of lists that are equally long, one entry for each building:

| Key | Value |
|---|---|
| `x`, `y` | a point inside the building, in dm from the corner of the square |
| `year` | year built |
| `area` | size in square feet, as the tax office counts it. Some count a finished cellar, some do not |
| `beds`, `baths` | bedrooms and bathrooms. Half a bathroom counts 0.5 |
| `storeys` | may be a half, such as 1.5 |
| `wall` | outside wall, with the numbers of `w` in a square |
| `lot` | size of the land in square feet, to three digits |
| `worth`, `worth_year` | the value the property tax is worked out from, in dollars, and its year. Not a price |
| `tax`, `tax_year` | property tax of one year in dollars, and which |
| `homes` | homes in the building, when a square has any with more than one. Left out means 1 for all |
| `address` | number and street, or `""` |

- **0 means not known.** A list that would be all 0 is left out. Say nothing then. Never show 0 bedrooms.
- **Money without a year is not shown,** neither from a list nor from `years`.
- **All but the first lists may be missing,** and a page from before a list was added skips it. `lot`, `worth` and `tax` came in January 2027.
- **The point says which building it is.** It lies inside the outline the facts were matched to, so there is no fingerprint (`pipeline/match.py`). When the map is built again and the building is gone, the point is in no building and the facts are not shown. In a row of townhouses it lies in the right home.
- **More than one home:** with an address, size and rooms are those of the whole building. Without one, the records are of single flats, and only what is the same for all of them is given.
- A building that is not in the file had no record, or the match was not certain.
- No names, owners or mailing addresses are in it, and none were asked for.

## What the viewer checks

`web/src/formats.ts` looks at every file before it is used. Each rule is there because of code that reads the value. Real files pass: `tests/js/formats.test.mjs` holds the checks against all of New York and the pieces of counties in `tests/fixtures/`. Before you make a rule stricter, try it on many counties, because a square that is refused is a hole in the city.

A file that passes is used as it is. One that does not is mended: the bad parts are left out and it is checked again, with one warning in the console. When that does not help, the file counts as one that could not be loaded.

All numbers are finite. Lists of points have a y for every x. Besides that:

| In | Rule | Who needs it | If not |
|---|---|---|---|
| square: `h`, `base` | exactly 1089 heights, never more than 1,000 km up or down | `shape` in tile-shape.ts | the square is refused |
| `b`, `r`, `names` | are there | tile-shape.ts | the square is refused |
| a building | height 0 to 2 km, a whole colour up to `0xFFFFFF` | buildings/, walls.ts: the work grows with the height, and block.ts picks a wall by the colour | it gets 6 m, or grey. The real files have a house of 3,285 m and one of -3 m |
| | a kind from 0 to 4, corners within 20 km of the square. A row has a length, a depth, a side of 1 or -1 and at most 1000 homes. A place has an outline and a type | buildings/, places/, walls.ts: the work grows with the size | an empty spot, `[0, 0, 0, []]`, so that all others keep their place in the list |
| `signs` of a building | `[x, y, name, category]` | buildings/signs.ts | the sign goes |
| a road | up to 100 m wide, points within 20 km | `strip` in tile-shape.ts | the road goes |
| | its name is in `names` | tile-shape.ts, tile-mesh.ts | it becomes a road without a name |
| `t` | from 0 to 255 | `grow` in buildings/trees.ts looks in a grid of 256 x 256 | no trees in this square |
| `w`, `y` | one for each building | buildings/house.ts, homes.ts | left out |
| `s` | a building that exists, at least one floor, months as `2026-07` | `soldFloors` in sold.ts divides by the floors | that building's sales go |
| `p`, `v`, `g` | as above in this page | tile-mesh.ts | the record goes |
| county list: `squares` | a name such as `12_-3`, and whole numbers from 0 | net.ts asks for these bytes | the square goes |
| town list: `tiles`, `sharp`, `streets`, `zips` | the same names, a point, rings | world.ts, geo.ts | the record goes |
| both: `origin` | latitude within 89, longitude within 180 | geo.ts | refused |
| origins (checked in `web/src/origins-file.ts`) | letters from A to X, a count, a number | origins.ts, which also compares number and print with the square | that square is unknown |
| roofs | as many heights and as many roofs as it says there are buildings, all from 0 | `measured` in square.ts, which also compares number and print with the square | that square keeps its estimates |
| photos | whole numbers from 0, three bytes of colour a building | `recolour` in square.ts | that square keeps its painted ground |
| water | kind 0 to 3 | `mask` in water.ts would draw any other kind as water | the shape goes |
| sold | months as `2026-07` | `when` in sold.ts | the sale goes |
| house numbers | seven numbers a piece, the third 0 or 1 | addresses.ts | the street goes |
| exact house numbers: list | a source with a name, a licence and links for both | the credit, without which they may not be shown | refused, and the ranges answer |
| | a piece has a place in the pack and at least one byte | `exactOf` in files.ts asks for these bytes | the piece goes |
| exact house numbers: piece | whole steps, equally many of all three. Added up, a number has one to six digits and a place is within 1000 km | `exactStreet` in addresses.ts | the street goes |
| objects | a type that is in `types`, and four numbers | `near` in street-objects.ts | the object goes |
| parts | as above, lines of 3 to 2000 points | `design` in parts.ts | the building keeps its block |
| gates | a type that is in `types`, and a width from 1 to 300 dm | `pose` in gates.ts puts a post or bar for each metre | the gate goes |
| trees: list | bytes from 1 to 1,000,000 | `scanned` in square.ts asks for them | the square goes, and keeps its estimates |
| trees: a square | four lists of equal length, inside the square, sizes from 1 to 120 m | each x counts from the one before, `listed` in square.ts | all of the square is refused, and it keeps its estimates |
| nearby | an outline has at least one point | `edge` in nearby.ts | the place goes |
| schools | a level and a district that are on their lists. A source, a link and both school years | schools.ts shows them beside the numbers | the school goes, or without the last three the file is refused |
| school zones | a source, a link, terms, a school year and the note on choice | school-part.ts shows them with the names | refused without them. A zone goes one by one, and a ring that is not there is left out |
| flood zones | a source, terms, a date, and every line that a zone names | risk-part.ts says what is in the file as FEMA's word | refused as a whole |
| wildfire | a source, terms and both years, rows of equal length with known letters | `fireAt` in risk-files.ts | refused as a whole |
| around here, race and ethnicity | a source, a link and the years. Every list is as long as `places` | people.ts looks numbers up by the place in the list | the file is refused |
| small map | at least one county, the first being this one | minimap.ts | refused without it. Roads and cities go one by one |
| prices, zip borders, search lists, layers | as their types say | prices.ts, searchbox.ts, names.ts, streets.ts, layers.ts | the record goes |
| main roads as a network | the same, and a count for each piece | route-graph.ts | refused, and then the card says that it has no road data |
| trips in the whole US | four numbers a box, and every county's area is on the list | drive.ts | refused |
| streets as a network | all lists of a kind are equally long, and every piece begins and ends at a crossing that is there. Looked at in `ways-file.ts` | route-graph.ts: a piece without an end would stop the search | the square is refused, and then the card keeps its guess. A limit that cannot be counts as not known, and a bad `edge` goes |
| US places | towns and zip codes lie in a county on the list | cities.ts | the town goes |
| sources window | every date is in `dates` | coverage.ts | refused |
| jobs, storage (checked in `web/src/numbers.ts`, which only loads with its window) | dates and times that exist, counts from 0 | numbers.ts | the run, job or kind goes |
