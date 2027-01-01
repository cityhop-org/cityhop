import gzip
import json
import os

import pytest

from pipeline import match, sync
from tests.python.test_sync import Fake

A, B, ROW = (
    [56, 1, 1, [10, 20, 30, 0, 0, 40]],
    [90, 0, 2, [200, 20, 30, 0, 0, 40]],
    [90, 2, 3, [400, 50, 260, 150, -1.568, 1]],
)


def county(folder, squares, code="06073"):
    """A county with only the buildings of its squares, as the builder writes it."""
    index, at = {}, 0
    with open(folder / f"{code}.pack", "wb") as f:
        for key, b in squares.items():
            data = gzip.compress(json.dumps({"b": b}).encode())
            f.write(data)
            index[key] = [at, len(data), 0]
            at += len(data)
    for end, data in (("json.gz", {"squares": index}), ("find.json.gz", {})):
        (folder / f"{code}.{end}").write_bytes(gzip.compress(json.dumps(data).encode()))


def extra(folder, part, squares, code="06073"):
    (folder / f"{code}.{part}.json.gz").write_bytes(gzip.compress(json.dumps({"squares": squares}).encode()))


def test_the_print_follows_order_and_shape_and_nothing_else():
    first = match.print_of([A, B, ROW])
    assert first == match.print_of([[31, 4, 9, A[3]], B, [*ROW[:3], [*ROW[3][:5], -1, 3]]]), (
        "height, type, colour and garage side may change"
    )
    assert (
        len(
            {
                first,
                match.print_of([B, A, ROW]),
                match.print_of([A, B]),
                match.print_of([A, [90, 0, 2, [201, *B[3][1:]]], ROW]),
            }
        )
        == 4
    )


def test_a_file_for_another_version_is_found(tmp_path):
    county(tmp_path, {"0_0": [A, B], "1_0": [ROW]})
    fits = [2, [31, 0], [0, 0], match.print_of([A, B])]
    extra(tmp_path, "roofs", {"0_0": fits})
    assert match.unfit(str(tmp_path), "06073", "roofs") == []
    for wrong in ({"0_0": [*fits[:3], match.print_of([B, A])]}, {"0_0": [3, [1] * 3, [0] * 3]}, {"7_7": fits}):
        extra(tmp_path, "roofs", wrong)
        assert len(match.unfit(str(tmp_path), "06073", "roofs")) == 1
    extra(tmp_path, "photo", {"0_0": [0, 6, 99], "1_0": [105, 3, 99, match.print_of([ROW])]})
    assert match.unfit(str(tmp_path), "06073", "photo") == [], "an older file without a print goes by the number"


def test_stamping_only_what_was_made_after_the_map(tmp_path):
    county(tmp_path, {"0_0": [A, B]})
    extra(tmp_path, "roofs", {"0_0": [2, [31, 0], [0, 0]]})
    path = tmp_path / "06073.roofs.json.gz"
    os.utime(path, (1, 1))
    with pytest.raises(ValueError, match="older"):
        match.stamp(str(tmp_path), "06073")
    os.utime(path)
    os.utime(tmp_path / "06073.pack", (1, 1))
    assert match.stamp(str(tmp_path), "06073") == {"roofs": 1}
    assert match.read(path)["squares"]["0_0"] == [2, [31, 0], [0, 0], match.print_of([A, B])]


def test_the_uploader_leaves_out_what_does_not_fit(tmp_path, capsys):
    store, live = Fake(), lambda: json.loads(store["versions/06.json"])["06073"]
    county(tmp_path, {"0_0": [A, B]})
    extra(tmp_path, "roofs", {"0_0": [2, [31, 0], [0, 0], match.print_of([A, B])]})
    sync.sync(store, str(tmp_path), {}, "t1")
    assert "roofs" in live()
    county(tmp_path, {"0_0": [B, A]})
    sync.sync(store, str(tmp_path), {}, "t2")
    assert "roofs" not in live() and "another version" in capsys.readouterr().out
    assert sync.sync(store, str(tmp_path), {}, "t3") == (0, 0) and "roofs" not in live()
    extra(tmp_path, "roofs", {"0_0": [2, [0, 31], [0, 0], match.print_of([B, A])]})
    sync.sync(store, str(tmp_path), {}, "t4")
    assert "roofs" in live()


def test_a_new_type_keeps_the_same_building_and_a_moved_or_swapped_one_does_not():
    house, row = [56, 1, 0, [100, 100, 100, 0, 0, 80, -100, 0]], [90, 2, 0, [1500, 1040, 400, 120, 0, 1]]
    assert match.spot(house) == (15, 14)
    assert match.same([house, row], [(15.2, 14), (150, 104)])
    assert not match.same([house, row], [(150, 104), (15, 14)])
    assert not match.same([house, row], [(15, 14)])


def test_a_rebuilt_county_gets_new_fingerprints_only_for_checked_squares(tmp_path):
    from pipeline import tiles
    import gzip
    import json

    data = [gzip.compress(json.dumps({"b": [[56, 1, 0, [100, 100, 100, 0, 0, 80]]]}).encode())] * 2
    (tmp_path / "1.pack").write_bytes(b"".join(data))
    tiles.write_json(
        f"{tmp_path}/1.json.gz", {"squares": {"0_0": [0, len(data[0]), 0], "0_1": [len(data[0]), len(data[1]), 0]}}
    )
    tiles.write_json(
        f"{tmp_path}/1.roofs.json.gz", {"source": "x", "squares": {k: [1, [60], [1], 5] for k in ("0_0", "0_1", "9_9")}}
    )
    assert match.refit(str(tmp_path), "1", {"0_0"}) == 1
    assert list(match.read(f"{tmp_path}/1.roofs.json.gz")["squares"]) == ["0_0"]
    assert match.unfit(str(tmp_path), "1", "roofs") == []
