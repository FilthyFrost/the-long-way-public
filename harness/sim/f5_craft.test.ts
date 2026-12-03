/**
 * F5 (docs/V3/plan/finish.md §六): recycling and making. Two materials — scrap, which anything gives a little of, and
 * components, which only what has a motor or a board in it gives; what the recycler gives against the plan's table;
 * the bench's list, which is what one has learnt to make; blueprints learnt with the right button and used up; the
 * sheets' places down the road, each with the next sheet not learnt yet.
 */
import { describe, expect, it } from 'vitest';
import { newInstance } from '../../src/core/modcar/build';
import { BLUEPRINT_RECIPES, blueprintOf, chapterAt, chapterAtV9, CHAPTER_END_KM, CHAPTER_END_KM_V9, CHAPTER_KM, CHAPTER_KM_V9, chapterRange, chapterRangeV9, itemSalvage, nextBlueprint, partSalvage, partStars, RECIPES, recipeDef, recipeOfBlueprint, recipeOpen, sheetAt, SHEET_KEPT_M, stockOf, toolSalvage, type Cost, type Makes } from '../../src/core/modcar/crafting';
import { hasItem, itemDef, ITEMS, MATERIAL_IDS, MATERIALS, newItem } from '../../src/core/modcar/items';
import { PARTS, partDef } from '../../src/core/modcar/parts';
import { plan, SCHEDULE_V9, SCHEDULE_V10 } from '../../src/core/modcar/schedule';
import { newTool } from '../../src/core/modcar/tools';
import type { GameContext } from '../../src/game/modcar/kernel/context';
import type { HandsUse, Held } from '../../src/game/modcar/player';
import { costWords } from '../../src/game/modcar/v3/blueprints/index';
import { Blueprints } from '../../src/game/modcar/v3/blueprints/system';
// (the modules' own things — Nomad Drive's tools, the fishing's rods, the blueprints — registered as the game installs them)
import.meta.glob('../../src/game/modcar/v3/*/index.ts', { eager: true });

const salvageOfMade = (m: Makes): Cost => {
  if (m.kind === 'item') return itemSalvage(newItem(m.item));
  if (m.kind === 'tool') return toolSalvage(newTool(m.tool, { litres: 0, ...(m.tier ? { tier: m.tier } : {}) }));
  const out: Cost = { ...partSalvage(newInstance(m.part)) };
  if (m.tire) {
    const t = partSalvage(newInstance(m.tire));
    for (const k of MATERIAL_IDS) if (t[k]) out[k] = (out[k] ?? 0) + (t[k] ?? 0);
  }
  return out;
};

describe('F5: two materials', () => {
  it('scrap and components, and nothing else anywhere', () => {
    expect([...MATERIAL_IDS]).toEqual(['scrap', 'components']);
    expect(MATERIALS.scrap.name.zh).toBe('废料');
    expect(MATERIALS.components.name.zh).toBe('元件');
    for (const d of ITEMS) for (const k of Object.keys(d.salvage)) expect(MATERIAL_IDS, `${d.id}: ${k}`).toContain(k);
    for (const p of PARTS) for (const k of Object.keys(partSalvage(newInstance(p.id)))) expect(MATERIAL_IDS, `${p.id}: ${k}`).toContain(k);
  });

  it('a game kept before there were two: its chemicals are its components, one for one; its organics are gone', () => {
    expect(stockOf({ scrap: 12, organics: 30, chemicals: 7 })).toEqual({ scrap: 12, components: 7 });
    expect(stockOf({ scrap: 5, components: 2 })).toEqual({ scrap: 5, components: 2 });
    expect(stockOf({ scrap: 5, components: 2, chemicals: 3 })).toEqual({ scrap: 5, components: 5 });
    expect(stockOf(null)).toEqual({ scrap: 0, components: 0 });
    expect(stockOf({ scrap: -3, components: Number.NaN })).toEqual({ scrap: 0, components: 0 });
  });

  it('hardware, crates, furniture and junk recycle cleanly while food, drinks and meds NEVER recycle into scrap', () => {
    expect(itemSalvage(newItem('food_chips'))).toEqual({});
    expect(itemSalvage(newItem('drink_water'))).toEqual({});
    expect(itemSalvage(newItem('med_bandage'))).toEqual({});
    expect(itemDef('food_chips').salvage).toEqual({});
    expect(itemDef('crate_parts').salvage).toEqual({ scrap: 20 });
    expect(itemSalvage(newItem('crate_parts'))).toEqual({ scrap: 20 });
    expect(itemSalvage(newItem('crate_supps'))).toEqual({ scrap: 5 });
    expect(itemSalvage(newItem('junk_chair'))).toEqual({ scrap: 5 });
    expect(itemSalvage(newItem('junk_bag'))).toEqual({ scrap: 1 });
  });
});

describe('F5: what the recycler gives (the plan\'s table)', () => {
  const range = (cat: string, key: 'scrap' | 'components'): [number, number] => {
    const vs = PARTS.filter((p) => p.cat === cat).map((p) => partSalvage(newInstance(p.id))[key] ?? 0);
    return [Math.min(...vs), Math.max(...vs)];
  };

  it('an engine 13–117 scrap and 1–10 components, a gearbox 7–39 and 1–5, a turbo 7–59 and 1–8 (v10 0.65x wear-scaled salvage), by its stars', () => {
    const within = (r: [number, number], lo: number, hi: number): void => {
      expect(r[0]).toBeGreaterThanOrEqual(lo);
      expect(r[1]).toBeLessThanOrEqual(hi);
    };
    within(range('engine', 'scrap'), 13, 117);
    within(range('engine', 'components'), 1, 10);
    within(range('gearbox', 'scrap'), 7, 39);
    within(range('gearbox', 'components'), 1, 5);
    within(range('turbo', 'scrap'), 7, 59);
    within(range('turbo', 'components'), 1, 8);
    // more stars, more of both
    const engines = PARTS.filter((p) => p.cat === 'engine').sort((a, b) => partStars(a.id) - partStars(b.id));
    const lo = partSalvage(newInstance(engines[0].id));
    const hi = partSalvage(newInstance(engines[engines.length - 1].id));
    expect(hi.scrap!).toBeGreaterThan(lo.scrap!);
    expect(hi.components!).toBeGreaterThan(lo.components!);
  });

  it('a tyre, a door, a bonnet: 1–20 scrap (v10 0.65x salvage) and no components', () => {
    for (const cat of ['tire', 'door', 'hood']) {
      const s = range(cat, 'scrap');
      expect(s[0]).toBeGreaterThanOrEqual(1);
      expect(s[1]).toBeLessThanOrEqual(20);
      expect(range(cat, 'components')).toEqual([0, 0]);
    }
  });

  it('components only from what has a motor or a board in it', () => {
    const cats = new Set(PARTS.filter((p) => (partSalvage(newInstance(p.id)).components ?? 0) > 0 && p.id !== 'roof_solar').map((p) => p.cat));
    expect([...cats].sort()).toEqual(['battery', 'engine', 'gearbox', 'radio', 'turbo']);
    const things = ITEMS.filter((d) => (d.salvage.components ?? 0) > 0)
      .map((d) => d.id)
      .sort();
    expect(things).toEqual([
      'crate_chem', 'crate_lye', 'junk_camera', 'junk_clockradio', 'junk_fax', 'junk_record',
      'junk_solar_lamp', 'junk_transceiver', 'junk_tv', 'junk_tv_dead', 'kit_hob', 'nd_camera',
      'nd_charger', 'nd_coffee_machine', 'nd_flashlight', 'nd_fridge', 'nd_grinder',
      'nd_metal_detector', 'nd_polisher', 'nd_recycler', 'nd_workbench', 'rod_sea',
    ].sort());
    // a television, a fax, a transceiver: ten or so and three or four; a fridge 18 and 6; a box of each sort
    for (const id of ['junk_tv', 'junk_fax', 'junk_transceiver']) {
      const s = itemDef(id).salvage;
      expect(s.scrap).toBeGreaterThanOrEqual(8);
      expect(s.scrap).toBeLessThanOrEqual(12);
      expect([3, 4]).toContain(s.components);
    }
    expect(itemDef('nd_fridge').salvage).toEqual({ scrap: 18, components: 6 });
    expect(itemDef('crate_parts').salvage).toEqual({ scrap: 20 });
    expect([10, 12]).toContain(itemDef('crate_chem').salvage.components);
    expect(itemDef('crate_chem').salvage.scrap).toBeUndefined();
  });
});

describe('F5: what the bench makes', () => {
  it('the list: the plastic scraper from the start, everything else from a sheet, chapter by chapter, at the plan\'s amounts', () => {
    expect(RECIPES.filter((r) => recipeOpen(r)).map((r) => r.id)).toEqual(['scraper_1']);
    expect(recipeDef('scraper_1').cost).toEqual({ scrap: 50 });
    const table: Record<string, [number, number, number]> = {
      crowbar: [1, 40, 0], jerrycan: [1, 60, 0], battery: [1, 20, 2],
      roof_rack: [2, 70, 0], ladder: [2, 45, 0], grinder: [2, 90, 8], polisher: [2, 90, 8], bat_std: [2, 40, 2], rad_std: [2, 60, 0],
      cot: [3, 70, 0], wall_shelf: [3, 40, 0], pegboard: [3, 40, 0], tire_kit: [3, 35, 0], bat_repair: [3, 35, 1], rain_bucket: [3, 50, 2], coffee_machine: [3, 70, 6], moto_rack: [3, 80, 0],
      van_bench: [4, 150, 10], engine_kit: [4, 60, 3], rad_big: [4, 95, 4], creel: [4, 30, 0], spoon: [4, 15, 0], rod_swift: [4, 120, 6], fridge: [4, 100, 12], hitch_ball: [4, 40, 0], planter: [4, 60, 0],
      bat_house: [5, 80, 10], roof_solar: [5, 120, 15], charger: [5, 40, 4], wheel_road: [5, 80, 0], van_recycler: [5, 160, 14], hob: [5, 80, 8], shovel: [5, 50, 0], rod_rack: [5, 30, 0], rod_pro: [5, 220, 14],
      metal_detector: [6, 110, 12], locker: [6, 90, 0], rod_sea: [6, 350, 24],
      rod_heron: [6, 280, 20],
    };
    expect(BLUEPRINT_RECIPES.map((r) => r.id)).toEqual(Object.keys(table));
    for (const r of BLUEPRINT_RECIPES) {
      const [chapter, scrap, comp] = table[r.id];
      expect(r.chapter, r.id).toBe(chapter);
      expect(r.cost, r.id).toEqual(comp ? { scrap, components: comp } : { scrap });
    }
    // in the order their sheets come: no chapter before an earlier one's
    for (let i = 1; i < BLUEPRINT_RECIPES.length; i++) expect(BLUEPRINT_RECIPES[i].chapter).toBeGreaterThanOrEqual(BLUEPRINT_RECIPES[i - 1].chapter);
    // (only the night rod's sheet is not found down the road)
    expect(BLUEPRINT_RECIPES.filter((r) => r.rare).map((r) => r.id)).toEqual(['rod_heron']);
  });

  it('makes no food, no medicine, no clothes and no paint any more (docs/V3/plan/finish.md §七)', () => {
    for (const r of RECIPES) {
      if (r.makes.kind === 'tool') expect(r.makes.tool, r.id).not.toBe('spray');
      if (r.makes.kind === 'item') expect(['food', 'drink', 'med', 'wear', 'pack'], r.id).not.toContain(itemDef(r.makes.item).cat);
    }
  });

  it('made, a thing is worth less to the recycler than it cost: half of each material at the most', () => {
    for (const r of RECIPES) {
      const back = salvageOfMade(r.makes);
      for (const m of MATERIAL_IDS) expect(back[m] ?? 0, `${r.id}: ${m}`).toBeLessThanOrEqual(Math.max(1, (r.cost[m] ?? 0) / 2));
    }
  });

  it('a sheet for every making that is learnt: called by what it makes, a thing of its own', () => {
    for (const r of BLUEPRINT_RECIPES) {
      const id = blueprintOf(r.id);
      expect(hasItem(id), id).toBe(true);
      const d = itemDef(id);
      expect(d.name.zh).toBe(`图纸：${r.name.zh}`);
      expect(d.tags).toContain('blueprint');
      expect(d.blurb).toContain('按 E 学会');
      expect(d.blurb).toContain(costWords(r.cost));
      expect(recipeOfBlueprint(id)).toBe(r);
    }
    expect(costWords({ scrap: 30, components: 2 })).toBe('废料 30、元件 2');
    expect(blueprintOf('roof_rack')).toBe('bp_roof_rack');
    expect(recipeOfBlueprint('nd_crowbar')).toBeNull();
    expect(recipeOfBlueprint('bp_nothing')).toBeNull();
    expect(hasItem(blueprintOf('scraper_1'))).toBe(false);
    // (what the roof rack's, the ladder's and the motorcycle rack's make are parts, fitted as parts are)
    for (const id of ['roof_rack', 'ladder', 'moto_rack']) expect(partDef((recipeDef(id).makes as { part: string }).part).id).toBe(id);
  });
});

describe('F5: learning', () => {
  const rig = (): { learned: Set<string>; said: string[]; flashed: string[]; slots: (Held | null)[]; use: HandsUse } => {
    const learned = new Set<string>();
    const said: string[] = [];
    const flashed: string[] = [];
    const slots: (Held | null)[] = [{ kind: 'item', item: newItem('bp_roof_rack') }, null];
    const hands: HandsUse[] = [];
    const ctx = {
      player: { hands, slots, sel: 0, flashWhy: (w: string) => flashed.push(w) },
      learned,
      learn: (r: string) => (learned.has(r) ? false : (learned.add(r), true)),
      sound: () => undefined,
      ui: { say: (t: string) => said.push(t) },
    } as unknown as GameContext;
    new Blueprints().init(ctx);
    return { learned, said, flashed, slots, use: hands[0] };
  };

  it('a sheet in the hands: the right button learns it, the sheet is used up, and it is on the bench\'s list for good', () => {
    const r = rig();
    const h = r.slots[0]!;
    expect(r.use.claims(h)).toBe(true);
    expect(r.use.takesF?.(h)).toBe(true);
    expect(r.use.words?.(h)).toEqual([{ keys: ['E'], text: '学会 <b>车顶行李架</b>' }]);
    expect(recipeOpen(recipeDef('roof_rack'), r.learned)).toBe(false);
    // (the button held as the sheet came into the hands: nothing — it was down for something else)
    r.use.step?.(h, 1 / 60, true);
    expect(r.learned.size).toBe(0);
    r.use.step?.(h, 1 / 60, false);
    r.use.step?.(h, 1 / 60, true);
    expect([...r.learned]).toEqual(['roof_rack']);
    expect(r.slots[0]).toBeNull();
    expect(r.said[0]).toContain('学会了：车顶行李架');
    expect(recipeOpen(recipeDef('roof_rack'), r.learned)).toBe(true);
    // (a thing that is no sheet is not its business)
    expect(r.use.claims({ kind: 'item', item: newItem('nd_crowbar') })).toBe(false);
  });

  it('one known already says so and stays in the hands', () => {
    const r = rig();
    r.learned.add('roof_rack');
    const h = r.slots[0]!;
    expect(r.use.words?.(h)).toEqual([{ keys: ['E'], text: '学会 <b>车顶行李架</b>', off: true, why: '已经会做车顶行李架了' }]);
    r.use.step?.(h, 1 / 60, false);
    r.use.step?.(h, 1 / 60, true);
    expect(r.slots[0]).toBe(h);
    expect(r.flashed).toEqual(['已经会做车顶行李架了']);
    expect(r.said).toEqual([]);
  });
});

describe('F5: the sheets down the road', () => {
  it('the chapters by the kilometre (v10 0–60 km scale: 8, 16, 26, 36, 48, end 60; frozen v9: 14, 35, 60, 90, 125, end 150)', () => {
    expect([0, 7.9, 8, 15.9, 16, 26, 36, 48, 60, 500].map(chapterAt)).toEqual([1, 1, 2, 2, 3, 4, 5, 6, 6, 6]);
    expect([...CHAPTER_KM].slice(2)).toEqual([8, 16, 26, 36, 48]);
    expect(CHAPTER_END_KM).toBe(60);
    expect([0, 13.9, 14, 34.9, 35, 60, 90, 125, 150, 500].map(chapterAtV9)).toEqual([1, 1, 2, 2, 3, 4, 5, 6, 6, 6]);
    expect([...CHAPTER_KM_V9].slice(2)).toEqual([14, 35, 60, 90, 125]);
    expect(CHAPTER_END_KM_V9).toBe(150);
  });

  it('the next sheet: the first not learnt, of a chapter one has come to; never the one a lake\'s master has', () => {
    const none = new Set<string>();
    expect(nextBlueprint(1, none)?.id).toBe('crowbar');
    expect(nextBlueprint(1, new Set(['crowbar', 'jerrycan', 'battery']))).toBeNull();
    expect(nextBlueprint(2, none)?.id).toBe('crowbar');
    expect(nextBlueprint(2, new Set(['crowbar']))?.id).toBe('jerrycan');
    expect(nextBlueprint(2, new Set(['crowbar', 'jerrycan', 'battery', 'roof_rack', 'ladder', 'grinder', 'polisher', 'bat_std', 'rad_std']))).toBeNull();
    expect(nextBlueprint(3, new Set(['crowbar', 'jerrycan', 'battery', 'roof_rack', 'ladder', 'grinder', 'polisher', 'bat_std', 'rad_std']))?.id).toBe('cot');
    // (one in the hands, one lying at a place just passed: the one after)
    expect(nextBlueprint(2, none, (r) => r === 'crowbar' || r === 'jerrycan')?.id).toBe('battery');
    const all = new Set(BLUEPRINT_RECIPES.filter((r) => !r.rare).map((r) => r.id));
    expect(nextBlueprint(6, all)).toBeNull();
  });

  it('a place keeps its sheet until it is learnt; the next place has another; a sheet missed comes again further on', () => {
    const learned = new Set<string>();
    const kept = new Map<string, { r: string; s: number }>();
    // two places of the second chapter, within SHEET_KEPT_M (3.5 km) of each other
    expect(sheetAt('a', 2, 15_000, learned, kept)?.id).toBe('crowbar');
    expect(sheetAt('a', 2, 15_000, learned, kept)?.id).toBe('crowbar');
    expect(sheetAt('b', 2, 16_500, learned, kept)?.id).toBe('jerrycan');
    expect(kept.get('a')).toEqual({ r: 'crowbar', s: 15_000 });
    // the first one's learnt: asked again (one comes back), that place has the next one neither learnt nor at the other
    learned.add('crowbar');
    expect(sheetAt('a', 2, 15_000, learned, kept)?.id).toBe('battery');
    // one in the hands is not given again
    expect(sheetAt('c', 2, 17_500, learned, kept, (r) => r === 'roof_rack')?.id).toBe('ladder');
    // further on than SHEET_KEPT_M (3.5 km) from where it lay, a sheet not learnt comes again: the jerrycan's, left at b
    expect(SHEET_KEPT_M).toBe(3_500);
    expect(sheetAt('d', 3, 16_500 + SHEET_KEPT_M + 500, learned, kept)?.id).toBe('jerrycan');
    // nothing left to learn so far: nothing (the place has something else), and the place is forgotten
    for (const r of BLUEPRINT_RECIPES) if (r.chapter <= 2) learned.add(r.id);
    kept.set('e', { r: 'crowbar', s: 28_000 });
    expect(sheetAt('e', 2, 28_000, learned, kept)).toBeNull();
    expect(kept.has('e')).toBe(false);
  });

  it('the plan (v9 & v10): in each of chapters 1–6 as many places as it has sheets and one more, within its kilometres; endless recovery beyond arc end', () => {
    for (const seed of [7, 1000, 8919, 31337]) {
      const p9 = plan(seed, 300, 'standard', SCHEDULE_V9).filter((f) => 'blueprint' in f.thing);
      for (let c = 1; c <= 6; c++) {
        const here = p9.filter((f) => f.entry.startsWith(`bp${c}_`));
        const [a, b] = chapterRangeV9(c);
        expect(here.length, `v9 chapter ${c}`).toBe(BLUEPRINT_RECIPES.filter((r) => r.chapter === c && !r.rare).length + 1);
        for (const f of here) {
          expect(f.s / 1000).toBeGreaterThanOrEqual(a);
          expect(f.s / 1000).toBeLessThanOrEqual(b);
        }
      }
      const far9 = p9.filter((f) => f.entry === 'bp_endless').map((f) => f.s / 1000);
      expect(far9[0]).toBeGreaterThanOrEqual(CHAPTER_END_KM_V9);
      expect(far9[0]).toBeLessThanOrEqual(CHAPTER_END_KM_V9 + 8);
      for (let i = 1; i < far9.length; i++) {
        expect(far9[i] - far9[i - 1]).toBeGreaterThanOrEqual(12 - 1e-6);
        expect(far9[i] - far9[i - 1]).toBeLessThanOrEqual(16 + 1e-6);
      }
      // 44 finite road slots cover all 38 road blueprints before 150 km (v9) and before 60 km (v10)
      const by150 = p9.filter((f) => f.s <= CHAPTER_END_KM_V9 * 1000).length;
      expect(by150).toBe(44);
      expect(by150).toBeGreaterThanOrEqual(BLUEPRINT_RECIPES.filter((r) => !r.rare).length);

      const p10 = plan(seed, 120, 'standard', SCHEDULE_V10).filter((f) => 'blueprint' in f.thing);
      for (let c = 1; c <= 6; c++) {
        const here = p10.filter((f) => f.entry.startsWith(`bp${c}_`));
        const [a, b] = chapterRange(c);
        expect(here.length, `v10 chapter ${c}`).toBe(BLUEPRINT_RECIPES.filter((r) => r.chapter === c && !r.rare).length + 1);
        for (const f of here) {
          expect(f.s / 1000).toBeGreaterThanOrEqual(a);
          expect(f.s / 1000).toBeLessThanOrEqual(b);
        }
      }
      const by60 = p10.filter((f) => f.s <= CHAPTER_END_KM * 1000).length;
      expect(by60).toBe(44);
    }
  });

  it('driven (v9 & v10): taking and learning every sheet as it comes, each is learnt in its chapter respecting minKm, none twice', () => {
    for (const [label, table, toKm, chAt] of [
      ['v9', SCHEDULE_V9, 220, chapterAtV9],
      ['v10', SCHEDULE_V10, 120, chapterAt],
    ] as const) {
      for (const seed of [7, 1000, 8919]) {
        const learned = new Set<string>();
        const kept = new Map<string, { r: string; s: number }>();
        const order: string[] = [];
        plan(seed, toKm, 'standard', table)
          .filter((f) => 'blueprint' in f.thing)
          .forEach((f, i) => {
            const r = sheetAt(`p${i}`, (f.thing as { blueprint: number }).blueprint, f.s, learned, kept);
            if (!r) return;
            expect(learned.has(r.id), `${label}:${seed}:${r.id}`).toBe(false);
            // (never a sheet of a chapter one has not come to, nor before minKm)
            expect(r.chapter, `${label}:${seed}:${r.id}`).toBeLessThanOrEqual(chAt(f.s / 1000));
            if (r.minKm !== undefined) expect(f.s / 1000, `${label}:${seed}:${r.id}`).toBeGreaterThanOrEqual(r.minKm);
            learned.add(r.id);
            order.push(r.id);
          });
        expect(new Set(order), `${label}:${seed}`).toEqual(new Set(BLUEPRINT_RECIPES.filter((r) => !r.rare).map((r) => r.id)));
        expect(order.length, `${label}:${seed}`).toBe(38);
      }
    }
  });

  it('driven past every other place: what was missed comes again — by 320 km everything of chapters 1–5 is learnt, what is left is of the last ones', () => {
    const learned = new Set<string>();
    const kept = new Map<string, { r: string; s: number }>();
    plan(7, 320, 'standard', SCHEDULE_V9)
      .filter((f) => 'blueprint' in f.thing)
      .forEach((f, i) => {
        const r = sheetAt(`p${i}`, (f.thing as { blueprint: number }).blueprint, f.s, learned, kept);
        // (every other place is driven past: its sheet stays there)
        if (r && i % 2 === 0) learned.add(r.id);
      });
    const seq = BLUEPRINT_RECIPES.filter((r) => !r.rare);
    const left = seq.filter((r) => !learned.has(r.id));
    expect(learned.size).toBeGreaterThanOrEqual(27);
    expect(left.every((r) => r.chapter >= 5), left.map((r) => r.id).join(' ')).toBe(true);
    expect(seq.filter((r) => r.chapter <= 4).every((r) => learned.has(r.id))).toBe(true);
  });
});
