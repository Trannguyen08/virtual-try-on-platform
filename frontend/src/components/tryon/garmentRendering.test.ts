import { assert, it } from 'vitest';
import * as THREE from 'three';
import { authoredSkinIssue, garmentGeometryKey } from './garmentRendering';
import { makeFitSurface, updateFitSurface } from './fitSurface';
import type { FitZoneData, OutfitLayer } from './OutfitViewer';

it('TC-GAR-26: Fit, size labels and heatmap changes keep the geometry loading key', () => {
  const layer: OutfitLayer = { url: '/authored.glb', kind: 'catalog', label: 'Size S', fitRegions: [] };
  const key = garmentGeometryKey([layer]);
  assert.equal(garmentGeometryKey([{ ...layer, label: 'Size XL', fitBottom: true,
    fitRegions: [{ id: 'chest', status: 'tight' } as FitZoneData] }]), key);
  assert.notEqual(garmentGeometryKey([{ ...layer, url: '/other.glb' }]), key);
  assert.notEqual(garmentGeometryKey([{ ...layer, customTextureUrl: '/user-photo.png' }]), key);
});

it('TC-GAR-26: heatmap recolors its own buffer without changing authored geometry/material/transform', () => {
  const geometry = new THREE.BoxGeometry(.4, .7, .2);
  const material = new THREE.MeshStandardMaterial({ color: '#123456', roughness: .63 });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(.03, .8, .01);
  const parent = new THREE.Group();
  parent.add(mesh);
  parent.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(mesh);
  const positions = Array.from(geometry.attributes.position.array);
  const normals = Array.from(geometry.attributes.normal.array);
  const uv = Array.from(geometry.attributes.uv.array);
  const indices = Array.from(geometry.index!.array);
  const matrix = mesh.matrix.toArray();
  const regions = ['shoulder','chest','waist','hem','garment_length','sleeve_length','bicep']
    .map(id => ({ id, status: 'good', score: 100 } as FitZoneData));
  const overlay = makeFitSurface(mesh, bounds, regions, false)!;
  const colors = overlay.geometry.getAttribute('color');
  const before = Array.from(colors.array);
  updateFitSurface(overlay, mesh, bounds, regions.map(r => ({ ...r, status: 'tight', score: 20 })), false);
  assert.equal(overlay.geometry.getAttribute('color'), colors);
  assert.notDeepEqual(Array.from(colors.array), before);
  updateFitSurface(overlay, mesh, bounds, [], false);
  assert.ok(Array.from(colors.array).every(value => value === 0));
  assert.deepEqual(Array.from(geometry.attributes.position.array), positions);
  assert.deepEqual(Array.from(geometry.attributes.normal.array), normals);
  assert.deepEqual(Array.from(geometry.attributes.uv.array), uv);
  assert.deepEqual(Array.from(geometry.index!.array), indices);
  assert.deepEqual(mesh.matrix.toArray(), matrix);
  assert.equal(mesh.material, material);
  assert.equal(material.roughness, .63);
  overlay.geometry.dispose();
  (overlay.material as THREE.Material).dispose();
  geometry.dispose(); material.dispose();
});

it('TC-GAR-26: inspecting an exported skin preserves skeleton, inverse binds and weights', () => {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([0, 0, 0, 0], 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute([1, 0, 0, 0], 4));
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial());
  const bone = new THREE.Bone();
  mesh.add(bone);
  const skeleton = new THREE.Skeleton([bone]);
  mesh.bind(skeleton);
  const bind = mesh.bindMatrix.toArray();
  const inverseBind = mesh.bindMatrixInverse.toArray();
  assert.equal(authoredSkinIssue(mesh), undefined);
  assert.equal(mesh.skeleton, skeleton);
  assert.deepEqual(mesh.bindMatrix.toArray(), bind);
  assert.deepEqual(mesh.bindMatrixInverse.toArray(), inverseBind);
  assert.deepEqual(Array.from(geometry.attributes.skinWeight.array), [1, 0, 0, 0]);
  geometry.attributes.skinIndex.setX(0, 5);
  assert.ok(authoredSkinIssue(mesh));
  assert.equal(geometry.attributes.skinIndex.getX(0), 5);
  skeleton.dispose(); geometry.dispose(); (mesh.material as THREE.Material).dispose();
});
