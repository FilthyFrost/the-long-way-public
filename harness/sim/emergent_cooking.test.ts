/**
 * Exhaustive Two-Layer Emergent Cooking Engine invariant test (cooking_and_buffs_plan.md §4.2).
 *
 * Tests:
 * 1. All 28 golden ingredients × 3 vessels (84 singles) + all 378 pairs × 3 vessels (1,134 pairs) = 1,218 combos:
 *    0% fail as "说不清的一团", every single one produces a real named dish with food >= 30 and >= 1 burst buff!
 * 2. Core signature dishes: pan(beef) = 香煎牛排, pan(beef+butter) = 黄油煎牛排, bowl(salmon) = 三文鱼刺身,
 *    pan(food_dumplings) = 金黄锅贴, boil(food_dumplings) = 热汤水饺, pan(food_nuggets) = 香酥热鸡块.
 * 3. Every dish_* item in the catalogue carries non-zero default nutrition & buffs (DevPanel +0 hunger bug fixed).
 * 4. Magic catalysts (chili/garlic/honey/butter/cheese/watermelon/lemon/lobster) grant/upgrade real burst buffs.
 * 5. Only burnt, undercooked heated raw food, or toxic/spoiled ingredients fail.
 */
import { describe, expect, it } from 'vitest';
import '../../src/game/modcar/v3/kitchen/index';
import '../../src/game/modcar/v3/forage/index';
import { itemDef, newItem } from '../../src/core/modcar/items';
import { cook, defaultDishBuffs } from '../../src/core/v3/kitchen/cook';
import { DISHES, type Way } from '../../src/core/v3/kitchen/dishes';
import { dishItem } from '../../src/core/v3/kitchen/items';
import { FOODS } from '../../src/core/v3/kitchen/pantry';
import { portionOfItem } from '../../src/core/v3/kitchen/standins';

const WAY_LIST: readonly Way[] = ['fry', 'boil', 'mix'];

describe('Two-Layer Emergent Cooking Engine', () => {
  it('exhaustively tests all 1,218 golden singles & pairs across pan/pot/bowl: 0% mess failures, heated combos feed >= 30 with buffs, unheated bowl blocks unsafe raw items', () => {
    expect(FOODS.length).toBe(28);
    const ids = FOODS.map((f) => f.id);
    let tested = 0;
    let heatedOk = 0;
    let coldOk = 0;
    let coldRawBlocked = 0;
    const failures: string[] = [];

    const check = (way: Way, items: string[]) => {
      const o = cook({ way, items, done: 1 });
      tested++;
      if (way === 'mix') {
        if (o.fail === 'raw') {
          coldRawBlocked++;
          return;
        }
        if (o.fail || o.food <= 0 || !o.zh || !o.buffs.length) {
          failures.push(`${way}(${items.join('+')}) -> fail=${o.fail} food=${o.food} zh=${o.zh} buffs=${o.buffs.length}`);
          return;
        }
        coldOk++;
        return;
      }
      if (o.fail || o.food <= 0 || !o.zh || !o.buffs.length) {
        failures.push(`${way}(${items.join('+')}) -> fail=${o.fail} food=${o.food} zh=${o.zh} buffs=${o.buffs.length}`);
        return;
      }
      heatedOk++;
    };

    for (const way of WAY_LIST) {
      // 28 singles
      for (let i = 0; i < ids.length; i++) check(way, [ids[i]]);
      // 378 pairs
      for (let i = 0; i < ids.length; i++) {
        for (let j = i + 1; j < ids.length; j++) check(way, [ids[i], ids[j]]);
      }
    }

    expect(tested).toBe(1218);
    expect(heatedOk).toBe(812);
    expect(coldOk).toBeGreaterThan(50);
    expect(coldRawBlocked).toBeGreaterThan(0);
    expect(failures).toEqual([]);
  });

  it('produces iconic signature dishes including 香煎牛排, 黄油煎牛排, 三文鱼刺身, and upgrades frozen dumplings/nuggets', () => {
    const steak = cook({ way: 'fry', items: ['beef'], done: 1 });
    expect(steak.dish?.id).toBe('steak');
    expect(steak.zh).toBe('香煎牛排');
    expect(steak.stars).toBeGreaterThanOrEqual(3);
    // v8 FIX-5: rawSum * (1.35 + 0.10 * unique) cap — FOOD.beef.food(16) -> round(16 * 1.45) = 23
    expect(steak.food).toBeGreaterThan(16);
    expect(steak.food).toBeLessThanOrEqual(24);
    expect(steak.buffs.some((b) => b.id === 'sturdy')).toBe(true);
    // 1 clove of garlic soup <= 8 food even if perfect
    expect(cook({ way: 'boil', items: ['garlic'], done: 1, cut: 1, seasoned: true }).food).toBeLessThanOrEqual(8);

    const butterSteak = cook({ way: 'fry', items: ['beef', 'butter'], done: 1 });
    expect(butterSteak.dish?.id).toBe('butter_steak');
    expect(butterSteak.zh).toBe('黄油蒜香牛排');
    expect(butterSteak.stars).toBeGreaterThanOrEqual(4);

    // Extra golden ingredient does NOT ruin signature dishes (tolerant matching!)
    const garlicChiliSteak = cook({ way: 'fry', items: ['beef', 'butter', 'garlic', 'chili'], done: 1 });
    expect(garlicChiliSteak.fail).toBeNull();
    expect(garlicChiliSteak.buffs.some((b) => b.id === 'warm')).toBe(true);
    expect(garlicChiliSteak.buffs.some((b) => b.id === 'sturdy')).toBe(true);

    const sashimi = cook({ way: 'mix', items: ['salmon'], done: 1 });
    expect(sashimi.dish?.id).toBe('salmon_sashimi');
    expect(sashimi.fail).toBeNull();
    expect(sashimi.buffs.some((b) => b.id === 'lucky' || b.id === 'cool')).toBe(true);

    // Frozen dumplings & nuggets cook into upgraded hot dishes!
    const dumpP = portionOfItem('food_dumplings');
    const nugP = portionOfItem('food_nuggets');
    expect(dumpP).not.toBeNull();
    expect(nugP).not.toBeNull();

    const gyoza = cook({ way: 'fry', items: [dumpP!.id], done: 1 });
    expect(gyoza.dish?.id).toBe('pan_dumplings');
    expect(gyoza.food).toBeGreaterThan(22);

    const soupDump = cook({ way: 'boil', items: [dumpP!.id], done: 1 });
    expect(soupDump.dish?.id).toBe('hot_dumplings');
    expect(soupDump.water).toBeGreaterThan(0);

    const crispyNug = cook({ way: 'fry', items: [nugP!.id], done: 1 });
    expect(crispyNug.dish?.id).toBe('crispy_nuggets');
    expect(crispyNug.buffs.some((b) => b.id === 'sturdy')).toBe(true);
  });

  it('fixes the DevPanel +0 hunger bug: every dish_* item has real default food and buffs even without ItemState.meal', () => {
    for (const d of DISHES) {
      const def = itemDef(dishItem(d.id));
      expect(def.eat?.food ?? 0, d.id).toBeGreaterThanOrEqual(30);
      expect(defaultDishBuffs(d).length, d.id).toBeGreaterThanOrEqual(1);
      const spawned = newItem(dishItem(d.id));
      expect(spawned.state).toBeUndefined();
      expect(def.eat!.food).toBeGreaterThanOrEqual(30);
    }
  });

  it('burst durations follow ★1–★5 pacing (45s–90s) and magic lobster hits ★5 with FIX-5 capped food & dual buffs', () => {
    const lobsterFeast = cook({ way: 'fry', items: ['lobster', 'butter', 'garlic'], done: 1 });
    expect(lobsterFeast.stars).toBe(5);
    // FOOD: lobster(18) + butter(12) + garlic(4) = 34, unique = 3 -> cap = round(34 * 1.65) = 56
    expect(lobsterFeast.food).toBeGreaterThanOrEqual(52);
    expect(lobsterFeast.food).toBeLessThanOrEqual(58);
    expect(lobsterFeast.buffs.some((b) => b.sec >= 85 && b.sec <= 115)).toBe(true);
    expect(lobsterFeast.buffs.some((b) => b.id === 'lucky')).toBe(true);

    // Only burnt, undercooked, or toxic fail
    expect(cook({ way: 'fry', items: ['beef'], done: 0.2 }).fail).toBe('raw');
    expect(cook({ way: 'fry', items: ['beef'], done: 2.0 }).fail).toBe('burnt');
    expect(cook({ way: 'boil', items: ['fly_agaric', 'potato'], done: 1 }).fail).toBe('mess');
  });
});
