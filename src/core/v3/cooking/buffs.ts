/**
 * Timed status buffs: six tangible, gameplay-wired, HUD-visible burst buffs.
 *   speed  — sprint/walk speed boost + faster stamina recovery
 *   sturdy — carry heavy furniture & engines with zero slowdown, sprint & jump enabled, +carry speed
 *   warm   — cold comfort bonus + gentle body warming
 *   cool   — heat comfort bonus + slower hot-air thirst + gentle body cooling
 *   hearty — slower hunger drain + steady passive HP regen
 *   lucky  — higher foraging double-yield chance + wider fishing strike window & catch luck
 *
 * Pure: no Three, no DOM, no clock of its own.
 */
import type { BodyMods } from '../../modcar/vitals';
import type { Text } from '../contracts/base';
import { BUFF_IDS, type BuffId } from './types';

export type BuffSlot = 'meal' | 'drink' | 'other';

export interface BuffDef {
  readonly id: BuffId;
  readonly name: Text;
  /** short badge text on HUD */
  readonly short: Text;
  /** badge accent color */
  readonly color: string;
  readonly blurb: Text;
}

export const BUFFS: Readonly<Record<BuffId, BuffDef>> = {
  speed: { id: 'speed', name: { zh: '疾风加速', en: 'Swift' }, short: { zh: '疾风', en: 'Swift' }, color: '#f5d04a', blurb: { zh: '脚步飞快，体力回复变快。', en: 'Faster movement and quicker stamina recovery.' } },
  sturdy: { id: 'sturdy', name: { zh: '大力士', en: 'Mighty' }, short: { zh: '大力士', en: 'Mighty' }, color: '#ff964a', blurb: { zh: '搬冰箱家具和引擎健步如飞，还能跑跳！', en: 'Carry heavy furniture and engines at full speed with sprint and jump.' } },
  warm: { id: 'warm', name: { zh: '暖身抗寒', en: 'Warm' }, short: { zh: '暖身', en: 'Warm' }, color: '#ff6a4a', blurb: { zh: '身子暖烘烘，雪地寒夜不怕冻。', en: 'Warm inside: strong cold resistance and warming.' } },
  cool: { id: 'cool', name: { zh: '冰爽降温', en: 'Cool' }, short: { zh: '降温', en: 'Cool' }, color: '#6fd4ff', blurb: { zh: '清凉防中暑，炎热时口渴减半。', en: 'Cools the body, resists heatstroke and slows hot-air thirst.' } },
  hearty: { id: 'hearty', name: { zh: '耐饿持久', en: 'Hearty' }, short: { zh: '耐饿', en: 'Hearty' }, color: '#8de87a', blurb: { zh: '不容易饿，还慢慢回复生命。', en: 'Hunger drains much slower with steady health regen.' } },
  lucky: { id: 'lucky', name: { zh: '幸运星', en: 'Lucky' }, short: { zh: '幸运', en: 'Lucky' }, color: '#6ef0b4', blurb: { zh: '钓鱼起竿更容易，野外采集更易出双份！', en: 'Wider fishing strike window and higher chance of double forage yields.' } },
};

/** strength-1 effect magnitudes read by vitals, player movement, forage, and fishing */
export const BUFF_WORTH = {
  /** movement speed bonus per strength: 1.0 -> 1.25x, 1.2 -> 1.30x, 2.0 -> 1.50x */
  speed: 0.25,
  /** stamina recovery bonus per strength under speed buff */
  speedStamina: 0.5,
  /** extra carry speed boost when holding a heavy object under sturdy buff */
  sturdyCarry: 0.18,
  /** cold comfort degrees per strength */
  warm: 8,
  /** gentle warming rate (°C/s) toward 37.5°C when cold */
  warmRate: 0.08,
  /** heat line bonus degrees per strength */
  coolHeatLine: 6,
  /** hot-air thirst drain multiplier reduction per strength */
  coolThirstCut: 0.45,
  /** gentle cooling rate (°C/s) toward 37.5°C when hot */
  coolRate: 0.08,
  /** hunger drain reduction per strength */
  heartyFoodCut: 0.35,
  /** passive HP regen per second per strength */
  heartyRegen: 0.25,
  /** extra double-yield chance in foraging per strength */
  lucky: 0.25,
  /** fishing strike window expansion per strength */
  luckyStrike: 0.35,
} as const;

export const MEAL_PLACES = 3;
export const DRINK_PLACES = 2;

export interface ActiveBuff {
  id: BuffId;
  left: number;
  /** initial / refreshed duration (s) for exact cooldown ring progress and VFX decay */
  total: number;
  strength: number;
  slot: BuffSlot;
  /** monotonic activation/refresh sequence number (highest = most recently triggered buff) */
  seq: number;
}

/** what the save keeps */
export type BuffsSave = { id: string; left: number; total?: number; k: number; slot: BuffSlot; seq?: number }[];

/** migrate retired legacy buff ids from older saves */
const LEGACY_BUFF: Readonly<Record<string, BuffId>> = {
  vigor: 'speed',
  hydrated: 'cool',
  steady: 'lucky',
  keen: 'lucky',
  quiet: 'lucky',
};

function normalizeBuffId(raw: string): BuffId | null {
  if ((BUFF_IDS as readonly string[]).includes(raw)) return raw as BuffId;
  return LEGACY_BUFF[raw] ?? null;
}

export class Buffs {
  private readonly list: ActiveBuff[] = [];
  private seqCounter = 0;

  /** Grant a buff for `seconds` in a slot. Same buff refreshes seq (newest VFX), keeps longer time & higher strength, and upgrades drink->meal slot. */
  add(id: BuffId, seconds: number, slot: BuffSlot, strength = 1): BuffId | null {
    if (!(seconds > 0) || !BUFFS[id]) return null;
    for (const a of this.list) {
      if (a.id !== id) continue;
      if (seconds >= a.left) {
        a.left = seconds;
        a.total = seconds;
      } else {
        a.total = Math.max(a.total, a.left);
      }
      if (strength > a.strength) a.strength = strength;
      if (a.slot === 'drink' && slot !== 'drink') a.slot = slot;
      a.seq = ++this.seqCounter;
      return null;
    }
    let out: BuffId | null = null;
    const places = slot === 'meal' ? MEAL_PLACES : slot === 'drink' ? DRINK_PLACES : Infinity;
    let same = 0;
    let oldest = -1;
    for (let i = 0; i < this.list.length; i++) {
      if (this.list[i].slot !== slot) continue;
      same++;
      if (oldest < 0 || this.list[i].left < this.list[oldest].left) oldest = i;
    }
    if (same >= places && oldest >= 0) {
      out = this.list[oldest].id;
      this.list.splice(oldest, 1);
    }
    this.list.push({ id, left: seconds, total: seconds, strength, slot, seq: ++this.seqCounter });
    return out;
  }

  /**
   * Extend a buff by `addSec` up to `maxSec` (bounded additive duration for continuous sipping).
   * Never shrinks an already-longer active buff (e.g. a meal buff), upgrades drink->meal slot,
   * and allocates nothing while updating an existing active buff.
   */
  extend(id: BuffId, addSec: number, maxSec: number, slot: BuffSlot, strength = 1): BuffId | null {
    if (!(addSec > 0) || !(maxSec > 0) || !BUFFS[id]) return null;
    for (let i = 0; i < this.list.length; i++) {
      const a = this.list[i];
      if (a.id !== id) continue;
      const cap = Math.max(a.left, maxSec);
      a.left = Math.min(cap, a.left + addSec);
      a.total = Math.max(a.total, a.left);
      if (strength > a.strength) a.strength = strength;
      if (a.slot === 'drink' && slot !== 'drink') a.slot = slot;
      a.seq = ++this.seqCounter;
      return null;
    }
    return this.add(id, Math.min(maxSec, addSec), slot, strength);
  }

  /** Step remaining timers; allocates nothing while none expire. */
  step(dt: number): number {
    if (!(dt > 0)) return 0;
    let ended = 0;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const a = this.list[i];
      a.left -= dt;
      if (a.left <= 0) {
        this.list.splice(i, 1);
        ended++;
      }
    }
    return ended;
  }

  strength(id: BuffId): number {
    for (let i = 0; i < this.list.length; i++) if (this.list[i].id === id) return this.list[i].strength;
    return 0;
  }

  left(id: BuffId): number {
    for (let i = 0; i < this.list.length; i++) if (this.list[i].id === id) return this.list[i].left;
    return 0;
  }

  /** Most recently activated or refreshed active buff (zero allocations; null when none active) */
  latest(): Readonly<ActiveBuff> | null {
    let best: ActiveBuff | null = null;
    for (let i = 0; i < this.list.length; i++) {
      const a = this.list[i];
      if (!best || a.seq > best.seq) best = a;
    }
    return best;
  }

  get count(): number {
    return this.list.length;
  }

  at(i: number): BuffId {
    return this.list[i].id;
  }

  /** readonly view of all active buffs (no allocation) */
  entries(): readonly Readonly<ActiveBuff>[] {
    return this.list;
  }

  clear(): void {
    this.list.length = 0;
  }

  snapshot(): BuffsSave | undefined {
    return this.list.length
      ? this.list.map((a) => ({
          id: a.id,
          left: Math.round(a.left * 10) / 10,
          total: Math.round(a.total * 10) / 10,
          k: a.strength,
          slot: a.slot,
          seq: a.seq,
        }))
      : undefined;
  }

  restore(s: BuffsSave | null | undefined): void {
    this.list.length = 0;
    this.seqCounter = 0;
    if (!Array.isArray(s)) return;
    // Restore in saved seq order so relative recency is preserved
    const ordered = [...s].sort((a, b) => (a?.seq ?? 0) - (b?.seq ?? 0));
    for (const a of ordered) {
      if (!a || !(a.left > 0) || !Number.isFinite(a.left)) continue;
      const id = normalizeBuffId(String(a.id));
      if (!id) continue;
      const slot: BuffSlot = a.slot === 'meal' || a.slot === 'drink' ? a.slot : 'other';
      const k = a.k > 0 && Number.isFinite(a.k) ? a.k : 1;
      const total = a.total && Number.isFinite(a.total) && a.total >= a.left ? a.total : a.left;
      this.add(id, a.left, slot, k);
      const added = this.list.find((x) => x.id === id);
      if (added) added.total = total;
    }
  }
}

/** movement speed multiplier contributed by active buffs (1.0 when none) */
export function speedBuffFactor(b: Buffs): number {
  const s = b.strength('speed');
  if (s <= 0) return 1;
  return Math.min(1.6, 1 + BUFF_WORTH.speed * s);
}

/** write active buff body modifiers into `m` without allocating */
export function buffBodyMods(b: Buffs, m: BodyMods): BodyMods {
  const hearty = b.strength('hearty');
  if (hearty > 0) {
    m.foodK *= Math.max(0.4, 1 - BUFF_WORTH.heartyFoodCut * hearty);
    m.hpRegen += BUFF_WORTH.heartyRegen * hearty;
  }
  const speed = b.strength('speed');
  if (speed > 0) {
    m.staminaK *= 1 + BUFF_WORTH.speedStamina * speed;
    m.sprintK = Math.max(0.45, (m.sprintK ?? 1) * Math.max(0.5, 1 - 0.35 * speed));
  }
  const warm = b.strength('warm');
  if (warm > 0) {
    m.warmth += BUFF_WORTH.warm * warm;
    m.tempDrift += BUFF_WORTH.warmRate * warm;
  }
  const cool = b.strength('cool');
  if (cool > 0) {
    m.heatWaterK *= Math.max(0.35, 1 - BUFF_WORTH.coolThirstCut * cool);
    m.heatLineBonus += BUFF_WORTH.coolHeatLine * cool;
    m.tempDrift -= BUFF_WORTH.coolRate * cool;
  }
  return m;
}
