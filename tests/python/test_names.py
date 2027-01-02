import gzip
import json
import os
import pathlib

import osmium
import pytest
from made_up_town import projection, rect
from osmium.osm.mutable import Node, Relation, Way
from test_county import corner, usa, write_shapes  # noqa: F401
from test_sync import Fake

from pipeline import borders, county, names, sync
from pipeline.geo import TILE
from pipeline.tiles import write_json

HERE = pathlib.Path(__file__).parents[2]


def test_what_something_is():
    assert (
        names.kind({"place": "suburb"}) == names.HOOD
        and names.kind({"leisure": "stadium", "building": "yes"}) == names.STADIUM
    )
    assert (
        names.kind({"highway": "motorway", "bridge": "yes"}) == names.BRIDGE
        and names.kind({"highway": "primary", "wikidata": "Q1"}) is None
    )
    assert (
        names.kind({"boundary": "administrative", "type": "boundary"}) is None
        and names.kind({"boundary": "national_park"}) == names.PARK
    )
    assert (
        names.kind({"place": "suburb", "boundary": "administrative", "type": "boundary"}) is None
    )  # a border: the point has the facts


def test_fame_is_counted():
    shop = names.fame({"shop": "yes"}, names.BUILDING)
    local = names.fame({"place": "neighbourhood", "wikidata": "Q1"}, names.HOOD)
    brooklyn = names.fame(
        {
            "place": "suburb",
            "wikidata": "Q2",
            "wikipedia": "en:Brooklyn",
            "population": "2736074",
            "name:ru": "x",
            "name:ja": "y",
        },
        names.HOOD,
    )
    assert shop == 0 < local < brooklyn and brooklyn > 12
    main, other = (
        {"place": "suburb", "name": "La Jolla", "wikidata": "Q3", "wikipedia": w}
        for w in ("en:La Jolla", "en:La Jolla, Placentia, California")
    )
    assert names.fame(main, names.HOOD) > names.fame(other, names.HOOD)
    assert (
        names.kind({"highway": "residential", "name": "Bourbon Street", "wikipedia": "en:Bourbon Street"})
        == names.STREET
        and names.kind({"highway": "residential", "name": "Oak Street"}) is None
    )


def test_you_stand_on_the_street_and_face_it():
    street = [80, 1, 0, [0, 1000, TILE * 10, 0]]  # named, along y = 100
    tile = {
        "names": ["", "Main Street"],
        "r": [[80, 0, 0, [0, 2000, TILE * 10, 0]], [30, 1, 1, [0, 1900, TILE * 10, 0]], street],
    }
    x, y, a = names.stand(200, 180, lambda i, j: tile if (i, j) == (0, 0) else None)
    assert (round(x), round(y), round(a, 2)) == (200, 100, 0)  # not the nameless road or the path, which are closer
    assert names.stand(200, 180, lambda i, j: None) is None


def test_a_known_name_is_found_by_its_words_and_a_shop_only_by_its_start():
    rows = {"Wrigley Field": [["17031", 1, 2, 0, names.STADIUM, 9]], "Corner Field Shop": [["17031", 1, 2, 0]]}
    keys = {"Wrigley Field": "wrigley field", "Corner Field Shop": "corner field shop"}
    assert sorted(names.entries(rows, keys)) == [
        ("corner field shop", "Corner Field Shop"),
        ("field", "Wrigley Field"),
        ("wrigley field", "Wrigley Field"),
    ]


def test_a_cut_keeps_the_best_known(monkeypatch):
    monkeypatch.setattr(names, "MOST", 2)
    rows = {
        "Disneyland": [["06059", 1, 2, 0, names.SIGHT, 9]],
        "Disc Golf": [["06059", 1, 2, 0]],
        "Dish": [["06059", 1, 2, 0]],
    }
    out = names.split([(n.lower(), n) for n in rows], rows)
    assert (
        out["dis"] == {"": 5, "Disneyland": rows["Disneyland"]}
        and out["disne"] == {"Disneyland": rows["Disneyland"]}
        and out["dish_"] == {"Dish": rows["Dish"]}
    )


def test_names_are_spelled_as_the_search_box_does():
    assert names.spelled(["The Alamo", "St. Mary's", "Peña Blvd"]) == {
        "The Alamo": "alamo",
        "St. Mary's": "street marys",
        "Peña Blvd": "pena boulevard",
    }


def put_map(path):
    """A small map: a quarter with its border, a stadium, a park, a shop street's bus stop, a school nobody wrote about, and two towns."""
    nodes, ways = [], []

    def point(i, x, y, **tags):
        nodes.append(Node(id=i, location=corner(x, y), tags={k.replace("__", ":"): v for k, v in tags.items()}))

    def shape(i, x, y, w, h, **tags):
        refs = []
        for p in rect(x, y, w, h)[:4]:
            refs.append(1000 + len(nodes))
            nodes.append(Node(id=refs[-1], location=corner(*p)))
        ways.append(Way(id=i, nodes=refs + refs[:1], tags=tags))

    point(
        1,
        -60,
        100,
        name="Old Quarter",
        place="suburb",
        population="50000",
        wikidata="Q1",
        wikipedia="en:Old Quarter",
        name__de="Altstadt",
        alt_name="The Docks;Dockside",
    )
    point(2, 50, 50, name="Testville", place="city", population="120000", wikidata="Q2")
    point(3, 1500, 50, name="Smallville", place="town", population="900")
    point(4, 1600, 90, name="Old Quarter", place="neighbourhood")
    point(5, 10, 10, name="Plain School", amenity="school")
    point(6, 20, 20, name="Main Road", highway="bus_stop")
    shape(30, 100, -300, 200, 100, name="Test Field", leisure="stadium", wikidata="Q3", wikipedia="en:Test Field")
    shape(31, -100, 400, 20, 20, wikidata="Q4")
    shape(32, -400, -400, 90, 90, name="Corner Park", leisure="park")
    with osmium.SimpleWriter(str(path)) as w:
        for o in sorted(nodes, key=lambda o: o.id):
            w.add_node(o)
        for o in ways:
            w.add_way(o)
        w.add_relation(
            Relation(
                id=40,
                members=[("w", 30, "outer")],
                tags={"type": "multipolygon", "name": "Test Resort", "tourism": "theme_park", "wikidata": "Q5"},
            )
        )
        w.add_relation(
            Relation(
                id=41,
                members=[("w", 30, "outer")],
                tags={
                    "type": "boundary",
                    "boundary": "administrative",
                    "name": "Old Quarter",
                    "place": "suburb",
                    "wikidata": "Q1",
                },
            )
        )


def test_the_map_file_is_read_for_what_people_look_for(tmp_path):
    put_map(tmp_path / "x.osm.pbf")
    found = {}
    for q in names.collect(str(tmp_path / "x.osm.pbf")):
        found.setdefault(q[0], []).append(q)
    assert sorted(found) == ["Corner Park", "Old Quarter", "Smallville", "Test Field", "Test Resort", "Testville"], (
        "no bus stop, no school without an article, nothing without a name"
    )
    quarter, twin = found["Old Quarter"]  # and not its border as a third
    assert (
        quarter[1] == ["The Docks", "Dockside"]
        and quarter[4] == names.HOOD
        and quarter[5] > twin[5] == 0
        and quarter[6] == 50000
    )
    x, y = projection.to_local(*found["Test Field"][0][2:4])
    assert abs(x - 200) < 1 and abs(y + 250) < 1, "the middle of its outline"
    assert found["Test Resort"][0][2:4] == found["Test Field"][0][2:4], "a relation lies where its ways do"


@pytest.fixture
def listed(usa, monkeypatch):  # noqa: F811
    """The made-up county, built, with a map file and all that pipeline.names needs around it."""
    county.build("01001", borders.read(borders.COUNTIES, "NAMELSAD")["01001"])
    write_shapes(
        borders.STATES,
        ["STATEFP", "STUSPS", "NAME"],
        [(("01", "AL", "Alabama"), [corner(*p) for p in rect(-1000, -1000, 4000, 2000)])],
    )
    for d in ("raw/bulk/osm", "pipeline/towns"):
        (usa / d).mkdir(parents=True)
    (usa / "pipeline/towns/nyc.json").write_text(json.dumps({"origin": [40.7, -74], "county": "36061"}))
    (usa / "web/src").symlink_to(HERE / "web/src")  # the search box's own spelling
    put_map(usa / names.MAP)
    write_json(names.PLACES, {"towns": [["Testville", "AL"]], "streets": "0123456789"})
    return usa


def read(path):
    with gzip.open(path) as f:
        return json.load(f)


def test_from_the_map_file_to_the_list(listed, capsys):
    names.main()
    places = read(names.PLACES)
    folder = listed / names.OUT / places["names"]
    assert places["streets"] == "0123456789" and places["towns"], "what was there stays"
    assert places["states"]["AL"][:2] == ["Alabama", "01001"] and places["big"] == ["Testville, AL"]
    assert [p.name for p in (listed / names.OUT).iterdir()] == [places["names"]], "nothing half done is left"
    old = read(folder / "old.json.gz")["Old Quarter"]
    assert len(old) == 1 and old[0][0] == "01001" and old[0][5] > 3, (
        "the next county is not built, so its twin is not listed"
    )
    assert "Old Quarter" in read(folder / "qua.json.gz"), "a known name is found by its second word"
    assert read(folder / "doc.json.gz")["The Docks"][0][:3] == old[0][:3], "and by its other name"
    assert "Testville" not in str([list(read(p)) for p in folder.iterdir()]), "towns are in the other file"
    assert "1 of 1 counties" in capsys.readouterr().out
    os.remove(names.MAP)  # the same again gives the same mark, and the map file is not read twice
    names.main()
    assert read(names.PLACES)["names"] == places["names"]


def test_one_place_found_twice_keeps_the_better_known(listed):
    at = projection.to_latlon(50, 150)
    rows = names.county(
        ("01001", [["Plaza", ["Square"], *at, names.PARK, 1, 0], ["Plaza", [], *at, names.SIGHT, 8, 0]], None)
    )
    plaza = [r for r in rows if r[0] == "Plaza"]
    assert len(plaza) == 1 and plaza[0][2][4:] == [names.SIGHT, 8]
    assert any(len(r[2]) == 4 for r in rows), "shops of the county come along, without fame"


def test_places_of_manhattan_are_counted_from_its_own_map(listed):
    at, middle = projection.to_latlon(50, 150), projection.to_latlon(100, 0)
    plain, moved = (
        next(r[2] for r in names.county(("01001", [["Plaza", [], *at, names.PARK, 1, 0]], town)) if r[0] == "Plaza")
        for town in (None, {"origin": middle})
    )
    assert abs(plain[1] - moved[1] - 100) <= 1 and abs(plain[2] - moved[2]) <= 1


def test_far_from_any_street_you_stand_at_the_closest_one(listed):
    row = next(
        r[2]
        for r in names.county(("01001", [["Lone Peak", [], *projection.to_latlon(0, 30000), names.NATURE, 3, 0]], None))
        if r[0] == "Lone Peak"
    )
    assert abs(row[2]) < 1000 and abs(row[3]) < 0.1, "facing north, towards it"


def test_a_pier_just_off_the_coast_belongs_to_the_closest_county(usa):  # noqa: F811
    spot = lambda name, lat, lon: [name, [], lat, lon, names.SIGHT, 1, 0]  # noqa: E731
    out = names.by_county(
        [spot("In", *projection.to_latlon(0, 0)), spot("Pier", *projection.to_latlon(-1020, 0)), spot("Ship", 0.0, 0.0)]
    )
    assert {c: sorted(q[0] for q in g) for c, g in out.items()} == {"01001": ["In", "Pier"]}


@pytest.mark.parametrize("what", ["streets", "names"])
def test_a_list_goes_up_once_and_never_over_the_limit(tmp_path, monkeypatch, what):
    store, folder, places = Fake(), tmp_path / what / "0123456789", tmp_path / "places.gz"
    folder.mkdir(parents=True)
    for n in ("abc", "def"):
        (folder / f"{n}.json.gz").write_bytes(n.encode())
    places.write_bytes(gzip.compress(b"{}"))
    assert sync.streets(store, str(tmp_path), str(places), what) == 0, "no list is asked for"
    places.write_bytes(gzip.compress(json.dumps({what: "0123456789"}).encode()))
    with monkeypatch.context() as m:
        m.setattr(sync, "MOST_GB", 0)
        with pytest.raises(RuntimeError, match="over the limit"):
            sync.streets(store, str(tmp_path), str(places), what)
    assert not store
    assert [sync.streets(store, str(tmp_path), str(places), what) for _ in range(2)] == [2, 0]
    del store[f"{what}/0123456789/abc.json.gz"]
    assert (
        sync.streets(store, str(tmp_path), str(places), what) == 1 and store[f"{what}/0123456789/abc.json.gz"] == b"abc"
    )


def test_only_the_lists_can_be_sent(tmp_path, monkeypatch, capsys):
    monkeypatch.chdir(tmp_path)
    store = Fake()
    for what in ("streets", "names"):
        (tmp_path / "us" / what / "0123456789").mkdir(parents=True)
        (tmp_path / "us" / what / "0123456789/abc.json.gz").write_bytes(b"x")
    (tmp_path / "web").mkdir()
    write_json(sync.PLACES, {"streets": "0123456789", "names": "0123456789"})
    monkeypatch.setattr(sync, "R2", lambda: store)
    sync.main(["lists"])
    assert sorted(store) == [
        "names/0123456789/abc.json.gz",
        "status/jobs.json",
        "status/storage.json",
        "streets/0123456789/abc.json.gz",
    ], "and no county"
    assert "1 files of the list of names sent" in capsys.readouterr().out
