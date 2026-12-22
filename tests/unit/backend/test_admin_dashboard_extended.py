"""Extended tests for backend/api/admin_dashboard.py (TC-ADM-12)."""

from __future__ import annotations

from io import BytesIO
from uuid import uuid4

from PIL import Image
from sqlalchemy import select

from backend.db.models import BodyRecord, ImageTryOnRecord, UserRecord
from tests.unit.backend._commerce_helpers import (
    create_address,
    login_headers,
    make_commerce_client,
    place_cod_order,
    seed_product,
)


def test_admin_dashboard_periods_upload_jobs_and_roles_tc_adm_12(isolated_main_database) -> None:
    """TC-ADM-12: Analytics period switcher, image upload guards/resize, job errors & user role management."""
    client, _ = make_commerce_client()
    with client:
        _, vid = seed_product(client.app)
        admin_hdrs = login_headers(client, "admin@tryon.dev", "Admin@123456")
        user_hdrs = login_headers(client, "user@tryon.dev", "User@123456")
        addr_id = create_address(client, user_hdrs)
        place_cod_order(client, user_hdrs, vid, addr_id)

        for period in ("day", "week", "month", "year"):
            res = client.get(f"/api/v1/admin/analytics?period={period}", headers=admin_hdrs)
            assert res.status_code == 200, res.text
            assert res.json()["data"]["period"] == period
            assert len(res.json()["data"]["commerce"]["period_series"]) >= 5

        assert client.post("/api/v1/admin/products/upload-image", headers=admin_hdrs, files={"file": ("empty.png", b"", "image/png")}).status_code == 400
        assert client.post("/api/v1/admin/products/upload-image", headers=admin_hdrs, files={"file": ("bad.png", b"not-an-image", "image/png")}).status_code == 400
        bmp_buf = BytesIO()
        Image.new("RGB", (32, 32), "blue").save(bmp_buf, format="BMP")
        assert client.post("/api/v1/admin/products/upload-image", headers=admin_hdrs, files={"file": ("img.bmp", bmp_buf.getvalue(), "image/bmp")}).status_code == 415

        for fmt, ext in (("JPEG", "jpg"), ("PNG", "png"), ("WEBP", "webp")):
            buf = BytesIO()
            Image.new("RGB", (1700, 900), (10, 20, 30)).save(buf, format=fmt)
            up = client.post("/api/v1/admin/products/upload-image", headers=admin_hdrs, files={"file": (f"big.{ext}", buf.getvalue(), f"image/{ext}")})
            assert up.status_code == 201 and up.json()["data"]["resized"] is True

        assert client.post("/api/v1/admin/jobs/image_tryon/missing/retry", headers=admin_hdrs).status_code == 404
        assert client.post("/api/v1/admin/jobs/image_tryon/missing/cancel", headers=admin_hdrs).status_code == 404
        body_id, job_id = f"body-cov-{uuid4().hex[:6]}", f"job-cov-{uuid4().hex[:6]}"
        with client.app.state.sessions.begin() as db:
            db.add(BodyRecord(body_id=body_id, kind="mock_analyzed", status="ready", source="mock", method="test", metadata_json={}))
            db.flush()
            db.add(ImageTryOnRecord(job_id=job_id, body_id=body_id, status="completed", request_json={}, result_json={}))
        assert client.post(f"/api/v1/admin/jobs/image_tryon/{job_id}/retry", headers=admin_hdrs).status_code == 409
        assert client.post(f"/api/v1/admin/jobs/image_tryon/{job_id}/cancel", headers=admin_hdrs).status_code == 409

        assert client.post("/api/v1/admin/users", headers=admin_hdrs, json={"email": "weak@tryon.dev", "full_name": "Weak", "password": "123", "role": "user"}).status_code == 422
        assert client.post("/api/v1/admin/users", headers=admin_hdrs, json={"email": "user@tryon.dev", "full_name": "Dup", "password": "Strong@123456", "role": "user"}).status_code == 409

        with client.app.state.sessions() as db:
            admin_id = db.scalar(select(UserRecord.id).where(UserRecord.email == "admin@tryon.dev"))
            user_id = db.scalar(select(UserRecord.id).where(UserRecord.email == "user@tryon.dev"))

        assert client.patch(f"/api/v1/admin/users/{admin_id}/role", headers=admin_hdrs, json={"role": "user"}).status_code == 400
        assert client.patch("/api/v1/admin/users/missing/role", headers=admin_hdrs, json={"role": "admin"}).status_code == 404
        assert client.patch(f"/api/v1/admin/users/{user_id}/role", headers=admin_hdrs, json={"role": "admin"}).status_code == 200
        assert client.patch(f"/api/v1/admin/users/{user_id}/role", headers=admin_hdrs, json={"role": "user"}).status_code == 200
