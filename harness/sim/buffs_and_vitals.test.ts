/**
 * Superpower burst buffs, 8 distinct drinks, 18 rebalanced packaged foods, coffee (warm+speed, no dead awake),
 * sturdy carry physics, and fishing lucky strike window tests (cooking_and_buffs_plan.md §4.3).
 */
import { describe, expect, it } from 'vitest';
import '../../src/game/modcar/v3/nd-garden/index';
import '../../src/game/modcar/v3/kitchen/index';
import { itemDef, type DrinkLiquid } from '../../src/core/modcar/items';
import { drink, eat, has, newBodyMods, newVitals, stepVitals, VITALS } from '../../src/core/modcar/vitals';
import { BUFF_WORTH, Buffs, buffBodyMods, speedBuffFactor } from '../../src/core/v3/cooking/buffs';
import { FISH } from '../../src/core/v3/fishing/lite/fish';
import { newLog, rigOf } from '../../src/core/v3/fishing/lite/log';
import { strikeWindow, variantOdds } from '../../src/core/v3/fishing/lite/rules';

const stepAllGains = (v: ReturnType<typeof newVitals>, ambientC = 22): void => {
  for (let i = 0; i < 60; i++) stepVitals(v, { dt: 0.1, sprinting: false, jumped: false, ambientC, warmth: 5, rain: false });
};

describe('8 distinct drinks & hot coffee overhaul', () => {
  it('removes dead awake from coffee and gives real hydration, calories, and warming', () => {
    const v = newVitals();
    v.water = 40;
    v.food = 40;
    v.temp = 34.0;
    drink(v, 'coffee', 0.35);
    expect(has(v, 'awake')).toBe(false);
    stepAllGains(v, 10);
    expect(v.water).toBeGreaterThan(62); // ~+25 per 0.35L mug
    expect(v.food).toBeGreaterThan(43);  // ~+5 per mug
    expect(v.temp).toBeGreaterThan(36.0);
  });

  it('differentiates all 8 drink liquids: water, soda, cola, energy, coffee, milk (cures sick!), beer, spirit', () => {
    expect(itemDef('drink_soda').drink?.liquid).toBe('soda');
    expect(itemDef('drink_cola').drink?.liquid).toBe('cola');
    expect(itemDef('drink_beer').drink?.liquid).toBe('beer');
    expect(itemDef('drink_spirit').drink?.liquid).toBe('spirit');
    expect(itemDef('drink_energy').drink?.liquid).toBe('energy');
    expect(itemDef('drink_water').drink?.liquid).toBe('water');
    expect(itemDef('coffee_pot').drink?.liquid).toBe('coffee');
    expect(itemDef('ing_milk').drink?.liquid).toBe('milk');

    // Milk hydrates & feeds cleanly, without replacing stomach pills (D3 / FIX-6b)
    const sick = newVitals();
    eat(sick, 10, 0, 'sick2');
    expect(has(sick, 'sick2')).toBe(true);
    drink(sick, 'milk', 0.2);
    expect(has(sick, 'sick2')).toBe(true);

    // Soda cools a hot body & hydrates well
    const hot = newVitals();
    hot.water = 30;
    hot.temp = 40.0;
    drink(hot, 'soda', 0.33);
    stepAllGains(hot, 36);
    expect(hot.water).toBeGreaterThan(60);
    expect(hot.temp).toBeLessThan(39.0);

    // Beer gives light drunk (15s), spirit gives heavy drunk (25s)
    const bV = newVitals();
    drink(bV, 'beer', 0.2);
    expect(bV.effects.drunk).toBe(15);
    const sV = newVitals();
    drink(sV, 'spirit', 0.2);
    expect(sV.effects.drunk).toBe(25);

    // Legacy 'alcohol' alias works like 'spirit'
    const aV = newVitals();
    drink(aV, 'alcohol' as DrinkLiquid, 0.2);
    expect(aV.effects.drunk).toBe(25);
  });

  it('uses fast gratifying gainOver (2.5s)', () => {
    expect(VITALS.gainOver).toBe(2.5);
  });
});

describe('18 rebalanced packaged foods & burst buff durations', () => {
  it('keeps all 18 packaged foods with balanced hunger gradient and short burst buffs (15-35s)', () => {
    const packaged = [
      'nd_chocolate_1', 'food_chips', 'food_biscuits', 'food_licorice', 'nd_cereal', 'nd_peanut_butter',
      'nd_baked_beans', 'nd_tomato_soup', 'nd_tuna', 'food_fish_can', 'food_chips_ginger', 'food_chips_ginger_xl',
      'food_nuggets', 'food_dumplings', 'food_dog_old', 'food_cat_old', 'food_nuts_old', 'nd_mushroom',
    ];
    for (const id of packaged) {
      const e = itemDef(id).eat;
      expect(e, id).toBeDefined();
      expect(e!.food, id).toBeGreaterThanOrEqual(16);
      expect(e!.food, id).toBeLessThanOrEqual(34); // v10: no packaged tin beats a 45–95 home-cooked meal!
      for (const bf of e!.buffs ?? []) {
        expect(bf.sec, `${id}.${bf.id}`).toBeGreaterThanOrEqual(15);
        expect(bf.sec, `${id}.${bf.id}`).toBeLessThanOrEqual(35);
      }
    }
    expect(itemDef('food_fish_can').eat?.food).toBe(34);
    expect(itemDef('food_fish_can').eat?.buffs?.[0].id).toBe('sturdy');
    expect(itemDef('nd_chocolate_1').eat?.buffs?.[0].id).toBe('speed');
    expect(itemDef('food_licorice').eat?.buffs?.[0].id).toBe('lucky');
  });
});

describe('Superpower Buff physics hooks (speed, cool, lucky fishing)', () => {
  it('speed buff scales movement speed up to 1.5x for energy drink (strength 2.0)', () => {
    const b = new Buffs();
    expect(speedBuffFactor(b)).toBe(1);
    b.add('speed', 30, 'drink', 1.2); // hot coffee
    expect(speedBuffFactor(b)).toBeCloseTo(1.3, 4);
    b.add('speed', 30, 'drink', 2.0); // energy drink
    expect(speedBuffFactor(b)).toBeCloseTo(1.5, 4);
  });

  it('cool buff protects against overheating in 38°C desert heat', () => {
    const plain = newVitals();
    const cooled = newVitals();
    const b = new Buffs();
    b.add('cool', 60, 'meal', 1.0);
    const m = buffBodyMods(b, newBodyMods());
    for (let i = 0; i < 600; i++) {
      stepVitals(plain, { dt: 0.1, sprinting: false, jumped: false, ambientC: 38, warmth: 4, rain: false });
      stepVitals(cooled, { dt: 0.1, sprinting: false, jumped: false, ambientC: 38, warmth: 4, rain: false, mods: m });
    }
    expect(cooled.temp).toBeLessThan(plain.temp);
    expect(cooled.water).toBeGreaterThan(plain.water);
  });

  it('lucky buff widens fishing strike window and boosts rare variant odds', () => {
    const log = newLog();
    const normalRig = rigOf(0, { kind: 'bait', bait: 0 }, log, 0);
    const luckyRig = rigOf(0, { kind: 'bait', bait: 0 }, log, 1.2);
    const fish = FISH[0];
    expect(strikeWindow(fish, luckyRig)).toBeCloseTo(strikeWindow(fish, normalRig) * (1 + BUFF_WORTH.luckyStrike * 1.2), 5);
    const oddNormal = variantOdds(fish, normalRig)[1];
    const oddLucky = variantOdds(fish, luckyRig)[1];
    expect(oddLucky).toBeGreaterThan(oddNormal);
  });
});
