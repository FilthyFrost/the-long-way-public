/**
 * J7 (docs/V3/plan/growth.md §五): the car's wear, as rules.
 *   - the engine wears running, fourteen points an hour (elevated wear multiplier 1.3 times); past 85% heat much faster;
 *     worn out it limps rather than seizing
 *   - it burns oil by how worn it is: a sound one hardly any, a worn one up to a litre an hour
 *   - the radiator loses water running, coolant three times slower; poured in, a mix
 *   - dirt by the ground (asphalt 0.024 a kilometre, soft ground 0.15); the rain washes some off
 *   - pushed with the engine off, a flat battery takes a little (enough to crank once)
 *   - the mending kits (Nomad Drive's): the engine +50, a tyre +50 with its flat fixed and tread back, the battery +65
 *   - a part's condition in four words
 */
import { describe, expect, it } from 'vitest';
import { decodeBuild, mendPart, newInstance, TYRE_KIT_TREAD } from '../../src/core/modcar/build';
import { partDef } from '../../src/core/modcar/parts';
import { ModSystems, type ModEnv } from '../../src/core/modcar/systems';
import type { Build } from '../../src/core/modcar/types';
import { VehicleSim, type VehicleInput } from '../../src/core/vehicle/sim';
import type { VehicleSpec } from '../../src/core/vehicle/spec';
import { FlatGround } from '../../src/core/world/ground';
import { newTool, pour } from '../../src/core/modcar/tools';
import { condWord } from '../../src/game/modcar/cards';

const ENV: ModEnv = { ambientC: 18, dark: false, rain: 0, sun: 1 };

function rig(build: Build): { sys: ModSystems; sim: VehicleSim; ground: FlatGround } {
  const sys = new ModSystems(build);
  const sim = new VehicleSim(sys.derived.spec as VehicleSpec);
  sim.reset(0, 0, 0, 0);
  sys.bind(sim);
  return { sys, sim, ground: new FlatGround() };
}

function run(r: ReturnType<typeof rig>, seconds: number, input: Partial<VehicleInput> = {}, env = ENV): void {
  const inp: VehicleInput = { steer: 0, throttle: 0, brake: 0, handbrake: 0, ...input };
  const n = Math.round(seconds * 120);
  for (let i = 0; i < n; i++) {
    r.sim.substep(inp, r.ground);
    if (i % 4 === 3) r.sys.update(4 / 120, env);
  }
}

function start(r: ReturnType<typeof rig>): void {
  r.sys.crank(true);
  run(r, 1.5);
  r.sys.crank(false);
}

describe('J7: the car wears', () => {
  it('the engine: v10 hybrid wear (0.06/h idling + 0.0055/km), elevated wear multiplier faster; B6 oil burn scales as sump percentage (1.1->2.5%/min, 0.5x idling)', () => {
    const r = rig(decodeBuild('stock:sedan', { fuel: 1 }));
    const eng = r.sys.build.parts.engine;
    const sumpL = partDef(eng.part).engine!.oilL;
    eng.cond = 1;
    start(r);
    const oil0 = eng.fluids.oilL!;
    run(r, 600);
    // (ten minutes idling: 0.06/6 = 0.01; a sound engine burns ~1.1%/min * 0.5 idle * 10 min = 5.5% of sump)
    expect(1 - eng.cond).toBeCloseTo(0.06 / 6, 3);
    expect(oil0 - eng.fluids.oilL!).toBeCloseTo(sumpL * 0.011 * 0.5 * 10, 2);
    // a worn one: faster sump-% oil burn (x wearK)
    const w = rig(decodeBuild('stock:sedan', { fuel: 1 }));
    const we = w.sys.build.parts.engine;
    we.cond = 0.45;
    w.sys.wearK = 1.3;
    start(w);
    const o1 = we.fluids.oilL!;
    run(w, 600);
    expect(0.45 - we.cond).toBeCloseTo((0.06 / 6) * 1.3, 3);
    const burnt = o1 - we.fluids.oilL!;
    const expectedWorn = sumpL * (0.011 + (0.025 - 0.011) * (1 - 0.4435)) * 0.5 * 10 * 1.3;
    expect(burnt).toBeGreaterThan(expectedWorn * 0.9);
    expect(burnt).toBeLessThan(expectedWorn * 1.1);
  });

  it('the radiator: B8 capacity-% evaporation (water 3.2%/min vs coolant 1.4%/min); pouring coolant makes a mix', () => {
    const r = rig(decodeBuild('stock:sedan', { fuel: 1 }));
    const rad = r.sys.build.parts.radiator;
    const radCapL = partDef(rad.part).radiator!.coolantL;
    rad.fluids.coolantL = radCapL;
    start(r);
    const l0 = rad.fluids.coolantL!;
    run(r, 600);
    expect(l0 - rad.fluids.coolantL!).toBeCloseTo(radCapL * 0.032 * 10, 2);
    // half the water out, coolant poured in: a mix
    rad.fluids.coolantL = 2.5;
    const jug = newTool('bottle', { litres: 5 });
    jug.coolant = true;
    let moved = 0;
    for (let i = 0; i < 200; i++) moved += pour(jug, r.sys.build, 0.05);
    expect(moved).toBeCloseTo(2.5, 6);
    expect(rad.fluids.coolantMix).toBeCloseTo(0.5, 6);
    const l = rad.fluids.coolantL!;
    run(r, 600);
    expect(l - rad.fluids.coolantL!).toBeCloseTo(radCapL * (0.032 * 0.5 + 0.014 * 0.5) * 10, 2);
  });

  it('dirt by the ground: 0.024 a kilometre on asphalt; the rain washes it', () => {
    const r = rig(decodeBuild('stock:sedan', { fuel: 1 }));
    r.sys.build.dirt = 0;
    start(r);
    r.sim.setParkBrake(false);
    const odo0 = r.sim.odometer;
    run(r, 60, { throttle: 0.6 }, { ...ENV, surface: 0 });
    const km = (r.sim.odometer - odo0) / 1000;
    expect(km).toBeGreaterThan(0.3);
    expect(r.sys.build.dirt / km).toBeCloseTo(0.024, 3);
    const d = r.sys.build.dirt;
    run(r, 60, { throttle: 0, brake: 1 }, { ...ENV, rain: 1, surface: 0 });
    expect(r.sys.build.dirt).toBeLessThan(d);
  });

  it('pushed with the engine off, a flat battery never charges from rolling', () => {
    const r = rig(decodeBuild('stock:sedan', { fuel: 1 }));
    const bat = r.sys.build.parts.battery;
    bat.fluids.charge = 0;
    r.sim.setParkBrake(false);
    // (rolled 100 m with engine stopped: no free alternator push-charging)
    for (let i = 0; i < 200; i++) {
      r.sim.vx = 3;
      run(r, 0.25);
    }
    expect(r.sim.odometer).toBeGreaterThan(80);
    expect(bat.fluids.charge).toBe(0);
  });

  it("the mending kits (Nomad Drive's): the engine +50, a tyre +50 and its flat fixed and tread back, the battery +65; nothing else", () => {
    const eng = newInstance('eng_i4', { cond: 0.3 });
    expect(mendPart(eng, 'engine', 0.5)).toBe(true);
    expect(eng.cond).toBeCloseTo(0.8, 6);
    mendPart(eng, 'engine', 0.5);
    expect(eng.cond).toBe(1);
    const tyre = newInstance('tire_road', { tread: 0.2, cond: 0.4 });
    tyre.flat = true;
    tyre.flatKm = 2.0;
    expect(mendPart(tyre, 'tire', 0.5)).toBe(true);
    expect(tyre.flat).toBe(false);
    expect(tyre.flatKm).toBeUndefined();
    expect(TYRE_KIT_TREAD).toBe(0.5);
    expect(tyre.tread).toBeCloseTo(0.7, 6);
    expect(tyre.cond).toBeCloseTo(0.7, 6);
    const bat = newInstance('bat_std', { charge: 0.1 });
    expect(mendPart(bat, 'battery', 0.65)).toBe(true);
    expect(bat.fluids.charge).toBeCloseTo(0.75, 6);
    expect(mendPart(newInstance('door_stock'), 'engine', 0.5)).toBe(false);
    expect(mendPart(newInstance('rim_steel13'), 'tire', 0.5)).toBe(false);
  });

  it("a part's condition in four words", () => {
    expect([0.1, 0.45, 0.7, 0.9].map(condWord)).toEqual(['差', '一般', '好', '很好']);
  });
});
