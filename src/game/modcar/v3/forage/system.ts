/**
 * The forage system (node W3, docs/V3/nodes/W3-forage.md): what the player finds growing, and the pick.
 *
 * Forage points are computed, never stored: they are the bearing plants of the world's flora field
 * (src/core/v3/forage/field.ts over world.flora), which a world of version 2 has and a world of version 1
 * does not — so there is no foraging in a version 1 world at all. On foot, or in a seat at no more than a
 * walk, the system looks about: after every 6 m moved it asks the field for the bearing plants within 70 m,
 * and three times a second it goes through them and keeps those that show now — not picked and still
 * regrowing, and not out of season (the hour, the hours since rain, the tide: rules.ts forageShows). The
 * points that show are handed to the view (what is drawn of them) and are what the mark finds: within reach
 * each is a device E works at once.
 *
 * A pick (pickResult: the tools in the hotbar and the skill are bonuses) makes the item, hands it to the
 * hands (ModPlayer.receive: onto a stack, into a basket, into a free slot), puts what they do not take down
 * by the feet, remembers the point until it bears again, and says so: the event forage:picked, the
 * compendium and the skill (progress/api.ts), a short sound, one line.
 *
 * What the save keeps (the slice "forage"): the picked points with the day each bears again, the world's
 * second it last rained, and whether the starter kit was given. Nothing else: everything else is the world's.
 *
 * Nothing of the system's own in the three hooks or in `near` allocates (harness/sim/v3_forage_module_cost.test.ts).
 * The field's question does: asked as seldom as this it leaves about 80 bytes for each point it fills, 8 KB
 * for a hundred points, and the land's answer about the water over a plant half a kilobyte. That is why the
 * field is asked once per 6 m walked and not three times a second, why the water's level is kept for each
 * plant of the water, and why the tiles of plants are asked for one at a time beforehand, a tile being a
 * third of a millisecond and more to work out the first time.
 */
import type { SaveSlice } from '../../../../core/kernel/slices';
import type { System } from '../../../../core/kernel/systems';
import { newItem, stackMax } from '../../../../core/modcar/items';
import { ForageField, ForagePoint } from '../../../../core/v3/forage/field';
import { FORAGE_BY_ITEM, FORAGE_KINDS, forageItemId } from '../../../../core/v3/forage/kinds';
import { FIRST_PICK_XP, forageShows, nextLowTide, pickResult, pickSpeedFactor, tideAt, type PickBonus, type PickResult } from '../../../../core/v3/forage/rules';
import { BUFF_WORTH } from '../../../../core/v3/cooking/buffs';
import { ECO_TILE } from '../../../../core/world/ecotope';
import type { FloraField, FloraLayer } from '../../../../core/world/flora';
import { PLANTS } from '../../../../core/world/plants';
import { TerrainPoint, type World } from '../../../../core/world/terrain';
import type { GarageDevice } from '../../garageStub';
import type { ItemCard } from '../../itemInfo';
import type { GameContext } from '../../kernel/context';
import type { InteractSource, PlanPoint } from '../../kernel/interact';
import { announce, gainXp, learn, learnMany, meet, progress } from '../progress/api';
import { BASE_PICK_S, BASKET, FORAGE_DOMAIN, FORAGE_SKILL_ID, HINT_GLOW_M, HINT_M, KNOWN_FROM, PERK_DOUBLE, PERK_GLOW, PERK_STAR, PERK_TWINS, WORDS } from './content';
import { KIND_INDEX, KNOWN, kindsTaughtAt, MISTAKEN, nameNow, pointCard, pointWord, twinKinds, veilOf } from './knowledge';
import { PickedTable } from './picked';
import { E4_SAMPLE_SPECIES, evalFruitSlot, FLOATS, type FruitSlotPose } from './view/families';
import { AIM_OVER_WATER, fillPlantScale } from './view/view';
import type { Text } from '../../../../core/modcar/types';

declare module '../../../../core/kernel/events' {
  interface GameEvents {
    /** a plant was picked: its kind, how many portions of what quality, and the point's key */
    'forage:picked': { readonly kind: string; readonly n: number; readonly q: number; readonly key: number };
  }
}

/** what is drawn of the points that show (view/view.ts in the game; nothing in Node, or a test's own) */
export interface ForageShow {
  /**
   * The points that show now: the first `n` of `points` (the objects are the system's: read them during the
   * call), the height the mark aims at each, where one stands, optionally the picked table for live D1 fruit counts,
   * and optionally pre-populated `[remaining, pickedCount, pickedMask]` triples from `Forage.sift()` (zero-alloc).
   */
  show(
    points: readonly ForagePoint[],
    n: number,
    aimY: Float32Array,
    at: { readonly x: number; readonly y: number; readonly z: number },
    picked?: PickedTable,
    pickState?: Int32Array,
  ): void;
  /** one fruit (or the final fruit) of `point` was picked: shrink that fruit mesh, or the whole point if depleted */
  picked(point: ForagePoint, remaining?: number, slotIndex?: number, speed?: number): void;
  /** optional aim-ray lookup for the nearest unpicked fruit slot on `point` (zero-alloc) */
  nearestFruitSlot?(
    point: ForagePoint,
    pickedMask: number,
    eye: { readonly x: number; readonly y: number; readonly z: number },
    dir: { readonly x: number; readonly y: number; readonly z: number },
    pickedCount?: number,
    baseY?: number,
  ): number;
  /** optional E4 visual redesign toggle for comparison screenshots */
  setE4Visuals?(on: boolean): void;
  /** optional query of live rendered fruit meshes for a point key */
  fruitCountRendered?(key: number): number;
  /** once a frame, the floating origin final: where one stands, how far off a point glints, every point marked */
  update(dt: number, ctx: GameContext, x: number, y: number, z: number, hintM: number, mark: boolean): void;
  /** nothing shows (one drives, the world has no flora) */
  clear(): void;
  dispose(): void;
}

/** how far the system looks (m), how often it goes through what it found (s), how far one moves before it asks the field again (m) */
export const LOOK_M = 70;
const LOOK_S = 1 / 3;
const LOOK_MOVE_M = 6;
/** with the developer's switch on, every point this near is marked (and looked for) */
export const MARK_M = 150;
/** the environment's rain (0 … 1) from which it counts as raining */
const RAINING = 0.12;
/** hours since rain when it has never rained */
const NEVER = 1e6;
/** a tile of plants is asked for at most every so many steps while the tiles about are being worked out */
const WARM_EVERY = 4;
/** how near the robot stands to a point before it picks (m), and how fast it walks (m/s: the walker's own pace) */
const ROBOT_REACH = 1.5;
const ROBOT_SPEED = 1.9;

/** Pre-indexed flat tables for `PLANTS` (9 object shapes > V8's 4-map IC limit) to keep `aimAt()` and `near()` strictly zero-alloc across all biomes. */
const SYS_PLANT_COUNT = PLANTS.length;
const SYS_PLANT_LAYER = new Uint8Array(SYS_PLANT_COUNT); // 0 = ground, 1 = shrub, 2 = tree
const SYS_PLANT_AQUATIC = new Uint8Array(SYS_PLANT_COUNT);
const SYS_PLANT_FLOATS = new Uint8Array(SYS_PLANT_COUNT);
const SYS_PLANT_HEIGHT = new Float64Array(SYS_PLANT_COUNT);
const SYS_PLANT_CROWN = new Float64Array(SYS_PLANT_COUNT);
for (let i = 0; i < SYS_PLANT_COUNT; i++) {
  const pl = PLANTS[i];
  const isGround = pl.layer === 'ground';
  SYS_PLANT_LAYER[i] = isGround ? 0 : pl.layer === 'shrub' ? 1 : 2;
  SYS_PLANT_AQUATIC[i] = pl.aquatic ? 1 : 0;
  SYS_PLANT_FLOATS[i] = isGround && FLOATS.has(pl.model) ? 1 : 0;
  SYS_PLANT_HEIGHT[i] = pl.height;
  SYS_PLANT_CROWN[i] = pl.crown;
}

/** the save's slice */
export interface ForageSaved {
  /** key, day, key, day …: permanently depleted points (D1 writes PERMANENT_DEPLETED; legacy saves may hold regrow days) */
  p: number[];
  /** D1 partial harvest counts: key, pickedCount, key, pickedCount … (absent when none) */
  c?: number[];
  /** D1 partial harvest slot bitmasks: key, pickedMask, key, pickedMask … (absent when none) */
  m?: number[];
  /** the world's second it last rained (absent: it has not) */
  rain?: number;
  /** the starter kit was given */
  kit?: true;
}

/** a point within reach, as the mark finds it: a device E picks at once */
class PointDevice implements GarageDevice {
  id = 'forage:0';
  /** (where it grows: its card whole) */
  readonly ground = true;
  x = 0;
  y = 0;
  z = 0;
  radius = 0.3;
  /** rendered plant base Y (water surface for floating aquatic species, else p.y) */
  baseY = 0;
  /** specific unpicked fruit slot hit by the aim ray (−1: fallback to nearest fruit) */
  hitSlot = -1;
  /** the point it stands for now (null: free) and that point's key */
  point: ForagePoint | null = null;
  key = -1;
  /** it was handed out in the question being answered */
  used = false;

  constructor(private readonly owner: Forage) {}

  get word(): Text {
    return this.point ? pointWord(this.point.kind) : WORDS.pick;
  }

  get card(): ItemCard | undefined {
    return this.point ? pointCard(this.point.kind) : undefined;
  }

  hit(
    ray: {
      readonly origin: { readonly x: number; readonly y: number; readonly z: number };
      readonly direction: { readonly x: number; readonly y: number; readonly z: number };
    },
    reach: number,
  ): number | null {
    return this.owner.hitDevice(this, ray, reach);
  }

  use(): void {
    if (!this.point) return;
    const slot = this.hitSlot;
    this.hitSlot = -1;
    this.owner.pick(this.point, slot);
  }
}

export class Forage implements System<GameContext>, InteractSource {
  readonly id = 'forage';
  readonly budget = { cpuMs: 0.2 };

  private ctx: GameContext | null = null;
  /** the world the field is of (a field is made anew when the world is another) */
  private world: World | null = null;
  private field: ForageField | null = null;
  /** what is drawn: the game's view, a test's own, or nothing */
  view: ForageShow | null = null;
  /** makes the view when the system is set up in a game that draws (index.ts gives it; absent: nothing is drawn) */
  makeView: ((ctx: GameContext) => ForageShow | null) | null = null;

  // ---- what was found
  /** the bearing plants within the look-out's radius of where the field was last asked, and how many */
  private readonly found: ForagePoint[] = [];
  private nFound = 0;
  /** those of them that show now, and for each the height the mark aims at and how big it is to look at */
  private readonly shown: ForagePoint[] = [];
  private nShown = 0;
  private aimY = new Float32Array(64);
  private aimR = new Float32Array(64);
  /** per-shown-point `[remaining, pickedCount, pickedMask]` triples populated during `sift()` (zero-alloc) */
  private shownPick = new Int32Array(64 * 3);
  /** where the field was last asked, with which radius (−1: not yet) */
  private askedX = 0;
  private askedZ = 0;
  private askedR = -1;
  private lookT = 0;
  /** tiles of plants still to be asked for before the field is (layer 0..3 incl. LAYER_BRUSH, tx, tz each), and the range worked out */
  private readonly warmQueue = new Int32Array(3 * 4 * 16);
  private warmLeft = 0;
  private warmStep = 0;
  private wx0 = 1;
  private wx1 = 0;
  private wz0 = 1;
  private wz1 = 0;
  private warmWorld: World | null = null;
  private readonly tp = new TerrainPoint();
  /** the water's surface over each plant of the water met so far, by the point's key */
  private readonly levels = new LevelCache();

  // ---- what is remembered
  readonly picked = new PickedTable();
  /** the world's second it last rained (−1: it has not) */
  private rainS = -1;
  /** the starter kit was given; and it is due: 1 a game began, 2 a game was taken up without it (0: not due) */
  private kit = false;
  private kitDue = 0;

  // ---- the conditions points show under, the dice of a pick: one object each, written into
  private readonly cond = { hour: 12, sinceRainH: NEVER, tide: 0 };
  private readonly bonus = { knife: false, trowel: false, sickle: false, level: 1, double: false, star: false, luckyChance: 0 };
  private readonly result: PickResult = { n: 0, q: 0, xp: 0 };
  /** where one stands (the walker, or the vehicle one sits in) */
  private readonly here = { x: 0, y: 0, z: 0 };
  /** the developer's switch: every point within MARK_M is marked */
  mark = false;

  // ---- the devices handed to the mark
  private readonly devices: PointDevice[] = [];
  /** zero-alloc scratch for direct per-fruit ray hit & nearest-slot tests */
  private readonly slotScratch: FruitSlotPose = {
    kindId: '',
    layer: 'ground',
    on: true,
    plantAcross: 1,
    plantUp: 1,
    size: 1,
    total: 1,
    slot: 0,
    x: 0,
    y: 0,
    z: 0,
    cy: 0,
    yaw: 0,
    across: 0,
    up: 0,
  };
  private readonly pickScratch = new Int32Array(3);

  // ---- the robot forager (for scripts)
  private readonly robot = { on: false, x0: 0, z0: 0, r: 60, seconds: 0, picked: 0, portions: 0, walked: 0, done: false, most: 0, wait: 0 };

  /** how many picks there were since the page opened (the telemetry's) */
  private picks = 0;

  // ---------------------------------------------------------------- the system

  init(ctx: GameContext): void {
    this.ctx = ctx;
    this.reset();
    this.view?.dispose();
    this.view = this.makeView ? this.makeView(ctx) : null;
  }

  /** as a game begins: nothing found, nothing remembered */
  private reset(): void {
    this.world = null;
    this.field = null;
    this.nFound = 0;
    this.nShown = 0;
    this.askedR = -1;
    this.lookT = 0;
    this.warmLeft = 0;
    this.warmWorld = null;
    this.levels.clear();
    this.picked.clear();
    this.rainS = -1;
    this.kit = false;
    this.kitDue = 0;
    this.mark = false;
    this.robot.on = false;
    this.robot.done = false;
    this.robot.wait = 0;
    for (const d of this.devices) {
      d.point = null;
      d.key = -1;
    }
  }

  /** before the player is stepped: the robot, when a script has set it going, walks */
  preStep(dt: number, ctx: GameContext): void {
    if (this.robot.on) this.robotStep(dt, ctx);
  }

  step(dt: number, ctx: GameContext): void {
    if (this.kitDue !== 0 && !ctx.seated) this.giveKit(ctx);
    const world = ctx.world;
    const flora = world ? world.flora : null;
    // Always stream & render wild forage plants even while driving so roadside berry bushes & mushroom clusters are
    // spotted clearly from the cab (only picking interaction in near() is restricted to walking on foot).
    if (!world || !flora) {
      if (this.nShown > 0 || this.nFound > 0 || this.askedR >= 0) this.lookAway();
      return;
    }
    if (world !== this.world) {
      this.world = world;
      this.levels.clear();
      this.field = new ForageField(flora);
      this.askedR = -1;
      this.nFound = 0;
      this.nShown = 0;
    }
    const at = this.whereNow(ctx);
    const r = this.mark ? MARK_M : LOOK_M;
    const dx = at.x - this.askedX;
    const dz = at.z - this.askedZ;
    this.lookT += dt;
    if (this.askedR !== r || dx * dx + dz * dz >= LOOK_MOVE_M * LOOK_MOVE_M) {
      // the field is to be asked again: its tiles first, one at a time
      if (!this.warm(world, flora, at, r)) return;
      this.nFound = this.field!.near(at.x, at.z, r, this.found);
      this.askedX = at.x;
      this.askedZ = at.z;
      this.askedR = r;
      this.lookT = LOOK_S;
    }
    if (this.lookT >= LOOK_S) {
      this.lookT = 0;
      this.sift(ctx, world);
    }
  }

  /** with the floating origin final: whether it rains (this frame's weather), and what is drawn */
  lateUpdate(dt: number, ctx: GameContext): void {
    const weather = ctx.env.state as { rain: number } | undefined;
    if (weather && weather.rain > RAINING) this.rainS = ctx.clock.worldSeconds;
    const view = this.view;
    if (!view) return;
    const at = this.whereNow(ctx);
    view.update(dt, ctx, at.x, at.y, at.z, this.hintM(), this.mark);
  }

  dispose(): void {
    this.view?.dispose();
    this.view = null;
    this.ctx = null;
    this.robot.on = false;
  }

  telemetry(): Record<string, unknown> {
    return {
      found: this.nFound,
      shown: this.nShown,
      picked: this.picked.size,
      picks: this.picks,
      kit: this.kit,
      sinceRainH: this.rainS < 0 ? null : this.sinceRainH(),
      mark: this.mark,
      pickSpeed: this.pickSpeed(),
    };
  }

  // ---------------------------------------------------------------- looking about

  /** where one stands: the walker's feet, or the vehicle one sits in */
  private whereNow(ctx: GameContext): { x: number; y: number; z: number } {
    const v = ctx.seated;
    const at = this.here;
    if (v) {
      at.x = v.sim.px;
      at.y = v.sim.py;
      at.z = v.sim.pz;
    } else {
      const w = ctx.player.walker;
      at.x = w.x;
      at.y = w.y;
      at.z = w.z;
    }
    return at;
  }

  /** how far off a point glints (m) */
  private hintM(): number {
    return progress.hasPerk(PERK_GLOW) ? HINT_GLOW_M : HINT_M;
  }

  private sinceRainH(): number {
    const ctx = this.ctx;
    return this.rainS < 0 || !ctx ? NEVER : Math.max(0, (ctx.clock.worldSeconds - this.rainS) / 3600);
  }

  /** nothing is looked for any more: nothing shows, and the field is asked afresh when one looks again */
  private lookAway(): void {
    this.nShown = 0;
    this.nFound = 0;
    this.askedR = -1;
    this.warmLeft = 0;
    this.freeDevices();
    this.view?.clear();
  }

  /**
   * The tiles of plants within r of (x, z) worked out before the field is asked: true when they all are.
   * A tile not yet asked for is asked for here, one layer of one tile every few steps (the first time a tile
   * is worked out it costs a third of a millisecond and more; the field's question would work out a dozen
   * at once). Tiles of the range that was worked out last are in the flora's cache and are not asked again.
   * (The place comes as an object: two fractions handed to a function are put on the heap.)
   */
  private warm(world: World, flora: FloraField, at: { readonly x: number; readonly z: number }, r: number): boolean {
    const tx0 = Math.floor((at.x - r) / ECO_TILE);
    const tx1 = Math.floor((at.x + r) / ECO_TILE);
    const tz0 = Math.floor((at.z - r) / ECO_TILE);
    const tz1 = Math.floor((at.z + r) / ECO_TILE);
    if (world !== this.warmWorld) {
      this.warmWorld = world;
      this.wx0 = 1;
      this.wx1 = 0;
      this.warmLeft = 0;
    }
    if (this.warmLeft === 0) {
      if (tx0 >= this.wx0 && tx1 <= this.wx1 && tz0 >= this.wz0 && tz1 <= this.wz1) return true;
      // (a range too wide for the queue — nothing asks for one — is left to the field's own question)
      const q = this.warmQueue;
      let n = 0;
      for (let tz = tz0; tz <= tz1; tz++) {
        for (let tx = tx0; tx <= tx1; tx++) {
          if (tx >= this.wx0 && tx <= this.wx1 && tz >= this.wz0 && tz <= this.wz1) continue;
          for (let layer = 0; layer < 4 && n + 3 <= q.length; layer++) {
            q[n++] = layer;
            q[n++] = tx;
            q[n++] = tz;
          }
        }
      }
      this.warmLeft = n;
      this.warmStep = 0;
      if (n === 0) {
        this.setWarm(tx0, tx1, tz0, tz1);
        return true;
      }
    }
    if (this.warmStep-- > 0) return false;
    this.warmStep = WARM_EVERY - 1;
    const q = this.warmQueue;
    const i = this.warmLeft - 3;
    // (asked for in the range as it is NOW: one that has since fallen out of it is passed over)
    if (q[i + 1] >= tx0 && q[i + 1] <= tx1 && q[i + 2] >= tz0 && q[i + 2] <= tz1) flora.tile(q[i] as FloraLayer, q[i + 1], q[i + 2]);
    this.warmLeft = i;
    if (i > 0) return false;
    // (the queue was made for the range of a moment ago: the next step sees whether one has moved on)
    this.setWarm(tx0, tx1, tz0, tz1);
    return false;
  }

  private setWarm(tx0: number, tx1: number, tz0: number, tz1: number): void {
    this.wx0 = tx0;
    this.wx1 = tx1;
    this.wz0 = tz0;
    this.wz1 = tz1;
  }

  /** of the plants found, those that show now: still having remaining fruit (> 0) and in season */
  private sift(ctx: GameContext, world: World): void {
    const c = this.cond;
    c.hour = ctx.clock.hour;
    c.sinceRainH = this.sinceRainH();
    c.tide = tideAt(ctx.clock.worldSeconds);
    const m = this.filterShown(c);
    this.nShown = m;
    if (m > this.aimY.length) {
      this.aimY = new Float32Array(m * 2);
      this.aimR = new Float32Array(m * 2);
    }
    const shown = this.shown;
    for (let i = 0; i < m; i++) this.aimAt(world, shown[i], i);
    this.freeDevices();
    this.view?.show(shown, m, this.aimY, this.whereNow(ctx), this.picked, this.shownPick);
  }

  /** filter `found[0..nFound-1]` into `shown[0..m-1]` and `shownPick[0..m*3-1]` (single PickedTable probe, zero-alloc) */
  private filterShown(c: { readonly hour: number; readonly sinceRainH: number; readonly tide: number }): number {
    const found = this.found;
    const shown = this.shown;
    const picked = this.picked;
    const hasPicked = picked.size > 0;
    const scratch = this.pickScratch;
    let pickState = this.shownPick;
    let m = 0;
    for (let i = 0; i < this.nFound; i++) {
      const p = found[i];
      if (!forageShows(FORAGE_KINDS[p.kind], p.hidden, c)) continue;
      let rem = p.fruits > 1 ? p.fruits | 0 : 1;
      let pickedN = 0;
      let mask = 0;
      if (hasPicked) {
        // D1: single probe gives (remaining, pickedCount, pickedMask) so view.show() never re-probes PickedTable
        rem = picked.stateOf(p, scratch);
        if (rem <= 0) continue;
        pickedN = scratch[1];
        mask = scratch[2];
      }
      if (m < shown.length) shown[m] = p;
      else shown.push(p);
      if (m * 3 + 3 > pickState.length) {
        const next = new Int32Array(Math.max(m * 2, 64) * 3);
        next.set(pickState);
        pickState = this.shownPick = next;
      }
      const po = m * 3;
      pickState[po] = rem;
      pickState[po + 1] = pickedN;
      pickState[po + 2] = mask;
      m++;
    }
    return m;
  }

  /**
   * Where the mark aims at a point, and how big it is to look at: a ground plant at half its height, a bush
   * at the middle of the bush, a tree at head height on its trunk (or, what fell under it, at its foot), a
   * plant of the water at the water's surface.
   */
  private aimAt(world: World, p: ForagePoint, i: number): void {
    const pi = p.plant;
    const layer = SYS_PLANT_LAYER[pi];
    let y = p.y;
    let r: number;
    if (layer === 0) {
      if (SYS_PLANT_AQUATIC[pi] !== 0) {
        // (the water's surface over it: asked of the land once a plant and kept — the land's answer leaves half a
        // kilobyte on the heap, measured, and the list is gone through three times a second)
        let wl = this.levels.get(p.key);
        if (wl !== wl) {
          world.shape(p.x, p.z, this.tp);
          wl = this.tp.wl > y ? this.tp.wl : y;
          this.levels.set(p.key, wl);
        }
        y = wl + AIM_OVER_WATER;
      } else y += Math.min(0.5, Math.max(0.08, SYS_PLANT_HEIGHT[pi] * p.size * 0.6));
      r = Math.min(0.6, Math.max(0.3, SYS_PLANT_CROWN[pi] * p.size * 0.9 + 0.12));
    } else if (layer === 1) {
      y += Math.min(1.5, SYS_PLANT_HEIGHT[pi] * p.size * 0.6);
      r = Math.min(0.9, Math.max(0.4, SYS_PLANT_CROWN[pi] * p.size * 0.75));
    } else if (p.on) {
      y += 1.45;
      r = 0.7;
    } else {
      y += 0.2;
      r = 0.9;
    }
    this.aimY[i] = y;
    this.aimR[i] = r;
  }

  // ---------------------------------------------------------------- the interactable source

  /** the devices no longer stand for any point (the list they pointed into was made again) */
  private freeDevices(): void {
    const ds = this.devices;
    for (let i = 0; i < ds.length; i++) ds[i].point = null;
  }

  /**
   * The points that show within r of `at`, each as a device. The devices are a few kept ones: a point keeps
   * the device it had last frame (its id is built once, when the point comes within reach).
   */
  near(at: PlanPoint, r: number, out: GarageDevice[]): void {
    // Only on-foot players can pick wild forage (driving still renders all plants & roadside clusters clearly)
    if (this.ctx?.seated) return;
    const n = this.nShown;
    if (n === 0) return;
    const ds = this.devices;
    for (let i = 0; i < ds.length; i++) ds[i].used = false;
    const shown = this.shown;
    const x = at.x;
    const z = at.z;
    for (let i = 0; i < n; i++) {
      const p = shown[i];
      const pi = p.plant;
      const dx = p.x - x;
      const dz = p.z - z;
      // Extend broadphase slightly for hanging tree bough fruits (e.g. apple boughs at r=1.44 m)
      const canopyPad = SYS_PLANT_LAYER[pi] === 2 && p.on ? 0.75 : 0;
      const reach = r + this.aimR[i] + canopyPad;
      if (dx > reach || dx < -reach || dz > reach || dz < -reach || dx * dx + dz * dz > reach * reach) continue;
      const d = this.deviceFor(p);
      d.x = p.x;
      d.y = this.aimY[i];
      d.z = p.z;
      d.radius = this.aimR[i];
      d.baseY = SYS_PLANT_FLOATS[pi] !== 0 ? this.aimY[i] - AIM_OVER_WATER + 0.01 : p.y;
      d.hitSlot = -1;
      out.push(d);
    }
  }

  /**
   * Zero-alloc aim-ray intersection for a `PointDevice`: tests each unpicked individual fruit mesh sphere
   * (so aiming directly at a hanging apple, blackberry cluster, or mushroom always hits and plucks that exact
   * fruit!) and falls back to the central plant sphere for forgiving interaction & backward compatibility.
   */
  hitDevice(
    d: PointDevice,
    ray: {
      readonly origin: { readonly x: number; readonly y: number; readonly z: number };
      readonly direction: { readonly x: number; readonly y: number; readonly z: number };
    },
    far: number,
  ): number | null {
    const p = d.point;
    if (!p) return null;
    const rem = this.picked.stateOf(p, this.pickScratch);
    if (rem <= 0) return null;
    const pickedN = this.pickScratch[1];
    const mask = this.pickScratch[2];
    const o = this.ctx?.core?.origin;
    const ox = ray.origin.x + (o ? o.x : 0);
    const oy = ray.origin.y + (o ? o.y : 0);
    const oz = ray.origin.z + (o ? o.z : 0);
    const dx = ray.direction.x;
    const dy = ray.direction.y;
    const dz = ray.direction.z;

    let bestFruitDist = Infinity;
    let bestSlot = -1;
    const total = p.fruits > 1 ? p.fruits | 0 : 1;
    const plant = PLANTS[p.plant];
    const kindId = FORAGE_KINDS[p.kind].id;
    const slotQ = this.slotScratch;
    slotQ.kindId = kindId;
    slotQ.layer = plant.layer;
    slotQ.on = p.on;
    slotQ.size = p.size;
    fillPlantScale(plant, slotQ);
    slotQ.total = total;
    const cs = Math.cos(p.yaw);
    const sn = Math.sin(p.yaw);
    const baseY = d.baseY;

    for (let s = 0; s < total; s++) {
      if (mask > 0) {
        if (s < 30 && (mask & (1 << s)) !== 0) continue;
      } else if (pickedN > 0 && s >= total - pickedN) {
        continue;
      }
      slotQ.slot = s;
      evalFruitSlot(slotQ);
      const wx = p.x + slotQ.x * cs + slotQ.z * sn;
      const wy = baseY + slotQ.y + slotQ.cy;
      const wz = p.z - slotQ.x * sn + slotQ.z * cs;
      const rx = wx - ox;
      const ry = wy - oy;
      const rz = wz - oz;
      const along = rx * dx + ry * dy + rz * dz;
      if (along <= 0) continue;
      const fruitR = Math.max(0.22, Math.min(0.32, slotQ.across * 0.85));
      if (along > far + fruitR) continue;
      const perp2 = rx * rx + ry * ry + rz * rz - along * along;
      const r2 = fruitR * fruitR;
      if (perp2 > r2) continue;
      const hitDist = Math.max(0, along - Math.sqrt(Math.max(0, r2 - perp2)));
      if (hitDist <= far && hitDist < bestFruitDist) {
        bestFruitDist = hitDist;
        bestSlot = s;
      }
    }

    // Fallback central plant sphere (matches ModPlayer.markDevice default reach + 0.5, since far = reach + 0.3)
    let centerDist = Infinity;
    const cx = d.x - ox;
    const cy = d.y - oy;
    const cz = d.z - oz;
    const dist = Math.sqrt(cx * cx + cy * cy + cz * cz);
    if (dist > 1e-6 && dist <= far + 0.2) {
      const along = (cx * dx + cy * dy + cz * dz) / dist;
      if (along > 0 && Math.sqrt(Math.max(0, 1 - along * along)) * dist < d.radius) {
        centerDist = Math.max(0, dist - d.radius * 0.7);
      }
    } else if (dist <= 1e-6) {
      centerDist = 0;
    }

    d.hitSlot = bestSlot;
    const best = bestFruitDist < centerDist ? bestFruitDist : centerDist;
    return best < Infinity ? best : null;
  }

  /** zero-alloc headless fallback to pick the unpicked fruit slot nearest to `(eye, dir)` when no view is attached */
  private nearestSlotFallback(
    p: ForagePoint,
    pickedMask: number,
    pickedCount: number,
    baseY: number,
    eye: { readonly x: number; readonly y: number; readonly z: number },
    dir: { readonly x: number; readonly y: number; readonly z: number },
  ): number {
    const total = p.fruits > 1 ? p.fruits | 0 : 1;
    const plant = PLANTS[p.plant];
    const kindId = FORAGE_KINDS[p.kind].id;
    const slotQ = this.slotScratch;
    slotQ.kindId = kindId;
    slotQ.layer = plant.layer;
    slotQ.on = p.on;
    slotQ.size = p.size;
    fillPlantScale(plant, slotQ);
    slotQ.total = total;
    const cs = Math.cos(p.yaw);
    const sn = Math.sin(p.yaw);
    let best = -1;
    let bestScore = Infinity;
    for (let s = 0; s < total; s++) {
      if (pickedMask > 0) {
        if (s < 30 && (pickedMask & (1 << s)) !== 0) continue;
      } else if (pickedCount > 0 && s >= total - pickedCount) {
        continue;
      }
      slotQ.slot = s;
      evalFruitSlot(slotQ);
      const wx = p.x + slotQ.x * cs + slotQ.z * sn;
      const wy = baseY + slotQ.y + slotQ.cy;
      const wz = p.z - slotQ.x * sn + slotQ.z * cs;
      const rx = wx - eye.x;
      const ry = wy - eye.y;
      const rz = wz - eye.z;
      const along = Math.max(0, rx * dir.x + ry * dir.y + rz * dir.z);
      const px = rx - dir.x * along;
      const py = ry - dir.y * along;
      const pz = rz - dir.z * along;
      const score = px * px + py * py + pz * pz + along * 0.01;
      if (score < bestScore) {
        bestScore = score;
        best = s;
      }
    }
    return best;
  }

  /** the device that stands for a point: the one it had, else a free one (a new one when none is) */
  private deviceFor(p: ForagePoint): PointDevice {
    const ds = this.devices;
    let free: PointDevice | null = null;
    for (let i = 0; i < ds.length; i++) {
      const d = ds[i];
      if (d.key === p.key) {
        d.point = p;
        d.used = true;
        return d;
      }
      if (!d.used && !free) free = d;
    }
    if (!free) {
      free = new PointDevice(this);
      ds.push(free);
    }
    free.key = p.key;
    free.id = `forage:${p.key}`;
    free.point = p;
    free.used = true;
    return free;
  }

  // ---------------------------------------------------------------- the pick

  /** what the picker brings: bare-hand harvesting needs no knife — skill perks and lucky buff still apply */
  private bonusNow(ctx: GameContext): PickBonus {
    const b = this.bonus;
    b.knife = b.trowel = b.sickle = false;
    b.level = progress.level(FORAGE_SKILL_ID);
    b.double = progress.hasPerk(PERK_DOUBLE);
    b.star = progress.hasPerk(PERK_STAR);
    b.luckyChance = (ctx.buffs?.strength('lucky') ?? 0) * BUFF_WORTH.lucky;
    return b;
  }

  /** current picking speed multiplier from `pickSpeedFactor` (`1.35×` with `forage_double`, `1.0×` otherwise) */
  pickSpeed(ctx = this.ctx): number {
    return ctx ? pickSpeedFactor(this.bonusNow(ctx)) : 1;
  }

  /** current per-fruit pick rhythm interval (s), accelerated by `forage_double` ("手熟") */
  pickIntervalS(ctx = this.ctx): number {
    return BASE_PICK_S / this.pickSpeed(ctx);
  }

  /** remaining WYSIWYG fruit count on `p` (0 when permanently depleted) */
  remainingOf(p: ForagePoint): number {
    return this.picked.remaining(p.key, p.fruits);
  }

  /**
   * E on a point (D1 WYSIWYG single-fruit harvest): removes 1 visible fruit at a time (closest to the aim ray
   * when available), passes `pickIndex` into `pickResult()`, applies `pickSpeedFactor(bonus)`, and permanently
   * depletes the point once remaining fruits reach 0 (never regrows on day change).
   * Returns false when nothing was picked (already depleted or game not running).
   */
  pick(p: ForagePoint, slotIndex = -1): boolean {
    const ctx = this.ctx;
    const world = ctx?.world;
    if (!ctx || !world) return false;
    const total = p.fruits > 1 ? p.fruits | 0 : 1;
    const remBefore = this.picked.remaining(p.key, total);
    if (remBefore <= 0) return false;
    const day = ctx.clock.day;
    const pickIndex = total - remBefore;
    const bonus = this.bonusNow(ctx);
    const speed = pickSpeedFactor(bonus);
    const kind = FORAGE_KINDS[p.kind];
    const r = pickResult(kind, world.seed, p.key, day, p.vary, bonus, this.result, pickIndex);
    const n = r.n;
    const q = r.q;

    // Choose the specific fruit mesh to remove (direct ray-hit slot, else nearest to aim ray, else highest unpicked slot)
    let chosenSlot = slotIndex;
    if (chosenSlot < 0) {
      const pl = ctx.player as { eye?: { x: number; y: number; z: number }; dir?: { x: number; y: number; z: number } };
      if (pl.eye && pl.dir) {
        this.picked.stateOf(p, this.pickScratch);
        const curCount = this.pickScratch[1];
        const curMask = this.pickScratch[2];
        const plant = PLANTS[p.plant];
        let baseY = p.y;
        if (plant.layer === 'ground' && FLOATS.has(plant.model)) {
          const wl = this.levels.get(p.key);
          if (wl === wl) baseY = wl + 0.01;
        }
        chosenSlot = this.view?.nearestFruitSlot
          ? this.view.nearestFruitSlot(p, curMask, pl.eye, pl.dir, curCount, baseY)
          : this.nearestSlotFallback(p, curMask, curCount, baseY, pl.eye, pl.dir);
      }
    }
    const remAfter = this.picked.pickOne(p.key, total, chosenSlot);
    if (remAfter < 0) return false;
    const removedSlot = this.picked.lastPickedSlot;

    const outId = forageItemId(kind);
    // into the hands, a stack at a time; what they do not take is put down by the feet
    const most = stackMax(outId);
    let left = 0;
    let kg = 0;
    for (let todo = n; todo > 0; ) {
      const k = Math.min(todo, most);
      todo -= k;
      const item = newItem(outId, { ...(k > 1 ? { n: k } : {}), q, t0: ctx.clock.worldSeconds });
      const rest = ctx.player.receive({ kind: 'item', item });
      kg += kind.item.mass * (k - rest);
      if (rest > 0) {
        left += rest;
        const w = ctx.player.walker;
        const l = ctx.loose.addItem(item, w.x + Math.cos(w.heading) * 0.45, w.y + 0.9, w.z + Math.sin(w.heading) * 0.45, w.heading + left);
        ctx.loose.drop(l);
      }
    }
    this.picks++;
    // (the name the thing went by as it was picked: a kind met for the first time may be named by the pick itself)
    const name = nameNow(p.kind);
    ctx.events.emit('forage:picked', { kind: kind.id, n, q, key: p.key });
    const first = meet(ctx, FORAGE_DOMAIN, kind.id, n, QUIET);
    ctx.sound('pickup', Math.max(0.05, kg));
    const en = ctx.ui.lang === 'en';
    const tail = `${first ? ` · ${en ? WORDS.first.en : WORDS.first.zh}` : ''}${left > 0 ? `（${en ? WORDS.atFeet.en : WORDS.atFeet.zh}）` : ''}`;
    announce(ctx, `+${n} ${en ? name.en : name.zh}${tail}`, 1.4);
    gainXp(ctx, FORAGE_SKILL_ID, r.xp * (first ? FIRST_PICK_XP : 1));
    // Immediately remove that 1 picked fruit mesh from the plant; only unshow once remaining reaches 0
    this.view?.picked(p, remAfter, removedSlot, speed);
    if (remAfter <= 0) this.unshow(p);
    return true;
  }

  /** a point taken out of those that show (the last one takes its place) */
  private unshow(p: ForagePoint): void {
    const shown = this.shown;
    for (let i = 0; i < this.nShown; i++) {
      if (shown[i] !== p) continue;
      const last = this.nShown - 1;
      shown[i] = shown[last];
      const tmpAimY = this.aimY[i];
      const tmpAimR = this.aimR[i];
      this.aimY[i] = this.aimY[last];
      this.aimR[i] = this.aimR[last];
      this.aimY[last] = tmpAimY;
      this.aimR[last] = tmpAimR;
      const pi = i * 3;
      const pl = last * 3;
      this.shownPick[pi] = this.shownPick[pl];
      this.shownPick[pi + 1] = this.shownPick[pl + 1];
      this.shownPick[pi + 2] = this.shownPick[pl + 2];
      this.shownPick[pl] = 0;
      this.shownPick[pl + 1] = -1;
      this.shownPick[pl + 2] = -1;
      shown[last] = p;
      this.nShown = last;
      break;
    }
    const ds = this.devices;
    for (let i = 0; i < ds.length; i++) {
      if (ds[i].point !== p) continue;
      ds[i].point = null;
      ds[i].key = -1;
    }
  }

  // ---------------------------------------------------------------- what the game says to it

  /** a game begins: the kit is due where a new game starts in a world that has foraging (the workshop) */
  onNewGame(ctx: GameContext): void {
    this.kitDue = !this.kit && ctx.params.world >= 2 && ctx.params.start === 'garage' ? 1 : 0;
  }

  /** a game was taken up: one saved before there was a kit is given it once */
  onRestored(ctx: GameContext): void {
    this.kitDue = !this.kit && ctx.params.world >= 2 ? 2 : 0;
  }

  /** midnight: D1 wild plants permanently deplete and NEVER regrow on day change */
  onDay(_day: number): void {
    // D1 permanent depletion: intentionally no-op (use dev tab `regrowAll()` for manual debug reset)
  }

  /**
   * A foraging basket put down a step ahead of where one stands (bare-hand foraging needs no knife), once a journey.
   */
  private giveKit(ctx: GameContext): void {
    const why = this.kitDue;
    this.kitDue = 0;
    this.kit = true;
    const w = ctx.player.walker;
    const c = Math.cos(w.heading);
    const s = Math.sin(w.heading);
    const put = (id: string, ahead: number, side: number): void => {
      const l = ctx.loose.addItem(newItem(id), w.x + c * ahead - s * side, w.y + 0.7, w.z + s * ahead + c * side, w.heading + side * 2);
      ctx.loose.drop(l);
    };
    put(BASKET, 1.6, 0.34);
    if (why === 2) announce(ctx, ctx.ui.lang === 'en' ? 'A foraging basket is at your feet.' : '脚边多了一个采集篮：装野货保鲜慢一半。', 3);
  }

  /** something was eaten: a forage kind tasted is known from now on (the toxic ones hurt through their item's own `eat`) */
  onAte(ctx: GameContext, id: string): void {
    const i = KIND_INDEX.get(id) ?? FORAGE_BY_ITEM[id];
    if (i === undefined) return;
    const was = veilOf(i);
    const k = FORAGE_KINDS[i];
    // (the name it went by, before it is learnt)
    const before = nameNow(i);
    learn(ctx, FORAGE_DOMAIN, k.id, 'taste', QUIET);
    if (was === KNOWN) return;
    const en = ctx.ui.lang === 'en';
    const sick = k.item.eat?.effect === 'sick1' || k.item.eat?.effect === 'sick2';
    const line = en
      ? `${was === MISTAKEN ? `That was no ${before.en}: it is ${k.name.en}.` : `Tasted: it is ${k.name.en}.`}${sick ? ' It does not sit well…' : ''}`
      : `${was === MISTAKEN ? `尝出来了：这不是${before.zh}，是${k.name.zh}！` : `尝出来了：是${k.name.zh}。`}${sick ? '肚子开始不对劲了……' : ''}`;
    announce(ctx, line, 3);
  }

  /** the skill reached a level: the kinds it teaches by sight are known from now on (one line for the lot) */
  onLevel(ctx: GameContext, from: number, level: number): void {
    let news = 0;
    let steps = 0;
    let what = '';
    for (const [rarity, at] of Object.entries(KNOWN_FROM)) {
      if (!(at > from && at <= level)) continue;
      const n = learnMany(ctx, FORAGE_DOMAIN, kindsTaughtAt(at), 'skill');
      if (n > 0) {
        steps++;
        what = rarity;
      }
      news += n;
    }
    if (progress.hasPerk(PERK_TWINS)) {
      const n = learnMany(ctx, FORAGE_DOMAIN, twinKinds(), 'skill');
      if (n > 0) {
        steps++;
        what = 'twins';
      }
      news += n;
    }
    if (news === 0) return;
    const en = ctx.ui.lang === 'en';
    const zh: Record<string, string> = { common: '常见的野货，现在一眼就认得出了。', uncommon: '不那么常见的野货，现在也认得出了。', rare: '少见的野货，现在也认得出了。', twins: '长得像的毒蘑菇，现在分得清了。' };
    const one = steps === 1 ? zh[what] : undefined;
    announce(ctx, en ? `You now know ${news} more kinds by sight.` : (one ?? `又认得 ${news} 种野货了。`), 2.6);
  }

  // ---------------------------------------------------------------- the save slice

  /**
   * About twenty bytes of save text a picked point, and a point is forgotten at the midnight from which it
   * bears again (2 to 14 game days): the slice holds what was picked in the last days and no more, however
   * long the journey. A hundred points a day picked without a break come to 6 KB or so.
   */
  readonly slice: SaveSlice<ForageSaved> = {
    id: 'forage',
    version: 1,
    snapshot: () => {
      if (this.picked.size === 0 && this.rainS < 0 && !this.kit) return undefined;
      const s: ForageSaved = { p: this.picked.flat() };
      const c = this.picked.flatCounts();
      if (c.length > 0) s.c = c;
      const m = this.picked.flatMasks();
      if (m.length > 0) s.m = m;
      if (this.rainS >= 0) s.rain = Math.round(this.rainS);
      if (this.kit) s.kit = true;
      return s;
    },
    restore: (data) => {
      const d = (data && typeof data === 'object' ? data : {}) as Partial<ForageSaved>;
      this.picked.load(d.p, d.c, d.m);
      this.rainS = typeof d.rain === 'number' && Number.isFinite(d.rain) && d.rain >= 0 ? d.rain : -1;
      this.kit = d.kit === true;
      // (what shows is worked out again from what is remembered)
      this.askedR = -1;
    },
    clear: () => {
      this.picked.clear();
      this.rainS = -1;
      this.kit = false;
      this.askedR = -1;
    },
  };

  // ---------------------------------------------------------------- for the developer's tab and the scripts

  /** every picked point bears again now; returns how many there were */
  regrowAll(): number {
    const n = this.picked.size;
    this.picked.clear();
    this.lookT = LOOK_S;
    return n;
  }

  /** it rains (true: the weather forced to rain, and counted as having rained just now) or the schedule's weather again */
  rain(on: boolean): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const weather = (ctx.env as { weather?: { force: string | null } }).weather;
    if (weather) weather.force = on ? 'rain' : null;
    if (on) this.rainS = ctx.clock.worldSeconds;
    this.lookT = LOOK_S;
  }

  /** the tide now (−1 … 1) and how many game seconds until it is next low (0: it is) */
  tide(): { tide: number; nextLowS: number } {
    const s = this.ctx ? this.ctx.clock.worldSeconds : 0;
    return { tide: tideAt(s), nextLowS: nextLowTide(s) };
  }

  /** the points that show now, nearest first (copies: for the scripts and the tests) */
  shownNow(most = 1000): {
    key: number;
    kind: string;
    plant: string;
    layer: string;
    x: number;
    y: number;
    z: number;
    aimY: number;
    radius: number;
    dist: number;
    vary: number;
    size: number;
    hidden: boolean;
    on: boolean;
    fruits: number;
    remaining: number;
    pickedMask: number;
  }[] {
    const at = this.ctx ? this.whereNow(this.ctx) : this.here;
    const out = [];
    for (let i = 0; i < this.nShown; i++) {
      const p = this.shown[i];
      out.push({
        key: p.key,
        kind: FORAGE_KINDS[p.kind].id,
        plant: PLANTS[p.plant].id,
        layer: PLANTS[p.plant].layer,
        x: p.x,
        y: p.y,
        z: p.z,
        aimY: this.aimY[i],
        radius: this.aimR[i],
        dist: Math.hypot(p.x - at.x, p.z - at.z),
        vary: p.vary,
        size: p.size,
        hidden: p.hidden,
        on: p.on,
        fruits: p.fruits,
        remaining: this.picked.remaining(p.key, p.fruits),
        pickedMask: this.picked.pickedMask(p.key),
      });
    }
    return out.sort((a, b) => a.dist - b.dist).slice(0, most);
  }

  /** the point of a key among those that show (null: it does not show) */
  private pointOf(key: number): ForagePoint | null {
    for (let i = 0; i < this.nShown; i++) if (this.shown[i].key === key) return this.shown[i];
    return null;
  }

  /** the robot's part of a step: towards the nearest point that shows within its stop, and picks 1 fruit at a time until bare */
  private robotStep(dt: number, ctx: GameContext): void {
    const rb = this.robot;
    if (ctx.seated) return;
    rb.seconds += dt;
    const w = ctx.player.walker;
    let best: ForagePoint | null = null;
    let bd = Infinity;
    for (let i = 0; i < this.nShown; i++) {
      const p = this.shown[i];
      const sx = p.x - rb.x0;
      const sz = p.z - rb.z0;
      if (sx * sx + sz * sz > rb.r * rb.r) continue;
      const d = (p.x - w.x) * (p.x - w.x) + (p.z - w.z) * (p.z - w.z);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    if (!best) {
      // (nothing shows yet while the tiles about are worked out and the first look has not been taken)
      if (this.askedR >= 0 && this.warmLeft === 0) {
        rb.on = false;
        rb.done = true;
      }
      return;
    }
    const d = Math.sqrt(bd);
    if (d <= ROBOT_REACH) {
      if (rb.wait > 0) {
        rb.wait = Math.max(0, rb.wait - dt);
        return;
      }
      const remBefore = this.picked.remaining(best.key, best.fruits);
      if (this.pick(best)) {
        rb.portions += this.result.n;
        if (remBefore <= 1) {
          rb.picked++;
          rb.wait = 0;
        } else {
          rb.wait = this.pickIntervalS(ctx);
        }
      }
      if (rb.most > 0 && rb.picked >= rb.most) {
        rb.on = false;
        rb.done = true;
      }
      return;
    }
    rb.wait = 0;
    const go = Math.min(d - ROBOT_REACH * 0.8, ROBOT_SPEED * dt);
    const nx = w.x + ((best.x - w.x) / d) * go;
    const nz = w.z + ((best.z - w.z) / d) * go;
    rb.walked += go;
    const heading = Math.atan2(best.z - w.z, best.x - w.x);
    const place = (w as { place?: (x: number, z: number, heading: number) => void }).place;
    if (place) place.call(w, nx, nz, heading);
    else {
      w.x = nx;
      w.z = nz;
      w.heading = heading;
    }
  }

  /** for test scripts: game.systems.harness('forage', name, ...args) */
  readonly harness = {
    /** the points that show now, nearest first */
    shown: (most?: unknown) => this.shownNow(typeof most === 'number' ? most : 1000),
    /** pick 1 fruit from the point of this key as E would (optional slotIndex; false: it does not show or is bare) */
    pick: (key: unknown, slotIndex?: unknown) => {
      const p = this.pointOf(Number(key));
      return p ? this.pick(p, typeof slotIndex === 'number' ? slotIndex : -1) : false;
    },
    /** D1 inspection: total/remaining/picked/mask/renderedFruits for a point key */
    remaining: (key: unknown) => {
      const k = Number(key);
      const p = this.pointOf(k);
      const total = p ? p.fruits : 0;
      return {
        key: k,
        total,
        remaining: p ? this.picked.remaining(k, total) : 0,
        picked: this.picked.pickedCount(k),
        mask: this.picked.pickedMask(k),
        renderedFruits: this.view?.fruitCountRendered ? this.view.fruitCountRendered(k) : -1,
      };
    },
    /** E4 comparison screenshot hook (Wave 4D): toggle `true` = E4 redesigned sample plants & removable fruits, `false` = legacy */
    e4Mode: (on?: unknown) => {
      if (typeof on === 'boolean') this.view?.setE4Visuals?.(on);
      return (this.view as { e4Visuals?: boolean } | null)?.e4Visuals ?? false;
    },
    /** E4 sample species approved for visual sign-off (`wild_berry`, `wild_apple`, `porcini`) */
    sampleSpecies: () => [...E4_SAMPLE_SPECIES],
    /** D1 current pick speed multiplier (`pickSpeedFactor`: 1.35× with `forage_double`, 1.0× otherwise) */
    pickSpeed: () => this.pickSpeed(),
    /**
     * The robot forager set going where one stands: it walks to the nearest point that shows within `radius`
     * (60 m) of there and picks it, again and again, until none is left (or `most` were picked). The script
     * steps the game and asks `robotReport`.
     */
    robot: (radius?: unknown, most?: unknown) => {
      const ctx = this.ctx;
      if (!ctx) return false;
      const w = ctx.player.walker;
      Object.assign(this.robot, { on: true, done: false, x0: w.x, z0: w.z, r: typeof radius === 'number' ? radius : 60, seconds: 0, picked: 0, portions: 0, walked: 0, most: typeof most === 'number' ? most : 0, wait: 0 });
      return true;
    },
    robotStop: () => void (this.robot.on = false),
    /** what the robot did at this stop: points picked, game seconds for the stop and for a point, metres walked */
    robotReport: () => {
      const rb = this.robot;
      return { on: rb.on, done: rb.done, picked: rb.picked, portions: rb.portions, seconds: rb.seconds, perPoint: rb.picked > 0 ? rb.seconds / rb.picked : 0, walked: rb.walked };
    },
    regrow: () => this.regrowAll(),
    rain: (on: unknown) => this.rain(on !== false),
    tide: () => this.tide(),
    mark: (on: unknown) => void (this.mark = on !== false),
    /** how a kind stands with the player: 0 known, 1 unknown, 2 taken for its twin; and what it is called now */
    veil: (id: unknown) => {
      const i = KIND_INDEX.get(String(id));
      return i === undefined ? null : { state: veilOf(i), name: nameNow(i).zh };
    },
    picked: () => this.picked.size,
    slice: () => this.slice.snapshot() ?? null,
    /**
     * The bearing plants of a kind within `radius` (150 m) of where one stands, nearest first, asked of the
     * field itself: whether they show now or not, picked or not (a script looks for a clam bed at high tide).
     * `kind`: a forage kind's id, or '' for every kind. Not for a frame's path: it works out the tiles it needs.
     */
    find: (kind: unknown, radius?: unknown, most?: unknown) => {
      const ctx = this.ctx;
      const flora = ctx?.world?.flora;
      if (!ctx || !flora) return [];
      const at = this.whereNow(ctx);
      const r = typeof radius === 'number' ? radius : 150;
      const all: ForagePoint[] = [];
      const n = new ForageField(flora).near(at.x, at.z, r, all);
      const out = [];
      for (let i = 0; i < n; i++) {
        const p = all[i];
        const id = FORAGE_KINDS[p.kind].id;
        if (kind && id !== kind) continue;
        out.push({
          key: p.key,
          kind: id,
          plant: PLANTS[p.plant].id,
          layer: PLANTS[p.plant].layer,
          model: PLANTS[p.plant].model,
          x: p.x,
          y: p.y,
          z: p.z,
          size: p.size,
          fruits: p.fruits,
          remaining: this.picked.remaining(p.key, p.fruits),
          dist: Math.hypot(p.x - at.x, p.z - at.z),
        });
      }
      return out.sort((a, b) => a.dist - b.dist).slice(0, typeof most === 'number' ? most : 40);
    },
  };
}

const QUIET = { quiet: true } as const;

/**
 * A number kept for each of a thousand points, by the point's key (the water's surface over a plant of the
 * water): keys in a typed array, so that asking allocates nothing (picked.ts says why not a Map). When it is
 * half full it is emptied and begun again: what it holds is only ever asked of the land a second time.
 */
class LevelCache {
  private static readonly SIZE = 2048;
  private readonly keys = new Float64Array(LevelCache.SIZE).fill(-1);
  private readonly values = new Float64Array(LevelCache.SIZE);
  private n = 0;

  private slot(key: number): number {
    // (the key's low bits are the cell along z, the next ones the cell along x: both mixed in)
    const mask = LevelCache.SIZE - 1;
    let i = ((key % 2097152) * 31 + Math.floor(key / 2097152)) & mask;
    while (this.keys[i] !== -1 && this.keys[i] !== key) i = (i + 1) & mask;
    return i;
  }

  /** the number kept for a key; NaN: none */
  get(key: number): number {
    const i = this.slot(key);
    return this.keys[i] === key ? this.values[i] : NaN;
  }

  set(key: number, value: number): void {
    if (this.n >= LevelCache.SIZE / 2) this.clear();
    const i = this.slot(key);
    if (this.keys[i] !== key) this.n++;
    this.keys[i] = key;
    this.values[i] = value;
  }

  clear(): void {
    this.keys.fill(-1);
    this.n = 0;
  }
}
