import * as THREE from 'three';
import { expect, it, vi, afterEach } from 'vitest';
import { ShadowBounds, shadowBoundsPlan, shadowBoundsControl, shadowBoundsUniforms, SHADOW_BOUNDS_ENABLED, garageBoundsShader, originalGarageBoundsShader } from '../../src/game/render/shadowBounds';
import { garageCelMaterial, garageFloorMaterial } from '../../src/game/modcar/garageLook';

afterEach(() => { shadowBoundsControl.enabled = false; shadowBoundsUniforms.uGarageBoundsEnabled.value = 0; });

it('keeps all original garage lighting and filter text, reversibly, with default off', () => {
  expect(SHADOW_BOUNDS_ENABLED).toBe(false);
  const materials = [garageFloorMaterial(), garageCelMaterial({brush:.6}), garageCelMaterial({ink:true, spec:.9, double:true})];
  try { for (const m of materials) {
    const original = m.fragmentShader, candidate = garageBoundsShader(original, true);
    expect(garageBoundsShader(original, false)).toBe(original);
    expect(candidate).toContain('RT_SHADOW_BOUNDS_BRANCH');
    expect(candidate.indexOf('uniform vec4 uShadowParams')).toBeLessThan(candidate.indexOf('float garageUniformShadow'));
    expect(originalGarageBoundsShader(candidate)).toBe(original);
    expect(garageBoundsShader(candidate, true)).toBe(candidate);
    const begin=original.indexOf('    float s = garageSoft('), end=original.indexOf('  vec3 garageSeen(');
    expect(candidate).toContain(original.slice(begin,end));
    expect(m.fragmentShader).toBe(original);
  } } finally { materials.forEach(m=>m.dispose()); }
});

it('rejects unrecognized shader sources atomically', () => {
  const m=garageFloorMaterial();
  try {
    const changed=m.fragmentShader.replace('float garageSun(', 'float futureSun(');
    expect(garageBoundsShader(changed,true)).toBe(changed);
    const candidate=garageBoundsShader(m.fragmentShader,true);
    expect(()=>originalGarageBoundsShader(candidate.replace('0.095001','0.09'))).toThrow();
  } finally {m.dispose();}
});

it('partitions every source texel into exact whole blocks at supported quality sizes', () => {
  for(const size of [64,128,512,1024,2048,4096]) {
    const plan=shadowBoundsPlan(size)!;
    for(const chain of plan) {let previous=size;for(const side of chain){expect(side*4).toBe(previous);previous=side;}}
    expect(plan[0].at(-1)!*64).toBe(size);expect(plan[1].at(-1)!*16).toBe(size);
  }
  for(const size of [0,32,63,65,2047,NaN,Infinity])expect(shadowBoundsPlan(size)).toBeNull();
});

function fixture() {
  const bounds=new ShadowBounds(), near=new THREE.DepthTexture(2048,2048), far=new THREE.DepthTexture(2048,2048);
  const original=new THREE.WebGLRenderTarget(5,5); let target:THREE.WebGLRenderTarget|null=original;
  let fail=false, supported=true;
  const calls:{input:THREE.Texture;first:number;side:number;type:number;format:number}[]=[];
  const r={autoClear:true,extensions:{has:()=>supported},getRenderTarget:()=>target,getActiveCubeFace:()=>2,getActiveMipmapLevel:()=>3,
    setRenderTarget:vi.fn((next:THREE.WebGLRenderTarget|null)=>{target=next;}),
    render:(scene:THREE.Scene)=>{
      const material=(scene.children[0] as THREE.Mesh).material as THREE.ShaderMaterial;
      if(fail)throw Error('context lost');
      calls.push({input:material.uniforms.tInput.value,first:material.uniforms.uFirst.value,side:target!.width,type:target!.texture.type,format:target!.texture.format});
    },
  };
  return{bounds,near,far,original,r,calls,draw:(size=2048)=>bounds.render(r as unknown as THREE.WebGLRenderer,near,far,size),
    fail:()=>{fail=true;},unsupported:()=>{supported=false;},dispose:()=>{bounds.dispose();near.dispose();far.dispose();original.dispose();}};
}

it('reduces both live shadow maps before publishing and restores the caller target/clear state', () => {
  const f=fixture();shadowBoundsControl.enabled=true;
  try {f.draw();
    expect(f.calls.map(c=>c.side)).toEqual([512,128,32,512,128]);
    expect(f.calls.map(c=>c.first)).toEqual([1,0,0,1,0]);
    expect(f.calls[0].input).toBe(f.near);expect(f.calls[3].input).toBe(f.far);
    expect(f.calls.every(c=>c.type===THREE.FloatType&&c.format===THREE.RGFormat)).toBe(true);
    expect(f.r.setRenderTarget).toHaveBeenLastCalledWith(f.original,2,3);expect(f.r.autoClear).toBe(true);
    expect(shadowBoundsUniforms.uGarageBoundsEnabled.value).toBe(1);
    expect(f.bounds.stats).toEqual({frames:1,passes:5,size:2048});
    f.fail();expect(()=>f.draw()).toThrow('context lost');
    expect(shadowBoundsUniforms.uGarageBoundsEnabled.value).toBe(0);
    expect(f.r.setRenderTarget).toHaveBeenLastCalledWith(f.original,2,3);expect(f.r.autoClear).toBe(true);
  }finally{f.dispose();}
});

it('never reuses stale intervals when disabled, unsupported, or using an unsupported source size', () => {
  const f=fixture();shadowBoundsControl.enabled=true;
  try {f.draw();f.draw(2047);expect(shadowBoundsUniforms.uGarageBoundsEnabled.value).toBe(0);
    expect(f.calls).toHaveLength(5);shadowBoundsControl.enabled=false;f.draw();expect(f.calls).toHaveLength(5);
    shadowBoundsControl.enabled=true;f.unsupported();f.draw();expect(f.calls).toHaveLength(5);
  } finally {f.dispose();}
  expect(shadowBoundsUniforms.uGarageBounds0.value).toBeNull();expect(shadowBoundsUniforms.uGarageBounds1.value).toBeNull();
});
