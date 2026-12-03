/**
 * The controls in the cab (docs/MODCAR.md §5.1): in the driver's seat the mark finds the handbrake, the
 * key, the radio, the horn and the doors; a click works them (the key: hold to crank), exactly like their
 * keys. The parts move: the lever goes up, the key turns, and the gear lever leans with the gear the box is in —
 * the gearbox is an automatic, as Nomad Drive's are (no lever of theirs to work): the lever is the cab's look, never
 * marked, never worked (the player's word of 2026-11-27).
 *
 * From the other front seat (docs/V3/nodes/M1-interact.md) one reaches what lies between the seats and beside
 * one — the handbrake, the radio, the door on one's own side — and from either front seat the mark finds the
 * other one: a click moves one over. Q held gets one out (docs/V3/plan/growth.md J1: E is gone).
 *
 * What the middle of the view is on is what is marked, as Nomad Drive's one ray from the eye does it: each control
 * is met by a shape of its own — the small ones (the handbrake, the key, the radio) by their own box as they stand, a
 * centimetre larger all round; the wheel, a door, the other seat by their own meshes — and the nearest one the ray
 * meets is the one, unless anything else of the vehicle (the dashboard, a pillar, one's own seat) stands in front of
 * it by more than its skin's grace. A seat's big box never stands over the lever beside it, nor the wheel's over the
 * key behind it.
 */
import type { Action } from './hudItems';
import * as THREE from 'three';
import { partDef } from '../../core/modcar/parts';
import type { Selector } from '../../core/vehicle/sim';
import { nearestMarked } from './aim';
import type { MountDef } from '../../core/modcar/types';
import type { ItemCard } from './itemInfo';
import type { Loose, LooseThings } from './loose';
import { carryOfLoose, heldName, heldOf } from './player';
import type { ModUI } from './ui';
import type { ModVehicle } from './vehicle';

/**
 * Verified clip-free angular envelope (rad) for floor gear levers (`gl_stock`, `gl_short`) across all 13 car/truck
 * frames (`tools/blender/parts/cockpit.py`): `LEVER.rotation.x` (lateral left/right) within ±0.28 rad and
 * `LEVER.rotation.z` (fore/aft: negative = forward, positive = rearward) within ±0.38 rad.
 * `gl_foot` (moto) stays strictly 1-axis `LEVER.rotation.z` ONLY (`rx === 0`).
 */
export const SHIFTER_LIMITS = { maxRx: 0.28, maxRz: 0.38 } as const;

/** Live posed shifter telemetry for debug inspection & Wave 4D screenshots */
export interface ShifterPose {
  readonly rx: number;
  readonly rz: number;
  readonly mode: 'h' | 'foot';
  readonly partId: string;
  readonly selector: Selector;
  readonly gear: number;
  readonly shifting: boolean;
  readonly progress: number;
}

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * Target 2-axis H-pattern gate pose `(rx, rz)` in radians for floor gear levers (`gl_stock` / `gl_short`):
 *   - `rx < 0`: left lane (1st / 2nd), `rx = 0`: center lane (N / 3rd / 4th), `rx > 0`: right lane (5th / R / P)
 *   - `rz < 0`: forward throw (1st / 3rd / 5th / P), `rz = 0`: neutral cross-gate, `rz > 0`: rear throw (2nd / 4th / R)
 * All gates stay strictly inside `SHIFTER_LIMITS` (`±0.28` × `±0.38` rad).
 */
export function shifterGatePose(selector: Selector, gear: number): { rx: number; rz: number } {
  if (selector === 'P') return { rx: 0.26, rz: -0.36 };
  if (selector === 'R') return { rx: 0.24, rz: 0.32 };
  if (selector === 'N' || !Number.isFinite(gear) || gear <= 0) return { rx: 0, rz: 0 };
  const g = Math.max(1, Math.round(gear));
  if (g === 1) return { rx: -0.22, rz: -0.32 };
  if (g === 2) return { rx: -0.22, rz: 0.32 };
  if (g === 3) return { rx: 0, rz: -0.32 };
  if (g === 4) return { rx: 0, rz: 0.32 };
  if (g === 5) return { rx: 0.22, rz: -0.32 };
  return { rx: 0.22, rz: 0.32 };
}

/**
 * Evaluate a smooth 2-axis H-pattern shift trajectory from `(fromRx, fromRz)` to `(toRx, toRz)` at `t ∈ [0, 1]`.
 * Same-lane shifts (e.g. `1→2`, `3→4`) glide straight along `rz` through neutral; cross-lane shifts
 * (e.g. `2→3`, `4→5`, `P→D1`, `1→R`) travel cleanly out to the neutral cross-gate (`rz = 0`), slide laterally
 * across neutral with C1-continuous quadratic corner fillets, and push into the target gear gate.
 */
export function evalHPatternPose(
  fromRx: number,
  fromRz: number,
  toRx: number,
  toRz: number,
  t: number,
  out: { rx: number; rz: number } = { rx: 0, rz: 0 },
): { rx: number; rz: number } {
  const fRx = Number.isFinite(fromRx) ? fromRx : 0;
  const fRz = Number.isFinite(fromRz) ? fromRz : 0;
  const tRx = Number.isFinite(toRx) ? toRx : 0;
  const tRz = Number.isFinite(toRz) ? toRz : 0;
  const u = clamp01(Number.isFinite(t) ? t : 1);
  const s = u * u * (3 - 2 * u);
  const dx = tRx - fRx;
  let rx: number;
  let rz: number;
  if (Math.abs(dx) < 1e-4) {
    rx = fRx + dx * s;
    rz = fRz + (tRz - fRz) * s;
  } else {
    const l1 = Math.abs(fRz);
    const l2 = Math.abs(dx);
    const l3 = Math.abs(tRz);
    const total = l1 + l2 + l3;
    if (total < 1e-6) {
      rx = tRx;
      rz = tRz;
    } else {
      const sx = dx > 0 ? 1 : -1;
      const sz0 = fRz > 0 ? 1 : fRz < 0 ? -1 : 0;
      const sz1 = tRz > 0 ? 1 : tRz < 0 ? -1 : 0;
      const r1 = l1 > 1e-4 && l2 > 1e-4 ? Math.min(0.055, l1 * 0.35, l2 * 0.35) : 0;
      const r2 = l2 > 1e-4 && l3 > 1e-4 ? Math.min(0.055, l2 * 0.35, l3 * 0.35) : 0;
      const d = s * total;
      if (d <= l1 - r1 && l1 > 1e-4) {
        rx = fRx;
        rz = fRz - sz0 * d;
      } else if (r1 > 0 && d < l1 + r1) {
        const k = (d - (l1 - r1)) / (2 * r1);
        const omt = 1 - k;
        rx = fRx + sx * r1 * k * k;
        rz = sz0 * r1 * omt * omt;
      } else if (d <= l1 + l2 - r2) {
        rx = fRx + sx * (d - l1);
        rz = 0;
      } else if (r2 > 0 && d < l1 + l2 + r2) {
        const k = (d - (l1 + l2 - r2)) / (2 * r2);
        const omt = 1 - k;
        rx = tRx - sx * r2 * omt * omt;
        rz = sz1 * r2 * k * k;
      } else {
        rx = tRx;
        rz = sz1 * Math.min(l3, Math.max(0, d - l1 - l2));
      }
    }
  }
  out.rx = clamp(rx, -SHIFTER_LIMITS.maxRx, SHIFTER_LIMITS.maxRx);
  out.rz = clamp(rz, -SHIFTER_LIMITS.maxRz, SHIFTER_LIMITS.maxRz);
  return out;
}

/**
 * Evaluate 1-axis motorcycle foot shifter (`gl_foot`) toe-tap deflection about local Z only (rad).
 * `dir > 0` lifts the toe peg upward (upshift); `dir < 0` presses down (downshift); returns cleanly to 0.
 */
export function evalFootShifterAngle(dir: number, t: number): number {
  if (!Number.isFinite(dir) || dir === 0) return 0;
  const u = clamp01(Number.isFinite(t) ? t : 1);
  if (u >= 1) return 0;
  const peak = 0.26;
  const attack = 0.28;
  const env = u <= attack ? Math.sin((u / attack) * (Math.PI * 0.5)) : Math.pow(1 - (u - attack) / (1 - attack), 1.6);
  return clamp(dir * peak * env, -SHIFTER_LIMITS.maxRz, SHIFTER_LIMITS.maxRz);
}

interface ShifterAnim {
  vehUid: string;
  partId: string;
  node: THREE.Object3D | null;
  mode: 'h' | 'foot';
  curRx: number;
  curRz: number;
  startRx: number;
  startRz: number;
  targetRx: number;
  targetRz: number;
  targetSel: Selector;
  targetGear: number;
  t: number;
  duration: number;
  footDir: number;
  footStartRz: number;
  lastSeq: number;
}

/** what the mark finds from the driver's seat (gear lever is decorative; steering wheel is not horn — H or horn pad is) */
const CONTROL_CATS = new Set(['handbrake', 'ignition', 'radio', 'horn', 'door']);
/** what one reaches from the passenger's seat: the handbrake and the radio between the seats, the door beside one */
const PASSENGER_CATS = new Set(['handbrake', 'radio', 'door']);
/** the small controls, met on their own box (their own frame's, CONTROL_PAD larger) rather than their meshes alone */
const BOXED_CATS = new Set(['handbrake', 'ignition', 'radio']);
/** how much larger than it is all round a small control's box is (m): forgiving box for handbrake, key and radio */
export const CONTROL_PAD = 0.025;
/** how far behind the first thing the ray meets a control may be met and still be the one (m) */
export const SKIN_GRACE = 0.05;
/** the hands' reach from a seat (m from the eye) */
export const SEAT_REACH = 1.45;
/** extended reach from a seat to a bus-style entry door (`door_side`) on frames with no front side doors (e.g. Camel) */
export const BUS_DOOR_REACH = 2.8;

/** true when `m` is a bus-style `door_side` on a frame that has no front cab doors (`door_FL` / `door_FR`) */
export function isBusSideDoor(v: ModVehicle, m: MountDef): boolean {
  if (m.cat !== 'door' || m.id !== 'door_side') return false;
  const mounts = v.view.frame.mounts;
  for (let i = 0; i < mounts.length; i++) {
    const x = mounts[i];
    if (x.cat === 'door' && (x.id.endsWith('FL') || x.id.endsWith('FR'))) return false;
  }
  return true;
}

/** cockpit ray reach for a mount from a seat (bus driver pneumatic control reaches `door_side` across the stairwell) */
export function cockpitReach(v: ModVehicle, m: MountDef): number {
  return isBusSideDoor(v, m) ? BUS_DOOR_REACH : SEAT_REACH;
}

/** which front seat one sits in */
export type FrontSeat = 'driver' | 'pass';

/**
 * The other front seat of a frame: the seat across the cab from the driver's, about level with it (none on a
 * motorcycle, or where nothing stands across from the driver).
 */
export function passengerSeat(v: ModVehicle): MountDef | null {
  if (v.view.frame.balance) return null;
  const mounts = v.view.frame.mounts;
  const d = mounts.find((m) => m.driver);
  if (!d) return null;
  let best: MountDef | null = null;
  let bd = 0.45;
  for (const m of mounts) {
    if (m.cat !== 'seat' || m === d || m.driver) continue;
    // (across the cab: the other side of the middle, about as far out, about as far forward)
    if (Math.sign(m.pos.z) === Math.sign(d.pos.z) || Math.abs(m.pos.z) < 0.15) continue;
    const off = Math.abs(m.pos.x - d.pos.x) + Math.abs(Math.abs(m.pos.z) - Math.abs(d.pos.z));
    if (off < bd) {
      bd = off;
      best = m;
    }
  }
  return best;
}

/** the seat one sits in, as a mount */
export function seatMount(v: ModVehicle, seat: FrontSeat): MountDef | null {
  return seat === 'pass' ? passengerSeat(v) : (v.view.frame.mounts.find((m) => m.driver) ?? null);
}

/** a door one gets out by from a seat: the one beside it (and a motorhome's side door, the cab open to it) */
export function ownDoor(id: string, seat: FrontSeat): boolean {
  return id === 'door_side' || id.endsWith(seat === 'pass' ? 'FR' : 'FL');
}

/**
 * A system's own way with a control in the cab (docs/ND/PLAN.md: the tape deck): asked first while the mark is on a
 * mount it claims — its words in place of the control's own, the buttons and the wheel its own when it takes them.
 */
export interface CockpitUse {
  claims(v: ModVehicle, m: MountDef): boolean;
  /** its words for the control (in place of the control's own) */
  actions(v: ModVehicle, m: MountDef): Action[];
  /** optional info card shown while aimed (e.g. tape deck status card) */
  card?(v: ModVehicle, m: MountDef): ItemCard | null;
  /** the button went down on it (right: the right button); true: taken */
  press?(v: ModVehicle, m: MountDef, right: boolean): boolean;
  /** the buttons went up */
  release?(v: ModVehicle): void;
  /** the wheel turned over it; true: taken */
  wheel?(v: ModVehicle, m: MountDef, delta: number): boolean;
  /** hold progress ring 0..1 while holding on this control; <0 or omitted: none */
  ring?(v: ModVehicle, m: MountDef): number;
}

export interface CockpitHost {
  readonly ui: ModUI;
  readonly origin: { x: number; y: number; z: number };
  sound(name: string, gain?: number, mount?: string): void;
  getOut(force?: boolean): void;
  /** which front seat one sits in */
  readonly seatAt: FrontSeat;
  /** looking back from the seat into a living space one may step back into (docs/V3/nodes/M2-rv.md) */
  aftReady(v: ModVehicle): boolean;
  /** the key turned on a vehicle a system's rule keeps from starting (the Turtle's roof up): its why flashed, true */
  blockedStart?(v: ModVehicle): boolean;
  /** a door/panel was opened or shut from inside the cab (triggers driving cargo solidification on close) */
  panelOpened?(v: ModVehicle, mount: string, open: boolean): void;
  /** loose things in the world (for direct seated pickup of small items riding inside the cab) */
  readonly loose?: LooseThings;
  /** pick up a loose item directly into the player's hands; returns true if any part was taken */
  takeLoose?(l: Loose): boolean;
}

export class Cockpit {
  aimed: MountDef | null = null;
  /** the mark is on the other front seat (aimed is that seat): LMB moves one over */
  aimedSeat = false;
  /** looking back into the living space behind the seats, nothing else under the mark: LMB steps back into it */
  aimedAft = false;
  /** small loose item riding inside the cab under the mark (dashboard / passenger seat) */
  aimedLoose: Loose | null = null;
  /** info card returned by the currently aimed CockpitUse (e.g. tape deck status) */
  aimCard: ItemCard | null = null;
  /** the key held down through a click on it */
  private cranking = false;
  private readonly eye = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private readonly worldEye = new THREE.Vector3();
  private readonly hits: { t: MountDef; d: number }[] = [];
  private pickVeh: ModVehicle | null = null;
  private readonly smallCabLoose = (l: Loose): boolean =>
    l.riding?.on === this.pickVeh && !l.device && !l.shut && carryOfLoose(l) === 'small';

  constructor(private readonly host: CockpitHost) {}

  clearLoose(): void {
    this.aimedLoose = null;
    this.aimCard = null;
  }

  /** a mount the hands reach from the seat one sits in: a control there, one's own door, the other front seat */
  private reaches(v: ModVehicle, m: MountDef, seat: FrontSeat, other: MountDef | null): boolean {
    if (!v.build.parts[m.id]) return false;
    if (m === other) return true;
    if (!CONTROL_CATS.has(m.cat) || (seat === 'pass' && !PASSENGER_CATS.has(m.cat))) return false;
    // (only one's own doors from the seat)
    return m.cat !== 'door' || ownDoor(m.id, seat);
  }

  /** what the camera's middle is on, among the cab's controls (the module's comment: Nomad Drive's one ray) */
  pick(v: ModVehicle, cam: THREE.PerspectiveCamera): MountDef | null {
    cam.updateMatrixWorld();
    const eye = cam.getWorldPosition(this.eye);
    const dir = cam.getWorldDirection(this.dir);
    const seat = this.host.seatAt;
    const other = seatMount(v, seat === 'pass' ? 'driver' : 'pass');
    const hits = this.hits;
    hits.length = 0;
    let otherDist = Infinity;
    let maxReach = SEAT_REACH;
    for (const m of v.view.frame.mounts) {
      if (!this.reaches(v, m, seat, other)) continue;
      const reach = cockpitReach(v, m);
      const d = BOXED_CATS.has(m.cat) ? v.view.boxCast(m.id, eye, dir, CONTROL_PAD, reach) : v.view.castOn(m.id, eye, dir, reach);
      if (d !== null) {
        hits.push({ t: m, d });
        if (d > maxReach) maxReach = d;
        if (m === other) otherDist = d;
      }
    }
    // (what of the vehicle the ray meets first of all: the dashboard, a pillar, one's own seat in front of a control hide it)
    const surfDist = hits.length || this.host.loose ? (v.view.castShown(eye, dir, maxReach)?.dist ?? null) : null;
    let best = hits.length ? nearestMarked(hits, surfDist, SKIN_GRACE) : null;
    hits.length = 0;
    this.aimedLoose = null;
    // When no control in CONTROL_CATS was hit (either nothing hit, or only the other seat behind an item sitting on it),
    // allow picking up reachable small loose items riding inside this vehicle (dashboard / passenger seat).
    if ((best === null || best === other) && this.host.loose) {
      const o = this.host.origin;
      this.worldEye.set(eye.x + o.x, eye.y + o.y, eye.z + o.z);
      this.pickVeh = v;
      const hit = this.host.loose.pick(this.worldEye, dir, SEAT_REACH, this.smallCabLoose);
      this.pickVeh = null;
      if (hit && hit.dist <= (surfDist ?? Infinity) + 0.03 && (best === null || hit.dist < otherDist - 0.005)) {
        this.aimedLoose = hit.loose;
        best = null;
      }
    }
    this.aimedSeat = best !== null && best === other;
    return best;
  }

  /** the systems' own ways with the controls (CockpitUse): the first that claims the one aimed at has it */
  readonly uses: CockpitUse[] = [];

  private useFor(v: ModVehicle, m: MountDef | null): CockpitUse | null {
    if (!m || this.aimedSeat) return null;
    for (const u of this.uses) if (u.claims(v, m)) return u;
    return null;
  }

  /** the wheel over what is aimed at: true when a system's control took it */
  wheel(v: ModVehicle, delta: number): boolean {
    const m = this.aimed;
    return !!(m && this.useFor(v, m)?.wheel?.(v, m, delta));
  }

  update(dt: number, v: ModVehicle, cam: THREE.PerspectiveCamera, cockpit: boolean): void {
    if (cockpit) {
      this.aimed = this.pick(v, cam);
    } else {
      this.aimed = null;
      this.aimedSeat = false;
      this.aimedLoose = null;
      this.aimCard = null;
    }
    const ui = this.host.ui;
    const m = this.aimed;
    const acts: Action[] = [];
    this.aimCard = null;
    if (m) {
      const name = partDef(v.build.parts[m.id].part).name[ui.lang];
      const s = v.sim;
      const use = this.useFor(v, m);
      let ring = -1;
      if (this.aimedSeat) acts.push({ keys: ['LMB'], text: this.host.seatAt === 'pass' ? '坐到驾驶座' : '坐到副驾驶' });
      else if (use) {
        acts.push(...use.actions(v, m));
        ring = use.ring?.(v, m) ?? -1;
        this.aimCard = use.card?.(v, m) ?? null;
      } else if (m.cat === 'handbrake') acts.push({ keys: ['LMB'], text: `${s.parkBrake > 0 ? '松开' : '拉起'} <b>${name}</b>` });
      else if (m.cat === 'ignition') acts.push(v.sys.running ? { keys: ['LMB'], text: `熄火 <b>${name}</b>` } : { keys: ['LMB'], hold: true, text: `打火 <b>${name}</b>` });
      else if (m.cat === 'horn' || m.cat === 'steering') acts.push({ keys: ['LMB'], hold: true, text: '按喇叭' });
      else if (m.cat === 'door') {
        const open = v.view.panelOpen(m.id);
        acts.push({ keys: ['LMB'], text: open > 0.5 ? '关门' : '开门' });
        if (open >= 0.45) acts.push({ keys: ['Q'], hold: true, text: '下车' });
      }
      ui.prompt(true, '', ring);
    } else if (cockpit && this.aimedLoose) {
      acts.push({ keys: ['LMB'], text: `拿起 <b>${heldName(heldOf(this.aimedLoose))}</b>` });
      ui.prompt(true, '', -1);
    } else ui.prompt(cockpit, '', -1);
    this.aimedAft = cockpit && !m && !this.aimedLoose && this.host.aftReady(v);
    if (this.aimedAft) acts.push({ keys: ['LMB'], text: '到车厢里' });
    ui.items.showActions(acts);
    // the parts that move
    this.pose(v, dt);
    if (this.cranking && !v.sys.cranking && !v.sys.running) this.cranking = false;
  }

  /** a click (or the button down) on what is aimed at; right = true for the right button */
  press(v: ModVehicle, right: boolean): boolean {
    const m = this.aimed;
    if (!m) {
      if (!right && this.aimedLoose && this.host.takeLoose) {
        const ok = this.host.takeLoose(this.aimedLoose);
        if (ok) this.aimedLoose = null;
        else this.host.ui.items.showDone?.('手满了', 1.5);
        return true;
      }
      return false;
    }
    if (this.useFor(v, m)?.press?.(v, m, right)) return true;
    if (right) return false;
    const s = v.sim;
    if (m.cat === 'handbrake') {
      s.setParkBrake(s.parkBrake <= 0);
      this.host.sound('ratchet');
    } else if (m.cat === 'ignition') {
      if (v.sys.running) v.sys.stop('');
      else if (!this.host.blockedStart?.(v)) {
        v.sys.crank(true);
        this.cranking = true;
      }
      this.host.sound('key');
    } else if (m.cat === 'horn' || m.cat === 'steering') v.sys.setHorn(true);
    else if (m.cat === 'door') {
      const open = v.view.panelOpen(m.id) < 0.5;
      v.view.setPanelOpen(m.id, open);
      this.host.sound(open ? 'door_open' : 'door_close', 1, m.id);
      this.host.panelOpened?.(v, m.id, open);
    } else return false;
    return true;
  }

  release(v: ModVehicle): void {
    for (const u of this.uses) u.release?.(v);
    if (this.cranking) {
      v.sys.crank(false);
      this.cranking = false;
    }
    v.sys.setHorn(false);
  }

  private readonly lever = new Map<string, number>();
  private shifter: ShifterAnim | null = null;
  private readonly poseScratch = { rx: 0, rz: 0 };
  private readonly shifterDebug: {
    rx: number;
    rz: number;
    mode: 'h' | 'foot';
    partId: string;
    selector: Selector;
    gear: number;
    shifting: boolean;
    progress: number;
  } = { rx: 0, rz: 0, mode: 'h', partId: '', selector: 'N', gear: 0, shifting: false, progress: 1 };
  private hasShifterDebug = false;

  /** Read-only snapshot of the active vehicle's posed gear lever (null when no gear lever is fitted). */
  get shifterPose(): ShifterPose | null {
    return this.hasShifterDebug ? this.shifterDebug : null;
  }

  /** Step cockpit control animations directly (exposed for Wave 4D screenshot capture & unit tests). */
  poseControls(v: ModVehicle, dt: number): void {
    this.pose(v, dt);
  }

  private footTapDir(fromSel: Selector, fromGear: number, toSel: Selector, toGear: number): number {
    if (toSel === 'D' && fromSel === 'D') {
      if (toGear > fromGear) return 1;
      if (toGear < fromGear) return -1;
      return 0;
    }
    if (toSel === 'D') return toGear <= 1 ? -1 : 1;
    if (toSel === 'N' && fromSel === 'D') return fromGear <= 1 ? 0.55 : -0.55;
    if (toSel === 'R') return -0.8;
    if (toSel === 'P') return 0.6;
    return 0;
  }

  private poseShifter(v: ModVehicle, gl: { node: THREE.Object3D; id: string } | null, stepDt: number): void {
    if (!gl) {
      this.shifter = null;
      this.hasShifterDebug = false;
      return;
    }
    const lever = gl.node.getObjectByName('LEVER') ?? gl.node;
    const mode: 'h' | 'foot' = gl.id === 'gl_foot' || !!v.view.frame.balance ? 'foot' : 'h';
    const st = v.sys?.shiftState;
    const hasGb = !v.sys?.derived || !!v.sys.derived.gearbox;
    const sel: Selector = hasGb ? v.sim.selector : 'N';
    const gear = !hasGb ? 0 : sel === 'D' ? Math.max(1, v.sim.gear) : sel === 'R' ? -1 : 0;
    const stMatches = !!st && st.selector === sel && st.gear === gear;
    const rawDur = stMatches && Number.isFinite(st.duration) && st.duration > 0.05 ? st.duration : 0.3;
    const dur = mode === 'foot' ? 0.22 : gl.id === 'gl_short' ? clamp(rawDur, 0.16, 0.36) : clamp(rawDur, 0.22, 0.46);
    const vehUid = v.build.uid;

    let anim = this.shifter;
    const fresh = !anim || anim.vehUid !== vehUid || anim.partId !== gl.id || anim.node !== lever || anim.mode !== mode;
    if (fresh) {
      if (mode === 'foot') {
        const midShift = stMatches && st.shifting && st.progress < 0.99;
        const dir = midShift ? this.footTapDir(st.fromSelector, st.fromGear, sel, gear) : 0;
        const prog = midShift ? clamp01(st.progress) : 1;
        const rz = evalFootShifterAngle(dir, prog);
        anim = {
          vehUid,
          partId: gl.id,
          node: lever,
          mode,
          curRx: 0,
          curRz: rz,
          startRx: 0,
          startRz: 0,
          targetRx: 0,
          targetRz: 0,
          targetSel: sel,
          targetGear: gear,
          t: prog,
          duration: dur,
          footDir: dir,
          footStartRz: 0,
          lastSeq: stMatches ? st.seq : -1,
        };
      } else {
        const target = shifterGatePose(sel, gear);
        const midShift = stMatches && st.shifting && st.progress < 0.99;
        const from = midShift ? shifterGatePose(st.fromSelector, st.fromGear) : target;
        const prog = midShift ? clamp01(st.progress) : 1;
        evalHPatternPose(from.rx, from.rz, target.rx, target.rz, prog, this.poseScratch);
        anim = {
          vehUid,
          partId: gl.id,
          node: lever,
          mode,
          curRx: this.poseScratch.rx,
          curRz: this.poseScratch.rz,
          startRx: from.rx,
          startRz: from.rz,
          targetRx: target.rx,
          targetRz: target.rz,
          targetSel: sel,
          targetGear: gear,
          t: prog,
          duration: dur,
          footDir: 0,
          footStartRz: 0,
          lastSeq: stMatches ? st.seq : -1,
        };
      }
      this.shifter = anim;
    } else if (anim) {
      if (stMatches && anim.lastSeq < 0) anim.lastSeq = st.seq;
      const changed = sel !== anim.targetSel || gear !== anim.targetGear || (stMatches && anim.lastSeq >= 0 && st.seq !== anim.lastSeq);
      if (changed) {
        if (mode === 'foot') {
          anim.footStartRz = anim.curRz;
          anim.footDir = this.footTapDir(anim.targetSel, anim.targetGear, sel, gear);
          anim.t = 0;
          anim.duration = dur;
        } else {
          const target = shifterGatePose(sel, gear);
          anim.startRx = anim.curRx;
          anim.startRz = anim.curRz;
          anim.targetRx = target.rx;
          anim.targetRz = target.rz;
          anim.t = 0;
          anim.duration = dur;
        }
        anim.targetSel = sel;
        anim.targetGear = gear;
        if (stMatches) anim.lastSeq = st.seq;
      }
      if (anim.t < 1 && stepDt > 0) {
        anim.t = Math.min(1, anim.t + stepDt / Math.max(0.05, anim.duration));
      }
      if (mode === 'foot') {
        const decay = (1 - anim.t) * (1 - anim.t);
        anim.curRx = 0;
        anim.curRz = clamp(
          anim.footStartRz * decay + evalFootShifterAngle(anim.footDir, anim.t),
          -SHIFTER_LIMITS.maxRz,
          SHIFTER_LIMITS.maxRz,
        );
      } else {
        evalHPatternPose(anim.startRx, anim.startRz, anim.targetRx, anim.targetRz, anim.t, this.poseScratch);
        anim.curRx = this.poseScratch.rx;
        anim.curRz = this.poseScratch.rz;
      }
    }

    const active = this.shifter!;
    if (mode === 'foot') {
      // Strictly 1-axis LEVER.rotation.z ONLY on gl_foot (never rotate X on motorcycle foot shifter)
      lever.rotation.x = 0;
      lever.rotation.y = 0;
      lever.rotation.z = active.curRz;
    } else {
      lever.rotation.x = active.curRx;
      lever.rotation.y = 0;
      lever.rotation.z = active.curRz;
    }

    this.shifterDebug.rx = active.curRx;
    this.shifterDebug.rz = active.curRz;
    this.shifterDebug.mode = mode;
    this.shifterDebug.partId = gl.id;
    this.shifterDebug.selector = sel;
    this.shifterDebug.gear = gear;
    this.shifterDebug.shifting = active.t < 1;
    this.shifterDebug.progress = active.t;
    this.hasShifterDebug = true;
  }

  /**
   * What moves on the controls (the parts' movers, docs/MODCAR.md §6): the handbrake's LEVER comes up
   * (a drift lever goes back), the gear lever's LEVER animates smoothly through the 2-axis H-pattern neutral
   * gate (`gl_stock`, `gl_short`) or 1-axis Z toe tap (`gl_foot`), the KEY turns, a start button's guard flips
   * up and the BUTTON goes in. A stand-in part with no movers turns as a whole.
   * (The cassette deck's lid, cassette slide, and KNOB_L are driven solely by NdTape.pose.)
   */
  private pose(v: ModVehicle, dt: number): void {
    const stepDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    const ease = (key: string, target: number): number => {
      const now = this.lever.get(key) ?? target;
      const next = now + (target - now) * Math.min(1, stepDt * 14);
      this.lever.set(key, next);
      return next;
    };
    const part = (cat: string): { node: THREE.Object3D; id: string } | null => {
      const m = v.view.frame.mounts.find((x) => x.cat === cat && v.build.parts[x.id]);
      const node = m ? v.view.nodeOf(m.id) : null;
      return m && node ? { node, id: v.build.parts[m.id].part } : null;
    };
    const s = v.sim;
    const hb = part('handbrake');
    if (hb) {
      // game z: hb_stock is pulled −25° (its rear end up), hb_drift +25° (its top back towards the driver)
      const pull = hb.id === 'hb_drift' ? 0.44 : -0.44;
      const a = ease('hb', s.parkBrake > 0 || s.handbrake > 0.5 ? pull : 0);
      const lever = hb.node.getObjectByName('LEVER');
      if (lever) lever.rotation.z = a;
      else hb.node.rotation.z = -a;
    }
    this.poseShifter(v, part('gearLever'), stepDt);
    const ig = part('ignition');
    if (ig) {
      const on = v.sys.cranking || v.sys.running;
      const key = ig.node.getObjectByName('KEY');
      const a = ease('ig', v.sys.cranking ? 1.2 : v.sys.running ? 0.8 : 0);
      if (key) key.rotation.x = a;
      const btn = ig.node.getObjectByName('BUTTON');
      if (btn) btn.position.x = ease('igb', v.sys.cranking ? 0.004 : 0) + (btn.userData.restX ??= btn.position.x);
      const cover = ig.node.getObjectByName('COVER');
      if (cover) cover.rotation.z = ease('igc', on ? -1.6 : 0);
      if (!key && !btn) ig.node.rotation.x = a;
    }
  }
}
