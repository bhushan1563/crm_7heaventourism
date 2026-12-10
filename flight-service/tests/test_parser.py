import pytest

from app.errors import BlockedError, NoFlightsError, ParseError
from app.parser_fixed import parse
from tests.conftest import read_fixture


def test_the_upstream_bug_is_fixed_top_flights_are_no_longer_dropped():
    """fast_flights 3.1.0's own parser only reads payload[3][0] ("other"). This fixture's "top" section holds
    2 itineraries that are NOT present anywhere in "other" - a parser that only read "other" would report 2
    fewer itineraries and could miss the true cheapest fare."""
    result = parse(read_fixture("top_and_other.html"))
    sections = [it.section for it in result.itineraries]
    assert sections.count("top") == 2
    assert sections.count("other") == 2  # 3 "other" rows in the fixture, one of them a duplicate of a "top" row


def test_top_and_other_are_deduplicated_by_airline_and_segment_times():
    """The fixture's first "other" row is an exact duplicate (same airline + same segment times) of the first
    "top" row. It must appear once, not twice, and the surviving copy keeps its original section."""
    result = parse(read_fixture("top_and_other.html"))
    keys = [(tuple(it.airlines), tuple((s.from_airport.code, s.departure.time) for s in it.flights)) for it in result.itineraries]
    assert len(keys) == len(set(keys))
    duplicate_key = (("IndiGo",), (("DEL", (14, 10)),))
    matches = [it for it in result.itineraries if (tuple(it.airlines), tuple((s.from_airport.code, s.departure.time) for s in it.flights)) == duplicate_key]
    assert len(matches) == 1
    assert matches[0].section == "top"  # whichever section's row came first keeps the itinerary


def test_a_null_price_is_returned_as_null_never_guessed():
    result = parse(read_fixture("top_and_other.html"))
    null_priced = [it for it in result.itineraries if it.price is None]
    assert len(null_priced) == 1
    assert null_priced[0].airlines == ["SpiceJet"]


def test_a_multi_segment_itinerary_keeps_every_leg_in_order(tmp_path):
    # Built from a real DEL-LHR one-stop search (see README for how fixtures were produced).
    import json

    from app.parser_fixed import _itinerary_of

    row = json.loads(FIXTURE_MULTI_SEGMENT_ROW)
    it = _itinerary_of(row, "other")
    assert len(it.flights) == 2
    assert it.flights[0].from_airport.code == "DEL"
    assert it.flights[0].to_airport.code == "DOH"
    assert it.flights[1].from_airport.code == "DOH"
    assert it.flights[1].to_airport.code == "LHR"
    assert it.total_duration_min == 1175  # Google's own total (confirmed to differ from a naive sum - see search.py)
    assert it.airlines == ["IndiGo", "Qatar Airways"]


def test_a_page_with_no_itineraries_in_either_section_raises_no_flights_not_an_empty_list():
    with pytest.raises(NoFlightsError):
        parse(read_fixture("no_flights.html"))


def test_googles_own_error_status_marker_raises_no_flights():
    with pytest.raises(NoFlightsError):
        parse(read_fixture("error_status.html"))


def test_malformed_data_raises_parse_error_not_a_silent_empty_list():
    with pytest.raises(ParseError):
        parse(read_fixture("malformed.html"))


def test_a_consent_interstitial_raises_blocked_not_a_silent_empty_list():
    with pytest.raises(BlockedError):
        parse(read_fixture("consent_page.html"))


def test_only_other_section_present_still_parses_normally():
    result = parse(read_fixture("only_other.html"))
    assert len(result.itineraries) == 2
    assert all(it.section == "other" for it in result.itineraries)


# Shaped the same way as a real DEL-LHR one-stop itinerary row (IndiGo DEL-DOH, Qatar Airways DOH-LHR), with
# every index the parser reads filled from values captured while building this feature (see README) and every
# other index null. Used to test multi-segment parsing without committing a second full HTML fixture.
FIXTURE_MULTI_SEGMENT_ROW = r"""
[["multi", ["IndiGo", "Qatar Airways"], [[null, null, null, "DEL", "Indira Gandhi International Airport", "Hamad International Airport", "DOH", null, [16, 20], null, [18, 25], 275, null, null, null, null, null, "A320", null, null, [2027, 1, 24], [2027, 1, 24]], [null, null, null, "DOH", "Hamad International Airport", "Heathrow Airport", "LHR", null, [2, 0], null, [6, 25], 445, null, null, null, null, null, "B788", null, null, [2027, 1, 25], [2027, 1, 25]]], null, null, null, null, null, null, 1175, null, null, null, null, null, null, null, "HAdP2c", null, null, null, null, [null, null, null, null, null, null, null, 112000, 145000]], [[null, 29201], "token"]]
""".strip()
