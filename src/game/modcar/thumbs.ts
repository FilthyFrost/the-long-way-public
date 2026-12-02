/**
 * Pictures of the parts for the developer's parts bin: each model drawn once, small, in a cel look of its
 * own (flat colours by material name over the baked AO, a dark outline), from three-quarters in front and
 * above, on a clear ground. A second, small WebGL canvas: the game's renderer and its materials are not
 * touched. Asked for as tiles come into view, drawn a couple a frame.
 */
import * as THREE from 'three';
import { ThumbPng } from './thumbPng';

const COLOURS: Record<string, number> = {
  paint: 0xa3472e,
  paint_b: 0xd8cdb4,
  trim: 0x34302c,
  chrome: 0xdfe3e8,
  steel: 0x8d9299,
  alu: 0xbcc1c7,
  rubber: 0x2c2b2a,
  glass: 0xa9cfe0,
  glass_dark: 0x46545c,
  lens_head: 0xf3ecd6,
  lens_tail: 0xc0281f,
  lens_amber: 0xe48c2c,
  fabric: 0x9c8c74,
  leather: 0x7c4c2e,
  wood: 0x9c6c3c,
  plastic_int: 0x4c4642,
  gauge: 0xf0eadb,
  ceramic: 0xf4f1ea,
  rust: 0x8c4c28,
  emit: 0xfff3c4,
  cap_oil: 0xe0a024,
  cap_water: 0x2f6fc0,
};

const W = 176;
const H = 132;

interface Job {
  key: string;
  load: () => Promise<THREE.Object3D | null>;
  paint?: number;
  paint2?: number;
  done: ((url: string | null) => void)[];
}

export class PartThumbs {
  private readonly asyncPng = typeof location !== 'undefined' && new URLSearchParams(location.search).get('thumbasync') !== '0';
  private png: ThumbPng | null = null;
  private disposed = false;
  private renderer: THREE.WebGLRenderer | null = null;
  private failed = false;
  private readonly scene = new THREE.Scene();
  private readonly cam = new THREE.PerspectiveCamera(26, W / H, 0.01, 200);
  private readonly urls = new Map<string, string | null>();
  private readonly jobs = new Map<string, Job>();
  private readonly order: string[] = [];
  private busy = false;
  /** Handle for the deferred, off-frame icon draw. Keeping the renderer work out of the
   * interaction callback prevents a thumbnail from consuming the next frame's budget. */
  private idleHandle: number | null = null;
  private idleResolve: ((url: string | null) => void) | null = null;
  private warming = false;
  private readonly warmOwned = new Set<THREE.Material>();
  private warmTex: THREE.DataTexture | null = null;
  readonly prepareStats = { models: 0, failed: 0, completed: false, totalMs: 0, waitMaxMs: 0, reason: '' };
  private readonly toon = new Map<string, THREE.MeshToonMaterial>();
  private readonly ramp: THREE.DataTexture;
  private readonly ink: THREE.ShaderMaterial;

  constructor() {
    // three tones: the shadow side, the lit side, the highlight
    const d = new Uint8Array([92, 92, 92, 255, 178, 178, 178, 255, 255, 255, 255, 255]);
    this.ramp = new THREE.DataTexture(d, 3, 1, THREE.RGBAFormat);
    this.ramp.minFilter = THREE.NearestFilter;
    this.ramp.magFilter = THREE.NearestFilter;
    this.ramp.needsUpdate = true;
    // the outline: the back faces pushed out along their normals, a constant width on screen
    this.ink = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: { uWidth: { value: 0.0045 } },
      vertexShader: /* glsl */ `
        uniform float uWidth;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vec3 n = normalize(normalMatrix * normal);
          mv.xyz += n * uWidth * -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `void main() { gl_FragColor = vec4(0.17, 0.13, 0.10, 1.0); }`,
    });
    this.scene.add(new THREE.HemisphereLight(0xfff6e6, 0x5c4c3c, 1.6));
    const sun = new THREE.DirectionalLight(0xfff2dd, 2.4);
    sun.position.set(2, 4, 3);
    this.scene.add(sun);
  }

  /** a picture of the thing `load` gives (the same key asked again: the same picture); null when none can be drawn */
  request(key: string, load: () => Promise<THREE.Object3D | null>, done: (url: string | null) => void, paint?: number, paint2?: number): void {
    if (this.disposed) return;
    if (this.urls.has(key)) {
      done(this.urls.get(key) ?? null);
      return;
    }
    const j = this.jobs.get(key);
    if (j) {
      j.done.push(done);
      return;
    }
    this.jobs.set(key, { key, load, paint, paint2, done: [done] });
    this.order.push(key);
  }

  /** Let the game and input event finish before doing the small WebGL icon render.
   * The image is still produced by the exact same scene, camera and materials; only
   * the scheduling boundary changes. A bounded timeout prevents a hidden/background
   * tab from starving the parts bin forever. */
  private deferDraw(obj: THREE.Object3D | null, paint?: number, paint2?: number): Promise<string | null> {
    if (this.disposed) return Promise.resolve(null);
    if (typeof requestIdleCallback === 'function') {
      return new Promise(resolve => {
        this.idleResolve = resolve;
        this.idleHandle = requestIdleCallback(() => {
          this.idleHandle = null;
          this.idleResolve = null;
          if (this.disposed) return resolve(null);
          try { resolve(this.draw(obj, paint, paint2)); } catch { resolve(null); }
        }, { timeout: 1000 });
      });
    }
    // Test/embedded runtimes without an idle scheduler retain the original
    // microtask behavior; browsers with requestIdleCallback take the deferred
    // path above.
    try { return Promise.resolve(this.draw(obj, paint, paint2)); } catch { return Promise.resolve(null); }
  }

  /** draw waiting pictures (call every frame; burst > 1 skips idle-callback latency for active UI lists like workbench) */
  pump(burst = 1): void {
    if (this.disposed || this.busy || this.warming || !this.order.length) return;
    if (burst <= 1) {
      const key = this.order.shift()!;
      const job = this.jobs.get(key);
      if (!job) return;
      this.busy = true;
      void Promise.resolve()
        .then(() => (this.disposed ? null : job.load()))
        .then((obj) => (this.disposed ? null : this.deferDraw(obj, job.paint, job.paint2)))
        .catch(() => null)
        .then((url) => {
          if (this.disposed || this.jobs.get(key) !== job) return;
          this.urls.set(key, url);
          this.jobs.delete(key);
          for (const f of job.done) {
            try { f(url); } catch { /* a stale view must not strand other queued pictures */ }
          }
        })
        .finally(() => { this.busy = false; });
      return;
    }
    const batch: Job[] = [];
    while (batch.length < burst && this.order.length > 0) {
      const key = this.order.shift()!;
      const job = this.jobs.get(key);
      if (job) batch.push(job);
    }
    if (!batch.length) return;
    this.busy = true;
    void (async () => {
      for (const job of batch) {
        if (this.disposed) break;
        let url: string | null = null;
        try {
          const obj = await job.load();
          if (!this.disposed) url = await this.draw(obj, job.paint, job.paint2);
        } catch {
          url = null;
        }
        if (this.disposed || this.jobs.get(job.key) !== job) continue;
        this.urls.set(job.key, url);
        this.jobs.delete(job.key);
        for (const f of job.done) {
          try { f(url); } catch { /* a stale view must not strand other queued pictures */ }
        }
      }
    })().finally(() => {
      this.busy = false;
    });
  }

  /** Loading only: render already-loaded exact source models through this same icon pipeline.
   * No image readback/cache publication; actual model attribute/skin/morph/map layouts are retained. */
  async prepare(models: readonly THREE.Object3D[]): Promise<void> {
    if (this.disposed || this.warming || this.busy) return;
    this.warming = true;
    const started = performance.now();
    try {
      const renderer = this.ensure();
      if (!renderer) { this.prepareStats.reason = 'no-context'; return; }
      for (const model of models) {
        if (this.disposed) { this.prepareStats.reason = 'disposed'; return; }
        if (performance.now() - started >= 30000) { this.prepareStats.reason = 'loading-budget'; return; }
        const previousChildren = new Set(this.scene.children);
        try {
          await this.draw(model, undefined, undefined, true);
          const waitStarted = performance.now();
          const reason = await this.waitSubmitted(renderer);
          this.prepareStats.waitMaxMs = Math.max(this.prepareStats.waitMaxMs, performance.now() - waitStarted);
          if (reason) { this.prepareStats.reason = reason; return; }
          this.prepareStats.models++;
        } catch { this.prepareStats.failed++; }
        finally { for (const child of [...this.scene.children]) if (!previousChildren.has(child)) this.scene.remove(child); }
      }
      if (!this.disposed && !this.warmTex && typeof (renderer as { getContext?: unknown }).getContext === 'function') {
        const ownLookReason = await this.warmOwnLook(renderer);
        if (ownLookReason) { this.prepareStats.reason = ownLookReason; return; }
      }
      this.prepareStats.completed = !this.disposed;
    } finally {
      this.prepareStats.totalMs = performance.now() - started;
      this.warming = false;
    }
  }

  /** Warm & retain representative ownLook MeshToonMaterial variants (map, vertexColors, plain DoubleSide)
   * on the thumbnail renderer until dispose() so onMaterialDispose does not evict their WebGLPrograms. */
  private async warmOwnLook(renderer: THREE.WebGLRenderer): Promise<string> {
    this.warmTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat);
    this.warmTex.colorSpace = THREE.SRGBColorSpace;
    this.warmTex.needsUpdate = true;
    const group = new THREE.Group();
    const geos: THREE.BufferGeometry[] = [];
    const addVariant = (withMap: boolean, withColor: boolean): void => {
      const geo = new THREE.BoxGeometry(0.1, 0.1, 0.1);
      if (withColor) {
        const count = geo.getAttribute('position').count;
        geo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(count * 3).fill(1), 3));
      }
      const mat = new THREE.MeshToonMaterial({
        map: withMap ? this.warmTex : null,
        vertexColors: !withMap && withColor,
        color: 0xffffff,
        gradientMap: this.ramp,
        side: THREE.DoubleSide,
      });
      this.warmOwned.add(mat);
      const mesh = new THREE.Mesh(geo, mat);
      const line = new THREE.Mesh(geo, this.ink);
      line.matrixAutoUpdate = false;
      mesh.add(line);
      geos.push(geo);
      group.add(mesh);
    };
    addVariant(true, false);
    addVariant(false, true);
    addVariant(false, false);

    const previousChildren = new Set(this.scene.children);
    const box = new THREE.Box3(new THREE.Vector3(-0.05, -0.05, -0.05), new THREE.Vector3(0.05, 0.05, 0.05));
    try {
      this.scene.add(group);
      this.shoot(renderer, box, true);
      const waitStarted = performance.now();
      const reason = await this.waitSubmitted(renderer);
      this.prepareStats.waitMaxMs = Math.max(this.prepareStats.waitMaxMs, performance.now() - waitStarted);
      if (reason && reason !== 'no-fence') return reason;
      return '';
    } catch {
      this.prepareStats.failed++;
      return '';
    } finally {
      for (const child of [...this.scene.children]) if (!previousChildren.has(child)) this.scene.remove(child);
      for (const g of geos) g.dispose();
    }
  }

  /** Poll completion without blocking; unsupported/failed fences safely abandon warmup. */
  private async waitSubmitted(renderer: THREE.WebGLRenderer): Promise<string> {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    if (!gl.fenceSync) return 'no-fence';
    const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!fence) return 'no-fence';
    const deadline = performance.now() + 10000;
    try {
      gl.flush();
      while (!this.disposed) {
        const result = gl.clientWaitSync(fence, 0, 0);
        if (result === gl.ALREADY_SIGNALED || result === gl.CONDITION_SATISFIED) return '';
        if (result === gl.WAIT_FAILED || gl.isContextLost()) return 'fence-failed';
        if (performance.now() >= deadline) return 'fence-timeout';
        await new Promise<void>(resolve => setTimeout(resolve, 0));
      }
      return 'disposed';
    } finally { gl.deleteSync(fence); }
  }

  get snapshotStats(): ThumbPng['stats'] | null { return this.png?.stats ?? null; }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true; this.png?.dispose();
    this.idleResolve?.(null);
    this.idleResolve = null;
    if (this.idleHandle !== null && typeof cancelIdleCallback === 'function') cancelIdleCallback(this.idleHandle);
    this.idleHandle = null;
    this.jobs.clear(); this.order.length = 0; this.urls.clear();
    this.renderer?.dispose(); this.renderer = null;
    for (const material of this.toon.values()) material.dispose();
    for (const material of this.warmOwned) material.dispose();
    this.warmOwned.clear();
    this.warmTex?.dispose();
    this.warmTex = null;
    this.toon.clear(); this.ramp.dispose(); this.ink.dispose();
  }

  private ensure(): THREE.WebGLRenderer | null {
    if (this.renderer || this.failed) return this.renderer;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
      r.setPixelRatio(1);
      r.setSize(W, H, false);
      r.setClearColor(0x000000, 0);
      r.outputColorSpace = THREE.SRGBColorSpace;
      this.renderer = r;
    } catch {
      this.failed = true;
    }
    return this.renderer;
  }

  private material(name: string, vc: boolean, paint?: number, paint2?: number): THREE.MeshToonMaterial {
    const base = name.replace(/^car:/, '').replace(/\.\d+$/, '');
    // (a second colour of its own for paint_b: an item's two; else paint_b takes the paint too)
    const colour = base === 'paint_b' && paint2 !== undefined ? paint2 : (base === 'paint' || base === 'paint_b') && paint !== undefined ? paint : (COLOURS[base] ?? 0x9a8e80);
    const key = `${colour}:${vc}`;
    let m = this.toon.get(key);
    if (!m) {
      m = new THREE.MeshToonMaterial({ color: colour, gradientMap: this.ramp, vertexColors: vc });
      this.toon.set(key, m);
    }
    return m;
  }

  private draw(obj: THREE.Object3D | null, paint?: number, paint2?: number, prepareOnly = false): string | null | Promise<string | null> {
    const r = this.ensure();
    if (!r || !obj) return null;
    const root = obj.clone(true);
    const meshes: THREE.Mesh[] = [];
    root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    const outlines: THREE.Mesh[] = [];
    for (const mesh of meshes) {
      const names = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map((m) => m?.name ?? '');
      const kept = mesh.userData.mat as string[] | undefined;
      const vc = !!mesh.geometry.getAttribute('color');
      if (mesh.userData.ownLook) {
        // (a mesh with a look of its own — a fish, assets.ts registerItemModels — keeps its painted skin on the toon look)
        const src = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.ShaderMaterial;
        const map = (src.uniforms?.uMap?.value as THREE.Texture | null) ?? null;
        mesh.material = new THREE.MeshToonMaterial({ map, vertexColors: !map && vc, color: 0xffffff, gradientMap: this.ramp, side: THREE.DoubleSide });
        if (prepareOnly) this.warmOwned.add(mesh.material);
      } else {
        const mats = names.map((n, i) => this.material(kept?.[i] ?? n, vc, paint, paint2));
        mesh.material = Array.isArray(mesh.material) ? mats : mats[0];
      }
      const line = new THREE.Mesh(mesh.geometry, this.ink);
      line.matrixAutoUpdate = false;
      outlines.push(line);
      mesh.add(line);
    }
    root.updateMatrixWorld(true);
    // (framed on what shows: a model's hidden helpers stay out of it)
    const box = new THREE.Box3();
    const part = new THREE.Box3();
    for (const mesh of meshes) {
      let shown = true;
      for (let p: THREE.Object3D | null = mesh; p && shown; p = p.parent) shown = p.visible;
      if (!shown) continue;
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      box.union(part.copy(mesh.geometry.boundingBox!).applyMatrix4(mesh.matrixWorld));
    }
    if (box.isEmpty()) return null;
    // (a thing far longer than it is thick — a fishing rod — is drawn thicker in its picture, or it would be a hair across
    // the tile: its two short sides brought up to a sixth of its length, about its own middle)
    {
      const sz = box.getSize(new THREE.Vector3());
      const dims = [sz.x, sz.y, sz.z];
      const long = Math.max(...dims);
      const mid = [...dims].sort((a, b) => a - b)[1];
      if (long > 10 * Math.max(1e-4, mid)) {
        const k = (long / 6) / Math.max(1e-4, mid);
        const c0 = box.getCenter(new THREE.Vector3());
        const s = new THREE.Vector3(sz.x === long ? 1 : k, sz.y === long ? 1 : k, sz.z === long ? 1 : k);
        const wrap = new THREE.Group();
        wrap.position.copy(c0);
        wrap.scale.copy(s);
        root.position.sub(c0);
        wrap.add(root);
        wrap.updateMatrixWorld(true);
        box.makeEmpty();
        for (const mesh of meshes) box.union(part.copy(mesh.geometry.boundingBox!).applyMatrix4(mesh.matrixWorld));
        this.scene.add(wrap);
        const url = this.shoot(r, box, prepareOnly);
        this.scene.remove(wrap);
        for (const l of outlines) l.removeFromParent();
        return url;
      }
    }
    this.scene.add(root);
    const url = this.shoot(r, box, prepareOnly);
    this.scene.remove(root);
    for (const l of outlines) l.removeFromParent();
    return url;
  }

  /** the picture of what is in the scene now, framed on `box` */
  private shoot(r: THREE.WebGLRenderer, box: THREE.Box3, prepareOnly = false): string | null | Promise<string | null> {
    const c = box.getCenter(new THREE.Vector3());
    const radius = Math.max(0.05, box.getSize(new THREE.Vector3()).length() / 2);
    // from three-quarters in front, on its right, a little above
    const dir = new THREE.Vector3(0.78, 0.46, 0.62).normalize();
    const dist = (radius / Math.sin(THREE.MathUtils.degToRad(this.cam.fov / 2))) * 0.92;
    this.cam.position.copy(c).addScaledVector(dir, dist);
    this.cam.near = Math.max(0.01, dist - radius * 2);
    this.cam.far = dist + radius * 2;
    this.cam.lookAt(c);
    this.cam.updateProjectionMatrix();
    this.ink.uniforms.uWidth.value = 0.0035;
    r.render(this.scene, this.cam);
    if (prepareOnly) return null;
    if (this.asyncPng) return (this.png ??= new ThumbPng()).capture(r.domElement);
    return r.domElement.toDataURL('image/png');
  }
}
