# Data jobs: what fetches what, and which run by themselves

Part of [issue 225](https://github.com/cityhop-org/cityhop/issues/225) and [issue 79](https://github.com/cityhop-org/cityhop/issues/79). The light jobs run on GitHub, without anyone's computer, and publish only when their checks pass. The heavy ones are still started by hand. The list in the code is `JOBS` in `pipeline/jobs.py`, the workflow is `.github/workflows/data-jobs.yml`.

**It is switched off** until the owner [turns it on](#turning-it-on).

## Jobs that run by themselves

| Job | Source | Runs on day | Source changes | Needs | Download | Time on GitHub | Memory |
|---|---|---|---|---|---|---|---|
| `districts`, school districts | NCES EDGE | 1st of each month | once a year, in fall | nothing | 210 MB, only for a new year | under a minute when there is nothing new, else 16 minutes | 2.7 GB |
| `zones`, school zones, 6 parts | states, cities and districts | 4th of each month | mostly spring to September | the live list of schools | 7 MB | about a minute a part | 0.3 GB |
| `schools` | NCES | 10th of each month: looks for a newer list | once a year, private ones every second | nothing | 260 MB, only when started by hand | *about 15 minutes* | *1 to 2 GB* |
| `points`, exact addresses, 4 parts | DC, KY, TX, UT | 13th of February, May, August, November | every few weeks to months | the live zip borders | 2 to 150 MB a state | KY 17 minutes. *DC 5 minutes, UT 15 minutes, TX 1.5 to 2.5 hours* | 0.7 GB for KY |
| `facts`, size and rooms of homes, 15 parts | tax offices, see [home facts](home-facts.md) | 17th of the same months | every few weeks to once a year | the live map of its counties | 2 to 200 MB a source, and the maps, 1.1 GB for all | Bexar County 6 minutes. *Others 2 minutes to 2.5 hours* | 1.8 GB for Bexar County, *6 GB for Los Angeles* |
| `people`, around here | US Census, ACS | 20th of each month | once a year, in December or January | nothing | 900 MB, only for a new year | *about 15 minutes* | *2 GB* |
| `roads`, main roads | our own street files | 23rd of each month | after `make ways` | the live `ways` files | 570 MB, and the streets of what changed | 43 minutes measured. Since then it asks for four files at once: *20 minutes* | 1.2 GB |
| `streets`, search list of streets | our own files | 26th of each month | after a map or address update | live `addr`, `find` and `around` | 620 MB | 37 minutes | 5.7 GB |

*Italic: estimated*, from how long it took on a Mac. The rest was measured on GitHub on 2 January 2027. GitHub's free Linux machine has 4 processors, 16 GB of memory, about 14 GB of disk and 6 hours. Times do not hold the waiting for a free machine.

**Once a year, looked for each month.** `districts` and `people` ask whether the files of the next year exist. If not, they are done within a minute. If so, they take them by themselves. Two things need a person, and an issue says so:

- A new list of public or private schools. The names of its files hold the day they were made, and the private survey names its columns after the year. Write them into `YEARS` and `FILES` in `pipeline/us_schools.py`.
- Census tables whose columns mean something else than last year. Then look at `CALLED` in `pipeline/us_people.py`.

**School zones** have a year in their settings file. When a publisher changes its map after that year has ended, the part stops, for the map may be of the next year. Look, and change the year. Chicago's page of terms refuses programs, so a person reads that one each year.

**May programs fetch it?** We looked at the `robots.txt` of every server above on 2 January 2027. None of them forbids these addresses. The sites of Socrata ask for a second between requests, and get it. Each part has one connection to its source, at most three parts run at once, and programs say who they are as `open-data-fetch/1.0`, without a name or address. The terms of each source are in [DATA.md](../DATA.md), [home facts](home-facts.md) and [school zones](school-zones.md). `zones`, `points` and `facts` ask for them again on each run and stop when the words are gone.

## Jobs that do not

| Job | Source | Why not | After | How often | Download | Time on a Mac |
|---|---|---|---|---|---|---|
| `near`, what is nearby | OpenStreetMap, from Geofabrik | its `robots.txt` asks programs to leave the map files alone. Fits otherwise | a new US file | monthly | 12.4 GB, shared | *10 minutes* |
| `names`, search list of places | the same | the same, and it reads every county map, 17 GB | `map` | monthly | the same file | 10 minutes |
| `map`, streets and buildings | the same, and heights of USGS | the same, and too large, see below | | monthly | 12.4 GB, and 18 GB of heights once | 2 hours to cut, 6 to build |
| `ways`, streets as a network | the cut county files | needs what `map` leaves on the disk | `map` | with `map` | nothing | 1 to 2 hours |
| `parts`, `gates`, `lanes`, `origins` | the same | the same | `map` | with `map` | nothing | minutes |
| `facts` of Florida | the state | a county takes up to an hour, and there are 67 | | yearly | *0.5 GB* | *40 hours and more* |
| `facts` of Allegheny County, PA | WPRDC | its `robots.txt` keeps programs from the data | | monthly | 26 MB | 5 minutes |
| `points` of Connecticut | the state | a file of 2021 that does not change | | never so far | *100 MB* | *15 minutes* |
| `points` of single counties | OpenAddresses' list of sources | their descriptions are not in this repository | | | 1 to 15 MB each | minutes |
| `around`, typical prices and zip codes | Zillow, Census | Zillow's terms have to be read for this first. Fits otherwise | | monthly | 380 MB | 3 minutes |
| `addr`, house numbers | US Census | fits. Next in line: 3,144 files, for a source that changes once a year. Would be followed by `streets` | | yearly | 2.7 GB | 40 minutes |
| `water` | US Census and the cut county files | needs what `map` leaves on the disk | `map` | yearly | 1.1 GB | 26 minutes |
| `photo`, aerial photos | USGS | too slow, see below | `map` | when new ones are out | | |
| `roofs`, `trees`, laser scans | USGS 3DEP | too large, see below | `map` | the same | | |
| `objects`, street lights and signs | Mapillary | needs a key, and only for a test area | | | | |
| `layers`, `coverage` | our own files | write into this repository. `coverage` counts what is in the map files | everything | after an upload | nothing | 2 minutes |
| `sold`, `new-york` | | already run by themselves, in `ingest.yml` and `update.yml` | | monthly | | 3 minutes, and 20 |

## The heavy ones in numbers

Only numbers so far. Where they will run is not decided.

| | Download | Disk | Time on a Mac | On GitHub |
|---|---|---|---|---|
| County maps, all 3,144 | 12.4 GB of map, 18 GB of heights | 17 GB of results, *60 GB* while it works | 22.5 hours of one processor core after another, 6 hours with several at once. Largest county 19 minutes | does not fit one machine. Cut into states it would, if the US file came from a source that lets programs in |
| Better ground heights | 230 GB | *230 GB* | a day and a half to download | no |
| Aerial photos | a few pictures a second at most, the server is shared | 20 MB a county on average, *60 GB* for all | 6 to 30 minutes a county, so *over 1,000 hours* for all | no: months, one run after the other |
| Laser scans | *1 to 50 GB a county* | the same | *an hour or more a county*, done for two test areas | no |

## How a run goes

```mermaid
flowchart LR
  P["plan<br/>what is due today?"] --> F["fetch, no key<br/>fetch, build, compare with live"]
  F -->|checks pass| U["upload, has the key<br/>our own code from main"]
  F -->|checks fail| T["tell<br/>one issue per job"]
  U --> T
  U --> R["review<br/>files of this repository to a branch"]
```

Each morning at 07:23 UTC `plan` looks at the list. Most days nothing is due. The counties' files that a job needs come from our own public site, which allows 100,000 requests a day on the free plan. The largest job, `streets`, uses about 9,500 and `roads` 6,300. That is one more reason why no two jobs start on the same day.

**Going on after a stop.** A download waits and tries four times. A build that could not reach something starts again after 1, 5 and 15 minutes. What has come is kept for later tries of the same month. A job that still could not reach its source starts again by itself on the next two days, and so does one whose day GitHub left out.

**Checks before anything goes up.** Each new file is compared with the live one. A part stops when

- more than 2 in 100 of its counties are gone
- it has over 10 in 100 fewer schools, districts, zones, areas, addresses, homes or roads in all
- a county that had at least 50 has less than half of them left
- its data is older than what is live, or has no date any more

Files that say the same as the live ones are left out. The first runs on GitHub send some more: its processors round a few border points the other way, by less than 5 m, and pack some files to another length. Then come the checks of [every upload](storage.md#uploading): keys, whether the game can open the files, and whether the live site gives them out.

| What goes wrong | What is live | What happens |
|---|---|---|
| A source does not answer | stays | again after minutes, then on the next two days. An issue on the first day it ends without |
| The new data looks wrong, is older, or its terms changed | stays | an issue. Nobody tries again until the next time it is due, or by hand |
| A newer edition needs new code | stays | an issue that says so |
| It takes too long and is cut off | stays | an issue, and the next two days go on from there |
| One part of several fails | stays for that part | the others go up. The job counts as failed |
| Storage or another upload gets in the way | stays, or goes back | the reasons of [storage.md](storage.md#uploading), in an issue |
| The job works, but its data is older than the limit in `records.JOBS` | | an issue |
| GitHub did not start it | stays | on the next two days. Three days late: an issue |

There is one issue for a job. It is brought up to date when its reason changes, and closes by itself when the job works again. Every run leaves [a record](storage.md#what-each-job-did), which the window "Live numbers" shows.

**Files in this repository.** The name of the list of streets is in `web/us-places.json.gz`, and New York's files are in `public-data/nyc/`. Changing them means a new release of the site. So the job pushes a branch `update/data-...` and opens an issue with a link, and a person opens the pull request, as with the monthly update. The list of streets goes up first, and nobody sees it before that.

## Turning it on

The environment `map-storage` with the storage key is there already, from [homes sold](housing.md#uploading-by-itself).

1. Repository settings, Environments, `map-storage`, Deployment branches: choose "Selected branches" and add `main`. On 2 January 2027 every branch could use the key.
2. Try one job without uploading: Actions, "data jobs", Run workflow, job `zones`. Look at the log. The files can be downloaded from the page of the run.
3. Add a repository variable `DATA_JOBS` with the value `on`.
4. Run `zones` once more. Now it publishes. Look at "Live numbers" and at a home card in Minneapolis.

To stop: give `DATA_JOBS` any other value. Then nothing starts and nothing is uploaded, and a job started by hand is only tried. Three days after its next date a job counts as late, and an issue says so.

It costs nothing: GitHub's machines are free for public repositories, and so are the files kept between steps. All jobs together take *about 75 hours* of them a year. Kept downloads share 10 GB with the other workflows and go after a week. In storage, a new version of everything these jobs make is about 0.4 GB, and old versions stay until somebody [cleans up](storage.md#files-nobody-needs). GitHub switches schedules off after 60 days without a commit.

## Adding a job

A kind of file needs its entry in `records.JOBS` and `sync.PARTS` in any case. Running by itself is one more line, in `JOBS` in `pipeline/jobs.py`:

    "fire": Job(7, "us_fire:scheduled", size("squares"), lambda d: d["date"], QUARTER, needs=("origin",)),

The day of the month, the function that makes the files, how to count what is in one, the date in one, the months, and what it needs of the finished counties. `scheduled(codes, part, now)` writes `us/<code>.<kind>.json.gz` for these counties. A kind per town, several parts and yearly editions are further fields, each explained there. Before you add one, look at the source's `robots.txt` and terms, and try the job by hand first.

FEMA's servers refuse GitHub's machines, so flood zones cannot run here. Wildfire risk changes every few years. Lot size and tax come with `facts` and need nothing more.
