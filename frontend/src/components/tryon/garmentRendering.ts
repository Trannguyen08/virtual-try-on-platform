import * as THREE from 'three';
import type { OutfitLayer } from './OutfitViewer';

/** Only changes to rendered assets may restart geometry loading. */
export function garmentGeometryKey(layers: OutfitLayer[]): string {
  return JSON.stringify(layers.map(({ url, kind, customTextureUrl }) => ({ url, kind, customTextureUrl })));
}

/** Inspect the exported skin without changing bones, weights or bind matrices. */
export function authoredSkinIssue(mesh: THREE.Mesh): string | undefined {
  if (!(mesh as THREE.SkinnedMesh).isSkinnedMesh) return;
  const skin = mesh as THREE.SkinnedMesh;
  const skeleton = skin.skeleton;
  if (!skeleton?.bones.length || skeleton.boneInverses.length !== skeleton.bones.length) {
    return 'Missing or inconsistent exported skeleton';
  }
  const indices = skin.geometry.getAttribute('skinIndex');
  const weights = skin.geometry.getAttribute('skinWeight');
  if (!indices || !weights || indices.itemSize !== 4 || weights.itemSize !== 4
      || indices.count !== weights.count || indices.count !== skin.geometry.attributes.position?.count) {
    return 'Invalid exported skin attributes';
  }
  if (![...skin.bindMatrix.elements, ...skin.bindMatrixInverse.elements,
    ...skeleton.boneInverses.flatMap(matrix => matrix.elements)].every(Number.isFinite)) {
    return 'Non-finite exported bind matrix';
  }
  for (let i = 0; i < indices.count; i++) {
    for (let j = 0; j < indices.itemSize; j++) {
      const index = indices.getComponent(i, j);
      const weight = weights.getComponent(i, j);
      if (!Number.isFinite(weight) || weight < 0) return 'Invalid exported skin weight';
      if (!Number.isInteger(index) || index < 0 || index >= skeleton.bones.length) {
        return 'Exported skin index is outside its skeleton';
      }
    }
  }
}
