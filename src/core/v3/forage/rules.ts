/**
 * The rules of a pick (docs/V3/nodes/W3-forage.md): whether a forage point shows now, how much a pick gives
 * and of what quality, what it is worth in proficiency, when a picked plant bears again, and the tide. Pure
 * functions of what they are handed; the dice are hashes of the point's own key, so the same point gives the
 * same pick on the same day whatever else has happened.
 */
import { hash2 } from '../../math/rng';
import type { Rarity } from '../contracts/base';
import { LOW_TIDE, RAIN_SHOW_H, type ForageCond, type ForageKind } from './types';

/** game seconds in a day and in one tide (two tides a day, a little over twelve hours each, so the tide's hour drifts through the days) */
const DAY_S = 86400;
export const TIDE_S = 12.4 * 3600;

/** the tide at a world time, −1 (lowest) … 1 (highest): a pure function of the world clock's seconds */
export function tideAt(worldSeconds: number): number {
  const p = worldSeconds / TIDE_S;
  const f = p - Math.floor(p);
  // a smooth wave without the engine's trigonometry: a parabola up and one down
  const x = f < 0.5 ? f * 4 - 1 : 3 - f * 4;
  return x * (1.5 - 0.5 * x * x);
}

/** is the hour within a span that may wrap past midnight? */
function inHours(hour: number, from: number, to: number): boolean {
  return from <= to ? hour >= from && hour < to : hour >= from || hour < to;
}

/** does a point of this kind show under these conditions? (`hidden`: it is one of the after-rain half) */
export function forageShows(kind: ForageKind, hidden: boolean, cond: ForageCond): boolean {
  const w = kind.when;
  if (!w) return true;
  if (w.hours && !inHours(cond.hour, w.hours[0], w.hours[1])) return false;
  if (w.lowTide && cond.tide > LOW_TIDE) return false;
  if (w.afterRain && hidden && cond.sinceRainH > RAIN_SHOW_H) return false;
  return true;
}

/** Sentinel regrow span (days) for D1 permanently depleted wild plants — safe inside Int32Array saves without overflowing */
export const PERMANENT_DEPLETE_DAYS = 1_000_000;

/**
 * D1: depleted wild plants NEVER regenerate once picked bare.
 * Retained for backward-compatible signature with existing callers/tests.
 */
export function regrown(_kind: ForageKind, _pickedDay: number, _today: number): boolean {
  return false;
}

/**
 * Deterministic WYSIWYG initial fruit/item count borne by a wild plant (D1):
 * anchored to `kind.yield` ([lo, hi]) and scaled by plant `size` (flora.ts default 0.75..1.20)
 * plus an unbiased deterministic key hash — deliberately avoiding `vary`, which is already
 * truncated to `[0, bears.share)` by `bearsAt()` and would otherwise starve upper counts (`hi`).
 */
export function fruitCountAt(kind: ForageKind, key: number, _vary: number, size = 1, seed = 0): number {
  const lo = Math.max(1, kind.yield[0]);
  const hi = Math.max(lo, kind.yield[1]);
  if (lo === hi) return lo;
  const keyLo = key | 0;
  const keyHi = Math.floor(key / 4294967296) | 0;
  const h = hash2(keyLo, keyHi, (seed | 0) ^ 0x51a7);
  const u = ((h >>> 0) & 0xffff) / 65536;
  const s = Number.isFinite(size) ? size : 1;
  const sizeT = Math.max(0, Math.min(1, (s - 0.75) / 0.45));
  const mix = Math.min(0.999999, 0.5 * sizeT + 0.5 * u);
  return lo + Math.floor((hi - lo + 1) * mix);
}

/** what the picker brings: the tools in the hotbar, the forage skill's level (1 … 20), its perks, and lucky buff chance */
export interface PickBonus {
  readonly knife: boolean;
  readonly trowel: boolean;
  readonly sickle: boolean;
  readonly level: number;
  /** D1: `forage_double` ("手熟") speeds up picking and grants a chance of +1★ quality (never spawns phantom extra fruits) */
  readonly double: boolean;
  /** `forage_star` ("老行家") grants an additional chance of +1★ quality */
  readonly star: boolean;
  /** extra +1★ quality chance granted by the Lucky meal buff (0 … 0.6) */
  readonly luckyChance?: number;
}

export const NO_BONUS: PickBonus = { knife: false, trowel: false, sickle: false, level: 1, double: false, star: false, luckyChance: 0 };

/** what a pick is worth in proficiency, by rarity */
export const PICK_XP: Readonly<Record<Rarity, number>> = { common: 1, uncommon: 3, rare: 8, legendary: 20 };
/** the first pick ever of a kind is worth this many times as much */
export const FIRST_PICK_XP = 5;

/**
 * `forage_double` ("手熟") quality-upgrade chance under D1: a quarter at level 10, growing by 1% per level.
 * (No longer spawns phantom extra fruits beyond visible count.)
 */
export function doubleChance(level: number): number {
  const lv = Number.isFinite(level) ? level : 10;
  return 0.25 + 0.01 * Math.max(0, lv - 10);
}

/** D1 picking speed multiplier granted by `forage_double` ("手熟"): 1.35× faster picking, 1.0× otherwise. */
export function pickSpeedFactor(b: PickBonus): number {
  return b.double ? 1.35 : 1;
}

/** Combined chance (0..0.85) of +1★ quality on a single-fruit pick from `forage_double`, `forage_star`, and Lucky buff. */
export function bonusStarChance(b: PickBonus): number {
  const lucky = b.luckyChance !== undefined && Number.isFinite(b.luckyChance) ? Math.max(0, b.luckyChance) : 0;
  const raw = (b.star ? 0.2 : 0) + (b.double ? doubleChance(b.level) : 0) + lucky;
  return raw > 0 ? Math.min(0.85, raw) : 0;
}

export interface PickResult {
  /** portions: strictly 1 fruit/item per pick under D1 WYSIWYG harvesting */
  n: number;
  /** quality in stars: 3 bare-hand base, up to 4 with `forage_double` / `forage_star` / Lucky buff */
  q: number;
  xp: number;
}

/**
 * What a single pick gives (D1): ALWAYS 1 fruit/item matching visible fruit count (no phantom doubles),
 * with deterministic quality hash per `(key, pickIndex, day, seed)`. `forage_double` ("手熟") speeds up
 * picking (`pickSpeedFactor`) and grants a chance of +1★ quality (`bonusStarChance`).
 */
export function pickResult(
  kind: ForageKind,
  seed: number,
  key: number,
  day: number,
  _vary: number,
  b: PickBonus,
  out: PickResult,
  pickIndex = 0,
): PickResult {
  const keyLo = key | 0;
  const keyHi = Math.floor(key / 4294967296) | 0;
  const keyMix = (keyLo ^ Math.imul(keyHi, 0x85ebca6b)) | 0;
  const h = hash2(keyMix, ((day | 0) ^ Math.imul(pickIndex | 0, 0x9e3779b1)) | 0, (seed | 0) ^ 0x0f0a);
  const u3 = ((h >>> 24) & 0xff) / 256;
  let q = 3;
  const starChance = bonusStarChance(b);
  if (starChance > 0 && u3 < starChance) q += 1;
  out.n = 1;
  out.q = q > 4 ? 4 : q;
  out.xp = PICK_XP[kind.rarity];
  return out;
}

/** how many game seconds until the tide is next below LOW_TIDE (0: it is now), for the hint on a shore plant's card */
export function nextLowTide(worldSeconds: number): number {
  if (tideAt(worldSeconds) <= LOW_TIDE) return 0;
  for (let t = 600; t <= TIDE_S; t += 600) if (tideAt(worldSeconds + t) <= LOW_TIDE) return t;
  return TIDE_S;
}

export { DAY_S };
