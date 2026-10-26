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
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [rotate, setRotate] = useState(false);
  const rotateRef = useRef(rotate);
  rotateRef.current = rotate;

  // Heatmap interactive states
  const [showHeatmap, setShowHeatmap] = useState(initialHeatmap);
  const showHeatmapRef = useRef(showHeatmap);
  showHeatmapRef.current = showHeatmap;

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
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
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

      group.position.set(-center.x, -bounds.min.y, -center.z);
      orbit.target.set(0, modelHeight / 2, 0);
      camera.position.set(0, modelHeight / 2, Math.max(2.5, modelHeight * 1.8));
      orbit.update();
      orbit.saveState();

      // Load các layer trang phục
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
          if (isGarment) garmentCount++;
        });

        if (!garmentCount || (layer.kind === 'catalog' && !matchedBodyCount)) {
          disposeObject(gltf.scene);
          throw new Error(
            `Không xác định được lớp trang phục của ${layer.label}. Cần kiểm tra cấu trúc GLB với backend.`
          );
        }
        group.add(gltf.scene);
      }

      // Xây dựng các Điểm ghim tương tác chuẩn Game 3D UI (Interactive Hologram Beacons)
      const currentZones: FitZoneData[] = JSON.parse(fitZonesKey);
      heatmapGroup.clear();
      pinGroups.length = 0;

      if (currentZones.length > 0) {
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

            heatmapGroup.children.forEach((child) => {
              const sp = child as THREE.Sprite;
              if (sp.userData.zone?.id === closestZone.id) {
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

      // Cập nhật hiển thị heatmap theo state
      if (heatmapGroup.visible !== showHeatmapRef.current) {
        heatmapGroup.visible = showHeatmapRef.current;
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
      orbit.dispose();
      orbitRef.current = null;
      disposeObject(scene);
      container.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('webglcontextlost', contextLost);
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [bodyUrl, layerKey, fitZonesKey]);


  return (
    <div className="outfit-viewer">
      <div
        ref={mount}
        className="outfit-viewer-canvas"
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

      <div className="outfit-viewer-controls">
        <button
          type="button"
          aria-pressed={rotate}
          onClick={() => setRotate(!rotate)}
        >
          {rotate ? 'Dừng xoay' : 'Xoay 360°'}
        </button>
        <button type="button" onClick={() => orbitRef.current?.reset()}>
          Góc ban đầu
        </button>

        {fitZones.length > 0 && (
          <button
            type="button"
            className={`outfit-heatmap-toggle-btn ${showHeatmap ? 'active' : ''}`}
            onClick={() => setShowHeatmap(!showHeatmap)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              background: showHeatmap
                ? 'linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%)'
                : '#ffffff',
              color: showHeatmap ? '#ffffff' : '#334155',
              borderColor: showHeatmap ? '#6366f1' : '#cbd5e1',
              fontWeight: 700,
              boxShadow: showHeatmap ? '0 2px 8px rgba(99, 102, 241, 0.3)' : 'none',
              transition: 'all 0.2s ease',
            }}
          >
            <span>{showHeatmap ? '🔥 Ẩn bản đồ nhiệt' : '✨ Bật bản đồ Fit 3D'}</span>
          </button>
        )}

        <span>Kéo để xoay · Cuộn để zoom · Rê chuột vào dải màu để xem số đo</span>
      </div>
    </div>
  );
}
