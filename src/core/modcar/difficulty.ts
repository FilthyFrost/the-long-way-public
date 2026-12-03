/**
 * Three real gameplay difficulties (Milestone 3 §3.5):
 *  - 'relaxed'  (轻松公路): 1.35× supply, 0.75× drain/wear/perish, 15 km rescue cooldown, 0 max-HP death penalty
 *  - 'standard' (标准公路): 1.00× baseline experience, 12 km rescue cooldown (no 50 km cutoff), [0.45, 1.45] dynamic pity band, -20 death cap loss
 *  - 'hard'     (荒野挑战): 0.72× supply, 1.30× drain/wear/perish, 30 km rescue cooldown, -25 death cap loss
 * Pure data and maths (Gate L0: core-purity.test.ts).
 */
import type { Text } from './types';
import { VITALS, type VitalsRules } from './vitals';

export type Difficulty = 'relaxed' | 'standard' | 'hard';

export const DIFFICULTIES: readonly Difficulty[] = ['relaxed', 'standard', 'hard'];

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
  /** permanent deathCap loss per soft death (standard = 20 -> 5 lives; relaxed = 0) */
  deathCapLoss: number;
  /** emergency roadside rescue cooldown in km (Infinity = disabled) */
  rescueCooldownKm: number;
  /** needs.ts dynamic supply clamp bounds [needsLo, needsHi] */
  needsLo: number;
  needsHi: number;
}

export const DIFFICULTY: Record<Difficulty, DifficultyDef> = {
  relaxed: {
    id: 'relaxed',
    name: { zh: '轻松公路', en: 'Relaxed' },
    line: { zh: '补给充裕 · 消耗缓和 · 复活不扣上限', en: 'Plentiful supply · Gentle drain · No cap loss' },
    vitals: 0.75,
    hunger: 0.75,
    thirst: 0.75,
    cold: 0.75,
    hurt: 0.65,
    supply: 1.35,
    wear: 0.75,
    perish: 0.75,
    deathCapLoss: 0,
    rescueCooldownKm: 15,
    needsLo: 0.85,
    needsHi: 1.5,
  },
  standard: {
    id: 'standard',
    name: { zh: '标准公路', en: 'Standard' },
    line: { zh: '均衡补给 · 完整生存与维保节奏', en: 'Balanced supply · Full survival & wrenching' },
    vitals: 1,
    hunger: 1,
    thirst: 1,
    cold: 1,
    hurt: 1,
    supply: 1,
    wear: 1,
    perish: 1,
    deathCapLoss: 20,
    rescueCooldownKm: 12,
    needsLo: 0.45,
    needsHi: 1.45,
  },
  hard: {
    id: 'hard',
    name: { zh: '荒野挑战', en: 'Hardcore' },
    line: { zh: '补给紧缺 · 消耗严苛 · 高压生存', en: 'Scarce supply · Harsh drain · High pressure' },
    vitals: 1.3,
    hunger: 1.3,
    thirst: 1.3,
    cold: 1.35,
    hurt: 1.35,
    supply: 0.72,
    wear: 1.3,
    perish: 1.3,
    deathCapLoss: 25,
    rescueCooldownKm: 30,
    needsLo: 0.55,
    needsHi: 1.15,
  },
};

/** normalize any saved, URL, or legacy difficulty id into one of the three active difficulties */
export function difficultyOf(v: unknown): Difficulty {
  if (v === 'relaxed' || v === 'easy' || v === 'leisure') return 'relaxed';
  if (v === 'hard' || v === 'hardcore') return 'hard';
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
