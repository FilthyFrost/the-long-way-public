import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { computeMergedBounds } from '../../src/game/render/mergedBounds';

function bits(g: THREE.BufferGeometry) {
  const values = new Float64Array([...g.boundingBox!.min.toArray(), ...g.boundingBox!.max.toArray(), ...g.boundingSphere!.center.toArray(), g.boundingSphere!.radius]);
  return Array.from(new Uint8Array(values.buffer));
}
function compare(g: THREE.BufferGeometry, fast = true) {
  const before = Object.fromEntries(Object.entries(g.attributes).map(([name, attr]) => [name, new Uint8Array(attr.array.buffer, attr.array.byteOffset, attr.array.byteLength).slice()]));
  const original = g.clone();
  original.computeBoundingSphere(); original.computeBoundingBox();
  expect(computeMergedBounds(g)).toBe(fast);
  expect(bits(g)).toEqual(bits(original));
  for (const [name, bytes] of Object.entries(before)) {
    const a = g.getAttribute(name).array;
    expect(new Uint8Array(a.buffer, a.byteOffset, a.byteLength)).toEqual(bytes);
  }
  original.dispose();
}

describe('merged bounds preserve native exact extrema and sphere', () => {
  it('matches empty, coincident, signed zero, tiny and huge finite positions', () => {
    for (const positions of [[], [0,-0,0], [-0,0,-0,0,-0,0], [1,2,3,1,2,3], [1e-40,-1e-40,0,1e30,-1e30,5e29]]) {
      const g = new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
      compare(g); compare(g);
    }
  });
  it('keeps existing bounds object ownership and exact output under transforms', () => {
    const g = new THREE.BoxGeometry(2,3,4).clone();
    // BoxGeometry is intentionally not certified until cloned into BufferGeometry.
    Object.setPrototypeOf(g, THREE.BufferGeometry.prototype);
    g.computeBoundingBox(); g.computeBoundingSphere();
    const box=g.boundingBox, sphere=g.boundingSphere;
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(1250.1,-.25,84.2),new THREE.Quaternion().setFromEuler(new THREE.Euler(.17,.31,-.48)),new THREE.Vector3(-1.3,.7,2)));
    compare(g); expect(g.boundingBox).toBe(box); expect(g.boundingSphere).toBe(sphere);
  });
  it('matches randomized finite Float32 inputs byte for byte', () => {
    let seed=7919; const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
    for(let round=0;round<150;round++){
      const a=new Float32Array((round*13%239)*3);
      for(let i=0;i<a.length;i++)a[i]=(random()-.5)*Math.pow(2,Math.floor(random()*100)-50);
      compare(new THREE.BufferGeometry().setAttribute('position',new THREE.BufferAttribute(a,3)));
    }
  });
  it('falls back for interleaved/normalized/morph/custom/nonfinite inputs', () => {
    const attrs=[new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(new Float32Array([1,2,3,4,5,6]),3),3,0),new THREE.Int16BufferAttribute([1,2,3,4,5,6],3,true),new THREE.BufferAttribute(new Float64Array([1,2,3,4,5,6]),3)];
    for(const a of attrs)compare(new THREE.BufferGeometry().setAttribute('position',a),false);
    const morph=new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute([1,2,3],3));
    morph.morphAttributes.position=[new THREE.Float32BufferAttribute([4,5,6],3)]; compare(morph,false);
    const custom=new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute([1,2,3],3));
    const native=custom.computeBoundingBox; custom.computeBoundingBox=function(){return native.call(this);}; compare(custom,false);
    const error=vi.spyOn(console,'error').mockImplementation(()=>{});
    try { for(const bad of [NaN,Infinity,-Infinity])compare(new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute([bad,0,1],3)),false); } finally { error.mockRestore(); }
  });
  it('matches every sedan, pickup and RV GLB mesh after native local transform', async () => {
    if(!globalThis.ProgressEvent)vi.stubGlobal('ProgressEvent',class { constructor(public type:string){} });
    let count=0;
    for(const name of ['sedan','pickup','rv']) {
      const bytes=await readFile(new URL(`../../public/models/modcar/frames/${name}.glb`,import.meta.url));
      const gltf=await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');
      gltf.scene.updateMatrixWorld(true);
      gltf.scene.traverse(o=>{
        const m=o as THREE.Mesh; if(!m.isMesh)return;
        const g=m.geometry.clone(); g.applyMatrix4(m.matrixWorld);
        compare(g); g.dispose(); count++;
      });
    }
    expect(count).toBeGreaterThan(100);
  },20000);
  it('preserves complete merged car arrays, bounds, layers and source visibility', async () => {
    const modules=[];
    for(const search of ['?mergebounds=0&mergepreparedbounds=0','?mergebounds=1&mergepreparedbounds=0','?mergebounds=0&mergepreparedbounds=1','?mergebounds=1&mergepreparedbounds=1']) {
      vi.stubGlobal('location',{search}); vi.resetModules();
      modules.push(await import('../../src/game/render/carMerge'));
    }
    try {
      if(!globalThis.ProgressEvent)vi.stubGlobal('ProgressEvent',class { constructor(public type:string){} });
      for(const name of ['sedan','pickup','rv']) {
        const bytes=await readFile(new URL(`../../public/models/modcar/frames/${name}.glb`,import.meta.url));
        const gltf=await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');
        const snapshots=modules.map(({MergedCar})=>{
          const source=gltf.scene.clone(true), frame=new THREE.Group(); frame.add(source);
          frame.position.set(1541.25,-.73,87.625);frame.rotation.set(.17,.31,-.48);
          const merged=new MergedCar(frame,[{id:1,object:source,look:{paint:0x9e2f22,dirt:.2,rust:.3,wear:.15}}]);
          const state=merged.group.children.map(o=>{
            const mesh=o as THREE.Mesh,g=mesh.geometry;
            return {name:mesh.name,layers:mesh.layers.mask,bounds:bits(g),
              attributes:Object.entries(g.attributes).map(([name,a])=>[name,a.itemSize,a.normalized,Buffer.from(a.array.buffer,a.array.byteOffset,a.array.byteLength).toString('hex')]),
              index:Buffer.from(g.index!.array.buffer,g.index!.array.byteOffset,g.index!.array.byteLength).toString('hex')};
          });
          const visibility:boolean[]=[];source.traverse(o=>visibility.push(o.visible));
          merged.dispose();return {state,visibility};
        });
        for(const snapshot of snapshots.slice(1))expect(snapshot).toEqual(snapshots[0]);
      }
    } finally { vi.unstubAllGlobals(); vi.resetModules(); }
  },20000);
});

