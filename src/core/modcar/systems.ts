/**
 * A ModCar build alive (docs/MODCAR.md §3, §5): the key and the starter, fuel by type, oil, coolant
 * temperature, the battery, lamps and horn, turbo lag, the brakes' heat (§22), wear and dirt. Reads what the simulation did and
 * writes `sim.mods`, `sim.engineOn`, `sim.cranking` — the same narrow link as the old slot systems
 * (src/core/vehicle/systems), but everything comes from the parts that are actually fitted.
 *
 * Game scale: the world is compressed about five to one (VehicleSpec.fuel), so electricity and heat run
 * five times faster than in a real car as well.
 */
import type { Selector, VehicleSim } from '../vehicle/sim';
import { BRAKE_HEAT, brakeBite, heatKindOf, stepBrakeHeat, type BrakeHeatKind } from './brakeHeat';
import { syncTireCond } from './build';
import { frameDef } from './frames';
import { derive, SURFACE_N, tankFuel, type Derived } from './derive';
import { burstPerKm, OVERLOAD_WEAR_CAP, SLIDE_WEAR, wearPerMetre, wetGrip } from './tyres';
import { Surface } from '../world/ground';
import { isManuallyCleanable, isMechanicalPart, mechanicalWearVisual, partDef } from './parts';
import { batteryCapOf, batteryCharge, crankProblems, driveProblems, runProblems, type Problem } from './rules';
import { applyToSim, applyWheelMods } from './simlink';
import { batteryCapShare, CANONICAL_FUEL, mergeLegacyFuel, type Build, type PartInstance, type Text } from './types';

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
 * World v10 compact-pacing six-dimensional vehicle wear & consumption constants (B6–B9):
 *   - Engine: 0.0055/km + 0.06/h baseline (~39% over 60 km / 1 h) × wearK; low oil (<15%) applies 4× baseline wear
 *     plus acute starvation wear (0.004/s); overheat (>85% heat) wears 0.00045/s per point.
 *     At cond <= 0 (limp mode): true 0.68× torque <= 20 km/h tapering to 0 at LIMP_KMH = 26 km/h, and intact-cooling
 *     steady-state heat clamped <= LIMP_HEAT_CAP (82%).
 *   - B6 Engine oil: percentage of sump capacity per minute — 1.1%/min (new) to 2.5%/min (worn), scaled by RPM/load
 *     (0.5× idling, ~1.0× cruise, up to 1.3× heavy load) × wearK.
 *   - B8 Radiator & coolant (non-repairable consumable): coolant burns 1.4%/min, plain water burns 3.2%/min of
 *     radiator capacity (ramping up to ×1.8 in hot zones >= 38°C); pure water ages radiator 0.35/h vs coolant 0.12/h;
 *     cond <= 0.35 leaks coolant.
 *   - B7 Battery permanent capacity ceiling `max(0.10, cond)` (`batteryCapShare`), cranking (-6% charge, 2× <0°C;
 *     -0.5% cond), cycle wear (-4% cond per full rated discharge, 2× below 20%, 0.5× on deepCycle batteries),
 *     sub-zero overnight wear (-1.5% cond/night at -10°C), and lowered alternator recharge (+0.8%/min daytime cap,
 *     ~flat low beams, slight drain on high beams).
 *   - B9 Automatic shifting without gear lever: forward gears auto-shift normally (only R/P blocked) + 2s diagnostics.
 */
export const ENGINE_WEAR_H = 0.06;
export const ENGINE_WEAR_KM = 0.0055;
export const OIL_LOW_WEAR_MUL = 4;
export const LIMP_KMH = 26;
export const LIMP_HEAT_CAP = 82;
export const OIL_BURN_NEW_MIN = 0.011;
export const OIL_BURN_WORN_MIN = 0.025;
export const COOLANT_BURN_MIN = 0.014;
export const WATER_BURN_MIN = 0.032;
export const HOT_COOLANT_MAX_MUL = 1.8;
export const RAD_AGE_WATER_H = 0.35;
export const RAD_AGE_COOLANT_H = 0.12;
export const RAD_LEAK_COND = 0.35;
/** interior dome light (W), max alternator output (420 W at 1× scale), and daytime alternator charge acceptance cap (+0.8%/min) */
export const CEILING_W = 15;
export const ALTERNATOR_W = 420;
export const ALT_CHARGE_PCT_MIN = 0.008;
/** starter draw per warm crank (6% charge, 2× below 0°C) and permanent durability wear per crank (0.5% cond) */
export const CRANK_CHARGE_DRAW = 0.06;
export const CRANK_COND_WEAR = 0.005;
/** permanent battery cond loss per 1.0 full rated discharge (4%), deep-discharge (<20%) multiplier (2×), deepCycle multiplier (0.5×), and sub-zero night wear (1.5% over one 720 s DayClock night) */
export const BAT_CYCLE_WEAR = 0.04;
export const BAT_DEEP_DISCHARGE_MUL = 2.0;
export const BAT_DEEP_CYCLE_MUL = 0.5;
export const BAT_COLD_NIGHT_WEAR = 0.015;
export const BAT_COLD_NIGHT_S = 720;
/** B9 diagnostic hint trigger hold duration and toast visibility duration (s) */
export const DIAG_HINT_HOLD_S = 2.0;
export const DIAG_HINT_SHOW_S = 2.0;
/** the share of the unified battery that living appliances preserve so the engine can always crank */
export const STARTER_KEEP = 0.2;

/** Centralized v10 vehicle wear & consumption tuning table for telemetry & balancing */
export const WEAR_TUNING = {
  engineWearH: ENGINE_WEAR_H,
  engineWearKm: ENGINE_WEAR_KM,
  oilLowWearMul: OIL_LOW_WEAR_MUL,
  oilBurnNewMin: OIL_BURN_NEW_MIN,
  oilBurnWornMin: OIL_BURN_WORN_MIN,
  coolantBurnMin: COOLANT_BURN_MIN,
  waterBurnMin: WATER_BURN_MIN,
  hotCoolantMaxMul: HOT_COOLANT_MAX_MUL,
  radAgeWaterH: RAD_AGE_WATER_H,
  radAgeCoolantH: RAD_AGE_COOLANT_H,
  radLeakCond: RAD_LEAK_COND,
  alternatorMaxW: ALTERNATOR_W,
  altChargePctMin: ALT_CHARGE_PCT_MIN,
  crankChargeDraw: CRANK_CHARGE_DRAW,
  crankCondWear: CRANK_COND_WEAR,
  batCycleWear: BAT_CYCLE_WEAR,
  batDeepDischargeMul: BAT_DEEP_DISCHARGE_MUL,
  batDeepCycleMul: BAT_DEEP_CYCLE_MUL,
  batColdNightWear: BAT_COLD_NIGHT_WEAR,
  batColdNightS: BAT_COLD_NIGHT_S,
  diagHintHoldS: DIAG_HINT_HOLD_S,
  diagHintShowS: DIAG_HINT_SHOW_S,
} as const;

/** realistic alternator output (W at 1x scale) scaled by engine rated power: 0 when no engine, 85..ALTERNATOR_W */
export function alternatorWattsOf(peakKw: number): number {
  if (!Number.isFinite(peakKw) || peakKw <= 0) return 0;
  return Math.min(ALTERNATOR_W, Math.round(Math.max(85, Math.min(ALTERNATOR_W, 85 + peakKw * 1.75))));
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

/** Auto-shifted gear and transition telemetry for smooth H-pattern dual-axis shifter animation (B9 / Wave 2A cockpit.ts) */
export interface ShiftState {
  /** current gearbox selector ('P' | 'R' | 'N' | 'D') */
  selector: Selector;
  /** previous selector before the latest transition */
  fromSelector: Selector;
  /** current gear (1..gearCount in D, 0 in P/N, -1 in R) */
  gear: number;
  /** previous gear before the latest transition */
  fromGear: number;
  /** number of forward gears on the installed gearbox (0 when none) */
  gearCount: number;
  /** normalized shift animation progress 0..1 (1 = settled in target gate) */
  progress: number;
  /** total duration of the active shift transition (s) */
  duration: number;
  /** monotonic simulation elapsed seconds when the latest shift began */
  changedAt: number;
  /** monotonic shift/selector change counter */
  seq: number;
  /** true while actively moving between H-pattern gates (progress < 1) */
  shifting: boolean;
  /** true when a gear lever part is installed on the vehicle */
  hasLever: boolean;
}

export type DiagHintKind = 'limp' | 'no_gearlever';

export interface DiagHint {
  kind: DiagHintKind;
  text: Text;
}

const DIAG_LIMP: DiagHint = {
  kind: 'limp',
  text: {
    zh: '发动机磨损严重（跛行限速 26 km/h），请使用引擎修理包或更换发动机',
    en: 'Engine worn out (limp mode, capped at 26 km/h): repair or swap engine.',
  },
};

const DIAG_NO_LEVER: DiagHint = {
  kind: 'no_gearlever',
  text: {
    zh: '未装挡杆：可自动前进换挡，装上挡杆解锁倒挡/驻车',
    en: 'No gear lever: forward auto-shifts, fit a lever to unlock R/P.',
  },
};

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
  /** effective permanent battery capacity ceiling `max(0.10, cond)` (0 with no battery, B7) */
  batteryCap?: number;
  /** permanent battery durability 0…1 (0 with no battery, B7) */
  batteryCond?: number;
  oil: number;
  running: boolean;
  cranking: boolean;
  gearLabel: string;
  /** current gear (1..gearCount in D, 0 in P/N, -1 in R) */
  gear?: number;
  selector?: Selector;
  gearCount?: number;
  /** live H-pattern shifter transition state (shared zero-alloc reference with `ModSystems.shiftState`) */
  shift?: ShiftState;
  /** true when fitted engine is worn to 0% condition (limp mode <= 26 km/h) */
  limp?: boolean;
  /** true when gearbox is fitted but gear lever is missing (forward auto-shifts, R/P blocked) */
  missingGearLever?: boolean;
  /** active 2s diagnostic hint when limping or missing shifter (null when idle) */
  diagHint?: DiagHint | null;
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
  /** true when fitted engine has cond <= 0 (limp mode <= 26 km/h) */
  limp = false;
  /** true when frame has a gearLever mount and gearbox is fitted, but no gearLever part is installed */
  missingGearLever = false;
  /** active 2s diagnostic hint (limp cause / missing gear lever warning) */
  diagHint: DiagHint | null = null;
  private diagHintT = 0;
  private diagCooldownT = 0;
  private limpHoldT = 0;
  private noLeverRevHoldT = 0;
  private noLeverDriveHoldT = 0;
  private missingLeverAutoNotified = false;
  /** monotonic simulation elapsed time (s) for shift animation timestamps */
  private simTime = 0;
  /** live shift & selector transition state for cockpit H-pattern auto-shifter animation (zero-alloc) */
  readonly shiftState: ShiftState = {
    selector: 'N',
    fromSelector: 'N',
    gear: 0,
    fromGear: 0,
    gearCount: 0,
    progress: 1,
    duration: 0.3,
    changedAt: 0,
    seq: 0,
    shifting: false,
    hasLever: false,
  };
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
    batteryCap: 0,
    batteryCond: 0,
    oil: 0,
    running: false,
    cranking: false,
    gearLabel: 'N',
    gear: 0,
    selector: 'N',
    gearCount: 0,
    shift: this.shiftState,
    limp: false,
    missingGearLever: false,
    diagHint: null,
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
    const bi = this.instOf('battery');
    if (bi) {
      const capShare = batteryCapShare(bi.cond);
      bi.fluids.charge = Math.max(0, Math.min(capShare, bi.fluids.charge ?? 0));
      this.dash.battery = bi.fluids.charge;
      this.dash.batteryCap = capShare;
      this.dash.batteryCond = Number.isFinite(bi.cond) ? Math.max(0, Math.min(1, bi.cond)) : 1;
    }
    this.limp = !!ei && ei.cond <= 0;
    this.missingGearLever = this.isMissingGearLever();
    this.dash.limp = this.limp;
    this.dash.missingGearLever = this.missingGearLever;
    this.syncShiftState(true);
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
    this.syncShiftState(true);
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
      this.syncShiftState(true);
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
      this.dash.battery = 0;
      this.dash.batteryCap = 0;
      this.dash.batteryCond = 0;
    } else {
      const capShare = batteryCapShare(bat.cond);
      const clamped = Math.max(0, Math.min(capShare, bat.fluids.charge ?? 0));
      bat.fluids.charge = clamped;
      this.dash.battery = clamped;
      this.dash.batteryCap = capShare;
      this.dash.batteryCond = Number.isFinite(bat.cond) ? Math.max(0, Math.min(1, bat.cond)) : 1;
      if (clamped >= STARTER_KEEP + 0.005) {
        this.applianceCut = false;
        this.lightsCut = false;
      }
    }
    this.limp = !!ei && ei.cond <= 0;
    this.missingGearLever = this.isMissingGearLever();
    this.dash.limp = this.limp;
    this.dash.missingGearLever = this.missingGearLever;
    this.dash.gear = this.shiftState.gear;
    this.dash.selector = this.shiftState.selector;
    this.dash.gearCount = this.shiftState.gearCount;
    if (!this.missingGearLever) this.missingLeverAutoNotified = false;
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
   * Explicitly select a gearbox gate ('P' | 'R' | 'N' | 'D').
   * B9: When gearLever is missing, 'R' and 'P' are blocked (triggering the 2s missing-shifter hint),
   * while 'D' (forward auto-shift) and 'N' remain permitted.
   */
  setSelector(sel: Selector): boolean {
    const sim = this.sim;
    if (!sim || !this.derived.gearbox) return false;
    if (this.isMissingGearLever() && (sel === 'R' || sel === 'P')) {
      this.triggerDiag('no_gearlever');
      return false;
    }
    if (sel === 'R' && this.derived.gearbox.gearbox!.reverse <= 0) return false;
    const ok = sim.shift(sel);
    if (ok) this.syncShiftState(false);
    return ok;
  }

  /**
   * The lever one step: −1 towards D / up a gear, +1 towards R / down (game.ts convention: Q up, Z down).
   * B9: No gear lever still auto-shifts forward gears in D, only blocking R/P selector changes with a 2s hint;
   * a gearbox without reverse refuses R; no gearbox: always neutral.
   */
  stepLever(delta: number): boolean {
    const sim = this.sim;
    if (!sim) return false;
    if (!this.derived.gearbox) return false;
    if (this.isMissingGearLever()) {
      if (sim.selector === 'N' && delta < 0) {
        const ok = sim.shift('D');
        if (ok) this.syncShiftState(false);
        return ok;
      }
      this.triggerDiag('no_gearlever');
      return false;
    }
    if (sim.manual && sim.selector === 'D') {
      const ok = delta < 0 ? sim.shiftUp() : sim.shiftDown();
      if (ok) this.syncShiftState(false);
      return ok;
    }
    const order = ['P', 'R', 'N', 'D'] as const;
    let i = order.indexOf(sim.selector) + (delta < 0 ? 1 : -1);
    i = Math.max(0, Math.min(order.length - 1, i));
    if (order[i] === 'R' && this.derived.gearbox.gearbox!.reverse <= 0) i += delta < 0 ? 1 : -1;
    i = Math.max(0, Math.min(order.length - 1, i));
    const ok = sim.shift(order[i]);
    if (ok) this.syncShiftState(false);
    return ok;
  }

  // ------------------------------------------------------------------ queries

  hasPart(cat: string): boolean {
    const frame = frameDef(this.build.frame);
    return frame.mounts.some((m) => m.cat === cat && this.build.parts[m.id]);
  }

  private isMissingGearLever(): boolean {
    if (!this.derived.gearbox) return false;
    const frame = frameDef(this.build.frame);
    return frame.mounts.some((m) => m.cat === 'gearLever') && !this.hasPart('gearLever');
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
    const stepDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    this.simTime += stepDt;
    if (this.messageT > 0) this.messageT -= stepDt;
    if (this.messageT <= 0) {
      this.message = null;
      this.dash.message = null;
    }
    if (this.diagHintT > 0) this.diagHintT -= stepDt;
    if (this.diagHintT <= 0) {
      this.diagHint = null;
      this.dash.diagHint = null;
    }
    if (this.diagCooldownT > 0) this.diagCooldownT = Math.max(0, this.diagCooldownT - stepDt);
    if (!sim) return;
    if (!Number.isFinite(this.heat)) this.heat = 0;

    this.knocks(sim);

    // fuel the simulation burnt comes out of the tank (v10: 100% unified petrol)
    const used = sim.fuelUsedL - this.lastFuelUsed;
    this.lastFuelUsed = sim.fuelUsedL;
    if (used > 0) this.burn(used);

    // starter (B7): draws 6% rated charge per warm crank (12% <0°C) and wears -0.5% permanent battery cond per crank
    const bat = this.instOf('battery');
    if (this.cranking) {
      this.crankT += stepDt;
      const crankNeedS = env.ambientC < 5 && this.heat < 15 ? 1.6 : 0.8;
      const totalCrankDraw = env.ambientC < 0 ? CRANK_CHARGE_DRAW * 2 : CRANK_CHARGE_DRAW;
      if (bat && stepDt > 0) {
        const capShare = batteryCapShare(bat.cond);
        const cur = Math.max(0, Math.min(capShare, bat.fluids.charge ?? 0));
        bat.fluids.charge = Math.max(0, cur - (totalCrankDraw / crankNeedS) * stepDt);
        this.wearBattery(bat, (CRANK_COND_WEAR / crankNeedS) * stepDt * this.wearK);
      }
      if (!bat || (bat.fluids.charge ?? 0) < 0.02) {
        this.cranking = false;
        this.sayText('battery_flat', { zh: '电瓶没电了', en: 'The battery gave out: the starter stops turning.' });
      } else if (this.crankT > crankNeedS) {
        const run = runProblems(b).find((p) => p.severity === 'block');
        if (!run) {
          this.running = true;
          this.cranking = false;
          this.crankT = 0;
          this.lightsCut = false;
        } else if (this.crankT > 2.2) {
          // it would have caught by now: say why not
          this.say(run);
          this.cranking = false;
          this.crankT = 0;
        }
      }
    }

    // running: unified petrol, B6 sump-percentage oil burn, and v10 engine wear
    let torqueMul = 1;
    let canRun = this.running;
    const eiNow = this.instOf('engine');
    const safeThrottle = Number.isFinite(sim.throttle) ? Math.max(0, Math.min(1, sim.throttle)) : 0;
    const safeEngineKw = Number.isFinite(sim.engineKw) ? Math.max(0, sim.engineKw) : 0;
    const engineLoad = Math.max(0, Math.min(1, Math.max(safeThrottle * 0.45, safeEngineKw / Math.max(1, d.peakKw))));
    if (this.running && eng) {
      if (tankFuel(b).total <= 1e-4) {
        this.stop('no_fuel', { zh: '没油了。', en: 'Out of fuel.' });
        canRun = false;
      }
      const ei = eiNow;
      const prevEngCond = ei ? ei.cond : 1;
      const oilLow = !!ei && eng.engine!.oilL > 0 && (ei.fluids.oilL ?? 0) < eng.engine!.oilL * 0.15;
      // v10 engine time wear (0.06/h baseline, 4× + acute starvation when oil <15%)
      if (ei) {
        ei.cond = Math.max(0, ei.cond - (ENGINE_WEAR_H / 3600) * stepDt * (oilLow ? OIL_LOW_WEAR_MUL : 1) * this.wearK);
        if (oilLow) {
          ei.cond = Math.max(0, ei.cond - 0.004 * stepDt * this.wearK);
          if (this.messageT <= 0) this.sayText('no_oil', { zh: '机油快没了！', en: 'Nearly out of oil!' });
        }
      }
      if (ei && ei.cond < prevEngCond) advanceMechanicalWear(ei, 1 - prevEngCond, 1 - ei.cond);
      // exhaust heat-cycling & moisture corrosion while running
      const exh = this.instOf('exhaust');
      if (exh && stepDt > 0) {
        const prevExh = exh.cond;
        exh.cond = Math.max(0, exh.cond - ((0.025 + 0.02 * env.rain) / 3600) * stepDt * this.wearK);
        if (exh.cond < prevExh) advanceMechanicalWear(exh, 1 - prevExh, 1 - exh.cond);
      }
      // B6: oil burns as percentage of sump capacity (1.1%/min new -> 2.5%/min worn), scaled by RPM/load (0.5× idle, ~1.0× cruise, 1.3× heavy load)
      if (ei && eng.engine!.oilL > 0 && ei.fluids.oilL !== undefined) {
        const es = eng.engine!;
        const safeRpm = Number.isFinite(sim.rpm) ? sim.rpm : es.idle;
        const rpmFrac = Math.max(0, Math.min(1, (safeRpm - es.idle) / Math.max(500, es.redline - es.idle)));
        const oilLoadK = 0.5 + 0.8 * Math.min(1, Math.max(0, 0.55 * rpmFrac + 0.45 * engineLoad) / 0.5);
        const oilPctMin = OIL_BURN_NEW_MIN + (OIL_BURN_WORN_MIN - OIL_BURN_NEW_MIN) * (1 - ei.cond);
        ei.fluids.oilL = Math.max(0, ei.fluids.oilL - es.oilL * (oilPctMin / 60) * oilLoadK * stepDt * this.wearK);
      }
      // Monotonic condition torque (0.65x..1.00x) when cond > 0;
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
            this.triggerDiag('limp');
            this.diagCooldownT = Math.max(this.diagCooldownT, 4);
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
          const mix = Math.max(0, Math.min(1, ri.fluids.coolantMix ?? 0));
          const cRad = Math.max(0, Math.min(1, ri.cond));
          const condK = 2 * cRad - cRad * cRad;
          // B8: hot-zone evaporation ramp (1.0× <= 25°C -> 1.8× >= 38°C) and heat-load boost past HEAT_WARN
          const hotMul = 1 + (HOT_COOLANT_MAX_MUL - 1) * Math.max(0, Math.min(1, (amb - 25) / 13));
          const heatEvapMul = 1 + Math.max(0, (this.heat - HEAT_WARN) / 35) * 0.35;
          radEff = level * condK * (1 + 0.3 * mix) * Math.pow(rs.coolKw / 75, 0.3);
          qCool = 0.96 * radEff * (1 + scoop);
          if (this.running) {
            // B8: percentage-of-capacity evaporation (coolant 1.4%/min vs plain water 3.2%/min, ×1.8 in hot zones)
            const pctMin = WATER_BURN_MIN * (1 - mix) + COOLANT_BURN_MIN * mix;
            ri.fluids.coolantL = Math.max(0, coolantL - rs.coolantL * (pctMin / 60) * hotMul * heatEvapMul * stepDt * this.wearK);
            // B8 non-repairable radiator aging: pure water 0.35/h vs coolant 0.12/h
            const prevRad = ri.cond;
            const radAge = ((RAD_AGE_WATER_H * (1 - mix) + RAD_AGE_COOLANT_H * mix) / 3600) * stepDt * this.wearK;
            ri.cond = Math.max(0, ri.cond - radAge);
            if (ri.cond < prevRad) advanceMechanicalWear(ri, 1 - prevRad, 1 - ri.cond);
          }
          // corroded radiator (<= 0.35 cond) leaks coolant proportionally to its capacity & corrosion depth
          if (ri.cond <= RAD_LEAK_COND && (ri.fluids.coolantL ?? 0) > 0) {
            const leakSev = 0.5 + (RAD_LEAK_COND - ri.cond) / RAD_LEAK_COND;
            ri.fluids.coolantL = Math.max(0, (ri.fluids.coolantL ?? 0) - rs.coolantL * (0.012 / 60) * leakSev * stepDt * this.wearK);
          }
          if ((ri.fluids.coolantL ?? 0) <= 1e-6) {
            ri.fluids.coolantL = 0;
            ri.fluids.coolantMix = 0;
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
      const load = engineLoad;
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
      const safeRpm = Number.isFinite(sim.rpm) ? sim.rpm : 0;
      const want = this.running ? safeThrottle * smooth(t.spoolRpm - 400, t.spoolRpm + 900, safeRpm) : 0;
      this.boost += (want - this.boost) * Math.min(1, stepDt / Math.max(0.05, t.lag));
      // the derived curve already has full boost in it: take back what is not built yet
      const full = 1 + (t.boost - 1) * smooth(t.spoolRpm, t.spoolRpm + 1200, safeRpm);
      torqueMul *= (1 + (t.boost - 1) * this.boost * smooth(t.spoolRpm, t.spoolRpm + 1200, safeRpm)) / full;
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

    this.heatBrakes(sim, stepDt);

    // what goes to the simulation
    const m = sim.mods;
    m.engineCanRun = canRun && this.running;
    m.torque = torqueMul;
    sim.engineOn = this.running;
    sim.cranking = this.cranking;
    if (Number.isFinite(sim.fuelL)) this.syncFuelIn();
    this.enforceGearbox();
    this.syncShiftState(false);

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
    this.rainWash(env, stepDt);
    this.updateDiagnostics(sim, stepDt, this.instOf('engine'));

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

  /** permanently wear battery durability ceiling `cond`, update mechanical wear visuals, and clamp stored charge <= ceiling */
  private wearBattery(bat: PartInstance, dCond: number): void {
    if (!(dCond > 0)) return;
    const prevCond = Number.isFinite(bat.cond) ? Math.max(0, Math.min(1, bat.cond)) : 1;
    const nextCond = Math.max(0, prevCond - dCond);
    bat.cond = nextCond;
    if (nextCond < prevCond) advanceMechanicalWear(bat, 1 - prevCond, 1 - nextCond);
    const maxCharge = batteryCapShare(nextCond);
    if ((bat.fluids.charge ?? 0) > maxCharge) bat.fluids.charge = maxCharge;
  }

  /**
   * Apply B7 cycling & deep-discharge durability wear over a charge drop (`fromCharge -> toCharge`):
   * 4% cond per full rated discharge, doubled below STARTER_KEEP (20%), halved for `deepCycle` batteries (`bat_house`).
   * Splits the interval cleanly at STARTER_KEEP so large dt slices (e.g. sleep) are step-size invariant.
   */
  private applyBatteryCycleWear(bat: PartInstance, fromCharge: number, toCharge: number): void {
    const discharged = fromCharge - toCharge;
    if (!(discharged > 0)) return;
    const hi = Math.max(0, Math.max(fromCharge, STARTER_KEEP) - Math.max(toCharge, STARTER_KEEP));
    const lo = Math.max(0, discharged - hi);
    const weighted = hi + lo * BAT_DEEP_DISCHARGE_MUL;
    const dcMul = partDef(bat.part).battery?.deepCycle ? BAT_DEEP_CYCLE_MUL : 1;
    this.wearBattery(bat, weighted * BAT_CYCLE_WEAR * dcMul * this.wearK);
  }

  /**
   * Single-authority net electrical ledger (alternator + solar - chassis loads - camper appliances).
   * B7: Effective charge ceiling is permanently capped at `batteryCapShare(bat.cond)` (`max(0.10, cond)`).
   * Daytime alternator surplus charging into the battery is regulated to `ALT_CHARGE_PCT_MIN` (+0.8%/min),
   * while roof solar panels charge freely on top.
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
      this.dash.batteryCap = 0;
      this.dash.batteryCond = 0;
      this.dash.lightsOn = false;
      return false;
    }

    // Clamp charge within current permanent capacity ceiling first (handles unmigrated saves / external edits)
    let maxCharge = batteryCapShare(bat.cond);
    bat.fluids.charge = Math.max(0, Math.min(maxCharge, bat.fluids.charge ?? 0));

    // Sub-zero parked (< 0°C while engine off): cold self-discharge + B7 nighttime sub-zero durability wear (-1.5%/night at -10°C)
    if (!this.running && amb < 0 && stepDt > 0) {
      if ((bat.fluids.charge ?? 0) > 0) {
        bat.fluids.charge = Math.max(0, (bat.fluids.charge ?? 0) - (((0 - amb) * 0.0018 * this.wearK) / 3600) * stepDt);
      }
      if (sunEff <= 0.05) {
        const coldSev = Math.min(2, Math.max(0.5, -amb / 10));
        this.wearBattery(bat, (BAT_COLD_NIGHT_WEAR / BAT_COLD_NIGHT_S) * coldSev * stepDt * this.wearK);
        maxCharge = batteryCapShare(bat.cond);
      }
    }

    const c = Math.max(0, Math.min(maxCharge, bat.fluids.charge ?? 0));
    bat.fluids.charge = c;
    const cap = partDef(bat.part).battery!.kWh;
    const domeWanted = !!env.domeOn;
    const domeOnNow = domeWanted && (c > 0.001 || genW >= CEILING_W + baseNoDomeW);
    const baseW = baseNoDomeW + (domeOnNow ? CEILING_W : 0);

    // Regulated alternator charge acceptance (W at 1× scale equivalent to ALT_CHARGE_PCT_MIN = +0.8%/min); solar charges freely
    const altCapW = cap * ((ALT_CHARGE_PCT_MIN / 60) * ((3600 * 1000) / GAME));
    const deltaCharge = (netW: number, loadW: number): number => {
      if (stepDt <= 0) return 0;
      if (netW <= 0) return ((netW / 1000) * GAME * stepDt) / 3600 / cap;
      const altSurplusW = Math.max(0, altW - loadW);
      const solarSurplusW = Math.max(0, netW - altSurplusW);
      const effChargeW = Math.min(netW, Math.min(altSurplusW, altCapW) + solarSurplusW);
      return ((effChargeW / 1000) * GAME * stepDt) / 3600 / cap;
    };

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
        const dBase = deltaCharge(netBaseW, baseW);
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
            cAfterPartialLights = Math.min(maxCharge, Math.max(0, STARTER_KEEP + (1 - f) * dBase));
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
    const dChassis = deltaCharge(netChassisW, this.carLoadW);
    const dAll = deltaCharge(netAllW, this.carLoadW + appW);

    const commit = (rawNext: number): number => {
      let next = Math.min(maxCharge, Math.max(0, rawNext));
      bat.fluids.charge = next;
      if (next < c) {
        this.applyBatteryCycleWear(bat, c, next);
        next = Math.min(batteryCapShare(bat.cond), next);
        bat.fluids.charge = next;
      }
      this.dash.battery = next;
      this.dash.batteryCap = batteryCapShare(bat.cond);
      this.dash.batteryCond = Number.isFinite(bat.cond) ? Math.max(0, Math.min(1, bat.cond)) : 1;
      this.dash.lightsOn = this.lightsOn;
      return next;
    };

    if (cAfterPartialLights !== null) {
      const cNext = commit(cAfterPartialLights);
      this.applianceW = 0;
      if (appW > 0) this.applianceCut = true;
      else if (cNext >= STARTER_KEEP + 0.005 || (cNext >= STARTER_KEEP - 1e-9 && netChassisW > 0)) this.applianceCut = false;
      this.domeLit = domeWanted && (cNext > 0.001 || (domeOnNow && netChassisW >= 0));
      return appW <= 0 && (cNext > STARTER_KEEP || (cNext >= STARTER_KEEP - 1e-6 && netChassisW > 0));
    }

    if (appW <= 0) {
      const cNext = commit(c + dChassis);
      this.applianceW = 0;
      if (cNext >= STARTER_KEEP + 0.005 || (cNext >= STARTER_KEEP - 1e-9 && netChassisW > 0)) {
        this.applianceCut = false;
      }
      this.domeLit = domeWanted && (cNext > 0.001 || (domeOnNow && netChassisW >= 0));
      return cNext > STARTER_KEEP || (cNext >= STARTER_KEEP - 1e-6 && netChassisW > 0);
    }

    const cNextAll = Math.min(maxCharge, c + dAll);
    const hasMargin = maxCharge >= STARTER_KEEP - 1e-9 && cNextAll >= STARTER_KEEP - 1e-9 && !(stepDt === 0 && c <= STARTER_KEEP + 1e-9 && netAllW < 0);
    const ok = hasMargin && (!this.applianceCut || netAllW >= 0 || c >= STARTER_KEEP + 0.005);
    if (ok) {
      const cNext = commit(Math.max(STARTER_KEEP, cNextAll));
      this.applianceCut = false;
      this.applianceW = appW;
      this.domeLit = domeWanted && (cNext > 0.001 || (domeOnNow && netAllW >= 0));
      return true;
    }

    this.applianceCut = true;
    this.applianceW = 0;
    const cNext = commit(c + dChassis);
    this.domeLit = domeWanted && (cNext > 0.001 || (domeOnNow && netChassisW >= 0));
    return false;
  }

  /** whether the vehicle can light its interior dome light right now under the unified ledger */
  canLightDome(env?: Pick<ModEnv, 'sun'>): boolean {
    const bat = this.instOf('battery');
    if (!bat) return false;
    const charge = Math.max(0, Math.min(batteryCapShare(bat.cond), bat.fluids.charge ?? 0));
    if (charge > 0.001) return true;
    const genW = env ? this.liveGenW(env.sun) : this.altW + this.solarW;
    const otherLoadW = env ? this.chassisLoadKwNoDome() * 1000 : this.domeLit ? Math.max(0, this.carLoadW - CEILING_W) : this.carLoadW;
    return genW >= CEILING_W + otherLoadW;
  }

  /** whether the vehicle can power an appliance load of `watts` (0 = any surplus appliance power) right now */
  canPowerAppliance(watts = 0, env?: Pick<ModEnv, 'sun' | 'domeOn'>): boolean {
    const bat = this.instOf('battery');
    if (!bat) return false;
    const maxCharge = batteryCapShare(bat.cond);
    const charge = Math.max(0, Math.min(maxCharge, bat.fluids.charge ?? 0));
    if (maxCharge < STARTER_KEEP - 1e-6 || charge < STARTER_KEEP - 1e-6) return false;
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
    const charge = Math.max(0, Math.min(batteryCapShare(bi.cond), bi.fluids.charge ?? 0));
    return Math.max(0, (charge - STARTER_KEEP) / (1 - STARTER_KEEP));
  }

  /** live net power status line for appliance/fridge/hob cards */
  powerStatusLine(): { text: string; tone: 'ok' | 'info' | 'warn'; charge: number; netW: number } {
    const bi = this.instOf('battery');
    if (!bi) return { text: '车辆未装电瓶', tone: 'warn', charge: 0, netW: 0 };
    const maxCharge = batteryCapShare(bi.cond);
    const charge = Math.max(0, Math.min(maxCharge, bi.fluids.charge ?? 0));
    const cap = partDef(bi.part).battery!.kWh;
    const pct = Math.round(charge * 100);
    const capPct = Math.round(maxCharge * 100);
    const chargeLabel = capPct < 100 ? `电量 ${pct}%/${capPct}%` : `电量 ${pct}%`;
    const genW = this.altW + this.solarW;
    const drawW = this.carLoadW + this.applianceW;
    const netW = Math.round(genW - drawW);
    if (maxCharge < STARTER_KEEP) {
      return { text: `${chargeLabel} · 电瓶老化严重（上限低于 20%，请更换或使用电瓶维修包）`, tone: 'warn', charge, netW };
    }
    if (netW > 0) {
      const src = this.altW > 0 && this.solarW >= 10 ? '引擎+太阳能' : this.altW > 0 ? '引擎' : this.solarW > 0 ? '太阳能' : '供电';
      if (charge < STARTER_KEEP - 0.002) {
        return { text: `${chargeLabel} · 充电回升中 (+${netW.toLocaleString()} W ${src}，达 20% 恢复电器)`, tone: 'info', charge, netW };
      }
      return { text: `${chargeLabel} · 充电中 (+${netW.toLocaleString()} W ${src})`, tone: 'ok', charge, netW };
    }
    if (charge <= STARTER_KEEP + 0.002) {
      if (netW === 0 && this.applianceW > 0) {
        return { text: `${chargeLabel} · 供需平衡 (0 W)`, tone: 'info', charge, netW };
      }
      if (netW < 0) {
        return { text: `${chargeLabel} · 20% 打火保护（净耗 ${netW.toLocaleString()} W，请启引擎或晒太阳）`, tone: 'warn', charge, netW };
      }
      return { text: `${chargeLabel} · 20% 打火保护（请启引擎或晒太阳）`, tone: 'warn', charge, netW };
    }
    if (netW === 0) {
      return { text: `${chargeLabel} · 供需平衡 (0 W)`, tone: 'info', charge, netW };
    }
    const availKwh = Math.max(0, charge - STARTER_KEEP) * cap;
    const realMin = Math.max(1, Math.round((availKwh * 60000) / (Math.abs(netW) * GAME)));
    const timeStr = realMin >= 60 ? `${(realMin / 60).toFixed(1)} 小时` : `${realMin} 分`;
    return { text: `${chargeLabel} · 耗电中 (${netW.toLocaleString()} W，可撑 ${timeStr})`, tone: realMin < 15 ? 'warn' : 'info', charge, netW };
  }

  /** the appliances riding in it draw kw (at game scale) for dt seconds: true only when full headroom above 20% exists */
  drawAppliances(kw: number, dt: number): boolean {
    if (!Number.isFinite(kw) || !Number.isFinite(dt) || kw <= 0 || dt <= 0) return true;
    const bi = this.instOf('battery');
    if (!bi) return false;
    const maxCharge = batteryCapShare(bi.cond);
    const charge = Math.max(0, Math.min(maxCharge, bi.fluids.charge ?? 0));
    const cap = partDef(bi.part).battery!.kWh;
    const need = (kw * GAME * dt) / 3600 / cap;
    if (charge - STARTER_KEEP < need - 1e-9) return false;
    let nextCharge = Math.max(STARTER_KEEP, charge - need);
    bi.fluids.charge = nextCharge;
    if (nextCharge < charge) {
      this.applyBatteryCycleWear(bi, charge, nextCharge);
      nextCharge = Math.min(batteryCapShare(bi.cond), nextCharge);
      bi.fluids.charge = nextCharge;
    }
    this.dash.battery = nextCharge;
    this.dash.batteryCap = batteryCapShare(bi.cond);
    this.dash.batteryCond = Number.isFinite(bi.cond) ? Math.max(0, Math.min(1, bi.cond)) : 1;
    return true;
  }

  /** kWh out of the battery (negative = in); enforces permanent ceiling and applies cycle wear on discharge */
  private drain(kWh: number): void {
    const bi = this.instOf('battery');
    if (!bi) return;
    const maxCharge = batteryCapShare(bi.cond);
    const prevCharge = Math.max(0, Math.min(maxCharge, bi.fluids.charge ?? 0));
    const cap = partDef(bi.part).battery!.kWh;
    let nextCharge = Math.min(maxCharge, Math.max(0, prevCharge - kWh / 3600 / cap));
    bi.fluids.charge = nextCharge;
    if (nextCharge < prevCharge) {
      this.applyBatteryCycleWear(bi, prevCharge, nextCharge);
      nextCharge = Math.min(batteryCapShare(bi.cond), nextCharge);
      bi.fluids.charge = nextCharge;
    }
  }

  private burn(litres: number): void {
    const ti = this.instOf('fuelTank');
    if (!ti?.fluids.fuel) return;
    const total = mergeLegacyFuel(ti.fluids.fuel).petrol ?? 0;
    if (total <= 0) return;
    const rem = Math.max(0, total - litres);
    ti.fluids.fuel = rem > 1e-6 ? { [CANONICAL_FUEL]: rem } : {};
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

  /**
   * B9 gearbox & lever enforcement:
   *  - No gearbox: forced to N.
   *  - No gear lever: blocks R and P (stays in D with autoReverse disabled), but allows full automatic
   *    forward shifting (1 -> 2 -> 3 -> 4 -> 5) instead of locking in 1st gear.
   */
  private enforceGearbox(): void {
    const sim = this.sim;
    if (!sim) return;
    const gb = this.derived.gearbox?.gearbox;
    const missingLever = this.isMissingGearLever();
    // the simulation's convenience of picking R and D by itself needs a lever, a gearbox and a reverse gear
    sim.autoReverse = this.assistReverse && !!gb && gb.reverse > 0 && !missingLever;
    if (!this.derived.gearbox) {
      if (sim.selector !== 'N') sim.shift('N');
      return;
    }
    if (missingLever) {
      if (sim.selector !== 'D') {
        // Only engage D when not rolling backwards past VehicleSim's -1.4 m/s gate; otherwise drop cleanly to N without grinding
        if (sim.vForward > -1.4) sim.shift('D');
        else if (sim.selector !== 'N') sim.shift('N');
      }
      if (sim.manual) sim.setManual(false);
    }
  }

  /** update live ShiftState for smooth H-pattern dual-axis cockpit shifter animation (zero-alloc) */
  private syncShiftState(snap: boolean): void {
    const st = this.shiftState;
    const sim = this.sim;
    const gb = this.derived.gearbox?.gearbox;
    const gearCount = gb ? gb.ratios.length : 0;
    const sel: Selector = !gb || !sim ? 'N' : sim.selector;
    const gear = !gb || !sim ? 0 : sel === 'D' ? sim.gear : sel === 'R' ? -1 : 0;
    const hasLever = this.hasPart('gearLever');
    st.gearCount = gearCount;
    st.hasLever = hasLever;
    if (snap) {
      st.selector = sel;
      st.fromSelector = sel;
      st.gear = gear;
      st.fromGear = gear;
      st.progress = 1;
      st.shifting = false;
      st.duration = Math.max(0.18, this.derived.spec.gearbox.shiftTime);
      st.changedAt = this.simTime;
      this.dash.gear = st.gear;
      this.dash.selector = st.selector;
      this.dash.gearCount = st.gearCount;
      return;
    }
    if (sel !== st.selector || gear !== st.gear) {
      st.fromSelector = st.selector;
      st.fromGear = st.gear;
      st.selector = sel;
      st.gear = gear;
      st.duration = sim && sim.shiftTimer > 0.02 ? sim.shiftTimer : Math.max(0.18, this.derived.spec.gearbox.shiftTime);
      st.changedAt = this.simTime;
      st.progress = 0;
      st.shifting = true;
      st.seq++;
    } else if (st.progress < 1) {
      st.progress = Math.min(1, (this.simTime - st.changedAt) / Math.max(0.05, st.duration));
      st.shifting = st.progress < 1;
    }
    this.dash.gear = st.gear;
    this.dash.selector = st.selector;
    this.dash.gearCount = st.gearCount;
  }

  /** trigger a 2s diagnostic hint (limp cause or missing shifter warning) */
  private triggerDiag(kind: DiagHintKind): void {
    const hint = kind === 'limp' ? DIAG_LIMP : DIAG_NO_LEVER;
    this.diagHint = hint;
    this.diagHintT = DIAG_HINT_SHOW_S;
    this.dash.diagHint = hint;
    this.sayText(kind, hint.text, DIAG_HINT_SHOW_S);
  }

  /** B9 2s diagnostic hints when limping (full throttle stalled <= 26 km/h) or missing gear lever */
  private updateDiagnostics(sim: VehicleSim, stepDt: number, ei: PartInstance | null): void {
    this.limp = !!ei && ei.cond <= 0;
    this.missingGearLever = this.isMissingGearLever();
    if (!this.missingGearLever) {
      this.missingLeverAutoNotified = false;
      this.noLeverRevHoldT = 0;
      this.noLeverDriveHoldT = 0;
    }
    if (!this.running) {
      this.limpHoldT = 0;
      this.noLeverRevHoldT = 0;
      this.noLeverDriveHoldT = 0;
      return;
    }
    // 1. Limp mode cause after 2s full throttle stalled at crawl speed
    if (this.limp && sim.selector === 'D' && sim.throttle >= 0.8 && sim.brake < 0.1 && sim.parkBrake <= 0 && Math.abs(sim.kmh) <= LIMP_KMH + 2) {
      this.limpHoldT += stepDt;
      if (this.limpHoldT >= DIAG_HINT_HOLD_S && this.diagHintT <= 0 && this.diagCooldownT <= 0) {
        this.triggerDiag('limp');
        this.diagCooldownT = 6;
        this.limpHoldT = 0;
      }
    } else if (sim.throttle < 0.3 || !this.limp) {
      this.limpHoldT = 0;
    }
    // 2. Missing gear lever warning: holding S/brake at standstill for 2s trying to reverse, or first 2s drive-off
    if (this.missingGearLever) {
      if (Math.abs(sim.speed) < 0.6 && sim.brake >= 0.5 && sim.throttle < 0.05) {
        this.noLeverRevHoldT += stepDt;
        if (this.noLeverRevHoldT >= DIAG_HINT_HOLD_S && this.diagHintT <= 0 && this.diagCooldownT <= 0) {
          this.triggerDiag('no_gearlever');
          this.diagCooldownT = 6;
          this.noLeverRevHoldT = 0;
        }
      } else {
        this.noLeverRevHoldT = 0;
      }
      if (!this.missingLeverAutoNotified && sim.throttle >= 0.5 && sim.parkBrake <= 0) {
        this.noLeverDriveHoldT += stepDt;
        if (this.noLeverDriveHoldT >= DIAG_HINT_HOLD_S && this.diagHintT <= 0) {
          this.missingLeverAutoNotified = true;
          this.noLeverDriveHoldT = 0;
          this.triggerDiag('no_gearlever');
          this.diagCooldownT = Math.max(this.diagCooldownT, 4);
        }
      } else if (sim.throttle < 0.2) {
        this.noLeverDriveHoldT = 0;
      }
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
      const ed = this.derived.engine?.engine;
      const oilLow = !!ed && ed.oilL > 0 && (eiDrive.fluids.oilL ?? 0) < ed.oilL * 0.15;
      eiDrive.cond = Math.max(0, eiDrive.cond - ENGINE_WEAR_KM * (metres / 1000) * (oilLow ? OIL_LOW_WEAR_MUL : 1) * this.wearK);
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

  private sayText(code: string, text: Text, durationS = 4): void {
    this.message = { code, text };
    this.messageT = durationS;
    this.dash.message = this.message;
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
    dd.batteryCap = batteryCapOf(this.build);
    const bi = this.instOf('battery');
    dd.batteryCond = bi ? (Number.isFinite(bi.cond) ? Math.max(0, Math.min(1, bi.cond)) : 1) : 0;
    const ei = this.instOf('engine');
    const e = this.derived.engine?.engine;
    dd.oil = ei && e && e.oilL > 0 ? Math.min(1, (ei.fluids.oilL ?? 0) / e.oilL) : e ? 1 : 0;
    dd.running = this.running;
    dd.cranking = this.cranking;
    dd.gearLabel = !this.derived.gearbox ? 'N' : sim.selector === 'D' ? (sim.manual ? `M${sim.gear}` : `D${sim.gear}`) : sim.selector;
    dd.gear = this.shiftState.gear;
    dd.selector = this.shiftState.selector;
    dd.gearCount = this.shiftState.gearCount;
    dd.limp = this.limp;
    dd.missingGearLever = this.missingGearLever;
    dd.diagHint = this.diagHint;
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
