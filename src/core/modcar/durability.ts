/**
 * Milestone 3 single-authority durability & mini-recycler engine (spec §3.3, §6.4, §6.5).
 *
 * Pure core module (Gate L0: zero three, DOM, or game imports):
 *   - Appliances (`nd_fridge`, `nd_coffee_machine`, `kit_hob`) enter unrepairable `broken: true` shutdown at 0
 *     (model and fridge contents remain, fridge cooling reverts to 1.0x via items.ts effectiveDecayOf).
 *   - Handheld tools & rods (`nd_grinder`, `nd_polisher`, `nd_metal_detector`, `nd_shovel`, 5 rods) shatter
 *     and disappear when durability reaches 0.
 *   - Wild finds spawn at tier-graded partial durability (`rollFoundDurability`); crafted items spawn at 1.0;
 *     legacy saves without `state.durability` default to 1.0.
 *   - Mobile mini-recycler (`nd_recycler`) returns strict floor 60% (`recyclerOutput`).
 */
import type { ItemInstance } from './items';

export type DurabilityMode = 'shatter' | 'shutdown';
export type DurabilityTier = 'high' | 'mid' | 'entry';

export interface DurabilitySpec {
  readonly id: string;
  readonly mode: DurabilityMode;
  readonly tier: DurabilityTier;
  /** full lifetime in natural units (seconds for timed appliances/tools, discrete counts for pots/digs/fish) */
  readonly maxUnits: number;
  readonly unitKind: 'sec' | 'pots' | 'digs' | 'fish';
  /** extra durability fraction lost on a hard vehicle crash (`nd_fridge`: 0.05) */
  readonly crashLoss?: number;
  /** low-heat wear multiplier (`kit_hob`: 0.6) */
  readonly lowHeatMult?: number;
}

/** Authoritative Milestone 3 lifetime table (§3.3B). */
export const DURABILITY_SPECS: Readonly<Record<string, DurabilitySpec>> = Object.freeze({
  // Unrepairable shutdown appliances
  nd_fridge: Object.freeze({ id: 'nd_fridge', mode: 'shutdown', tier: 'high', maxUnits: 14_400, unitKind: 'sec', crashLoss: 0.05 }),
  nd_coffee_machine: Object.freeze({ id: 'nd_coffee_machine', mode: 'shutdown', tier: 'mid', maxUnits: 18, unitKind: 'pots' }),
  kit_hob: Object.freeze({ id: 'kit_hob', mode: 'shutdown', tier: 'high', maxUnits: 5_400, unitKind: 'sec', lowHeatMult: 0.6 }),
  // Shattering handheld tools
  nd_grinder: Object.freeze({ id: 'nd_grinder', mode: 'shatter', tier: 'mid', maxUnits: 220, unitKind: 'sec' }),
  nd_polisher: Object.freeze({ id: 'nd_polisher', mode: 'shatter', tier: 'mid', maxUnits: 240, unitKind: 'sec' }),
  nd_metal_detector: Object.freeze({ id: 'nd_metal_detector', mode: 'shatter', tier: 'mid', maxUnits: 480, unitKind: 'sec' }),
  nd_shovel: Object.freeze({ id: 'nd_shovel', mode: 'shatter', tier: 'mid', maxUnits: 32, unitKind: 'digs' }),
  // Shattering fishing rods
  rod_willow: Object.freeze({ id: 'rod_willow', mode: 'shatter', tier: 'entry', maxUnits: 24, unitKind: 'fish' }),
  rod_swift: Object.freeze({ id: 'rod_swift', mode: 'shatter', tier: 'high', maxUnits: 38, unitKind: 'fish' }),
  rod_pro: Object.freeze({ id: 'rod_pro', mode: 'shatter', tier: 'high', maxUnits: 55, unitKind: 'fish' }),
  rod_heron: Object.freeze({ id: 'rod_heron', mode: 'shatter', tier: 'high', maxUnits: 65, unitKind: 'fish' }),
  rod_sea: Object.freeze({ id: 'rod_sea', mode: 'shatter', tier: 'high', maxUnits: 80, unitKind: 'fish' }),
});

export interface FoundDurabilityBand {
  readonly min: number;
  readonly max: number;
  readonly gamma: number;
}

/** Wild-found initial durability bands (§3.3A): D = min + (max - min) * u^gamma. */
export const FOUND_DURABILITY: Readonly<Record<DurabilityTier | 'firstDetector', FoundDurabilityBand>> = Object.freeze({
  high: Object.freeze({ min: 0.18, max: 0.32, gamma: 1.2 }),
  mid: Object.freeze({ min: 0.32, max: 0.52, gamma: 1.0 }),
  entry: Object.freeze({ min: 0.65, max: 0.85, gamma: 1.0 }),
  firstDetector: Object.freeze({ min: 0.55, max: 0.75, gamma: 1.0 }),
});

export function durabilitySpec(id: string): DurabilitySpec | null {
  return DURABILITY_SPECS[id] ?? null;
}

/** Roll initial durability for a wild-found item; returns undefined if the item has no durability spec. */
export function rollFoundDurability(id: string, rngNext: () => number, opts?: { firstDetector?: boolean }): number | undefined {
  const spec = DURABILITY_SPECS[id];
  if (!spec) return undefined;
  const band = id === 'nd_metal_detector' && opts?.firstDetector ? FOUND_DURABILITY.firstDetector : FOUND_DURABILITY[spec.tier];
  const rawU = rngNext();
  const u = Number.isFinite(rawU) ? Math.max(0, Math.min(1, rawU)) : 0.5;
  const val = band.min + (band.max - band.min) * Math.pow(u, band.gamma);
  return Math.max(band.min, Math.min(band.max, Math.round(val * 1000) / 1000));
}

/** Stamp rolled wild-found durability onto `inst` if its kind participates in the durability system. */
export function stampFoundDurability(inst: ItemInstance, rngNext: () => number, opts?: { firstDetector?: boolean }): boolean {
  const d = rollFoundDurability(inst.item, rngNext, opts);
  if (d === undefined) return false;
  (inst.state ??= {}).durability = d;
  return true;
}

/** Current durability fraction in [0, 1]; missing `state.durability` defaults to 1.0 for legacy saves and crafted items. */
export function durabilityOf(inst: ItemInstance): number {
  if (inst.state?.broken) return 0;
  const d = inst.state?.durability;
  if (typeof d !== 'number' || !Number.isFinite(d)) return 1;
  return Math.max(0, Math.min(1, d));
}

/** True when an appliance has shut down (`broken: true`) or any durable item has reached 0 durability. */
export function isBroken(inst: ItemInstance): boolean {
  if (inst.state?.broken) return true;
  const d = inst.state?.durability;
  return typeof d === 'number' && Number.isFinite(d) && d <= 0;
}

export interface DrainResult {
  readonly left: number;
  readonly depletedNow: boolean;
  readonly mode: DurabilityMode | 'none';
}

/**
 * Drain an item's durability by `fractionDelta * wearK` in place.
 * For `shutdown` appliances, hitting 0 sets `state.broken = true` and `depletedNow = true`.
 * For `shatter` handhelds, hitting 0 sets `state.durability = 0` and `depletedNow = true` (caller triggers shatter + removal).
 */
export function drainDurability(inst: ItemInstance, fractionDelta: number, wearK = 1): DrainResult {
  const spec = DURABILITY_SPECS[inst.item];
  if (!spec) return { left: durabilityOf(inst), depletedNow: false, mode: 'none' };
  if (isBroken(inst)) return { left: 0, depletedNow: false, mode: spec.mode };
  const step = Number.isFinite(fractionDelta) && Number.isFinite(wearK) ? Math.max(0, fractionDelta * wearK) : 0;
  const cur = durabilityOf(inst);
  if (step <= 0) return { left: cur, depletedNow: false, mode: spec.mode };
  const next = Math.max(0, cur - step);
  const st = (inst.state ??= {});
  st.durability = next <= 1e-7 ? 0 : next;
  const depletedNow = st.durability <= 0;
  if (depletedNow && spec.mode === 'shutdown') st.broken = true;
  return { left: st.durability, depletedNow, mode: spec.mode };
}

/** Fishing rod durability fraction lost on landing one fish (§3.3B: 1.0 * (1 + 0.35 * rarity) * overTier(1.8x) / maxUnits). */
export function rodCatchWearFraction(rodId: string, rarity: number, overTier: boolean): number {
  const spec = DURABILITY_SPECS[rodId];
  if (!spec || spec.unitKind !== 'fish') return 0;
  const r = Number.isFinite(rarity) ? Math.max(0, rarity) : 0;
  return ((1 + 0.35 * r) * (overTier ? 1.8 : 1)) / spec.maxUnits;
}

/**
 * Mobile mini-recycler (`nd_recycler`) strict floor-60% salvage conversion (§6.5):
 *   scrap      = s > 0 ? Math.max(1, Math.floor(s * 0.6)) : 0
 *   components = Math.floor(c * 0.6)
 * Guarantees `crate_chem` (s = 0) never creates scrap out of thin air and 1-component electronics yield 0 C.
 */
export function recyclerOutput(salvage: { scrap?: number; components?: number }): { scrap: number; components: number } {
  const s = typeof salvage.scrap === 'number' && Number.isFinite(salvage.scrap) && salvage.scrap > 0 ? Math.floor(salvage.scrap) : 0;
  const c = typeof salvage.components === 'number' && Number.isFinite(salvage.components) && salvage.components > 0 ? Math.floor(salvage.components) : 0;
  return {
    scrap: s > 0 ? Math.max(1, Math.floor(s * 0.6)) : 0,
    components: Math.floor(c * 0.6),
  };
}
