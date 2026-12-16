"""Unit tests for extended Admin Dashboard APIs (TC-ADM-01..11)."""

from io import BytesIO
from PIL import Image

from backend.db.models import UserRecord


def _promote_admin(client, user_id: str = "phase0-user-a") -> None:
    with client.app.state.sessions.begin() as db:
        db.get(UserRecord, user_id).role = "admin"


def test_admin_dashboard_rbac_tc_adm_01(client):
    """Test Case ID: TC-ADM-01. Non-admin users receive 403 on all new admin endpoints."""
    assert client.get("/api/v1/admin/analytics").status_code == 403
    assert client.get("/api/v1/admin/products").status_code == 403
    assert client.get("/api/v1/admin/jobs").status_code == 403
    assert client.get("/api/v1/admin/users/phase0-user-a/summary").status_code == 403
    assert client.patch("/api/v1/admin/users/phase0-user-a/role", json={"role": "admin"}).status_code == 403


def test_admin_analytics_and_jobs_tc_adm_02(client):
    """Test Case ID: TC-ADM-02. Analytics and 3D/AI jobs monitoring return expected schema."""
    _promote_admin(client)
    res = client.get("/api/v1/admin/analytics?days=14")
    assert res.status_code == 200, res.text
    data = res.json()["data"]
    assert data["days"] == 14
    assert len(data["commerce"]["daily_series"]) == 14
    assert data["catalog"]["total_products"] >= 1
    assert "bodies_total" in data["tryon"]

    for kind in ("image_tryon", "tryon", "body"):
        jobs_res = client.get(f"/api/v1/admin/jobs?kind={kind}")
        assert jobs_res.status_code == 200, jobs_res.text
        assert jobs_res.json()["data"]["kind"] == kind


def test_admin_product_crud_tc_adm_03(client):
    """Test Case ID: TC-ADM-03. Admin can create, update, toggle status, and list products."""
    _promote_admin(client)
    payload = {
        "id": "test-admin-polo",
        "name": "Áo Polo Admin Test",
        "brand": "TestBrand",
        "category": "shirt",
        "gender": "unisex",
        "price": "350000",
        "original_price": "420000",
        "material": "100% Cotton",
        "stretch_factor": 1.15,
        "size_chart": {"M": {"bust": 98.0, "waist": 92.0}},
        "available_sizes": ["M", "L"],
        "colors": [{"name": "Đen", "hex": "#111111"}],
        "image_url": "/images/makehuman/namuhekam_male_polo_shirt.png",
        "asset_3d_id": "namuhekam_male_polo_shirt",
        "fitting_mode": "body_refit",
        "description": "Sản phẩm kiểm thử",
        "is_active": True,
    }
    created = client.post("/api/v1/admin/products", json=payload)
    assert created.status_code == 201, created.text
    assert created.json()["data"]["id"] == "test-admin-polo"

    # Duplicate ID rejected with 409
    assert client.post("/api/v1/admin/products", json=payload).status_code == 409

    # Update product
    update_payload = {k: v for k, v in payload.items() if k != "id"}
    update_payload["name"] = "Áo Polo Admin Updated"
    update_payload["price"] = "380000"
    updated = client.put("/api/v1/admin/products/test-admin-polo", json=update_payload)
    assert updated.status_code == 200, updated.text
    assert updated.json()["data"]["price"] == "380000"

    # Hide product
    toggled = client.patch("/api/v1/admin/products/test-admin-polo/status", json={"is_active": False})
    assert toggled.status_code == 200
    assert toggled.json()["data"]["is_active"] is False

    # Search in admin list returns inactive product
    listed = client.get("/api/v1/admin/products?search=test-admin-polo&is_active=false")
    assert listed.status_code == 200
    assert listed.json()["data"]["total"] == 1


def test_admin_inventory_filters_tc_adm_04(client):
    """Test Case ID: TC-ADM-04. Admin inventory returns total, product_name, and filters low_stock."""
    _promote_admin(client)
    res = client.get("/api/v1/admin/inventory?low_stock=true&page_size=10")
    assert res.status_code == 200, res.text
    data = res.json()["data"]
    assert "total" in data
    assert isinstance(data["items"], list)
    if data["items"]:
        assert "product_name" in data["items"][0]
        assert data["items"][0]["stock_quantity"] <= 5


def test_admin_user_summary_and_role_guards_tc_adm_05(client):
    """Test Case ID: TC-ADM-05. Admin views user summary and cannot self-demote."""
    _promote_admin(client)
    summary = client.get("/api/v1/admin/users/phase0-user-a/summary")
    assert summary.status_code == 200, summary.text
    assert summary.json()["data"]["role"] == "admin"

    # Cannot self-demote
    self_demote = client.patch("/api/v1/admin/users/phase0-user-a/role", json={"role": "user"})
    assert self_demote.status_code == 400
    assert self_demote.json()["error"]["code"] == "SELF_DEMOTION_FORBIDDEN"


def test_admin_upload_product_image_tc_adm_06(client, png_bytes):
    """Test Case ID: TC-ADM-06. Admin uploads valid PNG image and serves it; rejects non-image."""
    _promote_admin(client)
    bad = client.post(
        "/api/v1/admin/products/upload-image",
        files={"file": ("evil.txt", b"not-an-image", "text/plain")},
    )
    assert bad.status_code == 400

    ok = client.post(
        "/api/v1/admin/products/upload-image",
        files={"file": ("shirt.png", png_bytes, "image/png")},
    )
    assert ok.status_code == 201, ok.text
    url = ok.json()["data"]["image_url"]
    assert url.startswith("/api/v1/products/images/")
    fetched = client.get(url)
    assert fetched.status_code == 200
    assert fetched.content == png_bytes


def test_admin_storage_and_job_ops_tc_adm_07(client):
    """Test Case ID: TC-ADM-07. Storage summary returns MB metrics; image_tryon job retry/cancel work."""
    from backend.db.models import BodyRecord, ImageTryOnRecord

    _promote_admin(client)
    storage = client.get("/api/v1/admin/storage")
    assert storage.status_code == 200, storage.text
    assert "total_mb" in storage.json()["data"]

    with client.app.state.sessions.begin() as db:
        db.add(BodyRecord(body_id="body-ops-1", kind="mpfb", status="ready", source="mpfb", method="mpfb"))
        db.add(
            ImageTryOnRecord(
                job_id="imgjob-ops-1",
                body_id="body-ops-1",
                status="failed",
                request_json={"garment_type": "top"},
                error_json={"code": "BLENDER_ERROR"},
                attempt_count=1,
            )
        )

    retried = client.post("/api/v1/admin/jobs/image_tryon/imgjob-ops-1/retry")
    assert retried.status_code == 200, retried.text
    assert retried.json()["data"]["status"] == "pending"

    cancelled = client.post("/api/v1/admin/jobs/image_tryon/imgjob-ops-1/cancel")
    assert cancelled.status_code == 200, cancelled.text
    assert cancelled.json()["data"]["status"] == "failed"


def test_admin_create_user_tc_adm_08(client):
    """Test Case ID: TC-ADM-08. Admin creates verified user/admin, rejects weak password and duplicates."""
    _promote_admin(client)
    weak = client.post(
        "/api/v1/admin/users",
        json={"full_name": "Weak", "email": "weak@tryon.dev", "password": "password123", "role": "user"},
    )
    assert weak.status_code == 422

    created = client.post(
        "/api/v1/admin/users",
        json={
            "full_name": "Staff Admin",
            "email": "staff@tryon.dev",
            "password": "Staff@2026!",
            "role": "admin",
            "is_verified": True,
        },
    )
    assert created.status_code == 201, created.text
    assert created.json()["data"]["role"] == "admin"

    dup = client.post(
        "/api/v1/admin/users",
        json={
            "full_name": "Staff Dup",
            "email": "staff@tryon.dev",
            "password": "Staff@2026!",
            "role": "user",
        },
    )
    assert dup.status_code == 409


def test_admin_analytics_action_center_and_size_insights_tc_adm_09(client):
    """Test Case ID: TC-ADM-09. Analytics includes action_center, size_distribution, and products_with_3d."""
    _promote_admin(client)
    res = client.get("/api/v1/admin/analytics?days=14")
    assert res.status_code == 200, res.text
    data = res.json()["data"]

    assert isinstance(data["commerce"].get("size_distribution"), list)
    assert isinstance(data["catalog"].get("products_with_3d"), int)
    assert data["catalog"]["products_with_3d"] >= 0

    action_center = data.get("action_center")
    assert isinstance(action_center, dict)
    for key in (
        "pending_orders",
        "pending_returns",
        "low_or_out_stock_variants",
        "locked_users",
        "reconciliation_refunds",
    ):
        assert isinstance(action_center.get(key), int)
        assert action_center[key] >= 0


def test_admin_upload_image_resize_and_dimension_guard_tc_adm_10(client):
    """Test Case ID: TC-ADM-10. Upload auto-resizes >1600px images and rejects >25M pixel bombs."""
    _promote_admin(client)

    # 2000x1000 image should be auto-resized to max 1600px side
    buf_large = BytesIO()
    Image.new("RGB", (2000, 1000), (40, 120, 200)).save(buf_large, format="PNG")
    res_resized = client.post(
        "/api/v1/admin/products/upload-image",
        files={"file": ("wide.png", buf_large.getvalue(), "image/png")},
    )
    assert res_resized.status_code == 201, res_resized.text
    payload = res_resized.json()["data"]
    assert payload["resized"] is True
    assert payload["width"] == 1600
    assert payload["height"] == 800

    fetched = client.get(payload["image_url"])
    assert fetched.status_code == 200
    with Image.open(BytesIO(fetched.content)) as saved_img:
        assert saved_img.size == (1600, 800)

    # 5100x5100 grayscale PNG (~26M pixels > 25M limit, small byte size) must return 422
    buf_bomb = BytesIO()
    Image.new("L", (5100, 5100), 128).save(buf_bomb, format="PNG")
    res_bomb = client.post(
        "/api/v1/admin/products/upload-image",
        files={"file": ("huge_5k.png", buf_bomb.getvalue(), "image/png")},
    )
    assert res_bomb.status_code == 422, res_bomb.text
    assert res_bomb.json()["error"]["code"] == "IMAGE_TOO_LARGE_DIMENSIONS"


def test_admin_bulk_adjust_inventory_atomic_tc_adm_11(client):
    """Test Case ID: TC-ADM-11. Bulk inventory adjust updates atomically and rolls back on conflict."""
    # Non-admin receives 403
    denied = client.post(
        "/api/v1/admin/inventory/bulk-adjust",
        json={"variant_ids": ["dummy"], "quantity": 5, "reason": "Test RBAC"},
    )
    assert denied.status_code == 403

    _promote_admin(client)

    # Create two isolated test variants
    v1 = client.post(
        "/api/v1/admin/products/coolmate-compact-tee/variants",
        json={"sku": "BULK-ADM-11-S", "size": "S", "color": "Trắng Basic"},
    )
    v2 = client.post(
        "/api/v1/admin/products/coolmate-compact-tee/variants",
        json={"sku": "BULK-ADM-11-L", "size": "L", "color": "Trắng Basic"},
    )
    assert v1.status_code == 201, v1.text
    assert v2.status_code == 201, v2.text
    id1 = v1.json()["data"]["id"]
    id2 = v2.json()["data"]["id"]

    # Bulk restock +7
    ok = client.post(
        "/api/v1/admin/inventory/bulk-adjust",
        json={"variant_ids": [id1, id2], "quantity": 7, "reason": "Nhập lô hàng mới"},
    )
    assert ok.status_code == 200, ok.text
    body = ok.json()["data"]
    assert body["updated_count"] == 2
    assert {item["stock_quantity"] for item in body["items"]} == {7}

    # Bulk deduct -10 exceeds stock 7 -> 409 and both remain 7 (atomic rollback)
    conflict = client.post(
        "/api/v1/admin/inventory/bulk-adjust",
        json={"variant_ids": [id1, id2], "quantity": -10, "reason": "Xuất lỗi"},
    )
    assert conflict.status_code == 409, conflict.text
    assert conflict.json()["error"]["code"] == "INVENTORY_CONFLICT"

    check = client.get("/api/v1/admin/inventory?search=BULK-ADM-11&page_size=10")
    assert check.status_code == 200
    stocks = {item["sku"]: item["stock_quantity"] for item in check.json()["data"]["items"]}
    assert stocks["BULK-ADM-11-S"] == 7
    assert stocks["BULK-ADM-11-L"] == 7
