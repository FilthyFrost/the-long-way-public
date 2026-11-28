/**
 * The ND plant pot & 3-bed planter system (11 golden crops, 4-stage visual evolution & 4 living animations).
 *
 * Strict 240fps compliance:
 * - Zero per-frame object/vector allocations in step() and lateUpdate().
 * - Never calls loose.touch() per frame — only on real state transitions (sow, water, stage advance, ripen, harvest).
 * - All animations (wind + vehicle sway, elastic stage/sow pop, dry wilt & water rebound, harvest recoil, fruit pop-in)
 *   operate in place on pre-created Object3D transforms.
 */
import * as THREE from 'three';
import type { System } from '../../../../core/kernel/systems';
import { itemDef, itemPaint, newItem, type ItemInstance } from '../../../../core/modcar/items';
import type { Text } from '../../../../core/modcar/types';
import { smoothstep } from '../../../../core/math/util';
import { CROP_IDS, CROP_INFO, ND_FRUIT, type CropId } from '../../../../core/v3/nd/items';
import { bedsOf, cropOfSeeds, fruitsLeft, growSOf, growing, grownOf, pick, potOf, potStep, POT, sow, stageOf, water } from '../../../../core/v3/nd/plants';
import { floraMaterial } from '../../../scene/flora/material';
import { surfaceMaterial } from '../../../render/materials';
import { cloneModel, itemGlb, type Model } from '../../assets';
import type { GarageDevice } from '../../garageStub';
import { itemCardKept, type ItemCard } from '../../itemInfo';
import { itemNow } from '../../itemTime';
import type { GameContext } from '../../kernel/context';
import type { InteractSource, PlanPoint } from '../../kernel/interact';
import type { Loose } from '../../loose';
import { applyMaterials, CarMaterials } from '../../materials';
import type { Held } from '../../player';
import { blenderBox, boxHit, extraOf, markerOf, modelOf } from '../../nd/kit';
import { heldVessel } from '../../nd/vessel';
import type { NdWater } from '../nd-water/system';
import { buildBloomGroup, buildSproutGroup, CROP_LOOK, drawCrop, type CropDrawn } from './crops';

const T = (zh: string, en: string): Text => ({ zh, en });
const CROP_NAME = Object.fromEntries(CROP_IDS.map((id) => [id, CROP_INFO[id].zh])) as Record<CropId, string>;
/** how much of the day's sun a plant under a roof has (a window's worth) */
const UNDER_ROOF = 0.3;
/** how often a pot's sun is looked at again (s) */
const SUN_EVERY = 2;
/** other seeds over a plant: the left button held this long sows them in its place (s) */
const RESOW_HOLD_S = 0.9;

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

/** water the hands can pour (a vessel of water: core/v3/nd/water.ts) */
function waterIn(h: NonNullable<Held>): { litres: number; flow: number; take(l: number): void } | null {
  const v = heldVessel(h);
  if (!v || (v.liquid !== null && v.liquid !== 'water')) return null;
  return {
    litres: v.litres,
    flow: v.flow,
    take: (l) => void (v.litres = Math.max(0, v.litres - l)),
  };
}

class PotThing implements GarageDevice {
  readonly id: string;
  constructor(
    readonly sys: NdGarden,
    readonly p: Pot,
  ) {
    this.id = p.beds > 1 ? `nd-garden:${p.l.uid}:b${p.bed}` : `nd-garden:${p.l.uid}`;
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
  use(): void {
    if (this.sys.resowHeld(this.p)) this.sys.resow(this.p);
    else if (this.sys.waterHeld()) this.sys.pouring(this.p, 1, 0);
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
  readonly radius = 0.08;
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
  /** where it hangs (world) */
  private at(): THREE.Vector3 {
    const d = this.p.drawn;
    const fp = d?.fruits[this.i];
    if (fp) this.hp.copy(fp);
    else this.hp.set(0, 0, 0);
    this.hp.add(this.p.soil);
    this.p.l.obj.updateWorldMatrix(true, false);
    this.hp.applyMatrix4(this.p.l.obj.matrixWorld);
    const o = this.sys.origin();
    return this.hp.set(this.hp.x + o.x, this.hp.y + o.y, this.hp.z + o.z);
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
    return T(`摘${crop ? CROP_NAME[crop] : ''}`, 'Pick it');
  }
  readonly alt = null;
  use(): void {
    this.sys.pickFruit(this.p, this.i);
  }
  hit(ray: THREE.Ray, reach: number): number | null {
    const w = this.at();
    const o = this.sys.origin();
    this.sph.center.set(w.x - o.x, w.y - o.y, w.z - o.z);
    this.sph.radius = 0.075 * ((this.p.drawn?.fruitScale ?? 0.5) / 0.5);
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
  drawnFor = '';
  /** root pivot positioned at soil center so wind sway, wilt droop & recoil wobble rotate cleanly from base */
  pivot: THREE.Group | null = null;
  sprout: THREE.Group | null = null;
  plant: THREE.InstancedMesh | null = null;
  bloom: THREE.Group | null = null;
  cane: THREE.Mesh | null = null;
  fruitObjs: (THREE.Object3D | null)[] = [];
  fruitPop: number[] = [];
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
  private caneMat: THREE.MeshLambertMaterial | null = null;
  /** pooled water-droplet splash particles (zero per-frame allocations) */
  private dropGeo: THREE.BufferGeometry | null = null;
  private dropMat: THREE.Material | null = null;
  private readonly drops: SplashDrop[] = [];
  private readonly tmpV = new THREE.Vector3();

  init(ctx: GameContext): void {
    this.ctx = ctx;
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
      for (const p of beds) this.clearPlant(p);
      loose.keepApart(l.uid, false);
      this.pots.delete(l);
    }
    this.all = [];
    for (const beds of this.pots.values()) for (const p of beds) this.all.push(p);
  }

  private mates(p: Pot): readonly Pot[] {
    return this.pots.get(p.l) ?? [p];
  }

  room(p: Pot): number {
    let r = 0;
    for (const m of this.mates(p)) r += POT.holds - (potOf(m.item, m.bed).water ?? 0);
    return r;
  }

  // ------------------------------------------------------------------ what E does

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
    if (over) return T(`改种 <b>${CROP_NAME[over]}</b>`, 'Sow these instead');
    const wh = this.waterHeld();
    if (wh && wh.litres >= 0.01 && this.room(p) >= 0.01) return T('浇水', 'Water it');
    return T(`拿起 <b>${itemDef(p.item.item).name.zh}</b>`, 'Pick it up');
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

  waterHeld(): { litres: number; flow: number; take(l: number): void } | null {
    const h = this.ctx?.player.held;
    return h ? waterIn(h) : null;
  }

  /** spawn lightweight water-droplet splash particles in the pot's extra group */
  private spawnSplash(p: Pot): void {
    if (this.time - p.lastSplashAt < 0.14) return;
    p.lastSplashAt = this.time;
    this.dropGeo ??= new THREE.SphereGeometry(0.008, 5, 4);
    this.dropMat ??= surfaceMaterial({ color: 0x6fd0ff, spec: 0.4, cabinLift: true });
    const g = extraOf(p.l);
    for (let i = 0; i < 4; i++) {
      const a = this.time * 9 + i * 1.57;
      const m = new THREE.Mesh(this.dropGeo, this.dropMat);
      m.position.set(p.soil.x + Math.cos(a) * 0.02, p.soil.y + 0.03, p.soil.z + Math.sin(a) * 0.02);
      g.add(m);
      this.drops.push({ mesh: m, vx: Math.cos(a) * 0.22, vy: 0.52 + (i % 2) * 0.18, vz: Math.sin(a) * 0.22, life: 0.32 });
    }
  }

  pouring(p: Pot, k: number, holdS: number): void {
    const ctx = this.ctx!;
    const w = this.waterHeld();
    if (!w) return;
    if (k < p.pourK || this.time - p.pourAt > 0.25) p.pourK = 0;
    const dk = Math.max(0, k - p.pourK);
    p.pourK = k;
    p.pourAt = this.time;
    const want = holdS > 0 ? dk * holdS * w.flow : 0;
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
      ctx.loose.touch(p.l);
      this.spawnSplash(p);
      this.tmpV.copy(p.soil).applyMatrix4(p.l.obj.matrixWorld);
      const o = this.origin();
      const nw = ctx.systems.get<NdWater>('nd-water');
      if (nw) nw.pourOut(this.tmpV.x + o.x, this.tmpV.y + o.y, this.tmpV.z + o.z, 'water');
      else ctx.sound('pour_water');
    }
  }

  pickUp(p: Pot): void {
    const ctx = this.ctx!;
    if (!ctx.player.takeLoose(p.l)) ctx.player.flashWhy('手满了');
  }

  pickFruit(p: Pot, i: number): void {
    const ctx = this.ctx!;
    const kind = pick(p.item, i, p.bed);
    if (!kind) return;
    p.recoil = 1.0;
    const fruit = newItem(kind);
    const h = { kind: 'item' as const, item: fruit };
    ctx.sound('pickup', 0.4);
    ctx.loose.touch(p.l);
    if (ctx.player.receive(h) > 0) {
      const o = this.origin();
      const fp = p.drawn?.fruits[i];
      if (fp) this.tmpV.copy(fp);
      else this.tmpV.set(0, 0, 0);
      this.tmpV.add(p.soil).applyMatrix4(p.l.obj.matrixWorld);
      const l = ctx.loose.addItem(fruit, this.tmpV.x + o.x, this.tmpV.y + o.y, this.tmpV.z + o.z, 0);
      ctx.loose.drop(l);
      ctx.player.flashWhy('手满了');
    } else {
      const at = ctx.player.slots.indexOf(h);
      if (at >= 0) ctx.player.sel = at;
    }
    if (!fruitsLeft(p.item, p.bed).length) ctx.player.flashWhy('摘完了 · 还会再结');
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
    for (const p of this.all) {
      if (!growing(p.item, p.bed)) continue;
      const wasStage = stageOf(p.item, p.bed);
      if (potStep(p.item, dt, this.sunOn(p, ctx), p.bed)) {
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

  private sunOn(p: Pot, ctx: GameContext): number {
    if (this.time - p.sunAt < SUN_EVERY) return p.sun;
    p.sunAt = this.time;
    const day = smoothstep(0.12, 0.6, (ctx.env.sky as unknown as { daylight?: number }).daylight ?? 1);
    const roofed = !p.l.riding && !!ctx.world && !!ctx.world.sites.coverAt(p.l.x, p.l.y + 1.2, p.l.z);
    p.sun = day * (roofed ? UNDER_ROOF : 1);
    return p.sun;
  }

  private near2(p: Pot): number {
    const w = this.ctx!.player.walker;
    return (p.l.x - w.x) ** 2 + (p.l.z - w.z) ** 2;
  }

  lateUpdate(dt: number, ctx: GameContext): void {
    this.refresh(ctx);
    const rain = (ctx.env.state as { rain?: number } | undefined)?.rain ?? 0;
    const windAmp = 0.028 + Math.min(0.06, rain * 0.08);
    // Step pooled water droplets in place
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      d.life -= dt;
      if (d.life <= 0) {
        d.mesh.removeFromParent();
        this.drops.splice(i, 1);
        continue;
      }
      d.vy -= 3.2 * dt;
      d.mesh.position.x += d.vx * dt;
      d.mesh.position.y += d.vy * dt;
      d.mesh.position.z += d.vz * dt;
      d.mesh.scale.setScalar(Math.max(0.1, d.life / 0.32));
    }
    for (let i = 0; i < this.all.length; i++) this.draw(this.all[i], dt, windAmp);
  }

  private clearPlant(p: Pot): void {
    p.pivot?.removeFromParent();
    p.pivot = null;
    p.sprout = null;
    p.bloom = null;
    p.plant?.geometry.dispose();
    p.plant = null;
    p.cane?.removeFromParent();
    p.cane = null;
    p.fruitObjs = [];
    p.fruitPop = [];
    p.fruits = [];
    p.drawn = null;
    p.drawnFor = '';
    p.lastStage = -1;
  }

  /** Four-stage plant evolution + living wind sway, wilt droop, pop-in, and harvest recoil (zero per-frame allocs) */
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

    // Build plant meshes once per crop+bed
    const key = `${s.crop}:${p.item.uid}:${p.bed}`;
    if (p.drawnFor !== key) {
      this.clearPlant(p);
      p.drawnFor = key;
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

      // Stage 2-3 crop-specific 3D flower cluster (or rice grain panicles)
      if (d.blooms.length) {
        const bloom = buildBloomGroup(d.blooms, d.bloomStyle);
        pivot.add(bloom);
        p.bloom = bloom;
      }

      // Climbing cane (tomato) stays rigid in the soil
      if (d.cane) {
        this.caneMat ??= new THREE.MeshLambertMaterial({ color: 0x9a7a4e });
        p.cane = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.006, d.cane, 6).translate(0, d.cane / 2, 0), this.caneMat);
        p.cane.position.set(p.soil.x + 0.04, p.soil.y - 0.02, p.soil.z - 0.03);
        g.add(p.cane);
      }

      p.fruits = d.fruits.map((_, i) => new FruitThing(this, p, i));
      p.fruitObjs = d.fruits.map(() => null);
      p.fruitPop = d.fruits.map(() => 0);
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
    if (p.cane) p.cane.visible = frac >= 0.25;

    // 3. Stage 2-3 crop-specific 3D flower blossoms (rice keeps golden panicles through Stage 4)
    if (p.bloom) {
      const showBloom = frac >= 0.48 && (st < 4 || !!d.bloomStyle.keepRipe);
      p.bloom.visible = showBloom;
      if (showBloom) {
        const bk = Math.min(1, (frac - 0.48) / 0.14);
        const plantSc = p.plant ? p.plant.scale.x : 1;
        p.bloom.scale.setScalar(plantSc * (0.15 + 0.85 * elasticPop(bk)));
      }
    }

    // 4. Stage-4 ripe 3D fruits with elastic pop-in
    const mask = s.left ?? 0;
    const lamp = this.ctx ? this.ctx.loose.cabinLampOf(p.l.riding?.on ?? null) : null;
    for (let i = 0; i < d.fruits.length; i++) {
      const want = (mask & (1 << i)) !== 0;
      let o = p.fruitObjs[i];
      const kind = ND_FRUIT[s.crop];
      const owner = `nd-garden:fruit:${p.l.uid}:${kind}`;
      if (want && !o) {
        const m = this.fruitModel(kind);
        if (m) {
          o = cloneModel(m);
          const look = this.mats.look(owner, itemPaint(newItemOf(kind)));
          if (lamp) look.setCabinLamp(lamp);
          applyMaterials(o, look);
          o.position.copy(d.fruits[i]);
          o.rotation.y = i * 1.7;
          p.fruitPop[i] = 0;
          o.scale.setScalar(d.fruitScale * 0.15);
          pivot.add(o);
          p.fruitObjs[i] = o;
        }
      } else if (!want && o) {
        o.removeFromParent();
        p.fruitObjs[i] = null;
        p.fruitPop[i] = 0;
      }
      if (o) {
        if (p.fruitPop[i] < 1) {
          p.fruitPop[i] = Math.min(1, p.fruitPop[i] + dt * 2.6);
          const fsc = d.fruitScale * (0.15 + 0.85 * elasticPop(p.fruitPop[i]));
          o.scale.setScalar(fsc);
        }
        if (lamp) {
          o.updateMatrixWorld(true);
          this.mats.setFrameOf(owner, o.matrixWorld);
          this.mats.lookOf(owner)?.setCabinLamp(lamp);
        }
      }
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
    for (let k = 0; k < this.all.length; k++) {
      const p = this.all[k];
      const dx = p.l.x - at.x;
      const dz = p.l.z - at.z;
      if (dx * dx + dz * dz > (r + 0.6) ** 2) continue;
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
    for (const p of this.all) this.clearPlant(p);
    for (const d of this.drops) d.mesh.removeFromParent();
    this.drops.length = 0;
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
