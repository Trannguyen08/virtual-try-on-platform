"""Bound reads and decode actual image content before invoking GPU libraries."""
import warnings
from io import BytesIO
from PIL import Image, UnidentifiedImageError
from backend.core.errors import AppException


async def read_gpu_image(upload, settings):
    content = await upload.read(settings.max_image_bytes + 1)
    if len(content) > settings.max_image_bytes:
        raise AppException(413, "IMAGE_TOO_LARGE", "Image exceeds byte limit")
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(BytesIO(content)) as image:
                if image.format not in {"PNG", "JPEG", "WEBP"}:
                    raise AppException(415, "UNSUPPORTED_IMAGE_TYPE", "Use PNG, JPEG or WebP")
                if max(image.size) > 8192 or image.width * image.height > settings.max_image_pixels:
                    raise AppException(413, "IMAGE_TOO_LARGE", "Image exceeds dimension or pixel limit")
                image.verify()
            with Image.open(BytesIO(content)) as image:
                image.load()
    except (UnidentifiedImageError, OSError, ValueError, SyntaxError, EOFError,
            Image.DecompressionBombError, Image.DecompressionBombWarning) as exc:
        raise AppException(400, "INVALID_IMAGE", "Invalid image content") from exc
    return content
