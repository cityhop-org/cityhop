# Storage

Finished US counties go to R2, Cloudflare's file storage. There is no database: every question a rider's browser asks is "give me this file" or "give me this piece of it".

```
map/06073/4be1a09c77.pack            all squares of the county, one after another
map/06073/4be1a09c77.json.gz         name, start point, and where each square sits in the pack
find/06073/91c2....find.json.gz      streets and places for the search box
around/06073/77d0....around.json.gz  zip borders, typical prices, the small map
photo/06073/5d20....photo.pack        aerial photos of its towns, and photo.json.gz saying where each is
water/06073/a1b2....water.json.gz    sea, lakes, rivers, beaches
addr/06073/c3d4....addr.json.gz      house number ranges, fetched when someone types one
objects/06073/e5f6....objects.json.gz  street lights, signs and bins from Mapillary, for very few counties
streets/c93b5213ca/cam.json.gz       every US street starting with "cam", with its counties, zips and lowest and highest number
versions/06.json                     which of these are live, for every county in state 06
history/06/2027-01-06T0900.json      what versions/06.json said before an update
```

06073 is the Census code of San Diego County, California: 06 is the state, 073 the county. The long names come from the file's content, so a changed file has a new name and nothing is ever overwritten.

## Uploading

`make sync` compares each county with `versions/`, sends what differs and updates the list last. If it stops halfway, riders keep seeing the old version. `python -m pipeline.sync watch` repeats this while counties are being built. `python -m pipeline.sync back 13 2027-01-06` makes an earlier version live again.

It needs four settings: `R2_ACCOUNT`, `R2_BUCKET`, `R2_KEY_ID` and `R2_SECRET`. Use a key that can read and write objects in this one bucket and nothing else. Keep it in a password manager that passes it to the command, not in a file. We use 1Password: `envrc.example` shows the one local setting, and `make upload` does the rest.

Homes sold are a further part, `sold/<county>/<mark>.sold.json.gz`, fetched and uploaded on their own: see [housing data](housing.md).
