import * as THREE from 'three';
import {expect,it} from 'vitest';
import {CarLook} from '../../src/game/render/carMaterials';
import {PATTERN_LITERAL_ENABLED,certifiedPattern,carPatternLiteralShader,originalCarPatternShader,registerCarPatternLiteral,installCarPatternLiteral} from '../../src/game/render/carPatternLiteral';

it('certifies actual uploaded float integers and preserves every other shader byte',()=>{
  expect(PATTERN_LITERAL_ENABLED).toBe(false);
  const look=new CarLook({dirt:.5,rust:.2,crust:.3});
  try {for(const name of ['trim','rubber','rust','fabric','leather','wood','lining','lino'] as const){
    const m=look.material(name,{ao:true,vpaint:false,vwear:true,vpart:true,vmask:true});
    for(let i=0;i<8;i++){const s=carPatternLiteralShader(m.fragmentShader,i)!;expect(originalCarPatternShader(s)).toBe(m.fragmentShader);expect(s).toContain(`int pat = ${i};`);}
  }}finally{look.dispose();}
  for(const v of [undefined,null,'1',NaN,Infinity,-1,8,.5])expect(certifiedPattern(v)).toBeNull();
  expect(certifiedPattern(1+1e-10)).toBe(1);
  expect(carPatternLiteralShader('unknown',1)).toBeNull();
  expect(()=>originalCarPatternShader('/*RT_PATTERN_LITERAL:1*/ int pat = 2;')).toThrow();
});
function fixture(){
  const look=new CarLook(),source=look.material('lining'),target=new THREE.WebGLRenderTarget(2,2);
  const object=new THREE.Mesh(new THREE.BoxGeometry(),source),camera=new THREE.Camera(),scene=new THREE.Scene();
  let active:THREE.WebGLRenderTarget|null=target,fail=false;
  const calls:THREE.ShaderMaterial[]=[],upload:boolean[]=[];
  const r={getRenderTarget:()=>active,renderBufferDirect:((_c,_s,_g,m)=>{calls.push(m as THREE.ShaderMaterial);upload.push((m as THREE.ShaderMaterial).uniformsNeedUpdate);if(fail)throw Error('draw failed');(m as THREE.ShaderMaterial).uniformsNeedUpdate=false;}) as THREE.WebGLRenderer['renderBufferDirect']};
  expect(registerCarPatternLiteral(source)).toBe(true);
  const controller=installCarPatternLiteral(r as unknown as THREE.WebGLRenderer,target);
  return {look,source,object,r,calls,upload,controller,draw:()=>r.renderBufferDirect(camera,scene,object.geometry,source,object,null as never),setTarget:(v:THREE.WebGLRenderTarget|null)=>{active=v;},fail:()=>{fail=true;},dispose:()=>{controller.dispose();look.dispose();target.dispose();object.geometry.dispose();}};
}
it('uses sibling only inside the main draw slot with live uniforms, unchanged scene identity and original bypass',()=>{
  const f=fixture();try{const id=f.source.id;f.draw();const candidate=f.calls[0];
    expect(candidate).not.toBe(f.source);expect(f.object.material).toBe(f.source);expect(f.source.id).toBe(id);expect(candidate.uniforms).toBe(f.source.uniforms);expect(candidate.vertexShader).toBe(f.source.vertexShader);
    expect(originalCarPatternShader(candidate.fragmentShader)).toBe(f.source.fragmentShader);expect(candidate.defines).toEqual(f.source.defines);
    f.source.uniforms.uWear.value.set(.1,.2,.3,.4);f.source.uniformsNeedUpdate=true;f.draw();expect(f.upload.at(-1)).toBe(true);expect(f.source.uniformsNeedUpdate).toBe(false);
    f.draw();expect(f.upload.at(-1)).toBe(false);
    f.controller.enabled=false;f.draw();expect(f.calls.at(-1)).toBe(f.source);f.controller.enabled=true;
    f.setTarget(null);f.draw();expect(f.calls.at(-1)).toBe(f.source);
  }finally{f.dispose();}
});
it.each(['pattern','version','defines','defineprototype','extensions','fragment','vertex','side','callback','clipping','uniformgroup'])('falls back before draw for uncertified %s changes',kind=>{
  const f=fixture();try{
    if(kind==='pattern')f.source.uniforms.uPattern.value=2;
    if(kind==='version')f.source.needsUpdate=true;
    if(kind==='defines')f.source.defines.RT_MASK='';
    if(kind==='defineprototype')Object.setPrototypeOf(f.source.defines,{RT_MASK:''});
    if(kind==='extensions')f.source.extensions.multiDraw=true;
    if(kind==='fragment')f.source.fragmentShader+='\n';
    if(kind==='vertex')f.source.vertexShader+='\n';
    if(kind==='side')f.source.side=THREE.DoubleSide;
    if(kind==='callback')f.source.onBeforeCompile=()=>{};
    if(kind==='clipping')f.source.clippingPlanes=[new THREE.Plane()];
    if(kind==='uniformgroup')f.source.uniformsGroups.push(new THREE.UniformsGroup());
    f.draw();expect(f.calls.at(-1)).toBe(f.source);expect(f.controller.stats.fallbacks).toBe(1);
  }finally{f.dispose();}
});
it('preserves original uniform refresh on native failure and releases candidate on source disposal',()=>{
  const f=fixture();try{f.draw();const c=f.calls[0];let disposed=0;c.addEventListener('dispose',()=>disposed++);f.fail();f.source.uniformsNeedUpdate=true;expect(f.draw).toThrow('draw failed');expect(f.source.uniformsNeedUpdate).toBe(true);expect(f.object.material).toBe(f.source);f.source.dispose();expect(disposed).toBe(1);
  }finally{f.dispose();}
});
