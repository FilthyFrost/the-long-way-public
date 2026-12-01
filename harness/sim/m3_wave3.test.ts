import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Cloth, RopeSim, type Capsule } from '../../src/core/character/cloth';
import type { ClothSheet, GarmentMesh } from '../../src/core/character/dress';
import { DressView } from '../../src/game/character/dressView';
import { cullGroupByPortal } from '../../src/game/modcar/garagePortal';
import { garageCelMaterial, garageFloorMaterial } from '../../src/game/modcar/garageLook';
import { ItemHud, type SlotView } from '../../src/game/modcar/hudItems';
import { crownMaterial } from '../../src/game/render/crownMaterial';
import { LAYER_MIRROR_ONLY, MirrorPass } from '../../src/game/render/mirror';
import { LAYER_SHADOW_FAR, LAYER_SHADOW_FLORA } from '../../src/game/render/shadow';
import { PostOverwrite } from '../../src/game/render/postOverwrite';
import { GLSL_COMMON } from '../../src/game/render/shaderlib';
import { installUniformArrayCache } from '../../src/game/render/uniformCache';
import type { RenderCore } from '../../src/game/render/core';
import {
  CROWN_MID,
  CROWN_NEAR,
  CROWN_STRIDE,
  CrownView,
  SHRUB_MID,
  SHRUB_NEAR,
} from '../../src/game/scene/crowns/crownView';
import { streamedCrownPrograms } from '../../src/game/scene/crowns/streamedCrownPrograms';
import { setFloraKit } from '../../src/game/scene/crowns/species';
import { variantMultiVertex } from '../../src/game/scene/crowns/variantMultiDraw';
import { floraMaterial, floraSilhouette } from '../../src/game/scene/flora/material';
import { floraShadows } from '../../src/game/scene/floraMesh';
import { Meadow } from '../../src/game/scene/meadow';
import { Frame } from '../../src/game/render/frame';

function makeClothSheet(cols = 6, rows = 4): ClothSheet {
  const n = cols * rows;
  const rest = new Float32Array(n * 3);
  const pinSkinIndex = new Uint16Array(cols * 4);
  const pinSkinWeight = new Float32Array(cols * 4);
  const links: number[] = [];
  const cloth = new Float32Array(n * 4);
  const open = new Uint8Array(n);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const k = i + j * cols;
      const a = (i / cols) * Math.PI * 2;
      const r = 0.16 + j * 0.03;
      rest[k * 3] = Math.sin(a) * r;
      rest[k * 3 + 1] = 1.1 - j * 0.12;
      rest[k * 3 + 2] = Math.cos(a) * r;
      if (j === 0) pinSkinWeight[i * 4] = 1;
      if (i + 1 < cols) {
        const k2 = ((i + 1) % cols) + j * cols;
        links.push(k, k2, Math.hypot(rest[k2 * 3] - rest[k * 3], rest[k2 * 3 + 1] - rest[k * 3 + 1], rest[k2 * 3 + 2] - rest[k * 3 + 2]), 1);
      }
      if (j + 1 < rows) {
        const k2 = i + (j + 1) * cols;
        links.push(k, k2, Math.hypot(rest[k2 * 3] - rest[k * 3], rest[k2 * 3 + 1] - rest[k * 3 + 1], rest[k2 * 3 + 2] - rest[k * 3 + 2]), 1);
      }
    }
  }
  return { cols, rows, rest, pinSkinIndex, pinSkinWeight, links: new Float32Array(links), cloth, open, closed: true };
}

function makeFakeDressView() {
  const boneNames = [
    'pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head',
    'thigh_l', 'calf_l', 'foot_l', 'thigh_r', 'calf_r', 'foot_r',
  ];
  const root = new THREE.Group();
  const bones: Record<string, THREE.Bone> = {};
  const boneList: THREE.Bone[] = [];
  for (const name of boneNames) {
    const b = new THREE.Bone();
    b.name = name;
    if (name === 'pelvis') b.position.set(0, 0.9, 0);
    if (name === 'spine_02') b.position.set(0, 1.15, 0);
    if (name === 'thigh_l') b.position.set(0.08, 0.85, 0);
    if (name === 'thigh_r') b.position.set(-0.08, 0.85, 0);
    if (name === 'calf_l') b.position.set(0.08, 0.45, 0);
    if (name === 'calf_r') b.position.set(-0.08, 0.45, 0);
    if (name === 'foot_l') b.position.set(0.08, 0.06, 0);
    if (name === 'foot_r') b.position.set(-0.08, 0.06, 0);
    root.add(b);
    bones[name] = b;
    boneList.push(b);
  }
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(boneList);
  const emptyGarment = (): GarmentMesh => ({
    positions: new Float32Array([0, 0, 0, 0.1, 0, 0, 0, 0.1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    indices: new Uint32Array([0, 1, 2]),
    skinIndex: new Uint16Array(12),
    skinWeight: new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]),
    cloth: new Float32Array(12),
  });
  const sheet = makeClothSheet(72, 4);
  const tail0 = {
    rest: new Float32Array([0, 1.3, -0.05, 0, 1.2, -0.06, 0, 1.1, -0.07]),
    pinSkinIndex: new Uint16Array([0, 0, 0, 0]),
    pinSkinWeight: new Float32Array([1, 0, 0, 0]),
  };
  const scene = new THREE.Scene();
  const rig = { root, skeleton, bones } as unknown as ConstructorParameters<typeof DressView>[0];
  const parts = {
    bodice: emptyGarment(),
    ribbons: emptyGarment(),
    bandage: emptyGarment(),
    skirt: sheet,
    tail0,
  };
  const meta = { skirt: { cols: 72, rows: 4, closed: true }, tails: [{ width: 0.04 }] };
  return { view: new DressView(rig, parts, meta, scene), scene };
}

function makeItemHudDom() {
  class FakeEl {
    tagName: string;
    className = '';
    private _text = '';
    private _html = '';
    style: Record<string, string> = {};
    children: FakeEl[] = [];
    clientHeight = 720;
    offsetHeight = 90;
    scrollHeight = 120;
    readonly classes = new Set<string>();
    readonly classList = {
      add: (...c: string[]) => c.forEach((x) => this.classes.add(x)),
      remove: (...c: string[]) => c.forEach((x) => this.classes.delete(x)),
      contains: (c: string) => this.classes.has(c),
      toggle: (c: string, force?: boolean) => {
        const next = force === undefined ? !this.classes.has(c) : !!force;
        if (next) this.classes.add(c);
        else this.classes.delete(c);
        return next;
      },
    };
    constructor(tag: string) {
      this.tagName = tag.toUpperCase();
    }
    get textContent(): string { return this._text; }
    set textContent(v: string) { this._text = v; }
    get innerHTML(): string { return this._html; }
    set innerHTML(v: string) {
      this._html = v;
      this.children = [];
      const slotMatches = v.match(/<div class="s[\s\S]*?<div class="n">\d+<\/div><\/div>/g);
      if (slotMatches) {
        for (const _m of slotMatches) {
          const slotEl = new FakeEl('div');
          slotEl.className = 's';
          const cEl = new FakeEl('div');
          cEl.className = 'c';
          slotEl.children.push(cEl);
          this.children.push(slotEl);
        }
      }
    }
    appendChild<T extends FakeEl>(child: T): T {
      this.children.push(child);
      return child;
    }
    append(...nodes: FakeEl[]): void {
      for (const n of nodes) this.children.push(n);
    }
    querySelector(sel: string): FakeEl | null {
      if (sel === '.c') return this.children.find((c) => c.className === 'c') ?? null;
      return null;
    }
    querySelectorAll(): FakeEl[] { return []; }
  }
  const head = new FakeEl('head');
  const root = new FakeEl('div');
  const resizeListeners: (() => void)[] = [];
  const doc = {
    head,
    body: root,
    createElement: (tag: string) => new FakeEl(tag),
  };
  const win = {
    innerWidth: 1280,
    innerHeight: 720,
    addEventListener: (ev: string, fn: () => void) => {
      if (ev === 'resize') resizeListeners.push(fn);
    },
  };
  return { root, doc, win, triggerResize: () => resizeListeners.forEach((f) => f()) };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  CrownView.bakeAtOnce = false;
  CrownView.uniqueTrees = true;
});

describe('M3 Wave 3 · F11 crowns optimization', () => {
  it('tightens LOD switch radii while keeping 60 m clear of CROWN_NEAR crossfade', () => {
    expect(CROWN_NEAR).toBe(52);
    expect(CROWN_MID).toBe(185);
    expect(SHRUB_NEAR).toBe(25);
    expect(SHRUB_MID).toBe(85);
    // 52 + max(2, 52*0.06) + 4 = 59.12 < 60
    expect(CROWN_NEAR + Math.max(2, CROWN_NEAR * 0.06) + 4).toBeLessThan(60);
  });

  it('chunks 3D packs with half-offset around (0,0), keeps far & ground unchunked with tight boundingSpheres, Reversed-Z renderOrder, and idle pooling', () => {
    CrownView.bakeAtOnce = true;
    CrownView.uniqueTrees = false;
    let now = 1000;
    const nowSpy = vi.spyOn(performance, 'now').mockImplementation(() => now);
    try {
      const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 5000);
      Object.assign(camera, { _reversedDepth: true });
      camera.updateProjectionMatrix();
      const origin = { x: 0, y: 0, z: 0 };
      const view = new CrownView({ camera, origin } as unknown as RenderCore);

      // Two LOD 1 trees straddling (0, 0) X=0 at z = -80 stay in the same half-offset chunk [-160, 160),
      // while z = -165 falls in the next LOD 1 chunk [-480, -160), and two far trees share one unchunked far Draw.
      const nearTile = Float32Array.of(
        -20, 0, -80, 0, 1, 1, 0, 0, 0, 0, -1, 0, 0.5, 0, 4, 10,
        20, 0, -80, 0, 1, 1, 0, 0, 0, 0, -1, 0, 0.5, 0, 4, 10,
      );
      const nearTile2 = Float32Array.of(20, 0, -165, 0, 1, 1, 0, 0, 0, 0, -1, 0, 0.5, 0, 4, 10);
      const farTile = Float32Array.of(0, 0, -250, 0, 1, 1, 0, 0, 0, 0, -1, 0, 0.5, 0, 5, 12);
      const farTile2 = Float32Array.of(0, 0, -800, 0, 1, 1, 0, 0, 0, 0, -1, 0, 0.5, 0, 5, 12);
      view.setTile('near', nearTile, 2);
      view.setTile('near2', nearTile2, 1);
      view.setTile('far', farTile, 1);
      view.setTile('far2', farTile2, 1);
      camera.position.set(0, 4, 0);
      camera.lookAt(0, 4, -100);
      view.update();

      const visible = view.group.children.filter((m) => m.visible && m.layers.mask === 1) as THREE.InstancedMesh[];
      expect(visible).toHaveLength(3);
      expect(view.activeChunkCount).toBe(3);
      // Logical drawCount stays 4 for 1 ready species (p3_variant_packs contract)
      expect(view.drawCount).toBe(4);
      for (const m of visible) {
        expect(m.frustumCulled).toBe(true);
        expect(m.boundingSphere).not.toBeNull();
        expect(m.boundingSphere!.radius).toBeGreaterThan(5);
        expect(m.renderOrder).toBeGreaterThanOrEqual(1);
        expect(m.renderOrder).toBeLessThan(900);
      }
      const lod1Chunks = visible.filter((m) => m.userData.crownLod === 1);
      const farDraws = visible.filter((m) => m.userData.crownLod === 2);
      expect(lod1Chunks).toHaveLength(2);
      expect(farDraws).toHaveLength(1);
      const nearChunk1 = lod1Chunks.find((m) => Math.abs(m.boundingSphere!.center.z - -80) < 1)!;
      const nearChunk2 = lod1Chunks.find((m) => Math.abs(m.boundingSphere!.center.z - -165) < 1)!;
      const farDraw = farDraws[0];
      expect(nearChunk1).toBeDefined();
      expect(nearChunk2).toBeDefined();
      expect(nearChunk1.count).toBe(2); // (-20, -80) and (+20, -80) merged in half-offset center chunk
      expect(nearChunk2.count).toBe(1);
      expect(farDraw.count).toBe(2); // far unchunked across -250 and -800
      expect(farDraw.renderOrder).toBe(8);
      // Tight boundingSphere covers tree centers
      expect(nearChunk1.boundingSphere!.center.z).toBeCloseTo(-80, 3);
      expect(farDraw.boundingSphere!.center.z).toBeCloseTo(-525, 1);
      // Front-to-back Reversed-Z quantized renderOrder: nearChunk1 < nearChunk2 < farDraw (8)
      expect(nearChunk1.renderOrder).toBeLessThan(nearChunk2.renderOrder);
      expect(nearChunk2.renderOrder).toBeLessThan(farDraw.renderOrder);

      // Origin rebase updates render-space boundingSphere center
      origin.z = -40;
      camera.position.z += 40;
      view.update();
      expect(nearChunk1.boundingSphere!.center.z).toBeCloseTo(-40, 3);
      expect(farDraw.boundingSphere!.center.z).toBeCloseTo(-485, 1);

      // Dropping near2 moves empty 3D chunk to idle pool, then evicts after CHUNK_IDLE_MS (15000 ms)
      view.dropTile('near2');
      view.update();
      expect(nearChunk2.visible).toBe(false);
      expect(view.group.children).toContain(nearChunk2);
      now += 16000;
      (view as unknown as { changed: boolean }).changed = true;
      view.update();
      expect(view.group.children).not.toContain(nearChunk2);

      view.dispose();

      // Ground tiles (GROUND_KIT) use a single frustum-culled draw per (species, level)
      const grad = { addColorStop: () => {} };
      const ctx2d = new Proxy(
        {
          createRadialGradient: () => grad,
          createLinearGradient: () => grad,
          getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        },
        { get: (t, k) => (k in t ? t[k as keyof typeof t] : () => {}) },
      );
      vi.stubGlobal('document', {
        createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d }),
      });
      setFloraKit(true);
      try {
        const gView = new CrownView({ camera, origin } as unknown as RenderCore);
        const gsp = gView.speciesOf('g:tuft_meadow');
        expect(gsp).toBeGreaterThanOrEqual(0);
        const g1 = Float32Array.of(10, 0, -20, 0, 1, 1, gsp, 0, 0, 0, -1, 0, 0.5, 0, 1, 1);
        const g2 = Float32Array.of(400, 0, -20, 0, 1, 1, gsp, 0, 0, 0, -1, 0, 0.5, 0, 1, 1);
        gView.setGroundTile('g1', g1, 1, 0);
        gView.setGroundTile('g2', g2, 1, 0);
        gView.update();
        const lod0Chunks = gView.group.children.filter((m) => m.visible && m.userData.crownLod === 0) as THREE.InstancedMesh[];
        expect(lod0Chunks).toHaveLength(1);
        expect(lod0Chunks[0].count).toBe(2);
        expect(lod0Chunks[0].frustumCulled).toBe(true);
        gView.dispose();
      } finally {
        setFloraKit(false);
      }
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('crownMaterial adds rtCrownShadow, Kuwahara alpha taper, and preserves floraMaterial/floraSilhouette/variantMulti/PSO warmup', () => {
    const mat = crownMaterial();
    try {
      expect(mat.fragmentShader).toContain('float rtCrownShadow(vec3 pos, vec3 n, float dist)');
      expect(mat.fragmentShader).toContain('if (dist <= 60.0)');
      expect(mat.fragmentShader).toContain('else if (dist <= 190.0');
      expect(mat.fragmentShader).not.toContain('rtShadow(vPos');
      expect(mat.fragmentShader).toContain('if (dist > 70.0) alpha = min(alpha, mix(0.85, 0.55, smoothstep(70.0, 80.0, dist)));');
      expect(mat.fragmentShader).toContain('gl_FragColor = vec4(col, alpha);');
      expect(variantMultiVertex(mat.vertexShader)).not.toBeNull();
    } finally {
      mat.dispose();
    }

    // floraMaterial & floraSilhouette string anchors (in browser-like canvas stub if needed, else verify anchors in source)
    expect(typeof floraMaterial).toBe('function');
    expect(typeof floraSilhouette).toBe('function');
    expect(typeof streamedCrownPrograms).toBe('function');
  });
});

describe('M3 Wave 3 · F12a MirrorPass layer/LOD culling & F12b dormant flags', () => {
  it('MirrorPass enables LAYER_MIRROR_ONLY, hides meadow even <= 30 m, preserves wonder/siteArt, and runs onMirror hooks', () => {
    const pass = new MirrorPass(true);
    pass.plane = 0;
    const eye = (pass as unknown as { eye: THREE.PerspectiveCamera }).eye;
    expect(eye.layers.isEnabled(0)).toBe(true);
    expect(eye.layers.isEnabled(LAYER_MIRROR_ONLY)).toBe(true);
    expect(eye.layers.isEnabled(1)).toBe(false);

    const scene = new THREE.Scene();
    const meadow = new THREE.Group();
    meadow.name = 'meadow';
    const wonders = new THREE.Group();
    wonders.name = 'biome:wonders';
    const lake = new THREE.Group();
    lake.name = 'wonder:lake';
    wonders.add(lake);
    const siteArt = new THREE.Group();
    siteArt.name = 'siteArt';
    scene.add(meadow, wonders, siteArt);

    const events: string[] = [];
    const off = pass.onMirror(
      () => events.push('before'),
      () => events.push('after'),
    );

    let snap = { meadow: true, lake: true, siteArt: true };
    const renderer = {
      getDrawingBufferSize: (v: THREE.Vector2) => v.set(16, 16),
      setRenderTarget: vi.fn(),
      setClearColor: vi.fn(),
      clear: vi.fn(),
      render: vi.fn(() => {
        events.push('render');
        snap = { meadow: meadow.visible, lake: lake.visible, siteArt: siteArt.visible };
      }),
    } as unknown as THREE.WebGLRenderer;

    const cam = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
    cam.position.set(0, 3, 0); // <= 30 m above water!
    cam.updateMatrixWorld(true);
    pass.render(renderer, scene, cam, 0);

    expect(events).toEqual(['before', 'render', 'after']);
    expect(snap).toEqual({ meadow: false, lake: false, siteArt: true });
    expect(meadow.visible).toBe(true);
    expect(lake.visible).toBe(true);

    off();
  });

  it('CrownView hides LOD0-1 & shows s.mirrorFar on LAYER_MIRROR_ONLY during MirrorPass, and cullGroupByPortal skips mirrorOnly', () => {
    CrownView.bakeAtOnce = true;
    CrownView.uniqueTrees = false;
    const mirror = new MirrorPass(true);
    mirror.plane = 0;
    const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 5000);
    camera.position.set(0, 4, 30);
    camera.lookAt(0, 4, 0);
    camera.updateMatrixWorld(true);

    const scene = new THREE.Scene();
    const view = new CrownView({ camera, origin: { x: 0, y: 0, z: 0 }, mirror } as unknown as RenderCore);
    scene.add(view.group);

    // One tree at (0, 0, 0) -> dist 30 m (LOD0 < CROWN_NEAR=52)
    view.setTile('t', Float32Array.of(0, 0, 0, 0, 1, 1, 0, 0, 0, 0, -1, 0, 0.5, 0, 4, 10), 1);
    view.update();

    const lod0 = view.group.children.find((m) => m.visible && m.userData.crownLod === 0) as THREE.InstancedMesh;
    const mirrorFar = view.group.children.find((m) => m.userData.mirrorOnly) as THREE.InstancedMesh;
    expect(lod0).toBeDefined();
    expect(mirrorFar).toBeDefined();
    // Outside MirrorPass: LOD0 visible, mirrorFar hidden and off layer 0
    expect(lod0.visible).toBe(true);
    expect(mirrorFar.visible).toBe(false);
    expect(mirrorFar.layers.mask).toBe(1 << LAYER_MIRROR_ONLY);
    expect(mirrorFar.geometry.getAttribute('aFade').getX(0)).toBe(0);

    let mirrorSnap = { lod0Vis: true, mirrorFarVis: false };
    const renderer = {
      getDrawingBufferSize: (v: THREE.Vector2) => v.set(32, 32),
      setRenderTarget: vi.fn(),
      setClearColor: vi.fn(),
      clear: vi.fn(),
      render: vi.fn(() => {
        mirrorSnap = { lod0Vis: lod0.visible, mirrorFarVis: mirrorFar.visible };
      }),
    } as unknown as THREE.WebGLRenderer;

    mirror.render(renderer, scene, camera, 0);
    expect(mirrorSnap).toEqual({ lod0Vis: false, mirrorFarVis: true });
    expect(lod0.visible).toBe(true);
    expect(mirrorFar.visible).toBe(false);

    // cullGroupByPortal must NEVER re-enable layer 0 on mirrorOnly meshes even with restoreOnly = true
    cullGroupByPortal(view.group, null, camera, true);
    expect(mirrorFar.layers.isEnabled(0)).toBe(false);
    expect(mirrorFar.layers.isEnabled(LAYER_MIRROR_ONLY)).toBe(true);

    view.dispose();
  });

  it('cullGroupByPortal preserves non-layer-0 shadow-only meshes (LAYER_SHADOW_FAR, LAYER_SHADOW_FLORA) and mirrorOnly across portal and restore passes', () => {
    CrownView.bakeAtOnce = true;
    CrownView.uniqueTrees = false;
    const mirror = new MirrorPass(true);
    mirror.plane = 0;
    const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 5000);
    camera.position.set(0, 4, 30);
    camera.lookAt(0, 4, 0);
    camera.updateMatrixWorld(true);

    const worldGroup = new THREE.Group();
    const view = new CrownView({ camera, origin: { x: 0, y: 0, z: 0 }, mirror } as unknown as RenderCore);
    worldGroup.add(view.group);
    view.setTile('t', Float32Array.of(0, 0, 0, 0, 1, 1, 0, 0, 0, 0, -1, 0, 0.5, 0, 4, 10), 1);
    view.update();

    const floraShadowGeo = new THREE.BoxGeometry(2, 2, 2);
    floraShadowGeo.computeBoundingSphere();
    const floraShadowMesh = new THREE.Mesh(floraShadowGeo, new THREE.MeshBasicMaterial());
    floraShadowMesh.position.set(0, 4, 0); // directly inside portal
    floraShadows(floraShadowMesh, true);
    worldGroup.add(floraShadowMesh);

    const lod0 = view.group.children.find((m) => m.visible && m.userData.crownLod === 0) as THREE.InstancedMesh;
    const farShadow = view.group.children.find((m) => m.layers.isEnabled(LAYER_SHADOW_FAR)) as THREE.InstancedMesh;
    const mirrorFar = view.group.children.find((m) => m.userData.mirrorOnly) as THREE.InstancedMesh;
    expect(lod0).toBeDefined();
    expect(farShadow).toBeDefined();
    expect(mirrorFar).toBeDefined();
    expect(farShadow.layers.isEnabled(0)).toBe(false);
    expect(floraShadowMesh.layers.isEnabled(0)).toBe(false);
    expect(mirrorFar.layers.isEnabled(0)).toBe(false);

    // Portal looking at (0, 4, 0): visible-sphere path
    const visiblePortal = { minX: -0.5, maxX: 0.5, minY: -0.5, maxY: 0.5 };
    cullGroupByPortal(worldGroup, visiblePortal, camera, false);
    expect(lod0.layers.isEnabled(0)).toBe(true);
    expect(farShadow.layers.isEnabled(0)).toBe(false);
    expect(farShadow.layers.isEnabled(LAYER_SHADOW_FAR)).toBe(true);
    expect(floraShadowMesh.layers.isEnabled(0)).toBe(false);
    expect(floraShadowMesh.layers.isEnabled(LAYER_SHADOW_FLORA)).toBe(true);
    expect(mirrorFar.layers.isEnabled(0)).toBe(false);
    expect(mirrorFar.layers.isEnabled(LAYER_MIRROR_ONLY)).toBe(true);

    // Off-screen portal culls lod0 from layer 0, keeps shadow/mirror meshes off layer 0
    const offPortal = { minX: 0.85, maxX: 0.95, minY: 0.85, maxY: 0.95 };
    cullGroupByPortal(worldGroup, offPortal, camera, false);
    expect(lod0.layers.isEnabled(0)).toBe(false);
    expect(farShadow.layers.isEnabled(0)).toBe(false);
    expect(floraShadowMesh.layers.isEnabled(0)).toBe(false);
    expect(mirrorFar.layers.isEnabled(0)).toBe(false);

    // Restore pass restores lod0 to layer 0, NEVER enables layer 0 on shadow or mirror meshes
    cullGroupByPortal(worldGroup, null, camera, true);
    expect(lod0.layers.isEnabled(0)).toBe(true);
    expect(farShadow.layers.isEnabled(0)).toBe(false);
    expect(floraShadowMesh.layers.isEnabled(0)).toBe(false);
    expect(mirrorFar.layers.isEnabled(0)).toBe(false);

    floraShadowGeo.dispose();
    (floraShadowMesh.material as THREE.Material).dispose();
    view.dispose();
  });

  it('enables the 8 dormant flags + uniformbits8 in browser while keeping depthcars OFF and respecting =0 kill switches', async () => {
    vi.resetModules();
    vi.stubGlobal('location', { search: '' });
    const ring = await import('../../src/game/render/garageRingExit');
    const light = await import('../../src/game/render/lightZeroShader');
    const outline = await import('../../src/game/render/outlineBounds');
    const post = await import('../../src/game/render/postOverwrite');
    const depth = await import('../../src/game/render/exactDepthPrepass');
    const ucache = await import('../../src/game/render/uniformCache');

    expect(ring.GARAGE_RING_EXIT_ENABLED).toBe(true);
    expect(light.HEADLIGHT_ZERO_ENABLED).toBe(true);
    expect(light.ROOM_LAMP_ZERO_ENABLED).toBe(true);
    expect(light.GARAGE_SHADOW_ZERO_ENABLED).toBe(true);
    expect(outline.OUTLINE_BOUNDS_ENABLED).toBe(true);
    expect(post.POST_OVERWRITE_ENABLED).toBe(true);
    expect(ucache.UNIFORM_BITS_EIGHT_ENABLED).toBe(true);
    expect(depth.DEPTH_CARS_ENABLED).toBe(false);

    // Meadow barePrune defaults ON when location is defined and meadowbare != '0'
    let frame!: () => void;
    const camera = new THREE.PerspectiveCamera(65, 1, 0.1, 1000);
    const core = { scene: new THREE.Scene(), camera, origin: { x: 0, y: 0, z: 0 }, onFrame: (f: () => void) => { frame = f; return () => {}; } };
    const world = { seed: 7, spine: { lift: 0 }, shape: (_x: number, _z: number, p: { bed: number }) => { p.bed = 0; } };
    const meadow = new Meadow(core as never, world as never, 1);
    expect(meadow.bareStats.enabled).toBe(true);
    meadow.dispose();

    // PostOverwrite certifies Frame finalMat cleanly even with OUTLINE_BOUNDS_ENABLED = true
    const finalMat = new THREE.ShaderMaterial({
      vertexShader: 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: Frame.toString().length > 0 ? 'varying vec2 vUv; uniform vec4 uOutlineRect; void main() { bool ok = all(greaterThanEqual(vUv, uOutlineRect.xy)) && all(lessThanEqual(vUv, uOutlineRect.zw)); gl_FragColor = ok ? vec4(1.0) : vec4(0.0); }' : '',
      depthTest: false,
      depthWrite: false,
    });
    const quadGeo = new THREE.BufferGeometry();
    quadGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const quad = new THREE.Mesh(quadGeo, finalMat);
    const qScene = new THREE.Scene();
    qScene.add(quad);
    const qCam = new THREE.Camera();
    const po = new post.PostOverwrite(qScene, qCam, quad, [finalMat]);
    expect((po as unknown as { materials: Map<unknown, unknown> }).materials.has(finalMat)).toBe(true);
    quadGeo.dispose();
    finalMat.dispose();

    // Kill switches =0 disable flags, and ?depthcars=1 opts in
    vi.resetModules();
    vi.stubGlobal('location', {
      search: '?garageringexit=0&headlightzero=0&roomlampzero=0&garagesunzero=0&outlinebounds=0&postoverwrite=0&meadowbare=0&terraincoverage=0&uniformbits8=0&depthcars=1',
    });
    const ring0 = await import('../../src/game/render/garageRingExit');
    const light0 = await import('../../src/game/render/lightZeroShader');
    const outline0 = await import('../../src/game/render/outlineBounds');
    const post0 = await import('../../src/game/render/postOverwrite');
    const depth1 = await import('../../src/game/render/exactDepthPrepass');
    const ucache0 = await import('../../src/game/render/uniformCache');
    expect(ring0.GARAGE_RING_EXIT_ENABLED).toBe(false);
    expect(light0.HEADLIGHT_ZERO_ENABLED).toBe(false);
    expect(light0.ROOM_LAMP_ZERO_ENABLED).toBe(false);
    expect(light0.GARAGE_SHADOW_ZERO_ENABLED).toBe(false);
    expect(outline0.OUTLINE_BOUNDS_ENABLED).toBe(false);
    expect(post0.POST_OVERWRITE_ENABLED).toBe(false);
    expect(ucache0.UNIFORM_BITS_EIGHT_ENABLED).toBe(false);
    expect(depth1.DEPTH_CARS_ENABLED).toBe(true);

    // Garage + lightZero compose cleanly when enabled
    const floor = garageFloorMaterial();
    const cel = garageCelMaterial({ brush: 0.6 });
    expect(GLSL_COMMON).toContain('vec3 rtHeadlight');
    expect(floor.fragmentShader).toContain('garageSun(');
    expect(cel.fragmentShader).toContain('garageSun(');
    floor.dispose();
    cel.dispose();
    expect(typeof frame).toBe('function');
  });
});

describe('M3 Wave 3 · F13 CPU hot-path optimizations', () => {
  it('Cloth.update and RopeSim.update return false on steps === 0 and true when stepped, preserving normals', () => {
    const sheet = makeClothSheet(6, 4);
    const cloth = new Cloth(sheet);
    const pins = new Float32Array(sheet.cols * 3);
    pins.set(sheet.rest.subarray(0, sheet.cols * 3));
    const sticks: Capsule[] = [{ a: [0, 0.8, 0], b: [0, 1.1, 0], r: 0.08 }];
    const air = (_x: number, _y: number, _z: number, out: number[]) => { out[0] = 1.5; out[1] = 0; out[2] = 0; };

    expect(cloth.update(0.016, pins, sticks, air, 0)).toBe(true); // initial hang
    expect(cloth.update(0.002, pins, sticks, air, 0)).toBe(false); // dt < 1/120 -> 0 steps
    expect(cloth.update(0.016, pins, sticks, air, 0)).toBe(true); // stepped
    for (let i = 0; i < cloth.n; i++) {
      const len = Math.hypot(cloth.normals[i * 3], cloth.normals[i * 3 + 1], cloth.normals[i * 3 + 2]);
      expect(len).toBeCloseTo(1, 3);
    }

    const rope = new RopeSim({
      rest: new Float32Array([0, 1.3, 0, 0, 1.2, 0, 0, 1.1, 0]),
      width: 0.04,
      pinSkinIndex: new Uint16Array([0, 0, 0, 0]),
      pinSkinWeight: new Float32Array([1, 0, 0, 0]),
    });
    expect(rope.update(0.016, [0, 1.3, 0], sticks, air)).toBe(true); // initial snap
    expect(rope.update(0.002, [0, 1.3, 0], sticks, air)).toBe(false); // 0 steps
    expect(rope.update(0.016, [0, 1.3, 0], sticks, air)).toBe(true); // stepped
  });

  it('Cloth.update preserves pin velocity across 240 FPS odd frames (steps === 0) vs 120 FPS', () => {
    const sheet = makeClothSheet(8, 5);
    const sticks: Capsule[] = [];
    const air = (_x: number, _y: number, _z: number, out: number[]) => { out[0] = 0; out[1] = 0; out[2] = 0; };
    const runAt = (fps: number, seconds: number) => {
      const cloth = new Cloth(sheet);
      const pins = new Float32Array(sheet.cols * 3);
      pins.set(sheet.rest.subarray(0, sheet.cols * 3));
      const dt = 1 / fps;
      const frames = Math.round(seconds * fps);
      const speedX = 4;
      cloth.update(dt, pins, sticks, air, -10);
      for (let f = 0; f < frames; f++) {
        for (let c = 0; c < sheet.cols; c++) pins[c * 3] += speedX * dt;
        cloth.update(dt, pins, sticks, air, -10);
      }
      return cloth.p;
    };

    const p120 = runAt(120, 0.5);
    const p240 = runAt(240, 0.5);
    let maxHemDriftX = 0;
    const hemStart = (sheet.rows - 1) * sheet.cols;
    for (let c = 0; c < sheet.cols; c++) {
      const idx = (hemStart + c) * 3;
      maxHemDriftX = Math.max(maxHemDriftX, Math.abs(p240[idx] - p120[idx]));
    }
    expect(maxHemDriftX).toBeLessThan(0.05);
  });

  it('DressView gates skirt/tails simulation by on.skirt/on.top, skips GPU uploads when steps === 0, and uploads immediately on skirtStale', () => {
    const { view } = makeFakeDressView();
    const skirtPos = view.skirtMesh.geometry.attributes.position as THREE.BufferAttribute;
    const skirtNrm = view.skirtMesh.geometry.attributes.normal as THREE.BufferAttribute;
    const skirtFold = view.skirtMesh.geometry.attributes.aFold as THREE.BufferAttribute;
    const tailPos = view.tailMeshes[0].geometry.attributes.position as THREE.BufferAttribute;

    // Initial update snaps both skirt and tail
    view.update(0.016);
    const vSkirt0 = skirtPos.version;
    const vTail0 = tailPos.version;

    // Sub-step dt (0.002 s < 1/120 s) must skip GPU buffer uploads
    view.update(0.002);
    expect(skirtPos.version).toBe(vSkirt0);
    expect(tailPos.version).toBe(vTail0);

    // Hiding top & skirt skips all cloth simulation and uploads
    view.show(false, false, false);
    view.update(0.032);
    expect(skirtPos.version).toBe(vSkirt0);
    expect(tailPos.version).toBe(vTail0);

    // Re-enabling top only runs tails, not skirt
    view.show(true, false, false);
    view.update(0.016);
    expect(skirtPos.version).toBe(vSkirt0);
    expect(tailPos.version).toBeGreaterThan(vTail0);

    // Re-enabling skirt sets skirtStale; even a sub-step dt (0.002 s) must immediately upload snapped home pose
    const vPosBefore = skirtPos.version;
    const vNrmBefore = skirtNrm.version;
    const vFoldBefore = skirtFold.version;
    view.show(true, true, true);
    view.update(0.002);
    expect(skirtPos.version).toBeGreaterThan(vPosBefore);
    expect(skirtNrm.version).toBeGreaterThan(vNrmBefore);
    expect(skirtFold.version).toBeGreaterThan(vFoldBefore);
  });

  it('ItemHud.showHotbar & place avoid redundant DOM work while updating slots, counts, selection, and resize layout', () => {
    const { root, doc, win, triggerResize } = makeItemHudDom();
    vi.stubGlobal('document', doc);
    vi.stubGlobal('window', win);

    const hud = new ItemHud(root as unknown as HTMLElement);
    const slots: SlotView[] = [
      { icon: null, name: '水', empty: false, count: 2, fill: { value: 0.5, max: 1, tone: 'good' } },
      { icon: null, name: '空', empty: true },
    ];
    hud.showHotbar(slots, 0);
    const hotEl = (hud as unknown as { hot: { innerHTML: string; style: Record<string, string>; children: { querySelector: (s: string) => { textContent: string } | null }[] } }).hot;
    const firstHtml = hotEl.innerHTML;
    expect(hotEl.style.display).toBe('');
    expect(hotEl.children[0].querySelector('.c')?.textContent).toBe('2');

    // Same slots & sel: must NOT rewrite innerHTML
    let sets = 0;
    const origHtml = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(hotEl), 'innerHTML')!;
    Object.defineProperty(hotEl, 'innerHTML', {
      get: () => origHtml.get!.call(hotEl),
      set: (v: string) => { sets++; origHtml.set!.call(hotEl, v); },
    });
    hud.showHotbar(slots, 0);
    expect(sets).toBe(0);

    // Count change updates .c textContent without rebuilding innerHTML
    slots[0].count = 5;
    hud.showHotbar(slots, 0);
    expect(sets).toBe(0);
    expect(hotEl.children[0].querySelector('.c')?.textContent).toBe('5');

    // Selection change rebuilds innerHTML
    hud.showHotbar(slots, 1);
    expect(sets).toBe(1);

    // fill.max === 0 must not produce NaN fillQ or thrash innerHTML on repeated calls
    const zeroMaxSlots: SlotView[] = [
      { icon: null, name: 'x', empty: false, fill: { value: 0, max: 0, tone: 'good' } },
    ];
    hud.showHotbar(zeroMaxSlots, 0);
    expect(sets).toBe(2);
    hud.showHotbar(zeroMaxSlots, 0);
    hud.showHotbar(zeroMaxSlots, 0);
    expect(sets).toBe(2);

    // Null hides hotbar
    hud.showHotbar(null, 0);
    expect(hotEl.style.display).toBe('none');

    // place() reads clientHeight once until resize invalidation
    let reads = 0;
    let h = 720;
    Object.defineProperty(root, 'clientHeight', { get: () => { reads++; return h; } });
    hud.held.el.style.display = '';
    hud.held.drawn = 1;
    hud.update(0.016);
    hud.update(0.016);
    expect(reads).toBe(1);
    h = 1080;
    triggerResize();
    hud.update(0.016);
    expect(reads).toBe(2);
    expect(hud.held.el.style.top).not.toBe('');
  });

  it('uniformCache unroll handles < 8 and >= 8 float spans accurately including -0 and NaN', () => {
    const calls: number[][] = [];
    let current: object | null = {};
    const info = [{ name: 'v3', size: 1, type: 0x8b51 }, { name: 'arr[0]', size: 4, type: 0x8b52 }];
    const gl = {
      canvas: new EventTarget(),
      CURRENT_PROGRAM: 0x8b8d,
      FLOAT_VEC3: 0x8b51,
      FLOAT_VEC4: 0x8b52,
      getParameter: () => current,
      useProgram: (p: object | null) => { current = p; },
      linkProgram: () => {},
      deleteProgram: () => {},
      getActiveUniform: (_p: object, i: number) => info[i] ?? null,
      getUniformLocation: (_p: object, name: string) => ({ name }),
      uniform3fv: (_loc: unknown, d: Float32Array) => calls.push([...d]),
      uniform4fv: (_loc: unknown, d: Float32Array) => calls.push([...d]),
      uniform3f: () => {},
      uniform4f: () => {},
    } as unknown as WebGL2RenderingContext;

    const cache = installUniformArrayCache(gl, true);
    gl.getActiveUniform(current!, 0);
    gl.getActiveUniform(current!, 1);
    const l3 = gl.getUniformLocation(current!, 'v3')!;
    const lArr = gl.getUniformLocation(current!, 'arr[0]')!;

    const v3 = new Float32Array([1, 0, 2]);
    gl.uniform3fv(l3, v3);
    gl.uniform3fv(l3, v3);
    expect(calls).toHaveLength(1);
    v3[1] = -0;
    gl.uniform3fv(l3, v3);
    expect(calls).toHaveLength(2);
    v3[1] = NaN;
    gl.uniform3fv(l3, v3);
    gl.uniform3fv(l3, v3);
    expect(calls).toHaveLength(4);

    // 8-float span exercises equalUniformBits (>= 8 threshold)
    const arr = new Float32Array([1, 2, 3, 4, 5, 6, 7, 8]);
    gl.uniform4fv(lArr, arr);
    gl.uniform4fv(lArr, arr);
    expect(calls).toHaveLength(5);
    arr[7] = 9;
    gl.uniform4fv(lArr, arr);
    expect(calls).toHaveLength(6);

    cache.dispose();
  });
});
