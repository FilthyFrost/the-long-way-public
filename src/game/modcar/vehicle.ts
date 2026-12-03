/**
 * One ModCar vehicle in the game: its build and systems, its simulation and its view, and the body as
 * a solid for whoever walks round it. A vehicle nobody drives sleeps (is not simulated) once it has
 * settled, and wakes when a part goes on or comes off, or when someone gets in.
 */
import * as THREE from 'three';
import type { RenderCore } from '../render/core';
import { roofZoneOf, zonesOf, type CargoZone } from '../../core/modcar/cargo';
import { ambientHeatFloor, ModSystems, type ModEnv } from '../../core/modcar/systems';
import type { Build } from '../../core/modcar/types';
import { DECK } from '../../core/v3/nd/tapes';
import { WheelFit } from '../../core/vehicle/mods';
import { VehicleSim, type VehicleInput } from '../../core/vehicle/sim';
import type { VehicleSpec } from '../../core/vehicle/spec';
import type { Ground, GroundSample } from '../../core/world/ground';
import type { Solid, SolidSource } from '../../core/world/solids';
import { VehicleSolid } from '../../core/onfoot/vehicle';
import { VehicleWalkSolids } from '../../core/modcar/vehicleSolids';
import { CarView } from './carView';
import { FLOOR_STEP, INDOOR_FLOOR_STEP, isDriveFloor, overSolid, type FloorGround } from './floorGround';
import type { Carrier } from './loose';

function isFloorGround(g: Ground): g is FloorGround {
  return typeof (g as Partial<FloorGround>).sampleAt === 'function';
}

const IDLE: VehicleInput = { steer: 0, throttle: 0, brake: 0, handbrake: 0 };

const DOWN = new THREE.Vector3(0, -1, 0);

/** a mesh one can put a thing on: shown, and no ghost (the hologram of a part to come) */
export function visibleUp(o: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) {
    if (!p.visible || p.name.startsWith('ghost:')) return false;
  }
  return true;
}

/** a vehicle: its systems, its simulation, its view, its body as a solid; things put on it ride with it */
export class ModVehicle implements Carrier {
  readonly sys: ModSystems;
  readonly sim: VehicleSim;
  readonly view: CarView;
  readonly solid: VehicleSolid;
  /** composite walkable solids for on-foot movement (hollow interiors, steps, pickup beds, always-solid roofs) */
  readonly walkSolids: VehicleWalkSolids;
  /** seconds it keeps being simulated with nobody at the wheel */
  awake = 3;
  /** assist: with a driver in, the brakes hold the car once it has stopped */
  assistHold = true;
  /** the radio part is switched on, and the station it is on (radio.ts SONGS) */
  radioOn = false;
  radioSong = 0;
  /** the vehicle's own cabin dome light switched on (U) */
  domeOn = false;
  /** how much further back (m) the chase view stands behind it: what it tows (the tow system's) */
  chaseBack = 0;
  /**
   * The vehicle it rides on (a motorcycle on another's rack: v3/moto-rack, J9e): posed by that system, never its own
   * physics, nobody gets on it; null: on its own wheels
   */
  carriedBy: ModVehicle | null = null;
  /** knocks against solids already heard */
  knocksHeard = 0;
  /** blow-outs already heard (its systems count them) */
  burstsHeard = 0;
  /** flat-tyre shreds to bare rim already handled (its systems count them) */
  shredsHeard = 0;
  /** cached local anchors for EngineVfx (zero per-frame alloc) */
  private vfxAnchorCache: {
    exhaustUid: string;
    exhaustMeasured: boolean;
    engPos: { x: number; y: number; z: number };
    radPos: { x: number; y: number; z: number };
    hoodLocal: { y: number; halfZ: number } | null;
    exhaustPos: { x: number; y: number; z: number } | null;
    isRearEngine: boolean;
  } | null = null;

  constructor(
    core: RenderCore,
    build: Build,
    x: number,
    groundY: number,
    z: number,
    yaw: number,
    ground?: Ground,
  ) {
    this.sys = new ModSystems(build);
    this.sim = new VehicleSim(this.sys.derived.spec as VehicleSpec);
    // (with the ground, the body box starts clear of it whatever the wheels)
    this.sim.reset(x, groundY, z, yaw, ground);
    this.sim.setParkBrake(true);
    this.sys.bind(this.sim);
    this.view = new CarView(build, this.sys.derived);
    core.scene.add(this.view.root);
    this.solid = new VehicleSolid(this.sim);
    this.walkSolids = new VehicleWalkSolids(this);
    this.origin = core.origin;
    this.frameZones = zonesOf(this.view.frame.id);
    this.radioMountId = this.view.frame.mounts.find((m) => m.cat === 'radio')?.id ?? null;
  }

  get solidTag(): string {
    return this.walkSolids.prefix;
  }

  // ------------------------------------------------------------------ things put on it

  private readonly origin: { x: number; y: number; z: number };
  private readonly rayFrom = new THREE.Vector3();
  private readonly scratchModel = { x: 0, y: 0, z: 0 };
  private readonly scratchBasis = new Float64Array(9);
  private readonly envBuf: ModEnv = { ambientC: 15, dark: false, rain: 0, sun: 1 };
  private readonly frameZones: readonly CargoZone[];
  private readonly radioMountId: string | null;
  /** B5: underlying solid source wrapped by `floorFilter` so floor slabs under this vehicle never act as horizontal walls */
  private rawSolids: SolidSource | null = null;
  private readonly liftScratch: Solid[] = [];
  private activeFloorGround: FloorGround | null = null;
  /** B5: zero-alloc vehicle-aware ground proxy feeding pitched local wheel/chassis height at `(x, z)` to FloorGround.sampleAt */
  private readonly vehGround: Ground = {
    sample: (x: number, z: number, out: GroundSample): void => {
      const sim = this.sim;
      const b = this.scratchBasis;
      sim.basis(b);
      const dx = x - sim.px;
      const dz = z - sim.pz;
      // Project (x, z) onto pitched/rolled chassis plane clamped to the wheel span so uphill wheels on steep ramps keep true underside height without amplifying long bumper overhangs
      let minHx = 0;
      let maxHx = 0;
      let refY = -Infinity;
      for (let i = 0; i < sim.wheels.length; i++) {
        const w = sim.wheels[i];
        if (w.hx < minHx) minHx = w.hx;
        if (w.hx > maxHx) maxHx = w.hx;
        if (w.contact && w.cy > refY) refY = w.cy;
      }
      const rawX = dx * b[0] + dz * b[2];
      const localX = rawX < minHx ? minHx : rawX > maxHx ? maxHx : rawX;
      const localZ = dx * b[6] + dz * b[8];
      const cgBottom = sim.py + sim.spec.body.bottom;
      const localBottom = sim.py + b[1] * localX + b[4] * sim.spec.body.bottom + b[7] * localZ;
      const bodyBottom = Math.max(cgBottom, localBottom);
      if (refY === -Infinity) refY = sim.py + b[1] * localX - sim.spec.cgHeight + b[7] * localZ;
      this.activeFloorGround!.sampleAt(x, z, out, refY, bodyBottom);
    },
  };
  /** B5: zero-alloc solid filter ignoring floor slabs beneath wheels/chassis or along a connected garage ramp */
  private readonly floorFilter: SolidSource = {
    solidsNear: (x: number, z: number, r: number, out: Solid[]): void => {
      const raw = this.rawSolids;
      if (!raw) return;
      const start = out.length;
      raw.solidsNear(x, z, r, out);
      const bodyBottom = this.sim.py + this.sim.spec.body.bottom;
      const rampCap = bodyBottom + INDOOR_FLOOR_STEP;
      let rampMaxY = -Infinity;
      let onRamp = false;
      for (let i = start; i < out.length; i++) {
        const s = out[i];
        if (!s.floor || !s.tag.endsWith(':ramp') || s.y1 > rampCap) continue;
        if (s.y1 > rampMaxY) rampMaxY = s.y1;
        if (!onRamp && this.footprintOverSolid(s)) onRamp = true;
      }
      const connectedRampY = onRamp ? rampMaxY : -Infinity;
      let write = start;
      for (let i = start; i < out.length; i++) {
        const s = out[i];
        if (s.floor && this.shouldIgnoreFloorAsWall(s, connectedRampY)) continue;
        out[write++] = s;
      }
      out.length = write;
    },
  };

  get frame(): THREE.Object3D {
    return this.view.root;
  }

  private isPanelOpen(mount: string): boolean {
    return !this.build.parts[mount] || !this.view.hasPanel(mount) || this.view.panelOpen(mount) > 0.5;
  }

  private isZoneOpen(zone: CargoZone): boolean {
    const via = zone.via;
    if (!via || !via.length) return true;
    for (let i = 0; i < via.length; i++) {
      if (this.isPanelOpen(via[i])) return true;
    }
    return false;
  }

  private nearCargo(wx: number, wz: number, extra: number): boolean {
    const s = this.sim;
    const reach = s.spec.body.halfLength + Math.abs(s.spec.body.centerX) + 1.0 + extra;
    return Math.abs(wx - s.px) <= reach && Math.abs(wz - s.pz) <= reach;
  }

  private zoneContains(zone: CargoZone, m: { x: number; y: number; z: number }, margin: number, portal: boolean): boolean {
    const hm = margin > 0 ? Math.min(margin * 0.5, 0.04) : 0;
    let x0 = zone.x[0] - hm;
    let x1 = zone.x[1] + hm;
    let z0 = zone.z[0] - hm;
    let z1 = zone.z[1] + hm;
    const y0 = zone.floor - 0.1;
    let y1 = zone.id === 'roof' ? Math.min(zone.top, zone.floor + 0.9) + margin : zone.top + margin;
    if (portal && zone.via && zone.via.length > 0) {
      const body = this.view.frame.body;
      for (let i = 0; i < zone.via.length; i++) {
        const p = zone.via[i];
        if (!this.isPanelOpen(p)) continue;
        if (p === 'trunk') {
          x0 = Math.min(x0, body.rear - 0.16);
          if (zone.id === 'trunk') y1 = Math.max(y1, body.top + 0.12);
        } else if (p === 'door_RL' || p === 'door_FL') {
          z0 = Math.min(z0, -body.halfWidth - 0.16);
        } else if (p === 'door_RR' || p === 'door_FR' || p === 'door_side') {
          z1 = Math.max(z1, body.halfWidth + 0.16);
        }
      }
    }
    return m.x >= x0 && m.x <= x1 && m.z >= z0 && m.z <= z1 && m.y >= y0 && m.y <= y1;
  }

  /** open non-wall cargo zone containing world point (wx, wy, wz) (zero alloc) */
  openCargoZoneAt(wx: number, wy: number, wz: number, margin = 0, portal = false): CargoZone | null {
    if (this.carriedBy || !this.nearCargo(wx, wz, margin + (portal ? 0.5 : 0))) return null;
    const zones = this.frameZones;
    if (!zones.length) return null;
    const m = this.walkSolids.worldToModel(wx, wy, wz, this.scratchModel);
    for (let i = 0; i < zones.length; i++) {
      const z = zones[i];
      if (z.wall || z.walls || z.id === 'roof') continue;
      if (!this.isZoneOpen(z)) continue;
      if (this.zoneContains(z, m, margin, portal)) return z;
    }
    return null;
  }

  /** any non-wall cargo zone (compact or room, plus roof rack if mounted) containing world point (wx, wy, wz) (zero alloc) */
  anyCargoZoneAt(wx: number, wy: number, wz: number, margin = 0, allowClosed = true): CargoZone | null {
    if (this.carriedBy || !this.nearCargo(wx, wz, margin)) return null;
    const m = this.walkSolids.worldToModel(wx, wy, wz, this.scratchModel);
    const zones = this.frameZones;
    for (let i = 0; i < zones.length; i++) {
      const z = zones[i];
      if (z.wall) continue;
      if (!allowClosed && !this.isZoneOpen(z)) continue;
      if (this.zoneContains(z, m, margin, false)) return z;
    }
    const roof = roofZoneOf(this.view.frame.id);
    if (roof && roof.needs) {
      const on = this.build.parts[roof.needs.mount];
      if (on && roof.needs.parts.includes(on.part) && this.zoneContains(roof, m, margin, false)) return roof;
    }
    return null;
  }

  /** world-space floor height of `zone` at world (wx, wz) (zero alloc) */
  cargoZoneFloorAt(wx: number, wz: number, zone: CargoZone): number {
    const s = this.sim;
    const cg = this.sys.derived.cg;
    const approxY = s.py + (zone.floor - cg.y);
    const m = this.walkSolids.worldToModel(wx, approxY, wz, this.scratchModel);
    const b = this.scratchBasis;
    s.basis(b);
    const dx = m.x - cg.x;
    const dy = zone.floor - cg.y;
    const dz = m.z - cg.z;
    return s.py + b[1] * dx + b[4] * dy + b[7] * dz;
  }

  /** clamp world point (wx, wy, wz) slightly inward from `zone` edges into `out` (zero alloc) */
  clampToCargoZone(
    wx: number,
    wy: number,
    wz: number,
    zone: CargoZone,
    halfX: number,
    halfZ: number,
    out: { x: number; y: number; z: number },
  ): void {
    const m = this.walkSolids.worldToModel(wx, wy, wz, this.scratchModel);
    const gap = zone.walls ? 0.01 : 0.02;
    const spanX = zone.x[1] - zone.x[0];
    const spanZ = zone.z[1] - zone.z[0];
    const ix = Math.min(Math.max(0, halfX) + gap, Math.max(0, spanX * 0.5 - 0.01));
    const iz = Math.min(Math.max(0, halfZ) + gap, Math.max(0, spanZ * 0.5 - 0.01));
    const mx = Math.max(zone.x[0] + ix, Math.min(zone.x[1] - ix, m.x));
    const mz = Math.max(zone.z[0] + iz, Math.min(zone.z[1] - iz, m.z));
    const topLim = zone.id === 'roof' ? Math.min(zone.top, zone.floor + 0.9) : zone.top;
    const my = Math.max(zone.floor, Math.min(topLim - 0.02, m.y));
    const s = this.sim;
    const cg = this.sys.derived.cg;
    const b = this.scratchBasis;
    s.basis(b);
    const dx = mx - cg.x;
    const dy = my - cg.y;
    const dz = mz - cg.z;
    out.x = s.px + b[0] * dx + b[3] * dy + b[6] * dz;
    out.y = s.py + b[1] * dx + b[4] * dy + b[7] * dz;
    out.z = s.pz + b[2] * dx + b[5] * dy + b[8] * dz;
  }

  /** gently bounce/contain horizontal flight against `zone` interior walls/backrest (zero alloc) */
  containInCargoZone(
    wx: number,
    wy: number,
    wz: number,
    vx: number,
    vz: number,
    zone: CargoZone,
    out: { x: number; z: number; vx: number; vz: number },
  ): boolean {
    const m = this.walkSolids.worldToModel(wx, wy, wz, this.scratchModel);
    let mx = m.x;
    const my = m.y;
    let mz = m.z;
    const s = this.sim;
    const cg = this.sys.derived.cg;
    const b = this.scratchBasis;
    s.basis(b);
    let mvx = b[0] * vx + b[2] * vz;
    const mvy = b[3] * vx + b[5] * vz;
    let mvz = b[6] * vx + b[8] * vz;
    const padX = Math.min(0.04, (zone.x[1] - zone.x[0]) * 0.25);
    const padZ = Math.min(0.04, (zone.z[1] - zone.z[0]) * 0.25);
    let hit = false;
    if (mx <= zone.x[0] + padX && mvx < 0) {
      mx = zone.x[0] + padX;
      mvx = -mvx * 0.2;
      mvz *= 0.65;
      hit = true;
    } else if (mx >= zone.x[1] - padX && mvx > 0) {
      mx = zone.x[1] - padX;
      mvx = -mvx * 0.2;
      mvz *= 0.65;
      hit = true;
    }
    if (mz <= zone.z[0] + padZ && mvz < 0) {
      mz = zone.z[0] + padZ;
      mvz = -mvz * 0.2;
      mvx *= 0.65;
      hit = true;
    } else if (mz >= zone.z[1] - padZ && mvz > 0) {
      mz = zone.z[1] - padZ;
      mvz = -mvz * 0.2;
      mvx *= 0.65;
      hit = true;
    }
    if (!hit) return false;
    const dx = mx - cg.x;
    const dy = my - cg.y;
    const dz = mz - cg.z;
    out.x = s.px + b[0] * dx + b[3] * dy + b[6] * dz;
    out.z = s.pz + b[2] * dx + b[5] * dy + b[8] * dz;
    out.vx = b[0] * mvx + b[3] * mvy + b[6] * mvz;
    out.vz = b[2] * mvx + b[5] * mvy + b[8] * mvz;
    return true;
  }

  /**
   * The highest surface of the vehicle at (x, z) (world) not above `fromY`: its bed's floor, a seat, the
   * roof, the bonnet; a wall or a side it passes (things slide off those). Null where none of it is under
   * the point. One ray straight down over its own shapes (CarView.castShown: about 0.1 ms on a motorhome, where
   * three's ray over every face took 11 — docs/V3/plan/prompts.md §一).
   */
  surfaceAt(x: number, z: number, fromY: number): number | null {
    const s = this.sim;
    if (Math.hypot(x - s.px, z - s.pz) > s.spec.body.halfLength + 0.6) return null;
    const o = this.origin;
    const h = this.view.castShown(this.rayFrom.set(x - o.x, fromY - o.y, z - o.z), DOWN, 5, 0.55);
    return h ? h.point.y + o.y : null;
  }

  get build(): Build {
    return this.sys.build;
  }

  /** a part went on or came off: derive again, redraw, and let it settle on its new wheels */
  changed(): void {
    this.sys.rebuild();
    this.view.refresh(this.sys.derived);
    this.awake = 3;
  }

  /** preserve env fields (including deferPower & domeOn) while defaulting domeOn from vehicle state with zero allocations */
  private sysEnv(env: ModEnv): ModEnv {
    if (env.domeOn !== undefined) return env;
    const e = this.envBuf;
    e.ambientC = env.ambientC;
    e.dark = env.dark;
    e.rain = env.rain;
    e.wet = env.wet;
    e.sun = env.sun;
    e.surface = env.surface;
    e.hour = env.hour;
    e.hoodOpen = env.hoodOpen;
    e.domeOn = this.domeOn;
    e.deferPower = env.deferPower;
    return e;
  }

  /** B5: true if vehicle center or any wheel footprint lies horizontally over `s`. */
  private overFloorSolid(s: Solid): boolean {
    const sim = this.sim;
    if (overSolid(s, sim.px, sim.pz)) return true;
    const b = this.scratchBasis;
    sim.basis(b);
    for (let i = 0; i < sim.wheels.length; i++) {
      const w = sim.wheels[i];
      const wx = sim.px + b[0] * w.hx + b[3] * w.hy + b[6] * w.hz;
      const wz = sim.pz + b[2] * w.hx + b[5] * w.hy + b[8] * w.hz;
      if (overSolid(s, wx, wz)) return true;
    }
    return false;
  }

  /** B5: true if vehicle center, wheels, or front/rear bumper overhangs lie horizontally over `s` (for ramp-approach detection). */
  private footprintOverSolid(s: Solid): boolean {
    if (this.overFloorSolid(s)) return true;
    const sim = this.sim;
    const b = this.scratchBasis;
    const bd = sim.spec.body;
    const fx = b[0];
    const fz = b[2];
    const fOff = bd.centerX + bd.halfLength;
    const rOff = bd.centerX - bd.halfLength;
    if (overSolid(s, sim.px + fx * fOff, sim.pz + fz * fOff)) return true;
    if (overSolid(s, sim.px + fx * rOff, sim.pz + fz * rOff)) return true;
    return false;
  }

  /**
   * B5: true when a `floor: true` solid should be ignored as a horizontal wall obstacle for this vehicle:
   * - drivable `:ramp` slices within climbable height (never wall-block overhangs during forward/reverse/fast ramp climbing);
   * - directly beneath the vehicle's center or wheels (prevents sloped-garage & sunk cars from being ejected sideways);
   * - drivable apron/garage floor connected to a `:ramp` the vehicle footprint is actively climbing;
   * - procedural `:building` floor slabs (always surrounded by non-floor walls except at open gates/doors);
   * - or within steppable kerb clearance (`FLOOR_STEP`) of the vehicle's current supporting height.
   * Non-floor solids (walls, lift posts, doorway lintels) and high outdoor platforms (porches, jetties, docks, exposed apron sides)
   * remain solid horizontal barriers.
   */
  private shouldIgnoreFloorAsWall(s: Solid, connectedRampY: number): boolean {
    const sim = this.sim;
    const bodyBottom = sim.py + sim.spec.body.bottom;
    const drive = isDriveFloor(s);
    if (s.tag.endsWith(':ramp')) return s.y1 <= bodyBottom + INDOOR_FLOOR_STEP;
    if (this.overFloorSolid(s)) {
      const maxOver = drive ? bodyBottom + INDOOR_FLOOR_STEP : Math.max(bodyBottom + 0.18, sim.py + 0.15);
      if (s.y1 <= maxOver) return true;
    }
    if (drive && connectedRampY > -Infinity && s.y1 <= Math.min(connectedRampY + FLOOR_STEP, bodyBottom + INDOOR_FLOOR_STEP)) {
      return true;
    }
    if (s.tag.endsWith(':building') && s.y1 <= bodyBottom + INDOOR_FLOOR_STEP) return true;
    if (s.tag.endsWith(':prefab') && s.y1 - s.y0 < 0.08) return false;
    let wheelRef = -Infinity;
    for (let i = 0; i < sim.wheels.length; i++) {
      const w = sim.wheels[i];
      if (w.contact && w.cy > wheelRef) wheelRef = w.cy;
    }
    if (wheelRef === -Infinity) wheelRef = sim.py - sim.spec.cgHeight;
    const ceiling = drive ? Math.max(wheelRef + FLOOR_STEP, bodyBottom + 0.25) : wheelRef + FLOOR_STEP;
    return s.y1 <= ceiling;
  }

  /**
   * B5: Vertically lift this vehicle cleanly onto `floorY` if its chassis or wheels are sunk below `floorY`
   * (e.g. indoor garage spawn or legacy save migration). Preserves (x, z), yaw, handbrake, and cargo without sideways push.
   */
  liftAboveFloor(floorY: number): boolean {
    if (!Number.isFinite(floorY)) return false;
    const sim = this.sim;
    const bd = sim.spec.body;
    sim.basis(this.scratchBasis);
    const upright = this.scratchBasis[4] >= 0.5;
    const bodyBottom = sim.py + bd.bottom;
    const bodyRide = floorY - bd.bottom + 0.03;
    const nWheels = sim.wheels.length;
    let mounted = 0;
    let wheelRideSum = 0;
    let eqSum = 0;
    for (let i = 0; i < nWheels; i++) {
      const w = sim.wheels[i];
      if ((sim.mods.wheelFit[i] ?? w.fit) === WheelFit.None) {
        eqSum += bodyRide;
        continue;
      }
      mounted++;
      const rad = Math.max(0.08, w.baseRadius + (sim.mods.radiusOffset[i] ?? 0));
      const cornerRide = floorY - (w.hy - w.travel + w.staticComp - rad) + 0.03;
      wheelRideSum += cornerRide;
      eqSum += cornerRide;
    }
    const wheelRide = mounted > 0 ? wheelRideSum / mounted : bodyRide;
    const eqRide = nWheels > 0 ? eqSum / nWheels : bodyRide;
    const targetPy = upright ? Math.max(bodyRide, mounted >= nWheels ? wheelRide : eqRide) : floorY + Math.max(Math.abs(bd.bottom), Math.abs(bd.top)) + 0.05;
    const sunkBody = upright ? bodyBottom < floorY - 0.03 : sim.py < targetPy - 0.05;
    const sunkWheels = upright && mounted > 0 && sim.py < eqRide - 0.12;
    if (!sunkBody && !sunkWheels) return false;
    sim.py = targetPy;
    sim.ppy = targetPy;
    sim.vx = 0;
    sim.vy = 0;
    sim.vz = 0;
    sim.avx = 0;
    sim.avy = 0;
    sim.avz = 0;
    sim.speed = 0;
    sim.vForward = 0;
    for (let i = 0; i < nWheels; i++) {
      const w = sim.wheels[i];
      w.comp = w.staticComp;
      w.prevComp = w.staticComp;
      w.compRate = 0;
      if (w.contact && w.cy < floorY) w.cy = floorY;
    }
    this.awake = Math.max(this.awake, 3);
    return true;
  }

  /** B5: Before running physics on a stationary/slow vehicle, rescue it vertically if genuinely sunk inside a flat indoor floor slab (never on sloped `:ramp` slices). */
  private autoLiftIfSunk(): boolean {
    const raw = this.rawSolids;
    if (!raw) return false;
    const sim = this.sim;
    if (sim.speed > 0.6) return false;
    sim.basis(this.scratchBasis);
    if (this.scratchBasis[4] < 0.5) return false;
    const bodyBottom = sim.py + sim.spec.body.bottom;
    const near = this.liftScratch;
    near.length = 0;
    raw.solidsNear(sim.px, sim.pz, 0.5, near);
    let top = -Infinity;
    for (let i = 0; i < near.length; i++) {
      const s = near[i];
      if (!isDriveFloor(s) || s.tag.endsWith(':ramp') || s.y1 <= top || !overSolid(s, sim.px, sim.pz)) continue;
      if (s.y1 > bodyBottom + 0.14 && s.y1 - bodyBottom <= INDOOR_FLOOR_STEP) top = s.y1;
    }
    near.length = 0;
    if (top === -Infinity) return false;
    return this.liftAboveFloor(top);
  }

  /** step the simulation and the systems (input = the driver's, or none) */
  step(dt: number, ground: Ground, env: ModEnv, input: VehicleInput | null): void {
    const driven = input !== null;
    // a driver keeps a car still with the pedal (the assist does it for them); nobody at the wheel, only the handbrake (or P) does
    // (a motorcycle left standing is on its side stand and in gear: it does not roll off)
    this.sim.autoHold = (driven && this.assistHold) || (!driven && !!this.view.frame.balance);
    const rInst = this.radioMountId ? this.build.parts[this.radioMountId] : undefined;
    const rVol = rInst && Number.isFinite(rInst.vol) ? rInst.vol! : DECK.start;
    if (this.radioOn && (!rInst?.tape || rVol <= 0)) this.radioOn = false;
    this.sys.radioOn = this.radioOn;
    const sEnv = this.sysEnv(env);
    // (a trailer: posed behind what tows it, or standing on its jockey wheel — the tow system's, never its own physics;
    // a motorcycle on a rack: posed on it — the rack's)
    if (this.view.frame.towed || this.carriedBy) {
      this.sys.update(dt, sEnv);
      return;
    }
    // (left with its lights, dome light or radio on, it stays awake: they run the battery down)
    const passiveSys = this.sys.heat > ambientHeatFloor(env.ambientC) + 0.5 || this.sys.overheatLock || env.ambientC < 0 || (env.sun > 0.05 && this.sys.hasPart('roof'));
    if (!driven && this.awake <= 0 && !this.sys.running && !this.radioOn && !this.sys.lightsOn && !this.domeOn) {
      if (passiveSys) this.sys.update(dt, sEnv);
      return;
    }
    // B5: wrap vehicle solids so floor slabs underfoot never eject the car sideways, and lift legacy sunk cars first
    if (this.sim.solids && this.sim.solids !== this.floorFilter) {
      this.rawSolids = this.sim.solids;
      this.sim.solids = this.floorFilter;
    } else if (!this.sim.solids) {
      this.rawSolids = null;
    }
    this.autoLiftIfSunk();
    let stepGround = ground;
    if (isFloorGround(ground)) {
      this.activeFloorGround = ground;
      stepGround = this.vehGround;
    } else {
      this.activeFloorGround = null;
    }
    const n = this.sim.update(dt, input ?? IDLE, stepGround);
    this.sys.update(n * this.sim.h, sEnv);
    if (driven || this.sys.running || this.sim.speed > 0.05) this.awake = Math.max(this.awake, 1.5);
    else this.awake -= dt;
  }

  /** Cached local engine/radiator/hood/exhaust anchors for EngineVfx (zero per-frame alloc). */
  vfxAnchors(): {
    engPos: { x: number; y: number; z: number };
    radPos: { x: number; y: number; z: number };
    hoodLocal: { y: number; halfZ: number } | null;
    exhaustPos: { x: number; y: number; z: number } | null;
    isRearEngine: boolean;
  } | null {
    const mounts = this.view.frame.mounts;
    const engMount = mounts.find((m) => m.cat === 'engine');
    if (!engMount) return null;
    const exhMount = mounts.find((m) => m.cat === 'exhaust');
    const exhInst = exhMount ? this.build.parts[exhMount.id] : undefined;
    const exhUid = exhInst?.uid ?? '';
    let c = this.vfxAnchorCache;
    if (!c) {
      const radMount = mounts.find((m) => m.cat === 'radiator');
      const hoodMount = mounts.find((m) => m.id === 'hood');
      const isRearEngine = engMount.pos.x < 0;
      const halfZ = hoodMount?.fit ? Math.max(0.42, Math.min(0.76, hoodMount.fit[1] * 0.44)) : 0.54;
      c = {
        exhaustUid: '',
        exhaustMeasured: false,
        engPos: { x: engMount.pos.x, y: engMount.pos.y, z: engMount.pos.z },
        radPos: radMount ? { x: radMount.pos.x, y: radMount.pos.y, z: radMount.pos.z } : { x: engMount.pos.x, y: engMount.pos.y + 0.14, z: engMount.pos.z },
        hoodLocal: hoodMount ? { y: hoodMount.pos.y, halfZ } : null,
        exhaustPos: null,
        isRearEngine,
      };
      this.vfxAnchorCache = c;
    }
    if (!exhMount || !exhInst) {
      c.exhaustUid = '';
      c.exhaustMeasured = false;
      c.exhaustPos = null;
      return c;
    }
    if (c.exhaustUid !== exhUid || !c.exhaustMeasured) {
      c.exhaustUid = exhUid;
      const node = this.view.nodeOf(exhMount.id);
      if (node && node.children.length > 0) {
        this.view.model.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(node);
        if (!box.isEmpty()) {
          const inv = new THREE.Matrix4().copy(this.view.model.matrixWorld).invert();
          box.applyMatrix4(inv);
          const tallStack = box.max.y - box.min.y > 1.1;
          c.exhaustPos = tallStack
            ? { x: (box.min.x + box.max.x) * 0.5, y: box.max.y + 0.04, z: (box.min.z + box.max.z) * 0.5 }
            : { x: box.min.x - 0.04, y: (box.min.y + box.max.y) * 0.5, z: (box.min.z + box.max.z) * 0.5 };
          c.exhaustMeasured = true;
        }
      }
      if (!c.exhaustMeasured) {
        c.exhaustPos = {
          x: exhMount.pos.x - (c.isRearEngine ? 0.2 : 1.2),
          y: exhMount.pos.y,
          z: exhMount.pos.z,
        };
      }
    }
    return c;
  }
}

const LIFT_QUERY: Solid[] = [];

/**
 * B5 legacy save migration & indoor spawn helper:
 * If `v` sits over an indoor/garage `floor: true` slab (`:building`, `:apron`, `:ramp`, or wide `:prefab` ground slab)
 * and its chassis or wheels are sunk below the slab top, lifts it cleanly vertically onto the floor without sideways push.
 * Accepts an explicit `floorY: number`, a `FloorGround`, or any `SolidSource`.
 */
export function liftAboveFloor(v: ModVehicle, floorOrSource: number | FloorGround | SolidSource): boolean {
  if (typeof floorOrSource === 'number') return v.liftAboveFloor(floorOrSource);
  const sim = v.sim;
  const bodyBottom = sim.py + sim.spec.body.bottom;
  if ('driveFloorTop' in floorOrSource) {
    const top = floorOrSource.driveFloorTop(sim.px, sim.pz, bodyBottom + INDOOR_FLOOR_STEP);
    return Number.isFinite(top) && top > -Infinity ? v.liftAboveFloor(top) : false;
  }
  LIFT_QUERY.length = 0;
  floorOrSource.solidsNear(sim.px, sim.pz, 0.5, LIFT_QUERY);
  let top = -Infinity;
  for (let i = 0; i < LIFT_QUERY.length; i++) {
    const s = LIFT_QUERY[i];
    if (!isDriveFloor(s) || s.y1 <= top || !overSolid(s, sim.px, sim.pz)) continue;
    if (s.y1 - bodyBottom <= INDOOR_FLOOR_STEP) top = s.y1;
  }
  LIFT_QUERY.length = 0;
  return top > -Infinity ? v.liftAboveFloor(top) : false;
}
