import * as THREE from 'three';

export const OPENING_WEIGHT_ENABLED = typeof location !== 'undefined' && new URLSearchParams(location.search).get('openingweights') === '1';
export const WEIGHT_BASE = 0x3f700000;
export const WEIGHT_COUNT = 1024 * 1024;
const fallback = new THREE.DataTexture(new Float32Array(4),1,1,THREE.RGBAFormat,THREE.FloatType);
fallback.needsUpdate = true;
export const openingWeightUniforms = { uOpeningWeightEnabled: {value:0}, tOpeningWeight: {value:fallback as THREE.Texture} };
export const ORIGINAL_WEIGHT_SCALAR = `  float y = abs(x);
  float a = 0.8543985 + (0.4965155 + 0.0145206 * y) * y;
  float b = 3.4175940 + (4.1616724 + y) * y;
  float v = a / b;
  float ts = x > 0.0 ? v : 0.5 * inversesqrt(max(1.0 - x * x, 1e-7)) - v;`;
const originalFunction = `float rtOriginalOpeningWeight(float x) {
${ORIGINAL_WEIGHT_SCALAR}
  return ts;
}
`;
export const OPENING_WEIGHT_TABLE_FRAGMENT = `${originalFunction}
void main() {
  uint index = uint(gl_FragCoord.y) * 1024u + uint(gl_FragCoord.x);
  float x = uintBitsToFloat(0x3f700000u + index);
  gl_FragColor = vec4(rtOriginalOpeningWeight(x), rtOriginalOpeningWeight(-x), 0.0, 1.0);
}`;
const DECL = `
/*RT_OPENING_WEIGHT_DECL*/
uniform float uOpeningWeightEnabled;
uniform highp sampler2D tOpeningWeight;
${originalFunction}
float rtOpeningWeight(float x) {
  uint bits = floatBitsToUint(abs(x));
  if (uOpeningWeightEnabled > 0.5 && bits >= 0x3f700000u && bits < 0x3f800000u) {
    uint index = bits - 0x3f700000u;
    vec2 weights = texelFetch(tOpeningWeight, ivec2(int(index & 1023u), int(index >> 10u)), 0).rg;
    return x > 0.0 ? weights.r : weights.g;
  }
  return rtOriginalOpeningWeight(x);
}
/*RT_OPENING_WEIGHT_END*/
`;
const EDGE='vec3 rtEdgeFF(vec3 v1, vec3 v2) {';
const CALL='  /*RT_OPENING_WEIGHT_CALL*/ float ts = rtOpeningWeight(x);';
export function openingWeightShader(shader:string, enabled=OPENING_WEIGHT_ENABLED):string {
  if(!enabled||shader.includes('RT_OPENING_WEIGHT_DECL'))return shader;
  if(shader.split(EDGE).length!==2||shader.split(ORIGINAL_WEIGHT_SCALAR).length!==2)return shader;
  return shader.replace(ORIGINAL_WEIGHT_SCALAR,CALL).replace(EDGE,DECL+EDGE);
}
export function originalOpeningWeightShader(shader:string):string {
  if(!shader.includes('RT_OPENING_WEIGHT_DECL'))return shader;
  if(!shader.includes(DECL)||!shader.includes(CALL))throw Error('Unknown opening weight shader');
  return shader.replace(DECL,'').replace(CALL,ORIGINAL_WEIGHT_SCALAR);
}
export function openingWeightIndex(x:number):number {
  const f=new Float32Array([Math.abs(x)]),bits=new Uint32Array(f.buffer)[0];
  return bits>=WEIGHT_BASE&&bits<WEIGHT_BASE+WEIGHT_COUNT ? bits-WEIGHT_BASE : -1;
}

export interface OpeningWeightController { enabled:boolean; readonly target:THREE.WebGLRenderTarget; readonly stats:{builds:number;draws:number;submitMs:number;ready:boolean;reason:string}; prepare():void; dispose():void; }
const controllers=new WeakMap<THREE.WebGLRenderer,OpeningWeightController>();
export const openingWeightController=(renderer:THREE.WebGLRenderer):OpeningWeightController|undefined=>controllers.get(renderer);

/** Each main-context draw temporarily owns its own table; other contexts see a valid fallback texture. */
export function installOpeningWeightTable(renderer:THREE.WebGLRenderer):OpeningWeightController {
  const existing=controllers.get(renderer);if(existing)return existing;
  const target=new THREE.WebGLRenderTarget(1024,1024,{format:THREE.RGFormat,type:THREE.FloatType,depthBuffer:false,stencilBuffer:false,minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter,generateMipmaps:false,colorSpace:THREE.NoColorSpace});
  const material=new THREE.ShaderMaterial({vertexShader:'void main(){ gl_Position=vec4(position.xy,0.0,1.0); }',fragmentShader:OPENING_WEIGHT_TABLE_FRAGMENT,depthTest:false,depthWrite:false,blending:THREE.NoBlending,toneMapped:false});
  const geometry=new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute([-1,-1,0,3,-1,0,-1,3,0],3));
  const scene=new THREE.Scene(),camera=new THREE.OrthographicCamera(-1,1,1,-1,0,1),mesh=new THREE.Mesh(geometry,material);mesh.frustumCulled=false;scene.add(mesh);
  const original=renderer.renderBufferDirect;
  const stats={builds:0,draws:0,submitMs:0,ready:false,reason:''};
  const control:OpeningWeightController={enabled:true,target,stats,prepare:()=>{if(control.enabled&&rebuild&&!renderer.getRenderTarget()){rebuild=false;build();}},dispose:()=>{if(renderer.renderBufferDirect===wrapped)renderer.renderBufferDirect=original;renderer.domElement.removeEventListener('webglcontextlost',lost);renderer.domElement.removeEventListener('webglcontextrestored',restored);control.enabled=false;stats.ready=false;rebuild=false;target.dispose();geometry.dispose();material.dispose();scene.clear();controllers.delete(renderer);}};
  const build=()=>{
    stats.ready=false;
    if(!renderer.extensions.has('EXT_color_buffer_float')){stats.reason='float color target unsupported';return;}
    const saved=renderer.getRenderTarget(),face=renderer.getActiveCubeFace(),mip=renderer.getActiveMipmapLevel(),clear=renderer.autoClear,xr=renderer.xr.enabled;
    const viewport=renderer.getViewport(new THREE.Vector4()), scissor=renderer.getScissor(new THREE.Vector4()), scissorTest=renderer.getScissorTest();
    const start=performance.now();
    try {renderer.autoClear=false;renderer.xr.enabled=false;renderer.setRenderTarget(target);renderer.render(scene,camera);stats.ready=true;stats.builds++;stats.reason='';}
    catch(error){stats.reason=String(error);}
    finally{renderer.autoClear=clear;renderer.xr.enabled=xr;renderer.setViewport(viewport);renderer.setScissor(scissor);renderer.setScissorTest(scissorTest);renderer.setRenderTarget(saved,face,mip);stats.submitMs+=performance.now()-start;}
  };
  const lost=()=>{stats.ready=false;rebuild=false;stats.reason='context lost';};
  // Rebuild before the next full frame, never inside an already-active scene render.
  let rebuild=true;const restored=()=>{rebuild=true;};
  const wrapped:THREE.WebGLRenderer['renderBufferDirect']=function(...args){
    const mat=args[3] as THREE.ShaderMaterial;
    if(!mat.uniforms?.uOpeningWeightEnabled||!mat.uniforms?.tOpeningWeight||!mat.fragmentShader?.includes('RT_OPENING_WEIGHT_DECL'))return original.apply(renderer,args);
    const eu=mat.uniforms.uOpeningWeightEnabled,tu=mat.uniforms.tOpeningWeight;
    const enabled=eu.value,texture=tu.value,upload=mat.uniformsNeedUpdate;
    try {eu.value=control.enabled&&stats.ready?1:0;tu.value=eu.value?target.texture:fallback;mat.uniformsNeedUpdate=true;if(eu.value)stats.draws++;return original.apply(renderer,args);}
    finally{eu.value=enabled;tu.value=texture;mat.uniformsNeedUpdate=upload;}
  };
  control.prepare();renderer.renderBufferDirect=wrapped;renderer.domElement.addEventListener('webglcontextlost',lost);renderer.domElement.addEventListener('webglcontextrestored',restored);controllers.set(renderer,control);return control;
}
