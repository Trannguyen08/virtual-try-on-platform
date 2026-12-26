import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { warpTopPanels, type TopPattern, type SleeveMotion } from '../topPanels';
import { DeformableClothMesh, type GarmentAnchors } from '../clothWarpEngine';
import { computePortraitCrop, assessCatVtonFraming } from '../catvtonCapture';
import { selectSingleTopSelection } from '../studioOutfit';
import { ForegroundOcclusion } from '../foregroundOcclusion';
import { AR_TOP_TEMPLATES, AR_PANTS_TEMPLATES, AR_PANTS_ANCHORS, visualSizeScale } from '../productTemplates';

function makeTorsoAndSleeves() {
  const torso = new THREE.PlaneGeometry(1, 1, 40, 48);
  const left = new THREE.PlaneGeometry(1, 1, 12, 28);
  const right = new THREE.PlaneGeometry(1, 1, 12, 28);
  return { torso, left, right };
}

function assertFiniteGeometry(geo: THREE.BufferGeometry) {
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    expect(Number.isFinite(pos.getX(i))).toBe(true);
    expect(Number.isFinite(pos.getY(i))).toBe(true);
    expect(Number.isFinite(pos.getZ(i))).toBe(true);
    expect(Number.isFinite(uv.getX(i))).toBe(true);
    expect(Number.isFinite(uv.getY(i))).toBe(true);
  }
}

describe('Smart Mirror 2.5D Pipeline Verification', () => {
  it('TC-AR-25D-001: covers all 24 Studio products and preserves zero visual size deformation', () => {
    expect(Object.keys(AR_TOP_TEMPLATES).length).toBe(18);
    expect(AR_PANTS_TEMPLATES.length).toBe(6);
    expect(Object.keys(AR_PANTS_ANCHORS).length).toBe(6);
    for (const size of ['XS', 'S', 'M', 'L', 'XL', 'XXL']) {
      expect(visualSizeScale(size)).toBe(1);
    }
  });

  it('TC-AR-25D-002: every AR top template has valid monotonic UV landmarks', () => {
    for (const [, anchors] of Object.entries(AR_TOP_TEMPLATES)) {
      const p = anchors.pattern;
      expect(p).toBeDefined();
      if (!p) continue;
      expect(anchors.collarDip[0]).toBeGreaterThan(anchors.shoulderLeft[0]);
      expect(anchors.collarDip[0]).toBeLessThan(anchors.shoulderRight[0]);
      expect(anchors.shoulderLeft[1]).toBeGreaterThanOrEqual(0);
      expect(anchors.shoulderLeft[1]).toBeLessThan(anchors.armpitY ?? 0.5);
      expect(anchors.armpitY ?? 0.5).toBeLessThan(p.hem[2]);
      expect(p.hem[2]).toBeLessThanOrEqual(1);
      expect(p.hem[0]).toBeLessThan(p.hem[1]);
      for (const side of [0, 1] as const) {
        const cuff = p.cuffs[side];
        for (const coord of cuff) {
          expect(coord).toBeGreaterThanOrEqual(0);
          expect(coord).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it('TC-AR-25D-003: warpTopPanels produces finite vertices and non-empty bounds across poses', () => {
    const template = AR_TOP_TEMPLATES['studio-tshirt-regular-crew'];
    const { torso, left, right } = makeTorsoAndSleeves();
    const state: SleeveMotion[] = [];
    const bounds = { minX: 0, minY: 0, maxX: 0, maxY: 0 };

    const poses = [
      // Seated neutral
      {
        sLeft: { x: -0.42, y: 0.12 },
        sRight: { x: 0.42, y: 0.12 },
        elbowLeft: { x: -0.58, y: -0.35 },
        elbowRight: { x: 0.58, y: -0.35 },
        wristLeft: { x: -0.62, y: -0.78 },
        wristRight: { x: 0.62, y: -0.78 },
        hipLeft: null,
        hipRight: null,
      },
      // Standing with raised arms
      {
        sLeft: { x: -0.26, y: 0.28 },
        sRight: { x: 0.26, y: 0.28 },
        elbowLeft: { x: -0.48, y: 0.36 },
        elbowRight: { x: 0.48, y: 0.36 },
        wristLeft: { x: -0.68, y: 0.55 },
        wristRight: { x: 0.68, y: 0.55 },
        hipLeft: { x: -0.18, y: -0.35 },
        hipRight: { x: 0.18, y: -0.35 },
      },
    ];

    for (const [idx, pose] of poses.entries()) {
      warpTopPanels(
        {
          ...pose,
          timestampMs: 1000 + idx * 100,
          offsetY: -0.03,
          scaleMultiplier: 1.06,
          sizeMultiplier: 1,
        },
        template,
        template.pattern as TopPattern,
        torso,
        [left, right],
        state,
        bounds,
      );
      assertFiniteGeometry(torso);
      assertFiniteGeometry(left);
      assertFiniteGeometry(right);
      expect(bounds.maxX).toBeGreaterThan(bounds.minX);
      expect(bounds.maxY).toBeGreaterThan(bounds.minY);
    }

    // High-shoulder garment check (shoulderV <= 0.14)
    const highShoulder: GarmentAnchors = {
      collarDip: [0.5, 0.11],
      shoulderLeft: [0.22, 0.12],
      shoulderRight: [0.78, 0.12],
      torsoLeftX: 0.22,
      torsoRightX: 0.78,
      armpitY: 0.34,
      pattern: {
        hem: [0.22, 0.78, 0.88],
        cuffs: [[0.06, 0.28, 0.14, 0.38], [0.94, 0.28, 0.86, 0.38]],
        openNeck: true,
        pitDepth: 0.32,
        chestHalf: 0.56,
        hemDrop: 1.4,
      },
    };
    warpTopPanels(
      {
        ...poses[0],
        timestampMs: 1500,
        offsetY: -0.03,
        scaleMultiplier: 1.06,
        sizeMultiplier: 1,
      },
      highShoulder,
      highShoulder.pattern as TopPattern,
      torso,
      [left, right],
      [],
      bounds,
    );
    assertFiniteGeometry(torso);
    expect(bounds.maxX).toBeGreaterThan(bounds.minX);
    expect(bounds.maxY).toBeGreaterThan(bounds.minY);

    torso.dispose();
    left.dispose();
    right.dispose();
  });

  it('TC-AR-25D-004: separates inner top and outerwear renderOrder and shares room lighting', () => {
    const inner = new DeformableClothMesh();
    const outer = new DeformableClothMesh(inner.roomLight, inner.cameraDetail, 3);
    expect(outer.roomLight).toBe(inner.roomLight);
    expect(outer.cameraDetail).toBe(inner.cameraDetail);
    expect(outer.mesh.renderOrder).toBeGreaterThan(inner.mesh.renderOrder);
    expect(outer.group.children.every((child, i) => child.renderOrder > inner.group.children[i].renderOrder)).toBe(true);
    inner.dispose();
    outer.dispose();
  });

  it('TC-AR-25D-005: high-shoulder garments keep monotonically decreasing V (top-to-bottom UV) with no inverted horns', () => {
    const { torso, left, right } = makeTorsoAndSleeves();
    const highShoulder: GarmentAnchors = {
      collarDip: [0.5, 0.11],
      shoulderLeft: [0.22, 0.12],
      shoulderRight: [0.78, 0.12],
      torsoLeftX: 0.22,
      torsoRightX: 0.78,
      armpitY: 0.34,
      pattern: {
        hem: [0.22, 0.78, 0.88],
        cuffs: [[0.06, 0.28, 0.14, 0.38], [0.94, 0.28, 0.86, 0.38]],
        openNeck: true,
        pitDepth: 0.32,
        chestHalf: 0.56,
        hemDrop: 1.4,
      },
    };
    warpTopPanels(
      {
        sLeft: { x: -0.4, y: 0.12 },
        sRight: { x: 0.4, y: 0.12 },
        offsetY: -0.03,
        scaleMultiplier: 1.06,
        sizeMultiplier: 1,
      },
      highShoulder,
      highShoulder.pattern as TopPattern,
      torso,
      [left, right],
      [],
    );
    const cols = torso.parameters.widthSegments + 1;
    const rows = torso.parameters.heightSegments;
    const uv = torso.attributes.uv;
    const midCol = Math.floor(cols / 2);
    for (let r = 1; r <= rows; r++) {
      // Three.js UV.y runs bottom=0 to top=1, so walking down rows must decrease UV.y monotonically
      expect(uv.getY(r * cols + midCol)).toBeLessThanOrEqual(uv.getY((r - 1) * cols + midCol) + 1e-6);
    }
    torso.dispose();
    left.dispose();
    right.dispose();
  });

  it('TC-AR-25D-006: tapers collar lift cleanly to zero at outer shoulders (no square shoulder straps)', () => {
    const { torso, left, right } = makeTorsoAndSleeves();
    const deepCollar: GarmentAnchors = {
      collarDip: [0.5, 0.16],
      shoulderLeft: [0.22, 0.22],
      shoulderRight: [0.78, 0.22],
      torsoLeftX: 0.22,
      torsoRightX: 0.78,
      armpitY: 0.42,
      pattern: {
        topV: 0.06,
        hem: [0.22, 0.78, 0.88],
        cuffs: [[0.06, 0.34, 0.14, 0.42], [0.94, 0.34, 0.86, 0.42]],
        openNeck: true,
        pitDepth: 0.32,
        chestHalf: 0.56,
        hemDrop: 1.4,
      },
    };
    warpTopPanels(
      {
        sLeft: { x: -0.4, y: 0.12 },
        sRight: { x: 0.4, y: 0.12 },
        offsetY: -0.03,
        scaleMultiplier: 1.06,
        sizeMultiplier: 1,
      },
      deepCollar,
      deepCollar.pattern as TopPattern,
      torso,
      [left, right],
      [],
    );
    const cols = torso.parameters.widthSegments + 1;
    const pos = torso.attributes.position;
    const shoulderRow = 10;
    // Outer left & right top edges must stay low/smooth near the sleeve seam (no vertical cliff)
    const leftLift = Math.abs(pos.getY(0) - pos.getY(shoulderRow * cols));
    const rightLift = Math.abs(pos.getY(cols - 1) - pos.getY(shoulderRow * cols + cols - 1));
    expect(leftLift).toBeLessThan(0.08);
    expect(rightLift).toBeLessThan(0.08);
    torso.dispose();
    left.dispose();
    right.dispose();
  });

  it('TC-AR-VTON-001: computes clamped 3:4 portrait crop centered on mirrored shoulders', () => {
    const mockLm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.9 }));
    // Raw unmirrored shoulders around x=0.35 (mirrors to x=0.65 -> 832px on 1280w)
    mockLm[11] = { x: 0.45, y: 0.4, z: 0, visibility: 0.95 };
    mockLm[12] = { x: 0.25, y: 0.4, z: 0, visibility: 0.95 };
    const crop = computePortraitCrop(1280, 720, mockLm);
    expect(crop.sh).toBe(720);
    expect(crop.sw).toBe(540);
    expect(crop.sw / crop.sh).toBeCloseTo(0.75, 3);
    expect(crop.sx).toBeGreaterThanOrEqual(0);
    expect(crop.sx + crop.sw).toBeLessThanOrEqual(1280);
    expect(crop.sx + crop.sw * 0.5).toBeCloseTo(832, 0);
  });

  it('TC-AR-VTON-002: widens portrait crop when seated close so shoulders are not sliced off', () => {
    const closeLm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.9 }));
    // Shoulders span 0.56 of full 1280px frame (= 717px > 540px default 3:4 width!)
    closeLm[11] = { x: 0.78, y: 0.35, z: 0, visibility: 0.95 };
    closeLm[12] = { x: 0.22, y: 0.35, z: 0, visibility: 0.95 };
    const crop = computePortraitCrop(1280, 720, closeLm, 576, 768);
    expect(crop.widenedForShoulders).toBe(true);
    expect(crop.sw).toBeGreaterThan(717);
    expect(crop.sx).toBe(0);
    expect(crop.dstW).toBeLessThanOrEqual(576);
    expect(crop.dstH).toBeLessThanOrEqual(768);

    const framing = assessCatVtonFraming(closeLm, 1280, 720);
    expect(framing.status).toBe('too_close');
    expect(framing.hint.length).toBeGreaterThan(0);
  });

  it('TC-AR-SINGLETOP-001: enforces strictly one active upper garment (inner XOR outer)', () => {
    const innerA = { id: 'inner-a' };
    const outerB = { id: 'outer-b' };
    const empty = { id: '' };

    const s1 = selectSingleTopSelection('outer', outerB, empty, innerA);
    expect(s1.outer?.id).toBe('outer-b');
    expect(s1.inner.id).toBe('');

    const s2 = selectSingleTopSelection('inner', innerA, empty, innerA);
    expect(s2.inner.id).toBe('inner-a');
    expect(s2.outer).toBeNull();

    const s3 = selectSingleTopSelection('outer', null, empty, innerA);
    expect(s3.inner.id).toBe('inner-a');
    expect(s3.outer).toBeNull();
  });

  it('TC-AR-OCCLUSION-001: ForegroundOcclusion matches does not invalidate on wrist count toggle', () => {
    const occ = new ForegroundOcclusion() as any;
    const baseJob = {
      aspect: 9 / 16,
      cuffs: undefined,
      wrists: [{ point: { x: 0.2, y: 0.9, z: -0.2 }, side: 0 }],
    };
    const toggledJob = {
      aspect: 9 / 16,
      cuffs: undefined,
      wrists: [],
    };
    expect(occ.matches(baseJob, toggledJob)).toBe(true);
    expect(occ.matches(baseJob, { ...toggledJob, aspect: 1 })).toBe(false);
  });
});
