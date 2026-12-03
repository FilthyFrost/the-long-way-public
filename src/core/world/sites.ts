/**
 * Places by the road (docs/DESIGN_V2.md 3.3, 8.1, 4.6): what there is to stop for.
 *
 *   station   a filling station: canopy, pumps, a kiosk, a tall sign — petrol in the old tank
 *   garage    a workshop with its gate open: tools, tyres, a car that never got mended
 *   shop      a roadside store: shelves
 *   house     somebody's house and shed: cupboards, cloth, firewood
 *   camp      a lay-by with a shelter, tables, a cold fire, crates left behind
 *   jetty     a lay-by above a lake, a jetty out over the water: fishing
 *   hide      a lay-by, and a hunter's stand at the edge of the wood beyond it: game
 *   lookout   a railing and a telescope where the land falls away
 *   roadside  not a place at all: wrecks and crates left on the verge
 *
 * Stretches are the slots the lakes and the landforms use (1250 m), each holds at most one place
 * and whatever lies about on its verges. A place with buildings stands on levelled ground beside
 * the road — the height function (terrain.ts) asks `padWeight` — so a car can turn in.
 *
 * Everything here is description: where each thing stands and how big it is, what cannot be
 * walked through, which containers there are and what seeds their contents, where petrol is left.
 * The scene draws it (game/scene/siteBuild.ts), the walker collides with it, the hands open it.
 * Pure and seeded: every player finds the same crate behind the same shed.
 */
import type { ContainerKind } from '../items/loot';
import { Rng, hash2 } from '../math/rng';
import { smoothstep } from '../math/util';
import { BIOMES, regionRow, type RegionDef } from './biomes';
import { LAND_SLOT } from './landform';
import { PREFAB_DICE, prefabCard, type PrefabCard, type PrefabThing } from './prefabs';
import { aabb2, doorZoneHelper, RoomPlanner, type WallSide } from './roomLayout';
import { COAST_FADE, type CoastRun } from './sea';
import { Solid, solidWithin, type SolidSource } from './solids';
import { BiomeBlend, SpineSample } from './spine';
import { routeOffset } from './routeProfiles';
import type { TerrainPoint, World } from './terrain';
import type { Lake, River, Stream } from './water';

/** how likely a stretch is to have a place, one, two, three or more stretches after the last (WorldOptions.placeOdds) */
const PLACE_ODDS: readonly [number, number, number] = [0.2, 0.45, 0.8];

/** metres of road per stretch (the same as a water slot and a landform) */
export const SITE_SLOT = LAND_SLOT;
/** the levelled ground starts where the shoulder ends (terrain.ts ROAD_EDGE) */
export const PAD_FROM = 4.5;
/** how far beyond each end of the levelled ground the verge takes to come back (m) */
const FADE = 12;
/** a wreck's length, width and height by its kind: a saloon, a pick-up, a van, a bus */
const WRECK_SIZE: readonly [number, number, number][] = [
  [4.2, 1.7, 1.42],
  [4.7, 1.8, 1.6],
  [4.4, 1.8, 1.95],
  [8.6, 2.4, 2.9],
];
/** fall of the levelled ground away from the road (rise per metre) */
export const PAD_FALL = 0.012;

/**
 * (world version 6) Nomad Drive's buildings in the places' dice (prefabs.ts PREFAB_DICE; docs/V3/plan/growth.md §三):
 * of the stretches the dice give a place of one of these kinds of ours, so many have one of its big places in its stead
 * (a filling station, a house, a lay-by, a hunter's stand; never a workshop nor a shop); of the second places the dice
 * made a lay-by or a stand, so many are one of its small ones; of the stretches left empty, so many have one of its
 * small ones alone. Each its own dice, so that ours are thrown as in version 5 wherever none of these comes.
 */
export const ND_SHARE: Readonly<Partial<Record<SiteKind, number>>> = { station: 0.55, house: 0.4, camp: 0.8, hide: 0.3 };
export const ND_MINOR_SECOND = 0.65;
export const ND_MINOR_EMPTY = 0.3;
/** … never two of one card nearer than so many stretches (a big one, a small one) */
const ND_MAJOR_GAP = 8;
const ND_MINOR_GAP = 4;
/** … each one's front at least this behind where its levelled ground begins (m): past the 2 m where that meets the road's edge (terrain.ts) */
const ND_FRONT = 2.2;

export const SITE_KINDS = ['station', 'garage', 'shop', 'house', 'camp', 'jetty', 'hide', 'lookout', 'lighthouse', 'works', 'roadside'] as const;
export type SiteKind = (typeof SITE_KINDS)[number];
/**
 * The sort of place a place is to what is found there (Site.sort): its kind — and, in a world of version 7, the sorts
 * that are a kind of ours to the dice and a place of their own to the plan (a motel: a home's ground and yard, a
 * traveller's leavings)
 */
export type PlaceSort = SiteKind | 'motel';

/** the pictogram on a place's board */
export const SIGN = { none: 0, fuel: 1, wrench: 2, shop: 3, house: 4, camp: 5, fish: 6, game: 7, view: 8, light: 9, works: 10 } as const;

export type ObjectKind =
  | 'building'
  | 'canopy'
  | 'pump'
  | 'lid'
  | 'signpole'
  | 'board'
  | 'icebox'
  | 'crate'
  | 'barrel'
  | 'drum'
  | 'tyres'
  | 'toolbox'
  | 'workbench'
  | 'lift'
  | 'shelf'
  | 'counter'
  | 'cupboard'
  | 'wardrobe'
  | 'desk'
  | 'cabinet'
  | 'ktable'
  | 'bed'
  | 'table'
  | 'bench'
  | 'firering'
  | 'log'
  | 'tent'
  | 'caravan'
  | 'shelter'
  | 'wreck'
  | 'fence'
  | 'mailbox'
  | 'tank'
  | 'woodpile'
  | 'line'
  | 'patch'
  | 'trolley'
  | 'jetty'
  | 'boat'
  | 'rack'
  | 'tacklebox'
  | 'icehole'
  | 'stand'
  | 'bag'
  | 'trough'
  | 'rail'
  | 'scope'
  | 'lighthouse'
  | 'wallrun'
  | 'pipes'
  | 'silo'
  // a building made whole in Blender (prefabs.ts): drawn and furnished by the system that registered its card
  | 'prefab';

export interface BuildingSpec {
  roof: 'gable' | 'mono' | 'flat';
  /** the opening in the front wall: offset along the wall from its middle, and width (m) */
  doorAt: number;
  doorW: number;
  /** a wide gate (a workshop, a shed) rather than a door */
  gate: boolean;
  /** windows in the front wall: offsets along it, and their width */
  windows: number[];
  windowW: number;
  /** windows in the end walls too */
  sideWindows: boolean;
  /** depth of the roof over the front (m): a porch on posts, or an awning without */
  porch: number;
  porchPosts: boolean;
  chimney: boolean;
  /** pictogram on the board over the door (SIGN) */
  sign: number;
}

/**
 * One thing standing at a place. It is drawn and collided with in its own frame: `yaw` is the
 * heading of its long axis u = (cos yaw, sin yaw), v = (−sin yaw, cos yaw) is across, and its
 * front is the −v side (a building's door wall).
 */
export interface SiteObject {
  kind: ObjectKind;
  x: number;
  /** the level it stands on (a building's floor, a jetty's deck) */
  y: number;
  z: number;
  yaw: number;
  /** size along u, across, and up (m) */
  w: number;
  d: number;
  h: number;
  /** variant: which wreck (+ 8 for one stripped long ago), which pictogram, which paint */
  v: number;
  /** nose-up and right-side-up lean (rad): wrecks settle into the ditch */
  pitch: number;
  roll: number;
  b: BuildingSpec | null;
  /** floor elevation (world m) when resting directly on an indoor building floor surface (e.g. garage bay car) */
  floorY?: number;
}

export interface SiteContainer {
  /** stable id: the same crate for every player and across saves */
  id: string;
  kind: ContainerKind;
  /**
   * The box that is searched: the centre of its base, its heading, half length, height and half
   * width (m). For a crate it is the crate; for a wreck, the space by its open door or behind its boot.
   */
  x: number;
  y: number;
  z: number;
  yaw: number;
  hx: number;
  h: number;
  hz: number;
  /** how high above the base the things found are laid out: inside an open crate, on a counter's top, on the ground by a car */
  shelf: number;
  /** the box is a thing standing there (a crate), not just the place to search by a car's door */
  solid: boolean;
  /** which of the site's objects it is (it moves with it when a car shoves it), −1 for a place by a bigger thing */
  obj: number;
  /** seeds what is inside (items/loot.ts rollLoot) */
  seed: number;
  /** a prefab building's box for the plan's finds alone (prefabs.ts PrefabBox): nothing of its own in it */
  plan?: boolean;
}

/** a thing lying in plain sight */
export interface SiteLoose {
  id: string;
  item: string;
  n: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

/** petrol left somewhere: a station's tank, a wreck's */
export interface SiteFuel {
  id: string;
  x: number;
  y: number;
  z: number;
  litres: number;
  /** 'tank' is siphoned at the station's rate, 'wreck' at a wreck's (5.6) */
  from: 'tank' | 'wreck';
}

export class Site {
  id = '';
  slot = 0;
  kind: SiteKind = 'roadside';
  /**
   * what sort of place it is to what is found there — the plan's finds (core/modcar/schedule.ts), the junk about it,
   * the line on its boxes' cards: its kind, but (world version 7; docs/V3/plan/finish.md §二 6) a motel is a sort of
   * its own (its card's: prefabs.ts PrefabCard.sort). In a world made before, always its kind.
   */
  sort: PlaceSort = 'roadside';
  seed = 0;
  /** the country it stands in (a biome id): what grows over it, whether snow lies on it */
  biome = 'plains';
  /** the road point it is anchored to: arc length, side (+1 right, −1 left), position, heading */
  s = 0;
  side = 1;
  x = 0;
  y = 0;
  z = 0;
  phi = 0;
  /** its own frame on the plan: e1 along the road as the place sees it, e2 away from the road; `yaw` is e1's heading */
  yaw = 0;
  e1x = 1;
  e1z = 0;
  e2x = 0;
  e2z = 1;
  /** levelled ground: half length along the road, far edge measured from the centre line, width of the bank beyond it; depth 0 = none */
  halfL = 0;
  depth = 0;
  skirt = 14;
  /** what the levelled ground is: 0 packed gravel, 1 old concrete */
  ground = 0;
  /** a prefab building's card id (prefabs.ts; its object is the one of kind 'prefab'), '' for every other place */
  prefab = '';
  /**
   * (world version 7) which of the ten waters with a lord of its own this jetty's lake — or this lighthouse's sea, off
   * its pier — is, in road order (0 the first … 9; docs/V3/plan/finish.md §二 6, §十: 十片有湖主的钓场排在 75 km 以后);
   * −1: none — any other place, any other water
   */
  lord = -1;
  /** a prefab's levelled ground: flat at this height, its floor's foot (NaN: the road's level carried sideways) */
  flat = NaN;
  objects: SiteObject[] = [];
  containers: SiteContainer[] = [];
  loose: SiteLoose[] = [];
  fuel: SiteFuel[] = [];
  solids: Solid[] = [];
  /** where the fish or the game are: centre and radius on the plan (0 = neither) */
  zoneX = 0;
  zoneZ = 0;
  zoneR = 0;
  /** everything of it lies within this distance of (x, z) */
  reach = 0;
  /** where the grass is trodden short: round the low things that stand out in the open (x, z, radius) */
  bare: number[] = [];
  /** counts up whenever something of it is moved (a car shoved a crate): whoever draws it draws it again */
  version = 0;
  /** true when this site hosts an active roadside workbench + 100% recycler (garage 100%, v9 station 50% & works 65% outdoor) */
  hasWorkshop?: boolean;
}

/** World v9 heavy vehicle clearance radius (m) for T5 elephant/camel yard expansion (§2.3). */
export const VEHICLE_CLEAR_LARGE = 6.6;
/** Road distance (m) where ND prefab yards expand to fit giant T5 vehicles (`rv`/`elephant`/`camel`). */
export const LARGE_YARD_FROM_M_V9 = 120_000;
export const LARGE_YARD_FROM_M_V10 = 68_000;

/** World v10 building milestone thresholds (m): camping cot at 16 km, carryable fridge at 33 km. */
export const COT_FROM_M_V10 = 16_000;
export const FRIDGE_FROM_M_V10 = 33_000;

/** E2 slope tightening (World v10): max elevation drop allowed within 4 m for stands/building pads (m). */
export const E2_MAX_DROP_4M = 0.6;

/**
 * Floor elevation (world m) if `(x, z)` lies within an indoor building floor surface of `site`, else `null`.
 * Uses exact footprints for procedural buildings and ground-level `:prefab` floor solids for ND prefabs
 * (avoiding outdoor yard/forecourt false positives), providing consistent elevation for `siteBuild`,
 * `places`, `floorGround`, and indoor garage vehicles (B5).
 */
export function indoorFloorY(site: Site, x: number, z: number): number | null {
  let prefabObj: SiteObject | null = null;
  for (const o of site.objects) {
    if (o.kind === 'building') {
      const c = Math.cos(o.yaw);
      const s = Math.sin(o.yaw);
      const ox = x - o.x;
      const oz = z - o.z;
      const u = ox * c + oz * s;
      const v = -ox * s + oz * c;
      if (Math.abs(u) <= o.w / 2 && Math.abs(v) <= o.d / 2) return o.y;
    } else if (o.kind === 'prefab') {
      prefabObj = o;
    }
  }
  if (prefabObj) {
    let best = -Infinity;
    const minY = prefabObj.y - 0.5;
    const maxY = prefabObj.y + 1.15;
    for (const sd of site.solids) {
      if (!sd.floor || !sd.tag.endsWith(':prefab')) continue;
      if (sd.y1 < minY || sd.y1 > maxY || sd.y1 <= best) continue;
      const dx = x - sd.x;
      const dz = z - sd.z;
      if (sd.hz === 0) {
        if (dx * dx + dz * dz <= sd.hx * sd.hx) best = sd.y1;
      } else {
        const c = Math.cos(sd.yaw);
        const s = Math.sin(sd.yaw);
        const u = dx * c + dz * s;
        const v = -dx * s + dz * c;
        if (Math.abs(u) <= sd.hx && Math.abs(v) <= sd.hz) best = sd.y1;
      }
    }
    if (best > -Infinity) return best;
  }
  return null;
}

/**
 * (world version 7; docs/V3/plan/finish.md §二 6) The ten waters with a lord of their own: the first due from this far
 * down the road (m: the fishing's chapter begins at the 75th kilometre), the next from so much further each — the
 * tenth from the 258th — and none within so many stretches of the one before: ten kilometres between two as a rule,
 * two stretches once the next is this far overdue (lakes come in districts, with long dry country between: the ones
 * the road has are taken). Over 200 worlds: all ten by the 300th kilometre in seven worlds of eight (never fewer than
 * six by then), by the 360th in every one (harness/sim/f6_world.test.ts)
 */
export const LORD_WATERS = 10;
export const LORD_FROM_M = 78_000;
export const LORD_EVERY_M = 20_000;
export const LORD_APART = 8;
export const LORD_APART_LATE = 2;
const LORD_LATE_M = 5_000;

/** World v9 (Milestone 3 §6.6) compressed Lake Lord cadence: mean ~8 lords in 0-150 km, 3rd lord (~rod_heron) mean ~91 km. */
export const LORD_FROM_M_V9 = 54_000;
export const LORD_EVERY_M_V9 = 9_000;
export const LORD_APART_V9 = 3;
export const LORD_APART_LATE_V9 = 1;
export const LORD_LATE_M_V9 = 2_000;

/** World v10 (Compact Pacing) compressed Lake Lord cadence: 3-4 Lake Lords within 0-60 km (starting at 26 km). */
export const LORD_FROM_M_V10 = 26_000;
export const LORD_EVERY_M_V10 = 5_000;
export const LORD_APART_V10 = 2;
export const LORD_APART_LATE_V10 = 1;
export const LORD_LATE_M_V10 = 1_500;

/** a place's refrigerator as it stands (m: across, deep, tall): the ice box's model, a little smaller than a filling station's */
const FRIDGE: readonly [number, number, number] = [0.75, 0.65, 1.65];
/** a prefab building's own refrigerator, the thing its card names (core/v3/nd/items.ts ND_FRIDGE) */
const FRIDGE_ITEM = 'nd_fridge';
/** how the ice box's model is turned against a prefab card's thing at the same spot (rad): +PI/2 maps Loose (+X front) to SiteObject (-v front) */
const FRIDGE_TURN = Math.PI / 2;
/** how high above its base an ice box's things lie (the scene has its shelf: siteArt.ts) */
const ICEBOX_SHELF = 0.6;
/** a camp's cool box (m): the tackle box's model, a size up */
const COOLBOX: readonly [number, number, number] = [0.62, 0.4, 0.4];

/**
 * How high above its base the things found in a container are laid out: on the bottom of an open
 * crate, on the top of what has a lid or a top, on a board of a set of shelves (the scene draws the
 * boards at the same heights: `shelfBoards`).
 */
export function shelfOf(o: SiteObject): number {
  switch (o.kind) {
    case 'crate':
      return 0.09;
    case 'shelf': {
      const boards = shelfBoards(o.h);
      let best = boards[0];
      for (const y of boards) if (Math.abs(y - 1.05) < Math.abs(best - 1.05)) best = y;
      return best + 0.01;
    }
    case 'cupboard':
    case 'wardrobe':
    case 'desk':
    case 'cabinet':
      return o.h * 0.5 + 0.01;
    default:
      return o.h + 0.01;
  }
}

/** the heights of the boards of a set of shelves h metres tall (above its base) */
export function shelfBoards(h: number): number[] {
  const n = Math.max(3, Math.round(h / 0.45));
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(0.12 + (i * (h - 0.16)) / (n - 1));
  return out;
}

/** odds of each kind of place by biome: station, garage, shop, house, camp, hide, lookout */
const ODDS: Record<string, readonly number[]> = {
  plains: [0.15, 0.14, 0.13, 0.24, 0.14, 0.14, 0.06],
  desert: [0.22, 0.19, 0.11, 0.13, 0.22, 0, 0.13],
  alpine: [0.12, 0.09, 0.08, 0.28, 0.14, 0.19, 0.1],
  // (cabins and hunters' stands in the forest; shops and houses by the lakes — their jetties come with the lakes)
  forest: [0.1, 0.08, 0.06, 0.3, 0.16, 0.24, 0.06],
  lakes: [0.12, 0.08, 0.14, 0.26, 0.2, 0.1, 0.1],
  maple: [0.12, 0.1, 0.1, 0.28, 0.14, 0.16, 0.1],
};
const PICKS: readonly SiteKind[] = ['station', 'garage', 'shop', 'house', 'camp', 'hide', 'lookout'];
/** (world version 7) regular site pool with procedural `works` folded in so it never starves across seeds */
const PICKS_V7: readonly SiteKind[] = ['station', 'garage', 'shop', 'house', 'camp', 'hide', 'lookout', 'works'];

/** the odds of each kind of place in a region, in the order of PICKS: the row under its id, else its kin's */
export function placeOddsOf(region: RegionDef): readonly number[] {
  return regionRow(ODDS, region);
}

/** half length and depth of the levelled ground each kind asks for, and the smaller one it will settle for */
const PADS: Record<SiteKind, readonly [number, number, number, number]> = {
  station: [24, 30, 18, 24],
  garage: [20, 30, 16, 24],
  shop: [18, 28, 15, 22],
  house: [18, 30, 15, 24],
  camp: [16, 20, 13, 14],
  jetty: [12, 20, 10, 9],
  hide: [12, 13, 10, 10],
  lookout: [14, 16, 11, 12],
  lighthouse: [15, 19, 12, 13],
  works: [20, 28, 17, 23],
  roadside: [0, 0, 0, 0],
};

interface Fit {
  s: number;
  side: number;
  cost: number;
}

const st = new SpineSample();
const bl = new BiomeBlend();

export class SitePlan implements SolidSource {
  /** list[k] = what slot k holds: the place (if any) first, then the verge's odds and ends; filled in order */
  private readonly list: Site[][] = [];
  private readonly places: (Site | null)[] = [];
  /** a second place in a slot that has one (WorldOptions.secondPlace: ModCar's), well away from the first */
  private readonly seconds: (Site | null)[] = [];
  private readonly byId = new Map<string, Site>();
  private readonly seed: number;
  private growing = false;
  /** slots since the last place, since the last filling station, since the last roadside garage (v7-8), and since any workshop (v9) */
  private sincePlace = 1;
  private sinceStation = 3;
  private sinceGarage = 3;
  private sinceWorkshop = 2;
  private lastKind: SiteKind = 'roadside';
  private readonly br: { river: River | null; mask: number } = { river: null, mask: 0 };
  private stations = 0;
  /** (world version 7) how many of the ten waters with a lord have been laid, and the stretch the last was laid in */
  private lords = 0;
  private lordAt = -1e9;
  /** the next of WorldOptions.prefabs to lay (prefabs.ts) */
  private prefabNext = 0;
  private readonly things: PrefabThing[] = [];
  /** (world version 6) Nomad Drive's buildings in the dice: the stretch each card was last laid at */
  private readonly nd: boolean;
  /**
   * (world version 7, docs/V3/plan/finish.md §二 6) the places keep food cold: a house has a refrigerator, a filling
   * station's and a shop's ice box is one too, a camp has a cool box — and a prefab building's own refrigerator stands
   * fixed where its card has it (a box of the place's, not a thing to carry off)
   */
  private readonly cold: boolean;
  /** (world version 9) Milestone 3 outdoor workshop density, compressed Lake Lords, large-vehicle yards & 6-chapter gating */
  private readonly v9: boolean;
  /** (world version 10) Compact pacing: 68 km large yards, 26 km Lake Lords, 16/33 km cot/fridge, 0.55/km wrecks, 0-20 km >=11 variety, E2 slope, B5 flat garage */
  private readonly v10: boolean;
  private readonly ndAt = new Map<string, number>();
  /** (world version 7) retry queue for oversized major ND prefabs that failed fit(), plus per-card spawn counts for bag-weighted fairness */
  private readonly pendingMajor: string[] = [];
  private readonly ndCount = new Map<string, number>();
  /** (world version 10) per-building-type & per-procedural-kind spawn counters and run-length guards for early 0-20 km variety */
  private readonly seenTypes = new Map<string, number>();
  private readonly seenKinds = new Map<SiteKind, number>();
  private lastType = '';
  private lastTypeRun = 0;
  private prevKind: SiteKind = 'roadside';
  private lastKindRun = 0;

  /**
   * @param tp a point of the caller's to write into (the plan asks the land about itself while
   *           the land is asking the plan: it must not borrow the land's own scratch)
   */
  constructor(
    private readonly world: World,
    private readonly tp: TerrainPoint,
    seed: number,
  ) {
    this.seed = hash2(seed | 0, 0x517e, 77);
    this.nd = world.rules.version >= 6;
    this.cold = world.rules.version >= 7;
    this.v9 = world.rules.version >= 9;
    this.v10 = world.rules.version >= 10;
    // (a world of version 6 lays Nomad Drive's buildings: made without their cards it would be another world)
    if (this.nd) for (const d of PREFAB_DICE) if (!prefabCard(d.id)) throw new Error(`a world of version 6 lays the prefab '${d.id}', and its card is not registered (import core/v3/nd/cards first)`);
  }

  // ------------------------------------------------------------------------------------------ asking

  /** has slot k been laid out? */
  ready(k: number): boolean {
    return k < this.list.length;
  }

  /**
   * Lay out every slot up to k. While a slot is being laid out the plan is asking the land for
   * heights, and those questions must not start another layout: then this does nothing.
   */
  ensure(k: number): void {
    if (this.growing || k < this.list.length) return;
    this.growing = true;
    try {
      while (this.list.length <= k) this.grow();
    } finally {
      this.growing = false;
    }
  }

  /** everything in slot k: the place first (if there is one), then the verge */
  sitesOf(k: number): readonly Site[] {
    if (k < 0) return [];
    this.ensure(k);
    return this.list[k] ?? [];
  }

  /** the place of slot k (null: only the verge) */
  placeOf(k: number): Site | null {
    if (k < 0) return null;
    this.ensure(k);
    return this.places[k] ?? null;
  }

  /** places and verges anchored within [sMin, sMax] */
  between(sMin: number, sMax: number, out: Site[]): Site[] {
    const k0 = Math.max(0, Math.floor(sMin / SITE_SLOT));
    const k1 = Math.floor(sMax / SITE_SLOT);
    for (let k = k0; k <= k1; k++) for (const s of this.sitesOf(k)) out.push(s);
    return out;
  }

  /**
   * How fully (s, d) lies on a place's levelled ground: 0…1. Never lays anything out: a slot not
   * yet asked for has no ground to level (the land asks `ensure` first).
   * @param d metres to the right of the centre line (negative: left)
   */
  padWeight(s: number, d: number): number {
    const k = Math.floor(s / SITE_SLOT);
    if (k < 0 || k >= this.places.length) return 0;
    const a = this.padOf(this.places[k], s, d);
    if (a > 0) return a;
    return this.padOf(this.seconds[k] ?? null, s, d);
  }

  /** padWeight of one place's levelled ground */
  private padOf(p: Site | null, s: number, d: number): number {
    if (!p || p.depth <= 0) return 0;
    const dd = d * p.side;
    if (dd <= 0 || dd >= p.depth + p.skirt) return 0;
    const as = s < p.s ? p.s - s : s - p.s;
    if (as >= p.halfL + FADE) return 0;
    const along = as <= p.halfL ? 1 : 1 - smoothstep(p.halfL, p.halfL + FADE, as);
    const across = dd <= p.depth ? 1 : 1 - smoothstep(p.depth, p.depth + p.skirt, dd);
    this.padGround = p.ground;
    this.padFlat = p.flat;
    return along * across;
  }

  /** what the levelled ground of the last `padWeight` hit is: 0 gravel, 1 concrete */
  padGround = 0;
  /** and how high it is if it is flat (a prefab's: Site.flat), NaN if it is not */
  padFlat = NaN;

  /**
   * Is the grass trodden short at (x, z)? Round crates on the verge, a trough in a clearing, the
   * foot of a hunter's stand. Like `padWeight` it never lays anything out.
   */
  bareAt(x: number, z: number): boolean {
    const k = Math.floor(this.world.spine.sAtX(x) / SITE_SLOT);
    if (k < 0 || k >= this.list.length) return false;
    for (const site of this.list[k]) {
      const b = site.bare;
      for (let i = 0; i < b.length; i += 3) {
        const dx = x - b[i];
        const dz = z - b[i + 1];
        if (dx * dx + dz * dz < b[i + 2] * b[i + 2]) return true;
      }
    }
    return false;
  }

  /**
   * What stands over a point (world m; `y` about the height of one's head), as shelter from the weather
   * (docs/V3/nodes/M1-interact.md): a building one is inside of, between its walls and under its eaves, or a
   * canopy one stands under; null: the open sky.
   */
  coverAt(x: number, y: number, z: number): SiteObject | null {
    const s = this.world.spine.sAtX(x);
    const k0 = Math.max(0, Math.floor((s - 400) / SITE_SLOT));
    const k1 = Math.floor((s + 400) / SITE_SLOT);
    for (let k = k0; k <= k1; k++) {
      for (const site of this.sitesOf(k)) {
        const dx = x - site.x;
        const dz = z - site.z;
        if (dx * dx + dz * dz > site.reach * site.reach) continue;
        for (const o of site.objects) {
          if (o.kind !== 'building' && o.kind !== 'canopy' && o.kind !== 'prefab') continue;
          const c = Math.cos(o.yaw);
          const sn = Math.sin(o.yaw);
          const ox = x - o.x;
          const oz = z - o.z;
          // (in its own frame: u along its long side, v across; inside the walls, not in them)
          const u = ox * c + oz * sn;
          const v = -ox * sn + oz * c;
          if (Math.abs(u) > o.w / 2 - 0.08 || Math.abs(v) > o.d / 2 - 0.08) continue;
          if (y < o.y - 0.4 || y > o.y + o.h) continue;
          return o;
        }
      }
    }
    return null;
  }

  solidsNear(x: number, z: number, r: number, out: Solid[]): void {
    const s = this.world.spine.sAtX(x);
    const k0 = Math.max(0, Math.floor((s - 400) / SITE_SLOT));
    const k1 = Math.floor((s + 400) / SITE_SLOT);
    for (let k = k0; k <= k1; k++) {
      for (const site of this.sitesOf(k)) {
        const dx = x - site.x;
        const dz = z - site.z;
        const reach = site.reach + r;
        if (dx * dx + dz * dz > reach * reach) continue;
        for (const sd of site.solids) if (solidWithin(sd, x, z, r)) out.push(sd);
      }
    }
  }

  // ------------------------------------------------------------------------------------------ laying out

  /** the region the road runs through at arc length s (the nearer of two across a border) */
  private region(s: number): RegionDef {
    this.world.spine.biomeAt(s, bl);
    return BIOMES[bl.t < 0.5 ? bl.a : bl.b];
  }

  private biomeId(s: number): string {
    return this.region(s).id;
  }

  private groundAt(x: number, z: number): number {
    this.world.shape(x, z, this.tp);
    return this.tp.h;
  }

  private grow(): void {
    const k = this.list.length;
    const here: Site[] = [];
    // (pushed before it is built: the land, asked about this slot meanwhile, finds nothing levelled yet)
    this.list.push(here);
    this.places.push(null);
    this.seconds.push(null);
    const r = new Rng(hash2(k, 0x51e0, this.seed));
    // (a test lot of prefab buildings, when the world is asked for one: the next card in the list takes the first
    // stretch it fits in, as the stretch's place — prefabs.ts; without it nothing here is asked or thrown)
    const prefab = this.world.prefabs && k >= 1 && !this.world.spine.pinned(k) ? this.makePrefab(k) : null;
    // (world version 5: no place by a switchback stack's legs)
    const recordV10 = (s: Site | null): void => {
      if (!this.v10 || !s || s.kind === 'roadside') return;
      const key = s.prefab ? `nd:${s.prefab}` : s.kind;
      this.seenTypes.set(key, (this.seenTypes.get(key) ?? 0) + 1);
      if (!s.prefab) this.seenKinds.set(s.kind, (this.seenKinds.get(s.kind) ?? 0) + 1);
      this.lastTypeRun = key === this.lastType ? this.lastTypeRun + 1 : 1;
      this.lastType = key;
      this.lastKindRun = s.kind === this.prevKind ? this.lastKindRun + 1 : 1;
      this.prevKind = s.kind;
    };
    const place = prefab ?? (k >= 1 && !this.world.spine.pinned(k) ? this.makePlace(k, r) : null);
    if (place) {
      here.push(place);
      this.lastKind = place.kind;
      this.sincePlace = 0;
      this.sinceStation = place.kind === 'station' ? 0 : this.sinceStation + 1;
      this.sinceGarage = place.kind === 'garage' ? 0 : this.sinceGarage + 1;
      if (place.kind === 'station') this.stations++;
      recordV10(place);
    } else {
      this.sincePlace++;
      this.sinceStation++;
      this.sinceGarage++;
    }
    // Now and then, where the dice left a stretch empty, an old waterworks stands by the road. It is
    // outside the count: the rhythm of the other places (and every place there was before it existed)
    // stays what it was. (World version 6: else, now and then, one of Nomad Drive's small places — outside the count too.)
    const extra = place || this.world.spine.pinned(k) ? null : (this.makeWorks(k) ?? (this.nd ? this.diceMinor(k, null) : null));
    if (extra) {
      here.push(extra);
      recordV10(extra);
    }
    // (ModCar: a second place in a stretch that has one, well away from it — dice of their own, so that the
    // first place and the verges are what they would be without it)
    const second = place && !prefab && this.world.secondPlace > 0 ? this.makeSecond(k, place, new Rng(hash2(k, 0x51e2, this.seed))) : null;
    if (second) {
      here.push(second);
      if (this.cold && second.kind === 'garage') this.sinceGarage = 0;
      recordV10(second);
    }
    if (this.v9) {
      const hasWs = !!(place?.hasWorkshop || extra?.hasWorkshop || second?.hasWorkshop);
      this.sinceWorkshop = hasWs ? 0 : this.sinceWorkshop + 1;
    }
    for (const v of this.makeVerge(k, place ?? extra, new Rng(hash2(k, 0x51e1, this.seed)), second)) here.push(v);
    for (const site of here) this.byId.set(site.id, site);
  }

  /**
   * The next prefab building of WorldOptions.prefabs (prefabs.ts) in slot k, as its place: levelled ground as wide as
   * its footprint and its margins, its front `setback` behind where the levelled ground begins, facing the road; its
   * floor level on its plinth; its solids and its things from its card. Null when there is no room for it here: the
   * card waits for the next stretch.
   */
  private makePrefab(k: number): Site | null {
    const ids = this.world.prefabs!;
    if (this.prefabNext >= ids.length) return null;
    const card: PrefabCard | null = prefabCard(ids[this.prefabNext]);
    if (!card) {
      this.prefabNext++;
      return null;
    }
    const r = new Rng(hash2(k, 0x9f2b, this.seed));
    const L = card.w / 2 + card.margin;
    const front = PAD_FROM + card.setback;
    const W = front + card.d + card.margin;
    const skirt = 14;
    const fit = this.fit(k, L, W, skirt, null, 0, r.next() < 0.5 ? 1 : -1, 7.5, r);
    if (!fit) return null;
    this.prefabNext++;
    const site = this.open(k, card.siteKind, fit, L, W, skirt, r, 'n');
    // (from here on the land of this slot is levelled: heights asked now are the heights things stand on)
    this.places[k] = site;
    this.layCard(site, card, 0, front, r, false);
    return site;
  }

  /**
   * A card's building on a site opened for it: at `a` along its levelled ground, its front `front` from the centre line
   * (where the levelled ground begins and its setback), facing the road, its floor level on its plinth; its solids and its
   * things from its card; laid by the dice (`dice`), its boxes for the plan's finds — its things not at their spots.
   */
  private layCard(site: Site, card: PrefabCard, a: number, front: number, r: Rng, dice: boolean): void {
    site.prefab = card.id;
    site.ground = card.ground ?? 0;
    // (version 7: a card that is a sort of place of its own — the motel — is that to what is found there)
    if (this.cold && card.sort) site.sort = card.sort;
    const o = this.put(site, 'prefab', a, front + card.d / 2, 0, card.w, card.d, card.h);
    // the floor is level on its plinth over its levelled ground, and that ground flat at the height it has at the
    // middle of the building's front: a stair's first tread, a container's floor, a door's sill as high over it at
    // every corner, not the road's grade and fall carried under it (where the road climbs past, the ground meets the
    // road's edge over its first 2 m: terrain.ts)
    const c = Math.cos(o.yaw);
    const s = Math.sin(o.yaw);
    const flat = this.groundAt(o.x + s * (card.d / 2), o.z - c * (card.d / 2));
    o.y = flat + card.plinth;
    site.flat = flat;
    // its things where its card puts them (in the building's frame, heights from its floor)
    // (Pillar 3: nd_fridge stays a real carryable loose item instead of being swapped to a fixed icebox)
    void FRIDGE_ITEM;
    void FRIDGE_TURN;
    const boxes = dice ? (card.boxes ?? []) : [];
    const th = this.things;
    th.length = 0;
    type FurnishWithVersion = (seed: number, s: number, out: PrefabThing[], skip?: ReadonlySet<string>, worldVersion?: number) => void;
    (card.furnish as FurnishWithVersion | undefined)?.(site.seed, this.cold ? site.s : Infinity, th, boxes.length ? new Set(boxes.map((b) => b.spot)) : undefined, this.world.rules.version);
    for (let i = 0; i < th.length; i++) {
      const t = th[i];
      // World v8 (frozen): nd_fridge >= 121.5 km, nd_cot >= 30 km; v9: 60/35 km; v10: 33/16 km
      if (this.v10) {
        if (t.item === 'nd_fridge' && site.s < FRIDGE_FROM_M_V10) continue;
        if (t.item === 'nd_cot' && site.s < COT_FROM_M_V10) continue;
      } else if (this.v9) {
        if (t.item === 'nd_fridge' && site.s < 60_000) continue;
        if (t.item === 'nd_cot' && site.s < 35_000) continue;
      } else if (this.world.rules.version >= 8) {
        if (t.item === 'nd_fridge' && site.s < 121_500) continue;
        if (t.item === 'nd_cot' && site.s < 30_000) continue;
      }
      site.loose.push({ id: `${site.id}/n${i}`, item: t.item, n: t.n ?? 1, x: o.x + c * t.u - s * t.v, y: o.y + t.y, z: o.z + s * t.u + c * t.v, yaw: o.yaw + t.yaw });
    }
    // (laid by the dice: its boxes the plan's finds go in — loot.ts planBoxes — nothing of their own in them)
    for (const b of boxes) {
      const i = site.containers.length;
      site.containers.push({ id: `${site.id}/c${i}`, kind: b.kind, x: o.x + c * b.u - s * b.v, y: o.y + b.y0, z: o.z + s * b.u + c * b.v, yaw: o.yaw + b.turn, hx: b.hx, h: b.h, hz: b.hz, shelf: b.shelf, solid: b.solid, obj: -1, seed: hash2(site.seed, i, 0xc0a7), plan: true });
    }
    // the wrecks its card lays: the road's own, settled on its ground, what is under their dash and in their boot
    for (const wk of card.wrecks ?? []) {
      const [w, d, h] = WRECK_SIZE[wk.type & 3];
      this.wreck(site, this.putIn(site, o, 'wreck', wk.u, wk.v, wk.yaw, w, d, h, (wk.type & 3) + (wk.stripped ? 8 : 0)), r);
    }
    // World v9 (§6.5): station (50%) & works (65%) ND prefabs place an outdoor workshop/recycler anchor in their yard
    if (this.v9) {
      if (site.kind === 'garage') site.hasWorkshop = true;
      else if (this.shouldHaveOutdoorWorkshop(site) && this.placeOutdoorWorkshopAnchor(site, card, o)) site.hasWorkshop = true;
    }
    this.finish(site);
  }

  /**
   * (world version 6) One of Nomad Drive's big places in slot k (prefabs.ts PREFAB_DICE), its own dice, in place of the
   * place of ours the dice chose (`kind`) — in a share of the stretches (ND_SHARE): one of the cards for that kind, not
   * the same card as one within ND_MAJOR_GAP stretches nor the sort of place just passed. Null: none here (no room for
   * the ones tried, or the dice say ours): the stretch's place is ours.
   */
  private diceMajor(k: number, kind: SiteKind, force = false): Site | null {
    const r = new Rng(hash2(k, 0x9d06, this.seed));
    const earlyV10 = this.v10 && k <= 16;
    const majorGap = earlyV10 ? 3 : this.cold ? 5 : ND_MAJOR_GAP;
    if (this.cold && k >= 2 && this.pendingMajor.length) {
      for (let pi = 0; pi < this.pendingMajor.length; pi++) {
        const pid = this.pendingMajor[pi];
        const entry = PREFAB_DICE.find((d) => d.id === pid);
        if (!entry || entry.for !== kind) continue;
        if (k - (this.ndAt.get(pid) ?? -1e9) < majorGap || (!force && prefabCard(pid)!.siteKind === this.lastKind)) continue;
        const site = this.layDice(k, prefabCard(pid)!, r, null);
        if (site) {
          this.pendingMajor.splice(pi, 1);
          this.ndAt.set(pid, k);
          this.ndCount.set(pid, (this.ndCount.get(pid) ?? 0) + 1);
          return site;
        }
      }
    }
    let share = this.cold && kind === 'house' ? 0.55 : (ND_SHARE[kind] ?? 0);
    if (this.v10 && (share > 0 || force)) {
      const hasUnseenNd = PREFAB_DICE.some((d) => d.for === kind && (this.ndCount.get(d.id) ?? 0) === 0);
      const seenProc = (this.seenKinds.get(kind) ?? 0) > 0;
      if (force) share = hasUnseenNd ? 1.0 : 0;
      else if (earlyV10 && !seenProc) share = 0.25;
      else if (seenProc && hasUnseenNd) share = 0.92;
    }
    if (k < 2 || r.next() >= share) return null;
    const list = PREFAB_DICE.filter((d) => d.for === kind && k - (this.ndAt.get(d.id) ?? -1e9) >= majorGap && (force || prefabCard(d.id)!.siteKind !== this.lastKind));
    return this.diceTry(k, list, r, null);
  }

  /**
   * (world version 6) One of Nomad Drive's small places in slot k: as its second place where the dice made it a lay-by or
   * a hunter's stand (`kind`; at least 300 m off the slot's own, `first`), in a share of them (ND_MINOR_SECOND); or alone
   * in a slot the dice left empty (ND_MINOR_EMPTY; never a quiet one, nor between canyon walls) — not the same card as one
   * within ND_MINOR_GAP stretches. Null: none here.
   */
  private diceMinor(k: number, first: Site | null, kind: SiteKind | null = null, force = false): Site | null {
    const earlyV10 = this.v10 && k <= 16;
    const needVariety = earlyV10 && this.seenTypes.size < 14;
    if (!force && first && kind !== 'camp' && kind !== 'hide' && !(needVariety && kind !== null && (this.seenKinds.get(kind) ?? 0) > 0)) return null;
    const r = new Rng(hash2(k, first ? 0x9d07 : 0x9d08, this.seed));
    const secondOdds = force || (earlyV10 && this.seenTypes.size < 12) ? 1.0 : needVariety ? 0.9 : earlyV10 ? 0.75 : ND_MINOR_SECOND;
    const emptyOdds = force || (earlyV10 && this.seenTypes.size < 12) ? 1.0 : needVariety ? 0.92 : earlyV10 ? 0.65 : ND_MINOR_EMPTY;
    const minorGap = earlyV10 ? 2 : ND_MINOR_GAP;
    if (k < 1 || r.next() >= (first ? secondOdds : emptyOdds)) return null;
    if (!first && ((this.world.quiet(k) && !needVariety && !force) || this.world.land.kindOf(k) === 'canyon')) return null;
    const list = PREFAB_DICE.filter((d) => {
      if (d.for !== 'small') return false;
      if (k - (this.ndAt.get(d.id) ?? -1e9) < minorGap) return false;
      if (this.v10) {
        const sk = prefabCard(d.id)!.siteKind;
        if (sk === this.prevKind && this.lastKindRun >= 2) return false;
        if (first && sk === first.kind && first.kind === this.prevKind) return false;
      }
      return true;
    });
    return this.diceTry(k, list, r, first);
  }

  /** a card of the list picked by its weight (v7: bag-weighted fairness + pendingMajor retry queue), laid in slot k if it fits (else another, five tries in all) */
  private diceTry(k: number, list: (typeof PREFAB_DICE)[number][], r: Rng, avoid: Site | null): Site | null {
    const left = list.slice();
    for (let tries = 0; tries < 5 && left.length; tries++) {
      const weights = this.v10
        ? left.map((d) => {
            const cnt = this.ndCount.get(d.id) ?? 0;
            return cnt === 0 ? d.weight * 8 : d.weight / (1 + cnt * 3);
          })
        : this.cold
          ? left.map((d) => d.weight / (1 + (this.ndCount.get(d.id) ?? 0) * 1.5))
          : left.map((d) => d.weight);
      const i = r.weighted(weights);
      const id = left[i].id;
      const site = this.layDice(k, prefabCard(id)!, r, avoid);
      if (site) {
        this.ndAt.set(id, k);
        if (this.cold) {
          this.ndCount.set(id, (this.ndCount.get(id) ?? 0) + 1);
          const qi = this.pendingMajor.indexOf(id);
          if (qi >= 0) this.pendingMajor.splice(qi, 1);
        }
        return site;
      }
      if (this.cold && !avoid && tries === 0 && !this.pendingMajor.includes(id) && this.pendingMajor.length < 4) {
        this.pendingMajor.push(id);
      }
      left.splice(i, 1);
    }
    return null;
  }

  /**
   * (world version 6) A card's building laid by the dice in slot k as a test lot's is (makePrefab), with its yard (the
   * card's: levelled ground at one end, room for a vehicle beside it) and its boxes for the plan's finds, its front at
   * least ND_FRONT behind where the levelled ground begins (clear of where it meets the road's edge: flat under all of
   * it); the slot's second place when it is to keep away from `avoid`. Null: no room for it here.
   */
  private layDice(k: number, card: PrefabCard, r: Rng, avoid: Site | null): Site | null {
    let yard = card.yard ?? 0;
    // World v9 (§2.3): expand ND prefab yard width from 120 km+; World v10: compressed to 68 km+ so rv/elephant/camel fit cleanly
    const largeYardFrom = this.v10 ? LARGE_YARD_FROM_M_V10 : LARGE_YARD_FROM_M_V9;
    if (this.v9 && !avoid && k * SITE_SLOT >= largeYardFrom && yard > 0) {
      yard = Math.max(yard + 4, Math.ceil(VEHICLE_CLEAR_LARGE * 2 + 2));
    }
    const front = PAD_FROM + Math.max(card.setback, ND_FRONT);
    const L = card.w / 2 + card.margin + yard / 2;
    const baseW = front + card.d + card.margin;
    const W = this.v9 && !avoid && k * SITE_SLOT >= largeYardFrom && yard > 0 ? Math.max(baseW, PAD_FROM + 16) : baseW;
    const skirt = 14;
    const fit = this.fit(k, L, W, skirt, null, 0, r.next() < 0.5 ? 1 : -1, this.v10 ? 9.0 : 7.5, r, null, avoid);
    if (!fit) return null;
    const site = this.open(k, card.siteKind, fit, L, W, skirt, r, avoid ? 'q' : 'p');
    // (from here on the land of this slot is levelled: heights asked now are the heights things stand on)
    if (avoid) this.seconds[k] = site;
    else this.places[k] = site;
    // (the yard at one end or the other, the building at the other)
    this.layCard(site, card, (r.next() < 0.5 ? 1 : -1) * (yard / 2), front, r, true);
    return site;
  }

  /** one empty stretch in eight, away from the very start, the canyons, the bridges and the coast */
  private makeWorks(k: number): Site | null {
    if (k < 6 || (hash2(k, 0x3a7e5, this.seed) & 0xff) >= 26) return null;
    // (never two within a few stretches of each other)
    for (let q = k - 5; q < k; q++) if (q >= 0 && this.places[q]?.kind === 'works') return null;
    const world = this.world;
    if (world.land.kindOf(k) === 'canyon' || world.sea.coastOf(k) || world.water.feature(k)?.kind === 'river' || world.quiet(k)) return null;
    return this.tryPlace(k, 'works', null, new Rng(hash2(k, 0x51e2, this.seed)));
  }

  /** the dice for slot k, then somewhere to put what they chose */
  private makePlace(k: number, r: Rng): Site | null {
    const world = this.world;
    const land = world.land.kindOf(k);
    const water = world.water.feature(k);
    const odds = placeOddsOf(this.region((k + 0.5) * SITE_SLOT));
    let kind: SiteKind | null = null;
    const lake = water && water.kind === 'lake' ? water : null;
    const stream = this.v10 && water && water.kind === 'stream' && water.frozen <= 0.5 ? water : null;
    const river = this.v10 && water && water.kind === 'river' && water.frozen <= 0.5 && !water.wall ? water : null;
    // a filling station is never more than a tank away: one in the first few stretches, then every 22 km at the latest
    const needStation = this.sinceStation >= (world.rules.version >= 2 ? 16 : 18) || (this.stations === 0 && k >= 5);
    // (world version 7-8, Pillar 1) roadside workshop pity: at least one garage every 14 stretches;
    // (world version 9, §6.5) unified workshop pity across garage (100%) / station (50%) / works (65%): ceiling 6 stretches (~7.5 km -> guaranteed 8-12 km)
    const needGarage = !this.v9 && this.cold && this.sinceGarage >= 14;
    const needWorkshop = this.v9 && this.sinceWorkshop >= 6;
    // every stretch of coast road has its lighthouse, about the middle of it
    const light = this.lightRun(k);
    // (world version 7+: open-water lake due for a Lake Lord; v9 breaks quiet stretches; v10 widens lake gap, includes open streams,
    // and falls back to open non-viaduct rivers on water-drought seeds when <3 lords by 35 km+)
    const lordLake = lake !== null && lake.frozen <= 0.5 && this.shoreGap(lake) < (this.v10 ? 130 : 60) && this.lordDue(k);
    const lordStream = stream !== null && this.lordDue(k);
    const overdueLord = this.v10 && k * SITE_SLOT - (LORD_FROM_M_V10 + this.lords * LORD_EVERY_M_V10) >= 3_500;
    const lordRiver = river !== null && this.lords < 4 && ((k >= 23 && this.lords < 3) || overdueLord) && this.lordDue(k);
    const lordWater = lordLake || lordStream || lordRiver;
    const earlyVarietyBoost = this.v10 && k <= 16 && (this.seenTypes.size < 12 || (this.seenTypes.size < 13 && this.sincePlace >= 1));
    // a quiet stretch is left alone (quiet.ts) — unless the tank, workshop pity, lighthouse, v9+ due Lake Lord, or v10 early variety needs it
    if (!needStation && !needGarage && !needWorkshop && !light && !(this.v9 && lordWater) && !earlyVarietyBoost && world.quiet(k)) return null;
    // between canyon walls there is no room for more than a lay-by (or a compact v10 Lake Lord stream jetty), where the walls stand back
    if (land === 'canyon') {
      if (this.v10 && lordStream) {
        const canyonJetty = this.tryPlace(k, 'jetty', stream, r);
        if (canyonJetty && canyonJetty.objects.some((o) => o.kind === 'jetty')) {
          canyonJetty.lord = this.lords++;
          this.lordAt = k;
          return canyonJetty;
        }
      }
      if (this.v10 && !needWorkshop && this.prevKind === 'camp' && this.lastKindRun >= 2) return null;
      if (!needWorkshop && r.next() >= (this.sincePlace === 0 ? 0.2 : this.sincePlace === 1 ? 0.45 : 0.8)) return null;
      const canyonCamp = this.tryPlace(k, 'camp', null, r);
      if (canyonCamp && this.v9 && this.sinceWorkshop >= 7 && this.placeOutdoorWorkshopAnchor(canyonCamp)) {
        canyonCamp.hasWorkshop = true;
        canyonCamp.solids.length = 0;
        canyonCamp.bare.length = 0;
        this.finish(canyonCamp);
      }
      return canyonCamp;
    }
    // (world version 5: a road with a view has its lookout where the view is: docs/V3/nodes/R3-structures.md)
    const region = this.region((k + 0.5) * SITE_SLOT);
    const off = region.lookouts ? routeOffset(region.id, k) : undefined;
    const view = off !== undefined && region.lookouts!.includes(off) && (land === 'shelf' || land === 'rim' || land === 'ridge' || land === 'hillside' || land === 'open');
    // (the view first: the tank's filling station can wait a stretch, it would not fit on such a road anyway)
    // (world version 7: and so can it for the jetty of a lake a water with a lord is due at — lakes are fewer than
    // stretches; open water: a frozen lake has a hut over a hole in its ice and no jetty, its fish are not a lord's)
    if (view && !(this.v10 && (lordWater || (light && this.lordDue(k)) || (k <= 16 && this.seenTypes.size < 13 && (this.seenKinds.get('lookout') ?? 0) >= 1)))) kind = 'lookout';
    else if (needStation && !lordWater && !(this.v10 && light && this.lordDue(k))) {
      if (this.v10 && this.nd && (this.seenKinds.get('station') ?? 0) > 0) {
        const ndSt = this.diceMajor(k, 'station', true);
        if (ndSt) return ndSt;
      }
      kind = 'station';
    } else if ((needGarage || needWorkshop) && !lordWater && !light) {
      if (this.v10 && this.nd && k <= 16 && (this.seenKinds.get('garage') ?? 0) > 0) {
        const ndWs = this.diceMajor(k, 'works', true);
        if (ndWs && ndWs.hasWorkshop) return ndWs;
      }
      kind = 'garage';
    } else if (light) kind = 'lighthouse';
    else if (k === 1) kind = 'camp';
    // (not every lake has its jetty: two in five; the others keep their shores to themselves — but, world version 7+,
    // a water with a lord due at it has its jetty for certain)
    else if (lordStream || lordRiver || (lake && this.shoreGap(lake) < (this.v10 && lordLake ? 130 : 60) && (lordLake || r.next() < 0.42))) kind = 'jetty';
    else {
      const po = this.world.placeOdds ?? PLACE_ODDS;
      let p = this.sincePlace === 0 ? po[0] : this.sincePlace === 1 ? po[1] : po[2];
      if (this.v10 && k <= 16 && this.seenTypes.size < 13) {
        p = this.seenTypes.size < 12 || this.sincePlace > 0 ? 1.0 : Math.max(p, 0.85);
      }
      if (r.next() >= p) return null;
      kind = 'camp';
      const picks = this.cold ? PICKS_V7 : PICKS;
      if (this.v10) {
        const earlyV10 = k <= 16;
        const baseOdds = [...odds, earlyV10 ? 0.16 : 0.08];
        const weights = picks.map((pk, idx) => {
          const w0 = baseOdds[idx] ?? 0.06;
          if (w0 <= 0) return 0;
          if (pk === 'station' && this.sinceStation < (earlyV10 ? 5 : 8)) return 0;
          if (pk === 'works' && k < 2) return 0;
          if (pk === 'lookout' && land !== 'ridge' && land !== 'hillside' && land !== 'shelf' && land !== 'rim') return 0;
          if (pk === this.lastKind || (pk === this.prevKind && this.lastKindRun >= 2)) return 0;
          const procSeen = this.seenKinds.get(pk) ?? 0;
          const hasUnseenNd = PREFAB_DICE.some((d) => d.for === pk && (this.ndCount.get(d.id) ?? 0) === 0);
          if (procSeen === 0) return w0 * (earlyV10 ? 8.0 : 2.2);
          if (hasUnseenNd) return w0 * (earlyV10 ? 5.0 : 1.6);
          return w0 / (1 + procSeen * (earlyV10 ? 3.5 : 1.2));
        });
        if (weights.some((w) => w > 0)) kind = picks[r.weighted(weights)];
      } else {
        const pickOdds = this.cold ? [...odds, 0.06] : odds;
        for (let tries = 0; tries < 4; tries++) {
          const pick = picks[r.weighted(pickOdds)];
          // two filling stations are never neighbours, and a lookout wants something to look out over
          if (pick === 'station' && this.sinceStation < 8) continue;
          if (pick === 'works' && k < 4) continue;
          if (pick === 'lookout' && land !== 'ridge' && land !== 'hillside' && land !== 'shelf' && land !== 'rim') continue;
          // (and the same kind of place twice running is dull)
          if (pick === this.lastKind && tries < 3) continue;
          kind = pick;
          break;
        }
      }
      // (world version 6: in a share of these, one of Nomad Drive's big places in its stead — v6-9 skip river slots; v10 lets fit() clear the bridge)
      const nd = this.nd && (this.v10 || !(water && water.kind === 'river')) ? this.diceMajor(k, kind) : null;
      if (nd) return nd;
      // v10 early 0-20 km variety: if chosen procedural kind was already seen (and ND major didn't fit), try an unseen procedural kind before duplicating
      if (this.v10 && k <= 16 && this.seenTypes.size < 13 && (this.seenKinds.get(kind) ?? 0) > 0) {
        const unseenProc = picks.filter(
          (pk) =>
            (this.seenKinds.get(pk) ?? 0) === 0 &&
            pk !== this.lastKind &&
            pk !== this.prevKind &&
            (pk !== 'station' || this.sinceStation >= 5) &&
            (pk !== 'works' || k >= 2) &&
            (pk !== 'lookout' || land === 'ridge' || land === 'hillside' || land === 'shelf' || land === 'rim'),
        );
        if (unseenProc.length) kind = unseenProc[r.int(unseenProc.length)];
      }
    }
    // a river's bridge takes the middle of its stretch: in v1-v9 only small places fit beside it; v10 lets fit() clear the bridge and falls back to camp if needed
    if (!this.v10 && water && water.kind === 'river' && kind !== 'station' && !((needGarage || needWorkshop) && kind === 'garage')) kind = kind === 'house' || kind === 'camp' ? kind : 'camp';
    const waterForJetty: Lake | Stream | River | null = kind === 'jetty' ? (lake ?? stream ?? (lordRiver ? river : null)) : null;
    const site = this.tryPlace(k, kind, waterForJetty, r, kind === 'lighthouse' ? light : null);
    // (a jetty — or a lighthouse, with its pier out over the sea — laid where a water with a lord was due: it is that
    // water's, if the jetty one fishes it from is there: the water was found below the yard)
    if (site && (kind === 'jetty' ? lordWater : kind === 'lighthouse' && this.lordDue(k)) && site.objects.some((o) => o.kind === 'jetty')) {
      site.lord = this.lords++;
      this.lordAt = k;
    }
    if (site) return site;
    // v10 early 0-20 km variety: if a large place couldn't fit on hilly terrain, prefer a compact unseen ND landmark before falling back to a duplicate lay-by
    if (this.v10 && this.nd && k <= 16 && this.seenTypes.size < 13 && !needWorkshop) {
      const ndCompact = this.diceMinor(k, null, null, true);
      if (ndCompact) return ndCompact;
    }
    // no room for it as drawn: a lay-by with a few crates may still fit (and under overdue v9 workshop pity, hosts a compact outdoor bench)
    if (kind === 'camp') return null;
    if (this.v10 && this.prevKind === 'camp' && this.lastKindRun >= 2) {
      const ndFallback = this.nd ? this.diceMinor(k, null, null, true) : null;
      if (ndFallback) return ndFallback;
      return null;
    }
    const fallback = this.tryPlace(k, 'camp', null, r);
    if (fallback && this.v9 && this.sinceWorkshop >= 7 && this.placeOutdoorWorkshopAnchor(fallback)) {
      fallback.hasWorkshop = true;
      fallback.solids.length = 0;
      fallback.bare.length = 0;
      this.finish(fallback);
    }
    return fallback;
  }

  /**
   * World v9 (§6.5): decides whether a `station` (50%) or `works` (65%) receives an outdoor roadside workbench
   * & 100% recycler anchor (forced 100% when `sinceWorkshop >= 6` pity is active).
   */
  private shouldHaveOutdoorWorkshop(site: Site): boolean {
    if (!this.v9) return false;
    if (site.kind !== 'station' && site.kind !== 'works') return false;
    if (this.sinceWorkshop >= 6) return true;
    const threshold = site.kind === 'works' ? 166 : 128; // ~65% works, 50% station
    const salt = site.kind === 'works' ? 2 : 1;
    return (hash2(site.seed, 0x7054, salt) & 0xff) < threshold;
  }

  /**
   * World v9 (§6.5): places an outdoor `'workbench'` anchor (2.6 x 0.7 m, independent of `b.gate`) on a clear
   * levelled yard spot of a `station` or `works`, preferring the rear pad edge so front vehicle yards stay open.
   */
  private placeOutdoorWorkshopAnchor(site: Site, card?: PrefabCard, prefabObj?: SiteObject): boolean {
    if (site.depth <= PAD_FROM + 4 || site.halfL <= 4) return false;
    const bw = 2.6;
    const bd = 0.7;
    const padClear = 2.0;
    const inObb = (x: number, z: number, cx: number, cz: number, yaw: number, hx: number, hz: number, extra: number): boolean => {
      const c = Math.cos(yaw);
      const s = Math.sin(yaw);
      const u = (x - cx) * c + (z - cz) * s;
      const v = -(x - cx) * s + (z - cz) * c;
      const du = Math.max(0, Math.abs(u) - hx - bw / 2);
      const dv = Math.max(0, Math.abs(v) - hz - bd / 2);
      return du * du + dv * dv < extra * extra;
    };
    const prefabLowSolids = card && prefabObj
      ? card.solids.filter((sd) => sd.y0 + card.plinth < 2.6)
      : [];
    const pc = prefabObj ? Math.cos(prefabObj.yaw) : 1;
    const ps = prefabObj ? Math.sin(prefabObj.yaw) : 0;
    const clearAt = (x: number, z: number): boolean => {
      for (const o of site.objects) {
        if (o.kind === 'line' || o.kind === 'patch') continue;
        if (o.kind === 'prefab' || o.kind === 'building' || o.kind === 'canopy' || o.kind === 'wallrun' || o.kind === 'silo' || o.kind === 'pipes') {
          if (inObb(x, z, o.x, o.z, o.yaw, o.w / 2, o.d / 2, padClear)) return false;
        } else {
          const rad = Math.max(o.w, o.d) / 2 + 2.0;
          if ((x - o.x) ** 2 + (z - o.z) ** 2 < rad * rad) return false;
        }
      }
      if (prefabObj) {
        for (const sd of prefabLowSolids) {
          const sx = prefabObj.x + pc * sd.u - ps * sd.v;
          const sz = prefabObj.z + ps * sd.u + pc * sd.v;
          if (inObb(x, z, sx, sz, prefabObj.yaw + (sd.turn ?? 0), sd.hx, sd.hz || sd.hx, 1.5)) return false;
        }
      }
      for (const c of site.containers) {
        const rad = Math.max(c.hx, c.hz) + 1.8;
        if ((x - c.x) ** 2 + (z - c.z) ** 2 < rad * rad) return false;
      }
      for (const f of site.fuel) {
        if ((x - f.x) ** 2 + (z - f.z) ** 2 < 2.2 * 2.2) return false;
      }
      for (const l of site.loose) {
        if ((x - l.x) ** 2 + (z - l.z) ** 2 < 1.6 * 1.6) return false;
      }
      return true;
    };
    // Prefer rear pad edge (keeps front drive-in / vehicle-find ground open), scanning across yard width
    const bStart = Math.max(PAD_FROM + 4.5, site.depth - 2.4);
    const bMin = PAD_FROM + 4.5;
    const aLimit = site.halfL - 3.2;
    const flip = (hash2(site.seed, 0x7054, 9) & 1) === 0 ? 1 : -1;
    for (let b = bStart; b >= bMin - 1e-6; b -= 1.5) {
      for (let off = aLimit; off >= -aLimit - 1e-6; off -= 1.5) {
        const a = off * flip;
        const x = site.x + site.e1x * a + site.e2x * b;
        const z = site.z + site.e1z * a + site.e2z * b;
        if (!clearAt(x, z)) continue;
        const anchor = this.put(site, 'workbench', a, b, 0, bw, bd, 0.9);
        if (Number.isFinite(site.flat)) anchor.y = site.flat;
        return true;
      }
    }
    return false;
  }

  /**
   * (world version 7 / v9) Is a water with a lord of its own due at stretch k: the next of the ten, each from its own
   * kilometre on (the first from LORD_FROM_M / LORD_FROM_M_V9, one every LORD_EVERY_M / LORD_EVERY_M_V9 after), never
   * within LORD_APART stretches of the one before it — LORD_APART_LATE when it is overdue by LORD_LATE_M
   */
  private lordDue(k: number): boolean {
    if (!this.cold || this.lords >= LORD_WATERS) return false;
    const from = this.v10 ? LORD_FROM_M_V10 : this.v9 ? LORD_FROM_M_V9 : LORD_FROM_M;
    const every = this.v10 ? LORD_EVERY_M_V10 : this.v9 ? LORD_EVERY_M_V9 : LORD_EVERY_M;
    const apart = this.v10 ? LORD_APART_V10 : this.v9 ? LORD_APART_V9 : LORD_APART;
    const apartLate = this.v10 ? LORD_APART_LATE_V10 : this.v9 ? LORD_APART_LATE_V9 : LORD_APART_LATE;
    const lateM = this.v10 ? LORD_LATE_M_V10 : this.v9 ? LORD_LATE_M_V9 : LORD_LATE_M;
    // World v10: 3-4 Lake Lords cleanly paced in 0-60 km (lords 0..3 from 26 km every 5 km);
    // remaining 6 lords (4..9) continue in 60+ km endless mode so 0-60 km never over-spawns 5-6 lords.
    const dueM = this.v10 && this.lords >= 4 ? 60_000 + (this.lords - 4) * every : from + this.lords * every;
    const late = k * SITE_SLOT - dueM;
    return late >= 0 && k - this.lordAt >= (late >= lateM ? apartLate : apart);
  }

  /**
   * A second place in slot k (ModCar's), of another kind than the first and never a filling station, a jetty or a
   * lookout, at least 300 m beyond the first's levelled ground; null when the dice say no or there is no room
   */
  private makeSecond(k: number, first: Site, r: Rng): Site | null {
    const world = this.world;
    const effSecond = this.v10 && k <= 16 && this.seenTypes.size < 13 && world.secondPlace > 0 ? (this.seenTypes.size < 12 ? 1.0 : Math.max(world.secondPlace, 0.92)) : world.secondPlace;
    if (r.next() >= effSecond) return null;
    const land = world.land.kindOf(k);
    if (land === 'canyon' || (world.quiet(k) && !(this.v10 && k <= 16 && this.seenTypes.size < 13))) return null;
    const water = world.water.feature(k);
    if (!this.v10 && water && water.kind === 'river') return null;
    const odds = placeOddsOf(this.region((k + 0.5) * SITE_SLOT));
    let kind: SiteKind = 'camp';
    if (this.v10) {
      const earlyV10 = k <= 16;
      const baseOdds = [...odds, earlyV10 ? 0.16 : 0.07];
      const weights = PICKS_V7.map((pk, idx) => {
        const w0 = baseOdds[idx] ?? 0.06;
        if (w0 <= 0) return 0;
        if (pk === 'station' || pk === 'lookout' || pk === first.kind) return 0;
        if (pk === this.prevKind && this.lastKindRun >= 2) return 0;
        if (pk === 'works' && k < 2) return 0;
        const procSeen = this.seenKinds.get(pk) ?? 0;
        if (procSeen === 0) return w0 * (earlyV10 ? 8.0 : 2.2);
        return w0 / (1 + procSeen * (earlyV10 ? 3.5 : 1.2));
      });
      if (weights.some((w) => w > 0)) kind = PICKS_V7[r.weighted(weights)];
    } else {
      for (let tries = 0; tries < 6; tries++) {
        const pick = PICKS[r.weighted(odds)];
        if (pick === 'station' || pick === 'lookout' || pick === first.kind) continue;
        kind = pick;
        break;
      }
    }
    // (world version 6: a lay-by or a stand, in a share of them one of Nomad Drive's small places in its stead — its own dice)
    const nd = this.nd ? this.diceMinor(k, first, kind) : null;
    if (nd) return nd;
    const placed = this.tryPlace(k, kind, null, r, null, first);
    if (placed) return placed;
    if (this.v10 && this.nd && k <= 16 && this.seenTypes.size < 13) {
      const ndCompact = this.diceMinor(k, first, null, true);
      if (ndCompact) return ndCompact;
    }
    return kind !== 'camp' && first.kind !== 'camp' && !(this.v10 && this.prevKind === 'camp' && this.lastKindRun >= 2) ? this.tryPlace(k, 'camp', null, r, null, first) : null;
  }

  /**
   * The coast run whose lighthouse belongs in slot k (null: none does): the middle stretch of the run,
   * or the next one if the middle had to be something else (a filling station comes first).
   */
  private lightRun(k: number): CoastRun | null {
    const c = this.world.sea.coastOf(k);
    if (!c) return null;
    for (const run of c.runs) {
      if (k < run.k0 || k > run.k1) continue;
      if (this.v10) {
        // v10 compressed coast runs (1-2 slots): allow any slot in the run until a lighthouse has been placed on it
        let placed = false;
        for (let q = run.k0; q < k; q++) if (this.places[q]?.kind === 'lighthouse') placed = true;
        if (!placed) return run;
        continue;
      }
      const mid = run.k0 + ((run.k1 - run.k0) >> 1);
      if (k === mid) return run;
      if (k === mid + 1 && this.places[mid]?.kind !== 'lighthouse') return run;
    }
    return null;
  }

  /** how far a lake's nearest shore lies from the road (m) */
  private shoreGap(l: Lake): number {
    this.world.spine.at(l.s, st);
    const dx = st.x - l.cx;
    const dz = st.z - l.cz;
    return Math.abs(-dx * l.az + dz * l.ax) - l.b;
  }

  private tryPlace(k: number, kind: SiteKind, waterObj: Lake | Stream | River | null, r: Rng, coast: CoastRun | null = null, avoid: Site | null = null): Site | null {
    const world = this.world;
    const land = world.land.kindOf(k);
    const pad = PADS[kind];
    let wantSide = r.next() < 0.5 ? 1 : -1;
    let only = 0;
    if (kind === 'jetty' && waterObj && waterObj.kind !== 'river') only = waterObj.side;
    else if (coast) only = world.sea.coastOf(k)?.side ?? 0;
    // a lookout looks out: on the side where the land falls away
    else if (kind === 'lookout' && (land === 'hillside' || land === 'shelf')) only = -world.land.sideOf(k);
    // (a rim's lookout on the canyon's side; a cliff road's on the sea's)
    else if (kind === 'lookout' && land === 'rim') only = world.land.sideOf(k);
    else if (kind === 'lookout' && world.sea.coastOf(k)) only = world.sea.coastOf(k)!.side;
    const canyon = land === 'canyon';
    for (let size = canyon ? 1 : 0; size < 2; size++) {
      const L = canyon ? (kind === 'jetty' ? 10 : 11) : pad[size * 2];
      let W = canyon ? (kind === 'jetty' ? 9 : 10) : pad[size * 2 + 1];
      let skirt = canyon ? 4 : 14;
      if (kind === 'jetty' && waterObj) {
        if (waterObj.kind === 'river') {
          W = Math.min(W, 12);
          skirt = 8;
        } else {
          // between the road and the water: as much ground as there is
          const gap = waterObj.kind === 'lake' ? this.shoreGap(waterObj) : waterObj.gap;
          W = Math.max(9, Math.min(W, gap - 10));
          skirt = 8;
        }
      }
      // (world version 5: a lookout over a void stands out over it, on a road as winding as such roads are)
      const brink = kind === 'lookout' && world.rules.version >= 5;
      const coastBluff = this.v10 && coast !== null;
      const cutLimit = kind === 'jetty' || coast || (this.v9 && kind === 'garage' && this.sinceWorkshop >= 6)
        ? (coastBluff ? 15 : this.v10 ? 11 : 7.5)
        : (this.v10 ? 7.0 : 5);
      const fit = this.fit(k, L, W, skirt, kind === 'jetty' ? waterObj : null, only, wantSide, cutLimit, r, coast, avoid, brink);
      if (!fit) continue;
      const site = this.open(k, kind, fit, L, W, skirt, r, avoid ? 'q' : null);
      // (from here on the land of this slot is levelled: heights asked now are the heights things stand on)
      if (avoid) this.seconds[k] = site;
      else this.places[k] = site;
      this.furnish(site, waterObj, r);
      this.finish(site);
      return site;
    }
    return null;
  }

  /**
   * Somewhere in slot k for levelled ground of half length L reaching W from the centre line:
   * straight, nearly level road, no bridge, no water, and land that need not be cut or filled
   * much to meet it. The best of twelve places (with a little chance, so it is not always the flattest).
   */
  private fit(k: number, L: number, W: number, skirt: number, waterObj: Lake | Stream | River | null, only: number, wantSide: number, maxCut: number, r: Rng, coast: CoastRun | null = null, avoid: Site | null = null, brink = false): Fit | null {
    const world = this.world;
    const sp = world.spine;
    const tp = this.tp;
    let lo = k * SITE_SLOT + 150;
    let hi = (k + 1) * SITE_SLOT - 150;
    if (coast) {
      // (where the shore is fully at the road, not where it is still coming in; v10 compressed 1.3 km coast runs scale fade proportionally)
      const fade = this.v10 ? Math.min(COAST_FADE + 30, Math.max(80, (coast.s1 - coast.s0) * 0.22)) : COAST_FADE + 30;
      lo = Math.max(lo, coast.s0 + fade);
      hi = Math.min(hi, coast.s1 - fade);
      if (hi - lo < 40) return null;
    }
    // towards water the land is meant to fall away, and the water must be a walk from the lay-by
    const water = waterObj ? (waterObj.kind === 'lake' ? 1 : 2) : coast ? 3 : 0;
    let best: Fit | null = null;
    for (let c = 0; c < 12; c++) {
      let sc: number;
      // (a jetty stands where the lake/stream/river comes nearest the road)
      if (waterObj?.kind === 'lake') sc = Math.max(lo, Math.min(hi, waterObj.s + waterObj.a * 0.05 * (c - 5.5)));
      else if (waterObj?.kind === 'stream') sc = Math.max(lo, Math.min(hi, waterObj.s + (waterObj.s1 - waterObj.s0) * 0.06 * (c - 5.5)));
      else if (waterObj?.kind === 'river') {
        const after = c % 2 === 0;
        const step = Math.floor(c / 2) * 16;
        sc = after ? waterObj.span1 + L + 52 + step : waterObj.span0 - L - 52 - step;
        if (sc < lo || sc > hi) continue;
      } else sc = lo + (hi - lo) * ((c + r.next()) / 12);
      // (a second place in the slot: well away from the first)
      if (avoid && Math.abs(sc - avoid.s) < avoid.halfL + L + 300) continue;
      // ---- the road there
      let bend = 0;
      let slope = 0;
      for (let q = sc - L - 16; q <= sc + L + 16; q += 6) {
        sp.at(q, st);
        const kp = st.kappa < 0 ? -st.kappa : st.kappa;
        const g = st.grade < 0 ? -st.grade : st.grade;
        if (kp > bend) bend = kp;
        if (g > slope) slope = g;
      }
      // (a short lay-by can follow a bend; a forecourt with buildings on it wants the road nearly straight;
      // in v10 1.7 km compressed biomes raise routine road grade to 5-7%, still <= 0.35 m drop over 4 m << E2 0.6 m)
      const maxSlope = this.v10 ? (brink || coast ? 0.095 : water > 0 ? 0.088 : 0.075) : (brink ? 0.085 : 0.055);
      const maxBend = brink || (this.v10 && coast) ? 0.022 : this.v10 ? (L > 16 ? 0.007 : 0.011) : (L > 16 ? 0.004 : 0.006);
      if (bend > maxBend || slope > maxSlope) continue;
      let onBridge = false;
      for (let q = sc - L - 45; q <= sc + L + 45 && !onBridge; q += 15) {
        world.water.bridgeAt(q, this.br);
        if (this.br.mask > 0) onBridge = true;
      }
      if (onBridge) continue;
      // (world version 5: nothing in a gallery's rock, nor by its mouths — docs/V3/nodes/R7-wrapup.md)
      if (world.galleries.near(sc, L + 60)) continue;
      // (world version 11: nor on a gate's ridge — gates.ts)
      if (world.gates.near(sc, L + 30)) continue;
      // ---- the land on either side
      for (const side of only !== 0 ? [only] : [wantSide, -wantSide]) {
        let cut = 0;
        let wet = false;
        for (let i = -1; i <= 1 && !wet; i++) {
          sp.at(sc + i * L, st);
          const nx = -Math.sin(st.phi) * side;
          const nz = Math.cos(st.phi) * side;
          const padH = st.y + st.bank * side * PAD_FROM - 0.075 - (W - PAD_FROM) * PAD_FALL;
          for (const b of [W * 0.55, W, W + skirt]) {
            world.shape(st.x + nx * b, st.z + nz * b, tp);
            // standing water where the ground would be: not here (a lake's own beach lies beyond the bank)
            if (tp.wl > -1e8 && tp.wl > tp.bed - 0.3 && b <= W) wet = true;
            if (b > W) {
              // (towards a lake or the sea the land is meant to fall: only rising ground has to be cut)
              const dh = tp.bed - padH;
              // (and a lookout over a void: the ground falls away below it, that is the point)
              const c2 = water ? (dh > 0 ? dh : -dh * 0.45) : brink ? (dh > 0 ? dh : 0) : dh < 0 ? -dh : dh;
              if (c2 > cut) cut = c2;
            }
          }
        }
        if (wet || cut > maxCut) continue;
        if (water) {
          // … and the water itself must be a short walk from the lay-by, not across a wide beach
          sp.at(sc, st);
          const tx = Math.cos(st.phi);
          const tz = Math.sin(st.phi);
          const nx = -Math.sin(st.phi) * side;
          const nz = Math.cos(st.phi) * side;
          let shore = false;
          if (waterObj?.kind === 'river') {
            const dir = Math.sign(waterObj.s - sc) || 1;
            for (const b of [W + 10, W + 22, W + 36]) {
              for (let a = 12; a <= 110 && !shore; a += 4) {
                world.shape(st.x + tx * (dir * a) + nx * b, st.z + tz * (dir * a) + nz * b, tp);
                shore = tp.wkind === 2 && tp.wl > tp.bed + 0.3;
              }
              if (shore) break;
            }
          } else {
            const maxWalk = waterObj ? (this.v10 ? 135 : 75) : 170;
            for (let b = W; b <= W + maxWalk && !shore; b += 3) {
              world.shape(st.x + nx * b, st.z + nz * b, tp);
              shore = tp.wkind === water && tp.wl > tp.bed + 0.03;
            }
          }
          if (!shore) continue;
        }
        const cost = cut + bend * 600 + slope * 30 + 1.2 * r.next() + (side === wantSide ? 0 : 0.6);
        if (!best || cost < best.cost) best = { s: sc, side, cost };
      }
    }
    return best;
  }

  /** a site anchored at a road point, with its frame */
  private open(k: number, kind: SiteKind, fit: Fit, L: number, W: number, skirt: number, r: Rng, tag: string | null = null): Site {
    const site = new Site();
    site.slot = k;
    site.kind = kind;
    site.sort = kind;
    site.id = `site${k}${tag ?? (kind === 'roadside' ? 'v' : 'p')}`;
    site.seed = r.nextU32();
    site.biome = this.biomeId(fit.s);
    site.s = fit.s;
    site.side = fit.side;
    this.world.spine.at(fit.s, st);
    site.x = st.x;
    site.y = st.y;
    site.z = st.z;
    site.phi = st.phi;
    site.yaw = fit.side > 0 ? st.phi : st.phi + Math.PI;
    site.e1x = Math.cos(site.yaw);
    site.e1z = Math.sin(site.yaw);
    site.e2x = -Math.sin(site.yaw);
    site.e2z = Math.cos(site.yaw);
    site.halfL = L;
    site.depth = W;
    site.skirt = skirt;
    return site;
  }

  // ------------------------------------------------------------------------------------------ putting things down

  /** a thing at (a, b) of the site's frame: a along the road, b metres out from the centre line */
  private put(site: Site, kind: ObjectKind, a: number, b: number, turn: number, w: number, d: number, h: number, v = 0): SiteObject {
    const x = site.x + site.e1x * a + site.e2x * b;
    const z = site.z + site.e1z * a + site.e2z * b;
    const o: SiteObject = { kind, x, y: this.groundAt(x, z), z, yaw: site.yaw + turn, w, d, h, v, pitch: 0, roll: 0, b: null };
    site.objects.push(o);
    return o;
  }

  /** a thing at (u, v) of another thing's frame, standing on that thing's level (plus `up`) */
  private putIn(site: Site, host: SiteObject, kind: ObjectKind, u: number, v: number, turn: number, w: number, d: number, h: number, vv = 0, up = 0): SiteObject {
    const c = Math.cos(host.yaw);
    const s = Math.sin(host.yaw);
    const o: SiteObject = { kind, x: host.x + c * u - s * v, y: host.y + up, z: host.z + s * u + c * v, yaw: host.yaw + turn, w, d, h, v: vv, pitch: 0, roll: 0, b: null };
    site.objects.push(o);
    return o;
  }

  private building(site: Site, a: number, b: number, turn: number, w: number, d: number, h: number, spec: Partial<BuildingSpec>, v = 0): SiteObject {
    const o = this.put(site, 'building', a, b, turn, w, d, h, v);
    // the floor is level: a plinth takes up whatever the ground does under it
    const c = Math.cos(o.yaw);
    const s = Math.sin(o.yaw);
    let top = o.y;
    for (const [u, vv] of [[-w / 2, -d / 2], [w / 2, -d / 2], [-w / 2, d / 2], [w / 2, d / 2]] as const) {
      const g = this.groundAt(o.x + c * u - s * vv, o.z + s * u + c * vv);
      if (g > top) top = g;
    }
    o.y = top + 0.14;
    o.b = { roof: 'gable', doorAt: 0, doorW: 1, gate: false, windows: [], windowW: 1.1, sideWindows: false, porch: 0, porchPosts: false, chimney: false, sign: 0, ...spec };
    return o;
  }

  /**
   * A container that is a thing standing there (a crate, a toolbox, shelves, a counter): searched
   * where it stands, and what is found lies in it or on it.
   * @param shelf how high above its base the found things lie (default: inside it, at 0.72 of its height)
   */
  private container(site: Site, kind: ContainerKind, o: SiteObject, shelf = shelfOf(o)): void {
    const i = site.containers.length;
    site.containers.push({ id: `${site.id}/c${i}`, kind, x: o.x, y: o.y, z: o.z, yaw: o.yaw, hx: o.w / 2, h: o.h, hz: o.d / 2, shelf, solid: true, obj: site.objects.indexOf(o), seed: hash2(site.seed, i, 0xc0a7) });
  }

  /**
   * A container that is part of something bigger (a wreck's glovebox, its boot, a caravan's
   * cupboard): searched at a small box against the big thing's side — by the door, behind the boot —
   * and what is found is laid out on the ground there.
   * @param u, v where that box stands, in the big thing's own frame
   */
  private containerBy(site: Site, kind: ContainerKind, o: SiteObject, u: number, v: number, hx: number, hz: number): void {
    const i = site.containers.length;
    const c = Math.cos(o.yaw);
    const s = Math.sin(o.yaw);
    const x = o.x + c * u - s * v;
    const z = o.z + s * u + c * v;
    const y = this.v10 && o.floorY !== undefined ? o.floorY : this.groundAt(x, z);
    site.containers.push({ id: `${site.id}/c${i}`, kind, x, y, z, yaw: o.yaw, hx, h: 1.0, hz, shelf: 0.03, solid: false, obj: -1, seed: hash2(site.seed, i, 0xc0a7) });
  }

  /** a thing lying on the ground at (a, b), or on top of another thing */
  private lie(site: Site, item: string, n: number, a: number, b: number, r: Rng, on: SiteObject | null = null): void {
    let x: number;
    let z: number;
    let y: number;
    if (on) {
      const c = Math.cos(on.yaw);
      const s = Math.sin(on.yaw);
      x = on.x + c * a - s * b;
      z = on.z + s * a + c * b;
      // In World v7+, top board of a procedural shelf sits 4 cm below nominal height (shelfBoards(h) last board = h - 0.04)
      y = on.y + (on.kind === 'shelf' && this.world.rules.version >= 7 ? Math.max(0.12, on.h - 0.04) : on.h);
    } else {
      x = site.x + site.e1x * a + site.e2x * b;
      z = site.z + site.e1z * a + site.e2z * b;
      y = this.groundAt(x, z);
    }
    site.loose.push({ id: `${site.id}/l${site.loose.length}`, item, n, x, y, z, yaw: r.next() * 6.2832 });
  }

  /** Place a carryable Loose item inside building `host` at RoomPlanner (u, v, poseYaw), converting -v front to +X front. */
  private looseIn(site: Site, host: SiteObject, item: string, u: number, v: number, poseYaw: number, up = 0): void {
    const c = Math.cos(host.yaw);
    const s = Math.sin(host.yaw);
    site.loose.push({
      id: `${site.id}/l${site.loose.length}`,
      item,
      n: 1,
      x: host.x + c * u - s * v,
      y: host.y + up,
      z: host.z + s * u + c * v,
      yaw: host.yaw + poseYaw - Math.PI / 2,
    });
  }

  /** odds and ends on the open ground of a place: n things from a list, never inside a building, on its front ramp/porch, or on top of anything */
  private litter(site: Site, n: number, list: readonly string[], r: Rng): void {
    for (let i = 0; i < n; i++) {
      for (let tries = 0; tries < 6; tries++) {
        const a = (r.next() * 2 - 1) * (site.halfL - 2.5);
        const b = 7.5 + r.next() * (site.depth - 9.5);
        const x = site.x + site.e1x * a + site.e2x * b;
        const z = site.z + site.e1z * a + site.e2z * b;
        let free = true;
        for (const o of site.objects) {
          const c = Math.cos(o.yaw);
          const s = Math.sin(o.yaw);
          const u = (x - o.x) * c + (z - o.z) * s;
          const v = -(x - o.x) * s + (z - o.z) * c;
          if (Math.abs(u) < o.w / 2 + 0.5 && Math.abs(v) < o.d / 2 + 0.5) free = false;
          // (v7: exclude concrete garage front ramp, porch decks & front door steps from ground litter)
          if (this.cold && free && o.kind === 'building' && o.b) {
            const spec = o.b;
            if (spec.gate && Math.abs(u - spec.doorAt) < spec.doorW / 2 + 0.45 && v < -o.d / 2 + 0.5 && v > -o.d / 2 - 2.0) free = false;
            else if (spec.porch > 0 && Math.abs(u) < o.w / 2 + 0.5 && v < -o.d / 2 + 0.5 && v > -o.d / 2 - spec.porch - 0.8) free = false;
            else if (Math.abs(u - spec.doorAt) < spec.doorW / 2 + 0.5 && v < -o.d / 2 + 0.5 && v > -o.d / 2 - 1.0) free = false;
          }
        }
        if (!free) continue;
        this.lie(site, list[r.int(list.length)], 1, a, b, r);
        break;
      }
    }
  }

  private petrol(site: Site, o: SiteObject, litres: number, from: 'tank' | 'wreck', up = 0.5): void {
    site.fuel.push({ id: `${site.id}/f${site.fuel.length}`, x: o.x, y: o.y + up, z: o.z, litres: Math.round(litres * 10) / 10, from });
  }

  /** the board every place has by the road at the end drivers come to first, its picture facing them */
  private boardAt(site: Site, sign: number): void {
    this.put(site, 'board', -(site.halfL - 2.5) * site.side, 6.9, Math.PI / 2, 1.3, 0.12, 2.5, sign);
  }

  /** a wreck settled into the ground it stands on */
  private wreck(site: Site, o: SiteObject, r: Rng): void {
    const c = Math.cos(o.yaw);
    const s = Math.sin(o.yaw);
    const hf = this.groundAt(o.x + c * o.w * 0.4, o.z + s * o.w * 0.4);
    const hb = this.groundAt(o.x - c * o.w * 0.4, o.z - s * o.w * 0.4);
    const hr = this.groundAt(o.x - s * o.d * 0.45, o.z + c * o.d * 0.45);
    const hl = this.groundAt(o.x + s * o.d * 0.45, o.z - c * o.d * 0.45);
    o.pitch = Math.atan2(hf - hb, o.w * 0.8);
    o.roll = Math.atan2(hl - hr, o.d * 0.9);
    o.y = (hf + hb + hr + hl) / 4;
    // one stripped long ago holds nothing (it can still be taken apart for its metal)
    if (o.v & 8) return;
    // under the dash and in the boot; and now and then a little petrol left in the tank
    this.containerBy(site, 'glovebox', o, o.w * 0.1, -o.d / 2 - 0.28, 0.45, 0.24);
    if ((o.v & 7) !== 3) this.containerBy(site, 'boot', o, -o.w / 2 - 0.3, 0, 0.26, o.d * 0.36);
    if (r.next() < 0.4) this.petrol(site, { ...o, x: o.x - c * o.w * 0.3 - s * o.d * 0.5, z: o.z - s * o.w * 0.3 + c * o.d * 0.5 }, 2 + 4 * r.next(), 'wreck', 0.7);
  }

  /** which wreck: 0 saloon, 1 pick-up, 2 van, 3 bus (seldom) — and its size */
  private wreckSize(r: Rng): [number, number, number, number] {
    const t = r.next();
    const k = t < 0.07 ? 3 : t < 0.42 ? 0 : t < 0.72 ? 1 : 2;
    return [k, ...WRECK_SIZE[k]];
  }

  private furnish(site: Site, lake: Lake | Stream | River | null, r: Rng): void {
    const L = site.halfL;
    const W = site.depth;
    // one in two is laid out the other way round
    const f = r.next() < 0.5 ? 1 : -1;
    // a thing turned a quarter round to face along the building, into its room (one laid out the other way round
    // faces the other way: in a world of version 1 it did not, and faced the wall half the time — kept so there)
    const v2 = this.world.rules.version >= 2;
    const quarter = (towards: number): number => (v2 ? towards : 1) * (Math.PI / 2);
    const paint = r.int(4);
    const pick = (list: readonly string[]): string => list[r.int(list.length)];
    switch (site.kind) {
      case 'station': {
        site.ground = 1;
        // (where the road gives less room, a smaller forecourt: everything a few metres closer in)
        const big = W >= 28;
        const cb = big ? 12.5 : 10.9;
        const kb = big ? 23.4 : 18.6;
        const kd = big ? 6.4 : 5.6;
        this.put(site, 'canopy', -3 * f, cb, 0, big ? 11 : 9.5, big ? 7 : 6, 4.6, paint);
        const p1 = this.put(site, 'pump', -5.5 * f, cb, 0, 0.9, 0.55, 1.5, paint);
        this.put(site, 'pump', -0.5 * f, cb, 0, 0.9, 0.55, 1.5, paint);
        const lid = this.put(site, 'lid', 4.4 * f, cb - 2.3, 0, 0.9, 0.9, 0.04);
        this.petrol(site, lid, 15 + 15 * r.next(), 'tank', 0.1);
        const kw = big ? 10 : 9;
        const kiosk = this.building(site, -2 * f, kb, 0, kw, kd, 3.1, { roof: r.next() < 0.5 ? 'flat' : 'mono', doorAt: -2.6 * f, doorW: 1.1, windows: [1.6 * f], windowW: 3.4, sign: SIGN.fuel }, paint);
        let counter: SiteObject;
        if (this.cold) {
          const pl = new RoomPlanner(kw, kd, {
            doors: [doorZoneHelper({ wall: 'front', pos: -2.6 * f, width: 1.1, roomW: kw, roomD: kd, hinge: 1 })],
          });
          const cp = pl.placeFree(2.4 * f, 0.5, 0, 2.6, 0.7) ?? pl.placeWall('back', 2.4 * f, 2.6, 0.7) ?? { u: 2.4 * f, v: 0.5, yaw: 0 };
          counter = this.putIn(site, kiosk, 'counter', cp.u, cp.v, cp.yaw, 2.6, 0.7, 1.05);
          this.container(site, 'counter', counter);
          const s1 = pl.placeWall('back', -3.0 * f, 2.2, 0.5);
          if (s1) this.container(site, 'shelf', this.putIn(site, kiosk, 'shelf', s1.u, s1.v, s1.yaw, 2.2, 0.5, 1.9));
          if (r.next() < 0.6) {
            const s2 = pl.placeWall('back', -0.4 * f, 2.2, 0.5);
            if (s2) this.container(site, 'shelf', this.putIn(site, kiosk, 'shelf', s2.u, s2.v, s2.yaw, 2.2, 0.5, 1.9));
          }
        } else {
          counter = this.putIn(site, kiosk, 'counter', 2.4 * f, 0.5, 0, 2.6, 0.7, 1.05);
          this.container(site, 'counter', counter);
          this.container(site, 'shelf', this.putIn(site, kiosk, 'shelf', -3.3 * f, kd / 2 - 0.6, 0, 2.2, 0.5, 1.9));
          if (r.next() < 0.6) this.container(site, 'shelf', this.putIn(site, kiosk, 'shelf', -0.4 * f, kd / 2 - 0.6, 0, 2.2, 0.5, 1.9));
        }
        this.container(site, 'toolbox', this.put(site, 'toolbox', (big ? 3.7 : 3.2) * f, kb - 1.0, Math.PI / 2, 0.8, 0.45, 0.5));
        if (r.next() < 0.65) this.container(site, 'crate', this.put(site, 'crate', 4.6 * f, kb + 2.0, 0.3, 0.9, 0.7, 0.7));
        this.put(site, 'drum', -8.3 * f, kb - 1.2, 0, 0.6, 0.6, 0.88, 1);
        this.put(site, 'drum', -8.5 * f, kb - 0.3, 0, 0.6, 0.6, 0.88, 2);
        this.put(site, 'tyres', -8.2 * f, kb + 2.2, 0, 0.8, 0.8, 0.85);
        const ice = this.put(site, 'icebox', 0.9 * f, kb - kd / 2 - 0.45, 0, 0.9, 0.7, 1.7);
        if (this.cold) this.container(site, 'fridge', ice, ICEBOX_SHELF);
        this.put(site, 'signpole', (L - 4) * site.side, 7.6, Math.PI / 2, 2.6, 0.3, 8.4, SIGN.fuel);
        if (r.next() < 0.45) {
          const [t, w, d, h] = this.wreckSize(r);
          if (t !== 3) this.wreck(site, this.put(site, 'wreck', -5.5 * f, cb - 2.9, (r.next() - 0.5) * 0.12 + (r.next() < 0.5 ? Math.PI : 0), w, d, h, t), r);
        }
        this.lie(site, pick(['food.snack', 'keep.map', 'drink.water']), 1, -0.5, 0, r, counter);
        if (r.next() < 0.6) this.lie(site, 'keep.tape', 1, 0.6, 0.1, r, counter);
        if (r.next() < 0.45) this.lie(site, 'fuel.jerrycan', 1, -4.6 * f, cb + 1.1, r);
        this.lie(site, 'fuel.oil', 1, 0.2, 0.05, r, p1);
        if (r.next() < 0.3) this.lie(site, 'fuel.drum', 1, -9.3 * f, kb + 0.8, r);
        this.lie(site, pick(['mat.scrap', 'mat.rubber', 'mat.bottle']), 1 + r.int(2), 6.5 * f, kb + 1.4, r);
        this.litter(site, 2 + r.int(3), ['mat.scrap', 'mat.bottle', 'mat.rubber', 'mat.wire', 'food.snack'], r);
        // World v9 (§6.5): 50% of filling stations (100% under sinceWorkshop pity) host an outdoor workshop/recycler
        if (this.v9 && this.shouldHaveOutdoorWorkshop(site) && this.placeOutdoorWorkshopAnchor(site)) site.hasWorkshop = true;
        break;
      }
      case 'garage': {
        site.hasWorkshop = true;
        const gb = W - 8.4;
        if (this.v10) {
          // B5: flatten garage pad to the bay entrance height so shop.y = flat + 0.14 everywhere (<= FLOOR_STEP 0.35 m)
          const gx = site.x + site.e1x * (-2 * f) + site.e2x * (gb - 4.1);
          const gz = site.z + site.e1z * (-2 * f) + site.e2z * (gb - 4.1);
          site.flat = this.groundAt(gx, gz);
        }
        const shop = this.building(site, -2 * f, gb, 0, 11.6, 8.2, 4.0, { roof: r.next() < 0.6 ? 'mono' : 'flat', doorAt: -2.3 * f, doorW: 4.4, gate: true, windows: [3.7 * f], windowW: 1.6, sign: SIGN.wrench }, paint);
        const floor: SiteObject = { ...shop, h: 0 };
        this.putIn(site, shop, 'lift', -2.3 * f, 0.7, 0, 3.3, 0.4, 2.6);
        if (r.next() < 0.55) {
          const [t, w, d, h] = this.wreckSize(r);
          if (t !== 3) {
            const car = this.putIn(site, shop, 'wreck', -2.3 * f, 0.5, Math.PI / 2, w, d, h, t);
            car.floorY = shop.y;
            this.containerBy(site, 'glovebox', car, car.w * 0.1, -car.d / 2 - 0.28, 0.45, 0.24);
          }
        }
        let bench: SiteObject;
        if (this.cold) {
          const pl = new RoomPlanner(11.6, 8.2, {
            doors: [doorZoneHelper({ wall: 'front', pos: -2.3 * f, width: 4.4, roomW: 11.6, roomD: 8.2, openRad: 0 })],
          });
          pl.reserve(aabb2(-2.3 * f, 0.6, 1.85, 2.5));
          const bp = pl.placeWall('back', 3.9 * f, 2.6, 0.7) ?? { u: 3.9 * f, v: 3.4, yaw: 0 };
          bench = this.putIn(site, shop, 'workbench', bp.u, bp.v, bp.yaw, 2.6, 0.7, 0.9);
          // (v7: remove overlapping toolbox_top that clipped into the working roadside bench pegboard)
          const tb = pl.placeWall(f > 0 ? 'right' : 'left', -2.6, 0.8, 0.45);
          if (tb) this.container(site, 'toolbox', this.putIn(site, shop, 'toolbox', tb.u, tb.v, tb.yaw, 0.8, 0.45, 0.5));
          const sh = pl.placeWall(f > 0 ? 'left' : 'right', 1.2, 2.4, 0.5);
          if (sh) this.container(site, 'garage', this.putIn(site, shop, 'shelf', sh.u, sh.v, sh.yaw, 2.4, 0.5, 2.0));
        } else {
          bench = this.putIn(site, shop, 'workbench', 3.9 * f, 3.4, 0, 2.6, 0.7, 0.9);
          this.container(site, 'toolbox', this.putIn(site, shop, 'toolbox', 3.5 * f, 3.4, 0, 0.8, 0.45, 0.42, 0, 0.9));
          this.container(site, 'toolbox', this.putIn(site, shop, 'toolbox', 5.0 * f, -2.6, quarter(-f), 0.8, 0.45, 0.5));
          // the big parts are on the workshop's own shelves (loot kind 'garage': engines, radiators, tyres by tier)
          this.container(site, 'garage', this.putIn(site, shop, 'shelf', -5.2 * f, 1.2, quarter(f), 2.4, 0.5, 2.0));
        }
        if (r.next() < 0.7) {
          const [t, w, d, h] = this.wreckSize(r);
          if (t !== 3) this.wreck(site, this.put(site, 'wreck', 7.6 * f, Math.min(13.2, gb - 2), 0.5 * f + (r.next() - 0.5) * 0.3, w, d, h, t), r);
        }
        this.put(site, 'tyres', 4.9 * f, gb - 5.0, 0, 0.8, 0.8, 0.85);
        this.put(site, 'tyres', 5.9 * f, gb - 4.7, 0, 0.8, 0.8, 0.62);
        this.put(site, 'drum', -9.2 * f, gb - 3.2, 0, 0.6, 0.6, 0.88, 1);
        this.put(site, 'drum', -9.6 * f, gb - 2.3, 0, 0.6, 0.6, 0.88, 3);
        this.container(site, 'crate', this.put(site, 'crate', 5.3 * f, gb + 3.0, -0.2, 0.9, 0.7, 0.7));
        if (r.next() < 0.5) this.container(site, 'barrel', this.put(site, 'barrel', -9.4 * f, gb + 2.8, 0, 0.62, 0.62, 0.9));
        this.put(site, 'signpole', (L - 3.5) * site.side, 7.4, Math.PI / 2, 2.2, 0.3, 5.4, SIGN.wrench);
        this.lie(site, 'tyre.road', 1, 6.8 * f, gb - 4.0, r);
        if (r.next() < 0.5) this.lie(site, 'tyre.road', 1, 4.1 * f, gb - 3.9, r);
        if (r.next() < 0.4) this.lie(site, 'part.battery.1', 1, 0.6, 0.05, r, bench);
        this.lie(site, pick(['tool.wrench', 'part.sparkplug', 'mat.wire', 'mat.tape']), 1, -0.7, -0.05, r, bench);
        if (r.next() < 0.3) this.lie(site, 'tool.jack', 1, 1.6 * f, -2.4, r, floor);
        this.lie(site, pick(['fuel.oil', 'part.belt', 'mat.rubber']), 1, 4.6 * f, 0.4, r, floor);
        this.lie(site, 'mat.scrap', 1 + r.int(3), -6.4 * f, gb - 5.8, r);
        this.litter(site, 2 + r.int(3), ['mat.scrap', 'mat.rubber', 'mat.wire', 'mat.tape', 'mat.plank'], r);
        break;
      }
      case 'shop': {
        const sb = W - 7.6;
        const b = this.building(site, 0, sb, 0, 12, 7, 3.3, { roof: r.next() < 0.55 ? 'flat' : 'gable', doorAt: 0, doorW: 1.5, windows: [-3.7, 3.7], windowW: 2.8, porch: 2.2, sign: SIGN.shop }, paint);
        const floor: SiteObject = { ...b, h: 0 };
        let mid: SiteObject;
        let counter: SiteObject;
        if (this.cold) {
          const pl = new RoomPlanner(12, 7, {
            doors: [doorZoneHelper({ wall: 'front', pos: 0, width: 1.5, roomW: 12, roomD: 7, hinge: 'double' })],
          });
          const s1 = pl.placeWall('back', -4.2 * f, 2.4, 0.5);
          if (s1) this.container(site, 'shelf', this.putIn(site, b, 'shelf', s1.u, s1.v, s1.yaw, 2.4, 0.5, 1.8));
          const s2 = pl.placeWall('back', -1.2 * f, 2.4, 0.5);
          if (s2) this.container(site, 'shelf', this.putIn(site, b, 'shelf', s2.u, s2.v, s2.yaw, 2.4, 0.5, 1.8));
          const mp = pl.placeFree(-2.8 * f, 0.3, 0, 2.6, 0.55) ?? pl.placeWall('back', 1.8 * f, 2.6, 0.55) ?? { u: -2.8 * f, v: 0.3, yaw: 0 };
          mid = this.putIn(site, b, 'shelf', mp.u, mp.v, mp.yaw, 2.6, 0.55, 1.5);
          this.container(site, 'shelf', mid);
          const cp = pl.placeFree(3.9 * f, 0.6, quarter(-f), 2.6, 0.7) ?? pl.placeWall(f > 0 ? 'right' : 'left', 0.6, 2.6, 0.7) ?? { u: 3.9 * f, v: 0.6, yaw: quarter(-f) };
          counter = this.putIn(site, b, 'counter', cp.u, cp.v, cp.yaw, 2.6, 0.7, 1.05);
          this.container(site, 'counter', counter);
        } else {
          this.container(site, 'shelf', this.putIn(site, b, 'shelf', -4.2 * f, 2.9, 0, 2.4, 0.5, 1.8));
          this.container(site, 'shelf', this.putIn(site, b, 'shelf', -1.2 * f, 2.9, 0, 2.4, 0.5, 1.8));
          mid = this.putIn(site, b, 'shelf', -2.8 * f, 0.3, 0, 2.6, 0.55, 1.5);
          this.container(site, 'shelf', mid);
          counter = this.putIn(site, b, 'counter', 3.9 * f, 0.6, quarter(-f), 2.6, 0.7, 1.05);
          this.container(site, 'counter', counter);
        }
        this.container(site, 'crate', this.put(site, 'crate', -7.2 * f, sb - 2.2, 0.2, 0.9, 0.7, 0.7));
        if (r.next() < 0.6) this.container(site, 'crate', this.put(site, 'crate', 7.3 * f, sb + 1.4, -0.4, 0.9, 0.7, 0.7));
        this.put(site, 'trolley', 5.2 * f, sb - 6.6, 0.7, 1.0, 0.6, 1.0);
        this.put(site, 'bench', -3.4 * f, sb - 4.5, 0, 1.6, 0.45, 0.45);
        const ice = this.put(site, 'icebox', 4.6 * f, sb - 4.3, 0, 0.9, 0.7, 1.7);
        if (this.cold) this.container(site, 'fridge', ice, ICEBOX_SHELF);
        this.put(site, 'signpole', (L - 3.5) * site.side, 7.4, Math.PI / 2, 2.2, 0.3, 6.2, SIGN.shop);
        const shelfB1 = this.world.rules.version >= 7 ? -0.14 : 0;
        const shelfB2 = this.world.rules.version >= 7 ? 0.14 : 0.05;
        this.lie(site, pick(['food.can.beans', 'food.can.meat', 'drink.water']), 1 + r.int(2), 0.4, shelfB1, r, mid);
        this.lie(site, pick(['spice.salt', 'spice.sugar', 'food.snack']), 1, -0.6, shelfB2, r, mid);
        this.lie(site, pick(['keep.tape', 'mat.cells', 'drink.tea']), 1, 0.3, 0, r, counter);
        this.lie(site, pick(['food.rice', 'food.flour', 'food.can.beans']), 1, 1.5 * f, 1.6, r, floor);
        this.lie(site, pick(['drink.water', 'food.snack', 'mat.seeds']), 1 + r.int(2), 0.2 * f, -1.8, r, floor);
        if (r.next() < 0.5) this.lie(site, 'drink.water', 2, -3.0 * f, sb - 4.0, r);
        this.lie(site, pick(['mat.bottle', 'mat.cloth', 'mat.plank']), 1 + r.int(2), 6.4 * f, sb - 5.2, r);
        this.litter(site, 1 + r.int(3), ['mat.bottle', 'mat.plank', 'mat.cloth', 'food.snack'], r);
        break;
      }
      case 'house': {
        const big = W >= 28;
        const hb = W - 9;
        const b = this.building(site, -3 * f, hb, 0, 8.6, 6.6, 2.9, { roof: 'gable', doorAt: -1.7 * f, doorW: 1.0, windows: [1.9 * f], windowW: 1.3, sideWindows: true, porch: 1.7, porchPosts: true, chimney: r.next() < 0.8, sign: 0 }, paint);
        const floor: SiteObject = { ...b, h: 0 };
        let table: SiteObject;
        let bed: SiteObject;
        if (this.cold) {
          const pl = new RoomPlanner(8.6, 6.6, {
            doors: [doorZoneHelper({ wall: 'front', pos: -1.7 * f, width: 1.0, roomW: 8.6, roomD: 6.6, hinge: 1 })],
          });
          const nearWall: WallSide = f > 0 ? 'left' : 'right';
          const farWall: WallSide = f > 0 ? 'right' : 'left';
          const cp = pl.placeWall('back', 3.0 * f, 1.8, 0.5);
          if (cp) this.container(site, 'cupboard', this.putIn(site, b, 'cupboard', cp.u, cp.v, cp.yaw, 1.8, 0.5, 1.9));
          const wp = pl.placeWall(nearWall, 1.5, 1.4, 0.6);
          if (wp) this.container(site, 'wardrobe', this.putIn(site, b, 'wardrobe', wp.u, wp.v, wp.yaw, 1.4, 0.6, 2.0));
          // Move bed well clear of front doorAt (-1.7*f) and its full swing arc onto the opposite front corner
          const bp = pl.placeWall('front', 2.6 * f, 2.0, 1.0) ?? pl.placeWall(farWall, -1.2, 2.0, 1.0) ?? { u: 2.6 * f, v: -2.5, yaw: Math.PI };
          bed = this.putIn(site, b, 'bed', bp.u, bp.v, bp.yaw, 2.0, 1.0, 0.5);
          // Carryable nd_fridge (3 in 4 houses) — v8 >= 121.5 km; v9 >= 60 km; v10 >= 33 km
          const fridgeFrom = this.v10 ? FRIDGE_FROM_M_V10 : this.v9 ? 60_000 : this.world.rules.version >= 8 ? 121_500 : 0;
          if (site.s >= fridgeFrom && (hash2(site.seed, 0xf21d, 7) & 0xff) < 192) {
            const fp = pl.placeWall('back', 1.3 * f, 0.72, 0.66);
            if (fp) this.looseIn(site, b, 'nd_fridge', fp.u, fp.v, fp.yaw);
          }
          // Kitchen table kept clear of doorway corridor and wall furniture (reserve extra depth for tucked chairs)
          const tp = pl.placeFree(0.2 * f, 0.5, 0, 1.5, 1.3) ?? pl.placeFree(0.2 * f, 0.8, 0, 1.4, 0.9) ?? { u: 0.2 * f, v: 0.5, yaw: 0 };
          table = this.putIn(site, b, 'ktable', tp.u, tp.v, tp.yaw, 1.4, 0.9, 0.76);
          // Curated carryable ND furniture placed cleanly via RoomPlanner (zero door block / zero wall clip)
          const hr = new Rng(hash2(site.seed, 0xf21d, 21));
          if (hr.next() < 0.7) {
            const np = pl.placeWall('front', 1.1 * f, 0.48, 0.44) ?? pl.placeWall(farWall, -1.6, 0.48, 0.44);
            if (np) this.looseIn(site, b, 'nd_nightstand', np.u, np.v, np.yaw);
          }
          const backRoll = hr.next();
          if (backRoll < 0.5) {
            const cab = pl.placeWall('back', -1.4 * f, 0.8, 0.62);
            if (cab) {
              this.looseIn(site, b, 'nd_cabinet', cab.u, cab.v, cab.yaw);
              if (hr.next() < 0.55) this.looseIn(site, b, 'junk_tv', cab.u, cab.v, cab.yaw, 0.72);
            }
          } else {
            const bs = pl.placeWall('back', -1.4 * f, 0.82, 0.34);
            if (bs) this.looseIn(site, b, 'nd_bookshelf', bs.u, bs.v, bs.yaw);
          }
          const sideRoll = hr.next();
          if (sideRoll < 0.5) {
            const sf = pl.placeWall(farWall, 0.3, 1.6, 0.84);
            if (sf) this.looseIn(site, b, 'nd_sofa', sf.u, sf.v, sf.yaw);
          } else if (sideRoll < 0.75) {
            const tb = pl.placeWall(farWall, 0.2, 1.16, 0.74);
            if (tb) {
              this.looseIn(site, b, 'nd_table', tb.u, tb.v, tb.yaw);
              const ch = pl.placeWall(farWall, 1.3, 0.46, 0.46);
              if (ch) this.looseIn(site, b, 'nd_chair', ch.u, ch.v, ch.yaw);
            }
          } else if (site.s >= (this.v10 ? COT_FROM_M_V10 : this.v9 ? 35_000 : this.world.rules.version >= 8 ? 30_000 : 0)) {
            const ct = pl.placeWall(farWall, 0.3, 1.92, 0.72);
            if (ct) this.looseIn(site, b, 'nd_cot', ct.u, ct.v, ct.yaw);
          }
        } else {
          this.container(site, 'cupboard', this.putIn(site, b, 'cupboard', 3.2 * f, 2.75, 0, 1.8, 0.5, 1.9));
          this.container(site, 'wardrobe', this.putIn(site, b, 'wardrobe', -3.7 * f, 1.4, quarter(f), 1.4, 0.6, 2.0));
          table = this.putIn(site, b, 'ktable', 1.0 * f, 0.2, 0, 1.4, 0.9, 0.76);
          bed = this.putIn(site, b, 'bed', -2.3 * f, -1.9, 0, 2.0, 1.0, 0.5);
        }
        const shed = this.building(site, 8.2 * f, hb + 3.6, 0, 3.4, 2.8, 2.2, { roof: 'mono', doorAt: 0, doorW: 1.8, gate: true }, paint + 1);
        this.container(site, r.next() < 0.3 ? 'toolbox' : 'crate', this.putIn(site, shed, 'crate', -0.8 * f, 0.6, 0.2, 0.9, 0.7, 0.7));
        if (r.next() < 0.6) this.container(site, 'barrel', this.putIn(site, shed, 'barrel', 0.9 * f, 0.7, 0, 0.62, 0.62, 0.9));
        if (big) {
          this.put(site, 'fence', -13 * f, 10, 0, 7, 0.1, 1.0);
          this.put(site, 'fence', 9 * f, 10, 0, 12, 0.1, 1.0);
        }
        this.put(site, 'mailbox', -8.6 * f, 6.9, 0, 0.3, 0.45, 1.15, paint);
        this.put(site, 'tank', -10 * f, hb + 2.2, 0, 1.7, 1.7, 3.3);
        this.put(site, 'woodpile', 2.0 * f, hb + 0.6, Math.PI / 2, 2.4, 0.7, 1.1);
        this.put(site, 'line', 9.5 * f, hb - 4.6, 0.15, 5.2, 0.1, 1.9, paint);
        this.put(site, 'patch', -11.5 * f, hb - 5.8, 0, 4.2, 2.4, 0.25);
        if (r.next() < 0.35) {
          const [t, w, d, h] = this.wreckSize(r);
          // (in the drive, nose to the house; where there is less room, along the road)
          if (t !== 3) this.wreck(site, this.put(site, 'wreck', 3.4 * f, big ? hb - 6.8 : 8.0, (big ? Math.PI / 2 : 0) + (r.next() - 0.5) * 0.2, w, d, h, t), r);
        }
        this.lie(site, pick(['food.can.beans', 'keep.book', 'mat.bottle', 'drink.tea']), 1, 0.2, 0, r, table);
        if (r.next() < 0.5) this.lie(site, pick(['keep.photo', 'spice.salt', 'mat.button']), 1, -0.4, 0.1, r, table);
        this.lie(site, pick(['mat.cloth', 'keep.book', 'mat.yarn']), 1, 0.3, 0.1, r, bed);
        this.lie(site, pick(['mat.bottle', 'food.flour', 'spice.sugar', 'mat.cells']), 1, 2.4 * f, 1.6, r, floor);
        this.lie(site, 'mat.firewood', 2 + r.int(3), 3.0 * f, hb + 1.2, r);
        if (r.next() < 0.45) this.lie(site, 'food.potato', 1 + r.int(3), -11.2 * f, hb - 5.6, r);
        if (r.next() < 0.5) this.lie(site, pick(['mat.cloth', 'mat.yarn']), 1, 9.2 * f, hb - 4.4, r);
        this.litter(site, 1 + r.int(3), ['mat.plank', 'mat.bottle', 'mat.rope', 'mat.firewood'], r);
        break;
      }
      case 'camp': {
        const small = W < 18;
        if (!small) {
          const sh = this.put(site, 'shelter', -5 * f, 14.6, 0, 5.2, 3.2, 2.6, paint);
          this.container(site, 'crate', this.putIn(site, sh, 'crate', 1.6 * f, 0.5, 0.25, 0.9, 0.7, 0.7));
          const t1 = this.put(site, 'table', 3 * f, 12.4, 0.1, 1.8, 1.6, 0.75);
          this.lie(site, pick(['food.can.meat', 'mat.bottle', 'drink.coffee', 'keep.map']), 1, 0.2, 0, r, t1);
          if (r.next() < 0.6) this.put(site, 'table', 7.6 * f, 15.2, 0.5, 1.8, 1.6, 0.75);
          this.put(site, 'firering', 1.2 * f, 16.7, 0, 1.4, 1.4, 0.25);
          this.put(site, 'log', 2.9 * f, 17.2, 1.2, 1.5, 0.35, 0.35);
          this.put(site, 'log', -0.3 * f, 17.9, -0.5, 1.4, 0.35, 0.35);
          const t = r.next();
          if (t < 0.45) this.put(site, 'tent', 10 * f, 11.6, 0.3 * f, 2.6, 2.0, 1.4, paint);
          else if (t < 0.8) {
            const van = this.put(site, 'caravan', 9.6 * f, 15.2, 0.3 * f, 4.2, 2.1, 2.4, paint);
            this.containerBy(site, 'cupboard', van, 0.95, -van.d / 2 - 0.28, 0.4, 0.24);
          }
          this.container(site, 'crate', this.put(site, 'crate', -8.6 * f, 12.8, 0.5, 0.9, 0.7, 0.7));
          if (r.next() < 0.55) this.container(site, 'crate', this.put(site, 'crate', 5.4 * f, 17.6, -0.3, 0.9, 0.7, 0.7));
          this.container(site, 'barrel', this.put(site, 'barrel', -2.6 * f, 17.4, 0, 0.62, 0.62, 0.9));
          // (version 7: two camps in three have a cool box by the table — its own dice)
          if (this.cold && (hash2(site.seed, 0xf21d, 8) & 0xff) < 170) this.container(site, 'coolbox', this.put(site, 'tacklebox', 4.7 * f, 12.3, 0.3, COOLBOX[0], COOLBOX[1], COOLBOX[2]));
          this.lie(site, 'mat.firewood', 1 + r.int(3), 0.2 * f, 15.4, r);
          if (r.next() < 0.5) this.lie(site, pick(['mat.rope', 'mat.cloth', 'tool.torch']), 1, 8.4 * f, 12.6, r);
        } else {
          // a lay-by: a bench, a table, what somebody left
          const t1 = this.put(site, 'table', 2.5 * f, W - 3.4, 0.1, 1.8, 1.6, 0.75);
          this.lie(site, pick(['food.can.beans', 'mat.bottle', 'keep.map']), 1, 0.2, 0, r, t1);
          this.put(site, 'bench', -3.2 * f, W - 2.2, Math.PI, 1.6, 0.45, 0.45);
          this.container(site, 'crate', this.put(site, 'crate', -6.4 * f, W - 2.6, 0.4, 0.9, 0.7, 0.7));
          if (r.next() < 0.6) this.container(site, r.next() < 0.5 ? 'crate' : 'barrel', this.put(site, 'barrel', 5.6 * f, W - 2.4, 0, 0.62, 0.62, 0.9));
          if (r.next() < 0.5) this.put(site, 'firering', -0.2 * f, W - 3.0, 0, 1.4, 1.4, 0.25);
          // (version 7: one lay-by in three has a cool box somebody left by the table)
          if (this.cold && (hash2(site.seed, 0xf21d, 9) & 0xff) < 85) this.container(site, 'coolbox', this.put(site, 'tacklebox', 4.0 * f, W - 3.2, -0.2, COOLBOX[0], COOLBOX[1], COOLBOX[2]));
        }
        this.boardAt(site, SIGN.camp);
        break;
      }
      case 'jetty': {
        this.boardAt(site, SIGN.fish);
        this.put(site, 'bench', 2.4 * f, W - 1.6, Math.PI, 1.6, 0.45, 0.45);
        this.container(site, 'crate', this.put(site, 'crate', -3.6 * f, W - 1.7, 0.3, 0.9, 0.7, 0.7));
        if (lake) this.shore(site, lake, f, r);
        break;
      }
      case 'hide': {
        this.boardAt(site, SIGN.game);
        this.put(site, 'rack', 3.2 * f, W - 2.4, 0, 2.4, 0.2, 2.3);
        this.container(site, 'crate', this.put(site, 'crate', -4 * f, W - 2.2, 0.4, 0.9, 0.7, 0.7));
        this.lie(site, 'mat.rope', 1, 4.0 * f, W - 2.0, r);
        this.wood(site, f, r);
        break;
      }
      case 'works': {
        // an old waterworks: a long wall with its pipes at the back of a concrete yard, the pump house,
        // a round tank, pipes on their saddles between them, drums — one with petrol still in it
        site.ground = 1;
        this.boardAt(site, SIGN.works);
        const small = W < 26;
        const wb = W - 1.6;
        this.put(site, 'wallrun', 1.5 * f, wb, 0, small ? 17 : 22, 0.6, 5.2, paint);
        const hb = wb - 5.6;
        const house = this.building(site, -9.5 * f, hb, 0, 6.4, 5.2, 3.3, { roof: 'flat', doorAt: 1.3 * f, doorW: 1.1, windows: [-1.5 * f], windowW: 1.3, sideWindows: true, sign: SIGN.works }, 0);
        const floor: SiteObject = { ...house, h: 0 };
        const wantOutdoorWs = this.v9 && this.shouldHaveOutdoorWorkshop(site);
        let bench: SiteObject | null = null;
        if (this.cold) {
          const pl = new RoomPlanner(6.4, 5.2, {
            doors: [doorZoneHelper({ wall: 'front', pos: 1.3 * f, width: 1.1, roomW: 6.4, roomD: 5.2, hinge: 1 })],
          });
          const bp = pl.placeWall('back', -1.5 * f, 2.2, 0.7) ?? { u: -1.5 * f, v: 1.97, yaw: 0 };
          if (!wantOutdoorWs) bench = this.putIn(site, house, 'workbench', bp.u, bp.v, bp.yaw, 2.2, 0.7, 0.9);
          // Floor roller toolbox clear of workbench & walls (eliminates works workbench/toolbox_top clip)
          const tb = pl.placeWall(f > 0 ? 'left' : 'right', -0.5, 0.8, 0.45);
          if (tb) this.container(site, 'toolbox', this.putIn(site, house, 'toolbox', tb.u, tb.v, tb.yaw, 0.8, 0.45, 0.5));
          const sh = pl.placeWall(f > 0 ? 'right' : 'left', 0.5, 2.2, 0.5);
          if (sh) this.container(site, 'garage', this.putIn(site, house, 'shelf', sh.u, sh.v, sh.yaw, 2.2, 0.5, 2.0));
        } else {
          bench = this.putIn(site, house, 'workbench', -1.6 * f, 2.05, 0, 2.2, 0.7, 0.9);
          this.container(site, 'toolbox', this.putIn(site, house, 'toolbox', -1.9 * f, 2.05, 0, 0.8, 0.45, 0.42, 0, 0.9));
          this.container(site, 'garage', this.putIn(site, house, 'shelf', 2.6 * f, 0.4, quarter(-f), 2.2, 0.5, 2.0));
        }
        if (bench) this.lie(site, pick(['tool.wrench', 'mat.wire', 'mat.tape', 'fluid.coolant']), 1, 0.6, -0.05, r, bench);
        else this.lie(site, pick(['tool.wrench', 'mat.wire', 'mat.tape', 'fluid.coolant']), 1, -1.2 * f, 1.4, r, floor);
        this.lie(site, pick(['mat.scrap', 'mat.rubber', 'fuel.oil']), 1, 0.4 * f, -1.2, r, floor);
        const silo = this.put(site, 'silo', (small ? 7.5 : 9.5) * f, wb - (small ? 6.4 : 7.6), 0, 5.6, 5.6, 5.2 + 1.2 * r.next(), paint);
        this.put(site, 'pipes', (small ? 0.4 : 1.2) * f, wb - 5.4, 0, small ? 6.5 : 8.5, 1.5, 1.05, paint);
        const d1 = this.put(site, 'drum', -4.6 * f, hb + 1.0, 0, 0.6, 0.6, 0.88, 1);
        this.put(site, 'drum', -3.8 * f, hb + 1.5, 0, 0.6, 0.6, 0.88, 3);
        this.put(site, 'drum', -4.1 * f, hb + 0.2, 0, 0.6, 0.6, 0.88, 0);
        this.petrol(site, d1, 6 + 8 * r.next(), 'tank', 0.9);
        this.container(site, 'crate', this.put(site, 'crate', (silo.w / 2 + 6.3) * f, wb - 3.0, 0.3, 0.9, 0.7, 0.7));
        this.container(site, 'crate', this.put(site, 'crate', -13.4 * f, hb - 3.4, -0.2, 0.9, 0.7, 0.7));
        if (r.next() < 0.6) this.container(site, 'barrel', this.put(site, 'barrel', -13.6 * f, hb + 1.6, 0, 0.62, 0.62, 0.9));
        if (r.next() < 0.5) {
          const [t, w, d, h] = this.wreckSize(r);
          if (t !== 3) this.wreck(site, this.put(site, 'wreck', 2.5 * f, 10.5, 0.25 * f + (r.next() - 0.5) * 0.3, w, d, h, t), r);
        }
        this.lie(site, 'mat.scrap', 1 + r.int(3), 4.2 * f, wb - 3.6, r);
        this.litter(site, 2 + r.int(3), ['mat.scrap', 'mat.wire', 'mat.bottle', 'mat.tape', 'mat.plank'], r);
        if (wantOutdoorWs) {
          if (this.placeOutdoorWorkshopAnchor(site)) site.hasWorkshop = true;
          else this.putIn(site, house, 'workbench', -1.5 * f, 1.97, 0, 2.2, 0.7, 0.9);
        }
        break;
      }
      case 'lighthouse': {
        this.boardAt(site, SIGN.light);
        // the keeper's cottage on the levelled ground, its door to the yard
        const hb = W - 4.6;
        const b = this.building(site, -5 * f, hb, 0, 6.6, 5.0, 2.7, { roof: 'gable', doorAt: 1.5 * f, doorW: 0.95, windows: [-1.5 * f], windowW: 1.1, sideWindows: true, porch: 0, porchPosts: false, chimney: true, sign: 0 }, paint);
        const floor: SiteObject = { ...b, h: 0 };
        let desk: SiteObject;
        let bed: SiteObject;
        if (this.cold) {
          const pl = new RoomPlanner(6.6, 5.0, {
            doors: [doorZoneHelper({ wall: 'front', pos: 1.5 * f, width: 0.95, roomW: 6.6, roomD: 5.0, hinge: 1 })],
          });
          const cp = pl.placeWall('back', -2.1 * f, 1.6, 0.5);
          if (cp) this.container(site, 'cupboard', this.putIn(site, b, 'cupboard', cp.u, cp.v, cp.yaw, 1.6, 0.5, 1.9));
          const dp = pl.placeWall('back', 2.2 * f, 1.3, 0.6) ?? { u: 2.2 * f, v: 1.9, yaw: 0 };
          desk = this.putIn(site, b, 'desk', dp.u, dp.v, dp.yaw, 1.3, 0.6, 0.76);
          this.container(site, 'desk', desk);
          const bp = pl.placeWall('front', -1.9 * f, 2.0, 1.0) ?? { u: -1.9 * f, v: -1.7, yaw: Math.PI };
          bed = this.putIn(site, b, 'bed', bp.u, bp.v, bp.yaw, 2.0, 1.0, 0.5);
        } else {
          this.container(site, 'cupboard', this.putIn(site, b, 'cupboard', -2.3 * f, 1.95, 0, 1.6, 0.5, 1.9));
          desk = this.putIn(site, b, 'desk', 2.2 * f, 1.9, 0, 1.3, 0.6, 0.76);
          this.container(site, 'desk', desk);
          bed = this.putIn(site, b, 'bed', -1.9 * f, -1.3, 0, 2.0, 1.0, 0.5);
        }
        this.lie(site, pick(['keep.book', 'keep.map', 'tool.binoculars', 'drink.tea']), 1, 0.2, 0, r, desk);
        this.lie(site, pick(['mat.cloth', 'keep.book', 'mat.yarn']), 1, 0.3, 0.1, r, bed);
        this.lie(site, pick(['mat.bottle', 'mat.cells', 'food.can.beans']), 1, 1.2 * f, -0.6, r, floor);
        this.put(site, 'woodpile', -9.6 * f, hb + 0.4, Math.PI / 2, 2.2, 0.7, 1.0);
        this.container(site, 'barrel', this.put(site, 'barrel', -0.9 * f, hb + 1.2, 0, 0.62, 0.62, 0.9));
        // a bench at the edge of the yard, looking out to sea
        this.put(site, 'bench', 6 * f, W - 1.2, 0, 1.6, 0.45, 0.45);
        this.container(site, 'crate', this.put(site, 'crate', 9.5 * f, W - 2.4, 0.4, 0.9, 0.7, 0.7));
        this.lie(site, 'mat.firewood', 1 + r.int(3), -8.2 * f, hb - 1.4, r);
        this.strand(site, f, r);
        this.litter(site, 1 + r.int(2), ['mat.rope', 'mat.bottle', 'mat.plank'], r);
        break;
      }
      case 'lookout': {
        this.boardAt(site, SIGN.view);
        this.put(site, 'rail', 0, W - 0.7, 0, 2 * L - 6, 0.1, 1.05);
        this.put(site, 'scope', 1.6 * f, W - 1.5, 0, 0.3, 0.3, 1.5);
        this.put(site, 'bench', -5 * f, W - 2.6, Math.PI, 1.6, 0.45, 0.45);
        this.put(site, 'bench', 6 * f, W - 2.6, Math.PI, 1.6, 0.45, 0.45);
        const t1 = this.put(site, 'table', -1.5 * f, W - 5.2, 0.15, 1.8, 1.6, 0.75);
        if (r.next() < 0.6) this.lie(site, pick(['keep.photo', 'keep.map', 'mat.bottle']), 1, 0.3, 0, r, t1);
        this.container(site, 'crate', this.put(site, 'crate', -8.2 * f, W - 2.4, 0.5, 0.9, 0.7, 0.7));
        break;
      }
      default:
        break;
    }
    // (version 7, docs/V3/plan/finish.md §八 1: 房子后面荒了的菜地 — the bed of the garden behind a house of ours still has
    // two to four things coming up in it; its own dice, laid after all the rest: the place's other things as they were)
    const bed = this.cold && site.kind === 'house' ? site.objects.find((o) => o.kind === 'patch') : undefined;
    if (bed) {
      const pr = new Rng(hash2(site.seed, 0xf21d, 11));
      for (let i = 0, n = 2 + pr.int(3); i < n; i++) this.lie(site, 'plot.bed', 1, (pr.next() - 0.5) * (bed.w - 0.8), (pr.next() - 0.5) * (bed.d - 0.6), pr, bed);
      // (… and, two houses in five, a packet of seeds left on its mailbox: §八 2 种子在信箱里)
      const box = site.objects.find((o) => o.kind === 'mailbox');
      if (box && pr.next() < 0.4) this.lie(site, 'plot.seeds', 1, 0, 0, pr, box);
    }
    if (site.kind === 'station' || site.kind === 'garage' || site.kind === 'shop') this.boardAt(site, site.kind === 'station' ? SIGN.fuel : site.kind === 'garage' ? SIGN.wrench : SIGN.shop);
    else if (site.kind === 'house') this.boardAt(site, SIGN.house);
  }

  /** the water's edge below a lay-by: a jetty out over it (or a hut on the ice), a boat, a drying rack */
  private shore(site: Site, waterObj: Lake | Stream | River, f: number, r: Rng): void {
    const tp = this.tp;
    const world = this.world;
    const wantWkind = waterObj.kind === 'lake' ? 1 : 2;
    if (this.v10) {
      const sampleWater = (a: number, b: number): { ok: boolean; depth: number; wl: number } => {
        world.shape(site.x + site.e1x * a + site.e2x * b, site.z + site.e1z * a + site.e2z * b, tp);
        const ok = tp.wkind === wantWkind && Number.isFinite(tp.wl);
        return { ok, depth: ok ? tp.wl - tp.bed : -1, wl: tp.wl };
      };
      type JettyPick = { aRoot: number; bRoot: number; turn: number; len: number; tipDepth: number; level: number; score: number };
      const evalJetty = (aRoot: number, bRoot: number, turn: number, len: number): JettyPick | null => {
        const ca = Math.cos(turn);
        const sa = Math.sin(turn);
        // root must anchor on dry bank so players can walk onto the deck and standOf() selects the water end
        const rootBack = sampleWater(aRoot - ca * 0.6, bRoot - sa * 0.6);
        if (rootBack.depth > 0.25) return null;
        const farBack = sampleWater(aRoot - ca * 2.3, bRoot - sa * 2.3);
        const tip = sampleWater(aRoot + ca * len, bRoot + sa * len);
        if (!tip.ok || tip.depth < 0.35) return null;
        const p2 = sampleWater(aRoot + ca * (len + 2.3), bRoot + sa * (len + 2.3));
        const p3 = sampleWater(aRoot + ca * (len + 3), bRoot + sa * (len + 3));
        const p8 = sampleWater(aRoot + ca * (len + 8), bRoot + sa * (len + 8));
        if (!p2.ok || !p3.ok || !p8.ok || p2.depth < 0.5 || p3.depth < 0.5 || p8.depth < 0.5) return null;
        if (farBack.depth >= p2.depth) return null;
        const p12 = sampleWater(aRoot + ca * (len + 12), bRoot + sa * (len + 12));
        const score = Math.min(p3.depth, p8.depth) + 0.25 * Math.max(0, p12.depth) + 0.08 * Math.min(2.5, tip.depth);
        return { aRoot, bRoot, turn, len, tipDepth: tip.depth, level: p3.wl, score };
      };
      const placeJetty = (pick: JettyPick, boatA: number, boatB: number, boatYaw: number, rackA: number, rackB: number, bootA: number, bootB: number): void => {
        const ca = Math.cos(pick.turn);
        const sa = Math.sin(pick.turn);
        const cx = pick.aRoot + ca * (pick.len / 2);
        const cz = pick.bRoot + sa * (pick.len / 2);
        const jetty = this.put(site, 'jetty', cx, cz, pick.turn, pick.len, 1.8, 0.5 + Math.max(0.4, pick.tipDepth));
        jetty.y = pick.level + 0.5;
        this.container(site, 'tacklebox', this.putIn(site, jetty, 'tacklebox', pick.len * 0.18, 0.55, 0.4, 0.5, 0.3, 0.3));
        this.lie(site, 'bait.worm', 1, -pick.len * 0.2, -0.5, r, { ...jetty, h: 0 });
        if (r.next() < 0.75) this.put(site, 'boat', boatA, boatB, boatYaw, 3.4, 1.3, 0.55, r.int(3));
        const rack = this.put(site, 'rack', rackA, rackB, 0.2, 2.4, 0.2, 1.9, 1);
        this.lie(site, 'mat.bamboo', 1, rack.w * 0.3, 0.3, r, { ...rack, h: 0 });
        if (r.next() < 0.3) this.lie(site, 'junk.boot', 1, bootA, bootB, r);
        const za = pick.aRoot + ca * (pick.len + 4);
        const zb = pick.bRoot + sa * (pick.len + 4);
        site.zoneX = site.x + site.e1x * za + site.e2x * zb;
        site.zoneZ = site.z + site.e1z * za + site.e2z * zb;
        site.zoneR = 22;
      };

      if (waterObj.kind === 'river') {
        const towardRiver = (Math.sign(waterObj.s - site.s) || 1) * site.side;
        let best: JettyPick | null = null;
        let bestShoreA = 0;
        let bestShoreB = site.depth + 12;
        for (const b of [site.depth + 8, site.depth + 14, site.depth + 20, site.depth + 28, site.depth + 36]) {
          let aShore = NaN;
          for (let step = 8; step <= 115; step += 1.0) {
            const a = towardRiver * step;
            world.shape(site.x + site.e1x * a + site.e2x * b, site.z + site.e1z * a + site.e2z * b, tp);
            if (tp.wkind === 2 && tp.wl > tp.bed + 0.03) {
              aShore = a;
              break;
            }
          }
          if (!Number.isFinite(aShore)) continue;
          const aRoot = aShore - towardRiver * 0.9;
          for (const ang of [0, 0.32, 0.55, 0.85, -0.32, -0.55]) {
            const turn = towardRiver > 0 ? ang : Math.PI - ang;
            for (const len of [6.5, 8.0]) {
              const cand = evalJetty(aRoot, b, turn, len);
              if (cand && (!best || cand.score > best.score)) {
                best = cand;
                bestShoreA = aShore;
                bestShoreB = b;
              }
            }
          }
        }
        if (!best) return;
        const riverYaw = towardRiver > 0 ? 0 : Math.PI;
        placeJetty(best, bestShoreA - towardRiver * 2.4, bestShoreB + 4.6 * f, riverYaw + 0.5 * f, bestShoreA - towardRiver * 3.6, bestShoreB - 4.2 * f, bestShoreA - towardRiver * 1.4, bestShoreB + 2.2 * f);
        return;
      }

      if (waterObj.kind === 'stream') {
        let best: JettyPick | null = null;
        let bestAj = -1.5 * f;
        let bestBs = site.depth + 8;
        for (const aj of [-1.5 * f, 4 * f, -6 * f, 10 * f, -10 * f]) {
          let bs = -1;
          for (let b = site.depth; b < site.depth + 135; b += 0.5) {
            world.shape(site.x + site.e1x * aj + site.e2x * b, site.z + site.e1z * aj + site.e2z * b, tp);
            if (tp.wkind === 2 && tp.wl > tp.bed + 0.03) {
              bs = b;
              break;
            }
          }
          if (bs < 0) continue;
          // angle the jetty along the narrow stream channel so cast lines stay in deep flowing water instead of the opposite bank
          for (const ang of [0.28, 0.38, 0.50, 0.65, Math.PI / 2]) {
            const turns = ang === Math.PI / 2 ? [ang] : [ang, Math.PI - ang];
            for (const turn of turns) {
              for (const len of [6.5, 8.0]) {
                const cand = evalJetty(aj, bs - 0.8, turn, len);
                if (cand && (!best || cand.score > best.score)) {
                  best = cand;
                  bestAj = aj;
                  bestBs = bs;
                }
              }
            }
          }
        }
        if (!best) return;
        const alongDir = Math.cos(best.turn) >= 0 ? 1 : -1;
        placeJetty(best, bestAj - alongDir * 4.6, bestBs - 2.4, Math.PI / 2 + 0.5 * alongDir, bestAj + alongDir * 4.2, bestBs - 3.6, bestAj - alongDir * 2.2, bestBs - 1.2);
        return;
      }

      // v10 Lake (open water): verify fishable depth past jetty tip; search nearby shore offsets/angles if default hits a shallow cove
      if (waterObj.frozen <= 0.5) {
        let best: JettyPick | null = null;
        let bestAj = -1.5 * f;
        let bestBs = site.depth + 8;
        // Try default straight-out jetty first
        const defAj = -1.5 * f;
        let defBs = -1;
        for (let b = site.depth; b < site.depth + 135; b += 0.5) {
          world.shape(site.x + site.e1x * defAj + site.e2x * b, site.z + site.e1z * defAj + site.e2z * b, tp);
          if (tp.wkind === 1 && tp.wl > tp.bed + 0.03) {
            defBs = b;
            break;
          }
        }
        if (defBs >= 0) {
          let defLen = 7;
          for (; defLen < 13; defLen += 0.5) {
            const b = defBs + defLen - 1;
            world.shape(site.x + site.e1x * defAj + site.e2x * b, site.z + site.e1z * defAj + site.e2z * b, tp);
            if (tp.wl - tp.bed > 1.5) break;
          }
          const defCand = evalJetty(defAj, defBs - 1, Math.PI / 2, defLen);
          if (defCand) {
            placeJetty(defCand, defAj + 4.6 * f, defBs - 2.4, Math.PI / 2 + 0.5 * f, defAj - 4.2 * f, defBs - 3.6, defAj + 2.2 * f, defBs - 1.2);
            return;
          }
        }
        for (const aj of [-1.5 * f, 0, 4 * f, -5 * f, 8 * f, -8 * f, 12 * f, -12 * f]) {
          let bs = -1;
          for (let b = site.depth; b < site.depth + 135; b += 0.5) {
            world.shape(site.x + site.e1x * aj + site.e2x * b, site.z + site.e1z * aj + site.e2z * b, tp);
            if (tp.wkind === 1 && tp.wl > tp.bed + 0.03) {
              bs = b;
              break;
            }
          }
          if (bs < 0) continue;
          for (const turn of [Math.PI / 2, Math.PI / 2 + 0.35, Math.PI / 2 - 0.35, Math.PI / 2 + 0.65, Math.PI / 2 - 0.65]) {
            for (const len of [5.5, 7, 10, 13]) {
              const cand = evalJetty(aj, bs - 1, turn, len);
              if (cand && (!best || cand.score > best.score)) {
                best = cand;
                bestAj = aj;
                bestBs = bs;
              }
            }
          }
        }
        if (best) {
          placeJetty(best, bestAj + 4.6 * f, bestBs - 2.4, Math.PI / 2 + 0.5 * f, bestAj - 4.2 * f, bestBs - 3.6, bestAj + 2.2 * f, bestBs - 1.2);
          return;
        }
        // If no deep spot found even after searching, do not place an unfishable jetty on a dry peninsula
        return;
      }
    }

    if (waterObj.kind === 'river') return;
    const aj = -1.5 * f;
    // walk out from the lay-by until the water begins
    let bs = -1;
    for (let b = site.depth; b < site.depth + 110; b += 0.5) {
      world.shape(site.x + site.e1x * aj + site.e2x * b, site.z + site.e1z * aj + site.e2z * b, tp);
      if (tp.wkind === wantWkind && tp.wl > tp.bed + 0.03) {
        bs = b;
        break;
      }
    }
    if (bs < 0) return;
    const level = tp.wl;
    const turn = Math.PI / 2;
    if (waterObj.frozen > 0.5) {
      // on the ice: a hut over a hole
      const hut = this.put(site, 'building', aj, bs + 13, 0, 2.3, 2.3, 2.0, 5);
      hut.y = level + 0.02;
      hut.b = { roof: 'mono', doorAt: 0, doorW: 0.8, gate: false, windows: [], windowW: 0.6, sideWindows: true, porch: 0, porchPosts: false, chimney: true, sign: 0 };
      const hole = this.putIn(site, hut, 'icehole', 0, 0.2, 0, 0.6, 0.6, 0.02);
      if (this.cold) {
        const pl = new RoomPlanner(2.3, 2.3, {
          wallT: 0.24,
          wallPad: 0.04,
          minGap: 0.08,
          walkwayW: 0.6,
          doors: [doorZoneHelper({ wall: 'front', pos: 0, width: 0.8, roomW: 2.3, roomD: 2.3, hinge: 1 })],
        });
        pl.reserve(aabb2(0, 0.2, 0.32, 0.32));
        const tp = pl.placeWall('back', 0.55, 0.5, 0.3) ?? { u: 0.55, v: 0.7, yaw: 0 };
        this.container(site, 'tacklebox', this.putIn(site, hut, 'tacklebox', tp.u, tp.v, tp.yaw, 0.5, 0.3, 0.3));
      } else {
        this.container(site, 'tacklebox', this.putIn(site, hut, 'tacklebox', 0.7, 0.75, 0.3, 0.5, 0.3, 0.3));
      }
      site.zoneX = hole.x;
      site.zoneZ = hole.z;
      site.zoneR = 6;
      return;
    }
    // the jetty runs out until the water is deep enough to fish, 13 m at most
    let len = 7;
    for (; len < 13; len += 0.5) {
      const b = bs + len - 1;
      world.shape(site.x + site.e1x * aj + site.e2x * b, site.z + site.e1z * aj + site.e2z * b, tp);
      if (tp.wl - tp.bed > 1.5) break;
    }
    const jetty = this.put(site, 'jetty', aj, bs - 1 + len / 2, turn, len, 1.8, 0.5 + Math.max(0.4, tp.wl - tp.bed));
    jetty.y = level + 0.5;
    this.container(site, 'tacklebox', this.putIn(site, jetty, 'tacklebox', len * 0.18, 0.55, 0.4, 0.5, 0.3, 0.3));
    this.lie(site, 'bait.worm', 1, -len * 0.2, -0.5, r, { ...jetty, h: 0 });
    if (r.next() < 0.75) this.put(site, 'boat', aj + 4.6 * f, bs - 2.4, turn + 0.5 * f, 3.4, 1.3, 0.55, r.int(3));
    const rack = this.put(site, 'rack', aj - 4.2 * f, bs - 3.6, 0.2, 2.4, 0.2, 1.9, 1);
    this.lie(site, 'mat.bamboo', 1, rack.w * 0.3, 0.3, r, { ...rack, h: 0 });
    if (r.next() < 0.3) this.lie(site, 'junk.boot', 1, aj + 2.2 * f, bs - 1.2, r);
    site.zoneX = site.x + site.e1x * aj + site.e2x * (bs + len + 4);
    site.zoneZ = site.z + site.e1z * aj + site.e2z * (bs + len + 4);
    site.zoneR = 22;
  }

  /**
   * The sea's edge below a lighthouse yard: the tower on the last of the land above the beach, a long
   * pier out over the shelf to where the water is deep enough to fish, a boat drawn up on the sand.
   */
  private strand(site: Site, f: number, r: Rng): void {
    const tp = this.tp;
    const world = this.world;
    const at = (a: number, b: number): TerrainPoint => {
      world.shape(site.x + site.e1x * a + site.e2x * b, site.z + site.e1z * a + site.e2z * b, tp);
      return tp;
    };
    // walk out from the yard until the water begins
    const ap = -7 * f;
    let bs = -1;
    for (let b = site.depth; b < site.depth + 200; b += 0.5) {
      if (at(ap, b).wkind === 3 && tp.wl > tp.bed + 0.03) {
        bs = b;
        break;
      }
    }
    if (bs < 0) return;
    const level = tp.wl;
    // the tower: off to one side of the yard, on the slope well above the tide
    // — of a few spots, the one where the ground falls least under its foot
    const bt = Math.max(site.depth + 9, Math.min(bs - 34, site.depth + 46));
    let ta = 11 * f;
    let tb = bt;
    let top = 0;
    let least = Infinity;
    if (this.v10) {
      const diag = 4 * Math.SQRT1_2;
      const dirs8: readonly (readonly [number, number])[] = [
        [4, 0], [-4, 0], [0, 4], [0, -4],
        [diag, diag], [diag, -diag], [-diag, diag], [-diag, -diag],
      ];
      const bCands = [bt, bt - 9, bt + 9, bt - 18, bt - 27, site.depth + 8, site.depth + 4, site.depth + 1, site.depth - 2.0, site.depth - 3.8, site.depth - 5.5, PAD_FROM + 2.6];
      const aCands = [11 * f, 14 * f, 8.5 * f, 12.5 * f, 15.5 * f, 6 * f, 3.2 * f, 2.0 * f, 9.5 * f];
      const safeD4 = E2_MAX_DROP_4M * 0.90;
      for (const b of bCands) {
        if (b < PAD_FROM + 2.4 || b > bs - 20) continue;
        const onYard = b < site.depth + 3.2;
        for (const a of aCands) {
          if (onYard && Math.abs(a) > site.halfL - 2.0) continue;
          const x = site.x + site.e1x * a + site.e2x * b;
          const z = site.z + site.e1z * a + site.e2z * b;
          if (onYard) {
            let blocked = false;
            for (const o of site.objects) {
              const oc = Math.cos(o.yaw);
              const os = Math.sin(o.yaw);
              const lu = (x - o.x) * oc + (z - o.z) * os;
              const lv = -(x - o.x) * os + (z - o.z) * oc;
              const pad = o.kind === 'building' ? 0.9 : 0.35;
              if (Math.abs(lu) < 2.6 + o.w / 2 + pad && Math.abs(lv) < 2.6 + o.d / 2 + pad) {
                blocked = true;
                break;
              }
            }
            if (blocked) continue;
          }
          let lo = Infinity;
          let hi = -Infinity;
          let wet = false;
          for (const [u, v] of [[0, 0], [-2.7, 0], [2.7, 0], [0, -2.7], [0, 2.7]] as const) {
            const px = site.x + site.e1x * (a + u) + site.e2x * (b + v);
            const pz = site.z + site.e1z * (a + u) + site.e2z * (b + v);
            world.shape(px, pz, tp);
            if (tp.wkind === 3 && tp.wl > tp.bed - 0.5) {
              wet = true;
              break;
            }
            const g = tp.h;
            if (g < lo) lo = g;
            if (g > hi) hi = g;
          }
          if (wet || lo < level + 2.4) continue;
          const h0 = this.groundAt(x, z);
          let maxD4 = 0;
          for (const [du, dv] of dirs8) {
            const px = site.x + site.e1x * (a + du) + site.e2x * (b + dv);
            const pz = site.z + site.e1z * (a + du) + site.e2z * (b + dv);
            const d = Math.abs(this.groundAt(px, pz) - h0);
            if (d > maxD4) maxD4 = d;
          }
          const e2Pen = maxD4 > safeD4 ? 100 + (maxD4 - safeD4) * 20 : 0;
          const score = e2Pen + maxD4 * 2.5 + (hi - lo) + 0.015 * Math.abs(b - bt);
          if (score < least - 0.05) {
            least = score;
            ta = a;
            tb = b;
            top = hi;
          }
        }
      }
    } else {
      for (const b of [bt, bt - 9, bt + 9, bt - 18, bt - 27, site.depth + 8]) {
        if (b < site.depth + 7 || b > bs - 22) continue;
        for (const a of [11 * f, 15 * f, 7 * f]) {
          let lo = Infinity;
          let hi = -Infinity;
          for (const [u, v] of [[0, 0], [-2.7, 0], [2.7, 0], [0, -2.7], [0, 2.7]] as const) {
            const g = at(a + u, b + v).bed;
            if (g < lo) lo = g;
            if (g > hi) hi = g;
          }
          // (never on the beach itself: the foot well above the tide)
          if (lo < level + 2.4) continue;
          // (it belongs out towards the water: a spot back by the yard has to be a good deal flatter to win)
          const score = hi - lo + 0.03 * Math.abs(b - bt);
          if (score < least - 0.15) {
            least = score;
            ta = a;
            tb = b;
            top = hi;
          }
        }
      }
    }
    const tower = this.put(site, 'lighthouse', ta, tb, 0, 5.2, 5.2, 19 + 4 * r.next(), r.int(4));
    // (its foot is level with the highest ground under it; the plinth takes up the fall of the slope)
    tower.y = (least < Infinity ? top : tower.y) + 0.12;
    // the pier: out until the water is deep enough, 30 m at most (v10: up to 40 m on shallow shelves so d3 & d8 >= 0.5 m)
    let len = 14;
    const maxPier = this.v10 ? 40 : 30;
    for (; len < maxPier; len += 0.5) {
      const tipDepth = at(ap, bs + len - 1).wl - tp.bed;
      if (tipDepth > 1.4 && (!this.v10 || (at(ap, bs + len + 2).wl - tp.bed >= 0.5 && at(ap, bs + len + 7).wl - tp.bed >= 0.5))) break;
    }
    const pier = this.put(site, 'jetty', ap, bs - 1.5 + len / 2, Math.PI / 2, len, 2.1, 0.8 + Math.max(0.5, tp.wl - tp.bed), 1);
    pier.y = level + 0.8;
    this.container(site, 'tacklebox', this.putIn(site, pier, 'tacklebox', len * 0.3, 0.6, 0.4, 0.5, 0.3, 0.3));
    this.lie(site, 'bait.worm', 1, len * 0.12, -0.55, r, { ...pier, h: 0 });
    this.put(site, 'boat', ap + 5.2 * f, bs - 3.2, Math.PI / 2 + 0.45 * f, 3.4, 1.3, 0.55, r.int(3));
    if (r.next() < 0.7) this.put(site, 'boat', ap + 9.4 * f, bs - 4.4, Math.PI / 2 - 0.3 * f, 3.4, 1.3, 0.55, r.int(3));
    const rack = this.put(site, 'rack', ap - 4.6 * f, bs - 5.2, 0.2, 2.4, 0.2, 1.9, 1);
    this.lie(site, 'mat.rope', 1, rack.w * 0.3, 0.3, r, { ...rack, h: 0 });
    site.zoneX = site.x + site.e1x * ap + site.e2x * (bs + len + 5);
    site.zoneZ = site.z + site.e1z * ap + site.e2z * (bs + len + 5);
    site.zoneR = 26;
  }

  /** a hunter's stand out beyond a lay-by, and a salt lick further on for it to look at */
  private wood(site: Site, f: number, r: Rng): void {
    const tp = this.tp;
    const world = this.world;
    // E2 (v10): 0.85 * 0.6 m = 0.51 m on 8 site-aligned rays guarantees <= 0.6 m across all 360-degree headings
    const maxDrop = this.v10 ? E2_MAX_DROP_4M * 0.85 : 1.5;
    const diag = 4 * Math.SQRT1_2;
    const level = (a: number, b: number): boolean => {
      const x = site.x + site.e1x * a + site.e2x * b;
      const z = site.z + site.e1z * a + site.e2z * b;
      world.shape(x, z, tp);
      if (tp.wl > -1e8 && tp.wl > tp.bed - 0.4) return false;
      const h0 = this.v10 ? tp.h : tp.bed;
      world.shape(x + site.e2x * 4, z + site.e2z * 4, tp);
      const d1 = (this.v10 ? tp.h : tp.bed) - h0;
      if (d1 >= maxDrop || d1 <= -maxDrop) return false;
      world.shape(x + site.e1x * 4, z + site.e1z * 4, tp);
      const d2 = (this.v10 ? tp.h : tp.bed) - h0;
      if (d2 >= maxDrop || d2 <= -maxDrop) return false;
      if (this.v10) {
        // E2: check all remaining cardinal & diagonal directions at radius 4 m so elevation drop within 4 m is strictly <= 0.6 m
        const offs: readonly (readonly [number, number])[] = [
          [-site.e2x * 4, -site.e2z * 4],
          [-site.e1x * 4, -site.e1z * 4],
          [(site.e1x + site.e2x) * diag, (site.e1z + site.e2z) * diag],
          [(site.e1x - site.e2x) * diag, (site.e1z - site.e2z) * diag],
          [(-site.e1x + site.e2x) * diag, (-site.e1z + site.e2z) * diag],
          [(-site.e1x - site.e2x) * diag, (-site.e1z - site.e2z) * diag],
        ];
        for (const [dx, dz] of offs) {
          world.shape(x + dx, z + dz, tp);
          const dd = tp.h - h0;
          if (dd >= maxDrop || dd <= -maxDrop) return false;
        }
      }
      return true;
    };
    const dists = this.v10 ? [85, 70, 100, 115, 60, 50, 130] : [85, 70, 100, 115, 60];
    const das = this.v10 ? [0, 18 * f, -18 * f, 34 * f, -34 * f, 50 * f, -50 * f] : [0, 22 * f, -22 * f];
    for (const dist of dists) {
      for (const da of das) {
        if (!level(da, dist)) continue;
        const stand = this.put(site, 'stand', da, dist, 0, 2.6, 2.6, 2.4);
        const bag = this.putIn(site, stand, 'bag', 0.75, 0.7, 0.4, 0.5, 0.4, 0.45, 0, 2.4);
        this.container(site, 'gamebag', bag);
        if (r.next() < 0.5) this.lie(site, 'ammo.bullet', 2, -0.6, 0.6, r, { ...stand, h: 2.4 });
        let lick = stand;
        for (const more of this.v10 ? [42, 32, 54, 26, 62] : [42, 32, 54]) {
          if (!level(da, dist + more)) continue;
          lick = this.put(site, 'trough', da, dist + more, 0.3, 1.6, 0.5, 0.55);
          break;
        }
        site.zoneX = lick === stand ? stand.x + site.e2x * 30 : lick.x;
        site.zoneZ = lick === stand ? stand.z + site.e2z * 30 : lick.z;
        site.zoneR = 90;
        // the deer keep the grass short round the lick: a lawn in the meadow, seen from the stand
        site.bare.push(site.zoneX, site.zoneZ, 19);
        return;
      }
    }
  }

  /**
   * What lies about on the verges of slot k: wrecks and crates, clear of the place if there is
   * one. Each wreck and each heap of crates is a small site of its own, anchored at its road point.
   */
  private makeVerge(k: number, place: Site | null, r: Rng, second: Site | null = null): Site[] {
    const world = this.world;
    const sp = world.spine;
    const tp = this.tp;
    const out: Site[] = [];
    const canyon = world.land.kindOf(k) === 'canyon';
    const diag4 = 4 * Math.SQRT1_2;
    /** a free spot on the verge: null when the dice land on a bridge, in water, on a steep bank, or on the place */
    const spot = (s: number, off: number, strictE2 = true): Site | null => {
      if (place && Math.abs(s - place.s) < place.halfL + 70) return null;
      if (second && Math.abs(s - second.s) < second.halfL + 70) return null;
      world.water.bridgeAt(s - 14, this.br);
      if (this.br.mask > 0) return null;
      world.water.bridgeAt(s + 14, this.br);
      if (this.br.mask > 0) return null;
      if (world.galleries.near(s, 24)) return null;
      if (world.gates.near(s, 20)) return null;
      const side = r.next() < 0.5 ? 1 : -1;
      sp.at(s, st);
      const tx = Math.cos(st.phi);
      const tz = Math.sin(st.phi);
      const nx = -Math.sin(st.phi) * side;
      const nz = Math.cos(st.phi) * side;
      const x = st.x + nx * off;
      const z = st.z + nz * off;
      world.shape(x, z, tp);
      if (tp.wl > -1e8 && tp.wl > tp.bed - 0.3) return null;
      const h0 = tp.h;
      if (this.v10 && strictE2) {
        // E2: verify elevation drop within 4 m in all 8 road-aligned directions is <= 0.88 * 0.6 m (guaranteeing <= 0.6 m in all 360-degree headings)
        const lim = E2_MAX_DROP_4M * 0.88;
        const offs: readonly (readonly [number, number])[] = [
          [nx * 4, nz * 4],
          [-nx * 4, -nz * 4],
          [tx * 4, tz * 4],
          [-tx * 4, -tz * 4],
          [(tx + nx) * diag4, (tz + nz) * diag4],
          [(tx - nx) * diag4, (tz - nz) * diag4],
          [(-tx + nx) * diag4, (-tz + nz) * diag4],
          [(-tx - nx) * diag4, (-tz - nz) * diag4],
        ];
        for (const [dx, dz] of offs) {
          world.shape(x + dx, z + dz, tp);
          if (Math.abs(tp.h - h0) > lim) return null;
        }
      } else {
        world.shape(x + nx * 1.6, z + nz * 1.6, tp);
        const bankLimit = this.v10 ? 0.55 : 0.9;
        if (tp.h - h0 > bankLimit || tp.h - h0 < -bankLimit) return null;
      }
      const site = this.open(k, 'roadside', { s, side, cost: 0 }, 0, 0, 0, r);
      site.id = `site${k}v${out.length}`;
      return site;
    };
    const lo = k * SITE_SLOT + 30;
    const span = SITE_SLOT - 60;
    // ---- wrecks: v1-v9 ~0.82/km (1.02/slot); v10 compressed to ~0.55/km realized total (with E2 4 m slope filter)
    const t = r.next();
    const wrecks = k < 1
      ? 0
      : this.v10
        ? (t < 0.46 ? 0 : t < 0.89 ? 1 : t < 0.99 ? 2 : 3)
        : (t < 0.32 ? 0 : t < 0.72 ? 1 : t < 0.94 ? 2 : 3);
    for (let i = 0; i < wrecks; i++) {
      const [type, w, d, h] = this.wreckSize(r);
      const off = (canyon ? 5.7 : 5.7 + 2.6 * r.next()) + d * 0.5;
      const site = spot(lo + span * r.next(), off);
      const stripped = r.next() < 0.6;
      // most stopped where they were going, some face the way they came, a few lie across
      const u = r.next();
      const turn = u < 0.55 ? (r.next() - 0.5) * 0.3 : u < 0.9 || w > 6 ? Math.PI + (r.next() - 0.5) * 0.3 : 0.9 * (r.next() < 0.5 ? 1 : -1);
      const tyre = r.next() < 0.3;
      if (!site) continue;
      const o = this.put(site, 'wreck', 0, off, turn + (site.side > 0 ? 0 : Math.PI), w, d, h, type + (stripped ? 8 : 0));
      this.wreck(site, o, r);
      if (tyre && !stripped) this.lie(site, 'tyre.road', 1, w * 0.5 + 1.0, off + 0.4, r);
      this.finish(site);
      out.push(site);
    }
    // ---- crates: something fell off, or was set down and never fetched; the first heap is right by the start
    const heaps = k === 0 ? 1 : r.next() < 0.36 ? 1 : 0;
    for (let i = 0; i < heaps; i++) {
      // (just off the shoulder, where the grass is thin and a driver sees them)
      const off = canyon ? 5.5 : 5.5 + 1.1 * r.next();
      const site = spot(k === 0 ? 260 + 160 * r.next() : lo + span * r.next(), off, k > 0);
      if (!site) continue;
      const n = 1 + r.int(3);
      for (let j = 0; j < n; j++) {
        const barrel = r.next() < 0.25;
        const a = (j - (n - 1) / 2) * 1.25 + (r.next() - 0.5) * 0.4;
        const o = this.put(site, barrel ? 'barrel' : 'crate', a, off + r.next() * 0.9, (r.next() - 0.5) * 1.2, barrel ? 0.62 : 0.9, barrel ? 0.62 : 0.7, barrel ? 0.9 : 0.7, r.int(3));
        this.container(site, barrel ? 'barrel' : 'crate', o);
      }
      this.finish(site);
      out.push(site);
    }
    return out;
  }

  // ------------------------------------------------------------------------------------------ what cannot be walked through

  private solid(site: Site, o: SiteObject, u: number, v: number, hx: number, hz: number, y0: number, y1: number, floor = false, turn = 0): void {
    const c = Math.cos(o.yaw);
    const s = Math.sin(o.yaw);
    const sd = new Solid().set(o.x + c * u - s * v, o.z + s * u + c * v, hx, hz, o.yaw + turn, y0, y1, floor, `${site.id}:${o.kind}`);
    sd.ref = site.objects.indexOf(o);
    site.solids.push(sd);
  }

  /**
   * A car ran into something light (the vehicle decides what is light: a crate, a barrel, a board, a
   * fence): it is shoved along the way the car was going and comes to rest askew — or flat, if it
   * stood on a post. Returns the site it belongs to (to be drawn again), or null if the solid is no
   * object of a site's.
   */
  knock(solid: Solid, vx: number, vz: number, speed: number): Site | null {
    const cut = solid.tag.indexOf(':');
    const site = cut > 0 ? this.byId.get(solid.tag.slice(0, cut)) : undefined;
    const o = site ? site.objects[solid.ref] : undefined;
    if (!site || !o || o.kind === 'building' || o.kind === 'wreck' || o.kind === 'prefab') return null;
    const v = Math.hypot(vx, vz) || 1;
    const far = Math.min(4, Math.max(0.6, 0.4 + speed * 0.2));
    const h = hash2(site.seed, solid.ref, 0x60c + site.version);
    o.x += (vx / v) * far;
    o.z += (vz / v) * far;
    o.y = this.groundAt(o.x, o.z);
    o.yaw += (((h & 0xff) / 255) - 0.5) * 1.4;
    // what stood on a post or on edge goes over; a barrel ends on its side; a crate only slides
    if (o.kind === 'board' || o.kind === 'mailbox' || o.kind === 'fence' || o.kind === 'rail' || o.kind === 'barrel' || o.kind === 'drum') o.roll = (h & 0x100 ? 1 : -1) * 1.5;
    else if (o.kind === 'table' || o.kind === 'bench' || o.kind === 'trolley') o.roll = speed > 6 ? (h & 0x100 ? 1 : -1) * 1.5 : 0;
    for (const c of site.containers) {
      if (c.obj !== solid.ref) continue;
      c.x = o.x;
      c.y = o.y;
      c.z = o.z;
      c.yaw = o.yaw;
    }
    site.solids.length = 0;
    site.bare.length = 0;
    this.finish(site);
    site.version++;
    return site;
  }

  private finish(site: Site): void {
    let reach = 0;
    for (const o of site.objects) {
      const far = Math.hypot(o.x - site.x, o.z - site.z) + Math.hypot(o.w, o.d) * 0.5 + 1;
      if (far > reach) reach = far;
      // low things out in the meadow would be lost in the grass: it is trodden short round them
      if (o.kind !== 'wreck' && o.kind !== 'building' && o.kind !== 'prefab' && o.h < 1.4 || o.kind === 'stand' || o.kind === 'lighthouse') site.bare.push(o.x, o.z, Math.max(o.w, o.d) / 2 + (o.kind === 'stand' || o.kind === 'lighthouse' ? 2.4 : 0.9));
      // (what a car has laid flat keeps nobody out any more)
      if (o.kind !== 'wreck' && (o.roll > 1 || o.roll < -1)) continue;
      const y = o.y;
      const box = (h = o.h): void => this.solid(site, o, 0, 0, o.w / 2, o.d / 2, y - 0.3, y + h);
      const post = (u: number, v: number, rad: number, h: number): void => this.solid(site, o, u, v, rad, 0, y - 0.3, y + h);
      switch (o.kind) {
        case 'prefab': {
          // (its walls, floor, steps and fixtures as its card has them, from its floor's level)
          const card = prefabCard(site.prefab);
          if (card) for (const sd of card.solids) this.solid(site, o, sd.u, sd.v, sd.hx, sd.hz, y + sd.y0, y + sd.y1, !!sd.floor, sd.turn ?? 0);
          break;
        }
        case 'building': {
          const b = o.b!;
          const t = 0.24;
          const w2 = o.w / 2;
          const d2 = o.d / 2;
          // the floor (a step up from the ground), then the walls, the front one in two parts about its opening
          this.solid(site, o, 0, 0, w2, d2, y - 1.4, y, true);
          const l = b.doorAt - b.doorW / 2;
          const rr = b.doorAt + b.doorW / 2;
          if (l > -w2 + 0.05) this.solid(site, o, (-w2 + l) / 2, -d2 + t / 2, (l + w2) / 2, t / 2, y - 0.3, y + o.h);
          if (rr < w2 - 0.05) this.solid(site, o, (rr + w2) / 2, -d2 + t / 2, (w2 - rr) / 2, t / 2, y - 0.3, y + o.h);
          this.solid(site, o, 0, d2 - t / 2, w2, t / 2, y - 0.3, y + o.h);
          this.solid(site, o, -w2 + t / 2, 0, t / 2, d2, y - 0.3, y + o.h);
          this.solid(site, o, w2 - t / 2, 0, t / 2, d2, y - 0.3, y + o.h);
          if (b.porch > 0 && b.porchPosts) {
            post(-w2 + 0.3, -d2 - b.porch + 0.15, 0.09, o.h);
            post(w2 - 0.3, -d2 - b.porch + 0.15, 0.09, o.h);
          }
          break;
        }
        case 'canopy':
          for (const su of [-1, 1]) for (const sv of [-1, 1]) post(su * (o.w / 2 - 0.6), sv * (o.d / 2 - 0.6), 0.15, o.h);
          break;
        case 'shelter':
          this.solid(site, o, 0, o.d / 2 - 0.08, o.w / 2, 0.08, y - 0.3, y + o.h);
          post(-o.w / 2 + 0.1, -o.d / 2 + 0.1, 0.08, o.h);
          post(o.w / 2 - 0.1, -o.d / 2 + 0.1, 0.08, o.h);
          break;
        case 'signpole':
        case 'mailbox':
        case 'scope':
          post(0, 0, o.kind === 'signpole' ? 0.16 : 0.1, o.h);
          break;
        case 'board':
        case 'rack':
        case 'line':
          post(-o.w / 2 + 0.06, 0, 0.06, o.h);
          post(o.w / 2 - 0.06, 0, 0.06, o.h);
          break;
        case 'lift':
          post(-o.w / 2 + 0.15, 0, 0.14, o.h);
          post(o.w / 2 - 0.15, 0, 0.14, o.h);
          break;
        case 'barrel':
        case 'drum':
        case 'tyres':
        case 'silo':
          post(0, 0, o.w / 2, o.h);
          break;
        case 'wallrun':
          // (the wall and the buttresses and pipes on its face: nothing passes)
          this.solid(site, o, 0, -0.45, o.w / 2, 0.75, y - 0.3, y + o.h);
          break;
        case 'tank':
          box();
          break;
        case 'lighthouse':
          // (the plinth and the foot of the tower: round, and nobody gets in)
          post(0, 0, o.w / 2 + 0.25, o.h);
          break;
        case 'jetty':
          // a deck to walk on, from the bank out over the water
          this.solid(site, o, 0, 0, o.w / 2, o.d / 2, y - 0.2, y, true);
          break;
        case 'stand': {
          // a deck on legs, railed on three sides, with stairs up the front
          const deck = y + o.h;
          this.solid(site, o, 0, 0, o.w / 2, o.d / 2, deck - 0.15, deck, true);
          this.solid(site, o, 0, o.d / 2 - 0.05, o.w / 2, 0.05, deck, deck + 1.0);
          this.solid(site, o, -o.w / 2 + 0.05, 0, 0.05, o.d / 2, deck, deck + 1.0);
          this.solid(site, o, o.w / 2 - 0.05, 0, 0.05, o.d / 2, deck, deck + 1.0);
          const steps = Math.ceil(o.h / 0.24);
          // (v7, Pillar 2: fix mirrored stair solid sign so steps align with stand.glb's +u stairs instead of floating on -u,
          // and extend 3 downward apron steps so FootWalker mounts cleanly even when meadow terrain dips under the base)
          const stairU = this.cold ? o.w / 2 - 0.5 : -o.w / 2 + 0.5;
          const iStart = this.cold ? -2 : 1;
          for (let i = iStart; i < steps; i++) {
            const top = y + (o.h * i) / steps;
            this.solid(site, o, stairU, -o.d / 2 - (steps - i) * 0.28 + 0.14, 0.5, 0.14, top - 0.12, top, true);
          }
          for (const su of [-1, 1]) for (const sv of [-1, 1]) post(su * (o.w / 2 - 0.12), sv * (o.d / 2 - 0.12), 0.07, o.h);
          break;
        }
        case 'fence':
          // (v7+: cap jumpable wooden fence solid height without altering frozen v1/v2 golden worlds)
          this.solid(site, o, 0, 0, o.w / 2, 0.06, y - 0.3, y + (this.cold ? Math.min(o.h, 0.62) : o.h));
          break;
        case 'rail':
          this.solid(site, o, 0, 0, o.w / 2, 0.06, y - 0.3, y + o.h);
          break;
        case 'shelf': {
          if (this.world.rules.version >= 7) {
            // Layered shelf slabs + slim corner uprights so loot sits inside without solid-box ejection and players can restock shelves.
            const boards = shelfBoards(o.h);
            for (let i = 0; i < boards.length; i++) {
              const top = y + boards[i];
              this.solid(site, o, 0, 0, o.w / 2, o.d / 2, top - 0.03, top);
            }
            for (const su of [-1, 1]) {
              for (const sv of [-1, 1]) {
                post(su * Math.max(0.05, o.w / 2 - 0.04), sv * Math.max(0.04, o.d / 2 - 0.04), 0.035, o.h);
              }
            }
          } else {
            this.solid(site, o, 0, 0, o.w / 2, o.d / 2, y - 0.3, y + o.h);
          }
          break;
        }
        case 'lid':
        case 'firering':
        case 'patch':
        case 'icehole':
        case 'bag':
        case 'tacklebox':
          break;
        default:
          box();
      }
    }
    site.reach = reach;
  }
}
