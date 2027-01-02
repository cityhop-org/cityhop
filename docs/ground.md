# Finer ground: a test of the heights

Step 1 of [issue 173](https://github.com/cityhop-org/cityhop/issues/173). Measured on 1 January 2027. The game uses none of this yet. `pipeline/ground.py` makes the files, [tile-format.md](tile-format.md) describes them as a draft.

**In short**

- The finished 1 m ground models of USGS fit. Nobody has to read raw laser points for the ground.
- **Recommendation: 8 and 4 m for a whole county, 2 m only close to a walker, no 1 m.**
- **Before that, a cheap fix:** our 16 m heights come from a picture with about 30 m a pixel. Taken from the 10 m model of USGS, the same file with the same size would be 2 to 3 times closer.
- Houses and streets must move with the ground. Otherwise most houses would float or sink by more than half a metre.

![The same 512 m of San Francisco at each step](images/ground-steps.jpg)

## 1. The sources

| | 1 m | 1 m without seams (S1M) | 1/3 arc second, about 10 m |
|---|---|---|---|
| Of the 48 states, by area | about 95% | 22% | all, by its description |
| Of all people in the US | about 97% | 41% | all, by its description |
| Our three places | yes | not yet | yes |
| File | GeoTIFF, one per 10 km and survey | GeoTIFF, one per 10 km | GeoTIFF, one per degree |
| Readable in parts | yes, blocks of 256 or 512 m | yes | yes |

- **Licence:** US government, public domain. They ask for credit.
- **Gaps in 1 m:** Alaska has none. By people, Oregon has 53%, North Carolina 67%, Montana 74%, Mississippi 84%. Counted on a grid of 1 km. For some surveys, 2 points of the 95, we only had a list of their 10 km files, so it may be a little too high.
- **Age:** the middle year is 2020. By area 65% was flown in 2020 or later, 1% before 2015. San Francisco is from 2023, San Diego from 2024, DeKalb from 2019.
- **Height zero:** NAVD88 in metres in all three, like our heights today. Between ours and the 1 m model there is no fixed step to correct, see the survey marks below.
- **The S1M model** would save us joining surveys. Look again when it covers more.

## 2. How far off

Three places of 2 x 2 km, 16 squares each. Metres off the 1 m model, **middle / worst 5% more than**:

| Ground | San Francisco | San Diego coast | DeKalb |
|---|---|---|---|
| **today, 16 m** | **0.94 / 3.68** | **0.61 / 2.84** | **0.45 / 1.71** |
| 16 m from the 10 m model | 0.36 / 1.68 | 0.26 / 1.65 | 0.18 / 0.80 |
| 16 m from the 1 m model | 0.25 / 1.49 | 0.16 / 1.29 | 0.13 / 0.72 |
| 8 m | 0.10 / 0.73 | 0.06 / 0.60 | 0.05 / 0.34 |
| 4 m | 0.04 / 0.33 | 0.02 / 0.24 | 0.02 / 0.14 |
| 2 m | 0.01 / 0.12 | 0.01 / 0.08 | 0.01 / 0.04 |
| 1 m | 0.01 / 0.01 | 0.00 / 0.01 | 0.01 / 0.01 |

The 1 m row only shows rounding, because it is measured against itself. So here are survey marks of the National Geodetic Survey, which are independent. They are from a wider area, because 2 km has too few. Only marks set in pavement or a concrete post, with a surveyed height and place:

| Ground | San Francisco, 11 marks | San Diego coast, 19 | DeKalb, 173 |
|---|---|---|---|
| today | 0.67 | 0.55 | 0.62 / 3.60 |
| 10 m model | 0.20 | 0.17 | 0.24 / 2.17 |
| 8 m | 0.20 | 0.14 | 0.21 / 2.34 |
| 4 m | 0.21 | 0.24 | 0.15 / 2.26 |
| 2 m | 0.21 | 0.23 | 0.13 / 2.25 |
| 1 m | 0.21 | 0.23 | 0.12 / 2.26 |

- With 11 and 19 marks only the middle means something. It does not separate 8, 4, 2 and 1 m there.
- The 1 m model lies 4 to 10 cm below the marks in the middle. Today's ground lies 20 to 64 cm below.
- The worst marks in DeKalb are 8 to 9 m too high for the model. By their records they are on bridges, which the model leaves out.

### What a person on the street sees

San Francisco, middle / worst 5%. Slopes in percent points, so 10 means a street of 15% drawn as 5% or 25%. The other places show the same order with smaller numbers.

| Ground | Slope along a street | Slope across it | Slope of a yard | Height kept of a drop over 1 m |
|---|---|---|---|---|
| today | 1.7 / 7 | 10 / 29 | 14 / 48 | 43% |
| 8 m | 0.2 / 2 | 1.0 / 10 | 7 / 30 | 84% |
| 4 m | 0.1 / 0.4 | 0.4 / 3 | 4 / 18 | 93% |
| 2 m | 0.05 / 0.2 | 0.1 / 0.9 | 1 / 7 | 99% |

- **Streets** are right from 4 m on. Today the ground tilts under them sideways, where a real street is cut level into the hill.
- **Yards, banks, retaining walls, drives** gain most from 2 m. A wall becomes a steep slope over one step: 4 m wide at 4 m, 2 m wide at 2 m. At 4 m, walls that run diagonally look like saw teeth.
- **1 m** adds little that a person would notice. Its share of the download is the largest.

## 3. Sizes

Each step is kept as the difference to the coarser one, in steps of 2 cm, zipped. KB for a square of 512 m:

| Step | San Francisco | San Diego coast | DeKalb | US, 41 random squares* |
|---|---|---|---|---|
| 8 m | 5 | 5 | 5 | 4 |
| 4 m | 12 | 12 | 11 | 9 |
| 2 m | 41 | 37 | 34 | 29 |
| 1 m | 123 | 101 | 83 | 74 |

*Of 60 drawn, those whose file our test could find and open. So the numbers for the whole US are rough.

Rounded to 5 cm, 4 m is about 20% smaller and 2 m 20 to 30%. Rounded to 10 cm like today, a 1 m step could only slope by 0, 6, 11 degrees.

| Estimated for a whole area | 8 and 4 m | 2 m more | 1 m more | Squares today |
|---|---|---|---|---|
| DeKalb, 3,070 squares | 47 MB | 103 MB | 250 MB | 12 MB |
| San Diego County, 18,462 | 250 MB | 570 MB | 1.6 GB | 58 MB |
| US, 11.3 million | about 150 GB | 320 GB | 830 GB | |

| Download | 8 m | 4 m | 2 m | 1 m |
|---|---|---|---|---|
| Walk of 10 minutes, 840 m. Seen 600, 250, 100 and 40 m far | 75 KB | 50 to 57 KB | 52 to 64 KB | 48 to 72 KB |
| Flight of 15 km. Seen 1000 and 600 m far | 0.8 MB | 1.1 MB | none | none |

So a walk with 8, 4 and 2 m costs about 200 KB in 60 patches. A limit of 300 KB would fit.

## 4. What goes wrong

| | What we saw | What to do |
|---|---|---|
| **Bridges, overpasses** | They are taken out, so a street drops to what is below: 8 to 9 m at five survey marks on bridges in DeKalb. In San Diego coast a raised lane, probably of a parking deck, drops 9 m. On today's soft ground it hardly shows | A bridge needs its own height, from end to end. The squares do not say what is a bridge yet, so the builder has to |
| **Houses** | Ground at a corner of a house is off by more than 0.5 m today for 94%, 84% and 74% of houses. If only the ground changed, they would float or sink | Set houses and everything else on the finest ground of the place, before it is drawn |
| **Steep lots** | In San Francisco the ground falls 2.6 m under the middle house, 7.8 m under the steepest 5% | Walls must reach down to the lowest corner |
| **Under buildings** | The model fills in a smooth guess. Bumps remain in narrow gaps between houses | Nobody sees it, but yards between close houses are less sure |
| **Streets across** | Not bumpy: 3 cm off a straight line in the middle, 10 to 14 cm in the worst 5%, where kerbs and walls lie in the width we draw | Lay the street straight across, and let the ground follow it |
| **Water** | USGS flattens it. None of the three places has sea or a large lake, so this is not tested here | Keep the water level of today ([#147](https://github.com/cityhop-org/cityhop/issues/147)) |
| **Border of two surveys** | Old and new survey of the same place differ by 4 to 10 cm in the middle, 0.6 m in the worst 5% | Blend over some metres |
| **End of the model** | 5 of 40 random squares in San Diego County and 4 of 40 in San Francisco are outside, probably sea or border | There the coarser step stays. Blend to it. The 10 m model can fill in |
| **Change** | One survey mark, 1.5 m from the edge of a sea cliff when it was set, is 7.5 m above the model. The cliff has probably crumbled | Show the date |

## 5. Time and download

Measured with one process at low priority, one request at a time.

| | DeKalb | San Diego County |
|---|---|---|
| Download for all steps | about 2.6 GB | about 16 GB |
| Computing, 0.6 s a square | 30 minutes | 3 hours |
| With waiting for the downloads, as in the test | about 4 hours | about a day |

These are estimates from 48 squares side by side. We did not build a whole county.

The files also hold smaller copies. The 4 m copy is about 5% of a file and the 2 m copy 20%. They are averages, a little softer than our points. For 8 and 4 m in the whole US that would mean roughly 0.5 TB to read and not 10 TB. To be tried before a large build.

## What the drawing has to handle

1. **Start with today's ground,** then 8 and 4 m, then 2 m within about 100 m of a walker. Nothing finer when flying.
2. **One shape for every patch:** 65 x 65 points, 8,192 triangles. A patch has four finer ones inside.
3. **Cracks** between steps: a small skirt down, or edges that follow the coarser side.
4. **Jumps.** From today's ground to 8 m the height moves by 1 to 4 m on hills, sometimes more. With 16 m from the 10 m model it is about half. Slide it over in half a second, or do it far away.
5. **One height for all:** rider, streets, houses, trees and cars ask the same ground that is drawn.
6. **Streets and bridges** decide the ground under them, not the other way round.
7. **County lines:** both sides come from the same model, but their points do not fall on the same spots.

Not verified: how it looks and runs in the game, water, a whole county, and places with a survey from before 2015.
