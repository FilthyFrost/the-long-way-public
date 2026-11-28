import {describe,expect,it} from 'vitest';
import * as THREE from 'three';
import {PostOverwrite} from '../../src/game/render/postOverwrite';

function fixture(fragment='void main(){gl_FragColor=vec4(1.0);}',beforeCertificate?:(material:THREE.ShaderMaterial)=>void) {
  const scene=new THREE.Scene(),camera=new THREE.Camera();
  const geometry=new THREE.BufferGeometry().setAttribute('position',new THREE.BufferAttribute(new Float32Array([-1,-1,0,3,-1,0,-1,3,0]),3));
  const material=new THREE.ShaderMaterial({vertexShader:'varying vec2 vUv; void main(){vUv=position.xy*0.5+0.5;gl_Position=vec4(position.xy,0.0,1.0);}',fragmentShader:fragment,depthTest:false,depthWrite:false,blending:THREE.NoBlending});
  const quad=new THREE.Mesh(geometry,material);quad.frustumCulled=false;scene.add(quad);
  const target=new THREE.WebGLRenderTarget(32,24,{depthBuffer:false,stencilBuffer:false,generateMipmaps:false});
  const calls:Array<{auto:boolean;scene:THREE.Scene;camera:THREE.Camera}>=[];let fail=false;
  const renderer={autoClear:true,xr:{enabled:false},clippingPlanes:[],localClippingEnabled:false,
    getRenderTarget:()=>target,getActiveMipmapLevel:()=>0,getActiveCubeFace:()=>0,getCurrentViewport:(v:THREE.Vector4)=>v.copy(target.viewport),
    render:(s:THREE.Scene,c:THREE.Camera)=>{calls.push({auto:renderer.autoClear,scene:s,camera:c});if(fail)throw new Error('expected-render-failure');},
  } as unknown as THREE.WebGLRenderer;
  beforeCertificate?.(material);
  const helper=new PostOverwrite(scene,camera,quad,[material]);
  const draw=()=>helper.render(renderer,material,target,true);
  return{scene,camera,geometry,material,quad,target,calls,renderer,helper,draw,setFail:()=>{fail=true;}};
}
describe('Frame full-overwrite clears stay scoped to certified private passes',()=>{
  it('certifies all four real Frame producers, including the final dither shader',async()=>{
    const {Frame}=await import('../../src/game/render/frame');
    const f=fixture();
    const frame=new Frame(f.renderer,{samples:4,paint:1,smaa:false,reversed:true}) as unknown as {
      scene:THREE.Scene;camera:THREE.Camera;quad:THREE.Mesh;
      bloomFirst:THREE.ShaderMaterial;bloomDown:THREE.ShaderMaterial;bloomUp:THREE.ShaderMaterial;finalMat:THREE.ShaderMaterial;
    };
    const materials=[frame.bloomFirst,frame.bloomDown,frame.bloomUp,frame.finalMat];
    const sources=materials.map(m=>[m.vertexShader,m.fragmentShader]);
    const helper=new PostOverwrite(frame.scene,frame.camera,frame.quad,materials);helper.begin();
    for(const material of materials){frame.quad.material=material;helper.render(f.renderer,material,f.target,true);}
    expect(f.calls.map(x=>x.auto)).toEqual([false,false,false,false]);
    expect(helper.stats.skipped).toBe(4);expect(materials.map(m=>[m.vertexShader,m.fragmentShader])).toEqual(sources);
  });
  it('preserves render call identity and restores automatic clear after success and exception',()=>{
    const f=fixture();f.helper.begin();f.draw();expect(f.calls).toEqual([{auto:false,scene:f.scene,camera:f.camera}]);expect(f.renderer.autoClear).toBe(true);
    f.setFail();expect(f.draw).toThrow('expected-render-failure');expect(f.renderer.autoClear).toBe(true);expect(f.helper.stats.skipped).toBe(1);
  });
  it('cannot elide before its frame certificate, when disabled, or on the canvas/unowned target',()=>{
    const f=fixture();f.draw();f.helper.begin();f.helper.enabled=false;f.draw();f.helper.enabled=true;
    f.helper.render(f.renderer,f.material,null,false);f.helper.render(f.renderer,f.material,f.target,false);expect(f.calls.map(x=>x.auto)).toEqual([true,true,true,true]);
  });
  it('retains a caller disabled automatic clear without changing it',()=>{const f=fixture();f.helper.begin();f.renderer.autoClear=false;f.draw();expect(f.calls[0].auto).toBe(false);expect(f.renderer.autoClear).toBe(false);expect(f.helper.stats.skipped).toBe(0);});
  it('allows ordinary uniform updates and target resize with original full viewport',()=>{const f=fixture();f.helper.begin();f.material.uniforms.time={value:5};f.target.setSize(64,32);f.draw();expect(f.calls[0].auto).toBe(false);});
  it.each([
    ['source', (f:ReturnType<typeof fixture>)=>{f.material.fragmentShader+='\n// changed';}],
    ['defines',f=>{f.material.defines.NEW_DEFINE=1;}],
    ['callback',f=>{f.material.onBeforeRender=()=>{};}],
    ['transparent',f=>{f.material.transparent=true;}],
    ['blend',f=>{f.material.blending=THREE.NormalBlending;}],
    ['color mask',f=>{f.material.colorWrite=false;}],
    ['depth',f=>{f.material.depthTest=true;}],
    ['discard alpha',f=>{f.material.alphaTest=0.5;}],
    ['wireframe',f=>{f.material.wireframe=true;}],
    ['visibility',f=>{f.quad.visible=false;}],
    ['scene callback',f=>{f.scene.onBeforeRender=()=>{};}],
    ['override',f=>{f.scene.overrideMaterial=f.material;}],
    ['extra object',f=>{f.scene.add(new THREE.Object3D());}],
    ['draw range',f=>{f.geometry.setDrawRange(0,2);}],
    ['index',f=>{f.geometry.setIndex([0,1,2]);}],
    ['upload version',f=>{f.geometry.getAttribute('position').needsUpdate=true;}],
    ['scissor',f=>{f.target.scissorTest=true;}],
    ['viewport',f=>{f.target.viewport.z=16;}],
    ['MSAA',f=>{f.target.samples=4;}],
    ['depth target',f=>{f.target.depthBuffer=true;}],
    ['feedback',f=>{f.material.uniforms.input={value:f.target.texture};}],
    ['XR',f=>{f.renderer.xr.enabled=true;}],
  ] as Array<[string,(f:ReturnType<typeof fixture>)=>void]>)('falls back on %s mutation',(_name,change)=>{const f=fixture();f.helper.begin();change(f);f.draw();expect(f.calls[0].auto).toBe(true);});
  it('catches unversioned geometry edits and matrix/pose mutations at the next chain entry',()=>{
    const mutations:Array<(f:ReturnType<typeof fixture>)=>void>=[f=>{f.geometry.getAttribute('position').array[0]=0;},f=>{f.camera.projectionMatrix.elements[0]=2;},f=>{f.quad.position.x=1;}];
    for(const mutate of mutations){const f=fixture();mutate(f);f.helper.begin();f.draw();expect(f.calls[0].auto).toBe(true);}
  });
  it('rejects initial discard shader such as SMAA edge detection',()=>{const f=fixture('void main(){discard;}');f.helper.begin();f.draw();expect(f.calls[0].auto).toBe(true);});
  it('accepts the final pass fragment-coordinate dither without changing its shader',()=>{
    const fragment='void main(){gl_FragColor=vec4(fract(gl_FragCoord.x));}';
    const f=fixture(fragment);f.helper.begin();f.draw();expect(f.calls[0].auto).toBe(false);expect(f.material.fragmentShader).toBe(fragment);
  });
  it.each([
    ['defines',(m:THREE.ShaderMaterial)=>{m.defines.coverage='discard';}],
    ['GLSL3',(m:THREE.ShaderMaterial)=>{m.glslVersion=THREE.GLSL3;}],
    ['extension',(m:THREE.ShaderMaterial)=>{m.extensions.multiDraw=true;}],
    ['compiler callback',(m:THREE.ShaderMaterial)=>{m.onBeforeCompile=()=>{};}],
  ] as Array<[string,(m:THREE.ShaderMaterial)=>void]>)('rejects initially noncanonical %s before taking a source certificate',(_name,change)=>{
    const f=fixture(undefined,change);f.helper.begin();f.draw();expect(f.calls[0].auto).toBe(true);
  });
  it('rejects changed extension keys even if both keys have undefined values',()=>{
    const f=fixture(undefined,m=>{(m.extensions as Record<string,unknown>).original=undefined;});
    f.helper.begin();
    const extensions=f.material.extensions as Record<string,unknown>;delete extensions.original;extensions.replacement=undefined;
    f.draw();expect(f.calls[0].auto).toBe(true);
  });
});
