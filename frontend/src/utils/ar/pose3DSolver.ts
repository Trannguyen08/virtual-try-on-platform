import * as THREE from 'three';
import * as Kalidokit from 'kalidokit';
import { PoseLandmark } from './poseTracker';

export interface Pose3DSolveResult {
  valid: boolean;
  /** Mirrored world-space anchor position for the 3D garment root */
  position: THREE.Vector3;
  /** Uniform scale factor matching user's shoulder span */
  scale: number;
  /** Clamped chest rotation quaternion (mirrors user's yaw/pitch/roll) */
  chestQuaternion: THREE.Quaternion;
  /** Clamped left upper-arm delta angle in radians (outward lift) */
  leftArmLiftRad: number;
  /** Clamped right upper-arm delta angle in radians (outward lift) */
  rightArmLiftRad: number;
  /** Raw chest Euler angles in radians for diagnostics */
  chestEuler: { x: number; y: number; z: number };
}

const MAX_YAW = THREE.MathUtils.degToRad(38);
const MAX_PITCH = THREE.MathUtils.degToRad(22);
const MAX_ROLL = THREE.MathUtils.degToRad(20);
const MIN_ARM_LIFT = THREE.MathUtils.degToRad(-15);
const MAX_ARM_LIFT = THREE.MathUtils.degToRad(75);

/**
 * Solves 3D chest orientation, arm articulation, and perspective placement
 * from MediaPipe 2D landmarks + 3D worldLandmarks using Kalidokit.
 */
export function solvePose3DForMirror(
  landmarks: PoseLandmark[],
  worldLandmarks: PoseLandmark[] | undefined,
  cameraFovDeg: number = 45,
  cameraZ: number = 3.2
): Pose3DSolveResult {
  const identity = new THREE.Quaternion();
  if (!landmarks || landmarks.length < 13) {
    return {
      valid: false,
      position: new THREE.Vector3(),
      scale: 1,
      chestQuaternion: identity,
      leftArmLiftRad: 0,
      rightArmLiftRad: 0,
      chestEuler: { x: 0, y: 0, z: 0 },
    };
  }

  const sL = landmarks[11];
  const sR = landmarks[12];
  if ((sL.visibility ?? 1) < 0.15 || (sR.visibility ?? 1) < 0.15) {
    return {
      valid: false,
      position: new THREE.Vector3(),
      scale: 1,
      chestQuaternion: identity,
      leftArmLiftRad: 0,
      rightArmLiftRad: 0,
      chestEuler: { x: 0, y: 0, z: 0 },
    };
  }

  // Convert normalized [0..1] mirrored landmarks to Perspective view plane at z = 0
  const halfH = Math.tan(THREE.MathUtils.degToRad(cameraFovDeg * 0.5)) * cameraZ;
  const aspect = 16 / 9;
  const halfW = halfH * aspect;

  const leftShScreen = {
    x: (1.0 - sL.x - 0.5) * 2 * halfW,
    y: -(sL.y - 0.5) * 2 * halfH,
  };
  const rightShScreen = {
    x: (1.0 - sR.x - 0.5) * 2 * halfW,
    y: -(sR.y - 0.5) * 2 * halfH,
  };

  const shSpanWorld = Math.hypot(rightShScreen.x - leftShScreen.x, rightShScreen.y - leftShScreen.y);
  const midX = (leftShScreen.x + rightShScreen.x) * 0.5;
  const midY = (leftShScreen.y + rightShScreen.y) * 0.5;

  // shirt_rigged.glb anatomical shoulder span is ~0.88 units; place shirt root so collar aligns with shoulders
  const scale = THREE.MathUtils.clamp(shSpanWorld / 0.88, 0.35, 3.2);

  // Solve 3D spine/arm rotations via Kalidokit when worldLandmarks are available
  let pitch = 0;
  let yaw = 0;
  let roll = Math.atan2(rightShScreen.y - leftShScreen.y, rightShScreen.x - leftShScreen.x);

  let leftArmLiftRad = 0;
  let rightArmLiftRad = 0;

  if (worldLandmarks && worldLandmarks.length >= 25) {
    try {
      const solved = Kalidokit.Pose.solve(worldLandmarks as any, landmarks as any, {
        runtime: 'mediapipe',
        enableLegs: false,
      });

      if (solved && solved.Spine) {
        pitch = THREE.MathUtils.clamp(solved.Spine.x || 0, -MAX_PITCH, MAX_PITCH);
        // Mirror yaw so turning left in mirror turns shirt left naturally
        yaw = THREE.MathUtils.clamp(-(solved.Spine.y || 0), -MAX_YAW, MAX_YAW);
      }

      if (solved && solved.LeftUpperArm) {
        leftArmLiftRad = THREE.MathUtils.clamp(
          Math.abs(solved.LeftUpperArm.z || 0) - 0.25,
          MIN_ARM_LIFT,
          MAX_ARM_LIFT
        );
      }
      if (solved && solved.RightUpperArm) {
        rightArmLiftRad = THREE.MathUtils.clamp(
          Math.abs(solved.RightUpperArm.z || 0) - 0.25,
          MIN_ARM_LIFT,
          MAX_ARM_LIFT
        );
      }
    } catch {
      // Fallback to 2D landmark geometry below if Kalidokit fails on partial pose
    }
  }

  // Direct 2D elbow fallback for responsive arm tracking even when hips are off-screen (desk mode)
  const eL = landmarks[13];
  if (eL && (eL.visibility ?? 0) > 0.25) {
    const ex = (1.0 - eL.x - 0.5) * 2 * halfW;
    const ey = -(eL.y - 0.5) * 2 * halfH;
    const vx = ex - leftShScreen.x;
    const vy = ey - leftShScreen.y;
    if (Math.hypot(vx, vy) > 0.05) {
      const outwardL = Math.atan2(-vx, -vy) - 0.35;
      leftArmLiftRad = THREE.MathUtils.clamp(outwardL, MIN_ARM_LIFT, MAX_ARM_LIFT);
    }
  }

  const eR = landmarks[14];
  if (eR && (eR.visibility ?? 0) > 0.25) {
    const ex = (1.0 - eR.x - 0.5) * 2 * halfW;
    const ey = -(eR.y - 0.5) * 2 * halfH;
    const vx = ex - rightShScreen.x;
    const vy = ey - rightShScreen.y;
    if (Math.hypot(vx, vy) > 0.05) {
      const outwardR = Math.atan2(vx, -vy) - 0.35;
      rightArmLiftRad = THREE.MathUtils.clamp(outwardR, MIN_ARM_LIFT, MAX_ARM_LIFT);
    }
  }

  roll = THREE.MathUtils.clamp(roll, -MAX_ROLL, MAX_ROLL);

  const euler = new THREE.Euler(pitch, yaw, roll, 'YXZ');
  const chestQuaternion = new THREE.Quaternion().setFromEuler(euler);

  return {
    valid: true,
    position: new THREE.Vector3(midX, midY, 0),
    scale,
    chestQuaternion,
    leftArmLiftRad,
    rightArmLiftRad,
    chestEuler: { x: pitch, y: yaw, z: roll },
  };
}
