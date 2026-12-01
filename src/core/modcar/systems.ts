/**
 * A ModCar build alive (docs/MODCAR.md §3, §5): the key and the starter, fuel by type, oil, coolant
 * temperature, the battery, lamps and horn, turbo lag, the brakes' heat (§22), wear and dirt. Reads what the simulation did and
 * writes `sim.mods`, `sim.engineOn`, `sim.cranking` — the same narrow link as the old slot systems
 * (src/core/vehicle/systems), but everything comes from the parts that are actually fitted.
 *
 * Game scale: the world is compressed about five to one (VehicleSpec.fuel), so electricity and heat run
 * five times faster than in a real car as well.
 */
import type { VehicleSim } from '../vehicle/sim';
import { BRAKE_HEAT, brakeBite, heatKindOf, stepBrakeHeat, type BrakeHeatKind } from './brakeHeat';
import { syncTireCond } from './build';
import { frameDef } from './frames';
import { derive, SURFACE_N, tankFuel, type Derived } from './derive';
import { burstPerKm, OVERLOAD_WEAR_CAP, SLIDE_WEAR, wearPerMetre, wetGrip } from './tyres';
import { Surface } from '../world/ground';
import { isManuallyCleanable, isMechanicalPart, mechanicalWearVisual, partDef } from './parts';
import { batteryCharge, crankProblems, driveProblems, fuelQuality, runProblems, type Problem } from './rules';
import { applyToSim, applyWheelMods } from './simlink';
import type { Build, PartInstance, Text } from './types';

const GAME = 5;
/** how much tread a tyre loses before its grip is derived again (a fraction of new) */
const GRIP_TREAD_STEP = 0.005;
const AMBIENT_DEFAULT = 15;
const HARD_SURFACES = [Surface.Asphalt, Surface.Gravel] as const;

/** decoupled 0..100 engine thermal thresholds & cooling rates */
export const HEAT_WARN = 65;
export const HEAT_HOT = 85;
export const HEAT_SHUTDOWN = 95;
export const HEAT_UNLOCK = 55;
export const GROUND_COOL_DRY = 2.6;
export const GROUND_COOL_WET = 3.6;
export const HAND_COOL_RATE = 0.9;
export const CARGO_COOL_RATE = 0.6;
export const REFILL_ABSORB_WATER = 3.5;
export const REFILL_ABSORB_COOLANT = 5.5;
export const REFILL_ABSORB_CAP = 25;
/** cumulative km driven on a flat tyre before the shredded rubber comes off (bare rim) */
export const FLAT_SHRED_KM = 3.5;

/**
 * World v9 four-system wear (Milestone 3 §8.1–8.2):
 *   - Engine: 0.10/h time wear + 0.0035/km distance wear (x wearK); overheat past 85% heat wears 0.00045/s per point x wearK;
 *     oil burn 0.08 L/h (new) -> 1.0 L/h (worn) x wearK; low oil (<15%) wears 0.004/s x wearK.
 *     At cond <= 0 (limp mode): true 0.68x torque <= 20 km/h tapering to 0 at LIMP_KMH = 26 km/h, and intact-cooling
 *     steady-state heat clamped <= LIMP_HEAT_CAP (82%) so low-speed crawling never triggers 95% overheat stall lock.
 *   - Radiator (stateless, no temperature/boiling): WATER_H = 0.38 L/h, COOLANT_H = 0.08 L/h, scaled by engine
 *     displacement/heat & hot ambient (>25°C) x wearK; pure water ages radiator 0.05/h (coolant 0.02/h);
 *     cond scales cooling via 2c - c^2 and leaks < 0.35.
 */
export const ENGINE_WEAR_H = 0.1;
export const ENGINE_WEAR_KM = 0.0035;
export const LIMP_KMH = 26;
export const LIMP_HEAT_CAP = 82;
const OIL_SOUND = 0.08;
const OIL_WORN = 1.0;
const WATER_H = 0.38;
const COOLANT_H = 0.08;
/** starter draw at game scale (kW), interior dome light (W), and max alternator output while running (1,100 W at 1x scale) */
const STARTER_KW = 1.6 * GAME;
export const CEILING_W = 15;
export const ALTERNATOR_W = 1100;
/** the share of the unified battery that living appliances preserve so the engine can always crank */
export const STARTER_KEEP = 0.2;

/** realistic alternator output (W at 1x scale) scaled by engine rated power: 0 when no engine, up to ALTERNATOR_W */
export function alternatorWattsOf(peakKw: number): number {
  if (!Number.isFinite(peakKw) || peakKw <= 0) return 0;
  return Math.min(ALTERNATOR_W, Math.round(Math.max(120, Math.min(ALTERNATOR_W, 120 + peakKw * 18))));
}

/** minimum passive engine heat floor (0..40) corresponding to ambient temperature (°C) on the calibrated gauge */
export function ambientHeatFloor(ambientC: number): number {
  const c = Number.isFinite(ambientC) ? ambientC : AMBIENT_DEFAULT;
  return Math.max(0, Math.min(40, (c - 20) * (65 / 85)));
}

/** calibrated piecewise mapping from 0..100 engine heat to dashboard gauge °C (0→20, 65→105 warn, 85→119 red, 100→130) */
export function heatToCoolantC(heat: number): number {
  const h = Number.isFinite(heat) ? Math.max(0, Math.min(100, heat)) : 0;
  if (h <= 65) return 20 + (h / 65) * 85;
  if (h <= 85) return 105 + ((h - 65) / 20) * 14;
  return 119 + ((h - 85) / 15) * 11;
}

/** displacement & heat coolant evaporation multiplier for water-cooled engines (0.75..2.0) */
export function engineCoolantScale(oilL: number, cylinders: number, heat: number): number {
  const s = Math.pow(Math.max(0.2, oilL) / 3.5, 0.45) * Math.pow(Math.max(1, cylinders) / 4, 0.35) * heat;
  return Math.max(0.75, Math.min(2.0, s));
}

/** authoritative 0..100 engine thermal level (migrates legacy tempC losslessly if heat is absent) */
export function engineHeatOf(inst: PartInstance | null | undefined): number {
  if (!inst) return 0;
  if (typeof inst.heat === 'number' && Number.isFinite(inst.heat)) {
    return Math.max(0, Math.min(100, inst.heat));
  }
  if (typeof inst.tempC === 'number' && Number.isFinite(inst.tempC)) {
    return Math.max(0, Math.min(100, (inst.tempC - 20) / 1.1));
  }
  return 0;
}

/** cool a detached (loose, held, or cargo-stowed) hot engine linearly down to ambient floor and unlock <= 55% */
export function coolLooseEngine(inst: PartInstance, dt: number, wet = false, mode: 'ground' | 'hand' | 'cargo' = 'ground', ambientC = AMBIENT_DEFAULT): number {
  if (!partDef(inst.part).engine) return engineHeatOf(inst);
  const cur = engineHeatOf(inst);
  if (inst.tempC !== undefined) delete inst.tempC;
  const floor = ambientHeatFloor(ambientC);
  if (cur <= floor) {
    inst.heat = cur;
    if (inst.overheatLock && inst.heat <= HEAT_UNLOCK) delete inst.overheatLock;
    if (inst.refillAbsorbed !== undefined && cur <= floor + 0.01) delete inst.refillAbsorbed;
    return inst.heat;
  }
  const rate = mode === 'ground' ? (wet ? GROUND_COOL_WET : GROUND_COOL_DRY) : mode === 'hand' ? HAND_COOL_RATE : CARGO_COOL_RATE;
  const step = Number.isFinite(dt) && dt > 0 ? dt * rate : 0;
  const next = Math.max(floor, cur - step);
  inst.heat = next - floor < 0.01 ? floor : next;
  if (inst.overheatLock && inst.heat <= HEAT_UNLOCK) delete inst.overheatLock;
  if (inst.refillAbsorbed !== undefined && inst.heat <= floor + 0.01) delete inst.refillAbsorbed;
  return inst.heat;
}

/** what is still in the tank when the gauge's needle is at the bottom (L): two litres, an eighth of a small tank */
export function fuelReserve(tankL: number): number {
  return Math.min(2, tankL * 0.125);
}

/**
 * Monotonically advance a mechanical part's visual wear channels (dirt, rust, crust) when damage rises
 * (`nextDmg > prevDmg`). Applies incremental deltas bounded by `mechanicalWearVisual(cat, nextDmg)` so
 * freshly repaired parts never pop back to worn visuals and cyclic discharge cannot inflate past depth.
 * Never overwrites downward or modifies non-mechanical parts.
 */
export function advanceMechanicalWear(inst: PartInstance, prevDmg: number, nextDmg: number): void {
  const p0 = Number.isFinite(prevDmg) ? Math.max(0, Math.min(1, prevDmg)) : 0;
  const p1 = Number.isFinite(nextDmg) ? Math.max(0, Math.min(1, nextDmg)) : 0;
  if (p1 <= p0) return;
  const cat = partDef(inst.part).cat;
  if (!isMechanicalPart(cat)) return;
  const v0 = mechanicalWearVisual(cat, p0);
  const v1 = mechanicalWearVisual(cat, p1);
  const dDirt = Math.max(0, v1.dirt - v0.dirt);
  const dRust = Math.max(0, v1.rust - v0.rust);
  const dCrust = Math.max(0, v1.crust - v0.crust);
  const curDirt = Number.isFinite(inst.dirt) ? inst.dirt : 0;
  const curRust = Number.isFinite(inst.rust) ? inst.rust : 0;
  const curCrust = Number.isFinite(inst.crust) ? inst.crust! : 0;
  const nextDirt = Math.max(curDirt, Math.min(v1.dirt, curDirt + dDirt));
  const nextRust = Math.max(curRust, Math.min(v1.rust, curRust + dRust));
  const nextCrust = Math.max(curCrust, Math.min(v1.crust, curCrust + dCrust));
  if (nextDirt > curDirt) inst.dirt = nextDirt;
  if (nextRust > curRust) inst.rust = nextRust;
  if (nextCrust > curCrust) inst.crust = nextCrust;
  if (inst.polish !== undefined && inst.polish > 0) {
    inst.polish = Math.max(0, inst.polish - (p1 - p0));
  }
}

export type LightSwitch = 'off' | 'low' | 'high';

/** what each wheel is called (0 FL, 1 FR, 2 RL, 3 RR) */
const WHEEL_ZH = ['左前胎', '右前胎', '左后胎', '右后胎'];

export interface ModEnv {
  ambientC: number;
  dark: boolean;
  rain: number;
  /** how wet the road is (0 dry … 1 soaked): a worn tyre's grip in it (tyres.ts) */
  wet?: number;
  /** 0 night … 1 full sun (solar panels) */
  sun: number;
  /** ground surface under the vehicle (src/core/world/ground.ts), for dirt */
  surface?: number;
  /** the time of day (h, 0…24), for the cab's clock */
  hour?: number;
  /** true when bonnet is absent or propped open (empty-radiator stopped cooling: 0.90/s vs 0.55/s closed) */
  hoodOpen?: boolean;
  /** true when the vehicle's interior dome light is switched on (chassis load draining down to 0%) */
  domeOn?: boolean;
  /** true when an external power system (Power.step) settles the unified net power ledger once per frame */
  deferPower?: boolean;
}

export interface Dash {
  rpm: number;
  kmh: number;
  /** the gauge's needle, 0…1 (0 with no tank): at the bottom with the reserve still in it (fuelReserve) */
  fuel: number;
  /** what is in the tank (L), and what it holds */
  fuelL: number;
  tankL: number;
  /** the cab's instruments beside the gauges (docs/V3/plan/finish.md §五): the odometer (km), the air outside (°C), the clock (h) */
  odoKm: number;
  outC: number;
  hour: number;
  coolantC: number;
  battery: number;
  oil: number;
  running: boolean;
  cranking: boolean;
  gearLabel: string;
  handbrake: boolean;
  lights: LightSwitch;
  lightsOn: boolean;
  horn: boolean;
  hornSound: string;
  /** turbo boost 0…1 (for the gauge and the whistle) */
  boost: number;
  /** what the car is telling you right now (self-check, a stall, overheating) */
  message: { code: string; text: Text } | null;
  lamps: { battery: boolean; oil: boolean; temp: boolean; fuel: boolean; check: boolean };
  /** the four tyres (FL, FR, RL, RR): tread left (−1: no tyre on that corner), blown */
  tyres: { tread: number; flat: boolean }[];
  /** the brakes (FL, FR, RL, RR): how hot (°C), how much they still bite (1 cold … faded) */
  brakes: { c: number; bite: number }[];
}

export class ModSystems {
  derived: Derived;
  sim: VehicleSim | null = null;
  running = false;
  /** how fast this vehicle wears, times the game's (the difficulty: core/modcar/difficulty.ts) */
  wearK = 1;
  /** worn out: it limps (said once) */
  private limpSaid = false;
  cranking = false;
  lights: LightSwitch = 'off';
  horn = false;
  /** the radio switched on (it draws its watts only then) */
  radioOn = false;
  /** assist: stopped, S drives backwards (else the gear lever has to go to R) */
  assistReverse = true;
  /** authoritative engine thermal level (0..100) */
  heat = 0;
  /** one-way calibrated dashboard projection (heatToCoolantC) for analog cab gauges */
  coolantC = 20;
  /** turbo spool 0…1 */
  boost = 0;
  /** seconds the starter has turned */
  private crankT = 0;
  /** overheat thermal lockout (heat >= 95%) — blocks cranking until cooled <= 55% or cold engine swapped */
  overheatLock = false;
  private engineUid = '';
  private lockedUid = '';
  /** cumulative heat absorbed via radiator refills in current stopped/overheat cycle (capped at REFILL_ABSORB_CAP) */
  private refillAbsorbed = 0;
  /** hysteresis latch: true after appliances were shed at the 20% starter-keep reserve */
  private applianceCut = false;
  /** hysteresis latch: true after parked exterior lights were shed at the 20% starter-keep reserve */
  lightsCut = false;
  /** true when the vehicle's interior dome light is actually powered and illuminated */
  domeLit = false;
  /** live electrical telemetry (W at 1x player-facing wattage scale) for HUD power readouts */
  altW = 0;
  solarW = 0;
  carLoadW = 0;
  applianceW = 0;
  /** coughing on bad fuel: seconds until it dies */
  private sputter = -1;
  private message: Dash['message'] = null;
  private messageT = 0;
  private lastFuelUsed = 0;
  private readonly rolled = [0, 0, 0, 0];
  private readonly slid = [0, 0, 0, 0];
  /** the tread of each wheel's tyre when its grip was last put in force */
  private readonly gripTread = [1, 1, 1, 1];
  /** tyres that blew so far (the game hears each one), and the wheel of the last (0 FL, 1 FR, 2 RL, 3 RR) */
  bursts = 0;
  burstWheel = -1;
  /** flat tyres shredded off to bare rims so far, and the wheel of the last (0 FL, 1 FR, 2 RL, 3 RR) */
  shreds = 0;
  shredWheel = -1;
  /** the road's wetness the worn tyres' grip was last set for (−1: still to set) */
  private wetWas = -1;
  /** the dice for a blow-out: a sequence of its own (the same drive on the same tyres, the same luck) */
  private dice: number;
  private lastOdo = 0;
  /**
   * what its odometer has gone that is not a whole metre yet: the build keeps whole metres, so that a vehicle that
   * only settles on its springs — a wreck by the road come to rest — has gone nowhere and is as it was (wrecks.ts
   * touched)
   */
  private odoPart = 0;
  readonly dash: Dash = {
    rpm: 0,
    kmh: 0,
    fuel: 0,
    fuelL: 0,
    tankL: 0,
    odoKm: 0,
    outC: 20,
    hour: 12,
    coolantC: 20,
    battery: 0,
    oil: 0,
    running: false,
    cranking: false,
    gearLabel: 'N',
    handbrake: false,
    lights: 'off',
    lightsOn: false,
    horn: false,
    hornSound: 'beep',
    boost: 0,
    message: null,
    lamps: { battery: false, oil: false, temp: false, fuel: false, check: false },
    tyres: [0, 1, 2, 3].map(() => ({ tread: 1, flat: false })),
    brakes: [0, 1, 2, 3].map(() => ({ c: AMBIENT_DEFAULT, bite: 1 })),
  };
  /** each wheel's brake: how hot it is above the air (K), its kind and the part it is (brakeHeat.ts) */
  readonly brakeHeat = [0, 0, 0, 0];
  private readonly brakeKind: (BrakeHeatKind | null)[] = [null, null, null, null];
  private readonly brakeUid = ['', '', '', ''];
  private brakesSaid = false;

  constructor(public build: Build) {
    this.derived = derive(build);
    this.noteGripTread();
    this.noteBrakes();
    const ei = this.instOf('engine');
    this.engineUid = ei?.uid ?? '';
    this.heat = engineHeatOf(ei);
    this.refillAbsorbed =
      ei && typeof ei.refillAbsorbed === 'number' && Number.isFinite(ei.refillAbsorbed)
        ? Math.max(0, Math.min(REFILL_ABSORB_CAP, ei.refillAbsorbed))
        : 0;
    if (ei && ei.tempC !== undefined) {
      ei.heat = this.heat;
      delete ei.tempC;
    }
    if (ei?.overheatLock && this.heat > HEAT_UNLOCK) {
      this.overheatLock = true;
      this.lockedUid = ei.uid;
    } else if (ei?.overheatLock && this.heat <= HEAT_UNLOCK) {
      delete ei.overheatLock;
    }
    this.syncDashHeat();
    let h = 0x811c9dc5;
    for (let i = 0; i < build.uid.length; i++) h = Math.imul(h ^ build.uid.charCodeAt(i), 0x01000193);
    this.dice = (h >>> 0) || 1;
  }

  /** one-way NaN-safe calibrated projection of authoritative 0..100 heat onto dashboard coolantC */
  private syncDashHeat(): void {
    this.heat = Number.isFinite(this.heat) ? Math.max(0, Math.min(100, this.heat)) : 0;
    this.coolantC = heatToCoolantC(this.heat);
    this.dash.coolantC = this.coolantC;
  }

  /** 0…1 (xorshift) */
  private rand(): number {
    let x = this.dice;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.dice = x >>> 0;
    return this.dice / 4294967296;
  }

  /** take charge of a simulation made for this build (its spec is derived.spec) */
  bind(sim: VehicleSim): this {
    this.sim = sim;
    applyToSim(sim, this.derived, true);
    this.syncFuelIn();
    sim.engineOn = this.running;
    sim.cranking = false;
    this.lastFuelUsed = sim.fuelUsedL;
    this.lastOdo = sim.odometer;
    this.wetWas = -1;
    for (let i = 0; i < 4; i++) {
      this.rolled[i] = sim.wheels[i].rolled;
      this.slid[i] = sim.wheels[i].slid;
    }
    this.enforceGearbox();
    return this;
  }

  /**
   * After a part went on or came off: derive again and put the result in force in place (the vehicle
   * keeps its pose). Returns the new derived build.
   */
  rebuild(): Derived {
    this.derived = derive(this.build);
    this.noteGripTread();
    this.noteBrakes();
    this.wetWas = -1;
    // Sync engine thermal state, refill absorption cap & overheat lockout on engine mount/swap
    const ei = this.instOf('engine');
    const uid = ei?.uid ?? '';
    if (uid !== this.engineUid) {
      this.engineUid = uid;
      this.heat = engineHeatOf(ei);
      if (ei && ei.tempC !== undefined) {
        ei.heat = this.heat;
        delete ei.tempC;
      }
      this.refillAbsorbed =
        ei && typeof ei.refillAbsorbed === 'number' && Number.isFinite(ei.refillAbsorbed)
          ? Math.max(0, Math.min(REFILL_ABSORB_CAP, ei.refillAbsorbed))
          : 0;
      const partLocked = !!ei && (!!ei.overheatLock || ei.uid === this.lockedUid) && this.heat > HEAT_UNLOCK;
      this.overheatLock = partLocked;
      if (partLocked && ei) {
        ei.overheatLock = true;
        this.lockedUid = ei.uid;
      } else {
        if (ei?.overheatLock) delete ei.overheatLock;
        if (!partLocked && this.lockedUid === uid) this.lockedUid = '';
      }
      this.syncDashHeat();
    }
    const sim = this.sim;
    if (sim) {
      this.syncFuelOut();
      applyToSim(sim, this.derived);
      this.syncFuelIn();
      this.enforceGearbox();
    }
    // an engine taken out, or its fuel or battery, stops it
    if (this.running && (crankProblems(this.build).some((p) => p.code === 'no_engine') || !this.derived.engine)) this.stop('');
    const radio = this.instOf('radio');
    if (this.radioOn && (!radio || !radio.tape || (radio.vol ?? 10) <= 0)) this.radioOn = false;
    const bat = this.instOf('battery');
    if (!bat) {
      this.applianceCut = true;
      this.lightsCut = true;
      this.domeLit = false;
      this.applianceW = 0;
    } else if ((bat.fluids.charge ?? 0) >= STARTER_KEEP + 0.005) {
      this.applianceCut = false;
      this.lightsCut = false;
    }
    return this.derived;
  }

  /**
   * Instant thermal absorption when pouring water or coolant into the radiator.
   * Capped at REFILL_ABSORB_CAP per stopped/overheat cycle (persisted on PartInstance.refillAbsorbed across
   * detach/reattach and saves; reset once running or cooled to ambient floor).
   */
  absorbRadiatorFill(litres: number, coolantRatio: boolean | number): number {
    if (!Number.isFinite(litres) || litres <= 0) return 0;
    if (!Number.isFinite(this.heat)) {
      this.heat = 0;
      this.syncDashHeat();
    }
    if (!Number.isFinite(this.refillAbsorbed)) this.refillAbsorbed = 0;
    const ei = this.instOf('engine');
    if (!ei || this.heat <= 0) return 0;
    const avail = Math.max(0, REFILL_ABSORB_CAP - this.refillAbsorbed);
    if (avail <= 0) return 0;
    const mix =
      typeof coolantRatio === 'number'
        ? Number.isFinite(coolantRatio)
          ? Math.max(0, Math.min(1, coolantRatio))
          : 0
        : coolantRatio
          ? 1
          : 0;
    const perL = REFILL_ABSORB_WATER + (REFILL_ABSORB_COOLANT - REFILL_ABSORB_WATER) * mix;
    const drop = Math.min(avail, litres * perL, this.heat);
    if (!Number.isFinite(drop) || drop <= 0) return 0;
    this.heat = Math.max(0, this.heat - drop);
    this.refillAbsorbed = Math.min(REFILL_ABSORB_CAP, this.refillAbsorbed + drop);
    this.syncDashHeat();
    ei.heat = this.heat;
    ei.refillAbsorbed = this.refillAbsorbed;
    if (ei.tempC !== undefined) delete ei.tempC;
    if (this.overheatLock && this.heat <= HEAT_UNLOCK) {
      this.overheatLock = false;
      this.lockedUid = '';
      if (ei.overheatLock) delete ei.overheatLock;
    }
    return drop;
  }

  /** each wheel's brake (its axle's: brakes_F the front two, brakes_R the back two): a new one comes on cold */
  private noteBrakes(): void {
    for (let i = 0; i < 4; i++) {
      const inst = this.build.parts[i < 2 ? 'brakes_F' : 'brakes_R'];
      const bs = inst ? partDef(inst.part).brakes : undefined;
      this.brakeKind[i] = inst && bs ? heatKindOf(inst.part, bs.kind) : null;
      const uid = inst?.uid ?? '';
      if (uid !== this.brakeUid[i]) this.brakeHeat[i] = 0;
      this.brakeUid[i] = uid;
    }
  }

  /**
   * The brakes' heat (brakeHeat.ts): each takes in its force times how fast its wheel turns, sheds it faster the
   * faster the vehicle goes, and bites less once it is too hot (sim.mods.brake). Says so the first time they fade.
   */
  private heatBrakes(sim: VehicleSim, dt: number): void {
    const cmd = sim.hold ? 0 : sim.brake;
    const share = this.derived.frame.balance ? 0.5 : 1;
    let worst = 1;
    for (let i = 0; i < 4; i++) {
      const k = this.brakeKind[i];
      if (!k) {
        this.brakeHeat[i] = 0;
        sim.mods.brake[i] = 1;
        continue;
      }
      const s = BRAKE_HEAT[k];
      const w = sim.wheels[i];
      const kw = (cmd * w.brakeMax * sim.mods.brake[i] * Math.abs(w.omega * w.radius)) / 1000;
      this.brakeHeat[i] = stepBrakeHeat(this.brakeHeat[i], s, kw, sim.speed, dt);
      const bite = brakeBite(s, this.brakeHeat[i]);
      sim.mods.brake[i] = bite;
      if (kw > 0.01 && dt > 0) {
        const bInst = this.build.parts[i < 2 ? 'brakes_F' : 'brakes_R'];
        if (bInst) {
          const prev = bInst.cond;
          const hotMul = bite < 0.9 ? 2.5 : 1;
          bInst.cond = Math.max(0, bInst.cond - share * kw * dt * 1.5e-6 * hotMul * this.wearK);
          if (bInst.cond < prev) advanceMechanicalWear(bInst, 1 - prev, 1 - bInst.cond);
        }
      }
      worst = Math.min(worst, bite);
    }
    if (worst < 0.85 && !this.brakesSaid) {
      this.brakesSaid = true;
      this.sayText('brakes_hot', { zh: '刹车过热', en: 'The brakes are overheating and fading. Use a low gear and let them cool.' });
    } else if (worst > 0.98) this.brakesSaid = false;
  }

  /** remember the tread each wheel's grip was derived with */
  private noteGripTread(): void {
    const hubs = this.derived.wheels;
    for (let i = 0; i < 4; i++) this.gripTread[i] = this.build.parts[hubs[i]?.hub]?.sub.tire?.tread ?? 1;
  }

  // ------------------------------------------------------------------ the driver's controls

  /** key held: the starter turns while there is a battery to turn it */
  crank(on: boolean): void {
    if (!on) {
      this.cranking = false;
      this.crankT = 0;
      return;
    }
    if (this.running) return;
    if (this.overheatLock) {
      this.sayText('overheat_lock', {
        zh: `引擎过热保护中（${Math.round(this.heat)}%），请冷却至 ${HEAT_UNLOCK}% 以下或更换冷引擎`,
        en: `Engine overheat lockout (${Math.round(this.heat)}%): cool below ${HEAT_UNLOCK}% or swap engine.`,
      });
      this.cranking = false;
      return;
    }
    const blocking = crankProblems(this.build);
    if (blocking.length) {
      this.say(blocking[0]);
      this.cranking = false;
      return;
    }
    this.cranking = true;
  }

  /** a running engine switched off with the key */
  stop(reason: string, text?: Text): void {
    this.running = false;
    this.cranking = false;
    this.sputter = -1;
    if (this.sim) this.sim.engineOn = false;
    if (reason && text) this.sayText(reason, text);
  }

  /** start straight away (tests, the robot driver, ?start=road): only if it could start */
  startNow(): boolean {
    if (this.overheatLock) return false;
    if (crankProblems(this.build).length || runProblems(this.build).some((p) => p.severity === 'block')) return false;
    this.running = true;
    this.cranking = false;
    this.lightsCut = false;
    this.refillAbsorbed = 0;
    const ei = this.instOf('engine');
    if (ei?.refillAbsorbed !== undefined) delete ei.refillAbsorbed;
    if (this.sim) this.sim.engineOn = true;
    return true;
  }

  cycleLights(): LightSwitch {
    this.lights = this.lights === 'off' ? 'low' : this.lights === 'low' ? 'high' : 'off';
    return this.lights;
  }

  setHorn(on: boolean): void {
    this.horn = on && this.hasPart('horn') && batteryCharge(this.build) > 0.02;
  }

  /**
   * The lever one step: −1 towards D / up a gear, +1 towards R / down (game.ts convention: Q up, Z down).
   * No gear lever: stuck in first; a gearbox without reverse refuses R; no gearbox: always neutral.
   */
  stepLever(delta: number): boolean {
    const sim = this.sim;
    if (!sim) return false;
    if (!this.derived.gearbox) return false;
    if (!this.hasPart('gearLever')) return false;
    if (sim.manual && sim.selector === 'D') {
      return delta < 0 ? sim.shiftUp() : sim.shiftDown();
    }
    const order = ['P', 'R', 'N', 'D'] as const;
    let i = order.indexOf(sim.selector) + (delta < 0 ? 1 : -1);
    i = Math.max(0, Math.min(order.length - 1, i));
    if (order[i] === 'R' && this.derived.gearbox.gearbox!.reverse <= 0) i += delta < 0 ? 1 : -1;
    i = Math.max(0, Math.min(order.length - 1, i));
    return sim.shift(order[i]);
  }

  // ------------------------------------------------------------------ queries

  hasPart(cat: string): boolean {
    const frame = frameDef(this.build.frame);
    return frame.mounts.some((m) => m.cat === cat && this.build.parts[m.id]);
  }

  get lightsOn(): boolean {
    if (this.lights === 'off' || !this.hasPart('headlight')) return false;
    const charge = batteryCharge(this.build);
    if (this.running) return charge > 0.02 || this.altW > 0;
    if (this.lightsCut) return false;
    return charge > STARTER_KEEP - 1e-6;
  }

  /** what keeps it from going: the first blocking problem (for the self-check and the HUD) */
  firstProblem(): Problem | null {
    return crankProblems(this.build)[0] ?? runProblems(this.build).find((p) => p.severity === 'block') ?? driveProblems(this.build)[0] ?? null;
  }

  // ------------------------------------------------------------------ every step

  update(dt: number, env: ModEnv = { ambientC: AMBIENT_DEFAULT, dark: false, rain: 0, sun: 1 }): void {
    const sim = this.sim;
    const b = this.build;
    const d = this.derived;
    const eng = d.engine;
    if (this.messageT > 0) this.messageT -= dt;
    if (this.messageT <= 0) this.message = null;
    if (!sim) return;
    if (!Number.isFinite(this.heat)) this.heat = 0;

    this.knocks(sim);

    // fuel the simulation burnt comes out of the tank, type by type
    const used = sim.fuelUsedL - this.lastFuelUsed;
    this.lastFuelUsed = sim.fuelUsedL;
    if (used > 0) this.burn(used);

    // starter: turns the engine over; it catches if it can run (cold cranking below 0°C draws 2x)
    const bat = this.instOf('battery');
    if (this.cranking) {
      this.crankT += dt;
      const coldCrankMul = env.ambientC < 0 ? 2 : 1;
      this.drain(STARTER_KW * coldCrankMul * dt);
      if (!bat || (bat.fluids.charge ?? 0) < 0.02) {
        this.cranking = false;
        this.sayText('battery_flat', { zh: '电瓶没电了', en: 'The battery gave out: the starter stops turning.' });
      } else if (this.crankT > (env.ambientC < 5 && this.heat < 15 ? 1.6 : 0.8)) {
        const run = runProblems(b).find((p) => p.severity === 'block');
        if (!run) {
          this.running = true;
          this.cranking = false;
          this.crankT = 0;
          this.lightsCut = false;
          const q = eng ? fuelQuality(eng, b) : null;
          this.sputter = q && q.wrong > 0.05 && !q.runs ? 1.8 : -1;
        } else if (this.crankT > 2.2) {
          // it would have caught by now: say why not
          this.say(run);
          this.cranking = false;
          this.crankT = 0;
        }
      }
    }

    // running: fuel, oil, the wrong fuel coughs it to death
    let torqueMul = 1;
    let canRun = this.running;
    if (this.running && eng) {
      const q = fuelQuality(eng, b);
      if (tankFuel(b).total <= 1e-4) {
        this.stop('no_fuel', { zh: '没油了。', en: 'Out of fuel.' });
        canRun = false;
      } else if (!q.runs) {
        if (this.sputter < 0) this.sputter = 1.8;
        this.sputter -= dt;
        torqueMul *= 0.25;
        if (this.sputter <= 0) {
          this.stop('wrong_fuel', { zh: '熄火了：油不对', en: 'It coughed and died: wrong fuel.' });
          canRun = false;
        }
      } else torqueMul *= q.power;
      const ei = this.instOf('engine');
      const prevEngCond = ei ? ei.cond : 1;
      if (ei && q.wear > 0) ei.cond = Math.max(0, ei.cond - q.wear * dt * GAME / 3600);
      // running wears it (v8: time + distance hybrid wear); short of oil wears rapidly (x wearK); worn out limps
      if (ei) ei.cond = Math.max(0, ei.cond - (ENGINE_WEAR_H / 3600) * dt * this.wearK);
      if (ei && eng.engine!.oilL > 0 && (ei.fluids.oilL ?? 0) < eng.engine!.oilL * 0.15) {
        ei.cond = Math.max(0, ei.cond - 0.004 * dt * this.wearK);
        if (this.messageT <= 0) this.sayText('no_oil', { zh: '机油快没了！', en: 'Nearly out of oil!' });
      }
      if (ei && ei.cond < prevEngCond) advanceMechanicalWear(ei, 1 - prevEngCond, 1 - ei.cond);
      // exhaust heat-cycling & moisture corrosion while running
      const exh = this.instOf('exhaust');
      if (exh && dt > 0) {
        const prevExh = exh.cond;
        exh.cond = Math.max(0, exh.cond - ((0.025 + 0.02 * env.rain) / 3600) * dt * this.wearK);
        if (exh.cond < prevExh) advanceMechanicalWear(exh, 1 - prevExh, 1 - exh.cond);
      }
      // the oil it burns: 0.08 L/h sound, up to 1.0 L/h worn out (x wearK)
      if (ei && ei.fluids.oilL !== undefined) ei.fluids.oilL = Math.max(0, ei.fluids.oilL - ((OIL_SOUND + (OIL_WORN - OIL_SOUND) * (1 - ei.cond)) / 3600) * dt * this.wearK);
      // Milestone 3 §8.2: monotonic condition torque (0.65x..1.00x) when cond > 0;
      // worn out (cond <= 0) enters limp mode with true 0.68x torque <= 20 km/h tapering linearly to 0 at LIMP_KMH (26 km/h).
      if (ei) {
        if (ei.cond > 0) {
          torqueMul *= 0.65 + 0.35 * ei.cond;
          this.limpSaid = false;
        } else {
          const kmh = Math.abs(sim.speed) * 3.6;
          const limpFactor = kmh <= 20 ? 0.68 : kmh < LIMP_KMH ? 0.68 * ((LIMP_KMH - kmh) / (LIMP_KMH - 20)) : 0;
          torqueMul *= limpFactor;
          if (!this.limpSaid) {
            this.limpSaid = true;
            this.sayText('limp', { zh: '发动机不行了，只能慢慢挪', en: 'The engine is worn out: it will only crawl.' });
          }
        }
      } else {
        this.limpSaid = false;
      }
    }
    if (!eng) canRun = false;

    // heat: decoupled 0..100 engine thermal model; radiator has no temperature and only provides cooling capacity
    if (!Number.isFinite(this.heat)) this.heat = 0;
    const amb = Number.isFinite(env.ambientC) ? env.ambientC : AMBIENT_DEFAULT;
    const stepDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    const eiNow = this.instOf('engine');
    const vK = Math.min(1, sim.speed / 28);
    let radEff = 0;
    let radFill = 0;
    let qCool = 0;
    if (eng?.engine) {
      const e = eng.engine;
      const scoop = this.hoodCooling();
      if (e.cooling === 'water') {
        const ri = this.instOf('radiator');
        if (ri) {
          const rs = partDef(ri.part).radiator!;
          const coolantL = ri.fluids.coolantL ?? 0;
          const level = rs.coolantL > 0 ? Math.max(0, Math.min(1, coolantL / rs.coolantL)) : 0;
          radFill = level;
          const mix = ri.fluids.coolantMix ?? 0;
          const cRad = Math.max(0, Math.min(1, ri.cond));
          const condK = 2 * cRad - cRad * cRad;
          const engScale = engineCoolantScale(e.oilL, e.cylinders, e.heat);
          const ambEvap = 1 + Math.max(0, (amb - 25) * 0.06);
          radEff = level * condK * (1 + 0.3 * mix) * Math.pow(rs.coolKw / 75, 0.3);
          qCool = 0.96 * radEff * (1 + scoop);
          if (this.running) {
            ri.fluids.coolantL = Math.max(0, coolantL - ((WATER_H * (1 - mix) + COOLANT_H * mix) / 3600) * engScale * ambEvap * stepDt * this.wearK);
            // non-boiling radiator aging: pure water ages 2.5x faster than coolant
            const prevRad = ri.cond;
            const radAge = ((0.05 * (1 - mix) + 0.02 * mix) / 3600) * stepDt * this.wearK;
            ri.cond = Math.max(0, ri.cond - radAge);
            if (ri.cond < prevRad) advanceMechanicalWear(ri, 1 - prevRad, 1 - ri.cond);
          }
          // corroded radiator (<= 0.35 cond) slowly leaks coolant
          if (ri.cond <= 0.35 && (ri.fluids.coolantL ?? 0) > 0) {
            ri.fluids.coolantL = Math.max(0, (ri.fluids.coolantL ?? 0) - (0.15 / 3600) * stepDt * this.wearK);
          }
        }
      } else {
        const airScale = Math.max(0.85, Math.min(1.15, Math.pow((e.selfCoolKw ?? 20) / Math.max(8, d.peakKw * 0.55), 0.25)));
        qCool = 0.96 * airScale * (0.9 + 0.22 * vK) * (1 + scoop);
      }
    }
    const floor = ambientHeatFloor(amb);
    if (this.running) {
      this.refillAbsorbed = 0;
      if (eiNow?.refillAbsorbed !== undefined) delete eiNow.refillAbsorbed;
    }
    if (this.running && eng?.engine) {
      const e = eng.engine;
      const load = Math.max(0, Math.min(1, Math.max(sim.throttle * 0.45, sim.engineKw / Math.max(1, d.peakKw))));
      const kEng = Math.pow(e.heat ?? 1, 0.6);
      const cEng = eiNow ? Math.max(0, Math.min(1, eiNow.cond)) : 1;
      const limp = cEng <= 0;
      const kAmb = Math.max(0.82, Math.min(1.18, 1 - (amb - 20) * 0.005));
      // Milestone 3 §8.2: in limp mode (cEng <= 0), omit the +22% worn heat penalty and scale load heat to limp output;
      // when cooling is intact, clamp steady-state limp heat <= LIMP_HEAT_CAP (82%, below HEAT_HOT=85 / HEAT_SHUTDOWN=95)
      // so low-speed crawling never triggers overheat stall lock while missing/dry radiators still overheat to 95%.
      const effLoad = limp ? load * 0.68 : load;
      const wornHeatMul = limp ? 1 : 1 + 0.22 * (1 - cEng);
      const heatGen = (1.5 + (1.98 - 1.5) * effLoad) * kEng * wornHeatMul;
      const airCool = 0.12 + 0.14 * vK;
      const dH = heatGen - airCool - qCool - 1.05 * (this.heat / 100) * kAmb;
      let nextHeat = Math.max(0, Math.min(100, this.heat + dH * stepDt));
      const coolingIntact = e.cooling === 'air' || (radFill > 0.05 && (this.instOf('radiator')?.cond ?? 0) > 0.05);
      if (limp && coolingIntact && nextHeat > LIMP_HEAT_CAP) {
        nextHeat = this.heat <= LIMP_HEAT_CAP ? LIMP_HEAT_CAP : Math.min(this.heat, Math.max(LIMP_HEAT_CAP, this.heat - 1.2 * stepDt));
      }
      this.heat = nextHeat;
    } else if (this.heat > floor) {
      const dryRate = env.hoodOpen ? 0.9 : 0.55;
      const wetRate = 1.8 + 0.6 * Math.max(0, Math.min(1, radEff));
      const coolRate = dryRate + (wetRate - dryRate) * radFill;
      this.heat = Math.max(floor, this.heat - coolRate * stepDt);
      if (this.heat - floor < 0.01) this.heat = floor;
    }
    if (!this.running && this.heat <= floor + 0.01) {
      this.refillAbsorbed = 0;
      if (eiNow?.refillAbsorbed !== undefined) delete eiNow.refillAbsorbed;
    }
    this.syncDashHeat();
    if (eiNow) {
      eiNow.heat = this.heat;
      if (eiNow.tempC !== undefined) delete eiNow.tempC;
    }
    if (this.overheatLock && this.heat <= HEAT_UNLOCK) {
      this.overheatLock = false;
      this.lockedUid = '';
      if (eiNow?.overheatLock) delete eiNow.overheatLock;
    }
    if (this.heat > HEAT_HOT) torqueMul *= Math.max(0.45, 1 - (this.heat - HEAT_HOT) / 22);
    if (this.heat >= HEAT_HOT && this.running) {
      if (eiNow && this.heat > HEAT_HOT) {
        const prevHot = eiNow.cond;
        eiNow.cond = Math.max(0, eiNow.cond - (this.heat - HEAT_HOT) * 0.00045 * stepDt * this.wearK);
        if (eiNow.cond < prevHot) advanceMechanicalWear(eiNow, 1 - prevHot, 1 - eiNow.cond);
      }
      if (this.heat >= HEAT_SHUTDOWN) {
        this.overheatLock = true;
        this.lockedUid = eiNow?.uid ?? '';
        if (eiNow) eiNow.overheatLock = true;
        this.stop('overheat_lock', {
          zh: '引擎过热已自动关闭！请拆放地面或给水箱加水散热',
          en: 'Engine overheated and shut down! Cool on ground or refill radiator.',
        });
        canRun = false;
      } else if (this.messageT <= 0) {
        this.sayText('overheat', { zh: '引擎温度过高！注意散热！', en: 'Engine overheating!' });
      }
    }

    // turbo: boost follows the throttle and the revs with its lag
    const ti = this.instOf('engine')?.sub.turbo;
    if (ti && eng?.engine) {
      const t = partDef(ti.part).turbo!;
      const want = this.running ? sim.throttle * smooth(t.spoolRpm - 400, t.spoolRpm + 900, sim.rpm) : 0;
      this.boost += (want - this.boost) * Math.min(1, dt / Math.max(0.05, t.lag));
      // the derived curve already has full boost in it: take back what is not built yet
      const full = 1 + (t.boost - 1) * smooth(t.spoolRpm, t.spoolRpm + 1200, sim.rpm);
      torqueMul *= (1 + (t.boost - 1) * this.boost * smooth(t.spoolRpm, t.spoolRpm + 1200, sim.rpm)) / full;
      if (this.running && stepDt > 0) {
        const prevTurbo = ti.cond;
        const turboWear = ((0.03 + 0.05 * this.boost) / 3600) * stepDt * this.wearK;
        ti.cond = Math.max(0, ti.cond - turboWear);
        if (ti.cond < prevTurbo) advanceMechanicalWear(ti, 1 - prevTurbo, 1 - ti.cond);
      }
    } else this.boost = 0;

    // electricity (unified single-authority net power ledger):
    // when env.deferPower is true, Power.step settles chassis + appliances together once per frame.
    if (!env.deferPower) {
      this.settlePower(stepDt, env, 0);
    }

    this.heatBrakes(sim, dt);

    // what goes to the simulation
    const m = sim.mods;
    m.engineCanRun = canRun && this.running;
    m.torque = torqueMul;
    sim.engineOn = this.running;
    sim.cranking = this.cranking;
    if (Number.isFinite(sim.fuelL)) this.syncFuelIn();
    this.enforceGearbox();

    // wear and dirt from the road
    const odo = sim.odometer - this.lastOdo;
    this.lastOdo = sim.odometer;
    // (its odometer: what it has gone on its own wheels, kept with the build in whole metres)
    if (odo > 0 && odo < 200) {
      this.odoPart += odo;
      if (this.odoPart >= 1) {
        const whole = Math.floor(this.odoPart);
        this.build.odo = (this.build.odo ?? 0) + whole;
        this.odoPart -= whole;
      }
    }
    this.wear(odo, env);
    this.rainWash(env, dt);

    this.updateDash(env);
  }

  // ------------------------------------------------------------------ helpers

  /** hits against solids already answered for */
  private lastSolidHits = 0;

  /**
   * A knock against a wall, a post, a wreck: the parts at the end that took it lose condition by how fast
   * it was going (over 3 m/s), the bumper there first; a ram takes most of the blow off what is behind it,
   * armour some. Hard enough head-on, the radiator splits and its coolant runs out. Says what broke.
   */
  private knocks(sim: VehicleSim): void {
    if (sim.hits === this.lastSolidHits) return;
    this.lastSolidHits = sim.hits;
    const v = sim.lastHitSpeed;
    if (v < 3) return;
    const front = sim.lastHitFront;
    const b = this.build;
    const frame = this.derived.frame;
    const bumperId = front ? 'bumperFront' : 'bumperRear';
    const bumper = b.parts[bumperId];
    const ram = bumper ? (partDef(bumper.part).bumper?.ram ?? 0) : 0;
    const k = (v - 3) * 0.04;
    const broke: string[] = [];
    const hurt = (mount: string, amount: number): void => {
      const inst = b.parts[mount];
      if (!inst || amount <= 0) return;
      const was = inst.cond;
      inst.cond = Math.max(0, inst.cond - amount);
      if (inst.cond < was && isMechanicalPart(inst.part)) advanceMechanicalWear(inst, 1 - was, 1 - inst.cond);
      if (was > 0.35 && inst.cond <= 0.35) broke.push(partDef(inst.part).name.zh);
    };
    hurt(bumperId, k * 1.2);
    // what is behind it at that end
    const through = k * (1 - 0.8 * ram) * (1 - 0.5 * this.derived.armor);
    const atEnd = (x: number): boolean => (front ? x > frame.body.front * 0.4 : x < frame.body.rear * 0.4);
    // (the bonnet over the engine takes its share of a blow from the front: without one the engine has twice as much
    // of it, the radiator half as much again — docs/V3/plan/finish.md §二 2: 引擎盖护着发动机)
    const bare = front && frame.mounts.some((m) => m.cat === 'hood' && atEnd(m.pos.x)) && !this.instOf('hood');
    for (const m of frame.mounts) {
      if (m.id === bumperId || !atEnd(m.pos.x)) continue;
      if (m.cat === 'headlight' || m.cat === 'taillight') hurt(m.id, through * 1.6);
      else if (m.cat === 'radiator') hurt(m.id, through * (bare ? 1.5 : 1));
      else if (m.cat === 'hood' || m.cat === 'trunk' || m.cat === 'horn' || m.cat === 'exhaust') hurt(m.id, through);
      else if (m.cat === 'engine') hurt(m.id, through * (bare ? 0.6 : 0.3));
    }
    const ri = this.instOf('radiator');
    if (front && ri && through > 0.12 && (ri.fluids.coolantL ?? 0) > 0) {
      ri.fluids.coolantL = (ri.fluids.coolantL ?? 0) * 0.3;
      if (ri.cond <= 0.35) {
        const radName = partDef(ri.part).name.zh;
        const idx = broke.indexOf(radName);
        if (idx >= 0) broke[idx] = '水箱（在漏水）';
        else broke.push('水箱（在漏水）');
      } else {
        broke.push('水箱（洒出冷却液）');
      }
    }
    if (v >= 6) {
      const hubs = this.derived.wheels;
      const i0 = front ? 0 : 2;
      const i1 = front ? 1 : 3;
      const h0 = hubs[i0].hub;
      const h1 = hubs[i1].hub;
      const tireDmg = Math.min(0.35, (v - 5) * 0.018 * (1 - 0.5 * ram));
      let tyreChanged = false;
      const hitWheel = (wheelIdx: number, hubId: string): void => {
        const hub = b.parts[hubId];
        const tyre = hub?.sub.tire;
        if (!tyre) return;
        const prevTread = tyre.tread ?? 1;
        tyre.tread = Math.max(0, prevTread - tireDmg);
        syncTireCond(tyre);
        if (tyre.tread < prevTread) advanceMechanicalWear(tyre, 1 - prevTread, 1 - tyre.tread);
        tyreChanged = true;
        if (!tyre.flat && (tyre.tread <= 0 || (tyre.tread < 0.25 && this.rand() < Math.min(0.85, 0.25 + (v - 6) * 0.06)))) {
          tyre.flat = true;
          syncTireCond(tyre);
          advanceMechanicalWear(tyre, 0, 1);
          if (hub) advanceMechanicalWear(hub, 0, 0.3);
          this.bursts++;
          this.burstWheel = wheelIdx;
          broke.push(`${WHEEL_ZH[wheelIdx]}（爆胎）`);
        }
      };
      hitWheel(i0, h0);
      if (h1 !== h0) hitWheel(i1, h1);
      if (tyreChanged) this.syncWheelsNow(this.wetWas < 0 ? 0 : this.wetWas, false);
    }
    if (broke.length) this.sayText('crash', { zh: `撞坏了：${broke.join('、')}`, en: 'The crash broke something.' });
  }

  private instOf(cat: string): PartInstance | null {
    const frame = frameDef(this.build.frame);
    for (const mt of frame.mounts) if (mt.cat === cat && this.build.parts[mt.id]) return this.build.parts[mt.id];
    return null;
  }

  private hoodCooling(): number {
    const h = this.instOf('hood');
    return h ? (partDef(h.part).panel?.cooling ?? 0) : 0.05;
  }

  /** drain-to-0 chassis loads excluding dome light and exterior lamps (horn + radio) */
  private baseChassisLoadKwNoDome(): number {
    let loadKw = 0;
    if (this.horn) loadKw += 0.06;
    const radio = this.instOf('radio');
    const radioActive = !!(radio && radio.tape && this.radioOn && (radio.vol ?? 10) > 0);
    if (!radioActive && this.radioOn) this.radioOn = false;
    if (radioActive) loadKw += (partDef(radio!.part).radio?.watts ?? 0) / 1000;
    return loadKw;
  }

  /** demanded exterior vehicle lighting watts (headlights, taillights, high-beam roof light bar) when switch is on */
  private exteriorLightsW(): number {
    if (this.lights === 'off' || !this.hasPart('headlight')) return 0;
    const mounts = this.derived.frame.mounts;
    let watts = 0;
    for (let i = 0; i < mounts.length; i++) {
      const m = mounts[i];
      if (m.cat !== 'headlight' && m.cat !== 'taillight' && m.cat !== 'roof') continue;
      const p = this.build.parts[m.id];
      if (!p) continue;
      const def = partDef(p.part);
      // (a roof light bar comes on with the high beam)
      watts +=
        (def.lamp?.watts ?? 0) * (this.lights === 'high' && m.cat === 'headlight' ? 1.3 : 1) +
        (this.lights === 'high' ? (def.roof?.lightW ?? 0) : 0);
    }
    return watts;
  }

  private chassisLoadKwNoDome(): number {
    return this.baseChassisLoadKwNoDome() + (this.lightsOn ? this.exteriorLightsW() / 1000 : 0);
  }

  private liveGenW(sun: number): number {
    const d = this.derived;
    const altW = this.running && d.engine && d.peakKw > 0 ? alternatorWattsOf(d.peakKw) : 0;
    const roof = this.instOf('roof');
    const sunEff = Number.isFinite(sun) ? Math.max(0, sun) : 0;
    const solarW = (roof ? (partDef(roof.part).roof?.solarW ?? 0) : 0) * sunEff;
    return altW + solarW;
  }

  /**
   * Single-authority net electrical ledger (alternator + solar - chassis loads - camper appliances).
   * Drain-to-0 chassis loads (horn, radio, interior dome light) drain down to 0%.
   * Exterior vehicle lights (headlight, taillight, roof light bar) are never shed while the engine is running,
   * and when parked (!this.running) are protected by STARTER_KEEP (20%) with +0.5% anti-strobe hysteresis.
   * Living appliances respect STARTER_KEEP (20%) strictly: when net power is negative and the battery would drop
   * below 20%, appliances shed (returns false) and only net chassis load/generation is committed.
   */
  settlePower(dt: number, env: Pick<ModEnv, 'ambientC' | 'sun' | 'domeOn'>, applianceW = 0): boolean {
    const d = this.derived;
    const stepDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    const amb = Number.isFinite(env.ambientC) ? env.ambientC : AMBIENT_DEFAULT;
    const sunEff = Number.isFinite(env.sun) ? Math.max(0, env.sun) : 0;
    const altW = this.running && d.engine && d.peakKw > 0 ? alternatorWattsOf(d.peakKw) : 0;
    const roof = this.instOf('roof');
    const solarW = (roof ? (partDef(roof.part).roof?.solarW ?? 0) : 0) * sunEff;
    const genW = altW + solarW;
    const baseNoDomeW = this.baseChassisLoadKwNoDome() * 1000;
    const bat = this.instOf('battery');

    if (!bat) {
      this.altW = altW;
      this.solarW = solarW;
      this.carLoadW = baseNoDomeW;
      this.applianceW = 0;
      this.domeLit = false;
      this.applianceCut = true;
      this.lightsCut = true;
      this.dash.battery = 0;
      this.dash.lightsOn = false;
      return false;
    }

    const startCharge = bat.fluids.charge ?? 0;

    // Cold self-discharge (< 0°C while engine off) drains battery down to 0%
    if (!this.running && amb < 0 && (bat.fluids.charge ?? 0) > 0 && stepDt > 0) {
      bat.fluids.charge = Math.max(0, (bat.fluids.charge ?? 0) - (((0 - amb) * 0.0018 * this.wearK) / 3600) * stepDt);
    }

    const c = bat.fluids.charge ?? 0;
    const cap = partDef(bat.part).battery!.kWh;
    const domeWanted = !!env.domeOn;
    const domeOnNow = domeWanted && (c > 0.001 || genW >= CEILING_W + baseNoDomeW);
    const baseW = baseNoDomeW + (domeOnNow ? CEILING_W : 0);

    // Exterior vehicle lights (headlight, taillight, roof light bar):
    // never shed while engine is running; when parked (!running), protected by STARTER_KEEP = 20% + hysteresis.
    const demandExtW = this.exteriorLightsW();
    const lightsWanted = this.lights !== 'off' && this.hasPart('headlight');
    let extW = 0;
    let cAfterPartialLights: number | null = null;
    if (lightsWanted) {
      if (this.running) {
        this.lightsCut = false;
        if (c > 0.02 || genW >= baseW + demandExtW) extW = demandExtW;
      } else {
        const netBaseW = genW - baseW;
        const netWithLightsW = netBaseW - demandExtW;
        const dBase = stepDt > 0 ? ((netBaseW / 1000) * GAME * stepDt) / 3600 / cap : 0;
        const dExt = stepDt > 0 && demandExtW > 0 ? ((demandExtW / 1000) * GAME * stepDt) / 3600 / cap : 0;
        const canResume = c >= STARTER_KEEP + 0.005 || (c >= STARTER_KEEP - 1e-6 && netWithLightsW >= 0);
        if (this.lightsCut && !canResume) {
          extW = 0;
        } else if (c < STARTER_KEEP - 1e-6) {
          this.lightsCut = true;
          extW = 0;
        } else if (netWithLightsW >= 0) {
          this.lightsCut = false;
          extW = demandExtW;
        } else if (c <= STARTER_KEEP + 1e-9) {
          this.lightsCut = true;
          extW = 0;
        } else {
          const cEnd = c + dBase - dExt;
          if (cEnd >= STARTER_KEEP - 1e-9) {
            this.lightsCut = false;
            extW = demandExtW;
          } else {
            // Parked exterior lights reached STARTER_KEEP mid-step: drain cleanly down to 20% then shed,
            // letting only remaining drain-to-0 base loads / solar apply over the rest of the step.
            const denom = dExt - dBase;
            const f = denom > 1e-12 ? Math.max(0, Math.min(1, (c - STARTER_KEEP) / denom)) : 0;
            this.lightsCut = true;
            extW = 0;
            cAfterPartialLights = Math.min(1, Math.max(0, STARTER_KEEP + (1 - f) * dBase));
          }
        }
      }
    } else if (this.running || c >= STARTER_KEEP + 0.005) {
      this.lightsCut = false;
    }

    this.altW = altW;
    this.solarW = solarW;
    this.carLoadW = baseW + extW;
    this.domeLit = domeOnNow;

    const appW = Number.isFinite(applianceW) && applianceW > 0 ? applianceW : 0;
    const netChassisW = genW - this.carLoadW;
    const netAllW = netChassisW - appW;
    const dChassis = stepDt > 0 ? ((netChassisW / 1000) * GAME * stepDt) / 3600 / cap : 0;
    const dApp = stepDt > 0 && appW > 0 ? ((appW / 1000) * GAME * stepDt) / 3600 / cap : 0;

    if (cAfterPartialLights !== null) {
      const cNext = cAfterPartialLights;
      bat.fluids.charge = cNext;
      if (cNext < startCharge) advanceMechanicalWear(bat, 1 - startCharge, 1 - cNext);
      this.applianceW = 0;
      if (appW > 0) this.applianceCut = true;
      else if (cNext >= STARTER_KEEP + 0.005 || (cNext >= STARTER_KEEP - 1e-9 && netChassisW > 0)) this.applianceCut = false;
      this.domeLit = domeWanted && (cNext > 0.001 || (domeOnNow && netChassisW >= 0));
      this.dash.battery = cNext;
      this.dash.lightsOn = this.lightsOn;
      return appW <= 0 && (cNext > STARTER_KEEP || (cNext >= STARTER_KEEP - 1e-6 && netChassisW > 0));
    }

    if (appW <= 0) {
      const cNext = Math.min(1, Math.max(0, c + dChassis));
      bat.fluids.charge = cNext;
      if (cNext < startCharge) advanceMechanicalWear(bat, 1 - startCharge, 1 - cNext);
      this.applianceW = 0;
      if (cNext >= STARTER_KEEP + 0.005 || (cNext >= STARTER_KEEP - 1e-9 && netChassisW > 0)) {
        this.applianceCut = false;
      }
      this.domeLit = domeWanted && (cNext > 0.001 || (domeOnNow && netChassisW >= 0));
      this.dash.battery = cNext;
      this.dash.lightsOn = this.lightsOn;
      return cNext > STARTER_KEEP || (cNext >= STARTER_KEEP - 1e-6 && netChassisW > 0);
    }

    const cNextAll = c + dChassis - dApp;
    const hasMargin = cNextAll >= STARTER_KEEP - 1e-9 && !(stepDt === 0 && c <= STARTER_KEEP + 1e-9 && netAllW < 0);
    const ok = hasMargin && (!this.applianceCut || netAllW >= 0 || c >= STARTER_KEEP + 0.005);
    if (ok) {
      const cNext = Math.min(1, Math.max(STARTER_KEEP, cNextAll));
      bat.fluids.charge = cNext;
      if (cNext < startCharge) advanceMechanicalWear(bat, 1 - startCharge, 1 - cNext);
      this.applianceCut = false;
      this.applianceW = appW;
      this.domeLit = domeWanted && (cNext > 0.001 || (domeOnNow && netAllW >= 0));
      this.dash.battery = cNext;
      this.dash.lightsOn = this.lightsOn;
      return true;
    }

    this.applianceCut = true;
    this.applianceW = 0;
    const cNext = Math.min(1, Math.max(0, c + dChassis));
    bat.fluids.charge = cNext;
    if (cNext < startCharge) advanceMechanicalWear(bat, 1 - startCharge, 1 - cNext);
    this.domeLit = domeWanted && (cNext > 0.001 || (domeOnNow && netChassisW >= 0));
    this.dash.battery = cNext;
    this.dash.lightsOn = this.lightsOn;
    return false;
  }

  /** whether the vehicle can light its interior dome light right now under the unified ledger */
  canLightDome(env?: Pick<ModEnv, 'sun'>): boolean {
    const bat = this.instOf('battery');
    if (!bat) return false;
    const charge = bat.fluids.charge ?? 0;
    if (charge > 0.001) return true;
    const genW = env ? this.liveGenW(env.sun) : this.altW + this.solarW;
    const otherLoadW = env ? this.chassisLoadKwNoDome() * 1000 : this.domeLit ? Math.max(0, this.carLoadW - CEILING_W) : this.carLoadW;
    return genW >= CEILING_W + otherLoadW;
  }

  /** whether the vehicle can power an appliance load of `watts` (0 = any surplus appliance power) right now */
  canPowerAppliance(watts = 0, env?: Pick<ModEnv, 'sun' | 'domeOn'>): boolean {
    const bat = this.instOf('battery');
    if (!bat) return false;
    const charge = bat.fluids.charge ?? 0;
    if (charge < STARTER_KEEP - 1e-6) return false;
    const w = Number.isFinite(watts) && watts > 0 ? watts : 0;
    let genW: number;
    let carW: number;
    if (env) {
      genW = this.liveGenW(env.sun);
      let loadKw = this.chassisLoadKwNoDome();
      if (env.domeOn && (charge > 0.001 || genW >= CEILING_W + loadKw * 1000)) loadKw += CEILING_W / 1000;
      carW = loadKw * 1000;
    } else {
      genW = this.altW + this.solarW;
      carW = this.carLoadW;
    }
    const netW = genW - carW - w;
    if (w > 0 ? netW >= 0 : netW > 0) return true;
    if (charge >= STARTER_KEEP + 0.005) return true;
    if (charge > STARTER_KEEP + 1e-6 && !this.applianceCut) {
      const cap = partDef(bat.part).battery!.kWh;
      const dOneFrame = (((-netW) / 1000) * GAME * (1 / 30)) / 3600 / cap;
      return charge - dOneFrame >= STARTER_KEEP;
    }
    return false;
  }

  /**
   * Unified single-battery share available to living appliances (0..1 above STARTER_KEEP = 0.20; null: no battery).
   * Appliances never drain past 20% so the vehicle can always crank.
   */
  applianceLevel(): number | null {
    const bi = this.instOf('battery');
    if (!bi) return null;
    return Math.max(0, ((bi.fluids.charge ?? 0) - STARTER_KEEP) / (1 - STARTER_KEEP));
  }

  /** live net power status line for appliance/fridge/hob cards */
  powerStatusLine(): { text: string; tone: 'ok' | 'info' | 'warn'; charge: number; netW: number } {
    const bi = this.instOf('battery');
    if (!bi) return { text: '车辆未装电瓶', tone: 'warn', charge: 0, netW: 0 };
    const charge = bi.fluids.charge ?? 0;
    const cap = partDef(bi.part).battery!.kWh;
    const pct = Math.round(charge * 100);
    const genW = this.altW + this.solarW;
    const drawW = this.carLoadW + this.applianceW;
    const netW = Math.round(genW - drawW);
    if (netW > 0) {
      const src = this.altW > 0 && this.solarW >= 10 ? '引擎+太阳能' : this.altW > 0 ? '引擎' : this.solarW > 0 ? '太阳能' : '供电';
      if (charge < STARTER_KEEP - 0.002) {
        return { text: `电量 ${pct}% · 充电回升中 (+${netW.toLocaleString()} W ${src}，达 20% 恢复电器)`, tone: 'info', charge, netW };
      }
      return { text: `电量 ${pct}% · 充电中 (+${netW.toLocaleString()} W ${src})`, tone: 'ok', charge, netW };
    }
    if (charge <= STARTER_KEEP + 0.002) {
      if (netW === 0 && this.applianceW > 0) {
        return { text: `电量 ${pct}% · 供需平衡 (0 W)`, tone: 'info', charge, netW };
      }
      if (netW < 0) {
        return { text: `电量 ${pct}% · 20% 打火保护（净耗 ${netW.toLocaleString()} W，请启引擎或晒太阳）`, tone: 'warn', charge, netW };
      }
      return { text: `电量 ${pct}% · 20% 打火保护（请启引擎或晒太阳）`, tone: 'warn', charge, netW };
    }
    if (netW === 0) {
      return { text: `电量 ${pct}% · 供需平衡 (0 W)`, tone: 'info', charge, netW };
    }
    const availKwh = Math.max(0, charge - STARTER_KEEP) * cap;
    const realMin = Math.max(1, Math.round((availKwh * 60000) / (Math.abs(netW) * GAME)));
    const timeStr = realMin >= 60 ? `${(realMin / 60).toFixed(1)} 小时` : `${realMin} 分`;
    return { text: `电量 ${pct}% · 耗电中 (${netW.toLocaleString()} W，可撑 ${timeStr})`, tone: realMin < 15 ? 'warn' : 'info', charge, netW };
  }

  /** the appliances riding in it draw kw (at game scale) for dt seconds: true only when full headroom above 20% exists */
  drawAppliances(kw: number, dt: number): boolean {
    if (!Number.isFinite(kw) || !Number.isFinite(dt) || kw <= 0 || dt <= 0) return true;
    const bi = this.instOf('battery');
    if (!bi) return false;
    const charge = bi.fluids.charge ?? 0;
    const cap = partDef(bi.part).battery!.kWh;
    const need = (kw * GAME * dt) / 3600 / cap;
    if (charge - STARTER_KEEP < need - 1e-9) return false;
    const nextCharge = Math.max(STARTER_KEEP, charge - need);
    bi.fluids.charge = nextCharge;
    if (nextCharge < charge) advanceMechanicalWear(bi, 1 - charge, 1 - nextCharge);
    this.dash.battery = bi.fluids.charge;
    return true;
  }

  /** kWh out of the battery (negative = in) */
  private drain(kWh: number): void {
    const bi = this.instOf('battery');
    if (!bi) return;
    const prevCharge = bi.fluids.charge ?? 0;
    const cap = partDef(bi.part).battery!.kWh;
    const nextCharge = Math.min(1, Math.max(0, prevCharge - kWh / 3600 / cap));
    bi.fluids.charge = nextCharge;
    if (nextCharge < prevCharge) advanceMechanicalWear(bi, 1 - prevCharge, 1 - nextCharge);
  }

  private burn(litres: number): void {
    const ti = this.instOf('fuelTank');
    if (!ti?.fluids.fuel) return;
    const f = ti.fluids.fuel;
    const total = (f.petrol ?? 0) + (f.diesel ?? 0) + (f.mix2t ?? 0);
    if (total <= 0) return;
    const k = Math.max(0, 1 - litres / total);
    if (f.petrol) f.petrol *= k;
    if (f.diesel) f.diesel *= k;
    if (f.mix2t) f.mix2t *= k;
  }

  /** the simulation tracks one fuel number: the tank's total */
  private syncFuelIn(): void {
    if (!this.sim) return;
    this.sim.fuelL = this.derived.engine ? tankFuel(this.build).total : 0;
  }

  /** before a rebuild: what the simulation burnt since the last step is already in the tank (update) */
  private syncFuelOut(): void {
    if (!this.sim) return;
    const used = this.sim.fuelUsedL - this.lastFuelUsed;
    this.lastFuelUsed = this.sim.fuelUsedL;
    if (used > 0) this.burn(used);
  }

  /** no gearbox: neutral, always; no lever: first gear, no reverse */
  private enforceGearbox(): void {
    const sim = this.sim;
    if (!sim) return;
    // the simulation's convenience of picking R and D by itself needs a lever, a gearbox and a reverse gear
    const gb = this.derived.gearbox?.gearbox;
    sim.autoReverse = this.assistReverse && !!gb && gb.reverse > 0 && this.hasPart('gearLever');
    if (!this.derived.gearbox) {
      if (sim.selector !== 'N') sim.shift('N');
      return;
    }
    if (!this.hasPart('gearLever')) {
      if (sim.selector !== 'D') sim.shift('D');
      sim.setManual(true);
      sim.gear = 1;
    }
  }

  /** immediately push wheel grip, flat squash, radius offset, steerPull, and wet grip to sim */
  private syncWheelsNow(wet: number, fullRebuild = false): void {
    const sim = this.sim;
    if (!sim) return;
    if (fullRebuild) {
      this.rebuild();
    } else {
      const d = derive(this.build);
      this.derived.wheels = d.wheels;
      this.derived.radiusDrop = d.radiusDrop;
      this.derived.radiusOffset = d.radiusOffset;
      this.derived.steerPull = d.steerPull;
      applyWheelMods(sim, this.derived);
      this.noteGripTread();
    }
    this.wetWas = wet;
    const hubs = this.derived.wheels;
    for (let i = 0; i < 4; i++) {
      const tyre = this.build.parts[hubs[i].hub]?.sub.tire;
      const effTread = tyre?.flat ? 0 : (tyre?.tread ?? 1);
      for (let j = 0; j < HARD_SURFACES.length; j++) {
        const k = HARD_SURFACES[j];
        sim.mods.mu[i * SURFACE_N + k] = (this.derived.wheels[i].grip[k] ?? 1) * wetGrip(effTread, wet, k);
      }
    }
  }

  private wear(metres: number, env: ModEnv): void {
    const sim = this.sim!;
    if (metres <= 0) return;
    // Ignore sub-0.1 mm numerical suspension/tire settling jitter on a stationary parked car
    if (metres < 1e-4 && Math.abs(sim.kmh) < 0.02) {
      for (let i = 0; i < 4; i++) {
        this.rolled[i] = sim.wheels[i].rolled;
        this.slid[i] = sim.wheels[i].slid;
      }
      return;
    }
    // tyres (tyres.ts): tread per distance rolled on the ground it rolls on, six times as fast sliding,
    // scaled by overload (loadK) and hot weather; 0% tread guarantees blowout; driving 3.5 km flat shreds to bare rim
    const eiDrive = this.instOf('engine');
    if (this.running && eiDrive && metres > 0) {
      const prevDrive = eiDrive.cond;
      eiDrive.cond = Math.max(0, eiDrive.cond - ENGINE_WEAR_KM * (metres / 1000) * this.wearK);
      if (eiDrive.cond < prevDrive) advanceMechanicalWear(eiDrive, 1 - prevDrive, 1 - eiDrive.cond);
    }
    const hotTyreK = env.ambientC > 32 ? 1.15 : 1.0;
    const loadK = Math.max(1.0, Math.min(OVERLOAD_WEAR_CAP, this.derived.mass / Math.max(1, this.derived.stockMass)));
    const gb = this.instOf('gearbox');
    if (gb) {
      const prevGb = gb.cond;
      gb.cond = Math.max(0, gb.cond - 0.0012 * (metres / 1000) * this.wearK);
      if (gb.cond < prevGb) advanceMechanicalWear(gb, 1 - prevGb, 1 - gb.cond);
    }
    const softWearK = env.surface === undefined ? 1 : env.surface >= 1 && env.surface <= 4 ? 1.8 : env.surface === 5 ? 1.3 : 1;
    const suspDmg = 0.001 * (metres / 1000) * softWearK * loadK * this.wearK;
    if (suspDmg > 0) {
      for (const inst of Object.values(this.build.parts)) {
        if (partDef(inst.part).cat !== 'suspension') continue;
        const prevSusp = inst.cond;
        inst.cond = Math.max(0, inst.cond - suspDmg);
        if (inst.cond < prevSusp) advanceMechanicalWear(inst, 1 - prevSusp, 1 - inst.cond);
      }
    }
    const hubs = this.derived.wheels;
    const share = this.derived.frame.balance ? 0.5 : 1;
    let regrip = false;
    let shredded = false;
    for (let i = 0; i < 4; i++) {
      const w = sim.wheels[i];
      const dr = w.rolled - this.rolled[i];
      const ds = w.slid - this.slid[i];
      this.rolled[i] = w.rolled;
      this.slid[i] = w.slid;
      const hub = this.build.parts[hubs[i].hub];
      const tyre = hub?.sub.tire;
      if (!tyre) continue;
      if (tyre.tread === undefined) tyre.tread = Number.isFinite(tyre.cond) ? Math.max(0, Math.min(1, tyre.cond)) : 1;
      const def = partDef(tyre.part).tire!;
      const surface = w.contact ? w.surface : Surface.Asphalt;
      const moved = dr + ds;
      if (!tyre.flat) {
        const prevTread = tyre.tread;
        tyre.tread = Math.max(0, tyre.tread - share * wearPerMetre(def, surface) * (dr + ds * SLIDE_WEAR) * loadK * hotTyreK * this.wearK);
        syncTireCond(tyre);
        if (tyre.tread < prevTread) {
          advanceMechanicalWear(tyre, 1 - prevTread, 1 - tyre.tread);
          if (hub) advanceMechanicalWear(hub, (1 - prevTread) * 0.45, (1 - tyre.tread) * 0.45);
        }
        if (Math.abs(tyre.tread - this.gripTread[i]) > GRIP_TREAD_STEP) regrip = true;
        if (moved > 0) {
          if (tyre.tread <= 0) {
            tyre.flat = true;
            syncTireCond(tyre);
            advanceMechanicalWear(tyre, 0, 1);
            if (hub) advanceMechanicalWear(hub, 0, 0.3);
            this.bursts++;
            this.burstWheel = i;
            regrip = true;
            this.sayText('tyre_burst', { zh: `砰！${WHEEL_ZH[i]}磨穿爆胎了！`, en: 'Bang! A worn tyre blew out!' });
          } else if (tyre.tread <= 0.25) {
            const p = burstPerKm(tyre.tread, surface) * (moved / 1000) * share;
            if (this.rand() < p) {
              tyre.flat = true;
              syncTireCond(tyre);
              advanceMechanicalWear(tyre, 0, 1);
              if (hub) advanceMechanicalWear(hub, 0, 0.3);
              this.bursts++;
              this.burstWheel = i;
              regrip = true;
              this.sayText('tyre_burst', { zh: `砰！${WHEEL_ZH[i]}爆胎了。`, en: 'Bang! A tyre blew.' });
            }
          }
        }
      } else if (moved > 0) {
        syncTireCond(tyre);
        const prevFlat = Math.min(1, (tyre.flatKm ?? 0) / FLAT_SHRED_KM);
        tyre.flatKm = (tyre.flatKm ?? 0) + (moved / 1000) * share * (Math.abs(sim.kmh) > 50 ? 2 : 1);
        const nextFlat = Math.min(1, tyre.flatKm / FLAT_SHRED_KM);
        if (hub && nextFlat > prevFlat) advanceMechanicalWear(hub, 0.3 + prevFlat * 0.5, 0.3 + nextFlat * 0.5);
        if (tyre.flatKm >= FLAT_SHRED_KM) {
          delete hub.sub.tire;
          this.shreds++;
          this.shredWheel = i;
          shredded = true;
          regrip = true;
          this.sayText('tyre_shred', { zh: `${WHEEL_ZH[i]}胎皮彻底磨烂脱落，只剩裸钢圈！`, en: 'The flat tyre shredded off — bare rim!' });
        }
      }
    }
    // apply wet grip on hard ground; when tread/flat/shred changed, sync wheels immediately
    const wet = env.wet ?? 0;
    if (regrip) {
      this.syncWheelsNow(wet, shredded);
    } else if (wet !== this.wetWas) {
      this.wetWas = wet;
      for (let i = 0; i < 4; i++) {
        const tyre = this.build.parts[hubs[i].hub]?.sub.tire;
        const effTread = tyre?.flat ? 0 : (tyre?.tread ?? 1);
        for (let j = 0; j < HARD_SURFACES.length; j++) {
          const k = HARD_SURFACES[j];
          sim.mods.mu[i * SURFACE_N + k] = (this.derived.wheels[i].grip[k] ?? 1) * wetGrip(effTread, wet, k);
        }
      }
    }
    // dirt: dust and mud by the ground (docs/MODCAR.md §15): two hours and more of road to very dirty (0.8),
    // twice as fast on dirt and gravel, faster still in the rain on soft ground
    // (Nomad Drive's: 0.024 a kilometre on asphalt, 0.15 on dirt, grass, sand and rock — docs/V3/plan/growth.md §五)
    const soft = env.surface === undefined ? 0 : env.surface >= 1 && env.surface <= 4 ? 1 : env.surface === 5 ? 0.6 : 0;
    const rate = (0.024 + (0.15 - 0.024) * soft) * (1 + 0.5 * env.rain * soft) / 1000;
    const add = rate * metres;
    this.build.dirt = Math.min(1, this.build.dirt + add);
    for (const inst of Object.values(this.build.parts)) if (isManuallyCleanable(inst.part)) inst.dirt = Math.min(1, inst.dirt + add * 0.8);
  }

  /** the rain washes some of the dirt off (docs/V3/plan/growth.md §五): heavy rain a dirty car clean in half an hour */
  private rainWash(env: ModEnv, dt: number): void {
    if (env.rain < 0.2) return;
    const k = 0.0004 * env.rain * dt;
    this.build.dirt = Math.max(0, this.build.dirt - k);
    for (const inst of Object.values(this.build.parts)) if (isManuallyCleanable(inst.part) && inst.dirt > 0) inst.dirt = Math.max(0, inst.dirt - k);
  }

  private say(p: Problem): void {
    this.sayText(p.code, p.text);
  }

  private sayText(code: string, text: Text): void {
    this.message = { code, text };
    this.messageT = 4;
  }

  private updateDash(env: ModEnv): void {
    const sim = this.sim!;
    const dd = this.dash;
    const t = tankFuel(this.build);
    dd.tankL = this.derived.fuelTankL;
    dd.fuelL = t.total;
    dd.odoKm = ((this.build.odo ?? 0) + this.odoPart) / 1000;
    dd.outC = env.ambientC;
    if (env.hour !== undefined) dd.hour = env.hour;
    // (the needle is at the bottom with the reserve still in the tank — the lamp came on a little before: there are
    // some kilometres in it yet, docs/V3/plan/finish.md §四.2)
    const rsv = fuelReserve(dd.tankL);
    dd.fuel = dd.tankL > rsv ? Math.max(0, Math.min(1, (t.total - rsv) / (dd.tankL - rsv))) : 0;
    dd.rpm = this.running || this.cranking ? sim.rpm : 0;
    dd.kmh = sim.kmh;
    dd.coolantC = this.coolantC;
    dd.battery = batteryCharge(this.build);
    const ei = this.instOf('engine');
    const e = this.derived.engine?.engine;
    dd.oil = ei && e && e.oilL > 0 ? Math.min(1, (ei.fluids.oilL ?? 0) / e.oilL) : e ? 1 : 0;
    dd.running = this.running;
    dd.cranking = this.cranking;
    dd.gearLabel = !this.derived.gearbox ? 'N' : sim.selector === 'D' ? (sim.manual ? `M${sim.gear}` : `D${sim.gear}`) : sim.selector;
    dd.handbrake = sim.parkBrake > 0;
    dd.lights = this.lights;
    dd.lightsOn = this.lightsOn;
    dd.horn = this.horn;
    const horn = this.instOf('horn');
    dd.hornSound = horn ? (partDef(horn.part).horn?.sound ?? 'beep') : '';
    dd.boost = this.boost;
    dd.message = this.message;
    const keyOn = this.running || this.cranking;
    dd.lamps.battery = keyOn && (!this.running || dd.battery < 0.15);
    dd.lamps.oil = keyOn && dd.oil < 0.2;
    dd.lamps.temp = this.heat >= HEAT_HOT || (this.running && !!ei && ei.cond <= 0 && this.heat >= HEAT_WARN);
    dd.lamps.fuel = t.total < Math.max(rsv * 1.5, dd.tankL * 0.1);
    dd.lamps.check = keyOn && this.firstProblem() !== null;
    const hubs = this.derived.wheels;
    for (let i = 0; i < 4; i++) {
      const t = this.build.parts[hubs[i]?.hub]?.sub.tire;
      dd.tyres[i].tread = t ? (t.tread ?? 1) : -1;
      dd.tyres[i].flat = !!t?.flat;
      dd.brakes[i].c = env.ambientC + this.brakeHeat[i];
      dd.brakes[i].bite = sim.mods.brake[i];
    }
    void env;
  }
}

function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

export { applyWheelMods };
