"""Pydantic request/response schemas. Field shapes follow the spec exactly (see README) so the response item
schema is: price, currency, airlines, stops, total_duration_min, section, segments[], co2_grams,
co2_typical_grams, fetched_at, verify_url.
"""

from datetime import datetime, timezone
from typing import Literal

from pydantic import BaseModel, Field, field_validator

SeatType = Literal["economy", "premium-economy", "business", "first"]
TripType = Literal["one-way", "round-trip", "multi-city"]
SortKey = Literal["cheapest", "fastest", "earliest", "fewest_stops", "lowest_co2"]


class Passengers(BaseModel):
    adults: int = 1
    children: int = 0
    infants_in_seat: int = 0
    infants_on_lap: int = 0


class FlightLeg(BaseModel):
    date: str  # YYYY-MM-DD
    from_airport: str
    to_airport: str


class SearchFilters(BaseModel):
    max_stops: int | None = None
    airlines: list[str] | None = None
    earliest_departure_hour: int | None = Field(default=None, ge=0, le=23)
    latest_departure_hour: int | None = Field(default=None, ge=0, le=23)
    earliest_arrival_hour: int | None = Field(default=None, ge=0, le=23)
    latest_arrival_hour: int | None = Field(default=None, ge=0, le=23)
    max_duration_minutes: int | None = None
    connecting_airports: list[str] | None = None
    min_layover_minutes: int | None = None
    max_layover_minutes: int | None = None
    less_emissions_only: bool = False
    max_price: int | None = None
    carry_on_bags: int = 0
    checked_bags: int = 0
    hide_separate_and_self_transfer: bool = False
    exclude_basic_economy: bool = False


class SearchRequest(BaseModel):
    trip: TripType = "one-way"
    legs: list[FlightLeg]
    seat: SeatType = "economy"
    passengers: Passengers = Passengers()
    currency: str = "INR"
    language: str = "en"
    filters: SearchFilters = SearchFilters()
    sort: SortKey = "cheapest"

    @field_validator("legs")
    @classmethod
    def _at_least_one_leg(cls, v: list[FlightLeg]) -> list[FlightLeg]:
        if not v:
            raise ValueError("At least one flight leg is required.")
        return v


class Airport(BaseModel):
    code: str
    name: str


class Segment(BaseModel):
    from_: Airport = Field(alias="from")
    to: Airport
    departure: str  # ISO 8601, airport-local, no timezone offset
    arrival: str
    arrival_next_day: bool = False
    duration_min: int | None
    aircraft: str | None

    model_config = {"populate_by_name": True}


class Itinerary(BaseModel):
    price: int | None
    currency: str
    airlines: list[str]
    stops: int
    total_duration_min: int | None
    section: Literal["top", "other"]
    segments: list[Segment]
    co2_grams: int | None
    co2_typical_grams: int | None
    fetched_at: str
    source: str = "google_flights"
    verify_url: str
    badges: list[Literal["cheapest", "fastest", "nonstop"]] = []


class SearchResponse(BaseModel):
    itineraries: list[Itinerary]
    count: int
    cheapest: Itinerary | None
    fastest: Itinerary | None
    cheapest_nonstop: Itinerary | None
    nonstop_vs_connecting: dict | None
    cached: bool
    cache_age_seconds: float | None
    fetched_at: str
    verify_url: str
    notice: str = (
        "Price from Google Flights at the time shown. Fares change often; the final price is confirmed at "
        "booking. Optional bag fees are not included unless bags were added to this search."
    )


class CompareOrigin(BaseModel):
    code: str


class CompareRequest(BaseModel):
    origins: list[str] = Field(min_length=1, max_length=20)
    destinations: list[str] = Field(min_length=1, max_length=20)
    date: str
    return_date: str | None = None
    trip: TripType = "one-way"
    seat: SeatType = "economy"
    passengers: Passengers = Passengers()
    currency: str = "INR"
    filters: SearchFilters = SearchFilters()


class ComparePair(BaseModel):
    origin: str
    destination: str
    cheapest: Itinerary | None
    cheapest_nonstop: Itinerary | None
    fastest: Itinerary | None
    error: str | None = None


class CompareResponse(BaseModel):
    pairs: list[ComparePair]
    ranked_by_cheapest: list[ComparePair]
    fetched_at: str


class CalendarRequest(BaseModel):
    from_airport: str
    to_airport: str
    start_date: str
    end_date: str
    trip: TripType = "one-way"
    seat: SeatType = "economy"
    passengers: Passengers = Passengers()
    currency: str = "INR"
    filters: SearchFilters = SearchFilters()


class CalendarDay(BaseModel):
    date: str
    cheapest_price: int | None
    currency: str
    error: str | None = None


class CalendarResponse(BaseModel):
    days: list[CalendarDay]
    cheapest_day: CalendarDay | None
    fetched_at: str


class AlertCreateRequest(BaseModel):
    user_id: str
    from_airport: str
    to_airport: str
    depart_date: str
    return_date: str | None = None
    trip: TripType = "one-way"
    seat: SeatType = "economy"
    currency: str = "INR"
    target_price: int = Field(gt=0)
    passengers: Passengers = Passengers()
    filters: SearchFilters = SearchFilters()


class Alert(BaseModel):
    id: str
    user_id: str
    from_airport: str
    to_airport: str
    depart_date: str
    return_date: str | None
    trip: str
    seat: str
    currency: str
    target_price: int
    passengers: dict
    filters: dict
    active: bool
    created_at: str
    last_checked_at: str | None
    last_price: int | None
    last_notified_at: str | None


class HistoryPoint(BaseModel):
    depart_date: str
    return_date: str | None
    cheapest_price: int | None
    cheapest_nonstop_price: int | None
    currency: str
    fetched_at: str


class HealthResponse(BaseModel):
    status: Literal["ok", "degraded"]
    last_successful_fetch_at: str | None
    last_fetch_error: str | None
    cache_backend: Literal["redis", "sqlite"]


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
