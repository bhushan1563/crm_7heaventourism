"""Scans a date range (at most `settings.max_calendar_days` days) for one route and returns the cheapest
price per day, plus the single cheapest day overall."""

import asyncio
import datetime

from .airports import validate_airport
from .config import settings
from .errors import FlightServiceError, InvalidDateError
from .models import CalendarDay, CalendarRequest, CalendarResponse, FlightLeg, SearchRequest, utc_now_iso
from .search import run_search, validate_date


def _date_range(start: datetime.date, end: datetime.date) -> list[datetime.date]:
    days = (end - start).days
    if days < 0:
        raise InvalidDateError("The end date must not be before the start date.")
    if days + 1 > settings.max_calendar_days:
        raise InvalidDateError(f"A calendar scan covers at most {settings.max_calendar_days} days (asked for {days + 1}).")
    return [start + datetime.timedelta(days=i) for i in range(days + 1)]


async def _one_day(day: datetime.date, req: CalendarRequest) -> CalendarDay:
    try:
        legs = [FlightLeg(date=day.isoformat(), from_airport=req.from_airport, to_airport=req.to_airport)]
        search_req = SearchRequest(
            trip=req.trip if req.trip != "round-trip" else "one-way",  # a calendar scan prices one leg per day
            legs=legs, seat=req.seat, passengers=req.passengers, currency=req.currency, filters=req.filters,
            sort="cheapest",
        )
        result = await run_search(search_req, jitter=True)
        price = result.cheapest.price if result.cheapest else None
        return CalendarDay(date=day.isoformat(), cheapest_price=price, currency=req.currency)
    except FlightServiceError as exc:
        return CalendarDay(date=day.isoformat(), cheapest_price=None, currency=req.currency, error=exc.message)


async def run_calendar(req: CalendarRequest) -> CalendarResponse:
    validate_airport(req.from_airport)
    validate_airport(req.to_airport)
    start = validate_date(req.start_date, "the start date")
    end = validate_date(req.end_date, "the end date")
    days = _date_range(start, end)

    results = await asyncio.gather(*(_one_day(d, req) for d in days))
    priced = [d for d in results if d.cheapest_price is not None]
    cheapest_day = min(priced, key=lambda d: d.cheapest_price, default=None)
    return CalendarResponse(days=list(results), cheapest_day=cheapest_day, fetched_at=utc_now_iso())
