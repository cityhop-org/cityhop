import gzip
import json

import pytest

from pipeline import publish, site
from pipeline.tiles import write_json


def test_only_public_files_and_fields_are_copied(tmp_path):
    web = tmp_path / "web"
    (web / "src").mkdir(parents=True)
    (web / "vendor").mkdir()
    (web / "data").mkdir()
    for name in (
        "style.css",
        "ui.json",
        "logo.svg",
        "icon.png",
        "preview.jpg",
        "us-places.json.gz",
        "beside.json.gz",
        "commute.json.gz",
        "coverage.json.gz",
        "robots.txt",
    ):
        (web / name).write_text("x")
    (web / "index.html").write_text('<link href="style.css"><script src="src/main.js">')
    (web / "src/deep").mkdir()
    (web / "src/deep/a.js").write_text("import '../../vendor/three.js'")
    (web / "src/project.ts").write_text("export const VERSION = { day: '', commit: '' };")
    tile = {
        "r": [[80, 0, 0, [0, 0, 1000, 0]]],
        "names": ["Main Street"],
        "b": [],
        "w": "21",
        "v": [[10, 10, 500, 1990, 3, 1, "12 Main Street"]],
        "vp": [[10, 10, 510, 0, 0, 1, "12 Main Street"]],
        "p": [[20, 5, "Cafe", "cafe"]],
    }
    write_json(f"{web}/data/0_0.json.gz", tile)
    for name in ("listings.json", "spawn.json", "secret_new_file.json"):
        (web / "data" / name).write_text("{}")
    for name in site.SHARED:
        write_json(f"{web}/data/{name}", {})
    out = tmp_path / "dist"
    data = tmp_path / "public-data"
    publish.publish(f"{web}/data", str(data), towns=("",))
    site.assemble(str(web), str(data), str(out), packed=False)
    assert sorted(p.name for p in (out / "data").iterdir()) == sorted(["0_0.json.gz", *site.SHARED])
    day, commit = site.version()
    home = f"v/{commit[:10]}"
    assert len(commit) == 40 and f"day: '{day}', commit: '{commit}'" in (out / home / "src/project.ts").read_text()
    assert (out / "index.html").read_text() == f'<link href="{home}/style.css"><script src="{home}/src/main.js">'
    assert (
        "'../../../../vendor/three.js'" in (out / home / "src/deep/a.js").read_text()
        and not (out / "src").exists()
        and (out / "vendor").exists()
    )
    assert set(json.loads(gzip.decompress((out / "data/0_0.json.gz").read_bytes()))) == {"r", "names", "b", "p", "v"}
    assert list(json.loads(gzip.decompress((out / "data/destinations.json.gz").read_bytes()))) == [
        "12 Main Street",
        "Cafe",
    ]


@pytest.mark.parametrize(
    "name, content",
    [("listings.json", {}), ("0_0.json.gz", {"v": [[1, 1, 500, 1990, 0, 1, ""]]}), ("0_0.json.gz", {"w": "1"})],
)
def test_the_build_stops_on_private_data(tmp_path, name, content):
    write_json(f"{tmp_path}/{name}", content)
    with pytest.raises(RuntimeError):
        site.check(str(tmp_path))
