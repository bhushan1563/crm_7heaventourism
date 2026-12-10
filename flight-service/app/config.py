"""All settings come from the environment (with sensible defaults), read once at import time."""

import os
from dataclasses import dataclass, field

from dotenv import load_dotenv

load_dotenv(os.environ.get("ENV_FILE") or os.path.join(os.path.dirname(__file__), "..", ".env"))


def _int(name: str, fallback: int) -> int:
    value = os.environ.get(name)
    if not value:
        return fallback
    try:
        return int(value)
    except ValueError:
        return fallback


def _list(name: str) -> list[str]:
    value = os.environ.get(name, "")
    return [p.strip() for p in value.split(",") if p.strip()]


@dataclass(frozen=True)
class Settings:
    host: str = field(default_factory=lambda: os.environ.get("HOST", "0.0.0.0"))
    port: int = field(default_factory=lambda: _int("PORT", 8008))

    sqlite_path: str = field(default_factory=lambda: os.environ.get("SQLITE_PATH", "./flight_service.db"))
    redis_url: str | None = field(default_factory=lambda: os.environ.get("REDIS_URL") or None)

    proxy_list: list[str] = field(default_factory=lambda: _list("PROXY_LIST"))
    max_concurrency: int = field(default_factory=lambda: _int("FLIGHTS_MAX_CONCURRENCY", 3))
    rate_limit_seconds: float = field(default_factory=lambda: float(os.environ.get("FLIGHTS_RATE_LIMIT_SECONDS", "2")))

    search_cache_ttl: int = field(default_factory=lambda: _int("SEARCH_CACHE_TTL_SECONDS", 3 * 60 * 60))
    calendar_cache_ttl: int = field(default_factory=lambda: _int("CALENDAR_CACHE_TTL_SECONDS", 6 * 60 * 60))

    alert_check_interval_hours: int = field(default_factory=lambda: _int("ALERT_CHECK_INTERVAL_HOURS", 6))

    run_live_tests: bool = field(default_factory=lambda: os.environ.get("RUN_LIVE_TESTS") == "1")

    max_days_ahead: int = 330
    max_calendar_days: int = 31


settings = Settings()
