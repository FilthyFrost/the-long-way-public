import { describe, expect, it } from 'vitest';
import { RECIPES } from '../../src/core/modcar/crafting';
import { cleanItem, isFoodOrConsumableDef, itemDef, itemName, ITEMS, newItem, salvageOf } from '../../src/core/modcar/items';
import { liquidOf, newTool, pour, pourTank, siphonTank, tankUse, toolName, toolUse } from '../../src/core/modcar/tools';
import { Buffs } from '../../src/core/v3/cooking/buffs';
import { cook, dishOf } from '../../src/core/v3/kitchen/cook';
import { DISHES, RETIRED_DISHES } from '../../src/core/v3/kitchen/dishes';
import { dishItem, ingItem } from '../../src/core/v3/kitchen/items';
import { FOODS } from '../../src/core/v3/kitchen/pantry';
import { CROP_IDS, ND_SEEDS } from '../../src/core/v3/nd/items';
import { flowWhy, itemVessel, nonWaterToolWhy, pour as pourWater, pumpVessel, toolVessel } from '../../src/core/v3/nd/water';
import { cardHtml } from '../../src/game/modcar/cards';
import { itemCard, toolCard } from '../../src/game/modcar/itemInfo';
import '../../src/game/modcar/v3/forage';
import '../../src/game/modcar/v3/fishing';
import '../../src/game/modcar/v3/kitchen';
import '../../src/game/modcar/v3/nd-garden';
import '../../src/game/modcar/v3/nd-water';

describe('Pillar 1: Held food / drink / ingredient / meal stat cards', () => {
  it('marks every consumable with showStatsHeld and renders concrete numeric rows & freshness/liquid even in compact held mode', () => {
    const steak = newItem(dishItem('steak'), {
      state: { meal: { food: 78, water: 0, stars: 3, perfect: 1, ware: 'kit_plate', buffs: [{ id: 'sturdy', sec: 78, strength: 1.25, slot: 'meal' }] } },
    });
    const steakCard = itemCard(steak, 0);
    expect(steakCard.showStatsHeld).toBe(true);
    const steakHtml = cardHtml(steakCard, true, false);
    expect(steakHtml).toContain('+78');
    expect(steakHtml).toContain('饱腹');
    expect(steakHtml).toContain('大力士');
    expect(steakHtml).toContain('完美');

    // Held emergent meal shows dynamic name everywhere (itemName + cardHtml)
    const em = newItem(dishItem('em_fry_meat'), {
      state: { meal: { food: 66, water: 0, stars: 2, zh: '鸡肉炒番茄', en: 'Pan-fried chicken & tomato', buffs: [{ id: 'sturdy', sec: 55, slot: 'meal' }] } },
    });
    expect(itemName(em)).toBe('鸡肉炒番茄');
    const emHtml = cardHtml(itemCard(em, 0), true, false);
    expect(emHtml).toContain('鸡肉炒番茄');
    expect(emHtml).toContain('+66');

    // Held coffee mug shows liquid name ('咖啡') AND both buffs even in compact mode
    const mug = newItem('nd_mug', { litres: 0.25, state: { liquid: 'coffee' } });
    const mugHtml = cardHtml(itemCard(mug, 0), true, false);
    expect(mugHtml).toContain('咖啡');
    expect(mugHtml).toContain('暖身抗寒');
    expect(mugHtml).toContain('疾风提神');

    // Held raw catalyst ingredient (chili) shows raw stats, freshness bar, AND cooking catalyst
    const chili = newItem('ing_chili');
    const chiliHtml = cardHtml(itemCard(chili, 0), true, false);
    expect(chiliHtml).toContain('入锅催化');
    expect(chiliHtml).toContain('暖身抗寒');
    expect(chiliHtml).toContain('新鲜程度');

    // ing_milk has NO duplicate eat block anymore
    const milk = newItem('ing_milk', { litres: 1 });
    const milkCard = itemCard(milk, 0);
    expect(itemDef('ing_milk').eat).toBeUndefined();
    expect(milkCard.rows.filter((r) => r.label.includes('饱腹')).length).toBe(1);
    expect(milkCard.rows.some((r) => r.label.includes('大力士'))).toBe(true);
  });
});

describe('Pillar 2: Buffs total duration, newest-buff seq priority & slot refresh', () => {
  it('tracks total duration, latest() recency, fallback on expiration, and upgrades drink->meal slot', () => {
    const buffs = new Buffs();
    buffs.add('speed', 30, 'drink', 1.0);
    expect(buffs.latest()?.id).toBe('speed');
    expect(buffs.latest()?.total).toBe(30);

    buffs.add('sturdy', 60, 'meal', 1.25);
    expect(buffs.latest()?.id).toBe('sturdy');
    expect(buffs.latest()?.total).toBe(60);

    // Re-triggering speed moves speed to newest (highest seq)
    buffs.add('speed', 25, 'drink', 1.0);
    expect(buffs.latest()?.id).toBe('speed');

    // When speed expires after 31s, latest() seamlessly falls back to sturdy!
    buffs.step(31);
    expect(buffs.latest()?.id).toBe('sturdy');
    expect(buffs.left('sturdy')).toBeCloseTo(29, 1);

    // Drink->meal slot promotion prevents eviction when adding 2 more drinks
    const b2 = new Buffs();
    b2.add('warm', 35, 'drink', 1);
    b2.add('warm', 90, 'meal', 1.2); // promoted to meal slot
    b2.add('cool', 25, 'drink', 1);
    b2.add('sturdy', 25, 'drink', 1);
    expect(b2.count).toBe(3);
    expect(b2.left('cool')).toBeGreaterThan(0);

    // Save/restore preserves total & recency order
    const snap = b2.snapshot();
    const restored = new Buffs();
    restored.restore(snap);
    expect(restored.latest()?.id).toBe('sturdy');
    expect(restored.entries().find((e) => e.id === 'warm')?.total).toBe(90);
  });
});

describe('Pillar 3: Emergent universal watering & jerrycan water loop', () => {
  it('blocks fuel jerrycan & coolant bottle from watering, then allows empty jerrycan -> fill water -> water crops & reject fuel tank', () => {
    const can = newTool('jerrycan', { fuel: 'petrol', litres: 12 });
    expect(toolVessel(can)).toBeNull();
    expect(nonWaterToolWhy(can)).toContain('汽油');

    const coolant = newTool('bottle', { coolant: true, litres: 3 });
    expect(toolVessel(coolant)).toBeNull();
    expect(nonWaterToolWhy(coolant)).toContain('冷却液');

    // Empty the jerrycan cleanly
    can.litres = 0;
    delete can.fuel;
    expect(toolName(can)).toContain('空');
    const vCan = toolVessel(can)!;
    expect(vCan).not.toBeNull();
    expect(vCan.liquid).toBeNull();

    // Fill empty jerrycan from hand pump
    let pumpL = 15;
    const pump = pumpVessel(
      () => pumpL,
      (x) => {
        pumpL = x;
      },
    );
    expect(flowWhy(pump, vCan)).toBe('ok');
    const moved = pourWater(pump, vCan, 5);
    expect(moved).toBeCloseTo(5, 2);
    expect(can.water).toBe(true);
    expect(can.litres).toBeCloseTo(5, 2);
    expect(liquidOf(can)).toBe('water');
    expect(toolName(can)).toContain('水');
    expect(toolCard(can).bars[0].tone).toBe('water');

    // Water-filled jerrycan is REJECTED by generator fuel tank!
    const genTank = { capacity: 10, fuel: {} };
    expect(tankUse(can, genTank).in.can).toBe(false);
    expect(tankUse(can, genTank).in.why?.zh).toContain('水');
    expect(pourTank(can, genTank, 2)).toBe(0);
    expect(siphonTank(can, genTank, 2)).toBe(0);

    // Water-filled jerrycan CAN pour water into a bucket or water plants
    const bucket = newItem('nd_bucket', { litres: 0 });
    const vBucket = itemVessel(bucket)!;
    expect(flowWhy(vCan, vBucket)).toBe('ok');
    expect(pourWater(vCan, vBucket, 2)).toBeGreaterThan(0);

    // Draining jerrycan back to 0 clears water flag cleanly
    vCan.litres = 0;
    expect(can.water).toBeUndefined();
    expect(toolUse(can, { frame: 'pickup', parts: {} } as never).where).toBe('fuelTank');
    void pour;
  });
});

describe('Pillar 4: Zero food recycling & pure hardware crafting', () => {
  it('guarantees ZERO food/drink/ingredient/meal/seed/fish/edible-forage/med items yield salvage', () => {
    const offending: string[] = [];
    for (const d of ITEMS) {
      if (!isFoodOrConsumableDef(d)) continue;
      const s = salvageOf(newItem(d.id));
      if ((s.scrap ?? 0) > 0 || (s.components ?? 0) > 0) offending.push(`${d.id}:${JSON.stringify(s)}`);
    }
    expect(offending).toEqual([]);
    // Explicit spot checks for previously leaky items
    for (const id of ['food_chips', 'nd_baked_beans', 'nd_tomato_soup', 'nd_tuna', 'nd_coffee_pack', 'drink_water', 'ing_beef', 'ing_milk', 'dish_steak', 'nd_seeds_tomato', 'ing_spoiled', 'forage_spoiled', 'fly_agaric', 'bait_bread']) {
      expect(salvageOf(newItem(id)), id).toEqual({});
    }
  });

  it('keeps all hardware furniture, crates & tools recyclable and verifies ZERO workbench recipes craft food', () => {
    for (const id of ['nd_chair', 'nd_bookshelf', 'nd_cabinet', 'nd_dinner_table', 'nd_nightstand', 'crate_parts', 'crate_supps', 'nd_fridge', 'nd_bucket', 'kit_pan']) {
      const s = salvageOf(newItem(id));
      expect((s.scrap ?? 0) + (s.components ?? 0), id).toBeGreaterThan(0);
    }
    for (const r of RECIPES) {
      if (r.makes.kind === 'item') {
        expect(isFoodOrConsumableDef(itemDef(r.makes.item)), `recipe ${r.id} makes food!`).toBe(false);
      }
    }
  });
});

describe('Pillar 0: QA bug-fix invariants (migrations, raw bowl safety, emergent naming & balance)', () => {
  it('migrates all 10 forage_page_* items, cook_jar/cook_cooler, and all RETIRED_DISHES with 0 loss', () => {
    const loss = { unknown: 0 };
    for (const cat of ['mushroom', 'fruit', 'greens', 'root', 'herb', 'nut', 'flower', 'medicinal', 'shore', 'resource']) {
      const cleaned = cleanItem({ uid: `p_${cat}`, item: `forage_page_${cat}` }, loss);
      expect(cleaned, cat).not.toBeNull();
    }
    expect(cleanItem({ uid: 'cj', item: 'cook_jar' }, loss)?.item).toBe('kit_pot');
    expect(cleanItem({ uid: 'cc', item: 'cook_cooler' }, loss)?.item).toBe('kit_cooler');
    for (const oldId of Object.keys(RETIRED_DISHES)) {
      const cleaned = cleanItem({ uid: `d_${oldId}`, item: dishItem(oldId) }, loss);
      expect(cleaned, oldId).not.toBeNull();
    }
    expect(loss.unknown).toBe(0);
  });

  it('blocks unheated bowl safety bypass for wild mushrooms, raw poultry/pork/grains/dumplings while allowing sashimi & tartare', () => {
    expect(cook({ way: 'mix', items: ['nd_mushroom'] }).fail).toBe('raw');
    expect(cook({ way: 'mix', items: ['chicken'] }).fail).toBe('raw');
    expect(cook({ way: 'mix', items: ['pork', 'watermelon'] }).fail).toBe('raw');
    expect(cook({ way: 'mix', items: ['rice'] }).fail).toBe('raw');
    expect(cook({ way: 'mix', items: ['food_dumplings'] }).fail).toBe('raw');
    // Heated wild mushroom cooks safely!
    expect(cook({ way: 'boil', items: ['nd_mushroom'], done: 1 }).fail).toBeNull();
    // Legitimate raw Layer-1 dishes still succeed!
    expect(cook({ way: 'mix', items: ['salmon'] }).dish?.id).toBe('salmon_sashimi');
    expect(cook({ way: 'mix', items: ['beef', 'egg'] }).dish?.id).toBe('beef_tartare');
  });

  it('prevents 1-ingredient Layer-1 hijacking, eliminates duplicate prefixes/absurd juices, and stops plain fried veg from granting sturdy', () => {
    // No hijacking!
    expect(dishOf('fry', ['beef'])?.id).toBe('steak');
    expect(dishOf('fry', ['beef', 'rice'])?.id).toBe('em_fry_rice');
    expect(cook({ way: 'fry', items: ['beef', 'rice'], done: 1 }).zh).toBe('牛肉炒饭');
    expect(dishOf('fry', ['chicken', 'egg'])?.id).toBe('em_fry_meat');
    expect(cook({ way: 'fry', items: ['chicken', 'egg'], done: 1 }).zh).toBe('鸡肉炒鸡蛋');

    // No duplicate prefixes or absurd non-fruit juices!
    expect(cook({ way: 'boil', items: ['tomato', 'butter'], done: 1 }).zh).not.toContain('黄油黄油');
    expect(cook({ way: 'fry', items: ['chili'], done: 1 }).zh).not.toContain('香辣香煎辣椒');
    expect(cook({ way: 'mix', items: ['cheese'] }).zh).not.toContain('汁');
    expect(cook({ way: 'mix', items: ['garlic'] }).zh).not.toContain('汁');

    // Plain fried egg / tomato does NOT grant sturdy; steak DOES grant sturdy
    expect(cook({ way: 'fry', items: ['tomato'], done: 1 }).buffs.some((b) => b.id === 'sturdy')).toBe(false);
    expect(cook({ way: 'fry', items: ['beef'], done: 1 }).buffs.some((b) => b.id === 'sturdy')).toBe(true);

    // Every seed packet exists & every golden ingredient has non-empty FOODS entry
    expect(CROP_IDS.length).toBe(11);
    for (const c of CROP_IDS) expect(itemDef(ND_SEEDS[c])).toBeDefined();
    expect(FOODS.length).toBe(28);
    expect(DISHES.length).toBeGreaterThan(40);
  });
});
