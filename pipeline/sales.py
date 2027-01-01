"""New York condo and co-op sales, by unit: city sales records matched to our buildings, with the floor read from the unit.

Free city data (data.cityofnewyork.us): rolling sales for the last year, and tax lots (PLUTO) for addresses and floor counts."""

import math
import re
from collections import defaultdict
from dataclasses import dataclass

from .geo import inside
from .sources import new_york as rows

LOWEST = 100_000  # below this it is a family transfer, a parking space or a storage room
NEAR = 30  # metres from a lot's centre to its building when the centre falls in a courtyard
WORDS = {
    "FIRST": "1",
    "SECOND": "2",
    "THIRD": "3",
    "FOURTH": "4",
    "FIFTH": "5",
    "SIXTH": "6",
    "SEVENTH": "7",
    "EIGHTH": "8",
    "NINTH": "9",
    "TENTH": "10",
    "ELEVENTH": "11",
    "TWELFTH": "12",
    "AVENUE": "AVE",
    "STREET": "ST",
    "PLACE": "PL",
    "WEST": "W",
    "EAST": "E",
    "NORTH": "N",
    "SOUTH": "S",
    "SQUARE": "SQ",
    "ROAD": "RD",
    "DRIVE": "DR",
}


@dataclass
class Sale:
    unit: str
    floor: int  # 0 when the unit does not say
    price: int
    month: str  # 2026-07


def plain(address):
    """One spelling for an address: '516 West 47th Street, 4M' and '516 W 47 STREET' are the same."""
    text = address.upper().split(",")[0].replace("AVENUE OF THE AMERICAS", "6 AVE").replace(".", "")
    text = re.sub(r"\b(\d+)(ST|ND|RD|TH)\b", r"\1", text)
    return " ".join(WORDS.get(word, word) for word in text.split())


def floor_of(unit, levels):
    """Floor for '15A', '603', 'W8C' or 'PH'. 0 when it can't be told: a bare '12' may be the twelfth flat, not the floor."""
    unit = re.sub(r"[\s\-/#.]", "", unit.upper())
    if re.fullmatch(r"(PH|PENTHOUSE)\w*", unit):
        return round(levels)
    m = re.fullmatch(r"[NSEW]?(\d{1,2})[A-Z]{1,3}\d?", unit)
    floor = int(m[1]) if m else int(unit[:-2]) if re.fullmatch(r"\d{3,4}", unit) else 0
    # Towers skip 13 and market themselves a few floors taller; far beyond that, the number is not a floor.
    return min(floor, round(levels)) if floor <= levels * 1.2 + 1 else 0


def is_home(category):
    """Condo and co-op flats, not shops, offices, parking or whole buildings."""
    return ("COOP" in category or "CONDO" in category) and int(category[:2]) < 18


class Finder:
    """Building for an address or a tax lot."""

    def __init__(self, buildings, elements, lots, projection):
        self.cells = defaultdict(list)
        for b in buildings:
            xs, ys = [p[0] for p in b.ring], [p[1] for p in b.ring]
            for i in range(int(min(xs) // 50), int(max(xs) // 50) + 1):
                for j in range(int(min(ys) // 50), int(max(ys) // 50) + 1):
                    self.cells[i, j].append(b)
        by_id = {b.id: b for b in buildings}
        self.by_address, self.by_lot, self.levels = {}, {}, {}
        for lot in lots:
            b = self.at(*projection.to_local(float(lot["latitude"]), float(lot["longitude"])), NEAR)
            if not b:
                continue
            self.by_lot[int(float(lot["bbl"]))] = b
            if lot.get("address"):
                self.by_address[plain(lot["address"])] = b
            self.levels[b.id] = max(self.levels.get(b.id, 0), float(lot.get("numfloors") or 0))
        for e in elements:  # addresses drawn on the map are more exact than the middle of a lot, so they win
            tags = e.get("tags", {})
            if "addr:housenumber" not in tags or "addr:street" not in tags:
                continue
            b = (
                by_id.get(e["id"])
                if e["type"] == "way"
                else self.at(*projection.to_local(e["lat"], e["lon"]))
                if e["type"] == "node"
                else None
            )
            if b:
                self.by_address[plain(f"{tags['addr:housenumber']} {tags['addr:street']}")] = b

    def at(self, x, y, near=0):
        found = [b for b in self.cells[int(x // 50), int(y // 50)] if inside((x, y), b.ring)]
        if found:
            return max(found, key=lambda b: b.area)
        around = (
            [b for i in (-1, 0, 1) for j in (-1, 0, 1) for b in self.cells[int(x // 50) + i, int(y // 50) + j]]
            if near
            else []
        )
        best = min(around, key=lambda b: math.dist(b.centre, (x, y)), default=None)
        return best if best and math.dist(best.centre, (x, y)) <= near else None

    def floors(self, b):
        """The city's count when it fits the building's height, since one lot can hold a tower and a low annex."""
        count = self.levels.get(b.id, 0)
        return count if count and 2.4 <= b.height / count <= 6.5 else max(1, round(b.height / 3.3))


def match(buildings, elements, lots, sales, projection):
    """{building id: (floors, [Sale, newest first])}, and how many sales were usable."""
    finder, found, usable = Finder(buildings, elements, lots, projection), {}, 0
    for s in sales:
        price = int(re.sub(r"\D", "", s.get("sale_price") or "") or 0)
        if price < LOWEST or not is_home(s["building_class_category"]):
            continue
        usable += 1
        lot = int(s["borough"]) * 10**9 + int(s["block"]) * 10**4 + int(s["lot"])
        b = finder.by_address.get(plain(s["address"])) or finder.by_lot.get(lot)
        if not b:
            continue
        unit = (s.get("apartment_number") or "").strip() or (
            s["address"].split(",")[-1].strip() if "," in s["address"] else ""
        )
        levels = finder.floors(b)
        found.setdefault(b.id, (round(levels), []))[1].append(
            Sale(unit, floor_of(unit, levels), price, s["sale_date"][:7])
        )
    for _, sold in found.values():
        sold.sort(key=lambda s: s.month, reverse=True)
    return found, usable


def load(raw, town, elements, buildings, projection):
    south, west, north, east = town["box"]
    lots = rows(
        raw,
        "lots",
        "64uk-42ks",
        f"latitude between {south} and {north} and longitude between {west} and {east}",
        "bbl,address,latitude,longitude,numfloors",
    )
    sales = rows(
        raw,
        "sales",
        "usep-8jbt",
        f"borough='{town['sales']['borough']}'",
        "borough,block,lot,address,apartment_number,building_class_category,sale_price,sale_date",
    )
    return match(buildings, elements, lots, sales, projection)
