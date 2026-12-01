import * as THREE from 'three';
import { surfaceMaterial } from './materials';
import { garageCelMaterial, garageFloorMaterial } from '../modcar/garageLook';
import { CarLook } from './carMaterials';
import { globals } from './shaderlib';
import { inDepthRoomScope } from './depthRoomScope';

// The exact pass is now the normal path.  `depthprepass=0` remains a control
// switch for diagnostics; unknown/non-browser environments stay disabled.
export const DEPTH_PREPASS_ENABLED=typeof location!=='undefined'&&new URLSearchParams(location.search).get('depthprepass')!=='0';
export const DEPTH_CARS_ENABLED=typeof location!=='undefined'&&new URLSearchParams(location.search).get('depthcars')==='1';
// Scope the pass to the active room by default.  Outside the conservative room
// bounds renderMain falls back to the original single main pass.
export const DEPTH_ROOM_ENABLED=typeof location!=='undefined'&&new URLSearchParams(location.search).get('depthroom')!=='0';
export interface DepthPreparationReceipt {status:'pending'|'ready'|'skipped'|'failed'|'stale';objects:number;materials:number;retained:number;programsBefore:number;programsAfter:number;submitMs:number;elapsedMs:number;reason?:string;}
const CHEAP_FRAGMENT='void main() { gl_FragColor = vec4(0.0); }';
const SURFACE=new Set(['RT_FLAT','RT_MAP','RT_DOUBLE','RT_NOFOG','RT_SNOW','RT_INK','RT_INK_BASE','RT_CABIN','RT_CABIN_LIFT','RT_BRUSH','RT_MASON','RT_BLOCK','RT_MASK','RT_BACKLIGHT','RT_RIM','RT_GLINT','RT_DETAIL','RT_SHEEN','RT_SOFT','RT_BELLY']);
const EMPTY_DEFINES=new Set<string>();
const GARAGE=new Set(['RT_BRUSH','RT_INK','RT_DOUBLE','RT_CAP','RT_SHADE']);
const FAMILIES=['RT_PAINT','RT_METAL','RT_MATTE','RT_GAUGE','RT_EMIT'];
const CAR=new Set([...FAMILIES,'RT_CABIN','RT_WEAR','RT_MASK','RT_VPAINT','RT_VWEAR','RT_VPART']);
const STATE=['vertexShader','fragmentShader','side','vertexColors','depthFunc','depthTest','depthWrite','colorWrite','polygonOffset','polygonOffsetFactor','polygonOffsetUnits','precision','glslVersion','index0AttributeName','fog','lights','clipping','blendSrc','blendDst','blendEquation','blendSrcAlpha','blendDstAlpha','blendEquationAlpha','premultipliedAlpha','forceSinglePass'] as const;
type RecordEntry={depth:THREE.ShaderMaterial;version:number;state:unknown[];defines:Record<string,unknown>;extensions:Record<string,unknown>;release:()=>void};
function sameRecord(a:Record<string,unknown>,b:Record<string,unknown>):boolean {
  let na=0;
  for(const k in a){if(!Object.hasOwn(a,k))continue;na++;if(!Object.hasOwn(b,k)||!Object.is(a[k],b[k]))return false;}
  let nb=0;
  for(const k in b)if(Object.hasOwn(b,k))nb++;
  return na===nb;
}
function knownDefines(m:THREE.ShaderMaterial,allowed:ReadonlySet<string>):boolean {
  if(Object.getPrototypeOf(m.defines)!==Object.prototype)return false;
  for(const k in m.defines){
    if(!Object.hasOwn(m.defines,k))continue;
    if(!allowed.has(k))return false;
    const v=m.defines[k];
    if(v!==''&&!(k==='RT_MASON'&&typeof v==='string'&&(v==='1'||v==='2'||v==='3')))return false;
  }
  return true;
}
function hasNoExtensions(ext:Record<string,unknown>):boolean {
  if(Object.getPrototypeOf(ext)!==Object.prototype)return false;
  for(const k in ext)if(Object.hasOwn(ext,k)&&ext[k])return false;
  return true;
}
function hasNoMorphs(morph:Record<string,unknown>):boolean {
  for(const k in morph)if(Object.hasOwn(morph,k))return false;
  return true;
}

/** Optional same-target depth-only pass. Every unknown source keeps the original main draw. */
export class ExactDepthPrepass {
  enabled=true;
  carsEnabled:boolean;
  roomEnabled=DEPTH_ROOM_ENABLED;
  preparation:DepthPreparationReceipt|null=null;
  readonly stats={frames:0,calls:0,triangles:0,eligible:0,carMeshes:0,materials:0,mutationFallbacks:0,roomSkipped:0,scopedOut:false};
  private readonly scene=new THREE.Scene();
  private readonly pool:THREE.Mesh[]=[];
  private readonly records=new Map<THREE.ShaderMaterial,RecordEntry>();
  private readonly references=[surfaceMaterial(),garageCelMaterial({}),garageFloorMaterial()];
  private readonly carLook:CarLook|null;
  private readonly carReference:THREE.ShaderMaterial|null;
  private disposed=false;

  constructor(cars=DEPTH_CARS_ENABLED){
    this.carsEnabled=cars;this.carLook=cars?new CarLook():null;this.carReference=this.carLook?.material('paint')??null;
    this.scene.matrixWorldAutoUpdate=false;
  }

  /** Source identity plus closed macro sets prove no active fragment discard/depth write. */
  private family(m:THREE.ShaderMaterial):number {
    for(let i=0;i<this.references.length;i++){const r=this.references[i];if(m.vertexShader===r.vertexShader&&m.fragmentShader===r.fragmentShader&&knownDefines(m,i===0?SURFACE:i===1?GARAGE:EMPTY_DEFINES))return i;}
    const c=this.carReference;
    if(this.carsEnabled&&c&&m.vertexShader===c.vertexShader&&m.fragmentShader===c.fragmentShader&&knownDefines(m,CAR)&&FAMILIES.filter(k=>Object.hasOwn(m.defines,k)).length===1){
      const see=m.uniforms.uSeeThrough?.value;
      if(see instanceof THREE.Vector4&&Number.isFinite(see.x)&&Number.isFinite(see.y)&&see.x<=0&&see.y<=1.5)return 3;
    }
    return -1;
  }

  accepts(object:THREE.Object3D):object is THREE.Mesh<THREE.BufferGeometry,THREE.ShaderMaterial>{
    const o=object as THREE.Mesh,m=o.material as THREE.ShaderMaterial;
    if(!o.isMesh||(o as THREE.InstancedMesh).isInstancedMesh||(o as THREE.SkinnedMesh).isSkinnedMesh||(o as THREE.BatchedMesh).isBatchedMesh||Array.isArray(m)||!m?.isShaderMaterial)return false;
    if((o.geometry as THREE.InstancedBufferGeometry).isInstancedBufferGeometry||!hasNoMorphs(o.geometry.morphAttributes))return false;
    if(o.onBeforeRender!==THREE.Object3D.prototype.onBeforeRender||o.onAfterRender!==THREE.Object3D.prototype.onAfterRender||m.onBeforeRender!==THREE.Material.prototype.onBeforeRender||m.onBeforeCompile!==THREE.Material.prototype.onBeforeCompile||m.customProgramCacheKey!==THREE.Material.prototype.customProgramCacheKey)return false;
    if(!m.visible||m.transparent||!m.colorWrite||!m.depthTest||!m.depthWrite||m.depthFunc!==THREE.LessEqualDepth||(m.blending!==THREE.NormalBlending&&m.blending!==THREE.NoBlending)||m.alphaTest||m.alphaHash||m.alphaToCoverage||m.stencilWrite||m.clippingPlanes?.length||m.uniformsGroups.length||m.wireframe)return false;
    if(!hasNoExtensions(m.extensions as Record<string,unknown>))return false;
    return this.family(m)>=0;
  }

  private depthMaterial(source:THREE.ShaderMaterial):THREE.ShaderMaterial|null {
    let record=this.records.get(source);
    if(record&&record.version!==source.version){record.release();record=undefined;}
    if(record){
      // A raw define/source mutation may not yet have reached the original GPU program.
      if(STATE.some((k,i)=>!Object.is(source[k],record!.state[i]))||!sameRecord(source.defines,record.defines)||!sameRecord(source.extensions,record.extensions)){this.stats.mutationFallbacks++;return null;}
    }else{
      const template=Object.create(source) as THREE.ShaderMaterial;template.uniforms={};template.userData={};
      const depth=new THREE.ShaderMaterial().copy(template);depth.fragmentShader=CHEAP_FRAGMENT;depth.colorWrite=false;depth.name='exact-depth-prepass';
      const release=()=>{depth.dispose();source.removeEventListener('dispose',release);this.records.delete(source);this.stats.materials=this.records.size;};
      record={depth,version:source.version,state:STATE.map(k=>source[k]),defines:{...source.defines},extensions:{...source.extensions},release};
      source.addEventListener('dispose',release);this.records.set(source,record);
    }
    record.depth.uniforms=source.uniforms;record.depth.defaultAttributeValues=source.defaultAttributeValues;record.depth.uniformsNeedUpdate=source.uniformsNeedUpdate;
    return record.depth;
  }

  /** Compile current certified siblings during loading, without drawing or updating world matrices. */
  async prepare(renderer:THREE.WebGLRenderer,source:THREE.Scene,camera:THREE.Camera,target:THREE.WebGLRenderTarget,extraSources?:readonly THREE.Object3D[]):Promise<DepthPreparationReceipt>{
    const start=performance.now();
    const receipt:DepthPreparationReceipt={status:'pending',objects:0,materials:0,retained:0,programsBefore:renderer.info.programs?.length??0,programsAfter:0,submitMs:0,elapsedMs:0,reason:undefined};
    this.preparation=receipt;
    const detached=new THREE.Group();detached.name='loading:exact-depth-programs';
    const captured=new Map<THREE.ShaderMaterial,{version:number;depth:THREE.ShaderMaterial}>();
    try{
      if(this.disposed||!this.enabled||!renderer.capabilities.reversedDepthBuffer||!target.depthBuffer||source.overrideMaterial||source.background||source.onBeforeRender!==THREE.Scene.prototype.onBeforeRender||renderer.xr.enabled||renderer.clippingPlanes.length){receipt.status='skipped';return receipt;}
      const visit=(object:THREE.Object3D)=>{
        if(!object.layers.test(camera.layers)||!this.accepts(object))return;
        const depth=this.depthMaterial(object.material);if(!depth)return;
        // Actual geometry preserves program-key fields such as color attribute width.
        // No parent, transform, visibility, uniforms or game time on the original scene is changed.
        const proxy=new THREE.Mesh(object.geometry,depth);proxy.matrixAutoUpdate=false;proxy.matrixWorldAutoUpdate=false;proxy.layers.mask=object.layers.mask;
        detached.add(proxy);receipt.objects++;captured.set(object.material,{version:object.material.version,depth});
      };
      source.traverse(visit);
      if(extraSources)for(const extra of extraSources)extra.traverse(visit);
      receipt.materials=captured.size;this.stats.materials=this.records.size;
      if(!receipt.objects){receipt.status='skipped';return receipt;}
      this.scene.fog=source.fog;
      const previous=renderer.getRenderTarget(),face=renderer.getActiveCubeFace(),mip=renderer.getActiveMipmapLevel();
      const viewport=renderer.getViewport(new THREE.Vector4()),scissor=renderer.getScissor(new THREE.Vector4()),scissorTest=renderer.getScissorTest();
      let compilation:Promise<unknown>;const began=performance.now();
      try{
        renderer.setRenderTarget(target);
        // Exact runtime depth scene, not the main scene: light-count fields affect program keys
        // even for ShaderMaterial.lights=false. Runtime prepass has no Three lights.
        compilation=renderer.compileAsync(detached,camera,this.scene);
      }finally{
        renderer.setRenderTarget(previous,face,mip);renderer.setViewport(viewport);renderer.setScissor(scissor);renderer.setScissorTest(scissorTest);receipt.submitMs=performance.now()-began;
        // Three r187 compileAsync captures materials synchronously; no later object traversal.
        detached.clear();
      }
      await compilation;
      for(const [sourceMat,snapshot] of captured){const current=this.records.get(sourceMat);if(current?.depth===snapshot.depth&&sourceMat.version===snapshot.version&&STATE.every((k,i)=>Object.is(sourceMat[k],current.state[i]))&&sameRecord(sourceMat.defines,current.defines)&&sameRecord(sourceMat.extensions,current.extensions))receipt.retained++;}
      receipt.status=!this.disposed&&receipt.retained===receipt.materials?'ready':'stale';
    }catch(error){receipt.status='failed';receipt.reason=String(error);}
    finally{detached.clear();receipt.elapsedMs=performance.now()-start;receipt.programsAfter=renderer.info.programs?.length??0;}
    return receipt;
  }

  /** Called only after Frame clears rtScene; retains its MSAA depth for the unchanged main pass. */
  renderMain(renderer:THREE.WebGLRenderer,source:THREE.Scene,camera:THREE.Camera,target:THREE.WebGLRenderTarget,afterDepth?:{renderMain(scene:THREE.Scene,camera:THREE.Camera):void}):void {
    this.stats.calls=0;this.stats.triangles=0;this.stats.eligible=0;this.stats.carMeshes=0;this.stats.scopedOut=false;
    if(this.disposed||!this.enabled||!renderer.capabilities.reversedDepthBuffer||renderer.getRenderTarget()!==target||!target.depthBuffer||source.overrideMaterial||source.background||source.onBeforeRender!==THREE.Scene.prototype.onBeforeRender||renderer.xr.enabled||renderer.clippingPlanes.length){renderer.render(source,camera);return;}
    // Camera and room bounds share the current render origin. Unknown parents use the original pass.
    if(this.roomEnabled&&(camera.parent||!inDepthRoomScope(camera.position,globals.uRoomMin.value,globals.uRoomMax.value))){this.stats.roomSkipped++;this.stats.scopedOut=true;renderer.render(source,camera);return;}
    if(source.matrixWorldAutoUpdate)source.updateMatrixWorld();
    let used=0,cars=0;
    source.traverseVisible(object=>{
      if(!object.layers.test(camera.layers)||!this.accepts(object))return;
      const depth=this.depthMaterial(object.material);if(!depth)return;
      let proxy=this.pool[used++];if(!proxy){proxy=new THREE.Mesh();proxy.matrixAutoUpdate=false;proxy.matrixWorldAutoUpdate=false;this.pool.push(proxy);this.scene.add(proxy);}
      proxy.geometry=object.geometry;proxy.material=depth;proxy.matrixWorld.copy(object.matrixWorld);proxy.frustumCulled=object.frustumCulled;proxy.layers.mask=object.layers.mask;proxy.renderOrder=object.renderOrder;proxy.visible=true;
      if(this.carReference&&object.material.vertexShader===this.carReference.vertexShader)cars++;
    });
    for(let i=used;i<this.pool.length;i++)this.pool[i].visible=false;
    this.stats.eligible=used;this.stats.carMeshes=cars;this.stats.materials=this.records.size;this.stats.calls=0;this.stats.triangles=0;
    if(!used){renderer.render(source,camera);return;}
    this.scene.fog=source.fog;
    const auto=renderer.autoClear,calls=renderer.info.render.calls,triangles=renderer.info.render.triangles;renderer.autoClear=false;
    try{
      renderer.render(this.scene,camera);this.stats.frames++;this.stats.calls=renderer.info.render.calls-calls;this.stats.triangles=renderer.info.render.triangles-triangles;
      // A successful nonempty prepass scopes the optional mask to this exact main draw.
      if(afterDepth&&this.stats.calls>0)afterDepth.renderMain(source,camera);
      else renderer.render(source,camera);
    }finally{renderer.autoClear=auto;}
  }

  dispose():void {
    if(this.disposed)return;this.disposed=true;this.enabled=false;
    for(const record of Array.from(this.records.values()))record.release();
    for(const reference of this.references)reference.dispose();this.carLook?.dispose();this.scene.clear();this.pool.length=0;
  }

  /** Descriptors for 4x4 FBO warm-drawing all prepared depth-prepass clones using the 0-light depth scene. */
  warmDrawDescriptors(source:THREE.Scene,camera:THREE.Camera,extraSources?:readonly THREE.Object3D[]):Array<{owner:string;object:THREE.Object3D;camera:THREE.Camera;scene:THREE.Scene}>{
    if(this.disposed||!this.enabled)return [];
    const out:Array<{owner:string;object:THREE.Object3D;camera:THREE.Camera;scene:THREE.Scene}>=[];
    const seen=new Set<string>();
    const visit=(object:THREE.Object3D)=>{
      if(!this.accepts(object))return;
      const depth=this.depthMaterial(object.material);
      if(!depth)return;
      const col=object.geometry.getAttribute('color');
      const key=`${depth.id}:${col?.itemSize??0}`;
      if(seen.has(key))return;
      seen.add(key);
      const tri=new THREE.BufferGeometry();
      tri.setAttribute('position',new THREE.Float32BufferAttribute([-1,-1,-2,3,-1,-2,-1,3,-2],3));
      tri.setAttribute('normal',new THREE.Float32BufferAttribute([0,0,1,0,0,1,0,0,1],3));
      const uv=object.geometry.getAttribute('uv');if(uv)tri.setAttribute('uv',new THREE.Float32BufferAttribute([0,0,1,0,0,1],2));
      if(col)tri.setAttribute('color',new THREE.Float32BufferAttribute(new Float32Array(3*col.itemSize).fill(1),col.itemSize));
      const aMaskUv=object.geometry.getAttribute('aMaskUv');if(aMaskUv)tri.setAttribute('aMaskUv',new THREE.Float32BufferAttribute([0,0,1,0,0,1],2));
      const proxy=new THREE.Mesh(tri,depth);proxy.frustumCulled=false;
      out.push({owner:'depth-prepass',object:proxy,camera,scene:this.scene});
    };
    source.traverse(visit);
    if(extraSources)for(const extra of extraSources)extra.traverse(visit);
    return out;
  }
}
