import json

import numpy as np
import pytest

from pipeline import records, sync, us_people
from pipeline.geo import Projection

HERE = Projection(0, 0)
COUNTY, A, B, WATER = "00001", "00001000100", "00001000200", "00001990000"


def square(x0, y0, x1, y1):
    return np.array([[x0, y0], [x0, y1], [x1, y1], [x1, y0], [x0, y0]], float)


def row(*pairs):
    """Estimates and margins as in a file of the Census."""
    return np.array([n for p in pairs for n in p], float)


def made_up():
    """Every table with numbers for a county and two tracts. In the second one nearly nobody was asked."""
    used = [*us_people.SHARES.values(), *us_people.ETHNICITY.values()]
    wide = {t: max(c for name, at in used if name == t for c in at) for t, _ in used}
    tables = {t: {} for t, *_ in us_people.MEDIANS.values()} | {t: {} for t in wide}
    for t, n in wide.items():
        tables[t] = {
            COUNTY: row((10_000, 50), *[(1000, 40)] * (n - 1)),
            A: row((1000, 60), *[(100, 30)] * (n - 1)),
            B: row((40, 30), *[(10, 25)] * (n - 1)),
        }
    for t, steps, most in us_people.MEDIANS.values():
        if t not in wide:
            tables[t] = {COUNTY: row((40, 1)), A: row((38.4, 4.1)), B: row((38.4, 30))}
    return tables


def test_a_share_and_its_margin_as_in_the_handbook_of_the_census():
    # Table 8 of the handbook has such a case: part of a whole, where the margin of the whole makes that of the share smaller.
    percent, margin = us_people.share(row((500, 40), (250, 30)), [2])
    assert (percent, margin) == (50, round(100 * (30**2 - 0.25 * 40**2) ** 0.5 / 500))
    # Where the part is nearly the whole there is nothing under the root, and the formula for a ratio is used.
    assert us_people.share(row((500, 40), (490, 30)), [2]) == [98, round(100 * (30**2 + 0.98**2 * 40**2) ** 0.5 / 500)]


def test_zeros_in_a_sum_count_only_once():
    assert us_people.total(row((10, 3), (0, 12), (0, 14), (5, 4)), [1, 2, 3, 4]) == (
        15,
        pytest.approx((25 + 14**2) ** 0.5),
    )


def test_what_is_too_unsure_is_not_in_the_file():
    assert us_people.share(row((100, 10), (50, 15)), [2]) == [50, 14]
    assert us_people.share(row((100, 10), (50, 17)), [2]) is None
    assert us_people.share(row((0, 12), (0, 12)), [2]) is None
    assert us_people.share(None, [2]) is None
    assert us_people.median(row((380, 9)), 1, None) == [380, 9]
    assert us_people.median(row((38, 10.5)), 10, None) is None
    # 30% standard error is a margin of 49%.
    assert us_people.median(row((50_000, 24_000)), 0.01, us_people.MOST) == [500, 240]
    assert us_people.median(row((50_000, 25_000)), 0.01, us_people.MOST) is None


def test_the_codes_the_census_writes_instead_of_a_margin():
    assert us_people.median(row((-666666666, -222222222)), 1, None) is None
    assert us_people.median(row((250_001, us_people.OPEN)), 0.01, us_people.MOST) == [2500, None]
    assert us_people.median(row((765_000, us_people.EXACT)), 1, us_people.MOST) == [765_000, 0]


def test_only_counties_and_tracts_are_read(tmp_path):
    (tmp_path / "t.dat").write_text(
        "GEO_ID|E1|M1\n0100000US|1|2\n0500000US00001|3|4\n1400000US00001000100|5|\n1500000US000010001001|7|8\n"
    )
    found = us_people.read(tmp_path / "t.dat")
    assert list(found) == [COUNTY, A]
    assert found[A][0] == 5 and np.isnan(found[A][1])


def test_a_column_with_another_meaning_stops_the_builder(tmp_path):
    path = tmp_path / "labels.txt"
    lines = [f"T|1|0|{k}|{v}|title" for k, v in us_people.CALLED.items()]
    path.write_text("\n".join(lines))
    us_people.same_labels(path)
    path.write_text("\n".join(lines).replace("Moved in 2023 or later", "Moved in 2025 or later"))
    with pytest.raises(records.Trouble, match="B25038_003"):
        us_people.same_labels(path)


def test_the_two_files_of_a_county():
    tracts = {
        B: (50, [square(0.01, 0, 0.02, 0.01)]),
        A: (123, [square(0, 0, 0.01, 0.01)]),
        WATER: (0, [square(0.02, 0, 0.03, 0.01)]),  # nobody was ever asked there
    }
    people, ethnicity = us_people.of(made_up(), {COUNTY: "A County"}, tracts, HERE)
    assert people["years"] == ethnicity["years"] == "2020 to 2024"
    assert people["places"] == ethnicity["places"] == [COUNTY, A, B]
    assert (people["names"], people["land"]) == (["A County"], [123, 50])
    assert people["rings"][0][0][:2] == [0, 0] and len(people["rings"]) == 2
    assert people["values"]["own"] == [10, 10, None]
    assert people["margins"]["own"] == [0, 3, None]
    assert people["values"]["age"] == [400, 384, None]
    for d in (people, ethnicity):
        for k, v in d["values"].items():
            assert len(v) == len(d["margins"][k]) == 3, k


def test_race_and_ethnicity_are_in_a_file_of_their_own():
    people, ethnicity = us_people.of(made_up(), {COUNTY: "A County"}, {A: (1, [square(0, 0, 0.01, 0.01)])}, HERE)
    assert not set(people["values"]) & set(us_people.ETHNICITY)
    assert not any(w in json.dumps(people).lower() for w in ("hispanic", "ethnic", "race", "b03002"))
    assert "b03002" not in {t for t, *_ in [*us_people.SHARES.values(), *us_people.MEDIANS.values()]}
    # In the order of the Census.
    assert list(ethnicity["values"]) == ["white", "black", "native", "asian", "pacific", "other", "two", "hispanic"]
    assert "rings" not in ethnicity


def test_new_york_takes_what_reaches_into_its_map():
    tracts = {A: (1, [square(0, 0, 0.01, 0.01)]), B: (1, [square(0.1, 0, 0.11, 0.01)])}
    assert list(us_people.near(tracts, HERE, [500, 500, 2000, 2000])) == [A]


def test_the_rest_of_the_builder_knows_both_files():
    for kind in ("people", "ethnicity"):
        assert sync.PARTS[kind] == (f"{kind}.json.gz",)
        assert kind in sync.KINDS
        assert f"us/?????.{kind}.json.gz" in records.JOBS["people"]["files"]
