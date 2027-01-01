from pipeline.destinations import destinations


def test_address_faces_home_from_street_and_skips_walkways():
    tile = dict(
        names=["Kent Avenue"],
        r=[[18, 0, 1, [0, 90, 500, 0]], [80, 0, 0, [0, 0, 500, 0]]],
        v=[[20, 10, "1803 Kent Avenue"], [400, 400, "Outside"]],
        p=[],
    )
    assert destinations([((0, 0), tile)]) == {"1803 Kent Avenue": [20, 0, 0]}
