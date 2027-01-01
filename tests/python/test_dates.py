import json

import pytest

from pipeline import dates


def test_dates_come_from_the_data(tmp_path):
    (tmp_path / "osm.json").write_text(
        json.dumps({"osm3s": {"timestamp_osm_base": "2026-12-30T07:22:06Z"}, "elements": []})
    )
    (tmp_path / "sales.json").write_text(
        json.dumps([{"sale_date": "2026-01-05T00:00"}, {"sale_date": "2026-11-30T00:00"}])
    )
    raw = str(tmp_path)
    assert dates.date_of("osm", raw, raw) == "2026-12-30" and dates.date_of("sales", raw, raw) == "2026-11-30"
    assert dates.date_of("2025-06-02", raw, raw) == "2025-06-02"
    with pytest.raises(ValueError):
        dates.date_of("last spring", raw, raw)
