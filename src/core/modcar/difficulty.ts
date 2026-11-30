/**
 * Single baseline difficulty ('standard' · 标准公路), structured cleanly for future preset expansion.
 * `hunger`/`thirst` mirror `vitals` for clean compatibility.
 * Pure data and maths.
 */
import type { Text } from './types';
import { VITALS, type VitalsRules } from './vitals';

export type Difficulty = 'standard';

export const DIFFICULTIES: readonly Difficulty[] = ['standard'];

export interface DifficultyDef {
  id: Difficulty;
  name: Text;
  /** what it is like, a short description line */
  line: Text;
  /** metabolic hunger/thirst rate multiplier (mirrors `hunger` & `thirst`) */
  vitals: number;
  hunger: number;
  thirst: number;
  /** cold & heat body-temp rate multiplier */
  cold: number;
  /** damage / acute cap drain multiplier from hunger, thirst, extreme temp, sickness & crashes */
  hurt: number;
  /** how much the road gives (food, drink, fuel, coolant, medicine, kits): times this */
  supply: number;
  /** how fast a vehicle's engine, tyres, radiator & cold battery wear: times this */
  wear: number;
  /** food perishing speed multiplier */
  perish: number;
  /** permanent deathCap loss per soft death (standard = 20 -> 5 lives) */
  deathCapLoss: number;
  /** emergency roadside rescue cooldown in km (Infinity = disabled) */
  rescueCooldownKm: number;
  /** needs.ts dynamic supply clamp bounds [needsLo, needsHi] */
  needsLo: number;
  needsHi: number;
}

export const DIFFICULTY: Record<Difficulty, DifficultyDef> = {
  standard: {
    id: 'standard',
    name: { zh: '标准公路', en: 'Standard' },
    line: { zh: '基准体验：前期轻松，后期靠自给与维保突围', en: 'The baseline road trip: scavenge early, self-sustain late' },
    vitals: 1,
    hunger: 1,
    thirst: 1,
    cold: 1,
    hurt: 1,
    supply: 1,
    wear: 1,
    perish: 1,
    deathCapLoss: 20,
    rescueCooldownKm: 25,
    needsLo: 0.7,
    needsHi: 1.35,
  },
};

/** coerce any saved or requested difficulty value (including legacy presets) to the single baseline difficulty */
export function difficultyOf(_v: unknown): Difficulty {
  return 'standard';
}

/** the body's rules at a difficulty */
export function vitalsRules(d: Difficulty, base: VitalsRules = VITALS): VitalsRules {
  const f = DIFFICULTY[d];
  if (f.vitals === 1 && f.hunger === 1 && f.thirst === 1 && f.cold === 1 && f.hurt === 1) return base;
  return {
    ...base,
    foodDrain: base.foodDrain * f.hunger,
    waterDrain: base.waterDrain * f.thirst,
    tempLoss: base.tempLoss * f.cold,
    heatGain: base.heatGain * f.cold,
    coldMul: f.cold,
    hurtMul: f.hurt,
    starveHp: base.starveHp * f.hurt,
    thirstHp: base.thirstHp * f.hurt,
    hypoHp: base.hypoHp * f.hurt,
    sickHpEvery: base.sickHpEvery / f.hurt,
  };
}
