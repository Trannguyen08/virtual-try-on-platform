"""TC-P0: reproducible security and migration acceptance checks."""
import asyncio
import socket
import threading
from dataclasses import replace
from io import BytesIO
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from starlette.requests import Request
from sqlalchemy import inspect
from alembic import command
from alembic.config import Config
from backend.core.config import Settings, DEV_JWT_SECRET
from backend.core.errors import AppException
from backend.core.rate_limit import RateLimiter, extract_client_ip
from backend.db.models import Base, ProductRecord
from backend.db.seed_products import seed_products
from backend.db.session import make_engine
from backend.main import create_app
from backend.garment3d.settings import Garment3DSettings
from backend.services.gpu_guard import GpuLease, run_guarded
from tests.phase0_helpers import migrate, authenticate, grant


@pytest.fixture
def secured(tmp_path):
    settings = Settings(database_url=f"sqlite:///{tmp_path / 'main.db'}", managed_asset_dir=tmp_path / "assets", gpu_lock_dir=tmp_path / "locks")
    migrate(settings.database_url)
    garment = replace(Garment3DSettings.from_environment(), provider="mock", output_dir=tmp_path / "garments", sqlite_path=tmp_path / "garments.db", poll_cache_seconds=0)
    with TestClient(create_app(settings, garment3d_settings=garment)) as client:
        yield client


@pytest.mark.parametrize("env,secret,valid", [("development", DEV_JWT_SECRET, True), ("production", "", False), ("production", DEV_JWT_SECRET, False), ("production", "test-generated-secret-32-characters-long", True)])
def test_jwt_fail_fast_tc_p0_04(env, secret, valid):
    """Test Case ID: TC-P0-04. Production rejects absent/default secrets."""
    if valid:
        assert Settings(app_env=env, jwt_secret_key=secret, cookie_secure=(env == 'production'))
    else:
        with pytest.raises(ValueError):
            Settings(app_env=env, jwt_secret_key=secret, cookie_secure=(env == 'production'))


def test_proxy_and_expiry_tc_p0_05():
    """Test Case ID: TC-P0-05. Only trusted proxy chains affect client IP; old keys expire."""
    def request(peer, header, networks=()):
        return Request({"type": "http", "client": (peer, 80), "headers": [(b"x-forwarded-for", header.encode())], "app": SimpleNamespace(state=SimpleNamespace(settings=Settings(trusted_proxy_cidrs=networks)))})
    assert extract_client_ip(request("1.2.3.4", "9.9.9.9")) == "1.2.3.4"
    assert extract_client_ip(request("127.0.0.1", "8.8.8.8, 10.0.0.1", ("127.0.0.1/32",))) == "10.0.0.1"
    assert extract_client_ip(request("127.0.0.1", "8.8.8.8", ("127.0.0.1/32",))) == "8.8.8.8"
    limiter = RateLimiter()
    assert limiter.check("test", "a", max_requests=1, window_seconds=2, now=0)[0]
    assert not limiter.check("test", "a", max_requests=1, window_seconds=2, now=1)[0]
    limiter.check("test", "b", max_requests=1, window_seconds=2, now=3)
    assert ("test", "a", "") not in limiter._buckets


@pytest.mark.parametrize("slug", ["../", "/etc/passwd", "C:\\Windows", "http://127.0.0.1", "https://evil.example"])
def test_sprite_rejects_input_tc_p0_01(secured, slug):
    """Test Case ID: TC-P0-01. Slugs cannot choose filesystem paths or URLs."""
    assert secured.get("/api/ai/shimeji-sprite", params={"slug": slug}).status_code == 400


def test_sprite_dns_and_timeout_tc_p0_01(monkeypatch):
    """Test Case ID: TC-P0-01. Block private DNS and sanitize remote failures."""
    from ai.api import sprites
    with pytest.raises(ValueError):
        sprites.fetch_remote("localhost", "/")
    monkeypatch.setattr(socket, "getaddrinfo", lambda *a, **kw: [(2, 1, 6, "", ("127.0.0.1", 443))])
    with pytest.raises(ValueError):
        sprites.fetch_remote("sprites.shimejis.xyz", "/")
    monkeypatch.setattr(sprites, "fetch_remote", lambda *a: (_ for _ in ()).throw(TimeoutError("private-path")))
    with pytest.raises(Exception) as error:
        asyncio.run(sprites.sprite("naruto", 64))
    assert "private-path" not in str(error.value)


def test_private_routes_tc_p0_03(secured):
    """Test Case ID: TC-P0-03. Anonymous and other users cannot read or mutate resources."""
    body_id = "a" * 32
    assert secured.get(f"/api/body-builder/bodies/{body_id}").status_code == 401
    assert secured.post("/api/ar-vton/tryon", files={"person_image": ("a.png", b"bad")}).status_code == 401
    authenticate(secured)
    grant(secured, "body", body_id)
    # Ownership succeeds, then the resource-specific existence check applies.
    assert secured.get(f"/api/body-builder/bodies/{body_id}").json()["error"]["code"] != "RESOURCE_NOT_FOUND"
    authenticate(secured, "phase0-user-b")
    assert secured.get(f"/api/body-builder/bodies/{body_id}").json()["error"]["code"] == "RESOURCE_NOT_FOUND"
    assert secured.put(f"/api/body-builder/bodies/{body_id}", json={}).status_code == 404
    assert secured.get(f"/api/assets/body-{body_id}.glb").status_code == 404
    assert secured.get("/api/tryon/image-jobs/other-job").status_code == 404
    assert secured.get("/garment3d/generations/other-generation").status_code == 404


def test_gpu_validation_and_limit_tc_p0_02(secured, monkeypatch):
    """Test Case ID: TC-P0-02. Validate bytes independently of MIME; rate limit inference."""
    authenticate(secured)
    assert secured.post("/api/ar-vton/tryon", files={"person_image": ("a.png", b"bad", "image/png")}).status_code == 400
    assert secured.post("/api/ar-vton/tryon", files={"person_image": ("a.png", b"x" * (5 * 1024 * 1024 + 1))}).status_code == 413
    buffer = BytesIO()
    Image.new("RGB", (2, 2)).save(buffer, format="PNG")
    from backend.services.ar_vton_service import ar_vton_service
    monkeypatch.setattr(ar_vton_service, "run_tryon_sync", lambda **kw: {"ok": True})
    assert secured.post("/api/ar-vton/tryon", files={"person_image": ("a.txt", buffer.getvalue(), "text/plain")}).status_code == 200
    assert secured.post("/api/ar-vton/tryon", files={"person_image": ("a.png", buffer.getvalue())}).status_code == 429


def test_gpu_timeout_holds_lease_tc_p0_02(tmp_path):
    """Test Case ID: TC-P0-02. Timed-out inference cannot overlap a new request."""
    async def scenario():
        event = threading.Event()
        settings = Settings(gpu_lock_dir=tmp_path, gpu_timeout_seconds=1)
        try:
            with pytest.raises(AppException) as error:
                await run_guarded(settings, lambda: event.wait(5))
            assert error.value.status_code == 504
            with pytest.raises(AppException):
                GpuLease(tmp_path).acquire()
        finally:
            event.set()
            await asyncio.sleep(.1)
        GpuLease(tmp_path).acquire().release()
    asyncio.run(scenario())


def test_seed_preserves_admin_tc_p0_09(tmp_path):
    """Test Case ID: TC-P0-09. Repeat seed preserves edits, hidden state and custom products."""
    from backend.db.session import make_session_factory
    from backend.db.seed_products import SEED_PRODUCTS_CATALOG
    url = f"sqlite:///{tmp_path / 'seed.db'}"
    migrate(url)
    engine = make_engine(url)
    with make_session_factory(engine)() as session:
        assert seed_products(session)["inserted"] == len(SEED_PRODUCTS_CATALOG)
        assert seed_products(session)["inserted"] == 0
        row = session.query(ProductRecord).first()
        row.price = 123
        row.name = "Admin edit"
        row.is_active = False
        custom = dict(SEED_PRODUCTS_CATALOG[0], id="admin-custom-product", name="Admin custom")
        session.add(ProductRecord(**custom, is_active=False))
        session.commit()
        assert seed_products(session)["inserted"] == 0
        session.refresh(row)
        assert (row.price, row.name, row.is_active) == (123, "Admin edit", False)
        assert session.get(ProductRecord, "admin-custom-product").name == "Admin custom"
        assert session.get(ProductRecord, "admin-custom-product").is_active is False
        assert session.query(ProductRecord).count() == len(SEED_PRODUCTS_CATALOG) + 1
    engine.dispose()


def test_evaluate_fit_unique_tc_p0_06(secured):
    """Test Case ID: TC-P0-06. One route per prefix and a valid evaluation response."""
    from ai.api.router import router
    routes = [r for r in router.routes if getattr(r, "path", None) == "/ai/evaluate-fit"]
    assert len(routes) == 1
    response = secured.post("/api/ai/evaluate-fit", json={"body_measurements": {"bust": 90, "waist": 70, "shoulder": 40}, "garment_specs": {"bust": 98, "waist": 80, "shoulder": 42}, "garment_category": "shirt"})
    assert response.status_code == 200, response.text


def test_owned_body_asset_and_job_tc_p0_03(secured, png_bytes):
    """Test Case ID: TC-P0-03. Owner reads real private GLB/job, other user and legacy owner cannot."""
    from pathlib import Path
    authenticate(secured)
    body_id = "b" * 32
    storage = secured.app.state.storage
    mesh = storage.settings.managed_asset_dir / "bodies" / f"{body_id}.glb"
    mesh.parent.mkdir(parents=True)
    mesh.write_bytes(Path("backend/fixtures/assets/mock-body.glb").read_bytes())
    storage.register_mpfb_body(body_id, mesh, metadata={"mesh_unit": "m", "up_axis": "Y", "forward_axis": "+Z"})
    grant(secured, "body", body_id)
    asset_url = f"/api/assets/body-{body_id}.glb"
    assert secured.get(asset_url).content[:4] == b"glTF"
    authorization = secured.headers.pop("Authorization")
    secured.cookies.set("vfit_asset_access", authorization.split(" ", 1)[1])
    assert secured.get(asset_url).status_code == 200
    # Asset cookie cannot authenticate API mutations or personal JSON reads.
    assert secured.get(f"/api/body-builder/bodies/{body_id}").status_code == 401
    secured.headers["Authorization"] = authorization
    assert secured.get(f"/api/body-builder/bodies/{body_id}").status_code == 200
    created = secured.post("/api/tryon/image-jobs", data={"body_id": body_id}, files={"front": ("front.png", png_bytes, "image/png")})
    assert created.status_code == 202, created.text
    url = "/api/tryon/image-jobs/" + created.json()["data"]["job_id"]
    assert secured.get(url).status_code == 200
    authenticate(secured, "phase0-user-b")
    assert secured.get(url).status_code == 404
    assert secured.get(asset_url).status_code == 404
    assert secured.post("/api/tryon/image-jobs", data={"body_id": body_id}, files={"front": ("front.png", png_bytes)}).status_code == 404
    with secured.app.state.sessions.begin() as session:
        from backend.db.models import ResourceOwnerRecord
        session.delete(session.get(ResourceOwnerRecord, ("body", body_id)))
    authenticate(secured)
    assert secured.get(asset_url).status_code == 404


def test_blender_recovery_url_tc_p0_06(secured, tmp_path, monkeypatch):
    """Test Case ID: TC-P0-06. Recovered disk job requires native sidecar and points to authenticated endpoint."""
    from backend.services import blender_body
    monkeypatch.setattr(blender_body, "OUTPUT", tmp_path)
    body_id = "c" * 32
    content = b"glTF" + b"0" * 100
    (tmp_path / f"{body_id}.glb").write_bytes(content)
    authenticate(secured)
    grant(secured, "blender_job", body_id)
    assert secured.get(f"/api/body-builder/jobs/{body_id}").status_code == 404
    (tmp_path / f"{body_id}.blend").write_bytes(b"BLENDER-v300")
    result = secured.get(f"/api/body-builder/jobs/{body_id}").json()["data"]
    assert result["asset_url"] == f"/api/body-builder/assets/{body_id}.glb"
    assert secured.get(result["asset_url"]).content == content


def test_gpu_error_and_dimensions_tc_p0_02(secured, monkeypatch):
    """Test Case ID: TC-P0-02. GPU OOM is sanitized and dimensions are rejected before inference."""
    from backend.services.ar_vton_service import ar_vton_service
    authenticate(secured)
    def fail(**kw):
        raise RuntimeError("CUDA out of memory at secret-local-path")
    monkeypatch.setattr(ar_vton_service, "run_tryon_sync", fail)
    buffer = BytesIO()
    Image.new("RGB", (2, 2)).save(buffer, format="PNG")
    response = secured.post("/api/ar-vton/tryon", files={"person_image": ("a.png", buffer.getvalue())})
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "GPU_OUT_OF_MEMORY"
    assert "secret-local-path" not in response.text
    buffer = BytesIO()
    Image.new("RGB", (8193, 1)).save(buffer, format="PNG")
    assert secured.post("/api/ar-vton/tryon", files={"person_image": ("a.png", buffer.getvalue())}).status_code == 413


def test_gpu_process_lock_tc_p0_02(tmp_path):
    """Test Case ID: TC-P0-02. Independent processes cannot enter the GPU simultaneously."""
    import subprocess
    import sys
    lease = GpuLease(tmp_path).acquire()
    try:
        result = subprocess.run([sys.executable, "-c", "from pathlib import Path; from backend.services.gpu_guard import GpuLease; import sys; GpuLease(Path(sys.argv[1])).acquire()", str(tmp_path)], capture_output=True, timeout=20)
        assert result.returncode != 0
        assert b"GPU is unavailable or busy" in result.stderr
    finally:
        lease.release()


def test_sprite_redirect_tc_p0_01(monkeypatch):
    """Test Case ID: TC-P0-01. Reject redirects instead of following a private Location."""
    from ai.api import sprites
    monkeypatch.setattr(socket, "getaddrinfo", lambda *a, **kw: [(2, 1, 6, "", ("8.8.8.8", 443))])
    class Connection:
        _context = SimpleNamespace(wrap_socket=lambda raw, **kw: raw)
        def __init__(self, *a, **kw): pass
        def request(self, *a, **kw): pass
        def getresponse(self): return SimpleNamespace(status=302)
        def close(self): pass
    monkeypatch.setattr(sprites.http.client, "HTTPSConnection", Connection)
    monkeypatch.setattr(socket, "create_connection", lambda *a, **kw: object())
    with pytest.raises(ValueError, match="Remote response refused"):
        sprites.fetch_remote("sprites.shimejis.xyz", "/directory/naruto/img/shime1.png")


def test_sprite_local_tc_p0_01(secured):
    """Test Case ID: TC-P0-01. A valid bundled mascot still loads."""
    response = secured.get("/api/ai/shimeji-sprite", params={"slug": "goku", "frame": 1})
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("image/")
