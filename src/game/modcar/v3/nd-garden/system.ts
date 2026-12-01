/**
 * The ND plant pot & 3-bed planter system (11 golden crops, 4-stage visual evolution & 4 living animations).
 *
 * Strict 240fps compliance:
 * - Zero per-frame object/vector/string allocations in step(), lateUpdate(), draw(), at(), and hit().
 * - Never calls loose.touch() per frame — only on real state transitions (sow, water, stage advance, ripen, harvest).
 * - All animations (wind + vehicle sway, elastic stage/sow pop, dry wilt & water rebound, harvest recoil, fruit pop-in,
 *   ripe fruit living breath/bob, warm-golden rim sheen, and 24-mote floating pollen pool) operate in place on
 *   pre-allocated Object3D transforms and typed arrays.
 */
import * as THREE from 'three';
import type { System } from '../../../../core/kernel/systems';
import { itemDef, itemPaint, newItem, type ItemInstance } from '../../../../core/modcar/items';
import type { Text } from '../../../../core/modcar/types';
import { smoothstep } from '../../../../core/math/util';
import { CROP_IDS, CROP_INFO, ND_FRUIT, type CropId } from '../../../../core/v3/nd/items';
import { bedsOf, cropOfSeeds, fruitsLeft, growSOf, growing, grownOf, pick, potOf, potStep, POT, sow, stageOf, water } from '../../../../core/v3/nd/plants';
import { isCleanWaterVessel, isCoolantContaminated, nonWaterToolWhy } from '../../../../core/v3/nd/water';
import { floraMaterial } from '../../../scene/flora/material';
import { surfaceMaterial } from '../../../render/materials';
import { cloneModel, itemGlb, type Model } from '../../assets';
import type { GarageDevice } from '../../garageStub';
import type { TransferView } from '../../hudItems';
import { itemCardKept, type ItemCard } from '../../itemInfo';
import { itemNow } from '../../itemTime';
import type { GameContext } from '../../kernel/context';
import type { InteractSource, PlanPoint } from '../../kernel/interact';
import type { Loose } from '../../loose';
import { applyMaterials, CarMaterials } from '../../materials';
import type { HandsUse, Held } from '../../player';
import { blenderBox, boxHit, extraOf, markerOf, modelOf } from '../../nd/kit';
import { heldVessel } from '../../nd/vessel';
import type { NdWater } from '../nd-water/system';
import { buildBloomGroup, buildSproutGroup, CROP_LOOK, drawCrop, type CropDrawn } from './crops';

const T = (zh: string, en: string): Text => ({ zh, en });
const CROP_NAME = Object.fromEntries(CROP_IDS.map((id) => [id, CROP_INFO[id].zh])) as Record<CropId, string>;
/** Pre-allocated zero-GC action labels (Gate P4 compliant: <= 8 chars, no brackets/colons/middle-dots) */
const WORD_WATER = T('浇水', 'Water it');
const WORD_PICK_FRUIT = T('摘果实', 'Pick fruit');
const WORD_RIPE_FIRST = T('先摘熟果', 'Pick ripe');
const WHY_RIPE_LEFT = T('还有熟果', 'Ripe left');
const WORD_PICKUP_POT = T('拿起 <b>花盆</b>', 'Pick it up');
const WORD_PICKUP_PLANTER = T('拿起 <b>种植箱</b>', 'Pick it up');
const PICK_CROP_WORD = Object.fromEntries(CROP_IDS.map((id) => [id, T(`摘${CROP_INFO[id].zh}`, 'Pick it')])) as Record<CropId, Text>;
const RESOW_CROP_WORD = Object.fromEntries(CROP_IDS.map((id) => [id, T(`改种 <b>${CROP_INFO[id].zh}</b>`, 'Sow these instead')])) as Record<CropId, Text>;

/** how much of the day's sun a plant under a roof or inside an enclosed vehicle cabin has (M3 §6.6: 0.60 windowsill daylight) */
export const UNDER_ROOF = 0.6;
/** Frames whose truck bed ('bed' / 'cargo') is genuinely open to full sky */
const OPEN_BED_FRAMES = new Set(['pickup', 'buffalo']);

/** Pure stow-based sunlight factor for a plant riding on a vehicle (1.0 roof / open pickup & buffalo bed, 0.60 enclosed cabs/trailers). */
export function vehicleGardenLightFactor(frameId: string, stow: string | undefined, ridingY?: number, bodyTop?: number): number {
  if (stow === 'roof') return 1;
  if ((stow === 'bed' || stow === 'cargo') && OPEN_BED_FRAMES.has(frameId)) return 1;
  if (!stow && typeof ridingY === 'number' && typeof bodyTop === 'number' && Number.isFinite(bodyTop) && ridingY >= bodyTop - 0.15) return 1;
  return UNDER_ROOF;
}
/** how often a pot's sun is looked at again (s) */
const SUN_EVERY = 2;
/** other seeds over a plant: the left button held this long sows them in its place (s) */
const RESOW_HOLD_S = 0.9;
/** pre-allocated floating golden pollen mote pool size */
const MOTE_COUNT = 24;

const BOX_POT = blenderBox(0, 0, 0.13, 0.32, 0.32, 0.27);
const BED_DX = 0.25;
const BOX_BED = [-1, 0, 1].map((k) => blenderBox(k * BED_DX, 0, 0.1, 0.26, 0.26, 0.22));
const IDENTITY_M4 = new THREE.Matrix4();

/** elastic overshoot curve (t in 0..1 -> 0 -> ~1.16 -> 1) */
function elasticPop(t: number): number {
  if (t >= 1) return 1;
  if (t <= 0) return 0.05;
  const s = 1 - t;
  return 1 - Math.exp(-6.5 * t) * Math.cos(t * Math.PI * 2.5) * s;
}

/** soft radial warm-golden pollen orb texture (32x32, created once lazily in browser) */
function makePollenTexture(): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d');
  if (!g) return null;
  const grad = g.createRadialGradient(16, 16, 1, 16, 16, 15);
  grad.addColorStop(0, 'rgba(255, 250, 210, 1)');
  grad.addColorStop(0.42, 'rgba(255, 224, 108, 0.78)');
  grad.addColorStop(0.78, 'rgba(255, 198, 72, 0.22)');
  grad.addColorStop(1, 'rgba(255, 188, 56, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 32, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

/** water the hands can pour (ANY pure-water vessel: bucket, water can, bottle, mug, coffee pot, radiator bottle, or water-filled jerrycan) */
function waterIn(h: NonNullable<Held>): { litres: number; holds: number; flow: number; take(l: number): void } | null {
  if (h.kind === 'item' && h.item.item === 'ing_milk') return null;
  const v = heldVessel(h);
  if (!v || !isCleanWaterVessel(v)) return null;
  return {
    litres: v.litres,
    holds: v.holds,
    flow: v.flow,
    take: (l) => void (v.litres = Math.max(0, v.litres - l)),
  };
}

/** Human-readable name of a held water vessel for TransferView ("油桶 · 水", "矿泉水", "水桶", etc.) */
function vesselLabel(h: NonNullable<Held>): string {
  if (h.kind === 'tool') {
    if (h.tool.kind === 'jerrycan') return '油桶 · 水';
    if (h.tool.kind === 'bottle') return '水壶 · 水';
    return '容器';
  }
  if (h.kind === 'item') return `${itemDef(h.item.item).name.zh} · 水`;
  return '水容器';
}

class PotThing implements GarageDevice {
  readonly id: string;
  private readonly grabHeld: NonNullable<Held>;
  constructor(
    readonly sys: NdGarden,
    readonly p: Pot,
  ) {
    this.id = p.beds > 1 ? `nd-garden:${p.l.uid}:b${p.bed}` : `nd-garden:${p.l.uid}`;
    this.grabHeld = { kind: 'item', item: p.item };
  }
  get loose(): Loose {
    return this.p.l;
  }
  get x(): number {
    return this.p.l.x;
  }
  get y(): number {
    return this.p.l.y + 0.15;
  }
  get z(): number {
    return this.p.l.z;
  }
  readonly radius = 0.25;
  get word(): Text {
    return this.sys.word(this.p);
  }
  get why(): Text | null {
    return this.sys.potWhy(this.p);
  }
  get card(): ItemCard {
    return itemCardKept(this.p.item, itemNow(), this.sys.time);
  }
  get holdS(): number | undefined {
    if (this.sys.resowHeld(this.p)) return RESOW_HOLD_S;
    const w = this.sys.waterHeld();
    if (!w || w.litres < 0.01) return undefined;
    const room = this.sys.room(this.p);
    if (room < 0.01) return undefined;
    if (this.sys.time - this.p.pourAt > 0.25 || !this.p.pourHoldS) this.p.pourHoldS = Math.max(0.25, Math.min(room, w.litres) / w.flow);
    return this.p.pourHoldS;
  }
  holding(k: number): void {
    if (this.sys.resowHeld(this.p)) return;
    this.sys.pouring(this.p, k, this.holdS ?? 0);
  }
  readonly alt = null;
  grabbable(): NonNullable<Held> | null {
    // Suppress accidental pot/planter pickup while ANY bed on this Loose pot/planter has ripe fruit
    if (this.sys.looseHasRipe(this.p.l)) return null;
    return this.grabHeld;
  }
  use(): void {
    if (this.sys.resowHeld(this.p)) this.sys.resow(this.p);
    else if (this.sys.waterHeld()) this.sys.pouring(this.p, 1, 0);
    else if (this.sys.bedHasRipe(this.p)) this.sys.pickNearestFruit(this.p);
    else if (this.sys.looseHasRipe(this.p.l)) this.sys.flashRipeLock();
    else this.sys.pickUp(this.p);
  }
  take(held: NonNullable<Held>): { ok: boolean; word: Text; keep?: boolean } | null {
    return this.sys.take(this.p, held);
  }
  useWith(held: NonNullable<Held>): void {
    this.sys.useWith(this.p, held);
  }
  hit(ray: THREE.Ray, reach: number): number | null {
    const d = boxHit(this.p.l.obj, ray, this.p.beds > 1 ? BOX_BED[this.p.bed] : BOX_POT, reach);
    return d === null ? null : d + 0.06;
  }
}

class FruitThing implements GarageDevice {
  readonly id: string;
  private readonly sph = new THREE.Sphere();
  private readonly hp = new THREE.Vector3();
  constructor(
    readonly sys: NdGarden,
    readonly p: Pot,
    readonly i: number,
  ) {
    this.id = p.beds > 1 ? `nd-garden:${p.l.uid}:b${p.bed}:f${i}` : `nd-garden:${p.l.uid}:f${i}`;
  }
  get loose(): Loose {
    return this.p.l;
  }
  /** Aiming at a single fruit outlines ONLY that exact fruit mesh instead of the whole pot/planter */
  get outline(): THREE.Object3D | undefined {
    return this.p.fruitObjs[this.i] ?? undefined;
  }
  /** Never allow accidental pot pickup while aiming at a ripe fruit */
  grabbable(): NonNullable<Held> | null {
    return null;
  }
  get radius(): number {
    const obj = this.p.fruitObjs[this.i];
    const sc = obj ? Math.max(obj.scale.x, obj.scale.y, obj.scale.z) : (this.p.drawn?.fruitScale ?? 0.5);
    const baseR = this.p.fruitRad[this.i] || 0.095;
    return Math.max(0.1, baseR * sc * 1.25);
  }
  /** Animated world-space bounding-box center (captures fruit height, rotation, pot offset, AND wind/RV sway; zero-alloc) */
  worldCenter(out: THREE.Vector3): THREE.Vector3 {
    const obj = this.p.fruitObjs[this.i];
    if (obj) {
      obj.updateWorldMatrix(true, false);
      out.set(this.p.fruitCx[this.i] ?? 0, this.p.fruitCy[this.i] ?? 0, this.p.fruitCz[this.i] ?? 0);
      out.applyMatrix4(obj.matrixWorld);
    } else {
      const fp = this.p.drawn?.fruits[this.i];
      if (fp) out.copy(fp);
      else out.set(0, 0, 0);
      out.add(this.p.soil);
      this.p.l.obj.updateWorldMatrix(true, false);
      out.applyMatrix4(this.p.l.obj.matrixWorld);
    }
    const o = this.sys.origin();
    return out.set(out.x + o.x, out.y + o.y, out.z + o.z);
  }
  /** where its bounding center hangs (world) */
  private at(): THREE.Vector3 {
    return this.worldCenter(this.hp);
  }
  get x(): number {
    return this.at().x;
  }
  get y(): number {
    return this.at().y;
  }
  get z(): number {
    return this.at().z;
  }
  get word(): Text {
    const crop = potOf(this.p.item, this.p.bed).crop;
    return crop ? PICK_CROP_WORD[crop] : WORD_PICK_FRUIT;
  }
  get card(): ItemCard | undefined {
    const crop = potOf(this.p.item, this.p.bed).crop;
    if (!crop) return undefined;
    return itemCardKept(newItemOf(ND_FRUIT[crop]), itemNow(), this.sys.time);
  }
  readonly alt = null;
  use(): void {
    this.sys.pickFruit(this.p, this.i);
  }
  hit(ray: THREE.Ray, reach: number): number | null {
    const obj = this.p.fruitObjs[this.i];
    if (obj) {
      obj.updateWorldMatrix(true, false);
      this.sph.center.set(this.p.fruitCx[this.i] ?? 0, this.p.fruitCy[this.i] ?? 0, this.p.fruitCz[this.i] ?? 0);
      this.sph.center.applyMatrix4(obj.matrixWorld);
      const sc = Math.max(obj.scale.x, obj.scale.y, obj.scale.z);
      const scaledRadius = (this.p.fruitRad[this.i] || 0.08) * sc;
      this.sph.radius = Math.max(0.1, scaledRadius * 1.25);
    } else {
      const w = this.at();
      const o = this.sys.origin();
      this.sph.center.set(w.x - o.x, w.y - o.y, w.z - o.z);
      const sc = this.p.drawn?.fruitScale ?? 0.5;
      this.sph.radius = Math.max(0.1, 0.095 * sc * 1.25);
    }
    const p = ray.intersectSphere(this.sph, this.hp);
    if (!p) return null;
    const d = p.distanceTo(ray.origin);
    return d <= reach ? d : null;
  }
}

/** lightweight pre-allocated water splash droplet */
interface SplashDrop {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
}

/** one plant's place lying about or riding in a vehicle: a pot, or one of a planter box's three beds */
class Pot {
  readonly thing: PotThing;
  fruits: FruitThing[] = [];
  drawn: CropDrawn | null = null;
  drawnCrop: CropId | '' = '';
  drawnUid = '';
  fruitOwner = '';
  /** root pivot positioned at soil center so wind sway, wilt droop & recoil wobble rotate cleanly from base */
  pivot: THREE.Group | null = null;
  sprout: THREE.Group | null = null;
  plant: THREE.InstancedMesh | null = null;
  bloom: THREE.Group | null = null;
  cane: THREE.Mesh | null = null;
  fruitObjs: (THREE.Object3D | null)[] = [];
  fruitPop: number[] = [];
  /** cached local bounding-box center & bounding radius per fruit mesh (zero per-frame alloc) */
  fruitCx: number[] = [];
  fruitCy: number[] = [];
  fruitCz: number[] = [];
  fruitRad: number[] = [];
  wetMat: THREE.MeshBasicMaterial | null = null;
  wet: THREE.Mesh | null = null;
  readonly soil = new THREE.Vector3(0, 0.236, 0);
  pourK = 0;
  pourAt = -1;
  pourHoldS = 0;
  sun = 1;
  sunAt = -9;
  dressedFor: THREE.Object3D | null = null;
  /** living animation scalars (zero allocations per frame) */
  readonly phase: number;
  popT = 1;
  recoil = 0;
  wilt = 0;
  lastStage = -1;
  lastSplashAt = -9;

  constructor(
    sys: NdGarden,
    readonly l: Loose,
    readonly bed = 0,
    readonly beds = 1,
  ) {
    if (beds > 1) this.soil.set((bed - 1) * BED_DX, 0.175, 0);
    let h = bed * 137;
    for (let i = 0; i < l.uid.length; i++) h = (h * 31 + l.uid.charCodeAt(i)) | 0;
    this.phase = ((h >>> 0) % 628) * 0.01;
    this.thing = new PotThing(sys, this);
  }
  get item(): ItemInstance {
    return this.l.item!;
  }
}

export class NdGarden implements System<GameContext>, InteractSource {
  readonly id = 'nd-garden';
  readonly budget = { cpuMs: 0.3 };
  private ctx: GameContext | null = null;
  time = 0;
  private readonly pots = new Map<Loose, Pot[]>();
  private all: Pot[] = [];
  private rev = -1;
  private readonly mats = new CarMaterials();
  private readonly fruitModels = new Map<string, Model | null>();
  private caneMat: THREE.Material | null = null;
  /** shared lush golden drooping rice panicle geometries & materials */
  private riceGrainGeo: THREE.BufferGeometry | null = null;
  private riceStemGeo: THREE.BufferGeometry | null = null;
  private riceGoldMat: THREE.ShaderMaterial | null = null;
  private riceAmberMat: THREE.ShaderMaterial | null = null;
  /** pooled water-droplet splash particles (zero per-frame allocations) */
  private dropGeo: THREE.BufferGeometry | null = null;
  private dropMat: THREE.Material | null = null;
  private readonly dropPool: THREE.Mesh[] = [];
  private readonly drops: SplashDrop[] = [];
  /** pre-allocated scratch vectors & box (zero per-frame allocations) */
  private readonly tmpV = new THREE.Vector3();
  private readonly tmpV2 = new THREE.Vector3();
  private readonly tmpBox = new THREE.Box3();
  private readonly tmpCenter = new THREE.Vector3();
  private readonly tmpSize = new THREE.Vector3();
  /** pre-allocated pool of 24 soft warm-golden floating pollen motes above nearby ripe pots */
  private readonly ripePots: Pot[] = [];
  private readonly motePos = new Float32Array(MOTE_COUNT * 3);
  private readonly moteCol = new Float32Array(MOTE_COUNT * 3);
  private readonly moteWx = new Float32Array(MOTE_COUNT);
  private readonly moteWy = new Float32Array(MOTE_COUNT);
  private readonly moteWz = new Float32Array(MOTE_COUNT);
  private readonly moteVy = new Float32Array(MOTE_COUNT);
  private readonly moteAge = new Float32Array(MOTE_COUNT);
  private readonly moteMaxAge = new Float32Array(MOTE_COUNT);
  private readonly motePhase = new Float32Array(MOTE_COUNT);
  private readonly moteActive = new Uint8Array(MOTE_COUNT);
  private moteGeo: THREE.BufferGeometry | null = null;
  private moteMat: THREE.PointsMaterial | null = null;
  private moteTex: THREE.Texture | null = null;
  private motePoints: THREE.Points | null = null;
  private motePosAttr: THREE.BufferAttribute | null = null;
  private moteColAttr: THREE.BufferAttribute | null = null;
  private moteSpawnT = 0;
  private moteCursor = 0;
  private activePourPot: Pot | null = null;
  private activePourAt = -9;
  private activePourMoved = 0;
  private readonly xferView: TransferView = { from: { name: '', amount: '', fill: 0 }, to: { name: '', amount: '', fill: 0 }, tone: 'water' };

  /** HandsUse hook: when aiming at a pot/planter holding ANY water vessel, both LMB and E water cleanly (never accidentally drinking!), and live TransferView is displayed */
  readonly hands: HandsUse = {
    id: 'nd-garden',
    claims: (h) => this.aimedPot(h) !== null,
    takesF: (h) => this.aimedPot(h) !== null,
    step: (h, dt, e) => {
      const p = this.aimedPot(h);
      if (e && p && dt > 0) {
        const w = waterIn(h);
        if (w && w.litres >= 0.01 && this.room(p) >= 0.01) {
          this.pourAmount(p, w, w.flow * dt);
        }
      }
    },
    words: (h) => {
      const p = this.aimedPot(h);
      const w = p ? waterIn(h) : null;
      if (!p || !w || w.litres < 0.01 || this.room(p) < 0.01) return [];
      return [{ keys: ['E'], hold: true, text: '浇水' }];
    },
    transfer: (h) => this.activeTransfer(h),
    gone: () => this.finishPourNote(),
  };

  private readonly timeSkip = (seconds: number, daylightFrac: number, ambientC: number): void => {
    this.advanceSleep(seconds, daylightFrac, ambientC);
  };

  init(ctx: GameContext): void {
    this.ctx = ctx;
    ctx.player.hands?.push(this.hands);
    if (ctx.onTimeSkip && !ctx.onTimeSkip.includes(this.timeSkip)) ctx.onTimeSkip.push(this.timeSkip);
  }

  private aimedPot(h: NonNullable<Held>): Pot | null {
    const t = this.ctx?.player.target;
    if (!t || t.kind !== 'device' || !(t.device instanceof PotThing)) return null;
    if (!waterIn(h)) return null;
    return t.device.p;
  }

  private activeTransfer(h: NonNullable<Held>): TransferView | null {
    const p = this.activePourPot;
    if (!p || this.time - this.activePourAt > 0.16) return null;
    const w = waterIn(h);
    if (!w) return null;
    const maxSoil = POT.holds * p.beds;
    const curSoil = Math.max(0, maxSoil - this.room(p));
    const pct = Math.round((curSoil / Math.max(1e-6, maxSoil)) * 100);
    const xv = this.xferView;
    xv.from.name = vesselLabel(h);
    xv.from.amount = `${w.litres.toFixed(w.holds >= 5 ? 1 : 2)} / ${w.holds} L`;
    xv.from.fill = w.litres / Math.max(1e-6, w.holds);
    xv.to.name = p.beds > 1 ? '木花箱 · 土壤湿度' : '花盆 · 土壤湿度';
    xv.to.amount = `${pct}% · ${curSoil.toFixed(2)} / ${maxSoil.toFixed(0)} L`;
    xv.to.fill = curSoil / Math.max(1e-6, maxSoil);
    xv.tone = 'water';
    return xv;
  }

  private finishPourNote(): void {
    const p = this.activePourPot;
    const moved = this.activePourMoved;
    this.activePourPot = null;
    this.activePourMoved = 0;
    if (!p || moved < 0.02) return;
    const soaked = this.room(p) < 0.01;
    this.ctx?.ui.items.showDone(`浇水 <b>${moved.toFixed(2)} L</b>${soaked ? ' · 土湿透了' : ''}`);
  }

  origin(): { x: number; y: number; z: number } {
    return this.ctx?.core.origin ?? { x: 0, y: 0, z: 0 };
  }

  private refresh(ctx: GameContext): void {
    const loose = ctx.loose;
    if (loose.rev === this.rev) return;
    this.rev = loose.rev;
    const seen = new Set<Loose>();
    for (const l of loose.list) {
      const n = l.item ? bedsOf(l.item.item) : 0;
      if (!n) continue;
      seen.add(l);
      l.device = true;
      if (!this.pots.has(l)) {
        const beds: Pot[] = [];
        for (let i = 0; i < n; i++) beds.push(new Pot(this, l, i, n));
        this.pots.set(l, beds);
        loose.keepApart(l.uid, true);
      }
    }
    for (const [l, beds] of [...this.pots]) {
      if (seen.has(l)) continue;
      for (const p of beds) this.clearPlant(p, true);
      loose.keepApart(l.uid, false);
      this.pots.delete(l);
    }
    this.all = [];
    for (const beds of this.pots.values()) for (const p of beds) this.all.push(p);
  }

  private mates(p: Pot): readonly Pot[] {
    return this.pots.get(p.l) ?? [p];
  }

  /** Zero-alloc check: does this single bed currently have any ripe fruit left to harvest? */
  bedHasRipe(p: Pot): boolean {
    const s = potOf(p.item, p.bed);
    if (!s.crop || !s.left) return false;
    const mask = (1 << CROP_INFO[s.crop].bears) - 1;
    return (s.left & mask) !== 0;
  }

  /** Zero-alloc check: does ANY bed belonging to this Loose pot / 3-bed planter have ripe fruit? */
  looseHasRipe(l: Loose): boolean {
    const beds = this.pots.get(l);
    if (!beds) return false;
    for (let i = 0; i < beds.length; i++) {
      if (this.bedHasRipe(beds[i])) return true;
    }
    return false;
  }

  room(p: Pot): number {
    let r = 0;
    const ms = this.mates(p);
    for (let i = 0; i < ms.length; i++) r += POT.holds - (potOf(ms[i].item, ms[i].bed).water ?? 0);
    return r;
  }

  // ------------------------------------------------------------------ what LMB / E does

  resowHeld(p: Pot): CropId | null {
    const h = this.ctx?.player.held;
    const crop = h?.kind === 'item' ? cropOfSeeds(h.item.item) : null;
    const now = potOf(p.item, p.bed).crop;
    return crop && now && crop !== now ? crop : null;
  }

  resow(p: Pot): void {
    const ctx = this.ctx!;
    const crop = this.resowHeld(p);
    if (!crop || !sow(p.item, crop, true, p.bed)) return;
    ctx.player.held = null;
    p.popT = 0;
    p.recoil = 0.6;
    ctx.sound('wrapper', 0.5);
    ctx.loose.touch(p.l);
    ctx.player.flashWhy(potOf(p.item, p.bed).water ? `改种了${CROP_NAME[crop]}` : `改种了${CROP_NAME[crop]} · 要浇水`);
  }

  word(p: Pot): Text {
    const over = this.resowHeld(p);
    if (over) return RESOW_CROP_WORD[over];
    const wh = this.waterHeld();
    if (wh && wh.litres >= 0.01 && this.room(p) >= 0.01) return WORD_WATER;
    if (this.bedHasRipe(p)) {
      const crop = potOf(p.item, p.bed).crop;
      return crop ? PICK_CROP_WORD[crop] : WORD_PICK_FRUIT;
    }
    if (this.looseHasRipe(p.l)) return WORD_RIPE_FIRST;
    return p.beds > 1 ? WORD_PICKUP_PLANTER : WORD_PICKUP_POT;
  }

  potWhy(p: Pot): Text | null {
    if (this.resowHeld(p)) return null;
    const wh = this.waterHeld();
    if (wh && wh.litres >= 0.01 && this.room(p) >= 0.01) return null;
    if (this.bedHasRipe(p)) return null;
    if (this.looseHasRipe(p.l)) return WHY_RIPE_LEFT;
    return null;
  }

  flashRipeLock(): void {
    this.ctx?.player.flashWhy('先摘熟果');
  }

  take(p: Pot, held: NonNullable<Held>): { ok: boolean; word: Text; keep?: boolean } | null {
    const s = potOf(p.item, p.bed);
    if (held.kind === 'item') {
      const crop = cropOfSeeds(held.item.item);
      if (crop) {
        if (s.crop === crop) return { ok: false, word: T(`已经种着${CROP_NAME[crop]}了`, 'It grows here already') };
        if (s.crop) return null;
        return { ok: true, word: T(`种下 <b>${CROP_NAME[crop]}</b>`, 'Sow the seeds') };
      }
    }
    if (held.kind === 'tool') {
      const toolWhy = nonWaterToolWhy(held.tool);
      if (toolWhy) return { ok: false, word: T(toolWhy, 'Only pure water can water plants') };
    }
    if (held.kind === 'item' && isCoolantContaminated(held.item)) {
      return { ok: false, word: T('含冷却液不可饮用', 'Only pure water can water plants') };
    }
    const hv = heldVessel(held);
    if (hv && hv.liquid !== null && hv.liquid !== 'water') {
      return { ok: false, word: T('里面装的不是清水，不能浇花', 'Only pure water can water plants') };
    }
    const wtr = waterIn(held);
    if (wtr) {
      if (wtr.litres < 0.01) return { ok: false, word: T('没水了', 'Water · it is empty') };
      if (this.room(p) < 0.01) return { ok: false, word: T('土湿透了', 'The soil is soaked') };
    }
    return null;
  }

  useWith(p: Pot, held: NonNullable<Held>): void {
    const ctx = this.ctx!;
    if (held.kind === 'item') {
      const crop = cropOfSeeds(held.item.item);
      if (crop && sow(p.item, crop, false, p.bed)) {
        p.popT = 0;
        p.recoil = 0.5;
        ctx.sound('wrapper', 0.5);
        ctx.loose.touch(p.l);
        ctx.player.flashWhy(potOf(p.item, p.bed).water ? `种下了${CROP_NAME[crop]}` : '种下了 · 要浇水');
        return;
      }
    }
  }

  waterHeld(): { litres: number; holds: number; flow: number; take(l: number): void } | null {
    const h = this.ctx?.player.held;
    return h ? waterIn(h) : null;
  }

  /** spawn lightweight pooled water-droplet splash particles in the pot's extra group (zero per-frame mesh allocations) */
  private spawnSplash(p: Pot): void {
    if (this.time - p.lastSplashAt < 0.14) return;
    p.lastSplashAt = this.time;
    this.dropGeo ??= new THREE.SphereGeometry(0.008, 5, 4);
    this.dropMat ??= surfaceMaterial({ color: 0x6fd0ff, spec: 0.4, cabinLift: true });
    const g = extraOf(p.l);
    for (let i = 0; i < 4; i++) {
      const a = this.time * 9 + i * 1.57;
      const m = this.dropPool.pop() ?? new THREE.Mesh(this.dropGeo, this.dropMat);
      m.position.set(p.soil.x + Math.cos(a) * 0.02, p.soil.y + 0.03, p.soil.z + Math.sin(a) * 0.02);
      m.scale.setScalar(1);
      g.add(m);
      this.drops.push({ mesh: m, vx: Math.cos(a) * 0.22, vy: 0.52 + (i % 2) * 0.18, vz: Math.sin(a) * 0.22, life: 0.32 });
    }
  }

  private pourAmount(p: Pot, w: { litres: number; flow: number; take(l: number): void }, want: number): void {
    const ctx = this.ctx!;
    if (want <= 0) return;
    let left = Math.min(want, w.litres);
    let took = 0;
    const mates = this.mates(p);
    const dry = mates.filter((m) => POT.holds - (potOf(m.item, m.bed).water ?? 0) > 1e-6);
    for (let i = 0; i < dry.length; i++) {
      const wasDry = (potOf(dry[i].item, dry[i].bed).water ?? 0) <= 0.01;
      const t = water(p.item, left / (dry.length - i), dry[i].bed);
      took += t;
      left -= t;
      if (t > 0 && wasDry) {
        dry[i].popT = 0.2;
        dry[i].recoil = 0.7;
      }
    }
    w.take(took);
    if (took > 0) {
      if (this.activePourPot !== p) {
        this.finishPourNote();
        this.activePourPot = p;
        this.activePourMoved = 0;
      }
      this.activePourAt = this.time;
      this.activePourMoved += took;
      ctx.loose.touch(p.l);
      this.spawnSplash(p);
      this.tmpV.copy(p.soil).applyMatrix4(p.l.obj.matrixWorld);
      const o = this.origin();
      const nw = ctx.systems.get<NdWater>('nd-water');
      if (nw) nw.pourOut(this.tmpV.x + o.x, this.tmpV.y + o.y, this.tmpV.z + o.z, 'water');
      else ctx.sound('pour_water');
    }
  }

  pouring(p: Pot, k: number, holdS: number): void {
    const w = this.waterHeld();
    if (!w) return;
    if (k < p.pourK || this.time - p.pourAt > 0.25) p.pourK = 0;
    const dk = Math.max(0, k - p.pourK);
    p.pourK = k;
    p.pourAt = this.time;
    const want = holdS > 0 ? dk * holdS * w.flow : 0;
    this.pourAmount(p, w, want);
  }

  pickUp(p: Pot): void {
    const ctx = this.ctx!;
    if (this.looseHasRipe(p.l)) {
      ctx.player.flashWhy('先摘熟果');
      return;
    }
    if (!ctx.player.takeLoose(p.l)) ctx.player.flashWhy('手满了');
  }

  /** Quick-harvest routing from PotThing: picks the ripe fruit on bed `p` closest to the player's aim ray (zero-alloc). */
  pickNearestFruit(p: Pot): void {
    const s = potOf(p.item, p.bed);
    if (!s.crop || !s.left) return;
    const n = CROP_INFO[s.crop].bears;
    const pl = this.ctx?.player;
    const ex = pl?.eye.x ?? 0;
    const ey = pl?.eye.y ?? 0;
    const ez = pl?.eye.z ?? 0;
    const dx = pl?.dir.x ?? 0;
    const dy = pl?.dir.y ?? 0;
    const dz = pl?.dir.z ?? 1;
    let best = -1;
    let bestScore = Infinity;
    for (let i = 0; i < n; i++) {
      if ((s.left & (1 << i)) === 0) continue;
      if (!pl || !p.fruits[i]) {
        best = i;
        break;
      }
      const c = p.fruits[i].worldCenter(this.tmpV);
      const rx = c.x - ex;
      const ry = c.y - ey;
      const rz = c.z - ez;
      const along = Math.max(0, rx * dx + ry * dy + rz * dz);
      const px = rx - dx * along;
      const py = ry - dy * along;
      const pz = rz - dz * along;
      // Rank primarily by perpendicular distance to aim ray, breaking ties by distance from eye
      const score = px * px + py * py + pz * pz + along * 0.01;
      if (score < bestScore) {
        bestScore = score;
        best = i;
      }
    }
    if (best >= 0) this.pickFruit(p, best);
  }

  pickFruit(p: Pot, i: number): void {
    const ctx = this.ctx!;
    // Capture animated world fruit center before pick() potentially uproots/clears the bed
    let dropX = p.l.x;
    let dropY = p.l.y + 0.3;
    let dropZ = p.l.z;
    if (p.fruits[i]) {
      const c = p.fruits[i].worldCenter(this.tmpV);
      dropX = c.x;
      dropY = c.y;
      dropZ = c.z;
    }
    const kind = pick(p.item, i, p.bed);
    if (!kind) return;
    p.recoil = 1.0;
    const fruit = newItem(kind);
    const h = { kind: 'item' as const, item: fruit };
    ctx.sound('pickup', 0.4);
    ctx.loose.touch(p.l);
    if (ctx.player.receive(h) > 0) {
      const l = ctx.loose.addItem(fruit, dropX, dropY, dropZ, 0);
      ctx.loose.drop(l);
      ctx.player.flashWhy('手满了');
    } else {
      const at = ctx.player.slots.indexOf(h);
      if (at >= 0) ctx.player.sel = at;
    }
    if (!fruitsLeft(p.item, p.bed).length) ctx.player.flashWhy('摘完了 · 可重新播种');
  }

  // ------------------------------------------------------------------ DevTab & harness helpers

  /** Water every pot/planter in the world to full (returns bed count) */
  waterAll(): number {
    const ctx = this.ctx;
    if (!ctx) return 0;
    this.refresh(ctx);
    let n = 0;
    const touched = new Set<Loose>();
    for (const p of this.all) {
      if (water(p.item, POT.holds, p.bed) > 0) {
        p.popT = 0.25;
        p.recoil = 0.6;
        this.spawnSplash(p);
        touched.add(p.l);
        n++;
      }
    }
    for (const l of touched) ctx.loose.touch(l);
    return n;
  }

  /** Advance every planted crop by a fraction of its total growth (e.g., 0.25 for +1 visual stage) */
  advanceAll(fraction: number): number {
    const ctx = this.ctx;
    if (!ctx) return 0;
    this.refresh(ctx);
    let n = 0;
    const touched = new Set<Loose>();
    for (const p of this.all) {
      const s = potOf(p.item, p.bed);
      if (!s.crop || stageOf(p.item, p.bed) >= 4) continue;
      water(p.item, POT.holds, p.bed);
      const stepS = Math.max(1, Math.ceil(growSOf(s.crop) * fraction));
      for (let t = 0; t < stepS && growing(p.item, p.bed); t += 30) {
        water(p.item, POT.holds, p.bed);
        potStep(p.item, Math.min(30, stepS - t), 1, p.bed);
      }
      p.popT = 0;
      p.recoil = 0.65;
      touched.add(p.l);
      n++;
    }
    for (const l of touched) ctx.loose.touch(l);
    return n;
  }

  // ------------------------------------------------------------------ the frame

  step(dt: number, ctx: GameContext): void {
    this.time += dt;
    this.refresh(ctx);
    const scale = ctx.gardenScale?.() ?? 1;
    for (let i = 0; i < this.all.length; i++) {
      const p = this.all[i];
      if (!growing(p.item, p.bed)) continue;
      const wasStage = stageOf(p.item, p.bed);
      if (potStep(p.item, dt * scale, this.sunOn(p, ctx), p.bed)) {
        p.popT = 0;
        p.recoil = 0.7;
        ctx.loose.touch(p.l);
        if (this.near2(p) < 64) {
          ctx.sound('clean_ding', 0.4);
          ctx.ui.say(`${CROP_NAME[potOf(p.item, p.bed).crop!]}熟了`, 2.4);
        }
      } else if (stageOf(p.item, p.bed) !== wasStage) {
        p.popT = 0;
        ctx.loose.touch(p.l);
      }
    }
  }

  /** Advance all planted pots and planters across a sleep / world-clock skip (zero allocation). */
  advanceSleep(seconds: number, daylightFrac: number, ambientC: number): void {
    void ambientC;
    const ctx = this.ctx;
    if (!ctx || !Number.isFinite(seconds) || seconds <= 0) return;
    this.refresh(ctx);
    const day = Number.isFinite(daylightFrac) ? Math.max(0, Math.min(1, daylightFrac)) : 0;
    const scale = ctx.gardenScale?.() ?? 1;
    const effDt = seconds * scale;
    const all = this.all;
    for (let i = 0; i < all.length; i++) {
      const p = all[i];
      p.sunAt = -9;
      if (day <= 0 || !growing(p.item, p.bed)) continue;
      const light = day * this.shelterLightFactor(p, ctx);
      p.sun = light;
      if (light <= 0) continue;
      const before = potOf(p.item, p.bed);
      const wasGrown = before.grown ?? 0;
      const wasWater = before.water ?? 0;
      const wasStage = stageOf(p.item, p.bed);
      const ripened = potStep(p.item, effDt, light, p.bed);
      const after = potOf(p.item, p.bed);
      const nowStage = stageOf(p.item, p.bed);
      if (ripened || nowStage !== wasStage) {
        p.popT = 0;
        if (ripened) p.recoil = 0.7;
      }
      if (ripened || nowStage !== wasStage || (after.grown ?? 0) !== wasGrown || (after.water ?? 0) !== wasWater) {
        ctx.loose.touch(p.l);
      }
    }
  }

  private shelterLightFactor(p: Pot, ctx: GameContext): number {
    // M3 §6.6: stow-based lighting — roof & open pickup/buffalo bed get 1.0; enclosed cabs/living areas (incl. turtle/rv/snail/van/trailer/rhino) & indoor roofs get 0.60
    if (p.l.riding) {
      const stow = p.l.stow;
      if (stow === 'roof') return 1;
      const vs = ctx.vehicles;
      let frameId = '';
      let bodyTop: number | undefined;
      for (let i = 0; i < vs.length; i++) {
        const carrier = vs[i];
        if ((carrier as unknown) === p.l.riding.on) {
          frameId = carrier.view.frame.id;
          bodyTop = carrier.view.frame.body?.top;
          break;
        }
      }
      return vehicleGardenLightFactor(frameId, stow, p.l.riding.pos.y, bodyTop);
    }
    const roofed = !!ctx.world && !!ctx.world.sites.coverAt(p.l.x, p.l.y + 1.2, p.l.z);
    return roofed ? UNDER_ROOF : 1;
  }

  private sunOn(p: Pot, ctx: GameContext): number {
    if (this.time - p.sunAt < SUN_EVERY) return p.sun;
    p.sunAt = this.time;
    const day = smoothstep(0.12, 0.6, (ctx.env.sky as unknown as { daylight?: number }).daylight ?? 1);
    p.sun = day * this.shelterLightFactor(p, ctx);
    return p.sun;
  }

  private near2(p: Pot): number {
    const w = this.ctx!.player.walker;
    return (p.l.x - w.x) ** 2 + (p.l.z - w.z) ** 2;
  }

  /** Build one lush drooping golden rice grain panicle cluster (3 arching ears, shared geometries & materials). */
  private buildRicePanicle(): THREE.Group {
    if (!this.riceGrainGeo) {
      const g = new THREE.SphereGeometry(0.0115, 7, 5);
      g.scale(0.68, 1.55, 0.68);
      this.riceGrainGeo = g;
    }
    if (!this.riceStemGeo) {
      this.riceStemGeo = new THREE.CylinderGeometry(0.0018, 0.003, 0.115, 5).translate(0, -0.0575, 0);
    }
    this.riceGoldMat ??= surfaceMaterial({
      color: 0xf2c63d,
      emissive: 0xffe066,
      emissiveIntensity: 0.13,
      rim: 0.6,
      spec: 0.22,
      cabinLift: true,
    });
    this.riceAmberMat ??= surfaceMaterial({
      color: 0xd99e22,
      emissive: 0xffcf4d,
      emissiveIntensity: 0.1,
      rim: 0.52,
      spec: 0.18,
      cabinLift: true,
    });

    const cluster = new THREE.Group();
    cluster.name = 'nd-garden:rice-panicle';
    const fanYaws = [-0.36, 0, 0.36];
    const fanPitches = [0.68, 0.56, 0.72];
    for (let e = 0; e < 3; e++) {
      const ear = new THREE.Group();
      ear.rotation.set(fanPitches[e], fanYaws[e], (e - 1) * 0.16);
      const rachis = new THREE.Mesh(this.riceStemGeo, this.riceAmberMat);
      ear.add(rachis);
      for (let k = 0; k < 7; k++) {
        const t = k / 6;
        const side = k % 2 === 0 ? 1 : -1;
        const grain = new THREE.Mesh(this.riceGrainGeo, (k + e) % 2 === 0 ? this.riceGoldMat : this.riceAmberMat);
        // Arch gracefully downward and slightly outward along +Z
        grain.position.set(side * (0.01 - 0.003 * t), -0.012 - k * 0.0165, 0.006 + k * 0.011);
        grain.rotation.set(0.35 + t * 0.25, 0, side * -0.42);
        grain.scale.setScalar(1.08 - t * 0.24);
        ear.add(grain);
      }
      cluster.add(ear);
    }
    return cluster;
  }

  /** Lazily initialize the single pre-allocated 24-mote golden pollen Points mesh in ctx.core.scene. */
  private ensurePollenPoints(ctx: GameContext): THREE.Points | null {
    if (this.motePoints) return this.motePoints;
    const scene = ctx.core?.scene;
    if (!scene) return null;
    this.moteGeo = new THREE.BufferGeometry();
    this.motePosAttr = new THREE.BufferAttribute(this.motePos, 3);
    this.moteColAttr = new THREE.BufferAttribute(this.moteCol, 3);
    this.motePosAttr.setUsage(THREE.DynamicDrawUsage);
    this.moteColAttr.setUsage(THREE.DynamicDrawUsage);
    this.moteGeo.setAttribute('position', this.motePosAttr);
    this.moteGeo.setAttribute('color', this.moteColAttr);
    this.moteTex = makePollenTexture();
    const mat = new THREE.PointsMaterial({
      size: 0.032,
      sizeAttenuation: true,
      vertexColors: true,
      map: this.moteTex,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.SrcAlphaFactor,
      blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
    });
    this.moteMat = mat;
    const pts = new THREE.Points(this.moteGeo, mat);
    pts.name = 'nd-garden:ripe-pollen';
    pts.frustumCulled = false;
    pts.renderOrder = 14;
    pts.visible = false;
    scene.add(pts);
    this.motePoints = pts;
    return pts;
  }

  /** Step the 24-mote pre-allocated warm-golden pollen pool above nearby ripe pots (strictly zero per-frame allocations). */
  private stepPollenMotes(dt: number, ctx: GameContext): void {
    const ripe = this.ripePots;
    const count = ripe.length;
    let anyActive = false;
    for (let i = 0; i < MOTE_COUNT; i++) {
      if (this.moteActive[i]) {
        anyActive = true;
        break;
      }
    }
    if (count === 0 && !anyActive) {
      if (this.motePoints) this.motePoints.visible = false;
      return;
    }
    const pts = this.ensurePollenPoints(ctx);
    if (!pts) return;

    const o = this.origin();
    const t = this.time;
    this.moteSpawnT -= dt;

    let live = 0;
    for (let i = 0; i < MOTE_COUNT; i++) {
      const i3 = i * 3;
      if (this.moteActive[i]) {
        const age = this.moteAge[i] + dt;
        const maxAge = this.moteMaxAge[i];
        if (age >= maxAge) {
          this.moteActive[i] = 0;
          this.moteCol[i3] = 0;
          this.moteCol[i3 + 1] = 0;
          this.moteCol[i3 + 2] = 0;
          this.motePos[i3 + 1] = -9999;
        } else {
          this.moteAge[i] = age;
          const u = age / maxAge;
          const ph = this.motePhase[i];
          const wx = this.moteWx[i] + Math.sin(t * 2.1 + ph) * 0.042;
          const wy = this.moteWy[i] + age * this.moteVy[i];
          const wz = this.moteWz[i] + Math.cos(t * 1.7 + ph * 1.3) * 0.042;
          this.motePos[i3] = wx - o.x;
          this.motePos[i3 + 1] = wy - o.y;
          this.motePos[i3 + 2] = wz - o.z;
          const glow = Math.sin(u * Math.PI) * 0.82;
          this.moteCol[i3] = glow;
          this.moteCol[i3 + 1] = glow * 0.86;
          this.moteCol[i3 + 2] = glow * 0.36;
          live++;
          continue;
        }
      }
      if (count > 0 && this.moteSpawnT <= 0) {
        const p = ripe[this.moteCursor % count];
        this.moteCursor = (this.moteCursor + 1) % 4096;
        p.l.obj.updateWorldMatrix(true, false);
        this.tmpV.copy(p.soil).applyMatrix4(p.l.obj.matrixWorld);
        // Deterministic pseudo-random scatter from moteCursor + time (zero allocation)
        const a = (this.moteCursor * 2.39996 + t * 1.37) % (Math.PI * 2);
        const rad = 0.04 + ((this.moteCursor * 0.618034) % 1) * 0.12;
        const h0 = 0.08 + ((this.moteCursor * 0.381966) % 1) * 0.26;
        this.moteWx[i] = this.tmpV.x + o.x + Math.cos(a) * rad;
        this.moteWy[i] = this.tmpV.y + o.y + h0;
        this.moteWz[i] = this.tmpV.z + o.z + Math.sin(a) * rad;
        this.moteVy[i] = 0.12 + ((this.moteCursor * 0.754877) % 1) * 0.09;
        this.moteAge[i] = 0;
        this.moteMaxAge[i] = 1.6 + ((this.moteCursor * 0.56984) % 1) * 1.1;
        this.motePhase[i] = a;
        this.moteActive[i] = 1;
        this.motePos[i3] = this.moteWx[i] - o.x;
        this.motePos[i3 + 1] = this.moteWy[i] - o.y;
        this.motePos[i3 + 2] = this.moteWz[i] - o.z;
        this.moteCol[i3] = 0;
        this.moteCol[i3 + 1] = 0;
        this.moteCol[i3 + 2] = 0;
        this.moteSpawnT = Math.max(0.06, 0.2 / Math.min(4, count));
        live++;
      }
    }

    pts.visible = live > 0;
    if (live > 0) {
      this.motePosAttr!.needsUpdate = true;
      this.moteColAttr!.needsUpdate = true;
    }
  }

  lateUpdate(dt: number, ctx: GameContext): void {
    this.refresh(ctx);
    if (this.activePourPot && this.time - this.activePourAt > 0.18) this.finishPourNote();
    const rain = (ctx.env.state as { rain?: number } | undefined)?.rain ?? 0;
    const windAmp = 0.028 + Math.min(0.06, rain * 0.08);
    // Gently pulse shared ripe rice panicle warm-golden emissive in place (zero allocations)
    if (this.riceGoldMat && this.riceAmberMat) {
      const pulse = 0.11 + 0.055 * (0.5 + 0.5 * Math.sin(this.time * 2.8));
      (this.riceGoldMat.uniforms.uEmissive.value as THREE.Color).setRGB(pulse * 1.0, pulse * 0.88, pulse * 0.36);
      (this.riceAmberMat.uniforms.uEmissive.value as THREE.Color).setRGB(pulse * 0.9, pulse * 0.72, pulse * 0.25);
    }
    // Step pooled water droplets in place and return expired meshes to dropPool
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      d.life -= dt;
      if (d.life <= 0) {
        d.mesh.removeFromParent();
        if (this.dropPool.length < 32) this.dropPool.push(d.mesh);
        this.drops.splice(i, 1);
        continue;
      }
      d.vy -= 3.2 * dt;
      d.mesh.position.x += d.vx * dt;
      d.mesh.position.y += d.vy * dt;
      d.mesh.position.z += d.vz * dt;
      d.mesh.scale.setScalar(Math.max(0.1, d.life / 0.32));
    }
    this.ripePots.length = 0;
    for (let i = 0; i < this.all.length; i++) {
      const p = this.all[i];
      this.draw(p, dt, windAmp);
      if (this.bedHasRipe(p) && this.near2(p) < 144) this.ripePots.push(p);
    }
    this.stepPollenMotes(dt, ctx);
  }

  private clearPlant(p: Pot, dropWet = false): void {
    p.pivot?.removeFromParent();
    p.pivot = null;
    p.sprout = null;
    p.bloom = null;
    p.plant?.geometry.dispose();
    p.plant = null;
    if (p.cane) {
      p.cane.removeFromParent();
      p.cane.geometry.dispose();
      p.cane = null;
    }
    if (p.fruitOwner) {
      this.mats.drop(p.fruitOwner);
      p.fruitOwner = '';
    }
    if (dropWet && p.wet) {
      p.wet.removeFromParent();
      p.wet.geometry.dispose();
      p.wetMat?.dispose();
      p.wet = null;
      p.wetMat = null;
    }
    p.fruitObjs.length = 0;
    p.fruitPop.length = 0;
    p.fruitCx.length = 0;
    p.fruitCy.length = 0;
    p.fruitCz.length = 0;
    p.fruitRad.length = 0;
    p.fruits.length = 0;
    p.drawn = null;
    p.drawnCrop = '';
    p.drawnUid = '';
    p.lastStage = -1;
  }

  /** Four-stage plant evolution + living wind sway, wilt droop, pop-in, harvest recoil, and ripe fruit cues (zero per-frame allocs) */
  private draw(p: Pot, dt: number, windAmp: number): void {
    const model = modelOf(p.l);
    if (model && p.dressedFor !== model) {
      p.dressedFor = model;
      p.soil.copy(markerOf(model, p.beds > 1 ? `M_soil_${p.bed}` : 'M_soil', p.soil));
    }
    const s = potOf(p.item, p.bed);
    const g = extraOf(p.l);
    // Wet soil darker disc
    if (!p.wet) {
      p.wetMat = new THREE.MeshBasicMaterial({ color: 0x1d120b, transparent: true, opacity: 0 });
      p.wet = new THREE.Mesh(new THREE.CircleGeometry(p.beds > 1 ? 0.098 : 0.122, 28).rotateX(-Math.PI / 2), p.wetMat);
      g.add(p.wet);
    }
    p.wet.position.set(p.soil.x, p.soil.y + 0.0015, p.soil.z);
    const waterL = s.water ?? 0;
    p.wetMat!.opacity = Math.min(0.55, waterL * 0.9);
    p.wet.visible = waterL > 0.005;
    if (!s.crop) {
      if (p.drawn) this.clearPlant(p);
      return;
    }

    // Build plant meshes once per crop+bed (zero string allocations on steady-state frames)
    if (p.drawnCrop !== s.crop || p.drawnUid !== p.item.uid) {
      this.clearPlant(p);
      p.drawnCrop = s.crop;
      p.drawnUid = p.item.uid;
      p.fruitOwner = `nd-garden:fruit:${p.l.uid}:b${p.bed}:${ND_FRUIT[s.crop]}`;
      let seed = 0;
      for (let i = 0; i < p.item.uid.length; i++) seed = (seed * 31 + p.item.uid.charCodeAt(i)) | 0;
      seed = (seed + p.bed * 7919) | 0;
      const d = drawCrop(s.crop, (seed >>> 0) % 100000);
      p.drawn = d;

      const pivot = new THREE.Group();
      pivot.name = 'nd-garden:pivot';
      pivot.position.copy(p.soil);
      g.add(pivot);
      p.pivot = pivot;

      // Dedicated Stage-0 3D baby sprout
      const sprout = buildSproutGroup();
      pivot.add(sprout);
      p.sprout = sprout;

      // Main crop foliage (Stages 1-4)
      const look = CROP_LOOK[s.crop];
      const geo = d.geometry;
      geo.setAttribute('aFade', new THREE.InstancedBufferAttribute(new Float32Array([0, 0, 0]), 3));
      geo.setAttribute('aLook', new THREE.InstancedBufferAttribute(new Float32Array([0, 4, look.leaf, look.second]), 4));
      geo.setAttribute('aTree', new THREE.InstancedBufferAttribute(new Float32Array([((seed >>> 0) % 97) / 97, 0.3, look.bright ? 2 : 0, 1]), 4));
      const mesh = new THREE.InstancedMesh(geo, floraMaterial(), 1);
      mesh.setMatrixAt(0, IDENTITY_M4);
      mesh.instanceMatrix.needsUpdate = true;
      mesh.frustumCulled = false;
      mesh.name = 'nd-garden:plant';
      pivot.add(mesh);
      p.plant = mesh;

      // Stage 2-3 crop-specific 3D flower cluster (rice hides pre-ripe blooms at Stage 4 via keepRipe: false)
      if (d.blooms.length) {
        const bloom = buildBloomGroup(d.blooms, d.bloomStyle);
        pivot.add(bloom);
        p.bloom = bloom;
      }

      // Climbing bamboo cane (tomato) uses scene surfaceMaterial so it looks warm bamboo, never pitch-black
      if (d.cane) {
        this.caneMat ??= surfaceMaterial({ color: 0xb69358, brush: 0.45, cabinLift: true });
        p.cane = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.006, d.cane, 6).translate(0, d.cane / 2, 0), this.caneMat);
        p.cane.position.set(p.soil.x + 0.04, p.soil.y - 0.02, p.soil.z - 0.03);
        g.add(p.cane);
      }

      p.fruits = d.fruits.map((_, i) => new FruitThing(this, p, i));
      p.fruitObjs = d.fruits.map(() => null);
      p.fruitPop = d.fruits.map(() => 0);
      p.fruitCx = d.fruits.map(() => 0);
      p.fruitCy = d.fruits.map(() => 0);
      p.fruitCz = d.fruits.map(() => 0);
      p.fruitRad = d.fruits.map(() => 0.095);
      p.popT = 0;
    }

    const st = stageOf(p.item, p.bed);
    const frac = grownOf(p.item, p.bed);
    if (p.lastStage >= 0 && st !== p.lastStage) p.popT = 0;
    p.lastStage = st;

    // Step animation scalars (zero allocations)
    if (p.popT < 1) p.popT = Math.min(1, p.popT + dt * 2.2);
    if (p.recoil > 0) p.recoil = Math.max(0, p.recoil - dt * 2.4);
    const thirsty = waterL <= 0.01 && st < 4;
    const wiltGoal = thirsty ? 1 : 0;
    p.wilt += (wiltGoal - p.wilt) * Math.min(1, dt * (thirsty ? 1.8 : 7.0));

    const popK = elasticPop(p.popT);
    const d = p.drawn!;
    const pivot = p.pivot!;
    pivot.position.copy(p.soil);

    // 1. Wind sway + RV driving sway + dry-soil wilt droop + harvest recoil
    const t = this.time;
    const carrierKmh = (p.l.riding?.on as { sim?: { kmh?: number } } | undefined)?.sim?.kmh ?? 0;
    const rvSpeed = Math.min(1, Math.abs(carrierKmh) / 40);
    const amp = windAmp + rvSpeed * 0.045;
    const swayZ = Math.sin(t * 1.9 + p.phase) * amp + Math.sin(t * 4.3 + p.phase * 1.7) * amp * 0.32;
    const swayX = Math.cos(t * 1.5 + p.phase * 0.8) * amp * 0.72;
    const recoilShake = p.recoil > 0 ? Math.sin(t * 28 + p.phase) * 0.14 * p.recoil * p.recoil : 0;
    const wiltTilt = p.wilt * 0.23; // ~13 deg sad droop when thirsty
    pivot.rotation.set(swayX + wiltTilt * 0.45, 0, swayZ + wiltTilt + recoilShake);
    // Subtle vertical compression when wilted, stretched by elastic bounce on growth/watering
    pivot.scale.set(1 + p.wilt * 0.04, (1 - p.wilt * 0.12) * popK, 1 + p.wilt * 0.04);

    // 2. Stage-0 baby sprout vs Stage 1-4 full plant
    if (p.sprout) {
      const showSprout = st === 0;
      p.sprout.visible = showSprout;
      if (showSprout) {
        const sk = 0.42 + 0.78 * Math.min(1, frac / 0.25);
        p.sprout.scale.setScalar(sk);
      }
    }
    if (p.plant) {
      const showPlant = st >= 1;
      p.plant.visible = showPlant;
      if (showPlant) {
        const k = Math.min(1, (frac - 0.2) / 0.65);
        const smoothK = k * k * (3 - 2 * k);
        const sc = (0.28 + 0.72 * smoothK) * (st >= 4 ? d.ripe : 1);
        p.plant.scale.setScalar(sc);
      }
    }
    if (p.cane) {
      p.cane.visible = frac >= 0.25;
      if (p.cane.visible) p.cane.scale.y = Math.min(1, 0.35 + 0.65 * ((frac - 0.25) / 0.55));
    }

    // 3. Stage 2-3 crop-specific 3D flower blossoms (Stage 4 hides them cleanly, including rice!)
    if (p.bloom) {
      const showBloom = frac >= 0.48 && (st < 4 || !!d.bloomStyle.keepRipe);
      p.bloom.visible = showBloom;
      if (showBloom) {
        const bk = Math.min(1, (frac - 0.48) / 0.14);
        const plantSc = p.plant ? p.plant.scale.x : 1;
        p.bloom.scale.setScalar(plantSc * (0.15 + 0.85 * elasticPop(bk)));
      }
    }

    // 4. Stage-4 ripe 3D fruits: elastic pop-in, living breath/bob, warm-golden rim sheen, cached local bounding centers
    const mask = s.left ?? 0;
    const lamp = this.ctx ? this.ctx.loose.cabinLampOf(p.l.riding?.on ?? null) : null;
    const owner = p.fruitOwner;
    const kind = ND_FRUIT[s.crop];
    let hasRipeObj = false;
    for (let i = 0; i < d.fruits.length; i++) {
      const want = (mask & (1 << i)) !== 0;
      let o = p.fruitObjs[i];
      const fp = d.fruits[i];
      if (want && !o) {
        if (s.crop === 'rice') {
          // Real harvestable drooping golden grain panicle cluster directly at d.fruits[i] (y = 0.34..0.48 m, zero +0.06 hack!)
          o = this.buildRicePanicle();
          // Cache local bounding-box center & bounding radius at identity transform before posing
          this.tmpBox.setFromObject(o);
          this.tmpBox.getCenter(this.tmpCenter);
          this.tmpBox.getSize(this.tmpSize);
          p.fruitCx[i] = this.tmpCenter.x;
          p.fruitCy[i] = this.tmpCenter.y;
          p.fruitCz[i] = this.tmpCenter.z;
          p.fruitRad[i] = Math.hypot(this.tmpSize.x, this.tmpSize.y, this.tmpSize.z) * 0.32;
          o.position.copy(fp);
          o.rotation.set(0, Math.atan2(fp.x, fp.z), 0);
          p.fruitPop[i] = 0;
          o.scale.setScalar(0.15);
          pivot.add(o);
          p.fruitObjs[i] = o;
        } else {
          const m = this.fruitModel(kind);
          if (m) {
            o = cloneModel(m);
            const dockedPaint = CROP_LOOK[s.crop].fruitPaint;
            const paintOf = dockedPaint ? dockedPaint : itemPaint(newItemOf(kind));
            const look = this.mats.look(owner, paintOf);
            if (lamp) look.setCabinLamp(lamp);
            applyMaterials(o, look);
            // Cache local bounding-box center & radius directly from baked Model.box (zero alloc)
            m.box.getCenter(this.tmpCenter);
            m.box.getSize(this.tmpSize);
            p.fruitCx[i] = this.tmpCenter.x;
            p.fruitCy[i] = this.tmpCenter.y;
            p.fruitCz[i] = this.tmpCenter.z;
            p.fruitRad[i] = Math.hypot(this.tmpSize.x, this.tmpSize.y, this.tmpSize.z) * 0.32;
            // Direct height placement (no root-burying -0.012 hack for onion/garlic!)
            o.position.copy(fp);
            if (s.crop === 'chili') {
              // food_chili.glb has green calyx/stem at local -X and pointed red tip at local +X: negative Z pitches the pepper outward & downward (~48-52 deg below horizontal)
              const a = Math.atan2(fp.z, fp.x);
              o.rotation.set(0, -a, -Math.PI * (0.27 + 0.02 * (i % 2)));
            } else if (s.crop === 'lemon') {
              const a = Math.atan2(fp.z, fp.x);
              o.rotation.set(0, -a + Math.PI * 0.5, 0.22);
            } else if (s.crop === 'potato') {
              const a = Math.atan2(fp.z, fp.x);
              o.rotation.set(0.06, -a + Math.PI * 0.5, 0.08);
            } else if (s.crop === 'cabbage' || s.crop === 'watermelon') {
              o.rotation.set(0, p.phase * 0.5, 0);
            } else if (s.crop === 'lettuce') {
              o.rotation.set(0, i * 1.9 + 0.4, 0);
            } else {
              o.rotation.set(0, i * 2.1, 0);
            }
            p.fruitPop[i] = 0;
            o.scale.setScalar(d.fruitScale * 0.15);
            pivot.add(o);
            p.fruitObjs[i] = o;
          }
        }
      } else if (!want && o) {
        o.removeFromParent();
        p.fruitObjs[i] = null;
        p.fruitPop[i] = 0;
      }
      if (o) {
        hasRipeObj = true;
        const targetSc = s.crop === 'rice' ? 1.0 : d.fruitScale;
        if (p.fruitPop[i] < 1) p.fruitPop[i] = Math.min(1, p.fruitPop[i] + dt * 2.6);
        const popScale = p.fruitPop[i] < 1 ? 0.15 + 0.85 * elasticPop(p.fruitPop[i]) : 1;
        // Ripe-only living breath (1 + 0.035 * sin(t * 2.8 + phase)) & subtle 5 mm vertical bob
        const wave = Math.sin(t * 2.8 + p.phase + i * 1.9);
        const breath = 1 + 0.035 * wave;
        o.scale.setScalar(targetSc * popScale * breath);
        o.position.y = fp.y + 0.005 * wave;
        if (lamp && s.crop !== 'rice') {
          o.updateMatrixWorld(true);
          this.mats.setFrameOf(owner, o.matrixWorld);
          this.mats.lookOf(owner)?.setCabinLamp(lamp);
        }
      }
    }
    // Subtle warm-golden rim/emissive sheen on docked ripe fruit CarLook only (isolated in this.mats; never leaks to loose/held items)
    if (s.crop !== 'rice' && owner) {
      const fl = this.mats.lookOf(owner);
      if (fl) fl.setGrimeFlash(hasRipeObj ? 0.075 + 0.055 * (0.5 + 0.5 * Math.sin(t * 2.8 + p.phase)) : 0, -1);
    }
  }

  private fruitModel(kind: string): Model | null {
    if (this.fruitModels.has(kind)) return this.fruitModels.get(kind)!;
    this.fruitModels.set(kind, null);
    void itemGlb(itemDef(kind).model).then((m) => void this.fruitModels.set(kind, m));
    return null;
  }

  // ------------------------------------------------------------------ what the mark finds

  near(at: PlanPoint, r: number, out: GarageDevice[]): void {
    const r2 = (r + 0.6) * (r + 0.6);
    for (let k = 0; k < this.all.length; k++) {
      const p = this.all[k];
      const dx = p.l.x - at.x;
      const dz = p.l.z - at.z;
      if (dx * dx + dz * dz > r2) continue;
      const mask = potOf(p.item, p.bed).left ?? 0;
      for (let i = 0; i < p.fruits.length; i++) if (mask & (1 << i)) out.push(p.fruits[i]);
      out.push(p.thing);
    }
  }

  telemetry(): Record<string, unknown> {
    return { pots: this.all.map((p) => ({ uid: p.l.uid, ...potOf(p.item, p.bed), stage: stageOf(p.item, p.bed), fruits: fruitsLeft(p.item, p.bed).length, sun: p.sun })) };
  }

  readonly harness = {
    pots: (): { uid: string; bed: number; x: number; y: number; z: number; stage: number; water: number; crop: string }[] =>
      this.all.map((p) => ({ uid: p.l.uid, bed: p.bed, x: p.l.x, y: p.l.y, z: p.l.z, stage: stageOf(p.item, p.bed), water: potOf(p.item, p.bed).water ?? 0, crop: potOf(p.item, p.bed).crop ?? '' })),
    grow: (uid: string, seconds: number): number => {
      const ps = this.all.filter((x) => x.l.uid === uid);
      if (!ps.length) return -1;
      for (const p of ps) {
        for (let t = 0; t < seconds && growing(p.item, p.bed); t += 30) {
          water(p.item, POT.holds, p.bed);
          potStep(p.item, Math.min(30, seconds - t), 1, p.bed);
        }
        p.popT = 0;
      }
      this.ctx?.loose.touch(ps[0].l);
      return stageOf(ps[0].item, ps[0].bed);
    },
    advanceAll: (fraction: number): number => this.advanceAll(fraction),
    waterAll: (): number => this.waterAll(),
    fruitAt: (uid: string, i: number, bed = 0): { x: number; y: number; z: number } | null => {
      const p = this.all.find((x) => x.l.uid === uid && x.bed === bed);
      const f = p?.fruits[i];
      return f ? { x: f.x, y: f.y, z: f.z } : null;
    },
  };

  dispose(): void {
    if (this.ctx?.onTimeSkip) {
      const i = this.ctx.onTimeSkip.indexOf(this.timeSkip);
      if (i >= 0) this.ctx.onTimeSkip.splice(i, 1);
    }
    for (const p of this.all) this.clearPlant(p, true);
    for (const d of this.drops) d.mesh.removeFromParent();
    this.drops.length = 0;
    this.dropPool.length = 0;
    this.dropGeo?.dispose();
    this.dropGeo = null;
    this.dropMat?.dispose();
    this.dropMat = null;
    this.caneMat?.dispose();
    this.caneMat = null;
    this.riceGrainGeo?.dispose();
    this.riceGrainGeo = null;
    this.riceStemGeo?.dispose();
    this.riceStemGeo = null;
    this.riceGoldMat?.dispose();
    this.riceGoldMat = null;
    this.riceAmberMat?.dispose();
    this.riceAmberMat = null;
    if (this.motePoints) {
      this.motePoints.removeFromParent();
      this.motePoints = null;
    }
    this.moteGeo?.dispose();
    this.moteGeo = null;
    this.moteMat?.dispose();
    this.moteMat = null;
    this.moteTex?.dispose();
    this.moteTex = null;
    this.motePosAttr = null;
    this.moteColAttr = null;
    this.mats.dispose();
  }
}

const KIND_INST = new Map<string, ItemInstance>();
function newItemOf(kind: string): ItemInstance {
  let it = KIND_INST.get(kind);
  if (!it) {
    it = newItem(kind);
    KIND_INST.set(kind, it);
  }
  return it;
}
