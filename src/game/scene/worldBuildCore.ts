/**
 * Pure Three-free typed-array builders for terrain leaves and road strips, with isolated
 * per-worker/per-caller scratch state (`WorldBuildScratch`) so Web Workers and interleaved
 * main-thread calls never collide on module-level buffers.
 */
import { smoothstep } from '../../core/math/util';
import { BIOMES } from '../../core/world/biomes';
import { ECO_PLOT, ECO_ROAD, ECO_SITE, ECO_WET, Ecotope, ROAD_CLEAR } from '../../core/world/ecotope';
import type { CoverParams } from '../../core/world/flora';
import { floraTableOf } from '../../core/world/floraTables';
import { LandParams } from '../../core/world/landform';
import { roadStyleAt } from '../../core/world/roadStyles';
import { SpineSample } from '../../core/world/spine';
import { ROAD_EDGE, TerrainPoint, type World } from '../../core/world/terrain';
import { DECK_HALF, KERB_AT, KERB_HEIGHT, type River } from '../../core/world/water';
import { canopyOf, clingOf, woodHeight, woodOnSlope } from './floraCanopy';
import { rowCoord } from './floraCover';
import { cacheBlockedTerrainIndex } from './terrainCacheOrder';
import { floraOf, woodland } from './woodland';

export { ROAD_EDGE };

/** Must match `src/game/render/terrainMaterials.ts` (`GROUND_FAR`, `ON_LANDFORM`). */
export const GROUND_FAR = 2000;
export const ON_LANDFORM = 16384;

export const STRIP_STATIONS = 32;
export const STRIP_HALF = 40;
const SKIRT_AT = 44;
export const COLS_FULL = [-SKIRT_AT, -40, -30, -22, -15, -10, -7, -5.4, -4.5, -3.25, -1.6, 0, 1.6, 3.25, 4.5, 5.4, 7, 10, 15, 22, 30, 40, SKIRT_AT];
const COLS_FAR = [-SKIRT_AT, -40, -22, -10, -4.5, -3.25, 0, 3.25, 4.5, 10, 22, 40, SKIRT_AT];
export const STRIP_LODS = [
  { stride: 1, cols: COLS_FULL },
  { stride: 2, cols: COLS_FULL },
  { stride: 4, cols: COLS_FAR },
];

export const TERRAIN_N = 32;
export const TERRAIN_ROOT = 2048;
export const TERRAIN_MAX_LEVEL = 3; // 2048 -> 256 m leaves (8 m grid; the road strip covers the nearest 40 m)

const LANDFORM_PROBE = 8;
const TP_PAD = TERRAIN_N + 3;

export interface WorldBuildScratch {
  tp: TerrainPoint;
  tq: TerrainPoint;
  st: SpineSample;
  eco: Ecotope;
  lp: LandParams;
  bridgeProbe: { river: River | null; mask: number };
  rowOne: Float32Array;
  tBed: Float32Array;
  tWood: Float32Array;
  tSlope: Float32Array;
  tLift: Float32Array;
  tCling: Float32Array;
  tRow: Float32Array;
  covers: CoverParams[];
  coversFor: string[];
}

export function createWorldBuildScratch(): WorldBuildScratch {
  return {
    tp: new TerrainPoint(),
    tq: new TerrainPoint(),
    st: new SpineSample(),
    eco: new Ecotope(),
    lp: new LandParams(),
    bridgeProbe: { river: null, mask: 0 },
    rowOne: new Float32Array(4),
    tBed: new Float32Array(TP_PAD * TP_PAD),
    tWood: new Float32Array(TP_PAD * TP_PAD),
    tSlope: new Float32Array(TP_PAD * TP_PAD),
    tLift: new Float32Array(TP_PAD * TP_PAD),
    tCling: new Float32Array(TP_PAD * TP_PAD),
    tRow: new Float32Array((TERRAIN_N + 1) * (TERRAIN_N + 1) * 4),
    covers: [],
    coversFor: [],
  };
}

export interface StripBuildData {
  pos: Float32Array;
  nrm: Float32Array;
  bw: Float32Array;
  gd: Float32Array;
  road: Float32Array;
  styles: Float32Array | null;
  cov: Float32Array | null;
  alt: Float32Array | null;
  idx: Uint16Array;
  wx: number;
  wy: number;
  wz: number;
}

export interface TerrainBuildData {
  pos: Float32Array;
  nrm: Float32Array;
  bw: Float32Array;
  gd: Float32Array;
  lift: Float32Array;
  cov: Float32Array | null;
  alt: Float32Array | null;
  wx: number;
  wy: number;
  wz: number;
  chapters: [number, number];
  maxLift: number;
}

/** how far the open terrain is lowered under the road strip */
export function stripSink(ad: number): number {
  return 2.2 * (1 - smoothstep(32, SKIRT_AT, ad));
}

export function sinkShare(world: World, t: TerrainPoint): number {
  let k = 1 - t.plot;
  if (world.deadEnd) k *= t.behind > 0 ? 0 : smoothstep(4, 12, t.s);
  return k;
}

const LANDFORM_FOOT = 4;
const GREAT_FOOT = 9;

export function groundAttrs(seed: number, t: TerrainPoint, x: number, z: number, bw: Float32Array, gd: Float32Array, k: number, lawn = 0, canopy = NaN): void {
  const ad = t.d < 0 ? -t.d : t.d;
  bw[k * 4] = bw[k * 4 + 1] = bw[k * 4 + 2] = bw[k * 4 + 3] = 0;
  bw[k * 4 + (t.ca & 3)] += 1 - t.bt;
  bw[k * 4 + (t.cb & 3)] += t.bt;
  let wood: number;
  if (canopy === canopy) wood = canopy;
  else {
    wood = woodland(t.ba, seed, x, z, ad, t.relief) * (1 - t.bt);
    if (t.bt > 0) wood += woodland(t.bb, seed, x, z, ad, t.relief) * t.bt;
  }
  if (t.plot > 0.8) wood *= 1 - smoothstep(0.8, 0.95, t.plot);
  gd[k * 4] = Math.min(ad, GROUND_FAR) + (t.great > 0 ? ON_LANDFORM * (1 + 2 * Math.min(1, t.great / GREAT_FOOT)) : t.landform > 0 ? ON_LANDFORM * Math.min(1, t.landform / LANDFORM_FOOT) : 0);
  gd[k * 4 + 1] = t.relief + t.landform;
  gd[k * 4 + 2] = lawn > 0.02 ? -lawn : wood;
  let wd = t.wl > -1e8 ? t.wl - t.bed : -40;
  if (wd < 0 && wd > -40) {
    const beach = BIOMES[t.bt >= 0.5 ? t.bb : t.ba]?.earth?.beach ?? 1;
    if (beach < 1) wd /= beach;
  }
  gd[k * 4 + 3] = Math.max(-40, Math.min(40, wd));
}

export function lawnOf(world: World, t: TerrainPoint, x: number, z: number): number {
  if (t.plot <= 0) return 0;
  const g = world.plotGrass(x, z);
  return g < 1 ? Math.min(1, (1 - g) / 0.6) : 0;
}

export function coverOf(region: number, s: WorldBuildScratch): CoverParams {
  const b = BIOMES[region] ?? BIOMES[0];
  if (s.coversFor[region] !== b.id) {
    s.coversFor[region] = b.id;
    s.covers[region] = floraTableOf(b.id, b.kin).cover;
  }
  return s.covers[region];
}

function smooth01(t: number): number {
  return t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
}

export function rowBase(world: World, t: TerrainPoint, x: number, out: Float32Array, o: number, s: WorldBuildScratch): void {
  out[o] = 0;
  const region = t.bt >= 0.5 ? t.bb : t.ba;
  const c = coverOf(region, s);
  const ad = t.d < 0 ? -t.d : t.d;
  if (!c.rows || c.flowers <= 0 || ad < ROAD_CLEAR || t.zone !== 0 || t.wl > t.bed + 0.02 || t.site > 0.02 || t.plot > 0.02) return;
  out[o] = c.flowers;
  out[o + 1] = c.rows.maxSlope;
  out[o + 2] = BIOMES[region].land?.terrace && world.land.at(world.spine.sAtX(x), s.lp).terrace >= 0.5 ? 1 : 0;
  out[o + 3] = c.bare;
}

export function rowFinish(seed: number, x: number, z: number, base: Float32Array, o: number, open: number, slope: number, cov: Float32Array, k: number): void {
  cov[k * 2] = cov[k * 2 + 1] = 0;
  if (!(base[o] > 0)) return;
  const amount = base[o] * open * (1 - Math.min(1, base[o + 3] + 0.8 * smooth01((slope - 0.45) / 0.35)));
  if (amount <= 0) return;
  if (slope > base[o + 1] && base[o + 2] < 0.5) return;
  cov[k * 2] = rowCoord(seed, x, z);
  cov[k * 2 + 1] = slope > base[o + 1] ? -amount : amount;
}

function normalAt(world: World, x: number, z: number, h: number, out: Float32Array, o: number, tq: TerrainPoint): number {
  const e = 0.6;
  world.shape(x + e, z, tq);
  const dhx = (tq.bed - h) / e;
  world.shape(x, z + e, tq);
  const dhz = (tq.bed - h) / e;
  const inv = 1 / Math.sqrt(dhx * dhx + 1 + dhz * dhz);
  out[o] = -dhx * inv;
  out[o + 1] = inv;
  out[o + 2] = -dhz * inv;
  return inv;
}

export function buildStripData(world: World, c: number, lod: number, span: number, sc: WorldBuildScratch): StripBuildData {
  const sp = world.spine;
  const ds = sp.ds;
  const { stride, cols } = STRIP_LODS[lod];
  const i0 = c * STRIP_STATIONS;
  const rows = (STRIP_STATIONS * span) / stride + 1;
  const nc = cols.length;
  sp.ensure((i0 + STRIP_STATIONS * span + 2) * ds);
  sp.at(i0 * ds, sc.st);
  const ox = sc.st.x;
  const oy = sc.st.y;
  const oz = sc.st.z;
  const sBase = Math.floor((i0 * ds) / 4096) * 4096;
  const n = rows * nc;
  const pos = new Float32Array(n * 3);
  const nrm = new Float32Array(n * 3);
  const bw = new Float32Array(n * 4);
  const gd = new Float32Array(n * 4);
  const road = new Float32Array(n * 4);
  const styles = world.rules.version >= 2 ? new Float32Array(n * 4) : null;
  const field = world.eco;
  const cov = field ? new Float32Array(n * 2) : null;
  const alt = field ? new Float32Array(n) : null;
  const tp = sc.tp;
  const tq = sc.tq;
  const st = sc.st;
  const eco = sc.eco;
  const bridgeProbe = sc.bridgeProbe;
  const rowOne = sc.rowOne;
  let k = 0;
  for (let r = 0; r < rows; r++) {
    const s = (i0 + r * stride) * ds;
    sp.at(s, st);
    const nx = -Math.sin(st.phi);
    const nz = Math.cos(st.phi);
    const style = styles ? roadStyleAt(world, s - 0.01) : null;
    world.water.bridgeAt(s, bridgeProbe);
    const onBridge = bridgeProbe.mask > 0.5;
    for (let j = 0; j < nc; j++, k++) {
      let d = cols[j];
      const skirt = d < -STRIP_HALF || d > STRIP_HALF;
      if (onBridge) d = d < -DECK_HALF ? -DECK_HALF : d > DECK_HALF ? DECK_HALF : d;
      const wx = st.x + nx * d;
      const wz = st.z + nz * d;
      world.shape(wx, wz, tp);
      pos[k * 3] = wx - ox;
      let hd = tp.zone === 3 && (d > KERB_AT || d < -KERB_AT) ? tp.h - KERB_HEIGHT : tp.zone !== 0 ? tp.h : tp.bed;
      if (world.deadEnd && tp.zone === 0 && s < 12) hd += 0.03 * (1 - smoothstep(4, 12, s));
      pos[k * 3 + 1] = hd - oy - (skirt && !onBridge ? 1.6 : 0);
      pos[k * 3 + 2] = wz - oz;
      if (alt) alt[k] = sp.altitude(hd);
      if (styles && style) {
        styles[k * 4] = style.pavement;
        styles[k * 4 + 1] = style.lines;
        styles[k * 4 + 2] = style.verge;
        styles[k * 4 + 3] = style.half;
      }
      road[k * 4] = d;
      road[k * 4 + 1] = s - sBase;
      road[k * 4 + 2] = bridgeProbe.mask;
      road[k * 4 + 3] = tp.siteGround === 1 ? -tp.site : tp.site;
      if (tp.zone !== 0) {
        const cs = Math.cos(tp.phi);
        const sn = Math.sin(tp.phi);
        const cross = tp.zone === 1 ? tp.bank : tp.bank - (tp.d < 0 ? -0.06 : 0.06);
        const dhx = tp.grade * cs - cross * sn;
        const dhz = tp.grade * sn + cross * cs;
        const ny = 1 / Math.sqrt(dhx * dhx + 1 + dhz * dhz);
        nrm[k * 3] = -dhx * ny;
        nrm[k * 3 + 1] = ny;
        nrm[k * 3 + 2] = -dhz * ny;
      } else {
        normalAt(world, wx, wz, tp.bed, nrm, k * 3, tq);
      }
      if (field && cov) {
        let wood = 0;
        let slope = 0;
        if (tp.zone === 0) {
          if (lod <= 1) {
            field.at(wx, wz, eco);
            wood = eco.flags & (ECO_ROAD | ECO_WET | ECO_SITE | ECO_PLOT) ? 0 : eco.canopy;
            slope = eco.slope;
          } else {
            const ny = nrm[k * 3 + 1];
            slope = Math.sqrt(Math.max(0, 1 - ny * ny)) / Math.max(ny, 1e-3);
            wood = canopyOf(world, tp, wx, wz) * woodOnSlope(slope, clingOf(tp));
          }
        }
        groundAttrs(world.seed, tp, wx, wz, bw, gd, k, lawnOf(world, tp, wx, wz), wood);
        rowBase(world, tp, wx, rowOne, 0, sc);
        rowFinish(world.seed, wx, wz, rowOne, 0, 1 - wood, slope, cov, k);
      } else groundAttrs(world.seed, tp, wx, wz, bw, gd, k, lawnOf(world, tp, wx, wz));
      gd[k * 4] = Math.abs(d);
    }
  }
  const idx = new Uint16Array((rows - 1) * (nc - 1) * 6);
  let q = 0;
  for (let r = 0; r < rows - 1; r++) {
    for (let j = 0; j < nc - 1; j++) {
      const a = r * nc + j;
      const b = a + 1;
      const cc = a + nc;
      const dd = cc + 1;
      idx[q++] = a;
      idx[q++] = b;
      idx[q++] = cc;
      idx[q++] = b;
      idx[q++] = dd;
      idx[q++] = cc;
    }
  }
  return { pos, nrm, bw, gd, road, styles, cov, alt, idx, wx: ox, wy: oy, wz: oz };
}

export function terrainIndexData(cacheOrder: boolean): Uint16Array {
  const N = TERRAIN_N;
  const V = N + 1;
  const quads = N * N + 4 * N;
  const idx = new Uint16Array(quads * 6);
  let q = 0;
  const quad = (a: number, b: number, c: number, d: number): void => {
    idx[q++] = a;
    idx[q++] = c;
    idx[q++] = b;
    idx[q++] = b;
    idx[q++] = c;
    idx[q++] = d;
  };
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) quad(j * V + i, j * V + i + 1, (j + 1) * V + i, (j + 1) * V + i + 1);
  const base = V * V;
  for (let i = 0; i < N; i++) {
    quad(base + i, base + i + 1, i, i + 1);
    quad(N * V + i, N * V + i + 1, base + V + i, base + V + i + 1);
    quad(base + 2 * V + i + 1, base + 2 * V + i, (i + 1) * V, i * V);
    quad((i + 1) * V + N, i * V + N, base + 3 * V + i + 1, base + 3 * V + i);
  }
  return cacheOrder ? cacheBlockedTerrainIndex(idx, N) : idx;
}

export function buildTerrainData(world: World, level: number, ix: number, iz: number, sc: WorldBuildScratch): TerrainBuildData {
  const N = TERRAIN_N;
  const V = N + 1;
  const P = N + 3;
  const size = TERRAIN_ROOT / Math.pow(2, level);
  const step = size / N;
  const x0 = ix * size;
  const z0 = iz * size;
  const n = V * V + 4 * V;
  const hs = new Float32Array(P * P);
  const bw = new Float32Array(n * 4);
  const gd = new Float32Array(n * 4);
  const lift = new Float32Array(n);
  const flora = world.flora !== null;
  const cov = flora ? new Float32Array(n * 2) : null;
  const alt = flora ? new Float32Array(n) : null;
  const tp = sc.tp;
  const tq = sc.tq;
  const tBed = sc.tBed;
  const tWood = sc.tWood;
  const tSlope = sc.tSlope;
  const tLift = sc.tLift;
  const tCling = sc.tCling;
  const tRow = sc.tRow;
  let oy = 0;
  let maxLift = 0;
  let cFirst = Infinity;
  let cLast = -Infinity;
  for (let j = -1; j <= N + 1; j++) {
    for (let i = -1; i <= N + 1; i++) {
      const wx = x0 + i * step;
      const wz = z0 + j * step;
      world.shape(wx, wz, tp, level < 0);
      if (tp.ca < cFirst) cFirst = tp.ca;
      if (tp.cb > cLast) cLast = tp.cb;
      const ad = tp.d < 0 ? -tp.d : tp.d;
      const h = tp.bed - stripSink(ad) * (1 - tp.bridge) * sinkShare(world, tp);
      const inner = i >= 0 && i <= N && j >= 0 && j <= N;
      if (flora) {
        const p = (j + 1) * P + (i + 1);
        const wood = canopyOf(world, tp, wx, wz);
        tBed[p] = tp.bed;
        tWood[p] = wood;
        const bi = tp.bt < 0.5 ? tp.ba : tp.bb;
        tLift[p] = tp.wl <= tp.bed - 1 ? woodHeight(bi) * 0.8 : 0;
        tCling[p] = clingOf(tp);
        tSlope[p] = NaN;
        if (inner) {
          const k = j * V + i;
          groundAttrs(world.seed, tp, wx, wz, bw, gd, k, lawnOf(world, tp, wx, wz), wood);
          rowBase(world, tp, wx, tRow, k * 4, sc);
          if (alt) alt[k] = world.spine.altitude(tp.bed);
        }
        if (wood > 0 && tp.landform > 2 && step > LANDFORM_PROBE) {
          const bed = tp.bed;
          world.shape(wx + LANDFORM_PROBE, wz, tq, level < 0);
          const dhx = (tq.bed - bed) / LANDFORM_PROBE;
          world.shape(wx, wz + LANDFORM_PROBE, tq, level < 0);
          const dhz = (tq.bed - bed) / LANDFORM_PROBE;
          tSlope[p] = Math.sqrt(dhx * dhx + dhz * dhz);
        }
        hs[p] = h;
        continue;
      }
      if (i === 0 && j === 0) oy = h;
      hs[(j + 1) * P + (i + 1)] = h;
      if (inner) {
        const k = j * V + i;
        groundAttrs(world.seed, tp, wx, wz, bw, gd, k, lawnOf(world, tp, wx, wz));
        const bi = tp.bt < 0.5 ? tp.ba : tp.bb;
        const wood = tp.wl > tp.bed - 1 ? 0 : woodland(bi, world.seed, wx, wz, ad, tp.relief);
        const kin = floraOf(bi);
        const vLift = wood * (kin === 'alpine' ? 9 : kin === 'forest' ? 11 : 6.5);
        lift[k] = vLift;
        if (vLift > maxLift) maxLift = vLift;
      }
    }
  }
  if (flora && cov) {
    for (let j = -1; j <= N + 1; j++) {
      for (let i = -1; i <= N + 1; i++) {
        const p = (j + 1) * P + (i + 1);
        let slope = tSlope[p];
        if (!(slope === slope)) {
          const a = i > -1 ? p - 1 : p;
          const b = i < N + 1 ? p + 1 : p;
          const c = j > -1 ? p - P : p;
          const d = j < N + 1 ? p + P : p;
          const gx = (tBed[b] - tBed[a]) / ((b - a) * step);
          const gz = (tBed[d] - tBed[c]) / (((d - c) / P) * step);
          slope = Math.sqrt(gx * gx + gz * gz);
        }
        const wood = tWood[p] * woodOnSlope(slope, tCling[p]);
        if (i < 0 || i > N || j < 0 || j > N) continue;
        const k = j * V + i;
        const vLift = wood * tLift[p];
        lift[k] = vLift;
        if (vLift > maxLift) maxLift = vLift;
        if (gd[k * 4 + 2] > 0) gd[k * 4 + 2] *= woodOnSlope(slope, tCling[p]);
        rowFinish(world.seed, x0 + i * step, z0 + j * step, tRow, k * 4, 1 - wood, slope, cov, k);
      }
    }
    oy = hs[P + 1];
  }
  const pos = new Float32Array(n * 3);
  const nrm = new Float32Array(n * 3);
  const skirtDepth = step * 1.2 + 2;
  for (let j = 0; j <= N; j++) {
    for (let i = 0; i <= N; i++) {
      const k = j * V + i;
      const h = hs[(j + 1) * P + (i + 1)];
      pos[k * 3] = i * step;
      pos[k * 3 + 1] = h - oy;
      pos[k * 3 + 2] = j * step;
      const dhx = (hs[(j + 1) * P + (i + 2)] - hs[(j + 1) * P + i]) / (2 * step);
      const dhz = (hs[(j + 2) * P + (i + 1)] - hs[j * P + (i + 1)]) / (2 * step);
      const inv = 1 / Math.sqrt(dhx * dhx + 1 + dhz * dhz);
      nrm[k * 3] = -dhx * inv;
      nrm[k * 3 + 1] = inv;
      nrm[k * 3 + 2] = -dhz * inv;
    }
  }
  const base = V * V;
  const copy = (dst: number, src: number): void => {
    pos[dst * 3] = pos[src * 3];
    pos[dst * 3 + 1] = pos[src * 3 + 1] - skirtDepth;
    pos[dst * 3 + 2] = pos[src * 3 + 2];
    for (let c = 0; c < 3; c++) nrm[dst * 3 + c] = nrm[src * 3 + c];
    for (let c = 0; c < 4; c++) {
      gd[dst * 4 + c] = gd[src * 4 + c];
      bw[dst * 4 + c] = bw[src * 4 + c];
    }
    lift[dst] = lift[src];
    if (cov) {
      cov[dst * 2] = cov[src * 2];
      cov[dst * 2 + 1] = cov[src * 2 + 1];
    }
    if (alt) alt[dst] = alt[src];
  };
  for (let i = 0; i <= N; i++) {
    copy(base + i, i);
    copy(base + V + i, N * V + i);
    copy(base + 2 * V + i, i * V);
    copy(base + 3 * V + i, i * V + N);
  }
  return { pos, nrm, bw, gd, lift, cov, alt, wx: x0, wy: oy, wz: z0, chapters: [cFirst, cLast], maxLift };
}
