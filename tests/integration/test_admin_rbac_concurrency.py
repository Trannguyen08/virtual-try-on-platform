"""PostgreSQL serialization of concurrent role and status changes."""
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4

import pytest
from sqlalchemy import func, select

from backend.db.models import AuthAuditLogRecord, OrderRecord, UserRecord
from tests.integration.test_orders import postgres_app  # noqa: F401
from tests.phase0_helpers import authenticate


def test_last_admin_concurrent_role_and_disable_tc_rbac_03(postgres_app):
    """TC-RBAC-03: two admins cannot concurrently demote/disable one another."""
    if postgres_app is None:
        pytest.skip("Requires isolated PostgreSQL integration database")
    client = postgres_app
    left, right = "admin-" + uuid4().hex[:16], "admin-" + uuid4().hex[:16]
    authenticate(client, left)
    left_token = client.headers["Authorization"]
    authenticate(client, right)
    right_token = client.headers["Authorization"]
    with client.app.state.sessions.begin() as db:
        db.get(UserRecord, left).role = "admin"
        db.get(UserRecord, right).role = "admin"
    barrier = Barrier(2)

    def disable_other():
        barrier.wait(timeout=10)
        return client.put(f"/api/auth/admin/users/{right}/status", headers={"Authorization": left_token},
                          json={"is_active": False})

    def demote_other():
        barrier.wait(timeout=10)
        return client.patch(f"/api/v1/admin/users/{left}/role", headers={"Authorization": right_token},
                            json={"role": "user"})

    with ThreadPoolExecutor(2) as pool:
        first, second = pool.submit(disable_other), pool.submit(demote_other)
        statuses = sorted((first.result(timeout=20).status_code, second.result(timeout=20).status_code))
    assert statuses[0] == 200 and statuses[1] in (400, 401, 403)
    with client.app.state.sessions() as db:
        count = db.scalar(select(func.count(UserRecord.id)).where(UserRecord.id.in_([left, right]),
                                                                  UserRecord.role == "admin", UserRecord.is_active.is_(True)))
        assert count == 1
        audit = db.scalar(select(func.count(AuthAuditLogRecord.id)).where(
            AuthAuditLogRecord.event_type.in_(["admin_user_status_changed", "admin_user_role_changed"]),
            AuthAuditLogRecord.user_id.in_([left, right])))
        assert audit == 1


def test_analytics_aggregate_load_tc_rbac_04(postgres_app):
    """TC-RBAC-04: aggregate thousands of orders without fetching full order rows."""
    if postgres_app is None:
        pytest.skip("Requires isolated PostgreSQL integration database")
    from statistics import median
    from time import perf_counter

    client = postgres_app
    uid = "analytics-" + uuid4().hex[:12]
    authenticate(client, uid)
    with client.app.state.sessions.begin() as db:
        db.get(UserRecord, uid).role = "admin"
        db.flush()
        rows = [{"id": f"bench-{uid}-{i}", "order_number": f"ORD-{uid}-{i}", "user_id": uid,
                 "idempotency_key": f"key-{i}", "request_hash": "a" * 64,
                 "subtotal": 100, "shipping_fee": 0, "discount_amount": 0, "total_amount": 100,
                 "order_status": "pending", "payment_status": "unpaid", "payment_method": "cod",
                 "shipping_address_snapshot": {}} for i in range(3000)]
        db.bulk_insert_mappings(OrderRecord, rows)
    timings = []
    for _ in range(5):
        start = perf_counter()
        response = client.get("/api/v1/admin/analytics?days=14")
        timings.append((perf_counter() - start) * 1000)
        assert response.status_code == 200
        assert response.json()["data"]["commerce"]["total_orders"] >= 3000
    print(f"analytics_3000_orders_ms median={median(timings):.1f} max={max(timings):.1f} samples=5")
