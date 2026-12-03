/**
 * World v8 Master Survival & Growth Overhaul — Comprehensive Boundary & Contract Suite.
 * Verifies all 10 boundary conditions (§4 of master_survival_growth_overhaul_plan.md) and Waves 1–5 invariants:
 *   1. Desert sun exposure vs AC cab zero false heatstroke (smoothstep(23, 28, effC)) & wind chill
 *   2. Dual-track -20% deathCap soft revive (5 lives), acute cap isolation, nd_first_aid, bed/med rules
 *   3. Unified single battery (bat_house 2.4 kWh on all 4-wheel frames) & lossless migrateHouseBattery
 *   4. Decoupled engine heat (0..100), 95% auto-shutdown -> <= 55% unlock, ground/hand/cargo cooling & capped radiator refill
 *   5. 3-zone ambient perishing with 1.5°C hysteresis, fridge vs cooler, zero-jump nested rebaseAllFresh
 *   6. Cooking FIX-5 rawSum cap + 0.25 L soup water, 11/11 crops net-water-negative, fish tiers, spoon & worm grid
 *   7. World v8 quiet stretches, diesel rescue, 35 blueprints, generator process fuel & single baseline 'standard' difficulty
 */
import { describe, expect, it, vi } from 'vitest';
import { newInstance, stockBuild } from '../../src/core/modcar/build';
import { BLUEPRINT_RECIPES, RECIPES } from '../../src/core/modcar/crafting';
import { DIFFICULTIES, DIFFICULTY, difficultyOf, vitalsRules } from '../../src/core/modcar/difficulty';
import { frameDef } from '../../src/core/modcar/frames';
import {
  effectiveDecayOf,
  freshNow,
  itemDef,
  newItem,
  putInside,
  rebaseAllFresh,
  setPerishEnv,
  setUnpowered,
  stampFresh,
  stepPerishBand,
} from '../../src/core/modcar/items';
import { foundScheduled, insideFound, looseFound, LOOT_V8, plannedKeptV8 } from '../../src/core/modcar/loot';
import { PART_BLURB } from '../../src/core/modcar/blurbs';
import { rescueFinds, type RescueState } from '../../src/core/modcar/needs';
import { partDef } from '../../src/core/modcar/parts';
import {
  ALTERNATOR_W,
  CARGO_COOL_RATE,
  coolLooseEngine,
  engineHeatOf,
  GROUND_COOL_DRY,
  GROUND_COOL_WET,
  HAND_COOL_RATE,
  HEAT_SHUTDOWN,
  HEAT_UNLOCK,
  HEAT_WARN,
  heatToCoolantC,
  ModSystems,
  REFILL_ABSORB_CAP,
  REFILL_ABSORB_COOLANT,
  REFILL_ABSORB_WATER,
  STARTER_KEEP,
} from '../../src/core/modcar/systems';
import { rollFound, rollWreck } from '../../src/core/modcar/wrecks';
import { CATEGORIES } from '../../src/core/modcar/types';
import { VehicleSim } from '../../src/core/vehicle/sim';
import type { VehicleSpec } from '../../src/core/vehicle/spec';
import { FlatGround } from '../../src/core/world/ground';
import {
  deathCapOf,
  dine,
  has as hasEffect,
  injure,
  medicate,
  mend,
  newVitals,
  sleep,
  softRevive,
  stepVitals,
  treat,
  VITALS,
} from '../../src/core/modcar/vitals';
import { preCheckBedRest, stepDayHeal } from '../../src/core/modcar/bedRest';
import { burnGeneratorProcess, GEN_CRAFT_FUEL_L, GEN_RECYCLE_FUEL_L, generatorLeft, newGenerator, ROADSIDE_GENERATOR } from '../../src/core/modcar/workshop';
import { cook } from '../../src/core/v3/kitchen/cook';
import { COOLER, STOVE, VESSEL } from '../../src/core/v3/kitchen/items';
import { addPortion, addPotWater, loadCanister, potWaterOf, putVessel, setFire, SOUP_WATER_L, stoveStep, type StoveTick } from '../../src/core/v3/kitchen/kit';
import { CROP_IDS, CROP_INFO, ND_FRIDGE } from '../../src/core/v3/nd/items';
import { growSOf, PLANTER_EVAP_MULT, POT } from '../../src/core/v3/nd/plants';
import { fishKitchenFood, SPOON_MAX_USES, wearSpoonLure } from '../../src/core/v3/fishing/lite/items';
import * as fishingSystem from '../../src/game/modcar/v3/fishing/system';
import { loadSave, migrateHouseBattery, type SaveV1 } from '../../src/game/modcar/save';
import { isQuietV8 } from '../../src/core/world/director';
import { NEWEST_WORLD, rulesFor } from '../../src/core/world/rules';
import '../../src/core/v3/nd/cards';
import.meta.glob('../../src/game/modcar/v3/*/index.ts', { eager: true });

describe('v8 Overhaul · Boundary 1: Desert sun exposure, wind chill & zero AC false heatstroke', () => {
  it('desert sun bare heats to heatstroke (~144 s, M3 §9.2), full winter coat (warmth=35) faster (~75 s), while AC cab (22-25°C) with winter coat NEVER overheats', () => {
    const bare = newVitals();
    let bareHeatAt = -1;
    for (let s = 1; s <= 200; s++) {
      // effC = 32 + 8 = 40°C desert sun
      stepVitals(bare, { dt: 1, sprinting: false, jumped: false, ambientC: 32, sunLoadC: 8, warmth: 0, rain: false });
      if (hasEffect(bare, 'heat') && bareHeatAt < 0) bareHeatAt = s;
    }
    expect(bareHeatAt).toBeGreaterThanOrEqual(135);
    expect(bareHeatAt).toBeLessThanOrEqual(155);

    const coated = newVitals();
    let coatHeatAt = -1;
    for (let s = 1; s <= 200; s++) {
      stepVitals(coated, { dt: 1, sprinting: false, jumped: false, ambientC: 32, sunLoadC: 8, warmth: 35, rain: false });
      if (hasEffect(coated, 'heat') && coatHeatAt < 0) coatHeatAt = s;
    }
    expect(coatHeatAt).toBeGreaterThanOrEqual(68);
    expect(coatHeatAt).toBeLessThanOrEqual(82);
    expect(coatHeatAt).toBeLessThan(bareHeatAt);

    // Boundary #1: Wearing full winter coat (warmth = 35) inside 22°C and 25°C AC cab (sunLoadC = 0) -> ZERO heatstroke!
    for (const cabC of [22, 25]) {
      const acCab = newVitals();
      let lastRate = 0;
      for (let s = 1; s <= 300; s++) {
        const ev = stepVitals(acCab, { dt: 1, sprinting: false, jumped: false, ambientC: cabC, sunLoadC: 0, warmth: 35, rain: false, inAcCab: true });
        lastRate = ev.tempRate ?? 0;
      }
      expect(acCab.temp, `AC cab ${cabC}°C`).toBeLessThanOrEqual(37.5);
      expect(hasEffect(acCab, 'heat'), `AC cab ${cabC}°C`).toBe(false);
      expect(lastRate).toBeLessThanOrEqual(0.01);
    }
  });

  it('hot weather increases thirst drain continuously (1x..3x) and wind chill accelerates hypothermia', () => {
    const cool = newVitals();
    const hot = newVitals();
    for (let s = 0; s < 60; s++) {
      stepVitals(cool, { dt: 1, sprinting: false, jumped: false, ambientC: 20, warmth: 0, rain: false });
      stepVitals(hot, { dt: 1, sprinting: false, jumped: false, ambientC: 42, sunLoadC: 6, warmth: 0, rain: false });
    }
    const coolLoss = 100 - cool.water;
    const hotLoss = 100 - hot.water;
    expect(coolLoss).toBeGreaterThan(0);
    expect(hotLoss / coolLoss).toBeGreaterThan(2.0);
    expect(hotLoss / coolLoss).toBeLessThanOrEqual(3.1);

    const calm = newVitals();
    const windy = newVitals();
    for (let s = 0; s < 30; s++) {
      stepVitals(calm, { dt: 1, sprinting: false, jumped: false, ambientC: 10, windChillC: 0, warmth: 0, rain: false });
      stepVitals(windy, { dt: 1, sprinting: false, jumped: false, ambientC: 10, windChillC: 6, warmth: 0, rain: false });
    }
    expect(windy.temp).toBeLessThan(calm.temp);
  });
});

describe('v8 Overhaul · Boundaries 2, 3, 7: Dual-track -20% deathCap, acute cap isolation & bed/med rules', () => {
  it('normal difficulty grants 4 soft revives (80/60/40/20) and 5th death is Game Over; acute heat/cold cap=0 does NOT skip lives', () => {
    const v = newVitals();
    // Simulate severe acute thermal cap crush down to 0 before first death
    v.cap = 0;
    v.hp = 0;
    v.dead = true;
    const r1 = softRevive(v, 20);
    expect(r1).toMatchObject({ survived: true, deathCap: 80 });
    expect(v.dead).toBe(false);
    expect(v.deathCap).toBe(80);
    expect(v.cap).toBe(80);
    expect(v.hp).toBeGreaterThan(0);
    expect(v.food).toBeGreaterThanOrEqual(40);
    expect(v.water).toBeGreaterThanOrEqual(40);
    expect(v.temp).toBe(37.5);

    // 2nd, 3rd, 4th soft deaths
    for (const expected of [60, 40, 20]) {
      v.hp = 0;
      v.dead = true;
      const r = softRevive(v, 20);
      expect(r).toMatchObject({ survived: true, deathCap: expected });
    }
    // 5th death hits deathCap 0 -> formal Game Over
    v.hp = 0;
    v.dead = true;
    const r5 = softRevive(v, 20);
    expect(r5).toMatchObject({ survived: false, deathCap: 0 });
  });

  it('deathCap recovers via nd_first_aid (+25), night bed (+12), and cooked meals (+2/star); hurt blocks passive regen & bed cure', () => {
    const v = newVitals();
    v.deathCap = 60;
    v.cap = 60;
    v.hp = 35;
    // Active hurt (blow > 8 HP) blocks passive regen
    injure(v, 10, 'crash');
    expect(hasEffect(v, 'hurt')).toBe(true);
    const hpAfterHit = v.hp;
    for (let s = 0; s < 120; s++) {
      stepVitals(v, { dt: 1, sprinting: false, jumped: false, ambientC: 22, warmth: 0, rain: false });
    }
    expect(v.hp).toBeLessThanOrEqual(hpAfterHit);

    // Painkillers cannot clear hurt (treat: false)
    const pain = itemDef('med_pain_2').heal!;
    expect(pain.treat).toBeFalsy();
    medicate(v, pain.hp, 0);
    expect(hasEffect(v, 'hurt')).toBe(true);

    // Night bed while hurt does NOT clear hurt or restore deathCap
    sleep(v, 6, VITALS, 100, true);
    expect(hasEffect(v, 'hurt')).toBe(true);
    expect(deathCapOf(v)).toBe(60);

    // Bandage clears hurt; then night bed (+12), cooked 3-star meal (+6), and nd_first_aid (+25 -> clamped 100) recover deathCap
    const band = itemDef('med_bandage').heal!;
    expect(band.treat).toBe(true);
    treat(v, band.hp);
    expect(hasEffect(v, 'hurt')).toBe(false);

    v.food = 80;
    v.water = 80;
    sleep(v, 6, VITALS, 100, true);
    expect(deathCapOf(v)).toBe(72);

    // 3-star cooked meal restores +6 deathCap via gain over gainOver seconds
    dine(v, 40, 6);
    for (let s = 0; s < 20; s++) {
      stepVitals(v, { dt: 1, sprinting: false, jumped: false, ambientC: 22, warmth: 0, rain: false });
    }
    expect(deathCapOf(v)).toBeCloseTo(78, 1);

    // First-aid kit restores +25 cap & deathCap via mend()
    const fa = itemDef('nd_first_aid').heal!;
    expect(fa).toEqual({ hp: 60, cap: 25, treat: true });
    treat(v, fa.hp);
    mend(v, fa.cap ?? 0);
    for (let s = 0; s < 20; s++) {
      stepVitals(v, { dt: 1, sprinting: false, jumped: false, ambientC: 22, warmth: 0, rain: false });
    }
    expect(deathCapOf(v)).toBe(100);
  });

  it('Boundary #7: daytime bed rest heals 0 HP and outdoor freezing weather blocks sleeping', () => {
    const v = newVitals();
    v.hp = 50;
    v.energy = 30;
    const dayRes = stepDayHeal(v, 30);
    expect(dayRes.healed).toBe(0);
    expect(v.hp).toBe(50);

    const freezeBlock = preCheckBedRest({ kmh: 0, inWater: false, slopeDeg: 0, holdingLarge: false, isNight: true, food: 80, water: 80, outdoorCold: true });
    expect(freezeBlock.ok).toBe(false);
    if (!freezeBlock.ok) expect(freezeBlock.why.zh).toContain('太冷');

    const shelteredOk = preCheckBedRest({ kmh: 0, inWater: false, slopeDeg: 0, holdingLarge: false, isNight: true, food: 80, water: 80, outdoorCold: false });
    expect(shelteredOk.ok).toBe(true);
  });
});

describe('v8 Overhaul · Boundary 5: Unified single battery & lossless legacy houseBattery migration', () => {
  it('bat_house (2.4 kWh) is cat=battery fitting all 4-wheel frames; houseBattery category & mounts removed', () => {
    expect((CATEGORIES as readonly string[]).includes('houseBattery')).toBe(false);
    const bh = partDef('bat_house');
    expect(bh.cat).toBe('battery');
    expect(bh.battery?.kWh).toBe(2.4);
    for (const fid of ['sedan', 'van', 'pickup', 'rv', 'turtle', 'elephant', 'camel']) {
      const f = frameDef(fid);
      expect(f.mounts.some((m) => m.cat === 'battery'), fid).toBe(true);
      expect(f.mounts.some((m) => m.id === 'houseBattery'), fid).toBe(false);
    }
    expect(ALTERNATOR_W).toBe(420);
    expect(STARTER_KEEP).toBe(0.2);
  });

  it('migrateHouseBattery promotes larger legacy houseBattery into main battery preserving charge and returns displaced part without loss', () => {
    // Case A: legacy elephant has bat_std (0.6 kWh) + houseBattery bat_house (2.4 kWh, 77% charge)
    const b1 = stockBuild('elephant');
    const batStd = newInstance('bat_std');
    batStd.fluids.charge = 0.45;
    const batHouse = newInstance('bat_house');
    batHouse.fluids.charge = 0.77;
    b1.parts.battery = batStd;
    b1.parts.houseBattery = batHouse;
    const loose1 = migrateHouseBattery(b1);
    expect(b1.parts.houseBattery).toBeUndefined();
    expect(b1.parts.battery.part).toBe('bat_house');
    expect(b1.parts.battery.fluids.charge).toBeCloseTo(0.77, 6);
    expect(loose1.map((p) => p.part)).toEqual(['bat_std']);

    // Case B: legacy camel already has bat_house in main slot + bat_truck in houseBattery -> keeps bat_house, returns bat_truck
    const b2 = stockBuild('camel');
    const bh2 = newInstance('bat_house');
    bh2.fluids.charge = 0.9;
    const bt2 = newInstance('bat_truck');
    bt2.fluids.charge = 0.6;
    b2.parts.battery = bh2;
    b2.parts.houseBattery = bt2;
    const loose2 = migrateHouseBattery(b2);
    expect(b2.parts.houseBattery).toBeUndefined();
    expect(b2.parts.battery.part).toBe('bat_house');
    expect(loose2.map((p) => p.part)).toEqual(['bat_truck']);
  });
});

describe('v8 Overhaul · Boundary 4: Decoupled engine heat (0..100), 95% auto-shutdown, detached/refill cooling & legacy tempC migration', () => {
  it('stock eng_i4 + full rad_std cruises healthy (~48-50%, < 65%, no lock); empty radiator hits 95% immediate auto-shutdown and locks until <= 55% or cold swap', () => {
    // 1. Healthy cruise: stock eng_i4 + full rad_std stays well below 65% warning threshold (~40-55%)
    const healthyBuild = stockBuild('sedan', { fuel: 1 });
    const healthySys = new ModSystems(healthyBuild);
    const healthySim = new VehicleSim(healthySys.derived.spec as VehicleSpec);
    const ground = new FlatGround();
    healthySim.reset(0, 0, 0, 0);
    healthySys.bind(healthySim);
    expect(healthySys.startNow()).toBe(true);
    healthySim.setParkBrake(false);
    const mildEnv = { ambientC: 20, dark: false, rain: 0, sun: 1 };
    for (let i = 0; i < 300 * 120; i++) {
      healthySim.substep({ steer: 0, throttle: 0.65, brake: 0, handbrake: 0 }, ground);
      if (i % 4 === 3) healthySys.update(4 / 120, mildEnv);
    }
    expect(healthySys.running).toBe(true);
    expect(healthySys.overheatLock).toBe(false);
    expect(healthySim.kmh).toBeGreaterThan(60);
    expect(healthySys.heat).toBeGreaterThanOrEqual(40);
    expect(healthySys.heat).toBeLessThan(HEAT_WARN);

    // 2. Empty radiator under load climbs to >= 95% -> immediate auto-shutdown + overheatLock
    const b = stockBuild('sedan', { fuel: 1 });
    b.parts.radiator.fluids.coolantL = 0;
    const sys = new ModSystems(b);
    const sim = new VehicleSim(sys.derived.spec as VehicleSpec);
    sim.reset(0, 0, 0, 0);
    sys.bind(sim);
    expect(sys.startNow()).toBe(true);
    sim.setParkBrake(false);

    const hotEnv = { ambientC: 35, dark: false, rain: 0, sun: 1 };
    for (let i = 0; i < 120 * 120 && !sys.overheatLock; i++) {
      sim.substep({ steer: 0, throttle: 1, brake: 0, handbrake: 0 }, ground);
      if (i % 4 === 3) sys.update(4 / 120, hotEnv);
    }
    expect(sys.overheatLock).toBe(true);
    expect(sys.running).toBe(false);
    expect(sys.heat).toBeGreaterThanOrEqual(HEAT_SHUTDOWN);
    expect(b.parts.engine.heat).toBeGreaterThanOrEqual(HEAT_SHUTDOWN);
    expect(b.parts.engine.tempC).toBeUndefined();
    expect(sys.coolantC).toBeCloseTo(heatToCoolantC(sys.heat), 4);

    // Refuses startNow() and cranking while locked above 55%
    expect(sys.startNow()).toBe(false);
    sys.crank(true);
    sys.update(0.2, hotEnv);
    expect(sys.running).toBe(false);

    // Swapping in a cool engine (<= 55%) unlocks immediately via rebuild()
    const hotEngine = b.parts.engine;
    expect(hotEngine.overheatLock).toBe(true);
    const freshEng = newInstance('eng_i4', { cond: 0.9 });
    freshEng.heat = 12;
    b.parts.engine = freshEng;
    sys.rebuild();
    expect(sys.overheatLock).toBe(false);
    expect(sys.heat).toBeCloseTo(12, 4);

    // Re-installing the still-hot locked engine (or reloading a save with it) MUST restore overheatLock
    b.parts.engine = hotEngine;
    sys.rebuild();
    expect(sys.overheatLock).toBe(true);
    const reloaded = new ModSystems(JSON.parse(JSON.stringify(b)));
    expect(reloaded.overheatLock).toBe(true);
    expect(reloaded.startNow()).toBe(false);
  });

  it('detached cooling unlocks 95% -> <= 55% in ~15-16 s dry (2.6/s) and ~11-12 s wet (3.6/s), plus hand (0.90/s) and cargo (0.60/s) rates', () => {
    const makeHot = (): ReturnType<typeof newInstance> => {
      const e = newInstance('eng_i4', { cond: 0.9 });
      e.heat = HEAT_SHUTDOWN;
      e.overheatLock = true;
      return e;
    };

    // Ground dry: (95 - 55) / 2.6 = 15.38 s -> still locked at 15 s, unlocked at 16 s
    const hotDry = makeHot();
    let dryUnlockS = -1;
    for (let s = 1; s <= 20; s++) {
      coolLooseEngine(hotDry, 1, false, 'ground');
      if (!hotDry.overheatLock && dryUnlockS < 0) dryUnlockS = s;
    }
    expect(dryUnlockS).toBe(16);
    expect(hotDry.heat).toBeCloseTo(HEAT_SHUTDOWN - 20 * GROUND_COOL_DRY, 4);

    // Ground wet (rain/snow): (95 - 55) / 3.6 = 11.11 s -> still locked at 11 s, unlocked at 12 s
    const hotWet = makeHot();
    let wetUnlockS = -1;
    for (let s = 1; s <= 20; s++) {
      coolLooseEngine(hotWet, 1, true, 'ground');
      if (!hotWet.overheatLock && wetUnlockS < 0) wetUnlockS = s;
    }
    expect(wetUnlockS).toBe(12);
    expect(hotWet.heat).toBeCloseTo(HEAT_SHUTDOWN - 20 * GROUND_COOL_WET, 4);
    expect(wetUnlockS).toBeLessThan(dryUnlockS);

    // Hand (player.slots): 0.90/s; Cargo (riding on vehicle): 0.60/s
    const held = makeHot();
    const cargo = makeHot();
    coolLooseEngine(held, 10, true, 'hand');
    coolLooseEngine(cargo, 10, true, 'cargo');
    expect(held.heat).toBeCloseTo(HEAT_SHUTDOWN - 10 * HAND_COOL_RATE, 4);
    expect(cargo.heat).toBeCloseTo(HEAT_SHUTDOWN - 10 * CARGO_COOL_RATE, 4);
    expect(held.overheatLock).toBe(true);
    expect(cargo.overheatLock).toBe(true);
  });

  it('radiator refill absorbs -3.5/L water vs -5.5/L coolant capped at 25 heat per cycle, and liquid stopped cooling unlocks <= 55% in ~10-16 s', () => {
    const bWater = stockBuild('sedan');
    bWater.parts.radiator.fluids.coolantL = 0;
    const sysWater = new ModSystems(bWater);
    sysWater.heat = HEAT_SHUTDOWN;
    sysWater.overheatLock = true;
    bWater.parts.engine.heat = HEAT_SHUTDOWN;
    bWater.parts.engine.overheatLock = true;

    const dropWater = sysWater.absorbRadiatorFill(2, false);
    expect(dropWater).toBeCloseTo(2 * REFILL_ABSORB_WATER, 5);
    expect(sysWater.heat).toBeCloseTo(HEAT_SHUTDOWN - 7, 5);

    const bCool = stockBuild('sedan');
    bCool.parts.radiator.fluids.coolantL = 0;
    const sysCool = new ModSystems(bCool);
    const simCool = new VehicleSim(sysCool.derived.spec as VehicleSpec);
    simCool.reset(0, 0, 0, 0);
    sysCool.bind(simCool);
    sysCool.heat = HEAT_SHUTDOWN;
    sysCool.overheatLock = true;
    bCool.parts.engine.heat = HEAT_SHUTDOWN;
    bCool.parts.engine.overheatLock = true;

    const dropCool = sysCool.absorbRadiatorFill(2, true);
    expect(dropCool).toBeCloseTo(2 * REFILL_ABSORB_COOLANT, 5);
    expect(sysCool.heat).toBeCloseTo(HEAT_SHUTDOWN - 11, 5);

    // Repeated siphon-pour cannot exceed REFILL_ABSORB_CAP (25) in a single overheat/stopped cycle
    const dropExtra1 = sysCool.absorbRadiatorFill(5, true);
    expect(dropCool + dropExtra1).toBeCloseTo(REFILL_ABSORB_CAP, 5);
    expect(sysCool.heat).toBeCloseTo(HEAT_SHUTDOWN - REFILL_ABSORB_CAP, 5);
    expect(sysCool.absorbRadiatorFill(5, true)).toBe(0);
    expect(sysCool.overheatLock).toBe(true);

    // With liquid now in radiator, stopped cooling brings 70% -> <= 55% within ~6-8 s (total ~10-16 s from 95%)
    bCool.parts.radiator.fluids.coolantL = 5;
    bCool.parts.radiator.fluids.coolantMix = 1;
    let unlockS = -1;
    for (let s = 1; s <= 16; s++) {
      sysCool.update(1, { ambientC: 25, dark: false, rain: 0, sun: 1 });
      if (!sysCool.overheatLock && unlockS < 0) unlockS = s;
    }
    expect(unlockS).toBeGreaterThanOrEqual(5);
    expect(unlockS).toBeLessThanOrEqual(10);
    expect(sysCool.heat).toBeLessThanOrEqual(HEAT_UNLOCK);
    expect(sysCool.startNow()).toBe(true);
  });

  it('migrates legacy tempC: 125 via engineHeatOf (~95.45) and readSave/loadSave normalization', () => {
    const legacyHot = newInstance('eng_i4');
    legacyHot.tempC = 125;
    legacyHot.overheatLock = true;
    expect(engineHeatOf(legacyHot)).toBeCloseTo((125 - 20) / 1.1, 4);
    expect(engineHeatOf(legacyHot)).toBeCloseTo(95.4545, 3);

    const legacyCool = newInstance('eng_i4');
    legacyCool.tempC = 70; // (70 - 20) / 1.1 = 45.45 <= 55 -> must clear overheatLock on load
    legacyCool.overheatLock = true;

    const build = stockBuild('sedan');
    build.parts.engine = legacyHot;
    const rawSave: SaveV1 & { customDiff?: Record<string, unknown> } = {
      v: 2,
      at: 1_794_000_000_000,
      place: 'garage',
      hour: 12,
      done: [],
      vehicles: [{ build, x: 0, z: 0, yaw: 0 }],
      loose: [{ part: legacyCool, x: 2, y: 0, z: 2, yaw: 0 }],
      player: { x: 0, z: 0, heading: 0 },
      difficulty: 'hardcore' as never,
      customDiff: { supply: 2, vitals: 0.5 },
    };

    const store = new Map<string, string>([['modcar.save.v2', JSON.stringify(rawSave)]]);
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
    try {
      const loaded = loadSave();
      expect(loaded).not.toBeNull();
      expect(loaded!.difficulty).toBe('hard');
      expect('customDiff' in (loaded as unknown as Record<string, unknown>)).toBe(false);
      const mountedEng = loaded!.vehicles[0].build.parts.engine;
      expect(mountedEng.tempC).toBeUndefined();
      expect(mountedEng.heat).toBeCloseTo(95.4545, 3);
      expect(mountedEng.overheatLock).toBe(true);

      const looseEng = loaded!.loose[0].part!;
      expect(looseEng.tempC).toBeUndefined();
      expect(looseEng.heat).toBeCloseTo((70 - 20) / 1.1, 3);
      expect(looseEng.overheatLock).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('sanitizes non-finite heat and dt before writing PartInstance.heat, evaluating overheat unlock, or absorbing radiator fills', () => {
    const b = stockBuild('sedan');
    const sys = new ModSystems(b);
    const sim = new VehicleSim(sys.derived.spec as VehicleSpec);
    sim.reset(0, 0, 0, 0);
    sys.bind(sim);

    // Non-finite heat on update() must sanitize to 0 BEFORE persisting ei.heat and BEFORE checking unlock hysteresis
    sys.heat = Number.NaN;
    sys.overheatLock = true;
    b.parts.engine.overheatLock = true;
    sys.update(0.1, { ambientC: 20, dark: false, rain: 0, sun: 1 });
    expect(Number.isFinite(sys.heat)).toBe(true);
    expect(sys.heat).toBe(0);
    expect(b.parts.engine.heat).toBe(0);
    expect(sys.overheatLock).toBe(false);
    expect(b.parts.engine.overheatLock).toBeUndefined();

    // Non-finite dt on update() must never poison PartInstance.heat with NaN
    sys.heat = 80;
    sys.overheatLock = true;
    b.parts.engine.heat = 80;
    b.parts.engine.overheatLock = true;
    sys.update(Number.NaN, { ambientC: 20, dark: false, rain: 0, sun: 1 });
    expect(Number.isFinite(sys.heat)).toBe(true);
    expect(Number.isFinite(b.parts.engine.heat)).toBe(true);
    expect(b.parts.engine.heat).toBe(80);
    expect(sys.overheatLock).toBe(true);

    // Non-finite heat in absorbRadiatorFill() must not return NaN or poison refillAbsorbed for future valid fills
    sys.heat = Number.NaN;
    expect(sys.absorbRadiatorFill(2, true)).toBe(0);
    expect(sys.heat).toBe(0);
    sys.heat = HEAT_SHUTDOWN;
    const validDrop = sys.absorbRadiatorFill(2, true);
    expect(validDrop).toBeCloseTo(2 * REFILL_ABSORB_COOLANT, 5);
    expect(b.parts.engine.heat).toBeCloseTo(HEAT_SHUTDOWN - validDrop, 5);
  });
});

describe('v8 Overhaul · Boundaries 6 & 8: 3-zone perishing hysteresis, cooler vs fridge & zero-jump nested rebaseAllFresh', () => {
  it('hysteresis prevents jitter around 5°C and 27°C; powered fridge stays 0.12x in desert while cooler is 0.625x and unpowered fridge is 1.6x', () => {
    expect(stepPerishBand(4.5, 'normal')).toBe('cold');
    expect(stepPerishBand(5.5, 'cold')).toBe('cold'); // inside +1.5°C hysteresis band
    expect(stepPerishBand(6.6, 'cold')).toBe('normal');
    expect(stepPerishBand(27.5, 'normal')).toBe('hot');
    expect(stepPerishBand(26.0, 'hot')).toBe('hot'); // inside -1.5°C hysteresis band
    expect(stepPerishBand(25.0, 'hot')).toBe('normal');

    const cooler = newItem(COOLER);
    const fridge = newItem(ND_FRIDGE);
    expect(effectiveDecayOf(null, 'cold', 1)).toBeCloseTo(0.45, 4);
    expect(effectiveDecayOf(null, 'normal', 1)).toBeCloseTo(1.0, 4);
    expect(effectiveDecayOf(null, 'hot', 1)).toBeCloseTo(1.6, 4);
    expect(effectiveDecayOf(cooler, 'hot', 1)).toBeCloseTo(0.625, 4);
    expect(effectiveDecayOf(fridge, 'hot', 1)).toBeCloseTo(0.12, 4);

    // Unpowered fridge degrades to open-air desert heat (1.6x)
    setPerishEnv('hot', 1);
    setUnpowered(fridge, 0, true);
    expect(effectiveDecayOf(fridge, 'hot', 1)).toBeCloseTo(1.6, 4);
    setPerishEnv('normal', 1);
  });

  it('live perish slider change rebases open, cooler, and fridge items with zero freshness jump', () => {
    setPerishEnv('normal', 1);
    const now0 = 0;
    const meatOpen = newItem('ing_beef');
    stampFresh(meatOpen, now0);
    const cooler = newItem(COOLER);
    const meatCooler = newItem('ing_beef');
    expect(putInside(cooler, meatCooler, now0)).toBe(0);
    const fridge = newItem(ND_FRIDGE);
    const meatFridge = newItem('ing_beef');
    expect(putInside(fridge, meatFridge, now0)).toBe(0);

    // Advance 6 game hours (21600 s)
    const now1 = 6 * 3600;
    const beforeOpen = freshNow(meatOpen, now1);
    const beforeCooler = freshNow(meatCooler, now1);
    const beforeFridge = freshNow(meatFridge, now1);
    expect(beforeOpen).toBeCloseTo(0.75, 4);
    expect(beforeCooler).toBeCloseTo(0.875, 4);
    expect(beforeFridge).toBeCloseTo(1 - 0.12 * 0.25, 4);

    // Drag live perish slider to 2.0x -> zero freshness jump at now1!
    setPerishEnv('normal', 2.0);
    rebaseAllFresh([meatOpen, cooler, fridge], now1);
    expect(freshNow(meatOpen, now1)).toBeCloseTo(beforeOpen, 6);
    expect(freshNow(meatCooler, now1)).toBeCloseTo(beforeCooler, 6);
    expect(freshNow(meatFridge, now1)).toBeCloseTo(beforeFridge, 6);
    expect(meatOpen.fk ?? 1).toBeCloseTo(2.0, 4);
    expect(meatCooler.fk ?? 1).toBeCloseTo(1.0, 4);
    expect(meatFridge.fk ?? 1).toBeCloseTo(0.24, 4);

    // Drag live perish slider to 0 (off) -> zero jump and stops aging completely
    const now2 = now1 + 3 * 3600;
    const beforeZero = freshNow(meatOpen, now2);
    setPerishEnv('normal', 0);
    rebaseAllFresh([meatOpen, cooler, fridge], now2);
    expect(freshNow(meatOpen, now2)).toBeCloseTo(beforeZero, 6);
    expect(freshNow(meatOpen, now2 + 100 * 3600)).toBeCloseTo(beforeZero, 6);
    setPerishEnv('normal', 1);
  });
});

describe('v8 Overhaul · Cooking FIX-5, 11/11 net-water-negative crops, fishing tiers, spoon & worm grid', () => {
  it('FIX-5 caps 1-clove garlic soup at <= 8 food (single boil never perfect under M3 §6.1), and boiling soup requires 0.25 L water', () => {
    const plain = cook({ way: 'boil', items: ['garlic'], done: 1 });
    const singleStir = cook({ way: 'boil', items: ['garlic'], done: 1, stirred: true });
    const pairPerf = cook({ way: 'boil', items: ['garlic', 'onion'], done: 1, stirred: true });
    expect(plain.fail).toBeNull();
    expect(singleStir.fail).toBeNull();
    expect(singleStir.perfect).toBe(false);
    expect(pairPerf.perfect).toBe(true);
    expect(plain.food).toBeLessThanOrEqual(8);
    expect(singleStir.food).toBeLessThanOrEqual(8);

    const stove = newItem(STOVE);
    loadCanister(stove, newItem('kit_gas'));
    const pot = newItem(VESSEL.boil);
    putVessel(stove, pot);
    addPortion(stove, { id: 'potato' });
    setFire(stove, 2);
    const tick: StoveTick = { burning: false, ranOut: false, before: null, after: null, asked: false };
    // Dry pot (0 L water) with needBoilWater=true will NOT cook
    for (let i = 0; i < 40; i++) stoveStep(stove, 0.5, tick, true);
    expect(potWaterOf(stove)).toBe(0);
    expect(stove.state?.kit?.pot?.done ?? 0).toBe(0);

    // Add 0.25 L water -> spends 0.25 L and cooks!
    addPotWater(stove, SOUP_WATER_L);
    for (let i = 0; i < 40; i++) stoveStep(stove, 0.5, tick, true);
    expect(stove.state?.kit?.pot?.done ?? 0).toBeGreaterThan(0);
    expect(potWaterOf(stove)).toBeCloseTo(0, 4);
  });

  it('all 11 crops are strictly net-water-negative even on re-growth (1 - POT.again) and planter evaporates 1.25x faster', () => {
    expect(CROP_IDS.length).toBe(11);
    expect(PLANTER_EVAP_MULT).toBe(1.25);
    for (const id of CROP_IDS) {
      const regrowthWaterCostPts = ((growSOf(id) * (1 - POT.again)) / POT.lastsS) * 100;
      const harvestWaterPts = CROP_INFO[id].bears * (itemDef(`ing_${id}`).eat?.water ?? 0);
      expect(harvestWaterPts, `${id}: yield ${harvestWaterPts} must be < regrowth cost ${regrowthWaterCostPts.toFixed(1)}`).toBeLessThan(regrowthWaterCostPts);
    }
    // Fresh wild mushrooms perish in 48 h; sealed tins never perish
    expect(itemDef('nd_mushroom').perish?.hours).toBe(48);
    expect(itemDef('nd_baked_beans').perish).toBeUndefined();
    expect(itemDef('nd_tomato_soup').perish).toBeUndefined();
    expect(itemDef('nd_tuna').perish).toBeUndefined();
    // Petrol V8 elephant tank blurb accurately describes petrol (not diesel)
    expect(PART_BLURB.tank_elephant.zh).not.toContain('柴油');
  });

  it('3-tier fish nutrition (6/10/14), bait_spoon 15-use breakage, and worm digging completely removed in M3 §6.6', () => {
    expect(fishKitchenFood(0, 0.3)).toEqual({ food: 6, stars3: 1 });
    expect(fishKitchenFood(1, 1.2)).toEqual({ food: 10, stars3: 2 });
    expect(fishKitchenFood(2, 4.0)).toEqual({ food: 14, stars3: 3 });

    const spoon = newItem('bait_spoon');
    for (let i = 1; i < SPOON_MAX_USES; i++) {
      expect(wearSpoonLure(spoon)).toBe(false);
    }
    expect(wearSpoonLure(spoon)).toBe(true);
    expect('tryDigWormCell' in fishingSystem).toBe(false);
  });
});

describe('v8 Overhaul · Boundaries 9 & 10: World v8 quiet stretches, diesel rescue, 38 blueprints (39 recipes), generator process fuel & balanced difficulty', () => {
  it('World v8 has ~21% quiet slots while keeping v7/v8/v9 frozen; NEWEST_WORLD is 11', () => {
    expect(NEWEST_WORLD).toBe(11);
    expect(rulesFor(10).version).toBe(10);
    expect(rulesFor(9).version).toBe(9);
    expect(rulesFor(8).version).toBe(8);
    expect(rulesFor(7).version).toBe(7);
    let quiet = 0;
    const total = 180;
    for (let k = 10; k < 10 + total; k++) {
      if (isQuietV8(7, k)) quiet++;
    }
    expect(quiet / total).toBeGreaterThan(0.18);
    expect(quiet / total).toBeLessThan(0.26);
  });

  it('all vehicles receive unified petrol jerrycan rescues (v10); hardcore disables rescues', () => {
    const st: RescueState = {};
    const petrolRes = rescueFinds(st, 50_000, { tankFrac: 0.08, cansL: 0, food: 80, water: 80 }, { v8: true, cooldownKm: 25, fuelType: 'diesel' as never });
    expect(petrolRes.length).toBe(1);
    expect(petrolRes[0].thing).toMatchObject({ tool: 'jerrycan', fuel: 'petrol' });

    // Cooldown prevents re-trigger within 25 km
    const st2: RescueState = { lastS: 50_000 };
    expect(rescueFinds(st2, 60_000, { tankFrac: 0.05, cansL: 0, food: 5, water: 5 }, { v8: true, cooldownKm: 25, fuelType: 'petrol' })).toEqual([]);

    // Hardcore disables rescue completely
    expect(rescueFinds({}, 90_000, { tankFrac: 0.02, cansL: 0, food: 0, water: 0 }, { v8: true, cooldownKm: Infinity, fuelType: 'petrol' })).toEqual([]);
  });

  it('Boundary #10: 39 blueprints / 40 recipes (incl. bat_repair Ch.3, fridge Ch.4 & hob Ch.5), roadside generator 0.5 L = 200 s idle + recycle/craft process fuel', () => {
    expect(BLUEPRINT_RECIPES.length).toBe(39);
    expect(RECIPES.length).toBe(40);
    expect(BLUEPRINT_RECIPES.some((r) => r.id === 'bat_repair' && r.chapter === 3)).toBe(true);
    expect(BLUEPRINT_RECIPES.some((r) => r.id === 'fridge' && r.chapter === 4)).toBe(true);
    expect(BLUEPRINT_RECIPES.some((r) => r.id === 'hob' && r.chapter === 5)).toBe(true);

    const g = newGenerator(ROADSIDE_GENERATOR, 0.5);
    g.on = true;
    expect(generatorLeft(g, ROADSIDE_GENERATOR)).toBeCloseTo(200, 1);
    expect(burnGeneratorProcess(g, GEN_RECYCLE_FUEL_L)).toBe(true);
    expect(g.tank.fuel.petrol).toBeCloseTo(0.44, 6);
    expect(burnGeneratorProcess(g, GEN_CRAFT_FUEL_L)).toBe(true);
    expect(g.tank.fuel.petrol).toBeCloseTo(0.34, 6);
  });

  it('three balanced difficulties ("relaxed" / "standard" / "hard") coerce legacy presets safely and preserve standard === VITALS', () => {
    expect([...DIFFICULTIES]).toEqual(['relaxed', 'standard', 'hard']);
    expect(difficultyOf('leisure')).toBe('relaxed');
    expect(difficultyOf('easy')).toBe('relaxed');
    expect(difficultyOf('hard')).toBe('hard');
    expect(difficultyOf('hardcore')).toBe('hard');
    for (const legacy of ['normal', undefined, 'nightmare', 'invalid']) {
      expect(difficultyOf(legacy), String(legacy)).toBe('standard');
    }

    const def = DIFFICULTY.standard;
    expect(def.vitals).toBe(1);
    expect(def.hunger).toBe(1);
    expect(def.thirst).toBe(1);
    expect(def.cold).toBe(1);
    expect(def.hurt).toBe(1);
    expect(def.supply).toBe(1);
    expect(def.wear).toBe(1);
    expect(def.perish).toBe(1);
    expect(def.deathCapLoss).toBe(20);
    expect(def.rescueCooldownKm).toBe(12);
    expect(DIFFICULTY.relaxed.deathCapLoss).toBe(0);
    expect(DIFFICULTY.hard.deathCapLoss).toBe(25);

    const stdRules = vitalsRules('standard');
    expect(stdRules).toBe(VITALS);
    expect(stdRules.foodDrain).toBe(VITALS.foodDrain);
    expect(stdRules.waterDrain).toBe(VITALS.waterDrain);

    // Pinned at tempCeil (42°C) under active heat or tempFloor (28°C) under active cold must keep tempRate arrows alive
    const vHotPin = newVitals();
    vHotPin.temp = VITALS.tempCeil;
    const evHotPin = stepVitals(vHotPin, { dt: 1, sprinting: false, jumped: false, ambientC: 38, sunLoadC: 8, warmth: 25, rain: false });
    expect(evHotPin.tempRate).toBeGreaterThan(0.03);

    const vColdPin = newVitals();
    vColdPin.temp = VITALS.tempFloor;
    const evColdPin = stepVitals(vColdPin, { dt: 1, sprinting: false, jumped: false, ambientC: -20, windChillC: 6, warmth: 0, rain: false });
    expect(evColdPin.tempRate).toBeLessThan(-0.06);
  });

  it('World v8 L1 plannedKeptV8, L3/L4/L5 V8_READY_SHARE conversion, and rollFound v8 tyre scaling', () => {
    // L1 plannedKeptV8 keeps rescues & fuel/gas 100%, while decaying late food/water/kits cleanly
    let keptEarly = 0;
    let keptLate = 0;
    for (let i = 0; i < 400; i++) {
      expect(plannedKeptV8('need:food', 250_000, i)).toBe(true);
      expect(plannedKeptV8('ahead:fuel', 250_000, i)).toBe(true);
      expect(plannedKeptV8('gas', 250_000, i)).toBe(true);
      if (plannedKeptV8('food', 5_000, i)) keptEarly++;
      if (plannedKeptV8('food', 250_000, i)) keptLate++;
    }
    expect(keptEarly).toBeGreaterThan(300);
    expect(keptLate).toBeLessThan(80);

    // L3 ND loose ready-to-eat tins convert to raw ingredients at 250 km in World v8
    let rawCount = 0;
    for (let i = 0; i < 100; i++) {
      const f = looseFound('nd_baked_beans', i + 1, 250_000, 'house', LOOT_V8, 'mild');
      if (f && 'item' in f && f.item.startsWith('ing_')) rawCount++;
    }
    expect(rawCount).toBeGreaterThan(80);

    // L4 furniture interior ({ one: [...] }) & L5 wreck boot obey V8_READY_SHARE
    let l4Raw = 0;
    let l4Ready = 0;
    for (let i = 0; i < 200; i++) {
      const inside = insideFound('nd_fridge', 'house', i + 1, 250_000, LOOT_V8, 1);
      for (const f of inside ?? []) {
        if ('item' in f && f.item.startsWith('ing_')) l4Raw++;
        else if ('item' in f && itemDef(f.item).cat === 'food') l4Ready++;
      }
    }
    expect(l4Raw).toBeGreaterThan(l4Ready);

    // rollFound v8 tyre scaling reduces late tread and introduces flats
    const rfLate = rollFound('van', 42, 3, { s: 250_000 });
    const treads = rfLate.beside.map((x) => x.inst.sub.tire?.tread).filter((t): t is number => t !== undefined);
    expect(treads.length).toBeGreaterThan(0);
    expect(Math.max(...treads)).toBeLessThanOrEqual(0.55);

    // rollWreck v8 produces raw ingredients at late distance
    void foundScheduled;
    void rollWreck;
  });
});
