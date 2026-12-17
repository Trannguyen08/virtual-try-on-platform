"""Unit tests for Redis CacheService and Zero-Crash in-memory fallback."""

from __future__ import annotations

import time
from typing import Any

from backend.services.cache_service import CacheService


class _FakeRedis:
    def __init__(self, *, fail_all: bool = False) -> None:
        self.store: dict[str, str] = {}
        self.ttls: dict[str, int] = {}
        self.fail_all = fail_all

    def ping(self) -> bool:
        return True

    def get(self, key: str) -> str | None:
        if self.fail_all:
            raise ConnectionError("Simulated Redis outage")
        return self.store.get(key)

    def setex(self, key: str, ttl: int, value: str) -> bool:
        if self.fail_all:
            raise ConnectionError("Simulated Redis outage")
        self.store[key] = value
        self.ttls[key] = ttl
        return True

    def scan_iter(self, match: str = "*", count: int = 100) -> list[str]:
        if self.fail_all:
            raise ConnectionError("Simulated Redis outage")
        prefix = match.rstrip("*")
        return [k for k in list(self.store.keys()) if k.startswith(prefix)]

    def delete(self, *keys: str) -> int:
        deleted = 0
        for k in keys:
            if k in self.store:
                del self.store[k]
                deleted += 1
        return deleted


def test_cache_service_redis_hit_miss_and_prefix_invalidation_tc_cache_01():
    """
    Test Case ID: TC-CACHE-01
    Target: CacheService stores/reads JSON via Redis client and invalidates keys by prefix.
    Expected: backend_name == 'redis', cached value returned on hit, prefix delete clears matching keys only.
    """
    fake_redis = _FakeRedis()
    cache = CacheService(redis_url="redis://fake", default_ttl_seconds=45, redis_client=fake_redis)

    assert cache.backend_name == "redis"
    assert cache.get_json("vfit:auth:admin:overview") is None

    cache.set_json("vfit:auth:admin:overview", {"total_users": 10})
    cache.set_json("vfit:auth:admin:users:abc", {"items": [1, 2, 3]})
    cache.set_json("vfit:other:key", {"keep": True})

    assert cache.get_json("vfit:auth:admin:overview") == {"total_users": 10}
    assert fake_redis.ttls["vfit:auth:admin:overview"] == 45

    cache.delete_prefix("vfit:auth:admin:")
    assert cache.get_json("vfit:auth:admin:overview") is None
    assert cache.get_json("vfit:auth:admin:users:abc") is None
    assert cache.get_json("vfit:other:key") == {"keep": True}


def test_cache_service_zero_crash_memory_fallback_tc_cache_02():
    """
    Test Case ID: TC-CACHE-02
    Target: CacheService falls back seamlessly to thread-safe memory TTL cache when Redis is unavailable or fails.
    Expected: No crash on empty/unreachable Redis; TTL expiry and prefix invalidation work in fallback mode.
    """
    # Empty redis_url -> direct memory fallback
    cache = CacheService(redis_url="", default_ttl_seconds=1)
    assert cache.backend_name == "memory_fallback"

    cache.set_json("vfit:auth:admin:k1", {"ok": True}, ttl_seconds=1)
    assert cache.get_json("vfit:auth:admin:k1") == {"ok": True}

    cache.delete_prefix("vfit:auth:admin:")
    assert cache.get_json("vfit:auth:admin:k1") is None

    # Mid-flight Redis outage -> falls back to memory without crashing
    failing_redis = _FakeRedis(fail_all=True)
    resilient: Any = CacheService(redis_url="redis://fake", default_ttl_seconds=10, redis_client=failing_redis)
    assert resilient.backend_name == "redis"
    assert resilient.get_json("vfit:auth:admin:overview") is None

    resilient.set_json("vfit:auth:admin:overview", {"recovered": True}, ttl_seconds=1)
    assert resilient.get_json("vfit:auth:admin:overview") == {"recovered": True}
    time.sleep(1.05)
    assert resilient.get_json("vfit:auth:admin:overview") is None
