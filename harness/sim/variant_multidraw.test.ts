import * as THREE from 'three';
import { expect, it } from 'vitest';
import { packVariants } from '../../src/game/scene/crowns/variantPack';
import { copyVariantRows, installVariantMulti, registerVariantMulti, variantMultiController, variantMultiVertex, variantMultiPackEligible, VARIANT_MULTI_ENABLED, VARIANT_MULTI_GROUND_ENABLED } from '../../src/game/scene/crowns/variantMultiDraw';
import { crownMaterial } from '../../src/game/render/crownMaterial';

function fixture(variants=8,segments=1){
  const models=Array.from({length:variants},()=>new THREE.BoxGeometry(1,1,1,segments,segments,segments));
  const pack=packVariants(models),g=pack.geometry;
  for(const[name,width]of [['aLook',4],['aTree',4],['aFade',3],['aPick',1]] as const)g.setAttribute(name,new THREE.InstancedBufferAttribute(Float32Array.from({length:3*width},(_,i)=>i*.13),width));
  (g.getAttribute('aPick') as THREE.InstancedBufferAttribute).array.set([2,0,2]);
  const material=crownMaterial(),mesh=new THREE.InstancedMesh(g,material,3);
  const attrs=[...['aLook','aTree','aFade','aPick'].map(n=>g.getAttribute(n)),mesh.instanceMatrix] as THREE.InstancedBufferAttribute[];
  const camera=new THREE.PerspectiveCamera(),scene=new THREE.Scene(),calls:{material:THREE.Material;starts:number[];counts:number[];batched:boolean;identity:boolean;data:Float32Array|null}[]=[];
  let fail=false;
  const original:THREE.WebGLRenderer['renderBufferDirect']=(c,s,geo,m,o)=>{
    const batch=o as unknown as {_multiDrawStarts?:Int32Array;_multiDrawCounts?:Int32Array;_multiDrawCount:number;isBatchedMesh?:boolean};
    calls.push({material:m,starts:Array.from(batch._multiDrawStarts??[]).slice(0,batch._multiDrawCount),counts:Array.from(batch._multiDrawCounts??[]).slice(0,batch._multiDrawCount),batched:!!batch.isBatchedMesh,identity:c===camera&&s===scene&&geo===g&&o===mesh,data:(m as THREE.ShaderMaterial).uniforms.tVariantRows?.value.image.data??null});if(fail)throw Error('draw failed');
  };
  const renderer={renderBufferDirect:original,extensions:{has:()=>true}} as unknown as THREE.WebGLRenderer;
  return{pack,g,material,mesh,attrs,camera,scene,calls,renderer,original,setFail:()=>{fail=true;},draw:()=>renderer.renderBufferDirect(camera,scene,g,material,mesh,null as never)};
}
it('redirects actual crown vertex inputs only and rejects ambiguous sources',()=>{
  expect(VARIANT_MULTI_ENABLED).toBe(false);const original=crownMaterial().vertexShader,got=variantMultiVertex(original)!;
  expect(got).toContain('mat4 m = modelMatrix * rtInstance;');expect(got).toContain('if (abs(aVar - rtPick) > 0.5)');expect(got).toContain('vBark = rtTree.z;');
  expect(got.slice(got.indexOf('void main() {'))).not.toMatch(/\b(instanceMatrix|aLook|aTree|aFade|aPick)\b/);
  expect(variantMultiVertex(original+' gl_InstanceID')).toBeNull();expect(variantMultiVertex(got)).toBeNull();expect(variantMultiVertex(original+original)).toBeNull();
});
it('copies Float32 matrices and look/tree/fade/pick values in exact original instance order',()=>{
  const f=fixture(),data=new Float32Array(84);expect(copyVariantRows(data,f.attrs,3)).toBe(true);
  for(let i=0;i<3;i++){const expected=[...f.attrs[4].array.slice(i*16,i*16+16),...f.attrs[0].array.slice(i*4,i*4+4),...f.attrs[1].array.slice(i*4,i*4+4),...f.attrs[2].array.slice(i*3,i*3+3),f.attrs[3].array[i]];expect(Array.from(data.slice(i*28,i*28+28))).toEqual(expected);}
  expect(copyVariantRows(new Float32Array(1),f.attrs,3)).toBe(false);f.attrs[1].array[0]=NaN;expect(copyVariantRows(data,f.attrs,3)).toBe(false);
});
it('submits one ordered multidraw with original index values, identities, shared uniforms and fragment source',()=>{
  const f=fixture(),attributes={...f.g.attributes},index=f.g.index;expect(registerVariantMulti(f.mesh,f.pack)).toBe(true);
  const c=installVariantMulti(f.renderer,()=>true);f.draw();expect(f.calls).toHaveLength(1);
  const call=f.calls[0],candidate=call.material as THREE.ShaderMaterial;
  expect(call.identity).toBe(true);expect(call.batched).toBe(true);expect(call.starts).toEqual([144,0,144]);expect(call.counts).toEqual([36,36,36]);
  expect(candidate.fragmentShader).toBe(f.material.fragmentShader);expect(candidate.uniforms.uTime).toBe(f.material.uniforms.uTime);expect(candidate.extensions.multiDraw).toBe(true);
  expect(f.g.attributes).toEqual(attributes);expect(f.g.index).toBe(index);expect(Object.hasOwn(f.mesh,'isBatchedMesh')).toBe(false);expect(f.mesh.count).toBe(3);
  const upload=c.stats.uploadedBytes;f.draw();expect(c.stats.uploadedBytes).toBe(upload);expect(c.stats.removedIndices).toBe(1512);
  expect(variantMultiController(f.renderer)).toBe(c);c.enabled=false;f.draw();expect(f.calls.at(-1)?.material).toBe(f.material);expect(f.calls.at(-1)?.batched).toBe(false);
  c.dispose();expect(f.renderer.renderBufferDirect).toBe(f.original);
});
it('restores temporary descriptor fields when native draw throws',()=>{
  const f=fixture();registerVariantMulti(f.mesh,f.pack);installVariantMulti(f.renderer,()=>true);f.setFail();expect(f.draw).toThrow('draw failed');
  for(const key of ['isBatchedMesh','_multiDrawStarts','_multiDrawCounts','_multiDrawCount','_colorsTexture','_matricesTexture','_indirectTexture'])expect(Object.hasOwn(f.mesh,key)).toBe(false);
});
it('falls back for unversioned replacement, unsupported extensions and source mutation; updates after explicit version change',()=>{
  const f=fixture();registerVariantMulti(f.mesh,f.pack);installVariantMulti(f.renderer,()=>true);f.draw();
  f.attrs[3].array=new Float32Array([1,1,1]);f.draw();expect(f.calls.at(-1)?.batched).toBe(false);
  f.attrs[3].needsUpdate=true;f.draw();expect(f.calls.at(-1)?.starts).toEqual([72,72,72]);
  f.g.index!.needsUpdate=true;f.draw();expect(f.calls.at(-1)?.batched).toBe(false);
  const g=fixture();registerVariantMulti(g.mesh,g.pack);g.renderer.extensions.has=()=>false;installVariantMulti(g.renderer,()=>true);g.draw();expect(g.calls[0].material).toBe(g.material);
});


it('ground opt-in accepts only three-variant substantial packs and leaves existing trees unchanged',()=>{
  expect(VARIANT_MULTI_GROUND_ENABLED).toBe(false);
  const trees=fixture(),small=fixture(3),large=fixture(3,4),two=fixture(2,4);
  expect(variantMultiPackEligible(trees.pack,false)).toBe(true);
  expect(variantMultiPackEligible(large.pack,false)).toBe(false);
  expect(variantMultiPackEligible(large.pack,true)).toBe(true);
  expect(variantMultiPackEligible(small.pack,true)).toBe(false);
  expect(variantMultiPackEligible(two.pack,true)).toBe(false);
  expect(registerVariantMulti(large.mesh,large.pack)).toBe(false);
  expect(registerVariantMulti(small.mesh,small.pack,true)).toBe(false);
  expect(registerVariantMulti(large.mesh,large.pack,true)).toBe(true);
});
it('toggles only ground draws while preserving exact selected ranges and all instance inputs',()=>{
  const f=fixture(3,4);expect(registerVariantMulti(f.mesh,f.pack,true)).toBe(true);
  const c=installVariantMulti(f.renderer,()=>true);f.draw();expect(f.calls.at(-1)?.material).toBe(f.material);
  c.groundEnabled=true;f.draw();const call=f.calls.at(-1)!;
  expect(call.batched).toBe(true);expect(call.identity).toBe(true);
  expect(call.starts).toEqual([2304,0,2304]);expect(call.counts).toEqual([576,576,576]);
  const candidate=call.material as THREE.ShaderMaterial;expect(candidate.fragmentShader).toBe(f.material.fragmentShader);
  expect(candidate.uniforms.uWeather).toBe(f.material.uniforms.uWeather);expect(candidate.uniforms.uTime).toBe(f.material.uniforms.uTime);
  const upload=c.stats.uploadedBytes;c.groundEnabled=false;f.draw();expect(f.calls.at(-1)?.material).toBe(f.material);
  c.groundEnabled=true;f.draw();expect(c.stats.uploadedBytes).toBe(upload);expect(f.calls.at(-1)?.starts).toEqual(call.starts);
  const trees=fixture();registerVariantMulti(trees.mesh,trees.pack);const t=installVariantMulti(trees.renderer,()=>true);
  t.groundEnabled=false;trees.draw();expect(trees.calls.at(-1)?.batched).toBe(true);
});
