import * as THREE from 'three';
import type { VariantPack } from './variantPack';
// The exact ordered multi-draw path is the normal renderer path now. Explicit
// zero switches remain for matched diagnostics and emergency rollback.
export const VARIANT_MULTI_ENABLED=typeof location!=='undefined'&&new URLSearchParams(location.search).get('variantmulti')!=='0';
export const VARIANT_MULTI_GROUND_ENABLED=typeof location!=='undefined'&&new URLSearchParams(location.search).get('variantmultiground')!=='0';
/** Small ground packs keep instancing: too little geometry per native subdraw. */
export function variantMultiPackEligible(pack:VariantPack,ground=VARIANT_MULTI_GROUND_ENABLED):boolean {
  return pack.variants>=8||(ground&&pack.variants===3&&(pack.geometry.index?.count??0)>=1024);
}
const NAMES=['aLook','aTree','aFade','aPick'] as const;
const fields=['isBatchedMesh','_multiDrawStarts','_multiDrawCounts','_multiDrawCount','_colorsTexture','_matricesTexture','_indirectTexture'] as const;

/** Only per-instance inputs change; original arithmetic and fragment text remain intact. */
export function variantMultiVertex(source:string):string|null {
  const marker='void main() {';
  if(source.split(marker).length!==2||!source.includes('if (abs(aVar - aPick) > 0.5)')||source.includes('gl_InstanceID')||source.includes('gl_DrawID')||source.includes('RT_VARIANT_ROWS'))return null;
  const at=source.indexOf(marker),body=source.slice(at+marker.length);
  const names:Record<string,string>={instanceMatrix:'rtInstance',aLook:'rtLook',aTree:'rtTree',aFade:'rtFade',aPick:'rtPick'};
  const renamed=body.replace(/\b(instanceMatrix|aLook|aTree|aFade|aPick)\b/g,n=>names[n]);
  const enter=[
    '/*RT_VARIANT_ROWS*/','uniform highp sampler2D tVariantRows;',marker,
    '  mat4 rtInstance = mat4(texelFetch(tVariantRows, ivec2(0, gl_DrawID), 0), texelFetch(tVariantRows, ivec2(1, gl_DrawID), 0), texelFetch(tVariantRows, ivec2(2, gl_DrawID), 0), texelFetch(tVariantRows, ivec2(3, gl_DrawID), 0));',
    '  vec4 rtLook = texelFetch(tVariantRows, ivec2(4, gl_DrawID), 0);',
    '  vec4 rtTree = texelFetch(tVariantRows, ivec2(5, gl_DrawID), 0);',
    '  vec4 rtLast = texelFetch(tVariantRows, ivec2(6, gl_DrawID), 0);',
    '  vec3 rtFade = rtLast.xyz;','  float rtPick = rtLast.w;','',
  ].join(String.fromCharCode(10));
  return source.slice(0,at)+enter+renamed;
}
/** Shared actual producer; caller owns the returned material and borrows texture. */
export function variantMultiMaterial(material:THREE.ShaderMaterial,texture:THREE.DataTexture,vertex=variantMultiVertex(material.vertexShader)):THREE.ShaderMaterial|null {
  if(!vertex)return null;
  const candidate=material.clone();candidate.vertexShader=vertex;candidate.fragmentShader=material.fragmentShader;candidate.uniforms={...material.uniforms,tVariantRows:{value:texture}};candidate.extensions.multiDraw=true;
  return candidate;
}
/** Seven RGBA32F texels per instance, original Float32 values in original order. */
export function copyVariantRows(target:Float32Array,attributes:readonly THREE.InstancedBufferAttribute[],count:number):boolean {
  if(attributes.length!==5||!Number.isSafeInteger(count)||count<0||target.length<count*28)return false;
  const widths=[4,4,3,1,16];
  if(attributes.some((a,i)=>a.itemSize!==widths[i]||a.count<count||!(a.array instanceof Float32Array)||a.normalized||a.meshPerAttribute!==1))return false;
  for(let i=0;i<count;i++){const at=i*28;target.set(attributes[4].array.subarray(i*16,i*16+16),at);target.set(attributes[0].array.subarray(i*4,i*4+4),at+16);target.set(attributes[1].array.subarray(i*4,i*4+4),at+20);target.set(attributes[2].array.subarray(i*3,i*3+3),at+24);target[at+27]=attributes[3].array[i];}
  for(let i=0;i<count*28;i++)if(!Number.isFinite(target[i]))return false;
  return true;
}
interface Entry {
  mesh:THREE.InstancedMesh;ground:boolean;pack:VariantPack;index:THREE.BufferAttribute;indexArray:ArrayLike<number>;indexVersion:number;variant:THREE.BufferAttribute;variantArray:ArrayLike<number>;variantVersion:number;
  attrs:THREE.InstancedBufferAttribute[];arrays:ArrayLike<number>[];versions:number[];material:THREE.ShaderMaterial;materialVersion:number;vertex:string;fragment:string;candidate:THREE.ShaderMaterial;
  data:Float32Array;texture:THREE.DataTexture;starts:Int32Array;counts:Int32Array;count:number;indices:number;valid:boolean;
}
const entries=new WeakMap<THREE.InstancedMesh,Entry>();
const controllers=new WeakMap<THREE.WebGLRenderer,VariantMultiController>();
export interface VariantMultiController {enabled:boolean;groundEnabled:boolean;stats:{candidates:number;draws:number;removedIndices:number;uploadedBytes:number;fallbacks:number};dispose:()=>void;}
export function variantMultiController(renderer:THREE.WebGLRenderer):VariantMultiController|undefined{return controllers.get(renderer);}
export function registerVariantMulti(mesh:THREE.InstancedMesh,pack:VariantPack,ground=VARIANT_MULTI_GROUND_ENABLED):boolean {
  const geometry=mesh.geometry,index=geometry.index,variant=geometry.getAttribute('aVar'),material=mesh.material;
  if(entries.has(mesh)||!index||index!==pack.geometry.index||!(index.array instanceof Uint16Array||index.array instanceof Uint32Array)||!(variant instanceof THREE.BufferAttribute)||variant!==pack.geometry.getAttribute('aVar')||!(material instanceof THREE.ShaderMaterial)||!pack.ranges||pack.ranges.length!==pack.variants||!variantMultiPackEligible(pack,ground)||material.defines.CROWN_ATLAS!==undefined)return false;
  let end=0;for(let i=0;i<pack.ranges.length;i++){const r=pack.ranges[i];if(r.variant!==i||r.start!==end||!Number.isSafeInteger(r.count)||r.count<0||r.count%3)return false;end+=r.count;}if(end!==index.count)return false;
  if(mesh.onBeforeRender!==THREE.Object3D.prototype.onBeforeRender||material.onBeforeRender!==THREE.Material.prototype.onBeforeRender||material.onBeforeCompile!==THREE.Material.prototype.onBeforeCompile||geometry.hasAttribute('instanceMatrix')||geometry.hasAttribute('instanceColor')||mesh.instanceColor)return false;
  const raw=[...NAMES.map(n=>geometry.getAttribute(n)),mesh.instanceMatrix];
  if(raw.some((a,i)=>!(a instanceof THREE.InstancedBufferAttribute)||!(a.array instanceof Float32Array)||a.itemSize!==[4,4,3,1,16][i]||a.normalized||a.meshPerAttribute!==1))return false;
  const attrs=raw as THREE.InstancedBufferAttribute[],capacity=Math.min(...attrs.map(a=>a.count));if(capacity<1||capacity>4096)return false;
  const vertex=variantMultiVertex(material.vertexShader);if(!vertex)return false;
  const data=new Float32Array(capacity*28),texture=new THREE.DataTexture(data,7,capacity,THREE.RGBAFormat,THREE.FloatType);
  texture.minFilter=texture.magFilter=THREE.NearestFilter;texture.generateMipmaps=false;texture.colorSpace=THREE.NoColorSpace;
  const candidate=variantMultiMaterial(material,texture,vertex)!;
  const e:Entry={mesh,ground:pack.variants===3,pack:{...pack,ranges:pack.ranges.map(r=>({...r}))},index,indexArray:index.array,indexVersion:index.version,variant,variantArray:variant.array,variantVersion:variant.version,attrs,arrays:attrs.map(a=>a.array),versions:attrs.map(()=>-1),material,materialVersion:material.version,vertex:material.vertexShader,fragment:material.fragmentShader,candidate,data,texture,starts:new Int32Array(capacity),counts:new Int32Array(capacity),count:-1,indices:0,valid:false};entries.set(mesh,e);
  mesh.addEventListener('dispose',()=>{texture.dispose();candidate.dispose();entries.delete(mesh);});return true;
}
export function installVariantMulti(renderer:THREE.WebGLRenderer,isMain:(camera:THREE.Camera)=>boolean):VariantMultiController {
  const existing=controllers.get(renderer);if(existing)return existing;
  const original=renderer.renderBufferDirect,supported=renderer.extensions.has('WEBGL_multi_draw');
  const controller:VariantMultiController={enabled:true,groundEnabled:VARIANT_MULTI_GROUND_ENABLED,stats:{candidates:0,draws:0,removedIndices:0,uploadedBytes:0,fallbacks:0},dispose:()=>{if(renderer.renderBufferDirect===wrapped)renderer.renderBufferDirect=original;controller.enabled=false;controllers.delete(renderer);}};
  const wrapped:THREE.WebGLRenderer['renderBufferDirect']=function(camera,scene,geometry,material,object,group){
    const mesh=object as THREE.InstancedMesh,e=entries.get(mesh);if(!supported||!controller.enabled||!e||(e.ground&&!controller.groundEnabled)||!isMain(camera))return original.call(renderer,camera,scene,geometry,material,object,group);
    controller.stats.candidates++;const fallback=()=>{controller.stats.fallbacks++;return original.call(renderer,camera,scene,geometry,material,object,group);};
    if(e.material.version!==e.materialVersion||e.material.side!==e.candidate.side||e.material.depthTest!==e.candidate.depthTest||e.material.depthWrite!==e.candidate.depthWrite||e.material.depthFunc!==e.candidate.depthFunc||e.material.blending!==e.candidate.blending||e.material.alphaTest!==e.candidate.alphaTest||e.material.colorWrite!==e.candidate.colorWrite||e.material.polygonOffset!==e.candidate.polygonOffset||e.material.polygonOffsetFactor!==e.candidate.polygonOffsetFactor||e.material.polygonOffsetUnits!==e.candidate.polygonOffsetUnits)return fallback();
    if(group||geometry!==mesh.geometry||geometry.index!==e.index||e.index.array!==e.indexArray||e.index.version!==e.indexVersion||geometry.getAttribute('aVar')!==e.variant||e.variant.array!==e.variantArray||e.variant.version!==e.variantVersion||material!==e.material||e.material.vertexShader!==e.vertex||e.material.fragmentShader!==e.fragment||e.material.wireframe||e.material.transparent||e.material.defines.CROWN_ATLAS!==undefined||geometry.groups.length||geometry.drawRange.start!==0||geometry.drawRange.count<e.index.count||mesh.instanceMatrix!==e.attrs[4]||mesh.instanceColor||mesh.onBeforeRender!==THREE.Object3D.prototype.onBeforeRender||material.onBeforeRender!==THREE.Material.prototype.onBeforeRender)return fallback();
    for(let i=0;i<NAMES.length;i++)if(geometry.getAttribute(NAMES[i])!==e.attrs[i])return fallback();
    if(geometry.hasAttribute('instanceMatrix')||geometry.hasAttribute('instanceColor')||material.onBeforeCompile!==THREE.Material.prototype.onBeforeCompile)return fallback();
    const count=mesh.count;if(!Number.isInteger(count)||count<1||count>e.starts.length)return fallback();
    if(e.attrs.some((a,i)=>a.array!==e.arrays[i]&&a.version===e.versions[i]))return fallback();
    if(count!==e.count||e.attrs.some((a,i)=>a.array!==e.arrays[i]||a.version!==e.versions[i])){
      e.valid=copyVariantRows(e.data,e.attrs,count);e.indices=0;
      if(e.valid)for(let i=0;i<count;i++){const p=e.data[i*28+27];if(!Number.isInteger(p)||p<0||p>=e.pack.variants){e.valid=false;break;}const range=e.pack.ranges![p];e.starts[i]=range.start*(e.index.array as Uint16Array|Uint32Array).BYTES_PER_ELEMENT;e.counts[i]=range.count;e.indices+=range.count;}
      e.count=count;e.arrays=e.attrs.map(a=>a.array);e.versions=e.attrs.map(a=>a.version);
      if(e.valid){e.texture.needsUpdate=true;controller.stats.uploadedBytes+=e.data.byteLength;}
    }
    if(!e.valid)return fallback();
    const o=object as unknown as Record<string,unknown>,saved=fields.map(k=>({own:Object.hasOwn(o,k),value:o[k]}));
    try{
      Object.assign(o,{isBatchedMesh:true,_multiDrawStarts:e.starts,_multiDrawCounts:e.counts,_multiDrawCount:count,_colorsTexture:null,_matricesTexture:null,_indirectTexture:null});
      for(const[name,u]of Object.entries(e.material.uniforms))e.candidate.uniforms[name]=u;
      e.candidate.uniformsNeedUpdate=true;original.call(renderer,camera,scene,geometry,e.candidate,object,group);
      controller.stats.draws++;controller.stats.removedIndices+=e.index.count*count-e.indices;
    }finally{fields.forEach((key,i)=>{if(saved[i].own)o[key]=saved[i].value;else delete o[key];});}
  };renderer.renderBufferDirect=wrapped;controllers.set(renderer,controller);return controller;
}

