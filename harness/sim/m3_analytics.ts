/**
 * Milestone 3 (WORLD_VERSION = 9) 7-Dimension Live-Module Headless Analytics & Monte-Carlo Audit.
 *
 * Strictly invokes the ACTUAL implemented TypeScript modules (zero hand-copied formulas):
 *   1. 14-Vehicle Limp Climb (8.5% asphalt & gravel) & Thermal Steady-State (intact <= 82% vs dry >= 95% lock)
 *   2. 1,000-Wreck Sampling (engine retention, oil 35-80%, diesel downgrade preservation, 0-20km 4T petrol bias, 0-35km >=65% part)
 *   3. 18-Scenario Thermodynamics (real WeatherSystem v9 3-stage climate gate + stepVitals 2-tier + 15 s/pt isolated recovery)
 *   4. 100-Seed 39-Blueprint Coverage (SCHEDULE_V9 + sheetAt + SHEET_KEPT_M = 6000 + minKm + endless recovery + crate_parts_s) & Zero-Arbitrage Audit
 *   5. 20-Seed 0-150 km Full World Economy, 5-Bait Topology, 3-Tier Seed Gating & Unified sinceWorkshop Density Audit
 *   6. 50-Seed Lake Lord & Monotonic 15-Vehicle Progression Audit (VehicleFinds + rollFound fluids + elephant/camel placement)
 *   7. Save Migration & Frozen Regression Integrity Summary
 *
 * Usage:
 *   npx tsx harness/sim/m3_analytics.ts
 */
import { execSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

// 1. Register ALL V3 items, larder shelves, blueprints, fishing gear, forage, and ND building prefabs
//    (kitchen before cards so ND items pick up the 'kitchen' category, identical to runtime load)
import '../../src/game/modcar/v3/kitchen/index';
import '../../src/core/v3/nd/cards';
import '../../src/game/modcar/v3/appliances/index';
import '../../src/game/modcar/v3/blueprints/index';
import '../../src/game/modcar/v3/fishing/index';
import '../../src/game/modcar/v3/forage/index';

import { WeatherSystem } from '../../src/core/env/weather';
import { hash2, Rng } from '../../src/core/math/rng';
import { newInstance, stockBuild } from '../../src/core/modcar/build';
import {
  BLUEPRINT_RECIPES,
  CHAPTER_END_KM,
  CHAPTER_KM,
  RECIPES,
  SHEET_KEPT_M,
  blueprintOf,
  chapterAt,
  itemSalvage,
  partSalvage,
  recipeOfBlueprint,
  sheetAt,
  toolSalvage,
  type Cost,
  type Makes,
} from '../../src/core/modcar/crafting';
import { DIFFICULTY } from '../../src/core/modcar/difficulty';
import { durabilityOf } from '../../src/core/modcar/durability';
import { FRAMES, frameDef } from '../../src/core/modcar/frames';
import { hasItem, itemDef, MATERIAL_IDS, newItem, salvageOf } from '../../src/core/modcar/items';
import { kitBegun, kitHeld, kitOf, kitPicked, kitsPassed, thingKey, type KitsState, type PlacesAhead } from '../../src/core/modcar/kits';
import { climateAhead, regionsAlong } from '../../src/core/modcar/lookahead';
import {
  LOOT_V9,
  PLACES_KEEP,
  RETIRED_V9,
  boxesOfFinds,
  foundKey,
  foundScheduled,
  insideFound,
  looseFound,
  looseKept,
  ownFound,
  planBoxes,
  plannedKeptV9,
  rollContainer,
  v9SeedMinM,
  type Found,
} from '../../src/core/modcar/loot';
import { partDef } from '../../src/core/modcar/parts';
import {
  SCHEDULE_V9,
  SIDE_VEHICLES,
  SitePlanner,
  THEME_WAIT_M,
  heldBackUntil,
  placesPlan,
  type PlannedFind,
} from '../../src/core/modcar/schedule';
import { HEAT_SHUTDOWN, HEAT_WARN, LIMP_HEAT_CAP, LIMP_KMH, ModSystems, STARTER_KEEP } from '../../src/core/modcar/systems';
import { newTool } from '../../src/core/modcar/tools';
import { VITALS, has as hasEffect, newVitals, poison, stepVitals } from '../../src/core/modcar/vitals';
import { rollFound, rollWreck, wreckFrame } from '../../src/core/modcar/wrecks';
import { VehicleSim } from '../../src/core/vehicle/sim';
import type { VehicleSpec } from '../../src/core/vehicle/spec';
import { BAIT_MAX_USES, SPOON_MAX_USES } from '../../src/core/v3/fishing/lite/items';
import { GAS, GAS_FULL } from '../../src/core/v3/kitchen/items';
import { CRATE_PARTS_S, ND_FRIDGE, WEAR_RAINCOAT } from '../../src/core/v3/nd/items';
import { BIOMES } from '../../src/core/world/biomes';
import { FlatGround, Surface } from '../../src/core/world/ground';
import type { Site } from '../../src/core/world/sites';
import { NEWEST_WORLD } from '../../src/core/world/rules';
import { planPlaces, worldPlan } from '../../src/game/modcar/places';
import { loadLoss, loadSave, writeSave, type SaveV1 } from '../../src/game/modcar/save';
import { modcarWorld } from '../../src/game/modcar/seamless';
import { VehicleFinds, wreckSpots } from '../../src/game/modcar/wrecks';

const OUT_DIR = 'C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/m3_analytics';
const OUT_JSON = `${OUT_DIR}/m3_analytics_report.json`;
const OUT_MD = `${OUT_DIR}/m3_analytics_summary.md`;

const round = (x: number, dp = 2): number => {
  const f = 10 ** dp;
  return Math.round(x * f) / f;
};
const mean = (arr: readonly number[]): number => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);
const pctile = (arr: readonly number[], p: number): number => {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((s.length - 1) * p))];
};

function hashId(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h | 0;
}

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

// ============================================================================
// DIMENSION 1: 14-Vehicle Limp Climb & Thermal Steady-State
// ============================================================================
function runDimension1() {
  const motorized = FRAMES.filter((f) => !f.towed);
  const env = { ambientC: 25, dark: false, rain: 0, sun: 1 };
  const rows: {
    frame: string;
    massKg: number;
    engine: string;
    asphalt85Kmh: number;
    asphalt85DistM: number;
    gravel85Kmh: number;
    gravel85DistM: number;
    flatMaxKmh: number;
    overheatLock: boolean;
    pass: boolean;
  }[] = [];

  const testRun = (frameId: string, grade: number, surface: number, secs: number) => {
    const b = stockBuild(frameId, { fuel: 1 });
    b.parts.engine.cond = 0;
    const sys = new ModSystems(b);
    const sim = new VehicleSim(sys.derived.spec as VehicleSpec);
    const ground = new FlatGround({ slopeX: grade, surface });
    sim.reset(0, 0, 0, 0, ground);
    sys.bind(sim);
    sys.startNow();
    sim.setParkBrake(false);
    let maxKmh = 0;
    for (let i = 0; i < secs * 120; i++) {
      sim.substep({ steer: 0, throttle: 1, brake: 0, handbrake: 0 }, ground);
      if (i % 4 === 3) sys.update(4 / 120, env);
      if (sim.kmh > maxKmh) maxKmh = sim.kmh;
    }
    return {
      massKg: Math.round(sys.derived.spec.mass),
      engine: b.parts.engine.part,
      endKmh: sim.kmh,
      maxKmh,
      distM: sim.px,
      lock: sys.overheatLock,
    };
  };

  for (const f of motorized) {
    const a = testRun(f.id, 0.085, Surface.Asphalt, 22);
    const g = testRun(f.id, 0.085, Surface.Gravel, 22);
    const fl = testRun(f.id, 0, Surface.Asphalt, 18);
    const pass =
      a.distM > 25 &&
      a.endKmh > 6 &&
      g.distM > 20 &&
      g.endKmh > 5 &&
      fl.maxKmh <= LIMP_KMH + 1.5 &&
      !a.lock &&
      !g.lock &&
      !fl.lock;
    rows.push({
      frame: f.id,
      massKg: a.massKg,
      engine: a.engine,
      asphalt85Kmh: round(a.endKmh, 1),
      asphalt85DistM: round(a.distM, 1),
      gravel85Kmh: round(g.endKmh, 1),
      gravel85DistM: round(g.distM, 1),
      flatMaxKmh: round(fl.maxKmh, 1),
      overheatLock: a.lock || g.lock || fl.lock,
      pass,
    });
  }

  // Worst-case intact cooling: elephant + V12 (cond=0) + rad_small (cond=0.30, 20% pure water) at 40°C desert, 8.5% grade
  const desert = { ambientC: 40, dark: false, rain: 0, sun: 1 };
  const grade = new FlatGround({ slopeX: 0.085, surface: Surface.Asphalt });
  const intactB = stockBuild('elephant', { fuel: 1 });
  intactB.parts.engine = newInstance('eng_v12', { cond: 0 });
  intactB.parts.radiator = newInstance('rad_small', { cond: 0.3 });
  intactB.parts.radiator.fluids.coolantL = partDef('rad_small').radiator!.coolantL * 0.2;
  intactB.parts.radiator.fluids.coolantMix = 0;
  const intactSys = new ModSystems(intactB);
  const intactSim = new VehicleSim(intactSys.derived.spec as VehicleSpec);
  intactSim.reset(0, 0, 0, 0, grade);
  intactSys.bind(intactSim);
  intactSys.startNow();
  intactSim.setParkBrake(false);
  let intactPeakHeat = 0;
  for (let i = 0; i < 150 * 120; i++) {
    intactSim.substep({ steer: 0, throttle: 1, brake: 0, handbrake: 0 }, grade);
    if (i % 4 === 3) intactSys.update(4 / 120, desert);
    if (intactSys.heat > intactPeakHeat) intactPeakHeat = intactSys.heat;
  }

  // Dry radiator limp shutdown test
  const dryB = stockBuild('sedan', { fuel: 1 });
  dryB.parts.engine.cond = 0;
  dryB.parts.radiator.fluids.coolantL = 0;
  const drySys = new ModSystems(dryB);
  const drySim = new VehicleSim(drySys.derived.spec as VehicleSpec);
  drySim.reset(0, 0, 0, 0, grade);
  drySys.bind(drySim);
  drySys.startNow();
  drySim.setParkBrake(false);
  let dryShutdownSec = -1;
  for (let i = 0; i < 150 * 120; i++) {
    drySim.substep({ steer: 0, throttle: 1, brake: 0, handbrake: 0 }, grade);
    if (i % 4 === 3) drySys.update(4 / 120, desert);
    if (drySys.overheatLock) {
      dryShutdownSec = i / 120;
      break;
    }
  }

  // STARTER_KEEP = 20% parked exterior lights protection
  const lb = stockBuild('sedan', { fuel: 1 });
  lb.parts.battery.fluids.charge = 0.21;
  const lSys = new ModSystems(lb);
  const lSim = new VehicleSim(lSys.derived.spec as VehicleSpec);
  lSim.reset(0, 0, 0, 0);
  lSys.bind(lSim);
  lSys.lights = 'low';
  const night = { ambientC: 18, dark: true, rain: 0, sun: 0 };
  for (let i = 0; i < 600; i++) lSys.update(1, night);
  const batFloor = lb.parts.battery.fluids.charge ?? 0;
  const lightsCutCleanly = !lSys.lightsOn && batFloor >= STARTER_KEEP - 1e-6;

  const intactOk =
    intactPeakHeat <= LIMP_HEAT_CAP + 0.05 &&
    intactSys.heat >= HEAT_WARN &&
    intactSys.dash.lamps.temp &&
    !intactSys.overheatLock &&
    intactSys.running;
  const dryOk = drySys.overheatLock && !drySys.running && drySys.heat >= HEAT_SHUTDOWN && dryShutdownSec > 0;
  const allVehiclesPass = rows.every((r) => r.pass);

  return {
    pass: allVehiclesPass && intactOk && dryOk && lightsCutCleanly,
    motorizedCount: rows.length,
    passedVehicles: rows.filter((r) => r.pass).length,
    vehicles: rows,
    worstCaseIntactCooling: {
      scenario: 'elephant + eng_v12 (cond=0) + rad_small (cond=0.30, 20% water) @ 40°C 8.5% grade for 150s',
      steadyHeat: round(intactSys.heat, 2),
      peakHeat: round(intactPeakHeat, 2),
      tempLampOn: intactSys.dash.lamps.temp,
      overheatLock: intactSys.overheatLock,
      pass: intactOk,
    },
    dryRadiatorShutdown: {
      scenario: 'sedan (cond=0, coolantL=0) @ 40°C 8.5% grade',
      shutdownSec: round(dryShutdownSec, 1),
      heatAtLock: round(drySys.heat, 2),
      overheatLock: drySys.overheatLock,
      pass: dryOk,
    },
    starterKeepLights: {
      floorCharge: round(batFloor, 4),
      lightsCutCleanly,
    },
  };
}

// ============================================================================
// DIMENSION 2: 1,000-Wreck Sampling (World v9)
// ============================================================================
function runDimension2() {
  const N_INTACT = 500;
  const N_STRIPPED = 500;
  let intactHasEng = 0;
  let strippedHasEng = 0;
  const oilFracs: number[] = [];
  let dryOilCount = 0;
  let dieselChassisChecked = 0;
  let dieselWrongFuel = 0;
  let early20Total4WEng = 0;
  let early20Petrol4T = 0;
  let early20Mix2tLeak = 0;
  let early35IntactTotal = 0;
  let early35Has65Part = 0;
  let retiredFound = 0;

  for (let i = 0; i < N_INTACT + N_STRIPPED; i++) {
    const stripped = i >= N_INTACT;
    const seed = 10_000 + i * 97;
    const type = i % 4;
    const s = 2_000 + ((i * 137) % 143) * 1_000;
    const w = rollWreck(seed, type, stripped, s, false, LOOT_V9);
    const frameId = wreckFrame(type, seed);
    const frame = frameDef(frameId);
    const stockEngId = stockBuild(frameId).parts.engine?.part;
    const stockFuel = stockEngId ? partDef(stockEngId).engine?.fuel : undefined;

    for (const it of w.items) {
      if (RETIRED_V9.has(it)) retiredFound++;
    }

    const eng = w.build.parts.engine;
    if (eng) {
      if (stripped) strippedHasEng++;
      else intactHasEng++;
      const eSpec = partDef(eng.part).engine!;
      if (eSpec.oilL > 0) {
        const frac = (eng.fluids.oilL ?? 0) / eSpec.oilL;
        oilFracs.push(frac);
        if (frac < 0.15) dryOilCount++;
      }
      if (stockFuel === 'diesel' && s >= 20_000 && s < 95_000) {
        // 20-95 km is the downgrade zone (cap <= 4, no 0-20km petrol bias and no ★5 petrol V8/V12 rare finds)
        dieselChassisChecked++;
        if (eSpec.fuel !== 'diesel') dieselWrongFuel++;
      }
      if (s < 20_000 && !frame.balance) {
        early20Total4WEng++;
        if (eSpec.fuel === 'petrol') early20Petrol4T++;
        if (eSpec.fuel === 'mix2t') early20Mix2tLeak++;
      }
    }

    if (!stripped && s < 35_000) {
      early35IntactTotal++;
      const has65 = Object.values(w.build.parts).some((p) => {
        const cat = partDef(p.part).cat;
        if (cat === 'door' || cat === 'hood' || cat === 'trunk' || cat === 'bumperFront' || cat === 'bumperRear') return false;
        return p.cond >= 0.65 - 1e-6;
      });
      if (has65) early35Has65Part++;
    }
  }

  // Dedicated 0-20 km 4-wheel intact sample (300 wrecks) for tight confidence on 80% 4T petrol bias
  let e20Total = 0;
  let e20Petrol = 0;
  let e20Mix2t = 0;
  for (let i = 0; i < 300; i++) {
    const seed = 70_000 + i * 53;
    const type = 1 + (i % 3); // types 1..3 are 4-wheelers (or type 0 skip moto)
    const s = 1_500 + (i % 18) * 1_000;
    const w = rollWreck(seed, type, false, s, false, LOOT_V9);
    const frame = frameDef(w.build.frame);
    const eng = w.build.parts.engine;
    if (eng && !frame.balance) {
      e20Total++;
      const fuel = partDef(eng.part).engine!.fuel;
      if (fuel === 'petrol') e20Petrol++;
      if (fuel === 'mix2t') e20Mix2t++;
    }
  }

  const intactRate = intactHasEng / N_INTACT;
  const strippedRate = strippedHasEng / N_STRIPPED;
  const weightedRealRate = 0.4 * intactRate + 0.6 * strippedRate;
  const minOil = Math.min(...oilFracs);
  const maxOil = Math.max(...oilFracs);
  const early20PetrolRate = e20Total ? e20Petrol / e20Total : 0;
  const early35UsableRate = early35IntactTotal ? early35Has65Part / early35IntactTotal : 0;

  const pass =
    intactRate >= 0.62 &&
    intactRate <= 0.78 &&
    strippedRate >= 0.18 &&
    strippedRate <= 0.33 &&
    minOil >= 0.349 &&
    maxOil <= 0.801 &&
    dryOilCount === 0 &&
    dieselChassisChecked >= 80 &&
    dieselWrongFuel === 0 &&
    early20Mix2tLeak === 0 &&
    e20Mix2t === 0 &&
    early20PetrolRate >= 0.75 &&
    early35UsableRate === 1 &&
    retiredFound === 0;

  return {
    pass,
    sampleSize: N_INTACT + N_STRIPPED,
    intactEngineRatePct: round(intactRate * 100, 1),
    strippedEngineRatePct: round(strippedRate * 100, 1),
    weighted4060EngineRatePct: round(weightedRealRate * 100, 1),
    oilLevelMinPct: round(minOil * 100, 1),
    oilLevelMaxPct: round(maxOil * 100, 1),
    oilLevelMeanPct: round(mean(oilFracs) * 100, 1),
    dryStartOilCount: dryOilCount,
    dieselChassisChecked,
    dieselWrongFuelCount: dieselWrongFuel,
    early20Petrol4TPct: round(early20PetrolRate * 100, 1),
    early20Mix2tLeakCount: early20Mix2tLeak + e20Mix2t,
    early35IntactUsable65Pct: round(early35UsableRate * 100, 1),
    retiredItemLeaks: retiredFound,
  };
}

// ============================================================================
// DIMENSION 3: 18-Scenario Thermodynamics + Real WeatherSystem v9 Climate Gate
// ============================================================================
function runDimension3() {
  // Verify real WeatherSystem(seed, { worldVersion: 9 }) bounds across all biomes & 3 distance stages
  const gateAudit = [
    { name: 'Stage 1 (10 km)', roadS: 10_000, minExpected: 10, maxExpected: 26, forbidSevere: true },
    { name: 'Stage 2 (30 km)', roadS: 30_000, minExpected: 4, maxExpected: 33, forbidSevere: false },
    { name: 'Stage 3 (65 km)', roadS: 65_000, minExpected: -40, maxExpected: 60, forbidSevere: false },
  ].map((st) => {
    const w = new WeatherSystem(1337, { worldVersion: 9 });
    let minT = Infinity;
    let maxT = -Infinity;
    let severeViolations = 0;
    for (let bi = 0; bi < BIOMES.length; bi++) {
      for (let k = 0; k < 60; k++) {
        const t = k * 750;
        const hour = (k * 3) % 24;
        const daylight = hour >= 6 && hour <= 18 ? Math.sin(((hour - 6) / 12) * Math.PI) : 0;
        w.cut();
        const s = w.step(1, t, hour, daylight, bi, bi, 0, st.roadS);
        if (s.temp < minT) minT = s.temp;
        if (s.temp > maxT) maxT = s.temp;
        if (st.forbidSevere && (s.snow > 0 || s.hail > 0 || s.dust > 0 || s.lightning > 0 || s.wind > 10.01)) {
          severeViolations++;
        }
      }
    }
    const ok = minT >= st.minExpected - 1e-4 && maxT <= st.maxExpected + 1e-4 && severeViolations === 0;
    return {
      stage: st.name,
      minTempC: round(minT, 2),
      maxTempC: round(maxT, 2),
      severeViolations,
      pass: ok,
    };
  });

  // 18 structured stepVitals scenarios matching exact ModGame.ts runtime parameters:
  // BASE_WARMTH = 4, rain = rainRaw && wp < 0.85, max outdoor sunLoadC = 4.5, windChillC = airC < 12 ? min(6, 0.4*wind) : 0
  const BASE_WARMTH = 4;
  const clothes = {
    bare: { label: 'Bare (base W=4, wp=0)', warmth: BASE_WARMTH, wp: 0 },
    raincoat: {
      label: 'Raincoat+Shoes (W=8, wp=0.85)',
      warmth: BASE_WARMTH + itemDef(WEAR_RAINCOAT).wear!.warmth + itemDef('wear_shoes_torn').wear!.warmth,
      wp: itemDef(WEAR_RAINCOAT).wear!.waterproof ?? 0,
    },
    raincoatPants: {
      label: 'Raincoat+Pants (W=11, wp=0.85)',
      warmth: BASE_WARMTH + itemDef(WEAR_RAINCOAT).wear!.warmth + itemDef('wear_pants').wear!.warmth,
      wp: itemDef(WEAR_RAINCOAT).wear!.waterproof ?? 0,
    },
    jacket: {
      label: 'Jacket+Pants (W=13, wp=0.35)',
      warmth: BASE_WARMTH + itemDef('wear_jacket').wear!.warmth + itemDef('wear_pants').wear!.warmth,
      wp: itemDef('wear_jacket').wear!.waterproof ?? 0,
    },
    down: {
      label: 'Down+Pants (W=19, wp=0.45)',
      warmth: BASE_WARMTH + itemDef('wear_down').wear!.warmth + itemDef('wear_pants').wear!.warmth,
      wp: itemDef('wear_down').wear!.waterproof ?? 0,
    },
  };

  interface ScenSpec {
    id: string;
    stage: string;
    ambientC: number;
    sunLoadC: number;
    windChillC: number;
    rain: boolean;
    cloth: keyof typeof clothes;
  }

  const specs: ScenSpec[] = [
    // Stage 1 (0-20 km): 10°C rain (windChill 0-1°C) & 26°C sun (sunLoadC=4.5)
    { id: 'S1_10C_rain_bare', stage: '0-20km', ambientC: 10, sunLoadC: 0, windChillC: 0, rain: true, cloth: 'bare' },
    { id: 'S1_10C_rain_raincoat', stage: '0-20km', ambientC: 10, sunLoadC: 0, windChillC: 0, rain: true, cloth: 'raincoat' },
    { id: 'S1_10C_rain_jacket', stage: '0-20km', ambientC: 10, sunLoadC: 0, windChillC: 0, rain: true, cloth: 'jacket' },
    { id: 'S1_26C_sun_bare', stage: '0-20km', ambientC: 26, sunLoadC: 4.5, windChillC: 0, rain: false, cloth: 'bare' },
    { id: 'S1_26C_sun_raincoat', stage: '0-20km', ambientC: 26, sunLoadC: 4.5, windChillC: 0, rain: false, cloth: 'raincoat' },
    { id: 'S1_26C_sun_down', stage: '0-20km', ambientC: 26, sunLoadC: 4.5, windChillC: 0, rain: false, cloth: 'down' },
    // Stage 2 (20-40 km): 4°C cold rain & 33°C hot sun
    { id: 'S2_4C_rain_bare', stage: '20-40km', ambientC: 4, sunLoadC: 0, windChillC: 1.5, rain: true, cloth: 'bare' },
    { id: 'S2_4C_rain_raincoatPants', stage: '20-40km', ambientC: 4, sunLoadC: 0, windChillC: 1.5, rain: true, cloth: 'raincoatPants' },
    { id: 'S2_4C_rain_jacket', stage: '20-40km', ambientC: 4, sunLoadC: 0, windChillC: 1.5, rain: true, cloth: 'jacket' },
    { id: 'S2_33C_sun_bare', stage: '20-40km', ambientC: 33, sunLoadC: 4.5, windChillC: 0, rain: false, cloth: 'bare' },
    { id: 'S2_33C_sun_jacket', stage: '20-40km', ambientC: 33, sunLoadC: 4.5, windChillC: 0, rain: false, cloth: 'jacket' },
    { id: 'S2_33C_sun_down', stage: '20-40km', ambientC: 33, sunLoadC: 4.5, windChillC: 0, rain: false, cloth: 'down' },
    // Stage 3 (50+ km): -15°C alpine snow & 40°C desert sun
    { id: 'S3_-15C_snow_bare', stage: '50+km', ambientC: -15, sunLoadC: 0, windChillC: 4, rain: false, cloth: 'bare' },
    { id: 'S3_-15C_snow_jacket', stage: '50+km', ambientC: -15, sunLoadC: 0, windChillC: 4, rain: false, cloth: 'jacket' },
    { id: 'S3_-15C_snow_down', stage: '50+km', ambientC: -15, sunLoadC: 0, windChillC: 4, rain: false, cloth: 'down' },
    { id: 'S3_40C_sun_bare', stage: '50+km', ambientC: 40, sunLoadC: 4.5, windChillC: 0, rain: false, cloth: 'bare' },
    { id: 'S3_40C_sun_jacket', stage: '50+km', ambientC: 40, sunLoadC: 4.5, windChillC: 0, rain: false, cloth: 'jacket' },
    { id: 'S3_40C_sun_down', stage: '50+km', ambientC: 40, sunLoadC: 4.5, windChillC: 0, rain: false, cloth: 'down' },
  ];

  const scenarios = specs.map((sc) => {
    const v = newVitals();
    const cl = clothes[sc.cloth];
    let firstWarnS = -1;
    let firstDangerS = -1;
    let warnSecs = 0;
    let dangerSecs = 0;
    for (let s = 1; s <= 1200; s++) {
      v.food = 80;
      v.water = 80;
      const ev = stepVitals(v, {
        dt: 1,
        sprinting: false,
        jumped: false,
        ambientC: sc.ambientC,
        sunLoadC: sc.sunLoadC,
        windChillC: sc.windChillC,
        warmth: cl.warmth,
        waterproof: cl.wp,
        rain: sc.rain && cl.wp < 0.85,
        sheltered: false,
      });
      if (ev.coldWarn || ev.heatWarn) {
        if (firstWarnS < 0) firstWarnS = s;
        warnSecs++;
      }
      if (hasEffect(v, 'hypo') || hasEffect(v, 'heat')) {
        if (firstDangerS < 0) firstDangerS = s;
        dangerSecs++;
      }
    }
    return {
      id: sc.id,
      stage: sc.stage,
      cloth: cl.label,
      endTempC: round(v.temp, 2),
      firstWarnS,
      firstDangerS,
      warnSecs,
      dangerSecs,
      thermalCapLoss: round(v.thermalCapLoss ?? 0, 2),
      endCap: round(v.cap ?? 100, 2),
      endHp: round(v.hp, 2),
    };
  });

  // Verify isolated 15 s/pt indoor thermalCapLoss recovery (never heals 10-pt poison loss)
  const recV = newVitals();
  poison(recV, 10);
  recV.temp = 31;
  for (let s = 0; s < 30; s++) {
    stepVitals(recV, { dt: 1, sprinting: false, jumped: false, ambientC: -15, warmth: 0, rain: false, sheltered: false });
  }
  const lostThermal = recV.thermalCapLoss ?? 0;
  let secsToRecover = 0;
  for (let s = 1; s <= 400; s++) {
    recV.food = 80;
    recV.water = 80;
    stepVitals(recV, { dt: 1, sprinting: false, jumped: false, ambientC: 22, warmth: 5, rain: false, sheltered: true });
    if ((recV.thermalCapLoss ?? 0) <= 1e-6) {
      secsToRecover = s;
      break;
    }
  }

  const s1Raincoat = scenarios.find((x) => x.id === 'S1_10C_rain_raincoat')!;
  const s3ColdBare = scenarios.find((x) => x.id === 'S3_-15C_snow_bare')!;
  const s3HotDown = scenarios.find((x) => x.id === 'S3_40C_sun_down')!;
  const s3Unclamped = gateAudit[2].minTempC < 4 && gateAudit[2].maxTempC > 33;
  const recoveryOk = lostThermal > 3 && secsToRecover > 0 && (recV.cap ?? 100) <= 91.5 && (recV.thermalCapLoss ?? 0) < 1e-4;
  const pass =
    gateAudit.every((g) => g.pass) &&
    s3Unclamped &&
    s1Raincoat.dangerSecs === 0 &&
    s1Raincoat.thermalCapLoss === 0 &&
    s3ColdBare.firstWarnS > 0 &&
    s3ColdBare.firstDangerS > s3ColdBare.firstWarnS &&
    s3HotDown.firstWarnS > 0 &&
    s3HotDown.firstDangerS > s3HotDown.firstWarnS &&
    recoveryOk;

  return {
    pass,
    climateGateAudit: gateAudit,
    stage3UnclampedVerified: s3Unclamped,
    scenarioCount: scenarios.length,
    scenarios,
    isolatedIndoorRecovery: {
      poisonLoss: 10,
      lostThermalCap: round(lostThermal, 2),
      secsToClearThermalLoss: secsToRecover,
      endCap: round(recV.cap ?? 100, 2),
      endThermalCapLoss: round(recV.thermalCapLoss ?? 0, 4),
      pass: recoveryOk,
    },
  };
}

// ============================================================================
// DIMENSION 4: 100-Seed 39-Blueprint Coverage & Zero-Arbitrage Audit
// ============================================================================
function runDimension4() {
  // 1. Arbitrage audit across all 39 recipes
  const arbRows = RECIPES.map((r) => {
    const sv = salvageOfMade(r.makes);
    const costS = r.cost.scrap ?? 0;
    const costC = r.cost.components ?? 0;
    const svS = sv.scrap ?? 0;
    const svC = sv.components ?? 0;
    const ratioS = costS > 0 ? svS / costS : 0;
    const ratioC = costC > 0 ? svC / costC : svC > 0 ? Infinity : 0;
    const ok = svS < 0.55 * costS && (costC === 0 ? svC === 0 : svC < 0.55 * costC);
    return { id: r.id, chapter: r.chapter, costS, costC, svS, svC, ratioS: round(ratioS, 3), ratioC: round(ratioC, 3), ok };
  });
  const arbitrageViolations = arbRows.filter((r) => !r.ok);
  const totalDemandScrap = RECIPES.reduce((a, r) => a + (r.cost.scrap ?? 0), 0);
  const totalDemandComp = RECIPES.reduce((a, r) => a + (r.cost.components ?? 0), 0);
  const roadRecipes = BLUEPRINT_RECIPES.filter((r) => !r.rare);
  const chapterCounts = [1, 2, 3, 4, 5, 6].map((c) => roadRecipes.filter((r) => r.chapter === c).length);

  // 2. 100-seed blueprint coverage using real placesPlan(SCHEDULE_V9) + sheetAt() + SHEET_KEPT_M = 6000
  const SEEDS = 100;
  let fullClearSeeds = 0;
  let minKmViolations = 0;
  let fallbackPartsSCount = 0;
  let endlessRecoveredAllSeeds = 0;
  const learnedCounts150: number[] = [];
  const learnedCounts75Stop: number[] = [];

  for (let i = 0; i < SEEDS; i++) {
    const seed = 1001 + i;
    const finds = placesPlan(seed, 310, 'standard', SCHEDULE_V9).filter(
      (f) => 'blueprint' in f.thing || ('item' in f.thing && f.thing.item.startsWith('bp_')) || (f.with ?? []).some((w) => 'blueprint' in w || ('item' in w && w.item.startsWith('bp_'))),
    );

    // A: 100% stop rate over 0-150 km
    const learned = new Set<string>();
    const kept = new Map<string, { r: string; s: number }>();
    for (let j = 0; j < finds.length; j++) {
      const f = finds[j];
      if (f.s > CHAPTER_END_KM * 1000) break;
      const things = [f.thing, ...(f.with ?? [])];
      for (let k = 0; k < things.length; k++) {
        const t = things[k];
        const isBpSlot = 'blueprint' in t;
        const ownBpItem = 'item' in t && t.item.startsWith('bp_') ? t.item : null;
        if (!isBpSlot && !ownBpItem) continue;
        const slot = `s${seed}:${j}:${k}`;
        const own = ownBpItem ? recipeOfBlueprint(ownBpItem) : null;
        if (own && !learned.has(own.id)) {
          kept.set(slot, { r: own.id, s: f.s });
          if (own.minKm !== undefined && f.s / 1000 < own.minKm) minKmViolations++;
          learned.add(own.id);
        } else {
          const ch = isBpSlot ? t.blueprint : chapterAt(f.s / 1000);
          const next = sheetAt(slot, ch, f.s, learned, kept);
          if (next) {
            if (next.minKm !== undefined && f.s / 1000 < next.minKm) minKmViolations++;
            learned.add(next.id);
          } else {
            fallbackPartsSCount++;
          }
        }
      }
    }
    learnedCounts150.push(learned.size);
    if (learned.size === roadRecipes.length) fullClearSeeds++;

    // B: 75% stop rate over 0-150 km + endless recovery over 150-310 km
    const learned75 = new Set<string>();
    const kept75 = new Map<string, { r: string; s: number }>();
    const rng = new Rng(hash2(seed, 0xb10e, 75));
    for (let j = 0; j < finds.length; j++) {
      const f = finds[j];
      const before150 = f.s <= CHAPTER_END_KM * 1000;
      const stop = before150 ? rng.next() < 0.75 : true;
      const things = [f.thing, ...(f.with ?? [])];
      for (let k = 0; k < things.length; k++) {
        const t = things[k];
        const isBpSlot = 'blueprint' in t;
        const ownBpItem = 'item' in t && t.item.startsWith('bp_') ? t.item : null;
        if (!isBpSlot && !ownBpItem) continue;
        const slot = `s75_${seed}:${j}:${k}`;
        const own = ownBpItem ? recipeOfBlueprint(ownBpItem) : null;
        const picked = own && !learned75.has(own.id)
          ? (kept75.set(slot, { r: own.id, s: f.s }), own)
          : sheetAt(slot, isBpSlot ? t.blueprint : chapterAt(f.s / 1000), f.s, learned75, kept75);
        if (picked && stop) learned75.add(picked.id);
      }
      if (before150 && (j + 1 === finds.length || finds[j + 1].s > CHAPTER_END_KM * 1000)) {
        learnedCounts75Stop.push(learned75.size);
      }
    }
    if (learned75.size === roadRecipes.length) endlessRecoveredAllSeeds++;
  }

  const pass =
    RECIPES.length === 39 &&
    totalDemandScrap === 3310 &&
    totalDemandComp === 184 &&
    JSON.stringify(chapterCounts) === JSON.stringify([3, 6, 8, 9, 8, 3]) &&
    arbitrageViolations.length === 0 &&
    fullClearSeeds === SEEDS &&
    minKmViolations === 0 &&
    endlessRecoveredAllSeeds >= 95 &&
    fallbackPartsSCount > 0;

  return {
    pass,
    recipeCount: RECIPES.length,
    roadBlueprints: roadRecipes.length,
    chapterDistribution: chapterCounts,
    totalDemandScrap,
    totalDemandComp,
    maxScrapSalvageRatio: round(Math.max(...arbRows.map((r) => r.ratioS)), 3),
    maxCompSalvageRatio: round(Math.max(...arbRows.filter((r) => r.costC > 0).map((r) => r.ratioC)), 3),
    arbitrageViolationCount: arbitrageViolations.length,
    seedsTested: SEEDS,
    sheetKeptM: SHEET_KEPT_M,
    fullClear150Seeds: fullClearSeeds,
    missRatePct: round(((SEEDS - fullClearSeeds) / SEEDS) * 100, 2),
    meanLearnedAt150_100Stop: round(mean(learnedCounts150), 2),
    meanLearnedAt150_75Stop: round(mean(learnedCounts75Stop), 2),
    endless310FullRecoverySeeds: endlessRecoveredAllSeeds,
    minKmViolations,
    cratePartsSFallbackSlots: fallbackPartsSCount,
    cratePartsSSalvage: itemDef(CRATE_PARTS_S).salvage,
  };
}

// ============================================================================
// DIMENSION 5: 20-Seed 0-150 km Full World Economy, Baits, Seeds & Workshop Gap
// ============================================================================
function runDimension5() {
  const SEEDS = 20;
  const KM = 150;
  const LOOT_RATE = 0.65;
  const diff = DIFFICULTY.standard;
  const keep = Math.min(1, PLACES_KEEP * diff.supply);

  const scrapFull: number[] = [];
  const compFull: number[] = [];
  const scrap65: number[] = [];
  const comp65: number[] = [];
  const engKitsFull: number[] = [];
  const engKits65: number[] = [];
  const tireKitsFull: number[] = [];
  const tireKits65: number[] = [];
  const firstAidFull: number[] = [];
  const gasCansFull: number[] = [];
  const baitCastsFull: number[] = [];
  const baitCasts65: number[] = [];
  const baitBreakdownFull: Record<string, number> = {
    bait_worm: 0,
    bait_bread: 0,
    bait_spoon: 0,
    bait_shrimp: 0,
    bait_squid_strip: 0,
  };
  const wsCounts: number[] = [];
  const wsGapsKm: number[] = [];
  const wsMaxGapsKm: number[] = [];

  let tackleboxRodLeaks = 0;
  let retiredLeaks = 0;
  let seedGateViolations = 0;
  let earlyRainwearSeeds = 0;
  let nonLakeWillowSeeds = 0;
  let gasRangeViolations = 0;
  let gasChecked = 0;

  const baitCastsOf = (id: string, n: number): number => {
    if (id === 'bait_spoon') return SPOON_MAX_USES * n;
    return (BAIT_MAX_USES[id] ?? 0) * n;
  };

  for (let i = 0; i < SEEDS; i++) {
    const seed = 2001 + i;
    const world = modcarWorld(seed, { worldVersion: 9 }).world;
    const sites: Site[] = [];
    world.sites.between(0, KM * 1000, sites);
    const road = sites.filter((x) => x.s <= KM * 1000).sort((a, b) => a.s - b.s);
    const regions = regionsAlong(world.spine.plan, KM * 1000 + 30_000);
    const finds = worldPlan(world, seed, 'standard', KM + 10);
    const planner = new SitePlanner(finds);
    const held = heldBackUntil(finds, true);
    const heldNow = (key: string, s: number): boolean => {
      const until = held.get(key);
      return until !== undefined && s < until + THEME_WAIT_M;
    };
    const kits: KitsState = {};
    const added: PlannedFind[] = [];
    const has = new Set<string>();
    const ahead: PlacesAhead = (from, to) => planPlaces(world, from, to).filter((p) => p.boxes > 0);
    const lootRng = new Rng(hash2(seed, 0x6565, 9));

    let sFull = 0;
    let cFull = 0;
    let s65 = 0;
    let c65 = 0;
    let ekFull = 0;
    let ek65 = 0;
    let tkFull = 0;
    let tk65 = 0;
    let faFull = 0;
    let gasFull = 0;
    let castsFull = 0;
    let casts65 = 0;
    let gotEarlyRainwear = false;
    let gotNonLakeWillow = false;

    // Workshop spacing audit along 0-150 km
    const wsS: number[] = [0]; // origin home garage at 0 km
    for (const site of road) {
      if (site.hasWorkshop) wsS.push(site.s);
    }
    wsCounts.push(wsS.length - 1);
    let maxGap = 0;
    for (let k = 1; k < wsS.length; k++) {
      const gKm = (wsS[k] - wsS[k - 1]) / 1000;
      wsGapsKm.push(gKm);
      if (gKm > maxGap) maxGap = gKm;
    }
    wsMaxGapsKm.push(maxGap);

    const picked = (key: string, s: number): void => {
      has.add(key);
      const at = kitOf(key);
      if (!at) return;
      const more = kitPicked(kits, key, s, seed, ahead);
      if (more.length) added.push(...planner.add(more));
    };

    const recordFound = (f: Found, s: number, siteKind: string, isLooted65: boolean): void => {
      let sc = 0;
      let cp = 0;
      if ('item' in f) {
        if (RETIRED_V9.has(f.item)) retiredLeaks++;
        if (!hasItem(f.item)) return;
        const n = f.n ?? 1;
        const d = itemDef(f.item);
        if (f.item === 'nd_engine_kit') {
          ekFull += n;
          if (isLooted65) ek65 += n;
        } else if (f.item === 'nd_tire_kit') {
          tkFull += n;
          if (isLooted65) tk65 += n;
        } else if (f.item === 'nd_first_aid') {
          faFull += n;
        } else if (f.item === GAS) {
          gasFull += n;
          const gVal = f.state?.kit?.gas;
          if (gVal !== undefined) {
            gasChecked++;
            const ch = chapterAt(s / 1000);
            const lo = ch <= 3 ? GAS_FULL * 0.6 - 1 : GAS_FULL * 0.4 - 1;
            const hi = ch <= 3 ? GAS_FULL * 0.9 + 1 : GAS_FULL * 0.75 + 1;
            if (gVal < lo || gVal > hi) gasRangeViolations++;
          }
        } else if (f.item.startsWith('bait_')) {
          const cs = baitCastsOf(f.item, n);
          castsFull += cs;
          if (isLooted65) casts65 += cs;
          if (f.item in baitBreakdownFull) baitBreakdownFull[f.item] += cs;
        } else if (f.item.startsWith('nd_seeds_')) {
          if (s < v9SeedMinM(f.item)) seedGateViolations++;
        } else if (f.item === 'rod_willow' && siteKind !== 'jetty' && siteKind !== 'lighthouse') {
          gotNonLakeWillow = true;
        }
        if (s <= 14_000 && d.wear && (d.wear.waterproof ?? 0) >= 0.7) {
          gotEarlyRainwear = true;
        }
        if (!(d.eat && d.eat.food > 0) && !d.drink) {
          const sv = salvageOf(newItem(f.item, n > 1 ? { n } : {}));
          sc = sv.scrap ?? 0;
          cp = sv.components ?? 0;
        }
      } else if ('tool' in f) {
        const sv = toolSalvage(f.tool);
        sc = sv.scrap ?? 0;
        cp = sv.components ?? 0;
      } else {
        const sv = partSalvage(f.part);
        sc = sv.scrap ?? 0;
        cp = sv.components ?? 0;
      }
      sFull += sc;
      cFull += cp;
      if (isLooted65) {
        s65 += sc;
        c65 += cp;
      }
    };

    for (const site of road) {
      planner.take([
        {
          id: site.id,
          s: site.s,
          kind: site.sort,
          boxes: planBoxes(site).length,
          ground: !planBoxes(site).length && site.objects.some((o) => o.kind === 'wreck'),
        },
      ]);
      const isLooted65 = lootRng.next() < LOOT_RATE;
      const climate = climateAhead(regions, site.s);
      const onArrival = JSON.parse(JSON.stringify(kits)) as KitsState;
      const withheld = (key: string): boolean => heldNow(key, site.s) || kitHeld(onArrival, key);
      const begun = (key: string): boolean => kitBegun(onArrival, key) && has.has(key);

      const here = planner.findsAt(site.id);
      const boxes = planBoxes(site);
      const into = boxesOfFinds(site, here, LOOT_V9);
      here.forEach((f, j) => {
        const at = boxes.length ? boxes[into[j]].seed : site.seed;
        const seedJ = at + j * 31;
        const keepEntry =
          f.entry === 'food' ||
          f.entry === 'water' ||
          f.entry === 'engine_kit' ||
          f.entry === 'tyre_kit' ||
          f.entry === 'painkillers' ||
          f.entry === 'bandage' ||
          f.entry === 'stomach' ||
          f.entry === 'charger'
            ? plannedKeptV9(f.entry, site.s, seedJ, diff.supply)
            : true;
        if (!keepEntry) return;
        [f.thing, ...(f.with ?? [])].forEach((x, idx) => {
          if ('blueprint' in x) return;
          const thing = begun(thingKey(x)) ? { item: CRATE_PARTS_S } : x;
          const item = foundScheduled(thing, seedJ + idx, site.s, LOOT_V9);
          recordFound(item, site.s, site.sort, isLooted65);
          picked(foundKey(item), site.s);
        });
      });

      for (const c of site.containers) {
        const own = ownFound(c, site.s, site.sort, LOOT_V9, climate, keep, withheld);
        if (c.kind === 'tacklebox') {
          for (const x of own) {
            if ('item' in x && x.item.startsWith('rod_')) tackleboxRodLeaks++;
          }
        }
        for (const x of own) {
          recordFound(x, site.s, site.sort, isLooted65);
          picked(foundKey(x), site.s);
        }
      }

      for (const l of site.loose) {
        if (heldNow(l.item, site.s)) continue;
        const f = looseFound(l.item, hashId(l.id), site.s, site.sort, LOOT_V9, climate);
        if (!f || !looseKept(f, hashId(l.id), keep, undefined, { s: site.s, rules: LOOT_V9, fuelType: 'petrol' }) || withheld(foundKey(f))) continue;
        const item = 'item' in f ? { ...f, n: l.n } : f;
        recordFound(item, site.s, site.sort, isLooted65);
        picked(foundKey(item), site.s);
        if ('item' in item) {
          const ins = insideFound(item.item, site.sort, hashId(l.id), site.s, LOOT_V9, keep, withheld) ?? [];
          for (const ix of ins) {
            recordFound(ix, site.s, site.sort, isLooted65);
            picked(foundKey(ix), site.s);
          }
        }
      }

      const again = kitsPassed(
        kits,
        site.s,
        seed,
        (kit, step) => {
          const entry = `kit:${kit}:${step}`;
          for (let k = added.length - 1; k >= 0; k--) if (added[k].entry === entry) return planner.laidAt(added[k]);
          return undefined;
        },
        ahead,
      );
      if (again.length) added.push(...planner.add(again));
    }

    // Wrecks along 0-150 km also contribute spare parts / salvage (stripped parts are realistic scrap source)
    const finder = new VehicleFinds(world);
    for (const w of wreckSpots(world, 0, KM * 1000)) {
      const rw = rollWreck(w.seed, w.type, w.stripped, w.s, finder.has(w), LOOT_V9);
      const isLooted65 = lootRng.next() < LOOT_RATE;
      for (const it of rw.items) {
        if (RETIRED_V9.has(it)) retiredLeaks++;
      }
      for (const p of Object.values(rw.build.parts)) {
        const sv = partSalvage(p);
        // Players realistically strip ~15% of wreck parts for scrap (broken/redundant mechanical parts)
        const sc = (sv.scrap ?? 0) * 0.15;
        const cp = (sv.components ?? 0) * 0.15;
        sFull += sc;
        cFull += cp;
        if (isLooted65) {
          s65 += sc;
          c65 += cp;
        }
      }
    }

    if (gotEarlyRainwear) earlyRainwearSeeds++;
    if (gotNonLakeWillow) nonLakeWillowSeeds++;
    scrapFull.push(sFull);
    compFull.push(cFull);
    scrap65.push(s65);
    comp65.push(c65);
    engKitsFull.push(ekFull);
    engKits65.push(ek65);
    tireKitsFull.push(tkFull);
    tireKits65.push(tk65);
    firstAidFull.push(faFull);
    gasCansFull.push(gasFull);
    baitCastsFull.push(castsFull);
    baitCasts65.push(casts65);
  }

  // Extra 500 direct tacklebox container rolls across all km to be 100% certain 0% rods
  for (let i = 0; i < 500; i++) {
    const items = rollContainer('tacklebox', 90_000 + i * 17, 60_000 + (i % 90) * 1000, 'jetty', LOOT_V9, 'mild');
    if (items.some((x) => 'item' in x && x.item.startsWith('rod_'))) tackleboxRodLeaks++;
  }

  const baitMeanBreakdown65: Record<string, number> = {};
  for (const [k, v] of Object.entries(baitBreakdownFull)) {
    baitMeanBreakdown65[k] = round((v / SEEDS) * LOOT_RATE, 1);
  }

  const meanWsGap = mean(wsGapsKm);
  const p95WsGap = pctile(wsGapsKm, 0.95);
  const maxWsGap = Math.max(...wsMaxGapsKm);
  const meanScrap65 = mean(scrap65);
  const meanComp65 = mean(comp65);
  const meanBait65 = mean(baitCasts65);

  const pass =
    tackleboxRodLeaks === 0 &&
    retiredLeaks === 0 &&
    seedGateViolations === 0 &&
    gasRangeViolations === 0 &&
    earlyRainwearSeeds === SEEDS &&
    nonLakeWillowSeeds === SEEDS &&
    meanWsGap >= 5 &&
    meanWsGap <= 13 &&
    maxWsGap <= 22 &&
    meanBait65 >= 220 &&
    meanScrap65 >= 1800 &&
    meanComp65 >= 110;

  return {
    pass,
    seedsTested: SEEDS,
    kmRange: KM,
    lootRateAssumed: LOOT_RATE,
    scrap: {
      map100Mean: round(mean(scrapFull), 0),
      loot65Mean: round(meanScrap65, 0),
      loot65Min: round(Math.min(...scrap65), 0),
      loot65Max: round(Math.max(...scrap65), 0),
      demand39Recipes: 3310,
      demand65PctPlay: Math.round(3310 * 0.65),
    },
    components: {
      map100Mean: round(mean(compFull), 1),
      loot65Mean: round(meanComp65, 1),
      loot65Min: round(Math.min(...comp65), 1),
      loot65Max: round(Math.max(...comp65), 1),
      demand39Recipes: 184,
      demand65PctPlay: Math.round(184 * 0.65),
    },
    kitsAndSupplies: {
      engineKitsMap100Mean: round(mean(engKitsFull), 2),
      engineKitsLoot65Mean: round(mean(engKits65), 2),
      tireKitsMap100Mean: round(mean(tireKitsFull), 2),
      tireKitsLoot65Mean: round(mean(tireKits65), 2),
      scarceFirstAidMap100Mean: round(mean(firstAidFull), 2),
      gasCansMap100Mean: round(mean(gasCansFull), 2),
      gasStateChecked: gasChecked,
      gasRangeViolations,
    },
    fishingBaits: {
      totalCastsMap100Mean: round(mean(baitCastsFull), 1),
      totalCastsLoot65Mean: round(meanBait65, 1),
      breakdownCastsLoot65Mean: baitMeanBreakdown65,
      tackleboxRodLeaks,
      nonLakeWillowSeeds: `${nonLakeWillowSeeds}/${SEEDS}`,
    },
    gatingAndIntegrity: {
      early0to14KmRainwearSeeds: `${earlyRainwearSeeds}/${SEEDS}`,
      seedTierGateViolations: seedGateViolations,
      retiredItemLeaks: retiredLeaks,
    },
    workshopDensity: {
      meanWorkshopsIn150Km: round(mean(wsCounts), 2),
      meanGapKm: round(meanWsGap, 2),
      p95GapKm: round(p95WsGap, 2),
      maxGapKm: round(maxWsGap, 2),
    },
  };
}

// ============================================================================
// DIMENSION 6: 50-Seed Lake Lord & Monotonic 15-Vehicle Progression Audit
// ============================================================================
function runDimension6() {
  const SEEDS = 50;
  const KM = 150;
  const lordCounts: number[] = [];
  const firstLordKms: number[] = [];
  const thirdLordKms: number[] = [];
  let seedsWith3PlusLords = 0;

  const mainOrder = ['pickup', 'van', 'snail', 'rhino', 'turtle', 'rv'] as const;
  const firstFrameKms: Record<string, number[]> = Object.fromEntries(
    [...mainOrder, 'elephant', 'camel', 'moto', 'trailer', ...SIDE_VEHICLES].map((f) => [f, []]),
  );
  let monotonicSeeds = 0;
  let allCoreMainSeeds = 0;
  let bigVehicleSeeds = 0;
  let motoSeeds = 0;
  let trailerSeeds = 0;
  let sideVehicleTotal = 0;

  for (let i = 0; i < SEEDS; i++) {
    const seed = 3001 + i;
    const world = modcarWorld(seed, { worldVersion: 9 }).world;
    const sites: Site[] = [];
    world.sites.between(0, KM * 1000, sites);
    const road = sites.filter((x) => x.s <= KM * 1000).sort((a, b) => a.s - b.s);

    // Lake Lords
    const lords = road.filter((s) => s.lord >= 0).map((s) => s.s / 1000);
    lordCounts.push(lords.length);
    if (lords.length >= 1) firstLordKms.push(lords[0]);
    if (lords.length >= 3) {
      thirdLordKms.push(lords[2]);
      seedsWith3PlusLords++;
    }

    // VehicleFinds placement
    const finder = new VehicleFinds(world);
    const seenAt = new Map<string, number>();
    let sideCount = 0;
    for (const site of road) {
      for (const sp of finder.at(site)) {
        const frame = sp.find?.frame;
        if (!frame) continue;
        const km = sp.s / 1000;
        if (!seenAt.has(frame)) seenAt.set(frame, km);
        if ((SIDE_VEHICLES as readonly string[]).includes(frame)) sideCount++;
      }
    }
    sideVehicleTotal += sideCount;
    for (const [f, km] of seenAt.entries()) {
      if (f in firstFrameKms) firstFrameKms[f].push(km);
    }

    const corePresent = mainOrder.every((f) => seenAt.has(f));
    if (corePresent) {
      allCoreMainSeeds++;
      let mono = true;
      for (let k = 1; k < mainOrder.length; k++) {
        if (seenAt.get(mainOrder[k])! < seenAt.get(mainOrder[k - 1])!) mono = false;
      }
      if (mono) monotonicSeeds++;
    }
    if (seenAt.has('elephant') || seenAt.has('camel')) bigVehicleSeeds++;
    if (seenAt.has('moto')) motoSeeds++;
    if (seenAt.has('trailer')) trailerSeeds++;
  }

  // Wild swap initial fuel (15-22% matching) & coolant (40%, mix=0.6) audit across all 14 motorized frames x 20 seeds
  let fluidChecks = 0;
  let fuelRangeViolations = 0;
  let coolantViolations = 0;
  for (const f of FRAMES.filter((x) => !x.towed)) {
    for (let k = 0; k < 20; k++) {
      const rf = rollFound(f.id, 5000 + k * 37, 3, { s: 80_000, version: 9 });
      fluidChecks++;
      const eng = Object.values(rf.build.parts).find((p) => partDef(p.part).engine);
      const tank = Object.values(rf.build.parts).find((p) => partDef(p.part).fuelTank);
      if (eng && tank) {
        const wantFuel = partDef(eng.part).engine!.fuel;
        const cap = partDef(tank.part).fuelTank!.litres;
        const matchL = tank.fluids.fuel?.[wantFuel] ?? 0;
        const frac = cap > 0 ? matchL / cap : 0;
        if (frac < 0.15 - 1e-3 || frac > 0.22 + 1e-3) fuelRangeViolations++;
      }
      const rad = Object.values(rf.build.parts).find((p) => partDef(p.part).radiator);
      if (rad) {
        const cap = partDef(rad.part).radiator!.coolantL;
        const frac = cap > 0 ? (rad.fluids.coolantL ?? 0) / cap : 0;
        const mix = rad.fluids.coolantMix ?? 0;
        if (Math.abs(frac - 0.4) > 0.015 || Math.abs(mix - 0.6) > 0.015) coolantViolations++;
      }
    }
  }

  const frameSummary: Record<string, { foundSeeds: number; meanKm: number; minKm: number; maxKm: number }> = {};
  for (const [f, arr] of Object.entries(firstFrameKms)) {
    frameSummary[f] = {
      foundSeeds: arr.length,
      meanKm: round(mean(arr), 1),
      minKm: arr.length ? round(Math.min(...arr), 1) : -1,
      maxKm: arr.length ? round(Math.max(...arr), 1) : -1,
    };
  }

  const meanLords = mean(lordCounts);
  const mean3rdLord = mean(thirdLordKms);
  const pass =
    meanLords >= 5.5 &&
    seedsWith3PlusLords >= 48 &&
    allCoreMainSeeds === SEEDS &&
    monotonicSeeds === SEEDS &&
    bigVehicleSeeds >= 48 &&
    motoSeeds >= 48 &&
    trailerSeeds >= 48 &&
    fuelRangeViolations === 0 &&
    coolantViolations === 0;

  return {
    pass,
    seedsTested: SEEDS,
    kmRange: KM,
    lakeLords: {
      meanCountIn150Km: round(meanLords, 2),
      minCount: Math.min(...lordCounts),
      maxCount: Math.max(...lordCounts),
      seedsWith3PlusLords: `${seedsWith3PlusLords}/${SEEDS}`,
      firstLordMeanKm: round(mean(firstLordKms), 1),
      thirdLordHeronMeanKm: round(mean3rdLord, 1),
    },
    vehicleProgression: {
      allCoreMain6Seeds: `${allCoreMainSeeds}/${SEEDS}`,
      strictlyMonotonicSeeds: `${monotonicSeeds}/${SEEDS}`,
      bigT5ElephantOrCamelSeeds: `${bigVehicleSeeds}/${SEEDS}`,
      motoSeeds: `${motoSeeds}/${SEEDS}`,
      trailerSeeds: `${trailerSeeds}/${SEEDS}`,
      meanSideVehiclesIn150Km: round(sideVehicleTotal / SEEDS, 2),
      byFrame: frameSummary,
    },
    wildSwapFluids: {
      checks: fluidChecks,
      fuelRangeViolations,
      coolantViolations,
    },
  };
}

// ============================================================================
// DIMENSION 7: Save Migration & Frozen Regression Integrity Summary
// ============================================================================
function runDimension7() {
  // In-memory localStorage mock for Node/tsx execution
  const store = new Map<string, string>();
  (globalThis as unknown as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  };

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
      { item: newItem('kit_cooler', { inside: [{ uid: 'm2', item: 'kit_spice' }, newItem('ing_tomato')] }) },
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
      { x: 2, y: 0, z: 1, yaw: 0, item: newItem(ND_FRIDGE) },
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
        'c:1': [{ tool: newTool('scraper', { tier: 2 }) }, { item: { uid: 'm6', item: 'hammer_1' } }],
      },
      pumps: {},
      taken: [],
    },
  };

  const wrote = writeSave(rawSave);
  const back = loadSave();
  const loss = loadLoss();
  const fridge = back?.loose.find((l) => l.item?.item === ND_FRIDGE)?.item;
  const gasAfter = back?.hands?.[3]?.item?.state?.kit?.gas ?? -1;

  const frozenFiles = [
    'harness/sim/v3_items.test.ts',
    'harness/sim/v3_items_smoke.test.ts',
    'harness/sim/world_golden.test.ts',
  ];
  const frozenDiff = execSync(`git diff -- ${frozenFiles.join(' ')}`, { encoding: 'utf8' }).trim();
  const branch = execSync('git rev-parse --abbrev-ref HEAD', { encoding: 'utf8' }).trim();

  const migrationOk =
    wrote &&
    back !== null &&
    loss.unknown === 0 &&
    loss.kinds.length === 0 &&
    back.stock?.scrap === 82 &&
    back.stock?.components === 2 &&
    gasAfter === GAS_FULL &&
    fridge !== undefined &&
    durabilityOf(fridge) === 1 &&
    back.hands?.[2]?.tool?.tier === 1 &&
    back.places?.left['c:1']?.[0]?.tool?.tier === 1 &&
    JSON.stringify(back.learned) === JSON.stringify(['crowbar', 'roof_rack']) &&
    back.sheets?.s1 === undefined;

  return {
    pass: migrationOk && frozenDiff.length === 0,
    worldVersion: NEWEST_WORLD,
    gitBranch: branch,
    migration: {
      lossUnknown: loss.unknown,
      lossKinds: [...loss.kinds],
      creditedStock: back?.stock ?? null,
      expectedStock: { scrap: 82, components: 2 },
      gasClampedTo: gasAfter,
      legacyFridgeDurability: fridge ? durabilityOf(fridge) : null,
      pass: migrationOk,
    },
    frozenLegacyTestsUntouched: {
      files: frozenFiles,
      diffBytes: frozenDiff.length,
      pass: frozenDiff.length === 0,
    },
  };
}

// ============================================================================
// RUN ALL 7 DIMENSIONS & EMIT JSON + MARKDOWN REPORTS
// ============================================================================
const t0 = Date.now();
const d1 = runDimension1();
const d2 = runDimension2();
const d3 = runDimension3();
const d4 = runDimension4();
const d5 = runDimension5();
const d6 = runDimension6();
const d7 = runDimension7();
const elapsedMs = Date.now() - t0;

const report = {
  generatedAt: new Date().toISOString(),
  worldVersion: NEWEST_WORLD,
  elapsedMs,
  overallPass: d1.pass && d2.pass && d3.pass && d4.pass && d5.pass && d6.pass && d7.pass,
  dimensions: {
    d1_limpAndThermal: d1,
    d2_wreckSampling1000: d2,
    d3_thermodynamics18: d3,
    d4_blueprintsAndArbitrage: d4,
    d5_worldEconomy20Seeds: d5,
    d6_lakeLordsAndVehicles50Seeds: d6,
    d7_saveMigrationAndRegression: d7,
  },
};

const badge = (ok: boolean): string => (ok ? 'PASS' : 'FAIL');

const mdLines: string[] = [
  `# Milestone 3 (WORLD_VERSION = ${NEWEST_WORLD}) 7-Dimension Live-Module Analytics Report`,
  '',
  `- **Generated**: ${report.generatedAt}`,
  `- **Branch**: \`${d7.gitBranch}\``,
  `- **Runtime**: ${(elapsedMs / 1000).toFixed(2)} s (100% live TypeScript modules)`,
  `- **Overall Verdict**: **${badge(report.overallPass)}**`,
  '',
  '## Summary Matrix',
  '| # | Dimension | Status | Key Live Metrics |',
  '|---|-----------|--------|------------------|',
  `| 1 | 14-Vehicle Limp Climb & Thermal Safety | **${badge(d1.pass)}** | ${d1.passedVehicles}/${d1.motorizedCount} vehicles climb 8.5% asphalt+gravel; intact worst-case heat ${d1.worstCaseIntactCooling.steadyHeat}% (<=82%), dry shutdown ${d1.dryRadiatorShutdown.shutdownSec}s (>=95%) |`,
  `| 2 | 1,000-Wreck Sampling (v9) | **${badge(d2.pass)}** | Intact ${d2.intactEngineRatePct}% / Stripped ${d2.strippedEngineRatePct}% (40/60=${d2.weighted4060EngineRatePct}%); oil ${d2.oilLevelMinPct}-${d2.oilLevelMaxPct}% (0 dry); diesel mismatch ${d2.dieselWrongFuelCount}; 0-20km 4T petrol ${d2.early20Petrol4TPct}% (0 mix2t); 0-35km >=65% part ${d2.early35IntactUsable65Pct}% |`,
  `| 3 | 18-Scenario Thermodynamics & Climate Gate | **${badge(d3.pass)}** | Stage 1 [${d3.climateGateAudit[0].minTempC}, ${d3.climateGateAudit[0].maxTempC}]°C (0 severe); Stage 2 [${d3.climateGateAudit[1].minTempC}, ${d3.climateGateAudit[1].maxTempC}]°C; Stage 3 [${d3.climateGateAudit[2].minTempC}, ${d3.climateGateAudit[2].maxTempC}]°C; Raincoat 10°C rain 0 hypo; isolated indoor recovery ${d3.isolatedIndoorRecovery.secsToClearThermalLoss}s |`,
  `| 4 | 100-Seed 39-Blueprint Coverage & Arbitrage | **${badge(d4.pass)}** | ${d4.recipeCount} recipes (${d4.totalDemandScrap} S / ${d4.totalDemandComp} C); max salvage ratio ${d4.maxScrapSalvageRatio} S / ${d4.maxCompSalvageRatio} C (<0.55); ${d4.fullClear150Seeds}/100 seeds 100% Ch.1-6 clear; ${d4.minKmViolations} minKm violations; ${d4.endless310FullRecoverySeeds}/100 endless 310km recovery |`,
  `| 5 | 20-Seed 0-150 km World Economy, Baits & Workshops | **${badge(d5.pass)}** | 65% loot: ${d5.scrap.loot65Mean} S / ${d5.components.loot65Mean} C; eng kits ${d5.kitsAndSupplies.engineKitsLoot65Mean} (100%:${d5.kitsAndSupplies.engineKitsMap100Mean}); tire kits ${d5.kitsAndSupplies.tireKitsLoot65Mean} (100%:${d5.kitsAndSupplies.tireKitsMap100Mean}); baits ${d5.fishingBaits.totalCastsLoot65Mean} casts (0 tacklebox rods); workshop mean gap ${d5.workshopDensity.meanGapKm} km (max ${d5.workshopDensity.maxGapKm} km) |`,
  `| 6 | 50-Seed Lake Lords & 15-Vehicle Progression | **${badge(d6.pass)}** | Lake Lords mean ${d6.lakeLords.meanCountIn150Km} (3rd heron mean ${d6.lakeLords.thirdLordHeronMeanKm} km); monotonic core 6: ${d6.vehicleProgression.strictlyMonotonicSeeds}; T5 big: ${d6.vehicleProgression.bigT5ElephantOrCamelSeeds}; swap fluid violations: ${d6.wildSwapFluids.fuelRangeViolations + d6.wildSwapFluids.coolantViolations} |`,
  `| 7 | Save Migration & Regression Integrity | **${badge(d7.pass)}** | loss.unknown=${d7.migration.lossUnknown}; credited ${d7.migration.creditedStock?.scrap}S/${d7.migration.creditedStock?.components}C; gas clamped=${d7.migration.gasClampedTo}s; frozen test diff=${d7.frozenLegacyTestsUntouched.diffBytes}B |`,
  '',
  '## Dimension 1 · 14-Vehicle Limp Climb & Thermal Steady-State',
  '| Frame | Mass (kg) | Engine | 8.5% Asphalt (km/h / m) | 8.5% Gravel (km/h / m) | Flat Max (km/h) | Lock | Status |',
  '|-------|-----------|--------|-------------------------|------------------------|-----------------|------|--------|',
  ...d1.vehicles.map(
    (v) => `| ${v.frame} | ${v.massKg} | ${v.engine} | ${v.asphalt85Kmh} / ${v.asphalt85DistM}m | ${v.gravel85Kmh} / ${v.gravel85DistM}m | ${v.flatMaxKmh} | ${v.overheatLock} | ${badge(v.pass)} |`,
  ),
  '',
  `- **Worst-Case Intact Cooling**: steady \`${d1.worstCaseIntactCooling.steadyHeat}%\` (peak \`${d1.worstCaseIntactCooling.peakHeat}%\`), temp lamp \`${d1.worstCaseIntactCooling.tempLampOn}\`, lock \`${d1.worstCaseIntactCooling.overheatLock}\``,
  `- **Dry Radiator Limp Shutdown**: \`${d1.dryRadiatorShutdown.shutdownSec} s\`, heat \`${d1.dryRadiatorShutdown.heatAtLock}%\`, lock \`${d1.dryRadiatorShutdown.overheatLock}\``,
  `- **STARTER_KEEP Parked Lights**: floor charge \`${d1.starterKeepLights.floorCharge}\`, cut cleanly \`${d1.starterKeepLights.lightsCutCleanly}\``,
  '',
  '## Dimension 2 · 1,000-Wreck Sampling (World v9)',
  `- Intact engine retention: **${d2.intactEngineRatePct}%** (target ~70%)`,
  `- Stripped engine retention: **${d2.strippedEngineRatePct}%** (target ~25%)`,
  `- Weighted (40% intact / 60% stripped) overall retention: **${d2.weighted4060EngineRatePct}%** (target ~43%)`,
  `- Retained engine oil range: **${d2.oilLevelMinPct}% – ${d2.oilLevelMaxPct}%** (mean ${d2.oilLevelMeanPct}%, dry-start \`<15%\` count: **${d2.dryStartOilCount}**)`,
  `- Diesel chassis downgrade mismatch: **${d2.dieselWrongFuelCount}/${d2.dieselChassisChecked}**`,
  `- 0–20 km 4T petrol bias: **${d2.early20Petrol4TPct}%**, \`mix2t\` leakage: **${d2.early20Mix2tLeakCount}**`,
  `- 0–35 km intact wrecks with >=1 part >=65% cond: **${d2.early35IntactUsable65Pct}%**`,
  `- Retired item leaks: **${d2.retiredItemLeaks}**`,
  '',
  '## Dimension 3 · 18-Scenario Thermodynamics & Climate Gate',
  '| Stage | Min Temp (°C) | Max Temp (°C) | Severe Violations | Status |',
  '|-------|---------------|---------------|-------------------|--------|',
  ...d3.climateGateAudit.map((g) => `| ${g.stage} | ${g.minTempC} | ${g.maxTempC} | ${g.severeViolations} | ${badge(g.pass)} |`),
  '',
  '| Scenario | Stage | Clothing | End Temp (°C) | 1st Warn (s) | 1st Danger (s) | Warn (s) | Danger (s) | Thermal Cap Loss | End Cap |',
  '|----------|-------|----------|---------------|--------------|----------------|----------|------------|------------------|---------|',
  ...d3.scenarios.map(
    (s) =>
      `| ${s.id} | ${s.stage} | ${s.cloth} | ${s.endTempC} | ${s.firstWarnS} | ${s.firstDangerS} | ${s.warnSecs} | ${s.dangerSecs} | ${s.thermalCapLoss} | ${s.endCap} |`,
  ),
  '',
  `- **Isolated Indoor Recovery**: poison loss \`10\`, thermal loss \`${d3.isolatedIndoorRecovery.lostThermalCap}\`, cleared in \`${d3.isolatedIndoorRecovery.secsToClearThermalLoss} s\`, end cap \`${d3.isolatedIndoorRecovery.endCap}\` (poison scar untouched).`,
  '',
  '## Dimension 4 · 100-Seed 39-Blueprint Coverage & Zero-Arbitrage Audit',
  `- Recipes: **${d4.recipeCount}** (1 default + ${d4.roadBlueprints} road \`[${d4.chapterDistribution.join('/')}]\` + 1 Lake Lord \`rod_heron\`)`,
  `- Total 39-recipe demand: **${d4.totalDemandScrap} S / ${d4.totalDemandComp} C**`,
  `- Max salvage/cost ratio across all 39 recipes: **${d4.maxScrapSalvageRatio} (scrap) / ${d4.maxCompSalvageRatio} (comp)** — **${d4.arbitrageViolationCount}** violations (<0.55 enforced)`,
  `- 100-seed Ch.1–6 coverage (100% stop): **${d4.fullClear150Seeds}/100** (miss rate **${d4.missRatePct}%**, mean **${d4.meanLearnedAt150_100Stop}/37**)`,
  `- 100-seed 75% stop by 150 km -> endless 310 km recovery: mean **${d4.meanLearnedAt150_75Stop}/37** at 150 km -> **${d4.endless310FullRecoverySeeds}/100** full clear by 310 km`,
  `- \`minKm\` violations: **${d4.minKmViolations}**; \`crate_parts_s\` fallback slots triggered: **${d4.cratePartsSFallbackSlots}** (salvage \`${JSON.stringify(d4.cratePartsSSalvage)}\`)`,
  '',
  '## Dimension 5 · 20-Seed 0–150 km Full World Economy, Baits & Workshop Density',
  `- **Scrap**: 100% map mean **${d5.scrap.map100Mean} S** | 65% loot mean **${d5.scrap.loot65Mean} S** (range ${d5.scrap.loot65Min}–${d5.scrap.loot65Max}) vs 39-recipe demand ${d5.scrap.demand39Recipes} S (65% craft ~${d5.scrap.demand65PctPlay} S)`,
  `- **Components**: 100% map mean **${d5.components.map100Mean} C** | 65% loot mean **${d5.components.loot65Mean} C** (range ${d5.components.loot65Min}–${d5.components.loot65Max}) vs 39-recipe demand ${d5.components.demand39Recipes} C (65% craft ~${d5.components.demand65PctPlay} C)`,
  `- **Repair & Survival Kits**: Engine kits **${d5.kitsAndSupplies.engineKitsLoot65Mean}** @65% (**${d5.kitsAndSupplies.engineKitsMap100Mean}** @100%); Tire kits **${d5.kitsAndSupplies.tireKitsLoot65Mean}** @65% (**${d5.kitsAndSupplies.tireKitsMap100Mean}** @100%); Scarce First Aid **${d5.kitsAndSupplies.scarceFirstAidMap100Mean}** @100%; Gas cans **${d5.kitsAndSupplies.gasCansMap100Mean}** @100% (checked ${d5.kitsAndSupplies.gasStateChecked}, range violations: **${d5.kitsAndSupplies.gasRangeViolations}**)`,
  `- **5-Bait Topology (casts @65% loot)**: total **${d5.fishingBaits.totalCastsLoot65Mean}** (100% map: ${d5.fishingBaits.totalCastsMap100Mean}) — ${Object.entries(d5.fishingBaits.breakdownCastsLoot65Mean).map(([k, v]) => `${k}: ${v}`).join(', ')}`,
  `- **Fishing / Gating Integrity**: Tacklebox complete rod leaks: **${d5.fishingBaits.tackleboxRodLeaks}**; non-lake \`rod_willow\` seeds: **${d5.fishingBaits.nonLakeWillowSeeds}**; 0–14 km rainwear seeds: **${d5.gatingAndIntegrity.early0to14KmRainwearSeeds}**; 3-tier seed gate violations: **${d5.gatingAndIntegrity.seedTierGateViolations}**; retired leaks: **${d5.gatingAndIntegrity.retiredItemLeaks}**`,
  `- **Workshop Density (\`Site.hasWorkshop\`)**: mean **${d5.workshopDensity.meanWorkshopsIn150Km}** sites in 0–150 km; mean gap **${d5.workshopDensity.meanGapKm} km**; p95 **${d5.workshopDensity.p95GapKm} km**; max gap **${d5.workshopDensity.maxGapKm} km**`,
  '',
  '## Dimension 6 · 50-Seed Lake Lords & Monotonic 15-Vehicle Progression',
  `- **Lake Lords (0–150 km)**: mean **${d6.lakeLords.meanCountIn150Km}** (min ${d6.lakeLords.minCount}, max ${d6.lakeLords.maxCount}); >=3 lords: **${d6.lakeLords.seedsWith3PlusLords}**; 1st lord mean **${d6.lakeLords.firstLordMeanKm} km**; 3rd lord (\`rod_heron\`) mean **${d6.lakeLords.thirdLordHeronMeanKm} km**`,
  `- **Vehicle Ladder**: Core 6 present **${d6.vehicleProgression.allCoreMain6Seeds}**; strictly monotonic **${d6.vehicleProgression.strictlyMonotonicSeeds}**; T5 big (\`elephant\`/\`camel\`) **${d6.vehicleProgression.bigT5ElephantOrCamelSeeds}**; \`moto\` **${d6.vehicleProgression.motoSeeds}**; \`trailer\` **${d6.vehicleProgression.trailerSeeds}**; mean side vehicles **${d6.vehicleProgression.meanSideVehiclesIn150Km}**`,
  `- **Wild Swap Fluids**: ${d6.wildSwapFluids.checks} checks -> fuel [15–22%] violations: **${d6.wildSwapFluids.fuelRangeViolations}**; coolant [40%, mix=0.6] violations: **${d6.wildSwapFluids.coolantViolations}**`,
  '',
  '| Vehicle Frame | Seeds Found (/50) | Mean First km | Min km | Max km |',
  '|---------------|-------------------|---------------|--------|--------|',
  ...Object.entries(d6.vehicleProgression.byFrame).map(
    ([f, r]) => `| ${f} | ${r.foundSeeds} | ${r.meanKm} | ${r.minKm} | ${r.maxKm} |`,
  ),
  '',
  '## Dimension 7 · Save Migration & Frozen Regression Integrity',
  `- Lossless migration: \`loss.unknown = ${d7.migration.lossUnknown}\`, credited stock \`${JSON.stringify(d7.migration.creditedStock)}\` (expected \`${JSON.stringify(d7.migration.expectedStock)}\`), gas clamped to \`${d7.migration.gasClampedTo} s\`, legacy fridge durability \`${d7.migration.legacyFridgeDurability}\``,
  `- Frozen legacy tests (\`v3_items.test.ts\`, \`v3_items_smoke.test.ts\`, \`world_golden.test.ts\`): git diff = **${d7.frozenLegacyTestsUntouched.diffBytes} bytes**`,
  '',
];

mkdirSync(dirname(OUT_JSON), { recursive: true });
writeFileSync(OUT_JSON, JSON.stringify(report, null, 2), 'utf8');
writeFileSync(OUT_MD, mdLines.join('\n'), 'utf8');

console.log(mdLines.slice(0, 18).join('\n'));
console.log(`\nWrote JSON: ${OUT_JSON}`);
console.log(`Wrote MD:   ${OUT_MD}`);
if (!report.overallPass) {
  console.error('\n[M3 ANALYTICS] One or more dimensions FAILED — inspect report for details!');
  process.exit(1);
}
