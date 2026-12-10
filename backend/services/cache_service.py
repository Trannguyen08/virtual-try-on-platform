"""Redis-backed JSON cache with automatic Zero-Crash in-memory TTL fallback."""

from __future__ import annotations

import json
import logging
import threading
import time
from typing import Any

logger = logging.getLogger(__name__)


class _MemoryTTLCache:
    """Thread-safe in-memory TTL cache used when Redis is not configured or offline."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._store: dict[str, tuple[float, str]] = {}

    def get(self, key: str) -> str | None:
        now = time.monotonic()
        with self._lock:
            entry = self._store.get(key)
            if entry is None:
                return None
            expires_at, raw = entry
            if expires_at <= now:
                self._store.pop(key, None)
                return None
            return raw

    def set(self, key: str, raw: str, ttl_seconds: int) -> None:
        expires_at = time.monotonic() + max(1, ttl_seconds)
        with self._lock:
            self._store[key] = (expires_at, raw)

    def pop(self, key: str) -> str | None:
        with self._lock:
            entry = self._store.pop(key, None)
            if entry is None or entry[0] <= time.monotonic():
                return None
            return entry[1]

    def delete_prefix(self, prefix: str) -> int:
        with self._lock:
            keys = [k for k in self._store if k.startswith(prefix)]
            for k in keys:
                self._store.pop(k, None)
            return len(keys)

    def clear(self) -> None:
        with self._lock:
            self._store.clear()


class CacheService:
    """High-speed JSON cache using Redis when reachable, falling back safely to memory."""

    def __init__(
        self,
        redis_url: str = "",
        *,
        default_ttl_seconds: int = 30,
        redis_client: Any | None = None,
    ) -> None:
        self.default_ttl_seconds = max(1, default_ttl_seconds)
        self._memory = _MemoryTTLCache()
        self._redis: Any | None = None
        self._backend_name = "memory_fallback"
        self._redis_configured = bool((redis_url or "").strip()) or redis_client is not None

        if redis_client is not None:
            self._redis = redis_client
            self._backend_name = "redis"
            return

        clean_url = (redis_url or "").strip()
        if not clean_url:
            return

        try:
            import redis  # type: ignore[import-untyped]

            client = redis.Redis.from_url(
                clean_url,
                decode_responses=True,
                socket_connect_timeout=0.5,
                socket_timeout=0.5,
            )
            if client.ping():
                self._redis = client
                self._backend_name = "redis"
                logger.info("CacheService connected to Redis")
        except Exception as exc:
            logger.warning(
                "Redis unavailable (%s); CacheService using in-memory TTL fallback.",
                type(exc).__name__,
            )
            self._redis = None
            self._backend_name = "memory_fallback"

    @property
    def backend_name(self) -> str:
        return self._backend_name

    def get_json(self, key: str) -> Any | None:
        raw: str | None = None
        if self._redis is not None:
            try:
                raw = self._redis.get(key)
            except Exception as exc:
                logger.warning("Redis GET error (%s); falling back to memory.", type(exc).__name__)
                raw = self._memory.get(key)
        else:
            raw = self._memory.get(key)

        if raw is None:
            return None
        try:
            return json.loads(raw)
        except (TypeError, ValueError):
            return None

    def set_json(self, key: str, value: Any, ttl_seconds: int | None = None) -> None:
        ttl = max(1, ttl_seconds if ttl_seconds is not None else self.default_ttl_seconds)
        raw = json.dumps(value, default=str, ensure_ascii=False)
        if self._redis is not None:
            try:
                self._redis.setex(key, ttl, raw)
                return
            except Exception as exc:
                logger.warning("Redis SETEX error (%s); storing in memory fallback.", type(exc).__name__)
        self._memory.set(key, raw, ttl)

    def consume_json(self, key: str) -> Any | None:
        """Atomically consume one entry; never reuse state after a successful read."""
        if self._redis is not None:
            try:
                raw = self._redis.getdel(key)
            except Exception:
                # A missing fallback entry fails closed if the Redis result was lost.
                raw = self._memory.pop(key)
        else:
            raw = self._memory.pop(key)
        if raw is None:
            return None
        try:
            return json.loads(raw)
        except (TypeError, ValueError):
            return None

    def oauth_set(self, key: str, value: Any, *, memory: bool, ttl_seconds: int) -> None:
        from backend.core.errors import AppException
        raw = json.dumps(value, ensure_ascii=False)
        if memory:
            self._memory.set(key, raw, ttl_seconds)
            return
        if self._redis is None:
            code = "OAUTH_STORE_UNAVAILABLE" if self._redis_configured else "OAUTH_STORE_NOT_CONFIGURED"
            raise AppException(503, code, "OAuth state store unavailable")
        try:
            self._redis.setex(key, ttl_seconds, raw)
        except Exception as exc:
            code = "OAUTH_STORE_TIMEOUT" if "timeout" in type(exc).__name__.lower() else "OAUTH_STORE_UNAVAILABLE"
            raise AppException(503, code, "OAuth state store unavailable") from exc

    def oauth_consume(self, key: str, *, memory: bool) -> Any | None:
        from backend.core.errors import AppException
        if memory:
            raw = self._memory.pop(key)
        else:
            if self._redis is None:
                code = "OAUTH_STORE_UNAVAILABLE" if self._redis_configured else "OAUTH_STORE_NOT_CONFIGURED"
                raise AppException(503, code, "OAuth state store unavailable")
            try:
                raw = self._redis.getdel(key)
            except Exception as exc:
                code = "OAUTH_STORE_TIMEOUT" if "timeout" in type(exc).__name__.lower() else "OAUTH_STORE_UNAVAILABLE"
                raise AppException(503, code, "OAuth state store unavailable") from exc
        if raw is None:
            return None
        try:
            return json.loads(raw)
        except (TypeError, ValueError):
            return None

    def delete_prefix(self, prefix: str) -> int:
        deleted = 0
        if self._redis is not None:
            try:
                keys = list(self._redis.scan_iter(match=f"{prefix}*", count=100))
                if keys:
                    deleted = int(self._redis.delete(*keys))
            except Exception as exc:
                logger.warning("Redis SCAN/DEL error (%s); clearing memory prefix.", type(exc).__name__)
        deleted += self._memory.delete_prefix(prefix)
        return deleted

    def clear(self) -> None:
        self._memory.clear()
