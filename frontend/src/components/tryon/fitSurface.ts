import * as THREE from 'three';
import type { FitZoneData } from './OutfitViewer';

// Normalized rest-pose masks for the garment preview. No fit classification is done here.
export function fitSurfaceRegion(x: number, y: number, bottom: boolean, available: Set<string>) {
  const candidates = bottom
    ? y > .88 ? ['waist'] : y > .69 ? ['hip'] : y > .43 ? ['thigh']
      : y > .35 ? ['knee', x < .43 ? 'inseam' : 'outseam']
        : y < .10 ? ['hem', x < .43 ? 'inseam' : 'outseam']
          : [x < .43 ? 'inseam' : 'outseam']
    : x > .53 ? (y > .75 ? ['shoulder', 'bicep'] : x > .79 ? ['sleeve_length', 'bicep'] : ['bicep', 'sleeve_length'])
      : y > .82 ? ['shoulder'] : y > .49 ? ['chest'] : y > .22 ? ['waist']
        : ['hem', 'garment_length'];
  return candidates.find(region => available.has(region));
}

export function makeFitSurface(mesh: THREE.Mesh, bounds: THREE.Box3, regions: FitZoneData[], bottom: boolean) {
  const scores = new Map(regions.map(region => [region.id, region]));
  const available = new Set(scores.keys());
  const center = bounds.getCenter(new THREE.Vector3());
  const size = bounds.getSize(new THREE.Vector3());
  if (size.x <= 0 || size.y <= 0 || !mesh.parent) return;
  const position = mesh.geometry.getAttribute('position');
  const point = new THREE.Vector3();
  const colors = new Float32Array(position.count * 4);
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
    const x = Math.abs(point.x - center.x) / (size.x / 2);
    const y = (point.y - bounds.min.y) / size.y;
    const region = scores.get(fitSurfaceRegion(x, y, bottom, available) ?? '');
    if (!region) continue;
    // Orange denotes a smaller score penalty within the engine's Too Tight classification.
    const color = new THREE.Color(region.status === 'tight'
      ? (region.score != null && region.score >= 75 ? 0xf59e0b : 0xef4444)
      : region.status === 'loose' ? 0x3b82f6 : 0x22c55e);
    colors.set([color.r, color.g, color.b, .72], i * 4);
  }
  const overlay = mesh.clone(false);
  overlay.geometry = mesh.geometry.clone();
  overlay.geometry.setAttribute('position', position);
  overlay.geometry.setAttribute('color', new THREE.BufferAttribute(colors, 4));
  overlay.material = new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false,
    alphaTest: .02, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  overlay.visible = false;
  overlay.renderOrder = 2;
  overlay.userData = {};
  mesh.parent.add(overlay);
  return overlay;
}
