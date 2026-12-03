/**
 * The rules of a pick (src/core/v3/forage/rules.ts): when a point shows, how much it gives, when it bears
 * again, and the tide.
 */
import { describe, expect, it } from 'vitest';
import { forageKind } from '../../src/core/v3/forage/kinds';
import { bonusStarChance, doubleChance, forageShows, fruitCountAt, nextLowTide, NO_BONUS, PICK_XP, pickResult, pickSpeedFactor, regrown, tideAt, TIDE_S, type PickResult } from '../../src/core/v3/forage/rules';
import { LOW_TIDE } from '../../src/core/v3/forage/types';

const cond = (hour: number, sinceRainH = 99, tide = 1) => ({ hour, sinceRainH, tide });

describe('the tide', () => {
  it('swings smoothly between −1 and 1 twice in a little over a day, and is low for a good part of each swing', () => {
    let lo = 1;
    let hi = -1;
    let low = 0;
    let n = 0;
    let prev = tideAt(0);
    for (let t = 60; t <= TIDE_S * 4; t += 60) {
      const v = tideAt(t);
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
      expect(Math.abs(v - prev)).toBeLessThan(0.02);
      prev = v;
      if (v <= LOW_TIDE) low++;
      n++;
    }
    expect(lo).toBeCloseTo(-1, 3);
    expect(hi).toBeCloseTo(1, 3);
    // low water lasts three to five hours of each tide
    expect((low / n) * 12.4).toBeGreaterThan(3);
    expect((low / n) * 12.4).toBeLessThan(5);
    expect(nextLowTide(0)).toBe(0);
    expect(nextLowTide(TIDE_S / 2)).toBeGreaterThan(0);
    expect(nextLowTide(TIDE_S / 2)).toBeLessThan(TIDE_S);
  });
});

describe('when a point shows', () => {
  it('always, for a kind with no conditions', () => {
    expect(forageShows(forageKind('wild_berry'), false, cond(3))).toBe(true);
  });
  it('the after-rain half of a mushroom only for twelve hours after rain; the other half always', () => {
    const k = forageKind('porcini');
    expect(forageShows(k, false, cond(12, 99))).toBe(true);
    expect(forageShows(k, true, cond(12, 99))).toBe(false);
    expect(forageShows(k, true, cond(12, 3))).toBe(true);
    expect(forageShows(k, true, cond(12, 12.5))).toBe(false);
  });
  it('at low tide only for shore clams', () => {
    expect(forageShows(forageKind('clam'), false, cond(12, 99, -0.8))).toBe(true);
    expect(forageShows(forageKind('clam'), false, cond(12, 99, 0.2))).toBe(false);
  });
});

describe('a pick', () => {
  const out: PickResult = { n: 0, q: 0, xp: 0 };
  it('D1 WYSIWYG: fruitCountAt spans the plant\'s yield range deterministically, while every single pick gives 1 fruit', () => {
    const k = forageKind('wild_berry');
    const seen = new Set<number>();
    for (let key = 1; key < 400; key++) {
      const size = 0.75 + ((key % 97) / 97) * 0.45;
      const fruits = fruitCountAt(k, key, 0.5, size, 7);
      expect(fruits).toBeGreaterThanOrEqual(k.yield[0]);
      expect(fruits).toBeLessThanOrEqual(k.yield[1]);
      expect(fruitCountAt(k, key, 0.5, size, 7)).toBe(fruits);
      seen.add(fruits);
      expect(pickResult(k, 7, key, 3, (key % 97) / 97, NO_BONUS, out).n).toBe(1);
    }
    expect(seen.size).toBe(k.yield[1] - k.yield[0] + 1);
  });

  it('bare-hand harvest merges former knife quality bonus (base 3★) with zero tool requirement (Round 4 #11)', () => {
    const base = (id: string) => ({ ...pickResult(forageKind(id), 1, 42, 1, 0.5, NO_BONUS, { n: 0, q: 0, xp: 0 }) });
    const with_ = (id: string, b: Partial<typeof NO_BONUS>) => ({ ...pickResult(forageKind(id), 1, 42, 1, 0.5, { ...NO_BONUS, ...b }, { n: 0, q: 0, xp: 0 }) });
    expect(base('porcini').q).toBe(3);
    expect(base('burdock').q).toBe(3);
    expect(base('reed').q).toBe(3);
    expect(with_('porcini', { knife: true, trowel: true, sickle: true })).toEqual(base('porcini'));
    expect(with_('wild_berry', { knife: true, trowel: true, sickle: true })).toEqual(base('wild_berry'));
  });

  it('D1 perks: forage_double speeds picking (1.35x) & boosts +1★ chance (never phantom doubles); quality never above four', () => {
    const k = forageKind('porcini');
    const bonus = { ...NO_BONUS, knife: true, level: 10, double: true, star: true };
    expect(pickSpeedFactor(NO_BONUS)).toBe(1);
    expect(pickSpeedFactor(bonus)).toBe(1.35);
    const wantStar = bonusStarChance(bonus);
    expect(wantStar).toBeCloseTo(0.45, 6);
    let starred = 0;
    const N = 4000;
    for (let key = 1; key <= N; key++) {
      const r = pickResult(k, 3, key, 2, 0.4, bonus, out);
      expect(r.n).toBe(1);
      if (r.q === 4) starred++;
      expect(r.q).toBeLessThanOrEqual(4);
    }
    expect(starred / N).toBeGreaterThan(wantStar - 0.05);
    expect(starred / N).toBeLessThan(wantStar + 0.05);
    expect(doubleChance(20)).toBeCloseTo(0.35, 6);
  });

  it('is worth more proficiency the rarer the kind, and D1 depleted wild plants never regrow', () => {
    expect(pickResult(forageKind('honeycomb'), 1, 1, 1, 0.5, NO_BONUS, out).xp).toBe(PICK_XP.rare);
    expect(pickResult(forageKind('wild_berry'), 1, 1, 1, 0.5, NO_BONUS, out).xp).toBe(PICK_XP.common);
    const k = forageKind('wild_berry');
    expect(regrown(k, 5, 5 + k.regrowDays - 1)).toBe(false);
    expect(regrown(k, 5, 5 + k.regrowDays)).toBe(false);
    expect(regrown(k, 5, 1_000_000)).toBe(false);
  });
});
