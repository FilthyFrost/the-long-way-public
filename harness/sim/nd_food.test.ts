// The ND food, drink and medicine (docs/ND/PLAN.md ND2) at Nomad Drive's numbers in ours: its food at four fifths
// (its crisps' 25 are our prawn crackers' 20), its water as it is (100 a litre in both); milk feeds; a mushroom upsets
// the stomach and pills or a first-aid box settle it; a carton of milk pours out but takes nothing.
import { describe, expect, it } from 'vitest';
import { itemCatalogueProblems, itemDef, newItem } from '../../src/core/modcar/items';
import { cure, drink, eat, has, newVitals, MILK_FOOD, MILK_WATER } from '../../src/core/modcar/vitals';
import { registerNdItems } from '../../src/core/v3/nd/items';
// (the foods both versions had are the kitchen's: its kinds into the catalogue — docs/V3/plan/growth.md §三)
import '../../src/game/modcar/v3/kitchen/index';
import { flowWhy, foundFill, itemVessel, ND_BUCKET } from '../../src/core/v3/nd/water';

registerNdItems();

describe('ND food', () => {
  it('is in the catalogue with rebalanced survival nutrition and short burst buffs', () => {
    expect(itemCatalogueProblems()).toEqual([]);
    const food = (id: string) => itemDef(id).eat?.food;
    expect(food('nd_baked_beans')).toBe(32);
    expect(food('nd_tuna')).toBe(34);
    expect(food('nd_cereal')).toBe(28);
    expect(food('nd_tomato_soup')).toBe(24);
    expect(food('nd_peanut_butter')).toBe(30);
    expect(food('nd_mushroom')).toBe(18);
    expect(food('nd_chocolate_1')).toBe(16);
    expect(food('ing_apple')).toBe(12);
    expect(food('ing_lemon')).toBe(8);
    // FIX-7b: 11/11 crops strictly net water negative (lemon 8, tomato 6, watermelon 25 [1 fruit costs 87.5 water])
    expect(itemDef('ing_lemon').eat?.water).toBe(8);
    expect(itemDef('ing_tomato').eat?.water).toBe(6);
    expect(itemDef('ing_watermelon').eat?.water).toBe(25);
    expect(itemDef('nd_mushroom').eat?.effect).toBe('sick2');
  });

  it('milk feeds 25 and quenches 35 a litre and settles the stomach', () => {
    expect(MILK_FOOD).toBe(25);
    expect(MILK_WATER).toBe(35);
    const v = newVitals();
    drink(v, 'milk', 0.5);
    const g = v.gains[v.gains.length - 1];
    expect(g.food).toBeCloseTo(12.5, 6);
    expect(g.water).toBeCloseTo(17.5, 6);
  });

  it('a mushroom upsets the stomach; pills settle it', () => {
    const v = newVitals();
    eat(v, 16, 0, 'sick2');
    expect(has(v, 'sick2')).toBe(true);
    cure(v);
    expect(has(v, 'sick2')).toBe(false);
    // (docs/V3/plan/finish.md §三.3: the pills are the stomach's; the box gives back health, and gets one up again)
    expect(itemDef('nd_pills').heal).toEqual({ hp: 0, cure: true });
    expect(itemDef('nd_first_aid').heal).toEqual({ hp: 60, cap: 25, treat: true });
    expect(itemDef('nd_first_aid').revive).toEqual({ hp: 30 });
  });

  it('a carton of milk is found a quarter to wholly full of milk, pours out, takes nothing', () => {
    const m = newItem('ing_milk');
    m.litres = 0;
    expect(foundFill(m, 3)).toBe(true);
    const v = itemVessel(m)!;
    expect(v.liquid).toBe('milk');
    expect(v.litres).toBeGreaterThanOrEqual(0.25 - 1e-9);
    const b = newItem(ND_BUCKET);
    b.litres = 0;
    b.state = { found: true };
    expect(flowWhy(v, itemVessel(b)!)).toBe('ok');
    expect(flowWhy(itemVessel(b)!, v)).toBe('noIn');
  });
});
