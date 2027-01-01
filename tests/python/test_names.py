import gzip
import json

from pipeline import names, sync
from pipeline.geo import TILE


def test_what_something_is():
    assert names.kind({"place": "suburb"}) == names.HOOD and names.kind({"leisure": "stadium", "building": "yes"}) == names.STADIUM
    assert names.kind({"highway": "motorway", "bridge": "yes"}) == names.BRIDGE and names.kind({"highway": "primary", "wikidata": "Q1"}) is None
    assert names.kind({"boundary": "administrative", "type": "boundary"}) is None and names.kind({"boundary": "national_park"}) == names.PARK
    assert names.kind({"place": "suburb", "boundary": "administrative", "type": "boundary"}) is None        # a border: the point has the facts


def test_fame_is_counted():
    shop = names.fame({"shop": "yes"}, names.BUILDING)
    local = names.fame({"place": "neighbourhood", "wikidata": "Q1"}, names.HOOD)
    brooklyn = names.fame({"place": "suburb", "wikidata": "Q2", "wikipedia": "en:Brooklyn", "population": "2736074", "name:ru": "x", "name:ja": "y"}, names.HOOD)
    assert shop == 0 < local < brooklyn and brooklyn > 12
    main, other = ({"place": "suburb", "name": "La Jolla", "wikidata": "Q3", "wikipedia": w} for w in ("en:La Jolla", "en:La Jolla, Placentia, California"))
    assert names.fame(main, names.HOOD) > names.fame(other, names.HOOD)
    assert names.kind({"highway": "residential", "name": "Bourbon Street", "wikipedia": "en:Bourbon Street"}) == names.STREET and names.kind({"highway": "residential", "name": "Oak Street"}) is None


def test_you_stand_on_the_street_and_face_it():
    street = [80, 1, 0, [0, 1000, TILE * 10, 0]]          # named, along y = 100
    tile = {"names": ["", "Main Street"], "r": [[80, 0, 0, [0, 2000, TILE * 10, 0]], [30, 1, 1, [0, 1900, TILE * 10, 0]], street]}
    x, y, a = names.stand(200, 180, lambda i, j: tile if (i, j) == (0, 0) else None)
    assert (round(x), round(y), round(a, 2)) == (200, 100, 0)       # not the nameless road or the path, which are closer
    assert names.stand(200, 180, lambda i, j: None) is None


def test_a_known_name_is_found_by_its_words_and_a_shop_only_by_its_start():
    rows = {"Wrigley Field": [["17031", 1, 2, 0, names.STADIUM, 9]], "Corner Field Shop": [["17031", 1, 2, 0]]}
    keys = {"Wrigley Field": "wrigley field", "Corner Field Shop": "corner field shop"}
    assert sorted(names.entries(rows, keys)) == [("corner field shop", "Corner Field Shop"), ("field", "Wrigley Field"), ("wrigley field", "Wrigley Field")]


def test_a_cut_keeps_the_best_known(monkeypatch):
    monkeypatch.setattr(names, "MOST", 2)
    rows = {"Disneyland": [["06059", 1, 2, 0, names.SIGHT, 9]], "Disc Golf": [["06059", 1, 2, 0]], "Dish": [["06059", 1, 2, 0]]}
    out = names.split([(n.lower(), n) for n in rows], rows)
    assert out["dis"] == {"": 5, "Disneyland": rows["Disneyland"]} and out["disne"] == {"Disneyland": rows["Disneyland"]} and out["dish_"] == {"Dish": rows["Dish"]}


def test_names_are_spelled_as_the_search_box_does():
    assert names.spelled(["The Alamo", "St. Mary's", "Peña Blvd"]) == {"The Alamo": "alamo", "St. Mary's": "street marys", "Peña Blvd": "pena boulevard"}


def test_the_list_of_places_is_uploaded_like_the_streets(tmp_path):
    class Fake(dict):
        def names(self, prefix): return sorted(k for k in self if k.startswith(prefix))
        def put(self, key, body, cache): self[key] = body
        def size(self): return 0
    folder, places, store = tmp_path / "names/0123456789", tmp_path / "places.gz", Fake()
    folder.mkdir(parents=True)
    (folder / "dis.json.gz").write_bytes(b"x")
    places.write_bytes(gzip.compress(json.dumps({"names": "0123456789"}).encode()))
    assert sync.streets(store, str(tmp_path), str(places)) == 0
    assert sync.streets(store, str(tmp_path), str(places), "names") == 1 and "names/0123456789/dis.json.gz" in store
