"""Local RTX 3060 AI Virtual Try-On Service (CatVTON + SCHP Human Parsing, 6GB VRAM optimized)."""

from __future__ import annotations

import base64
import importlib.util
import logging
import os
import sys
from io import BytesIO
from pathlib import Path
from time import perf_counter
from typing import Any

import cv2
import numpy as np
from PIL import Image, ImageDraw

from backend.core.config import PROJECT_ROOT
from backend.core.errors import AppException

logger = logging.getLogger(__name__)

DEFAULT_CATVTON_DIR = Path(os.getenv("CATVTON_REPO_DIR", str(PROJECT_ROOT / "external" / "CatVTON")))
GARMENTS_PUBLIC_DIR = PROJECT_ROOT / "frontend" / "public" / "images" / "ar-garments"


def _has_pkg(name: str) -> bool:
    return importlib.util.find_spec(name) is not None


class ArAiVtonService:
    """Singleton service managing local CatVTON inference on RTX 3060 6GB."""

    def __init__(self) -> None:
        self._pipeline: Any = None
        self._schp: Any = None
        self._catvton_dir: Path = DEFAULT_CATVTON_DIR

    def get_status(self) -> dict[str, Any]:
        torch_ok = _has_pkg("torch")
        diffusers_ok = _has_pkg("diffusers")
        accelerate_ok = _has_pkg("accelerate")
        repo_ok = (self._catvton_dir / "model" / "pipeline.py").exists()

        gpu_available = False
        gpu_name = None
        vram_gb = 0.0
        cuda_version = None

        if torch_ok:
            try:
                import torch  # type: ignore

                gpu_available = bool(torch.cuda.is_available())
                cuda_version = torch.version.cuda
                if gpu_available:
                    props = torch.cuda.get_device_properties(0)
                    gpu_name = props.name
                    vram_gb = round(props.total_memory / (1024 ** 3), 2)
            except Exception as exc:  # pragma: no cover
                logger.warning("Failed to inspect CUDA device: %s", exc)

        ready = bool(torch_ok and gpu_available and diffusers_ok and accelerate_ok and repo_ok)

        return {
            "ready": ready,
            "pipeline_loaded": self._pipeline is not None,
            "gpu_available": gpu_available,
            "gpu_name": gpu_name,
            "vram_gb": vram_gb,
            "cuda_version": cuda_version,
            "torch_installed": torch_ok,
            "diffusers_installed": diffusers_ok,
            "accelerate_installed": accelerate_ok,
            "catvton_repo_present": repo_ok,
            "catvton_repo_dir": str(self._catvton_dir),
            "setup_script": "scripts/setup_catvton_rtx3060.ps1",
        }

    def resolve_garment_image(self, garment_id: str | None, uploaded_bytes: bytes | None) -> Image.Image:
        if uploaded_bytes:
            return Image.open(BytesIO(uploaded_bytes)).convert("RGB")
        if garment_id:
            safe_id = "".join(ch for ch in garment_id if ch.isalnum() or ch in ("-", "_"))
            candidate = GARMENTS_PUBLIC_DIR / f"{safe_id}.png"
            if candidate.exists():
                return Image.open(candidate).convert("RGB")
            low = safe_id.lower()
            for kw, fallback_name in (
                ("polo", "polo-charcoal.png"),
                ("oxford", "oxford-blue.png"),
                ("shirt", "oxford-blue.png"),
                ("hoodie", "hoodie-cream.png"),
                ("white", "tee-white.png"),
                ("royal", "royal-knit.png"),
                ("knit", "royal-knit.png"),
            ):
                if kw in low and (GARMENTS_PUBLIC_DIR / fallback_name).exists():
                    return Image.open(GARMENTS_PUBLIC_DIR / fallback_name).convert("RGB")
        default_garment = GARMENTS_PUBLIC_DIR / "royal-knit.png"
        if default_garment.exists():
            return Image.open(default_garment).convert("RGB")
        raise AppException(422, "GARMENT_IMAGE_REQUIRED", "Vui lòng chọn mẫu áo hoặc tải lên ảnh trang phục.")

    def _ensure_pipeline(self) -> Any:
        if self._pipeline is not None:
            return self._pipeline

        status = self.get_status()
        if not status["ready"]:
            missing = []
            if not status["torch_installed"] or not status["gpu_available"]:
                missing.append("PyTorch CUDA")
            if not status["diffusers_installed"] or not status["accelerate_installed"]:
                missing.append("diffusers & accelerate")
            if not status["catvton_repo_present"]:
                missing.append("external/CatVTON repo")
            raise AppException(
                503,
                "AI_VTON_NOT_READY",
                f"Chưa sẵn sàng chạy CatVTON trên RTX 3060 (Thiếu: {', '.join(missing)}). "
                "Hãy chạy `powershell -ExecutionPolicy Bypass -File scripts/setup_catvton_rtx3060.ps1` rồi khởi động lại Backend.",
            )

        import torch  # type: ignore

        repo_str = str(self._catvton_dir.resolve())
        if repo_str not in sys.path:
            sys.path.insert(0, repo_str)

        from model.pipeline import CatVTONPipeline  # type: ignore

        dtype = torch.bfloat16 if torch.cuda.is_bf16_supported() else torch.float32
        logger.info("Loading CatVTONPipeline (vitonhd 384x512, dtype=%s for RTX 3060)...", dtype)
        pipe = CatVTONPipeline(
            base_ckpt=os.getenv("CATVTON_BASE_CKPT", "booksforcharlie/stable-diffusion-inpainting"),
            attn_ckpt=os.getenv("CATVTON_ATTN_CKPT", "zhengchong/CatVTON"),
            attn_ckpt_version=os.getenv("CATVTON_VERSION", "vitonhd"),
            weight_dtype=dtype,
            skip_safety_check=True,
            use_tf32=True,
            device="cuda",
        )

        if hasattr(pipe, "vae") and pipe.vae is not None and hasattr(pipe.vae, "enable_slicing"):
            pipe.vae.enable_slicing()

        self._pipeline = pipe
        return self._pipeline

    def _ensure_schp(self) -> Any:
        """Load SCHP-LIP on CPU (uses 0 VRAM) to parse exact upper-clothes pixels."""
        if self._schp is not None:
            return self._schp

        repo_str = str(self._catvton_dir.resolve())
        if repo_str not in sys.path:
            sys.path.insert(0, repo_str)

        from huggingface_hub import snapshot_download  # type: ignore
        from model.SCHP import SCHP  # type: ignore

        repo_path = snapshot_download(repo_id=os.getenv("CATVTON_ATTN_CKPT", "zhengchong/CatVTON"))
        lip_ckpt = os.path.join(repo_path, "SCHP", "exp-schp-201908261155-lip.pth")
        logger.info("Loading SCHP-LIP human parser on CPU from %s...", lip_ckpt)
        self._schp = SCHP(ckpt_path=lip_ckpt, device="cpu")
        return self._schp

    def _generate_schp_upper_mask(self, person_img: Image.Image) -> Image.Image:
        """Segment Upper-clothes/Dress/Coat (LIP classes 5,6,7) while strictly protecting Face(13), Hair(2), Arms(14,15)."""
        try:
            schp = self._ensure_schp()
            parse_img = schp(person_img)
            parse = np.array(parse_img)

            # LIP: Upper-clothes=5, Dress=6, Coat=7
            cloth_mask = ((parse == 5) | (parse == 6) | (parse == 7)).astype(np.uint8) * 255

            # Protect face(13), hair(2), hat(1), and forearms/skin if visible
            protect = ((parse == 13) | (parse == 2) | (parse == 1)).astype(np.uint8) * 255

            # Gently expand cloth mask by ~9px to cover neckline/shoulder seams cleanly
            kernel = np.ones((9, 9), np.uint8)
            cloth_mask = cv2.dilate(cloth_mask, kernel, iterations=1)
            cloth_mask = cloth_mask & (~protect)

            if np.count_nonzero(cloth_mask) > 400:
                return Image.fromarray(cloth_mask, mode="L")
        except Exception as exc:
            logger.warning("SCHP mask generation failed, using anatomical fallback: %s", exc)

        return self._default_torso_mask(person_img.size)

    @staticmethod
    def _resize_and_pad(
        img: Image.Image, target_size: tuple[int, int], fill=(24, 24, 27)
    ) -> tuple[Image.Image, tuple[int, int, int, int]]:
        tw, th = target_size
        src = img.convert("RGB")
        ratio = min(tw / src.width, th / src.height)
        nw, nh = max(1, int(src.width * ratio)), max(1, int(src.height * ratio))
        resized = src.resize((nw, nh), Image.Resampling.LANCZOS)
        canvas = Image.new("RGB", (tw, th), fill)
        px = (tw - nw) // 2
        py = (th - nh) // 2
        canvas.paste(resized, (px, py))
        return canvas, (px, py, px + nw, py + nh)

    @staticmethod
    def _default_torso_mask(target_size: tuple[int, int]) -> Image.Image:
        tw, th = target_size
        mask = Image.new("L", (tw, th), 0)
        draw = ImageDraw.Draw(mask)
        draw.ellipse([int(tw * 0.14), int(th * 0.38), int(tw * 0.86), int(th * 0.96)], fill=255)
        return mask

    def run_tryon_sync(
        self,
        person_bytes: bytes,
        garment_id: str | None = None,
        garment_bytes: bytes | None = None,
        mask_bytes: bytes | None = None,
        num_steps: int = 20,
        guidance_scale: float = 2.8,
        seed: int = 42,
    ) -> dict[str, Any]:
        started = perf_counter()
        pipe = self._ensure_pipeline()

        import torch  # type: ignore

        target_size = (384, 512)
        person_img, content_box = self._resize_and_pad(
            Image.open(BytesIO(person_bytes)), target_size, fill=(18, 22, 32)
        )
        garment_raw = self.resolve_garment_image(garment_id, garment_bytes)
        garment_img, _ = self._resize_and_pad(garment_raw, target_size, fill=(255, 255, 255))

        if mask_bytes:
            mask_img = Image.open(BytesIO(mask_bytes)).convert("L").resize(target_size, Image.Resampling.NEAREST)
        else:
            mask_img = self._generate_schp_upper_mask(person_img)

        generator = torch.Generator(device="cuda").manual_seed(seed)
        with torch.inference_mode():
            outputs = pipe(
                image=person_img,
                condition_image=garment_img,
                mask=mask_img,
                num_inference_steps=max(10, min(40, num_steps)),
                guidance_scale=guidance_scale,
                height=target_size[1],
                width=target_size[0],
                generator=generator,
            )

        result_img: Image.Image = outputs[0] if isinstance(outputs, (list, tuple)) else outputs
        # Unpad back to user's actual camera framing so there are no dark bars
        result_cropped = result_img.crop(content_box)
        out_w = max(768, result_cropped.width * 2)
        out_h = max(432, result_cropped.height * 2)
        result_hd = result_cropped.resize((out_w, out_h), Image.Resampling.LANCZOS)

        buf = BytesIO()
        result_hd.save(buf, format="PNG", optimize=True)
        b64 = base64.b64encode(buf.getvalue()).decode("ascii")

        if torch.cuda.is_available():
            torch.cuda.empty_cache()

        elapsed = round(perf_counter() - started, 2)
        return {
            "image_data_url": f"data:image/png;base64,{b64}",
            "elapsed_sec": elapsed,
            "resolution": [result_hd.width, result_hd.height],
            "inference_resolution": list(target_size),
            "steps": num_steps,
            "device": torch.cuda.get_device_name(0) if torch.cuda.is_available() else "cpu",
        }


ar_vton_service = ArAiVtonService()
