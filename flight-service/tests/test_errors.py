import datetime

import pytest

from app.airports import validate_airport
from app.errors import InvalidAirportError, InvalidDateError
from app.search import validate_date


def test_an_unknown_iata_code_is_rejected_with_a_clear_message():
    with pytest.raises(InvalidAirportError):
        validate_airport("ZZZ")
    with pytest.raises(InvalidAirportError):
        validate_airport("")


def test_known_iata_codes_are_accepted_case_insensitively():
    assert validate_airport("del") == "DEL"
    assert validate_airport("BOM") == "BOM"


def test_a_past_date_is_rejected():
    yesterday = (datetime.date.today() - datetime.timedelta(days=1)).isoformat()
    with pytest.raises(InvalidDateError):
        validate_date(yesterday)


def test_a_date_more_than_330_days_ahead_is_rejected():
    too_far = (datetime.date.today() + datetime.timedelta(days=331)).isoformat()
    with pytest.raises(InvalidDateError):
        validate_date(too_far)


def test_a_date_exactly_330_days_ahead_is_accepted():
    ok = (datetime.date.today() + datetime.timedelta(days=330)).isoformat()
    validate_date(ok)  # must not raise


def test_a_malformed_date_string_is_rejected():
    with pytest.raises(InvalidDateError):
        validate_date("15th March 2027")
    with pytest.raises(InvalidDateError):
        validate_date("2027-02-31")  # not a real day
