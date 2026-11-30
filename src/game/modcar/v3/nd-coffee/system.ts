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
import { itemDef, itemPaint, type ItemInstance } from '../../../../core/modcar/items';
import type { Text } from '../../../../core/modcar/types';
import { addCoffeeWater, coffeeLack, coffeeOf, coffeeStep, coffeeWaterOf, coffeeWaterRoom, cupRoom, isCup, ND_COFFEE, pourBag, putCup, startBrew, takeCup, takesBag, working } from '../../../../core/v3/nd/coffee';
import { ND_COFFEE_MACHINE, ND_COFFEE_PACK } from '../../../../core/v3/nd/items';
import { itemCoolantRatio, nonWaterToolWhy } from '../../../../core/v3/nd/water';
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
import { heldVessel } from '../../nd/vessel';
import { placeSlots, type SlotAim, type SlotSource } from '../nd-place/slots';

const T = (zh: string, en: string): Text => ({ zh, en });

/** how far its lid opens (rad, about the model's z: its front edge up — Nomad Drive's 100°), how quickly (s) */
const LID_OPEN = (100 * Math.PI) / 180;
const LID_S = 0.35;

/** its parts' boxes in the model's frame (tools/blender/items/nd_things.py nd_coffee_machine) */
const BOX_HOPPER = blenderBox(-0.04, 0.0, 0.398, 0.15, 0.19, 0.05);
const BOX_SWITCH = blenderBox(0.024, 0.066, 0.15, 0.04, 0.05, 0.05);
const BOX_CUP = blenderBox(0.082, 0.0, 0.12, 0.1, 0.08, 0.12);
const BOX_ALL = blenderBox(0.0, 0.0, 0.21, 0.28, 0.25, 0.42);
/** generous capture envelope around the machine for R-mode magnetic cup/carafe snapping */
const BOX_SLOT = blenderBox(0.0, 0.0, 0.21, 0.44, 0.40, 0.56);
const SLOT_REACH = 2.6;

const COFFEE_COLOUR = 0x261208;
/** the first seconds of a brew are the beans being ground (foley.ts coffee_grind) */
const GRIND_S = 2.2;

type PartKind = 'hopper' | 'switch' | 'cup' | 'body';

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

/** active NdCoffee instance for live card power/heat status lookup */
let activeCoffeeSys: NdCoffee | null = null;

registerItemCardLines({ item: ND_COFFEE_MACHINE }, (inst, card) => {
  const s = coffeeOf(inst);
  const fill = Math.max(0, s.fill ?? 0);
  const water = coffeeWaterOf(inst);
  card.bars.push({
    label: '咖啡豆',
    value: fill,
    max: ND_COFFEE.bag,
    text: fill > 0.005 ? `${fill.toFixed(2)} / ${ND_COFFEE.bag.toFixed(1)} L` : '空的',
    tone: fill > 0.005 ? 'oil' : 'bad',
  });
  card.bars.push({
    label: '清水箱',
    value: water,
    max: ND_COFFEE.waterMax,
    text: water > 0.005 ? `${water.toFixed(2)} / ${ND_COFFEE.waterMax.toFixed(1)} L` : '缺水',
    tone: water > 0.005 ? 'water' : 'bad',
  });
  if (s.cup) card.rows.push({ value: itemDef(s.cup.item).name.zh, label: '杯座' });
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
  constructor(
    private readonly m: Machine,
    readonly kind: PartKind,
    private readonly box: PartBox,
  ) {
    this.id = `nd-coffee:${m.l.uid}:${kind}`;
  }
  get loose(): Loose {
    return this.m.l;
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
  /** the hopper with a bag in the hands: E held a second pours it in */
  get holdS(): number | undefined {
    return this.kind === 'hopper' && bagIn(this.m.sys.held()) && takesBag(this.m.item) ? ND_COFFEE.pourS : undefined;
  }
  holding(p: number): void {
    this.m.pouring = p;
    this.m.pourAt = this.m.sys.time;
  }
  readonly alt = null;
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
    // (the whole machine only where none of its parts is: a little further than they are)
    return d === null ? null : this.kind === 'body' ? d + 0.08 : d;
  }
}

/** one coffee machine lying about or riding in a vehicle */
class Machine {
  readonly parts: Part[];
  lidT = 0;
  /** the mark is on its hopper (its lid opens); a bag being poured in (the hold's progress, 0 none) */
  looked = false;
  pouring = 0;
  pourAt = -1;
  /** drawn: its lid and rocker, the cup, the coffee in it, the stream, the lamp */
  lid: THREE.Object3D | null = null;
  lidQ0 = new THREE.Quaternion();
  rocker: THREE.Object3D | null = null;
  rockQ0 = new THREE.Quaternion();
  cup: { uid: string; kind: string; obj: THREE.Object3D; model: Model | null } | null = null;
  level: THREE.Mesh | null = null;
  levelKind = '';
  stream: THREE.Mesh | null = null;
  glow: THREE.Mesh | null = null;
  bag: THREE.Mesh | null = null;
  dressedFor: THREE.Object3D | null = null;
  readonly cupAt = new THREE.Vector3(0.07, 0.063, 0);
  readonly spoutAt = new THREE.Vector3(0.07, 0.252, 0);
  readonly lampAt = new THREE.Vector3(0.02, 0.175, -0.06);
  readonly hopperAt = new THREE.Vector3(-0.04, 0.39, 0);
  brewSound = 0;

  constructor(
    readonly sys: NdCoffee,
    readonly l: Loose,
  ) {
    this.parts = [new Part(this, 'hopper', BOX_HOPPER), new Part(this, 'switch', BOX_SWITCH), new Part(this, 'cup', BOX_CUP), new Part(this, 'body', BOX_ALL)];
  }

  get item(): ItemInstance {
    return this.l.item!;
  }
}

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
    m.level?.removeFromParent();
    m.stream?.removeFromParent();
    m.glow?.removeFromParent();
    m.bag?.removeFromParent();
    this.mats.drop(`nd-coffee:cup:${m.l.uid}`);
    this.units.delete(m.l);
    this.list.splice(this.list.indexOf(m), 1);
  }

  // ------------------------------------------------------------------ what E does

  word(m: Machine, kind: PartKind): Text {
    const s = coffeeOf(m.item);
    if (kind === 'hopper') return T('倒进咖啡豆', 'Pour the beans in');
    if (kind === 'cup') return s.cup ? T(`拿起 <b>${itemDef(s.cup.item).name.zh}</b>`, 'Take the cup') : T('放壶或杯子', 'A pot or a cup goes here');
    return T('煮咖啡', 'Brew coffee');
  }

  /** what a part waits for, pressed now (null: it does something) — docs/V3/plan/prompts.md §五 */
  why(m: Machine, kind: PartKind): Text | null {
    const s = coffeeOf(m.item);
    if (kind === 'hopper') {
      if (bagIn(this.held())) return takesBag(m.item) ? null : T('满了', 'The hopper is full');
      return T('拿着咖啡豆', 'Bring a bag of beans');
    }
    if (kind === 'cup') {
      if (s.cup) return s.pour !== undefined ? T('正在流', 'The coffee is running') : null;
      const h = this.held();
      if (h?.kind === 'item' && isCup(h.item)) return T('按 R 放到咖啡机上', 'Press R to place on the coffee maker');
      return T('拿着壶或杯子', 'Bring a pot or a cup');
    }
    // (the beans ground first, then brewed: docs/V3/plan/growth.md §一 4)
    if (s.brew !== undefined) return s.brew < GRIND_S ? T('正在磨豆', 'Grinding') : T('正在煮', 'Brewing');
    if (s.pour !== undefined) return T('正在流', 'The coffee is running');
    const powered = hasPowerOrHeat(this.ctx, m.l);
    switch (coffeeLack(m.item, powered)) {
      case 'cup':
        return T('先放壶或杯子', 'No pot or cup under the spout');
      case 'coffee':
        return T('没有咖啡豆', 'The hopper is empty');
      case 'water':
        return T('缺水', 'Add clean water first');
      case 'power':
        return this.ctx && powerOf(this.ctx, m.l) === 'flat' ? T('没电了', 'Battery low') : T('未通电', 'Needs power or heat');
      case 'full':
        return T('杯子满了', 'The cup is full');
      default:
        return null;
    }
  }

  use(m: Machine, kind: PartKind): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const it = m.item;
    const s = coffeeOf(it);
    if (kind === 'hopper') {
      // E held a second with a bag in the hands: in it goes, the hopper full, the bag gone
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
      if (!s.cup || s.pour !== undefined) return;
      const cup = takeCup(it)!;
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
    // the switch (and the machine anywhere else): on, or what it lacks said, and it stays off
    if (working(it)) return;
    blip('click', 0.8);
    const powered = hasPowerOrHeat(ctx, m.l);
    const lack = coffeeLack(it, powered);
    if (lack) {
      const msg =
        lack === 'cup'
          ? '先放壶或杯子'
          : lack === 'coffee'
            ? '没有咖啡豆'
            : lack === 'water'
              ? '缺水'
              : lack === 'power'
                ? powerOf(ctx, m.l) === 'flat'
                  ? '没电了'
                  : '未通电'
                : '杯子满了';
      return void ctx.player.flashWhy(msg);
    }
    if (!startBrew(it, powered)) return;
    // (the beans ground first: the grinder, then the brewing's glugs)
    ctx.sound('coffee_grind', 0.9);
    ctx.loose.touch(m.l);
  }

  take(m: Machine, kind: PartKind, held: NonNullable<Held>): { ok: boolean; word: Text; keep?: boolean } | null {
    // Pour clean water into the coffee maker reservoir via hopper or body; cups/pots dock via R-mode cupSlot.
    if ((kind !== 'hopper' && kind !== 'body') || working(m.item)) return null;
    if (held.kind === 'tool') {
      const toolWhy = nonWaterToolWhy(held.tool);
      if (toolWhy) {
        return {
          ok: false,
          word: toolWhy.includes('冷却液') ? T('含冷却液不可饮用', 'Contains coolant') : T('需清水', 'Needs clean water'),
        };
      }
    }
    if (held.kind === 'item' && itemCoolantRatio(held.item) > 1e-4) {
      return { ok: false, word: T('含冷却液不可饮用', 'Contains coolant') };
    }
    const hv = heldVessel(held);
    if (!hv) return null;
    if (held.kind === 'item' && held.item.item === 'ing_milk') return null;
    if (hv.liquid !== null && hv.liquid !== 'water') {
      if (held.kind === 'item' && isCup(held.item)) return null;
      return { ok: false, word: T('需清水', 'Needs clean water') };
    }
    if (hv.litres < 0.01) {
      if (held.kind === 'item' && isCup(held.item)) return null;
      if (coffeeWaterRoom(m.item) <= 0.005) return null;
      return { ok: false, word: T('缺水', 'Vessel is empty') };
    }
    if (coffeeWaterRoom(m.item) <= 0.005) {
      return { ok: false, word: T('水箱满了', 'Water tank full') };
    }
    return { ok: true, word: T('倒水', 'Pour water'), keep: true };
  }

  useWith(m: Machine, held: NonNullable<Held>): void {
    const ctx = this.ctx;
    if (!ctx || working(m.item)) return;
    if (held.kind === 'item' && itemCoolantRatio(held.item) > 1e-4) {
      ctx.player.flashWhy('含冷却液不可饮用');
      return;
    }
    if (held.kind === 'tool') {
      const toolWhy = nonWaterToolWhy(held.tool);
      if (toolWhy) {
        ctx.player.flashWhy(toolWhy.includes('冷却液') ? '含冷却液不可饮用' : '需清水');
        return;
      }
    }
    const hv = heldVessel(held);
    if (!hv || hv.liquid !== 'water' || hv.litres < 0.01) return;
    const room = coffeeWaterRoom(m.item);
    if (room <= 0.005) {
      ctx.player.flashWhy('水箱满了');
      return;
    }
    const moved = addCoffeeWater(m.item, Math.min(room, hv.litres));
    if (moved <= 0) return;
    hv.litres = Math.max(0, hv.litres - moved);
    if (hv.litres <= 0.005) {
      hv.litres = 0;
      hv.liquid = null;
    }
    ctx.sound('pour_water', 0.8);
    ctx.loose.touch(m.l);
    ctx.player.flashWhy(`水箱 ${coffeeWaterOf(m.item).toFixed(2)}/${ND_COFFEE.waterMax.toFixed(1)} L`);
  }

  /** R-mode magnetic snap for coffee pots and mugs aiming near an empty, idle coffee maker */
  private slotAim(h: NonNullable<Held>, ray: THREE.Ray, reach: number): SlotAim | null {
    this.slotMachine = null;
    this.slotHeld = null;
    if (!this.ctx || h.kind !== 'item' || !isCup(h.item)) return null;
    const far = Math.min(reach, SLOT_REACH);
    let best: Machine | null = null;
    let bestProx = Infinity;
    let bestDist = Infinity;
    for (let i = 0; i < this.list.length; i++) {
      const m = this.list[i];
      if (m.l.shut) continue;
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
    if (!ctx || !m || !h || h.kind !== 'item' || working(m.item)) return false;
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
    for (const m of this.list) {
      const it = m.item;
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
        ctx.loose.touch(m.l);
        const c = coffeeOf(it).cup;
        if (near) {
          ctx.sound('clean_ding', 0.5);
          if (c) ctx.ui.say('咖啡好了', 2.2);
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
    this.facing.saw(hh?.kind === 'item' && hh.item.item === ND_COFFEE_MACHINE ? hh.item.uid : '', this.time);
    // (the line of sight, render space: a hopper looked at opens its lid, as Nomad Drive's does on hover)
    const p = ctx.player;
    const o = ctx.core.origin;
    this.ray.origin.set(p.eye.x - o.x, p.eye.y - o.y, p.eye.z - o.z);
    this.ray.direction.set(p.dir.x, p.dir.y, p.dir.z).normalize();
    const onFoot = !ctx.seated;
    for (const m of this.list) {
      m.looked = onFoot && (m.l.x - p.eye.x) ** 2 + (m.l.z - p.eye.z) ** 2 < 9 && boxHit(m.l.obj, this.ray, BOX_HOPPER, 2.6) !== null;
      this.draw(m, dt);
    }
  }

  /** its lid and rocker as they are, the cup under its spout and the coffee in it, the stream, its lamp */
  private draw(m: Machine, dt: number): void {
    const model = modelOf(m.l);
    if (model && m.dressedFor !== model) {
      m.dressedFor = model;
      m.lid = model.getObjectByName('LID') ?? null;
      if (m.lid) m.lidQ0.copy(m.lid.quaternion);
      m.rocker = model.getObjectByName('BUTTON_power') ?? null;
      if (m.rocker) m.rockQ0.copy(m.rocker.quaternion);
      m.cupAt.copy(markerOf(model, 'M_cup', m.cupAt));
      m.spoutAt.copy(markerOf(model, 'M_spout', m.spoutAt));
      m.lampAt.copy(markerOf(model, 'M_lamp', m.lampAt));
      m.hopperAt.copy(markerOf(model, 'M_hopper', m.hopperAt));
    }
    const it = m.item;
    const s = coffeeOf(it);
    // the lid: open while the hopper is looked at (and while a bag goes in)
    const bagging = this.time - m.pourAt < 0.12;
    const want = m.looked || bagging ? 1 : 0;
    if (m.lidT !== want) m.lidT = want > m.lidT ? Math.min(1, m.lidT + dt / LID_S) : Math.max(0, m.lidT - dt / LID_S);
    if (m.lid) {
      const k = m.lidT * m.lidT * (3 - 2 * m.lidT);
      this.q.setFromAxisAngle(UP_Z, LID_OPEN * k);
      m.lid.quaternion.copy(m.lidQ0).multiply(this.q);
    }
    if (m.rocker) {
      this.q.setFromAxisAngle(UP_Z, working(it) ? -0.3 : 0);
      m.rocker.quaternion.copy(m.rockQ0).multiply(this.q);
    }
    const g = extraOf(m.l);
    this.brownMat ??= surfaceMaterial({ color: COFFEE_COLOUR, spec: 0.12, side: THREE.DoubleSide, cabin: true });
    this.glowMat ??= new THREE.MeshBasicMaterial({ color: 0xffb648, toneMapped: false });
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
      void itemGlb(itemDef(cup.item).model).then((md) => {
        if (!md || m.cup !== entry) return;
        const c = cloneModel(md);
        applyMaterials(c, look);
        holder.add(c);
        entry.model = md;
      });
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
      m.stream = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.0045, 1, 6, 1, true).translate(0, -0.5, 0), this.brownMat);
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
      m.bag = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.014, 0.12, 6, 1, true).translate(0, 0.06, 0), this.brownMat);
      g.add(m.bag);
    }
    if (m.bag) {
      m.bag.visible = bagging;
      m.bag.position.copy(m.hopperAt);
    }
    // the lamp while it works
    if (!m.glow) {
      m.glow = new THREE.Mesh(new THREE.SphereGeometry(0.008, 10, 6), this.glowMat);
      g.add(m.glow);
    }
    m.glow.visible = working(it);
    m.glow.position.copy(m.lampAt);
  }

  // ------------------------------------------------------------------ what the mark finds

  near(at: PlanPoint, r: number, out: GarageDevice[]): void {
    for (const m of this.list) {
      const dx = m.l.x - at.x;
      const dz = m.l.z - at.z;
      if (dx * dx + dz * dz > (r + 0.5) ** 2) continue;
      for (const p of m.parts) out.push(p);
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
          water: coffeeWaterOf(m.item),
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
  }
}
