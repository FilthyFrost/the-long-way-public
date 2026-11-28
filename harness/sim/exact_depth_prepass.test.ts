import * as THREE from 'three';
import {expect,it} from 'vitest';
import {ExactDepthPrepass,DEPTH_PREPASS_ENABLED,DEPTH_CARS_ENABLED} from '../../src/game/render/exactDepthPrepass';
import {surfaceMaterial} from '../../src/game/render/materials';
import {garageCelMaterial,garageFloorMaterial} from '../../src/game/modcar/garageLook';
import {CarLook} from '../../src/game/render/carMaterials';
function fixture(){
 const pass=new ExactDepthPrepass(),source=new THREE.Scene(),camera=new THREE.Camera(),target=new THREE.WebGLRenderTarget(8,8,{samples:4,depthBuffer:true});
 const material=garageCelMaterial({brush:.6}),geometry=new THREE.BoxGeometry(),mesh=new THREE.Mesh(geometry,material);source.add(mesh);
 const calls:{scene:THREE.Scene;clear:boolean;target:THREE.WebGLRenderTarget|null;meshes:THREE.Mesh[]}[]=[];let active:THREE.WebGLRenderTarget|null=target,fail=false;
 const r={autoClear:true,capabilities:{reversedDepthBuffer:true},xr:{enabled:false},clippingPlanes:[],info:{render:{calls:0,triangles:0}},getRenderTarget:()=>active,render:(scene:THREE.Scene)=>{
  const meshes:THREE.Mesh[]=[];scene.traverseVisible(o=>{if((o as THREE.Mesh).isMesh)meshes.push(o as THREE.Mesh);});calls.push({scene,clear:r.autoClear,target:active,meshes});if(fail)throw Error('native render failed');r.info.render.calls+=meshes.length;r.info.render.triangles+=meshes.length*12;
 }};
 return{pass,source,camera,target,material,geometry,mesh,r,calls,draw:()=>pass.renderMain(r as unknown as THREE.WebGLRenderer,source,camera,target),setTarget:(v:THREE.WebGLRenderTarget|null)=>{active=v;},fail:()=>{fail=true;},dispose:()=>{pass.dispose();material.dispose();geometry.dispose();target.dispose();}};
}
it('keeps both options off and certifies actual known factories',()=>{
 expect(DEPTH_PREPASS_ENABLED).toBe(false);expect(DEPTH_CARS_ENABLED).toBe(false);const p=new ExactDepthPrepass(),g=new THREE.BoxGeometry(),ms=[surfaceMaterial(),garageCelMaterial({double:true,ink:true}),garageFloorMaterial()];
 try{for(const m of ms)expect(p.accepts(new THREE.Mesh(g,m))).toBe(true);ms[0].defines.RT_SWAY='';expect(p.accepts(new THREE.Mesh(g,ms[0]))).toBe(false);delete ms[0].defines.RT_SWAY;ms[0].fragmentShader+=' ';expect(p.accepts(new THREE.Mesh(g,ms[0]))).toBe(false);}finally{p.dispose();g.dispose();ms.forEach(m=>m.dispose());}
});
it.each(['transparent','customBlend','alphaTest','alphaHash','alphaCoverage','depthWrite','stencil','clipping','wireframe','callback','materialCallback','compile','define','extension','morph','instanced'])('falls back for uncertified %s',kind=>{
 const f=fixture();try{
  if(kind==='transparent')f.material.transparent=true;if(kind==='customBlend')f.material.blending=THREE.CustomBlending;
  if(kind==='alphaTest')f.material.alphaTest=.1;if(kind==='alphaHash')f.material.alphaHash=true;if(kind==='alphaCoverage')f.material.alphaToCoverage=true;
  if(kind==='depthWrite')f.material.depthWrite=false;if(kind==='stencil')f.material.stencilWrite=true;if(kind==='clipping')f.material.clippingPlanes=[new THREE.Plane()];if(kind==='wireframe')f.material.wireframe=true;
  if(kind==='callback')f.mesh.onBeforeRender=()=>{};if(kind==='materialCallback')f.material.onBeforeRender=()=>{};if(kind==='compile')f.material.onBeforeCompile=()=>{};
  if(kind==='define')f.material.defines.UNKNOWN='';if(kind==='extension')f.material.extensions.multiDraw=true;
  if(kind==='morph')f.geometry.morphAttributes.position=[f.geometry.getAttribute('position') as THREE.BufferAttribute];
  if(kind==='instanced'){f.source.remove(f.mesh);f.source.add(new THREE.InstancedMesh(f.geometry,f.material,1));}
  f.draw();expect(f.calls).toHaveLength(1);expect(f.calls[0].scene).toBe(f.source);expect(f.calls[0].clear).toBe(true);
 }finally{f.dispose();}
});
it('preserves original vertex, uniforms, geometry and updated transforms on the same MSAA target',()=>{
 const f=fixture();try{f.mesh.position.set(1,2,3);f.draw();expect(f.calls).toHaveLength(2);const proxy=f.calls[0].meshes[0],m=proxy.material as THREE.ShaderMaterial;
  expect(proxy.geometry).toBe(f.geometry);expect(proxy.matrixWorld.elements.slice(12,15)).toEqual([1,2,3]);expect(m.vertexShader).toBe(f.material.vertexShader);expect(m.uniforms).toBe(f.material.uniforms);expect(m.defines).toEqual(f.material.defines);expect(m.colorWrite).toBe(false);expect(m.fragmentShader).toBe('void main() { gl_FragColor = vec4(0.0); }');
  expect(f.calls[1].scene).toBe(f.source);expect(f.mesh.material).toBe(f.material);expect(f.calls.every(c=>!c.clear&&c.target===f.target)).toBe(true);expect(f.target.samples).toBe(4);expect(f.r.autoClear).toBe(true);expect(f.pass.stats.calls).toBe(1);expect(f.pass.stats.triangles).toBe(12);
  f.pass.enabled=false;f.draw();expect(f.calls.at(-1)?.clear).toBe(true);
 }finally{f.dispose();}
});
it('rejects unversioned state mutation and refreshes live uniform owners without consuming original flags',()=>{
 const f=fixture();try{f.draw();f.calls.length=0;f.material.side=THREE.BackSide;f.draw();expect(f.calls).toHaveLength(1);expect(f.pass.stats.mutationFallbacks).toBe(1);f.material.needsUpdate=true;f.calls.length=0;f.draw();expect(f.calls).toHaveLength(2);expect((f.calls[0].meshes[0].material as THREE.Material).side).toBe(THREE.BackSide);
  f.material.defines.RT_INK='';f.calls.length=0;f.draw();expect(f.calls).toHaveLength(1);delete f.material.defines.RT_INK;f.material.uniforms={...f.material.uniforms,uSpec:{value:.7}};f.material.uniformsNeedUpdate=true;f.calls.length=0;f.draw();expect((f.calls[0].meshes[0].material as THREE.ShaderMaterial).uniforms).toBe(f.material.uniforms);expect(f.material.uniformsNeedUpdate).toBe(true);
 }finally{f.dispose();}
});
it('bypasses unknown targets and log depth and restores autoClear on native failure',()=>{
 const f=fixture();try{f.setTarget(null);f.draw();expect(f.calls).toHaveLength(1);f.setTarget(f.target);f.r.capabilities.reversedDepthBuffer=false;f.draw();expect(f.calls).toHaveLength(2);f.r.capabilities.reversedDepthBuffer=true;f.source.onBeforeRender=()=>{};f.draw();expect(f.calls).toHaveLength(3);f.source.onBeforeRender=THREE.Scene.prototype.onBeforeRender;f.fail();expect(f.draw).toThrow('native render failed');expect(f.r.autoClear).toBe(true);expect(f.mesh.material).toBe(f.material);}finally{f.dispose();}
});
it('releases owned depth materials on source disposal without disposing shared geometry',()=>{
 const f=fixture();try{f.draw();let depthDisposed=0,geometryDisposed=0;const d=f.calls[0].meshes[0].material as THREE.Material;d.addEventListener('dispose',()=>depthDisposed++);f.geometry.addEventListener('dispose',()=>geometryDisposed++);f.source.remove(f.mesh);f.material.dispose();expect(depthDisposed).toBe(1);expect(f.pass.stats.materials).toBe(0);f.calls.length=0;f.draw();expect(f.calls).toHaveLength(1);f.pass.dispose();expect(geometryDisposed).toBe(0);expect(depthDisposed).toBe(1);}finally{f.dispose();}
});
it('separately gates cars and rejects glass, crust, measurement and see-through',()=>{
 const a=new ExactDepthPrepass(),b=new ExactDepthPrepass(true),look=new CarLook(),g=new THREE.BoxGeometry();try{
  for(const name of ['paint','chrome','lining','gauge','emit'] as const){const m=look.material(name),o=new THREE.Mesh(g,m);expect(a.accepts(o)).toBe(false);expect(b.accepts(o)).toBe(true);}
  expect(b.accepts(new THREE.Mesh(g,look.material('glass')))).toBe(false);const m=look.material('paint');m.defines.RT_CRUSTCUT='';expect(b.accepts(new THREE.Mesh(g,m))).toBe(false);delete m.defines.RT_CRUSTCUT;m.defines.RT_MEASURE='';expect(b.accepts(new THREE.Mesh(g,m))).toBe(false);delete m.defines.RT_MEASURE;m.uniforms.uSeeThrough.value.x=.4;expect(b.accepts(new THREE.Mesh(g,m))).toBe(false);m.uniforms.uSeeThrough.value.x=0;b.carsEnabled=false;expect(b.accepts(new THREE.Mesh(g,m))).toBe(false);
 }finally{a.dispose();b.dispose();look.dispose();g.dispose();}
});
it('calls optional sky mask only synchronously after a successful nonempty exact prepass',()=>{
 const f=fixture();let scopes=0;const mask={renderMain:(scene:THREE.Scene,camera:THREE.Camera)=>{scopes++;expect(f.calls.at(-1)?.scene).not.toBe(f.source);expect(f.pass.stats.calls).toBeGreaterThan(0);f.r.render(scene);expect(camera).toBe(f.camera);}};
 try{f.pass.renderMain(f.r as unknown as THREE.WebGLRenderer,f.source,f.camera,f.target,mask);expect(scopes).toBe(1);f.pass.enabled=false;f.pass.renderMain(f.r as unknown as THREE.WebGLRenderer,f.source,f.camera,f.target,mask);expect(scopes).toBe(1);f.pass.enabled=true;f.source.remove(f.mesh);f.pass.renderMain(f.r as unknown as THREE.WebGLRenderer,f.source,f.camera,f.target,mask);expect(scopes).toBe(1);f.source.add(f.mesh);f.fail();expect(()=>f.pass.renderMain(f.r as unknown as THREE.WebGLRenderer,f.source,f.camera,f.target,mask)).toThrow();expect(scopes).toBe(1);}finally{f.dispose();}
});
