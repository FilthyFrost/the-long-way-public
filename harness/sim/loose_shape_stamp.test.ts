import { expect, it } from 'vitest';
import * as THREE from 'three';
import { LooseShapeStamp } from '../../src/game/modcar/looseShapeStamp';

function fixture() {
  const root = new THREE.Group(), group = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
  root.add(group); group.add(mesh);
  const stamp = new LooseShapeStamp();
  expect(stamp.changed(root)).toBe(true);
  expect(stamp.changed(root)).toBe(false);
  return { root, group, mesh, stamp };
}

it('reuses an unchanged hierarchy but detects arbitrarily small relative transform changes', () => {
  const f = fixture();
  f.group.position.y = 1e-12;
  expect(f.stamp.changed(f.root)).toBe(true);
  expect(f.stamp.changed(f.root)).toBe(false);
});

it('detects raw unversioned position and index changes', () => {
  const f = fixture();
  const p = f.mesh.geometry.getAttribute('position');
  p.array[0] += 0.01;
  expect(f.stamp.changed(f.root)).toBe(true);
  expect(f.stamp.changed(f.root)).toBe(false);
  f.mesh.geometry.index!.array[0] = 4;
  expect(f.stamp.changed(f.root)).toBe(true);
  expect(f.stamp.changed(f.root)).toBe(false);
});

it('detects same-count nested model replacement and removal', () => {
  const f = fixture();
  f.group.remove(f.mesh);
  f.group.add(new THREE.Mesh(f.mesh.geometry));
  expect(f.stamp.changed(f.root)).toBe(true);
  f.group.clear();
  expect(f.stamp.changed(f.root)).toBe(true);
  expect(f.stamp.changed(f.root)).toBe(false);
});

it('detects attribute schema and fallback bounding-box changes', () => {
  const f = fixture();
  f.mesh.geometry.getAttribute('position').normalized = true;
  expect(f.stamp.changed(f.root)).toBe(true);
  f.mesh.geometry.computeBoundingBox();
  expect(f.stamp.changed(f.root)).toBe(true);
  f.mesh.geometry.boundingBox!.min.x -= 0.01;
  expect(f.stamp.changed(f.root)).toBe(true);
  expect(f.stamp.changed(f.root)).toBe(false);
});

it('detects an interleaved attribute changed before its upload version', () => {
  const f = fixture();
  const data = new THREE.InterleavedBuffer(new Float32Array([0,0,0,7,1,1,1,8,2,2,2,9]), 4);
  f.mesh.geometry.setAttribute('position', new THREE.InterleavedBufferAttribute(data, 3, 0));
  expect(f.stamp.changed(f.root)).toBe(true);
  data.array[4] = 3;
  expect(f.stamp.changed(f.root)).toBe(true);
  expect(f.stamp.changed(f.root)).toBe(false);
  f.stamp.forget(f.root);
  expect(f.stamp.changed(f.root)).toBe(true);
});

