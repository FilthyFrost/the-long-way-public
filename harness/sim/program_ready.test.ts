import * as THREE from 'three';
import {afterEach,expect,it,vi} from 'vitest';
import {prepareProgramIntrospection,prepareStartupPrograms} from '../../src/game/render/programReady';
afterEach(()=>vi.useRealTimers());
function fixture(){
  const program={program:{},isReady:vi.fn(()=>true),getUniforms:vi.fn(()=>({})),getAttributes:vi.fn(()=>({})),diagnostics:undefined as {runnable:boolean}|undefined};
  const renderer={info:{programs:[program]}} as unknown as THREE.WebGLRenderer;
  return {program,renderer};
}
it('checks every retained program before introspection, not just material.currentProgram',async()=>{
  vi.useFakeTimers();const f=fixture(),second={...f.program,program:{},isReady:vi.fn().mockReturnValueOnce(false).mockReturnValue(true),getUniforms:vi.fn(),getAttributes:vi.fn()};
  (f.renderer.info.programs as unknown[]).push(second);
  const pending=prepareProgramIntrospection(f.renderer);
  expect(f.program.getUniforms).not.toHaveBeenCalled();expect(second.getUniforms).not.toHaveBeenCalled();
  await vi.runAllTimersAsync();const receipt=await pending;
  expect(receipt.status).toBe('ready');expect(receipt.enumerated).toBe(2);expect(second.isReady).toHaveBeenCalledTimes(2);
  expect(f.program.getUniforms).toHaveBeenCalledTimes(1);expect(second.getUniforms).toHaveBeenCalledTimes(1);
});
it('does not introspect pending programs after deadline',async()=>{
  vi.useFakeTimers();const f=fixture();f.program.isReady.mockReturnValue(false);
  const pending=prepareProgramIntrospection(f.renderer,20);await vi.runAllTimersAsync();
  expect((await pending).status).toBe('timeout');expect(f.program.getUniforms).not.toHaveBeenCalled();
});
it('reports logged shader diagnostics failure rather than false readiness',async()=>{
  const f=fixture();f.program.diagnostics={runnable:false};
  expect((await prepareProgramIntrospection(f.renderer)).status).toBe('failed');expect(f.program.getUniforms).toHaveBeenCalledTimes(1);
});
it('rejects inventory/handle mutation while waiting and never introspects the stale handle',async()=>{
  vi.useFakeTimers();const f=fixture();f.program.isReady.mockReturnValue(false);
  const pending=prepareProgramIntrospection(f.renderer);f.program.program={};await vi.runAllTimersAsync();
  expect((await pending).status).toBe('failed');expect(f.program.getUniforms).not.toHaveBeenCalled();
});
it('supports cancellation without issuing introspection',async()=>{
  const f=fixture();expect((await prepareProgramIntrospection(f.renderer,30000,()=>true)).status).toBe('cancelled');expect(f.program.getUniforms).not.toHaveBeenCalled();
});
function startupFixture(){
  const f=fixture(),target=new THREE.WebGLRenderTarget(16,16),oldTarget=new THREE.WebGLRenderTarget(8,8),scene=new THREE.Scene(),camera=new THREE.Camera();
  let active:THREE.WebGLRenderTarget|null=oldTarget,face=3,mip=2,test=true;
  const viewport=new THREE.Vector4(2,3,41,23),scissor=new THREE.Vector4(5,7,31,17);
  let resolve!:()=>void;const pending=new Promise<void>(r=>{resolve=r;});
  const compile=vi.fn((s:THREE.Object3D,c:THREE.Camera)=>{expect(active).toBe(target);expect(s).toBe(scene);expect(c).toBe(camera);return pending;});
  Object.assign(f.renderer,{getRenderTarget:()=>active,getActiveCubeFace:()=>face,getActiveMipmapLevel:()=>mip,
    setRenderTarget:(t:THREE.WebGLRenderTarget|null,cf=0,ml=0)=>{active=t;face=cf;mip=ml;viewport.set(0,0,16,16);scissor.copy(viewport);},
    getViewport:(v:THREE.Vector4)=>v.copy(viewport),getScissor:(v:THREE.Vector4)=>v.copy(scissor),getScissorTest:()=>test,
    setViewport:(v:THREE.Vector4)=>viewport.copy(v),setScissor:(v:THREE.Vector4)=>scissor.copy(v),setScissorTest:(v:boolean)=>{test=v;},compileAsync:compile});
  return{...f,target,oldTarget,scene,camera,compile,resolve,viewport,scissor,dispose:()=>{target.dispose();oldTarget.dispose();}};
}
it('restores original target/face/mip/viewport/scissor before awaiting both compilations and never draws',async()=>{
  const f=startupFixture();try{let syntheticDone!:()=>void;const synthetic=new Promise<void>(r=>{syntheticDone=r;});
    const result=prepareStartupPrograms(f.renderer,f.scene,f.camera,f.target,synthetic);
    expect(f.renderer.getRenderTarget()).toBe(f.oldTarget);expect(f.renderer.getActiveCubeFace()).toBe(3);expect(f.renderer.getActiveMipmapLevel()).toBe(2);
    expect(f.viewport.toArray()).toEqual([2,3,41,23]);expect(f.scissor.toArray()).toEqual([5,7,31,17]);expect(f.renderer.getScissorTest()).toBe(true);
    f.resolve();await Promise.resolve();expect(f.program.getUniforms).not.toHaveBeenCalled();syntheticDone();
    const receipt=await result;expect(receipt.status).toBe('ready');expect(receipt.introspection?.enumerated).toBe(1);expect(f.compile).toHaveBeenCalledTimes(1);
  }finally{f.dispose();}
});
it('restores state and reports synchronous compiler failure',async()=>{
  const f=startupFixture();try{f.compile.mockImplementation(()=>{throw Error('submit failed');});
    const receipt=await prepareStartupPrograms(f.renderer,f.scene,f.camera,f.target,Promise.resolve());
    expect(receipt.status).toBe('failed');expect(receipt.reason).toContain('submit failed');expect(f.renderer.getRenderTarget()).toBe(f.oldTarget);expect(f.program.getUniforms).not.toHaveBeenCalled();
  }finally{f.dispose();}
});
it('bounds unresolved compilation without enumerating unready handles',async()=>{
  vi.useFakeTimers();const f=startupFixture();try{const promise=prepareStartupPrograms(f.renderer,f.scene,f.camera,f.target,Promise.resolve(),20);await vi.runAllTimersAsync();
    expect((await promise).status).toBe('timeout');expect(f.program.getUniforms).not.toHaveBeenCalled();expect(f.renderer.getRenderTarget()).toBe(f.oldTarget);f.resolve();
  }finally{f.dispose();}
});
it('reports synthetic coverage rejection instead of falsely claiming readiness',async()=>{
  const f=startupFixture();try{const promise=prepareStartupPrograms(f.renderer,f.scene,f.camera,f.target,Promise.reject(Error('synthetic failed')));f.resolve();
    expect((await promise).reason).toContain('synthetic failed');expect(f.program.getUniforms).not.toHaveBeenCalled();
  }finally{f.dispose();}
});
