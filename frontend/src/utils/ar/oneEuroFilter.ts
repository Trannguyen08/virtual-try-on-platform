/**
 * One Euro Filter (1€ Filter) implementation for low-latency, jitter-free AR pose tracking.
 * Reference: Casiez, G., Roussel, N. and Vogel, D. (2012). 1 € Filter: A Simple Speed-based
 * Low-pass Filter for Noisy Input in Human-Computer Interaction. ACM CHI 2012.
 */

class LowPassFilter {
  private y: number | null = null;
  private s: number | null = null;

  filter(value: number, alpha: number): number {
    if (this.y === null) {
      this.s = value;
      this.y = value;
      return value;
    }
    this.y = alpha * value + (1.0 - alpha) * (this.s ?? value);
    this.s = this.y;
    return this.y;
  }

  hasLast(): boolean {
    return this.y !== null;
  }

  last(): number {
    return this.y ?? 0;
  }

  reset(): void {
    this.y = null;
    this.s = null;
  }
}

export class OneEuroFilter {
  private minCutoff: number;
  private beta: number;
  private dCutoff: number;
  private xFilter: LowPassFilter;
  private dxFilter: LowPassFilter;
  private lastTime: number | null = null;
  private previousInput = 0;

  /**
   * @param minCutoff Minimum cutoff frequency in Hz (smaller = smoother when static, e.g. 1.0)
   * @param beta Speed coefficient (larger = faster tracking during quick movements, e.g. 0.01)
   * @param dCutoff Cutoff frequency for the derivative filter in Hz (default: 1.0)
   */
  constructor(minCutoff: number = 1.0, beta: number = 0.01, dCutoff: number = 1.0) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
    this.xFilter = new LowPassFilter();
    this.dxFilter = new LowPassFilter();
  }

  private alpha(rate: number, cutoff: number): number {
    const tau = 1.0 / (2.0 * Math.PI * cutoff);
    const te = 1.0 / rate;
    return 1.0 / (1.0 + tau / te);
  }

  filter(value: number, timestampMs: number, span?: number): number {
    if (this.lastTime !== null && timestampMs === this.lastTime) return this.xFilter.last();
    if (this.lastTime !== null && (timestampMs < this.lastTime || timestampMs - this.lastTime > 300)) this.reset();
    if (this.lastTime === null) {
      this.lastTime = timestampMs;
      this.previousInput = value;
      return this.xFilter.filter(value, 1.0);
    }

    const dt = Math.max((timestampMs - this.lastTime) / 1000.0, 1e-4);
    this.lastTime = timestampMs;
    const rate = 1.0 / dt;

    // Estimate derivative (velocity)
    const prevX = this.xFilter.last();
    // A filtered position contains the previous frame's lag. Differentiating
    // against it makes the response oscillate as the garment catches up.
    const dx = (value - (span ? this.previousInput : prevX)) * rate;
    this.previousInput = value;
    const edx = this.dxFilter.filter(dx, this.alpha(rate, span ? 4 : this.dCutoff));

    // Dynamic cutoff based on velocity
    // Respond to motion in shoulder spans, not absolute screen coordinates.
    // Saturate smoothly. Keep the static dead band for landmark noise.
    const speed = span ? Math.max(0, Math.abs(edx) / span - .12) : 0;
    const cutoff = this.minCutoff + this.beta * Math.abs(edx) + 9 * speed / (speed + 1.6);
    return this.xFilter.filter(value, this.alpha(rate, cutoff));
  }

  reset(): void {
    this.xFilter.reset();
    this.dxFilter.reset();
    this.lastTime = null;
  }

  setParams(minCutoff: number, beta: number): void {
    this.minCutoff = minCutoff;
    this.beta = beta;
  }
}

export interface Point3D {
  x: number;
  y: number;
  z: number;
}

/**
 * Multi-dimensional 3D Landmark OneEuroFilter.
 */
export class Landmark3DFilter {
  private fx: OneEuroFilter;
  private fy: OneEuroFilter;
  private fz: OneEuroFilter;

  constructor(minCutoff: number = 1.0, beta: number = 0.02) {
    this.fx = new OneEuroFilter(minCutoff, beta);
    this.fy = new OneEuroFilter(minCutoff, beta);
    this.fz = new OneEuroFilter(minCutoff, beta);
  }

  filter(pt: Point3D, timestampMs: number, span?: number): Point3D {
    return {
      x: this.fx.filter(pt.x, timestampMs, span),
      y: this.fy.filter(pt.y, timestampMs, span),
      z: this.fz.filter(pt.z, timestampMs),
    };
  }

  reset(): void {
    this.fx.reset();
    this.fy.reset();
    this.fz.reset();
  }

  setParams(minCutoff: number, beta: number): void {
    this.fx.setParams(minCutoff, beta);
    this.fy.setParams(minCutoff, beta);
    this.fz.setParams(minCutoff, beta);
  }
}
