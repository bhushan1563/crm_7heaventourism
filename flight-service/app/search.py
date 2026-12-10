"""Turns one SearchRequest into a SearchResponse: validates input, builds the fast-flights query, fetches
(through the cache), runs the fixed parser, and converts the result into the API's own schema."""

import datetime
import logging

from fast_flights import FlightQuery, Passengers as FFPassengers, create_query

from .airports import airport_name, validate_airport
from .cache import cache_get, cache_key, cache_set
from .config import settings
from .errors import InvalidDateError, NoFlightsError
from .google_client import fetch_html
from .models import Itinerary, Segment, SearchFilters, SearchRequest, SearchResponse, utc_now_iso
from .parser_fixed import ParsedItinerary, parse
from .storage import record_price_history

logger = logging.getLogger("flight_service.search")


def validate_date(date_str: str, label: str = "the date") -> datetime.date:
    try:
        d = datetime.datetime.strptime(date_str, "%Y-%m-%d").date()
    except ValueError as exc:
        raise InvalidDateError(f"{label} must be a real date in YYYY-MM-DD form.") from exc
    today = datetime.date.today()
    if d < today:
        raise InvalidDateError(f"{label} is in the past.")
    if (d - today).days > settings.max_days_ahead:
        raise InvalidDateError(f"{label} is more than {settings.max_days_ahead} days ahead.")
    return d


def _flight_query(leg, filters: SearchFilters) -> FlightQuery:
    return FlightQuery(
        date=leg.date,
        from_airport=leg.from_airport,
        to_airport=leg.to_airport,
        max_stops=filters.max_stops,
        airlines=filters.airlines,
        earliest_departure_hour=filters.earliest_departure_hour,
        latest_departure_hour=filters.latest_departure_hour,
        earliest_arrival_hour=filters.earliest_arrival_hour,
        latest_arrival_hour=filters.latest_arrival_hour,
        max_duration_minutes=filters.max_duration_minutes,
        connecting_airports=filters.connecting_airports,
        min_layover_minutes=filters.min_layover_minutes,
        max_layover_minutes=filters.max_layover_minutes,
        less_emissions_only=filters.less_emissions_only,
    )


def build_query(req: SearchRequest):
    for leg in req.legs:
        validate_airport(leg.from_airport)
        validate_airport(leg.to_airport)
        validate_date(leg.date)

    passengers = FFPassengers(
        adults=req.passengers.adults, children=req.passengers.children,
        infants_in_seat=req.passengers.infants_in_seat, infants_on_lap=req.passengers.infants_on_lap,
    )
    return create_query(
        flights=[_flight_query(leg, req.filters) for leg in req.legs],
        seat=req.seat,
        trip=req.trip,
        passengers=passengers,
        language=req.language,
        currency=req.currency,
        max_price=req.filters.max_price,
        carry_on_bags=req.filters.carry_on_bags,
        checked_bags=req.filters.checked_bags,
        hide_separate_and_self_transfer=req.filters.hide_separate_and_self_transfer,
        exclude_basic_economy=req.filters.exclude_basic_economy,
    )


def _iso_datetime(date_tuple: tuple[int, int, int], time_tuple: tuple[int, int]) -> str:
    y, mo, d = date_tuple
    h, mi = time_tuple
    return f"{y:04d}-{mo:02d}-{d:02d}T{h:02d}:{mi:02d}:00"


def _to_itinerary(it: ParsedItinerary, *, currency: str, fetched_at: str, verify_url: str) -> Itinerary:
    first_dep_date = it.flights[0].departure.date if it.flights else None
    segments = []
    for s in it.flights:
        arrival_next_day = s.arrival.date != s.departure.date
        segments.append(
            Segment(
                **{"from": {"code": s.from_airport.code, "name": s.from_airport.name}},
                to={"code": s.to_airport.code, "name": s.to_airport.name},
                departure=_iso_datetime(s.departure.date, s.departure.time),
                arrival=_iso_datetime(s.arrival.date, s.arrival.time),
                arrival_next_day=arrival_next_day,
                duration_min=s.duration,
                aircraft=s.plane_type,
            )
        )
    return Itinerary(
        price=it.price,
        currency=currency,
        airlines=it.airlines,
        stops=max(len(it.flights) - 1, 0),
        total_duration_min=it.total_duration_min,
        section=it.section,
        segments=segments,
        co2_grams=it.carbon.emission,
        co2_typical_grams=it.carbon.typical_on_route,
        fetched_at=fetched_at,
        verify_url=verify_url,
    )


_SORT_KEYS = {
    "cheapest": lambda it: (it.price is None, it.price if it.price is not None else 0),
    "fastest": lambda it: (it.total_duration_min is None, it.total_duration_min or 0),
    "earliest": lambda it: (it.segments[0].departure if it.segments else ""),
    "fewest_stops": lambda it: it.stops,
    "lowest_co2": lambda it: (it.co2_grams is None, it.co2_grams or 0),
}


def _apply_badges(itineraries: list[Itinerary]) -> None:
    priced = [i for i in itineraries if i.price is not None]
    if priced:
        cheapest = min(priced, key=lambda i: i.price)
        cheapest.badges.append("cheapest")
    timed = [i for i in itineraries if i.total_duration_min is not None]
    if timed:
        fastest = min(timed, key=lambda i: i.total_duration_min)
        fastest.badges.append("fastest")
    for i in itineraries:
        if i.stops == 0:
            i.badges.append("nonstop")


async def run_search(req: SearchRequest, *, force_refresh: bool = False, jitter: bool = False) -> SearchResponse:
    query = build_query(req)
    verify_url = query.url()
    key = cache_key("search", req.model_dump(mode="json"))

    cached = None if force_refresh else await cache_get(key)
    if cached and cached.hit:
        return SearchResponse(**{**cached.value, "cached": True, "cache_age_seconds": cached.age_seconds})

    route_label = "-".join(f"{leg.from_airport}{leg.to_airport}" for leg in req.legs)
    html = await fetch_html(query.params(), route_label=route_label, jitter=jitter)

    try:
        parsed = parse(html)
    except NoFlightsError:
        fetched_at = utc_now_iso()
        empty = SearchResponse(
            itineraries=[], count=0, cheapest=None, fastest=None, cheapest_nonstop=None,
            nonstop_vs_connecting=None, cached=False, cache_age_seconds=None, fetched_at=fetched_at,
            verify_url=verify_url,
        )
        await cache_set(key, empty.model_dump(mode="json"), settings.search_cache_ttl)
        return empty

    fetched_at = utc_now_iso()
    itineraries = [_to_itinerary(it, currency=req.currency, fetched_at=fetched_at, verify_url=verify_url) for it in parsed.itineraries]
    itineraries.sort(key=_SORT_KEYS[req.sort])
    _apply_badges(itineraries)

    priced = [i for i in itineraries if i.price is not None]
    cheapest = min(priced, key=lambda i: i.price, default=None)
    fastest = min((i for i in itineraries if i.total_duration_min is not None), key=lambda i: i.total_duration_min, default=None)
    nonstop_priced = [i for i in priced if i.stops == 0]
    cheapest_nonstop = min(nonstop_priced, key=lambda i: i.price, default=None)
    connecting_priced = [i for i in priced if i.stops > 0]
    cheapest_connecting = min(connecting_priced, key=lambda i: i.price, default=None)

    nonstop_vs_connecting = None
    if cheapest_nonstop and cheapest_connecting:
        price_diff = cheapest_nonstop.price - cheapest_connecting.price
        time_saved = None
        if cheapest_nonstop.total_duration_min is not None and cheapest_connecting.total_duration_min is not None:
            time_saved = cheapest_connecting.total_duration_min - cheapest_nonstop.total_duration_min
        nonstop_vs_connecting = {
            "nonstop_price": cheapest_nonstop.price,
            "connecting_price": cheapest_connecting.price,
            "price_difference": price_diff,
            "minutes_saved_by_nonstop": time_saved,
        }

    response = SearchResponse(
        itineraries=itineraries, count=len(itineraries), cheapest=cheapest, fastest=fastest,
        cheapest_nonstop=cheapest_nonstop, nonstop_vs_connecting=nonstop_vs_connecting,
        cached=False, cache_age_seconds=None, fetched_at=fetched_at, verify_url=verify_url,
    )
    await cache_set(key, response.model_dump(mode="json"), settings.search_cache_ttl)

    for leg in req.legs:
        await record_price_history(
            from_airport=leg.from_airport, to_airport=leg.to_airport, depart_date=leg.date, return_date=None,
            cheapest_price=cheapest.price if cheapest else None,
            cheapest_nonstop_price=cheapest_nonstop.price if cheapest_nonstop else None,
            currency=req.currency, fetched_at=fetched_at,
        )
    logger.info(
        "search route=%s itineraries=%d cheapest=%s section_counts=top:%d,other:%d",
        route_label, len(itineraries), cheapest.price if cheapest else None,
        sum(1 for i in itineraries if i.section == "top"), sum(1 for i in itineraries if i.section == "other"),
    )
    return response
