import * as THREE from 'three';
import { expect, it } from 'vitest';
import { GLSL_COMMON } from '../../src/game/render/shaderlib';
import { CarLook } from '../../src/game/render/carMaterials';
import { garageCelMaterial, garageFloorMaterial } from '../../src/game/modcar/garageLook';
import { OPENING_WEIGHT_ENABLED, WEIGHT_BASE, WEIGHT_COUNT, openingWeightIndex, openingWeightShader, originalOpeningWeightShader, ORIGINAL_WEIGHT_SCALAR, installOpeningWeightTable, openingWeightUniforms } from '../../src/game/render/openingWeightTable';

it('maps each Float32 input directly to its exact bit-domain entry with no interpolation', () => {
  expect(OPENING_WEIGHT_ENABLED).toBe(false);expect(WEIGHT_COUNT).toBe(1048576);
  const bits=new Uint32Array(1),f=new Float32Array(bits.buffer);
  for(const i of [0,1,1023,1024,1025,WEIGHT_COUNT-1,...Array.from({length:512},(_,i)=>(i*19391)%WEIGHT_COUNT)]) {
    bits[0]=WEIGHT_BASE+i;expect(openingWeightIndex(f[0])).toBe(i);expect(openingWeightIndex(-f[0])).toBe(i);
  }
  bits[0]=WEIGHT_BASE-1;expect(openingWeightIndex(f[0])).toBe(-1);
  for(const x of [1,-1,0,-0,.5,-.5,NaN,Infinity,-Infinity])expect(openingWeightIndex(x)).toBe(-1);
});

it('retains the exact original shader source for all current car and garage material variants',()=>{
  const look=new CarLook({dirt:.3,rust:.8,crust:.2}),materials=[garageFloorMaterial(),garageCelMaterial({brush:.6,ink:true})];
  try {
    const sources=[GLSL_COMMON,...materials.map(m=>m.fragmentShader)];
    for(const name of ['paint','steel','rubber','glass','lining'] as const)for(const vmask of [false,true])sources.push(look.material(name,{ao:true,vpaint:false,vwear:true,vpart:true,vmask}).fragmentShader);
    for(const source of sources){
      const result=openingWeightShader(source,true);
      expect(openingWeightShader(source,false)).toBe(source);
      expect(originalOpeningWeightShader(result)).toBe(source);expect(openingWeightShader(result,true)).toBe(result);
      expect(result.split(ORIGINAL_WEIGHT_SCALAR)).toHaveLength(2);
      const edge=result.slice(result.indexOf('vec3 rtEdgeFF'),result.indexOf('// The share of the whole sky'));
      expect(edge).toContain('float x = dot(v1, v2);');expect(edge).toContain('float ts = rtOpeningWeight(x);');expect(edge).toContain('return cross(v1, v2) * ts;');
      expect(result.indexOf('uniform vec4 uShadowParams')).toBeLessThan(result.indexOf('RT_OPENING_WEIGHT_DECL'));
    }
    expect(openingWeightShader('future source',true)).toBe('future source');
    expect(()=>originalOpeningWeightShader(openingWeightShader(GLSL_COMMON,true).replace('0x3f700000u','0x3f000000u'))).toThrow();
  }finally{look.dispose();materials.forEach(m=>m.dispose());}
});

function fixture(initialTarget:THREE.WebGLRenderTarget|null=null){
  let target=initialTarget,face=2,mip=3,fail=false,supported=true;
  const listeners=new Map<string,Set<()=>void>>(),observed:{enabled:unknown;texture:unknown;upload:boolean}[]=[];
  const viewport=new THREE.Vector4(3,5,81,43),scissor=new THREE.Vector4(7,9,31,19);let scissorTest=true;
  const r={autoClear:true,xr:{enabled:true},extensions:{has:()=>supported},getRenderTarget:()=>target,getActiveCubeFace:()=>face,getActiveMipmapLevel:()=>mip,
    getViewport:(v:THREE.Vector4)=>v.copy(viewport),getScissor:(v:THREE.Vector4)=>v.copy(scissor),getScissorTest:()=>scissorTest,
    setViewport:(v:THREE.Vector4)=>viewport.copy(v),setScissor:(v:THREE.Vector4)=>scissor.copy(v),setScissorTest:(v:boolean)=>{scissorTest=v;},
    setRenderTarget:(v:THREE.WebGLRenderTarget|null,f=0,m=0)=>{target=v;face=f;mip=m;},
    domElement:{addEventListener:(n:string,fn:()=>void)=>{let s=listeners.get(n);if(!s)listeners.set(n,s=new Set());s.add(fn);},removeEventListener:(n:string,fn:()=>void)=>{listeners.get(n)?.delete(fn);}},
    renderBufferDirect:((_c,_s,_g,material)=>{
      if(fail)throw Error('native draw failed');
      const m=material as THREE.ShaderMaterial;
      if(m.uniforms?.uOpeningWeightEnabled)observed.push({enabled:m.uniforms.uOpeningWeightEnabled.value,texture:m.uniforms.tOpeningWeight.value,upload:m.uniformsNeedUpdate});
      m.uniformsNeedUpdate=false;
    }) as THREE.WebGLRenderer['renderBufferDirect'],
    render:(s:THREE.Scene,c:THREE.Camera)=>{for(const o of s.children){const m=o as THREE.Mesh;r.renderBufferDirect(c,s,m.geometry,m.material as THREE.Material,m,null as never);}},
  };
  const material=garageCelMaterial({});material.fragmentShader=openingWeightShader(material.fragmentShader,true);
  const ordinaryTexture=new THREE.DataTexture(new Uint8Array(4),1,1);
  material.uniforms.uOpeningWeightEnabled={value:0};material.uniforms.tOpeningWeight={value:ordinaryTexture};
  const mesh=new THREE.Mesh(new THREE.BoxGeometry(),material),scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera();
  return{r,material,ordinaryTexture,mesh,observed,viewport,scissor,
    install:()=>installOpeningWeightTable(r as unknown as THREE.WebGLRenderer),
    draw:()=>r.renderBufferDirect(camera,scene,mesh.geometry,material,mesh,null as never),
    emit:(name:string)=>listeners.get(name)?.forEach(fn=>fn()),
    setFail:(v:boolean)=>{fail=v;},unsupported:()=>{supported=false;},
    dispose:()=>{mesh.geometry.dispose();material.dispose();ordinaryTexture.dispose();}};
}

it('uploads enabled and disabled values for successive same-material draws and restores actual cloned owners',()=>{
  const f=fixture(),control=f.install(),originalGlobal=openingWeightUniforms.tOpeningWeight.value;
  try {
    expect(control.stats.ready).toBe(true);expect(control.stats.builds).toBe(1);control.prepare();expect(control.stats.builds).toBe(1);
    expect(f.r.getRenderTarget()).toBeNull();expect(f.r.getActiveCubeFace()).toBe(2);expect(f.r.getActiveMipmapLevel()).toBe(3);
    expect(f.viewport.toArray()).toEqual([3,5,81,43]);expect(f.scissor.toArray()).toEqual([7,9,31,19]);expect(f.r.getScissorTest()).toBe(true);expect(f.r.xr.enabled).toBe(true);
    f.draw();control.enabled=false;f.draw();control.enabled=true;f.draw();
    expect(f.observed.map(v=>v.enabled)).toEqual([1,0,1]);expect(f.observed.every(v=>v.upload)).toBe(true);
    expect(f.observed[0].texture).toBe(control.target.texture);expect(f.observed[1].texture).not.toBe(control.target.texture);
    expect(f.material.uniforms.uOpeningWeightEnabled.value).toBe(0);expect(f.material.uniforms.tOpeningWeight.value).toBe(f.ordinaryTexture);
    expect(openingWeightUniforms.uOpeningWeightEnabled.value).toBe(0);expect(openingWeightUniforms.tOpeningWeight.value).toBe(originalGlobal);
    f.setFail(true);expect(f.draw).toThrow('native draw failed');expect(f.material.uniforms.uOpeningWeightEnabled.value).toBe(0);expect(f.material.uniforms.tOpeningWeight.value).toBe(f.ordinaryTexture);
  }finally{control.dispose();f.dispose();}
});

it('isolates renderer contexts and rebuilds only at a safe frame boundary after restoration',()=>{
  const a=fixture(),b=fixture(),ca=a.install(),cb=b.install(),busy=new THREE.WebGLRenderTarget(3,3);
  try{
    a.draw();b.draw();expect(a.observed[0].texture).toBe(ca.target.texture);expect(b.observed[0].texture).toBe(cb.target.texture);expect(ca.target.texture).not.toBe(cb.target.texture);
    a.emit('webglcontextlost');expect(ca.stats.ready).toBe(false);a.draw();expect(a.observed.at(-1)?.enabled).toBe(0);
    a.emit('webglcontextrestored');a.r.setRenderTarget(busy);ca.prepare();expect(ca.stats.ready).toBe(false);expect(ca.stats.builds).toBe(1);
    a.r.setRenderTarget(null);ca.prepare();expect(ca.stats.ready).toBe(true);expect(ca.stats.builds).toBe(2);a.draw();expect(a.observed.at(-1)?.enabled).toBe(1);
    a.emit('webglcontextrestored');a.emit('webglcontextlost');ca.prepare();expect(ca.stats.ready).toBe(false);expect(ca.stats.builds).toBe(2);
  }finally{ca.dispose();cb.dispose();a.dispose();b.dispose();busy.dispose();}
});

it('fails open and preserves later wrappers during disposal',()=>{
  const f=fixture();f.unsupported();const control=f.install();
  try {expect(control.stats.ready).toBe(false);f.draw();expect(f.observed.at(-1)?.enabled).toBe(0);
    const inner=f.r.renderBufferDirect;let calls=0;const outer:typeof inner=(...args)=>{calls++;return inner(...args);};f.r.renderBufferDirect=outer;
    control.dispose();expect(f.r.renderBufferDirect).toBe(outer);f.draw();expect(calls).toBe(1);expect(f.observed.at(-1)?.enabled).toBe(0);
  }finally{f.dispose();}
});
