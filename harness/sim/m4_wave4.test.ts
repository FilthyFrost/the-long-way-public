import '../../src/core/v3/nd/cards';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { provingPlot } from '../../src/core/modcar/proving/layout';
import { YARD_PLOT } from '../../src/core/modcar/yardLayout';
import { SpineSample } from '../../src/core/world/spine';
import { TerrainPoint, World } from '../../src/core/world/terrain';
import { modcarWorld } from '../../src/game/modcar/seamless';
import { ProvingGround } from '../../src/core/modcar/proving/layout';
import { ConeField } from '../../src/core/modcar/proving/cones';
import { ProvingView } from '../../src/game/modcar/provingView';
import type { QualitySettings, RenderCore } from '../../src/game/render/core';
import { RenderCore as RealRenderCore } from '../../src/game/render/core';
import { ShadowPass } from '../../src/game/render/shadow';
import { terrainClamp, terrainMaterial } from '../../src/game/render/terrainMaterials';
import { MEADOW_MAP, meadowUniforms } from '../../src/game/render/meadowMaterial';
import { CrownView } from '../../src/game/scene/crowns/crownView';
import { Meadow } from '../../src/game/scene/meadow';
import { TerrainBatch } from '../../src/game/scene/terrainBatch';
import {
  TERRAIN_N,
  TERRAIN_ROOT,
  buildStrip,
  buildTerrain,
  sinkShare,
  stripSink,
} from '../../src/game/scene/worldBuild';
import {
  buildStripData,
  buildTerrainData,
  createWorldBuildScratch,
} from '../../src/game/scene/worldBuildCore';
import { WorldView } from '../../src/game/scene/worldView';
import type { WorkerRequest, WorkerResponse } from '../../src/game/scene/worldBuildWorker';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function makeStubCore(origin = { x: 0, y: 0, z: 0 }): {
  core: RenderCore;
  triggerRebase: (wx: number, wy: number, wz: number, limit?: number) => boolean;
  frameListeners: (() => void)[];
} {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 130000);
  const rebaseListeners: ((dx: number, dy: number, dz: number) => void)[] = [];
  const frameListeners: (() => void)[] = [];
  const shadowFocus = new THREE.Vector3();
  const coreObj = {
    origin,
    scene,
    camera,
    shadowFocus,
    shadows: null as ShadowPass | null,
    mirror: { enabled: false, plane: null },
    place(obj: THREE.Object3D, wx: number, wy: number, wz: number): void {
      obj.position.set(wx - origin.x, wy - origin.y, wz - origin.z);
    },
    onRebase(fn: (dx: number, dy: number, dz: number) => void): () => void {
      rebaseListeners.push(fn);
      return () => {
        const i = rebaseListeners.indexOf(fn);
        if (i >= 0) rebaseListeners.splice(i, 1);
      };
    },
    onFrame(fn: () => void): () => void {
      frameListeners.push(fn);
      return () => {
        const i = frameListeners.indexOf(fn);
        if (i >= 0) frameListeners.splice(i, 1);
      };
    },
  };
  const triggerRebase = (wx: number, wy: number, wz: number, limit = 1024): boolean => {
    const dx = wx - origin.x;
    const dz = wz - origin.z;
    const dy = wy - origin.y;
    if (Math.abs(dx) < limit && Math.abs(dz) < limit && Math.abs(dy) < limit) return false;
    const snap = 256;
    const nx = Math.round(wx / snap) * snap;
    const ny = Math.round(wy / snap) * snap;
    const nz = Math.round(wz / snap) * snap;
    const sx = nx - origin.x;
    const sy = ny - origin.y;
    const sz = nz - origin.z;
    origin.x = nx;
    origin.y = ny;
    origin.z = nz;
    shadowFocus.set(shadowFocus.x - sx, shadowFocus.y - sy, shadowFocus.z - sz);
    coreObj.shadows?.rebase(sx, sy, sz);
    for (const fn of rebaseListeners) fn(sx, sy, sz);
    return true;
  };
  return { core: coreObj as unknown as RenderCore, triggerRebase, frameListeners };
}

function makeQuality(viewScale = 1, density = 1): QualitySettings {
  return {
    msaa: 4,
    paintRadius: 2,
    shadowSize: 2048,
    viewScale,
    density,
    smaa: true,
    pixelRatioCap: 2,
  };
}

function makeSimpleLeafGeo(tag: number): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, tag, 0, 1, tag, 0, 0, tag, 1, 1, tag, 1]), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), 3));
  g.setIndex(new THREE.BufferAttribute(new Uint16Array([0, 2, 1, 1, 2, 3]), 1));
  g.computeBoundingSphere();
  return g;
}

function countTerrainOverlaps(terrain: Map<string, { level: number; ix: number; iz: number }>): number {
  const leaves = [...terrain.values()];
  let overlaps = 0;
  for (let i = 0; i < leaves.length; i++) {
    for (let j = i + 1; j < leaves.length; j++) {
      const a = leaves[i];
      const b = leaves[j];
      const ov =
        a.level >= b.level
          ? (a.ix >> (a.level - b.level)) === b.ix && (a.iz >> (a.level - b.level)) === b.iz
          : (b.ix >> (b.level - a.level)) === a.ix && (b.iz >> (b.level - a.level)) === a.iz;
      if (ov) overlaps++;
    }
  }
  return overlaps;
}

describe('M4 Wave 4 · F14 Atomic Streaming & Terrain Staging', () => {
  it('TerrainBatch stages invisible slots, toggles visibility, rebases staged slots, and recycles cleanly', () => {
    const core = { origin: { x: 0, y: 0, z: 0 } };
    const parent = new THREE.Group();
    const batch = new TerrainBatch(core, parent, 'world:terrain', 4, 6, 4, 2);
    const mat = new THREE.MeshBasicMaterial();

    // New slot staged invisible
    const s0 = batch.add(makeSimpleLeafGeo(1), mat, 1024, 5, 2048, true, false);
    expect(s0.page.mesh.getVisibleAt(s0.page.inst[s0.i])).toBe(false);
    expect(batch.leaves).toBe(1);

    // Rebase updates staged slot matrix while keeping it hidden
    core.origin.x = 512;
    core.origin.z = 1024;
    batch.rebase();
    const m = new THREE.Matrix4();
    s0.page.mesh.getMatrixAt(s0.page.inst[s0.i], m);
    expect(new THREE.Vector3().setFromMatrixPosition(m).toArray()).toEqual([512, 5, 1024]);
    expect(s0.page.mesh.getVisibleAt(s0.page.inst[s0.i])).toBe(false);

    // Reveal staged slot
    batch.setVisible(s0, true);
    expect(s0.page.mesh.getVisibleAt(s0.page.inst[s0.i])).toBe(true);

    // Remove and reuse free slot with visible=false
    batch.remove(s0);
    expect(s0.page.mesh.getVisibleAt(s0.page.inst[s0.i])).toBe(false);
    const s1 = batch.add(makeSimpleLeafGeo(2), mat, 2048, 0, 0, true, false);
    expect(s1.page).toBe(s0.page);
    expect(s1.i).toBe(s0.i);
    expect(s1.page.mesh.getVisibleAt(s1.page.inst[s1.i])).toBe(false);
    batch.setVisible(s1, true);
    expect(s1.page.mesh.getVisibleAt(s1.page.inst[s1.i])).toBe(true);
    batch.remove(s1);
  });

  it('WorldView holds overlapping strips across g+0.5 <-> [g0..g0+3] and handles mid-transition reversal', () => {
    const { core } = makeStubCore();
    const world = new World(7, { worldVersion: 2, startBiome: 'plains', chapterScale: 6 });
    const wv = new WorldView(core, world, makeQuality(1, 0));

    // Seed far state at s=0 (so g=20 -> 20.5 is far, > 1000m)
    wv.update(0, 0, Infinity);
    const priv = wv as unknown as {
      wantStrips: Map<number, number>;
      strips: Map<number, { objects: THREE.Object3D[]; lod: number; staged?: boolean }>;
      makeStrip(c: number, lod: number): void;
      pruneStrips(): void;
    };

    // Find a far group key g + 0.5 in strips
    const farEntry = [...priv.strips.entries()].find(([, p]) => p.lod === 3);
    expect(farEntry).toBeDefined();
    const gk = farEntry![0];
    const g0 = Math.floor(gk);
    const farObjs = farEntry![1].objects;
    expect(farObjs.every((o) => o.visible)).toBe(true);

    // Simulate transition: wantStrips switches gk -> [g0..g0+3]
    priv.wantStrips.delete(gk);
    for (let k = g0; k < g0 + 4; k++) priv.wantStrips.set(k, 2);
    priv.pruneStrips();
    // g+0.5 must stay visible while replacements are unbuilt
    expect(priv.strips.has(gk)).toBe(true);
    expect(farObjs.every((o) => o.visible)).toBe(true);

    // Build first 3 children: must be staged invisible, g+0.5 still present & visible
    for (let k = g0; k < g0 + 3; k++) {
      priv.makeStrip(k, 2);
      priv.pruneStrips();
      expect(priv.strips.has(gk)).toBe(true);
      expect(priv.strips.get(k)?.staged).toBe(true);
      expect(priv.strips.get(k)?.objects.every((o) => !o.visible)).toBe(true);
    }

    // Reversal mid-transition back to gk before g0+3 builds: staged partials drop, gk stays untouched
    for (let k = g0; k < g0 + 4; k++) priv.wantStrips.delete(k);
    priv.wantStrips.set(gk, 3);
    priv.pruneStrips();
    expect(priv.strips.has(gk)).toBe(true);
    expect(farObjs.every((o) => o.visible)).toBe(true);
    for (let k = g0; k < g0 + 3; k++) expect(priv.strips.has(k)).toBe(false);

    // Complete 1->4 atomic commit
    priv.wantStrips.delete(gk);
    for (let k = g0; k < g0 + 4; k++) priv.wantStrips.set(k, 2);
    for (let k = g0; k < g0 + 4; k++) priv.makeStrip(k, 2);
    priv.pruneStrips();
    expect(priv.strips.has(gk)).toBe(false);
    for (let k = g0; k < g0 + 4; k++) {
      expect(priv.strips.get(k)?.staged).toBe(false);
      expect(priv.strips.get(k)?.objects.every((o) => o.visible)).toBe(true);
    }

    // Reverse [g0..g0+3] -> gk: near chunks must be held until gk builds
    for (let k = g0; k < g0 + 4; k++) priv.wantStrips.delete(k);
    priv.wantStrips.set(gk, 3);
    priv.pruneStrips();
    for (let k = g0; k < g0 + 4; k++) expect(priv.strips.has(k)).toBe(true);
    priv.makeStrip(gk, 3);
    priv.pruneStrips();
    expect(priv.strips.has(gk)).toBe(true);
    for (let k = g0; k < g0 + 4; k++) expect(priv.strips.has(k)).toBe(false);

    wv.dispose();
  });

  it('WorldView stages 4-child terrain replacements invisibly in stagedTerrain and flips atomically with 0 overlaps', () => {
    const { core } = makeStubCore();
    const world = new World(11, { worldVersion: 2, startBiome: 'forest', chapterScale: 6 });
    const wv = new WorldView(core, world, makeQuality(1, 0));
    wv.update(0, 0, Infinity);

    const priv = wv as unknown as {
      terrain: Map<string, { level: number; ix: number; iz: number; slot: { page: { mesh: THREE.BatchedMesh; inst: Int32Array }; i: number } }>;
      stagedTerrain: Map<string, { level: number; ix: number; iz: number; slot: { page: { mesh: THREE.BatchedMesh; inst: Int32Array }; i: number } }>;
      wantTerrain: Map<string, { level: number; ix: number; iz: number; dist: number }>;
      plan(cx: number, cz: number): void;
      makeTerrain(key: string, level: number, ix: number, iz: number): void;
      pruneTerrain(): void;
    };

    expect(countTerrainOverlaps(priv.terrain)).toBe(0);
    // Pick a level=2 leaf and split it into 4 level=3 children in wantTerrain
    const parentEntry = [...priv.terrain.entries()].find(([, leaf]) => leaf.level === 2);
    expect(parentEntry).toBeDefined();
    const [pKey, parentLeaf] = parentEntry!;
    const children: Array<[string, number, number, number]> = [
      [`3/${parentLeaf.ix * 2}/${parentLeaf.iz * 2}`, 3, parentLeaf.ix * 2, parentLeaf.iz * 2],
      [`3/${parentLeaf.ix * 2 + 1}/${parentLeaf.iz * 2}`, 3, parentLeaf.ix * 2 + 1, parentLeaf.iz * 2],
      [`3/${parentLeaf.ix * 2}/${parentLeaf.iz * 2 + 1}`, 3, parentLeaf.ix * 2, parentLeaf.iz * 2 + 1],
      [`3/${parentLeaf.ix * 2 + 1}/${parentLeaf.iz * 2 + 1}`, 3, parentLeaf.ix * 2 + 1, parentLeaf.iz * 2 + 1],
    ];

    priv.wantTerrain.delete(pKey);
    for (const [ck, lvl, ix, iz] of children) {
      priv.wantTerrain.set(ck, { level: lvl, ix, iz, dist: 500 });
    }
    // Recompute TerrainCoverage with updated wantTerrain
    (wv as unknown as { terrainCoverage: unknown }).terrainCoverage = null;

    // Build first 3 children: must enter stagedTerrain (visible=false) while parent stays in terrain (visible=true)
    for (let i = 0; i < 3; i++) {
      const [ck, lvl, ix, iz] = children[i];
      priv.makeTerrain(ck, lvl, ix, iz);
      priv.pruneTerrain();
      expect(countTerrainOverlaps(priv.terrain)).toBe(0);
      expect(priv.terrain.has(pKey)).toBe(true);
      expect(priv.terrain.has(ck)).toBe(false);
      const staged = priv.stagedTerrain.get(ck);
      expect(staged).toBeDefined();
      expect(staged!.slot.page.mesh.getVisibleAt(staged!.slot.page.inst[staged!.slot.i])).toBe(false);
    }

    // Build 4th child and prune -> parent drops, all 4 promote atomically and become visible
    const [c4k, c4lvl, c4ix, c4iz] = children[3];
    priv.makeTerrain(c4k, c4lvl, c4ix, c4iz);
    priv.pruneTerrain();
    expect(countTerrainOverlaps(priv.terrain)).toBe(0);
    expect(priv.terrain.has(pKey)).toBe(false);
    expect(priv.stagedTerrain.size).toBe(0);
    for (const [ck] of children) {
      const promoted = priv.terrain.get(ck);
      expect(promoted).toBeDefined();
      expect(promoted!.slot.page.mesh.getVisibleAt(promoted!.slot.page.inst[promoted!.slot.i])).toBe(true);
    }

    // Also verify mid-transition cancellation cleans stagedTerrain via plan()
    priv.wantTerrain.delete(children[0][0]);
    const subKey = `4/${children[0][2] * 2}/${children[0][3] * 2}`;
    // Manually test cancellation when staged leaf leaves wantTerrain
    priv.stagedTerrain.set(subKey, priv.terrain.get(children[0][0])!);
    priv.pruneTerrain();
    expect(priv.stagedTerrain.has(subKey)).toBe(false);

    wv.dispose();
  });
});

describe('M4 Wave 4 · F15 Continuous Distance-Faded Canopy Geomorphing', () => {
  it('emits unlifted CPU position.y and per-vertex aLift across levels 3, 2, 1, -2 with skirt copy & shader alignment', () => {
    const w2 = new World(7, { worldVersion: 2, startBiome: 'forest', chapterScale: 6 });
    const sp = new SpineSample();
    w2.spine.at(3000, sp);
    const tx = sp.x - Math.sin(sp.phi) * 900;
    const tz = sp.z + Math.cos(sp.phi) * 900;
    const tp = new TerrainPoint();
    const V = TERRAIN_N + 1;

    for (const level of [3, 2, 1, -2]) {
      const size = TERRAIN_ROOT / Math.pow(2, level);
      const leaf = buildTerrain(w2, level, Math.floor(tx / size), Math.floor(tz / size));
      const pos = leaf.geometry.getAttribute('position');
      const lift = leaf.geometry.getAttribute('aLift');
      const gd = leaf.geometry.getAttribute('aGround');
      expect(lift).toBeDefined();
      expect(lift.itemSize).toBe(1);

      let hasWoodLift = false;
      for (let k = 0; k < V * V; k++) {
        const wx = leaf.wx + pos.getX(k);
        const wz = leaf.wz + pos.getZ(k);
        w2.shape(wx, wz, tp, level < 0);
        const expectedY = tp.bed - stripSink(Math.abs(tp.d)) * (1 - tp.bridge) * sinkShare(w2, tp);
        expect(Math.abs(pos.getY(k) + leaf.wy - expectedY)).toBeLessThan(1e-3);
        if (gd.getZ(k) > 0.5 && tp.wl <= tp.bed - 1 && Math.abs(tp.d) > 60) {
          expect(lift.getX(k)).toBeGreaterThan(2);
          hasWoodLift = true;
        }
      }
      expect(hasWoodLift).toBe(true);

      // Skirt vertices copy aLift from border vertices
      const base = V * V;
      for (let i = 0; i < V; i++) {
        expect(lift.getX(base + i)).toBe(lift.getX(i));
        expect(lift.getX(base + V + i)).toBe(lift.getX(TERRAIN_N * V + i));
        expect(lift.getX(base + 2 * V + i)).toBe(lift.getX(i * V));
        expect(lift.getX(base + 3 * V + i)).toBe(lift.getX(i * V + TERRAIN_N));
      }
      leaf.geometry.dispose();
    }

    // Non-flora v1 world also emits aLift without lifting CPU position.y
    const w1 = new World(7, { startBiome: 'forest', chapterScale: 6 });
    const leaf1 = buildTerrain(w1, 1, Math.floor(tx / 1024), Math.floor(tz / 1024));
    expect(leaf1.geometry.getAttribute('aLift')).toBeDefined();
    leaf1.geometry.dispose();

    // Shader & PSO manifest alignment
    const mat = terrainMaterial(true);
    expect(mat.vertexShader).toContain('attribute float aLift;');
    expect(mat.vertexShader).toContain('smoothstep(550.0, 1400.0, distFromEye)');
    mat.dispose();

    const manifestSrc = fs.readFileSync(path.join(ROOT, 'src/game/render/startupManifest.ts'), 'utf8');
    const warmupSrc = fs.readFileSync(path.join(ROOT, 'src/game/render/warmup.ts'), 'utf8');
    expect(manifestSrc).toContain("setAttribute('aLift'");
    expect(warmupSrc).toContain("setAttribute('aLift'");
  });
});

describe('M4 Wave 4 · F16 Scratch Isolation, Worker Spec, Lookahead, Hysteresis & Rebase Sync', () => {
  it('worldBuildCore scratch isolation produces bit-exact parity across interleaved calls', () => {
    const w = new World(13, { worldVersion: 2, startBiome: 'forest', chapterScale: 6 });
    const scA = createWorldBuildScratch();
    const scB = createWorldBuildScratch();

    const refL3 = buildTerrainData(w, 3, 2, 1, createWorldBuildScratch());
    const refL2 = buildTerrainData(w, 2, 1, 0, createWorldBuildScratch());
    const refLM2 = buildTerrainData(w, -2, 0, 0, createWorldBuildScratch());
    const refS0 = buildStripData(w, 12, 0, 1, createWorldBuildScratch());
    const refS2 = buildStripData(w, 20, 2, 4, createWorldBuildScratch());

    const gotL3 = buildTerrainData(w, 3, 2, 1, scA);
    const gotS0 = buildStripData(w, 12, 0, 1, scB);
    const gotL2 = buildTerrainData(w, 2, 1, 0, scB);
    const gotS2 = buildStripData(w, 20, 2, 4, scA);
    const gotLM2 = buildTerrainData(w, -2, 0, 0, scA);

    expect(Array.from(gotL3.pos)).toEqual(Array.from(refL3.pos));
    expect(Array.from(gotL3.lift)).toEqual(Array.from(refL3.lift));
    expect(Array.from(gotL2.pos)).toEqual(Array.from(refL2.pos));
    expect(Array.from(gotLM2.pos)).toEqual(Array.from(refLM2.pos));
    expect(Array.from(gotS0.pos)).toEqual(Array.from(refS0.pos));
    expect(Array.from(gotS2.pos)).toEqual(Array.from(refS2.pos));
  });

  it('World.toWorkerSpec reconstructs bit-identical World.shape across YARD_PLOT, provingPlot & far chapters', () => {
    const { world, level } = modcarWorld(2026, { worldVersion: 7, chapterScale: 0.7 });
    const spec = world.toWorkerSpec();
    expect(spec).not.toBeNull();
    const rebuilt = new World(spec!.seed, {
      ...spec!.opts,
      plots: spec!.plots.map((p) => (p.kind === 'yard' ? YARD_PLOT : provingPlot(p.level))),
    });

    const a = new TerrainPoint();
    const b = new TerrainPoint();
    for (const [x, z, coarse] of [
      [10, 0, false], // YARD_PLOT
      [-1100, -150, false], // provingPlot
      [120, 20, false], // road start
      [8500, 1400, false], // down road
      [15000, -4500, true], // far coarse ring
    ] as const) {
      world.shape(x, z, a, coarse);
      rebuilt.shape(x, z, b, coarse);
      expect(b.h).toBe(a.h);
      expect(b.bed).toBe(a.bed);
      expect(b.ba).toBe(a.ba);
      expect(b.bb).toBe(a.bb);
      expect(b.bt).toBe(a.bt);
      expect(b.plot).toBe(a.plot);
      expect(b.wl).toBe(a.wl);
    }
    expect(level).toBeDefined();

    // Custom closure plot returns null spec -> triggers safe main-thread fallback
    const custom = new World(5, { plots: [{ x0: -10, x1: 10, z0: -10, z1: 10, skirt: 5, height: () => 0 }] });
    expect(custom.toWorkerSpec()).toBeNull();
  });

  it('WorldView lookahead preserves grass & SCATTER_FULL around car, enforces ±10% split hysteresis, and handles worker fallback/async/stale-discard/dispose', () => {
    const { core } = makeStubCore();
    const world = new World(7, { worldVersion: 2, startBiome: 'plains', chapterScale: 6 });

    // 1. Worker-absent fallback & budgetMs >= 1000 synchronous path
    const wvSync = new WorldView(core, world, makeQuality(1, 1));
    wvSync.update(0, 0, Infinity);
    expect(wvSync.pending).toBe(0);

    // Dual-center retention at 120 km/h (33.33 m/s -> 133.3 m lookahead)
    wvSync.update(200, 0, 1000, 33.33, 0);
    const privSync = wvSync as unknown as {
      wantGrass: Map<string, { gx: number; gz: number; dist: number; near: boolean }>;
      wantTiles: Map<string, { tx: number; tz: number; lod: number; dist: number }>;
      wantTerrain: Map<string, { level: number; ix: number; iz: number; dist: number }>;
      splitNodes: Set<string>;
      plan(cx: number, cz: number, lx?: number, lz?: number): void;
    };
    // Grass must still cover car position (200, 0), NOT shifted away to (333, 0)
    expect(privSync.wantGrass.has(`${Math.floor(200 / 40)},0`)).toBe(true);
    // SCATTER_FULL (LOD_NEAR = 0) stays around car (tile 1 -> midpoint 192, within 120m of 200) AND prefetches ahead (tile 2 -> midpoint 320, within 120m of 333)
    expect(privSync.wantTiles.get('1,0')?.lod).toBe(0);
    expect(privSync.wantTiles.get('2,0')?.lod).toBe(0);

    // ±10% split hysteresis for level 2 leaf 2/0/0 ([0..512] x [0..512], nominal split 512 * 1.2 = 614.4m)
    // Start at x = 1100 (dist to box [0..512] = 588m < 614.4m -> splits to level 3)
    privSync.plan(1100, 256, 1100, 256);
    expect(privSync.splitNodes.has('2/0/0')).toBe(true);
    // Move slightly back to x = 1150 (dist = 638m > 614.4m, but < 614.4 * 1.1 = 675.84m -> stays split!)
    privSync.plan(1150, 256, 1150, 256);
    expect(privSync.splitNodes.has('2/0/0')).toBe(true);
    // Move past 675.84m (x = 1200, dist = 688m -> merges back to 2/0/0)
    privSync.plan(1200, 256, 1200, 256);
    expect(privSync.wantTerrain.has('2/0/0')).toBe(true);
    // Move inward to x = 1090 (dist = 578m > 614.4 * 0.9 = 552.96m -> stays merged!)
    privSync.plan(1090, 256, 1090, 256);
    expect(privSync.wantTerrain.has('2/0/0')).toBe(true);
    wvSync.dispose();

    // 2. Mock Worker pool: async dispatch, pending accounting, stale discard, and terminate on dispose
    const workers: Array<{ postMessage: ReturnType<typeof vi.fn>; terminate: ReturnType<typeof vi.fn>; onmessage: ((e: MessageEvent<WorkerResponse>) => void) | null }> = [];
    const origWorker = globalThis.Worker;
    class MockWorker {
      onmessage: ((e: MessageEvent<WorkerResponse>) => void) | null = null;
      onerror: (() => void) | null = null;
      onmessageerror: (() => void) | null = null;
      terminate = vi.fn();
      postMessage = vi.fn((req: WorkerRequest) => {
        if (req.type === 'terrain') {
          // Defer response manually via queue
          pendingReqs.push({ worker: this, req });
        } else if (req.type === 'strip') {
          pendingReqs.push({ worker: this, req });
        }
      });
      constructor() {
        workers.push(this);
      }
    }
    const pendingReqs: Array<{ worker: MockWorker; req: Extract<WorkerRequest, { type: 'terrain' | 'strip' }> }> = [];
    (globalThis as unknown as { Worker: unknown }).Worker = MockWorker;
    try {
      const wvAsync = new WorldView(core, world, makeQuality(1, 0));
      wvAsync.update(0, 0, 3.5);
      expect(wvAsync.pending).toBeGreaterThan(0);
      expect(pendingReqs.length).toBeGreaterThan(0);
      const inflightCount = pendingReqs.length;

      // Deliver one terrain result -> enters readyResults, pending stays exact
      const first = pendingReqs.shift()!;
      const scratch = createWorldBuildScratch();
      if (first.req.type === 'terrain') {
        const data = buildTerrainData(world, first.req.level, first.req.ix, first.req.iz, scratch);
        first.worker.onmessage?.({ data: { type: 'terrain', id: first.req.id, epoch: first.req.epoch, key: first.req.key, level: first.req.level, ix: first.req.ix, iz: first.req.iz, ok: true, data } } as MessageEvent<WorkerResponse>);
      } else {
        const bLod = first.req.lod === 3 ? 2 : first.req.lod;
        const bC = first.req.lod === 3 ? Math.floor(first.req.c) : first.req.c;
        const data = buildStripData(world, bC, bLod, first.req.span, scratch);
        first.worker.onmessage?.({ data: { type: 'strip', id: first.req.id, epoch: first.req.epoch, c: first.req.c, lod: first.req.lod, span: first.req.span, ok: true, data } } as MessageEvent<WorkerResponse>);
      }
      expect((wvAsync as unknown as { readyResults: unknown[] }).readyResults.length).toBe(1);

      // Deliver a stale-epoch message -> discarded cleanly
      const stale = pendingReqs.shift()!;
      if (stale && stale.req.type === 'terrain') {
        const data = buildTerrainData(world, stale.req.level, stale.req.ix, stale.req.iz, scratch);
        stale.worker.onmessage?.({ data: { type: 'terrain', id: stale.req.id, epoch: stale.req.epoch + 99, key: stale.req.key, level: stale.req.level, ix: stale.req.ix, iz: stale.req.iz, ok: true, data } } as MessageEvent<WorkerResponse>);
      }
      expect((wvAsync as unknown as { readyResults: unknown[] }).readyResults.length).toBe(1);
      expect(inflightCount).toBeGreaterThan(1);

      // budgetMs >= 1000 finishes synchronously and clears inflight + pending === 0
      wvAsync.update(0, 0, Infinity);
      expect(wvAsync.pending).toBe(0);

      wvAsync.dispose();
      expect(workers.length).toBeGreaterThanOrEqual(2);
      for (const w of workers) expect(w.terminate).toHaveBeenCalledTimes(1);
    } finally {
      (globalThis as unknown as { Worker: unknown }).Worker = origWorker;
    }
  });

  it('core.maybeRebase synchronously updates ShadowPass.farFixed, ProvingView clamp, Meadow uniforms (even hidden) & CrownView', () => {
    const { core, triggerRebase, frameListeners } = makeStubCore({ x: 0, y: 0, z: 0 });
    const shadows = new ShadowPass(1024, true);
    (core as unknown as { shadows: ShadowPass }).shadows = shadows;
    shadows.fixFar(new THREE.Vector3(10, 2, 20), 22);
    core.shadowFocus.set(5, 1, 8);

    const world = new World(7, { worldVersion: 2, startBiome: 'plains', chapterScale: 6 });
    const crowns = new CrownView(core);
    const meadow = new Meadow(core, world, 1.0);
    meadow.update(0, 0, Infinity);
    // Run one initial frame while visible so r.at & r.ox are populated
    core.camera.position.set(0, 3, 0);
    for (const fn of frameListeners) fn();
    // Hide meadow (as Garage Portal Culling does indoors) before rebase
    meadow.group.visible = false;

    const origDoc = globalThis.document;
    const fakeCtx = new Proxy(
      {
        getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        measureText: () => ({ width: 10 }),
        createLinearGradient: () => ({ addColorStop() {} }),
      } as Record<string, unknown>,
      {
        get(target, prop: string) {
          if (prop in target) return target[prop];
          return () => {};
        },
      },
    );
    (globalThis as unknown as { document: unknown }).document = {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => fakeCtx,
      }),
    };
    const pg = new ProvingGround(10, world);
    const pv = new ProvingView(core, pg, new ConeField(pg));
    try {
      pv.update(0, -1000, 0, Infinity); // builds clamp map

      const boxBefore = terrainClamp.uClampBox.value.clone();
      const baseBefore = terrainClamp.uClampBase.value;

      const rebased = triggerRebase(1500, 0, 512);
      expect(rebased).toBe(true);
      const dx = core.origin.x;
      const dz = core.origin.z;
      expect(dx).toBe(1536);
      expect(dz).toBe(512);

      // ShadowPass & RenderCore focus shifted immediately
      expect(core.shadowFocus.x).toBe(5 - dx);
      expect(core.shadowFocus.z).toBe(8 - dz);
      expect(shadows.farFixState().focus?.x).toBe(10 - dx);
      expect(shadows.farFixState().focus?.z).toBe(20 - dz);

      // ProvingView clamp shifted immediately
      expect(terrainClamp.uClampBox.value.x).toBe(boxBefore.x - dx);
      expect(terrainClamp.uClampBox.value.y).toBe(boxBefore.y - dz);
      expect(terrainClamp.uClampBase.value).toBe(baseBefore);

      // Meadow updated origin uniforms synchronously even while hidden!
      const m = meadow.map;
      expect(meadowUniforms.uMapOrigin.value.x).toBe(m.i0 * MEADOW_MAP.spacing - dx);
      expect(meadowUniforms.uMapOrigin.value.y).toBe(m.j0 * MEADOW_MAP.spacing - dz);
      const firstRing = (meadow as unknown as { rings: Array<{ material: THREE.ShaderMaterial; def: { cell: number }; ox: number; oz: number }> }).rings[0];
      expect(firstRing.ox).toBe(dx);
      expect(firstRing.oz).toBe(dz);
      expect((firstRing.material.uniforms.uOriginCell.value as THREE.Vector2).x).toBe(Math.round(dx / firstRing.def.cell));

      // CrownView.onRebase sets changed = true
      (crowns as unknown as { changed: boolean }).changed = false;
      crowns.onRebase();
      expect((crowns as unknown as { changed: boolean }).changed).toBe(true);

      // Also verify RealRenderCore.prototype.maybeRebase & Garage source hooks exist
      const coreSrc = fs.readFileSync(path.join(ROOT, 'src/game/render/core.ts'), 'utf8');
      const garageSrc = fs.readFileSync(path.join(ROOT, 'src/game/modcar/garage.ts'), 'utf8');
      expect(typeof RealRenderCore.prototype.maybeRebase).toBe('function');
      expect(coreSrc).toContain('this.shadows?.rebase(sx, sy, sz)');
      expect(garageSrc).toContain('core.onRebase');
      expect(garageSrc).toContain('this.light()');
    } finally {
      pv.dispose();
      meadow.dispose();
      crowns.dispose();
      shadows.dispose();
      (globalThis as unknown as { document: unknown }).document = origDoc;
    }
  });
});
