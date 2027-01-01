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
| [NCES Private School Survey](https://nces.ed.gov/surveys/pss/pssdata.asp), 2023-24 | Private schools that answered it. Religion is never read, and schools in a private home are left out | same |
| [NYC Open Data](https://opendata.cityofnewyork.us) | Sales, tax lots, trees, school results in New York | City law: public data sets come "without any registration requirement, license requirement or restrictions on their use" ([§ 23-502](https://nycadmincode.readthedocs.io/t23/c05/index.html)) |
| [State of Connecticut](https://data.ct.gov/d/5mzw-sjtu) | Homes sold in Connecticut | Public domain |
| [Illinois Department of Revenue](https://illinois-edp.data.socrata.com/d/it54-y4c6), real estate transfer declarations | Homes sold in Illinois. Never the names in it | Public domain |
| [Maryland SDAT and Department of Planning](https://opendata.maryland.gov/d/ed4q-f8tm) | Homes sold in Maryland | Public domain |
| [City and County of Denver](https://data.colorado.gov/d/tsdg-z9uy), by way of the State of Colorado | Homes sold in Denver | Public domain |
| [Florida Department of Revenue](https://floridarevenue.com/property/Pages/DataPortal_RequestAssessmentRollGISData.aspx) and county property appraisers | Homes sold in Florida | "There are no restrictions on the use of tax rolls or public records unless specified here: Ch. 119, F.S." |
| [New Jersey Office of GIS](https://www.arcgis.com/home/item.html?id=533599bbfbaa4748bf39faf1375a8a9c) and Division of Taxation | Homes sold in New Jersey | [State of New Jersey](https://www.nj.gov/nj/legal.shtml): "anyone may view, copy or distribute State information found here without obligation to the State". Credit to NJOGIS requested |
| [Metropolitan Council](https://www.arcgis.com/home/item.html?id=9c1267487c5e48c287262c21665d0389) and the seven metro counties | Homes sold around Minneapolis and St. Paul | "Public domain under the Minnesota Government Data Practices Act" |
| [Oregon Metro RLIS](https://www.arcgis.com/home/item.html?id=b3cabe5845ec47eab61c54e0c631313c) | Homes sold around Portland | Regional Land Information System data are a product of Metro and made publicly available according to the [license agreement](https://rlisdiscovery.oregonmetro.gov/pages/open-database-license). Shared on under the same terms, in files of its own. Metro may end the licence |
| [Allegheny County](https://data.wprdc.org/dataset/real-estate-sales), by way of the Western Pennsylvania Regional Data Center | Homes sold around Pittsburgh | CC0 |
| [District of Columbia](https://www.arcgis.com/home/item.html?id=ee35b5aa5ca643679fb37c141c532a92), Office of Tax and Revenue | Homes sold in Washington | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Changed: only homes, newest sale of each |
| [Pitkin County](https://www.arcgis.com/home/item.html?id=61a4e9c245214fe9aea167cae4fdd943) and City of Aspen GIS | Homes sold around Aspen | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Changed: only homes, newest sale of each |
| [City of Cleveland](https://www.arcgis.com/home/item.html?id=44bd466d14ce4d90bc0671c524bf16c2), Property Insights | Homes sold in Cleveland | [ODbL](https://opendatacommons.org/licenses/odbl/): credit, and share under the same licence. In a file of its own |
| [City of Worcester](https://www.arcgis.com/home/item.html?id=14aa69447036464ab7301d57616a32de) | Homes sold in Worcester | "The data can be freely distributed as long as the metadata entry is not modified or deleted", with credit to the city |
| [Ottawa County, Michigan](https://www.arcgis.com/home/item.html?id=d0d8cad4b70f40119c8f8773c8c5400b) | Homes sold there | Data provided by Ottawa County, Michigan (Geospatial Insights & Solutions). Changed: only homes, newest sale of each. The day it was fetched is in the file |
| [National Address Database](https://www.transportation.gov/gis/national-address-database), US Department of Transportation | Where a sale is, when its source gives only an address | US government, "available for re-use without limitation or restriction" |
| Zillow Research | Typical home values and rents by zip | Free with credit |
| [Mapillary](https://www.mapillary.com) | Street lights, poles, signals, bins, hydrants and some signs, found in street photos. Two test areas. No photos are kept | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/): credit with their name and a link, share under the same licence. Kept in `objects.json.gz`, a file of its own |
| Three.js | Drawing | MIT |

Public tax records can include people's names. Never download, store or show them.
