import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { newItem, registerItemCat, registerItems } from '../../src/core/modcar/items';
import { LooseThings, type Loose } from '../../src/game/modcar/loose';
import { CarMaterials } from '../../src/game/modcar/materials';

vi.mock('../../src/game/modcar/assets', async original => ({ ...await original<typeof import('../../src/game/modcar/assets')>(), itemGlb: async () => null }));
registerItemCat({id:'merge_state',name:{zh:'测试',en:'Test'}});
registerItems([{id:'merge_box',cat:'merge_state',name:{zh:'箱子',en:'Box'},stars:1,mass:1,carry:'large'}]);
function world(jobs:boolean){
  const core={scene:new THREE.Scene(),origin:{x:0,y:0,z:0},place:()=>{}};
  const things=new LooseThings(core as never,new CarMaterials(),()=>0);
  Object.defineProperty(things,'jobsOn',{value:jobs});
  const make=(x:number,y:number,size:number)=>{
    const l=things.addItem(newItem('merge_box'),x,y,0);l.obj.clear();
    const material=new THREE.MeshBasicMaterial();material.name='paint';
    const mesh=new THREE.Mesh(new THREE.BoxGeometry(size,size,size),material);mesh.position.y=size/2;l.obj.add(mesh);
    (things as unknown as {measure:(l:Loose)=>void}).measure(l);things.drop(l);return l;
  };
  return{things,base:make(0,.05,1),top:make(0,1.3,.25),other:make(3,.2,.4)};
}
const state=(l:Loose)=>({x:l.x,y:l.y,z:l.z,yaw:l.yaw,vy:l.vy,resting:l.resting,fly:l.fly?{...l.fly}:null,under:!!l.under,seat:l.seat,seatHow:l.seatHow});
it.each([[false,false],[true,false],[true,true]])('preserves stack dropAbove, throw and picking with read leases %s / lazy capture %s',async(leases,capture)=>{
  const a=world(false),b=world(true);Object.defineProperty(b.things,'leasesOn',{value:leases});
  Object.defineProperty(b.things,'captureOn',{value:capture});
  await Promise.all([a.things.settled(),b.things.settled()]);
  for(let frame=0;frame<1200;frame++){
    for(const f of [a,b]){
      if(frame===350){expect(f.top.under).toBe(f.base);f.things.remove(f.base);}
      if(frame===700)f.things.fling(f.other,{x:1.3,y:2,z:.1});
      f.things.update(1/240);
    }
    expect(state(b.top)).toEqual(state(a.top));expect(state(b.other)).toEqual(state(a.other));
    const eye={x:3,y:1,z:4},dir={x:0,y:-.1,z:-1};
    const pa=a.things.pick(eye,dir,10),pb=b.things.pick(eye,dir,10);
    expect(pb?.dist??null).toBe(pa?.dist??null);expect(pb?.loose.item?.item??null).toBe(pa?.loose.item?.item??null);
  }
  expect(a.things.list).toHaveLength(2);expect(b.things.list).toHaveLength(2);
  expect(b.top.resting).toBe(true);expect(b.top.under).toBeNull();
});
