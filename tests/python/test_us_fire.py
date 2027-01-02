import io

import numpy as np
import pytest
from PIL import Image

from pipeline import us_fire
from pipeline.geo import Projection

HERE = Projection(0.0, 0.0)
M = 1 / 111319.49  # a metre, in degrees


def county(side):
    return [np.array([(0, 0), (0, side), (side, side), (side, 0), (0, 0)]) * M]


def picture(fill, size=100):
    """Numbers of a made-up map that reaches from 600 m west and north of the county's corner."""
    a = np.zeros((size, size), np.uint16)
    fill(a)
    return a, -600, 2400


def test_each_square_has_the_class_of_its_average():
    def fill(a):
        a[:] = 5  # medium
        a[:48, :60] = 200  # the north-west: very high

    x, y, rows = us_fire.grid(*picture(fill), county(1910), HERE)
    assert (x, y) == (0, 1920) and len(rows) == 8 and {len(r) for r in rows} == {8}
    assert rows[0][0] == "4" and rows[-1][-1] == "2"


@pytest.mark.parametrize(
    "value, letter", [(0, "0"), (1, "1"), (2, "2"), (9, "2"), (10, "3"), (40, "3"), (41, "4"), (us_fire.NONE, "-")]
)
def test_the_limits_are_those_of_the_forest_service(value, letter):
    _, _, rows = us_fire.grid(*picture(lambda a: a.fill(value)), county(1200), HERE)
    assert set("".join(rows)) == {letter}


def test_land_of_another_county_is_marked():
    triangle = [np.array([(0, 0), (0, 2400), (2400, 0), (0, 0)]) * M]
    _, _, rows = us_fire.grid(*picture(lambda a: a.fill(1)), triangle, HERE)
    assert rows[0][-1] == us_fire.OUTSIDE and rows[-1][0] == "1"


def test_an_error_page_is_asked_for_again_and_a_county_is_kept(monkeypatch, tmp_path):
    asked = []

    def download(request, timeout):
        asked.append(request.full_url)
        if len(asked) == 1:
            return b"<html>busy</html>"
        out = io.BytesIO()
        width, height = (int(v) for v in request.full_url.split("size=")[1].split("&")[0].split("%2C"))
        Image.fromarray(np.full((height, width), 7, np.uint16)).save(out, "TIFF")
        return out.getvalue()

    monkeypatch.setattr(us_fire, "download", download)
    monkeypatch.setattr(us_fire.time, "sleep", lambda _: None)
    a, west, north = us_fire.picture("00000", county(900), tmp_path)
    assert (a == 7).all() and len(asked) == 2
    again = us_fire.picture("00000", county(900), tmp_path)
    assert len(asked) == 2 and again[1:] == (west, north) and (again[0] == a).all()
