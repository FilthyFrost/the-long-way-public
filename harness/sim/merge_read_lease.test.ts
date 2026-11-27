import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { MergedCar, MergeLeaseInvalidated } from '../../src/game/render/carMerge';
import { MergeSnapshot } from '../../src/game/render/mergeSnapshot';

function fixture() {
  const frame = new THREE.Group();
  const material = new THREE.MeshBasicMaterial(); material.name = 'paint';
  const meshes = Array.from({length:3}, (_,i) => {
    const g = i === 2 ? new THREE.BoxGeometry().toNonIndexed() : new THREE.BoxGeometry();
    if (i === 2) g.deleteAttribute('normal');
    const m = new THREE.Mesh(g, material); m.position.x = i * 2; if (i===1) m.scale.x = -1;
    frame.add(m); return m;
  });
  frame.updateMatrixWorld(true);
  const entries = meshes.map((object,i) => ({object,id:i+1,look:{paint:0x123456,dirt:.2}}));
  const snapshot = new MergeSnapshot(frame,entries,()=>false);
  const read = vi.fn((m:THREE.Mesh) => snapshot.validMesh(m));
  const publish = vi.fn(() => snapshot.valid());
  const merged = new MergedCar(frame,entries,()=>false,true,{beforeMesh:read,beforePublish:publish});
  const step = () => { if (!snapshot.valid(false)) throw new MergeLeaseInvalidated(); return merged.step(0); };
  return {frame,meshes,entries,snapshot,merged,step,read,publish};
}
function finish(f:ReturnType<typeof fixture>) {
  for(let i=0;i<50;i++) if(f.step())return;
  throw new Error('merge did not finish');
}
function contents(group:THREE.Group) {
  return group.children.map(o => { const g=(o as THREE.Mesh).geometry; return {
    index:Array.from(g.index!.array),attrs:Object.fromEntries(Object.entries(g.attributes).map(([k,a])=>[k,Array.from(a.array)])),
    box:g.boundingBox, sphere:g.boundingSphere,
  }; });
}

it('copies the identical geometry with one exact check per source and one final full guard',()=>{
  const f=fixture(), reference=fixture();
  const sync=new MergedCar(reference.frame,reference.entries,()=>false);
  finish(f);
  expect(contents(f.merged.group)).toEqual(contents(sync.group));
  expect(f.read).toHaveBeenCalledTimes(3);expect(f.publish).toHaveBeenCalledTimes(1);
  expect(f.meshes.every(m=>!m.visible)).toBe(true);
  f.merged.dispose();sync.dispose();reference.merged.dispose();
});
it('catches unversioned bytes immediately before a not-yet-read mesh is copied',()=>{
  const f=fixture();expect(f.step()).toBe(false);
  f.meshes[1].geometry.attributes.position.array[0]+=.125;
  expect(f.snapshot.valid(false)).toBe(true);
  expect(()=>f.step()).toThrow(MergeLeaseInvalidated);
  expect(f.meshes.every(m=>m.visible)).toBe(true);expect(f.publish).not.toHaveBeenCalled();
  f.merged.dispose();
});
it('rejects a previously-read source changed before publication, before hiding any original',()=>{
  const f=fixture();f.step();f.meshes[0].geometry.attributes.position.array[0]+=.125;
  expect(()=>finish(f)).toThrow(MergeLeaseInvalidated);
  expect(f.publish).toHaveBeenCalledTimes(1);expect(f.meshes.every(m=>m.visible)).toBe(true);
  const disposed=f.merged.group.children.map(o=>vi.spyOn((o as THREE.Mesh).geometry,'dispose'));
  const sourceDisposed=f.meshes.map(m=>vi.spyOn(m.geometry,'dispose'));
  f.merged.dispose();expect(disposed.every(s=>s.mock.calls.length===1)).toBe(true);
  expect(sourceDisposed.every(s=>s.mock.calls.length===0)).toBe(true);
});
it.each([0,1])('transient raw edits restored outside the atomic mesh read leave exact output (mesh %i)',which=>{
  const f=fixture(),ref=fixture();f.step();
  const a=f.meshes[which].geometry.attributes.position.array,old=a[0];a[0]=old+.125;a[0]=old;
  finish(f);finish(ref);expect(contents(f.merged.group)).toEqual(contents(ref.merged.group));
  f.merged.dispose();ref.merged.dispose();
});
it('retains metadata guards for transforms, hierarchy, source identities and look changes',()=>{
  for(const change of [
    (f:ReturnType<typeof fixture>)=>{f.meshes[1].position.x+=1e-12;},
    (f:ReturnType<typeof fixture>)=>{f.meshes[1].material=new THREE.MeshBasicMaterial();},
    (f:ReturnType<typeof fixture>)=>{f.meshes[1].add(new THREE.Group());},
    (f:ReturnType<typeof fixture>)=>{f.entries[1].look.paint=0xffffff;},
    (f:ReturnType<typeof fixture>)=>{f.meshes[1].geometry.attributes.position=new THREE.Float32BufferAttribute(new Float32Array(72),3);},
  ]){const f=fixture();f.step();change(f);expect(f.snapshot.valid(false)).toBe(false);f.merged.dispose();}
});
it('retains index/raw-byte and unknown-source checks and cleans cancelled prepared clones',()=>{
  const f=fixture();expect(f.snapshot.validMesh(new THREE.Mesh())).toBe(false);
  const old=f.meshes[0].geometry.index!.array[0];f.meshes[0].geometry.index!.array[0]=2;
  expect(f.snapshot.validMesh(f.meshes[0])).toBe(false);f.meshes[0].geometry.index!.array[0]=old;
  const source=f.meshes[0].geometry,clones:THREE.BufferGeometry[]=[];
  const clone=source.clone.bind(source);vi.spyOn(source,'clone').mockImplementation(()=>{const g=clone();clones.push(g);return g;});
  f.step();const disposed=clones.map(g=>vi.spyOn(g,'dispose'));f.merged.dispose();
  expect(disposed.every(s=>s.mock.calls.length===1)).toBe(true);expect(f.meshes.every(m=>m.visible)).toBe(true);
});
