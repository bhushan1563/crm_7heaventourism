"""Shared de-duplication key, used when merging "top" and "other" sections and when merging results fetched
on a retry. Key = airlines + each segment's from/to/departure date+time (matches parser_fixed._dedup_key)."""

from .parser_fixed import ParsedItinerary


def dedup_key(it: ParsedItinerary) -> tuple:
    return (
        tuple(it.airlines),
        tuple((s.from_airport.code, s.to_airport.code, s.departure.date, s.departure.time) for s in it.flights),
    )


def dedup(itineraries: list[ParsedItinerary]) -> list[ParsedItinerary]:
    seen: set[tuple] = set()
    out: list[ParsedItinerary] = []
    for it in itineraries:
        key = dedup_key(it)
        if key in seen:
            continue
        seen.add(key)
        out.append(it)
    return out
