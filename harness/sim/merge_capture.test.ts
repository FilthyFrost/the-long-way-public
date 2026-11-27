import * as THREE from 'three';
import { expect, it } from 'vitest';
import { MergedCar, MergeLeaseInvalidated } from '../../src/game/render/carMerge';
import { MergeSnapshot } from '../../src/game/render/mergeSnapshot';

function fixture(change?: (meshes: THREE.Mesh[]) => void, lazy = true) {
  const frame = new THREE.Group(), material = new THREE.MeshBasicMaterial(); material.name = 'paint';
  const meshes = Array.from({length: 3}, (_, i) => { const m = new THREE.Mesh(new THREE.BoxGeometry(),material); m.position.x = i * 2; frame.add(m); return m; });
  change?.(meshes); frame.updateMatrixWorld(true);
  const entries = meshes.map((object,i) => ({object,id:i+1,look:{paint:0x123456,dirt:.2}}));
  const snapshot = new MergeSnapshot(frame,entries,()=>false,lazy);
  const merged = new MergedCar(frame,entries,()=>false,true,{beforeMesh: m=>snapshot.validMesh(m),beforePublish:()=>snapshot.valid()});
  const step = () => { if (!snapshot.valid(false)) throw new MergeLeaseInvalidated(); return merged.step(0); };
  const finish = () => { for(let i=0;i<50;i++) if(step())return; throw Error('did not finish'); };
  return {frame,meshes,entries,snapshot,merged,step,finish};
}
const contents = (group: THREE.Group) => group.children.map(o=>{const g=(o as THREE.Mesh).geometry;return{index:Array.from(g.index!.array),attrs:Object.fromEntries(Object.entries(g.attributes).map(([k,a])=>[k,Array.from(a.array)])),box:g.boundingBox};});

it('takes no eager bytes and copies a before-read edit exactly as the current synchronous reference',()=>{
  const f=fixture(); expect(f.snapshot.captureStats).toEqual({arrays:0,bytes:0});
  f.step(); const before=f.snapshot.captureStats.bytes; expect(before).toBeGreaterThan(0);
  f.meshes[1].geometry.attributes.position.array[0]+=.125;
  expect(f.snapshot.valid(false)).toBe(true);
  const ref=fixture(m=>{m[1].geometry.attributes.position.array[0]+=.125;});
  f.finish(); ref.finish(); expect(contents(f.merged.group)).toEqual(contents(ref.merged.group));
  f.merged.dispose(); ref.merged.dispose();
});

it('compares final bytes against what was actually read, not against constructor-time values',()=>{
  const f=fixture(), a=f.meshes[0].geometry.attributes.position.array, original=a[0];
  a[0]=original+.125; f.step(); a[0]=original;
  expect(()=>f.finish()).toThrow(MergeLeaseInvalidated);
  expect(f.meshes.every(m=>m.visible)).toBe(true); f.merged.dispose();
});

it('rejects changes after reading and accepts exact restoration to the copied value',()=>{
  for(const restore of [false,true]) {
    const f=fixture(); f.step(); const a=f.meshes[0].geometry.attributes.position.array, old=a[0]; a[0]=old+.125;
    if(restore) {a[0]=old; expect(()=>f.finish()).not.toThrow();}
    else expect(()=>f.finish()).toThrow(MergeLeaseInvalidated);
    f.merged.dispose();
  }
});

it('reuses one ledger for shared array identities and checks it again before repeated reads',()=>{
  const f=fixture(m=>{m[1].geometry.setAttribute('position',m[0].geometry.getAttribute('position'));});
  f.step(); const firstBytes=f.snapshot.captureStats.bytes;
  const a=f.meshes[0].geometry.attributes.position.array; a[0]+=.125;
  expect(()=>f.step()).toThrow(MergeLeaseInvalidated);
  expect(f.snapshot.captureStats.bytes).toBe(firstBytes); f.merged.dispose();
});

it('retains independent byte dependencies for overlapping views of the same buffer',()=>{
  const f=fixture(m=>{
    const a=new Float32Array(75); a.set(m[0].geometry.attributes.position.array);
    m[0].geometry.setAttribute('position',new THREE.BufferAttribute(a.subarray(0,72),3));
    m[1].geometry.setAttribute('position',new THREE.BufferAttribute(a.subarray(3,75),3));
  });
  f.step(); const a=f.meshes[0].geometry.attributes.position.array, old=a[3]; a[3]=old+.125;
  f.step(); a[3]=old; // First view now matches, second view was copied while the overlap differed.
  expect(()=>f.finish()).toThrow(MergeLeaseInvalidated);
  expect(f.meshes.every(m=>m.visible)).toBe(true); f.merged.dispose();
});

it('does not require bytes of unread hidden geometry while preserving its visibility/hierarchy guard',()=>{
  const f=fixture(m=>{m[2].visible=false;}); f.step();
  f.meshes[2].geometry.attributes.position.array[0]+=.5;
  expect(()=>f.finish()).not.toThrow(); f.merged.dispose();
  const h=fixture(m=>{m[2].visible=false;}); h.step(); h.meshes[2].visible=true;
  expect(h.snapshot.valid(false)).toBe(false); h.merged.dispose();
});

it('retains eager semantics by default and refuses concurrent worker-writable arrays',()=>{
  const eager=fixture(undefined,false); eager.meshes[0].geometry.attributes.position.array[0]+=.1;
  expect(()=>eager.step()).toThrow(MergeLeaseInvalidated); eager.merged.dispose();
  if(typeof SharedArrayBuffer!=='undefined') {
    const shared=fixture(m=>m[0].geometry.setAttribute('position',new THREE.BufferAttribute(new Float32Array(new SharedArrayBuffer(72*4)),3)));
    expect(()=>shared.step()).toThrow(MergeLeaseInvalidated); shared.merged.dispose();
  }
});

it('keeps schema, matrix, material and look validation before and after lazy capture',()=>{
  for(const change of [
    (f:ReturnType<typeof fixture>)=>{f.meshes[1].position.x+=1e-12;},
    (f:ReturnType<typeof fixture>)=>{f.meshes[1].material=new THREE.MeshBasicMaterial();},
    (f:ReturnType<typeof fixture>)=>{f.entries[1].look.paint=0xffffff;},
    (f:ReturnType<typeof fixture>)=>{f.meshes[1].geometry.setAttribute('position',new THREE.Float32BufferAttribute(new Float32Array(72),3));},
  ]){const f=fixture();f.step();change(f);expect(f.snapshot.valid(false)).toBe(false);f.merged.dispose();}
});

it('matches synchronous mirrored, unindexed and grouped material output',()=>{
  const change = (m: THREE.Mesh[]) => {
    m[0].scale.x = -1;
    m[1].geometry = m[1].geometry.toNonIndexed(); m[1].geometry.deleteAttribute('normal');
    m[2].material = Array.from({length:6},(_,i)=>{const material=new THREE.MeshBasicMaterial();material.name=i%2?'steel':'paint';return material;});
  };
  const f=fixture(change), reference=fixture(change);
  const sync=new MergedCar(reference.frame,reference.entries,()=>false);
  f.finish(); expect(contents(f.merged.group)).toEqual(contents(sync.group));
  f.merged.dispose(); sync.dispose(); reference.merged.dispose();
});

it('rejects length-tracking schema changes before the first byte capture',()=>{
  const ResizableBuffer = ArrayBuffer as unknown as {new (bytes:number, options:{maxByteLength:number}):ArrayBuffer & {resize(bytes:number):void}};
  const buffer=new ResizableBuffer(72*4,{maxByteLength:144*4});
  const f=fixture(m=>m[0].geometry.setAttribute('position',new THREE.BufferAttribute(new Float32Array(buffer),3)));
  buffer.resize(144*4); expect(f.snapshot.valid(false)).toBe(false); expect(f.snapshot.captureStats.bytes).toBe(0); f.merged.dispose();
});
