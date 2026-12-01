/**
 * Tyre wear as Drive Beyond Horizons has it (src/core/modcar/tyres.ts, docs/MODCAR.md §18): four stages of a
 * quarter of a tyre's life each (a road tyre: 40 km of asphalt, ten a stage); rough ground wears a road tyre
 * faster and an off-road tyre slower; sliding six times as fast; in the last stage a tyre may blow, more readily
 * bald and on gravel, and it does: flat, its corner down, said so; a worn tyre in the wet keeps less of its grip.
 */
import { describe, expect, it } from 'vitest';
import { mendPart, newInstance, stockBuild, syncTireCond, TYRE_KIT_TREAD } from '../../src/core/modcar/build';
import { partDef } from '../../src/core/modcar/parts';
import { FLAT_SHRED_KM, ModSystems, type ModEnv } from '../../src/core/modcar/systems';
import { burstPerKm, kmLeft, SLIDE_WEAR, TYRE_STAGES, tyreStage, wearPerMetre, wetGrip } from '../../src/core/modcar/tyres';
import { derive, gripByTread, rrByTread, SURFACE_N, wheelOn } from '../../src/core/modcar/derive';
import { frameDef, hubsOf } from '../../src/core/modcar/frames';
import { rollFound, rollWreck } from '../../src/core/modcar/wrecks';
import type { Build } from '../../src/core/modcar/types';
import { WheelFit } from '../../src/core/vehicle/mods';
import { VehicleSim, type VehicleInput } from '../../src/core/vehicle/sim';
import type { VehicleSpec } from '../../src/core/vehicle/spec';
import { FlatGround, Surface } from '../../src/core/world/ground';

const ENV: ModEnv = { ambientC: 18, dark: false, rain: 0, sun: 1 };

function rig(build: Build = stockBuild('sedan')): { sys: ModSystems; sim: VehicleSim; ground: FlatGround } {
  const sys = new ModSystems(build);
  const sim = new VehicleSim(sys.derived.spec as VehicleSpec);
  sim.reset(0, 0, 0, 0);
  sys.bind(sim);
  return { sys, sim, ground: new FlatGround() };
}

function start(r: ReturnType<typeof rig>): void {
  r.sys.crank(true);
  run(r, 1.5);
  r.sys.crank(false);
}

function run(r: ReturnType<typeof rig>, seconds: number, input: Partial<VehicleInput> = {}, env = ENV): void {
  const inp: VehicleInput = { steer: 0, throttle: 0, brake: 0, handbrake: 0, ...input };
  const n = Math.round(seconds * 120);
  for (let i = 0; i < n; i++) {
    r.sim.substep(inp, r.ground);
    if (i % 4 === 3) r.sys.update(4 / 120, env);
  }
}

describe('ModCar tyre wear (Drive Beyond Horizons)', () => {
  it('has four stages, a quarter of the tread each: new, a little worn, very worn, good luck', () => {
    expect(TYRE_STAGES.map((s) => s.zh)).toEqual(['全新', '有点磨损', '很旧', '听天由命']);
    expect([1, 0.8, 0.76, 0.75, 0.6, 0.5, 0.3, 0.25, 0.1, 0].map(tyreStage)).toEqual([0, 0, 0, 1, 1, 2, 2, 3, 3, 3]);
  });

  it('a road tyre lasts 55 km of asphalt (M3 §8.1); rough ground wears it faster, an off-road tyre slower, a slick fastest', () => {
    const road = partDef('tire_road').tire!;
    const off = partDef('tire_offroad').tire!;
    const slick = partDef('tire_slick').tire!;
    expect(1 / (wearPerMetre(road, Surface.Asphalt) * 1000)).toBeCloseTo(55, 6);
    // (a stage is a quarter of 55 km = 13.75 km of asphalt)
    let tread = 1;
    let km = 0;
    const at: number[] = [];
    while (tread > 0) {
      tread -= wearPerMetre(road, Surface.Asphalt) * 100;
      km += 0.1;
      const st = tyreStage(tread);
      if (at.length < st) at.push(km);
    }
    expect(at.map((x) => Math.round(x))).toEqual([14, 28, 41]);
    expect(Math.round(km)).toBe(55);
    expect(wearPerMetre(road, Surface.Gravel)).toBeGreaterThan(wearPerMetre(road, Surface.Asphalt));
    expect(wearPerMetre(off, Surface.Gravel)).toBeLessThan(wearPerMetre(off, Surface.Asphalt));
    expect(wearPerMetre(off, Surface.Gravel)).toBeLessThan(wearPerMetre(road, Surface.Gravel) / 2);
    expect(wearPerMetre(slick, Surface.Asphalt)).toBeGreaterThan(2 * wearPerMetre(road, Surface.Asphalt));
    expect(SLIDE_WEAR).toBe(6);
    expect(kmLeft(road, 0.5)).toEqual({ bald: 27.5, lastStage: 13.75 });
  });

  it('only a tyre in its last stage may blow, the balder the likelier, more on rough ground', () => {
    expect(burstPerKm(0.3, Surface.Asphalt)).toBe(0);
    expect(burstPerKm(0.25, Surface.Asphalt)).toBeCloseTo(0.02, 6);
    expect(burstPerKm(0, Surface.Asphalt)).toBeCloseTo(0.15, 6);
    expect(burstPerKm(0.1, Surface.Asphalt)).toBeGreaterThan(burstPerKm(0.2, Surface.Asphalt));
    expect(burstPerKm(0.1, Surface.Gravel)).toBeCloseTo(burstPerKm(0.1, Surface.Asphalt) * 2.5, 6);
  });

  it('a worn tyre keeps less of its grip in the wet, on hard ground: a new one, or a dry road, no less', () => {
    expect(wetGrip(1, 1, Surface.Asphalt)).toBe(1);
    expect(wetGrip(0, 0, Surface.Asphalt)).toBe(1);
    expect(wetGrip(0, 1, Surface.Asphalt)).toBeCloseTo(0.65, 6);
    expect(wetGrip(0.5, 1, Surface.Asphalt)).toBeGreaterThan(0.85);
    expect(wetGrip(0, 1, Surface.Grass)).toBe(1);
  });

  it('driven on a bald tyre, sooner or later it blows: flat, its corner down, said so; the wet takes the worn tyres grip', () => {
    const r = rig();
    r.sys.crank(true);
    run(r, 1.5);
    r.sys.crank(false);
    r.sim.setParkBrake(false);
    const hubs = r.sys.derived.wheels;
    const tyre = r.sys.build.parts[hubs[0].hub].sub.tire!;
    tyre.tread = 0.02;
    const mu0 = r.sim.mods.mu[0 * SURFACE_N + Surface.Asphalt];
    run(r, 1, { throttle: 0.4 }, { ...ENV, wet: 1 });
    expect(r.sim.mods.mu[0 * SURFACE_N + Surface.Asphalt]).toBeLessThan(mu0 * 0.8);
    // (some kilometres at speed: at a seventh of a chance a kilometre, a blow-out is all but certain)
    for (let k = 0; k < 40 && !tyre.flat; k++) run(r, 30, { throttle: 0.6 });
    expect(tyre.flat).toBe(true);
    expect(r.sys.bursts).toBeGreaterThan(0);
    expect(r.sys.derived.radiusDrop[r.sys.burstWheel]).toBeGreaterThan(0);
    expect(r.sys.dash.tyres.some((t) => t.flat)).toBe(true);
  });

  it('syncTireCond keeps cond === (flat ? 0 : tread) across newInstance, wrecks, found builds, wear, blowout and mendPart', () => {
    const a = newInstance('tire_road', { tread: 0.62 });
    expect(a.tread).toBeCloseTo(0.62, 6);
    expect(a.cond).toBeCloseTo(0.62, 6);
    const b = newInstance('tire_road', { cond: 0.44 });
    expect(b.tread).toBeCloseTo(0.44, 6);
    expect(b.cond).toBeCloseTo(0.44, 6);
    const c = newInstance('tire_road', { tread: 0.3, cond: 0.9 });
    expect(c.tread).toBeCloseTo(0.3, 6);
    expect(c.cond).toBeCloseTo(0.3, 6);

    // rollWreck (legacy & v8) and rollFound (legacy & v8)
    let checkedWreck = 0;
    for (let seed = 1; seed <= 30; seed++) {
      for (const rules of [undefined, { farM: 250_000, version: 8, top: () => 5 }]) {
        const w = rollWreck(seed, seed % 4, seed % 2 === 0, seed * 3000, false, rules);
        for (const p of Object.values(w.build.parts)) {
          const t = p.sub.tire;
          if (!t) continue;
          checkedWreck++;
          expect(t.cond).toBeCloseTo(t.flat ? 0 : t.tread!, 9);
        }
      }
    }
    expect(checkedWreck).toBeGreaterThan(40);

    let checkedFound = 0;
    for (let seed = 1; seed <= 12; seed++) {
      for (const v8 of [undefined, { s: 40_000 }]) {
        const f = rollFound('sedan', seed, 2, v8);
        for (const { inst } of f.beside) {
          const t = inst.sub.tire;
          if (!t) continue;
          checkedFound++;
          expect(t.cond).toBeCloseTo(t.flat ? 0 : t.tread!, 9);
        }
      }
    }
    expect(checkedFound).toBeGreaterThan(40);

    // Wear -> deterministic blowout -> mendPart
    const r = rig();
    start(r);
    r.sim.setParkBrake(false);
    const tyre = r.sys.build.parts[r.sys.derived.wheels[0].hub].sub.tire!;
    tyre.tread = 0.5;
    syncTireCond(tyre);
    run(r, 8, { throttle: 0.45 });
    expect(tyre.tread!).toBeLessThan(0.5);
    expect(tyre.cond).toBeCloseTo(tyre.tread!, 9);

    tyre.tread = 0.00001;
    syncTireCond(tyre);
    run(r, 1, { throttle: 0.4 });
    expect(tyre.flat).toBe(true);
    expect(tyre.cond).toBe(0);

    tyre.flatKm = 1.8;
    expect(mendPart(tyre, 'tire', 0.5)).toBe(true);
    expect(tyre.flat).toBe(false);
    expect(tyre.flatKm).toBeUndefined();
    expect(tyre.tread).toBeCloseTo(TYRE_KIT_TREAD, 6);
    expect(tyre.cond).toBeCloseTo(tyre.tread!, 9);
  });

  it('overload loadK scales tyre wear up to 1.3x cap (M3 §8.1), and off-road tyres wear 1.2x faster on hard asphalt', () => {
    const off = partDef('tire_offroad').tire!;
    const mud = partDef('tire_mud').tire!;
    const tractor = partDef('tire_tractor').tire!;
    const road = partDef('tire_road').tire!;
    expect(wearPerMetre(off, Surface.Asphalt)).toBeCloseTo(1.2 / (off.life * 1000), 12);
    expect(wearPerMetre(mud, Surface.Asphalt)).toBeCloseTo(1.2 / (mud.life * 1000), 12);
    expect(wearPerMetre(tractor, Surface.Asphalt)).toBeCloseTo(1.2 / (tractor.life * 1000), 12);
    expect(wearPerMetre(road, Surface.Asphalt)).toBeCloseTo(1 / (road.life * 1000), 12);

    const measureWearPerMetre = (extraKgFactor: number): number => {
      const b = stockBuild('sedan');
      const stockMass = derive(b).stockMass;
      if (extraKgFactor > 0) b.cargo = [{ m: stockMass * extraKgFactor, x: 0, y: 0.5, z: 0 }];
      const r = rig(b);
      start(r);
      r.sim.setParkBrake(false);
      // Warm up rolling smoothly with no wheelspin
      run(r, 2, { throttle: 0.45 });
      const t0 = r.sys.build.parts[r.sys.derived.wheels[0].hub].sub.tire!.tread!;
      const rolled0 = r.sim.wheels[0].rolled;
      const slid0 = r.sim.wheels[0].slid;
      run(r, 15, { throttle: 0.45 });
      const t1 = r.sys.build.parts[r.sys.derived.wheels[0].hub].sub.tire!.tread!;
      const effDist = r.sim.wheels[0].rolled - rolled0 + (r.sim.wheels[0].slid - slid0) * SLIDE_WEAR;
      expect(effDist).toBeGreaterThan(20);
      return (t0 - t1) / effDist;
    };

    const rateStock = measureWearPerMetre(0);
    const rateMid = measureWearPerMetre(0.15);
    const rateCap = measureWearPerMetre(0.8);
    const rateOverCap = measureWearPerMetre(1.5);
    expect(rateMid / rateStock).toBeCloseTo(1.15, 2);
    expect(rateCap / rateStock).toBeCloseTo(1.3, 2);
    expect(rateOverCap / rateStock).toBeCloseTo(1.3, 2);
  });

  it('4-stage progressive gripByTread & rrByTread, plus flat dry (0.38x), flat wet (~0.247x even at tread 0.20), and flat rr (3.50x)', () => {
    expect(gripByTread(1)).toBeCloseTo(1.0, 6);
    expect(gripByTread(0.5)).toBeCloseTo(0.5 + 0.5 * Math.pow(0.5, 0.65), 6);
    expect(gripByTread(0.25)).toBeCloseTo(0.5 + 0.5 * Math.pow(0.25, 0.65), 6);
    expect(gripByTread(0)).toBeCloseTo(0.5, 6);
    expect(gripByTread(1)).toBeGreaterThan(gripByTread(0.75));
    expect(gripByTread(0.75)).toBeGreaterThan(gripByTread(0.5));
    expect(gripByTread(0.5)).toBeGreaterThan(gripByTread(0.25));
    expect(gripByTread(0.25)).toBeGreaterThan(gripByTread(0));

    expect(rrByTread(1)).toBeCloseTo(1.0, 6);
    expect(rrByTread(0.5)).toBeCloseTo(1.055, 6);
    expect(rrByTread(0.25)).toBeCloseTo(1 + 0.22 * 0.75 * 0.75, 6);
    expect(rrByTread(0)).toBeCloseTo(1.22, 6);

    const b = stockBuild('sedan', { fuel: 1 });
    const flHub = hubsOf(frameDef('sedan')).fl;
    const road = partDef('tire_road').tire!;
    const newW = wheelOn(b, flHub);
    const tyre = b.parts[flHub.id].sub.tire!;
    tyre.tread = 0.2;
    tyre.flat = true;
    syncTireCond(tyre);
    const flatW = wheelOn(b, flHub);
    expect(flatW.grip[Surface.Asphalt]).toBeCloseTo(road.grip[Surface.Asphalt] * 0.38, 6);
    expect(flatW.grip[Surface.Asphalt] / newW.grip[Surface.Asphalt]).toBeCloseTo(0.38, 6);
    expect(flatW.rr).toBeCloseTo(road.rr * 3.5, 6);

    // Wet road on a punctured tyre with tread = 0.20 still uses effTread = 0 -> 0.38 * 0.65 = 0.247x
    const r = rig(b);
    r.sim.setParkBrake(false);
    start(r);
    run(r, 0.5, { throttle: 0.2 }, { ...ENV, wet: 1 });
    expect(r.sim.mods.mu[0 * SURFACE_N + Surface.Asphalt]).toBeCloseTo(road.grip[Surface.Asphalt] * 0.38 * 0.65, 4);
  });

  it('reaching 0% tread while rolling triggers a 100% deterministic blowout immediately', () => {
    const r = rig();
    start(r);
    r.sim.setParkBrake(false);
    const tyre = r.sys.build.parts[r.sys.derived.wheels[0].hub].sub.tire!;
    tyre.tread = 0;
    syncTireCond(tyre);
    expect(tyre.flat).toBeFalsy();
    run(r, 0.5, { throttle: 0.4 });
    expect(tyre.flat).toBe(true);
    expect(tyre.cond).toBe(0);
    expect(r.sys.bursts).toBe(1);
    expect(r.sys.burstWheel).toBe(0);
    expect(r.sim.mods.radiusDrop[0]).toBeGreaterThan(0);
  });

  it('steerPull wires through simlink: flat corners (±0.016 front, ±0.005 rear), front wear delta (±0.005 cap), and 0 on motorcycles', () => {
    const checkFlat = (hubId: string, expected: number): void => {
      const b = stockBuild('sedan');
      const t = b.parts[hubId].sub.tire!;
      t.flat = true;
      syncTireCond(t);
      const r = rig(b);
      expect(r.sys.derived.steerPull).toBeCloseTo(expected, 6);
      expect(r.sim.mods.steerPull).toBeCloseTo(expected, 6);
    };
    checkFlat('hub_FL', -0.016);
    checkFlat('hub_FR', +0.016);
    checkFlat('hub_RL', -0.005);
    checkFlat('hub_RR', +0.005);

    // Both front flat cancel out
    const bothF = stockBuild('sedan');
    bothF.parts.hub_FL.sub.tire!.flat = true;
    bothF.parts.hub_FR.sub.tire!.flat = true;
    expect(rig(bothF).sim.mods.steerPull).toBeCloseTo(0, 6);

    // Non-flat front wear delta pulls gently towards balder side and clamps at ±0.005
    const wearRight = stockBuild('sedan');
    wearRight.parts.hub_FL.sub.tire!.tread = 1.0;
    wearRight.parts.hub_FR.sub.tire!.tread = 0.5;
    expect(rig(wearRight).sim.mods.steerPull).toBeCloseTo(0.003, 6);

    const wearCapLeft = stockBuild('sedan');
    wearCapLeft.parts.hub_FL.sub.tire!.tread = 0.05;
    wearCapLeft.parts.hub_FR.sub.tire!.tread = 1.0;
    expect(rig(wearCapLeft).sim.mods.steerPull).toBeCloseTo(-0.005, 6);

    const wearCapRight = stockBuild('sedan');
    wearCapRight.parts.hub_FL.sub.tire!.tread = 1.0;
    wearCapRight.parts.hub_FR.sub.tire!.tread = 0.05;
    expect(rig(wearCapRight).sim.mods.steerPull).toBeCloseTo(0.005, 6);

    // Motorcycle (frame.balance === true): always strictly 0
    const moto = stockBuild('moto');
    const motoHub = hubsOf(frameDef('moto')).fl.id;
    moto.parts[motoHub].sub.tire!.flat = true;
    syncTireCond(moto.parts[motoHub].sub.tire!);
    const mr = rig(moto);
    expect(mr.sys.derived.frame.balance).toBe(true);
    expect(mr.sys.derived.steerPull).toBe(0);
    expect(mr.sim.mods.steerPull).toBe(0);
  });

  it('driving flat accumulates flatKm (2x above 50 km/h) and shreds to bare rim at 3.5 km, updating wheelFit, radiusOffset and clearing flat steerPull', () => {
    // 1x vs 2x flatKm rate below vs above 50 km/h
    const measureFlatRate = (throttle: number, warmupS: number, minKmh: number, maxKmh: number): number => {
      const b = stockBuild('sedan', { fuel: 1 });
      const t = b.parts.hub_FL.sub.tire!;
      t.flat = true;
      syncTireCond(t);
      const r = rig(b);
      start(r);
      r.sim.setParkBrake(false);
      run(r, warmupS, { throttle });
      expect(r.sim.kmh).toBeGreaterThanOrEqual(minKmh);
      expect(r.sim.kmh).toBeLessThanOrEqual(maxKmh);
      const fk0 = t.flatKm ?? 0;
      const dist0 = r.sim.wheels[0].rolled + r.sim.wheels[0].slid;
      run(r, 5, { throttle });
      expect(r.sim.kmh).toBeGreaterThanOrEqual(minKmh);
      expect(r.sim.kmh).toBeLessThanOrEqual(maxKmh);
      const fk1 = t.flatKm ?? 0;
      const distKm = (r.sim.wheels[0].rolled + r.sim.wheels[0].slid - dist0) / 1000;
      expect(distKm).toBeGreaterThan(0.01);
      return (fk1 - fk0) / distKm;
    };
    const slowRate = measureFlatRate(0.35, 3, 5, 45);
    const fastRate = measureFlatRate(1.0, 12, 55, 220);
    expect(slowRate).toBeCloseTo(1.0, 2);
    expect(fastRate).toBeCloseTo(2.0, 2);

    // Shred at FLAT_SHRED_KM (3.5 km) -> hub.sub.tire deleted, WheelFit.Rim, radiusOffset updated, flat steerPull cleared
    const b = stockBuild('sedan', { fuel: 1 });
    const fl = b.parts.hub_FL.sub.tire!;
    fl.flat = true;
    fl.flatKm = FLAT_SHRED_KM - 0.15;
    syncTireCond(fl);
    const r = rig(b);
    start(r);
    r.sim.setParkBrake(false);
    expect(r.sim.mods.wheelFit[0]).toBe(WheelFit.Tyre);
    expect(r.sim.mods.steerPull).toBeCloseTo(-0.016, 6);
    expect(r.sim.mods.radiusOffset[0]).toBeCloseTo(0, 6);

    for (let k = 0; k < 30 && r.sys.build.parts.hub_FL.sub.tire; k++) {
      run(r, 1, { throttle: 0.7 });
    }
    expect(r.sys.build.parts.hub_FL.sub.tire).toBeUndefined();
    expect(r.sys.shreds).toBe(1);
    expect(r.sys.shredWheel).toBe(0);
    expect(r.sim.mods.wheelFit[0]).toBe(WheelFit.Rim);
    expect(r.sim.mods.radiusOffset[0]).toBeLessThan(-0.04);
    expect(r.sim.mods.radiusDrop[0]).toBe(0);
    expect(r.sim.mods.steerPull).toBeCloseTo(0, 6);
  });

  it('knocks() at v >= 6 m/s damages struck-axle tyres once (deduped on moto hub_F) and bursts worn (< 25%) tyres with immediate wheel-mod refresh', () => {
    // Front hit on sedan damages FL & FR only, leaving RL & RR untouched
    const s = rig(stockBuild('sedan'));
    s.sim.hits++;
    s.sim.lastHitSpeed = 12;
    s.sim.lastHitFront = true;
    s.sys.update(1 / 30, ENV);
    const p = s.sys.build.parts;
    expect(p.hub_FL.sub.tire!.tread!).toBeLessThan(1);
    expect(p.hub_FR.sub.tire!.tread!).toBeLessThan(1);
    expect(p.hub_FL.sub.tire!.cond).toBeCloseTo(p.hub_FL.sub.tire!.tread!, 9);
    expect(p.hub_RL.sub.tire!.tread!).toBe(1);
    expect(p.hub_RR.sub.tire!.tread!).toBe(1);

    // Motorcycle front hit: hub_F is shared by wheels[0] & wheels[1], must only be damaged ONCE
    const m = rig(stockBuild('moto'));
    const motoFrontHub = m.sys.derived.wheels[0].hub;
    expect(m.sys.derived.wheels[1].hub).toBe(motoFrontHub);
    m.sim.hits++;
    m.sim.lastHitSpeed = 12;
    m.sim.lastHitFront = true;
    m.sys.update(1 / 30, ENV);
    const expectedMotoDmg = Math.min(0.35, (12 - 5) * 0.018);
    expect(1 - m.sys.build.parts[motoFrontHub].sub.tire!.tread!).toBeCloseTo(expectedMotoDmg, 6);
    expect(m.sys.build.parts[motoFrontHub].sub.tire!.cond).toBeCloseTo(m.sys.build.parts[motoFrontHub].sub.tire!.tread!, 9);

    // Worn (< 25%) tyre on struck axle bursts on impact and immediately refreshes radiusDrop, steerPull, and mu
    let burstWithTreadLeft = false;
    for (let trial = 0; trial < 20 && !burstWithTreadLeft; trial++) {
      const w = rig(stockBuild('sedan'));
      const fl = w.sys.build.parts.hub_FL.sub.tire!;
      fl.tread = 0.22;
      syncTireCond(fl);
      w.sys.rebuild();
      const muBefore = w.sim.mods.mu[0 * SURFACE_N + Surface.Asphalt];
      w.sim.hits++;
      w.sim.lastHitSpeed = 12;
      w.sim.lastHitFront = true;
      w.sys.update(1 / 30, ENV);
      if (fl.flat && fl.tread! > 0) {
        burstWithTreadLeft = true;
        expect(fl.cond).toBe(0);
        expect(w.sys.bursts).toBeGreaterThanOrEqual(1);
        expect(w.sim.mods.radiusDrop[0]).toBeGreaterThan(0);
        expect(w.sim.mods.steerPull).toBeCloseTo(-0.016, 6);
        expect(w.sim.mods.mu[0 * SURFACE_N + Surface.Asphalt]).toBeLessThan(muBefore * 0.7);
      }
    }
    expect(burstWithTreadLeft).toBe(true);
  });
});
