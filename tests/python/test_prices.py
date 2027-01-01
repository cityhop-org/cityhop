from pipeline import prices


def test_newest_month_per_zip():
    text = "RegionID,SizeRank,RegionName,2026-10-31,2026-11-30\n1,1,30338,100.2,200.6\n2,2,99999,1,2\n3,3,30346,5,\n"
    assert prices.latest_by_zip(text, {"30338", "30346"}) == ({"30338": 201}, "2026-11-30")


def test_census_skips_missing_and_other_places():
    text = (
        "GEO_ID|E|M\n1500000US130891|940000|1\n1500000US130892|-666666666|-2\n1500000US990891|5|1\n1400000US130891|7|1"
    )
    assert prices.by_area(text, {"13"}) == {"130891": 940000}
