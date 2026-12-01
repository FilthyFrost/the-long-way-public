/**
 * Grinder & polisher rules (Milestone 3 §3.3, §6.4):
 * Both `nd_grinder` (220 s active runtime) and `nd_polisher` (240 s active runtime) run purely on
 * non-repairable durability (`core/modcar/durability.ts`) with ZERO batteries or reloading, shattering
 * permanently when durability hits 0.
 *
 * Its disc comes up to speed in 0.32 s and runs down in 1.5 s; its stroke is 0.28 m across and bites
 * hardest held still, down to 0.3× at 2.5 m/s and above. Pure: no three, no DOM.
 */
import { DURABILITY_SPECS, drainDurability, durabilityOf, isBroken, type DrainResult } from '../../modcar/durability';
import type { ItemInstance } from '../../modcar/items';

export const GRINDER = {
  /** full active runtime for nd_grinder (s) */
  grinderSec: DURABILITY_SPECS.nd_grinder.maxUnits,
  /** full active runtime for nd_polisher (s) */
  polisherSec: DURABILITY_SPECS.nd_polisher.maxUnits,
  /** legacy numeric scale kept for compile compatibility with nd-grinder/index.ts */
  max: DURABILITY_SPECS.nd_grinder.maxUnits,
  /** the disc's spin up and down (s) */
  upS: 0.32,
  downS: 1.5,
  /** its stroke's width (m) */
  width: 0.28,
  /** how hard it bites, held still and swept fast; the speed it is weakest from (m/s) */
  // (a sweep takes it all, docs/V3/plan/hands.md §五: whole up to a metre a second, a third of it waved at 2.5)
  bite: 1.0,
  biteFast: 0.3,
  fast: 2.5,
  /** up to this fast it bites whole (m/s) */
  steady: 1.0,
} as const;

/** full active runtime (s) for a grinder or polisher item id */
export function maxRunSecOf(itemId: string): number {
  return DURABILITY_SPECS[itemId]?.maxUnits ?? GRINDER.grinderSec;
}

/** current durability fraction in [0, 1] (missing state.durability defaults to 1.0 for crafted / legacy items) */
export function grinderDurability(g: ItemInstance): number {
  return durabilityOf(g);
}

/** true when the grinder/polisher has reached 0 durability */
export function grinderBroken(g: ItemInstance): boolean {
  return isBroken(g);
}

/** run for dt seconds (scaled by difficulty wearK): drains pure durability via durability.ts */
export function drainGrinder(g: ItemInstance, dt: number, wearK = 1): DrainResult {
  const sec = Math.max(0, Number.isFinite(dt) ? dt : 0);
  const maxSec = maxRunSecOf(g.item);
  return drainDurability(g, sec / maxSec, wearK);
}

/** remaining active runtime (s) at the given difficulty wearK */
export function runLeft(g: ItemInstance, wearK = 1): number {
  const k = Number.isFinite(wearK) && wearK > 0 ? wearK : 1;
  return (durabilityOf(g) * maxRunSecOf(g.item)) / k;
}

/** how hard its stroke bites at this speed over the surface (m/s) */
export function biteAt(speed: number): number {
  const t = Math.max(0, Math.min(1, (speed - GRINDER.steady) / (GRINDER.fast - GRINDER.steady)));
  return GRINDER.bite + (GRINDER.biteFast - GRINDER.bite) * t;
}

/** the disc's speed (0 … 1) a step on, running or not */
export function spinStep(spin: number, on: boolean, dt: number): number {
  return on ? Math.min(1, spin + dt / GRINDER.upS) : Math.max(0, spin - dt / GRINDER.downS);
}
