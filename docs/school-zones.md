# School zones: which school an address belongs to

Part of [issue 20](https://github.com/cityhop-org/cityhop/issues/20). A school zone, or attendance area, is the land from which children go to one school. People who choose a home ask for it first. This page says who publishes zones that anyone may reuse, who does not, and how they get on the map. The files are described in [tile-format.md](tile-format.md).

Everything about sources was read on 1 and 2 January 2027, mostly from the publishers' own pages. It is our reading, not legal advice.

## There is no current map of the whole country

The national survey of school zones ([SABS](https://nces.ed.gov/programs/edge/SABS)) was made for 2015-16 and then ended. Zones change nearly every year somewhere, so we don't use it: a wrong school is worse than none. What is left is to ask each state, city and district, and to take a place only when

- its terms clearly let anyone reuse the data,
- its server lets programs in, and
- the school year is known and not older than 2024-25.

Where that is not so the home card says nothing about zones.

## What we have

| Place | Students, about | School year | Terms, in the publisher's words | Zones | With a school on our list |
|---|---|---|---|---|---|
| [Minnesota](https://gisdata.mn.gov/dataset/bdry-school-attendance-areas), the whole state | 870,000 | 2025-26 | "have the right to use them for any purpose" | 1,270 | 1,233 of 1,331 schools |
| [New York City](https://data.cityofnewyork.us/d/cmjf-yawu) | 880,000 | 2024-25 | [the city's law on open data](https://nycadmincode.readthedocs.io/t23/c05/index.html): "without any registration requirement, license requirement or restrictions on their use" | 871 | 767 of 958 |
| [Chicago](https://data.cityofchicago.org/d/mrgk-aswi) | 316,000 | 2026-27 | [its own](https://www.chicago.gov/city/en/narr/foia/data_disclaimer.html): applications are allowed with its disclaimer, and it can ask to stop | 418 | 412 of 418 |
| [Hawaii](https://www.arcgis.com/home/item.html?id=98b51f24a518451f9b8b981e22ed2470), the whole state | 165,000 | 2024-25 | "public domain" | 279 | 265 of 279 |
| [Washington, DC](https://www.arcgis.com/home/item.html?id=dddddabc2ae24acc82f756c76b81d2ec) | 51,000 | 2024-25 | "Creative Commons Attribution 4.0" | 105 | 98 of 105 |
| [Roanoke County, VA](https://www.arcgis.com/home/item.html?id=6fdf4aded7244ac6b4e9fa0936b69979) | 13,500 | 2026-27 | "CC BY" | 26 | 25 of 26 |

The numbers of students are rounded and only there to compare places. Washington does not write the school year on its maps: they were last changed in September 2024.

Together 101 files with 2.1 MB. Half are under 14 KB, the largest, one of Hawaii, has 139 KB.

**Chicago** refuses our program its page of terms, so the importer can only check that the data still points there. Somebody has to read that page again before each new school year.

## What we left out

| Place | Why |
|---|---|
| Maryland, the whole state | no commercial use without permission |
| Montgomery County, MD | the terms are fine, but the server refuses programs |
| Houston, TX | the district's map of 2026-27 has a disclaimer and no word on reuse. The city's free copy is from 2023 |
| Philadelphia, PA | the terms could not be opened |
| Gwinnett County, GA | may not be passed on |
| Fulton County, GA | for personal use |
| Washoe County, NV | may not be sold on |
| Harford County, MD | no commercial use |
| Johnson County, KS | may not be changed, and we make borders simpler |
| Los Angeles, Miami-Dade, Broward, Palm Beach, Hillsborough, Lee, Clark County NV, Wake, Charlotte-Mecklenburg, Austin, Seattle, Fairfax, Prince William, Loudoun, Anne Arundel | a map, but no clear permission to reuse it |
| San Francisco, CA | no terms with the data, and families choose |
| Pittsburgh, PA | from 2023 |
| Douglas County, CO | CC BY-SA, but the school year is not said |
| Jackson County, OR | CC BY, but the publisher says it has not been checked |
| Spokane County, WA | the server refuses programs |
| Sioux Falls, SD; Charlottesville, VA; Pitt County, NC | free to use, but the servers did not answer. Worth another try |

A short letter to a district may open more than more searching does. Montgomery County, Houston and Philadelphia come first.

## How it works

    make zones                # all of them
    make zones ONLY=chicago   # one

A settings file in `sources/zones/` names the layers, the school year, the terms and what families should know about choice there. Each run asks the publisher whether the words in `says` are still there, and stops when they are not. Then `pipeline/us_zones.py`

1. fetches the zones as they were drawn,
2. makes their borders simpler by at most 5 m, both neighbours at once, so they still fit together,
3. looks for the school on the [list of public schools](tile-format.md#schoolsjsongz-schools), to have its full name, its grades and its place, and
4. writes one file for each county that a zone touches.

**A school must be certain.** Its name must fit, its grades must fit, and it must stand in its zone or within 2.5 km of it. When two fit equally well, none is taken. Then the card shows the name the publisher gave, without grades.

**Words such as primary and intermediate count.** "Cambridge Primary" is not Cambridge Intermediate School. Publishers often leave such words out, so "Cambridge" alone fits a school of any kind that teaches the grades of the zone. When two do, such as a school with grade 6 and another with 7 to 12, nobody knows which one is meant, and the card shows only the name. An "elementary" zone never gets a school that is called a middle school and shares one grade with it.

**Two schools with one name are two.** Minnesota has several called Garfield or Lincoln, so its zones are told apart by their district too, and a school of the next district is not taken. Where a source names no district, a part more than 25 km from the school is looked at by itself: it gets the school of that name beside it, or only the name. Parts of one district stay together however far apart they are, up to 75 km in northern Minnesota.

**Too far is a mistake.** The importer lists the schools whose zone has a part over 25 km away, and stops over 100 km. Every upload looks at the same in each file. Until January 2027 the files of Minnesota were from rows kept from before we asked for the district, so zones of several schools were one, up to 542 km from the school. Kept rows that lack a column are now fetched again.

## What the card says

Two lines, the district and the schools without the words for what kind of school they are. A click opens the rest:

> Minneapolis Public School District
> Barton · Justice Page · Washburn

| When | The card says |
|---|---|
| nobody publishes zones for the county | the district and its school year |
| one school has two levels | its name once |
| families choose the school | "high by choice" |
| another zone starts within about 150 m | "near a border", or ~ where the names need the room |
| somebody opens it | each level with its school and grades, the year, "Ask the district to be sure", how far the other zone is, that a zone is not the whole story, and the source with its terms |
| a level has no zone here | "Not known", in what opens |

The lines of the zones are a switch under Map layers, off at first. Nothing is fetched before that switch is on or a card opens.

## Each year

Publishers change their maps between spring and September. Put the new year in the settings file only after you have seen it on the publisher's page. A map that is more than two school years old should go.
