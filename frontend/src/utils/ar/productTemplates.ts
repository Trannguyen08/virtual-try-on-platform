import type { GarmentAnchors } from './clothWarpEngine';

// UV landmarks in the front-facing Catalog cutouts, shared across sizes.
const tee: GarmentAnchors = {
  collarDip: [.487, .295], shoulderLeft: [.236, .270], shoulderRight: [.748, .270],
  torsoLeftX: .197, torsoRightX: .755, armpitY: .420,
  pattern: {
    hem: [.172, .826, .764],
    cuffs: [[.055, .297, .091, .438], [.945, .302, .88, .421]],
    pitDepth: .32, chestHalf: .55, hemDrop: 1.38,
    shoulderRise: .060,
    drape: { waist: .032, flare: .039, sleeve: 1, lift: .055, roundness: .07 },
  },
};

export const AR_TOP_TEMPLATES: Partial<Record<string, GarmentAnchors>> = {
  'studio-tshirt-regular-crew': tee,
  'studio-tshirt-slim-fit': {
    collarDip: [.497, .205], shoulderLeft: [.264, .221], shoulderRight: [.71, .221],
    torsoLeftX: .197, torsoRightX: .778, armpitY: .361,
    pattern: {
      hem: [.19, .795, .823],
      cuffs: [[.062, .259, .099, .358], [.937, .262, .906, .357]],
      pitDepth: .29, chestHalf: .535, hemDrop: 1.37,
      shoulderRise: .067,
      drape: { waist: .062, flare: .018, sleeve: .94, lift: .045, roundness: .085 },
      openNeck: true,
    },
  },
  'studio-jacket-denim': {
    collarDip: [.487, .371], shoulderLeft: [.230, .26], shoulderRight: [.733, .26],
    torsoLeftX: .256, torsoRightX: .713, armpitY: .424, longSleeve: true,
    pattern: {
      hem: [.18, .733, .77],
      cuffs: [[.119, .815, .178, .812], [.885, .806, .784, .813]],
      biceps: [[.186, .4, .252, .46], [.798, .397, .715, .46]],
      elbows: [[.157, .519, .217, .537], [.832, .513, .728, .54]],
      pitDepth: .355, chestHalf: .58, hemDrop: 1.26,
      shoulderRise: .022,
      drape: { waist: .014, flare: .012, sleeve: 1.035, lift: .029, roundness: .045 },
    },
  },
};

export const AR_PANTS_TEMPLATES = ['studio-pants-wide-leg'];

export function visualSizeScale(size?: string): number {
  const grade = ['XS', 'S', 'M', 'L', 'XL', 'XXL'].indexOf(size?.toUpperCase() ?? '');
  return grade < 0 ? 1 : 1 + (grade - 2) * .025;
}

export function catalogCutout(productId: string): string {
  return `/images/fashion-fit/photos/${productId}.webp`;
}
