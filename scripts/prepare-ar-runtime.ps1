$ErrorActionPreference = 'Stop'

$frontend = Join-Path (Split-Path -Parent $PSScriptRoot) 'frontend'
$packageWasm = Join-Path $frontend 'node_modules/@mediapipe/tasks-vision/wasm'
$runtime = Join-Path $frontend 'public/ar-runtime'

if (-not (Test-Path -LiteralPath $packageWasm -PathType Container)) {
    throw 'Install the frontend dependencies before preparing the AR runtime.'
}

$wasm = Join-Path $runtime 'wasm'
New-Item -ItemType Directory -Path $wasm -Force | Out-Null
Get-ChildItem -LiteralPath $packageWasm -File | ForEach-Object {
    Copy-Item -LiteralPath $_.FullName -Destination $wasm -Force
}

$model = Join-Path $runtime 'pose_landmarker_lite.task'
if (-not (Test-Path -LiteralPath $model -PathType Leaf) -or (Get-Item -LiteralPath $model).Length -eq 0) {
    $url = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task'
    $partial = "$model.download"
    Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $partial
    Move-Item -LiteralPath $partial -Destination $model -Force
}

$foregroundModel = Join-Path $runtime 'selfie_multiclass_256x256.tflite'
if (-not (Test-Path -LiteralPath $foregroundModel -PathType Leaf) -or (Get-Item -LiteralPath $foregroundModel).Length -eq 0) {
    $url = 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite'
    $partial = "$foregroundModel.download"
    Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $partial
    Move-Item -LiteralPath $partial -Destination $foregroundModel -Force
}

Write-Output "AR runtime ready at $runtime"
