"""A corrected copy of fast_flights.parser.parse_js (pinned to fast-flights==3.1.0).

The upstream parser only reads payload[3][0] ("other flights") and skips payload[2][0]
("top flights"), which commonly holds the cheapest and the nonstop fares. Confirmed by
fetching a live DEL-BOM search: 5 nonstop itineraries existed only in the "top" section
and were silently dropped by the upstream parser. See flight-service/README.md.

This module does not edit site-packages; it is deliberately self-contained (the small
`_parse_time` helper is copied rather than imported from the private `fast_flights.parser`
module) so it keeps working even if a later patch release changes that private function.
"""

import json
from dataclasses import dataclass, field
from typing import Literal

from selectolax.lexbor import LexborHTMLParser

from .errors import BlockedError, NoFlightsError, ParseError

Section = Literal["top", "other"]


@dataclass
class Airport:
    code: str
    name: str


@dataclass
class SimpleDatetime:
    date: tuple[int, int, int]  # (year, month, day)
    time: tuple[int, int]  # (hour, minute)


@dataclass
class SingleFlight:
    from_airport: Airport
    to_airport: Airport
    departure: SimpleDatetime
    arrival: SimpleDatetime
    duration: int | None  # minutes
    plane_type: str | None


@dataclass
class CarbonEmission:
    emission: int | None  # grams
    typical_on_route: int | None  # grams


@dataclass
class ParsedItinerary:
    section: Section
    price: int | None
    airlines: list[str]
    flights: list[SingleFlight]
    carbon: CarbonEmission
    total_duration_min: int | None  # Google's own total trip time (confirmed against both nonstop and
    # connecting itineraries - it is NOT the same as summing segment durations, since segment departure/arrival
    # times are each in local airport time and a naive subtraction across timezones is wrong)


@dataclass
class ParsedResult:
    itineraries: list[ParsedItinerary] = field(default_factory=list)


_CONSENT_MARKERS = ("consent.google.com", "before you continue", "consent to continue")


def looks_like_consent_page(html: str) -> bool:
    lowered = html[:20000].lower()  # the consent interstitial is always near the top of the page
    return any(marker in lowered for marker in _CONSENT_MARKERS)


def has_data_script(html: str) -> bool:
    """Whether the page has the `<script class="ds:1">` node the parser reads. A quick, cheap check the
    fetch layer uses to decide whether a page is usable, without running the full parse."""
    return LexborHTMLParser(html).css_first(r"script.ds\:1") is not None


def _parse_time(value: list[int | None] | None) -> tuple[int, int]:
    """Expand a JS time pair that omits default (zero) components: Google drops trailing zero components and
    uses `None` for a leading zero, so `[8]` means 08:00 and `[None, 31]` means 00:31.
    """
    padded = [*(value or []), None, None]
    return (padded[0] or 0, padded[1] or 0)


def _extract_payload(html: str) -> list:
    if looks_like_consent_page(html):
        raise BlockedError("Google Flights asked for cookie consent instead of returning results.")

    parser = LexborHTMLParser(html)
    script = parser.css_first(r"script.ds\:1")
    if script is None:
        raise BlockedError("The flight data script was not in the page (Google likely blocked or redirected the request).")

    js = script.text()
    try:
        data = js.split("data:", 1)[1].rsplit(",", 1)[0]
    except IndexError as exc:
        raise ParseError("The flight data script did not have the expected 'data: [...]' shape.") from exc

    if data.endswith("errorHasStatus: true"):
        raise NoFlightsError("Google Flights returned an error status for this search (usually: no such route/date).")

    try:
        return json.loads(data)
    except json.JSONDecodeError as exc:
        raise ParseError(f"The flight data script was not valid JSON: {exc}") from exc


def _rows_of(payload: list, index: int) -> list:
    try:
        section = payload[index]
    except IndexError:
        return []
    if not section or not section[0]:
        return []
    return section[0]


def _price_of(row) -> int | None:
    try:
        value = row[1][0][1]
    except (IndexError, TypeError):
        return None
    return value if isinstance(value, int) else None


def _itinerary_of(row, section: Section) -> ParsedItinerary:
    flight = row[0]
    price = _price_of(row)
    airlines = list(flight[1] or [])

    segments: list[SingleFlight] = []
    for single in flight[2]:
        from_airport = Airport(code=single[3], name=single[4])
        to_airport = Airport(code=single[6], name=single[5])
        departure = SimpleDatetime(date=tuple(single[20]), time=_parse_time(single[8]))
        arrival = SimpleDatetime(date=tuple(single[21]), time=_parse_time(single[10]))
        segments.append(
            SingleFlight(
                from_airport=from_airport,
                to_airport=to_airport,
                departure=departure,
                arrival=arrival,
                duration=single[11] if isinstance(single[11], int) else None,
                plane_type=single[17] or None,
            )
        )

    extras = flight[22] if len(flight) > 22 and flight[22] else []
    carbon = CarbonEmission(
        emission=extras[7] if len(extras) > 7 and isinstance(extras[7], int) else None,
        typical_on_route=extras[8] if len(extras) > 8 and isinstance(extras[8], int) else None,
    )
    total_duration = flight[9] if len(flight) > 9 and isinstance(flight[9], int) else None

    return ParsedItinerary(
        section=section, price=price, airlines=airlines, flights=segments, carbon=carbon,
        total_duration_min=total_duration,
    )


def _dedup_key(it: ParsedItinerary) -> tuple:
    """Same key the spec asks for: airlines + each segment's from/to/departure date+time."""
    return (
        tuple(it.airlines),
        tuple((s.from_airport.code, s.to_airport.code, s.departure.date, s.departure.time) for s in it.flights),
    )


def parse(html: str) -> ParsedResult:
    """Parses one fetched Google Flights page. Raises BlockedError / NoFlightsError / ParseError; never silently
    returns an empty result for a page that could not be read.
    """
    payload = _extract_payload(html)

    top_rows = _rows_of(payload, 2)
    other_rows = _rows_of(payload, 3)

    if not top_rows and not other_rows:
        raise NoFlightsError("Google Flights returned a page with no itineraries for this search.")

    itineraries: list[ParsedItinerary] = []
    seen: set[tuple] = set()
    for section, rows in (("top", top_rows), ("other", other_rows)):
        for row in rows:
            try:
                it = _itinerary_of(row, section)
            except (IndexError, TypeError, KeyError):
                continue  # a single malformed row never fails the whole search
            key = _dedup_key(it)
            if key in seen:
                continue
            seen.add(key)
            itineraries.append(it)

    return ParsedResult(itineraries=itineraries)
