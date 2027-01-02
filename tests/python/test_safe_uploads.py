"""Several uploads at once, broken files on the live site, and files that nobody needs any more. A bucket in memory, no network, no waiting."""

import datetime
import gzip
import io
import json
import random
import urllib.error

import pytest
from test_sync import OLD, Fake, county

from pipeline import live, records, sync

NOW = datetime.datetime(2027, 6, 1, tzinfo=datetime.UTC)
LIST = "versions/13.json"


@pytest.fixture(autouse=True)
def no_waiting(tmp_path, monkeypatch):
    slept = []
    monkeypatch.setattr(records.time, "sleep", slept.append)
    monkeypatch.chdir(tmp_path)
    return slept


class Meanwhile(Fake):
    """Somebody else does something the moment a file with this in its name is written."""

    when, other = "", None

    def put(self, key, body, cache):
        if self.other and self.when in key:
            other, self.other = self.other, None
            other()
        super().put(key, body, cache)


def folder(tmp_path, name, *codes, text="one"):
    (tmp_path / name).mkdir(exist_ok=True)
    for code in codes:
        county(tmp_path / name, code, text)
    return str(tmp_path / name)


def now_live(store):
    return json.loads(store[LIST])


def test_two_uploads_of_one_state_at_once_are_both_in_the_list(tmp_path):
    store = Meanwhile()
    sync.sync(store, folder(tmp_path, "us", "13001"), {}, "t0")
    first = folder(tmp_path, "first", "13089")
    second = folder(tmp_path, "second", "13121")
    store.when, store.other = "map/13089", lambda: sync.sync(store, second, {}, "t1")
    sync.sync(store, first, {}, "t2")
    assert sorted(now_live(store)) == ["13001", "13089", "13121"]


def test_the_first_two_uploads_of_a_new_state_at_once(tmp_path):
    store = Meanwhile()
    second = folder(tmp_path, "second", "13121")
    store.when, store.other = "map/13089", lambda: sync.sync(store, second, {}, "t1")
    sync.sync(store, folder(tmp_path, "first", "13089"), {}, "t2")
    assert sorted(now_live(store)) == ["13089", "13121"]


def test_only_what_this_upload_changed_is_added_again(tmp_path):
    """The folder here has old prices. They were live when it began, so it is not about them, and the new ones of somebody else stay."""
    store, here = Meanwhile(), folder(tmp_path, "us", "13089")
    sync.sync(store, here, {}, "t0")
    other = folder(tmp_path, "other", "13089")
    (tmp_path / "other/13089.around.json.gz").write_text("new prices")
    (tmp_path / "us/13089.find.json.gz").write_text("new search list")
    before = now_live(store)["13089"]
    store.when, store.other = "find/", lambda: sync.sync(store, other, {}, "t1", parts={"around": ("around.json.gz",)})
    sync.sync(store, here, {}, "t2")
    after = now_live(store)["13089"]
    assert after["map"] == before["map"]
    assert after["find"] != before["find"] and after["around"] != before["around"], "both changes"


def test_every_list_that_was_live_is_kept_even_from_the_same_second(tmp_path):
    store, was = Meanwhile(), []
    sync.sync(store, folder(tmp_path, "us", "13001"), {}, "t0")
    was.append(store[LIST])

    def other():
        sync.sync(store, folder(tmp_path, "second", "13121"), {}, "t1")
        was.append(store[LIST])

    store.when, store.other = "map/13089", other
    sync.sync(store, folder(tmp_path, "first", "13089"), {}, "t1")
    assert {store[n] for n in store.names("history/13/")} == set(was)


def test_a_new_map_and_heights_for_the_old_one_do_not_go_together():
    store = Fake({LIST: b'{"13089":{"map":"a","near":"n"}}'})
    raw, tag = store.read(LIST)
    store[LIST] = b'{"13089":{"map":"b","near":"n"}}'
    with pytest.raises(records.Trouble, match="13089") as error:
        sync.publish(store, "13", raw, tag, {"13089": {"map": "a", "near": "n", "roofs": "r"}})
    assert error.value.why == records.CLASH and now_live(store) == {"13089": {"map": "b", "near": "n"}}
    sync.publish(store, "13", raw, tag, {"13089": {"map": "a", "near": "new"}})
    assert now_live(store) == {"13089": {"map": "b", "near": "new"}}, "what does not go by a building's place may"


def test_it_gives_up_when_others_are_always_quicker():
    class Busy(Fake):
        def replace(self, key, body, cache, tag):
            return None if key == LIST else super().replace(key, body, cache, tag)

    store = Busy({LIST: b"{}"})
    with pytest.raises(records.Trouble) as error:
        sync.publish(store, "13", *store.read(LIST), {"13089": {"map": "a"}})
    assert error.value.why == records.BUSY and store[LIST] == b"{}"


def test_going_back_keeps_what_somebody_else_publishes_at_that_moment():
    store = Meanwhile(
        {"history/13/2027-01-06.json": b'{"13089":{"map":"a"}}', LIST: b'{"13089":{"map":"b"},"13121":{"map":"x"}}'}
    )

    def other():
        raw, tag = store.read(LIST)
        sync.publish(store, "13", raw, tag, {**json.loads(raw), "13001": {"map": "new"}}, "2027-02-01")

    store.when, store.other = "history/", other
    sync.back(store, "13", "2027-01-06", "2027-02-02")
    assert now_live(store) == {"13089": {"map": "a"}, "13001": {"map": "new"}}


def test_two_jobs_that_end_at_once_are_both_on_the_public_list():
    run = {"start": "2027-01-08T08:41:00Z", "seconds": 1, "ok": True}
    store = Meanwhile()

    def other():
        store[records.KEY] = json.dumps(records.public({"water": [records.clean(run)]}, NOW)).encode()

    class Late(Meanwhile):
        def replace(self, key, body, cache, tag):
            if store.other:
                store.other, todo = None, store.other
                todo()
            return super().replace(key, body, cache, tag)

    store.__class__, store.other = Late, other
    records.put("sold", run)
    assert records.send(store, at=NOW) == 1 and not records.waiting()
    jobs = records.read(store[records.KEY])
    assert len(jobs["sold"]) == len(jobs["water"]) == 1


class Site(Meanwhile):
    """A bucket with a live site in front. spoil(name, body) changes what that gives out, or raises."""

    spoil = staticmethod(lambda name, body: body)

    def fetch(self, name, span=None):
        body = self.get(name)
        if body is None:
            raise urllib.error.HTTPError(name, 404, "", {}, io.BytesIO())
        body = self.spoil(name, body)
        return (body[span[0] : span[1] + 1] if span else body), len(body)

    def seen(self, files):
        return live.seen(files, self.fetch)


def answer(code):
    def spoil(name, body):
        raise urllib.error.HTTPError(name, code, "", {}, io.BytesIO())

    return spoil


def two_versions(tmp_path):
    """A site with one version live, and a folder with the next."""
    store, here = Site(), folder(tmp_path, "us", "13089", "13121")
    sync.sync(store, here, {}, "2027-01-01")
    return store, folder(tmp_path, "us", "13089", text="two"), store[LIST]


@pytest.mark.parametrize(
    "spoil",
    [lambda name, body: body[:-1], lambda name, body: body if "around" in name else b"<html>", answer(404)],
)
def test_after_a_broken_file_the_version_from_before_is_live_again(tmp_path, spoil):
    store, here, before = two_versions(tmp_path)
    store.spoil = spoil
    touched = set()
    with pytest.raises(records.Trouble, match="live again") as error:
        sync.sync(store, here, {}, "2027-01-02", touched=touched)
    assert error.value.why == records.WENT_BACK in records.WORDS and store[LIST] == before and not touched
    assert {store[n] for n in store.names("history/")} == {before}, "nobody goes back to the broken one"
    store.spoil = Site.spoil
    sync.sync(store, here, {}, "2027-01-03")
    assert store[LIST] != before, "and the next upload sends it again"


def test_a_broken_first_upload_of_a_state_leaves_an_empty_list(tmp_path):
    store = Site()
    store.spoil = answer(404)
    with pytest.raises(records.Trouble, match="live again"):
        sync.sync(store, folder(tmp_path, "us", "13089"), {}, "t")
    assert store[LIST] == b"{}"


def test_nothing_goes_back_over_what_somebody_else_published_since(tmp_path):
    store, here, _ = two_versions(tmp_path)
    theirs = b'{"13001":{"map":"theirs"}}'

    def spoil(name, body):
        store[LIST] = theirs
        return b"broken"

    store.spoil = spoil
    with pytest.raises(records.Trouble, match="Somebody else") as error:
        sync.sync(store, here, {}, "t")
    assert error.value.why == records.NOT_BACK and store[LIST] == theirs


@pytest.mark.parametrize("code", [429, 503])
def test_a_site_without_an_answer_says_nothing_about_the_files(tmp_path, code):
    store, here, before = two_versions(tmp_path)
    store.spoil = answer(code)
    with pytest.raises(records.Trouble, match="not checked") as error:
        sync.sync(store, here, {}, "t")
    assert error.value.why == records.NOT_SEEN and store[LIST] != before, "it stays live"


def test_a_slow_cache_is_no_broken_file(tmp_path, no_waiting):
    """An old list is not even looked at, and a "not found" that is kept for a minute is asked about for longer than that."""
    store, here, before = two_versions(tmp_path)
    asked = []

    def spoil(name, body):
        asked.append(name)
        if sum(no_waiting) < 60:
            answer(404)(name, body)
        return body

    store.spoil = spoil
    sync.sync(store, here, {}, "t")
    assert store[LIST] != before and not [n for n in asked if n.startswith("versions")]
    assert sum(live.WAITS) > 60


def test_some_files_of_each_kind_are_looked_at(tmp_path):
    for n in range(1, 6):
        for end in ("pack", "json.gz", "near.json.gz"):
            (tmp_path / f"1300{n}.{end}").write_text("x" * n)
    files = [(f"map/1300{n}/m.{e}", str(tmp_path / f"1300{n}.{e}")) for n in range(1, 6) for e in ("pack", "json.gz")]
    files += [(f"near/1300{n}/m.near.json.gz", str(tmp_path / f"1300{n}.near.json.gz")) for n in range(1, 6)]
    assert [n for n, _ in live.some(files)] == [
        "map/13001/m.pack",
        "map/13001/m.json.gz",
        "map/13005/m.pack",
        "map/13005/m.json.gz",
        "near/13001/m.near.json.gz",
        "near/13005/m.near.json.gz",
    ]


def test_a_file_the_game_cannot_open_is_never_sent(tmp_path):
    class Checked(Site):
        opens = staticmethod(live.opens)

    store, path = Checked(), tmp_path / "13089.sold.json.gz"
    send = lambda: sync.sync(store, str(tmp_path), {}, "t", {"sold": ("sold.json.gz",)}, lambda _: {"13": ["13089"]})
    for bad in ({"squares": {"0_0": "no list"}}, {"squares": {"0_0": [["x", 1]] * 9}}, ["no table"]):
        path.write_bytes(gzip.compress(json.dumps(bad).encode()))
        with pytest.raises(records.Trouble, match="Nothing was sent") as error:
            send()
        assert error.value.why == records.LOOKS_WRONG and not store
    path.write_bytes(gzip.compress(b"{}")[:-9])
    with pytest.raises(records.Trouble, match="Nothing was sent"):
        send()
    path.write_bytes(gzip.compress(json.dumps({"source": "Made up", "squares": {}}).encode()))
    assert send()[0] == 1 and now_live(store)["13089"]["sold"]


def test_no_kind_is_forgotten_by_the_games_checks(request):
    text = (request.config.rootpath / "tools/opens.mjs").read_text()
    assert [k for k in (*sync.PARTS, "sold", "facts") if f"\n  {k}: [" not in text] == []


def test_without_the_right_node_nothing_is_sent(tmp_path, monkeypatch):
    monkeypatch.setenv("PATH", str(tmp_path))
    with pytest.raises(records.Trouble, match="Nothing was sent"):
        live.opens([("near/13001/m.near.json.gz", "x")])


def mark(n):
    return f"{n:010x}"


def name(code, n):
    return f"near/{code}/{mark(n)}.near.json.gz"


def listing(**files):
    return json.dumps({code[1:]: {"near": mark(n)} for code, n in files.items()}).encode()


def old_bucket():
    """Seven versions a month apart, the newest live, and file 99 that no list names."""
    store = Fake({LIST: listing(c13089=7)})
    for month in range(1, 7):
        store[f"history/13/2026-{month:02}-01T000000Z.json"] = listing(c13089=month)
    for n in (*range(1, 8), 99):
        store[name("13089", n)] = b"x"
    return store


def test_only_files_that_no_live_or_kept_version_needs_are_listed():
    store = old_bucket()
    store["streets/0123456789/abc.json.gz"] = store["status/jobs.json"] = b"x"
    store[name("06001", 1)] = b"x"  # a state without a list: its first upload may be running
    before = dict(store)
    found = [f[0] for f in sync.unused(store, now=NOW)["13"]]
    assert found == ["history/13/2026-01-01T000000Z.json", name("13089", 1), name("13089", 99)], "the last five stay"
    assert dict(store) == before and list(sync.unused(store, now=NOW)) == ["13"]
    assert sync.unused(store, ["06"], NOW) == {}
    recent = datetime.datetime(2026, 3, 1, tzinfo=datetime.UTC)
    assert [f[0] for f in sync.unused(store, now=recent)["13"]] == [name("13089", 99)], "and 90 days of versions"


def test_a_young_file_waits():
    store = old_bucket()
    store.dates = {name("13089", 99): NOW - datetime.timedelta(days=sync.WAIT_DAYS - 1)}
    assert name("13089", 99) not in [f[0] for f in sync.unused(store, now=NOW)["13"]]


def test_whatever_happens_no_needed_file_is_listed_or_deleted():
    roll = random.Random(224)
    for _ in range(200):
        store = Fake()
        versions = [{f"1300{c}": {"near": mark(roll.randrange(30))} for c in range(1, 4)} for _ in range(12)]
        store[LIST] = json.dumps(versions[0]).encode()
        for n, v in enumerate(versions[1:]):
            day = NOW - datetime.timedelta(days=roll.randrange(300))
            store[f"history/13/{day:%Y-%m-%dT%H%M%SZ}{'b' * n}.json"] = json.dumps(v).encode()
        for c in range(1, 4):
            for n in range(30):
                store[name(f"1300{c}", n)] = b"x"
        everything = set(store)
        listed = {f[0] for of in sync.unused(store, now=NOW).values() for f in of}
        sync.clean(store, now=NOW)
        assert everything - set(store) == listed, "what was listed, and nothing else"
        lists = store.names("history/")
        assert LIST in store and len(lists) >= sync.KEEP_LAST
        limit = f"{NOW - datetime.timedelta(days=sync.KEEP_DAYS):%Y-%m-%d}"
        assert all(n in store for n in everything if n.startswith("history/") and n.split("/")[-1][:10] >= limit)
        for of in (LIST, *lists):
            for code, parts in json.loads(store[of]).items():
                assert f"near/{code}/{parts['near']}.near.json.gz" in store, "every kept version can come back whole"


def test_what_an_upload_brings_back_while_cleaning_stays():
    store = old_bucket()
    plain = store.delete

    def delete(key):  # the moment the first one goes, somebody sends file 99 again
        store.dates = {name("13089", 99): NOW}
        plain(key)

    store.delete = delete
    sync.clean(store, now=NOW)
    assert name("13089", 99) in store and name("13089", 1) not in store
    store = old_bucket()
    found = sync.unused(store, now=NOW)
    store[LIST] = listing(c13089=99)  # published after the list of unused files was made
    with pytest.MonkeyPatch.context() as m:
        m.setattr(sync, "unused", lambda *_: found)
        sync.clean(store, now=NOW)
    assert name("13089", 99) in store


def test_deleting_needs_its_flag_and_listing_deletes_nothing(monkeypatch, capsys):
    store = old_bucket()
    monkeypatch.setattr(sync, "R2", lambda: store)
    monkeypatch.setattr(records, "now", lambda: NOW)
    before = dict(store)
    for args in (["clean"], ["clean", "13"], ["clean", "GA", "--delete"]):
        with pytest.raises(SystemExit):
            sync.main(args)
    sync.main(["unused", "13"])
    assert dict(store) == before and "3 files" in capsys.readouterr().out
    sync.main(["clean", "06", "--delete"])
    assert dict(store) == before
    sync.main(["clean", "13", "--delete"])
    assert set(before) - set(store) == {"history/13/2026-01-01T000000Z.json", name("13089", 1), name("13089", 99)}


@pytest.fixture
def r2(monkeypatch):
    """Our R2 with made-up settings. Its answers are written down beforehand, in the form boto3 knows."""
    from botocore.stub import Stubber

    for key in ("ACCOUNT", "BUCKET", "KEY_ID", "SECRET"):
        monkeypatch.setenv(f"R2_{key}", "made-up")
    store = sync.R2()
    with Stubber(store.s3) as answers:
        yield store, answers
        answers.assert_no_pending_responses()


SENT = {"Bucket": "made-up", "Key": LIST, "Body": b"new", "CacheControl": "c", "ContentType": "application/json"}


def test_r2_gets_the_condition(r2):
    store, answers = r2
    answers.add_response("put_object", {"ETag": '"2"'}, {**SENT, "IfMatch": '"1"'})
    assert store.replace(LIST, b"new", "c", '"1"') == '"2"'
    answers.add_response("put_object", {"ETag": '"1"'}, {**SENT, "IfNoneMatch": "*"})
    assert store.replace(LIST, b"new", "c", None) == '"1"'


@pytest.mark.parametrize("there, tag", [(b"theirs", None), (b"new", '"2"')])
def test_r2_says_no_and_whose_list_is_there(r2, there, tag):
    """The same bytes are our own: the answer to our first try got lost, and boto3 sent it again."""
    store, answers = r2
    answers.add_client_error("put_object", "PreconditionFailed", http_status_code=412)
    answers.add_response("get_object", {"ETag": '"2"', "Body": io.BytesIO(there)})
    assert store.replace(LIST, b"new", "c", '"1"') == tag


def test_r2_too_busy_is_asked_again_and_other_errors_are_errors(r2):
    store, answers = r2
    answers.add_client_error("put_object", "TooManyRequests", http_status_code=429)
    answers.add_response("put_object", {"ETag": '"2"'})
    assert store.replace(LIST, b"new", "c", '"1"') == '"2"'
    answers.add_client_error("put_object", "AccessDenied", http_status_code=403)
    with pytest.raises(store.s3.exceptions.ClientError):
        store.replace(LIST, b"new", "c", '"1"')


def test_r2_knows_when_a_file_was_written(r2):
    store, answers = r2
    answers.add_response("head_object", {"LastModified": OLD})
    answers.add_client_error("head_object", "404", http_status_code=404)
    answers.add_response("delete_object", {}, {"Bucket": "made-up", "Key": LIST})
    assert store.changed(LIST) == OLD and store.changed(LIST) is None
    store.delete(LIST)
