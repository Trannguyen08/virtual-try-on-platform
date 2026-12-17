import * as THREE from 'three';

export interface ClothPhysicsState {
  swayPitch: number;
  swayRoll: number;
  sleeveLagL: number;
  sleeveLagR: number;
}

/**
 * Spring-Damper Secondary Cloth Physics Solver.
 * Simulates realistic fabric inertia, drape lag, and damped settling
 * on the 3D garment's torso & sleeves without vertex explosion.
 */
export class SpringClothSolver {
  private prevPos = new THREE.Vector3();
  private hasPrev = false;

  private swayPitch = 0;
  private velPitch = 0;

  private swayRoll = 0;
  private velRoll = 0;

  private sleeveLagL = 0;
  private velSleeveL = 0;

  private sleeveLagR = 0;
  private velSleeveR = 0;

  private readonly stiffness = 110;
  private readonly damping = 14;
  private readonly maxSwayRad = THREE.MathUtils.degToRad(10);

  public reset(): void {
    this.hasPrev = false;
    this.swayPitch = 0;
    this.velPitch = 0;
    this.swayRoll = 0;
    this.velRoll = 0;
    this.sleeveLagL = 0;
    this.velSleeveL = 0;
    this.sleeveLagR = 0;
    this.velSleeveR = 0;
  }

  public step(
    currentPos: THREE.Vector3,
    targetArmL: number,
    targetArmR: number,
    dtSec: number
  ): ClothPhysicsState {
    const dt = THREE.MathUtils.clamp(Number.isFinite(dtSec) ? dtSec : 1 / 60, 0.001, 0.05);

    let vx = 0;
    let vy = 0;
    if (this.hasPrev) {
      vx = THREE.MathUtils.clamp((currentPos.x - this.prevPos.x) / dt, -4, 4);
      vy = THREE.MathUtils.clamp((currentPos.y - this.prevPos.y) / dt, -4, 4);
    }
    this.prevPos.copy(currentPos);
    this.hasPrev = true;

    const targetPitch = THREE.MathUtils.clamp(-vy * 0.035, -this.maxSwayRad, this.maxSwayRad);
    const targetRoll = THREE.MathUtils.clamp(-vx * 0.04, -this.maxSwayRad, this.maxSwayRad);

    [this.swayPitch, this.velPitch] = this.integrateSpring(this.swayPitch, this.velPitch, targetPitch, dt);
    [this.swayRoll, this.velRoll] = this.integrateSpring(this.swayRoll, this.velRoll, targetRoll, dt);

    const safeTargetL = Number.isFinite(targetArmL) ? targetArmL : 0;
    const safeTargetR = Number.isFinite(targetArmR) ? targetArmR : 0;
    [this.sleeveLagL, this.velSleeveL] = this.integrateSpring(this.sleeveLagL, this.velSleeveL, safeTargetL, dt);
    [this.sleeveLagR, this.velSleeveR] = this.integrateSpring(this.sleeveLagR, this.velSleeveR, safeTargetR, dt);

    return {
      swayPitch: THREE.MathUtils.clamp(this.swayPitch, -this.maxSwayRad, this.maxSwayRad),
      swayRoll: THREE.MathUtils.clamp(this.swayRoll, -this.maxSwayRad, this.maxSwayRad),
      sleeveLagL: THREE.MathUtils.clamp(this.sleeveLagL, -0.4, 1.4),
      sleeveLagR: THREE.MathUtils.clamp(this.sleeveLagR, -0.4, 1.4),
    };
  }

  private integrateSpring(val: number, vel: number, target: number, dt: number): [number, number] {
    const force = (target - val) * this.stiffness - vel * this.damping;
    const nextVel = THREE.MathUtils.clamp(vel + force * dt, -15, 15);
    const nextVal = val + nextVel * dt;
    return [nextVal, nextVel];
  }
}
