/**
 * What a container holds stands in it (the player's ask, 2026-11-26: "打开保温箱，冰箱，柜子的时候不要跳出来这个UI，我希望
 * 是玩家打开后，能直接看到里面存放的物品，鼠标对准该物品就可以捡起来，应该体验是和NOMAD DRIVE一样的，所见即所得"). A
 * container that opens — the cooler's lid (v3/lids), a fridge's door and a nightstand's drawer (v3/nd-home), a chest's
 * lid (v3/nd-dig) — has boards inside it (core/v3/nd/store.ts), and what is in it (ItemInstance.inside, as ever: its
 * slots, its weight, how slowly things go off in it, carried with it) stands on them, each thing where it was put (the
 * container's ItemState.spots). Opened, the things are drawn there — those on a door's shelves swing with the door,
 * those in a drawer slide out with it — and each is a thing the mark finds: the left button takes it into the hands as
 * a thing lying about is taken. A thing in the hands held out to be put down just so (R, v3/nd-place) goes onto a board
 * of an open container the line of sight goes into, where one looks, as onto any surface; Q with the mark on an open
 * container puts it in at the first place it fits. Either says why not: the container full (its slots, its weight),
 * the thing too big for where it would go, something in the way. Shut, nothing of it is drawn and nothing of it is
 * reached; opened again, there it all is. What comes in without a place (an old save's, the list's — Tab still lists a
 * container's things — what a chest is found with) is laid out beside what is there when it is next opened, and what
 * lay on others comes down when what was under it is taken out.
 */
import * as THREE from 'three';
import type { System } from '../../../../core/kernel/systems';
import { accepts, boxDecay, canStack, countOf, insideMass, itemDef, itemMass, itemModelOf, mergeStacks, putInside, roomInside, setFreshRate, settleItem, splitStack, stackMax, takeInside, type ItemInstance } from '../../../../core/modcar/items';
import { partDef } from '../../../../core/modcar/parts';
import { liquidOf, toolName, type Tool } from '../../../../core/modcar/tools';
import type { PartInstance, Text } from '../../../../core/modcar/types';
import { CREEL, CREEL_FULL_HINT, GIANT_FISH_CREEL_HINT, creelRejectReason } from '../../../../core/v3/fishing/lite/items';
import { COOLER } from '../../../../core/v3/kitchen/items';
import { rectsOverlap, type Box3, type Rect } from '../../../../core/v3/nd/place';
import { aimOn, ANY_WAY, boardOpen, boardsOf, clearOf, firstFit, fitWhy, isOpenStore, layOut, OPEN_BOX_CARDBOARD, OPEN_CRATE_PLASTIC, placedOf, settle, spotOf, spotSaved, standing, UPRIGHT, type Board, type Lie, type Placed, type Spot } from '../../../../core/v3/nd/store';
import { itemGlb } from '../../assets';
import type { GarageDevice } from '../../garageStub';
import type { GameContext } from '../../kernel/context';
import type { InteractSource, PlanPoint } from '../../kernel/interact';
import { instanceMass, itemCardKept, partCard, registerItemCardLines, toolCard, toolMass, type ItemCard } from '../../itemInfo';
import { itemNow } from '../../itemTime';
import { bringUp } from '../../listSources';
import type { BoardAim, Loose } from '../../loose';
import { boxHit, modelOf, type PartBox } from '../../nd/kit';
import { carriedMassOf, heldName, type Held } from '../../player';

const T = (zh: string, en: string): Text => ({ zh, en });

/** what is in a container stays drawn this long after it is shut (s): its lid, door or drawer swinging to */
const SHUT_S = 0.55;
/** a thing's box for the mark: 1.5 cm larger all round, never under 8 cm a side (as a thing lying about's: loose.ts hitBoxOf) */
const HIT_PAD = 0.015;
const HIT_MIN = 0.08;

const UP = new THREE.Vector3(0, 1, 0);
const AX_X = new THREE.Vector3(1, 0, 0);
const AX_Z = new THREE.Vector3(0, 0, 1);

/**
 * Physical tool/part/item carried inside an open container (`ItemState.carried`), matching `nd-home/system.ts`
 * and `save.ts` serialization schema plus an optional `spot` record for NdStore board layout/stacking.
 */
export interface CarriedThing {
  part?: PartInstance;
  tool?: Tool;
  item?: ItemInstance;
  at: [number, number, number];
  yaw: number;
  q?: [number, number, number, number];
  lie?: Lie;
  spot?: number[];
}

/** Uniform interior fit scale (<= 1) so any non-large fish (including 53–98 cm eel, catfish, pike, lungfish,
 * arowana, thunder_eel) curls/tucks cleanly inside the 52×36×48 cm creel cavity without protruding through walls
 * or colliding with the hinged lid when up to 5 fish are stacked.
 */
export function creelFitScale(box: Box3, board: Board): number {
  const dx = Math.max(1e-4, box.maxX - box.minX);
  const dy = Math.max(1e-4, box.maxY - box.minY);
  const dz = Math.max(1e-4, box.maxZ - box.minZ);
  const longSpan = Math.max(dx, dz);
  const shortSpan = Math.min(dx, dz);
  const bw = board.x[1] - board.x[0];
  const bd = board.z[1] - board.z[0];
  const boardLong = Math.max(bw, bd) - 0.025;
  const boardShort = Math.min(bw, bd) - 0.025;
  const maxLayerH = Math.max(0.075, (board.clear - 0.02) / 5);
  const k = Math.min(1, boardLong / longSpan, boardShort / shortSpan, maxLayerH / dy);
  return k < 0.999 ? k : 1;
}

/** Scale a local Box3 uniformly about the model origin. */
export function scaleBox(box: Box3, k: number): Box3 {
  if (k >= 0.999) return box;
  return {
    minX: box.minX * k,
    maxX: box.maxX * k,
    minY: box.minY * k,
    maxY: box.maxY * k,
    minZ: box.minZ * k,
    maxZ: box.maxZ * k,
  };
}

/** Strict interior wall check for walled baskets (`CREEL`): zero FIT.overhang wall protrusion and flat height check. */
function creelInsideWalls(board: Board, st: { rect: Rect; h: number }): boolean {
  if (st.h > board.clear + 0.005) return false;
  const c = Math.abs(Math.cos(st.rect.yaw));
  const s = Math.abs(Math.sin(st.rect.yaw));
  const ex = st.rect.hx * c + st.rect.hz * s;
  const ez = st.rect.hx * s + st.rect.hz * c;
  return (
    st.rect.x - ex >= board.x[0] - 0.002 &&
    st.rect.x + ex <= board.x[1] + 0.002 &&
    st.rect.z - ez >= board.z[0] - 0.002 &&
    st.rect.z + ez <= board.z[1] + 0.002
  );
}

/** Preferred lengthwise flat yaw angles (never `lie`) for a fish inside `CREEL`. */
function creelLengthwiseYaws(fitBox: Box3, board: Board): readonly [number, number] {
  const fx = fitBox.maxX - fitBox.minX;
  const fz = fitBox.maxZ - fitBox.minZ;
  const bx = board.x[1] - board.x[0];
  const bz = board.z[1] - board.z[0];
  return (fx > fz) !== (bx > bz) ? [Math.PI / 2, -Math.PI / 2] : [0, Math.PI];
}

/** Clamp a fish's origin strictly inside `board` (zero overhang past wicker walls) at flat yaw `r`. */
function clampCreelAim(board: Board, fitBox: Box3, r: number, px: number, pz: number, grid: boolean): { x: number; z: number } {
  const at0 = standing(fitBox, { x: 0, z: 0, r });
  const c = Math.abs(Math.cos(at0.rect.yaw));
  const s = Math.abs(Math.sin(at0.rect.yaw));
  const ex = at0.rect.hx * c + at0.rect.hz * s;
  const ez = at0.rect.hx * s + at0.rect.hz * c;
  let cx = px;
  let cz = pz;
  if (grid) {
    cx = board.x[0] + ex + Math.round((cx - ex - board.x[0]) / 0.05) * 0.05;
    cz = board.z[0] + ez + Math.round((cz - ez - board.z[0]) / 0.05) * 0.05;
  }
  const lox = board.x[0] + ex;
  const hix = board.x[1] - ex;
  const loz = board.z[0] + ez;
  const hiz = board.z[1] - ez;
  cx = lox > hix ? (lox + hix) / 2 : cx < lox ? lox : cx > hix ? hix : cx;
  cz = loz > hiz ? (loz + hiz) / 2 : cz < loz ? loz : cz > hiz ? hiz : cz;
  return { x: cx - at0.rect.x, z: cz - at0.rect.z };
}

/**
 * Creel-specific flat-stacking layout (D7): lays fish horizontally along the basket's long axis (never upright on
 * tail/nose via `lie`), strictly inside the wicker walls with zero overhang, packing the floor first and stacking
 * cleanly on the lowest heap for up to 5 fish.
 */
function layOutCreel(board: Board, boxes: readonly Box3[], placed: readonly Placed[]): Spot[] {
  const out: Spot[] = new Array(boxes.length);
  const now: Placed[] = [...placed];
  const vol = (b: Box3): number => (b.maxX - b.minX) * (b.maxZ - b.minZ) * (b.maxY - b.minY);
  const order = boxes.map((_, i) => i).sort((a, c) => vol(boxes[c]) - vol(boxes[a]) || a - c);
  const heapOf = (rect: Rect): number => {
    let up = 0;
    for (let k = 0; k < now.length; k++) {
      const p = now[k];
      if (p.b !== 0 || p.top <= up) continue;
      if (rectsOverlap(rect, p.rect, 0.002)) up = p.top;
    }
    return up;
  };
  for (let oi = 0; oi < order.length; oi++) {
    const i = order[oi];
    const box = boxes[i];
    const yaws = creelLengthwiseYaws(box, board);
    const primaryR = yaws[(now.length + oi) % 2];
    const altR = yaws[(now.length + oi + 1) % 2];
    let best: Spot | null = null;
    let bestUp = Infinity;
    let bestDist = Infinity;
    const midX = (board.x[0] + board.x[1]) / 2;
    const midZ = (board.z[0] + board.z[1]) / 2;
    for (const r of [primaryR, altR]) {
      const at0 = standing(box, { x: 0, z: 0, r });
      const c = Math.abs(Math.cos(at0.rect.yaw));
      const s = Math.abs(Math.sin(at0.rect.yaw));
      const ex = at0.rect.hx * c + at0.rect.hz * s;
      const ez = at0.rect.hx * s + at0.rect.hz * c;
      const lox = board.x[0] + ex;
      const hix = board.x[1] - ex;
      const loz = board.z[0] + ez;
      const hiz = board.z[1] - ez;
      const xs: number[] = lox >= hix - 1e-4 ? [(lox + hix) / 2] : [];
      if (!xs.length) {
        for (let cx = lox; cx <= hix + 1e-4; cx += 0.025) xs.push(Math.min(cx, hix));
        if (Math.abs(xs[xs.length - 1] - hix) > 1e-3) xs.push(hix);
      }
      const zs: number[] = loz >= hiz - 1e-4 ? [(loz + hiz) / 2] : [];
      if (!zs.length) {
        for (let cz = loz; cz <= hiz + 1e-4; cz += 0.025) zs.push(Math.min(cz, hiz));
        if (Math.abs(zs[zs.length - 1] - hiz) > 1e-3) zs.push(hiz);
      }
      for (const cx of xs) {
        for (const cz of zs) {
          const sx = cx - at0.rect.x;
          const sz = cz - at0.rect.z;
          const cand: Spot = { b: 0, x: sx, z: sz, r };
          const st = standing(box, cand);
          if (!creelInsideWalls(board, st)) continue;
          const up = heapOf(st.rect);
          if (up + st.h > board.clear + 0.04) continue;
          const dCenter = Math.hypot(cx - midX, cz - midZ);
          if (up < bestUp - 1e-4 || (Math.abs(up - bestUp) <= 1e-4 && dCenter < bestDist)) {
            bestUp = up;
            bestDist = dCenter;
            best = up > 0.001 ? { ...cand, up } : cand;
          }
        }
      }
      if (best && bestUp <= 1e-4) break;
    }
    if (!best) {
      const at = clampCreelAim(board, box, primaryR, midX, midZ, false);
      const cand: Spot = { b: 0, x: at.x, z: at.z, r: primaryR };
      const up = heapOf(standing(box, cand).rect);
      best = up > 0.001 ? { ...cand, up } : cand;
    }
    out[i] = best;
    now.push(placedOf(box, best));
  }
  return out;
}

/** Physical top opening rim height (m in container local frame) for top-loaded open containers (`enterRoom`). */
function topRimY(itemId: string, board: Board): number {
  if (itemId === OPEN_CRATE_PLASTIC) return Math.min(board.y + board.clear, 0.28);
  if (itemId === OPEN_BOX_CARDBOARD) return Math.min(board.y + board.clear, 0.21);
  return board.y + board.clear;
}

function carriedOf(box: ItemInstance): CarriedThing[] {
  const raw = (box.state as { carried?: CarriedThing[] } | undefined)?.carried;
  return Array.isArray(raw) ? raw : [];
}

function carriedHeld(c: CarriedThing): NonNullable<Held> | null {
  if (c.part) return { kind: 'part', inst: c.part };
  if (c.tool) return { kind: 'tool', tool: c.tool };
  if (c.item) return { kind: 'item', item: c.item };
  return null;
}

function carriedUid(c: CarriedThing): string {
  return c.part?.uid ?? c.tool?.uid ?? c.item?.uid ?? '';
}

function carriedKey(c: CarriedThing): string {
  if (c.part) return `${c.part.uid}|p:${c.part.part}:${c.part.sub.tire?.part ?? ''}`;
  if (c.tool) return `${c.tool.uid}|t:${c.tool.kind}:${c.tool.colour ?? ''}:${c.tool.tier ?? ''}`;
  if (c.item) return `${c.item.uid}|${itemModelOf(c.item)}`;
  return '';
}

function heldMassOfThing(h: NonNullable<Held>): number {
  if (h.kind === 'part') return instanceMass(h.inst);
  if (h.kind === 'tool') return toolMass(h.tool);
  return itemMass(h.item) + carriedMassOf(h.item);
}

function openStoreSlotsUsed(box: ItemInstance): number {
  return (box.inside?.length ?? 0) + carriedOf(box).length;
}

function openStoreMassUsed(box: ItemInstance): number {
  return insideMass(box) + carriedMassOf(box);
}

function creelWhy(creel: ItemInstance, held: NonNullable<Held>): string {
  if (held.kind !== 'item') return '鱼篓只能装鱼';
  if (held.item === creel) return '不能放进自己里面';
  const reason = creelRejectReason(creel, held.item);
  if (reason === 'too_large') return GIANT_FISH_CREEL_HINT;
  if (reason === 'full') return CREEL_FULL_HINT;
  if (reason === 'not_fish') return '鱼篓只能装鱼';
  return '';
}

/** Register open-crate card lines so `state.carried` tools & parts appear in hover cards and fullness bars. */
const registerOpenCrateCard = (itemId: string): void => {
  registerItemCardLines({ item: itemId }, (inst, card) => {
    const carried = carriedOf(inst);
    if (!carried.length) return;
    const h = itemDef(inst.item).holds;
    if (!h) return;
    const insCount = inst.inside?.length ?? 0;
    const used = insCount + carried.length;
    const kg = openStoreMassUsed(inst);
    const bar = card.bars.find((b) => b.label === '装着');
    if (bar) {
      bar.value = Math.max(used / h.slots, h.maxKg !== undefined ? kg / h.maxKg : 0);
      const kgTxt = kg < 1 ? `${Math.round(kg * 1000)} g` : `${kg.toFixed(1)} kg`;
      bar.text = h.maxKg !== undefined ? `${used} / ${h.slots} 格 · ${kgTxt} / ${h.maxKg} kg` : `${used} / ${h.slots} 格 · ${kgTxt}`;
    }
    const emptyIdx = card.notes.findIndex((n) => n.text === '空的');
    if (emptyIdx >= 0) card.notes.splice(emptyIdx, 1);
    const MAX_ROWS = 6;
    const moreIdx = card.rows.findIndex((r) => r.label === '还有别的');
    if (moreIdx >= 0) card.rows.splice(moreIdx, 1);
    let shown = Math.min(insCount, MAX_ROWS);
    for (let i = 0; i < carried.length && shown < MAX_ROWS; i++) {
      const c = carried[i];
      if (c.tool) {
        const liq = liquidOf(c.tool);
        const val = liq && c.tool.litres !== undefined ? `${c.tool.litres.toFixed(1)} L` : '×1';
        card.rows.push({ label: toolName(c.tool, 'zh'), value: val });
        shown++;
      } else if (c.part) {
        card.rows.push({ label: partDef(c.part.part).name.zh, value: '×1' });
        shown++;
      } else if (c.item) {
        card.rows.push({ label: itemDef(c.item.item).name.zh, value: `×${countOf(c.item)}` });
        shown++;
      }
    }
    if (used > MAX_ROWS) card.rows.push({ label: '还有别的', value: `+${used - MAX_ROWS}` });
  });
};
registerOpenCrateCard(OPEN_CRATE_PLASTIC);
registerOpenCrateCard(OPEN_BOX_CARDBOARD);

/** a thing drawn in a container */
interface Shown {
  /** unique id of the item/tool/part inside this container */
  uid: string;
  /** item instance when backed by `box.inside` (null for `box.state.carried`) */
  it: ItemInstance | null;
  /** carried entry when backed by `box.state.carried` (null for `box.inside`) */
  carried: CarriedThing | null;
  /** the thing as the hands take it */
  held: NonNullable<Held>;
  /** its uid and its model's kind: drawn again when that changes (it went off into another kind) */
  key: string;
  owner: string;
  g: THREE.Group;
  spot: Spot;
  /** its scaled box as drawn on the board (used for stacking/layout) */
  box: Box3;
  /** its unscaled local box (for midOf and hit-box padding) */
  rawBox: Box3;
  /** uniform interior fit scale applied to `g` (< 1 only for long fish tucked into CREEL) */
  scale: number;
  hit: PartBox;
  device: GarageDevice;
  /** its look told where it is drawn since it was last put there */
  told: boolean;
}

/** a container lying about (or riding), and what of it is drawn */
interface View {
  l: Loose;
  boards: readonly Board[];
  model: THREE.Object3D | null;
  /** the movers the boards ride on: their frames as the model came in, inverted (null: not known yet) */
  rest: Map<string, THREE.Matrix4> | null;
  restAsked: boolean;
  /** a group under the things lying about for each frame its boards are in ('' the container's, else a mover's) */
  holders: Map<string, THREE.Group>;
  movers: Map<string, THREE.Object3D>;
  shown: Map<string, Shown>;
  /** what was in it when its things were last given places */
  sig: number;
  /** drawn now; when it was shut (−1: it is open) */
  drawn: boolean;
  shutAt: number;
  /** last floating-origin snapshot seen by follow(), so origin rebases always refresh CarLook uWorldToCar */
  lastOx: number;
  lastOy: number;
  lastOz: number;
}

export class NdStore implements System<GameContext>, InteractSource {
  readonly id = 'nd-store';
  readonly after = ['nd-home', 'lids', 'nd-dig'];
  readonly budget = { cpuMs: 0.3 };
  private ctx: GameContext | null = null;
  /** its clock (s) */
  time = 0;
  private readonly views = new Map<Loose, View>();
  private readonly byUid = new Map<string, View>();
  private rev = -1;
  private readonly m4 = new THREE.Matrix4();
  private readonly m4b = new THREE.Matrix4();
  private readonly qa = new THREE.Quaternion();
  private readonly qb = new THREE.Quaternion();
  private readonly v3 = new THREE.Vector3();
  private readonly o3 = new THREE.Vector3();
  private readonly d3 = new THREE.Vector3();
  private readonly aimedHit: { v: View; b: number; px: number; pz: number } = { v: null as unknown as View, b: -1, px: 0, pz: 0 };
  /** what has been done (the harness's) */
  private taken = 0;
  private put = 0;

  init(ctx: GameContext): void {
    this.ctx = ctx;
    // (Q with a thing in the hands, the mark on an open container: into it — before the home's furniture)
    const shelf = ctx.player.shelver;
    ctx.player.shelver = {
      word: (t) => this.qWord(t) ?? shelf?.word(t) ?? null,
      into: (t, held) => this.qInto(t, held) || (shelf?.into(t, held) ?? false),
    };
    // (a thing held out to be put down just so: onto a board of an open container the line of sight goes into — or the home's)
    const boards = ctx.loose.boards;
    ctx.loose.boards = (eye, dir, box, yaw, grid, reach) => {
      const a = boards ? boards(eye, dir, box, yaw, grid, reach) : null;
      const b = this.boardAim(eye, dir, box, yaw, grid, reach);
      return !a ? b : !b ? a : b.dist < a.dist ? b : a;
    };
  }

  dispose(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    for (const v of this.views.values()) this.forget(ctx, v);
    this.views.clear();
    this.byUid.clear();
  }

  // ------------------------------------------------------------------ the containers lying about

  private refresh(ctx: GameContext): void {
    const loose = ctx.loose;
    if (loose.rev === this.rev) return;
    this.rev = loose.rev;
    const seen = new Set<Loose>();
    for (const l of loose.list) {
      if (!l.item) continue;
      const boards = boardsOf(l.item.item);
      if (!boards.length || !itemDef(l.item.item).holds) continue;
      seen.add(l);
      if (!this.views.has(l)) {
        const v: View = { l, boards, model: null, rest: null, restAsked: false, holders: new Map(), movers: new Map(), shown: new Map(), sig: -1, drawn: false, shutAt: -1, lastOx: NaN, lastOy: NaN, lastOz: NaN };
        this.views.set(l, v);
        this.byUid.set(l.uid, v);
        // (the frames of the movers its boards ride on, asked for now: known before it is first opened)
        this.askRest(v);
      }
    }
    for (const [l, v] of [...this.views]) {
      if (seen.has(l)) continue;
      this.forget(ctx, v);
      this.views.delete(l);
      this.byUid.delete(l.uid);
    }
  }

  /** is a board of a container reached now: what it is behind stands open (a chest keeps its lid's being open with its lock) */
  private reached(it: ItemInstance, b: Board): boolean {
    if (boardOpen(b, it.state?.open)) return true;
    return !!it.state?.chest?.open && b.behind.includes('LID');
  }

  private anyReached(v: View): boolean {
    const it = v.l.item;
    if (!it) return false;
    for (const b of v.boards) if (this.reached(it, b)) return true;
    return false;
  }

  lateUpdate(dt: number, ctx: GameContext): void {
    this.time += dt;
    this.refresh(ctx);
    for (const v of this.views.values()) this.stepView(ctx, v);
  }

  private stepView(ctx: GameContext, v: View): void {
    const model = modelOf(v.l);
    if (model !== v.model) {
      // (its model came in, or was made again: what was drawn in the one before goes)
      this.forget(ctx, v);
      v.model = model;
      v.movers.clear();
      v.sig = -1;
    }
    if (!model) return;
    const open = this.anyReached(v);
    if (open) v.shutAt = -1;
    else if (v.drawn && v.shutAt < 0) v.shutAt = this.time;
    if (!open && !(v.drawn && this.time - v.shutAt < SHUT_S)) {
      if (v.drawn) this.forget(ctx, v);
      return;
    }
    // (the frames of the movers its boards ride on, as the model came in: asked for when it came)
    if (!v.rest) return;
    // (what is in it changed, or it is drawn again: places for what has none, the things drawn as they are now —
    // a box not measured yet: asked again the next frame)
    const sig = insideSig(v.l.item!);
    if (sig !== v.sig || !v.drawn) {
      if (this.place(ctx, v)) v.sig = sig;
      this.sync(ctx, v);
    }
    this.follow(ctx, v);
    v.drawn = true;
  }

  /** the movers' frames as the model came in (its own GLB, as cached), inverted: a board on one stands so in its frame */
  private askRest(v: View): void {
    if (v.restAsked) return;
    v.restAsked = true;
    const names = [...new Set(v.boards.map((b) => b.on).filter((n): n is string => !!n))];
    if (!names.length) {
      v.rest = new Map();
      return;
    }
    void itemGlb(itemModelOf(v.l.item!)).then((m) => {
      if (!m || !this.views.has(v.l)) return;
      const scene = m.scene;
      scene.updateMatrixWorld(true);
      const inv = new THREE.Matrix4().copy(scene.matrixWorld).invert();
      const rest = new Map<string, THREE.Matrix4>();
      for (const n of names) {
        const node = scene.getObjectByName(n);
        if (node) rest.set(n, new THREE.Matrix4().multiplyMatrices(inv, node.matrixWorld).invert());
      }
      v.rest = rest;
    });
  }

  /** a thing's box as it lies (its model's, measured: null while it is not) */
  private boxOf(ctx: GameContext, it: ItemInstance): Box3 | null {
    return ctx.cargo.boxOf({ kind: 'item', item: it });
  }

  /** any held thing's (item/tool/part) model box: null while not measured yet */
  private boxOfHeld(ctx: GameContext, held: NonNullable<Held>): Box3 | null {
    return ctx.cargo.boxOf(held);
  }

  /** Effective board-space box for layout/stacking (long non-large fish scale cleanly inside CREEL). */
  private fitBoxFor(v: View, raw: Box3, boardIdx = 0): Box3 {
    if (v.l.item?.item === CREEL) {
      const board = v.boards[boardIdx] ?? v.boards[0];
      if (board) return scaleBox(raw, creelFitScale(raw, board));
    }
    return raw;
  }

  /** Clamp and, when needed, turn a fish lengthwise along the 31×47 cm creel's long axis with zero wall protrusion. */
  private alignCreelSpot(v: View, fitBox: Box3, s: Spot, px: number, pz: number, grid: boolean): void {
    if (v.l.item?.item !== CREEL) return;
    const board = v.boards[s.b];
    if (!board) return;
    const clamped0 = clampCreelAim(board, fitBox, s.r, px, pz, grid);
    const cand0: Spot = { ...s, x: clamped0.x, z: clamped0.z, lie: undefined };
    if (creelInsideWalls(board, standing(fitBox, cand0))) {
      s.x = clamped0.x;
      s.z = clamped0.z;
      delete s.lie;
      return;
    }
    const cands = creelLengthwiseYaws(fitBox, board);
    let aligned = cands[0];
    let bestDiff = Infinity;
    for (const c of cands) {
      let d = (c - s.r) % (2 * Math.PI);
      if (d > Math.PI) d -= 2 * Math.PI;
      if (d < -Math.PI) d += 2 * Math.PI;
      if (Math.abs(d) < bestDiff) {
        bestDiff = Math.abs(d);
        aligned = c;
      }
    }
    const at = clampCreelAim(board, fitBox, aligned, px, pz, grid);
    const next: Spot = { ...s, x: at.x, z: at.z, r: aligned, lie: undefined };
    if (creelInsideWalls(board, standing(fitBox, next))) {
      s.x = at.x;
      s.z = at.z;
      s.r = aligned;
      delete s.lie;
    }
  }

  /**
   * Places for what is in it that has none (laid out beside what is there), the heaps come down where something went
   * from under them, and the places of what is not in it any more let go. False while a thing's box is not measured yet
   * (asked again the next frame). Handles both `inside[]` items and `state.carried[]` tools/parts on `OPEN_STORES`.
   */
  private place(ctx: GameContext, v: View): boolean {
    const it = v.l.item!;
    const list = it.inside ?? [];
    const carried = isOpenStore(it.item) ? carriedOf(it) : [];
    const isCreel = it.item === CREEL;
    const entries: ({ kind: 'in'; item: ItemInstance } | { kind: 'car'; car: CarriedThing; held: NonNullable<Held> })[] = [];
    const boxes: Box3[] = [];
    for (const x of list) {
      const b = this.boxOf(ctx, x);
      if (!b) return false;
      entries.push({ kind: 'in', item: x });
      boxes.push(this.fitBoxFor(v, b, 0));
    }
    for (const c of carried) {
      const h = carriedHeld(c);
      if (!h) continue;
      const b = this.boxOfHeld(ctx, h);
      if (!b) return false;
      entries.push({ kind: 'car', car: c, held: h });
      boxes.push(this.fitBoxFor(v, b, 0));
    }
    const was = it.state?.spots ?? {};
    const have: number[] = [];
    const spots: (Spot | null)[] = entries.map((e, i) => {
      let s: Spot | null = null;
      if (e.kind === 'in') {
        s = spotOf(was[e.item.uid], v.boards.length);
        // Re-layout any legacy/invalid creel spot that stood a fish vertically or poked through the wicker walls.
        if (s && isCreel && (s.lie || !creelInsideWalls(v.boards[s.b], standing(boxes[i], s)))) s = null;
      } else {
        s = spotOf(e.car.spot, v.boards.length);
        if (!s && Array.isArray(e.car.at) && v.boards.length > 0) {
          const b0 = v.boards[0];
          const cand: Spot = { b: 0, x: e.car.at[0], z: e.car.at[2], r: e.car.yaw ?? 0, ...(e.car.lie ? { lie: e.car.lie } : {}) };
          if (!fitWhy(b0, standing(boxes[i], cand))) s = cand;
        }
      }
      if (s) have.push(i);
      return s;
    });
    // (what lay on others: down onto what is still under it)
    const down = settle(
      have.map((i) => boxes[i]),
      have.map((i) => spots[i]!),
    );
    have.forEach((i, k) => (spots[i] = down[k]));
    const placed: Placed[] = have.map((i) => placedOf(boxes[i], spots[i]!));
    const none = entries.map((_, i) => i).filter((i) => !spots[i]);
    if (none.length) {
      const laid = isCreel
        ? layOutCreel(
            v.boards[0],
            none.map((i) => boxes[i]),
            placed,
          )
        : layOut(
            v.boards,
            none.map((i) => boxes[i]),
            placed,
          );
      none.forEach((i, k) => (spots[i] = laid[k]));
    }
    const next: Record<string, number[]> = {};
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      const sp = spots[i]!;
      if (e.kind === 'in') {
        next[e.item.uid] = spotSaved(sp);
      } else {
        const board = v.boards[sp.b];
        const st = standing(boxes[i], sp);
        e.car.spot = spotSaved(sp);
        e.car.at = [sp.x, board.y + (sp.up ?? 0) + st.lift, sp.z];
        e.car.yaw = sp.r;
        if (sp.lie) e.car.lie = sp.lie;
        else delete e.car.lie;
      }
    }
    if (list.length) (it.state ??= {}).spots = next;
    else if (it.state?.spots) {
      delete it.state.spots;
      if (!Object.keys(it.state).length) delete it.state;
    }
    return true;
  }

  /** the things drawn as what is in it is now: each at its place, made for what it is now, gone when it is gone */
  private sync(ctx: GameContext, v: View): void {
    const it = v.l.item!;
    const list = it.inside ?? [];
    const spots = it.state?.spots;
    const seen = new Set<string>();
    for (const x of list) {
      const s = spotOf(spots?.[x.uid], v.boards.length);
      if (!s) continue;
      const key = `${x.uid}|${itemModelOf(x)}`;
      seen.add(x.uid);
      let sh = v.shown.get(x.uid);
      if (sh && (sh.key !== key || sh.it !== x || (sh.spot.b !== s.b && (v.boards[sh.spot.b].on ?? '') !== (v.boards[s.b].on ?? '')))) {
        this.drop(ctx, v, sh);
        sh = undefined;
      }
      if (!sh) this.make(ctx, v, x.uid, x, null, { kind: 'item', item: x }, s, key);
      else if (!sameSpot(sh.spot, s)) {
        sh.spot = s;
        this.pose(v, sh, sh.g);
      }
    }
    if (isOpenStore(it.item)) {
      const carried = carriedOf(it);
      for (const c of carried) {
        const held = carriedHeld(c);
        const uid = carriedUid(c);
        if (!held || !uid) continue;
        const s = spotOf(c.spot, v.boards.length);
        if (!s) continue;
        const key = carriedKey(c);
        seen.add(uid);
        let sh = v.shown.get(uid);
        if (sh && (sh.key !== key || sh.carried !== c || (sh.spot.b !== s.b && (v.boards[sh.spot.b].on ?? '') !== (v.boards[s.b].on ?? '')))) {
          this.drop(ctx, v, sh);
          sh = undefined;
        }
        if (!sh) this.make(ctx, v, uid, null, c, held, s, key);
        else if (!sameSpot(sh.spot, s)) {
          sh.spot = s;
          this.pose(v, sh, sh.g);
        }
      }
    }
    for (const [uid, sh] of [...v.shown]) if (!seen.has(uid)) this.drop(ctx, v, sh);
  }

  private make(ctx: GameContext, v: View, uid: string, x: ItemInstance | null, carried: CarriedThing | null, held: NonNullable<Held>, s: Spot, key: string): void {
    const owner = `nd-store:${v.l.uid}:${uid}`;
    const emptyBox: Box3 = { minX: 0, maxX: 0, minY: 0, maxY: 0, minZ: 0, maxZ: 0 };
    const sh: Shown = { uid, it: x, carried, held, key, owner, g: null as unknown as THREE.Group, spot: s, box: emptyBox, rawBox: emptyBox, scale: 1, hit: { min: [0, 0, 0], max: [0, 0, 0] }, device: null as unknown as GarageDevice, told: false };
    const loose = ctx.loose as unknown as { shownHeld?: typeof ctx.loose.shownHeld; shownItem: typeof ctx.loose.shownItem };
    sh.g = loose.shownHeld ? loose.shownHeld(held, owner, (g) => this.pose(v, sh, g)) : held.kind === 'item' ? loose.shownItem(held.item, owner, (g) => this.pose(v, sh, g)) : new THREE.Group();
    if (!sh.g.userData.box) {
      sh.g.userData.box = new THREE.Box3(new THREE.Vector3(-0.05, 0, -0.05), new THREE.Vector3(0.05, 0.1, 0.05));
      this.pose(v, sh, sh.g);
    }
    sh.g.name = owner;
    this.holder(ctx, v, v.boards[s.b].on ?? '').add(sh.g);
    sh.device = this.deviceOf(v, sh);
    v.shown.set(uid, sh);
  }

  private drop(ctx: GameContext, v: View, sh: Shown): void {
    sh.g.removeFromParent();
    ctx.loose.dropShown(sh.owner);
    v.shown.delete(sh.uid);
  }

  /** nothing of it drawn any more */
  private forget(ctx: GameContext, v: View): void {
    for (const sh of [...v.shown.values()]) this.drop(ctx, v, sh);
    for (const h of v.holders.values()) h.removeFromParent();
    v.holders.clear();
    v.drawn = false;
    v.shutAt = -1;
  }

  /** a thing where its place says (`g`: its group, its box as drawn in userData.box) */
  private pose(v: View, sh: Shown, g: THREE.Group): void {
    const b3 = g.userData.box as THREE.Box3;
    const raw: Box3 = { minX: b3.min.x, maxX: b3.max.x, minY: b3.min.y, maxY: b3.max.y, minZ: b3.min.z, maxZ: b3.max.z };
    sh.rawBox = raw;
    const s = sh.spot;
    const board = v.boards[s.b];
    const k = v.l.item?.item === CREEL ? creelFitScale(raw, board) : 1;
    sh.scale = k;
    g.scale.setScalar(k);
    sh.box = scaleBox(raw, k);
    const st = standing(sh.box, s);
    g.position.set(s.x, board.y + (s.up ?? 0) + st.lift, s.z);
    if (sh.carried) {
      sh.carried.at = [s.x, board.y + (s.up ?? 0) + st.lift, s.z];
      sh.carried.yaw = s.r;
      if (s.lie) sh.carried.lie = s.lie;
      else delete sh.carried.lie;
    }
    this.qa.setFromAxisAngle(UP, -s.r);
    if (s.lie === 'z') this.qb.setFromAxisAngle(AX_Z, Math.PI / 2);
    else if (s.lie === 'x') this.qb.setFromAxisAngle(AX_X, -Math.PI / 2);
    else this.qb.identity();
    g.quaternion.copy(this.qa).multiply(this.qb);
    sh.told = false;
    // (its box for the mark, converted into g's unscaled local space so world hit box stays >= 8 cm + 1.5 cm pad)
    const hb = sh.hit as { min: [number, number, number]; max: [number, number, number] };
    const invK = 1 / Math.max(0.1, k);
    const mid = [(b3.min.x + b3.max.x) / 2, (b3.min.y + b3.max.y) / 2, (b3.min.z + b3.max.z) / 2];
    const half = [
      Math.max((HIT_MIN / 2) * invK, (b3.max.x - b3.min.x) / 2 + HIT_PAD * invK),
      Math.max((HIT_MIN / 2) * invK, (b3.max.y - b3.min.y) / 2 + HIT_PAD * invK),
      Math.max((HIT_MIN / 2) * invK, (b3.max.z - b3.min.z) / 2 + HIT_PAD * invK),
    ];
    for (let j = 0; j < 3; j++) {
      hb.min[j] = mid[j] - half[j];
      hb.max[j] = mid[j] + half[j];
    }
  }

  /** the group a board's things are drawn in: under the things lying about, moved each frame with the container (or the mover the board rides on) */
  private holder(ctx: GameContext, v: View, on: string): THREE.Group {
    let h = v.holders.get(on);
    if (!h) {
      h = new THREE.Group();
      h.name = `nd-store:${v.l.uid}:${on || 'in'}`;
      h.matrixAutoUpdate = false;
      ctx.loose.root.add(h);
      v.holders.set(on, h);
    }
    return h;
  }

  /** the groups where the container is drawn now (and every board's, so a thing can be aimed onto one with nothing on it) */
  private follow(ctx: GameContext, v: View): void {
    const model = v.model!;
    for (const b of v.boards) this.holder(ctx, v, b.on ?? '');
    const root = ctx.loose.root;
    root.updateMatrixWorld();
    const o = ctx.core.origin;
    const ox = o ? o.x : 0;
    const oy = o ? o.y : 0;
    const oz = o ? o.z : 0;
    const rebased = ox !== v.lastOx || oy !== v.lastOy || oz !== v.lastOz;
    v.lastOx = ox;
    v.lastOy = oy;
    v.lastOz = oz;
    const rootInv = this.m4b.copy(root.matrixWorld).invert();
    model.updateWorldMatrix(true, false);
    let moved = rebased;
    for (const [on, h] of v.holders) {
      if (!on) this.m4.copy(model.matrixWorld);
      else {
        let node = v.movers.get(on);
        if (!node) {
          node = model.getObjectByName(on) ?? model;
          v.movers.set(on, node);
        }
        node.updateWorldMatrix(true, false);
        const rest = v.rest?.get(on);
        this.m4.copy(node.matrixWorld);
        if (rest) this.m4.multiply(rest);
      }
      this.m4.premultiply(rootInv);
      // (standing still — most containers do: nothing to tell unless floating origin rebased)
      if (!rebased && this.m4.equals(h.matrix) && !h.matrixWorldNeedsUpdate) continue;
      h.matrix.copy(this.m4);
      h.matrixWorldNeedsUpdate = true;
      h.updateMatrixWorld(true);
      moved = true;
    }
    // (where each thing is drawn told to its look — its dirt is of its own frame: when it moved, rebased, or was put there)
    for (const sh of v.shown.values()) {
      if (!moved && sh.told) continue;
      sh.g.updateMatrixWorld(true);
      ctx.loose.placeShown(sh.owner, sh.g);
      sh.told = true;
    }
  }

  // ------------------------------------------------------------------ taken out, put in

  private deviceOf(v: View, sh: Shown): GarageDevice {
    const self = this;
    const l = v.l;
    return {
      id: sh.owner,
      get x() {
        return l.x;
      },
      get y() {
        return l.y + l.mid;
      },
      get z() {
        return l.z;
      },
      radius: 0.15,
      get outline() {
        return sh.g;
      },
      get word(): Text {
        return T(`拿起 <b>${heldName(sh.held)}</b>`, 'Pick it up');
      },
      get why(): Text | null {
        return (self.ctx?.player.roomFor(sh.held) ?? 0) > 0 ? null : T('手满了', 'Hands full');
      },
      get card(): ItemCard {
        const h = sh.held;
        if (h.kind === 'tool') return toolCard(h.tool);
        if (h.kind === 'part') return partCard(h.inst);
        return itemCardKept(h.item, itemNow(), self.time);
      },
      ground: true,
      lights: sh.owner,
      use: () => self.takeOut(v, sh),
      hit: (ray, reach) => boxHit(sh.g, ray, sh.hit, reach),
    };
  }

  /**
   * A thing taken out into the hands, as a thing lying about is taken up: onto a stack of its kind, else into a free
   * slot (the one selected then); what of a stack the hands have no room for stays where it stood. None of it: 手满了.
   * Supports both `box.inside` items and `box.state.carried` tools/parts on `OPEN_STORES`.
   */
  takeOut(v: View, sh: Shown): boolean {
    const ctx = this.ctx;
    const box = v.l.item;
    if (!ctx || !box) return false;
    if (sh.carried) {
      const list = carriedOf(box);
      const idx = list.indexOf(sh.carried);
      if (idx < 0) return false;
      const entry = sh.carried;
      const held = sh.held;
      const kg = heldMassOfThing(held);
      list.splice(idx, 1);
      let back: number;
      try {
        back = ctx.player.receive(held, box);
      } catch (e) {
        list.splice(Math.min(idx, list.length), 0, entry);
        throw e;
      }
      if (back >= 1) {
        list.splice(Math.min(idx, list.length), 0, entry);
        ctx.player.flashWhy('手满了');
        return false;
      }
      bringUp(ctx.player, held);
      if (!list.length && box.state) {
        delete (box.state as { carried?: unknown }).carried;
        if (!Object.keys(box.state).length) delete box.state;
      }
      this.changed(v);
      ctx.sound('pickup', kg);
      this.taken++;
      return true;
    }
    if (!sh.it) return false;
    const i = box.inside?.indexOf(sh.it) ?? -1;
    if (i < 0) return false;
    const now = itemNow();
    const all = countOf(sh.it);
    const kg = itemMass(sh.it);
    const out = takeInside(box, i, now)!;
    // (a thing that has gone off is what it has become before it is handed over)
    settleItem(out, now);
    const held: NonNullable<Held> = { kind: 'item', item: out };
    let back: number;
    try {
      back = ctx.player.receive(held, box);
    } catch (e) {
      backIn(box, i, out, now);
      throw e;
    }
    if (back > 0) backIn(box, i, out, now);
    if (back >= all) {
      ctx.player.flashWhy('手满了');
      return false;
    }
    if (back <= 0) {
      bringUp(ctx.player, held);
      if (box.state?.spots) delete box.state.spots[out.uid];
    }
    this.changed(v);
    ctx.sound('pickup', (kg * (all - back)) / all);
    this.taken++;
    return true;
  }

  /** Highest stack elevation above board floor among existing items/tools/parts overlapping `rect` on board `b`. */
  private stackUpAt(v: View, b: number, rect: Rect): number {
    let up = 0;
    for (const sh of v.shown.values()) {
      if (sh.spot.b !== b) continue;
      const st = standing(sh.box, sh.spot);
      if (!rectsOverlap(rect, st.rect)) continue;
      const top = (sh.spot.up ?? 0) + st.h;
      if (top > up) up = top;
    }
    const it = v.l.item;
    const spots = it?.state?.spots;
    if (it?.inside && spots && this.ctx) {
      for (const x of it.inside) {
        if (v.shown.has(x.uid)) continue;
        const sp = spotOf(spots[x.uid], v.boards.length);
        if (!sp || sp.b !== b) continue;
        const raw = this.boxOf(this.ctx, x);
        if (!raw) continue;
        const st = standing(this.fitBoxFor(v, raw, b), sp);
        if (!rectsOverlap(rect, st.rect)) continue;
        const top = (sp.up ?? 0) + st.h;
        if (top > up) up = top;
      }
    }
    if (it && isOpenStore(it.item) && this.ctx) {
      for (const c of carriedOf(it)) {
        const uid = carriedUid(c);
        if (!uid || v.shown.has(uid)) continue;
        const sp = spotOf(c.spot, v.boards.length);
        const h = sp && sp.b === b ? carriedHeld(c) : null;
        const raw = h ? this.boxOfHeld(this.ctx, h) : null;
        if (!sp || !raw) continue;
        const st = standing(raw, sp);
        if (!rectsOverlap(rect, st.rect)) continue;
        const top = (sp.up ?? 0) + st.h;
        if (top > up) up = top;
      }
    }
    return up;
  }

  /** Whether `held` is a compatible kind/size/nesting level for an open store (`OPEN_STORES`), ignoring full/weight. */
  private canEnterOpenStore(box: ItemInstance, held: NonNullable<Held>): boolean {
    if (held.kind === 'item') {
      if (held.item === box) return false;
      return accepts(box, held.item);
    }
    if (held.kind === 'tool') return true;
    return partDef(held.inst.part).carry !== 'large';
  }

  /** Why `held` cannot go into an open store (`OPEN_STORES`), ignoring geometry ('' = allowed by kind/slots/weight). */
  private openStoreWhy(box: ItemInstance, held: NonNullable<Held>): string {
    const holds = itemDef(box.item).holds!;
    const name = itemDef(box.item).name.zh;
    const usedSlots = openStoreSlotsUsed(box);
    const usedKg = openStoreMassUsed(box);
    if (held.kind === 'item') {
      if (held.item === box) return '不能放进自己里面';
      if (!accepts(box, held.item)) {
        const hd = itemDef(held.item.item);
        if (hd.carry === 'large') return `${name}装不下这么大的东西`;
        if (hd.holds && ((held.item.inside?.length ?? 0) > 0 || carriedOf(held.item).length > 0)) return '不能把装着东西的容器套进去';
        return `${name}不装这种东西`;
      }
      const unitKg = Math.max(1e-6, itemMass(held.item) / Math.max(1, countOf(held.item)));
      if (holds.maxKg !== undefined && usedKg + unitKg > holds.maxKg + 1e-6) return '太重了，装不下了';
      if (usedSlots >= holds.slots) {
        const canMerge =
          stackMax(held.item.item) > 1 &&
          (box.inside?.some((x) => x !== held.item && x.item === held.item.item && countOf(x) < stackMax(x.item)) ?? false);
        if (!canMerge) return `${name}装满了`;
      }
      if (roomInside(box, held.item, itemNow()) <= 0) return `${name}装满了`;
      return '';
    }
    if (held.kind === 'part' && partDef(held.inst.part).carry === 'large') return `${name}装不下这么大的零件`;
    if (usedSlots >= holds.slots) return `${name}装满了`;
    const kg = heldMassOfThing(held);
    if (holds.maxKg !== undefined && usedKg + kg > holds.maxKg + 1e-6) return '太重了，装不下了';
    return '';
  }

  /**
   * Why a thing in the hands does not go into a container at a place ('' it goes): a thing it does not take, the
   * container full (its slots, its weight), too big for that place, something standing there.
   * Open coolers, fishing creels, and open crates allow free vertical cavity stacking.
   */
  private putWhy(v: View, held: NonNullable<Held>, s: Spot, box: Box3): string {
    const it = v.l.item!;
    const board = v.boards[s.b];
    if (it.item === CREEL) {
      const cWhy = creelWhy(it, held);
      if (cWhy) return cWhy;
      if (held.kind === 'item' && roomInside(it, held.item, itemNow()) <= 0) return CREEL_FULL_HINT;
      if (s.lie) return '放不下';
      const fitBox = this.fitBoxFor(v, box, s.b);
      const st = standing(fitBox, s);
      if (!creelInsideWalls(board, st)) return '放不下';
      const up = this.stackUpAt(v, s.b, st.rect);
      if (up + st.h > board.clear + 0.04) return '叠太高了';
      s.up = up > 0.001 ? up : undefined;
      return '';
    }
    if (isOpenStore(it.item)) {
      const oWhy = this.openStoreWhy(it, held);
      if (oWhy) return oWhy;
      const st = standing(box, s);
      if (fitWhy(board, st)) return '放不下';
      const up = this.stackUpAt(v, s.b, st.rect);
      if (up + st.h > board.clear + 0.08) return '叠太高了';
      s.up = up > 0.001 ? up : undefined;
      return '';
    }
    const name = itemDef(it.item).name.zh;
    if (held.kind !== 'item' || held.item === it || !accepts(it, held.item)) return `${name}不装这种东西`;
    if (roomInside(it, held.item, itemNow()) <= 0) return `${name}装满了`;
    const st = standing(box, s);
    if (fitWhy(board, st)) return '放不下';
    if (it.item === COOLER) {
      const up = this.stackUpAt(v, s.b, st.rect);
      if (up + st.h > board.clear + 0.08) return '叠太高了';
      s.up = up > 0.001 ? up : undefined;
      return '';
    }
    if (!clearOf(st.rect, this.placedOn(v, s.b))) return '挡住了';
    return '';
  }

  /** what stands on a board now (its footprints), or on every board */
  private placedOn(v: View, b = -1): import('../../../../core/v3/nd/place').Rect[] {
    const out = [];
    for (const sh of v.shown.values()) if (b < 0 || sh.spot.b === b) out.push(standing(sh.box, sh.spot).rect);
    const it = v.l.item;
    const spots = it?.state?.spots;
    if (it?.inside && spots && this.ctx) {
      for (const x of it.inside) {
        if (v.shown.has(x.uid)) continue;
        const sp = spotOf(spots[x.uid], v.boards.length);
        if (!sp || (b >= 0 && sp.b !== b)) continue;
        const xb = this.boxOf(this.ctx, x);
        if (xb) out.push(standing(this.fitBoxFor(v, xb, sp.b), sp).rect);
      }
    }
    if (it && isOpenStore(it.item) && this.ctx) {
      for (const c of carriedOf(it)) {
        const uid = carriedUid(c);
        if (!uid || v.shown.has(uid)) continue;
        const sp = spotOf(c.spot, v.boards.length);
        if (!sp || (b >= 0 && sp.b !== b)) continue;
        const h = carriedHeld(c);
        const xb = h ? this.boxOfHeld(this.ctx, h) : null;
        if (xb) out.push(standing(xb, sp).rect);
      }
    }
    return out;
  }

  /**
   * The thing in the hands into the container at a place: a stack of its own there while a slot is free (as much of it
   * as the container's weight takes: the rest stays in the hands); with none free, onto the stacks in it it joins (they
   * stand where they stand). Tools and parts go into `box.state.carried` on `OPEN_STORES`. How many did NOT go in.
   */
  private putInto(v: View, held: NonNullable<Held>, s: Spot, boxHint?: Box3): number {
    const ctx = this.ctx!;
    const box = v.l.item!;
    const holds = itemDef(box.item).holds!;
    if (held.kind !== 'item') {
      if (!isOpenStore(box.item)) return 1;
      if (this.openStoreWhy(box, held)) return 1;
      const board = v.boards[s.b];
      const raw = boxHint ?? this.boxOfHeld(ctx, held) ?? { minX: -0.05, maxX: 0.05, minY: 0, maxY: 0.1, minZ: -0.05, maxZ: 0.05 };
      const st = standing(raw, s);
      const entry: CarriedThing = {
        ...(held.kind === 'tool' ? { tool: held.tool } : { part: held.inst }),
        at: [s.x, board.y + (s.up ?? 0) + st.lift, s.z],
        yaw: s.r,
        ...(s.lie ? { lie: s.lie } : {}),
        spot: spotSaved(s),
      };
      const stObj = (box.state ??= {}) as { carried?: CarriedThing[] };
      (stObj.carried ??= []).push(entry);
      this.changed(v);
      ctx.sound('putdown', Math.min(1, heldMassOfThing(held) / 6));
      this.put++;
      return 0;
    }
    const it = held.item;
    const now = itemNow();
    const all = countOf(it);
    let room = roomInside(box, it, now);
    if (isOpenStore(box.item) && holds.maxKg !== undefined) {
      const unitKg = Math.max(1e-6, itemMass(it) / Math.max(1, all));
      const remKg = Math.max(0, holds.maxKg - openStoreMassUsed(box));
      room = Math.min(room, Math.floor((remKg + 1e-6) / unitKg));
    }
    if (room <= 0) return all;
    const kg = itemMass(it);
    const usedSlots = isOpenStore(box.item) ? openStoreSlotsUsed(box) : (box.inside?.length ?? 0);
    let left: number;
    if (usedSlots < holds.slots) {
      const go = room < all ? splitStack(it, room) : it;
      if (!go) return all;
      setFreshRate(go, now, boxDecay(box));
      (box.inside ??= []).push(go);
      ((box.state ??= {}).spots ??= {})[go.uid] = spotSaved(s);
      left = go === it ? 0 : all - room;
    } else left = putInside(box, it, now);
    if (left >= all) return all;
    this.changed(v);
    ctx.sound('putdown', Math.min(1, (kg * (all - left)) / all / 6));
    this.put++;
    return left;
  }

  /**
   * Stack-merge fast path: merge `held.item` strictly into already-present compatible partial stacks on reached
   * boards inside `v` (respecting `holds.maxKg`, freshness compatibility, and `stackMax`) without allocating a new
   * unspotted slot. Returns remaining count (`left`) when >= 1 item merged, or `null` when nothing could merge.
   */
  private mergeIntoExisting(v: View, held: NonNullable<Held>): number | null {
    const ctx = this.ctx!;
    const box = v.l.item!;
    if (held.kind !== 'item') return null;
    const inst = held.item;
    const max = stackMax(inst.item);
    const list = box.inside;
    if (max <= 1 || !list?.length) return null;
    const now = itemNow();
    const all = countOf(inst);
    let can = roomInside(box, inst, now);
    const holds = itemDef(box.item).holds;
    if (isOpenStore(box.item) && holds?.maxKg !== undefined) {
      const unitKg = Math.max(1e-6, itemMass(inst) / Math.max(1, all));
      const remKg = Math.max(0, holds.maxKg - openStoreMassUsed(box));
      can = Math.min(can, Math.floor((remKg + 1e-6) / unitKg));
    }
    if (can <= 0) return null;
    const kg = itemMass(inst);
    const prevFresh = inst.fresh;
    const prevT0 = inst.t0;
    const prevFk = inst.fk;
    let capLeft = can;
    let merged = 0;
    const spots = box.state?.spots;
    for (let i = 0; i < list.length && capLeft > 0 && countOf(inst) > 0; i++) {
      const s = list[i];
      if (s === inst || s.item !== inst.item) continue;
      const space = max - countOf(s);
      if (space <= 0) continue;
      const sp = spots ? spotOf(spots[s.uid], v.boards.length) : null;
      if (sp && !this.reached(box, v.boards[sp.b])) continue;
      const sk = s.fk ?? 1;
      if (inst.fresh !== undefined && (inst.fk ?? 1) !== sk) setFreshRate(inst, now, sk);
      if (!canStack(s, inst, now)) continue;
      const take = Math.min(space, capLeft, countOf(inst));
      if (take <= 0) continue;
      if (take < countOf(inst)) {
        const chunk = splitStack(inst, take);
        if (!chunk) continue;
        mergeStacks(s, chunk, now);
      } else {
        mergeStacks(s, inst, now);
      }
      capLeft -= take;
      merged += take;
    }
    if (merged <= 0) {
      if (prevFresh === undefined) delete inst.fresh;
      else inst.fresh = prevFresh;
      if (prevT0 === undefined) delete inst.t0;
      else inst.t0 = prevT0;
      if (prevFk === undefined) delete inst.fk;
      else inst.fk = prevFk;
      return null;
    }
    const left = all - merged;
    if (left > 0) setFreshRate(inst, now, prevFk ?? 1);
    this.changed(v);
    ctx.sound('putdown', Math.min(1, (kg * merged) / all / 6));
    this.put++;
    return left;
  }

  /** what is in it changed: the things lying about are told (lists made again; a place it belonged to lets it go), what it rides in is weighed again */
  private changed(v: View): void {
    const ctx = this.ctx!;
    ctx.loose.touch(v.l);
    const on = v.l.riding?.on;
    const veh = on ? ctx.vehicles.find((x) => (x as unknown) === on) : undefined;
    if (veh) ctx.cargo.weigh(veh);
  }

  // ------------------------------------------------------------------ Q: into the container the mark is on

  /** the container a target of the mark is (the thing itself, its lid's, door's, drawer's or a thing's in it), null: none */
  private viewOf(t: unknown): View | null {
    const tg = t as { kind?: string; loose?: Loose; device?: GarageDevice } | null;
    if (!tg) return null;
    if (tg.kind === 'loose' && tg.loose) return this.views.get(tg.loose) ?? null;
    if (tg.kind !== 'device' || !tg.device) return null;
    const l = tg.device.loose;
    if (l) return this.views.get(l) ?? null;
    const m = /^(lids|nd-home|nd-dig|nd-store):([^:]+)/.exec(tg.device.id);
    return m ? (this.byUid.get(m[2]) ?? null) : null;
  }

  /**
   * Container view for an aimed target, guarding dual-system furniture (e.g. `nd_kitchen_stand` has `nd-store`
   * drawers AND `nd-home` cupboards): an `nd-home:<uid>:<mover>` device whose `<mover>` does not back any reached
   * board of `v` returns `null` so it falls through cleanly to `nd-home`.
   */
  private viewFromTarget(t: unknown): View | null {
    const v = this.viewOf(t);
    if (!v || !v.l.item) return null;
    const tg = t as { kind?: string; device?: GarageDevice } | null;
    if (tg?.kind === 'device' && tg.device) {
      const id = tg.device.id;
      if (id.startsWith('nd-home:')) {
        const sep = id.indexOf(':', 8);
        if (sep > 0) {
          const mover = id.slice(sep + 1);
          let matches = false;
          for (let i = 0; i < v.boards.length; i++) {
            const b = v.boards[i];
            if (this.reached(v.l.item, b) && b.behind.includes(mover)) {
              matches = true;
              break;
            }
          }
          if (!matches) return null;
        }
      }
    }
    return v;
  }

  private qWord(t: unknown): string | null {
    const aimed = this.aimedOpenBoard();
    const v = aimed?.v ?? this.viewFromTarget(t);
    if (!v || !v.drawn || !v.l.item || !this.anyReached(v)) return null;
    const it = v.l.item;
    const held = this.ctx?.player.held;
    if (held) {
      if (it.item === CREEL) {
        if (held.kind !== 'item' || held.item === it) return null;
        const reason = creelRejectReason(it, held.item);
        if (reason === 'not_fish' || reason === 'too_large') return null;
      } else if (isOpenStore(it.item)) {
        if (!this.canEnterOpenStore(it, held)) return null;
      } else if (held.kind !== 'item' || held.item === it || !accepts(it, held.item)) {
        return null;
      }
    }
    return `放进 <b>${itemDef(it.item).name.zh}</b>`;
  }

  /** Find any open container board the player's crosshair is aimed into (even over empty cavity interior). Zero-alloc. */
  private aimedOpenBoard(): { v: View; b: number; px: number; pz: number } | null {
    const ctx = this.ctx;
    if (!ctx) return null;
    const o = ctx.core.origin;
    const eye = this.v3.set(ctx.player.eye.x - o.x, ctx.player.eye.y - o.y, ctx.player.eye.z - o.z);
    const dir = ctx.player.dir;
    let bestV: View | null = null;
    let bestB = -1;
    let bestT = Infinity;
    let bestPx = 0;
    let bestPz = 0;
    for (const v of this.views.values()) {
      if (!v.drawn || !v.model) continue;
      const it = v.l.item;
      if (!it) continue;
      const dx = v.l.x - ctx.player.eye.x;
      const dz = v.l.z - ctx.player.eye.z;
      if (dx * dx + dz * dz > 16) continue;
      for (let bi = 0; bi < v.boards.length; bi++) {
        const board = v.boards[bi];
        if (!this.reached(it, board)) continue;
        const h = v.holders.get(board.on ?? '');
        if (!h) continue;
        this.m4.copy(h.matrixWorld).invert();
        const ro = this.o3.copy(eye).applyMatrix4(this.m4);
        const rd = this.d3.set(dir.x, dir.y, dir.z).transformDirection(this.m4);
        if (!enterRoom(board, ro, rd, enterHit, topRimY(it.item, board), isOpenStore(it.item) ? 0.015 : 0)) continue;
        if (enterHit.t <= 2.8 && enterHit.t < bestT) {
          bestT = enterHit.t;
          bestV = v;
          bestB = bi;
          bestPx = enterHit.x;
          bestPz = enterHit.z;
        }
      }
    }
    if (!bestV) return null;
    this.aimedHit.v = bestV;
    this.aimedHit.b = bestB;
    this.aimedHit.px = bestPx;
    this.aimedHit.pz = bestPz;
    return this.aimedHit;
  }

  /** Q short-tap while aiming into any open container: gently stow into the aimed or first fitting open board. */
  private qInto(t: unknown, held: Held): boolean {
    const ctx = this.ctx;
    if (!ctx || !held) return false;
    const aimed = this.aimedOpenBoard();
    const tv = this.viewFromTarget(t);
    const v = aimed?.v ?? tv;
    if (!v || !v.drawn || !this.anyReached(v)) return false;
    const it = v.l.item!;
    const name = itemDef(it.item).name.zh;
    const openCrate = isOpenStore(it.item);
    if (it.item === CREEL) {
      if (held.kind !== 'item' || held.item === it) return false;
      const reason = creelRejectReason(it, held.item);
      if (reason === 'not_fish') return false;
      if (reason === 'too_large') {
        ctx.player.flashWhy(GIANT_FISH_CREEL_HINT);
        return true;
      }
      if (reason === 'full' || roomInside(it, held.item, itemNow()) <= 0) {
        ctx.player.flashWhy(CREEL_FULL_HINT);
        return true;
      }
    } else if (openCrate) {
      if (!this.canEnterOpenStore(it, held)) {
        if (held.kind === 'item' && held.item !== it && itemDef(held.item.item).holds && ((held.item.inside?.length ?? 0) > 0 || carriedOf(held.item).length > 0)) {
          ctx.player.flashWhy('不能把装着东西的容器套进去');
          return true;
        }
        return false;
      }
      const oWhy = this.openStoreWhy(it, held);
      if (oWhy) {
        ctx.player.flashWhy(oWhy);
        return true;
      }
    } else {
      if (held.kind !== 'item' || held.item === it || !accepts(it, held.item)) return false;
      if (roomInside(it, held.item, itemNow()) <= 0) {
        ctx.player.flashWhy(`${name}装满了`);
        return true;
      }
    }
    const usedSlots = openCrate ? openStoreSlotsUsed(it) : (it.inside?.length ?? 0);
    // When all container slots are already occupied, only stack-merging into an existing reached stack can succeed.
    if (usedSlots >= itemDef(it.item).holds!.slots) {
      const merged = this.mergeIntoExisting(v, held);
      if (merged !== null) {
        if (merged <= 0) ctx.player.held = null;
        return true;
      }
      ctx.player.flashWhy(it.item === CREEL ? CREEL_FULL_HINT : `${name}装满了`);
      return true;
    }
    const rawBox = ctx.cargo.boxOf(held);
    if (!rawBox) {
      const merged = this.mergeIntoExisting(v, held);
      if (merged !== null) {
        if (merged <= 0) ctx.player.held = null;
        return true;
      }
      return false;
    }
    const openBoards: number[] = [];
    if (aimed && aimed.v === v) openBoards.push(aimed.b);
    for (let bi = 0; bi < v.boards.length; bi++) {
      if (aimed && aimed.v === v && bi === aimed.b) continue;
      if (this.reached(it, v.boards[bi])) openBoards.push(bi);
    }
    if (!openBoards.length) return false;
    const fitBox = this.fitBoxFor(v, rawBox, openBoards[0]);
    let spot: Spot | null = null;
    // 1. Prefer the exact aimed board spot (matching boardAim's holder matrixWorld rotation for swung door shelves).
    if (aimed && aimed.v === v) {
      const board = v.boards[aimed.b];
      const h = v.holders.get(board.on ?? '');
      const e = h?.matrixWorld.elements;
      const r = e ? ctx.player.walker.heading - Math.atan2(e[2], e[0]) : ctx.player.walker.heading - v.l.yaw;
      const ab = this.fitBoxFor(v, rawBox, aimed.b);
      const at = aimOn(board, ab, r, undefined, aimed.px, aimed.pz, false);
      const cand: Spot = { b: aimed.b, x: at.x, z: at.z, r };
      this.alignCreelSpot(v, ab, cand, aimed.px, aimed.pz, false);
      if (!this.putWhy(v, held, cand, rawBox)) spot = cand;
    }
    // 2 & 3. First fitting spot across all open boards: upright first, then laid on side (for shallow 8-9 cm drawers).
    if (!spot) {
      const placed: Placed[] = [];
      for (const sh of v.shown.values()) placed.push(placedOf(sh.box, sh.spot));
      const spots = it.state?.spots;
      if (spots && it.inside) {
        for (const x of it.inside) {
          if (v.shown.has(x.uid)) continue;
          const sp = spotOf(spots[x.uid], v.boards.length);
          const xb = sp ? this.boxOf(ctx, x) : null;
          if (sp && xb) placed.push(placedOf(this.fitBoxFor(v, xb, sp.b), sp));
        }
      }
      if (openCrate) {
        for (const c of carriedOf(it)) {
          const uid = carriedUid(c);
          if (!uid || v.shown.has(uid)) continue;
          const sp = spotOf(c.spot, v.boards.length);
          const ch = sp ? carriedHeld(c) : null;
          const xb = ch ? this.boxOfHeld(ctx, ch) : null;
          if (sp && xb) placed.push(placedOf(xb, sp));
        }
      }
      if (it.item === CREEL) {
        const cand = layOutCreel(v.boards[0], [fitBox], placed)[0];
        if (cand && !this.putWhy(v, held, cand, rawBox)) spot = cand;
      } else {
        spot = firstFit(v.boards, openBoards, fitBox, placed, UPRIGHT) ?? firstFit(v.boards, openBoards, fitBox, placed, ANY_WAY);
      }
    }
    // 4. Vertical cavity stacking scan for cooler and open crates when the floor is full (creel handled by layOutCreel).
    if (!spot && (it.item === COOLER || openCrate)) {
      const board = v.boards[0];
      let bestStack: Spot | null = null;
      let bestUp = Infinity;
      const h = v.holders.get(board.on ?? '');
      const e = h?.matrixWorld.elements;
      const r0 = e ? ctx.player.walker.heading - Math.atan2(e[2], e[0]) : ctx.player.walker.heading - v.l.yaw;
      const rots = [r0, r0 + Math.PI / 2];
      for (const r of rots) {
        for (let gx = board.x[0] + 0.04; gx <= board.x[1] - 0.04; gx += 0.06) {
          for (let gz = board.z[0] + 0.04; gz <= board.z[1] - 0.04; gz += 0.06) {
            const at = aimOn(board, fitBox, r, undefined, gx, gz, false);
            const cand: Spot = { b: 0, x: at.x, z: at.z, r };
            if (!this.putWhy(v, held, cand, rawBox) && (cand.up ?? 0) < bestUp) {
              bestUp = cand.up ?? 0;
              bestStack = cand;
            }
          }
        }
      }
      spot = bestStack;
    }
    if (!spot) {
      const merged = this.mergeIntoExisting(v, held);
      if (merged !== null) {
        if (merged <= 0) ctx.player.held = null;
        return true;
      }
      ctx.player.flashWhy(`${name}放不下了`);
      return true;
    }
    const left = this.putInto(v, held, spot, rawBox);
    if (left <= 0) ctx.player.held = null;
    return true;
  }

  // ------------------------------------------------------------------ R: put down just so, onto a board

  /**
   * Where a thing held out would stand on a board of an open container the line of sight goes into (render space): the
   * line comes into the board's room by its open side — the top of a cooler, a chest or a drawer pulled out, the front
   * of a fridge's shelf, the inner side of a shelf in its open door — and the thing's middle goes where the line comes
   * down to the board (or where it leaves the room, over the board), kept on it; said why not where it may not go.
   * null: the line goes into no open container.
   */
  boardAim(eye: THREE.Vector3, dir: THREE.Vector3, box: Box3, yaw: number, grid: boolean, reach: number): BoardAim | null {
    const ctx = this.ctx;
    const held = ctx?.player.held;
    if (!ctx || !held) return null;
    const o = ctx.core.origin;
    let best: { v: View; b: number; h: THREE.Group; t: number; px: number; pz: number } | null = null;
    for (const v of this.views.values()) {
      if (!v.drawn || !v.model) continue;
      const l = v.l;
      if ((l.x - (eye.x + o.x)) ** 2 + (l.z - (eye.z + o.z)) ** 2 > (reach + 1.5) ** 2) continue;
      for (let bi = 0; bi < v.boards.length; bi++) {
        const board = v.boards[bi];
        if (!this.reached(l.item!, board)) continue;
        const h = v.holders.get(board.on ?? '');
        if (!h) continue;
        this.m4.copy(h.matrixWorld).invert();
        const ro = this.o3.copy(eye).applyMatrix4(this.m4);
        const rd = this.d3.copy(dir).transformDirection(this.m4);
        if (!enterRoom(board, ro, rd, enterHit, topRimY(l.item!.item, board), isOpenStore(l.item!.item) ? 0.015 : 0)) continue;
        if (enterHit.t > reach || (best && enterHit.t >= best.t)) continue;
        best = { v, b: bi, h, t: enterHit.t, px: enterHit.x, pz: enterHit.z };
      }
    }
    if (!best) return null;
    const { v, b, h } = best;
    const board = v.boards[b];
    // (its turn on the board: its heading against the frame the board is in — a door's turned with the door)
    const e = h.matrixWorld.elements;
    const r = yaw - Math.atan2(e[2], e[0]);
    const fitBox = this.fitBoxFor(v, box, b);
    const at = aimOn(board, fitBox, r, undefined, best.px, best.pz, grid);
    const s: Spot = { b, x: at.x, z: at.z, r };
    this.alignCreelSpot(v, fitBox, s, best.px, best.pz, grid);
    const why = this.putWhy(v, held, s, box);
    const st = standing(fitBox, s);
    const w = h.localToWorld(this.v3.set(s.x, board.y + (s.up ?? 0) + st.lift + 0.002, s.z));
    return {
      ok: !why,
      why,
      x: w.x + o.x,
      y: w.y + o.y,
      z: w.z + o.z,
      on: v.l.riding?.on ?? null,
      dist: best.t,
      put: (thing) => {
        const tb = ctx.cargo.boxOf(thing) ?? box;
        const tf = this.fitBoxFor(v, tb, b);
        const putSpot: Spot = { ...s };
        this.alignCreelSpot(v, tf, putSpot, best.px, best.pz, grid);
        const no = this.putWhy(v, thing, putSpot, tb);
        if (no) {
          ctx.player.flashWhy(no);
          return -1;
        }
        const n = thing.kind === 'item' ? countOf(thing.item) : 1;
        const left = this.putInto(v, thing, putSpot, tb);
        return left >= n ? -1 : left;
      },
    };
  }

  /**
   * D5 pre-pickup hook (`player.host.beforeTakeLoose`): if an open crate (`OPEN_STORES`) has any loose items/tools/parts
   * physically dropped/resting inside its open cavity, absorb them into `inside[]` / `state.carried[]` before pickup so
   * nothing is ever left floating behind. Always returns true (weight limits are enforced by `player.takeLoose`).
   */
  absorbLoose(l: Loose): boolean {
    const ctx = this.ctx;
    if (!ctx || !l.item || !isOpenStore(l.item.item)) return true;
    const v = this.views.get(l);
    if (!v || !v.boards.length) return true;
    const board = v.boards[0];
    const o = ctx.core.origin;
    l.obj.updateMatrixWorld(true);
    const inv = this.m4.copy(l.obj.matrixWorld).invert();
    const on = l.riding?.on ?? null;
    const candidates = [...ctx.loose.list];
    for (const m of candidates) {
      if (m === l || m.shut || m.fly || (!m.resting && !m.riding) || (m.riding?.on ?? null) !== on) continue;
      if (Math.abs(m.x - l.x) > 0.8 || Math.abs(m.z - l.z) > 0.8 || Math.abs(m.y - l.y) > 0.8) continue;
      const mb = ctx.loose.snugBoxOf(m);
      let mx = m.x - o.x;
      let my = m.y - o.y;
      let mz = m.z - o.z;
      if (mb) {
        m.obj.updateMatrixWorld(true);
        this.o3.set((mb.minX + mb.maxX) * 0.5, (mb.minY + mb.maxY) * 0.5, (mb.minZ + mb.maxZ) * 0.5).applyMatrix4(m.obj.matrixWorld);
        mx = this.o3.x;
        my = this.o3.y;
        mz = this.o3.z;
      }
      const loc = this.v3.set(mx, my, mz).applyMatrix4(inv);
      const insideCavity =
        m.under === l ||
        (loc.x >= board.x[0] - 0.03 &&
          loc.x <= board.x[1] + 0.03 &&
          loc.z >= board.z[0] - 0.03 &&
          loc.z <= board.z[1] + 0.03 &&
          loc.y >= board.y - 0.04 &&
          loc.y <= board.y + board.clear + 0.08);
      if (!insideCavity) continue;
      const held: NonNullable<Held> | null = m.part
        ? { kind: 'part', inst: m.part }
        : m.tool
          ? { kind: 'tool', tool: m.tool }
          : m.item
            ? { kind: 'item', item: m.item }
            : null;
      if (!held || this.openStoreWhy(l.item, held)) continue;
      const box = ctx.cargo.boxOf(held) ?? mb;
      if (!box) continue;
      const r = m.yaw - l.yaw;
      const at = aimOn(board, box, r, m.lie, loc.x, loc.z, false);
      let s: Spot | null = { b: 0, x: at.x, z: at.z, r, ...(m.lie ? { lie: m.lie } : {}) };
      if (this.putWhy(v, held, s, box)) {
        const placed: Placed[] = [...v.shown.values()].map((sh) => placedOf(sh.box, sh.spot));
        s = firstFit(v.boards, [0], box, placed, UPRIGHT) ?? firstFit(v.boards, [0], box, placed, ANY_WAY);
        if (!s) {
          for (const rr of [r, r + Math.PI / 2]) {
            const at2 = aimOn(board, box, rr, undefined, (board.x[0] + board.x[1]) * 0.5, (board.z[0] + board.z[1]) * 0.5, false);
            const c2: Spot = { b: 0, x: at2.x, z: at2.z, r: rr };
            if (!this.putWhy(v, held, c2, box)) {
              s = c2;
              break;
            }
          }
        }
      }
      if (!s) continue;
      const left = this.putInto(v, held, s, box);
      if (left <= 0) ctx.loose.remove(m);
    }
    return true;
  }

  // ------------------------------------------------------------------ the mark

  near(at: PlanPoint, r: number, out: GarageDevice[]): void {
    for (const v of this.views.values()) {
      if (!v.drawn || !v.shown.size) continue;
      const dx = v.l.x - at.x;
      const dz = v.l.z - at.z;
      const rr = r + v.l.radius + 0.5;
      if (dx * dx + dz * dz > rr * rr) continue;
      const it = v.l.item!;
      for (const sh of v.shown.values()) if (this.reached(it, v.boards[sh.spot.b])) out.push(sh.device);
    }
  }

  telemetry(): Record<string, unknown> {
    let drawn = 0;
    let shown = 0;
    for (const v of this.views.values()) {
      if (v.drawn) drawn++;
      shown += v.shown.size;
    }
    return { containers: this.views.size, drawn, shown, taken: this.taken, put: this.put };
  }

  readonly harness = {
    /** the containers lying about: their boards reached, the things drawn in them (where, in their frames and in the world) */
    views: (): { uid: string; item: string; drawn: boolean; reached: boolean[]; things: { uid: string; item: string; n: number; b: number; x: number; z: number; r: number; lie: string | null; up: number; drawn: boolean; at: { x: number; y: number; z: number } }[] }[] =>
      [...this.views.values()].map((v) => ({
        uid: v.l.uid,
        item: v.l.item!.item,
        drawn: v.drawn,
        reached: v.boards.map((b) => this.reached(v.l.item!, b)),
        things: [...v.shown.values()].map((sh) => ({
          uid: sh.uid,
          item: sh.held.kind === 'item' ? sh.held.item.item : sh.held.kind === 'tool' ? sh.held.tool.kind : sh.held.inst.part,
          n: sh.held.kind === 'item' ? countOf(sh.held.item) : 1,
          b: sh.spot.b,
          x: sh.spot.x,
          z: sh.spot.z,
          r: sh.spot.r,
          lie: sh.spot.lie ?? null,
          up: sh.spot.up ?? 0,
          drawn: sh.g.children.length > 0,
          at: this.midOf(sh),
        })),
      })),
    /** where a board's floor's middle is (world), or a point of it (its frame's x, z): to look at */
    boardAt: (uid: string, b: number, x?: number, z?: number): { x: number; y: number; z: number } | null => {
      const v = this.byUid.get(uid);
      const board = v?.boards[b];
      const h = board ? v.holders.get(board.on ?? '') : undefined;
      if (!v || !board || !h || !this.ctx) return null;
      const o = this.ctx.core.origin;
      const w = h.localToWorld(new THREE.Vector3(x ?? (board.x[0] + board.x[1]) / 2, board.y, z ?? (board.z[0] + board.z[1]) / 2));
      return { x: w.x + o.x, y: w.y + o.y, z: w.z + o.z };
    },
  };

  /** a drawn thing's middle (world) */
  private midOf(sh: Shown): { x: number; y: number; z: number } {
    const o = this.ctx!.core.origin;
    const b = sh.rawBox;
    const w = sh.g.localToWorld(new THREE.Vector3((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, (b.minZ + b.maxZ) / 2));
    return { x: w.x + o.x, y: w.y + o.y, z: w.z + o.z };
  }
}

/** what came out of row i and did not go into the hands after all is back where it was, going off as the box has it */
function backIn(box: ItemInstance, i: number, out: ItemInstance, now: number): void {
  const list = (box.inside ??= []);
  if (!list.includes(out)) list.splice(Math.min(i, list.length), 0, out);
  setFreshRate(out, now, boxDecay(box));
}

/** a number that is another whenever what is in a container is (which things, of what kind, how many — including state.carried) */
function insideSig(box: ItemInstance): number {
  const list = box.inside;
  const carried = isOpenStore(box.item) ? carriedOf(box) : [];
  if (!list?.length && !carried.length) return 0;
  let h = (list?.length ?? 0) + Math.imul(carried.length, 97);
  if (list) {
    for (const x of list) {
      h = (Math.imul(h, 31) + strKey(x.uid)) | 0;
      h = (Math.imul(h, 31) + strKey(x.item)) | 0;
      h = (Math.imul(h, 31) + (x.n ?? 1)) | 0;
    }
  }
  for (const c of carried) {
    h = (Math.imul(h, 31) + strKey(carriedKey(c))) | 0;
    if (c.tool?.litres !== undefined) h = (Math.imul(h, 31) + Math.round(c.tool.litres * 100)) | 0;
    if (c.item) h = (Math.imul(h, 31) + (c.item.n ?? 1)) | 0;
  }
  return h;
}

function strKey(s: string): number {
  let h = 7;
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0;
  return h;
}

function sameSpot(a: Spot, b: Spot): boolean {
  return a.b === b.b && a.x === b.x && a.z === b.z && a.r === b.r && a.lie === b.lie && (a.up ?? 0) === (b.up ?? 0);
}

const enterHit = { t: 0, x: 0, z: 0 };

/**
 * Where a line (the board's frame) comes into a board's room by its open side, and where it comes down to the board
 * or leaves the room over it: false when it misses the room or comes in by another side (through a wall). Zero-alloc.
 */
function enterRoom(board: Board, o: THREE.Vector3, d: THREE.Vector3, out: { t: number; x: number; z: number }, topY?: number, pad = 0): boolean {
  let t0 = -Infinity;
  let t1 = Infinity;
  let axis = -1;
  let side = 0;
  const x0 = board.x[0] - pad;
  const x1 = board.x[1] + pad;
  const z0 = board.z[0] - pad;
  const z1 = board.z[1] + pad;
  // axis 0 (x)
  if (Math.abs(d.x) < 1e-9) {
    if (o.x < x0 || o.x > x1) return false;
  } else {
    let a = (x0 - o.x) / d.x;
    let b = (x1 - o.x) / d.x;
    let s = -1;
    if (a > b) {
      const tmp = a;
      a = b;
      b = tmp;
      s = 1;
    }
    if (a > t0) {
      t0 = a;
      axis = 0;
      side = s;
    }
    if (b < t1) t1 = b;
  }
  // axis 1 (y)
  const yHi = topY ?? board.y + board.clear;
  if (Math.abs(d.y) < 1e-9) {
    if (o.y < board.y || o.y > yHi) return false;
  } else {
    let a = (board.y - o.y) / d.y;
    let b = (yHi - o.y) / d.y;
    let s = -1;
    if (a > b) {
      const tmp = a;
      a = b;
      b = tmp;
      s = 1;
    }
    if (a > t0) {
      t0 = a;
      axis = 1;
      side = s;
    }
    if (b < t1) t1 = b;
  }
  // axis 2 (z)
  if (Math.abs(d.z) < 1e-9) {
    if (o.z < z0 || o.z > z1) return false;
  } else {
    let a = (z0 - o.z) / d.z;
    let b = (z1 - o.z) / d.z;
    let s = -1;
    if (a > b) {
      const tmp = a;
      a = b;
      b = tmp;
      s = 1;
    }
    if (a > t0) {
      t0 = a;
      axis = 2;
      side = s;
    }
    if (b < t1) t1 = b;
  }
  if (!(t1 > t0) || t0 < 0) return false;
  const by = board.from === 'top' ? axis === 1 && side > 0 : board.from === 'front' ? axis === 0 && side > 0 : axis === 0 && side < 0;
  if (!by) return false;
  // (down to the board, or where it leaves the room)
  const tf = d.y < -1e-6 ? (board.y - o.y) / d.y : Infinity;
  const t = Math.max(t0, Math.min(tf, t1));
  out.t = t0;
  out.x = o.x + t * d.x;
  out.z = o.z + t * d.z;
  return true;
}
