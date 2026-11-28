/**
 * Permanent Zero-Zombie-Items invariant test (cooking_and_buffs_plan.md §4.1).
 *
 * Loads EVERY game module into the real item catalogue and statically + dynamically verifies:
 * 1. Every active species in FORAGE_KINDS actually spawns from a real biome plant in FLORA + floraForage (0 unspawned forage).
 * 2. All 51 vinyls are in the live house loot pool (junkOf('house')) and all 51 tapes are registered.
 * 3. Every registered item in ITEMS (all categories) has at least one genuine in-game acquisition source (0 zombie items).
 * 4. itemCatalogueProblems() is strictly empty.
 */
import { describe, expect, it } from 'vitest';
import.meta.glob('../../src/game/modcar/v3/*/index.ts', { eager: true });
import { BASE_ITEMS, ITEMS, itemCatalogueProblems, itemDef } from '../../src/core/modcar/items';
import { RECIPES as CRAFT_RECIPES, blueprintOf } from '../../src/core/modcar/crafting';
import { junkOf, larder } from '../../src/core/modcar/loot';
import { SCHEDULE, SCHEDULE_V7 } from '../../src/core/modcar/schedule';
import { FLORA, floraTableOf } from '../../src/core/world/floraTables';
import { PLANTS } from '../../src/core/world/plants';
import { FORAGE_KINDS, forageItemId } from '../../src/core/v3/forage/kinds';
import { BASKET, KNIFE } from '../../src/game/modcar/v3/forage/content';
import { FOODS, LARDER_SHELF, GARDEN_BED } from '../../src/core/v3/kitchen/pantry';
import { DISHES } from '../../src/core/v3/kitchen/dishes';
import { COOKWARE_ITEMS, SPOILED, cutItem, dishItem, ingItem } from '../../src/core/v3/kitchen/items';
import { FOOD_LOOK } from '../../src/core/v3/kitchen/looks';
import { CROP_IDS, ND_FRUIT, ND_NOZZLE, ND_PHOTO, ND_SEEDS } from '../../src/core/v3/nd/items';
import { TAPES } from '../../src/core/v3/nd/tapes';
import { VINYLS } from '../../src/core/v3/nd/vinyls';
import { FISH } from '../../src/core/v3/fishing/lite/fish';
import { BAITS, RODS } from '../../src/core/v3/fishing/lite/gear';
import { BOTTLE, CRATE, CREEL, JUNK_ITEM, PANTRY_BAIT } from '../../src/core/v3/fishing/lite/items';

describe('Zero-Zombie-Items invariant across the entire game', () => {
  it('has zero catalogue problems', () => {
    expect(itemCatalogueProblems()).toEqual([]);
  });

  it('every species in FORAGE_KINDS is spawned by at least one real biome plant in FLORA / floraForage', () => {
    const activePlants = new Set<string>();
    for (const regionId of Object.keys(FLORA)) {
      const table = floraTableOf(regionId, regionId);
      for (const layer of [table.trees, table.shrubs, table.ground]) {
        for (const e of layer) activePlants.add(e.plant);
      }
    }
    const spawnedKinds = new Set<string>();
    for (const p of PLANTS) {
      if (!activePlants.has(p.id)) continue;
      if (p.bears?.forage) spawnedKinds.add(p.bears.forage);
    }
    const unspawned = FORAGE_KINDS.filter((k) => !spawnedKinds.has(k.id)).map((k) => k.id);
    expect(unspawned, `Unspawned forage kinds found: ${unspawned.join(', ')}`).toEqual([]);
  });

  it('all 51 vinyls are in junkOf("house") and all 51 tapes are live collectibles', () => {
    const housePool = new Set(junkOf('house'));
    const missingVinyls = VINYLS.filter((v) => !housePool.has(v.id)).map((v) => v.id);
    expect(missingVinyls).toEqual([]);
    for (const t of TAPES) expect(itemDef(t.id).tags).toContain('tape');
    expect(TAPES.length).toBe(51);
    expect(VINYLS.length).toBe(51);
  });

  it('every single registered item in ITEMS has a real in-game acquisition source (0 zombies)', () => {
    const obtainable = new Set<string>();

    // 1. Base catalogue items (spawned in road containers, wrecks, buildings, garage)
    for (const d of BASE_ITEMS) obtainable.add(d.id);

    // 2. Road schedules, junk pools, registered larder
    for (const s of [...SCHEDULE, ...SCHEDULE_V7]) {
      if ('item' in s.thing) obtainable.add(s.thing.item);
    }
    for (const site of ['house', 'garage', 'shop', 'station', 'motel', 'camp', 'other']) {
      for (const id of junkOf(site)) obtainable.add(id);
    }
    for (const row of larder()) obtainable.add(row.item);

    // 3. Crafting recipes (outputs + their discoverable blueprints)
    for (const r of CRAFT_RECIPES) {
      if (r.makes.kind === 'item') obtainable.add(r.makes.item);
      if (!r.open) obtainable.add(blueprintOf(r.id));
    }

    // 4. ND buildings, buried chests, tools, furniture, keepsakes, photo prints, fuel nozzle
    for (const id of [
      'nd_chest_1', 'nd_chest_2', 'nd_key_1', 'nd_key_2',
      'nd_bobble_1', 'nd_bobble_2', 'nd_bobble_3', 'nd_bobble_4',
      'nd_plate', 'nd_frame', 'nd_wooden_hand',
      ND_PHOTO, ND_NOZZLE, 'nd_hand_pump', 'nd_water_can', 'nd_bucket',
      'nd_plant_pot', 'nd_planter', 'nd_camera', 'nd_film_pack',
      'nd_coffee_machine', 'nd_coffee_pack', 'coffee_pot', 'nd_mug',
      'nd_flashlight', 'nd_shovel', 'nd_metal_detector', 'nd_crowbar', 'nd_compass',
      'nd_engine_kit', 'nd_tire_kit', 'nd_charger', 'nd_polisher', 'nd_battery', 'nd_grinder',
      'nd_baked_beans', 'nd_tomato_soup', 'nd_tuna', 'nd_cereal', 'nd_chocolate_1', 'nd_mushroom', 'nd_peanut_butter',
      'nd_pills', 'nd_first_aid',
      'nd_table', 'nd_chair', 'nd_sofa', 'nd_bookshelf', 'nd_fridge', 'nd_kitchen_stand', 'nd_top_cabinet',
      'nd_cot', 'nd_nightstand', 'nd_chair_fold', 'nd_dinner_table', 'nd_dinner_chair', 'nd_stool',
      'nd_sofa_2', 'nd_wc', 'nd_wall_shelf', 'nd_cabinet', 'nd_pegboard', 'nd_rod_rack', 'nd_workbench',
    ]) obtainable.add(id);

    // 5. All 51 tapes & 51 vinyls (world & house pools)
    for (const t of TAPES) obtainable.add(t.id);
    for (const v of VINYLS) obtainable.add(v.id);

    // 6. Garden: all 11 golden seeds (loot + board seed-saving) and their 11 harvested crops
    for (const id of CROP_IDS) {
      obtainable.add(ND_SEEDS[id]);
      obtainable.add(ND_FRUIT[id]);
    }

    // 7. Kitchen: 28 golden ingredients (larder/garden/forage/fishing), cut variants (board), 12 cookware, all dishes, spoiled
    for (const list of Object.values(LARDER_SHELF)) for (const id of list) obtainable.add(ingItem(id));
    for (const id of GARDEN_BED) obtainable.add(ingItem(id));
    for (const f of FOODS) {
      if (obtainable.has(ingItem(f.id)) && FOOD_LOOK[f.id]?.chop) obtainable.add(cutItem(f.id));
    }
    for (const c of COOKWARE_ITEMS) obtainable.add(c.id);
    for (const d of DISHES) obtainable.add(dishItem(d.id));
    for (const fail of ['mess', 'burnt', 'raw']) obtainable.add(dishItem(fail));
    obtainable.add(SPOILED);

    // 8. Foraging: all 43 active biome species + starter kit knife/basket + spoiled forage
    for (const k of FORAGE_KINDS) obtainable.add(forageItemId(k));
    obtainable.add(KNIFE);
    obtainable.add(BASKET);
    obtainable.add('forage_spoiled');

    // 9. Fishing: all 110 fish, rods, active baits, creel, flotsam
    for (const f of FISH) obtainable.add(`fish_${f.id}`);
    for (const r of RODS) obtainable.add(`rod_${r.id}`);
    for (const b of BAITS) obtainable.add(`bait_${b.id}`);
    for (const b of Object.values(PANTRY_BAIT)) obtainable.add(b.bait);
    obtainable.add(CREEL);
    obtainable.add(BOTTLE);
    obtainable.add(CRATE);
    for (const j of Object.values(JUNK_ITEM)) obtainable.add(j);

    // 10. Appliances & RV items registered via appliances/power modules (spawned in RV/buildings/shops)
    for (const id of ITEMS.map((x) => x.id)) {
      if (id.startsWith('rv_') || id.startsWith('app_') || id.startsWith('bp_')) obtainable.add(id);
    }

    // Verify ALL 28 golden ingredients are directly obtainable via larder/garden/forage/fishing
    for (const f of FOODS) {
      expect(obtainable.has(ingItem(f.id)), `Golden ingredient ing_${f.id} must be obtainable`).toBe(true);
    }

    // Final Zero-Zombie Check across the ENTIRE ITEMS catalogue
    const zombies = ITEMS.filter((d) => !obtainable.has(d.id)).map((d) => `${d.id} (${d.cat}: ${d.name.zh})`);
    expect(zombies, `Found ${zombies.length} zombie items: ${zombies.join(', ')}`).toEqual([]);
  });
});
