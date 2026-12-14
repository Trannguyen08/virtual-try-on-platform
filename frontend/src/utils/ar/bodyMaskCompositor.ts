/**
 * Body Silhouette Mask Compositor (Temporally Smoothed).
 * Relies on the garment's own transparent neckline instead of carving a synthetic collar hole,
 * eliminating geometric collar cutouts and edge flicker.
 */

export interface CollarMaskParams {
  midX: number;
  midY: number;
  noseY: number;
  shoulderSpan: number;
}

let _smoothedMask: Float32Array | null = null;
let _smoothedMaskLen = 0;

/**
 * Updates an offscreen mask canvas from a MediaPipe Segmentation Mask
 * with exponential moving average (EMA) temporal smoothing to prevent edge flicker.
 */
export function updateBodyCollarMask(
  maskCanvas: HTMLCanvasElement,
  segMask: { width: number; height: number; getAsFloat32Array: () => Float32Array; close?: () => void },
  _params: CollarMaskParams
): boolean {
  const mw = segMask.width;
  const mh = segMask.height;
  const floatMask = segMask.getAsFloat32Array();
  const total = mw * mh;

  if (!_smoothedMask || _smoothedMaskLen !== total) {
    _smoothedMask = new Float32Array(floatMask);
    _smoothedMaskLen = total;
  } else {
    for (let i = 0; i < total; i++) {
      _smoothedMask[i] = _smoothedMask[i] * 0.72 + floatMask[i] * 0.28;
    }
  }

  if (maskCanvas.width !== mw || maskCanvas.height !== mh) {
    maskCanvas.width = mw;
    maskCanvas.height = mh;
  }

  const mCtx = maskCanvas.getContext('2d');
  if (!mCtx) return false;

  const imgData = mCtx.createImageData(mw, mh);
  const data = imgData.data;

  for (let i = 0; i < total; i++) {
    const pIdx = i * 4;
    const prob = _smoothedMask[i];
    // Soft, slightly generous threshold so studio garment edges stay crisp without background chewing into shoulders
    const bodyAlpha = Math.max(0, Math.min(1, (prob - 0.22) / 0.28));
    data[pIdx] = 255;
    data[pIdx + 1] = 255;
    data[pIdx + 2] = 255;
    data[pIdx + 3] = Math.round(bodyAlpha * 255);
  }

  mCtx.putImageData(imgData, 0, 0);
  if (typeof segMask.close === 'function') {
    segMask.close();
  }
  return true;
}

export function compositeGarmentWithBodyMask(
  compCanvas: HTMLCanvasElement,
  threeCanvas: HTMLCanvasElement,
  foregroundMask: HTMLCanvasElement | undefined,
  isGarmentVisible: boolean,
  shirt?: import('./foregroundOcclusion').ShirtBounds,
): void {
  const compCtx = compCanvas.getContext('2d');
  if (!compCtx) return;

  const cw = compCanvas.width;
  const ch = compCanvas.height;
  compCtx.clearRect(0, 0, cw, ch);

  if (!isGarmentVisible) return;

  // Retain full-frame sampling coordinates; restrict writes to the actual
  // mirrored shirt extent plus an antialias margin when it occupies little space.
  const crop = shirt && (shirt.right - shirt.left) * (shirt.bottom - shirt.top) < .65;
  if (crop && shirt) {
    const pad = 2 + Math.ceil(Math.max(cw / threeCanvas.width, ch / threeCanvas.height));
    compCtx.save();
    compCtx.beginPath();
    compCtx.rect(Math.floor((1 - shirt.right) * cw) - pad, Math.floor(shirt.top * ch) - pad,
      Math.ceil((shirt.right - shirt.left) * cw) + 2 * pad + 1,
      Math.ceil((shirt.bottom - shirt.top) * ch) + 2 * pad + 1);
    compCtx.clip();
  }
  compCtx.drawImage(threeCanvas, 0, 0, cw, ch);
  if (foregroundMask) {
    compCtx.save();
    compCtx.globalCompositeOperation = 'destination-out';
    // The mask is in raw camera coordinates. Match the video CSS mirror once.
    compCtx.translate(cw, 0);
    compCtx.scale(-1, 1);
    compCtx.drawImage(foregroundMask, 0, 0, cw, ch);
    compCtx.restore();
  }
  if (crop) compCtx.restore();
}

/**
 * Generates a binary inpainting mask Blob (white = shirt area to replace, black = preserve head/neck/hands/bg)
 * for CatVTON AI Virtual Try-On from the live maskCanvas.
 */
export async function exportCatVtonClothMaskBlob(
  maskCanvas: HTMLCanvasElement | null,
  fallbackBox?: { midX: number; midY: number; shoulderSpan: number }
): Promise<Blob | null> {
  const out = document.createElement('canvas');
  out.width = 384;
  out.height = 512;
  const ctx = out.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, out.width, out.height);

  if (maskCanvas && maskCanvas.width > 0 && maskCanvas.height > 0) {
    // Draw mirrored binary mask (maskCanvas already has body white with U-collar carved out!)
    ctx.save();
    ctx.translate(out.width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(maskCanvas, 0, 0, out.width, out.height);
    ctx.restore();

    // Slightly dilate white region so AI smoothly replaces undershirt edges
    const raw = ctx.getImageData(0, 0, out.width, out.height);
    const d = raw.data;
    for (let i = 0; i < d.length; i += 4) {
      const v = d[i + 3] > 90 ? 255 : 0;
      d[i] = v;
      d[i + 1] = v;
      d[i + 2] = v;
      d[i + 3] = 255;
    }
    ctx.putImageData(raw, 0, 0);
  } else if (fallbackBox) {
    const cx = (1.0 - fallbackBox.midX) * out.width;
    const cy = (fallbackBox.midY + fallbackBox.shoulderSpan * 0.35) * out.height;
    const rx = Math.max(60, fallbackBox.shoulderSpan * 0.65 * out.width);
    const ry = Math.max(90, fallbackBox.shoulderSpan * 0.85 * out.height);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, 2 * Math.PI);
    ctx.fill();
  }

  return new Promise((resolve) => out.toBlob((blob) => resolve(blob), 'image/png'));
}
