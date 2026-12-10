"""Two independent limits:
 - GlobalThrottle: how fast *we* hit Google (global concurrency + a minimum gap between requests, with optional
   jitter for batch jobs like compare/matrix/calendar).
 - PerIpLimiter: how often *a caller of this service* may ask it to do work (simple in-memory, single-process;
   a multi-process deployment would need a shared store instead - noted in the README).
"""

import asyncio
import random
import time
from collections import defaultdict

from fastapi import HTTPException, Request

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


class PerIpLimiter:
    def __init__(self, min_gap_seconds: float):
        self._min_gap = min_gap_seconds
        self._last_call: dict[str, float] = defaultdict(float)

    def check(self, request: Request):
        ip = request.client.host if request.client else "unknown"
        now = time.monotonic()
        wait = self._last_call[ip] + self._min_gap - now
        if wait > 0:
            raise HTTPException(status_code=429, detail=f"Too many requests. Please wait {wait:.1f}s and try again.")
        self._last_call[ip] = now


per_ip_limiter = PerIpLimiter(settings.rate_limit_seconds)


def rate_limited(request: Request):
    """FastAPI dependency: `Depends(rate_limited)`."""
    per_ip_limiter.check(request)
