"""Durable storage: price history and price alerts. Always SQLite (not Redis - Redis, when configured, is only
the faster search-result cache and is never the only copy of data a user asked to keep)."""

import json
import time
import uuid

import aiosqlite

from .config import settings

_SCHEMA = """
CREATE TABLE IF NOT EXISTS price_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    from_airport TEXT NOT NULL,
    to_airport TEXT NOT NULL,
    depart_date TEXT NOT NULL,
    return_date TEXT,
    cheapest_price INTEGER,
    cheapest_nonstop_price INTEGER,
    currency TEXT NOT NULL,
    fetched_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_price_history_route ON price_history (from_airport, to_airport, depart_date);

CREATE TABLE IF NOT EXISTS alerts (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    from_airport TEXT NOT NULL,
    to_airport TEXT NOT NULL,
    depart_date TEXT NOT NULL,
    return_date TEXT,
    trip TEXT NOT NULL,
    seat TEXT NOT NULL,
    currency TEXT NOT NULL,
    target_price INTEGER NOT NULL,
    passengers_json TEXT NOT NULL,
    filters_json TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    last_checked_at TEXT,
    last_price INTEGER,
    last_notified_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_alerts_user ON alerts (user_id);
"""


async def init_db() -> None:
    async with aiosqlite.connect(settings.sqlite_path) as db:
        await db.executescript(_SCHEMA)
        await db.commit()


async def record_price_history(
    *, from_airport: str, to_airport: str, depart_date: str, return_date: str | None,
    cheapest_price: int | None, cheapest_nonstop_price: int | None, currency: str, fetched_at: str
) -> None:
    async with aiosqlite.connect(settings.sqlite_path) as db:
        await db.execute(
            "INSERT INTO price_history (from_airport, to_airport, depart_date, return_date, cheapest_price, "
            "cheapest_nonstop_price, currency, fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            (from_airport, to_airport, depart_date, return_date, cheapest_price, cheapest_nonstop_price, currency, fetched_at),
        )
        await db.commit()


async def get_price_history(*, from_airport: str, to_airport: str, limit: int = 100) -> list[dict]:
    async with aiosqlite.connect(settings.sqlite_path) as db:
        db.row_factory = aiosqlite.Row
        async with db.execute(
            "SELECT * FROM price_history WHERE from_airport = ? AND to_airport = ? ORDER BY fetched_at DESC LIMIT ?",
            (from_airport, to_airport, limit),
        ) as cur:
            rows = await cur.fetchall()
    return [dict(r) for r in rows]


def _row_to_alert(row: dict) -> dict:
    return {
        **row,
        "passengers": json.loads(row.pop("passengers_json")),
        "filters": json.loads(row.pop("filters_json")),
        "active": bool(row["active"]),
    }


async def find_active_alert(
    *, user_id: str, from_airport: str, to_airport: str, depart_date: str, return_date: str | None, trip: str
) -> dict | None:
    """An existing active alert for the same user, route, date and trip type - so create_alert's caller can
    refuse a duplicate instead of silently adding a second, identical row the user would see repeated."""
    async with aiosqlite.connect(settings.sqlite_path) as db:
        db.row_factory = aiosqlite.Row
        async with db.execute(
            "SELECT * FROM alerts WHERE user_id = ? AND active = 1 AND from_airport = ? AND to_airport = ? "
            "AND depart_date = ? AND trip = ? AND return_date IS ?",
            (user_id, from_airport, to_airport, depart_date, trip, return_date),
        ) as cur:
            row = await cur.fetchone()
    return _row_to_alert(dict(row)) if row else None


async def create_alert(
    *, user_id: str, from_airport: str, to_airport: str, depart_date: str, return_date: str | None,
    trip: str, seat: str, currency: str, target_price: int, passengers: dict, filters: dict
) -> dict:
    alert_id = str(uuid.uuid4())
    created_at = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    async with aiosqlite.connect(settings.sqlite_path) as db:
        await db.execute(
            "INSERT INTO alerts (id, user_id, from_airport, to_airport, depart_date, return_date, trip, seat, "
            "currency, target_price, passengers_json, filters_json, active, created_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)",
            (
                alert_id, user_id, from_airport, to_airport, depart_date, return_date, trip, seat, currency,
                target_price, json.dumps(passengers), json.dumps(filters), created_at,
            ),
        )
        await db.commit()
    return await get_alert(alert_id)


async def get_alert(alert_id: str) -> dict | None:
    async with aiosqlite.connect(settings.sqlite_path) as db:
        db.row_factory = aiosqlite.Row
        async with db.execute("SELECT * FROM alerts WHERE id = ?", (alert_id,)) as cur:
            row = await cur.fetchone()
    return _row_to_alert(dict(row)) if row else None


async def list_alerts(user_id: str) -> list[dict]:
    """Active alerts only - a deleted (deactivated) alert no longer belongs to the user's list."""
    async with aiosqlite.connect(settings.sqlite_path) as db:
        db.row_factory = aiosqlite.Row
        async with db.execute(
            "SELECT * FROM alerts WHERE user_id = ? AND active = 1 ORDER BY created_at DESC", (user_id,)
        ) as cur:
            rows = await cur.fetchall()
    return [_row_to_alert(dict(r)) for r in rows]


async def list_active_alerts() -> list[dict]:
    async with aiosqlite.connect(settings.sqlite_path) as db:
        db.row_factory = aiosqlite.Row
        async with db.execute("SELECT * FROM alerts WHERE active = 1") as cur:
            rows = await cur.fetchall()
    return [_row_to_alert(dict(r)) for r in rows]


async def update_alert_check(alert_id: str, *, last_price: int | None, notified: bool) -> None:
    now = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    async with aiosqlite.connect(settings.sqlite_path) as db:
        if notified:
            await db.execute(
                "UPDATE alerts SET last_checked_at = ?, last_price = ?, last_notified_at = ? WHERE id = ?",
                (now, last_price, now, alert_id),
            )
        else:
            await db.execute(
                "UPDATE alerts SET last_checked_at = ?, last_price = ? WHERE id = ?", (now, last_price, alert_id)
            )
        await db.commit()


async def deactivate_alert(alert_id: str, user_id: str) -> bool:
    async with aiosqlite.connect(settings.sqlite_path) as db:
        cur = await db.execute("UPDATE alerts SET active = 0 WHERE id = ? AND user_id = ?", (alert_id, user_id))
        await db.commit()
        return cur.rowcount > 0
