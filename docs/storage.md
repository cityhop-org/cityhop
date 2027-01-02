# Storage

Finished US counties go to R2, Cloudflare's file storage. There is no database: every question a rider's browser asks is "give me this file" or "give me this piece of it".

```
map/06073/4be1a09c77.pack            all squares of the county, one after another
map/06073/4be1a09c77.json.gz         name, start point, and where each square sits in the pack
find/06073/91c2....find.json.gz      streets and places for the search box
around/06073/77d0....around.json.gz  zip borders, typical prices, the small map
photo/06073/5d20....photo.pack        aerial photos of its towns, and photo.json.gz saying where each is
water/06073/a1b2....water.json.gz    sea, lakes, ponds, rivers, beaches, fountains
addr/06073/c3d4....addr.json.gz      house number ranges, fetched when someone types one
points/13089/d5e6....points.pack      exact house numbers, for counties that publish them, and points.json.gz saying where each street is
near/06073/f6a7....near.json.gz  grocery stores, parks, schools and more for "What's nearby", see pipeline/nearby.py
schools/06073/b8c9....schools.json.gz  public and private schools, once a year, see pipeline/us_schools.py
districts/06073/c9d0....districts.json.gz  school district borders, once a year, see pipeline/us_districts.py
zones/17031/d0e1....zones.json.gz     school zones, only where a publisher allows it, see school-zones.md
flood/25025/f1a2....flood.json.gz     flood zones, see flood-and-fire.md
fire/25025/a3b4....fire.json.gz       wildfire risk in squares of 240 m, same
people/06073/e1f2....people.json.gz  own or rent, ages, households and more by census tract, once a year, see around-here.md
ethnicity/06073/f3a4....ethnicity.json.gz  race and ethnicity of the same tracts, only asked for by who turned it on
objects/06073/e5f6....objects.json.gz  street lights, signs and bins from Mapillary, for very few counties
names/5f259eaf3a/dis.json.gz         places, neighbourhoods and landmarks of the whole US starting with "dis", with where to stand and how well known
roofs/06073/f6a7....roofs.json.gz     wall heights and roof shapes from laser scans, for a test area only
origins/06073/c8d9....origins.json.gz  where each height, type and tree is from, for the X-ray view
parts/11001/c8d9....parts.json.gz     buildings in parts, such as domes and towers, from OpenStreetMap
gates/06073/b7c8....gates.json.gz     gates and bollards from OpenStreetMap
trees/13089/d9e0....trees.pack        trees from laser scans, for a test area only, and trees.json.gz saying where each square is
streets/c93b5213ca/cam.json.gz       every US street starting with "cam", with its counties, zips and lowest and highest number (0 and 0: none known)
ways/36029/c9d0....ways.pack         streets and paths as a network, in squares, for walking times, and ways.json.gz saying where each square is
roads/36029/a3b4....roads.json.gz     the main roads of the county as a network, for trips by car
versions/06.json                     which of these are live, for every county in state 06
history/06/2027-01-06T0900.json      what versions/06.json said before an update
status/jobs.json                     the last ten runs of each job, see below
status/storage.json                  how many files of each kind, and how large
```

06073 is the Census code of San Diego County, California: 06 is the state, 073 the county. The long names come from the file's content, so a changed file has a new name and nothing is ever overwritten.

## Files that go by a building's place

`roofs/` and `photo/` say something about each building of a square, in the order of the buildings. After a county is built again that order can be another, and heights would land on the wrong house. So each square in these files carries a fingerprint of the buildings it was made for (`pipeline/match.py`). The page leaves out a square that does not fit, and keeps the estimate. The uploader leaves out the whole file and says so: make it again with `pipeline.laser` or `pipeline.photos`.

Most squares hold the same buildings in the same order after a county is built again. Their heights and colours are kept and get the new fingerprint. A square where a building came, went or moved loses them until laser heights go by the building's id ([world.md](world.md), step 4). For this both files must be in `us/`, beside the old map, **before** you build. Is one online and not in `us/`? Then the uploader does not send the new map of that county and says so.

`origins/` goes by a building's place too, and is never carried over: a height can change while the building stays. The builder makes it again with each county. For one that was built before, run `python -m pipeline.origins <county>`. It reads the map file and the finished squares, takes about a third of a build, and changes neither.

Files from before January 2027 have no fingerprint. There only the number of buildings is compared. `python -m pipeline.match stamp <county>` adds them to a file that is newer than the map beside it; upload it afterwards.

## Uploading

Everything in this storage is public. So before anything is sent, gitleaks looks for keys and passwords in the files. When it finds one, or is not installed, nothing goes up. Packs are not checked: they hold numbers and pictures.

`make sync` compares each county with `versions/`, sends what differs and updates the list last. If it stops halfway, riders keep seeing the old version. `python -m pipeline.sync watch` repeats this while counties are being built. `python -m pipeline.sync back 13 2027-01-06` makes an earlier version live again. It needs Node, in the version of `.nvmrc`, for the game's own checks.

**Two uploads at once.** A list in `versions/` is only replaced when it is still the one that was read. R2 compares and writes [in one step](https://developers.cloudflare.com/r2/api/s3/conditional-operations/). If somebody else was quicker, the uploader reads the list again, adds only what it changed itself, and tries again, up to eight times. Going back to an earlier version and the list of jobs work the same way. When both changed the same file of a county, the later one is live and the other is in `history/`. When one brings a new map of a county and the other something that goes by a building's place, the second stops and says so: run it again.

**Are the new files good?** The uploader takes the smallest and the largest county of each kind in an upload.

1. Before anything is sent, the game's own checks open them (`tools/opens.mjs`). If one does not open, nothing of that state goes up.
2. Once the list is live, they are fetched from the live site and compared with what was sent, packs at both ends. A wrong or missing file is asked for again for a minute.

| What the site says | What happens |
|---|---|
| The same bytes | All is well |
| Other bytes, or "not found", for a minute | The list from before goes back, and the job fails. The broken list is not kept in `history/` |
| The same, but somebody else has published since | Nothing goes back, and the job fails and says so. A person has to look |
| No answer, or too busy | The new version stays, and the job fails because it could not check. No further state is sent. Running it again sends the rest, but does not look at this state again |

An old copy in a cache is never taken for a broken file: map files have a name made from their content, and the lists, which browsers keep for a minute, are not part of this check.

Every upload has to come from code that knows this. An older checkout still writes the list without looking.

## Hints for a fast start

Storage answers in some 70 ms when somebody nearby asked for the same file lately, and in 250 to 950 ms when nobody did (from Asia, January 2027). A start used to wait for three such answers in a row: `versions/`, the lists, the squares. So `hints/<state>.json` in git goes online as `data/first/<state>.json` and holds, for every county, the names in `versions/` that a start needs and which bytes of the packs the first squares are in:

```
{"32003": {"map": "df599385a7", "photo": "3d1d6ffad3", "water": "f2b3de331a", "squares": [[9060327, 24131], [9493672, 10461]], "photos": [[10064536, 32751], ...]}}
```

Run `make first` after an upload of maps or photos, and commit what changed. It only reads the live site, and only the counties that are new: a few seconds, or two and a half minutes for all. These are hints: `versions/` is still asked and decides. An old one shows nothing wrong, the start of that county is only slower and fetches up to some 100 KB for nothing.

## Files nobody needs

An upload that stopped or went back leaves files that no list names. `python -m pipeline.sync unused` shows them, `unused 13` those of one state. It only reads.

`python -m pipeline.sync clean 13 --delete` deletes them. **There is no way back.** Without `--delete` it does nothing. What it keeps:

- everything the live list names, and every earlier list that was replaced in the last 90 days, and always the last five of a state. Older lists are deleted, and then their files. So going back further than that is over
- files younger than a week: they may belong to an upload that is still running
- states without a list, and all files that no state's list could name, such as the search lists of the whole US

Right before it deletes, it reads the lists again and looks at each file once more. Still, don't run it while something uploads: R2 has no delete with a condition, so a moment remains. The numbers are `KEEP_DAYS`, `KEEP_LAST` and `WAIT_DAYS` in `pipeline/sync.py`.

## The key

It needs four settings: `R2_ACCOUNT`, `R2_BUCKET`, `R2_KEY_ID` and `R2_SECRET`. Use a key that can read and write objects in this one bucket and nothing else. Keep it in a password manager that passes it to the command, not in a file. We use 1Password: `envrc.example` shows the one local setting, and `make upload` does the rest.

## What each job did

Every job that fetches or uploads data writes a small record when it ends, also when it fails: when it started, how long it took, whether it worked, how many counties, files and bytes it wrote, the newest date in the data, and when it runs next. `pipeline/records.py` does this, and its list `JOBS` names them all. A job that only changes files we already have, such as `make lanes`, writes none, and neither does a trial with `--out`. When some counties fail and the others go on, the record says how many did.

**Where they are.** A job leaves its record in `raw/records/`. The next upload, by hand or on GitHub, adds what waits there to `status/jobs.json` in this storage and keeps the last ten runs of each job. They are not in the repository because every record would then be a change to `main`: a review, all checks and a new release of the site, for one line. In storage the page reads it at once, and only the uploader, which has a key anyway, can write it. The cost: a job that ran by hand shows up after the next upload, and scheduled jobs only once [uploading by itself](housing.md#uploading-by-itself) is on. When two uploads end in the same second, both records are kept.

**What is in them.** Only numbers, dates and sentences from a list in `pipeline/records.py`, such as "a source did not answer". Never the text of an error, because that can hold a folder, a name or an address with a key. What the error said is in the log.

**How much is stored.** With the records, the uploader writes `status/storage.json`: files and bytes of each kind, earlier versions included. The names of the kinds are in `KINDS` in `pipeline/sync.py`. Files of a kind that is not there count as "Other".

The window "Live numbers" in the game shows both, from the menu or from "What covers this place". A job by hand that failed is marked there too, but opens no issue: whoever ran it saw it. How many people are here, and what Cloudflare counts, comes from `status/live.json`, which is no file in storage: the Worker answers it, see [live numbers](live-numbers.md).

**When the window says that there is no record yet,** `status/jobs.json` or `status/storage.json` is not in storage: no upload that writes them has run since they were invented. They come with `python -m pipeline.sync`, `pipeline.sold upload`, `pipeline.facts upload` or the scheduled job on GitHub. An upload by a script of one's own that only copies files writes neither.

**When something is wrong.** After each scheduled run, `python -m pipeline.records tell` looks at all jobs. It opens one issue, "Data job needs a look: ...", when

- a scheduled job failed, or is more than three days late
- the newest data of any job is older than `old_after` days in `JOBS`. These limits are our own guess of what is normal for a source: 100 days for monthly prices, 200 for the map, two years for what comes out once a year

It opens no second one while the first is open, and closes it when all is well. This works without the storage key. Without uploads it only knows about the run it belongs to. It looks twice a month, on the days of the two schedules, so if GitHub switches both off, nobody is told.

## What covers what

The window "What covers this place" in the game reads `web/coverage.json.gz`, which `make coverage SOLD=<folder with the homes sold files> FACTS=<folder with those of make facts>` writes. Run it after an upload and commit the file. The first run reads every county and takes about two minutes, later ones only what changed.

- **Whether** a county has a source comes from the live lists above. The game also looks at the live list of the county you are in, so a part that was uploaded since shows at once, as "not counted yet".
- **How much** is counted in our own files, and only in those with the same fingerprint as the live ones. Otherwise it says so and gives no number.
- **Data from** is the date of the facts, as the source gives it: the moment the OpenStreetMap file was true, the newest sale, the month of the prices, the year of the Census files. Hills and aerial photos come from surveys and flights of many years and name none, so theirs is "not known".
- **Last updated** is the day we made the file. For a county that is the file's modification time on the computer that builds the map: the build writes each file in place and nothing copies them. For New York it is `built` in `dates.json.gz`, because git does not keep modification times.

A new source is one entry in `SOURCES` in `pipeline/coverage.py`: its name, its part in the live list, how to count it and where its date is. Until a place has it, it shows as planned. The layers of a town show by themselves.

Homes sold are a further part, `sold/<county>/<mark>.sold.json.gz`, fetched and uploaded on their own: see [housing data](housing.md). So are the facts about homes, `facts/<county>/<mark>.facts.pack` and `.facts.json.gz`: see [home facts](home-facts.md).
