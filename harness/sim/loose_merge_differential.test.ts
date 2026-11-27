import { expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { MergedCar } from '../../src/game/render/carMerge';
import { MergeSnapshot } from '../../src/game/render/mergeSnapshot';

// Compare geometry output and ownership across synchronous and scheduled builds.
function fixture() {
  const frame=new THREE.Group(),entries=[];
  for(let i=0;i<3;i++){
    const object=new THREE.Group();object.position.x=i*3;
    const paint=new THREE.MeshBasicMaterial();paint.name='paint';
    const trim=new THREE.MeshBasicMaterial();trim.name='rubber';
    const box=new THREE.Mesh(new THREE.BoxGeometry(1,1,1),i===1?[paint,trim]:paint);
    box.position.y=.5;if(i===2)box.scale.x=-1;object.add(box);
    const wheel=new THREE.Mesh(new THREE.CylinderGeometry(.2,.2,.3,9).toNonIndexed(),trim);wheel.position.z=.6;object.add(wheel);
    const mover=new THREE.Mesh(new THREE.BoxGeometry(.1,.1,.1),paint);mover.name='P_lid';object.add(mover);
    frame.add(object);entries.push({id:i+1,object,look:{paint:0xaabbcc,paint2:0x334455,dirt:.2}});
  }
  frame.updateMatrixWorld(true);return{frame,entries};
}
function geometryOf(group:THREE.Group){return group.children.map(o=>{const m=o as THREE.Mesh;return{name:m.name,attrs:Object.fromEntries(Object.entries(m.geometry.attributes).map(([k,a])=>[k,Array.from(a.array)])),index:Array.from(m.geometry.index!.array),box:m.geometry.boundingBox?.clone()};});}

it('sliced output is exactly the synchronous output, including mirror winding, groups, IDs, skipped movers and boxes',()=>{
  const a=fixture(),b=fixture(),sync=new MergedCar(a.frame,a.entries),sliced=new MergedCar(b.frame,b.entries,undefined,true);
  expect(b.entries.every(e=>e.object.children.every(c=>c.visible))).toBe(true);
  let count=0;while(!sliced.step(0)){expect(++count).toBeLessThan(1000);expect(b.entries.every(e=>e.object.children.every(c=>c.visible))).toBe(true);}
  expect(geometryOf(sliced.group)).toEqual(geometryOf(sync.group));
  for(const id of [1,2,3])expect(sliced.boxOf(id)).toEqual(sync.boxOf(id));
  expect(b.entries.every(e=>e.object.children.find(c=>c.name==='P_lid')!.visible)).toBe(true);
  sync.dispose();sliced.dispose();
});

it('single pickup changes only its index ranges and preserves remaining buffers, boxes and ray picks',()=>{
  const f=fixture(),merged=new MergedCar(f.frame,f.entries);
  const meshes=merged.group.children as THREE.Mesh[],before=meshes.map(m=>({geo:m.geometry,index:m.geometry.index!,indices:Array.from(m.geometry.index!.array),attrs:{...m.geometry.attributes}}));
  const remaining=merged.boxOf(3)!.clone();
  expect(merged.removePart(2)).toBe(true);expect(merged.boxOf(2)).toBeUndefined();expect(merged.boxOf(3)).toEqual(remaining);
  for(let n=0;n<meshes.length;n++){
    const m=meshes[n],old=before[n],ids=m.geometry.getAttribute('aPartId');
    expect(m.geometry).toBe(old.geo);expect(m.geometry.index).toBe(old.index);
    for(const key of Object.keys(old.attrs))expect(m.geometry.attributes[key]).toBe(old.attrs[key]);
    for(let i=0;i<old.indices.length;i+=3){
      const priorId=ids.getX(old.indices[i]),now=m.geometry.index!.array;
      if(priorId===2){expect(now[i]).toBe(now[i+1]);expect(now[i]).toBe(now[i+2]);}
      else expect(Array.from(now.slice(i,i+3))).toEqual(old.indices.slice(i,i+3));
    }
  }
  const ray=new THREE.Ray(new THREE.Vector3(6,.5,5),new THREE.Vector3(0,0,-1));
  expect(merged.pick(ray)?.id).toBe(3);
  ray.origin.x=3;expect(merged.pick(ray)).toBeNull();
  expect(f.entries[1].object.children.every(m=>m.visible)).toBe(true);
  expect(f.entries[0].object.children[0].visible).toBe(false);
  merged.dispose();
});

it('cancelled slicing disposes prepared clones and never hides or disposes original sources',()=>{
  const f=fixture(),source=f.entries[0].object.children[0] as THREE.Mesh,clone=source.geometry.clone.bind(source.geometry);
  const disposable:THREE.BufferGeometry[]=[];vi.spyOn(source.geometry,'clone').mockImplementation(()=>{const g=clone();disposable.push(g);return g;});
  const sourceDispose=vi.spyOn(source.geometry,'dispose'),merged=new MergedCar(f.frame,f.entries,undefined,true);
  merged.step(0);expect(disposable.length).toBeGreaterThan(0);
  const spies=disposable.map(g=>vi.spyOn(g,'dispose'));merged.dispose();
  expect(spies.every(s=>s.mock.calls.length===1)).toBe(true);expect(sourceDispose).not.toHaveBeenCalled();
  expect(f.entries.every(e=>e.object.children.every(c=>c.visible))).toBe(true);
});

it('pending snapshot detects nested transforms, unversioned geometry, material membership and hierarchy changes',()=>{
  for(const mutate of [
    (f:ReturnType<typeof fixture>)=>{f.entries[0].object.children[0].position.y+=1e-12;},
    (f:ReturnType<typeof fixture>)=>{((f.entries[0].object.children[0] as THREE.Mesh).geometry.getAttribute('position').array)[0]+=.01;},
    (f:ReturnType<typeof fixture>)=>{(f.entries[0].object.children[0] as THREE.Mesh).material=new THREE.MeshBasicMaterial();},
    (f:ReturnType<typeof fixture>)=>{f.entries[0].object.add(new THREE.Group());},
  ]){const f=fixture(),snapshot=new MergeSnapshot(f.frame,f.entries,()=>false);expect(snapshot.valid()).toBe(true);mutate(f);expect(snapshot.valid()).toBe(false);}
});
