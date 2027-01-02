import json

import numpy as np
import pytest

from pipeline import sync, us_zones
from pipeline.geo import Projection
from pipeline.us_schools import LEVELS

HERE = Projection(0, 0)


def square(x0, y0, x1, y1):
    """A zone in degrees. A hundredth is some 1,113 m."""
    return np.array([[x0, y0], [x0, y1], [x1, y1], [x1, y0], [x0, y0]], float)


def school(name, grades, x, y, marks="", district=0, *more):
    return [x, y, name, LEVELS.index("elementary"), grades, 300, 15, marks, district, "1", *more]


def listed(*schools):
    return us_zones.Schools({"36047": ({"schools": list(schools)}, HERE)})


def test_every_source_says_its_terms_and_its_year(request):
    folder = request.config.rootpath / "sources/zones"
    found = {p.stem: json.loads(p.read_text()) for p in folder.glob("*.json")}
    assert len(found) >= 6
    for name, s in found.items():
        us_zones.check(s, name)
    chicago = found["chicago"]
    assert chicago["must_say"].startswith("This site provides applications using data that has been modified")


@pytest.mark.parametrize(
    "change",
    [{"says": " "}, {"licence": "unknown"}, {"year": "2026"}, {"year": "2026-28"}, {"counties": []}, {"kind": "guess"}],
)
def test_a_source_without_clear_terms_is_refused(change):
    good = {
        "name": "A district",
        "url": "https://example.org/",
        "licence": "CC0",
        "licence_url": "https://example.org/terms",
        "says": "CC0",
        "year": "2026-27",
        "kind": "arcgis",
        "counties": ["00001"],
        "note": "",
        "layers": [{"address": "https://example.org/0", "zones": [{"level": 0, "name": "SCHOOL"}]}],
        "added_by": "someone",
    }
    us_zones.check(good)
    with pytest.raises(ValueError):
        us_zones.check(good | change)
    with pytest.raises(ValueError, match="people"):
        us_zones.check(good | {"layers": [{"address": "x", "zones": [{"level": 0, "name": "OWNER_NAME"}]}]})


def test_grades_are_read_as_the_sources_write_them():
    assert us_zones.grades("K, 1, 2, 3, 4, 5") == "K-5"
    assert us_zones.grades(["7", 8]) == "7-8"
    assert us_zones.grades("KG-05") == "K-5"
    assert us_zones.grades(None) == ""


def test_new_york_zones_can_be_shared_split_by_grade_or_a_choice():
    z = {"level": 0, "number": "dbn", "label": "label", "choice": "remarks"}
    row = {"dbn": "19K938,19K159", "label": "938 (K-4), 159 (5)"}
    assert us_zones.named(row, z) == [("", "19K938", "K-4"), ("", "19K159", "5")]
    assert us_zones.named({"remarks": "Citywide High School Choice"}, z) == []
    assert us_zones.named({"remarks": "park"}, z) is None


def test_several_schools_in_one_name_and_a_name_turned_round():
    z = {"level": 1, "name": "n", "many": " & | OR "}
    assert [w[0] for w in us_zones.named({"n": "Arts Moore & Washington"}, z)] == ["Arts Moore", "Washington"]
    assert us_zones.named({"n": "HARRIS, ELM"}, {"level": 0, "name": "n"})[0][0] == "Elm Harris"
    assert us_zones.named({"n": "Future East"}, z | {"skip": "^Future "}) is None


def test_the_school_has_to_be_in_or_near_its_zone():
    zone = [square(0, 0, 0.01, 0.01)]
    near, far = school("Oak Elementary", "K-5", 500, 500), school("Oak Elementary", "K-5", 90_000, 500)
    assert listed(far, near).find("Oak", "", 0, "", zone)["at"][0] < 0.01
    assert listed(far).find("Oak", "", 0, "", zone) is None


def test_two_that_fit_equally_well_are_no_answer():
    zone = [square(0, 0, 0.01, 0.01)]
    a, b = school("Oak North", "K-5", 100, 100), school("Oak South", "K-5", 200, 200)
    assert listed(a, b).find("Oak", "", 0, "", zone) is None
    # The one with the grades of the zone goes before another.
    both = listed(school("Oak Elementary", "PK-6", 100, 100), school("Oak Intermediate", "6-8", 200, 200))
    assert both.find("Oak", "", 1, "6-8", zone)["name"] == "Oak Intermediate"


def test_a_title_alone_is_not_a_name():
    zone = [square(0, 0, 0.01, 0.01)]
    assert listed(school("King David Oak Middle", "6-8", 100, 100)).find("King", "", 1, "", zone) is None
    assert listed(school("King Middle", "6-8", 100, 100)).find("King", "", 1, "", zone)["name"] == "King Middle"


def test_charter_online_and_special_schools_have_no_zone():
    zone = [square(0, 0, 0.01, 0.01)]
    for mark in "cvsa":
        assert listed(school("Oak", "K-5", 100, 100, mark)).find("Oak", "", 0, "", zone) is None


def test_a_new_york_number_only_counts_in_its_borough():
    zone = [square(0, 0, 0.01, 0.01)]
    found = listed(school("PS 015 Oak", "K-5", 100, 100))
    assert found.find("", "13K015", 0, "", zone)["name"] == "PS 015 Oak"
    assert found.find("", "13M015", 0, "", zone) is None
    assert us_zones.called({}, 0, "", "13M015") == "PS 15"
    assert us_zones.called({"where": "Elm District"}, 0, "Primary", "") == "Primary, Elm District"


def test_the_file_of_a_county(monkeypatch, tmp_path):
    """One shape for three levels is there once, and a zone in two pieces is one zone."""
    at = {"address": "https://example.org/0", "zones": [{"level": 0, "name": "e"}, {"level": 2, "name": "h"}]}
    s = {
        "name": "A district",
        "url": "u",
        "licence": "CC0",
        "licence_url": "l",
        "year": "2026-27",
        "note": "n",
        "layers": [at],
    }
    west, east = square(0, 0, 0.01, 0.01).tolist(), square(0.01, 0, 0.02, 0.01).tolist()
    rows = [{"e": "Oak", "h": "Hill", "rings": [west]}, {"e": "Elm", "h": "Hill", "rings": [east]}]
    monkeypatch.setattr(us_zones, "rows_of", lambda *_: {"changed": "2026-09-01", "rows": rows})
    zones, changed = us_zones.zones_of(s, tmp_path)
    found, lost = us_zones.match(zones, listed(school("Oak Elementary", "K-5", 500, 500)))
    assert (found, sorted(lost)) == (1, [(0, "Elm"), (2, "Hill")])
    data = us_zones.of(s, zones, changed, HERE)
    assert [(level, [w[0] for w in who], len(rings)) for level, who, rings in data["zones"]] == [
        (0, ["Elm"], 1),
        (0, ["Oak Elementary"], 1),
        (2, ["Hill"], 2),
    ]
    assert len(data["rings"]) == 2
    assert data["zones"][1][1] == [["Oak Elementary", "K-5", 500, 500]]
    assert data["year"] == "2026-27" and data["changed"] == "2026-09-01"
    assert sync.PARTS["zones"] == ("zones.json.gz",)
