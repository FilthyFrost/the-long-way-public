/**
 * Things lying about (docs/MODCAR.md §5): parts taken off a vehicle or waiting on a shelf, and the
 * tools — a jerrycan, a bottle of water, an oil can, spray cans, a sponge. Put down, they drop onto
 * whatever surface is under them (the floor, a shelf, a bench) and stay there. Put down over a vehicle
 * (into a pickup's bed, onto a seat, a roof, a bonnet) they land on it and ride with it, tied down,
 * wherever it goes: the spare jerrycan on the road.
 *
 * A stack of things (items.ts: one instance with a count) lies about as ONE thing, drawn as one of its kind;
 * nothing joins up by itself on the ground. A thing that goes off starts doing so, at the latest, as it comes
 * to lie here, and when it has turned into another kind it is drawn again as that (settle).
 */
import * as THREE from 'three';
import { itemDef, itemModelOf, itemPaint, settleItem, stampFresh, type ItemInstance } from '../../core/modcar/items';
import { isManuallyCleanable, keepInsideClean, partDef } from '../../core/modcar/parts';
import { paintHex } from '../../core/modcar/palette';
import { paintNow, sprayTier } from '../../core/modcar/paint';
import { toolModelId, type Tool } from '../../core/modcar/tools';
import type { CargoZone, ThingBox } from '../../core/modcar/cargo';
import type { PartInstance } from '../../core/modcar/types';
import type { RenderCore } from '../render/core';
import type { CarLook } from '../render/carMaterials';
import { MergedCar, MergeLeaseInvalidated } from '../render/carMerge';
import { MergeSnapshot } from '../render/mergeSnapshot';
import { cloneModel, itemGlb, panelPaint, partModel, seatTyres, toolGlb } from './assets';
import { itemNow } from './itemTime';
import { applyMaterials, matNames, type CarMaterials, type LookOf } from './materials';
import { castMesh } from '../render/triGrid';
import { glassName } from './grime';
import { LooseShapeStamp } from './looseShapeStamp';
import { footprint, rectsOverlap } from '../../core/v3/nd/place';
import type { Solid } from '../../core/world/solids';

/** a part lying about that can be cleaned (grime.ts): its look's meshes with MASK UVs (a wheel: its rim, its tyre) */
export interface LooseGrime {
  loose: Loose;
  /** the look's owner (CarMaterials), the part (the rim's, or its tyre's) */
  owner: string;
  inst: PartInstance;
  meshes: THREE.Mesh[];
  size: number;
  label: string;
}

export interface Loose {
  uid: string;
  part: PartInstance | null;
  tool: Tool | null;
  /** food, a drink, clothes, junk, a box of components (items.ts) */
  item: ItemInstance | null;
  /** world position of its base, and its heading */
  x: number;
  y: number;
  z: number;
  yaw: number;
  vy: number;
  resting: boolean;
  obj: THREE.Group;
  /** pick sphere radius and the height of its middle above the base (m) */
  radius: number;
  mid: number;
  /** lying on a vehicle, riding with it */
  riding?: Riding | null;
  /** stowed in one of the vehicle's zones (cargo.ts: 'trunk', 'bed' …) */
  stow?: string;
  /** its box as it lies, in its own frame (for packing round it) */
  box?: ThingBox;
  /** stowed on its side (too tall to stand where it went) */
  lie?: 'z' | 'x';
  /** where it will land as it falls: found once when it starts, the floor or a vehicle's surface */
  landing?: { y: number; on: Carrier | null };
  /**
   * Come to rest on a surface (docs/V3/plan/finish.md §十九 step 6): the height of what its lowest point lies on (world),
   * its box's lowest point as it was then, and how it came there — 'fell': let fall or thrown, the surface found under
   * it, and moved aside to the nearest place clear of everything where it came down in something's way; 'laid': laid by
   * a place on the ground, the surface found under it, never moved; 'given': laid on a height it was given (a counter, a
   * shelf of a place's). Its shape changing (its model come in, a system setting it straight) sets it on that surface
   * again. Absent: put where it is, just so, by whoever put it there (it stays exactly there).
   */
  seat?: number;
  seatLow?: number;
  seatHow?: 'fell' | 'laid' | 'given';
  /** when true, seat()/reseat() deducts the model's horizontal center (cx, cz) about (seatX, seatZ) so shelf items stay centered */
  seatCenter?: boolean;
  seatX?: number;
  seatZ?: number;
  seatCx?: number;
  seatCz?: number;
  /** the thing it lies on (a chest's lid, a table's top): taken away or let fall, this one comes down too */
  under?: Loose | null;
  /** seconds since it came to rest, for a little while (whoever drew it falling sets it straight as it lands: its shape is looked at again) */
  fresh?: number;
  /** thrown, flying (docs/V3/plan/finish.md §十九 step 6, Nomad Drive's throw): its velocity, its turn, how long it has flown and been still, the height it flew from */
  fly?: { vx: number; vy: number; vz: number; spin: number; t: number; still: number; fromY: number } | null;
  /** an item: the kind its model was made for (one that has gone off is another kind now: its model is made again) */
  madeAs?: string;
  /**
   * A system works it as a device (an appliance: docs/V3/nodes/M2-rv.md): the mark finds it through that device —
   * E uses it, F held picks it up there — and not as a thing lying about to pick up with E.
   */
  device?: boolean;
  /**
   * Inside a container that is shut (docs/V3/nodes/M3-loot.md: behind a cupboard's doors, in a drawer, under a
   * crate's lid): there, but not seen and not reached until it is opened.
   */
  shut?: boolean;
  /**
   * It has changed in itself where it lies (some taken off its stack, a thing put into it or taken out of it:
   * LooseThings.touch). A place that had it lying in plain sight lets it go then, as it does a thing that was
   * moved: it is one's own from there on, and saved (places.ts).
   */
  touched?: boolean;
  /** last posed coordinates applied to obj/mats so resting static items skip redundant updates */
  poseX?: number;
  poseY?: number;
  poseZ?: number;
  poseYaw?: number;
  poseLie?: 'x' | 'z';
}

/** where a dropped thing comes to rest: the highest surface at (x, z) not above `fromY` */
export type SurfaceAt = (x: number, z: number, fromY: number) => number;

/** something that things can lie on and ride with (a vehicle) */
export interface Carrier {
  /** the highest surface of it at world (x, z) not above `fromY`; null where none of it is under that point */
  surfaceAt(x: number, z: number, fromY: number): number | null;
  /** the group the things on it ride in (render space, moving with it) */
  readonly frame: THREE.Object3D;
  /** its body as one of the world's solids (a vehicle's: core/onfoot/vehicle.ts VehicleSolid) — what rides in it is inside it, not in its way */
  readonly solid?: { readonly solid: Solid };
  /** tag prefix of composite walkable solids owned by this carrier (VehicleWalkSolids.prefix) */
  readonly solidTag?: string;
  /** open non-wall cargo zone containing world point (wx, wy, wz), optionally including open door/trunk entry portals (zero alloc) */
  openCargoZoneAt?(wx: number, wy: number, wz: number, margin?: number, portal?: boolean): CargoZone | null;
  /** world-space floor height of `zone` at world (wx, wz) (zero alloc) */
  cargoZoneFloorAt?(wx: number, wz: number, zone: CargoZone): number;
  /** clamp world point (wx, wy, wz) slightly inward from `zone` edges into `out` (zero alloc) */
  clampToCargoZone?(wx: number, wy: number, wz: number, zone: CargoZone, halfX: number, halfZ: number, out: { x: number; y: number; z: number }): void;
  /** softly contain horizontal flight against `zone` interior walls/backrest (zero alloc); returns true when deflected */
  containInCargoZone?(wx: number, wy: number, wz: number, vx: number, vz: number, zone: CargoZone, out: { x: number; z: number; vx: number; vz: number }): boolean;
}

/** what a thing comes down onto: the height of that surface (world), the vehicle it rides with there, the thing lying about it lies on */
export interface Support {
  y: number;
  on: Carrier | null;
  under: Loose | null;
}

/**
 * How far over what it lies on a thing comes to rest (m): Nomad Drive puts a thing dropped 1 mm over the surface its ray
 * meets (its drop settings' surface offset as the game has it, 0.001; the code's own default, 5 cm, is not what it uses).
 */
export const REST_GAP = 0.001;
/** a thing's box shrunk to this to be tested against what it would be in the way of (Nomad Drive's drop: 85 %) */
export const DROP_SHRINK = 0.85;
/** what is said when a thing may not be let go where it would come down (Nomad Drive's words) */
export const DROP_BLOCKED = '位置被挡住，无法在此丢弃';
/**
 * Nomad Drive's throw: a thing flying comes to rest once it is slower than 0.12 m/s and turns slower than 0.35 rad/s for
 * 0.35 s; flying longer than 8 s, or fallen 150 m below where it flew from (through the world), it is put on the surface
 * below it (above it) 2 cm over it; it turns 4 rad/s as it leaves the hand.
 */
export const THROW = { still: 0.12, stillSpin: 0.35, stillS: 0.35, maxS: 8, fallM: 150, gap: 0.02, spin: 4 } as const;
/** how long after it comes to rest a thing's shape is looked at again (s) */
const FRESH_S = 0.6;
/** a thing whose model is not in yet: a point */
const POINT: ThingBox = { minX: 0, maxX: 0, minY: 0, maxY: 0, minZ: 0, maxZ: 0 };
const DOWN = new THREE.Vector3(0, -1, 0);

/** where a thing lies in its carrier's frame (render metres and turn) */
export interface Riding {
  on: Carrier;
  pos: THREE.Vector3;
  rot: THREE.Quaternion;
}

const Y_AXIS = new THREE.Vector3(0, 1, 0);
const LIE_Z = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
const LIE_X = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);

/** AABB of a local ThingBox after applying a flat-lying tilt (LIE_Z: +90° Z, LIE_X: -90° X). */
function lieBox(b: ThingBox, lie?: 'x' | 'z'): ThingBox {
  if (lie === 'z') return { minX: -b.maxY, maxX: -b.minY, minY: b.minX, maxY: b.maxX, minZ: b.minZ, maxZ: b.maxZ };
  if (lie === 'x') return { minX: b.minX, maxX: b.maxX, minY: b.minZ, maxY: b.maxZ, minZ: -b.maxY, maxZ: -b.minY };
  return b;
}
const LAMP_OFF = new THREE.Color(0, 0, 0);

const toolMats = new Map<string, THREE.MeshStandardMaterial>();
function tm(name: string): THREE.MeshStandardMaterial {
  let m = toolMats.get(name);
  if (!m) {
    m = new THREE.MeshStandardMaterial();
    m.name = name;
    toolMats.set(name, m);
  }
  return m;
}

/** the tools' own little models (their GLBs can replace these later) */
export function toolModel(t: Tool): THREE.Group {
  const g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, mat: string, x = 0, y = 0, z = 0): THREE.Mesh => {
    const m = new THREE.Mesh(geo, tm(mat));
    m.position.set(x, y, z);
    g.add(m);
    return m;
  };
  if (t.kind === 'jerrycan') {
    add(new THREE.BoxGeometry(0.17, 0.46, 0.34), t.fuel === 'diesel' ? 'paint_b' : 'paint', 0, 0.23, 0);
    add(new THREE.BoxGeometry(0.05, 0.05, 0.22), 'steel', 0, 0.49, -0.02);
    add(new THREE.CylinderGeometry(0.03, 0.03, 0.06, 10), 'steel', 0, 0.48, 0.13);
  } else if (t.kind === 'bottle') {
    add(new THREE.CylinderGeometry(0.09, 0.1, 0.32, 16), 'glass', 0, 0.16, 0);
    add(new THREE.CylinderGeometry(0.035, 0.035, 0.05, 10), 'trim', 0, 0.34, 0);
  } else if (t.kind === 'oilcan') {
    add(new THREE.BoxGeometry(0.1, 0.26, 0.2), 'paint', 0, 0.13, 0);
    add(new THREE.CylinderGeometry(0.02, 0.02, 0.06, 8), 'trim', 0, 0.29, 0.05);
  } else if (t.kind === 'spray') {
    add(new THREE.CylinderGeometry(0.033, 0.033, 0.19, 14), 'paint', 0, 0.095, 0);
    add(new THREE.CylinderGeometry(0.02, 0.025, 0.03, 10), 'chrome', 0, 0.205, 0);
  } else {
    add(new THREE.BoxGeometry(0.14, 0.06, 0.09), 'paint', 0, 0.03, 0);
  }
  return g;
}

/** an item without its model yet: a box about its size (by how it is carried) */
export function itemStandIn(inst: ItemInstance): THREE.Group {
  const d = itemDef(inst.item);
  const g = new THREE.Group();
  const [w, h, l] = d.carry === 'large' ? [0.5, 0.6, 0.5] : d.carry === 'medium' ? [0.32, 0.28, 0.26] : [0.14, 0.12, 0.1];
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), tm('paint'));
  m.position.y = h / 2;
  g.add(m);
  const band = new THREE.Mesh(new THREE.BoxGeometry(w * 1.02, h * 0.3, l * 1.02), tm('paint_b'));
  band.position.y = h / 2;
  g.add(band);
  return g;
}

/** the colours a tool's model is painted: a petrol can red, a diesel can green, a spray can its colour, a scraper by its tier */
export function toolLook(t: Tool): { paint: number; paint2: number } {
  if (t.kind === 'jerrycan') {
    const c = t.fuel === 'diesel' ? 0x2f6a3a : 0xb8302a;
    return { paint: c, paint2: c };
  }
  if (t.kind === 'oilcan') return { paint: 0xd8a531, paint2: 0xd8a531 };
  // (a spray can in its paint's colour, its label's stripes ivory: charcoal on a pale can; the large can's gold)
  if (t.kind === 'spray') {
    const c = paintHex(t.colour ?? 0);
    const pale = ((c >> 16) & 255) * 0.3 + ((c >> 8) & 255) * 0.59 + (c & 255) * 0.11 > 190;
    return { paint: c, paint2: pale ? 0x2f3236 : sprayTier(t) === 3 ? 0xe6c46a : 0xf4efe2 };
  }
  if (t.kind === 'scraper') return t.tier === 3 ? { paint: 0xd4a53b, paint2: 0x6b3d24 } : t.tier === 2 ? { paint: 0xc8323a, paint2: 0x2f3236 } : { paint: 0x3e8ec7, paint2: 0xf0c23c };
  // (the wire brush's painted band)
  if (t.kind === 'brush') return { paint: 0xc8473a, paint2: 0xc8473a };
  return { paint: 0xe8d257, paint2: 0xe8d257 };
}

let n = 0;

const ownerOf = (l: Loose): string => `l:${l.uid}`;

/** the colour a coat of paint on a part lying about starts from (sRGB hex): its own, else its factory's (a panel's style's) */
export function paintBaseOf(inst: PartInstance): number {
  if (inst.paint >= 0) return paintNow(inst, 0x8f3a2c);
  const style = partDef(inst.part).panel?.style;
  return style === 'armor' || style === 'fridge' ? panelPaint(style, 0) : 0x8f3a2c;
}

/** what an engine block, a seat frame or a lamp housing is painted at the factory (as on a vehicle; a panel by its style) */
export function partLook(inst: PartInstance, out?: LookOf): LookOf {
  keepInsideClean(inst);
  const own = inst.paint >= 0;
  const base = own ? paintNow(inst, 0x8f3a2c) : 0x8f3a2c;
  const style = partDef(inst.part).panel?.style;
  const paint = style ? panelPaint(style, base, own) : base;
  const rust = style === 'rusty' ? Math.max(0.85, inst.rust) : inst.rust;
  const wear = Math.max(0, Math.min(1, (0.7 - inst.cond) / 0.6)) * (1 - (inst.polish ?? 0));
  const crust = inst.crust ?? 0;
  const cleanable = isManuallyCleanable(inst.part);
  const sheen = Math.max(0, inst.polish ?? 0);
  if (out) {
    out.paint = paint;
    out.paint2 = 0xd8d4c8;
    out.dirt = inst.dirt;
    out.rust = rust;
    out.wear = wear;
    out.crust = crust;
    out.cleanable = cleanable;
    out.sheen = sheen;
    return out;
  }
  return {
    paint,
    paint2: 0xd8d4c8,
    dirt: inst.dirt,
    rust,
    wear,
    crust,
    cleanable,
    sheen,
  };
}

/** a mounted loose tyre's look: tread wear, direct dirt/crust, never manually cleanable */
function looseTireLook(t: PartInstance, out?: LookOf): LookOf {
  const wear = 1 - (t.tread ?? 1);
  const crust = t.crust ?? 0;
  const sheen = Math.max(0, t.polish ?? 0);
  if (out) {
    out.paint = 0x222222;
    out.paint2 = 0xeeeeee;
    out.dirt = t.dirt;
    out.rust = 0;
    out.wear = wear;
    out.crust = crust;
    out.cleanable = false;
    out.sheen = sheen;
    return out;
  }
  return { paint: 0x222222, paint2: 0xeeeeee, dirt: t.dirt, rust: 0, wear, crust, cleanable: false, sheen };
}

/** initial look for a loose thing when merging (items and tools never show manual grime highlight) */
function looseMergeLook(l: Loose): LookOf {
  if (l.part) return partLook(l.part);
  const base: LookOf = l.item ? itemPaint(l.item) : toolLook(l.tool!);
  base.cleanable = false;
  return base;
}

/** the movers inside a part stay out of a merge (render/carMerge default rule plus the parts' movers) */
const MOVES = /^(P_|PG_|pivot_|N_|WIPER_|FUEL_CAP|M_|LEVER|KEY|BUTTON|COVER|TAPE_DOOR|KNOB_|LID|BEANS|FLAP_)/;

/** a place on a board of a piece of furniture for a thing held out: where its origin goes (world), what the piece rides, how far along the line of sight the board's space begins */
export interface BoardAim {
  ok: boolean;
  why: string;
  x: number;
  y: number;
  z: number;
  on: object | null;
  dist: number;
  /**
   * A board of a container's (v3/nd-store): the thing goes into what the container holds, at this place, and is no
   * thing lying about — how many of it did NOT go in (the rest stays in the hands), −1 none (it has said why).
   * Absent: it stands there as a thing lying about.
   */
  put?(thing: { kind: 'part'; inst: PartInstance } | { kind: 'tool'; tool: Tool } | { kind: 'item'; item: ItemInstance }): number;
}

interface PendingLooseMerge {
  merged: MergedCar;
  entries: {id:number;uid:string;object:THREE.Object3D;look:LookOf;readLook?:()=>LookOf}[];
  snapshot: MergeSnapshot;
  matte?: number;
}

export class LooseThings {
  /** placed at the world's origin (render space): the things in it are in world metres */
  readonly root = new THREE.Group();
  /**
   * Local-origin anchor under `root` for static-batched meshes (`MergedCar`): sits near `core.origin` (or the
   * merged items' centroid) so baked Float32 vertices and GPU `modelViewMatrix` transforms stay near `(0, 0, 0)`
   * at any road distance (preventing Float32 vertex crushing and outline drift on D6).
   */
  private readonly mergeRoot = new THREE.Group();
  private mergeAnchorX = 0;
  private mergeAnchorY = 0;
  private mergeAnchorZ = 0;
  readonly list: Loose[] = [];
  private readonly loads = new Set<Promise<unknown>>();
  /**
   * Everything lying still, merged into a mesh per material (the garage's thirty-odd parts and tools would
   * be a hundred and more draw calls in every pass): made again whenever something is picked up, put
   * down or lands. Ids: one per thing.
   */
  private merged: MergedCar | null = null;
  private mergedLook: CarLook | null = null;
  private mergeDirty = true;
  private mergeFrameDirty = true;
  private readonly mergeJobs: PendingLooseMerge[] = [];
  readonly mergeStats = { queued: 0, completed: 0, cancelled: 0, removals: 0, snapshotMs: 0, snapshotMaxMs: 0, guardMs: 0, guardMaxMs: 0, buildMs: 0, buildMaxMs: 0, leaseReads: 0, leaseReadMs: 0, leaseReadMaxMs: 0, publishGuards: 0, publishGuardMs: 0, publishGuardMaxMs: 0, captureArrays: 0, captureBytes: 0, quietStarts: 0, quietFrames: 0 };
  private readonly leasesOn = typeof location !== 'undefined' && new URLSearchParams(location.search).get('mergeleases') !== '0';
  private readonly captureOn = typeof location !== 'undefined' && new URLSearchParams(location.search).get('mergecapture') !== '0';
  private readonly quietOn = typeof location !== 'undefined' && new URLSearchParams(location.search).get('mergequiet') !== '0';
  private readonly placementAnimating = new WeakSet<Loose>();
  private readonly jobsOn = typeof location !== 'undefined' && new URLSearchParams(location.search).get('loosemergejobs') !== '0';
  private highlighted: Loose | null = null;
  private highlightedOwner = '';
  private readonly mergeIds = new Map<string, number>();
  private readonly mergedAs = new Map<number, { dirt: number; rust: number; crust: number; wear: number; polish: number; paint: number; cleanable: boolean }>();
  private readonly lookBuf: LookOf = { paint: 0, paint2: 0xd8d4c8, dirt: 0, rust: 0, wear: 0, crust: 0, cleanable: true, sheen: 0 };
  private readonly tireBuf: LookOf = { paint: 0x222222, paint2: 0xeeeeee, dirt: 0, rust: 0, wear: 0, crust: 0, cleanable: false, sheen: 0 };
  private readonly mergePatch: { paint?: number; dirt?: number; rust?: number; wear?: number; crust?: number; cleanable?: boolean } = {};
  private litId = -1;
  /**
   * The things whose paint is no car's (items with a gloss of their own, items.ts `matte`: a tomato, a loaf of bread):
   * merged apart from the rest, a lot to each gloss, for a merged mesh has one gloss. `ids`: each thing's id in its lot.
   */
  private readonly matteMerges = new Map<number, { merged: MergedCar; look: CarLook; ids: Map<string, number>; lit: number }>();
  /** things being cleaned (with grime masks): drawn on their own, never merged */
  private readonly grimeHeld = new Set<string>();
  /** the things a spray can is on (their colour moving every frame, their flash): drawn on their own */
  private readonly paintHeld = new Set<string>();
  /** the things a system animates (keepApart): drawn on their own */
  private readonly apart = new Set<string>();
  private readonly sphere = new THREE.Sphere();
  private readonly ray = new THREE.Ray();
  private readonly hit = new THREE.Vector3();

  /** the vehicles things can be put on (the game fills this in) */
  carriers: () => readonly Carrier[] = () => [];
  /** the world's solids near (x, z) within r — walls, props, the vehicles' bodies: what a thing put down may be in the way of (the game fills this in) */
  solidsNear: ((x: number, z: number, r: number, out: Solid[]) => void) | null = null;
  private readonly near: Solid[] = [];
  /**
   * Goes up whenever the things lying about change: one comes or goes, lands or is lifted, becomes another
   * kind, or is said to have changed in itself (touch). A list of them is built again only when it has moved.
   */
  rev = 0;
  /** which thing is looked at next for having gone off (one a frame) */
  private settleAt = 0;
  /**
   * Told when a thing riding on a carrier has come to weigh something else by itself (it, or a thing in it,
   * turned into another kind): whoever weighs what a vehicle carries weighs it again (cargo.ts sets this).
   */
  weightChanged: ((on: Carrier) => void) | null = null;
  private readonly qa = new THREE.Quaternion();
  private readonly qLie = new THREE.Quaternion();
  private readonly va = new THREE.Vector3();
  private readonly clampOut = { x: 0, y: 0, z: 0 };
  private readonly containOut = { x: 0, z: 0, vx: 0, vz: 0 };
  private readonly zoneHit: { cr: Carrier | null; zone: CargoZone | null } = { cr: null, zone: null };
  private readonly capSup: Support = { y: 0, on: null, under: null };
  private rebased = false;
  private lastOriginX = NaN;
  private lastOriginY = NaN;
  private lastOriginZ = NaN;

  /** Place a non-riding loose item's object at (x, y, z) with its exact upright yaw or static side-lie quaternion (zero alloc). */
  private poseStatic(l: Loose): void {
    l.obj.position.set(l.x, l.y, l.z);
    if (l.lie) {
      this.qLie.setFromAxisAngle(Y_AXIS, -l.yaw);
      this.qLie.multiply(l.lie === 'z' ? LIE_Z : LIE_X);
      l.obj.quaternion.copy(this.qLie);
    } else {
      l.obj.quaternion.setFromAxisAngle(Y_AXIS, -l.yaw);
    }
    if (!this.placementAnimating.has(l)) {
      l.obj.scale.set(1, 1, 1);
    }
    l.poseX = l.x;
    l.poseY = l.y;
    l.poseZ = l.z;
    l.poseYaw = l.yaw;
    l.poseLie = l.lie;
  }

  constructor(
    private readonly core: RenderCore,
    /** the looks of the things lying about: a system that draws more on one of them (what is in a pan) paints it as they are painted */
    readonly mats: CarMaterials,
    public surfaceAt: SurfaceAt,
  ) {
    this.root.name = 'modcar:loose';
    this.mergeRoot.name = 'modcar:loose:merged';
    this.root.add(this.mergeRoot);
    core.scene.add(this.root);
    core.onRebase?.(() => {
      this.rebased = true;
    });
  }

  addPart(inst: PartInstance, x: number, y: number, z: number, yaw = 0): Loose {
    const l = this.make(inst, null, x, y, z, yaw);
    const def = partDef(inst.part);
    const look = this.mats.look(ownerOf(l), partLook(inst));
    void this.track(partModel(inst.part)).then((model) => {
      if (!this.list.includes(l)) return;
      const obj = cloneModel(model);
      applyMaterials(obj, look);
      // a wheel lies on its side
      if (def.cat === 'rim' || def.cat === 'tire') {
        obj.rotation.x = Math.PI / 2;
        const r = def.rim?.radius ?? (0.165 + (def.tire?.sidewall ?? 0.1));
        const w = def.rim?.width ?? def.tire?.width ?? 0.15;
        obj.position.y = w / 2;
        void r;
      }
      l.obj.add(obj);
      this.mergeDirty = true;
      const t = inst.sub.tire;
      if (t && def.cat === 'rim') {
        const tl = this.mats.look(`${ownerOf(l)}+tire`, looseTireLook(t));
        void this.track(partModel(t.part, inst.part)).then((tmodel) => {
          if (!this.list.includes(l)) return;
          const to = seatTyres(model, tmodel, def.rim!, partDef(t.part).tire!.sidewall, !!t.flat);
          applyMaterials(to, tl);
          // lying on its side like the rim
          const wrap = new THREE.Group();
          wrap.add(to);
          wrap.rotation.x = Math.PI / 2;
          wrap.position.y = (def.rim?.width ?? 0.15) / 2;
          l.obj.add(wrap);
          l.poseYaw = NaN;
          this.mergeDirty = true;
          this.measure(l);
        });
      }
      this.measure(l);
    });
    return l;
  }

  private track<T>(p: Promise<T>): Promise<T> {
    this.loads.add(p);
    void p.finally(() => this.loads.delete(p));
    return p;
  }

  /** resolves once every thing put down so far has its model */
  async settled(): Promise<void> {
    while (this.loads.size) await Promise.all([...this.loads]);
  }

  addItem(item: ItemInstance, x: number, y: number, z: number, yaw = 0): Loose {
    // (a thing that goes off and has not started yet starts now: it is in the world)
    stampFresh(item, itemNow());
    const l = this.make(null, null, x, y, z, yaw, item);
    this.dressItem(l, item);
    return l;
  }

  /** an item's model in its colours: a stand-in at once, its own model when that is in. A stack is one thing: one model of its kind. */
  private dressItem(l: Loose, item: ItemInstance): void {
    l.madeAs = item.item;
    const look = this.mats.look(ownerOf(l), itemPaint(item));
    const obj = itemStandIn(item);
    applyMaterials(obj, look);
    l.obj.add(obj);
    this.mergeDirty = true;
    this.measure(l);
    void this.track(itemGlb(itemModelOf(item))).then((m) => {
      // (gone, or dressed again as another kind since: this model is not wanted any more)
      if (!m || !this.list.includes(l) || obj.parent !== l.obj) return;
      const real = cloneModel(m);
      applyMaterials(real, look);
      // (a model with a look of its own, made by a system — a fish — lies by itself, never merged)
      let own = false;
      real.traverse((o) => {
        if (o.userData.ownLook) own = true;
      });
      l.obj.userData.ownLook = own;
      obj.removeFromParent();
      l.obj.add(real);
      this.unmerge();
      this.measure(l);
    });
  }

  /**
   * A thing lying about that has turned becomes what its kind goes off into (items.ts settleItem), where it
   * lies, and is drawn again as that; and so do the things in it, if it holds any. True when anything changed:
   * lists of the things lying about are built again then, and a vehicle the thing rides in is told that its
   * weight may be another (weightChanged). update looks at one thing a frame; whoever lists a thing or hands
   * it over asks at once.
   */
  settle(l: Loose, nowS: number): boolean {
    const it = l.item;
    if (!it) return false;
    let inside = false;
    const ins = it.inside;
    if (ins) for (let i = 0; i < ins.length; i++) if (settleItem(ins[i], nowS)) inside = true;
    if (settleItem(it, nowS)) {
      this.redress(l);
      return true;
    }
    if (!inside) return false;
    this.rev++;
    if (l.riding) this.weightChanged?.(l.riding.on);
    return true;
  }

  /**
   * A thing lying about was made another kind where it lies by a system (the coffee maker's pot taken off: docs/V3/nodes/M2-rv.md):
   * drawn again as that at once, not when the round of the things comes to it
   */
  retype(l: Loose): void {
    if (l.item && l.madeAs !== l.item.item) this.redress(l);
  }

  /** an item's model made again (it is another kind now) */
  private redress(l: Loose): void {
    const item = l.item!;
    l.obj.clear();
    l.obj.name = `loose:${item.item}`;
    // (its box for packing is its model's)
    l.box = undefined;
    l.poseYaw = NaN;
    this.unmerge();
    this.dressItem(l, item);
    this.rev++;
    // (another kind, another weight perhaps: what it rides in carries that now)
    if (l.riding) this.weightChanged?.(l.riding.on);
  }

  /**
   * A thing lying about changed in itself (some taken off a stack, a thing put into a box or taken out of it):
   * lists of the things lying about are built again, and the thing, when it is said which, is marked as
   * touched, so that a place it belonged to lets it go and it is saved from then on (places.ts).
   */
  touch(l?: Loose): void {
    this.rev++;
    if (l) l.touched = true;
  }

  addTool(tool: Tool, x: number, y: number, z: number, yaw = 0): Loose {
    const l = this.make(null, tool, x, y, z, yaw);
    const look = this.mats.look(ownerOf(l), toolLook(tool));
    const obj = toolModel(tool);
    applyMaterials(obj, look);
    l.obj.add(obj);
    this.mergeDirty = true;
    this.measure(l);
    // its own model, when there is one, takes the stand-in's place
    void this.track(toolGlb(toolModelId(tool))).then((m) => {
      if (!m || !this.list.includes(l)) return;
      const real = cloneModel(m);
      applyMaterials(real, look);
      obj.removeFromParent();
      l.obj.add(real);
      this.unmerge();
      this.measure(l);
    });
    return l;
  }

  /**
   * The thing as it would lie, its models loaded (no materials: for its box, and for a ghost): a wheel on
   * its side with its tyre, a tool's or an item's own model or its stand-in.
   */
  async objectFor(h: { kind: 'part'; inst: PartInstance } | { kind: 'tool'; tool: Tool } | { kind: 'item'; item: ItemInstance }): Promise<THREE.Object3D> {
    const g = new THREE.Group();
    if (h.kind === 'part') {
      const inst = h.inst;
      const def = partDef(inst.part);
      const model = await partModel(inst.part);
      const obj = cloneModel(model);
      const flat = def.cat === 'rim' || def.cat === 'tire';
      if (flat) {
        obj.rotation.x = Math.PI / 2;
        obj.position.y = (def.rim?.width ?? def.tire?.width ?? 0.15) / 2;
      }
      g.add(obj);
      const t = inst.sub.tire;
      if (t && def.cat === 'rim') {
        const to = seatTyres(model, await partModel(t.part, inst.part), def.rim!, partDef(t.part).tire!.sidewall, !!t.flat);
        const wrap = new THREE.Group();
        wrap.add(to);
        wrap.rotation.x = Math.PI / 2;
        wrap.position.y = (def.rim?.width ?? 0.15) / 2;
        g.add(wrap);
      }
      return g;
    }
    if (h.kind === 'tool') {
      const m = await toolGlb(toolModelId(h.tool));
      g.add(m ? cloneModel(m) : toolModel(h.tool));
      return g;
    }
    const m = await itemGlb(itemModelOf(h.item));
    g.add(m ? cloneModel(m) : itemStandIn(h.item));
    return g;
  }

  /**
   * An item's model in its colours, to be shown somewhere — on a board of an open fridge: not a thing of the world
   * (nothing lies, is marked, weighed or saved by it). A stand-in at once, its own model when that is in; its box in
   * its own frame in userData.box (and `fitted` called whenever that changes). `owner`: its look's name, dropped
   * with dropShown.
   */
  shownItem(item: ItemInstance, owner: string, fitted: (g: THREE.Group) => void): THREE.Group {
    return this.shownHeld({ kind: 'item', item }, owner, fitted);
  }

  /**
   * Any held thing (item, tool, or vehicle part) rendered in its colours inside an open container (D5: plastic crates,
   * cardboard boxes, fridges, coolers, creels). Not a loose world entity; owner dropped via dropShown.
   */
  shownHeld(
    held: { kind: 'part'; inst: PartInstance } | { kind: 'tool'; tool: Tool } | { kind: 'item'; item: ItemInstance },
    owner: string,
    fitted: (g: THREE.Group) => void,
  ): THREE.Group {
    const g = new THREE.Group();
    const bindLamp = (look: CarLook): void => {
      if (owner.startsWith('nd-store:')) {
        const hostUid = owner.split(':')[1];
        const host = hostUid ? this.list.find((x) => x.uid === hostUid) : undefined;
        look.setCabinLamp(this.cabinLampOf(host?.riding?.on ?? null));
      }
    };
    if (held.kind === 'item') {
      const item = held.item;
      const look = this.mats.look(owner, itemPaint(item));
      bindLamp(look);
      const obj = itemStandIn(item);
      applyMaterials(obj, look);
      g.add(obj);
      g.userData.box = new THREE.Box3().setFromObject(obj);
      fitted(g);
      void this.track(itemGlb(itemModelOf(item))).then((m) => {
        if (!m || obj.parent !== g) return;
        const real = cloneModel(m);
        applyMaterials(real, look);
        (g.userData.box as THREE.Box3).setFromObject(real);
        obj.removeFromParent();
        g.add(real);
        fitted(g);
      });
      return g;
    }
    if (held.kind === 'tool') {
      const tool = held.tool;
      const look = this.mats.look(owner, toolLook(tool));
      bindLamp(look);
      const obj = toolModel(tool);
      applyMaterials(obj, look);
      g.add(obj);
      g.userData.box = new THREE.Box3().setFromObject(obj);
      fitted(g);
      void this.track(toolGlb(toolModelId(tool))).then((m) => {
        if (!m || obj.parent !== g) return;
        const real = cloneModel(m);
        applyMaterials(real, look);
        (g.userData.box as THREE.Box3).setFromObject(real);
        obj.removeFromParent();
        g.add(real);
        fitted(g);
      });
      return g;
    }
    const inst = held.inst;
    const def = partDef(inst.part);
    const look = this.mats.look(owner, partLook(inst));
    bindLamp(look);
    g.userData.box = new THREE.Box3(new THREE.Vector3(-0.08, 0, -0.08), new THREE.Vector3(0.08, 0.12, 0.08));
    fitted(g);
    void this.track(partModel(inst.part)).then((model) => {
      if (!g.parent) return;
      const obj = cloneModel(model);
      applyMaterials(obj, look);
      if (def.cat === 'rim' || def.cat === 'tire') {
        obj.rotation.x = Math.PI / 2;
        obj.position.y = (def.rim?.width ?? def.tire?.width ?? 0.15) / 2;
      }
      // Measure while detached so g's world rotation/tilt never inflates its local AABB.
      obj.updateMatrixWorld(true);
      const localBox = (g.userData.box as THREE.Box3).setFromObject(obj);
      g.add(obj);
      fitted(g);
      const t = inst.sub.tire;
      if (t && def.cat === 'rim') {
        const tl = this.mats.look(`${owner}+tire`, looseTireLook(t));
        bindLamp(tl);
        void this.track(partModel(t.part, inst.part)).then((tmodel) => {
          if (!g.parent) return;
          const to = seatTyres(model, tmodel, def.rim!, partDef(t.part).tire!.sidewall, !!t.flat);
          applyMaterials(to, tl);
          const wrap = new THREE.Group();
          wrap.add(to);
          wrap.rotation.x = Math.PI / 2;
          wrap.position.y = (def.rim?.width ?? 0.15) / 2;
          wrap.updateMatrixWorld(true);
          localBox.union(new THREE.Box3().setFromObject(wrap));
          g.add(wrap);
          fitted(g);
        });
      }
    });
    return g;
  }

  /** a shown thing's look let go, and where a shown thing is drawn told to its look */
  dropShown(owner: string): void {
    this.mats.drop(owner);
    this.mats.drop(`${owner}+tire`);
  }

  placeShown(owner: string, g: THREE.Object3D): void {
    this.mats.setFrameOf(owner, g.matrixWorld);
    this.mats.setFrameOf(`${owner}+tire`, g.matrixWorld);
  }

  /**
   * Where a thing held out would stand on a board of a piece of furniture the line of sight goes into (render space;
   * `box` the thing's own, `yaw` its heading; null: the line goes into none) — the home's to say (v3/nd-home
   * boardAim), the careful placing's to ask (v3/nd-place).
   */
  boards: ((eye: THREE.Vector3, dir: THREE.Vector3, box: ThingBox, yaw: number, grid: boolean, reach: number) => BoardAim | null) | null = null;

  /**
   * The piece of furniture a thing lying about stands in or hangs on, by name (null: none) — the home's to say
   * (v3/nd-home): the list of what a vehicle carries names it (docs/V3/plan/finish.md §十一 2).
   */
  keeper: ((l: Loose) => string | null) | null = null;

  /** a tool's look changed (a spray can's colour) */
  repaintTool(l: Loose): void {
    if (!l.tool) return;
    this.mats.set(ownerOf(l), toolLook(l.tool));
    this.unmerge();
  }

  private readonly outlineBuf: { root: THREE.Object3D; partId: number; extra: THREE.Object3D | null } = { root: this.root, partId: -1, extra: null };

  /** silhouette outline target for a loose item or specific device subtree (render/frame.ts; zero per-frame alloc) */
  outlineTarget(l: Loose | null, sub: THREE.Object3D | null = null): { root: THREE.Object3D; partId: number; extra: THREE.Object3D | null } | null {
    if (sub) {
      this.outlineBuf.root = sub;
      this.outlineBuf.partId = -1;
      this.outlineBuf.extra = null;
      return this.outlineBuf;
    }
    if (!l) return null;
    const id = this.mergeIds.get(l.uid) ?? -1;
    if (id > 0 && this.merged) {
      this.outlineBuf.root = this.merged.group;
      this.outlineBuf.partId = id;
      this.outlineBuf.extra = null;
      return this.outlineBuf;
    }
    for (const m of this.matteMerges.values()) {
      const mid = m.ids.get(l.uid) ?? -1;
      if (mid > 0) {
        this.outlineBuf.root = m.merged.group;
        this.outlineBuf.partId = mid;
        this.outlineBuf.extra = null;
        return this.outlineBuf;
      }
    }
    this.outlineBuf.root = l.obj;
    this.outlineBuf.partId = -1;
    this.outlineBuf.extra = null;
    return this.outlineBuf;
  }

  /** light up the thing the mark is on (null = none); or a look of a system's own (`owner`: a thing drawn in an open container, v3/nd-store, or a vessel atop a stove) */
  highlight(l: Loose | null, owner = ''): void {
    this.highlighted = l; this.highlightedOwner = owner;
    // When an explicit sub-owner is requested (e.g. vessel atop stove), suppress lighting the parent loose stove underneath
    const id = l && !owner ? (this.mergeIds.get(l.uid) ?? -1) : -1;
    if (id !== this.litId) {
      this.mergedLook?.setHighlight(id > 0 ? id : null);
      this.litId = id;
    }
    let own = !!l && !owner && id < 0;
    for (const m of this.matteMerges.values()) {
      const mid = l && !owner ? (m.ids.get(l.uid) ?? -1) : -1;
      if (mid > 0) own = false;
      if (mid !== m.lit) {
        m.look.setHighlight(mid > 0 ? mid : null);
        m.lit = mid;
      }
    }
    this.mats.highlight(owner || (l && own ? ownerOf(l) : ''));
  }

  private unmerge(): void {
    this.mergeDirty = true;
    this.mergeStats.cancelled += this.mergeJobs.length;
    for (const job of this.mergeJobs) job.merged.dispose();
    this.mergeJobs.length = 0;
    for (const m of this.matteMerges.values()) {
      if (m.lit > 0) m.look.setHighlight(null);
      m.merged.dispose();
    }
    this.matteMerges.clear();
    if (!this.merged) return;
    this.merged.dispose();
    this.merged = null;
    this.mergeIds.clear();
    this.mergedAs.clear();
    if (this.litId > 0) this.mergedLook?.setHighlight(null);
    this.litId = -1;
  }

  /**
   * Synchronously finalize the static loose merge during loading barriers (after `settled()`),
   * preventing post-load unmerged draw spikes and multi-second background snapshot churn.
   */
  flushMerge(): void {
    if (this.loads.size) return;
    if (this.list.some((l) => !l.resting)) return;
    for (const l of this.list) {
      if (l.fresh !== undefined && (l.seatHow === 'given' || l.seatHow === 'laid')) {
        l.fresh = undefined;
        this.shapeStamp?.forget(l.obj);
      }
    }
    const prevJobs = this.jobsOn;
    // Cancel any partial sliced job and build once synchronously during the loading screen.
    if (this.mergeJobs.length) {
      for (const job of this.mergeJobs) job.merged.dispose();
      this.mergeJobs.length = 0;
      this.mergeDirty = true;
    }
    if (!this.mergeDirty && (this.merged || this.matteMerges.size)) return;
    (this as unknown as { jobsOn: boolean }).jobsOn = false;
    try {
      this.tryMerge();
    } finally {
      (this as unknown as { jobsOn: boolean }).jobsOn = prevJobs;
    }
  }

  /** merge what lies still, once every model is in and nothing is falling */
  private tryMerge(): void {
    if (this.mergeDirty && this.mergeJobs.length) this.unmerge();
    if (!this.mergeDirty || this.loads.size || this.list.some((l) => !l.resting)) return;
    // The placement producer owns the exact interval; the originals keep their complete pop animation.
    if (this.quietOn && this.list.some(l => this.placementAnimating.has(l) && !l.riding
      && !this.grimeHeld.has(l.uid) && !this.paintHeld.has(l.uid) && !this.apart.has(l.uid) && !l.obj.userData.ownLook)) {
      this.mergeStats.quietFrames++;
      return;
    }
    this.mergeDirty = false;
    if (this.merged || this.matteMerges.size) this.unmerge();
    this.mergeDirty = false;
    type Entry = { id: number; uid: string; object: THREE.Object3D; readLook?: () => LookOf; look: LookOf };
    const entries: Entry[] = [];
    const matte = new Map<number, Entry[]>();
    const o = this.core.origin;
    const ox = o ? o.x : 0;
    const oy = o ? o.y : 0;
    const oz = o ? o.z : 0;
    let nearOrigin = false;
    let sumX = 0;
    let sumY = 0;
    let sumZ = 0;
    let mergeCount = 0;
    for (const l of this.list) {
      // (what rides on a vehicle moves with it: not merged; what is being cleaned has its mask;
      //  a rim with a mounted tyre carries two independent looks — rim and +tire — so keep it unmerged)
      if (l.riding || this.grimeHeld.has(l.uid) || this.paintHeld.has(l.uid) || this.apart.has(l.uid) || l.part?.sub.tire) continue;
      // (a thing with a look of its own — a fish — is drawn by itself)
      if (l.obj.userData.ownLook) continue;
      // Ensure static pose (including side-lying shelf items) is stamped on l.obj before MergedCar snapshots matrices
      this.poseStatic(l);
      const dx = l.x - ox;
      const dy = l.y - oy;
      const dz = l.z - oz;
      if (dx * dx + dy * dy + dz * dz <= 2048 * 2048) nearOrigin = true;
      sumX += l.x;
      sumY += l.y;
      sumZ += l.z;
      mergeCount++;
      const look: LookOf = looseMergeLook(l);
      // (a gloss of its own: with the others of that gloss)
      if (look.matte !== undefined) {
        let lot = matte.get(look.matte);
        if (!lot) matte.set(look.matte, (lot = []));
        lot.push({ id: lot.length + 1, uid: l.uid, object: l.obj, look });
        continue;
      }
      const id = entries.length + 1;
      this.mergeIds.set(l.uid, id);
      this.mergedAs.set(id, {
        dirt: look.dirt ?? 0,
        rust: look.rust ?? 0,
        crust: look.crust ?? 0,
        wear: look.wear ?? 0,
        polish: look.sheen ?? 0,
        paint: look.paint,
        cleanable: look.cleanable !== false,
      });
      entries.push({ id, uid: l.uid, object: l.obj, look });
    }
    if (!entries.length && !matte.size) return;
    // Anchor mergeRoot near the active floating origin (or the items' centroid when origin is un-rebased) so
    // MergedCar bakes vertices in small local Float32 coordinates rather than huge highway world metres.
    const ax = nearOrigin ? Math.round(ox) : mergeCount ? Math.round(sumX / mergeCount) : 0;
    const ay = nearOrigin ? Math.round(oy) : mergeCount ? Math.round(sumY / mergeCount) : 0;
    const az = nearOrigin ? Math.round(oz) : mergeCount ? Math.round(sumZ / mergeCount) : 0;
    this.mergeAnchorX = ax;
    this.mergeAnchorY = ay;
    this.mergeAnchorZ = az;
    this.mergeRoot.position.set(ax, ay, az);
    this.root.updateMatrixWorld(true);
    const moves = (o: THREE.Object3D): boolean => MOVES.test(o.name) || !!o.userData.mover;
    if (this.jobsOn) {
      // Ids belong to a published batch only; original meshes keep drawing until it is complete.
      this.mergeIds.clear(); this.mergedAs.clear();
      const queue = (lot: Entry[], gloss?: number): void => {
        for (const e of lot) {
          const l = this.list.find(l => l.uid === e.uid)!;
          e.readLook = () => looseMergeLook(l);
        }
        const at = performance.now();
        const snapshot = new MergeSnapshot(this.mergeRoot, lot, moves, this.leasesOn && this.captureOn);
        const elapsed = performance.now() - at;
        this.mergeStats.snapshotMs += elapsed;
        this.mergeStats.snapshotMaxMs = Math.max(this.mergeStats.snapshotMaxMs, elapsed);
        this.mergeStats.queued++;
        const lease = this.leasesOn ? {
          beforeMesh: (mesh: THREE.Mesh): boolean => {
            const beforeArrays = snapshot.captureStats.arrays, beforeBytes = snapshot.captureStats.bytes;
            const start = performance.now(), valid = snapshot.validMesh(mesh), ms = performance.now() - start;
            this.mergeStats.captureArrays += snapshot.captureStats.arrays - beforeArrays;
            this.mergeStats.captureBytes += snapshot.captureStats.bytes - beforeBytes;
            this.mergeStats.leaseReads++; this.mergeStats.leaseReadMs += ms;
            this.mergeStats.leaseReadMaxMs = Math.max(this.mergeStats.leaseReadMaxMs, ms);
            return valid;
          },
          beforePublish: (): boolean => {
            const start = performance.now(), valid = snapshot.valid(), ms = performance.now() - start;
            this.mergeStats.publishGuards++; this.mergeStats.publishGuardMs += ms;
            this.mergeStats.publishGuardMaxMs = Math.max(this.mergeStats.publishGuardMaxMs, ms);
            return valid;
          },
        } : undefined;
        this.mergeJobs.push({ merged: new MergedCar(this.mergeRoot, lot, moves, true, lease), entries: lot, snapshot, matte: gloss });
      };
      if(entries.length) queue(entries);
      for(const [gloss,lot] of matte) queue(lot,gloss);
      return;
    }
    if (entries.length) {
      const merged = new MergedCar(this.mergeRoot, entries, moves);
      this.mergeRoot.add(merged.group);
      const look = this.mats.look('merged', { paint: 0x8f3a2c, paint2: 0xd8d4c8 });
      applyMaterials(merged.group, look, true);
      look.setCarFrame(this.mergeRoot.matrixWorld);
      merged.castThroughHull(false);
      this.merged = merged;
      this.mergedLook = look;
    }
    for (const [gloss, lot] of matte) {
      const merged = new MergedCar(this.mergeRoot, lot, moves);
      this.mergeRoot.add(merged.group);
      const look = this.mats.look(`merged:matte:${gloss}`, { paint: 0x8f3a2c, paint2: 0xd8d4c8, matte: gloss });
      applyMaterials(merged.group, look, true);
      look.setCarFrame(this.mergeRoot.matrixWorld);
      merged.castThroughHull(false);
      this.matteMerges.set(gloss, { merged, look, ids: new Map(lot.map((e) => [e.uid, e.id])), lit: -1 });
    }
  }

  /** Soft work budget per mesh/material; exact snapshot validation is measured separately. */
  private stepMerge(): void {
    const job = this.mergeJobs[0];
    if (this.mergeDirty || !job) return;
    const guardAt = performance.now();
    const valid = job.snapshot.valid(!this.leasesOn);
    const guardMs = performance.now() - guardAt;
    this.mergeStats.guardMs += guardMs;
    this.mergeStats.guardMaxMs = Math.max(this.mergeStats.guardMaxMs, guardMs);
    if (!valid) { this.unmerge(); return; }
    const buildAt = performance.now();
    let ready: boolean;
    try { ready = job.merged.step(2.5); }
    catch (error) { if (error instanceof MergeLeaseInvalidated) { this.unmerge(); return; } throw error; }
    const buildMs = performance.now() - buildAt;
    this.mergeStats.buildMs += buildMs;
    this.mergeStats.buildMaxMs = Math.max(this.mergeStats.buildMaxMs, buildMs);
    if (!ready) return;
    this.mergeJobs.shift();
    this.mergeStats.completed++;
    const { merged, entries, matte } = job;
    this.mergeRoot.add(merged.group);
    const look = this.mats.look(matte === undefined ? 'merged' : `merged:matte:${matte}`, { paint: 0x8f3a2c, paint2: 0xd8d4c8, ...(matte === undefined ? {} : { matte }) });
    applyMaterials(merged.group, look, true);
    look.setCarFrame(this.mergeRoot.matrixWorld);
    merged.castThroughHull(false);
    if (matte === undefined) {
      for (const e of entries) {
        this.mergeIds.set(e.uid, e.id);
        this.mergedAs.set(e.id, {
          dirt: e.look.dirt ?? 0,
          rust: e.look.rust ?? 0,
          crust: e.look.crust ?? 0,
          wear: e.look.wear ?? 0,
          polish: e.look.sheen ?? 0,
          paint: e.look.paint,
          cleanable: e.look.cleanable !== false,
        });
      }
      this.merged = merged;
      this.mergedLook = look;
    } else this.matteMerges.set(matte, { merged, look, ids: new Map(entries.map(e => [e.uid, e.id])), lit: -1 });
    this.highlight(this.highlighted, this.highlightedOwner);
  }

  private make(part: PartInstance | null, tool: Tool | null, x: number, y: number, z: number, yaw: number, item: ItemInstance | null = null): Loose {
    n++;
    const obj = new THREE.Group();
    obj.name = `loose:${part?.part ?? tool?.kind ?? item?.item}`;
    this.root.add(obj);
    const l: Loose = { uid: `l${n.toString(36)}`, part, tool, item, x, y, z, yaw, vy: 0, resting: false, obj, radius: 0.3, mid: 0.2 };
    this.list.push(l);
    this.rev++;
    return l;
  }

  private measure(l: Loose): void {
    // (its model came in: its box for the hand and for lying on things measured anew — the model took the stand-in's place, as many children as before)
    this.hitBoxes.delete(l.obj);
    const box = new THREE.Box3();
    l.obj.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(l.obj.matrixWorld).invert();
    box.setFromObject(l.obj);
    box.applyMatrix4(inv);
    if (box.isEmpty()) return;
    const size = box.getSize(new THREE.Vector3());
    l.radius = Math.max(0.12, Math.max(size.x, size.z, size.y) * 0.5);
    l.mid = (box.min.y + box.max.y) / 2;
    // (its model come in: lying on something, it lies on it as this shape)
    this.reshaped(l);
  }

  remove(l: Loose): void {
    l.lie = undefined;
    this.placementAnimating.delete(l);
    this.shapeStamp?.forget(l.obj);
    if (!this.jobsOn || !this.removeFromMerge(l)) this.unmerge();
    if (this.highlighted === l) this.highlight(null);
    this.rev++;
    // (what lay on it comes down onto what is under it)
    this.dropAbove(l);
    const i = this.list.indexOf(l);
    if (i >= 0) this.list.splice(i, 1);
    l.obj.removeFromParent();
    this.mats.drop(ownerOf(l));
    this.mats.drop(`${ownerOf(l)}+tire`);
  }

  /** Remove only owned index ranges. Current dropAbove in remove() remains authoritative. */
  private removeFromMerge(l: Loose): boolean {
    if(this.mergeDirty||this.mergeJobs.length)return false;
    const id=this.mergeIds.get(l.uid);
    if(id!==undefined&&this.merged){
      if(!this.merged.removePart(id))return false;
      this.mergeStats.removals++;
      this.mergeIds.delete(l.uid);this.mergedAs.delete(id);
      if(this.litId===id){this.mergedLook?.setHighlight(null);this.litId=-1;}
      if(!this.mergeIds.size){this.merged.dispose();this.merged=null;}
      return true;
    }
    for(const [gloss,lot]of this.matteMerges){
      const id=lot.ids.get(l.uid);if(id===undefined)continue;
      if(!lot.merged.removePart(id))return false;
      this.mergeStats.removals++;
      lot.ids.delete(l.uid);
      if(lot.lit===id){lot.look.setHighlight(null);lot.lit=-1;}
      if(!lot.ids.size){lot.merged.dispose();this.matteMerges.delete(gloss);}
      return true;
    }
    return true;
  }

  /** drop it from where it is: it falls onto the surface below (what lay on it comes down too) */
  drop(l: Loose): void {
    this.dropAbove(l);
    if (l.riding) this.applyItemLamp(l, LAMP_OFF);
    l.resting = false;
    l.vy = 0;
    l.riding = null;
    l.lie = undefined;
    l.landing = undefined;
    l.fly = null;
    this.unseat(l);
    this.rev++;
    this.unmerge();
  }

  /**
   * Throw it from where it is (Nomad Drive's throw, the only time a thing flies): it flies with this velocity (m/s, world)
   * turning `spin` rad/s, bounces off walls and things, comes down, slides and stops — slower than 0.12 m/s for 0.35 s —
   * and lies there as a thing let fall does; 8 s in the air, or 150 m below, it is put on the surface there.
   */
  fling(l: Loose, v: { x: number; y: number; z: number }, spin: number = THROW.spin): void {
    this.drop(l);
    l.fly = { vx: v.x, vy: v.y, vz: v.z, spin, t: 0, still: 0, fromY: l.y };
  }

  /** how far a thing's lowest point is above its origin (m; below it: less than 0), as its model stands */
  bottomOf(l: Loose): number {
    this.hitBoxOf(l);
    return this.hitBoxes.get(l.obj)?.low ?? 0;
  }

  /** a thing's own box as its model stands (its own frame, snug: its meshes' and nothing more); null while it has no model nor stand-in */
  snugBoxOf(l: Loose): ThingBox | null {
    this.hitBoxOf(l);
    const r = this.hitBoxes.get(l.obj)?.raw;
    return r && !r.isEmpty() ? { minX: r.min.x, maxX: r.max.x, minY: r.min.y, maxY: r.max.y, minZ: r.min.z, maxZ: r.max.z } : null;
  }

  /** a thing's base footprint (the lowest 10 cm of its meshes, its own frame): what actually meets a sloped ground so an overhanging tabletop or side handles do not lift it */
  baseBoxOf(l: Loose): ThingBox | null {
    this.hitBoxOf(l);
    const b = this.hitBoxes.get(l.obj)?.base;
    return b && !b.isEmpty() ? { minX: b.min.x, maxX: b.max.x, minY: b.min.y, maxY: b.max.y, minZ: b.min.z, maxZ: b.max.z } : null;
  }

  /** it stays where it is now, at rest (put down just so: nothing to fall) */
  rest(l: Loose): void {
    if (l.riding) this.applyItemLamp(l, LAMP_OFF);
    l.resting = true;
    l.vy = 0;
    l.riding = null;
    l.landing = undefined;
    l.fly = null;
    this.unseat(l);
    this.rev++;
    this.unmerge();
    this.mergeDirty = true;
  }

  /**
   * It lies with its lowest point on this surface (world height) — a place laying what lies about in plain sight on its
   * ground (`ground`: the ground as drawn is found under it, as for a thing let fall — never moved aside) or on a counter,
   * a shelf, a pump of its own (the height kept); set on it again as its model comes in.
   */
  seat(l: Loose, y: number, ground = false, center = false): void {
    this.rest(l);
    const box = this.snugBoxOf(l) ?? POINT;
    if (ground) {
      l.seatCenter = false;
      this.settleOn(l, box, this.supportFor(box, l.x, l.z, l.yaw, y + 0.3, l), 'laid');
      return;
    }
    l.seat = y;
    l.seatLow = box.minY;
    l.seatHow = 'given';
    if (center) {
      l.seatCenter = true;
      l.seatX = l.x;
      l.seatZ = l.z;
      const lb = lieBox(box, l.lie);
      const cx = (lb.minX + lb.maxX) / 2;
      const cz = (lb.minZ + lb.maxZ) / 2;
      l.seatCx = cx;
      l.seatCz = cz;
      l.x = l.seatX - Math.cos(l.yaw) * cx + Math.sin(l.yaw) * cz;
      l.z = l.seatZ - Math.sin(l.yaw) * cx - Math.cos(l.yaw) * cz;
      l.y = y + REST_GAP - lb.minY;
      l.seatLow = lb.minY;
      return;
    }
    l.seatCenter = false;
    l.y = y + REST_GAP - box.minY;
  }

  /** it lies on a carrier from now on, where it is (or at a place in the carrier's frame already known) */
  ride(l: Loose, on: Carrier, at?: { pos: THREE.Vector3; rot: THREE.Quaternion }): void {
    if (at) {
      l.riding = { on, pos: at.pos.clone(), rot: at.rot.clone() };
    } else {
      on.frame.updateMatrixWorld(true);
      const o = this.core.origin;
      const pos = on.frame.worldToLocal(this.va.set(l.x - o.x, l.y - o.y, l.z - o.z)).clone();
      // its turn relative to the carrier's (clone: this.qa is reused every frame in follow())
      const q = new THREE.Quaternion().setFromAxisAngle(Y_AXIS, -l.yaw);
      if (l.lie) q.multiply(l.lie === 'z' ? LIE_Z : LIE_X);
      const rot = on.frame.getWorldQuaternion(this.qa).invert().multiply(q).clone();
      l.riding = { on, pos, rot };
    }
    l.resting = true;
    l.fly = null;
    this.applyItemLamp(l, this.cabinLampOf(on));
    this.mergeDirty = true;
    this.rev++;
  }

  // ------------------------------------------------------------------ coming to rest (docs/V3/plan/finish.md §十九 step 6)

  /**
   * What a thing with this box (its own frame), its base at (x, ·, z) turned `yaw`, comes down onto from `fromY` (world:
   * its lowest point as it starts): the ground as drawn and the floors under its middle and its four corners — the highest
   * of them, so that no corner sinks — a vehicle's surface under its middle, or the top of a thing lying about straight
   * under its middle (a chest's lid, a table's top, a chair's seat: as Nomad Drive puts a thing on the surface its ray
   * meets). `self`: the thing itself, not under itself.
   */
  supportFor(box: ThingBox, x: number, z: number, yaw: number, fromY: number, self: Loose | null = null): Support {
    const foot = (self ? this.baseBoxOf(self) : null) ?? box;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const cx = (foot.minX + foot.maxX) / 2;
    const cz = (foot.minZ + foot.maxZ) / 2;
    const mx = x + cx * c - cz * s;
    const mz = z + cx * s + cz * c;
    // (its base plan, a point every 30 cm or so, its edges and corners among them: the drawn ground is straight between
    // its points 2-8 m apart, with a crease along every triangle's edge — a table straddling one stood a leg 2 cm into it)
    const pts = this.footPoints(foot, x, z, c, s);
    let y = -Infinity;
    for (let i = 0; i < pts.length; i += 2) {
      const g = this.surfaceAt(pts[i], pts[i + 1], fromY);
      if (g > y) y = g;
    }
    let on: Carrier | null = null;
    for (const cr of this.carriers()) {
      const v = cr.surfaceAt(mx, mz, fromY);
      if (v !== null && v > y) {
        y = v;
        on = cr;
      }
      const cz = cr.openCargoZoneAt?.(mx, fromY, mz, 0.06);
      if (cz && cr.cargoZoneFloorAt) {
        const fy = cr.cargoZoneFloorAt(mx, mz, cz);
        if (fy <= fromY + 0.08 && fy > y) {
          y = fy;
          on = cr;
        }
      }
    }
    // a thing lying about straight under its middle: it lies on its top there, or on what of it (or of what else lies
    // there) stands a little higher under the rest of it — a chest's iron bands — but not on what rises well over it
    // there, a chair's back over its seat
    // — and only if it is under most of it (a chest's clasp under the middle of a seed packet held to its side is no
    // place to put it: it comes down beside the chest, in its way)
    let under: Loose | null = null;
    const t = this.topUnder(mx, mz, fromY, self);
    if (t && t.y >= y - 0.015) {
      const most = t.y + 0.08;
      let top = t.y;
      let hits = 0;
      const n = pts.length / 2 - 1;
      for (let i = 2; i < pts.length; i += 2) {
        const u = this.topUnder(pts[i], pts[i + 1], Math.min(fromY, most), self);
        if (!u || u.y < t.y - 0.15) continue;
        hits++;
        if (u.y > top) top = u.y;
      }
      if (hits * 2 >= n) {
        y = top;
        under = t.l;
        on = t.l.riding?.on ?? null;
      }
    }
    return { y, on, under };
  }

  private readonly feet: number[] = [];
  /** points over a thing's plan at its base (x, z) turned (c, s): its middle first, then a grid over it out to its edges and corners, 30 cm apart or closer (at most 6 a side) */
  private footPoints(box: ThingBox, x: number, z: number, c: number, s: number): number[] {
    const out = this.feet;
    out.length = 0;
    const cx = (box.minX + box.maxX) / 2;
    const cz = (box.minZ + box.maxZ) / 2;
    out.push(x + cx * c - cz * s, z + cx * s + cz * c);
    const w = box.maxX - box.minX;
    const d = box.maxZ - box.minZ;
    if (w <= 0 && d <= 0) return out;
    const nu = Math.min(6, Math.max(2, Math.ceil(w / 0.3) + 1));
    const nw = Math.min(6, Math.max(2, Math.ceil(d / 0.3) + 1));
    for (let i = 0; i < nu; i++) {
      const lx = box.minX + (w * i) / (nu - 1);
      for (let j = 0; j < nw; j++) {
        const lz = box.minZ + (d * j) / (nw - 1);
        out.push(x + lx * c - lz * s, z + lx * s + lz * c);
      }
    }
    return out;
  }

  /** the highest top of a thing lying about straight under (x, z) and not above fromY (world): a ray down onto its meshes */
  topUnder(x: number, z: number, fromY: number, self: Loose | null = null): { y: number; l: Loose } | null {
    const o = this.core.origin;
    const best = { y: -Infinity, l: null as Loose | null };
    const from = this.tuFrom.set(x - o.x, fromY + 1e-4 - o.y, z - o.z);
    for (const m of this.list) {
      if (m === self || m.shut || m.fly || !m.resting) continue;
      if (Math.abs(m.x - x) > m.radius * 1.5 + 0.1 || Math.abs(m.z - z) > m.radius * 1.5 + 0.1) continue;
      const b = this.snugBoxOf(m);
      if (!b || m.y + b.minY > fromY || m.y + b.maxY <= best.y) continue;
      // (not what lies on the thing itself: a stack is not turned upside down)
      if (self && this.onTopOf(m, self)) continue;
      m.obj.updateMatrixWorld(true);
      const far = fromY - (m.y + b.minY) + 0.01;
      m.obj.traverse((ob) => {
        const mesh = ob as THREE.Mesh;
        if (!mesh.isMesh) return;
        const h = castMesh(mesh, from, DOWN, far);
        if (!h) return;
        const y = h.point.y + o.y;
        if (y > best.y) {
          best.y = y;
          best.l = m;
        }
      });
    }
    return best.l ? { y: best.y, l: best.l } : null;
  }
  private readonly tuFrom = new THREE.Vector3();

  /** does m lie on `l`, or on what lies on it, and so on */
  private onTopOf(m: Loose, l: Loose): boolean {
    let u = m.under;
    for (let i = 0; u && i < 16; i++, u = u.under) if (u === l) return true;
    return false;
  }

  /**
   * What a thing with this box, its base at (x, y, z) turned `yaw`, would be in the way of: its box shrunk (to 85 %, as
   * Nomad Drive tests a drop) against the boxes of the things lying about and the world's solids — walls, props, a
   * vehicle's body — what it lies on (`under`) and the vehicle it rides (`on`) not counted. A word for what (for the
   * harness), or null: nothing.
   */
  blockerAt(box: ThingBox, x: number, y: number, z: number, yaw: number, self: Loose | null, under: Loose | null, on: Carrier | null, shrink: number = DROP_SHRINK): string | null {
    const kx = ((box.maxX - box.minX) * (1 - shrink)) / 2;
    const ky = ((box.maxY - box.minY) * (1 - shrink)) / 2;
    const kz = ((box.maxZ - box.minZ) * (1 - shrink)) / 2;
    const foot = footprint({ minX: box.minX + kx, maxX: box.maxX - kx, minY: 0, maxY: 0, minZ: box.minZ + kz, maxZ: box.maxZ - kz }, x, z, yaw);
    const y0 = y + box.minY + ky;
    const y1 = y + box.maxY - ky;
    const reach = Math.hypot(foot.hx, foot.hz);
    for (const m of this.list) {
      if (m === self || m === under || m.shut || m.fly) continue;
      if (Math.abs(m.x - foot.x) > m.radius * 1.5 + reach + 0.1 || Math.abs(m.z - foot.z) > m.radius * 1.5 + reach + 0.1) continue;
      const b = this.snugBoxOf(m);
      if (!b || m.y + b.maxY <= y0 || m.y + b.minY >= y1) continue;
      if (rectsOverlap(foot, footprint(b, m.x, m.z, m.yaw))) return `thing:${m.item?.item ?? m.part?.part ?? m.tool?.kind}`;
    }
    if (this.solidsNear) {
      const near = this.near;
      near.length = 0;
      this.solidsNear(foot.x, foot.z, reach + 0.5, near);
      const body = on?.solid?.solid;
      const ownTag = on?.solidTag ?? '';
      const checkY = y + box.minY + Math.max(0.05, (box.maxY - box.minY) * 0.25);
      const carriers = this.carriers();
      for (const b of near) {
        if (b === body || b.y1 <= y0 + 0.02 || b.y0 >= y1 - 0.01) continue;
        // Inside a composite walkable vehicle (RV/camper/truck), NEVER skip its interior walls or roof solids!
        // Only skip supporting floor/step slabs underneath or non-flight body shells for regular cars.
        if (ownTag && b.tag.startsWith(ownTag)) {
          const isWallOrRoof = b.tag.endsWith(':wall') || b.tag.endsWith(':roof');
          if (!isWallOrRoof && (b.floor || shrink >= 1)) continue;
        }
        // Exempt a carrier's solid :body shell whenever the item is inside/entering an open non-wall cargo zone.
        if (b.tag.endsWith(':body')) {
          let owner: Carrier | null = ownTag && b.tag.startsWith(ownTag) ? on : null;
          if (!owner) {
            for (let ci = 0; ci < carriers.length; ci++) {
              const cr = carriers[ci];
              if (cr.solidTag && b.tag.startsWith(cr.solidTag)) {
                owner = cr;
                break;
              }
            }
          }
          if (owner?.openCargoZoneAt?.(foot.x, checkY, foot.z, 0.08, true)) continue;
        }
        if (rectsOverlap(foot, b)) return `solid:${b.tag}`;
      }
    }
    return null;
  }

  /**
   * Would a thing with this box, let go with its base at (x, y, z) turned `yaw`, come to rest in the way of something
   * (Nomad Drive refuses the drop then: 位置被挡住，无法在此丢弃)? Where it would lie, if it may.
   */
  dropPose(box: ThingBox, x: number, y: number, z: number, yaw: number): { ok: boolean; why: string; y: number; support: Support } {
    const sup = this.supportFor(box, x, z, yaw, y + box.minY + 0.05);
    if (!Number.isFinite(sup.y)) return { ok: false, why: 'no ground', y, support: sup };
    const at = sup.y + REST_GAP - box.minY;
    const why = this.blockerAt(box, x, at, z, yaw, null, sup.under, sup.on);
    return { ok: !why, why: why ?? '', y: at, support: sup };
  }

  /** the thing lies on this surface from now on (and rides with the vehicle it is on there); what it lies on is changed by it */
  private settleOn(l: Loose, box: ThingBox, sup: Support, how: 'fell' | 'laid' | 'given'): void {
    l.y = sup.y + REST_GAP - box.minY;
    l.vy = 0;
    l.resting = true;
    l.seat = sup.y;
    l.seatLow = box.minY;
    l.seatHow = how;
    l.under = sup.under;
    l.fresh = 0;
    l.fly = null;
    l.landing = undefined;
    this.mergeDirty = true;
    this.rev++;
    // (a place's table something was put on is one's own from then on, as a box something was put into is)
    if (sup.under) this.touch(sup.under);
    if (sup.on) this.ride(l, sup.on);
    else if (l.riding) l.riding = null;
  }

  private unseat(l: Loose): void {
    this.shapeStamp?.forget(l.obj);
    l.seat = undefined;
    l.seatLow = undefined;
    l.seatHow = undefined;
    l.under = null;
    l.fresh = undefined;
  }

  /** find an open non-wall cargo zone carrier at (wx, wy, wz) (zero alloc) */
  private findOpenCargoZone(wx: number, wy: number, wz: number, margin: number, prefer: Carrier | null = null): { cr: Carrier; zone: CargoZone } | null {
    if (prefer?.openCargoZoneAt) {
      const z = prefer.openCargoZoneAt(wx, wy, wz, margin);
      if (z) {
        this.zoneHit.cr = prefer;
        this.zoneHit.zone = z;
        return this.zoneHit as { cr: Carrier; zone: CargoZone };
      }
    }
    const carriers = this.carriers();
    for (let i = 0; i < carriers.length; i++) {
      const cr = carriers[i];
      if (cr === prefer || !cr.openCargoZoneAt) continue;
      const z = cr.openCargoZoneAt(wx, wy, wz, margin);
      if (z) {
        this.zoneHit.cr = cr;
        this.zoneHit.zone = z;
        return this.zoneHit as { cr: Carrier; zone: CargoZone };
      }
    }
    return null;
  }

  /** clamp inward slightly, tag l.stow, immediately ride on `cr` and re-weigh */
  private captureInCargoZone(l: Loose, box: ThingBox, cr: Carrier, zone: CargoZone, sup: Support): void {
    const hx = (box.maxX - box.minX) * 0.5;
    const hz = (box.maxZ - box.minZ) * 0.5;
    let cur = sup;
    if (cr.clampToCargoZone) {
      const cy = Math.max(l.y, cur.y) + Math.max(0.02, -box.minY);
      cr.clampToCargoZone(l.x, cy, l.z, zone, hx, hz, this.clampOut);
      const moved = Math.hypot(this.clampOut.x - l.x, this.clampOut.z - l.z) > 1e-4;
      l.x = this.clampOut.x;
      l.z = this.clampOut.z;
      if (moved) {
        const ns = this.supportFor(box, l.x, l.z, l.yaw, Math.max(l.y, cur.y) + box.minY + 0.15, l);
        if (Number.isFinite(ns.y) && (ns.on === cr || ns.under?.riding?.on === cr)) cur = ns;
      }
    }
    let y = cur.y;
    let under = cur.under?.riding?.on === cr ? cur.under : null;
    if (cr.cargoZoneFloorAt) {
      const fy = cr.cargoZoneFloorAt(l.x, l.z, zone);
      if (!Number.isFinite(y) || y < fy - 0.05) {
        y = fy;
        under = null;
      }
    }
    this.capSup.y = y;
    this.capSup.on = cr;
    this.capSup.under = under;
    l.stow = zone.id;
    this.settleOn(l, box, this.capSup, 'fell');
    this.reseatAbove(l);
    this.weightChanged?.(cr);
  }

  /** a thing let fall comes down where it is: on the surface under it; in the way of something there, moved to the nearest place within a metre clear of everything */
  private land(l: Loose, box: ThingBox, sup: Support): void {
    const targetCr = sup.on ?? sup.under?.riding?.on ?? null;
    if (targetCr) {
      const hitZone = this.findOpenCargoZone(l.x, Math.max(l.y + box.minY, sup.y) + 0.04, l.z, 0.06, targetCr);
      if (hitZone && hitZone.cr === targetCr) {
        this.captureInCargoZone(l, box, targetCr, hitZone.zone, sup);
        return;
      }
    }
    let s = sup;
    if (this.blockerAt(box, l.x, s.y + REST_GAP - box.minY, l.z, l.yaw, l, s.under, s.on)) {
      const free = this.freeSpot(l, box, l.x, l.z, l.y + box.minY + 0.05);
      if (free) {
        l.x = free.x;
        l.z = free.z;
        s = free.sup;
      }
    }
    this.settleOn(l, box, s, 'fell');
    this.reseatAbove(l);
  }

  /** the nearest place within a metre of (x, z) where the thing lies in nothing's way (Nomad Drive's placement correction), and what it lies on there */
  private freeSpot(l: Loose, box: ThingBox, x: number, z: number, fromY: number): { x: number; z: number; sup: Support } | null {
    for (let r = 0.1; r <= 1.0001; r += 0.1) {
      const n = Math.max(8, Math.min(24, Math.round((2 * Math.PI * r) / 0.1)));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * 2 * Math.PI;
        const px = x + Math.cos(a) * r;
        const pz = z + Math.sin(a) * r;
        const sup = this.supportFor(box, px, pz, l.yaw, fromY, l);
        if (!Number.isFinite(sup.y) || this.blockerAt(box, px, sup.y + REST_GAP - box.minY, pz, l.yaw, l, sup.under, sup.on)) continue;
        return { x: px, z: pz, sup };
      }
    }
    return null;
  }

  /** its shape changed (its model come in; set straight by whoever drew it falling): lying on something, it lies on it as this shape, and so does what lies on it */
  private reshaped(l: Loose): void {
    if (!l.resting || l.fly || l.seat === undefined) return;
    const box = this.snugBoxOf(l) ?? POINT;
    const lb = l.seatCenter ? lieBox(box, l.lie) : box;
    const cx = l.seatCenter ? (lb.minX + lb.maxX) / 2 : 0;
    const cz = l.seatCenter ? (lb.minZ + lb.maxZ) / 2 : 0;
    if (
      l.seatLow !== undefined &&
      Math.abs(lb.minY - l.seatLow) < 5e-4 &&
      (!l.seatCenter || (Math.abs(cx - (l.seatCx ?? 0)) < 5e-4 && Math.abs(cz - (l.seatCz ?? 0)) < 5e-4)) &&
      l.seatHow !== 'fell'
    )
      return;
    this.reseat(l, box);
    if (l.seatHow === 'fell' && this.blockerAt(box, l.x, l.y, l.z, l.yaw, l, l.under ?? null, l.riding?.on ?? null)) this.land(l, box, this.supportFor(box, l.x, l.z, l.yaw, l.y + box.minY + 0.05, l));
    this.reseatAbove(l);
  }

  /** set on its surface again (found again under it — from `fromY` down, by default just over where it lay — unless it was given) */
  private reseat(l: Loose, box: ThingBox, fromY = l.seat! + 0.05): void {
    if (l.seatHow === 'given') {
      if (l.seatCenter && l.seatX !== undefined && l.seatZ !== undefined) {
        const lb = lieBox(box, l.lie);
        const cx = (lb.minX + lb.maxX) / 2;
        const cz = (lb.minZ + lb.maxZ) / 2;
        l.seatCx = cx;
        l.seatCz = cz;
        l.seatLow = lb.minY;
        l.x = l.seatX - Math.cos(l.yaw) * cx + Math.sin(l.yaw) * cz;
        l.z = l.seatZ - Math.sin(l.yaw) * cx - Math.cos(l.yaw) * cz;
        l.y = l.seat! + REST_GAP - lb.minY;
      } else {
        l.seatLow = box.minY;
        l.y = l.seat! + REST_GAP - box.minY;
      }
      if (l.riding) this.ride(l, l.riding.on);
      return;
    }
    const sup = this.supportFor(box, l.x, l.z, l.yaw, fromY, l);
    if (!Number.isFinite(sup.y)) return;
    const fresh = l.fresh;
    this.settleOn(l, box, sup, l.seatHow ?? 'fell');
    l.fresh = fresh;
  }

  /** what lies on this thing is set on it again where it lies now */
  private reseatAbove(l: Loose, depth = 0): void {
    if (depth > 8) return;
    const lb = this.snugBoxOf(l);
    for (const m of this.list) {
      if (m === l || m.under !== l || !m.resting || m.fly) continue;
      this.reseat(m, this.snugBoxOf(m) ?? POINT, Math.max(m.seat ?? -Infinity, l.y + (lb ? lb.maxY : 0)) + 0.05);
      this.reseatAbove(m, depth + 1);
    }
  }

  /** what lies on this thing (it lies on it, or is found lying on its top) comes down */
  private dropAbove(l: Loose): void {
    const b = this.snugBoxOf(l);
    for (const m of [...this.list]) {
      if (m === l || !m.resting || m.fly) continue;
      let on = m.under === l;
      if (!on && b && m.under == null && !m.shut && Math.abs(m.x - l.x) < l.radius * 1.5 + 0.1 && Math.abs(m.z - l.z) < l.radius * 1.5 + 0.1) {
        // (put there by whoever put it, just so: lying on its top if its lowest point is on it)
        const mb = this.snugBoxOf(m);
        const low = m.y + (mb ? mb.minY : 0);
        if (low >= l.y + b.minY + 0.005 && low <= l.y + b.maxY + 0.03) {
          const t = this.topUnder(m.x, m.z, low + 0.02, m);
          on = !!t && t.l === l && low - t.y < 0.03;
        }
      }
      if (on) {
        m.under = null;
        this.drop(m);
      }
    }
  }

  /** a thing let fall, a step: down onto the surface under it */
  private fallStep(l: Loose, dt: number): void {
    if (l.lie) l.lie = undefined;
    const box = this.snugBoxOf(l) ?? POINT;
    const sup = this.supportFor(box, l.x, l.z, l.yaw, l.y + box.minY + 0.05, l);
    l.vy -= 9.81 * dt;
    l.y += l.vy * dt;
    if (l.y + box.minY <= sup.y + REST_GAP) this.land(l, box, sup);
  }

  /** a thing thrown, a step: flying, off walls and things, down onto what is under it, sliding, still */
  private flyStep(l: Loose, dt: number): void {
    const f = l.fly!;
    const box = this.snugBoxOf(l) ?? POINT;
    f.t += dt;
    // (Nomad Drive's nets: too long in the air, or fallen through the world — onto the surface below, above)
    if (f.t > THROW.maxS || l.y < f.fromY - THROW.fallM) {
      const through = l.y < f.fromY - THROW.fallM;
      const sup = this.supportFor(box, l.x, l.z, l.yaw, through ? l.y + box.maxY + 60 : l.y + box.minY + 0.05, l);
      if (Number.isFinite(sup.y)) {
        this.land(l, box, sup);
        l.y += THROW.gap - REST_GAP;
        if (l.riding) this.ride(l, l.riding.on);
      } else l.fly = null;
      return;
    }
    const speed = Math.hypot(f.vx, f.vy, f.vz);
    const n = Math.min(24, Math.max(1, Math.ceil((speed * dt) / 0.035)));
    const h = dt / n;
    let touching = false;
    let sup: Support = { y: -Infinity, on: null, under: null };
    for (let k = 0; k < n; k++) {
      f.vy -= 9.81 * h;
      // across: resolve X and Z independently so items deflect cleanly off RV side walls without tunneling
      sup = this.supportFor(box, l.x, l.z, l.yaw, l.y + box.minY + 0.02, l);
      const nx = l.x + f.vx * h;
      if (this.blockerAt(box, nx, l.y + 0.005, l.z, l.yaw, l, sup.under, sup.on, 0.95)) {
        f.vx *= -0.35;
        f.vz *= 0.75;
      } else {
        l.x = nx;
      }
      const nz = l.z + f.vz * h;
      if (this.blockerAt(box, l.x, l.y + 0.005, nz, l.yaw, l, sup.under, sup.on, 0.95)) {
        f.vz *= -0.35;
        f.vx *= 0.75;
      } else {
        l.z = nz;
      }
      // Gently contain tossed items against open non-wall cargo zone interior walls/backrest so they settle inside
      const inZone = this.findOpenCargoZone(l.x, l.y + box.minY + 0.05, l.z, 0.06, sup.on ?? sup.under?.riding?.on ?? null);
      if (inZone && inZone.cr.containInCargoZone && inZone.cr.containInCargoZone(l.x, l.y + box.minY + 0.05, l.z, f.vx, f.vz, inZone.zone, this.containOut)) {
        l.x = this.containOut.x;
        l.z = this.containOut.z;
        f.vx = this.containOut.vx;
        f.vz = this.containOut.vz;
      }
      // up / down: bounce off interior ceilings while rising, settle/bounce onto floors while falling
      const ny = l.y + f.vy * h;
      if (f.vy > 0 && this.blockerAt(box, l.x, ny, l.z, l.yaw, l, sup.under, sup.on, 0.95)) {
        f.vy = -Math.abs(f.vy) * 0.25;
        f.vx *= 0.75;
        f.vz *= 0.75;
      } else {
        sup = this.supportFor(box, l.x, l.z, l.yaw, l.y + box.minY + 0.02, l);
        if (ny + box.minY <= sup.y + REST_GAP) {
          const targetCr = sup.on ?? sup.under?.riding?.on ?? null;
          if (targetCr) {
            const hitZone = this.findOpenCargoZone(l.x, Math.max(l.y + box.minY, sup.y) + 0.04, l.z, 0.06, targetCr);
            if (hitZone && hitZone.cr === targetCr) {
              this.captureInCargoZone(l, box, targetCr, hitZone.zone, sup);
              return;
            }
          }
          l.y = sup.y + REST_GAP - box.minY;
          if (f.vy < -1.5) {
            f.vy = -f.vy * 0.25;
            f.vx *= 0.5;
            f.vz *= 0.5;
          } else f.vy = 0;
          const vh = Math.hypot(f.vx, f.vz);
          if (vh > 0) {
            const dv = Math.min(vh, 0.5 * 9.81 * h);
            f.vx -= (f.vx / vh) * dv;
            f.vz -= (f.vz / vh) * dv;
          }
          f.spin *= Math.max(0, 1 - 6 * h);
          touching = true;
        } else l.y = ny;
      }
      l.yaw += f.spin * h;
    }
    if (touching && Math.hypot(f.vx, f.vy, f.vz) <= THROW.still && Math.abs(f.spin) <= THROW.stillSpin) f.still += dt;
    else f.still = 0;
    if (f.still >= THROW.stillS) this.land(l, box, sup);
  }

  /** what rides on a carrier */
  ridersOf(on: Carrier): Loose[] {
    return this.list.filter((l) => l.riding?.on === on);
  }

  /**
   * The things riding on vehicles go where their vehicles went this frame (call after the vehicles'
   * views are placed).
   */
  follow(): void {
    const o = this.core.origin;
    // (the floating origin may have moved since update)
    this.core.place(this.root, 0, 0, 0);
    this.root.updateMatrixWorld();
    if (this.rebased && (this.mergedLook || this.matteMerges.size)) {
      this.mergeRoot.updateMatrixWorld();
      this.mergedLook?.setCarFrame(this.mergeRoot.matrixWorld);
      for (const m of this.matteMerges.values()) m.look.setCarFrame(this.mergeRoot.matrixWorld);
    }
    for (const l of this.list) {
      const r = l.riding;
      if (!r) continue;
      r.on.frame.updateMatrixWorld();
      const p = r.on.frame.localToWorld(this.va.copy(r.pos));
      l.x = p.x + o.x;
      l.y = p.y + o.y;
      l.z = p.z + o.z;
      const q = r.on.frame.getWorldQuaternion(this.qa).multiply(r.rot);
      l.obj.position.set(l.x, l.y, l.z);
      l.obj.quaternion.copy(q);
      // (its heading, for whoever puts it down again)
      const e = new THREE.Euler().setFromQuaternion(q, 'YXZ');
      l.yaw = -e.y;
      l.poseYaw = NaN;
      l.obj.updateMatrixWorld();
      this.mats.setFrameOf(ownerOf(l), l.obj.matrixWorld);
    }
  }

  update(dt: number): void {
    // the root sits at the world's origin, the things at their world positions under it
    this.core.place(this.root, 0, 0, 0);
    const o = this.core.origin;
    const ox = o ? o.x : 0;
    const oy = o ? o.y : 0;
    const oz = o ? o.z : 0;
    const rebased = this.rebased || ox !== this.lastOriginX || oy !== this.lastOriginY || oz !== this.lastOriginZ;
    this.rebased = false;
    this.lastOriginX = ox;
    this.lastOriginY = oy;
    this.lastOriginZ = oz;
    if (rebased) {
      this.root.updateMatrixWorld();
      // Re-anchor static merges whenever the floating origin moves far from the previous merge anchor so baked
      // Float32 vertices never lose precision during long highway drives.
      if (
        (this.merged || this.matteMerges.size || this.mergeJobs.length) &&
        Math.hypot(ox - this.mergeAnchorX, oy - this.mergeAnchorY, oz - this.mergeAnchorZ) > 256
      ) {
        this.unmerge();
      }
    }
    for (const l of this.list) {
      // thrown, flying; let fall, falling (onto the surface under it, as drawn: docs/V3/plan/finish.md §十九 step 6)
      if (l.fly) this.flyStep(l, dt);
      else if (!l.resting) this.fallStep(l, dt);
      else if (l.fresh !== undefined) {
        // (just come to rest: whoever drew it falling may set it straight now — its shape looked at again)
        l.fresh += dt;
        const was = this.snugBoxOf(l);
        if (!this.shapeStamp || this.shapeStamp.changed(l.obj)) this.hitBoxes.delete(l.obj);
        const box = this.snugBoxOf(l);
        if (box && was && (Math.abs(box.minY - was.minY) > 1e-3 || Math.abs(box.maxX - was.maxX) > 1e-3 || Math.abs(box.minX - was.minX) > 1e-3 || Math.abs(box.maxZ - was.maxZ) > 1e-3 || Math.abs(box.minZ - was.minZ) > 1e-3)) this.reshaped(l);
        if (l.fresh === undefined || l.fresh > FRESH_S) {
          l.fresh = undefined;
          this.shapeStamp?.forget(l.obj);
        }
      }
      let dirty = false;
      if (!l.riding) {
        dirty =
          rebased ||
          l.poseX !== l.x ||
          l.poseY !== l.y ||
          l.poseZ !== l.z ||
          l.poseYaw !== l.yaw ||
          l.poseLie !== l.lie;
        if (dirty) {
          this.poseStatic(l);
          l.poseX = l.x;
          l.poseY = l.y;
          l.poseZ = l.z;
          l.poseYaw = l.yaw;
          l.poseLie = l.lie;
        }
      }
      // a part's wear follows it (polishing, cleaning and repair kits work on things lying about too); its dirt rises from its base
      if (l.part) {
        const own = ownerOf(l);
        const look = partLook(l.part, this.lookBuf);
        const id = this.mergeIds.get(l.uid);
        const was = id !== undefined ? this.mergedAs.get(id) : undefined;
        if (this.merged && id !== undefined && was) {
          const dirt = look.dirt ?? 0;
          const rust = look.rust ?? 0;
          const crust = look.crust ?? 0;
          const wear = look.wear ?? 0;
          const polish = look.sheen ?? 0;
          const cleanable = look.cleanable !== false;
          if (
            Math.abs(was.dirt - dirt) > 0.02 ||
            Math.abs(was.rust - rust) > 0.02 ||
            Math.abs(was.crust - crust) > 0.02 ||
            Math.abs(was.wear - wear) > 0.02 ||
            Math.abs(was.polish - polish) > 0.02 ||
            (dirt === 0 && was.dirt > 0) ||
            (rust === 0 && was.rust > 0) ||
            (crust === 0 && was.crust > 0) ||
            (wear === 0 && was.wear > 0) ||
            was.paint !== look.paint ||
            was.cleanable !== cleanable
          ) {
            this.mats.set(own, look);
            const patch = this.mergePatch;
            patch.paint = look.paint;
            patch.dirt = dirt;
            patch.rust = rust;
            patch.wear = wear;
            patch.crust = crust;
            patch.cleanable = cleanable;
            this.merged.updatePart(id, patch);
            was.dirt = dirt;
            was.rust = rust;
            was.crust = crust;
            was.wear = wear;
            was.polish = polish;
            was.paint = look.paint;
            was.cleanable = cleanable;
          }
        } else {
          this.mats.set(own, look);
          const tire = l.part.sub.tire;
          if (tire) this.mats.set(`${own}+tire`, looseTireLook(tire, this.tireBuf));
        }
      }
      if (!l.riding && dirty) {
        l.obj.updateMatrixWorld();
        this.mats.setFrameOf(ownerOf(l), l.obj.matrixWorld);
      }
    }
    // one thing a frame: an item that goes off, or holds things that may, has it (have they) turned into what
    // their kinds become? (and one that whoever looked at it last has settled already is drawn as what it is now)
    if (this.list.length) {
      this.settleAt = (this.settleAt + 1) % this.list.length;
      const l = this.list[this.settleAt];
      const it = l.item;
      if (it) {
        if (it.fresh !== undefined || it.inside !== undefined) this.settle(l, itemNow());
        if (l.madeAs !== undefined && l.madeAs !== it.item) this.redress(l);
      }
    }
    const prevMerged = this.merged;
    const prevMatteSize = this.matteMerges.size;
    this.tryMerge();
    if(this.jobsOn)this.stepMerge();
    if (this.merged !== prevMerged || this.matteMerges.size !== prevMatteSize) this.mergeFrameDirty = true;
    if ((rebased || this.mergeFrameDirty) && (this.mergedLook || this.matteMerges.size)) {
      this.mergeFrameDirty = false;
      this.root.updateMatrixWorld();
      this.mergeRoot.updateMatrixWorld();
      this.mergedLook?.setCarFrame(this.mergeRoot.matrixWorld);
      for (const m of this.matteMerges.values()) m.look.setCarFrame(this.mergeRoot.matrixWorld);
    }
  }

  // ------------------------------------------------------------------ grime (grime.ts)

  /** what of a part lying about can be cleaned: exterior bodywork/glass meshes with MASK UVs (never mechanical parts or tyres) */
  grimeParts(l: Loose): LooseGrime[] {
    if (!l.part || !isManuallyCleanable(l.part.part)) return [];
    const own = this.mats.lookOf(ownerOf(l));
    if (!own) return [];
    const mine: THREE.Mesh[] = [];
    let size = 0;
    l.obj.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !m.geometry.hasAttribute('aMaskUv') || !m.userData.mask_px) return;
      const mat = Array.isArray(m.material) ? m.material[0] : m.material;
      if (own.materials.includes(mat as never)) {
        mine.push(m);
        size = Math.max(size, m.userData.mask_px as number);
      }
    });
    if (!mine.length) return [];
    return [{ loose: l, owner: ownerOf(l), inst: l.part, meshes: mine, size, label: partDef(l.part.part).name.zh }];
  }

  /** the point of a part lying about that can be cleaned a ray (render space) meets first, within far */
  grimeCast(origin: THREE.Vector3, dir: THREE.Vector3, far: number): { part: LooseGrime; point: THREE.Vector3; normal: THREE.Vector3; dist: number; glass: boolean } | null {
    let best: { part: LooseGrime; point: THREE.Vector3; normal: THREE.Vector3; dist: number; glass: boolean } | null = null;
    const o = this.core.origin;
    this.ray.origin.copy(origin);
    this.ray.direction.copy(dir);
    for (const l of this.list) {
      if (!l.part || !isManuallyCleanable(l.part.part)) continue;
      // (the sphere round it first: render space)
      this.sphere.center.set(l.x - o.x, l.y + l.mid - o.y, l.z - o.z);
      this.sphere.radius = l.radius * 1.3 + 0.05;
      if (!this.ray.intersectsSphere(this.sphere)) continue;
      for (const part of this.grimeParts(l)) {
        for (const mesh of part.meshes) {
          const h = castMesh(mesh, origin, dir, best ? best.dist : far);
          if (!h || (best && h.dist >= best.dist)) continue;
          best = { part, point: h.point, normal: h.normal, dist: h.dist, glass: matNames(mesh).some((n) => glassName(n)) };
        }
      }
    }
    return best;
  }

  /** a thing is being painted (a spray can on it) or not: the merge goes without it, or with it */
  setPaintHeld(uid: string, on: boolean): void {
    if (this.paintHeld.has(uid) === on) return;
    if (on) this.paintHeld.add(uid);
    else this.paintHeld.delete(uid);
    this.unmerge();
  }

  /**
   * A system animates something of the thing's own model (docs/ND/PLAN.md: a coffee machine's lid, a fridge's door, a camera's print):
   * it is drawn on its own, never merged, while kept apart.
   */
  keepApart(uid: string, on: boolean): void {
    if (this.apart.has(uid) === on) return;
    if (on) this.apart.add(uid);
    else this.apart.delete(uid);
    this.unmerge();
  }

  /** Exact placement-pop lifetime; only batch preparation waits, never drawing, input or physics. */
  setPlacementAnimating(l: Loose, active: boolean): void {
    if (!this.quietOn || this.placementAnimating.has(l) === active) return;
    if (active) {
      this.placementAnimating.add(l);
      this.mergeStats.quietStarts++;
      // A newly started animation must retain originals even if an earlier batch already exists.
      if (this.list.includes(l)) this.unmerge();
    } else this.placementAnimating.delete(l);
  }

  /** a thing is being cleaned (its mask on) or not: the merge goes without it, or with it */
  setGrimeHeld(uid: string, on: boolean): void {
    if (this.grimeHeld.has(uid) === on) return;
    if (on) this.grimeHeld.add(uid);
    else this.grimeHeld.delete(uid);
    this.unmerge();
  }

  /** the thing whose dirt is lit now (looked at with a cleaning tool: docs/V3/plan/hands.md §五) */
  private shownHere = '';
  setShowHere(uid: string | null): void {
    const u = uid ?? '';
    if (u === this.shownHere) return;
    for (const l of this.list) {
      if (l.uid !== u && l.uid !== this.shownHere) continue;
      const own = ownerOf(l);
      this.mats.lookOf(own)?.setShowHere(l.uid === u);
      this.mats.lookOf(`${own}+tire`)?.setShowHere(l.uid === u);
    }
    this.shownHere = u;
  }

  /** a part's look as it is now (the masks bind to it) */
  lookOfOwner(owner: string): CarLook | undefined {
    return this.mats.lookOf(owner);
  }

  private readonly carrierLamp = new Map<Carrier, THREE.Color>();

  /** the current interior cabin lamp color for a carrier (LAMP_OFF when none or outdoors) */
  cabinLampOf(carrier: Carrier | null | undefined): THREE.Color {
    return (carrier ? this.carrierLamp.get(carrier) : undefined) ?? LAMP_OFF;
  }

  /** apply cabin lamp color to a loose item and all its child looks (open containers, stove vessels/food) */
  private applyItemLamp(l: Loose, lamp: THREE.Color): void {
    const own = ownerOf(l);
    this.mats.lookOf(own)?.setCabinLamp(lamp);
    this.mats.lookOf(`${own}+tire`)?.setCabinLamp(lamp);
    this.mats.forEachPrefix(`nd-store:${l.uid}:`, (look) => look.setCabinLamp(lamp));
    this.mats.forEachPrefix(`kitchen:${l.uid}:`, (look) => look.setCabinLamp(lamp));
  }

  /** sync interior cabin lamp light onto every loose item/furniture and child look currently riding on a carrier */
  setRidingCabinLamp(carrier: Carrier, lamp: THREE.Color): void {
    let saved = this.carrierLamp.get(carrier);
    if (!saved) this.carrierLamp.set(carrier, (saved = new THREE.Color()));
    saved.copy(lamp);
    for (let i = 0; i < this.list.length; i++) {
      const l = this.list[i];
      if (l.riding?.on !== carrier) continue;
      this.applyItemLamp(l, lamp);
    }
  }

  /** each thing's box as its model stands, in its own frame, and how many children it had when measured (a model come in: again) */
  private readonly hitBoxes = new WeakMap<THREE.Object3D, { box: THREE.Box3; n: number; low: number; raw: THREE.Box3; base: THREE.Box3 }>();
  /** Optional exact fresh-landing input cache; no approximated collision shape. */
  readonly shapeStamp = typeof location !== 'undefined' && new URLSearchParams(location.search).get('looseshapestamp') === '1' ? new LooseShapeStamp() : null;
  private readonly hbInv = new THREE.Matrix4();
  private readonly hbRel = new THREE.Matrix4();
  private readonly hbBox = new THREE.Box3();
  private readonly hbRay = new THREE.Ray();
  private readonly hbP = new THREE.Vector3();
  private readonly hbA = new THREE.Vector3();
  private readonly hbB = new THREE.Vector3();
  private readonly hbC = new THREE.Vector3();
  private readonly hbSize = new THREE.Vector3();
  private readonly hbO = new THREE.Vector3();

  /** a thing's box for the hand's ray (its own frame): its model's, 1.5 cm larger all round, never under 8 cm a side; null: its model is not in yet */
  hitBoxOf(l: Loose): THREE.Box3 | null {
    const was = this.hitBoxes.get(l.obj);
    if (was && was.n === l.obj.children.length) return was.box.isEmpty() ? null : was.box;
    const box = new THREE.Box3();
    l.obj.updateMatrixWorld(true);
    this.hbInv.copy(l.obj.matrixWorld).invert();
    l.obj.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || o === l.obj) return;
      this.hbRel.multiplyMatrices(this.hbInv, mesh.matrixWorld);
      // (its points, not its geometry's box turned: a chest's lid, modelled turned, made its box 15 cm taller than the chest)
      const pos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
      if (pos && pos.count <= 40000) {
        for (let i = 0; i < pos.count; i++) box.expandByPoint(this.hbP.fromBufferAttribute(pos, i).applyMatrix4(this.hbRel));
        return;
      }
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      box.union(this.hbBox.copy(mesh.geometry.boundingBox!).applyMatrix4(this.hbRel));
    });
    const low = box.isEmpty() ? 0 : box.min.y;
    const raw = box.clone();
    // (its base footprint: the slab within 10 cm of its lowest point, clipping triangle edges crossing that plane —
    // so an overhanging tabletop or side handles do not lift a table's legs or a chest's bottom off a sloped verge)
    const base = new THREE.Box3();
    if (!raw.isEmpty() && raw.max.y - raw.min.y > 0.1) {
      const cut = low + 0.1;
      const edge = (p: THREE.Vector3, q: THREE.Vector3): void => {
        if ((p.y <= cut) === (q.y <= cut)) return;
        const t = (cut - p.y) / (q.y - p.y);
        this.hbP.set(p.x + (q.x - p.x) * t, cut, p.z + (q.z - p.z) * t);
        base.expandByPoint(this.hbP);
      };
      l.obj.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh || o === l.obj) return;
        const pos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
        if (!pos || pos.count > 40000) return;
        this.hbRel.multiplyMatrices(this.hbInv, mesh.matrixWorld);
        const idx = mesh.geometry.getIndex();
        const n = idx ? idx.count : pos.count;
        for (let t = 0; t + 2 < n; t += 3) {
          const i0 = idx ? idx.getX(t) : t;
          const i1 = idx ? idx.getX(t + 1) : t + 1;
          const i2 = idx ? idx.getX(t + 2) : t + 2;
          this.hbA.fromBufferAttribute(pos, i0).applyMatrix4(this.hbRel);
          this.hbB.fromBufferAttribute(pos, i1).applyMatrix4(this.hbRel);
          this.hbC.fromBufferAttribute(pos, i2).applyMatrix4(this.hbRel);
          if (this.hbA.y > cut && this.hbB.y > cut && this.hbC.y > cut) continue;
          if (this.hbA.y <= cut) base.expandByPoint(this.hbA);
          if (this.hbB.y <= cut) base.expandByPoint(this.hbB);
          if (this.hbC.y <= cut) base.expandByPoint(this.hbC);
          edge(this.hbA, this.hbB);
          edge(this.hbB, this.hbC);
          edge(this.hbC, this.hbA);
        }
      });
    }
    if (base.isEmpty()) base.copy(raw);
    if (!box.isEmpty()) {
      box.expandByScalar(0.015);
      const c = box.getCenter(new THREE.Vector3());
      const s = box.getSize(new THREE.Vector3()).max(new THREE.Vector3(0.08, 0.08, 0.08)).multiplyScalar(0.5);
      box.min.copy(c).sub(s);
      box.max.copy(c).add(s);
    }
    this.hitBoxes.set(l.obj, { box, n: l.obj.children.length, low, raw, base });
    return box.isEmpty() ? null : box;
  }

  /**
   * The nearest thing the ray from eye along dir passes through, within maxDist (world coordinates): on its own
   * box as it lies (hitBoxOf; its sphere while its model is not in)
   */
  pick(eye: { x: number; y: number; z: number }, dir: { x: number; y: number; z: number }, maxDist: number, filter?: (l: Loose) => boolean): { loose: Loose; dist: number } | null {
    let best: Loose | null = null;
    let bd = maxDist;
    this.ray.origin.set(eye.x, eye.y, eye.z);
    this.ray.direction.set(dir.x, dir.y, dir.z).normalize();
    const o = this.core.origin;
    for (const l of this.list) {
      // (one a system works as a device: its device is what the mark finds; one shut in a container: not reached)
      if (l.device || l.shut || (filter && !filter(l))) continue;
      // (the sphere round it first, a little larger than it; horizontally-laid items use their transformed centre)
      if (l.lie && !l.riding) {
        l.obj.updateMatrixWorld();
        this.va.set(0, l.mid, 0).applyMatrix4(l.obj.matrixWorld);
        this.sphere.center.set(this.va.x + o.x, this.va.y + o.y, this.va.z + o.z);
      } else {
        this.sphere.center.set(l.x, l.y + l.mid, l.z);
      }
      this.sphere.radius = l.radius * 1.3 + 0.08;
      if (!this.ray.intersectsSphere(this.sphere)) continue;
      const box = this.hitBoxOf(l);
      let d: number;
      if (box) {
        // the ray into its own frame (render space: the things hang at their world positions under a root at the origin)
        this.hbInv.copy(l.obj.matrixWorld).invert();
        this.hbRay.origin.set(eye.x - o.x, eye.y - o.y, eye.z - o.z).applyMatrix4(this.hbInv);
        this.hbRay.direction.copy(this.ray.direction).transformDirection(this.hbInv);
        const p = this.hbRay.intersectBox(box, this.hbP);
        if (!p) continue;
        p.applyMatrix4(l.obj.matrixWorld);
        d = Math.hypot(p.x + o.x - eye.x, p.y + o.y - eye.y, p.z + o.z - eye.z);
        // (a big thing: its own meshes — its box would stick out through what it lies behind)
        const sz = box.getSize(this.hbSize);
        if (Math.max(sz.x, sz.y, sz.z) > 0.35) {
          const ro = this.hbO.set(eye.x - o.x, eye.y - o.y, eye.z - o.z);
          let md = Infinity;
          l.obj.traverse((ob) => {
            const mesh = ob as THREE.Mesh;
            if (!mesh.isMesh) return;
            const h = castMesh(mesh, ro, this.ray.direction, Math.min(bd, md));
            if (h && h.dist < md) md = h.dist;
          });
          if (!Number.isFinite(md)) continue;
          d = md;
        }
      } else {
        this.sphere.radius = l.radius * 0.85;
        const p = this.ray.intersectSphere(this.sphere, this.hit);
        if (!p) continue;
        d = p.distanceTo(this.ray.origin);
      }
      if (d < bd) {
        bd = d;
        best = l;
      }
    }
    return best ? { loose: best, dist: bd } : null;
  }
}
