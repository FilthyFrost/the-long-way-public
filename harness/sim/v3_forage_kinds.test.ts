/**
 * The table of forage kinds (src/core/v3/forage/kinds.ts) and its items (items.ts): the catalogue is whole,
 * the numbers hang together, the rows register as items, and what plants bear are kinds that exist.
 */
import { describe, expect, it } from 'vitest';
import { itemCatalogueProblems, itemDef, newItem, registerItemCat, registerItems, stackMax } from '../../src/core/modcar/items';
import { PLANTS } from '../../src/core/world/plants';
import { forageItemCat, forageItemCats, forageItemRows, SPOILED_FORAGE } from '../../src/core/v3/forage/items';
import { FORAGE_INDEX, FORAGE_KINDS, forageItemId, forageKind } from '../../src/core/v3/forage/kinds';
import '../../src/game/modcar/v3/kitchen/index';
import { FORAGE_CATS, type ForageCat } from '../../src/core/v3/forage/types';

describe('the 43 active biome-spawned kinds of forage (zero zombies)', () => {
  it('are 43, as many of each category as the catalogue says, each with an id of its own and a name in both languages', () => {
    expect(FORAGE_KINDS.length).toBe(43);
    expect(new Set(FORAGE_KINDS.map((k) => k.id)).size).toBe(43);
    for (const cat of Object.keys(FORAGE_CATS) as ForageCat[]) expect(FORAGE_KINDS.filter((k) => k.cat === cat).length, cat).toBe(FORAGE_CATS[cat].count);
    for (const k of FORAGE_KINDS) {
      expect(k.id).toMatch(/^[a-z][a-z0-9_]*$/);
      expect(k.name.zh.length).toBeGreaterThan(0);
      expect(k.name.en.length).toBeGreaterThan(0);
      expect(k.blurb.length).toBeGreaterThan(3);
      expect(k.where.zh.length).toBeGreaterThan(3);
      expect(k.where.en.length).toBeGreaterThan(3);
      expect(FORAGE_INDEX[k.id]).toBe(FORAGE_KINDS.indexOf(k));
    }
    expect(() => forageKind('no_such_kind')).toThrow();
  });

  it('numbers hang together: a raw portion is a snack, soft things go off, the rare are few and slow to come back', () => {
    for (const k of FORAGE_KINDS) {
      expect(k.yield[0]).toBeGreaterThanOrEqual(1);
      expect(k.yield[1]).toBeGreaterThanOrEqual(k.yield[0]);
      expect(k.yield[1]).toBeLessThanOrEqual(4);
      expect(k.regrowDays).toBeGreaterThanOrEqual(1);
      expect(k.item.mass).toBeGreaterThan(0);
      expect(k.item.stack).toBe(1);
      if (k.item.eat) expect(k.item.eat.food).toBeLessThanOrEqual(14);
      if (k.cat === 'resource' && k.id !== 'honeycomb') expect(k.item.eat).toBeUndefined();
      if (k.cat === 'mushroom') expect(k.item.perishHours).toBeLessThanOrEqual(48);
      if (k.item.tags?.includes('stone') || k.item.tags?.includes('chemical')) expect(k.item.perishHours).toBeUndefined();
    }
    const common = FORAGE_KINDS.filter((k) => k.rarity === 'common' && k.item.eat && k.item.eat.food > 0 && k.item.eat.hp >= 0);
    const mean = common.reduce((a, k) => a + k.item.eat!.food, 0) / common.length;
    expect(mean * 15).toBeGreaterThan(40);
    expect(mean * 15).toBeLessThan(160);
  });

  it('poisonous fly_agaric makes one severely ill (sick2) and hurts at once, while all other non-exempt D3 raw wild foods trigger sick1', () => {
    const severe = FORAGE_KINDS.filter((k) => k.item.eat?.effect === 'sick2');
    expect(severe.map((k) => k.id)).toEqual(['fly_agaric']);
    expect(forageKind('fly_agaric').item.eat!.hp).toBeLessThan(0);
    expect(forageKind('fly_agaric').item.eat!.food).toBe(1);
    const edible = FORAGE_KINDS.filter((k) => k.item.eat !== undefined);
    const rawMild = edible.filter((k) => k.item.eat!.effect === 'sick1');
    const rawSafe = edible.filter((k) => !k.item.eat!.effect);
    // Only honeycomb (D3 whitelist ing_honey) is raw-safe edible; all other 35 non-toxic edible wild plants cause sick1
    expect(rawSafe.map((k) => k.id)).toEqual(['honeycomb']);
    expect(rawMild.length).toBe(edible.length - 2);
  });

  it('register as items: standalone species + unified kitchen twins + spoiled forage, with nothing wrong in the catalogue', () => {
    for (const c of forageItemCats()) registerItemCat(c);
    registerItems(forageItemRows());
    expect(itemCatalogueProblems()).toEqual([]);
    for (const k of FORAGE_KINDS) {
      const id = forageItemId(k);
      const d = itemDef(id);
      if (!k.itemId) {
        expect(d.cat).toBe(forageItemCat(k.cat));
        expect(stackMax(id)).toBe(k.item.stack);
        if (k.item.perishHours) expect(d.perish).toEqual({ hours: k.item.perishHours, into: SPOILED_FORAGE });
      }
      expect(d.tags).toContain('forage');
      // Round 4 #1: global zero-stacking — every forage item occupies a single slot (n stripped)
      const one = newItem(id, { n: 2 });
      expect(one.n).toBeUndefined();
      expect(stackMax(id)).toBe(1);
    }
    expect(stackMax(SPOILED_FORAGE)).toBe(1);
  });

  it('what plants bear are active forage kinds; every active forage kind is borne by a plant', () => {
    const borne = new Set<string>();
    for (const p of PLANTS) {
      if (!p.bears) continue;
      expect(FORAGE_INDEX[p.bears.forage], `${p.id} bears ${p.bears.forage}`).toBeDefined();
      borne.add(p.bears.forage);
    }
    const missing = FORAGE_KINDS.filter((k) => !borne.has(k.id)).map((k) => k.id);
    expect(missing).toEqual([]);
  });
});
