/**
 * The body (docs/V3/plan/finish.md §三): one bar, and three needs under it. Pure data and maths, no three, no DOM:
 * the game steps it, feeds it what one does, and draws it.
 *
 *   life 0 … health   the lit part of the bar. Hunger at nothing takes 1 every 6 s (ten minutes from full), thirst at
 *                     nothing 1 every 3 s (five); a fall, a crash, a thorn take theirs at once. Neither hungry nor
 *                     thirsty (food and water over a quarter) it comes back by itself, 1 every 12 s, up to one's
 *                     health; a bandage and painkillers give theirs at once.
 *   health 0 … 100    the most life one can have: the bar's length; what is lost of it is the grey at the bar's end.
 *                     Being ill takes 1 every 30 s (15 s badly), frozen (the body under 32 °C) or heat-struck (over
 *                     39.5 °C) 1 every 8 s, a deadly mushroom 10 at once — and life goes down with it when it is
 *                     above it. It comes back sleeping (5 an hour in a bed, 2 in a seat), with a cooked dish (2 a
 *                     star), a first-aid box (30), and by itself when one is well: fed and watered over six tenths,
 *                     neither cold nor hot nor ill, 1 every four minutes. So a bed, a good meal and warm clothes
 *                     are what mend one; a tin and a bottle only keep one going.
 *   stamina 100       sprinting −6/s, a jump −12; back at +7.5/s two seconds after the last of them (0.5× while ill)
 *   food 100          −0.0658/s (~25.3 min, 3× compact pace); water 100 −0.0862/s (~19.3 min), faster in hot air & 2× while ill
 *   energy 100        awake −0.0222/s: under 20 (an hour on) one is sleepy — yawns, the view dims now and then, the
 *                     steering slower — never more than that; sitting still in a seat brings it back slowly, coffee
 *                     at once (40 a mug) and halves the loss for half an hour, sleep to the full
 *   body 37.5 °C      air colder than (20 − what one wears): it falls (the gap × 0.0005 °C/s, never below 28); air
 *                     hotter than (34 − 0.4 × what one wears): it climbs (the gap × 0.00033 °C/s, never over 42 —
 *                     a coat in the desert is a bad thing to wear); between the two it comes back to 37.5, quickly
 *                     from the cold (0.3 °C/s), in under a minute from the heat (0.05 °C/s); water drunk cools a hot
 *                     body 2 °C a litre
 *   ill               something bad eaten (spoiled, raw, a poisonous mushroom): 2× thirst burn, 0.5× stamina regen,
 *                     health off as above, sick up every 90 s (60 s badly); three (eight) minutes, or the stomach pills
 *   hurt              a blow of over 8: a limp for five minutes; a bandage or painkillers end it
 *
 * Dead with no life left, or no health left.
 */
import type { DrinkLiquid } from './items';

export interface VitalsRules {
  /** the most health there is (the bar's whole length) */
  hpMax: number;
  staminaMax: number;
  sprintCost: number;
  jumpCost: number;
  staminaBack: number;
  staminaDelay: number;
  foodDrain: number;
  waterDrain: number;
  starveHp: number;
  starveEvery: number;
  thirstHp: number;
  thirstEvery: number;
  /** life comes back by itself, a point every so many seconds, with food and water both over `fedAbove` */
  regenEvery: number;
  fedAbove: number;
  /** health comes back by itself, a point every so many seconds, when one is well: food and water over `wellAbove`, neither cold nor hot nor ill */
  wellEvery: number;
  wellAbove: number;
  tempNormal: number;
  tempFloor: number;
  tempCeil: number;
  tempComfort: number;
  tempLoss: number;
  tempGain: number;
  /** the air is hot above (heatLine − heatPerWarmth × what one wears): the body warms by the gap × heatGain (°C/s) */
  heatLine: number;
  heatPerWarmth: number;
  heatGain: number;
  /** a hot body out of the heat cools by this (°C/s) */
  tempCool: number;
  /** in hot air thirst comes this many times as fast */
  heatThirst: number;
  /** a litre of water drunk cools a hot body by this (°C) */
  drinkCool: number;
  hypoBelow: number;
  heatAbove: number;
  /** Tier-1 warning thresholds (°C): stamina regen penalty & mild thirst, zero HP/cap loss */
  chillyBelow?: number;
  warmAbove?: number;
  /** isolated thermal acute-cap recovery indoors when well-fed & hydrated (s per point, default 15) */
  thermalRecoverEvery?: number;
  /** maximum body cooling rate (°C/s) before coldMul/drunk multipliers (default 0.10) */
  maxCool?: number;
  /** maximum body heating rate (°C/s) before coldMul multiplier (default 0.04) */
  maxHeat?: number;
  /** air temperature baseline (°C) below which wetness adds chill (default 16) */
  wetColdBase?: number;
  /** maximum cold-line shift (°C) caused by being wet (default 8) */
  wetShiftCap?: number;
  /** frozen or heat-struck: health off, every so many seconds, and for so long after the body is right again */
  hypoHp: number;
  hypoEvery: number;
  hypoLinger: number;
  /** spread over this long, the gains of a meal or a drink (s) */
  gainOver: number;
  /** energy lost each second awake; back each second sitting still in a seat (before the loss) */
  energyDrain: number;
  energySit: number;
  /** under this one is sleepy */
  sleepyBelow: number;
  /** ill (闹肚子 / 肚子疼得厉害): health off every so many seconds, and sick up every so many */
  sickHpEvery: number;
  vomitEvery: number;
  /** what being sick up takes off food and water */
  vomitFood: number;
  vomitWater: number;
  /** what sleep gives back of health an hour: in a seat, in a bed */
  sleepCap: number;
  sleepCapBed: number;
  /** difficulty thermal exposure multiplier (cold/heat body temp drift; default 1) */
  coldMul?: number;
  /** difficulty extreme-temp / injury damage multiplier (default 1) */
  hurtMul?: number;
  /** thirst drain multiplier while ill with sick1/sick2 (D3 diarrhea; default 2) */
  sickThirstMult?: number;
  /** stamina regen multiplier while ill with sick1/sick2 (D3 diarrhea; default 0.5) */
  sickStaminaK?: number;
}

/** Tier-1 body temperature warning thresholds (°C; milestone3 §9.2) */
export const chillyBelow = 35.5;
export const warmAbove = 38.5;
/** Isolated thermal acute-cap recovery rate indoors when well-fed & hydrated (s/pt; milestone3 §9.2) */
export const thermalRecoverEvery = 15;
/** Core thermodynamic rate & wetness bounds (milestone3 §9.2) */
export const MAX_COOL = 0.10;
export const MAX_HEAT = 0.04;
export const WET_COLD_BASE = 16;
export const WET_SHIFT_CAP = 8;
/** D3 unified raw-food diarrhea duration (s), thirst burn multiplier, and stamina regen multiplier */
export const SICK1_S = 180;
export const SICK_THIRST_MULT = 2;
export const SICK_STAMINA_K = 0.5;

export const VITALS: VitalsRules = {
  hpMax: 100,
  staminaMax: 100,
  sprintCost: 6,
  jumpCost: 12,
  staminaBack: 7.5,
  staminaDelay: 2,
  foodDrain: (100 / (76 * 60)) * 3,
  waterDrain: (100 / (58 * 60)) * 3,
  starveHp: 1,
  starveEvery: 6,
  thirstHp: 1,
  thirstEvery: 3,
  regenEvery: 60,
  fedAbove: 50,
  wellEvery: 180,
  wellAbove: 60,
  tempNormal: 37.5,
  tempFloor: 28,
  tempCeil: 42,
  tempComfort: 18,
  tempLoss: 0.011,
  tempGain: 0.2,
  heatLine: 33.5,
  heatPerWarmth: 0.25,
  heatGain: 0.0032,
  tempCool: 0.08,
  heatThirst: 1.5,
  drinkCool: 2,
  hypoBelow: 32.5,
  heatAbove: 40.5,
  chillyBelow,
  warmAbove,
  thermalRecoverEvery,
  maxCool: MAX_COOL,
  maxHeat: MAX_HEAT,
  wetColdBase: WET_COLD_BASE,
  wetShiftCap: WET_SHIFT_CAP,
  hypoHp: 1,
  hypoEvery: 8,
  hypoLinger: 0,
  gainOver: 2.5,
  energyDrain: 80 / 3600,
  energySit: 0.03,
  sleepyBelow: 20,
  sickHpEvery: 30,
  vomitEvery: 90,
  vomitFood: 12,
  vomitWater: 6,
  sleepCap: 2,
  sleepCapBed: 5,
  coldMul: 1,
  hurtMul: 1,
  sickThirstMult: SICK_THIRST_MULT,
  sickStaminaK: SICK_STAMINA_K,
};

/** what lasts a while */
export type VitalEffect = 'drunk' | 'energy' | 'sick1' | 'sick2' | 'warm1' | 'warm2' | 'hypo' | 'heat' | 'wet' | 'hurt' | 'pain' | 'rested' | 'awake';

export const EFFECT_ZH: Record<VitalEffect, string> = {
  drunk: '醉了',
  energy: '精神抖擞',
  sick1: '闹肚子',
  sick2: '肚子疼得厉害',
  warm1: '身上暖和',
  warm2: '浑身发热',
  hypo: '冻僵了',
  heat: '中暑了',
  wet: '淋湿了',
  hurt: '受伤',
  pain: '止痛生效',
  rested: '安眠精力',
  awake: '清醒',
};

/** how long each lasts when it starts (s); frozen and heat-struck last while the body is */
const EFFECT_S: Record<VitalEffect, number> = { drunk: 30, energy: 30, sick1: SICK1_S, sick2: 480, warm1: 180, warm2: 300, hypo: 0, heat: 0, wet: 60, hurt: 300, pain: 300, rested: 600, awake: 1800 };

/** what took health: the mark at the bar's grey end */
export type HealthLoss = 'sick' | 'cold' | 'heat' | 'poison';

export interface Vitals {
  /** life: the lit part of the bar, never over one's health (`cap`) */
  hp: number;
  /** acute health ceiling: the most life one can have now (`0 <= hp <= cap <= deathCap <= 100`) */
  cap?: number;
  /** permanent death-scar ceiling (`deathCap`, default 100): -20% on death, recovered only by night sleep / first-aid / cooked dishes */
  deathCap?: number;
  /** acute cap specifically lost to hypothermia/heatstroke (isolated fast indoor recovery at 15 s/pt; never heals sick/poison/crash cap loss) */
  thermalCapLoss?: number;
  /** what took health last (absent: nothing has) */
  capWhy?: HealthLoss;
  stamina: number;
  food: number;
  water: number;
  /** body temperature (°C) */
  temp: number;
  /** rested 100 … 0 (absent in older saves: rested) */
  energy?: number;
  /** seconds since the last sprint or jump */
  rest: number;
  /** effects running: seconds left */
  effects: Partial<Record<VitalEffect, number>>;
  /** what a meal, a drink or a warming is still giving, a share each second until it is spent (temp: warming above nothing, cooling below) */
  gains: { food: number; hp: number; water: number; temp: number; cap?: number; deathCap?: number; left: number }[];
  /** the clocks of what hurts or helps every few seconds */
  ticks: { starve: number; thirst: number; cold: number; sick: number; warm: number; vomit?: number; heat?: number };
  /** frozen goes on this long after one is warm again (s), heat-struck after one has cooled */
  coldHold: number;
  heatHold?: number;
  /** post-revive invulnerability & sun immunity countdown (s) */
  spawnSafe?: number;
  dead: boolean;
}

export function newVitals(): Vitals {
  return { hp: 100, cap: 100, deathCap: 100, thermalCapLoss: 0, stamina: 100, food: 100, water: 100, temp: 37.5, energy: 100, rest: 99, effects: {}, gains: [], ticks: { starve: 0, thirst: 0, cold: 0, sick: 0, warm: 0, vomit: 0, heat: 0 }, coldHold: 0, heatHold: 0, dead: false };
}

/** permanent death-scar ceiling (`deathCap`, default 100 for older saves) */
export function deathCapOf(v: Vitals, R: VitalsRules = VITALS): number {
  return Math.max(0, Math.min(R.hpMax, v.deathCap ?? R.hpMax));
}

/** one's acute health ceiling (`cap`, strictly <= `deathCap`) */
export function healthOf(v: Vitals, R: VitalsRules = VITALS): number {
  return Math.max(0, Math.min(deathCapOf(v, R), v.cap ?? R.hpMax));
}

/** what one is doing and what is round one, this step */
export interface VitalsInput {
  dt: number;
  /** running with Shift (and moving) */
  sprinting: boolean;
  /** jumped this step */
  jumped: boolean;
  /** the air round one (°C): the weather's, a room's, the shade's, a cab with its heater */
  ambientC: number;
  /** direct outdoor solar thermal load (+0..8 °C when unsheltered under sun; 0 inside roofed cab/building/rain) */
  sunLoadC?: number;
  /** outdoor wind chill (-0..6 °C when unsheltered and airC < 12 °C) */
  windChillC?: number;
  /** inside a closed cab with running A/C or heater (faster body temperature recovery) */
  inAcCab?: boolean;
  /** inside a sheltered building or vehicle cabin (enables isolated fast thermalCapLoss recovery & instant thermal drain stop) */
  sheltered?: boolean;
  /** near a lit stove/fire (faster cold recovery) */
  hasFire?: boolean;
  /** what one wears keeps this much of the cold out */
  warmth: number;
  /** waterproof rain resistance from worn gear (0..1; cuts wet chill penalty up to 70%) */
  waterproof?: number;
  /** out in the rain */
  rain: boolean;
  /** what lasting things do to the body now (a meal's buff; later clothes): absent, the body is as it always was */
  mods?: BodyMods;
  /** sitting still in a seat (a vehicle standing): energy comes back slowly */
  resting?: boolean;
}

/** air hotter than this (°C) is warm: a cooling drink makes one thirst slower in it */
export const HOT_AIR = 26;

/**
 * What lasting things do to the body: a meal's buffs (node C1), later clothes. Neutral by default. The game
 * keeps one, brings it back to neutral each frame, lets the systems that have a say write into it, and hands
 * it to stepVitals; the body itself never keeps it.
 */
export interface BodyMods {
  /** hunger and thirst come this many times as fast (1: as always) */
  foodK: number;
  waterK: number;
  /** stamina comes back this many times as fast */
  staminaK: number;
  /** sprint stamina drain multiplier (speed buff lowers this so sprinting lasts longer) */
  sprintK?: number;
  /** the cold bites as if one wore this much more (each point lowers the comfortable air by a degree) */
  warmth: number;
  /** in warm air (above HOT_AIR), thirst comes this many times as fast */
  heatWaterK: number;
  /** passive life regen per second (hearty buff) */
  hpRegen: number;
  /** extra degrees before ambient air counts as overheating (cool buff) */
  heatLineBonus: number;
  /** gentle temperature drift toward 37.5°C (°C/s: + warms cold body, - cools hot body) */
  tempDrift: number;
}

/** a new BodyMods, neutral */
export function newBodyMods(): BodyMods {
  return { foodK: 1, waterK: 1, staminaK: 1, sprintK: 1, warmth: 0, heatWaterK: 1, hpRegen: 0, heatLineBonus: 0, tempDrift: 0 };
}

/** bring a BodyMods back to neutral (allocates nothing) */
export function resetBodyMods(m: BodyMods): BodyMods {
  m.foodK = 1;
  m.waterK = 1;
  m.staminaK = 1;
  m.sprintK = 1;
  m.warmth = 0;
  m.heatWaterK = 1;
  m.hpRegen = 0;
  m.heatLineBonus = 0;
  m.tempDrift = 0;
  return m;
}

/** what happened this step, for the screen and the sounds */
export interface VitalsEvents {
  /** life lost (and why) */
  hurt: number;
  why: '' | 'starve' | 'thirst' | 'cold' | 'heat' | 'sick' | 'fall' | 'crash' | 'thorn';
  /** health lost (its cause is the body's capWhy) */
  sapped: number;
  died: boolean;
  /** sick up this step (ill) */
  vomit?: boolean;
  /** instantaneous body temperature rate of change (°C/s) for HUD thermometer trend arrows */
  tempRate?: number;
  /** Tier-1 thermal warning flags (32.5 <= temp < 35.5 or 38.5 < temp <= 40.5) for UI/audio */
  coldWarn?: boolean;
  heatWarn?: boolean;
}

function add(v: Vitals, e: VitalEffect, s = EFFECT_S[e]): void {
  if (e === 'sick1' && has(v, 'sick2')) {
    // D3: applying sick1 must NEVER downgrade an active sick2 (e.g. fly_agaric / nd_mushroom);
    // only retain a trailing sick1 timer if it would outlast the remaining sick2 duration.
    if (s > (v.effects.sick2 ?? 0)) v.effects.sick1 = Math.max(v.effects.sick1 ?? 0, s);
    return;
  }
  if (e === 'sick2' && (v.effects.sick1 ?? 0) <= s) {
    delete v.effects.sick1;
  }
  v.effects[e] = Math.max(v.effects[e] ?? 0, s);
}

export function has(v: Vitals, e: VitalEffect): boolean {
  return (v.effects[e] ?? 0) > 0;
}

function smoothstep01(a: number, b: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/**
 * The air that is too cold and the air that is too hot for what one wears (°C), wet through or not.
 * When `effC` is given, clothing heat penalty smoothly ramps over 23..28 °C (`smoothstep(23, 28, effC)`)
 * so wearing a thick winter coat inside a 22-25 °C AC cab or garage NEVER causes false heatstroke,
 * and wet chill scales smoothly with ambient cold (`max(0, 16 - effC)`, capped at `8 °C`) reduced by
 * waterproof gear so mild rain or entering a heated cab NEVER causes unfair hypothermia.
 */
export function airLines(worn: number, wet: boolean, R: VitalsRules = VITALS, effC?: number, waterproof = 0): { cold: number; hot: number } {
  const hotWearScale = effC === undefined ? 1 : smoothstep01(23, 28, effC);
  const wp = Math.max(0, Math.min(1, waterproof));
  const wetBase = R.wetColdBase ?? WET_COLD_BASE;
  const wetCap = R.wetShiftCap ?? WET_SHIFT_CAP;
  const wetCold = effC === undefined ? 12 : Math.max(0, wetBase - effC);
  const wetShift = wet ? Math.min(wetCap, wetCold * Math.min(1, wetCold / 10)) * (1 - 0.7 * wp) : 0;
  return {
    cold: R.tempComfort - (worn - wetShift),
    hot: R.heatLine - R.heatPerWarmth * Math.max(0, worn) * hotWearScale,
  };
}

/** keep isolated thermalCapLoss bounded by actual remaining acute cap deficit */
function clampThermalCapLoss(v: Vitals, R: VitalsRules): void {
  if (v.thermalCapLoss === undefined) return;
  const maxLoss = Math.max(0, deathCapOf(v, R) - healthOf(v, R));
  const clamped = Math.max(0, Math.min(v.thermalCapLoss, maxLoss));
  v.thermalCapLoss = clamped < 1e-9 ? 0 : clamped;
}

/** health off, for a cause: life goes down with it when it is above it */
function sap(v: Vitals, n: number, why: HealthLoss, ev: VitalsEvents, R: VitalsRules): void {
  if (n <= 0) return;
  const cap = Math.max(0, healthOf(v, R) - n);
  v.cap = cap;
  v.capWhy = why;
  ev.sapped += n;
  if (v.hp > cap) v.hp = cap;
  if (cap <= 0) ev.why = why === 'poison' ? 'sick' : why;
}

/** step the body by dt */
export function stepVitals(v: Vitals, inp: VitalsInput, R: VitalsRules = VITALS): VitalsEvents {
  const ev: VitalsEvents = { hurt: 0, why: '', sapped: 0, died: false, tempRate: 0, coldWarn: false, heatWarn: false };
  if (v.dead) return ev;
  const dt = inp.dt;
  const m = inp.mods;
  const chillyAt = R.chillyBelow ?? chillyBelow;
  const warmAt = R.warmAbove ?? warmAbove;
  if (v.spawnSafe && v.spawnSafe > 0) v.spawnSafe = Math.max(0, v.spawnSafe - dt);
  const safe = (v.spawnSafe ?? 0) > 0;
  const ill = has(v, 'sick1') || has(v, 'sick2');
  // stamina: spent sprinting and jumping, back two seconds after (−25% regen in Tier-1/Tier-2 thermal stress, 0.5× while ill)
  if (inp.sprinting && v.stamina > 0) {
    v.stamina = Math.max(0, v.stamina - R.sprintCost * (m?.sprintK ?? 1) * dt);
    v.rest = 0;
  }
  if (inp.jumped) {
    v.stamina = Math.max(0, v.stamina - R.jumpCost);
    v.rest = 0;
  }
  if (!inp.sprinting && !inp.jumped) v.rest += dt;
  const thermalStamK = v.temp < chillyAt || v.temp > warmAt ? 0.75 : 1;
  const sickStamK = ill ? (R.sickStaminaK ?? SICK_STAMINA_K) : 1;
  if (v.rest >= R.staminaDelay) {
    v.stamina = Math.min(R.staminaMax, v.stamina + R.staminaBack * (m ? m.staminaK : 1) * thermalStamK * sickStamK * dt);
  }
  // effective felt temperature: air + sun exposure (immune during post-revive protection) - wind chill
  if (inp.rain) add(v, 'wet');
  const sunC = safe ? 0 : (inp.sunLoadC ?? 0);
  const windC = inp.windChillC ?? 0;
  const effC = inp.ambientC + sunC - windC;
  const rested = has(v, 'rested');
  const lines = airLines(inp.warmth, has(v, 'wet'), R, effC, inp.waterproof ?? 0);
  const coldLine = lines.cold - (m ? m.warmth : 0) - (rested ? 3 : 0);
  const hotLine = lines.hot + (m ? m.heatLineBonus : 0);
  const cold = effC < coldLine;
  const hot = !cold && effC > hotLine;
  const dHot = hot ? effC - hotLine : 0;
  const dCold = cold ? coldLine - effC : 0;
  // continuous heat thirst multiplier (1.0x..3.0x) + Tier-1 warm body mild thirst (+15% when temp > 38.5°C) + D3 2× ill thirst burn
  const heatThirstMult = hot ? 1 + Math.min(2.0, 0.08 * dHot) : 1;
  const warmThirstMult = v.temp > warmAt ? 1.15 : 1;
  const thirstThermMult = Math.min(3.0, heatThirstMult * warmThirstMult);
  const sickThirstK = ill ? (R.sickThirstMult ?? SICK_THIRST_MULT) : 1;
  const restDrainK = rested ? 0.85 : 1;
  v.food = Math.max(0, v.food - R.foodDrain * (m ? m.foodK : 1) * restDrainK * dt);
  v.water = Math.max(0, v.water - R.waterDrain * (m ? m.waterK * (effC > HOT_AIR ? m.heatWaterK : 1) : 1) * thirstThermMult * sickThirstK * restDrainK * dt);
  // (sleep mechanic removed 2026-11-27: energy stays full, no drowsy state)
  v.energy = 100;
  // what a meal or a drink is still giving (in-place compaction: zero per-frame array allocations at 240fps)
  let gw = 0;
  let capHealedByGain = false;
  for (let i = 0; i < v.gains.length; i++) {
    const g = v.gains[i];
    const posFood = g.food > 1e-9;
    const posWater = g.water > 1e-9;
    const posHp = g.hp > 1e-9;
    const posCap = (g.cap ?? 0) > 1e-9;
    const posDCap = (g.deathCap ?? 0) > 1e-9;
    const k = Math.min(1, dt / Math.max(1e-6, g.left));
    v.food = Math.max(0, Math.min(100, v.food + g.food * k));
    if (g.deathCap) {
      v.deathCap = Math.min(R.hpMax, deathCapOf(v, R) + g.deathCap * k);
      g.deathCap -= g.deathCap * k;
      capHealedByGain = true;
    }
    if (g.cap) {
      v.cap = Math.min(deathCapOf(v, R), healthOf(v, R) + g.cap * k);
      g.cap -= g.cap * k;
      capHealedByGain = true;
    }
    v.hp = Math.min(healthOf(v, R), v.hp + g.hp * k);
    v.water = Math.max(0, Math.min(100, v.water + g.water * k));
    if (g.temp > 0 && v.temp < R.tempNormal) v.temp = Math.min(R.tempNormal, v.temp + g.temp * k);
    else if (g.temp < 0 && v.temp > R.tempNormal) v.temp = Math.max(R.tempNormal, v.temp + g.temp * k);
    g.food -= g.food * k;
    g.hp -= g.hp * k;
    g.water -= g.water * k;
    g.temp -= g.temp * k;
    g.left -= dt;
    if (g.left > 1e-6) {
      v.gains[gw++] = g;
    } else {
      // Snap nearly-full (>= 96%) bars cleanly to 100% / cap ONLY on positive gain completion
      if (posFood && v.food >= 96) v.food = 100;
      if (posWater && v.water >= 96) v.water = 100;
      if (posDCap && deathCapOf(v, R) >= R.hpMax * 0.96) {
        v.deathCap = R.hpMax;
        capHealedByGain = true;
      }
      if (posCap && healthOf(v, R) >= deathCapOf(v, R) * 0.96) {
        v.cap = deathCapOf(v, R);
        capHealedByGain = true;
      }
      const snapCap = healthOf(v, R);
      if (posHp && snapCap > 0 && v.hp >= snapCap * 0.96) v.hp = snapCap;
    }
  }
  v.gains.length = gw;
  if (capHealedByGain) clampThermalCapLoss(v, R);
  // body temperature: dynamic capped heating/cooling + comfort recovery (faster in AC cab / near fire)
  const coldMul = R.coldMul ?? 1;
  const hurtMul = R.hurtMul ?? 1;
  const maxCool = R.maxCool ?? MAX_COOL;
  const maxHeat = R.maxHeat ?? MAX_HEAT;
  const tempBefore = v.temp;
  const coolBack = inp.inAcCab ? 0.12 : R.tempCool;
  const warmBack = inp.inAcCab || inp.hasFire ? 0.28 : R.tempGain;
  let activeDrive = 0;
  if (cold) {
    const drunkMul = has(v, 'drunk') ? 1.25 : 1;
    const coolRate = Math.min(maxCool * coldMul * drunkMul, R.tempLoss * dCold * drunkMul);
    activeDrive = -coolRate;
    v.temp = v.temp > R.tempNormal ? Math.max(R.tempNormal, v.temp - coolBack * dt) : Math.max(R.tempFloor, v.temp - coolRate * dt);
  } else if (hot) {
    const heatRate = Math.min(maxHeat * coldMul, R.heatGain * dHot);
    activeDrive = heatRate;
    v.temp = v.temp < R.tempNormal ? Math.min(R.tempNormal, v.temp + warmBack * dt) : Math.min(R.tempCeil, v.temp + heatRate * dt);
  } else {
    v.temp = v.temp < R.tempNormal ? Math.min(R.tempNormal, v.temp + warmBack * dt) : Math.max(R.tempNormal, v.temp - coolBack * dt);
  }
  // gentle buff-driven warming/cooling toward normal body temperature
  if (m && m.tempDrift > 0 && v.temp < R.tempNormal) v.temp = Math.min(R.tempNormal, v.temp + m.tempDrift * dt);
  else if (m && m.tempDrift < 0 && v.temp > R.tempNormal) v.temp = Math.max(R.tempNormal, v.temp + m.tempDrift * dt);
  // Keep trend arrows alive when body temp is pinned at floor/ceiling under active cold/heat stress
  let tempRate = dt > 1e-6 ? (v.temp - tempBefore) / dt : 0;
  if (activeDrive > 0 && v.temp >= R.tempCeil - 1e-4) tempRate = Math.max(tempRate, activeDrive);
  else if (activeDrive < 0 && v.temp <= R.tempFloor + 1e-4) tempRate = Math.min(tempRate, activeDrive);
  ev.tempRate = tempRate;
  // a warming meal: five degrees every minute while it lasts (to a cold body)
  if (has(v, 'warm1') || has(v, 'warm2')) {
    v.ticks.warm += dt;
    if (v.ticks.warm >= 60 - 1e-6) {
      v.ticks.warm -= 60;
      if (v.temp < R.tempNormal) v.temp = Math.min(R.tempNormal, v.temp + 5);
    }
  } else v.ticks.warm = 0;
  // Tier-2 danger: frozen under 32.5 °C, heat-struck over 40.5 °C; hypoLinger = 0 stops immediately once back in range
  if (v.temp < R.hypoBelow) {
    v.coldHold = R.hypoLinger;
    v.effects.hypo = 1;
  } else if (R.hypoLinger > 0 && v.coldHold > 0) {
    v.coldHold = Math.max(0, v.coldHold - dt);
    v.effects.hypo = v.coldHold > 0 ? 1 : 0;
  } else {
    v.coldHold = 0;
    v.effects.hypo = 0;
  }
  if (v.temp > R.heatAbove) {
    v.heatHold = R.hypoLinger;
    v.effects.heat = 1;
  } else if (R.hypoLinger > 0 && (v.heatHold ?? 0) > 0) {
    v.heatHold = Math.max(0, (v.heatHold ?? 0) - dt);
    v.effects.heat = v.heatHold > 0 ? 1 : 0;
  } else {
    v.heatHold = 0;
    v.effects.heat = 0;
  }
  // Tier-1 warning flags (32.5 <= temp < 35.5 OR 38.5 < temp <= 40.5): zero HP/cap loss
  ev.coldWarn = v.temp < chillyAt && v.temp >= R.hypoBelow && !has(v, 'hypo');
  ev.heatWarn = v.temp > warmAt && v.temp <= R.heatAbove && !has(v, 'heat');
  // what takes life: hunger and thirst at nothing
  const hurt = (hp: number, why: VitalsEvents['why']): void => {
    if (safe) return;
    v.hp = Math.max(0, v.hp - hp);
    ev.hurt += hp;
    ev.why = why;
  };
  if (v.food <= 0) {
    v.ticks.starve += dt;
    if (v.ticks.starve >= R.starveEvery - 1e-6) {
      v.ticks.starve -= R.starveEvery;
      hurt(R.starveHp, 'starve');
    }
  } else v.ticks.starve = 0;
  if (v.water <= 0) {
    v.ticks.thirst += dt;
    if (v.ticks.thirst >= R.thirstEvery - 1e-6) {
      v.ticks.thirst -= R.thirstEvery;
      hurt(R.thirstHp, 'thirst');
    }
  } else v.ticks.thirst = 0;
  // Tier-2 extreme body temperature acute cap drain: (0.06 + 0.24 * sev) * hurtMul pts/s (instant stop indoors when warming/cooling)
  const warmingSafe = !!(inp.sheltered || inp.inAcCab || inp.hasFire) && !cold;
  const coolingSafe = !!(inp.sheltered || inp.inAcCab) && !hot;
  if (has(v, 'hypo') && !safe && !warmingSafe) {
    const sev = Math.max(0, Math.min(1, (R.hypoBelow - v.temp) / Math.max(0.5, R.hypoBelow - R.tempFloor)));
    const prevCap = healthOf(v, R);
    sap(v, (0.06 + 0.24 * sev) * hurtMul * dt, 'cold', ev, R);
    const actualDelta = Math.max(0, prevCap - healthOf(v, R));
    if (actualDelta > 0) v.thermalCapLoss = (v.thermalCapLoss ?? 0) + actualDelta;
  }
  if (has(v, 'heat') && !safe && !coolingSafe) {
    const sev = Math.max(0, Math.min(1, (v.temp - R.heatAbove) / Math.max(0.5, R.tempCeil - R.heatAbove)));
    const prevCap = healthOf(v, R);
    sap(v, (0.06 + 0.24 * sev) * hurtMul * dt, 'heat', ev, R);
    const actualDelta = Math.max(0, prevCap - healthOf(v, R));
    if (actualDelta > 0) v.thermalCapLoss = (v.thermalCapLoss ?? 0) + actualDelta;
  }
  // ill: health off now and then, and sick up the odd time (twice as often badly)
  if (ill && !safe) {
    const bad = has(v, 'sick2') ? 2 : 1;
    v.ticks.sick += dt;
    if (v.ticks.sick >= R.sickHpEvery / bad - 1e-6) {
      v.ticks.sick -= R.sickHpEvery / bad;
      sap(v, 1, 'sick', ev, R);
    }
    v.ticks.vomit = (v.ticks.vomit ?? 0) + dt;
    const every = bad === 2 ? R.vomitEvery * (2 / 3) : R.vomitEvery;
    if (v.ticks.vomit >= every - 1e-6) {
      v.ticks.vomit -= every;
      v.food = Math.max(0, v.food - R.vomitFood);
      v.water = Math.max(0, v.water - R.vomitWater);
      ev.vomit = true;
    }
  } else if (!ill) {
    v.ticks.sick = 0;
    v.ticks.vomit = 0;
  }
  // what gives back: passive HP regen (+1/min, paused while hurt/sick/hypo/heat); acute cap regens up to deathCap ONLY
  const dCap = deathCapOf(v, R);
  let cap = healthOf(v, R);
  if (v.cap !== undefined && v.cap > dCap) v.cap = dCap;
  if (v.hp > cap) v.hp = cap;
  clampThermalCapLoss(v, R);
  const blocked = has(v, 'hurt') || ill || has(v, 'hypo') || has(v, 'heat');
  if (m && m.hpRegen > 0 && !blocked && v.hp < cap) v.hp = Math.min(cap, v.hp + m.hpRegen * dt);
  if (!blocked && v.food > R.fedAbove && v.water > R.fedAbove && v.hp < cap) v.hp = Math.min(cap, v.hp + dt / R.regenEvery);
  // Isolated fast thermal acute-cap recovery indoors (15 s/pt) — never heals non-thermal cap loss (sick/poison/crash)
  const thermEvery = R.thermalRecoverEvery ?? thermalRecoverEvery;
  const thermLoss = v.thermalCapLoss ?? 0;
  const thermReady =
    thermLoss > 0 &&
    !!inp.sheltered &&
    !cold &&
    !hot &&
    !has(v, 'hypo') &&
    !has(v, 'heat') &&
    v.food >= R.wellAbove &&
    v.water >= R.wellAbove;
  if (thermReady && cap < dCap) {
    const recovered = Math.min(thermLoss, dCap - cap, dt / thermEvery);
    if (recovered > 0) {
      cap += recovered;
      v.cap = cap;
      const nextLoss = thermLoss - recovered;
      v.thermalCapLoss = nextLoss < 1e-9 ? 0 : nextLoss;
    }
  } else if (cap < dCap && v.food > R.wellAbove && v.water > R.wellAbove && !blocked && !cold && !hot) {
    v.cap = Math.min(dCap, cap + dt / R.wellEvery);
    clampThermalCapLoss(v, R);
  }
  // the effects run down
  for (const k of Object.keys(v.effects) as VitalEffect[]) {
    if (k === 'hypo' || k === 'heat') {
      if (!v.effects[k]) delete v.effects[k];
      continue;
    }
    v.effects[k] = Math.max(0, (v.effects[k] ?? 0) - dt);
    if (!v.effects[k]) delete v.effects[k];
  }
  if (v.hp <= 0 || healthOf(v, R) <= 0) {
    v.dead = true;
    ev.died = true;
  }
  return ev;
}

/**
 * Something eaten (food, pills): its food, life, optional water/temp deltas over gainOver seconds, its effect after.
 * Life written below nothing is poison (a deadly mushroom's ten): that much health off at once.
 */
export function eat(
  v: Vitals,
  food: number,
  hp: number,
  effect?: VitalEffect,
  R: VitalsRules = VITALS,
  extra?: { water?: number; temp?: number; cure?: boolean },
): VitalsEvents {
  const water = extra?.water ?? 0;
  const temp = extra?.temp ?? 0;
  if (food !== 0 || hp > 0 || water !== 0 || temp !== 0) {
    v.gains.push({ food, hp: Math.max(0, hp), water, temp, left: R.gainOver });
  }
  if (extra?.cure) cure(v);
  if (effect) add(v, effect);
  return hp < 0 ? poison(v, -hp, R) : { hurt: 0, why: '', sapped: 0, died: false };
}

/** a cooked dish eaten: its food, and what a good one mends — restoring BOTH deathCap & acute cap (+2 * stars) and life with it */
export function dine(v: Vitals, food: number, good: number, R: VitalsRules = VITALS): void {
  if (food > 0 || good > 0) v.gains.push({ food, hp: good, water: 0, temp: 0, cap: good, deathCap: good, left: R.gainOver });
}

/** health given back (a first-aid box): restores BOTH deathCap and acute cap */
export function mend(v: Vitals, cap: number, R: VitalsRules = VITALS): void {
  if (cap > 0) v.gains.push({ food: 0, hp: 0, water: 0, temp: 0, cap, deathCap: cap, left: R.gainOver });
}

/** poison (a deadly mushroom): health off at once. What it did (the events, as stepVitals gives them). */
export function poison(v: Vitals, cap: number, R: VitalsRules = VITALS): VitalsEvents {
  const ev: VitalsEvents = { hurt: 0, why: '', sapped: 0, died: false };
  if (v.dead || cap <= 0) return ev;
  sap(v, cap, 'poison', ev, R);
  if (healthOf(v, R) <= 0) {
    v.dead = true;
    ev.died = true;
  }
  return ev;
}

/** medicine: life at once (never over one's health), a warming over five seconds */
export function medicate(v: Vitals, hp: number, warm: number, R: VitalsRules = VITALS): void {
  const cap = healthOf(v, R);
  v.hp = Math.min(cap, v.hp + hp);
  if (hp > 0 && cap > 0 && v.hp >= cap * 0.96) v.hp = cap;
  if (warm > 0) v.gains.push({ food: 0, hp: 0, water: 0, temp: warm, left: R.gainOver });
  clampThermalCapLoss(v, R);
}

/**
 * Pure check before consuming a medicine item: returns a concise Chinese rejection message when
 * the player is already completely healthy for that medicine's effect (preventing wasted meds and
 * uncancelable consumption locks), or `null` when consuming the medicine is meaningful.
 */
export function medicineRejectWhy(
  v: Vitals,
  d: { readonly cat?: string; readonly heal?: { readonly hp: number; readonly cap?: number; readonly warm?: number; readonly treat?: boolean; readonly cure?: boolean } },
  R: VitalsRules = VITALS,
): string | null {
  if (d.cat !== 'med' || !d.heal) return null;
  const cap = healthOf(v, R);
  const dCap = deathCapOf(v, R);
  if (d.heal.cure) return has(v, 'sick1') || has(v, 'sick2') ? null : '现在很健康，不用吃药';
  if (d.heal.cap && d.heal.cap > 0) {
    return v.hp < cap - 1e-4 || has(v, 'hurt') || cap < dCap - 1e-4 || dCap < R.hpMax - 1e-4
      ? null
      : '现在很健康，不用吃药';
  }
  if (d.heal.treat) return v.hp < cap - 1e-4 || has(v, 'hurt') ? null : '没有外伤，不用包扎';
  if (d.heal.hp > 0) return v.hp < cap - 1e-4 || has(v, 'hurt') ? null : '现在很健康，不用吃药';
  if ((d.heal.warm ?? 0) > 0) {
    return v.temp >= R.heatAbove - 0.5 || has(v, 'heat') ? '现在很暖和，不用贴暖身贴' : null;
  }
  return null;
}

/** standard single-container volumes (L) used to scale drink burst buffs proportionally to actual litres drunk */
export const DRINK_REF_L: Readonly<Partial<Record<DrinkLiquid, number>>> = {
  soda: 0.33,
  cola: 0.33,
  energy: 0.55,
  coffee: 0.35,
  milk: 0.35,
  beer: 0.55,
};

/** proportional drink buff duration (s) for `litres` drunk: linearly scaled against DRINK_REF_L and clamped to [0, baseSec] */
export function drinkBuffDuration(liquid: DrinkLiquid, baseSec: number, litres: number): number {
  if (!(litres > 0) || !(baseSec > 0)) return 0;
  const ref = DRINK_REF_L[liquid] ?? 0.35;
  return Math.min(baseSec, baseSec * (litres / ref));
}

/** merge continuous drinking/eating gains into a matching recent bucket to prevent 240fps array/GC explosion */
function pushGain(v: Vitals, food: number, hp: number, water: number, temp: number, left: number): void {
  const tSign = Math.sign(temp);
  for (let i = v.gains.length - 1; i >= 0; i--) {
    const g = v.gains[i];
    if (!g.cap && g.left >= left * 0.72 && Math.sign(g.temp) === tSign) {
      g.food += food;
      g.hp += hp;
      g.water += water;
      g.temp += temp;
      g.left = Math.max(g.left, left);
      return;
    }
  }
  v.gains.push({ food, hp, water, temp, left });
}

/**
 * A drink: eight distinct liquids with distinct hydration, calories, instant temperature shifts, and secondary effects.
 * Burst status buffs (cool, speed, warm, sturdy) are granted via Buffs in ModGame.drank().
 */
export function drink(v: Vitals, liquid: DrinkLiquid, litres: number, R: VitalsRules = VITALS): void {
  if (litres <= 0) return;
  switch (liquid) {
    case 'water':
      pushGain(v, 0, 0, (litres / 0.1) * 10, -litres * R.drinkCool, R.gainOver);
      break;
    case 'soda':
      pushGain(v, litres * 18, 0, litres * 95, -litres * 6, R.gainOver);
      break;
    case 'cola':
      pushGain(v, litres * 30, 0, litres * 91, -litres * 3, R.gainOver);
      break;
    case 'energy':
      pushGain(v, litres * 9, 0, litres * 27, 0, R.gainOver);
      break;
    case 'coffee':
      pushGain(v, litres * COFFEE_FOOD, 0, (litres / 0.1) * COFFEE_QUENCH, litres * COFFEE_WARM_C, R.gainOver);
      break;
    case 'milk':
      pushGain(v, litres * MILK_FOOD, 0, litres * MILK_WATER, 0, R.gainOver);
      break;
    case 'beer':
      pushGain(v, litres * 22, 0, litres * 36, 0, R.gainOver);
      add(v, 'drunk', 15);
      break;
    case 'spirit':
    case 'alcohol':
      pushGain(v, litres * 5, 0, -litres * 5, 0, R.gainOver);
      add(v, 'drunk', 25);
      break;
  }
}

/** sleep mechanic removed (2026-11-27): never sleepy */
export function sleepy(_v: Vitals, _R: VitalsRules = VITALS): boolean {
  return false;
}

/** what coffee gives back of energy a litre (a mug of a quarter litre: 40), and how long it keeps one awake */
export const COFFEE_ENERGY = 160;

/**
 * Hurt by the world (a fall, a crash, a thorn): life off at once, and over 8 of it one is hurt (受伤) for five
 * minutes. What it did (the events, as stepVitals gives them).
 */
export function injure(v: Vitals, hp: number, why: 'fall' | 'crash' | 'thorn'): VitalsEvents {
  const ev: VitalsEvents = { hurt: 0, why: '', sapped: 0, died: false };
  if (v.dead || hp <= 0 || (v.spawnSafe ?? 0) > 0) return ev;
  v.hp = Math.max(0, v.hp - hp);
  ev.hurt = hp;
  ev.why = why;
  if (hp > 8) add(v, 'hurt');
  if (v.hp <= 0) {
    v.dead = true;
    ev.died = true;
  }
  return ev;
}

/** what a fall from so high (m) takes off (Nomad Drive's: nothing under 6 m, 5 to 100 up to 25 m, the end over it) */
export function fallDamage(m: number): number {
  if (m < 6) return 0;
  if (m >= 25) return 1000;
  return 5 + ((m - 6) / 19) * 95;
}

/** what a crash at so fast (m/s, into what it hit) takes off one sitting in it: 1 at 6 m/s to 15 at 20, more beyond */
export function crashDamage(ms: number): number {
  if (ms < 6) return 0;
  if (ms <= 20) return 1 + ((ms - 6) / 14) * 14;
  return 15 + (ms - 20) * 2.5;
}

/** a thorn (a cactus, a thorny bush brushed against) */
export const THORN_HP = 3;

/** life given back by a medicine that also ends being hurt (a bandage, painkillers) */
export function treat(v: Vitals, hp: number, R: VitalsRules = VITALS): void {
  const cap = healthOf(v, R);
  v.hp = Math.min(cap, v.hp + hp);
  if (hp > 0 && cap > 0 && v.hp >= cap * 0.96) v.hp = cap;
  delete v.effects.hurt;
}

/**
 * A sleep of so many hours (a bed, a seat): energy full, health back by the rules' two an hour (five lying in a
 * bed) and life with it as it comes back awake, hunger and thirst at half their pace for the while (asleep), what
 * lasts a while run on by it. The game moves its clock on.
 */
export function sleep(v: Vitals, hours: number, R: VitalsRules = VITALS, secondsPerHour = 100, bed = false): void {
  if (v.dead || hours <= 0) return;
  const s = hours * secondsPerHour;
  v.energy = 100;
  const healthy = !has(v, 'hurt') && !has(v, 'sick1') && !has(v, 'sick2') && v.food >= 30 && v.water >= 30;
  const share = Math.min(1, Math.max(0, hours) / 4);
  if (healthy && bed && share > 0) v.deathCap = Math.min(R.hpMax, deathCapOf(v, R) + Math.round(12 * share * 10) / 10);
  const dCap = deathCapOf(v, R);
  if (healthy) {
    v.cap = Math.min(dCap, healthOf(v, R) + (bed ? R.sleepCapBed : R.sleepCap) * hours);
    v.hp = Math.min(v.cap, v.hp + 4 * hours);
    clampThermalCapLoss(v, R);
  }
  const foodFloor = Math.min(v.food, 15);
  const waterFloor = Math.min(v.water, 15);
  v.food = Math.max(foodFloor, v.food - R.foodDrain * 0.5 * s);
  v.water = Math.max(waterFloor, v.water - R.waterDrain * 0.5 * s);
  v.stamina = R.staminaMax;
  for (const k of Object.keys(v.effects) as VitalEffect[]) {
    if (k === 'hypo' || k === 'heat' || k === 'hurt' || k === 'sick1' || k === 'sick2') continue;
    v.effects[k] = Math.max(0, (v.effects[k] ?? 0) - s);
    if (!v.effects[k]) delete v.effects[k];
  }
}

/** how long a sleep lasts to be rested from where one is (h): eight from nothing in a seat, six in a bed, never under two */
export function sleepHours(v: Vitals, bed = false): number {
  return Math.max(2, Math.round(((bed ? 6 : 8) * (100 - (v.energy ?? 100))) / 100));
}

/** what a litre of milk feeds and quenches */
export const MILK_FOOD = 25;
export const MILK_WATER = 35;

/** medicine that settles the stomach: what was bad eaten is over */
export function cure(v: Vitals): void {
  delete v.effects.sick1;
  delete v.effects.sick2;
  v.ticks.sick = 0;
  v.ticks.vomit = 0;
}

/** what coffee quenches a tenth of a litre (0.35L mug = +25 water), feeds per litre (+5/mug), and warms per litre (+2.5°C/mug) */
export const COFFEE_QUENCH = 7.15;
export const COFFEE_FOOD = 14.3;
export const COFFEE_WARM_C = 7.2;

/** a first-aid box carried when one falls (Branch A): immune to -20% deathCap penalty, safe emergency revival */
export function revive(v: Vitals, hp: number, R: VitalsRules = VITALS): void {
  v.dead = false;
  const dCap = deathCapOf(v, R);
  const floorHp = Math.max(40, hp);
  v.cap = Math.min(dCap, Math.max(healthOf(v, R), floorHp));
  v.thermalCapLoss = 0;
  v.hp = Math.min(v.cap, floorHp);
  v.energy = Math.max(v.energy ?? 100, 50);
  v.food = Math.max(v.food, 40);
  v.water = Math.max(v.water, 40);
  v.temp = R.tempNormal;
  v.coldHold = 0;
  v.heatHold = 0;
  v.spawnSafe = 5;
  v.effects = {};
  v.gains = [];
}

/**
 * Dual-track soft death revival (Branch B, D11): subtracts `penalty` (default 20) from `deathCap`.
 * If `deathCap > 0`, revives safely with `cap = deathCap`, `hp = max(15, round(deathCap * 0.75))`,
 * `food/water >= 40`, `temp = 37.5°C`, negative effects cleared, and 5 s post-revive protection.
 * If `deathCap <= 0`, returns `survived: false` so the formal DeathCard (Game Over) opens.
 */
export function softRevive(v: Vitals, penalty = 20, R: VitalsRules = VITALS): { survived: boolean; deathCap: number; hp: number } {
  const nextDeathCap = Math.max(0, Math.round(deathCapOf(v, R) - Math.max(0, penalty)));
  v.deathCap = nextDeathCap;
  if (nextDeathCap <= 0) {
    v.cap = 0;
    v.thermalCapLoss = 0;
    v.hp = 0;
    v.dead = true;
    return { survived: false, deathCap: 0, hp: 0 };
  }
  v.dead = false;
  v.cap = nextDeathCap;
  v.thermalCapLoss = 0;
  v.hp = Math.min(nextDeathCap, Math.max(15, Math.round(nextDeathCap * 0.75)));
  v.energy = Math.max(v.energy ?? 100, 60);
  v.food = Math.max(v.food, 40);
  v.water = Math.max(v.water, 40);
  v.temp = R.tempNormal;
  v.coldHold = 0;
  v.heatHold = 0;
  v.spawnSafe = 5;
  v.effects = {};
  v.gains = [];
  return { survived: true, deathCap: nextDeathCap, hp: v.hp };
}

/** how fast one goes on foot (a share of the usual): quicker on an energy drink, slower frozen, heat-struck, hurt (unless painkillers active), never under 35 % */
export function speedFactor(v: Vitals): number {
  let k = 1;
  if (has(v, 'energy')) k *= 1.5;
  if (has(v, 'hypo')) k *= 0.75;
  if (has(v, 'heat')) k *= 0.85;
  // (hurt: a limp — suppressed by med_pain_2 without curing the underlying wound!)
  if (has(v, 'hurt') && !has(v, 'pain')) k *= 0.85;
  return Math.max(0.35, k);
}

/** may one sprint now */
export function canSprint(v: Vitals): boolean {
  return v.stamina > 0.5;
}

/** how the body feels the air, for the screen: 冷 and 热 before it does harm, 冻僵 and 中暑 when it does */
export function feels(v: Vitals, R: VitalsRules = VITALS): '' | 'chilly' | 'frozen' | 'warm' | 'heat' {
  if (has(v, 'hypo')) return 'frozen';
  if (has(v, 'heat')) return 'heat';
  if (v.temp < (R.chillyBelow ?? chillyBelow)) return 'chilly';
  if (v.temp > (R.warmAbove ?? warmAbove)) return 'warm';
  return '';
}

/**
 * Whether health-cap drain (`ev.sapped > 0`) should play a hurt audio cue.
 * Continuous thermal drains (`'heat'` / `'cold'`) stay strictly silent (visual HUD only) to eliminate
 * 60–240 fps stacked pain-voice spam; discrete non-thermal drains (`'sick'`, `'poison'`) throttle by `cooldownS`.
 */
export function shouldPlaySapAudio(capWhy: string | undefined, now: number, lastAt: number, cooldownS = 1.5): boolean {
  if (capWhy === 'heat' || capWhy === 'cold') return false;
  return now - lastAt >= cooldownS;
}
