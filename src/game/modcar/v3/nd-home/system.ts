/**
 * The ND furniture in the game (docs/ND/PLAN.md; the kinds: core/v3/nd/items.ts, the models: tools/blender/items/
 * nd_home.py): each piece lying about — in a prefab building, by the road, in a vehicle — offers its doors and
 * drawers to the mark as devices of their own (E swings a door open on its hinge or shut, pulls a drawer out or
 * pushes it in), and itself as one more a little further off than they are (E picks it up, F held as well), so a
 * big piece's coarse sphere never takes the mark from what is on it or in front of it; a piece one looks into (a
 * cupboard with its door open, a bookshelf, a fridge) by what of it the line of sight meets, so what stands in it is
 * nearer than its back. A fridge's door open, or a nightstand's drawer pulled out, what is in it is seen standing in it
 * and taken out by the mark on it, no list coming up (the player's ask, 2026-11-26: v3/nd-store); Tab lists it as any
 * box's. Which doors stand open is kept on the piece itself (ItemState.open), so it is saved with it, and a door left
 * open stands open when the piece comes in again. Things put down over a piece land on it — a table's top, a counter,
 * a bookshelf's shelves and its top, a fridge's top, a chair's or a sofa's seat — as Nomad Drive's furniture has its
 * surfaces to set things on.
 *
 * As Nomad Drive has it (docs/ND/PLAN.md, ND4): a chair is picked up at a press, a big piece (a sofa, a table, a
 * bookshelf, a fridge, a cupboard) standing in a vehicle with E held half a second; a chair's seat and a sofa's
 * two are devices of their own that sit one down (sit.ts).
 */
import * as THREE from 'three';
import type { System } from '../../../../core/kernel/systems';
import { isFoodOrConsumableDef, itemDef, MATERIAL_IDS, MATERIALS, newItem, type ItemInstance } from '../../../../core/modcar/items';
import type { Text } from '../../../../core/modcar/types';
import { ND_BOOKSHELF, ND_CABINET, ND_CHAIR, ND_CHAIR_FOLD, ND_COT, ND_DINNER_CHAIR, ND_DINNER_TABLE, ND_FRIDGE, ND_KITCHEN_STAND, ND_NIGHTSTAND, ND_PEGBOARD, ND_RECYCLER, ND_ROD_RACK, ND_SOFA, ND_SOFA_2, ND_STOOL, ND_TABLE, ND_TOP_CABINET, ND_WALL_SHELF, ND_WC, ND_WORKBENCH } from '../../../../core/v3/nd/items';
import { fitSub, newInstance } from '../../../../core/modcar/build';
import { addTo, hits, itemSalvage, partSalvage, RECIPES, recipeDef, recipeOpen, shortOf, spend, toolSalvage, type Cost, type Makes, type Recipe, type Stock } from '../../../../core/modcar/crafting';
import { durabilitySpec, recyclerOutput } from '../../../../core/modcar/durability';
import { partDef } from '../../../../core/modcar/parts';
import { alternatorWattsOf, STARTER_KEEP } from '../../../../core/modcar/systems';
import { newTool, SCRAPERS, toolName } from '../../../../core/modcar/tools';
import { tapeOf } from '../../../../core/v3/nd/tapes';
import { initCraftedVessel } from '../../../../core/v3/nd/water';
import { surfaceMaterial } from '../../../render/materials';
import { BenchStudio } from '../../benchStudio';
import { CraftUi, type CraftRow } from '../../craftUi';
import { intoHands, type ListSource } from '../../listSources';
import type { GarageDevice } from '../../garageStub';
import type { BedPose, GameContext } from '../../kernel/context';
import type { InteractSource, PlanPoint } from '../../kernel/interact';
import { itemCardKept, type ItemCard } from '../../itemInfo';
import { itemNow } from '../../itemTime';
import type { BoardAim, Loose } from '../../loose';
import { carriedMassOf, heldName, heldOf, type Held } from '../../player';
import { boxHit, extraOf, FaceTheHand, meshHit, modelOf, type PartBox } from '../../nd/kit';
import { massOf } from '../../cargo';
import type { ModVehicle } from '../../vehicle';
import type { PartInstance } from '../../../../core/modcar/types';
import type { Tool } from '../../../../core/modcar/tools';
import { boardsOf } from '../../../../core/v3/nd/store';
import { BedRest } from './bedRest';
import { HANGS, LEDGE_Y, PEGS, pegFor, RACK, RACK_OUT, roomAt, roomShut, roomsOf, spotIn, type Room, type Standing } from './rooms';
import { SEATS, SIT_WORD, Sitting } from './sit';

/**
 * What a making gives, as a thing in the hands (the workshop's heldOfMakes: written out here, for the workshop's own
 * file brings the whole of its bench — its models, its smoke, its page — into every module that reads this one).
 * Crafted vessels are explicitly settled empty (`initCraftedVessel`), and durable items spawn at 100% (`durability = 1`).
 */
export function heldOfMakes(m: Makes): NonNullable<Held> {
  if (m.kind === 'tool') return { kind: 'tool', tool: newTool(m.tool, { ...(m.tier ? { tier: m.tier } : {}), ...(m.fuel ? { fuel: m.fuel, litres: 0 } : {}), ...(m.colour !== undefined ? { colour: m.colour } : {}) }) };
  if (m.kind === 'item') {
    const item = initCraftedVessel(newItem(m.item));
    if (durabilitySpec(item.item)) {
      const st = (item.state ??= {});
      st.durability = 1;
      if (st.broken) delete st.broken;
    } else if (item.state?.broken) {
      delete item.state.broken;
    }
    return { kind: 'item', item };
  }
  const inst = newInstance(m.part, { charge: 1 });
  if (m.tire) fitSub(inst, 'tire', newInstance(m.tire));
  return { kind: 'part', inst };
}

/** Mobile workbench tiered energy draw (kWh): small crafts 0.005 kWh, large crafts 0.025 kWh (0 kWh when engine runs). */
export const BENCH_SMALL_KWH = 0.005;
export const BENCH_LARGE_KWH = 0.025;
/** ModSystems.drawAppliances(kw, dt) drains (kw * GAME(5) * dt) / 3600 kWh, so dt = 720 drains exact `kw` kWh. */
const BENCH_DRAW_DT = 720;

/** Tiered energy cost (kWh) for crafting `r` on the mobile van workbench (M3 §6.5). */
export function benchKwhOf(r: Recipe): number {
  const scrap = r.cost.scrap ?? 0;
  const comp = r.cost.components ?? 0;
  if (scrap <= 50 && !(comp > 4)) return BENCH_SMALL_KWH;
  let carry: 'small' | 'medium' | 'large' | null = null;
  if (r.makes.kind === 'item') carry = itemDef(r.makes.item).carry;
  else if (r.makes.kind === 'part') carry = partDef(r.makes.part).carry;
  else if (r.makes.kind === 'tool') carry = r.makes.tool === 'jerrycan' ? 'medium' : 'small';
  return carry === 'small' ? BENCH_SMALL_KWH : BENCH_LARGE_KWH;
}

/** Mobile mini-recycler (`nd_recycler`) electrical power (W) and per-item processing duration (s) (M3 §6.5). */
export const RECYCLER_W = 350;
export const RECYCLER_S = 4.0;
/** Compact 0.60 × 0.70 m footprint × 0.84 m height bounding box for `nd_recycler`. */
const RECYCLER_BOX: PartBox = { min: [-0.3, 0, -0.35], max: [0.3, 0.84, 0.35] };

/** Full 100% salvage of any held part, tool, or item (mirrors workshop.ts salvageOfHeld without importing workshop.ts). */
function salvageOfHeld(h: NonNullable<Held>): Cost {
  return h.kind === 'part' ? partSalvage(h.inst) : h.kind === 'tool' ? toolSalvage(h.tool) : itemSalvage(h.item);
}

/** Material grind sound category for a recycled thing. */
function grindOfHeld(h: NonNullable<Held>): 'metal' | 'plastic' | 'organic' | 'cloth' | 'wood' {
  if (h.kind === 'item') {
    const d = itemDef(h.item.item);
    if (d.cat === 'wear' || d.cat === 'pack') return 'cloth';
    if (d.model.includes('chair') || d.model.includes('stool')) return 'wood';
    return d.salvage.scrap ? 'metal' : 'plastic';
  }
  if (h.kind === 'tool') return h.tool.kind === 'sponge' ? 'organic' : h.tool.kind === 'scraper' && h.tool.tier === 1 ? 'plastic' : 'metal';
  return 'metal';
}

/** True when a held container, piece of furniture, or appliance still holds nested items that must be emptied first. */
export function hasNonEmptyContents(h: NonNullable<Held>): boolean {
  if (h.kind !== 'item') return false;
  if (h.item.inside && h.item.inside.length > 0) return true;
  const st = h.item.state as { carried?: unknown[]; ndCoffee?: { cup?: unknown }; app?: { vinyl?: unknown }; stove?: { on?: unknown[] } } | undefined;
  if (st?.carried && st.carried.length > 0) return true;
  if (st?.ndCoffee?.cup) return true;
  if (st?.app?.vinyl) return true;
  if (st?.stove?.on && st.stove.on.some(Boolean)) return true;
  return false;
}

export interface RecyclerCompareLines {
  readonly mini: { readonly scrap: number; readonly components: number };
  readonly full: { readonly scrap: number; readonly components: number };
  readonly losesAllComponents: boolean;
  readonly line1Zh: string;
  readonly line2Zh: string;
  readonly promptWord: Text;
}

/** Build the dual-line 60% vs 100% salvage comparison prompt & card lines for `nd_recycler` (M3 §6.5). */
export function formatRecyclerCompare(fullCost: Cost): RecyclerCompareLines {
  const s = typeof fullCost.scrap === 'number' && Number.isFinite(fullCost.scrap) && fullCost.scrap > 0 ? Math.floor(fullCost.scrap) : 0;
  const c = typeof fullCost.components === 'number' && Number.isFinite(fullCost.components) && fullCost.components > 0 ? Math.floor(fullCost.components) : 0;
  const mini = recyclerOutput({ scrap: s, components: c });
  const losesAllComponents = c > 0 && mini.components === 0;
  const line1Zh = `车载迷你回收机 (60%): +${mini.scrap} 废铁 / +${mini.components} 元件（4 秒 · 350W）`;
  const line2Zh = `路边大回收机 (100%): +${s} 废铁 / +${c} 元件`;
  const miniCompHtml = losesAllComponents ? `<b style="color:#ff8a6a">+0 元件</b>` : `+${mini.components} 元件`;
  const fullCompHtml = losesAllComponents ? `<b>+${c} 元件</b>` : `+${c} 元件`;
  const warnTag = losesAllComponents ? ` <b style="color:#ff8a6a">(元件归零)</b>` : '';
  const zh = `<span style="display:inline-block;text-align:left;line-height:1.35">车载迷你回收机 (60%): +${mini.scrap} 废铁 / ${miniCompHtml}（4 秒 · 350W）${warnTag}<br><small style="color:#c9c6c0;font-weight:600">路边大回收机 (100%): +${s} 废铁 / ${fullCompHtml}</small></span>`;
  const en = `<span style="display:inline-block;text-align:left;line-height:1.35">Mini Recycler (60%): +${mini.scrap} Scrap / +${mini.components} Comp (4s · 350W)<br><small style="color:#c9c6c0;font-weight:600">Roadside Recycler (100%): +${s} Scrap / +${c} Comp</small></span>`;
  return {
    mini,
    full: { scrap: s, components: c },
    losesAllComponents,
    line1Zh,
    line2Zh,
    promptWord: { zh, en },
  };
}

/** Available battery energy (kWh) strictly above `STARTER_KEEP` (20%), or `null` when vehicle build metadata is mocked away. */
function vehicleBatteryAvailKwh(v: ModVehicle): number | null {
  const frame = v.sys.derived?.frame ?? v.view?.frame;
  if (!frame || !v.build?.parts) return null;
  for (let i = 0; i < frame.mounts.length; i++) {
    const m = frame.mounts[i];
    if (m.cat !== 'battery') continue;
    const bi = v.build.parts[m.id];
    if (!bi) continue;
    const cap = partDef(bi.part).battery?.kWh ?? 0;
    const charge = bi.fluids.charge ?? 0;
    return Math.max(0, charge - STARTER_KEEP) * cap;
  }
  return 0;
}

const MINI_REC_CSS = `
.mc-mrec-bar { position: absolute; transform: translate(-50%, -100%); width: 156px; padding: 6px 10px 7px; border-radius: 10px; background: rgba(20,19,18,0.9); border: 2px solid #efe6d3; box-shadow: 0 0 0 2px #17120f, 0 4px 0 rgba(10,8,6,0.55); pointer-events: none; z-index: 4; color: #fff; font: 700 12.5px/1.25 "PingFang SC","Microsoft YaHei",sans-serif; text-align: center; }
.mc-mrec-bar .tr { height: 7px; margin-top: 5px; border-radius: 999px; background: #4e4d4c; overflow: hidden; }
.mc-mrec-bar .tr i { display: block; height: 100%; width: 0%; border-radius: 999px; background: #f0b43a; transition: width 0.08s linear; }
`;

interface RecyclerAssets {
  bodyGeo: THREE.BoxGeometry;
  bandGeo: THREE.BoxGeometry;
  footGeo: THREE.BoxGeometry;
  wallXGeo: THREE.BoxGeometry;
  wallZGeo: THREE.BoxGeometry;
  throatGeo: THREE.BoxGeometry;
  rotorGeo: THREE.CylinderGeometry;
  ledGeo: THREE.SphereGeometry;
  bodyMat: THREE.Material;
  trimMat: THREE.Material;
  darkMat: THREE.Material;
  steelMat: THREE.Material;
  ledOffMat: THREE.MeshBasicMaterial;
  ledReadyMat: THREE.MeshBasicMaterial;
  ledBusyMat: THREE.MeshBasicMaterial;
}

let recyclerAssets: RecyclerAssets | null = null;
function getRecyclerAssets(): RecyclerAssets {
  if (recyclerAssets) return recyclerAssets;
  const rotorGeo = new THREE.CylinderGeometry(0.062, 0.062, 0.48, 8);
  rotorGeo.rotateX(Math.PI / 2);
  recyclerAssets = {
    bodyGeo: new THREE.BoxGeometry(0.56, 0.54, 0.66),
    bandGeo: new THREE.BoxGeometry(0.58, 0.09, 0.68),
    footGeo: new THREE.BoxGeometry(0.08, 0.04, 0.08),
    wallXGeo: new THREE.BoxGeometry(0.035, 0.22, 0.56),
    wallZGeo: new THREE.BoxGeometry(0.46, 0.22, 0.035),
    throatGeo: new THREE.BoxGeometry(0.42, 0.04, 0.49),
    rotorGeo,
    ledGeo: new THREE.SphereGeometry(0.022, 8, 6),
    bodyMat: surfaceMaterial({ color: 0x3b6e5c, spec: 0.24, cabinLift: true }),
    trimMat: surfaceMaterial({ color: 0xd99b2e, spec: 0.2, cabinLift: true }),
    darkMat: surfaceMaterial({ color: 0x26292e, spec: 0.14, cabinLift: true }),
    steelMat: surfaceMaterial({ color: 0x8b939b, spec: 0.45, cabinLift: true }),
    ledOffMat: new THREE.MeshBasicMaterial({ color: 0xff3838 }),
    ledReadyMat: new THREE.MeshBasicMaterial({ color: 0x34eb64 }),
    ledBusyMat: new THREE.MeshBasicMaterial({ color: 0xffc83d }),
  };
  return recyclerAssets;
}

interface RecyclerJob {
  readonly held: NonNullable<Held>;
  readonly vehicle: ModVehicle;
  readonly posX: number;
  readonly posY: number;
  readonly posZ: number;
  t: number;
  readonly full: Cost;
  readonly payout: { readonly scrap: number; readonly components: number };
  barEl: HTMLDivElement | null;
  barFill: HTMLElement | null;
  barText: HTMLSpanElement | null;
}

/** the stow of a thing hung on a tool board or lying across a rod rack (Loose.stow): on a wall, by its piece */
const HUNG = 'wall';

/** a thing that stood in a piece of furniture, as the piece keeps it while it is carried: what it is, where in the piece's frame, turned how */
export interface Carried {
  part?: PartInstance;
  tool?: Tool;
  item?: ItemInstance;
  at: [number, number, number];
  yaw: number;
  lie?: 'z' | 'x';
  /** how it was turned in the piece's frame, when it hung on it or lay across it (a tool on the board): its quaternion */
  q?: [number, number, number, number];
  /** optional NdStore board spot record ([b, x, z, r, lie, up]) for tools/parts stored inside open crates */
  spot?: number[];
  /** true when `at` already records the exact seated model origin (captured by pickUp, not a shelf-surface spawn point) */
  exact?: true;
}

declare module '../../../../core/modcar/items' {
  interface ItemState {
    /** the doors and drawers of a piece of furniture standing open (their names) */
    open?: string[];
    /** what stood in a piece of furniture or open crate when carried: goes where it goes and renders inside it */
    carried?: Carried[];
  }
}

/**
 * A piece taken up with things in it carries them along while they weigh no more than this together (kg); over it,
 * 太重了，先拿走里面的东西 (docs/V3/plan/finish.md §十一 2; aligned with D5 open-crate 25 kg carry cap).
 */
export const CARRY_WITH_KG = 25;

const T = (zh: string, en: string): Text => ({ zh, en });

const FURNITURE = new Set([ND_TABLE, ND_CHAIR, ND_SOFA, ND_BOOKSHELF, ND_FRIDGE, ND_KITCHEN_STAND, ND_TOP_CABINET, ND_COT, ND_NIGHTSTAND, ND_CHAIR_FOLD, ND_DINNER_TABLE, ND_DINNER_CHAIR, ND_STOOL, ND_SOFA_2, ND_WC, ND_WALL_SHELF, ND_CABINET, ND_PEGBOARD, ND_ROD_RACK, ND_WORKBENCH, ND_RECYCLER]);
/** the big pieces: taken from where they stand in a vehicle with E held this long (Nomad Drive: on a placement surface, 0.5 s) */
const BIG = new Set([ND_TABLE, ND_SOFA, ND_BOOKSHELF, ND_FRIDGE, ND_KITCHEN_STAND, ND_TOP_CABINET, ND_COT, ND_NIGHTSTAND, ND_DINNER_TABLE, ND_SOFA_2, ND_WC, ND_WALL_SHELF, ND_CABINET, ND_PEGBOARD, ND_ROD_RACK, ND_WORKBENCH, ND_RECYCLER]);
const TAKE_HOLD_S = 0.5;
/** a door swings this far (rad), a drawer comes out this much of its depth; how quickly (s) */
const DOOR_OPEN = 1.85;
const DRAWER_OUT = 0.72;
const MOVE_S = 0.4;
/** the squares a thing placed on a board of a piece keeps to (m), from the board's back left corner */
const BOARD_CELL = 0.05;

const UP = new THREE.Vector3(0, 1, 0);

/** the heights things can be set down on, over a piece's footprint (its model's frame, m: tools/blender/items/nd_home.py) */
const SURFACES: Readonly<Record<string, readonly number[]>> = {
  [ND_TABLE]: [0.762],
  [ND_CHAIR]: [0.462],
  [ND_SOFA]: [0.445],
  [ND_BOOKSHELF]: [0.096, 0.451, 0.811, 1.171, 1.53],
  [ND_FRIDGE]: [1.36],
  [ND_KITCHEN_STAND]: [0.722],
  [ND_TOP_CABINET]: [0.63],
  [ND_COT]: [0.38],
  [ND_NIGHTSTAND]: [0.31, 0.59],
  [ND_CHAIR_FOLD]: [0.44],
  [ND_DINNER_TABLE]: [0.664],
  [ND_DINNER_CHAIR]: [0.46],
  [ND_STOOL]: [0.585],
  [ND_SOFA_2]: [0.4],
  [ND_WC]: [0.425],
  [ND_WALL_SHELF]: [0.04, 0.32],
  [ND_CABINET]: [0.39, 0.72],
  [ND_WORKBENCH]: [0.197, 0.75],
  [ND_RECYCLER]: [0.82],
};

interface Mover {
  name: string;
  obj: THREE.Object3D;
  q0: THREE.Quaternion;
  p0: THREE.Vector3;
  /** its box in the piece's frame as it is shut; and in its own frame, where it is now (what the mark meets: an open door stands aside) */
  box: PartBox;
  own: PartBox;
  door: boolean;
  /** a door: which way it swings (±1); a drawer: how far it comes out (m) */
  turn: number;
  out: number;
  t: number;
  device: GarageDevice;
}

class Piece {
  movers: Mover[] = [];
  dressedFor: THREE.Object3D | null = null;
  body: GarageDevice;
  /** its seats (a chair's one, a sofa's two): each sits one down */
  seats: GarageDevice[];
  box: PartBox | null = null;
  constructor(
    readonly sys: NdHome,
    readonly l: Loose,
  ) {
    const self = this;
    this.body = {
      id: `nd-home:${l.uid}`,
      get x() {
        return l.x;
      },
      get y() {
        return l.y + l.mid;
      },
      get z() {
        return l.z;
      },
      get radius() {
        return l.radius;
      },
      get loose() {
        return l;
      },
      get word(): Text {
        const id = l.item!.item;
        if (id === ND_COT) return T('躺下', 'Lie down');
        if ((id === ND_PEGBOARD || id === ND_ROD_RACK) && l.riding && self.sys.heldNow()) {
          return id === ND_PEGBOARD ? T('挂到 <b>工具挂板</b> 上', 'Hang on the tool board') : T('搁到 <b>鱼竿架</b> 上', 'Rest on the rod rack');
        }
        return T(`拿起 <b>${itemDef(id).name.zh}</b>`, 'Pick it up');
      },
      get card(): ItemCard {
        return itemCardKept(l.item!, itemNow(), self.sys.time);
      },
      alt: null,
      // (nd_cot: tap lies down, hold E 0.5 s grabs via player.grabDevice; other big pieces in vehicles hold primary to pick up)
      get holdS() {
        const id = l.item!.item;
        if (id === ND_COT) return undefined;
        if ((id === ND_PEGBOARD || id === ND_ROD_RACK) && l.riding && self.sys.heldNow()) return undefined;
        return BIG.has(id) && l.riding ? TAKE_HOLD_S : undefined;
      },
      holding: () => {},
      use: () => {
        const id = l.item!.item;
        if (id === ND_COT) {
          self.sys.lieOnCot(self);
          return;
        }
        const held = self.sys.heldNow();
        if ((id === ND_PEGBOARD || id === ND_ROD_RACK) && l.riding && held) {
          self.sys.hangOn(self, held);
          return;
        }
        self.sys.pickUp(self);
      },
      ...(l.item!.item === ND_COT ? { grab: () => self.sys.pickUp(self) } : {}),
      hit: (ray, reach) => {
        const b = l.item!.item === ND_RECYCLER ? RECYCLER_BOX : (self.box ?? self.sys.boxOf(l));
        if (!b) return null;
        self.box = b;
        const d = boxHit(l.obj, ray, b, reach);
        if (d === null) return null;
        // (a piece things stand in — a cupboard, a bookshelf, a fridge — where the line of sight meets the piece
        // itself: what stands in it, in front of its back, is nearer; its doors and drawers first, where they are)
        if (self.inner) {
          const m = meshHit(modelOf(l), ray, reach);
          return m === null ? null : m + 0.1;
        }
        return d + 0.1;
      },
    };
    this.inner = roomsOf(l.item!.item).some((r) => !r.top) || boardsOf(l.item!.item).length > 0;
    this.seats = (SEATS[l.item!.item] ?? []).map((s, i): GarageDevice => ({
      id: `nd-home:${l.uid}:seat:${i}`,
      get x() {
        return l.x;
      },
      get y() {
        return l.y + s.hip[1];
      },
      get z() {
        return l.z;
      },
      radius: 0.3,
      get loose() {
        return l;
      },
      get word(): Text {
        return self.sys.seatWord();
      },
      get card(): ItemCard {
        return itemCardKept(l.item!, itemNow(), self.sys.time);
      },
      alt: null,
      use: () => self.sys.sitOn(self, i),
      hit: (ray, reach) => boxHit(l.obj, ray, s.box, reach),
    }));
  }
  get item(): ItemInstance {
    return this.l.item!;
  }
  /** a van workbench's top: the left button opens what one has learnt to make (null: it is no workbench) */
  bench: GarageDevice | null = null;
  /** a mobile mini-recycler's intake device (null: not a mini-recycler) */
  recycler: GarageDevice | null = null;
  /** active 4.0 s recycling cycle on this mini-recycler (null: idle) */
  job: RecyclerJob | null = null;
  /** procedural shredder rotors & status LED for `nd_recycler` */
  rotors: [THREE.Mesh, THREE.Mesh] | null = null;
  rotorA = 0;
  led: THREE.Mesh | null = null;
  ledState: 'off' | 'ready' | 'busy' = 'off';
  recyclerBuilt = false;
  /** things stand in it (rooms inside it, or a container's boards: core/v3/nd/store.ts): the mark goes into it */
  readonly inner: boolean;
}

export class NdHome implements System<GameContext>, InteractSource {
  readonly id = 'nd-home';
  readonly budget = { cpuMs: 0.2 };
  private ctx: GameContext | null = null;
  /** its own clock (s): the cards kept */
  time = 0;
  private readonly pieces = new Map<Loose, Piece>();
  private rev = -1;
  private readonly q = new THREE.Quaternion();
  private readonly facing = new FaceTheHand();
  private readonly b3 = new THREE.Box3();
  private readonly inv = new THREE.Matrix4();
  private readonly vRec = new THREE.Vector3();
  private activeRecyclers = 0;
  /** sitting on a chair or a sofa (sit.ts) */
  sit: Sitting | null = null;
  /** Minecraft-style sleep & daytime rapid-heal on nd_cot and building beds (bedRest.ts) */
  bedRest: BedRest | null = null;

  init(ctx: GameContext): void {
    this.ctx = ctx;
    this.sit = new Sitting(ctx);
    this.bedRest = new BedRest(
      ctx,
      () => {
        if (this.sit?.on) this.sit.stand(true);
      },
      (id) => FURNITURE.has(id),
    );
    ctx.lieInBed = (pose) => void this.bedRest?.lieAt(pose);
    ctx.isResting = () => !!this.bedRest?.active;
    // (Q short-tap stow into open interior furniture shelves/cupboards; nd-store runs after and wraps this as fallback)
    const prev = ctx.player.shelver;
    ctx.player.shelver = {
      word: (t) => this.shelfWord(t) ?? prev?.word(t) ?? null,
      into: (t, held) => this.stowIntoOpen(t, held) || (prev?.into(t, held) ?? false),
    };
    ctx.loose.keeper = (l) => this.keeperOf(l);
    ctx.loose.boards = (eye, dir, box, yaw, grid, reach) => this.boardAim(eye, dir, box, yaw, grid, reach);
    // (a thing put down over a piece of furniture lands on it, as on a floor)
    const base = ctx.loose.surfaceAt;
    ctx.loose.surfaceAt = (x, z, fromY) => {
      const g = base(x, z, fromY);
      const f = this.surfaceAt(x, z, fromY);
      return f > g ? f : g;
    };
  }

  private readonly vSurf = new THREE.Vector3();

  /** the highest surface of a piece of furniture at (x, z) (world) not above fromY, −∞ none */
  surfaceAt(x: number, z: number, fromY: number): number {
    let top = -Infinity;
    const o = this.ctx?.core.origin;
    for (const p of this.pieces.values()) {
      const l = p.l;
      if (!l.resting && !l.riding) continue;
      const hs = SURFACES[p.item.item];
      const b = p.box ?? this.boxOf(l);
      if (!hs || !b) continue;
      p.box = b;
      if (l.riding && o) {
        // Account for carrier pitch/roll so countertops inside tilted RVs match topUnder raycasts accurately (#1)
        l.obj.updateMatrixWorld();
        this.vSurf.set(x - o.x, fromY - o.y, z - o.z);
        l.obj.worldToLocal(this.vSurf);
        const lx = this.vSurf.x;
        const lz = this.vSurf.z;
        if (lx < b.min[0] || lx > b.max[0] || lz < b.min[2] || lz > b.max[2]) continue;
        for (const h of hs) {
          this.vSurf.set(lx, h, lz);
          l.obj.localToWorld(this.vSurf);
          const y = this.vSurf.y + o.y;
          if (y <= fromY + 0.05 && y > top) top = y;
        }
        continue;
      }
      // (into its frame: its object is turned by −yaw about the up axis, loose.ts)
      const dx = x - l.x;
      const dz = z - l.z;
      const c = Math.cos(l.yaw);
      const sn = Math.sin(l.yaw);
      const lx = c * dx + sn * dz;
      const lz = -sn * dx + c * dz;
      if (lx < b.min[0] || lx > b.max[0] || lz < b.min[2] || lz > b.max[2]) continue;
      for (const h of hs) {
        const y = l.y + h;
        if (y <= fromY + 0.05 && y > top) top = y;
      }
    }
    return top;
  }

  /** a piece's box in its own frame (its model as it lies), null while its model is not in */
  boxOf(l: Loose): PartBox | null {
    const tb = this.ctx?.cargo.boxOf?.(heldOf(l));
    if (!tb) return null;
    return { min: [tb.minX, tb.minY, tb.minZ], max: [tb.maxX, tb.maxY, tb.maxZ] };
  }

  private refresh(ctx: GameContext): void {
    const loose = ctx.loose;
    if (loose.rev === this.rev) return;
    this.rev = loose.rev;
    const seen = new Set<Loose>();
    for (const l of loose.list) {
      if (!l.item || !FURNITURE.has(l.item.item)) continue;
      seen.add(l);
      l.device = true;
      if (!this.pieces.has(l)) {
        this.pieces.set(l, new Piece(this, l));
      }
    }
    for (const [l, p] of [...this.pieces]) {
      if (seen.has(l)) continue;
      if (p.job) this.abortRecycle(p, '回收机已移走，物品已退回');
      if (p.movers.length || p.item.item === ND_RECYCLER) ctx.loose.keepApart(l.uid, false);
      this.pieces.delete(l);
    }
  }

  /** its doors and drawers found on its model as it came in: each a device of its own */
  private dress(p: Piece, model: THREE.Object3D): void {
    p.dressedFor = model;
    p.movers = [];
    if (p.item.item === ND_RECYCLER) {
      this.dressRecycler(p, model);
      return;
    }
    const open = new Set(p.item.state?.open ?? []);
    model.updateWorldMatrix(true, true);
    this.inv.copy(model.matrixWorld).invert();
    model.traverse((o) => {
      // (the mover itself, not the meshes of its materials under it: P_door_a, not P_door_a_1)
      if (!/^P_(door|drawer)(_[a-z]+)?$/.test(o.name)) return;
      // its box in the model's frame, and where its hinge (its origin) is
      this.b3.makeEmpty();
      o.traverse((c) => {
        const m = c as THREE.Mesh;
        if (!m.isMesh) return;
        m.geometry.computeBoundingBox();
        const bb = m.geometry.boundingBox!.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(this.inv, m.matrixWorld));
        this.b3.union(bb);
      });
      if (this.b3.isEmpty()) return;
      const door = o.name.startsWith('P_door');
      const pivot = new THREE.Vector3().setFromMatrixPosition(o.matrixWorld).applyMatrix4(this.inv);
      const c = this.b3.getCenter(new THREE.Vector3());
      const name = o.name;
      // (its box in its own frame too: what the mark meets goes with it, an open door standing aside from what it shut in)
      const ownInv = new THREE.Matrix4().copy(o.matrixWorld).invert();
      const ob = new THREE.Box3();
      o.traverse((cm) => {
        const m = cm as THREE.Mesh;
        if (m.isMesh) ob.union(m.geometry.boundingBox!.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(ownInv, m.matrixWorld)));
      });
      const mv: Mover = {
        name,
        obj: o,
        q0: o.quaternion.clone(),
        p0: o.position.clone(),
        box: { min: [this.b3.min.x - 0.01, this.b3.min.y, this.b3.min.z], max: [this.b3.max.x + 0.02, this.b3.max.y, this.b3.max.z] },
        own: { min: [ob.min.x - 0.01, ob.min.y, ob.min.z], max: [ob.max.x + 0.02, ob.max.y, ob.max.z] },
        door,
        // (the leaf runs from the hinge towards its middle: its free edge comes out towards the front, +x)
        turn: Math.sign(c.z - pivot.z) || 1,
        out: (this.b3.max.x - this.b3.min.x) * DRAWER_OUT,
        t: open.has(name) ? 1 : 0,
        device: null as unknown as GarageDevice,
      };
      const l = p.l;
      const self = this;
      // (a drawer or a door a container's boards ride on — a nightstand's drawer, a fridge's door with its shelves —
      // open: the mark meets it where the line of sight meets it itself, so what stands in it or on it is nearer than
      // its box; shut, its box, its front as it is)
      const carries = boardsOf(p.item.item).some((b) => b.on === name);
      mv.device = {
        id: `nd-home:${l.uid}:${name}`,
        get x() {
          return l.x;
        },
        get y() {
          return l.y + l.mid;
        },
        get z() {
          return l.z;
        },
        radius: 0.3,
        get loose() {
          return l;
        },
        get outline() {
          return mv.obj;
        },
        get word(): Text {
          const isOpen = (p.item.state?.open ?? []).includes(name);
          const what = p.item.item === ND_FRIDGE ? '冰箱门' : '柜门';
          return door ? (isOpen ? T(`关上${what}`, 'Shut it') : T(`打开${what}`, 'Open it')) : isOpen ? T('推回抽屉', 'Push the drawer in') : T('拉开抽屉', 'Pull the drawer out');
        },
        get card(): ItemCard {
          return itemCardKept(l.item!, itemNow(), self.time);
        },
        alt: null,
        use: () => self.toggle(p, mv),
        hit: (ray, reach) => {
          const d = boxHit(mv.obj, ray, mv.own, reach);
          return d === null || !carries || mv.t === 0 ? d : meshHit(mv.obj, ray, reach);
        },
      };
      p.movers.push(mv);
      // (as it stands: a door left open stands open when the piece's model comes in again — a game gone on with)
      this.pose(mv);
    });
    if (p.movers.length) this.ctx?.loose.keepApart(p.l.uid, true);
    p.box = null;
  }

  /** a door swung, a drawer pulled out, as far as it has gone (mv.t: 0 shut … 1 open) */
  private pose(mv: Mover): void {
    const k = mv.t * mv.t * (3 - 2 * mv.t);
    if (mv.door) {
      this.q.setFromAxisAngle(UP, mv.turn * DOOR_OPEN * k);
      mv.obj.quaternion.copy(mv.q0).multiply(this.q);
    } else mv.obj.position.set(mv.p0.x + mv.out * k, mv.p0.y, mv.p0.z);
  }

  toggle(p: Piece, mv: Mover): void {
    const ctx = this.ctx!;
    const st = (p.item.state ??= {});
    const open = new Set(st.open ?? []);
    const now = !open.has(mv.name);
    if (now) open.add(mv.name);
    else open.delete(mv.name);
    if (open.size) st.open = [...open].sort();
    else delete st.open;
    this.doorRev++;
    ctx.loose.touch(p.l);
    ctx.sound(mv.door ? (now ? 'door_open' : 'door_house_close') : 'container_open', 0.4);
    // Unstash deferred site-spawned closed-cupboard contents on first door open (zero-leak ownership protocol)
    if (
      now &&
      st.carried?.length &&
      (p.l.resting || p.l.riding) &&
      Math.abs(p.l.obj.position.x - p.l.x) + Math.abs(p.l.obj.position.y - p.l.y) + Math.abs(p.l.obj.position.z - p.l.z) < 0.01
    ) {
      this.unstash(p);
    }
    // (a piece that holds things opened — a fridge's door, a nightstand's drawer: what is in it stands in it, v3/nd-store)
  }

  /** a van workbench's top as a device: the left button opens its list (a held press on the piece takes it up, as any big piece) */
  private benchDevice(p: Piece): GarageDevice {
    const l = p.l;
    const self = this;
    return {
      id: `nd-home:${l.uid}:bench`,
      get x() {
        return l.x;
      },
      get y() {
        return l.y + 0.9;
      },
      get z() {
        return l.z;
      },
      radius: 0.4,
      get loose() {
        return l;
      },
      get word(): Text {
        return self.benchWhy(p) ? T('查看车载工作台（断电）', 'Browse portable bench (no power)') : T('打开车载工作台', 'Open portable workbench');
      },
      get why(): Text | null {
        return null;
      },
      get card(): ItemCard {
        return itemCardKept(l.item!, itemNow(), self.time);
      },
      alt: null,
      use: () => {
        self.openVanBench(p);
      },
      // (its top and what stands over it: the slab, the vice, the lamp)
      hit: (ray, reach) => boxHit(l.obj, ray, { min: [-0.3, 0.8, -0.58], max: [0.3, 1.0, 0.58] }, reach),
    };
  }

  private withinReach(l: Loose): boolean {
    const w = this.ctx?.player.walker;
    return !!w && Math.hypot(l.x - w.x, l.z - w.z) < 2.6;
  }

  pickUp(p: Piece): boolean {
    const ctx = this.ctx!;
    if (this.sit?.on || this.bedRest?.active) {
      ctx.player.flashWhy('先起身');
      return true;
    }
    if (p.job) {
      this.abortRecycle(p, '已中止回收并退回物品');
      return true;
    }
    // what stands in it goes with it — when that is light enough to carry in it (preserving any deferred closed-door carried loot)
    const deferred = p.item.state?.carried;
    const weightOfEntry = (h: NonNullable<Held>): number => massOf(h) + (h.kind === 'item' ? carriedMassOf(h.item) : 0);
    const deferredKg = (deferred ?? []).reduce(
      (a, c) => a + weightOfEntry(c.part ? { kind: 'part', inst: c.part } : c.tool ? { kind: 'tool', tool: c.tool } : { kind: 'item', item: c.item! }),
      0,
    );
    const inIt = this.contentsOf(p);
    const kg = deferredKg + inIt.reduce((a, t) => a + weightOfEntry(heldOf(t.l)), 0);
    if (kg > CARRY_WITH_KG) {
      ctx.player.flashWhy('太重了，先拿走里面的东西');
      return true;
    }
    p.l.obj.updateMatrixWorld(true);
    const pq = p.l.obj.getWorldQuaternion(new THREE.Quaternion()).invert();
    const invLieZ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI / 2);
    const invLieX = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
    const relEuler = new THREE.Euler(0, 0, 0, 'YXZ');
    const carried: Carried[] = inIt.map((t) => {
      t.l.obj.updateMatrixWorld(true);
      const relQ = pq.clone().multiply(t.l.obj.getWorldQuaternion(new THREE.Quaternion()));
      const q = t.room < 0 ? relQ : null;
      let relYaw = t.l.yaw - p.l.yaw;
      if (t.room >= 0 && p.l.riding) {
        const flatQ = t.l.lie ? relQ.clone().multiply(t.l.lie === 'z' ? invLieZ : invLieX) : relQ;
        relYaw = -relEuler.setFromQuaternion(flatQ, 'YXZ').y;
      }
      return {
        ...(t.l.part ? { part: t.l.part } : t.l.tool ? { tool: t.l.tool } : { item: t.l.item! }),
        at: [t.lx, t.ly, t.lz] as [number, number, number],
        yaw: relYaw,
        exact: true as const,
        ...(t.l.lie ? { lie: t.l.lie } : {}),
        ...(q ? { q: [q.x, q.y, q.z, q.w] as [number, number, number, number] } : {}),
      };
    });
    const merged = deferred?.length ? (carried.length ? [...deferred, ...carried] : deferred) : carried;
    const st = (p.item.state ??= {});
    if (merged.length) st.carried = merged;
    if (!ctx.player.takeLoose(p.l)) {
      if (deferred?.length) st.carried = deferred;
      else delete st.carried;
      ctx.player.flashWhy('手满了');
      return false;
    }
    for (const t of inIt) {
      this.hidden.delete(t.l);
      t.l.shut = false;
      ctx.loose.keepApart(t.l.uid, false);
      ctx.loose.remove(t.l);
    }
    return true;
  }

  // ------------------------------------------------------------------ what stands in a piece (rooms.ts)

  private readonly v3 = new THREE.Vector3();
  private readonly v3b = new THREE.Vector3();
  private readonly m4 = new THREE.Matrix4();
  /** the things not drawn: behind the shut doors of a piece (the piece they stand in) */
  private readonly hidden = new Map<Loose, Piece>();
  /** the piece each thing stands in, by name (as of keptRev) */
  private readonly kept = new Map<Loose, string>();
  private keptRev = -1;
  private hideRev = -1;
  /** goes up whenever a door or a drawer is opened or shut; the count the hiding last looked at */
  private doorRev = 0;
  private hideDoors = -1;

  /** a point of the world in a piece's own frame (its model's) */
  private toPiece(p: Piece, x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 {
    const o = this.ctx!.core.origin;
    p.l.obj.updateMatrixWorld();
    return p.l.obj.worldToLocal(out.set(x - o.x, y - o.y, z - o.z));
  }

  /**
   * What stands in a piece's rooms, each with where in the piece's frame and in which room: the things lying about
   * that ride what it rides (or lie about as it does), not furniture themselves.
   */
  contentsOf(p: Piece): { l: Loose; room: number; lx: number; ly: number; lz: number }[] {
    const ctx = this.ctx;
    const rooms = roomsOf(p.item.item);
    if (!ctx || (!rooms.length && !HANGS[p.item.item])) return [];
    const out: { l: Loose; room: number; lx: number; ly: number; lz: number }[] = [];
    const on = p.l.riding?.on ?? null;
    const hang = HANGS[p.item.item];
    for (const t of ctx.loose.list) {
      if (t === p.l || (t.item && FURNITURE.has(t.item.item)) || (t.riding?.on ?? null) !== on || (!t.resting && !t.riding)) continue;
      if (Math.abs(t.x - p.l.x) > 2 || Math.abs(t.z - p.l.z) > 2 || Math.abs(t.y - p.l.y) > 2.6) continue;
      const q = this.toPiece(p, t.x, t.y, t.z, this.v3);
      // (what hangs on a board or lies across a rack: within its box, no room's floor under it)
      if (hang) {
        if (t.stow === HUNG && q.x >= hang.lo[0] && q.x <= hang.hi[0] && q.y >= hang.lo[1] && q.y <= hang.hi[1] && q.z >= hang.lo[2] && q.z <= hang.hi[2]) out.push({ l: t, room: -1, lx: q.x, ly: q.y, lz: q.z });
        continue;
      }
      const room = roomAt(p.item.item, q.x, q.y, q.z);
      if (room >= 0) out.push({ l: t, room, lx: q.x, ly: q.y, lz: q.z });
    }
    return out;
  }

  /** a piece put down again with what it carried: each thing stands in it where it stood */
  private unstash(p: Piece): void {
    const ctx = this.ctx!;
    const list = p.item.state?.carried;
    if (!list?.length) return;
    delete p.item.state!.carried;
    if (p.item.state && !Object.keys(p.item.state).length) delete p.item.state;
    const o = ctx.core.origin;
    p.l.obj.updateMatrixWorld(true);
    const pq = p.l.obj.getWorldQuaternion(new THREE.Quaternion());
    const on = p.l.riding?.on;
    for (const c of list) {
      const w = p.l.obj.localToWorld(this.v3.set(c.at[0], c.at[1], c.at[2]));
      const x = w.x + o.x;
      const y = w.y + o.y;
      const z = w.z + o.z;
      const yaw = p.l.yaw + c.yaw;
      const t = c.part ? ctx.loose.addPart(c.part, x, y, z, yaw) : c.tool ? ctx.loose.addTool(c.tool, x, y, z, yaw) : c.item ? ctx.loose.addItem(c.item, x, y, z, yaw) : null;
      if (!t) continue;
      if (c.lie) t.lie = c.lie;
      // (what hung on it hangs on it again, turned as it was — where the piece hangs on a wall again; else it stands by it)
      if (c.q && on) {
        const wq = pq.clone().multiply(new THREE.Quaternion(c.q[0], c.q[1], c.q[2], c.q[3]));
        this.rideAt(t, on, w, wq);
        continue;
      }
      if (c.exact || c.lie) {
        // `c.at` is already the exact seated model origin from pickUp(): never double-apply seat(..., center=true),
        // and preserve full 3D furniture tilt when unstashing onto a pitched/rolled vehicle.
        if (on) {
          on.frame.updateMatrixWorld(true);
          const localQ = new THREE.Quaternion().setFromAxisAngle(UP, -(c.yaw ?? 0));
          if (c.lie === 'z') localQ.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2));
          else if (c.lie === 'x') localQ.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2));
          const wq = pq.clone().multiply(localQ);
          const pos = on.frame.worldToLocal(w.clone());
          const rot = on.frame.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(wq);
          ctx.loose.ride(t, on, { pos, rot });
          t.stow = p.l.stow;
          t.touched = true;
          const v = ctx.vehicles.find((vh) => (vh as unknown) === on);
          if (v) ctx.cargo.weigh(v);
        } else {
          ctx.loose.rest(t);
          t.touched = true;
        }
        continue;
      }
      ctx.loose.seat(t, y, false, true);
      this.settle(p, t);
    }
    ctx.loose.touch(p.l);
  }

  /** a thing stood in a piece stays where it is: riding what the piece rides (in its zone), or at rest */
  private settle(p: Piece, t: Loose): void {
    const ctx = this.ctx!;
    const on = p.l.riding?.on;
    if (on) {
      ctx.loose.ride(t, on);
      t.stow = p.l.stow;
      const v = ctx.vehicles.find((x) => (x as unknown) === on);
      if (v) ctx.cargo.weigh(v);
    } else ctx.loose.rest(t);
    t.touched = true;
  }

  /** what Q short-tap would do with the thing in the hands, the mark on an open interior shelf/cupboard: its line (null: nothing) */
  private shelfWord(t: unknown): string | null {
    const p = this.pieceOfTarget(t);
    if (!p) return null;
    if (p.item.item === ND_PEGBOARD) return '挂到 <b>工具挂板</b> 上';
    if (p.item.item === ND_ROD_RACK) return '搁到 <b>鱼竿架</b> 上';
    const held = this.ctx?.player.held;
    if (held?.kind === 'item' && FURNITURE.has(held.item.item)) return null;
    return this.hasOpenRoom(p, this.moverOfTarget(t)) ? `放进 <b>${itemDef(p.item.item).name.zh}</b>` : null;
  }

  /** a thing riding a carrier at a place and a turn of the world (render space): hung, not stood */
  private rideAt(t: Loose, on: NonNullable<Loose['riding']>['on'], world: THREE.Vector3, wq: THREE.Quaternion): void {
    const ctx = this.ctx!;
    on.frame.updateMatrixWorld(true);
    const pos = on.frame.worldToLocal(world.clone());
    const rot = on.frame.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(wq);
    ctx.loose.ride(t, on, { pos, rot });
    t.stow = HUNG;
    t.touched = true;
    const v = ctx.vehicles.find((x) => (x as unknown) === on);
    if (v) ctx.cargo.weigh(v);
  }

  heldNow(): Held {
    return this.ctx?.player.held ?? null;
  }

  /**
   * Hang a tool on a wall-mounted pegboard or rest a fishing rod on a rod rack (LMB tap with the item held).
   */
  hangOn(p: Piece, held: NonNullable<Held>): boolean {
    const ctx = this.ctx!;
    const on = p.l.riding?.on;
    const board = p.item.item === ND_PEGBOARD;
    if (!on) {
      ctx.player.flashWhy(board ? '先把挂板挂到车厢墙上' : '先把竿架挂到车厢墙上');
      return true;
    }
    const key = held.kind === 'tool' ? `tool:${held.tool.kind}` : held.kind === 'item' ? held.item.item : `part:${held.inst.part}`;
    const there = this.contentsOf(p);
    const keyOf = (l: Loose): string => (l.tool ? `tool:${l.tool.kind}` : l.item ? l.item.item : `part:${l.part?.part}`);
    const b = ctx.cargo.boxOf(held);
    if (!b) return true;
    const dims = [b.maxX - b.minX, b.maxY - b.minY, b.maxZ - b.minZ];
    const long = dims.indexOf(Math.max(...dims));
    const m = new THREE.Matrix4();
    let at: THREE.Vector3;
    const corners = (mm: THREE.Matrix4): THREE.Box3 => {
      const bb = new THREE.Box3();
      for (const x of [b.minX, b.maxX]) for (const y of [b.minY, b.maxY]) for (const z of [b.minZ, b.maxZ]) bb.expandByPoint(this.v3.set(x, y, z).applyMatrix4(mm));
      return bb;
    };
    if (board) {
      const i = pegFor(key, there.map((c) => keyOf(c.l)));
      if (i < 0) {
        ctx.player.flashWhy(PEGS.some((g) => g.takes.includes(key)) ? '它的钩子上已经挂着东西' : '挂板上没有它的钩子');
        return true;
      }
      // its long side up the wall, then its thinner side out of the wall
      if (long === 0) m.makeRotationZ(Math.PI / 2);
      else if (long === 2) m.makeRotationX(-Math.PI / 2);
      let bb = corners(m);
      if (bb.max.x - bb.min.x > bb.max.z - bb.min.z) {
        m.premultiply(new THREE.Matrix4().makeRotationY(Math.PI / 2));
        bb = corners(m);
      }
      const g = PEGS[i];
      // (standing on the board's ledge under its hook, its back on the board's face)
      at = new THREE.Vector3(0.008 - bb.min.x, LEDGE_Y - bb.min.y, g.z - (bb.min.z + bb.max.z) / 2);
    } else {
      if (!(held.kind === 'item' && itemDef(held.item.item).cat === 'rod')) {
        ctx.player.flashWhy('竿架上只搁鱼竿');
        return true;
      }
      // (which rests are taken: a rod lying within a hand's height of one)
      const free = RACK.findIndex((y) => !there.some((c) => Math.abs(c.ly - y) < 0.07));
      if (free < 0) {
        ctx.player.flashWhy('竿架搁满了');
        return true;
      }
      // its long side along the wall
      if (long === 0) m.makeRotationY(Math.PI / 2);
      else if (long === 1) m.makeRotationX(Math.PI / 2);
      const bb = corners(m);
      at = new THREE.Vector3(RACK_OUT - (bb.min.x + bb.max.x) / 2, RACK[free] - bb.min.y, -(bb.min.z + bb.max.z) / 2);
    }
    p.l.obj.updateMatrixWorld(true);
    const world = new THREE.Matrix4().multiplyMatrices(p.l.obj.matrixWorld, new THREE.Matrix4().makeTranslation(at.x, at.y, at.z).multiply(m));
    const wp = new THREE.Vector3();
    const wq = new THREE.Quaternion();
    world.decompose(wp, wq, new THREE.Vector3());
    const o = ctx.core.origin;
    const l = held.kind === 'part' ? ctx.loose.addPart(held.inst, wp.x + o.x, wp.y + o.y, wp.z + o.z, 0) : held.kind === 'tool' ? ctx.loose.addTool(held.tool, wp.x + o.x, wp.y + o.y, wp.z + o.z, 0) : ctx.loose.addItem(held.item, wp.x + o.x, wp.y + o.y, wp.z + o.z, 0);
    this.rideAt(l, on, wp, wq);
    ctx.player.held = null;
    ctx.sound('putdown', Math.min(1, massOf(held) / 6));
    return true;
  }

  // ------------------------------------------------------------------ the van workbench

  /** can the workbench work: riding in a vehicle with engine running (alternator direct supply) or battery above 20% (null), or why not */
  private benchWhy(p: Piece): Text | null {
    const v = this.ctx?.vehicles.find((x) => (x as unknown) === p.l.riding?.on);
    if (!v) return T('放进有电的车里才能用', 'It works in a vehicle with power');
    if (v.sys.running) return null;
    return (v.sys.applianceLevel() ?? 0) > 0 ? null : T('没电', 'No power');
  }

  private vanBenchUi: CraftUi | null = null;
  private vanBenchStudio: BenchStudio | null = null;
  private vanBenchPiece: Piece | null = null;

  private nameOfMakes(m: Makes): string {
    if (m.kind === 'tool') {
      return m.tool === 'scraper'
        ? SCRAPERS[m.tier ?? 1].name.zh
        : toolName(newTool(m.tool, { litres: 0, ...(m.tier ? { tier: m.tier } : {}), ...(m.colour !== undefined ? { colour: m.colour } : {}) }));
    }
    if (m.kind === 'item') return itemDef(m.item).name.zh;
    return m.tire ? `${partDef(m.part).name.zh} + ${partDef(m.tire).name.zh}` : partDef(m.part).name.zh;
  }

  /** Open the unified CraftUi in portable van-workbench mode with zero-clipping BenchStudio 3D preview. */
  openVanBench(p: Piece): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const self = this;
    this.vanBenchPiece = p;
    if (!this.vanBenchStudio && ctx.core?.renderer) {
      this.vanBenchStudio = new BenchStudio(ctx.core);
    }
    if (!this.vanBenchUi) {
      this.vanBenchUi = new CraftUi(ctx.ui.root, {
        title: '车载工作台',
        portable: true,
        rows: (): CraftRow[] => {
          const host = ctx as unknown as { iconOf?(h: NonNullable<Held>): string | null };
          return RECIPES.filter((r) => recipeOpen(r, ctx.learned ?? new Set())).map((r) => {
            const h = heldOfMakes(r.makes);
            return {
              recipe: r,
              open: true,
              name: self.nameOfMakes(r.makes),
              icon: host.iconOf?.(h) ?? null,
              card: ctx.player.cardOf(h),
              hits: hits(r.cost),
            };
          });
        },
        stock: () => ({ scrap: ctx.stock?.scrap ?? 0, components: ctx.stock?.components ?? 0 }),
        powerWhy: () => {
          const piece = self.vanBenchPiece;
          if (!piece) return '未就绪';
          return self.benchWhy(piece)?.zh ?? null;
        },
        statusBadge: () => {
          const piece = self.vanBenchPiece;
          if (!piece) return null;
          const v = ctx.vehicles.find((x) => (x as unknown) === piece.l.riding?.on);
          if (!v) return '未放入车内';
          if (v.sys.running) return '引擎直供电';
          const batPct = Math.round((v.sys.dash.battery ?? 0) * 100);
          return (v.sys.applianceLevel() ?? 0) > 0 ? `车电 ${batPct}%` : `电量不足 (${batPct}%)`;
        },
        craft: (id) => {
          const piece = self.vanBenchPiece;
          if (!piece) return;
          self.craftOnVanBench(piece, recipeDef(id));
        },
        close: () => self.closeVanBench(),
        onEscapeHint: () => ctx.ui.say('按 E 离开工作台', 1.8),
        onSelect: (id) => {
          if (self.vanBenchStudio && ctx.loose) {
            self.vanBenchStudio.showRecipe(id, ctx.loose, (rid) => heldOfMakes(recipeDef(rid).makes));
          }
        },
        onPreviewDrag: (dx, dy) => self.vanBenchStudio?.drag(dx, dy),
      });
    }
    this.vanBenchStudio?.open();
    this.vanBenchUi.show();
    ctx.setPortableBench?.({
      get open() {
        return !!self.vanBenchUi?.open;
      },
      key: (code: string) => !!self.vanBenchUi?.key(code),
      close: () => self.closeVanBench(),
    });
  }

  closeVanBench(): void {
    if (!this.vanBenchUi?.open) return;
    this.vanBenchUi.hide();
    this.vanBenchStudio?.close();
    this.vanBenchPiece = null;
    this.ctx?.setPortableBench?.(null);
  }

  private craftOnVanBench(p: Piece, r: Recipe): boolean {
    const ctx = this.ctx!;
    const stock = ctx.stock;
    if (!stock) return false;
    const short = shortOf(stock as Stock, r.cost);
    if (short) {
      ctx.ui.say(`还差 ${short.n} ${MATERIALS[short.mat].name.zh}`, 2.5);
      return false;
    }
    const v = ctx.vehicles.find((x) => (x as unknown) === p.l.riding?.on);
    if (!v) {
      ctx.ui.say('放进有电的车里才能用', 2);
      return false;
    }
    const needKwh = benchKwhOf(r);
    const engineSupplies = !!v.sys.running;
    if (!engineSupplies) {
      const avail = vehicleBatteryAvailKwh(v);
      const hasPower = avail !== null ? avail + 1e-9 >= needKwh : (v.sys.applianceLevel() ?? 0) > 0;
      if (!hasPower) {
        ctx.ui.say('没电', 2);
        return false;
      }
    }
    const made = heldOfMakes(r.makes);
    // Transactional order (M3 §6.5): validate intoHands() BEFORE spending stock or deducting battery power
    if (intoHands(ctx as never, made) > 0) return false;
    if (!engineSupplies) {
      v.sys.drawAppliances(needKwh, BENCH_DRAW_DT);
    }
    spend(stock as Stock, r.cost);
    const delta: Partial<Record<(typeof MATERIAL_IDS)[number], number>> = {};
    for (const mm of MATERIAL_IDS) if (r.cost[mm]) delta[mm] = -(r.cost[mm] ?? 0);
    ctx.stockChanged?.(delta);
    ctx.sound('craft_done', 0.8);
    ctx.ui.say(`做好了：${this.nameOfMakes(r.makes)}`, 2.2);
    return true;
  }

  /** Legacy compatibility helper (returns null/list only if external test harness calls benchList directly) */
  private benchList(p: Piece): ListSource {
    const ctx = this.ctx!;
    const self = this;
    const open = (): readonly Recipe[] => RECIPES.filter((r) => recipeOpen(r, ctx.learned ?? new Set()));
    let last: readonly Recipe[] = [];
    const costWords = (r: Recipe): string =>
      MATERIAL_IDS.filter((mm) => (r.cost[mm] ?? 0) > 0)
        .map((mm) => `${MATERIALS[mm].name.zh} ${r.cost[mm]}`)
        .join(' · ');
    return {
      title: '车载工作台',
      head: '学会了的做法',
      empty: '还没学会什么：路上找到图纸，拿在手里学会',
      takeWord: '制作',
      near: () => ctx.loose.list.includes(p.l) && self.withinReach(p.l) && !self.benchWhy(p),
      version: () => `${open().length}:${ctx.stock?.scrap ?? 0}:${ctx.stock?.components ?? 0}`,
      rows: () => {
        last = open();
        return last.map((r) => ({ zone: costWords(r), name: r.name.zh, mass: 0, icon: (ctx as unknown as { iconOf?(h: NonNullable<Held>): string | null }).iconOf?.(heldOfMakes(r.makes)) ?? null }));
      },
      load: () => 0,
      takeAt: (i) => {
        const r = last[i];
        return r ? self.craftOnVanBench(p, r) : false;
      },
    };
  }

  // ------------------------------------------------------------------ the mobile mini-recycler (nd_recycler)

  /** Build the compact 0.60 × 0.70 m industrial mini-recycler mesh in `extraOf(p.l)` and suppress cupboard doors. */
  private dressRecycler(p: Piece, model: THREE.Object3D | null): void {
    if (model) model.visible = false;
    this.ctx?.loose.keepApart(p.l.uid, true);
    p.box = RECYCLER_BOX;
    if (p.recyclerBuilt) return;
    p.recyclerBuilt = true;
    const a = getRecyclerAssets();
    const g = extraOf(p.l);
    const root = new THREE.Group();
    root.name = 'nd-home:mini-recycler';
    // Four rubber feet
    for (const fx of [-0.22, 0.22]) {
      for (const fz of [-0.27, 0.27]) {
        const foot = new THREE.Mesh(a.footGeo, a.darkMat);
        foot.position.set(fx, 0.02, fz);
        root.add(foot);
      }
    }
    // Main compact industrial cabinet body
    const body = new THREE.Mesh(a.bodyGeo, a.bodyMat);
    body.position.set(0, 0.31, 0);
    body.castShadow = true;
    body.receiveShadow = true;
    root.add(body);
    // Safety-amber collar band
    const band = new THREE.Mesh(a.bandGeo, a.trimMat);
    band.position.set(0, 0.57, 0);
    root.add(band);
    // Top intake hopper walls (0.50 × 0.56 m opening)
    for (const sx of [-0.23, 0.23]) {
      const w = new THREE.Mesh(a.wallXGeo, a.darkMat);
      w.position.set(sx, 0.72, 0);
      root.add(w);
    }
    for (const sz of [-0.265, 0.265]) {
      const w = new THREE.Mesh(a.wallZGeo, a.darkMat);
      w.position.set(0, 0.72, sz);
      root.add(w);
    }
    const throat = new THREE.Mesh(a.throatGeo, a.darkMat);
    throat.position.set(0, 0.61, 0);
    root.add(throat);
    // Twin counter-rotating steel shredder rotors
    const rotorA = new THREE.Mesh(a.rotorGeo, a.steelMat);
    rotorA.position.set(-0.085, 0.68, 0);
    const rotorB = new THREE.Mesh(a.rotorGeo, a.steelMat);
    rotorB.position.set(0.085, 0.68, 0);
    root.add(rotorA, rotorB);
    p.rotors = [rotorA, rotorB];
    // Status LED on front bezel
    const led = new THREE.Mesh(a.ledGeo, a.ledOffMat);
    led.position.set(0.295, 0.57, 0.22);
    root.add(led);
    p.led = led;
    p.ledState = 'off';
    g.add(root);
  }

  private recyclerVehicle(p: Piece): ModVehicle | null {
    const on = p.l.riding?.on;
    const ctx = this.ctx;
    if (!on || !ctx) return null;
    for (let i = 0; i < ctx.vehicles.length; i++) {
      const v = ctx.vehicles[i];
      if ((v as unknown) === on) return v;
    }
    return null;
  }

  /** Net alternator + solar surplus (W) while engine is running; -Infinity when engine is off. */
  private vehicleAltSurplusW(v: ModVehicle): number {
    if (!v.sys.running) return -Infinity;
    const alt = v.sys.altW > 0 ? v.sys.altW : v.sys.derived ? alternatorWattsOf(v.sys.derived.peakKw) : alternatorWattsOf(60);
    return alt + (v.sys.solarW ?? 0) - (v.sys.carLoadW ?? 0) - (v.sys.applianceW ?? 0);
  }

  /** True when vehicle `v` can supply `RECYCLER_W` (350 W) via running alternator or battery headroom above STARTER_KEEP (20%). */
  private recyclerHasPower(v: ModVehicle, ctx: GameContext): boolean {
    if (v.sys.running && this.vehicleAltSurplusW(v) >= RECYCLER_W) return true;
    const avail = vehicleBatteryAvailKwh(v);
    if (avail !== null && avail <= 1e-6) return false;
    const pEnv = ctx.powerEnvOf?.(v);
    if (typeof v.sys.canPowerAppliance === 'function') {
      return v.sys.canPowerAppliance((v.sys.applianceW ?? 0) + RECYCLER_W, pEnv);
    }
    return (v.sys.applianceLevel?.() ?? 0) > 0;
  }

  private recyclerWhy(p: Piece): Text | null {
    if (p.job) return T('正在回收中', 'Recycling in progress');
    const v = this.recyclerVehicle(p);
    if (!v) return T('放进有电的车里才能用', 'It works in a vehicle with power');
    if (!this.ctx || !this.recyclerHasPower(v, this.ctx)) return T('没电（保留 20% 启车保护）', 'No power (20% starter reserve)');
    return T('拿着东西来回收', 'Hold an item to recycle');
  }

  private recyclerCard(p: Piece): ItemCard {
    const ctx = this.ctx;
    const v = this.recyclerVehicle(p);
    const hasPower = !!(v && ctx && this.recyclerHasPower(v, ctx));
    const stock = ctx?.stock;
    const held = ctx?.player.held ?? null;
    const job = p.job;
    const sScrap = stock?.scrap ?? 0;
    const sComp = stock?.components ?? 0;
    const powerLabel = !v ? '未装车' : v.sys.running && this.vehicleAltSurplusW(v) >= RECYCLER_W ? '引擎直供' : hasPower ? '电瓶供电' : '电量不足 (20%保护)';
    const card: ItemCard = {
      key: `nd-recycler:${p.l.uid}:${job ? Math.floor(job.t * 10) : -1}:${powerLabel}:${sScrap}:${sComp}:${held ? heldName(held) : ''}`,
      icon: 'device',
      cat: '车载设备',
      name: '车载迷你回收机',
      stars: 4,
      badges: [{ text: '60% 向下取整 · 350W · 4秒', tone: 'note' }],
      blurb: '紧凑型车载迷你回收机：受 20% 启车电量保护，每 4 秒拆解一件物品并按 60% 向下取整返还材料（1 元件电子小件建议留给路边 100% 大回收机）。',
      rows: [
        { value: powerLabel, label: '电源', tone: hasPower ? 'good' : 'bad' },
        { value: String(sScrap), label: MATERIALS.scrap.name.zh },
        { value: String(sComp), label: MATERIALS.components.name.zh },
      ],
      bars: [],
      notes: [],
      foot: { mass: itemDef(ND_RECYCLER).mass },
    };
    if (job) {
      const pct = Math.min(100, Math.round((job.t / RECYCLER_S) * 100));
      card.rows.push({ value: heldName(job.held), label: '正在拆解' });
      card.bars.push({
        label: '回收进度',
        value: Math.min(RECYCLER_S, job.t),
        max: RECYCLER_S,
        text: `${pct}% · ${Math.min(RECYCLER_S, job.t).toFixed(1)} / ${RECYCLER_S.toFixed(1)} s`,
        tone: 'mid',
      });
    }
    if (!v) {
      card.notes.push({ text: '放进有电的车里才能使用', tone: 'warn' });
    } else if (!hasPower) {
      card.notes.push({ text: '电瓶留有 20% 启车保护，请启动引擎或晒太阳充电', tone: 'warn' });
    }
    if (held && !job) {
      if (held.kind === 'item' && isFoodOrConsumableDef(itemDef(held.item.item))) {
        card.notes.push({ text: '食物和食材不能回收', tone: 'warn' });
      } else if (hasNonEmptyContents(held)) {
        card.notes.push({ text: '请先清空里面物品', tone: 'warn' });
      } else {
        const full = salvageOfHeld(held);
        if ((full.scrap ?? 0) > 0 || (full.components ?? 0) > 0) {
          const cmp = formatRecyclerCompare(full);
          card.notes.push({ text: cmp.line1Zh, tone: cmp.losesAllComponents ? 'warn' : 'ok' });
          card.notes.push({ text: cmp.line2Zh, tone: 'info' });
          if (cmp.losesAllComponents) {
            card.notes.push({ text: '提示：仅含 1 个元件的物品在迷你机上返还 0 元件，建议留给路边大回收机！', tone: 'warn' });
          }
        } else {
          card.notes.push({ text: '当前手持物品无法回收', tone: 'warn' });
        }
      }
    }
    return card;
  }

  /** Mobile mini-recycler intake device: LMB with recyclable item feeds the 4.0 s cycle; Hold LMB empty-handed picks it up. */
  private recyclerDevice(p: Piece): GarageDevice {
    const l = p.l;
    const self = this;
    return {
      id: `nd-home:${l.uid}:recycler`,
      get x() {
        return l.x;
      },
      get y() {
        return l.y + 0.68;
      },
      get z() {
        return l.z;
      },
      radius: 0.42,
      get loose() {
        return l;
      },
      get word(): Text {
        return p.job ? T('正在回收中', 'Recycling') : T('回收', 'Recycle');
      },
      get why(): Text | null {
        return self.recyclerWhy(p);
      },
      get card(): ItemCard {
        return self.recyclerCard(p);
      },
      alt: null,
      grabbable: () => heldOf(l),
      grab: () => self.pickUp(p),
      take: (h) => {
        if (h.kind === 'item' && isFoodOrConsumableDef(itemDef(h.item.item))) {
          return { ok: false, word: T('食物和食材不能回收', 'Food cannot be recycled') };
        }
        if (hasNonEmptyContents(h)) {
          return { ok: false, word: T('请先清空里面物品', 'Empty items inside first') };
        }
        const full = salvageOfHeld(h);
        if ((full.scrap ?? 0) <= 0 && (full.components ?? 0) <= 0) {
          return { ok: false, word: T('无法回收', 'Cannot be recycled') };
        }
        if (p.job) {
          return { ok: false, word: T('正在回收中', 'Recycling in progress') };
        }
        const v = self.recyclerVehicle(p);
        if (!v) {
          return { ok: false, word: T('放进有电的车里才能用', 'It works in a vehicle with power') };
        }
        if (!self.ctx || !self.recyclerHasPower(v, self.ctx)) {
          return { ok: false, word: T('没电（保留 20% 启车保护）', 'No power (20% starter reserve)') };
        }
        return { ok: true, word: formatRecyclerCompare(full).promptWord };
      },
      useWith: (h) => void self.startRecycle(p, h),
      use: () => {
        const v = self.recyclerVehicle(p);
        if (!v || !self.ctx || !self.recyclerHasPower(v, self.ctx)) self.ctx?.sound('no_power', 0.7);
      },
      hit: (ray, reach) => boxHit(l.obj, ray, RECYCLER_BOX, reach),
    };
  }

  /** Safely return `h` to player hands if room exists, else spawn beside `p` (riding its vehicle when applicable) so nothing is ever lost. */
  private returnHeldSafe(ctx: GameContext, p: Piece, h: NonNullable<Held>): void {
    const left = ctx.player.receive(h);
    if (left <= 0) {
      const at = ctx.player.slots.indexOf(h);
      if (at >= 0) ctx.player.sel = at;
      return;
    }
    const x = p.l.x;
    const y = p.l.y + 0.86;
    const z = p.l.z;
    const dropped =
      h.kind === 'part'
        ? ctx.loose.addPart(h.inst, x, y, z, p.l.yaw)
        : h.kind === 'tool'
          ? ctx.loose.addTool(h.tool, x, y, z, p.l.yaw)
          : ctx.loose.addItem(h.item, x, y, z, p.l.yaw);
    const on = p.l.riding?.on;
    if (on && ctx.vehicles.some((v) => (v as unknown) === on)) {
      this.settle(p, dropped);
    } else {
      ctx.loose.rest(dropped);
      dropped.touched = true;
    }
  }

  private makeRecyclerBar(ctx: GameContext): { barEl: HTMLDivElement | null; barFill: HTMLElement | null; barText: HTMLSpanElement | null } {
    if (typeof document === 'undefined' || !ctx.ui?.root) return { barEl: null, barFill: null, barText: null };
    if (!document.getElementById('mc-mrec-css')) {
      const st = document.createElement('style');
      st.id = 'mc-mrec-css';
      st.textContent = MINI_REC_CSS;
      document.head.appendChild(st);
    }
    const barEl = document.createElement('div');
    barEl.className = 'mc-mrec-bar';
    const barText = document.createElement('span');
    barText.textContent = `回收中 0% · 0.0 / ${RECYCLER_S.toFixed(1)}s`;
    const tr = document.createElement('div');
    tr.className = 'tr';
    const barFill = document.createElement('i');
    tr.appendChild(barFill);
    barEl.append(barText, tr);
    ctx.ui.root.appendChild(barEl);
    return { barEl, barFill, barText };
  }

  /** Begin a 4.0 s, 350 W recycling cycle on `p` without destroying `h` until completion. */
  startRecycle(p: Piece, h: NonNullable<Held>): boolean {
    const ctx = this.ctx;
    if (!ctx) return false;
    const reject = (msg: string): false => {
      this.returnHeldSafe(ctx, p, h);
      ctx.player.flashWhy(msg);
      return false;
    };
    if (h.kind === 'item' && isFoodOrConsumableDef(itemDef(h.item.item))) return reject('食物和食材不能回收');
    if (hasNonEmptyContents(h)) return reject('请先清空里面物品');
    const full = salvageOfHeld(h);
    if ((full.scrap ?? 0) <= 0 && (full.components ?? 0) <= 0) return reject('无法回收');
    if (p.job) return reject('正在回收中');
    const v = this.recyclerVehicle(p);
    if (!v || !p.l.riding) return reject('放进有电的车里才能用');
    if (!this.recyclerHasPower(v, ctx)) {
      ctx.sound('no_power', 0.7);
      return reject('没电（保留 20% 启车保护）');
    }
    const payout = recyclerOutput(full);
    const { barEl, barFill, barText } = this.makeRecyclerBar(ctx);
    p.job = {
      held: h,
      vehicle: v,
      posX: p.l.riding.pos.x,
      posY: p.l.riding.pos.y,
      posZ: p.l.riding.pos.z,
      t: 0,
      full,
      payout,
      barEl,
      barFill,
      barText,
    };
    this.activeRecyclers++;
    ctx.sound('putdown', 0.8);
    ctx.sound(`shred_${grindOfHeld(h)}`, 0.7);
    return true;
  }

  /** Abort an in-flight mini-recycler job cleanly WITHOUT destroying the input item. */
  private abortRecycle(p: Piece, reason: string): void {
    const job = p.job;
    const ctx = this.ctx;
    if (!job || !ctx) return;
    job.barEl?.remove();
    p.job = null;
    this.activeRecyclers = Math.max(0, this.activeRecyclers - 1);
    this.returnHeldSafe(ctx, p, job.held);
    ctx.sound('power_off', 0.6);
    ctx.ui.say(reason, 2.8);
  }

  /** Complete a 4.0 s mini-recycler cycle and credit strict floor-60% salvage to `ctx.stock`. */
  private finishRecycle(p: Piece): void {
    const job = p.job;
    const ctx = this.ctx;
    if (!job || !ctx) return;
    job.barEl?.remove();
    p.job = null;
    this.activeRecyclers = Math.max(0, this.activeRecyclers - 1);
    // Never silently destroy a physical cassette inside a detached tape deck
    if (job.held.kind === 'part' && job.held.inst.tape) {
      const tape = job.held.inst.tape;
      delete job.held.inst.tape;
      delete job.held.inst.tapeAt;
      this.returnHeldSafe(ctx, p, { kind: 'item', item: tape });
      ctx.ui.say(`已先取出机内磁带《${tapeOf(tape.item)?.title ?? '磁带'}》`, 2.6);
    }
    const delta: Cost = {};
    if (job.payout.scrap > 0) delta.scrap = job.payout.scrap;
    if (job.payout.components > 0) delta.components = job.payout.components;
    if (ctx.stock) addTo(ctx.stock as Stock, delta);
    if (job.payout.scrap > 0 || job.payout.components > 0) ctx.stockChanged?.(delta);
    ctx.sound('tally', 0.75);
    ctx.sound('craft_done', 0.45);
    ctx.ui.say(`车载回收 (60%): +${job.payout.scrap} 废铁 / +${job.payout.components} 元件`, 2.6);
  }

  step(dt: number, ctx: GameContext): void {
    if (this.vanBenchUi?.open) {
      const p = this.vanBenchPiece;
      if (!p || !ctx.loose.list.includes(p.l) || !this.withinReach(p.l)) {
        this.closeVanBench();
      } else {
        this.vanBenchUi.update(dt);
      }
    }
    if (this.activeRecyclers <= 0 || dt <= 0) return;
    for (const p of this.pieces.values()) {
      const job = p.job;
      if (!job) continue;
      // Abort cleanly if machine was removed, detached from vehicle, or shifted mid-cycle
      const riding = p.l.riding;
      if (
        !ctx.loose.list.includes(p.l) ||
        !riding ||
        (riding.on as unknown) !== job.vehicle ||
        !ctx.vehicles.includes(job.vehicle) ||
        Math.abs(riding.pos.x - job.posX) + Math.abs(riding.pos.y - job.posY) + Math.abs(riding.pos.z - job.posZ) > 0.05
      ) {
        this.abortRecycle(p, '回收机被移动，回收已中止，物品已退回');
        continue;
      }
      // Continuous 350 W power draw respecting STARTER_KEEP = 20% (alternator covers directly while engine runs)
      const slice = Math.min(dt, Math.max(0, RECYCLER_S - job.t));
      const v = job.vehicle;
      let powered = false;
      if (v.sys.running && this.vehicleAltSurplusW(v) >= RECYCLER_W) {
        const avail = vehicleBatteryAvailKwh(v);
        if (slice > 0 && (avail === null || avail > 1e-6)) {
          v.sys.drawAppliances(RECYCLER_W / 1000, slice);
        }
        powered = true;
      } else {
        powered = slice <= 0 || v.sys.drawAppliances(RECYCLER_W / 1000, slice);
      }
      if (!powered) {
        this.abortRecycle(p, '电量触及 20% 启车保护，回收已中止，物品已退回');
        continue;
      }
      job.t += slice;
      // Spatial recycler audio loop
      const w = ctx.player.walker;
      const d = Math.hypot(p.l.x - w.x, p.l.z - w.z);
      const gain = 1 / (1 + Math.max(0, d - 1.5) ** 2 / 9);
      if (gain > 0.03) {
        ctx.loop('recycler_run', gain * 0.7);
        ctx.loop('recycler_grind', gain * 0.8);
      }
      if (job.t >= RECYCLER_S - 1e-6) {
        this.finishRecycle(p);
      }
    }
  }

  /** Update LED status, spinning rotors, and 3D-projected floating progress bar for a mini-recycler (zero per-frame alloc). */
  private syncRecyclerVisuals(p: Piece, dt: number, ctx: GameContext): void {
    const a = getRecyclerAssets();
    const v = this.recyclerVehicle(p);
    const wantLed: 'off' | 'ready' | 'busy' = p.job ? 'busy' : v && this.recyclerHasPower(v, ctx) ? 'ready' : 'off';
    if (p.led && p.ledState !== wantLed) {
      p.ledState = wantLed;
      p.led.material = wantLed === 'busy' ? a.ledBusyMat : wantLed === 'ready' ? a.ledReadyMat : a.ledOffMat;
    }
    const job = p.job;
    if (job) {
      if (p.rotors) {
        p.rotorA += dt * 9.5;
        p.rotors[0].rotation.z = p.rotorA;
        p.rotors[1].rotation.z = -p.rotorA * 1.07;
      }
      if (job.barEl && job.barFill && job.barText && ctx.core?.camera && typeof window !== 'undefined') {
        const pct = Math.max(0, Math.min(100, Math.round((job.t / RECYCLER_S) * 100)));
        job.barFill.style.width = `${pct}%`;
        job.barText.textContent = `回收中 ${pct}% · ${Math.min(RECYCLER_S, job.t).toFixed(1)} / ${RECYCLER_S.toFixed(1)}s`;
        const o = ctx.core.origin;
        this.vRec.set(p.l.x - o.x, p.l.y + 1.04 - o.y, p.l.z - o.z).project(ctx.core.camera);
        if (this.vRec.z > 1) {
          job.barEl.style.display = 'none';
        } else {
          const s = ctx.ui.hudScale || 1;
          job.barEl.style.display = '';
          job.barEl.style.left = `${(((this.vRec.x + 1) / 2) * window.innerWidth) / s}px`;
          job.barEl.style.top = `${(((1 - this.vRec.y) / 2) * window.innerHeight) / s}px`;
        }
      }
    }
  }

  private pieceOfTarget(t: unknown): Piece | null {
    const tg = t as { kind?: string; device?: GarageDevice } | null;
    if (tg?.kind !== 'device' || !tg.device?.id.startsWith('nd-home:')) return null;
    const l = tg.device.loose;
    return (l && this.pieces.get(l)) ?? null;
  }

  private moverOfTarget(t: unknown): string | null {
    const tg = t as { kind?: string; device?: GarageDevice } | null;
    if (tg?.kind !== 'device' || !tg.device) return null;
    const id = tg.device.id;
    if (!id.startsWith('nd-home:')) return null;
    const sep = id.indexOf(':', 8);
    return sep > 0 ? id.slice(sep + 1) : null;
  }

  /** Indices of open non-top interior rooms of `p` (optionally scoped to a specific aimed mover). */
  private openRoomsOf(p: Piece, mover: string | null = null): number[] {
    if (mover) {
      if (mover.startsWith('P_drawer') || mover.startsWith('seat:') || mover === 'bench' || mover === 'recycler') return [];
      if (mover.startsWith('P_door') && !(p.item.state?.open ?? []).includes(mover)) return [];
    }
    const rooms = roomsOf(p.item.item);
    const open = p.item.state?.open;
    const out: number[] = [];
    for (let i = 0; i < rooms.length; i++) {
      const r = rooms[i];
      if (r.top) continue;
      if (r.behind && roomShut(r, open)) continue;
      if (mover && mover.startsWith('P_door') && (!r.behind || !r.behind.includes(mover))) continue;
      out.push(i);
    }
    return out;
  }

  /** Zero-allocation check for whether `p` currently has any open non-top interior room. */
  private hasOpenRoom(p: Piece, mover: string | null): boolean {
    if (mover) {
      if (mover.startsWith('P_drawer') || mover.startsWith('seat:') || mover === 'bench' || mover === 'recycler') return false;
      if (mover.startsWith('P_door') && !(p.item.state?.open ?? []).includes(mover)) return false;
    }
    const rooms = roomsOf(p.item.item);
    const open = p.item.state?.open;
    for (let i = 0; i < rooms.length; i++) {
      const r = rooms[i];
      if (r.top) continue;
      if (r.behind && roomShut(r, open)) continue;
      if (mover && mover.startsWith('P_door') && (!r.behind || !r.behind.includes(mover))) continue;
      return true;
    }
    return false;
  }

  /** Place `held` gently onto `room` of `p` at local spot `at` with quarter-turn `turn` (rad). */
  private placeInRoom(p: Piece, room: Room, held: NonNullable<Held>, b: { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number } | null, at: { x: number; z: number }, turn: number): void {
    const ctx = this.ctx!;
    const o = ctx.core.origin;
    p.l.obj.updateMatrixWorld(true);
    // (its box's middle over the spot, its lowest point on the room's floor)
    const cx = b ? (b.minX + b.maxX) / 2 : 0;
    const cz = b ? (b.minZ + b.maxZ) / 2 : 0;
    const ox = turn !== 0 ? cz : cx;
    const oz = turn !== 0 ? -cx : cz;
    const w = p.l.obj.localToWorld(this.v3.set(at.x - ox, room.y - (b ? b.minY : 0), at.z - oz));
    const yaw = p.l.yaw - turn;
    const l = held.kind === 'part' ? ctx.loose.addPart(held.inst, w.x + o.x, w.y + o.y, w.z + o.z, yaw) : held.kind === 'tool' ? ctx.loose.addTool(held.tool, w.x + o.x, w.y + o.y, w.z + o.z, yaw) : ctx.loose.addItem(held.item, w.x + o.x, w.y + o.y, w.z + o.z, yaw);
    this.settle(p, l);
    ctx.player.held = null;
    ctx.sound('putdown', Math.min(1, massOf(held) / 6));
  }

  /**
   * Q short-tap stow into an ALREADY-OPEN non-top interior room of furniture (`nd_cabinet`, `nd_bookshelf`,
   * `nd_top_cabinet`, `nd_kitchen_stand` cupboard bays, `nd_nightstand` open shelf, `nd_wall_shelf`, `nd_workbench`)
   * or pegboard/rod-rack. NEVER auto-opens closed doors and NEVER hijacks `{ top: true }` surfaces.
   */
  stowIntoOpen(t: unknown, held: Held): boolean {
    const ctx = this.ctx!;
    const p = this.pieceOfTarget(t);
    if (!p || !held) return false;
    if (p.item.item === ND_PEGBOARD || p.item.item === ND_ROD_RACK) return this.hangOn(p, held);
    if (held.kind === 'item' && FURNITURE.has(held.item.item)) return false;
    const rooms = roomsOf(p.item.item);
    const openRooms = this.openRoomsOf(p, this.moverOfTarget(t));
    if (!openRooms.length) return false;
    const b = ctx.cargo.boxOf(held);
    const size = b ? { w: b.maxZ - b.minZ, d: b.maxX - b.minX, h: b.maxY - b.minY } : { w: 0.2, d: 0.2, h: 0.2 };
    const there = this.contentsOf(p);
    openRooms.sort((a, c) => rooms[c].y - rooms[a].y);
    for (const i of openRooms) {
      const room = rooms[i];
      const ways = [size, { w: size.d, d: size.w, h: size.h }];
      const standing: Standing[] = there.filter((x) => x.room === i).map((x) => ({ at: x.lz, w: this.widthOf(x.l) }));
      for (let k = 0; k < ways.length; k++) {
        const at = spotIn(room, ways[k], standing);
        if (!at) continue;
        this.placeInRoom(p, room, held, b, at, k === 1 ? Math.PI / 2 : 0);
        return true;
      }
    }
    ctx.player.flashWhy('放不下了');
    return true;
  }

  /**
   * Q with a thing in the hands, the mark on a piece of furniture (docs/V3/plan/finish.md §十一 2 看着柜子按 Q): into its
   * first room with a gap for it — inside before on top — beside what stands there, the room's door opened first. True:
   * it took the press (the thing went in, or it was said why not).
   */
  stowInto(t: unknown, held: Held): boolean {
    const ctx = this.ctx!;
    const p = this.pieceOfTarget(t);
    if (!p || !held) return false;
    if (p.item.item === ND_PEGBOARD || p.item.item === ND_ROD_RACK) return this.hangOn(p, held);
    const rooms = roomsOf(p.item.item);
    if (!rooms.length) return false;
    if (held.kind === 'item' && FURNITURE.has(held.item.item)) return false;
    const b = ctx.cargo.boxOf(held);
    // (its size as it stands: its box's own, across the piece its z)
    const size = b ? { w: b.maxZ - b.minZ, d: b.maxX - b.minX, h: b.maxY - b.minY } : { w: 0.2, d: 0.2, h: 0.2 };
    const there = this.contentsOf(p);
    const order = rooms.map((r, i) => i).sort((a, c) => Number(!!rooms[a].top) - Number(!!rooms[c].top) || rooms[c].y - rooms[a].y);
    for (const i of order) {
      const room = rooms[i];
      // (as it stands, or turned a quarter)
      const ways = [size, { w: size.d, d: size.w, h: size.h }];
      const standing: Standing[] = there.filter((x) => x.room === i).map((x) => ({ at: x.lz, w: this.widthOf(x.l) }));
      for (let k = 0; k < ways.length; k++) {
        const at = spotIn(room, ways[k], standing);
        if (!at) continue;
        this.openFor(p, room, at.z);
        this.placeInRoom(p, room, held, b, at, k === 1 ? Math.PI / 2 : 0);
        return true;
      }
    }
    ctx.player.flashWhy('放不下了');
    return true;
  }

  /** how wide a thing standing in a piece is across it (its box's z as it lies; a hand's width when its model is not in) */
  private widthOf(l: Loose): number {
    const b = this.ctx?.cargo.boxOf(heldOf(l));
    if (!b) return 0.2;
    // (turned a quarter in the piece: its x is across)
    return Math.max(0.04, b.maxZ - b.minZ, 0);
  }

  /** a room's door opened to put a thing in it at `z` across it: the door that stands before that spot, if it is shut */
  private openFor(p: Piece, room: Room, z: number): void {
    if (!room.behind) return;
    const doors = p.movers.filter((m) => room.behind!.includes(m.name));
    // (the one whose leaf spans the spot; else the nearest)
    let best: Mover | null = null;
    let bd = Infinity;
    for (const m of doors) {
      const d = z < m.box.min[2] ? m.box.min[2] - z : z > m.box.max[2] ? z - m.box.max[2] : 0;
      if (d < bd) {
        bd = d;
        best = m;
      }
    }
    if (best && !(p.item.state?.open ?? []).includes(best.name)) this.toggle(p, best);
  }

  /**
   * What stands behind shut doors is not drawn (and nothing of it is in the way of the mark): looked at again when the
   * things lying about change or a door moves.
   */
  private hideShut(ctx: GameContext): void {
    if (ctx.loose.rev === this.hideRev && this.doorRev === this.hideDoors) return;
    this.hideRev = ctx.loose.rev;
    this.hideDoors = this.doorRev;
    const now = new Map<Loose, { p: Piece; opaque: boolean }>();
    for (const p of this.pieces.values()) {
      const rooms = roomsOf(p.item.item);
      if (!rooms.some((r) => r.behind)) continue;
      const open = p.item.state?.open;
      for (const c of this.contentsOf(p)) {
        const r = rooms[c.room];
        if (r.behind && roomShut(r, open)) now.set(c.l, { p, opaque: !r.glass });
      }
    }
    for (const l of this.hidden.keys()) {
      if (now.has(l)) continue;
      l.obj.visible = true;
      l.shut = false;
      ctx.loose.keepApart(l.uid, false);
    }
    for (const [l, info] of now) {
      if (info.opaque) {
        if (!this.hidden.has(l)) ctx.loose.keepApart(l.uid, true);
        l.obj.visible = false;
      } else {
        // Glazed doors (nd_top_cabinet): stay visible through the glass, but shut (cannot be grabbed until opened!)
        l.obj.visible = true;
      }
      // (shut in: the mark does not find it, nothing works it — Loose.shut, as in a place's shut cupboard)
      l.shut = true;
    }
    this.hidden.clear();
    for (const [l, info] of now) this.hidden.set(l, info.p);
    // (keepApart moved the things' revision on: this look is of now)
    this.hideRev = ctx.loose.rev;
  }

  /** is a thing lying about behind a piece's shut doors (not drawn, not for the mark) */
  isHidden(l: Loose): boolean {
    return this.hidden.has(l);
  }

  /**
   * Where a thing held out would stand on a board of a piece the line of sight goes into (docs/V3/plan/finish.md
   * §十一 2: R 仔细摆 — 对着某一层，东西吸到这一层的格子上，放哪是哪). The line comes in by the front of a room of a
   * piece (not its top — that is a surface as any; not one behind shut doors): the thing's middle goes where the line
   * meets the board, or the room's back, brought onto the board; kept on the board, and — on the squares — to a
   * twentieth of a metre from the board's back left corner. Said why not where it does not go: taller than the room
   * is clear, bigger than the board, or something standing there. null: the line goes into no piece's room.
   */
  boardAim(eye: THREE.Vector3, dir: THREE.Vector3, box: { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number }, yaw: number, grid: boolean, reach: number): BoardAim | null {
    const ctx = this.ctx;
    if (!ctx) return null;
    let bestT = Infinity;
    let best: Piece | null = null;
    let bestRoom = -1;
    let bx = 0;
    let bz = 0;
    for (const p of this.pieces.values()) {
      const rooms = roomsOf(p.item.item);
      if (!rooms.length || (!p.l.resting && !p.l.riding)) continue;
      const obj = p.l.obj;
      obj.updateMatrixWorld();
      const e = obj.matrixWorld.elements;
      if ((e[12] - eye.x) ** 2 + (e[14] - eye.z) ** 2 > (reach + 1.5) ** 2) continue;
      this.m4.copy(obj.matrixWorld).invert();
      const el = this.v3.copy(eye).applyMatrix4(this.m4);
      const dl = this.v3b.copy(dir).transformDirection(this.m4);
      // (looked into from its front)
      if (dl.x > -0.05) continue;
      const open = p.item.state?.open;
      for (let i = 0; i < rooms.length; i++) {
        const r = rooms[i];
        if (r.top || (r.behind && roomShut(r, open))) continue;
        // where the line comes through the room's front
        const tf = (r.x[1] + 0.03 - el.x) / dl.x;
        if (!(tf > 0) || tf > reach || tf >= bestT) continue;
        const yf = el.y + tf * dl.y;
        const zf = el.z + tf * dl.z;
        if (yf < r.y - 0.02 || yf > r.y + r.clear || zf < r.z[0] || zf > r.z[1]) continue;
        // … and where it meets the board, or the room's back
        const tb = dl.y < -1e-4 ? (r.y - el.y) / dl.y : Infinity;
        const t = Math.max(tf, Math.min(tb, (r.x[0] - el.x) / dl.x));
        bestT = tf;
        best = p;
        bestRoom = i;
        bx = el.x + t * dl.x;
        bz = el.z + t * dl.z;
      }
    }
    if (!best) return null;
    const p = best;
    const r = roomsOf(p.item.item)[bestRoom];
    // the thing's footprint in the piece's frame (turned about the piece's own upright by how the two headings differ)
    const rel = yaw - p.l.yaw;
    const c = Math.cos(rel);
    const s = -Math.sin(rel);
    const cx = (box.minX + box.maxX) / 2;
    const cz = (box.minZ + box.maxZ) / 2;
    const mx = cx * c + cz * s;
    const mz = -cx * s + cz * c;
    const wx = box.maxX - box.minX;
    const wz = box.maxZ - box.minZ;
    const ex = (Math.abs(c) * wx + Math.abs(s) * wz) / 2;
    const ez = (Math.abs(s) * wx + Math.abs(c) * wz) / 2;
    let why = '';
    if (box.maxY - box.minY > r.clear - 0.005 || ex * 2 > r.x[1] - r.x[0] + 0.04 || ez * 2 > r.z[1] - r.z[0] + 0.002) why = '放不下';
    // its middle on the board: on the squares, then kept on the board (it may stand a little proud of the front)
    let ux = bx;
    let uz = bz;
    if (grid) {
      ux = r.x[0] + ex + Math.round((ux - ex - r.x[0]) / BOARD_CELL) * BOARD_CELL;
      uz = r.z[0] + ez + Math.round((uz - ez - r.z[0]) / BOARD_CELL) * BOARD_CELL;
    }
    ux = Math.min(Math.max(r.x[1] + 0.04 - ex, r.x[0] + ex), Math.max(r.x[0] + ex, ux));
    uz = Math.min(Math.max(r.z[1] - ez, r.z[0] + ez), Math.max(r.z[0] + ez, uz));
    if (!why) {
      for (const k of this.contentsOf(p)) {
        if (k.room !== bestRoom) continue;
        const ob = ctx.cargo.boxOf?.(heldOf(k.l));
        if (!ob) continue;
        const r2 = k.l.yaw - p.l.yaw;
        const c2 = Math.cos(r2);
        const s2 = -Math.sin(r2);
        const ox = k.lx + ((ob.minX + ob.maxX) / 2) * c2 + ((ob.minZ + ob.maxZ) / 2) * s2;
        const oz = k.lz - ((ob.minX + ob.maxX) / 2) * s2 + ((ob.minZ + ob.maxZ) / 2) * c2;
        const hx = (Math.abs(c2) * (ob.maxX - ob.minX) + Math.abs(s2) * (ob.maxZ - ob.minZ)) / 2;
        const hz = (Math.abs(s2) * (ob.maxX - ob.minX) + Math.abs(c2) * (ob.maxZ - ob.minZ)) / 2;
        if (Math.abs(ox - ux) < hx + ex - 0.004 && Math.abs(oz - uz) < hz + ez - 0.004) {
          why = '挡住了';
          break;
        }
      }
    }
    const o = ctx.core.origin;
    const w = p.l.obj.localToWorld(this.v3.set(ux - mx, r.y - box.minY + 0.002, uz - mz));
    return { ok: !why, why, x: w.x + o.x, y: w.y + o.y, z: w.z + o.z, on: p.l.riding?.on ?? null, dist: bestT };
  }

  /** the piece a thing stands in or hangs on, by name (looked up again when the things lying about change) */
  private keeperOf(l: Loose): string | null {
    const ctx = this.ctx;
    if (!ctx) return null;
    if (ctx.loose.rev !== this.keptRev) {
      this.keptRev = ctx.loose.rev;
      this.kept.clear();
      for (const p of this.pieces.values()) for (const c of this.contentsOf(p)) this.kept.set(c.l, itemDef(p.item.item).name.zh);
    }
    return this.kept.get(l) ?? null;
  }

  /**
   * True when a site-owned, untouched piece holds `state.carried` items strictly behind closed non-glass doors
   * (e.g. places.ts fillInside on nd_cabinet / nd_kitchen_stand): defer unstash until a door is opened or the
   * piece is touched so driving past a site never touches or leaks site-owned loose items.
   */
  private shouldDeferUnstash(p: Piece): boolean {
    const list = p.item.state?.carried;
    if (!list?.length || p.l.touched) return false;
    const open = p.item.state?.open;
    if (open?.length) return false;
    const rooms = roomsOf(p.item.item);
    if (!rooms.length) return false;
    for (let i = 0; i < list.length; i++) {
      const at = list[i].at;
      const ri = roomAt(p.item.item, at[0], at[1], at[2]);
      if (ri < 0) return false;
      const r = rooms[ri];
      if (!r.behind || r.glass || !roomShut(r, open)) return false;
    }
    return true;
  }

  /** E/LMB on a placed nd_cot: lie down for Minecraft-style night sleep or daytime rapid-heal */
  lieOnCot(p: Piece): void {
    this.bedRest?.lieOnCot(p.l);
  }

  /** what E on a seat would do: sit down, unless a piece of furniture is in the hands */
  seatWord(): Text {
    const h = this.ctx?.player.held;
    return SIT_WORD;
  }

  /** E on a seat: sit down on it (or move over to it from the one sat on) */
  sitOn(p: Piece, i: number): void {
    const ctx = this.ctx!;
    if (this.bedRest?.active) return void ctx.player.flashWhy('先起身');
    const h = ctx.player.held;
    if (h?.kind === 'item' && FURNITURE.has(h.item.item)) return void ctx.player.flashWhy('先放下家具');
    this.sit?.sit(p.l, i);
  }

  preStep(dt: number): void {
    this.sit?.preStep(dt);
    this.bedRest?.preStep(dt);
  }

  dispose(): void {
    this.closeVanBench();
    this.vanBenchStudio?.dispose();
    this.vanBenchStudio = null;
    this.vanBenchUi?.dispose();
    this.vanBenchUi = null;
    for (const p of this.pieces.values()) {
      if (p.job) {
        p.job.barEl?.remove();
        p.job = null;
      }
    }
    this.activeRecyclers = 0;
    this.sit?.dispose();
    this.bedRest?.dispose();
    const ctx = this.ctx;
    if (ctx) {
      ctx.loose.keeper = null;
      ctx.loose.boards = null;
      ctx.lieInBed = undefined;
      ctx.isResting = undefined;
    }
  }

  lateUpdate(dt: number, ctx: GameContext): void {
    this.time += dt;
    this.vanBenchUi?.update(dt);
    this.vanBenchStudio?.update(dt);
    this.refresh(ctx);
    this.hideShut(ctx);
    const hh = ctx.player.held;
    this.facing.saw(hh?.kind === 'item' && FURNITURE.has(hh.item.item) ? hh.item.uid : '', this.time);
    for (const p of this.pieces.values()) {
      const model = modelOf(p.l);
      if (model && p.dressedFor !== model) this.dress(p, model);
      else if (p.item.item === ND_RECYCLER && !p.recyclerBuilt) this.dressRecycler(p, model);
      if (p.item.item === ND_RECYCLER) this.syncRecyclerVisuals(p, dt, ctx);
      // (put down again with what it carried: its things stand in it once it stands — and once it is drawn where it
      // stands: a thing just made stands at the world's middle until the things lying about are next placed;
      // site-owned untouched closed-door cupboards defer unstash until opened so driving past leaks 0 loose items)
      if (
        p.item.state?.carried &&
        !this.shouldDeferUnstash(p) &&
        (p.l.resting || p.l.riding) &&
        Math.abs(p.l.obj.position.x - p.l.x) + Math.abs(p.l.obj.position.y - p.l.y) + Math.abs(p.l.obj.position.z - p.l.z) < 0.01
      ) {
        this.unstash(p);
      }
      const open = p.item.state?.open;
      for (const mv of p.movers) {
        const want = open?.includes(mv.name) ? 1 : 0;
        if (mv.t === want) continue;
        mv.t = want > mv.t ? Math.min(1, mv.t + dt / MOVE_S) : Math.max(0, mv.t - dt / MOVE_S);
        this.pose(mv);
      }
    }
  }

  near(at: PlanPoint, r: number, out: GarageDevice[]): void {
    for (const p of this.pieces.values()) {
      const dx = p.l.x - at.x;
      const dz = p.l.z - at.z;
      const rr = r + p.l.radius + 0.3;
      if (dx * dx + dz * dz > rr * rr) continue;
      // (the cot one lies on is not offered meanwhile)
      if (this.bedRest?.liesOn(p.l)) continue;
      // (the piece one sits on: only its other seat, to move over to)
      const on = this.sit?.on;
      if (on && on.l === p.l) {
        p.seats.forEach((s, i) => i !== on.i && out.push(s));
        continue;
      }
      for (const mv of p.movers) out.push(mv.device);
      for (const s of p.seats) out.push(s);
      if (p.item.item === ND_WORKBENCH) out.push((p.bench ??= this.benchDevice(p)));
      if (p.item.item === ND_RECYCLER) out.push((p.recycler ??= this.recyclerDevice(p)));
      out.push(p.body);
    }
  }

  telemetry(): Record<string, unknown> {
    const on = this.sit?.on;
    return {
      pieces: [...this.pieces.values()].map((p) => ({ item: p.item.item, movers: p.movers.map((m) => `${m.name}:${m.t.toFixed(2)}`) })),
      sitting: on ? { item: on.l.item?.item, seat: on.i } : null,
      resting: this.bedRest?.telemetry() ?? null,
      recycling: this.activeRecyclers,
    };
  }

  readonly harness = {
    /** the pieces lying about: uid, kind, their doors and drawers */
    pieces: (): { uid: string; item: string; x: number; y: number; z: number; movers: string[] }[] =>
      [...this.pieces.values()].map((p) => ({ uid: p.l.uid, item: p.item.item, x: p.l.x, y: p.l.y, z: p.l.z, movers: p.movers.map((m) => m.name) })),
    /** open a van workbench's ListSource directly by loose uid (for testing) */
    benchList: (uid: string): ListSource | null => {
      const p = [...this.pieces.values()].find((x) => x.l.uid === uid && x.item.item === ND_WORKBENCH);
      return p ? this.benchList(p) : null;
    },
    /** check why a van workbench cannot run right now (null = ready) */
    benchWhy: (uid: string): Text | null => {
      const p = [...this.pieces.values()].find((x) => x.l.uid === uid && x.item.item === ND_WORKBENCH);
      return p ? this.benchWhy(p) : T('未找到工作台', 'Workbench not found');
    },
    /** get a mini-recycler's GarageDevice by loose uid (for testing) */
    recyclerDevice: (uid: string): GarageDevice | null => {
      const p = [...this.pieces.values()].find((x) => x.l.uid === uid && x.item.item === ND_RECYCLER);
      return p ? (p.recycler ??= this.recyclerDevice(p)) : null;
    },
    /** inspect an active mini-recycler job's progress & payout */
    recyclerJob: (uid: string): { t: number; payout: { scrap: number; components: number } } | null => {
      const p = [...this.pieces.values()].find((x) => x.l.uid === uid && x.item.item === ND_RECYCLER);
      return p?.job ? { t: p.job.t, payout: { ...p.job.payout } } : null;
    },
    /** sit down on a piece's seat (as E on it), stand up again (as Q held); where one sits */
    sit: (uid: string, i = 0): boolean => {
      const p = [...this.pieces.values()].find((x) => x.l.uid === uid);
      if (!p || !p.seats[i]) return false;
      this.sitOn(p, i);
      return !!this.sit?.on;
    },
    stand: (force = false): boolean => this.sit?.stand(force) ?? true,
    sitting: (): { uid: string; seat: number } | null => (this.sit?.on ? { uid: this.sit.on.l.uid, seat: this.sit.on.i } : null),
    /** lie down on a placed nd_cot by uid, or at a building BedPose; stand up; inspect live rest state */
    lieCot: (uid: string): boolean => {
      const p = [...this.pieces.values()].find((x) => x.l.uid === uid);
      if (!p) return false;
      return this.bedRest?.lieOnCot(p.l) ?? false;
    },
    lieAt: (pose: BedPose): boolean => this.bedRest?.lieAt(pose) ?? false,
    standBed: (force = false): boolean => this.bedRest?.stand(force) ?? true,
    resting: (): ReturnType<BedRest['telemetry']> => this.bedRest?.telemetry() ?? null,
    /** a door or drawer of a piece opened or shut, at once */
    open: (uid: string, name: string, on: boolean): boolean => {
      const p = [...this.pieces.values()].find((x) => x.l.uid === uid);
      const mv = p?.movers.find((m) => m.name === name);
      if (!p || !mv) return false;
      const isOpen = (p.item.state?.open ?? []).includes(name);
      if (isOpen !== on) this.toggle(p, mv);
      return true;
    },
  };
}
