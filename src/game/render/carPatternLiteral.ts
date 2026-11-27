import * as THREE from 'three';

export const PATTERN_LITERAL_ENABLED = typeof location !== 'undefined' && new URLSearchParams(location.search).get('patternliteral') === '1';
const ORIGINAL = 'int pat = int(uPattern + 0.5);';
export function certifiedPattern(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const f = Math.fround(value);
  return Number.isInteger(f) && f >= 0 && f <= 7 ? f : null;
}
export function carPatternLiteralShader(source: string, pattern: number): string | null {
  if (certifiedPattern(pattern) !== pattern || source.includes('RT_PATTERN_LITERAL') || source.split(ORIGINAL).length !== 2) return null;
  return source.replace(ORIGINAL, `/*RT_PATTERN_LITERAL:${pattern}*/ int pat = ${pattern};`);
}
export function originalCarPatternShader(source: string): string {
  if (!source.includes('RT_PATTERN_LITERAL')) return source;
  const tokens = Array.from({length:8},(_,i)=>`/*RT_PATTERN_LITERAL:${i}*/ int pat = ${i};`).filter(t=>source.includes(t));
  if (source.split('RT_PATTERN_LITERAL').length !== 2 || tokens.length !== 1) throw Error('Unknown literal pattern source');
  return source.replace(tokens[0], ORIGINAL);
}

const entries = new WeakMap<THREE.Material, Entry>();
const STATE = ['version','vertexShader','fragmentShader','blending','side','vertexColors','opacity','transparent','alphaHash','blendSrc','blendDst','blendEquation','blendSrcAlpha','blendDstAlpha','blendEquationAlpha','blendAlpha','depthFunc','depthTest','depthWrite','stencilWriteMask','stencilFunc','stencilRef','stencilFuncMask','stencilFail','stencilZFail','stencilZPass','stencilWrite','clippingPlanes','clipIntersection','clipShadows','shadowSide','colorWrite','precision','polygonOffset','polygonOffsetFactor','polygonOffsetUnits','dithering','alphaToCoverage','premultipliedAlpha','forceSinglePass','allowOverride','visible','toneMapped','alphaTest','wireframe','wireframeLinewidth','fog','lights','clipping','glslVersion','index0AttributeName','onBeforeCompile','customProgramCacheKey','onBeforeRender'] as const;
type Entry = { candidate: THREE.ShaderMaterial; pattern: number; state: unknown[]; defines: Record<string, unknown>; extensions: Record<string, unknown>; };
function values(m: THREE.ShaderMaterial): unknown[] { return STATE.map(k => (m as unknown as Record<string,unknown>)[k]); }
function recordEqual(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  if (Object.getPrototypeOf(a) !== Object.prototype) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b,k) && Object.is(a[k],b[k]));
}
/** Register known CarLook MATTE recipes only. Scene materials and their sort identities never change. */
export function registerCarPatternLiteral(source: THREE.ShaderMaterial): boolean {
  if (entries.has(source)) return true;
  const pattern = certifiedPattern(source.uniforms.uPattern?.value);
  if (pattern === null || !Object.hasOwn(source.defines,'RT_MATTE') || source.clippingPlanes || source.uniformsGroups.length || source.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile || source.customProgramCacheKey !== THREE.Material.prototype.customProgramCacheKey) return false;
  const fragment = carPatternLiteralShader(source.fragmentShader,pattern);
  if (fragment === null) return false;
  // Copy render state without cloning any of the live global textures/uniform owners.
  const template = Object.create(source) as THREE.ShaderMaterial;
  template.uniforms = {}; template.userData = {};
  const candidate = new THREE.ShaderMaterial().copy(template);
  candidate.fragmentShader = fragment; candidate.uniforms = source.uniforms;
  candidate.defaultAttributeValues = source.defaultAttributeValues; candidate.blendColor = source.blendColor;
  const entry: Entry = { candidate, pattern, state: values(source), defines: {...source.defines}, extensions: {...source.extensions} };
  entries.set(source,entry);
  const dispose = () => { candidate.dispose(); entries.delete(source); source.removeEventListener('dispose',dispose); };
  source.addEventListener('dispose',dispose);
  return true;
}
function valid(source: THREE.ShaderMaterial, e: Entry): boolean {
  if (certifiedPattern(source.uniforms.uPattern?.value) !== e.pattern || source.uniformsGroups.length || source.clippingPlanes) return false;
  for (let i=0;i<STATE.length;i++) if (!Object.is((source as unknown as Record<string,unknown>)[STATE[i]],e.state[i])) return false;
  return recordEqual(source.defines,e.defines) && recordEqual(source.extensions,e.extensions);
}
export interface CarPatternController { enabled: boolean; readonly stats: {draws:number;fallbacks:number;patterns:number[]}; dispose():void; }
const controllers = new WeakMap<THREE.WebGLRenderer,CarPatternController>();
export const carPatternController = (renderer: THREE.WebGLRenderer): CarPatternController | undefined => controllers.get(renderer);
export function installCarPatternLiteral(renderer: THREE.WebGLRenderer, mainTarget: THREE.WebGLRenderTarget): CarPatternController {
  const existing=controllers.get(renderer); if(existing)return existing;
  const original=renderer.renderBufferDirect;
  const control:CarPatternController={enabled:true,stats:{draws:0,fallbacks:0,patterns:Array(8).fill(0)},dispose:()=>{control.enabled=false;if(renderer.renderBufferDirect===wrapped)renderer.renderBufferDirect=original;controllers.delete(renderer);}};
  const wrapped:THREE.WebGLRenderer['renderBufferDirect']=function(...args){
    const source=args[3] as THREE.ShaderMaterial, e=entries.get(source);
    if(!control.enabled || renderer.getRenderTarget()!==mainTarget || !e)return original.apply(renderer,args);
    if(!valid(source,e)){control.stats.fallbacks++;return original.apply(renderer,args);}
    const candidate=e.candidate;
    candidate.uniforms=source.uniforms; candidate.defaultAttributeValues=source.defaultAttributeValues;candidate.blendColor=source.blendColor;
    candidate.uniformsNeedUpdate=source.uniformsNeedUpdate;
    args[3]=candidate;
    // Material switches follow Three's normal uniform refresh. Explicit per-object refresh is forwarded.
    original.apply(renderer,args);
    source.uniformsNeedUpdate=candidate.uniformsNeedUpdate;
    control.stats.draws++;control.stats.patterns[e.pattern]++;
  };
  renderer.renderBufferDirect=wrapped;controllers.set(renderer,control);return control;
}
