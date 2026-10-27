import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export interface OutfitLayer {
  url: string;
  label: string;
  kind: 'image' | 'catalog';
}

export interface FitZoneData {
  id: string; // 'shoulder' | 'chest' | 'waist' | 'hip'
  name: string; // 'Cầu vai', 'Vòng ngực', 'Vòng eo', 'Vòng hông'
  bodyCm: number;
  garmentCm: number;
  easeCm: number;
  status: 'tight' | 'good' | 'loose';
  statusLabel: string;
  recommendation?: string;
  yRatio: number; // Tỷ lệ chiều cao (0.0 -> 1.0)
  rx: number; // Bán kính ngang elip (m)
  rz: number; // Bán kính sâu elip (m)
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

const HEATMAP_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldPosition;
  varying vec3 vNormal;

  void main() {
    vNormal = normalize(normalMatrix * normal);
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPosition = worldPos.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const HEATMAP_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vWorldPosition;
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

    // Dải đo sắc nét, không nhòe: dùng smoothstep độ rộng hẹp (khoảng 3.5 - 4 cm)
    float distShoulder = abs(y - uYShoulder);
    float wShoulder = 1.0 - smoothstep(0.016, 0.040, distShoulder);

    float distChest = abs(y - uYChest);
    float wChest = 1.0 - smoothstep(0.024, 0.050, distChest);
    // Mask bắp tay để màu ngực không dính sang hai bên tay áo
    if (abs(vWorldPosition.x) > 0.17) {
      wChest *= max(0.0, 1.0 - (abs(vWorldPosition.x) - 0.17) / 0.05);
    }

    float distWaist = abs(y - uYWaist);
    float wWaist = 1.0 - smoothstep(0.018, 0.042, distWaist);

    float distHip = abs(y - uYHip);
    float wHip = 1.0 - smoothstep(0.024, 0.052, distHip);

    vec3 col = vec3(0.0);
    col += uColorShoulder * wShoulder;
    col += uColorChest * wChest;
    col += uColorWaist * wWaist;
    col += uColorHip * wHip;

    float totalWeight = clamp(wShoulder + wChest + wWaist + wHip, 0.0, 1.0);
    if (totalWeight < 0.01) {
      discard;
    }

    // Tăng nhẹ độ sáng khi hover
    float hoverBoost = 1.0;
    if (uHoveredZone == 1.0 && wShoulder > 0.05) hoverBoost = 1.35;
    else if (uHoveredZone == 2.0 && wChest > 0.05) hoverBoost = 1.35;
    else if (uHoveredZone == 3.0 && wWaist > 0.05) hoverBoost = 1.35;
    else if (uHoveredZone == 4.0 && wHip > 0.05) hoverBoost = 1.35;

    // Màu sắc chuyển sắc pastel dịu nhẹ nhưng rõ nét trên nền vải
    float alpha = totalWeight * (uHoveredZone > 0.0 ? 0.72 : 0.55) * uOpacity;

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
export function OutfitViewer({
  bodyUrl,
  layers,
  fitZones = [],
  initialHeatmap = true,
}: {
  bodyUrl: string;
  layers: OutfitLayer[];
  fitZones?: FitZoneData[];
  initialHeatmap?: boolean;
}) {
  const mount = useRef<HTMLDivElement>(null);
  const orbitRef = useRef<OrbitControls | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const modelHeightRef = useRef<number>(1.75);
  const garmentsGroupRef = useRef<THREE.Group | null>(null);

  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [rotate, setRotate] = useState(false);
  const rotateRef = useRef(rotate);
  rotateRef.current = rotate;

  // Chế độ hiển thị: So sánh mộc vs đã mặc đồ (Inspect Before/After)
  const [showGarments, setShowGarments] = useState<boolean>(true);
  const showGarmentsRef = useRef<boolean>(true);
  showGarmentsRef.current = showGarments;

  // Nền Studio thời trang (Boutique ấm, Daylight ban ngày, Runway sàn diễn tối)
  const [studioTheme, setStudioTheme] = useState<'boutique' | 'daylight' | 'runway'>('boutique');

  // Heatmap interactive states
  const [showHeatmap, setShowHeatmap] = useState(initialHeatmap);
  const showHeatmapRef = useRef(showHeatmap);
  showHeatmapRef.current = showHeatmap;

  useEffect(() => {
    if (garmentsGroupRef.current) {
      garmentsGroupRef.current.visible = showGarments;
    }
  }, [showGarments]);

  const [tooltip, setTooltip] = useState<TooltipState | null>(null);
  const hoveredRef = useRef<FitZoneData | null>(null);

  const layerKey = JSON.stringify(layers);
  const fitZonesKey = JSON.stringify(fitZones);

  useEffect(() => {
    const container = mount.current;
    if (!container) return;
    let cancelled = false;
    let renderer: THREE.WebGLRenderer;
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
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const group = new THREE.Group();
    const heatmapGroup = new THREE.Group();
    group.add(heatmapGroup);

    scene.add(group, new THREE.HemisphereLight(0xffffff, 0xb3b5cd, 2.2));
    const key = new THREE.DirectionalLight(0xffffff, 2.5);
    key.position.set(3, 5, 4);
    scene.add(key);

    const camera = new THREE.PerspectiveCamera(38, 1, 0.01, 100);
    camera.position.set(0, 0.9, 3.5);
    cameraRef.current = camera;

    const orbit = new OrbitControls(camera, renderer.domElement);
    orbitRef.current = orbit;
    orbit.enableDamping = true;
    orbit.enablePan = false;
    orbit.minDistance = 0.8;
    orbit.maxDistance = 7;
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

    const loader = new GLTFLoader();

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

      const bodyNames = new Set<string>();
      base.scene.traverse((node) => {
        if (node instanceof THREE.Mesh) {
          bodyNames.add(node.name);
        }
      });
      if (!bodyNames.size) throw new Error('Model cơ thể không có mesh hợp lệ. Hãy tạo lại model.');

      const bounds = new THREE.Box3().setFromObject(base.scene);
      const center = bounds.getCenter(new THREE.Vector3());
      const modelHeight = bounds.max.y - bounds.min.y;
      currentModelHeight = modelHeight;
      modelHeightRef.current = modelHeight;

      group.position.set(-center.x, -bounds.min.y, -center.z);
      orbit.target.set(0, modelHeight / 2, 0);
      camera.position.set(0, modelHeight / 2, Math.max(2.5, modelHeight * 1.8));
      orbit.update();
      orbit.saveState();

      // Nhóm riêng các layer trang phục để hỗ trợ tính năng So Sánh Mộc vs Đã Mặc
      const garmentsGroup = new THREE.Group();
      garmentsGroupRef.current = garmentsGroup;
      garmentsGroup.visible = showGarmentsRef.current;
      group.add(garmentsGroup);

      // Load các layer trang phục
      const garmentMeshes: THREE.Mesh[] = [];
      for (const layer of JSON.parse(layerKey) as OutfitLayer[]) {
        const gltf = await loader.loadAsync(layer.url);
        if (cancelled) {
          disposeObject(gltf.scene);
          return;
        }
        let garmentCount = 0;
        let matchedBodyCount = 0;
        gltf.scene.traverse((node) => {
          if (!(node instanceof THREE.Mesh)) return;
          const isBody = bodyNames.has(node.name);
          if (isBody) matchedBodyCount++;
          const isGarment = layer.kind === 'image' ? /^Garment/.test(node.name) : !isBody;
          node.layers.set(isGarment ? 0 : 1);
          if (isGarment) {
            garmentCount++;
            garmentMeshes.push(node);
          }
        });

        if (!garmentCount || (layer.kind === 'catalog' && !matchedBodyCount)) {
          disposeObject(gltf.scene);
          throw new Error(
            `Không xác định được lớp trang phục của ${layer.label}. Cần kiểm tra cấu trúc GLB với backend.`
          );
        }
        garmentsGroup.add(gltf.scene);
      }

      // Xây dựng các Điểm ghim tương tác chuẩn Game 3D UI (Interactive Hologram Beacons)
      const currentZones: FitZoneData[] = JSON.parse(fitZonesKey);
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
        garmentMeshes.forEach((mesh) => {
          const overlayMesh = new THREE.Mesh(mesh.geometry, heatmapMaterial);
          overlayMesh.position.copy(mesh.position);
          overlayMesh.rotation.copy(mesh.rotation);
          overlayMesh.scale.copy(mesh.scale);
          overlayMesh.renderOrder = 2;
          overlayMesh.userData = { isOverlay: true };
          heatmapGroup.add(overlayMesh);
        });

        // 2. Điểm ghim Hologram Beacons
        currentZones.forEach((zone, idx) => {
          const zoneIndex = idx + 1;
          const yLocal = bounds.min.y + modelHeight * zone.yRatio;

          // Tọa độ ghim tự nhiên trên mặt trước cơ thể / trang phục
          let px = 0;
          let pz = 0.13;
          if (zone.id === 'shoulder') {
            px = 0.15; // mỏm vai áo bên phải
            pz = 0.04;
          } else if (zone.id === 'chest') {
            px = 0.04; // ngực phải
            pz = 0.14;
          } else if (zone.id === 'waist') {
            px = 0.04; // thắt eo phải
            pz = 0.115;
          } else if (zone.id === 'hip') {
            px = 0.04; // hông phải
            pz = 0.145;
          }

          const texture = createPinTexture(zone.status);
          const spriteMat = new THREE.SpriteMaterial({
            map: texture,
            transparent: true,
            depthTest: false,
          });
          const sprite = new THREE.Sprite(spriteMat);
          sprite.position.set(px, yLocal, pz);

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

            if (zone.id === 'shoulder') heatmapUniforms.uHoveredZone.value = 1.0;
            else if (zone.id === 'chest') heatmapUniforms.uHoveredZone.value = 2.0;
            else if (zone.id === 'waist') heatmapUniforms.uHoveredZone.value = 3.0;
            else if (zone.id === 'hip') heatmapUniforms.uHoveredZone.value = 4.0;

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

          const currentZones: FitZoneData[] = JSON.parse(fitZonesKey);
          let closestZone: FitZoneData | null = null;
          let minDiff = 0.045; // 4.5 cm xung quanh mốc đo

          currentZones.forEach((z) => {
            const targetY = bounds.min.y + currentModelHeight * z.yRatio;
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
            if (cZone.id === 'shoulder') heatmapUniforms.uHoveredZone.value = 1.0;
            else if (cZone.id === 'chest') heatmapUniforms.uHoveredZone.value = 2.0;
            else if (cZone.id === 'waist') heatmapUniforms.uHoveredZone.value = 3.0;
            else if (cZone.id === 'hip') heatmapUniforms.uHoveredZone.value = 4.0;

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

    let frame = 0;
    const animate = () => {
      frame = requestAnimationFrame(animate);
      orbit.autoRotate = rotateRef.current;
      orbit.update();

      // Cập nhật hiển thị heatmap theo state (chỉ hiện khi bật heatmap VÀ đang xem đồ mặc)
      const isHeatmapActive = showHeatmapRef.current && showGarmentsRef.current;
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
      disposeObject(group);
      renderer.dispose();
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [bodyUrl, layerKey, fitZonesKey]);

  const applyCameraPreset = (preset: 'full' | 'upper' | 'lower') => {
    if (!orbitRef.current || !cameraRef.current) return;
    const h = modelHeightRef.current || 1.75;
    const cam = cameraRef.current;
    const orbit = orbitRef.current;
    if (preset === 'full') {
      orbit.target.set(0, h / 2, 0);
      cam.position.set(0, h / 2, Math.max(2.5, h * 1.8));
    } else if (preset === 'upper') {
      orbit.target.set(0, h * 0.72, 0);
      cam.position.set(0, h * 0.72, 1.35);
    } else if (preset === 'lower') {
      orbit.target.set(0, h * 0.38, 0);
      cam.position.set(0, h * 0.38, 1.45);
    }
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

  return (
    <div className="outfit-viewer">
      <div
        className="outfit-viewer-canvas"
        style={{
          background:
            studioTheme === 'runway'
              ? 'radial-gradient(ellipse at 50% 35%, #1e1b4b 0%, #0f172a 60%, #020617 100%)'
              : studioTheme === 'daylight'
              ? 'radial-gradient(ellipse at 50% 50%, #ffffff 0%, #f1f5f9 60%, #cbd5e1 100%)'
              : 'radial-gradient(ellipse at 50% 45%, #ffffff 0%, #f7f1e6 48%, #e8decb 85%, #d5c8b2 100%)',
          position: 'relative',
        }}
      >
        {/* Floating Camera Presets HUD (Góc trên bên trái) */}
        <div className="vfit-viewer-hud-camera">
          <button type="button" onClick={() => applyCameraPreset('full')} title="Xem toàn thân">🧍 Toàn thân</button>
          <button type="button" onClick={() => applyCameraPreset('upper')} title="Cận cảnh áo">👕 Áo</button>
          <button type="button" onClick={() => applyCameraPreset('lower')} title="Cận cảnh quần">👖 Quần</button>
          <button
            type="button"
            className={rotate ? 'active' : ''}
            onClick={() => setRotate(!rotate)}
            title="Tự động xoay 360 độ"
          >
            🔄 {rotate ? 'Dừng' : '360°'}
          </button>
        </div>

        {/* Floating Smart Tools HUD (Góc trên bên phải: Mộc vs Mặc, Heatmap, Chụp Lookbook) */}
        <div className="vfit-viewer-hud-tools">
          <button
            type="button"
            className={!showGarments ? 'active' : ''}
            onClick={() => setShowGarments(!showGarments)}
            title="So sánh body mộc và trang phục"
          >
            {showGarments ? '👁️ Đang mặc' : '🧍 Body mộc'}
          </button>

          {fitZones.length > 0 && (
            <button
              type="button"
              className={showHeatmap ? 'active' : ''}
              onClick={() => setShowHeatmap(!showHeatmap)}
              title="Bật / tắt bản đồ nhiệt độ vừa CLO 3D"
            >
              {showHeatmap ? '🔥 Heatmap Bật' : '✨ Heatmap Tắt'}
            </button>
          )}

          <button
            type="button"
            className="vfit-hud-btn-snapshot"
            onClick={takeLookbookSnapshot}
            title="Chụp ảnh Lookbook xuất file PNG"
          >
            📸 Chụp Lookbook
          </button>
        </div>

        {/* Floating Legend HUD (Bản đồ nhiệt độ vừa: Đỏ = Chật · Xanh lá = Vừa · Xanh dương = Rộng) */}
        {showHeatmap && showGarments && fitZones.length > 0 && (
          <div
            style={{
              position: 'absolute',
              top: '64px',
              right: '14px',
              zIndex: 24,
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              background: 'rgba(255, 255, 255, 0.88)',
              backdropFilter: 'blur(12px)',
              WebkitBackdropFilter: 'blur(12px)',
              border: '1px solid rgba(0, 0, 0, 0.08)',
              borderRadius: '9999px',
              padding: '4px 10px',
              fontSize: '0.72rem',
              fontWeight: 700,
              color: '#334155',
              boxShadow: '0 4px 12px rgba(15, 23, 42, 0.06)',
            }}
          >
            <span style={{ color: '#64748b', fontSize: '0.68rem', textTransform: 'uppercase' }}>Vừa vặn:</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#f87171' }} /> Chật
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#34d399' }} /> Vừa
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#60a5fa' }} /> Rộng
            </span>
          </div>
        )}

        {/* Floating Studio Lighting Presets HUD (Góc dưới bên trái) */}
        <div className="vfit-viewer-hud-theme">
          <button
            type="button"
            className={studioTheme === 'boutique' ? 'active' : ''}
            onClick={() => setStudioTheme('boutique')}
            title="Ánh đèn Boutique ấm áp"
          >
            🏛️ Boutique
          </button>
          <button
            type="button"
            className={studioTheme === 'daylight' ? 'active' : ''}
            onClick={() => setStudioTheme('daylight')}
            title="Ánh sáng ban ngày tự nhiên"
          >
            ☀️ Daylight
          </button>
          <button
            type="button"
            className={studioTheme === 'runway' ? 'active' : ''}
            onClick={() => setStudioTheme('runway')}
            title="Sàn diễn thời trang Runway"
          >
            🌃 Runway
          </button>
        </div>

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
}
