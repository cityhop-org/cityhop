import datetime
import hashlib
import json

import pytest

from pipeline import sync


OLD = datetime.datetime(2026, 1, 1, tzinfo=datetime.UTC)


class Fake(dict):
    """A bucket in memory that notes the order of uploads. Like R2 it writes with a condition in one step: replace() says None when the
    file has another tag by now."""

    order, broken, dates = (), "", {}

    def put(self, key, body, cache):
        if self.broken and self.broken in key:
            raise OSError("network")
        self[key] = body
        self.order = (*self.order, key)

    def read(self, key):
        body = self.get(key)
        return body, None if body is None else hashlib.md5(body).hexdigest()

    def replace(self, key, body, cache, tag):
        if self.read(key)[1] != tag:
            return self.read(key)[1] if self.get(key) == body else None
        self.put(key, body, cache)
        return self.read(key)[1]

    def delete(self, key):
        del self[key]

    def changed(self, key):
        return self.dates.get(key, OLD) if key in self else None

    def size(self):
        return sum(map(len, self.values()))

    def listed(self):
        return [(k, len(v), self.changed(k)) for k, v in self.items()]

    def names(self, prefix):
        return sorted(k for k in self if k.startswith(prefix))


def county(folder, code, text="one"):
    for end in ("pack", "find.json.gz", "around.json.gz", "json.gz"):
        (folder / f"{code}.{end}").write_text(text + end)


def test_only_changes_go_up_and_the_list_goes_last(tmp_path):
    store, known = Fake(), {}
    county(tmp_path, "13089")
    county(tmp_path, "13121")
    assert sync.sync(store, str(tmp_path), known, "t1")[0] == 8 and store.order[-1] == "versions/13.json"
    assert sync.sync(store, str(tmp_path), known, "t2") == (0, 0)
    (tmp_path / "13089.around.json.gz").write_text("new prices")
    assert sync.sync(store, str(tmp_path), known, "t3")[0] == 1  # not the pack
    live = json.loads(store["versions/13.json"])
    assert f"around/13089/{live['13089']['around']}.around.json.gz" in store and "history/13/t3.json" in store


def test_a_failed_upload_changes_nothing_for_riders(tmp_path):
    store = Fake()
    county(tmp_path, "13089")
    sync.sync(store, str(tmp_path), {}, "t1")
    before = store["versions/13.json"]
    county(tmp_path, "13089", "two")
    store.broken = ".pack"
    with pytest.raises(OSError):
        sync.sync(store, str(tmp_path), {}, "t2")
    assert store["versions/13.json"] == before


def test_half_built_counties_wait(tmp_path):
    (tmp_path / "13089.pack").write_text("x")
    assert sync.finished(str(tmp_path)) == {}


def test_going_back_in_time(tmp_path):
    store = Fake()
    county(tmp_path, "13089")
    sync.sync(store, str(tmp_path), {}, "2027-01-06T0900")
    first = store["versions/13.json"]
    county(tmp_path, "13089", "two")
    sync.sync(store, str(tmp_path), {}, "2027-02-06T0900")
    second = store["versions/13.json"]
    assert (
        sync.back(store, "13", "2027-02-06", "2027-02-07T0900") == "history/13/2027-02-06T0900.json"
        and store["versions/13.json"] == first
    )
    assert sync.back(store, "13", "2027-02-07", "2027-02-08T0900") and store["versions/13.json"] == second
    with pytest.raises(ValueError):
        sync.back(store, "13", "2020-01-01")


def test_the_bucket_cannot_grow_past_the_limit(tmp_path, monkeypatch):
    store = Fake()
    county(tmp_path, "13089")
    monkeypatch.setattr(sync, "MOST_GB", 1e-9)
    with pytest.raises(RuntimeError, match="over the limit"):
        sync.sync(store, str(tmp_path), {}, "t1")
    assert not store


def test_every_kind_is_counted_and_an_unknown_one_keeps_its_name_to_itself():
    store = Fake({"map/13089/a.pack": "1234", "map/13089/b.pack": "12", "private-notes/x": "1"})
    sync.count(store, datetime.datetime(2027, 1, 8, tzinfo=datetime.UTC))
    found = json.loads(store["status/storage.json"])
    assert found == {
        "made": "2027-01-08T00:00:00Z",
        "kinds": [
            {"name": "Other", "files": 1, "bytes": 1},
            {"name": "Streets and buildings", "files": 2, "bytes": 6},
        ],
    }
    assert set(sync.PARTS) <= set(sync.KINDS)
