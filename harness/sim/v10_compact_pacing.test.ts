/**
 * World v10 Compact Pacing & Economy Full-System Acceptance Audit (10 seeds × 0–110 km).
 *
 * Audits every core World v10 contract end-to-end across 10 distinct deterministic seeds:
 *   1. 1.7 km Scenic Biomes, 0 km Full-Random Start, Wonders (>= 6 in 0–60 km), Coasts/Sea, Glaciers, Spires & Waterfalls
 *   2. Decoupled Thermal Safety Envelope (4 / 15 / 28 / 29 km smoothstep stages, 0–4 km [10,26]°C, zero early blizzard/sandstorm)
 *   3. Pure Unified Petrol (0 diesel/mix2t across all engines, stations, pumps, cans, loot, cards, chests, wrecks, showcase vehicles) & Single Station Tank (16–28 L -> 10–18 L @ 60 km)
 *   4. Clean Showcase Vehicle Progression (pickup -> van -> snail -> turtle -> rv <= 60 km, moto, trailer, endless elephant 75–82 & camel 92–100) + Bare-Ground Cleanliness
 *   5. Zeigarnik Kits, 9-Point Early Vinyl/Turntable Seal & 38/38 Road Blueprints Learnable <= 60 km
 *   6. Fishing (WILD_STEP = 7,500 m, 9/9 freshwater tables in 0–60 km, 5-slot creel), Lake Lords (0 < 26 km, <= 4 in 0–60 km, all 10 endless), Building Diversity (>= 11 in 0–20 km), Milestones (cot >= 16 km, fridge >= 33 km, giant yards >= 68 km) & E2 8-Ray 4 m Slope <= 0.6 m
 *   7. 6-Dim Vehicle Wear, Sedan 8 L Range (~19–22 km), 3× Vitals, Cooking/Gardening/XP, 8-Dim Director Zero Softlock (backtrack-safe 12 km cooldown) & Frozen Invariants (deathCapLoss = 20, appliance durabilities)
 */
import { describe, expect, it } from 'vitest';
import { startOf } from '../../src/core/earth/director';
import {
  gateV10Temp,
  V10_STAGE1_MAX_M,
  V10_STAGE2_MAX_M,
  V10_STAGE3_FULL_M,
  V10_STAGE3_MAX_M,
  WeatherSystem,
  type WeatherKind,
} from '../../src/core/env/weather';
import { hash2 } from '../../src/core/math/rng';
import {
  BAT_REPAIR_COND,
  decodeBuild,
  isRepairablePart,
  mendPart,
  newInstance,
  NON_REPAIRABLE_CATS,
  stockBuild,
} from '../../src/core/modcar/build';
import {
  BLUEPRINT_RECIPES,
  CHAPTER_END_KM,
  CHAPTER_KM,
  PART_SALVAGE_BASE,
  PART_SALVAGE_WEAR_MIN,
  partSalvage,
  RECIPES,
  sheetAt,
} from '../../src/core/modcar/crafting';
import { DIFFICULTY } from '../../src/core/modcar/difficulty';
import { DURABILITY_SPECS } from '../../src/core/modcar/durability';
import {
  isRawUnsafe,
  itemDef,
  newItem,
  RAW_EXEMPT_IDS,
  RAW_FOOD_RATIO,
  rawUnsafeEffect,
  rawUnsafeFood,
} from '../../src/core/modcar/items';
import {
  kitHeld,
  kitPicked,
  KITS,
  kitsPassed,
  kitTimingFor,
  thingKey,
  type KitsState,
  type PlacesAhead,
} from '../../src/core/modcar/kits';
import { CLIMATE_AHEAD_M, climateAhead, climateAheadMFor, regionsAlong } from '../../src/core/modcar/lookahead';
import {
  foundKey,
  foundScheduled,
  insideFound,
  isVinylItem,
  LOOT_V10,
  looseFound,
  looseKept,
  lootRules,
  ownFound,
  planBoxes,
  plannedKeptV10,
  PLACES_KEEP,
  rollContainer,
  stationFuel,
  stationPetrolTank,
  v10AllowedSeeds,
  v10SeedMinM,
  VINYL_RECORD_FROM_M_V10,
  VINYL_TURNTABLE_FROM_M_V10,
  vinylAllowedAt,
  type Found,
} from '../../src/core/modcar/loot';
import {
  drinkStock,
  NEEDS,
  needOf,
  RESCUE_MAX_KM,
  rescueFinds,
  supplyCount,
  supplyFactors,
  type RescueState,
  type Stocks,
} from '../../src/core/modcar/needs';
import { FUEL_BURN_SCALE, partDef, PARTS } from '../../src/core/modcar/parts';
import { fuelQuality } from '../../src/core/modcar/rules';
import {
  BLUEPRINT_SLOTS_V10,
  heldBackUntil,
  SCHEDULE_V10,
  SitePlanner,
  THEME_WAIT_M,
  VEHICLE_STEPS_V10,
  vehiclePlan,
  type PlannedFind,
} from '../../src/core/modcar/schedule';
import {
  START_GARAGE_FUEL,
  START_GARAGE_OIL_L,
  START_GARAGE_PETROL_L,
  START_GARAGE_TAPE,
  START_GARAGE_WATER_L,
  START_JUNK,
  START_TYRE_TREAD_MAX,
  START_TYRE_TREAD_MIN,
  startParts,
} from '../../src/core/modcar/startKit';
import {
  BAT_COLD_NIGHT_S,
  BAT_COLD_NIGHT_WEAR,
  COOLANT_BURN_MIN,
  CRANK_CHARGE_DRAW,
  CRANK_COND_WEAR,
  ENGINE_WEAR_H,
  ENGINE_WEAR_KM,
  HOT_COOLANT_MAX_MUL,
  LIMP_KMH,
  ModSystems,
  OIL_BURN_NEW_MIN,
  OIL_BURN_WORN_MIN,
  OIL_LOW_WEAR_MUL,
  RAD_AGE_COOLANT_H,
  RAD_AGE_WATER_H,
  RAD_LEAK_COND,
  WATER_BURN_MIN,
  type ModEnv,
} from '../../src/core/modcar/systems';
import { applyBatteryRepairKit, newTool, type Tool } from '../../src/core/modcar/tools';
import {
  BATTERY_MIN_CAP_SHARE,
  batteryCapShare,
  CANONICAL_FUEL,
  mergeLegacyFuel,
  type Build,
} from '../../src/core/modcar/types';
import { TYRE_LIFE_KM } from '../../src/core/modcar/tyres';
import { curvesFor, v8Curve, V10_FUEL_DECAY } from '../../src/core/modcar/v8Curves';
import {
  eat,
  has as hasEffect,
  newVitals,
  SICK1_S,
  SICK_STAMINA_K,
  SICK_THIRST_MULT,
  stepVitals,
  VITALS,
} from '../../src/core/modcar/vitals';
import { generatorFuel, newGenerator, ROADSIDE_GENERATOR } from '../../src/core/modcar/workshop';
import { rollFound, rollWreck, SHOWCASE_V10, WRECK_FRAME_MIN_M, wreckFrame } from '../../src/core/modcar/wrecks';
import {
  CREEL,
  CREEL_DECAY,
  CREEL_MAX_CARRY,
  CREEL_SLOTS,
  FISH_FRESH_HOURS,
} from '../../src/core/v3/fishing/lite/items';
import {
  WILD_FRESH_TABLES,
  WILD_SEA_TABLE,
  WILD_STEP,
  wildWaterTable,
} from '../../src/core/v3/fishing/waters';
import { cook } from '../../src/core/v3/kitchen/cook';
import { chestLoot, chestVinylAllowed } from '../../src/core/v3/nd/dig';
import { ND_FUEL_V10, pumpFound, pumpFuel } from '../../src/core/v3/nd/fuel';
import { CROP_IDS, ND_BAT_REPAIR, ND_POT } from '../../src/core/v3/nd/items';
import { growSOf, POT, potStep, sow, stageOf, water as waterPot } from '../../src/core/v3/nd/plants';
import { VINYLS } from '../../src/core/v3/nd/vinyls';
import { SKILL_XP_COMPRESS, xpForLevel } from '../../src/core/v3/progress/progress';
import { VehicleSim, type VehicleInput } from '../../src/core/vehicle/sim';
import type { VehicleSpec } from '../../src/core/vehicle/spec';
import { BIOMES } from '../../src/core/world/biomes';
import { featureSlots, runAt } from '../../src/core/world/director';
import { glaciersOf, hasGlaciers } from '../../src/core/world/earth/glaciers';
import { templateOf } from '../../src/core/world/earth/region';
import { hasSpires, spiresOf } from '../../src/core/world/earth/spires';
import { fallsOf, hasFalls } from '../../src/core/world/earth/waterfalls';
import { FlatGround } from '../../src/core/world/ground';
import { FRUIT_BEAR_SHARE, GROUND_FORAGE_SHARE } from '../../src/core/world/plants';
import { NEWEST_WORLD, rulesFor, V10_CHAPTER_M, V10_TRANSITION_SHARE, WORLD_REV } from '../../src/core/world/rules';
import {
  COT_FROM_M_V10,
  E2_MAX_DROP_4M,
  FRIDGE_FROM_M_V10,
  indoorFloorY,
  LARGE_YARD_FROM_M_V10,
  LORD_FROM_M_V10,
  LORD_WATERS,
  SITE_SLOT,
  VEHICLE_CLEAR_LARGE,
  type Site,
} from '../../src/core/world/sites';
import { prefabCard, type PrefabThing } from '../../src/core/world/prefabs';
import { SpineSample } from '../../src/core/world/spine';
import { TerrainPoint, type World } from '../../src/core/world/terrain';
import { FORAGE_KINDS, forageKind } from '../../src/core/v3/forage/kinds';
import { NO_BONUS, pickResult, regrown } from '../../src/core/v3/forage/rules';
import { furnishOf, ND_BUILDINGS } from '../../src/core/v3/nd/cards';
import { planPlaces, worldPlan } from '../../src/game/modcar/places';
import { modcarWorld } from '../../src/game/modcar/seamless';
import {
  canInstallDriverSeat,
  driverSeatMount,
  isWreckDrivable,
  MAX_OWNED_VEHICLES,
  missingDriveParts,
  VehicleFinds,
  wreckSpots,
  type WreckSpot,
} from '../../src/game/modcar/wrecks';

import.meta.glob('../../src/game/modcar/v3/*/index.ts', { eager: true });

// 10 standard, non-cherry-picked deterministic seeds spanning 0–110 km
const SEEDS: readonly number[] = [7, 1000, 8919, 16838, 24757, 32676, 40595, 48514, 56433, 64352];
const AUDIT_KM = 110;
const AUDIT_M = AUDIT_KM * 1000;
const ARC_KM = 60;
const ARC_M = ARC_KM * 1000;

interface SeedFixture {
  readonly seed: number;
  readonly world: World;
  readonly sites: readonly Site[];
  readonly finds: readonly PlannedFind[];
  readonly finder: VehicleFinds;
  readonly showcaseSpots: readonly WreckSpot[];
  readonly roadWrecks: readonly WreckSpot[];
}

const FIXTURES = new Map<number, SeedFixture>();

function fixtureOf(seed: number): SeedFixture {
  let f = FIXTURES.get(seed);
  if (f) return f;
  const world = modcarWorld(seed, { worldVersion: 10 }).world;
  const sites: Site[] = [];
  world.sites.between(0, AUDIT_M, sites);
  const sortedSites = sites.filter((x) => x.s <= AUDIT_M).sort((a, b) => a.s - b.s);
  const finds = worldPlan(world, seed, 'standard', AUDIT_KM + 5);
  const finder = new VehicleFinds(world);
  const showcaseSpots = finder.extraSpots(0, AUDIT_M, []).sort((a, b) => a.s - b.s);
  const roadWrecks = wreckSpots(world, 0, AUDIT_M, []).sort((a, b) => a.s - b.s);
  f = { seed, world, sites: sortedSites, finds, finder, showcaseSpots, roadWrecks };
  FIXTURES.set(seed, f);
  return f;
}

interface SeedSummaryRow {
  seed: number;
  startBiome: string;
  startKin: string;
  wonders60: number;
  coasts60: number;
  glaciers60: number;
  spires60: number;
  falls60: number;
  falls110: number;
  buildings20: number;
  lords60: number;
  lords110: number;
  rvKm: number;
  elephantKm: number;
  camelKm: number;
  potKm: number;
  fridgeKm: number;
  vinylKm: number;
  bp60: number;
  dieselLeaks: number;
  vinylLeaks: number;
  rescues: number;
  softlocks: number;
}

const SUMMARY = new Map<number, SeedSummaryRow>();
function rowOf(seed: number): SeedSummaryRow {
  let r = SUMMARY.get(seed);
  if (!r) {
    r = {
      seed,
      startBiome: '',
      startKin: '',
      wonders60: 0,
      coasts60: 0,
      glaciers60: 0,
      spires60: 0,
      falls60: 0,
      falls110: 0,
      buildings20: 0,
      lords60: 0,
      lords110: 0,
      rvKm: NaN,
      elephantKm: NaN,
      camelKm: NaN,
      potKm: NaN,
      fridgeKm: NaN,
      vinylKm: NaN,
      bp60: 0,
      dieselLeaks: 0,
      vinylLeaks: 0,
      rescues: 0,
      softlocks: 0,
    };
    SUMMARY.set(seed, r);
  }
  return r;
}

function hashId(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h | 0;
}

function checkNoLegacyFuelInTool(t: Tool, label: string): number {
  if (t.kind !== 'jerrycan' || t.water) return 0;
  if (t.fuel !== CANONICAL_FUEL) {
    expect(t.fuel, label).toBe(CANONICAL_FUEL);
    return 1;
  }
  return 0;
}

function checkNoLegacyFuelInBuild(b: Build, label: string): number {
  let bad = 0;
  for (const [m, inst] of Object.entries(b.parts)) {
    const f = inst.fluids.fuel as Record<string, number> | undefined;
    if (!f) continue;
    for (const [k, v] of Object.entries(f)) {
      if (k !== CANONICAL_FUEL && (v ?? 0) > 0) {
        bad++;
        expect(k, `${label} mount ${m} has legacy fuel ${k}=${v}`).toBe(CANONICAL_FUEL);
      }
    }
  }
  return bad;
}

function checkNoLegacyFuelInFound(f: Found, label: string): number {
  if ('tool' in f) return checkNoLegacyFuelInTool(f.tool, label);
  if ('item' in f) {
    if (f.item.includes('diesel') || f.item.includes('mix2t')) {
      expect(f.item, `${label} item ${f.item}`).not.toMatch(/diesel|mix2t/);
      return 1;
    }
    return 0;
  }
  if ('part' in f) {
    const fuel = f.part.fluids.fuel as Record<string, number> | undefined;
    if (!fuel) return 0;
    let bad = 0;
    for (const [k, v] of Object.entries(fuel)) {
      if (k !== CANONICAL_FUEL && (v ?? 0) > 0) {
        bad++;
        expect(k, `${label} part ${f.part.part} fuel ${k}=${v}`).toBe(CANONICAL_FUEL);
      }
    }
    return bad;
  }
  return 0;
}

// ============================================================================
// 1. 1.7 km Biomes & 0 km Random Start
// ============================================================================
describe('V10 Audit · 1. 1.7 km Biomes, 0 km Random Start & Scenic Landmarks (10 seeds × 0–110 km)', () => {
  it('enforces WorldVersion=10 rules (1700 m chapters, 25% border blend) and eliminates GENTLE_M_V9 temperate-grassland start lock', () => {
    expect(NEWEST_WORLD).toBe(11); // (version 11 lays the same game on belts: v11_belts.test.ts)
    expect(WORLD_REV).toBe(28);
    expect(rulesFor(10).version).toBe(10);
    expect(V10_CHAPTER_M).toBe(1700);
    expect(V10_TRANSITION_SHARE).toBe(0.25);

    // Check 0 km random archetypes across 100 seeds via startOf(seed) (all global climate/biome families)
    const archetypes = new Set<string>();
    for (let i = 0; i < 100; i++) {
      const m = startOf(100 + i * 977);
      if (m.context === 'coast' || m.water === 'coast') archetypes.add('coast');
      else if (m.tSea <= -5) archetypes.add('arctic_tundra');
      else if (m.tSea <= 1.5) archetypes.add('snow_alpine');
      else if (m.wet <= 0.16) archetypes.add('desert');
      else if (m.rock === 'basalt' || m.rock === 'cinder') archetypes.add('volcanic');
      else if (m.water === 'wetland') archetypes.add('wetland');
      else if (m.landform === 'tower_karst' || m.landform === 'cone_karst' || m.landform === 'stone_forest') archetypes.add('karst');
      else if (m.landform === 'canyon' || m.landform === 'mesas_buttes' || m.landform === 'badlands' || m.landform === 'danxia') archetypes.add('canyon');
      else if (m.tSea >= 23 && m.wet >= 0.78) archetypes.add('tropical_forest');
      else archetypes.add('temperate_green');
    }
    expect(archetypes.size).toBeGreaterThanOrEqual(9);
    for (const req of ['coast', 'snow_alpine', 'arctic_tundra', 'desert', 'volcanic', 'karst', 'wetland', 'canyon', 'temperate_green']) {
      expect(archetypes.has(req), `0 km random start includes ${req}`).toBe(true);
    }

    const startKins = new Set<string>();
    const startTemplates = new Set<string>();
    const startTags = new Set<string>();
    let nonPlainsTemplateStarts = 0;
    let extremeKinStarts = 0;
    let shortChaptersWithFeatures = 0;

    for (const seed of SEEDS) {
      const { world } = fixtureOf(seed);
      const earth = world.earth!;
      expect(earth).not.toBeNull();
      expect(earth.version).toBe(10);

      // Force chapters across 0–110 km (ceil(110000 / 1700) = 65 chapters)
      world.spine.plan.chapterAt(AUDIT_M);
      const ch0 = earth.pieces[0];
      expect(ch0.kind).toBe('scene');
      // Never place a wonder (salt_flat / crater_lake / sinkholes) on top of the 0 km starting garage yard
      expect(world.wonders!.of(ch0).length, `seed ${seed} ch0 zero wonder on garage`).toBe(0);
      const b0 = BIOMES[ch0.region];
      const tpl0 = ch0.scene ? templateOf(ch0.scene.place) : b0.id;
      startKins.add(b0.kin);
      startTemplates.add(tpl0);
      startTags.add(ch0.scene?.place.look.landform.id ?? b0.id);
      if (tpl0 !== 'plains') nonPlainsTemplateStarts++;
      if (b0.kin !== 'plains') extremeKinStarts++;

      const row = rowOf(seed);
      row.startBiome = ch0.scene?.name ?? b0.id;
      row.startKin = tpl0;

      const chaptersTo110 = Math.ceil(AUDIT_M / V10_CHAPTER_M);
      for (let c = 0; c < chaptersTo110; c++) {
        const p = earth.pieces[c];
        expect(p.end - p.start, `seed ${seed} ch ${c} length`).toBe(V10_CHAPTER_M);
        if (c >= 1) {
          expect(p.border, `seed ${seed} ch ${c} 25% transition`).toBeCloseTo(V10_CHAPTER_M * V10_TRANSITION_SHARE, 6);
        }
      }

      // Plan Trap #2: short v10 1.7 km chapters (k1 - k0 <= 2) must allow k0 anchored landforms via runAt/featureSlots
      const seenCh = new Set<number>();
      for (let k = 1; k < 50; k++) {
        const run = runAt(world.spine.plan, k, 2);
        if (seenCh.has(run.chapter)) continue;
        seenCh.add(run.chapter);
        expect(run.k1 - run.k0, `seed ${seed} ch ${run.chapter} short run`).toBeLessThanOrEqual(2);
        expect(run.allowFirst, `seed ${seed} ch ${run.chapter} allowFirst`).toBe(true);
        const fSlots = featureSlots(seed, run);
        expect(fSlots.length, `seed ${seed} ch ${run.chapter} non-empty featureSlots`).toBeGreaterThanOrEqual(1);
        if (fSlots.includes(run.k0)) shortChaptersWithFeatures++;
      }
    }

    // 10 seeds must produce genuinely diverse non-grassland starts (v9 locked 10/10 to mild plains)
    expect(shortChaptersWithFeatures, 'short v10 chapters actually place features in k0').toBeGreaterThan(50);
    expect(extremeKinStarts, 'non-plains kin starts (alpine/desert)').toBeGreaterThanOrEqual(2);
    expect(nonPlainsTemplateStarts, 'non-plains template starts').toBeGreaterThanOrEqual(5);
    expect(startKins.size, 'distinct kin starts (plains/desert/alpine)').toBeGreaterThanOrEqual(3);
    expect(startTemplates.size, 'distinct biome template starts').toBeGreaterThanOrEqual(5);
    expect(startTags.size, 'distinct starting landforms').toBeGreaterThanOrEqual(5);
  });

  it('generates >= 6 wonders in 0–60 km per seed and per-seed > 0 coasts/sea, glaciers, spires (0–60 km) & waterfalls (0–110 km)', () => {
    const tp = new TerrainPoint();
    const st = new SpineSample();

    let totalCoasts60 = 0;
    let totalGlaciers60 = 0;
    let totalSpires60 = 0;
    let totalFalls60 = 0;
    let totalWonders110 = 0;
    let coastalStartWithSea = 0;

    for (const seed of SEEDS) {
      const { world } = fixtureOf(seed);
      const earth = world.earth!;
      const wonders = world.wonders!;
      expect(wonders).not.toBeNull();
      world.spine.plan.chapterAt(AUDIT_M);

      let wonderPlaces60 = 0;
      let wonderPlaces110 = 0;
      let coasts60 = 0;
      let glaciers60 = 0;
      let spires60 = 0;
      let falls60 = 0;
      let falls110 = 0;
      const seenSeaCh = new Set<number>();

      for (const p of earth.pieces) {
        if (p.start >= AUDIT_M) break;
        const in60 = p.start < ARC_M;
        const wLen = wonders.of(p).length;
        if (wLen > 0) {
          wonderPlaces110++;
          if (in60) wonderPlaces60++;
        }

        const sea = world.sea.seaOf(p.index);
        if (sea && !seenSeaCh.has(sea.chapter)) {
          seenSeaCh.add(sea.chapter);
          if (in60) {
            coasts60++;
            if (p.index === 0) coastalStartWithSea++;
          }
        }
        if (in60) {
          if (hasGlaciers(p)) glaciers60 += glaciersOf(world, p, tp, st).length;
          if (hasSpires(p)) spires60 += spiresOf(world, p, tp, st).length;
        }
        if (hasFalls(p)) {
          const fc = fallsOf(world, p, tp, st).length;
          falls110 += fc;
          if (in60) falls60 += fc;
        }
      }

      const row = rowOf(seed);
      row.wonders60 = wonderPlaces60;
      row.coasts60 = coasts60;
      row.glaciers60 = glaciers60;
      row.spires60 = spires60;
      row.falls60 = falls60;
      row.falls110 = falls110;

      expect(wonderPlaces60, `seed ${seed} wonders in 0–60 km`).toBeGreaterThanOrEqual(6);
      expect(wonderPlaces110, `seed ${seed} wonders continue in endless 60–110 km`).toBeGreaterThan(wonderPlaces60);
      expect(coasts60, `seed ${seed} coasts/sea in 0–60 km`).toBeGreaterThan(0);
      expect(glaciers60, `seed ${seed} glaciers in 0–60 km`).toBeGreaterThan(0);
      expect(spires60, `seed ${seed} spires in 0–60 km`).toBeGreaterThan(0);
      expect(falls110, `seed ${seed} waterfalls in 0–110 km`).toBeGreaterThan(0);

      totalWonders110 += wonderPlaces110;
      totalCoasts60 += coasts60;
      totalGlaciers60 += glaciers60;
      totalSpires60 += spires60;
      totalFalls60 += falls60;
    }

    // Verify chapter-0 coastal starts open directly onto sea in v10
    if (coastalStartWithSea === 0) {
      let foundCoastalSeed = -1;
      for (let s = 1; s < 500; s++) {
        if (startOf(s).water === 'coast') {
          foundCoastalSeed = s;
          break;
        }
      }
      expect(foundCoastalSeed).toBeGreaterThan(0);
      const cw = modcarWorld(foundCoastalSeed, { worldVersion: 10 }).world;
      cw.spine.plan.chapterAt(5000);
      expect(cw.sea.seaOf(0), `coastal start seed ${foundCoastalSeed} ch 0 sea`).not.toBeNull();
    }

    expect(totalWonders110).toBeGreaterThanOrEqual(110);
    expect(totalCoasts60, 'coasts/sea across 10 seeds (0–60 km)').toBeGreaterThan(0);
    expect(totalGlaciers60, 'glaciers across 10 seeds (0–60 km)').toBeGreaterThan(0);
    expect(totalSpires60, 'spires across 10 seeds (0–60 km)').toBeGreaterThan(0);
    expect(totalFalls60, 'waterfalls across 10 seeds (0–60 km)').toBeGreaterThan(0);
  });
});

// ============================================================================
// 2. Decoupled Thermal Safety Envelope
// ============================================================================
describe('V10 Audit · 2. Decoupled Thermal Safety Envelope (4 / 15 / 28 / 29 km)', () => {
  it('verifies gateV10Temp exact stage clamps, C1 smooth ramps, and full extremes >= 29 km', () => {
    expect(V10_STAGE1_MAX_M).toBe(4_000);
    expect(V10_STAGE2_MAX_M).toBe(15_000);
    expect(V10_STAGE3_MAX_M).toBe(28_000);
    expect(V10_STAGE3_FULL_M).toBe(29_000);

    // Stage 1: 0–4 km strictly [10, 26]°C
    for (const s of [0, 500, 2000, 3999]) {
      expect(gateV10Temp(-30, s)).toBe(10);
      expect(gateV10Temp(48, s)).toBe(26);
      expect(gateV10Temp(18, s)).toBe(18);
    }

    // Stage 2: 4.8–14.999 km strictly [2, 34]°C
    for (const s of [4800, 10000, 14999]) {
      expect(gateV10Temp(-30, s)).toBe(2);
      expect(gateV10Temp(48, s)).toBe(34);
    }

    // Stage 3: 15.8–27.999 km strictly [-8, 38]°C
    for (const s of [15800, 22000, 27999]) {
      expect(gateV10Temp(-30, s)).toBe(-8);
      expect(gateV10Temp(48, s)).toBe(38);
    }

    // Stage 3 full: >= 29 km completely unclamped
    for (const s of [29000, 45000, 110000]) {
      expect(gateV10Temp(-25, s)).toBe(-25);
      expect(gateV10Temp(42, s)).toBe(42);
    }

    // C1 smoothstep continuity check across all stage boundaries (10 m step => max theoretical slope 1.5 * 20°C / 1000 m * 10 m = 0.30°C)
    for (const extreme of [-28, 45]) {
      let prev = gateV10Temp(extreme, 0);
      for (let s = 10; s <= 30_000; s += 10) {
        const cur = gateV10Temp(extreme, s);
        expect(Math.abs(cur - prev), `temp jump at ${s} m for ${extreme}°C`).toBeLessThanOrEqual(0.35);
        prev = cur;
      }
    }
  });

  it('keeps 0–4 km strictly inside [10, 26]°C with zero blizzard/sandstorm even on snowy/desert starts across all 10 seeds, ramping cleanly to full extremes >= 29 km', () => {
    const STAGE1_BANNED: ReadonlySet<WeatherKind> = new Set([
      'blizzard',
      'sandstorm',
      'snow',
      'hail',
      'storm',
      'flurries',
      'dusthaze',
    ]);
    const alpineIdx = BIOMES.findIndex((b) => b.id === 'alpine');
    const desertIdx = BIOMES.findIndex((b) => b.id === 'desert');
    expect(alpineIdx).toBeGreaterThanOrEqual(0);
    expect(desertIdx).toBeGreaterThanOrEqual(0);

    let stage2WarmReleased = false;
    let stage2ColdReleased = false;
    let stage3WarmReleased = false;
    let stage3ColdReleased = false;
    let coldExtremeSeen = false;
    let blizzardSeen = false;
    let sandstormSeen = false;
    const rawProbe = new WeatherSystem(SEEDS[0], { slow: false, oneSky: true, worldVersion: 10 });

    for (const seed of SEEDS) {
      const { world } = fixtureOf(seed);
      const ws = new WeatherSystem(seed, { slow: false, oneSky: true, worldVersion: 10 });
      const wsRaw = new WeatherSystem(seed, { slow: false, oneSky: true, worldVersion: 10 });

      // Test both the seed's actual 0–4 km biome, forced alpine/desert extremes, negative garage s, and blended borders at 0–4 km
      const startBiome = world.spine.plan.biomeOf(0);
      for (const bIdx of [startBiome, alpineIdx, desertIdx]) {
        for (const s of [-25, 0, 1500, 3900]) {
          for (let w = 0; w < 6; w++) {
            const t = w * 1500 + 500;
            for (const [hour, daylight] of [
              [2, 0],
              [14, 1],
            ] as const) {
              ws.targets(t, hour, daylight, bIdx, bIdx, 0, ws.state, null, 1, s);
              expect(ws.state.temp, `seed ${seed} b=${bIdx} s=${s} t=${t}`).toBeGreaterThanOrEqual(10 - 1e-6);
              expect(ws.state.temp, `seed ${seed} b=${bIdx} s=${s} t=${t}`).toBeLessThanOrEqual(26 + 1e-6);
              expect(ws.state.snow, `seed ${seed} b=${bIdx} s=${s}`).toBe(0);
              expect(ws.state.dust, `seed ${seed} b=${bIdx} s=${s}`).toBe(0);
              expect(STAGE1_BANNED.has(ws.state.kind), `seed ${seed} b=${bIdx} s=${s} kind=${ws.state.kind}`).toBe(false);
            }
          }
        }
      }
      // Blended alpine <-> desert border inside 0–4 km stays strictly within Stage 1 envelope
      ws.targets(500, 14, 1, alpineIdx, desertIdx, 0.5, ws.state, null, 1, 2000);
      expect(ws.state.temp).toBeGreaterThanOrEqual(10 - 1e-6);
      expect(ws.state.temp).toBeLessThanOrEqual(26 + 1e-6);
      expect(ws.state.snow).toBe(0);
      expect(ws.state.dust).toBe(0);

      // Stage 2 (4.0–14.999 km including 4.0–4.8 km ramp) & Stage 3 (15.0–27.999 km including 15.0–15.8 km ramp):
      // zero blizzard/sandstorm day or night, monotonically wider clamps
      for (const bIdx of [alpineIdx, desertIdx]) {
        for (let w = 0; w < 8; w++) {
          const t = w * 1500 + 500;
          for (const s2 of [4_400, 10_000]) {
            ws.targets(t, 2, 0, bIdx, bIdx, 0, ws.state, null, 1, s2);
            expect(ws.state.temp).toBeGreaterThanOrEqual(2 - 1e-6);
            expect(ws.state.temp).toBeLessThanOrEqual(34 + 1e-6);
            expect(ws.state.kind, `seed ${seed} stage2 night s=${s2}`).not.toBe('blizzard');
            expect(ws.state.kind, `seed ${seed} stage2 night s=${s2}`).not.toBe('sandstorm');
            if (s2 === 10_000 && ws.state.temp < 10) stage2ColdReleased = true;

            ws.targets(t, 14, 1, bIdx, bIdx, 0, ws.state, null, 1, s2);
            expect(ws.state.temp).toBeGreaterThanOrEqual(2 - 1e-6);
            expect(ws.state.temp).toBeLessThanOrEqual(34 + 1e-6);
            expect(ws.state.kind, `seed ${seed} stage2 day s=${s2}`).not.toBe('blizzard');
            expect(ws.state.kind, `seed ${seed} stage2 day s=${s2}`).not.toBe('sandstorm');
            if (s2 === 10_000 && ws.state.temp > 26) stage2WarmReleased = true;
          }

          for (const s3 of [15_400, 22_000, 27_999]) {
            ws.targets(t, 2, 0, bIdx, bIdx, 0, ws.state, null, 1, s3);
            expect(ws.state.temp).toBeGreaterThanOrEqual(-8 - 1e-6);
            expect(ws.state.temp).toBeLessThanOrEqual(38 + 1e-6);
            expect(ws.state.kind, `seed ${seed} stage3 night s=${s3}`).not.toBe('blizzard');
            expect(ws.state.kind, `seed ${seed} stage3 night s=${s3}`).not.toBe('sandstorm');
            if (s3 === 22_000 && ws.state.temp < 2) stage3ColdReleased = true;

            ws.targets(t, 14, 1, bIdx, bIdx, 0, ws.state, null, 1, s3);
            expect(ws.state.temp).toBeGreaterThanOrEqual(-8 - 1e-6);
            expect(ws.state.temp).toBeLessThanOrEqual(38 + 1e-6);
            expect(ws.state.kind, `seed ${seed} stage3 day s=${s3}`).not.toBe('blizzard');
            expect(ws.state.kind, `seed ${seed} stage3 day s=${s3}`).not.toBe('sandstorm');
            if (s3 === 22_000 && ws.state.temp > 34) stage3WarmReleased = true;
          }
        }
      }

      // Stage 3 full (>= 29 km): completely unclamped (matches roadS=undefined identically), emergent <-8°C extremes & blizzard/sandstorm
      const earth = world.earth!;
      let seedMaxDay = -99;
      let seedMinNight = 99;
      let seedMaxT29 = -99;
      let seedMinT29 = 99;
      for (const p of earth.pieces) {
        if (p.start < V10_STAGE3_FULL_M || p.start > AUDIT_M) continue;
        const b = BIOMES[p.region];
        if (b.tempDay > seedMaxDay) seedMaxDay = b.tempDay;
        if (b.tempNight < seedMinNight) seedMinNight = b.tempNight;
        const sSample = p.start + 500;
        ws.targets(500, 2, 0, p.region, p.region, 0, ws.state, null, 1, sSample);
        wsRaw.targets(500, 2, 0, p.region, p.region, 0, wsRaw.state, null, 1, undefined);
        expect(ws.state.temp, `seed ${seed} s=${sSample} night unclamped`).toBeCloseTo(wsRaw.state.temp, 6);
        if (ws.state.temp < seedMinT29) seedMinT29 = ws.state.temp;
        if (ws.state.temp < -8) coldExtremeSeen = true;

        ws.targets(500, 14, 1, p.region, p.region, 0, ws.state, null, 1, sSample);
        wsRaw.targets(500, 14, 1, p.region, p.region, 0, wsRaw.state, null, 1, undefined);
        expect(ws.state.temp, `seed ${seed} s=${sSample} day unclamped`).toBeCloseTo(wsRaw.state.temp, 6);
        if (ws.state.temp > seedMaxT29) seedMaxT29 = ws.state.temp;
      }
      console.info(`[V10 Temp29+ seed=${seed}] maxBiomeDay=${seedMaxDay} minBiomeNight=${seedMinNight} maxT=${seedMaxT29.toFixed(1)} minT=${seedMinT29.toFixed(1)}`);
      for (let w = 0; w < 24; w++) {
        const t = w * 1500 + 500;
        ws.targets(t, 2, 0, alpineIdx, alpineIdx, 0, ws.state, null, 1, 35_000);
        wsRaw.targets(t, 2, 0, alpineIdx, alpineIdx, 0, wsRaw.state, null, 1, undefined);
        expect(ws.state.temp).toBeCloseTo(wsRaw.state.temp, 6);
        if (ws.state.temp < -8) coldExtremeSeen = true;
        if (ws.state.kind === 'blizzard') blizzardSeen = true;

        ws.targets(t, 14, 1, desertIdx, desertIdx, 0, ws.state, null, 1, 35_000);
        wsRaw.targets(t, 14, 1, desertIdx, desertIdx, 0, wsRaw.state, null, 1, undefined);
        expect(ws.state.temp).toBeCloseTo(wsRaw.state.temp, 6);
        if (ws.state.kind === 'sandstorm') sandstormSeen = true;
      }
    }

    // Also verify slow-lag step() backtracking guard for BOTH blizzard AND sandstorm across Stages 3 -> 2 -> 1
    const slowWs = new WeatherSystem(SEEDS[0], { slow: true, oneSky: true, worldVersion: 10 });
    let blizzardT = 500;
    let sandstormT = 500;
    for (let w = 0; w < 24; w++) {
      const t = w * 1500 + 500;
      rawProbe.targets(t, 2, 0, alpineIdx, alpineIdx, 0, rawProbe.state, null, 1, 35_000);
      if (rawProbe.state.kind === 'blizzard') blizzardT = t;
      rawProbe.targets(t, 14, 1, desertIdx, desertIdx, 0, rawProbe.state, null, 1, 35_000);
      if (rawProbe.state.kind === 'sandstorm') sandstormT = t;
    }
    const at35 = slowWs.step(1, blizzardT, 2, 0, alpineIdx, alpineIdx, 0, 35_000);
    expect(at35.temp).toBeLessThan(-8);
    expect(at35.kind).toBe('blizzard');
    const backAt20 = slowWs.step(1, blizzardT + 1, 2, 0, alpineIdx, alpineIdx, 0, 20_000);
    expect(backAt20.temp).toBeGreaterThanOrEqual(-8);
    expect(backAt20.kind).not.toBe('blizzard');
    const backAt10 = slowWs.step(1, blizzardT + 2, 2, 0, alpineIdx, alpineIdx, 0, 10_000);
    expect(backAt10.temp).toBeGreaterThanOrEqual(2);
    expect(backAt10.kind).not.toBe('blizzard');
    const backAt2 = slowWs.step(1, blizzardT + 3, 2, 0, alpineIdx, alpineIdx, 0, 2_000);
    expect(backAt2.temp).toBeGreaterThanOrEqual(10);
    expect(backAt2.temp).toBeLessThanOrEqual(26);
    expect(backAt2.snow).toBe(0);
    expect(STAGE1_BANNED.has(backAt2.kind)).toBe(false);

    const slowSand = new WeatherSystem(SEEDS[0], { slow: true, oneSky: true, worldVersion: 10 });
    const sand35 = slowSand.step(1, sandstormT, 14, 1, desertIdx, desertIdx, 0, 35_000);
    expect(sand35.kind).toBe('sandstorm');
    const sand20 = slowSand.step(1, sandstormT + 1, 14, 1, desertIdx, desertIdx, 0, 20_000);
    expect(sand20.temp).toBeLessThanOrEqual(38);
    expect(sand20.kind).not.toBe('sandstorm');
    const sand10 = slowSand.step(1, sandstormT + 2, 14, 1, desertIdx, desertIdx, 0, 10_000);
    expect(sand10.temp).toBeLessThanOrEqual(34);
    expect(sand10.kind).not.toBe('sandstorm');
    const sand2 = slowSand.step(1, sandstormT + 3, 14, 1, desertIdx, desertIdx, 0, 2_000);
    expect(sand2.temp).toBeGreaterThanOrEqual(10);
    expect(sand2.temp).toBeLessThanOrEqual(26);
    expect(sand2.dust).toBe(0);
    expect(STAGE1_BANNED.has(sand2.kind)).toBe(false);

    expect(stage2ColdReleased, 'Stage 2 releases <10°C cold').toBe(true);
    expect(stage2WarmReleased, 'Stage 2 releases >26°C warmth').toBe(true);
    expect(stage3ColdReleased, 'Stage 3 releases <2°C cold').toBe(true);
    expect(stage3WarmReleased, 'Stage 3 releases >34°C warmth').toBe(true);
    expect(coldExtremeSeen, 'unclamped <-8°C extreme at >= 29 km').toBe(true);
    expect(blizzardSeen, 'blizzard fires at >= 29 km').toBe(true);
    expect(sandstormSeen, 'sandstorm fires at >= 29 km').toBe(true);
  });
});

// ============================================================================
// 3. Pure Petrol & Single Station Tank
// ============================================================================
describe('V10 Audit · 3. Pure Petrol & Single Underground Station Tank (10 seeds × 0–110 km)', () => {
  it('unifies all engines, tools, generators, and fuel rules onto canonical petrol (0 diesel/mix2t)', () => {
    const engines = PARTS.filter((p) => p.engine);
    expect(engines.length).toBeGreaterThanOrEqual(10);
    for (const e of engines) {
      expect(e.engine!.fuel, `engine ${e.id} fuel`).toBe(CANONICAL_FUEL);
    }

    // Legacy diesel/mix2t inputs normalize cleanly to petrol
    const legacyCan = newTool('jerrycan', { fuel: 'diesel', litres: 5 });
    expect(legacyCan.fuel).toBe(CANONICAL_FUEL);
    const legacy2tCan = newTool('jerrycan', { fuel: 'mix2t', litres: 5 });
    expect(legacy2tCan.fuel).toBe(CANONICAL_FUEL);
    expect(mergeLegacyFuel({ petrol: 2, diesel: 3, mix2t: 4 })).toEqual({ petrol: 9 });

    // Engine & generator accept unified petrol with zero wrong-fuel penalty
    const b = stockBuild('pickup', { fuel: 0.5 });
    const eng = partDef(b.parts.engine.part);
    expect(fuelQuality(eng, b)).toEqual({ runs: true, power: 1, wear: 0, wrong: 0 });
    const gen = newGenerator(ROADSIDE_GENERATOR, 2, 'diesel');
    expect(gen.tank.fuel).toEqual({ petrol: 2 });
    expect(generatorFuel(gen)).toMatchObject({ empty: false, runs: true, wrong: 0 });
  });

  it('produces 0 diesel/mix2t across all stations, pumps, cans, loot, cards, chests, wrecks, and showcase vehicles, with single station tank 16–28 L decaying to 10–18 L at 60 km', () => {
    expect(ND_FUEL_V10.minL).toBe(16);
    expect(ND_FUEL_V10.maxL).toBe(28);
    expect(v8Curve(V10_FUEL_DECAY, 0)).toBe(1.0);
    expect(v8Curve(V10_FUEL_DECAY, 20_000)).toBe(1.0);
    expect(v8Curve(V10_FUEL_DECAY, 60_000)).toBeCloseTo(0.64, 4);

    const rules = lootRules(10);
    // Exact 60 km single-tank range check across 200 seeds: strictly inside [10, 18] L (10.2–17.9 L)
    for (let i = 0; i < 200; i++) {
      const t60 = stationPetrolTank(1000 + i * 37, 60_000, 10);
      const p60 = pumpFound(1000 + i * 37, 7 + i, 60_000, 10);
      expect(t60, `60 km stationPetrolTank seed=${i}`).toBeGreaterThanOrEqual(10.0);
      expect(t60, `60 km stationPetrolTank seed=${i}`).toBeLessThanOrEqual(18.0);
      expect(p60, `60 km pumpFound seed=${i}`).toBeGreaterThanOrEqual(10.0);
      expect(p60, `60 km pumpFound seed=${i}`).toBeLessThanOrEqual(18.0);
    }

    // All 25 ND prefab cards via furnishOf produce zero diesel/mix2t items
    for (const [bid, b] of Object.entries(ND_BUILDINGS)) {
      for (let k = 0; k < 20; k++) {
        const out: PrefabThing[] = [];
        furnishOf(b, 100 + k * 97, k * 5000, out, undefined, 10);
        for (const t of out) {
          expect(t.item.includes('diesel') || t.item.includes('mix2t'), `ND prefab ${bid} item ${t.item}`).toBe(false);
        }
      }
    }

    let stationsChecked = 0;
    let multiPumpSingleTankStations = 0;
    let earlyStations = 0;
    let lateStations = 0;
    const earlyTanks: number[] = [];
    const lateTanks: number[] = [];

    for (const seed of SEEDS) {
      const { sites, finds, showcaseSpots, roadWrecks } = fixtureOf(seed);
      let leaks = 0;

      // 1. Stations & pumps (verify multi-pump stations share strictly ONE underground tank)
      for (const site of sites) {
        if (site.kind === 'station' || site.fuel.length > 0) {
          stationsChecked++;
          if (site.kind === 'station') {
            const pumps = site.objects.filter((o) => o.kind === 'pump').length;
            const undergroundTanks = site.fuel.filter((f) => f.from === 'tank').length;
            expect(undergroundTanks, `seed ${seed} ${site.id} single shared underground tank`).toBeLessThanOrEqual(1);
            if (pumps >= 2 && undergroundTanks === 1) multiPumpSingleTankStations++;
          }
          const sf = stationFuel(50, site.seed, site.s, 10);
          const singleTank = stationPetrolTank(site.seed, site.s, 10);
          const pf = pumpFound(site.seed, seed, site.s, 10);
          expect(sf.diesel, `seed ${seed} ${site.id} station diesel`).toBe(0);
          expect(sf.petrol, `seed ${seed} ${site.id} shared underground tank`).toBe(singleTank);
          expect(pumpFuel(site.seed, seed)).toBe(CANONICAL_FUEL);

          const scale = curvesFor(10).fuelDecay(site.s);
          const lo = Math.floor(16 * scale * 10) / 10 - 0.1;
          const hi = Math.ceil(28 * scale * 10) / 10 + 0.1;
          expect(sf.petrol, `seed ${seed} ${site.id} s=${site.s}`).toBeGreaterThanOrEqual(lo);
          expect(sf.petrol, `seed ${seed} ${site.id} s=${site.s}`).toBeLessThanOrEqual(hi);
          expect(pf, `seed ${seed} ${site.id} pumpFound`).toBeGreaterThanOrEqual(lo);
          expect(pf, `seed ${seed} ${site.id} pumpFound`).toBeLessThanOrEqual(hi);

          if (site.s <= 20_000) {
            earlyStations++;
            earlyTanks.push(sf.petrol);
            expect(sf.petrol).toBeGreaterThanOrEqual(16);
            expect(sf.petrol).toBeLessThanOrEqual(28);
          } else if (site.s >= 55_000 && site.s <= 65_000) {
            lateStations++;
            lateTanks.push(sf.petrol);
          }
        }

        // 2. Containers & furniture inside
        for (const c of site.containers) {
          for (const f of ownFound(c, site.s, site.sort, rules, 'mild', 1)) {
            leaks += checkNoLegacyFuelInFound(f, `seed ${seed} ${site.id}/${c.id}`);
          }
        }
        // 3. Loose site drops (including ND cards)
        for (const l of site.loose) {
          const lf = looseFound(l.item, hashId(l.id), site.s, site.sort, rules, 'mild');
          if (lf) leaks += checkNoLegacyFuelInFound(lf, `seed ${seed} ${l.id}`);
          const inside = insideFound(l.item, site.sort, hashId(l.id), site.s, rules, 1);
          if (inside) {
            for (const f of inside) leaks += checkNoLegacyFuelInFound(f, `seed ${seed} inside ${l.id}`);
          }
        }
      }

      // 4. Planned finds (schedule + lookahead)
      for (const pf of finds) {
        if (pf.entry.startsWith('vehicle:')) continue;
        const found = foundScheduled(pf.thing, hash2(seed, Math.round(pf.s), pf.entry.length), pf.s, rules);
        leaks += checkNoLegacyFuelInFound(found, `seed ${seed} plan ${pf.entry}`);
      }

      // 5. Buried chests
      for (let ci = 0; ci < 30; ci++) {
        const sM = ci * 3500;
        const items = chestLoot(hash2(seed, ci, 0xc4e5), ci % 5 === 0, { s: sM, version: 10 });
        for (const id of items) {
          expect(id.includes('diesel') || id.includes('mix2t'), `chest item ${id}`).toBe(false);
        }
      }

      // 6. Roadside wrecks (0 legacy fuel + v10 dregs capped <= 3.5 L)
      for (const w of roadWrecks) {
        const rolled = rollWreck(w.seed, w.type, w.stripped, w.s, false, rules);
        leaks += checkNoLegacyFuelInBuild(rolled.build, `seed ${seed} wreck ${w.id}`);
        for (const inst of Object.values(rolled.build.parts)) {
          const td = partDef(inst.part).fuelTank;
          if (!td) continue;
          const p = inst.fluids.fuel?.petrol ?? 0;
          expect(p, `seed ${seed} wreck ${w.id} v10 dregs <= 3.5 L`).toBeLessThanOrEqual(3.5 + 1e-6);
        }
        for (const t of rolled.tools) leaks += checkNoLegacyFuelInTool(t, `seed ${seed} wreck tool ${w.id}`);
      }

      // 7. Showcase vehicles
      for (const sp of showcaseSpots) {
        if (!sp.find) continue;
        const rolled = rollFound(sp.find.frame, sp.find.seed, sp.find.tier, { s: sp.s, version: 10 });
        leaks += checkNoLegacyFuelInBuild(rolled.build, `seed ${seed} showcase ${sp.find.frame}`);
      }

      rowOf(seed).dieselLeaks = leaks;
      expect(leaks, `seed ${seed} zero diesel/mix2t leaks`).toBe(0);
    }

    expect(stationsChecked).toBeGreaterThanOrEqual(40);
    expect(multiPumpSingleTankStations, 'multi-pump stations sharing strictly 1 underground tank').toBeGreaterThanOrEqual(20);
    expect(earlyStations).toBeGreaterThan(0);
    expect(lateStations).toBeGreaterThan(0);
    const meanEarly = earlyTanks.reduce((a, b) => a + b, 0) / earlyTanks.length;
    const meanLate = lateTanks.reduce((a, b) => a + b, 0) / lateTanks.length;
    console.info(
      `[V10 Stations] checked=${stationsChecked} early(<=20km): n=${earlyStations} min=${Math.min(...earlyTanks).toFixed(1)} mean=${meanEarly.toFixed(1)} max=${Math.max(...earlyTanks).toFixed(1)} L | late(55-65km): n=${lateStations} min=${Math.min(...lateTanks).toFixed(1)} mean=${meanLate.toFixed(1)} max=${Math.max(...lateTanks).toFixed(1)} L`,
    );
    expect(meanEarly).toBeGreaterThan(meanLate);
    expect(meanLate).toBeGreaterThanOrEqual(10);
    expect(meanLate).toBeLessThanOrEqual(18);
  });
});

// ============================================================================
// 4. Clean Showcase Vehicle Progression & Endless Bonus
// ============================================================================
describe('V10 Audit · 4. Clean Showcase Vehicle Progression & Endless Bonus (10 seeds × 0–110 km)', () => {
  it('places monotonic pickup -> van -> snail -> turtle -> rv (<= 60 km) + moto + trailer + endless elephant (75–82) & camel (92–100) across all 10 seeds', () => {
    expect(VEHICLE_STEPS_V10.map((x) => x.frames[0])).toEqual(['pickup', 'van', 'snail', 'turtle', 'rv']);

    for (const seed of SEEDS) {
      const { showcaseSpots, finds, sites } = fixtureOf(seed);
      const vp = vehiclePlan(seed, AUDIT_KM, 10);

      // Verify nominal due bands from vehiclePlan
      const dueOf = (frame: string): number => vp.find((v) => v.frame === frame)?.s ?? NaN;
      expect(dueOf('pickup') / 1000, `seed ${seed} pickup due`).toBeGreaterThanOrEqual(7);
      expect(dueOf('pickup') / 1000, `seed ${seed} pickup due`).toBeLessThanOrEqual(9);
      expect(dueOf('van') / 1000, `seed ${seed} van due`).toBeGreaterThanOrEqual(16);
      expect(dueOf('van') / 1000, `seed ${seed} van due`).toBeLessThanOrEqual(19);
      expect(dueOf('snail') / 1000, `seed ${seed} snail due`).toBeGreaterThanOrEqual(25);
      expect(dueOf('snail') / 1000, `seed ${seed} snail due`).toBeLessThanOrEqual(29);
      expect(dueOf('turtle') / 1000, `seed ${seed} turtle due`).toBeGreaterThanOrEqual(36);
      expect(dueOf('turtle') / 1000, `seed ${seed} turtle due`).toBeLessThanOrEqual(41);
      expect(dueOf('rv') / 1000, `seed ${seed} rv due`).toBeGreaterThanOrEqual(50);
      expect(dueOf('rv') / 1000, `seed ${seed} rv due`).toBeLessThanOrEqual(56);
      expect(dueOf('moto') / 1000, `seed ${seed} moto due`).toBeGreaterThanOrEqual(20);
      expect(dueOf('moto') / 1000, `seed ${seed} moto due`).toBeLessThanOrEqual(24);
      expect(dueOf('trailer') / 1000, `seed ${seed} trailer due`).toBeGreaterThanOrEqual(42);
      expect(dueOf('trailer') / 1000, `seed ${seed} trailer due`).toBeLessThanOrEqual(46);
      expect(dueOf('elephant') / 1000, `seed ${seed} elephant due`).toBeGreaterThanOrEqual(75);
      expect(dueOf('elephant') / 1000, `seed ${seed} elephant due`).toBeLessThanOrEqual(82);
      expect(dueOf('camel') / 1000, `seed ${seed} camel due`).toBeGreaterThanOrEqual(92);
      expect(dueOf('camel') / 1000, `seed ${seed} camel due`).toBeLessThanOrEqual(100);

      // Verify realized placements via VehicleFinds across real world sites
      const firstAt = (frame: string): WreckSpot | undefined => showcaseSpots.find((sp) => sp.find?.frame === frame);
      const pickup = firstAt('pickup');
      const van = firstAt('van');
      const snail = firstAt('snail');
      const turtle = firstAt('turtle');
      const rv = firstAt('rv');
      const moto = firstAt('moto');
      const trailer = firstAt('trailer');
      const elephant = firstAt('elephant');
      const camel = firstAt('camel');

      expect(pickup, `seed ${seed} pickup placed`).toBeDefined();
      expect(van, `seed ${seed} van placed`).toBeDefined();
      expect(snail, `seed ${seed} snail placed`).toBeDefined();
      expect(turtle, `seed ${seed} turtle placed`).toBeDefined();
      expect(rv, `seed ${seed} rv Whale placed`).toBeDefined();
      expect(moto, `seed ${seed} moto placed`).toBeDefined();
      expect(trailer, `seed ${seed} trailer placed`).toBeDefined();
      expect(elephant, `seed ${seed} elephant placed`).toBeDefined();
      expect(camel, `seed ${seed} camel placed`).toBeDefined();

      // Strictly monotonic progression ladder + rv <= 60 km + strict endless bands (75–82 & 92–100 km)
      expect(pickup!.s, `seed ${seed} pickup >= 7 km`).toBeGreaterThanOrEqual(7_000);
      expect(pickup!.s, `seed ${seed} pickup < van`).toBeLessThan(van!.s);
      expect(van!.s, `seed ${seed} van >= 16 km`).toBeGreaterThanOrEqual(16_000);
      expect(van!.s, `seed ${seed} van < snail`).toBeLessThan(snail!.s);
      expect(snail!.s, `seed ${seed} snail >= 25 km`).toBeGreaterThanOrEqual(25_000);
      expect(snail!.s, `seed ${seed} snail < turtle`).toBeLessThan(turtle!.s);
      expect(turtle!.s, `seed ${seed} turtle >= 36 km`).toBeGreaterThanOrEqual(36_000);
      expect(turtle!.s, `seed ${seed} turtle < rv`).toBeLessThan(rv!.s);
      expect(rv!.s, `seed ${seed} rv Whale >= 50 km`).toBeGreaterThanOrEqual(50_000);
      expect(rv!.s, `seed ${seed} rv Whale <= 60 km`).toBeLessThanOrEqual(ARC_M);
      expect(rv!.s, `seed ${seed} rv < elephant`).toBeLessThan(elephant!.s);
      expect(elephant!.s, `seed ${seed} elephant < camel`).toBeLessThan(camel!.s);
      expect(elephant!.s, `seed ${seed} elephant >= 75 km`).toBeGreaterThanOrEqual(75_000);
      expect(elephant!.s, `seed ${seed} elephant <= 82 km`).toBeLessThanOrEqual(82_000);
      expect(camel!.s, `seed ${seed} camel >= 92 km`).toBeGreaterThanOrEqual(92_000);
      expect(camel!.s, `seed ${seed} camel <= 100 km`).toBeLessThanOrEqual(100_000);

      // Companion extras: verify BOTH schedule due ordering AND realized SitePlanner placement against realized trailer/moto
      const hitch = finds.find((f) => 'part' in f.thing && f.thing.part === 'hitch_ball');
      const motoRack = finds.find((f) => 'item' in f.thing && f.thing.item === 'bp_moto_rack');
      expect(hitch, `seed ${seed} hitch_ball planned`).toBeDefined();
      expect(hitch!.s, `seed ${seed} hitch_ball due before trailer due`).toBeLessThan(dueOf('trailer'));
      expect(motoRack, `seed ${seed} bp_moto_rack planned`).toBeDefined();
      expect(motoRack!.s, `seed ${seed} bp_moto_rack due after moto due`).toBeGreaterThan(dueOf('moto'));

      const vehPlanner = new SitePlanner(finds);
      let realHitchS = NaN;
      let realRackS = NaN;
      for (const site of sites) {
        const boxes = planBoxes(site);
        vehPlanner.take([{ id: site.id, s: site.s, kind: site.sort, boxes: boxes.length, ground: !boxes.length && site.objects.some((o) => o.kind === 'wreck') }]);
        for (const pf of vehPlanner.findsAt(site.id)) {
          if ('part' in pf.thing && pf.thing.part === 'hitch_ball' && Number.isNaN(realHitchS)) realHitchS = site.s;
          if ('item' in pf.thing && pf.thing.item === 'bp_moto_rack' && Number.isNaN(realRackS)) realRackS = site.s;
        }
      }
      expect(realHitchS, `seed ${seed} realized hitch_ball <= realized trailer`).toBeLessThanOrEqual(trailer!.s);
      expect(realRackS, `seed ${seed} realized bp_moto_rack >= realized moto`).toBeGreaterThanOrEqual(moto!.s);

      // Clean showcase appearance (including moto & trailer, body + on-frame parts + beside core parts) & bare ground (no tarp/pallet)
      for (const sp of [pickup!, van!, snail!, turtle!, rv!, moto!, trailer!, elephant!, camel!]) {
        const rolled = rollFound(sp.find!.frame, sp.find!.seed, sp.find!.tier, { s: sp.s, version: 10 });
        expect(rolled.build.dirt, `${sp.find!.frame} dirt`).toBeGreaterThanOrEqual(SHOWCASE_V10.dirt[0] - 1e-6);
        expect(rolled.build.dirt, `${sp.find!.frame} dirt`).toBeLessThanOrEqual(SHOWCASE_V10.dirt[1] + 1e-6);
        expect(rolled.build.rust, `${sp.find!.frame} rust`).toBeGreaterThanOrEqual(SHOWCASE_V10.rust[0] - 1e-6);
        expect(rolled.build.rust, `${sp.find!.frame} rust`).toBeLessThanOrEqual(SHOWCASE_V10.rust[1] + 1e-6);
        expect(rolled.build.crust, `${sp.find!.frame} crust`).toBe(0);

        for (const inst of Object.values(rolled.build.parts)) {
          expect(inst.cond, `${sp.find!.frame} on-frame ${inst.part} cond`).toBeGreaterThanOrEqual(0.72 - 1e-6);
          expect(inst.cond, `${sp.find!.frame} on-frame ${inst.part} cond`).toBeLessThanOrEqual(0.90 + 1e-6);
          expect(inst.crust, `${sp.find!.frame} on-frame ${inst.part} crust`).toBe(0);
          const td = partDef(inst.part).fuelTank;
          if (!td) continue;
          const petrol = inst.fluids.fuel?.petrol ?? 0;
          expect(petrol).toBeGreaterThanOrEqual(Math.max(0.5, Math.floor(td.litres * 0.2 * 10) / 10) - 0.1);
          expect(petrol).toBeLessThanOrEqual(Math.ceil(td.litres * 0.25 * 10) / 10 + 0.1);
        }

        // Core beside parts (72–90% cond, zero crust, healthy fluids/tyres); trailers spawn whole with 0 beside parts
        if (sp.find!.frame !== 'trailer') {
          expect(rolled.beside.length, `${sp.find!.frame} beside parts`).toBeGreaterThanOrEqual(sp.find!.frame === 'moto' ? 4 : 6);
        }
        for (const bp of rolled.beside) {
          const pd = partDef(bp.inst.part);
          expect(bp.inst.cond, `${sp.find!.frame} beside ${bp.mount} cond`).toBeGreaterThanOrEqual(0.72 - 1e-6);
          expect(bp.inst.cond, `${sp.find!.frame} beside ${bp.mount} cond`).toBeLessThanOrEqual(0.90 + 1e-6);
          expect(bp.inst.crust).toBe(0);
          if (pd.engine && pd.engine.oilL > 0) {
            expect(bp.inst.fluids.oilL).toBeCloseTo(pd.engine.oilL * 0.6, 4);
          }
          if (pd.radiator) {
            expect(bp.inst.fluids.coolantL).toBeCloseTo(pd.radiator.coolantL * 0.5, 4);
            expect(bp.inst.fluids.coolantMix).toBe(1);
          }
          if (pd.battery) {
            expect(bp.inst.fluids.charge).toBeCloseTo(Math.min(0.55, batteryCapShare(bp.inst.cond)), 4);
          }
          if (bp.inst.sub.tire) {
            expect(bp.inst.sub.tire.flat).toBe(false);
            expect(bp.inst.sub.tire.tread).toBeGreaterThanOrEqual(0.72 - 1e-6);
            expect(bp.inst.sub.tire.tread).toBeLessThanOrEqual(0.85 + 1e-6);
          }
        }

        // Bare ground: host site contains zero tarp/pallet props for the showcase vehicle
        const hostId = sp.id.slice(0, sp.id.lastIndexOf('/wf'));
        const hostSite = sites.find((x) => x.id === hostId);
        expect(hostSite).toBeDefined();
        expect(hostSite!.objects.some((o) => /tarp|pallet/i.test(o.kind))).toBe(false);
      }

      const row = rowOf(seed);
      row.rvKm = +(rv!.s / 1000).toFixed(1);
      row.elephantKm = +(elephant!.s / 1000).toFixed(1);
      row.camelKm = +(camel!.s / 1000).toFixed(1);
    }

    // Visual contrast: clean showcase vehicles are dramatically cleaner than dirty roadside wrecks
    const sampleShowcase = rollFound('pickup', 777, 2, { s: 8_000, version: 10 });
    const sampleWreck = rollWreck(777, 1, false, 8_000, false, lootRules(10));
    expect(sampleShowcase.build.dirt).toBeLessThan(sampleWreck.build.dirt - 0.35);
    expect(sampleShowcase.build.rust).toBeLessThan(sampleWreck.build.rust - 0.15);
    expect(sampleWreck.build.crust).toBeGreaterThan(0.1);

    // B10: monotonic roadside wreck frame gating across ALL wreck types (0..3), 6-vehicle ownership cap, & drivable-when-fitted contract
    expect(MAX_OWNED_VEHICLES).toBe(6);
    for (const type of [0, 1, 2, 3]) {
      for (let i = 0; i < 40; i++) {
        expect(WRECK_FRAME_MIN_M[wreckFrame(type, 100 + i, 5_000)] ?? 0).toBeLessThanOrEqual(5_000);
        expect(WRECK_FRAME_MIN_M[wreckFrame(type, 100 + i, 20_000)] ?? 0).toBeLessThanOrEqual(20_000);
        expect(WRECK_FRAME_MIN_M[wreckFrame(type, 100 + i, 55_000)] ?? 0).toBeLessThanOrEqual(55_000);
      }
    }
    const driverSeatId = driverSeatMount('sedan')!.id;
    const bareWreck = stockBuild('sedan', { fuel: 0, without: [driverSeatId, 'engine'] });
    expect(canInstallDriverSeat(bareWreck)).toBe(true);
    expect(isWreckDrivable(bareWreck)).toBe(false);
    expect(missingDriveParts(bareWreck, 3)).toEqual(['驾驶座', '发动机', '汽油']);
    expect(isWreckDrivable(stockBuild('sedan', { fuel: 0.5 }))).toBe(true);
  });
});

// ============================================================================
// 5. Zeigarnik Kits, 9-Point Vinyl Seal & 38/38 Blueprints
// ============================================================================
describe('V10 Audit · 5. Zeigarnik Kits, 9-Point Vinyl Seal & 38/38 Blueprints <= 60 km (10 seeds)', () => {
  interface KitAuditRow {
    seed: number;
    cameraKm: number;
    grinderKm: number;
    stoveKm: number;
    gasStepKm: number;
    schedGasKm: number;
    coffeeKm: number;
    cotKm: number;
    potKm: number;
    potDueKm: number;
    potSeedKm: number;
    firstWildSeedKm: number;
    rodKm: number;
    vinylKm: number;
    firstVinylStepKm: number;
    fridgeKm: number;
    fridgeDueKm: number;
    detectorKm: number;
    hobKm: number;
    bp60: number;
    vinylLeaks: number;
    incompleteKits: string[];
  }

  let cachedAudit: KitAuditRow[] | null = null;
  function auditAllSeedsKits(): KitAuditRow[] {
    if (cachedAudit) return cachedAudit;
    const rules = lootRules(10);
    const reports: KitAuditRow[] = [];

    for (const seed of SEEDS) {
      const { world, sites, finds, roadWrecks } = fixtureOf(seed);
      const planner = new SitePlanner(finds);
      const held = heldBackUntil(finds, true);
      const kits: KitsState = {};
      const ahead: PlacesAhead = (from, to) => planPlaces(world, from, to).filter((p) => p.boxes > 0);
      const learned = new Set<string>();
      const kept = new Map<string, { r: string; s: number }>();
      const firstKm = new Map<string, number>();
      const kitMainKm = new Map<string, number>();
      const kitStepKm = new Map<string, number[]>();
      const laidStepAt = new Map<string, number>();

      // Verify heldBackUntil holds back turntable & all 51 vinyls until >= 28 km
      expect(held.get('junk_record'), `seed ${seed} heldBack junk_record`).toBeGreaterThanOrEqual(27_900);
      expect(held.get('nd_vinyl_01'), `seed ${seed} heldBack nd_vinyl_01`).toBeGreaterThanOrEqual(27_900);

      let vinylLeaks = 0;
      let firstWildSeedKm = Infinity;

      const pickKey = (key: string, s: number): void => {
        const added = kitPicked(kits, key, s, seed, ahead, 10);
        if (added.length) planner.add(added);
      };

      for (const site of sites) {
        const passed = kitsPassed(kits, site.s, seed, (kid, step) => laidStepAt.get(`${kid}:${step}`), ahead, 10);
        if (passed.length) planner.add(passed);

        const boxes = planBoxes(site);
        planner.take([{ id: site.id, s: site.s, kind: site.sort, boxes: boxes.length, ground: !boxes.length && site.objects.some((o) => o.kind === 'wreck') }]);
        const siteFinds = planner.findsAt(site.id);

        // Process planned finds at this site
        for (const pf of siteFinds) {
          if (pf.entry.startsWith('kit:')) {
            const [, kid, stepStr] = pf.entry.split(':');
            const step = Number(stepStr);
            if (!laidStepAt.has(`${kid}:${step}`)) laidStepAt.set(`${kid}:${step}`, site.s);
            const arr = kitStepKm.get(kid) ?? [];
            if (arr[step - 1] === undefined) arr[step - 1] = site.s / 1000;
            kitStepKm.set(kid, arr);
          }

          if ('blueprint' in pf.thing) {
            if (site.s <= ARC_M) {
              const slotKey = `${site.id}:${pf.entry}`;
              const rec = sheetAt(slotKey, pf.thing.blueprint, site.s, learned, kept);
              if (rec) learned.add(rec.id);
            }
            continue;
          }

          const key = thingKey(pf.thing);
          if (!firstKm.has(pf.entry)) firstKm.set(pf.entry, site.s / 1000);
          if (pf.kit && !kitMainKm.has(pf.kit)) kitMainKm.set(pf.kit, site.s / 1000);
          pickKey(key, site.s);
          for (const w of pf.with ?? []) {
            const wk = thingKey(w);
            if (!firstKm.has(wk)) firstKm.set(wk, site.s / 1000);
            pickKey(wk, site.s);
          }
        }

        // Audit wild seed unlock & 9-point vinyl leak seal on all non-planned channels
        if (site.s < VINYL_RECORD_FROM_M_V10) {
          for (const c of site.containers) {
            for (const f of ownFound(c, site.s, site.sort, rules, 'mild', 1)) {
              const fk = foundKey(f);
              if (isVinylItem(fk)) vinylLeaks++;
              if (fk.startsWith('nd_seeds_') && site.s / 1000 < firstWildSeedKm) firstWildSeedKm = site.s / 1000;
            }
          }
          for (const l of site.loose) {
            if (isVinylItem(l.item)) vinylLeaks++;
            const lf = looseFound(l.item, hashId(l.id), site.s, site.sort, rules, 'mild');
            if (lf) {
              const fk = foundKey(lf);
              if (isVinylItem(fk)) vinylLeaks++;
              if (fk.startsWith('nd_seeds_') && site.s / 1000 < firstWildSeedKm) firstWildSeedKm = site.s / 1000;
            }
            const inside = insideFound(l.item, site.sort, hashId(l.id), site.s, rules, 1);
            if (inside) {
              for (const f of inside) {
                const fk = foundKey(f);
                if (isVinylItem(fk)) vinylLeaks++;
                if (fk.startsWith('nd_seeds_') && site.s / 1000 < firstWildSeedKm) firstWildSeedKm = site.s / 1000;
              }
            }
          }
        }
      }

      // Audit wreck boot & buried chest vinyl leak seal below 31 km
      for (const w of roadWrecks) {
        if (w.s >= VINYL_RECORD_FROM_M_V10) continue;
        const rolled = rollWreck(w.seed, w.type, w.stripped, w.s, false, rules);
        for (const id of rolled.items) if (isVinylItem(id)) vinylLeaks++;
      }
      for (let ci = 0; ci < 25; ci++) {
        const items = chestLoot(hash2(seed, ci, 0x51a7), ci % 3 === 0, { s: ci * 1200, version: 10 });
        for (const id of items) if (isVinylItem(id)) vinylLeaks++;
      }

      const kmOf = (entry: string): number => firstKm.get(entry) ?? NaN;
      const cameraKm = kmOf('camera');
      const grinderKm = kmOf('grinder');
      const stoveKm = kmOf('stove');
      const gasStepKm = kitStepKm.get('cooking')?.[0] ?? NaN;
      const schedGasKm = kmOf('gas');
      const coffeeKm = kmOf('coffee');
      const cotKm = kmOf('cot');
      const potKm = kmOf('pot');
      const potDueKm = (finds.find((f) => f.entry === 'pot')?.s ?? NaN) / 1000;
      const potSeedKm = kmOf('pot+');
      const rodKm = kmOf('rod');
      const vinylKm = kmOf('vinyl');
      const firstVinylStepKm = kitStepKm.get('vinyl')?.[0] ?? NaN;
      const fridgeKm = kmOf('fridge');
      const fridgeDueKm = (finds.find((f) => f.entry === 'fridge')?.s ?? NaN) / 1000;
      const detectorKm = kmOf('detector');
      const hobKm = kmOf('hob');
      const incompleteKits = KITS.filter((k) => (kits[k.id]?.got ?? 0) !== k.steps.length + 1).map((k) => `${k.id}:${kits[k.id]?.got ?? 0}/${k.steps.length + 1}`);

      const row = rowOf(seed);
      row.potKm = +potKm.toFixed(2);
      row.fridgeKm = +fridgeKm.toFixed(2);
      row.vinylKm = +vinylKm.toFixed(1);
      row.bp60 = learned.size;
      row.vinylLeaks = vinylLeaks;

      console.info(
        `[V10 Kits seed=${seed}] cam=${cameraKm.toFixed(1)} grd=${grinderKm.toFixed(1)} stv=${stoveKm.toFixed(1)} gas=${gasStepKm.toFixed(1)}/${schedGasKm.toFixed(1)} cof=${coffeeKm.toFixed(1)} cot=${cotKm.toFixed(1)} pot=${potKm.toFixed(2)}(due=${potDueKm.toFixed(2)}) potSeed=${potSeedKm.toFixed(1)} wildSeed=${firstWildSeedKm.toFixed(2)} rod=${rodKm.toFixed(1)} vnl=${vinylKm.toFixed(1)} frg=${fridgeKm.toFixed(2)}(due=${fridgeDueKm.toFixed(2)}) det=${detectorKm.toFixed(1)} hob=${hobKm.toFixed(1)} bp60=${learned.size} vLeak=${vinylLeaks} inc=${incompleteKits.join(',') || 'none'}`,
      );

      reports.push({
        seed,
        cameraKm,
        grinderKm,
        stoveKm,
        gasStepKm,
        schedGasKm,
        coffeeKm,
        cotKm,
        potKm,
        potDueKm,
        potSeedKm,
        firstWildSeedKm,
        rodKm,
        vinylKm,
        firstVinylStepKm,
        fridgeKm,
        fridgeDueKm,
        detectorKm,
        hobKm,
        bp60: learned.size,
        vinylLeaks,
        incompleteKits,
      });
    }

    cachedAudit = reports;
    return reports;
  }

  it('seals all 9 early turntable/vinyl leak channels, completes all 9 kits, and learns 38/38 road blueprints <= 60 km across all 10 seeds', () => {
    // Contract checks on kit timing, recipe counts, seed tier gates, vinyl seals & salvage wear
    expect(kitTimingFor(10)).toEqual({ afterKm: [1.5, 3], missedM: 2000, wholeM: 7500 });
    expect(RECIPES.length).toBe(40);
    const roadBps = BLUEPRINT_RECIPES.filter((r) => !r.rare);
    expect(roadBps.length).toBe(38);
    expect(roadBps.some((r) => r.id === 'bat_repair'), 'bp_bat_repair in 38 road blueprints').toBe(true);
    expect(BLUEPRINT_SLOTS_V10.length).toBe(45); // 44 finite + 1 endless
    expect(VINYL_TURNTABLE_FROM_M_V10).toBe(28_000);
    expect(VINYL_RECORD_FROM_M_V10).toBe(31_000);

    // Seed tier gates: 0 before 21 km, T1 at 21 km, T2 at 32 km, T3 at 44 km
    expect(v10AllowedSeeds(20_999)).toEqual([]);
    expect(v10AllowedSeeds(21_000).length).toBe(7);
    expect(v10AllowedSeeds(32_000).length).toBe(10);
    expect(v10AllowedSeeds(44_000).length).toBe(11);
    expect(v10SeedMinM('nd_seeds_tomato')).toBe(21_000);
    expect(v10SeedMinM('nd_seeds_chili')).toBe(32_000);
    expect(v10SeedMinM('nd_seeds_watermelon')).toBe(44_000);

    // 9-point vinyl seal static & direct channel stress audit (pre-31 km = 0 leaks, post-31 km = unlocked)
    expect(START_GARAGE_TAPE).toBe('nd_tape_01');
    expect(START_JUNK.some((id) => isVinylItem(id)), '0 km garage START_JUNK has 0 vinyl/turntable').toBe(false);
    expect(vinylAllowedAt('junk_record', 27_999, 10)).toBe(false);
    expect(vinylAllowedAt('junk_vinyl', 30_999, 10)).toBe(false);
    for (const v of VINYLS) {
      expect(isVinylItem(v.id)).toBe(true);
      expect(vinylAllowedAt(v.id, 30_999, 10)).toBe(false);
      expect(vinylAllowedAt(v.id, 31_000, 10)).toBe(true);
    }
    expect(chestVinylAllowed(30_999, 10)).toBe(false);
    expect(chestVinylAllowed(31_000, 10)).toBe(true);
    expect(kitHeld({}, 'nd_vinyl_01', 10)).toBe(true);
    expect(kitHeld({ vinyl: { got: 1 } }, 'nd_vinyl_01', 10)).toBe(false);

    // Direct 300-roll channel stress audit: bookshelf, motel nightstand, house junk, house crate (0 pre-31 km, >0 post-31 km)
    const rules = lootRules(10);
    let bookPre = 0, bookPost = 0, motelPre = 0, motelPost = 0, junkPre = 0, junkPost = 0, cratePre = 0, cratePost = 0;
    for (let i = 1; i <= 300; i++) {
      for (const f of insideFound('nd_bookshelf', 'house', i, 30_999, rules, 1) ?? []) if (isVinylItem(foundKey(f))) bookPre++;
      for (const f of insideFound('nd_bookshelf', 'house', i, 31_000, rules, 1) ?? []) if (isVinylItem(foundKey(f))) bookPost++;
      for (const f of insideFound('nd_nightstand', 'motel', i, 30_999, rules, 1) ?? []) if (isVinylItem(foundKey(f))) motelPre++;
      for (const f of insideFound('nd_nightstand', 'motel', i, 31_000, rules, 1) ?? []) if (isVinylItem(foundKey(f))) motelPost++;
      const lfPre = looseFound('junk.misc', i, 30_999, 'house', rules, 'mild');
      if (lfPre && isVinylItem(foundKey(lfPre))) junkPre++;
      const lfPost = looseFound('junk.misc', i, 31_000, 'house', rules, 'mild');
      if (lfPost && isVinylItem(foundKey(lfPost))) junkPost++;
      for (const f of rollContainer('crate', i, 30_999, 'house', rules, 'mild')) if (isVinylItem(foundKey(f))) cratePre++;
      for (const f of rollContainer('crate', i, 31_000, 'house', rules, 'mild')) if (isVinylItem(foundKey(f))) cratePost++;
    }
    expect(bookPre, 'bookshelf 0 vinyl leaks < 31 km').toBe(0);
    expect(motelPre, 'motel nightstand 0 vinyl leaks < 31 km').toBe(0);
    expect(junkPre, 'house loose junk 0 turntable leaks < 31 km').toBe(0);
    expect(cratePre, 'house crate 0 turntable leaks < 31 km').toBe(0);
    expect(bookPost, 'bookshelf unlocks vinyls >= 31 km').toBeGreaterThan(0);
    expect(motelPost, 'motel nightstand unlocks vinyls >= 31 km').toBeGreaterThan(0);
    expect(junkPost, 'house loose junk unlocks turntable >= 31 km').toBeGreaterThan(0);
    expect(cratePost, 'house crate unlocks turntable >= 31 km').toBeGreaterThan(0);

    // All 25 ND prefab cards via furnishOf seal vinyls (< 31 km), seeds (< 21 km), cot (< 16 km), and fridge (< 33 km)
    for (const [bid, b] of Object.entries(ND_BUILDINGS)) {
      for (let k = 1; k <= 25; k++) {
        for (const s of [0, 15_999, 20_999, 30_999, 32_999]) {
          const out: PrefabThing[] = [];
          furnishOf(b, k * 131, s, out, undefined, 10);
          for (const t of out) {
            if (s < 31_000) expect(isVinylItem(t.item), `ND card ${bid} s=${s} vinyl leak ${t.item}`).toBe(false);
            if (s < 21_000) expect(t.item.startsWith('nd_seeds_'), `ND card ${bid} s=${s} seed leak ${t.item}`).toBe(false);
            if (s < 16_000) expect(t.item, `ND card ${bid} s=${s} cot leak`).not.toBe('nd_cot');
            if (s < 33_000) expect(t.item, `ND card ${bid} s=${s} fridge leak`).not.toBe('nd_fridge');
          }
        }
      }
    }

    // Part salvage durability scaling & zero-arbitrage check
    const engNew = newInstance('eng_i4', { cond: 1.0 });
    const engWorn = newInstance('eng_i4', { cond: 0.2 });
    expect(PART_SALVAGE_BASE).toBe(0.65);
    expect(PART_SALVAGE_WEAR_MIN).toBe(0.35);
    expect(partSalvage(engWorn).scrap!).toBeLessThan(partSalvage(engNew).scrap!);

    // Schedule structure contracts (solo stove, coffee+beans missing pot/mug, solo turntable at 28-31 km)
    const stoveEntry = SCHEDULE_V10.find((e) => e.id === 'stove')!;
    expect(stoveEntry.with).toBeUndefined();
    const coffeeEntry = SCHEDULE_V10.find((e) => e.id === 'coffee')!;
    expect(coffeeEntry.with?.map((w) => thingKey(w.thing))).toEqual(['nd_coffee_pack']);
    const vinylEntry = SCHEDULE_V10.find((e) => e.id === 'vinyl')!;
    expect(vinylEntry.with).toBeUndefined();
    expect(vinylEntry.bandKm).toEqual([28.0, 31.0]);

    const reports = auditAllSeedsKits();
    for (const r of reports) {
      expect(r.vinylLeaks, `seed ${r.seed} early vinyl/turntable leaks < 31 km`).toBe(0);
      expect(r.firstWildSeedKm, `seed ${r.seed} 0 wild seeds < 21 km`).toBeGreaterThanOrEqual(21.0);
      expect(r.vinylKm, `seed ${r.seed} junk_record >= 28 km`).toBeGreaterThanOrEqual(28.0);
      expect(r.vinylKm, `seed ${r.seed} junk_record <= 31 km`).toBeLessThanOrEqual(31.0);
      expect(r.firstVinylStepKm, `seed ${r.seed} vinyl disc follows turntable`).toBeGreaterThan(r.vinylKm);
      expect(r.incompleteKits, `seed ${r.seed} incomplete kits`).toEqual([]);
      expect(r.bp60, `seed ${r.seed} road blueprints learned <= 60 km`).toBe(38);
    }
  });

  it('fires all 10 Zeigarnik milestones in strict order (stove before gas, pot before 21 km wild seeds, junk_record at 28–31 km) across all 10 seeds', () => {
    const reports = auditAllSeedsKits();

    for (const r of reports) {
      // All 10 Zeigarnik milestones fire in strictly monotonic order across 0–60 km
      expect(r.cameraKm, `seed ${r.seed} camera < grinder`).toBeLessThan(r.grinderKm);
      expect(r.grinderKm, `seed ${r.seed} grinder < stove`).toBeLessThan(r.stoveKm);
      expect(r.stoveKm, `seed ${r.seed} stove < coffee`).toBeLessThan(r.coffeeKm);
      expect(r.coffeeKm, `seed ${r.seed} coffee < pot`).toBeLessThan(r.potKm);
      expect(r.potKm, `seed ${r.seed} pot < rod`).toBeLessThan(r.rodKm);
      expect(r.rodKm, `seed ${r.seed} rod < vinyl`).toBeLessThan(r.vinylKm);
      expect(r.vinylKm, `seed ${r.seed} vinyl < fridge`).toBeLessThan(r.fridgeKm);
      expect(r.fridgeKm, `seed ${r.seed} fridge < detector`).toBeLessThan(r.detectorKm);
      expect(r.detectorKm, `seed ${r.seed} detector < hob`).toBeLessThan(r.hobKm);

      // Stove strictly before gas (both kit follow-up & scheduled supply); pot strictly before its guaranteed tomato seed
      expect(r.stoveKm, `seed ${r.seed} stove < kit gas`).toBeLessThan(r.gasStepKm);
      expect(r.stoveKm, `seed ${r.seed} stove < scheduled gas`).toBeLessThan(r.schedGasKm);
      expect(r.potKm, `seed ${r.seed} pot < guaranteed pot+ seed`).toBeLessThan(r.potSeedKm);
    }

    // Strict "pot before 21 km wild seeds" contract: pot must land strictly before 21.0 km (where loot.ts/cards.ts unlock wild T1 seeds)
    const potAfter21 = reports
      .filter((r) => r.potKm >= 21.0)
      .map((r) => `seed ${r.seed}: pot=${r.potKm.toFixed(2)}km (due=${r.potDueKm.toFixed(2)}km, wildSeed=${Number.isFinite(r.firstWildSeedKm) ? r.firstWildSeedKm.toFixed(2) + 'km' : 'none<31km'})`);
    expect(potAfter21, 'pot must land before 21.0 km wild seed unlock across all 10 seeds').toEqual([]);
  });

  it('respects milestone minimum distance gates on scheduled placements (cot >= 16 km, vinyl >= 28 km, fridge >= 33 km) across all 10 seeds', () => {
    const reports = auditAllSeedsKits();

    for (const r of reports) {
      expect(r.cotKm, `seed ${r.seed} scheduled cot >= 16 km`).toBeGreaterThanOrEqual(16.0);
      expect(r.vinylKm, `seed ${r.seed} scheduled vinyl >= 28 km`).toBeGreaterThanOrEqual(28.0);
    }

    // Scheduled fridge must respect FRIDGE_FROM_M_V10 = 33 km (fitToPlaces fallbackWithin must not snap backward < 33 km)
    const earlyFridges = reports
      .filter((r) => r.fridgeKm < 33.0)
      .map((r) => `seed ${r.seed}: fridge=${r.fridgeKm.toFixed(2)}km (due=${r.fridgeDueKm.toFixed(2)}km)`);
    expect(earlyFridges, 'scheduled fridge must not snap backward before 33.0 km').toEqual([]);
  });
});

// ============================================================================
// 6. Fishing, Lake Lords, Building Diversity & E2 Slope
// ============================================================================
describe('V10 Audit · 6. Fishing, Lake Lords, Building Diversity & E2 Slope (10 seeds × 0–110 km)', () => {
  it('covers all 9 freshwater tables in 0–60 km via WILD_STEP=7500 m and preserves 5-slot hinged creel contract', () => {
    expect(WILD_STEP).toBe(7_500);
    expect(WILD_FRESH_TABLES).toEqual([0, 1, 2, 3, 4, 5, 6, 8, 9]);
    expect(WILD_SEA_TABLE).toBe(7);

    const seenFresh = new Set<number>();
    for (let s = 0; s <= ARC_M; s += WILD_STEP) {
      seenFresh.add(wildWaterTable(s, 1));
    }
    expect(seenFresh.size).toBe(9);
    for (const t of WILD_FRESH_TABLES) expect(seenFresh.has(t)).toBe(true);
    expect(wildWaterTable(15_000, 3)).toBe(WILD_SEA_TABLE);

    // 5-slot creel preserves `holds` contract & 18h fish perish
    expect(FISH_FRESH_HOURS).toBe(18);
    expect(CREEL_SLOTS).toBe(5);
    expect(CREEL_DECAY).toBe(0.35);
    expect(CREEL_MAX_CARRY).toBe('medium');
    const creelDef = itemDef(CREEL);
    expect(creelDef.holds?.slots).toBe(5);
    expect(creelDef.holds?.decay).toBe(0.35);
    expect(creelDef.holds?.maxCarry).toBe('medium');
  });

  it('paces Lake Lords (0 < 26 km, <= 4 in 0–60 km with mean ~3–4, all 10 in endless), achieves >= 11 distinct buildings in 0–20 km, gates cot/fridge/giant-yards, and passes E2 4 m slope <= 0.6 m', () => {
    expect(LORD_FROM_M_V10).toBe(26_000);
    expect(COT_FROM_M_V10).toBe(16_000);
    expect(FRIDGE_FROM_M_V10).toBe(33_000);
    expect(LARGE_YARD_FROM_M_V10).toBe(68_000);
    expect(E2_MAX_DROP_4M).toBe(0.6);

    const lords60List: number[] = [];
    const buildings20List: number[] = [];
    const wreckDensityList: number[] = [];
    let cotAfterCount = 0;
    let fridgeAfterCount = 0;
    let yardsBefore68 = 0;
    let yardsAfter68 = 0;
    let e2SitesChecked = 0;
    let e2LighthousesChecked = 0;
    let e2MaxDropSeen = 0;
    let b5IndoorGarageCars = 0;

    const tp = new TerrainPoint();
    const diag4 = 4 * Math.SQRT1_2;

    for (const seed of SEEDS) {
      const { world, sites, roadWrecks } = fixtureOf(seed);
      wreckDensityList.push(roadWrecks.length / AUDIT_KM);

      // 1. Lake Lords audit (0–110 km)
      const lords = sites.filter((s) => s.lord >= 0).sort((a, b) => a.s - b.s);
      const lordsEarly = lords.filter((s) => s.s < LORD_FROM_M_V10);
      const lords60 = lords.filter((s) => s.s <= ARC_M);

      expect(lordsEarly.length, `seed ${seed} 0 Lake Lords < 26 km`).toBe(0);
      expect(lords60.length, `seed ${seed} <= 4 Lake Lords in 0–60 km`).toBeLessThanOrEqual(4);
      lords.forEach((site, idx) => {
        expect(site.lord, `seed ${seed} monotonic lord index`).toBe(idx);
        expect(['jetty', 'lighthouse']).toContain(site.kind);
        expect(site.objects.some((o) => o.kind === 'jetty')).toBe(true);
      });
      lords60List.push(lords60.length);

      // 2. Building diversity in 0–20 km (non-roadside distinct types)
      const types20 = new Set<string>();
      for (const s of sites) {
        if (s.s > 20_000 || s.kind === 'roadside') continue;
        types20.add(s.prefab ? `nd:${s.prefab}` : s.kind);
      }
      buildings20List.push(types20.size);

      // 3. cot >= 16 km, fridge >= 33 km, giant ND prefab yard expansion >= 68 km, & B5 indoor garage floorY
      for (const s of sites) {
        for (const l of s.loose) {
          if (l.item === 'nd_cot') {
            expect(s.s, `seed ${seed} ${s.id} cot >= 16 km`).toBeGreaterThanOrEqual(COT_FROM_M_V10);
            cotAfterCount++;
          }
          if (l.item === 'nd_fridge') {
            expect(s.s, `seed ${seed} ${s.id} fridge >= 33 km`).toBeGreaterThanOrEqual(FRIDGE_FROM_M_V10);
            fridgeAfterCount++;
          }
        }
        if (s.kind === 'garage') {
          for (const o of s.objects) {
            if (o.kind === 'wreck' && o.floorY !== undefined) {
              const fy = indoorFloorY(s, o.x, o.z);
              expect(fy, `seed ${seed} ${s.id} B5 indoor garage floorY`).not.toBeNull();
              expect(o.floorY, `seed ${seed} ${s.id} B5 indoor car stands on floor`).toBeCloseTo(fy!, 4);
              b5IndoorGarageCars++;
            }
          }
        }
        if (s.prefab && s.id.endsWith('p')) {
          const card = prefabCard(s.prefab);
          if (card && (card.yard ?? 0) > 0) {
            const baseYard = card.yard!;
            const expandedYard = Math.max(baseYard + 4, Math.ceil(VEHICLE_CLEAR_LARGE * 2 + 2));
            const baseHalfL = card.w / 2 + card.margin + baseYard / 2;
            const expandedHalfL = card.w / 2 + card.margin + expandedYard / 2;
            if (s.slot * SITE_SLOT < LARGE_YARD_FROM_M_V10) {
              expect(s.halfL, `seed ${seed} ${s.id} (${s.prefab}) normal yard < 68 km`).toBeCloseTo(baseHalfL, 4);
              yardsBefore68++;
            } else {
              expect(s.halfL, `seed ${seed} ${s.id} (${s.prefab}) giant yard >= 68 km`).toBeCloseTo(expandedHalfL, 4);
              yardsAfter68++;
            }
          }
        }
      }

      // 4. E2 8-ray 4 m slope check on hunter stands, lighthouse towers, and post-slot-0 roadside wrecks
      const checkE2 = (x: number, z: number, s: Site, label: string): void => {
        world.shape(x, z, tp);
        const h0 = tp.h;
        const offs: readonly (readonly [number, number])[] = [
          [s.e2x * 4, s.e2z * 4],
          [-s.e2x * 4, -s.e2z * 4],
          [s.e1x * 4, s.e1z * 4],
          [-s.e1x * 4, -s.e1z * 4],
          [(s.e1x + s.e2x) * diag4, (s.e1z + s.e2z) * diag4],
          [(s.e1x - s.e2x) * diag4, (s.e1z - s.e2z) * diag4],
          [(-s.e1x + s.e2x) * diag4, (-s.e1z + s.e2z) * diag4],
          [(-s.e1x - s.e2x) * diag4, (-s.e1z - s.e2z) * diag4],
        ];
        for (const [dx, dz] of offs) {
          world.shape(x + dx, z + dz, tp);
          const drop = Math.abs(tp.h - h0);
          if (drop > e2MaxDropSeen) e2MaxDropSeen = drop;
          expect(drop, label).toBeLessThanOrEqual(E2_MAX_DROP_4M + 1e-6);
        }
        e2SitesChecked++;
      };
      for (const s of sites) {
        if (s.kind === 'hide') {
          const stand = s.objects.find((o) => o.kind === 'stand');
          if (stand) checkE2(stand.x, stand.z, s, `seed ${seed} stand ${s.id} E2 4 m drop`);
        } else if (s.kind === 'lighthouse') {
          const tower = s.objects.find((o) => o.kind === 'lighthouse');
          if (tower) {
            checkE2(tower.x, tower.z, s, `seed ${seed} lighthouse ${s.id} E2 4 m drop`);
            e2LighthousesChecked++;
          }
        } else if (s.kind === 'roadside' && s.s >= SITE_SLOT && s.objects.some((o) => o.kind === 'wreck')) {
          const wObj = s.objects.find((o) => o.kind === 'wreck')!;
          checkE2(wObj.x, wObj.z, s, `seed ${seed} roadside wreck ${s.id} E2 4 m drop`);
        }
      }

      const row = rowOf(seed);
      row.lords60 = lords60.length;
      row.lords110 = lords.length;
      row.buildings20 = types20.size;
    }

    const meanLords60 = lords60List.reduce((a, b) => a + b, 0) / lords60List.length;
    const meanBuildings20 = buildings20List.reduce((a, b) => a + b, 0) / buildings20List.length;
    const meanWreckDensity = wreckDensityList.reduce((a, b) => a + b, 0) / wreckDensityList.length;

    expect(meanLords60, '10-seed mean Lake Lords in 0–60 km').toBeGreaterThanOrEqual(3.0);
    expect(meanLords60, '10-seed mean Lake Lords in 0–60 km').toBeLessThanOrEqual(4.0);
    expect(meanBuildings20, '10-seed mean distinct building types in 0–20 km').toBeGreaterThanOrEqual(11);
    expect(meanWreckDensity, '10-seed mean roadside wreck density ~0.55/km').toBeGreaterThanOrEqual(0.45);
    expect(meanWreckDensity, '10-seed mean roadside wreck density ~0.55/km').toBeLessThanOrEqual(0.65);
    expect(cotAfterCount, 'cots spawn after 16 km').toBeGreaterThan(0);
    expect(fridgeAfterCount, 'fridges spawn after 33 km').toBeGreaterThan(0);
    expect(b5IndoorGarageCars, 'B5 indoor garage cars verified on floor').toBeGreaterThan(10);
    expect(yardsBefore68, 'normal ND yards audited < 68 km').toBeGreaterThan(10);
    expect(yardsAfter68, 'expanded giant ND yards audited >= 68 km').toBeGreaterThan(10);
    expect(e2LighthousesChecked, 'E2 lighthouse towers checked').toBeGreaterThan(20);
    expect(e2SitesChecked, 'E2 checked sites').toBeGreaterThan(100);
    expect(e2MaxDropSeen).toBeLessThanOrEqual(E2_MAX_DROP_4M + 1e-6);
    console.info(
      `[V10 Sites] meanLords60=${meanLords60.toFixed(2)} meanBldg20=${meanBuildings20.toFixed(2)} wrecks/km=${meanWreckDensity.toFixed(2)} cots=${cotAfterCount} fridges=${fridgeAfterCount} b5Cars=${b5IndoorGarageCars} yards(<68k/68k+)=${yardsBefore68}/${yardsAfter68} e2Checked=${e2SitesChecked}(lh=${e2LighthousesChecked}) e2MaxDrop=${e2MaxDropSeen.toFixed(3)}m`,
    );

    // Endless Lake Lords: verify ALL 10 seeds spawn all 10 lords (0..9) in endless mode (<= 180 km)
    for (const seed of SEEDS) {
      const world = fixtureOf(seed).world;
      const extSites: Site[] = [];
      world.sites.between(0, 180_000, extSites);
      const allLords = extSites.filter((s) => s.lord >= 0).sort((a, b) => a.s - b.s);
      expect(allLords.length, `seed ${seed} all 10 Lake Lords in endless (<= 180 km)`).toBe(LORD_WATERS);
      expect(allLords.map((x) => x.lord)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    }
  });
});

// ============================================================================
// 7. 6-Dim Wear, 3× Vitals, Cooking/Gardening/XP, Zero Softlock & Frozen Invariants
// ============================================================================
describe('V10 Audit · 7. 6-Dim Wear, 3× Vitals, Cooking/Gardening/XP, Zero Softlock & Frozen Invariants', () => {
  const ENV_MILD: ModEnv = { ambientC: 18, dark: false, rain: 0, sun: 1 };

  function makeRig(build: Build): { sys: ModSystems; sim: VehicleSim; ground: FlatGround } {
    const sys = new ModSystems(build);
    const sim = new VehicleSim(sys.derived.spec as VehicleSpec);
    sim.reset(0, 0, 0, 0);
    sys.bind(sim);
    return { sys, sim, ground: new FlatGround() };
  }

  function stepRig(r: ReturnType<typeof makeRig>, seconds: number, input: Partial<VehicleInput> = {}, env: ModEnv = ENV_MILD): void {
    const inp: VehicleInput = { steer: 0, throttle: 0, brake: 0, handbrake: 0, ...input };
    const steps = Math.round(seconds * 120);
    for (let i = 0; i < steps; i++) {
      r.sim.substep(inp, r.ground);
      if (i % 4 === 3) r.sys.update(4 / 120, env);
    }
  }

  function startRig(r: ReturnType<typeof makeRig>, env: ModEnv = ENV_MILD): void {
    r.sys.crank(true);
    stepRig(r, 1.5, {}, env);
    r.sys.crank(false);
  }

  it('verifies sedan 8 L range (~19–22 km), starter kit scarcity, tyres 38/48/55 km, B6 oil %, B7 battery ceiling + nd_bat_repair, B8 coolant vs water + non-repairable radiator, and B9 no-lever forward auto-shift', () => {
    // 0 km garage baselines
    expect(FUEL_BURN_SCALE).toBe(2);
    expect(START_GARAGE_FUEL).toBe(CANONICAL_FUEL);
    expect(START_GARAGE_PETROL_L).toBe(8);
    expect(START_GARAGE_WATER_L).toBe(0.6);
    expect(START_GARAGE_OIL_L).toBe(1.5);
    expect(START_TYRE_TREAD_MIN).toBe(0.6);
    expect(START_TYRE_TREAD_MAX).toBe(0.75);
    const sp = startParts(true);
    const wheelParts = sp.filter((p) => p.inst.sub.tire);
    expect(wheelParts.length).toBe(4);
    for (const wp of wheelParts) {
      expect(wp.inst.sub.tire!.tread).toBeGreaterThanOrEqual(0.6);
      expect(wp.inst.sub.tire!.tread).toBeLessThanOrEqual(0.75);
    }

    // Tyres 38 / 48 / 55 km
    expect(TYRE_LIFE_KM).toEqual({ road: 38, offroad: 48, truck: 55 });
    expect(partDef('tire_road').tire!.life).toBe(38);
    expect(partDef('tire_offroad').tire!.life).toBe(48);
    expect(partDef('tire_truck').tire!.life).toBe(55);

    // Sedan 8 L cruise range (~19–22 km at steady highway cruise)
    const cruise = makeRig(decodeBuild('stock:sedan', { fuel: 1 }));
    cruise.sys.build.parts.engine.cond = 1;
    startRig(cruise);
    cruise.sim.setParkBrake(false);
    cruise.sim.shift('D');
    // Accelerate to cruise (~65 km/h) then measure steady-state consumption over 90 s
    stepRig(cruise, 12, { throttle: 0.55 });
    const odo0 = cruise.sim.odometer;
    const fuel0 = cruise.sim.fuelUsedL;
    for (let sec = 0; sec < 90; sec++) {
      const kmh = cruise.sim.speed * 3.6;
      const thr = kmh < 68 ? 0.35 : kmh > 72 ? 0.12 : 0.24;
      stepRig(cruise, 1, { throttle: thr });
    }
    const kmDriven = (cruise.sim.odometer - odo0) / 1000;
    const fuelBurned = cruise.sim.fuelUsedL - fuel0;
    const rangeOn8L = (kmDriven / fuelBurned) * START_GARAGE_PETROL_L;
    console.info(`[V10 Sedan Cruise] kmDriven=${kmDriven.toFixed(2)} fuelBurned=${fuelBurned.toFixed(3)}L -> 8L range=${rangeOn8L.toFixed(1)} km`);
    expect(kmDriven).toBeGreaterThan(1.2);
    expect(rangeOn8L, `sedan 8 L range (${rangeOn8L.toFixed(1)} km)`).toBeGreaterThanOrEqual(17);
    expect(rangeOn8L, `sedan 8 L range (${rangeOn8L.toFixed(1)} km)`).toBeLessThanOrEqual(25);

    // B6: Sump-percentage oil burn (1.1%/min new -> 2.5%/min worn, 0.5× idle)
    expect(OIL_BURN_NEW_MIN).toBe(0.011);
    expect(OIL_BURN_WORN_MIN).toBe(0.025);
    const oilNew = makeRig(decodeBuild('stock:sedan', { fuel: 1 }));
    oilNew.sys.build.parts.engine.cond = 1;
    startRig(oilNew);
    const sumpL = partDef(oilNew.sys.build.parts.engine.part).engine!.oilL;
    const oNew0 = oilNew.sys.build.parts.engine.fluids.oilL!;
    stepRig(oilNew, 120);
    const newPctMin = ((oNew0 - oilNew.sys.build.parts.engine.fluids.oilL!) / sumpL) / 2;

    const oilWorn = makeRig(decodeBuild('stock:sedan', { fuel: 1 }));
    oilWorn.sys.build.parts.engine.cond = 0.05;
    startRig(oilWorn);
    const oWorn0 = oilWorn.sys.build.parts.engine.fluids.oilL!;
    stepRig(oilWorn, 120);
    const wornPctMin = ((oWorn0 - oilWorn.sys.build.parts.engine.fluids.oilL!) / sumpL) / 2;

    // At idle (~0.5× load): new ~0.55%/min, worn ~1.22%/min -> worn burns > 2× new
    expect(newPctMin).toBeGreaterThan(0.004);
    expect(newPctMin).toBeLessThan(0.009);
    expect(wornPctMin).toBeGreaterThan(newPctMin * 1.9);

    // B7: Battery permanent ceiling `max(0.10, cond)` + `nd_bat_repair` (+50% cond)
    expect(BATTERY_MIN_CAP_SHARE).toBe(0.10);
    expect(batteryCapShare(0.45)).toBeCloseTo(0.45, 6);
    expect(batteryCapShare(0.02)).toBeCloseTo(0.10, 6);
    expect(CRANK_CHARGE_DRAW).toBe(0.06);
    expect(CRANK_COND_WEAR).toBe(0.005);
    expect(BAT_REPAIR_COND).toBe(0.5);

    const bat = newInstance('bat_std', { cond: 0.35, charge: 0.2, dirt: 0.7, rust: 0.5 });
    expect(mendPart(bat, 'battery', 0.65)).toBe(true); // charger caps at cond=0.35, never raises cond
    expect(bat.cond).toBeCloseTo(0.35, 6);
    expect(bat.fluids.charge).toBeCloseTo(0.35, 6);
    expect(applyBatteryRepairKit(bat)).toBe(true); // nd_bat_repair raises permanent cond +50%
    expect(bat.cond).toBeCloseTo(0.85, 6);
    expect(bat.dirt).toBe(0);
    expect(bat.rust).toBe(0);
    expect(itemDef(ND_BAT_REPAIR).id).toBe('nd_bat_repair');

    // B8: Coolant (1.4%/min, 0.12/h age) vs Water (3.2%/min, 0.35/h age, hot ×1.8) + Non-repairable radiator
    expect(COOLANT_BURN_MIN).toBe(0.014);
    expect(WATER_BURN_MIN).toBe(0.032);
    expect(HOT_COOLANT_MAX_MUL).toBe(1.8);
    expect(RAD_AGE_WATER_H).toBe(0.35);
    expect(RAD_AGE_COOLANT_H).toBe(0.12);
    expect(RAD_LEAK_COND).toBe(0.35);
    expect(NON_REPAIRABLE_CATS.has('radiator')).toBe(true);
    expect(isRepairablePart('rad_std')).toBe(false);
    expect(isRepairablePart('rad_big')).toBe(false);
    const radInst = newInstance('rad_std', { cond: 0.4 });
    expect(mendPart(radInst, 'engine', 0.5)).toBe(false);

    const hotEnv: ModEnv = { ambientC: 40, dark: false, rain: 0, sun: 1 };
    const wRig = makeRig(decodeBuild('stock:sedan', { fuel: 1 }));
    wRig.sys.build.parts.radiator.fluids.coolantMix = 0;
    wRig.sys.build.parts.radiator.cond = 1;
    startRig(wRig, hotEnv);
    const wRad0 = wRig.sys.build.parts.radiator.fluids.coolantL!;
    stepRig(wRig, 180, {}, hotEnv);
    const wLoss = wRad0 - wRig.sys.build.parts.radiator.fluids.coolantL!;
    const wAge = 1 - wRig.sys.build.parts.radiator.cond;

    const cRig = makeRig(decodeBuild('stock:sedan', { fuel: 1 }));
    cRig.sys.build.parts.radiator.fluids.coolantMix = 1;
    cRig.sys.build.parts.radiator.cond = 1;
    startRig(cRig, hotEnv);
    const cRad0 = cRig.sys.build.parts.radiator.fluids.coolantL!;
    stepRig(cRig, 180, {}, hotEnv);
    const cLoss = cRad0 - cRig.sys.build.parts.radiator.fluids.coolantL!;
    const cAge = 1 - cRig.sys.build.parts.radiator.cond;

    expect(wLoss / cLoss).toBeGreaterThan(2.0);
    expect(wAge / cAge).toBeCloseTo(RAD_AGE_WATER_H / RAD_AGE_COOLANT_H, 1);

    // B9: Missing gear lever -> enforceGearbox auto-engages D & forward auto-shifts (1 -> 2+); R/P blocked with diagnostic
    const bNoLever = stockBuild('sedan', { fuel: 1, without: ['gearLever'] });
    const nlRig = makeRig(bNoLever);
    startRig(nlRig);
    nlRig.sim.setParkBrake(false);
    expect(nlRig.sys.missingGearLever).toBe(true);
    expect(nlRig.sim.selector).toBe('D');
    expect(nlRig.sim.autoReverse).toBe(false);
    stepRig(nlRig, 8, { throttle: 0.7 });
    expect(nlRig.sim.speed * 3.6, 'no-lever car accelerates forward').toBeGreaterThan(25);
    expect(nlRig.sim.gear, 'no-lever forward auto-shifts beyond 1st gear').toBeGreaterThanOrEqual(2);
    expect(nlRig.sys.stepLever(1)).toBe(false); // R/P blocked without lever
    expect(nlRig.sys.diagHint?.kind).toBe('no_gearlever');

    // 6th wear dim: Live engine wear (0.0055/km + 0.06/h), <15% low-oil 4× + starvation wear, and cond=0 limp mode (<= 26 km/h)
    expect(ENGINE_WEAR_KM).toBe(0.0055);
    expect(ENGINE_WEAR_H).toBe(0.06);
    expect(OIL_LOW_WEAR_MUL).toBe(4);
    expect(LIMP_KMH).toBe(26);

    const engNorm = makeRig(decodeBuild('stock:sedan', { fuel: 1 }));
    engNorm.sys.build.parts.engine.cond = 0.8;
    engNorm.sys.startNow();
    engNorm.sim.setParkBrake(false);
    engNorm.sim.shift('D');
    stepRig(engNorm, 30, { throttle: 0.45 });
    const normWear = 0.8 - engNorm.sys.build.parts.engine.cond;
    const expectedNormWear = (engNorm.sim.odometer / 1000) * ENGINE_WEAR_KM + (30 / 3600) * ENGINE_WEAR_H;
    expect(normWear, 'live engine wear matches 0.0055/km + 0.06/h').toBeCloseTo(expectedNormWear, 3);

    const engStarved = makeRig(decodeBuild('stock:sedan', { fuel: 1 }));
    engStarved.sys.build.parts.engine.cond = 0.8;
    engStarved.sys.startNow();
    engStarved.sys.build.parts.engine.fluids.oilL = 0.35; // 10% sump (<15% threshold)
    engStarved.sim.setParkBrake(false);
    engStarved.sim.shift('D');
    stepRig(engStarved, 30, { throttle: 0.45 });
    const starvedWear = 0.8 - engStarved.sys.build.parts.engine.cond;
    expect(starvedWear, 'low-oil (<15%) engine wears sharply faster').toBeGreaterThan(normWear * 4);

    const engLimp = makeRig(decodeBuild('stock:sedan', { fuel: 1 }));
    engLimp.sys.build.parts.engine.cond = 0;
    engLimp.sys.startNow();
    engLimp.sim.setParkBrake(false);
    engLimp.sim.shift('D');
    stepRig(engLimp, 20, { throttle: 1.0 });
    expect(engLimp.sim.speed * 3.6, 'cond=0 limp mode still crawls').toBeGreaterThan(15);
    expect(engLimp.sim.speed * 3.6, 'cond=0 limp mode capped <= LIMP_KMH').toBeLessThanOrEqual(LIMP_KMH + 0.5);

    // Live B7 battery cranking draw/wear, alternator permanent-ceiling cap, and sub-zero overnight wear
    expect(BAT_COLD_NIGHT_WEAR).toBe(0.015);
    expect(BAT_COLD_NIGHT_S).toBe(720);
    const liveBat = makeRig(decodeBuild('stock:sedan', { fuel: 1 }));
    liveBat.sys.build.parts.battery.cond = 0.45;
    liveBat.sys.build.parts.battery.fluids.charge = 0.4;
    startRig(liveBat);
    expect(0.45 - liveBat.sys.build.parts.battery.cond, 'live crank degrades battery cond ~0.5%').toBeGreaterThanOrEqual(CRANK_COND_WEAR * 0.8);
    expect(0.4 - liveBat.sys.build.parts.battery.fluids.charge!, 'live crank draws ~6% charge').toBeGreaterThanOrEqual(CRANK_CHARGE_DRAW * 0.8);
    stepRig(liveBat, 300); // 5 min daytime recharge cannot exceed permanent cond ceiling
    expect(liveBat.sys.build.parts.battery.fluids.charge!).toBeLessThanOrEqual(batteryCapShare(liveBat.sys.build.parts.battery.cond) + 1e-6);

    const coldBat = makeRig(decodeBuild('stock:sedan', { fuel: 1 }));
    coldBat.sys.build.parts.battery.cond = 0.8;
    const coldEnv: ModEnv = { ambientC: -15, dark: true, rain: 0, sun: 0 };
    for (let i = 0; i < BAT_COLD_NIGHT_S; i++) coldBat.sys.update(1, coldEnv);
    expect(0.8 - coldBat.sys.build.parts.battery.cond, 'sub-zero overnight battery cond wear').toBeGreaterThanOrEqual(BAT_COLD_NIGHT_WEAR);
  });

  it('verifies 3× vitals (25.3 / 19.3 min), D3 raw 30% + sick1, cooked 45–95 > cans 16–34, crops 480/660/840 s, 3× XP compression, and frozen invariants', () => {
    // 3× Hunger & Thirst (~25.3 min food / ~19.3 min water)
    const foodMinutes = 100 / VITALS.foodDrain / 60;
    const waterMinutes = 100 / VITALS.waterDrain / 60;
    expect(foodMinutes).toBeCloseTo(25.33, 1);
    expect(waterMinutes).toBeCloseTo(19.33, 1);

    const v = newVitals();
    for (let i = 0; i < 600; i++) {
      stepVitals(v, { dt: 1, sprinting: false, jumped: false, ambientC: 20, warmth: 0, rain: false });
    }
    expect(100 - v.food).toBeCloseTo(VITALS.foodDrain * 600, 1);
    expect(100 - v.water).toBeCloseTo(VITALS.waterDrain * 600, 1);

    // D3 raw-food 30% + sick1 (180 s, 2× thirst, 0.5× stamina regen, preserves sick2, exempts whitelist)
    expect(RAW_FOOD_RATIO).toBe(0.3);
    expect(SICK1_S).toBe(180);
    expect(SICK_THIRST_MULT).toBe(2);
    expect(SICK_STAMINA_K).toBe(0.5);
    expect(rawUnsafeFood(20)).toBe(6);
    expect(rawUnsafeEffect(undefined)).toBe('sick1');
    expect(rawUnsafeEffect('sick2')).toBe('sick2');
    expect(isRawUnsafe('ing_beef')).toBe(true);
    expect(isRawUnsafe('ing_apple')).toBe(true);
    expect(isRawUnsafe('fish_carp')).toBe(true);
    expect(isRawUnsafe('nd_mushroom')).toBe(true);
    for (const ex of RAW_EXEMPT_IDS) expect(isRawUnsafe(ex), `exempt ${ex}`).toBe(false);

    const sickV = newVitals();
    eat(sickV, rawUnsafeFood(20), 0, rawUnsafeEffect(undefined));
    expect(hasEffect(sickV, 'sick1')).toBe(true);
    expect(sickV.effects.sick1).toBe(SICK1_S);
    const w0 = sickV.water;
    sickV.stamina = 20;
    sickV.rest = 10;
    stepVitals(sickV, { dt: 10, sprinting: false, jumped: false, ambientC: 20, warmth: 0, rain: false });
    expect(w0 - sickV.water).toBeCloseTo(VITALS.waterDrain * 2 * 10, 1);
    expect(sickV.stamina - 20).toBeCloseTo(VITALS.staminaBack * 0.5 * 10, 1);

    // Canned/packaged foods strictly 16–34 vs cooked meals strictly 45–95 (+ buffs 90–180 s)
    const cannedIds = [
      'nd_chocolate_1',
      'food_chips',
      'food_biscuits',
      'nd_tomato_soup',
      'nd_cereal',
      'nd_peanut_butter',
      'nd_baked_beans',
      'nd_tuna',
      'food_fish_can',
    ];
    for (const id of cannedIds) {
      const f = itemDef(id).eat?.food ?? 0;
      expect(f, `can ${id} food in [16, 34]`).toBeGreaterThanOrEqual(16);
      expect(f, `can ${id} food in [16, 34]`).toBeLessThanOrEqual(34);
    }

    const cookedSamples = [
      cook({ way: 'fry', items: ['egg'], done: 1, stirred: true }),
      cook({ way: 'fry', items: ['beef', 'butter', 'garlic'], done: 1, stirred: true }),
      cook({ way: 'boil', items: ['beef', 'potato', 'tomato', 'onion'], done: 1, stirred: true, waterL: 0.25 }),
      cook({ way: 'boil', items: ['lobster', 'butter', 'garlic', 'chili', 'lemon'], done: 1, stirred: true, waterL: 0.25 }),
    ];
    for (const meal of cookedSamples) {
      expect(meal.fail).toBeNull();
      expect(meal.food, `cooked ${meal.zh} food >= 45`).toBeGreaterThanOrEqual(45);
      expect(meal.food, `cooked ${meal.zh} food <= 95`).toBeLessThanOrEqual(95);
      expect(meal.buffs.length).toBeGreaterThan(0);
      for (const b of meal.buffs) {
        expect(b.sec, `cooked ${meal.zh} buff sec`).toBeGreaterThanOrEqual(90);
        expect(b.sec, `cooked ${meal.zh} buff sec`).toBeLessThanOrEqual(180);
      }
    }

    // Crops 480 / 660 / 840 s & POT.lastsS = 800 s
    expect(POT.lastsS).toBe(800);
    const speeds = new Set(CROP_IDS.map((id) => growSOf(id)));
    expect([...speeds].sort((a, b) => a - b)).toEqual([480, 660, 840]);
    expect(growSOf('tomato')).toBe(480);
    expect(growSOf('chili')).toBe(660);
    expect(growSOf('watermelon')).toBe(840);
    const pot = newItem(ND_POT);
    expect(sow(pot, 'tomato')).toBe(true);
    expect(waterPot(pot, 1)).toBeCloseTo(1, 6);
    expect(potStep(pot, 480, 1)).toBe(true);
    expect(stageOf(pot)).toBe(4);

    // D1/D2 forage scarcity & WYSIWYG no-regrow rules
    expect(FRUIT_BEAR_SHARE).toBe(0.35);
    expect(GROUND_FORAGE_SHARE).toBe(0.4);
    const berryKind = forageKind('wild_berry');
    const flyAgaric = forageKind('fly_agaric');
    expect(regrown(berryKind, 1, 9999)).toBe(false);
    expect(flyAgaric.item.eat?.effect, 'fly_agaric preserves sick2 (never downgraded to sick1)').toBe('sick2');
    expect(berryKind.item.eat?.effect, 'wild_berry raw-unsafe triggers sick1').toBe('sick1');
    const prOut = { n: 0, q: 0, xp: 0 };
    pickResult(berryKind, 7, 12345, 1, 0.2, { ...NO_BONUS, double: true, level: 15 }, prOut, 0);
    expect(prOut.n, 'D1 strict 1 fruit per pick even with forage_double').toBe(1);
    expect(FORAGE_KINDS.length).toBeGreaterThanOrEqual(40);

    // 3× XP compression
    expect(SKILL_XP_COMPRESS).toBe(3);
    expect(xpForLevel(1)).toBe(0);
    expect(xpForLevel(5)).toBe(33);
    expect(xpForLevel(20)).toBe(1951);
    for (let lv = 2; lv <= 20; lv++) {
      expect(xpForLevel(lv)).toBeGreaterThan(xpForLevel(lv - 1));
    }

    // Lookahead climate window compressed to 3.5 km
    expect(CLIMATE_AHEAD_M).toBe(3_500);
    expect(climateAheadMFor(10)).toBe(3_500);

    // Frozen invariants
    expect(DIFFICULTY.standard.deathCapLoss).toBe(20);
    expect(DURABILITY_SPECS.nd_fridge.maxUnits).toBe(14_400);
    expect(DURABILITY_SPECS.nd_fridge.mode).toBe('shutdown');
    expect(DURABILITY_SPECS.nd_coffee_machine.maxUnits).toBe(18);
    expect(DURABILITY_SPECS.nd_coffee_machine.mode).toBe('shutdown');
    expect(DURABILITY_SPECS.kit_hob.maxUnits).toBe(5_400);
    expect(DURABILITY_SPECS.kit_hob.mode).toBe('shutdown');
  });

  it('verifies 8-dim needs director with backtrack-safe 12 km rescue cooldown and 0 softlocks across all 10 seeds (0–110 km)', () => {
    // Director contract
    expect(NEEDS).toEqual(['food', 'water', 'petrol', 'oil', 'coolant', 'tyres', 'meds', 'engines']);
    expect(DIFFICULTY.standard.needsLo).toBe(0.45);
    expect(DIFFICULTY.standard.needsHi).toBe(1.45);
    expect(DIFFICULTY.standard.rescueCooldownKm).toBe(12);
    expect(RESCUE_MAX_KM).toBe(Infinity);

    const lowFactors = supplyFactors(
      { food: 0, water: 0, petrol: 0, oil: 0, coolant: 0, tyres: 0, meds: 0, engines: 0 },
      { lo: DIFFICULTY.standard.needsLo, hi: DIFFICULTY.standard.needsHi },
    );
    const highFactors = supplyFactors(
      { food: 500, water: 500, petrol: 100, oil: 20, coolant: 20, tyres: 12, meds: 10, engines: 5 },
      { lo: DIFFICULTY.standard.needsLo, hi: DIFFICULTY.standard.needsHi },
    );
    for (const dim of NEEDS) {
      expect(lowFactors[dim]).toBeCloseTo(1.45, 6);
      expect(highFactors[dim]).toBeCloseTo(0.45, 6);
    }

    // Backtrack-safe 12 km cooldown & endless (> 50 km) operation
    const st: RescueState = {};
    const crit = { tankFrac: 0.08, cansL: 0, food: 5, water: 6, oilFrac: 0.05, oilCansL: 0 };
    const r1 = rescueFinds(st, 25_000, crit, { v10: true, cooldownKm: 12 });
    expect(r1.map((x) => x.entry).sort()).toEqual(['need:food', 'need:fuel', 'need:oil', 'need:water']);
    expect(r1.find((x) => x.entry === 'need:fuel')!.thing).toMatchObject({ tool: 'jerrycan', fuel: 'petrol', litres: 4 });
    expect(r1.find((x) => x.entry === 'need:water')!.thing).toMatchObject({ item: 'drink_water', litres: 0.5 });
    expect(r1.find((x) => x.entry === 'need:oil')!.thing).toMatchObject({ tool: 'oilcan', litres: 1 });

    // Backtracking to s = 10 km (< 25 km) MUST NOT bypass cooldown or allow farming
    expect(rescueFinds(st, 10_000, crit, { v10: true, cooldownKm: 12 })).toEqual([]);
    // Forward < 12 km (s = 36.9 km) still cools down
    expect(rescueFinds(st, 36_900, crit, { v10: true, cooldownKm: 12 })).toEqual([]);
    // Forward >= 12 km (s = 37.0 km) expires stale latches and rescues again
    const r2 = rescueFinds(st, 37_000, crit, { v10: true, cooldownKm: 12 });
    expect(r2.length).toBe(4);
    // Endless (> 50 km, e.g. 90 km): rescue remains active (no 50 km cutoff)
    const r3 = rescueFinds(st, 90_000, crit, { v10: true, cooldownKm: 12 });
    expect(r3.length).toBe(4);

    // Full 10-seed 0–110 km authentic survival & zero-softlock simulation (ZERO synthetic food/water handouts)
    const rules = lootRules(10);
    const keep = PLACES_KEEP;
    // Compact pacing: 60 km ≈ 180 min play (60 min driving + 120 min stops => 3 min play / km, 1 min drive / km)
    // Food: 3 min * (100 / 25.33 min) ≈ 11.84/km; Water: 3 min * (100 / 19.33 min) ≈ 15.52/km
    // Petrol: 2× burn => ~0.40 L/km; Oil: ~1.5%/min of 3.5 L => 0.0525 L/km; Coolant: ~1.4%/min of 5 L => 0.07 L/km
    const FOOD_PER_KM = 11.84;
    const WATER_PER_KM = 15.52;
    const PETROL_PER_KM = 0.4;
    const OIL_PER_KM = 0.0525;
    const COOLANT_PER_KM = 0.07;
    const TANK_CAP = 32;

    const runSurvival = (seed: number, scavengeRate: number) => {
      const { world, sites, finds } = fixtureOf(seed);
      const regions = regionsAlong(world.spine.plan, AUDIT_M + 20_000);
      const planner = new SitePlanner(finds);
      const held = heldBackUntil(finds, true);
      const kits: KitsState = {};
      const rescue: RescueState = {};
      const ahead: PlacesAhead = (from, to) => planPlaces(world, from, to).filter((p) => p.boxes > 0);
      const laidAt = new Map<string, number>();

      // Realistic v10 0 km start: 8 L petrol, 0.6 L water (60 pts), 3.5 L sump + 1.5 L oilcan, 5 L radiator, full vitals, 1 tin spare
      const me = {
        food: 100,
        water: 100,
        ready: 32,
        raw: 0,
        drink: 60,
        tank: START_GARAGE_PETROL_L,
        cansL: 0,
        oil: 3.5 + START_GARAGE_OIL_L,
        coolant: 5,
        tyres: 1,
        meds: 1,
        engines: 1,
        at: 0,
      };
      let softFood = 0;
      let softWater = 0;
      let softFuel = 0;
      let softOil = 0;
      let softCoolant = 0;
      let rescues = 0;

      const cooks = (): boolean => (kits.cooking?.got ?? 0) >= 3;
      const takeFound = (f: Found): void => {
        const key = foundKey(f);
        const added = kitPicked(kits, key, me.at, seed, ahead, 10);
        if (added.length) planner.add(added);
        if ('tool' in f) {
          if (f.tool.kind === 'jerrycan' && !f.tool.water) me.cansL = Math.min(20, me.cansL + (f.tool.litres ?? 0));
          else if (f.tool.kind === 'bottle' && f.tool.coolant) me.coolant += f.tool.litres ?? 0;
          else if (f.tool.kind === 'bottle') me.drink += (f.tool.litres ?? 0) * 100;
          else if (f.tool.kind === 'oilcan') me.oil += f.tool.litres ?? 0;
          return;
        }
        if ('item' in f) {
          const d = itemDef(f.item);
          const n = f.n ?? 1;
          if (f.item === 'nd_tire_kit') me.tyres += n;
          if (f.item === 'nd_engine_kit') me.engines += n;
          if (d.cat === 'med') me.meds += n;
          if (d.tags?.includes('ingredient')) me.raw += Math.max(12, d.eat?.food ?? 12) * 2.1 * n;
          else if (d.eat && d.eat.food > 0 && !d.eat.effect) me.ready += d.eat.food * n;
          if (d.eat?.water && d.eat.water > 0) me.drink += d.eat.water * n;
          if (d.drink && !d.drink.empty) {
            const l = f.litres ?? d.drink.litres;
            const ds = drinkStock(d.drink.liquid, l * n);
            me.drink += ds.water;
            if (ds.food > 0 && !d.tags?.includes('ingredient')) me.ready += ds.food;
          }
        }
      };

      for (let si = 0; si < sites.length; si++) {
        const site = sites[si];
        // Drive from me.at -> site.s in 250 m steps with authentic 6-dim consumption (no synthetic handouts)
        while (me.at < site.s) {
          const stepM = Math.min(250, site.s - me.at);
          const dkm = stepM / 1000;
          me.at += stepM;
          me.food -= FOOD_PER_KM * dkm;
          me.water -= WATER_PER_KM * dkm;
          me.tank -= PETROL_PER_KM * dkm;
          me.oil -= OIL_PER_KM * dkm;
          me.coolant -= COOLANT_PER_KM * dkm;

          if (me.tank < 5 && me.cansL > 0) {
            const pourL = Math.min(me.cansL, TANK_CAP - me.tank);
            me.tank += pourL;
            me.cansL -= pourL;
          }
          if (me.food < 55) {
            if (cooks() && me.raw > 0) {
              const e = Math.min(me.raw, 100 - me.food);
              me.food += e;
              me.raw -= e;
            }
            if (me.food < 55 && me.ready > 0) {
              const e = Math.min(me.ready, 100 - me.food);
              me.food += e;
              me.ready -= e;
            }
          }
          if (me.water < 55 && me.drink > 0) {
            const w = Math.min(me.drink, 100 - me.water);
            me.water += w;
            me.drink -= w;
          }
          if (me.food <= 0) {
            softFood++;
            me.food = 1;
          }
          if (me.water <= 0) {
            softWater++;
            me.water = 1;
          }
          if (me.tank <= 0 && me.cansL <= 0) {
            softFuel++;
            me.tank = 0.5;
          }
          if (me.oil <= 0) {
            softOil++;
            me.oil = 0.2;
          }
          if (me.coolant <= 0) {
            softCoolant++;
            me.coolant = 0.2;
          }
        }

        // Trigger rescue director if critically low
        const rf = rescueFinds(
          rescue,
          site.s,
          {
            tankFrac: me.tank / TANK_CAP,
            cansL: me.cansL,
            food: me.ready + (cooks() ? me.raw : 0),
            water: me.drink,
            oilFrac: Math.min(1, me.oil / 3.5),
            oilCansL: Math.max(0, me.oil - 3.5),
          },
          { v10: true, cooldownKm: DIFFICULTY.standard.rescueCooldownKm },
        );
        if (rf.length) {
          rescues += rf.length;
          planner.add(rf);
        }

        const passed = kitsPassed(kits, site.s, seed, (kid, step) => laidAt.get(`${kid}:${step}`), ahead, 10);
        if (passed.length) planner.add(passed);

        const stocks: Stocks = {
          food: me.ready + (cooks() ? me.raw : 0),
          water: me.drink,
          petrol: me.tank + me.cansL,
          oil: me.oil,
          coolant: me.coolant,
          tyres: me.tyres,
          meds: me.meds,
          engines: me.engines,
        };
        const factors = supplyFactors(stocks, { lo: DIFFICULTY.standard.needsLo, hi: DIFFICULTY.standard.needsHi });

        const boxes = planBoxes(site);
        planner.take([{ id: site.id, s: site.s, kind: site.sort, boxes: boxes.length, ground: !boxes.length && site.objects.some((o) => o.kind === 'wreck') }]);

        // Under partial scavenging (60%), player always stops at stations and skips 40% of non-station sites
        const visit = scavengeRate >= 1 || site.kind === 'station' || ((hash2(seed, si, 0x5ca7) & 0xffff) / 65536) < scavengeRate;
        if (!visit) continue;

        // Refuel at gas stations from single shared underground tank
        if (site.kind === 'station' || site.fuel.length > 0) {
          const avail = stationFuel(50, site.seed, site.s, 10).petrol;
          const toTank = Math.min(avail, TANK_CAP - me.tank);
          me.tank += toTank;
          const rem = avail - toTank;
          if (rem > 0) me.cansL = Math.min(20, me.cansL + rem);
        }
        // Water pumps / wells top up drinking water
        if (site.prefab === 'pump') me.drink = Math.min(400, me.drink + 200);

        const siteFinds = planner.findsAt(site.id);
        for (const pf of siteFinds) {
          if (pf.entry.startsWith('kit:')) {
            const [, kid, stStr] = pf.entry.split(':');
            laidAt.set(`${kid}:${stStr}`, site.s);
          }
          if ('blueprint' in pf.thing) continue;
          const fSeed = hash2(site.seed, Math.round(pf.s), pf.entry.length);
          if (!pf.entry.startsWith('need:') && !plannedKeptV10(pf.entry, site.s, fSeed, 1, factors)) continue;
          const count = pf.entry.startsWith('need:') ? 1 : supplyCount(pf, factors, fSeed);
          for (let k = 0; k < count; k++) {
            takeFound(foundScheduled(pf.thing, fSeed + k, site.s, rules));
            for (const w of pf.with ?? []) takeFound(foundScheduled(w, fSeed + 99 + k, site.s, rules));
          }
        }

        const climate = climateAhead(regions, site.s, CLIMATE_AHEAD_M);
        const withheld = (key: string): boolean => {
          const until = held.get(key);
          if (until !== undefined && site.s < until + THEME_WAIT_M) return true;
          return kitHeld(kits, key, 10);
        };
        for (const c of site.containers) {
          for (const f of ownFound(c, site.s, site.sort, rules, climate, keep, withheld, factors)) {
            takeFound(f);
          }
        }
        for (const l of site.loose) {
          const lSeed = hashId(l.id);
          const lf = looseFound(l.item, lSeed, site.s, site.sort, rules, climate);
          if (lf && !withheld(foundKey(lf)) && looseKept(lf, lSeed, keep, factors, { s: site.s, rules })) {
            takeFound(lf);
          }
          const inside = insideFound(l.item, site.sort, lSeed, site.s, rules, keep, withheld, factors);
          if (inside) for (const f of inside) takeFound(f);
        }
      }

      return { softFood, softWater, softFuel, softOil, softCoolant, rescues };
    };

    let totalRescues100 = 0;
    for (const seed of SEEDS) {
      // 1. Thorough scavenge (100% sites, zero magic food/water, real oil & coolant burn): strictly 0 softlocks across all 5 resource dims
      const full = runSurvival(seed, 1.0);
      const totalSoft = full.softFood + full.softWater + full.softFuel + full.softOil + full.softCoolant;
      rowOf(seed).softlocks = totalSoft;
      rowOf(seed).rescues = full.rescues;
      totalRescues100 += full.rescues;
      expect(totalSoft, `seed ${seed} zero softlocks across 0–110 km (F=${full.softFood} W=${full.softWater} P=${full.softFuel} O=${full.softOil} C=${full.softCoolant})`).toBe(0);

      // 2. Partial scavenge stress test (60% sites, zero fishing/gardening/rain): vehicle fluids (petrol/oil/coolant) still 0 softlocks across 0–110 km
      const part = runSurvival(seed, 0.6);
      expect(part.softFuel, `seed ${seed} 60%-scavenge 0 petrol softlocks`).toBe(0);
      expect(part.softOil, `seed ${seed} 60%-scavenge 0 oil softlocks`).toBe(0);
      expect(part.softCoolant, `seed ${seed} 60%-scavenge 0 coolant softlocks`).toBe(0);
    }
    expect(totalRescues100, '8-dim director rescue genuinely engages under authentic no-handout tension').toBeGreaterThan(0);

    // Print full quantitative summary table across the 10 seeds
    const rows = SEEDS.map((s) => rowOf(s));
    const lines = [
      '\n=== V10 Compact Pacing 10-Seed Audit Summary (0–110 km) ===',
      'Seed  | StartTpl    | Wnd60 | Sea60 | Glac | Spir | Fall(60/110) | Bldg20 | Lords(60/110) | RV(km) | Elep(km) | Caml(km) | Pot(km) | Frg(km) | Vnl(km) | BP60 | Diesel | VLeak | Rescue | Softlock',
      ...rows.map(
        (r) =>
          `${String(r.seed).padStart(5)} | ${r.startKin.padEnd(11)} | ${String(r.wonders60).padStart(5)} | ${String(r.coasts60).padStart(5)} | ${String(r.glaciers60).padStart(4)} | ${String(r.spires60).padStart(4)} | ${String(r.falls60).padStart(4)} / ${String(r.falls110).padEnd(5)} | ${String(r.buildings20).padStart(6)} | ${String(r.lords60).padStart(5)} / ${String(r.lords110).padEnd(5)} | ${String(r.rvKm).padStart(6)} | ${String(r.elephantKm).padStart(8)} | ${String(r.camelKm).padStart(8)} | ${String(r.potKm).padStart(7)} | ${String(r.fridgeKm).padStart(7)} | ${String(r.vinylKm).padStart(7)} | ${String(r.bp60).padStart(4)} | ${String(r.dieselLeaks).padStart(6)} | ${String(r.vinylLeaks).padStart(5)} | ${String(r.rescues).padStart(6)} | ${String(r.softlocks).padStart(8)}`,
      ),
    ];
    console.info(lines.join('\n'));
  }, 120_000);
});
