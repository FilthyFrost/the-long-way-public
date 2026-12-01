/**
 * The ND coffee machine in the game (docs/ND/PLAN.md; its rules: core/v3/nd/coffee.ts, after Nomad Drive's
 * coffee machine and coffee refill area): each one lying about or riding in a vehicle offers its parts to the mark as
 * devices of their own — its hopper (its lid swings open by itself while the mark is on it and shuts after; with a
 * bag of coffee in the hands, E held a second pours the bag in, whenever the hopper is not full), its switch (E brews:
 * 7.5 s, its lamp lit, then the coffee runs from the spout into the cup; what it lacks is said, and it stays off),
 * the place under its spout (E with a mug or a coffee pot in the hands puts it there; E with empty hands takes it,
 * full or not) — and F held picks the whole machine up, the cup on it. Its lid swings on its hinge, the cup stands
 * under the spout with its coffee in it, a stream runs while it pours. Its state is the machine's own
 * (ItemState.ndCoffee): this keeps nothing, and has no save slice.
 */
import * as THREE from 'three';
import type { System } from '../../../../core/kernel/systems';
import { DIFFICULTY, difficultyOf } from '../../../../core/modcar/difficulty';
import { DURABILITY_SPECS, drainDurability, durabilityOf, isBroken } from '../../../../core/modcar/durability';
import { itemDef, itemPaint, type ItemInstance } from '../../../../core/modcar/items';
import type { Text } from '../../../../core/modcar/types';
import {
  abortBrew,
  coffeeLack,
  coffeeMissingList,
  coffeeOf,
  coffeeStep,
  cupRoom,
  isCup,
  ND_COFFEE,
  pourBag,
  putCup,
  startBrew,
  takeCup,
  takesBag,
  working,
  type CoffeeMissing,
} from '../../../../core/v3/nd/coffee';
import { ND_COFFEE_MACHINE, ND_COFFEE_PACK } from '../../../../core/v3/nd/items';
import { itemCoolantRatio } from '../../../../core/v3/nd/water';
import { cloneModel, itemGlb, type Model } from '../../assets';
import type { GarageDevice } from '../../garageStub';
import { powerOf, type GameContext } from '../../kernel/context';
import type { InteractSource, PlanPoint } from '../../kernel/interact';
import type { Loose } from '../../loose';
import { applyMaterials, CarMaterials } from '../../materials';
import { surfaceMaterial } from '../../../render/materials';
import type { Held } from '../../player';
import { itemCardKept, registerItemCardLines, type ItemCard } from '../../itemInfo';
import { itemNow } from '../../itemTime';
import { blenderBox, blip, boxHit, extraOf, FaceTheHand, markerOf, modelOf, type PartBox } from '../../nd/kit';
import { placeSlots, type SlotAim, type SlotSource } from '../nd-place/slots';

const T = (zh: string, en: string): Text => ({ zh, en });

/** pre-allocated Text / take() constants (zero per-frame allocations, Gate P4 compliant) */
const WORD_BREW: Text = T('煮咖啡', 'Brew');
const WORD_BREWING: Text = T('正在煮', 'Brewing');
const WORD_POUR_BEANS: Text = T('倒进咖啡豆', 'Pour beans');
const WORD_PLACE_CUP_EMPTY: Text = T('放壶或杯子', 'Place cup');
const WORD_USE_SWITCH: Text = T('请按红开关', 'Use switch');
const WORD_TAKE_POT: Text = T('拿起 <b>咖啡壶</b>', 'Take pot');
const WORD_TAKE_MUG: Text = T('拿起 <b>搪瓷杯</b>', 'Take mug');
const WHY_FULL: Text = T('满了', 'Full');
const WHY_NEED_BEANS: Text = T('拿着咖啡豆', 'Need beans');
const WHY_NEED_CUP: Text = T('拿着壶或杯子', 'Need cup');
const WHY_GRINDING: Text = T('正在磨豆', 'Grinding');
const WHY_BREWING: Text = T('正在煮', 'Brewing');
const WHY_POURING: Text = T('正在流', 'Pouring');
const WHY_USE_SWITCH: Text = T('请按红开关', 'Use switch');
const BROKEN_MSG_ZH = '咖啡机已报废停机（不可维修，可送入回收机返材）';
const BROKEN_MSG_EN = 'Coffee machine broke down (unrepairable, recycle for materials)';
const WORD_BROKEN: Text = T(BROKEN_MSG_ZH, BROKEN_MSG_EN);
const WORD_SWITCH_BROKEN: Text = T('已报废停机', 'Broken');
const WHY_BROKEN: Text = T('已报废停机（不可维修）', 'Broken (unrepairable)');

function wearKOf(ctx: GameContext | null): number {
  if (!ctx) return 1;
  const liveDiff = (ctx as { difficulty?: unknown }).difficulty;
  if (liveDiff !== undefined) return DIFFICULTY[difficultyOf(liveDiff)].wear;
  const v0 = ctx.vehicles?.[0]?.sys?.wearK;
  if (typeof v0 === 'number' && Number.isFinite(v0) && v0 > 0) return v0;
  if (ctx.params?.difficulty !== undefined) return DIFFICULTY[difficultyOf(ctx.params.difficulty)].wear;
  return 1;
}

const TAKE_PLACE_POT = { ok: true, word: T('放上咖啡壶', 'Place pot') } as const;
const TAKE_PLACE_MUG = { ok: true, word: T('放上搪瓷杯', 'Place mug') } as const;
const TAKE_PLACE_CUP = { ok: true, word: T('放上杯子', 'Place cup') } as const;
const TAKE_COOLANT = { ok: false, word: T('含冷却液', 'Coolant') } as const;
const TAKE_OTHER_LIQ = { ok: false, word: T('请先倒空', 'Empty it') } as const;

/** how far its lid opens (rad, about Three.js +Z: front edge up — Nomad Drive's 100°), how quickly (s) */
const LID_OPEN = (100 * Math.PI) / 180;
const LID_S = 0.35;
/** analog temp/pressure gauge sweep clockwise (240° about Three.js -X) */
const GAUGE_SWEEP = (240 * Math.PI) / 180;
/** pooled curling steam puff count per active machine */
const STEAM_COUNT = 16;

/** its parts' boxes in the rebuilt nd_coffee_machine.glb frame (tools/blender/items/nd_things.py) */
const BOX_SWITCH = blenderBox(0.134, 0.0, 0.314, 0.08, 0.10, 0.085);
const BOX_HOPPER = blenderBox(0.018, 0.0, 0.396, 0.18, 0.18, 0.055);
const BOX_CUP = blenderBox(0.072, 0.0, 0.130, 0.145, 0.145, 0.155);
const BOX_ALL = blenderBox(0.0, 0.0, 0.20, 0.32, 0.23, 0.41);
/** generous capture envelope around the machine for R-mode magnetic cup/carafe snapping */
const BOX_SLOT = blenderBox(0.0, 0.0, 0.20, 0.44, 0.40, 0.56);
const SLOT_REACH = 2.6;

const COFFEE_COLOUR = 0x261208;
/** the first seconds of a brew are the beans being ground (foley.ts coffee_grind) */
const GRIND_S = 2.2;

type PartKind = 'hopper' | 'switch' | 'cup' | 'body';

/** one pre-allocated steam puff slot */
interface SteamPuff {
  readonly mesh: THREE.Mesh;
  readonly mat: THREE.MeshBasicMaterial;
  age: number;
  life: number;
  phase: number;
  driftX: number;
  driftZ: number;
  ox: number;
  oy: number;
  oz: number;
  riseH: number;
  peakAlpha: number;
}

/** the bag of coffee in the hands, if that is what they hold */
function bagIn(h: Held): ItemInstance | null {
  return h?.kind === 'item' && h.item.item === ND_COFFEE_PACK ? h.item : null;
}

/** true when the coffee maker has electrical power (vehicle/generator) or external heat (lit stove/fire) */
export function hasPowerOrHeat(ctx: GameContext | null, l: Loose): boolean {
  if (!ctx) return false;
  if (powerOf(ctx, l) === 'on') return true;
  const warmers = ctx.warmers;
  for (let i = 0; i < warmers.length; i++) {
    if (warmers[i](l.x, l.z) > 0) return true;
  }
  return false;
}

/** format all simultaneously missing brew prerequisites into a clear localized toast message */
function formatMissingBrewMsg(missing: readonly CoffeeMissing[], cup: ItemInstance | undefined, flat: boolean, lang: 'zh' | 'en'): string {
  const hasCoffee = missing.includes('coffee');
  const hasCup = missing.includes('cup');
  const hasFull = missing.includes('full');
  const hasPower = missing.includes('power');
  if (lang === 'en') {
    const cupEn = cup?.item === 'nd_mug' ? 'Mug' : 'Pot';
    if (missing.length === 1 && hasFull) return `${cupEn} is full`;
    if (missing.length === 1 && hasPower) return flat ? 'Cannot brew: battery low' : 'Cannot brew: needs power or heat';
    const segs: string[] = [];
    const lacks: string[] = [];
    if (hasCoffee) lacks.push('coffee beans');
    if (hasCup) lacks.push('pot');
    if (lacks.length) segs.push(`missing ${lacks.join(', ')}`);
    if (hasFull) segs.push(`${cupEn.toLowerCase()} is full`);
    if (hasPower) segs.push(flat ? 'battery low' : 'needs power or heat');
    return `Cannot brew: ${segs.join('; ')}`;
  }
  const cupZh = cup ? itemDef(cup.item).name.zh : '咖啡壶';
  if (missing.length === 1 && hasFull) return `${cupZh}已满`;
  if (missing.length === 1 && hasPower) return flat ? '无法煮咖啡：电瓶电量不足' : '无法煮咖啡：需要接通电源或靠近热源';
  const segs: string[] = [];
  const lacks: string[] = [];
  if (hasCoffee) lacks.push('咖啡豆');
  if (hasCup) lacks.push('咖啡壶');
  if (lacks.length) segs.push(`缺少${lacks.join('、')}`);
  if (hasFull) segs.push(`${cupZh}已满`);
  if (hasPower) segs.push(flat ? '电瓶电量不足' : '需要接通电源或靠近热源');
  return `无法煮咖啡：${segs.join('，')}`;
}

/** active NdCoffee instance for live card power/heat status lookup */
let activeCoffeeSys: NdCoffee | null = null;

registerItemCardLines({ item: ND_COFFEE_MACHINE }, (inst, card) => {
  const s = coffeeOf(inst);
  const broken = isBroken(inst);
  const dur = durabilityOf(inst);
  const leftPots = Math.ceil(dur * DURABILITY_SPECS.nd_coffee_machine.maxUnits - 1e-6);
  card.bars.push({
    label: '耐久',
    value: dur,
    max: 1,
    text: broken ? '已报废停机' : `${Math.round(dur * 100)}%（约 ${Math.max(0, leftPots)} 壶）`,
    tone: dur > 0.45 ? 'good' : dur > 0.2 ? 'mid' : 'bad',
  });
  const fill = Math.max(0, s.fill ?? 0);
  card.bars.push({
    label: '咖啡豆',
    value: fill,
    max: ND_COFFEE.bag,
    text: fill > 0.005 ? `${fill.toFixed(2)} / ${ND_COFFEE.bag.toFixed(1)} L` : '空的',
    tone: fill > 0.005 ? 'oil' : 'bad',
  });
  if (s.cup) card.rows.push({ value: itemDef(s.cup.item).name.zh, label: '杯座' });
  if (broken) {
    card.notes.push({ text: BROKEN_MSG_ZH, tone: 'warn' });
    return;
  }
  if (s.brew !== undefined) {
    card.notes.push({ text: `正在煮咖啡 (${ND_COFFEE.watts} W)`, tone: 'ok' });
    return;
  }
  if (s.pour !== undefined) {
    card.notes.push({ text: '正在出咖啡', tone: 'ok' });
    return;
  }
  const sys = activeCoffeeSys;
  const status = sys?.cardPowerStatus(inst.uid);
  if (status) card.notes.push(status);
});

class Part implements GarageDevice {
  readonly id: string;
  readonly secondaryOnly: boolean;
  readonly secondary: { readonly word: Text; use(): void } | null;
  constructor(
    private readonly m: Machine,
    readonly kind: PartKind,
    private readonly box: PartBox,
  ) {
    this.id = `nd-coffee:${m.l.uid}:${kind}`;
    this.secondaryOnly = kind === 'switch';
    if (kind === 'switch') {
      this.secondary = {
        get word(): Text {
          return m.sys.switchWord(m);
        },
        use: () => m.sys.pressSwitch(m),
      };
    } else {
      this.secondary = null;
    }
  }
  get loose(): Loose {
    return this.m.l;
  }
  get outline(): THREE.Object3D | undefined {
    if (this.kind === 'switch') return this.m.rocker ?? undefined;
    if (this.kind === 'hopper') return this.m.lid ?? undefined;
    if (this.kind === 'cup') return this.m.cup?.obj ?? undefined;
    return undefined;
  }
  get x(): number {
    return this.m.l.x;
  }
  get y(): number {
    return this.m.l.y + 0.2;
  }
  get z(): number {
    return this.m.l.z;
  }
  readonly radius = 0.3;
  get word(): Text {
    return this.m.sys.word(this.m, this.kind);
  }
  /** what it waits for (pressed: said), null: it does something */
  get why(): Text | null {
    return this.m.sys.why(this.m, this.kind);
  }
  get card(): ItemCard {
    return itemCardKept(this.m.item, itemNow(), this.m.sys.time);
  }
  /** the hopper with a bag in the hands: LMB held a second pours it in */
  get holdS(): number | undefined {
    if (isBroken(this.m.item)) return undefined;
    return this.kind === 'hopper' && bagIn(this.m.sys.held()) && takesBag(this.m.item) ? ND_COFFEE.pourS : undefined;
  }
  holding(p: number): void {
    this.m.pouring = p;
    this.m.pourAt = this.m.sys.time;
  }
  readonly alt = null;
  grabbable(): NonNullable<Held> | null {
    if (this.kind === 'switch' || working(this.m.item)) return null;
    return this.m.grabHeld;
  }
  grab(): boolean {
    if (this.kind === 'switch' || working(this.m.item)) return false;
    return this.m.sys.pickUp(this.m);
  }
  use(): void {
    this.m.sys.use(this.m, this.kind);
  }
  take(held: NonNullable<Held>): { ok: boolean; word: Text; keep?: boolean } | null {
    return this.m.sys.take(this.m, this.kind, held);
  }
  useWith(held: NonNullable<Held>): void {
    this.m.sys.useWith(this.m, held);
  }
  hit(ray: THREE.Ray, reach: number): number | null {
    const d = boxHit(this.m.l.obj, ray, this.box, reach);
    if (d === null) return null;
    if (this.kind === 'switch') return Math.max(0, d - 0.08);
    return this.kind === 'body' ? d + 0.08 : d;
  }
}

/** one coffee machine lying about or riding in a vehicle */
class Machine {
  readonly parts: Part[];
  readonly grabHeld: NonNullable<Held>;
  lidT = 0;
  rockT = 0;
  gaugeT = 0;
  /** the mark is on its hopper (its lid opens); a bag being poured in (the hold's progress, 0 none) */
  looked = false;
  pouring = 0;
  pourAt = -1;
  /** drawn: its lid, rocker, bean mound, gauge needle, the cup, the coffee in it, the stream, the lamp, steam pool */
  lid: THREE.Object3D | null = null;
  lidQ0 = new THREE.Quaternion();
  rocker: THREE.Object3D | null = null;
  rockQ0 = new THREE.Quaternion();
  beans: THREE.Object3D | null = null;
  needle: THREE.Object3D | null = null;
  cup: { uid: string; kind: string; obj: THREE.Object3D; model: Model | null } | null = null;
  level: THREE.Mesh | null = null;
  levelKind = '';
  stream: THREE.Mesh | null = null;
  glow: THREE.Mesh | null = null;
  bag: THREE.Mesh | null = null;
  steam: SteamPuff[] | null = null;
  steamTimer = 0;
  steamCursor = 0;
  steamSeed = 0;
  dressedFor: THREE.Object3D | null = null;
  readonly cupAt = new THREE.Vector3(0.068, 0.054, 0);
  readonly spoutAt = new THREE.Vector3(0.068, 0.212, 0);
  readonly lampAt = new THREE.Vector3(0.135, 0.3124, -0.064);
  readonly hopperAt = new THREE.Vector3(0.018, 0.388, 0);
  brewSound = 0;

  constructor(
    readonly sys: NdCoffee,
    readonly l: Loose,
  ) {
    this.grabHeld = { kind: 'item', item: l.item! };
    this.parts = [new Part(this, 'hopper', BOX_HOPPER), new Part(this, 'switch', BOX_SWITCH), new Part(this, 'cup', BOX_CUP), new Part(this, 'body', BOX_ALL)];
  }

  get item(): ItemInstance {
    return this.l.item!;
  }
}

const UP_Y = new THREE.Vector3(0, 1, 0);
const UP_Z = new THREE.Vector3(0, 0, 1);

export class NdCoffee implements System<GameContext>, InteractSource {
  readonly id = 'nd-coffee';
  readonly budget = { cpuMs: 0.2 };
  private ctx: GameContext | null = null;
  /** its own clock (s): the cards kept */
  time = 0;
  private readonly units = new Map<Loose, Machine>();
  private readonly list: Machine[] = [];
  private rev = -1;
  private readonly mats = new CarMaterials();
  private readonly q = new THREE.Quaternion();
  private readonly ray = new THREE.Ray();
  private readonly facing = new FaceTheHand();
  private brownMat: THREE.Material | null = null;
  private glowMat: THREE.MeshBasicMaterial | null = null;
  private streamGeo: THREE.CylinderGeometry | null = null;
  private bagGeo: THREE.CylinderGeometry | null = null;
  private glowGeo: THREE.SphereGeometry | null = null;
  private steamGeo: THREE.IcosahedronGeometry | null = null;
  private readonly cupSlot: SlotSource = { aim: (h, ray, reach) => this.slotAim(h, ray, reach) };
  private readonly slot: SlotAim = { dist: 0, pos: new THREE.Vector3(), q: new THREE.Quaternion(), yaw: 0, word: '放上咖啡机', put: () => this.dockCup() };
  private slotMachine: Machine | null = null;
  private slotHeld: NonNullable<Held> | null = null;
  private readonly slotV = new THREE.Vector3();
  private readonly slotP = new THREE.Vector3();

  init(ctx: GameContext): void {
    this.ctx = ctx;
    activeCoffeeSys = this;
    const slots = placeSlots(ctx);
    if (!slots.includes(this.cupSlot)) slots.push(this.cupSlot);
  }

  /** live power/heat status note for a loose coffee maker's item card */
  cardPowerStatus(uid: string): { text: string; tone: 'ok' | 'info' | 'warn' } | null {
    const ctx = this.ctx;
    if (!ctx) return null;
    for (let i = 0; i < this.list.length; i++) {
      const m = this.list[i];
      if (m.item.uid !== uid) continue;
      const pwr = powerOf(ctx, m.l);
      if (pwr === 'on') {
        const powerSys = ctx.systems.get('power') as { statusOf?: Map<string, { text: string; tone: 'ok' | 'info' | 'warn' }> } | undefined;
        const st = powerSys?.statusOf?.get(uid);
        return st ? { text: st.text, tone: st.tone } : { text: `已通电 (${ND_COFFEE.watts} W)`, tone: 'ok' };
      }
      if (hasPowerOrHeat(ctx, m.l)) return { text: '借炉火加热中', tone: 'ok' };
      if (pwr === 'flat') return { text: '电瓶留有 20% 打火保护', tone: 'warn' };
      return { text: '未通电 · 需车内、12 m 内发电机或炉火', tone: 'warn' };
    }
    return null;
  }

  /** what is in the hands now */
  held(): Held {
    return this.ctx?.player.held ?? null;
  }

  private refresh(ctx: GameContext): void {
    const loose = ctx.loose;
    if (loose.rev === this.rev) return;
    this.rev = loose.rev;
    const seen = new Set<Loose>();
    for (const l of loose.list) {
      if (l.item?.item !== ND_COFFEE_MACHINE) continue;
      seen.add(l);
      l.device = true;
      if (!this.units.has(l)) {
        if (!l.resting) this.facing.face(l, this.time);
        const m = new Machine(this, l);
        this.units.set(l, m);
        this.list.push(m);
        loose.keepApart(l.uid, true);
      }
    }
    for (const m of [...this.list]) if (!seen.has(m.l)) this.forget(m);
  }

  private forget(m: Machine): void {
    this.ctx?.loose.keepApart(m.l.uid, false);
    m.cup?.obj.removeFromParent();
    if (m.level) {
      m.level.removeFromParent();
      m.level.geometry.dispose();
      m.level = null;
    }
    m.stream?.removeFromParent();
    m.glow?.removeFromParent();
    m.bag?.removeFromParent();
    if (m.steam) {
      for (let i = 0; i < m.steam.length; i++) {
        m.steam[i].mesh.removeFromParent();
        m.steam[i].mat.dispose();
      }
      m.steam = null;
    }
    this.mats.drop(`nd-coffee:cup:${m.l.uid}`);
    this.units.delete(m.l);
    const idx = this.list.indexOf(m);
    if (idx >= 0) this.list.splice(idx, 1);
  }

  // ------------------------------------------------------------------ what LMB & E do

  switchWord(m: Machine): Text {
    if (isBroken(m.item)) return WORD_SWITCH_BROKEN;
    return working(m.item) ? WORD_BREWING : WORD_BREW;
  }

  private busyWhy(it: ItemInstance): Text {
    const s = coffeeOf(it);
    if (s.pour !== undefined) return WHY_POURING;
    return (s.brew ?? 0) < GRIND_S ? WHY_GRINDING : WHY_BREWING;
  }

  word(m: Machine, kind: PartKind): Text {
    const s = coffeeOf(m.item);
    if (isBroken(m.item)) {
      if (kind === 'cup' && s.cup) {
        if (s.cup.item === 'coffee_pot') return WORD_TAKE_POT;
        if (s.cup.item === 'nd_mug') return WORD_TAKE_MUG;
        return T(`拿起 <b>${itemDef(s.cup.item).name.zh}</b>`, 'Take cup');
      }
      if (kind === 'switch') return WORD_SWITCH_BROKEN;
      return WORD_BROKEN;
    }
    if (kind === 'hopper') return WORD_POUR_BEANS;
    if (kind === 'cup') {
      if (!s.cup) return WORD_PLACE_CUP_EMPTY;
      if (s.cup.item === 'coffee_pot') return WORD_TAKE_POT;
      if (s.cup.item === 'nd_mug') return WORD_TAKE_MUG;
      return T(`拿起 <b>${itemDef(s.cup.item).name.zh}</b>`, 'Take cup');
    }
    if (kind === 'switch') return this.switchWord(m);
    return WORD_USE_SWITCH;
  }

  /** what a part waits for, pressed now (null: it does something) — docs/V3/plan/prompts.md §五 */
  why(m: Machine, kind: PartKind): Text | null {
    const it = m.item;
    const s = coffeeOf(it);
    if (kind === 'switch') return null;
    if (isBroken(it)) {
      if (kind === 'cup' && s.cup) return null;
      return WHY_BROKEN;
    }
    if (kind === 'hopper') {
      if (working(it)) return this.busyWhy(it);
      if (bagIn(this.held())) return takesBag(it) ? null : WHY_FULL;
      return WHY_NEED_BEANS;
    }
    if (kind === 'cup') {
      if (working(it)) return this.busyWhy(it);
      if (s.cup) return null;
      return WHY_NEED_CUP;
    }
    // body: never starts brew on LMB; idle body allows pickup or docking held cup via take()
    return working(it) ? this.busyWhy(it) : WHY_USE_SWITCH;
  }

  /** Dedicated E-key forehead red switch: always clicks, reports ALL missing prerequisites via toast, or starts brew */
  pressSwitch(m: Machine): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const it = m.item;
    const lang = ctx.ui.lang ?? 'zh';
    if (isBroken(it)) {
      blip('fail', 0.8);
      ctx.sound('no_power', 0.6);
      ctx.ui.say(lang === 'en' ? BROKEN_MSG_EN : BROKEN_MSG_ZH, 3.2);
      return;
    }
    blip('click', 0.8);
    if (working(it)) {
      const s = coffeeOf(it);
      const msg =
        s.pour !== undefined
          ? lang === 'en'
            ? 'Pouring coffee, please wait'
            : '正在出咖啡，请稍候'
          : (s.brew ?? 0) < GRIND_S
            ? lang === 'en'
              ? 'Grinding beans, please wait'
              : '正在磨豆，请稍候'
            : lang === 'en'
              ? 'Brewing coffee, please wait'
              : '正在煮咖啡，请稍候';
      ctx.ui.say(msg, 1.8);
      return;
    }
    const powered = hasPowerOrHeat(ctx, m.l);
    const missing = coffeeMissingList(it, powered);
    if (missing.length > 0) {
      const flat = powerOf(ctx, m.l) === 'flat';
      ctx.ui.say(formatMissingBrewMsg(missing, coffeeOf(it).cup, flat, lang), 2.4);
      return;
    }
    if (!startBrew(it, powered)) return;
    ctx.sound('coffee_grind', 0.9);
    ctx.loose.touch(m.l);
  }

  pickUp(m: Machine): boolean {
    const ctx = this.ctx;
    if (!ctx || working(m.item)) return false;
    return ctx.player.takeLoose(m.l);
  }

  use(m: Machine, kind: PartKind): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const it = m.item;
    const s = coffeeOf(it);
    if (kind === 'hopper') {
      if (isBroken(it)) return;
      // LMB held a second with a bag in the hands: in it goes, the hopper full, the bag gone
      const bag = bagIn(this.held());
      if (!bag || !pourBag(it)) return;
      const p = ctx.player;
      const i = p.slots.findIndex((h) => h?.kind === 'item' && h.item === bag);
      if (i >= 0) p.slots[i] = null;
      ctx.sound('wrapper', 0.5);
      ctx.loose.touch(m.l);
      return;
    }
    if (kind === 'cup') {
      if (!s.cup || working(it)) return;
      const cup = takeCup(it);
      if (!cup) return;
      const h = { kind: 'item' as const, item: cup };
      const p = ctx.player;
      if (p.receive(h) > 0) {
        putCup(it, cup);
        return void ctx.player.flashWhy('手满了');
      }
      const at = p.slots.indexOf(h);
      if (at >= 0) p.sel = at;
      ctx.sound('pickup', 0.4);
      ctx.loose.touch(m.l);
      return;
    }
    // switch (E-only via secondary) and body (pickup/dock only): LMB never starts brewing
  }

  take(m: Machine, kind: PartKind, held: NonNullable<Held>): { ok: boolean; word: Text; keep?: boolean } | null {
    // Switch and hopper never dock cups; broken machines refuse docking new cups; water pouring is removed.
    if (kind !== 'cup' && kind !== 'body') return null;
    if (isBroken(m.item) || working(m.item) || coffeeOf(m.item).cup) return null;
    if (held.kind !== 'item' || !isCup(held.item)) return null;
    if (itemCoolantRatio(held.item) > 1e-4) return TAKE_COOLANT;
    if ((held.item.litres ?? 0) > 1e-4 && held.item.state?.liquid && held.item.state.liquid !== 'coffee') return TAKE_OTHER_LIQ;
    if (held.item.item === 'coffee_pot') return TAKE_PLACE_POT;
    if (held.item.item === 'nd_mug') return TAKE_PLACE_MUG;
    return TAKE_PLACE_CUP;
  }

  useWith(m: Machine, held: NonNullable<Held>): void {
    const ctx = this.ctx;
    if (!ctx || held.kind !== 'item' || !isCup(held.item) || isBroken(m.item) || working(m.item)) return;
    if (!putCup(m.item, held.item)) {
      const p = ctx.player;
      if (!p.slots.includes(held)) p.receive(held);
      return;
    }
    const p = ctx.player;
    const idx = p.slots.indexOf(held);
    if (idx >= 0) p.slots[idx] = null;
    ctx.sound('putdown', 0.4);
    ctx.loose.touch(m.l);
  }

  /** R-mode magnetic snap for coffee pots and mugs aiming near an empty, idle coffee maker */
  private slotAim(h: NonNullable<Held>, ray: THREE.Ray, reach: number): SlotAim | null {
    this.slotMachine = null;
    this.slotHeld = null;
    if (!this.ctx || h.kind !== 'item' || !isCup(h.item)) return null;
    if (itemCoolantRatio(h.item) > 1e-4) return null;
    if ((h.item.litres ?? 0) > 1e-4 && h.item.state?.liquid && h.item.state.liquid !== 'coffee') return null;
    const far = Math.min(reach, SLOT_REACH);
    let best: Machine | null = null;
    let bestProx = Infinity;
    let bestDist = Infinity;
    for (let i = 0; i < this.list.length; i++) {
      const m = this.list[i];
      if (m.l.shut || isBroken(m.item)) continue;
      const s = coffeeOf(m.item);
      if (s.cup || working(m.item)) continue;
      m.l.obj.updateWorldMatrix(true, true);
      const cp = this.slotP.copy(m.cupAt).applyMatrix4(m.l.obj.matrixWorld);
      const along = this.slotV.copy(cp).sub(ray.origin).dot(ray.direction);
      if (along < 0 || along > far + 0.25) continue;
      const prox = ray.distanceToPoint(cp);
      const d = boxHit(m.l.obj, ray, BOX_SLOT, far);
      if (d === null && prox > 0.24) continue;
      const dist = d ?? Math.min(far, along);
      if (prox < bestProx - 1e-4 || (prox < bestProx + 1e-4 && dist < bestDist)) {
        bestProx = prox;
        bestDist = dist;
        best = m;
      }
    }
    if (!best) return null;
    const obj = best.l.obj;
    const s = this.slot;
    s.pos.copy(best.cupAt).applyMatrix4(obj.matrixWorld);
    obj.getWorldQuaternion(s.q);
    this.slotV.set(1, 0, 0).applyQuaternion(s.q);
    s.yaw = Math.atan2(this.slotV.z, this.slotV.x);
    s.dist = bestDist;
    s.word = '放上咖啡机';
    this.slotMachine = best;
    this.slotHeld = h;
    return s;
  }

  private dockCup(): boolean {
    const ctx = this.ctx;
    const m = this.slotMachine;
    const h = this.slotHeld;
    if (!ctx || !m || !h || h.kind !== 'item' || isBroken(m.item) || working(m.item)) return false;
    if (!putCup(m.item, h.item)) return false;
    const p = ctx.player;
    const i = p.slots.indexOf(h);
    if (i >= 0) p.slots[i] = null;
    ctx.sound('putdown', 0.4);
    ctx.loose.touch(m.l);
    this.slotMachine = null;
    this.slotHeld = null;
    return true;
  }

  // ------------------------------------------------------------------ the frame

  step(dt: number, ctx: GameContext): void {
    this.time += dt;
    this.refresh(ctx);
    const wearK = wearKOf(ctx);
    for (let i = 0; i < this.list.length; i++) {
      const m = this.list[i];
      const it = m.item;
      if (isBroken(it)) {
        if (working(it)) {
          abortBrew(it);
          if (it.state?.ndCoffee?.pour !== undefined) delete it.state.ndCoffee.pour;
          ctx.loose.touch(m.l);
        }
        continue;
      }
      if (!working(it)) continue;
      const powered = hasPowerOrHeat(ctx, m.l);
      const r = coffeeStep(it, dt, powered);
      const near = this.near2(m) < 64;
      if (r.stopped) {
        ctx.loose.touch(m.l);
        if (near) {
          ctx.sound('power_off', 0.5);
          ctx.player.flashWhy(powerOf(ctx, m.l) === 'flat' ? '没电了' : '未通电');
        }
        continue;
      }
      const st = coffeeOf(it);
      // continuous bubbling glugs while brewing after the beans finish grinding, and steady pouring sound while flowing into the cup
      if (st.brew !== undefined && st.brew >= GRIND_S && near) {
        if ((st.brew - GRIND_S) % 0.85 < 0.45) ctx.sound('glug', 0.25);
      }
      if ((st.pour !== undefined || r.poured) && near) ctx.sound('pour_water');
      if (r.done) {
        // Each completed brew pot drains (1 / 18) * wearK; at 0 enters unrepairable broken:true shutdown preserving model & docked cup
        const drain = drainDurability(it, 1 / DURABILITY_SPECS.nd_coffee_machine.maxUnits, wearK);
        ctx.loose.touch(m.l);
        if (drain.depletedNow || isBroken(it)) {
          ctx.emitSparks?.(m.l.x, m.l.y + 0.25, m.l.z, 0, 0.9, 0, 1.5, 10, 'spark');
          if (near) {
            ctx.sound('power_off', 0.85);
            ctx.sound('tool_worn', 0.8);
            ctx.ui.say(ctx.ui.lang === 'en' ? BROKEN_MSG_EN : BROKEN_MSG_ZH, 3.6);
          }
        } else {
          const c = coffeeOf(it).cup;
          if (near) {
            ctx.sound('clean_ding', 0.5);
            if (c) ctx.ui.say(ctx.ui.lang === 'en' ? 'Coffee is ready' : '咖啡好了', 2.2);
          }
        }
      }
    }
  }

  private near2(m: Machine): number {
    const ctx = this.ctx!;
    const w = ctx.player.walker;
    return (m.l.x - w.x) ** 2 + (m.l.z - w.z) ** 2;
  }

  lateUpdate(dt: number, ctx: GameContext): void {
    this.refresh(ctx);
    const hh = ctx.player.held;
    if (!ctx.player.placer?.placing) {
      this.facing.saw(hh?.kind === 'item' && hh.item.item === ND_COFFEE_MACHINE ? hh.item.uid : '', this.time);
    }
    // (the line of sight, render space: a hopper looked at opens its lid, as Nomad Drive's does on hover)
    const p = ctx.player;
    const o = ctx.core.origin;
    this.ray.origin.set(p.eye.x - o.x, p.eye.y - o.y, p.eye.z - o.z);
    this.ray.direction.set(p.dir.x, p.dir.y, p.dir.z).normalize();
    const onFoot = !ctx.seated;
    for (let i = 0; i < this.list.length; i++) {
      const m = this.list[i];
      m.looked = onFoot && (m.l.x - p.eye.x) ** 2 + (m.l.z - p.eye.z) ** 2 < 9 && boxHit(m.l.obj, this.ray, BOX_HOPPER, 2.6) !== null;
      this.draw(m, dt);
    }
  }

  /** pre-allocate a reusable 16-puff steam pool on an active machine (once, zero per-frame allocations) */
  private ensureSteam(m: Machine, g: THREE.Group): SteamPuff[] {
    if (m.steam) return m.steam;
    this.steamGeo ??= new THREE.IcosahedronGeometry(0.012, 1);
    const pool: SteamPuff[] = new Array(STEAM_COUNT);
    for (let i = 0; i < STEAM_COUNT; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xfaf7f0,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        fog: true,
      });
      const mesh = new THREE.Mesh(this.steamGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 2;
      mesh.userData.noOutline = true;
      g.add(mesh);
      pool[i] = { mesh, mat, age: 1, life: 1, phase: 0, driftX: 0, driftZ: 0, ox: 0, oy: 0, oz: 0, riseH: 0.24, peakAlpha: 0.38 };
    }
    m.steam = pool;
    return pool;
  }

  /** update pooled curling white steam puffs rising from M_spout / docked hot cup mouth (zero allocations) */
  private stepSteam(m: Machine, g: THREE.Group, dt: number, activeWork: boolean, pouring: boolean, cup: ItemInstance | null): void {
    const hasHotCup = !!cup && (cup.litres ?? 0) > 0.01 && (!cup.state?.liquid || cup.state.liquid === 'coffee');
    const near = !this.ctx || this.near2(m) < 144;
    const emit = !m.l.shut && near && (activeWork || hasHotCup);
    if (!emit && !m.steam) return;
    const pool = emit ? this.ensureSteam(m, g) : m.steam!;
    if (emit) {
      const interval = activeWork ? 0.09 : 0.18;
      m.steamTimer += dt;
      if (m.steamTimer >= interval) {
        m.steamTimer -= interval;
        if (m.steamTimer > interval) m.steamTimer = 0;
        const slot = pool[m.steamCursor];
        m.steamCursor = (m.steamCursor + 1) % STEAM_COUNT;
        const seq = ++m.steamSeed;
        // deterministic low-cost pseudo-random phase & lateral drift
        const h1 = Math.sin(seq * 12.9898 + 0.7) * 43758.5453;
        const r1 = h1 - Math.floor(h1);
        const h2 = Math.sin(seq * 78.233 + 1.9) * 19341.2317;
        const r2 = h2 - Math.floor(h2);
        const fromCup = (!activeWork || (pouring && (seq & 1) === 0)) && hasHotCup;
        // Curl outward in +X from beneath the overhanging brew head (front forehead sits at x ≈ 0.135)
        // so steam escapes past the spout/carafe rim cleanly instead of rising inside the solid head.
        if (fromCup) {
          const mouthY = cup!.item === 'coffee_pot' ? 0.132 : 0.088;
          slot.ox = m.cupAt.x + 0.05 + (r1 - 0.5) * 0.024;
          slot.oy = m.cupAt.y + mouthY;
          slot.oz = m.cupAt.z + (r2 - 0.5) * 0.028;
          slot.riseH = activeWork ? 0.25 : 0.20;
          slot.life = activeWork ? 1.35 : 1.55;
          slot.peakAlpha = activeWork ? 0.40 : 0.26;
        } else {
          slot.ox = m.spoutAt.x + 0.055 + (r1 - 0.5) * 0.020;
          slot.oy = m.spoutAt.y - 0.015;
          slot.oz = m.spoutAt.z + (r2 - 0.5) * 0.026;
          slot.riseH = 0.26;
          slot.life = 1.25;
          slot.peakAlpha = 0.42;
        }
        slot.age = 0;
        slot.phase = r1 * Math.PI * 2;
        slot.driftX = 0.065 + r1 * 0.04;
        slot.driftZ = (r2 - 0.5) * 0.045;
      }
    }
    for (let i = 0; i < STEAM_COUNT; i++) {
      const p = pool[i];
      if (p.age >= p.life) {
        if (p.mesh.visible) p.mesh.visible = false;
        continue;
      }
      p.age += dt;
      if (p.age >= p.life || !near) {
        p.age = p.life;
        p.mesh.visible = false;
        continue;
      }
      const u = p.age / p.life;
      const out = Math.sqrt(u);
      const swirl = 0.02 * u * (0.4 + 0.6 * u);
      p.mesh.position.set(
        p.ox + Math.sin(p.age * 3.8 + p.phase) * swirl + p.driftX * out,
        p.oy + u * p.riseH,
        p.oz + Math.cos(p.age * 3.2 + p.phase * 1.3) * swirl + p.driftZ * u,
      );
      const sc = 0.48 + 1.45 * out;
      p.mesh.scale.set(sc * 1.05, sc * 0.9, sc * 1.05);
      const fade = u < 0.16 ? u / 0.16 : (1 - u) / 0.84;
      p.mat.opacity = p.peakAlpha * fade;
      p.mesh.visible = true;
    }
  }

  /** its lid, beans, gauge needle, rocker, docked cup & coffee, stream, lamp, and curling steam */
  private draw(m: Machine, dt: number): void {
    const model = modelOf(m.l);
    if (model && m.dressedFor !== model) {
      m.dressedFor = model;
      m.lid = model.getObjectByName('LID') ?? null;
      if (m.lid) m.lidQ0.copy(m.lid.quaternion);
      m.rocker = model.getObjectByName('BUTTON_power') ?? null;
      if (m.rocker) m.rockQ0.copy(m.rocker.quaternion);
      m.beans = model.getObjectByName('BEANS') ?? null;
      m.needle = model.getObjectByName('N_gauge') ?? null;
      m.cupAt.copy(markerOf(model, 'M_cup', m.cupAt));
      m.spoutAt.copy(markerOf(model, 'M_spout', m.spoutAt));
      m.lampAt.copy(markerOf(model, 'M_lamp', m.lampAt));
      m.hopperAt.copy(markerOf(model, 'M_hopper', m.hopperAt));
    }
    const it = m.item;
    const s = coffeeOf(it);
    const broken = isBroken(it);
    const activeWork = !broken && working(it);
    // the lid: open while the hopper is looked at (and while a bag goes in), shut when broken
    const bagging = !broken && this.time - m.pourAt < 0.12;
    const want = !broken && (m.looked || bagging) ? 1 : 0;
    if (m.lidT !== want) m.lidT = want > m.lidT ? Math.min(1, m.lidT + dt / LID_S) : Math.max(0, m.lidT - dt / LID_S);
    if (m.lid) {
      const k = m.lidT * m.lidT * (3 - 2 * m.lidT);
      this.q.setFromAxisAngle(UP_Z, LID_OPEN * k);
      m.lid.quaternion.copy(m.lidQ0).multiply(this.q);
    }
    // the dark-roasted bean mound inside the hopper: scales cleanly from hopper floor with fill
    if (m.beans) {
      const fill = Math.max(0, s.fill ?? 0);
      const frac = Math.min(1, fill / ND_COFFEE.bag);
      m.beans.visible = fill > 0.001;
      m.beans.scale.y = 0.25 + 0.75 * frac;
    }
    // the analog temp/pressure dial pointer: sweeps clockwise up to 0.85..0.95 during brew/pour and cools smoothly to 0
    let wantGauge = 0;
    if (s.pour !== undefined) {
      wantGauge = 0.92 + 0.025 * Math.sin(this.time * 9);
    } else if (s.brew !== undefined) {
      const p = Math.min(1, Math.max(0, s.brew / ND_COFFEE.brewS));
      wantGauge = 0.16 + 0.74 * p + (p > 0.3 ? 0.02 * Math.sin(this.time * 11) : 0);
    }
    if (wantGauge > m.gaugeT) {
      m.gaugeT = Math.min(wantGauge, m.gaugeT + dt * 0.65);
    } else if (wantGauge < m.gaugeT) {
      m.gaugeT = Math.max(wantGauge, m.gaugeT - dt * (activeWork ? 0.65 : 0.18));
    }
    if (m.needle) {
      m.needle.rotation.x = -m.gaugeT * GAUGE_SWEEP;
    }
    // the prominent red forehead rocker switch: rocks cleanly between O (off) and I (pressed IN while working)
    const wantRock = activeWork ? 1 : 0;
    if (m.rockT !== wantRock) {
      m.rockT = wantRock > m.rockT ? Math.min(1, m.rockT + dt / 0.08) : Math.max(0, m.rockT - dt / 0.08);
    }
    if (m.rocker) {
      const ang = 0.09 - 0.31 * m.rockT;
      this.q.setFromAxisAngle(UP_Y, ang);
      m.rocker.quaternion.copy(m.rockQ0).multiply(this.q);
    }
    const g = extraOf(m.l);
    this.brownMat ??= surfaceMaterial({ color: COFFEE_COLOUR, spec: 0.12, side: THREE.DoubleSide, cabin: true });
    this.glowMat ??= new THREE.MeshBasicMaterial({ color: 0xff6e24, toneMapped: false });
    // the cup under the spout
    const cup = s.cup ?? null;
    if (!cup && m.cup) {
      m.cup.obj.removeFromParent();
      m.cup = null;
    }
    if (cup && (!m.cup || m.cup.uid !== cup.uid || m.cup.kind !== cup.item)) {
      m.cup?.obj.removeFromParent();
      const holder = new THREE.Group();
      holder.position.copy(m.cupAt);
      g.add(holder);
      const entry = { uid: cup.uid, kind: cup.item, obj: holder as THREE.Object3D, model: null as Model | null };
      m.cup = entry;
      const look = this.mats.look(`nd-coffee:cup:${m.l.uid}`, itemPaint(cup));
      void itemGlb(itemDef(cup.item).model)
        .then((md) => {
          if (!md || m.cup !== entry) return;
          const c = cloneModel(md);
          applyMaterials(c, look);
          holder.add(c);
          entry.model = md;
        })
        .catch(() => {});
    }
    if (m.cup) {
      m.cup.obj.updateMatrixWorld(true);
      const owner = `nd-coffee:cup:${m.l.uid}`;
      this.mats.setFrameOf(owner, m.cup.obj.matrixWorld);
      if (this.ctx) this.mats.lookOf(owner)?.setCabinLamp(this.ctx.loose.cabinLampOf(m.l.riding?.on ?? null));
    }
    // the coffee inside the cup/carafe: full dark liquid column for glass coffee_pot, level disc for opaque mug
    if (cup && m.cup?.model) {
      const b = m.cup.model.box;
      const d = itemDef(cup.item).drink!;
      const k = Math.min(1, (cup.litres ?? 0) / d.litres);
      const isGlassPot = cup.item === 'coffee_pot';
      if (!m.level || m.levelKind !== cup.item) {
        if (m.level) {
          m.level.removeFromParent();
          m.level.geometry.dispose();
        }
        const geo = isGlassPot
          ? new THREE.CylinderGeometry(0.055, 0.054, 1, 20).translate(0, 0.5, 0)
          : new THREE.CircleGeometry(Math.max(0.01, Math.min(Math.min(b.max.x - b.min.x, b.max.z - b.min.z) * 0.44, 0.039)), 20).rotateX(-Math.PI / 2);
        m.level = new THREE.Mesh(geo, this.brownMat);
        m.levelKind = cup.item;
        g.add(m.level);
      }
      m.level.visible = k > 0.005;
      if (isGlassPot) {
        m.level.position.set(m.cupAt.x, m.cupAt.y + 0.008, m.cupAt.z);
        m.level.scale.set(1, Math.max(0.004, k * 0.088), 1);
      } else {
        m.level.scale.set(1, 1, 1);
        m.level.position.set(m.cupAt.x, m.cupAt.y + b.min.y + 0.009 + (b.max.y - b.min.y - 0.015) * k * 0.9, m.cupAt.z);
      }
    } else if (m.level) m.level.visible = false;
    // the stream while it pours
    const pouring = s.pour !== undefined;
    if (pouring && !m.stream) {
      this.streamGeo ??= new THREE.CylinderGeometry(0.0035, 0.0045, 1, 6, 1, true).translate(0, -0.5, 0);
      m.stream = new THREE.Mesh(this.streamGeo, this.brownMat);
      m.stream.userData.noOutline = true;
      g.add(m.stream);
    }
    if (m.stream) {
      m.stream.visible = pouring;
      if (pouring) {
        const surfY = m.level?.visible ? (m.levelKind === 'coffee_pot' ? m.level.position.y + m.level.scale.y : m.level.position.y) : m.cupAt.y + 0.01;
        const len = Math.max(0.01, m.spoutAt.y - surfY);
        m.stream.position.copy(m.spoutAt);
        m.stream.scale.set(1, len, 1);
      }
    }
    // the bag poured in: a stream of grounds into the hopper for its second
    if (bagging && !m.bag) {
      this.bagGeo ??= new THREE.CylinderGeometry(0.008, 0.014, 0.12, 6, 1, true).translate(0, 0.06, 0);
      m.bag = new THREE.Mesh(this.bagGeo, this.brownMat);
      m.bag.userData.noOutline = true;
      g.add(m.bag);
    }
    if (m.bag) {
      m.bag.visible = bagging;
      m.bag.position.copy(m.hopperAt);
    }
    // the glowing amber/red LED at M_lamp while it works
    if (!m.glow) {
      this.glowGeo ??= new THREE.SphereGeometry(0.0075, 10, 6);
      m.glow = new THREE.Mesh(this.glowGeo, this.glowMat);
      m.glow.userData.noOutline = true;
      g.add(m.glow);
    }
    m.glow.visible = activeWork;
    if (activeWork) {
      m.glow.position.copy(m.lampAt);
      const pulse = 0.95 + 0.12 * Math.sin(this.time * 8);
      m.glow.scale.setScalar(pulse);
    }
    // curling white steam puffs while working or while a docked pot/mug holds hot coffee
    this.stepSteam(m, g, dt, activeWork, pouring, cup);
  }

  // ------------------------------------------------------------------ what the mark finds

  near(at: PlanPoint, r: number, out: GarageDevice[]): void {
    for (let i = 0; i < this.list.length; i++) {
      const m = this.list[i];
      if (m.l.shut) continue;
      const dx = m.l.x - at.x;
      const dz = m.l.z - at.z;
      if (dx * dx + dz * dz > (r + 0.5) ** 2) continue;
      for (let j = 0; j < m.parts.length; j++) out.push(m.parts[j]);
    }
  }

  telemetry(): Record<string, unknown> {
    return {
      machines: this.list.map((m) => {
        const s = coffeeOf(m.item);
        return {
          uid: m.l.uid,
          looked: m.looked,
          fill: s.fill ?? 0,
          cup: s.cup ? { item: s.cup.item, litres: s.cup.litres ?? 0, room: cupRoom(s.cup) } : null,
          brew: s.brew ?? null,
          pour: s.pour ?? null,
          lack: coffeeLack(m.item, hasPowerOrHeat(this.ctx, m.l)),
        };
      }),
    };
  }

  readonly harness = {
    /** the machines lying about: uid, where */
    machines: (): { uid: string; x: number; y: number; z: number }[] => this.list.map((m) => ({ uid: m.l.uid, x: m.l.x, y: m.l.y, z: m.l.z })),
    /** a part's device id (for __rt.useDevice) */
    part: (uid: string, kind: PartKind): string => `nd-coffee:${uid}:${kind}`,
    /** whether the mark has a machine's hopper (its lid open) */
    looked: (uid: string): boolean => !!this.list.find((x) => x.l.uid === uid)?.looked,
    /** where a part of a machine is (world), and the side its front faces (rad from +x towards +z) */
    partAt: (uid: string, kind: PartKind): { x: number; y: number; z: number; from: number } | null => {
      const m = this.list.find((x) => x.l.uid === uid);
      if (!m || !this.ctx) return null;
      const b = { hopper: BOX_HOPPER, switch: BOX_SWITCH, cup: BOX_CUP, body: BOX_ALL }[kind];
      m.l.obj.updateWorldMatrix(true, false);
      const v = new THREE.Vector3((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2).applyMatrix4(m.l.obj.matrixWorld);
      const f = new THREE.Vector3(1, 0, 0).transformDirection(m.l.obj.matrixWorld);
      const o = this.ctx.core.origin;
      return { x: v.x + o.x, y: v.y + o.y, z: v.z + o.z, from: Math.atan2(f.z, f.x) };
    },
  };

  dispose(): void {
    if (activeCoffeeSys === this) activeCoffeeSys = null;
    if (this.ctx) {
      const slots = placeSlots(this.ctx);
      const i = slots.indexOf(this.cupSlot);
      if (i >= 0) slots.splice(i, 1);
    }
    this.slotMachine = null;
    this.slotHeld = null;
    for (const m of [...this.list]) this.forget(m);
    this.mats.dispose();
    this.brownMat?.dispose();
    this.glowMat?.dispose();
    this.streamGeo?.dispose();
    this.bagGeo?.dispose();
    this.glowGeo?.dispose();
    this.steamGeo?.dispose();
  }
}
