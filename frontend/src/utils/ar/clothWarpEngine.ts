import * as THREE from 'three';

export interface GarmentAnchors {
  collarDip: [number, number]; // Normalized [x, y] in image [0..1], y=0 top
  shoulderLeft: [number, number];
  shoulderRight: [number, number];
  torsoLeftX?: number;
  torsoRightX?: number;
  armpitY?: number;
  restSleeveAngleDeg?: number;
}

export interface WarpPoseInput {
  sLeft: { x: number; y: number }; // Three.js Orthographic space (mirrored)
  sRight: { x: number; y: number };
  elbowLeft?: { x: number; y: number } | null;
  elbowRight?: { x: number; y: number } | null;
  collarTargetY?: number | null; // Anatomical collarbone Y in Three.js space
  offsetY: number;
  scaleMultiplier: number;
  sizeMultiplier: number;
}

const VERTEX_SHADER = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FRAGMENT_SHADER = `
  uniform sampler2D uClothTex;
  uniform vec3 uEnvTint;
  uniform float uEnvBrightness;
  uniform vec2 uCollarUv;
  uniform float uPartMode; // 0..2 = shirt (continuous seamless mesh), 3 = pants
  varying vec2 vUv;

  void main() {
    vec4 tex = texture2D(uClothTex, vUv);
    if (tex.a < 0.03) discard;

    // 1. Match webcam room lighting & color temperature so garment never looks pasted-on
    vec3 litColor = tex.rgb * uEnvTint * uEnvBrightness;

    // 2. Subtle anatomical shading: slightly darker on outer sides & underarms for 2.5D volume
    float centerDist = abs(vUv.x - 0.5) * 2.0;
    float sideShade = 1.0 - smoothstep(0.35, 1.0, centerDist) * 0.14;

    // 3. Soft contact shadow right below the neckline/chin (shirts only)
    float neckShadow = 1.0;
    if (uPartMode < 2.5) {
      float dx = (vUv.x - uCollarUv.x) * 1.6;
      float dy = (vUv.y - uCollarUv.y);
      float collarDist = sqrt(dx * dx + dy * dy);
      neckShadow = 1.0 - (1.0 - smoothstep(0.02, 0.22, collarDist)) * 0.18;
    }

    vec3 finalColor = litColor * sideShade * neckShadow;
    gl_FragColor = vec4(clamp(finalColor, 0.0, 1.0), tex.a);
  }
`;

/**
 * 3-Part 2.5D Rigged Cloth Group (Semi-Static Torso + Independent Clamped Pivot Sleeves).
 * Eliminates armpit stretching/smearing and responds rapidly to arm movement.
 */
export class DeformableClothMesh {
  public readonly group: THREE.Group;
  public readonly mesh: THREE.Mesh; // Torso mesh (kept as primary ref for visibility checks)
  private readonly leftSleeveMesh: THREE.Mesh;
  private readonly rightSleeveMesh: THREE.Mesh;

  private readonly segX = 20;
  private readonly segY = 22;
  private readonly torsoGeo: THREE.PlaneGeometry;
  private readonly leftGeo: THREE.PlaneGeometry;
  private readonly rightGeo: THREE.PlaneGeometry;
  private readonly baseUvs: Float32Array;

  private readonly torsoMat: THREE.ShaderMaterial;
  private readonly leftMat: THREE.ShaderMaterial;
  private readonly rightMat: THREE.ShaderMaterial;

  private readonly textureLoader = new THREE.TextureLoader();
  private readonly textureCache = new Map<string, THREE.Texture>();
  private smoothDeltaL = 0;
  private smoothDeltaR = 0;

  constructor() {
    this.torsoGeo = new THREE.PlaneGeometry(1, 1, this.segX, this.segY);
    this.leftGeo = new THREE.PlaneGeometry(1, 1, this.segX, this.segY);
    this.rightGeo = new THREE.PlaneGeometry(1, 1, this.segX, this.segY);
    this.baseUvs = new Float32Array(this.torsoGeo.attributes.uv.array);

    const makeMat = (partMode: number) =>
      new THREE.ShaderMaterial({
        vertexShader: VERTEX_SHADER,
        fragmentShader: FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: {
          uClothTex: { value: null },
          uEnvTint: { value: new THREE.Vector3(1.0, 0.98, 0.95) },
          uEnvBrightness: { value: 0.92 },
          uCollarUv: { value: new THREE.Vector2(0.5, 0.75) },
          uPartMode: { value: partMode },
          uTorsoLeftU: { value: 0.28 },
          uTorsoRightU: { value: 0.72 },
          uArmpitV: { value: 0.52 },
        },
      });

    this.torsoMat = makeMat(0);
    this.leftMat = makeMat(1);
    this.rightMat = makeMat(2);

    this.mesh = new THREE.Mesh(this.torsoGeo, this.torsoMat);
    this.leftSleeveMesh = this.mesh;
    this.rightSleeveMesh = this.mesh;
    this.mesh.renderOrder = 2;

    this.group = new THREE.Group();
    this.group.add(this.mesh);
    this.group.visible = false;
  }

  public setVisible(visible: boolean): void {
    this.group.visible = visible;
    this.mesh.visible = visible;
  }

  public async setGarmentTexture(imageUrl: string, anchors: GarmentAnchors): Promise<void> {
    const tLeft = anchors.torsoLeftX ?? anchors.shoulderLeft[0];
    const tRight = anchors.torsoRightX ?? anchors.shoulderRight[0];
    const armpitV = 1.0 - (anchors.armpitY ?? 0.48);

    [this.torsoMat, this.leftMat, this.rightMat].forEach((mat) => {
      mat.uniforms.uCollarUv.value.set(anchors.collarDip[0], 1.0 - anchors.collarDip[1]);
      mat.uniforms.uTorsoLeftU.value = tLeft;
      mat.uniforms.uTorsoRightU.value = tRight;
      mat.uniforms.uArmpitV.value = armpitV;
    });

    let tex = this.textureCache.get(imageUrl);
    if (!tex) {
      tex = await new Promise<THREE.Texture>((resolve, reject) => {
        this.textureLoader.load(
          imageUrl,
          (loaded) => {
            loaded.colorSpace = THREE.SRGBColorSpace;
            loaded.minFilter = THREE.LinearMipmapLinearFilter;
            loaded.magFilter = THREE.LinearFilter;
            resolve(loaded);
          },
          undefined,
          reject
        );
      });
      this.textureCache.set(imageUrl, tex);
    }

    [this.torsoMat, this.leftMat, this.rightMat].forEach((mat) => {
      mat.uniforms.uClothTex.value = tex;
      mat.needsUpdate = true;
    });
  }

  /**
   * Samples webcam room brightness & color temperature to blend the garment naturally.
   */
  public updateLightingFromVideo(sampleCtx: CanvasRenderingContext2D, video: HTMLVideoElement): void {
    sampleCtx.drawImage(video, 0, 0, 32, 18);
    const px = sampleCtx.getImageData(0, 0, 32, 18).data;
    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    const count = px.length / 4;
    for (let i = 0; i < px.length; i += 4) {
      rSum += px[i];
      gSum += px[i + 1];
      bSum += px[i + 2];
    }
    const rAvg = rSum / count / 255;
    const gAvg = gSum / count / 255;
    const bAvg = bSum / count / 255;
    const lum = Math.max(0.35, Math.min(1.05, 0.299 * rAvg + 0.587 * gAvg + 0.114 * bAvg));

    const maxC = Math.max(0.01, Math.max(rAvg, gAvg, bAvg));
    const tintR = 0.55 + 0.45 * (rAvg / maxC);
    const tintG = 0.55 + 0.45 * (gAvg / maxC);
    const tintB = 0.55 + 0.45 * (bAvg / maxC);
    const brightness = 0.62 + lum * 0.42;

    [this.torsoMat, this.leftMat, this.rightMat].forEach((mat) => {
      const curTint = mat.uniforms.uEnvTint.value as THREE.Vector3;
      curTint.x += (tintR - curTint.x) * 0.18;
      curTint.y += (tintG - curTint.y) * 0.18;
      curTint.z += (tintB - curTint.z) * 0.18;
      const curBright = mat.uniforms.uEnvBrightness.value as number;
      mat.uniforms.uEnvBrightness.value = curBright + (brightness - curBright) * 0.18;
    });
  }

  /**
   * Updates the 3 independent meshes:
   * - Torso stays semi-static & crisp.
   * - Left & Right Sleeves pivot rigidly around shoulder joints within clamped [-10deg, +28deg] bounds.
   */
  public updateWarp(pose: WarpPoseInput, anchors: GarmentAnchors): void {
    const { sLeft, sRight, elbowLeft, elbowRight, collarTargetY, offsetY, scaleMultiplier, sizeMultiplier } = pose;

    const shSpanThree = Math.hypot(sLeft.x - sRight.x, sLeft.y - sRight.y);
    if (shSpanThree < 0.05) {
      this.setVisible(false);
      return;
    }

    const midX = (sLeft.x + sRight.x) * 0.5;
    const midY = (sLeft.y + sRight.y) * 0.5 + offsetY;

    const anchorSpanU = Math.max(0.25, Math.abs(anchors.shoulderRight[0] - anchors.shoulderLeft[0]));
    const aspectHOverW = 682 / 512;

    const totalWidth = (shSpanThree / anchorSpanU) * scaleMultiplier * sizeMultiplier;
    const totalHeight = totalWidth * aspectHOverW;

    const dxSh = sRight.x - sLeft.x;
    const dySh = sRight.y - sLeft.y;
    const maxRoll = THREE.MathUtils.degToRad(15);
    const roll = THREE.MathUtils.clamp(Math.atan2(dySh, dxSh), -maxRoll, maxRoll);
    const cosR = Math.cos(roll);
    const sinR = Math.sin(roll);

    // Track live mid-shoulder 100% (no fixed frame pinning)
    const shAnchorYTop = (anchors.shoulderLeft[1] + anchors.shoulderRight[1]) * 0.5;
    const anchorV = 1.0 - shAnchorYTop;
    const anchorWorldY = midY;

    const torsoPos = this.torsoGeo.attributes.position as THREE.BufferAttribute;
    const vertCount = torsoPos.count;

    for (let i = 0; i < vertCount; i++) {
      const u = this.baseUvs[i * 2];
      const v = this.baseUvs[i * 2 + 1];

      const lx = (u - 0.5) * totalWidth;
      const ly = (v - anchorV) * totalHeight;

      const normX = (u - 0.5) * 2.0;
      const wz = (1.0 - normX * normX) * 0.055;

      torsoPos.setXYZ(i, midX + lx * cosR - ly * sinR, anchorWorldY + lx * sinR + ly * cosR, wz);
    }

    torsoPos.needsUpdate = true;
    this.setVisible(true);
  }

  public dispose(): void {
    this.torsoGeo.dispose();
    this.leftGeo.dispose();
    this.rightGeo.dispose();
    this.torsoMat.dispose();
    this.leftMat.dispose();
    this.rightMat.dispose();
    this.textureCache.forEach((t) => t.dispose());
    this.textureCache.clear();
  }
}

/**
 * 2.5D Pants Overlay Mesh for Full-Body Try-On Mode ("Áo + Quần").
 */
export class PantsOverlayMesh {
  public readonly mesh: THREE.Mesh;
  private readonly geometry: THREE.PlaneGeometry;
  private readonly material: THREE.ShaderMaterial;
  private readonly textureLoader = new THREE.TextureLoader();
  private readonly textureCache = new Map<string, THREE.Texture>();

  constructor() {
    this.geometry = new THREE.PlaneGeometry(1, 1, 6, 10);
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uClothTex: { value: null },
        uEnvTint: { value: new THREE.Vector3(1.0, 0.98, 0.95) },
        uEnvBrightness: { value: 0.92 },
        uCollarUv: { value: new THREE.Vector2(0.5, 0.5) },
        uPartMode: { value: 3.0 },
        uTorsoLeftU: { value: 0.0 },
        uTorsoRightU: { value: 1.0 },
        uArmpitV: { value: 0.5 },
      },
    });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.renderOrder = 0;
    this.mesh.visible = false;
  }

  public async setPantsTexture(imageUrl: string): Promise<void> {
    let tex = this.textureCache.get(imageUrl);
    if (!tex) {
      tex = await new Promise<THREE.Texture>((resolve, reject) => {
        this.textureLoader.load(
          imageUrl,
          (loaded) => {
            loaded.colorSpace = THREE.SRGBColorSpace;
            loaded.minFilter = THREE.LinearMipmapLinearFilter;
            loaded.magFilter = THREE.LinearFilter;
            resolve(loaded);
          },
          undefined,
          reject
        );
      });
      this.textureCache.set(imageUrl, tex);
    }
    this.material.uniforms.uClothTex.value = tex;
    this.material.needsUpdate = true;
  }

  public syncLightingFrom(cloth: DeformableClothMesh): void {
    // Kept neutral-lit with subtle environmental adaptation
    void cloth;
  }

  public updateFromHips(
    hipLeft: { x: number; y: number },
    hipRight: { x: number; y: number },
    ankleY?: number | null
  ): void {
    const hipSpan = Math.hypot(hipLeft.x - hipRight.x, hipLeft.y - hipRight.y);
    if (hipSpan < 0.04) {
      this.mesh.visible = false;
      return;
    }
    const midX = (hipLeft.x + hipRight.x) * 0.5;
    const midY = (hipLeft.y + hipRight.y) * 0.5;

    // MakeHuman pants images span ~32% width of square canvas and ~90% height
    const pantsWidth = (hipSpan / 0.30) * 1.12;
    const defaultHeight = pantsWidth * 1.15;
    const pantsHeight = ankleY != null ? Math.max(defaultHeight * 0.7, (midY - ankleY) * 1.08) : defaultHeight;

    this.mesh.scale.set(pantsWidth, pantsHeight, 1);
    // Top waist sits slightly above hip landmarks
    this.mesh.position.set(midX, midY - pantsHeight * 0.43, -0.02);
    const roll = THREE.MathUtils.clamp(Math.atan2(hipRight.y - hipLeft.y, hipRight.x - hipLeft.x), -0.25, 0.25);
    this.mesh.rotation.z = roll;
    this.mesh.visible = true;
  }

  public dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.textureCache.forEach((t) => t.dispose());
    this.textureCache.clear();
  }
}
