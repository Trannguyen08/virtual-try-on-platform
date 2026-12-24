"""Opt-in Blender/MPFB staging probe; never uses the application database."""
import argparse
import hashlib
import json
import time
from pathlib import Path
import httpx
import trimesh
from sqlalchemy.engine import make_url
from backend.core.config import Settings
from backend.core.security import create_access_token
from backend.db.models import UserRecord
from backend.db.session import make_engine, make_session_factory
from garment.reconstruction.validation import GlbValidator


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--recover", action="store_true")
    args = parser.parse_args()
    root = Path("tmp/phase01-staging")
    settings = Settings()
    url = make_url(settings.database_url).set(database="phase01_staging")
    engine = make_engine(url.render_as_string(hide_password=False))
    with make_session_factory(engine).begin() as session:
        for identifier in ("phase01-a", "phase01-b"):
            if not session.get(UserRecord, identifier):
                session.add(UserRecord(id=identifier, email=f"{identifier}@example.com", full_name="Staging Synthetic", is_verified=True))
    token, _, _ = create_access_token("phase01-a", "user", settings)
    other, _, _ = create_access_token("phase01-b", "user", settings)
    with httpx.Client(base_url="http://localhost:8011", headers={"Authorization": f"Bearer {token}"}, timeout=15) as client:
        if args.recover:
            state = json.loads((root / "blender-result.json").read_text())
            job = client.get(f"/api/body-builder/jobs/{state['job_id']}")
            assert job.status_code == 200, job.text
            mesh = client.get(job.json()["data"]["asset_url"])
            assert mesh.status_code == 200
            assert hashlib.sha256(mesh.content).hexdigest() == state["sha256"]
            state["restart_recovery"] = "PASS"
        else:
            response = client.post("/api/body-builder/generate", json={"height_cm": 170, "weight_kg": 65, "age": 25, "gender": "neutral"})
            assert response.status_code == 202, response.text
            identifier = response.json()["data"]["job_id"]
            deadline = time.monotonic() + 210
            while time.monotonic() < deadline:
                job = client.get(f"/api/body-builder/jobs/{identifier}").json()["data"]
                if job["status"] in {"completed", "failed"}:
                    break
                time.sleep(1)
            state = {"job_id": identifier, "status": job["status"], "method": job["method"]}
            if job["status"] == "completed":
                assert job["source"] == "module"
                downloaded = client.get(job["asset_url"])
                assert downloaded.status_code == 200
                path = root / "downloaded-body.glb"
                path.write_bytes(downloaded.content)
                validated = GlbValidator(max_file_bytes=100 * 1024 * 1024).validate(path)
                assert validated.triangle_count > 100
                scene = trimesh.load(path, force="scene")
                height_m = float(scene.extents[1])
                assert abs(height_m - 1.70) <= .005, f"Exported height {height_m} differs from 1.70 m"
                state.update(sha256=hashlib.sha256(downloaded.content).hexdigest(), bytes=len(downloaded.content), triangles=validated.triangle_count)
                state.update(requested_height_cm=170, exported_height_m=height_m, height_validation="PASS (<=0.5 cm)")
                with httpx.Client(base_url="http://localhost:8011", timeout=10) as anonymous:
                    assert anonymous.get(job["asset_url"]).status_code == 401
                assert client.get(job["asset_url"], headers={"Authorization": f"Bearer {other}"}).status_code == 404
                assert client.get(f"/api/body-builder/bodies/{identifier}", headers={"Authorization": f"Bearer {other}"}).status_code == 404
                state["auth_ownership"] = "PASS"
            else:
                state["blocker"] = job["error"]
        (root / "blender-result.json").write_text(json.dumps(state, indent=2), encoding="utf-8")
        print(json.dumps(state))
    engine.dispose()


if __name__ == "__main__":
    main()
