import type { ImageSegmenter } from '@mediapipe/tasks-vision';
import visionUrl from '@mediapipe/tasks-vision?url';
import type { PoseLandmark } from './poseTracker';

const AR_RUNTIME = `${import.meta.env.BASE_URL}ar-runtime`;
// Fixed category order of the bundled MediaPipe Selfie Multiclass model.
const BODY_SKIN = 2;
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
    if (this.pending) this.pending.deadline = -Infinity;
    this.expiresAt = -Infinity;
    return undefined;
  }

  private matches(job: MaskPose, current: MaskPose): boolean {
    if (performance.now() >= job.deadline || !!job.cuffs !== !!current.cuffs
      || job.aspect !== current.aspect || job.wrists.length !== current.wrists.length) return false;
    const tolerance = Math.min(.022, .075 * current.span);
    for (const [i, wrist] of current.wrists.entries()) {
      if (job.wrists[i].side !== wrist.side) return false;
      for (const index of [13, 15, 17, 19, 21]) {
        const a = job.landmarks[index + wrist.side], b = current.landmarks[index + wrist.side];
        if (visible(a) !== visible(b)) return false;
        if (visible(a) && visible(b) && Math.hypot(a.x - b.x, (a.y - b.y) * current.aspect) > tolerance) return false;
      }
      const a = job.cuffs?.[wrist.side], b = current.cuffs?.[wrist.side];
      if (a && b && (Math.hypot(a.x - b.x, (a.y - b.y) * current.aspect) > tolerance
        || a.nx * b.nx + a.ny * b.ny < .97)) return false;
    }
    return true;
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
    if (!wrists.length) return this.invalidate();
    // Conservative rejection only. Never clip a mask to this box. Include both
    // forearms, not just wrists, and fall through on uncertain finger landmarks.
    if (shirt && wrists.every(({ point, side }) => {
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
    const maxAge = this.upper ? 180 : 95;
    const deadline = time + Math.min(maxAge, Math.max(38, .16 / Math.max(.001, speed)));
    if (performance.now() >= deadline) return this.invalidate();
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
          this.cached = performance.now() < result.job.deadline ? result.job : undefined;
        } else if (this.cached && !this.matches(this.cached, job)) {
          this.cached = undefined;
        }
      } else if (this.cached && !this.matches(this.cached, job)) {
        this.cached = undefined;
      }
      if (this.worker) {
        this.dispatch(this.worker, video, job, now);
      }
      if (this.worker || now < this.nextJob) {
        if (!this.cached) return;
        this.expiresAt = this.cached.deadline;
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
      this.visited = new Uint8Array(width * height);
      this.queue = new Int32Array(width * height);
    }
    const { pixels, visited, queue } = this;
    pixels.data.fill(0);
    if (!cuffs) visited.fill(0);
    for (const { point: wrist, side } of wrists) {
      const cuff = cuffs?.[side];
      if (cuff) visited.fill(0);
      const fingers = [17, 19, 21].map(i => landmarks[i + side]).filter(visible);
      const palm = cuff && fingers.length ? {
        x: fingers.reduce((sum, finger) => sum + finger.x, 0) / fingers.length,
        y: fingers.reduce((sum, finger) => sum + finger.y, 0) / fingers.length,
      } : wrist;
      const cx = Math.round((wrist.x + palm.x) * .5 * width);
      const cy = Math.round((wrist.y + palm.y) * .5 * height);
      // A cuff half-plane alone is unbounded: skin connected to the hand can
      // extend into the neck/chest and erase the jacket. Constrain only
      // segmented pixels to the observed hand, never paint a geometric hole.
      const handPoints = [wrist, ...fingers];
      const pad = Math.max(2 / width, span * .13);
      const handLeft = Math.min(...handPoints.map(p => p.x)) - pad;
      const handRight = Math.max(...handPoints.map(p => p.x)) + pad;
      const handTop = Math.min(...handPoints.map(p => p.y)) - pad / job.aspect;
      const handBottom = Math.max(...handPoints.map(p => p.y)) + pad / job.aspect;
      // Only segmented skin beyond the actual cuff can cover a long sleeve.
      const exposed = (x: number, y: number) => !cuff ||
        (fingers.length >= 2
          && (x + .5) / width >= handLeft && (x + .5) / width <= handRight
          && (y + .5) / height >= handTop && (y + .5) / height <= handBottom
          && ((x + .5) / width - cuff.x) * cuff.nx + ((y + .5) / height - cuff.y) * cuff.ny >= -.002);
      const searchRadius = Math.max(3, Math.round(width * Math.min(.035, span * .16)));
      let seed = -1;
      let closest = Infinity;
      for (let y = Math.max(0, cy - searchRadius); y <= Math.min(height - 1, cy + searchRadius); y++) {
        for (let x = Math.max(0, cx - searchRadius); x <= Math.min(width - 1, cx + searchRadius); x++) {
          const index = y * width + x;
          const distance = ((x - cx) / width) ** 2 + ((y - cy) / height) ** 2;
          if (categories[index] === BODY_SKIN && distance < closest && exposed(x, y)) {
            seed = index;
            closest = distance;
          }
        }
      }
      // A remote skin component is not a safe substitute for a moving hand.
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
            || (next === index + 1 && x === width - 1) || visited[next]
            || categories[next] !== BODY_SKIN || !exposed(next % width, Math.floor(next / width))) continue;
          visited[next] = 1;
          queue[tail++] = next;
        }
      }
      // Reject a merged body/face component instead of opening a large hole.
      if (tail > width * height * 0.22) continue;
      hasSkin = true;
      for (let i = 0; i < tail; i++) pixels.data[queue[i] * 4 + 3] = 255;
    }
    if (hasSkin) context.putImageData(pixels, 0, 0);
    return hasSkin;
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
    this.expiresAt = -Infinity;
  }
}
