import * as THREE from 'three';

// Native original/first/hot/restored pixels match exactly; `=0` retains the
// original control path. The live safety guard still rejects unknown writers.
export const SKY_DEPTH_MASK_ENABLED = typeof location !== 'undefined' && new URLSearchParams(location.search).get('skydepthmask') !== '0';
export interface SkyDepthMask {
  enabled: boolean;
  readonly stats: { frames: number; draws: number; fallbacks: number; lastFallback: string; reasons: Record<string,number> };
  /** Only the successful current-frame exact prepass may invoke this method. */
  renderMain(scene: THREE.Scene, camera: THREE.Camera): void;
  dispose(): void;
}
const SNAPSHOT = ['version','vertexShader','fragmentShader','side','blending','transparent','colorWrite','depthTest','depthWrite','depthFunc','alphaTest','alphaHash','alphaToCoverage','stencilWrite','polygonOffset','wireframe','clippingPlanes','onBeforeCompile','customProgramCacheKey','onBeforeRender'] as const;
const sameRecord = (a: Record<string, unknown>, b: Record<string, unknown>): boolean => Object.getPrototypeOf(a) === Object.prototype && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(k => Object.hasOwn(b,k) && Object.is(a[k],b[k]));
// Audited Three r187 BatchedMesh callback: updates only this batch's draw arrays,
// indirect texture and cached bounds. Its only user callback is customSort.
// Pin every overridable method called transitively; future versions fail closed.
const BATCH_METHODS = ['onBeforeRender','_updateDrawParameters','getMatrixAt','validateInstanceId','getBoundingSphereAt','getBoundingBoxAt'] as const;
const batchPrototype = THREE.BatchedMesh.prototype as unknown as Record<string,unknown>;
const batchMethods = BATCH_METHODS.map(name => batchPrototype[name]);
function canonicalBatchCallback(object: THREE.Object3D): boolean {
  const batch = object as THREE.BatchedMesh;
  const methods = object as unknown as Record<string,unknown>;
  return THREE.REVISION === '187' && Object.getPrototypeOf(object) === THREE.BatchedMesh.prototype
    && batch.isBatchedMesh && batch.customSort === null
    && BATCH_METHODS.every((name,i) => typeof batchMethods[i] === 'function' && methods[name] === batchMethods[i])
    && batch.geometry.getIndex === THREE.BufferGeometry.prototype.getIndex;
}

/** Full-scene guard: a depth-only/custom-blended writer must not prevent the
 * certified original opaque color from replacing a rejected sky sample. */
export function skyMaskSceneSafe(scene: THREE.Scene, camera: THREE.Camera): boolean {
  if (scene.overrideMaterial || scene.background || scene.onBeforeRender !== THREE.Scene.prototype.onBeforeRender || scene.onAfterRender !== THREE.Scene.prototype.onAfterRender) return false;
  let safe = true;
  scene.traverseVisible(object => {
    if (!safe || !object.layers.test(camera.layers)) return;
    if ((object.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender && !canonicalBatchCallback(object)) || object.onAfterRender !== THREE.Object3D.prototype.onAfterRender) { safe = false; return; }
    const material = (object as THREE.Mesh).material;
    if (!material) return;
    const emptyInstanced = Object.getPrototypeOf(object) === THREE.InstancedMesh.prototype && (object as THREE.InstancedMesh).count === 0;
    const check = (m: THREE.Material): boolean => {
      if (!m.visible) return true;
      // An empty InstancedMesh emits no fragments. Keep its material and
      // callbacks audited, but do not reject the exact mask because its
      // configured blend/depth flags would be hazardous only if it drew.
      if (m.onBeforeRender !== THREE.Material.prototype.onBeforeRender || m.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile) return false;
      if (emptyInstanced) return true;
      return !m.depthWrite || (m.colorWrite && (m.transparent || m.blending === THREE.NormalBlending || m.blending === THREE.NoBlending));
    };
    if (Array.isArray(material) ? !material.every(check) : !check(material)) safe = false;
  });
  return safe;
}

/** The original sky stays at its original sort position with identical shaders.
 * Collapsing only its window depth rejects already-covered MSAA samples. */
export function installSkyDepthMask(renderer: THREE.WebGLRenderer, sky: THREE.Mesh, source: THREE.Scene, camera: THREE.Camera, target: THREE.WebGLRenderTarget): SkyDepthMask {
  const gl = renderer.getContext(), nativeRange = gl.depthRange, nativeClear = gl.clearDepth, originalDraw = renderer.renderBufferDirect;
  const material = sky.material as THREE.ShaderMaterial, geometry = sky.geometry;
  const snapshot = SNAPSHOT.map(k => material[k]), defines = {...material.defines}, extensions = {...material.extensions};
  const depthIndependent = !/gl_FragCoord|gl_FragDepth|gl_DepthRange/.test(material.vertexShader + material.fragmentShader);
  let near = 0, far = 1, clear = 0, known = false, active = false, disposed = false, lost = false;
  const stats = {frames:0,draws:0,fallbacks:0,lastFallback:'',reasons:{} as Record<string,number>};
  const fallback = (reason: string): void => { stats.fallbacks++; stats.lastFallback=reason; stats.reasons[reason]=(stats.reasons[reason]??0)+1; };
  const refresh = (): void => {
    const range = gl.getParameter(gl.DEPTH_RANGE) as Float32Array | null;
    clear = gl.getParameter(gl.DEPTH_CLEAR_VALUE) as number;
    known = !!range && range.length === 2 && Number.isFinite(range[0]) && Number.isFinite(range[1]) && Number.isFinite(clear);
    if (known) { near = range![0]; far = range![1]; }
  };
  refresh();
  const trackedRange: typeof gl.depthRange = function(n,f) {
    known = false;
    const result = nativeRange.apply(gl, arguments as unknown as [number,number]);
    if (!lost && arguments.length === 2 && typeof n === 'number' && typeof f === 'number' && Number.isFinite(n) && Number.isFinite(f) && n >= 0 && f <= 1 && n <= f) { near = Math.fround(n); far = Math.fround(f); known = true; }
    return result;
  };
  let clearKnown = true;
  const trackedClear: typeof gl.clearDepth = function(value) {
    clearKnown = false;
    const result = nativeClear.apply(gl, arguments as unknown as [number]);
    if (!lost && arguments.length === 1 && typeof value === 'number' && Number.isFinite(value)) { clear = Math.fround(Math.min(1,Math.max(0,value))); clearKnown = true; }
    return result;
  };
  gl.depthRange = trackedRange; gl.clearDepth = trackedClear;
  const onLost = (): void => { lost = true; known = false; clearKnown = false; active = false; };
  const onRestored = (): void => { lost = false; refresh(); clearKnown = known; active = false; };
  gl.canvas.addEventListener('webglcontextlost',onLost); gl.canvas.addEventListener('webglcontextrestored',onRestored);
  const skyValid = (): boolean => depthIndependent && sky.geometry === geometry && !geometry.groups.length && sky.material === material && material.isShaderMaterial
    && sky.onBeforeRender === THREE.Object3D.prototype.onBeforeRender && sky.onAfterRender === THREE.Object3D.prototype.onAfterRender
    && SNAPSHOT.every((k,i) => Object.is(material[k],snapshot[i])) && sameRecord(material.defines,defines) && sameRecord(material.extensions,extensions)
    && !material.depthTest && !material.depthWrite && material.depthFunc === THREE.LessEqualDepth && !material.transparent && material.colorWrite
    && !material.alphaTest && !material.alphaHash && !material.alphaToCoverage && !material.stencilWrite && !material.polygonOffset && !material.wireframe
    && !material.clippingPlanes?.length && !material.uniformsGroups.length && Object.values(material.extensions).every(v => !v)
    && material.onBeforeCompile === THREE.Material.prototype.onBeforeCompile && material.onBeforeRender === THREE.Material.prototype.onBeforeRender
    && material.customProgramCacheKey === THREE.Material.prototype.customProgramCacheKey
    && (material.blending === THREE.NormalBlending || material.blending === THREE.NoBlending);
  const validState = (): boolean => !disposed && !lost && control.enabled && renderer.capabilities.reversedDepthBuffer
    && renderer.state.buffers.depth.getReversed() && renderer.getRenderTarget() === target && target.depthBuffer && !target.stencilBuffer
    && !renderer.xr.enabled && !renderer.clippingPlanes.length && !renderer.getScissorTest() && !target.scissorTest
    && known && clearKnown && near === 0 && far === 1 && clear === 0 && gl.depthRange === trackedRange && gl.clearDepth === trackedClear;
  const wrapped: THREE.WebGLRenderer['renderBufferDirect'] = function(c,s,g,m,o,group) {
    // Sky must actually be first, regardless of ancestor groupOrder/sort changes.
    // An earlier nearer writer could block the later certified color replacement.
    if (active && c === camera && s === source && renderer.getRenderTarget() === target && o !== sky) { active = false; fallback('sky-not-first'); }
    if (!active || o !== sky || c !== camera || s !== source || g !== geometry || m !== material) return originalDraw.call(renderer,c,s,g,m,o,group);
    if (!validState() || !skyValid()) { fallback('draw-state-or-sky-mutated'); return originalDraw.call(renderer,c,s,g,m,o,group); }
    const previousNear = near, previousFar = far, previousTest = material.depthTest;
    try {
      trackedRange(0,0); material.depthTest = true;
      originalDraw.call(renderer,c,s,g,m,o,group); stats.draws++; active = false;
    } finally {
      material.depthTest = previousTest;
      trackedRange(previousNear,previousFar);
      renderer.state.buffers.depth.setTest(previousTest);
    }
  };
  const control: SkyDepthMask = { enabled: SKY_DEPTH_MASK_ENABLED, stats,
    renderMain(scene,view) {
      const reason = active ? 'reentrant' : scene !== source || view !== camera ? 'source-or-camera'
        : renderer.renderBufferDirect !== wrapped ? 'draw-wrapper-replaced' : !control.enabled ? 'disabled'
        : !validState() ? 'gl-state-or-target' : !skyValid() ? 'sky-mutated' : !skyMaskSceneSafe(scene,view) ? 'scene-safety' : '';
      if (reason) { fallback(reason); renderer.render(scene,view); return; }
      active = true; stats.frames++;
      try { renderer.render(scene,view); } finally { active = false; }
    },
    dispose() {
      if (disposed) return; disposed = true; active = false; control.enabled = false;
      if (renderer.renderBufferDirect === wrapped) renderer.renderBufferDirect = originalDraw;
      if (gl.depthRange === trackedRange) gl.depthRange = nativeRange;
      if (gl.clearDepth === trackedClear) gl.clearDepth = nativeClear;
      gl.canvas.removeEventListener('webglcontextlost',onLost); gl.canvas.removeEventListener('webglcontextrestored',onRestored);
    },
  };
  renderer.renderBufferDirect = wrapped;
  return control;
}
