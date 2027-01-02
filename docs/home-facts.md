# Facts about homes: size, rooms, year built, walls, lot, value for tax

Part of [issue 16](https://github.com/cityhop-org/cityhop/issues/16). Tax offices write down how large each home is, how many bedrooms it has and when it was built. Some let anyone reuse that. This page says which, and how the facts get to the right building. The files are described in [tile-format.md](tile-format.md).

Everything about sources was read on 1 January 2027, from the publishers' own pages and servers. It is our reading, not legal advice.

## How it works

```mermaid
flowchart LR
  A["Settings file<br/>sources/homes/connecticut.json"] --> B["Ask for the licence<br/>stop if it changed"] --> C["Fetch<br/>only the named columns"] --> D["Match to a building<br/>or leave out"] --> E["facts/&lt;county&gt;.facts.pack<br/>one piece per 512 m square"]
```

    make facts SOURCE=connecticut COUNTY=09110     # one county
    make facts SOURCE=connecticut                  # all of them

**No people.** The same tables hold owners and their mailing addresses. A settings file names every column it wants, and `pipeline/facts.py` refuses one that looks like a person. Where a source only offers whole files with names in them, we do not take it.

**A match must be certain.** A wrong number of bedrooms is worse than none.

| The source gives | A record belongs to a building when |
|---|---|
| The outline of the land | the building's middle and at least 80% of its corners are on that land (pulled in by 30%, since two maps are often a metre apart), no other land lies on top, and no second building there is more than 60% as large |
| Only a point | the point is inside the building. Beside it is not enough |

In both cases the recorded size must fit the building: not more than all its floors and a cellar, not less than a quarter of its outline. A row of townhouses counts only when each of its homes has a record of its own. Flats in one building keep only what is the same for all of them, mostly the year.

**How often is it wrong?** Salt Lake County, Utah also publishes a point for each address, often on the house itself. We looked at buildings that have such a point inside and compared its house number with the one in the tax record (*measured*):

| Rule | Buildings compared | Another number |
|---|---|---|
| The outline of the land | 248,273 | 0.15% |
| A point, here the middle of the land, as if that were all we had | 215,316 | 0.44% |

Some of these are right after all: a house on a corner can have two numbers. It is one county, and nobody has compared the results with homes on the street.

**Could points do more?** Also taking the nearest building, when the next one is three times as far, would add about 20 in 100 homes in Connecticut. But 1.3 to 1.6% of those would be wrong, so we don't.

## What we have

Seventeen sources can be read. Between them they cover 67 million people:

| Source | People | Licence, in the publisher's words | Facts | Position | Last change |
|---|---|---|---|---|---|
| [Florida](https://www.arcgis.com/home/item.html?id=efa909d6b1c841d298b0a649e7f71cf2) | 23.4 million | [the state](https://floridarevenue.com/property/Pages/DataPortal_RequestAssessmentRollGISData.aspx): "There are no restrictions on the use of tax rolls or public records unless specified here: Ch. 119, F.S." | year, size | outline | 2026 |
| [Los Angeles County, CA](https://www.arcgis.com/home/item.html?id=3e17b755529b4a36bd21e9ab90dfd794) | 9.8 million | [its own](https://egis-lacounty.hub.arcgis.com/pages/terms-of-use): "you are granted a license to copy, publish, distribute and/or transmit the Data, to adapt the Data and to exploit the Data for commercial and/or personal use" | year, size, beds, baths | outline | 2026-12-23 |
| [New Jersey](https://www.arcgis.com/home/item.html?id=533599bbfbaa4748bf39faf1375a8a9c) | 9.5 million | [the state](https://www.nj.gov/nj/legal.shtml): "anyone may view, copy or distribute State information found here without obligation to the State" | year | outline | 2026-08-18 |
| [Maryland](https://opendata.maryland.gov/d/ed4q-f8tm) | 6.3 million | "Public Domain" | year, size, storeys, walls | outline, from [a second table](https://www.arcgis.com/home/item.html?id=b33e5f03d50844b8819a4046ecfe0d97) that "can be freely distributed as long as the metadata entry is not modified or deleted" | 2026-12-04 |
| [Connecticut](https://www.arcgis.com/home/item.html?id=82a733423a244c43a9d4bf552954cea9) | 3.7 million | "CC0" | year, size, beds, baths | outline | 2026-11-12 |
| [Twin Cities, MN](https://www.arcgis.com/home/item.html?id=136b28bd0d874076b702ca55b9aafffc), seven counties | 3.2 million | "This dataset is public domain under the Minnesota Government Data Practices Act" | year, size | outline | 2026 |
| [Utah](https://gis.utah.gov/products/sgid/cadastre/parcels/), 24 of 29 counties | 3.0 million | "licensed under a Creative Commons Attribution 4.0 International License" | year, size, storeys | outline | 2026-11-18 |
| [San Antonio and Bexar County, TX](https://www.arcgis.com/home/item.html?id=72ec3aacab004c819e029669ff660c25) | 2.1 million | "No restrictions on use or distribution" | size | outline | 2026-12-28 |
| [Portland, OR](https://www.arcgis.com/home/item.html?id=b3cabe5845ec47eab61c54e0c631313c), three counties | 1.8 million | [its own](https://rlisdiscovery.oregonmetro.gov/pages/open-database-license): "Copy, publish, distribute, and share the Data", with its credit line, and the same licence when passed on | year, size | outline | 2026-11-05 |
| [Allegheny County, PA](https://data.wprdc.org/dataset/property-assessments) (Pittsburgh) | 1.2 million | "Creative Commons CCZero" | year, size, beds, baths, storeys, walls | point | 2027-01-01 |
| [San Francisco, CA](https://data.sfgov.org/d/wv5m-vpq2) | 0.8 million | "Open Data Commons Public Domain Dedication and License" | year, size, beds (41%), baths, storeys | outline | 2025 |
| [Denver, CO](https://data.colorado.gov/d/tsdg-z9uy) | 0.7 million | "Public Domain" in the state's catalogue. [The city's own page](https://www.arcgis.com/home/item.html?id=7c53bd0894134e80ae1e478c0789bf49) gives only a disclaimer | year, size | outline | 2027-01-01 |
| [Boston, MA](https://www.arcgis.com/home/item.html?id=6eba49acf1f64d188db0d361ced27d99) | 0.7 million | "Open Data Commons Public Domain Dedication and License (PDDL)" | year, size, beds, baths, storeys, walls | outline | 2021 |
| [Sonoma County, CA](https://www.arcgis.com/home/item.html?id=4b231e8ffbac47abb9a78296e550ffa1) | 0.5 million | "Attribution-ShareAlike 3.0 United States (CC BY-SA 3.0 US)" | year, size, beds, baths, storeys | outline | 2026 |
| [Cleveland, OH](https://www.arcgis.com/home/item.html?id=44bd466d14ce4d90bc0671c524bf16c2) | 0.4 million | "Open Data Commons Open Database License (ODbL)". Called a public draft | year, size, storeys | outline | 2026-12-27 |
| [Worcester, MA](https://www.arcgis.com/home/item.html?id=14aa69447036464ab7301d57616a32de) | 0.2 million | "can be freely distributed as long as the metadata entry is not modified or deleted" | year, size, storeys | outline | 2026-12-28 |
| [Napa County, CA](https://www.arcgis.com/home/item.html?id=eef5363332e04774a6f52dfd40a04062) | 0.1 million | "made available under the Public Domain Dedication and License" | year, size, beds, baths (46%), storeys (33%) | outline | 2027-01-01 |

Made so far, on 2 January 2027, for 44 million people:

| Source | Counties | People | Homes in the records | Matched | Buildings | Houses on our map with a fact | Files |
|---|---|---|---|---|---|---|---|
| Los Angeles County, CA | 1 of 1 | 9.8 million | 1,920,997 | 84% | 1,482,407 | 63% | 19.4 MB |
| New Jersey | 21 of 21 | 9.5 million | 2,490,983 | 27% | 673,916 | 66% | 8.3 MB |
| Maryland | 24 of 24 | 6.3 million | 1,943,040 | 59% | 1,092,121 | 70% | 16.3 MB |
| Connecticut | 9 of 9 | 3.7 million | 1,082,794 | 82% | 878,362 | 69% | 15.5 MB |
| Twin Cities, MN | 7 of 7 | 3.2 million | 947,841 | 49% | 460,249 | 67% | 5.8 MB |
| Utah | 24 of 24 | 3.1 million | 947,812 | 63% | 597,152 | 69% | 8.2 MB |
| San Antonio and Bexar County, TX | 1 of 1 | 2.1 million | 601,629 | 47% | 280,604 | 84% | 3.3 MB |
| Portland, OR | 3 of 3 | 1.8 million | 505,912 | 81% | 409,004 | 66% | 5.3 MB |
| Allegheny County, PA | 1 of 1 | 1.2 million | 443,972 | 36% | 151,062 | 31% | 2.8 MB |
| San Francisco, CA | 1 of 1 | 0.8 million | 182,729 | 74% | 105,361 | 72% | 1.3 MB |
| Denver, CO | 1 of 1 | 0.7 million | 205,945 | 70% | 122,268 | 63% | 1.4 MB |
| Boston, MA | 1 of 1 | 0.7 million | 128,348 | 77% | 62,371 | 58% | 0.9 MB |
| Sonoma County, CA | 1 of 1 | 0.5 million | 118,982 | 81% | 96,712 | 45% | 1.6 MB |
| Cleveland, OH | 1 of 1 | 0.4 million | 105,067 | 31% | 32,316 | 24% | 0.4 MB |
| Florida | 1 of 67 | 0.3 million | 88,912 | 18% | 16,147 | 65% | 0.2 MB |
| Worcester, MA | 1 of 1 | 0.2 million | 39,102 | 83% | 30,420 | 10% | 0.4 MB |
| Napa County, CA | 1 of 1 | 0.1 million | 36,405 | 50% | 18,128 | 62% | 0.3 MB |

Making a county goes on where it stopped. Florida's server is slow, one county takes up to an hour, so its others are made by night. "Houses on our map" counts every building we draw as a house, garages from 40 m² up too, and for Cleveland, Boston and Worcester those of the whole county. A square is mostly under 4 KB and at most 12 KB, the index of a county 1 to 150 KB.

"Matched" is the share of homes in the records that ended up on a building. Of the rest, many have no building on OpenStreetMap: there are 89,000 homes in the records of Leon County, and 33,000 buildings on its map. For others the match was not certain.

Good to know:

- **Size is not counted the same everywhere.** Utah's has no note on what it includes. Show the source beside it.
- **Walls** come from Maryland, Allegheny County and Boston only. Utah has a column with codes such as `So` and `Br`, but no key to them, so it is not used.
- **Maryland's records have only a point,** in the middle of the land. Since January 2027 they get the outline of the land from a second table of the state, joined by account number. Flats whose building is listed once keep the point.
- **Allegheny County has only points.** With deep gardens those are seldom in the house. Its outlines have no clear terms, see below.
- **Some offices list sheds as buildings.** Davis County, Utah has a row for each. Of several rows with one address the house is the one that is far larger than the rest; where none is, the home is left out. So is a record under 400 square feet, because its year is that of the shed. Weber County, Utah is not used: nearly all its sizes are of sheds.
- **A number of homes is only shown where the source counts homes.** Utah's column counts buildings, so it is not used.
- **San Antonio and Bexar County give the size only,** no year.
- **OpenStreetMap is thin in places.** In Bexar County, TX, Cleveland and Leon County, FL more than half of the homes have no building on our map yet.

## Lot, value for tax and tax

Counted on 2 January 2027 from the publishers' own lists of columns ([#218](https://github.com/cityhop-org/cityhop/issues/218)). "Value" is what the office works the property tax out from. It is never an asking price, and what it means differs from place to place, so each source has a `note` that the card shows with it.

| Source | Counties | Lot | Value for tax, and what the publisher says it is | Its year | Tax of a year | Bedrooms, bathrooms |
|---|---|---|---|---|---|---|
| Florida | 67, made: 1 | the outline of the land. Also a column, `LND_SQFOOT` | `JV`, the "just value", which is the market value. Tax may be on less | `ASMNT_YR` | no | no |
| Los Angeles County, CA | 1 | the outline of the land | land and house of the tax roll, by California's rule (below) | `Roll_Year` | no | yes |
| New Jersey | 21 | `CALC_ACRE`, "size of the parcel in acres" | `NET_VALUE`, land and house as the town assessed them, less small exemptions. Each town has its own level | 2024 (below) | `LAST_YR_TX`, "net amount of tax", 2024 | no |
| Maryland | 24 | `LANDAREA`, with its unit. Baltimore City leaves it empty for most homes, so there it is the outline | land and improvements of the current cycle: the market value, looked at every three years | the month it was assessed | no | no |
| Connecticut | 9 | the outline. `Land_Acres` holds whole acres only | `Assessed_Total`, 70% of the market value at the town's last revaluation | the year the town handed it in. `Valuation_Year` has years that are still to come, so it is not used | no | yes |
| Twin Cities, MN | 7 | `ACRES_POLY`, "the calculated acreage of the parcel polygon" | `EMV_TOTAL`, "the combined estimated market value of the land and building(s)" | `MKT_YEAR`. Carver and Hennepin leave it empty | `TOTAL_TAX`, "paid or due to be paid", with `TAX_YEAR`. Not in Carver and Hennepin. Dakota, Scott and Washington have only 2027, which may still be a proposal, so it is left out | no |
| Utah | 24 | `PARCEL_ACRES` | `TOTAL_MKT_VALUE`, the market value. Tax may be on a part of it | the day of the county's copy, 2024 to 2026. The roll of a year is ready on 22 May | no | no |
| San Antonio and Bexar County, TX | 1 | `LandSqft` | none in this table | | no | no |
| Portland, OR | 3 | `GIS_ACRES`, "calculated from the feature polygon" | `ASSESSVAL`, "the value used to calculate tax". Often far below `TOTALVAL`, the market value | 2026: "certified tax roll data for the coming year is included in the November update" | no | no |
| Allegheny County, PA | 1 | `LOTAREA`, "total square footage of land" | `LOCALTOTAL`, "for schools and municipalities", at the prices of 2012 | `TAXYEAR` | no | yes |
| San Francisco, CA | 1 | `lot_area`, "square footage of lot" | assessed land and improvements, by California's rule | `closed_roll_year`, 2025 for 2025-26 | no | yes |
| Denver, CO | 1 | `land_area` | there are three, and **no year** with any of them: left out | | no | no |
| Boston, MA | 1 | `LAND_SF` | `TOTAL_VALUE`, "as of 1/1/20" | 2021, as the table is called | `GROSS_TAX`, 2021 | yes |
| Sonoma County, CA | 1 | `LandSizeSqft` | `Value601TotalLI`, by California's rule | `Value601RollYear` | no | yes |
| Cleveland, OH | 1 | `parcel_lot_size` | there are six, without a description, and the years beside them do not agree (this one 2026, the last one 2024): left out | | `net_tax_total`, left out for the same reason | no |
| Worcester, MA | 1 | `Lot_Size`, in acres | `Total_Value` | `Fiscal_Year`, 2027 | no | no, only all rooms together |
| Napa County, CA | 1 | `Acres`, "legal stated acreage" | `TotalLandImprValue`, by California's rule | "current tax year": 2026 until 30 June 2027 | no | yes |

- **California's rule:** a home is valued at the market value when it changes owners or is built, and that mostly rises by at most 2% a year. Equal houses can have very different values.
- **New Jersey's year.** The publisher joined "the MOD-IV data for the 2024 tax year". We checked it: in four towns the tax divided by the value is exactly the state's [general tax rate of 2024](https://www.nj.gov/treasury/taxation/lpt/taxrate.shtml), and not that of 2023 or 2025.
- **Bedrooms and bathrooms** are in no source that we did not use for them already: 15 counties.
- **A lot must fit.** One that is less than half or more than twice the outline of its land is left out, and so is one smaller than the house. Lots are rounded to three digits, values to $1,000.
- **Measured lots.** Where the lot comes from the outline, the card says so under More.
- **Too old or too new.** Money of a year before 2021 is left out, and so is the tax of a year that had not ended at the download. What is more than three years back says "Old number" on the card: now that is Boston.
- Money without a year is left out by `pipeline/facts.py`. Years set by hand have an end (`until`), so that a later download does not get the year of this one.

**What the card says about the value.** Each sentence says no more than an official page does, read on 3 January 2027. A source for which no such page is found gets "Set for property tax. Not an asking price.":

| Place | On the card | Who says so |
|---|---|---|
| California: Los Angeles, San Francisco, Sonoma, Napa | In California this starts at the market value when a home changes owners or is built, and then mostly rises by at most 2% a year. | State Board of Equalization, [publication 29](https://www.boe.ca.gov/proptaxes/pdf/pub29.pdf): reassessed "only upon a change in ownership or completion of new construction", and it "generally limits annual increases in the base year value of real property to no more than 2 percent" |
| Portland | In Oregon this mostly rises by at most 3% a year, and it can be below the market value. | Oregon Department of Revenue: the maximum assessed value ["can't increase by more than 3 percent each year unless there are changes to the property"](https://www.oregon.gov/dor/programs/property/pages/personal-property.aspx), and the assessed value is ["the lesser of"](https://www.oregon.gov/dor/forms/FormsPubs/how-to-appeal-your-property-value_303-668.pdf) that and the market value |
| Connecticut | As the town had it that year. In Connecticut homes are assessed at 70% of their market value. | Connecticut General Assembly, [Office of Legislative Research](https://www.cga.ct.gov/2014/rpt/2014-R-0280.htm): "Taxable property is assessed at 70% of its fair market value". The year is that of the collection, by the publisher of the data |
| Maryland | The market value as the state assessed it, which it does every three years. | Maryland Department of Legislative Services, [guide to the property tax](https://dls.maryland.gov/pubs/prod/InterGovMatters/LocFinTaxRte/Guide-to-the-Property-Tax-Structure-in-Maryland.pdf): "valued and assessed once every three years", and "the assessor determines the current 'full market value'" |
| New Jersey | Set by the town. It can differ from the market value where the town does not adjust it each year. | New Jersey Division of Taxation, [guide to tax appeals](https://www.nj.gov/treasury/taxation/pdf/lpt/ptappeal.pdf): "If assessments are not adjusted annually, a deviation from 100% of true market value occurs" |
| Utah | The market value in the county's records. A home somebody lives in all year may be taxed on 55% of it. | [Kane County, Utah](https://kane.utah.gov/160/Primary-Residential-Exemption-Informatio): homes "occupied full-time by the owner or a tenant may be eligible", and such a one is "taxed based on the remaining 55% of market value" |
| Twin Cities | The county's estimate of the market value. | [Minnesota's standard for parcels](https://mn.gov/mngeo/assets/MN_GAC_Parcel_Data_Standard_V1.1.3_tcm1235-753537.pdf): "the combined estimated market value of the land and building(s)". The state on [estimated market value](https://www.revenue.state.mn.us/estimated-market-value) |
| Pittsburgh | Built on values of 2012, and often not the same as the market value. | Allegheny County's [guide to its data](https://data.wprdc.org/dataset/2b3df818-601e-4f06-b150-643557229491/resource/cc4bafd2-25b6-41d7-83aa-d16bc211b020/download/alleghenycountypropertyassessmentdatauserguide-4.pdf): "often not the same as the Market Value", "current base year is 2012" |
| Boston | The market value on January 1, 2020, as the city found it. | City of Boston, [assessing calendar of 2021](https://www.boston.gov/sites/default/files/file/2020/12/FY%202021%20Assessing%20Calendar.pdf): "its full market value as of January 1st preceding the start of the fiscal year" |
| Worcester | The market value on the January 1 before that tax year began, as the city found it. | City of Worcester: the assessor's job is ["to determine the market value of every parcel of property in the City as of January 1"](https://www.worcesterma.gov/finance/taxes-assessments/valuation-determination), and [for 2027](https://www.worcesterma.gov/finance/document-center/commercial-industrial-expense-form.pdf) that is January 1, 2026 |
| Florida, not on the card yet | The county's just value. A homestead may be taxed on less. | Florida Department of Revenue, [PT-112](https://floridarevenue.com/property/Documents/pt112.pdf): for homesteads, "the assessed value will never be more than the just value" and rises by at most 3% |

How many buildings of the files of 2 January 2027 got what. One of the 99 files, Rich County, Utah, has no home in it:

| Source | Counties | Buildings | Lot | Value for tax | Tax | KB per county, before and after |
|---|---|---|---|---|---|---|
| Los Angeles County, CA | 1 | 1,482,407 | 1,471,903 | 1,469,033 | - | 19,379 to 26,291 |
| New Jersey | 21 | 673,916 | 617,537 | 673,587 | 673,474 | 393 to 621 |
| Maryland | 24 | 1,092,115 | 1,076,489 | 1,088,418 | - | 678 to 898 |
| Connecticut | 9 | 878,362 | 876,664 | 876,664 | - | 1,717 to 2,225 |
| Twin Cities, MN | 7 | 460,935 | 458,625 | 241,463 | 241,043 | 823 to 1,099 |
| Utah | 24 | 597,152 | 591,293 | 596,924 | - | 341 to 438 |
| San Antonio and Bexar County, TX | 1 | 280,595 | 280,315 | - | - | 3,296 to 3,767 |
| Portland, OR | 3 | 408,991 | 408,988 | 408,336 | - | 1,772 to 2,263 |
| Allegheny County, PA | 1 | 151,062 | 148,895 | 148,669 | - | 2,780 to 3,423 |
| San Francisco, CA | 1 | 105,361 | 99,415 | 99,549 | - | 1,306 to 1,676 |
| Denver, CO | 1 | 122,268 | 121,451 | - | - | 1,391 to 1,561 |
| Boston, MA | 1 | 62,371 | 54,415 | 54,429 | 54,429 | 863 to 1,263 |
| Sonoma County, CA | 1 | 96,712 | 89,219 | 96,666 | - | 1,583 to 2,026 |
| Cleveland, OH | 1 | 32,316 | 32,143 | - | - | 429 to 478 |
| Florida | 1 | 16,147 | 16,135 | - | - | 242 to 278 |
| Worcester, MA | 1 | 30,420 | 30,117 | 30,177 | - | 420 to 543 |
| Napa County, CA | 1 | 18,128 | 16,354 | 18,121 | - | 318 to 403 |
| **All** | 99 | 6,509,258 | 6,389,958 | 5,802,036 | 968,946 | 922 to 1,225 |

Denver, Cleveland, Bexar County and two counties of the Twin Cities get only the lot. So does Leon County, Florida: its server is slow, and the value comes with the next download.

## How the card shows it

`web/src/home-facts.ts` finds the record and `web/src/home-words.ts` makes the line:

> House · Built 1956 · 3 bed · 1.5 bath · 1,556 sq ft · 6,210 sq ft lot · More

A click on More (`web/src/more-part.ts`) opens what has no room in two lines:

> 2 stories
> Value for property tax, 2026: $412K. Not an asking price.
> The county's estimate of the market value.
> Property tax, 2025: $5,120.

| In the file | On the card |
|---|---|
| a value is 0, or its list is missing | nothing. No "0 bed", no "unknown" |
| `lot` | square feet, and acres from half an acre up |
| `worth`, `tax` | only with their year, and only behind More. Without them there is no More, and the stories stay in the line |
| `homes` is 2 or more, with an address | "Building with 3 homes · Built 1924 · 7 bed in all · 3,200 sq ft in all" |
| `homes` is 2 or more, without an address | "Building with 120 homes · Built 2005". Size and rooms of a flat are not known |
| `address` | the title. Where records are matched by a point only, it is used when its number is the one we had, and else "About" and our own estimate stay |
| `source` | under Sources: the office, the date of the data and the terms |
| two records in one building | nothing: nobody knows which one is meant |

Nothing is asked for before a card opens. Then it is the index of the county, up to 150 KB and kept after that, and the piece of one square, mostly under 4 KB. Where a county has such a file, the line of facts has room for two lines from the start, so the card does not grow when the words come. Saved homes keep the facts too, and compare them.

Walls and stories can later also make the drawn house look right ([#98](https://github.com/cityhop-org/cityhop/issues/98)). That is another step, since those are needed before anybody clicks.

## Putting them online

    uv run python -m pipeline.facts upload     # needs the key, see storage.md
    make coverage FACTS=facts SOLD=<folder>    # then the window about sources

It only adds `facts` to the list of each county and never touches the maps. A source with `"upload": false` in its settings stays on this computer. A file that does not say whose data it is and under which terms is refused.

The four sources with terms of their own, Los Angeles County, Florida, New Jersey and Portland, may be used: the owner agreed on 2 January 2027, always with full credit. Their exact credit lines are in [DATA.md](../DATA.md). Metro's data for Portland may only be passed on under its own licence, so each county of it is a file of its own that names that licence.

## Clear licence, not read yet

| Source | People | In the publisher's words | Facts | Why not yet |
|---|---|---|---|---|
| [Texas, TxGIO land parcels](https://geographic.texas.gov/stratmap/land-parcels.html) | 31.3 million | "Creative Commons Zero v1.0 Universal" in [its catalogue](https://api.tnris.org/api/v1/collections/?search=land%20parcels) | year, in the counties that send it | the map server does not answer questions, and the files for download hold owners' names. Ask for one without |
| [New York City, PLUTO](https://data.cityofnewyork.us/d/64uk-42ks) | 8.5 million | city law: open data comes ["without any registration requirement, license requirement or restrictions on their use"](https://nycadmincode.readthedocs.io/t23/c05/index.html) | year, size, floors, point | the page has New York's building years already, in a format of its own. Size would be new |
| [District of Columbia](https://opendata.dc.gov) | 0.7 million | "licensed under a Creative Commons Attribution 4.0 International License" | year, size, beds, baths, storeys, walls | the table of houses was empty that day. Needs a second table for the position |
| [Clermont County, OH](https://internal.opendata.clermontauditor.org/d/dh49-9zqk) | 0.2 million | "Public Domain" | year, size, beds, baths, storeys, walls | its column for the position is empty. The other two columns need a conversion we do not have |
| [Jackson County, OR](https://www.arcgis.com/home/item.html?id=58ae5e6d9699445bad7ad78528785690) | 0.2 million | "CC BY 4.0" | year, outline | its server stopped answering, twice |
| [Wake County, NC](https://data-wake.opendata.arcgis.com) (Raleigh) | 1.2 million | CC BY 4.0 in the federal catalogue | year and size, as we remember them: not checked | the server does not answer us |

Nothing about homes in it: the statewide parcels of Indiana. The same, with a clear licence: those of Washington ("may be freely used, copied, modified, redistributed") and Virginia (CC0). East Baton Rouge, LA has building outlines in the public domain with height (182,198 of 197,273) and floors (162,087), but a year for only 1,714. That fits [#66](https://github.com/cityhop-org/cityhop/issues/66).

## Ask first

These publish what we want, but no licence that clearly lets others share it. Nothing was downloaded but the list of columns. Largest first:

| Source | People | What it says | Facts |
|---|---|---|---|
| [New York State, public tax parcels](https://www.arcgis.com/home/item.html?id=8af5cef967f8474a9f262684b8908737) | 11.4 million outside the city, only counties that take part | "available to the public", as is | year, size, beds, baths, style, outline |
| [North Carolina, NC OneMap](https://www.nconemap.gov/pages/terms) | 11.0 million | "free to use by anyone without restriction" in [a state paper of 2022](https://it.nc.gov/documents/gicc/gicc-nconemap-disclaimer-20220511pdf/open). But state law lets counties forbid resale, and today's terms could not be read. Probably a yes | year, point, outline |
| [Massachusetts, MassGIS](https://www.arcgis.com/home/item.html?id=73d4c766167848b795f1048cad3919c7) | 7.1 million | only that it is not a legal survey. The state's page refuses programs | year, size, storeys, rooms, outline |
| [Cook County, IL](https://datacatalog.cookcountyil.gov/d/x54s-btds) | 5.2 million | no licence | year, size, beds, baths, walls |
| [King County, WA](https://kingcounty.gov/en/dept/kcit/data-information-services/gis-center/about/terms-conditions-copyrights) | 2.3 million | "no one is permitted to sell this information". Seattle publishes a part of it as PDDL | year, size, beds, storeys |
| [Collin](https://data.texas.gov/d/nne4-8riu) and [Williamson](https://data.wcad.org/d/cvyp-ab5t) counties, TX | 2.0 million | no licence | year, size. Williamson also beds and baths |
| [Philadelphia](https://opendataphilly.org/datasets/philadelphia-properties-and-assessment-history) | 1.6 million | "The City of Philadelphia reserves all rights in the database and any data contained therein" | year, size, beds, baths, storeys: as we know them, not read |
| [Orange County, FL](https://ocgis4.ocfl.net/arcgis/rest/services/InfoMap_Public_Layers/MapServer/160) | 1.5 million | nothing. OpenAddresses says public domain, without a link | beds, baths and storeys, which the state's table lacks |
| Las Vegas: [Clark County Assessor, NV](https://www.clarkcountynv.gov/government/assessor/datafiles.php) | 2.4 million | sold on request: "submit a signed letter requesting one time access". Its notice about use could not be read, the server did not answer. The county's map office says of its own files: "the data may not be resold, and is attained solely for the use of that Company/Agency" | size, beds, baths, storeys, year, and sales since 1994 |
| [City of Las Vegas, NV](https://www.arcgis.com/home/item.html?id=1a89b7b4de56414088c854c4f785e3e7), only the city | 0.7 million | open data, but only "makes no warranty, representation or guarantee of any kind". No word on reuse. State law ([NRS 239.010](https://law.justia.com/codes/nevada/2013/chapter-239/statute-239.010/), in a copy of 2013 that a search showed us; the page of today refuses programs) is broad: public records may be copied and used "in any other way to the advantage of the governmental entity or of the general public". The best one to ask | year, last sale with price and date, land use. No size or rooms |
| [Fairfax County, VA](https://www.arcgis.com/home/item.html?id=da6bb6ab92d44a80ba1e77dd32a0f3cb) | 1.2 million | "all rights are reserved" but for "internal or personal use" | year, size, beds, baths, walls |

**Outlines and rooms to ask for.** [Allegheny County's parcels](https://www.pasda.psu.edu/uci/DataSummary.aspx?dataset=1214): the county's own metadata says "Call for details". The federal catalogue calls them CC0, but the county does not. [Miami-Dade](https://www.arcgis.com/home/item.html?id=bf92e51f90a8426cae904ebc15018067) (2.8 million) adds beds and baths to what the state has, with a disclaimer only.

**The other counties over a million people** we looked at:

| Place | People | What it says |
|---|---|---|
| [Harris County, TX](https://hcad.org/hcad-online-services/pdata/) (Houston) | 5.0 million | "All Rights Reserved", and that the files are there "for import into other applications". Nothing about sharing |
| [Dallas County, TX](https://www.dallascad.org/DataProducts.aspx) | 2.7 million | "All Rights Reserved" |
| [Riverside County, CA](https://www.arcgis.com/home/item.html?id=9721d1fafe3b418bac46e0fe031187e6) | 2.5 million | "Public Use", no more. It has year, size, beds, baths and storeys, so worth a letter |
| [Wayne County, MI](https://www.arcgis.com/home/item.html?id=3c784c118e5c4083b37038e9b38573df), Detroit only | 0.6 million | nothing |
| [Kern County, CA](https://www.arcgis.com/home/item.html?id=d56d136772674db8a328a8deeb79f7cf) | 0.9 million | may be passed on with its disclaimer, but that table has no facts about homes |
| Tarrant, Travis, Denton (TX), Orange, San Bernardino, Santa Clara, Alameda, Contra Costa (CA), Clark (NV), Pima (AZ), Oakland (MI), Franklin (OH), Fulton, Gwinnett (GA), Honolulu (HI), St. Louis (MO), Marion (IN) | 26 million | no table with these facts and clear terms turned up in the search of ArcGIS and of the federal catalogue. That is not the same as none |

**Not possible:** Maricopa County, AZ (4.7 million). Copies of its table say "for non-commercial use only".

**Not checked:** the site of Milwaukee, WI refuses programs. San Diego points to an agreement we did not read. We searched for clear licences in the federal catalogue (1,213 records about parcels and assessments) and in the most seen tables on ArcGIS, and not office by office. Smaller counties may have something.

## The whole country

We found no open dataset with the year or size of each home in the US.

| Source | What is really in it |
|---|---|
| [National Structure Inventory](https://www.hec.usace.army.mil/confluence/nsi), US Army Corps | One point per building with size and storeys. The year is the middle one of its Census block: all 692 buildings we looked at in one part of Baltimore said 1953. It is a model for flood damage, not a record |
| [USA Structures](https://www.arcgis.com/home/item.html?id=0ec8512ad21e4bb987d7e848d14e7e24), FEMA and Oak Ridge, CC BY 4.0 | Outlines with use, height where known, and the size of the outline, not of the home. No year, no rooms |
| American Community Survey, US Census | Middle year and number of bedrooms by area, not by home. Fine for "most homes here are from the 1950s" |
| [HISDAC-US](https://www.nature.com/articles/sdata2018175) | The first year something was built in each 250 m square, from Zillow's data. Licence not checked |

## Adding a source

Copy the file in `sources/homes/` that is most like it. `kind` is `socrata`, `arcgis` or `ckan`.

| Setting | Meaning |
|---|---|
| `licence`, `licence_url` | CC0, PDDL, Public domain, CC BY, CC BY-SA, ODbL or Own terms. CC BY-SA and ODbL ask to be passed on as they are, which is why each county is a file of its own, and a link to it |
| `says` | the publisher's own words. Each new download looks for them, and stops if they are gone. `terms_at` is the page to look at when it is not the table's own |
| `table`, `counties` | where the table is, and for each Census county code what is different there: another address, or a `where` that picks the county |
| `places` | a second table with the position or outline of each parcel, joined by `key`. It may be on another kind of server, and then has a `says` of its own |
| `columns` | `year`, `area`, `beds`, `baths`, `half_baths`, `storeys`, `wall`, `units`, `type`, `address`, and `lon` and `lat` when it has only a point. A column added later is asked for alone, without the outlines, and kept in `more` beside the first download. `--kept` does without it, for a slow server |
| `lot_in`, `units_of_land` | `acres` when the lot is not in square feet, or what each word in the column `lot_unit` means. `lot_from`: `outline` measures the land instead |
| `worth`, `tax` in `columns` | the value for tax (several columns are added up) and the tax of a year. Each needs a year: a column `worth_year` or `tax_year`, or one for all in `years`, which may have a `from` and an `until` |
| `note` | what the value means there, in one or two sentences. Shown on the card |
| `types` | which words in `type` are a home: `house`, `flat`, or a number for a building with that many homes. Others are left out. `flats` is a pattern for sources with too many words to list |
| `credit` | the exact words a source asks for, when its name is not enough. Shown on the card under Sources |
| `upload` | `false`: not online before the owner has agreed to the terms |
| `walls` | the source's words for walls, in ours. Only with a key from the source |
