/**
 * The wrecks by the road as vehicles one can take apart (docs/MODCAR.md §19). Each wreck the world lays out
 * (core/world/sites.ts: where, which way, stripped long ago or not) comes as one of our vehicles as one comes
 * within 230 m of it, with what is left of it rolled from its id (core/modcar/wrecks.ts), and goes again beyond
 * 420 m: the same wreck at every visit. One that was touched — a part taken off or put on, a thing taken out
 * of the boot, cleaned, painted, siphoned, pushed — is kept as it was left and comes back so; one that was got
 * into, or taken off (moved more than 15 m), is no wreck of the world's any more but a vehicle of one's own.
 *
 * The world's own drawing and box of a wreck go (WorldView.skipObject, WithoutWrecks), and a rare part on a
 * wreck that is not under a shut lid catches the light now and then (WreckGlints): a find is seen from the road.
 */
import * as THREE from 'three';
import { hash2, Rng } from '../../core/math/rng';
import { partStars } from '../../core/modcar/crafting';
import { tankFuel } from '../../core/modcar/derive';
import { itemSig } from '../../core/modcar/items';
import { batteryCharge } from '../../core/modcar/rules';
import type { Build, MountDef, PartInstance } from '../../core/modcar/types';
import { isRare, rollFound, rollWreck, type WreckRoll } from '../../core/modcar/wrecks';
import { lootRules } from '../../core/modcar/loot';
import { indoorFloorY, PAD_FROM, SITE_SLOT, type Site } from '../../core/world/sites';
import { SitePlanner, vehiclePlan, type VehiclePlanned } from '../../core/modcar/schedule';
import { roomRev } from '../../core/modcar/aboard';
import { frameDef, frameSize, hubsOf } from '../../core/modcar/frames';
import { Push, pushOut, type Solid, type SolidSource } from '../../core/world/solids';
import type { World } from '../../core/world/terrain';
import type { RenderCore } from '../render/core';
import type { SavedLoose } from './save';
import { liftAboveFloor, type ModVehicle } from './vehicle';
import { PRUNE_BEHIND_M, siteIdOf, stretchOf } from './worldSave';

/** come this close to a wreck and it is there; go this far off and it goes (m) */
export const WRECK_NEAR = 230;
export const WRECK_FAR = 420;
/** B10: maximum number of simultaneously owned player vehicles; exceeding this retires the furthest non-protected vehicle */
export const MAX_OWNED_VEHICLES = 6;
/** moved this far under power/carry from where it lay: claimed (m); this far: pushed, kept where it is */
const CLAIM_MOVE = 15;
const KEEP_MOVE = 1.5;
/** how often the wrecks about are looked over (s) */
const CHECK_EVERY = 0.4;

/** a wreck kept as it was left: its build, where it lies, what rides in it */
export interface SavedWreck {
  build: Build;
  x: number;
  z: number;
  yaw: number;
  loose: SavedLoose[];
  /** which making of its living space the things in it were put in under (core/modcar/aboard.ts roomRev); absent: the first */
  room?: number;
  /** road arc length (m) where this wreck stands, for behind-player pruning */
  s?: number;
  /** true when modified/looted/pushed by the player; explicit false marks an untouched entry eligible for pruning */
  touched?: boolean;
}

/**
 * Prune explicitly untouched kept wrecks more than `maxBehind` metres behind `playerS`,
 * always preserving genuinely player-modified or looted wrecks (`touched !== false`).
 */
export function pruneKeptWrecks(
  kept: Map<string, SavedWreck>,
  playerS: number,
  sOf: (id: string, w: SavedWreck) => number | null,
  maxBehind = PRUNE_BEHIND_M,
  isUnchanged?: (id: string, w: SavedWreck) => boolean,
): number {
  if (!Number.isFinite(playerS) || playerS <= maxBehind) return 0;
  const cutoff = playerS - maxBehind;
  let pruned = 0;
  for (const [id, w] of [...kept]) {
    const untouch = w.touched === false || (isUnchanged ? isUnchanged(id, w) : false);
    if (!untouch) continue;
    const ws = sOf(id, w);
    if (ws !== null && Number.isFinite(ws) && ws < cutoff) {
      kept.delete(id);
      pruned++;
    }
  }
  return pruned;
}

/** the wrecks in a save: the ones kept as they were left, the ones taken (vehicles of one's own now) */
export interface WrecksSave {
  kept: Record<string, SavedWreck>;
  gone: string[];
}

/** a wreck of the world's: its id, its seed, where it lies and which way (the vehicle's yaw), its kind, how far down the road */
export interface WreckSpot {
  id: string;
  seed: number;
  x: number;
  z: number;
  yaw: number;
  type: number;
  stripped: boolean;
  s: number;
  /** the sort of place it stands at (a verge's lay-by, a garage's yard) */
  siteKind: string;
  /** B5: indoor garage slab floor elevation (m) when the wreck stands inside a building/prefab */
  floorY?: number;
  /** a vehicle to find (the plan's: schedule.ts vehiclePlan): its sort, its roll's seed, the tier of the parts beside it */
  find?: { frame: string; seed: number; tier: number };
}

/** a part laid beside a vehicle to find (places.ts lays it, as a place's own): its id, the part, where, which way */
export interface BesidePart {
  id: string;
  inst: PartInstance;
  x: number;
  z: number;
  yaw: number;
}

/** B10: the driver's seat mount of `frameId`, or null for towed trailers / seatless frames */
export function driverSeatMount(frameId: string): MountDef | null {
  return frameDef(frameId).mounts.find((m) => m.driver) ?? null;
}

/** B10: true when a seatless wreck (or vehicle) has an empty driver seat mount ready to accept a seat installation */
export function canInstallDriverSeat(build: Build): boolean {
  const m = driverSeatMount(build.frame);
  return !!m && !build.parts[m.id];
}

/**
 * B10: Essential parts/fluids a roadside wreck needs before it can be driven away (aligned with player.ts missingEssentialParts).
 * Pass `max` (e.g. 3) to cap the returned list length; omit for the full ordered list.
 */
export function missingDriveParts(build: Build, max?: number): string[] {
  const frame = frameDef(build.frame);
  const out: string[] = [];
  const h = hubsOf(frame);
  const seenHubs = new Set<string>();
  let missingWheels = 0;
  for (const hub of [h.fl, h.fr, h.rl, h.rr]) {
    if (seenHubs.has(hub.id)) continue;
    seenHubs.add(hub.id);
    if (!build.parts[hub.id]) missingWheels++;
  }
  if (frame.towed) {
    if (missingWheels === 1) out.push('车轮');
    else if (missingWheels > 1) out.push(`车轮×${missingWheels}`);
    return max !== undefined && max > 0 ? out.slice(0, max) : out;
  }
  const firstOf = (cat: MountDef['cat']): MountDef | undefined => frame.mounts.find((m) => m.cat === cat);
  const driverSeat = frame.mounts.find((m) => m.driver);
  if (driverSeat && !build.parts[driverSeat.id]) out.push('驾驶座');
  const eng = firstOf('engine');
  if (eng && !build.parts[eng.id]) out.push('发动机');
  const batMounts = frame.mounts.filter((m) => m.cat === 'battery');
  if (batMounts.length) {
    if (!batMounts.some((m) => build.parts[m.id])) out.push('电瓶');
    else if (batteryCharge(build) < 0.08) out.push('电瓶电量');
  }
  const ign = firstOf('ignition');
  if (ign && !build.parts[ign.id]) out.push('点火开关');
  const tankMounts = frame.mounts.filter((m) => m.cat === 'fuelTank');
  if (tankMounts.length) {
    if (!tankMounts.some((m) => build.parts[m.id])) out.push('油箱');
    else if (tankFuel(build).total <= 1e-6) out.push('汽油');
  }
  const gb = firstOf('gearbox');
  if (gb && !build.parts[gb.id]) out.push('变速箱');
  if (frame.mounts.some((m) => m.cat === 'diff' && !build.parts[m.id])) out.push('差速器');
  const steer = firstOf('steering');
  if (steer && !build.parts[steer.id]) out.push('方向盘');
  if (missingWheels === 1) out.push('车轮');
  else if (missingWheels > 1) out.push(`车轮×${missingWheels}`);
  return max !== undefined && max > 0 ? out.slice(0, max) : out;
}

/** B10: true when a wreck has all essential parts and fluids installed to be driven/towed away */
export function isWreckDrivable(build: Build): boolean {
  return missingDriveParts(build).length === 0;
}

/**
 * B10: When owned vehicles exceed `cap` (`MAX_OWNED_VEHICLES = 6`), pick the furthest non-protected vehicle from
 * `(refX, refZ)` to retire. Returns null when within cap or all owned vehicles are protected.
 */
export function pickExcessOwnedVehicle(
  owned: readonly ModVehicle[],
  keep: ReadonlySet<ModVehicle>,
  refX: number,
  refZ: number,
  cap = MAX_OWNED_VEHICLES,
): ModVehicle | null {
  if (owned.length <= cap) return null;
  // Prefer not to evict a carrier while its unprotected carried rider is also eligible (avoids leaving a rider stranded)
  const carriers = new Set<ModVehicle>();
  for (const v of owned) if (v.carriedBy && !keep.has(v)) carriers.add(v.carriedBy);
  const pickFrom = (skipCarriers: boolean): ModVehicle | null => {
    let worst: ModVehicle | null = null;
    let worstD = -1;
    for (const v of owned) {
      if (keep.has(v)) continue;
      if (skipCarriers && carriers.has(v)) continue;
      const d = Math.hypot(v.sim.px - refX, v.sim.pz - refZ);
      const dist = Number.isFinite(d) ? d : Infinity;
      if (dist > worstD) {
        worstD = dist;
        worst = v;
      }
    }
    return worst;
  };
  return pickFrom(true) ?? pickFrom(false);
}

/**
 * Could this wreck be one's own (docs/V3/plan/growth.md §六 2, 定案 2)? The ones by the road are for their parts only; a
 * vehicle standing at a big place (a garage's or a works' yard first, else a station's, a shop's, a house's, a camp's
 * levelled ground) from the 12th kilometre on may be a find — the places the plan picks (VehicleFinds) hold one.
 */
export function takeableWreck(spot: Pick<WreckSpot, 'siteKind' | 's'>): boolean {
  return BIG_PLACES.has(spot.siteKind) && spot.s >= TAKE_FROM_M;
}

/** where the vehicles one can take begin (m: the plan's first new vehicle, 12–20 km) */
export const TAKE_FROM_M = 12_000;

/** the big places: where a vehicle to find may stand (the verges' lay-bys and the hides are not) */
const BIG_PLACES: ReadonlySet<string> = new Set(['garage', 'works', 'station', 'shop', 'house', 'camp', 'lookout']);

/** the place a wreck of a site stands at (its id less its own part) */
const placeOf = (id: string): string => id.slice(0, id.lastIndexOf('/w'));

/** World v9 clearance radius (m) for T5 heavy vehicles (`elephant` 9.77 m / `camel` 10.67 m, §2.3). */
export const VEHICLE_CLEAR_LARGE = 6.6;

/**
 * Where a vehicle to find stands at a place: on its levelled ground, along the road, clear of everything the place has
 * by its own length and a row of its parts beside it (frameSize) — of a prefab building (a Nomad Drive one: its footprint
 * and what of it stands low) by as much, in its yard (core/world/prefabs.ts PrefabCard.yard). Null: no room there.
 */
function freeSpot(site: Site, k: number, taken: readonly WreckSpot[], frame = 'van', worldVersion = 8): WreckSpot | null {
  if (site.depth <= 0 || site.halfL <= 5) return null;
  const size = frameSize(frame);
  const isV9Large = worldVersion >= 9 && (frame === 'elephant' || frame === 'camel');
  const clear = isV9Large ? Math.max(VEHICLE_CLEAR_LARGE, size.length / 2 + 1.2) : size.length / 2 + 1.2;
  const r = new Rng(hash2(site.seed, 0x7e41d, k));
  const cands: [number, number][] = [];
  for (let a = -site.halfL + clear; a <= site.halfL - clear; a += 1.5) for (let b = PAD_FROM + 3; b <= site.depth - size.width - 2; b += 1.5) cands.push([a, b]);
  for (let i = cands.length - 1; i > 0; i--) {
    const j = r.int(i + 1);
    [cands[i], cands[j]] = [cands[j], cands[i]];
  }
  const near = (x: number, z: number, px: number, pz: number, d: number): boolean => (x - px) ** 2 + (z - pz) ** 2 < d * d;
  // (a prefab building: its footprint and its solids that stand low, each a box in its own frame, as near as `clear`)
  const inBox = (x: number, z: number, cx: number, cz: number, yaw: number, hx: number, hz: number): boolean => {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const u = (x - cx) * c + (z - cz) * s;
    const v = -(x - cx) * s + (z - cz) * c;
    const du = Math.max(0, Math.abs(u) - hx);
    const dv = Math.max(0, Math.abs(v) - hz);
    return du * du + dv * dv < clear * clear;
  };
  const prefab = site.objects.find((o) => o.kind === 'prefab');
  const low = prefab ? site.solids.filter((sd) => sd.y0 < prefab.y + 2.6) : [];
  const fitsAt = (x: number, z: number): boolean => {
    if (site.objects.some((o) => o.kind !== 'line' && o.kind !== 'patch' && (o.kind === 'prefab' ? inBox(x, z, o.x, o.z, o.yaw, o.w / 2, o.d / 2) : near(x, z, o.x, o.z, Math.max(o.w, o.d) / 2 + clear)))) return false;
    if (low.some((sd) => inBox(x, z, sd.x, sd.z, sd.yaw, sd.hx, sd.hz || sd.hx))) return false;
    if (site.containers.some((c) => near(x, z, c.x, c.z, Math.max(c.hx, c.hz) + clear))) return false;
    if (site.loose.some((l) => near(x, z, l.x, l.z, clear)) || site.fuel.some((f) => near(x, z, f.x, f.z, clear))) return false;
    if (taken.some((t) => near(x, z, t.x, t.z, clear * 2 + 1))) return false;
    return true;
  };
  for (const [a, b] of cands) {
    const x = site.x + site.e1x * a + site.e2x * b;
    const z = site.z + site.e1z * a + site.e2z * b;
    if (!fitsAt(x, z)) continue;
    // (along the road, nose either way)
    const turn = (r.next() - 0.5) * 0.3 + (r.next() < 0.5 ? Math.PI : 0);
    return { id: `${site.id}/wf${k}`, seed: hash2(site.seed, k, 0x3ec5), x, z, yaw: -(site.yaw + turn), type: 1, stripped: false, s: site.s, siteKind: site.kind };
  }
  // World v9 (§2.3): flat entrance fallback for elephant/camel parked strictly parallel to the road.
  // Primary pass uses isotropic `clear` (6.6 m circle); fallback uses exact parallel-parked rectangular clearance
  // (full 6.6 m half-length along road e1, `width/2 + 1.35 m` cross-road e2) so long 10 m rigs fit cleanly on
  // 8-12 m entrance aprons without clipping buildings, solids, pumps, or containers.
  if (isV9Large) {
    const halfA = clear;
    const halfB = size.width / 2 + 1.35;
    const rectHits = (a: number, b: number, px: number, pz: number, rA: number, rB: number): boolean => {
      const dx = px - site.x;
      const dz = pz - site.z;
      const oa = dx * site.e1x + dz * site.e1z;
      const ob = dx * site.e2x + dz * site.e2z;
      return Math.abs(a - oa) < halfA + rA && Math.abs(b - ob) < halfB + rB;
    };
    const fitsParallel = (a: number, b: number): boolean => {
      for (const o of site.objects) {
        if (o.kind === 'line' || o.kind === 'patch') continue;
        const r = Math.hypot(o.w / 2, o.d / 2);
        if (rectHits(a, b, o.x, o.z, r, r)) return false;
      }
      for (const sd of low) {
        const r = Math.hypot(sd.hx, sd.hz || sd.hx);
        if (rectHits(a, b, sd.x, sd.z, r, r)) return false;
      }
      for (const c of site.containers) {
        const r = Math.max(c.hx, c.hz);
        if (rectHits(a, b, c.x, c.z, r, r)) return false;
      }
      for (const l of site.loose) if (rectHits(a, b, l.x, l.z, 0.5, 0.5)) return false;
      for (const f of site.fuel) if (rectHits(a, b, f.x, f.z, 0.8, 0.8)) return false;
      for (const t of taken) if (rectHits(a, b, t.x, t.z, halfA + 1, halfB + 1)) return false;
      return true;
    };
    const bMin = Math.max(4.6, PAD_FROM + size.width / 2 + 0.5);
    const bMax = site.depth - size.width / 2 - 0.5;
    for (let b = bMin; b <= bMax; b += 0.75) {
      for (let a = -site.halfL + halfA; a <= site.halfL - halfA; a += 0.75) {
        if (!fitsParallel(a, b)) continue;
        const x = site.x + site.e1x * a + site.e2x * b;
        const z = site.z + site.e1z * a + site.e2z * b;
        const turn = r.next() < 0.5 ? Math.PI : 0;
        return { id: `${site.id}/wf${k}`, seed: hash2(site.seed, k, 0x3ec5), x, z, yaw: -(site.yaw + turn), type: 1, stripped: false, s: site.s, siteKind: site.kind };
      }
    }
  }
  return null;
}

/**
 * The vehicles to find, the plan laid over a world's places as one comes down the road (schedule.ts vehiclePlan): at the
 * place the plan picks for each (a big place within THEME_WAIT_M of where it is due, else the next with room), the
 * planned frame standing on its levelled ground (freeSpot), its parts to lay beside it (besideOf). The world's own
 * wrecks are for their parts.
 */
export class VehicleFinds {
  private readonly planner: SitePlanner;
  /** at each place the plan picked, its finds (ids) */
  private readonly picked = new Map<string, Set<string>>();
  /** the finds, in road order */
  private readonly extra: WreckSpot[] = [];

  constructor(readonly world: World) {
    this.planner = new SitePlanner(vehiclePlan(world.seed, 4000, world.rules.version));
  }

  /** the places down to s taken in, in road order: what each holds decided */
  private upTo(s: number): void {
    if (this.planner.through >= s) return;
    const sites: Site[] = [];
    this.world.sites.between(Math.max(0, this.planner.through - 1), s + 1, sites);
    sites.sort((a, b) => a.s - b.s);
    const ver = this.world.rules.version;
    // (a big place with levelled ground and room for a vehicle may take the plan's)
    const room = (x: Site): boolean => BIG_PLACES.has(x.kind) && x.depth > 0 && freeSpot(x, 0, [], 'van', ver) !== null;
    // (and ground for this one's size: a big one waits for a place it fits; v9 caps 1 found vehicle per site so concurrent main/side/companion finds never collide & drop)
    this.planner.take(
      sites.map((x) => ({
        id: x.id,
        s: x.s,
        kind: x.sort,
        boxes: room(x) ? 1 : 0,
        room: (f) => (ver >= 9 && this.planner.findsAt(x.id).length > 0 ? false : freeSpot(x, 0, [], (f as VehiclePlanned).frame, ver) !== null),
      })),
    );
    for (const x of sites) {
      const finds = this.planner.findsAt(x.id) as readonly VehiclePlanned[];
      if (!finds.length || this.picked.has(x.id)) continue;
      const ids = new Set<string>();
      finds.forEach((f, k) => {
        const sp = freeSpot(x, k, this.extra, f.frame, ver);
        if (!sp) return;
        sp.find = { frame: f.frame, seed: f.seed, tier: f.tier };
        this.extra.push(sp);
        ids.add(sp.id);
      });
      this.picked.set(x.id, ids);
    }
  }

  /** the finds standing at a place (taken in already, or now) */
  at(site: Site): readonly WreckSpot[] {
    this.upTo(site.s);
    const ids = this.picked.get(site.id);
    return ids ? this.extra.filter((x) => ids.has(x.id)) : [];
  }

  /** is this one of the finds (its place picked by the plan) */
  has(spot: Pick<WreckSpot, 'id' | 'siteKind' | 's'>): boolean {
    const minS = (this.world.rules?.version ?? 1) >= 10 ? 0 : TAKE_FROM_M;
    if (!BIG_PLACES.has(spot.siteKind) || spot.s < minS) return false;
    this.upTo(spot.s);
    return this.picked.get(placeOf(spot.id))?.has(spot.id) ?? false;
  }

  /** the finds standing where the world laid no wreck, within [sMin, sMax] of the road */
  extraSpots(sMin: number, sMax: number, out: WreckSpot[] = []): WreckSpot[] {
    this.upTo(sMax);
    for (const sp of this.extra) if (sp.s >= sMin && sp.s <= sMax) out.push(sp);
    return out;
  }
}

/** the world's wrecks anchored within [sMin, sMax] of the road */
export function wreckSpots(world: World, sMin: number, sMax: number, out: WreckSpot[] = []): WreckSpot[] {
  const sites: Site[] = [];
  world.sites.between(sMin, sMax, sites);
  for (const site of sites) {
    for (let i = 0; i < site.objects.length; i++) {
      const o = site.objects[i];
      if (o.kind !== 'wreck') continue;
      // B5: preserve indoor garage slab floor elevation so indoor wrecks spawn cleanly on the slab instead of raw terrain
      const fy = o.floorY ?? indoorFloorY(site, o.x, o.z) ?? undefined;
      // (the object's long axis is (cos yaw, sin yaw), its nose that way: a vehicle's yaw is the other way round)
      out.push({
        id: `${site.id}/w${i}`,
        seed: hash2(site.seed, i, 0x3ec4),
        x: o.x,
        z: o.z,
        yaw: -o.yaw,
        type: o.v & 7,
        stripped: (o.v & 8) !== 0,
        s: site.s,
        siteKind: site.kind,
        ...(fy !== undefined && Number.isFinite(fy) ? { floorY: fy } : {}),
      });
    }
  }
  return out;
}

/** the sites' solids without the wrecks' boxes (the wrecks are vehicles now, solids of their own) */
export class WithoutWrecks implements SolidSource {
  constructor(private readonly inner: SolidSource) {}

  solidsNear(x: number, z: number, r: number, out: Solid[]): void {
    const n = out.length;
    this.inner.solidsNear(x, z, r, out);
    let j = n;
    for (let i = n; i < out.length; i++) if (!out[i].tag.endsWith(':wreck')) out[j++] = out[i];
    out.length = j;
  }
}

/** what the wrecks need of the game */
export interface WreckHost {
  readonly world: World | null;
  readonly core: RenderCore;
  /** B5: optional 5th `floorY` arg gives indoor garage slab top Y so the host may spawn directly on the slab */
  addVehicle(build: Build, x: number, z: number, yaw: number, floorY?: number): ModVehicle;
  /** a vehicle gone from the world, and what rode in it */
  removeVehicle(v: ModVehicle): void;
  /** what was left in it put into its boot or its bed (once its model is in) */
  stowLoot(v: ModVehicle, roll: WreckRoll): Promise<void>;
  /** what a found vehicle's frame comes with put in its places (FrameDef.fittings; once its model is in) */
  stowFittings?(v: ModVehicle): Promise<void>;
  /** what rides in it, as saved (in its frame) */
  ridersOf(v: ModVehicle): SavedLoose[];
  /** put back what rode in it */
  /** (room: which making of its living space they were put in under — SavedWreck.room) */
  restoreRiders(v: ModVehicle, list: readonly SavedLoose[], room?: number): void;
  /** a kept wreck back: the masks of what was being cleaned on it */
  restoreGrimeOf(v: ModVehicle): void;
  /** B10: all active vehicles in the world (owned + live wrecks) for enforcing MAX_OWNED_VEHICLES = 6 on claim */
  readonly vehicles?: readonly ModVehicle[];
  /** B10: vehicles currently protected from cap eviction (seated, focused, hitched, or carrying/carried) */
  protectedVehicles?(): ReadonlySet<ModVehicle>;
  /** B10: current player world position for retiring the furthest excess owned vehicle */
  playerPos?(): { x: number; z: number };
  /** B10: optional UI toast when retiring an excess owned vehicle */
  say?(text: string, seconds?: number): void;
}

/** a wreck there now: its spot, its vehicle, where it came to rest, what it was then (to tell whether it was touched) */
export interface LiveWreck {
  spot: WreckSpot;
  v: ModVehicle;
  /** the roll (null: a kept one, come back) */
  roll: WreckRoll | null;
  x0: number;
  z0: number;
  /** its state as it came (once its model and its loot were in): '' until then */
  sig: string;
  /** kept as it was left already (touched before) */
  kept: boolean;
  /** the lids opened on it already (the reveal is once a lid) */
  opened: Set<string>;
  /** said already: the glint of a find seen close to */
  greeted: boolean;
}

/**
 * A build as it stands, to the hundredth (its ids aside): a part off or on, cleaned, painted, siphoned all show.
 * A thing riding in it shows as what it is in the state it is in (items.ts itemSig: its kind, how many of it,
 * what is left in it, what it holds), so some taken off a stack, a bottle drunk from or a thing put into a
 * box in the boot is a touch too.
 */
function sigOf(b: Build, riders: readonly SavedLoose[]): string {
  const round = (k: string, v: unknown): unknown => (k === 'uid' || k === 'cargo' ? undefined : typeof v === 'number' ? Math.round(v * 100) / 100 : v);
  return JSON.stringify(b, round) + '|' + riders.map((l) => (l.item ? itemSig(l.item) : (l.tool?.kind ?? l.part?.part ?? ''))).sort().join(',');
}

export class Wrecks {
  readonly live = new Map<string, LiveWreck>();
  private readonly byVehicle = new Map<ModVehicle, LiveWreck>();
  readonly kept = new Map<string, SavedWreck>();
  readonly gone = new Set<string>();
  private checkT = 0;
  private readonly spots: WreckSpot[] = [];
  /** spawned and despawned so far (the telemetry's) */
  spawned = 0;
  despawned = 0;

  constructor(
    private readonly host: WreckHost,
    save?: WrecksSave,
  ) {
    if (save) {
      for (const [id, w] of Object.entries(save.kept ?? {})) this.kept.set(id, w);
      for (const id of save.gone ?? []) this.gone.add(id);
    }
  }

  /** is it a wreck of the world's (not taken)? */
  isWreck(v: ModVehicle): boolean {
    return this.byVehicle.has(v);
  }

  wreckOf(v: ModVehicle): LiveWreck | undefined {
    return this.byVehicle.get(v);
  }

  /** the yards the plan picks for a vehicle to find */
  private findsOf: VehicleFinds | null = null;

  /** the plan's vehicles to find in this world (null: no world) */
  private finds(): VehicleFinds | null {
    const w = this.host.world;
    if (!w) return null;
    if (this.findsOf?.world !== w) this.findsOf = new VehicleFinds(w);
    return this.findsOf;
  }

  /** is this a planned showcase vehicle find (vs a regular roadside wreck)? */
  isFind(v: ModVehicle): boolean {
    return !!this.byVehicle.get(v)?.spot.find;
  }

  /** B10: all roadside wrecks and showcase vehicles are drivable/takeable once essential parts are installed */
  takeableSpot(_spot: Pick<WreckSpot, 'id' | 'siteKind' | 's'>): boolean {
    return true;
  }

  /** the vehicles to find, within [sMin, sMax] of the road */
  extraSpots(sMin: number, sMax: number, out: WreckSpot[] = []): WreckSpot[] {
    return this.finds()?.extraSpots(sMin, sMax, out) ?? out;
  }

  /**
   * What lies beside the vehicles to find at a place (places.ts lays them as the place's own):
   * - World v10+: clean showcase vehicle's healthy core parts (engine, radiator, battery, wheels) scattered naturally
   *   directly on bare ground beside the frame (NO tarp, NO wooden pallet).
   * - Legacy v1-v9: neat single row along the vehicle's right side.
   */
  besideAt(site: Site): BesidePart[] {
    const out: BesidePart[] = [];
    for (const sp of this.finds()?.at(site) ?? []) {
      if (!sp.find) continue;
      const ver = this.host.world?.rules?.version ?? 1;
      const v8 = ver >= 8 ? { s: sp.s, version: ver } : undefined;
      const fr = rollFound(sp.find.frame, sp.find.seed, sp.find.tier, v8);
      const size = frameSize(sp.find.frame);
      // (the sim's yaw: forward is (cos yaw, −sin yaw), its right side (sin yaw, cos yaw))
      const fx = Math.cos(sp.yaw);
      const fz = -Math.sin(sp.yaw);
      if (ver >= 10) {
        const r = new Rng(hash2(sp.seed, 0x5ca7, 0x10));
        const n = fr.beside.length;
        const halfL = Math.max(0.85, size.length / 2 - 0.25);
        const step = n > 1 ? Math.min(1.05, (halfL * 2) / (n - 1)) : 0;
        const start = -((n - 1) * step) / 2;
        const isLarge = sp.find.frame === 'elephant' || sp.find.frame === 'camel';
        const lane0 = isLarge ? 0.88 : 0.85;
        const lane1 = isLarge ? 1.22 : 1.42;
        const outJitter = isLarge ? 0.08 : 0.12;
        const rx = -fz;
        const rz = fx;
        const pushScratch = new Push();
        const isClear = (x: number, z: number): boolean => {
          if (site.depth > 0) {
            const dx = x - site.x;
            const dz = z - site.z;
            const b = dx * site.e2x + dz * site.e2z;
            if (b < PAD_FROM + 0.15 || b > site.depth - 0.35) return false;
            if (site.halfL > 2) {
              const a = dx * site.e1x + dz * site.e1z;
              if (Math.abs(a) > site.halfL - 0.35) return false;
            }
          }
          for (const sd of site.solids) {
            if (sd.floor || sd.tag.endsWith(':wreck')) continue;
            if (pushOut(sd, x, z, 0.38, pushScratch)) return false;
          }
          return true;
        };
        const rolls = fr.beside.map((_, i) => ({
          outJ: (r.next() - 0.5) * outJitter,
          alongJ: (r.next() - 0.5) * Math.min(0.16, step * 0.18),
          yawJ: (r.next() - 0.5) * 0.7,
          lane: i % 2 === 0 ? lane0 : lane1,
        }));
        const countBad = (sideSign: 1 | -1): number => {
          let bad = 0;
          for (let i = 0; i < n; i++) {
            const outDist = size.width / 2 + rolls[i].lane + rolls[i].outJ;
            const along = start + step * i + rolls[i].alongJ;
            const px = sp.x + fx * along + rx * sideSign * outDist;
            const pz = sp.z + fz * along + rz * sideSign * outDist;
            if (!isClear(px, pz)) bad++;
          }
          return bad;
        };
        const chosenSide: 1 | -1 = countBad(1) <= countBad(-1) ? 1 : -1;
        const placed: { x: number; z: number }[] = [];
        const freeSpotAt = (px: number, pz: number): boolean =>
          isClear(px, pz) && !placed.some((q) => Math.hypot(px - q.x, pz - q.z) < 0.48);
        fr.beside.forEach((p, i) => {
          const ri = rolls[i];
          const along = start + step * i + ri.alongJ;
          const baseOut = size.width / 2 + ri.lane + ri.outJ;
          const tightOut = size.width / 2 + 0.68;
          const yaw = -sp.yaw + (chosenSide > 0 ? Math.PI / 2 : -Math.PI / 2) + ri.yawJ;
          const candidates: [number, number][] = [
            [sp.x + fx * along + rx * chosenSide * baseOut, sp.z + fz * along + rz * chosenSide * baseOut],
            [sp.x + fx * along + rx * chosenSide * tightOut, sp.z + fz * along + rz * chosenSide * tightOut],
            [sp.x + fx * along - rx * chosenSide * baseOut, sp.z + fz * along - rz * chosenSide * baseOut],
            [sp.x + fx * along - rx * chosenSide * tightOut, sp.z + fz * along - rz * chosenSide * tightOut],
            // Fallback slightly beyond nose/tail along vehicle centerline if both sides are pinched
            [sp.x + fx * (size.length / 2 + 0.8 + (i % 3) * 0.65) + rx * (i < 3 ? -0.55 : 0.55), sp.z + fz * (size.length / 2 + 0.8 + (i % 3) * 0.65) + rz * (i < 3 ? -0.55 : 0.55)],
            [sp.x - fx * (size.length / 2 + 0.8 + (i % 3) * 0.65) + rx * (i < 3 ? -0.55 : 0.55), sp.z - fz * (size.length / 2 + 0.8 + (i % 3) * 0.65) + rz * (i < 3 ? -0.55 : 0.55)],
          ];
          let px = candidates[0][0];
          let pz = candidates[0][1];
          for (const [cx, cz] of candidates) {
            if (freeSpotAt(cx, cz)) {
              px = cx;
              pz = cz;
              break;
            }
          }
          placed.push({ x: px, z: pz });
          out.push({ id: `${sp.id}/b${i}`, inst: p.inst, x: px, z: pz, yaw });
        });
        continue;
      }
      const out1 = size.width / 2 + 1.0;
      const step = Math.min(1.1, (size.length - 0.6) / Math.max(1, fr.beside.length - 1));
      fr.beside.forEach((p, i) => {
        const along = -size.length / 2 + 0.3 + step * i;
        out.push({ id: `${sp.id}/b${i}`, inst: p.inst, x: sp.x + fx * along - fz * out1, z: sp.z + fz * along + fx * out1, yaw: -sp.yaw + Math.PI / 2 });
      });
    }
    return out;
  }

  /** B10: any live roadside wreck or showcase vehicle may be claimed once essential parts are installed */
  takeable(v: ModVehicle): boolean {
    return this.byVehicle.has(v);
  }

  /**
   * B10: Enforce `MAX_OWNED_VEHICLES = 6` across all owned vehicles (`host.vehicles` excluding live wrecks).
   * Retires the furthest non-protected owned vehicle(s) via `host.removeVehicle`, never evicting `justClaimed`,
   * `host.protectedVehicles()`, or vehicles carrying / carried by protected vehicles.
   */
  enforceOwnedCap(justClaimed?: ModVehicle): ModVehicle[] {
    const all = this.host.vehicles;
    if (!all || all.length <= MAX_OWNED_VEHICLES) return [];
    const owned = all.filter((x) => !this.byVehicle.has(x));
    if (owned.length <= MAX_OWNED_VEHICLES) return [];
    const keep = new Set<ModVehicle>();
    if (justClaimed) keep.add(justClaimed);
    for (const p of this.host.protectedVehicles?.() ?? []) keep.add(p);
    // Keep carrier/carried pairs intact with protected vehicles
    let grew = true;
    while (grew) {
      grew = false;
      for (const x of owned) {
        if (x.carriedBy && keep.has(x) && !keep.has(x.carriedBy)) {
          keep.add(x.carriedBy);
          grew = true;
        }
        if (x.carriedBy && keep.has(x.carriedBy) && !keep.has(x)) {
          keep.add(x);
          grew = true;
        }
      }
    }
    const pos = this.host.playerPos?.();
    const refX = pos?.x ?? justClaimed?.sim.px ?? 0;
    const refZ = pos?.z ?? justClaimed?.sim.pz ?? 0;
    const retired: ModVehicle[] = [];
    while (owned.length > MAX_OWNED_VEHICLES) {
      const victim = pickExcessOwnedVehicle(owned, keep, refX, refZ, MAX_OWNED_VEHICLES);
      if (!victim) break;
      const idx = owned.indexOf(victim);
      if (idx >= 0) owned.splice(idx, 1);
      // Detach any remaining vehicle riding on `victim` so no dangling carriedBy reference survives eviction
      for (const rider of owned) {
        if (rider.carriedBy === victim) {
          rider.carriedBy = null;
          rider.awake = Math.max(rider.awake, 2);
        }
      }
      this.host.removeVehicle(victim);
      retired.push(victim);
    }
    if (retired.length > 0) {
      const label = retired[0].view?.frame?.name?.zh ?? '旧车';
      const msg = retired.length === 1
        ? `车辆已达上限（${MAX_OWNED_VEHICLES} 辆），最远的${label}已留在路边`
        : `车辆已达上限（${MAX_OWNED_VEHICLES} 辆），${retired.length} 辆最远的旧车已留在路边`;
      this.host.say?.(msg, 3.2);
    }
    return retired;
  }

  /** taken: one's own vehicle from now on (B10: any roadside wreck or showcase vehicle; enforces MAX_OWNED_VEHICLES = 6) */
  claim(v: ModVehicle): boolean {
    const l = this.byVehicle.get(v);
    if (!l) return false;
    this.byVehicle.delete(v);
    this.live.delete(l.spot.id);
    this.kept.delete(l.spot.id);
    this.gone.add(l.spot.id);
    this.enforceOwnedCap(v);
    return true;
  }

  /** every frame: the wrecks within reach of (x, z) come, the ones far behind go, the ones driven/carried off are claimed */
  update(dt: number, x: number, z: number): void {
    const world = this.host.world;
    if (!world) return;
    // B10: pushing a wreck on foot (> 15 m) keeps its moved position but does NOT auto-claim it;
    // only driving it under power (`sys.running`) or carrying it (`carriedBy !== null`) auto-claims on move
    // (entering via ModGame.enter, hitching via tow, and moto-rack loading call claim(v) explicitly).
    for (const l of [...this.live.values()]) {
      if ((l.v.sys.running || l.v.carriedBy !== null) && Math.hypot(l.v.sim.px - l.x0, l.v.sim.pz - l.z0) > CLAIM_MOVE) {
        this.claim(l.v);
      }
    }
    if ((this.checkT -= dt) > 0) return;
    this.checkT = CHECK_EVERY;
    const s = world.spine.sAtX(x);
    this.spots.length = 0;
    wreckSpots(world, s - WRECK_FAR - 200, s + WRECK_FAR + 200, this.spots);
    // (and the vehicles to find where the world laid none)
    this.extraSpots(s - WRECK_FAR - 200, s + WRECK_FAR + 200, this.spots);
    // the nearest one not there yet, within reach (one a look: a vehicle's model is put together over a frame or two)
    let best: WreckSpot | null = null;
    let bestD = WRECK_NEAR;
    for (const sp of this.spots) {
      if (this.live.has(sp.id) || this.gone.has(sp.id)) continue;
      const k = this.kept.get(sp.id);
      const d = Math.hypot((k?.x ?? sp.x) - x, (k?.z ?? sp.z) - z);
      if (d < bestD) {
        bestD = d;
        best = sp;
      }
    }
    if (best) this.spawn(best);
    // the ones far behind go (kept as they were left, if they were touched)
    for (const l of [...this.live.values()]) {
      if (Math.hypot(l.v.sim.px - x, l.v.sim.pz - z) > WRECK_FAR) this.despawn(l);
    }
  }

  /** B5: Resolve indoor garage floor elevation (m) at `(x, z)` for `sp`'s site, or undefined when outdoors. */
  private indoorFloorAt(sp: WreckSpot, x: number, z: number): number | undefined {
    const world = this.host.world;
    if (!world?.sites) return undefined;
    const sites: Site[] = [];
    world.sites.between(sp.s - 20, sp.s + 20, sites);
    const sid = placeOf(sp.id);
    for (const site of sites) {
      if (site.id !== sid) continue;
      const fy = indoorFloorY(site, x, z);
      if (fy !== null && Number.isFinite(fy)) return fy;
    }
    return undefined;
  }

  private spawn(sp: WreckSpot): void {
    const k = this.kept.get(sp.id);
    let roll: WreckRoll | null = null;
    let v: ModVehicle;
    let floorY: number | undefined;
    if (k) {
      // B5: only apply indoor floor elevation if the kept wreck still stands inside its garage (never pull pushed-outside wrecks back inside)
      floorY = Math.hypot(k.x - sp.x, k.z - sp.z) < 0.5 && sp.floorY !== undefined ? sp.floorY : this.indoorFloorAt(sp, k.x, k.z);
      v = this.host.addVehicle(k.build, k.x, k.z, k.yaw, floorY);
      this.host.restoreRiders(v, k.loose, k.room);
      this.host.restoreGrimeOf(v);
    } else {
      // (a vehicle to find: its planned frame directly on bare ground, its parts scattered beside it — besideAt; the world's wrecks as they roll)
      if (sp.find) {
        const ver = this.host.world?.rules?.version ?? 1;
        const v8 = ver >= 8 ? { s: sp.s, version: ver } : undefined;
        const fr = rollFound(sp.find.frame, sp.find.seed, sp.find.tier, v8);
        roll = { build: fr.build, items: [], tools: [], special: false, finds: [] };
      } else roll = rollWreck(sp.seed, sp.type, sp.stripped, sp.s, false, lootRules(this.host.world?.rules?.version ?? 1));
      floorY = sp.floorY ?? this.indoorFloorAt(sp, sp.x, sp.z);
      v = this.host.addVehicle(roll.build, sp.x, sp.z, sp.yaw, floorY);
    }
    if (floorY !== undefined && Number.isFinite(floorY) && typeof v.liftAboveFloor === 'function') {
      liftAboveFloor(v, floorY);
    }
    const l: LiveWreck = { spot: sp, v, roll, x0: k?.x ?? sp.x, z0: k?.z ?? sp.z, sig: '', kept: !!k && k.touched !== false, opened: new Set(), greeted: false };
    this.live.set(sp.id, l);
    this.byVehicle.set(v, l);
    this.spawned++;
    // (its loot in, once its model is: then it is as it came)
    void (async (): Promise<void> => {
      await v.view.settled();
      if (this.byVehicle.get(v) !== l) return;
      if (roll) await this.host.stowLoot(v, roll);
      if (this.byVehicle.get(v) !== l) return;
      if (sp.find) await this.host.stowFittings?.(v);
      if (this.byVehicle.get(v) !== l) return;
      l.sig = sigOf(v.build, this.host.ridersOf(v));
    })();
  }

  /** has it been touched since it came? (a part, a thing, a wipe, a coat, a push) */
  touched(l: LiveWreck): boolean {
    if (l.kept) return true;
    if (!l.sig) return false;
    if (Math.hypot(l.v.sim.px - l.x0, l.v.sim.pz - l.z0) > KEEP_MOVE) return true;
    return sigOf(l.v.build, this.host.ridersOf(l.v)) !== l.sig;
  }

  private keep(l: LiveWreck): void {
    const v = l.v;
    const rev = roomRev(v.build.frame);
    this.kept.set(l.spot.id, {
      build: v.build,
      x: v.sim.px,
      z: v.sim.pz,
      yaw: v.sim.yaw,
      loose: this.host.ridersOf(v),
      ...(rev ? { room: rev } : {}),
      s: Math.round(l.spot.s * 100) / 100,
      touched: true,
    });
  }

  /** Road arc length `s` of a saved wreck (m), from explicit `w.s`, live spot, or stretch metadata. */
  private wreckSOf(id: string, w: SavedWreck): number | null {
    if (typeof w.s === 'number' && Number.isFinite(w.s)) return w.s;
    const live = this.live.get(id);
    if (live) return live.spot.s;
    const sid = siteIdOf(id);
    const k = stretchOf(sid);
    if (k < 0) return null;
    const world = this.host.world;
    if (world?.sites?.ready?.(k)) {
      const found = world.sites.sitesOf(k).find((x) => x.id === sid);
      return found ? found.s : null;
    }
    return (k + 1) * SITE_SLOT;
  }

  private despawn(l: LiveWreck): void {
    if (this.touched(l)) this.keep(l);
    this.live.delete(l.spot.id);
    this.byVehicle.delete(l.v);
    this.host.removeVehicle(l.v);
    this.despawned++;
  }

  /** everything there now goes (a new world, a jump down the road): the touched ones kept */
  clear(): void {
    for (const l of [...this.live.values()]) this.despawn(l);
  }

  /** for the save: the kept ones (the touched ones there now too), the taken ones; prunes untouched kept entries > maxBehind behind playerS */
  snapshot(playerS?: number, maxBehind = PRUNE_BEHIND_M): WrecksSave {
    for (const l of this.live.values()) if (this.touched(l)) this.keep(l);
    if (playerS !== undefined && Number.isFinite(playerS) && playerS > maxBehind) {
      pruneKeptWrecks(
        this.kept,
        playerS,
        (id, w) => this.wreckSOf(id, w),
        maxBehind,
        (id) => {
          const live = this.live.get(id);
          return !!live && live.sig !== '' && !this.touched(live);
        },
      );
    }
    return { kept: Object.fromEntries(this.kept), gone: [...this.gone] };
  }

  /** the build uids of the kept ones, and of their parts (their grime masks are kept with the save) */
  keptGrimeKeys(): string[] {
    const out: string[] = [];
    for (const w of this.kept.values()) {
      if (w.build.grime) out.push(`${w.build.uid}:body`);
      for (const inst of Object.values(w.build.parts)) {
        if (inst.grime) out.push(inst.uid);
        for (const sub of Object.values(inst.sub)) if (sub.grime) out.push(sub.uid);
      }
    }
    return out;
  }
}

// ------------------------------------------------------------------ the glint of a find

const GLINT_RANGE = 45;

/** a four-pointed star of light, drawn once */
function glintTexture(): THREE.Texture {
  const n = 64;
  const c = document.createElement('canvas');
  c.width = n;
  c.height = n;
  const g = c.getContext('2d')!;
  const h = n / 2;
  const glow = g.createRadialGradient(h, h, 0, h, h, h);
  glow.addColorStop(0, 'rgba(255,255,255,1)');
  glow.addColorStop(0.18, 'rgba(255,246,214,0.55)');
  glow.addColorStop(1, 'rgba(255,240,200,0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, n, n);
  // the rays: long across and up, short on the diagonals
  g.globalCompositeOperation = 'lighter';
  for (const [len, w, turn] of [
    [h, 2.4, 0],
    [h, 2.4, Math.PI / 2],
    [h * 0.45, 1.6, Math.PI / 4],
    [h * 0.45, 1.6, -Math.PI / 4],
  ] as const) {
    g.save();
    g.translate(h, h);
    g.rotate(turn);
    const ray = g.createLinearGradient(-len, 0, len, 0);
    ray.addColorStop(0, 'rgba(255,240,200,0)');
    ray.addColorStop(0.5, 'rgba(255,255,255,0.95)');
    ray.addColorStop(1, 'rgba(255,240,200,0)');
    g.fillStyle = ray;
    g.fillRect(-len, -w / 2, len * 2, w);
    g.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** the parts of a wreck that glint: rare finds not under a shut lid, its mount (a wheel's for a tyre) */
export function glintsOf(v: ModVehicle): { mount: string; part: string; star: number }[] {
  const out: { mount: string; part: string; star: number }[] = [];
  const frame = v.build.frame;
  for (const [mount, inst] of Object.entries(v.build.parts)) {
    if (v.view.shutOver(mount)) continue;
    for (const id of [inst.part, ...Object.values(inst.sub).map((x) => x.part)]) {
      if (isRare(frame, id)) out.push({ mount, part: id, star: partStars(id) });
    }
  }
  return out;
}

/**
 * A rare part on a wreck, not under a shut lid, catches the light now and then: a star flares on it for a
 * moment (gold for a ★5), every few seconds while one is within 45 m — a find is seen from the road
 */
export class WreckGlints {
  readonly group = new THREE.Group();
  private readonly tex = glintTexture();
  private readonly pool: { sprite: THREE.Sprite; t: number; mat: THREE.SpriteMaterial }[] = [];
  /** per wreck: when it glints next (s) */
  private readonly due = new Map<ModVehicle, number>();
  private readonly box = new THREE.Box3();
  private readonly at = new THREE.Vector3();
  /** flares so far (the telemetry's) */
  flares = 0;

  constructor(private readonly scene: THREE.Scene) {
    this.group.name = 'wrecks:glints';
    this.scene.add(this.group);
  }

  private sprite(): { sprite: THREE.Sprite; t: number; mat: THREE.SpriteMaterial } {
    const free = this.pool.find((p) => p.t >= 1);
    if (free) return free;
    const mat = new THREE.SpriteMaterial({ map: this.tex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false, toneMapped: false });
    const sprite = new THREE.Sprite(mat);
    sprite.renderOrder = 5;
    sprite.visible = false;
    this.group.add(sprite);
    const p = { sprite, t: 1, mat };
    this.pool.push(p);
    return p;
  }

  /**
   * @param wrecks the wrecks there now
   * @param eye where one looks from (render space)
   * @param light how much light there is to catch (0 night … 1 day; a lamp on it at night does too)
   */
  update(dt: number, wrecks: readonly LiveWreck[], eye: THREE.Vector3, light: number, time: number): void {
    for (const p of this.pool) {
      if (p.t >= 1) continue;
      p.t = Math.min(1, p.t + dt / 0.75);
      // up fast, down slow, a quarter turn as it goes
      const k = p.t < 0.25 ? p.t / 0.25 : Math.pow(1 - (p.t - 0.25) / 0.75, 1.6);
      const size = 0.55 * k + 0.05;
      p.sprite.scale.set(size, size, 1);
      p.mat.rotation = p.t * 0.9;
      p.mat.opacity = Math.min(1, k * 1.2);
      p.sprite.visible = p.t < 1;
    }
    if (light < 0.08) return;
    for (const l of wrecks) {
      const v = l.v;
      if (!l.sig) continue;
      v.view.root.updateMatrixWorld();
      const d = this.at.setFromMatrixPosition(v.view.root.matrixWorld).distanceTo(eye);
      if (d > GLINT_RANGE) continue;
      const due = this.due.get(v) ?? time + 0.5 + ((l.spot.seed >>> 0) % 1000) / 500;
      if (!this.due.has(v)) this.due.set(v, due);
      if (time < due) continue;
      this.due.set(v, time + 2.6 + ((l.spot.seed >>> 3) % 1000) / 600 + Math.random() * 0.8);
      const list = glintsOf(v);
      if (!list.length) continue;
      const g = list[Math.floor(Math.random() * list.length)];
      if (!v.view.boundsOf(g.mount, this.box)) continue;
      const p = this.sprite();
      this.box.getCenter(p.sprite.position);
      // (towards the eye a little: on its skin, not inside it)
      const toward = this.at.subVectors(eye, p.sprite.position).normalize();
      const size = this.box.getSize(new THREE.Vector3());
      p.sprite.position.addScaledVector(toward, Math.min(0.5, Math.max(size.x, size.y, size.z) * 0.45));
      p.t = 0;
      p.mat.color.setRGB(1, g.star >= 5 ? 0.78 : 0.93, g.star >= 5 ? 0.35 : 0.7);
      p.mat.color.multiplyScalar(0.6 + 0.6 * Math.min(1, light));
      p.sprite.visible = true;
      this.flares++;
    }
    // (the wrecks gone: forgotten)
    if (this.due.size > wrecks.length) {
      const there = new Set(wrecks.map((l) => l.v));
      for (const v of [...this.due.keys()]) if (!there.has(v)) this.due.delete(v);
    }
  }

  dispose(): void {
    for (const p of this.pool) {
      p.sprite.removeFromParent();
      p.mat.dispose();
    }
    this.tex.dispose();
  }
}
