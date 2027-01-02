PORT ?= 8932
TOWN ?= local/town.json

# Every command here, found by its name, so that two new ones don't clash in one long line. Files such as node_modules are not.
.PHONY: $(shell sed -n 's/^\([a-z][a-z-]*\):.*/\1/p' $(firstword $(MAKEFILE_LIST)))

build:          ## downloads what is missing into raw/, then writes web/data/
	uv run python -m pipeline.build $(TOWN)

sharp:          ## slow: 0.5 m aerials for the whole town, then run make build
	uv run python -m pipeline.sharpen $(TOWN)

prices:         ## free typical home values and rents, updated monthly
	uv run python -m pipeline.prices $(TOWN)

CODE = "web/src/**/*.ts" "worker/**/*.ts" "tools/**/*.ts" "tools/**/*.mjs" "tests/**/*.mjs"
format:         ## lays out all our code the same way. Run before a commit; CI checks it
	pnpm exec oxfmt --write $(CODE)
	uv run ruff format -q pipeline tests .claude/hooks

format-check:   ## the same question CI asks: is everything laid out that way?
	pnpm exec oxfmt --check $(CODE)
	uv run ruff format --check pipeline tests .claude/hooks

serve: node_modules     ## the game on this computer, New York first. Change the code and load the page again
	node tools/serve.mjs $(PORT) --plain

nyc:            ## Manhattan, the city that opens first
	mkdir -p raw/nyc web/data/nyc
	uv run python -m pipeline.build pipeline/towns/nyc.json --raw raw/nyc --out web/data/nyc

sources:        ## fetch every sources/<town>/*.json into layers/; ONLY=nyc/restrooms for one
	uv run python -m pipeline.fetch $(ONLY)

sold:           ## homes sold, from public records, into sold/. ONLY=ct for one source. See docs/housing.md
	uv run python -m pipeline.sold $(ONLY)

facts:          ## size, rooms and year built of homes from tax records, into facts/: make facts SOURCE=allegheny COUNTY=42003. See docs/home-facts.md
	uv run python -m pipeline.facts $(SOURCE) $(COUNTY)

three: node_modules ## our copy of three.js, with only the parts the code uses. After using a new one, or a new version of it
	node tools/three.mjs

layers:         ## pack layers/<town>/*.json for the viewer
	uv run python -m pipeline.layers

us:             ## every US county into us/, from raw/bulk/osm/us.osm.pbf. Takes hours; safe to stop and start again
	uv run python -m pipeline.cut && uv run python -m pipeline.us

coverage:       ## what each source covers and how old it is, for the window in the game. Run after an upload. SOLD=<folder> for the homes sold files, FACTS=<folder> for those of make facts
	uv run python -m pipeline.coverage $(if $(SOLD),--sold $(SOLD)) $(if $(FACTS),--facts $(FACTS))

dates:          ## how old each kind of data is, asked from the sources
	uv run python -m pipeline.dates

around:         ## zip borders, typical prices and the small map for every US county, from raw/us/census/
	uv run python -m pipeline.around

nearby:         ## everyday places for "What's nearby", for New York and every county, from raw/bulk/osm/us.osm.pbf
	uv run python -m pipeline.nearby

schools:        ## public and private schools of every finished county, once a year, from raw/us/schools/. See docs/tile-format.md
	uv run python -m pipeline.us_schools

districts:      ## school district borders of every finished county and New York, once a year, from raw/us/districts/. See docs/tile-format.md
	uv run python -m pipeline.us_districts

zones:          ## which school an address belongs to, where a publisher lets anyone reuse that. ONLY=chicago for one. See docs/school-zones.md
	uv run python -m pipeline.us_zones $(ONLY)

flood:          ## flood zones of FEMA, where a source in sources/flood/ can be reached. ONLY=massachusetts for one. See docs/flood-and-fire.md
	uv run python -m pipeline.us_flood $(ONLY)

fire:           ## wildfire risk of every finished county, from the US Forest Service. See docs/flood-and-fire.md
	uv run python -m pipeline.us_fire

people:         ## who lives around a home, by census tract: own or rent, ages, households. Every finished county and New York, once a year. See docs/around-here.md
	uv run python -m pipeline.us_people

water:          ## sea, lakes, rivers and beaches for every finished county and New York
	uv run python -m pipeline.water

addresses: node ## house numbers for every finished county, from the Census
	uv run python -m pipeline.addresses
	uv run python -m pipeline.streets

points:         ## exact house numbers of one county from an OpenAddresses source: make points SOURCE=<its .json>. See docs/tile-format.md
	uv run python -m pipeline.openaddresses $(SOURCE) $(COUNTY)

origins:        ## where heights, types and trees are from, for counties built before this was kept: make origins COUNTY="06073 13089"
	uv run python -m pipeline.origins $(COUNTY)

ways:           ## streets and paths as a network, for how long a trip takes: every county and New York, one to two hours. Safe to stop and start. COUNTY="36029 36063" for some
	mkdir -p raw/us/ways
	@test -s raw/us/ways/over-water.json.gz || $(MAKE) --no-print-directory ways-water
	uv run python -m pipeline.ways $(or $(COUNTY),all) --out raw/us/ways

ways-water:     ## the bridges, causeways and tunnels that are in no county's map file, because counties end at the shore. ways does it by itself
	osmium tags-filter --no-progress -O -o raw/us/ways/bridges.osm.pbf raw/us/pbf/us.osm.pbf w/bridge w/tunnel \
	  w/highway=motorway,motorway_link,trunk,trunk_link,primary,primary_link,secondary,secondary_link,tertiary,tertiary_link
	uv run python -m pipeline.ways water --out raw/us/ways

roads:          ## the main roads of every county in one small file each, for trips by car. Made from what make ways wrote, in about ten minutes
	uv run python -m pipeline.roads $(or $(COUNTY),all)

commute:        ## where each county is, and the rush hour of 55 metro areas from sources/rush.csv, for the whole site
	uv run python -m pipeline.commute

sidewalks:      ## for how many streets does OpenStreetMap say whether they have a sidewalk? Only counts: make sidewalks COUNTY="06075 13089"
	uv run python -m pipeline.sidewalks $(COUNTY)

ways-check: node ## do those files work in the game? Tries two trips in each
	node tools/ways-check.mjs raw/us/ways $(COUNTY)

points-state:   ## the same for every county of a state: make points-state STATE=tx. One is in pipeline/points/. Hours for a large one
	nice uv run python -m pipeline.whole_states pipeline/points/$(STATE).json

parts:          ## domes, towers and spires, from raw/bulk/osm/us.osm.pbf: every finished county, or COUNTY="11001 29510", or COUNTY=nyc. About a minute for ten counties
	uv run python -m pipeline.parts $(COUNTY)

lanes:          ## named service roads for the search of counties built before January 2027. Minutes; then make addresses
	uv run python -m pipeline.lanes

names: node     ## every place in the US for the search box, from raw/bulk/osm/us.osm.pbf and the finished counties. About ten minutes
	uv run python -m pipeline.names

find-check: node ## does the search box find about 70 known places, from New York and from Kansas? After: make addresses names
	node tools/find-check.mjs

live: node      ## does the live site find 81 real public addresses? After a release or an upload. ARGS="--local us" for the files here
	node tools/live-addresses.mjs $(ARGS)

photos:         ## aerial photos for the 50 largest finished counties without any, slowly. Safe to stop and start
	caffeinate -i uv run python -m pipeline.photos top 50

sync:           ## upload changed counties to R2, see docs/storage.md
	uv run python -m pipeline.sync

upload:         ## the same again and again while counties are built, with the key from 1Password. Ctrl+C stops it
	caffeinate -i op run --env-file=raw/us/r2.refs -- uv run python -m pipeline.sync watch 2>&1 | tee -a raw/us/log/sync.log

first:          ## after an upload of maps or photos: where the first squares of each county are, see docs/storage.md
	uv run python -m pipeline.first

public-data: layers dates ## copy the map files anyone may see into public-data/, which is committed. Run after building a town
	uv run python -m pipeline.publish

public: node_modules ## assemble the public website in dist/, as GitHub does on every push
	pnpm run build

share: node_modules     ## let other devices on this Wi-Fi play the code as it is now; Ctrl+C stops it. Apple's Python, because the macOS firewall may block Homebrew's
	@node tools/share.mjs local/share
	@IP=$$(ipconfig getifaddr en0 || ipconfig getifaddr en1) || { echo "Not on a network"; exit 1; }; \
	echo "On another device on this Wi-Fi, open:  http://$$IP:$(PORT)"; echo "Ctrl+C to stop"; \
	exec caffeinate -i /usr/bin/python3 -m http.server $(PORT) --bind $$IP -d local/share

look: node_modules      ## screenshots of every screen at several sizes, and a list of layout problems, in look/
	node tools/look.mjs $(LOOK)

sounds: node_modules    ## examples of the game's sounds to listen to, in local/sounds/, with how loud they are. Plays nothing
	node tools/sounds.mjs $(SOUNDS)

brand: node_modules     ## the share card, phone icon and profile picture, all drawn from web/logo.svg. Run after changing it
	node tools/brand.mjs

video: node_modules     ## the README's video, about 30 seconds, to local/video/. Needs ffmpeg. Then drop it into README.md on github.com
	node tools/video.mjs
pictures: node_modules  ## the README's pictures, to docs/images/. Look at them before you commit
	node tools/video.mjs --pictures

golden: node_modules    ## has the look changed? Compares eight pictures with the approved ones, less strictly than GitHub does
	node tools/golden.mjs
golden-accept: node_modules ## take over the pictures GitHub made for this commit, after looking at them
	node tools/golden.mjs --accept
perf: node_modules      ## how heavy the game is, against the limits in tools/perf-limits.json
	node tools/perf.mjs
bench: node_modules     ## how fast places open and how smooth flying is. LIVE=1 for the real site, AGAINST=<another checkout> to compare
	node tools/bench.mjs $(if $(LIVE),--live) $(if $(AGAINST),--against=$(AGAINST))
long-ride: node_modules ## minutes of fast riding through New York, Las Vegas, Chicago and over a county line: does memory stay the same, is it smooth? PHONE=1 as on a phone, ONLY=Chicago, MINUTES=5, DATA=<folders with counties>
	node tools/long-ride.mjs $(if $(PHONE),--phone) $(if $(ONLY),--only="$(ONLY)") $(if $(MINUTES),--minutes=$(MINUTES)) $(if $(DATA),--data=$(DATA))
perf-limits: node_modules ## accept what it weighs now as the new limits
	node tools/perf.mjs --update

schema: node_modules    ## the TypeScript types of schemas/world/, after changing a schema there
	node tools/schema-types.mjs

hooks:          ## check every commit and every push for keys and passwords; needs gitleaks
	git config core.hooksPath .githooks

test:           ## fast: no network, no browser
	@$(MAKE) --no-print-directory -j3 lint test-py test-js

lint: node_modules      ## types and rules: tsc, then Oxlint with .oxlintrc.json
	pnpm exec tsc
	pnpm exec oxlint --disable-nested-config --deny-warnings

test-py: node_modules
	uv run pytest -q

test-js: node_modules
	node --test --test-reporter=dot tests/js/*.test.mjs

browser: node_modules   ## a browser of their own for the tests, so they leave your Chrome alone. Once
	pnpm exec playwright-core install chromium

smoke: node_modules     ## needs Google Chrome, or better: make browser
	node --test --test-reporter=spec tests/smoke/*.test.mjs

node_modules: package.json pnpm-lock.yaml | node
	@test ! -L node_modules || { echo "node_modules is a link to another checkout, and installing would change that one. Run: rm node_modules"; exit 1; }
	pnpm install --frozen-lockfile
	@touch node_modules

node:           # a clear message when Node is too old or pnpm is missing
	@node tools/need-node.mjs
	@command -v pnpm > /dev/null || { echo "Cityhop needs pnpm. Run: npm install -g pnpm@12"; exit 1; }
	@v=$$(cd / && pnpm --version); [ "$${v%%.*}" -ge 12 ] || { echo "Cityhop needs pnpm 12, this is $$v. Run: npm install -g pnpm@12"; exit 1; }
