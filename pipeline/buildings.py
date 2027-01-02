"""What each building is: read from OpenStreetMap tags and the places inside it, then corrected by its roof and shape."""

import collections
import math
from dataclasses import dataclass, field

from .geo import distance_to_segment, signed_area, smallest_rect

OFFICE, HOUSE, TOWNHOUSES, SHOP, PLACE = 0, 1, 2, 3, 4  # numbers used in the tile files
HOUSE_TAGS = ("house", "residential", "detached", "garage", "shed", "terrace")
ROW_TAGS = ("yes", "apartments", "terrace", "residential")
FOR_ONE = ("house", "detached", "garage", "shed")  # never a tower, whatever number somebody typed
# Amenities with a shop front and a sign. Others (school, church, fire station, ...) are commercial but not shops.
STOREFRONTS = (
    "restaurant",
    "fast_food",
    "cafe",
    "ice_cream",
    "bar",
    "pub",
    "bank",
    "pharmacy",
    "dentist",
    "doctors",
    "clinic",
    "veterinary",
    "post_office",
    "fuel",
    "car_rental",
    "car_wash",
)
MINOR = ("atm", "parking", "public_bookcase", "vending_machine", "toilets", "bench")  # say nothing about a building

FIXED = ("canopy", "roof")  # open sided places: a measured height would be of whatever stands around them
# Metres, used where neither levels nor a measurement say more. Storey heights are for buildings with levels.
HEIGHT = {
    "canopy": 5,
    "roof": 4,
    "store": 4.5,
    "church": 7,
    "worship": 7,
    "parking": 12,
    "fast_food": 5,
    "bank": 5,
    "market": 8,
    "school": 5,
    "fire_station": 6.5,
    "hotel": 15,
    "tower": 24,
    "flats": 9,
}
HIGHEST = {"parking": 28, "bank": 9, "fast_food": 8, "store": 7}  # a taller measurement is the building next door
STOREY = {"parking": 3.1, "hotel": 3.3, "flats": 3}


@dataclass
class Building:
    id: (
        int | str
    )  # the map's own: a number for a simple outline, "r123" or "r123/2" for a part of a relation. 0: not on the map
    ring: list  # counter-clockwise, first point not repeated
    area: float
    centre: tuple  # average of the corners
    tag: str  # value of the "building" tag
    business: bool
    kind: int
    levels: float  # 0 when unknown
    height: float
    name: str = ""
    roof: tuple = (0, 0, 0)
    shop: bool = False
    signs: list = field(default_factory=list)  # (x, y, name, category)
    row: tuple | None = None  # townhouses only: (direction, length, depth, centre, garage side)
    place: str = ""  # recognisable type, see places.py
    drive: bool = False  # has a drive-through
    zone: str = ""  # landuse around it, for untagged and residential buildings
    row_units: int | None = None
    year: int = 0  # built, where a city says so
    measured: float = 0  # height tagged on the map, metres; 0 when there is none
    wall: tuple | None = None  # colour of its walls on the map
    top: tuple | None = None  # and of its roof
    glass: bool = False  # the map says its walls are glass or mirrors
    hotel: bool = False


def number(text, most):
    """A tag as a sensible positive number, else 0. Anyone can type anything on the map, "nan" included."""
    try:
        value = float(text or 0)
    except ValueError:
        return 0
    return value if 0 < value <= most else 0


COLOURS = {  # names people write on the map, with the shade such a wall usually has
    "white": (236, 234, 228),
    "black": (34, 35, 38),
    "grey": (142, 142, 140),
    "gray": (142, 142, 140),
    "silver": (178, 182, 186),
    "brown": (112, 78, 54),
    "beige": (214, 200, 172),
    "cream": (232, 222, 196),
    "tan": (196, 170, 132),
    "gold": (212, 168, 60),
    "yellow": (222, 196, 104),
    "orange": (204, 128, 66),
    "red": (150, 56, 46),
    "pink": (218, 168, 160),
    "blue": (70, 104, 146),
    "green": (78, 116, 88),
}


def colour(text):
    """A colour tag as (r, g, b), or None for a word we do not know."""
    text = (text or "").strip().lower()
    if text.startswith("#") and len(text) in (4, 7):
        digits = text[1:] if len(text) == 7 else "".join(c * 2 for c in text[1:])
        try:
            return tuple(int(digits[k : k + 2], 16) for k in (0, 2, 4))
        except ValueError:
            return None
    return COLOURS.get(text)


def buried(tags):
    """Under the ground, such as a subway station, which would lie over the streets like a slab. A layer below zero alone does not
    tell: people also give it to ordinary buildings."""
    return tags.get("location") == "underground" or (
        str(tags.get("layer", "")).startswith("-") and tags["building"] in ("train_station", "subway", "bunker")
    )


def read_building(way, ring):
    """Building from an OSM way, or None when it is too small to matter. ring repeats its first point."""
    ring = ring[:-1]
    area = signed_area(ring)
    if abs(area) < 12 or buried(way["tags"]):
        return None
    if area < 0:
        ring.reverse()
        area = -area
    tags = way["tags"]
    tag = tags["building"]
    house = tag in HOUSE_TAGS or (tag == "yes" and area < 520)
    small = tag in FOR_ONE
    # Now and then the house number got into the field for the floors.
    levels = number(tags.get("building:levels"), 10 if small else 200)
    tagged = number(
        tags.get("height", "").removesuffix("m"), 40 if small else 1000
    )  # metres; some cities have measured every one
    height = tagged or levels * (3 if house else 3.8) or guess_height(area, house, tag)
    centre = sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring)
    business = bool(tags.get("shop") or tags.get("amenity") or tags.get("office"))
    b = Building(way["id"], ring, area, centre, tag, business, int(house), levels, height, tags.get("name", ""))
    b.measured, b.year = tagged, int(number(tags.get("cityhop:year"), 2100))
    b.wall, b.top = colour(tags.get("building:colour")), colour(tags.get("roof:colour"))
    b.glass = tags.get("building:material", tags.get("material")) in ("glass", "mirror")
    b.hotel = tag == "hotel" or tags.get("tourism") == "hotel" or tags.get("amenity") == "casino"
    add_storefront(b, tags, *centre)
    return b


def add_storefront(b, tags, x, y):
    """Make b a shop with a sign if these tags, its own or a place's, describe a storefront."""
    if tags.get("shop") and tags["shop"] != "vacant":
        category = "shop"
    elif tags.get("amenity") in STOREFRONTS:
        category = tags["amenity"]
    elif tags.get("office") and b.tag not in HOUSE_TAGS + ("apartments",):
        category = "office"
    else:
        return
    if b.tag == "roof":  # petrol station canopy
        return
    b.shop = True
    if tags.get("name") and tags["name"] not in [s[2] for s in b.signs]:
        b.signs.append((x, y, tags["name"], category))


def add_place(b, tags, x, y):
    """A named point from the map lies inside b."""
    if tags.get("shop") or tags.get("amenity", "atm") not in MINOR:
        b.business = True  # an office alone does not count: a row of homes may hold one
    add_storefront(b, tags, x, y)


def guess_height(area, house, tag):
    if area < 45:
        return 3
    if house:
        return 5.6
    return 11 if tag == "apartments" else 7


def default_height(place, levels):
    return HEIGHT[place] if place in FIXED or not levels else levels * STOREY.get(place, 3.8)


def classify(b, roof, roads=(), override={}, brightness=None):
    """Set roof, and correct kind, height and row. override is this building's entry in overrides.json. Give a brightness when
    roof is made up: then the colour must not decide what the building is."""
    b.roof = roof
    if brightness is None:
        brightness = sum(roof) / 3
    direction, length, depth, centre = smallest_rect(b.ring)
    forced = override.get("town")
    if forced or (b.place in ("", "flats") and looks_like_row(b, brightness, length, depth)):
        side = garage_side(direction, depth, centre, roads, override.get("garage"))
        b.kind, b.height, b.row = TOWNHOUSES, 9, (direction, length, depth, centre, side)
        b.row_units = override.get("units")
        b.signs = []
    elif b.place:
        b.kind, b.height = PLACE, default_height(b.place, b.levels)
    elif b.shop and (b.levels >= 3 or b.tag == "apartments"):  # shops below, homes or offices above
        b.kind, b.height = OFFICE, b.levels * 3.8 or b.height
    elif b.shop:
        b.kind, b.height = SHOP, b.levels * 3.8 or (5 if b.area < 1500 else 7)
    elif b.kind == HOUSE and (b.business or (b.tag == "yes" and brightness > 185)):
        b.kind, b.height = OFFICE, 5  # small and commercial: tagged so, or a white flat roof


def big_city(b):
    """For dense cities, after classify: nothing is a suburban house, and a height on the map beats our estimate."""
    if b.kind in (HOUSE, TOWNHOUSES) or b.place == "brick_office":
        b.kind, b.place, b.row = OFFICE, "", None  # flat roofed, on its real outline
    if not b.measured or (b.kind == PLACE and b.place in FIXED):
        return
    if (b.kind == SHOP and b.measured > 7) or (b.kind == PLACE and b.measured > HIGHEST.get(b.place, 999)):
        b.kind, b.place = OFFICE, ""  # the shop or bank is only the ground floor
    b.height = max(3, b.measured)


def looks_like_row(b, brightness, length, depth):
    return (
        not b.business
        and b.tag in ROW_TAGS
        and 400 < b.area < 1300
        and 9 < depth < 19
        and length > max(32, 2.1 * depth)
        and brightness < 150
        and b.area > 0.8 * length * depth
    )


def join_rows(buildings, roads_near):
    """Short blocks that stand in line with townhouses are townhouses too. Alone they look like one large house, because the map often
    says only building=yes. Call it once every building has its kind. roads_near(b) gives the roads around a building."""
    rows = collections.defaultdict(list)
    for b in buildings:
        if b.kind == TOWNHOUSES:
            rows[int(b.centre[0] // 64), int(b.centre[1] // 64)].append(b.row)
    changed = []
    for b in buildings if rows else ():
        if b.kind != HOUSE or b.business or b.tag not in ROW_TAGS or not 250 < b.area < 1300:
            continue
        u, length, depth, centre = smallest_rect(b.ring)
        if not (9 < depth < 19 and length > 1.25 * depth and b.area > 0.85 * length * depth):
            continue
        i, j = int(centre[0] // 64), int(centre[1] // 64)
        for v, _, other, at, _ in (r for di in (-1, 0, 1) for dj in (-1, 0, 1) for r in rows.get((i + di, j + dj), ())):
            if (
                math.dist(at, centre) < 60 and abs(other - depth) < 3 and abs(u[0] * v[1] - u[1] * v[0]) < 0.1
            ):  # within 6 degrees
                changed.append((b, (u, length, depth, centre, garage_side(u, depth, centre, roads_near(b)))))
                break
    for b, row in changed:  # afterwards, so that one guess does not lead to the next
        b.kind, b.height, b.row, b.place, b.signs = TOWNHOUSES, 9, row, "", []
    return len(changed)


def garage_side(direction, depth, centre, roads, compass=None):
    """1 or -1: which long side has the garages. The given compass side, else the side nearest a small road."""
    nx, ny = -direction[1], direction[0]
    if compass:
        return 1 if nx * {"W": -1, "E": 1}.get(compass, 0) + ny * {"N": 1, "S": -1}.get(compass, 0) > 0 else -1
    small = [r for r in roads if 4 < r.width < 9]

    def gap(side):
        front = centre[0] + nx * side * depth / 2, centre[1] + ny * side * depth / 2
        return min(
            (distance_to_segment(front, p, q) for r in small for p, q in zip(r.points, r.points[1:])), default=99
        )

    return 1 if gap(1) < gap(-1) else -1
