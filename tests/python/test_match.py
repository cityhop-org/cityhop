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


def test_a_new_map_waits_when_measured_heights_are_only_online(tmp_path, capsys):
    store, live = Fake(), lambda: json.loads(store["versions/06.json"])["06073"]
    county(tmp_path, {"0_0": [A, B]})
    extra(tmp_path, "roofs", {"0_0": [2, [31, 0], [0, 0], match.print_of([A, B])]})
    sync.sync(store, str(tmp_path), {}, "t1")
    before, path = live(), tmp_path / "06073.roofs.json.gz"
    roofs = path.read_bytes()
    path.unlink()
    capsys.readouterr()
    assert sync.sync(store, str(tmp_path), {}, "t2") == (0, 0) and capsys.readouterr().out == "", "the same map is fine"
    county(tmp_path, {"0_0": [A, [31, *B[1:]]]})
    assert sync.sync(store, str(tmp_path), {}, "t3") == (0, 0) and live() == before
    assert "roofs is online and not in" in capsys.readouterr().out
    path.write_bytes(roofs)
    assert sync.sync(store, str(tmp_path), {}, "t4")[0] == 2 and live()["roofs"] == before["roofs"]


def line(*corners):
    """Corners in decimetres as the tile format has them."""
    return [v for (a, b), (c, d) in zip(((0, 0), *corners), corners) for v in (c - a, d - b)]


def test_a_new_type_keeps_the_same_building_and_a_moved_or_swapped_one_does_not():
    house = [56, 1, 0, line((100, 100), (200, 100), (200, 180), (100, 180))]
    block = [70, 0, 0, line((1300, 980), (1700, 980), (1700, 1100), (1300, 1100))]
    row = [90, 2, 0, [1500, 1040, 400, 120, 0, 1]]
    assert match.spot(house) == (15, 14) and match.middle(block) == (150, 104)
    assert match.same([house, row], [[50, 4, 7, house[3], "bank", "", []], block])
    assert not match.same([house, row], [block, house])
    assert not match.same([house, row], [house])


def test_a_long_bent_row_is_the_same_building_in_both_directions():
    """Its corners are close together at one end, so their average is 20 m from the middle."""
    bend = [(0, 120), (20, 126), (40, 130), (60, 132), (80, 133), (100, 133)]
    block = [70, 0, 0, line((0, 0), (900, 0), (900, 120), *reversed(bend))]
    x, y = match.middle(block)
    row = [90, 2, 0, [round(x * 10), round(y * 10), 900, 133, 0, 1]]
    assert match.spot(block)[0] < x - 15
    assert match.same([block], [row]) and match.same([row], [block]) and match.same([row], [row])


def test_a_rebuilt_county_keeps_heights_and_photos_of_squares_with_the_same_buildings(tmp_path):
    """The block becomes a row, which changes the fingerprint and not the building. In 1_0 a building came first."""
    block = [70, 0, 5, line((270, 42), (530, 42), (530, 58), (270, 58))]
    row = [90, 2, 9, [400, 50, 260, 16, 0, 1]]
    before = {"0_0": [A, block], "1_0": [A, B], "2_0": [A]}
    county(tmp_path, before)
    roof = lambda b: [len(b), [31] * len(b), [1] * len(b), match.print_of(b)]
    extra(tmp_path, "roofs", {**{k: roof(b) for k, b in before.items()}, "9_9": roof([A])})
    extra(tmp_path, "photo", {k: [7, 3 * len(b), 99, match.print_of(b)] for k, b in before.items()})
    (tmp_path / "new").mkdir()
    after = {"0_0": [A, row], "1_0": [B, A, B], "2_0": [A]}
    county(tmp_path / "new", after)
    (tmp_path / "new/06073.pack").rename(tmp_path / "06073.part")
    index = match.read(tmp_path / "new/06073.json.gz")["squares"]
    kept = match.carried(str(tmp_path), "06073", index)
    assert kept["roofs"]["squares"] == {"0_0": roof([A, row]), "2_0": roof([A])}
    assert kept["photo"]["squares"] == {
        "0_0": [7, 6, 99, match.print_of([A, row])],
        "2_0": [7, 3, 99, match.print_of([A])],
    }
    for part, data in kept.items():
        extra(tmp_path, part, data["squares"])
    county(tmp_path, after)
    (tmp_path / "06073.part").write_bytes((tmp_path / "06073.pack").read_bytes())
    assert match.unfit(str(tmp_path), "06073", "roofs") == match.unfit(str(tmp_path), "06073", "photo") == []
    assert match.carried(str(tmp_path), "06073", match.read(tmp_path / "06073.json.gz")["squares"]) == {}, (
        "nothing changed, so nothing is written and nothing is uploaded"
    )
    assert match.carried(str(tmp_path), "99999", {}) == {}
