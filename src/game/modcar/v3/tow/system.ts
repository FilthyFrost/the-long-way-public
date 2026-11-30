/**
 * Towing (docs/V3/plan/growth.md §六 2, J9d): a trailer (a frame with `towed`: the Tadpole) on a vehicle's tow hitch.
 *
 *  - Hitching: on foot at a trailer's coupling, a vehicle standing with its hitch ball within a metre of it, the left
 *    button held half a second — 长按 挂上 <the vehicle> — and it is on; held again there, 摘下挂车, and it stands on its
 *    jockey wheel where it is. Without a hitch on the vehicle near it, or none near, a press says why.
 *  - Towed, it follows: its coupling on the ball, its axle dragged along behind (the trailer's heading turns towards the
 *    ball, as a trailer's does: its axle cuts the corners), its wheels on the ground (the pitch from the ball's height,
 *    the roll from the ground under its two wheels), its wheels turning with the distance. It is posed, never driven:
 *    the vehicle feels its weight (CargoBay.extraLoads: a share at the hitch, the rest at its middle).
 *  - Left standing: on its jockey wheel, its coupling at its standing height, level with the ground under its wheels.
 *  - Kept: which trailer is on which vehicle (the save slice 'tow').
 */
import * as THREE from 'three';
import type { System } from '../../../../core/kernel/systems';
import type { SaveSlice } from '../../../../core/kernel/slices';
import { syncTireCond } from '../../../../core/modcar/build';
import type { CargoMass } from '../../../../core/modcar/cargo';
import { frameSize, HITCH_BALL } from '../../../../core/modcar/frames';
import { partDef } from '../../../../core/modcar/parts';
import { wearPerMetre } from '../../../../core/modcar/tyres';
import type { Text } from '../../../../core/modcar/types';
import { GroundSample } from '../../../../core/world/ground';
import { Push, pushOut, type Solid } from '../../../../core/world/solids';
import { TerrainPoint, type World } from '../../../../core/world/terrain';
import type { GameContext } from '../../kernel/context';
import type { GarageDevice } from '../../garageStub';
import type { ModVehicle } from '../../vehicle';

/** how near the hitch ball must be to the coupling to hitch (plan, m), and in height */
export const HITCH_REACH = 1.0;
const HITCH_RISE = 0.45;
/** the left button held this long (s) */
const HOLD_S = 0.5;
/** the share of a trailer's weight on the hitch (the rest carried as at the vehicle's middle) */
const TONGUE = 0.12;
/** the most a trailer pitches and rolls (rad) */
const MAX_TILT = 0.35;
/** the most it folds against what tows it (rad): its drawbar against the bumper — its box's corner would be next */
export const JACK = 1.05;

const T = (zh: string, en: string): Text => ({ zh, en });
const WHY_NO_WHEEL = T('挂车缺少车轮，无法拖挂', 'Trailer is missing a wheel');

const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _out = new THREE.Vector3();
const _axisY = new THREE.Vector3(0, 1, 0);
const _axisZ = new THREE.Vector3(0, 0, 1);
const _axisX = new THREE.Vector3(1, 0, 0);

/** true when every wheel mount on the trailer has a rim fitted (and a tyre whenever that rim requires one) */
export function trailerHasWheels(t: ModVehicle): boolean {
  const mounts = t.view.frame.mounts;
  let rims = 0;
  for (let i = 0; i < mounts.length; i++) {
    const m = mounts[i];
    if (m.cat !== 'rim') continue;
    rims++;
    const rim = t.build.parts[m.id];
    if (!rim) return false;
    const rd = partDef(rim.part).rim;
    if (rd?.tire && !rim.sub.tire) return false;
  }
  return rims > 0;
}

/** wheel track width across the trailer's rim mounts (zero alloc) */
function trailerTrack(t: ModVehicle): number {
  const mounts = t.view.frame.mounts;
  let count = 0;
  let z0 = 0;
  let z1 = 0;
  let sum = 0;
  for (let i = 0; i < mounts.length; i++) {
    const m = mounts[i];
    if (m.cat !== 'rim') continue;
    if (count === 0) z0 = m.pos.z;
    else if (count === 1) z1 = m.pos.z;
    sum += m.pos.z;
    count++;
  }
  if (count === 2) return Math.abs(z0 - z1) || 1.39;
  return Math.abs(sum) || 1.39;
}

/** a vehicle's hitch ball, in its frame (the hitch mount and the ball on it); null: no hitch on it */
export function hitchLocal(v: ModVehicle, out?: THREE.Vector3): THREE.Vector3 | null {
  const mounts = v.view.frame.mounts;
  for (let i = 0; i < mounts.length; i++) {
    const m = mounts[i];
    if (m.cat === 'hitch') {
      if (v.build.parts[m.id]?.part !== 'hitch_ball') return null;
      const dst = out ?? new THREE.Vector3();
      return dst.set(m.pos.x + HITCH_BALL.x, m.pos.y + HITCH_BALL.y, m.pos.z + HITCH_BALL.z);
    }
  }
  return null;
}

/** a pose (position, quaternion) as the sim keeps it */
interface PoseQ {
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
}

export interface FollowResult {
  ax: number;
  az: number;
  pose: PoseQ;
}

/** a vehicle's sim pose as it stands now */
function simPose(v: ModVehicle, out?: PoseQ): PoseQ {
  const s = v.sim;
  if (out) {
    out.x = s.px;
    out.y = s.py;
    out.z = s.pz;
    out.qx = s.qx;
    out.qy = s.qy;
    out.qz = s.qz;
    out.qw = s.qw;
    return out;
  }
  return { x: s.px, y: s.py, z: s.pz, qx: s.qx, qy: s.qy, qz: s.qz, qw: s.qw };
}

/**
 * A point of a vehicle's model (frame model space) in the world, through a sim pose: the simulation stands at the centre
 * of gravity, the model's origin −cg from it (carView placeModel)
 */
export function modelToWorld(v: ModVehicle, p: PoseQ, local: { x: number; y: number; z: number }, out: THREE.Vector3): THREE.Vector3 {
  const cg = v.sys.derived.cg;
  _q.set(p.qx, p.qy, p.qz, p.qw);
  return out.set(local.x - cg.x, local.y - cg.y, local.z - cg.z).applyQuaternion(_q).add(_v.set(p.x, p.y, p.z));
}

/**
 * The trailer's pose behind a hitch ball at H (world): its axle point A on the plan dragged along (kept: the follower,
 * `ax, az` its next; the pose's origin beside it by the coupling's lean on a camber),
 * its heading towards the ball, its height on the ground under its axle, its pitch so its coupling is on the ball, its
 * roll from the ground under its two wheels. Pure: `ground(x, z)` the ground's height.
 */
export function followPose(
  H: { x: number; y: number; z: number },
  A: { x: number; z: number },
  coupler: { x: number; y: number },
  track: number,
  ground: (x: number, z: number) => number,
  out?: FollowResult,
): FollowResult {
  let dx = H.x - A.x;
  let dz = H.z - A.z;
  const d = Math.hypot(dx, dz) || 1;
  dx /= d;
  dz /= d;
  const L = coupler.x;
  // heading: the sim's yaw turns +x towards −z
  const yaw = Math.atan2(-dz, dx);
  // (on the plan right of the heading (dx, dz) is (−dz, dx): the sim's +z body axis)
  const rx = -dz;
  const rz = dx;
  // the ground under its axle (first guess: the coupler's length behind the ball) and under each wheel
  let ax = H.x - dx * L;
  let az = H.z - dz * L;
  const gy = ground(ax, az);
  const gR = ground(ax + rx * (track / 2), az + rz * (track / 2));
  const gL = ground(ax - rx * (track / 2), az - rz * (track / 2));
  const rawRoll = Math.atan2(gL - gR, track);
  // (roll about its long axis: the right side down when it is positive)
  const roll = rawRoll < -MAX_TILT ? -MAX_TILT : rawRoll > MAX_TILT ? MAX_TILT : rawRoll;
  // the pitch that puts its coupling at the ball's height: (L, h·cos roll) turned by it — L·sinθ + c·cosθ = the rise
  const c = coupler.y * Math.cos(roll);
  const R = Math.hypot(L, c);
  const sinArg = (H.y - gy) / R;
  const rawPitch = Math.asin(sinArg < -1 ? -1 : sinArg > 1 ? 1 : sinArg) - Math.atan2(c, L);
  const pitch = rawPitch < -MAX_TILT ? -MAX_TILT : rawPitch > MAX_TILT ? MAX_TILT : rawPitch;
  // where its coupling then comes from its axle: ahead by L·cosθ − c·sinθ, to the right by h·sin roll — its axle put
  // back from the ball by that (the follower's point by the first only: the lean fed back would walk it sideways, frame
  // after frame, across a camber)
  const along = L * Math.cos(pitch) - c * Math.sin(pitch);
  const side = coupler.y * Math.sin(roll);
  ax = H.x - dx * along;
  az = H.z - dz * along;
  _q.setFromAxisAngle(_axisY, yaw);
  _q.multiply(_q2.setFromAxisAngle(_axisZ, pitch));
  _q.multiply(_q2.setFromAxisAngle(_axisX, roll));
  if (out) {
    out.ax = ax;
    out.az = az;
    const op = out.pose;
    op.x = ax - rx * side;
    op.y = gy;
    op.z = az - rz * side;
    op.qx = _q.x;
    op.qy = _q.y;
    op.qz = _q.z;
    op.qw = _q.w;
    return out;
  }
  return { ax, az, pose: { x: ax - rx * side, y: gy, z: az - rz * side, qx: _q.x, qy: _q.y, qz: _q.z, qw: _q.w } };
}

/** where a vehicle's hitch ball is in the world now (null: no hitch on it) */
export function ballOf(v: ModVehicle): { x: number; y: number; z: number } | null {
  const h = hitchLocal(v, _out);
  if (!h) return null;
  const p = modelToWorld(v, simPose(v), h, _out);
  return { x: p.x, y: p.y, z: p.z };
}

/** where a vehicle's model origin (on the ground under the middle of its wheels; a trailer's: under its axle) is now */
export function originOf(v: ModVehicle): { x: number; y: number; z: number } {
  const p = modelToWorld(v, simPose(v), { x: 0, y: 0, z: 0 }, _out);
  return { x: p.x, y: p.y, z: p.z };
}

/** where a trailer's coupling is in the world now (null: no trailer) */
export function couplerOf(t: ModVehicle): { x: number; y: number; z: number } | null {
  const f = t.view.frame.towed;
  if (!f) return null;
  const p = modelToWorld(t, simPose(t), { x: f.coupler.x, y: f.coupler.y, z: 0 }, _out);
  return { x: p.x, y: p.y, z: p.z };
}

interface Link {
  tow: ModVehicle;
  /** the axle point on the plan (the follower's) */
  ax: number;
  az: number;
  /** last weighed trailer total mass (bare + parts + cargo, kg) */
  lastMass: number;
}

export class Towing implements System<GameContext> {
  readonly id = 'tow';
  readonly budget = { cpuMs: 0.15 };
  private ctx: GameContext | null = null;
  private stepWorld: World | null = null;
  private readonly links = new Map<ModVehicle, Link>();
  /** the trailers stood on their jockey wheels already (posed once, then left alone) */
  private readonly stood = new Set<ModVehicle>();
  /** saved links waiting for their vehicles (trailer build uid → tow build uid) */
  private pending: [string, string][] = [];
  private readonly devices = new Map<ModVehicle, GarageDevice & { x: number; y: number; z: number }>();
  private readonly v = new THREE.Vector3();
  private readonly pose: PoseQ = { x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 };
  private readonly nearSolids: Solid[] = [];
  private readonly push = new Push();
  private readonly tmpA = new THREE.Vector3();
  private readonly tmpB = new THREE.Vector3();
  private readonly tmpQ = new THREE.Quaternion();
  private readonly hitchPt = new THREE.Vector3();
  private readonly terrainPt = new TerrainPoint();
  private readonly groundSample = new GroundSample();
  private readonly followA = { x: 0, z: 0 };
  private readonly followOut: FollowResult = { ax: 0, az: 0, pose: { x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 } };
  private readonly groundFn = (x: number, z: number): number => this.stepWorld?.heightAt(x, z) ?? 0;

  readonly slice: SaveSlice<{ links: [string, string][] }> = {
    id: 'tow',
    version: 1,
    snapshot: () => {
      const links: [string, string][] = [...this.links].map(([t, l]) => [t.build.uid, l.tow.build.uid]);
      return links.length || this.pending.length ? { links: [...links, ...this.pending] } : undefined;
    },
    restore: (data) => {
      this.pending = [...(data.links ?? [])];
    },
    clear: () => {
      this.pending = [];
      this.links.clear();
    },
  };

  init(ctx: GameContext): void {
    this.ctx = ctx;
    ctx.interact.add({ near: (at, r, out) => this.near(at, r, out) });
    ctx.cargo.extraLoads.push((v) => this.loadsOn(v));
    ctx.cargo.onWeigh?.push((v) => {
      const l = this.links.get(v);
      if (l) {
        l.lastMass = this.totalMassOf(v, ctx.cargo);
        ctx.cargo.weigh(l.tow);
      }
    });
  }

  /** single-counted trailer mass: bare frame + mounted parts + live cargo (zero alloc) */
  private totalMassOf(t: ModVehicle, cargo = this.ctx?.cargo): number {
    const derivedCargo = t.sys.derived.cargoMass ?? 0;
    const base = t.sys.derived.mass - derivedCargo;
    let cargoKg: number;
    if (typeof cargo?.loadOf === 'function') {
      cargoKg = cargo.loadOf(t);
    } else if (t.build.cargo) {
      cargoKg = 0;
      for (let i = 0; i < t.build.cargo.length; i++) cargoKg += t.build.cargo[i].m;
    } else {
      cargoKg = derivedCargo;
    }
    return base + cargoKg;
  }

  /** is this trailer on a vehicle, and which */
  towOf(trailer: ModVehicle): ModVehicle | null {
    return this.links.get(trailer)?.tow ?? null;
  }

  /** the trailer on this vehicle, if any */
  trailerOf(tow: ModVehicle): ModVehicle | null {
    for (const [t, l] of this.links) if (l.tow === tow) return t;
    return null;
  }

  /** hitched now (the harness's; the hold does the same) */
  hitch(trailer: ModVehicle, tow: ModVehicle): boolean {
    if (!trailer.view.frame.towed || !trailerHasWheels(trailer) || !hitchLocal(tow, this.tmpA) || this.trailerOf(tow) || this.links.has(trailer)) return false;
    this.ctx?.cargo.weigh(trailer);
    this.tmpA.set(0, 0, 0);
    const o = modelToWorld(trailer, simPose(trailer, this.pose), this.tmpA, this.tmpB);
    this.links.set(trailer, { tow, ax: o.x, az: o.z, lastMass: this.totalMassOf(trailer) });
    this.stood.delete(trailer);
    // (the chase view stands back over it)
    tow.chaseBack = frameSize(trailer.build.frame).length;
    this.ctx?.cargo.weigh(tow);
    this.ctx?.claimVehicle?.(trailer);
    return true;
  }

  /** unhitched: it stands where it is */
  unhitch(trailer: ModVehicle): boolean {
    const l = this.links.get(trailer);
    if (!l) return false;
    this.links.delete(trailer);
    l.tow.chaseBack = 0;
    this.ctx?.cargo.weigh(l.tow);
    this.stand(trailer);
    return true;
  }

  step(dt: number, ctx: GameContext): void {
    this.stepWorld = ctx.world;
    // (saved links back once both their vehicles are about)
    if (this.pending.length) {
      this.pending = this.pending.filter(([tu, vu]) => {
        const t = ctx.vehicles.find((x) => x.build.uid === tu);
        const v = ctx.vehicles.find((x) => x.build.uid === vu);
        if (!t || !v) return true;
        this.hitch(t, v);
        return false;
      });
    }
    for (let vi = 0; vi < ctx.vehicles.length; vi++) {
      const t = ctx.vehicles[vi];
      const f = t.view.frame.towed;
      if (!f) continue;
      const l = this.links.get(t);
      const hitch = l ? hitchLocal(l.tow, this.hitchPt) : null;
      if (!l || !ctx.vehicles.includes(l.tow) || !hitch) {
        if (l) this.unhitch(t);
        else if (!this.stood.has(t)) this.stand(t);
        t.view.lampsAs = null;
        continue;
      }
      if (!trailerHasWheels(t)) {
        this.unhitch(t);
        ctx.ui?.say?.('挂车缺少车轮，无法拖挂', 2.5);
        t.view.lampsAs = null;
        continue;
      }
      // keep towing vehicle load synchronized if trailer cargo or mounted parts changed
      const mNow = this.totalMassOf(t, ctx.cargo);
      if (Math.abs(mNow - l.lastMass) > 0.05) {
        l.lastMass = mNow;
        ctx.cargo.weigh(l.tow);
      }
      // (plugged into the one that pulls it: its tail lamps, brake lights, reversing lamps and hazards are that one's)
      t.view.lampsAs = l.tow.view.lampsNow;
      // the ball where the vehicle is drawn this frame (its interpolated pose, as its view will be)
      const alpha = l.tow === ctx.seated ? (ctx.renderAlpha ?? 1) : 1;
      l.tow.sim.renderPose(this.pose as never, alpha);
      const H = modelToWorld(l.tow, this.pose, hitch, this.v);
      const tr = trailerTrack(t);
      const wasX = l.ax;
      const wasZ = l.az;
      // (folded no further than its drawbar lets it: past JACK the follower turned back to it round the ball)
      const p = this.pose;
      const towYaw = Math.atan2(-2 * (p.qx * p.qz - p.qw * p.qy), 1 - 2 * (p.qy * p.qy + p.qz * p.qz));
      const ty = Math.atan2(-(H.z - l.az), H.x - l.ax);
      let rel = ty - towYaw;
      rel = Math.atan2(Math.sin(rel), Math.cos(rel));
      if (Math.abs(rel) > JACK) {
        const y = towYaw + Math.sign(rel) * JACK;
        const d = Math.hypot(H.x - l.ax, H.z - l.az);
        l.ax = H.x - Math.cos(y) * d;
        l.az = H.z + Math.sin(y) * d;
      }
      this.followA.x = l.ax;
      this.followA.z = l.az;
      let fp = followPose(H, this.followA, f.coupler, tr, this.groundFn, this.followOut);
      // world solid obstacle clearance on trailer body
      if (ctx.player?.solids) {
        const halfW = t.view.frame.body?.halfWidth ?? 0.85;
        const topH = t.view.frame.body?.top ?? 1.8;
        const gy = this.groundFn(fp.ax, fp.az);
        this.nearSolids.length = 0;
        ctx.player.solids.solidsNear(fp.ax, fp.az, halfW + 1.5, this.nearSolids);
        const selfTag = t.walkSolids ? t.walkSolids.prefix : `veh:${t.build.uid}:`;
        const towTag = l.tow.walkSolids ? l.tow.walkSolids.prefix : `veh:${l.tow.build.uid}:`;
        let curX = fp.ax;
        let curZ = fp.az;
        for (let si = 0; si < this.nearSolids.length; si++) {
          const s = this.nearSolids[si];
          if (s.floor) continue;
          if (s === t.solid?.solid || s === l.tow.solid?.solid) continue;
          if (s.tag && (s.tag.startsWith(selfTag) || s.tag.startsWith(towTag))) continue;
          if (s.y1 <= gy + 0.15 || s.y0 >= gy + topH) continue;
          if (pushOut(s, curX, curZ, halfW, this.push)) {
            curX = this.push.x;
            curZ = this.push.z;
          }
        }
        const impinge = Math.hypot(curX - fp.ax, curZ - fp.az);
        if (impinge > 1e-4) {
          const L = Math.max(0.5, f.coupler.x);
          const cdx = H.x - curX;
          const cdz = H.z - curZ;
          const cdist = Math.hypot(cdx, cdz);
          let candYaw = cdist > 1e-4 ? Math.atan2(-cdz, cdx) : towYaw;
          let candRel = candYaw - towYaw;
          candRel = Math.atan2(Math.sin(candRel), Math.cos(candRel));
          if (Math.abs(candRel) > JACK) {
            candYaw = towYaw + Math.sign(candRel) * JACK;
          }
          this.followA.x = H.x - Math.cos(candYaw) * L;
          this.followA.z = H.z + Math.sin(candYaw) * L;
          fp = followPose(H, this.followA, f.coupler, tr, this.groundFn, this.followOut);
          if (impinge > 0.04) {
            l.tow.sim.vx *= 0.92;
            l.tow.sim.vz *= 0.92;
          }
        }
      }
      l.ax = fp.ax;
      l.az = fp.az;
      const dist = Math.hypot(fp.ax - wasX, fp.az - wasZ);
      this.place(t, fp.pose, dt, dist);
      // distance-proportional trailer tire wear
      if (dist > 1e-4) {
        let surface = 0;
        if (ctx.world) {
          const w = ctx.world as typeof ctx.world & { surfaceAt?: (x: number, z: number) => number };
          if (typeof w.surfaceAt === 'function') {
            surface = w.surfaceAt(fp.ax, fp.az);
          } else if (typeof w.shape === 'function' && typeof w.surfaceOf === 'function') {
            w.shape(fp.ax, fp.az, this.terrainPt);
            surface = w.surfaceOf(this.terrainPt);
          } else if (typeof w.sample === 'function') {
            w.sample(fp.ax, fp.az, this.groundSample);
            surface = this.groundSample.surface;
          }
        }
        const loadK = Math.max(0.7, Math.min(2.5, mNow / 450));
        const mounts = t.view.frame.mounts;
        let blew = false;
        for (let mi = 0; mi < mounts.length; mi++) {
          const m = mounts[mi];
          if (m.cat !== 'rim') continue;
          const tyre = t.build.parts[m.id]?.sub.tire;
          if (!tyre) continue;
          const td = partDef(tyre.part).tire;
          if (!td) continue;
          if (!tyre.flat) {
            const wear = wearPerMetre(td, surface) * dist * loadK;
            const cur = tyre.tread ?? (Number.isFinite(tyre.cond) ? tyre.cond : 1);
            tyre.tread = Math.max(0, cur - wear);
            if (tyre.tread <= 0) {
              tyre.flat = true;
              blew = true;
            }
          }
          syncTireCond(tyre);
        }
        if (blew) ctx.ui?.say?.('挂车爆胎了！', 2.5);
      }
    }
  }

  /** set a trailer's sim to its model origin's pose (no interpolation: drawn as it is), its wheels turned by the distance it went */
  private place(t: ModVehicle, origin: PoseQ, dt: number, dist: number): void {
    const s = t.sim;
    // (the sim at the centre of gravity: the origin's pose moved by cg turned with it)
    const cg = t.sys.derived.cg;
    this.tmpQ.set(origin.qx, origin.qy, origin.qz, origin.qw);
    this.tmpA.set(cg.x, cg.y, cg.z).applyQuaternion(this.tmpQ);
    s.px = s.ppx = origin.x + this.tmpA.x;
    s.py = s.ppy = origin.y + this.tmpA.y;
    s.pz = s.ppz = origin.z + this.tmpA.z;
    s.qx = s.pqx = origin.qx;
    s.qy = s.pqy = origin.qy;
    s.qz = s.pqz = origin.qz;
    s.qw = s.pqw = origin.qw;
    const yaw = Math.atan2(-2 * (origin.qx * origin.qz - origin.qw * origin.qy), 1 - 2 * (origin.qy * origin.qy + origin.qz * origin.qz));
    s.vx = dt > 0 ? (dist / dt) * Math.cos(-yaw) : 0;
    s.speed = dt > 0 ? dist / dt : 0;
    for (let i = 0; i < s.wheels.length; i++) {
      const w = s.wheels[i];
      if (w.radius > 0.05) w.spin += dist / w.radius;
    }
    t.awake = 2;
  }

  /** a trailer left standing: on its jockey wheel, its coupling at its standing height, its heading as it is */
  private stand(t: ModVehicle): void {
    const world = this.stepWorld ?? this.ctx?.world ?? null;
    const f = t.view.frame.towed;
    if (!world || !f) return;
    this.stepWorld = world;
    const yaw = t.sim.yaw;
    const dx = Math.cos(yaw);
    const dz = -Math.sin(yaw);
    // (its axle on the plan: the model's origin under it)
    this.tmpA.set(0, 0, 0);
    const o = modelToWorld(t, simPose(t, this.pose), this.tmpA, this.tmpB);
    const ax = o.x;
    const az = o.z;
    const hx = ax + dx * f.coupler.x;
    const hz = az + dz * f.coupler.x;
    this.v.set(hx, world.heightAt(hx, hz) + f.standY, hz);
    this.followA.x = ax;
    this.followA.z = az;
    // (the follower from just behind: the heading kept)
    const fp = followPose(this.v, this.followA, f.coupler, trailerTrack(t), this.groundFn, this.followOut);
    this.place(t, fp.pose, 0, 0);
    this.stood.add(t);
  }

  /** what a trailer on this vehicle weighs on it: a share at the hitch, the rest as at the vehicle's middle */
  private loadsOn(v: ModVehicle): readonly CargoMass[] {
    const t = this.trailerOf(v);
    const h = t ? hitchLocal(v, this.tmpA) : null;
    if (!t || !h) return [];
    const m = this.totalMassOf(t);
    return [
      { m: m * TONGUE, x: h.x, y: h.y, z: h.z },
      { m: m * (1 - TONGUE), x: 0, y: 0.5, z: 0 },
    ];
  }

  /** the couplings near: each trailer's, to hitch or unhitch */
  private near(at: { x: number; z: number }, r: number, out: GarageDevice[]): void {
    const ctx = this.ctx;
    if (!ctx) return;
    for (let i = 0; i < ctx.vehicles.length; i++) {
      const t = ctx.vehicles[i];
      const f = t.view.frame.towed;
      if (!f) continue;
      this.tmpA.set(f.coupler.x, f.coupler.y + 0.06, 0);
      const c = modelToWorld(t, simPose(t, this.pose), this.tmpA, this.tmpB);
      if (Math.hypot(c.x - at.x, c.z - at.z) > r + 0.5) continue;
      let d = this.devices.get(t);
      if (!d) {
        d = this.deviceFor(t);
        this.devices.set(t, d);
      }
      d.x = c.x;
      d.y = c.y;
      d.z = c.z;
      out.push(d);
    }
  }

  /** the vehicle near a trailer's coupling with its ball in reach (null: none), or why not */
  private towNear(t: ModVehicle): { v: ModVehicle } | { why: Text } {
    if (!trailerHasWheels(t)) return { why: WHY_NO_WHEEL };
    const ctx = this.ctx!;
    const f = t.view.frame.towed!;
    this.tmpA.set(f.coupler.x, f.coupler.y, 0);
    const c = modelToWorld(t, simPose(t, this.pose), this.tmpA, this.tmpB);
    const cx = c.x;
    const cy = c.y;
    const cz = c.z;
    let best: ModVehicle | null = null;
    let bestD = Infinity;
    let without = false;
    // (a motorcycle rack in the hitch's place: no ball to hitch to — v3/moto-rack, J9e)
    let racked = false;
    for (let i = 0; i < ctx.vehicles.length; i++) {
      const v = ctx.vehicles[i];
      if (v === t || v.view.frame.towed || v.view.frame.balance) continue;
      const near = Math.hypot(v.sim.px - cx, v.sim.pz - cz) < 7;
      if (!near) continue;
      const h = hitchLocal(v, this.hitchPt);
      if (!h) {
        without = true;
        const mounts = v.view.frame.mounts;
        for (let mi = 0; mi < mounts.length; mi++) {
          if (mounts[mi].cat === 'hitch') {
            if (v.build.parts[mounts[mi].id]?.part === 'moto_rack') racked = true;
            break;
          }
        }
        continue;
      }
      const H = modelToWorld(v, simPose(v, this.pose), h, this.v);
      const dd = Math.hypot(H.x - cx, H.z - cz);
      if (dd < bestD && Math.abs(H.y - cy) < HITCH_RISE) {
        bestD = dd;
        best = v;
      }
    }
    if (best && bestD <= HITCH_REACH) {
      if (Math.abs(best.sim.kmh) > 1.5) return { why: T('先停车', 'Stop it first') };
      if (this.trailerOf(best)) return { why: T('那辆车已经挂着一节了', 'That one tows one already') };
      return { v: best };
    }
    if (best) return { why: T('把车倒到挂钩对着这儿', 'Back its hitch up to here') };
    return { why: racked ? T('挂钩座上装着摩托车架', 'A motorcycle rack is in its hitch') : without ? T('车上没有挂钩', 'No hitch on the car') : T('旁边没有车', 'No car near') };
  }

  private deviceFor(t: ModVehicle): GarageDevice & { x: number; y: number; z: number } {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this;
    let held = 0;
    return {
      id: `tow:${t.build.uid}`,
      x: 0,
      y: 0,
      z: 0,
      radius: 0.3,
      get word(): Text {
        const l = self.links.get(t);
        if (l) return T('摘下挂车', 'Unhitch');
        const n = self.towNear(t);
        return 'v' in n ? T(`挂上 ${n.v.view.frame.name.zh}`, `Hitch to the ${n.v.view.frame.name.en}`) : T('挂上', 'Hitch');
      },
      get why(): Text | null {
        if (self.links.get(t)) return null;
        const n = self.towNear(t);
        return 'why' in n ? n.why : null;
      },
      get state(): Text {
        const l = self.links.get(t);
        return l ? T(`挂在${l.tow.view.frame.name.zh}后面`, `On the ${l.tow.view.frame.name.en}`) : T('没挂着', 'Standing');
      },
      holdS: HOLD_S,
      holding(p: number): void {
        held = p;
      },
      use(): void {
        void held;
        if (self.links.get(t)) {
          self.unhitch(t);
          self.ctx?.sound('ratchet_done', 0.7);
          self.ctx?.ui.say('挂车摘下了', 1.8);
          return;
        }
        const n = self.towNear(t);
        if (!('v' in n)) return;
        if (self.hitch(t, n.v)) {
          self.ctx?.sound('ratchet_done', 0.9);
          self.ctx?.ui.say(`挂上了${n.v.view.frame.name.zh}`, 1.8);
        }
      },
    };
  }

  telemetry(): Record<string, unknown> {
    return { links: [...this.links].map(([t, l]) => `${t.build.uid}>${l.tow.build.uid}`), stood: this.stood.size, pending: this.pending.length };
  }
}
