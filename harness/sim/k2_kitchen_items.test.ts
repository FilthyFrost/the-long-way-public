// The kitchen, step 2 (docs/V3/plan/cooking.md): its things in the catalogue — the sixty ingredients whole and cut, the
// cookware, every dish — each with a look, and every look's model there, with the pieces the game moves and the
// places it puts things at.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { hasItem, itemCatalogueProblems, itemDef, itemPaint, newItem } from '../../src/core/modcar/items';
import { DISHES } from '../../src/core/v3/kitchen/dishes';
import { BOARD, COOKWARE_ITEMS, cutItem, dishItem, DISH_ITEMS, GAS, ingItem, INGREDIENT_ITEMS, itemOfPortion, KITCHEN_ITEMS, PLATE, BOWL, portionOf, recipeLine, STOVE, VESSEL, WAY_OF } from '../../src/core/v3/kitchen/items';
import { DISH_LOOK, FAIL_LOOK, FOOD_LOOK, lookProblems, MEALS, PREPS } from '../../src/core/v3/kitchen/looks';
import { FOODS } from '../../src/core/v3/kitchen/pantry';
import kitchenModule from '../../src/game/modcar/v3/kitchen/index';

const MODELS = path.resolve(__dirname, '../../public/models/modcar/items');

/** what a GLB holds: its nodes' names and how many triangles */
function glb(model: string): { nodes: string[]; tris: number; mats: string[] } {
  const b = fs.readFileSync(path.join(MODELS, `${model}.glb`));
  const len = b.readUInt32LE(12);
  const j = JSON.parse(b.subarray(20, 20 + len).toString('utf8')) as {
    nodes?: { name: string }[];
    meshes?: { primitives: { indices: number; material: number }[] }[];
    accessors: { count: number }[];
    materials?: { name: string }[];
  };
  let tris = 0;
  for (const m of j.meshes ?? []) for (const p of m.primitives) tris += j.accessors[p.indices].count / 3;
  return { nodes: (j.nodes ?? []).map((n) => n.name), tris, mats: (j.materials ?? []).map((m) => m.name) };
}

describe('the kitchen: its things in the catalogue', () => {
  it('is a module that brings its kinds as it is loaded', () => {
    expect(kitchenModule.id).toBe('kitchen');
    for (const r of KITCHEN_ITEMS) expect(hasItem(r.id), r.id).toBe(true);
    expect(itemCatalogueProblems()).toEqual([]);
  });

  it('has each of the 28 golden ingredients whole, all edible, and cut where it is cut at all', () => {
    expect(lookProblems()).toEqual([]);
    let cut = 0;
    for (const f of FOODS) {
      const d = itemDef(ingItem(f.id));
      expect(d.name.zh).toBe(f.zh);
      expect(d.stars).toBe(f.star);
      expect(d.model).toBe(`food_${f.id}`);
      expect(d.blurb.length, f.id).toBeGreaterThan(4);
      // all 28 golden ingredients are edible (milk is a drink); raw meat/seafood/egg give sick1
      expect(Boolean(d.eat || d.drink), f.id).toBe(true);
      const ill = !f.raw && ['meat', 'seafood', 'egg'].includes(f.group);
      if (ill) expect(d.eat?.effect, f.id).toBe('sick1');
      const look = FOOD_LOOK[f.id];
      if (look.chop) {
        expect(look.prep, f.id).not.toBeNull();
        const c = itemDef(cutItem(f.id));
        expect(c.model).toBe(`prep_${look.prep}`);
        expect(c.paint).toBe(look.flesh);
        expect(c.eat, `cut_${f.id} keeps eat`).toBeDefined();
        cut++;
      } else expect(hasItem(cutItem(f.id)), f.id).toBe(false);
    }
    expect(FOODS.length).toBe(28);
    expect(INGREDIENT_ITEMS.length).toBe(28 + cut);
    expect(cut).toBeGreaterThanOrEqual(15);
    expect(cut).toBeLessThan(28);
  });

  it('tells a thing in the hands from the portion it is, and back', () => {
    expect(portionOf(ingItem('tomato'))).toEqual({ id: 'tomato' });
    expect(portionOf(cutItem('tomato'))).toEqual({ id: 'tomato', cut: 1 });
    expect(portionOf('junk_tv')).toBeNull();
    expect(itemOfPortion({ id: 'tomato' })).toBe(ingItem('tomato'));
    expect(itemOfPortion({ id: 'tomato', cut: 1 })).toBe(cutItem('tomato'));
    // (rice is never cut: a portion of it is the thing itself whatever it says)
    expect(itemOfPortion({ id: 'rice', cut: 1 })).toBe(ingItem('rice'));
    // (a stand-in is its own kind)
    expect(itemOfPortion({ id: 'forage_something' })).toBe('forage_something');
  });

  it('has a vessel for each way of cooking, the stove and what goes with it', () => {
    for (const [way, id] of Object.entries(VESSEL)) {
      expect(hasItem(id), id).toBe(true);
      expect(WAY_OF[id]).toBe(way);
    }
    for (const id of [STOVE, GAS, BOARD, PLATE, BOWL]) expect(hasItem(id), id).toBe(true);
    // 12 core cookware items (3 core vessels: pan, pot, bowl + stoves/board/plates/bowls/spice/cooler/gas)
    expect(COOKWARE_ITEMS.length).toBe(12);
    // Round 4 #1: global zero-stacking — plates, bowls, stoves, and gas canisters are all single-slot items
    expect(itemDef(PLATE).stack).toBeUndefined();
    expect(itemDef(STOVE).stack).toBeUndefined();
    expect(itemDef(GAS).stack).toBeUndefined();
  });

  it('has every dish as a kind of its own with non-zero default nutrition, and the three failures', () => {
    expect(DISH_ITEMS.length).toBe(DISHES.length + 3);
    const shapes = new Set<string>();
    for (const d of DISHES) {
      const it = itemDef(dishItem(d.id));
      const look = DISH_LOOK[d.id];
      expect(it.name.zh).toBe(d.zh);
      expect(it.stars).toBe(d.stars);
      expect(it.model).toBe(`meal_${look.meal}`);
      expect(MEALS).toContain(look.meal);
      if (!d.emergent) expect(it.blurb).toBe(`${recipeLine(d)}。`);
      // every dish carries real non-zero star-scaled default hunger (fixes DevPanel +0 hunger bug)
      expect(it.eat?.food ?? 0, d.id).toBeGreaterThanOrEqual(30);
      shapes.add(look.meal);
    }
    for (const k of ['mess', 'burnt', 'raw'] as const) {
      expect(itemDef(dishItem(k)).stars).toBe(0);
      shapes.add(FAIL_LOOK[k].meal);
    }
    expect(shapes.size).toBeGreaterThanOrEqual(15);
    expect(recipeLine(DISHES.find((d) => d.id === 'tomato_egg')!)).toBe('番茄、鸡蛋 · 煎炒');
  });

  it('paints food with little gloss: a tomato is no car', () => {
    const p = itemPaint(newItem(ingItem('tomato')));
    expect(p.matte).toBeGreaterThan(0);
    expect(p.matte).toBeLessThan(0.5);
    // (and what has none of its own says nothing)
    expect('matte' in itemPaint(newItem('food_chips'))).toBe(false);
  });
});

describe('the kitchen: its models', () => {
  // (made again in J4, docs/V3/plan/growth.md §一 4: round, their marks on them, known a step off — an ingredient some
  // 1,500 to 3,000 faces, a piece of cookware 2,000 to 5,000; a dish as its shape needs)
  it('has a model to every look, round and fine enough to be known a step off', () => {
    const want = new Set<string>();
    for (const r of KITCHEN_ITEMS) want.add(itemDef(r.id).model);
    for (const p of PREPS) want.add(`prep_${p}`);
    let total = 0;
    const rows: string[] = [];
    for (const m of want) {
      expect(fs.existsSync(path.join(MODELS, `${m}.glb`)), m).toBe(true);
      const g = glb(m);
      rows.push(`${m} ${g.tris}`);
      if (m.startsWith('food_')) expect(g.tris, m).toBeGreaterThanOrEqual(900);
      expect(g.tris, m).toBeGreaterThan(20);
      expect(g.tris, m).toBeLessThanOrEqual(m.startsWith('food_') || m.startsWith('prep_') ? 8000 : 9000);
      total += g.tris;
    }
    void rows;
    expect(want.size).toBeGreaterThanOrEqual(28 + 12 + 15);
    expect(want.has('forage_lump')).toBe(true);
    expect(total / want.size).toBeLessThan(4500);
  });

  it('keeps apart what moves on the cookware, and marks where things go', () => {
    const stove = glb(STOVE).nodes;
    for (const n of ['COVER', 'LEVER', 'KNOB_fire', 'M_pot', 'M_flame', 'M_can']) expect(stove, n).toContain(n);
    const board = glb(BOARD).nodes;
    for (const n of ['P_knife', 'M_food', 'M_knife']) expect(board, n).toContain(n);
    for (const id of Object.values(VESSEL)) expect(glb(id).nodes, id).toContain('M_food');
    expect(glb(VESSEL.boil).nodes).toContain('LID');
  });

  it('is made of the materials the game knows', () => {
    const known = new Set(['paint', 'paint_b', 'ceramic', 'steel', 'alu', 'chrome', 'trim', 'rubber', 'rust', 'fabric', 'leather', 'wood', 'plastic_int', 'glass', 'cap_oil', 'cap_water', 'emit']);
    for (const r of KITCHEN_ITEMS) for (const m of glb(itemDef(r.id).model).mats) expect(known.has(m), `${r.id}: ${m}`).toBe(true);
  });
});
