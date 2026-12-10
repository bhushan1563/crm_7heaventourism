"""N origins x M destinations: every pair is an independent one-way search, run concurrently (the global
throttle in ratelimit.py still caps real concurrency to Google and paces requests)."""

import asyncio

from .airports import validate_airport
from .errors import FlightServiceError
from .models import CompareRequest, CompareResponse, ComparePair, FlightLeg, SearchRequest, utc_now_iso
from .search import run_search


async def _one_pair(origin: str, destination: str, req: CompareRequest) -> ComparePair:
    try:
        validate_airport(origin)
        validate_airport(destination)
        if origin == destination:
            return ComparePair(origin=origin, destination=destination, cheapest=None, cheapest_nonstop=None, fastest=None, error="Origin and destination are the same airport.")

        legs = [FlightLeg(date=req.date, from_airport=origin, to_airport=destination)]
        if req.trip == "round-trip" and req.return_date:
            legs.append(FlightLeg(date=req.return_date, from_airport=destination, to_airport=origin))

        search_req = SearchRequest(
            trip=req.trip, legs=legs, seat=req.seat, passengers=req.passengers, currency=req.currency,
            filters=req.filters, sort="cheapest",
        )
        result = await run_search(search_req, jitter=True)
        return ComparePair(origin=origin, destination=destination, cheapest=result.cheapest, cheapest_nonstop=result.cheapest_nonstop, fastest=result.fastest)
    except FlightServiceError as exc:
        return ComparePair(origin=origin, destination=destination, cheapest=None, cheapest_nonstop=None, fastest=None, error=exc.message)


async def run_compare(req: CompareRequest) -> CompareResponse:
    pairs = await asyncio.gather(*(_one_pair(o, d, req) for o in req.origins for d in req.destinations))
    ranked = sorted(pairs, key=lambda p: (p.cheapest is None, p.cheapest.price if p.cheapest else 0))
    return CompareResponse(pairs=list(pairs), ranked_by_cheapest=ranked, fetched_at=utc_now_iso())
