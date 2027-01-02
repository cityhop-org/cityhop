# Around here: who lives in an area, roughly

Part of [issue 216](https://github.com/cityhop-org/cityhop/issues/216). Someone who thinks about moving wants to know whether people own or rent, whether there are families, and how long people stay. The home card says it in one line, and a click opens the rest with the county beside it.

## Rules

- **About an area, never about one home** or the people in it. The card says which area, how many people live there and how large it is.
- **Nothing says good or bad.** No score, no ranking, no words that judge.
- **No filter, no sorting, no colors on the map** by who lives there, and nothing of it in the table that compares saved homes or in a link. US fair housing law protects race, color, religion, sex, disability, families with children and national origin. A search for homes must not steer people by them.
- **Where the Census is too unsure, we say "not known".** The number is not even in the file.

## Race and ethnicity are kept apart

- They have a switch of their own in the opened part, off until somebody turns it on. The choice stays in that browser with the other settings, and "reset" turns it off again.
- They are in a file of their own, `ethnicity.json.gz`. `ethnicity()` in `web/src/people.ts` is the only thing that asks for it, and does not while the switch is off.
- The categories, their words and their order are those of the Census, table B03002. Not by size, and every bar has the same color.
- Beside the switch the card says what fair housing law forbids.
- They are not on the closed card, and neither `saved.ts` nor `share.ts` knows them. `tests/js/around-here.test.mjs` and `tests/smoke/home-card.test.mjs` check all of this.

## Where it comes from

The American Community Survey asks about 3.5 million homes a year. For small areas the Census publishes averages of five years, so the numbers are not of today: 2020 to 2024 is centred on 2022. A new set comes every winter; the one for 2021 to 2025 is announced for 21 January 2027. To use it, set `YEAR` in `pipeline/us_people.py` and run `make people`. The Census changes the years in "moved in 2020 or later" now and then, so the builder compares its labels and stops when they differ.

## Tracts, not block groups

Every table we use is published for block groups (about 1,300 people) as well as for tracts (about 3,800). Block groups are closer to "around here", but far less sure. The median margin of error, in 9 of 10 cases, for 2020 to 2024:

| | City, block group | City, tract | Suburb, block group | Suburb, tract | Country, block group | Country, tract |
|---|---|---|---|---|---|---|
| Own their home, points | 12.5 | 8.1 | 11.7 | 7.6 | 10.4 | 6.6 |
| Living alone, points | 14.3 | 9.6 | 14.0 | 9.0 | 12.6 | 8.2 |
| Moved in before 2010, points | 14.9 | 9.7 | 14.8 | 9.2 | 15.3 | 9.7 |
| Work from home, points | 8.8 | 6.1 | 8.8 | 5.9 | 7.1 | 4.9 |
| Median year moved in, years | 4 | 2 | 4 | 2 | 4 | 3 |
| Own their home: wider than 15 points | 37% | 6% | 33% | 6% | 27% | 6% |
| No median income, or one over $250,000 | 10% | 2% | 8% | 2% | 7% | 1% |
| No median rent share, or one over 50% | 24% | 8% | 37% | 10% | 44% | 12% |

City is 5,000 and more people on a square mile, suburb 1,000 to 5,000, country less. So with block groups every third home would read "not known" for own or rent. The Census itself [advises](https://www.census.gov/content/dam/Census/library/publications/2020/acs/acs_general_handbook_2020.pdf) putting small areas together where their estimates are unreliable.

## When a number is too unsure

The Census has no fixed limit for users. For its own [quality standard](https://www.census.gov/programs-surveys/acs/methodology/sample-size-and-data-quality/quality-standards-metrics-definitions.html) it looks at the standard error of its key estimates for tracts and wants it at 30% of the number or less in most of them. We go by that, and stricter where 30% would still mislead:

| Kind | Not known when |
|---|---|
| dollars, number of people, people in a home, share of income for rent | the standard error is over 30% of the number |
| shares, such as 62% own | the margin is over 15 points. At one half that is a standard error of 18% |
| ages, and the year by which half moved in or half were built | the margin is over 10 years |

The margins of sums and shares are worked out as in chapter 8 of that handbook. With these limits, so many of the 84,817 areas say "not known": own or rent 6%, median age 7%, half moved in by 2%, living alone 8%, income 6%, going to work by car 15%, rent as a share of income 25%.
