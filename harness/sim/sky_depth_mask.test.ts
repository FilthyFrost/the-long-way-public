import * as THREE from 'three';
import {expect,it} from 'vitest';
import {installSkyDepthMask,skyMaskSceneSafe,SKY_DEPTH_MASK_ENABLED} from '../../src/game/render/skyDepthMask';
import {skyDomeMaterial} from '../../src/game/env/sky';
import {Frame} from '../../src/game/render/frame';
function fixture() {
  const material=skyDomeMaterial();
  material.depthTest=false;
  const geometry=new THREE.IcosahedronGeometry(1,1),sky=new THREE.Mesh(geometry,material),scene=new THREE.Scene(),camera=new THREE.Camera(),target=new THREE.WebGLRenderTarget(8,8,{samples:4,stencilBuffer:false});scene.add(sky);
  const canvas=new EventTarget();let range=[0,1],clear=0,fail=false,active:THREE.WebGLRenderTarget|null=target;
  const draws:{range:number[];test:boolean;material:THREE.Material;scene:THREE.Scene}[]=[];const restored:boolean[]=[];
  const gl={canvas,DEPTH_RANGE:1,DEPTH_CLEAR_VALUE:2,getParameter:(p:number)=>p===1?new Float32Array(range):clear,depthRange:(n:number,f:number)=>{range=[n,f];},clearDepth:(v:number)=>{clear=v;}};
  const nativeRange=gl.depthRange,nativeClear=gl.clearDepth;
  const renderer={capabilities:{reversedDepthBuffer:true},state:{buffers:{depth:{getReversed:()=>true,setTest:(v:boolean)=>restored.push(v)}}},xr:{enabled:false},clippingPlanes:[],getContext:()=>gl,getRenderTarget:()=>active,getScissorTest:()=>false,
    renderBufferDirect:(_c:THREE.Camera,s:THREE.Scene,_g:THREE.BufferGeometry,m:THREE.Material,_o:THREE.Object3D,_group:unknown)=>{draws.push({range:[...range],test:m.depthTest,material:m,scene:s});if(fail)throw Error('draw failed');},
    render:(s:THREE.Scene,c:THREE.Camera)=>renderer.renderBufferDirect(c,s,geometry,material,sky,null),
  };
  const original=renderer.renderBufferDirect,control=installSkyDepthMask(renderer as unknown as THREE.WebGLRenderer,sky,scene,camera,target);control.enabled=true;
  return{material,geometry,sky,scene,camera,target,gl,renderer,control,draws,restored,canvas,original,nativeRange,nativeClear,range:()=>range,fail:()=>{fail=true;},setTarget:(v:THREE.WebGLRenderTarget|null)=>{active=v;},dispose:()=>{control.dispose();material.dispose();geometry.dispose();target.dispose();}};
}
it('is opt-in and preserves original shader/material identities with per-sample depth state',()=>{
  expect(SKY_DEPTH_MASK_ENABLED).toBe(false);const f=fixture(),vertex=f.material.vertexShader,fragment=f.material.fragmentShader,version=f.material.version;
  try{f.control.renderMain(f.scene,f.camera);expect(f.draws).toHaveLength(1);expect(f.draws[0].range).toEqual([0,0]);expect(f.draws[0].test).toBe(true);expect(f.draws[0].material).toBe(f.material);expect(f.range()).toEqual([0,1]);expect(f.material.depthTest).toBe(false);expect(f.material.depthWrite).toBe(false);expect(f.material.vertexShader).toBe(vertex);expect(f.material.fragmentShader).toBe(fragment);expect(f.material.version).toBe(version);expect(f.restored).toEqual([false]);expect(f.control.stats.draws).toBe(1);}finally{f.dispose();}
});
it('never activates outside synchronous post-prepass main scope',()=>{const f=fixture();try{f.renderer.render(f.scene,f.camera);expect(f.draws[0].test).toBe(false);f.control.renderMain(f.scene,f.camera);f.renderer.render(f.scene,f.camera);expect(f.draws.map(d=>d.test)).toEqual([false,true,false]);}finally{f.dispose();}});
it('Frame defers installation until construction-time wrappers have been installed',()=>{const f=fixture();try{f.control.dispose();const frame=Object.create(Frame.prototype) as Frame;Object.assign(frame,{renderer:f.renderer,rtScene:f.target,skyDepthMask:null});frame.connectSkyDepthMask(f.sky,f.scene,f.camera);expect(frame.skyDepthMask).toBeNull();let delegated=0;const native=f.renderer.renderBufferDirect;f.renderer.renderBufferDirect=(...args)=>{delegated++;native(...args);};Object.assign(f.renderer,{getDrawingBufferSize:()=>{throw Error('frame initialized');}});expect(()=>frame.render(f.scene,f.camera as THREE.PerspectiveCamera,0)).toThrow('frame initialized');const mask=frame.skyDepthMask!;mask.enabled=true;mask.renderMain(f.scene,f.camera);expect(mask.stats.draws).toBe(1);expect(delegated).toBe(1);const original=f.renderer.renderBufferDirect;f.renderer.renderBufferDirect=(...args)=>original(...args);mask.renderMain(f.scene,f.camera);expect(mask.stats.lastFallback).toBe('draw-wrapper-replaced');expect(mask.stats.draws).toBe(1);mask.dispose();}finally{f.dispose();}});
it('requires sky to be the actual first main draw even when sort/groupOrder changes',()=>{const f=fixture();try{const other=new THREE.Mesh(f.geometry,new THREE.MeshBasicMaterial());f.scene.add(other);f.renderer.render=(s,c)=>{f.renderer.renderBufferDirect(c,s,f.geometry,other.material,other,null);f.renderer.renderBufferDirect(c,s,f.geometry,f.material,f.sky,null);};f.control.renderMain(f.scene,f.camera);expect(f.draws[1].test).toBe(false);expect(f.control.stats.draws).toBe(0);}finally{f.dispose();}});
it.each(['disabled','wrongScene','wrongCamera','wrongTarget','normalDepth','scissor','clearDepth','range','rangeReplacement','clearReplacement','drawReplacement','material','shader','defines','extension','offset','callback','depthOnly','customBlend','sceneCallback'])('falls back safely for %s',kind=>{
  const f=fixture();try{let s=f.scene,c=f.camera;
    if(kind==='disabled')f.control.enabled=false;if(kind==='wrongScene')s=new THREE.Scene();if(kind==='wrongCamera')c=new THREE.Camera();if(kind==='wrongTarget')f.setTarget(null);if(kind==='normalDepth')f.renderer.capabilities.reversedDepthBuffer=false;if(kind==='scissor')f.renderer.getScissorTest=()=>true;
    if(kind==='clearDepth')f.gl.clearDepth(1);if(kind==='range')f.gl.depthRange(.1,.8);if(kind==='rangeReplacement')f.gl.depthRange=f.nativeRange;if(kind==='clearReplacement')f.gl.clearDepth=f.nativeClear;if(kind==='drawReplacement'){const prev=f.renderer.renderBufferDirect;f.renderer.renderBufferDirect=(...args)=>prev(...args);}
    if(kind==='material')(f.sky as THREE.Mesh).material=new THREE.MeshBasicMaterial();if(kind==='shader')f.material.vertexShader+=' ';if(kind==='defines')f.material.defines.UNKNOWN='';if(kind==='extension')f.material.extensions.multiDraw=true;if(kind==='offset')f.material.polygonOffset=true;if(kind==='callback')f.sky.onBeforeRender=()=>{};if(kind==='sceneCallback')f.scene.onBeforeRender=()=>{};
    if(kind==='depthOnly'||kind==='customBlend')f.scene.add(new THREE.Mesh(f.geometry,new THREE.MeshBasicMaterial(kind==='depthOnly'?{colorWrite:false}:{blending:THREE.CustomBlending})));
    f.control.renderMain(s,c);expect(f.draws).toHaveLength(1);expect(f.draws[0].test).toBe(false);expect(f.control.stats.draws).toBe(0);expect(f.material.depthTest).toBe(false);
  }finally{f.dispose();}
});
it('restores both material and GL state on thrown original draw and clears scope',()=>{const f=fixture();try{f.fail();expect(()=>f.control.renderMain(f.scene,f.camera)).toThrow('draw failed');expect(f.range()).toEqual([0,1]);expect(f.material.depthTest).toBe(false);expect(()=>f.renderer.render(f.scene,f.camera)).toThrow();expect(f.draws[1].test).toBe(false);}finally{f.dispose();}});
it('context loss fails closed and restoration reads actual state',()=>{const f=fixture();try{f.canvas.dispatchEvent(new Event('webglcontextlost'));f.control.renderMain(f.scene,f.camera);expect(f.draws[0].test).toBe(false);f.nativeRange(.2,.8);f.canvas.dispatchEvent(new Event('webglcontextrestored'));f.control.renderMain(f.scene,f.camera);expect(f.draws[1].test).toBe(false);f.gl.depthRange(0,1);f.control.renderMain(f.scene,f.camera);expect(f.draws[2].test).toBe(true);}finally{f.dispose();}});
it('ignores invisible or other-layer hazardous objects and releases only owned wrappers',()=>{const f=fixture();try{const hidden=new THREE.Mesh(f.geometry,new THREE.MeshBasicMaterial({colorWrite:false}));hidden.visible=false;f.scene.add(hidden);expect(skyMaskSceneSafe(f.scene,f.camera)).toBe(true);hidden.visible=true;hidden.layers.set(2);expect(skyMaskSceneSafe(f.scene,f.camera)).toBe(true);hidden.layers.set(0);expect(skyMaskSceneSafe(f.scene,f.camera)).toBe(false);f.control.dispose();expect(f.renderer.renderBufferDirect).toBe(f.original);expect(f.gl.depthRange).toBe(f.nativeRange);expect(f.gl.clearDepth).toBe(f.nativeClear);}finally{f.dispose();}});
it('allows an empty canonical InstancedMesh while retaining child traversal and rejects it once populated',()=>{const f=fixture(),material=new THREE.MeshBasicMaterial({blending:THREE.CustomBlending,depthWrite:true}),empty=new THREE.InstancedMesh(f.geometry,material,4),child=new THREE.Mesh(f.geometry,new THREE.MeshBasicMaterial({colorWrite:false}));try{empty.count=0;f.scene.add(empty);expect(skyMaskSceneSafe(f.scene,f.camera)).toBe(true);empty.add(child);expect(skyMaskSceneSafe(f.scene,f.camera)).toBe(false);child.visible=false;expect(skyMaskSceneSafe(f.scene,f.camera)).toBe(true);empty.count=1;expect(skyMaskSceneSafe(f.scene,f.camera)).toBe(false);}finally{empty.remove(child);empty.dispose();material.dispose();child.material.dispose();f.dispose();}});
it('accepts pinned Three r187 batch preparation without permitting depth-only batches',()=>{const f=fixture(),material=new THREE.MeshBasicMaterial(),batch=new THREE.BatchedMesh(1,24,36,material),box=new THREE.BoxGeometry();try{const id=batch.addGeometry(box);batch.addInstance(id);f.scene.add(batch);expect(batch.onBeforeRender).not.toBe(THREE.Object3D.prototype.onBeforeRender);expect(skyMaskSceneSafe(f.scene,f.camera)).toBe(true);batch.onBeforeRender(f.renderer as unknown as THREE.WebGLRenderer,f.scene,f.camera,batch.geometry,material,new THREE.Group());expect(skyMaskSceneSafe(f.scene,f.camera)).toBe(true);f.control.renderMain(f.scene,f.camera);expect(f.control.stats.draws).toBe(1);material.colorWrite=false;expect(skyMaskSceneSafe(f.scene,f.camera)).toBe(false);}finally{batch.dispose();box.dispose();material.dispose();f.dispose();}});
it.each(['onBeforeRender','onAfterRender','customSort','_updateDrawParameters','getMatrixAt','validateInstanceId','getBoundingSphereAt','getBoundingBoxAt','getIndex'])('rejects modified batch %s',name=>{const f=fixture(),material=new THREE.MeshBasicMaterial(),batch=new THREE.BatchedMesh(1,24,36,material);try{f.scene.add(batch);if(name==='getIndex')batch.geometry.getIndex=()=>null;else (batch as unknown as Record<string,unknown>)[name]=()=>{};expect(skyMaskSceneSafe(f.scene,f.camera)).toBe(false);f.control.renderMain(f.scene,f.camera);expect(f.control.stats.draws).toBe(0);expect(f.control.stats.lastFallback).toBe('scene-safety');}finally{batch.dispose();material.dispose();f.dispose();}});
it.each(['before','after','material','compile','subclass','child','negative','NaN','fraction'])('does not exempt hazardous empty-instanced %s contracts',kind=>{
  const f=fixture(),material=new THREE.MeshBasicMaterial({blending:THREE.CustomBlending});
  class CustomInstances extends THREE.InstancedMesh {}
  const empty=kind==='subclass'?new CustomInstances(f.geometry,material,2):new THREE.InstancedMesh(f.geometry,material,2);
  try{empty.count=0;f.scene.add(empty);
    if(kind==='before')empty.onBeforeRender=()=>{};
    if(kind==='after')empty.onAfterRender=()=>{};
    if(kind==='material')material.onBeforeRender=()=>{};
    if(kind==='compile')material.onBeforeCompile=()=>{};
    if(kind==='child')empty.add(new THREE.Mesh(f.geometry,material));
    if(kind==='negative')empty.count=-1;
    if(kind==='NaN')empty.count=NaN;
    if(kind==='fraction')empty.count=.5;
    expect(skyMaskSceneSafe(f.scene,f.camera)).toBe(false);
  }finally{empty.dispose();material.dispose();f.dispose();}
});
it('skyDomeMaterial configures Late-Z hardware depth testing with LessEqualDepth for Reversed-Z',()=>{
  const mat=skyDomeMaterial();
  try{
    expect(mat.depthTest).toBe(true);
    expect(mat.depthWrite).toBe(false);
    expect(mat.depthFunc).toBe(THREE.LessEqualDepth);
    expect(mat.transparent).toBe(false);
    expect(mat.vertexShader).toContain('#ifdef USE_REVERSED_DEPTH_BUFFER');
    expect(mat.vertexShader).toContain('gl_Position = vec4(p.xy, 0.0, p.w);');
    expect(mat.vertexShader).toContain('gl_Position = p.xyww;');
  }finally{mat.dispose();}
});
