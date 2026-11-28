import { readFileSync } from 'node:fs';
import { transformSync } from 'esbuild';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { cloneForPreparedMerge } from '../../src/game/render/mergeSelectiveCopy';

// Compare the production prepared() body with its original allocation path; the
// oracle is independent of page flags and does not duplicate the preparation code.
const source = readFileSync(new URL('../../src/game/render/carMerge.ts', import.meta.url), 'utf8');
const start = source.indexOf('function prepared(');
const body = source.slice(start, source.indexOf('/** a mesh', start)).replace('  if (MERGE_PREPARED_BOUNDS_ENABLED) deferPreparedBounds(src, g, m);', '');
const originalBody = body
  .replace('const g = MERGE_SELECTIVE_COPY_ENABLED ? cloneForPreparedMerge(src, !!paint) : src.clone();', 'const g = src.clone();')
  .replaceAll('ownedFloat32Attribute(', 'new THREE.Float32BufferAttribute(');
const ordinal = (n: number) => {
  const ix = n > 65535 ? new Uint32Array(n) : new Uint16Array(n);
  for (let i = 0; i < n; i++) ix[i] = i;
  return new THREE.BufferAttribute(ix, 1);
};
type Prepared = (g: THREE.BufferGeometry, m: THREE.Matrix4, p: THREE.Color | null, w: THREE.Vector4, id: number) => THREE.BufferGeometry;
function compile(text: string, selective: boolean, direct: boolean): Prepared {
  const code = transformSync(text, { loader: 'ts', target: 'es2022' }).code;
  return new Function('THREE', 'KEEP', 'ordinal', 'MERGE_SELECTIVE_COPY_ENABLED', 'cloneForPreparedMerge', 'ownedFloat32Attribute', `${code};return prepared;`)(
    THREE, ['position', 'normal', 'uv', 'color', 'aPaint', 'aWear', 'aPartId'], ordinal, selective, cloneForPreparedMerge,
    (a: Float32Array<ArrayBuffer>, n: number) => new THREE.Float32BufferAttribute(direct ? a.buffer : a, n),
  );
}
const original = compile(originalBody, false, false);
function fixture(kind: string): THREE.BufferGeometry {
  const box = new THREE.BoxGeometry(2, 3, 4);
  const g = new THREE.BufferGeometry().copy(box); box.dispose();
  const n = g.attributes.position.count;
  g.name = 'oracle'; g.userData = { crustGroups: true, kept: 1 };
  g.setAttribute('color', new THREE.Uint8BufferAttribute(new Uint8Array(n * 4).fill(173), 4, true));
  g.setAttribute('aPaint', new THREE.Float32BufferAttribute(new Float32Array(n * 3).fill(.25), 3));
  g.setAttribute('aWear', new THREE.Float32BufferAttribute(new Float32Array(n * 4).fill(.3), 4));
  g.setAttribute('aPartId', new THREE.Float32BufferAttribute(new Float32Array(n).fill(9), 1));
  g.setAttribute('tangent', new THREE.Float32BufferAttribute(new Float32Array(n * 4).fill(.5), 4));
  if (kind === 'no-index') g.setIndex(null);
  if (kind === 'missing-normal') g.deleteAttribute('normal');
  if (kind === 'missing-uv') g.deleteAttribute('uv');
  if (kind === 'no-color') g.deleteAttribute('color');
  if (kind === 'morph') g.morphAttributes.position = [g.attributes.position.clone()];
  if (kind === 'interleaved') {
    const a = new Float32Array(g.attributes.position.array);
    g.setAttribute('position', new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(a, 3), 3, 0));
  }
  if (kind === 'subclass') {
    const subclass = new THREE.InstancedBufferGeometry();
    THREE.BufferGeometry.prototype.copy.call(subclass, g); return subclass;
  }
  g.computeBoundingBox(); g.computeBoundingSphere(); return g;
}
function snapshot(g: THREE.BufferGeometry) {
  const attr = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) => ({
    constructor: a.constructor.name, itemSize: a.itemSize, normalized: a.normalized,
    bytes: Buffer.from(a.array.buffer, a.array.byteOffset, a.array.byteLength).toString('hex'),
  });
  return {
    attributes: Object.entries(g.attributes).map(([k, a]) => [k, attr(a)]),
    index: g.index ? attr(g.index) : null, name: g.name, groups: g.groups,
    drawRange: { ...g.drawRange }, userData: { ...g.userData },
    morph: Object.keys(g.morphAttributes), relative: g.morphTargetsRelative,
    box: g.boundingBox ? [...g.boundingBox.min.toArray(), ...g.boundingBox.max.toArray()] : null, sphere: g.boundingSphere ? [...g.boundingSphere.center.toArray(), g.boundingSphere.radius] : null,
  };
}
describe('prepared geometry allocation alternatives', () => {
  for (const [label, selective, direct] of [['selective', true, false], ['direct', false, true], ['both', true, true]] as const) {
    it(`${label} keeps original bytes and source arrays across formats and mirrored transforms`, () => {
      const candidate = compile(body, selective, direct);
      for (const kind of ['ordinary', 'no-index', 'missing-normal', 'missing-uv', 'no-color', 'morph', 'interleaved', 'subclass']) {
        for (const paint of [null, new THREE.Color(.1, .4, .8)]) for (const mirrored of [false, true]) {
          const a = fixture(kind), b = fixture(kind);
          const before = snapshot(b).attributes;
          const m = new THREE.Matrix4().compose(new THREE.Vector3(1, 2, -3), new THREE.Quaternion().setFromEuler(new THREE.Euler(.2, .7, -.3)), new THREE.Vector3(mirrored ? -2 : 2, .7, 1.3));
          const w = new THREE.Vector4(.1, .2, .3, .4);
          const x = original(a, m, paint, w, 7), y = candidate(b, m, paint, w, 7);
          expect(snapshot(y), `${kind}/${!!paint}/${mirrored}`).toEqual(snapshot(x));
          expect(snapshot(b).attributes).toEqual(before);
          for (const k of ['color', 'aWear', 'aPartId']) expect(y.attributes[k].array.buffer).not.toBe(b.attributes[k]?.array.buffer);
          x.dispose(); y.dispose(); a.dispose(); b.dispose();
        }
      }
    });
  }
  it('preserves custom clone callbacks through native fallback', () => {
    const g = fixture('ordinary'), a = g.getAttribute('color') as THREE.BufferAttribute;
    const native = a.clone; let calls = 0;
    a.clone = function () { calls++; return native.call(this); };
    cloneForPreparedMerge(g, true).dispose(); expect(calls).toBe(1); g.dispose();
  });
});
