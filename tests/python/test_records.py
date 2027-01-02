import datetime
import glob
import gzip
import http.client
import json
import re
import urllib.error

import pytest
import urllib3
from test_sync import Fake

from pipeline import records, sync

NOW = datetime.datetime(2027, 1, 20, 12, tzinfo=datetime.UTC)
RUN = {
    "start": "2027-01-08T08:41:00Z",
    "seconds": 90,
    "ok": True,
    "reason": None,
    "counties": 9,
    "files": 9,
    "bytes": 4000,
    "newest": "2025-09-30",
    "next": "2027-02-08",
}
FAILED = {**RUN, "ok": False, "reason": records.NO_ANSWER}


class Bucket(Fake):
    def get(self, key):
        return dict.get(self, key)


@pytest.fixture(autouse=True)
def own_folder(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)


def written():
    return [run for _, _, run in records.waiting()]


def test_a_job_writes_what_it_changed(tmp_path):
    (tmp_path / "us").mkdir()
    (tmp_path / "us/01001.near.json.gz").write_text("old")
    with records.job("near", newest=lambda files: records.inside(files, lambda d: d["updated"])) as done:
        for code, day in (("01003", "2026-11-30"), ("01005", "2026-12-01")):
            with gzip.open(f"us/{code}.near.json.gz", "wt") as f:
                json.dump({"updated": day}, f)
    (run,) = written()
    assert done.files == run["files"] == run["counties"] == 2, "not the one that was there"
    assert run["ok"] and run["reason"] is None and run["newest"] == "2026-12-01" and run["bytes"] > 0
    assert run["next"] is None, "nobody knows when a person does it again"


@pytest.mark.parametrize(
    "error, why",
    [
        (urllib.error.HTTPError("https://x.test/?key=made-up", 503, "busy", {}, None), "a source answered 503"),
        (urllib.error.URLError("no route"), records.NO_ANSWER),
        (urllib3.exceptions.ReadTimeoutError(None, "https://x.test", "slow"), records.NO_ANSWER),
        (http.client.IncompleteRead(b""), records.NO_ANSWER),
        (KeyboardInterrupt(), records.STOPPED),
        (records.Refused(records.LOOKS_WRONG, "09190 count: 9 before"), records.LOOKS_WRONG),
        (records.Trouble(records.TOO_LARGE, "06 would"), records.TOO_LARGE),
        (ValueError("/Users/somebody/secret"), records.BROKE),
        (SystemExit("Not set: R2_BUCKET"), records.BROKE),
    ],
)
def test_a_failed_job_says_why_in_our_words_and_still_fails(error, why):
    with pytest.raises(type(error)), records.job("sold"):
        raise error
    (run,) = written()
    assert not run["ok"] and run["reason"] == why and run["next"]
    text = open(glob.glob("raw/records/*")[0]).read()
    assert not re.search("somebody|x.test|made-up|09190|R2_", text)


def test_ending_early_on_purpose_is_no_failure():
    with pytest.raises(SystemExit), records.job("sold"):
        raise SystemExit(0)
    assert written()[0]["ok"]


def test_some_counties_that_failed_are_counted():
    with records.job("water") as done:
        done.missed(0)
    with records.job("addr") as done:
        done.missed(1)
    assert {r["reason"] for r in written()} == {None, "1 county did not work"}


def test_a_trial_or_a_quiet_round_leaves_nothing():
    with records.job("trees", real=False):
        pass
    with records.job("upload") as done:
        done.skip = True
    assert not written()


def test_an_unreadable_date_does_not_spoil_good_work(tmp_path):
    (tmp_path / "us").mkdir()
    with records.job("near", newest=lambda files: 1 / 0):
        (tmp_path / "us/01001.near.json.gz").write_text("x")
    assert written()[0]["ok"] and written()[0]["newest"] is None


def test_new_york_is_compared_by_content(tmp_path):
    (tmp_path / "public-data/nyc").mkdir(parents=True)
    same, other = (tmp_path / "public-data/nyc" / n for n in ("a.json.gz", "b.json.gz"))
    same.write_text("x")
    other.write_text("x")
    with records.job("new-york"):
        same.unlink()
        same.write_text("x")
        other.write_text("y")
    assert written()[0]["files"] == 1


def test_only_known_words_dates_and_numbers_are_published():
    bad = {**FAILED, "reason": "at /Users/somebody", "newest": "yesterday", "bytes": "many", "host": "my-mac"}
    good = records.clean(bad)
    assert good["reason"] == records.BROKE and good["newest"] is None and good["bytes"] is None and "host" not in good
    for broken in (None, [], {}, {**RUN, "start": "now"}, {**RUN, "ok": "yes"}):
        assert records.clean(broken) is None
    assert records.clean(RUN) == RUN


def test_when_it_runs_next():
    at = lambda *day: datetime.datetime(*day, tzinfo=datetime.UTC)
    assert records.next_run("41 8 8 * *", at(2027, 1, 8, 8)) == "2027-01-08"
    assert records.next_run("41 8 8 * *", at(2027, 1, 8, 9)) == "2027-02-08"
    assert records.next_run("41 8 8 * *", at(2026, 12, 31)) == "2027-01-08"
    assert records.next_run(None, NOW) is None


def test_the_last_day_a_date_can_mean():
    assert [str(records.last_day(d)) for d in ("2024", "2026-02", "2026-12", "2026-12-03")] == [
        "2024-12-31",
        "2026-02-28",
        "2026-12-31",
        "2026-12-03",
    ]
    assert not records.is_date("2025-26") and not records.is_date("2026-02-30")


def test_the_schedules_are_those_of_the_workflows(request):
    root = request.config.rootpath / ".github/workflows"
    crons = {re.search(r'cron: "(.+?)"', (root / f"{n}.yml").read_text())[1] for n in ("ingest", "update")}
    assert crons == {j["cron"] for j in records.JOBS.values() if j["cron"]}
    used = {n for f in root.glob("*.yml") for n in re.findall(r"([\w-]+)=\$\{\{ needs", f.read_text())}
    assert used == {n for n, j in records.JOBS.items() if j["cron"]}


def test_every_job_that_is_started_has_an_entry(request):
    code = "".join(p.read_text() for p in (request.config.rootpath / "pipeline").glob("*.py") if p.stem != "records")
    started = set(re.findall(r'(?:records\.job\(|recorded\(store, )"([\w-]+)"', code))
    assert started == set(records.JOBS)


def test_ten_runs_are_kept_and_the_same_one_counts_once():
    runs = {}
    for day in range(1, 15):
        runs = records.add(runs, [("sold", {**RUN, "start": f"2027-01-{day:02}T00:00:00Z"})] * 2)
    assert len(runs["sold"]) == 10 and runs["sold"][0]["start"].startswith("2027-01-14")


def test_records_go_up_once_and_keep_those_that_are_there():
    store = Bucket()
    records.put("sold", RUN)
    assert records.send(store, at=NOW) == 1 and not glob.glob("raw/records/*")
    by_hand = {**RUN, "next": None}
    records.put("water", by_hand)
    records.send(store, at=NOW)
    jobs = {j["id"]: j for j in json.loads(store[records.KEY])["jobs"]}
    assert jobs["sold"]["runs"] == [RUN] and jobs["water"]["runs"] == [by_hand] and jobs["names"]["runs"] == []
    assert jobs["sold"]["where"] == "On GitHub" and jobs["water"]["where"] == "By hand"
    store.order = ()
    assert records.send(store, at=NOW) == 0 and not store.order, "nothing new, nothing sent"


def test_a_broken_list_or_record_stops_nothing(tmp_path):
    store = Bucket({records.KEY: b"<html>"})
    records.put("sold", RUN)
    (tmp_path / "raw/records/x.json").write_text("{")
    (tmp_path / "raw/records/y.json").write_text('{"job": "unknown", "start": 1}')
    assert records.send(store, at=NOW) == 1
    assert records.read(store[records.KEY])["sold"] == [RUN]


def test_github_knows_of_a_failure_the_job_could_not_write_down():
    at = datetime.datetime(2027, 1, 8, 9, tzinfo=datetime.UTC)
    settle = lambda runs, result: records.settle({"sold": runs} if runs else {}, {"sold": result}, at)["sold"]
    (blank,) = settle([], "failure")
    assert blank["reason"] == records.CUT_OFF and blank["start"] == "2027-01-08T09:00:00Z"
    assert settle([FAILED], "failure") == [FAILED]
    assert [r["reason"] for r in settle([RUN], "cancelled")] == [records.LATER_STEP]
    assert settle([RUN], "success") == settle([RUN], "skipped") == [RUN]
    old = {**RUN, "start": "2026-12-08T08:41:00Z"}
    assert [r["ok"] for r in settle([old], "failure")] == [False, True], "last month's run stays as it was"


def test_what_is_wrong_with_a_job():
    wrong = lambda name, *runs, at=NOW: " ".join(records.troubles(name, list(runs), at))
    assert records.troubles("sold", None, NOW) is None
    assert wrong("sold", RUN) == ""
    assert "did not work: a source did not answer" in wrong("sold", FAILED, RUN)
    late = datetime.datetime(2027, 2, 12, tzinfo=datetime.UTC)
    assert "should have run on 2027-02-08" in wrong("sold", RUN, at=late)
    assert wrong("sold", RUN, at=late - datetime.timedelta(days=1)) == ""
    assert "newest data is from 2023" in wrong("sold", {**RUN, "newest": "2023"})
    assert "newest data is from 2023" in wrong("sold", {**RUN, "newest": None}, {**RUN, "newest": "2023"})
    assert wrong("water", {**FAILED, "newest": None, "next": None}) == "", "a person saw that themselves"


class GitHub:
    def __init__(self, *issues):
        self.issues, self.did = list(issues), []

    def __call__(self, *args, text=None):
        if args[1] == "list":
            return json.dumps(
                [
                    {"number": n, "title": t, "author": {"login": who}, "body": body}
                    for n, (t, who, *body) in enumerate(self.issues, 1)
                    for body in ["".join(body)]
                ]
            )
        self.did.append((*args[1:3], text))
        if args[1] == "create":
            self.issues.append((args[3], "app/github-actions", text))
        if args[1] == "edit":
            self.issues[int(args[2]) - 1] = (*self.issues[int(args[2]) - 1][:2], text)


TITLE = "Data job needs a look: Homes sold"


def test_one_issue_that_opens_once_and_closes_when_it_works_again():
    hub = GitHub((TITLE, "somebody-else"))
    records.tell({"sold": [FAILED]}, NOW, hub, "https://x.test/run")
    records.tell({"sold": [FAILED]}, NOW, hub)
    ((what, _, text),) = hub.did
    assert what == "create" and "did not work" in text and "https://x.test/run" in text and "make sold" in text
    records.tell({}, NOW, hub)
    assert len(hub.did) == 1, "knowing nothing is no reason to close it"
    records.tell({"sold": [RUN]}, NOW, hub)
    assert [d[:2] for d in hub.did[1:]] == [("close", "2")], "and not the one somebody else wrote"


def test_an_open_issue_is_brought_up_to_date_and_no_second_one_opens():
    hub = GitHub()
    records.tell({"schools": [FAILED]}, NOW, hub, "https://x.test/1", {"schools"})
    records.tell({"schools": [FAILED]}, NOW, hub, "https://x.test/2", {"schools"})
    assert [d[0] for d in hub.did] == ["create"] and "the workflow data jobs, with the name schools" in hub.did[0][2]
    records.tell({"schools": [{**FAILED, "reason": records.OLD}]}, NOW, hub, "https://x.test/3", {"schools"})
    (what, number, text) = hub.did[1]
    assert (
        (what, number) == ("edit", "1") and records.OLD in text and "https://x.test/3" in text and len(hub.issues) == 1
    )


def test_a_job_of_the_daily_workflow_is_known_by_its_next_day():
    by_hand = {**RUN, "start": "2027-01-15T00:00:00Z", "next": None}
    wrong = lambda *runs, at: " ".join(records.troubles("schools", list(runs), at))
    day = lambda month, n: datetime.datetime(2027, month, n, tzinfo=datetime.UTC)
    assert "did not work" in wrong(FAILED, at=day(1, 20)) and not wrong({**FAILED, "next": None}, at=day(1, 20))
    assert "should have run on 2027-02-08" in wrong(by_hand, RUN, at=day(2, 12)), (
        "a run by hand before that day changes nothing"
    )
    assert not wrong({**by_hand, "start": "2027-02-09T00:00:00Z"}, RUN, at=day(2, 12)), "one after it does"
    where = lambda *runs: {j["id"]: j["where"] for j in records.public({"schools": list(runs)}, NOW)["jobs"]}["schools"]
    assert where() == where(by_hand) == records.HAND and where(RUN) == records.GITHUB


def test_the_check_on_github_adds_its_own_run_to_the_public_list(monkeypatch):
    got = {}
    monkeypatch.setattr(records, "live", lambda: json.dumps(records.public({"water": [RUN]}, NOW)).encode())
    monkeypatch.setattr(records, "tell", lambda runs, at, log: got.update(runs))
    records.put("sold", FAILED)
    records.main(["tell", "sold=failure"])
    assert got["water"] == [RUN] and not got["sold"][0]["ok"]
    with pytest.raises(SystemExit):
        records.main([])


def test_an_upload_records_itself_and_counts_even_when_that_fails(capsys):
    store = Bucket()
    with sync.recorded(store, "sold-upload") as done:
        done.changed(2, 3, 400)
    (run,) = records.read(store[records.KEY])["sold-upload"]
    assert (run["counties"], run["files"], run["bytes"]) == (2, 3, 400)
    store.broken = "status"
    with sync.recorded(store, "upload"):
        pass
    assert "go with the next upload" in capsys.readouterr().out and len(written()) == 1
    store.broken = ""
    with pytest.raises(OSError), sync.recorded(store, "upload"):
        raise OSError("network")
    assert len(records.read(store[records.KEY])["upload"]) >= 1 and not written()


def test_a_round_of_the_uploader_says_which_counties_changed(tmp_path, monkeypatch):
    from test_sync import county

    (tmp_path / "us").mkdir()
    (tmp_path / "raw/us").mkdir(parents=True)
    (tmp_path / "web").mkdir()
    with gzip.open(sync.PLACES, "wt") as f:
        f.write("{}")
    county(tmp_path / "us", "13089")
    county(tmp_path / "us", "13121")
    store, slept = Bucket(), []
    monkeypatch.setattr(sync, "R2", lambda: store)

    def sleep(_):
        slept.append(1)
        if len(slept) == 2:
            raise KeyboardInterrupt

    monkeypatch.setattr(sync.time, "sleep", sleep)
    with pytest.raises(KeyboardInterrupt):
        sync.main(["watch"])
    (run,) = records.read(store[records.KEY])["upload"]
    assert run["counties"] == 2 and run["files"] == 8 and run["ok"], "and the round that found nothing left none"
