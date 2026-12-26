import * as THREE from 'three';
import { warpTopPanels, type TopPattern, type SleeveMotion } from './topPanels';

export interface GarmentAnchors {
  pattern?: TopPattern;
  collarDip: [number, number]; // Normalized [x, y] in image [0..1], y=0 top
  shoulderLeft: [number, number];
  shoulderRight: [number, number];
  torsoLeftX?: number;
  torsoRightX?: number;
  armpitY?: number;
  restSleeveAngleDeg?: number;
  longSleeve?: boolean;
}

export interface PantsAnchors {
  center: number;
  sourceKneeL: number;
  sourceKneeR: number;
  sourceAnkleL: number;
  sourceAnkleR: number;
  waistSpan: number;
  widthScale: number;
  topOffset: number;
}

export interface WarpPoseInput {
  timestampMs?: number;
  shoulderDepth?: number;
  sLeft: { x: number; y: number }; // Three.js Orthographic space (mirrored)
  sRight: { x: number; y: number };
  elbowLeft?: { x: number; y: number } | null;
  elbowRight?: { x: number; y: number } | null;
  wristLeft?: Point | null;
  wristRight?: Point | null;
  hipLeft?: Point | null;
  hipRight?: Point | null;
  collarTargetY?: number | null; // Anatomical collarbone Y in Three.js space
  face?: Point | null;
  chestToShoulder?: number;
  offsetY: number;
  scaleMultiplier: number;
  sizeMultiplier: number;
}

type Point = { x: number; y: number };
type Limb = { knee: Point; ankle: Point };

function limbOffset(progress: number, reach: number, joint: Point, tip?: Point | null): Point {
  const t = THREE.MathUtils.clamp(progress, 0, 1);
  if (!tip) return { x: joint.x * t, y: joint.y * t };
  const a = Math.min(t / reach, 1);
  const b = Math.max(0, (t - reach) / (1 - reach));
  return { x: joint.x * a + (tip.x - joint.x) * b, y: joint.y * a + (tip.y - joint.y) * b };
}

// Filter associated RGB and coverage together, including generated mip levels.
// Upload in encoded space so WebGL won't decode the premultiplied bytes as sRGB.
function prepareCutout(texture: THREE.Texture): THREE.Texture {
  texture.colorSpace = THREE.NoColorSpace;
  texture.premultiplyAlpha = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

const VERTEX_SHADER = `
  varying vec2 vUv;
  varying vec2 vPanel;
  attribute vec2 panelUv;
  #ifdef TOP_SURFACE
    uniform vec4 uForm; // turn, left/right lift, shoulder transition length
    uniform vec4 uAxis;
    uniform float uPartMode;
    uniform vec2 uCollarUv;
    varying vec3 vSurface;
  #endif
  void main() {
    vUv = uv;
    vPanel = panelUv;
    #ifdef TOP_SURFACE
      float side = clamp((uv.x - uCollarUv.x) * 3.4, -1.0, 1.0);
      vSurface = vec3(side, .045 * side * side, 1.0);
      if (uForm.w > 0.0) {
        // Same photo-space response on both sides of the armhole. Only rotate
        // the light across the sleeve once the section has left the seam.
        float lift = side < 0.0 ? uForm.y : uForm.z;
        float facing = side + .32 * uForm.x * (1.0 - side * side);
        vSurface = vec3(facing, .045 * facing * facing, 1.0 - .52 * lift);
        if (uPartMode > .5) {
          float along = 1.0 - panelUv.y;
          float crossArm = 1.0 - 2.0 * panelUv.x;
          vec2 axis = mix(uAxis.xy, uAxis.zw, smoothstep(.36, .64, along));
          float blend = smoothstep(0.0, uForm.w, along);
          float underside = .5 - .5 * axis.y * crossArm;
          float rolloff = .064 * crossArm * crossArm + .030 * underside;
          vSurface.xy = mix(vSurface.xy, vec2(axis.x * crossArm, rolloff), blend);
        }
      }
    #endif
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FRAGMENT_SHADER = `
  uniform sampler2D uClothTex;
  uniform vec2 uCameraDetail; // subpixel softness, display-space noise amplitude
  uniform vec4 uLight; // exposure, warmth, contrast, light from screen right
  uniform float uTorsoLeftU;
  uniform float uTorsoRightU;
  uniform float uArmpitV;
  uniform vec2 uShoulderHem;
  uniform vec2 uCollarUv;
  uniform float uCollarHalfW;
  uniform float uPartMode; // 0..2 = shirt (continuous seamless mesh), 3 = pants
  uniform float uOpening;
  #ifdef TOP_SURFACE
    varying vec3 vSurface;
  #endif
  varying vec2 vUv;
  varying vec2 vPanel;

  float softSpot(vec2 delta, vec2 radii) {
    vec2 d = delta / radii;
    return 1.0 - smoothstep(0.0, 1.0, dot(d, d));
  }

  void main() {
    vec4 tex = texture2D(uClothTex, vUv);
    // Compact screen-space footprint. Never fade the shared torso/sleeve UVs.
    #if __VERSION__ >= 300
    vec2 dx = dFdx(vUv);
    vec2 dy = dFdy(vUv);
    float edgeWeight = smoothstep(.04, .65, fwidth(tex.a));
    float blend = max(edgeWeight * .52, uCameraDetail.x);
    if (blend > .01 && tex.a > .001) {
      vec2 a = .42 * (dx + dy);
      vec2 b = .42 * (dx - dy);
      vec4 nearby = textureGrad(uClothTex, vUv + a, dx, dy)
                  + textureGrad(uClothTex, vUv - a, dx, dy)
                  + textureGrad(uClothTex, vUv + b, dx, dy)
                  + textureGrad(uClothTex, vUv - b, dx, dy);
      tex = mix(tex, .25 * nearby, blend);
    }
    #endif
    // Return to straight, linear RGB for the existing light and normal blending.
    vec3 encoded = clamp(tex.rgb / max(tex.a, .001), 0.0, 1.0);
    tex.rgb = mix(encoded / 12.92, pow((encoded + .055) / 1.055, vec3(2.4)),
                  step(vec3(.04045), encoded));
    tex.a *= smoothstep(0.0, .15, tex.a);
    // Camera shows through the front neck opening. Keep the outer rib and lapels.
    // Computed dynamically from uCollarUv.y (no hardcoded garment-specific depth).
    float collarContact = 0.0;
    if (uOpening > 0.5) {
      float down = 1.0 - vUv.y;
      float collarDown = 1.0 - uCollarUv.y;
      float x = abs(vUv.x - uCollarUv.x);
      float radius = max(.042, uCollarHalfW);
      float edge = uOpening < 1.5
        ? collarDown - .064 * pow(x / radius, 2.4)
        : collarDown - .097 * pow(x / radius, 1.18);
      #if __VERSION__ >= 300
      float sideAA = max(.00001, .75 * fwidth(x));
      float neckAA = max(.00001, .75 * fwidth(down - edge));
      #else
      float sideAA = .002;
      float neckAA = .002;
      #endif
      float inside = 1.0 - smoothstep(radius - sideAA, radius + sideAA, x);
      tex.a *= mix(1.0, smoothstep(-neckAA, neckAA, down - edge), inside);
      collarContact = inside * (1.0 - smoothstep(0.0, .024, abs(down - edge)));
    }
    if (tex.a < .004) discard;

    float luminance = dot(tex.rgb, vec3(.2126, .7152, .0722));
    float side = clamp((vUv.x - uCollarUv.x) * 3.4, -1.0, 1.0);
    float facing = side;
    float shade = 0.0;
    #ifdef TOP_SURFACE
    if (uPartMode < 2.5) {
      float seam = side < 0.0 ? uTorsoLeftU : uTorsoRightU;
      vec2 neck = vUv - uCollarUv;
      neck.y -= min(.055, neck.x * neck.x * 5.0);
      float collar = softSpot(neck + vec2(0.0, .009), vec2(.116, .046));
      shade += .095 * (uOpening > .5 ? mix(collar, collarContact, .65) : collar);
      shade += .105 * vSurface.z * softSpot(vUv - vec2(seam, uArmpitV - .012), vec2(.068, .082));
      shade += .038 * softSpot(vUv - vec2(seam, uShoulderHem.x), vec2(.088, .038));
      facing = vSurface.x;
      shade += vSurface.y;
      if (uPartMode > .5) {
        // Original panel coordinates follow the cuff even when the photo UVs bend.
        shade += .075 * (1.0 - smoothstep(.0, .085, vPanel.y));
      } else if (uShoulderHem.y > 0.0) {
        shade += .045 * (1.0 - smoothstep(.0, .038, abs(vUv.y - uShoulderHem.y)));
      }
    }
    #else
      shade = .045 * side * side;
    #endif
    // Reduce extra shading in folds already dark in the source photograph.
    shade *= mix(.36, 1.0, smoothstep(.012, .24, luminance));
    float peak = max(max(tex.r, tex.g), tex.b);
    float chroma = (peak - min(min(tex.r, tex.g), tex.b)) / max(peak, .001);
    float headroom = 1.0 - smoothstep(.42, .96, peak);
    float midtones = smoothstep(.015, .22, luminance) * headroom;
    float contrast = pow(max(luminance, .008) / .18, uLight.z - 1.0);
    float exposure = uLight.x + uLight.w * facing;
    // Reserve positive gain for lit midtones. Keep dark weave and bright prints intact.
    float gain = min(exposure, 1.0) + min(max(exposure - 1.0, 0.0), .11) * midtones;
    gain *= min(contrast, 1.0) + max(contrast - 1.0, 0.0) * headroom;
    gain *= 1.0 - shade;
    // Edge color decontamination: suppress bright studio background halo along semi-transparent cutout borders.
    float borderDecontam = (1.0 - smoothstep(.18, .90, tex.a)) * .48;
    vec3 decontamRgb = tex.rgb * (1.0 - borderDecontam * smoothstep(.28, .92, peak));
    float warmth = uLight.y * headroom * (1.0 - smoothstep(.08, .55, chroma));
    vec3 balance = vec3(1.0 + warmth, 1.0, 1.0 - warmth);
    gl_FragColor = vec4(clamp(decontamRgb * gain * balance, 0.0, 1.0), tex.a);
    #include <colorspace_fragment>
    // Stationary, achromatic grain avoids shimmer and preserves the alpha mask.
    if (uCameraDetail.y > .0001) {
      float grain = fract(52.982 * fract(dot(floor(gl_FragCoord.xy), vec2(.06711, .00584))));
      gl_FragColor.rgb += (grain * 2.0 - 1.0) * uCameraDetail.y * midtones;
    }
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

  private readonly segX = 40;
  private readonly segY = 48;
  private readonly torsoGeo: THREE.PlaneGeometry;
  private readonly leftGeo: THREE.PlaneGeometry;
  private readonly rightGeo: THREE.PlaneGeometry;
  private readonly baseUvs: Float32Array;

  private readonly torsoMat: THREE.ShaderMaterial;
  private readonly leftMat: THREE.ShaderMaterial;
  private readonly rightMat: THREE.ShaderMaterial;

  private readonly textureLoader = new THREE.TextureLoader();
  private readonly textureCache = new Map<string, THREE.Texture>();
  private textureRequest = 0;
  private disposed = false;
  private readonly sleeveState: SleeveMotion[] = [];
  private readonly surface = {
    form: new THREE.Vector4(0, 0, 0, 0),
    axes: [new THREE.Vector4(), new THREE.Vector4()],
  };
  readonly panelBounds = { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  readonly roomLight: THREE.Vector4;
  readonly cameraDetail: THREE.Vector2;
  private lastDetailMs = -Infinity;
  private lastSampleMs = -Infinity;

  constructor(
    roomLight?: THREE.Vector4,
    cameraDetail?: THREE.Vector2,
    layerOrderOffset = 0,
  ) {
    this.roomLight = roomLight ?? new THREE.Vector4(1, 0, 1, 0);
    this.cameraDetail = cameraDetail ?? new THREE.Vector2();
    this.torsoGeo = new THREE.PlaneGeometry(1, 1, this.segX, this.segY);
    this.leftGeo = new THREE.PlaneGeometry(1, 1, 12, 28);
    this.rightGeo = new THREE.PlaneGeometry(1, 1, 12, 28);
    this.baseUvs = new Float32Array(this.torsoGeo.attributes.uv.array);
    for (const geo of [this.torsoGeo, this.leftGeo, this.rightGeo]) {
      geo.setAttribute('panelUv', geo.attributes.uv.clone());
    }

    const makeMat = (partMode: number) =>
      new THREE.ShaderMaterial({
        defines: { TOP_SURFACE: 1 },
        vertexShader: VERTEX_SHADER,
        fragmentShader: FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: {
          uClothTex: { value: null },
          uLight: { value: this.roomLight },
          uCameraDetail: { value: this.cameraDetail },
          uShoulderHem: { value: new THREE.Vector2() },
          uCollarUv: { value: new THREE.Vector2(0.5, 0.75) },
          uCollarHalfW: { value: 0.087 },
          uPartMode: { value: partMode },
          uForm: { value: this.surface.form },
          uAxis: { value: this.surface.axes[partMode === 2 ? 1 : 0] },
          uOpening: { value: 0 },
          uTorsoLeftU: { value: 0.28 },
          uTorsoRightU: { value: 0.72 },
          uArmpitV: { value: 0.52 },
        },
      });

    this.torsoMat = makeMat(0);
    this.leftMat = makeMat(1);
    this.rightMat = makeMat(2);

    this.mesh = new THREE.Mesh(this.torsoGeo, this.torsoMat);
    this.mesh.frustumCulled = false;
    this.leftSleeveMesh = new THREE.Mesh(this.leftGeo, this.leftMat);
    this.rightSleeveMesh = new THREE.Mesh(this.rightGeo, this.rightMat);
    for (const sleeve of [this.leftSleeveMesh, this.rightSleeveMesh]) {
      sleeve.frustumCulled = false;
      sleeve.renderOrder = 3 + layerOrderOffset;
    }
    this.mesh.renderOrder = 2 + layerOrderOffset;

    this.group = new THREE.Group();
    this.group.add(this.mesh, this.leftSleeveMesh, this.rightSleeveMesh);
    this.group.visible = false;
  }

  public setVisible(visible: boolean): void {
    this.group.visible = visible;
    this.mesh.visible = visible;
  }

  /** Project the rendered cuff and a point inside the sleeve into raw camera UVs. */
  public cuffPlanes(camera: THREE.Camera) {
    return [this.leftGeo, this.rightGeo].map(geo => {
      const stride = geo.parameters.widthSegments + 1;
      const last = geo.parameters.heightSegments * stride;
      const project = (index: number) => {
        const p = new THREE.Vector3().fromBufferAttribute(geo.attributes.position, index)
          .applyMatrix4(this.mesh.matrixWorld).project(camera);
        return new THREE.Vector2((1 - p.x) / 2, (1 - p.y) / 2);
      };
      const a = project(last);
      const b = project(last + stride - 1);
      const inner = project(last - 5 * stride + Math.floor(stride / 2));
      const normal = new THREE.Vector2(a.y - b.y, b.x - a.x).normalize();
      if (normal.dot(inner.sub(a)) > 0) normal.negate();
      return { x: a.x, y: a.y, nx: normal.x, ny: normal.y };
    });
  }

  public async setGarmentTexture(imageUrl: string, anchors: GarmentAnchors): Promise<void> {
    const request = ++this.textureRequest;
    this.torsoMat.uniforms.uClothTex.value = null;
    this.setVisible(false);
    if (!imageUrl) return;
    this.sleeveState.length = 0;
    this.surface.form.set(0, 0, 0, 0);
    this.torsoGeo.attributes.uv.array.set(this.baseUvs);
    this.torsoGeo.attributes.uv.needsUpdate = true;
    this.torsoMat.uniforms.uOpening.value = anchors.pattern?.useShaderNeckCutout
      ? (anchors.longSleeve ? 2 : 1) : 0;
    const tLeft = anchors.torsoLeftX ?? anchors.shoulderLeft[0];
    const tRight = anchors.torsoRightX ?? anchors.shoulderRight[0];
    const armpitV = 1.0 - (anchors.armpitY ?? 0.48);

    const collarHalfW = anchors.pattern?.collarHalfW ?? (anchors.longSleeve ? 0.062 : 0.087);
    [this.torsoMat, this.leftMat, this.rightMat].forEach((mat) => {
      mat.uniforms.uCollarUv.value.set(anchors.collarDip[0], 1.0 - anchors.collarDip[1]);
      mat.uniforms.uCollarHalfW.value = collarHalfW;
      mat.uniforms.uTorsoLeftU.value = tLeft;
      mat.uniforms.uTorsoRightU.value = tRight;
      mat.uniforms.uArmpitV.value = armpitV;
      mat.uniforms.uShoulderHem.value.set(
        1 - (anchors.shoulderLeft[1] + anchors.shoulderRight[1]) / 2,
        anchors.pattern ? 1 - anchors.pattern.hem[2] : 0,
      );
    });

    let tex = this.textureCache.get(imageUrl);
    if (!tex) {
      tex = await new Promise<THREE.Texture>((resolve, reject) => {
        this.textureLoader.load(
          imageUrl,
          (loaded) => resolve(prepareCutout(loaded)),
          undefined,
          reject
        );
      });
      if (this.disposed || request !== this.textureRequest) {
        tex.dispose();
        return;
      }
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
  public updateLightingFromVideo(
    sampleCtx: CanvasRenderingContext2D, video: HTMLVideoElement,
    left: Point, right: Point, now: number,
  ): void {
    const elapsed = now - this.lastSampleMs;
    if (elapsed < 125 || !video.videoWidth || !video.videoHeight) return;
    const span = Math.abs(left.x - right.x);
    if (span < .07) return;
    const centerX = (left.x + right.x) / 2;
    const centerY = (left.y + right.y) / 2;
    const { width, height } = sampleCtx.canvas;
    sampleCtx.drawImage(video, 0, 0, width, height);
    const pixels = sampleCtx.getImageData(0, 0, width, height).data;
    const levels: number[] = [];
    const neutral: number[] = [];
    const screenLeft: number[] = [], screenRight: number[] = [];
    const verticalSpan = span * video.videoWidth / video.videoHeight;

    for (let row = 0; row < height; row++) {
      const y = ((row + .5) / height - centerY) / verticalSpan;
      if (y < -.32 || y > .74) continue;
      for (let col = 0; col < width; col++) {
        // Raw webcam pixels run in the opposite direction to the mirror.
        const x = (centerX - (col + .5) / width) / span;
        if (Math.abs(x) > .68 || (y < .06 && Math.abs(x) < .25)) continue;
        const index = (row * width + col) * 4;
        const r = pixels[index], g = pixels[index + 1], b = pixels[index + 2];
        const peak = Math.max(r, g, b);
        const chroma = (peak - Math.min(r, g, b)) / Math.max(1, peak);
        if (peak >= 250 || peak < 16 || chroma > .65) continue;
        const luma = (.213 * r + .715 * g + .072 * b) / 255;
        levels.push(luma);
        if (chroma < .2 && peak > 55) neutral.push((r - b) / peak);
        if (Math.abs(x) > .18 && Math.abs(x) < .65) {
          (x < 0 ? screenLeft : screenRight).push(luma);
        }
      }
    }

    const sort = (values: number[]) => values.sort((a, b) => a - b);
    const median = (values: number[]) => sort(values)[Math.floor(values.length / 2)];
    const { clamp } = THREE.MathUtils;
    const target = this.roomLight.clone();
    if (levels.length >= 10) {
      const middle = median(levels);
      // Reduce the influence of bright backgrounds and white undershirts.
      const brightness = .7 * middle + .3 * levels[Math.floor(levels.length * .3)];
      const spread = levels[Math.floor(levels.length * .8)] - levels[Math.floor(levels.length * .2)];
      target.x = clamp(.92 + (brightness - .48) * .68, .62, 1.12);
      target.z = 1 + clamp((spread - .18) * .065, 0, .024);
      target.y = neutral.length >= 6 ? clamp(median(neutral) * .36, -.065, .065) : 0;
      target.w = 0;
      if (screenLeft.length >= 5 && screenRight.length >= 5) {
        target.w = clamp((median(screenRight) - median(screenLeft)) * .38, -.095, .095);
      }
    }
    // Smooth in elapsed time so the response is similar at different camera rates.
    const weight = 1 - Math.exp(-Math.min(elapsed, 300) / 650);
    this.roomLight.lerp(target, weight);
    this.lastSampleMs = now;
    if (now - this.lastDetailMs >= 250 && video.videoWidth >= width && video.videoHeight >= height) {
      // Native pixels near the shoulder line. The lighting thumbnail loses fine detail.
      const x = clamp(Math.round(centerX * video.videoWidth - width / 2), 0, video.videoWidth - width);
      const y = clamp(Math.round(centerY * video.videoHeight - height / 2), 0, video.videoHeight - height);
      sampleCtx.drawImage(video, x, y, width, height, 0, 0, width, height);
      const crop = sampleCtx.getImageData(0, 0, width, height).data;
      // Green approximates luma here. Use coherent edges for focus and only
      // low-gradient midtones for noise, ignoring clipped pixels.
      let edges = 0, gradient = 0, flat = 0, residual = 0;
      const stride = width * 4;
      for (let row = 1; row < height - 1; row++) {
        for (let col = 1; col < width - 1; col++) {
          const i = row * stride + col * 4 + 1;
          const c = crop[i];
          if (c < 20 || c > 235) continue;
          const l = crop[i - 4], r = crop[i + 4], t = crop[i - stride], b = crop[i + stride];
          const slope = Math.max(Math.abs(l - r), Math.abs(t - b));
          const error = Math.abs(c - (l + r + t + b) * .25);
          if (slope >= 12 && error < slope * .5) {
            edges++;
            gradient += Math.min(slope, 80);
          } else if (slope < 7 && error < 10) {
            flat++;
            residual += error;
          }
        }
      }
      const noise = flat >= 64 ? residual / flat : 0;
      const softness = edges >= 14 ? .32 * (1 - THREE.MathUtils.smoothstep(gradient / edges, 16, 40)) : 0;
      const grain = THREE.MathUtils.smoothstep(noise, 1.5, 4) * (1.5 / 255);
      const rate = 1 - Math.exp(-Math.min(now - this.lastDetailMs, 500) / 950);
      this.cameraDetail.x += (softness - this.cameraDetail.x) * rate;
      this.cameraDetail.y += (grain - this.cameraDetail.y) * rate;
      this.lastDetailMs = now;
    }
  }

  /** Calibrated photos have separate sleeve panels. Other cutouts use the original grid. */
  public updateWarp(pose: WarpPoseInput, anchors: GarmentAnchors, measureBounds = false): void {
    const { sLeft, sRight, elbowLeft, elbowRight, collarTargetY, offsetY, scaleMultiplier, sizeMultiplier } = pose;

    const shSpanThree = Math.hypot(sLeft.x - sRight.x, sLeft.y - sRight.y);
    if (shSpanThree < 0.05) {
      this.setVisible(false);
      return;
    }

    const midX = (sLeft.x + sRight.x) * 0.5;
    const midY = (sLeft.y + sRight.y) * 0.5 + offsetY;

    const anchorSpanU = Math.max(0.25, Math.abs(anchors.shoulderRight[0] - anchors.shoulderLeft[0]));
    const texture = this.torsoMat.uniforms.uClothTex.value as THREE.Texture | null;
    if (!texture) return;
    this.leftSleeveMesh.visible = this.rightSleeveMesh.visible = !!anchors.pattern;
    if (anchors.pattern) {
      warpTopPanels(pose, anchors, anchors.pattern, this.torsoGeo, [this.leftGeo, this.rightGeo], this.sleeveState,
        measureBounds ? this.panelBounds : undefined, this.surface);
      this.setVisible(true);
      return;
    }
    const aspectHOverW = texture.image.height / texture.image.width;

    const totalWidth = (shSpanThree / anchorSpanU) * scaleMultiplier * sizeMultiplier;
    const shoulderToHip = pose.hipLeft && pose.hipRight
      ? midY - (pose.hipLeft.y + pose.hipRight.y) / 2 : 0;
    const photoHeight = totalWidth * aspectHOverW;
    const shoulderToHemUv = anchors.longSleeve ? .51 : .53;
    const totalHeight = shoulderToHip > 0
      ? THREE.MathUtils.clamp(shoulderToHip / shoulderToHemUv, photoHeight * .76, photoHeight * 1.20)
      : photoHeight;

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

      let x = midX + lx * cosR - ly * sinR;
      let y = anchorWorldY + lx * sinR + ly * cosR;
      const left = u < .5;
      const seam = left ? anchors.torsoLeftX ?? .28 : anchors.torsoRightX ?? .72;
      const across = Math.max(0, left ? (seam - u) / seam : (u - seam) / (1 - seam));
      const elbow = left ? elbowLeft : elbowRight;
      const wrist = left ? pose.wristLeft : pose.wristRight;
      const shoulder = left ? sLeft : sRight;
      if (elbow && across > 0) {
        const cuffY = anchors.longSleeve ? .82 : anchors.armpitY ?? .43;
        const down = THREE.MathUtils.clamp((1 - v - shAnchorYTop) / (cuffY - shAnchorYTop), 0, 1);
        const along = anchors.longSleeve ? Math.max(across, down) : across;
        const reach = anchors.longSleeve ? .54 : .45;
        const live = limbOffset(along, reach, {
          x: (elbow.x - shoulder.x) * (anchors.longSleeve ? 1 : .48),
          y: (elbow.y - shoulder.y) * (anchors.longSleeve ? 1 : .48),
        }, anchors.longSleeve && wrist ? { x: wrist.x - shoulder.x, y: wrist.y - shoulder.y } : null);
        const sign = left ? -1 : 1;
        const blend = THREE.MathUtils.smoothstep(across, 0, .65);
        x += blend * THREE.MathUtils.clamp(live.x - sign * totalWidth * .23 * along, -shSpanThree * .48, shSpanThree * .48);
        y += blend * THREE.MathUtils.clamp(live.y + totalHeight * (cuffY - shAnchorYTop) * along, -shSpanThree * .45, shSpanThree * .45);
      }
      torsoPos.setXYZ(i, x, y, wz);
    }

    torsoPos.needsUpdate = true;
    this.setVisible(true);
  }

  public dispose(): void {
    this.disposed = true;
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
  private textureRequest = 0;
  private disposed = false;

  constructor(roomLight = new THREE.Vector4(1, 0, 1, 0), cameraDetail = new THREE.Vector2()) {
    this.geometry = new THREE.PlaneGeometry(1, 1, 16, 22);
    this.geometry.setAttribute('panelUv', this.geometry.attributes.uv.clone());
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uClothTex: { value: null },
        uLight: { value: roomLight },
        uCameraDetail: { value: cameraDetail },
        uShoulderHem: { value: new THREE.Vector2() },
        uCollarUv: { value: new THREE.Vector2(0.5, 0.5) },
        uCollarHalfW: { value: 0.087 },
        uPartMode: { value: 3.0 },
        uOpening: { value: 0 },
        uTorsoLeftU: { value: 0.0 },
        uTorsoRightU: { value: 1.0 },
        uArmpitV: { value: 0.5 },
      },
    });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 0;
    this.mesh.visible = false;
  }

  public async setPantsTexture(imageUrl: string): Promise<void> {
    const request = ++this.textureRequest;
    this.material.uniforms.uClothTex.value = null;
    this.mesh.visible = false;
    if (!imageUrl) return;
    let tex = this.textureCache.get(imageUrl);
    if (!tex) {
      tex = await new Promise<THREE.Texture>((resolve, reject) => {
        this.textureLoader.load(
          imageUrl,
          (loaded) => resolve(prepareCutout(loaded)),
          undefined,
          reject
        );
      });
      if (this.disposed || request !== this.textureRequest) {
        tex.dispose();
        return;
      }
      this.textureCache.set(imageUrl, tex);
    }
    this.material.uniforms.uClothTex.value = tex;
    this.material.needsUpdate = true;
  }

  public syncLightingFrom(cloth: DeformableClothMesh): void {
    (this.material.uniforms.uLight.value as THREE.Vector4).copy(cloth.roomLight);
    (this.material.uniforms.uCameraDetail.value as THREE.Vector2).copy(cloth.cameraDetail);
  }

  public updateFromHips(
    hipLeft: { x: number; y: number },
    hipRight: { x: number; y: number },
    ankleY?: number | null,
    legs?: [Limb, Limb],
    sizeMultiplier = 1,
    anchors?: PantsAnchors,
  ): void {
    const hipSpan = Math.hypot(hipLeft.x - hipRight.x, hipLeft.y - hipRight.y);
    if (hipSpan < 0.04) {
      this.mesh.visible = false;
      return;
    }
    const midX = (hipLeft.x + hipRight.x) * 0.5;
    const midY = (hipLeft.y + hipRight.y) * 0.5;

    if (!this.material.uniforms.uClothTex.value) return;
    const waistSpan = anchors?.waistSpan ?? 0.30;
    const widthScale = anchors?.widthScale ?? 1.12;
    const topOffset = anchors?.topOffset ?? 0.07;
    const pantsWidth = (hipSpan / waistSpan) * widthScale * sizeMultiplier;
    const defaultHeight = pantsWidth * 1.15;
    const pantsHeight = ankleY != null ? Math.max(defaultHeight * 0.7, (midY - ankleY) * 1.08) : defaultHeight;

    const roll = THREE.MathUtils.clamp(Math.atan2(hipRight.y - hipLeft.y, hipRight.x - hipLeft.x), -0.25, 0.25);
    const position = this.geometry.attributes.position;
    const uv = this.geometry.attributes.uv;
    const center = legs ? (anchors?.center ?? 0.56) : 0.5;
    const kneeL = anchors?.sourceKneeL ?? 0.43;
    const kneeR = anchors?.sourceKneeR ?? 0.67;
    const ankleL = anchors?.sourceAnkleL ?? 0.33;
    const ankleR = anchors?.sourceAnkleR ?? 0.69;

    for (let i = 0; i < position.count; i++) {
      const u = uv.getX(i);
      const t = 1 - uv.getY(i);
      const x = (u - center) * pantsWidth;
      const y = (topOffset - t) * pantsHeight;
      let px = midX + x * Math.cos(roll) - y * Math.sin(roll);
      let py = midY + x * Math.sin(roll) + y * Math.cos(roll);
      if (legs) {
        const left = u < center;
        const leg = legs[left ? 0 : 1];
        const sourceKnee = left ? kneeL : kneeR;
        const sourceAnkle = left ? ankleL : ankleR;
        const weight = THREE.MathUtils.smoothstep(t, .34, .58)
          * THREE.MathUtils.smoothstep(Math.abs(u - center), 0, .055);
        const offset = limbOffset(t / .92, .58,
          { x: leg.knee.x - midX - (sourceKnee - center) * pantsWidth, y: leg.knee.y - midY + .46 * pantsHeight },
          { x: leg.ankle.x - midX - (sourceAnkle - center) * pantsWidth, y: leg.ankle.y - midY + .85 * pantsHeight });
        px += offset.x * weight;
        py += offset.y * weight;
      }
      position.setXYZ(i, px, py, -.02);
    }
    position.needsUpdate = true;
    this.mesh.visible = true;
  }

  public dispose(): void {
    this.disposed = true;
    this.geometry.dispose();
    this.material.dispose();
    this.textureCache.forEach((t) => t.dispose());
    this.textureCache.clear();
  }
}
