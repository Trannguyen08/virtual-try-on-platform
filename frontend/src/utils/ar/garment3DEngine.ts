import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { BodyOccluder3D } from './bodyOccluder';
import { SpringClothSolver } from './clothPhysics';
import { Pose3DSolveResult } from './pose3DSolver';

export interface Garment3DPreset {
  id: string;
  name: string;
  color: string;
  hexColor: string;
  fabricType: 'cotton' | 'ribbed' | 'heavy';
  tag: string;
  previewImage: string;
}

export const AR_3D_GARMENTS: Garment3DPreset[] = [
  {
    id: 'pro-royal-blue',
    name: 'Áo Thun 3D Xanh Royal',
    color: 'Xanh Royal',
    hexColor: '#0b5ed7',
    fabricType: 'cotton',
    tag: '3D PBR',
    previewImage: '/images/ar-real/real-royal-blue.png',
  },
  {
    id: 'pro-midnight-black',
    name: 'Áo Thun 3D Đen Than',
    color: 'Đen Than',
    hexColor: '#1f2937',
    fabricType: 'heavy',
    tag: 'Best Seller',
    previewImage: '/images/ar-garments/polo-charcoal.png',
  },
  {
    id: 'pro-crimson',
    name: 'Áo Thun 3D Đỏ Đô',
    color: 'Đỏ Đô',
    hexColor: '#9f2b2b',
    fabricType: 'cotton',
    tag: 'Nổi Bật',
    previewImage: '/images/ar-real/real-crimson.png',
  },
  {
    id: 'pro-pastel-sky',
    name: 'Áo Len Gân Xanh Pastel',
    color: 'Xanh Pastel',
    hexColor: '#8ecae6',
    fabricType: 'ribbed',
    tag: 'Len Gân 3D',
    previewImage: '/images/ar-real/real-pastel-sky.png',
  },
  {
    id: 'pro-emerald',
    name: 'Áo Thun 3D Xanh Cổ Vịt',
    color: 'Xanh Cổ Vịt',
    hexColor: '#0b5d5e',
    fabricType: 'cotton',
    tag: 'Mới',
    previewImage: '/images/ar-real/real-sage-mint.png',
  },
  {
    id: 'pro-warm-sand',
    name: 'Áo Thun 3D Be Kem',
    color: 'Be Kem',
    hexColor: '#e5d3b3',
    fabricType: 'ribbed',
    tag: 'Basic',
    previewImage: '/images/ar-real/real-warm-sand.png',
  },
];

/**
 * 3D Pro Garment Engine:
 * - Renders `shirt_rigged.glb` (7-bone SkinnedMesh) with MeshPhysicalMaterial (PBR + Sheen)
 * - Embeds `BodyOccluder3D` (`colorWrite=false`, `depthWrite=true`) so neck & body occlude back-collar
 * - Drives bones via `Pose3DSolveResult` + `SpringClothSolver` secondary fabric physics
 */
export class Garment3DEngine {
  public readonly rootGroup: THREE.Group;
  public readonly occluder: BodyOccluder3D;
  public readonly physics = new SpringClothSolver();

  private shirtModel: THREE.Group | null = null;
  private shirtMesh: THREE.SkinnedMesh | null = null;
  private material: THREE.MeshPhysicalMaterial;

  private bones = new Map<string, THREE.Bone>();
  private restQuats = new Map<string, THREE.Quaternion>();

  private readonly textureLoader = new THREE.TextureLoader();
  private cottonNorm: THREE.Texture | null = null;
  private ribbedNorm: THREE.Texture | null = null;
  private roughMap: THREE.Texture | null = null;

  private readonly smoothPos = new THREE.Vector3();
  private readonly smoothQuat = new THREE.Quaternion();
  private smoothScale = 1;
  private hasSmooth = false;

  private hemiLight: THREE.HemisphereLight;
  private keyLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;

  constructor(scene: THREE.Scene) {
    this.rootGroup = new THREE.Group();
    this.rootGroup.visible = false;
    scene.add(this.rootGroup);

    this.occluder = new BodyOccluder3D();
    this.rootGroup.add(this.occluder.group);

    this.material = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#0b5ed7'),
      roughness: 0.86,
      metalness: 0.02,
      sheen: 0.78,
      sheenRoughness: 0.52,
      sheenColor: new THREE.Color('#ffffff'),
      side: THREE.DoubleSide,
    });

    this.hemiLight = new THREE.HemisphereLight(0xffffff, 0x334155, 1.35);
    this.keyLight = new THREE.DirectionalLight(0xfff8f0, 1.65);
    this.keyLight.position.set(1.5, 2.2, 3.0);
    this.rimLight = new THREE.DirectionalLight(0x38bdf8, 0.75);
    this.rimLight.position.set(-2.0, 1.0, -1.5);
    scene.add(this.hemiLight, this.keyLight, this.rimLight);
  }

  public async init(initialPreset: Garment3DPreset): Promise<void> {
    const loadTex = (url: string, rep = 10) =>
      new Promise<THREE.Texture>((resolve) => {
        this.textureLoader.load(
          url,
          (t) => {
            t.wrapS = THREE.RepeatWrapping;
            t.wrapT = THREE.RepeatWrapping;
            t.repeat.set(rep, rep);
            resolve(t);
          },
          undefined,
          () => resolve(new THREE.Texture())
        );
      });

    [this.cottonNorm, this.ribbedNorm, this.roughMap] = await Promise.all([
      loadTex('/textures/fabric/cotton_weave_norm.png', 14),
      loadTex('/textures/fabric/ribbed_knit_norm.png', 10),
      loadTex('/textures/fabric/cotton_roughness.png', 12),
    ]);

    const loader = new GLTFLoader();
    const gltf = await loader.loadAsync('/models/shirt_rigged.glb');
    this.shirtModel = gltf.scene;

    this.shirtModel.traverse((child) => {
      if ((child as THREE.Bone).isBone) {
        const b = child as THREE.Bone;
        this.bones.set(b.name, b);
        this.restQuats.set(b.name, b.quaternion.clone());
      }
      if ((child as THREE.SkinnedMesh).isMesh) {
        const m = child as THREE.SkinnedMesh;
        m.material = this.material;
        m.renderOrder = 1;
        m.frustumCulled = false;
        this.shirtMesh = m;
      }
    });

    this.shirtModel.position.set(0, -0.02, 0);
    this.rootGroup.add(this.shirtModel);
    this.applyPreset(initialPreset);
  }

  public applyPreset(preset: Garment3DPreset): void {
    this.material.color.set(preset.hexColor);
    if (preset.fabricType === 'ribbed' && this.ribbedNorm) {
      this.material.normalMap = this.ribbedNorm;
      this.material.normalScale.set(0.65, 0.65);
      this.material.roughness = 0.90;
    } else if (this.cottonNorm) {
      this.material.normalMap = this.cottonNorm;
      this.material.normalScale.set(preset.fabricType === 'heavy' ? 0.55 : 0.40, 0.40);
      this.material.roughness = preset.fabricType === 'heavy' ? 0.92 : 0.84;
    }
    if (this.roughMap) {
      this.material.roughnessMap = this.roughMap;
    }
    this.material.needsUpdate = true;
  }

  public updateRoomLighting(sampleCtx: CanvasRenderingContext2D, video: HTMLVideoElement): void {
    sampleCtx.drawImage(video, 0, 0, 32, 18);
    const px = sampleCtx.getImageData(0, 0, 32, 18).data;
    let r = 0;
    let g = 0;
    let b = 0;
    const count = px.length / 4;
    for (let i = 0; i < px.length; i += 4) {
      r += px[i];
      g += px[i + 1];
      b += px[i + 2];
    }
    const lum = Math.max(0.35, Math.min(1.1, (0.299 * r + 0.587 * g + 0.114 * b) / count / 255));
    const maxC = Math.max(1, Math.max(r, g, b));

    this.keyLight.color.setRGB(0.65 + 0.35 * (r / maxC), 0.65 + 0.35 * (g / maxC), 0.65 + 0.35 * (b / maxC));
    this.keyLight.intensity = 1.0 + lum * 0.9;
    this.hemiLight.intensity = 0.9 + lum * 0.6;
  }

  public setVisible(visible: boolean): void {
    this.rootGroup.visible = visible;
    if (!visible) {
      this.hasSmooth = false;
      this.physics.reset();
    }
  }

  public updateFromPose(pose: Pose3DSolveResult, dtSec: number): void {
    if (!pose.valid || !this.shirtModel) {
      this.setVisible(false);
      return;
    }

    if (!this.hasSmooth) {
      this.smoothPos.copy(pose.position);
      this.smoothQuat.copy(pose.chestQuaternion);
      this.smoothScale = pose.scale;
      this.hasSmooth = true;
    } else {
      this.smoothPos.lerp(pose.position, 0.35);
      this.smoothQuat.slerp(pose.chestQuaternion, 0.32);
      this.smoothScale += (pose.scale - this.smoothScale) * 0.30;
    }

    const phys = this.physics.step(this.smoothPos, pose.leftArmLiftRad, pose.rightArmLiftRad, dtSec);

    this.rootGroup.position.copy(this.smoothPos);
    this.rootGroup.scale.setScalar(this.smoothScale);

    const swayQuat = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(phys.swayPitch, 0, phys.swayRoll, 'YXZ')
    );
    this.rootGroup.quaternion.copy(this.smoothQuat).multiply(swayQuat);

    const armL = this.bones.get('upper_arm.L');
    const restL = this.restQuats.get('upper_arm.L');
    if (armL && restL) {
      const deltaL = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), phys.sleeveLagL * 0.55);
      armL.quaternion.copy(restL).multiply(deltaL);
    }

    const armR = this.bones.get('upper_arm.R');
    const restR = this.restQuats.get('upper_arm.R');
    if (armR && restR) {
      const deltaR = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -phys.sleeveLagR * 0.55);
      armR.quaternion.copy(restR).multiply(deltaR);
    }

    if (this.shirtMesh) {
      this.shirtMesh.visible = true;
    }
    this.rootGroup.visible = true;
  }

  public dispose(): void {
    this.occluder.dispose();
    this.material.dispose();
    this.cottonNorm?.dispose();
    this.ribbedNorm?.dispose();
    this.roughMap?.dispose();
    if (this.shirtMesh) {
      this.shirtMesh.geometry.dispose();
    }
  }
}
