/**
 * Timed superpower buffs (src/core/v3/cooking/buffs.ts): 6 gameplay-wired buffs, 3 meal + 2 drink slots,
 * legacy save migration, and direct BodyMods / movement speed integration.
 */
import { describe, expect, it } from 'vitest';
import { BUFFS, BUFF_WORTH, Buffs, buffBodyMods, speedBuffFactor } from '../../src/core/v3/cooking/buffs';
import { BUFF_IDS } from '../../src/core/v3/cooking/types';
import { newBodyMods, newVitals, resetBodyMods, stepVitals, type VitalsInput } from '../../src/core/modcar/vitals';

describe('timed superpower buffs', () => {
  it('defines all 6 live buffs with bilingual names, short HUD labels, colors, and descriptions', () => {
    expect(BUFF_IDS).toEqual(['speed', 'sturdy', 'warm', 'cool', 'hearty', 'lucky']);
    for (const id of BUFF_IDS) {
      const b = BUFFS[id];
      expect(b.name.zh.length).toBeGreaterThan(0);
      expect(b.name.en.length).toBeGreaterThan(0);
      expect(b.short.zh.length).toBeGreaterThan(0);
      expect(b.color).toMatch(/^#[0-9a-f]{6}$/i);
      expect(b.blurb.zh.length).toBeGreaterThan(4);
    }
    expect(BUFF_WORTH.speed).toBeGreaterThan(0);
    expect(BUFF_WORTH.heartyFoodCut).toBeGreaterThan(0);
  });

  it('allows up to 3 meal buffs and 2 drink buffs simultaneously; overflowing evicts the shortest timer in that slot', () => {
    const b = new Buffs();
    expect(b.add('hearty', 65, 'meal')).toBeNull();
    expect(b.add('warm', 45, 'meal')).toBeNull();
    expect(b.add('sturdy', 75, 'meal')).toBeNull();
    expect(b.add('speed', 30, 'drink', 1.2)).toBeNull();
    expect(b.add('cool', 25, 'drink', 1.0)).toBeNull();
    expect(b.count).toBe(5);
    // 4th meal buff evicts shortest meal buff ('warm')
    expect(b.add('lucky', 90, 'meal')).toBe('warm');
    expect(b.strength('warm')).toBe(0);
    expect(b.strength('hearty')).toBe(1);
    // 3rd drink buff evicts shortest drink buff ('cool')
    expect(b.add('warm', 35, 'drink', 1.2)).toBe('cool');
    expect(b.strength('cool')).toBe(0);
    expect(b.count).toBe(5);
  });

  it('re-applying the same buff keeps the longer duration and higher strength without evicting anything', () => {
    const b = new Buffs();
    b.add('speed', 30, 'drink', 1.0);
    b.add('sturdy', 60, 'meal', 1.0);
    expect(b.add('speed', 20, 'drink', 2.0)).toBeNull();
    expect(b.left('speed')).toBe(30);
    expect(b.strength('speed')).toBe(2.0);
    expect(speedBuffFactor(b)).toBeCloseTo(1.5, 5);
    expect(b.add('speed', 45, 'drink', 1.0)).toBeNull();
    expect(b.left('speed')).toBe(45);
    expect(b.strength('speed')).toBe(2.0);
    expect(b.count).toBe(2);
    expect(b.add('speed', 0, 'drink')).toBeNull();
    expect(b.add('speed', NaN, 'drink')).toBeNull();
  });

  it('steps down timers cleanly and exposes live entries for HUD countdowns', () => {
    const b = new Buffs();
    b.add('hearty', 10, 'meal');
    b.add('cool', 4, 'drink');
    expect(b.entries().length).toBe(2);
    expect(b.step(3)).toBe(0);
    expect(b.left('cool')).toBeCloseTo(1, 9);
    expect(b.step(2)).toBe(1);
    expect(b.strength('cool')).toBe(0);
    expect(b.at(0)).toBe('hearty');
    expect(b.step(0)).toBe(0);
    expect(b.step(100)).toBe(1);
    expect(b.count).toBe(0);
  });

  it('migrates retired legacy buff IDs cleanly from old saves and drops invalid entries', () => {
    const b = new Buffs();
    expect(b.snapshot()).toBeUndefined();
    b.add('hearty', 75.44, 'meal');
    b.add('lucky', 50, 'drink', 1.2);
    const s = JSON.parse(JSON.stringify(b.snapshot()));
    const c = new Buffs();
    c.restore(s);
    expect(c.left('hearty')).toBeCloseTo(75.4, 5);
    expect(c.strength('lucky')).toBe(1.2);
    // Legacy migration: vigor -> speed, hydrated -> cool, steady -> lucky
    c.restore([
      null as never,
      { id: 'nope', left: 5, k: 1, slot: 'meal' },
      { id: 'warm', left: -1, k: 1, slot: 'meal' },
      { id: 'vigor', left: 25, k: 1.2, slot: 'drink' },
      { id: 'hydrated', left: 20, k: NaN, slot: 'x' as never },
      { id: 'steady', left: 30, k: 1.1, slot: 'meal' },
    ]);
    expect(c.count).toBe(3);
    expect(c.strength('speed')).toBe(1.2);
    expect(c.strength('cool')).toBe(1);
    expect(c.strength('lucky')).toBe(1.1);
    c.restore(undefined);
    expect(c.count).toBe(0);
  });
});

describe('what buffs do to the body', () => {
  const minute = (mods: ReturnType<typeof newBodyMods> | undefined, ambientC = 15, sprint = false) => {
    const v = newVitals();
    const inp: VitalsInput = { dt: 1 / 10, sprinting: sprint, jumped: false, ambientC, warmth: 9, rain: false, ...(mods ? { mods } : {}) };
    for (let i = 0; i < 600; i++) stepVitals(v, inp);
    return v;
  };

  it('a body with neutral mods matches the body without any', () => {
    expect(minute(newBodyMods())).toEqual(minute(undefined));
    expect(minute(newBodyMods(), -5)).toEqual(minute(undefined, -5));
  });

  it('hearty slows hunger and regens HP; cool slows hot-air thirst and raises heat tolerance; warm resists cold; speed boosts stamina recovery', () => {
    const plain = minute(undefined);
    const b = new Buffs();
    b.add('hearty', 600, 'meal');
    const m = buffBodyMods(b, resetBodyMods(newBodyMods()));
    const fed = minute(m);
    expect(100 - fed.food).toBeCloseTo((100 - plain.food) * (1 - BUFF_WORTH.heartyFoodCut), 5);

    const c = new Buffs();
    c.add('cool', 600, 'drink');
    const cm = buffBodyMods(c, newBodyMods());
    expect(cm.heatLineBonus).toBeCloseTo(BUFF_WORTH.coolHeatLine, 5);
    expect(100 - minute(cm, 35).water).toBeLessThan(100 - minute(undefined, 35).water);
    expect(minute(cm, 15).water).toBeCloseTo(plain.water, 9);

    const w = new Buffs();
    w.add('warm', 600, 'meal');
    const cold = minute(undefined, 5);
    const warmed = minute(buffBodyMods(w, newBodyMods()), 5);
    expect(warmed.temp).toBeGreaterThan(cold.temp);

    const sp = new Buffs();
    sp.add('speed', 30, 'drink', 1.2);
    const v = newVitals();
    v.stamina = 20;
    v.rest = 5;
    stepVitals(v, { dt: 1, sprinting: false, jumped: false, ambientC: 15, warmth: 9, rain: false, mods: buffBodyMods(sp, newBodyMods()) });
    const vBase = newVitals();
    vBase.stamina = 20;
    vBase.rest = 5;
    stepVitals(vBase, { dt: 1, sprinting: false, jumped: false, ambientC: 15, warmth: 9, rain: false });
    expect(v.stamina - 20).toBeCloseTo((vBase.stamina - 20) * (1 + BUFF_WORTH.speedStamina * 1.2), 5);
  });
});
