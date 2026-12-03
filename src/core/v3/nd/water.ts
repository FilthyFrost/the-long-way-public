/**
 * Water (docs/ND/PLAN.md, ND2), as Nomad Drive's liquid transfer system has it (liquid transfer rules, liquid transfer
 * processor, rain catcher, water pump body and its reservoir, pump handle animator; the values its assets give):
 *
 *  - A vessel holds so many litres of one liquid. Liquid runs from one to another at the pouring one's own speed (a
 *    water can's, a bucket's, the pump's litre a second; a mug's fifth of one) for as long as one holds the button,
 *    and only where it may: out of what gives (a pot only takes, a pump only gives), into what takes that liquid (a
 *    water can water only, a bucket anything), and never onto another liquid. Which way it runs when one holds one
 *    vessel to another is the way it can: out of the hands if it can go that way, else into them.
 *  - A bucket left out in the rain fills (from empty to full in four minutes at the heaviest rain, a mug in a
 *    minute and a half, lighter rain as much slower), the rain followed over eight seconds, looked at every two;
 *    only where it is left out: not in the hands, not put away, not under a roof (anything within 60 m straight over
 *    its mouth), not holding another liquid.
 *  - A hand pump holds twenty litres, found a tenth to three fifths full (the same every time for the same pump of
 *    the same world), and is never filled again; its handle rocks thirty degrees and back every 0.9 s while it gives,
 *    falling back to rest over 0.35 s when it stops.
 *  - A water can or a bucket found lying about is a quarter to wholly full (a bucket now and then of beer or an
 *    energy drink rather than water).
 *
 * Its vessels are the catalogue's drinks (their litres, ItemInstance.litres; a vessel of any liquid has its own in
 * ItemState.liquid), the radiator's water bottle (a tool), and what the rules here are told of (a pump's
 * reservoir). Pure: no three, no DOM.
 */
import { hash2, Rng } from '../../math/rng';
import { itemDef, type DrinkLiquid, type ItemInstance } from '../../modcar/items';
import { TOOL_INFO, type Tool } from '../../modcar/tools';

/** which ways liquid goes: in and out, only in (a pot), only out (a pump) */
export type Way = 'both' | 'in' | 'out';

/** what the catalogue does not say of a vessel: its pouring speed, what goes in, which ways, how it is found, rain */
export interface VesselKind {
  /** litres a second it pours (Nomad Drive's filling speed: a transfer runs at its source's) */
  flow: number;
  /** what may go in */
  takes: 'water' | 'any';
  way: Way;
  /** found lying about: filled between these shares of it (absent: as the catalogue makes it) */
  found?: readonly [number, number];
  /** found now and then holding something other than its own (a bucket: beer, an energy drink) */
  rare?: boolean;
  /** left out in the rain: minutes to fill from empty at the heaviest rain (absent: it catches none) */
  rainMin?: number;
}

export const ND_WATER_CAN = 'nd_water_can';
export const ND_BUCKET = 'nd_bucket';
export const ND_PUMP = 'nd_hand_pump';

/** the vessels among the catalogue's kinds (their litres are their drinks') */
export const VESSELS: Readonly<Record<string, VesselKind>> = {
  [ND_WATER_CAN]: { flow: 1, takes: 'water', way: 'both', found: [0.25, 1] },
  [ND_BUCKET]: { flow: 1, takes: 'any', way: 'both', found: [0.25, 1], rare: true, rainMin: 18 },
  nd_mug: { flow: 0.2, takes: 'any', way: 'both', rainMin: 1.5 },
  // (the coffee machine's pot: poured into a mug — docs/V3/plan/growth.md §一 4)
  coffee_pot: { flow: 0.25, takes: 'any', way: 'both' },
  // (the game's own bottle of water: "drunk, the bottle is kept for water")
  drink_water: { flow: 1, takes: 'water', way: 'both' },
  // (Nomad Drive's carton of milk, the kitchen's milk: it pours out, nothing goes in)
  ing_milk: { flow: 1, takes: 'any', way: 'out', found: [0.25, 1] },
};

/** Guaranteed minimum water reserve in any roadside hand pump (L), eliminating late-game 0.04 L droughts. */
export const PUMP_MIN_L = 2.5;

/** Nomad Drive's hand pump (water pump reservoir, pump handle animator) */
export const PUMP = {
  holds: 20,
  flow: 1,
  found: [0.1, 0.6] as const,
  strokeDeg: 30,
  strokeS: 0.9,
  settleS: 0.35,
};

/** Nomad Drive's rain catching (rain catcher) */
export const RAIN = {
  /** the rain followed this slowly (s) */
  easeS: 8,
  /** looked at every so often (s) */
  tickS: 2,
  /** nothing within this straight over its mouth (m) */
  skyM: 60,
  /** below this the rain counts as none */
  min: 0.001,
};

/** a bucket found with something other than water (Nomad Drive's 15 %: coolant, beer or an energy drink — coolant is water here) */
const RARE = 0.15;
const RARE_LIQUIDS: readonly DrinkLiquid[] = ['water', 'beer', 'energy'];

/** a vessel as the rules see it: how much it holds and has, of what, how it pours, which ways */
export interface Vessel {
  readonly holds: number;
  readonly flow: number;
  readonly takes: 'water' | 'any';
  readonly way: Way;
  /** what is in it (L) */
  litres: number;
  /** of what (null: empty) */
  liquid: DrinkLiquid | null;
  /** volumetric coolant contamination share (0..1; > 1e-4 blocks drinking, watering, cooking, coffee) */
  coolantRatio?: number;
}

declare module '../../modcar/items' {
  interface ItemState {
    /** the liquid in a vessel that takes any (docs/ND/PLAN.md: a bucket of rain, a mug of coffee); absent: its drink's own */
    liquid?: DrinkLiquid;
    /** a vessel's fill as found was settled (water.ts foundFill): not again */
    found?: true;
  }
}

const EMPTY = 1e-4;
const COOLANT_EPS = 1e-4;

type CoolantTool = Tool & { coolantRatio?: number };

/** Volumetric coolant share (0..1) on an item vessel (0 when empty or clean). */
export function itemCoolantRatio(inst: ItemInstance): number {
  if ((inst.litres ?? 0) <= EMPTY) return 0;
  const r = inst.state?.coolantRatio;
  return typeof r === 'number' && Number.isFinite(r) ? Math.max(0, Math.min(1, r)) : 0;
}

/** True when an item vessel contains radiator coolant (blocks drinking, watering, cooking, coffee). */
export function isCoolantContaminated(inst: ItemInstance): boolean {
  return itemCoolantRatio(inst) > COOLANT_EPS;
}

/** Volumetric coolant share (0..1) on a liquid tool (`bottle` or `jerrycan`), handling both `coolantRatio` and legacy boolean `coolant`. */
export function toolCoolantRatio(t: Tool): number {
  if ((t.litres ?? 0) <= EMPTY) return 0;
  const r = (t as CoolantTool).coolantRatio;
  if (typeof r === 'number' && Number.isFinite(r)) return Math.max(0, Math.min(1, r));
  return t.coolant ? 1 : 0;
}

/** True when `v` is a non-null vessel whose contents (if any) are uncontaminated water. */
export function isCleanWaterVessel(v: Vessel | null | undefined): boolean {
  if (!v) return false;
  if ((v.coolantRatio ?? 0) > COOLANT_EPS) return false;
  return v.liquid === null || v.liquid === 'water';
}

/** Classify a terrain water sample for direct scooping: freshwater river/lake (1/2), salt sea (3), frozen ice (>=0.5), or dry land (null). */
export function waterSourceKind(wkind: number, frozen: number, depth: number): 'fresh' | 'salt' | 'frozen' | null {
  if (wkind <= 0 || !Number.isFinite(depth) || depth <= 0.05) return null;
  if (frozen >= 0.5) return 'frozen';
  if (wkind === 3) return 'salt';
  if (wkind === 1 || wkind === 2) return 'fresh';
  return null;
}

/**
 * Mark a freshly crafted reusable vessel (`nd_bucket`, `nd_water_can`, etc.) as explicitly settled and empty
 * (`litres = 0`, `state.found = true`) so `foundFill()` never spawns magic water/beer on pickup or placement.
 */
export function initCraftedVessel(inst: ItemInstance): ItemInstance {
  if (VESSELS[inst.item]?.found) {
    inst.litres = 0;
    inst.state = { ...inst.state, found: true };
    if (inst.state.liquid) delete inst.state.liquid;
    if (inst.state.coolantRatio !== undefined) delete inst.state.coolantRatio;
  }
  return inst;
}

/** the vessel an item is (a drink the rules know as one), as a view of it: setting its litres and liquid sets the item's; null: none */
export function itemVessel(inst: ItemInstance): Vessel | null {
  const k = VESSELS[inst.item];
  const d = itemDef(inst.item).drink;
  if (!k || !d) return null;
  return {
    holds: d.litres,
    flow: k.flow,
    takes: k.takes,
    way: k.way,
    get litres() {
      return inst.litres ?? 0;
    },
    set litres(l: number) {
      inst.litres = l <= EMPTY ? 0 : Math.round(l * 10000) / 10000;
      if (inst.litres === 0 && inst.state) {
        if (inst.state.liquid) delete inst.state.liquid;
        if (inst.state.coolantRatio !== undefined) delete inst.state.coolantRatio;
        if (Object.keys(inst.state).length === 0) delete inst.state;
      }
    },
    get liquid() {
      return (inst.litres ?? 0) > EMPTY ? (inst.state?.liquid ?? d.liquid) : null;
    },
    set liquid(q: DrinkLiquid | null) {
      if (q === null || q === d.liquid) {
        if (inst.state?.liquid) {
          delete inst.state.liquid;
          if (Object.keys(inst.state).length === 0) delete inst.state;
        }
        return;
      }
      inst.state ??= {};
      inst.state.liquid = q;
    },
    get coolantRatio() {
      return itemCoolantRatio(inst);
    },
    set coolantRatio(r: number) {
      const clamped = Number.isFinite(r) ? Math.max(0, Math.min(1, r)) : 0;
      if (clamped <= COOLANT_EPS || (inst.litres ?? 0) <= EMPTY) {
        if (inst.state?.coolantRatio !== undefined) {
          delete inst.state.coolantRatio;
          if (Object.keys(inst.state).length === 0) delete inst.state;
        }
        return;
      }
      inst.state ??= {};
      inst.state.coolantRatio = Math.round(clamped * 10000) / 10000;
    },
  };
}

/** the vessel a tool is (the radiator's water bottle, or an empty/water-filled jerrycan), null when holding fuel or coolant */
export function toolVessel(t: Tool): Vessel | null {
  const ct = t as CoolantTool;
  if (t.kind === 'bottle') {
    // Coolant (antifreeze) is NOT pure water — cannot water plants, cook, or pour into drinking vessels until emptied!
    if (toolCoolantRatio(t) > COOLANT_EPS) return null;
    const info = TOOL_INFO.bottle;
    return {
      holds: info.capacity,
      flow: info.rate,
      takes: 'water',
      way: 'both',
      get litres() {
        return t.litres ?? 0;
      },
      set litres(l: number) {
        t.litres = l <= EMPTY ? 0 : Math.round(l * 10000) / 10000;
        if (t.litres === 0) {
          if (t.coolant) delete t.coolant;
          if (ct.coolantRatio !== undefined) delete ct.coolantRatio;
        }
      },
      get liquid() {
        return (t.litres ?? 0) > EMPTY ? 'water' : null;
      },
      set liquid(q: DrinkLiquid | null) {
        if (q === null) {
          delete t.coolant;
          delete ct.coolantRatio;
        }
      },
      get coolantRatio() {
        return toolCoolantRatio(t);
      },
      set coolantRatio(r: number) {
        const clamped = Number.isFinite(r) ? Math.max(0, Math.min(1, r)) : 0;
        if (clamped <= COOLANT_EPS || (t.litres ?? 0) <= EMPTY) {
          delete t.coolant;
          delete ct.coolantRatio;
          return;
        }
        ct.coolantRatio = Math.round(clamped * 10000) / 10000;
        t.coolant = true;
      },
    };
  }
  if (t.kind === 'jerrycan') {
    // Coolant-contaminated jerrycan is NOT pure water!
    if (toolCoolantRatio(t) > COOLANT_EPS) return null;
    // Emergent jerrycan water support: once emptied of fuel, a jerrycan can hold up to 20 L of water to water plants or pour into buckets!
    if (!t.water && (t.litres ?? 0) > EMPTY) return null;
    const info = TOOL_INFO.jerrycan;
    return {
      holds: info.capacity,
      flow: 1.6,
      takes: 'water',
      way: 'both',
      get litres() {
        return t.litres ?? 0;
      },
      set litres(l: number) {
        t.litres = l <= EMPTY ? 0 : Math.round(l * 10000) / 10000;
        if (t.litres === 0) {
          if (t.water) delete t.water;
          if (t.coolant) delete t.coolant;
          if (ct.coolantRatio !== undefined) delete ct.coolantRatio;
        }
      },
      get liquid() {
        return (t.litres ?? 0) > EMPTY && (t.water || toolCoolantRatio(t) > COOLANT_EPS) ? 'water' : null;
      },
      set liquid(q: DrinkLiquid | null) {
        if (q === 'water') {
          t.water = true;
          delete t.fuel;
        } else if (q === null) {
          delete t.water;
          delete t.coolant;
          delete ct.coolantRatio;
        }
      },
      get coolantRatio() {
        return toolCoolantRatio(t);
      },
      set coolantRatio(r: number) {
        const clamped = Number.isFinite(r) ? Math.max(0, Math.min(1, r)) : 0;
        if (clamped <= COOLANT_EPS || (t.litres ?? 0) <= EMPTY) {
          delete t.coolant;
          delete ct.coolantRatio;
          return;
        }
        ct.coolantRatio = Math.round(clamped * 10000) / 10000;
        t.coolant = true;
      },
    };
  }
  return null;
}

/** Helpful Chinese reason when a liquid tool cannot water plants or cook because it holds fuel or coolant (null if usable or not a liquid tool) */
export function nonWaterToolWhy(t: Tool): string | null {
  const l = t.litres ?? 0;
  if (l <= EMPTY) return null;
  if ((t.kind === 'bottle' || t.kind === 'jerrycan') && toolCoolantRatio(t) > COOLANT_EPS) {
    return '里面装的是冷却液，不能浇花（长按 F 倒空）';
  }
  if (t.kind === 'jerrycan' && !t.water) {
    return '油桶里装的是汽油，长按 F 倒空后再接水';
  }
  if (t.kind === 'oilcan') return '机油不能浇花';
  return null;
}

/** Helpful Chinese reason when a held item vessel cannot be used as clean water (null if usable or empty). */
export function nonWaterItemWhy(inst: ItemInstance): string | null {
  if ((inst.litres ?? 0) <= EMPTY) return null;
  if (isCoolantContaminated(inst)) return '里面装的是冷却液，不可饮用或浇花（长按 F 倒空）';
  const v = itemVessel(inst);
  if (v && v.liquid !== null && v.liquid !== 'water') return '里面装的不是清水';
  return null;
}

/** a pump's reservoir as a vessel (its litres kept by whoever keeps the pump) */
export function pumpVessel(get: () => number, set: (l: number) => void): Vessel {
  return {
    holds: PUMP.holds,
    flow: PUMP.flow,
    takes: 'water',
    way: 'out',
    get litres() {
      return get();
    },
    set litres(l: number) {
      set(l <= EMPTY ? 0 : l);
    },
    get liquid() {
      return get() > EMPTY ? 'water' : null;
    },
    set liquid(_q: DrinkLiquid | null) {},
  };
}

/** why liquid cannot run from one to the other (Nomad Drive's transfer request result), 'ok': it can */
export type FlowWhy = 'ok' | 'noOut' | 'noIn' | 'other' | 'empty' | 'full';

/** whether liquid may run that way at all, as things are (not asking whether there is any, or room) */
export function canFlow(src: Vessel, dst: Vessel): boolean {
  return flowWhy(src, dst, false) === 'ok';
}

/** whether liquid runs from src into dst now, and if not why */
export function flowWhy(src: Vessel, dst: Vessel, levels = true): FlowWhy {
  if (src.way === 'in') return 'noOut';
  if (dst.way === 'out') return 'noIn';
  const q = src.liquid;
  if (q !== null && dst.takes === 'water' && q !== 'water') return 'other';
  const q2 = dst.liquid;
  if (q !== null && q2 !== null && q !== q2) return 'other';
  if (!levels) return 'ok';
  if (src.litres <= EMPTY) return 'empty';
  if (dst.holds - dst.litres <= EMPTY) return 'full';
  return 'ok';
}

/**
 * Held to another vessel, which way it runs (Nomad Drive's choose reversed): out of the hands when it may now, else
 * into them when it may now; failing both, the way it could go at all (out first). True: into the hands.
 */
export function intoHands(held: Vessel, other: Vessel): boolean {
  if (flowWhy(held, other) === 'ok') return false;
  if (flowWhy(other, held) === 'ok') return true;
  if (!canFlow(held, other)) return canFlow(other, held);
  return false;
}

/** liquid run from src into dst for dt at src's speed; preserves volumetric coolantRatio mixing; returns litres moved */
export function pour(src: Vessel, dst: Vessel, dt: number): number {
  if (!(dt > 0) || flowWhy(src, dst) !== 'ok') return 0;
  const l = Math.min(src.flow * dt, src.litres, dst.holds - dst.litres);
  if (!(l > 0)) return 0;
  const q = src.liquid;
  const srcR = Math.max(0, Math.min(1, src.coolantRatio ?? 0));
  const dstL = dst.litres;
  const dstR = dstL > EMPTY ? Math.max(0, Math.min(1, dst.coolantRatio ?? 0)) : 0;
  if (dst.liquid === null) dst.liquid = q;
  src.litres -= l;
  dst.litres += l;
  const newDstL = dstL + l;
  if (newDstL > EMPTY && (srcR > COOLANT_EPS || dstR > COOLANT_EPS)) {
    dst.coolantRatio = (dstL * dstR + l * srcR) / newDstL;
  }
  return l;
}

/** the seconds a pour from src into dst would take to run its course (empty or full), at src's speed */
export function pourS(src: Vessel, dst: Vessel): number {
  if (flowWhy(src, dst) !== 'ok') return 0;
  return Math.min(src.litres, dst.holds - dst.litres) / src.flow;
}

// ------------------------------------------------------------------ found

/**
 * A vessel as it is found lying about (once: ItemState.found): a quarter to wholly full, a bucket now and then of
 * something else — by `seed` (a thing a place lays out is found the same every visit: its place's seed for it).
 * In World v8/v9/v10, callers pass `fillChance` from `curvesFor(version).vesselFill` × supply so large vessels
 * (`nd_water_can`, `nd_bucket`) default empty unless passing the roll (milk cartons always settle filled).
 * True when it was settled now.
 */
export function foundFill(inst: ItemInstance, seed: number, fillChance = 1): boolean {
  const k = VESSELS[inst.item];
  if (!k?.found || inst.state?.found) return false;
  const v = itemVessel(inst);
  if (!v) return false;
  const r = new Rng(hash2(seed | 0, 0xf111, 0x7a7e));
  if (fillChance < 1 && (inst.item === ND_WATER_CAN || inst.item === ND_BUCKET)) {
    const rFill = new Rng(hash2(seed | 0, 0xf112, 0x7a7f));
    if (!rFill.chance(Math.max(0, fillChance))) {
      v.litres = 0;
      v.liquid = null;
      inst.state ??= {};
      inst.state.found = true;
      return true;
    }
  }
  const [lo, hi] = k.found;
  const share = lo + r.next() * (hi - lo);
  let q: DrinkLiquid = itemDef(inst.item).drink?.liquid ?? 'water';
  if (k.rare) {
    const roll = r.next();
    if (roll < RARE) q = RARE_LIQUIDS[Math.min(RARE_LIQUIDS.length - 1, Math.floor((roll / RARE) * RARE_LIQUIDS.length))];
  }
  v.litres = Math.round(v.holds * share * 100) / 100;
  v.liquid = q;
  inst.state ??= {};
  inst.state.found = true;
  return true;
}

/** a pump's water as found (its world's seed and the pump's own key): the same every time (v8: scaled by `fillScale`, floored at PUMP_MIN_L) */
export function pumpFound(seed: number, key: number, fillScale = 1): number {
  const r = new Rng(hash2(seed | 0, key | 0, 0x9a3b));
  const [lo, hi] = PUMP.found;
  const raw = Math.round(PUMP.holds * (lo + r.next() * (hi - lo)) * Math.max(0, Math.min(1, fillScale)) * 100) / 100;
  return Math.min(PUMP.holds, Math.max(PUMP_MIN_L, raw));
}

// ------------------------------------------------------------------ rain

/** why a catcher fills or does not (Nomad Drive's CatchStatus, less what only matters to another player's world) */
export type CatchStatus = 'idle' | 'noRain' | 'other' | 'full' | 'notOut' | 'sheltered' | 'filling';

/** a catcher's own: the rain as it follows it, when it was looked at, how it is */
export interface Catcher {
  rain: number;
  /** till its next look (s) */
  next: number;
  status: CatchStatus;
}

/** a catcher begun: its first look within its first two seconds, spread by `seed` so that not all look at once */
export function newCatcher(seed: number): Catcher {
  return { rain: 0, next: (((seed >>> 0) % 997) / 997) * RAIN.tickS, status: 'idle' };
}

/**
 * A catcher's time going on by dt, the rain falling on it now `rain` (0 … 1); at each look the rain it follows, its
 * status, what fell into it (litres, already in it). `out`: left out (not in the hands, not put away);
 * `sheltered`: asked only when it would fill — whether anything is over its mouth.
 */
export function catchRain(c: Catcher, v: Vessel, rainMin: number, rain: number, dt: number, out: boolean, sheltered: () => boolean): number {
  if (!(dt > 0)) return 0;
  c.next -= dt;
  if (c.next > 0) return 0;
  // (a look every two seconds; the time since the last, never more than four of them)
  const step = Math.min(RAIN.tickS - c.next, RAIN.tickS * 4);
  c.next += RAIN.tickS;
  if (c.next <= 0) c.next = RAIN.tickS;
  const want = Math.max(0, Math.min(1, rain));
  c.rain += (want - c.rain) * (1 - Math.exp(-step / RAIN.easeS));
  if (c.rain < RAIN.min) c.rain = 0;
  c.status = rainStatus(c, v, out, sheltered);
  if (c.status !== 'filling') return 0;
  const l = Math.min((v.holds / (rainMin * 60)) * c.rain * step, v.holds - v.litres);
  if (l <= 0) return 0;
  const wasL = v.litres;
  const wasR = wasL > EMPTY ? Math.max(0, Math.min(1, v.coolantRatio ?? 0)) : 0;
  if (v.liquid === null) v.liquid = 'water';
  v.litres += l;
  if (wasR > COOLANT_EPS) v.coolantRatio = (wasL * wasR) / (wasL + l);
  return l;
}

function rainStatus(c: Catcher, v: Vessel, out: boolean, sheltered: () => boolean): CatchStatus {
  if (c.rain <= 0) return 'noRain';
  if (v.holds - v.litres <= EMPTY) return 'full';
  if (v.liquid !== null && v.liquid !== 'water') return 'other';
  if (!out) return 'notOut';
  if (sheltered()) return 'sheltered';
  return 'filling';
}

// ------------------------------------------------------------------ the pump's handle

/** a pump's handle (Nomad Drive's pump handle animator): its angle from rest (degrees), where its stroke is */
export interface Handle {
  angle: number;
  phase: number;
  pumping: boolean;
}

export function newHandle(): Handle {
  return { angle: 0, phase: 0, pumping: false };
}

/** the handle's dt: rocking while the pump gives (`pumping`), falling back to rest when it does not; its angle */
export function handleStep(h: Handle, pumping: boolean, dt: number): number {
  if (!(dt > 0)) return h.angle;
  const A = PUMP.strokeDeg;
  if (pumping !== h.pumping) {
    h.pumping = pumping;
    // (a stroke begins from where the handle is)
    if (pumping) h.phase = Math.acos(1 - 2 * Math.max(0, Math.min(1, h.angle / A))) / (Math.PI * 2);
  }
  let target = 0;
  let maxD: number;
  if (h.pumping) {
    h.phase = (h.phase + dt / PUMP.strokeS) % 1;
    target = A * 0.5 * (1 - Math.cos(h.phase * Math.PI * 2));
    maxD = ((4 * A) / PUMP.strokeS) * dt;
  } else maxD = (A / PUMP.settleS) * dt;
  const d = target - h.angle;
  h.angle = Math.abs(d) <= maxD ? target : h.angle + Math.sign(d) * maxD;
  if (!h.pumping && Math.abs(h.angle) < 1e-4) {
    h.angle = 0;
    h.phase = 0;
  }
  return h.angle;
}
