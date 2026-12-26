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
STUDIO_AR_CUTOUTS_DIR = PROJECT_ROOT / "frontend" / "public" / "images" / "fashion-fit" / "ar-cutouts"
STUDIO_PHOTOS_DIR = PROJECT_ROOT / "frontend" / "public" / "images" / "fashion-fit" / "photos"
STUDIO_COLLECTION_DIR = PROJECT_ROOT / "frontend" / "public" / "images" / "fashion-fit" / "collection"


PRIMARY_TARGET_SIZE: tuple[int, int] = (576, 768)  # 9*64 x 12*64 exact 3:4
FALLBACK_TARGET_SIZE: tuple[int, int] = (512, 640)  # 8*64 x 10*64 safe multiple of 64


def _has_pkg(name: str) -> bool:
    return importlib.util.find_spec(name) is not None


def repaint_result(
    person_img: Image.Image,
    mask_img: Image.Image,
    result_img: Image.Image,
) -> Image.Image:
    """Composite generated garment pixels onto the original person frame using mask alpha.

    Unmasked pixels (mask == 0: face, hair, eyes, chin above collar, room background)
    remain identical to the original camera frame without VAE blur or color drift.
    """
    person_rgb = person_img.convert("RGB")
    result_rgb = result_img.convert("RGB")
    if result_rgb.size != person_rgb.size:
        result_rgb = result_rgb.resize(person_rgb.size, Image.Resampling.LANCZOS)
    mask_l = mask_img.convert("L")
    if mask_l.size != person_rgb.size:
        mask_l = mask_l.resize(person_rgb.size, Image.Resampling.BILINEAR)

    p_arr = np.asarray(person_rgb, dtype=np.float32)
    r_arr = np.asarray(result_rgb, dtype=np.float32)
    m_arr = np.asarray(mask_l, dtype=np.float32)[..., None] / 255.0
    comp = r_arr * m_arr + p_arr * (1.0 - m_arr)
    return Image.fromarray(np.clip(np.round(comp), 0, 255).astype(np.uint8), mode="RGB")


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
            "license": "CC BY-NC-SA 4.0 (Academic / Non-Commercial)",
        }

    def resolve_garment_image(self, garment_id: str | None, uploaded_bytes: bytes | None) -> Image.Image:
        if uploaded_bytes:
            return Image.open(BytesIO(uploaded_bytes)).convert("RGB")
        if garment_id:
            safe_id = "".join(ch for ch in garment_id if ch.isalnum() or ch in ("-", "_"))
            # 1. Prioritize intact Studio Catalog photos (full collar/buttons, no AR neck cutout)
            #    before falling back to AR cutouts or 3D collection previews.
            for candidate in (
                STUDIO_PHOTOS_DIR / f"{safe_id}.webp",
                STUDIO_PHOTOS_DIR / f"{safe_id}.png",
                STUDIO_AR_CUTOUTS_DIR / f"{safe_id}.webp",
                STUDIO_COLLECTION_DIR / f"{safe_id}.png",
                GARMENTS_PUBLIC_DIR / f"{safe_id}.png",
            ):
                if candidate.exists():
                    rgba = Image.open(candidate).convert("RGBA")
                    bg = Image.new("RGBA", rgba.size, (255, 255, 255, 255))
                    return Image.alpha_composite(bg, rgba).convert("RGB")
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

        dtype = torch.bfloat16 if torch.cuda.is_bf16_supported() else torch.float16
        version = os.getenv("CATVTON_VERSION", "vitonhd")
        logger.info("Loading CatVTONPipeline (%s, dtype=%s for RTX 3060)...", version, dtype)
        pipe = CatVTONPipeline(
            base_ckpt=os.getenv("CATVTON_BASE_CKPT", "booksforcharlie/stable-diffusion-inpainting"),
            attn_ckpt=os.getenv("CATVTON_ATTN_CKPT", "zhengchong/CatVTON"),
            attn_ckpt_version=version,
            weight_dtype=dtype,
            skip_safety_check=True,
            use_tf32=True,
            device="cuda",
        )

        if hasattr(pipe, "vae") and pipe.vae is not None and hasattr(pipe.vae, "enable_slicing"):
            pipe.vae.enable_slicing()
        if torch.cuda.is_available():
            torch.cuda.empty_cache()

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

        repo_path = snapshot_download(
            repo_id=os.getenv("CATVTON_ATTN_CKPT", "zhengchong/CatVTON"),
            allow_patterns=["SCHP/exp-schp-201908261155-lip.pth", "attn/vitonhd/*"],
        )
        lip_ckpt = os.path.join(repo_path, "SCHP", "exp-schp-201908261155-lip.pth")
        logger.info("Loading SCHP-LIP human parser on CPU from %s...", lip_ckpt)
        self._schp = SCHP(ckpt_path=lip_ckpt, device="cpu")
        return self._schp

    def _fuse_pose_and_schp_mask(
        self,
        person_img: Image.Image,
        pose_mask_img: Image.Image | None,
    ) -> Image.Image:
        """Fuse live MediaPipe Pose mask with CPU SCHP-LIP parsing for robust close-up/dim-light try-on.

        - Head/Face/Hair/Hat (LIP classes 1,2,13) are ALWAYS protected (black).
        - If Frontend provides a Pose mask, union with SCHP clothes so even bare-skin or dim frames
          still cover the full upper torso cleanly.
        - If no Pose mask is provided and SCHP misses (< 8% coverage), fall back to a wide anatomical 3:4 mask.
        """
        tw, th = person_img.size
        head_protect = np.zeros((th, tw), dtype=np.uint8)
        schp_cloth = np.zeros((th, tw), dtype=np.uint8)

        try:
            schp = self._ensure_schp()
            parse = np.array(schp(person_img))
            # LIP: Upper-clothes=5, Dress=6, Coat=7; Protect Hat=1, Hair=2, Face=13
            schp_cloth = ((parse == 5) | (parse == 6) | (parse == 7)).astype(np.uint8) * 255
            head_protect = ((parse == 1) | (parse == 2) | (parse == 13)).astype(np.uint8) * 255
            schp_cloth = cv2.dilate(schp_cloth, np.ones((9, 9), np.uint8), iterations=1)
        except Exception as exc:
            logger.warning("SCHP mask generation failed, relying on pose/anatomical mask: %s", exc)

        if pose_mask_img is not None:
            pose_arr = np.array(pose_mask_img.convert("L").resize((tw, th), Image.Resampling.NEAREST))
            pose_bin = (pose_arr > 127).astype(np.uint8) * 255
            fused = (pose_bin | schp_cloth) & (~head_protect)
        else:
            schp_clean = schp_cloth & (~head_protect)
            if np.count_nonzero(schp_clean) >= int(0.08 * tw * th):
                fused = schp_clean
            else:
                logger.info("SCHP detected <8%% upper-clothes (%d px); using wide anatomical 3:4 fallback mask.", int(np.count_nonzero(schp_clean)))
                fallback = np.array(self._default_torso_mask((tw, th)))
                fused = fallback & (~head_protect)

        if np.count_nonzero(fused) < int(0.04 * tw * th):
            fused = np.array(self._default_torso_mask((tw, th))) & (~head_protect)

        # Return sharp binary mask here; official VaeImageProcessor.blur(blur_factor=9)
        # is applied right before inference & repaint compositing.
        return Image.fromarray(((fused > 127).astype(np.uint8) * 255), mode="L")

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
        # Wide close-up/portrait torso+shoulder mask leaving the top face band untouched
        draw.ellipse([int(tw * 0.04), int(th * 0.24), int(tw * 0.96), int(th * 1.06)], fill=255)
        return mask

    @staticmethod
    def _blur_mask_official(mask_img: Image.Image, blur_factor: int = 9) -> Image.Image:
        """Match official CatVTON app.py mask feathering via VaeImageProcessor.blur."""
        try:
            from diffusers.image_processor import VaeImageProcessor  # type: ignore

            processor = VaeImageProcessor(
                vae_scale_factor=8,
                do_normalize=False,
                do_binarize=True,
                do_convert_grayscale=True,
            )
            blurred = processor.blur(mask_img.convert("L"), blur_factor=blur_factor)
            if isinstance(blurred, Image.Image):
                return blurred.convert("L")
        except Exception as exc:  # pragma: no cover
            logger.debug("Falling back to OpenCV mask blur: %s", exc)
        arr = np.asarray(mask_img.convert("L"), dtype=np.uint8)
        k = max(3, int(blur_factor) * 2 + 1)
        return Image.fromarray(cv2.GaussianBlur(arr, (k, k), 0), mode="L")

    def run_tryon_sync(
        self,
        person_bytes: bytes,
        garment_id: str | None = None,
        garment_bytes: bytes | None = None,
        mask_bytes: bytes | None = None,
        num_steps: int = 24,
        guidance_scale: float = 2.8,
        seed: int = 42,
    ) -> dict[str, Any]:
        started = perf_counter()
        pipe = self._ensure_pipeline()

        import torch  # type: ignore

        src_person = Image.open(BytesIO(person_bytes)).convert("RGB")
        aspect = src_person.width / max(1, src_person.height)
        is_portrait_34 = 0.68 <= aspect <= 0.82

        garment_raw = self.resolve_garment_image(garment_id, garment_bytes)
        pose_mask_raw = Image.open(BytesIO(mask_bytes)).convert("L") if mask_bytes else None
        steps = max(12, min(40, num_steps))
        version = os.getenv("CATVTON_VERSION", "vitonhd")

        def _execute_at(target_size: tuple[int, int]) -> tuple[Image.Image, tuple[int, int, int, int]]:
            tw, th = target_size
            if is_portrait_34:
                p_img = src_person.resize(target_size, Image.Resampling.LANCZOS)
                c_box = (0, 0, tw, th)
            else:
                p_img, c_box = self._resize_and_pad(src_person, target_size, fill=(18, 22, 32))
            g_img, _ = self._resize_and_pad(garment_raw, target_size, fill=(255, 255, 255))
            if pose_mask_raw is not None:
                if is_portrait_34:
                    pm_img = pose_mask_raw.resize(target_size, Image.Resampling.NEAREST)
                else:
                    pm_img, _ = self._resize_and_pad(pose_mask_raw, target_size, fill=(0, 0, 0))
                    pm_img = pm_img.convert("L")
            else:
                pm_img = None
            raw_mask = self._fuse_pose_and_schp_mask(p_img, pm_img)
            m_img = self._blur_mask_official(raw_mask, blur_factor=9)
            gen = torch.Generator(device="cuda").manual_seed(seed)
            if torch.cuda.is_available():
                torch.cuda.reset_peak_memory_stats()
            with torch.inference_mode():
                outputs = pipe(
                    image=p_img,
                    condition_image=g_img,
                    mask=m_img,
                    num_inference_steps=steps,
                    guidance_scale=guidance_scale,
                    height=th,
                    width=tw,
                    generator=gen,
                )
            out_im: Image.Image = outputs[0] if isinstance(outputs, (list, tuple)) else outputs
            # Preserve exact sharp original face, hair, unmasked neck & room background pixels
            repainted = repaint_result(p_img, m_img, out_im)
            return repainted, c_box

        # Run at exact multiples of 64 (576x768 = 9x64 x 12x64, strict 3:4);
        # safely fall back to 512x640 (8x64 x 10x64) on rare OOM.
        target_size = PRIMARY_TARGET_SIZE
        try:
            result_img, content_box = _execute_at(target_size)
        except RuntimeError as exc:
            if "out of memory" in str(exc).lower() and torch.cuda.is_available():
                logger.warning("CatVTON OOM at %s; retrying at %s.", target_size, FALLBACK_TARGET_SIZE)
                torch.cuda.empty_cache()
                target_size = FALLBACK_TARGET_SIZE
                result_img, content_box = _execute_at(target_size)
            else:
                raise

        peak_vram_gb = (
            round(torch.cuda.max_memory_allocated() / (1024 ** 3), 2)
            if torch.cuda.is_available()
            else 0.0
        )

        result_cropped = result_img.crop(content_box)
        out_w = max(576, result_cropped.width)
        out_h = max(768, int(round(out_w * result_cropped.height / max(1, result_cropped.width)))) if is_portrait_34 else max(432, result_cropped.height * 2)
        if result_cropped.size != (out_w, out_h):
            result_hd = result_cropped.resize((out_w, out_h), Image.Resampling.LANCZOS)
        else:
            result_hd = result_cropped

        buf = BytesIO()
        result_hd.save(buf, format="PNG", optimize=True)
        b64 = base64.b64encode(buf.getvalue()).decode("ascii")

        if torch.cuda.is_available():
            torch.cuda.empty_cache()

        elapsed = round(perf_counter() - started, 2)
        logger.info(
            "CatVTON (%s) done in %.2fs | %dx%d | steps=%d | peak_vram=%.2fGB | repaint=True",
            version, elapsed, target_size[0], target_size[1], steps, peak_vram_gb,
        )
        return {
            "image_data_url": f"data:image/png;base64,{b64}",
            "elapsed_sec": elapsed,
            "resolution": [result_hd.width, result_hd.height],
            "inference_resolution": [target_size[0], target_size[1]],
            "steps": steps,
            "guidance_scale": guidance_scale,
            "version": version,
            "repaint_applied": True,
            "peak_vram_gb": peak_vram_gb,
            "device": torch.cuda.get_device_name(0) if torch.cuda.is_available() else "cpu",
        }


ar_vton_service = ArAiVtonService()
