"""The jobs that GitHub runs by itself: when they are due, what stops them, and what goes up. Made-up counties, a bucket in memory and a
site that is a folder. No network, no waiting."""

import datetime
import gzip
import json
import re
import urllib.error

import pytest
from test_records import GitHub
from test_sync import Fake

from pipeline import jobs, records, roads, sources, sync, us_districts, us_people, us_schools, whole_states

NOW = datetime.datetime(2027, 2, 10, 8, tzinfo=datetime.UTC)
CODES = [f"130{n:02}" for n in range(1, 41)]
BOX = [[[[-84.0, 33.0], [-83.0, 33.0], [-83.0, 34.0], [-84.0, 34.0], [-84.0, 33.0]]]]


def zipped(value):
    return gzip.compress(json.dumps(value).encode(), mtime=0)


def schools(count, year="2025-26"):
    return {"years": {"public": year}, "schools": [[n] for n in range(count)]}


class World:
    """A bucket with a site in front of it, and a job whose files we make up."""

    def __init__(self, tmp_path):
        self.store, self.path, self.asked, self.edition = Fake(), tmp_path, [], "2025"
        self.made = {c: schools(100, "2026-27") for c in CODES}
        self.fails = []
        lists = {}
        for code in CODES:
            self.store[f"map/{code}/m.json.gz"] = zipped({"origin": [33.5, -83.5]})
            self.store[f"schools/{code}/0123456789.schools.json.gz"] = zipped(schools(100))
            lists[code] = {"map": "m", "schools": "0123456789"}
        self.store["versions/13.json"] = json.dumps(lists).encode()

    def site(self, name, span=None):
        self.asked.append(name)
        if name not in self.store:
            raise records.Trouble("a source answered 404", name)
        body = self.store[name]
        return (body[span[0] : span[1] + 1] if span else body), len(body)

    def run(self, codes, part, now):
        if self.fails:
            raise self.fails.pop(0)
        for code, value in self.made.items():
            (self.path / f"us/{code}.schools.json.gz").write_bytes(zipped(value))

    def live(self, code=CODES[0]):
        mark = json.loads(self.store["versions/13.json"])[code]["schools"]
        return json.loads(gzip.decompress(self.store[f"schools/{code}/{mark}.schools.json.gz"]))


@pytest.fixture
def world(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    (tmp_path / "raw/us").mkdir(parents=True)
    borders = {c: {"name": c, "state": "GA", "polygons": BOX} for c in CODES}
    (tmp_path / "raw/us/counties.json").write_text(json.dumps(borders))
    (tmp_path / "raw/us/counties.geojson.zip").write_text("")
    made, slept = World(tmp_path), []
    made.slept = slept
    monkeypatch.setattr(jobs.time, "sleep", slept.append)
    monkeypatch.setattr(jobs, "site", made.site)
    plain = jobs.function
    ours = {"us_schools:scheduled": made.run, "us_schools:edition": lambda: made.edition}
    monkeypatch.setattr(jobs, "function", lambda name: ours.get(name) or plain(name))
    return made


PLAN = [{"job": "schools", "part": "all"}]


def note():
    with open("notes/schools-all.json") as f:
        return json.load(f)


def test_what_a_job_made_goes_up_with_one_record(world):
    world.edition = "2026"
    jobs.build("schools")
    assert jobs.upload(world.store, PLAN, NOW) == [] and world.live() == world.made[CODES[0]]
    (run,) = records.read(world.store[records.KEY])["schools"]
    assert (run["ok"], run["counties"], run["files"], run["newest"], run["next"]) == (
        True,
        40,
        40,
        "2026",
        "2027-03-10",
    )
    assert world.store["history/13/" + world.store.names("history/")[0].split("/")[-1]], "the list from before is kept"
    assert "status/storage.json" in world.store


def test_the_same_edition_is_no_work(world):
    jobs.build("schools")
    assert not [n for n in world.asked if n.startswith("map/")] and note()["ok"] and note()["newest"] == "2025"
    before = world.store["versions/13.json"]
    assert jobs.upload(world.store, PLAN, NOW) == [] and world.store["versions/13.json"] == before
    jobs.build("schools", anyway=True)
    assert note()["newest"] == "2026", "started by hand it builds all the same"


def test_files_that_say_the_same_are_not_sent_again(world):
    world.made = {c: schools(100) for c in CODES} | {CODES[3]: schools(101)}
    jobs.build("schools", anyway=True)
    assert [p.name for p in (world.path / "made/schools-all/us").iterdir()] == [f"{CODES[3]}.schools.json.gz"]
    fetched = lambda day, year: {"source": {"date": year, "fetched": day}, "count": 1}
    assert jobs.unchanged(fetched("2027-01-01", "2026"), fetched("2027-04-01", "2026"))
    assert not jobs.unchanged(fetched("2027-01-01", "2026"), fetched("2027-01-01", "2027"))


@pytest.mark.parametrize(
    "spoil, why, says",
    [
        (lambda m: [m.pop(c) for c in CODES[:2]], records.LOOKS_WRONG, "2 of 40 counties are gone"),
        (lambda m: m.clear(), records.LOOKS_WRONG, "nothing was made"),
        (
            lambda m: m.update({c: schools(85, "2026-27") for c in CODES}),
            records.LOOKS_WRONG,
            "4,000 before, 3,400 now",
        ),
        (lambda m: m.update({CODES[5]: schools(49, "2026-27")}), records.LOOKS_WRONG, "13006: 100 before, 49 now"),
        (lambda m: m.update({c: schools(100, "2024-25") for c in CODES}), records.OLD, "from 2024"),
    ],
)
def test_a_large_drop_or_older_data_stops_it_and_what_is_live_stays(world, spoil, why, says):
    spoil(world.made)
    before = dict(world.store)
    with pytest.raises(records.Refused, match=says):
        jobs.build("schools", anyway=True)
    assert note()["reason"] == why and not (world.path / "made/schools-all").exists()
    assert jobs.upload(world.store, PLAN, NOW) == ["schools"]
    changed = {k for k in world.store if world.store[k] != before.get(k)}
    assert changed == {records.KEY, sync.STORED}, "only the record of it"
    hub = GitHub()
    monkey_live(world)
    jobs.tell(PLAN, NOW, hub, "https://x.test/1")
    jobs.tell(PLAN, NOW, hub, "https://x.test/2")
    ((what, _, text),) = hub.did
    assert what == "create" and why in text


def monkey_live(world):
    records.live = lambda: world.store.get(records.KEY)


@pytest.fixture(autouse=True)
def live_list(monkeypatch):
    monkeypatch.setattr(records, "live", lambda: None)


def test_a_small_change_is_normal():
    job = jobs.JOBS["schools"]
    old = {c: schools(100) for c in CODES}
    assert jobs.problems(old, {**old, CODES[0]: schools(60)}, job) == []
    assert jobs.problems(old, {c: old[c] for c in CODES[1:]} | {"13999": schools(1)}, job) != [], (
        "one of 40 is over 2 %"
    )
    assert jobs.problems({CODES[0]: schools(40)}, {CODES[0]: schools(37)}, job) == []


def test_after_a_network_error_it_tries_again_and_goes_on(world):
    world.fails = [urllib.error.URLError("no route"), urllib.error.HTTPError("x", 503, "", {}, None)]
    jobs.build("schools", anyway=True)
    assert note()["ok"] and world.slept == [60, 300]
    world.fails = [ValueError("a bug")]
    with pytest.raises(ValueError):
        jobs.build("schools", anyway=True)
    assert world.slept == [60, 300], "a mistake in the code is not tried again"
    world.fails = [TimeoutError()] * 4
    with pytest.raises(TimeoutError):
        jobs.build("schools", anyway=True)
    assert world.slept == [60, 300, 60, 300, 900] and note()["reason"] == records.NO_ANSWER


def test_what_was_built_but_did_not_arrive_or_was_cut_off_counts_as_failed(world):
    jobs.build("schools", anyway=True)
    (world.path / "made/schools-all").rename(world.path / "elsewhere")
    assert jobs.upload(world.store, PLAN, NOW) == ["schools"]
    (world.path / "notes/schools-all.json").unlink()
    jobs.upload(world.store, PLAN, NOW + datetime.timedelta(seconds=1))
    runs = records.read(world.store[records.KEY])["schools"]
    assert {r["reason"] for r in runs} == {records.LATER_STEP, records.CUT_OFF}
    assert world.live() == schools(100)


def test_one_part_that_fails_does_not_stop_the_others(world):
    def part(name, run):
        folder = world.path / f"made/points-{name}"
        code = {"ky": "21001", "ut": "49001"}[name]
        (folder / "us").mkdir(parents=True)
        (folder / jobs.ALL_WELL).write_text(name)
        for c in (code, "06001"):  # the second is of another state, and is never sent
            (folder / f"us/{c}.points.pack").write_bytes(b"x")
            (folder / f"us/{c}.points.json.gz").write_bytes(zipped({"count": 1}))
        (world.path / "notes").mkdir(exist_ok=True)
        (world.path / f"notes/points-{name}.json").write_text(json.dumps({"job": "points", **run}))

    run = {"start": "2027-02-13T08:00:00Z", "seconds": 60, "ok": True, "newest": "2026-12-17"}
    part("ky", run)
    part("ut", {**run, "ok": False, "reason": records.NO_ANSWER, "newest": None})
    assert jobs.upload(world.store, [{"job": "points", "part": p} for p in ("ky", "ut")], NOW) == ["points"]
    (one,) = records.read(world.store[records.KEY])["points"]
    assert (one["seconds"], one["files"], one["counties"], one["reason"]) == (120, 2, 1, records.NO_ANSWER)
    assert list(json.loads(world.store["versions/21.json"])) == ["21001"]
    assert not {"versions/49.json", "versions/06.json"} & set(world.store)


def test_an_upload_that_fails_says_why(world):
    jobs.build("schools", anyway=True)
    world.store.broken = "schools/"
    before = world.store["versions/13.json"]
    assert jobs.upload(world.store, PLAN, NOW) == ["schools"] and world.store["versions/13.json"] == before
    assert json.loads((world.path / "done/schools.json").read_text())["ok"] is False
    assert (world.path / "done/good.txt").read_text() == ""


def test_the_search_list_goes_up_and_its_name_waits_for_a_person(world, monkeypatch):
    old, new = "aaaaaaaaaa", "bbbbbbbbbb"
    (world.path / "web").mkdir()
    (world.path / jobs.PLACES).write_bytes(zipped({"streets": old, "names": "n", "places": [1]}))
    world.store[f"streets/{old}/mai.json.gz"] = zipped({f"{n} Main St": [] for n in range(50)})
    names = 50

    def run(codes, part, now):
        folder = world.path / f"us/streets/{new}"
        folder.mkdir(parents=True, exist_ok=True)
        (folder / "mai.json.gz").write_bytes(zipped({f"{n} Main St": [] for n in range(names)}))
        (world.path / jobs.PLACES).write_bytes(zipped({"streets": new}))
        return new

    monkeypatch.setattr(jobs, "function", lambda _: run)
    jobs.build("streets")
    plan = [{"job": "streets", "part": "all"}]
    (world.path / jobs.PLACES).write_bytes(zipped({"streets": old, "names": "n", "places": [1]}))
    assert jobs.upload(world.store, plan, NOW) == [] and f"streets/{new}/mai.json.gz" in world.store
    assert jobs.review(plan) == [jobs.PLACES]
    assert jobs.load(jobs.PLACES) == {"streets": new, "names": "n", "places": [1]}
    names = 40
    (world.path / jobs.PLACES).write_bytes(zipped({"streets": old}))
    with pytest.raises(records.Refused, match="lost too many"):
        jobs.build("streets")


def test_new_york_is_looked_at_by_a_person(world):
    (world.path / "public-data/nyc").mkdir(parents=True)
    path = world.path / "public-data/nyc/schools.json.gz"
    path.write_bytes(zipped(schools(70)))
    plain = world.run

    def run(codes, part, now):
        plain(codes, part, now)
        path.write_bytes(zipped(world.town))

    world.run = run
    jobs.function = lambda name, before=jobs.function: run if name.endswith(":scheduled") else before(name)
    world.town = schools(71, "2026-27")
    jobs.build("schools", anyway=True)
    path.write_bytes(zipped(schools(70)))
    jobs.upload(world.store, PLAN, NOW)
    assert jobs.review(PLAN) == ["public-data/nyc/schools.json.gz"] and jobs.load(path) == world.town
    path.write_bytes(zipped(schools(70)))
    world.town = schools(3, "2026-27")
    with pytest.raises(records.Refused, match="public-data/nyc"):
        jobs.build("schools", anyway=True)
    assert not (world.path / "made/schools-all").exists()


def test_when_a_job_is_due():
    day = lambda text: datetime.date.fromisoformat(text)
    run = {"start": "2027-02-10T07:30:00Z", "ok": True, "reason": None}
    failed = lambda why: {**run, "ok": False, "reason": why}
    due = lambda when, *runs: jobs.due("schools", list(runs), day(when))
    assert due("2027-02-10") and not due("2027-02-09") and not due("2027-02-11", run)
    assert due("2027-02-11", failed(records.NO_ANSWER)) and due("2027-02-12", failed("a source answered 503"))
    assert not due("2027-02-13", failed(records.NO_ANSWER)), "not for ever"
    assert not due("2027-02-11", failed(records.LOOKS_WRONG)), "tomorrow that is the same"
    assert due("2027-02-11", {**run, "start": "2027-01-10T07:30:00Z"}), "GitHub left out a day"
    assert not jobs.due("schools", None, day("2027-02-11")), "when we cannot ask, only on its day"
    assert jobs.due("points", [], day("2027-02-13")) and not jobs.due("points", [], day("2027-03-13"))
    assert jobs.next_day(jobs.JOBS["points"], day("2027-02-13")) == "2027-05-13"


def test_no_two_jobs_start_on_the_same_day():
    days = [job.day for job in jobs.JOBS.values()]
    days += [int(cron.split()[2]) for cron in {j["cron"] for j in records.JOBS.values() if j["cron"]}]
    assert len(set(days)) == len(days) and max(days) <= 28, "and each month has that day"


def test_every_job_is_known_everywhere(request):
    for name, job in jobs.JOBS.items():
        assert name in records.JOBS and callable(jobs.function(job.run))
        assert all(callable(jobs.function(f)) for f in (job.edition, job.ready) if f)
        kinds = jobs.endings(name)
        assert job.lists or kinds and all(set(ends) == set(sync.PARTS.get(k, ends)) for k, ends in kinds.items())
        root = request.config.rootpath
        folder = {"points": "pipeline/points", "zones": "sources/zones", "facts": "sources/homes"}.get(name)
        assert not folder or all((root / folder / f"{p}.json").exists() for p in job.parts)


def test_the_key_is_only_in_the_step_that_uploads(request):
    text = (request.config.rootpath / ".github/workflows/data-jobs.yml").read_text()
    parts = dict(re.findall(r"^  (\w+):\n((?:(?:    .*| *#.*)?\n)+)", text.split("\njobs:\n")[1] + "\n", re.M))
    assert set(parts) == {"plan", "fetch", "upload", "review", "tell"}
    assert [n for n, body in parts.items() if "secrets." in body or "environment:" in body] == ["upload"]
    assert [n for n, body in parts.items() if "contents: write" in body] == ["review"]
    assert "vars.DATA_JOBS == 'on'" in parts["upload"] and "refs/heads/main" in parts["upload"]
    assert "github.repository ==" in parts["plan"] and "pull_request" not in text and "workflow_run" not in text
    steps = parts["upload"].split("      - ")
    assert len([s for s in steps if "secrets." in s]) == 1, "no other step of that machine sees it"
    assert all(re.search(r"@[0-9a-f]{40} # v", line) for line in text.splitlines() if "uses:" in line)


def test_a_newer_edition_is_found(monkeypatch):
    there = set()
    monkeypatch.setattr(sources, "exists", lambda url: any(part in url for part in there))
    for module, name in ((us_districts, "YEAR"), (us_districts, "URL"), (us_people, "YEAR")):
        monkeypatch.setattr(module, name, getattr(module, name))
    was = int(us_people.YEAR)
    assert us_districts.edition() == us_districts.YEAR[:4] and us_schools.edition() == us_schools.YEARS["public"][:4]
    assert us_people.edition() == str(was)
    there |= {"TL27_SY2627", f"acsdt5y{was + 1}"}
    assert us_people.edition() == str(was), "its borders are not out yet"
    there.add(f"cb_{was + 1}_us_tract")
    assert us_people.edition() == str(was + 1) == str(us_people.YEAR)
    assert (
        us_districts.edition() == "2026"
        and us_districts.YEAR == "2026-27"
        and us_districts.URL.endswith("TL27_SY2627.zip")
    )
    there.add("PUBLICSCH_2627")
    with pytest.raises(records.Trouble, match="PUBLICSCH_2627") as error:
        us_schools.edition()
    assert error.value.why == records.NEWER


def test_the_day_of_address_points(tmp_path):
    layer = {"conform": {}, "edited": "2020-01-01"}
    edited = lambda page: whole_states.edited(layer, tmp_path, page)
    assert edited({}) == "2020-01-01" and edited({"publication_date": "2026-07-28"}) == "2026-07-28"
    assert edited({"modified": 1798904135000}) == "2027-01-02"
    (tmp_path / "about.json").write_text('{"edited": 1797529882266}')
    assert edited({"modified": 1798904135000}) == "2026-12-17"


def test_a_download_whose_connection_broke_is_tried_again(monkeypatch):
    slept, answers = [], [urllib.error.URLError("no route"), TimeoutError(), None]

    def reply(*_, **__):
        if answer := answers.pop(0):
            raise answer
        return type("Reply", (), {"read": lambda _: b"ok"})()

    monkeypatch.setattr(sources.time, "sleep", slept.append)
    monkeypatch.setattr(sources.urllib.request, "urlopen", reply)
    assert sources.download("https://example.org") == b"ok" and slept == [5, 15]
    answers[:] = [urllib.error.HTTPError("x", 404, "", {}, None), urllib.error.HTTPError("x", 403, "", {}, None)]
    assert sources.exists("https://example.org") is False
    with pytest.raises(urllib.error.HTTPError):
        sources.exists("https://example.org")


def test_only_counties_with_newer_streets_get_new_main_roads(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    (tmp_path / "us").mkdir()
    store, built = {}, []
    for code, streets, main in (("13001", "2027-01-05", "2026-12-30"), ("13003", "2026-12-30", "2026-12-30")):
        (tmp_path / f"us/{code}.ways.json.gz").write_bytes(zipped({"updated": streets}))
        store[f"roads/{code}/r.roads.json.gz"] = zipped({"updated": main})
        store[f"ways/{code}/w.ways.pack"] = b"streets"
    (tmp_path / "us/13005.ways.json.gz").write_bytes(zipped({"updated": "2026-12-30"}))
    store["ways/13005/w.ways.pack"] = b"streets"
    monkeypatch.setattr(jobs, "site", lambda name, span=None: (store[name], len(store[name])))
    monkeypatch.setattr(
        roads, "build", lambda code: built.append((code, (tmp_path / f"us/{code}.ways.pack").read_bytes()))
    )
    live = {
        "13001": {"ways": "w", "roads": "r"},
        "13003": {"ways": "w", "roads": "r"},
        "13005": {"ways": "w"},
        "13007": {},
    }
    roads.scheduled(list(live), "all", live)
    assert built == [("13001", b"streets"), ("13005", b"streets")], "one is newer, and one has none yet"
    assert (tmp_path / "us/13003.roads.json.gz").exists() and not list(tmp_path.glob("us/*.pack"))
