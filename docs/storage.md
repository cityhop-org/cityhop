# Storage

Finished US counties go to R2, Cloudflare's file storage. There is no database: every question a rider's browser asks is "give me this file" or "give me this piece of it".

```
map/06073/4be1a09c77.pack            all squares of the county, one after another
map/06073/4be1a09c77.json.gz         name, start point, and where each square sits in the pack
find/06073/91c2....find.json.gz      streets and places for the search box
around/06073/77d0....around.json.gz  zip borders, typical prices, the small map
photo/06073/5d20....photo.pack        aerial photos of its towns, and photo.json.gz saying where each is
water/06073/a1b2....water.json.gz    sea, lakes, rivers, beaches
addr/06073/c3d4....addr.json.gz      house number ranges, fetched when someone types one
points/13089/d5e6....points.pack      exact house numbers, for counties that publish them, and points.json.gz saying where each street is
near/06073/f6a7....near.json.gz  grocery stores, parks, schools and more for "What's nearby", see pipeline/nearby.py
schools/06073/b8c9....schools.json.gz  public and private schools, once a year, see pipeline/us_schools.py
districts/06073/c9d0....districts.json.gz  school district borders, once a year, see pipeline/us_districts.py
objects/06073/e5f6....objects.json.gz  street lights, signs and bins from Mapillary, for very few counties
names/5f259eaf3a/dis.json.gz         places, neighbourhoods and landmarks of the whole US starting with "dis", with where to stand and how well known
roofs/06073/f6a7....roofs.json.gz     wall heights and roof shapes from laser scans, for a test area only
gates/06073/b7c8....gates.json.gz     gates from OpenStreetMap, not drawn yet
trees/13089/d9e0....trees.pack        trees from laser scans, for a test area only, and trees.json.gz saying where each square is. Not drawn yet
streets/c93b5213ca/cam.json.gz       every US street starting with "cam", with its counties, zips and lowest and highest number (0 and 0: none known)
ways/36029/c9d0....ways.json.gz      streets and paths as a network, to work out how long a trip takes. Not used on screen yet
versions/06.json                     which of these are live, for every county in state 06
history/06/2027-01-06T0900.json      what versions/06.json said before an update
```

06073 is the Census code of San Diego County, California: 06 is the state, 073 the county. The long names come from the file's content, so a changed file has a new name and nothing is ever overwritten.

## Files that go by a building's place

`roofs/` and `photo/` say something about each building of a square, in the order of the buildings. After a county is built again that order can be another, and heights would land on the wrong house. So each square in these files carries a fingerprint of the buildings it was made for (`pipeline/match.py`). The page leaves out a square that does not fit, and keeps the estimate. The uploader leaves out the whole file and says so: make it again with `pipeline.laser` or `pipeline.photos`.

Most squares hold the same buildings in the same order after a county is built again. Their heights and colours are kept and get the new fingerprint. A square where a building came, went or moved loses them until laser heights go by the building's id ([world.md](world.md), step 4). For this both files must be in `us/`, beside the old map, **before** you build. Is one online and not in `us/`? Then the uploader does not send the new map of that county and says so.

Files from before January 2027 have no fingerprint. There only the number of buildings is compared. `python -m pipeline.match stamp <county>` adds them to a file that is newer than the map beside it; upload it afterwards.

## Uploading

Everything in this storage is public. So before anything is sent, gitleaks looks for keys and passwords in the files. When it finds one, or is not installed, nothing goes up. Packs are not checked: they hold numbers and pictures.

`make sync` compares each county with `versions/`, sends what differs and updates the list last. If it stops halfway, riders keep seeing the old version. `python -m pipeline.sync watch` repeats this while counties are being built. `python -m pipeline.sync back 13 2027-01-06` makes an earlier version live again.

It needs four settings: `R2_ACCOUNT`, `R2_BUCKET`, `R2_KEY_ID` and `R2_SECRET`. Use a key that can read and write objects in this one bucket and nothing else. Keep it in a password manager that passes it to the command, not in a file. We use 1Password: `envrc.example` shows the one local setting, and `make upload` does the rest.

## What covers what

The window "What covers this place" in the game reads `web/coverage.json.gz`, which `make coverage SOLD=<folder with the homes sold files>` writes. Run it after an upload and commit the file. The first run reads every county and takes about two minutes, later ones only what changed.

- **Whether** a county has a source comes from the live lists above. The game also looks at the live list of the county you are in, so a part that was uploaded since shows at once, as "not counted yet".
- **How much** is counted in our own files, and only in those with the same fingerprint as the live ones. Otherwise it says so and gives no number.
- **Data from** is the date of the facts, as the source gives it: the moment the OpenStreetMap file was true, the newest sale, the month of the prices, the year of the Census files. Hills and aerial photos come from surveys and flights of many years and name none, so theirs is "not known".
- **Last updated** is the day we made the file. For a county that is the file's modification time on the computer that builds the map: the build writes each file in place and nothing copies them. For New York it is `built` in `dates.json.gz`, because git does not keep modification times.

A new source is one entry in `SOURCES` in `pipeline/coverage.py`: its name, its part in the live list, how to count it and where its date is. Until a place has it, it shows as planned. The layers of a town show by themselves.

Homes sold are a further part, `sold/<county>/<mark>.sold.json.gz`, fetched and uploaded on their own: see [housing data](housing.md).
