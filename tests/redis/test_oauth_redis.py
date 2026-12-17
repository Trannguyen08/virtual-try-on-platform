"""Explicit Redis integration suite; requires dedicated local Redis test instance."""
from concurrent.futures import ThreadPoolExecutor
import os
from uuid import uuid4

import redis
from backend.services.cache_service import CacheService


def test_cross_worker_atomic_consume_tc_oauth32_04():
    """TC-OAUTH32-04: two cache instances atomically consume exactly one shared state."""
    server = redis.Redis.from_url(os.environ.get('TEST_REDIS_URL', 'redis://127.0.0.1:6389/0'), decode_responses=True, socket_timeout=1)
    assert server.ping()
    key = 'vfit:test:' + uuid4().hex
    workers = [CacheService(redis_client=server), CacheService(redis_client=server)]
    workers[0].oauth_set(key, {'nonce': 'synthetic'}, memory=False, ttl_seconds=60)
    with ThreadPoolExecutor(2) as pool:
        results = list(pool.map(lambda worker: worker.oauth_consume(key, memory=False), workers))
    assert sum(value is not None for value in results) == 1
    assert server.exists(key) == 0
