"""The code of earlier versions stays online for a day."""

import json
import urllib.error

import pytest

from pipeline.keep import DAY, LIST, MOST, fetcher, keep, print_of, start_list

NOW = 1_800_000_000


def release(folder, n, text=None):
    """A made-up build: version n, with one file that is the same in all of them."""
    mark = f"{n:010x}"
    (folder / f"v/{mark}/src").mkdir(parents=True)
    (folder / f"v/{mark}/style.css").write_text("body{}")
    (folder / f"v/{mark}/src/main.js").write_text(text or f"version {n}")
    (folder / f"v/{mark}/src/main.js.map").write_text("{}")
    start_list(str(folder), mark)
    return mark


def site(folder, asked=None):
    def get(path):
        if asked is not None:
            asked.append(path)
        if not (folder / path).exists():
            raise urllib.error.HTTPError(path, 404, "Not Found", {}, None)
        return (folder / path).read_bytes()

    return get


def marks(folder):
    return [v["mark"] for v in json.loads((folder / LIST).read_text())["versions"]]


def test_versions_pile_up_for_a_day_and_then_go(tmp_path):
    a, b, c, d = (tmp_path / n for n in "abcd")
    first = release(a, 1)
    second = release(b, 2)
    assert keep(str(b), site(a), NOW) == [first]
    assert (b / f"v/{first}/src/main.js").read_text() == "version 1"
    assert not (b / f"v/{first}/src/main.js.map").exists()
    third = release(c, 3)
    asked = []
    assert keep(str(c), site(b, asked), NOW + 3600) == [second, first]
    assert len(asked) == 4  # the list, two main.js, and the stylesheet they share once
    assert marks(c) == [third, second, first]
    release(d, 4)
    assert keep(str(d), site(c), NOW + DAY) == [third, second]


def test_never_more_than_the_limit(tmp_path):
    live = tmp_path / "0"
    release(live, 0)
    for n in range(1, MOST + 4):
        new = tmp_path / str(n)
        release(new, n)
        keep(str(new), site(live), NOW + n)
        live = new
    assert len(marks(live)) == MOST + 1
    assert len(list((live / "v").iterdir())) == MOST + 1
    assert f"{2:010x}" not in marks(live)


def test_the_same_version_again_keeps_the_others(tmp_path):
    a, b, again = (tmp_path / n for n in "abc")
    first, second = release(a, 1), release(b, 2)
    keep(str(b), site(a), NOW)
    release(again, 2)
    assert keep(str(again), site(b), NOW + 60) == [first]
    assert marks(again) == [second, first]


@pytest.mark.parametrize(
    "answer",
    [
        None,
        "<html>",
        "[]",
        "{}",
        '{"versions": 3}',
        '{"versions": [{"mark": "../../etc", "replaced": null, "files": {}}]}',
        json.dumps({"versions": [{"mark": "0" * 10, "replaced": None, "files": {"../../index.html": "0" * 64}}]}),
    ],
)
def test_no_usable_list_does_not_stop_a_release(tmp_path, capsys, answer):
    live, new = tmp_path / "live", tmp_path / "new"
    live.mkdir()
    if answer is not None:
        (live / LIST).write_text(answer)
    mark = release(new, 2)
    assert keep(str(new), site(live), NOW) == []
    assert marks(new) == [mark]
    assert "::warning::" in capsys.readouterr().out


@pytest.mark.parametrize("change", ["gone", "changed"])
def test_a_version_with_a_bad_file_is_left_out_whole(tmp_path, capsys, change):
    a, b, c = (tmp_path / n for n in "abc")
    first, second = release(a, 1), release(b, 2)
    keep(str(b), site(a), NOW)
    bad = b / f"v/{first}/src/main.js"
    if change == "gone":
        bad.unlink()
    else:
        bad.write_text("something else")
    release(c, 3)
    assert keep(str(c), site(b), NOW) == [second]
    assert not (c / f"v/{first}").exists()
    assert "::warning::1 earlier" in capsys.readouterr().out


def test_it_gives_up_when_the_time_is_over():
    with pytest.raises(TimeoutError):
        fetcher("http://127.0.0.1:9", patience=-1)(LIST)


def test_a_sum_is_of_the_bytes():
    assert print_of(b"") == "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
