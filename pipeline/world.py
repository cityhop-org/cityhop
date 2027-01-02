"""The long form of a building: one readable record with the source of each value. What may be in it: schemas/world/building.schema.json.
Why: docs/world.md. Nothing in the builder writes these yet, that is the next step there."""

import functools
import json
import os

SCHEMA = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "schemas/world/building.schema.json")
VERSION = "building/1"


def name_of(number):
    """A Building's id in the builder (buildings.py) as everyone may use it: 123 is osm:w123, "r123/2" is osm:r123/2."""
    if not number:
        raise ValueError("This building is not on the map, so it has no id")  # a pump roof that places.py made up
    return f"osm:{number}" if isinstance(number, str) else f"osm:w{number}"


def fact(value, source, sure, date=None):
    """One value and who says so. date: when it was true, left out when the source does not say."""
    return {"value": value, "source": source, **({"date": date} if date else {}), "sure": sure}


def building(number, outline, kind, wall_height_m, **more):
    """One building from its facts. A fact that is None is left out: nobody knows."""
    facts = {"outline": outline, "kind": kind, "wall_height_m": wall_height_m, **more}
    return {"schema": VERSION, "id": name_of(number), **{k: v for k, v in facts.items() if v is not None}}


@functools.cache
def checker():
    import jsonschema  # in the group "dev", like the tests: only building and testing need it

    with open(SCHEMA) as f:
        return jsonschema.Draft7Validator(json.load(f))


def problems(entity):
    """[(where, what)] that is wrong with a building, [] when it is as the schema says."""
    return [("".join(f"/{p}" for p in e.absolute_path), e.message) for e in checker().iter_errors(entity)]


def line(entity):
    """The building as one line of text. Refuses one that is not as the schema says."""
    if wrong := problems(entity):
        raise ValueError(f"{entity.get('id')}: " + "; ".join(f"{where} {what}" for where, what in wrong))
    return json.dumps(entity, separators=(",", ":"), ensure_ascii=False, allow_nan=False) + "\n"
