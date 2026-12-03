/**
 * Putting vehicles together (docs/MODCAR.md §2): part instances, a frame's factory fit, fitting and taking
 * off parts, and a compact text form of a build for URLs, saves and tests.
 *
 * Any part fits any mount of its category, on any frame; nothing here checks "realism". What a build
 * can actually do is decided by rules.ts and derive.ts.
 */
import { frameDef } from './frames';
import { FACTORY_PAINT } from './palette';
import { hasPart, normalizePartId, partDef, PARTS } from './parts';
import {
  batteryCapShare,
  CANONICAL_FUEL,
  normalizeFuelType,
  SUB_CATEGORIES,
  type Build,
  type Category,
  type FrameDef,
  type FuelType,
  type MountDef,
  type PartDef,
  type PartInstance,
  type Text,
  type UnifiedFuelType,
} from './types';

let counter = 0;

/** a fresh id for a part instance or a build (unique within the session, readable in logs) */
export function newUid(prefix: string): string {
  counter++;
  return `${prefix}${counter.toString(36)}`;
}

/** ids already in use (a game read back from a save): new ones are counted on from past them */
export function reserveUids(uids: Iterable<string>): void {
  for (const u of uids) {
    const n = parseInt(u.slice(1), 36);
    if (Number.isFinite(n) && n > counter) counter = n;
  }
}

export interface InstanceOpts {
  cond?: number;
  paint?: number;
  dirt?: number;
  rust?: number;
  crust?: number;
  /** tanks: litres of unified petrol in it; default empty */
  fuelL?: number;
  /** accepted for legacy callers/saves; always normalized to canonical petrol */
  fuelType?: FuelType;
  /** batteries: charge 0…1 (clamped to batteryCapShare(cond); default 0.8) */
  charge?: number;
  /** engines: oil as a share of full (default full); radiators: coolant share (default full) */
  oil?: number;
  coolant?: number;
  tread?: number;
}

/** single-truth sync for tyre condition: flat -> 0, else clamped tread (0..1) */
export function syncTireCond(t: PartInstance): void {
  const raw = Number.isFinite(t.tread) ? t.tread! : 1;
  t.cond = t.flat ? 0 : Math.max(0, Math.min(1, raw));
}

/** a new instance of a part, with its fluids where it holds any */
export function newInstance(partId: string, o: InstanceOpts = {}): PartInstance {
  const id = normalizePartId(partId);
  const p = partDef(id);
  const rawCond = o.cond !== undefined && Number.isFinite(o.cond) ? Math.max(0, Math.min(1, o.cond)) : 1;
  const inst: PartInstance = {
    uid: newUid('p'),
    part: id,
    cond: rawCond,
    paint: o.paint ?? -1,
    dirt: o.dirt ?? 0,
    rust: o.rust ?? 0,
    ...(o.crust ? { crust: o.crust } : {}),
    fluids: {},
    sub: {},
  };
  if (p.engine && p.engine.oilL > 0) inst.fluids.oilL = p.engine.oilL * (o.oil ?? 1);
  if (p.radiator) inst.fluids.coolantL = p.radiator.coolantL * (o.coolant ?? 1);
  if (p.battery) {
    const cap = batteryCapShare(inst.cond);
    const rawCharge = o.charge !== undefined && Number.isFinite(o.charge) ? o.charge : 0.8;
    inst.fluids.charge = Math.max(0, Math.min(cap, rawCharge));
  }
  if (p.fuelTank) {
    const l = Math.min(p.fuelTank.litres, o.fuelL ?? 0);
    inst.fluids.fuel = l > 0 ? { [normalizeFuelType(o.fuelType)]: l } : {};
  }
  if (p.tire) {
    const raw = o.tread ?? o.cond ?? 1;
    inst.tread = Number.isFinite(raw) ? Math.max(0, Math.min(1, raw)) : 1;
    syncTireCond(inst);
  }
  return inst;
}

/** what a tyre repair kit gives back of the tread (docs/V3/plan/growth.md §五: unified single truth with cond) */
export const TYRE_KIT_TREAD = 0.5;

/** permanent durability restored by one battery repair kit (`nd_bat_repair`, B7) */
export const BAT_REPAIR_COND = 0.5;

/** categories mended by an engine repair kit (powertrain only — radiators are non-repairable consumables under B8) */
export const ENGINE_KIT_CATS: ReadonlySet<Category> = new Set(['engine', 'turbo', 'gearbox']);

/** part categories that are strictly non-repairable consumables (must swap/scavenge, B8) */
export const NON_REPAIRABLE_CATS: ReadonlySet<Category> = new Set(['radiator']);

/** true when a part or category can be repaired with kits (radiators are non-repairable under B8) */
export function isRepairablePart(partOrCat: string | Category | PartDef): boolean {
  const cat = typeof partOrCat === 'string' ? (hasPart(partOrCat) ? partDef(partOrCat).cat : (partOrCat as Category)) : partOrCat.cat;
  return !NON_REPAIRABLE_CATS.has(cat);
}

export type MendKind = 'engine' | 'tire' | 'battery' | 'batteryRepair';

/** restore a repaired mechanical part's visual finish to clean, refurbished condition */
export function refreshPartVisual(inst: PartInstance): void {
  inst.dirt = 0;
  inst.rust = 0;
  inst.crust = 0;
  inst.polish = 1;
  inst.grime = false;
}

/**
 * Refurbish a battery with `nd_bat_repair` (B7): restores permanent durability ceiling `cond` (+50% default),
 * clamps charge inside the updated ceiling, and refreshes dirty/rusty exterior finish.
 * Returns false for non-battery parts.
 */
export function repairBattery(inst: PartInstance, amount = BAT_REPAIR_COND): boolean {
  if (partDef(inst.part).cat !== 'battery') return false;
  const base = Number.isFinite(inst.cond) ? Math.max(0, Math.min(1, inst.cond)) : 1;
  const delta = Number.isFinite(amount) ? Math.max(0, amount) : BAT_REPAIR_COND;
  inst.cond = Math.max(0, Math.min(1, base + delta));
  inst.fluids ??= {};
  if (inst.fluids.charge !== undefined) {
    const curCh = Number.isFinite(inst.fluids.charge) ? inst.fluids.charge : 0;
    inst.fluids.charge = Math.max(0, Math.min(batteryCapShare(inst.cond), curCh));
  }
  refreshPartVisual(inst);
  return true;
}

/**
 * A one-use mending kit on what it mends (engine repair kit, tyre repair kit, battery charger, and battery repair kit):
 *   - 'engine': powertrain (engine/turbo/gearbox; radiators rejected under B8) condition up by `amount` + visual refresh.
 *   - 'tire': clears flat & flatKm, tread +TYRE_KIT_TREAD, syncs cond = tread + visual refresh.
 *   - 'battery': charger adds charge up to permanent ceiling `batteryCapShare(cond)` (never raises `cond`, B7).
 *   - 'batteryRepair': `nd_bat_repair` restores permanent `cond` (+`amount`, default +50%) + visual refresh (B7).
 * False: not what it mends.
 */
export function mendPart(inst: PartInstance, cat: MendKind, amount: number): boolean {
  if (cat === 'batteryRepair') return repairBattery(inst, amount);
  const partCat = partDef(inst.part).cat;
  if (cat === 'engine' ? !ENGINE_KIT_CATS.has(partCat) : partCat !== cat) return false;
  const add = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  if (cat === 'battery') {
    const cap = batteryCapShare(inst.cond);
    inst.fluids ??= {};
    const curCh = Number.isFinite(inst.fluids.charge) ? inst.fluids.charge! : 0;
    inst.fluids.charge = Math.min(cap, Math.max(0, curCh + add));
    return true;
  }
  if (cat === 'tire') {
    inst.flat = false;
    delete inst.flatKm;
    const base = Number.isFinite(inst.tread) ? inst.tread! : 1;
    inst.tread = Math.min(1, Math.max(0, base + TYRE_KIT_TREAD));
    syncTireCond(inst);
  } else {
    const base = Number.isFinite(inst.cond) ? Math.max(0, Math.min(1, inst.cond)) : 0;
    inst.cond = Math.min(1, base + add);
  }
  refreshPartVisual(inst);
  return true;
}

/** the sub-mounts a part offers: a tyre on a rim that takes one, a turbo on an engine that takes one */
export function subMountsOf(p: PartDef): string[] {
  const out: string[] = [];
  if (p.rim?.tire) out.push('tire');
  if (p.engine?.turbo) out.push('turbo');
  return out;
}

/** the category a sub-mount takes ('tire' → tire, 'turbo' → turbo) */
export function subCategory(sub: string): PartDef['cat'] {
  return sub === 'tire' ? 'tire' : 'turbo';
}

/** can this part sit on that mount? (category only — that is the whole point) */
export function fits(mount: MountDef, p: PartDef): boolean {
  return mount.cat === p.cat;
}

/** every mount of the frame that takes this part */
export function mountsFor(frame: FrameDef, p: PartDef): MountDef[] {
  return frame.mounts.filter((m) => fits(m, p));
}

/** is it a part that goes on another part? (a tyre, a turbo) */
export function isSubPart(p: PartDef): boolean {
  return SUB_CATEGORIES[p.cat] !== undefined;
}

/**
 * Fit an instance to a mount; whatever was there comes off and is returned (a swap).
 * A panel remembers the frame it now has the shape of.
 */
export function fitPart(build: Build, mountId: string, inst: PartInstance): PartInstance | null {
  const frame = frameDef(build.frame);
  const mount = frame.mounts.find((m) => m.id === mountId);
  if (!mount) throw new Error(`frame ${frame.id} has no mount ${mountId}`);
  const p = partDef(inst.part);
  if (!fits(mount, p)) throw new Error(`${p.id} (${p.cat}) does not go on ${mountId} (${mount.cat})`);
  const old = build.parts[mountId] ?? null;
  if (mount.cat === 'door' || mount.cat === 'hood' || mount.cat === 'trunk') inst.shapeOf = frame.id;
  build.parts[mountId] = inst;
  return old;
}

export function removePart(build: Build, mountId: string): PartInstance | null {
  const old = build.parts[mountId] ?? null;
  delete build.parts[mountId];
  return old;
}

/** fit a tyre to a rim or a turbo to an engine; returns what was there */
export function fitSub(parent: PartInstance, sub: string, inst: PartInstance): PartInstance | null {
  const host = partDef(parent.part);
  if (!subMountsOf(host).includes(sub)) throw new Error(`${host.id} has no ${sub} mount`);
  const p = partDef(inst.part);
  if (p.cat !== subCategory(sub)) throw new Error(`${p.id} does not go on a ${sub} mount`);
  const old = parent.sub[sub] ?? null;
  parent.sub[sub] = inst;
  return old;
}

export function removeSub(parent: PartInstance, sub: string): PartInstance | null {
  const old = parent.sub[sub] ?? null;
  delete parent.sub[sub];
  return old;
}

/** the factory part for a mount of a frame (tags stock:<frame>), or null if the frame has none for it */
/**
 * What a build lacks of what its frame came with from the works: every place the works filled (stockPartFor) that is
 * empty now — its mount, its sort, its name — in the frame's order. A whole vehicle: none.
 */
export function missingMounts(build: Build): { id: string; cat: Category; label: Text }[] {
  const f = frameDef(build.frame);
  return f.mounts.filter((m) => !build.parts[m.id] && stockPartFor(f, m)).map((m) => ({ id: m.id, cat: m.cat, label: m.label }));
}

export function stockPartFor(frame: FrameDef, mount: MountDef): string | null {
  if (frame.bare?.includes(mount.id)) return null;
  const tag = `stock:${frame.id}`;
  const cands = PARTS.filter((p) => p.cat === mount.cat && p.tags?.includes(tag));
  if (!cands.length) return null;
  if (cands.length === 1) return cands[0].id;
  // several factory parts of one category: the rear seats get the bench, a motorhome's rear hubs the dual rims
  if (mount.cat === 'seat') {
    const bench = cands.find((p) => p.id === 'seat_bench');
    const single = cands.find((p) => p.id !== 'seat_bench');
    return (mount.id === 'seat_rear' ? bench : single)?.id ?? cands[0].id;
  }
  if (mount.cat === 'rim') {
    const dual = cands.find((p) => p.rim?.dual);
    const single = cands.find((p) => !p.rim?.dual);
    return ((mount.axle === 'rear' ? dual : single) ?? cands[0]).id;
  }
  return cands[0].id;
}

/** the axles' categories (docs/MODCAR.md §22) */
export const AXLE_CATS: ReadonlySet<string> = new Set(['suspension', 'brakes', 'diff']);

/**
 * A build saved before the axles had parts of their own (none of them on it): its frame's factory suspension, brakes
 * and differential fitted, as worn as the build. True when it was one.
 */
export function fitAxles(build: Build): boolean {
  const frame = frameDef(build.frame);
  const mounts = frame.mounts.filter((m) => AXLE_CATS.has(m.cat));
  if (!mounts.length || mounts.some((m) => build.parts[m.id])) return false;
  for (const m of mounts) {
    const id = stockPartFor(frame, m);
    if (id) fitPart(build, m.id, newInstance(id, { cond: build.cond, dirt: build.dirt, rust: build.rust }));
  }
  return true;
}

/** the tyre a frame's factory rims wear */
export function stockTireFor(frame: FrameDef): string | null {
  const tag = `stock:${frame.id}`;
  return PARTS.find((p) => p.cat === 'tire' && p.tags?.includes(tag))?.id ?? null;
}

export interface BuildOpts {
  /** share of the tank filled (default 0.6) */
  fuel?: number;
  /** condition of every part (default 1) */
  cond?: number;
  /** leave these mounts empty */
  without?: readonly string[];
  paint?: number;
  paint2?: number;
}

/** a frame with its whole factory fit: the vehicle as it left the works */
export function stockBuild(frameId: string, o: BuildOpts = {}): Build {
  const frame = frameDef(frameId);
  const paints = FACTORY_PAINT[frameId] ?? [0, 1];
  const build: Build = { uid: newUid('b'), frame: frameId, paint: o.paint ?? paints[0], paint2: o.paint2 ?? paints[1], dirt: 0, rust: 0, cond: o.cond ?? 1, parts: {} };
  const tyre = stockTireFor(frame);
  const without = new Set(o.without ?? []);
  for (const m of frame.mounts) {
    if (without.has(m.id)) continue;
    const id = stockPartFor(frame, m);
    if (!id) continue;
    const p = partDef(id);
    const fuelL = p.fuelTank ? p.fuelTank.litres * (o.fuel ?? 0.6) : 0;
    const fuelType = frame.mounts.some((mm) => mm.cat === 'engine') ? stockFuelType(frame) : 'petrol';
    const inst = newInstance(id, { cond: o.cond, fuelL, fuelType });
    if (p.rim?.tire && tyre) fitSub(inst, 'tire', newInstance(tyre, { cond: o.cond }));
    fitPart(build, m.id, inst);
  }
  return build;
}

/** all vehicles burn unified petrol (v10) */
function stockFuelType(_frame: FrameDef): UnifiedFuelType {
  return CANONICAL_FUEL;
}

// ------------------------------------------------------------------ text form

/**
 * "sedan;engine=eng_v8+turbo:turbo_small;hub_FL=rim_cart;seat_driver=seat_toilet;-hood"
 * The first field is a frame id, or "stock:<frame>" to start from its factory fit; then mount=part
 * (+sub:part for a tyre or turbo), or -mount to leave it empty.
 */
export function decodeBuild(text: string, o: BuildOpts = {}): Build {
  const fields = text.split(';').map((f) => f.trim()).filter(Boolean);
  const head = fields.shift() ?? 'stock:sedan';
  const stock = head.startsWith('stock:');
  const frameId = stock ? head.slice(6) : head;
  const build = stock ? stockBuild(frameId, o) : { uid: newUid('b'), frame: frameId, paint: o.paint ?? 0, paint2: o.paint2 ?? 1, dirt: 0, rust: 0, cond: 1, parts: {} };
  frameDef(frameId);
  for (const f of fields) {
    if (f.startsWith('-')) {
      removePart(build, f.slice(1));
      continue;
    }
    const [mountId, rhs] = f.split('=');
    if (!mountId || !rhs) throw new Error(`bad build field "${f}"`);
    const [rawPartId, ...subs] = rhs.split('+');
    const partId = normalizePartId(rawPartId);
    if (!hasPart(partId)) throw new Error(`bad build field "${f}": unknown part ${rawPartId}`);
    const p = partDef(partId);
    const inst = newInstance(partId, { fuelL: p.fuelTank ? p.fuelTank.litres * (o.fuel ?? 0.6) : 0, fuelType: guessFuel(build) });
    for (const s of subs) {
      const [sub, rawSubPart] = s.split(':');
      if (rawSubPart === undefined) {
        // a bare "+tyre" keeps the factory tyre: nothing to do
        continue;
      }
      const subPart = normalizePartId(rawSubPart);
      if (subPart) fitSub(inst, sub, newInstance(subPart));
    }
    // a rim given without a tyre keeps the frame's factory tyre unless "+tire:" says none
    if (p.rim?.tire && !subs.some((s) => s.startsWith('tire:'))) {
      const t = stockTireFor(frameDef(frameId));
      if (t) fitSub(inst, 'tire', newInstance(t));
    }
    fitPart(build, mountId, inst);
  }
  return build;
}

function guessFuel(_build: Build): UnifiedFuelType {
  return CANONICAL_FUEL;
}

export function encodeBuild(build: Build): string {
  const fields = [build.frame];
  for (const [mount, inst] of Object.entries(build.parts).sort(([a], [b]) => a.localeCompare(b))) {
    let f = `${mount}=${inst.part}`;
    for (const [sub, si] of Object.entries(inst.sub)) f += `+${sub}:${si.part}`;
    fields.push(f);
  }
  return fields.join(';');
}

/** every instance in a build, sub-parts included */
export function* allInstances(build: Build): Generator<{ mount: string; sub: string | null; inst: PartInstance }> {
  for (const [mount, inst] of Object.entries(build.parts)) {
    yield { mount, sub: null, inst };
    for (const [sub, si] of Object.entries(inst.sub)) yield { mount, sub, inst: si };
  }
}
