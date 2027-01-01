"""Where things on the street end up, in a made-up square with one street going north and one going east."""

import datetime
import json
import math

from pipeline import mapillary
from pipeline.geo import Projection

TODAY, P = datetime.date(2027, 1, 1), Projection(33, -117)
# A 10 m street north along x = 100, a 7 m street east along y = 300, a footpath far away at x = 400, and a house.
SQUARE = {
    "r": [[100, 0, 0, [1000, 0, 0, 5000]], [70, 1, 0, [0, 3000, 3500, 0]], [20, 0, 1, [4000, 0, 0, 2000]]],
    "b": [[60, 1, 0, [1120, 1000, 200, 0, 0, 200, -200, 0]]],
}
GROUND = mapillary.Ground({(0, 0): SQUARE})


def seen(value, x, y, day="2026-05-01"):
    lat, lon = P.to_latlon(x, y)
    return {
        "id": f"{x} {y}",
        "object_value": value,
        "geometry": {"coordinates": [lon, lat]},
        "last_seen_at": day + "T00:00:00+0000",
    }


def put(*found):
    return mapillary.place(found, P, GROUND, TODAY)


def test_a_light_over_the_road_moves_to_its_side_with_the_street_on_its_left():
    (right, left), lost = put(seen("object--street-light", 103, 50), seen("object--street-light", 96, 80))
    assert not lost
    assert (
        math.isclose(right[1], 105.9, abs_tol=0.05)
        and math.isclose(right[2], 50, abs_tol=0.05)
        and min(right[3], 360 - right[3]) < 0.5
    )
    assert math.isclose(left[1], 94.1, abs_tol=0.05) and math.isclose(left[3], 180, abs_tol=0.5)


def test_what_stands_beside_the_road_stays():
    ((_, x, y, _),), _ = put(seen("object--fire-hydrant", 107, 50))
    assert math.isclose(x, 107, abs_tol=0.05) and math.isclose(y, 50, abs_tol=0.05)


def test_the_same_one_is_kept_once_and_the_last_look_counts():
    kept, lost = put(
        seen("object--trash-can", 107, 50, "2024-01-01"),
        seen("object--trash-can", 108, 52, "2026-01-01"),
        seen("object--trash-can", 107, 70),
    )
    assert lost == {"the same one again": 1} and sorted(round(k[2]) for k in kept) == [52, 70]


def test_old_moving_and_unknown_things_are_left_out():
    kept, lost = put(
        seen("object--trash-can", 107, 50, "2019-01-01"),
        seen("object--street-light", 107, 50, "2019-01-01"),
        seen("object--traffic-cone", 107, 90),
        seen("object--traffic-sign--front", 107, 95),
        seen("object--street-light", 250, 120),
    )
    assert [k[0] for k in kept] == ["light"], "a light outlives a bin"
    assert lost == {"last seen too long ago": 1, "a kind we do not draw": 2, "no street near": 1}


def test_parks_have_lights_and_bins_but_no_signals():
    kept, lost = put(
        seen("object--street-light", 402, 50), seen("object--traffic-light--general-upright-front", 402, 90)
    )
    assert [k[0] for k in kept] == ["light"] and lost == {"no street near": 1}


def test_a_stop_sign_belongs_to_the_smaller_street_of_a_corner():
    ((_, x, y, heading),), _ = put(seen("regulatory--stop--g1", 92, 295))
    assert math.isclose(heading, 90, abs_tol=0.5), "it faces those who come along the narrow street"


def test_nothing_is_left_in_a_roadway_or_a_building():
    found = [
        seen("object--traffic-light--general-upright-front", x, y) for x in range(90, 125, 3) for y in range(85, 320, 7)
    ]
    kept, lost = put(*found)
    assert kept and sum(lost.values()) + len(kept) == len(found)
    for _, x, y, _ in kept:
        assert not GROUND.built(x, y) and all(way[0] > 0.25 for way in GROUND.near(x, y)), (x, y)


def test_speed_limits_keep_their_number():
    assert mapillary.kind_of("regulatory--maximum-speed-limit-25--g2") == "speed 25"
    assert (
        mapillary.kind_of("regulatory--maximum-speed-limit-led-100--g1") is None
        and mapillary.kind_of("regulatory--maximum-speed-limit-27--g1") is None
    )


def test_the_file_names_its_source_and_keeps_to_known_squares():
    data = mapillary.pack(
        [("bin", 107.04, 50, 359.9), ("light", 105.9, 50, 0), ("bin", 900, 50, 0)], "2026-05-01", {(0, 0)}
    )
    assert data["types"] == ["bin", "light"] and data["squares"] == {"0_0": [[0, 1070, 500, 0], [1, 1059, 500, 0]]}
    assert data["source"] == "Mapillary" and data["licence"] == "CC BY-SA 4.0" and data["url"].startswith("https://")


def test_a_full_answer_is_asked_again_in_four_and_the_token_stays_out_of_the_address():
    asked = []

    def fetch(request):
        asked.append(request)
        box = request.full_url.split("bbox=")[1].split("&")[0]
        return json.dumps(
            {"data": [{"id": f"{box} {n}"} for n in range(mapillary.FULL if len(asked) == 1 else 3)]}
        ).encode()

    assert len(mapillary.ask((33, -117, 33.005, -116.995), "secret", fetch)) == 12 and len(asked) == 5
    assert all(
        "secret" not in r.full_url
        and r.get_header("Authorization") == "OAuth secret"
        and r.full_url.startswith(mapillary.API)
        for r in asked
    )


def test_a_find_without_a_date_is_left_out_and_not_an_error():
    found = [
        {"object_value": "object--street-light", "geometry": {"coordinates": [0, 0]}},
        {"object_value": "object--street-light", "last_seen_at": None, "geometry": {"coordinates": [0, 0]}},
    ]
    things, lost = mapillary.place(found, None, None)
    assert things == [] and lost["no date"] == 2
