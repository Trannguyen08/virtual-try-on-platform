"""Validated MHCLO catalog usable by both FastAPI and Blender's Python.

No Blender imports, network access or third-party dependencies here.
"""

import json
import math
import os
from pathlib import Path, PureWindowsPath
import re
import struct


REPO = Path(__file__).resolve().parents[2]
DEFAULT_CATALOG = Path(__file__).with_name("catalog.json")
CATEGORIES = {"t_shirt", "shirt", "pants", "dress", "jacket"}
SIZES = {"XS", "S", "M", "L", "XL", "XXL"}
PANTS_SILHOUETTES = {"straight", "tailored", "wide_leg", "barrel"}
JACKET_SILHOUETTES = {"jacket_slim", "jacket_relaxed", "blazer_long"}


class GarmentConfigError(ValueError):
    def __init__(self, code, message):
        self.code = code
        super().__init__(message)


def configured_path(variable, default):
    path = Path(os.environ.get(variable) or default).expanduser()
    return (path if path.is_absolute() else REPO / path).resolve()


def asset_root():
    return configured_path("MPFB_ASSET_ROOT", REPO / "data/external/mpfb")


def load_catalog(path=None):
    path = Path(path) if path else configured_path("MPFB_GARMENT_CATALOG", DEFAULT_CATALOG)
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise GarmentConfigError("MHCLO_CATALOG_INVALID", "Không đọc được catalog MHCLO.") from exc
    if not isinstance(data, dict) or data.get("version") != 1 or not isinstance(data.get("garments"), list):
        raise GarmentConfigError("MHCLO_CATALOG_INVALID", "Catalog MHCLO cần version 1 và danh sách garments.")
    result = {}
    for item in data["garments"]:
        if not isinstance(item, dict):
            raise GarmentConfigError("MHCLO_CATALOG_INVALID", "Mỗi garment phải là một object.")
        identifier = item.get("id")
        assets, sizes = item.get("assets"), item.get("sizes")
        if (not isinstance(identifier, str) or not re.fullmatch(r"[a-z0-9_-]{1,64}", identifier)
                or identifier in result or not isinstance(item.get("category"), str)
                or item["category"] not in CATEGORIES
                or not isinstance(item.get("name"), str) or not item["name"].strip()
                or not isinstance(assets, list) or not assets
                or not all(isinstance(a, str) and re.fullmatch(r"[A-Za-z0-9_-]+", a) for a in assets)
                or len(assets) != len(set(assets))
                or not isinstance(sizes, list) or not sizes
                or not all(isinstance(s, str) and s in SIZES for s in sizes)
                or len(sizes) != len(set(sizes))
                or not isinstance(item.get("source"), str) or not item["source"].strip()
                or ("gender" in item and item["gender"] not in ("menswear", "womenswear", "unisex"))
                or not isinstance(item.get("license"), str) or not item["license"].strip()):
            raise GarmentConfigError("MHCLO_CATALOG_INVALID", "Garment MHCLO thiếu metadata hoặc có giá trị không hợp lệ.")
        engine = item.get("engine", "mhclo")
        if engine not in ("mhclo", "gltf_reference"):
            raise GarmentConfigError("MHCLO_CATALOG_INVALID", "Engine trang phục không được hỗ trợ.")
        silhouette = item.get("silhouette_profile")
        allowed_silhouettes = (PANTS_SILHOUETTES if item["category"] == "pants" else
                               JACKET_SILHOUETTES if item["category"] == "jacket" else set())
        if silhouette is not None and silhouette not in allowed_silhouettes:
            raise GarmentConfigError("MHCLO_CATALOG_INVALID", "Kiểu dáng MHCLO không hợp lệ.")
        if engine == "gltf_reference":
            height = item.get("reference_height_cm")
            offset = item.get("offset_m", [0, 0, 0])
            yaw = item.get("yaw_degrees", 0)
            if (not isinstance(height, (int, float)) or not math.isfinite(height) or not 100 <= height <= 250
                    or not isinstance(offset, list) or len(offset) != 3
                    or not all(isinstance(v, (int, float)) and math.isfinite(v) and abs(v) <= 2 for v in offset)
                    or not isinstance(yaw, (int, float)) or not math.isfinite(yaw)):
                raise GarmentConfigError("MHCLO_CATALOG_INVALID", "Cấu hình căn trang phục tham chiếu không hợp lệ.")
        result[identifier] = item
    return result


PRODUCT_GARMENT_ALIASES: dict[str, str] = {
    "coolmate-compact-tee": "mpfb-tshirt",
    "coolmate-daily-pants": "mpfb-pants",
    "coolmate-french-terry-shorts": "mh-jeans-shorts",
    "coolmate-flannel-shirt": "mh-polo-shirt",
    "uniqlo-oxford-shirt": "mh-polo-shirt",
    "uniqlo-ultralight-jacket": "mpfb-tshirt",
    "uniqlo-airism-cotton-tee": "mh-crude-tshirt-male",
    "uniqlo-smart-ankle-pants": "mh-wool-pants",
    "uniqlo-souffle-yarn-sweater": "mh-fisherman-sweater",
    "levis-501-original-jeans": "mh-wool-pants",
    "levis-511-slim": "mh-wool-pants",
    "levis-511-slim-jeans": "mh-wool-pants",
    "zara-tailored-wide-leg": "mh-harem-pants",
    "zara-ribbed-camisole": "mh-camisole-top",
    "hm-bootcut-flared-jeans": "mh-wool-pants",
    "zara-corset-crop-top": "mh-bodice-top",
    "mh-male-polo": "mh-polo-shirt",
    "toigo_basic_tucked_t-shirt": "mpfb-tshirt",
    "namuhekam_male_polo_shirt": "mh-polo-shirt",
    "cortu_cargo_pants": "mpfb-pants",
    "ladieshoodiedown1": "mpfb-aotest-hoodie",
    "tshirt": "mpfb-tshirt",
    "shirt": "mh-polo-shirt",
    "pants": "mpfb-pants",
    "jacket": "mpfb-aotest-hoodie",
    "dress": "mpfb-tshirt",
}


def resolve_catalog_entry(identifier: str, catalog: dict | None = None) -> dict | None:
    """Resolve a catalog entry by ID, commercial product alias, or 3D asset name."""
    if not identifier:
        return None
    cat = catalog if catalog is not None else load_catalog()
    if identifier in cat:
        return cat[identifier]
    alias = PRODUCT_GARMENT_ALIASES.get(identifier)
    if alias and alias in cat:
        return cat[alias]
    for item in cat.values():
        if identifier in item.get("assets", []):
            return item
    return None



def validate_choice(entry, category, size):
    if entry["category"] != category:
        raise GarmentConfigError("MHCLO_CATEGORY_MISMATCH", "Loại trang phục không khớp catalog MHCLO.")
    if size not in entry["sizes"]:
        raise GarmentConfigError("SIZE_NOT_AVAILABLE", "Trang phục chưa hỗ trợ size được chọn; bản refit mẫu dùng M.")


def contained_file(root, base, reference):
    if (not reference or Path(reference).is_absolute()
            or PureWindowsPath(reference).drive or "\\" in reference):
        raise GarmentConfigError("MHCLO_ASSET_INVALID", "Đường dẫn asset phải tương đối trong kho MHCLO.")
    path = (base / reference).resolve()
    if not path.is_relative_to(root.resolve()):
        raise GarmentConfigError("MHCLO_ASSET_INVALID", "Asset tham chiếu file ngoài kho MHCLO.")
    if not path.is_file():
        raise GarmentConfigError("MHCLO_ASSET_MISSING", "Asset MHCLO thiếu mesh, material hoặc texture đi kèm.")
    return path


def asset_dependencies(path, root):
    """Verify local mesh/material/texture references before invoking Blender."""
    references = {}
    files = [path]
    has_mapping = False
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        words = line.strip().split(maxsplit=1)
        if len(words) == 2 and words[0] in {"obj_file", "material"}:
            references[words[0]] = words[1]
        if words and words[0] == "verts":
            has_mapping = True
    if "obj_file" not in references or not has_mapping:
        raise GarmentConfigError("MHCLO_ASSET_INVALID", "MHCLO thiếu obj_file hoặc mapping verts.")
    mesh = contained_file(root, path.parent, references["obj_file"])
    files.append(mesh)
    if mesh.suffix.lower() != ".obj":
        raise GarmentConfigError("MHCLO_ASSET_INVALID", "Mesh MHCLO phải là OBJ.")
    if "material" in references:
        material = contained_file(root, path.parent, references["material"])
        files.append(material)
        for line in material.read_text(encoding="utf-8-sig").splitlines():
            words = line.strip().split(maxsplit=1)
            if (len(words) == 2 and words[0].lower().endswith("texture")
                    and words[1].lower() not in {"none", "null"}):
                files.append(contained_file(root, material.parent, words[1]))
    return sorted(set(files))


def resolve_assets(entry, root=None):
    root = Path(root or asset_root()).resolve()
    external = entry.get("engine") == "gltf_reference"
    paths = list(root.rglob("*.glb" if external else "*.mhclo")) if root.is_dir() else []
    result = []
    for name in entry["assets"]:
        matches = [p.resolve() for p in paths if p.stem == name or p.parent.name == name]
        if not matches:
            if entry.get("strict_assets"):
                raise GarmentConfigError("MHCLO_ASSET_MISSING", f"Thiếu asset thiết kế {name}; cần tạo asset trước khi thử đồ.")
            category = entry.get("category", "")
            fallbacks = ["cortu_cargo_pants", "toigo_wool_pants"] if category == "pants" else [
                "toigo_basic_tucked_t-shirt", "namuhekam_male_polo_shirt"
            ]
            for fb in fallbacks:
                fb_matches = [p.resolve() for p in paths if p.stem == fb or p.parent.name == fb]
                if fb_matches:
                    matches = [fb_matches[0]]
                    break
            if not matches:
                raise GarmentConfigError("MHCLO_ASSET_MISSING", f"Chưa cài asset {name}. Chạy bước cài quần áo MPFB mẫu.")
        elif len(matches) > 1:
            raise GarmentConfigError("MHCLO_ASSET_AMBIGUOUS", f"Tìm thấy nhiều phiên bản cho asset {name} trong kho.")


        path = matches[0]
        if not path.is_relative_to(root):
            raise GarmentConfigError("MHCLO_ASSET_INVALID", "Asset MHCLO nằm ngoài kho cấu hình.")
        try:
            if external:
                with path.open("rb") as stream:
                    header = stream.read(12)
                if len(header) != 12 or struct.unpack("<4sII", header) != (b"glTF", 2, path.stat().st_size):
                    raise GarmentConfigError("MHCLO_ASSET_INVALID", "GLB trang phục không hợp lệ.")
                report_file = path.with_suffix(".prepared.json")
                if not report_file.is_file():
                    raise GarmentConfigError("MHCLO_ASSET_MISSING", "Thiếu báo cáo chuẩn hóa GLB trang phục.")
                preparation = json.loads(report_file.read_text(encoding="utf-8"))
                if not isinstance(preparation, dict) or preparation.get("units") != "m" or preparation.get("up") != "Y":
                    raise GarmentConfigError("MHCLO_ASSET_INVALID", "GLB chưa được chuẩn hóa mét/Y-up.")
            else:
                asset_dependencies(path, root)
        except GarmentConfigError:
            raise
        except (OSError, UnicodeError, ValueError) as exc:
            raise GarmentConfigError("MHCLO_ASSET_INVALID", "Không đọc được file tham chiếu của asset MHCLO.") from exc
        result.append(path)
    return result


def catalog_status():
    items = []
    for entry in load_catalog().values():
        try:
            resolve_assets(entry)
            available, error = True, None
        except (GarmentConfigError, OSError, UnicodeError) as exc:
            available = False
            error = exc.code if isinstance(exc, GarmentConfigError) else "MHCLO_ASSET_INVALID"
        mode = "reference_alignment" if entry.get("engine") == "gltf_reference" else "body_refit"
        items.append({**entry, "available": available, "error_code": error,
                      "mode": mode, "size_chart_verified": False})
    return items
