# Setup script for Local CatVTON AI Virtual Try-On on NVIDIA RTX 3060 (6GB VRAM)
# Run inside repository root:
#   powershell -ExecutionPolicy Bypass -File scripts/setup_catvton_rtx3060.ps1

$ErrorActionPreference = "Stop"

# Route HuggingFace model cache (~7-9 GB) to ASCII path on D: to protect C: disk space
$hfCache = if ($env:HF_HOME) { $env:HF_HOME } else { "D:\hf_cache" }
$env:HF_HOME = $hfCache
New-Item -ItemType Directory -Force -Path $hfCache | Out-Null
Write-Host "Using HF_HOME=$hfCache" -ForegroundColor Cyan

Write-Host "`n=== [1/5] Checking .venv Python 3.11 ===" -ForegroundColor Cyan
$venvPy = ".\.venv\Scripts\python.exe"
if (-not (Test-Path $venvPy)) {
    Write-Error "Khong tim thay .venv\Scripts\python.exe! Hay kich hoat hoac tao .venv Python 3.11 truoc."
    exit 1
}
& $venvPy --version

Write-Host "`n=== [2/5] Replacing CPU torch with PyTorch CUDA 12.4 for RTX 3060 ===" -ForegroundColor Cyan
& $venvPy -m pip install --upgrade pip
& $venvPy -m pip uninstall -y torch torchvision | Out-Host
& $venvPy -m pip install torch torchvision --index-url https://download.pytorch.org/whl/cu124

Write-Host "`n=== [3/5] Installing CatVTON dependencies (diffusers 0.29.2, accelerate, transformers) ===" -ForegroundColor Cyan
& $venvPy -m pip install "diffusers==0.29.2" "accelerate==0.31.0" "transformers==4.43.3" "huggingface_hub>=0.24.0,<1.0" "safetensors" "einops" "pillow" "opencv-python" "scipy" "fvcore"

Write-Host "`n=== [4/5] Cloning official CatVTON code from HuggingFace Space into external/CatVTON ===" -ForegroundColor Cyan
New-Item -ItemType Directory -Force -Path "external" | Out-Null
if (Test-Path "external\CatVTON") {
    if (-not (Test-Path "external\CatVTON\model\pipeline.py")) {
        Remove-Item -Recurse -Force "external\CatVTON"
    }
}
if (-not (Test-Path "external\CatVTON\model\pipeline.py")) {
    $env:GIT_LFS_SKIP_SMUDGE = "1"
    git clone --depth 1 https://huggingface.co/spaces/zhengchong/CatVTON external\CatVTON
} else {
    Write-Host "external\CatVTON already exists and is valid, skipping clone." -ForegroundColor Yellow
}

if (-not (Test-Path "external\CatVTON\model\pipeline.py")) {
    Write-Error "Khong tim thay external\CatVTON\model\pipeline.py sau khi clone!"
    exit 1
}

Write-Host "`n=== [5/5] Pre-downloading CatVTON + SD-Inpainting + SCHP-LIP weights into $hfCache ===" -ForegroundColor Cyan
& $venvPy -c "import os; from huggingface_hub import snapshot_download; print('HF_HOME =', os.environ.get('HF_HOME')); snapshot_download('zhengchong/CatVTON', allow_patterns=['SCHP/exp-schp-201908261155-lip.pth', 'attn/vitonhd/*']); snapshot_download('booksforcharlie/stable-diffusion-inpainting', allow_patterns=['*.json', '*.txt', '*fp16*.safetensors', 'scheduler/*', 'tokenizer/*', 'text_encoder/*fp16*', 'unet/*fp16*', 'vae/*fp16*']); print('Pre-download OK!')"

Write-Host "`n=== Verification ===" -ForegroundColor Green
& $venvPy -c "import torch, diffusers, accelerate, transformers; print('PyTorch:', torch.__version__, '| CUDA:', torch.cuda.is_available(), '| GPU:', torch.cuda.get_device_name(0) if torch.cuda.is_available() else 'N/A', '| diffusers:', diffusers.__version__, '| transformers:', transformers.__version__)"
Write-Host "`nHoan tat! Bay gio hay khoi dong lai Backend FastAPI de bat tinh nang Mac That AI tren RTX 3060." -ForegroundColor Green
