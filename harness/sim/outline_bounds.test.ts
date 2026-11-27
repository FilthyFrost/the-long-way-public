import * as THREE from 'three';
import { expect, it } from 'vitest';
import { OutlineBounds } from '../../src/game/render/outlineBounds';

function camera() {
  const c = new THREE.PerspectiveCamera(65, 2560 / 1440, .06, 130000);
  c.position.set(1, 1.5, 6); c.lookAt(0, .3, 0); c.updateMatrixWorld(true); return c;
}
function run(b: OutlineBounds, c: THREE.PerspectiveCamera, g: THREE.BufferGeometry, m = new THREE.Matrix4(), w = 2560, h = 1440) { b.begin(c, w, h); b.include(g, m); return b.finish().clone(); }
const full = [0, 0, 1, 1];

it('bounds finite projected binary32 positions across rotated, mirrored and scaled original transforms', () => {
  const b = new OutlineBounds(), c = camera(), g = new THREE.BoxGeometry(.7, .45, .3);
  let seed = 71; const random = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);
  const f = Math.fround;
  const transform = (m: THREE.Matrix4, v: number[]) => Array.from({ length: 4 }, (_, r) => {
    let out = 0; for (let k = 0; k < 4; k++) out = f(out + f(f(m.elements[k * 4 + r]) * v[k])); return out;
  });
  for (let trial = 0; trial < 100; trial++) {
    const matrix = new THREE.Matrix4().compose(new THREE.Vector3((random() - .5) * 3, random(), (random() - .5) * 2), new THREE.Quaternion().setFromEuler(new THREE.Euler(random(), random(), random())), new THREE.Vector3((trial % 2 ? -1 : 1) * (.5 + random()), .5 + random(), .5 + random()));
    const rect = run(b, c, g, matrix), mv = new THREE.Matrix4().multiplyMatrices(c.matrixWorldInverse, matrix);
    expect((rect.z - rect.x) * (rect.w - rect.y)).toBeLessThan(.35);
    for (let i = 0; i < 50; i++) {
      const p = [f((random() - .5) * .7), f((random() - .5) * .45), f((random() - .5) * .3), 1];
      const clip = transform(c.projectionMatrix, transform(mv, p));
      const x = clip[0] / clip[3] * .5 + .5, y = clip[1] / clip[3] * .5 + .5;
      expect(x).toBeGreaterThanOrEqual(rect.x); expect(x).toBeLessThanOrEqual(rect.z);
      expect(y).toBeGreaterThanOrEqual(rect.y); expect(y).toBeLessThanOrEqual(rect.w);
    }
  }
  g.dispose();
});

it('keeps the entire original outer sample radius and unions multiple proxy objects', () => {
  const b = new OutlineBounds(), c = new THREE.PerspectiveCamera(60, 16/9, .06, 100); c.updateMatrixWorld(true);
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3));
  b.begin(c, 2560, 1440); b.include(g, new THREE.Matrix4().makeTranslation(-1, 0, -5)); b.include(g, new THREE.Matrix4().makeTranslation(1, 0, -5));
  const rect = b.finish(), radius = 4.6 * 1440 / 1080;
  for (const x of [-1, 1]) {
    const p = new THREE.Vector3(x, 0, -5).project(c);
    expect(rect.x).toBeLessThan(p.x*.5+.5-radius/2560); expect(rect.z).toBeGreaterThan(p.x*.5+.5+radius/2560);
    expect(rect.y).toBeLessThan(.5-radius/1440); expect(rect.w).toBeGreaterThan(.5+radius/1440);
  } g.dispose();
});

it('falls back for near crossings, nonfinite transforms/vertices and unknown position layouts', () => {
  const b = new OutlineBounds(), c = new THREE.PerspectiveCamera(60, 1, .1, 100); c.updateMatrixWorld(true);
  const g = new THREE.BoxGeometry(1, 1, 1);
  expect(run(b,c,g).toArray()).toEqual(full);
  expect(run(b,c,g,new THREE.Matrix4().makeTranslation(0,0,-.2)).toArray()).toEqual(full);
  const m = new THREE.Matrix4().makeTranslation(0,0,-4); m.elements[3] = NaN;
  expect(run(b,c,g,m).toArray()).toEqual(full);
  const bad = new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute([NaN,0,-2],3));
  expect(run(b,c,bad).toArray()).toEqual(full);
  const integer = new THREE.BufferGeometry().setAttribute('position',new THREE.Int16BufferAttribute([0,0,-2],3));
  expect(run(b,c,integer).toArray()).toEqual(full); g.dispose();bad.dispose();integer.dispose();
});

it('invalidates bounds on uploaded position edits, attribute replacement and array replacement', () => {
  const b=new OutlineBounds(),c=new THREE.PerspectiveCamera(60,1,.1,100);c.updateMatrixWorld(true);
  const g=new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute([0,0,-3],3));
  const first=run(b,c,g);const p=g.getAttribute('position') as THREE.BufferAttribute;p.setX(0,1);p.needsUpdate=true;
  const edit=run(b,c,g);expect(edit.x).toBeGreaterThan(first.z);
  g.setAttribute('position',new THREE.Float32BufferAttribute([-1,0,-3],3));const replace=run(b,c,g);expect(replace.z).toBeLessThan(first.x);
  (g.getAttribute('position') as THREE.BufferAttribute).array=new Float32Array([.5,0,-3]);expect(run(b,c,g).x).toBeGreaterThan(first.z);g.dispose();
});

it('caps first-use scan work and keeps the exact original full-screen path until every vertex is checked', () => {
  const b=new OutlineBounds(),c=camera(),vertices=new Float32Array(6000*3);
  for(let i=0;i<6000;i++)vertices[i*3]=(i%3)*.1;
  const g=new THREE.BufferGeometry().setAttribute('position',new THREE.BufferAttribute(vertices,3));
  expect(run(b,c,g).toArray()).toEqual(full);expect(b.stats.scannedVertices).toBe(2048);
  expect(run(b,c,g).toArray()).toEqual(full);expect(b.stats.scannedVertices).toBe(4096);
  expect(run(b,c,g).toArray()).not.toEqual(full);expect(b.stats.scannedVertices).toBe(6000);
  run(b,c,g);expect(b.stats.scannedVertices).toBe(6000);
  const p=g.getAttribute('position');p.setX(5999,3);p.needsUpdate=true;
  expect(run(b,c,g).toArray()).toEqual(full);expect(b.stats.scannedVertices).toBe(8048);g.dispose();
});

it('adapts original-radius pixel expansion to native resolution changes without retaining an old rectangle', () => {
  const b=new OutlineBounds(),c=new THREE.PerspectiveCamera(60,1,.1,100);c.updateMatrixWorld(true);
  const g=new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute([0,0,-3],3));
  const small=run(b,c,g,new THREE.Matrix4(),320,320),large=run(b,c,g,new THREE.Matrix4(),2560,2560);
  expect(small.z-small.x).toBeGreaterThan(large.z-large.x);
  b.begin(c,2560,2560);expect(b.finish().toArray()).toEqual(full);g.dispose();
});
