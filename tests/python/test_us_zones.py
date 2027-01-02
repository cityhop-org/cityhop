import gzip
import json

import numpy as np
import pytest

from pipeline import records, sync, us_zones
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


def minnesota(monkeypatch, tmp_path, where):
    """Two districts some 300 km apart, each with a Garfield and its zones. where: whether the source says the district."""
    z = {"level": 0, "name": "e"} | ({"where": "d"} if where else {})
    s = {"name": "A state", "url": "u", "licence": "CC0", "licence_url": "l", "year": "2026-27", "note": "n"}
    s["layers"] = [{"address": "https://example.org/0", "zones": [z]}]
    boxes = [("Elm District", 0, 0.01), ("Elm District", 0.1, 0.11), ("Ash District", 3, 3.01)]
    rows = [{"e": "Garfield", "d": d, "rings": [square(a, 0, b, 0.01).tolist()]} for d, a, b in boxes]
    monkeypatch.setattr(us_zones, "rows_of", lambda *_: {"changed": "2026-09-01", "rows": rows})
    return s, *us_zones.zones_of(s, tmp_path)


WEST, EAST = school("Garfield Elementary", "K-5", 500, 500), school("Garfield Elementary", "K-5", 334_000, 500)


@pytest.mark.parametrize("where", [True, False])
def test_two_schools_with_one_name_are_two(monkeypatch, tmp_path, where):
    """In Minnesota those of Brainerd and Alexandria were one zone, with the place of one of them."""
    s, zones, changed = minnesota(monkeypatch, tmp_path, where)
    assert us_zones.match(zones, listed(WEST, EAST))[0] == 2
    data = us_zones.of(s, zones, changed, HERE)
    assert sorted((w[0][2] > 1000, len(parts)) for _, w, parts in data["zones"]) == [(False, 2), (True, 1)]
    assert us_zones.believable(data, "x") == []


def test_a_part_whose_school_nobody_knows_has_a_name_and_no_place(monkeypatch, tmp_path):
    s, zones, changed = minnesota(monkeypatch, tmp_path, False)
    us_zones.match(zones, listed(WEST))
    data = us_zones.of(s, zones, changed, HERE)
    assert sorted((w[0][0], w[0][2], len(parts)) for _, w, parts in data["zones"]) == [
        ("Garfield", None, 1),
        ("Garfield Elementary", 500, 2),
    ]


def test_a_far_part_of_the_same_district_stays_and_is_reported():
    far = [square(0, 0, 0.01, 0.01), square(0.6, 0, 0.61, 0.01)]
    shapes = dict(enumerate(far))
    zones = [{"level": 0, "schools": [("Oak", "", "")], "where": "Elm District", "rings": far, "shapes": shapes}]
    us_zones.match(zones, listed(school("Oak", "K-5", 500, 500)))
    s = {"name": "x", "url": "u", "licence": "CC0", "licence_url": "l", "year": "2026-27", "note": ""}
    data = us_zones.of(s, zones, "", HERE)
    ((metres, name),) = us_zones.believable(data, "x")
    assert len(data["zones"]) == 1 and name == "Oak" and 65_000 < metres < 67_000


def test_a_zone_too_far_from_its_school_never_goes_up(tmp_path):
    from test_sync import Fake

    def file(x):
        rows = [[0, [["Garfield Elementary", "K-5", 500, 500]], [0, 1]]]
        rings = [[0, 0, 0, 1000, 1000, 0, 0, -1000], [x, 0, 0, 1000, 1000, 0, 0, -1000]]
        (tmp_path / "27001.zones.json.gz").write_bytes(
            gzip.compress(json.dumps({"zones": rows, "rings": rings}).encode())
        )

    store = Fake()
    send = lambda: sync.sync(store, str(tmp_path), {}, "t", {"zones": ("zones.json.gz",)}, lambda _: {"27": ["27001"]})
    file(149_000)
    with pytest.raises(records.Trouble, match="Garfield Elementary 148 km") as error:
        send()
    assert error.value.why == records.LOOKS_WRONG and not store
    file(60_000)
    assert send()[0] == 1


def test_the_school_of_the_next_district_is_not_meant():
    zone, home = [square(0, 0, 0.01, 0.01)], ["Detroit Lakes Public School District", "Ash School District"]

    def find(office):
        data = {"schools": [school("Oak Elementary", "K-5", 500, 500)], "districts": [["1", office]]}
        return us_zones.Schools({"00001": (data, HERE)}, home).find("Oak", "", 0, "", zone, home[0])

    assert find("Detroit Lakes Public School Dist."), "the same one, written in another way"
    assert find("Northland Learning Center"), "an office that several share"
    assert find("Ash Public Schools") is None


def test_kept_rows_without_a_column_we_want_are_fetched_again(monkeypatch, tmp_path):
    """The rows of Minnesota were kept from before the district was asked for, and then every school of a name was one."""
    asked = []

    def read(at, names):
        asked.append(names)
        yield [dict.fromkeys(names, "x")]

    monkeypatch.setitem(us_zones.facts.READERS, "socrata", (lambda _: ("CC0", "2026-09-01"), read))
    s = {"name": "A state", "kind": "socrata", "says": "CC0"}
    layer = lambda **more: {"address": "https://example.org/0", "zones": [{"level": 0, "name": "e", **more}]}
    us_zones.rows_of(s, layer(), str(tmp_path))
    us_zones.rows_of(s, layer(), str(tmp_path))
    assert asked == [["e"]]
    (row,) = us_zones.rows_of(s, layer(where="d"), str(tmp_path))["rows"]
    assert asked == [["e"], ["e", "d"]] and row == {"e": "x", "d": "x"}


def test_the_hole_of_a_zone_is_no_part_of_it():
    """A large zone goes around a town with schools of its own. Its school is at the other end."""
    large, town = square(0, 0, 1, 0.5), square(0.8, 0.2, 0.9, 0.3)
    z = {"level": 0, "schools": [("Oak", "", "")], "where": "", "rings": [large, town], "shapes": {0: large, 1: town}}
    zones = [z]
    us_zones.match(zones, listed(school("Oak", "K-5", 500, 500)))
    assert len(zones) == 1 and list(zones[0]["shapes"]) == [0, 1]
    s = {"name": "x", "url": "u", "licence": "CC0", "licence_url": "l", "year": "2026-27", "note": ""}
    assert us_zones.believable(us_zones.of(s, zones, "", HERE), "x") == []


def test_words_for_the_kind_of_school_must_not_contradict():
    """Cambridge Primary was taken for Cambridge Intermediate, because its grades are more like those of a usual elementary school."""
    zone = [square(0, 0, 0.01, 0.01)]
    primary, inter = school("Oak Primary School", "PK-2", 1, 1), school("Oak Intermediate School", "3-5", 2, 2)
    find = lambda name, level, *schools: (listed(*schools).find(name, "", level, "", zone) or {}).get("name")
    assert find("Oak Primary", 0, primary, inter) == "Oak Primary School"
    assert find("Oak Primary", 0, inter) is None, "the name without a place, and not the other school"
    assert find("Oak Intermediate", 0, primary, inter) == "Oak Intermediate School"
    assert find("Oak", 0, primary, inter) is None, "nobody knows which"
    assert find("Oak", 0, inter) == "Oak Intermediate School", "there is only one"
    assert find("Oak Junior High", 1, school("Oak Senior High", "7-12", 1, 1)) is None
    assert find("Oak Junior High", 1, school("Oak Middle", "6-8", 1, 1)) == "Oak Middle"
    assert find("Oak", 2, school("Oak Jr./Sr. High School", "7-12", 1, 1)) == "Oak Jr./Sr. High School"


def test_the_school_has_to_teach_the_grades_of_the_zone():
    zone = [square(0, 0, 0.01, 0.01)]
    find = lambda level, *schools: (listed(*schools).find("Oak", "", level, "", zone) or {}).get("name")
    middle, art = school("Oak Middle", "5-8", 1, 1), school("Oak Elementary Arts Magnet", "PK-4", 2, 2)
    assert find(0, middle, art) == "Oak Elementary Arts Magnet", "as in Rockford: the first has one grade of it"
    assert find(0, middle) is None
    assert find(1, school("Oak High School", "7-12", 1, 1)) == "Oak High School", "where no middle school is"
    small = school("Oak Intermediate", "4-6", 1, 1)
    assert find(1, small) == "Oak Intermediate"
    assert find(1, small, school("Oak Junior High", "7-8", 2, 2)) == "Oak Junior High"
    assert find(1, small, school("Oak High School", "7-12", 2, 2)) is None, "one has grade 6, the other 7 and 8"
    assert find(1, school("Oak Middle", "5-6", 1, 1), school("Oak Secondary", "7-12", 2, 2)) is None, "the same"
