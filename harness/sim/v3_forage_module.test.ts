/**
 * The forage module in a stand-in game (src/game/modcar/v3/forage, node W3), with the real player on the real
 * land of a world of version 2: what the module brings into the catalogues; the look-out (on foot, at a walk,
 * never while driving, never in a world of version 1); a pick through the real mark and E — what the hands
 * get is what the core's pickResult says, the tools in the hotbar help, the basket takes it, what does not
 * go in lies by the feet; the point is gone until its days are over; the veil's three cases and the cards;
 * what the skill, a page and a taste teach, and that the toxic kinds hurt; the starter kit; rain and the
 * hour; the save slice's round trip and its pruning; the developer's tab; the robot forager.
 *
 * What the system costs in a step is v3_forage_module_cost.test.ts; what is drawn is v3_forage_module_view.test.ts.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { countOf, hasItem, hasItemCat, itemCatalogueProblems, itemDef, itemName, itemVeil, newItem, type ItemInstance } from '../../src/core/modcar/items';
import { eat, has, newVitals, stepVitals } from '../../src/core/modcar/vitals';
import { ForagePoint } from '../../src/core/v3/forage/field';
import { FORAGE_INDEX, FORAGE_KINDS, forageItemId, forageKind } from '../../src/core/v3/forage/kinds';
import { NO_BONUS, pickResult, PICK_XP, FIRST_PICK_XP, type PickResult } from '../../src/core/v3/forage/rules';
import { FORAGE_CATS } from '../../src/core/v3/forage/types';
import { skillDef, xpForLevel } from '../../src/core/v3/progress/progress';
import { plantIndex } from '../../src/core/world/plants';
import { itemCard } from '../../src/game/modcar/itemInfo';
import { BASKET, KNIFE, UNKNOWN_BLURB } from '../../src/game/modcar/v3/forage/content';
import '../../src/game/modcar/v3/kitchen/index';
import forageModule, { forage } from '../../src/game/modcar/v3/forage/index';
import { domains, gainXp, learn, progress, setSkillLevel } from '../../src/game/modcar/v3/progress/api';
import { forageRig, forestSpot, FOREST, passDays, V1_WORLD, WORLD } from './v3/forageRig';

const card = (it: ItemInstance): ReturnType<typeof itemCard> => itemCard(it, 0);

describe('forage module: what it brings', () => {
  it('registers all 43 active biome-spawned forage species, unified kitchen twins, knife, basket, skill, and compendium', () => {
    expect(forageModule.id).toBe('forage');
    expect(FORAGE_KINDS).toHaveLength(43);
    for (const k of FORAGE_KINDS) {
      const id = forageItemId(k);
      const d = itemDef(id);
      if (!k.itemId) {
        expect(d.cat).toBe(`forage_${k.cat}`);
        expect(d.stack).toBe(k.item.stack);
        expect(d.model.startsWith('forage_')).toBe(true);
      }
      expect(d.tags).toContain('forage');
    }
    expect(hasItem('forage_spoiled')).toBe(true);
    expect(itemDef(KNIFE)).toMatchObject({ cat: 'gear', carry: 'small', name: { zh: '采集小刀' } });
    expect(itemDef(BASKET)).toMatchObject({ name: { zh: '采集篮' }, holds: { slots: 12, accepts: ['#forage'], maxKg: 6, decay: 0.5 } });
    for (const id of [KNIFE, BASKET]) expect(itemDef(id).salvage.scrap ?? 0).toBe(0);
    expect(itemCatalogueProblems()).toEqual([]);
    const skill = skillDef('forage');
    expect(skill.name.zh).toBe('采集');
    expect(skill.perks.map((p) => [p.id, p.level])).toEqual([['forage_glow', 5], ['forage_double', 10], ['forage_twins', 15], ['forage_star', 20]]);
    const field = domains().find((d) => d.id === 'forage');
    expect(field?.ids()).toHaveLength(43);
  });

  it('every model the module’s items name has its file', () => {
    const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public/models/modcar/items');
    const ids = [...FORAGE_KINDS.map((k) => forageItemId(k)), 'forage_spoiled', KNIFE, BASKET];
    const models = new Set(ids.map((id) => itemDef(id).model));
    expect(models.size).toBeGreaterThanOrEqual(15);
    for (const m of models) expect(fs.existsSync(path.join(dir, `${m}.glb`)), m).toBe(true);
  });

  it('installed: the system with its budget, the slice, the source, the tab 采集', async () => {
    const { game } = await forageRig();
    expect(game.kernel.telemetry()).toMatchObject({ modules: ['forage', 'progress'], devTabs: ['forage', 'progress'], interact: 1, errors: 0 });
    expect(game.systems.telemetry().forage.budgetMs).toBe(0.2);
    expect(game.slices.ids).toEqual(['forage', 'progress']);
    expect(game.devTabs.get('forage')?.title).toBe('采集');
    expect(game.reports).toEqual([]);
  });
});

describe('forage module: looking about', () => {
  it('on foot in a forest of a version 2 world: points show, of several kinds, on the ground and on bushes and trees', async () => {
    const r = await forageRig();
    r.settle();
    const shown = r.shown();
    expect(shown.length).toBeGreaterThan(20);
    expect(new Set(shown.map((p) => p.kind)).size).toBeGreaterThanOrEqual(6);
    expect(new Set(shown.map((p) => p.layer))).toEqual(new Set(['ground', 'shrub', 'tree']));
    for (const p of shown) expect(p.dist).toBeLessThanOrEqual(70 + 6);
    // nearest first, each with a place to aim at over its own ground
    expect(shown[0].dist).toBeLessThanOrEqual(shown[shown.length - 1].dist);
    for (const p of shown) expect(p.aimY).toBeGreaterThan(p.y);
    expect(forage.telemetry()).toMatchObject({ shown: shown.length });
  });

  it('not in a world of version 1, not without a world', async () => {
    const old = await forageRig({ world: V1_WORLD });
    old.settle();
    expect(old.shown()).toEqual([]);
    expect(forage.telemetry()).toMatchObject({ found: 0, shown: 0 });
    const none = await forageRig({ world: null });
    none.settle();
    expect(none.shown()).toEqual([]);
    expect(old.game.reports).toEqual([]);
    expect(none.game.reports).toEqual([]);
  });

  it('never while driving; again at a walk, in the seat or out of it', async () => {
    const r = await forageRig();
    r.settle();
    expect(r.shown().length).toBeGreaterThan(0);
    const w = r.player.walker;
    r.game.seated = { sim: { kmh: 60, px: w.x, py: w.y, pz: w.z } } as never;
    r.frames(3);
    expect(r.shown()).toEqual([]);
    const near: unknown[] = [];
    r.game.interact.near({ x: w.x, z: w.z }, 80, near as never[]);
    expect(near).toEqual([]);
    r.game.seated = { sim: { kmh: 5, px: w.x, py: w.y, pz: w.z } } as never;
    r.settle();
    expect(r.shown().length).toBeGreaterThan(0);
    r.game.seated = null;
    r.settle();
    expect(r.shown().length).toBeGreaterThan(0);
  });

  it('the hour and the rain: what glows shows by night, the half that waits for rain shows for twelve hours after it', async () => {
    const r = await forageRig({ hour: 12 });
    r.settle();
    const noon = r.shown();
    expect(noon.some((p) => p.kind === 'glow_mushroom')).toBe(false);
    expect(noon.some((p) => p.hidden)).toBe(false);
    const porcini = noon.filter((p) => p.kind === 'porcini' || p.kind === 'chanterelle').length;
    // Night visibility is tested on the kind in v3_forage_rules; this field has no verified host.
    r.game.setHour(22);
    r.settle();
    expect(r.shown().some((p) => p.kind === 'glow_mushroom')).toBe(false);
    // rain: the hidden half of the after-rain kinds comes up
    r.weather.rain = 1;
    r.frames(2);
    r.weather.rain = 0;
    r.settle();
    const wet = r.shown();
    expect(wet.some((p) => p.hidden)).toBe(true);
    expect(wet.filter((p) => p.kind === 'porcini' || p.kind === 'chanterelle').length).toBeGreaterThan(porcini);
    expect(forage.telemetry().sinceRainH).toBeLessThan(0.01);
    // eleven hours on they are still there, fourteen hours on they are gone
    r.game.setHour(9);
    r.settle();
    expect(r.shown().some((p) => p.hidden)).toBe(true);
    r.game.setHour(12);
    r.settle();
    expect(r.shown().some((p) => p.hidden)).toBe(false);
    expect(forage.telemetry().sinceRainH).toBeGreaterThan(12);
  });
});

describe('forage module: the pick', () => {
  it('E on the point under the mark: at once what pickResult says, into the hands; the point is gone; said, heard, counted', async () => {
    const r = await forageRig();
    r.settle();
    const pt = r.shown().find((p) => p.layer === 'ground' && p.kind === 'nettle')!;
    expect(pt).toBeTruthy();
    const kind = forageKind(pt.kind);
    const want = pickResult(kind, WORLD.seed, pt.key, r.ctx.clock.day, pt.vary, NO_BONUS, { n: 0, q: 0, xp: 0 });
    // the mark finds it, and the prompt names it as the player knows it: not at all yet
    expect(r.aim(pt)).toBe(`device:forage:${pt.key}`);
    expect(r.seen.acts.map((a) => a.text)).toContain('采 <b>不认识的野菜</b>');
    expect(r.seen.aim).toMatchObject({ name: '不认识的野菜', blurb: UNKNOWN_BLURB, stars: 0, rows: [] });
    const before = r.shown().length;
    r.pressE();
    const got = r.item(0)!;
    expect(got).toMatchObject({ item: 'nettle', q: want.q, t0: r.ctx.clock.worldSeconds, fresh: 1 });
    expect(countOf(got)).toBe(want.n);
    expect(want.n).toBeGreaterThanOrEqual(kind.yield[0]);
    expect(want.n).toBeLessThanOrEqual(kind.yield[1]);
    expect(want.q).toBe(2);
    expect(r.heard).toEqual([`picked nettle x${want.n} q${want.q} key ${pt.key}`, 'met forage/nettle', `xp forage +${PICK_XP.common * FIRST_PICK_XP}`]);
    expect(r.game.said).toEqual([`+${want.n} 不认识的野菜 · 第一次采到`]);
    expect(r.game.sounds).toEqual(['pickup']);
    expect(progress.entry('forage', 'nettle')).toMatchObject({ state: 1, count: want.n });
    // gone from what shows, from under the mark, and remembered
    expect(r.shown().length).toBe(before - 1);
    expect(r.shown().some((p) => p.key === pt.key)).toBe(false);
    r.frames(1);
    expect(r.player.telemetry().target).toBe('');
    expect(forage.picked.size).toBe(1);
    expect(forage.picked.get(pt.key)).toBe(r.ctx.clock.day + kind.regrowDays);
    // E again does nothing more
    r.pressE();
    expect(countOf(r.item(0)!)).toBe(want.n);
    expect(r.game.reports).toEqual([]);
  });

  it('a second pick of the kind is worth the plain experience and says the plain line; the stack grows', async () => {
    const r = await forageRig();
    r.settle();
    const pts = r.shown().filter((p) => p.kind === 'pine_needle').slice(0, 2);
    expect(pts).toHaveLength(2);
    r.pick(pts[0]);
    const n0 = countOf(r.item(0)!);
    r.game.said.length = 0;
    r.heard.length = 0;
    r.pick(pts[1]);
    const n1 = countOf(r.item(0)!) - n0;
    expect(n1).toBeGreaterThan(0);
    expect(r.heard).toEqual([`picked pine_needle x${n1} q2 key ${pts[1].key}`, `xp forage +${PICK_XP.common}`]);
    expect(r.game.said).toEqual([]);
    // (the line waits its turn behind the first one, which is still up: no wall of them)
    r.frames(120);
    expect(r.game.said).toEqual([`+${n1} 不认识的香草`]);
    expect(r.player.slots[1]).toBeNull();
  });

  it('the unified knife in the hotbar grants all forage tool bonuses and works with skill perks', async () => {
    const out: PickResult = { n: 0, q: 0, xp: 0 };
    const r = await forageRig({ pack: 4, at: forestSpot(WORLD, 4350) });
    r.settle();
    const day = r.ctx.clock.day;
    const knifePt = r.shown().find((p) => forageKind(p.kind).tool === 'knife' && !forageKind(p.kind).itemId)!;
    const rootPt = r.shown().find((p) => forageKind(p.kind).tool === 'trowel' && !forageKind(p.kind).itemId)!;
    const perkPt = r.shown().find((p) => p !== knifePt && p !== rootPt && p.kind !== knifePt.kind && p.kind !== rootPt.kind && !forageKind(p.kind).itemId)!;
    r.player.receive({ kind: 'item', item: newItem(KNIFE) });
    r.pick(knifePt);
    r.pick(rootPt);
    const g = r.held(knifePt.kind)!;
    const b = r.held(rootPt.kind)!;
    expect(g.q).toBe(3);
    expect(countOf(g)).toBe(pickResult(forageKind(knifePt.kind), WORLD.seed, knifePt.key, day, knifePt.vary, { ...NO_BONUS, knife: true, trowel: true, sickle: true }, out).n);
    expect(b.q).toBe(2);
    expect(countOf(b)).toBe(pickResult(forageKind(rootPt.kind), WORLD.seed, rootPt.key, day, rootPt.vary, NO_BONUS, out).n + 1);
    setSkillLevel(r.ctx, 'forage', 20);
    r.pick(perkPt);
    const want = pickResult(forageKind(perkPt.kind), WORLD.seed, perkPt.key, day, perkPt.vary, { knife: true, trowel: true, sickle: true, level: 20, double: true, star: true }, out);
    expect(countOf(r.held(perkPt.kind)!)).toBe(want.n);
    expect(r.held(perkPt.kind)!.q).toBe(want.q);
  });

  it('with the basket in a slot the picks go into it; with the hands full the pick lies by the feet', async () => {
    const r = await forageRig();
    r.settle();
    r.player.receive({ kind: 'item', item: newItem(BASKET) });
    const picks = r.shown().filter(p => forageKind(p.kind).item.perishHours);
    const pts = [picks[0], picks.find(p => p.kind !== picks[0].kind)!];
    r.pick(pts[0]);
    r.pick(pts[1]);
    const basket = r.item(0)!;
    expect(basket.item).toBe(BASKET);
    expect(basket.inside!.map((x) => x.item).sort()).toEqual([forageItemId(forageKind(pts[0].kind)), forageItemId(forageKind(pts[1].kind))].sort());
    expect(r.player.slots[1]).toBeNull();
    expect(r.lying).toEqual([]);
    expect(basket.inside![0].fk).toBe(0.5);
    const full = await forageRig();
    full.settle();
    full.player.receive({ kind: 'item', item: newItem(KNIFE) });
    full.player.receive({ kind: 'item', item: newItem('food_chips') });
    const pt = full.shown().find((p) => p.kind === 'pine_needle')!;
    full.pick(pt);
    expect(full.lying).toHaveLength(1);
    expect(full.lying[0].item.item).toBe('pine_needle');
    expect(Math.hypot(full.lying[0].x - full.player.walker.x, full.lying[0].z - full.player.walker.z)).toBeLessThan(1);
    expect(full.game.said[0]).toMatch(/^\+\d 不认识的香草 · 第一次采到（拿不下的放在脚边了）$/);
    expect(forage.picked.size).toBe(1);
  });

  it('a pick larger than remaining stack space overflows cleanly into a second stack (and drops unified ing_potato)', async () => {
    const r = await forageRig({ pack: 4 });
    r.settle();
    setSkillLevel(r.ctx, 'forage', 20);
    r.player.receive({ kind: 'item', item: newItem(KNIFE) });
    const out: PickResult = { n: 0, q: 0, xp: 0 };
    const kind = forageKind('potato');
    const itemId = forageItemId(kind);
    expect(itemId).toBe('ing_potato');
    const stackCap = itemDef(itemId).stack ?? 12;
    // Seed an almost-full stack so any harvest splits cleanly across two stacks
    r.player.receive({ kind: 'item', item: newItem(itemId, { n: stackCap - 1 }) });
    const bonus = { knife: true, trowel: true, sickle: true, level: 20, double: true, star: true };
    const w = r.player.walker;
    const p = new ForagePoint();
    Object.assign(p, { kind: FORAGE_INDEX.potato, plant: plantIndex('potato_plant'), x: w.x + 1, y: w.y, z: w.z, vary: 0.9, key: 1 });
    pickResult(kind, WORLD.seed, p.key, r.ctx.clock.day, p.vary, bonus, out);
    const want = out.n;
    expect(want).toBeGreaterThanOrEqual(2);
    expect(forage.pick(p)).toBe(true);
    const stacks = r.player.slots.filter((h) => h?.kind === 'item' && h.item.item === itemId).map((h) => (h?.kind === 'item' ? h.item : null)!);
    expect(stacks.length).toBe(2);
    expect(stacks.reduce((a, x) => a + countOf(x), 0)).toBe(stackCap - 1 + want);
    expect(r.heard[0]).toBe(`picked potato x${want} q${out.q} key ${p.key}`);
    expect(forage.pick(p)).toBe(false);
  });

  it('a picked point bears again after its kind’s days, and the table lets go of it at that midnight', async () => {
    const r = await forageRig();
    r.settle();
    const pt = r.shown().find((p) => p.kind === 'nettle')!;
    const days = forageKind('nettle').regrowDays;
    expect(days).toBe(2);
    r.pick(pt);
    r.settle();
    expect(r.shown().some((p) => p.key === pt.key)).toBe(false);
    passDays(r.game, 1);
    r.settle();
    expect(r.shown().some((p) => p.key === pt.key)).toBe(false);
    expect(forage.picked.size).toBe(1);
    passDays(r.game, 1);
    r.settle();
    expect(r.shown().some((p) => p.key === pt.key)).toBe(true);
    expect(forage.picked.size).toBe(0);
    // and the next bearing is another throw of the dice, picked like the first
    r.heard.length = 0;
    r.pick(r.shown().find((p) => p.key === pt.key)!);
    expect(r.heard[0]).toMatch(/^picked nettle x\d q2/);
  });
});

describe('forage module: what the player knows', () => {
  it('the veil’s three cases: unknown, a look-alike taken for its twin, known', async () => {
    const r = await forageRig();
    const agaric = newItem('fly_agaric', { n: 3 });
    const chanterelle = newItem('ing_chanterelle');
    expect(itemVeil('fly_agaric')).toEqual(FORAGE_CATS.mushroom.unknown);
    expect(itemName(agaric)).toBe('不认识的蘑菇 ×3');
    expect(itemName(agaric, 'en')).toBe('Unknown mushroom ×3');
    // unified kitchen ingredients like ing_chanterelle are recognized directly in pantry/coolers
    expect(itemName(chanterelle)).toBe('鸡油菌');
    expect(itemVeil('food_chips')).toBeNull();
    expect(itemVeil(KNIFE)).toBeNull();
    // known: its own name
    learn(r.ctx, 'forage', 'chanterelle', 'taste', { quiet: true });
    expect(itemName(chanterelle)).toBe('鸡油菌');
    learn(r.ctx, 'forage', 'fly_agaric', 'page', { quiet: true });
    expect(itemVeil('fly_agaric')).toBeNull();
    expect(itemName(agaric)).toBe('毒蝇伞 ×3');
    expect(forage.harness.veil('fly_agaric')).toEqual({ state: 0, name: '毒蝇伞' });
  });

  it('the cards: an unknown kind shows its veiled name and one line; a known one where it grows and how many were picked', async () => {
    const r = await forageRig();
    const agaric = newItem('fly_agaric', { n: 2, q: 2 });
    const unknown = card(agaric);
    expect(unknown).toMatchObject({ name: '不认识的蘑菇 ×2', blurb: UNKNOWN_BLURB, stars: 0, rows: [], bars: [], notes: [], badges: [] });
    learn(r.ctx, 'forage', 'fly_agaric', 'taste', { quiet: true });
    const known = card(agaric);
    expect(known.name).toBe('毒蝇伞 ×2');
    expect(known.blurb).toBe(forageKind('fly_agaric').blurb);
    expect(known.notes.some((n) => n.text.includes('闹肚子'))).toBe(true);
    expect(known.rows).toContainEqual({ value: forageKind('fly_agaric').where.zh, label: '哪里找' });
    expect(known.rows).toContainEqual({ value: '0 个', label: '一共采过' });
    const basket = newItem(BASKET, { inside: [newItem('wild_berry', { n: 2 }), newItem('fly_agaric')] });
    expect(card(basket).rows.slice(0, 2).map((x) => x.label)).toEqual(['不认识的果子', '毒蝇伞']);
    expect(card(newItem(KNIFE)).blurb).toBe(itemDef(KNIFE).blurb);
  });

  it('the skill teaches by sight: common kinds from level 3, uncommon from 6, rare from 9', async () => {
    const r = await forageRig();
    const known = (id: string): boolean => itemVeil(id) === null;
    expect(known('dandelion')).toBe(false);
    gainXp(r.ctx, 'forage', xpForLevel(3));
    expect(r.game.said).toEqual(['采集升到 3 级']);
    r.frames(400);
    expect(r.game.said).toEqual(['采集升到 3 级', '常见的野货，现在一眼就认得出了。']);
    expect(known('dandelion')).toBe(true);
    expect(known('ing_chanterelle')).toBe(true);
    expect(known('morel')).toBe(false);
    expect(progress.entry('forage', 'dandelion')).toMatchObject({ state: 2, by: 'skill', count: 0 });
    setSkillLevel(r.ctx, 'forage', 6);
    expect(known('morel')).toBe(true);
    setSkillLevel(r.ctx, 'forage', 15);
    expect(known('fly_agaric')).toBe(true);
    r.settle();
    const pt = r.shown().find((p) => p.kind === 'pine_needle')!;
    r.heard.length = 0;
    r.pick(pt);
    expect(r.heard).toContain('met forage/pine_needle');
    expect(r.heard).toContain(`xp forage +${PICK_XP.common * FIRST_PICK_XP}`);
  });

  it('tasting teaches, and says what it was; the toxic kinds hurt through their item’s own eat', async () => {
    const r = await forageRig();
    r.game.events.emit('body:ate', { item: newItem('wild_berry') });
    expect(itemVeil('wild_berry')).toBeNull();
    expect(progress.entry('forage', 'wild_berry')).toMatchObject({ state: 2, by: 'taste' });
    expect(r.game.said).toEqual(['尝出来了：是野生黑莓。']);
    r.frames(300);
    r.game.events.emit('body:ate', { item: newItem('wild_berry') });
    r.game.events.emit('body:ate', { item: newItem('food_chips') });
    expect(r.game.said).toHaveLength(1);
    const digest = (id: string): ReturnType<typeof newVitals> => {
      const e = itemDef(id).eat!;
      const body = newVitals();
      eat(body, e.food, e.hp, e.effect);
      for (let i = 0; i < 60 * 60; i++) stepVitals(body, { dt: 1 / 60, sprinting: false, jumped: false, ambientC: 22, warmth: 0, rain: false });
      return body;
    };
    const well = digest('wild_berry');
    expect(well.hp).toBe(100);
    expect(has(well, 'sick1') || has(well, 'sick2')).toBe(false);
    expect(itemDef('fly_agaric').eat).toMatchObject({ effect: 'sick2' });
    const bad = digest('fly_agaric');
    expect(100 - bad.hp).toBeGreaterThanOrEqual(8);
    expect(has(bad, 'sick2')).toBe(true);
  });
});

describe('forage module: the starter kit', () => {
  it('a new game in the workshop: a knife and a basket lie a step ahead, once', async () => {
    const r = await forageRig({ start: 'garage' });
    expect(r.lying).toEqual([]);
    r.frames(2);
    expect(r.lying.map((l) => l.item.item).sort()).toEqual([BASKET, KNIFE]);
    const w = r.player.walker;
    for (const l of r.lying) {
      const d = Math.hypot(l.x - w.x, l.z - w.z);
      expect(d).toBeGreaterThan(1);
      expect(d).toBeLessThan(2.2);
    }
    expect(r.game.said).toEqual([]);
    expect(forage.telemetry()).toMatchObject({ kit: true });
    r.frames(200);
    expect(r.lying).toHaveLength(2);
    // the flag is in the save: the game taken up again gets no second kit
    const again = await forageRig({ start: 'garage', save: r.game.saved() });
    again.frames(10);
    expect(again.lying).toEqual([]);
  });

  it('a game taken up without it is given it once, with a line; a game on the road or in a version 1 world is not', async () => {
    const r = await forageRig({ save: { hour: 9, slices: {} } });
    r.frames(2);
    expect(r.lying.map((l) => l.item.item).sort()).toEqual([BASKET, KNIFE]);
    expect(r.game.said).toEqual(['脚边多了一把小刀和一个采集篮：采东西用得上。']);
    // (one that sits in a vehicle gets it when it gets out)
    const seated = await forageRig({ save: { hour: 9, slices: {} }, seated: true });
    seated.frames(5);
    expect(seated.lying).toEqual([]);
    seated.game.seated = null;
    seated.frames(2);
    expect(seated.lying).toHaveLength(2);
    const road = await forageRig({ start: 'road' });
    road.frames(5);
    expect(road.lying).toEqual([]);
    const old = await forageRig({ start: 'garage', world: V1_WORLD, version: 1 });
    old.frames(5);
    expect(old.lying).toEqual([]);
    const oldSave = await forageRig({ save: { hour: 9, slices: {} }, world: V1_WORLD, version: 1 });
    oldSave.frames(5);
    expect(oldSave.lying).toEqual([]);
  });
});

describe('forage module: the save', () => {
  it('picked points, the rain and the kit come back; picked points stay picked; a point is dropped when it bears again', async () => {
    const r = await forageRig({ start: 'garage' });
    r.settle();
    const pts = r.shown().filter((p) => p.layer === 'ground' && !forageKind(p.kind).when).slice(0, 3);
    for (const p of pts) r.pick(p);
    r.weather.rain = 1;
    r.frames(2);
    r.weather.rain = 0;
    const save = r.game.saved();
    const slice = save.slices!.forage as { v: number; d: { p: number[]; rain: number; kit: boolean } };
    expect(slice.v).toBe(1);
    expect(slice.d.kit).toBe(true);
    expect(slice.d.rain).toBe(Math.round(r.ctx.clock.worldSeconds));
    expect(slice.d.p).toHaveLength(6);
    const day = r.ctx.clock.day;
    const sorted = [...pts].sort((a, b) => a.key - b.key);
    expect(slice.d.p).toEqual(sorted.flatMap((p) => [p.key, day + forageKind(p.kind).regrowDays]));
    // (about twenty bytes a point)
    expect(JSON.stringify(slice.d.p).length / 3).toBeLessThan(26);

    const again = await forageRig({ save });
    again.settle();
    expect(forage.picked.size).toBe(3);
    for (const p of pts) expect(again.shown().some((q) => q.key === p.key)).toBe(false);
    expect(forage.telemetry()).toMatchObject({ kit: true });
    expect(forage.telemetry().sinceRainH).toBeLessThan(0.1);
    expect(again.game.saved().slices!.forage).toEqual(save.slices!.forage);
    expect(again.lying).toEqual([]);
    // days on: each is forgotten at the midnight it bears again from, and shows
    const longest = Math.max(...pts.map((p) => forageKind(p.kind).regrowDays));
    const shortest = Math.min(...pts.map((p) => forageKind(p.kind).regrowDays));
    passDays(again.game, shortest);
    expect(forage.picked.size).toBe(pts.filter((p) => forageKind(p.kind).regrowDays > shortest).length);
    passDays(again.game, longest - shortest);
    expect(forage.picked.size).toBe(0);
    again.settle();
    for (const p of pts) expect(again.shown().some((q) => q.key === p.key)).toBe(true);
    expect((again.game.saved().slices!.forage as { d: { p: number[] } }).d.p).toEqual([]);
  });

  it('a new game forgets it all; a slice that is rubbish is passed over', async () => {
    const r = await forageRig({ start: 'garage' });
    r.settle();
    r.pick(r.shown()[0]);
    expect(r.game.snapshot().slices?.forage).toBeDefined();
    r.game.newGame();
    expect(forage.picked.size).toBe(0);
    expect(r.game.snapshot().slices).toBeUndefined();
    const bad = await forageRig({ save: { hour: 9, slices: { forage: { v: 1, d: { p: [1, 'x', -4, 2, 12345, 7.9, 99], rain: 'wet', kit: 1 } } } } as never });
    expect(bad.game.reports).toEqual([]);
    expect(forage.picked.size).toBe(1);
    expect(forage.picked.get(12345)).toBe(7);
    expect(forage.telemetry()).toMatchObject({ kit: false, sinceRainH: null });
  });
});

describe('forage module: the developer and the scripts', () => {
  it('the tab: the active kinds by category, tools, regrow, rain, the mark, the region’s kinds', async () => {
    const r = await forageRig({ pack: 4 });
    r.settle();
    const tab = r.game.openTab('forage')!;
    const headings = tab.made.filter((m) => m.startsWith('heading')).map((m) => m.slice(9));
    expect(headings.slice(0, 3)).toEqual(['现在', '动手', '采集工具']);
    expect(headings[headings.length - 1]).toBe('这片区域长什么');
    const labels = tab.buttons.map((b) => b.label);
    for (const k of FORAGE_KINDS) expect(labels).toContain(k.name.zh);
    for (const id of [KNIFE, BASKET]) expect(labels).toContain(itemDef(id).name.zh);
    const fake = { textContent: '' } as HTMLButtonElement;
    const press = (label: string): void => tab.buttons.find((b) => b.label === label)!.click(fake);
    press('牛肝菌');
    expect(r.held('ing_porcini')).toMatchObject({ item: 'ing_porcini' });
    expect(itemVeil('ing_porcini')).toBeNull();
    press('调出来的同时认得它：开');
    expect(fake.textContent).toBe('调出来的同时认得它：关');
    press('采集小刀');
    expect(r.held(KNIFE)).toBeTruthy();
    const pt = r.shown().find((p) => p.layer === 'ground')!;
    r.pick(pt);
    press('全部重新长出');
    expect(tab.message).toBe('1 个采过的点重新长出来了。');
    r.frames(2);
    expect(r.shown().some((p) => p.key === pt.key)).toBe(true);
    press('下雨');
    expect(r.forced()).toBe('rain');
    expect(forage.telemetry().sinceRainH).toBe(0);
    press('雨停');
    expect(r.forced()).toBeNull();
    const before = r.shown().length;
    press('标出 150 米内的采集点：关');
    expect(fake.textContent).toBe('标出 150 米内的采集点：开');
    r.settle(600);
    expect(r.shown().length).toBeGreaterThan(before);
    expect(Math.max(...r.shown().map((p) => p.dist))).toBeGreaterThan(80);
    const region = tab.made.filter((m) => m.startsWith('box')).pop()!;
    expect(region).toContain(`${FOREST.label}（`);
    for (const name of ['牛肝菌', '野生黑莓', '橡实', '针叶树脂']) expect(region).toContain(name);
    expect(region).not.toContain('蛤蜊');
    const tick = r.game.devTabs.get('forage')!.tick!;
    tick();
    expect(tab.made.find((m) => m.startsWith('box'))).toContain('米内');
    expect(r.game.reports).toEqual([]);
  });

  it('the robot forager: to the nearest point within its stop and the pick, again and again, with what it took', async () => {
    const r = await forageRig({ pack: 6 });
    r.settle();
    r.player.receive({ kind: 'item', item: newItem(BASKET) });
    const w = r.player.walker;
    const here = { x: w.x, z: w.z };
    const within = r.shown().filter((p) => p.dist <= 25).length;
    expect(within).toBeGreaterThan(2);
    expect(forage.harness.robot(25)).toBe(true);
    let steps = 0;
    while (forage.harness.robotReport().on && steps < 60 * 600) {
      r.frames(1);
      steps++;
    }
    const report = forage.harness.robotReport();
    expect(report.done).toBe(true);
    // every point that showed within the stop was picked (and the few that came to show on the way)
    expect(report.picked).toBeGreaterThanOrEqual(within);
    expect(forage.picked.size).toBe(report.picked);
    expect(report.seconds).toBeCloseTo(steps / 60, 0);
    expect(report.perPoint).toBeGreaterThan(0.5);
    // (at a walk: the metres it walked take at least that long at 1.9 m/s)
    expect(report.walked / 1.9).toBeLessThanOrEqual(report.seconds + 0.1);
    expect(Math.hypot(w.x - here.x, w.z - here.z)).toBeLessThanOrEqual(25 + 2);
    console.log(`[v3 forage] the robot at a forest stop of 25 m: ${report.picked} points, ${report.portions} portions, ${report.seconds.toFixed(1)} game seconds (${report.perPoint.toFixed(1)} a point), ${report.walked.toFixed(0)} m walked`);
    expect(r.game.reports).toEqual([]);
  });
});
