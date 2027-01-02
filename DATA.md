# Data sources

Only add a source whose terms allow reuse, and list it here. "Anyone can view it" is not the same as "anyone can reuse it". No scraping of listing sites, and no photos copied from Google or real estate listings.

| Source | Used for | Terms |
|---|---|---|
| [OpenStreetMap](https://www.openstreetmap.org/copyright) | Streets, outlines, shops, gates, some heights; names of places, neighbourhoods and landmarks for search; public buildings to test the search with | ODbL: credit, and share improved data under the same licence |
| USGS National Map aerials | Ground photos, roof colours, tree positions | US government, credit requested |
| [USGS 3DEP laser scans](https://registry.opendata.aws/usgs-lidar/) | Wall heights, roof shapes and trees, in test areas | US government, public domain, credit requested |
| AWS Terrain Tiles | Hills | Several open sources, credit required |
| US Census (TIGER, ACS) | City, county and zip outlines; sea, lakes and rivers; house number ranges; home values by area | US government |
| County address points: [DeKalb County, Georgia](https://dekalbinsights-dekalbgis.opendata.arcgis.com/datasets/DeKalbGIS::address-6/about); Hillsborough County, Florida; Sacramento County, California; Utah UGRC (Salt Lake and Utah County) | Exact house numbers. Number, street and zip only, no names. Found through the [OpenAddresses](https://github.com/openaddresses/openaddresses) list of sources | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/): credit to the publisher. Also Rutherford County, Tennessee (CC0), Lackawanna County, Pennsylvania, by the City of Scranton GIS, and Napa County, California (both PDDL). Changed: one point for each number, whole metres |
| [NCES Common Core of Data](https://nces.ed.gov/ccd/files.asp), 2025-26, with [EDGE school positions](https://nces.ed.gov/programs/edge/Geographic/SchoolLocations), 2025-26 | Public schools: name, level, grades, pupils, teachers, district. Whole-school figures only: its counts by race, sex and lunch money are never read | US government, public domain. [Credit asked for](https://nces.ed.gov/help/) |
| [NCES EDGE school district boundaries](https://nces.ed.gov/programs/edge/Geographic/DistrictBoundaries), 2025-26 | Borders, names and grades of school districts, made simpler by at most 5 m | US government, public domain. [Credit asked for](https://nces.ed.gov/help/) |
| [NCES Private School Survey](https://nces.ed.gov/surveys/pss/pssdata.asp), 2023-24 | Private schools that answered it. Religion is never read, and schools in a private home are left out | same |
| [NYC Open Data](https://opendata.cityofnewyork.us) | Sales, tax lots, trees, school results in New York | NYC Open Data terms of use |
| [State of Connecticut](https://data.ct.gov/d/5mzw-sjtu) | Homes sold in Connecticut | Public domain |
| Zillow Research | Typical home values and rents by zip | Free with credit |
| [Mapillary](https://www.mapillary.com) | Street lights, poles, signals, bins, hydrants and some signs, found in street photos. Two test areas. No photos are kept | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/): credit with their name and a link, share under the same licence. Kept in `objects.json.gz`, a file of its own |
| [National Weather Service](https://www.weather.gov/documentation/services-web-api) | The weather there now: the newest report of an airport close by, else the hourly forecast. Asked by our own Worker for a grid of 0.1 degree, so they do not learn who looks where. Kept 15 minutes, and nowhere else | US government, public domain. Name them as the source, and never so that it looks as if they made or approve of our picture |
| Three.js | Drawing | MIT |

Public tax records can include people's names. Never download, store or show them.
