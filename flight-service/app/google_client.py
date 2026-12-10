"""Fetches a Google Flights results page as HTML, through fast-flights' own query encoding, with our own
client so a consent interstitial can be retried with a consent cookie.

`fast_flights.fetch_flights_html` is not used directly: it builds its own throwaway `primp.Client` with no way
to reach back in and set cookies on it, and setting the CONSENT cookie before retrying is required by the spec.
The request itself is built exactly the way that function does (same URL, params, and impersonation), pinned to
fast-flights==3.1.0.
"""

import asyncio
import logging
import time

from primp import Client

from . import health_state
from .config import settings
from .errors import BlockedError
from .parser_fixed import has_data_script, looks_like_consent_page
from .ratelimit import throttle

logger = logging.getLogger("flight_service.google_client")

URL = "https://www.google.com/travel/flights"
RETRIES = 2
BACKOFF_BASE_SECONDS = 1.5

# Google treats any CONSENT value starting with "YES+" as acceptance; the trailing token is unimportant.
CONSENT_COOKIES = {"CONSENT": "YES+cb.20240101-00-p0.en+FX+000", "HL": "en", "GL": "IN"}


def _fetch_sync(params: dict, proxy: str | None, with_consent_cookie: bool) -> str:
    client = Client(impersonate="chrome_145", impersonate_os="macos", referer=True, proxy=proxy, cookie_store=True)
    if with_consent_cookie:
        client.set_cookies("https://www.google.com", CONSENT_COOKIES)
    response = client.get(URL, params=params)
    return response.text


async def fetch_html(params: dict, *, route_label: str, jitter: bool = False) -> str:
    """Fetches one page, with rate limiting, retries, consent-cookie recovery and proxy rotation.
    Raises BlockedError if every attempt is refused.
    """
    proxies: list[str | None] = [None, *settings.proxy_list] if not settings.proxy_list else list(settings.proxy_list)

    last_error: Exception | None = None
    attempt = 0
    for proxy in proxies:
        for use_consent_cookie in (False, True):
            for retry in range(RETRIES + 1):
                attempt += 1
                started = time.monotonic()
                try:
                    async with throttle.slot(jitter=jitter):
                        html = await asyncio.to_thread(_fetch_sync, params, proxy, use_consent_cookie)
                    latency_ms = round((time.monotonic() - started) * 1000)
                    blocked = looks_like_consent_page(html) or not has_data_script(html)
                    logger.info(
                        "fetch route=%s attempt=%d proxy=%s consent_cookie=%s latency_ms=%d blocked=%s len=%d",
                        route_label, attempt, proxy or "-", use_consent_cookie, latency_ms, blocked, len(html),
                    )
                    if blocked:
                        last_error = BlockedError("Google Flights returned a page without flight data (likely a block or consent wall).")
                        health_state.record_error(last_error.message)
                        continue
                    health_state.record_success(time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()))
                    return html
                except Exception as exc:  # network error from primp, or anything unexpected
                    latency_ms = round((time.monotonic() - started) * 1000)
                    logger.warning(
                        "fetch route=%s attempt=%d proxy=%s consent_cookie=%s latency_ms=%d error=%s",
                        route_label, attempt, proxy or "-", use_consent_cookie, latency_ms, exc,
                    )
                    last_error = exc
                    if retry < RETRIES:
                        await asyncio.sleep(BACKOFF_BASE_SECONDS * (2**retry))
                        continue
    final = BlockedError(str(last_error) if last_error else "Google Flights could not be reached.")
    health_state.record_error(final.message)
    raise final
