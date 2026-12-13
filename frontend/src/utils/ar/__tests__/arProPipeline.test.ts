import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { solvePose3DForMirror } from '../pose3DSolver';
import { BodyOccluder3D } from '../bodyOccluder';
import { SpringClothSolver } from '../clothPhysics';
import { PoseLandmark } from '../poseTracker';

function makeMockPose(
  leftSh: [number, number, number],
  rightSh: [number, number, number],
  leftElbow: [number, number, number],
  rightElbow: [number, number, number]
): { landmarks: PoseLandmark[]; worldLandmarks: PoseLandmark[] } {
  const landmarks: PoseLandmark[] = Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
    visibility: 0.95,
  }));
  const worldLandmarks: PoseLandmark[] = Array.from({ length: 33 }, () => ({
    x: 0,
    y: 0,
    z: 0,
    visibility: 0.95,
  }));

  landmarks[11] = { x: leftSh[0], y: leftSh[1], z: leftSh[2], visibility: 0.98 };
  landmarks[12] = { x: rightSh[0], y: rightSh[1], z: rightSh[2], visibility: 0.98 };
  landmarks[13] = { x: leftElbow[0], y: leftElbow[1], z: leftElbow[2], visibility: 0.95 };
  landmarks[14] = { x: rightElbow[0], y: rightElbow[1], z: rightElbow[2], visibility: 0.95 };
  landmarks[23] = { x: 0.58, y: 0.85, z: 0, visibility: 0.9 };
  landmarks[24] = { x: 0.42, y: 0.85, z: 0, visibility: 0.9 };

  worldLandmarks[11] = { x: 0.18, y: -0.25, z: leftSh[2], visibility: 0.98 };
  worldLandmarks[12] = { x: -0.18, y: -0.25, z: rightSh[2], visibility: 0.98 };
  worldLandmarks[13] = { x: 0.28, y: 0.02, z: leftElbow[2], visibility: 0.95 };
  worldLandmarks[14] = { x: -0.28, y: 0.02, z: rightElbow[2], visibility: 0.95 };
  worldLandmarks[23] = { x: 0.12, y: 0.25, z: 0, visibility: 0.9 };
  worldLandmarks[24] = { x: -0.12, y: 0.25, z: 0, visibility: 0.9 };

  return { landmarks, worldLandmarks };
}

describe('AR Mirror 3D Pro Pipeline Verification', () => {
  it('TC-AR-SOLVER-001: solves valid finite Quaternions and clamped angles across poses', () => {
    const standing = makeMockPose([0.64, 0.42, 0], [0.36, 0.42, 0], [0.68, 0.65, 0], [0.32, 0.65, 0]);
    const res1 = solvePose3DForMirror(standing.landmarks, standing.worldLandmarks);

    expect(res1.valid).toBe(true);
    expect(Number.isFinite(res1.scale)).toBe(true);
    expect(res1.scale).toBeGreaterThan(0.35);
    expect(res1.chestQuaternion.length()).toBeCloseTo(1.0, 4);
    expect(Number.isNaN(res1.leftArmLiftRad)).toBe(false);
    expect(Number.isNaN(res1.rightArmLiftRad)).toBe(false);

    // Raised arms pose
    const raised = makeMockPose([0.64, 0.42, 0.05], [0.36, 0.42, -0.05], [0.85, 0.40, 0], [0.15, 0.40, 0]);
    const res2 = solvePose3DForMirror(raised.landmarks, raised.worldLandmarks);

    expect(res2.valid).toBe(true);
    expect(res2.leftArmLiftRad).toBeGreaterThan(res1.leftArmLiftRad);
    expect(res2.rightArmLiftRad).toBeGreaterThan(res1.rightArmLiftRad);
    expect(Math.abs(res2.chestEuler.y)).toBeLessThanOrEqual(THREE.MathUtils.degToRad(38) + 1e-4);
  });

  it('TC-AR-OCCLUDER-001: configures invisible depth-only BodyOccluder3D before garment renderOrder', () => {
    const occluder = new BodyOccluder3D();
    expect(occluder.material.colorWrite).toBe(false);
    expect(occluder.material.depthWrite).toBe(true);
    expect(occluder.group.renderOrder).toBe(0);
    expect(occluder.group.children.length).toBeGreaterThanOrEqual(2);
    occluder.dispose();
  });

  it('TC-AR-PHYSICS-001: SpringClothSolver remains bounded and finite under extreme velocity spikes', () => {
    const solver = new SpringClothSolver();
    // Sudden extreme jump
    const s1 = solver.step(new THREE.Vector3(0, 0, 0), 0, 0, 0.016);
    const s2 = solver.step(new THREE.Vector3(10, -10, 0), 1.2, -0.5, 0.016);

    expect(Number.isFinite(s1.swayPitch)).toBe(true);
    expect(Number.isFinite(s2.swayPitch)).toBe(true);
    expect(Number.isFinite(s2.swayRoll)).toBe(true);
    expect(Number.isFinite(s2.sleeveLagL)).toBe(true);
    expect(Math.abs(s2.swayPitch)).toBeLessThanOrEqual(THREE.MathUtils.degToRad(10) + 1e-4);
    expect(Math.abs(s2.swayRoll)).toBeLessThanOrEqual(THREE.MathUtils.degToRad(10) + 1e-4);
  });
});
