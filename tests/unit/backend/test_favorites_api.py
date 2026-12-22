"""Integration tests for backend/api/favorites.py (TC-FAV-01..02)."""

from __future__ import annotations

from tests.unit.backend._commerce_helpers import login_headers, make_commerce_client, seed_product


def test_favorites_auth_and_toggle_tc_fav_01(isolated_main_database) -> None:
    """TC-FAV-01: Unauthenticated 401, empty DB start (no mock), toggle ON/OFF."""
    client, _ = make_commerce_client()
    with client:
        assert client.get("/api/v1/favorites").status_code == 401
        pid, _ = seed_product(client.app)
        hdrs = login_headers(client, "user@tryon.dev", "User@123456")

        r0 = client.get("/api/v1/favorites", headers=hdrs)
        assert r0.status_code == 200
        assert r0.json()["data"]["count"] == 0
        assert r0.json()["data"]["product_ids"] == []

        r1 = client.post(f"/api/v1/favorites/{pid}/toggle", headers=hdrs)
        assert r1.status_code == 200 and r1.json()["data"]["is_favorite"] is True and r1.json()["data"]["count"] == 1

        r2 = client.post(f"/api/v1/favorites/{pid}/toggle", headers=hdrs)
        assert r2.status_code == 200 and r2.json()["data"]["is_favorite"] is False and r2.json()["data"]["count"] == 0


def test_favorites_add_delete_and_not_found_tc_fav_02(isolated_main_database) -> None:
    """TC-FAV-02: Explicit POST add (idempotent), DELETE remove, and 404 unknown product."""
    client, _ = make_commerce_client()
    with client:
        pid, _ = seed_product(client.app)
        hdrs = login_headers(client, "user@tryon.dev", "User@123456")

        assert client.post("/api/v1/favorites/nonexistent-prod", headers=hdrs).status_code == 404
        assert client.post("/api/v1/favorites/nonexistent-prod/toggle", headers=hdrs).status_code == 404

        r1 = client.post(f"/api/v1/favorites/{pid}", headers=hdrs)
        assert r1.status_code == 200 and r1.json()["data"]["count"] == 1
        r2 = client.post(f"/api/v1/favorites/{pid}", headers=hdrs)
        assert r2.status_code == 200 and r2.json()["data"]["count"] == 1

        r3 = client.delete(f"/api/v1/favorites/{pid}", headers=hdrs)
        assert r3.status_code == 200 and r3.json()["data"]["is_favorite"] is False and r3.json()["data"]["count"] == 0
