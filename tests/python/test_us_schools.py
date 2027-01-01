import csv
import gzip
import io
import json
import zipfile

import pytest

from pipeline import coverage, sync, us_schools
from pipeline.geo import Projection


def packed(folder, name, inside, rows):
    """One zipped table, as the source hands it out."""
    text = io.StringIO()
    out = csv.DictWriter(text, rows[0])
    out.writeheader()
    out.writerows(rows)
    with zipfile.ZipFile(us_schools.kept(folder, name), "w") as z:
        z.writestr(inside, text.getvalue())


def listed(key, name, **more):
    row = {
        "NCESSCH": key,
        "LEAID": key[:7],
        "SCH_NAME": name,
        "LEA_NAME": "OAK VALLEY USD",
        "ST": "XX",
        "UPDATED_STATUS_TEXT": "Open",
        "LEVEL": "Elementary",
        "GSLO": "KG",
        "GSHI": "05",
        "CHARTER_TEXT": "No",
        "SCH_TYPE_TEXT": "Regular School",
    }
    return row | more


def answered(key, name, **more):
    row = {"PPIN": key, "PINST": name, "P425": "2", "P415": "1", "LOGR2024": "6", "HIGR2024": "13", "P305": "80"}
    row |= {"F_P305": "0", "STTCH_RT": "9.96", "LEVEL": "1", "LATITUDE24": "0.05", "LONGITUDE24": "0.05"}
    return row | {"PSTANSI": "00", "PCNTY": "001", "PSTABB": "XX", "RELIG": "9"} | more


@pytest.fixture
def raw(tmp_path):
    schools = [
        listed("000000100001", "ELM STREET EL"),
        listed("000000100002", "Creek | High", LEVEL="High", GSLO="09", GSHI="12", CHARTER_TEXT="Yes"),
        listed("000000100003", "Old School", UPDATED_STATUS_TEXT="Closed"),
        listed("000000100004", "Next Year School", UPDATED_STATUS_TEXT="Future"),
        listed("000000100005", "Screen School", LEVEL="Other", GSHI="12"),
        listed("000000100006", "Trade Center", LEVEL="Not applicable", GSLO="N", GSHI="N"),
    ]
    packed(tmp_path, "list", "list.csv", schools)
    lines = [
        f"{s['NCESSCH']}|0000001|{s['SCH_NAME']}|00|1 Elm St|Oak|XX|00000|00|00001|A County|11|0.05|0.0{n}|||||||||2025-2026"
        for n, s in enumerate(schools, 1)
    ]
    with zipfile.ZipFile(us_schools.kept(tmp_path, "places"), "w") as z:
        z.writestr("x/places.TXT", "\n".join(lines))
    total = {"RACE_ETHNICITY": "No Category Codes", "TOTAL_INDICATOR": us_schools.TOTAL}
    part = {"RACE_ETHNICITY": "made up", "TOTAL_INDICATOR": "Derived - Subtotal by Race/Ethnicity and Sex"}
    packed(
        tmp_path,
        "pupils",
        "pupils.csv",
        [
            {"NCESSCH": "000000100001", "STUDENT_COUNT": "7"} | part,
            {"NCESSCH": "000000100001", "STUDENT_COUNT": "300"} | total,
            {"NCESSCH": "000000100002", "STUDENT_COUNT": "900"} | total,
            {"NCESSCH": "000000100005", "STUDENT_COUNT": ""} | total,
            {"NCESSCH": "000000100006", "STUDENT_COUNT": "0"} | total,
        ],
    )
    staff = {"000000100001": "20.00", "000000100002": "1.00", "000000100006": "12.00"}
    packed(tmp_path, "teachers", "t.csv", [{"NCESSCH": k, "TEACHERS": v} for k, v in staff.items()])
    virtual = {"000000100001": "Supplemental Virtual", "000000100005": "Exclusively virtual"}
    packed(tmp_path, "online", "o.csv", [{"NCESSCH": k, "VIRTUAL_TEXT": v} for k, v in virtual.items()])
    packed(
        tmp_path,
        "private",
        "p.csv",
        [
            answered("A0000001", "MAPLE ACADEMY"),
            answered("A0000002", "KITCHEN TABLE SCHOOL", P425="1"),
            answered("A0000003", "TINY TOTS", LOGR2024="2", HIGR2024="3"),
            answered("A0000004", "Guess School", F_P305="4", LOGR2024="14", HIGR2024="17", LEVEL="2"),
        ],
    )
    return tmp_path


def test_public_schools_get_their_numbers_from_four_tables(raw):
    found = {s["name"]: s for s in us_schools.public(raw)}
    assert list(found) == [
        "Elm Street El",
        "Creek | High",
        "Screen School",
        "Trade Center",
    ]  # not the closed or future one
    elm = found["Elm Street El"]
    assert (elm["pupils"], elm["ratio"], elm["grades"], elm["level"]) == (300, 15.0, "K-5", "elementary")
    assert elm["district"] == ("0000001", "Oak Valley USD") and elm["marks"] == ""
    assert found["Creek | High"]["marks"] == "c" and found["Creek | High"]["ratio"] is None  # 900 pupils to one teacher
    assert found["Screen School"]["marks"] == "v" and found["Screen School"]["pupils"] is None
    trade = found["Trade Center"]
    assert (trade["level"], trade["grades"], trade["pupils"], trade["ratio"]) == ("", "", None, None)


def test_private_schools_in_a_home_and_day_care_stay_out(raw):
    maple, guess = us_schools.private(raw)
    assert (maple["name"], maple["grades"], maple["pupils"], maple["ratio"]) == ("Maple Academy", "1-8", 80, 10.0)
    assert maple["marks"] == "p" and maple["district"] is None
    assert (guess["level"], guess["grades"], guess["pupils"], guess["ratio"]) == ("high", "9-12", None, None)


@pytest.mark.parametrize(
    "name, better",
    [
        ("VALLIANT MS", "Valliant MS"),
        ("ST ANDREW'S ACADEMY", "St Andrew's Academy"),
        ("O'BRIEN SCHOOL OF THE ARTS", "O'Brien School of the Arts"),
        ("MCKEE EL", "McKee El"),
        ("PS 12 JAMES E OAK", "PS 12 James E Oak"),
        ("49TH STREET SCHOOL", "49th Street School"),
        ("THE OAK SCHOOL", "The Oak School"),
        ("Joe's iSchool", "Joe's iSchool"),
    ],
)
def test_names_in_capitals_are_written_the_normal_way(name, better):
    assert us_schools.tidy(name) == better


@pytest.mark.parametrize(
    "low, high, text", [("PK", "PK", "PK"), ("KG", "08", "K-8"), ("09", "12", "9-12"), ("UG", "UG", ""), ("M", "M", "")]
)
def test_grades(low, high, text):
    assert us_schools.grades(low, high) == text


def county_files(raw):
    def square(x):
        return [[[[x, 0], [x + 0.1, 0], [x + 0.1, 0.1], [x, 0.1], [x, 0]]]]

    counties = {"00001": {"polygons": square(0)}, "00003": {"polygons": square(0.1)}}
    schools = us_schools.Schools(us_schools.public(raw) + us_schools.private(raw), counties)
    return [schools.of(c, Projection(0.05, x)) for c, x in (("00001", 0.05), ("00003", 0.15))]


def test_a_county_has_its_own_schools_and_the_nearest_ones_next_door(raw):
    here, next_door = county_files(raw)
    assert here["years"] == {"public": "2025-26", "private": "2023-24"}
    assert here["districts"] == [["0000001", "Oak Valley USD"]]
    x, y, *rest = here["schools"][0]
    assert (x, y) == (-4453, 0)
    assert rest == ["Elm Street El", 2, "K-5", 300, 15.0, "", 0, "00001"]
    assert len(here["schools"]) == 6 and all(len(s) == 10 for s in here["schools"])
    names = {s[2] for s in next_door["schools"]}
    assert names == {"Elm Street El", "Creek | High", "Maple Academy", "Guess School"}  # not the one on a screen
    assert all(s[10] == "00001" for s in next_door["schools"])


def test_a_school_just_off_the_coast_goes_to_the_county_it_names(raw):
    counties = {"00001": {"polygons": [[[[5, 5], [5.1, 5], [5.1, 5.1], [5, 5]]]]}}
    schools = us_schools.Schools(us_schools.public(raw), counties)
    assert not schools.lost and len(schools.of("00001", Projection(5, 5))["schools"]) == 4
    assert len(us_schools.Schools(us_schools.public(raw), {"00009": counties["00001"]}).lost) == 4


def test_nothing_about_groups_of_pupils_gets_into_a_file(raw):
    text = json.dumps(county_files(raw)).lower()
    assert not any(word in text for word in ("race", "relig", "made up", "lunch", "kitchen table"))


def test_the_uploader_and_the_sources_window_know_the_file(raw, tmp_path):
    data, _ = county_files(raw)
    path = tmp_path / "00001.schools.json.gz"
    path.write_bytes(gzip.compress(json.dumps(data).encode()))
    assert sync.PARTS["schools"] == ("schools.json.gz",)
    source = next(s for s in coverage.SOURCES if s["id"] == "schools")
    found = coverage.read(path)
    assert source["count"](found) == 6 and source["date"](found) == "2025 to 2026"
