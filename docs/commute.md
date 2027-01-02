# How long to work, to school, to groceries

A plan for [issue 21](https://github.com/cityhop-org/cityhop/issues/21), not what runs today. Checked on 1 January 2027. *Measured* means we tried it, on the computer that builds the maps. *Not checked* means we could not confirm it at the source.

**In short:** work the times out in the browser, from one small street file per county. It costs almost nothing, and nobody learns where someone lives or works. Start with real walking times in "What's nearby". Then walking, cycling and driving to any place. Driving is "without traffic" first, with a rush hour range where the government publishes one. Buses and trains come last.

## What it looks like

Someone clicks a home. Under the address is a box: *How long to...* They type a workplace, or pick one from "What's nearby".

```
To 350 Main St                           8.4 miles
Drive   19 min without traffic
        21 to 29 min at rush hour, a guess from the whole metro area
Bike    52 min
Walk    2 h 45
Bus     not here yet
[Show the way]   [See live traffic in Google Maps]
```

(Made-up numbers.) "Show the way" draws the line on the small map and on the ground. The Google button is a plain link. Only someone who presses it tells Google the two places.

## The options

"A month" is for 1,000 / 10,000 / 100,000 people. We assume each asks for 3 places by car, bike and foot, so 9 questions. That is our guess.

| Option | A month | Real traffic | Who learns home and work | Good to know |
|---|---|---|---|---|
| **In the browser, our own files** | $0 / $0 / under $1 | no | nobody. Our storage sees which county files are fetched | we keep the code and the files up to date |
| Our own server with an open engine | one server, always on. A 64 GB one is about $325 (*not checked*, from a [price list](https://spendark.com/instances/ccx43/)) | no | us, so we have to guard it | several ways of travel for the whole US need more than one such server, or a bigger one |
| [Mapbox](https://www.mapbox.com/pricing) | $0 / $0 / $1,440 | yes, [by time of day](https://docs.mapbox.com/api/navigation/directions/) | Mapbox | [terms](https://www.mapbox.com/legal/product-terms): results may not be stored |
| [Google](https://developers.google.com/maps/billing-and-pricing/pricing) | $0 / $500 / $4,900 | yes | Google | [terms](https://cloud.google.com/maps-platform/terms/maps-service-terms) forbid use with a map that is not Google's. So not for us |
| [Stadia](https://stadiamaps.com/pricing) | $80 / $80 / $415 | yes, in these prices | Stadia | the free level is not for commercial use and has no traffic. Keep at most 7 days, on the person's device ([terms](https://stadiamaps.com/terms-of-service/)) |
| [Geoapify](https://www.geoapify.com/pricing/) | $0 / $0 to $59 / $179 | not stated | Geoapify | the free level may be used commercially, with credit |
| [openrouteservice](https://openrouteservice.org/plans/) | free up to 2,000 routes a day (*not checked*) | no | a German institute | not for commercial use (*not checked*) |
| [Public OpenStreetMap servers](https://routing.openstreetmap.de/about.html) | free | no | the OpenStreetMap club in Germany | one question a second, no heavy use. Good for checking our own times |

TomTom gives [20,000 free questions a month](https://docs.tomtom.com/pricing). We could not find its price above that, nor a current one for HERE.

All hosted ones need a key. In a browser anybody can read it, so it must be locked to our website or kept in a small program of ours. That program would then see every home and workplace.

### Open engines

They are good, but all need a server that is always on.

| Engine | Licence | Size |
|---|---|---|
| [OSRM](https://github.com/Project-OSRM/osrm-backend/wiki/Disk-and-Memory-Requirements) | BSD | 123 GB of memory for cars in the whole world, in 2021. By map size that is about 23 GB for the US, for each way of travel (*our estimate*) |
| [GraphHopper](https://github.com/graphhopper/graphhopper/blob/master/docs/core/deploy.md) | Apache | 64 to 128 GB to prepare the world |
| [Valhalla](https://github.com/valhalla/valhalla) | MIT | needs the least memory to run, people say. No official number found |
| [OpenTripPlanner](https://docs.opentripplanner.org/en/latest/System-Requirements/) | LGPL | buses and trains. 10 GB for Finland, 95 GB for Germany |
| [R5](https://github.com/conveyal/r5) | MIT | made for planners. No help for others who run it |
| [MOTIS](https://github.com/motis-project/motis) | MIT | newer: buses, trains and streets in one. No official number found |

[Transitous](https://transitous.org/api/) runs MOTIS for everyone, for free: open source and non-commercial projects only, and ask first above about 720 questions a day.

## Can a browser do it? We tried

**Not with the squares we have.** Their streets do join up: in Erie County, New York (Buffalo), 99% of the length hangs together (*measured*). But they do not say which streets are one-way, the speed limit or the kind of road, and tunnels and some ramps are missing. And a route across the county would need most of its 18 MB. So we need a file of its own.

**With a small street file, yes** (*measured*, from the OpenStreetMap files we have):

| County | Crossings | File, zipped | One trip by car, middle / slow | On foot |
|---|---|---|---|---|
| Autauga, AL (small) | 8,300 | 0.04 MB | | |
| Erie, NY (Buffalo) | 189,000 | 0.8 MB | 25 / 310 ms | 6 / 92 ms |
| Fulton, GA (Atlanta) | 224,000 | 1.0 MB | | |
| San Diego, CA | 672,000 | 2.8 MB | 76 / 327 ms | 26 / 203 ms |
| Los Angeles, CA (largest) | 994,000 | 4.3 MB | 115 / 1,070 ms | 51 / 366 ms |

- Times are plain JavaScript in Node, 40 random trips each, "slow" is 1 in 20. The computer was very busy, so they vary. A phone is slower: *not measured*.
- Opening Erie's file takes 0.1 s and 15 MB of memory. Los Angeles: 0.4 s and 81 MB.
- All places within 30 minutes on foot: about 1 ms.
- The whole US would be about 0.4 GB (*our estimate*, from six counties).
- To draw the line and name the streets, add about 60%. That can be a second file, fetched on "Show the way".
- Only the bigger roads of Erie, with their shape and names: 0.07 MB. That makes long trips cheap: small streets at both ends, big roads in between.
- **County borders work.** Erie and Niagara County share 152 points at the same position, motorways too. So two files can be joined.

**Are the times right?** 20 random trips each in Erie County, against the public OSRM server (*measured*):

| | Distance | Time |
|---|---|---|
| Walk (18 found) | the same | 6% shorter: we walk a bit faster |
| Bike | the same | 5% longer |
| Drive | 4% longer | 17% longer, for 1 in 10 over 44% |

Walking and cycling are good enough. Driving needs work: only 14% of the streets for cars in Erie have a speed limit on the map, so the rest is a guess by kind of road. OSRM is also only an estimate, not the truth.

**What it fixes at once.** "What's nearby" takes the straight line, makes it 1.3 times longer and calls that the walk. For 1,000 random crossings in Erie with a grocery store within 2 km, that was more than 25% off for 1 in 5. For 1 in 7 another store was really closer (*measured*).

## Traffic at 8 in the morning

No open source gives the speed of each street by hour for the whole US. We found these:

| Source | What it gives | May we use it? |
|---|---|---|
| [FHWA Urban Congestion Report](https://ops.fhwa.dot.gov/perf_measurement/ucr/) | how much longer a trip takes at 6 to 9 and 4 to 7, for 54 metro areas, every 3 months. Atlanta 1.32 on a normal day and 2.13 on a bad one, Buffalo 1.12 and 1.50 | US government. Terms *not checked* |
| [Urban Mobility Report](https://mobility.tamu.edu/umr/data-and-trends/) | the same idea for 494 areas, once a year. Buffalo 1.16 | no terms found: ask first |
| NPMRDS, speeds of main roads | nearly what we want | needs a [signed agreement](https://mobility.tamu.edu/project/national-performance-management-research-data-set-npmrds), made for road agencies |
| Uber Movement | street speeds, a few cities | non-commercial, and as far as we know it stopped (*not checked*) |

So we can show a range, times 1.12 to 1.50 in Buffalo, and say that it is a guess for the whole area. It is one number for all roads, both directions and three hours. Elsewhere we show only "without traffic".

**What people there really say.** The Census asks workers how long they take.

- [ACS table B08134](https://api.census.gov/data/2024/acs/acs5/groups/B08134.html): minutes to work by car, bus and so on, 2020 to 2024. "Drivers who live around here mostly take 20 to 30 minutes" would be a fact, and a good check on our own times.
- [CTPP](https://www2.census.gov/programs-surveys/acs/data/custom_tabulation/CTPP/Metadata/): average minutes from one neighbourhood to another, 2017 to 2021, so partly in the pandemic. Small groups are left out. How complete it is: *not checked*.
- [LODES](https://lehd.ces.census.gov/data/): where the people of a block work, up to 2024. No times. Later it could say "most people here work downtown".

## Buses and trains

Timetables are open files, called GTFS. The [Mobility Database](https://github.com/MobilityData/mobility-database-catalogs) lists 896 active ones in the US. Together they are about 1.5 GB zipped, half of them under 0.25 MB each (*measured*).

- **Small enough for a browser.** One weekday of all of Buffalo's buses and its train is 86 KB: 2,244 trips, 3,626 stops (*measured*). Together with the walking file that is enough to plan a trip.
- **Licences are the work.** Only 97 of the 896 name their terms in the list. Since 2023 agencies must give their timetable to the government, and [as proposed](https://www.interline.io/blog/us-ntd-reporting-gtfs/) it then enters the public domain. Check each one before use, as with homes sold. [Transitland](https://www.transit.land/terms) also leaves that check to us, going by a search result: its page refused us (*not checked*).
- **They go stale.** Buffalo's file covers about ten weeks. This needs a weekly job that notices when a file is old (issue 79).

## Recommendation

Our own street files, worked out in the browser. It is the only option where a home and a workplace stay with the person, it costs cents, it also works for people who run their own copy, and no map company can change the price.

Its weak spot is real traffic. For that, the link to Google Maps is honest and free, and [needs no key](https://developers.google.com/maps/documentation/urls/get-started). It cannot be set to 8 in the morning: the person picks that there. If people ask for it a lot, a paid service can be added later, for those who say yes.

**First step that is useful by itself:** real walking times in "What's nearby". Nobody has to type anything, and it fixes a number we show today.

**Privacy rules**

- The search runs on the person's device. No home or workplace is sent to work out a route.
- Our storage can see which counties are fetched, and the search box which streets start with which letters. That is so today.
- A workplace is forgotten when the page closes, unless the person ticks "remember on this device".
- It is never in a copied link, a log or a count.

**What it costs.** Storage for the US, 0.4 GB: [under 1 cent a month](https://developers.cloudflare.com/r2/pricing/). Fetching: 100,000 people with 3 files each are 300,000 reads, far below the 10 million free ones. Data going out is free. The real cost is work: making the files again when the map is updated, and timetables every week.

## What stays a guess

- Driving speed on most streets, waiting at lights, and time to park. Turns that are not allowed are ignored at first.
- Rush hour: one number for a whole metro area, or none.
- Whether a walk is pleasant or has a sidewalk all the way. The home card says it of the home's own street only, and for most streets nobody knows: see `sw` in [tile-format.md](tile-format.md).
- The door: we start at the nearest point of the nearest street.
- Hills are ignored, which matters for bikes.

Every time on screen says which of these it is: "without traffic", "a guess", "by timetable".

## Steps

One small pull request each.

| | What | The test |
|---|---|---|
| 1 | `pipeline/ways.py`: street file of a county, its format in tile-format.md. Two neighbours first: Erie and Niagara, New York | a made-up town of ten streets: one-way, bridge without a crossing, private road, path. Size limit for Erie: 1 MB |
| 2 | `web/src/route.ts`: reads the file, finds the way, in a worker. Nothing on screen | the same town gives known answers. 60 stored trips in Erie: walk and bike within 10% of OSRM for 9 of 10 |
| 3 | Real walks in "What's nearby", the old guess where there is no file | a store across a river without a bridge is not the closest. Smoke test opens the card |
| 4 | Upload for all counties, and a line in "What covers this place" | every county has a file. A missing one falls back without an error |
| 5 | "How long to..." for walking and cycling, same county and its neighbours | smoke test types a public place. No request holds a position, and a copied link does not hold the workplace |
| 6 | Driving, "without traffic", and the Google Maps link | middle of 60 stored trips within 10% of OSRM, 9 of 10 within 25% |
| 7 | Rush hour range for the 54 areas, and what the Census says for the neighbourhood | a place outside the areas shows no range. The table names its quarter |
| 8 | Show the way on the ground and on the small map | golden picture of one route |
| 9 | Long trips over the bigger roads | a trip through four counties, under 1 MB fetched |
| 10 | Buses and trains for one city whose terms are clear | known trips from the printed timetable. A file past its last day is not used |

Following the route and skipping ahead, from issue 21, come after step 8.

## Questions for the owner

1. **Is driving time "without traffic", with a rush hour range in 54 metro areas and a link to Google Maps, good enough to start?** We recommend yes. Real traffic means a paid service that learns where people live and work.
2. **May Cityhop remember a workplace?** We recommend only on the person's own device, only when they tick a box, and never in a copied link.
3. **May buses and trains wait until walking, cycling and driving work?** We recommend yes. The sums are small, but checking the terms of hundreds of agencies and refreshing them weekly is steady work.
