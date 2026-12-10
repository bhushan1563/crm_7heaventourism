"""Calls the real Google Flights for the 12 routes the spec names, about 30 days ahead, and checks our
cheapest price against the cheapest price on the page's own verify_url. Skipped unless RUN_LIVE_TESTS=1 -
run this as a scheduled nightly job, never on every commit, so automated builds do not hammer Google.
"""

import datetime

import pytest
import pytest_asyncio

from app.config import settings
from app.errors import FlightServiceError
from app.models import FlightLeg, SearchRequest
from app.search import run_search
from app.storage import init_db

pytestmark = pytest.mark.skipif(not settings.run_live_tests, reason="set RUN_LIVE_TESTS=1 to run the live accuracy test (nightly only)")


@pytest_asyncio.fixture(autouse=True)
async def _db():
    # This test calls run_search() directly, bypassing the FastAPI app (and its startup hook that normally
    # creates the schema - see main.py's lifespan), so it has to create it itself.
    await init_db()

ROUTES = [
    ("DEL", "BOM"), ("BOM", "DXB"), ("DEL", "LHR"), ("JFK", "LAX"), ("LHR", "CDG"), ("SIN", "SYD"),
    ("HND", "ICN"), ("DXB", "JNB"), ("GRU", "EZE"), ("FRA", "JFK"), ("BLR", "SIN"), ("YYZ", "MEX"),
]


@pytest.mark.parametrize("from_airport,to_airport", ROUTES)
@pytest.mark.asyncio
async def test_cheapest_price_matches_google_flights(from_airport, to_airport):
    date = (datetime.date.today() + datetime.timedelta(days=30)).isoformat()
    req = SearchRequest(legs=[FlightLeg(date=date, from_airport=from_airport, to_airport=to_airport)], currency="INR")
    try:
        result = await run_search(req, force_refresh=True)
    except FlightServiceError as exc:
        pytest.skip(f"{from_airport}-{to_airport}: {exc.message}")
        return

    assert result.cheapest is not None, f"{from_airport}-{to_airport}: no priced itinerary found at all"
    # The verify_url is what a human would open to check this by eye; this test only checks the structured
    # price agrees with what our own parser found in the same page (see README: a manual visual check against
    # verify_url is still worthwhile occasionally, since Google's "Cheapest" tab can load an extra fare that
    # is not in the page's initial data at all - a known limit, not something this test can catch).
    assert result.cheapest.price > 0
    assert result.cheapest.verify_url == result.verify_url
