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

export interface HandOcclusionPoint {
  x: number; // Normalized [0, 1] in raw (unmirrored) video coordinates
  y: number;
  elbow?: { x: number; y: number };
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

const occlusionBuffers = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>();

export function compositeGarmentWithBodyMask(
  compCanvas: HTMLCanvasElement,
  threeCanvas: HTMLCanvasElement,
  maskCanvas: HTMLCanvasElement | null,
  hasValidMask: boolean,
  isShirtVisible: boolean,
  _video?: HTMLVideoElement | null,
  handPoints: HandOcclusionPoint[] = [],
  shoulderSpan = .38
): void {
  const compCtx = compCanvas.getContext('2d');
  if (!compCtx) return;

  const cw = compCanvas.width;
  const ch = compCanvas.height;
  compCtx.clearRect(0, 0, cw, ch);

  if (!isShirtVisible) return;

  compCtx.drawImage(threeCanvas, 0, 0, cw, ch);
  if (!maskCanvas || !hasValidMask || !handPoints.length) return;
  let layer = occlusionBuffers.get(compCanvas);
  if (!layer) {
    layer = document.createElement('canvas');
    occlusionBuffers.set(compCanvas, layer);
  }
  if (layer.width !== cw) layer.width = cw;
  if (layer.height !== ch) layer.height = ch;
  const ctx = layer.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, cw, ch);
  ctx.save();
  const radius = Math.max(6, shoulderSpan*cw*.085);
  ctx.lineWidth = 2*radius;
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#fff';
  ctx.fillStyle = '#fff';
  for (const {x, y, elbow} of handPoints) {
    ctx.beginPath();
    if (elbow) {
      ctx.moveTo((1-elbow.x)*cw, elbow.y*ch);
      ctx.lineTo((1-x)*cw, y*ch);
      ctx.stroke();
    } else {
      ctx.arc((1-x)*cw, y*ch, radius, 0, Math.PI*2);
      ctx.fill();
    }
  }
  ctx.globalCompositeOperation = 'destination-in';
  ctx.translate(cw, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(maskCanvas, 0, 0, cw, ch);
  ctx.restore();
  compCtx.save();
  compCtx.globalCompositeOperation = 'destination-out';
  compCtx.drawImage(layer, 0, 0);
  compCtx.restore();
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
