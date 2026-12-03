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
import { CANONICAL_FUEL, type FuelType } from './types';

export type Need = 'food' | 'water' | 'petrol' | 'oil' | 'coolant' | 'tyres' | 'meds' | 'engines';
export const NEEDS: readonly Need[] = ['food', 'water', 'petrol', 'oil', 'coolant', 'tyres', 'meds', 'engines'];

type CoreNeed = 'food' | 'water' | 'petrol' | 'tyres' | 'meds';
/** what one has: food and thirst points (100 a full bar), petrol/oil/coolant (L), tyre kits, medicines, engine readiness/kits */
export type Stocks = Record<CoreNeed, number> & { engines?: number; oil?: number; coolant?: number };
/** full 8-dimension stocks/factors record */
export type FullStocks = Record<Need, number>;

/**
 * Low-stock boost and plenty-stock throttle thresholds across all 8 director dimensions (World v10 §4.2):
 * food, water, petrol (tank + cans), oil (sump + oilcans L), coolant (radiator + coolant bottles L),
 * tyre kits, medicines, and engine readiness/kits.
 */
export const NEED_LOW: FullStocks = { food: 26, water: 34, petrol: 5.4, oil: 1.0, coolant: 1.5, tyres: 0.5, meds: 0.5, engines: 0.5 };
export const NEED_HIGH: FullStocks = { food: 240, water: 280, petrol: 55, oil: 8.0, coolant: 10.0, tyres: 6, meds: 5, engines: 2 };

/** default supply bounds (legacy callers without per-difficulty [lo, hi]) */
export const SUPPLY_MOST = 1.4;
export const SUPPLY_LEAST = 0.7;

/**
 * How the supply of a thing is scaled by how much of it one has:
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

/** every need's factor for what one has (8 dimensions; omitted optional dims default to neutral 1.0 midpoint) */
export function supplyFactors(stocks: Stocks, bounds?: { lo?: number; hi?: number }): FullStocks {
  const lo = bounds?.lo ?? SUPPLY_LEAST;
  const hi = bounds?.hi ?? SUPPLY_MOST;
  const oilMid = Math.sqrt(NEED_LOW.oil * NEED_HIGH.oil);
  const coolantMid = Math.sqrt(NEED_LOW.coolant * NEED_HIGH.coolant);
  const engMid = Math.sqrt(NEED_LOW.engines * NEED_HIGH.engines);
  return {
    food: supplyFactor('food', stocks.food, lo, hi),
    water: supplyFactor('water', stocks.water, lo, hi),
    petrol: supplyFactor('petrol', stocks.petrol, lo, hi),
    oil: supplyFactor('oil', stocks.oil ?? oilMid, lo, hi),
    coolant: supplyFactor('coolant', stocks.coolant ?? coolantMid, lo, hi),
    tyres: supplyFactor('tyres', stocks.tyres, lo, hi),
    meds: supplyFactor('meds', stocks.meds, lo, hi),
    engines: supplyFactor('engines', stocks.engines ?? engMid, lo, hi),
  };
}

/** no need looked at: every factor 1 (a world made before version 7, the tests' stand-ins) */
export const EVEN: FullStocks = { food: 1, water: 1, petrol: 1, oil: 1, coolant: 1, tyres: 1, meds: 1, engines: 1 };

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

/** which need a found thing answers (null: none — a part, junk, a tool). All fuel cans unify onto 'petrol' in v10. */
export function needOf(f: Found, _fuelType: FuelType = CANONICAL_FUEL): Need | null {
  if ('tool' in f) {
    const hasCoolant = !!f.tool.coolant || (f.tool.coolantRatio ?? 0) > 1e-4;
    if (f.tool.kind === 'jerrycan' && !f.tool.water) return 'petrol';
    if (f.tool.kind === 'jerrycan' && f.tool.water) return hasCoolant ? 'coolant' : 'water';
    if (f.tool.kind === 'bottle') return hasCoolant ? 'coolant' : 'water';
    if (f.tool.kind === 'oilcan') return 'oil';
    return null;
  }
  if (!('item' in f) || !hasItem(f.item)) return null;
  if (f.item === TYRE_KIT) return 'tyres';
  if (f.item === ENGINE_KIT) return 'engines';
  if ((f.state?.coolantRatio ?? 0) > 1e-4) return 'coolant';
  if (f.item === 'nd_water_can' || f.item === 'nd_bucket') return 'water';
  const d = itemDef(f.item);
  if (d.cat === 'med') return 'meds';
  if ((d.eat && d.eat.food > 0) || d.tags?.includes('ingredient')) return 'food';
  if (d.drink && !d.drink.empty && d.drink.liquid !== 'beer' && d.drink.liquid !== 'spirit' && d.drink.liquid !== 'alcohol') return 'water';
  return null;
}

/** what a found thing adds to one's stocks (the same measures as Stocks; an ingredient as it is worth cooked: `cooked` times its portion) */
export function stockOf(f: Found, portion: (item: string) => number = () => 0, cooked = 1.6, _fuelType: FuelType = CANONICAL_FUEL): Partial<Stocks> {
  if ('tool' in f) {
    const hasCoolant = !!f.tool.coolant || (f.tool.coolantRatio ?? 0) > 1e-4;
    if (f.tool.kind === 'jerrycan' && !f.tool.water) return { petrol: f.tool.litres ?? 0 };
    if (f.tool.kind === 'jerrycan' && f.tool.water) return hasCoolant ? { coolant: f.tool.litres ?? 0 } : { water: (f.tool.litres ?? 0) * 100 };
    if (f.tool.kind === 'bottle') return hasCoolant ? { coolant: f.tool.litres ?? 0 } : { water: (f.tool.litres ?? 0) * 100 };
    if (f.tool.kind === 'oilcan') return { oil: f.tool.litres ?? 0 };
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
      if ((f.state?.coolantRatio ?? 0) > 1e-4) {
        out.coolant = (out.coolant ?? 0) + l * n;
      } else {
        const ds = drinkStock(liq, l * n);
        wet += ds.water;
        if (ds.food > 0 && !d.tags?.includes('ingredient')) out.food = (out.food ?? 0) + ds.food;
      }
    }
  }
  if (wet > 0) out.water = wet;
  return out;
}

/** which need a supply of the plan answers, by its entry (schedule.ts: the supplies' ids) */
const ENTRY_NEED: Readonly<Record<string, Need>> = {
  food: 'food',
  water: 'water',
  fuel: 'petrol',
  oil: 'oil',
  coolant: 'coolant',
  tyre_kit: 'tyres',
  engine_kit: 'engines',
  painkillers: 'meds',
  bandage: 'meds',
  stomach: 'meds',
};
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
export const RESCUE_TANK_V10 = 0.12;
export const RESCUE_TANK_OVER = 0.3;
/** food and thirst points in the pack under which the next place has something for certain, and what re-arms it */
export const RESCUE_FOOD = 13;
export const RESCUE_FOOD_V10 = 10;
export const RESCUE_WATER = 17;
export const RESCUE_WATER_V10 = 12;
/** engine oil sump share under which, with no spare oilcan aboard, the next place provides 1 L oil */
export const RESCUE_OIL = 0.1;
export const RESCUE_OIL_OVER = 0.3;
export const RESCUE_OVER = 3;
/** Rescue weaning distance cutoff removed in World v10 (roadside emergency pity remains active across endless distances). */
export const RESCUE_MAX_KM = Infinity;

/** what one is all but out of: each need's own switch, on while it is asked for (so that it is asked for once) */
export interface RescueState {
  petrol?: true;
  food?: true;
  water?: true;
  oil?: true;
  /** v8/v9/v10: road distance (m) of the last triggered rescue for per-difficulty cooldown enforcement */
  lastS?: number;
}

export interface RescueOpts {
  /** World v8 rules: per-difficulty cooldown km, capped single-rescue payout */
  v8?: boolean;
  /** World v9 rules: 10 L petrol / 0.5 L water / 1 tin beans */
  v9?: boolean;
  /** World v10 compact-pacing rules: 12 km cooldown, no 50 km cutoff, 4 L petrol (<12%), 1 tin (<10), 0.5 L water (<12), 1 L oil (<10%) */
  v10?: boolean;
  /** minimum km between rescue triggers (Infinity disables rescue) */
  cooldownKm?: number;
  /** deprecated legacy fuel type parameter (v10 unifies all fuel onto 'petrol') */
  fuelType?: FuelType;
}

/**
 * The rescue (docs/V3/plan/finish.md §五: 永远不困死; v10 §4.2): what the next place is to have for certain, as one stands
 * now — a can of petrol when the tank is under threshold with no can aboard, a tin when next to nothing to eat,
 * water when next to nothing to drink, and 1 L motor oil when sump oil is under 10% with no spare oilcan.
 * Each asked for once, and again only after one has been well clear of the want (`st` keeps which are out).
 * The 50 km hard weaning cutoff is removed: emergency rescue remains active across the full endless journey.
 */
export function rescueFinds(
  st: RescueState,
  s: number,
  now: { tankFrac: number; cansL: number; food: number; water: number; oilFrac?: number; oilCansL?: number },
  opts?: RescueOpts,
): PlannedFind[] {
  const v10 = !!opts?.v10;
  const v9 = !!opts?.v9;
  const v8 = !!opts?.v8 || v9 || v10;
  const cdKm = opts?.cooldownKm ?? (v10 ? 12 : v9 ? 12 : v8 ? 25 : 0);
  const tankThr = v10 ? RESCUE_TANK_V10 : RESCUE_TANK;
  const foodThr = v10 ? RESCUE_FOOD_V10 : RESCUE_FOOD;
  const waterThr = v10 ? RESCUE_WATER_V10 : RESCUE_WATER;
  const canOver = v10 ? 3.5 : 5;
  const oilCanOver = v10 ? 0.8 : 1;
  // Always update re-arm latches even if rescue is cooling down or disabled
  if (now.tankFrac >= RESCUE_TANK_OVER || now.cansL >= canOver) delete st.petrol;
  if (now.food >= foodThr * RESCUE_OVER) delete st.food;
  if (now.water >= waterThr * RESCUE_OVER) delete st.water;
  if (now.oilFrac !== undefined && (now.oilFrac >= RESCUE_OIL_OVER || (now.oilCansL ?? 0) >= oilCanOver)) delete st.oil;

  if (v8 && !Number.isFinite(cdKm)) return [];
  if (v8 && st.lastS !== undefined && s - st.lastS < cdKm * 1000) return [];
  // World v10: once the forward cooldown distance (12 km) has fully elapsed, expire stale latches so smaller v10 payouts
  // (4 L petrol / 1 L oil / 1 tin / 0.5 L water consumed before tick) can never cause a permanent softlock.
  if (v10 && st.lastS !== undefined && s - st.lastS >= cdKm * 1000) {
    delete st.petrol;
    delete st.food;
    delete st.water;
    delete st.oil;
  }

  const out: PlannedFind[] = [];
  if (now.tankFrac < tankThr && now.cansL < 1) {
    if (!st.petrol) {
      st.petrol = true;
      out.push({ entry: 'need:fuel', thing: { tool: 'jerrycan', fuel: CANONICAL_FUEL, litres: v10 ? 4 : v9 ? 10 : 12 }, s: s + 30, novelty: false });
    }
  }
  if (now.food < foodThr) {
    if (!st.food) {
      st.food = true;
      if (v8) {
        out.push({ entry: 'need:food', thing: { item: 'nd_baked_beans' }, s: s + 30, novelty: false });
      } else {
        out.push({ entry: 'need:food', thing: { item: 'nd_baked_beans' }, s: s + 30, novelty: false }, { entry: 'need:food', thing: { item: 'nd_baked_beans' }, s: s + 30, novelty: false });
      }
    }
  }
  if (now.water < waterThr) {
    if (!st.water) {
      st.water = true;
      out.push({ entry: 'need:water', thing: v10 || v9 ? { item: 'drink_water', litres: 0.5 } : v8 ? { item: 'drink_water', litres: 0.45 } : { item: 'drink_water' }, s: s + 30, novelty: false });
    }
  }
  if (now.oilFrac !== undefined && now.oilFrac < RESCUE_OIL && (now.oilCansL ?? 0) < 0.5) {
    if (!st.oil) {
      st.oil = true;
      out.push({ entry: 'need:oil', thing: { tool: 'oilcan', litres: 1 }, s: s + 30, novelty: false });
    }
  }
  if (v8 && out.length > 0) st.lastS = s;
  return out;
}
