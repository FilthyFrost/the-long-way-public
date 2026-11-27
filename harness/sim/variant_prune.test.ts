import * as THREE from 'three';
import { expect, it } from 'vitest';
import { packVariants, type VariantPack } from '../../src/game/scene/crowns/variantPack';
import { grownFromArrays, grownToArrays } from '../../src/game/scene/crowns/speciesGrow';
import { activeVariantMask, VariantIndexPruner, setVariantPruningEnabled, VARIANT_PRUNE_ENABLED } from '../../src/game/scene/crowns/variantPrune';

function fixture(){
  const models=[1,2,3].map(size=>new THREE.BoxGeometry(size,size,size));
  const pack=packVariants(models);models.forEach(g=>g.dispose());
  const geometry=new THREE.BufferGeometry();for(const[name,a]of Object.entries(pack.geometry.attributes))geometry.setAttribute(name,a);
  geometry.setIndex(pack.geometry.index);geometry.boundingBox=pack.geometry.boundingBox;geometry.boundingSphere=pack.geometry.boundingSphere;
  const pick=new THREE.InstancedBufferAttribute(new Float32Array([2,0,2]),1);
  return{pack,geometry,pick,pruner:VariantIndexPruner.create(pack)!};
}
function visibleSequence(pack:VariantPack,index:ArrayLike<number>,count:number,picks:Float32Array):number[]{
  const ids=pack.geometry.getAttribute('aVar'),out:number[]=[];
  for(const p of picks)for(let i=0;i<count;i+=3)if(Math.abs(ids.getX(index[i])-p)<=.5)out.push(index[i],index[i+1],index[i+2]);
  return out;
}
it('records exact producer ranges and carries them through the worker array format',()=>{
  expect(VARIANT_PRUNE_ENABLED).toBe(false);const f=fixture();
  expect(f.pack.ranges).toEqual([{variant:0,start:0,count:36},{variant:1,start:36,count:36},{variant:2,start:72,count:36}]);
  const sent=grownToArrays({family:'oak',kit:false,near:f.pack,mid:f.pack,shadow:f.pack,far:[]});
  const back=grownFromArrays(sent.arrays);expect(back.near.ranges).toEqual(f.pack.ranges);expect(VariantIndexPruner.create(back.near)).not.toBeNull();
});
it('keeps instance order, every surviving oriented triangle, all attributes and original pack bounds',()=>{
  const f=fixture(),index=f.pack.geometry.index!,before=index.array.slice(),picks=f.pick.array.slice(),bounds=f.geometry.boundingBox;
  const sequence=visibleSequence(f.pack,index.array,index.count,f.pick.array as Float32Array);
  f.pruner.apply(f.geometry,f.pick,3);
  expect(f.geometry.drawRange.count).toBe(72);
  expect(visibleSequence(f.pack,f.geometry.index!.array,72,f.pick.array as Float32Array)).toEqual(sequence);
  expect(f.pick.array).toEqual(picks);expect(index.array).toEqual(before);expect(f.geometry.boundingBox).toBe(bounds);
  for(const[name,a]of Object.entries(f.pack.geometry.attributes))expect(f.geometry.getAttribute(name)).toBe(a);
});
it('reuses one index allocation and restores exact original stream on reversible native-reference bypass',()=>{
  const f=fixture();f.pruner.apply(f.geometry,f.pick,3);const index=f.geometry.index;
  expect(setVariantPruningEnabled(f.geometry,false)).toBe(true);expect(f.geometry.index).toBe(index);
  expect(f.geometry.index!.array).toEqual(f.pack.geometry.index!.array);expect(f.geometry.drawRange.count).toBe(108);
  expect(setVariantPruningEnabled(f.geometry,true)).toBe(true);expect(f.geometry.index).toBe(index);expect(f.geometry.drawRange.count).toBe(72);
  f.pick.array.set([1,1,1]);f.pick.needsUpdate=true;f.pruner.apply(f.geometry,f.pick,3);
  expect(f.geometry.index).toBe(index);expect(f.geometry.drawRange.count).toBe(36);
  expect(Array.from(index!.array).slice(0,36)).toEqual(Array.from(f.pack.geometry.index!.array).slice(36,72));
});
it('draws the full original stream for fractional, nonfinite, out-of-range or unknown picks',()=>{
  for(const p of [NaN,Infinity,-1,1.25,3]){const f=fixture();f.pruner.apply(f.geometry,f.pick,3);f.pick.array[0]=p;f.pick.needsUpdate=true;f.pruner.apply(f.geometry,f.pick,3);expect(f.geometry.drawRange.count).toBe(108);expect(f.geometry.index!.array).toEqual(f.pack.geometry.index!.array);}
  expect(activeVariantMask([0],2,3)).toBeNull();expect(activeVariantMask([0],1,31)).toBeNull();
});
it('avoids allocation when all variants are used and invalidates on authoritative attribute version changes',()=>{
  const f=fixture();f.pick.array.set([0,1,2]);f.pruner.apply(f.geometry,f.pick,3);expect(f.geometry.index).toBe(f.pack.geometry.index);
  f.pick.array.set([0,0,0]);f.pick.needsUpdate=true;f.pruner.apply(f.geometry,f.pick,3);expect(f.geometry.drawRange.count).toBe(36);
  (f.pack.geometry.getAttribute('aVar') as THREE.BufferAttribute).needsUpdate=true;f.pruner.apply(f.geometry,f.pick,3);
  expect(f.geometry.index).toBe(f.pack.geometry.index);expect(f.geometry.drawRange.count).toBe(Infinity);
});
it('does not certify invalid source topology or prune an unknown partial draw range',()=>{
  const bad=new THREE.BufferGeometry();bad.setAttribute('position',new THREE.Float32BufferAttribute([0,0,0,1,0,0,0,1,0],3));bad.setIndex([0,1,7]);
  const pack=packVariants([bad]);expect(pack.ranges).toBeUndefined();expect(VariantIndexPruner.create(pack)).toBeNull();
  const f=fixture();f.geometry.setDrawRange(3,36);f.pruner.apply(f.geometry,f.pick,3);expect(f.geometry.index).toBe(f.pack.geometry.index);expect(f.geometry.drawRange).toEqual({start:3,count:36});
});
it('uses active instance count and array identity; an empty draw creates no alternate buffer',()=>{
  const f=fixture();f.pruner.apply(f.geometry,f.pick,0);expect(f.geometry.index).toBe(f.pack.geometry.index);
  f.pruner.apply(f.geometry,f.pick,1);expect(f.geometry.drawRange.count).toBe(36);
  f.pick.array=new Float32Array([1,1,1]);f.pruner.apply(f.geometry,f.pick,1);
  expect(f.geometry.index).toBe(f.pack.geometry.index);expect(f.geometry.drawRange.count).toBe(Infinity);
  f.pick.needsUpdate=true;f.pruner.apply(f.geometry,f.pick,1);
  expect(Array.from(f.geometry.index!.array).slice(0,36)).toEqual(Array.from(f.pack.geometry.index!.array).slice(36,72));
  f.pack.geometry.index!.needsUpdate=true;f.pruner.apply(f.geometry,f.pick,1);expect(setVariantPruningEnabled(f.geometry,true)).toBe(false);
});
