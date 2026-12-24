"""Generate clean flat-lay garment images (for CatVTON AI Try-On & thumbnails) and knit textures."""

import math
import numpy as np
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

REPO_ROOT = Path(__file__).resolve().parents[1]
GARMENTS_DIR = REPO_ROOT / "frontend/public/images/ar-garments"
TEXTURES_DIR = REPO_ROOT / "frontend/public/textures/fabric"
GARMENTS_DIR.mkdir(parents=True, exist_ok=True)
TEXTURES_DIR.mkdir(parents=True, exist_ok=True)


def generate_knit_normal_map(size=512):
    """Vertical ribbed knit normal map for collar & sweater texture."""
    x = np.linspace(0, 48 * math.pi, size)
    y = np.linspace(0, 24 * math.pi, size)
    xx, yy = np.meshgrid(x, y)
    h = np.sin(xx) * 0.45 + np.sin(yy * 2.0 + np.sin(xx) * 0.4) * 0.25
    dy, dx = np.gradient(h)
    scale = 2.8
    nx, ny, nz = -dx * scale, -dy * scale, np.ones_like(dx)
    norm = np.sqrt(nx * nx + ny * ny + nz * nz)
    rgb = np.stack([
        ((nx / norm) * 0.5 + 0.5) * 255,
        ((ny / norm) * 0.5 + 0.5) * 255,
        ((nz / norm) * 0.5 + 0.5) * 255,
    ], axis=-1).astype(np.uint8)
    img = Image.fromarray(rgb, mode="RGB").filter(ImageFilter.GaussianBlur(0.4))
    img.save(TEXTURES_DIR / "ribbed_knit_norm.png", optimize=True)


def draw_flat_garment(
    filename: str,
    base_hex: str,
    collar_hex: str,
    accent_stripes: bool = False,
    v_neck_placket: bool = False,
    long_sleeve: bool = False,
):
    """Draw a studio-clean 512x640 flat-lay garment on pure white background for CatVTON."""
    W, H = 512, 640
    img = Image.new("RGB", (W, H), (255, 255, 255))
    draw = ImageDraw.Draw(img)

    def hex_rgb(hx):
        hx = hx.lstrip("#")
        return tuple(int(hx[i:i + 2], 16) for i in (0, 2, 4))

    base = hex_rgb(base_hex)
    collar_col = hex_rgb(collar_hex)
    shadow = tuple(max(0, int(c * 0.82)) for c in base)
    highlight = tuple(min(255, int(c * 1.12 + 12)) for c in base)

    # Torso + sleeves silhouette polygon (clean flat-lay proportions)
    if long_sleeve:
        poly = [
            (196, 86), (112, 118), (34, 340), (74, 358), (138, 226),
            (142, 540), (370, 540), (374, 226), (438, 358), (478, 340),
            (400, 118), (316, 86), (256, 108),
        ]
    else:
        poly = [
            (196, 86), (108, 122), (56, 250), (112, 276), (144, 212),
            (144, 540), (368, 540), (368, 212), (400, 276), (456, 250),
            (404, 122), (316, 86), (256, 108),
        ]

    draw.polygon(poly, fill=base)

    # Subtle vertical shading & natural chest drape lines for realism
    overlay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    od = ImageDraw.Draw(overlay)
    od.line([(165, 220), (156, 510)], fill=(*shadow, 70), width=12)
    od.line([(347, 220), (356, 510)], fill=(*shadow, 70), width=12)
    od.ellipse([(180, 140), (332, 340)], fill=(*highlight, 28))

    if accent_stripes:
        # Sporty white graphic swirl & shoulder stripes inspired by knit reference
        od.line([(180, 102), (104, 134), (44, 336)], fill=(248, 250, 252, 235), width=11)
        od.line([(332, 102), (408, 134), (468, 336)], fill=(248, 250, 252, 235), width=11)
        od.arc([(168, 185), (298, 430)], start=110, end=20, fill=(248, 250, 252, 235), width=14)
        od.arc([(292, 240), (392, 460)], start=170, end=340, fill=(248, 250, 252, 235), width=13)

    # Ribbed crew-neck collar ring
    od.arc([(184, 58), (328, 152)], start=0, end=180, fill=(*collar_col, 255), width=22)
    # Inner back neck shadow
    od.chord([(196, 62), (316, 134)], start=0, end=180, fill=(*shadow, 245))

    if v_neck_placket:
        od.rectangle([(246, 138), (266, 220)], fill=(*collar_col, 255))

    # Bottom hem rib
    od.rectangle([(142, 520), (370, 542)], fill=(*shadow, 180))

    overlay = overlay.filter(ImageFilter.GaussianBlur(0.8))
    img = Image.alpha_composite(img.convert("RGBA"), overlay).convert("RGB")
    img.save(GARMENTS_DIR / filename, optimize=True)


if __name__ == "__main__":
    generate_knit_normal_map(512)
    draw_flat_garment("royal-knit.png", "#0b4ce5", "#083bb5", accent_stripes=True, long_sleeve=True)
    draw_flat_garment("tee-navy.png", "#1e293b", "#141d2b")
    draw_flat_garment("tee-white.png", "#f1f5f9", "#cbd5e1")
    draw_flat_garment("oxford-blue.png", "#38bdf8", "#0284c7", v_neck_placket=True, long_sleeve=True)
    draw_flat_garment("polo-charcoal.png", "#334155", "#1e293b", v_neck_placket=True)
    draw_flat_garment("hoodie-cream.png", "#f5e6b3", "#d6c58b", long_sleeve=True)
    print("Generated all flat garment assets & knit textures!")
