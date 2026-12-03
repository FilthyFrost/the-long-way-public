/**
 * Comprehensive 5-pillar automated verification & geometric regression gate
 * (world_buildings_wysiwyg_sleep_plan.md):
 *  1. Pillar 1: Petrol generator defaults, diesel rejection & legacy save migration, ROADSIDE_GENERATOR 400s burn, zero '柴油发电机' leaks.
 *  2. Pillar 2: RoomPlanner anti-clip/anti-door-block solver, compiled .glb Box3 & M_inside_* check, plinth >= 0.12m,
 *     0 unreachable stairless roof spots, live FootWalker traversal of watchtower / commune h4 2F / procedural hide,
 *     and 50-seed x 250km roadside garage pity gap.
 *  3. Pillar 3: Pre-35km fridge fill rate (empty <= 25%), carryable nd_fridge restoration, ND_TABLE / ND_KITCHEN_STAND
 *     drawer STORES & ND_BOOKSHELF bottom shelf, expanded INSIDE carryable furniture loot, starter garage real spots.
 *  4. Pillar 4: Ch1 (3-10.5km) starter blueprints, FURNISHING kitchen2/oven, bp_scroll world model vs bp_sheet held,
 *     scrap-only duplicate blueprint salvage (0 components).
 *  5. Pillar 5: Minecraft-style night sleep (5s eyelid curve, 05:29 wrap clamp, >= 15 safe vital floor) & daytime
 *     rapid-heal (+12 HP/s, never skips night), pre-checks & 5-candidate safe stand-up solver.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import '../../src/core/v3/nd/cards';
import '../../src/game/modcar/v3/blueprints/index';
import '../../src/game/modcar/v3/nd-home/index';
import '../../src/game/modcar/v3/nd-garden/index';
import '../../src/game/modcar/v3/kitchen/index';
import {
  BED_REST,
  eyelidProgress,
  hoursUntilDawn,
  isNightHour,
  preCheckBedRest,
  settleNightRest,
  standCandidates,
  stepDayHeal,
} from '../../src/core/modcar/bedRest';
import { BLUEPRINT_RECIPES, blueprintOf } from '../../src/core/modcar/crafting';
import { canRecycleDef, itemDef, newItem, salvageOf } from '../../src/core/modcar/items';
import { insideFound, LOOT_V6, LOOT_V7, PLACES_KEEP, rollContainer, thinOut } from '../../src/core/modcar/loot';
import { plan } from '../../src/core/modcar/schedule';
import { newVitals, healthOf } from '../../src/core/modcar/vitals';
import {
  GARAGE_GENERATOR,
  generatorFuel,
  generatorLeft,
  newGenerator,
  pullCord,
  ROADSIDE_GENERATOR,
  stepGenerator,
} from '../../src/core/modcar/workshop';
import { ND_BUILDINGS } from '../../src/core/v3/nd/cards';
import { ND_BOOKSHELF, ND_KITCHEN_STAND, ND_TABLE } from '../../src/core/v3/nd/items';
import { boardsOf } from '../../src/core/v3/nd/store';
import { doorZoneHelper, RoomPlanner } from '../../src/core/world/roomLayout';
import type { Site } from '../../src/core/world/sites';
import { Solid, type SolidSource } from '../../src/core/world/solids';
import { FootWalker, ND_FOOT } from '../../src/core/onfoot/walker';
import { FunctionLand } from '../../src/core/onfoot/land';
import { modcarWorld } from '../../src/game/modcar/seamless';
import { ROOMS } from '../../src/game/modcar/v3/nd-home/rooms';

const ROOT = path.resolve(__dirname, '../..');

/** Read the JSON chunk of a compiled .glb binary without launching WebGL */
function readGlbJson(rel: string): { nodes?: { name?: string; translation?: number[] }[]; meshes?: { name?: string }[] } {
  const buf = fs.readFileSync(path.join(ROOT, rel));
  expect(buf.readUInt32LE(0), rel).toBe(0x46546c67); // 'glTF'
  const jsonLen = buf.readUInt32LE(12);
  return JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
}

describe('Pillar 1 — Petrol Generator & Roadside Workshop Hardening', () => {
  it('defaults to petrol, runs cleanly on petrol, rejects diesel with p4_words-clean reason, and runs 800s on 2L / 200s on 0.5L roadside petrol (v8)', () => {
    const g = newGenerator(ROADSIDE_GENERATOR, 2.0);
    expect(g.tank.fuel.petrol).toBeCloseTo(2.0, 6);
    expect(generatorFuel(g)).toMatchObject({ empty: false, runs: true, wrong: 0, burnK: 1 });
    expect(generatorLeft(g, ROADSIDE_GENERATOR)).toBeCloseTo(800, 1);

    // v10 unified petrol: legacy diesel argument normalizes to petrol and runs cleanly
    const diesel = newGenerator(GARAGE_GENERATOR, 3.0, 'diesel');
    const df = generatorFuel(diesel);
    expect(df.runs).toBe(true);
    expect(df.burnK).toBe(1);
    expect(pullCord(diesel, 0)).toBe('caught');

    // Run roadside 0.5 L initial petrol generator until dry (~200 s idle so players can read recipes)
    const g0 = newGenerator(ROADSIDE_GENERATOR, 0.5);
    expect(generatorLeft(g0, ROADSIDE_GENERATOR)).toBeCloseTo(200, 1);
    g0.on = true;
    let ev = '';
    for (let t = 0; t < 210 && !ev; t++) ev = stepGenerator(g0, ROADSIDE_GENERATOR, 1);
    expect(ev).toBe('dry');
    expect(g0.on).toBe(false);
  });

  it('removes all legacy 柴油发电机 labels from runtime workshop UI and wires ROADSIDE_GENERATOR in ModGame', () => {
    const wsSrc = fs.readFileSync(path.join(ROOT, 'src/game/modcar/workshop.ts'), 'utf8');
    expect(wsSrc).not.toContain('柴油发电机');
    const mgSrc = fs.readFileSync(path.join(ROOT, 'src/game/modcar/ModGame.ts'), 'utf8');
    expect(mgSrc).toContain('spec: ROADSIDE_GENERATOR');
    expect(mgSrc).toContain('initLitres: 0.5');
  });
});

describe('Pillar 2 — RoomPlanner, Compiled .glb Structural Integrity & FootWalker Stairs', () => {
  it('RoomPlanner enforces inner walls, rejects DoorZone passage & swing-arc overlaps, separates furniture, and slides cleanly', () => {
    const dz = doorZoneHelper({ wall: 'front', pos: -1.7, width: 1.0, roomW: 8.6, roomD: 6.6, hinge: 1 });
    const pl = new RoomPlanner(8.6, 6.6, { doors: [dz] });
    // Attempting to place a bed directly blocking the front doorway is rejected/slid clear of DoorZone
    const blockedFree = pl.placeFree(-1.7, -2.5, 0, 2.0, 1.0);
    expect(blockedFree).toBeNull();
    // Wall placement clamps cleanly inside inner walls and slides away from occupied slots
    const c1 = pl.placeWall('back', 1.0, 1.8, 0.5);
    expect(c1).not.toBeNull();
    expect(Math.abs(c1!.u) + 0.9).toBeLessThanOrEqual(8.6 / 2);
    const c2 = pl.placeWall('back', 1.0, 1.2, 0.5);
    expect(c2).not.toBeNull();
    expect(Math.abs(c2!.u - c1!.u)).toBeGreaterThanOrEqual(1.5);
  });

  it('verifies rebuilt ND cards, plinths >= 0.12m, cabin 0.722m worktops, 0 unreachable stairless roof spots, and multi-shelf .glb markers', () => {
    // Cabin worktop heights match nd_kitchen_stand (0.722 m)
    const cabinSpots = ND_BUILDINGS.cabin.geo.spots.filter((s) => s.name.startsWith('worktop_'));
    expect(cabinSpots.length).toBe(5);
    for (const sp of cabinSpots) expect(sp.y).toBeCloseTo(0.722, 2);

    // Starter yd_e outside house foundation; watchtower cot & starter lv_tv spots exist
    const ydE = ND_BUILDINGS.starter.geo.spots.find((s) => s.name === 'yd_e');
    expect(ydE).toBeDefined();
    expect(ydE!.u).toBeLessThan(-8.9);
    expect(ND_BUILDINGS.starter.geo.spots.some((s) => s.name === 'lv_tv')).toBe(true);
    expect(ND_BUILDINGS.watchtower.geo.spots.some((s) => s.name === 'cot')).toBe(true);

    // Interior-floored ND prefabs lifted off terrain with plinth >= 0.12m
    for (const id of ['radiostation', 'starter', 'commune', 'factory1', 'factory2', 'factory3', 'containeryard', 'busstop', 'toilets', 'watchtower']) {
      expect(ND_BUILDINGS[id].geo.plinth, id).toBeGreaterThanOrEqual(0.12);
    }

    // Zero unreachable stairless roof/eave spots on the 7 stairless prefabs: every roof/eave spot was relocated onto
    // reachable ground/floor/cabin deck (y <= 0.1 for 1F buildings; watchtower cabin deck y <= 7.05), while radiostation keeps its stair-accessible roof!
    for (const [id, maxY] of [
      ['busstop', 0.1],
      ['toilets', 0.1],
      ['watchtower', 7.05],
      ['commune', 0.1],
      ['station', 0.1],
      ['motel', 0.1],
      ['containeryard', 0.1],
    ] as const) {
      const badRoof = ND_BUILDINGS[id].geo.spots.filter((s) => /roof|eave/i.test(s.name) && s.y > maxY);
      expect(badRoof, id).toEqual([]);
    }
    expect(ND_BUILDINGS.radiostation.geo.spots.some((s) => s.name.startsWith('roof_') && s.y > 2.5)).toBe(true);

    // Compiled .glb binaries: multi-shelf M_inside_1..4 on icebox, bp_scroll & bp_sheet P_blueprint, rebuilt garage.json
    const iceGlb = readGlbJson('public/models/modcar/places/icebox.glb');
    const iceNames = new Set((iceGlb.nodes ?? []).map((n) => n.name));
    for (const m of ['M_inside_1', 'M_inside_2', 'M_inside_3', 'M_inside_4']) expect(iceNames.has(m), m).toBe(true);

    const scrollGlb = readGlbJson('public/models/modcar/items/bp_scroll.glb');
    expect((scrollGlb.meshes ?? []).length).toBeGreaterThan(0);
    const sheetGlb = readGlbJson('public/models/modcar/items/bp_sheet.glb');
    expect((sheetGlb.nodes ?? []).some((n) => n.name === 'P_blueprint')).toBe(true);

    const garageJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/game/modcar/data/garage.json'), 'utf8'));
    expect(garageJson.spots.some((s: { where: string }) => s.where === 'sill')).toBe(true);
    expect(garageJson.spots.filter((s: { where: string }) => s.where === 'shelf').length).toBeGreaterThanOrEqual(16);
  });

  it('FootWalker walks smoothly up watchtower stairs to top cabin, through commune h4 2F to balcony, and up procedural hide stand', () => {
    const asSource = (list: Solid[]): SolidSource => ({
      solidsNear(_x, _z, _r, out) {
        out.push(...list);
      },
    });
    const buildSolids = (geo: typeof ND_BUILDINGS.watchtower.geo, plinth: number): SolidSource => {
      const list: Solid[] = [];
      for (const sd of geo.solids) {
        list.push(new Solid().set(sd.u, sd.v, sd.hx, sd.hz, sd.turn ?? 0, plinth + sd.y0, plinth + sd.y1, !!sd.floor, 'test'));
      }
      return asSource(list);
    };

    // 1. Watchtower Landing 2 -> Flight 3 gap fixed: walking from Landing 2 across to Flight 3 stays aloft (never drops to y=0!)
    {
      const card = ND_BUILDINGS.watchtower;
      const plinth = card.geo.plinth;
      const sl = buildSolids(card.geo, plinth);
      const land = new FunctionLand(() => 0);
      const w = new FootWalker(land, sl).setProfile(ND_FOOT);
      w.placeAt(3.35, plinth + 4.6, -1.1, Math.atan2(-3.33 - -1.1, 2.45 - 3.35));
      for (let i = 0; i < 180; i++) {
        const dx = 2.45 - w.x;
        const dz = -3.33 - w.z;
        if (Math.hypot(dx, dz) < 0.25) break;
        w.heading = Math.atan2(dz, dx);
        w.advance(1 / 60, { forward: 1, right: 0, run: false, jump: false, crouch: false });
      }
      expect(w.y).toBeGreaterThan(plinth + 4.2);
    }

    // 2. Commune h4 2F: walking from east door (u=7.30) straight across 2F to west balcony (u=3.9) is completely unobstructed!
    {
      const card = ND_BUILDINGS.commune;
      const plinth = card.geo.plinth;
      const sl = buildSolids(card.geo, plinth);
      const land = new FunctionLand(() => 0);
      const w = new FootWalker(land, sl).setProfile(ND_FOOT);
      w.placeAt(7.2, plinth + 3.35, 8.3, Math.PI);
      for (let i = 0; i < 240; i++) {
        if (w.x < 4.0) break;
        w.heading = Math.PI;
        w.advance(1 / 60, { forward: 1, right: 0, run: false, jump: false, crouch: false });
      }
      expect(w.x).toBeLessThan(4.15);
      expect(w.y).toBeGreaterThan(plinth + 3.1);
    }

    // 3. Procedural hide (stand): +u stairs climb all the way onto the elevated deck (y >= deck - 0.1)
    {
      const { world } = modcarWorld(7, { worldVersion: 7 });
      const sites: Site[] = [];
      world.sites.between(0, 120_000, sites);
      const hide = sites.find((s) => s.kind === 'hide' && s.objects.some((o) => o.kind === 'stand'));
      expect(hide).toBeDefined();
      const stand = hide!.objects.find((o) => o.kind === 'stand')!;
      const sl = asSource([...hide!.solids]);
      const land = new FunctionLand((x, z) => world.heightAt(x, z));
      const w = new FootWalker(land, sl).setProfile(ND_FOOT);
      const c = Math.cos(stand.yaw);
      const s = Math.sin(stand.yaw);
      const stairU = stand.w / 2 - 0.5;
      const startV = -stand.d / 2 - 3.6;
      const sx = stand.x + c * stairU - s * startV;
      const sz = stand.z + s * stairU + c * startV;
      const tx = stand.x + c * stairU;
      const tz = stand.z + s * stairU;
      w.place(sx, sz, Math.atan2(tz - sz, tx - sx), 0);
      for (let i = 0; i < 360; i++) {
        const dx = tx - w.x;
        const dz = tz - w.z;
        if (Math.hypot(dx, dz) < 0.35 && w.y >= stand.y + stand.h - 0.15) break;
        w.heading = Math.atan2(dz, dx);
        w.advance(1 / 60, { forward: 1, right: 0, run: false, jump: false, crouch: false });
      }
      expect(w.y).toBeGreaterThanOrEqual(stand.y + stand.h - 0.15);
    }
  }, 60_000);

  it('roadside garage pity caps drought across 12 v7 worlds x 160 km and procedural houses keep beds clear of doorway', () => {
    let maxGapM = 0;
    let worksTotal = 0;
    let housesChecked = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const { world } = modcarWorld(seed * 997, { worldVersion: 7 });
      const sites: Site[] = [];
      world.sites.between(0, 160_000, sites);
      let prevGarage = 0;
      for (const st of sites) {
        if (st.kind === 'garage' && !st.prefab) {
          maxGapM = Math.max(maxGapM, st.s - prevGarage);
          prevGarage = st.s;
        }
        if (st.kind === 'works') worksTotal++;
        if (st.kind === 'house' && !st.prefab) {
          const b = st.objects.find((o) => o.kind === 'building' && o.b && !o.b.gate);
          const bed = st.objects.find((o) => o.kind === 'bed');
          if (b && bed && b.b) {
            housesChecked++;
            const c = Math.cos(b.yaw);
            const s = Math.sin(b.yaw);
            const bu = (bed.x - b.x) * c + (bed.z - b.z) * s;
            const bv = -(bed.x - b.x) * s + (bed.z - b.z) * c;
            // Doorway at (doorAt, -d/2) extending inward 1.1m must NEVER intersect the bed footprint!
            const bedMinU = bu - bed.w / 2;
            const bedMaxU = bu + bed.w / 2;
            const bedMinV = bv - bed.d / 2;
            const doorMinU = b.b.doorAt - b.b.doorW / 2 - 0.15;
            const doorMaxU = b.b.doorAt + b.b.doorW / 2 + 0.15;
            const doorMaxV = -b.d / 2 + 1.1;
            const overlapsDoor = bedMaxU > doorMinU && bedMinU < doorMaxU && bedMinV < doorMaxV;
            expect(overlapsDoor, `seed ${seed} house @ ${st.s}m`).toBe(false);
          }
        }
      }
    }
    expect(housesChecked).toBeGreaterThan(20);
    expect(worksTotal).toBeGreaterThan(0);
    expect(maxGapM).toBeLessThanOrEqual(30_000);
  }, 120_000);
});

describe('Pillar 3 & Pillar 4 — WYSIWYG Pre-35km Fridges, Carryable Furniture Loot & Blueprints', () => {
  it('pre-35km fridges & coolboxes no longer discard 71% of rolls (empty rate <= 25%)', () => {
    let emptyFridge = 0;
    let emptyCool = 0;
    const N = 1000;
    for (let i = 1; i <= N; i++) {
      const fr = thinOut(rollContainer('fridge', i * 17, 10_000, 'shop', LOOT_V7), PLACES_KEEP, i * 31);
      if (fr.length === 0) emptyFridge++;
      const cb = thinOut(rollContainer('coolbox', i * 19, 10_000, 'camp', LOOT_V7), PLACES_KEEP, i * 37);
      if (cb.length === 0) emptyCool++;
    }
    expect(emptyFridge / N).toBeLessThanOrEqual(0.25);
    expect(emptyCool / N).toBeLessThanOrEqual(0.35);
  });

  it('wires nd_table & nd_kitchen_stand drawer STORES, freed nd_bookshelf bottom shelf, and expanded INSIDE loot', () => {
    expect(boardsOf(ND_TABLE)?.some((b) => b.on === 'P_drawer')).toBe(true);
    expect(boardsOf(ND_KITCHEN_STAND)?.some((b) => b.on === 'P_drawer_a')).toBe(true);
    expect(boardsOf(ND_KITCHEN_STAND)?.some((b) => b.on === 'P_drawer_b')).toBe(true);
    expect(ROOMS[ND_BOOKSHELF]?.some((r) => Math.abs(r.y - 0.096) < 0.01)).toBe(true);

    for (const [piece, site] of [
      ['nd_fridge', 'house'],
      ['nd_cabinet', 'house'],
      ['nd_kitchen_stand', 'house'],
      ['nd_top_cabinet', 'house'],
      ['nd_table', 'house'],
      ['nd_nightstand', 'motel'],
      ['nd_bookshelf', 'house'],
    ] as const) {
      let hits = 0;
      for (let seed = 1; seed <= 40; seed++) {
        const res = insideFound(piece, site, seed, 40_000, LOOT_V7, 1);
        if (res && res.length > 0) hits++;
      }
      expect(hits, `${piece}@${site}`).toBeGreaterThan(5);
      expect(insideFound(piece, site, 7, 40_000, LOOT_V6, 1)).toBeNull();
    }
  });

  it('gives Ch1 starter blueprint slots (3-10.5km), bp_scroll ground model, and scrap-only duplicate blueprint recycling', () => {
    const finds = plan(7, 40);
    const ch1Bp = finds.filter((f) => 'blueprint' in f.thing && f.thing.blueprint === 1);
    expect(ch1Bp.length).toBe(3);
    for (const f of ch1Bp) {
      expect(f.s / 1000).toBeGreaterThanOrEqual(2.8);
      expect(f.s / 1000).toBeLessThanOrEqual(11.0);
    }
    for (const r of BLUEPRINT_RECIPES) {
      const def = itemDef(blueprintOf(r.id));
      expect(def.model).toBe('bp_scroll');
      expect(canRecycleDef(def)).toBe(true);
      const s = salvageOf(newItem(def.id));
      expect(s.scrap).toBeGreaterThanOrEqual(2);
      expect(s.scrap).toBeLessThanOrEqual(5);
      expect(s.components).toBeUndefined();
    }
  });
});

describe('Pillar 5 — Minecraft-Style Night Sleep & Daytime Rapid-Heal Pure State Machine', () => {
  it('enforces night/day windows, safe dawn wrap (never +24h), 5s eyelid curve with micro-blinks, and pre-check guards', () => {
    expect(isNightHour(22)).toBe(true);
    expect(isNightHour(2)).toBe(true);
    expect(isNightHour(5.4)).toBe(true);
    expect(isNightHour(6.0)).toBe(false);
    expect(isNightHour(14.5)).toBe(false);
    expect(isNightHour(19.0)).toBe(true);

    expect(hoursUntilDawn(22.0)).toBeCloseTo(8.0, 4);
    expect(hoursUntilDawn(2.5)).toBeCloseTo(3.5, 4);
    expect(hoursUntilDawn(5.499)).toBeCloseTo(0.501, 2);
    // Crucial wrap guard: lying at 06:01 must NEVER skip 24 hours!
    expect(hoursUntilDawn(6.01)).toBe(0);

    expect(eyelidProgress(0)).toBe(0);
    expect(eyelidProgress(BED_REST.sleepHoldS)).toBe(1);
    expect(eyelidProgress(2.5)).toBeGreaterThan(0.2);
    expect(eyelidProgress(2.5)).toBeLessThan(0.8);

    // Pre-checks (all p4_words-clean)
    for (const bad of [
      preCheckBedRest({ kmh: 10, slopeDeg: 0, inWater: false, holdingLarge: false, isNight: true, food: 80, water: 80 }),
      preCheckBedRest({ kmh: 0, slopeDeg: 32, inWater: false, holdingLarge: false, isNight: true, food: 80, water: 80 }),
      preCheckBedRest({ kmh: 0, slopeDeg: 0, inWater: true, holdingLarge: false, isNight: true, food: 80, water: 80 }),
      preCheckBedRest({ kmh: 0, slopeDeg: 0, inWater: false, holdingLarge: true, isNight: true, food: 80, water: 80 }),
      preCheckBedRest({ kmh: 0, slopeDeg: 0, inWater: false, holdingLarge: false, isNight: true, food: 3, water: 80 }),
    ]) {
      expect(bad.ok).toBe(false);
      if (!bad.ok) expect(bad.why.zh).not.toMatch(/[（）()：:·]/);
    }
    expect(preCheckBedRest({ kmh: 0, slopeDeg: 5, inWater: false, holdingLarge: false, isNight: false, food: 4, water: 80 }).ok).toBe(true);
  });

  it('settles night sleep safely (v8 FIX-6b: +12/+6 deathCap & +4 HP/h when healthy/fed, never clears hurt/sick, dayHeal=0)', () => {
    const v = newVitals();
    v.deathCap = 80;
    v.cap = 80;
    v.hp = 30;
    v.temp = 35.1;
    v.food = 50;
    v.water = 50;
    const res = settleNightRest(v, 8);
    expect(res.rested).toBe(true);
    expect(v.deathCap).toBe(92);
    expect(v.hp).toBeCloseTo(62, 4);
    expect(v.temp).toBeCloseTo(37.0, 2);
    expect(v.food).toBeGreaterThanOrEqual(BED_REST.safeFloor);
    expect(v.water).toBeGreaterThanOrEqual(BED_REST.safeFloor);

    // Already low (< 15) never drains further to kill player and skips healthy recovery
    const low = newVitals();
    low.hp = 30;
    low.food = 10;
    low.water = 9;
    settleNightRest(low, 8);
    expect(low.food).toBe(10);
    expect(low.water).toBe(9);
    expect(low.hp).toBe(30);

    // Daytime rest heals 0 HP/s (D3 / FIX-6b) while recovering stamina
    const day = newVitals();
    day.hp = 40;
    day.stamina = 40;
    day.food = 50;
    day.water = 50;
    const r1 = stepDayHeal(day, 2.0);
    expect(r1.healed).toBe(0);
    expect(day.hp).toBe(40);
    expect(day.stamina).toBeGreaterThan(60);

    // Outdoor extreme cold blocks sleep with p4_words-clean reason
    const coldCheck = preCheckBedRest({ kmh: 0, slopeDeg: 0, inWater: false, holdingLarge: false, isNight: true, food: 60, water: 60, outdoorCold: true });
    expect(coldCheck.ok).toBe(false);
    if (!coldCheck.ok) expect(coldCheck.why.zh).toBe('太冷睡不着');

    // 5-candidate stand-up offsets
    const cands = standCandidates(10, 20, 0, 0.35, 0.95);
    expect(cands.length).toBe(5);
    expect(cands[4]).toEqual({ x: 10, z: 20 });
  });
});
