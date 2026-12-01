/**
 * What one is short of, and what the next places do about it (docs/V3/plan/finish.md §二 4: 看需要 — 不让缺的人更缺，
 * 也不让富的人更富). When a place is laid out the game looks at what one has of each of the things one lives on —
 * food, water, petrol, tyre kits, medicine — against what one uses: with less than twenty minutes' worth, more of
 * the place's own of it is still there and the plan's supply of it comes a little thicker; with more than two hours'
 * worth, less and thinner. Never by more than a factor of 0.7 to 1.4: not to be noticed.
 *
 * And when one is all but out — the tank under fifteen in a hundred with no can aboard, nothing to eat, nothing to
 * drink — the next place has it for certain (rescue): the road never strands one.
 *
 * Pure data and maths.
 */
import { hash2 } from '../math/rng';
import { hasItem, itemDef, type DrinkLiquid } from './items';
import type { Found } from './loot';
import type { PlannedFind } from './schedule';
import type { FuelType } from './types';

export type Need = 'food' | 'water' | 'petrol' | 'tyres' | 'meds' | 'engines';
export const NEEDS: readonly Need[] = ['food', 'water', 'petrol', 'tyres', 'meds', 'engines'];

type CoreNeed = 'food' | 'water' | 'petrol' | 'tyres' | 'meds';
/** what one has: food and thirst points (100 a full bar), litres of fuel (the tank's and the cans'), tyre kits, medicines, engine readiness/kits */
export type Stocks = Record<CoreNeed, number> & { engines?: number };
/** full 6-dimension stocks/factors record */
export type FullStocks = Record<Need, number>;

/**
 * Twenty minutes' worth and plenty thresholds of each (Milestone 3 §3.2):
 * food, water, petrol (tank + matching cans), tyre kits, medicines, and engine readiness/kits (6th dimension).
 */
export const NEED_LOW: FullStocks = { food: 26, water: 34, petrol: 5.4, tyres: 0.5, meds: 0.5, engines: 0.5 };
export const NEED_HIGH: FullStocks = { food: 240, water: 280, petrol: 55, tyres: 6, meds: 5, engines: 2 };

/** default supply bounds (legacy callers without per-difficulty [lo, hi]) */
export const SUPPLY_MOST = 1.4;
export const SUPPLY_LEAST = 0.7;

/**
 * How the supply of a thing is scaled by how much of it one has (Milestone 3 §3.2):
 * linearly interpolates directly between [hi, lo] — `hi` at `<= low`, `1.0` at geometric mean `sqrt(low * high)`, `lo` at `>= high`.
 */
export function supplyFactor(need: Need, stock: number, lo = SUPPLY_LEAST, hi = SUPPLY_MOST): number {
  const low = NEED_LOW[need];
  const high = NEED_HIGH[need];
  if (!(stock > low)) return hi;
  if (stock >= high) return lo;
  const mid = Math.sqrt(Math.max(low, 1e-6) * high);
  if (stock <= mid) return hi - ((hi - 1) * (stock - low)) / (mid - low);
  return 1 - ((1 - lo) * (stock - mid)) / (high - mid);
}

/** every need's factor for what one has (per-difficulty [lo, hi] bounds in v8/v9) */
export function supplyFactors(stocks: Stocks, bounds?: { lo?: number; hi?: number }): FullStocks {
  const lo = bounds?.lo ?? SUPPLY_LEAST;
  const hi = bounds?.hi ?? SUPPLY_MOST;
  const engMid = Math.sqrt(NEED_LOW.engines * NEED_HIGH.engines);
  return {
    food: supplyFactor('food', stocks.food, lo, hi),
    water: supplyFactor('water', stocks.water, lo, hi),
    petrol: supplyFactor('petrol', stocks.petrol, lo, hi),
    tyres: supplyFactor('tyres', stocks.tyres, lo, hi),
    meds: supplyFactor('meds', stocks.meds, lo, hi),
    engines: supplyFactor('engines', stocks.engines ?? engMid, lo, hi),
  };
}

/** no need looked at: every factor 1 (a world made before version 7, the tests' stand-ins) */
export const EVEN: FullStocks = { food: 1, water: 1, petrol: 1, tyres: 1, meds: 1, engines: 1 };

/** the tyre and engine repair kits */
const TYRE_KIT = 'nd_tire_kit';
const ENGINE_KIT = 'nd_engine_kit';

/** hydration & calorie value per litre of a drink liquid (matching vitals.ts drink() rates) */
export function drinkStock(liquid: DrinkLiquid, litres: number): { water: number; food: number } {
  if (!(litres > 0)) return { water: 0, food: 0 };
  switch (liquid) {
    case 'water':
      return { water: litres * 100, food: 0 };
    case 'soda':
      return { water: litres * 110, food: litres * 18 };
    case 'cola':
      return { water: litres * 91, food: litres * 30 };
    case 'energy':
      return { water: litres * 27, food: litres * 9 };
    case 'coffee':
      return { water: litres * 60, food: litres * 5 };
    case 'milk':
      return { water: litres * 85, food: litres * 35 };
    case 'beer':
      return { water: litres * 36, food: litres * 22 };
    case 'spirit':
    case 'alcohol':
      return { water: 0, food: 0 };
  }
}

/** which need a found thing answers (null: none — a part, junk, a tool) */
export function needOf(f: Found, fuelType: FuelType = 'petrol'): Need | null {
  const matchFuel = fuelType === 'diesel' ? 'diesel' : 'petrol';
  if ('tool' in f) {
    if (f.tool.kind === 'jerrycan' && !f.tool.water) return (f.tool.fuel ?? 'petrol') === matchFuel ? 'petrol' : null;
    if (f.tool.kind === 'jerrycan' && f.tool.water) return 'water';
    if (f.tool.kind === 'bottle' && !f.tool.coolant) return 'water';
    return null;
  }
  if (!('item' in f) || !hasItem(f.item)) return null;
  if (f.item === TYRE_KIT) return 'tyres';
  if (f.item === ENGINE_KIT) return 'engines';
  if (f.item === 'nd_water_can' || f.item === 'nd_bucket') return 'water';
  const d = itemDef(f.item);
  if (d.cat === 'med') return 'meds';
  if ((d.eat && d.eat.food > 0) || d.tags?.includes('ingredient')) return 'food';
  if (d.drink && !d.drink.empty && d.drink.liquid !== 'beer' && d.drink.liquid !== 'spirit' && d.drink.liquid !== 'alcohol') return 'water';
  return null;
}

/** what a found thing adds to one's stocks (the same measures as Stocks; an ingredient as it is worth cooked: `cooked` times its portion) */
export function stockOf(f: Found, portion: (item: string) => number = () => 0, cooked = 1.6, fuelType: FuelType = 'petrol'): Partial<Stocks> {
  const matchFuel = fuelType === 'diesel' ? 'diesel' : 'petrol';
  if ('tool' in f) {
    if (f.tool.kind === 'jerrycan' && !f.tool.water) return (f.tool.fuel ?? 'petrol') === matchFuel ? { petrol: f.tool.litres ?? 0 } : {};
    if (f.tool.kind === 'jerrycan' && f.tool.water) return { water: (f.tool.litres ?? 0) * 100 };
    if (f.tool.kind === 'bottle' && !f.tool.coolant) return { water: (f.tool.litres ?? 0) * 100 };
    return {};
  }
  if (!('item' in f) || !hasItem(f.item)) return {};
  const d = itemDef(f.item);
  const n = f.n ?? 1;
  if (f.item === TYRE_KIT) return { tyres: n };
  if (f.item === ENGINE_KIT) return { engines: n };
  if (d.cat === 'med') return { meds: n };
  const out: Partial<Stocks> = {};
  if (d.tags?.includes('ingredient')) out.food = Math.max(d.eat?.food ?? 0, portion(f.item)) * cooked * n;
  else if (d.eat && d.eat.food > 0) out.food = d.eat.food * n;
  let wet = (d.eat?.water ?? 0) * n;
  if (d.drink) {
    const l = f.litres !== undefined ? f.litres : d.drink.empty ? 0 : d.drink.litres;
    const liq = f.state?.liquid ?? d.drink.liquid;
    if (l > 0) {
      const ds = drinkStock(liq, l * n);
      wet += ds.water;
      if (ds.food > 0 && !d.tags?.includes('ingredient')) out.food = (out.food ?? 0) + ds.food;
    }
  }
  if (wet > 0) out.water = wet;
  return out;
}

/** which need a supply of the plan answers, by its entry (schedule.ts: the supplies' ids) */
const ENTRY_NEED: Readonly<Record<string, Need>> = { food: 'food', water: 'water', fuel: 'petrol', tyre_kit: 'tyres', engine_kit: 'engines', painkillers: 'meds', bandage: 'meds', stomach: 'meds' };
export function needOfEntry(entry: string): Need | null {
  return ENTRY_NEED[entry] ?? null;
}

/**
 * How many of a planned supply a place has, by how much of what it answers one has (its factor): one as the plan has
 * it; none in so many cases in a hundred as the factor is under 1, two in so many as it is
 * over. The same for the same place and find (`seed`).
 */
export function supplyCount(f: Pick<PlannedFind, 'entry'>, factors: Stocks, seed: number): 0 | 1 | 2 {
  const need = needOfEntry(f.entry);
  if (!need) return 1;
  const k = factors[need] ?? 1;
  const u = (hash2(seed | 0, 0x5eed7, need.length * 31 + need.charCodeAt(0)) >>> 0) / 4294967296;
  if (k < 1) return u < 1 - k ? 0 : 1;
  return u < k - 1 ? 2 : 1;
}

/** the tank's share under which, with no can of petrol aboard, the next place has one for certain; and what re-arms it */
export const RESCUE_TANK = 0.15;
export const RESCUE_TANK_OVER = 0.3;
/** food and thirst points in the pack under which the next place has something for certain (ten minutes' worth), and what re-arms it */
export const RESCUE_FOOD = 13;
export const RESCUE_WATER = 17;
export const RESCUE_OVER = 3;
/** Milestone 3 §3.2 hard weaning boundary (km): v9 roadside rescues cease strictly past 50 km */
export const RESCUE_MAX_KM = 50;

/** what one is all but out of: each need's own switch, on while it is asked for (so that it is asked for once) */
export interface RescueState {
  petrol?: true;
  food?: true;
  water?: true;
  /** v8/v9: road distance (m) of the last triggered rescue for per-difficulty cooldown enforcement */
  lastS?: number;
}

export interface RescueOpts {
  /** World v8 rules: per-difficulty cooldown km, capped single-rescue payout, fuel-type matching */
  v8?: boolean;
  /** World v9 rules (Milestone 3 §3.2): hard weaning past RESCUE_MAX_KM (50 km), 10 L matching fuel / 0.5 L water / 1 tin beans */
  v9?: boolean;
  /** minimum km between rescue triggers (Infinity disables rescue) */
  cooldownKm?: number;
  /** current vehicle engine fuel type ('diesel' spawns diesel jerrycan; petrol/mix2t spawns petrol) */
  fuelType?: FuelType;
}

/**
 * The rescue (docs/V3/plan/finish.md §五: 永远不困死, §二 4; Milestone 3 §3.2): what the next place is to have for certain, as one stands
 * now — a can of fuel when the tank is under RESCUE_TANK of what it holds and no matching can is aboard,
 * a tin when there is next to nothing to eat in the pack, water when next to nothing to drink. Each
 * asked for once, and again only after one has been well clear of the want (`st` keeps which are out). The finds are
 * due at once: the first place from `s` (m) that takes them. In v9, rescue weans strictly off past 50 km (`RESCUE_MAX_KM`).
 */
export function rescueFinds(st: RescueState, s: number, now: { tankFrac: number; cansL: number; food: number; water: number }, opts?: RescueOpts): PlannedFind[] {
  const v9 = !!opts?.v9;
  const v8 = !!opts?.v8 || v9;
  const cdKm = opts?.cooldownKm ?? (v9 ? 20 : v8 ? 25 : 0);
  const fuel: FuelType = opts?.fuelType === 'diesel' ? 'diesel' : 'petrol';
  // Always update re-arm latches even if rescue is cooling down, disabled, or past the v9 weaning cutoff
  if (now.tankFrac >= RESCUE_TANK_OVER || now.cansL >= 5) delete st.petrol;
  if (now.food >= RESCUE_FOOD * RESCUE_OVER) delete st.food;
  if (now.water >= RESCUE_WATER * RESCUE_OVER) delete st.water;

  if (v9 && s > RESCUE_MAX_KM * 1000) return [];
  if (v8 && !Number.isFinite(cdKm)) return [];
  if (v8 && st.lastS !== undefined && s - st.lastS < cdKm * 1000) return [];

  const out: PlannedFind[] = [];
  if (now.tankFrac < RESCUE_TANK && now.cansL < 1) {
    if (!st.petrol) {
      st.petrol = true;
      out.push({ entry: 'need:fuel', thing: { tool: 'jerrycan', fuel, litres: v9 ? 10 : 12 }, s: s + 30, novelty: false });
    }
  }
  if (now.food < RESCUE_FOOD) {
    if (!st.food) {
      st.food = true;
      if (v8) {
        out.push({ entry: 'need:food', thing: { item: 'nd_baked_beans' }, s: s + 30, novelty: false });
      } else {
        out.push({ entry: 'need:food', thing: { item: 'nd_baked_beans' }, s: s + 30, novelty: false }, { entry: 'need:food', thing: { item: 'nd_baked_beans' }, s: s + 30, novelty: false });
      }
    }
  }
  if (now.water < RESCUE_WATER) {
    if (!st.water) {
      st.water = true;
      out.push({ entry: 'need:water', thing: v9 ? { item: 'drink_water', litres: 0.5 } : v8 ? { item: 'drink_water', litres: 0.45 } : { item: 'drink_water' }, s: s + 30, novelty: false });
    }
  }
  if (v8 && out.length > 0) st.lastS = s;
  return out;
}
