/**
 * A place's hero peak far off (V9, docs/V3/nodes/V9-heroes.md): a stratovolcano's "远处一座完美对称的雪顶火山" and a
 * horn's "金字塔一样的雪峰". The land's own cone of a stratovolcano is 1.4 to 2.4 km across its foot and must lie within
 * the three stretches of road about it (core/world/features.ts layout): it found a place in two of eight such places,
 * and where it did it stood off to one side. So the peak a place is named for stands of itself on the horizon, ahead:
 * along the way its road runs across the place, 9 to 14 km beyond its end and a little to one side, so that the whole
 * stretch is driven toward it. Too far to be reached and too far for the land under it to matter: its foot is sunk
 * well under the land there (game/scene/heroPeaks.ts draws it).
 *
 * "Too far to be reached" has to be made true: its foot is 6 to 11 km across and it is drawn until one is 6 km past
 * its place, so where the road ran on toward it, and down, its flank came up through the land and over the road (the
 * playtest of 2026-12-03: seed 474652, world 10, the van under a brown sheet at 34.9 km). So the road is asked: along
 * all of it from which the peak is drawn, its flank keeps HERO_CLEAR under the road — its foot drawn in as far as that
 * takes, and where that would make a needle of it the peak stands further off, and where nothing serves the place
 * has no hero peak.
 */
import type { SpineSample } from '../spine';
import type { TerrainPoint, World } from '../terrain';
import type { EarthPiece } from './road';

export interface HeroPeak {
  kind: 'volcano' | 'horn';
  x: number;
  z: number;
  /** its foot (sunk under the land) and its summit (world m), and its radius at the foot (m) */
  foot: number;
  top: number;
  r: number;
  /** how far down its snow reaches, as a share of its height from the summit (0 none … 1 all) */
  snow: number;
  /** does it breathe steam */
  steam: boolean;
  yaw: number;
  seed: number;
}

/** a hero peak is drawn from this far before its place to this far past its end (m of road): game/scene/heroPeaks.ts */
export const HERO_SHOWN_BEFORE = 12000;
export const HERO_SHOWN_AFTER = 6000;
/** its flank keeps this far under the road wherever the road runs while it is drawn (m) */
export const HERO_CLEAR = 80;
/** how far out of true its lathe is turned, at the most (its lopsidedness, its faces): the foot's reach over its radius */
const reachOf = (kind: HeroPeak['kind']): number => (kind === 'volcano' ? 1.1 : 1.05);
/** the power of its flank's curve (scene/heroPeaks.ts peakGeometry: r = R (1 − u)^e) */
const curveOf = (kind: HeroPeak['kind']): number => (kind === 'volcano' ? 1.75 : 1.12);
/** the least its foot's radius may be for its height before it is a needle and no mountain */
const leastFoot = (kind: HeroPeak['kind'], H: number): number => (kind === 'volcano' ? H * 1.7 : H * 0.95);

/**
 * How high a peak's flank stands at a distance d from its axis (world m) — the lathe of scene/heroPeaks.ts at its
 * furthest reach, without its gullies; −Infinity beyond its foot.
 */
export function heroFlankAt(pk: HeroPeak, d: number): number {
  const R = pk.r * reachOf(pk.kind);
  if (d >= R) return -Infinity;
  return pk.foot + (pk.top - pk.foot) * (1 - Math.pow(d / R, 1 / curveOf(pk.kind)));
}

/**
 * The widest a peak's foot may be (≤ its own) for its flank to keep HERO_CLEAR under the road along all the road
 * from which it is drawn.
 */
function clearFoot(world: World, p: EarthPiece, pk: HeroPeak, st: SpineSample): number {
  const H = pk.top - pk.foot;
  const k = reachOf(pk.kind);
  const e = curveOf(pk.kind);
  let r = pk.r;
  // (every 100 m, and 400 m past either end: the view takes a peak up and lets it go a step of 200 m late)
  for (let s = Math.max(0, p.start - HERO_SHOWN_BEFORE - 400); s <= p.end + HERO_SHOWN_AFTER + 400; s += 100) {
    world.spine.at(s, st);
    const d = Math.hypot(st.x - pk.x, st.z - pk.z);
    if (d >= r * k) continue;
    // (how high up the peak the road's level, less the clearance, is: 0 its foot, 1 its summit)
    const q = (st.y - HERO_CLEAR - pk.foot) / H;
    if (q >= 1) continue;
    // (the foot's reach R at which the flank is just that low there: d = R (1 − q)^e; under the foot's own level, short of the road)
    const reach = q <= 0 ? d * 0.98 : d / Math.pow(1 - q, e);
    if (reach / k < r) r = reach / k;
  }
  return r;
}

const hash = (a: number, b: number): number => {
  let h = Math.imul(a | 0, 0x9e3779b1) ^ Math.imul((b | 0) + 0x5bd1e995, 0x85ebca77);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
};

function kindOf(p: EarthPiece): HeroPeak['kind'] | null {
  if (p.kind !== 'scene' || !p.scene) return null;
  const lf = p.scene.place.look.landform.id;
  return lf === 'stratovolcano' ? 'volcano' : lf === 'horn_arete' ? 'horn' : null;
}

const cache = new WeakMap<World, Map<number, HeroPeak | null>>();

/** a place's hero peak (null where it has none), the same whoever asks */
export function heroPeakOf(world: World, p: EarthPiece, tp: TerrainPoint, st: SpineSample): HeroPeak | null {
  const kind = kindOf(p);
  if (!kind) return null;
  let m = cache.get(world);
  if (!m) cache.set(world, (m = new Map()));
  if (m.has(p.index)) return m.get(p.index)!;
  const q = (j: number): number => hash((world.seed | 0) ^ Math.imul(p.index + 13, 0x2545f491), j);
  world.spine.at(p.start, st);
  const ax = st.x;
  const az = st.z;
  world.spine.at(p.end, st);
  let dx = st.x - ax;
  let dz = st.z - az;
  const L = Math.hypot(dx, dz) || 1;
  dx /= L;
  dz /= L;
  // (far enough to stand some ten degrees over the horizon from the place, as a great volcano does over its plain)
  // (a horn nearer and taller for its narrow foot: it must stand over the ridges in front of it)
  const D0 = kind === 'horn' ? 7000 + 3000 * q(1) : 10000 + 4000 * q(1);
  const lat = (q(2) < 0.5 ? -1 : 1) * (800 + 1700 * q(3));
  // (the end of its place, kept: the road is asked below, and the sample is the road's from then on)
  const ex = st.x;
  const ez = st.z;
  const sc = p.scene!.place;
  // (and always over the place's own ranges by half again: it stands out of them, not among them)
  const R = Math.max(200, sc.macro.relief);
  const H = kind === 'volcano' ? Math.max(2400 + 900 * q(4), R * 1.5) : Math.max(2200 + 1000 * q(4), R * 1.6);
  // (snow: by how cold its summit is — the place's warmth at sea level, cooled 6.5° a kilometre)
  const top = sc.macro.base + H;
  const summitT = sc.macro.tSea - 0.0065 * top;
  const snow = Math.min(0.75, Math.max(0, (2 - summitT) / 26));
  // (where it stands as it always did; and where its flank would come over the road, further off by three kilometres
  // at a time: the road is asked each time)
  for (let further = 0; further <= 12000; further += 3000) {
    const D = D0 + further;
    const x = ex + dx * D - dz * lat;
    const z = ez + dz * D + dx * lat;
    world.shape(x, z, tp);
    const ground = Math.min(tp.h, sc.macro.base);
    // (its summit over the place's base by H; its foot well under the land there)
    const foot = ground - 500;
    const peak: HeroPeak = {
      kind,
      x,
      z,
      foot,
      top,
      r: kind === 'volcano' ? H * (2.6 + 0.8 * q(5)) : H * (1.3 + 0.4 * q(5)),
      // (its cap at least a fifth of it, at most half: below the snow its dark rock and its gullies)
      snow: kind === 'horn' ? Math.min(0.6, Math.max(0.3, snow)) : Math.min(0.5, Math.max(0.2, snow)),
      steam: kind === 'volcano' && q(6) < 0.35,
      yaw: q(7) * Math.PI * 2,
      seed: q(8),
    };
    // (its foot drawn in as far as the road asks; a needle is no mountain: then it stands further off)
    const r = clearFoot(world, p, peak, st);
    if (r < leastFoot(kind, top - foot)) continue;
    peak.r = r;
    m.set(p.index, peak);
    return peak;
  }
  // (nowhere the road leaves it room: the place has its own mountains and no hero over them)
  m.set(p.index, null);
  return null;
}

/** does a place have a hero peak */
export function hasHeroPeak(p: EarthPiece): boolean {
  return kindOf(p) !== null;
}
