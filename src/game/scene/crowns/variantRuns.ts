// Original submission order, shaders, geometry and instance bytes retained.
import * as THREE from 'three';
import type { VariantPack, VariantRange } from './variantPack';
export const VARIANT_RUNS_ENABLED=typeof location!=='undefined'&&new URLSearchParams(location.search).get('variantruns')==='1';

export interface VariantRun { first:number; instances:number; variant:number; start:number; count:number }
export function consecutiveVariantRuns(picks:ArrayLike<number>,count:number,ranges:readonly VariantRange[]):VariantRun[]|null {
  if(!Number.isSafeInteger(count)||count<0||count>picks.length||ranges.length===0)return null;
  const out:VariantRun[]=[];
  for(let i=0;i<count;i++){
    const p=picks[i];if(!Number.isInteger(p)||p<0||p>=ranges.length)return null;
    const r=ranges[p];if(r.variant!==p)return null;
    const tail=out[out.length-1];if(tail&&tail.variant===p)tail.instances++;else out.push({first:i,instances:1,variant:p,start:r.start,count:r.count});
  }
  return out;
}
const NAMES=['aLook','aTree','aFade','aPick'] as const;
const guard='if (abs(aVar - aPick) > 0.5)';
const registrations=new WeakMap<THREE.InstancedMesh,Registration>();
const controllers=new WeakMap<THREE.WebGLRenderer,VariantRunController>();
export function variantRunController(renderer:THREE.WebGLRenderer):VariantRunController|undefined{return controllers.get(renderer);}
interface Registration {
  geometry:THREE.BufferGeometry; index:THREE.BufferAttribute; indexArray:ArrayLike<number>; indexVersion:number;
  variant:THREE.BufferAttribute; variantArray:ArrayLike<number>; variantVersion:number;
  material:THREE.ShaderMaterial; vertex:string; fragment:string; ranges:readonly VariantRange[];
  attributes:THREE.InstancedBufferAttribute[]; views:THREE.InterleavedBufferAttribute[][];
  pickVersion:number; pickArray:ArrayLike<number>|null; count:number; runs:VariantRun[]|null;
}
export function registerVariantRuns(mesh:THREE.InstancedMesh,pack:VariantPack):boolean {
  const g=mesh.geometry,index=g.index,variant=g.getAttribute('aVar'),material=mesh.material;
  if(!index||index!==pack.geometry.index||!(variant instanceof THREE.BufferAttribute)||variant!==pack.geometry.getAttribute('aVar')||!pack.ranges||!Number.isInteger(pack.variants)||pack.variants<1||pack.variants>30||pack.ranges.length!==pack.variants||!(material instanceof THREE.ShaderMaterial)||material.defines.CROWN_ATLAS!==undefined)return false;
  let end=0;for(let i=0;i<pack.ranges.length;i++){const r=pack.ranges[i];if(r.variant!==i||r.start!==end||!Number.isSafeInteger(r.count)||r.count<0||r.count%3)return false;end+=r.count;}if(end!==index.count)return false;
  if(!material.vertexShader.includes(guard)||!material.vertexShader.includes('gl_Position = vec4(2.0, 2.0, 2.0, 1.0);')||material.vertexShader.includes('gl_InstanceID')||material.vertexShader.includes('gl_DrawID'))return false;
  if(mesh.onBeforeRender!==THREE.Object3D.prototype.onBeforeRender||material.onBeforeRender!==THREE.Material.prototype.onBeforeRender||g.hasAttribute('instanceMatrix')||g.hasAttribute('instanceColor')||mesh.instanceColor)return false;
  const attrs=[...NAMES.map(name=>g.getAttribute(name)),mesh.instanceMatrix];
  if(attrs.some((a,i)=>!(a instanceof THREE.InstancedBufferAttribute)||!(a.array instanceof Float32Array)||a.itemSize!==[4,4,3,1,16][i]||a.normalized||a.meshPerAttribute!==1))return false;
  const attributes=attrs as THREE.InstancedBufferAttribute[];
  const views=attributes.map(a=>[0,1].map(()=>new THREE.InterleavedBufferAttribute(a as unknown as THREE.InterleavedBuffer,a.itemSize,0)));
  registrations.set(mesh,{geometry:g,index,indexArray:index.array,indexVersion:index.version,variant,variantArray:variant.array,variantVersion:variant.version,material,vertex:material.vertexShader,fragment:material.fragmentShader,ranges:pack.ranges.map(r=>({...r})),attributes,views,pickVersion:-1,pickArray:null,count:-1,runs:null});return true;
}
export interface VariantRunController { enabled:boolean; stats:{candidates:number;draws:number;runs:number;removedIndices:number;fallbacks:number}; dispose:()=>void }
/** Caller supplies exact current main camera/target predicate; no mirror/shadow or auxiliary passes. */
export function installVariantRuns(renderer:THREE.WebGLRenderer,isMain:(camera:THREE.Camera)=>boolean):VariantRunController {
  const existing=controllers.get(renderer);if(existing)return existing;
  const original=renderer.renderBufferDirect;
  const controller:VariantRunController={enabled:true,stats:{candidates:0,draws:0,runs:0,removedIndices:0,fallbacks:0},dispose:()=>{if(renderer.renderBufferDirect===wrapped)renderer.renderBufferDirect=original;controller.enabled=false;controllers.delete(renderer);}};
  const wrapped:THREE.WebGLRenderer['renderBufferDirect']=function(camera,scene,geometry,material,object,group){
    const mesh=object as THREE.InstancedMesh,s=registrations.get(mesh);
    if(!controller.enabled||!s||!isMain(camera))return original.call(renderer,camera,scene,geometry,material,object,group);
    controller.stats.candidates++;
    const fallback=()=>{controller.stats.fallbacks++;return original.call(renderer,camera,scene,geometry,material,object,group);};
    if(group||geometry!==s.geometry||geometry.index!==s.index||s.index.array!==s.indexArray||s.index.version!==s.indexVersion||geometry.getAttribute('aVar')!==s.variant||s.variant.array!==s.variantArray||s.variant.version!==s.variantVersion||material!==s.material||s.material.vertexShader!==s.vertex||s.material.fragmentShader!==s.fragment||s.material.defines.CROWN_ATLAS!==undefined||s.material.wireframe||s.material.transparent||geometry.drawRange.start!==0||geometry.drawRange.count<s.index.count||geometry.groups.length||mesh.instanceMatrix!==s.attributes[4]||mesh.instanceColor||mesh.onBeforeRender!==THREE.Object3D.prototype.onBeforeRender||material.onBeforeRender!==THREE.Material.prototype.onBeforeRender)return fallback();
    for(let i=0;i<NAMES.length;i++)if(geometry.getAttribute(NAMES[i])!==s.attributes[i])return fallback();
    if(geometry.hasAttribute('instanceMatrix'))return fallback();
    const pick=s.attributes[3],count=mesh.count;
    if(s.pickArray&&s.pickArray!==pick.array&&s.pickVersion===pick.version)return fallback();
    if(s.pickArray!==pick.array||s.pickVersion!==pick.version||s.count!==count){s.runs=consecutiveVariantRuns(pick.array,count,s.ranges);s.pickArray=pick.array;s.pickVersion=pick.version;s.count=count;}
    const runs=s.runs;if(!runs?.length||s.attributes.some(a=>a.count<count))return fallback();
    const selected=runs.reduce((n,r)=>n+r.count*r.instances,0),saved=s.index.count*count-selected;
    // Applicability only: tiny packs with hundreds of runs retain exact original submission.
    if(saved<Math.max(16384,(runs.length-1)*8192))return fallback();
    const start=geometry.drawRange.start,rangeCount=geometry.drawRange.count;let started=false;
    try{
      for(let k=0;k<runs.length;k++){const run=runs[k];for(let i=0;i<s.attributes.length;i++){const view=s.views[i][k&1];view.offset=run.first*s.attributes[i].itemSize;geometry.setAttribute(i===4?'instanceMatrix':NAMES[i],view);}geometry.setDrawRange(run.start,run.count);mesh.count=run.instances;started=true;original.call(renderer,camera,scene,geometry,material,object,group);}
      controller.stats.draws++;controller.stats.runs+=runs.length;controller.stats.removedIndices+=saved;
    }finally{
      for(let i=0;i<NAMES.length;i++)geometry.setAttribute(NAMES[i],s.attributes[i]);geometry.deleteAttribute('instanceMatrix');geometry.setDrawRange(start,rangeCount);
      // Restores original VAO pointers through Three; zero count performs no native draw.
      try{if(started){mesh.count=0;original.call(renderer,camera,scene,geometry,material,object,group);}}finally{mesh.count=count;}
    }
  };
  renderer.renderBufferDirect=wrapped;controllers.set(renderer,controller);return controller;
}
