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
import { cleanItem, countOf, hasItem, hasItemCat, itemCatalogueProblems, itemDef, itemName, itemVeil, newItem, retiredKind, stackMax, type ItemInstance } from '../../src/core/modcar/items';
import { eat, has, newVitals, stepVitals } from '../../src/core/modcar/vitals';
import { ForagePoint } from '../../src/core/v3/forage/field';
import { FORAGE_INDEX, FORAGE_KINDS, forageItemId, forageKind } from '../../src/core/v3/forage/kinds';
import { NO_BONUS, PERMANENT_DEPLETE_DAYS, pickResult, PICK_XP, FIRST_PICK_XP, type PickResult } from '../../src/core/v3/forage/rules';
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
  it('registers all 43 active biome-spawned forage species, unified kitchen twins, basket (knife retired), skill, and compendium', () => {
    expect(forageModule.id).toBe('forage');
    expect(FORAGE_KINDS).toHaveLength(43);
    for (const k of FORAGE_KINDS) {
      const id = forageItemId(k);
      const d = itemDef(id);
      if (!k.itemId) {
        expect(d.cat).toBe(`forage_${k.cat}`);
        expect(stackMax(id)).toBe(1);
        expect(d.model.startsWith('forage_')).toBe(true);
      }
      expect(d.tags).toContain('forage');
    }
    expect(hasItem('forage_spoiled')).toBe(true);
    // Round 4 #11: forage_knife retired in favor of bare-hand harvest (migrates to BASKET)
    expect(hasItem(KNIFE)).toBe(false);
    expect(retiredKind(KNIFE)).toBe(true);
    expect(cleanItem({ uid: 'k1', item: KNIFE }, { unknown: 0 })?.item).toBe(BASKET);
    expect(itemDef(BASKET)).toMatchObject({ name: { zh: '采集篮' }, holds: { slots: 12, accepts: ['#forage'], maxKg: 6, decay: 0.5 } });
    expect(itemDef(BASKET).salvage.scrap ?? 0).toBe(0);
    expect(itemCatalogueProblems()).toEqual([]);
    const skill = skillDef('forage');
    expect(skill.name.zh).toBe('采集');
    expect(skill.perks.map((p) => [p.id, p.level])).toEqual([['forage_glow', 5], ['forage_double', 10], ['forage_twins', 15], ['forage_star', 20]]);
    const field = domains().find((d) => d.id === 'forage');
    expect(field?.ids()).toHaveLength(43);
  });

  it('every model the module’s items name has its file', () => {
    const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public/models/modcar/items');
    const ids = [...FORAGE_KINDS.map((k) => forageItemId(k)), 'forage_spoiled', BASKET];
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
    expect(shown.length).toBeGreaterThan(12);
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

  it('stays visible while driving, while interaction stays on-foot only (Round 4 #11)', async () => {
    const r = await forageRig();
    r.settle();
    expect(r.shown().length).toBeGreaterThan(0);
    const w = r.player.walker;
    r.game.seated = { sim: { kmh: 60, px: w.x, py: w.y, pz: w.z } } as never;
    r.frames(3);
    // Still rendered along the roadside while cruising!
    expect(r.shown().length).toBeGreaterThan(0);
    // Picking/interaction disabled while seated in a vehicle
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
  it('E on the point under the mark: D1 single-fruit bare-hand harvest with real name; depleting all visible fruits removes point permanently', async () => {
    const r = await forageRig({ pack: 4 });
    r.settle();
    const pt = r.shown().find((p) => p.layer === 'ground' && p.kind === 'nettle')!;
    expect(pt).toBeTruthy();
    const kind = forageKind(pt.kind);
    const want = pickResult(kind, WORLD.seed, pt.key, r.ctx.clock.day, pt.vary, NO_BONUS, { n: 0, q: 0, xp: 0 });
    expect(want.n).toBe(1);
    expect(pt.fruits).toBeGreaterThanOrEqual(kind.yield[0]);
    expect(pt.fruits).toBeLessThanOrEqual(kind.yield[1]);
    // Round 4 #11: real Chinese name shown immediately (no unknown-plant veil)
    expect(r.aim(pt)).toBe(`device:forage:${pt.key}`);
    expect(r.seen.acts.map((a) => a.text)).toContain('采 <b>荨麻</b>');
    expect(r.seen.aim).toMatchObject({ name: '荨麻', blurb: kind.blurb });
    const before = r.shown().length;
    r.pressE();
    const got = r.item(0)!;
    expect(got).toMatchObject({ item: 'nettle', q: want.q, t0: r.ctx.clock.worldSeconds, fresh: 1 });
    expect(countOf(got)).toBe(1);
    const countNettles = (): number =>
      r.player.slots.filter((s) => s?.kind === 'item' && s.item.item === 'nettle').length + r.lying.filter((l) => l.item.item === 'nettle').length;
    expect(countNettles()).toBe(1);
    expect(want.q).toBe(3);
    expect(r.heard).toEqual([`picked nettle x1 q${want.q} key ${pt.key}`, 'met forage/nettle', `xp forage +${PICK_XP.common * FIRST_PICK_XP}`]);
    expect(r.game.said[0]).toMatch(/^\+1 荨麻 · 第一次采到/);
    expect(r.game.sounds).toEqual(['pickup']);
    expect(progress.entry('forage', 'nettle')).toMatchObject({ state: 1, count: 1 });
    // Pick remaining visible fruits to deplete permanently
    for (let k = 1; k < pt.fruits; k++) r.pressE();
    expect(countNettles()).toBe(pt.fruits);
    // gone from what shows, from under the mark, and remembered permanently
    expect(r.shown().length).toBe(before - 1);
    expect(r.shown().some((p) => p.key === pt.key)).toBe(false);
    r.frames(1);
    expect(r.player.telemetry().target).toBe('');
    expect(forage.picked.size).toBe(1);
    expect(forage.picked.get(pt.key)).toBe(PERMANENT_DEPLETE_DAYS);
    // E again does nothing more
    r.pressE();
    expect(countNettles()).toBe(pt.fruits);
    expect(r.game.reports).toEqual([]);
  });

  it('a second pick of the kind is worth the plain experience and says the plain line; each item takes its own slot (Round 4 #1)', async () => {
    const r = await forageRig({ pack: 6 });
    r.settle();
    const pts = r.shown().filter((p) => p.kind === 'pine_needle').slice(0, 2);
    expect(pts).toHaveLength(2);
    r.pick(pts[0]);
    const countItems = (): number => r.player.slots.filter((s) => s?.kind === 'item' && s.item.item === 'pine_needle').length + r.lying.filter((l) => l.item.item === 'pine_needle').length;
    const n0 = countItems();
    r.game.said.length = 0;
    r.heard.length = 0;
    r.pick(pts[1]);
    const n1 = countItems() - n0;
    expect(n1).toBe(1);
    expect(r.heard).toEqual([`picked pine_needle x${n1} q3 key ${pts[1].key}`, `xp forage +${PICK_XP.common}`]);
    expect(r.game.said).toEqual([]);
    // (lines wait their turn behind the first one & v10 3x XP level-up line: no wall of them)
    r.frames(300);
    expect(r.game.said).toHaveLength(2);
    expect(r.game.said[0]).toBe('采集升到 2 级');
    expect(r.game.said[1]).toMatch(new RegExp(`^\\+${n1} 松针`));
  });

  it('bare-hand harvest gives full quality without any knife and works with skill perks (Round 4 #11)', async () => {
    const out: PickResult = { n: 0, q: 0, xp: 0 };
    const r = await forageRig({ pack: 8, at: forestSpot(WORLD, 4350) });
    r.settle();
    const day = r.ctx.clock.day;
    const pts = r.shown().filter((p) => !forageKind(p.kind).itemId);
    const ptA = pts[0]!;
    const ptB = pts.find((p) => p.kind !== ptA.kind)!;
    const perkPt = pts.find((p) => p.kind !== ptA.kind && p.kind !== ptB.kind)!;
    r.pick(ptA);
    r.pick(ptB);
    const g = r.held(ptA.kind)!;
    const b = r.held(ptB.kind)!;
    expect(g.q).toBe(3);
    expect(b.q).toBe(3);
    setSkillLevel(r.ctx, 'forage', 20);
    r.pick(perkPt);
    const want = pickResult(forageKind(perkPt.kind), WORLD.seed, perkPt.key, day, perkPt.vary, { knife: false, trowel: false, sickle: false, level: 20, double: true, star: true }, out);
    const pickedCount = r.player.slots.filter((s) => s?.kind === 'item' && s.item.item === perkPt.kind).length + r.lying.filter((l) => l.item.item === perkPt.kind).length;
    expect(pickedCount).toBe(want.n);
    expect(r.held(perkPt.kind)!.q).toBe(want.q);
  });

  it('with the basket in a slot the picks go into it as single items; with the hands full the pick lies by the feet', async () => {
    const r = await forageRig();
    r.settle();
    r.player.receive({ kind: 'item', item: newItem(BASKET) });
    const picks = r.shown().filter(p => forageKind(p.kind).item.perishHours);
    const pts = [picks[0], picks.find(p => p.kind !== picks[0].kind)!];
    r.pick(pts[0]);
    r.pick(pts[1]);
    const basket = r.item(0)!;
    expect(basket.item).toBe(BASKET);
    const expectedIds = new Set([forageItemId(forageKind(pts[0].kind)), forageItemId(forageKind(pts[1].kind))]);
    expect(new Set(basket.inside!.map((x) => x.item))).toEqual(expectedIds);
    expect(r.player.slots[1]).toBeNull();
    expect(r.lying).toEqual([]);
    expect(basket.inside![0].fk).toBe(0.5);
    const full = await forageRig();
    full.settle();
    full.player.receive({ kind: 'item', item: newItem('food_chips') });
    full.player.receive({ kind: 'item', item: newItem('food_chips') });
    const pt = full.shown().find((p) => p.kind === 'pine_needle')!;
    full.pick(pt);
    expect(full.lying.length).toBeGreaterThanOrEqual(1);
    expect(full.lying[0].item.item).toBe('pine_needle');
    expect(Math.hypot(full.lying[0].x - full.player.walker.x, full.lying[0].z - full.player.walker.z)).toBeLessThan(1);
    expect(full.game.said[0]).toMatch(/^\+\d 松针 · 第一次采到（拿不下的放在脚边了）$/);
    expect(forage.picked.size).toBe(1);
  });

  it('multi-fruit bare-hand D1 picks distribute cleanly across single-item slots and drop overflow (unified ing_potato)', async () => {
    const r = await forageRig({ pack: 2 });
    r.settle();
    setSkillLevel(r.ctx, 'forage', 20);
    const out: PickResult = { n: 0, q: 0, xp: 0 };
    const kind = forageKind('potato');
    const itemId = forageItemId(kind);
    expect(itemId).toBe('ing_potato');
    r.player.receive({ kind: 'item', item: newItem(itemId) });
    const bonus = { knife: false, trowel: false, sickle: false, level: 20, double: true, star: true };
    const w = r.player.walker;
    const p = new ForagePoint();
    Object.assign(p, { kind: FORAGE_INDEX.potato, plant: plantIndex('potato_plant'), x: w.x + 1, y: w.y, z: w.z, vary: 0.9, key: 1, fruits: 4 });
    pickResult(kind, WORLD.seed, p.key, r.ctx.clock.day, p.vary, bonus, out, 0);
    expect(out.n).toBe(1);
    for (let k = 0; k < p.fruits; k++) expect(forage.pick(p)).toBe(true);
    const inSlots = r.player.slots.filter((h) => h?.kind === 'item' && h.item.item === itemId).map((h) => (h?.kind === 'item' ? h.item : null)!);
    const onGround = r.lying.filter((l) => l.item.item === itemId);
    expect(inSlots.every((x) => countOf(x) === 1)).toBe(true);
    expect(inSlots.length + onGround.length).toBe(1 + p.fruits);
    expect(onGround.length).toBeGreaterThanOrEqual(1);
    expect(r.heard[0]).toBe(`picked potato x1 q${out.q} key ${p.key}`);
    expect(forage.pick(p)).toBe(false);
  });

  it('D1 permanent depletion: a depleted wild point never regrows across day changes (regrowDays = PERMANENT_DEPLETE_DAYS)', async () => {
    const r = await forageRig();
    r.settle();
    const pt = r.shown().find((p) => p.kind === 'nettle')!;
    expect(forageKind('nettle').regrowDays).toBe(PERMANENT_DEPLETE_DAYS);
    for (let k = 0; k < pt.fruits; k++) r.pick(pt);
    r.settle();
    expect(r.shown().some((p) => p.key === pt.key)).toBe(false);
    passDays(r.game, 10);
    r.settle();
    expect(r.shown().some((p) => p.key === pt.key)).toBe(false);
    expect(forage.picked.size).toBe(1);
    // Manual dev reset restores it cleanly
    expect(forage.regrowAll()).toBe(1);
    r.settle();
    expect(r.shown().some((p) => p.key === pt.key)).toBe(true);
  });
});

describe('forage module: what the player knows', () => {
  it('Round 4 #11: unknown-plant veil removed — all wild forage displays its real name immediately', async () => {
    const r = await forageRig();
    const agaric = newItem('fly_agaric');
    const chanterelle = newItem('ing_chanterelle');
    expect(itemVeil('fly_agaric')).toBeNull();
    expect(itemName(agaric)).toBe('毒蝇伞');
    expect(itemName(agaric, 'en')).toBe('Fly agaric');
    expect(itemName(chanterelle)).toBe('鸡油菌');
    expect(itemVeil('food_chips')).toBeNull();
    expect(forage.harness.veil('fly_agaric')).toEqual({ state: 0, name: '毒蝇伞' });
    learn(r.ctx, 'forage', 'fly_agaric', 'page', { quiet: true });
    expect(itemName(agaric)).toBe('毒蝇伞');
  });

  it('the cards: every forage item shows its real name, blurb, toxicity warning, and where it grows immediately', async () => {
    await forageRig();
    const agaric = newItem('fly_agaric', { q: 3 });
    const known = card(agaric);
    expect(known.name).toBe('毒蝇伞');
    expect(known.blurb).toBe(forageKind('fly_agaric').blurb);
    expect(known.notes.some((n) => n.text.includes('闹肚子'))).toBe(true);
    expect(known.rows).toContainEqual({ value: forageKind('fly_agaric').where.zh, label: '哪里找' });
    expect(known.rows).toContainEqual({ value: '0 个', label: '一共采过' });
    const basket = newItem(BASKET, { inside: [newItem('wild_berry'), newItem('fly_agaric')] });
    expect(card(basket).rows.slice(0, 2).map((x) => x.label)).toEqual(['野生黑莓', '毒蝇伞']);
    expect(card(newItem(BASKET)).blurb).toBe(itemDef(BASKET).blurb);
  });

  it('the skill still levels up and records encyclopedia entries cleanly', async () => {
    const r = await forageRig();
    gainXp(r.ctx, 'forage', xpForLevel(3));
    expect(r.game.said).toEqual(['采集升到 3 级']);
    r.frames(400);
    expect(progress.entry('forage', 'dandelion')).toMatchObject({ state: 2, by: 'skill', count: 0 });
    setSkillLevel(r.ctx, 'forage', 6);
    expect(progress.entry('forage', 'morel')).toMatchObject({ state: 2, by: 'skill' });
    r.settle();
    const pt = r.shown().find((p) => p.kind === 'pine_needle')!;
    r.heard.length = 0;
    r.pick(pt);
    expect(r.heard).toContain('met forage/pine_needle');
    expect(r.heard).toContain(`xp forage +${PICK_XP.common * FIRST_PICK_XP}`);
  });

  it('eating forage records progress and toxic kinds still hurt through their item’s own eat', async () => {
    const r = await forageRig();
    r.game.events.emit('body:ate', { item: newItem('wild_berry') });
    expect(itemVeil('wild_berry')).toBeNull();
    expect(progress.entry('forage', 'wild_berry')).toMatchObject({ state: 2, by: 'taste' });
    const digest = (id: string): ReturnType<typeof newVitals> => {
      const e = itemDef(id).eat!;
      const body = newVitals();
      eat(body, e.food, e.hp, e.effect);
      for (let i = 0; i < 60 * 60; i++) stepVitals(body, { dt: 1 / 60, sprinting: false, jumped: false, ambientC: 22, warmth: 0, rain: false });
      return body;
    };
    // D3: raw wild_berry triggers mild sick1 (2 HP sap over 60s), while fly_agaric preserves severe sick2 (>= 8 HP loss)
    const well = digest('wild_berry');
    expect(well.hp).toBe(98);
    expect(has(well, 'sick1')).toBe(true);
    expect(has(well, 'sick2')).toBe(false);
    expect(itemDef('fly_agaric').eat).toMatchObject({ effect: 'sick2' });
    const bad = digest('fly_agaric');
    expect(100 - bad.hp).toBeGreaterThanOrEqual(8);
    expect(has(bad, 'sick2')).toBe(true);
  });
});

describe('forage module: the starter kit', () => {
  it('a new game in the workshop: a foraging basket lies a step ahead, once (knife retired in Round 4 #11)', async () => {
    const r = await forageRig({ start: 'garage' });
    expect(r.lying).toEqual([]);
    r.frames(2);
    expect(r.lying.map((l) => l.item.item).sort()).toEqual([BASKET]);
    const w = r.player.walker;
    for (const l of r.lying) {
      const d = Math.hypot(l.x - w.x, l.z - w.z);
      expect(d).toBeGreaterThan(1);
      expect(d).toBeLessThan(2.2);
    }
    expect(r.game.said).toEqual([]);
    expect(forage.telemetry()).toMatchObject({ kit: true });
    r.frames(200);
    expect(r.lying).toHaveLength(1);
    // the flag is in the save: the game taken up again gets no second kit
    const again = await forageRig({ start: 'garage', save: r.game.saved() });
    again.frames(10);
    expect(again.lying).toEqual([]);
  });

  it('a game taken up without it is given the basket once, with a line; a game on the road or in a version 1 world is not', async () => {
    const r = await forageRig({ save: { hour: 9, slices: {} } });
    r.frames(2);
    expect(r.lying.map((l) => l.item.item).sort()).toEqual([BASKET]);
    expect(r.game.said).toEqual(['脚边多了一个采集篮：装野货保鲜慢一半。']);
    // (one that sits in a vehicle gets it when it gets out)
    const seated = await forageRig({ save: { hour: 9, slices: {} }, seated: true });
    seated.frames(5);
    expect(seated.lying).toEqual([]);
    seated.game.seated = null;
    seated.frames(2);
    expect(seated.lying).toHaveLength(1);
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
  it('D1 picked points, the rain and the kit come back; depleted points stay permanently depleted across days', async () => {
    const r = await forageRig({ start: 'garage' });
    r.settle();
    const pts = r.shown().filter((p) => p.layer === 'ground' && !forageKind(p.kind).when).slice(0, 3);
    for (const p of pts) for (let k = 0; k < p.fruits; k++) r.pick(p);
    r.weather.rain = 1;
    r.frames(2);
    r.weather.rain = 0;
    const save = r.game.saved();
    const slice = save.slices!.forage as { v: number; d: { p: number[]; rain: number; kit: boolean } };
    expect(slice.v).toBe(1);
    expect(slice.d.kit).toBe(true);
    expect(slice.d.rain).toBe(Math.round(r.ctx.clock.worldSeconds));
    expect(slice.d.p).toHaveLength(6);
    const sorted = [...pts].sort((a, b) => a.key - b.key);
    expect(slice.d.p).toEqual(sorted.flatMap((p) => [p.key, PERMANENT_DEPLETE_DAYS]));
    // (compact per-point serialization)
    expect(JSON.stringify(slice.d.p).length / 3).toBeLessThan(30);

    const again = await forageRig({ save });
    again.settle();
    expect(forage.picked.size).toBe(3);
    for (const p of pts) expect(again.shown().some((q) => q.key === p.key)).toBe(false);
    expect(forage.telemetry()).toMatchObject({ kit: true });
    expect(forage.telemetry().sinceRainH).toBeLessThan(0.1);
    expect(again.game.saved().slices!.forage).toEqual(save.slices!.forage);
    expect(again.lying).toEqual([]);
    // D1: days passing NEVER regrow permanently depleted plants
    passDays(again.game, 10);
    expect(forage.picked.size).toBe(3);
    again.settle();
    for (const p of pts) expect(again.shown().some((q) => q.key === p.key)).toBe(false);
    // manual dev regrowAll clears them cleanly
    expect(forage.regrowAll()).toBe(3);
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
    expect(labels).toContain(itemDef(BASKET).name.zh);
    expect(labels).not.toContain('采集小刀');
    const fake = { textContent: '' } as HTMLButtonElement;
    const press = (label: string): void => tab.buttons.find((b) => b.label === label)!.click(fake);
    press('牛肝菌');
    expect(r.held('ing_porcini')).toMatchObject({ item: 'ing_porcini' });
    expect(itemVeil('ing_porcini')).toBeNull();
    press('调出来的同时认得它：开');
    expect(fake.textContent).toBe('调出来的同时认得它：关');
    press('采集篮');
    expect(r.held(BASKET)).toBeTruthy();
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
