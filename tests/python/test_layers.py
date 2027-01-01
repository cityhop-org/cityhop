import json

import pytest

from pipeline import layers, schools
from pipeline.geo import Projection

GOOD = {
    "name": "Parks",
    "about": "Where they are.",
    "source": "City",
    "url": "https://example.org",
    "license": "CC0",
    "share": True,
    "updated": "2026-11-01",
    "updated_by": "someone",
    "records": [{"lat": 40.75, "lon": -73.98, "name": "A park", "value": "Open"}],
}


def test_a_layer_becomes_local_points(tmp_path):
    (tmp_path / "parks.json").write_text(json.dumps(GOOD))
    (out,) = layers.compile_town(str(tmp_path), Projection(40.75, -73.98))
    assert (
        out["id"] == "parks"
        and out["records"] == [[0, 0, "A park", "Open"]]
        and out["on"]
        and out["updated_by"] == "someone"
    )


@pytest.mark.parametrize(
    "change",
    [
        {"share": False},
        {"share": "yes"},
        {"license": ""},
        {"updated": "last week"},
        {"updated_by": None},
        {"url": "javascript:alert(1)"},
        {"records": []},
    ],
)
def test_a_layer_without_permission_or_origin_is_refused(change):
    with pytest.raises(ValueError):
        layers.check({**GOOD, **change})


def test_every_layer_in_the_repo_is_valid():
    import glob

    for path in glob.glob("layers/*/*.json"):
        with open(path) as f:
            layers.check(json.load(f), path)


def test_schools_need_a_place_and_a_result():
    places = [{"system_code": c, "latitude": "40.7", "longitude": "-73.9"} for c in ("A", "B", "C")]
    row = lambda dbn, metric, value: {
        "dbn": dbn,
        "school_name": "School " + dbn,
        "metric_variable_name": metric,
        "metric_value": value,
    }
    found = schools.join(
        places,
        [
            row("A", "rating_mean_ela_all", "3.73"),
            row("A", "rating_mean_mth_all", "3.71"),
            row("B", "grad_pct_4_all", "0.987"),
            row("C", "grad_pct_4_all", None),
        ],
    )
    assert [(r["name"], r["value"]) for r in found] == [
        ("School A", "Reading 3.7, math 3.7 of 4.5"),
        ("School B", "Graduation 99%"),
    ]
