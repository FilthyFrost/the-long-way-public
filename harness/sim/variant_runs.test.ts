import * as THREE from 'three';
import { expect, it } from 'vitest';
import { packVariants } from '../../src/game/scene/crowns/variantPack';
import { consecutiveVariantRuns, installVariantRuns, registerVariantRuns, variantRunController, VARIANT_RUNS_ENABLED } from '../../src/game/scene/crowns/variantRuns';

function fixture(picks=[2,0,2]){
  const models=Array.from({length:8},()=>{const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute([0,0,0,1,0,0,0,1,0],3));g.setIndex(new THREE.BufferAttribute(Uint16Array.from({length:6000},(_,i)=>i%3),1));return g;});
  const pack=packVariants(models),geometry=pack.geometry;
  for(const[name,width]of [['aLook',4],['aTree',4],['aFade',3],['aPick',1]] as const)geometry.setAttribute(name,new THREE.InstancedBufferAttribute(new Float32Array(picks.length*width),width));
  (geometry.getAttribute('aPick') as THREE.InstancedBufferAttribute).array.set(picks);
  const material=new THREE.ShaderMaterial({vertexShader:'void main() { if (abs(aVar - aPick) > 0.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; } }',fragmentShader:'void main() {}'});
  const mesh=new THREE.InstancedMesh(geometry,material,picks.length);
  const camera=new THREE.PerspectiveCamera(),scene=new THREE.Scene();
  type Call={count:number;start:number;indices:number;matrix:THREE.BufferAttribute|THREE.InterleavedBufferAttribute|undefined;offsets:number[];identities:boolean};
  const calls:Call[]=[];let failure=-1;
  const original:THREE.WebGLRenderer['renderBufferDirect']=(c,s,g,m,o)=>{calls.push({count:mesh.count,start:g.drawRange.start,indices:g.drawRange.count,matrix:g.getAttribute('instanceMatrix'),offsets:['aLook','aTree','aFade','aPick','instanceMatrix'].map(n=>(g.getAttribute(n) as THREE.InterleavedBufferAttribute|undefined)?.offset??0),identities:c===camera&&s===scene&&g===geometry&&m===material&&o===mesh});if(calls.length===failure)throw Error('native failed');};
  const renderer={renderBufferDirect:original} as THREE.WebGLRenderer;
  return{pack,geometry,material,mesh,camera,scene,calls,renderer,original,failAt:(n:number)=>{failure=n;},draw:()=>renderer.renderBufferDirect(camera,scene,geometry,material,mesh,null as never)};
}
it('retains consecutive A B A order and original vertex index ranges',()=>{
  expect(VARIANT_RUNS_ENABLED).toBe(false);const f=fixture();
  expect(consecutiveVariantRuns([2,2,0,2],4,f.pack.ranges!)).toEqual([{first:0,instances:2,variant:2,start:12000,count:6000},{first:2,instances:1,variant:0,start:0,count:6000},{first:3,instances:1,variant:2,start:12000,count:6000}]);
  for(const p of [NaN,Infinity,-1,.5,8])expect(consecutiveVariantRuns([p],1,f.pack.ranges!)).toBeNull();
});
it('submits same object material geometry in exact instance order and restores pointers with zero draw',()=>{
  const f=fixture(),attrs={...f.geometry.attributes},index=f.geometry.index;expect(registerVariantRuns(f.mesh,f.pack)).toBe(true);
  const c=installVariantRuns(f.renderer,cam=>cam===f.camera);f.draw();
  expect(f.calls.map(x=>[x.count,x.start,x.indices])).toEqual([[1,12000,6000],[1,0,6000],[1,12000,6000],[0,0,Infinity]]);
  expect(f.calls.every(x=>x.identities)).toBe(true);expect(f.calls.slice(0,3).map(x=>x.offsets)).toEqual([[0,0,0,0,0],[4,4,3,1,16],[8,8,6,2,32]]);
  expect(f.calls[0].matrix).not.toBe(f.calls[1].matrix);expect(f.calls[0].matrix).toBe(f.calls[2].matrix);
  expect(f.geometry.attributes).toEqual(attrs);expect(f.geometry.index).toBe(index);expect(f.mesh.count).toBe(3);expect(f.geometry.drawRange).toEqual({start:0,count:Infinity});
  expect(c.stats.draws).toBe(1);expect(c.stats.runs).toBe(3);expect(c.stats.removedIndices).toBe(126000);expect(variantRunController(f.renderer)).toBe(c);
  c.enabled=false;f.calls.length=0;f.draw();expect(f.calls).toHaveLength(1);expect(f.calls[0].count).toBe(3);c.dispose();expect(f.renderer.renderBufferDirect).toBe(f.original);
});
it('restores all fields and native binding path after an original draw throws',()=>{
  const f=fixture(),attrs={...f.geometry.attributes};registerVariantRuns(f.mesh,f.pack);installVariantRuns(f.renderer,()=>true);f.failAt(2);
  expect(f.draw).toThrow('native failed');expect(f.calls.at(-1)?.count).toBe(0);expect(f.geometry.attributes).toEqual(attrs);expect(f.mesh.count).toBe(3);expect(f.geometry.drawRange).toEqual({start:0,count:Infinity});
});
it('retains baseline for unknown callbacks shaders targets partial ranges and unversioned array replacement',()=>{
  const f=fixture();f.material.vertexShader+=' gl_InstanceID';expect(registerVariantRuns(f.mesh,f.pack)).toBe(false);
  const g=fixture();registerVariantRuns(g.mesh,g.pack);const c=installVariantRuns(g.renderer,()=>false);g.draw();expect(g.calls).toHaveLength(1);c.dispose();
  installVariantRuns(g.renderer,()=>true);g.geometry.setDrawRange(3,12000);g.calls.length=0;g.draw();expect(g.calls).toHaveLength(1);g.geometry.setDrawRange(0,Infinity);
  g.calls.length=0;g.draw();expect(g.calls).toHaveLength(4);
  const pick=g.geometry.getAttribute('aPick') as THREE.InstancedBufferAttribute;pick.array=new Float32Array([1,1,1]);g.calls.length=0;g.draw();expect(g.calls).toHaveLength(1);
  pick.needsUpdate=true;g.calls.length=0;g.draw();expect(g.calls.map(x=>x.count)).toEqual([3,0]);
  g.mesh.onBeforeRender=()=>{};g.calls.length=0;g.draw();expect(g.calls).toHaveLength(1);
});
it('does not combine original ranges with compacted union indices and preserves cost-gated small draws',()=>{
  const f=fixture();registerVariantRuns(f.mesh,f.pack);installVariantRuns(f.renderer,()=>true);f.geometry.setIndex(f.geometry.index!.clone());f.draw();expect(f.calls).toHaveLength(1);
  const tiny=fixture();tiny.pack.ranges=tiny.pack.ranges!.map(r=>({...r,count:3,start:r.variant*3}));tiny.geometry.setIndex(new THREE.BufferAttribute(new Uint16Array(24),1));expect(registerVariantRuns(tiny.mesh,tiny.pack)).toBe(true);installVariantRuns(tiny.renderer,()=>true);tiny.draw();expect(tiny.calls).toHaveLength(1);
});
