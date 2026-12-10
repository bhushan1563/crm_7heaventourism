"""Search-result cache. Redis when REDIS_URL is set, SQLite otherwise - either way, a hit always reports its
age so a caller can show "data N seconds/minutes old" rather than pretending every answer is fresh.
"""

import hashlib
import json
import time

import aiosqlite

from .config import settings


def cache_key(prefix: str, params: dict) -> str:
    """hash(query params) - a stable key regardless of dict key order."""
    blob = json.dumps(params, sort_keys=True, default=str)
    return f"{prefix}:{hashlib.sha256(blob.encode()).hexdigest()[:32]}"


class CacheResult:
    def __init__(self, value: dict | None, age_seconds: float | None):
        self.value = value
        self.age_seconds = age_seconds
        self.hit = value is not None


class SqliteCache:
    def __init__(self, path: str):
        self._path = path
        self._ready = False

    async def _ensure(self):
        if self._ready:
            return
        async with aiosqlite.connect(self._path) as db:
            await db.execute(
                "CREATE TABLE IF NOT EXISTS cache_entries ("
                "key TEXT PRIMARY KEY, value TEXT NOT NULL, created_at REAL NOT NULL, ttl REAL NOT NULL)"
            )
            await db.commit()
        self._ready = True

    async def get(self, key: str) -> CacheResult:
        await self._ensure()
        async with aiosqlite.connect(self._path) as db:
            async with db.execute("SELECT value, created_at, ttl FROM cache_entries WHERE key = ?", (key,)) as cur:
                row = await cur.fetchone()
        if row is None:
            return CacheResult(None, None)
        value_json, created_at, ttl = row
        age = time.time() - created_at
        if age > ttl:
            return CacheResult(None, None)
        return CacheResult(json.loads(value_json), age)

    async def set(self, key: str, value: dict, ttl_seconds: int) -> None:
        await self._ensure()
        async with aiosqlite.connect(self._path) as db:
            await db.execute(
                "INSERT INTO cache_entries (key, value, created_at, ttl) VALUES (?, ?, ?, ?) "
                "ON CONFLICT(key) DO UPDATE SET value = excluded.value, created_at = excluded.created_at, ttl = excluded.ttl",
                (key, json.dumps(value), time.time(), ttl_seconds),
            )
            await db.commit()


class RedisCache:
    def __init__(self, url: str):
        import redis.asyncio as redis

        self._redis = redis.from_url(url, decode_responses=True)

    async def get(self, key: str) -> CacheResult:
        raw = await self._redis.get(key)
        if raw is None:
            return CacheResult(None, None)
        wrapper = json.loads(raw)
        age = time.time() - wrapper["created_at"]
        return CacheResult(wrapper["value"], age)

    async def set(self, key: str, value: dict, ttl_seconds: int) -> None:
        wrapper = json.dumps({"value": value, "created_at": time.time()})
        await self._redis.set(key, wrapper, ex=ttl_seconds)


_cache = RedisCache(settings.redis_url) if settings.redis_url else SqliteCache(settings.sqlite_path)


async def cache_get(key: str) -> CacheResult:
    return await _cache.get(key)


async def cache_set(key: str, value: dict, ttl_seconds: int) -> None:
    await _cache.set(key, value, ttl_seconds)
