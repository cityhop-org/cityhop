"""What OpenStreetMap says about sidewalks, as one character for each road of a square."""

import made_up_town
import pytest

from pipeline import sidewalks
from pipeline.tiles import encode_tile, sort_into_tiles

way = made_up_town.way
STREET = [(20, 100), (220, 100)]  # runs east, so its left is north


def coded(*ways):
    """The `sw` of a square with these streets and paths."""
    tiles, *_ = sort_into_tiles(list(ways), made_up_town.projection)
    return encode_tile(tiles[0, 0], 0, 0, lambda x, y: 300, [])["sw"]


@pytest.mark.parametrize(
    "tags, code, says",
    [
        ({}, "", "not known"),
        ({"sidewalk": "both"}, "a", "yes"),
        ({"sidewalk": "left"}, "6", "yes"),
        ({"sidewalk": "right"}, "9", "yes"),
        ({"sidewalk": "no"}, "5", "no"),
        ({"sidewalk": "none"}, "5", "no"),
        ({"sidewalk__both": "no"}, "5", "no"),
        ({"sidewalk__both": "separate"}, "f", "yes"),
        ({"sidewalk__left": "no", "sidewalk__right": "separate"}, "d", "yes"),
        ({"sidewalk__left": "no"}, "1", "not known"),  # nobody said anything about the other side
        ({"sidewalk__left": "yes"}, "2", "yes"),
        ({"sidewalk": "yes"}, "g", "yes"),
        ({"sidewalk": "separate"}, "g", "yes"),
        ({"sidewalk": "separate", "sidewalk__left": "no"}, "d", "yes"),
        ({"sidewalk": "both", "sidewalk__left": "separate"}, "b", "yes"),
        ({"sidewalk": "shoulder"}, "", "not known"),
    ],
)
def test_what_the_tags_say(tags, code, says):
    assert coded(way(1, STREET, highway="residential", **tags)) == code
    assert sidewalks.answer(sidewalks.told({k.replace("__", ":"): v for k, v in tags.items()})) == says


def test_a_path_beside_the_street_is_its_sidewalk():
    street = way(1, STREET, highway="residential")
    path = lambda points, **tags: way(2, points, highway="footway", **tags)
    north, south = [(20, 107), (220, 107)], [(220, 93), (20, 93)]
    assert coded(street, path(north, footway="sidewalk")) == "3"
    assert coded(street, path(south, footway="sidewalk")) == "c"
    assert coded(street, path(north)) == ""  # the map does not call it a sidewalk
    assert coded(street, path([(20, 130), (220, 130)], footway="sidewalk")) == ""  # that of another street
    assert coded(street, path([(20, 107), (120, 107)], footway="sidewalk")) == ""  # only along half of it
    assert coded(street, path([(100, 80), (100, 120)], footway="sidewalk")) == ""  # across it
    crossing = way(3, [(120, 107), (135, 107)], highway="footway", footway="crossing")
    rest = way(4, [(135, 107), (220, 107)], highway="footway", footway="sidewalk")
    assert coded(street, path([(20, 107), (120, 107)], footway="sidewalk"), crossing, rest) == "3"


def test_the_tags_of_a_street_win_over_the_paths_beside_it():
    path = way(2, [(20, 107), (220, 107)], highway="footway", footway="sidewalk")
    assert coded(way(1, STREET, highway="residential", sidewalk="no"), path) == "5"
    # Said by both: then it is drawn once, as the path.
    assert coded(way(1, STREET, highway="residential", sidewalk="both"), path) == "b"


def test_each_road_has_its_place():
    roads = [
        way(1, STREET, highway="residential"),
        way(2, [(20, 200), (220, 200)], highway="footway", sidewalk="both"),  # a path has no sidewalk
        way(3, [(20, 300), (220, 300)], highway="residential", sidewalk="both"),
        way(4, [(20, 400), (220, 400)], highway="residential"),
    ]
    assert coded(*roads) == "00a"  # what is not known at the end is left out


def test_a_street_cut_at_the_edge_keeps_its_sides():
    tiles, *_ = sort_into_tiles(
        [way(1, [(-100, 100), (100, 100)], highway="residential", sidewalk="left")], made_up_town.projection
    )
    assert [t.roads[0].walk for t in tiles.values()] == [(2, 1, False)] * 2


def test_counting():
    by_tags, by_all, paths = sidewalks.count(
        [
            way(1, STREET, highway="residential"),
            way(2, [(20, 107), (220, 107)], highway="footway", footway="sidewalk"),
            way(3, [(20, 300), (120, 300)], highway="residential", sidewalk="no"),
            way(4, [(20, 400), (120, 400)], highway="service"),
        ],
        made_up_town.projection,
    )
    near = lambda by: {k: round(v) for k, v in by.items()}
    assert near(by_tags) == {"nothing": 200, "none": 100}
    assert near(by_all) == {"yes": 200, "no": 100}
    assert round(paths) == 200
