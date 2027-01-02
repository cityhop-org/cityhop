"""Prices that are not the price of one home.

When somebody buys forty homes with one deed, the records often give the whole price for each of them. This finds such groups and
leaves them out. The number of the deed says it best. Where a source has none, homes with the same day and price are one deal when
chance cannot explain it, and when they lie apart or cost much more than the homes around them. New homes in one street that really
sell for the same price stay. What is left and is still far from every price around it is a slip of the pen or half a house."""

import collections
import math
import statistics

NEAR = 300  # metres: homes this close together may be one new building or street
CELL = 0.01  # degrees, about 1 km: the prices of a neighbourhood are those of its own cell and the eight around it
MANY = 3  # parcels at one address on one deed: more than a flat with two places to park
FEW = 8  # with fewer sales around it, a home is compared with its whole county or city
CHANCE = 0.05  # a group is no coincidence when fewer than this many like it are expected in the whole source
ABOVE = 1.6  # times the usual price around: more than a new home costs beside old ones
OTHER_DEEDS = 2.5  # the same when each home has a deed of its own: then the price must be far off to doubt it
APART = 5  # the same for only two homes that are not neighbours, but
TOWN = 5_000  # metres at most from each other
FAR_ABOVE, FAR_BELOW = 25, 1 / 10  # times the usual price around: outside this it is not the price of one whole home


def metres(a, b):
    return math.hypot((a[0] - b[0]) * 111_000, (a[1] - b[1]) * 111_000 * math.cos(math.radians(a[0])))


def ends(group):
    return group[0]["at"], group[-1]["at"]


def home(r):
    return r["address"].upper(), round(r["at"][0], 4), round(r["at"][1], 4), r["parcel"]


class Around:
    """The usual price around a home, among homes of its kind. Groups with one day and price count once, so a deal cannot vouch for itself."""

    def __init__(self, found):
        once = {(r["day"], r["price"], r["kind"], self.cell(r)): r for r in found}.values()
        self.cells, self.all, self.known = collections.defaultdict(list), collections.defaultdict(list), {}
        for r in once:
            self.cells[r["kind"], *self.cell(r)].append(r["price"])
            self.all[r["kind"]].append(r["price"])
        self.all = {kind: statistics.median(prices) for kind, prices in self.all.items()}

    @staticmethod
    def cell(r):
        return math.floor(r["at"][0] / CELL), math.floor(r["at"][1] / CELL)

    def times(self, r):
        """How many times the usual price this is."""
        key = r["kind"], *self.cell(r)
        if key not in self.known:
            kind, i, j = key
            prices = [p for a in (-1, 0, 1) for b in (-1, 0, 1) for p in self.cells.get((kind, i + a, j + b), ())]
            self.known[key] = statistics.median(prices) if len(prices) >= FEW else None
        return r["price"] / (self.known[key] or self.all[r["kind"]])


def groups(found, key):
    """The sales that share something and are of two homes or more."""
    out = collections.defaultdict(list)
    for r in found:
        if k := key(r):
            out[k].append(r)
    return [g for g in out.values() if len({home(r) for r in g}) > 1]


def one_each(found):
    """One record of each sale. Some tables have a row for every shape of a parcel, so a flat in a complex comes up to thirty times, each
    at another point. Rows with one address, price and month are one sale, unless their parcel numbers and their deeds both differ: then
    they are flats whose numbers are missing. Two or three parcels on one deed are a flat and its parking space, or a house on two lots.
    More than that stay as they are, for whole_prices() to judge. Of the points the one in the middle of the others is kept."""
    out, same = [], collections.defaultdict(list)
    for r in found:
        same[r["address"].upper(), r["price"], r["day"].year, r["day"].month].append(r)
    for g in same.values():
        sales = []
        for r in g:
            mine = [s for s in sales if any(alike(r, o) for o in s)]
            sales = [s for s in sales if s not in mine] + [[r, *(o for s in mine for o in s)]]
        for s in sales:
            parcels = {r["parcel"] for r in s}
            firsts = {r["parcel"]: r for r in s} if len(parcels) > MANY else {None: s[0]}
            for parcel, first in firsts.items():
                points = [r["at"] for r in s if parcel in (None, r["parcel"])]
                out.append({**first, "at": min(points, key=lambda p: sum(metres(p, q) for q in points))})
    return out


def alike(a, b):
    """Whether two rows with one address, price and month are the same sale: nothing that both of them say is different."""
    said = [(a[k], b[k]) for k in ("parcel", "deed") if a[k] and b[k]]
    return not said or any(x == y for x, y in said)


def expected(homes, that_day, with_price, found, kinds_of_group):
    """How many groups as large as this would come about by chance, when the price is as common as on other days."""
    rate = that_day * with_price / found
    power = math.log(kinds_of_group) + homes * math.log(rate) - math.lgamma(homes + 1)
    return math.exp(min(power, 100))


def whole_prices(found):
    """The sales whose price was paid for several homes together, as a set of id()s."""
    out = {id(r) for g in groups(found, lambda r: r["deed"] and (r["deed"], r["day"], r["price"])) for r in g}
    rest = [r for r in found if id(r) not in out]
    around, days = Around(rest), collections.Counter(r["day"] for r in rest)
    prices = collections.Counter(r["price"] for r in rest)
    for g in groups(rest, lambda r: (r["day"], r["price"])):
        homes, day, price = len({home(r) for r in g}), g[0]["day"], g[0]["price"]
        elsewhere = max(1, prices[price] - len(g))
        if homes > 2 and expected(homes, days[day], elsewhere, len(rest), len(days) * len(prices)) > CHANCE:
            continue
        own_deeds = all(r["deed"] for r in g)
        close = sum(any(home(o) != home(r) and metres(r["at"], o["at"]) < NEAR for o in g) for r in g)
        together = close * 2 > len(g)
        times = statistics.median(around.times(r) for r in g)
        if homes == 2 and not together:
            one = not own_deeds and day.day > 1 and min(around.times(r) for r in g) > APART and metres(*ends(g)) < TOWN
        else:
            # All over town on one day is one deal. In one month it may be a builder with one price: some sources give no day.
            apart = not together and not own_deeds and day.day > 1
            one = times > (OTHER_DEEDS if own_deeds else ABOVE) or apart
        if one:
            out |= {id(r) for r in g}
    return out


def odd_prices(found):
    """The sales that are far from every price around them."""
    around = Around(found)
    return {id(r) for r in found if not FAR_BELOW <= around.times(r) <= FAR_ABOVE}
