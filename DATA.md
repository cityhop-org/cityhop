# Data sources

Only add a source whose terms allow reuse, and list it here. "Anyone can view it" is not the same as "anyone can reuse it". No scraping of listing sites, and no photos copied from Google or real estate listings.

| Source | Used for | Terms |
|---|---|---|
| [OpenStreetMap](https://www.openstreetmap.org/copyright) | Streets, outlines, shops, gates, the parts of well-known buildings, some heights; names of places, neighbourhoods and landmarks for search; public buildings to test the search with; exact house numbers in Las Vegas | ODbL: credit, and share improved data under the same licence |
| USGS National Map aerials | Ground photos, roof colours, tree positions | US government, credit requested |
| [USGS 3DEP laser scans](https://registry.opendata.aws/usgs-lidar/) | Wall heights, roof shapes and trees, in test areas: San Diego County, DeKalb County and Las Vegas (flown in July 2022) | US government, public domain, credit requested |
| AWS Terrain Tiles | Hills | Several open sources, credit required |
| US Census (TIGER, ACS) | City, county and zip outlines; sea, lakes and rivers; house number ranges; home values by area | US government |
| County address points: [DeKalb County, Georgia](https://dekalbinsights-dekalbgis.opendata.arcgis.com/datasets/DeKalbGIS::address-6/about); Hillsborough County, Florida; Sacramento County, California; Utah UGRC; DC GIS | Exact house numbers. Number, street and zip only, no names. Found through the [OpenAddresses](https://github.com/openaddresses/openaddresses) list of sources | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/): credit to the publisher. Also, for the whole state: Texas Geographic Information Office and the 9-1-1 districts, Kentucky Division of Geographic Information (both CC0) and Connecticut Division of Statewide Emergency Telecommunications (public domain). And Rutherford County, Tennessee (CC0), Lackawanna County, Pennsylvania, by the City of Scranton GIS, and Napa County, California (both PDDL). Changed: one point for each number, whole metres |
| [NCES Common Core of Data](https://nces.ed.gov/ccd/files.asp), 2025-26, with [EDGE school positions](https://nces.ed.gov/programs/edge/Geographic/SchoolLocations), 2025-26 | Public schools: name, level, grades, pupils, teachers, district. Whole-school figures only: its counts by race, sex and lunch money are never read | US government, public domain. [Credit asked for](https://nces.ed.gov/help/) |
| [NCES EDGE school district boundaries](https://nces.ed.gov/programs/edge/Geographic/DistrictBoundaries), 2025-26 | Borders, names and grades of school districts, made simpler by at most 5 m | US government, public domain. [Credit asked for](https://nces.ed.gov/help/) |
| School zones, each listed [below](#school-zones) | Which school an address belongs to, made simpler by at most 5 m | As named there |
| [NCES Private School Survey](https://nces.ed.gov/surveys/pss/pssdata.asp), 2023-24 | Private schools that answered it. Religion is never read, and schools in a private home are left out | same |
| [NYC Open Data](https://opendata.cityofnewyork.us) | Sales, tax lots, trees, school results in New York | NYC Open Data terms of use |
| [State of Connecticut](https://data.ct.gov/d/5mzw-sjtu) | Homes sold in Connecticut | Public domain |
| Tax records of homes, each listed [below](#tax-records-of-homes) | Size, rooms, year built and walls of homes, on the home card. No names | As named there |
| Zillow Research | Typical home values and rents by zip | Free with credit |
| [Mapillary](https://www.mapillary.com) | Street lights, poles, signals, bins, hydrants and some signs, found in street photos. Two test areas. No photos are kept | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/): credit with their name and a link, share under the same licence. Kept in `objects.json.gz`, a file of its own |
| [National Weather Service](https://www.weather.gov/documentation/services-web-api) | The weather there now: the newest report of an airport close by, else the hourly forecast. Asked by our own Worker for a grid of 0.1 degree, so they do not learn who looks where. Kept 15 minutes, and nowhere else | US government, public domain. Name them as the source, and never so that it looks as if they made or approve of our picture |
| [Urban Congestion Report](https://ops.fhwa.dot.gov/perf_measurement/ucr/), Federal Highway Administration | How much longer a trip by car takes in the rush hour, for 55 metro areas. July to September 2026, two numbers each | US government |
| Three.js | Drawing | MIT |

Public tax records can include people's names. Never download, store or show them.

## Tax records of homes

Each file `facts/<county>` carries its source, date and terms. The card shows them under Sources. Changed by us: matched to buildings, and only the few values we show. More in [docs/home-facts.md](docs/home-facts.md).

| Place | Credit | Terms |
|---|---|---|
| [Connecticut](https://www.arcgis.com/home/item.html?id=82a733423a244c43a9d4bf552954cea9) | State of Connecticut, Office of Policy and Management, GIS Office | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) |
| [Maryland](https://opendata.maryland.gov/d/ed4q-f8tm) | Maryland SDAT and Maryland Department of Planning. Outlines of the land: State of Maryland, MD iMAP, Maryland Department of Planning and SDAT | Public domain. [The outlines](https://www.arcgis.com/home/item.html?id=b33e5f03d50844b8819a4046ecfe0d97): "can be freely distributed as long as the metadata entry is not modified or deleted. Any data derived from the Data must acknowledge the State of Maryland" |
| [Los Angeles County, California](https://www.arcgis.com/home/item.html?id=3e17b755529b4a36bd21e9ab90dfd794) | County of Los Angeles, Office of the Assessor. 2026. LA County Parcels (Public) [dataset]. County of Los Angeles, California, Enterprise GIS Repository. Accessed January 2, 2027. https://www.arcgis.com/home/item.html?id=3e17b755529b4a36bd21e9ab90dfd794 | [Its own](https://egis-lacounty.hub.arcgis.com/pages/terms-of-use): "you are granted a license to copy, publish, distribute and/or transmit the Data, to adapt the Data and to exploit the Data for commercial and/or personal use." Not in a way that suggests the county approves |
| [Utah](https://gis.utah.gov/products/sgid/cadastre/parcels/) | State of Utah, SGID, and the county assessors | [CC BY](https://creativecommons.org/licenses/by/4.0/) |
| [Florida](https://www.arcgis.com/home/item.html?id=efa909d6b1c841d298b0a649e7f71cf2) | Florida Department of Revenue and the county property appraisers, tax roll | [Its own](https://floridarevenue.com/property/Pages/DataPortal_RequestAssessmentRollGISData.aspx): "There are no restrictions on the use of tax rolls or public records unless specified here: Ch. 119, F.S." |
| [New Jersey](https://www.arcgis.com/home/item.html?id=533599bbfbaa4748bf39faf1375a8a9c) | NJ Office of Information Technology, Office of GIS (NJOGIS), and Division of Taxation | [Its own](https://www.nj.gov/nj/legal.shtml): "anyone may view, copy or distribute State information found here without obligation to the State." Credit to NJOGIS is requested |
| [Twin Cities, Minnesota](https://www.arcgis.com/home/item.html?id=136b28bd0d874076b702ca55b9aafffc) | Metropolitan Council and the seven counties of the Twin Cities | [Public domain](https://www.arcgis.com/home/item.html?id=136b28bd0d874076b702ca55b9aafffc) |
| [Portland, Oregon](https://www.arcgis.com/home/item.html?id=b3cabe5845ec47eab61c54e0c631313c) | Regional Land Information System data are a product of Metro and made publicly available according to the license agreement found in https://rlisdiscovery.oregonmetro.gov/pages/open-database-license. | [Its own](https://rlisdiscovery.oregonmetro.gov/pages/open-database-license): "Copy, publish, distribute, and share the Data", with this credit line. **Its data is passed on under the same licence**, and nobody may add restrictions |
| [Allegheny County, Pennsylvania](https://data.wprdc.org/dataset/property-assessments) | Allegheny County Office of Property Assessments, through the Western Pennsylvania Regional Data Center | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) |
| [San Francisco, California](https://data.sfgov.org/d/wv5m-vpq2) | City and County of San Francisco, Assessor-Recorder | [PDDL](https://opendatacommons.org/licenses/pddl/1-0/) |
| [Napa County, California](https://www.arcgis.com/home/item.html?id=eef5363332e04774a6f52dfd40a04062) | County of Napa, Assessor and Information Technology Services | [PDDL](https://opendatacommons.org/licenses/pddl/1-0/) |
| [Denver, Colorado](https://data.colorado.gov/d/tsdg-z9uy) | City and County of Denver, Assessment Division, through the Colorado Information Marketplace | [Public domain](https://data.colorado.gov/d/tsdg-z9uy) in the state's catalogue. The city's own page gives only a disclaimer |
| [San Antonio and Bexar County, Texas](https://www.arcgis.com/home/item.html?id=72ec3aacab004c819e029669ff660c25) | Bexar Appraisal District, through the City of San Antonio | [Its own](https://www.arcgis.com/home/item.html?id=72ec3aacab004c819e029669ff660c25): "No restrictions on use or distribution" |
| [Cleveland, Ohio](https://www.arcgis.com/home/item.html?id=44bd466d14ce4d90bc0671c524bf16c2) | City of Cleveland, Property Insights, from Cuyahoga County records | [ODbL](https://opendatacommons.org/licenses/odbl/1-0/): its data is passed on under the same licence |
| [Worcester, Massachusetts](https://www.arcgis.com/home/item.html?id=14aa69447036464ab7301d57616a32de) | City of Worcester, Massachusetts, GIS | [Its own](https://www.arcgis.com/home/item.html?id=14aa69447036464ab7301d57616a32de): "The data can be freely distributed as long as the metadata entry is not modified or deleted" |
| [Boston, Massachusetts](https://www.arcgis.com/home/item.html?id=6eba49acf1f64d188db0d361ced27d99) | City of Boston, Assessing Department and Planning Department | [PDDL](https://opendatacommons.org/licenses/pddl/1-0/), the records of 2021 |
| [Sonoma County, California](https://www.arcgis.com/home/item.html?id=4b231e8ffbac47abb9a78296e550ffa1) | County of Sonoma, Clerk-Recorder-Assessor | [CC BY-SA](https://creativecommons.org/licenses/by-sa/3.0/us/): its data is passed on under the same licence |

## School zones

Each file `zones/<county>` carries its source, school year and terms. The card shows them, and the credit of the map names the publisher as soon as its file is in use. Changed by us: borders made simpler by at most 5 m, and schools matched to the list of NCES. More in [docs/school-zones.md](docs/school-zones.md).

| Place | Credit | Terms |
|---|---|---|
| [Minnesota](https://gisdata.mn.gov/dataset/bdry-school-attendance-areas), 2025-26 | Minnesota Department of Education | [Its own](https://gisdata.mn.gov/dataset/bdry-school-attendance-areas): anyone may use them "for any purpose" |
| [New York City](https://data.cityofnewyork.us/d/cmjf-yawu), 2024-25 | New York City Department of Education | [NYC Administrative Code 23-502](https://nycadmincode.readthedocs.io/t23/c05/index.html): "without any registration requirement, license requirement or restrictions on their use" |
| [Chicago](https://data.cityofchicago.org/d/mrgk-aswi), 2026-27 | Chicago Public Schools, City of Chicago. This site provides applications using data that has been modified for use from its original source, www.cityofchicago.org, the official website of the City of Chicago. The City of Chicago makes no claims as to the content, accuracy, timeliness, or completeness of any of the data provided at this site. The data provided at this site is subject to change at any time. It is understood that the data provided at this site is being used at one’s own risk. | [Its own](https://www.chicago.gov/city/en/narr/foia/data_disclaimer.html): applications are allowed with this disclaimer. The city may ask to stop |
| [Hawaii](https://www.arcgis.com/home/item.html?id=98b51f24a518451f9b8b981e22ed2470), 2024-25 | Hawaii State Department of Education, Hawaii Statewide GIS Program | Public domain |
| [Washington, DC](https://www.arcgis.com/home/item.html?id=dddddabc2ae24acc82f756c76b81d2ec), 2024-25 | District of Columbia Public Schools, DC GIS | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| [Roanoke County, Virginia](https://www.arcgis.com/home/item.html?id=6fdf4aded7244ac6b4e9fa0936b69979), 2026-27 | County of Roanoke, Virginia | [CC BY](https://creativecommons.org/licenses/by/4.0/) |
