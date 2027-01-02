"""One price for many homes, with made-up sales in a made-up town."""

import datetime
import itertools
import random

import pytest

from pipeline import deals

DAY = datetime.date(2026, 3, 2)
count = itertools.count(1)


def sale(price, days=0, at=(41.0, -73.0), kind="house", deed="", address=None):
    day = DAY + datetime.timedelta(days=days)
    return {
        "price": price,
        "day": day,
        "at": at,
        "kind": kind,
        "deed": deed,
        "address": address or f"{next(count)} ELM ST",
    }


@pytest.fixture
def town():
    """400 ordinary homes of about $400,000, each sold by itself, spread over four kilometres and two hundred days."""
    r = random.Random(1)
    spot = lambda: (41 + r.uniform(-0.02, 0.02), -73 + r.uniform(-0.02, 0.02))
    return [sale(r.randrange(300, 500) * 1000, r.randrange(200), spot()) for _ in range(400)]


def in_a_row(n, **more):
    return [sale(at=(41 + k * 0.0002, -73), **more) for k in range(n)]


def over_town(n, **more):
    return [sale(at=(41 + k * 0.006 - 0.02, -73), **more) for k in range(n)]


def left_out(town, group):
    out = deals.whole_prices(town + group)
    assert not out & {id(r) for r in town}, "the other homes of the town stay"
    return {id(r) in out for r in group}


def test_homes_on_one_deed_all_have_the_price_of_the_whole(town):
    assert left_out(town, in_a_row(2, price=400_000, deed="77")) == {True}


def test_a_flat_and_its_parking_space_on_one_deed_are_one_home(town):
    assert left_out(town, in_a_row(2, price=400_000, deed="77", address="5 OAK ST")) == {False}


def test_a_building_bought_at_once_is_left_out(town):
    flats = [sale(12_034_500, kind="condo", address=f"9 OAK ST UNIT {n}") for n in range(40)]
    ordinary = [sale(350_000 + n * 1000, n, kind="condo") for n in range(20)]
    assert left_out(town + ordinary, flats) == {True}


def test_houses_all_over_town_with_one_price_are_one_deal(town):
    assert left_out(town, over_town(6, price=387_250)) == {True}, "even when the price looks usual"


def test_where_only_the_month_is_known_a_builder_may_have_one_price_all_over_town(town):
    first = -(DAY.day - 1)
    assert left_out(town, over_town(6, price=387_250, days=first)) == {False}
    assert left_out(town, over_town(6, price=2_387_250, days=first)) == {True}


def test_new_homes_in_one_street_may_cost_the_same(town):
    assert left_out(town, in_a_row(8, price=449_990)) == {False}
    assert left_out(town, in_a_row(8, price=449_990 * 8)) == {True}


def test_each_with_its_own_deed_was_sold_by_itself(town):
    own = lambda group: [{**r, "deed": f"d{n}"} for n, r in enumerate(group)]
    assert left_out(town, own(over_town(6, price=387_250))) == {False}
    assert left_out(town, own(in_a_row(6, price=900_000))) == {False}
    assert left_out(town, own(in_a_row(6, price=6_000_000))) == {True}, "the whole price, written on six deeds"


def test_the_same_round_price_on_one_day_can_be_chance(town):
    busy = [sale(400_000, n, (41.01, -73.01)) for n in range(200)]
    assert left_out(town + busy, over_town(2, price=400_000)) == {False}
    assert left_out(town, over_town(2, price=900_000)) == {False}, "two dear homes, far apart"


def test_two_neighbours_for_twice_the_usual_price_are_one_deal(town):
    assert left_out(town, in_a_row(2, price=800_000)) == {True}
    assert left_out(town, in_a_row(2, price=420_000)) == {False}


def test_a_dear_home_stays_among_dear_homes_and_a_slip_of_the_pen_goes(town):
    beach = [sale(n * 1_000_000, n, (41.2, -73.2)) for n in range(15, 30)]
    villa, slip, half = sale(60_000_000, at=(41.2, -73.2)), sale(40_000_000), sale(25_000)
    dear = sale(4_000_000)
    found = [*town, *beach, villa, slip, half, dear]
    assert deals.odd_prices(found) == {id(slip), id(half)}


def test_nothing_sold_is_fine():
    assert deals.whole_prices([]) == deals.odd_prices([]) == set()


def test_a_very_common_price_is_no_sum_too_large():
    assert deals.expected(2000, 40_000, 5_000, 90_000, 10**6) > 1 > deals.expected(6, 30, 1, 90_000, 10**6)
