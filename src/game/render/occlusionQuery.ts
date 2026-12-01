/**
 * WebGL2 Conservative Hardware Occlusion Queries (`ANY_SAMPLES_PASSED_CONSERVATIVE`).
 *
 * Tests coarse, velocity-expanded AABB proxy boxes for distant world pieces (sites, far woods,
 * distant flora tiles) directly against the live opaque MSAA depth buffer right after the main
 * scene pass in `Frame.render()` — zero `renderBufferDirect` patching, zero blocking readbacks,
 * zero shadow/mirror loss (visibility is applied only during the main HDR pass and restored in
 * `finally`).
 *
 * Anti-pop guarantees:
 *  - Minimum distance floor (`minDist`, default 90 m): near geometry is never occluded.
 *  - Conservative AABB padding (`4 m + 4 * frameCamDelta`, capped at 24 m) prevents edge disocclusion.
 *  - Fast-turn / teleport bypass (`dot(fwd, prevFwd) < 0.96` or `camDelta > 15 m`) immediately forces
 *    all candidates visible and resets hide streaks.
 *  - Asymmetric hysteresis: 0-frame un-cull latency (reappears immediately on ANY passing sample),
 *    3-frame consecutive miss streak required before hiding.
 */
import * as THREE from 'three';

export const OCCLUSION_QUERY_ENABLED =
  typeof location === 'undefined' || new URLSearchParams(location.search).get('occlusion') !== '0';

export interface OcclusionStats {
  enabled: boolean;
  supported: boolean;
  registered: number;
  testedThisFrame: number;
  occludedCount: number;
  queriesIssuedTotal: number;
  queriesResolvedTotal: number;
}

interface Entry {
  readonly id: string;
  readonly object: THREE.Object3D;
  readonly localMin: THREE.Vector3;
  readonly localMax: THREE.Vector3;
  readonly minDist: number;
  query: WebGLQuery | null;
  pending: boolean;
  missStreak: number;
  occluded: boolean;
  savedVisible: boolean;
  hiddenByPass: boolean;
}

const MAX_QUERIES_PER_FRAME = 24;
const HIDE_HYSTERESIS_FRAMES = 3;
const DEFAULT_MIN_DIST = 90;
const FAST_TURN_DOT = 0.96;
const TELEPORT_DELTA_M = 15;

const BOX_VERTICES = new Float32Array([
  0, 0, 0,
  1, 0, 0,
  1, 1, 0,
  0, 1, 0,
  0, 0, 1,
  1, 0, 1,
  1, 1, 1,
  0, 1, 1,
]);

const BOX_INDICES = new Uint16Array([
  0, 2, 1, 0, 3, 2, // -Z
  4, 5, 6, 4, 6, 7, // +Z
  0, 4, 7, 0, 7, 3, // -X
  1, 2, 6, 1, 6, 5, // +X
  3, 7, 6, 3, 6, 2, // +Y
  0, 1, 5, 0, 5, 4, // -Y
]);

const VERT_SRC = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
uniform mat4 uViewProj;
uniform vec3 uMin;
uniform vec3 uMax;
void main() {
  gl_Position = uViewProj * vec4(mix(uMin, uMax, aPos), 1.0);
}
`;

const FRAG_SRC = `#version 300 es
precision mediump float;
out vec4 outColor;
void main() {
  outColor = vec4(0.0);
}
`;

export function expandConservativeBounds(
  objPos: THREE.Vector3,
  localMin: THREE.Vector3,
  localMax: THREE.Vector3,
  camDeltaM: number,
  outMin: THREE.Vector3,
  outMax: THREE.Vector3,
): void {
  const pad = Math.min(24, 4 + Math.max(0, camDeltaM) * 4);
  outMin.set(
    objPos.x + localMin.x - pad,
    objPos.y + localMin.y - pad,
    objPos.z + localMin.z - pad,
  );
  outMax.set(
    objPos.x + localMax.x + pad,
    objPos.y + localMax.y + pad,
    objPos.z + localMax.z + pad,
  );
}

export function shouldBypassOcclusion(
  camPos: THREE.Vector3,
  min: THREE.Vector3,
  max: THREE.Vector3,
  minDist: number,
  fastMoveOrTurn: boolean,
): boolean {
  if (fastMoveOrTurn) return true;
  if (
    camPos.x >= min.x && camPos.x <= max.x &&
    camPos.y >= min.y && camPos.y <= max.y &&
    camPos.z >= min.z && camPos.z <= max.z
  ) {
    return true;
  }
  const cx = (min.x + max.x) * 0.5;
  const cy = (min.y + max.y) * 0.5;
  const cz = (min.z + max.z) * 0.5;
  const hx = (max.x - min.x) * 0.5;
  const hy = (max.y - min.y) * 0.5;
  const hz = (max.z - min.z) * 0.5;
  const dx = Math.max(0, Math.abs(camPos.x - cx) - hx);
  const dy = Math.max(0, Math.abs(camPos.y - cy) - hy);
  const dz = Math.max(0, Math.abs(camPos.z - cz) - hz);
  return dx * dx + dy * dy + dz * dz < minDist * minDist;
}

export class OcclusionQueryPass {
  enabled: boolean;
  readonly supported: boolean;
  private readonly gl: WebGL2RenderingContext | null;
  private program: WebGLProgram | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private vbo: WebGLBuffer | null = null;
  private ibo: WebGLBuffer | null = null;
  private uViewProj: WebGLUniformLocation | null = null;
  private uMin: WebGLUniformLocation | null = null;
  private uMax: WebGLUniformLocation | null = null;
  private readonly entries = new Map<string, Entry>();
  private readonly order: Entry[] = [];
  private cursor = 0;
  private readonly prevCamPos = new THREE.Vector3(NaN, NaN, NaN);
  private readonly prevCamFwd = new THREE.Vector3(0, 0, -1);
  private readonly curCamFwd = new THREE.Vector3();
  private readonly viewProj = new THREE.Matrix4();
  private readonly frustum = new THREE.Frustum();
  private readonly tmpMin = new THREE.Vector3();
  private readonly tmpMax = new THREE.Vector3();
  private readonly tmpBox = new THREE.Box3();
  private camDelta = 0;
  private fastMoveOrTurn = true;
  private testedThisFrame = 0;
  private occludedCount = 0;
  private queriesIssuedTotal = 0;
  private queriesResolvedTotal = 0;
  private disposed = false;
  private readonly onContextLost = (): void => {
    this.releaseGlResources();
    for (const e of this.order) {
      e.query = null;
      e.pending = false;
      e.missStreak = 0;
      e.occluded = false;
    }
  };
  private readonly onContextRestored = (): void => {
    if (!this.disposed && this.gl) this.initGlResources(this.gl);
  };

  constructor(gl: WebGLRenderingContext | WebGL2RenderingContext | null, _reversed: boolean, enabled = OCCLUSION_QUERY_ENABLED) {
    const isGl2 = !!gl && typeof (gl as WebGL2RenderingContext).beginQuery === 'function' &&
      typeof (gl as WebGL2RenderingContext).ANY_SAMPLES_PASSED_CONSERVATIVE === 'number';
    this.gl = isGl2 ? (gl as WebGL2RenderingContext) : null;
    this.supported = isGl2 && this.initGlResources(this.gl!);
    this.enabled = enabled && this.supported;
    if (this.gl?.canvas) {
      this.gl.canvas.addEventListener('webglcontextlost', this.onContextLost);
      this.gl.canvas.addEventListener('webglcontextrestored', this.onContextRestored);
    }
  }

  private initGlResources(gl: WebGL2RenderingContext): boolean {
    try {
      const vs = gl.createShader(gl.VERTEX_SHADER);
      const fs = gl.createShader(gl.FRAGMENT_SHADER);
      const prog = gl.createProgram();
      if (!vs || !fs || !prog) return false;
      gl.shaderSource(vs, VERT_SRC);
      gl.compileShader(vs);
      if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS)) {
        gl.deleteShader(vs);
        gl.deleteShader(fs);
        gl.deleteProgram(prog);
        return false;
      }
      gl.shaderSource(fs, FRAG_SRC);
      gl.compileShader(fs);
      if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
        gl.deleteShader(vs);
        gl.deleteShader(fs);
        gl.deleteProgram(prog);
        return false;
      }
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        gl.deleteProgram(prog);
        return false;
      }
      const vao = gl.createVertexArray();
      const vbo = gl.createBuffer();
      const ibo = gl.createBuffer();
      if (!vao || !vbo || !ibo) {
        gl.deleteProgram(prog);
        if (vao) gl.deleteVertexArray(vao);
        if (vbo) gl.deleteBuffer(vbo);
        if (ibo) gl.deleteBuffer(ibo);
        return false;
      }
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, BOX_VERTICES, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, BOX_INDICES, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);

      this.program = prog;
      this.vao = vao;
      this.vbo = vbo;
      this.ibo = ibo;
      this.uViewProj = gl.getUniformLocation(prog, 'uViewProj');
      this.uMin = gl.getUniformLocation(prog, 'uMin');
      this.uMax = gl.getUniformLocation(prog, 'uMax');
      return true;
    } catch {
      return false;
    }
  }

  private releaseGlResources(): void {
    const gl = this.gl;
    if (!gl) return;
    for (const e of this.order) {
      if (e.query) {
        gl.deleteQuery(e.query);
        e.query = null;
      }
      e.pending = false;
    }
    if (this.vao) { gl.deleteVertexArray(this.vao); this.vao = null; }
    if (this.vbo) { gl.deleteBuffer(this.vbo); this.vbo = null; }
    if (this.ibo) { gl.deleteBuffer(this.ibo); this.ibo = null; }
    if (this.program) { gl.deleteProgram(this.program); this.program = null; }
  }

  /** Register a world object with its local-space bounding box. Returns an unregister callback. */
  register(
    id: string,
    object: THREE.Object3D,
    localMin: THREE.Vector3,
    localMax: THREE.Vector3,
    minDist = DEFAULT_MIN_DIST,
  ): () => void {
    this.unregister(id);
    const entry: Entry = {
      id,
      object,
      localMin: localMin.clone(),
      localMax: localMax.clone(),
      minDist,
      query: null,
      pending: false,
      missStreak: 0,
      occluded: false,
      savedVisible: true,
      hiddenByPass: false,
    };
    this.entries.set(id, entry);
    this.order.push(entry);
    return () => this.unregister(id);
  }

  unregister(id: string): void {
    const entry = this.entries.get(id);
    if (!entry) return;
    if (entry.hiddenByPass) {
      entry.object.visible = entry.savedVisible;
      entry.hiddenByPass = false;
    }
    if (entry.query && this.gl && !this.gl.isContextLost()) {
      this.gl.deleteQuery(entry.query);
    }
    entry.query = null;
    entry.pending = false;
    this.entries.delete(id);
    const idx = this.order.indexOf(entry);
    if (idx >= 0) this.order.splice(idx, 1);
    if (this.cursor >= this.order.length) this.cursor = 0;
  }

  /** Called right BEFORE the main HDR `r.render(scene, camera)` pass. */
  applyVisibility(camera: THREE.PerspectiveCamera): void {
    this.occludedCount = 0;
    if (!this.enabled || !this.supported || !this.gl || this.order.length === 0) return;

    camera.getWorldDirection(this.curCamFwd);
    if (Number.isFinite(this.prevCamPos.x)) {
      this.camDelta = this.prevCamPos.distanceTo(camera.position);
      const turnDot = this.prevCamFwd.dot(this.curCamFwd);
      this.fastMoveOrTurn = this.camDelta > TELEPORT_DELTA_M || turnDot < FAST_TURN_DOT;
    } else {
      this.camDelta = 0;
      this.fastMoveOrTurn = true;
    }
    this.prevCamPos.copy(camera.position);
    this.prevCamFwd.copy(this.curCamFwd);

    const gl = this.gl;
    if (gl.isContextLost()) return;

    for (let i = 0; i < this.order.length; i++) {
      const e = this.order[i];
      e.hiddenByPass = false;

      // Non-blocking poll of any in-flight hardware query from a prior frame
      if (e.pending && e.query) {
        if (gl.getQueryParameter(e.query, gl.QUERY_RESULT_AVAILABLE)) {
          const passed = Boolean(gl.getQueryParameter(e.query, gl.QUERY_RESULT));
          e.pending = false;
          this.queriesResolvedTotal++;
          if (passed) {
            e.missStreak = 0;
            e.occluded = false;
          } else {
            e.missStreak++;
            if (e.missStreak >= HIDE_HYSTERESIS_FRAMES) e.occluded = true;
          }
        }
      }

      if (this.fastMoveOrTurn) {
        e.missStreak = 0;
        e.occluded = false;
        continue;
      }

      if (!e.occluded) continue;

      expandConservativeBounds(e.object.position, e.localMin, e.localMax, this.camDelta, this.tmpMin, this.tmpMax);
      if (shouldBypassOcclusion(camera.position, this.tmpMin, this.tmpMax, e.minDist, false)) {
        e.missStreak = 0;
        e.occluded = false;
        continue;
      }

      if (e.object.visible) {
        e.savedVisible = true;
        e.object.visible = false;
        e.hiddenByPass = true;
        this.occludedCount++;
      }
    }
  }

  /** Called in `finally` right AFTER main HDR `r.render` + `issueQueries`. */
  restoreVisibility(): void {
    for (let i = 0; i < this.order.length; i++) {
      const e = this.order[i];
      if (e.hiddenByPass) {
        e.object.visible = e.savedVisible;
        e.hiddenByPass = false;
      }
    }
  }

  /**
   * Called right AFTER main HDR `r.render(scene, camera)` while `rtScene` (with populated depth buffer)
   * is still bound as the active draw framebuffer. Issues up to `MAX_QUERIES_PER_FRAME` conservative
   * AABB occlusion queries against the opaque depth buffer.
   */
  issueQueries(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera): void {
    this.testedThisFrame = 0;
    if (!this.enabled || !this.supported || !this.gl || !this.program || !this.vao) return;
    if (this.order.length === 0 || this.fastMoveOrTurn) return;
    const gl = this.gl;
    if (gl.isContextLost()) return;

    this.viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.viewProj);

    let issued = 0;
    const total = this.order.length;
    let bound = false;
    let prevVao: WebGLVertexArrayObject | null = null;
    const state = renderer.state;

    for (let step = 0; step < total && issued < MAX_QUERIES_PER_FRAME; step++) {
      const idx = (this.cursor + step) % total;
      const e = this.order[idx];
      if (e.pending) continue;
      // Skip if an ancestor (e.g. garage portal cull on world.group) hid the subtree
      if (!e.hiddenByPass && !e.object.visible) continue;
      let ancestorHidden = false;
      for (let p = e.object.parent; p; p = p.parent) {
        if (!p.visible) { ancestorHidden = true; break; }
      }
      if (ancestorHidden) continue;

      expandConservativeBounds(e.object.position, e.localMin, e.localMax, this.camDelta, this.tmpMin, this.tmpMax);
      if (shouldBypassOcclusion(camera.position, this.tmpMin, this.tmpMax, e.minDist, false)) {
        e.missStreak = 0;
        e.occluded = false;
        continue;
      }

      this.tmpBox.min.copy(this.tmpMin);
      this.tmpBox.max.copy(this.tmpMax);
      if (!this.frustum.intersectsBox(this.tmpBox)) {
        // Off-frustum objects are already frustum-culled by Three.js; don't waste a GPU query or accumulate false misses
        e.missStreak = 0;
        e.occluded = false;
        continue;
      }

      if (!e.query) {
        e.query = gl.createQuery();
        if (!e.query) break;
      }

      if (!bound) {
        // NEVER call renderer.state.reset() (it disables reversedDepthBuffer & unbinds rtScene!).
        // Route state changes through Three's own WebGLState so caches and Reversed-Z stay 100% intact.
        prevVao = gl.getParameter(gl.VERTEX_ARRAY_BINDING) as WebGLVertexArrayObject | null;
        state.useProgram(this.program);
        gl.bindVertexArray(this.vao);
        state.buffers.color.setMask(false);
        state.buffers.depth.setMask(false);
        state.buffers.depth.setTest(true);
        state.buffers.depth.setFunc(THREE.LessEqualDepth);
        state.setCullFace(THREE.CullFaceNone);
        gl.uniformMatrix4fv(this.uViewProj, false, this.viewProj.elements);
        bound = true;
      }

      gl.uniform3f(this.uMin, this.tmpMin.x, this.tmpMin.y, this.tmpMin.z);
      gl.uniform3f(this.uMax, this.tmpMax.x, this.tmpMax.y, this.tmpMax.z);
      gl.beginQuery(gl.ANY_SAMPLES_PASSED_CONSERVATIVE, e.query);
      gl.drawElements(gl.TRIANGLES, 36, gl.UNSIGNED_SHORT, 0);
      gl.endQuery(gl.ANY_SAMPLES_PASSED_CONSERVATIVE);
      e.pending = true;
      issued++;
      this.queriesIssuedTotal++;
    }

    this.cursor = total > 0 ? (this.cursor + Math.max(1, issued)) % total : 0;
    this.testedThisFrame = issued;

    if (bound) {
      gl.bindVertexArray(prevVao);
      state.buffers.color.setMask(true);
      state.buffers.depth.setMask(true);
      state.setCullFace(THREE.CullFaceBack);
      state.useProgram(null as unknown as WebGLProgram);
    }
  }

  get stats(): OcclusionStats {
    return {
      enabled: this.enabled,
      supported: this.supported,
      registered: this.order.length,
      testedThisFrame: this.testedThisFrame,
      occludedCount: this.occludedCount,
      queriesIssuedTotal: this.queriesIssuedTotal,
      queriesResolvedTotal: this.queriesResolvedTotal,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.restoreVisibility();
    if (this.gl?.canvas) {
      this.gl.canvas.removeEventListener('webglcontextlost', this.onContextLost);
      this.gl.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
    }
    this.releaseGlResources();
    this.entries.clear();
    this.order.length = 0;
  }
}
