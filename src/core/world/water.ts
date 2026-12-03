/**
 * Water: lakes beside the road and rivers that cross it under a bridge.
 *
 * Like the landmarks, water is placed in slots along the road by hashing the seed, so every
 * player sees the same lakes. Each feature is a small recipe that reshapes the land function:
 *
 *   lake    a bowl sunk into the land beside the road; its level hangs from the lowest point of
 *           the road anywhere near, so the road always looks down on the water
 *   river   a channel that runs across the world's x axis (the road runs along it), square to
 *           the road where it passes under the bridge and winding further out. Its surface lies
 *           a fixed depth below the road's elevation at the same x — exactly as the land's base
 *           does — so the channel is always cut into the land, the banks open into a valley
 *           where hills stand in the way, and two rivers that meet do so at the same level.
 *
 * Slots are filled in order, each looking only at the ones before it (a lake gives way to a
 * river already there, a river looks for a crossing clear of the lakes): same seed, same water,
 * whoever asks first. Nothing here asks the terrain for a height: the recipes need only the road.
 *
 * The plan also says how far any point is from its water's edge (`shore`, with `lakeShore` and
 * `riverShore`): the water's own account, from the same geometry the land is cut with, for whoever
 * must know what grows, lives or is caught by the water (the ecotope field, ecotope.ts).
 */
import { dcos, dsin } from '../math/detmath';
import { fbm2 } from '../math/noise';
import { hash2 } from '../math/rng';
import { smoothstep } from '../math/util';
import { BIOMES, regionRow, type RegionDef, type RegionWater } from './biomes';
import { ReliefMix, reliefMix } from './relief';
import { routeOffset } from './routeProfiles';
import { BiomeBlend, SpineSample, type RoadSpine } from './spine';

/** metres of road per water slot (a slot holds one feature at most) */
export const WATER_SLOT = 1250;
/** half width of a bridge deck (m): the pavement, the shoulders and a kerb's worth more */
export const DECK_HALF = 5.6;
/** the kerb starts here (m from the centre line) */
export const KERB_AT = 5.25;
export const KERB_HEIGHT = 0.22;
/** length over which a bridge's end blends into the embankment (m) */
const SPAN_FEATHER = 5;
/** how many slots either side of a point's own may hold water that reaches it */
const REACH_SLOTS = 3;
/** slope of a river's banks above the gravel bar */
const BANK = 0.62;
/** a lake reshapes the land out to this many times its own size: the basin it lies in */
const BASIN = 1.72;
/**
 * A world of version 2 (stage L1): its land stands up to kilometres above its water, in hills and mountain
 * walls. A river cuts its valley, and a lake its bowl, with banks that steepen only to a little over one in
 * one (version 1's steepened without end, which a hill of version 1 never met), and out to wherever its bank
 * meets the land (`reach`, worked out for each from how high the country about it stands): no edge where
 * the cutting stops. A river's valley rises to the land over its last stretch: its source. A point is
 * reached by water of this many slots either side of its own.
 */
const REACH_SLOTS_V2 = 4;
/** the steepest a version 2 bank becomes (rise per metre); a lake's shore is gentle (7.5 in a hundred) for this many metres first */
const BANK_V2 = 1.12;
const LAKE_FLAT = 40;
/** how high the land about a stretch of a world of version 2 may stand above the road, besides its walls and ranges (m): hills, a valley's sides, a mesa */
const LAND_V2 = 450;

/** a river's bank in a world of version 2: how far above the water it stands e m out from the water's edge (version 1's to 150 m, then steepening to BANK_V2) */
export function riverBank(e: number): number {
  if (e < 3) return e * 0.18;
  let h = 0.54 + (e - 3) * BANK;
  const far = e - 150;
  if (far > 0) {
    // (version 1 adds 0.02 · far²: its slope grows by 0.04 a metre; here only until the bank's is BANK_V2)
    const knee = (BANK_V2 - BANK) / 0.04;
    h += far < knee ? 0.02 * far * far : 0.02 * knee * knee + (BANK_V2 - BANK) * (far - knee);
  }
  return h;
}

/** (world version 5) a ravine's wall: how far above its stream it stands e m out from the water's edge */
export function ravineBank(wall: number, e: number): number {
  return e < 3 ? e * 0.18 : 0.54 + (e - 3) * wall;
}

/** how far from its water a river's bank of version 2 must reach to meet land `rise` m above the water (m) */
function riverReach(rise: number): number {
  let e = 150;
  while (riverBank(e) < rise) e += 25;
  return e;
}

/** a lake's rim in a world of version 2: how far above the level it stands e m out (in the shore measure's metres) */
export function lakeRim(e: number): number {
  let h = 0.35 + 0.075 * e;
  const far = e - LAKE_FLAT;
  if (far > 0) {
    const knee = (BANK_V2 - 0.075) / 0.004;
    h += far < knee ? 0.002 * far * far : 0.002 * knee * knee + (BANK_V2 - 0.075) * (far - knee);
  }
  return h;
}

/** how far out a lake's rim of version 2 must reach to meet land `rise` m above the level (m) */
function lakeReach(rise: number): number {
  let e = LAKE_FLAT;
  while (lakeRim(e) < rise) e += 25;
  return e;
}
/** a lake's water stands where its shore measure (`lakeRho`) is below this: where the bowl `carve` sinks crosses the lake's level */
const LAKE_EDGE = Math.sqrt(0.8);
/** a lake's shore is traced along this many rays from its centre (`shoreOf`), each searched in this many steps from outside in */
const SHORE_RAYS = 256;
const SHORE_SCAN = 16;
/** the traced shore's stretches are kept in runs of this many, each with a round that holds it (`shoreOf`): a point far off asks run by run */
const SHORE_RUN = 8;
/** a point this near the traced shore (m) asks stretch by stretch: there are only a few to ask */
const SHORE_NEAR = 12;
/** where a river's channel begins to fade out of the land towards its end (m before the end): `carve`'s fade */
const RIVER_FADE = 500;
/** how much farther a river's water counts as being, half way through the first half of that fade (m): by there little of it is left */
const RIVER_GONE = 150;

export type BridgeKind = 'arch' | 'beam' | 'truss';

export interface Lake {
  kind: 'lake';
  slot: number;
  /** arc length of the road point the lake lies beside */
  s: number;
  /** centre, and the unit vector of its long axis (the road heading there) */
  cx: number;
  cz: number;
  ax: number;
  az: number;
  /** half length along the road, half width across (m) */
  a: number;
  b: number;
  level: number;
  /** water depth in the middle (m) */
  depth: number;
  /** 0 open water … 1 frozen over */
  frozen: number;
  /** which side of the road: +1 right, −1 left */
  side: number;
  seed: number;
  xMin: number;
  xMax: number;
  zMin: number;
  zMax: number;
  /**
   * A world of version 2: how far out its bowl reaches, in the shore measure (`lakeRho`; version 1's: BASIN),
   * and how much further than its box that is at the most (m).
   */
  reach?: number;
  wide?: number;
}

export interface River {
  kind: 'river';
  slot: number;
  /** arc length where it passes under the road, and that point */
  s: number;
  x0: number;
  z0: number;
  /** dx/dz of the river where it passes under the road (square to the road, give or take a skew) */
  slope0: number;
  /** distance over which it turns to run straight across the x axis (m) */
  relax: number;
  /** half width of the water (m) and depth of the channel */
  w0: number;
  depth: number;
  /** meander: amplitude (m), wavelength (m), phase */
  amp: number;
  lambda: number;
  phase: number;
  /** the river runs this far in z to either side of the road (m) */
  zEnd: number;
  /** a world of version 2: how far from its water its valley reaches (m; version 1's: 420) */
  reach?: number;
  /**
   * (world version 5) a ravine's: the slope of its walls (rise per metre beyond its gravel), steep and straight where
   * a valley's banks ease off; its stream lies its own `clear` below the road, tens of metres, under a viaduct; where
   * the land falls away below that, down a hillside or over a shelf's lip, the stream follows the land down
   * (docs/V3/nodes/R7-wrapup.md)
   */
  wall?: number;
  /** water level under the bridge, and how far that is below the road */
  level0: number;
  clear: number;
  /** the bridge: arc-length range of the span and its type */
  span0: number;
  span1: number;
  bridge: BridgeKind;
  frozen: number;
  seed: number;
  xMin: number;
  xMax: number;
}

/**
 * (world version 5) A river beside the road (docs/V3/nodes/R7-wrapup.md): for most of a stretch it runs alongside, its
 * near bank some tens of metres off and wandering nearer and further, its water a few metres below the road; at each
 * end it bends away into the country and its channel fades out there (its source, its mouth). Measured from the road:
 * a point's arc length and offset, as the land has them.
 */
export interface Stream {
  kind: 'stream';
  slot: number;
  /** where it is nearest the road (the middle of its run), and the run it is alongside: s0 … s1, bending away for `veer` m beyond either end */
  s: number;
  s0: number;
  s1: number;
  veer: number;
  /** which side of the road: +1 right, −1 left */
  side: number;
  /** its near bank's distance from the road's centre line (m), and how that wanders: amplitude (m), wavelength (m of road), phase */
  gap: number;
  amp: number;
  lambda: number;
  phase: number;
  /** its width (m), the depth of its channel (m), how far below the road its surface lies (m) */
  width: number;
  depth: number;
  clear: number;
  frozen: number;
  seed: number;
  xMin: number;
  xMax: number;
  zMin: number;
  zMax: number;
}

export type WaterFeature = Lake | River | Stream;

/** how far a stream bends away from the road at the very ends of its veers (m) */
const STREAM_VEER = 240;
const sg = { g: 0, dg: 0 };
const streamHits: Stream[] = [];

/** what the water does to one point of the land */
export class WaterEffect {
  /** water level standing over (or lapping beside) this point; −Infinity where there is none */
  level = -Infinity;
  /** 0 open water … 1 ice */
  frozen = 0;
  /** 1 lake, 2 river, 0 none */
  kind = 0;
  /** rivers: distance along the river from the bridge (m, in z) and how far outside the water's edge (m, negative inside) */
  t = 0;
  l = 0;
  /**
   * (world version 5) how far from the road's edge its verge may blend into the land here at the most (m; Infinity: as
   * far as the region's verge goes): on the side of a river beside the road, short enough that the bank comes down to
   * its water
   */
  verge = Infinity;
}

const st = new SpineSample();
const bl = new BiomeBlend();

/**
 * By biome: how often a slot holds a lake / a river (0…1), whether water freezes, and how far
 * below the land's base a river runs (deeper where the land rolls more, so the banks hold it).
 * See docs/DESIGN_V2.md §4.5.
 */
const WATER: Record<string, RegionWater> = {
  plains: { lake: 0.52, river: 0.24, frozen: 0, clear: 6.5 },
  desert: { lake: 0.1, river: 0, frozen: 0, clear: 5 },
  alpine: { lake: 0.28, river: 0.2, frozen: 1, clear: 8 },
  forest: { lake: 0.3, river: 0.34, frozen: 0, clear: 7 },
  // (lake country: three stretches in four hold a lake)
  lakes: { lake: 0.66, river: 0.12, frozen: 0, clear: 5 },
  maple: { lake: 0.3, river: 0.3, frozen: 0, clear: 7 },
};

/** a region's water: what it says itself, else the row under its id, else its kin's */
export function waterOf(region: RegionDef): RegionWater {
  return region.water ?? regionRow(WATER, region);
}

/** where a river's centre line is at z − z0 = zr: x and dx/dz */
const rc = { x: 0, dx: 0 };
/** one river reaching a point: what carve() needs to cut its channel */
interface RiverHit {
  f: River;
  zr: number;
  dist: number;
  w: number;
  level: number;
}
const hits: RiverHit[] = [0, 1, 2, 3, 4, 5].map(() => ({ f: null as unknown as River, zr: 0, dist: 0, w: 0, level: 0 }));
const lakeHits: { f: Lake; rho: number }[] = [0, 1, 2].map(() => ({ f: null as unknown as Lake, rho: 0 }));

/** the square of the distance from (x, z) to the stretch between points i and j of a traced shore */
function segment2(tab: Float64Array, i: number, j: number, x: number, z: number): number {
  const ax = tab[2 * i];
  const az = tab[2 * i + 1];
  const ex = tab[2 * j] - ax;
  const ez = tab[2 * j + 1] - az;
  const wx = x - ax;
  const wz = z - az;
  let t = (wx * ex + wz * ez) / (ex * ex + ez * ez);
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const px = wx - t * ex;
  const pz = wz - t * ez;
  return px * px + pz * pz;
}

/**
 * The square of the distance from a point outside a traced shore to that shore, the closed line through its
 * points. `at` is the first point of the stretch that crosses the point's own ray from the lake's centre
 * (cx, cz). From there the search goes round both ways, and each way it stops at the first ray that passes
 * the point farther off than the nearest stretch found: everything beyond that ray is farther still. `run`
 * is 1 to ask stretch by stretch, or SHORE_RUN to ask run by run, a run being asked into only when the
 * round that holds it comes nearer than the nearest stretch found. Both give the same answer, the exact one.
 */
function shoreRing2(tab: Float64Array, run: number, at: number, x: number, z: number, cx: number, cz: number): number {
  const N = SHORE_RAYS;
  const px = x - cx;
  const pz = z - cz;
  let best = segment2(tab, at, at + 1 === N ? 0 : at + 1, x, z);
  const first = at - (at % run);
  for (let turn = 0; turn < 2; turn++) {
    // (one way round from the run the point's ray crosses, that run included; then the other)
    for (let n = 0, a = turn === 0 ? first : (first + N - run) % N; n < N / (2 * run); n++, a = (a + (turn === 0 ? run : N - run)) % N) {
      if (n > 0 || turn === 1) {
        // the ray at the near end of this run
        const e = turn === 0 ? a : (a + run) % N;
        const rx = tab[2 * e] - cx;
        const rz = tab[2 * e + 1] - cz;
        if (px * rx + pz * rz <= 0) break;
        const across = px * rz - pz * rx;
        if (across * across > best * (rx * rx + rz * rz)) break;
      }
      if (run > 1) {
        const q = 2 * N + 3 * (a / run);
        const qx = x - tab[q];
        const qz = z - tab[q + 1];
        const reach = Math.sqrt(best) + tab[q + 2];
        if (qx * qx + qz * qz >= reach * reach) continue;
      }
      for (let i = a; i < a + run; i++) {
        const d = segment2(tab, i, i + 1 === N ? 0 : i + 1, x, z);
        if (d < best) best = d;
      }
    }
  }
  return best;
}

export class WaterPlan {
  /** list[k] = the feature of slot k (null: dry); filled in order */
  private readonly list: (WaterFeature | null)[] = [null];
  /** shores[k] = the traced shore of the lake of slot k, once it has been asked for (`shoreOf`) */
  private readonly shores: (Float64Array | undefined)[] = [];
  private readonly seed: number;

  /**
   * @param dry what a stretch must not hold whatever the dice say: 0 nothing forbidden, 1 no river
   *            (a sea lies along that chapter: a river would have to end in it, at its level), 2 no
   *            river and no lake (the road runs along the shore there: a lake beside the sea would
   *            have to share its level)
   */
  constructor(
    private readonly spine: RoadSpine,
    seed: number,
    private readonly dry: (k: number) => number = () => 0,
  ) {
    this.seed = hash2(seed | 0, 0x7a7e, 91);
    this.v2 = spine.rules.version >= 2;
  }

  /** a world of version 2: rivers and lakes cut their banks out to where they meet the land (BANK_V2, `reach`) */
  private readonly v2: boolean;
  private readonly mix = new ReliefMix();

  /** how high the land about arc length s may stand above the road in a world of version 2 (m): its country there, its walls, and its ranges a river's length out */
  private landAbove(s: number): number {
    const m = reliefMix(this.spine.plan, s, this.mix);
    return LAND_V2 + m.walls * m.hi * 1.25 + m.ranges * smoothstep(m.from, m.full, 4200);
  }

  private biomeWater(s: number): RegionWater {
    this.spine.biomeAt(s, bl);
    return waterOf(BIOMES[bl.t < 0.5 ? bl.a : bl.b]);
  }

  /** (world version 11) is the gate at the start of stretch k a bridge's? (terrain.ts sets it: gates.ts) — its ravine is laid just beyond the stretch's start */
  bridgeGate: ((k: number) => boolean) | null = null;

  /** (world version 5) does the road of stretch k cross a ravine on a viaduct? (RegionDef.viaducts: its region and its place in it alone) */
  viaductAt(k: number): boolean {
    if (this.spine.rules.version < 5 || k < 1) return false;
    if (this.bridgeGate !== null && this.bridgeGate(k)) return true;
    this.spine.biomeAt((k + 0.5) * WATER_SLOT, bl);
    const region = BIOMES[bl.t < 0.5 ? bl.a : bl.b];
    if (!region.viaducts) return false;
    const off = routeOffset(region.id, k);
    return off !== undefined && region.viaducts.includes(off);
  }

  /** (world version 5) does a river run beside the road of stretch k? (RegionDef.streams) */
  streamAt(k: number): boolean {
    if (this.spine.rules.version < 5 || k < 1) return false;
    this.spine.biomeAt((k + 0.5) * WATER_SLOT, bl);
    const region = BIOMES[bl.t < 0.5 ? bl.a : bl.b];
    if (!region.streams) return false;
    const off = routeOffset(region.id, k);
    return off !== undefined && region.streams.includes(off);
  }

  /** what the dice put in slot k, before any geometry (it may still fail to fit) */
  diceOf(k: number): 'lake' | 'river' | 'stream' | null {
    // (world version 5: no water across a switchback stack)
    if (this.spine.pinned(k)) return null;
    const dry = k < 1 ? 2 : this.dry(k);
    if (dry >= 2) return null;
    // (world version 5: a ravine where the region's road crosses one on a viaduct; a river beside the road where it has one)
    if (this.viaductAt(k)) return dry === 1 ? null : 'river';
    if (this.streamAt(k)) return dry === 1 ? null : 'stream';
    const h = hash2(k, 0x3a7e, this.seed);
    const c = this.biomeWater((k + 0.5) * WATER_SLOT);
    const r = (h & 0xffff) / 65536;
    if (r < c.river) return dry === 1 ? null : 'river';
    if (r < c.river + c.lake) return 'lake';
    return null;
  }

  /** The feature of slot k (null if the slot is dry). */
  feature(k: number): WaterFeature | null {
    if (k < 1) return null;
    const list = this.list;
    while (list.length <= k) {
      const i = list.length;
      const kind = this.diceOf(i);
      // (pushed before it is built, so a builder asking about slot i itself gets "nothing yet")
      list.push(null);
      list[i] = kind === 'lake' ? this.makeLake(i) : kind === 'river' ? this.makeRiver(i) : kind === 'stream' ? this.makeStream(i) : null;
    }
    return list[k];
  }

  /** how far below the road a river's surface lies at arc length s (blended across biome borders) */
  private clearAt(s: number): number {
    this.spine.biomeAt(s, bl);
    const a = waterOf(BIOMES[bl.a]).clear;
    if (bl.t <= 0) return a;
    return a + (waterOf(BIOMES[bl.b]).clear - a) * bl.t;
  }

  private frozenAt(s: number): number {
    this.spine.biomeAt(s, bl);
    const fa = waterOf(BIOMES[bl.a]).frozen;
    const fb = waterOf(BIOMES[bl.b]).frozen;
    return fa + (fb - fa) * bl.t;
  }

  /** a lake's shore measure without its bays: < 1 inside the bowl */
  private static rhoPlain(f: Lake, x: number, z: number): number {
    const dx = x - f.cx;
    const dz = z - f.cz;
    const u = dx * f.ax + dz * f.az;
    const v = -dx * f.az + dz * f.ax;
    return Math.sqrt((u * u) / (f.a * f.a) + (v * v) / (f.b * f.b));
  }

  /** do two lakes' bowls (with the ground they reshape around them) touch? */
  private static lakesTouch(p: Lake, q: Lake): boolean {
    for (let i = 0; i < 40; i++) {
      const an = (i / 40) * 6.2832;
      const c = Math.cos(an) * 1.32;
      const s = Math.sin(an) * 1.32;
      if (WaterPlan.rhoPlain(q, p.cx + c * p.a * p.ax - s * p.b * p.az, p.cz + c * p.a * p.az + s * p.b * p.ax) < 1.36) return true;
      if (WaterPlan.rhoPlain(p, q.cx + c * q.a * q.ax - s * q.b * q.az, q.cz + c * q.a * q.az + s * q.b * q.ax) < 1.36) return true;
    }
    return false;
  }

  /** does a river run through (or right beside) a lake's bowl? */
  private static riverMeetsLake(r: River, l: Lake): boolean {
    if (r.xMax < l.xMin || r.xMin > l.xMax) return false;
    const z0 = Math.max(l.zMin - 40, r.z0 - r.zEnd);
    const z1 = Math.min(l.zMax + 40, r.z0 + r.zEnd);
    const margin = BASIN + 0.03 + (r.w0 * 1.25 + 30) / Math.min(l.a, l.b);
    for (let z = z0; z <= z1; z += 16) {
      WaterPlan.riverCentre(r, z - r.z0, rc);
      if (WaterPlan.rhoPlain(l, rc.x, z) < margin) return true;
    }
    return false;
  }

  private makeLake(k: number): Lake | null {
    const sp = this.spine;
    const r = (n: number): number => (hash2(k, n, this.seed + 0x1a4e) & 0xffffff) / 0x1000000;
    // (world version 5: a lakeshore road's lakes are long and lie by the road, on either side in turn)
    const shore = this.biomeWater((k + 0.5) * WATER_SLOT).shore === true;
    const side = shore ? (k % 2 === 0 ? 1 : -1) : r(1) < 0.5 ? -1 : 1;
    // one lake in four lies well back from the road and is large
    const far = !shore && r(2) < 0.25;
    // (no longer than its own stretch of country: the next one may be a hillside, and a lake does not lie on a slope)
    let a = shore ? 470 + 110 * r(3) : far ? 260 + 105 * r(3) : 110 + 255 * r(3) * r(3);
    let b = shore ? 240 + 160 * r(4) : far ? 190 + 130 * r(4) : Math.min(a * (0.5 + 0.4 * r(4)), 250);
    // (close enough, and far enough below the road, to be seen over the meadow from the driver's seat)
    const gap0 = shore ? 12 + 10 * r(5) : far ? 190 + 330 * r(5) : 15 + 26 * r(5);
    const drop = shore ? 1.4 + 1.4 * r(7) : far ? 4 + 9 * r(7) : 2.6 + 4 * r(7);
    const depth = 2.5 + 5.5 * r(8);
    // if it will not fit among its neighbours as drawn, a smaller lake may
    for (let shrink = 0; shrink < 3; shrink++, a *= 0.68, b *= 0.68) {
      // lakes lie where the land is level: of five places in the slot, take the one where the road
      // rises and falls least over the lake's length
      let s = 0;
      let flattest = Infinity;
      const room = Math.max(0, WATER_SLOT / 2 - 150 - a * 1.3);
      for (let c = 0; c < 5; c++) {
        const sc = (k + 0.5) * WATER_SLOT + room * ((c - 2) / 2) * (0.75 + 0.25 * r(6));
        let lo = Infinity;
        let hi = -Infinity;
        for (let q = sc - a - 40; q <= sc + a + 40; q += 16) {
          sp.at(q, st);
          if (st.y < lo) lo = st.y;
          if (st.y > hi) hi = st.y;
        }
        if (hi - lo < flattest) {
          flattest = hi - lo;
          s = sc;
        }
      }
      sp.at(s, st);
      const ax = dcos(st.phi);
      const az = dsin(st.phi);
      const px = st.x;
      const pz = st.z;
      // The road may curve towards the water, further along or further back: walk it well past both
      // ends of the lake. Every road point must keep its distance (16 m outside the bowl), or the
      // lake is pushed out; and the level hangs from the lowest road point anywhere near the bowl,
      // so the road always looks down on the water.
      let gap = gap0;
      let cx = 0;
      let cz = 0;
      let low = Infinity;
      let ok = false;
      const reach = 2 * a + 500;
      for (let attempt = 0; attempt < 5 && !ok; attempt++) {
        const d0 = side * (gap + b);
        cx = px - az * d0;
        cz = pz + ax * d0;
        ok = true;
        low = Infinity;
        let worst = 0;
        for (let q = Math.max(0, s - reach); q <= s + reach; q += 12) {
          sp.at(q, st);
          const u = (st.x - cx) * ax + (st.z - cz) * az;
          const v = -(st.x - cx) * az + (st.z - cz) * ax;
          const rho = Math.sqrt((u * u) / (a * a) + (v * v) / (b * b));
          // (a lakeshore road's lake comes to within a few metres of its verge)
          const need = 1 + (shore ? 7 : 16) / b;
          if (rho < need) {
            ok = false;
            const short = (need - rho) * b;
            if (short > worst) worst = short;
          }
          if (rho < 1.5 && st.y < low) low = st.y;
        }
        if (!ok) gap += worst + 6;
      }
      if (!ok || low === Infinity) continue;
      const ext = Math.hypot(a * ax, b * az) * BASIN + 8;
      const extZ = Math.hypot(a * az, b * ax) * BASIN + 8;
      const lake: Lake = { kind: 'lake', slot: k, s, cx, cz, ax, az, a, b, level: low - drop, depth, frozen: this.frozenAt(s), side, seed: hash2(k, 0x1a5e, this.seed), xMin: cx - ext, xMax: cx + ext, zMin: cz - extZ, zMax: cz + extZ };
      if (this.v2) {
        // (its bowl reaches out to where its rim meets the land; the shore measure counts in the short half axis's metres)
        const e = lakeReach(this.landAbove(s) + drop);
        lake.reach = Math.max(BASIN, 0.95 + e / Math.min(a, b));
        lake.wide = (lake.reach - BASIN) * Math.max(a, b);
      }
      // it must not run into the water already there
      let clash = false;
      for (let j = Math.max(1, k - REACH_SLOTS); j < k && !clash; j++) {
        const o = this.list[j];
        if (!o) continue;
        clash = o.kind === 'lake' ? WaterPlan.lakesTouch(lake, o) : o.kind === 'stream' ? WaterPlan.streamMeetsLake(o, lake) : WaterPlan.riverMeetsLake(o, lake);
      }
      if (!clash) return lake;
    }
    return null;
  }

  /** does a stream's box come within 40 m of a lake's? */
  private static streamMeetsLake(f: Stream, l: Lake): boolean {
    return !(f.xMax < l.xMin - 40 || f.xMin > l.xMax + 40 || f.zMax < l.zMin - 40 || f.zMin > l.zMax + 40);
  }

  /** (world version 5) the river beside the road of stretch k: on the right in an even stretch, the left in an odd one */
  private makeStream(k: number): Stream | null {
    const sp = this.spine;
    const r = (n: number): number => (hash2(k, n, this.seed + 0x5e7a) & 0xffffff) / 0x1000000;
    const width = 11 + 16 * r(1) * r(1);
    const s0 = k * WATER_SLOT + 90;
    const s1 = (k + 1) * WATER_SLOT - 90;
    const f: Stream = {
      kind: 'stream',
      slot: k,
      s: (s0 + s1) / 2,
      s0,
      s1,
      veer: 180 + 80 * r(8),
      side: k % 2 === 0 ? 1 : -1,
      // (its near bank 10 to 36 m from the road's centre line: in view from the driver's seat, never under the verge)
      gap: 15 + 8 * r(2),
      amp: 3 + 3 * r(3),
      lambda: 240 + 220 * r(4),
      phase: r(5) * 6.2832,
      width,
      depth: 1.8 + 1.1 * r(7),
      // (a metre or two below the road: seen over its bank from the driver's seat)
      clear: 1.2 + 1.0 * r(6),
      frozen: this.frozenAt((s0 + s1) / 2),
      seed: hash2(k, 0x5e7b, this.seed),
      xMin: Infinity,
      xMax: -Infinity,
      zMin: Infinity,
      zMax: -Infinity,
    };
    // its box: the road's points along its run and its veers, out to its far bank and 60 m of its slopes
    for (let q = s0 - f.veer; q <= s1 + f.veer; q += 15) {
      if (q < 0 || !WaterPlan.streamGap(f, q, sg)) continue;
      sp.at(q, st);
      const out = f.side * (sg.g + width + 60);
      for (const dd of [f.side * 4, out]) {
        const x = st.x - Math.sin(st.phi) * dd;
        const z = st.z + Math.cos(st.phi) * dd;
        if (x < f.xMin) f.xMin = x;
        if (x > f.xMax) f.xMax = x;
        if (z < f.zMin) f.zMin = z;
        if (z > f.zMax) f.zMax = z;
      }
    }
    return f.xMin < f.xMax ? f : null;
  }

  /** how far from the road's centre line a stream's near bank lies at arc length s (out.g, m), and how fast that changes along the road (out.dg); false beyond its ends */
  static streamGap(f: Stream, s: number, out: { g: number; dg: number }): boolean {
    if (s < f.s0 - f.veer || s > f.s1 + f.veer) return false;
    const k = 6.2832 / f.lambda;
    const sc = s < f.s0 ? f.s0 : s > f.s1 ? f.s1 : s;
    // (its course wanders on two waves; its near bank never nearer than 11 m to the road's centre line, softly)
    const a = k * sc + f.phase;
    const raw = f.gap + f.amp * (Math.sin(a) + 0.4 * Math.sin(2.3 * a + 1.7 * f.phase)) - 11;
    const draw = s === sc ? f.amp * k * (Math.cos(a) + 0.92 * Math.cos(2.3 * a + 1.7 * f.phase)) : 0;
    out.g = 11 + (raw > 20 ? raw : Math.log(1 + Math.exp(raw)));
    out.dg = draw / (1 + Math.exp(-raw));
    if (s < f.s0) {
      const t = (f.s0 - s) / f.veer;
      out.g += STREAM_VEER * t * t;
      out.dg = (-2 * STREAM_VEER * t) / f.veer;
    } else if (s > f.s1) {
      const t = (s - f.s1) / f.veer;
      out.g += STREAM_VEER * t * t;
      out.dg = (2 * STREAM_VEER * t) / f.veer;
    }
    return true;
  }

  /** a stream's width at arc length s (m): wider here, narrower there */
  static streamWidth(f: Stream, s: number): number {
    return f.width * (1 + 0.2 * Math.sin(s / 113 + 2.3 * f.phase));
  }

  /** how fully a stream's channel is cut at arc length s: whole along the road, fading out over the far half of its veers */
  static streamFade(f: Stream, s: number): number {
    const over = s < f.s0 ? f.s0 - s : s > f.s1 ? s - f.s1 : 0;
    return 1 - smoothstep(0.5, 1, over / f.veer);
  }

  /** a point's distance into a stream from its near bank, square to its course (m; negative: on the road's side of it), at arc length s and offset d; NaN where it has none */
  static streamAcross(f: Stream, s: number, d: number): number {
    if (!WaterPlan.streamGap(f, s, sg)) return NaN;
    return (f.side * d - sg.g) / Math.sqrt(1 + sg.dg * sg.dg);
  }

  /** the stream's cut at a point (arc length s, offset d): its channel and its banks, and its water into `out` */
  private streamCut(f: Stream, s: number, d: number, h: number, out: WaterEffect): number {
    const e = WaterPlan.streamAcross(f, s, d);
    const W = WaterPlan.streamWidth(f, s);
    if (!(e > -70 && e < W + 70)) return h;
    const fade = WaterPlan.streamFade(f, s);
    if (fade <= 0) return h;
    // (on its side of the road the verge blends into the land short of its near bank: the bank comes down to the water;
    // as it fades, the verge comes back to the region's own)
    if (f.side * d > 0) {
      const v = Math.max(4, sg.g - 5.5) + (1 - fade) * 100;
      if (v < out.verge) out.verge = v;
    }
    this.spine.at(s, st);
    const level = st.y - f.clear;
    let hc: number;
    if (e >= 0 && e <= W) {
      const q = (2 * e) / W - 1;
      hc = level - f.depth * (1 - q * q);
    } else {
      // its banks: on the near side one slope down from the road's verge to the water (no brow to hide it from the
      // driver's seat); on the far side a strip of gravel and a bank, then whatever stands there — a valley's side,
      // a gorge's wall — left as it is
      const o = e < 0 ? -e : e - W;
      hc = e < 0 ? level + 0.3 + o * Math.max(0.12, (f.clear - 0.3) / Math.max(4, sg.g - 6.5)) : level + 0.3 + Math.min(o, 8) * 0.5 + Math.max(0, o - 8) * 1.8;
    }
    if (hc < h) h += (hc - h) * fade;
    if (fade > 0.35 && e > -0.5 && e < W + 0.5) {
      const l = e < 0 ? -e : e > W ? e - W : -Math.min(e, W - e);
      if (out.kind !== 2 || l < out.l) {
        out.level = level;
        out.kind = 2;
        out.frozen = f.frozen;
        out.t = s;
        out.l = l;
      }
    }
    return h;
  }

  private makeRiver(k: number): River | null {
    const sp = this.spine;
    const r = (n: number): number => (hash2(k, n, this.seed + 0x21fe) & 0xffffff) / 0x1000000;
    // (world version 5: a ravine under a viaduct — a mountain stream in a cleft tens of metres deep, crossed wherever the
    // road is not too tightly bent, at whatever height it is, and best in the middle of its stretch)
    const deep = this.viaductAt(k);
    // (world version 11: a gate's bridge — its ravine just beyond the border of the two countries, its whole span within this stretch)
    const atGate = deep && this.bridgeGate !== null && this.bridgeGate(k);
    // cross where the road is low and nearly straight: every candidate station, best first
    const cand: { s: number; cost: number }[] = [];
    // (in the middle of its stretch, which is level country: the river must not stray onto the next one's slopes)
    for (let q = atGate ? k * WATER_SLOT + 105 : (k + (deep ? 0.3 : 0.38)) * WATER_SLOT; q <= (atGate ? k * WATER_SLOT + 230 : (k + (deep ? 0.7 : 0.62)) * WATER_SLOT); q += 8) {
      sp.at(q, st);
      const bend = st.kappa < 0 ? -st.kappa : st.kappa;
      if (bend > (deep ? 0.008 : 0.0035)) continue;
      const mid = Math.abs(q - (atGate ? k * WATER_SLOT + 120 : (k + 0.5) * WATER_SLOT));
      cand.push({ s: q, cost: deep ? bend * 2500 + (st.grade < 0 ? -st.grade : st.grade) * 60 + mid * 0.004 : st.y + bend * 2500 + (st.grade < 0 ? -st.grade : st.grade) * 60 });
    }
    cand.sort((p, q) => p.cost - q.cost || p.s - q.s);
    const skew = (r(1) - 0.5) * (deep ? 0.25 : 0.42);
    const w0 = deep ? 3 + 4 * r(2) : 9 + 23 * r(2) * r(2);
    const zEnd = deep ? 1300 + 900 * r(4) : 2400 + 1000 * r(4);
    const amp = deep ? 10 + 14 * r(5) : 22 + 23 * r(5);
    // (a ravine: how deep below the road its stream lies, and how steep its walls)
    const deepClear = atGate ? 40 + 22 * r(10) : 30 + 32 * r(10);
    const wall = 0.95 + 0.4 * r(11);
    this.spine.biomeAt((k + 0.5) * WATER_SLOT, bl);
    const style = BIOMES[bl.t < 0.5 ? bl.a : bl.b].roadStyle ?? '';
    const stone = style === 'road:mountain' || style === 'road:upland' || style === 'road:lane' || style === 'road:slabs';
    let tried = 0;
    for (const c of cand) {
      // (a crossing next to one that failed fails too: step along the list)
      if (tried++ % 6 !== 0) continue;
      const s = c.s;
      sp.at(s, st);
      const clear = deep ? deepClear : this.clearAt(s);
      // the river leaves the road square to it (give or take the skew): dx/dz of that direction
      const ang = st.phi + skew;
      let slope0 = -dsin(ang) / dcos(ang);
      slope0 = slope0 < -0.7 ? -0.7 : slope0 > 0.7 ? 0.7 : slope0;
      const relax = 180 + 80 * r(9);
      // (where the clamp bites, the river passes under the road at a slant: the span grows with it)
      const cross = Math.atan(slope0) + st.phi;
      // (a ravine's span reaches from rim to rim: where its walls come up to the road)
      const half = (deep ? w0 + 3 + (clear - 0.54) / wall + 3 : w0 + clear / 0.75 + 2) / Math.max(0.55, Math.cos(cross));
      const span = 2 * half;
      const reachX = Math.abs(slope0) * relax + 1.45 * amp + w0 * 1.25 + 430;
      const river: River = {
        kind: 'river',
        slot: k,
        s,
        x0: st.x,
        z0: st.z,
        slope0,
        relax,
        w0,
        depth: deep ? 0.6 + 0.6 * r(6) : 1.2 + 1.8 * r(6),
        amp,
        lambda: 350 + 350 * r(7),
        phase: r(8) * 6.2832,
        zEnd,
        level0: st.y - clear,
        clear,
        span0: s - half,
        span1: s + half,
        // stone arches wherever the river is small enough for them; steel only over the widest (a ravine's viaduct: stone
        // arches on tall piers on an old road's, concrete beams on tall piers on a new one's)
        bridge: deep ? (stone && span < 190 ? 'arch' : 'beam') : span < 50 ? 'arch' : span < 72 ? 'beam' : 'truss',
        frozen: this.frozenAt(s),
        seed: hash2(k, 0x21ff, this.seed),
        xMin: st.x - reachX,
        xMax: st.x + reachX,
      };
      // (version 2: its valley reaches out to where its banks meet the land; its box stays what the water needs,
      // `carve` looks further)
      if (this.v2) river.reach = Math.max(420, riverReach(this.landAbove(s) + clear));
      if (deep) {
        river.wall = wall;
        river.reach = Math.min(1600, (this.landAbove(s) + clear) / wall + 60);
      }
      let clash = false;
      for (let j = Math.max(1, k - REACH_SLOTS); j < k && !clash; j++) {
        const o = this.list[j];
        if (o && o.kind === 'lake') clash = WaterPlan.riverMeetsLake(river, o);
      }
      if (!clash) return river;
    }
    return null;
  }

  /** the river (if any) whose bridge carries the road at arc length s, and how fully (0…1) */
  bridgeAt(s: number, out: { river: River | null; mask: number }): void {
    out.river = null;
    out.mask = 0;
    if (s < WATER_SLOT) return;
    const f = this.feature(Math.floor(s / WATER_SLOT));
    if (!f || f.kind !== 'river') return;
    const m = smoothstep(f.span0 - SPAN_FEATHER, f.span0, s) * (1 - smoothstep(f.span1, f.span1 + SPAN_FEATHER, s));
    if (m > 0) {
      out.river = f;
      out.mask = m;
    }
  }

  /** where a river's centre line is at zr = z − z0: its x, and dx/dz there */
  static riverCentre(f: River, zr: number, out: { x: number; dx: number }): void {
    const at = zr < 0 ? -zr : zr;
    // it leaves the bridge at slope0 and turns to run straight across; the turn is done after a few `relax`
    const q = at / f.relax;
    const turn = (f.slope0 * f.relax * q) / (1 + q);
    const dturn = f.slope0 / ((1 + q) * (1 + q));
    // straight under the bridge, winding further out
    const e = smoothstep(18, 150, at);
    const k = 6.2832 / f.lambda;
    const a1 = k * zr + f.phase;
    const a2 = k * 0.43 * zr + f.phase * 1.7;
    // (the envelope's own slope is small next to the wave's; left out)
    out.x = f.x0 + (zr < 0 ? -turn : turn) + f.amp * e * (Math.sin(a1) + 0.45 * Math.sin(a2));
    out.dx = dturn + f.amp * e * k * (Math.cos(a1) + 0.45 * 0.43 * Math.cos(a2));
  }

  /** half width of a river's water at zr = z − z0 (0 beyond its ends) */
  static riverHalfWidth(f: River, zr: number): number {
    const at = zr < 0 ? -zr : zr;
    if (at >= f.zEnd) return 0;
    return f.w0 * (1 + 0.22 * Math.sin(zr / 97 + f.phase * 2.3)) * (1 - smoothstep(f.zEnd - 700, f.zEnd, at));
  }

  /** water level of any river where its centre line has world x: a fixed depth below the road's elevation at that x (a ravine's, its own) */
  riverLevel(x: number, f?: River): number {
    const sp = this.spine;
    const s = sp.sAtX(x);
    sp.at(s, st);
    const y = st.y;
    if (f !== undefined && f.wall !== undefined) return y - f.clear;
    return y - this.clearAt(s < 0 ? 0 : s);
  }

  /** shoreline measure of a lake: < 0.894 is water, 1 is the edge of its bowl */
  static lakeRho(f: Lake, x: number, z: number): number {
    const rho = WaterPlan.rhoPlain(f, x, z);
    if (rho > 1.6) return rho;
    // bays: the noise only ever draws the shore in, never out towards the road (and dies away outside the bowl)
    const scale = Math.min(f.a, f.b) * 0.55 + 30;
    const n = 0.5 + 0.5 * fbm2(x / scale, z / scale, f.seed, 2);
    // (a bay is tens of metres deep whatever the size of the lake)
    const amp = Math.min(0.34, 30 / Math.min(f.a, f.b));
    return rho * (1 + amp * n * (1 - smoothstep(1.05, 1.6, rho)));
  }

  /**
   * Reshape the land at (x, z): returns the new land height and fills `out` with the water there.
   * @param s0 arc length of the road point with the same x (the terrain has it at hand)
   * @param T  the land as it would be without water
   */
  carve(x: number, z: number, s0: number, T: number, out: WaterEffect, s = NaN, d = NaN): number {
    out.level = -Infinity;
    out.kind = 0;
    out.frozen = 0;
    out.verge = Infinity;
    if (s0 < WATER_SLOT * 0.4) return T;
    const k0 = Math.floor(s0 / WATER_SLOT);
    let h = T;
    let nr = 0;
    let nl = 0;
    let ns = 0;
    const slots = this.v2 ? REACH_SLOTS_V2 : REACH_SLOTS;
    for (let k = k0 - slots; k <= k0 + slots; k++) {
      const f = this.feature(k);
      if (!f) continue;
      // (world version 5: a river beside the road — cut after the rivers across it, before the lakes)
      if (f.kind === 'stream') {
        if (x >= f.xMin && x <= f.xMax && z >= f.zMin && z <= f.zMax && ns < 3) streamHits[ns++] = f;
        continue;
      }
      // (version 2: a valley or a bowl reaches beyond the box its water needs, as far as the land stands high)
      const more = f.kind === 'lake' ? (f.wide ?? 0) : (f.reach ?? 420) - 420;
      if (x < f.xMin - more || x > f.xMax + more) continue;
      if (f.kind === 'lake') {
        if (z < f.zMin - more || z > f.zMax + more || nl >= lakeHits.length) continue;
        const rho = WaterPlan.lakeRho(f, x, z);
        if (rho >= (f.reach ?? BASIN)) continue;
        lakeHits[nl].f = f;
        lakeHits[nl++].rho = rho;
        // a lake lies in a basin: the land around falls gently to the shore, so the water shows from the road
        if (rho > 0.9) {
          if (f.reach === undefined) {
            const rise = f.level + 0.35 + (rho - 0.95) * Math.min(f.a, f.b) * 0.075;
            if (h > rise) h += (rise - h) * (1 - smoothstep(1.38, BASIN, rho));
          } else {
            // (version 2: the same gentle shore, then a rim steepening to BANK_V2 as far as the land is high)
            const rise = f.level + lakeRim((rho - 0.95) * Math.min(f.a, f.b));
            if (h > rise) h = rise;
          }
        }
      } else if (nr < hits.length) {
        const zr = z - f.z0;
        const at = zr < 0 ? -zr : zr;
        if (at >= f.zEnd) continue;
        if (f.reach !== undefined) {
          // (version 2: land lower than the river's bank could stand however near its water is left alone,
          // without asking where the water is: its centre swings no further than its box allows, and its
          // course runs at a slant of less than 1.5 to the z axis)
          const swing = f.xMax - f.x0 - 430;
          const off = (x < f.x0 ? f.x0 - x : x - f.x0) - swing;
          const e = off / 1.8 - 1.25 * f.w0;
          if (e > 20 && T - (f.level0 + 0.08 * swing + 1) < (f.wall !== undefined ? ravineBank(f.wall, e) : riverBank(e))) continue;
        }
        WaterPlan.riverCentre(f, zr, rc);
        const lat = x - rc.x;
        const dist = (lat < 0 ? -lat : lat) / Math.sqrt(1 + rc.dx * rc.dx);
        const w = WaterPlan.riverHalfWidth(f, zr);
        // the valley a river cuts is never wider than this: beyond it the land is untouched
        if (dist > w + (f.reach ?? 420)) continue;
        const hit = hits[nr++];
        hit.f = f;
        hit.zr = zr;
        hit.dist = dist;
        hit.w = w;
        hit.level = this.riverLevel(rc.x, f);
      }
    }
    // rivers next: their valleys are cut before the lakes set their rims, so no valley drains a lake
    for (let i = 0; i < nr; i++) {
      const hit = hits[i];
      const f = hit.f;
      const at = hit.zr < 0 ? -hit.zr : hit.zr;
      const { dist, w } = hit;
      // (a ravine's stream: where the land falls away below it, down the hillside or over a shelf's lip, it follows the land down)
      const level = f.wall !== undefined && T - f.depth * 0.6 < hit.level ? T - f.depth * 0.6 : hit.level;
      // (version 2: where the land stands high the valley's floor rises to it over a longer stretch, never
      // steeper than three in five: the river comes down out of its side valley)
      let rise = 500;
      if (f.reach !== undefined && T - hit.level > 275) rise = Math.min(2400, (T - hit.level) * 1.6 + 60);
      const fade = 1 - smoothstep(f.zEnd - rise, f.zEnd - 60, at);
      let hc: number;
      if (dist < w) {
        const q = dist / w;
        hc = level - f.depth * (1 - q * q);
        // (where another river's deeper channel runs through, that one stays)
        if (h < hc) hc = h;
      } else {
        // a gravel bar at the water's edge, then the bank, steepening so that no hill is too high to be cut through
        const e = dist - w;
        const far = e > 150 ? e - 150 : 0;
        const line = f.reach === undefined ? level + (e < 3 ? e * 0.18 : 0.54 + (e - 3) * BANK) + far * far * 0.02 : level + (f.wall !== undefined ? ravineBank(f.wall, e) : riverBank(e));
        hc = h < line ? h : line;
        if (e < 9) {
          // a low levee where the land would have let the river out — but never a dam across another river
          let free = true;
          for (let j = 0; j < nr && free; j++) if (j !== i && hits[j].dist < hits[j].w + 4) free = false;
          const lev = level + Math.min(0.35, e * 0.12);
          if (free && hc < lev) hc = lev;
        }
      }
      h += (hc - h) * fade;
      if (dist < w + 14 && fade > 0.02 && (out.kind !== 2 || dist - w < out.l)) {
        out.level = level;
        out.kind = 2;
        out.frozen = f.frozen;
        out.t = hit.zr;
        // (for two rivers at once, the nearer one's water counts)
        out.l = dist - w;
      }
    }
    if (ns > 0) {
      // (the point's arc length and offset from the road, as the land has them; else from the road point at its x)
      if (!(s === s) || !(d === d)) {
        this.spine.at(s0, st);
        const dz = z - st.z;
        s = s0 + dz * Math.sin(st.phi);
        d = dz * Math.cos(st.phi);
      }
      for (let i = 0; i < ns; i++) h = this.streamCut(streamHits[i], s, d, h, out);
    }
    // the lakes themselves last: the bowl, and a low rim that keeps the water in whatever was done around it
    for (let i = 0; i < nl; i++) {
      const f = lakeHits[i].f;
      const rho = lakeHits[i].rho;
      if (rho < 1.3) {
        const bowl = f.level + f.depth * (rho * rho - 0.8) * 1.25;
        h += (bowl - h) * (1 - smoothstep(0.93, 1.3, rho));
      }
      if (rho > 0.9) {
        // (outside the shore the rim falls away as a bank, so that where the lake lies above the land
        // around it is held by a dam with a slope, not by a wall)
        const outside = (rho - 1.12) * Math.min(f.a, f.b);
        const rim = f.level + 0.3 * smoothstep(0.9, 1.0, rho) - (outside > 0 ? outside * 0.7 : 0);
        if (h < rim) h = rim;
      }
      if (rho < 1.12) {
        // in the water, or on the beach: the painter wants to know how far above the level this ground is
        out.level = f.level;
        out.kind = 1;
        out.frozen = f.frozen;
      }
    }
    return h;
  }

  /**
   * A lake's shore, traced once from its shore measure: SHORE_RAYS points of it (x, z each), one on each of
   * as many rays from the lake's centre, evenly turned in the lake's own frame (u / a, v / b) — the
   * outermost place on the ray where `lakeRho` passes LAKE_EDGE. The bays only ever draw the shore in, so
   * it lies between LAKE_EDGE and what the deepest bay leaves of it. Joined in their order the points are
   * the shore as a closed line, a hand's width from the true one (they stand some 3 to 9 m apart, and a
   * bay turns over tens of metres). After the points, for every run of SHORE_RUN stretches, a round that
   * holds it (centre x, z and radius).
   */
  private shoreOf(f: Lake): Float64Array {
    let t = this.shores[f.slot];
    if (t) return t;
    t = new Float64Array(2 * SHORE_RAYS + (3 * SHORE_RAYS) / SHORE_RUN);
    const amp = Math.min(0.34, 30 / Math.min(f.a, f.b));
    const hi = LAKE_EDGE * 1.02;
    const lo = LAKE_EDGE / (1 + 1.2 * amp);
    for (let i = 0; i < SHORE_RAYS; i++) {
      const an = (i / SHORE_RAYS) * 6.283185307179586;
      // a unit of the plain measure along this ray, in the world
      const u = Math.cos(an) * f.a;
      const v = Math.sin(an) * f.b;
      const ex = u * f.ax - v * f.az;
      const ez = u * f.az + v * f.ax;
      // from outside in, in steps, to the first water; then the edge between that step and the one before
      let dry = hi;
      let wet = lo;
      for (let k = 1; k <= SHORE_SCAN; k++) {
        const r = hi + ((lo - hi) * k) / SHORE_SCAN;
        if (WaterPlan.lakeRho(f, f.cx + ex * r, f.cz + ez * r) < LAKE_EDGE) {
          wet = r;
          break;
        }
        dry = r;
      }
      for (let k = 0; k < 14; k++) {
        const r = 0.5 * (dry + wet);
        if (WaterPlan.lakeRho(f, f.cx + ex * r, f.cz + ez * r) < LAKE_EDGE) wet = r;
        else dry = r;
      }
      t[2 * i] = f.cx + ex * 0.5 * (dry + wet);
      t[2 * i + 1] = f.cz + ez * 0.5 * (dry + wet);
    }
    for (let a = 0, q = 2 * SHORE_RAYS; a < SHORE_RAYS; a += SHORE_RUN, q += 3) {
      // (round the middle of the run's ends: every point of the run within the radius)
      const e = (a + SHORE_RUN) % SHORE_RAYS;
      const mx = 0.5 * (t[2 * a] + t[2 * e]);
      const mz = 0.5 * (t[2 * a + 1] + t[2 * e + 1]);
      let r2 = 0;
      for (let i = a; i <= a + SHORE_RUN; i++) {
        const k = i % SHORE_RAYS;
        const d2 = (t[2 * k] - mx) * (t[2 * k] - mx) + (t[2 * k + 1] - mz) * (t[2 * k + 1] - mz);
        if (d2 > r2) r2 = d2;
      }
      t[q] = mx;
      t[q + 1] = mz;
      t[q + 2] = Math.sqrt(r2);
    }
    this.shores[f.slot] = t;
    return t;
  }

  /**
   * How far a point is from a lake's water (m), 0 in it: the distance to the lake's traced shore
   * (`shoreOf`), which is the line where `carve` puts the water's edge to within a hand's width. So it is
   * 0 in the water and on its edge, it has no step anywhere, and it is the distance itself, not an
   * estimate of it. `far` or more where the lake is at least `far` m off (nothing is traced or measured
   * for such a point).
   */
  lakeShore(f: Lake, x: number, z: number, far = Infinity): number {
    const dx = x - f.cx;
    const dz = z - f.cz;
    const U = (dx * f.ax + dz * f.az) / f.a;
    const V = (-dx * f.az + dz * f.ax) / f.b;
    const rho = Math.sqrt(U * U + V * V);
    const small = Math.min(f.a, f.b);
    // (deep in the lake, within the shore however far a bay has drawn it in: nothing more is asked)
    if (rho * (1 + 1.2 * Math.min(0.34, 30 / small)) <= LAKE_EDGE) return 0;
    // (the plain measure is a norm, so it falls by no more than a unit over the lake's short half axis: a
    // point this far out in it is at least `far` from the shore's plain oval, which holds all the water)
    if ((rho - LAKE_EDGE * 1.02) * small >= far) return far;
    const tab = this.shoreOf(f);
    // the stretch of the shore that crosses the point's own ray
    let t = (Math.atan2(V, U) / 6.283185307179586) * SHORE_RAYS;
    if (t < 0) t += SHORE_RAYS;
    let i = Math.floor(t);
    if (i >= SHORE_RAYS) i = SHORE_RAYS - 1;
    const j = i + 1 === SHORE_RAYS ? 0 : i + 1;
    // (the points run round the lake with the centre on their left, in the world as in the lake's frame)
    if ((tab[2 * j] - tab[2 * i]) * (z - tab[2 * i + 1]) - (tab[2 * j + 1] - tab[2 * i + 1]) * (x - tab[2 * i]) >= 0) return 0;
    const own = segment2(tab, i, j, x, z);
    return Math.sqrt(shoreRing2(tab, own <= SHORE_NEAR * SHORE_NEAR ? 1 : SHORE_RUN, i, x, z, f.cx, f.cz));
  }

  /**
   * How far a point is from a river's water (m), 0 in it, by the measure `carve` cuts the channel with: the
   * distance to the centre line at the point's own z, taken square to the line, less the half width there.
   * It is 0 on the very line where the channel's water ends, has no step anywhere, and is the true distance
   * to within a few hundredths over the first tens of metres; by 150 m, inside a tight bend, it may be a
   * seventh off. Towards the river's end the channel fades out of the land and whether water still stands
   * in it is the land's to say: from where that fade begins the distance grows by more and more (150 m a
   * quarter of the way through it), and half way through it, as beyond the river's ends, there is no river
   * to be near (Infinity).
   */
  static riverShore(f: River, x: number, z: number): number {
    const zr = z - f.z0;
    const at = zr < 0 ? -zr : zr;
    if (at >= f.zEnd - RIVER_FADE / 2) return Infinity;
    WaterPlan.riverCentre(f, zr, rc);
    const lat = x - rc.x;
    const d = (lat < 0 ? -lat : lat) / Math.sqrt(1 + rc.dx * rc.dx) - WaterPlan.riverHalfWidth(f, zr);
    const out = d > 0 ? d : 0;
    const gone = smoothstep(f.zEnd - RIVER_FADE, f.zEnd - RIVER_FADE / 2, at);
    return gone > 0 ? out + (RIVER_GONE * gone) / (1 - gone) : out;
  }

  /**
   * The fresh water's own account of its edge: how far (x, z) is from the nearest lake's or river's water
   * (m; 0 in the water) and which it is (1 lake, 2 river), from the plan's geometry alone — nothing is
   * asked of the land, and the answer is the same whoever asks and from whichever side. `far` and no
   * water (kind 0) where none lies within `far` m. The distances are `lakeShore`'s and `riverShore`'s.
   * @param s0 arc length of the road point with the same x
   */
  shore(x: number, z: number, s0: number, far: number, out: { dist: number; kind: number }): void {
    out.dist = far;
    out.kind = 0;
    if (s0 < WATER_SLOT * 0.4) return;
    const k0 = Math.floor(s0 / WATER_SLOT);
    for (let k = k0 - REACH_SLOTS; k <= k0 + REACH_SLOTS; k++) {
      const f = this.feature(k);
      if (!f) continue;
      if (f.kind === 'lake') {
        if (x < f.xMin - far || x > f.xMax + far || z < f.zMin - far || z > f.zMax + far) continue;
        const d = this.lakeShore(f, x, z, far);
        if (d < out.dist) {
          out.dist = d;
          out.kind = 1;
        }
      } else if (f.kind === 'stream') {
        if (x < f.xMin - far || x > f.xMax + far || z < f.zMin - far || z > f.zMax + far) continue;
        this.spine.at(s0, st);
        const dz = z - st.z;
        const e = WaterPlan.streamAcross(f, s0 + dz * Math.sin(st.phi), dz * Math.cos(st.phi));
        if (!(e === e)) continue;
        const W = WaterPlan.streamWidth(f, s0 + dz * Math.sin(st.phi));
        const d = e < 0 ? -e : e > W ? e - W : 0;
        if (d < out.dist) {
          out.dist = d;
          out.kind = 2;
        }
      } else {
        // (a river's own reach in x is its water and 430 m more: every point within `far` of it lies inside)
        if (x < f.xMin || x > f.xMax) continue;
        const d = WaterPlan.riverShore(f, x, z);
        if (d < out.dist) {
          out.dist = d;
          out.kind = 2;
        }
      }
    }
  }

  /** Could any water reach (x, z)? Bounding boxes only: cheap, and false means certainly dry. */
  mayReach(x: number, z: number, s0: number): boolean {
    if (s0 < WATER_SLOT * 0.4) return false;
    const k0 = Math.floor(s0 / WATER_SLOT);
    for (let k = k0 - REACH_SLOTS; k <= k0 + REACH_SLOTS; k++) {
      const f = this.feature(k);
      if (!f || x < f.xMin || x > f.xMax) continue;
      if (f.kind === 'river' || (z >= f.zMin && z <= f.zMax)) return true;
    }
    return false;
  }

  /**
   * Does anything round within `r` m of (x, z) touch water or the ground water has shaped: the box a lake's
   * basin lies in, or a river's water and `shore` m of its banks? Exact for rivers (their centre line is
   * walked across the whole round), where `mayReach` answers for the whole strip of country a river runs
   * through. For what is to stand beside water and not in it (the anchored landforms of a world of
   * version 2); like everything here it needs only the road.
   * @param s0 arc length of the road point with the same x
   */
  touches(x: number, z: number, s0: number, r: number, shore: number): boolean {
    if (s0 < WATER_SLOT * 0.4) return false;
    const k0 = Math.floor(s0 / WATER_SLOT);
    for (let k = k0 - REACH_SLOTS; k <= k0 + REACH_SLOTS; k++) {
      const f = this.feature(k);
      if (!f || x + r < f.xMin || x - r > f.xMax) continue;
      if (f.kind === 'lake' || f.kind === 'stream') {
        if (z + r >= f.zMin && z - r <= f.zMax) return true;
        continue;
      }
      // the river's centre line every few metres of z across the round, and a little beyond for its width
      const reach = r + shore + f.w0 * 1.25;
      for (let zz = z - reach; zz <= z + reach; zz += 12) {
        const zr = zz - f.z0;
        if (zr >= f.zEnd || zr <= -f.zEnd) continue;
        WaterPlan.riverCentre(f, zr, rc);
        const dx = rc.x - x;
        const dz = zz - z;
        const need = r + shore + WaterPlan.riverHalfWidth(f, zr);
        if (dx * dx + dz * dz < need * need) return true;
      }
    }
    return false;
  }

  /** features whose slots lie within [sMin, sMax] of road (for building their meshes) */
  between(sMin: number, sMax: number, out: WaterFeature[]): WaterFeature[] {
    out.length = 0;
    const k0 = Math.max(1, Math.floor(sMin / WATER_SLOT));
    const k1 = Math.floor(sMax / WATER_SLOT);
    for (let k = k0; k <= k1; k++) {
      const f = this.feature(k);
      if (f) out.push(f);
    }
    return out;
  }
}
