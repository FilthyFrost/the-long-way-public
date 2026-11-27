// Resource preparation must preserve the actual cloud state and original atlas routine.
import * as THREE from 'three';
import {expect,it,vi} from 'vitest';
import {Clouds} from '../../src/game/env/clouds';
import {prepareStartupResources} from '../../src/game/render/startupResources';
import {floraCoverMask} from '../../src/game/scene/flora/atlas';
vi.mock('../../src/game/scene/flora/atlas',()=>({floraCoverMask:vi.fn()}));

it('does not request resources with default options and reuses exact original mask routine when enabled',()=>{
  const mask=new Uint8Array(512*512),read=vi.mocked(floraCoverMask);read.mockReset();read.mockReturnValue({mask,px:512});
  const clouds={prepareTarget:vi.fn(()=>12)};
  expect(prepareStartupResources(clouds)).toEqual({cloudMs:0,maskMs:0,maskBytes:0,errors:[]});
  expect(read).not.toHaveBeenCalled();expect(clouds.prepareTarget).not.toHaveBeenCalled();
  const receipt=prepareStartupResources(clouds,{cloud:true,flora:true});
  expect(read).toHaveBeenCalledTimes(1);expect(clouds.prepareTarget).toHaveBeenCalledTimes(1);
  expect(receipt.maskBytes).toBe(mask.byteLength);expect(receipt.cloudMs).toBe(12);expect(receipt.errors).toEqual([]);
  expect(read.mock.results[0].value.mask).toBe(mask);
});

it('reports failures independently and lets original lazy fallback remain available',()=>{
  const read=vi.mocked(floraCoverMask);read.mockReset();read.mockImplementationOnce(()=>{throw Error('readback failed');});
  const clouds={prepareTarget:vi.fn(()=>{throw Error('target failed');})};
  const receipt=prepareStartupResources(clouds,{cloud:true,flora:true});
  expect(receipt.errors).toEqual(['cloud: Error: target failed','flora: Error: readback failed']);expect(read).toHaveBeenCalledTimes(1);
  const mask=new Uint8Array(512*512);read.mockReturnValue({mask,px:512});
  expect(floraCoverMask().mask).toBe(mask);
});

it.each([false,true])('restores caller renderer state after exact target setup (throws=%s)',throws=>{
  const original=new THREE.WebGLCubeRenderTarget(16);
  let cloud!:THREE.WebGLCubeRenderTarget;
  let target:THREE.WebGLRenderTarget|null=original,face=4,mip=2,test=true;
  const viewport=new THREE.Vector4(2,3,120,130),scissor=new THREE.Vector4(4,5,60,70);
  const initialViewport=viewport.clone(),initialScissor=scissor.clone();
  const init=vi.fn((actual:THREE.WebGLCubeRenderTarget)=>{expect(actual).toBe(cloud);target=null;viewport.set(0,0,1,1);scissor.set(0,0,1,1);test=false;if(throws)throw Error('allocation failure');});
  const renderer={getRenderTarget:()=>target,getActiveCubeFace:()=>face,getActiveMipmapLevel:()=>mip,getViewport:(out:THREE.Vector4)=>out.copy(viewport),getScissor:(out:THREE.Vector4)=>out.copy(scissor),getScissorTest:()=>test,initRenderTarget:init,
    setRenderTarget:(t:THREE.WebGLRenderTarget|null,f:number,m:number)=>{target=t;face=f;mip=m;},setViewport:(v:THREE.Vector4)=>viewport.copy(v),setScissor:(v:THREE.Vector4)=>scissor.copy(v),setScissorTest:(b:boolean)=>{test=b;}} as unknown as THREE.WebGLRenderer;
  const clouds=new Clouds(renderer,42,{size:32,steps:8});
  const internal=clouds as unknown as {target:THREE.WebGLCubeRenderTarget;uniforms:unknown;unit:number;cycle:boolean;cover:number;scene:THREE.Scene;camera:THREE.Camera};
  cloud=internal.target;
  const uniforms=JSON.stringify(internal.uniforms),children=internal.scene.children.slice(),camera=internal.camera.matrixWorld.toArray();
  if(throws)expect(()=>clouds.prepareTarget()).toThrow('allocation failure');else expect(clouds.prepareTarget()).toBeGreaterThanOrEqual(0);
  expect(Number.isNaN(clouds.centre.x)).toBe(true);expect(Number.isNaN(clouds.centre.y)).toBe(true);
  expect(internal.unit).toBe(0);expect(internal.cycle).toBe(false);expect(internal.cover).toBe(-1);
  expect(JSON.stringify(internal.uniforms)).toBe(uniforms);expect(internal.scene.children).toEqual(children);expect(internal.camera.matrixWorld.toArray()).toEqual(camera);
  expect(init).toHaveBeenCalledTimes(1);expect(target).toBe(original);expect(face).toBe(4);expect(mip).toBe(2);expect(test).toBe(true);expect(viewport).toEqual(initialViewport);expect(scissor).toEqual(initialScissor);
  expect(cloud.width).toBe(32);expect(cloud.texture.type).toBe(THREE.HalfFloatType);expect(cloud.texture).toBe(clouds.texture);
});

