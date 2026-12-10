"""GlobalThrottle: how fast *we* hit Google (global concurrency + a minimum gap between requests, with optional
jitter for batch jobs like compare/matrix/calendar).

There used to also be a PerIpLimiter here, meant to cap how often *a caller of this service* may ask it to do
work. It keyed on the TCP source IP of the request - fine if this service were reachable directly, but it is
only ever reached through the CRM backend's own proxy (127.0.0.1), so every caller shared one IP and the limit
became a single global gate across the whole CRM instead of a per-caller one. The backend's own
`flightCheckLimiter` (backend/src/middleware/rateLimit.js) already rate-limits per signed-in user/IP at the
layer that can actually see who is asking, so the redundant and miscalibrated one here was removed.
"""

import asyncio
import random
import time

from .config import settings


class GlobalThrottle:
    def __init__(self, max_concurrency: int, min_gap_seconds: float):
        self._sem = asyncio.Semaphore(max_concurrency)
        self._min_gap = min_gap_seconds
        self._lock = asyncio.Lock()
        self._last_start = 0.0

    async def _wait_for_gap(self, jitter: bool):
        async with self._lock:
            now = time.monotonic()
            wait = self._last_start + self._min_gap - now
            if jitter:
                wait += random.uniform(0, self._min_gap)  # spreads out a batch job instead of firing in lockstep
            if wait > 0:
                await asyncio.sleep(wait)
            self._last_start = time.monotonic()

    def slot(self, *, jitter: bool = False):
        """Async context manager: `async with throttle.slot(): ...`"""
        return _ThrottleSlot(self, jitter)


class _ThrottleSlot:
    def __init__(self, throttle: GlobalThrottle, jitter: bool):
        self._throttle = throttle
        self._jitter = jitter

    async def __aenter__(self):
        await self._throttle._sem.acquire()
        await self._throttle._wait_for_gap(self._jitter)
        return self

    async def __aexit__(self, *exc):
        self._throttle._sem.release()
        return False


throttle = GlobalThrottle(settings.max_concurrency, settings.rate_limit_seconds)
