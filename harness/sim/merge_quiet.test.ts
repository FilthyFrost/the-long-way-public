import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { newItem, registerItemCat, registerItems } from '../../src/core/modcar/items';
import { outBack, PLACE } from '../../src/core/v3/nd/place';
import { LooseThings, type Loose } from '../../src/game/modcar/loose';
import { CarMaterials } from '../../src/game/modcar/materials';
import { NdPlace } from '../../src/game/modcar/v3/nd-place/system';

vi.mock('../../src/game/modcar/assets', async original => ({ ...await original<typeof import('../../src/game/modcar/assets')>(), itemGlb: async () => null }));
registerItemCat({id:'quiet_test',name:{zh:'测试',en:'Test'}});
registerItems([{id:'quiet_box',cat:'quiet_test',name:{zh:'箱',en:'Box'},stars:1,mass:1,carry:'large'}]);

async function fixture(quiet: boolean, unmergedOracle=false) {
  const core={scene:new THREE.Scene(),origin:{x:0,y:0,z:0},place:()=>{}};
  const things=new LooseThings(core as never,new CarMaterials(),()=>0);
  for(const [key,value] of Object.entries({quietOn:quiet,jobsOn:true,leasesOn:true,captureOn:true}))Object.defineProperty(things,key,{value});
  if(unmergedOracle)vi.spyOn(things as unknown as {tryMerge():void},'tryMerge').mockImplementation(()=>{});
  const held={kind:'item' as const,item:newItem('quiet_box')};
  const context={loose:things,player:{slots:[held],aside:false},heldThing:{pinFor:()=>{}},sound:vi.fn()};
  const place=new NdPlace();
  Object.assign(place,{ctx:context,thing:held,aim:{ok:true,x:0,y:0,z:0,on:null,onSurface:true,stow:null}});
  expect(place.harness.put()).toBe(true);
  await things.settled();
  const l=things.list[0];l.obj.clear();
  const material=new THREE.MeshBasicMaterial();material.name='paint';
  const mesh=new THREE.Mesh(new THREE.BoxGeometry(.4,.4,.4),material);mesh.position.y=.2;l.obj.add(mesh);
  (things as unknown as {measure(l:Loose):void}).measure(l);things.rest(l);
  return{things,l,mesh,place,context};
}
const state=(l:Loose)=>({x:l.x,y:l.y,z:l.z,yaw:l.yaw,vy:l.vy,resting:l.resting,fly:l.fly?{...l.fly}:null,seat:l.seat,seatLow:l.seatLow,seatHow:l.seatHow});

it('preserves all 1200 animation/physics/pick frames and waits only for the actual producer interval',async()=>{
  const reference=await fixture(false,true), candidate=await fixture(true);
  let popTime=0;
  for(let frame=0;frame<1200;frame++){
    for(const f of [reference,candidate]){
      if(frame===600)f.things.fling(f.l,{x:1.3,y:2,z:.1});
      f.things.update(1/240);f.place.lateUpdate(1/240);f.l.obj.updateMatrixWorld(true);
    }
    popTime+=1/240;
    const scale=PLACE.popFrom+(1-PLACE.popFrom)*(popTime>=PLACE.popS?1:outBack(popTime/PLACE.popS));
    expect(candidate.l.obj.scale.x).toBe(scale);
    expect(candidate.l.obj.matrixWorld.elements).toEqual(reference.l.obj.matrixWorld.elements);
    expect(state(candidate.l)).toEqual(state(reference.l));
    const eye={x:0,y:.2,z:2},direction={x:0,y:0,z:-1};
    expect(candidate.things.pick(eye,direction,10)?.dist??null).toBe(reference.things.pick(eye,direction,10)?.dist??null);
    if(popTime<PLACE.popS){expect(candidate.mesh.visible).toBe(true);expect(candidate.things.mergeStats.queued).toBe(0);}
  }
  expect(candidate.things.mergeStats.quietStarts).toBe(1);
  expect(candidate.things.mergeStats.quietFrames).toBeGreaterThan(0);
  expect(candidate.things.mergeStats.completed).toBeGreaterThan(0);
  expect(candidate.things.mergeStats.cancelled).toBe(0);
  reference.place.dispose();candidate.place.dispose();
});

it('does not defer a static source or leave a removed animation blocking remaining objects',async()=>{
  const f=await fixture(true);
  const other=f.things.addItem(newItem('quiet_box'),3,0,0);await f.things.settled();f.things.rest(other);
  f.things.remove(f.l);
  for(let i=0;i<100;i++)f.things.update(1/240);
  expect(f.things.mergeStats.quietFrames).toBe(0);expect(f.things.mergeStats.completed).toBeGreaterThan(0);
  f.place.dispose();
});

it('releases placement eligibility on producer disposal without changing its visible transform',async()=>{
  const f=await fixture(true);f.place.lateUpdate(.04);const scale=f.l.obj.scale.clone();
  f.place.dispose();expect(f.l.obj.scale).toEqual(scale);
  for(let i=0;i<100;i++)f.things.update(1/240);
  expect(f.things.mergeStats.quietFrames).toBe(0);expect(f.things.mergeStats.completed).toBeGreaterThan(0);
});

it('keeps the optional gate inactive by default and leaves ordinary source guards in place',async()=>{
  const f=await fixture(false);
  f.things.update(1/240);
  expect(f.things.mergeStats.queued).toBeGreaterThan(0);expect(f.things.mergeStats.quietFrames).toBe(0);
  f.place.dispose();
});
