import type { PoseLandmark } from './poseTracker';

export interface PortraitCropBox {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  /** Destination rectangle inside the target 3:4 canvas (aspect-preserving, never chops shoulders). */
  dstX: number;
  dstY: number;
  dstW: number;
  dstH: number;
  /** True when the user is seated close enough that the crop had to widen beyond 3:4. */
  widenedForShoulders: boolean;
}

export interface CatVtonFramingStatus {
  status: 'ok' | 'too_close' | 'no_pose';
  shoulderSpanRatio: number;
  hint: string;
}

/**
 * Checks whether the user is seated at a good distance for CatVTON upper-body inference.
 */
export function assessCatVtonFraming(
  landmarks: PoseLandmark[] | null | undefined,
  videoW = 1280,
  videoH = 720,
): CatVtonFramingStatus {
  void videoW;
  void videoH;
  const lSh = landmarks?.[11];
  const rSh = landmarks?.[12];
  if (
    !lSh || !rSh ||
    (lSh.visibility ?? 0) < 0.25 || (rSh.visibility ?? 0) < 0.25 ||
    !Number.isFinite(lSh.x + rSh.x)
  ) {
    return {
      status: 'no_pose',
      shoulderSpanRatio: 0,
      hint: 'Giữ rõ 2 vai và phần thân trên trong khung hình trước khi chụp AI.',
    };
  }
  const spanRatio = Math.abs(lSh.x - rSh.x);
  if (spanRatio > 0.46) {
    return {
      status: 'too_close',
      shoulderSpanRatio: spanRatio,
      hint: 'Đang ngồi khá gần — lùi nhẹ ~0.7–1.2m để thấy trọn 2 vai và thân áo cho ảnh AI rõ hơn.',
    };
  }
  return {
    status: 'ok',
    shoulderSpanRatio: spanRatio,
    hint: '',
  };
}

/**
 * Computes a shoulder-aware portrait crop inside the mirrored webcam frame.
 * When seated close enough that a narrow 3:4 crop would slice off the shoulders/sleeves,
 * widens the horizontal crop smoothly and places it top-aligned inside the 3:4 canvas
 * so CatVTON always sees both shoulders and upper sleeves.
 */
export function computePortraitCrop(
  videoW: number,
  videoH: number,
  landmarks?: PoseLandmark[] | null,
  targetW = 576,
  targetH = 768,
): PortraitCropBox {
  const safeW = Math.max(1, Math.round(videoW));
  const safeH = Math.max(1, Math.round(videoH));
  const targetAspect = targetW / targetH;

  let sw = safeW;
  let sh = safeH;
  if (safeW / safeH > targetAspect) {
    sw = Math.min(safeW, Math.round(safeH * targetAspect));
  } else {
    sh = Math.min(safeH, Math.round(safeW / targetAspect));
  }

  let centerX = safeW * 0.5;
  let widenedForShoulders = false;
  const lSh = landmarks?.[11];
  const rSh = landmarks?.[12];
  if (
    lSh && rSh &&
    (lSh.visibility ?? 0) > 0.25 && (rSh.visibility ?? 0) > 0.25 &&
    Number.isFinite(lSh.x + rSh.x)
  ) {
    // Raw webcam coordinates are unmirrored; mirror horizontally to match screen space
    const mirroredMid = 1.0 - (lSh.x + rSh.x) * 0.5;
    centerX = mirroredMid * safeW;
    const shoulderPx = Math.abs(lSh.x - rSh.x) * safeW;
    if (shoulderPx > sw * 0.56) {
      const desiredW = Math.min(safeW, Math.round(shoulderPx / 0.50));
      if (desiredW > sw) {
        sw = desiredW;
        sh = Math.min(safeH, Math.round(sw / targetAspect));
        widenedForShoulders = true;
      }
    }
  }

  const sx = Math.max(0, Math.min(safeW - sw, Math.round(centerX - sw * 0.5)));
  const sy = Math.max(0, Math.min(safeH - sh, Math.round((safeH - sh) * 0.5)));

  const scale = Math.min(targetW / sw, targetH / sh);
  const dstW = Math.max(1, Math.round(sw * scale));
  const dstH = Math.max(1, Math.round(sh * scale));
  const dstX = Math.round((targetW - dstW) * 0.5);
  // Keep head/shoulders near the top when padded horizontally so upper body matches training framing
  const dstY = widenedForShoulders ? 0 : Math.round((targetH - dstH) * 0.5);

  return { sx, sy, sw, sh, dstX, dstY, dstW, dstH, widenedForShoulders };
}

/**
 * Captures a clean mirrored 3:4 portrait frame from the live webcam video.
 */
export async function capturePortraitForCatVton(
  video: HTMLVideoElement,
  landmarks?: PoseLandmark[] | null,
  targetW = 576,
  targetH = 768,
): Promise<{ originalDataUrl: string; personBlob: Blob; crop: PortraitCropBox }> {
  const vw = video.videoWidth || 1280;
  const vh = video.videoHeight || 720;
  const crop = computePortraitCrop(vw, vh, landmarks, targetW, targetH);

  // First mirror full video horizontally into a temp canvas so crop.sx aligns identically with screen space
  const mirrored = document.createElement('canvas');
  mirrored.width = vw;
  mirrored.height = vh;
  const mCtx = mirrored.getContext('2d');
  if (!mCtx) throw new Error('Không khởi tạo được canvas chụp ảnh.');
  mCtx.translate(vw, 0);
  mCtx.scale(-1, 1);
  mCtx.drawImage(video, 0, 0, vw, vh);

  const out = document.createElement('canvas');
  out.width = targetW;
  out.height = targetH;
  const ctx = out.getContext('2d');
  if (!ctx) throw new Error('Không khởi tạo được canvas xuất ảnh 3:4.');
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(mirrored, crop.sx, crop.sy, crop.sw, crop.sh, crop.dstX, crop.dstY, crop.dstW, crop.dstH);

  const originalDataUrl = out.toDataURL('image/png');
  const personBlob = await new Promise<Blob>((resolve, reject) => {
    out.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Không mã hóa được ảnh chân dung 3:4.'))),
      'image/png',
    );
  });
  return { originalDataUrl, personBlob, crop };
}

/**
 * Builds an anatomical white-on-black garment inpainting mask (576x768) directly
 * from live MediaPipe Pose landmarks. Works reliably in dim rooms, close-up shots,
 * and even bare-skin frames where SCHP-LIP fails to detect upper clothes.
 */
export async function buildPoseGarmentMaskBlob(
  landmarks: PoseLandmark[] | null | undefined,
  crop: PortraitCropBox,
  videoW: number,
  videoH: number,
  isLongSleeve: boolean,
  targetW = 576,
  targetH = 768,
): Promise<Blob | null> {
  const out = document.createElement('canvas');
  out.width = targetW;
  out.height = targetH;
  const ctx = out.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, targetW, targetH);

  const toCanvas = (pt: PoseLandmark | undefined, minVis = 0.25) => {
    if (!pt || (pt.visibility ?? 0) < minVis || !Number.isFinite(pt.x + pt.y)) return null;
    const mx = (1.0 - pt.x) * videoW;
    const my = pt.y * videoH;
    const sxScale = targetW / 576;
    const syScale = targetH / 768;
    const dx = crop.dstX * sxScale;
    const dy = crop.dstY * syScale;
    const dw = crop.dstW * sxScale;
    const dh = crop.dstH * syScale;
    return {
      x: dx + ((mx - crop.sx) / crop.sw) * dw,
      y: dy + ((my - crop.sy) / crop.sh) * dh,
    };
  };

  const lSh = toCanvas(landmarks?.[11], 0.25);
  const rSh = toCanvas(landmarks?.[12], 0.25);
  const nose = toCanvas(landmarks?.[0], 0.25);
  const lEl = toCanvas(landmarks?.[13], 0.20);
  const rEl = toCanvas(landmarks?.[14], 0.20);
  const lWr = toCanvas(landmarks?.[15], 0.20);
  const rWr = toCanvas(landmarks?.[16], 0.20);
  const lHip = toCanvas(landmarks?.[23], 0.20);
  const rHip = toCanvas(landmarks?.[24], 0.20);

  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#ffffff';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (lSh && rSh) {
    // Ensure ordered left -> right in canvas space
    const leftSh = lSh.x <= rSh.x ? lSh : rSh;
    const rightSh = lSh.x <= rSh.x ? rSh : lSh;
    const span = Math.max(80, Math.hypot(rightSh.x - leftSh.x, rightSh.y - leftSh.y));
    const shMidX = (leftSh.x + rightSh.x) * 0.5;
    const shMidY = (leftSh.y + rightSh.y) * 0.5;

    const topY = Math.max(0, shMidY - span * 0.14);
    const botY = lHip && rHip
      ? Math.min(targetH, Math.max(lHip.y, rHip.y) + span * 0.35)
      : targetH;
    const padX = span * 0.28;
    const leftX = Math.max(0, leftSh.x - padX);
    const rightX = Math.min(targetW, rightSh.x + padX);

    // 1. Torso quad
    ctx.beginPath();
    ctx.moveTo(leftX, topY);
    ctx.lineTo(rightX, topY);
    ctx.lineTo(Math.min(targetW, rightX + span * 0.08), botY);
    ctx.lineTo(Math.max(0, leftX - span * 0.08), botY);
    ctx.closePath();
    ctx.fill();

    // 2. Sleeve strokes
    const sleeveW = span * (isLongSleeve ? 0.38 : 0.42);
    ctx.lineWidth = sleeveW;
    const drawArm = (sh: { x: number; y: number }, el: { x: number; y: number } | null, wr: { x: number; y: number } | null) => {
      if (!el) return;
      ctx.beginPath();
      ctx.moveTo(sh.x, sh.y + span * 0.06);
      if (isLongSleeve) {
        ctx.lineTo(el.x, el.y);
        if (wr) ctx.lineTo(wr.x, wr.y);
      } else {
        ctx.lineTo(
          sh.x + (el.x - sh.x) * 0.65,
          sh.y + (el.y - sh.y) * 0.65,
        );
      }
      ctx.stroke();
    };
    drawArm(lSh, lEl, lWr);
    drawArm(rSh, rEl, rWr);

    // 3. Protect head, face, hair, and upper chin strictly above collarbone
    ctx.fillStyle = '#000000';
    const headCx = nose ? nose.x : shMidX;
    const chinBottomY = nose
      ? Math.max(nose.y + span * 0.16, shMidY - span * 0.05)
      : shMidY - span * 0.05;
    const headCy = chinBottomY * 0.48;
    const headRx = span * 0.36;
    const headRy = Math.max(40, chinBottomY - headCy);
    ctx.beginPath();
    ctx.ellipse(headCx, headCy, headRx, headRy, 0, 0, Math.PI * 2);
    ctx.fill();

    // 4. Protect hands on long-sleeve mode so fingers stay crisp
    if (isLongSleeve) {
      const handR = span * 0.12;
      for (const wr of [lWr, rWr]) {
        if (!wr) continue;
        ctx.beginPath();
        ctx.arc(wr.x, wr.y, handR, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else {
    // Wide anatomical 3:4 fallback when pose landmarks are unavailable
    ctx.beginPath();
    ctx.ellipse(targetW * 0.5, targetH * 0.68, targetW * 0.46, targetH * 0.44, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#000000';
    ctx.beginPath();
    ctx.ellipse(targetW * 0.5, targetH * 0.14, targetW * 0.22, targetH * 0.18, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  return await new Promise<Blob | null>((resolve) => {
    out.toBlob((blob) => resolve(blob), 'image/png');
  });
}
