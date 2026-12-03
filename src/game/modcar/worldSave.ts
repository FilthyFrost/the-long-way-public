/**
 * A save and the world it was made in, now that the generator has versions and, within version 2, revisions
 * (core/world/rules.ts WORLD_REV; docs/V3/nodes/W1-worldgen.md, step W1.3).
 *
 * WRITING. A save of a version 1 world names its seed and nothing more, as saves always did. A save of a
 * version 2 world also names the version, how many regions the world knows and the generator's revision
 * (`savedWorldOf`), and keeps what a later revision needs to make sense of it (`stampWorld`): beside every
 * vehicle, the walker and every thing lying about beyond the workshop's plots how far along the road it is,
 * and the kind of every place the save remembers something of.
 *
 * READING A SAVE OF ANOTHER REVISION (`worldMoved`, `rehome`). While version 2 is being built its worlds
 * change with the generator: the same seed lays another road through other land. Where the save says a
 * vehicle stands there may now be a hill or a lake. So before the game reads such a save it is rewritten in
 * place — the game then reads it as it reads any save:
 *
 *  - every vehicle beyond the workshop's plots stands on the road again at the arc length it had reached, in
 *    the lane and facing down the road as a game begun on the road stands its vehicle; two that were close
 *    together stand one behind the other, the one driven where it was;
 *  - the walker is beside the vehicle they sat in or were nearest to, else on the road's verge at their own
 *    arc length;
 *  - a thing lying about stays where it is on the plan and takes its height from the land; one that would lie
 *    in water or inside what stands there now is put beside the road at its arc length;
 *  - what was remembered of the places and the wrecks is kept where the place is still there under its id
 *    and still of its kind (a kept wreck then lies where the world has it now), and forgotten otherwise;
 *  - the revision is written as this build's.
 *
 * The workshop, its yard and the proving ground are plots of the world's land (seamless.ts): the same in every
 * revision. What stands or lies on them is left as it is.
 *
 * A world of version 1 never changes and never goes through this. Nothing here draws or touches the page: the
 * save and the world in, the save out (harness/sim/v3_world_save.test.ts).
 */
import { frameDef } from '../../core/modcar/frames';
import type { Text } from '../../core/modcar/types';
import { NEWEST_WORLD, RULES_V1, WORLD_REV, type WorldVersion } from '../../core/world/rules';
import { SITE_SLOT, type Site } from '../../core/world/sites';
import { pushOut, Push, type Solid, type SolidSource } from '../../core/world/solids';
import { SpineSample } from '../../core/world/spine';
import { TerrainPoint, type World } from '../../core/world/terrain';
import { isDriveFloor, overSolid, type FloorGround } from './floorGround';
import { worldOfSave, type SavedWorld, type SaveV1 } from './save';
import { liftAboveFloor, type ModVehicle } from './vehicle';

export { NEWEST_WORLD, WORLD_REV, liftAboveFloor };

/** what the player is told when a save of another revision has been opened */
export const WORLD_CHANGED: Text = { zh: '世界有了变化，车和人已放回路上', en: 'the world is generated differently since this save was written: the vehicles and the traveller were put back on the road' };

/** a vehicle on the road stands this far right of the centre line (m): in the lane (ModGame.placeOnRoad) */
const LANE = 1.6;
/** no vehicle is stood on the first metres of the road: its tail would be in the workshop's gate */
const MIN_S = 6;
/** between two vehicles stood one behind the other (m) */
const GAP = 2;
/** the walker beside a vehicle: this far beyond its flank (m) */
const BESIDE = 1.3;
/** the walker on foot is put beside a vehicle that stood within this of them (m); further off they keep their own place along the road */
const NEAR_VEHICLE = 250;
/** the verge: the walker's place on it, and where things put beside the road begin (m right of the centre line; the paved surface ends at 4.5) */
const VERGE_WALK = 5.2;
const VERGE_THINGS = 5.8;
/** a place by the road that is under water or on a bridge is passed over in steps of this (m), no further than this many */
const DRY_STEP = 12;
const DRY_TRIES = 80;
/** no id of a place is believed that names a stretch beyond this (20,000 km of road): the places are laid out from the road's start to the one asked for */
const MAX_STRETCH = 16_000;
/** untouched road sites and wrecks further behind the player than this (m) are pruned when saving */
export const PRUNE_BEHIND_M = 2000;

/** what `rehome` did, in numbers */
export interface Rehomed {
  /** vehicles stood on the road again */
  vehicles: number;
  /** the walker: left where they were (the workshop's plots), put beside a vehicle, or on the verge */
  walker: 'kept' | 'vehicle' | 'verge';
  /** things lying about that took their height from the land where they were, and those put beside the road */
  dropped: number;
  roadside: number;
  /** entries of the places' and the wrecks' memory forgotten, and kept wrecks laid where the world has them now */
  forgotten: number;
  wrecksMoved: number;
}

/** true when `version` is one of the supported world generator versions (`1..NEWEST_WORLD`, currently `1..10`) */
export function isSupportedWorldVersion(version: unknown): version is WorldVersion {
  return typeof version === 'number' && Number.isInteger(version) && version >= 1 && version <= NEWEST_WORLD;
}

/** what a save says of the world it is written in */
export function savedWorldOf(world: World, seed: number): SavedWorld {
  const r = world.rules;
  // (version 1 with its own count: the seed alone, as every save before there were versions)
  if (r.version === 1) return r.regionCount === RULES_V1.regionCount ? { seed } : { seed, regionCount: r.regionCount };
  return { seed, version: r.version, regionCount: r.regionCount, rev: WORLD_REV };
}

/** is the save of a world this build generates otherwise now: of version 2..NEWEST_WORLD and written under another revision */
export function worldMoved(s: SaveV1): boolean {
  const w = worldOfSave(s);
  return !!w && (w.version ?? 1) >= 2 && w.rev !== WORLD_REV;
}

const tp = new TerrainPoint();
const floorTp = new TerrainPoint();
const st = new SpineSample();
const push = new Push();
const near: Solid[] = [];

/** is (x, z) within one of the caller's plots of the world's land (the workshop and its yard, the proving ground) */
function onPlot(world: World, x: number, z: number): boolean {
  for (const p of world.plots) if (x >= p.x0 && x <= p.x1 && z >= p.z0 && z <= p.z1) return true;
  return false;
}

/** the place an id of the places' or the wrecks' memory belongs to: `site12p/c3`, `site12p`, `site12p/b0/d1` are all of site12p */
export function siteIdOf(id: string): string {
  const cut = id.indexOf('/');
  return cut < 0 ? id : id.slice(0, cut);
}

/** the stretch of the road a place's id names (site12p: 12); −1 for what is no place's id, or names a stretch further than any journey goes */
export function stretchOf(siteId: string): number {
  const m = /^site(\d+)/.exec(siteId);
  const k = m ? Number(m[1]) : -1;
  return k <= MAX_STRETCH ? k : -1;
}

/**
 * The place of an id, in this world; null: it has none there. With `layOut` the places are laid out as far
 * down the road as the id says (they are laid out in order from the road's start); without it only a place
 * already laid out is found — and undefined says the stretch has not been, so nothing is known of it here.
 */
function siteOf(world: World, siteId: string, cache: Map<string, Site | null>, layOut: boolean): Site | null | undefined {
  const known = cache.get(siteId);
  if (known !== undefined) return known;
  const k = stretchOf(siteId);
  if (k >= 0 && !layOut && !world.sites.ready(k)) return undefined;
  const site = k >= 0 ? (world.sites.sitesOf(k).find((x) => x.id === siteId) ?? null) : null;
  cache.set(siteId, site);
  return site;
}

/** every id the save remembers something under at a place: the containers, the pumps, the things taken, the roadside workshops, the doors, the wrecks */
function rememberedIds(s: SaveV1): string[] {
  const p = s.places;
  const w = s.wrecks;
  return [...(p?.searched ?? []), ...(p?.open ?? []), ...Object.keys(p?.left ?? {}), ...Object.keys(p?.pumps ?? {}), ...(p?.taken ?? []), ...Object.keys(p?.shops ?? {}), ...Object.keys(p?.doors ?? {}), ...Object.keys(w?.kept ?? {}), ...(w?.gone ?? [])];
}

const cm = (v: number): number => Math.round(v * 100) / 100;

/**
 * A save of a version 2 world, as it is written: beside every vehicle, the walker and every thing lying about
 * beyond the plots, how far along the road its nearest road point is; and the kind of every place something
 * is remembered of. (A save of a version 1 world is left as it is.)
 *
 * Nothing is laid out for this: a place remembered since an earlier session, further down the road than this
 * session has been, keeps the kind the save it was loaded from had for it (`known`).
 */
export function stampWorld(s: SaveV1, world: World, known?: Readonly<Record<string, string>>): void {
  const w = s.world;
  if (!w || world.rules.version < 2) return;
  for (const sv of s.vehicles) {
    if (!Number.isFinite(sv.x) || !Number.isFinite(sv.z) || onPlot(world, sv.x, sv.z)) continue;
    world.shape(sv.x, sv.z, tp);
    sv.s = cm(tp.s);
  }
  if (Number.isFinite(s.player.x) && Number.isFinite(s.player.z) && !onPlot(world, s.player.x, s.player.z)) {
    world.shape(s.player.x, s.player.z, tp);
    s.player.s = cm(tp.s);
  }
  for (const l of s.loose) {
    if (l.on !== undefined || !Number.isFinite(l.x) || !Number.isFinite(l.z) || onPlot(world, l.x, l.z)) continue;
    world.shape(l.x, l.z, tp);
    l.s = cm(tp.s);
  }
  const cache = new Map<string, Site | null>();
  const sites: Record<string, string> = {};
  let any = false;
  for (const id of rememberedIds(s)) {
    const siteId = siteIdOf(id);
    const site = siteOf(world, siteId, cache, false);
    const kind = site ? site.kind : site === undefined ? known?.[siteId] : undefined;
    if (kind === undefined) continue;
    sites[siteId] = kind;
    any = true;
  }
  if (any) w.sites = sites;
}

/** is the land at (x, z) somewhere a thing can lie and be found: not under water, not inside what stands at a place (the land is left in `tp`) */
function canLie(world: World, x: number, z: number): boolean {
  // (the places of the stretches round it laid out first: the land takes their levelled ground, and what stands on them is asked below)
  world.sites.ensure(Math.floor(Math.max(0, world.spine.sAtX(x)) / SITE_SLOT) + 1);
  world.shape(x, z, tp);
  if (tp.wl > tp.h + 0.02) return false;
  while (near.length > 0) near.pop();
  world.sites.solidsNear(x, z, 0.3, near);
  for (const sd of near) if (!sd.floor && sd.y1 > tp.h + 0.05 && pushOut(sd, x, z, 0.1, push)) return false;
  return true;
}

/**
 * A place beside the road at arc length s, d metres right of the centre line, that is dry and free; where the
 * road is on a bridge there or runs through water, the next such place further on. Left in `st` (the road
 * point) and returned as x, z and the land's height.
 */
function besideRoad(world: World, s: number, d: number, out: { x: number; y: number; z: number; s: number; phi: number }): void {
  let at = Math.max(MIN_S, s);
  for (let i = 0; ; i++) {
    world.spine.at(at, st);
    out.x = st.x - Math.sin(st.phi) * d;
    out.z = st.z + Math.cos(st.phi) * d;
    // (the last place tried is taken as it is: the generator lays no road with a kilometre of water and bridges on end beside it)
    if ((canLie(world, out.x, out.z) && tp.bridge < 0.01) || i === DRY_TRIES - 1) break;
    at += DRY_STEP;
  }
  out.y = tp.h;
  out.s = at;
  out.phi = st.phi;
}

/**
 * A save written under another revision of the generator, made fit for the world as this build makes it (see
 * the head of the file). Rewritten in place; the world must be the save's own (its seed, its version, its
 * region count) as this build generates it.
 */
export function rehome(s: SaveV1, world: World): Rehomed {
  const done: Rehomed = { vehicles: 0, walker: 'kept', dropped: 0, roadside: 0, forgotten: 0, wrecksMoved: 0 };
  const spot = { x: 0, y: 0, z: 0, s: 0, phi: 0 };

  // ---- the vehicles: on the road at the arc length each had reached
  interface Moved {
    sv: SaveV1['vehicles'][number];
    /** where it stood in the save */
    x0: number;
    z0: number;
    /** where along the road it is stood */
    at: number;
  }
  const moved: Moved[] = [];
  for (const sv of s.vehicles) {
    if (onPlot(world, sv.x, sv.z)) continue;
    let at = sv.s;
    if (typeof at !== 'number' || !Number.isFinite(at)) {
      // (a save without it: the road point nearest to where it stood, on the road as it runs now)
      world.shape(sv.x, sv.z, tp);
      at = tp.s;
    }
    moved.push({ sv, x0: sv.x, z0: sv.z, at: Math.max(MIN_S, at) });
  }
  moved.sort((a, b) => a.at - b.at);
  const body = (m: Moved): { front: number; rear: number; halfWidth: number } => frameDef(m.sv.build.frame).body;
  // the one driven stays at its arc length; those behind it make room backwards, then everything makes room forwards
  const seat = s.seat !== undefined ? s.vehicles[s.seat] : undefined;
  const anchor = Math.max(0, moved.findIndex((m) => m.sv === seat));
  for (let i = anchor - 1; i >= 0; i--) {
    const ahead = moved[i + 1];
    moved[i].at = Math.max(MIN_S, Math.min(moved[i].at, ahead.at + body(ahead).rear - body(moved[i]).front - GAP));
  }
  for (let i = 1; i < moved.length; i++) {
    const behind = moved[i - 1];
    moved[i].at = Math.max(moved[i].at, behind.at + body(behind).front - body(moved[i]).rear + GAP);
  }
  for (const m of moved) {
    world.spine.at(m.at, st);
    m.sv.x = st.x - Math.sin(st.phi) * LANE;
    m.sv.z = st.z + Math.cos(st.phi) * LANE;
    m.sv.yaw = -st.phi;
    m.sv.s = cm(m.at);
    done.vehicles++;
  }

  // ---- the walker: beside the vehicle they sat in or were nearest to, else on the verge at their own arc length
  const p = s.player;
  const afoot = !onPlot(world, p.x, p.z);
  let by: Moved | null = seat ? (moved.find((m) => m.sv === seat) ?? null) : null;
  if (!seat && afoot) {
    let best = NEAR_VEHICLE;
    for (const m of moved) {
      const d = Math.hypot(m.x0 - p.x, m.z0 - p.z);
      if (d < best) {
        best = d;
        by = m;
      }
    }
  }
  if (by) {
    world.spine.at(by.at, st);
    const d = LANE + body(by).halfWidth + BESIDE;
    p.x = st.x - Math.sin(st.phi) * d;
    p.z = st.z + Math.cos(st.phi) * d;
    p.heading = st.phi;
    p.s = cm(by.at);
    done.walker = 'vehicle';
  } else if (!seat && afoot) {
    let at = p.s;
    if (typeof at !== 'number' || !Number.isFinite(at)) {
      world.shape(p.x, p.z, tp);
      at = tp.s;
    }
    besideRoad(world, at, VERGE_WALK, spot);
    p.x = spot.x;
    p.z = spot.z;
    p.heading = spot.phi;
    p.s = cm(spot.s);
    done.walker = 'verge';
  }

  // ---- the things lying about: down onto the land where they are, or beside the road at their arc length
  for (const l of s.loose) {
    if (l.on !== undefined || onPlot(world, l.x, l.z)) continue;
    if (canLie(world, l.x, l.z)) {
      l.y = tp.h;
      l.s = cm(tp.s);
      done.dropped++;
      continue;
    }
    const at = typeof l.s === 'number' && Number.isFinite(l.s) ? l.s : tp.s;
    // (several from one spot lie in rows along the verge, not in one heap)
    const n = done.roadside++;
    besideRoad(world, at + (n % 8) * 0.8, VERGE_THINGS + ((n >> 3) % 3) * 0.7, spot);
    l.x = spot.x;
    l.y = spot.y;
    l.z = spot.z;
    l.s = cm(spot.s);
  }

  // ---- the places and the wrecks: what is still there under its id, and still of its kind
  const kinds = worldOfSave(s)?.sites ?? {};
  const cache = new Map<string, Site | null>();
  /** the place an id belongs to, when it is the place the save knew: there, and of the kind it was */
  const same = (id: string): Site | null => {
    const siteId = siteIdOf(id);
    // (a place the save has no kind for is not looked for: nothing says it is the place it was)
    if (!Object.prototype.hasOwnProperty.call(kinds, siteId)) return null;
    const site = siteOf(world, siteId, cache, true);
    return site && kinds[siteId] === site.kind ? site : null;
  };
  const keepList = (list: string[] | undefined, has: (site: Site, id: string) => boolean): string[] => {
    const kept = (list ?? []).filter((id) => {
      const site = same(id);
      return !!site && has(site, id);
    });
    done.forgotten += (list?.length ?? 0) - kept.length;
    return kept;
  };
  const keepKeys = (rec: Record<string, unknown> | undefined, has: (site: Site, id: string) => boolean): void => {
    for (const id of Object.keys(rec ?? {})) {
      const site = same(id);
      if (site && has(site, id)) continue;
      delete rec![id];
      done.forgotten++;
    }
  };
  const pl = s.places;
  if (pl) {
    const container = (site: Site, id: string): boolean => site.containers.some((c) => c.id === id);
    pl.searched = keepList(pl.searched, container);
    if (pl.open) pl.open = keepList(pl.open, container);
    keepKeys(pl.left, container);
    keepKeys(pl.pumps, (site, id) => site.fuel.some((f) => f.id === id));
    pl.taken = keepList(pl.taken, (site, id) => site.loose.some((x) => x.id === id));
    keepKeys(pl.shops, () => true);
    keepKeys(pl.doors, () => true);
  }
  const wr = s.wrecks;
  if (wr) {
    /** the wreck an id names at its place (`site12p/w3`: the place's fourth object), if that is a wreck */
    const wreckAt = (site: Site, id: string): Site['objects'][number] | null => {
      const m = /\/w(\d+)$/.exec(id);
      const o = m ? site.objects[Number(m[1])] : undefined;
      return o && o.kind === 'wreck' ? o : null;
    };
    wr.gone = keepList(wr.gone, (site, id) => !!wreckAt(site, id));
    for (const [id, k] of Object.entries(wr.kept ?? {})) {
      const site = same(id);
      const o = site ? wreckAt(site, id) : null;
      if (!o) {
        delete wr.kept[id];
        done.forgotten++;
        continue;
      }
      // (where the world lays it now, as wrecks.ts wreckSpots has it: a vehicle's yaw runs the other way round)
      k.x = o.x;
      k.z = o.z;
      k.yaw = -o.yaw;
      done.wrecksMoved++;
    }
  }

  const w = worldOfSave(s);
  if (w) w.rev = WORLD_REV;
  return done;
}

const isMarkedTouched = (v: unknown): boolean => !!v && typeof v === 'object' && (v as { touched?: unknown }).touched === true;

/**
 * Prune untouched road sites, untouched kept wrecks, and orphaned `world.sites` metadata more than
 * `maxBehind` metres behind `playerS` so 3 save slots + rotating `.bak1`/`.bak2` backups stay well
 * under the browser's 5 MB localStorage budget. Player-modified sites and kept wrecks are preserved.
 */
export function pruneSaveBehind(
  s: SaveV1,
  playerS: number,
  siteSOf: (siteId: string) => number | null,
  maxBehind = PRUNE_BEHIND_M,
  touchedSites?: ReadonlySet<string>,
): { prunedSites: number; prunedWrecks: number } {
  const cutoff = playerS - maxBehind;
  if (!Number.isFinite(cutoff) || cutoff <= 0) return { prunedSites: 0, prunedWrecks: 0 };

  const sCache = new Map<string, number | null>();
  const siteS = (siteId: string): number | null => {
    let at = sCache.get(siteId);
    if (at === undefined) {
      at = siteSOf(siteId);
      sCache.set(siteId, at);
    }
    return at;
  };
  const isBehindSite = (siteId: string): boolean => {
    const at = siteS(siteId);
    return at !== null && Number.isFinite(at) && at < cutoff;
  };

  const touched = new Set<string>(touchedSites);
  const pl = s.places;
  if (pl) {
    for (const id of pl.taken ?? []) touched.add(siteIdOf(id));
    for (const id of Object.keys(pl.left ?? {})) touched.add(siteIdOf(id));
    for (const [id, p] of Object.entries(pl.pumps ?? {})) {
      if (isMarkedTouched(p)) touched.add(siteIdOf(id));
    }
    for (const [id, w] of Object.entries(pl.shops ?? {})) {
      if (isMarkedTouched(w) || w?.gen?.on || (w?.gen?.pulls ?? 0) > 0 || w?.cap || w?.job) touched.add(siteIdOf(id));
    }
  }

  const prunedSiteIds = new Set<string>();
  let prunedWrecks = 0;

  if (pl) {
    const pruneList = (list: string[] | undefined): string[] | undefined => {
      if (!list) return list;
      const out: string[] = [];
      for (const id of list) {
        const sid = siteIdOf(id);
        if (!touched.has(sid) && isBehindSite(sid)) {
          prunedSiteIds.add(sid);
          continue;
        }
        out.push(id);
      }
      return out;
    };
    const pruneRec = (rec: Record<string, unknown> | undefined): void => {
      if (!rec) return;
      for (const id of Object.keys(rec)) {
        const sid = siteIdOf(id);
        if (!touched.has(sid) && isBehindSite(sid)) {
          delete rec[id];
          prunedSiteIds.add(sid);
        }
      }
    };
    pl.searched = pruneList(pl.searched) ?? [];
    if (pl.open) pl.open = pruneList(pl.open);
    pruneRec(pl.doors);
    pruneRec(pl.pumps);
    pruneRec(pl.shops);
  }

  const wr = s.wrecks;
  if (wr?.kept) {
    for (const [id, w] of Object.entries(wr.kept)) {
      const flag = (w as { touched?: unknown } | null)?.touched;
      if (flag !== false) continue;
      const explicitS = (w as { s?: unknown }).s;
      const ws = typeof explicitS === 'number' && Number.isFinite(explicitS) ? explicitS : siteS(siteIdOf(id));
      if (ws !== null && Number.isFinite(ws) && ws < cutoff) {
        delete wr.kept[id];
        prunedWrecks++;
      }
    }
  }

  const world = worldOfSave(s);
  const worldSites = world?.sites;
  if (worldSites) {
    const referenced = new Set<string>();
    for (const id of rememberedIds(s)) referenced.add(siteIdOf(id));
    for (const siteId of Object.keys(worldSites)) {
      if (referenced.has(siteId)) continue;
      if (isBehindSite(siteId)) {
        delete worldSites[siteId];
        prunedSiteIds.add(siteId);
      }
    }
    if (Object.keys(worldSites).length === 0) delete world!.sites;
  }

  return { prunedSites: prunedSiteIds.size, prunedWrecks };
}

/** Ensure sites surrounding world `(x, z)` are laid out, returning the approximate road arc length `s`. */
function ensureSitesNear(world: World, x: number, z: number): number {
  world.shape(x, z, floorTp);
  const s = Number.isFinite(floorTp.s) ? Math.max(0, floorTp.s) : Math.max(0, world.spine.sAtX(x));
  world.sites.ensure(Math.floor(s / SITE_SLOT) + 1);
  return s;
}

/**
 * Drivable indoor garage/building floor elevation (m) on `site` at `(x, z)`:
 * matches procedural `:building` slabs and wide ground-level `:prefab` room/garage slabs passing `isDriveFloor`,
 * strictly excluding narrow shelves, benches, stairs, outdoor porches, and upper storeys.
 */
function drivableIndoorFloorOfSite(site: Site, x: number, z: number): number | null {
  let best = -Infinity;
  let prefabObj: Site['objects'][number] | null = null;
  for (let i = 0; i < site.objects.length; i++) {
    const o = site.objects[i];
    if (o.kind === 'building') {
      const c = Math.cos(o.yaw);
      const sn = Math.sin(o.yaw);
      const ox = x - o.x;
      const oz = z - o.z;
      const u = ox * c + oz * sn;
      const v = -ox * sn + oz * c;
      if (Math.abs(u) <= o.w / 2 && Math.abs(v) <= o.d / 2 && Number.isFinite(o.y) && o.y > best) {
        best = o.y;
      }
    } else if (o.kind === 'prefab') {
      prefabObj = o;
    }
  }
  if (prefabObj) {
    const minY = prefabObj.y - 0.5;
    const maxY = prefabObj.y + 1.15;
    for (let i = 0; i < site.solids.length; i++) {
      const sd = site.solids[i];
      if (!sd.tag.endsWith(':prefab') || !isDriveFloor(sd)) continue;
      if (sd.y1 < minY || sd.y1 > maxY || sd.y1 <= best || !overSolid(sd, x, z)) continue;
      best = sd.y1;
    }
  }
  return best > -Infinity ? best : null;
}

/**
 * Resolve the drivable indoor garage/building floor slab elevation (m) at world `(x, z)` for a `World`,
 * ensuring the surrounding road stretches are laid out first. Excludes non-drivable prefab shelves/benches/stairs.
 * Returns `null` when outdoors, on the starting plot, or coordinates are non-finite.
 */
export function indoorFloorAt(world: World, x: number, z: number): number | null {
  if (!Number.isFinite(x) || !Number.isFinite(z) || onPlot(world, x, z)) return null;
  const s = ensureSitesNear(world, x, z);
  const sites: Site[] = [];
  world.sites.between(Math.max(0, s - 120), s + 120, sites);
  let best = -Infinity;
  for (let i = 0; i < sites.length; i++) {
    const fy = drivableIndoorFloorOfSite(sites[i], x, z);
    if (fy !== null && Number.isFinite(fy) && fy > best) best = fy;
  }
  return best > -Infinity ? best : null;
}

function isWorldLike(src: unknown): src is World {
  return !!src && typeof src === 'object' && 'sites' in src && 'spine' in src && 'shape' in src;
}

/**
 * World v10 Migration #4 — B5 Legacy Sunk Indoor Garage Vehicle Lift:
 * Invokes `liftAboveFloor` on a restored vehicle resting over an indoor garage/building floor slab BEFORE
 * physics ticks so any vehicle sunk into a sloped floor is lifted vertically onto the floor top surface
 * without sideways ejection. Accepts an explicit `floorY: number`, a `FloorGround`, any `SolidSource`, or a
 * full `World` (ensuring nearby sites are laid out first). Skips vehicles carried on another vehicle's rack.
 */
export function liftRestoredVehicle(v: ModVehicle, floorOrSource: number | FloorGround | SolidSource | World): boolean {
  if (v.carriedBy) return false;
  if (typeof floorOrSource === 'number') return liftAboveFloor(v, floorOrSource);
  if (isWorldLike(floorOrSource)) {
    const px = v.sim.px;
    const pz = v.sim.pz;
    if (!Number.isFinite(px) || !Number.isFinite(pz) || onPlot(floorOrSource, px, pz)) return false;
    ensureSitesNear(floorOrSource, px, pz);
    if (liftAboveFloor(v, floorOrSource.sites)) return true;
    // Fallback for ultra-steep legacy saves sunk > INDOOR_FLOOR_STEP (1.8 m) beneath a drivable indoor slab
    const fy = indoorFloorAt(floorOrSource, px, pz);
    const bodyBottom = v.sim.py + v.sim.spec.body.bottom;
    if (fy !== null && fy > bodyBottom && fy - bodyBottom <= 3.0) {
      return liftAboveFloor(v, fy);
    }
    return false;
  }
  return liftAboveFloor(v, floorOrSource);
}

/**
 * World v10 Migration #4 batch helper: runs `liftRestoredVehicle` across every restored vehicle before physics
 * ticks, returning how many vehicles were lifted.
 */
export function liftRestoredVehicles(
  vehicles: readonly ModVehicle[],
  floorOrSource: number | FloorGround | SolidSource | World,
): number {
  let lifted = 0;
  for (let i = 0; i < vehicles.length; i++) {
    if (liftRestoredVehicle(vehicles[i], floorOrSource)) lifted++;
  }
  return lifted;
}
