import * as THREE from 'three';
import { expect, it } from 'vitest';
import { OutlinePartBounds } from '../../src/game/render/outlinePartBounds';
import { OutlineBounds } from '../../src/game/render/outlineBounds';

function geometry(indexed = false) {
  const g = new THREE.BufferGeometry()
    .setAttribute('position', new THREE.Float32BufferAttribute([-.2, 0, -4, .2, 0, -4, 0, .3, -4, -20, 0, 1, 20, 0, 1, 0, 20, 1], 3))
    .setAttribute('aPartId', new THREE.Float32BufferAttribute([1, 1, 1, 2, 2, 2], 1));
  if (indexed) g.setIndex([0, 1, 2, 3, 4, 5]);
  return g;
}
const full = [0, 0, 1, 1];

it('rejects fixed-index primitive restart even when its numeric index fits the position array', () => {
  const g = new THREE.BufferGeometry()
    .setAttribute('position', new THREE.BufferAttribute(new Float32Array(65536 * 3), 3))
    .setAttribute('aPartId', new THREE.BufferAttribute(new Float32Array(65536).fill(1), 1));
  g.setIndex(new THREE.BufferAttribute(new Uint16Array([0, 65535, 1, 2, 3, 4]), 1));
  const p = new OutlinePartBounds();
  expect(p.get(g, 1, 2048)).toBeNull(); expect(p.fallback).toBe(true); expect(p.empty).toBe(false);
  g.dispose();
});
function rect(g: THREE.BufferGeometry, id: number, bounds = new OutlineBounds(new OutlinePartBounds())) {
  const c = new THREE.PerspectiveCamera(60, 16 / 9, .06, 100); c.updateMatrixWorld(true);
  bounds.begin(c, 2560, 1440); bounds.include(g, new THREE.Matrix4(), id); return bounds.finish().clone();
}

it('bounds actual constant-ID triangles while unrelated merged parts cross the near plane', () => {
  for (const indexed of [false, true]) {
    const g = geometry(indexed), p = new OutlinePartBounds();
    expect(p.get(g, 1, 2048)?.min.toArray()).toEqual([Math.fround(-.2), 0, -4]);
    expect(p.scannedVertices).toBe(6);
    expect(p.get(g, 2, 2048)?.max.toArray()).toEqual([20, 20, 1]);
    expect(p.scannedVertices).toBe(0);
    const bounded = rect(g, 1); expect((bounded.z - bounded.x) * (bounded.w - bounded.y)).toBeLessThan(.01);
    expect(rect(g, 2).toArray()).toEqual(full);
    expect(rect(g, 1, new OutlineBounds(null)).toArray()).toEqual(full);
    g.dispose();
  }
});

it('rejects mixed-ID triangles whose interpolated target ID is absent from vertices', () => {
  const g = geometry(); g.setAttribute('aPartId', new THREE.Float32BufferAttribute([1, 1, 1, 1, 3, 3], 1));
  const p = new OutlinePartBounds(); expect(p.get(g, 2, 2048)).toBeNull(); expect(p.fallback).toBe(true);
  expect(rect(g, 2).toArray()).toEqual(full);
  expect(p.get(g, 1, 2048)).toBeNull(); expect(p.scannedVertices).toBe(0); g.dispose();
});

it('shares the strict2048vertex frame budget and never exposes a partial part census', () => {
  const count = 6000, positions = new Float32Array(count * 3), ids = new Float32Array(count).fill(1);
  for (let i = 0; i < count; i++) { positions[i * 3] = i % 3 * .1; positions[i * 3 + 2] = -4; }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(positions, 3)).setAttribute('aPartId', new THREE.BufferAttribute(ids, 1));
  const bounds = new OutlineBounds(new OutlinePartBounds());
  expect(rect(g, 1, bounds).toArray()).toEqual(full); expect(bounds.stats.scannedVertices).toBe(2046);
  expect(rect(g, 1, bounds).toArray()).toEqual(full); expect(bounds.stats.scannedVertices).toBe(4092);
  expect(rect(g, 1, bounds).toArray()).not.toEqual(full); expect(bounds.stats.scannedVertices).toBe(6000);
  rect(g, 1, bounds); expect(bounds.stats.scannedVertices).toBe(6000);
  const bad = geometry(); bad.getAttribute('aPartId').setX(0, 9);
  const c = new THREE.PerspectiveCamera(60, 1, .06, 100); c.updateMatrixWorld(true);
  bounds.begin(c, 2560, 1440); const before = bounds.stats.scannedVertices; bounds.include(bad, new THREE.Matrix4(), 1);
  expect(bounds.stats.scannedVertices - before).toBeLessThanOrEqual(2048); g.dispose(); bad.dispose();
});

it('invalidates on position/index/ID versions, identity, arrays and triangle membership', () => {
  const g = geometry(true), p = new OutlinePartBounds();
  p.get(g, 1, 2048);
  const positions = g.getAttribute('position') as THREE.BufferAttribute; positions.setX(0, -1); positions.needsUpdate = true;
  expect(p.get(g, 1, 2048)?.min.x).toBe(-1); expect(p.scannedVertices).toBe(6);
  const ids = g.getAttribute('aPartId') as THREE.BufferAttribute; for (let i = 0; i < 3; i++) ids.setX(i, 3); ids.needsUpdate = true;
  expect(p.get(g, 3, 2048)?.min.x).toBe(-1); expect(p.scannedVertices).toBe(6);
  g.index!.setX(0, 3); g.index!.needsUpdate = true; expect(p.get(g, 3, 2048)).toBeNull(); expect(p.fallback).toBe(true);
  g.setIndex([0, 1, 2]); expect(p.get(g, 3, 2048)?.min.x).toBe(-1); expect(p.scannedVertices).toBe(3);
  ids.array = new Float32Array([4, 4, 4, 2, 2, 2]); expect(p.get(g, 4, 2048)?.min.x).toBe(-1);
  g.setAttribute('aPartId', new THREE.Float32BufferAttribute([5, 5, 5, 2, 2, 2], 1)); expect(p.get(g, 5, 2048)?.min.x).toBe(-1);
  positions.array = new Float32Array([-.7, 0, -4, .2, 0, -4, 0, .3, -4, -20, 0, 1, 20, 0, 1, 0, 20, 1]);
  expect(p.get(g, 5, 2048)?.min.x).toBe(Math.fround(-.7)); g.dispose();
});

it('uses whole bounds for unsupported layouts, unknown IDs, bad indices and unaligned draw starts', () => {
  for (const change of [
    (g: THREE.BufferGeometry) => g.setAttribute('aPartId', new THREE.Uint16BufferAttribute([1, 1, 1, 2, 2, 2], 1)),
    (g: THREE.BufferGeometry) => { g.getAttribute('aPartId').normalized = true; },
    (g: THREE.BufferGeometry) => { g.getAttribute('aPartId').setX(0, NaN); },
    (g: THREE.BufferGeometry) => { g.getAttribute('aPartId').setX(0, 4096); },
    (g: THREE.BufferGeometry) => { g.getAttribute('position').setX(0, Infinity); },
    (g: THREE.BufferGeometry) => g.setIndex([0, 1, 500, 3, 4, 5]),
    (g: THREE.BufferGeometry) => g.setDrawRange(1, 3),
  ]) {
    const g = geometry(), p = new OutlinePartBounds(); change(g);
    expect(p.get(g, 1, 2048)).toBeNull(); expect(p.fallback).toBe(true); expect(rect(g, 1).toArray()).toEqual(full); g.dispose();
  }
  const g = geometry(), p = new OutlinePartBounds();
  expect(p.get(g, 22, 2048)).toBeNull(); expect(p.fallback).toBe(false); expect(p.empty).toBe(true);
  expect(p.get(g, .5, 2048)).toBeNull(); expect(p.fallback).toBe(true); g.dispose();
});

it('retains excluded triangles conservatively and does not use mutable geometry groups to shrink bounds', () => {
  const g = geometry(true), p = new OutlinePartBounds();
  g.setDrawRange(3, 3); g.addGroup(3, 3, 0);
  expect(p.get(g, 1, 2048)?.min.z).toBe(-4);
  g.clearGroups(); g.setDrawRange(0, 6); expect(p.get(g, 1, 2048)?.min.z).toBe(-4); expect(p.scannedVertices).toBe(0);
  g.setDrawRange(1, 3); expect(p.get(g, 1, 2048)).toBeNull(); expect(p.fallback).toBe(true); g.dispose();
});

it('omits only proven zero-mask material buckets missing the requested part after a complete census', () => {
  const target = geometry(true); target.setIndex([0, 1, 2]);
  const other = geometry(true); other.setIndex([3, 4, 5]);
  const bounds = new OutlineBounds(new OutlinePartBounds()), c = new THREE.PerspectiveCamera(60, 16 / 9, .06, 100);
  c.updateMatrixWorld(true); bounds.begin(c, 2560, 1440);
  bounds.include(other, new THREE.Matrix4(), 1); bounds.include(target, new THREE.Matrix4(), 1);
  const both = bounds.finish().clone(); expect(both.toArray()).toEqual(rect(target, 1).toArray());
  expect((both.z - both.x) * (both.w - both.y)).toBeLessThan(.01);
  const pending = new OutlinePartBounds(); expect(pending.get(other, 1, 0)).toBeNull(); expect(pending.empty).toBe(false);
  expect(pending.get(other, 1, 3)).toBeNull(); expect(pending.empty).toBe(true);
  other.getAttribute('aPartId').setX(3, 1); other.getAttribute('aPartId').needsUpdate = true;
  expect(pending.get(other, 1, 3)).toBeNull(); expect(pending.empty).toBe(false); expect(pending.fallback).toBe(true);
  target.dispose(); other.dispose();
});
