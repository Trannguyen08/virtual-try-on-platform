"""Generate photorealistic PBR fabric textures for AR Virtual Try-On.

Creates:
1. cotton_weave_norm.png (512x512 seamless micro-weave normal map: twill / jersey knit pattern)
2. fabric_folds_norm.png (1024x1024 natural anatomical cloth wrinkles & folds normal map)
3. cotton_roughness.png (512x512 organic fiber roughness map)
Output directory: frontend/public/textures/fabric/
"""

import math
import numpy as np
from pathlib import Path
from PIL import Image, ImageFilter

REPO_ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = REPO_ROOT / "frontend/public/textures/fabric"
OUT_DIR.mkdir(parents=True, exist_ok=True)

def generate_seamless_cotton_weave(size=512):
    """Generate high-frequency seamless cotton jersey/twill weave normal map."""
    print(f"[Texture] Generating seamless cotton weave normal map ({size}x{size})...")
    # Base grid pattern of interwoven fibers
    x = np.linspace(0, 16 * math.pi, size)
    y = np.linspace(0, 16 * math.pi, size)
    xx, yy = np.meshgrid(x, y)
    
    # Twill weave height formula: sin(x)*cos(y) + diagonal offset
    h = np.sin(xx * 2.0) * np.cos(yy * 2.0) * 0.4
    h += np.sin(xx * 4.0 + yy * 2.0) * 0.25
    h += np.cos(xx * 2.0 - yy * 4.0) * 0.20
    
    # Add subtle organic noise
    np.random.seed(42)
    noise = np.random.normal(0, 0.08, (size, size))
    h += noise
    
    # Compute Sobel gradients for normal map (tangent space)
    dy, dx = np.gradient(h)
    
    # Normal vector components: (-dx, -dy, 1.0) normalized
    scale = 3.5
    nx = -dx * scale
    ny = -dy * scale
    nz = np.ones_like(nx) * 1.0
    
    length = np.sqrt(nx**2 + ny**2 + nz**2)
    nx /= length
    ny /= length
    nz /= length
    
    # Map from [-1, 1] to [0, 255] RGB
    r = ((nx * 0.5 + 0.5) * 255).astype(np.uint8)
    g = ((ny * 0.5 + 0.5) * 255).astype(np.uint8)
    b = ((nz * 0.5 + 0.5) * 255).astype(np.uint8)
    
    img = Image.fromarray(np.stack([r, g, b], axis=-1), mode='RGB')
    # Soft blur to avoid pixelation
    img = img.filter(ImageFilter.GaussianBlur(radius=0.5))
    
    out_path = OUT_DIR / "cotton_weave_norm.png"
    img.save(out_path, optimize=True)
    print(f"[Texture] Saved: {out_path} ({out_path.stat().st_size // 1024} KB)")

def generate_fabric_folds_normal(size=1024):
    """Process high-resolution folds and drape wrinkles from existing polo normal map."""
    print(f"[Texture] Processing natural fabric folds normal map ({size}x{size})...")
    polo_norm_path = REPO_ROOT / "data/external/mpfb/shirts01/clothes/namuhekam_male_polo_shirt/Polo_Normal_OpenGL.png"
    
    if polo_norm_path.exists():
        im = Image.open(polo_norm_path).convert('RGB')
        im = im.resize((size, size), Image.Resampling.LANCZOS)
        out_path = OUT_DIR / "fabric_folds_norm.png"
        im.save(out_path, optimize=True)
        print(f"[Texture] Converted and saved: {out_path} ({out_path.stat().st_size // 1024} KB)")
    else:
        # Fallback synthetic folds
        x = np.linspace(-1, 1, size)
        y = np.linspace(-1, 1, size)
        xx, yy = np.meshgrid(x, y)
        folds = np.sin(yy * 6.0 + np.sin(xx * 3.0) * 1.2) * 0.3
        dy, dx = np.gradient(folds)
        nx = -dx * 4.0
        ny = -dy * 4.0
        nz = np.ones_like(nx)
        length = np.sqrt(nx**2 + ny**2 + nz**2)
        r = (((nx / length) * 0.5 + 0.5) * 255).astype(np.uint8)
        g = (((ny / length) * 0.5 + 0.5) * 255).astype(np.uint8)
        b = (((nz / length) * 0.5 + 0.5) * 255).astype(np.uint8)
        img = Image.fromarray(np.stack([r, g, b], axis=-1), mode='RGB')
        out_path = OUT_DIR / "fabric_folds_norm.png"
        img.save(out_path, optimize=True)
        print(f"[Texture] Saved fallback folds: {out_path}")

def generate_cotton_roughness(size=512):
    """Generate subtle organic fiber roughness map (grayscale)."""
    np.random.seed(101)
    # Mean roughness around 0.88, standard deviation 0.05
    base = np.random.normal(225, 12, (size, size))
    base = np.clip(base, 190, 255).astype(np.uint8)
    img = Image.fromarray(base, mode='L')
    img = img.filter(ImageFilter.GaussianBlur(radius=1.0))
    out_path = OUT_DIR / "cotton_roughness.png"
    img.save(out_path, optimize=True)
    print(f"[Texture] Saved: {out_path} ({out_path.stat().st_size // 1024} KB)")

if __name__ == "__main__":
    generate_seamless_cotton_weave(512)
    generate_fabric_folds_normal(1024)
    generate_cotton_roughness(512)
    print("[Texture] All photorealistic fabric textures ready!")
