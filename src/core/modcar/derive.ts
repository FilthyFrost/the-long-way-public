/**
 * From parts to physics (docs/MODCAR.md §4): a frame and whatever is fitted to it become one VehicleSpec
 * for the existing simulation (src/core/vehicle/sim.ts), plus the per-wheel facts the systems hand the
 * simulation through SimMods (grip per surface, rolling resistance, radius differences, steering play).
 *
 * Called again after every fit or removal; VehicleSim.applySpec puts the result in force in place.
 */
import { RIM_GRIP, RIM_RR } from '../vehicle/mods';
import { rescaleSuspension, type SuspensionRef } from '../vehicle/rescale';
import { NO_ENGINE, type AxleSpec, type VehicleSpec } from '../vehicle/spec';
import { AXLE_CATS, stockBuild, stockTireFor } from './build';
import { frameDef, hubsOf } from './frames';
import { midHeight, partGeo } from './geo';
import { FUEL_BURN_SCALE, partDef } from './parts';
import { CANONICAL_FUEL, mergeLegacyFuel, type Build, type Category, type FrameDef, type MountDef, type PartDef, type PartInstance, type SuspensionStats, type V3 } from './types';

const G = 9.81;
export const DRIVER_KG = 75;
export const SURFACE_N = 7;
export const FUEL_KG_PER_L: Record<string, number> = { [CANONICAL_FUEL]: 0.74 };
/** a flat tyre keeps this share of its sidewall */
const FLAT_SIDEWALL = 0.45;
/** extra drag area for each panel missing on an enclosed body (m²) */
const OPEN_PANEL_DRAG = 0.04;

/** spec fields the physics line adds (docs/MODCAR.md §4, 物理实现说明); ignored by an older simulation */
export type ModAxleSpec = AxleSpec & { wheelRadius?: number };
export type ModVehicleSpec = Omit<VehicleSpec, 'front' | 'rear'> & {
  front: ModAxleSpec;
  rear: ModAxleSpec;
  balance?: VehicleSpec['balance'];
  absent?: VehicleSpec['absent'];
};

export interface DerivedWheel {
  hub: string;
  /** something on the hub */
  present: boolean;
  rim: string | null;
  tire: string | null;
  radius: number;
  width: number;
  /** grip multiplier per surface (tyre × tread × puncture), for SimMods.mu */
  grip: number[];
  /** rolling resistance multiplier, for SimMods.rr */
  rr: number;
  dual: boolean;
  flat: boolean;
  /** what the simulation is told is on the hub: 0 a tyre, 1 a bare rim, 2 nothing (SimMods.wheelFit) */
  fit: 0 | 1 | 2;
  /** how far a flat tyre squashes the corner (m): SimMods.radiusDrop */
  squash: number;
}

export interface Derived {
  spec: ModVehicleSpec;
  frame: FrameDef;
  /** in the simulation's wheel order: front left, front right, rear left, rear right (a motorcycle repeats each) */
  wheels: DerivedWheel[];
  mass: number;
  /** mass of loose/cargo loads riding in build.cargo (kg, included in mass) */
  readonly cargoMass: number;
  /** factory build mass for this frame (kg): overload tyre wear baseline */
  stockMass: number;
  /** centre of gravity in frame model space (at the modelled hub height) */
  cg: V3;
  /** how much higher than modelled the body rides on these wheels (m) */
  lift: number;
  /** each wheel's real size against its axle's radius (m, + = bigger): SimMods.radiusOffset */
  radiusOffset: number[];
  /** a flat tyre's squash per wheel (m): SimMods.radiusDrop */
  radiusDrop: number[];
  steerPlayRad: number;
  /** steady pull (rad of road-wheel angle, + = right): flat tyre or asymmetric front tread wear (0 on motorcycles) */
  steerPull: number;
  engine: PartDef | null;
  gearbox: PartDef | null;
  /** true when a gear lever is installed on the frame (forward gears still auto-shift without one; B9) */
  hasGearLever: boolean;
  fuelTankL: number;
  peakKw: number;
  peakRpm: number;
  peakNm: number;
  drag: number;
  /** how well the sides and the front take a hit (0…1) */
  armor: number;
  ram: number;
  /** 0 open … 1 closed (frame's cabin with its doors fitted) */
  enclosed: number;
}

interface Mass {
  m: number;
  p: V3;
}

/** how high above its mount point a part's own mass sits (m), by category */
const CG_UP: Partial<Record<PartDef['cat'], number>> = {
  suspension: 0.15,
  engine: 0.3,
  gearbox: 0.12,
  radiator: 0.25,
  battery: 0.1,
  fuelTank: 0.12,
  seat: 0.28,
  door: 0,
  roof: 0.08,
};

function fuelLitres(inst: PartInstance): number {
  return mergeLegacyFuel(inst.fluids.fuel).petrol ?? 0;
}

function fuelKg(inst: PartInstance): number {
  return fuelLitres(inst) * FUEL_KG_PER_L[CANONICAL_FUEL];
}

/** every mass in the vehicle with where it sits (frame model space): frame, parts, fluids and the driver */
/** a part's mass where it sits on its mount (an axle's set: half at each end) */
function partMasses(m: MountDef, inst: PartInstance, out: Mass[]): void {
  const p = partDef(inst.part);
  let kg = p.mass + fuelKg(inst) + (inst.fluids.oilL ?? 0) * 0.9 + (inst.fluids.coolantL ?? 0);
  for (const si of Object.values(inst.sub)) kg += partDef(si.part).mass;
  // the model's bounds say where its mass sits; without a model, a rule of thumb per category
  const up = midHeight(p.id) ?? CG_UP[p.cat] ?? 0;
  if (m.pair !== undefined) {
    out.push({ m: kg / 2, p: { x: m.pos.x, y: m.pos.y + up, z: m.pos.z - m.pair } });
    out.push({ m: kg / 2, p: { x: m.pos.x, y: m.pos.y + up, z: m.pos.z + m.pair } });
  } else out.push({ m: kg, p: { x: m.pos.x, y: m.pos.y + up, z: m.pos.z } });
}

/** the bare frame: its own mass, centre and inertia without the axles' factory parts */
interface Bare {
  mass: number;
  cg: V3;
  inertia: { roll: number; yaw: number; pitch: number };
}
const bareCache = new Map<string, Bare>();

/**
 * The frames were weighed with their factory suspension, brakes and differential on them (docs/MODCAR.md §22).
 * These are parts now, so the bare frame is what is left: its weight less theirs, its centre and its own inertia
 * moved to match — and a factory build weighs, balances and turns as it did.
 */
function bareOf(frame: FrameDef): Bare {
  let b = bareCache.get(frame.id);
  if (b) return b;
  const pts: Mass[] = [];
  const stock = stockBuild(frame.id);
  for (const m of frame.mounts) {
    const inst = stock.parts[m.id];
    if (inst && AXLE_CATS.has(m.cat)) partMasses(m, inst, pts);
  }
  const mA = pts.reduce((a, p) => a + p.m, 0);
  if (mA <= 0) b = { mass: frame.mass, cg: frame.cg, inertia: frame.inertia };
  else {
    const c = frame.cg;
    const mf = frame.mass - mA;
    const cg = {
      x: (frame.mass * c.x - pts.reduce((a, p) => a + p.m * p.p.x, 0)) / mf,
      y: (frame.mass * c.y - pts.reduce((a, p) => a + p.m * p.p.y, 0)) / mf,
      z: (frame.mass * c.z - pts.reduce((a, p) => a + p.m * p.p.z, 0)) / mf,
    };
    // (what the split gives the second moment about where the frame's mass was: the frame's own inertia gives it up)
    let roll = 0;
    let yaw = 0;
    let pitch = 0;
    const add = (m: number, p: V3): void => {
      const dx = p.x - c.x;
      const dy = p.y - c.y;
      const dz = p.z - c.z;
      roll += m * (dy * dy + dz * dz);
      yaw += m * (dx * dx + dz * dz);
      pitch += m * (dx * dx + dy * dy);
    };
    add(mf, cg);
    for (const p of pts) add(p.m, p.p);
    b = { mass: mf, cg, inertia: { roll: frame.inertia.roll - roll, yaw: frame.inertia.yaw - yaw, pitch: frame.inertia.pitch - pitch } };
  }
  bareCache.set(frame.id, b);
  return b;
}

function masses(build: Build, frame: FrameDef, withDriver: boolean): Mass[] {
  const bare = bareOf(frame);
  const out: Mass[] = [{ m: bare.mass, p: bare.cg }];
  for (const m of frame.mounts) {
    const inst = build.parts[m.id];
    if (inst) partMasses(m, inst, out);
  }
  if (withDriver) {
    const seat = frame.mounts.find((m) => m.driver) ?? frame.mounts.find((m) => m.cat === 'seat');
    if (seat) out.push({ m: DRIVER_KG, p: { x: seat.pos.x, y: seat.pos.y + 0.38, z: seat.pos.z } });
  }
  // what rides in it: a boot full of jerrycans, a bed with an engine in it
  for (const c of build.cargo ?? []) if (c.m > 0) out.push({ m: c.m, p: { x: c.x, y: c.y, z: c.z } });
  return out;
}

export interface MassProps {
  mass: number;
  cg: V3;
  inertia: { roll: number; yaw: number; pitch: number };
}

/** total mass, centre of gravity and principal inertias (point masses + the frame's own inertia) */
export function massProps(build: Build, withDriver = true): MassProps {
  const frame = frameDef(build.frame);
  const list = masses(build, frame, withDriver);
  let M = 0;
  let x = 0;
  let y = 0;
  let z = 0;
  for (const it of list) {
    M += it.m;
    x += it.m * it.p.x;
    y += it.m * it.p.y;
    z += it.m * it.p.z;
  }
  const cg = { x: x / M, y: y / M, z: z / M };
  const own = bareOf(frame).inertia;
  const I = { roll: own.roll, yaw: own.yaw, pitch: own.pitch };
  for (const it of list) {
    const dx = it.p.x - cg.x;
    const dy = it.p.y - cg.y;
    const dz = it.p.z - cg.z;
    I.roll += it.m * (dy * dy + dz * dz);
    I.yaw += it.m * (dx * dx + dz * dz);
    I.pitch += it.m * (dx * dx + dy * dy);
  }
  // the bare frame's inertia was given about its own centre; the point-mass sum above already moved it
  return { mass: M, cg, inertia: I };
}

/** progressive dry grip factor by tread (1 new → 1.00, 0.5 → ~0.82, 0.25 → ~0.70, 0 bald → 0.50) */
export function gripByTread(t: number): number {
  const c = Math.max(0, Math.min(1, Number.isFinite(t) ? t : 1));
  return 0.5 + 0.5 * Math.pow(c, 0.65);
}

/** progressive rolling resistance multiplier by tread (1 new → 1.00, 0 bald → 1.22) */
export function rrByTread(t: number): number {
  const c = Math.max(0, Math.min(1, Number.isFinite(t) ? t : 1));
  const d = 1 - c;
  return 1 + 0.22 * d * d;
}

/** a wheel on a hub: radius, width and how it grips (with what is on it, or not) */
export function wheelOn(build: Build, hub: MountDef): DerivedWheel {
  const inst = build.parts[hub.id];
  if (!inst) {
    // an empty hub: the simulation drops that corner onto the body (WheelFit.None); radius unused
    return { hub: hub.id, present: false, rim: null, tire: null, radius: 0, width: 0.05, grip: new Array(SURFACE_N).fill(1), rr: 1, dual: false, flat: false, fit: 2, squash: 0 };
  }
  const rim = partDef(inst.part).rim;
  if (!rim) throw new Error(`${inst.part} is on hub ${hub.id} but is not a rim`);
  const tInst = inst.sub.tire;
  const tire = tInst ? partDef(tInst.part).tire : undefined;
  const dual = rim.dual === true;
  if (!tire) {
    // a bare rim (the simulation applies RIM_GRIP / RIM_RR itself) or a wheel with its own rubber
    const bare = rim.tire;
    return {
      hub: hub.id,
      present: true,
      rim: inst.part,
      tire: null,
      radius: rim.radius,
      width: rim.width,
      grip: rim.grip.map((g) => (bare ? g / RIM_GRIP : g)),
      rr: bare ? rim.rr / RIM_RR : rim.rr,
      dual,
      flat: false,
      fit: bare ? 1 : 0,
      squash: 0,
    };
  }
  const flat = tInst?.flat === true;
  const tread = tInst?.tread ?? 1;
  // progressive grip & rolling resistance by tread; flat tyre collapses dry grip to 0.38x and spikes rr to 3.5x
  const rimMul = rim.gripMul ?? 1;
  const k = (flat ? 0.38 : gripByTread(tread)) * rimMul;
  return {
    hub: hub.id,
    present: true,
    rim: inst.part,
    tire: tInst?.part ?? null,
    radius: rim.radius + tire.sidewall * (rim.profile ?? 1),
    width: tire.width * (dual ? 1.7 : 1),
    grip: tire.grip.map((g) => g * k),
    rr: tire.rr * (flat ? 3.5 : rrByTread(tread)),
    dual,
    flat,
    fit: 0,
    squash: flat ? tire.sidewall * (1 - FLAT_SIDEWALL) : 0,
  };
}

/** the factory build's axle loads of a frame (N): the load its springs were tuned for */
const stockLoadCache = new Map<string, SuspensionRef>();
/** what the frame's suspension is tuned for: its factory build's mass, weight on the front, tyre sidewalls */
function stockLoads(frame: FrameDef): SuspensionRef {
  let l = stockLoadCache.get(frame.id);
  if (!l) {
    const b = stockBuild(frame.id);
    const mp = massProps(b, true);
    const hubs = hubsOf(frame);
    const xF = (hubs.fl.pos.x + hubs.fr.pos.x) / 2;
    const xR = (hubs.rl.pos.x + hubs.rr.pos.x) / 2;
    const wf = Math.min(0.92, Math.max(0.08, (mp.cg.x - xR) / (xF - xR)));
    const wall = (a: MountDef, c: MountDef): number => (wheelSidewall(wheelOn(b, a)) + wheelSidewall(wheelOn(b, c))) / 2;
    l = { mass: mp.mass, weightFront: wf, sidewall: [wall(hubs.fl, hubs.fr), wall(hubs.rl, hubs.rr)] };
    stockLoadCache.set(frame.id, l);
  }
  return l;
}

function lerpCurve(curve: [number, number][], rpm: number): number {
  if (rpm <= curve[0][0]) return curve[0][1];
  for (let i = 1; i < curve.length; i++) {
    const [r1, t1] = curve[i];
    if (rpm <= r1) {
      const [r0, t0] = curve[i - 1];
      return t0 + ((t1 - t0) * (rpm - r0)) / (r1 - r0);
    }
  }
  return curve[curve.length - 1][1];
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** the engine's full-load torque with the exhaust's and a spooled turbo's help */
export function boostedCurve(engine: PartDef, exhaust: PartDef | null, turbo: PartDef | null): [number, number][] {
  const e = engine.engine!;
  const ex = exhaust?.exhaust?.torque ?? 1;
  const tb = turbo?.turbo;
  const pts: [number, number][] = [];
  // resample so a turbo's ramp is described by enough points
  const r0 = e.curve[0][0];
  const r1 = e.curve[e.curve.length - 1][0];
  const n = 24;
  for (let i = 0; i <= n; i++) {
    const rpm = r0 + ((r1 - r0) * i) / n;
    let t = lerpCurve(e.curve, rpm) * ex;
    if (tb) t *= 1 + (tb.boost - 1) * smooth(tb.spoolRpm, tb.spoolRpm + 1200, rpm);
    pts.push([Math.round(rpm), Math.round(t * 10) / 10]);
  }
  pts[pts.length - 1][1] = 0;
  return pts;
}


/** how wide the tyres a frame left the works on are (m): what its arches were made for */
function stockWidth(frame: FrameDef): number {
  const t = stockTireFor(frame);
  return (t ? partDef(t).tire?.width : undefined) ?? 0.18;
}

/** a stock handbrake's pull on each of its wheels, as a share of the wheel's static load (VehicleSpec.handbrakeG) */
export const HANDBRAKE_G = 0.62;

/** an axle without its suspension: down on its rubber bump stops (stiff, short, little damping) */
const ON_STOPS: SuspensionStats = { spring: 5, damping: 1.5, travel: 0.3, antiRoll: 5, lift: 0 };
/** how far the body drops onto them, as a share of the frame's travel there */
const STOPS_DROP = 0.6;

/** the most what a vehicle carries lifts its centre of gravity: to this many times its height unladen */
export const CARGO_CG_RISE = 1.1;

export function derive(build: Build): Derived {
  const frame = frameDef(build.frame);
  const mp = massProps(build, true);
  const M = mp.mass;
  let cargoMass = 0;
  for (const c of build.cargo ?? []) if (c.m > 0) cargoMass += c.m;
  let cg = mp.cg;
  // what rides in it makes it heavier and slower, but lifts its centre of gravity by a tenth at most (docs/V3/plan/finish.md
  // §四.1): a roof rack piled high is a load to pull, not a car that falls over
  if (build.cargo?.length) {
    const most = massProps({ ...build, cargo: [] }, true).cg.y * CARGO_CG_RISE;
    if (cg.y > most) cg = { x: cg.x, y: most, z: cg.z };
  }
  const hubs = hubsOf(frame);
  const order = [hubs.fl, hubs.fr, hubs.rl, hubs.rr];
  const wheels = order.map((h) => wheelOn(build, h));
  const single = frame.balance === true;

  // an axle's radius is the mean of the wheels it has (an empty hub has none); each wheel's own size
  // goes to the simulation as an offset from it
  const axleR = (a: DerivedWheel, b: DerivedWheel): number => (a.present && b.present ? (a.radius + b.radius) / 2 : a.present ? a.radius : b.present ? b.radius : frame.hubRadius);
  const rF = axleR(wheels[0], wheels[1]);
  const rR = axleR(wheels[2], wheels[3]);
  const radiusOffset = wheels.map((w, i) => (w.present ? w.radius - (i < 2 ? rF : rR) : 0));
  const radiusDrop = wheels.map((w) => w.squash);
  const lift = (rF + rR) / 2 - frame.hubRadius;

  const xF = (hubs.fl.pos.x + hubs.fr.pos.x) / 2;
  const xR = (hubs.rl.pos.x + hubs.rr.pos.x) / 2;
  const wheelbase = xF - xR;
  const wf = Math.min(0.92, Math.max(0.08, (cg.x - xR) / wheelbase));
  const trackF = Math.abs(hubs.fr.pos.z - hubs.fl.pos.z);
  const trackR = Math.abs(hubs.rr.pos.z - hubs.rl.pos.z);

  const at = (id: string): PartDef | null => {
    const i = build.parts[id];
    return i ? partDef(i.part) : null;
  };
  const firstOf = (cat: PartDef['cat']): { def: PartDef; inst: PartInstance } | null => {
    for (const m of frame.mounts) {
      if (m.cat !== cat) continue;
      const inst = build.parts[m.id];
      if (inst) return { def: partDef(inst.part), inst };
    }
    return null;
  };
  const engine = firstOf('engine');
  const gearbox = firstOf('gearbox');
  const exhaust = firstOf('exhaust');
  const steering = firstOf('steering');
  const tank = firstOf('fuelTank');
  const lever = firstOf('gearLever');
  const handbrake = firstOf('handbrake');
  const turbo = engine?.inst.sub.turbo ? partDef(engine.inst.sub.turbo.part) : null;

  const sideF = (wheels[0].width + wheels[1].width) / 2;
  const sideR = (wheels[2].width + wheels[3].width) / 2;
  const wallF = (wheelSidewall(wheels[0]) + wheelSidewall(wheels[1])) / 2;
  const wallR = (wheelSidewall(wheels[2]) + wheelSidewall(wheels[3])) / 2;
  const muScale = (w: number): number => Math.min(1.25, Math.max(0.7, Math.pow(w / 0.175, 0.18)));
  const steerable = steering !== null;
  // the axles' own parts (docs/MODCAR.md §22): each one's springs and dampers, its brakes, the driven one's differential
  const onAxle = (cat: Category, front: boolean): { def: PartDef | null } | null => {
    const m = frame.mounts.find((x) => x.cat === cat && x.axle === (front ? 'front' : 'rear'));
    if (!m) return null;
    const inst = build.parts[m.id];
    return { def: inst ? partDef(inst.part) : null };
  };
  const suspOf = (front: boolean): SuspensionStats | null => {
    const a = onAxle('suspension', front);
    return a ? (a.def?.suspension ?? ON_STOPS) : null;
  };
  const liftOf = (front: boolean): number => {
    const su = suspOf(front);
    if (!su) return 0;
    return su === ON_STOPS ? -STOPS_DROP * (front ? frame.suspension.front : frame.suspension.rear).travel : su.lift;
  };
  const brakePower = (front: boolean): number => {
    const a = onAxle('brakes', front);
    return a ? (a.def?.brakes?.power ?? 0) : 1;
  };
  const pF = brakePower(true);
  const pR = brakePower(false);
  const bfront = frame.brakeFront;
  // (the factory's brakes on both axles: the frame's own figures, exactly)
  const stockBrakes = pF === 1 && pR === 1;
  const brakeK = stockBrakes ? 1 : bfront * pF + (1 - bfront) * pR;
  const shareF = stockBrakes || brakeK <= 0 ? bfront : (bfront * pF) / brakeK;
  const axle = (s: FrameDef['suspension']['front'], front: boolean): ModAxleSpec => {
    const hubL = front ? hubs.fl : hubs.rl;
    const hubR = front ? hubs.fr : hubs.rr;
    const wall = front ? wallF : wallR;
    const su = suspOf(front);
    const dp = onAxle('diff', front);
    const df = dp?.def?.diff;
    return {
      track: single ? 0 : front ? trackF : trackR,
      springHz: su ? s.springHz * Math.sqrt(su.spring) : s.springHz,
      dampingRatio: su ? (s.dampingRatio * su.damping) / Math.sqrt(su.spring) : s.dampingRatio,
      bumpScale: s.bumpScale,
      reboundScale: s.reboundScale,
      travel: su ? s.travel * su.travel : s.travel,
      antiRollRatio: su ? (s.antiRollRatio * su.antiRoll) / su.spring : s.antiRollRatio,
      // (a motorcycle's tyres are narrow by nature: no narrow-tyre discount on a single track)
      muScale: single ? 1 : muScale(front ? sideF : sideR),
      slipPeakDeg: s.slipPeakDeg * (0.85 + 1.2 * wall),
      brakeShare: front ? shareF : 1 - shareF,
      steerable: steerable && (hubL.steer === true || hubR.steer === true),
      // (a driven axle without its differential: the shaft turns, the wheels do not)
      driven: (hubL.driven === true || hubR.driven === true) && !(dp && !dp.def),
      handbrake: handbrake !== null && (hubL.handbrake === true || hubR.handbrake === true),
      wheelRadius: front ? rF : rR,
      ...(df ? { diff: { kind: df.kind, bias: df.bias } } : {}),
    };
  };

  // engine and gearbox (the systems keep a build without either from moving: rules.ts)
  const e = engine?.def.engine;
  const curve = engine ? boostedCurve(engine.def, exhaust?.def ?? null, turbo) : NO_ENGINE.curve;
  let peakKw = 0;
  let peakRpm = 0;
  let peakNm = 0;
  for (const [rpm, nm] of curve) {
    const kw = (nm * rpm * 2 * Math.PI) / 60 / 1000;
    if (kw > peakKw) {
      peakKw = kw;
      peakRpm = rpm;
    }
    if (nm > peakNm) peakNm = nm;
  }
  const redline = e?.redline ?? 1000;
  const idle = e?.idle ?? 800;
  const gb = gearbox?.def.gearbox;

  // drag: the frame, every part that sticks out, and open panels of a closed body
  let drag = frame.cdA;
  let armor = 0;
  let ram = 0;
  let openPanels = 0;
  let panelCount = 0;
  for (const m of frame.mounts) {
    const p = at(m.id);
    if (m.cat === 'door' || m.cat === 'hood' || m.cat === 'trunk') {
      panelCount++;
      if (!p) openPanels++;
    }
    if (!p) continue;
    drag += p.panel?.drag ?? p.bumper?.drag ?? p.roof?.drag ?? p.armor?.drag ?? 0;
    armor = Math.max(armor, p.panel?.armor ?? 0, p.armor?.armor ?? 0);
    ram = Math.max(ram, p.bumper?.ram ?? 0, p.roof?.ram ?? 0);
  }
  if (frame.enclosed > 0) drag += openPanels * OPEN_PANEL_DRAG;
  const doors = frame.mounts.filter((m) => m.cat === 'door');
  const doorsOn = doors.filter((m) => {
    const inst = build.parts[m.id];
    return !!inst && partDef(inst.part).panel?.style !== 'cage';
  }).length;
  const enclosed = frame.enclosed * (doors.length ? doorsOn / doors.length : 1);

  // body box (in the CG frame) grows with a ram or a plough
  const bf = at('bumperFront');
  const br = at('bumperRear');
  const frontX = frame.body.front + (bf ? (bf.bumper?.plow ? 0.3 : (bf.bumper?.ram ?? 0) > 0.5 ? 0.22 : 0.05) : 0);
  const rearX = frame.body.rear - (br ? 0.05 : 0);

  // the driver's eye: on the driver's seat, or where it would be
  const seatMount = frame.mounts.find((m) => m.driver) ?? frame.mounts.find((m) => m.cat === 'seat');
  const seat = seatMount ? at(seatMount.id) : null;
  // the seat model's EYE when it has one (game frame of the part), else the catalogue's numbers
  const geoEye = seat ? partGeo(seat.id)?.eye : undefined;
  const eyeUp = geoEye ? geoEye[1] : (seat?.seat?.eyeUp ?? 0.7);
  const eyeBack = geoEye ? -geoEye[0] : (seat?.seat?.eyeBack ?? 0);
  const eyeSide = geoEye ? (seatMount && seatMount.side > 0 ? -geoEye[2] : geoEye[2]) : 0;
  const eyeModel = seatMount ? { x: seatMount.pos.x - eyeBack, y: seatMount.pos.y + eyeUp, z: seatMount.pos.z + eyeSide } : { x: 0, y: 1.2, z: 0 };
  // on a tall seat (a toilet, an office chair) in a closed cab the head stops at the roof lining: one sits
  // hunched, the eye a hand below it
  if (!frame.balance && frame.enclosed > 0) eyeModel.y = Math.min(eyeModel.y, frame.body.top - 0.18);

  const st = steering?.def.steering;

  const spec: ModVehicleSpec = {
    // (one id per vehicle: its body is told from another of the same frame's in the world's solids)
    id: `modcar:${frame.id}:${build.uid}`,
    label: frame.name.zh,
    mass: M,
    wheelbase,
    weightFront: wf,
    cgHeight: cg.y + lift,
    wheelRadius: (rF + rR) / 2,
    inertia: mp.inertia,
    front: axle(frame.suspension.front, true),
    rear: axle(frame.suspension.rear, false),
    tire: { muLat: 0.9, muLong: 0.95, slideRatio: 0.85, loadSens: 0.12, relaxLen: 0.4 + 1.2 * ((wallF + wallR) / 2), minLatUnderLong: 0.3 },
    engine: { curve, idle, stall: Math.max(idle + 700, 0.4 * redline), redline, brakeNm: e?.brakeNm ?? 0 },
    gearbox: {
      ratios: gb ? [...gb.ratios] : [1],
      reverse: gb ? gb.reverse : 0,
      final: frame.finalDrive,
      efficiency: gb?.efficiency ?? 0.9,
      upRpm: [0.5 * redline, 0.93 * redline],
      downRpm: [0.28 * redline, 0.5 * redline],
      shiftTime: (gb?.shiftTime ?? 0.3) * (lever?.def.gearLever?.shift ?? 1),
    },
    // (stronger brakes than the factory's may stop harder than the frame's cap; none at all do not stop)
    brakes: { maxG: brakeK > 0 ? Math.min(1.1 * Math.max(1, brakeK), Math.max(0.2 * brakeK, (frame.brakeN * brakeK) / (M * G))) : 0 },
    aero: { cdA: drag },
    steering: {
      // tyres bigger or wider than the arches were made for rub at full lock: less of it
      maxDeg: single ? frame.steering.maxDeg : frame.steering.maxDeg * Math.max(0.45, 1 - 1.1 * (Math.max(0, rF - frame.hubRadius * 1.04) / frame.hubRadius + Math.max(0, sideF - stockWidth(frame) - 0.03) / 0.3)),
      ratio: st?.ratio ?? 1.5,
      rateLow: frame.steering.rateLow * (st?.rate ?? 1),
      rateHigh: frame.steering.rateHigh * (st?.rate ?? 1),
      // (a quick wheel answers sooner: its input filtered less; a lazy one, a ship's wheel, more)
      smoothTime: frame.steering.smoothTime / Math.max(0.5, Math.min(1.6, st?.rate ?? 1)),
      returnScale: frame.steering.returnScale,
      ackermann: frame.steering.ackermann,
      // (a quicker ratio turns the road wheels further for the same hand: full lock asks for more grip at speed)
      gripLimitG: frame.steering.gripLimitG * Math.max(0.6, Math.min(1.35, Math.pow(1.5 / (st?.ratio ?? 1.5), 0.6))),
      slipMarginDeg: frame.steering.slipMarginDeg,
    },
    body: {
      halfLength: (frontX - rearX) / 2,
      halfWidth: frame.body.halfWidth,
      bottom: frame.body.bottom - cg.y,
      top: frame.body.top - cg.y,
      centerX: (frontX + rearX) / 2 - cg.x,
    },
    eye: { x: eyeModel.x - cg.x, y: eyeModel.y - cg.y, z: eyeModel.z - cg.z },
    fuel: { tankL: tank?.def.fuelTank?.litres ?? 0, lPerKWh: e?.lPerKWh ?? 1.5 * FUEL_BURN_SCALE, idleLph: e?.idleLph ?? 0 },
  };
  if (single) spec.balance = { assist: 1 };
  // the axle radius follows the fitted wheels: an empty hub grinds on its drum at the frame's own scale
  spec.emptyHubRadius = 0.45 * frame.hubRadius;
  // springs: the frame's are tuned for its factory build; the same springs, dampers and bar under this
  // build's weight and tyres (a heavier build sinks, softer and less damped; tall sidewalls soften it)
  const stockRef = stockLoads(frame);
  const sprung = rescaleSuspension(spec as VehicleSpec, stockRef, [wallF, wallR]);
  spec.front = { ...spec.front, ...sprung.front, wheelRadius: spec.front.wheelRadius };
  spec.rear = { ...spec.rear, ...sprung.rear, wheelRadius: spec.rear.wheelRadius };
  // a lift kit, lowered springs, an axle down on its stops: the body that much higher or lower over it
  const liftF = liftOf(true);
  const liftR = liftOf(false);
  if (liftF !== 0 || liftR !== 0) {
    const atCg = liftR + (liftF - liftR) * wf;
    spec.cgHeight += atCg;
    spec.front = { ...spec.front, rideComp: (spec.front.rideComp ?? 0) + (liftF - atCg) };
    spec.rear = { ...spec.rear, rideComp: (spec.rear.rideComp ?? 0) + (liftR - atCg) };
  }
  // the handbrake's pull (a share of each rear wheel's static load): a stock cable lever brakes the rear on
  // asphalt and locks it on gravel and snow; a hydraulic drift lever locks it anywhere — the tail comes round
  if (handbrake) spec.handbrakeG = HANDBRAKE_G * (handbrake.def.handbrake?.strength ?? 1);
  // what is missing, for the physics (docs/MODCAR.md §3; the systems and rules say it in words)
  if (!engine || !gearbox || !steering || !handbrake) spec.absent = { engine: !engine, gearbox: !gearbox, steering: !steering, handbrake: !handbrake };

  // steady steering pull (+ = right): flat corner pulls towards the blown wheel; uneven front tread pulls gently towards the balder side; 0 on motorcycles
  let steerPull = 0;
  if (!single) {
    if (wheels[0].flat) steerPull -= 0.016;
    if (wheels[1].flat) steerPull += 0.016;
    if (wheels[2].flat) steerPull -= 0.005;
    if (wheels[3].flat) steerPull += 0.005;
    if (wheels[0].tire && wheels[1].tire && !wheels[0].flat && !wheels[1].flat) {
      const tFL = build.parts[hubs.fl.id]?.sub.tire?.tread;
      const tFR = build.parts[hubs.fr.id]?.sub.tire?.tread;
      const treadFL = typeof tFL === 'number' && Number.isFinite(tFL) ? tFL : 1;
      const treadFR = typeof tFR === 'number' && Number.isFinite(tFR) ? tFR : 1;
      steerPull += Math.max(-0.005, Math.min(0.005, (treadFL - treadFR) * 0.006));
    }
  }

  return {
    spec,
    frame,
    wheels,
    mass: M,
    cargoMass,
    stockMass: stockRef.mass,
    cg,
    lift,
    radiusOffset,
    radiusDrop,
    steerPlayRad: ((st?.playDeg ?? 0) * Math.PI) / 180,
    steerPull,
    engine: engine?.def ?? null,
    gearbox: gearbox?.def ?? null,
    hasGearLever: lever !== null,
    fuelTankL: tank?.def.fuelTank?.litres ?? 0,
    peakKw,
    peakRpm,
    peakNm,
    drag,
    armor,
    ram,
    enclosed,
  };
}

function wheelSidewall(w: DerivedWheel): number {
  if (!w.tire) return 0.02;
  const t = partDef(w.tire).tire;
  const profile = w.rim ? (partDef(w.rim).rim?.profile ?? 1) : 1;
  return (t?.sidewall ?? 0.12) * profile * (w.flat ? FLAT_SIDEWALL : 1);
}

/** litres of unified petrol in a build's tank (merges any legacy fuel keys losslessly) */
export function tankFuel(build: Build): { total: number; petrol: number } {
  const frame = frameDef(build.frame);
  const m = frame.mounts.find((mm) => mm.cat === 'fuelTank');
  const inst = m ? build.parts[m.id] : undefined;
  const petrol = mergeLegacyFuel(inst?.fluids.fuel).petrol ?? 0;
  return { total: petrol, petrol };
}

export { fuelLitres };
