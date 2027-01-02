# Can it flood here, and can it burn here?

Part of [issue 217](https://github.com/cityhop-org/cityhop/issues/217). This page says where the two maps are from, what they may and may not be read as, and how they get on the card of a home and on the map. The files are described in [tile-format.md](tile-format.md).

Everything about sources was read on 2 January 2027. It is our reading, not legal advice.

## Three rules

1. **What is not known is never told as "no risk".** A county without a digital map, a spot the map leaves out, and a file we do not have each have words of their own, and grey crosses on the map.
2. **The words follow the source.** FEMA says "minimal flood hazard", so the card does too, and adds that homes outside a flood zone flood as well.
3. **Lines and squares are only as fine as the source.** Nobody gets a border drawn to the meter that is off by ten.

## Flood zones: FEMA's National Flood Hazard Layer

| | |
|---|---|
| Terms | In the [data.gov catalogue](https://catalog.data.gov/dataset/national-flood-hazard-layer-nfhl-9a87f) it has the licence CC0. FEMA's [website](https://www.fema.gov/about/website-information): "Most material on FEMA.gov is free of copyright and may be copied and distributed without permission." |
| What it covers | ["over 90% of the U.S. population"](https://www.fema.gov/flood-maps/national-flood-hazard-layer). The rest has maps on paper, or none |
| How often it changes | "updated on a monthly basis", says the catalogue. A single map can be many years old |
| How exact | FEMA draws on a base map that may be off by some 38 feet. We make lines simpler by at most 10 m, and the card names the other zone when a home is within 30 m of it |

### We cannot download it from FEMA yet

`hazards.fema.gov` and `msc.fema.gov` cut off every connection from the network this was built on, and from a machine of GitHub in the US too. How to get it is open. So nothing here has been tried against FEMA's own server. `sources/flood/<name>.json` names a server that hands out the layer, and one for FEMA itself needs only another file like it, and somebody whose network gets through. Until then a place is taken from a copy, and only when the terms let anyone reuse it and it says how old it is:

| Copy | Terms | As of | Counties |
|---|---|---|---|
| [MassGIS](https://www.mass.gov/info-details/massgis-data-fema-national-flood-hazard-layer), Massachusetts | "a public resource and may be used by anyone for their purposes" | July 18, 2025 | 14. Berkshire and Franklin have no digital map, and Hampshire only for a part |

Looked at and left out:

| Copy | Why |
|---|---|
| Esri, USA Flood Hazard Areas | Esri's own licence, and it leaves out zone D, what is not mapped and zone X with minimal hazard, so one cannot tell them apart. California's copy is made from it |
| Harris County, TX, a copy by Esri | "restricted to training", and from 2019 |
| Miami-Dade County, FL | complete, but no word on reuse: "as is", and not for "financial or any other commitments" |
| Clark County, NV; Butte County, CA | the servers do not answer |

### What the zones mean

| On the card | Zones | In FEMA's words |
|---|---|---|
| high risk | A, AE, AH, AO, AR, A99, and with waves V, VE | Special Flood Hazard Area: a flood with a 1% chance of happening in any year |
| moderate risk | X with 0.2%, B | between that and a flood with a 0.2% chance in any year |
| behind a levee | X | area with reduced flood risk due to levee |
| minimal hazard | X, C | area of minimal flood hazard |
| risk not known | D | flooding is possible, and nobody has worked out how likely |
| not mapped | not included, or no digital map | |

A zone with a name that `kind()` in `pipeline/us_flood.py` does not know stops the build. It could be a dangerous one.

The copy of Massachusetts leaves out zone X with minimal hazard. In a county whose whole map is there, a spot in no shape is in that zone. Where only some towns have a map, or none, the card says so instead.

## Wildfire: Wildfire Risk to Communities, US Forest Service

| | |
|---|---|
| Which map | Risk to Potential Structures: "What would be the relative risk to a house if one existed here?" |
| Terms | The Forest Service on [this very layer](https://www.arcgis.com/home/item.html?id=b67f6b56887f4bd595bc48ca59b4dd68): "These data were collected using funding from the U.S. Government and can be used without additional permissions or fees", with a citation. And: "the U.S. Forest Service waives copyright and related rights in the work worldwide through the CC0". The data.gov catalogue lists it as CC BY 4.0, so we give the credit either way. The page of terms in its [data archive](https://doi.org/10.2737/RDS-2020-0016-2) refuses our network |
| Credit | "USDA Forest Service. Wildfire Risk to Communities. https://wildfirerisk.org" |
| How old | second edition, 2024, for the land at the end of 2022, and for how likely a fire is at the end of 2020. "An update to the wildfire risk data is planned for 2026" |
| How fine | squares of 30 m, but how likely a fire is comes from a model with squares of 270 m |

The Forest Service [says](https://wildfirerisk.org/about/faq/) that the data "are best for considering risk as aggregated across a community and are not designed for considering risk at the individual home scale", and that they "are not predictive". So:

- we keep the average of squares of 240 m, and never a number for one home,
- the card says what the class is there and the highest within half a mile: "low to very high",
- and it says that the map is not made for single homes.

The classes are [those of the Forest Service](https://wildfirerisk.org/about/methods/), which compare with the whole country: low is under the 40th percentile, medium under the 70th, high under the 90th, very high above it.

**Which numbers we read.** The originals lie in the data archive. We ask the Forest Service's [map server](https://imagery.geoplatform.gov/iipp/rest/services/Fire_Aviation/USFS_EDW_RMRS_WRC_RiskToPotentialStructures/ImageServer) instead. It rounds them to whole numbers and says that it is "intended primarily for data visualization", with "relative values and spatial patterns" largely kept. That is enough for four classes. Where each class begins was read off the server's own drawing: 1, 2, 10, 41. With the originals the limits have to be set again.

**Burned land looks safer than it may be.** Paradise, California, comes out as low in its middle: its forest burned in 2018, and the map shows the land after that.

## How it works

    make flood                      # every source in sources/flood/
    make fire                       # every finished county
    uv run python -m pipeline.us_fire 06007 --out somewhere

Both keep what they download and go on where they stopped.

| | Files | Download | Time |
|---|---|---|---|
| Flood, Massachusetts | 2.6 MB for 14 counties, the largest 556 KB | 122 MB | 12 minutes |
| Flood, whole US, estimated from its 4.4 million shapes | 250 MB | 12 GB | 15 to 20 hours |
| Wildfire, one county | 1 to 25 KB | 0.1 to 13 MB | 4 to 50 seconds |
| Wildfire, lower 48 states and Hawaii, estimated from 24 counties | 21 MB | 7 GB | 7 hours |

On the page `risk-part.ts` writes one line on the card. Some 35 letters fit, so `risk-words.ts` has shorter ways to say it, which always keep the worse news. Where we have no flood map of a county the line only speaks of wildfire, and what it opens says that the flood map is missing. For the layers, and `risk-layer.ts` draws both layers on the ground and on the small map. Nothing is fetched before a card opens or a switch under Map layers is on. The patterns say as much as the colors, from light to dark with the risk, so nobody has to tell blue from orange. High risk is striped and not filled, for a blue street looks like one under water.

The simpler lines were checked against the source's own shapes at 12,000 spots in four counties, half of them close to a line: 309 came out in another zone, all but 3 of them within 15 m of a line.

## Still to do

- Alaska: the same squares would take far more to download than the rest of the country together, so it needs coarser ones. The Aleutians, on both sides of the date line, are left out.
- FEMA's own server, for the rest of the country, and the date of each single map.
- The wildfire update that was planned for 2026, and the original numbers.
- New York, whose own map has no counties in it, shows neither.
- Earthquakes and storms.
