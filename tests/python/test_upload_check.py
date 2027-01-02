"""Files are looked at for keys before they are public. The key is made here, so none is in the repository."""

import gzip
import random
import shutil
import string

import pytest

from pipeline import sync

needs_gitleaks = pytest.mark.skipif(not shutil.which("gitleaks"), reason="gitleaks is not installed")


def key():
    return "gh" + "p_" + "".join(random.Random(4).choices(string.ascii_letters + string.digits, k=36))


def packed(path, text):
    path.write_bytes(gzip.compress(text.encode()))
    return str(path)


@needs_gitleaks
def test_map_files_pass_and_a_key_in_a_packed_file_is_found(tmp_path):
    good = [packed(tmp_path / f"{n}.find.json.gz", '{"streets": {"Main Street": [1, 2, 0.5]}}') for n in range(3)]
    sync.check(good)
    bad = packed(tmp_path / "9.find.json.gz", '{"token": "%s"}' % key())
    with pytest.raises(RuntimeError, match="looks like a key") as e:
        sync.check([*good, bad])
    assert key() not in str(e.value)


def test_nothing_goes_up_unchecked(tmp_path, monkeypatch):
    monkeypatch.setattr(sync.shutil, "which", lambda _: None)
    with pytest.raises(RuntimeError, match="not installed"):
        sync.check([packed(tmp_path / "a.find.json.gz", "{}")])
    sync.check([str(tmp_path / "a.pack")])  # only numbers and pictures


def test_the_upload_stops_before_the_first_file(tmp_path):
    class Store:
        sent = []

        def size(self):
            return 0

        def read(self, key):
            return None, None

        def put(self, key, body, cache):
            self.sent.append(key)

        def check(self, paths):
            raise RuntimeError("found one")

    packed(tmp_path / "01001.near.json.gz", "{}")
    with pytest.raises(RuntimeError, match="found one"):
        sync.sync(Store(), folder=str(tmp_path), parts={"near": ("near.json.gz",)}, ready=lambda f: {"01": ["01001"]})
    assert Store.sent == []
