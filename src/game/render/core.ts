/**
 * Renderer core: WebGL setup, the off-screen frame + paint pass, and the floating origin.
 *
 * The simulation lives in world coordinates (doubles). The GPU only gets positions relative to
 * `origin`, which follows the player in kilometre steps — so there is no jitter far from home.
 */
import * as THREE from 'three';
import { Frame } from './frame';
import { NOISE_PERIOD, globals } from './shaderlib';
import { STYLE } from './style';
import { skyDomeMaterial } from '../env/sky';
import { ShadowPass } from './shadow';
import { MirrorPass } from './mirror';
import { installUniformArrayCache, type UniformArrayCache } from './uniformCache';
import { installOpeningWeightTable, OPENING_WEIGHT_ENABLED, type OpeningWeightController } from './openingWeightTable';
import { installCarPatternLiteral, PATTERN_LITERAL_ENABLED } from './carPatternLiteral';
import { SKY_DEPTH_MASK_ENABLED } from './skyDepthMask';
import { OcclusionQueryPass } from './occlusionQuery';

export type Quality = 'low' | 'med' | 'high';

export interface RenderCoreBootOverrides {
  renderScale?: number;
  shadowSize?: number;
  paintRadius?: 0 | 1 | 2;
  smaa?: boolean;
  viewScale?: number;
  density?: number;
  msaa?: number;
  bloom?: boolean;
  waterMirror?: boolean;
}

/** Dedicated studio showcase pass (e.g. TAB 3D character equipment screen) reusing the main WebGLRenderer & cel-ink frame finish. */
export interface StudioPass {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  before(): void;
  after(): void;
}

export interface QualitySettings {
  pixelRatioCap: number;
  msaa: number;
  paintRadius: number;
  /** shadow map size in texels (0 = soft ground discs only) */
  shadowSize: number;
  /** view distance multiplier for scenery */
  viewScale: number;
  /** vegetation density multiplier */
  density: number;
  /** SMAA over the finished frame (smooths the ink lines, drawn after the MSAA resolve) */
  smaa: boolean;
}

export const QUALITY: Record<Quality, QualitySettings> = {
  low: { pixelRatioCap: 1, msaa: STYLE.pipeline.msaa.low, paintRadius: STYLE.pipeline.paint.radius.low, shadowSize: 0, viewScale: 0.6, density: 0.4, smaa: false },
  med: { pixelRatioCap: 1.25, msaa: STYLE.pipeline.msaa.med, paintRadius: STYLE.pipeline.paint.radius.med, shadowSize: 1024, viewScale: 0.85, density: 0.7, smaa: true },
  high: { pixelRatioCap: 1.5, msaa: STYLE.pipeline.msaa.high, paintRadius: STYLE.pipeline.paint.radius.high, shadowSize: 2048, viewScale: 1, density: 1, smaa: true },
};

export class RenderCore {
  readonly renderer: THREE.WebGLRenderer;
  readonly uniformArrayCache: UniformArrayCache | null;
  readonly openingWeights: OpeningWeightController | null;
  readonly scene = new THREE.Scene();
  // (the far plane beyond the land's last leaves: scene/worldView.ts draws it out to HORIZON_LAND, 90 km)
  readonly camera = new THREE.PerspectiveCamera(STYLE.pipeline.fov, 16 / 9, 0.06, 130000);
  readonly quality: QualitySettings;
  /** Nonblocking submission; explicit zero retains the original diagnostic path. */
  readonly flushSubmission = typeof location !== 'undefined' && new URLSearchParams(location.search).get('flushsubmit') !== '0';
  /** world position of render-space (0,0,0) */
  readonly origin = { x: 0, y: 0, z: 0 };
  readonly sky: THREE.Mesh;
  readonly frame: Frame;
  readonly occlusion: OcclusionQueryPass | null;
  get depthPrepass() { return this.frame.depthPrepass; }
  /** exposure of the hour, set by the environment */
  exposure = 1;
  /** shafts of light from a low sun (0…1), set by the environment */
  shafts = 0;
  /** (G7) the place's own finish against the style's (env/colorScript.ts Look), set by the environment */
  placeContrast = 1;
  placeSaturation = 1;
  /** the depth buffer is reversed and floating (else logarithmic): see the constructor */
  readonly reversedDepth: boolean;
  /** the night's eye (frame.ts night) */
  night = 0;
  readonly shaftColor = new THREE.Color(1, 0.9, 0.7);
  /** false = no paint finish (the rest of the frame stays) */
  usePost = true;
  /** when set, renders this lightweight studio scene directly through Frame (cel + ink + SMAA) instead of the open world */
  studio: StudioPass | null = null;
  shadows: ShadowPass | null;
  /** (G8) the world upside down in a level water, for whoever asks for it this frame (render/mirror.ts) */
  readonly mirror: MirrorPass;
  private cssW = 1280;
  private cssH = 720;
  private renderScale = 1;
  private farFixBackup: { focus: THREE.Vector3 | null; reach: number } = { focus: null, reach: 92 };
  /** centre of the fine shadow map (the vehicle), render space */
  readonly shadowFocus = new THREE.Vector3();
  private readonly shadowFar = new THREE.Vector3();
  private readonly fwd = new THREE.Vector3();
  private readonly rebaseListeners: ((dx: number, dy: number, dz: number) => void)[] = [];
  private readonly frameListeners: (() => void)[] = [];

  constructor(canvas: HTMLCanvasElement, quality: Quality | 'ultra', overrides?: RenderCoreBootOverrides) {
    const baseQuality: Quality = quality === 'low' || quality === 'med' ? quality : 'high';
    this.quality = { ...QUALITY[baseQuality] };
    if (overrides?.msaa !== undefined) this.quality.msaa = overrides.msaa;
    if (overrides?.paintRadius !== undefined) this.quality.paintRadius = overrides.paintRadius;
    if (overrides?.shadowSize !== undefined) this.quality.shadowSize = overrides.shadowSize;
    if (overrides?.viewScale !== undefined) this.quality.viewScale = overrides.viewScale;
    if (overrides?.density !== undefined) this.quality.density = overrides.density;
    if (overrides?.smaa !== undefined) this.quality.smaa = overrides.smaa;
    // The depth buffer (V2): reversed and floating where the GPU can (EXT_clip_control) — then no shader writes its own
    // depth and the GPU leaves unshaded what is hidden (early depth: the forest spot 10.6 → 7.6 ms); else logarithmic,
    // as it was. ?depth=log keeps the logarithmic one.
    const want = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('depth') : null;
    this.reversedDepth = want !== 'log' && canReverseDepth();
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, logarithmicDepthBuffer: !this.reversedDepth, reversedDepthBuffer: this.reversedDepth, powerPreference: 'high-performance', alpha: false });
    this.uniformArrayCache = typeof location !== 'undefined' && new URLSearchParams(location.search).get('uniformcache') !== '0'
      ? installUniformArrayCache(this.renderer.getContext() as WebGL2RenderingContext) : null;
    if (overrides?.renderScale !== undefined) {
      this.renderScale = Math.min(1.5, Math.max(0.5, overrides.renderScale));
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2) * this.renderScale);
    } else {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.quality.pixelRatioCap));
    }
    this.renderer.info.autoReset = false;
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.openingWeights = OPENING_WEIGHT_ENABLED ? installOpeningWeightTable(this.renderer) : null;
    this.frame = new Frame(this.renderer, { samples: this.quality.msaa, paint: this.quality.paintRadius, smaa: this.quality.smaa, reversed: this.reversedDepth });
    this.occlusion = new OcclusionQueryPass(this.renderer.getContext(), this.reversedDepth);
    this.frame.occlusion = this.occlusion;
    if (overrides?.bloom !== undefined) this.frame.bloomEnabled = overrides.bloom;
    if (PATTERN_LITERAL_ENABLED) installCarPatternLiteral(this.renderer, this.frame.rtScene);
    this.shadows = this.quality.shadowSize > 0 ? new ShadowPass(this.quality.shadowSize, this.reversedDepth) : null;
    this.mirror = new MirrorPass(this.reversedDepth);
    if (overrides?.waterMirror !== undefined) this.mirror.enabled = overrides.waterMirror;
    this.sky = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 4), skyDomeMaterial());
    this.sky.frustumCulled = false;
    this.sky.renderOrder = 900;
    this.scene.add(this.sky);
    if (SKY_DEPTH_MASK_ENABLED && !(this.sky.material as THREE.Material).depthTest) {
      this.frame.connectSkyDepthMask(this.sky, this.scene, this.camera);
    }
    this.resize(canvas.clientWidth || window.innerWidth, canvas.clientHeight || window.innerHeight);
  }

  resize(cssW: number, cssH: number): void {
    this.cssW = Math.max(1, cssW);
    this.cssH = Math.max(1, cssH);
    this.renderer.setSize(this.cssW, this.cssH, false);
    this.camera.aspect = this.cssW / this.cssH;
    this.camera.updateProjectionMatrix();
  }

  /** Live render resolution multiplier (0.5..1.5) applied without page reload. */
  setRenderScale(scale: number): void {
    const s = Math.min(1.5, Math.max(0.5, scale));
    this.renderScale = s;
    const baseDpr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(baseDpr * s);
    this.resize(this.cssW, this.cssH);
  }

  getRenderScale(): number {
    return this.renderScale;
  }

  /** Live shadow cascade rebuild (0 / 512 / 1024 / 2048) without page reload. */
  setShadowQuality(level: 'off' | 'low' | 'med' | 'high'): void {
    const size = level === 'high' ? 2048 : level === 'med' ? 1024 : level === 'low' ? 512 : 0;
    const cur = this.shadows?.size ?? 0;
    this.quality.shadowSize = size;
    if (size === cur) return;
    if (this.shadows) {
      this.farFixBackup = this.shadows.farFixState();
      this.shadows.dispose();
      this.shadows = null;
    }
    if (size > 0) {
      const next = new ShadowPass(size, this.reversedDepth);
      if (this.farFixBackup.focus) next.fixFar(this.farFixBackup.focus, this.farFixBackup.reach);
      this.shadows = next;
    }
  }

  /** Live painterly brush radius (0 = off, 1 = soft, 2 = rich). */
  setPaintStyle(radius: 0 | 1 | 2): void {
    this.quality.paintRadius = radius;
    this.frame.paint = this.usePost ? radius : 0;
  }

  /** Live SMAA toggle. */
  setSmaa(on: boolean): void {
    this.quality.smaa = on;
    this.frame.smaa = on;
  }

  /** Live bloom pyramid toggle. */
  setBloom(on: boolean): void {
    this.frame.bloomEnabled = on;
  }

  /** Live planar water reflection pass toggle. */
  setWaterMirror(on: boolean): void {
    this.mirror.enabled = on;
  }

  captureStudioBackdrop(): { texture: THREE.Texture; exposure: number } | null {
    return this.frame.captureStudioBackdrop();
  }

  /** Place an object given its world position. */
  place(obj: THREE.Object3D, wx: number, wy: number, wz: number): void {
    obj.position.set(wx - this.origin.x, wy - this.origin.y, wz - this.origin.z);
  }

  onRebase(fn: (dx: number, dy: number, dz: number) => void): () => void {
    this.rebaseListeners.push(fn);
    return () => {
      const i = this.rebaseListeners.indexOf(fn);
      if (i >= 0) this.rebaseListeners.splice(i, 1);
    };
  }

  /**
   * Called at the start of every frame drawn, before the shadow maps: whatever sets itself out by the camera
   * (scene/crowns/crownView.ts). Returns the way to stop.
   */
  onFrame(fn: () => void): () => void {
    this.frameListeners.push(fn);
    return () => {
      const i = this.frameListeners.indexOf(fn);
      if (i >= 0) this.frameListeners.splice(i, 1);
    };
  }

  /** Move the render origin close to (wx, wy, wz) when it has drifted too far. Returns true if it moved. */
  maybeRebase(wx: number, wy: number, wz: number, limit = 1024): boolean {
    const dx = wx - this.origin.x;
    const dz = wz - this.origin.z;
    const dy = wy - this.origin.y;
    if (Math.abs(dx) < limit && Math.abs(dz) < limit && Math.abs(dy) < limit) return false;
    // snap to whole steps so world-space patterns keep their phase
    const snap = 256;
    const nx = Math.round(wx / snap) * snap;
    const ny = Math.round(wy / snap) * snap;
    const nz = Math.round(wz / snap) * snap;
    const sx = nx - this.origin.x;
    const sy = ny - this.origin.y;
    const sz = nz - this.origin.z;
    this.origin.x = nx;
    this.origin.y = ny;
    this.origin.z = nz;
    this.shadowFocus.set(this.shadowFocus.x - sx, this.shadowFocus.y - sy, this.shadowFocus.z - sz);
    if (this.farFixBackup.focus) {
      this.farFixBackup.focus.set(this.farFixBackup.focus.x - sx, this.farFixBackup.focus.y - sy, this.farFixBackup.focus.z - sz);
    }
    this.shadows?.rebase(sx, sy, sz);
    for (const fn of this.rebaseListeners) fn(sx, sy, sz);
    return true;
  }

  render(time: number): void {
    this.openingWeights?.prepare();
    const o = this.origin;
    const wrap = (v: number): number => ((v % NOISE_PERIOD) + NOISE_PERIOD) % NOISE_PERIOD;
    globals.uOriginOffset.value.set(wrap(o.x), wrap(o.y), wrap(o.z));
    globals.uTime.value = time;
    if (this.studio) {
      const st = this.studio;
      st.before();
      try {
        globals.uCamRange.value.set(st.camera.near, st.camera.far);
        this.renderer.info.reset();
        st.scene.updateMatrixWorld();
        this.frame.exposure = 1;
        this.frame.shafts = 0;
        this.frame.placeContrast = 1;
        this.frame.placeSaturation = 1;
        this.frame.night = 0;
        this.frame.paint = 0;
        this.frame.render(st.scene, st.camera, time, true);
      } finally {
        st.after();
      }
      if (this.afterFrame.length) {
        const fns = this.afterFrame.splice(0);
        for (const fn of fns) fn(this.renderer.domElement);
      }
      if (this.flushSubmission) this.renderer.getContext().flush();
      return;
    }
    globals.uCamRange.value.set(this.camera.near, this.camera.far);
    this.renderer.info.reset();
    for (const fn of this.frameListeners) fn();
    // The shadow maps and the screen draw the scene four times (two maps, the plants into the wide one again, the
    // screen), and the renderer would bring every matrix in it up to date each time: once is enough, nothing moving
    // between the passes (a third of the CPU's part of a frame went on it).
    const scene = this.scene;
    scene.updateMatrixWorld();
    const auto = scene.matrixWorldAutoUpdate;
    scene.matrixWorldAutoUpdate = false;
    try {
      if (this.shadows) {
        // the wide map sits a little ahead of the camera, where shadows are actually seen
        this.camera.getWorldDirection(this.fwd);
        this.fwd.y = 0;
        if (this.fwd.lengthSq() > 1e-6) this.fwd.normalize();
        this.shadowFar.copy(this.camera.position).addScaledVector(this.fwd, 55);
        this.shadows.render(this.renderer, scene, this.shadowFocus, this.shadowFar);
      }
      this.mirror.render(this.renderer, scene, this.camera, o.y);
      this.frame.exposure = this.exposure;
      this.frame.shafts = this.shafts;
      this.frame.placeContrast = this.placeContrast;
      this.frame.placeSaturation = this.placeSaturation;
      this.frame.night = this.night;
      this.frame.shaftColor.copy(this.shaftColor);
      this.frame.paint = this.usePost ? this.quality.paintRadius : 0;
      this.frame.render(scene, this.camera, time);
    } finally {
      scene.matrixWorldAutoUpdate = auto;
    }
    // (what wants the frame as it was drawn, once: a camera's shutter, docs/ND/PLAN.md — the canvas still holds it now)
    if (this.afterFrame.length) {
      const fns = this.afterFrame.splice(0);
      for (const fn of fns) fn(this.renderer.domElement);
    }
    // Submit completed draw/snapshot commands without a fence, wait or frame cap.
    if (this.flushSubmission) this.renderer.getContext().flush();
  }

  /** called once each, right after the next frame is drawn, with the canvas it is on (read it then: it is cleared after) */
  readonly afterFrame: ((canvas: HTMLCanvasElement) => void)[] = [];

  get stats(): { calls: number; triangles: number; geometries: number; textures: number; programs: number } {
    const i = this.renderer.info;
    return { calls: i.render.calls, triangles: i.render.triangles, geometries: i.memory.geometries, textures: i.memory.textures, programs: i.programs?.length ?? 0 };
  }
}

/** whether this GPU can draw a reversed depth buffer (EXT_clip_control on a WebGL 2 context): asked once, of a throwaway canvas */
function canReverseDepth(): boolean {
  try {
    if (typeof document === 'undefined') return false;
    const gl = document.createElement('canvas').getContext('webgl2');
    const ok = !!gl && !!gl.getExtension('EXT_clip_control');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return ok;
  } catch {
    return false;
  }
}
