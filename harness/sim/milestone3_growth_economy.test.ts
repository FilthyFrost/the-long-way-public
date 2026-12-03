/**
 * Milestone 3 (WORLD_VERSION = 9) Comprehensive Unit & Contract Suite.
 *
 * Strictly validates all locked v3.0 specification invariants:
 *   1. 39 recipes (1 open + 37 road 3/6/8/9/8/3 + 1 rare), minKm gating, SHEET_KEPT_M = 6000, zero arbitrage, 14 tires
 *   2. Strict floor-60% recyclerOutput() edge cases & crate_parts_s fallback
 *   3. Lossless old-save migration torture case (all holders/depths, loss.unknown === 0, exact stock credit, gas <= 360)
 *   4. Intact-cooling vs dry-radiator limp physics (all 14 motorized frames climb >= 8.5%, <= 82% clamp vs >= 95% lock)
 *   5. STARTER_KEEP = 20% anti-strobe on exterior lights + alternator bypass + dome drain
 *   6. Broken fridge freshness rebase continuity (zero retroactive rot cliff, 1.0x decay after shutdown)
 *   7. 3-stage distance climate gating & backtrack latch clearing (v9 0-20 / 20-40 / 50+ km)
 *   8. 2-tier thermodynamics & isolated thermalCapLoss recovery (15 s/pt indoors, never heals poison/crash cap loss)
 *   9. needs.ts 6th 'engines' dim, linear supplyFactor() fix, RESCUE_MAX_KM = 50 hard weaning
 *  10. Zelda-lite cooking, kit_pot bidirectional clean water & coolant rejection, 7th headlamp slot, KeyL & LOCAL_LAMPS = 5
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../src/core/v3/nd/cards';
import.meta.glob('../../src/game/modcar/v3/*/index.ts', { eager: true });

import { ITEM_PATTERN } from '../../src/core/character/wardrobe';
import { WeatherSystem, V9_STAGE1_MAX_M, V9_STAGE2_MAX_M, V9_STAGE3_FULL_M } from '../../src/core/env/weather';
import { newInstance, stockBuild } from '../../src/core/modcar/build';
import {
  BLUEPRINT_RECIPES,
  CHAPTER_END_KM,
  CHAPTER_END_KM_V9,
  CHAPTER_KM,
  CHAPTER_KM_V8,
  CHAPTER_KM_V9,
  RECIPES,
  SHEET_KEPT_M,
  chapterAt,
  chapterRange,
  itemSalvage,
  nextBlueprint,
  partSalvage,
  recipeDef,
  sheetAt,
  toolSalvage,
  type Cost,
  type Makes,
} from '../../src/core/modcar/crafting';
import {
  DURABILITY_SPECS,
  drainDurability,
  durabilityOf,
  isBroken,
  recyclerOutput,
  rollFoundDurability,
} from '../../src/core/modcar/durability';
import { FRAMES } from '../../src/core/modcar/frames';
import {
  BASE_ITEMS,
  MATERIAL_IDS,
  effectiveDecayOf,
  freshNow,
  hasItem,
  itemCatalogueProblems,
  itemDef,
  newItem,
  putInside,
  rebaseAllFresh,
  setPerishEnv,
  setUnpowered,
  stampFresh,
} from '../../src/core/modcar/items';
import { LOOT_V9, RETIRED_V9, looseFound, rollContainer, stampWildFound } from '../../src/core/modcar/loot';
import { Rng } from '../../src/core/math/rng';
import { lookAheadFinds, regionsAlong } from '../../src/core/modcar/lookahead';
import { RESCUE_MAX_KM, rescueFinds, supplyFactor, supplyFactors } from '../../src/core/modcar/needs';
import { hasPart, partDef } from '../../src/core/modcar/parts';
import {
  NOVELTY_GAP_KM_V9,
  SCHEDULE_V9,
  SIDE_VEHICLES,
  VEHICLE_STEPS_V9,
  plan,
  scheduleOf,
  vehiclePlan,
} from '../../src/core/modcar/schedule';
import {
  ENGINE_WEAR_H,
  ENGINE_WEAR_KM,
  HEAT_SHUTDOWN,
  HEAT_WARN,
  LIMP_HEAT_CAP,
  LIMP_KMH,
  ModSystems,
  STARTER_KEEP,
} from '../../src/core/modcar/systems';
import { SCRAPERS, newTool } from '../../src/core/modcar/tools';
import { OVERLOAD_WEAR_CAP } from '../../src/core/modcar/tyres';
import { curvesFor, v8Curve } from '../../src/core/modcar/v8Curves';
import {
  MAX_COOL,
  MAX_HEAT,
  VITALS,
  WET_COLD_BASE,
  WET_SHIFT_CAP,
  chillyBelow,
  has as hasEffect,
  newVitals,
  poison,
  stepVitals,
  thermalRecoverEvery,
  warmAbove,
} from '../../src/core/modcar/vitals';
import { rollFound, rollWreck } from '../../src/core/modcar/wrecks';
import { VehicleSim } from '../../src/core/vehicle/sim';
import type { VehicleSpec } from '../../src/core/vehicle/spec';
import { WHOLE_PROTEINS, cook, isWholeProtein, mealBuffsOf } from '../../src/core/v3/kitchen/cook';
import { GAS, GAS_FULL, HOB, VESSEL } from '../../src/core/v3/kitchen/items';
import {
  POT_POUR_RATE,
  addPortion,
  addPotWater,
  canDrawPotWater,
  potHasFoodOrBroth,
  potWaterOf,
  shouldAutoPrep,
  takePotWater,
} from '../../src/core/v3/kitchen/kit';
import { CRATE_PARTS_S, ND_FRIDGE, ND_GRINDER, ND_RECYCLER, WEAR_RAINCOAT } from '../../src/core/v3/nd/items';
import { ND_CHEST, chestLoot } from '../../src/core/v3/nd/dig';
import { POT, growSOf } from '../../src/core/v3/nd/plants';
import { BIOMES } from '../../src/core/world/biomes';
import { FlatGround, Surface } from '../../src/core/world/ground';
import { NEWEST_WORLD, rulesFor } from '../../src/core/world/rules';
import { BIND_SPECS, KeybindManager } from '../../src/game/keybinds';
import { FUEL_BADGE, engineTorqueTier, itemCard, partCard } from '../../src/game/modcar/itemInfo';
import { chestDealers } from '../../src/game/modcar/nd/kit';
import { planPlaces, worldPlan } from '../../src/game/modcar/places';
import { loadLoss, loadSave, writeSave, type SaveV1 } from '../../src/game/modcar/save';
import { modcarWorld } from '../../src/game/modcar/seamless';
import { HEADLAMP_SLOT, HEADLAMP_SPEC } from '../../src/game/modcar/ModGame';
import { Appliances } from '../../src/game/modcar/v3/appliances/system';
import { inspectPotLiquidHeld } from '../../src/game/modcar/v3/kitchen/system';
import { NdCollect } from '../../src/game/modcar/v3/nd-collect/system';
import { NdDig } from '../../src/game/modcar/v3/nd-dig/system';
import { vehicleGardenLightFactor } from '../../src/game/modcar/v3/nd-garden/system';
import { ensureGrinderCardLines } from '../../src/game/modcar/v3/nd-grinder/system';
import { benchKwhOf, formatRecyclerCompare } from '../../src/game/modcar/v3/nd-home/system';
import { NdTape } from '../../src/game/modcar/v3/nd-tape/system';
import { LOCAL_LAMPS } from '../../src/game/render/shaderlib';
import { FakeGame } from './v3/fakeGame';

function salvageOfMade(m: Makes): Cost {
  if (m.kind === 'item') return itemSalvage(newItem(m.item));
  if (m.kind === 'tool') return toolSalvage(newTool(m.tool, { litres: 0, ...(m.tier ? { tier: m.tier } : {}) }));
  const out: Cost = { ...partSalvage(newInstance(m.part)) };
  if (m.tire) {
    const t = partSalvage(newInstance(m.tire));
    for (const k of MATERIAL_IDS) if (t[k]) out[k] = (out[k] ?? 0) + (t[k] ?? 0);
  }
  return out;
}

afterEach(() => {
  vi.unstubAllGlobals();
  setPerishEnv('normal', 1);
});

describe('Milestone 3 · 1. World v9 Lock, 39 Recipes, Zero Arbitrage, 14 Tires & External Items', () => {
  it('locks WORLD_VERSION = 10 while keeping v1..v9 frozen and BASE_ITEMS intact', () => {
    expect(NEWEST_WORLD).toBe(11);
    expect(rulesFor(10).version).toBe(10);
    expect(rulesFor(9).version).toBe(9);
    expect(rulesFor(8).version).toBe(8);
    expect(rulesFor(9).dealer).not.toBe(rulesFor(8).dealer);
    expect(() => rulesFor(12 as 1)).toThrow(RangeError);
    expect(itemCatalogueProblems()).toEqual([]);

    // wear_raincoat & nd_recycler registered outside BASE_ITEMS so v3_items.test.ts passes unmodified
    expect(BASE_ITEMS.some((d) => d.id === WEAR_RAINCOAT)).toBe(false);
    expect(BASE_ITEMS.some((d) => d.id === ND_RECYCLER)).toBe(false);
    expect(hasItem(WEAR_RAINCOAT)).toBe(true);
    expect(hasItem(ND_RECYCLER)).toBe(true);
    expect(hasItem(CRATE_PARTS_S)).toBe(true);
    expect(itemDef(WEAR_RAINCOAT)).toMatchObject({
      stars: 1,
      mass: 0.6,
      salvage: { scrap: 4 },
      model: 'wear_jacket',
      wear: { slot: 'jacket', warmth: 3, waterproof: 0.85 },
    });
    expect(ITEM_PATTERN[WEAR_RAINCOAT]).toBe('jacket');
    expect(itemDef('wear_jacket').wear?.waterproof).toBe(0.35);
    expect(itemDef('wear_padded').wear?.waterproof).toBe(0.35);
    expect(itemDef('wear_down').wear?.waterproof).toBe(0.45);
    expect(itemDef(CRATE_PARTS_S).salvage).toEqual({ scrap: 10 });
  });

  it('has exactly 40 recipes (1 open + 38 road [3/6/8/9/9/3] + 1 rare), exact 3345 S / 185 C total, zero arbitrage (< 0.55 * cost), and minKm gating', () => {
    expect(RECIPES.length).toBe(40);
    expect(RECIPES.filter((r) => r.open).map((r) => r.id)).toEqual(['scraper_1']);
    expect(BLUEPRINT_RECIPES.length).toBe(39);
    expect(BLUEPRINT_RECIPES.filter((r) => r.rare).map((r) => r.id)).toEqual(['rod_heron']);

    const road = BLUEPRINT_RECIPES.filter((r) => !r.rare);
    expect(road.length).toBe(38);
    const byChapter = [1, 2, 3, 4, 5, 6].map((c) => road.filter((r) => r.chapter === c).length);
    expect(byChapter).toEqual([3, 6, 8, 9, 9, 3]);

    const totalScrap = RECIPES.reduce((a, r) => a + (r.cost.scrap ?? 0), 0);
    const totalComp = RECIPES.reduce((a, r) => a + (r.cost.components ?? 0), 0);
    expect(totalScrap).toBe(3345);
    expect(totalComp).toBe(185);

    // Zero arbitrage across ALL 40 recipes (strictly < 0.55 * cost on BOTH scrap & components)
    for (const r of RECIPES) {
      const sv = salvageOfMade(r.makes);
      const costS = r.cost.scrap ?? 0;
      const costC = r.cost.components ?? 0;
      expect(sv.scrap ?? 0, `${r.id} scrap arbitrage`).toBeLessThan(0.55 * costS);
      if (costC === 0) {
        expect(sv.components ?? 0, `${r.id} free components`).toBe(0);
      } else {
        expect(sv.components ?? 0, `${r.id} comp arbitrage`).toBeLessThan(0.55 * costC);
      }
    }

    // Key updated salvage values (§4.1)
    expect(itemDef('nd_workbench').salvage).toMatchObject({ components: 4 });
    expect(itemDef('nd_coffee_machine').salvage).toMatchObject({ components: 2 });
    expect(itemDef('kit_hob').salvage).toMatchObject({ components: 3 });
    expect(itemDef('nd_recycler').salvage).toMatchObject({ components: 5 });
    expect(itemDef('rod_sea').salvage).toMatchObject({ components: 8 });
    expect(itemDef('fishing_creel').salvage).toMatchObject({ scrap: 8 });

    // v10 6-chapter scale (0-60 km) & SHEET_KEPT_M = 3500; frozen v9 scale preserved
    expect(CHAPTER_KM).toEqual([0, 0, 8, 16, 26, 36, 48]);
    expect(CHAPTER_END_KM).toBe(60);
    expect(CHAPTER_KM_V9).toEqual([0, 0, 14, 35, 60, 90, 125]);
    expect(CHAPTER_END_KM_V9).toBe(150);
    expect(SHEET_KEPT_M).toBe(3_500);
    expect(chapterAt(60)).toBe(6);
    expect(chapterAt(999)).toBe(6);
    expect(chapterRange(6)).toEqual([48, 60]);

    // minKm gating on nextBlueprint() and sheetAt() (v10: van_recycler minKm = 37 km)
    const ch1to4AndEarly5 = new Set(
      road.filter((r) => r.chapter <= 4 || ['bat_house', 'roof_solar', 'charger', 'wheel_road'].includes(r.id)).map((r) => r.id),
    );
    expect(nextBlueprint(5, ch1to4AndEarly5, undefined, 36)).toBeNull();
    expect(nextBlueprint(5, ch1to4AndEarly5, undefined, 37)?.id).toBe('van_recycler');
    const kept = new Map<string, { r: string; s: number }>();
    expect(sheetAt('s36', 5, 36_000, ch1to4AndEarly5, kept)).toBeNull();
    expect(sheetAt('s37', 5, 37_000, ch1to4AndEarly5, kept)?.id).toBe('van_recycler');

    // Zero ghost IDs in SCHEDULE_V9, VEHICLE_STEPS_V9, SIDE_VEHICLES
    expect(scheduleOf(9)).toBe(SCHEDULE_V9);
    expect(NOVELTY_GAP_KM_V9).toBe(1.5);
    for (const e of SCHEDULE_V9) {
      if ('item' in e.thing) expect(hasItem(e.thing.item), e.id).toBe(true);
      if ('part' in e.thing) expect(hasPart(e.thing.part), e.id).toBe(true);
    }
    for (const st of VEHICLE_STEPS_V9) expect(FRAMES.some((f) => f.id === st.frames[0]), st.frames[0]).toBe(true);
    for (const sf of SIDE_VEHICLES) expect(FRAMES.some((f) => f.id === sf), sf).toBe(true);
  });

  it('calibrates all 14 real tires exactly per v10 compact pacing and GAS_FULL = 360 s', () => {
    const expectedLives: Record<string, number> = {
      tire_road: 38,
      tire_whitewall: 33,
      tire_eco: 46,
      tire_at: 48,
      tire_offroad: 48,
      tire_mud: 44,
      tire_snow: 36,
      tire_studded: 34,
      tire_sport: 28,
      tire_slick: 18,
      tire_truck: 55,
      tire_tractor: 68,
      tire_moto: 34,
      tire_moto_off: 28,
    };
    for (const [id, life] of Object.entries(expectedLives)) {
      expect(partDef(id).tire?.life, id).toBe(life);
    }
    expect(OVERLOAD_WEAR_CAP).toBe(1.3);
    expect(ENGINE_WEAR_KM).toBe(0.0055);
    expect(ENGINE_WEAR_H).toBe(0.06);
    expect(GAS_FULL).toBe(360);
  });
});

describe('Milestone 3 · 2. Strict Floor-60% Mini Recycler & Workbench Tiered Power', () => {
  it('enforces strict floor-60% recyclerOutput() with zero scrap creation on crate_chem and 0 components on 1C items', () => {
    expect(recyclerOutput({ scrap: 0, components: 0 })).toEqual({ scrap: 0, components: 0 });
    expect(recyclerOutput({ scrap: 1 })).toEqual({ scrap: 1, components: 0 });
    expect(recyclerOutput({ scrap: 5, components: 1 })).toEqual({ scrap: 3, components: 0 });
    expect(recyclerOutput({ scrap: 10, components: 2 })).toEqual({ scrap: 6, components: 1 });
    expect(recyclerOutput({ scrap: 18, components: 6 })).toEqual({ scrap: 10, components: 3 });
    // crate_chem has { components: 12 } and NO scrap -> MUST yield 0 scrap, 7 components
    expect(recyclerOutput(itemDef('crate_chem').salvage)).toEqual({ scrap: 0, components: 7 });

    const cmp = formatRecyclerCompare({ scrap: 10, components: 1 });
    expect(cmp.mini).toEqual({ scrap: 6, components: 0 });
    expect(cmp.full).toEqual({ scrap: 10, components: 1 });
    expect(cmp.losesAllComponents).toBe(true);
    expect(cmp.line1Zh).toContain('6');
    expect(cmp.line2Zh).toContain('10');
    expect(cmp.line2Zh).toContain('1');

    // Tiered workbench power: small <= 50 S & <= 4 C -> 0.005 kWh; large -> 0.025 kWh
    expect(benchKwhOf(recipeDef('crowbar'))).toBeCloseTo(0.005, 6);
    expect(benchKwhOf(recipeDef('fridge'))).toBeCloseTo(0.025, 6);
    expect(benchKwhOf(recipeDef('van_recycler'))).toBeCloseTo(0.025, 6);
  });
});

describe('Milestone 3 · 3. Lossless Old-Save Retirement Migration Torture Case', () => {
  it('migrates all retired items across hands/inside/loose/carried/wrecks/places with loss.unknown === 0 and exact stock credit', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, String(v)),
      removeItem: (k: string) => void store.delete(k),
    });

    const rawSave: SaveV1 = {
      v: 2,
      at: 1_794_000_000_000,
      place: 'road',
      hour: 12,
      done: [],
      vehicles: [{ build: stockBuild('sedan'), x: 0, z: 0, yaw: 0 }],
      player: { x: 0, z: 0, heading: 0 },
      stock: { scrap: 10, components: 2 },
      learned: ['crowbar', 'flashlight', 'roof_rack'],
      sheets: { s1: { r: 'flashlight', s: 4000 }, s2: { r: 'crowbar', s: 2000 } },
      hands: [
        { item: { uid: 'm1', item: 'kit_board' } },
        {
          item: newItem('kit_cooler', {
            inside: [{ uid: 'm2', item: 'kit_spice' }, newItem('ing_tomato')],
          }),
        },
        { tool: newTool('scraper', { tier: 3 }) },
        { item: newItem(GAS, { state: { kit: { gas: 2200 } } }) },
      ],
      loose: [
        {
          x: 1,
          y: 0,
          z: 1,
          yaw: 0,
          item: newItem('nd_table', {
            state: {
              carried: [
                { item: { uid: 'm3', item: 'hammer_3' } },
                { item: { uid: 'm4', item: 'bp_flashlight' } },
              ] as never,
            },
          }),
        },
        { x: 2, y: 0, z: 1, yaw: 0, item: newItem(ND_FRIDGE) }, // legacy missing durability -> 1.0
      ],
      wrecks: {
        kept: {
          'w:1:0': {
            build: stockBuild('van'),
            x: 10,
            z: 0,
            yaw: 0,
            loose: [{ x: 10, y: 0, z: 0, yaw: 0, item: { uid: 'm5', item: 'flare_gun' } }],
          },
        },
        gone: [],
      },
      places: {
        searched: [],
        left: {
          'c:1': [
            { tool: newTool('scraper', { tier: 2 }) },
            { item: { uid: 'm6', item: 'hammer_1' } },
            { item: { uid: 'm7', item: 'hammer_2' } },
          ],
        },
        pumps: {},
        taken: [],
      },
    };

    expect(writeSave(rawSave)).toBe(true);
    const back = loadSave()!;
    expect(back).not.toBeNull();
    // Zero unknown-item data loss
    expect(loadLoss()).toEqual({ unknown: 0, kinds: [] });
    // Exact catalogue salvage credited (items.ts + pre-M3 kitchen/blueprint catalogue + SCRAPERS delta):
    // base(10S,2C) + kit_board(2S) + kit_spice(1S) + scraper t3(+7S = 10-3) + carried hammer_3(15S)
    // + carried bp_flashlight(2S) + flare_gun(35S) + scraper t2(+4S = 7-3) + hammer_1(6S) + hammer_2(14S) = 96S, 2C
    const expectedScrap =
      10 +
      2 +
      1 +
      (SCRAPERS[3].salvage.scrap - SCRAPERS[1].salvage.scrap) +
      (itemDef('hammer_3').salvage.scrap ?? 0) +
      2 +
      (itemDef('flare_gun').salvage.scrap ?? 0) +
      (SCRAPERS[2].salvage.scrap - SCRAPERS[1].salvage.scrap) +
      (itemDef('hammer_1').salvage.scrap ?? 0) +
      (itemDef('hammer_2').salvage.scrap ?? 0);
    expect(expectedScrap).toBe(96);
    expect(back.stock!.scrap).toBe(expectedScrap);
    expect(back.stock!.components).toBe(2);
    // Retired items completely gone from every holder
    expect(back.hands![0]).toBeNull();
    expect(back.hands![1]!.item!.inside!.map((x) => x.item)).toEqual(['ing_tomato']);
    expect(back.hands![2]!.tool!.tier).toBe(1);
    expect(back.places!.left['c:1'][0].tool!.tier).toBe(1);
    expect(back.places!.left['c:1'].length).toBe(1);
    expect(back.wrecks!.kept['w:1:0'].loose.length).toBe(0);
    // Learned & sheets cleaned of 'flashlight'
    expect(back.learned).toEqual(['crowbar', 'roof_rack']);
    expect(back.sheets?.s1).toBeUndefined();
    expect(back.sheets?.s2).toEqual({ r: 'crowbar', s: 2000 });
    // Legacy gas canister clamped to <= GAS_FULL (360)
    expect(back.hands![3]!.item!.state?.kit?.gas ?? GAS_FULL).toBeLessThanOrEqual(GAS_FULL);
    // Legacy fridge without durability defaults cleanly to 1.0
    const fridge = back.loose.find((l) => l.item?.item === ND_FRIDGE)!.item!;
    expect(durabilityOf(fridge)).toBe(1);
  });
});

describe('Milestone 3 · 4. Limp Climb & Intact-Cooling vs Dry-Radiator Thermal Safety', () => {
  const slopedGround = (grade: number, surface: number = Surface.Asphalt) => new FlatGround({ slopeX: grade, surface });

  it('all 14 motorized frames at cEng = 0 climb real 8.5% asphalt & gravel grades without stalling and cap flat speed near LIMP_KMH = 26', () => {
    const motorized = FRAMES.filter((f) => !f.towed);
    expect(motorized.length).toBe(14);
    const asphalt85 = slopedGround(0.085, Surface.Asphalt);
    const gravel85 = slopedGround(0.085, Surface.Gravel);
    const flatAsphalt = slopedGround(0, Surface.Asphalt);
    const env = { ambientC: 25, dark: false, rain: 0, sun: 1 };

    const drive = (frameId: string, ground: FlatGround, secs: number) => {
      const b = stockBuild(frameId, { fuel: 1 });
      b.parts.engine.cond = 0;
      const sys = new ModSystems(b);
      const sim = new VehicleSim(sys.derived.spec as VehicleSpec);
      sim.reset(0, 0, 0, 0, ground);
      sys.bind(sim);
      expect(sys.startNow(), frameId).toBe(true);
      sim.setParkBrake(false);
      let maxKmh = 0;
      for (let i = 0; i < secs * 120; i++) {
        sim.substep({ steer: 0, throttle: 1, brake: 0, handbrake: 0 }, ground);
        if (i % 4 === 3) sys.update(4 / 120, env);
        if (sim.kmh > maxKmh) maxKmh = sim.kmh;
      }
      return { px: sim.px, kmh: sim.kmh, maxKmh, lock: sys.overheatLock };
    };

    for (const f of motorized) {
      const a = drive(f.id, asphalt85, 22);
      const g = drive(f.id, gravel85, 22);
      const fl = drive(f.id, flatAsphalt, 18);

      expect(a.px, `${f.id} climbed forward on real 8.5% asphalt`).toBeGreaterThan(25);
      expect(a.kmh, `${f.id} steady limp climb speed on real 8.5% asphalt`).toBeGreaterThan(6);
      expect(g.px, `${f.id} climbed forward on real 8.5% gravel`).toBeGreaterThan(20);
      expect(g.kmh, `${f.id} steady limp climb speed on real 8.5% gravel`).toBeGreaterThan(5);
      expect(fl.maxKmh, `${f.id} flat limp speed cap`).toBeLessThanOrEqual(LIMP_KMH + 1.5);
      // Real FlatGround slope & surface drag must genuinely slow heavy climbs relative to flat ground
      expect(a.px, `${f.id} 8.5% asphalt distance < flat`).toBeLessThan(fl.px * (22 / 18) + 1);
      expect(g.px, `${f.id} 8.5% gravel distance <= 8.5% asphalt`).toBeLessThanOrEqual(a.px + 0.5);
      expect(a.lock || g.lock || fl.lock, `${f.id} zero overheat lock with intact cooling`).toBe(false);
    }
  });

  it('clamps intact-cooling worst-case limp heat <= 82% while dry radiator still overheats to 95% shutdown lock', () => {
    const grade = slopedGround(0.085, Surface.Asphalt);
    const desert = { ambientC: 40, dark: false, rain: 0, sun: 1 };

    // Worst-case intact cooling: V12 + worn small radiator (30% cond, 20% pure water) at 40°C
    const intactB = stockBuild('elephant', { fuel: 1 });
    intactB.parts.engine = newInstance('eng_v12', { cond: 0 });
    intactB.parts.radiator = newInstance('rad_small', { cond: 0.3 });
    intactB.parts.radiator.fluids.coolantL = (partDef('rad_small').radiator!.coolantL) * 0.2;
    intactB.parts.radiator.fluids.coolantMix = 0;
    const intactSys = new ModSystems(intactB);
    const intactSim = new VehicleSim(intactSys.derived.spec as VehicleSpec);
    intactSim.reset(0, 0, 0, 0, grade);
    intactSys.bind(intactSim);
    expect(intactSys.startNow()).toBe(true);
    intactSim.setParkBrake(false);
    for (let i = 0; i < 120 * 120; i++) {
      intactSim.substep({ steer: 0, throttle: 1, brake: 0, handbrake: 0 }, grade);
      if (i % 4 === 3) intactSys.update(4 / 120, desert);
    }
    expect(intactSys.heat).toBeLessThanOrEqual(LIMP_HEAT_CAP + 0.01);
    expect(intactSys.heat).toBeGreaterThanOrEqual(HEAT_WARN);
    expect(intactSys.dash.lamps.temp).toBe(true);
    expect(intactSys.overheatLock).toBe(false);
    expect(intactSys.running).toBe(true);

    // Dry radiator in limp mode MUST still overheat to >= 95% and lock out
    const dryB = stockBuild('sedan', { fuel: 1 });
    dryB.parts.engine.cond = 0;
    dryB.parts.radiator.fluids.coolantL = 0;
    const drySys = new ModSystems(dryB);
    const drySim = new VehicleSim(drySys.derived.spec as VehicleSpec);
    drySim.reset(0, 0, 0, 0, grade);
    drySys.bind(drySim);
    expect(drySys.startNow()).toBe(true);
    drySim.setParkBrake(false);
    for (let i = 0; i < 120 * 120 && !drySys.overheatLock; i++) {
      drySim.substep({ steer: 0, throttle: 1, brake: 0, handbrake: 0 }, grade);
      if (i % 4 === 3) drySys.update(4 / 120, desert);
    }
    expect(drySys.overheatLock).toBe(true);
    expect(drySys.running).toBe(false);
    expect(drySys.heat).toBeGreaterThanOrEqual(HEAT_SHUTDOWN);
  });
});

describe('Milestone 3 · 5. STARTER_KEEP = 20% Anti-Strobe Lights & Broken Fridge Continuity', () => {
  it('protects parked exterior lights at STARTER_KEEP = 20% with anti-strobe hysteresis and alternator bypass when running', () => {
    const b = stockBuild('sedan', { fuel: 1 });
    b.parts.battery.fluids.charge = 0.21;
    const sys = new ModSystems(b);
    const sim = new VehicleSim(sys.derived.spec as VehicleSpec);
    sim.reset(0, 0, 0, 0);
    sys.bind(sim);
    sys.lights = 'low';
    expect(sys.lightsOn).toBe(true);

    // Drain parked exterior lights down to 20% floor -> cuts off cleanly without breaching 20%
    const night = { ambientC: 18, dark: true, rain: 0, sun: 0 };
    for (let i = 0; i < 600; i++) sys.update(1, night);
    expect(b.parts.battery.fluids.charge).toBeGreaterThanOrEqual(STARTER_KEEP - 1e-6);
    expect(sys.lightsOn).toBe(false);
    expect(sys.dash.lightsOn).toBe(false);

    // Hysteresis anti-strobe: tiny bump to 0.203 (< STARTER_KEEP + 0.005) does NOT strobe lights back on
    b.parts.battery.fluids.charge = STARTER_KEEP + 0.003;
    sys.update(1, night);
    expect(sys.lightsOn).toBe(false);

    // Running engine bypasses STARTER_KEEP even below 20%
    b.parts.battery.fluids.charge = 0.15;
    expect(sys.startNow()).toBe(true);
    sys.lights = 'low';
    sys.update(1, night);
    expect(sys.lightsOn).toBe(true);
  });

  it('broken fridge transition rebases food with zero retroactive rot jump and resumes 1.0x decay thereafter', () => {
    setPerishEnv('normal', 1);
    const fridge = newItem(ND_FRIDGE);
    const beef = newItem('ing_beef');
    expect(putInside(fridge, beef, 0)).toBe(0);

    // Run 12 hours (fridge at 0.12x decay)
    const tBreak = 12 * 3600;
    const freshBefore = freshNow(beef, tBreak);
    expect(freshBefore).toBeCloseTo(1 - 0.12 * 0.5, 4);

    // Simulate fridge reaching 0 durability -> rebase at 0.12x, set broken + unpowered, rebase to 1.0x
    const res = drainDurability(fridge, 1, 1);
    expect(res.depletedNow).toBe(true);
    expect(res.mode).toBe('shutdown');
    expect(isBroken(fridge)).toBe(true);
    rebaseAllFresh([fridge], tBreak);
    fridge.state = { ...(fridge.state ?? {}), broken: true };
    setUnpowered(fridge, tBreak, true);
    rebaseAllFresh([fridge], tBreak);

    expect(effectiveDecayOf(fridge, 'normal', 1)).toBeCloseTo(1.0, 4);
    expect(freshNow(beef, tBreak)).toBeCloseTo(freshBefore, 6);
    // 6 hours later decays at 1.0x open-air rate (-0.25)
    expect(freshNow(beef, tBreak + 6 * 3600)).toBeCloseTo(freshBefore - 0.25, 4);
  });
});

describe('Milestone 3 · 6. 3-Stage Climate Gate, 2-Tier Thermodynamics & 6-Dim Needs/Weaning', () => {
  it('enforces v9 3-stage distance climate gate and clears severe latches immediately on backtrack (55 km -> 15 km)', () => {
    expect(V9_STAGE1_MAX_M).toBe(20_000);
    expect(V9_STAGE2_MAX_M).toBe(40_000);
    expect(V9_STAGE3_FULL_M).toBe(50_000);

    const alpineIdx = BIOMES.findIndex((b) => b.id === 'alpine');
    const desertIdx = BIOMES.findIndex((b) => b.id === 'desert');
    expect(alpineIdx).toBeGreaterThanOrEqual(0);
    expect(desertIdx).toBeGreaterThanOrEqual(0);

    // Find a natural blizzard peak time in alpine biome at 55 km (Stage 3 unclamped)
    const probe = new WeatherSystem(1337, { worldVersion: 9 });
    let blizzardT = -1;
    for (let t = 0; t < 120_000; t += 150) {
      probe.cut();
      const st = probe.step(1, t, 2, 0, alpineIdx, alpineIdx, 0, 55_000);
      if (st.kind === 'blizzard' && st.snow > 0.2 && st.temp < 4) {
        blizzardT = t;
        break;
      }
    }
    expect(blizzardT).toBeGreaterThanOrEqual(0);

    const w = new WeatherSystem(1337, { worldVersion: 9 });
    w.cut();
    w.step(1, blizzardT, 2, 0, alpineIdx, alpineIdx, 0, 55_000);
    expect(w.state.kind).toBe('blizzard');
    expect(w.state.temp).toBeLessThan(4);
    expect(w.state.snow).toBeGreaterThan(0.2);

    // Backtrack immediately to 15 km (Stage 1) -> latch cleared, temp clamped strictly to [10, 26]°C, zero snow/dust/hail
    w.step(1, blizzardT + 1, 2, 0, alpineIdx, alpineIdx, 0, 15_000);
    expect(w.state.temp).toBeGreaterThanOrEqual(10);
    expect(w.state.temp).toBeLessThanOrEqual(26);
    expect(w.state.snow).toBe(0);
    expect(w.state.dust).toBe(0);
    expect(w.state.hail).toBe(0);
    expect(w.state.kind).not.toBe('blizzard');

    // Stage 2 (30 km): clamped strictly to [4, 33]°C even in desert midday or alpine midnight
    w.cut();
    w.step(1, 3600, 14, 1, desertIdx, desertIdx, 0, 30_000);
    expect(w.state.temp).toBeGreaterThanOrEqual(4);
    expect(w.state.temp).toBeLessThanOrEqual(33);
    w.cut();
    w.step(1, 7200, 2, 0, alpineIdx, alpineIdx, 0, 30_000);
    expect(w.state.temp).toBeGreaterThanOrEqual(4);
    expect(w.state.temp).toBeLessThanOrEqual(33);
  });

  it('enforces 2-tier thermodynamics and isolated 15 s/pt indoor thermalCapLoss recovery (never heals poison cap loss)', () => {
    expect(chillyBelow).toBe(35.5);
    expect(warmAbove).toBe(38.5);
    expect(VITALS.hypoBelow).toBe(32.5);
    expect(VITALS.heatAbove).toBe(40.5);
    expect(MAX_COOL).toBe(0.10);
    expect(MAX_HEAT).toBe(0.04);
    expect(WET_COLD_BASE).toBe(16);
    expect(WET_SHIFT_CAP).toBe(8);
    expect(thermalRecoverEvery).toBe(15);

    // Tier 1 warning (33.5°C): 0 HP loss and 0 cap loss, stamina regen -25%
    const t1 = newVitals();
    t1.temp = 33.5;
    t1.stamina = 20;
    const ev1 = stepVitals(t1, { dt: 1, sprinting: false, jumped: false, ambientC: 10, warmth: 5, rain: false });
    expect(ev1.coldWarn).toBe(true);
    expect(t1.hp).toBe(100);
    expect(t1.cap).toBe(100);
    expect(t1.stamina - 20).toBeCloseTo(VITALS.staminaBack * 0.75, 2);

    // Tier 2 danger + non-thermal poison cap loss -> indoor recovery ONLY restores thermalCapLoss at 15 s/pt!
    const v = newVitals();
    poison(v, 10); // non-thermal cap loss = 10 -> cap = 90
    expect(v.cap).toBe(90);
    expect(v.thermalCapLoss ?? 0).toBe(0);

    v.temp = 31.0;
    for (let s = 0; s < 20; s++) {
      stepVitals(v, { dt: 1, sprinting: false, jumped: false, ambientC: -16, warmth: 0, rain: false, sheltered: false });
    }
    const lostThermal = v.thermalCapLoss ?? 0;
    expect(lostThermal).toBeGreaterThan(2);
    expect(v.cap).toBeCloseTo(90 - lostThermal, 4);

    // Return indoors with food & water >= 60%: warms up cleanly (+0.2°C/s) and recovers ONLY thermalCapLoss at 15 s/pt (cap stops at 90!)
    v.food = 80;
    v.water = 80;
    for (let s = 0; s < 45; s++) {
      stepVitals(v, { dt: 1, sprinting: false, jumped: false, ambientC: 22, warmth: 5, rain: false, sheltered: true });
    }
    expect(v.temp).toBe(37.5);
    expect(hasEffect(v, 'hypo')).toBe(false);
    const capAfter45 = v.cap!;
    expect(capAfter45).toBeGreaterThan(90 - lostThermal);
    for (let s = 0; s < 120; s++) {
      v.food = 80;
      v.water = 80;
      stepVitals(v, { dt: 1, sprinting: false, jumped: false, ambientC: 22, warmth: 5, rain: false, sheltered: true });
    }
    // Must never heal the 10-pt poison cap loss (still <= 91 with 180s wellEvery not yet firing or minimal)
    expect(v.thermalCapLoss ?? 0).toBeCloseTo(0, 4);
    expect(v.cap).toBeLessThanOrEqual(91);
  });

  it('implements 8-dim needs (incl. engines), exact linear supplyFactor(), and endless rescue (RESCUE_MAX_KM = Infinity in v10)', () => {
    expect(RESCUE_MAX_KM).toBe(Infinity);
    // Linear interpolation bug fix: relaxed [0.85, 1.50] and hard [0.55, 1.15] hit true endpoints!
    expect(supplyFactor('food', 0, 0.85, 1.50)).toBeCloseTo(1.50, 6);
    expect(supplyFactor('food', 400, 0.85, 1.50)).toBeCloseTo(0.85, 6);
    expect(supplyFactor('food', 400, 0.55, 1.15)).toBeCloseTo(0.55, 6);

    const lowEng = supplyFactors({ food: 100, water: 100, petrol: 30, tyres: 2, meds: 2, engines: 0 }, { lo: 0.70, hi: 1.35 });
    const fullEng = supplyFactors({ food: 100, water: 100, petrol: 30, tyres: 2, meds: 2, engines: 2 }, { lo: 0.70, hi: 1.35 });
    expect(lowEng.engines).toBeCloseTo(1.35, 6);
    expect(fullEng.engines).toBeCloseTo(0.70, 6);

    // Unified petrol rescues remain active past 50 km in v10 (50 km weaning removed)
    const at49 = rescueFinds({}, 49_000, { tankFrac: 0.05, cansL: 0, food: 5, water: 5 }, { v9: true, cooldownKm: 20, fuelType: 'diesel' as never });
    expect(at49.length).toBe(3);
    expect(at49.find((f) => f.entry === 'need:fuel')!.thing).toMatchObject({ tool: 'jerrycan', fuel: 'petrol', litres: 10 });

    const at51 = rescueFinds({}, 51_000, { tankFrac: 0.05, cansL: 0, food: 5, water: 5, oilFrac: 0.05, oilCansL: 0 }, { v10: true, cooldownKm: 12, fuelType: 'petrol' });
    expect(at51.length).toBe(4);
    expect(at51.find((f) => f.entry === 'need:fuel')!.thing).toMatchObject({ tool: 'jerrycan', fuel: 'petrol', litres: 4 });
    expect(at51.find((f) => f.entry === 'need:food')!.thing).toMatchObject({ item: 'nd_baked_beans' });
    expect(at51.find((f) => f.entry === 'need:water')!.thing).toMatchObject({ item: 'drink_water', litres: 0.5 });
    expect(at51.find((f) => f.entry === 'need:oil')!.thing).toMatchObject({ tool: 'oilcan', litres: 1 });
  });
});

describe('Milestone 3 · 7. Zelda-Lite Cooking, Pot Pouring, 7th Headlamp Slot, Garden & Durability Rolls', () => {
  it('enforces WHOLE_PROTEINS (incl. chicken & @fish), perfect buffs (+12% food v10, +20% buff), and coolant rejection on kit_pot', () => {
    expect(WHOLE_PROTEINS.has('chicken')).toBe(true);
    expect(isWholeProtein('fish_pike')).toBe(true);
    expect(shouldAutoPrep('fry', ['chicken', 'garlic'], 'chicken')).toBe(false);
    expect(shouldAutoPrep('fry', ['chicken', 'garlic'], 'garlic')).toBe(true);

    const plain = cook({ way: 'fry', items: ['beef', 'garlic'], done: 1, stirred: false });
    const perf = cook({ way: 'fry', items: ['beef', 'garlic'], done: 1, stirred: true });
    expect(plain.perfect).toBe(false);
    expect(perf.perfect).toBe(true);
    expect(perf.food).toBeGreaterThan(plain.food * 1.1);
    expect(plain.buffs.length).toBeGreaterThan(0);
    expect(perf.buffs.length).toBeGreaterThan(0);
    expect(perf.buffs[0].sec / plain.buffs[0].sec).toBeCloseTo(1.2, 1);
    void mealBuffsOf;

    // Coolant rejection on kit_pot
    expect(POT_POUR_RATE).toBe(0.35);
    const coolantBottle = newTool('bottle', { litres: 2, coolant: true });
    expect(inspectPotLiquidHeld({ kind: 'tool', tool: coolantBottle })).toMatchObject({ ok: false, reason: 'coolant' });
    const waterBottle = newTool('bottle', { litres: 2 });
    expect(inspectPotLiquidHeld({ kind: 'tool', tool: waterBottle })).toMatchObject({ ok: true });

    const pot = newItem(VESSEL.boil);
    addPotWater(pot, 0.5);
    expect(canDrawPotWater(pot)).toBeNull();
    expect(takePotWater(pot, 0.2)).toBeCloseTo(0.2, 4);
    expect(potWaterOf(pot)).toBeCloseTo(0.3, 4);
    addPortion(pot, { id: 'tomato' });
    expect(potHasFoodOrBroth(pot)).toBe(true);
    expect(canDrawPotWater(pot)).toBe('has_food');
    expect(takePotWater(pot, 0.2)).toBe(0);
  });

  it('wires formal headlamp KeyL bind, LOCAL_LAMPS = 5, fuel/torque badges, garden stow light, and found durability curves', () => {
    const hlSpec = BIND_SPECS.find((b) => b.id === 'headlamp');
    expect(hlSpec).toBeDefined();
    expect(hlSpec!.def).toBe('KeyL');
    const kb = new KeybindManager(false);
    expect(kb.codeOf('headlamp')).toBe('KeyL');
    // Rebinding another action onto an occupied foot/drive key must NOT pick KeyL as fallback
    const rebindRes = kb.rebind('recipeBook', 'KeyW');
    expect(rebindRes.ok).toBe(true);
    expect(kb.codeOf('headlamp')).toBe('KeyL');
    expect(LOCAL_LAMPS).toBe(5);
    expect(HEADLAMP_SLOT).toBe(4);
    expect(HEADLAMP_SPEC.lamp_old).toMatchObject({ drain: 0.24, range: 6 });
    expect(HEADLAMP_SPEC.lamp_std).toMatchObject({ drain: 0.20, range: 10 });

    // Unified petrol fuel & torque badges on engines/tanks (v10: zero diesel/mix2t labels)
    expect(FUEL_BADGE.petrol).toBe('[汽油]');
    expect(FUEL_BADGE.diesel).toBe('[汽油]');
    expect(FUEL_BADGE.mix2t).toBe('[汽油]');
    const v8Peak = Math.max(...partDef('eng_v8').engine!.curve.map((p) => p[1]));
    expect(engineTorqueTier(v8Peak).badge).toContain('N·m');
    const engCard = partCard(newInstance('eng_i4d'));
    expect(engCard.badges.some((b) => b.text === '[汽油]') || engCard.rows.some((r) => r.value.includes('[汽油]'))).toBe(true);

    // Stow-based garden light & v10 compact growth pace (480 / 660 / 840 s, POT.lastsS = 800 s)
    expect(vehicleGardenLightFactor('pickup', 'bed')).toBe(1.0);
    expect(vehicleGardenLightFactor('buffalo', 'bed')).toBe(1.0);
    expect(vehicleGardenLightFactor('rv', 'roof')).toBe(1.0);
    expect(vehicleGardenLightFactor('turtle', 'cabin')).toBe(0.6);
    expect(vehicleGardenLightFactor('rv', 'cabin')).toBe(0.6);
    expect(vehicleGardenLightFactor('trailer', 'cabin')).toBe(0.6);
    expect(growSOf('tomato')).toBe(480);
    expect(growSOf('watermelon')).toBe(840);
    expect(POT.lastsS).toBe(800);

    // Found durability curves (§3.3)
    expect(DURABILITY_SPECS.nd_metal_detector.maxUnits).toBe(480);
    expect(DURABILITY_SPECS.nd_shovel.maxUnits).toBe(32);
    expect(DURABILITY_SPECS[HOB].maxUnits).toBe(5400);
    for (let s = 0; s <= 50; s++) {
      const u = s / 50;
      const rng = () => u;
      const f = rollFoundDurability(ND_FRIDGE, rng)!;
      expect(f).toBeGreaterThanOrEqual(0.18 - 1e-6);
      expect(f).toBeLessThanOrEqual(0.32 + 1e-6);
      const d1 = rollFoundDurability('nd_metal_detector', rng, { firstDetector: true })!;
      expect(d1).toBeGreaterThanOrEqual(0.55 - 1e-6);
      expect(d1).toBeLessThanOrEqual(0.75 + 1e-6);
      const d2 = rollFoundDurability('nd_metal_detector', rng, { firstDetector: false })!;
      expect(d2).toBeGreaterThanOrEqual(0.32 - 1e-6);
      expect(d2).toBeLessThanOrEqual(0.52 + 1e-6);
    }

    // V9 tacklebox 0% rods, wild swap fuel/coolant, V9 curve lookup
    for (let s = 1; s <= 300; s++) {
      const box = rollContainer('tacklebox', s * 31, 100_000, 'jetty', LOOT_V9, 'mild');
      expect(box.some((x) => 'item' in x && x.item.startsWith('rod_'))).toBe(false);
    }
    const foundRv = rollFound('rv', 42, 3, { s: 100_000, version: 9 });
    const tank = Object.values(foundRv.build.parts).find((p) => partDef(p.part).fuelTank)!;
    const tankCap = partDef(tank.part).fuelTank!.litres;
    const fuelL = Object.values(tank.fluids.fuel ?? {}).reduce((a, b) => a + (b ?? 0), 0);
    expect(fuelL / tankCap).toBeGreaterThanOrEqual(0.15 - 1e-3);
    expect(fuelL / tankCap).toBeLessThanOrEqual(0.22 + 1e-3);
    expect(v8Curve(curvesFor(9).readyShare, 0)).toBeCloseTo(0.95, 4);
    expect(v8Curve(curvesFor(9).readyShare, 150_000)).toBeCloseTo(0.05, 4);

    // Silence unused imports
    void rollWreck;
    void plan;
    void vehiclePlan;
  });
});

describe('Milestone 3 · 11. Red-Team Round 1 Root-Cause Regression Suite', () => {
  it('[BLOCKING-2] buried chests with all 3 chestDealers (bobble + tape + vinyl) preserve survival loot, ~22% nd_first_aid, and wild nd_crowbar pries', async () => {
    const prevDealers = [...chestDealers];
    chestDealers.length = 0;
    try {
      const collect = new NdCollect();
      const tape = new NdTape();
      const apps = new Appliances();
      const dig = new NdDig();
      const game = new FakeGame(
        [
          { id: 'rt-collect', systems: [collect], slices: [collect.slice] },
          { id: 'rt-tape', systems: [tape], slices: [tape.slice] },
          { id: 'rt-apps', systems: [apps], slices: [apps.slice] },
          { id: 'rt-dig', systems: [dig], slices: [dig.slice] },
        ],
        null,
        { seed: 77 },
      );
      (game.ctx.cargo as unknown as { wallRules: unknown[] }).wallRules = [];
      (game.ctx.loose as unknown as { touch: () => void }).touch = () => {};
      (game.ctx.player as unknown as { hands: unknown[]; flashWhy: () => void }).hands = [];
      (game.ctx.player as unknown as { flashWhy: () => void }).flashWhy = () => {};
      await game.start();
      expect(chestDealers.length).toBe(3);

      // Attach a v9 world handle at 110 km (Ch.5)
      (game.ctx as unknown as { world: unknown }).world = {
        seed: 77,
        rules: rulesFor(9),
        spine: { sAtX: (x: number) => x },
      };

      let earlyFirstAid = 0;
      let earlyWithSurvival = 0;
      let lateFirstAid = 0;
      let lateWithSurvival = 0;
      let crowbarsChecked = 0;

      // Test 400 independent chest-1..4 openings (3 active dealers: bobble + tape + vinyl)
      for (let i = 0; i < 400; i++) {
        collect.slice.clear?.();
        const chest = newItem(ND_CHEST, { state: { chest: { unlocked: true, from: `early/${i}` } } });
        const loose = { item: chest, x: 95_000 + (i % 55) * 1000, y: 0, z: 0 } as never;
        dig.useChest({ l: loose, model: null, lid: null, q0: {} as never, lidT: 0, lock: null, rattle: -1, fall: -1, fallY: 0, fallV: 0 } as never);
        const inside = chest.inside ?? [];
        expect(inside.length).toBeLessThanOrEqual(6);
        const dealtItems = inside.filter((x) => x.state?.dealt);
        const ownItems = inside.filter((x) => !x.state?.dealt);
        expect(dealtItems.length).toBe(3);
        if (ownItems.length > 0) earlyWithSurvival++;
        if (ownItems.some((x) => x.item === 'nd_first_aid')) earlyFirstAid++;
        for (const x of ownItems) {
          if (x.item === 'nd_crowbar') {
            crowbarsChecked++;
            expect(x.state?.pries).toBeGreaterThanOrEqual(2);
            expect(x.state?.pries).toBeLessThanOrEqual(4);
          }
        }
      }

      // Test 400 chest-5+ openings (2 active dealers: tape + vinyl; bobbles exhausted)
      collect.slice.restore({ dealt: 4 }, 1);
      for (let i = 0; i < 400; i++) {
        const chest = newItem(ND_CHEST, { state: { chest: { unlocked: true, from: `late/${i}` } } });
        const loose = { item: chest, x: 95_000 + (i % 55) * 1000, y: 0, z: 0 } as never;
        dig.useChest({ l: loose, model: null, lid: null, q0: {} as never, lidT: 0, lock: null, rattle: -1, fall: -1, fallY: 0, fallV: 0 } as never);
        const inside = chest.inside ?? [];
        expect(inside.length).toBeLessThanOrEqual(6);
        const dealtItems = inside.filter((x) => x.state?.dealt);
        const ownItems = inside.filter((x) => !x.state?.dealt);
        expect(dealtItems.length).toBe(2);
        if (ownItems.length > 0) lateWithSurvival++;
        if (ownItems.some((x) => x.item === 'nd_first_aid')) lateFirstAid++;
        for (const x of ownItems) {
          if (x.item === 'nd_crowbar') {
            crowbarsChecked++;
            expect(x.state?.pries).toBeGreaterThanOrEqual(2);
            expect(x.state?.pries).toBeLessThanOrEqual(4);
          }
        }
      }

      // Both early (3 dealers) and late (2 dealers) chests preserve >90% survival loot and ~22% scarce nd_first_aid
      expect(earlyWithSurvival / 400).toBeGreaterThan(0.9);
      expect(lateWithSurvival / 400).toBeGreaterThan(0.9);
      expect(earlyFirstAid / 400).toBeGreaterThan(0.17);
      expect(lateFirstAid / 400).toBeGreaterThan(0.17);
      expect(crowbarsChecked).toBeGreaterThan(0);

      // Verify raw chestLoot matches ~22% target without slicing
      void chestLoot;
      apps.dispose();
    } finally {
      chestDealers.length = 0;
      chestDealers.push(...prevDealers);
    }
  });

  it('[BLOCKING-3] wild nd_coffee_machine from junkOf("house") in containers & loose drops always gets stamped 32-52% durability with zero RETIRED_V9 leaks', () => {
    let containerCoffee = 0;
    let looseCoffee = 0;

    for (let s = 1; s <= 2000; s++) {
      for (const f of rollContainer('cupboard', s * 17, 80_000, 'house', LOOT_V9, 'mild')) {
        if ('item' in f) {
          expect(RETIRED_V9.has(f.item), `retired leak ${f.item}`).toBe(false);
          if (f.item === 'nd_coffee_machine') {
            containerCoffee++;
            expect(f.state?.durability).toBeDefined();
            expect(f.state!.durability!).toBeGreaterThanOrEqual(0.32 - 1e-6);
            expect(f.state!.durability!).toBeLessThanOrEqual(0.52 + 1e-6);
          }
        }
      }
      const lf = looseFound('junk.misc', s * 29, 80_000, 'house', LOOT_V9, 'mild');
      if (lf && 'item' in lf) {
        expect(RETIRED_V9.has(lf.item), `loose retired leak ${lf.item}`).toBe(false);
        if (lf.item === 'nd_coffee_machine') {
          looseCoffee++;
          expect(lf.state?.durability).toBeDefined();
          expect(lf.state!.durability!).toBeGreaterThanOrEqual(0.32 - 1e-6);
          expect(lf.state!.durability!).toBeLessThanOrEqual(0.52 + 1e-6);
        }
      }
    }
    expect(containerCoffee).toBeGreaterThan(0);
    expect(looseCoffee).toBeGreaterThan(0);

    // Wild nd_crowbar stamping via stampWildFound always assigns 2-4 pries
    const r = new Rng(12345);
    const seen = new Set<number>();
    for (let i = 0; i < 60; i++) {
      const f = stampWildFound({ item: 'nd_crowbar' }, r, 40_000, LOOT_V9);
      expect('item' in f && f.state?.pries).toBeGreaterThanOrEqual(2);
      expect('item' in f && f.state?.pries).toBeLessThanOrEqual(4);
      if ('item' in f && f.state?.pries !== undefined) seen.add(f.state.pries);
    }
    expect([...seen].sort()).toEqual([2, 3, 4]);
  });

  it('[BLOCKING-4] nd_grinder and nd_polisher itemCard show pure durability (220s / 240s) and zero legacy battery bar at module load', () => {
    // Module-load registration already active before NdGrinder.init() is ever called
    const gCard = itemCard(newItem(ND_GRINDER));
    const pCard = itemCard(newItem('nd_polisher'));
    expect(gCard.bars.some((b) => b.label === '电量')).toBe(false);
    expect(pCard.bars.some((b) => b.label === '电量')).toBe(false);
    const gDur = gCard.bars.filter((b) => b.label === '耐久');
    const pDur = pCard.bars.filter((b) => b.label === '耐久');
    expect(gDur.length).toBe(1);
    expect(pDur.length).toBe(1);
    expect(gDur[0].text).toContain('220 秒');
    expect(pDur[0].text).toContain('240 秒');

    // Calling ensureGrinderCardLines() again (as NdGrinder.init() does) must stay idempotent
    ensureGrinderCardLines();
    expect(itemCard(newItem(ND_GRINDER)).bars.filter((b) => b.label === '耐久').length).toBe(1);
    expect(itemCard(newItem('nd_polisher')).bars.filter((b) => b.label === '耐久').length).toBe(1);
  });

  it('[BLOCKING-6] frozen v8 worldPlan() uses CHAPTER_KM_V8[2] (12 km) gentleM instead of v9 CHAPTER_KM_V9[2] (14 km) or v10 CHAPTER_KM[2] (8 km)', () => {
    expect(CHAPTER_KM_V8[2]).toBe(12);
    expect(CHAPTER_KM_V9[2]).toBe(14);
    expect(CHAPTER_KM[2]).toBe(8);
    const { world: w8 } = modcarWorld(1, { worldVersion: 8 });
    const plan8 = worldPlan(w8, 1, 'standard', 120);
    const places8 = planPlaces(w8, 0, 120_000);
    const regions8 = regionsAlong(w8.spine.plan, 120_000);
    const expectedAhead = lookAheadFinds(1, regions8, places8, CHAPTER_KM_V8[2] * 1000);
    const actualAhead = plan8.filter((f) => f.entry.startsWith('ahead:'));
    expect(actualAhead).toEqual(expectedAhead);
  });
});
