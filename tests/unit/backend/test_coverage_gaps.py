"""Targeted unit tests for favorites, reviews, fit classification, demo charts, proximity fallback, and OAuth redaction."""

from __future__ import annotations

import logging
from uuid import uuid4

import numpy as np
import pytest
import trimesh

from backend.core.oauth_logging import OAuthCallbackRedaction, configure_oauth_access_log_redaction
from backend.core.security import create_access_token
from backend.db.models import OrderItemRecord, OrderRecord, ProductVariantRecord, UserRecord
from fit.demo_data import (
    complete_demo_chart,
    demo_fabric,
    extend_alpha_sizes,
    external_demo_chart,
)
from fit.score.classification import classify_overall_fit
from fit.utils import proximity


def _make_admin_headers(app) -> dict[str, str]:
    admin_id = f"admin-cov-{uuid4().hex[:8]}"
    with app.state.sessions.begin() as db:
        db.add(
            UserRecord(
                id=admin_id,
                email=f"{admin_id}@example.com",
                full_name="Admin Coverage",
                role="admin",
                is_verified=True,
                is_active=True,
            )
        )
    token, _, _ = create_access_token(admin_id, "admin", app.state.settings)
    return {"Authorization": f"Bearer {token}"}


def test_favorites_lifecycle_tc_cov_01(client):
    """
    Test Case ID: TC-COV-01
    Target: Cover favorites list, add, idempotent add, toggle off/on, delete, and 404 missing product.
    Expected: All valid transitions return HTTP 200 with accurate counts; unknown product returns 404.
    """
    product_id = "coolmate-compact-tee"

    initial = client.get("/api/v1/favorites")
    assert initial.status_code == 200
    assert initial.json()["data"]["count"] == 0

    added = client.post(f"/api/v1/favorites/{product_id}")
    assert added.status_code == 200
    assert added.json()["data"]["is_favorite"] is True
    assert added.json()["data"]["count"] == 1

    # Idempotent re-add
    added_again = client.post(f"/api/v1/favorites/{product_id}")
    assert added_again.status_code == 200
    assert added_again.json()["data"]["count"] == 1

    # Toggle off then on
    toggled_off = client.post(f"/api/v1/favorites/{product_id}/toggle")
    assert toggled_off.status_code == 200
    assert toggled_off.json()["data"]["is_favorite"] is False
    assert toggled_off.json()["data"]["count"] == 0

    toggled_on = client.post(f"/api/v1/favorites/{product_id}/toggle")
    assert toggled_on.status_code == 200
    assert toggled_on.json()["data"]["is_favorite"] is True
    assert toggled_on.json()["data"]["count"] == 1

    removed = client.delete(f"/api/v1/favorites/{product_id}")
    assert removed.status_code == 200
    assert removed.json()["data"]["is_favorite"] is False
    assert removed.json()["data"]["count"] == 0

    assert client.post("/api/v1/favorites/nonexistent-product").status_code == 404
    assert client.post("/api/v1/favorites/nonexistent-product/toggle").status_code == 404


def test_reviews_customer_and_admin_lifecycle_tc_cov_02(client, app):
    """
    Test Case ID: TC-COV-02
    Target: Cover public product reviews, customer review create/update/list, validation errors, and admin moderation.
    Expected: Delivered orders allow create/update; undelivered returns 409; missing product returns 404; admin can filter/hide/delete.
    """
    product_id = "coolmate-compact-tee"
    other_product_id = "uniqlo-oxford-shirt"
    user_id = "phase0-user-a"
    variant_id = f"var-cov-{uuid4().hex[:8]}"
    delivered_order_id = f"ord-deliv-{uuid4().hex[:8]}"
    pending_order_id = f"ord-pend-{uuid4().hex[:8]}"

    with app.state.sessions.begin() as db:
        db.add(
            ProductVariantRecord(
                id=variant_id,
                product_id=product_id,
                sku=f"SKU-COV-{uuid4().hex[:6].upper()}",
                size="M",
                color="Black",
                stock_quantity=10,
                is_active=True,
            )
        )
        for order_id, status_val in (
            (delivered_order_id, "delivered"),
            (pending_order_id, "pending"),
        ):
            db.add(
                OrderRecord(
                    id=order_id,
                    order_number=f"ORD-{uuid4().hex[:8].upper()}",
                    user_id=user_id,
                    idempotency_key=f"idem-{order_id}",
                    request_hash="a" * 64,
                    subtotal=199000,
                    shipping_fee=0,
                    discount_amount=0,
                    total_amount=199000,
                    order_status=status_val,
                    payment_status="paid" if status_val == "delivered" else "unpaid",
                    payment_method="cod",
                    shipping_address_snapshot={"recipient_name": "Tester"},
                )
            )
            db.add(
                OrderItemRecord(
                    id=f"item-{order_id}",
                    order_id=order_id,
                    variant_id=variant_id,
                    product_name_snapshot="Compact Tee",
                    sku_snapshot="SKU-COV",
                    size_snapshot="M",
                    color_snapshot="Black",
                    unit_price=199000,
                    quantity=1,
                    subtotal=199000,
                )
            )

    # Error branches
    assert client.post(
        "/api/v1/reviews",
        json={"product_id": product_id, "order_id": "missing-ord", "rating": 5, "comment": "x"},
    ).status_code == 404
    assert client.post(
        "/api/v1/reviews",
        json={"product_id": product_id, "order_id": pending_order_id, "rating": 5, "comment": "x"},
    ).status_code == 409
    assert client.post(
        "/api/v1/reviews",
        json={"product_id": other_product_id, "order_id": delivered_order_id, "rating": 5, "comment": "x"},
    ).status_code == 404

    # Create then update existing review
    created = client.post(
        "/api/v1/reviews",
        json={"product_id": product_id, "order_id": delivered_order_id, "rating": 4, "comment": "Good fit"},
    )
    assert created.status_code == 201
    review_id = created.json()["data"]["id"]

    updated = client.post(
        "/api/v1/reviews",
        json={"product_id": product_id, "order_id": delivered_order_id, "rating": 5, "comment": "Perfect fit"},
    )
    assert updated.status_code == 201
    assert updated.json()["data"]["rating"] == 5

    # Public product reviews + rating filter
    public_list = client.get(f"/api/v1/products/{product_id}/reviews?rating=5&page=1&page_size=5")
    assert public_list.status_code == 200
    assert public_list.json()["data"]["total"] == 1
    assert public_list.json()["data"]["average_rating"] == pytest.approx(5.0, abs=1e-3)

    # Customer own reviews
    mine = client.get("/api/v1/reviews/me?page=1&page_size=10")
    assert mine.status_code == 200
    assert mine.json()["data"]["total"] == 1

    # Admin list, filter, hide, delete, and 404s
    admin_headers = _make_admin_headers(app)
    admin_list = client.get(
        f"/api/v1/admin/reviews?search=Perfect&rating=5&product_id={product_id}&user_id={user_id}",
        headers=admin_headers,
    )
    assert admin_list.status_code == 200
    assert admin_list.json()["data"]["total"] == 1

    hidden = client.patch(
        f"/api/v1/admin/reviews/{review_id}",
        json={"is_hidden": True},
        headers=admin_headers,
    )
    assert hidden.status_code == 200
    assert hidden.json()["data"]["is_hidden"] is True

    assert client.patch(
        "/api/v1/admin/reviews/missing-rev",
        json={"is_hidden": True},
        headers=admin_headers,
    ).status_code == 404

    deleted = client.delete(f"/api/v1/admin/reviews/{review_id}", headers=admin_headers)
    assert deleted.status_code == 200
    assert deleted.json()["data"]["deleted"] is True

    assert client.delete("/api/v1/admin/reviews/missing-rev", headers=admin_headers).status_code == 404


def test_fit_classification_all_branches_tc_cov_03():
    """
    Test Case ID: TC-COV-03
    Target: Cover every classification branch in fit.score.classification.classify_overall_fit.
    Expected: Accurate Too Tight, Too Loose, and Good outputs across all score/region combinations.
    """
    assert classify_overall_fit(90.0, {"chest": {"status": "TIGHT"}}) == "Too Tight"
    assert classify_overall_fit(90.0, {}, penetration_ratio=0.12) == "Too Tight"
    assert classify_overall_fit(
        85.0,
        {"chest": {"status": "LOOSE"}, "waist": {"status": "LOOSE"}},
    ) == "Too Loose"
    assert classify_overall_fit(92.0, {"chest": {"status": "GOOD"}}, penetration_ratio=0.01) == "Good"
    assert classify_overall_fit(75.0, {"chest": {"status": "LOOSE"}}) == "Too Loose"
    assert classify_overall_fit(
        75.0,
        {"chest": {"status": "TIGHT"}, "waist": {"status": "LOOSE"}},
    ) == "Too Loose"
    assert classify_overall_fit(72.0, {}, penetration_ratio=0.06) == "Good"
    assert classify_overall_fit(60.0, {}, penetration_ratio=0.02) == "Too Tight"


def test_fit_demo_data_helpers_tc_cov_04():
    """
    Test Case ID: TC-COV-04
    Target: Cover demo_fabric, complete_demo_chart, extend_alpha_sizes, and external_demo_chart.
    Expected: Deterministic valid Measurement dictionaries across all garment categories and genders.
    """
    fab = demo_fabric("knit", composition={"cotton": 95, "spandex": 5}, gsm=190)
    assert fab["composition_source"] == "catalog"
    assert fab["gsm"] == 190
    assert demo_fabric("jacket")["composition_source"] == "demo_synthetic"

    for category in ("tshirt", "shirt", "jacket", "pants"):
        for gender in ("male", "female"):
            chart = external_demo_chart(category, gender)
            assert set(chart.keys()) == {"XS", "S", "M", "L", "XL", "XXL"}
            assert len(chart["M"]) >= 6

    # Non-alpha numeric sizes return empty extension cleanly
    assert extend_alpha_sizes({"30": {"waist": {"value": 80.0}}}) == {}

    pants_completed = complete_demo_chart(
        "pants",
        {
            "waist": {
                "value": 82.0,
                "unit": "cm",
                "kind": "circumference",
                "position": "waistband_mid_rise",
                "method": "demo",
                "provenance": "demo_synthetic",
            },
            "hip": {
                "value": 100.0,
                "unit": "cm",
                "kind": "circumference",
                "position": "full_hip",
                "method": "demo",
                "provenance": "demo_synthetic",
            },
        },
    )
    assert "thigh" in pants_completed and "inseam" in pants_completed


def test_proximity_fallback_and_voronoi_regions_tc_cov_05(monkeypatch):
    """
    Test Case ID: TC-COV-05
    Target: Exercise all 7 Ericson point-to-triangle Voronoi regions and SciPy cKDTree fallback without rtree.
    Expected: Exact Euclidean distances and inside/outside masks on a unit box mesh.
    """
    tri = np.array([[[0.0, 0.0, 0.0], [1.0, 0.0, 0.0], [0.0, 1.0, 0.0]]], dtype=np.float64)
    # Query points hitting: vertex A, vertex B, edge AB, vertex C, edge AC, edge BC, face interior
    pts = np.array(
        [
            [-1.0, -1.0, 0.0],  # Vertex A
            [2.0, -0.5, 0.0],   # Vertex B
            [0.5, -0.5, 0.0],   # Edge AB
            [-0.5, 2.0, 0.0],   # Vertex C
            [-0.5, 0.5, 0.0],   # Edge AC
            [1.0, 1.0, 0.0],    # Edge BC
            [0.2, 0.2, 0.5],    # Face interior
        ],
        dtype=np.float64,
    )
    tris = np.repeat(tri, len(pts), axis=0)
    closest, dists = proximity._point_to_triangle_closest_batch(pts, tris)
    assert closest.shape == (7, 3)
    assert dists[2] == pytest.approx(0.5, abs=1e-6)
    assert dists[4] == pytest.approx(0.5, abs=1e-6)
    assert dists[6] == pytest.approx(0.5, abs=1e-6)

    box = trimesh.creation.box(extents=(1.0, 1.0, 1.0))

    # Empty query fallback
    c_empty, d_empty, f_empty, in_empty = proximity.query_surface_proximity(box, np.zeros((0, 3)))
    assert len(c_empty) == len(d_empty) == len(f_empty) == len(in_empty) == 0

    # Force SciPy + NumPy fallback path
    monkeypatch.setattr(proximity, "_HAS_RTREE", False)
    query_pts = np.array([[0.0, 0.0, 0.0], [1.5, 0.0, 0.0]], dtype=np.float64)
    closest_fb, dists_fb, _, inside_fb = proximity.query_surface_proximity(box, query_pts, k_candidates=12)
    assert closest_fb.shape == (2, 3)
    assert dists_fb[0] == pytest.approx(0.5, abs=1e-5)
    assert dists_fb[1] == pytest.approx(1.0, abs=1e-5)
    assert bool(inside_fb[0]) is True
    assert bool(inside_fb[1]) is False

    # k_candidates == 1 shape handling
    _, dists_k1, _, _ = proximity.query_surface_proximity(box, query_pts, k_candidates=1)
    assert dists_k1.shape == (2,)


def test_oauth_callback_log_redaction_tc_cov_06():
    """
    Test Case ID: TC-COV-06
    Target: Verify OAuthCallbackRedaction strips query parameters from Google OAuth callback logs.
    Expected: /api/auth/google/callback?code=... is redacted; normal paths are unchanged.
    """
    configure_oauth_access_log_redaction()
    redactor = OAuthCallbackRedaction()

    rec_oauth = logging.LogRecord(
        name="uvicorn.access",
        level=logging.INFO,
        pathname=__file__,
        lineno=1,
        msg='%s - "%s %s HTTP/%s" %s',
        args=("127.0.0.1", "GET", "/api/auth/google/callback?code=secret&state=xyz", "1.1", 302),
        exc_info=None,
    )
    assert redactor.filter(rec_oauth) is True
    assert rec_oauth.args[2] == "/api/auth/google/callback"

    rec_normal = logging.LogRecord(
        name="uvicorn.access",
        level=logging.INFO,
        pathname=__file__,
        lineno=1,
        msg='%s - "%s %s HTTP/%s" %s',
        args=("127.0.0.1", "GET", "/api/v1/products?brand=Coolmate", "1.1", 200),
        exc_info=None,
    )
    assert redactor.filter(rec_normal) is True
    assert rec_normal.args[2] == "/api/v1/products?brand=Coolmate"
