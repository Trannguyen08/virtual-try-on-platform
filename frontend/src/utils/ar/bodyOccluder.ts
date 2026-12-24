import * as THREE from 'three';

/**
 * Invisible 3D Body Occluder (Depth-Mask Only).
 * Renders before the 3D garment (`renderOrder = 0`, `colorWrite = false`, `depthWrite = true`)
 * so the user's real neck, chin, torso core, and arms naturally occlude the back of the
 * 3D collar and sleeves when rotating or moving.
 */
export class BodyOccluder3D {
  public readonly group: THREE.Group;
  public readonly material: THREE.MeshBasicMaterial;

  constructor() {
    this.material = new THREE.MeshBasicMaterial({
      color: 0x000000,
      colorWrite: false,
      depthWrite: true,
      side: THREE.FrontSide,
    });

    this.group = new THREE.Group();
    this.group.renderOrder = 0;

    // Neck & Lower-Chin Occluder (positioned inside the collar opening of shirt_rigged.glb)
    const neckGeo = new THREE.CylinderGeometry(0.14, 0.16, 0.55, 20);
    const neckMesh = new THREE.Mesh(neckGeo, this.material);
    neckMesh.position.set(0, 0.24, -0.02);
    neckMesh.renderOrder = 0;

    // Inner Chest/Torso Core Occluder (prevents back-wall of 3D shirt from showing through front)
    const torsoGeo = new THREE.CylinderGeometry(0.36, 0.32, 1.15, 20);
    const torsoMesh = new THREE.Mesh(torsoGeo, this.material);
    torsoMesh.scale.set(1.05, 1.0, 0.58);
    torsoMesh.position.set(0, -0.58, -0.05);
    torsoMesh.renderOrder = 0;

    this.group.add(neckMesh, torsoMesh);
  }

  public dispose(): void {
    this.group.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        (obj as THREE.Mesh).geometry.dispose();
      }
    });
    this.material.dispose();
  }
}
