"""Thread-safe sliding-window rate limiter for authentication endpoints."""

from __future__ import annotations

from ipaddress import ip_address, ip_network
import math
import threading
import time
from collections import defaultdict, deque

from fastapi import Request

from backend.core.errors import AppException


class RateLimiter:
    """In-memory sliding-window rate limiter keyed by (scope, client_ip, identifier)."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._expires: dict[tuple[str, str, str], float] = {}
        self._buckets: dict[tuple[str, str, str], deque[float]] = defaultdict(deque)

    def check(
        self,
        scope: str,
        client_ip: str,
        *,
        identifier: str = "",
        max_requests: int,
        window_seconds: int,
        now: float | None = None,
    ) -> tuple[bool, int]:
        current = now if now is not None else time.monotonic()
        cutoff = current - window_seconds
        key = (scope, client_ip or "unknown", identifier.lower().strip())

        with self._lock:
            for expired in [k for k, deadline in self._expires.items() if deadline <= current]:
                self._buckets.pop(expired, None)
                self._expires.pop(expired, None)
            if key not in self._buckets and len(self._buckets) >= 10_000:
                return False, max(1, window_seconds)
            bucket = self._buckets[key]
            self._expires[key] = current + window_seconds
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= max_requests:
                retry_after = max(1, math.ceil(bucket[0] + window_seconds - current))
                return False, retry_after
            bucket.append(current)
            return True, 0

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()
            self._expires.clear()


def extract_client_ip(request: Request) -> str:
    peer = request.client.host if request.client else "unknown"
    settings = request.app.state.settings
    networks = tuple(ip_network(value) for value in settings.trusted_proxy_cidrs)
    def trusted(value: str) -> bool:
        try:
            return any(ip_address(value) in network for network in networks)
        except ValueError:
            return False
    if not trusted(peer):
        return peer
    chain = request.headers.get("X-Forwarded-For", "").split(",")
    for value in reversed(chain):
        value = value.strip()
        try:
            ip_address(value)
        except ValueError:
            return peer
        if not trusted(value):
            return value
    return peer



def enforce_rate_limit(
    request: Request,
    scope: str,
    *,
    identifier: str = "",
    max_requests: int | None = None,
    window_seconds: int | None = None,
) -> None:
    limiter: RateLimiter = request.app.state.rate_limiter
    settings = request.app.state.settings
    limit = max_requests if max_requests is not None else settings.auth_rate_limit_max_requests
    window = window_seconds if window_seconds is not None else settings.auth_rate_limit_window_seconds
    client_ip = extract_client_ip(request)

    allowed, retry_after = limiter.check(
        scope,
        client_ip,
        identifier=identifier,
        max_requests=limit,
        window_seconds=window,
    )
    if not allowed:
        raise AppException(
            status_code=429,
            code="RATE_LIMITED",
            message=f"Bạn thao tác quá nhanh. Vui lòng thử lại sau {retry_after} giây.",
            headers={"Retry-After": str(retry_after)},
        )
