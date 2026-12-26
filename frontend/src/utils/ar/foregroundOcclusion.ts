import type { ImageSegmenter } from '@mediapipe/tasks-vision';
import visionUrl from '@mediapipe/tasks-vision?url';
import type { PoseLandmark } from './poseTracker';

const AR_RUNTIME = `${import.meta.env.BASE_URL}ar-runtime`;
// Fixed category order of the bundled MediaPipe Selfie Multiclass model.
// 0=bg, 1=hair, 2=body-skin, 3=face-skin, 4=clothes, 5=accessories
const HAIR = 1;
const BODY_SKIN = 2;
const FACE_SKIN = 3;
const CLOTHES = 4;
const ARM_WRISTS = [15, 16];
type CuffPlane = { x: number; y: number; nx: number; ny: number };
type MaskPose = {
  landmarks: PoseLandmark[];
  cuffs?: CuffPlane[];
  wrists: { point: PoseLandmark; side: number }[];
  speed: number;
  span: number;
  time: number;
  deadline: number;
  aspect: number;
};
export type ShirtBounds = { left: number; right: number; top: number; bottom: number };

function visible(point: PoseLandmark | undefined): point is PoseLandmark {
  return !!point && (point.visibility ?? 0) > 0.6
    && [point.x, point.y, point.z].every(Number.isFinite);
}

export class ForegroundOcclusion {
  private segmenter?: ImageSegmenter;
  private input?: HTMLCanvasElement;
  private mask?: HTMLCanvasElement;
  private generation = 0;
  private previous?: { time: number; landmarks: PoseLandmark[] };
  private pixels?: ImageData;
  private rawAlpha = new Uint8Array(0);
  private tempAlpha = new Uint8Array(0);
  private smoothedAlpha = new Float32Array(0);
  private visited = new Uint8Array(0);
  private queue = new Int32Array(0);
  lastSegmentMs: number | null = null;
  skippedOutside = false;
  expiresAt = -Infinity;
  private worker?: Worker;
  private watchdog?: number;
  private surface?: OffscreenCanvas;
  private ready = false;
  private pending?: MaskPose;
  private received?: { job: MaskPose; width: number; height: number };
  private cached?: MaskPose;
  private buffer?: ArrayBuffer;
  private nextJob = 0;
  private cost = 50;
  private upper = false;
  private completedMs: number | null = null;
  private completedTotal = 0;
  lastTotalMs = 0;
  backend = 'starting';

  async init(upper = false): Promise<void> {
    this.close();
    this.upper = upper;
    if (upper && typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined'
      && typeof OffscreenCanvas.prototype.transferToImageBitmap === 'function') {
      try {
        const worker = this.worker = new Worker(import.meta.env.BASE_URL + 'ar-segmentation.worker.js');
        this.watch(worker, 15000);
        worker.onerror = event => this.fallback(worker, event.message);
        worker.onmessageerror = () => this.fallback(worker, 'Mask transfer failed');
        worker.onmessage = ({ data }) => {
          if (this.worker !== worker) return;
          window.clearTimeout(this.watchdog);
          if (data.error) return this.fallback(worker, data.error);
          if (data.ready) {
            this.ready = true;
            this.backend = 'Worker ' + data.ready;
            this.cost = 50;
            return;
          }
          const job = this.pending;
          this.pending = undefined;
          this.buffer = data.buffer;
          this.ready = !data.switching;
          if (data.switching) this.watch(worker, 15000);
          if (!job || data.ms == null) return;
          this.cost += .35 * (data.ms - this.cost);
          this.completedMs = data.ms;
          // Only the next accepted pose knows whether this result is usable.
          if (data.width && data.buffer && performance.now() < job.deadline) {
            this.received = { job, width: data.width, height: data.height };
          }
          this.completedTotal = performance.now() - job.time;
        };
        worker.postMessage({
          runtime: new URL(AR_RUNTIME, document.baseURI).href,
          vision: new URL(visionUrl, document.baseURI).href,
        });
        return;
      } catch (error) {
        window.clearTimeout(this.watchdog);
        this.worker?.terminate();
        this.worker = undefined;
        console.warn('[AR] Worker unavailable', error);
      }
    }
    await this.initLocal();
  }

  private watch(worker: Worker, ms: number) {
    this.watchdog = window.setTimeout(() => this.fallback(worker, 'Segmentation timeout'), ms);
  }

  private fallback(worker: Worker, error: unknown) {
    if (this.worker !== worker) return;
    window.clearTimeout(this.watchdog);
    worker.terminate();
    this.worker = undefined;
    this.pending = this.cached = undefined;
    this.received = undefined;
    console.warn('[AR] Using rate-limited local segmentation', error);
    void this.initLocal();
  }

  private async initLocal(): Promise<void> {
    this.backend = 'Local CPU';
    const generation = this.generation;
    try {
      const { FilesetResolver, ImageSegmenter } = await import('@mediapipe/tasks-vision');
      const files = await FilesetResolver.forVisionTasks(`${AR_RUNTIME}/wasm`);
      if (generation !== this.generation) return;
      const segmenter = await ImageSegmenter.createFromOptions(files, {
        baseOptions: { modelAssetPath: `${AR_RUNTIME}/selfie_multiclass_256x256.tflite` },
        runningMode: 'VIDEO',
        outputCategoryMask: true,
        outputConfidenceMasks: false,
      });
      if (generation !== this.generation) segmenter.close();
      else this.segmenter = segmenter;
    } catch (error) {
      if (generation === this.generation) console.warn('[AR] Foreground segmentation unavailable', error);
    }
  }

  invalidate(): undefined {
    this.received = undefined;
    this.cached = undefined;
    this.smoothedAlpha.fill(0);
    if (this.pending) this.pending.deadline = -Infinity;
    this.expiresAt = -Infinity;
    return undefined;
  }

  private matches(job: MaskPose, current: MaskPose): boolean {
    // Only reject results whose geometry/aspect no longer matches the active frame.
    // Wrist visibility/count toggling near the bottom webcam edge must NOT drop the mask
    // and cause ON/OFF strobing.
    return job.aspect === current.aspect && !!job.cuffs === !!current.cuffs;
  }

  private dispatch(worker: Worker, video: HTMLVideoElement, job: MaskPose, now: number) {
    if (!this.ready || this.pending || now < this.nextJob || performance.now() >= job.deadline) return;
    const scale = Math.min(1, 320 / Math.max(video.videoWidth, video.videoHeight));
    const width = Math.max(1, Math.round(video.videoWidth * scale));
    const height = Math.max(1, Math.round(video.videoHeight * scale));
    let bitmap: ImageBitmap | undefined;
    try {
      const surface = this.surface ??= new OffscreenCanvas(width, height);
      if (surface.width !== width) surface.width = width;
      if (surface.height !== height) surface.height = height;
      const ctx = surface.getContext('2d');
      if (!ctx) return this.fallback(worker, 'Offscreen 2D unavailable');
      ctx.drawImage(video, 0, 0, width, height);
      bitmap = surface.transferToImageBitmap();
      const buffer = this.buffer;
      worker.postMessage({ bitmap, buffer, time: now, deadline: performance.timeOrigin + job.deadline },
        buffer ? [bitmap, buffer] : [bitmap]);
      this.buffer = undefined;
      this.pending = job;
      this.watch(worker, 3000);
      // Reserve CPU/GPU time for pose. No timer queue or catch-up work.
      const interval = job.speed > .001 ? 48 : 75;
      this.nextJob = now + Math.max(interval, Math.min(450, 1.45 * this.cost));
    } catch (error) {
      bitmap?.close();
      this.fallback(worker, error);
    }
  }

  getMask(
    video: HTMLVideoElement, landmarks: PoseLandmark[] | undefined,
    now: number, presentedAt: number,
    cuffs?: CuffPlane[] | (() => CuffPlane[]),
    shirt?: ShirtBounds,
  ): HTMLCanvasElement | undefined {
    this.skippedOutside = false;
    this.lastSegmentMs = this.completedMs;
    this.lastTotalMs = this.completedTotal;
    this.completedMs = null;
    this.expiresAt = -Infinity;
    if ((!this.segmenter && !this.worker) || !landmarks || !video.videoWidth || !video.videoHeight) return;
    const previous = this.previous;
    this.previous = { time: now, landmarks };

    const left = landmarks[11];
    const right = landmarks[12];
    if (!visible(left) || !visible(right)) return this.invalidate();
    const frontDepth = Math.min(left.z, right.z) - 0.04;
    // Limit how far a hand could have moved while the synchronous models ran.
    const aspect = video.videoHeight / video.videoWidth;
    const span = Math.max(.055, Math.hypot(left.x - right.x, aspect * (left.y - right.y)));
    const wrists = ARM_WRISTS.map((index, side) => ({ point: landmarks[index], side }))
      .filter(({ point }) => visible(point) && point.z < frontDepth
        && point.x >= -.035 && point.x <= 1.035 && point.y >= -.06 && point.y <= 1.06);
    const nose = landmarks[0];
    const hasHeadNearCollar = visible(nose) && nose.y < Math.max(left.y, right.y) + .04;
    if (!wrists.length && !hasHeadNearCollar) return this.invalidate();
    // Conservative rejection only when neither hands nor hair/chin can overlap the shirt.
    if (shirt && !hasHeadNearCollar && wrists.every(({ point, side }) => {
      let x0 = point.x, x1 = point.x, y0 = point.y, y1 = point.y;
      for (const index of [13, 17, 19, 21]) {
        const p = landmarks[index + side];
        if (!visible(p)) return false;
        x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x);
        y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
      }
      const pad = Math.max(.024, .21 * span);
      return x1 + pad < shirt.left || x0 - pad > shirt.right
        || y1 + pad / aspect < shirt.top || y0 - pad / aspect > shirt.bottom;
    })) {
      this.skippedOutside = true;
      return this.invalidate();
    }
    let speed = 0;
    for (const { point, side } of wrists) {
      const prev = previous?.landmarks[15 + side];
      if (!previous || !visible(prev) || now - previous.time > 150) continue;
      const travel = Math.hypot(point.x - prev.x, (point.y - prev.y) * aspect);
      speed = Math.max(speed, travel / span / Math.max(1, now - previous.time));
    }
    const time = Math.min(now, presentedAt);
    const maxAge = this.upper ? 1600 : 400;
    const deadline = time + Math.min(maxAge, Math.max(250, .45 / Math.max(.0003, speed)));
    if (performance.now() >= deadline) {
      // Keep the last temporally smoothed mask alive while waiting for the next worker result
      // rather than flashing the garment back over hair/hands.
      if (this.upper && this.cached && this.mask) {
        this.expiresAt = now + 260;
        return this.mask;
      }
      return this.invalidate();
    }
    // Keep the loss/outside checks above active even while waiting for inference.
    // Without a mask to validate or a new job to send, skip cuff projection.
    if (this.upper && this.worker && !this.received && !this.cached
      && (!this.ready || this.pending || now < this.nextJob)) return;
    const job = { time, deadline, landmarks, wrists, span, speed, aspect,
      cuffs: typeof cuffs === 'function' ? cuffs() : cuffs };
    if (this.upper) {
      // Consume labels before dispatch transfers the same buffer back to the worker.
      const result = this.received;
      this.received = undefined;
      if (result && this.buffer && this.matches(result.job, job)) {
        const found = this.extractSkin(new Uint8Array(this.buffer), result.width, result.height, result.job);
        if (found) {
          this.cached = result.job;
        }
      }
      if (this.worker) {
        this.dispatch(this.worker, video, job, now);
      }
      if (this.worker || now < this.nextJob) {
        if (!this.cached || !this.mask) return;
        this.expiresAt = Math.max(this.cached.deadline, now + 320);
        return this.mask;
      }
      // Compatibility path only. Avoid running two expensive tasks every frame.
      this.nextJob = now + Math.max(100, this.cost * 4);
      this.cached = undefined;
    }
    if (!this.segmenter) return;
    let hasSkin = false;
    try {
      // Bound readback work while preserving the full frame and its aspect.
      const input = this.input ??= document.createElement('canvas');
      const scale = Math.min(1, 320 / Math.max(video.videoWidth, video.videoHeight));
      const inputWidth = Math.max(1, Math.round(video.videoWidth * scale));
      const inputHeight = Math.max(1, Math.round(video.videoHeight * scale));
      if (input.width !== inputWidth) input.width = inputWidth;
      if (input.height !== inputHeight) input.height = inputHeight;
      const inputContext = input.getContext('2d');
      if (!inputContext) return;
      inputContext.drawImage(video, 0, 0, inputWidth, inputHeight);
      const start = performance.now();
      this.segmenter.segmentForVideo(input, now, ({ categoryMask }) => {
        this.lastSegmentMs = performance.now() - start;
        if (!categoryMask || performance.now() >= deadline) return;
        const { width, height } = categoryMask;
        const categories = categoryMask.getAsUint8Array();
        // GPU-backed masks may synchronize on the first CPU read.
        this.lastSegmentMs = performance.now() - start;
        if (performance.now() >= deadline) return;
        hasSkin = this.extractSkin(categories, width, height, job);
      });
      this.lastTotalMs = performance.now() - time;
      if (this.upper) this.cost = performance.now() - start;
    } catch (error) {
      console.warn('[AR] Foreground segmentation failed', error);
      this.close();
      return;
    }
    if (!hasSkin || performance.now() >= deadline) return;
    if (this.upper) this.cached = job;
    this.expiresAt = deadline;
    return this.mask;
  }

  private extractSkin(categories: Uint8Array, width: number, height: number, job: MaskPose): boolean {
    const { cuffs, wrists, landmarks, span, speed } = job;
    let hasSkin = false;
    const mask = this.mask ??= document.createElement('canvas');
    if (mask.width !== width) mask.width = width;
    if (mask.height !== height) mask.height = height;
    const context = mask.getContext('2d');
    if (!context) return false;
    if (this.pixels?.width !== width || this.pixels.height !== height) {
      this.pixels = context.createImageData(width, height);
      this.rawAlpha = new Uint8Array(width * height);
      this.tempAlpha = new Uint8Array(width * height);
      this.smoothedAlpha = new Float32Array(width * height);
      this.visited = new Uint8Array(width * height);
      this.queue = new Int32Array(width * height);
    }
    const { pixels, rawAlpha, tempAlpha, smoothedAlpha, visited, queue } = this;
    pixels.data.fill(0);
    rawAlpha.fill(0);
    if (!cuffs) visited.fill(0);

    // 1. Hair & Face occlusion only (chin/beard/long hair overlapping high collars).
    // Front neck/throat opening is carved deterministically at 60 FPS by the garment
    // shader (useShaderNeckCutout) so no fuzzy low-res BODY_SKIN oval flashes on/off.
    const leftSh = landmarks[11];
    const rightSh = landmarks[12];
    const nose = landmarks[0];
    if (visible(leftSh) && visible(rightSh) && visible(nose)) {
      const shMidY = (leftSh.y + rightSh.y) * 0.5;
      const headCx = nose.x;
      const bandTop = Math.max(0, Math.floor((nose.y - span * 0.65 / job.aspect) * height));
      const bandBottom = Math.min(height - 1, Math.ceil((shMidY + span * 0.24 / job.aspect) * height));
      const bandLeft = Math.max(0, Math.floor((headCx - span * 0.44) * width));
      const bandRight = Math.min(width - 1, Math.ceil((headCx + span * 0.44) * width));
      for (let y = bandTop; y <= bandBottom; y++) {
        const rowOff = y * width;
        for (let x = bandLeft; x <= bandRight; x++) {
          const cat = categories[rowOff + x];
          if (cat === HAIR || cat === FACE_SKIN) {
            rawAlpha[rowOff + x] = 255;
            hasSkin = true;
          }
        }
      }
    }

    // 2. Forearm & Hand occlusion (bare skin + depth-gated sleeved forearm when arm crosses chest).
    const frontDepth = visible(leftSh) && visible(rightSh) ? Math.min(leftSh.z, rightSh.z) - 0.04 : -0.04;
    for (const { point: wrist, side } of wrists) {
      const cuff = cuffs?.[side];
      if (cuff) visited.fill(0);
      const elbow = landmarks[13 + side];
      const fingers = [17, 19, 21].map(i => landmarks[i + side]).filter(visible);
      const palm = cuff && fingers.length ? {
        x: fingers.reduce((sum, finger) => sum + finger.x, 0) / fingers.length,
        y: fingers.reduce((sum, finger) => sum + finger.y, 0) / fingers.length,
      } : wrist;
      const cx = Math.round((wrist.x + palm.x) * .5 * width);
      const cy = Math.round((wrist.y + palm.y) * .5 * height);
      const handPoints = [wrist, ...fingers];
      const pad = Math.max(2 / width, span * .13);
      const handLeft = Math.min(...handPoints.map(p => p.x)) - pad;
      const handRight = Math.max(...handPoints.map(p => p.x)) + pad;
      const handTop = Math.min(...handPoints.map(p => p.y)) - pad / job.aspect;
      const handBottom = Math.max(...handPoints.map(p => p.y)) + pad / job.aspect;

      // Allow sleeved forearm (CLOTHES) inside a tight capsule from elbow -> wrist when arm is clearly in front of torso
      const allowSleevedForearm = !cuff && visible(elbow) && elbow.z < frontDepth + 0.035;
      const capsuleR = Math.max(0.025, span * 0.13);
      const segDx = allowSleevedForearm && elbow ? wrist.x - elbow.x : 0;
      const segDy = allowSleevedForearm && elbow ? (wrist.y - elbow.y) * job.aspect : 0;
      const segLenSq = segDx * segDx + segDy * segDy;
      const inForearmCapsule = (x: number, y: number) => {
        if (!allowSleevedForearm || !elbow || segLenSq < 1e-5) return false;
        const px = (x + 0.5) / width - elbow.x;
        const py = ((y + 0.5) / height - elbow.y) * job.aspect;
        const t = Math.max(0, Math.min(1.08, (px * segDx + py * segDy) / segLenSq));
        const dx = px - t * segDx;
        const dy = py - t * segDy;
        return dx * dx + dy * dy <= capsuleR * capsuleR;
      };

      const exposed = (x: number, y: number) => !cuff ||
        (fingers.length >= 2
          && (x + .5) / width >= handLeft && (x + .5) / width <= handRight
          && (y + .5) / height >= handTop && (y + .5) / height <= handBottom
          && ((x + .5) / width - cuff.x) * cuff.nx + ((y + .5) / height - cuff.y) * cuff.ny >= -.002);
      const validPixel = (idx: number, x: number, y: number) => {
        const cat = categories[idx];
        if (cat === BODY_SKIN) return exposed(x, y);
        if (cat === CLOTHES) return inForearmCapsule(x, y);
        return false;
      };
      const searchRadius = Math.max(3, Math.round(width * Math.min(.035, span * .16)));
      let seed = -1;
      let closest = Infinity;
      for (let y = Math.max(0, cy - searchRadius); y <= Math.min(height - 1, cy + searchRadius); y++) {
        for (let x = Math.max(0, cx - searchRadius); x <= Math.min(width - 1, cx + searchRadius); x++) {
          const index = y * width + x;
          const distance = ((x - cx) / width) ** 2 + ((y - cy) / height) ** 2;
          if (validPixel(index, x, y) && distance < closest) {
            seed = index;
            closest = distance;
          }
        }
      }
      if (seed < 0 || visited[seed] || (speed > .002 && closest > (.09 * span) ** 2)) continue;
      let head = 0;
      let tail = 0;
      queue[tail++] = seed;
      visited[seed] = 1;
      while (head < tail) {
        const index = queue[head++];
        const x = index % width;
        for (let step = 0; step < 4; step++) {
          const next = index + (step === 0 ? -width : step === 1 ? width : step === 2 ? -1 : 1);
          if (next < 0 || next >= visited.length || (next === index - 1 && x === 0)
            || (next === index + 1 && x === width - 1) || visited[next]) continue;
          const nx = next % width;
          const ny = Math.floor(next / width);
          if (!validPixel(next, nx, ny)) continue;
          visited[next] = 1;
          queue[tail++] = next;
        }
      }
      if (tail > width * height * 0.22) continue;
      hasSkin = true;
      for (let i = 0; i < tail; i++) rawAlpha[queue[i]] = 255;
    }

    if (hasSkin) {
      // 3x3 separable feather blur (radius 1 at mask resolution ~= 2.5px at 720p) to soften harsh cutout edges.
      for (let y = 0; y < height; y++) {
        const row = y * width;
        for (let x = 0; x < width; x++) {
          const l = x > 0 ? rawAlpha[row + x - 1] : rawAlpha[row + x];
          const c = rawAlpha[row + x];
          const r = x < width - 1 ? rawAlpha[row + x + 1] : rawAlpha[row + x];
          tempAlpha[row + x] = (l + c * 2 + r) >> 2;
        }
      }
      for (let y = 0; y < height; y++) {
        const row = y * width;
        const up = y > 0 ? (y - 1) * width : row;
        const dn = y < height - 1 ? (y + 1) * width : row;
        for (let x = 0; x < width; x++) {
          const idx = row + x;
          const blurred = (tempAlpha[up + x] + tempAlpha[idx] * 2 + tempAlpha[dn + x]) >> 2;
          // Temporal EMA eliminates flickering when segmentation oscillates in dim rooms.
          const next = smoothedAlpha[idx] * 0.68 + blurred * 0.32;
          smoothedAlpha[idx] = next;
          pixels.data[idx * 4 + 3] = next > 2 ? Math.round(next) : 0;
        }
      }
      context.putImageData(pixels, 0, 0);
      return true;
    }
    // Single noisy dropout frame: gently decay previous smoothed mask instead of hard-cutting to 0.
    let maxVal = 0;
    for (let i = 0; i < smoothedAlpha.length; i++) {
      const next = smoothedAlpha[i] * 0.72;
      smoothedAlpha[i] = next > 2 ? next : 0;
      if (smoothedAlpha[i] > maxVal) maxVal = smoothedAlpha[i];
      pixels.data[i * 4 + 3] = smoothedAlpha[i] > 2 ? Math.round(smoothedAlpha[i]) : 0;
    }
    if (maxVal > 8) {
      context.putImageData(pixels, 0, 0);
      return true;
    }
    return false;
  }

  close(): void {
    this.generation++;
    window.clearTimeout(this.watchdog);
    this.worker?.terminate();
    this.worker = undefined;
    this.pending = this.cached = undefined;
    this.received = undefined;
    this.ready = false;
    this.nextJob = 0;
    this.completedMs = null;
    this.backend = 'starting';
    this.segmenter?.close();
    this.segmenter = undefined;
    this.previous = undefined;
    this.smoothedAlpha.fill(0);
    this.expiresAt = -Infinity;
  }
}
