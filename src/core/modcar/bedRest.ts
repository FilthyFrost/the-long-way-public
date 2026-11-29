/**
 * Pure-math Minecraft-style sleep & daytime rapid-heal rules (Pillar 5):
 *   - Night hours [19:00–05:30]: lying still for 5.0 s smoothly closes dual eyelids
 *     with gentle drowsy micro-blinks, advances world time to 06:00 dawn, safely
 *     restores HP to cap & body temperature to 37.0 °C while protecting food/water
 *     with a >= 15 floor so sleeping can NEVER kill the player.
 *   - Daytime hours [05:30–19:00]: never skips to night; heals rapidly at +12 HP/s
 *     up to health cap with mild food/water cost (pausing if either drops below 15).
 *   - Pre-check guards (moving vehicle, steep slope, water, large held item, night
 *     starvation/dehydration) and 5-candidate collision-free stand-up solver offsets.
 *
 * Pure data and maths: zero Three.js, zero DOM, zero src/game imports.
 */
import type { Text } from './types';
import { healthOf, VITALS, type VitalEffect, type Vitals, type VitalsRules } from './vitals';

export const BED_REST = {
  /** Night sleep window start hour (19:00). */
  nightStart: 19.0,
  /** Night sleep window end hour (05:30). */
  nightEnd: 5.5,
  /** Target dawn hour when full night sleep completes (06:00). */
  dawnHour: 6.0,
  /** Seconds lying still required to complete night sleep. */
  sleepHoldS: 5.0,
  /** Duration of golden dawn eye-opening fade (s). */
  dawnFadeS: 1.0,
  /** Duration of smooth eye-opening reverse fade on cancel/interrupt (s). */
  cancelFadeS: 0.35,
  /** Daytime rapid-heal rate (HP / s). */
  dayHealPerS: 12.0,
  /** Daytime rapid-heal food & water cost per second while actively healing. */
  dayCostPerS: 0.35,
  /** Minimum food/water floor preserved during sleep settlement and daytime heal. */
  safeFloor: 15,
  /** Night sleep entry threshold: food or water <= 5 blocks sleep with a warning. */
  minNeedNight: 5,
  /** Maximum vehicle speed allowed to lie down (km/h). */
  maxEnterKmh: 3,
  /** Vehicle speed that forces immediate stand-up if rolling begins (km/h). */
  autoStandKmh: 8,
  /** Maximum bed/cot tilt angle allowed to lie down (deg). */
  maxSlopeDeg: 25,
  /** Gentle food drain per slept hour (clamped by safeFloor). */
  nightFoodPerHour: 1.8,
  /** Gentle water drain per slept hour (clamped by safeFloor). */
  nightWaterPerHour: 2.2,
  /** Gentle health-cap recovery per slept hour in bed. */
  nightCapPerHour: 3.0,
} as const;

export interface BedRestCheck {
  kmh: number;
  slopeDeg: number;
  inWater: boolean;
  holdingLarge: boolean;
  isNight: boolean;
  food: number;
  water: number;
}

export type BedRestCheckResult = { ok: true } | { ok: false; why: Text };

/** Normalize any clock hour into [0, 24). */
function normHour(hour: number): number {
  const h = hour % 24;
  return h < 0 ? h + 24 : h;
}

/** True when `hour` falls in the night sleep window [19:00, 24:00) ∪ [00:00, 05:30). */
export function isNightHour(hour: number): boolean {
  const h = normHour(hour);
  return h >= BED_REST.nightStart || h < BED_REST.nightEnd;
}

/**
 * Hours from `nowHour` forward until `dawnHour` (default 06:00).
 * Handles midnight wrap cleanly and clamps wraps > 14 h to 0 so crossing 05:30/06:00
 * during the 5-second sleep hold NEVER skips an extra 24 hours.
 */
export function hoursUntilDawn(nowHour: number, dawnHour: number = BED_REST.dawnHour): number {
  const now = normHour(nowHour);
  const target = normHour(dawnHour);
  const h = normHour(target - now);
  return h > 14 ? 0 : h;
}

/**
 * Smooth 0..1 eyelid closing progress over `holdS` (5.0 s) with two gentle drowsy
 * micro-blinks near 1.3 s and 2.9 s. Monotonically lands on 0 at <= 0 and 1 at >= holdS.
 */
export function eyelidProgress(stillT: number, holdS: number = BED_REST.sleepHoldS): number {
  if (stillT <= 0 || holdS <= 0) return 0;
  if (stillT >= holdS) return 1;
  const u = stillT / holdS;
  const base = u * u * (3 - 2 * u);
  const rampIn = Math.min(1, stillT / 0.25);
  const b1 = Math.exp(-(((stillT - 1.3) / 0.22) ** 2));
  const b2 = Math.exp(-(((stillT - 2.9) / 0.24) ** 2));
  const blink = (0.14 * b1 + 0.11 * b2) * (1 - base) * rampIn;
  return Math.max(0, Math.min(1, base + blink));
}

/**
 * Pre-entry safety check before lying down on a cot or building bed.
 * Every zh message obeys p4_words (<= 10 chars, no parentheses, colons, or ' · ').
 */
export function preCheckBedRest(inp: BedRestCheck): BedRestCheckResult {
  if (inp.kmh > BED_REST.maxEnterKmh) return { ok: false, why: { zh: '停车后再躺', en: 'Stop the vehicle first' } };
  if (inp.inWater) return { ok: false, why: { zh: '水中不能躺', en: 'Cannot lie down in water' } };
  if (inp.slopeDeg > BED_REST.maxSlopeDeg) return { ok: false, why: { zh: '放平后再躺', en: 'Place on level ground' } };
  if (inp.holdingLarge) return { ok: false, why: { zh: '先放下东西', en: 'Put down what you are holding' } };
  if (inp.isNight && (inp.food <= BED_REST.minNeedNight || inp.water <= BED_REST.minNeedNight)) {
    return { ok: false, why: { zh: '先吃喝再睡', en: 'Eat and drink before sleeping' } };
  }
  return { ok: true };
}

/**
 * Safe night-sleep vitals settlement upon reaching dawn:
 *   - gently restores a portion of health-cap loss
 *   - restores HP to cap and warms/normalises temp to 37.0 °C
 *   - drains food & water gently per hour, clamping each to never drop below
 *     `Math.min(prev, safeFloor)` (i.e. >= 15 if previously >= 15, never worse if < 15)
 *   - NEVER kills the player during sleep
 */
export function settleNightRest(
  body: Vitals,
  hours: number,
  R: VitalsRules = VITALS,
): { capBefore: number; capAfter: number; hpRestored: number } {
  const capBefore = healthOf(body, R);
  if (body.dead) return { capBefore, capAfter: capBefore, hpRestored: 0 };
  const h = Math.max(0, Math.min(14, hours));
  const capAfter = Math.min(R.hpMax, capBefore + BED_REST.nightCapPerHour * h);
  const hpBefore = body.hp;
  body.cap = capAfter;
  body.hp = capAfter;
  body.temp = 37.0;
  body.stamina = R.staminaMax;
  body.energy = 100;
  body.coldHold = 0;
  body.heatHold = 0;
  delete body.effects.hypo;
  delete body.effects.heat;

  const foodFloor = Math.min(body.food, BED_REST.safeFloor);
  const waterFloor = Math.min(body.water, BED_REST.safeFloor);
  body.food = Math.max(foodFloor, body.food - BED_REST.nightFoodPerHour * h);
  body.water = Math.max(waterFloor, body.water - BED_REST.nightWaterPerHour * h);

  const elapsedS = h * 100;
  for (const k of Object.keys(body.effects) as VitalEffect[]) {
    if (k === 'hypo' || k === 'heat') continue;
    body.effects[k] = Math.max(0, (body.effects[k] ?? 0) - elapsedS);
    if (!body.effects[k]) delete body.effects[k];
  }
  return { capBefore, capAfter, hpRestored: Math.max(0, body.hp - hpBefore) };
}

/**
 * Step daytime rapid-heal while lying down (+12 HP/s up to health cap).
 * Drains food & water mildly (-0.35 / s) and pauses cleanly if either is < 15.
 */
export function stepDayHeal(
  body: Vitals,
  dt: number,
  R: VitalsRules = VITALS,
): { healed: number; full: boolean; hungry: boolean } {
  const cap = healthOf(body, R);
  if (body.dead || dt <= 0) return { healed: 0, full: body.hp >= cap - 1e-4, hungry: false };
  if (body.hp >= cap - 1e-4) {
    body.hp = cap;
    return { healed: 0, full: true, hungry: false };
  }
  if (body.food < BED_REST.safeFloor || body.water < BED_REST.safeFloor) {
    return { healed: 0, full: false, hungry: true };
  }
  const before = body.hp;
  body.hp = Math.min(cap, body.hp + BED_REST.dayHealPerS * dt);
  const healed = Math.max(0, body.hp - before);
  const cost = BED_REST.dayCostPerS * dt;
  body.food = Math.max(0, body.food - cost);
  body.water = Math.max(0, body.water - cost);
  const full = body.hp >= cap - 1e-4;
  if (full) body.hp = cap;
  return { healed, full, hungry: false };
}

/**
 * Five ordered world-space stand-up candidate positions around a bed/cot:
 *   +right, -right, +front, -front, center
 * Matches Loose/SiteObject yaw basis: side = (cos yaw, sin yaw), length = (-sin yaw, cos yaw).
 */
export function standCandidates(
  cx: number,
  cz: number,
  yaw: number,
  halfW: number,
  halfL: number,
): { x: number; z: number }[] {
  const rx = Math.cos(yaw);
  const rz = Math.sin(yaw);
  const fx = -Math.sin(yaw);
  const fz = Math.cos(yaw);
  const pad = 0.45;
  const side = halfW + pad;
  const end = halfL + pad;
  return [
    { x: cx + rx * side, z: cz + rz * side },
    { x: cx - rx * side, z: cz - rz * side },
    { x: cx + fx * end, z: cz + fz * end },
    { x: cx - fx * end, z: cz - fz * end },
    { x: cx, z: cz },
  ];
}
