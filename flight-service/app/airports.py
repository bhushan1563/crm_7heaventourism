"""Validates IATA codes against the `airportsdata` package, so a typo is rejected before it ever reaches Google."""

import airportsdata

from .errors import InvalidAirportError

_IATA = airportsdata.load("IATA")  # { "DEL": {"name": "Indira Gandhi International Airport", "city": "Delhi", ...}, ... }


def airport_info(code: str) -> dict:
    """Returns airportsdata's record for an IATA code, or raises InvalidAirportError."""
    key = (code or "").strip().upper()
    info = _IATA.get(key)
    if not info:
        raise InvalidAirportError(f'"{code}" is not a known IATA airport code.')
    return info


def validate_airport(code: str) -> str:
    """Returns the normalised (upper-case) code, or raises InvalidAirportError."""
    airport_info(code)
    return (code or "").strip().upper()


def airport_name(code: str) -> str:
    info = _IATA.get((code or "").strip().upper())
    return info["name"] if info else code
