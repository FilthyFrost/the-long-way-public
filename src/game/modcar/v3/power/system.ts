/**
 * The power module's system (docs/V3/plan/rv.md R2: 用电). What the electric things riding in a vehicle draw, and from
 * what: its house battery (生活电瓶, the Old Elephant's) — or, with none, its starter battery down to the share it keeps
 * to crank on (core/modcar/systems.ts applianceLevel, drawAppliances). Every frame, for each vehicle with electric
 * things in it:
 *
 *  - the appliances switched on (a desk lamp, a television, a clock radio, a record player; a solar lamp has its own
 *    cell), a fridge (it runs all the time it is in there) and a hob at its heat draw together for the frame, at the
 *    game's electrical scale (WATTS);
 *  - when there is nothing there to draw on, the appliances go off, the hobs go out, a fridge keeps nothing cold (what is
 *    in it goes off as in the open air: ItemState.unpowered) — and 没电了 is said once, if one is in it or by it. Switched
 *    on again there they say 没电了 and stay off (the appliances' and the kitchen's presses ask powerOf); charged
 *    again, the fridge keeps things cold again;
 *  - out of a vehicle the appliances and a fridge work as they always have (power there is not the game's); a hob does
 *    not heat (放到车里才有电).
 *
 * The house battery is charged by the alternator while the engine runs and by a solar roof in the sun (systems.ts). The
 * card of an electric thing riding in a vehicle says how much there is to draw on (电); the battery's own card its charge.
 * Nothing of its own is saved: the charge is the battery's, what is on is the things'.
 */
import * as THREE from 'three';
import type { System } from '../../../../core/kernel/systems';
import { setUnpowered, type ItemInstance } from '../../../../core/modcar/items';
import { CEILING_W } from '../../../../core/modcar/systems';
import { applianceOf, appOf, toggle, type ApplianceKind } from '../../../../core/v3/appliances/appliances';
import { HOB } from '../../../../core/v3/kitchen/items';
import { electric, fireOf, setFire } from '../../../../core/v3/kitchen/kit';
import { abortBrew, ND_COFFEE, working as coffeeWorking } from '../../../../core/v3/nd/coffee';
import { ND_COFFEE_MACHINE, ND_FRIDGE } from '../../../../core/v3/nd/items';
import { itemNow } from '../../itemTime';
import type { GameContext } from '../../kernel/context';
import type { Loose } from '../../loose';
import type { ModVehicle } from '../../vehicle';

export { CEILING_W };

/** what each appliance draws switched on (W; the solar lamp its own cell's) */
export const APPLIANCE_W: Readonly<Record<ApplianceKind, number>> = { radio: 8, record: 20, tv: 80, lamp: 25, solar: 0 };
/** a fridge, running all the time it is powered (W) */
export const FRIDGE_W = 45;
/** induction hob (kit_hob) at each heat: off, low (450 W), high (850 W) */
export const HOB_W: readonly number[] = [0, 450, 850];
/** off-vehicle generator power radius (m) */
export const GEN_POWER_RADIUS = 12;

const FRIDGE_LED_GEO = new THREE.SphereGeometry(0.022, 8, 6);
const FRIDGE_LED_ON = new THREE.MeshBasicMaterial({ color: 0x34eb64 });
const FRIDGE_LED_OFF = new THREE.MeshBasicMaterial({ color: 0xff3838 });
const CEILING_EASE_S = 0.35;

/** how near the vehicle one hears 没电了 said, standing by it (m) */
const SAY_NEAR = 9;

/** zero-alloc warmth check (lit camp/gas stove near a coffee maker) */
function hasWarmthAt(ctx: GameContext, l: Loose): boolean {
  const warmers = ctx.warmers;
  for (let i = 0; i < warmers.length; i++) {
    if (warmers[i](l.x, l.z) > 0) return true;
  }
  return false;
}

/** a thing that draws power in a vehicle: its card says what there is to draw on */
export function isElectric(id: string): boolean {
  const a = applianceOf(id);
  return (a !== null && a !== 'solar') || id === ND_FRIDGE || id === HOB || id === ND_COFFEE_MACHINE;
}

/** what a thing draws now (W): an appliance switched on, a fridge, a lit hob, a brewing coffee maker; 0 for anything else */
export function wattsOf(inst: ItemInstance): number {
  const a = applianceOf(inst.item);
  if (a) return appOf(inst).on ? APPLIANCE_W[a] : 0;
  if (inst.item === ND_FRIDGE) return FRIDGE_W;
  if (electric(inst)) return HOB_W[fireOf(inst)] ?? 0;
  if (inst.item === ND_COFFEE_MACHINE) return coffeeWorking(inst) ? ND_COFFEE.watts : 0;
  return 0;
}

/** what a thing will draw when switched on / active (W): used to gate turn-on and card power status before Power.step runs */
export function turnOnWattsOf(inst: ItemInstance | null | undefined): number {
  if (!inst) return 1;
  const a = applianceOf(inst.item);
  if (a) return APPLIANCE_W[a];
  if (inst.item === ND_FRIDGE) return FRIDGE_W;
  if (electric(inst)) return HOB_W[2];
  if (inst.item === ND_COFFEE_MACHINE) return ND_COFFEE.watts;
  return 1;
}

/** has it a deep-cycle battery (bat_house) fitted in its unified battery mount */
export function hasHouseBattery(v: ModVehicle): boolean {
  return v.view.frame.mounts.some((m) => m.cat === 'battery' && v.build.parts[m.id]?.part === 'bat_house');
}

export interface PowerCardStatus {
  text: string;
  tone: 'ok' | 'info' | 'warn';
  inVehicle: boolean;
  powered: boolean;
}

export class Power implements System<GameContext> {
  readonly id = 'power';
  readonly budget = { cpuMs: 0.2 };
  private ctx: GameContext | null = null;
  /** the vehicles whose batteries hit the 20% starter-keep cutoff (said once, until there is power again) */
  private readonly flat = new Set<ModVehicle>();
  /** what each electric thing riding in a vehicle has to draw on (0 … 1; null: nothing at all), by its uid: its card's */
  readonly levelOf = new Map<string, number | null>();
  /** live power status line per electric item uid (vehicle net W or off-vehicle generator status) */
  readonly statusOf = new Map<string, PowerCardStatus>();
  /** fridge green/red status LED meshes cached per loose object (zero per-frame alloc) */
  private readonly fridgeLeds = new WeakMap<THREE.Object3D, THREE.Mesh>();
  /** the watts drawn in each vehicle the last frame (telemetry, the harness) */
  private readonly drawn = new Map<ModVehicle, number>();
  private readonly byVehicle = new Map<ModVehicle, Loose[]>();
  /** what has happened (the harness's) */
  private runOuts = 0;
  /** how far each living space's ceiling lamps are lit (0 … 1) */
  private readonly ceiling = new Map<ModVehicle, number>();
  /** reusable fallback power environment when ctx.powerEnvOf is absent (zero per-frame alloc) */
  private readonly fallbackEnv = { ambientC: 15, sun: 0, domeOn: false };

  /** how far a vehicle's ceiling lamps are lit (0 … 1): the appliances' system adds their light to its cabin's */
  ceilingOf(v: ModVehicle): number {
    return this.ceiling.get(v) ?? 0;
  }

  /** live ambient/solar/dome-light environment for vehicle power settlement (zero allocation) */
  private envFor(v: ModVehicle, ctx: GameContext): { ambientC: number; sun: number; domeOn: boolean } {
    if (ctx.powerEnvOf) return ctx.powerEnvOf(v);
    const sky = ctx.env?.sky as { daylight?: number } | undefined;
    const st = ctx.env?.state;
    const e = this.fallbackEnv;
    e.ambientC = st?.temp ?? 15;
    e.sun = Math.max(0, (sky?.daylight ?? 1) * (1 - 0.65 * (st?.cloud ?? 0)));
    e.domeOn = v.domeOn;
    return e;
  }

  /** unified vehicle interior dome/ceiling light: strictly eases toward v.domeOn && v.sys.domeLit after ledger settlement */
  private stepCeiling(dt: number, ctx: GameContext): void {
    for (let i = 0; i < ctx.vehicles.length; i++) {
      const v = ctx.vehicles[i];
      if (v.domeOn && v.sys.domeLit && !this.ceiling.has(v)) this.ceiling.set(v, 0);
    }
    for (const [v, k] of this.ceiling) {
      if (!ctx.vehicles.includes(v)) {
        this.ceiling.delete(v);
        continue;
      }
      const want = v.domeOn && v.sys.domeLit ? 1 : 0;
      const next = k + (want - k) * (1 - Math.exp(-Math.max(dt, 0) / CEILING_EASE_S));
      if (want === 0 && next < 0.004) this.ceiling.delete(v);
      else this.ceiling.set(v, next);
    }
  }

  init(ctx: GameContext): void {
    this.ctx = ctx;
    ctx.powerAt?.push((l) => this.at(l));
  }

  /** the vehicle a thing rides in (null: none — lying about, in the hands) */
  vehicleOf(l: Loose): ModVehicle | null {
    const on = l.riding?.on;
    const ctx = this.ctx;
    if (!on || !ctx) return null;
    for (let i = 0; i < ctx.vehicles.length; i++) {
      const v = ctx.vehicles[i];
      if ((v as unknown) === on) return v;
    }
    return null;
  }

  /** what feeds a thing: in a vehicle 'on' or 'flat' (unified ledger); off-vehicle 'on' if within 12 m of running generator, else null */
  at(l: Loose): 'on' | 'flat' | null {
    const v = this.vehicleOf(l);
    if (!v) {
      return this.ctx?.generatorOnNear?.(l.x, l.z, GEN_POWER_RADIUS) ? 'on' : null;
    }
    const pEnv = this.ctx ? this.envFor(v, this.ctx) : undefined;
    const it = l.item;
    const cur = it ? wattsOf(it) : 0;
    const list = this.byVehicle.get(v);
    let needW: number;
    if (list && list.length > 0) {
      let otherLiveW = 0;
      for (let i = 0; i < list.length; i++) {
        const o = list[i];
        if (o !== l && o.item && (o.riding?.on as unknown) === v) otherLiveW += wattsOf(o.item);
      }
      needW = cur > 0 ? otherLiveW + cur : otherLiveW + turnOnWattsOf(it);
    } else {
      needW = cur > 0 ? Math.max(v.sys.applianceW, cur) : v.sys.applianceW + turnOnWattsOf(it);
    }
    return v.sys.canPowerAppliance(needW, pEnv) ? 'on' : 'flat';
  }

  /** attach or update the green (powered) / red (unpowered) status LED on an nd_fridge mesh */
  private syncFridgeLed(l: Loose, powered: boolean): void {
    let led = this.fridgeLeds.get(l.obj);
    if (!led) {
      led = new THREE.Mesh(FRIDGE_LED_GEO, powered ? FRIDGE_LED_ON : FRIDGE_LED_OFF);
      led.name = 'power:fridge_led';
      led.position.set(0.345, 1.26, 0.22);
      l.obj.add(led);
      this.fridgeLeds.set(l.obj, led);
    }
    const want = powered ? FRIDGE_LED_ON : FRIDGE_LED_OFF;
    if (led.material !== want) led.material = want;
  }

  step(dt: number, ctx: GameContext): void {
    const now = itemNow();
    for (const list of this.byVehicle.values()) list.length = 0;
    this.levelOf.clear();
    this.statusOf.clear();

    const looseList = ctx.loose.list;
    for (let i = 0; i < looseList.length; i++) {
      const l = looseList[i];
      const it = l.item;
      if (!it || !isElectric(it.item)) continue;
      const v = this.vehicleOf(l);
      if (!v) {
        // Off-vehicle: powered ONLY when a running petrol generator is within 12 m
        const genOn = !!ctx.generatorOnNear?.(l.x, l.z, GEN_POWER_RADIUS);
        if (it.item === ND_FRIDGE) {
          if (setUnpowered(it, now, !genOn)) ctx.loose.touch(l);
          this.syncFridgeLed(l, genOn);
        } else if (!genOn) {
          if (electric(it) && fireOf(it) > 0) {
            setFire(it, 0);
            ctx.loose.touch(l);
          } else if (applianceOf(it.item) && appOf(it).on) {
            toggle(it, false);
            ctx.loose.touch(l);
          } else if (it.item === ND_COFFEE_MACHINE && coffeeWorking(it) && !hasWarmthAt(ctx, l)) {
            if (abortBrew(it)) ctx.loose.touch(l);
          }
        }
        this.statusOf.set(it.uid, {
          text: genOn ? '外接发电机供电中' : '未通电 · 需车内或 12 m 内运行发电机',
          tone: genOn ? 'ok' : 'warn',
          inVehicle: false,
          powered: genOn,
        });
        continue;
      }
      let list = this.byVehicle.get(v);
      if (!list) this.byVehicle.set(v, (list = []));
      list.push(l);
    }

    // Single-pass unified settlement for EVERY vehicle (even with 0 appliances so chassis loads/solar/cold drain stay exact)
    const vehicles = ctx.vehicles;
    for (let i = 0; i < vehicles.length; i++) {
      const v = vehicles[i];
      const list = this.byVehicle.get(v);
      const len = list ? list.length : 0;
      const pEnv = this.envFor(v, ctx);
      let w = 0;
      for (let j = 0; j < len; j++) w += wattsOf(list![j].item!);

      const ok = v.sys.settlePower(dt, pEnv, w);
      if (len === 0) {
        this.drawn.delete(v);
        if (ok) this.flat.delete(v);
        continue;
      }

      if (ok) {
        this.flat.delete(v);
        this.drawn.set(v, w);
        const level = v.sys.applianceLevel();
        const line = v.sys.powerStatusLine();
        for (let j = 0; j < len; j++) {
          const l = list![j];
          const it = l.item!;
          const cur = wattsOf(it);
          const powered = cur > 0 || v.sys.canPowerAppliance(w + turnOnWattsOf(it), pEnv);
          this.levelOf.set(it.uid, level);
          this.statusOf.set(it.uid, { text: line.text, tone: line.tone, inVehicle: true, powered });
          if (it.item === ND_FRIDGE) {
            this.syncFridgeLed(l, true);
            if (setUnpowered(it, now, false)) ctx.loose.touch(l);
          }
        }
        continue;
      }

      // Priority shedding at 20% starter-keep protection: shed switchable active loads first so low-wattage fridges survive on solar/alternator surplus
      let stopped = false;
      let fridgeW = 0;
      for (let j = 0; j < len; j++) {
        const l = list![j];
        const it = l.item!;
        if (it.item === ND_FRIDGE) {
          fridgeW += FRIDGE_W;
          continue;
        }
        if (applianceOf(it.item) && appOf(it).on) {
          toggle(it, false);
          stopped = true;
          ctx.loose.touch(l);
        } else if (electric(it) && fireOf(it) > 0) {
          setFire(it, 0);
          stopped = true;
          ctx.loose.touch(l);
        } else if (it.item === ND_COFFEE_MACHINE && coffeeWorking(it) && !hasWarmthAt(ctx, l)) {
          if (abortBrew(it)) {
            stopped = true;
            ctx.loose.touch(l);
          }
        }
      }

      let fridgeOk = false;
      if (fridgeW > 0 && fridgeW < w && v.sys.canPowerAppliance(fridgeW, pEnv)) {
        const drew = dt <= 0 || v.sys.drawAppliances(fridgeW / 1000, dt);
        if (drew && v.sys.settlePower(0, pEnv, fridgeW)) {
          fridgeOk = true;
        }
      }
      for (let j = 0; j < len; j++) {
        const l = list![j];
        const it = l.item!;
        if (it.item === ND_FRIDGE && setUnpowered(it, now, !fridgeOk)) {
          if (!fridgeOk) stopped = true;
          ctx.loose.touch(l);
        }
      }

      this.drawn.set(v, fridgeOk ? fridgeW : 0);
      const level = v.sys.applianceLevel();
      const line = v.sys.powerStatusLine();
      const activeW = fridgeOk ? fridgeW : 0;
      const canAddOther = fridgeW === 0 || fridgeOk;
      for (let j = 0; j < len; j++) {
        const l = list![j];
        const it = l.item!;
        const powered = it.item === ND_FRIDGE ? fridgeOk : canAddOther && v.sys.canPowerAppliance(activeW + turnOnWattsOf(it), pEnv);
        this.levelOf.set(it.uid, level);
        this.statusOf.set(it.uid, { text: line.text, tone: line.tone, inVehicle: true, powered });
        if (it.item === ND_FRIDGE) this.syncFridgeLed(l, fridgeOk);
      }

      if (stopped && !this.flat.has(v)) {
        this.flat.add(v);
        this.runOuts++;
        const here = ctx.player.aboard?.v === v || ctx.seated === v || Math.hypot(v.sim.px - ctx.player.walker.x, v.sim.pz - ctx.player.walker.z) < SAY_NEAR;
        if (here) {
          ctx.ui.say('电瓶留有 20% 打火保护，请启动引擎或晒太阳充电', 3.8);
          ctx.sound('power_off', 0.6);
        }
      }
    }

    for (const v of this.byVehicle.keys()) {
      if (!vehicles.includes(v)) {
        this.byVehicle.delete(v);
        this.drawn.delete(v);
        this.flat.delete(v);
      }
    }

    // Dome light eases strictly after unified ledger settlement (never draws separately, never free at 20%)
    this.stepCeiling(dt, ctx);
  }

  telemetry(): Record<string, unknown> {
    return {
      vehicles: [...this.drawn.entries()].map(([v, w]) => ({ frame: v.build.frame, watts: w, level: v.sys.applianceLevel() })),
      runOuts: this.runOuts,
    };
  }
}
