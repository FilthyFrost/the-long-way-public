// The kitchen, step 1 (docs/V3/plan/cooking.md): sixty ingredients and six seasonings, the dishes in three layers, and
// what a pot comes to — the most particular dish it makes, or a failed one.
import { describe, expect, it } from 'vitest';
import { cook, dishOf, dishesWith, potOf } from '../../src/core/v3/kitchen/cook';
import { DISHES, WAYS, type Way } from '../../src/core/v3/kitchen/dishes';
import { FOOD, FOODS, SEASONINGS } from '../../src/core/v3/kitchen/pantry';

const rng = (seed: number) => () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
const pick = <T>(r: () => number, a: readonly T[]): T => a[Math.floor(r() * a.length)];
const of = (tag: string): string[] => FOODS.filter((f) => f.tags.includes(tag)).map((f) => f.id);

describe('the kitchen: its pantry and its dishes', () => {
  it('has 28 golden ingredients of one to five stars, each its own, and six seasonings', () => {
    expect(FOODS.length).toBe(28);
    expect(new Set(FOODS.map((f) => f.id)).size).toBe(28);
    for (const f of FOODS) {
      expect(f.star, f.id).toBeGreaterThanOrEqual(1);
      expect(f.star, f.id).toBeLessThanOrEqual(5);
      expect(f.food, f.id).toBeGreaterThan(0);
      expect(f.from.length, f.id).toBeGreaterThan(0);
    }
    expect(SEASONINGS.length).toBe(6);
    for (const s of [1, 2, 3]) expect(FOODS.filter((f) => f.star === s).length, `${s} stars`).toBeGreaterThanOrEqual(2);
    expect(FOODS.filter((f) => f.star === 5).length, '5 stars').toBeGreaterThanOrEqual(1);
  });

  it('writes every dish of things that are in the pantry, in its layer\'s stars', () => {
    expect(new Set(DISHES.map((d) => d.id)).size).toBe(DISHES.length);
    expect(DISHES.length).toBeGreaterThanOrEqual(55);
    for (const d of DISHES) {
      expect(d.need.length, d.id).toBeGreaterThanOrEqual(1);
      expect(d.need.length, d.id).toBeLessThanOrEqual(5);
      for (const t of [...d.need, ...d.extra]) {
        if (t === '@dumpling' || t === '@nugget') continue;
        expect(t.startsWith('@') ? of(t.slice(1)).length > 0 : !!FOOD[t], `${d.id}: ${t}`).toBe(true);
      }
      if (d.layer === 'home') expect(d.stars, d.id).toBeLessThanOrEqual(2);
      if (d.layer === 'named') expect(d.stars >= 1 && d.stars <= 4, d.id).toBe(true);
      if (d.layer === 'feast') expect(d.stars, d.id).toBeGreaterThanOrEqual(4);
      const rare = Math.max(0, ...d.need.filter((t) => !t.startsWith('@')).map((t) => FOOD[t].star));
      expect(d.stars, `${d.id}: names a ${rare}-star thing`).toBeGreaterThanOrEqual(rare - 1);
      if (rare >= 4) expect(d.stars, d.id).toBeGreaterThanOrEqual(4);
    }
    expect(DISHES.filter((d) => ['pan', 'pot', 'bowl'].includes(WAYS[d.way].cookware)).length).toBe(DISHES.length);
  });

  it('can make every dish: its own pot comes to it and to no other', () => {
    for (const d of DISHES) {
      if (d.emergent) continue;
      const pot = potOf(d);
      expect(dishOf(d.way, pot)?.id, `${d.id}: ${pot.join(' ')}`).toBe(d.id);
      const out = cook({ way: d.way, items: pot });
      expect(out.fail, d.id).toBe(null);
      expect(out.stars, d.id).toBe(d.stars);
      expect(out.food, d.id).toBeGreaterThan(0);
    }
  });

  it('has every ingredient in a dish by its name or kind, and usable across multiple dishes', () => {
    for (const f of FOODS) {
      const w = dishesWith(f.id);
      expect(w.named.length + w.kind.length, f.zh).toBeGreaterThanOrEqual(2);
    }
  });
});

describe('the kitchen: what a pot comes to', () => {
  it('takes the most particular dish, and tolerates extra ingredients', () => {
    expect(dishOf('fry', ['tomato', 'egg'])?.id).toBe('tomato_egg');
    expect(dishOf('fry', ['tomato', 'tomato', 'egg'])?.id).toBe('tomato_egg');
    expect(dishOf('fry', ['cabbage', 'egg'])?.id).toBe('veg_egg');
    expect(dishOf('fry', ['cabbage'])?.id).toBe('em_fry_veg');
    expect(dishOf('boil', ['tomato', 'egg'])?.id).toBe('egg_drop');
    expect(dishOf('boil', ['potato', 'beef', 'onion'])?.id).toBe('potato_beef');
    expect(dishOf('boil', ['crab', 'shrimp', 'salmon'])?.id).toBe('seafood_pot');
  });

  it('fails only empty, toxic/unknown, burnt, or undercooked heated pots', () => {
    expect(cook({ way: 'fry', items: ['fly_agaric', 'beef'] }).fail).toBe('mess');
    expect(cook({ way: 'boil', items: ['ing_spoiled', 'beef'] }).fail).toBe('mess');
    expect(cook({ way: 'fry', items: ['tomato', 'egg'], done: 1.6 }).fail).toBe('burnt');
    expect(cook({ way: 'fry', items: ['beef'], done: 0.4 }).fail).toBe('raw');
    expect(cook({ way: 'fry', items: ['cabbage'], done: 0.4 }).fail).toBe(null);
    expect(cook({ way: 'mix', items: ['salmon', 'lemon'] }).dish?.id).toBe('salmon_sashimi');
    expect(cook({ way: 'fry', items: [] }).fail).toBe('empty');
    expect(cook({ way: 'fry', items: ['a_stone'] }).fail).toBe('mess');
    expect(cook({ way: 'fry', items: ['fly_agaric'], done: 1 }).food).toBeLessThanOrEqual(10);
    expect(cook({ way: 'fry', items: ['beef'], done: 2 }).food).toBeLessThan(8);
    expect(cook({ way: 'fry', items: ['beef'], done: 0.1 }).food).toBeLessThanOrEqual(8);
  });

  it('calls perfect a pot cooked just right, stirred, with >= 2 ingredients or a single whole protein in fry, and feeds more (+12% v10)', () => {
    const plain = cook({ way: 'fry', items: ['tomato', 'egg'] });
    const fine = cook({ way: 'fry', items: ['tomato', 'egg'], done: 1, stirred: true });
    expect(plain.perfect).toBe(false);
    expect(fine.perfect).toBe(true);
    expect(fine.stars).toBe(plain.stars);
    expect(fine.food / plain.food).toBeGreaterThan(1.1);
    expect(cook({ way: 'fry', items: ['tomato', 'egg'], done: 1.3, stirred: true }).perfect).toBe(false);
    // Single whole protein fry can be perfect; single veg fry or single item mix/boil cannot
    expect(cook({ way: 'fry', items: ['beef'], done: 1, stirred: true }).perfect).toBe(true);
    expect(cook({ way: 'fry', items: ['chicken'], done: 1, stirred: true }).perfect).toBe(true);
    expect(cook({ way: 'fry', items: ['potato'], done: 1, stirred: true }).perfect).toBe(false);
    expect(cook({ way: 'mix', items: ['lettuce'], tossed: true }).perfect).toBe(false);
  });

  it('lets wild forage and caught fish stand in for their kind', () => {
    const cls = (id: string): string | null => (id === 'bolete_wild' ? 'mushroom' : id === 'perch' ? 'fish' : null);
    expect(cook({ way: 'boil', items: ['bolete_wild'] }, cls).dish?.id).toBe('mushroom_soup');
    expect(cook({ way: 'boil', items: ['perch'] }, cls).dish?.id).toBe('em_boil_seafood');
    expect(cook({ way: 'fry', items: ['perch'], done: 0.3 }, cls).fail).toBe('raw');
  });

  it('makes a real dish of 100% of random normal heated combinations and raw-safe bowl combinations (zero mess frustration)', () => {
    const r = rng(20261122);
    const ways = Object.keys(WAYS) as Way[];
    const rawSafe = FOODS.filter((f) => f.raw);
    let ok = 0;
    const N = 2000;
    for (let i = 0; i < N; i++) {
      const way = pick(r, ways);
      const n = 1 + Math.floor(r() * 5);
      const pool = way === 'mix' ? rawSafe : FOODS;
      const items = Array.from({ length: n }, () => pick(r, pool).id);
      const out = cook({ way, items });
      if (!out.fail && out.food > 0 && out.zh.length > 0) ok++;
    }
    expect(ok).toBe(N);
  });
});
