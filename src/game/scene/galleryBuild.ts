/**
 * The galleries of the emergent Earth's shelf roads and cliff roads (docs/V3/nodes/R7-wrapup.md; core/world/galleries.ts),
 * one mesh each, swept along the road a couple of metres at a time — the road itself is the road strip's:
 *   rock    the inner wall and the vault cut in the rock; the outer wall a row of pillars between arched windows onto
 *           the void, a sill under each; its top the rock running back into the mountainside
 *   tunnel  the same rock closed and higher, a spur of the mountain the road goes through; its vault rounder, its
 *           lamps along the crown, a portal of dressed stone at each end
 *   shed    a concrete roof on square columns, a parapet between them; over it the slope's fill (its snow)
 * Its colours are its place's rock (EarthLook.rock, rock2), the vault a shade darker; the shed's concrete and fill.
 */
import * as THREE from 'three';
import { fbm2 } from '../../core/math/noise';
import { BIOMES } from '../../core/world/biomes';
import { GALLERY_CROWN, GALLERY_INNER, GALLERY_OUTER, GALLERY_OUTER_FACE, GALLERY_SPRING, type Gallery } from '../../core/world/galleries';
import { BiomeBlend, SpineSample } from '../../core/world/spine';
import { TerrainPoint, type World } from '../../core/world/terrain';
import { ModelBuilder } from '../vehicle/builder';
import { canopyOf, clingOf, woodHeight, woodOnSlope } from './floraCanopy';
import { mulberry } from './vegetation';
import { Tris } from './waterBuild';
import { groundAttrs } from './worldBuildCore';

export interface GalleryMesh {
  geometry: THREE.BufferGeometry;
  /** (V6) a tunnel's portal of dressed stone, a shed's concrete, the rock cut back for a gallery or a tunnel's walls */
  stone: THREE.BufferGeometry | null;
  concrete: THREE.BufferGeometry | null;
  rock: THREE.BufferGeometry | null;
  /** a tunnel's lamps, drawn unlit (null: none) */
  lamps: THREE.BufferGeometry | null;
  /** its top lies under snow: drawn with the snow cap */
  snowy: boolean;
  /**
   * (world version 11) a gate's tunnel: the ridge's ground over its cut, made as the land's own mesh is (its paint
   * attributes, from the land either side of the cut) and drawn with the land's material — the hillside runs on
   * over the tunnel's mouth (null: none)
   */
  lid: THREE.BufferGeometry | null;
  /** … and the first chapter of the journey that ground lies in (whose palettes it is painted with) */
  lidChapter: number;
  wx: number;
  wy: number;
  wz: number;
}

const st = new SpineSample();
const bl = new BiomeBlend();
const tp = new TerrainPoint();
/** a gate's tunnel's lid: its skirt either side (m out, m down), and how far beyond its edge the land is asked what it is */
const LID_SKIRT = 7;
const LID_SKIRT_DROP = 6;
const LID_LAND = 2.5;

const CONCRETE = 0xbab7ae;
const CONCRETE_DARK = 0x8a8983;
const CONCRETE_EDGE = 0xcdc9bf;
const PORTAL = 0xd3c9b3;
const PORTAL_DARK = 0xb2a892;
/** (V10) a voussoir a shade apart, and the keystone */
const PORTAL_2 = 0xc6bba3;
const PORTAL_KEY = 0xe0d7c1;
const LAMP = 0xffd68a;
const SNOW = 0xeef2f6;

/** a colour a shade lighter (k > 1) or darker (k < 1) */
function shade(c: number, k: number): number {
  const ch = (v: number): number => Math.max(0, Math.min(255, Math.round(v * k)));
  return (ch((c >> 16) & 255) << 16) | (ch((c >> 8) & 255) << 8) | ch(c & 255);
}

/** a point of a cross-section: metres from the road's middle toward the rock (negative: toward the void), metres over the road's middle */
type UV = readonly [number, number];

export function buildGallery(world: World, g: Gallery): GalleryMesh {
  const sp = world.spine;
  sp.at(g.s0, st);
  const ox = st.x;
  const oy = st.y;
  const oz = st.z;
  sp.biomeAt((g.s0 + g.s1) / 2, bl);
  const look = BIOMES[bl.t < 0.5 ? bl.a : bl.b].earth;
  const rock = look?.rock ?? 0x9a9184;
  const rock2 = look?.rock2 ?? shade(rock, 0.86);
  const snowy = (look?.snow ?? 0) > 0.3;
  const fill = snowy ? SNOW : look ? look.ground[1] : rock2;
  // (its top is the slope's own ground, as the land beside it is painted — the rock shows only on its steep faces)
  const soil = look ? [look.ground[0], look.ground[1], look.ground[2]] : [rock, rock2, rock];
  const side = g.side;
  const rnd = mulberry(g.seed);
  // (world version 11) a gate's tunnel goes from one country into the next: the ridge over it is the land's own ground
  // (`lid`, below)
  const gate = g.gate ?? null;
  /** a gate's tunnel's floor beside the road: its rock, broken small and dark with the damp */
  const floor = shade(rock2, 0.6);
  /** a point of the gallery at arc length s (relative to the mesh's origin) */
  const P = (s: number, u: number, up: number): number[] => {
    sp.at(s, st);
    const d = side * u;
    return [st.x - Math.sin(st.phi) * d - ox, st.y + st.bank * d + up - oy, st.z + Math.cos(st.phi) * d - oz];
  };
  const T = new Tris();
  const b = new ModelBuilder();
  const lamps = g.kind === 'tunnel' ? new ModelBuilder() : null;
  const tunnel = g.kind === 'tunnel';
  const shed = g.kind === 'shed';
  const spring = tunnel ? 3.9 : GALLERY_SPRING;
  const crown = tunnel ? 6.6 : GALLERY_CROWN;
  // ---- the cross-sections
  const VN = 9;
  const vault: UV[] = [];
  for (let i = 0; i < VN; i++) {
    const u = -GALLERY_OUTER + ((GALLERY_INNER + GALLERY_OUTER) * i) / (VN - 1);
    const c = (GALLERY_INNER - GALLERY_OUTER) / 2;
    const hw = (GALLERY_INNER + GALLERY_OUTER) / 2;
    const q = (u - c) / hw;
    vault.push([u, shed ? 5.4 - (0.3 * (GALLERY_INNER - u)) / (GALLERY_INNER + 6.6) : spring + (crown - spring) * (1 - q * q)]);
  }
  // the top: from the outer face's lip back over the road into the mountainside, its end under the slope's rock
  const top: UV[] = shed
    ? [[-6.6, 6.3], [-2, 6.6], [2, 6.9], [GALLERY_INNER, 7.2], [9, 8.4], [13, 9.8], [17, 11.8], [19, 13.4], [21, 15.6]]
    : tunnel
      ? [[-GALLERY_OUTER_FACE, 9.0], [-4, 11.0], [0, 12.4], [5, 13.6], [10, 14.8], [15, 16.2], [20, 17.6], [24, 18.8], [28, 19.6]]
      : [[-GALLERY_OUTER_FACE, 7.0], [-5.6, 7.7], [-2, 8.6], [2, 9.5], [6, 10.6], [10, 11.6], [14, 13.0], [18, 15.0], [22, 16.4]];
  const rough = (s: number, u: number): number => (shed ? 0 : 0.9 * fbm2(s / 9, u / 6, g.seed & 0xffff, 2));
  /**
   * (a gate's tunnel) The ridge's ground over the cut the road lies in: from the land on the one side of the cut
   * straight across to the land on the other (the cut is the road's corridor: its edge, its verge, a margin — LID
   * either side), a little crowned, never nearer the vault than a couple of metres.
   */
  const LID = 42;
  const lidAt = (s: number): UV[] => {
    sp.at(s, st);
    const x0 = st.x;
    const z0 = st.z;
    const y0 = st.y;
    const bank = st.bank;
    const sn = Math.sin(st.phi);
    const cs = Math.cos(st.phi);
    const over = (u: number): number => world.heightAt(x0 - sn * u, z0 + cs * u) - (y0 + bank * u);
    const l = over(-LID);
    const r2 = over(LID);
    const out: UV[] = [];
    for (let i = 0; i < 9; i++) {
      const t = i / 8;
      out.push([-LID + 2 * LID * t, Math.max(crown + 2.4, l + (r2 - l) * t + 1.6 * (1 - (2 * t - 1) * (2 * t - 1)))]);
    }
    return out;
  };
  // ---- where it is swept: a couple of metres at a time, and at the edges of its windows
  const L = g.s1 - g.s0;
  const cuts = new Set<number>();
  const n = Math.max(4, Math.round(L / 2.5));
  for (let i = 0; i <= n; i++) cuts.add(g.s0 + (L * i) / n);
  /** the windows (rock) or the bays between columns (shed): [start, end] along the road */
  const bays: [number, number][] = [];
  if (g.kind === 'rock') {
    let s = g.s0 + 5 + 3 * rnd();
    while (s < g.s1 - 9) {
      const w = 5 + 3 * rnd();
      if (s + w > g.s1 - 5) break;
      bays.push([s, s + w]);
      cuts.add(s);
      cuts.add(s + w);
      for (let q = 1; q < 4; q++) cuts.add(s + (w * q) / 4);
      s += w + 2.2 + 1.4 * rnd();
    }
  } else if (shed) {
    for (let s = g.s0 + 2.5; s + 5 < g.s1; s += 5) {
      bays.push([s + 0.45, s + 4.55]);
      cuts.add(s + 0.45);
      cuts.add(s + 4.55);
    }
  }
  const at = [...cuts].sort((p, q) => p - q);
  /** the top at each station: a gallery's its one profile, a gate's tunnel the ridge's ground there */
  const tops: UV[][] = at.map((s) => (gate ? lidAt(s) : top));
  const bayOf = (s: number): [number, number] | null => bays.find(([a, c]) => s >= a - 1e-6 && s <= c + 1e-6) ?? null;
  const wtop = (s: number, bay: [number, number]): number => {
    const t = (s - bay[0]) / (bay[1] - bay[0]);
    return 2.9 + 1.2 * Math.sin(Math.PI * Math.max(0, Math.min(1, t)));
  };
  const strip = (color: number, a: number, c: number, p: UV, q: UV, ra = 0, rc = 0): void => {
    T.quad(color, P(a, p[0], p[1] + ra), P(a, q[0], q[1] + ra), P(c, q[0], q[1] + rc), P(c, p[0], p[1] + rc));
  };
  for (let i = 0; i + 1 < at.length; i++) {
    const a = at[i];
    const c = at[i + 1];
    const mid = (a + c) / 2;
    const bay = bayOf(mid);
    const tone = Math.floor(mid / 7) % 3 === 0 ? rock2 : rock;
    // the inner wall and the vault (a shed: its retaining wall and its slab's underside)
    strip(shed ? CONCRETE : shade(rock2, 0.9), a, c, [GALLERY_INNER, -0.6], [GALLERY_INNER, vault[VN - 1][1]]);
    for (let k = 0; k + 1 < VN; k++) strip(shed ? CONCRETE_DARK : shade(rock, 0.72), a, c, vault[k], vault[k + 1]);
    // the top, rough (a gate's tunnel: the ridge's ground over its cut is the land's own — `lid`, below)
    if (!gate)
      for (let k = 0; k + 1 < top.length; k++) {
        const p = top[k];
        const q = top[k + 1];
        const steep = Math.abs(q[1] - p[1]) > 0.7 * Math.abs(q[0] - p[0]);
        const col = shed ? (k < 3 ? CONCRETE_EDGE : fill) : snowy && k > 0 ? SNOW : steep || k === 0 ? tone : k < 3 ? soil[0] : soil[1];
        T.quad(col, P(a, p[0], p[1] + rough(a, p[0])), P(a, q[0], q[1] + rough(a, q[0])), P(c, q[0], q[1] + rough(c, q[0])), P(c, p[0], p[1] + rough(c, p[0])));
      }
    if (shed) {
      // the slab's outer edge; the parapet between the columns (its inner face, its top, its outer face)
      strip(CONCRETE_EDGE, a, c, [-6.6, 5.1], [-6.6, 6.3]);
      strip(CONCRETE, a, c, [-5.65, -0.4], [-5.65, 0.95]);
      strip(CONCRETE_EDGE, a, c, [-5.65, 0.95], [-6.55, 0.95]);
      strip(CONCRETE, a, c, [-6.55, 0.95], [-6.55, -1.2]);
      continue;
    }
    const lip = top[0][1];
    if (tunnel) {
      // closed: the outer wall's inner face up to the vault, its outer face a slope of rock down to the land
      strip(shade(rock2, 0.9), a, c, [-GALLERY_OUTER, -0.4], [-GALLERY_OUTER, spring]);
      // (a gate's tunnel has the ridge on both hands: no outer face; and its floor beside the road is the tunnel's own —
      // broken rock, not the snow or the grass of the country over it)
      if (!gate) strip(tone, a, c, [-GALLERY_OUTER_FACE, lip], [-11, -3]);
      else {
        strip(floor, a, c, [3.05, 0.06], [GALLERY_INNER, 0.3]);
        strip(floor, a, c, [-GALLERY_OUTER, 0.3], [-3.05, 0.06]);
      }
      continue;
    }
    if (!bay) {
      // a pillar: its inner face and its outer face, whole
      strip(shade(rock2, 0.9), a, c, [-GALLERY_OUTER, -0.4], [-GALLERY_OUTER, spring]);
      strip(tone, a, c, [-GALLERY_OUTER_FACE, -1.5], [-GALLERY_OUTER_FACE, lip]);
      continue;
    }
    // a window: the sill below (its two faces and its top), the lintel above (its two faces and the arch's soffit)
    const ta = wtop(a, bay);
    const tc = wtop(c, bay);
    strip(shade(rock2, 0.9), a, c, [-GALLERY_OUTER, -0.4], [-GALLERY_OUTER, 1.0]);
    strip(tone, a, c, [-GALLERY_OUTER_FACE, -1.5], [-GALLERY_OUTER_FACE, 1.0]);
    strip(rock2, a, c, [-GALLERY_OUTER, 1.0], [-GALLERY_OUTER_FACE, 1.0]);
    T.quad(shade(rock2, 0.9), P(a, -GALLERY_OUTER, ta), P(a, -GALLERY_OUTER, spring), P(c, -GALLERY_OUTER, spring), P(c, -GALLERY_OUTER, tc));
    T.quad(tone, P(a, -GALLERY_OUTER_FACE, ta), P(a, -GALLERY_OUTER_FACE, lip), P(c, -GALLERY_OUTER_FACE, lip), P(c, -GALLERY_OUTER_FACE, tc));
    T.quad(shade(rock2, 0.8), P(a, -GALLERY_OUTER, ta), P(a, -GALLERY_OUTER_FACE, ta), P(c, -GALLERY_OUTER_FACE, tc), P(c, -GALLERY_OUTER, tc));
  }
  // the windows' jambs: across the wall's thickness from the sill to the arch's springing
  for (const [s0, s1] of g.kind === 'rock' ? bays : []) {
    for (const s of [s0, s1]) T.quad(rock2, P(s, -GALLERY_OUTER, 1.0), P(s, -GALLERY_OUTER_FACE, 1.0), P(s, -GALLERY_OUTER_FACE, 2.9), P(s, -GALLERY_OUTER, 2.9));
  }
  // a shed's columns
  if (shed) {
    for (let s = g.s0 + 2.5; s < g.s1 - 1; s += 5) {
      const c = P(s, -6.1, 0);
      sp.at(s, st);
      b.box(c[0], c[1] + 2.25, c[2], 0.9, 5.7, 0.9, CONCRETE, { ry: -st.phi });
    }
  }
  // ---- its ends: the face between the opening and its outline (a tunnel's portal of dressed stone round the opening)
  const opening: UV[] = [[-GALLERY_OUTER, -0.4], ...vault, [GALLERY_INNER, -0.6]];
  const outline0: UV[] = [[shed ? -6.6 : tunnel ? -11 : -GALLERY_OUTER_FACE, shed ? 5.1 : tunnel ? -3 : -1.5], ...top, [top[top.length - 1][0], -0.6]];
  for (const s of [g.s0, g.s1]) {
    const out = s === g.s0 ? -1 : 1;
    // (a gate's tunnel: its mouth's face fills the cut from the road to the ridge's ground, its feet in the cut's own sides)
    const outline: UV[] = gate ? [[-LID - 1, -2.5], ...tops[s === g.s0 ? 0 : tops.length - 1], [LID + 1, -2.5]] : outline0;
    if (tunnel) {
      // the portal: a band of dressed stone a metre wide round the opening, standing 0.4 m proud of the rock
      const band: UV[] = opening.map(([u, up], i) => (i === 0 || i === opening.length - 1 ? [u + (i === 0 ? -1.0 : 1.0), up] : [u * 1.18, up + 1.0]));
      const sp2 = s + out * 0.4;
      for (let k = 0; k + 1 < opening.length; k++) {
        // (V10) its voussoirs round the arch, one a shade from the next, the keystone at its crown the palest
        const keystone = k === Math.floor((opening.length - 1) / 2);
        T.quad(keystone ? PORTAL_KEY : k % 2 ? PORTAL : PORTAL_2, P(sp2, opening[k][0], opening[k][1]), P(sp2, opening[k + 1][0], opening[k + 1][1]), P(sp2, band[k + 1][0], band[k + 1][1]), P(sp2, band[k][0], band[k][1]));
        // its reveals: outside, back to the rock's face; inside, back to the tunnel's own vault and walls
        T.quad(PORTAL_DARK, P(s, band[k][0], band[k][1]), P(s, band[k + 1][0], band[k + 1][1]), P(sp2, band[k + 1][0], band[k + 1][1]), P(sp2, band[k][0], band[k][1]));
        T.quad(PORTAL_DARK, P(s, opening[k][0], opening[k][1]), P(s, opening[k + 1][0], opening[k + 1][1]), P(sp2, opening[k + 1][0], opening[k + 1][1]), P(sp2, opening[k][0], opening[k][1]));
        T.quad(rock, P(s, band[k][0], band[k][1]), P(s, band[k + 1][0], band[k + 1][1]), P(s, outline[k + 1][0], outline[k + 1][1] + rough(s, outline[k + 1][0])), P(s, outline[k][0], outline[k][1] + rough(s, outline[k][0])));
      }
      continue;
    }
    for (let k = 0; k + 1 < opening.length; k++) {
      T.quad(shed ? CONCRETE_EDGE : rock2, P(s, opening[k][0], opening[k][1]), P(s, opening[k + 1][0], opening[k + 1][1]), P(s, outline[k + 1][0], outline[k + 1][1] + rough(s, outline[k + 1][0])), P(s, outline[k][0], outline[k][1] + rough(s, outline[k][0])));
    }
  }
  // ---- a tunnel's lamps along its crown, one every 12 m
  if (lamps) {
    for (let s = g.s0 + 6; s < g.s1 - 4; s += 12) {
      const c = P(s, 0.9, crown - 0.16);
      sp.at(s, st);
      lamps.box(c[0], c[1], c[2], 1.3, 0.12, 0.34, LAMP, { ry: -st.phi });
    }
  }
  // (V6) the portal's stone, the shed's concrete and the rock cut back each to its own material; the slope's top, its
  // snow, the lamps as they were
  const stone = new ModelBuilder();
  const concrete = new ModelBuilder();
  const cut = new ModelBuilder();
  const routed = { stone: 0, concrete: 0, rock: 0 };
  const own = new Set<number>([fill, SNOW, LAMP, ...soil, ...(gate ? [floor] : [])]);
  T.into(b, (c) => {
    if (c === PORTAL || c === PORTAL_DARK || c === PORTAL_2 || c === PORTAL_KEY) {
      routed.stone++;
      return stone;
    }
    if (c === CONCRETE || c === CONCRETE_DARK || c === CONCRETE_EDGE) {
      routed.concrete++;
      return concrete;
    }
    if (own.has(c)) return b;
    routed.rock++;
    return cut;
  });
  // ---- (world version 11) a gate's tunnel: the ridge's ground over its cut. It is the land's own ground: the same
  // paint in the same palettes, from what the land is either side of the cut, so the hillside runs on over the tunnel
  // with no seam — a mesh made as the land's leaves are (worldBuildCore.ts) and drawn with the land's material
  // (worldView.ts), not the gallery's rock. (It was two of the country's ground tones in squares: a chequered patch.)
  let lid: THREE.BufferGeometry | null = null;
  let lidChapter = 0;
  if (gate) {
    const rows = at.length;
    const NP = tops[0].length;
    const NC = NP + 2;
    const nv = rows * NC;
    const pos = new Float32Array(nv * 3);
    const nrm = new Float32Array(nv * 3);
    const bw = new Float32Array(nv * 4);
    const gd = new Float32Array(nv * 4);
    const lift = new Float32Array(nv);
    const cov = new Float32Array(nv * 2);
    const alt = new Float32Array(nv);
    // its points: the ridge's ground at each station, and a skirt either side let down into the land
    for (let i = 0; i < rows; i++) {
      const prof = tops[i];
      for (let k = 0; k < NC; k++) {
        const q = k === 0 ? 0 : k === NC - 1 ? NP - 1 : k - 1;
        const skirt = k === 0 ? -1 : k === NC - 1 ? 1 : 0;
        pos.set(P(at[i], prof[q][0] + skirt * LID_SKIRT, prof[q][1] + rough(at[i], prof[q][0]) - (skirt ? LID_SKIRT_DROP : 0)), (i * NC + k) * 3);
      }
    }
    // its normals: the ground's own slope (a skirt's its edge's)
    const at3 = (i: number, k: number, c: number): number => pos[(i * NC + k) * 3 + c];
    for (let i = 0; i < rows; i++) {
      const i0 = Math.max(0, i - 1);
      const i1 = Math.min(rows - 1, i + 1);
      for (let k = 1; k <= NP; k++) {
        const k0 = Math.max(1, k - 1);
        const k1 = Math.min(NP, k + 1);
        const ax = at3(i1, k, 0) - at3(i0, k, 0);
        const ay = at3(i1, k, 1) - at3(i0, k, 1);
        const az = at3(i1, k, 2) - at3(i0, k, 2);
        const bx = at3(i, k1, 0) - at3(i, k0, 0);
        const by = at3(i, k1, 1) - at3(i, k0, 1);
        const bz = at3(i, k1, 2) - at3(i, k0, 2);
        let nx = ay * bz - az * by;
        let ny = az * bx - ax * bz;
        let nz = ax * by - ay * bx;
        if (ny < 0) {
          nx = -nx;
          ny = -ny;
          nz = -nz;
        }
        const inv = 1 / Math.max(1e-6, Math.hypot(nx, ny, nz));
        const v = (i * NC + k) * 3;
        nrm[v] = nx * inv;
        nrm[v + 1] = ny * inv;
        nrm[v + 2] = nz * inv;
      }
      for (let c = 0; c < 3; c++) {
        nrm[i * NC * 3 + c] = nrm[(i * NC + 1) * 3 + c];
        nrm[(i * NC + NC - 1) * 3 + c] = nrm[(i * NC + NP) * 3 + c];
      }
    }
    // its paint: what the land is just beyond its edge on either hand, carried across
    const eb = new Float32Array(8);
    const eg = new Float32Array(8);
    const el = [0, 0];
    let first = Infinity;
    let maxLift = 0;
    for (let i = 0; i < rows; i++) {
      sp.at(at[i], st);
      const sx = st.x;
      const sz = st.z;
      const sn = Math.sin(st.phi);
      const cs = Math.cos(st.phi);
      for (let e = 0; e < 2; e++) {
        const d = side * (e === 0 ? -(LID + LID_LAND) : LID + LID_LAND);
        const x = sx - sn * d;
        const z = sz + cs * d;
        world.shape(x, z, tp);
        if (tp.ca < first) first = tp.ca;
        const ny = nrm[(i * NC + (e === 0 ? 1 : NP)) * 3 + 1];
        const slope = Math.sqrt(Math.max(0, 1 - ny * ny)) / Math.max(ny, 1e-3);
        const wood = world.flora ? canopyOf(world, tp, x, z) * woodOnSlope(slope, clingOf(tp)) : NaN;
        groundAttrs(world.seed, tp, x, z, eb, eg, e, 0, wood);
        el[e] = world.flora && tp.wl <= tp.bed - 1 ? wood * woodHeight(tp.bt < 0.5 ? tp.ba : tp.bb) * 0.8 : 0;
      }
      const prof = tops[i];
      for (let k = 0; k < NC; k++) {
        const q = k === 0 ? 0 : k === NC - 1 ? NP - 1 : k - 1;
        const t = (prof[q][0] + LID) / (2 * LID);
        const v = i * NC + k;
        for (let c = 0; c < 4; c++) {
          bw[v * 4 + c] = eb[c] + (eb[4 + c] - eb[c]) * t;
          gd[v * 4 + c] = eg[c] + (eg[4 + c] - eg[c]) * t;
        }
        lift[v] = el[0] + (el[1] - el[0]) * t;
        if (lift[v] > maxLift) maxLift = lift[v];
        alt[v] = sp.altitude(oy + pos[v * 3 + 1]);
      }
    }
    // its faces, turned to the sky
    const idx = new Uint16Array((rows - 1) * (NC - 1) * 6);
    let q = 0;
    for (let i = 0; i + 1 < rows; i++) {
      for (let k = 0; k + 1 < NC; k++) {
        const a = i * NC + k;
        const c = a + NC;
        idx[q++] = a;
        idx[q++] = c;
        idx[q++] = a + 1;
        idx[q++] = a + 1;
        idx[q++] = c;
        idx[q++] = c + 1;
      }
    }
    {
      // (the first face of its middle strip says which way they were wound)
      const a = Math.floor(NC / 2);
      const c = a + NC;
      const e = a + 1;
      const ux = pos[c * 3] - pos[a * 3];
      const uz = pos[c * 3 + 2] - pos[a * 3 + 2];
      const vx = pos[e * 3] - pos[a * 3];
      const vz = pos[e * 3 + 2] - pos[a * 3 + 2];
      if (uz * vx - ux * vz < 0) for (let k = 0; k < idx.length; k += 3) [idx[k + 1], idx[k + 2]] = [idx[k + 2], idx[k + 1]];
    }
    lid = new THREE.BufferGeometry();
    lid.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    lid.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    lid.setAttribute('aBiomeW', new THREE.BufferAttribute(bw, 4));
    lid.setAttribute('aGround', new THREE.BufferAttribute(gd, 4));
    lid.setAttribute('aLift', new THREE.BufferAttribute(lift, 1));
    lid.setAttribute('aCover', new THREE.BufferAttribute(cov, 2));
    lid.setAttribute('aAlt', new THREE.BufferAttribute(alt, 1));
    lid.setIndex(new THREE.BufferAttribute(idx, 1));
    lid.computeBoundingSphere();
    if (maxLift > 0 && lid.boundingSphere) lid.boundingSphere.radius += maxLift;
    lidChapter = first === Infinity ? 0 : first;
  }
  return { geometry: b.build(), stone: routed.stone ? stone.build() : null, concrete: routed.concrete ? concrete.build() : null, rock: routed.rock ? cut.build() : null, lamps: lamps ? lamps.build() : null, snowy, lid, lidChapter, wx: ox, wy: oy, wz: oz };
}
