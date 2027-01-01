# Adding a data source

Know a city or county that publishes something useful? Add one settings file. No code.

1. Find the data on the city's own open data site, and its terms. They must let anyone reuse it.
2. Copy `sources/nyc/restrooms.json` to `sources/<town>/<name>.json` and fill it in.
3. Run `make sources ONLY=<town>/<name>`. It fetches the data, checks it and writes `layers/<town>/<name>.json`.
4. Run `make public-data`, look at it in the game, and open a pull request.

Once merged, the monthly update fetches it again by itself (New York only for now).

| Setting | Meaning |
|---|---|
| `kind` | `socrata` for most city data sites, `arcgis` for most county map layers, `csv` for a plain file |
| `address` | the table, layer or file itself, not the page about it |
| `where` | optional filter in the source's own query language |
| `columns.lat`, `columns.lon` | column names. For ArcGIS points use `@y` and `@x` |
| `columns.name`, `columns.value` | the text to show, with column names in braces: `"{seats} seats"` |
| `share` | `true` only if the licence allows reuse |
| `on` | `true` to show it from the start. Off when left out |

**Refused automatically:** sources without a licence, pages that are not data files, and columns about people, such as owners' names or phone numbers.

**Please don't suggest** listing sites, Google, or anything behind a login or a robot check. Their terms forbid it, whatever the code can do.

Not ready to write the file? [Open an issue](https://github.com/cityhop-org/cityhop/issues/new?template=source.md) with the link and someone may do it.

## Mapillary

`python -m pipeline.mapillary nyc` asks Mapillary's API for what it found in street photos. It needs a token in `MAPILLARY_TOKEN`, free from [their developer page](https://www.mapillary.com/developer). Keep it in a password manager that passes it to the command, as for uploads. Answers are kept in `raw/mapillary/`, so a second run asks for nothing. New areas go in `AREAS` in `pipeline/mapillary.py`. Use the API and nothing else: their terms do not allow scraping.
