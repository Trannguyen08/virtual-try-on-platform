"""Isolated Blender jobs for manually configured body meshes.

These meshes are visualizations. They do not produce measured dimensions or fit scores.
"""

import hashlib
import json
import logging
import os
import re
import shutil
import subprocess
from pathlib import Path
from threading import RLock
from uuid import uuid4

from backend.core.errors import AppException
from backend.services.storage import StorageService
from garment.reconstruction.validation import GlbValidator
from garment.mpfb.catalog import GarmentConfigError, load_catalog, resolve_assets, validate_choice, resolve_catalog_entry

logger = logging.getLogger(__name__)
SCRIPT = Path(__file__).resolve().parents[2] / "body" / "estimation" / "blender_body.py"
OUTPUT = Path(__file__).resolve().parents[2] / "data" / "outputs" / "blender_body"


def blender_script_error(stdout: str, stderr: str) -> str:
    """Extract Python exception summaries without logging user parameters/paths."""
    errors = []
    for line in (stdout + "\n" + stderr).splitlines():
        line = line.strip()
        if re.match(r"^[\w.]*(?:Error|Exception):", line):
            line = re.sub(r"[A-Za-z]:[/\\][^\r\n]*", "<local-path>", line)
            line = re.sub(r"(?<!\w)/(?:[^\s/]+/)+[^\s]*", "<local-path>", line)
            errors.append(line[:1000])
    return " | ".join(errors[-3:]) or "No Python exception summary captured"


def find_blender_executable() -> str:
    """Resolve Blender from explicit configuration, PATH, then common Windows installs."""
    configured = os.getenv("BLENDER_PATH", "").strip().strip('"')
    if configured:
        if Path(configured).is_file():
            return configured
        executable = shutil.which(configured)
        if executable:
            return executable
        raise FileNotFoundError("Configured BLENDER_PATH is unavailable")

    executable = shutil.which("blender")
    if executable:
        return executable

    if os.name == "nt":
        for drive in ("C", "D", "E"):
            candidate = Path(f"{drive}:/Blender/blender.exe")
            if candidate.is_file():
                return str(candidate)
        program_files = os.getenv("ProgramFiles", "C:/Program Files")
        install_root = Path(program_files) / "Blender Foundation"
        for candidate in sorted(install_root.glob("Blender */blender.exe"), reverse=True):
            if candidate.is_file():
                return str(candidate)

    raise FileNotFoundError("Blender executable is unavailable")


class BlenderBodyJobs:
    def __init__(self, storage: StorageService | None = None) -> None:
        self._jobs: dict[str, dict] = {}
        self._refit_cache: dict[str, str] = {}
        self._lock = RLock()
        self.storage = storage
        self._load_refit_cache()

    @staticmethod
    def _cache_index_path() -> Path:
        return OUTPUT / ".refit_cache.json"

    def _load_refit_cache(self) -> None:
        path = self._cache_index_path()
        if not path.is_file():
            return
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                self._refit_cache = {
                    str(k): str(v) for k, v in data.items()
                    if isinstance(k, str) and isinstance(v, str) and re.fullmatch(r"[a-f0-9]{32}", v)
                }
        except (OSError, ValueError):
            self._refit_cache = {}

    def _save_refit_cache(self) -> None:
        try:
            OUTPUT.mkdir(parents=True, exist_ok=True)
            tmp = self._cache_index_path().with_suffix(".json.tmp")
            tmp.write_text(json.dumps(self._refit_cache, sort_keys=True), encoding="utf-8")
            os.replace(tmp, self._cache_index_path())
        except OSError:
            logger.debug("Could not persist refit cache index")

    @staticmethod
    def _refit_cache_key(source_id: str | None, parameters: dict) -> str | None:
        if not source_id:
            return None
        native_scene = OUTPUT / f"{source_id}.blend"
        try:
            stat = native_scene.stat()
            body_sig = f"{stat.st_size}:{stat.st_mtime_ns}"
        except OSError:
            body_sig = "no_blend"
        geom = parameters.get("geometry_spec") or {}
        under = parameters.get("underlayer") or {}
        sec_under = parameters.get("secondary_underlayer") or {}
        payload = {
            "v": 2,
            "source_id": source_id,
            "body_sig": body_sig,
            "garment_id": parameters.get("garment_id"),
            "category": parameters.get("category"),
            "color_hex": parameters.get("color_hex"),
            "product_id": parameters.get("product_id"),
            "source_key": geom.get("source_key"),
            "size": None if geom.get("collection_product") else parameters.get("size"),
            "underlayer": {
                "product_id": under.get("product_id"),
                "source_key": (under.get("geometry_spec") or {}).get("source_key"),
            } if under else None,
            "secondary_underlayer": {
                "product_id": sec_under.get("product_id"),
                "source_key": (sec_under.get("geometry_spec") or {}).get("source_key"),
            } if sec_under else None,
        }
        return hashlib.sha256(json.dumps(payload, sort_keys=True).encode("utf-8")).hexdigest()

    def _lookup_cached_clothing(self, cache_key: str | None, source_id: str | None) -> dict | None:
        if not cache_key:
            return None
        with self._lock:
            cached_id = self._refit_cache.get(cache_key)
        if not cached_id:
            return None
        glb_path = OUTPUT / f"{cached_id}.glb"
        report_path = glb_path.with_suffix(".refit.json")
        if not (glb_path.is_file() and glb_path.stat().st_size >= 100 and report_path.is_file()):
            with self._lock:
                self._refit_cache.pop(cache_key, None)
            return None
        try:
            report = json.loads(report_path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None
        method = report.get("method", "blender_mpfb_refit")
        job = {
            "job_id": cached_id,
            "body_id": None,
            "action": "clothing",
            "status": "completed",
            "source_id": source_id,
            "asset_url": f"/api/body-builder/assets/{cached_id}.glb",
            "error": None,
            "method": method,
            "source": "module",
        }
        with self._lock:
            self._jobs[cached_id] = job
        return job.copy()

    def create(self, action: str, parameters: dict, source_id: str | None = None) -> dict:
        if source_id is not None:
            source = self.get(source_id)
            if source["status"] != "completed" or source["action"] != "body":
                raise AppException(422, "BODY_NOT_READY", "Generate a body before adding clothing")
        cache_key = None
        if action == "clothing":
            try:
                garment_id = parameters.get("garment_id", "")
                entry = resolve_catalog_entry(garment_id)
                if entry is not None:
                    parameters["garment_id"] = entry["id"]
                    req_size = parameters.get("size", "M")
                    if req_size not in entry.get("sizes", []) and "M" in entry.get("sizes", []):
                        req_size = "M"
                    parameters["template_size"] = req_size
                    validate_choice(entry, entry["category"], req_size)
                    resolve_assets(entry)
                    needs_native_body = entry.get("engine", "mhclo") == "mhclo"
                    native_scene = OUTPUT / f"{source_id}.blend" if source_id else None
                    if needs_native_body and (native_scene is None or not native_scene.is_file()):
                        raise AppException(
                            422, "BODY_REFIT_DATA_MISSING",
                            "Hãy tạo body mới để có dữ liệu MPFB gốc cho refit.",
                        )
            except GarmentConfigError as exc:
                raise AppException(422, exc.code, str(exc)) from exc
            cache_key = self._refit_cache_key(source_id, parameters)
            cached = self._lookup_cached_clothing(cache_key, source_id)
            if cached is not None:
                return cached
        job_id = uuid4().hex
        job = {"job_id": job_id, "body_id": job_id if action == "body" else None,
               "action": action, "status": "pending",
               "source_id": source_id, "asset_url": None, "error": None,
               "method": None, "source": "mock"}
        if cache_key:
            parameters["_cache_key"] = cache_key
        with self._lock:
            if sum(item["status"] in {"pending", "running"} for item in self._jobs.values()) >= 2:
                raise AppException(429, "BLENDER_BUSY", "Blender is busy; try again shortly")
            self._jobs[job_id] = job
        return job.copy()

    def update_body(self, body_id: str, parameters: dict) -> dict:
        if self.storage is None:
            raise AppException(503, "BODY_STORAGE_UNAVAILABLE", "Body storage is unavailable")
        self.storage.mpfb_body_path(body_id)
        job_id = uuid4().hex
        job = {"job_id": job_id, "body_id": body_id, "action": "body_update",
               "status": "pending", "source_id": body_id, "asset_url": None,
               "error": None, "method": None, "source": "module"}
        with self._lock:
            if sum(item["status"] in {"pending", "running"} for item in self._jobs.values()) >= 2:
                raise AppException(429, "BLENDER_BUSY", "Blender is busy; try again shortly")
            self._jobs[job_id] = job
        return job.copy()

    def get(self, job_id: str) -> dict:
        with self._lock:
            job = self._jobs.get(job_id)
            if job is None:
                if re.fullmatch(r"[a-f0-9]{32}", job_id):
                    glb_path = OUTPUT / f"{job_id}.glb"
                    if glb_path.is_file():
                        report_path = glb_path.with_suffix('.refit.json')
                        report = {}
                        if report_path.is_file():
                            try:
                                report = json.loads(report_path.read_text(encoding='utf-8'))
                            except (OSError, ValueError) as exc:
                                raise AppException(404, 'JOB_NOT_FOUND', 'Blender refit report is unavailable') from exc
                        method = report.get('method')
                        is_clothing = method in {'blender_mpfb_refit', 'blender_gltf_reference'}
                        is_body = not is_clothing and glb_path.with_suffix('.blend').is_file()
                        if not is_body and not is_clothing:
                            raise AppException(404, 'JOB_NOT_FOUND', 'Blender job not found')
                        job = {
                            "job_id": job_id,
                            "body_id": job_id if is_body else None,
                            "action": "body" if is_body else "clothing",
                            "status": "completed",
                            "source_id": report.get('body_job_id') if is_clothing else None,
                            "asset_url": f"/api/body-builder/assets/{job_id}.glb",
                            "error": None,
                            "method": "blender_mpfb" if is_body else method,
                            "source": "module",
                        }
                        self._jobs[job_id] = job
                        return job.copy()
                raise AppException(404, "JOB_NOT_FOUND", "Blender job not found")
            return job.copy()

    def asset(self, job_id: str) -> Path:
        if not re.fullmatch(r"[a-f0-9]{32}", job_id):
            raise AppException(404, "ASSET_NOT_FOUND", "Asset not found")
        path = OUTPUT / f"{job_id}.glb"
        with self._lock:
            job = self._jobs.get(job_id)
        if job is not None and job["status"] != "completed":
            raise AppException(404, "ASSET_NOT_FOUND", "Generated model is not ready")
        if not path.is_file():
            raise AppException(404, "ASSET_NOT_FOUND", "Generated model is unavailable")
        return path

    def run(self, job_id: str, parameters: dict) -> None:
        with self._lock:
            job = self._jobs[job_id]
            job["status"] = "running"
        try:
            blender = find_blender_executable()
            OUTPUT.mkdir(parents=True, exist_ok=True)
            output = OUTPUT / f"{job_id}.glb"
            source_id = job["source_id"]
            is_body_job = job["action"] in {"body", "body_update"}
            script_action = "body" if job["action"] == "body_update" else job["action"]
            command = [blender, "--background", "--python-exit-code", "1",
                       "--python", str(SCRIPT), "--",
                       "--action", script_action, "--output", str(output),
                       "--params", json.dumps(parameters)]
            if source_id and not is_body_job:
                command += ["--source", str(self.asset(source_id))]
            result = subprocess.run(command, capture_output=True, text=True,
                                    encoding="utf-8", errors="replace",
                                    timeout=180, check=False)
            if result.returncode != 0 or not output.is_file() or output.stat().st_size < 100:
                logger.error("Blender %s failed (exit %s, MPFB unavailable: %s)",
                             job["action"], result.returncode,
                             "MPFB_UNAVAILABLE" in result.stderr or
                             "MPFB_UNAVAILABLE" in result.stdout)
                logger.error("Blender script error: %s",
                             blender_script_error(result.stdout, result.stderr))
                raise RuntimeError("BLENDER_FAILED")
            if is_body_job and "BODY_METHOD=mpfb" not in result.stdout:
                raise RuntimeError("MPFB_RESULT_MISSING")
            if is_body_job and not output.with_suffix(".blend").is_file():
                raise RuntimeError("MPFB_NATIVE_RESULT_MISSING")
            if is_body_job and self.storage is not None:
                GlbValidator(max_file_bytes=100 * 1024 * 1024).validate(output)
                body_dir = self.storage.settings.managed_asset_dir / "bodies"
                body_dir.mkdir(parents=True, exist_ok=True)
                body_id = job["body_id"]
                managed = body_dir / f"{body_id}.glb"
                temporary = body_dir / f"{body_id}.glb.part"
                native_source = output.with_suffix(".blend")
                native_target = OUTPUT / f"{body_id}.blend"
                native_temporary = OUTPUT / f"{body_id}.blend.part"
                try:
                    shutil.copyfile(output, temporary)
                    shutil.copyfile(native_source, native_temporary)
                    os.replace(native_temporary, native_target)
                    os.replace(temporary, managed)
                    metadata = {
                        "mesh_unit": "m", "up_axis": "Y", "forward_axis": "+Z",
                        "pose": "mpfb_export", "height_cm": parameters["height_cm"],
                        "parameters": parameters,
                    }
                    if job["action"] == "body_update":
                        self.storage.replace_mpfb_body(body_id, managed, metadata=metadata)
                    else:
                        self.storage.register_mpfb_body(body_id, managed, metadata=metadata)
                finally:
                    temporary.unlink(missing_ok=True)
                    native_temporary.unlink(missing_ok=True)
            is_reference = job["action"] == "clothing" and "CLOTHING_METHOD=gltf_reference" in result.stdout
            if job["action"] == "clothing" and (
                "CLOTHING_METHOD=mpfb_refit" in result.stdout or is_reference
            ):
                report_path = output.with_suffix(".refit.json")
                if not report_path.is_file():
                    raise RuntimeError("MPFB_REFIT_REPORT_MISSING")
                report = json.loads(report_path.read_text(encoding="utf-8"))
                expected_method = "blender_gltf_reference" if is_reference else "blender_mpfb_refit"
                expected_mode = "reference_alignment" if is_reference else "body_refit"
                if (report.get("method") != expected_method
                        or report.get("garment_id") != parameters.get("garment_id")
                        or report.get("mode") != expected_mode
                        or report.get("cloth_simulation") is not False):
                    raise RuntimeError("MPFB_REFIT_REPORT_INVALID")
            method = ("blender_gltf_reference" if is_reference
                      else "blender_mpfb_refit" if job["action"] == "clothing" and "CLOTHING_METHOD=mpfb_refit" in result.stdout
                      else "blender_asset_clothing" if job["action"] == "clothing" and "CLOTHING_METHOD=asset" in result.stdout
                      else "blender_illustrative_clothing" if job["action"] == "clothing"
                      else "blender_mpfb")
            source = ("mixed" if method in {"blender_asset_clothing", "blender_mpfb_refit", "blender_gltf_reference"} and
                      self.get(source_id)["source"] == "mock" else
                      "module" if method in {"blender_mpfb", "blender_asset_clothing", "blender_mpfb_refit", "blender_gltf_reference"} else "mock")
            with self._lock:
                asset_url = (f"/api/assets/body-{job_id}.glb"
                             if is_body_job and self.storage is not None
                             else f"/api/body-builder/assets/{job_id}.glb")
                job.update(status="completed", asset_url=(
                    f"/api/assets/body-{job['body_id']}.glb" if is_body_job and self.storage is not None else asset_url
                ),
                           method=method, source=source)
                cache_key = parameters.get("_cache_key")
                if job["action"] == "clothing" and cache_key and method in {"blender_mpfb_refit", "blender_gltf_reference"}:
                    self._refit_cache[cache_key] = job_id
                    self._save_refit_cache()
        except FileNotFoundError:
            logger.warning("Blender executable was not found for job %s", job_id)
            with self._lock:
                job.update(status="failed", error=(
                    "Backend không tìm thấy blender.exe. Kiểm tra BLENDER_PATH hoặc vị trí cài Blender."
                ))
        except Exception:
            logger.exception("Blender body job %s failed", job_id)
            with self._lock:
                job.update(status="failed", error=(
                    "Không thể tạo body MPFB. Kiểm tra add-on MPFB2 trong Blender và log backend."
                    if job["action"] in {"body", "body_update"} else
                    "Không thể tạo trang phục trong Blender. Kiểm tra log backend."
                ))

