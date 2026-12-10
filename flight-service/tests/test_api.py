import datetime

import pytest
from fastapi.testclient import TestClient

from app import search as search_module
from app.main import app
from tests.conftest import read_fixture

DEPART = (datetime.date.today() + datetime.timedelta(days=30)).isoformat()

_next_offset = iter(range(31, 200))  # a fresh departure date per test avoids false cache hits between tests


def fresh_date() -> str:
    return (datetime.date.today() + datetime.timedelta(days=next(_next_offset))).isoformat()


@pytest.fixture(autouse=True)
def _no_real_google(monkeypatch):
    """Every test in this file replaces the network fetch with a fixture, so nothing here ever calls Google."""

    async def fake_fetch_html(params, *, route_label, jitter=False):
        return read_fixture("top_and_other.html")

    monkeypatch.setattr(search_module, "fetch_html", fake_fetch_html)
    yield


@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c


def test_search_returns_itineraries_from_both_sections_with_badges_and_a_verify_url(client):
    res = client.post("/flights/search", json={"legs": [{"date": DEPART, "from_airport": "DEL", "to_airport": "BOM"}]})
    assert res.status_code == 200
    body = res.json()
    assert body["count"] == 4
    assert body["cheapest"]["price"] == 6061
    assert "cheapest" in body["cheapest"]["badges"]
    assert body["verify_url"].startswith("https://www.google.com/travel/flights")
    assert body["notice"]  # the mandatory disclaimer is always present
    assert body["cached"] is False


def test_a_second_identical_search_is_served_from_cache_with_an_age(client):
    payload = {"legs": [{"date": fresh_date(), "from_airport": "DEL", "to_airport": "BOM"}]}
    first = client.post("/flights/search", json=payload).json()
    second = client.post("/flights/search", json=payload).json()
    assert first["cached"] is False
    assert second["cached"] is True
    assert second["cache_age_seconds"] is not None
    assert second["fetched_at"] == first["fetched_at"]  # same underlying data, not re-fetched


def test_an_unknown_airport_code_is_rejected_with_400(client):
    res = client.post("/flights/search", json={"legs": [{"date": DEPART, "from_airport": "ZZZ", "to_airport": "BOM"}]})
    assert res.status_code == 400


def test_a_past_date_is_rejected_with_400(client):
    yesterday = (datetime.date.today() - datetime.timedelta(days=1)).isoformat()
    res = client.post("/flights/search", json={"legs": [{"date": yesterday, "from_airport": "DEL", "to_airport": "BOM"}]})
    assert res.status_code == 400


def test_a_blocked_or_consent_page_never_looks_like_zero_results(client, monkeypatch):
    async def blocked_fetch(params, *, route_label, jitter=False):
        return read_fixture("consent_page.html")

    monkeypatch.setattr(search_module, "fetch_html", blocked_fetch)
    res = client.post("/flights/search", json={"legs": [{"date": fresh_date(), "from_airport": "DEL", "to_airport": "BOM"}]})
    assert res.status_code == 503
    assert res.json()["error"] == "BlockedError"


def test_a_genuine_no_flights_page_is_a_200_with_an_explicit_empty_result(client, monkeypatch):
    async def empty_fetch(params, *, route_label, jitter=False):
        return read_fixture("no_flights.html")

    monkeypatch.setattr(search_module, "fetch_html", empty_fetch)
    res = client.post("/flights/search", json={"legs": [{"date": fresh_date(), "from_airport": "DEL", "to_airport": "BOM"}]})
    assert res.status_code == 200
    body = res.json()
    assert body["count"] == 0
    assert body["itineraries"] == []
    assert body["cheapest"] is None


def test_compare_runs_every_origin_destination_pair_and_ranks_them(client):
    res = client.post(
        "/flights/compare",
        json={"origins": ["DEL", "BOM"], "destinations": ["DXB"], "date": DEPART},
    )
    assert res.status_code == 200
    body = res.json()
    assert len(body["pairs"]) == 2
    assert all(p["cheapest"]["price"] == 6061 for p in body["pairs"])
    assert len(body["ranked_by_cheapest"]) == 2


def test_compare_rejects_an_unknown_airport_per_pair_without_failing_the_whole_request(client):
    res = client.post("/flights/compare", json={"origins": ["DEL", "ZZZ"], "destinations": ["DXB"], "date": DEPART})
    assert res.status_code == 200
    pairs = {p["origin"]: p for p in res.json()["pairs"]}
    assert pairs["DEL"]["error"] is None
    assert pairs["ZZZ"]["error"] is not None


def test_calendar_scans_every_day_in_range_and_finds_the_cheapest(client):
    start = DEPART
    end = (datetime.date.fromisoformat(DEPART) + datetime.timedelta(days=2)).isoformat()
    res = client.post("/flights/calendar", json={"from_airport": "DEL", "to_airport": "BOM", "start_date": start, "end_date": end})
    assert res.status_code == 200
    body = res.json()
    assert len(body["days"]) == 3
    assert body["cheapest_day"]["cheapest_price"] == 6061


def test_calendar_rejects_a_range_over_31_days(client):
    start = DEPART
    end = (datetime.date.fromisoformat(DEPART) + datetime.timedelta(days=40)).isoformat()
    res = client.post("/flights/calendar", json={"from_airport": "DEL", "to_airport": "BOM", "start_date": start, "end_date": end})
    assert res.status_code == 400


def test_alerts_can_be_created_listed_and_deleted(client):
    created = client.post(
        "/flights/alerts",
        json={"user_id": "u1", "from_airport": "DEL", "to_airport": "BOM", "depart_date": DEPART, "target_price": 7000},
    )
    assert created.status_code == 200
    alert = created.json()
    assert alert["active"] is True
    assert alert["target_price"] == 7000

    listed = client.get("/flights/alerts/u1").json()
    assert len(listed) == 1
    assert listed[0]["id"] == alert["id"]

    deleted = client.delete(f"/flights/alerts/{alert['id']}", params={"user_id": "u1"})
    assert deleted.status_code == 200
    assert client.get("/flights/alerts/u1").json() == []


def test_creating_the_same_alert_twice_is_refused(client):
    first = client.post(
        "/flights/alerts",
        json={"user_id": "u2", "from_airport": "DEL", "to_airport": "BOM", "depart_date": DEPART, "target_price": 7000},
    )
    assert first.status_code == 200

    again = client.post(
        "/flights/alerts",
        json={"user_id": "u2", "from_airport": "DEL", "to_airport": "BOM", "depart_date": DEPART, "target_price": 5000},
    )
    assert again.status_code == 409

    listed = client.get("/flights/alerts/u2").json()
    assert len(listed) == 1

    # A different route, date or user is not a duplicate.
    other_route = client.post(
        "/flights/alerts",
        json={"user_id": "u2", "from_airport": "BOM", "to_airport": "DEL", "depart_date": DEPART, "target_price": 7000},
    )
    assert other_route.status_code == 200
    assert len(client.get("/flights/alerts/u2").json()) == 2


def test_deleting_someone_elses_alert_is_refused(client):
    created = client.post(
        "/flights/alerts",
        json={"user_id": "owner", "from_airport": "DEL", "to_airport": "BOM", "depart_date": DEPART, "target_price": 7000},
    ).json()
    res = client.delete(f"/flights/alerts/{created['id']}", params={"user_id": "someone-else"})
    assert res.status_code == 404


def test_history_lists_past_searches_for_a_route(client):
    client.post("/flights/search", json={"legs": [{"date": DEPART, "from_airport": "DEL", "to_airport": "BOM"}]})
    res = client.get("/flights/history", params={"from_airport": "DEL", "to_airport": "BOM"})
    assert res.status_code == 200
    rows = res.json()
    assert len(rows) >= 1
    assert rows[0]["cheapest_price"] == 6061


def test_health_reports_ok_after_a_successful_fetch(client):
    # /flights/search is mocked in this file (see _no_real_google above), so the actual Google-fetch success/
    # failure hook (health_state, wired up from app.google_client) is exercised directly here instead.
    from app import health_state

    health_state.record_success("2026-01-01T00:00:00Z")
    res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["last_successful_fetch_at"] == "2026-01-01T00:00:00Z"
    assert body["cache_backend"] == "sqlite"


def test_health_reports_degraded_after_a_fetch_error(client):
    from app import health_state

    health_state.record_error("Google Flights asked for cookie consent instead of returning results.")
    res = client.get("/health")
    body = res.json()
    assert body["status"] == "degraded"
    assert body["last_fetch_error"]
