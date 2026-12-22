"""Integration tests for backend/api/reviews.py (TC-REV-01..02)."""

from __future__ import annotations

from sqlalchemy import select

from backend.db.models import UserRecord
from tests.unit.backend._commerce_helpers import (
    create_address,
    deliver_order,
    login_headers,
    make_commerce_client,
    place_cod_order,
    seed_product,
)


def test_reviews_lifecycle_public_filter_and_admin_moderation_tc_rev_01(isolated_main_database) -> None:
    """TC-REV-01: Create/update review, public star filter, my reviews, admin filters, hide & delete."""
    client, _ = make_commerce_client()
    with client:
        pid1, vid1 = seed_product(client.app, name="Áo Thun Review")
        pid2, _ = seed_product(client.app, name="Sản phẩm không mua")
        admin_hdrs = login_headers(client, "admin@tryon.dev", "Admin@123456")
        user_hdrs = login_headers(client, "user@tryon.dev", "User@123456")
        addr_id = create_address(client, user_hdrs)

        order = place_cod_order(client, user_hdrs, vid1, addr_id)
        oid = order["id"]

        assert client.post("/api/v1/reviews", headers=user_hdrs, json={"order_id": "missing", "product_id": pid1, "rating": 5}).status_code == 404
        assert client.post("/api/v1/reviews", headers=user_hdrs, json={"order_id": oid, "product_id": pid1, "rating": 5}).status_code == 409

        deliver_order(client, admin_hdrs, oid)

        assert client.post("/api/v1/reviews", headers=user_hdrs, json={"order_id": oid, "product_id": pid2, "rating": 4}).status_code == 404

        r1 = client.post("/api/v1/reviews", headers=user_hdrs, json={"order_id": oid, "product_id": pid1, "rating": 4, "comment": "Ổn"})
        assert r1.status_code == 201
        rev_id = r1.json()["data"]["id"]

        r2 = client.post("/api/v1/reviews", headers=user_hdrs, json={"order_id": oid, "product_id": pid1, "rating": 5, "comment": "Vải rất đẹp!"})
        assert r2.status_code == 201 and r2.json()["data"]["id"] == rev_id and r2.json()["data"]["rating"] == 5

        pub_rev = client.get(f"/api/v1/products/{pid1}/reviews?rating=5&page=1&page_size=5").json()["data"]
        assert pub_rev["total_reviews"] == 1 and pub_rev["average_rating"] == 5.0

        my_rev = client.get("/api/v1/reviews/me", headers=user_hdrs).json()["data"]
        assert my_rev["total"] == 1

        with client.app.state.sessions() as db:
            uid = db.scalar(select(UserRecord.id).where(UserRecord.email == "user@tryon.dev"))
        adm_list = client.get(
            f"/api/v1/admin/reviews?search=Vải rất đẹp&rating=5&product_id={pid1}&user_id={uid}",
            headers=admin_hdrs,
        )
        assert adm_list.status_code == 200 and adm_list.json()["data"]["total"] == 1

        assert client.patch(f"/api/v1/admin/reviews/{rev_id}", headers=admin_hdrs, json={"is_hidden": True}).status_code == 200
        assert client.get(f"/api/v1/products/{pid1}/reviews").json()["data"]["total_reviews"] == 0

        assert client.patch("/api/v1/admin/reviews/missing", headers=admin_hdrs, json={"is_hidden": True}).status_code == 404
        assert client.delete("/api/v1/admin/reviews/missing", headers=admin_hdrs).status_code == 404
        assert client.delete(f"/api/v1/admin/reviews/{rev_id}", headers=admin_hdrs).status_code == 200
