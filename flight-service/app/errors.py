"""Typed errors. A route never turns one of these into an empty list or a guessed value - it reports the
problem in plain words, with an HTTP status appropriate to the cause (see main.py's exception handlers).
"""


class FlightServiceError(Exception):
    """Base class for every error this service raises on purpose."""

    http_status = 502

    def __init__(self, message: str):
        super().__init__(message)
        self.message = message


class InvalidAirportError(FlightServiceError):
    """An IATA code is not in the airportsdata table."""

    http_status = 400


class InvalidDateError(FlightServiceError):
    """A date is in the past, or more than `max_days_ahead` days in the future, or not a real calendar date."""

    http_status = 400


class BlockedError(FlightServiceError):
    """Google answered with a consent page, a captcha, or otherwise refused the request (even after retries)."""

    http_status = 503


class NoFlightsError(FlightServiceError):
    """Google's response parsed cleanly but contains no itineraries for this search - a real "nothing found",
    not a parsing or blocking problem. Routes turn this into a 200 with an explicit empty result and a reason,
    never a silent `[]` that looks the same as "we could not tell".
    """

    http_status = 200


class ParseError(FlightServiceError):
    """The page does not have the shape this parser expects (Google changed something, or truncated the page)."""

    http_status = 502


class DuplicateAlertError(FlightServiceError):
    """The user already has an active alert for this exact route, date and trip type."""

    http_status = 409
