import type { GarmentAnchors, PantsAnchors } from './clothWarpEngine';
import generatedData from './generatedCutoutAnchors.json';

// Option A (Hybrid) Smart Mirror 2.5D Templates:
// - 4 legacy hand-calibrated real flat-lay photos (photos/*.webp)
// - 4 auto-calibrated clean real flat-lay photos (photos/*.webp)
// - 16 canonical Blender orthographic AR cutouts (ar-cutouts/*.webp, neutral studio lighting)
// Catalog photos in photos/*.webp are NEVER overwritten.
// Size selects Fit AI assessment only; visualScale stays locked at 1.

const regularTee: GarmentAnchors = {
  collarDip: [0.487, 0.295],
  shoulderLeft: [0.236, 0.270],
  shoulderRight: [0.748, 0.270],
  torsoLeftX: 0.197,
  torsoRightX: 0.755,
  armpitY: 0.420,
  pattern: {
    hem: [0.172, 0.826, 0.764],
    cuffs: [[0.055, 0.297, 0.091, 0.438], [0.945, 0.302, 0.880, 0.421]],
    useShaderNeckCutout: true,
    pitDepth: 0.32,
    chestHalf: 0.55,
    hemDrop: 1.38,
    shoulderRise: 0.060,
    drape: { waist: 0.032, flare: 0.039, sleeve: 1.0, lift: 0.055, roundness: 0.07 },
  },
};

const slimTee: GarmentAnchors = {
  collarDip: [0.497, 0.205],
  shoulderLeft: [0.264, 0.221],
  shoulderRight: [0.710, 0.221],
  torsoLeftX: 0.197,
  torsoRightX: 0.778,
  armpitY: 0.361,
  pattern: {
    hem: [0.190, 0.795, 0.823],
    cuffs: [[0.062, 0.259, 0.099, 0.358], [0.937, 0.262, 0.906, 0.357]],
    openNeck: true,
    useShaderNeckCutout: false,
    pitDepth: 0.29,
    chestHalf: 0.535,
    hemDrop: 1.37,
    shoulderRise: 0.067,
    drape: { waist: 0.062, flare: 0.018, sleeve: 0.94, lift: 0.045, roundness: 0.085 },
  },
};

const denimJacket: GarmentAnchors = {
  collarDip: [0.487, 0.371],
  shoulderLeft: [0.230, 0.260],
  shoulderRight: [0.733, 0.260],
  torsoLeftX: 0.256,
  torsoRightX: 0.713,
  armpitY: 0.424,
  longSleeve: true,
  pattern: {
    hem: [0.180, 0.733, 0.770],
    cuffs: [[0.119, 0.815, 0.178, 0.812], [0.885, 0.806, 0.784, 0.813]],
    biceps: [[0.186, 0.400, 0.252, 0.460], [0.798, 0.397, 0.715, 0.460]],
    elbows: [[0.157, 0.519, 0.217, 0.537], [0.832, 0.513, 0.728, 0.540]],
    useShaderNeckCutout: true,
    pitDepth: 0.355,
    chestHalf: 0.58,
    hemDrop: 1.26,
    shoulderRise: 0.022,
    drape: { waist: 0.014, flare: 0.012, sleeve: 1.035, lift: 0.029, roundness: 0.045 },
  },
};

const wideLegPants: PantsAnchors = {
  center: 0.56,
  sourceKneeL: 0.43,
  sourceKneeR: 0.67,
  sourceAnkleL: 0.33,
  sourceAnkleR: 0.69,
  waistSpan: 0.30,
  widthScale: 1.12,
  topOffset: 0.07,
};

const generatedTops = generatedData.tops as unknown as Record<string, GarmentAnchors>;
const generatedPants = generatedData.pants as unknown as Record<string, PantsAnchors>;

export const AR_TOP_TEMPLATES: Record<string, GarmentAnchors> = {
  'studio-tshirt-regular-crew': regularTee,
  'studio-tshirt-slim-fit': slimTee,
  'studio-jacket-denim': denimJacket,
  ...generatedTops,
};

export const AR_PANTS_ANCHORS: Record<string, PantsAnchors> = {
  'studio-pants-wide-leg': wideLegPants,
  ...generatedPants,
};

export const AR_PANTS_TEMPLATES = Object.keys(AR_PANTS_ANCHORS);

export const AR_CUTOUT_IDS = new Set<string>(generatedData.arCutoutIds);

export function visualSizeScale(size?: string): number {
  // Size selects the Fit assessment; camera/body alignment owns visual scale.
  void size;
  return 1;
}

export function catalogCutout(productId: string, fallbackUrl?: string): string {
  if (AR_CUTOUT_IDS.has(productId)) {
    return `/images/fashion-fit/ar-cutouts/${productId}.webp`;
  }
  if (productId.startsWith('studio-')) {
    return `/images/fashion-fit/photos/${productId}.webp`;
  }
  return fallbackUrl || `/images/fashion-fit/photos/${productId}.webp`;
}
