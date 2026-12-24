"""Permission and dashboard regression tests using isolated test databases."""
from types import SimpleNamespace

import pytest

from backend.api.dependencies import require_permission
from backend.core.errors import AppException
from backend.core.permissions import ADMIN_PERMISSIONS, ROLE_PERMISSIONS
from backend.core.security import utc_now
from backend.db.models import OrderRecord, PaymentRecord, PaymentRefundRecord, UserRecord


@pytest.mark.parametrize("permission", sorted(ADMIN_PERMISSIONS))
def test_permission_policy_tc_rbac_01(permission):
    """TC-RBAC-01: each named permission allows admin and rejects user/unknown roles."""
    check = require_permission(permission)
    assert check(SimpleNamespace(role="admin")).role == "admin"
    for role in ("user", "unknown"):
        with pytest.raises(AppException) as exc:
            check(SimpleNamespace(role=role))
        assert exc.value.status_code == 403
    with pytest.raises(ValueError):
        require_permission("unknown.permission")


def test_permission_routes_tc_rbac_02(client, monkeypatch):
    """TC-RBAC-02: real routes enforce action permissions, independent of role labels."""
    with client.app.state.sessions.begin() as db:
        db.get(UserRecord, "phase0-user-a").role = "admin"
    monkeypatch.setitem(ROLE_PERMISSIONS, "admin", frozenset({"catalog.read"}))
    granted = client.get("/api/auth/permissions")
    assert granted.json()["data"]["permissions"] == ["catalog.read"]
    assert client.get("/api/v1/admin/products").status_code == 200
    assert client.get("/api/v1/admin/analytics").status_code == 403
    assert client.get("/api/v1/admin/inventory").status_code == 403
    assert client.get("/api/v1/admin/orders").status_code == 403
    assert client.get("/api/v1/admin/payments/reconciliation").status_code == 403
    assert client.get("/api/v1/admin/jobs").status_code == 403
    assert client.get("/api/auth/admin/users").status_code == 403
    assert client.get("/api/auth/admin/audit-logs").status_code == 403
    assert client.post("/api/v1/admin/products", json={}).status_code == 403


def test_user_management_cannot_escalate_role_tc_rbac_05(client, monkeypatch):
    """TC-RBAC-05: user administration alone cannot create or promote an admin."""
    with client.app.state.sessions.begin() as db:
        db.get(UserRecord, "phase0-user-a").role = "admin"
    monkeypatch.setitem(ROLE_PERMISSIONS, "admin", frozenset({"users.write"}))
    payload = {"full_name": "Test Person", "email": "role-test@example.com",
               "password": "Synthetic@2026!", "role": "admin", "is_verified": True}
    assert client.post("/api/v1/admin/users", json=payload).status_code == 403
    payload["role"] = "user"
    created = client.post("/api/v1/admin/users", json=payload)
    assert created.status_code == 201
    user_id = created.json()["data"]["id"]
    assert client.patch(f"/api/v1/admin/users/{user_id}/role", json={"role": "admin"}).status_code == 403
    with client.app.state.sessions.begin() as db:
        db.add(UserRecord(id="other-admin", email="other-admin@example.com", full_name="Other Admin",
                          role="admin", provider="local", is_verified=True, is_active=True))
    assert client.put("/api/auth/admin/users/other-admin/status", json={"is_active": False}).status_code == 403
    assert client.post("/api/auth/admin/users/other-admin/unlock").status_code == 403


def test_user_sensitive_summary_requires_all_permissions_tc_rbac_06(client, monkeypatch):
    """TC-RBAC-06: customer summary needs user, sensitive-data and order permissions."""
    with client.app.state.sessions.begin() as db:
        db.get(UserRecord, "phase0-user-a").role = "admin"
    monkeypatch.setitem(ROLE_PERMISSIONS, "admin", frozenset({"users.read", "orders.read"}))
    path = "/api/v1/admin/users/phase0-user-a/summary"
    assert client.get(path).status_code == 403
    monkeypatch.setitem(ROLE_PERMISSIONS, "admin", frozenset({"users.read", "orders.read", "users.sensitive"}))
    assert client.get(path).status_code == 200


def test_overview_audit_requires_audit_permission_tc_rbac_07(client, monkeypatch):
    """TC-RBAC-07: dashboard read alone cannot access recent security audit logs."""
    with client.app.state.sessions.begin() as db:
        db.get(UserRecord, "phase0-user-a").role = "admin"
    monkeypatch.setitem(ROLE_PERMISSIONS, "admin", frozenset({"dashboard.read"}))
    assert client.get("/api/v1/admin/analytics").status_code == 200
    assert client.get("/api/auth/admin/overview").status_code == 403


def test_analytics_money_semantics_tc_adm_09(client):
    """TC-ADM-09: GMV, recorded COD and pending refunds remain distinct exact integers."""
    now = utc_now()
    huge = 9_007_199_254_740_993
    with client.app.state.sessions.begin() as db:
        db.get(UserRecord, "phase0-user-a").role = "admin"
        for oid, state, paid, amount in (("pending-order", "pending", "unpaid", 100),
                                         ("paid-order", "delivered", "paid", huge),
                                         ("unpaid-order", "delivered", "unpaid", 40),
                                         ("cancelled-order", "cancelled", "unpaid", 80)):
            db.add(OrderRecord(id=oid, order_number="ORD-" + oid, user_id="phase0-user-a",
                               idempotency_key=oid, request_hash="x" * 64, subtotal=amount,
                               shipping_fee=0, discount_amount=0, total_amount=amount,
                               order_status=state, payment_status=paid, payment_method="cod",
                               shipping_address_snapshot={}, created_at=now, updated_at=now))
        db.flush()
        db.add(PaymentRecord(id="pay-test", order_id="paid-order", payment_method="cod",
                             amount=huge, currency="VND", status="paid"))
        db.flush()
        db.add(PaymentRefundRecord(id="refund-test", payment_id="pay-test", refund_reference="refund-test",
                                   idempotency_key="refund-key", request_hash="a" * 64, amount=10,
                                   currency="VND", status="pending_external", reason="test",
                                   requested_by="phase0-user-a"))
    result = client.get("/api/v1/admin/analytics?days=7")
    assert result.status_code == 200, result.text
    data = result.json()["data"]["commerce"]
    assert data["gmv_non_cancelled"] == str(huge + 140)
    assert data["paid_revenue"] == str(huge)
    assert data["cod_confirmed_amount"] == str(huge)
    assert data["cod_delivered_unpaid_amount"] == "40"
    assert data["pending_refund_request_amount"] == "10"
    assert data["daily_series"][-1]["revenue"] == str(huge + 140)
    summary = client.get("/api/v1/admin/users/phase0-user-a/summary")
    assert summary.status_code == 200
    assert summary.json()["data"]["total_spent"] == str(huge)
