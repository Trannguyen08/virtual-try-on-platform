import React, { useEffect, useRef, useState, forwardRef, useImperativeHandle } from 'react';
import * as THREE from 'three';
import { makeFitSurface } from './fitSurface';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { PoseEngine, PoseType } from '../../utils/poseEngine';
import {
  buildGlassesMesh,
  buildSneakerPair,
  buildCapMesh,
  resolveBodySockets,
  BodySockets,
} from '../../utils/accessoryBuilder';

export interface ViewerAccessoryItem {
  id: string;
  category: 'shoes' | 'glasses' | 'hat' | 'watch';
  name?: string;
  color?: number;
  accentColor?: number;
}

export interface OutfitLayer {
  url: string;
  label: string;
  kind: 'image' | 'catalog';
  customTextureUrl?: string;
  fitRegions?: FitZoneData[];
  fitBottom?: boolean;
  geometryHeatmap?: { distances: number[]; primitives: { node: string; offset: number; vertex_count: number }[] };
}

export interface FitZoneData {
  id: string; // 'shoulder' | 'chest' | 'waist' | 'hip'
  name: string; // 'Cầu vai', 'Vòng ngực', 'Vòng eo', 'Vòng hông'
  bodyCm: number;
  garmentCm: number;
  easeCm: number;
  score?: number;
  status: 'tight' | 'good' | 'loose';
  statusLabel: string;
  recommendation?: string;
  yRatio: number; // Tỷ lệ chiều cao (0.0 -> 1.0)
  rx: number; // Bán kính ngang elip (m)
  rz: number; // Bán kính sâu elip (m)
}

export interface OutfitViewerHandle {
  resetCamera: () => void;
  toggleRotate: () => void;
  toggleGarments: () => void;
  toggleHeatmap: () => void;
  takeSnapshot: () => void;
  setPose: (pose: PoseType) => void;
  applyCameraPreset?: (preset: 'full' | 'head' | 'upper' | 'lower' | 'shoes') => void;
  panVertical?: (deltaY: number) => void;
}

export interface StudioSettings {
  showLaserRing: boolean;
  showCeilingHalo: boolean;
  showPodium: boolean;
  showCameraHud: boolean;
  showBottomBar: boolean;
}

export interface OutfitViewerProps {
  bodyUrl: string;
  layers: OutfitLayer[];
  accessories?: ViewerAccessoryItem[];
  fitZones?: FitZoneData[];
  initialHeatmap?: boolean;
  isWardrobeOpen?: boolean;
  enableAiPairing?: boolean;
  onToggleAiPairing?: () => void;
  showBottomBar?: boolean;
  onToggleBottomBar?: (visible: boolean) => void;
  onRotateChange?: (rotating: boolean) => void;
  onGarmentsChange?: (showGarments: boolean) => void;
  onHeatmapChange?: (showHeatmap: boolean) => void;
  activePose?: PoseType;
  onPoseChange?: (pose: PoseType) => void;
}

interface TooltipState {
  zone: FitZoneData;
  x: number;
  y: number;
}

function createPinTexture(status: 'tight' | 'good' | 'loose'): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, 128, 128);

  if (status === 'tight') {
    // 1. Icon Cảnh Báo 3D Game UI (Warning Beacon): Vòng hào quang đỏ + Lõi cảnh báo '!'
    const haloGrad = ctx.createRadialGradient(64, 64, 20, 64, 64, 62);
    haloGrad.addColorStop(0, 'rgba(239, 68, 68, 0.95)');
    haloGrad.addColorStop(0.6, 'rgba(239, 68, 68, 0.45)');
    haloGrad.addColorStop(1, 'rgba(239, 68, 68, 0)');
    ctx.fillStyle = haloGrad;
    ctx.beginPath();
    ctx.arc(64, 64, 62, 0, Math.PI * 2);
    ctx.fill();

    // Vòng tròn đỏ lõi sắc nét
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.arc(64, 64, 30, 0, Math.PI * 2);
    ctx.fill();

    // Viền sáng vàng/trắng công nghệ
    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = 4;
    ctx.stroke();

    // Dấu chấm than cảnh báo
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 36px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('!', 64, 63);
  } else {
    // 2. Bóng Mờ Dịu Nhẹ (Ghost / Soft Glow) cho điểm vừa vặn hoặc rộng: tinh tế, không rối mắt
    const isLoose = status === 'loose';
    const r = isLoose ? 59 : 16;
    const g = isLoose ? 130 : 185;
    const b = isLoose ? 246 : 129;

    const haloGrad = ctx.createRadialGradient(64, 64, 6, 64, 64, 52);
    haloGrad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0.55)`);
    haloGrad.addColorStop(0.5, `rgba(${r}, ${g}, ${b}, 0.22)`);
    haloGrad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
    ctx.fillStyle = haloGrad;
    ctx.beginPath();
    ctx.arc(64, 64, 52, 0, Math.PI * 2);
    ctx.fill();

    // Chấm ngọc mờ nhỏ ở tâm
    ctx.fillStyle = isLoose ? 'rgba(191, 219, 254, 0.85)' : 'rgba(167, 243, 208, 0.85)';
    ctx.beginPath();
    ctx.arc(64, 64, 14, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

function createPodiumRingTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 512);

  const cx = 256;
  const cy = 256;

  // Outer circular glow
  const grad = ctx.createRadialGradient(cx, cy, 180, cx, cy, 250);
  grad.addColorStop(0, 'rgba(0, 240, 255, 0.16)');
  grad.addColorStop(0.8, 'rgba(56, 189, 248, 0.08)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, 250, 0, Math.PI * 2);
  ctx.fill();

  // Concentric neon rings
  ctx.strokeStyle = '#00f0ff';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, cy, 195, 0, Math.PI * 2);
  ctx.stroke();

  // Dashed accent ring
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 3;
  ctx.setLineDash([12, 16]);
  ctx.beginPath();
  ctx.arc(cx, cy, 222, 0, Math.PI * 2);
  ctx.stroke();

  // Tech tick marks every 15 degrees
  ctx.setLineDash([]);
  ctx.strokeStyle = '#00f0ff';
  ctx.lineWidth = 2;
  for (let i = 0; i < 24; i++) {
    const angle = (i * Math.PI * 2) / 24;
    const r1 = 230;
    const r2 = i % 2 === 0 ? 246 : 238;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(angle) * r1, cy + Math.sin(angle) * r1);
    ctx.lineTo(cx + Math.cos(angle) * r2, cy + Math.sin(angle) * r2);
    ctx.stroke();
  }

  // Inner subtle cyan circle
  ctx.strokeStyle = 'rgba(0, 240, 255, 0.45)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, 130, 0, Math.PI * 2);
  ctx.stroke();

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

const HEATMAP_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldPosition;
  varying vec3 vLocalPosition;
  varying vec3 vNormal;

  void main() {
    vNormal = normalize(normalMatrix * normal);
    vLocalPosition = position;
    // Đẩy nhẹ đỉnh mesh ra ngoài theo pháp tuyến 1.6mm để triệt tiêu 100% Z-fighting với áo gốc
    vec3 displacedPos = position + normal * 0.0016;
    vec4 worldPos = modelMatrix * vec4(displacedPos, 1.0);
    vWorldPosition = worldPos.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const HEATMAP_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vWorldPosition;
  varying vec3 vLocalPosition;
  varying vec3 vNormal;

  uniform float uYShoulder;
  uniform vec3 uColorShoulder;
  uniform float uYChest;
  uniform vec3 uColorChest;
  uniform float uYWaist;
  uniform vec3 uColorWaist;
  uniform float uYHip;
  uniform vec3 uColorHip;

  uniform float uHoveredZone;
  uniform float uOpacity;

  void main() {
    float y = vWorldPosition.y;
    float lx = abs(vLocalPosition.x);

    // 1. Cầu vai: chỉ hiện ở 2 mỏm vai áo (loại trừ cổ áo ở giữa lx < 0.11 và bắp tay ngoài lx > 0.19)
    float distShoulder = abs(y - uYShoulder);
    float wShoulder = 1.0 - smoothstep(0.010, 0.030, distShoulder);
    if (lx < 0.11 || lx > 0.19) {
      wShoulder = 0.0;
    } else {
      // Fade viền mềm mại ở 2 mép
      if (lx < 0.125) wShoulder *= (lx - 0.11) / 0.015;
      if (lx > 0.175) wShoulder *= (0.19 - lx) / 0.015;
    }

    // 2. Vòng ngực: dùng lx độc lập với việc dịch chuyển model, ôm trọn ngực, không lan sang nách
    float distChest = abs(y - uYChest);
    float wChest = 1.0 - smoothstep(0.018, 0.042, distChest);
    if (lx > 0.135) {
      wChest *= max(0.0, 1.0 - (lx - 0.135) / 0.025);
    }

    // 3. Vòng eo: dải eo gọn quanh bụng, không chạm vào cánh tay đang buông
    float distWaist = abs(y - uYWaist);
    float wWaist = 1.0 - smoothstep(0.015, 0.036, distWaist);
    if (lx > 0.145) {
      wWaist *= max(0.0, 1.0 - (lx - 0.145) / 0.025);
    }

    // 4. Vòng hông
    float distHip = abs(y - uYHip);
    float wHip = 1.0 - smoothstep(0.018, 0.044, distHip);
    if (lx > 0.18) {
      wHip *= max(0.0, 1.0 - (lx - 0.18) / 0.03);
    }

    vec3 col = vec3(0.0);
    col += uColorShoulder * wShoulder;
    col += uColorChest * wChest;
    col += uColorWaist * wWaist;
    col += uColorHip * wHip;

    // Chỉ hiển thị hào quang chuyển sắc trên vải khi rê chuột (hover) vào beacon đo, giữ áo quần luôn sạch đẹp tự nhiên
    if (uHoveredZone <= 0.0) {
      discard;
    }

    float totalWeight = clamp(wShoulder + wChest + wWaist + wHip, 0.0, 1.0);
    if (totalWeight < 0.01) {
      discard;
    }

    // Tăng nhẹ độ sáng khi hover
    float hoverBoost = 1.35;

    // Màu sắc chuyển sắc pastel dịu nhẹ nhưng rõ nét trên nền vải
    float alpha = totalWeight * 0.72 * uOpacity;

    gl_FragColor = vec4(col * hoverBoost, alpha);
  }
`;

function disposeObject(object: THREE.Object3D) {
  const textures = new Set<THREE.Texture>();
  object.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    node.geometry.dispose();
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    materials.forEach((material) => {
      Object.values(material).forEach((value) => {
        if (value instanceof THREE.Texture) textures.add(value);
      });
      material.dispose();
    });
  });
  textures.forEach((texture) => texture.dispose());
}

/** Compose in the exported metre/Y-up frame; never center or scale each garment. */
const SETTINGS_KEY = 'vfit.studio_settings';
const DEFAULT_SETTINGS: StudioSettings = {
  showLaserRing: true,
  showCeilingHalo: true,
  showPodium: true,
  showCameraHud: true,
  showBottomBar: true,
};

function createProjectedFabricTexture(
  imageUrl: string,
  onReady: (tex: THREE.CanvasTexture) => void,
) {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    const dim = 1024;
    const canvas = document.createElement('canvas');
    canvas.width = dim;
    canvas.height = dim;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // 1. Trích xuất màu vải chủ đạo từ các pixel không trong suốt ở trung tâm ảnh
    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = img.width;
    tempCanvas.height = img.height;
    const tempCtx = tempCanvas.getContext('2d');
    let dominantColor = '#78553d'; // Fallback màu vải nâu ấm áp
    let domR = 120, domG = 85, domB = 61;
    let hasGraphic = false;
    let graphicCutout: ImageData | null = null;
    let gW = 0, gH = 0;

    if (tempCtx) {
      tempCtx.drawImage(img, 0, 0);
      try {
        const cx = Math.floor(img.width * 0.25);
        const cy = Math.floor(img.height * 0.25);
        const cw = Math.floor(img.width * 0.50);
        const ch = Math.floor(img.height * 0.50);
        const imgData = tempCtx.getImageData(cx, cy, cw, ch).data;
        let rSum = 0, gSum = 0, bSum = 0, count = 0;
        for (let i = 0; i < imgData.length; i += 16) {
          const a = imgData[i + 3];
          if (a > 130) {
            rSum += imgData[i];
            gSum += imgData[i + 1];
            bSum += imgData[i + 2];
            count++;
          }
        }
        if (count > 0) {
          domR = Math.round(rSum / count);
          domG = Math.round(gSum / count);
          domB = Math.round(bSum / count);
          dominantColor = `rgb(${domR}, ${domG}, ${domB})`;
        }

        // Kiểm tra xem áo có hình in / họa tiết tương phản mạnh ở giữa ngực hay không
        // Nếu là áo trơn (như chiếc áo thun trơn màu nâu của người dùng), tuyệt đối KHÔNG in cả chiếc áo lên ngực!
        let contrastPixelCount = 0;
        const totalSampled = Math.floor(imgData.length / 16);
        for (let i = 0; i < imgData.length; i += 16) {
          const a = imgData[i + 3];
          if (a > 130) {
            const diff = Math.abs(imgData[i] - domR) + Math.abs(imgData[i + 1] - domG) + Math.abs(imgData[i + 2] - domB);
            if (diff > 85) {
              contrastPixelCount++;
            }
          }
        }
        // Chỉ coi là có hình in nếu có ít nhất 8% diện tích vùng ngực mang họa tiết tương phản rõ rệt
        if (totalSampled > 0 && contrastPixelCount / totalSampled > 0.08) {
          hasGraphic = true;
          // Chỉ trích xuất vùng hình in ở ngực (trung tâm 35% bề ngang, 35% chiều dọc), loại trừ hoàn toàn cổ áo và tay áo
          gW = Math.floor(img.width * 0.36);
          gH = Math.floor(img.height * 0.36);
          const gx = Math.floor(img.width * 0.32);
          const gy = Math.floor(img.height * 0.30);
          graphicCutout = tempCtx.getImageData(gx, gy, gW, gH);
        }
      } catch {
        // Fallback an toàn
      }
    }

    // 2. Phủ toàn bộ canvas bằng màu vải chủ đạo để đảm bảo 100% mesh solid, không bao giờ bị rách hay trong suốt
    ctx.fillStyle = dominantColor;
    ctx.fillRect(0, 0, dim, dim);

    // 3. Chỉ khi áo có hình in / logo nổi bật ở ngực thì mới vẽ họa tiết vào giữa ngực;
    // Với áo trơn màu: giữ nguyên 100% màu vải đồng nhất, triệt tiêu hoàn toàn lỗi in thumbnail cả chiếc áo lên ngực!
    if (hasGraphic && graphicCutout && gW > 0 && gH > 0) {
      const gCanvas = document.createElement('canvas');
      gCanvas.width = gW;
      gCanvas.height = gH;
      const gCtx = gCanvas.getContext('2d');
      if (gCtx) {
        gCtx.putImageData(graphicCutout, 0, 0);
        // Vị trí in logo / hình in trên ngực của UV MakeHuman: x:[0.18..0.38], y:[0.20..0.45]
        const destX = dim * 0.18;
        const destY = dim * 0.22;
        const destW = dim * 0.20;
        const destH = dim * 0.22;
        ctx.drawImage(gCanvas, destX, destY, destW, destH);
      }
    }

    // 4. Tạo CanvasTexture PBR cho Three.js
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.flipY = false;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    onReady(tex);
  };
  img.src = imageUrl;
}

const accessoryGltfLoader = new GLTFLoader();
const accessoryGlbCache = new Map<string, THREE.Group>();
let accessoryRenderSeq = 0;

async function loadAccessoryGlb(url: string): Promise<THREE.Group> {
  const cached = accessoryGlbCache.get(url);
  if (cached) {
    return cached.clone(true);
  }
  const gltf = await accessoryGltfLoader.loadAsync(url);
  accessoryGlbCache.set(url, gltf.scene);
  return gltf.scene.clone(true);
}

async function renderActiveAccessories(
  items: ViewerAccessoryItem[] | undefined,
  sockets: BodySockets | null,
  group: THREE.Group | null,
  bodyMeshes?: THREE.Mesh[],
  poseEngine?: PoseEngine | null
) {
  if (!group || !sockets) return;
  const seq = ++accessoryRenderSeq;

  while (group.children.length > 0) {
    const child = group.children[0];
    group.remove(child);
    disposeObject(child);
  }

  // 1. Quản lý tương tác giữa Giày & Cơ thể (Anatomical Foot Occlusion) và Quần (Pants Draping)
  const hasShoes = items?.some((it) => it.category === 'shoes') ?? false;

  // Khi mang giày: Ẩn toàn bộ ngón chân và bàn chân mộc bên trong lòng giày (Y < 0.035m)
  // để triệt tiêu 100% tình trạng ngón chân đâm xuyên qua đường cong mũi giày và đế giày
  // The sneaker's heel collar reaches above the old 3.5 cm cut. Keep the
  // exposed ankle above the collar, but hide the foot inside the shoe.
  const footClipPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.09);
  if (bodyMeshes) {
    bodyMeshes.forEach((mesh) => {
      const applyClip = (mat: THREE.Material) => {
        mat.clippingPlanes = hasShoes ? [footClipPlane] : [];
        mat.clipShadows = true;
      };
      if (Array.isArray(mesh.material)) {
        mesh.material.forEach(applyClip);
      } else if (mesh.material) {
        applyClip(mesh.material);
      }
    });
  }

  // Kích hoạt mô phỏng đùn vải mềm mại (Continuous Soft Falloff Deformer) cho gấu quần trên mu giày
  poseEngine?.setPantsShoeDraping(hasShoes);

  if (!items || items.length === 0) return;

  for (const item of items) {
    if (item.category === 'glasses') {
      const glasses = buildGlassesMesh({
        color: item.color,
        accentColor: item.accentColor,
      });
      glasses.position.copy(sockets.glasses);
      if (seq === accessoryRenderSeq) {
        group.add(glasses);
      }
    } else if (item.category === 'shoes') {
      try {
        const sneakerScene = await loadAccessoryGlb('/models/sneaker_pair.glb');
        if (seq !== accessoryRenderSeq) return;

        const shoeL = sneakerScene.getObjectByName('Sneaker_L');
        const shoeR = sneakerScene.getObjectByName('Sneaker_R');
        if (shoeL && shoeR) {
          const fitShoe = (shoe: THREE.Object3D, size?: THREE.Vector3) => {
            if (!size) return;
            shoe.updateMatrixWorld(true);
            const box = new THREE.Box3().setFromObject(shoe);
            const extent = box.getSize(new THREE.Vector3());
            if (extent.x <= 0 || extent.z <= 0) return;
            shoe.scale.multiply(new THREE.Vector3(size.x * 1.12 / extent.x, 1, size.z * 1.08 / extent.z));
          };
          fitShoe(shoeL, sockets.footSizeL);
          fitShoe(shoeR, sockets.footSizeR);
          shoeL.position.copy(sockets.footL);
          shoeL.rotation.y = 0;
          shoeR.position.copy(sockets.footR);
          shoeR.rotation.y = 0;
          group.add(shoeL, shoeR);
        } else {
          sneakerScene.position.copy(sockets.footL);
          group.add(sneakerScene);
        }
      } catch (err) {
        console.warn('Lỗi nạp mô hình GLB giày, sử dụng procedural fallback:', err);
        if (seq !== accessoryRenderSeq) return;
        const shoes = buildSneakerPair({
          mainColor: item.color,
          accentColor: item.accentColor,
        });
        shoes.left.position.copy(sockets.footL);
        shoes.right.position.copy(sockets.footR);
        group.add(shoes.left, shoes.right);
      }
    } else if (item.category === 'hat') {
      try {
        const capScene = await loadAccessoryGlb('/models/cap.glb');
        if (seq !== accessoryRenderSeq) return;

        // Căn chỉnh tỷ lệ nón ôm khít sọ và kéo sâu trục Z bao bọc trọn vẹn gáy sau (triệt tiêu 100% lòi sọ sau)
        capScene.scale.set(1.055, 1.055, 1.085);
        if (sockets.headSize) {
          capScene.updateMatrixWorld(true);
          const capBounds = new THREE.Box3().setFromObject(capScene);
          const crown = new THREE.Box3();
          capScene.traverse(node => {
            if (!(node instanceof THREE.Mesh)) return;
            const positions = node.geometry.getAttribute('position');
            for (let index = 0; index < positions.count; index++) {
              const point = new THREE.Vector3();
              node.getVertexPosition(index, point);
              point.applyMatrix4(node.matrixWorld);
              // Exclude the low, projecting visor when sizing the head shell.
              if (point.y > capBounds.min.y + .025) crown.expandByPoint(point);
            }
          });
          const extent = (crown.isEmpty() ? capBounds : crown).getSize(new THREE.Vector3());
          if (extent.x > 0 && extent.y > 0 && extent.z > 0) {
            capScene.scale.x *= sockets.headSize.x * 1.06 / extent.x;
            capScene.scale.y *= sockets.headSize.y * .70 / extent.y;
            capScene.scale.z *= sockets.headSize.z * 1.10 / extent.z;
          }
        }
        capScene.position.copy(sockets.head);
        group.add(capScene);
      } catch (err) {
        console.warn('Lỗi nạp mô hình GLB nón, sử dụng procedural fallback:', err);
        if (seq !== accessoryRenderSeq) return;
        const cap = buildCapMesh({
          color: item.color,
          accentColor: item.accentColor,
        });
        cap.position.copy(sockets.head);
        group.add(cap);
      }
    }
  }
}

/** Compose in the exported metre/Y-up frame; never center or scale each garment. */
export const OutfitViewer = forwardRef<OutfitViewerHandle, OutfitViewerProps>(function OutfitViewer(
  {
    bodyUrl,
    layers,
    accessories = [],
    fitZones = [],
    initialHeatmap = false,
    isWardrobeOpen = false,
    enableAiPairing = true,
    onToggleAiPairing,
    showBottomBar = true,
    onToggleBottomBar,
    onRotateChange,
    onGarmentsChange,
    onHeatmapChange,
    activePose = 'stand',
    onPoseChange,
  },
  ref
) {
  const mount = useRef<HTMLDivElement>(null);
  const orbitRef = useRef<OrbitControls | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const modelHeightRef = useRef<number>(1.75);
  const garmentsGroupRef = useRef<THREE.Group | null>(null);
  const poseEngineRef = useRef<PoseEngine | null>(null);
  const activePoseRef = useRef<PoseType>(activePose);
  activePoseRef.current = activePose;

  const accessoriesRef = useRef<ViewerAccessoryItem[]>(accessories);
  accessoriesRef.current = accessories;
  const accessoriesGroupRef = useRef<THREE.Group | null>(null);
  const bodySocketsRef = useRef<BodySockets | null>(null);
  const bodyMeshesRef = useRef<THREE.Mesh[]>([]);

  useEffect(() => {
    if (activePose) {
      poseEngineRef.current?.setPose(activePose);
    }
  }, [activePose]);

  // Settings hiển thị các hiệu ứng (Vòng laser, Vòng trần, Bục xoay, HUDs)
  const [settings, setSettings] = useState<StudioSettings>(() => {
    try {
      const saved = localStorage.getItem(SETTINGS_KEY);
      return saved ? { ...DEFAULT_SETTINGS, ...JSON.parse(saved) } : DEFAULT_SETTINGS;
    } catch {
      return DEFAULT_SETTINGS;
    }
  });
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [openSettingsCat, setOpenSettingsCat] = useState<'decor' | 'hud' | 'mascot' | null>('decor');
  const [shimejiSettings, setShimejiSettings] = useState<{ enabled: boolean; autoSpeak: boolean }>(() => {
    try {
      const saved = localStorage.getItem('vfit.shimeji_settings');
      if (saved) {
        const parsed = JSON.parse(saved);
        return { enabled: parsed.enabled ?? true, autoSpeak: parsed.autoSpeak ?? true };
      }
    } catch {}
    return { enabled: true, autoSpeak: true };
  });

  useEffect(() => {
    const handleSettingsChanged = (e: Event) => {
      const customEvent = e as CustomEvent<any>;
      if (customEvent.detail) {
        setShimejiSettings({
          enabled: customEvent.detail.enabled ?? true,
          autoSpeak: customEvent.detail.autoSpeak ?? true,
        });
      }
    };
    window.addEventListener('vfit:shimeji-settings-changed', handleSettingsChanged);
    return () => window.removeEventListener('vfit:shimeji-settings-changed', handleSettingsChanged);
  }, []);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const laserMeshRef = useRef<THREE.Mesh | null>(null);
  const haloMeshRef = useRef<THREE.Mesh | null>(null);
  const podiumGroupRef = useRef<THREE.Group | null>(null);
  const heatmapGroupRef = useRef<THREE.Group | null>(null);

  const isWardrobeOpenRef = useRef(isWardrobeOpen);
  isWardrobeOpenRef.current = isWardrobeOpen;

  useEffect(() => {
    if (laserMeshRef.current) laserMeshRef.current.visible = settings.showLaserRing;
    if (haloMeshRef.current) haloMeshRef.current.visible = settings.showCeilingHalo;
    if (podiumGroupRef.current) podiumGroupRef.current.visible = settings.showPodium;
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      /* ignore storage errors */
    }
  }, [settings]);

  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [rotate, setRotate] = useState(false);
  const rotateRef = useRef(rotate);
  rotateRef.current = rotate;

  // Chế độ hiển thị: So sánh mộc vs đã mặc đồ (Inspect Before/After)
  const [showGarments, setShowGarments] = useState<boolean>(true);
  const showGarmentsRef = useRef<boolean>(true);
  showGarmentsRef.current = showGarments;

  // Nền Studio thời trang (Cyber Lab tương lai, Boutique ấm, Daylight ban ngày, Runway tối)
  const [studioTheme, setStudioTheme] = useState<'cyber' | 'boutique' | 'daylight' | 'runway'>('cyber');

  // Heatmap interactive states
  const [showHeatmap, setShowHeatmap] = useState(initialHeatmap);
  const showHeatmapRef = useRef(showHeatmap);
  showHeatmapRef.current = showHeatmap;

  useEffect(() => {
    setShowHeatmap(initialHeatmap);
  }, [initialHeatmap]);

  useEffect(() => {
    if (garmentsGroupRef.current) {
      garmentsGroupRef.current.visible = showGarments;
    }
    onGarmentsChange?.(showGarments);
  }, [showGarments, onGarmentsChange]);

  useEffect(() => {
    onRotateChange?.(rotate);
  }, [rotate, onRotateChange]);

  useEffect(() => {
    if (heatmapGroupRef.current) {
      heatmapGroupRef.current.visible = showHeatmap && showGarments;
    }
    onHeatmapChange?.(showHeatmap);
  }, [showHeatmap, showGarments, onHeatmapChange]);

  const [tooltip, setTooltip] = useState<TooltipState | null>(null);
  const hoveredRef = useRef<FitZoneData | null>(null);

  const layerKey = JSON.stringify(layers || []);
  const fitZonesKey = JSON.stringify(fitZones || []);
  const accessoriesKey = JSON.stringify(accessories || []);

  // Cập nhật động các Phụ kiện 3D (Kính mát, Giày Sneaker, Mũ) khi danh sách thay đổi
  useEffect(() => {
    renderActiveAccessories(
      accessories,
      bodySocketsRef.current,
      accessoriesGroupRef.current,
      bodyMeshesRef.current,
      poseEngineRef.current
    );
  }, [accessoriesKey]);

  // Cập nhật động dữ liệu và màu sắc/icon của Beacons khi fitZones thay đổi (khi đổi tư thế)
  // và đồng bộ Realtime Length Morphing (chiều dài áo/quần 3D) theo thông số Ease Matrix
  useEffect(() => {
    const currentZones = (fitZones && fitZones.length > 0) ? fitZones : [];

    // Realtime Length Morphing: Cập nhật độ co rút/dài ra của vạt áo và gấu quần trên 3D
    if (poseEngineRef.current) {
      const topZone = currentZones.find((z) => z.id === 'top_length' || z.id === 'length');
      const bottomZone = currentZones.find((z) => z.id === 'bottom_length');
      const topDeltaM = topZone ? (topZone.easeCm || 0) * 0.01 : 0;
      const bottomDeltaM = bottomZone ? (bottomZone.easeCm || 0) * 0.01 : 0;
      poseEngineRef.current.setGarmentLengthDeltas(topDeltaM, bottomDeltaM);
    }

    if (!heatmapGroupRef.current) return;
    heatmapGroupRef.current.children.forEach((child) => {
      const sp = child as THREE.Sprite;
      if (sp.userData && sp.userData.isBeacon && sp.userData.zone) {
        const found = currentZones.find((z) => z.id === sp.userData.zone.id);
        if (found) {
          sp.userData.zone = found;
          const tex = createPinTexture(found.status);
          if (sp.material) {
            (sp.material as THREE.SpriteMaterial).map = tex;
            sp.material.needsUpdate = true;
          }
          const baseScale = found.status === 'tight' ? 0.062 : 0.046;
          sp.userData.baseScale = baseScale;
          sp.scale.set(baseScale, baseScale, 1.0);
        }
      }
    });
  }, [fitZonesKey]);

  useEffect(() => {
    const container = mount.current;
    if (!container) return;
    let cancelled = false;
    let renderer: THREE.WebGLRenderer;
    const legacyLighting = import.meta.env.DEV
      && new URLSearchParams(window.location.search).get('qaLighting') === 'legacy';
    setError('');
    setLoading(true);
    setTooltip(null);

    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
      rendererRef.current = renderer;
    } catch {
      setError('Không mở được chế độ 3D. Kiểm tra WebGL hoặc thử trình duyệt khác.');
      setLoading(false);
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = legacyLighting ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = legacyLighting ? 1 : .91;
    renderer.shadowMap.enabled = !legacyLighting;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.localClippingEnabled = true;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const environment = new RoomEnvironment(renderer);
    // Use the baked softboxes as fill. Their default output clips light fabric and skin
    // when combined with the studio's key light.
    environment.traverse((object) => {
      if (object instanceof THREE.PointLight) object.intensity *= .32;
      if (object instanceof THREE.Mesh && object.material instanceof THREE.MeshBasicMaterial) {
        object.material.color.multiplyScalar(.32);
      }
    });
    const pmrem = new THREE.PMREMGenerator(renderer);
    const studioReflection = pmrem.fromScene(environment, .045);
    scene.environment = legacyLighting ? null : studioReflection.texture;
    renderer.domElement.dataset.studioEnvironment = String(Boolean(scene.environment));
    renderer.domElement.dataset.studioToneMapping = String(renderer.toneMapping === THREE.ACESFilmicToneMapping);
    renderer.domElement.dataset.studioShadows = String(renderer.shadowMap.enabled);
    environment.dispose();
    pmrem.dispose();

    const contact = new THREE.Mesh(new THREE.PlaneGeometry(1.65, 1.65),
      new THREE.ShadowMaterial({ opacity: .26, depthWrite: false }));
    contact.rotation.x = -Math.PI / 2;
    contact.position.y = .005;
    contact.receiveShadow = true;
    scene.add(contact);
    const ambientContact = new THREE.Group();
    scene.add(ambientContact);
    const contactMask = document.createElement('canvas');
    contactMask.width = contactMask.height = 64;
    const contactCtx = contactMask.getContext('2d');
    let contactTexture: THREE.CanvasTexture | undefined;
    if (contactCtx && !legacyLighting) {
      const penumbra = contactCtx.createRadialGradient(32, 32, 0, 32, 32, 32);
      penumbra.addColorStop(0, 'rgba(8,14,21,.48)');
      penumbra.addColorStop(.55, 'rgba(8,14,21,.21)');
      penumbra.addColorStop(1, 'rgba(8,14,21,0)');
      contactCtx.fillStyle = penumbra;
      contactCtx.fillRect(0, 0, 64, 64);
      contactTexture = new THREE.CanvasTexture(contactMask);
    }
    const group = new THREE.Group();
    const surfaceOverlays: THREE.Mesh[] = [];
    let loadedLayerCount: number | null = null;
    const heatmapGroup = new THREE.Group();
    heatmapGroup.visible = false; // Luôn ẩn mặc định khi khởi tạo để không bao giờ chớp dải màu
    heatmapGroupRef.current = heatmapGroup;
    group.add(heatmapGroup);

    // Nhóm phụ kiện 3D thời trang (Procedural 3D Accessories: Glasses, Shoes, Cap)
    const accessoriesGroup = new THREE.Group();
    accessoriesGroupRef.current = accessoriesGroup;
    group.add(accessoriesGroup);

    // Holo-Podium Group gắn trực tiếp vào group để di chuyển đồng bộ với model
    const podiumGroup = new THREE.Group();
    podiumGroupRef.current = podiumGroup;
    podiumGroup.visible = settingsRef.current.showPodium;
    group.add(podiumGroup);

    let laserMesh: THREE.Mesh | null = null;
    let discMesh: THREE.Mesh | null = null;
    let spotLight: THREE.SpotLight | null = null;

    // Hệ thống chiếu sáng Cyber Studio chuyên nghiệp
    scene.add(group, legacyLighting ? new THREE.HemisphereLight(0xdce9f2, 0x17202b, 1.35)
      : new THREE.HemisphereLight(0xeff5ff, 0x526070, .55));

    const key = new THREE.DirectionalLight(0xffffff, legacyLighting ? 1.7 : 1.35);
    key.position.set(2.5, 4.5, 3.5);
    key.target.position.y = .85;
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = key.shadow.camera.bottom = -1.15;
    key.shadow.camera.right = key.shadow.camera.top = 1.15;
    key.shadow.camera.near = .5;
    key.shadow.camera.far = 9;
    key.shadow.normalBias = .006;
    key.shadow.radius = 3;
    scene.add(key, key.target);

    const cyberRim = new THREE.DirectionalLight(legacyLighting ? 0x69c9d8 : 0xccedff, legacyLighting ? .55 : .34);
    cyberRim.position.set(-2.8, 2.5, -2.8);
    scene.add(cyberRim);

    const warmFill = new THREE.DirectionalLight(0xffedd5, legacyLighting ? .55 : .32);
    warmFill.position.set(0, 1.5, 3.0);
    scene.add(warmFill);

    const camera = new THREE.PerspectiveCamera(38, 1, 0.01, 100);
    camera.position.set(0, 0.9, 3.5);
    cameraRef.current = camera;

    const orbit = new OrbitControls(camera, renderer.domElement);
    orbitRef.current = orbit;
    orbit.enableDamping = true;
    orbit.enablePan = true;
    orbit.screenSpacePanning = true;
    orbit.panSpeed = 0.85;
    orbit.minDistance = 0.35;
    orbit.maxDistance = 6.5;
    orbit.target.set(0, 0.9, 0);

    const resize = () => {
      const width = container.clientWidth || 400;
      const height = container.clientHeight || 560;
      renderer.setSize(width, height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };

    const observer = new ResizeObserver(resize);
    observer.observe(container);
    resize();

    const loader = new GLTFLoader().setWithCredentials(true);

    // Uniforms cho Shader Heatmap Cloth Tension
    const heatmapUniforms = {
      uYShoulder: { value: 0 },
      uColorShoulder: { value: new THREE.Color(0x34d399) },
      uYChest: { value: 0 },
      uColorChest: { value: new THREE.Color(0x34d399) },
      uYWaist: { value: 0 },
      uColorWaist: { value: new THREE.Color(0xf87171) },
      uYHip: { value: 0 },
      uColorHip: { value: new THREE.Color(0x34d399) },
      uHoveredZone: { value: 0 },
      uOpacity: { value: 1.0 },
    };

    const heatmapMaterial = new THREE.ShaderMaterial({
      vertexShader: HEATMAP_VERTEX_SHADER,
      fragmentShader: HEATMAP_FRAGMENT_SHADER,
      uniforms: heatmapUniforms,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
      side: THREE.DoubleSide,
    });

    const pinGroups: THREE.Group[] = [];
    let currentModelHeight = 1.75;

    const load = async () => {
      const base = await loader.loadAsync(bodyUrl);
      if (cancelled) {
        disposeObject(base.scene);
        return;
      }
      group.add(base.scene);

      // Tính toán Bounding Box chuẩn xác trực tiếp từ mesh hình học (Robust Rest-Pose Bounds)
      // Khắc phục triệt để lỗi Three.js SkinnedMesh uninitialized bones khiến model bị co rút về 0.41m làm camera chỉ chiếu vào chân
      base.scene.updateMatrixWorld(true);
      const bounds = new THREE.Box3();
      base.scene.traverse((node) => {
        if ((node as THREE.Mesh).isMesh && (node as THREE.Mesh).geometry) {
          const geom = (node as THREE.Mesh).geometry;
          if (!geom.boundingBox) {
            geom.computeBoundingBox();
          }
          if (geom.boundingBox) {
            const meshBox = geom.boundingBox.clone().applyMatrix4(node.matrixWorld);
            bounds.union(meshBox);
          }
        }
      });
      if (bounds.isEmpty() || bounds.max.y - bounds.min.y < 0.8) {
        bounds.setFromObject(base.scene);
      }

      // Skinning can move the soles below the static accessor bounds. Ground
      // the visible posed body and derive accessory anchors in that same frame.
      const posedBounds = new THREE.Box3().setFromObject(base.scene, true);
      if (!posedBounds.isEmpty()) bounds.copy(posedBounds);
      const center = bounds.getCenter(new THREE.Vector3());
      const modelHeight = bounds.max.y - bounds.min.y;
      currentModelHeight = modelHeight;
      modelHeightRef.current = modelHeight;

      // Khởi tạo PoseEngine cho cử động linh hoạt (Dynamic Fit Motion Posing)
      const poseEngine = new PoseEngine(modelHeight);
      poseEngineRef.current = poseEngine;
      const bodySkeleton = poseEngine.discoverSkeleton(base.scene);

      const bodyNames = new Set<string>();
      const bodyMeshes: THREE.Mesh[] = [];
      base.scene.traverse((node) => {
        if (node instanceof THREE.Mesh) {
          node.castShadow = true;
          bodyNames.add(node.name);
          bodyMeshes.push(node);
          poseEngine.registerMesh(node, false, false);
        }
      });
      bodyMeshesRef.current = bodyMeshes;
      if (!bodyNames.size) throw new Error('Model cơ thể không có mesh hợp lệ. Hãy tạo lại model.');

      // Tự động phân giải Socket Anchors trên cơ thể người mẫu cho Phụ kiện 3D
      const sockets = resolveBodySockets(base.scene, modelHeight);
      bodySocketsRef.current = sockets;
      renderActiveAccessories(accessoriesRef.current, sockets, accessoriesGroup, bodyMeshes, poseEngine);

      group.position.set(-center.x, -bounds.min.y, -center.z);
      podiumGroup.position.y = bounds.min.y;
      if (contactTexture) {
        for (const foot of [sockets.footL, sockets.footR]) {
          const patch = new THREE.Mesh(new THREE.PlaneGeometry(.23, .36),
            new THREE.MeshBasicMaterial({ map: contactTexture, transparent: true, depthWrite: false, toneMapped: false }));
          patch.rotation.x = -Math.PI / 2;
          patch.position.set(foot.x - center.x, .006, foot.z - center.z);
          ambientContact.add(patch);
        }
        renderer.domElement.dataset.studioContactAo = String(ambientContact.children.length === 2);
      }
      const targetY = modelHeight * 0.5;
      const vFovRad = (camera.fov * Math.PI) / 180;
      const initialCamDist = Math.max(3.5, (modelHeight * 1.38) / (2 * Math.tan(vFovRad / 2)));
      orbit.target.set(0, targetY, 0);
      camera.position.set(0, targetY, initialCamDist);
      orbit.update();
      orbit.saveState();

      // Xây dựng Holo-Podium công nghệ cao (Circular Glowing Pedestal)
      podiumGroup.clear();

      // 1. Đế kim loại tròn vát cạnh
      const baseGeom = new THREE.CylinderGeometry(0.74, 0.82, 0.04, 64);
      const baseMat = new THREE.MeshStandardMaterial({
        color: 0x090e1a,
        metalness: 0.92,
        roughness: 0.18,
      });
      const baseMesh = new THREE.Mesh(baseGeom, baseMat);
      baseMesh.position.set(0, -0.02, 0);
      podiumGroup.add(baseMesh);

      // 2. Mặt sàn công nghệ xoay nhẹ với vạch chia độ và vòng tròn ánh sáng
      const ringTexture = createPodiumRingTexture();
      const discGeom = new THREE.PlaneGeometry(1.48, 1.48);
      const discMat = new THREE.MeshBasicMaterial({
        map: ringTexture,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      discMesh = new THREE.Mesh(discGeom, discMat);
      discMesh.rotation.x = -Math.PI / 2;
      discMesh.position.set(0, 0.002, 0);
      podiumGroup.add(discMesh);

      // 3. Vòng neon đồng tâm xanh ngọc (Cyan Inner Ring)
      const innerRingGeom = new THREE.RingGeometry(0.44, 0.47, 64);
      const innerRingMat = new THREE.MeshBasicMaterial({
        color: 0x00f0ff,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      });
      const innerRingMesh = new THREE.Mesh(innerRingGeom, innerRingMat);
      innerRingMesh.rotation.x = -Math.PI / 2;
      innerRingMesh.position.set(0, 0.003, 0);
      podiumGroup.add(innerRingMesh);

      // 4. Vòng neon đồng tâm xanh trời ngoại vi (Sky Outer Accent Ring)
      const outerRingGeom = new THREE.RingGeometry(0.69, 0.72, 64);
      const outerRingMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      });
      const outerRingMesh = new THREE.Mesh(outerRingGeom, outerRingMat);
      outerRingMesh.rotation.x = -Math.PI / 2;
      outerRingMesh.position.set(0, 0.003, 0);
      podiumGroup.add(outerRingMesh);

      // 5. Vòng tròn máy chiếu lơ lửng trên đỉnh đầu (Overhead Projector Halo)
      const haloGeom = new THREE.TorusGeometry(0.55, 0.012, 16, 64);
      const haloMat = new THREE.MeshBasicMaterial({
        color: 0x00f0ff,
        transparent: true,
        opacity: 0.85,
      });
      const haloMesh = new THREE.Mesh(haloGeom, haloMat);
      haloMesh.rotation.x = Math.PI / 2;
      haloMesh.position.set(0, modelHeight + 0.35, 0);
      haloMeshRef.current = haloMesh;
      haloMesh.visible = settingsRef.current.showCeilingHalo;
      podiumGroup.add(haloMesh);

      // 6. Vòng laser quét dọc người mẫu (Vertical Scanning Laser Ring)
      const laserGeom = new THREE.RingGeometry(0.50, 0.525, 64);
      const laserMat = new THREE.MeshBasicMaterial({
        color: 0x00f0ff,
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      laserMesh = new THREE.Mesh(laserGeom, laserMat);
      laserMesh.rotation.x = -Math.PI / 2;
      laserMesh.position.set(0, 0.05, 0);
      laserMeshRef.current = laserMesh;
      laserMesh.visible = settingsRef.current.showLaserRing;
      podiumGroup.add(laserMesh);

      // 7. Đèn rọi hội tụ từ trên trần (Overhead Cyber Spotlight)
      spotLight = new THREE.SpotLight(0x38bdf8, 3.2, 5, Math.PI / 4, 0.45);
      spotLight.position.set(0, modelHeight + 0.5, 0);
      spotLight.target.position.set(0, modelHeight * 0.5, 0);
      scene.add(spotLight);
      scene.add(spotLight.target);

      // Nhóm riêng các layer trang phục để hỗ trợ tính năng So Sánh Mộc vs Đã Mặc
      const garmentsGroup = new THREE.Group();
      const beaconMeshes: { mesh: THREE.Mesh; bottom: boolean }[] = [];
      garmentsGroupRef.current = garmentsGroup;
      garmentsGroup.visible = showGarmentsRef.current;
      group.add(garmentsGroup);

      // Load các layer trang phục
      for (const layer of JSON.parse(layerKey) as OutfitLayer[]) {
        if (!layer.url) continue; // Phụ kiện 3D Three.js không tải GLTF
        const gltf = await loader.loadAsync(layer.url);
        if (cancelled) {
          disposeObject(gltf.scene);
          return;
        }
        const layerMeshes: THREE.Mesh[] = [];
        let garmentCount = 0;
        let matchedBodyCount = 0;
        gltf.scene.traverse((node) => {
          if (!(node instanceof THREE.Mesh)) return;
          const isBody = bodyNames.has(node.name);
          if (isBody) matchedBodyCount++;
          const isGarment = layer.kind === 'image' ? (/^Garment/i.test(node.name) || !isBody) : !isBody;
          node.layers.set(isGarment ? 0 : 1);
          if (isGarment) {
            node.castShadow = true;
            node.receiveShadow = true;
            garmentCount++;
            layerMeshes.push(node);
            const isBottom = /quần|pant|skirt|jean|bottom/i.test(layer.label);
            poseEngine.registerMesh(node, true, isBottom);

            // Preserve the authored PBR maps and fabric-specific parameters.
            const configureGarmentMaterial = (material: THREE.Material) => {
              if (!(material instanceof THREE.MeshStandardMaterial)) return;
              if (material.map) material.map.colorSpace = THREE.SRGBColorSpace;
              material.needsUpdate = true;
            };
            if (Array.isArray(node.material)) node.material.forEach(configureGarmentMaterial);
            else if (node.material) configureGarmentMaterial(node.material);

            // Đồng bộ SkinnedMesh của trang phục với khung xương cơ thể (Shared Skeleton Binding)
            if ((node as THREE.SkinnedMesh).isSkinnedMesh && bodySkeleton) {
              try {
                const skinnedGarment = node as THREE.SkinnedMesh;
                skinnedGarment.bind(bodySkeleton, skinnedGarment.bindMatrix || node.matrixWorld);
              } catch (e) {
                console.warn('Could not bind garment to body skeleton:', e);
              }
            }

            // Cách 1: Template Texture Projection ("Mượn xác MakeHuman & Chiếu Texture")
            if (layer.customTextureUrl) {
              createProjectedFabricTexture(layer.customTextureUrl, (tex) => {
                const applyTex = (mat: THREE.Material) => {
                  if (mat instanceof THREE.MeshStandardMaterial) {
                    mat.map = tex;
                    mat.roughness = 0.82;
                    mat.metalness = 0.04;
                    mat.color.setHex(0xffffff);
                    mat.transparent = false;
                    mat.alphaTest = 0;
                    mat.depthWrite = true;
                    mat.side = THREE.DoubleSide;
                    mat.polygonOffset = false;
                    mat.needsUpdate = true;
                  }
                };

                if (Array.isArray(node.material)) {
                  node.material.forEach(applyTex);
                } else if (node.material) {
                  applyTex(node.material);
                }
              });
            }
          }
        });

        if (!garmentCount) {
          disposeObject(gltf.scene);
          throw new Error(
            `Không xác định được lớp trang phục của ${layer.label}. Cần kiểm tra cấu trúc GLB với backend.`
          );
        }
        // Nếu là GLB trang phục độc lập (không có body mesh bên trong), tự động căn chỉnh vị trí khớp với cơ thể người mẫu
        if (matchedBodyCount === 0) {
          const gBounds = new THREE.Box3().setFromObject(gltf.scene);
          const gCenter = gBounds.getCenter(new THREE.Vector3());
          const isBottom = /quần|pant|skirt|jean|bottom/i.test(layer.label);
          const targetTopY = isBottom
            ? bounds.min.y + modelHeight * 0.58
            : bounds.min.y + modelHeight * 0.85;

          gltf.scene.position.x = center.x - gCenter.x;
          gltf.scene.position.z = center.z - gCenter.z;
          gltf.scene.position.y = targetTopY - gBounds.max.y;
        }

        garmentsGroup.add(gltf.scene);
        gltf.scene.updateWorldMatrix(true, true);
        beaconMeshes.push(...layerMeshes.map(mesh => ({ mesh, bottom: Boolean(layer.fitBottom) })));
        if (layer.fitRegions?.length) {
          gltf.scene.updateWorldMatrix(true, true);
          const surfaceBounds = new THREE.Box3();
          for (const mesh of layerMeshes) {
            mesh.geometry.computeBoundingBox();
            if (mesh.geometry.boundingBox) surfaceBounds.union(mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld));
          }
          for (const mesh of layerMeshes) {
            const overlay = makeFitSurface(mesh, surfaceBounds, layer.fitRegions, Boolean(layer.fitBottom));
            if (overlay) surfaceOverlays.push(overlay);
          }
        }
      }

      // Đặt tư thế ban đầu đồng bộ giữa người mẫu và trang phục
      poseEngine.setPose(activePoseRef.current);
      const hasShoesInit = accessoriesRef.current?.some((it) => it.category === 'shoes') ?? false;
      if (hasShoesInit) {
        poseEngine.setPantsShoeDraping(true);
      }

      // Xây dựng các Điểm ghim tương tác chuẩn Game 3D UI (Interactive Hologram Beacons)
      const currentZones: FitZoneData[] = JSON.parse(fitZonesKey || '[]');

      // Cập nhật độ co giãn / chiều dài thực tế từ size chart (Realtime Length Morphing)
      const topZone = currentZones.find((z) => z.id === 'top_length' || z.id === 'length');
      const bottomZone = currentZones.find((z) => z.id === 'bottom_length');
      poseEngine.setGarmentLengthDeltas((topZone?.easeCm || 0) * 0.01, (bottomZone?.easeCm || 0) * 0.01);

      heatmapGroup.clear();
      pinGroups.length = 0;

      if (currentZones.length > 0) {
        const zoneMap: Record<string, FitZoneData> = {};
        currentZones.forEach((z) => {
          zoneMap[z.id] = z;
        });

        const toColor = (status?: string) => {
          if (status === 'tight') return new THREE.Color(0xf87171); // Đỏ san hô chật/kích
          if (status === 'loose') return new THREE.Color(0x60a5fa); // Xanh da trời rộng
          return new THREE.Color(0x34d399); // Xanh ngọc lục bảo vừa vặn
        };

        const yShoulder = modelHeight * (zoneMap.shoulder?.yRatio ?? 0.815);
        const yChest = modelHeight * (zoneMap.chest?.yRatio ?? 0.745);
        const yWaist = modelHeight * (zoneMap.waist?.yRatio ?? 0.625);
        const yHip = modelHeight * (zoneMap.hip?.yRatio ?? 0.52);

        heatmapUniforms.uYShoulder.value = yShoulder;
        heatmapUniforms.uColorShoulder.value = toColor(zoneMap.shoulder?.status);
        heatmapUniforms.uYChest.value = yChest;
        heatmapUniforms.uColorChest.value = toColor(zoneMap.chest?.status);
        heatmapUniforms.uYWaist.value = yWaist;
        heatmapUniforms.uColorWaist.value = toColor(zoneMap.waist?.status);
        heatmapUniforms.uYHip.value = yHip;
        heatmapUniforms.uColorHip.value = toColor(zoneMap.hip?.status);

        // 1. Phủ Shader Heatmap chuyển sắc trực tiếp CHỈ LÊN VẢI QUẦN ÁO (CLO 3D)
        // 2. Điểm ghim Hologram Beacons
        let waistBeacons = 0;
        currentZones.forEach((zone, idx) => {
          const zoneIndex = idx + 1;
          const yLocal = bounds.min.y + modelHeight * zone.yRatio;

          // Tọa độ ghim tự nhiên trên mặt trước cơ thể / trang phục
          let px = 0;
          let pz = 0.13;
          if (zone.id === 'shoulder' || zone.id === 'top_shoulder') {
            px = 0.15; // mỏm vai áo bên phải
            pz = 0.04;
          } else if (zone.id === 'chest' || zone.id === 'top_chest') {
            px = 0.04; // ngực phải
            pz = 0.14;
          } else if (zone.id === 'waist' || zone.id === 'top_waist') {
            px = 0.04; // thắt eo phải
            pz = 0.115;
          } else if (zone.id === 'length' || zone.id === 'top_length') {
            px = -0.04; // vạt áo trái
            pz = 0.12;
          } else if (zone.id === 'bottom_waist') {
            px = -0.05; // cạp quần trái
            pz = 0.125;
          } else if (zone.id === 'hip' || zone.id === 'bottom_hip') {
            px = 0.06; // hông phải
            pz = 0.145;
          } else if (zone.id === 'inseam' || zone.id === 'bottom_inseam') {
            px = 0.0; // đũng quần chính giữa
            pz = 0.13;
          } else if (zone.id === 'bottom_length') {
            px = 0.08; // gấu quần phải
            pz = 0.11;
          }

          const texture = createPinTexture(zone.status);
          const spriteMat = new THREE.SpriteMaterial({
            map: texture,
            transparent: true,
            depthTest: false,
          });
          const sprite = new THREE.Sprite(spriteMat);
          const bottomRegion = ['hip', 'thigh', 'knee', 'inseam', 'outseam'].includes(zone.id)
            || (zone.id === 'waist' && (!beaconMeshes.some(item => !item.bottom) || waistBeacons++ > 0));
          const candidates = beaconMeshes.filter(item => item.bottom === bottomRegion);
          const point = new THREE.Vector3();
          let nearest: THREE.Vector3 | undefined;
          let nearestDistance = Infinity;
          for (const { mesh } of candidates) {
            const positions = mesh.geometry.getAttribute('position');
            for (let vertex = 0; vertex < positions.count; vertex++) {
              point.fromBufferAttribute(positions, vertex).applyMatrix4(mesh.matrixWorld);
              const distance = Math.abs(point.y - yLocal) * 4 + Math.abs(point.x - px)
                + Math.max(0, 0.15 - point.z) * 2;
              if (distance < nearestDistance) {
                nearestDistance = distance;
                nearest = point.clone();
              }
            }
          }
          if (!nearest) {
            spriteMat.dispose();
            texture.dispose();
            return;
          }
          sprite.position.copy(group.worldToLocal(nearest));
          sprite.position.z += 0.015;

          // Kích thước: Chật (tight) thì to và nổi bật (6.2cm), Vừa vặn (good/loose) thì bóng mờ tinh tế (4.6cm)
          const baseScale = zone.status === 'tight' ? 0.062 : 0.046;
          sprite.scale.set(baseScale, baseScale, 1.0);
          sprite.renderOrder = 999;
          sprite.userData = { zone, zoneIndex, baseScale, isBeacon: true };

          heatmapGroup.add(sprite);
          pinGroups.push(sprite as unknown as THREE.Group);
        });
      }

      heatmapGroup.visible = showHeatmapRef.current;
      loadedLayerCount = garmentsGroup.children.length;
    };

    void load()
      .catch((reason: unknown) => {
        if (!cancelled) {
          setError(reason instanceof Error ? reason.message : 'Không tải được trang phục 3D.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    // Raycaster bắt sự kiện rê chuột siêu nhạy vào Icon Game Beacon hoặc Bề mặt áo quanh mốc
    const raycaster = new THREE.Raycaster();
    const mouse = new THREE.Vector2();

    const onPointerMove = (event: MouseEvent) => {
      if (!showHeatmapRef.current || !heatmapGroup.visible) {
        if (hoveredRef.current) {
          setTooltip(null);
          hoveredRef.current = null;
          container.style.cursor = 'default';
        }
        return;
      }

      const rect = container.getBoundingClientRect();
      mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(mouse, camera);

      // 1. Kiểm tra trực tiếp vào Icon Beacon / Ghost Dot (bắt trúng cực nhanh)
      const intersects = raycaster.intersectObjects(heatmapGroup.children, true);
      if (intersects.length > 0) {
        for (const hit of intersects) {
          const hitObj = hit.object;

          if (hitObj.userData.zone) {
            const zone: FitZoneData = hitObj.userData.zone;
            container.style.cursor = 'pointer';

            const screenPos = hitObj.position.clone().project(camera);
            const px = ((screenPos.x + 1) * rect.width) / 2;
            const py = ((-screenPos.y + 1) * rect.height) / 2;

            setTooltip({ zone, x: px, y: py });
            hoveredRef.current = zone;

            if (zone.id.includes('shoulder')) heatmapUniforms.uHoveredZone.value = 1.0;
            else if (zone.id.includes('chest')) heatmapUniforms.uHoveredZone.value = 2.0;
            else if (zone.id.includes('waist')) heatmapUniforms.uHoveredZone.value = 3.0;
            else heatmapUniforms.uHoveredZone.value = 4.0;

            // Phóng to beacon được hover
            heatmapGroup.children.forEach((child) => {
              const sp = child as THREE.Sprite;
              if (sp.userData.zone?.id === zone.id) {
                const s = sp.userData.baseScale * 1.3;
                sp.scale.set(s, s, 1.0);
              } else {
                const s = sp.userData.baseScale;
                sp.scale.set(s, s, 1.0);
              }
            });
            return;
          }
        }
      }

      // 2. Dự phòng: Rê chuột vào thân áo quanh các mốc đo (bán kính 4.5cm quanh độ cao Y)
      const bodyIntersects = raycaster.intersectObjects(group.children, true);
      if (bodyIntersects.length > 0) {
        for (const bHit of bodyIntersects) {
          if (bHit.object.userData.isBeacon) continue;

          const currentZones: FitZoneData[] = JSON.parse(fitZonesKey || '[]');
          let closestZone: FitZoneData | null = null;
          let minDiff = 0.045; // 4.5 cm xung quanh mốc đo

          currentZones.forEach((z) => {
            const targetY = currentModelHeight * z.yRatio;
            const diff = Math.abs(bHit.point.y - targetY);
            if (diff < minDiff) {
              minDiff = diff;
              closestZone = z;
            }
          });

          if (closestZone) {
            container.style.cursor = 'pointer';
            const screenPos = bHit.point.clone().project(camera);
            const px = ((screenPos.x + 1) * rect.width) / 2;
            const py = ((-screenPos.y + 1) * rect.height) / 2;

            setTooltip({ zone: closestZone, x: px, y: py });
            hoveredRef.current = closestZone;

            const cZone = closestZone as FitZoneData;
            if (cZone.id.includes('shoulder')) heatmapUniforms.uHoveredZone.value = 1.0;
            else if (cZone.id.includes('chest')) heatmapUniforms.uHoveredZone.value = 2.0;
            else if (cZone.id.includes('waist')) heatmapUniforms.uHoveredZone.value = 3.0;
            else heatmapUniforms.uHoveredZone.value = 4.0;

            heatmapGroup.children.forEach((child) => {
              const sp = child as THREE.Sprite;
              if (sp.userData.zone?.id === cZone.id) {
                const s = sp.userData.baseScale * 1.3;
                sp.scale.set(s, s, 1.0);
              } else {
                const s = sp.userData.baseScale;
                sp.scale.set(s, s, 1.0);
              }
            });
            return;
          }
        }
      }

      if (hoveredRef.current) {
        container.style.cursor = 'default';
        setTooltip(null);
        hoveredRef.current = null;
        heatmapUniforms.uHoveredZone.value = 0;
        heatmapGroup.children.forEach((child) => {
          const sp = child as THREE.Sprite;
          if (sp.userData.baseScale) {
            sp.scale.set(sp.userData.baseScale, sp.userData.baseScale, 1.0);
          }
        });
      }
    };

    container.addEventListener('pointermove', onPointerMove);

    const clock = new THREE.Clock();
    let frame = 0;
    const animate = () => {
      frame = requestAnimationFrame(animate);
      const delta = Math.min(clock.getDelta(), 0.05);
      orbit.autoRotate = rotateRef.current;
      orbit.update();

      // Cập nhật hoạt hình chuyển động tư thế cho người mẫu và trang phục
      poseEngineRef.current?.update(delta);

      // Hiệu ứng dịch chuyển Model 3D sang bên trái khi mở tủ đồ bên phải để nhường không gian cho bảng chọn đồ
      const targetX = isWardrobeOpenRef.current ? -0.22 : 0;
      group.position.x = THREE.MathUtils.lerp(group.position.x, targetX, 0.08);

      // Hiệu ứng Holo-Podium & Laser quét dọc cơ thể
      if (laserMesh) {
        const t = performance.now() * 0.0016;
        const scanY = (Math.sin(t) * 0.48 + 0.5) * currentModelHeight;
        laserMesh.position.y = Math.max(0.04, Math.min(currentModelHeight * 0.98, scanY));
        (laserMesh.material as THREE.MeshBasicMaterial).opacity = 0.35 + 0.35 * Math.sin(t * 2);
      }
      if (discMesh) {
        discMesh.rotation.z += 0.0012;
      }

      // Cập nhật hiển thị heatmap theo state (chỉ hiện khi bật heatmap VÀ đang xem đồ mặc)
      const isHeatmapActive = showHeatmapRef.current && showGarmentsRef.current;
      for (const overlay of surfaceOverlays) overlay.visible = isHeatmapActive;
      if (heatmapGroup.visible !== isHeatmapActive) {
        heatmapGroup.visible = isHeatmapActive;
      }

      // Hiệu ứng thở nhẹ chuẩn Game UI cho các điểm ghim
      const time = performance.now() * 0.003;
      heatmapGroup.children.forEach((child, idx) => {
        const sp = child as THREE.Sprite;
        if (!sp.userData.baseScale) return;

        // Nếu đang được hover thì giữ nguyên phóng to
        if (hoveredRef.current?.id === sp.userData.zone?.id) {
          return;
        }

        const isTight = sp.userData.zone?.status === 'tight';
        if (isTight) {
          // Điểm cảnh báo nhấp nháy thở dồn dập hơn
          const pulse = 1.0 + 0.12 * Math.sin(time * 3.5 + idx);
          const s = sp.userData.baseScale * pulse;
          sp.scale.set(s, s, 1.0);
        } else {
          // Điểm bóng mờ thở êm dịu
          const pulse = 1.0 + 0.05 * Math.sin(time * 1.5 + idx);
          const s = sp.userData.baseScale * pulse;
          sp.scale.set(s, s, 1.0);
        }
      });

      renderer.render(scene, camera);
      if (loadedLayerCount !== null) {
        renderer.domElement.dataset.studioRenderedLayers = String(loadedLayerCount);
        loadedLayerCount = null;
      }
    };
    animate();

    const contextLost = (event: Event) => {
      event.preventDefault();
      setError('Kết nối WebGL bị gián đoạn. Tải lại trang để mở lại mô hình.');
    };
    renderer.domElement.addEventListener('webglcontextlost', contextLost);

    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      container.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('webglcontextlost', contextLost);
      orbit.dispose();
      poseEngineRef.current?.clear();
      poseEngineRef.current = null;
      disposeObject(group);
      disposeObject(podiumGroup);
      if (spotLight) {
        scene.remove(spotLight);
        scene.remove(spotLight.target);
        spotLight.dispose();
      }
      contact.geometry.dispose();
      contact.material.dispose();
      if (ambientContact.children.length) disposeObject(ambientContact);
      else contactTexture?.dispose();
      key.shadow.dispose();
      studioReflection.dispose();
      renderer.dispose();
      heatmapGroupRef.current = null;
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [bodyUrl, layerKey]);

  const applyCameraPreset = (preset: 'full' | 'head' | 'upper' | 'lower' | 'shoes') => {
    if (!orbitRef.current || !cameraRef.current) return;
    const h = modelHeightRef.current || 1.75;
    const cam = cameraRef.current;
    const orbit = orbitRef.current;
    const vFovRad = (cam.fov * Math.PI) / 180;
    if (preset === 'full') {
      const dist = Math.max(3.5, (h * 1.38) / (2 * Math.tan(vFovRad / 2)));
      orbit.target.set(0, h * 0.50, 0);
      cam.position.set(0, h * 0.50, dist);
    } else if (preset === 'head') {
      // Cận cảnh Mũ & Kính mắt ở đỉnh đầu
      orbit.target.set(0, h * 0.93, 0.05);
      cam.position.set(0, h * 0.93, 0.68);
    } else if (preset === 'upper') {
      orbit.target.set(0, h * 0.70, 0);
      cam.position.set(0, h * 0.70, 1.35);
    } else if (preset === 'lower') {
      orbit.target.set(0, h * 0.38, 0);
      cam.position.set(0, h * 0.38, 1.55);
    } else if (preset === 'shoes') {
      // Cận cảnh Giày ở sát sàn
      orbit.target.set(0, 0.08, 0.05);
      cam.position.set(0, 0.16, 0.75);
    }
    orbit.update();
  };

  const panVertical = (deltaY: number) => {
    if (!orbitRef.current || !cameraRef.current) return;
    const cam = cameraRef.current;
    const orbit = orbitRef.current;
    orbit.target.y += deltaY;
    cam.position.y += deltaY;
    orbit.update();
  };

  const takeLookbookSnapshot = () => {
    if (!rendererRef.current) return;
    try {
      const dataUrl = rendererRef.current.domElement.toDataURL('image/png');
      const link = document.createElement('a');
      link.download = `V-Fit-Lookbook-${Date.now()}.png`;
      link.href = dataUrl;
      link.click();
    } catch (err) {
      console.error('Snapshot failed', err);
    }
  };

  useImperativeHandle(ref, () => ({
    resetCamera: () => {
      applyCameraPreset('full');
    },
    toggleRotate: () => setRotate((prev) => !prev),
    toggleGarments: () => setShowGarments((prev) => !prev),
    toggleHeatmap: () => {
      if (fitZones.length > 0 || layers.some((layer) => layer.geometryHeatmap)) {
        setShowHeatmap((prev) => !prev);
      }
    },
    takeSnapshot: takeLookbookSnapshot,
    setPose: (pose: PoseType) => {
      activePoseRef.current = pose;
      poseEngineRef.current?.setPose(pose);
      onPoseChange?.(pose);
    },
    applyCameraPreset,
    panVertical,
  }));

  return (
    <div className="outfit-viewer">
      <div
        className="outfit-viewer-canvas"
        style={{
          background:
            studioTheme === 'cyber'
              ? 'radial-gradient(ellipse at 50% 38%, #0d1a3a 0%, #070d1e 55%, #02050e 100%)'
              : studioTheme === 'runway'
                ? 'radial-gradient(ellipse at 50% 35%, #1e1b4b 0%, #0f172a 60%, #020617 100%)'
                : studioTheme === 'daylight'
                  ? 'radial-gradient(ellipse at 50% 50%, #ffffff 0%, #f1f5f9 60%, #cbd5e1 100%)'
                  : 'radial-gradient(ellipse at 50% 45%, #ffffff 0%, #f7f1e6 48%, #e8decb 85%, #d5c8b2 100%)',
          position: 'relative',
        }}
      >
        {/* Floating Camera Presets HUD (Góc trên bên trái) */}
        {settings.showCameraHud && (
          <div className="vfit-viewer-hud-camera">
            <button type="button" onClick={() => applyCameraPreset('full')} title="Xem toàn thân">🧍 Toàn thân</button>
            <button type="button" onClick={() => applyCameraPreset('head')} title="Cận cảnh Mũ & Kính mắt">🧢 Mũ & Kính</button>
            <button type="button" onClick={() => applyCameraPreset('upper')} title="Cận cảnh Áo">👕 Áo</button>
            <button type="button" onClick={() => applyCameraPreset('lower')} title="Cận cảnh Quần">👖 Quần</button>
            <button type="button" onClick={() => applyCameraPreset('shoes')} title="Cận cảnh Giày">👟 Giày</button>
            <div className="vfit-hud-vert-nav" style={{ display: 'inline-flex', gap: '3px', marginLeft: '4px' }}>
              <button type="button" onClick={() => panVertical(0.12)} title="Nâng góc nhìn lên cao (hoặc bấm chuột phải kéo)">▲ Lên</button>
              <button type="button" onClick={() => panVertical(-0.12)} title="Hạ góc nhìn xuống thấp (hoặc bấm chuột phải kéo)">▼ Xuống</button>
            </div>
            <button
              type="button"
              className={rotate ? 'active' : ''}
              onClick={() => setRotate(!rotate)}
              title="Tự động xoay 360 độ"
            >
              🔄 {rotate ? 'Dừng' : '360°'}
            </button>
          </div>
        )}

        {/* Nút Cài đặt hiển thị các tính năng Studio (Góc trên bên phải) */}
        <div className="vfit-viewer-hud-tools">
          <button
            type="button"
            className={`vfit-hud-btn-settings ${isSettingsOpen ? 'active' : ''}`}
            onClick={() => setIsSettingsOpen(!isSettingsOpen)}
            title="Tùy chỉnh bật/tắt các hiệu ứng và công cụ Studio"
          >
            ⚙️ Cài đặt
          </button>
        </div>

        {/* Studio Settings Popover (Menu phân loại 2 mục lớn + AI Pairing siêu gọn chuẩn Hình 3) */}
        {isSettingsOpen && (
          <div className="vfit-viewer-settings-popover">
            <div className="vfit-settings-popover-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span style={{ color: '#00f0ff' }}>⚙️</span>
                <span>CÀI ĐẶT STUDIO</span>
              </div>
              <button
                type="button"
                className="vfit-settings-close-btn"
                onClick={() => setIsSettingsOpen(false)}
                title="Đóng bảng cài đặt"
              >
                ✕
              </button>
            </div>

            <div className="vfit-settings-popover-body">
              {/* PHÂN LOẠI 1: Trang trí & Hiệu ứng Model 3D */}
              <div>
                <button
                  type="button"
                  className={`vfit-settings-cat-toggle ${openSettingsCat === 'decor' ? 'open' : ''}`}
                  onClick={() => setOpenSettingsCat(openSettingsCat === 'decor' ? null : 'decor')}
                  title="Hiệu ứng ánh sáng, laser và bục xoay 3D"
                >
                  <span>✨ Trang trí Model</span>
                  <span className="vfit-settings-cat-arrow">›</span>
                </button>
                {openSettingsCat === 'decor' && (
                  <div className="vfit-settings-sub-list">
                    <label
                      className="vfit-setting-compact-row"
                      title="Vòng laser xanh dao động quét toàn thân người mẫu"
                    >
                      <span>⚡ Laser quét dọc</span>
                      <input
                        type="checkbox"
                        className="vfit-setting-compact-checkbox"
                        checked={settings.showLaserRing}
                        onChange={(e) => setSettings((s) => ({ ...s, showLaserRing: e.target.checked }))}
                      />
                    </label>
                    <label
                      className="vfit-setting-compact-row"
                      title="Vòng chiếu ánh sáng neon lơ lửng trên đỉnh đầu"
                    >
                      <span>🔘 Trần Hologram</span>
                      <input
                        type="checkbox"
                        className="vfit-setting-compact-checkbox"
                        checked={settings.showCeilingHalo}
                        onChange={(e) => setSettings((s) => ({ ...s, showCeilingHalo: e.target.checked }))}
                      />
                    </label>
                    <label
                      className="vfit-setting-compact-row"
                      title="Đế kim loại công nghệ cao và các vòng tròn neon dưới chân"
                    >
                      <span>🛸 Bục xoay Podium</span>
                      <input
                        type="checkbox"
                        className="vfit-setting-compact-checkbox"
                        checked={settings.showPodium}
                        onChange={(e) => setSettings((s) => ({ ...s, showPodium: e.target.checked }))}
                      />
                    </label>
                  </div>
                )}
              </div>

              {/* PHÂN LOẠI 2: Giao diện HUD & Công cụ */}
              <div>
                <button
                  type="button"
                  className={`vfit-settings-cat-toggle ${openSettingsCat === 'hud' ? 'open' : ''}`}
                  onClick={() => setOpenSettingsCat(openSettingsCat === 'hud' ? null : 'hud')}
                  title="Bật / tắt các thanh công cụ điều khiển trên màn hình"
                >
                  <span>🎮 Giao diện HUD</span>
                  <span className="vfit-settings-cat-arrow">›</span>
                </button>
                {openSettingsCat === 'hud' && (
                  <div className="vfit-settings-sub-list">
                    <label
                      className="vfit-setting-compact-row"
                      title="Cụm nút chuyển góc nhìn camera Toàn thân, Áo, Quần, 360°"
                    >
                      <span>🎥 Camera Presets</span>
                      <input
                        type="checkbox"
                        className="vfit-setting-compact-checkbox"
                        checked={settings.showCameraHud}
                        onChange={(e) => setSettings((s) => ({ ...s, showCameraHud: e.target.checked }))}
                      />
                    </label>
                    <label
                      className="vfit-setting-compact-row"
                      title="Ẩn / hiện thanh công cụ điều khiển ở giữa đáy màn hình"
                    >
                      <span>🛠️ Thanh công cụ giữa</span>
                      <input
                        type="checkbox"
                        className="vfit-setting-compact-checkbox"
                        checked={settings.showBottomBar}
                        onChange={(e) => {
                          const val = e.target.checked;
                          setSettings((s) => ({ ...s, showBottomBar: val }));
                          onToggleBottomBar?.(val);
                        }}
                      />
                    </label>
                  </div>
                )}
              </div>

              {/* PHÂN LOẠI 3: Trợ lý Phối đồ AI */}
              {onToggleAiPairing && (
                <label
                  className="vfit-setting-compact-row"
                  style={{ marginTop: '2px', background: 'rgba(168, 85, 247, 0.15)', borderColor: 'rgba(168, 85, 247, 0.35)' }}
                  title="Tự động phân tích và chấm điểm đề xuất phối đồ hợp gu với món đang mặc"
                >
                  <span style={{ color: '#e9d5ff', fontWeight: 800 }}>✨ Gợi ý Phối đồ AI</span>
                  <input
                    type="checkbox"
                    className="vfit-setting-compact-checkbox"
                    checked={enableAiPairing}
                    onChange={onToggleAiPairing}
                  />
                </label>
              )}

              {/* PHÂN LOẠI 4: Trợ lý & Linh vật Shimeji */}
              <div>
                <button
                  type="button"
                  className={`vfit-settings-cat-toggle ${openSettingsCat === 'mascot' ? 'open' : ''}`}
                  onClick={() => setOpenSettingsCat(openSettingsCat === 'mascot' ? null : 'mascot')}
                  title="Tùy chỉnh linh vật ảo Shimeji và tính năng tự động nhận xét độ vừa vặn"
                >
                  <span>🦊 Linh vật Shimeji</span>
                  <span className="vfit-settings-cat-arrow">›</span>
                </button>
                {openSettingsCat === 'mascot' && (
                  <div className="vfit-settings-sub-list">
                    <label
                      className="vfit-setting-compact-row"
                      title="Bật / tắt hiển thị linh vật Shimeji trên màn hình"
                    >
                      <span>Bật Linh vật</span>
                      <input
                        type="checkbox"
                        className="vfit-setting-compact-checkbox"
                        checked={shimejiSettings.enabled}
                        onChange={(e) => {
                          const val = e.target.checked;
                          setShimejiSettings((s) => ({ ...s, enabled: val }));
                          let fullObj: any = { ...shimejiSettings, enabled: val };
                          try {
                            const raw = localStorage.getItem('vfit.shimeji_settings');
                            const parsed = raw ? JSON.parse(raw) : {};
                            fullObj = { ...parsed, enabled: val };
                            localStorage.setItem('vfit.shimeji_settings', JSON.stringify(fullObj));
                          } catch {}
                          window.dispatchEvent(new CustomEvent('vfit:shimeji-settings-changed', { detail: fullObj }));
                        }}
                      />
                    </label>
                    <label
                      className="vfit-setting-compact-row"
                      title="Linh vật tự động nói và hiện bóng thoại nhận xét cảm giác mặc sau khi thử đồ"
                    >
                      <span>🔊 Tự động nhận xét</span>
                      <input
                        type="checkbox"
                        className="vfit-setting-compact-checkbox"
                        checked={shimejiSettings.autoSpeak}
                        onChange={(e) => {
                          const val = e.target.checked;
                          setShimejiSettings((s) => ({ ...s, autoSpeak: val }));
                          let fullObj: any = { ...shimejiSettings, autoSpeak: val };
                          try {
                            const raw = localStorage.getItem('vfit.shimeji_settings');
                            const parsed = raw ? JSON.parse(raw) : {};
                            fullObj = { ...parsed, autoSpeak: val };
                            localStorage.setItem('vfit.shimeji_settings', JSON.stringify(fullObj));
                          } catch {}
                          window.dispatchEvent(new CustomEvent('vfit:shimeji-settings-changed', { detail: fullObj }));
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      className="vfit-setting-compact-row"
                      style={{
                        cursor: 'pointer',
                        justifyContent: 'center',
                        background: 'rgba(0, 240, 255, 0.12)',
                        color: '#00f0ff',
                        fontWeight: 800,
                        border: '1px solid rgba(0, 240, 255, 0.35)',
                        marginTop: '4px',
                        padding: '0.45rem',
                      }}
                      onClick={() => {
                        window.dispatchEvent(new CustomEvent('vfit:open-mascot-modal'));
                      }}
                      title="Mở kho nhân vật phong phú từ Shimejis.xyz"
                    >
                      🎭 Đổi nhân vật Shimeji...
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="vfit-settings-popover-footer">
              <button
                type="button"
                className="vfit-settings-reset-btn"
                onClick={() => setSettings(DEFAULT_SETTINGS)}
                title="Khôi phục trạng thái mặc định"
              >
                ↺ Khôi phục mặc định
              </button>
            </div>
          </div>
        )}

        {/* Floating Legend HUD (Bản đồ nhiệt độ vừa: Đỏ = Chật · Xanh lá = Vừa · Xanh dương = Rộng) */}
        {showHeatmap && showGarments && fitZones.length > 0 && (
          <div
            style={{
              position: 'absolute',
              top: '16px',
              left: '50%',
              transform: 'translateX(-50%)',
              zIndex: 35,
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              background: 'rgba(11, 17, 32, 0.92)',
              backdropFilter: 'blur(16px)',
              WebkitBackdropFilter: 'blur(16px)',
              border: '1.5px solid rgba(0, 240, 255, 0.4)',
              borderRadius: '9999px',
              padding: '5px 16px',
              fontSize: '0.74rem',
              fontWeight: 800,
              color: '#e2e8f0',
              boxShadow: '0 8px 24px rgba(0, 0, 0, 0.6), 0 0 16px rgba(0, 240, 255, 0.25)',
              whiteSpace: 'nowrap',
              pointerEvents: 'none',
            }}
          >
            <span style={{ color: '#00f0ff', fontSize: '0.7rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Vừa vặn:</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#f87171', boxShadow: '0 0 6px #f87171' }} /> Chật
            </span>
            <span style={{ color: '#f59e0b' }}>● Hơi chật</span>
            <span style={{ color: '#94a3b8' }}>Không tô: thiếu dữ liệu</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#34d399', boxShadow: '0 0 6px #34d399' }} /> Vừa
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#60a5fa', boxShadow: '0 0 6px #60a5fa' }} /> Rộng
            </span>
          </div>
        )}

        {/* Vùng gắn canvas Three.js */}
        <div
          ref={mount}
          style={{ width: '100%', height: '100%' }}
          aria-label="Model 3D, kéo để xoay và cuộn để phóng to"
        />

        {loading && <p className="outfit-viewer-status" role="status">Đang tải model 3D…</p>}
        {error && <p className="outfit-error" role="alert">{error} Bộ đồ có thể chưa hiển thị đầy đủ.</p>}

        {/* 3D Floating Tooltip Glassmorphism */}
        {showHeatmap && tooltip && (
          <div
            className="outfit-heatmap-tooltip"
            style={{
              left: `${tooltip.x}px`,
              top: `${tooltip.y - 15}px`,
            }}
          >
            <div className={`tooltip-badge ${tooltip.zone.status}`}>
              {tooltip.zone.status === 'tight' ? '🔴' : tooltip.zone.status === 'loose' ? '🔵' : '🟢'}{' '}
              {tooltip.zone.name}
            </div>
            <div className="tooltip-status-line">
              <strong>{tooltip.zone.statusLabel}</strong>
            </div>
            <div className="tooltip-specs">
              <span>Cơ thể: <strong>{tooltip.zone.bodyCm} cm</strong></span>
              <span>Đồ: <strong>{tooltip.zone.garmentCm} cm</strong></span>
              <span>
                Độ dôi:{' '}
                <strong className={tooltip.zone.status}>
                  {tooltip.zone.easeCm >= 0 ? `+${tooltip.zone.easeCm}` : tooltip.zone.easeCm} cm
                </strong>
              </span>
            </div>
            {tooltip.zone.recommendation && (
              <div className="tooltip-rec">💡 {tooltip.zone.recommendation}</div>
            )}
          </div>
        )}
      </div>

      <div className="outfit-viewer-controls" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <button type="button" onClick={() => orbitRef.current?.reset()}>
          ↺ Góc ban đầu
        </button>
        <span style={{ fontSize: '0.72rem', color: '#64748b' }}>
          🖱️ Kéo chuột trái xoay 360° · Cuộn chuột zoom · Rê vào dải màu áo để soi số đo
        </span>
      </div>
    </div>
  );
});
