import { expect, it } from 'vitest';
import * as THREE from 'three';
import { GeometryBytes } from '../../src/game/render/geometryBytes';
import { MergeSnapshot } from '../../src/game/render/mergeSnapshot';

it('detects first, middle and final raw edits for every geometry component width', () => {
  for (const C of [Uint8Array, Int8Array, Uint16Array, Int16Array, Uint32Array, Int32Array, Float32Array, Float64Array]) {
    for (const at of [0, 17, 32]) {
      const a = new C(33);
      for (let i = 0; i < a.length; i++) a[i] = i % 13;
      const stamp = new GeometryBytes(a);
      expect(stamp.matches()).toBe(true);
      const before = a[at]; a[at] = before + 1;
      expect(stamp.matches()).toBe(false);
      a[at] = before; expect(stamp.matches()).toBe(true);
    }
  }
});

it('guards unaligned subarrays and all 0..3-byte tails without reading outside their view', () => {
  for (let offset = 0; offset < 8; offset++) for (let length = 0; length < 40; length++) {
    const parent = new Uint8Array(64).fill(71), a = parent.subarray(offset, offset + length);
    const stamp = new GeometryBytes(a);
    if (offset) parent[offset - 1]++;
    parent[offset + length]++;
    expect(stamp.matches()).toBe(true);
    if (length) { a[length - 1]++; expect(stamp.matches()).toBe(false); }
  }
});

it('preserves signed zero and NaN payload bits exactly', () => {
  const a = new Float32Array([0, -0, NaN, Infinity, -Infinity]);
  const bits = new Uint32Array(a.buffer), stamp = new GeometryBytes(a);
  expect(stamp.matches()).toBe(true);
  a[0] = -0; expect(stamp.matches()).toBe(false); a[0] = 0;
  const nan = bits[2]; bits[2] ^= 1; expect(Number.isNaN(a[2])).toBe(true);
  expect(stamp.matches()).toBe(false); bits[2] = nan; expect(stamp.matches()).toBe(true);
});

it('rejects a detached nonempty source buffer', () => {
  const a = new Float32Array([1, 2, 3]), stamp = new GeometryBytes(a);
  structuredClone(a.buffer, { transfer: [a.buffer] });
  expect(stamp.matches()).toBe(false);
});

it('rejects a resized length-tracking source array', () => {
  const ResizableBuffer = ArrayBuffer as unknown as { new (bytes: number, options: { maxByteLength: number }): ArrayBuffer & { resize(bytes: number): void } };
  const buffer = new ResizableBuffer(12, { maxByteLength: 24 });
  const a = new Float32Array(buffer), stamp = new GeometryBytes(a);
  expect(stamp.matches()).toBe(true);
  buffer.resize(24);
  expect(stamp.matches()).toBe(false);
});

it('keeps deep merge snapshots sensitive to interleaved raw edits, replacement and schema changes', () => {
  for (const mutate of [
    (m: THREE.Mesh) => { (m.geometry.getAttribute('position') as THREE.InterleavedBufferAttribute).data.array[3]++; },
    (m: THREE.Mesh) => { m.geometry.setAttribute('position', m.geometry.getAttribute('position').clone()); },
    (m: THREE.Mesh) => { m.geometry.getAttribute('position').normalized = true; },
  ]) {
    const root = new THREE.Group(), geometry = new THREE.BufferGeometry();
    const data = new THREE.InterleavedBuffer(new Float32Array([0,0,0,1, 1,0,0,1, 0,1,0,1]), 4);
    geometry.setAttribute('position', new THREE.InterleavedBufferAttribute(data, 3, 0));
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial()); root.add(mesh);
    const snapshot = new MergeSnapshot(root, [{ object: mesh, look: {} }], () => false);
    expect(snapshot.valid()).toBe(true); mutate(mesh); expect(snapshot.valid()).toBe(false);
  }
});
