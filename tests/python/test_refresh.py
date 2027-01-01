from pipeline.refresh import LIMITS, problems, summary

OLD = {
    "buildings": 10000,
    "sales": 3000,
    "middle sale price": 1000,
    "trees": 14000,
    "streets": 190,
    "middle home value": 1000000,
    "middle rent": 5000,
}


def test_an_ordinary_month_passes():
    assert problems(OLD, {**OLD, "sales": 3400, "middle sale price": 1080, "trees": 13900}) == []


def test_a_broken_download_is_noticed():
    assert problems(OLD, {**OLD, "sales": 0}) == ["sales: 3,000 before, 0 now"]
    assert len(problems(OLD, {**OLD, "middle sale price": 10000, "buildings": 4000})) == 2


def test_the_summary_names_every_number():
    text = summary(OLD, OLD, [{"what": "Trees", "date": "2026-12-24"}])
    assert all(k.capitalize() in text for k in LIMITS) and "| Trees | 2026-12-24 |" in text
