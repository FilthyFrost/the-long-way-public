/**
 * Streams the generated world around the camera: decides what should exist (road strips,
 * terrain leaves, scatter tiles), builds missing pieces within a per-frame time budget, and
 * retires old ones only once their replacements are in place — no holes, no pops to black.
 */
import { roadFixtures } from './roadFurniture';
import * as THREE from 'three';
import { regionById } from '../../core/world/biomes';
import type { Coast } from '../../core/world/sea';
import type { Site, SiteObject } from '../../core/world/sites';
import type { World } from '../../core/world/terrain';
import type { QualitySettings, RenderCore } from '../render/core';
import { floraMaterial, floraUniforms } from '../render/floraMaterial';
import { farWoodsMaterial, flowerMaterial, foliageMaterial, grassMaterial, groundShadowMaterial, rockMaterial, surfaceMaterial } from '../render/materials';
import { castShadows } from '../render/shadow';
import { coverUniforms, ownPalettes, showChapters, type OwnPalettes } from '../render/style';
import { roadStripMaterial, terrainMaterial, wireMaterial } from '../render/terrainMaterials';
import type { Lake, River, Stream, WaterFeature } from '../../core/world/water';
import { waterMaterial } from '../render/water';
import { CrownView } from './crowns/crownView';
import { Meadow } from './meadow';
import { floraMesh, floraShadows } from './floraMesh';
import { LOD_FAR, LOD_MID, LOD_NEAR, LOD_CLOSE, buildFloraScatter, type FloraLod } from './floraScatter';
import { plantRegistry, type PlantRegistry } from './plantRegistry';
import { siteSlices } from './siteBuild';
import { TerrainBatch, type TerrainSlot } from './terrainBatch';
import { TerrainCoverage } from './terrainCoverage';
import { buildGallery } from './galleryBuild';
import { wallStainMaterial } from './wallStains';
import type { Gallery } from '../../core/world/galleries';
import { LakeBuild, RIVER_CHUNK, SEA_CHUNK, buildBridge, buildRiverChunk, buildStream, riverChunks, riverPoint, seaChunks, seaSlices, type WaterSheet } from './waterBuild';
import { grassSlices, woodsSlices, type Built, type GrassTile, type Slices, type WoodsTile } from './worldBuild';
import { GRASS_FADE, GRASS_KEEP_FAR, GRASS_NEAR, GRASS_RADIUS, GRASS_TILE, STRIP_STATIONS, TERRAIN_MAX_LEVEL, TERRAIN_N, TERRAIN_ROOT, TILE, WOODS_FADE, WOODS_TILE, buildFarWoods, buildFlower, buildGrass, buildGrassTuft, buildPoles, buildWoodsCard, buildScatter, buildScatterKinds, buildStrip, buildTerrain, stripToGeometry, terrainToGeometry, type ScatterKinds } from './worldBuild';
import { WorldBuildClient } from './worldBuildClient';
import type { WorkerResponse } from './worldBuildWorker';

/** a sliced build runs at most about this long per turn (ms): no single step may hold up a frame */
const SLICE_MS = 2;

/** far road strips are merged this many chunks to a mesh */
const FAR_SPAN = 4;
/** poles, wires and roadside leftovers are built this many chunks to a mesh, hung on the first chunk of the group */
const POLE_SPAN = 4;
/** scatter tiles nearer than this (m, to their middle) hold every plant in its full model */
const SCATTER_NEAR = 230;
/** the land is drawn out to this far (m): the horizon's great ranges (relief.ts greatRange) stand within it */
export const HORIZON_LAND = 90000;
/**
 * … and in a world of version 2 (scene/floraScatter.ts): within the first of these a tile is at its nearest
 * level — every plant in its full model, throwing its own shadow; beyond it, the trees inside a thick wood are
 * in their far models already and the tile's shadows are thrown by far models; within the second a tile still
 * shows its larger shrubs, in low models; beyond it, its trees alone, in their smallest
 */
const SCATTER_FULL = 120;
const SCATTER_MID = 420;

interface Piece {
  objects: THREE.Object3D[];
}

interface TerrainLeaf extends Piece {
  level: number;
  ix: number;
  iz: number;
  /** where the leaf is drawn: a slot of the land's batches (scene/terrainBatch.ts) */
  slot: TerrainSlot;
  /** what the leaf holds for itself: a far leaf its share of a material with palettes of its own */
  own: { dispose(): void }[] | null;
}

interface Job {
  priority: number;
  kind?: 'terrain' | 'strip';
  key?: string;
  level?: number;
  ix?: number;
  iz?: number;
  c?: number;
  lod?: number;
  span?: number;
  run: () => void;
}

const stripGroupKey = (c: number): number => Math.floor(c / FAR_SPAN) * FAR_SPAN + 0.5;

const overlapsTerrain = (a: { level: number; ix: number; iz: number }, b: { level: number; ix: number; iz: number }): boolean => {
  if (a.level >= b.level) {
    const sh = a.level - b.level;
    return (a.ix >> sh) === b.ix && (a.iz >> sh) === b.iz;
  }
  const sh = b.level - a.level;
  return (b.ix >> sh) === a.ix && (b.iz >> sh) === a.iz;
};

export class WorldView {
  private readonly strips = new Map<number, Piece & { lod: number; staged?: boolean }>();
  private readonly terrain = new Map<string, TerrainLeaf>();
  private readonly stagedTerrain = new Map<string, TerrainLeaf>();
  private prefetchStrips = new Set<number>();
  private prefetchTerrain = new Map<string, { level: number; ix: number; iz: number; dist: number }>();
  private splitNodes = new Set<string>();
  private readonly terrainCoverageOn = typeof location !== 'undefined' && new URLSearchParams(location.search).get('terraincoverage') !== '0';
  private terrainCoverage: TerrainCoverage | null = null;
  private readonly tiles = new Map<string, Piece & { far: boolean; lod: FloraLod }>();
  private readonly grass = new Map<string, Piece & { near: boolean }>();
  private wantGrass = new Map<string, { gx: number; gz: number; dist: number; near: boolean }>();
  private readonly grassMat = grassMaterial(GRASS_FADE, GRASS_KEEP_FAR);
  private readonly flowerMat = flowerMaterial(GRASS_FADE, GRASS_KEEP_FAR);
  private readonly grassGeo = buildGrassTuft();
  private readonly woods = new Map<string, Piece>();
  private wantWoods = new Map<string, { tx: number; tz: number; dist: number }>();
  private readonly woodsMat = farWoodsMaterial(WOODS_FADE);
  private readonly woodsGeo = buildWoodsCard();
  private readonly flowerGeo = buildFlower();
  private wantStrips = new Map<number, number>();
  private wantTerrain = new Map<string, { level: number; ix: number; iz: number; dist: number }>();
  private wantTiles = new Map<string, { tx: number; tz: number; far: boolean; lod: FloraLod; dist: number }>();
  /** water sheets (lakes whole, rivers in lengths) and bridges, keyed L<slot>, R<slot>/<chunk>, B<slot> */
  private readonly water = new Map<string, Piece>();
  private wantWater = new Map<string, { f: WaterFeature | Gallery; chunk: number; dist: number }>();
  private readonly lakeBuilds = new Map<string, LakeBuild>();
  private readonly waterMat = waterMaterial();
  private readonly bridgeMat = surfaceMaterial({ vertexColors: true, flat: true, snowCap: 0, side: THREE.DoubleSide });
  /** (world version 5) the galleries, tunnels and sheds over the shelf roads (galleryBuild.ts): their rock, under snow its own, and a tunnel's lamps unlit */
  private readonly galleryMat = surfaceMaterial({ vertexColors: true, flat: true, snowCap: 0, side: THREE.DoubleSide });
  private readonly gallerySnowMat = surfaceMaterial({ vertexColors: true, flat: true, snowCap: 0.9, side: THREE.DoubleSide });
  private readonly lampMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  private readonly gals: Gallery[] = [];
  private readonly feats: WaterFeature[] = [];
  /** the sea along a chapter, a kilometre of road to a sheet, keyed <chapter>/<length> */
  private readonly seas = new Map<string, Piece>();
  private wantSeas = new Map<string, { c: Coast; i: number; dist: number }>();
  private readonly coasts: Coast[] = [];
  /** the places by the road and what lies on its verges: one mesh each, keyed by the site's id */
  private readonly sites = new Map<string, Piece>();
  private wantSites = new Map<string, { site: Site; dist: number }>();
  private readonly siteList: Site[] = [];
  // (the builder gives every face its own exact normal: normals from screen derivatives turn to speckle
  // on a wall the sun grazes when one stands a hand's breadth from it)
  private readonly siteMat = surfaceMaterial({ vertexColors: true, snowCap: 0, brush: 1 });
  /** … and in the mountains, with old snow on every roof */
  private readonly siteSnowMat = surfaceMaterial({ vertexColors: true, snowCap: 0.7, brush: 1 });
  private readonly rp = { x: 0, z: 0, nx: 0, nz: 0 };
  private jobs: Job[] = [];
  /** builds in progress, spread over several turns (grass and far woods), keyed by what they build */
  private readonly slicing = new Map<string, Slices<unknown>>();
  private planX = NaN;
  private planZ = NaN;
  private planLX = NaN;
  private planLZ = NaN;
  private readonly workerClient: WorldBuildClient;
  private workerEpoch = 0;
  private readonly terrainInflight = new Map<string, number>();
  private readonly stripInflight = new Map<number, { id: number; lod: number }>();
  private readonly readyResults: WorkerResponse[] = [];
  private readonly offRebase: () => void;
  private readonly offCrownFrame: (() => void) | null = null;
  private disposed = false;
  private readonly terrainMat = terrainMaterial();
  /** the land's leaves, drawn a batch at a time (every leaf is the same grid: 33 × 33 points and the skirts' 4 × 33) */
  private readonly terrainBatch: TerrainBatch;
  /** a world of version 2: the far ring's materials, by the first of the four chapters whose palettes they hold (farMaterial) */
  private readonly farMats = new Map<number, { mat: THREE.ShaderMaterial; pal: OwnPalettes; users: number }>();
  private readonly stripMat = roadStripMaterial();
  private readonly treeMat = foliageMaterial({ sway: 1, snowCap: 0 });
  private readonly coniferMat = foliageMaterial({ sway: 0.6, snowCap: 0.72, evergreen: true });
  private readonly rockMat = rockMaterial();
  private readonly poleMat = surfaceMaterial({ vertexColors: true, flat: true, snowCap: 0 });
  /** (V6) laid and cast: the bridges' and the portals' dressed stone, their concrete, the rock cut back for a gallery; a
   * dry-stone wall's stones each a stone of its own (render/materials.ts surfaceMaterial mason, block) */
  private readonly stoneMat = surfaceMaterial({ vertexColors: true, flat: true, snowCap: 0, side: THREE.DoubleSide, mason: 1 });
  private readonly concreteMat = surfaceMaterial({ vertexColors: true, flat: true, snowCap: 0, side: THREE.DoubleSide, mason: 2 });
  private readonly cutRockMat = surfaceMaterial({ vertexColors: true, flat: true, snowCap: 0, side: THREE.DoubleSide, mason: 3 });
  private readonly concreteSnowMat = surfaceMaterial({ vertexColors: true, flat: true, snowCap: 0.9, side: THREE.DoubleSide, mason: 2 });
  private readonly cutRockSnowMat = surfaceMaterial({ vertexColors: true, flat: true, snowCap: 0.9, side: THREE.DoubleSide, mason: 3 });
  private readonly wallStoneMat = surfaceMaterial({ vertexColors: true, flat: true, snowCap: 0, block: true });
  private readonly wireMat = wireMaterial();
  private readonly shadowMat = groundShadowMaterial();
  private readonly shadowGeo = (() => {
    const g = new THREE.PlaneGeometry(1, 1);
    g.rotateX(-Math.PI / 2);
    return g;
  })();
  /** the first renderer's plant templates: what a world of version 1 scatters (null in a world of version 2) */
  private readonly kinds: ScatterKinds | null;
  /** a world of version 2: the plants' registry and the one material they are all drawn with (null in a world of version 1) */
  private readonly plants: PlantRegistry | null;
  private readonly floraMat: THREE.ShaderMaterial | null;
  /** a world of version 2: the trees of the nearer tiles drawn as painted crowns (scene/crowns/crownView.ts); null in a world of version 1 */
  readonly crowns: CrownView | null;
  /**
   * a world of version 2: its grass, drawn as Painted Valley grows it (scene/meadow.ts) — rings of blades round the
   * eye out to some 120 m, read from a map of the land's samples round the vehicle; its grass tiles hold only its
   * flowers. Null in a world of version 1 (its tufts as they were), and where the quality draws no grass.
   */
  meadow: Meadow | null;
  private readonly proj = { s: 0, d: 0 };
  readonly group = new THREE.Group();
  private sCam = 0;
  /** the sites' objects not drawn here, the game making them things of their own (ModCar's wrecks: vehicles) */
  skipObject: ((o: SiteObject, site: Site) => boolean) | null = null;
  /** longest single build so far this session (ms): a proxy for streaming hitches */
  maxBuildMs = 0;
  totalBuilds = 0;

  constructor(
    private readonly core: RenderCore,
    readonly world: World,
    private readonly q: QualitySettings,
  ) {
    this.group.name = 'world';
    core.scene.add(this.group);
    const tv = TERRAIN_N + 1;
    this.terrainBatch = new TerrainBatch(core, this.group, 'world:terrain', tv * tv + 4 * tv, (TERRAIN_N * TERRAIN_N + 4 * TERRAIN_N) * 6);
    // (a world of version 2 draws what its flora field stands: the models of every plant in one atlas)
    this.plants = world.flora ? plantRegistry() : null;
    if (this.plants) floraUniforms.tPlants.value = this.plants.atlas.texture;
    this.floraMat = this.plants ? floraMaterial() : null;
    this.crowns = this.plants ? new CrownView(core) : null;
    if (this.crowns) {
      this.group.add(this.crowns.group);
      const crowns = this.crowns;
      const group = this.group;
      this.offCrownFrame = core.onFrame(() => {
        if (!group.visible) return;
        crowns.update();
      });
    }
    this.workerClient = new WorldBuildClient(world, (res) => this.onWorkerResult(res));
    this.meadow = this.plants && q.density >= 0.6 ? new Meadow(core, world, q.density) : null;
    this.kinds = this.plants ? null : buildScatterKinds();
    if (this.plants) {
      // … and paints its ground and its flowers by the flora field's ground cover. (The materials are made
      // where they always were, in the order they always were — the renderer draws in the order materials
      // were made, and a world of version 1 is to be drawn exactly as before — and told of the cover here,
      // before they are first used.)
      coverUniforms.uCoverSeed.value = world.seed | 0;
      this.terrainMat.defines.RT_COVER = '';
      this.stripMat.defines.RT_COVER = '';
      this.terrainMat.defines.RT_ALT = '';
      this.stripMat.defines.RT_ALT = '';
      this.flowerMat.defines.RT_HUE = '';
    }
    this.offRebase = core.onRebase?.(() => {
      const visit = (p: Piece): void => {
        for (const o of p.objects) {
          const w = o.userData.w as [number, number, number];
          core.place(o, w[0], w[1], w[2]);
          o.updateMatrix();
          o.updateMatrixWorld(true);
        }
      };
      this.strips.forEach(visit);
      this.terrainBatch.rebase();
      this.tiles.forEach(visit);
      this.grass.forEach(visit);
      this.woods.forEach(visit);
      this.water.forEach(visit);
      this.seas.forEach(visit);
      this.sites.forEach(visit);
      this.crowns?.onRebase();
    }) ?? (() => {});
  }

  /** a world piece's name by what it is drawn with (world:terrain, world:road, …): for the developer's figures and the performance gate (harness/shots/perf_gate.mjs) */
  private kinds_: Map<unknown, string> | null = null;
  private kindName(obj: THREE.Object3D): string {
    if (!this.kinds_) {
      const k = new Map<unknown, string>([
        [this.terrainMat, 'terrain'], [this.stripMat, 'road'], [this.poleMat, 'road-furniture'], [this.wireMat, 'road-wires'],
        [this.waterMat, 'water'], [this.bridgeMat, 'bridge'], [this.galleryMat, 'gallery'], [this.gallerySnowMat, 'gallery'], [this.stoneMat, 'bridge'], [this.concreteMat, 'bridge'], [this.cutRockMat, 'gallery'], [this.concreteSnowMat, 'gallery'], [this.cutRockSnowMat, 'gallery'], [this.wallStoneMat, 'road-furniture'], [this.lampMat, 'gallery'], [this.siteMat, 'site'], [this.siteSnowMat, 'site'],
        [this.grassMat, 'grass'], [this.flowerMat, 'flowers'], [this.woodsMat, 'far-woods'], [this.shadowMat, 'ground-shadow'],
        [this.treeMat, 'trees-v1'], [this.coniferMat, 'trees-v1'], [this.rockMat, 'rocks-v1'],
      ]);
      this.kinds_ = k;
    }
    return this.kinds_.get((obj as THREE.Mesh).material) ?? '';
  }

  private add(obj: THREE.Object3D, wx: number, wy: number, wz: number): THREE.Object3D {
    if (!obj.name) {
      const n = this.kindName(obj);
      if (n) obj.name = `world:${n}`;
    }
    obj.userData.w = [wx, wy, wz];
    this.core.place(obj, wx, wy, wz);
    obj.matrixAutoUpdate = false;
    this.group.add(obj);
    obj.updateMatrix();
    obj.updateMatrixWorld(true);
    return obj;
  }

  private drop(p: Piece): void {
    for (const o of p.objects) {
      this.group.remove(o);
      const m = o as THREE.Mesh;
      // geometries are per piece, except shared scatter models and the shared terrain index
      if (m.geometry && !(m as unknown as { isInstancedMesh?: boolean }).isInstancedMesh) m.geometry.dispose();
      if ((m as unknown as { isInstancedMesh?: boolean }).isInstancedMesh) (m as unknown as THREE.InstancedMesh).dispose();
      // (… and what a piece holds for itself: a far leaf its share of a material with palettes of its own)
      const own = o.userData.own as { dispose(): void }[] | undefined;
      if (own) for (const x of own) x.dispose();
    }
  }

  // ------------------------------------------------------------------------------------------ planning

  private plan(cx: number, cz: number, lx = cx, lz = cz, prefetch = true): void {
    this.planX = cx;
    this.planZ = cz;
    this.planLX = lx;
    this.planLZ = lz;
    const vs = this.q.viewScale;
    const sp = this.world.spine;
    sp.project(cx, cz, this.sCam, this.proj);
    this.sCam = this.proj.s;
    let sLook = this.sCam;
    const hasLook = lx !== cx || lz !== cz;
    if (hasLook) {
      sp.project(lx, lz, this.sCam, this.proj);
      sLook = this.proj.s;
    }
    // the palettes of four chapters in a row: the ones nearest to where one is (render/style.ts chapterRun)
    showChapters((c) => sp.plan.biomeOf(c), sp.plan.chapterAt(Math.max(0, this.sCam)), Math.max(0, this.sCam), sp.plan.starts);

    // ---- road strips
    const ds = sp.ds;
    const len = STRIP_STATIONS * ds;
    const wantS = new Map<number, number>();
    // (a road that ends at its start: no strip behind it)
    const c0 = this.world.deadEnd ? Math.max(0, Math.floor((this.sCam - 520) / len)) : Math.floor((this.sCam - 520) / len);
    const c1 = Math.floor((Math.max(this.sCam, sLook) + 3400 * vs) / len);
    const stripDist = (sPos: number): number =>
      hasLook ? Math.min(Math.abs(sPos - this.sCam), Math.abs(sPos - sLook)) : Math.abs(sPos - this.sCam);
    for (let c = c0; c <= c1; c++) {
      const dist = stripDist((c + 0.5) * len);
      const lod = dist < 380 ? 0 : dist < 1000 ? 1 : 2;
      // far strips are built four chunks to a mesh, keyed by the first chunk of the group
      if (lod === 2) {
        const g = Math.floor(c / FAR_SPAN) * FAR_SPAN;
        // only when the whole group is far; otherwise fall back to single far chunks
        const d0 = stripDist((g + 0.5) * len);
        const d1 = stripDist((g + FAR_SPAN - 0.5) * len);
        if (d0 >= 1000 && d1 >= 1000) {
          wantS.set(g + 0.5, 3);
          continue;
        }
      }
      wantS.set(c, lod);
    }
    this.wantStrips = wantS;
    const prefetchS = new Set<number>();
    if (prefetch) {
      for (let c = c1 + 1; c <= c1 + FAR_SPAN * 3; c++) {
        const g = Math.floor(c / FAR_SPAN) * FAR_SPAN;
        const gk = g + 0.5;
        if (!wantS.has(gk) && !wantS.has(c)) prefetchS.add(gk);
      }
    }
    this.prefetchStrips = prefetchS;

    // ---- terrain quadtree, then a coarse ring of 8 km leaves out to 20 km, then coarser ones (16 and 32 km a
    // side) out to the horizon, where the great ranges of the far country stand layer behind layer (relief.ts)
    const wantT = new Map<string, { level: number; ix: number; iz: number; dist: number }>();
    const prefetchT = new Map<string, { level: number; ix: number; iz: number; dist: number }>();
    const R = 6000 * vs;
    const RF = 20000 * vs;
    const RH = HORIZON_LAND * vs;
    const splitK = 1.2;
    const rawBoxDist = (px: number, pz: number, x0: number, z0: number, size: number): number => {
      const dx = px < x0 ? x0 - px : px > x0 + size ? px - x0 - size : 0;
      const dz = pz < z0 ? z0 - pz : pz > z0 + size ? pz - z0 - size : 0;
      return Math.hypot(dx, dz);
    };
    const boxDist = (x0: number, z0: number, size: number): number =>
      hasLook ? Math.min(rawBoxDist(cx, cz, x0, z0, size), rawBoxDist(lx, lz, x0, z0, size)) : rawBoxDist(cx, cz, x0, z0, size);
    // levels below 0 are the far ring (4 and 8 km leaves): they only split where they reach the detailed disc;
    // below −2 the horizon's (16 and 32 km): they split where they reach the far ring
    const nextSplitNodes = new Set<string>();
    const visit = (level: number, ix: number, iz: number): void => {
      const key = `${level}/${ix}/${iz}`;
      const size = TERRAIN_ROOT / Math.pow(2, level);
      const dist = boxDist(ix * size, iz * size, size);
      const factor = this.wantTerrain.has(key) ? 0.9 : this.splitNodes.has(key) ? 1.1 : 1.0;
      const split =
        level < -2 ? dist <= RF * factor
        : level < 0 ? dist <= R * factor
        : dist <= R * factor && level < TERRAIN_MAX_LEVEL && dist < size * splitK * factor;
      if (!split) {
        wantT.set(key, { level, ix, iz, dist });
        return;
      }
      // Prefetch coarser parent before 4 children leave split hysteresis band so coarsening swaps in 1 frame with 0 holes
      if (prefetch) {
        const approachingCoarsen =
          level < -2 ? dist > RF * 0.78
          : level < 0 ? dist > R * 0.78
          : dist > Math.min(R, size * splitK) * 0.78;
        if (approachingCoarsen) prefetchT.set(key, { level, ix, iz, dist });
      }
      nextSplitNodes.add(key);
      visit(level + 1, ix * 2, iz * 2);
      visit(level + 1, ix * 2 + 1, iz * 2);
      visit(level + 1, ix * 2, iz * 2 + 1);
      visit(level + 1, ix * 2 + 1, iz * 2 + 1);
    };
    const BIG = TERRAIN_ROOT * 16;
    const b0x = Math.floor((Math.min(cx, lx) - RH) / BIG);
    const b1x = Math.floor((Math.max(cx, lx) + RH) / BIG);
    const b0z = Math.floor((Math.min(cz, lz) - RH) / BIG);
    const b1z = Math.floor((Math.max(cz, lz) + RH) / BIG);
    for (let bz = b0z; bz <= b1z; bz++) {
      for (let bx = b0x; bx <= b1x; bx++) {
        if (boxDist(bx * BIG, bz * BIG, BIG) <= RH) visit(-4, bx, bz);
      }
    }
    if (prefetch) {
      const pMargin = 5000;
      const p0x = Math.floor((Math.min(cx, lx) - RH - pMargin) / BIG);
      const p1x = Math.floor((Math.max(cx, lx) + RH + pMargin) / BIG);
      const p0z = Math.floor((Math.min(cz, lz) - RH - pMargin) / BIG);
      const p1z = Math.floor((Math.max(cz, lz) + RH + pMargin) / BIG);
      for (let bz = p0z; bz <= p1z; bz++) {
        for (let bx = p0x; bx <= p1x; bx++) {
          const k = `-4/${bx}/${bz}`;
          if (wantT.has(k)) continue;
          const d = boxDist(bx * BIG, bz * BIG, BIG);
          if (d > RH && d <= RH + pMargin) prefetchT.set(k, { level: -4, ix: bx, iz: bz, dist: d });
        }
      }
    }
    this.prefetchTerrain = prefetchT;
    this.splitNodes = nextSplitNodes;
    this.wantTerrain = wantT;
    for (const [sk, s] of this.stagedTerrain) {
      if (!wantT.has(sk) && !prefetchT.has(sk)) {
        this.terrainBatch.remove(s.slot);
        if (s.own) for (const x of s.own) x.dispose();
        this.stagedTerrain.delete(sk);
      }
    }
    const presentTerrain = { has: (k: string) => this.terrain.has(k) || this.stagedTerrain.has(k) };
    this.terrainCoverage = this.terrainCoverageOn ? new TerrainCoverage(wantT, presentTerrain) : null;

    // ---- scatter tiles
    const wantK = new Map<string, { tx: number; tz: number; far: boolean; lod: FloraLod; dist: number }>();
    const Rt = 780 * vs;
    const t0x = Math.floor((Math.min(cx, lx) - Rt) / TILE);
    const t1x = Math.floor((Math.max(cx, lx) + Rt) / TILE);
    const t0z = Math.floor((Math.min(cz, lz) - Rt) / TILE);
    const t1z = Math.floor((Math.max(cz, lz) + Rt) / TILE);
    for (let tz = t0z; tz <= t1z; tz++) {
      for (let tx = t0x; tx <= t1x; tx++) {
        const txMid = (tx + 0.5) * TILE;
        const tzMid = (tz + 0.5) * TILE;
        const dist = hasLook ? Math.min(Math.hypot(txMid - cx, tzMid - cz), Math.hypot(txMid - lx, tzMid - lz)) : Math.hypot(txMid - cx, tzMid - cz);
        if (dist > Rt) continue;
        const far = dist > SCATTER_NEAR;
        // (a world of version 1 knows two levels: near and far)
        const lod = !this.plants ? (far ? LOD_FAR : LOD_NEAR) : dist <= SCATTER_FULL ? LOD_NEAR : !far ? LOD_CLOSE : dist <= SCATTER_MID ? LOD_MID : LOD_FAR;
        wantK.set(`${tx},${tz}`, { tx, tz, far, lod, dist });
      }
    }
    this.wantTiles = wantK;

    // ---- grass, close to the camera only
    const wantG = new Map<string, { gx: number; gz: number; dist: number; near: boolean }>();
    if (this.q.density >= 0.6) {
      const Rg = GRASS_RADIUS;
      const g0x = Math.floor((cx - Rg) / GRASS_TILE);
      const g1x = Math.floor((cx + Rg) / GRASS_TILE);
      const g0z = Math.floor((cz - Rg) / GRASS_TILE);
      const g1z = Math.floor((cz + Rg) / GRASS_TILE);
      for (let gz = g0z; gz <= g1z; gz++) {
        for (let gx = g0x; gx <= g1x; gx++) {
          const dx = cx < gx * GRASS_TILE ? gx * GRASS_TILE - cx : cx > (gx + 1) * GRASS_TILE ? cx - (gx + 1) * GRASS_TILE : 0;
          const dz = cz < gz * GRASS_TILE ? gz * GRASS_TILE - cz : cz > (gz + 1) * GRASS_TILE ? cz - (gz + 1) * GRASS_TILE : 0;
          const dist = Math.hypot(dx, dz);
          // (with the meadow's blades the tiles hold only the flowers, and those only the near tiles have)
          if (dist < Rg && (!this.meadow || dist < GRASS_NEAR)) wantG.set(`${gx},${gz}`, { gx, gz, dist, near: dist < GRASS_NEAR });
        }
      }
    }
    this.wantGrass = wantG;
    for (const [k, p] of this.grass) {
      // a tile changing ring is replaced when its rebuild is ready (makeGrass), not dropped now
      if (!wantG.has(k)) {
        this.drop(p);
        this.grass.delete(k);
      }
    }

    // ---- far woods: painted tree masses on 2 km tiles, from where the modelled trees end
    const wantW = new Map<string, { tx: number; tz: number; dist: number }>();
    const Rw = WOODS_FADE.out[1] * vs;
    for (let tz = Math.floor((cz - Rw) / WOODS_TILE); tz <= Math.floor((cz + Rw) / WOODS_TILE); tz++) {
      for (let tx = Math.floor((cx - Rw) / WOODS_TILE); tx <= Math.floor((cx + Rw) / WOODS_TILE); tx++) {
        const dist = boxDist(tx * WOODS_TILE, tz * WOODS_TILE, WOODS_TILE);
        if (dist < Rw) wantW.set(`${tx},${tz}`, { tx, tz, dist });
      }
    }
    this.wantWoods = wantW;
    // ---- the sea: seen from a long way along the coast
    const wantC = new Map<string, { c: Coast; i: number; dist: number }>();
    for (const c of this.world.sea.between(this.sCam - 13000, this.sCam + 13000, this.coasts)) {
      const n = seaChunks(c);
      for (let i = 0; i < n; i++) {
        const dist = Math.max(0, Math.abs(c.s0 + (i + 0.5) * SEA_CHUNK - this.sCam) - SEA_CHUNK / 2);
        if (dist < 12000 * vs) wantC.set(`${c.chapter}/${i}`, { c, i, dist });
      }
    }
    this.wantSeas = wantC;
    for (const [k, p] of this.seas) {
      if (!wantC.has(k)) {
        this.drop(p);
        this.seas.delete(k);
      }
    }
    // ---- places by the road; a building shows from further off than a crate on the verge
    const wantP = new Map<string, { site: Site; dist: number }>();
    this.siteList.length = 0;
    for (const site of this.world.sites.between(this.sCam - 1600, this.sCam + 2600 * vs, this.siteList)) {
      const dist = Math.hypot(site.x - cx, site.z - cz);
      if (dist < (site.kind === 'roadside' ? 1000 : 2400) * vs) wantP.set(site.id, { site, dist });
    }
    this.wantSites = wantP;
    for (const [k, p] of this.sites) {
      if (!wantP.has(k)) {
        this.drop(p);
        this.sites.delete(k);
      }
    }
    // builds in progress for what is no longer wanted (or wanted at another ring) are dropped
    for (const k of this.slicing.keys()) {
      const [kind, key, ring] = k.split('|');
      const keep = kind === 'w' ? wantW.has(key) : kind === 's' ? wantP.has(key) : kind === 'c' ? wantC.has(key) : wantG.get(key)?.near === (ring === '1');
      if (!keep) this.slicing.delete(k);
    }
    for (const [k, p] of this.woods) {
      if (!wantW.has(k)) {
        this.drop(p);
        this.woods.delete(k);
      }
    }

    // ---- water: lakes whole, rivers in lengths, and the bridges
    const wantV = new Map<string, { f: WaterFeature | Gallery; chunk: number; dist: number }>();
    const Rv = 5200 * vs;
    for (const f of this.world.water.between(this.sCam - Rv - 1500, this.sCam + Rv + 1500, this.feats)) {
      if (f.kind === 'lake') {
        const dist = Math.max(0, Math.hypot(f.cx - cx, f.cz - cz) - Math.max(f.a, f.b));
        if (dist < Rv) wantV.set(`L${f.slot}`, { f, chunk: 0, dist });
      } else if (f.kind === 'stream') {
        // (world version 5: a river beside the road, whole)
        const dist = Math.max(0, f.s0 - f.veer - this.sCam, this.sCam - f.s1 - f.veer);
        if (dist < 3800 * vs) wantV.set(`A${f.slot}`, { f, chunk: 0, dist });
      } else {
        const [c0r, c1r] = riverChunks(f);
        for (let c = c0r; c <= c1r; c++) {
          riverPoint(f, (c + 0.5) * RIVER_CHUNK, this.rp);
          const dist = Math.max(0, Math.hypot(this.rp.x - cx, this.rp.z - cz) - RIVER_CHUNK * 0.6);
          if (dist < 3800 * vs) wantV.set(`R${f.slot}/${c}`, { f, chunk: c, dist });
        }
        const db = Math.abs(f.s - this.sCam);
        if (db < 1500 * vs) wantV.set(`B${f.slot}`, { f, chunk: 0, dist: db });
      }
    }
    // (world version 5: the galleries, tunnels and avalanche sheds of the shelf roads — core/world/galleries.ts)
    for (const g of this.world.galleries.between(this.sCam - 1700 * vs, this.sCam + 1700 * vs, this.gals)) {
      const db = Math.max(0, g.s0 - this.sCam, this.sCam - g.s1);
      if (db < 1500 * vs) wantV.set(`G${g.slot}`, { f: g, chunk: 0, dist: db });
    }
    this.wantWater = wantV;
    for (const [k, p] of this.water) {
      if (!wantV.has(k)) {
        this.drop(p);
        this.water.delete(k);
      }
    }
    for (const k of this.lakeBuilds.keys()) if (!wantV.has(k)) this.lakeBuilds.delete(k);

    // ---- retire what is out of range right away (tiles); strips/terrain hold overlapping replacements atomically
    for (const [k, p] of this.tiles) {
      if (!wantK.has(k)) {
        this.drop(p);
        this.tiles.delete(k);
      }
    }

    // Drop stale inflight/ready worker jobs that are no longer wanted
    for (const key of this.terrainInflight.keys()) {
      if (!wantT.has(key) && !prefetchT.has(key)) this.terrainInflight.delete(key);
    }
    for (const [c, info] of this.stripInflight) {
      if (wantS.get(c) !== info.lod && !(info.lod === 3 && prefetchS.has(c))) this.stripInflight.delete(c);
    }
    const readyTerrain = new Set<string>();
    const readyStrips = new Set<string>();
    if (this.readyResults.length > 0) {
      let write = 0;
      for (let i = 0; i < this.readyResults.length; i++) {
        const r = this.readyResults[i];
        if (r.type === 'terrain') {
          if ((wantT.has(r.key) || prefetchT.has(r.key)) && !this.terrain.has(r.key) && !this.stagedTerrain.has(r.key)) {
            this.readyResults[write++] = r;
            readyTerrain.add(r.key);
          }
        } else if (wantS.get(r.c) === r.lod || (r.lod === 3 && prefetchS.has(r.c))) {
          this.readyResults[write++] = r;
          readyStrips.add(`${r.c}|${r.lod}`);
        }
      }
      this.readyResults.length = write;
    }

    // ---- job list, nearest first
    const jobs: Job[] = [];
    for (const [c, lod] of wantS) {
      const have = this.strips.get(c);
      if (have && have.lod === lod) continue;
      if (this.stripInflight.get(c)?.lod === lod) continue;
      if (readyStrips.has(`${c}|${lod}`)) continue;
      jobs.push({
        priority: stripDist((Math.floor(c) + 0.5) * len) * 0.5,
        kind: 'strip',
        c,
        lod,
        span: lod === 3 ? FAR_SPAN : 1,
        run: () => this.makeStrip(c, lod),
      });
    }
    for (const c of prefetchS) {
      const have = this.strips.get(c);
      if (have && have.lod === 3) continue;
      if (this.stripInflight.get(c)?.lod === 3) continue;
      if (readyStrips.has(`${c}|3`)) continue;
      jobs.push({
        priority: stripDist((Math.floor(c) + 0.5) * len) * 0.5 + 100,
        kind: 'strip',
        c,
        lod: 3,
        span: FAR_SPAN,
        run: () => this.makeStrip(c, 3),
      });
    }
    for (const [key, t] of wantT) {
      if (this.terrain.has(key) || this.stagedTerrain.has(key)) continue;
      if (this.terrainInflight.has(key) || readyTerrain.has(key)) continue;
      jobs.push({
        priority: t.dist,
        kind: 'terrain',
        key,
        level: t.level,
        ix: t.ix,
        iz: t.iz,
        run: () => this.makeTerrain(key, t.level, t.ix, t.iz),
      });
    }
    for (const [key, t] of prefetchT) {
      if (this.terrain.has(key) || this.stagedTerrain.has(key)) continue;
      if (this.terrainInflight.has(key) || readyTerrain.has(key)) continue;
      jobs.push({
        priority: t.dist + 200,
        kind: 'terrain',
        key,
        level: t.level,
        ix: t.ix,
        iz: t.iz,
        run: () => this.makeTerrain(key, t.level, t.ix, t.iz),
      });
    }
    for (const [key, t] of wantK) {
      const have = this.tiles.get(key);
      if (have && have.far === t.far && have.lod === t.lod) continue;
      jobs.push({ priority: t.dist + 150, run: () => this.makeTile(key, t.tx, t.tz, t.far, t.lod) });
    }
    for (const [key, t] of wantG) {
      const have = this.grass.get(key);
      if (have && have.near === t.near) continue;
      jobs.push({ priority: t.dist + 60, run: () => this.makeGrass(key, t.gx, t.gz, t.near) });
    }
    for (const [key, t] of wantW) {
      if (this.woods.has(key)) continue;
      jobs.push({ priority: t.dist * 0.5 + 400, run: () => this.makeWoods(key, t.tx, t.tz) });
    }
    for (const [key, t] of wantV) {
      if (this.water.has(key)) continue;
      jobs.push({ priority: t.dist * 0.6 + 120, run: () => this.makeWater(key) });
    }
    for (const [key, t] of wantC) {
      if (this.seas.has(key)) continue;
      jobs.push({ priority: t.dist * 0.4 + 150, run: () => this.makeSea(key) });
    }
    for (const [key, t] of wantP) {
      if (this.sites.has(key)) continue;
      jobs.push({ priority: t.dist * 0.5 + 90, run: () => this.makeSite(key) });
    }
    jobs.sort((a, b) => a.priority - b.priority);
    this.jobs = jobs;
    this.pruneTerrain();
    this.pruneStrips();
  }

  /** remove terrain leaves that are no longer wanted once covered, then promote staged siblings atomically */
  private pruneTerrain(): void {
    for (const [key, leaf] of this.terrain) {
      if (this.wantTerrain.has(key)) continue;
      let covered = this.terrainCoverage?.covered(leaf) ?? true;
      if (!this.terrainCoverage) for (const [wk, w] of this.wantTerrain) {
        let overlap: boolean;
        if (w.level >= leaf.level) {
          const sh = w.level - leaf.level;
          overlap = w.ix >> sh === leaf.ix && w.iz >> sh === leaf.iz;
        } else {
          const sh = leaf.level - w.level;
          overlap = leaf.ix >> sh === w.ix && leaf.iz >> sh === w.iz;
        }
        if (overlap && !this.terrain.has(wk) && !this.stagedTerrain?.has(wk)) {
          covered = false;
          break;
        }
      }
      if (covered) {
        this.terrainBatch.remove(leaf.slot);
        if (leaf.own) for (const x of leaf.own) x.dispose();
        this.terrain.delete(key);
      }
    }
    if (this.stagedTerrain && this.stagedTerrain.size > 0) {
      for (const [sk, s] of this.stagedTerrain) {
        if (!this.wantTerrain.has(sk)) {
          if (this.prefetchTerrain.has(sk)) continue;
          this.terrainBatch.remove(s.slot);
          if (s.own) for (const x of s.own) x.dispose();
          this.stagedTerrain.delete(sk);
          continue;
        }
        let hasOverlap = false;
        for (const leaf of this.terrain.values()) {
          if (overlapsTerrain(s, leaf)) {
            hasOverlap = true;
            break;
          }
        }
        if (!hasOverlap) {
          this.stagedTerrain.delete(sk);
          this.terrainBatch.setVisible(s.slot, true);
          this.terrain.set(sk, s);
        }
      }
    }
  }

  /** Hold old road strips across g+0.5 <-> [g0..g0+3] transitions until all wanted replacements exist, then swap in one frame. */
  private pruneStrips(): void {
    const wantS = this.wantStrips;
    for (const [c, p] of this.strips) {
      if (p.lod !== 3) continue;
      if (wantS.has(c)) {
        if (p.staged) {
          p.staged = false;
          for (const o of p.objects) o.visible = true;
        }
        continue;
      }
      if (this.prefetchStrips.has(c)) continue;
      const g0 = Math.floor(c);
      const needed: number[] = [];
      for (let k = g0; k < g0 + FAR_SPAN; k++) if (wantS.has(k)) needed.push(k);
      if (needed.length === 0) {
        this.drop(p);
        this.strips.delete(c);
      } else if (needed.every((k) => { const s = this.strips.get(k); return s !== undefined && s.lod !== 3; })) {
        this.drop(p);
        this.strips.delete(c);
        for (const k of needed) {
          const s = this.strips.get(k)!;
          if (s.staged) {
            s.staged = false;
            for (const o of s.objects) o.visible = true;
          }
        }
      }
    }
    for (const [c, p] of this.strips) {
      if (p.lod === 3) continue;
      if (!wantS.has(c)) {
        const gk = stripGroupKey(c);
        if (!p.staged && wantS.has(gk) && !this.strips.has(gk)) continue;
        this.drop(p);
        this.strips.delete(c);
      } else if (p.staged && !this.strips.has(stripGroupKey(c))) {
        p.staged = false;
        for (const o of p.objects) o.visible = true;
      }
    }
  }

  private onWorkerResult(res: WorkerResponse): void {
    if (this.disposed || res.epoch !== this.workerEpoch) return;
    if (res.type === 'terrain') {
      if (this.terrainInflight.get(res.key) !== res.id) return;
      this.terrainInflight.delete(res.key);
      if ((!this.wantTerrain.has(res.key) && !this.prefetchTerrain.has(res.key)) || this.terrain.has(res.key) || this.stagedTerrain.has(res.key)) return;
      this.readyResults.push(res);
    } else {
      if (this.stripInflight.get(res.c)?.id !== res.id) return;
      this.stripInflight.delete(res.c);
      if (this.wantStrips.get(res.c) !== res.lod && !(res.lod === 3 && this.prefetchStrips.has(res.c))) return;
      this.readyResults.push(res);
    }
  }

  private applyWorkerResult(res: WorkerResponse): void {
    if (res.type === 'terrain') {
      if ((!this.wantTerrain.has(res.key) && !this.prefetchTerrain.has(res.key)) || this.terrain.has(res.key) || this.stagedTerrain.has(res.key)) return;
      if (res.ok) this.commitTerrain(res.key, res.level, res.ix, res.iz, terrainToGeometry(res.data));
      else this.makeTerrain(res.key, res.level, res.ix, res.iz);
    } else {
      if (this.wantStrips.get(res.c) !== res.lod && !(res.lod === 3 && this.prefetchStrips.has(res.c))) return;
      if (res.ok) this.commitStrip(res.c, res.lod, stripToGeometry(res.data));
      else this.makeStrip(res.c, res.lod);
    }
  }

  // ------------------------------------------------------------------------------------------ building

  private makeStrip(c: number, lod: number): void {
    if (this.wantStrips.get(c) !== lod && !(lod === 3 && this.prefetchStrips.has(c))) return;
    // lod 3 = a far group: key is (first chunk + 0.5), mesh spans FAR_SPAN chunks at far detail
    const b = lod === 3 ? buildStrip(this.world, Math.floor(c), 2, FAR_SPAN) : buildStrip(this.world, c, lod);
    this.commitStrip(c, lod, b);
  }

  private commitStrip(c: number, lod: number, b: Built): void {
    const isWanted = this.wantStrips.get(c) === lod;
    const isPrefetch = lod === 3 && this.prefetchStrips.has(c);
    if (!isWanted && !isPrefetch) {
      b.geometry.dispose();
      return;
    }
    const holdStaged = (lod !== 3 && this.strips.has(stripGroupKey(c))) || (!isWanted && isPrefetch);
    const stripMesh = new THREE.Mesh(b.geometry, this.stripMat);
    // Render road strip ahead of terrain so Reversed-Z Early-Z rejects hidden sunken terrain under the road
    stripMesh.renderOrder = -6;
    const objects: THREE.Object3D[] = [this.add(stripMesh, b.wx, b.wy, b.wz)];
    if (lod <= 1 && ((c % POLE_SPAN) + POLE_SPAN) % POLE_SPAN === 0) {
      const p = buildPoles(this.world, c, POLE_SPAN);
      if (p.poles) {
        const poles = this.add(new THREE.Mesh(p.poles, this.poleMat), p.wx, p.wy, p.wz);
        castShadows(poles);
        objects.push(poles);
      }
      if (this.world.rules.version >= 2) {
        const length = STRIP_STATIONS * this.world.spine.ds;
        for (const fixtures of roadFixtures(this.world, c * length, (c + POLE_SPAN) * length, new THREE.Vector3(p.wx, p.wy, p.wz), this.poleMat, this.wallStoneMat)) {
          this.add(fixtures, p.wx, p.wy, p.wz);
          castShadows(fixtures);
          objects.push(fixtures);
        }
      }
      if (p.wires) objects.push(this.add(new THREE.LineSegments(p.wires, this.wireMat), p.wx, p.wy, p.wz));
    }
    if (holdStaged) for (const o of objects) o.visible = false;
    const old = this.strips.get(c);
    if (old) this.drop(old);
    this.strips.set(c, { objects, lod, staged: holdStaged });
  }

  private makeTerrain(key: string, level: number, ix: number, iz: number): void {
    if ((!this.wantTerrain.has(key) && !this.prefetchTerrain.has(key)) || this.terrain.has(key) || this.stagedTerrain.has(key)) return;
    const b = buildTerrain(this.world, level, ix, iz);
    this.commitTerrain(key, level, ix, iz, b);
  }

  private commitTerrain(key: string, level: number, ix: number, iz: number, b: Built): void {
    const isWanted = this.wantTerrain.has(key);
    const isPrefetch = !isWanted && this.prefetchTerrain.has(key);
    if ((!isWanted && !isPrefetch) || this.terrain.has(key) || this.stagedTerrain.has(key)) return;
    let mat = this.terrainMat;
    let own: { dispose(): void }[] | null = null;
    if (this.plants && b.chapters && (level < 0 || this.world.rules.version >= 11)) {
      // a leaf of the far ring in a world of version 2 keeps the palettes of its own chapters (render/style.ts
      // ownPalettes): far land may lie in a chapter the four rolling slots do not hold
      // (world version 11: so does every leaf nearer — its places are two and a half kilometres long at the least, and
      // of four in a row the nearest land of a fifth lay under four kilometres off, painted as the place four on: a
      // hillside of another belt's colours. A leaf's own palettes are right wherever the traveller goes.)
      const first = b.chapters[0];
      mat = this.farMaterial(first);
      own = [{ dispose: () => this.letFarMaterialGo(first) }];
    }
    const leafDesc = { level, ix, iz };
    let hasOverlap = isPrefetch;
    if (!hasOverlap) {
      for (const leaf of this.terrain.values()) {
        if (overlapsTerrain(leafDesc, leaf)) {
          hasOverlap = true;
          break;
        }
      }
    }
    // (its points are copied into a slot of the batch drawn with its material; the geometry itself is never drawn)
    const slot = this.terrainBatch.add(b.geometry, mat, b.wx, b.wy, b.wz, mat === this.terrainMat, !hasOverlap);
    const leaf: TerrainLeaf = { objects: [], level, ix, iz, slot, own };
    if (hasOverlap) this.stagedTerrain.set(key, leaf);
    else this.terrain.set(key, leaf);
    if (isWanted) this.terrainCoverage?.ready(key);
  }

  /**
   * The far land's material with the palettes of chapters `first` … `first` + 3, each in its own slot: the
   * rolling material's code and every other uniform of it, shared by every far leaf whose chapters begin there
   * (a few in all: the far ring's leaves begin in one of five or six chapters), and freed with the last of them.
   */
  private farMaterial(first: number): THREE.ShaderMaterial {
    let m = this.farMats.get(first);
    if (!m) {
      const plan = this.world.spine.plan;
      const biomes = [0, 0, 0, 0];
      for (let c = first; c < first + 4; c++) biomes[c & 3] = plan.biomeOf(c);
      const pal = ownPalettes(biomes);
      const t = this.terrainMat;
      const mat = new THREE.ShaderMaterial({ defines: { ...t.defines }, uniforms: { ...t.uniforms, ...pal.uniforms } as THREE.ShaderMaterial['uniforms'], vertexShader: t.vertexShader, fragmentShader: t.fragmentShader });
      this.farMats.set(first, (m = { mat, pal, users: 0 }));
    }
    m.users++;
    return m.mat;
  }

  private letFarMaterialGo(first: number): void {
    const m = this.farMats.get(first);
    if (!m || --m.users > 0) return;
    this.farMats.delete(first);
    m.mat.dispose();
    m.pal.dispose();
  }

  private makeTile(key: string, tx: number, tz: number, far: boolean, lod: FloraLod): void {
    const want = this.wantTiles.get(key);
    if (!want || want.far !== far || want.lod !== lod) return;
    if (this.plants) {
      this.makeFloraTile(key, tx, tz, lod);
      return;
    }
    // soft ground discs are only needed when there are no real cast shadows
    const s = buildScatter(this.world, tx, tz, far, this.q.shadowSize === 0);
    const objects: THREE.Object3D[] = [];
    for (const batch of s.batches) {
      const isShadow = batch.kind === 'shadow';
      const mat = isShadow ? this.shadowMat : batch.kind === 'rock' ? this.rockMat : batch.kind.startsWith('conifer') ? this.coniferMat : this.treeMat;
      const geo = batch.kind === 'shadow' ? this.shadowGeo : this.kinds![batch.kind];
      const mesh = new THREE.InstancedMesh(geo, mat, batch.count);
      (mesh.instanceMatrix.array as Float32Array).set(batch.matrices);
      mesh.instanceMatrix.needsUpdate = true;
      if (isShadow) mesh.renderOrder = 1;
      else {
        mesh.instanceColor = new THREE.InstancedBufferAttribute(batch.colors, 3);
        castShadows(mesh);
      }
      mesh.computeBoundingSphere();
      objects.push(this.add(mesh, s.wx, s.wy, s.wz));
    }
    const old = this.tiles.get(key);
    if (old) this.drop(old);
    this.tiles.set(key, { objects, far, lod });
  }

  /**
   * A scatter tile of a world of version 2: the plants the flora field stands there, one draw for its trees and
   * one for its shrubs and ground plants (scene/floraScatter.ts, scene/floraMesh.ts).
   */
  private makeFloraTile(key: string, tx: number, tz: number, lod: FloraLod): void {
    const s = buildFloraScatter(this.world, this.plants!, tx, tz, lod, this.q.shadowSize === 0, this.crowns);
    const objects: THREE.Object3D[] = [];
    if (this.crowns && s.crowns) {
      // the tile's painted crowns: drawn by the crowns' view, taken back from it when the tile goes (drop)
      const crowns = this.crowns;
      const token = crowns.setTile(key, s.crowns, s.crownCount);
      const holder = new THREE.Object3D();
      holder.userData.own = [{ dispose: () => crowns.dropTile(key, token) }];
      objects.push(this.add(holder, s.wx, s.wy, s.wz));
    }
    if (this.crowns && s.groundCrowns) {
      // … and its ground's plants the toolkit grows: a still tile of them, at the tile's own level
      const crowns = this.crowns;
      const gkey = `${key}|ground`;
      const token = crowns.setGroundTile(gkey, s.groundCrowns, s.groundCount, lod === LOD_MID ? 1 : 0);
      const holder = new THREE.Object3D();
      holder.userData.own = [{ dispose: () => crowns.dropTile(gkey, token) }];
      objects.push(this.add(holder, s.wx, s.wy, s.wz));
    }
    for (let bi = 0; bi < s.batches.length + s.groundBatches.length; bi++) {
      const isGround = bi >= s.batches.length;
      const b = isGround ? s.groundBatches[bi - s.batches.length] : s.batches[bi];
      const mesh = floraMesh(b, this.floraMat!, TILE);
      mesh.name = isGround ? 'world:flora-ground' : 'world:flora-trees';
      // (the shadow map reaches some 190 m from the camera: only the two nearest levels can stand in it. At the
      // nearest a plant throws its own shadow; at the close level the trees' far models throw the tile's, below)
      if (lod === LOD_NEAR) floraShadows(mesh);
      const placed = this.add(mesh, s.wx, s.wy, s.wz);
      if (lod >= LOD_MID && this.core.occlusion && mesh.geometry.boundingSphere) {
        const bs = mesh.geometry.boundingSphere;
        const r = bs.radius;
        const unreg = this.core.occlusion.register(
          `flora:${key}:${bi}`,
          placed,
          new THREE.Vector3(bs.center.x - r, bs.center.y - r, bs.center.z - r),
          new THREE.Vector3(bs.center.x + r, bs.center.y + r, bs.center.z + r),
          110,
        );
        (placed.userData.own ??= []).push({ dispose: unreg });
      }
      objects.push(placed);
    }
    if (s.shadows) {
      // drawn into the shadow map and nowhere else
      const mesh = floraMesh(s.shadows, this.floraMat!, TILE);
      mesh.name = 'world:flora-shadow';
      floraShadows(mesh, true);
      objects.push(this.add(mesh, s.wx, s.wy, s.wz));
    }
    if (s.discs) {
      const mesh = new THREE.InstancedMesh(this.shadowGeo, this.shadowMat, s.discCount);
      (mesh.instanceMatrix.array as Float32Array).set(s.discs);
      mesh.instanceMatrix.needsUpdate = true;
      mesh.renderOrder = 1;
      mesh.computeBoundingSphere();
      objects.push(this.add(mesh, s.wx, s.wy, s.wz));
    }
    const old = this.tiles.get(key);
    if (old) this.drop(old);
    this.tiles.set(key, { objects, far: lod >= LOD_MID, lod });
  }

  /** an instanced mesh of `template` with per-instance root and info attributes */
  private instanced(template: THREE.BufferGeometry, mat: THREE.Material, roots: Float32Array, info: Float32Array, count: number): THREE.Mesh {
    const geo = new THREE.InstancedBufferGeometry();
    for (const [name, attr] of Object.entries(template.attributes)) geo.setAttribute(name, (attr as THREE.BufferAttribute).clone());
    geo.setAttribute('aRoot', new THREE.InstancedBufferAttribute(roots, 4));
    geo.setAttribute('aInfo', new THREE.InstancedBufferAttribute(info, 4));
    geo.instanceCount = count;
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(GRASS_TILE / 2, 0, GRASS_TILE / 2), GRASS_TILE * 0.75 + 6);
    return new THREE.Mesh(geo, mat);
  }

  /**
   * Advance the sliced build `id` (made by `make` the first time) for about SLICE_MS; if it is not
   * finished, carry on at the next turn ahead of everything else. Returns the result once done.
   */
  private slice<T>(id: string, make: () => Slices<T>, again: () => void): { done: true; value: T } | { done: false } {
    let g = this.slicing.get(id) as Slices<T> | undefined;
    if (!g) this.slicing.set(id, (g = make()));
    const t0 = performance.now();
    for (;;) {
      const r = g.next();
      if (r.done) {
        this.slicing.delete(id);
        return { done: true, value: r.value };
      }
      if (performance.now() - t0 > SLICE_MS) break;
    }
    this.jobs.unshift({ priority: 0, run: again });
    return { done: false };
  }

  private makeWoods(key: string, tx: number, tz: number): void {
    if (!this.wantWoods.has(key) || this.woods.has(key)) return;
    const r = this.slice<WoodsTile | null>(`w|${key}|`, () => woodsSlices(this.world, tx, tz), () => this.makeWoods(key, tx, tz));
    if (!r.done) return;
    const w = r.value;
    const objects: THREE.Object3D[] = [];
    if (w) {
      const mesh = this.instanced(this.woodsGeo, this.woodsMat, w.roots, w.info, w.count);
      const mid = (w.minY + w.maxY) / 2;
      mesh.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(WOODS_TILE / 2, mid, WOODS_TILE / 2), WOODS_TILE * 0.72 + (w.maxY - w.minY) / 2 + 40);
      const placed = this.add(mesh, w.wx, w.wy, w.wz);
      if (this.core.occlusion) {
        const unreg = this.core.occlusion.register(
          `woods:${key}`,
          placed,
          new THREE.Vector3(0, w.minY - 8, 0),
          new THREE.Vector3(WOODS_TILE, w.maxY + 46, WOODS_TILE),
          180,
        );
        (placed.userData.own ??= []).push({ dispose: unreg });
      }
      objects.push(placed);
    }
    this.woods.set(key, { objects });
  }

  /** a lake's sheet (a few rows per call until it is whole), a length of river, or a bridge */
  private makeWater(key: string): void {
    const want = this.wantWater.get(key);
    if (!want || this.water.has(key)) return;
    const f = want.f;
    if (key[0] === 'L') {
      let build = this.lakeBuilds.get(key);
      if (!build) this.lakeBuilds.set(key, (build = new LakeBuild(this.world, f as Lake)));
      if (!build.step()) {
        // not whole yet: carry on at the next turn, ahead of everything else
        this.jobs.unshift({ priority: 0, run: () => this.makeWater(key) });
        return;
      }
      this.lakeBuilds.delete(key);
      const r = build.result!;
      const mesh = new THREE.Mesh(r.geometry, this.waterMat);
      mesh.renderOrder = 3;
      this.water.set(key, { objects: [this.add(mesh, r.wx, r.wy, r.wz)] });
    } else if (key[0] === 'R') {
      const r = buildRiverChunk(this.world, f as River, want.chunk);
      const objects: THREE.Object3D[] = [];
      if (r) {
        const mesh = new THREE.Mesh(r.geometry, this.waterMat);
        mesh.renderOrder = 3;
        objects.push(this.add(mesh, r.wx, r.wy, r.wz));
      }
      this.water.set(key, { objects });
    } else if (key[0] === 'A') {
      const r = buildStream(this.world, f as Stream);
      const objects: THREE.Object3D[] = [];
      if (r) {
        const mesh = new THREE.Mesh(r.geometry, this.waterMat);
        mesh.renderOrder = 3;
        objects.push(this.add(mesh, r.wx, r.wy, r.wz));
      }
      this.water.set(key, { objects });
    } else if (key[0] === 'G') {
      const gm = buildGallery(this.world, f as Gallery);
      const mesh = this.add(new THREE.Mesh(gm.geometry, gm.snowy ? this.gallerySnowMat : this.galleryMat), gm.wx, gm.wy, gm.wz);
      castShadows(mesh);
      const objects: THREE.Object3D[] = [mesh];
      // (V6: its dressed stone, its concrete, its rock cut back)
      for (const [geo, mat] of [[gm.stone, this.stoneMat], [gm.concrete, gm.snowy ? this.concreteSnowMat : this.concreteMat], [gm.rock, gm.snowy ? this.cutRockSnowMat : this.cutRockMat]] as const) {
        if (!geo) continue;
        const part = this.add(new THREE.Mesh(geo, mat), gm.wx, gm.wy, gm.wz);
        castShadows(part);
        objects.push(part);
      }
      if (gm.lamps) objects.push(this.add(new THREE.Mesh(gm.lamps, this.lampMat), gm.wx, gm.wy, gm.wz));
      if (gm.lid) {
        // (world version 11: a gate's tunnel — the ridge's ground over its cut is the land's own, in the land's paint and
        // the palettes of its own chapters, as a leaf of the land is)
        let mat = this.terrainMat;
        let own: { dispose(): void }[] | null = null;
        if (this.plants) {
          const first = gm.lidChapter;
          mat = this.farMaterial(first);
          own = [{ dispose: () => this.letFarMaterialGo(first) }];
        }
        const lid = this.add(new THREE.Mesh(gm.lid, mat), gm.wx, gm.wy, gm.wz);
        lid.name = 'gate:lid';
        if (own) lid.userData.own = own;
        objects.push(lid);
      }
      this.water.set(key, { objects });
    } else {
      const b = buildBridge(this.world, f as River);
      const mesh = this.add(new THREE.Mesh(b.geometry, this.bridgeMat), b.wx, b.wy, b.wz);
      castShadows(mesh);
      const objects: THREE.Object3D[] = [mesh];
      // (V6: its dressed stone and its concrete)
      for (const [geo, mat] of [[b.stone, this.stoneMat], [b.concrete, this.concreteMat]] as const) {
        if (!geo) continue;
        const part = this.add(new THREE.Mesh(geo, mat), b.wx, b.wy, b.wz);
        castShadows(part);
        objects.push(part);
      }
      this.water.set(key, { objects });
    }
  }

  /** a kilometre of a coast's sea, built a few rows per turn */
  private makeSea(key: string): void {
    const want = this.wantSeas.get(key);
    if (!want || this.seas.has(key)) return;
    const r = this.slice<WaterSheet | null>(`c|${key}|`, () => seaSlices(this.world, want.c, want.i), () => this.makeSea(key));
    if (!r.done) return;
    const objects: THREE.Object3D[] = [];
    if (r.value) {
      const mesh = new THREE.Mesh(r.value.geometry, this.waterMat);
      mesh.renderOrder = 3;
      objects.push(this.add(mesh, r.value.wx, r.value.wy, r.value.wz));
    }
    this.seas.set(key, { objects });
  }

  /** a car laid a post or a board flat at arc length s: the poles and the furniture of that stretch are drawn again */
  redrawFurniture(s: number): void {
    const len = STRIP_STATIONS * this.world.spine.ds;
    const c = Math.floor(s / len);
    const g = c - (((c % POLE_SPAN) + POLE_SPAN) % POLE_SPAN);
    const piece = this.strips.get(g);
    if (!piece || piece.lod > 1) return;
    const p = buildPoles(this.world, g, POLE_SPAN);
    for (const o of piece.objects) {
      if (!(o instanceof THREE.Mesh) || o instanceof THREE.InstancedMesh || o.material !== this.poleMat || !p.poles) continue;
      o.geometry.dispose();
      o.geometry = p.poles;
      p.poles = null;
    }
    // (the wires are as they were)
    p.poles?.dispose();
    p.wires?.dispose();
  }

  /** something of a site was moved (a car shoved a crate): draw it again */
  redrawSite(id: string): void {
    const p = this.sites.get(id);
    if (p) {
      this.drop(p);
      this.sites.delete(id);
    }
    this.slicing.delete(`s|${id}|`);
    // (the next update plans again and finds it missing)
    this.planX = NaN;
  }

  /** a place by the road, or a wreck or a heap of crates on its verge: built a few things per turn */
  private makeSite(key: string): void {
    const want = this.wantSites.get(key);
    if (!want || this.sites.has(key)) return;
    const site = want.site;
    const r = this.slice<THREE.BufferGeometry>(`s|${key}|`, () => siteSlices(site, this.skipObject ?? undefined), () => this.makeSite(key));
    if (!r.done) return;
    const mesh = this.add(new THREE.Mesh(r.value, regionById(site.biome).kin === 'alpine' ? this.siteSnowMat : this.siteMat), site.x, site.y, site.z);
    castShadows(mesh);
    if (this.core.occlusion) {
      r.value.computeBoundingBox();
      if (r.value.boundingBox && !r.value.boundingBox.isEmpty()) {
        const unreg = this.core.occlusion.register(
          `site:${key}`,
          mesh,
          r.value.boundingBox.min,
          r.value.boundingBox.max,
          90,
        );
        (mesh.userData.own ??= []).push({ dispose: unreg });
      }
    }
    const objects: THREE.Object3D[] = [mesh];
    // (the second weathering sample: the place's stains, multiplied into its walls and floors — scene/wallStains.ts)
    const stains = r.value.userData.stains as THREE.BufferGeometry | undefined;
    if (stains) {
      const sm = this.add(new THREE.Mesh(stains, wallStainMaterial()), site.x, site.y, site.z);
      sm.name = 'site:stains';
      sm.renderOrder = 2;
      objects.push(sm);
    }
    this.sites.set(key, { objects });
  }

  private makeGrass(key: string, gx: number, gz: number, near: boolean): void {
    const want = this.wantGrass.get(key);
    if (!want || want.near !== near) return;
    const flowersOnly = this.meadow !== null;
    const r = this.slice<GrassTile | null>(`g|${key}|${near ? 1 : 0}`, () => grassSlices(this.world, gx, gz, this.q.density, near, flowersOnly), () => this.makeGrass(key, gx, gz, near));
    if (!r.done) return;
    const g = r.value;
    const objects: THREE.Object3D[] = [];
    if (g) {
      if (g.count > 0) objects.push(this.add(this.instanced(this.grassGeo, this.grassMat, g.roots, g.info, g.count), g.wx, g.wy, g.wz));
      if (g.flowers > 0) objects.push(this.add(this.instanced(this.flowerGeo, this.flowerMat, g.flowerRoots, g.flowerInfo, g.flowers), g.wx, g.wy, g.wz));
    }
    const old = this.grass.get(key);
    if (old) this.drop(old);
    this.grass.set(key, { objects, near });
  }

  // ------------------------------------------------------------------------------------------ frame

  /**
   * @param cx,cz   camera position in world space
   * @param budgetMs time allowed for building this frame; Infinity builds everything now
   * @param vx,vz   optional world velocity (m/s) for lookahead prefetch
   */
  update(cx: number, cz: number, budgetMs: number, vx = 0, vz = 0): void {
    if (this.disposed) return;
    const t0 = performance.now();
    // the meadow's map first, the samples nearest the vehicle first: a share of the time, all of it after a jump
    if (this.meadow) this.meadow.update(cx, cz, budgetMs >= 30 ? budgetMs : Math.min(budgetMs * 0.35, 1.2));
    const speed = Math.hypot(vx, vz);
    let lx = cx;
    let lz = cz;
    if (speed >= 1.5) {
      const scale = Math.min(4.0, 180 / speed);
      lx = cx + vx * scale;
      lz = cz + vz * scale;
    }
    const syncAll = budgetMs >= 1000;
    if (syncAll && (this.terrainInflight.size > 0 || this.stripInflight.size > 0 || this.readyResults.length > 0)) {
      while (this.readyResults.length > 0) this.applyWorkerResult(this.readyResults.shift()!);
      if (this.terrainInflight.size > 0 || this.stripInflight.size > 0) {
        this.workerEpoch++;
        this.terrainInflight.clear();
        this.stripInflight.clear();
        this.planX = NaN;
      }
    }
    const moved = Math.hypot(cx - this.planX, cz - this.planZ);
    const movedL = Math.hypot(lx - this.planLX, lz - this.planLZ);
    if (!(moved < 14 && movedL < 14)) this.plan(cx, cz, lx, lz, !syncAll);

    let ran = 0;
    if (syncAll) {
      while (this.readyResults.length > 0) {
        this.applyWorkerResult(this.readyResults.shift()!);
        ran++;
      }
      while (this.jobs.length > 0) {
        const job = this.jobs.shift()!;
        job.run();
        this.totalBuilds++;
        ran++;
      }
    } else {
      while (this.readyResults.length > 0) {
        const res = this.readyResults.shift()!;
        const tj = performance.now();
        this.applyWorkerResult(res);
        const ms = performance.now() - tj;
        if (ms > this.maxBuildMs && Number.isFinite(budgetMs)) this.maxBuildMs = ms;
        this.totalBuilds++;
        ran++;
        if (performance.now() - t0 > budgetMs) break;
      }
      if (this.workerClient.available && this.jobs.length > 0) {
        let write = 0;
        for (let i = 0; i < this.jobs.length; i++) {
          const job = this.jobs[i];
          if (this.workerClient.inflightCount < this.workerClient.maxInflight && job.kind === 'terrain') {
            const id = this.workerClient.dispatchTerrain(this.workerEpoch, job.key!, job.level!, job.ix!, job.iz!);
            if (id !== null) {
              this.terrainInflight.set(job.key!, id);
              continue;
            }
          } else if (this.workerClient.inflightCount < this.workerClient.maxInflight && job.kind === 'strip') {
            const id = this.workerClient.dispatchStrip(this.workerEpoch, job.c!, job.lod!, job.span!);
            if (id !== null) {
              this.stripInflight.set(job.c!, { id, lod: job.lod! });
              continue;
            }
          }
          this.jobs[write++] = job;
        }
        this.jobs.length = write;
      }
      if (this.jobs.length > 0 && (ran === 0 || performance.now() - t0 <= budgetMs)) {
        let idx = 0;
        while (idx < this.jobs.length) {
          const job = this.jobs[idx];
          if (this.workerClient.available && (job.kind === 'terrain' || job.kind === 'strip')) {
            idx++;
            continue;
          }
          this.jobs.splice(idx, 1);
          const tj = performance.now();
          job.run();
          const ms = performance.now() - tj;
          if (ms > this.maxBuildMs && Number.isFinite(budgetMs)) this.maxBuildMs = ms;
          this.totalBuilds++;
          ran++;
          if (performance.now() - t0 > budgetMs) break;
        }
      }
    }
    if (ran > 0 || this.stagedTerrain.size > 0) this.pruneTerrain();
    if (ran > 0) this.pruneStrips();
  }


  get pending(): number {
    return this.jobs.length + this.terrainInflight.size + this.stripInflight.size + this.readyResults.length + (this.meadow && this.meadow.group.visible ? this.meadow.pending : 0);
  }

  /** Conservatively filter terrain BatchedMesh leaves and meadow rings against indoor portal openings using exact AABBs. */
  setPortalFilter(
    fn: ((box: THREE.Box3) => boolean) | null,
    indoorExclude: { x0: number; x1: number; z0: number; z1: number } | null = null,
  ): void {
    this.terrainBatch.setPortalBoxFilter(fn);
    if (this.meadow) {
      this.meadow.portalBoxFilter = fn;
      this.meadow.indoorExclude = indoorExclude;
    }
  }

  get terrainLeafCount(): number {
    return this.terrainBatch.leaves;
  }

  /** Materials owned by WorldView (including lazy batched/instanced/far materials) for startup PSO precompilation. */
  warmMaterials(): {
    batched: THREE.ShaderMaterial[];
    instanced: THREE.ShaderMaterial[];
    instancedColor: THREE.ShaderMaterial[];
    meshes: THREE.ShaderMaterial[];
    water: THREE.ShaderMaterial;
    woods: THREE.ShaderMaterial;
    grass: THREE.ShaderMaterial;
    flower: THREE.ShaderMaterial;
    flora: THREE.ShaderMaterial | null;
    wire: THREE.ShaderMaterial;
    lamp: THREE.MeshBasicMaterial;
  } {
    const farMat = this.farMaterial(0);
    return {
      batched: [this.terrainMat, farMat],
      instanced: [this.shadowMat],
      instancedColor: [this.rockMat, this.treeMat, this.coniferMat, this.wallStoneMat, this.poleMat],
      meshes: [
        this.stripMat,
        this.poleMat,
        this.stoneMat,
        this.concreteMat,
        this.cutRockMat,
        this.concreteSnowMat,
        this.cutRockSnowMat,
        this.bridgeMat,
        this.galleryMat,
        this.gallerySnowMat,
        this.siteMat,
        this.siteSnowMat,
      ],
      water: this.waterMat,
      woods: this.woodsMat,
      grass: this.grassMat,
      flower: this.flowerMat,
      flora: this.floraMat,
      wire: this.wireMat,
      lamp: this.lampMat,
    };
  }

  /** Live streaming view distance multiplier (0.6..1.25) from Display Settings. */
  setViewScale(vs: number): void {
    const next = Math.max(0.5, Math.min(1.5, vs));
    if (Math.abs(this.q.viewScale - next) < 1e-3) return;
    this.q.viewScale = next;
    this.splitNodes.clear();
    this.planX = NaN;
    this.planZ = NaN;
    this.planLX = NaN;
    this.planLZ = NaN;
  }

  /** Live grass density level (0=off, 1=low, 2=med, 3=high) from Display Settings. */
  setGrassDensity(level: 0 | 1 | 2 | 3): void {
    const d = level === 0 ? 0 : level === 1 ? 0.45 : level === 2 ? 0.72 : 1.0;
    this.q.density = d;
    if (this.plants) {
      if (level > 0 && !this.meadow) {
        this.meadow = new Meadow(this.core, this.world, 1.0);
      }
      this.meadow?.setDensity(level);
    }
    if (level === 0) {
      for (const p of this.grass.values()) this.drop(p);
      this.grass.clear();
    }
    this.planX = NaN;
    this.planZ = NaN;
    this.planLX = NaN;
    this.planLZ = NaN;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.workerEpoch++;
    this.workerClient.dispose();
    this.terrainInflight.clear();
    this.stripInflight.clear();
    this.readyResults.length = 0;
    this.jobs.length = 0;
    this.slicing.clear();
    this.lakeBuilds.clear();
    this.offRebase();
    this.offCrownFrame?.();
    for (const p of this.strips.values()) this.drop(p);
    this.strips.clear();
    for (const p of this.tiles.values()) this.drop(p);
    this.tiles.clear();
    for (const p of this.grass.values()) this.drop(p);
    this.grass.clear();
    for (const p of this.woods.values()) this.drop(p);
    this.woods.clear();
    for (const p of this.water.values()) this.drop(p);
    this.water.clear();
    for (const p of this.seas.values()) this.drop(p);
    this.seas.clear();
    for (const p of this.sites.values()) this.drop(p);
    this.sites.clear();
    for (const leaf of this.terrain.values()) {
      this.terrainBatch.remove(leaf.slot);
      if (leaf.own) for (const x of leaf.own) x.dispose();
    }
    this.terrain.clear();
    for (const leaf of this.stagedTerrain.values()) {
      this.terrainBatch.remove(leaf.slot);
      if (leaf.own) for (const x of leaf.own) x.dispose();
    }
    this.stagedTerrain.clear();
    for (const m of this.farMats.values()) {
      m.mat.dispose();
      m.pal.dispose();
    }
    this.farMats.clear();
    this.crowns?.dispose();
    this.meadow?.dispose();
    this.grassGeo.dispose();
    this.woodsGeo.dispose();
    this.flowerGeo.dispose();
    this.shadowGeo.dispose();
    this.terrainMat.dispose();
    this.stripMat.dispose();
    this.treeMat.dispose();
    this.coniferMat.dispose();
    this.rockMat.dispose();
    this.poleMat.dispose();
    this.stoneMat.dispose();
    this.concreteMat.dispose();
    this.cutRockMat.dispose();
    this.concreteSnowMat.dispose();
    this.cutRockSnowMat.dispose();
    this.wallStoneMat.dispose();
    this.wireMat.dispose();
    this.shadowMat.dispose();
    this.waterMat.dispose();
    this.bridgeMat.dispose();
    this.galleryMat.dispose();
    this.gallerySnowMat.dispose();
    this.lampMat.dispose();
    this.siteMat.dispose();
    this.siteSnowMat.dispose();
    this.grassMat.dispose();
    this.flowerMat.dispose();
    this.woodsMat.dispose();
    this.floraMat?.dispose();
    this.core.scene.remove(this.group);
  }

  get counts(): { strips: number; terrain: number; tiles: number; sites: number; pending: number } {
    return { strips: this.strips.size, terrain: this.terrain.size, tiles: this.tiles.size + this.grass.size, sites: this.sites.size, pending: this.pending };
  }
}
