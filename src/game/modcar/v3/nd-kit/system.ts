/**
 * The ND compass and the one-use kits in the game (docs/ND/PLAN.md, ND3; Nomad Drive's Compass, repair kit,
 * engine repair kit, tire repair kit and battery charger as the game and its assets have them):
 *
 *  - The compass in the hands: its lid flips open (0.5 s, bouncing) and its needle swings round to the north, a tenth
 *    of a second behind, never faster than two turns a second. Put away, its lid shuts.
 *  - An engine repair kit (engine, turbo, gearbox — radiators are non-repairable and must be replaced), a tyre repair
 *    kit (tyre + companion rim refresh), a battery charger (charges up to the battery's permanent durability cap
 *    `batteryCapShare(cond)`), and a battery repair kit (`nd_bat_repair`, restores permanent battery durability +50%
 *    and refreshes its shell): in the hands and looked at what each is for (fitted or lying about), that thing offers
 *    nothing but the mending: the left button held 0.9 s drives a two-hand working animation, periodic process foley
 *    and gentle haptics, mends/charges it, refreshes its visual finish (except charger), and uses up the kit. On
 *    anything else the left button does what it always does.
 */
import * as THREE from 'three';
import type { System } from '../../../../core/kernel/systems';
import { BAT_REPAIR_COND, ENGINE_KIT_CATS, isRepairablePart, mendPart, refreshPartVisual, type MendKind } from '../../../../core/modcar/build';
import { hubsOf } from '../../../../core/modcar/frames';
import { partDef } from '../../../../core/modcar/parts';
import { applyBatteryRepairKit } from '../../../../core/modcar/tools';
import { batteryCapShare, type Category, type PartInstance, type Text } from '../../../../core/modcar/types';
import { ND_BAT_REPAIR } from '../../../../core/v3/nd/items';
import type { GameContext } from '../../kernel/context';
import type { Action } from '../../hudItems';
import type { Loose } from '../../loose';
import type { HandsUse, Held } from '../../player';
import type { ModVehicle } from '../../vehicle';
import { blip } from '../../nd/kit';

export const ND_COMPASS = 'nd_compass';

type KitCat = MendKind;
type KitWorkKind = 'engine' | 'tire' | 'charger';
type KitFoleyKind = 'kit_engine' | 'kit_tire' | 'kit_charger';

/** what each kit mends, and by how much (of the part's condition, or of a battery's charge) */
export const KITS: Readonly<
  Record<
    string,
    {
      cat: KitCat;
      amount: number;
      name: string;
      what: string;
      kind: KitWorkKind;
      foley: KitFoleyKind;
      aimWhy: string;
    }
  >
> = {
  nd_engine_kit: { cat: 'engine', amount: 0.5, name: '引擎修理包', what: '发动机', kind: 'engine', foley: 'kit_engine', aimWhy: '对着动力部件' },
  nd_tire_kit: { cat: 'tire', amount: 0.5, name: '轮胎修理包', what: '轮胎', kind: 'tire', foley: 'kit_tire', aimWhy: '对着轮胎' },
  nd_charger: { cat: 'battery', amount: 0.65, name: '电瓶充电器', what: '电瓶', kind: 'charger', foley: 'kit_charger', aimWhy: '对着电瓶' },
  [ND_BAT_REPAIR]: { cat: 'batteryRepair', amount: BAT_REPAIR_COND, name: '电瓶维修包', what: '电瓶', kind: 'charger', foley: 'kit_charger', aimWhy: '对着电瓶' },
};

/** crisp localized category names for prompts and completion toasts */
const CAT_ZH: Readonly<Partial<Record<Category, string>>> = {
  engine: '发动机',
  radiator: '水箱',
  turbo: '涡轮',
  gearbox: '变速箱',
  tire: '轮胎',
  battery: '电瓶',
};

/** the left button held this long (s); the mark may stray off what it mends this long meanwhile (s) */
const KIT_S = 0.9;
const KIT_GRACE_S = 0.2;
/** normalised hold-progress beats for kit-specific process foley & tactile haptic pulses */
const FOLEY_CUES: readonly number[] = [0.08, 0.42, 0.75];
/** the compass's lid opens upward and away from the dial (-118 deg about +Z from +X hinge) in this long (s) */
const LID_OPEN = (-118 * Math.PI) / 180;
const LID_S = 0.5;
const NEEDLE_S = 0.1;
const NEEDLE_MAX = Math.PI * 4;
/** the world's north, on the plan */
const NORTH = new THREE.Vector3(0, 0, -1);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);

const T = (zh: string, en: string): Text => ({ zh, en });
void T;

/** a bounce at the end (Robert Penner's out-bounce) */
function outBounce(t: number): number {
  const n = 7.5625;
  const d = 2.75;
  if (t < 1 / d) return n * t * t;
  if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75;
  if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375;
  return n * (t -= 2.625 / d) * t + 0.984375;
}

/** the part a kit would mend: what the mark is on (fitted to a vehicle or lying about), plus companion parent info */
interface KitAim {
  inst: PartInstance;
  cat: Category;
  v: ModVehicle | null;
  loose: Loose | null;
  mount: string | null;
  parent: PartInstance | null;
  sub: 'tire' | 'turbo' | null;
}

export class NdKits implements System<GameContext> {
  readonly id = 'nd-kit';
  readonly budget = { cpuMs: 0.1 };
  private ctx: GameContext | null = null;
  private time = 0;
  /** the kit's hold: how long so far (s), on what; how long the mark has been off it (s); the button still down */
  private holdT = -1;
  private holdOn: PartInstance | null = null;
  private offT = 0;
  private down = false;
  private cueIdx = 0;
  /** reusable scratch math objects for 240fps zero-allocation aim() & completion effects */
  private readonly aimBox = new THREE.Box3();
  private readonly aimCtr = new THREE.Vector3();
  private readonly aimRayO = new THREE.Vector3();
  private readonly aimRayD = new THREE.Vector3();
  private readonly aimOut: KitAim = { inst: null as unknown as PartInstance, cat: 'engine', v: null, loose: null, mount: null, parent: null, sub: null };
  private readonly looseFilterEngine = (l: Loose): boolean =>
    !!l.part &&
    (ENGINE_KIT_CATS.has(partDef(l.part.part).cat) ||
      !isRepairablePart(partDef(l.part.part).cat) ||
      (!!l.part.sub?.turbo && partDef(l.part.sub.turbo.part).cat === 'turbo'));
  private readonly looseFilterTire = (l: Loose): boolean =>
    !!l.part && (partDef(l.part.part).cat === 'tire' || (!!l.part.sub?.tire && partDef(l.part.sub.tire.part).cat === 'tire'));
  private readonly looseFilterBattery = (l: Loose): boolean => !!l.part && partDef(l.part.part).cat === 'battery';
  /** the compass in the hands: its lid (0 … 1 open), its needle's angle and speed */
  private lidT = 0;
  private needle = 0;
  needleV = 0;
  private compassModel: THREE.Object3D | null = null;
  private lidObj: THREE.Object3D | null = null;
  private needleObj: THREE.Object3D | null = null;
  private readonly lidQ0 = new THREE.Quaternion();
  private readonly needleQ0 = new THREE.Quaternion();
  private readonly q = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();

  readonly kits: HandsUse = {
    id: 'nd-kit',
    claims: (h) => h.kind === 'item' && !!KITS[h.item.item],
    // (the left button, or a pad's use button: on what it mends the press is the kit's, and the button held mends it —
    // nothing else is done with that press, as in Nomad Drive: what a kit is looked at with is not picked up nor taken off)
    press: (h) => {
      if (h.kind !== 'item') return false;
      const ctx = this.ctx;
      if (ctx && (ctx.seated || ctx.menuOpen || ctx.isModalBlocked?.() || ctx.isResting?.() || ctx.isUiOverlayOpen?.())) {
        return false;
      }
      const k = KITS[h.item.item];
      if (!k) return false;
      const a = this.aim(h.item.item);
      if (!a) return false;
      const why = this.rejectReason(k.cat, a.inst, a.cat, a.parent);
      if (why) {
        this.ctx?.player.flashWhy(why);
        return true;
      }
      this.holdT = 0;
      this.offT = 0;
      this.holdOn = a.inst;
      this.down = true;
      this.cueIdx = 0;
      this.ctx?.setKitWork?.(true, 0, k.kind);
      return true;
    },
    release: () => {
      this.down = false;
      if (this.holdT < 0) {
        this.ctx?.setKitWork?.(false, 0);
        return false;
      }
      this.stopHold();
      return true;
    },
    step: (h, dt) => this.kitStep(h, dt),
    words: (h) => this.kitWords(h),
    aims: (h) => this.kitAims(h),
    ring: () => (this.holdT >= 0 ? Math.min(1, this.holdT / KIT_S) : -1),
    // (what it mends may be fitted to a vehicle: the mark reaches it)
    aimsParts: () => true,
    gone: () => {
      this.down = false;
      this.stopHold();
    },
  };

  readonly compass: HandsUse = {
    id: 'nd-kit:compass',
    claims: (h) => h.kind === 'item' && h.item.item === ND_COMPASS,
    step: (_h, dt) => this.compassStep(dt),
    words: () => [{ keys: [], text: this.heading() }],
    gone: () => {
      this.lidT = 0;
      this.compassModel = null;
    },
  };

  init(ctx: GameContext): void {
    this.ctx = ctx;
    ctx.player.hands?.push(this.kits, this.compass);
  }

  step(_dt: number, ctx: GameContext): void {
    if (ctx.seated || ctx.menuOpen || ctx.isModalBlocked?.() || ctx.isResting?.() || ctx.isUiOverlayOpen?.()) {
      if (this.down || this.holdT >= 0) {
        this.down = false;
        this.stopHold();
      }
    }
  }

  dispose(): void {
    this.down = false;
    this.stopHold();
  }

  // ------------------------------------------------------------------ the kits

  private matchesCat(kitCat: KitCat, partCat: Category): boolean {
    if (kitCat === 'engine') return ENGINE_KIT_CATS.has(partCat);
    if (kitCat === 'battery' || kitCat === 'batteryRepair') return partCat === 'battery';
    return partCat === kitCat;
  }

  private isCleanFinish(inst: PartInstance): boolean {
    return (inst.dirt ?? 0) <= 0.05 && (inst.rust ?? 0) <= 0.05 && (inst.crust ?? 0) <= 0.05;
  }

  /** localized rejection reason when a kit cannot be applied to the aimed part, or null when repair/charge is allowed */
  private rejectReason(kitCat: KitCat, inst: PartInstance, cat: Category, parent: PartInstance | null = null): string | null {
    if (!isRepairablePart(cat)) {
      return cat === 'radiator' ? '水箱无法修理，请更换' : `${CAT_ZH[cat] ?? '该部件'}无法修理，请更换`;
    }
    if (kitCat === 'battery') {
      const cap = batteryCapShare(inst.cond);
      const charge = this.levelOf('battery', inst);
      if (charge < cap - 0.01) return null;
      return cap < 0.99 ? '已达耐久上限，请用电瓶维修包' : '电瓶已满';
    }
    if (kitCat === 'batteryRepair') {
      if (this.levelOf('batteryRepair', inst) < 0.99 || !this.isCleanFinish(inst)) return null;
      return '电瓶耐久已满';
    }
    if (this.levelOf(kitCat, inst) < 0.99) return null;
    if (!this.isCleanFinish(inst)) return null;
    if (kitCat === 'tire' && parent && !this.isCleanFinish(parent)) return null;
    return '状态已满';
  }

  /** whether this kit can mend or visually refresh the aimed part (charger clamps strictly to batteryCapShare(cond)) */
  private canRepair(kitCat: KitCat, inst: PartInstance, parent: PartInstance | null = null, cat?: Category): boolean {
    const partCat = cat ?? partDef(inst.part).cat;
    return this.rejectReason(kitCat, inst, partCat, parent) === null;
  }

  private setAim(
    inst: PartInstance,
    cat: Category,
    v: ModVehicle | null,
    loose: Loose | null,
    mount: string | null,
    parent: PartInstance | null,
    sub: 'tire' | 'turbo' | null,
  ): KitAim {
    const out = this.aimOut;
    out.inst = inst;
    out.cat = cat;
    out.v = v;
    out.loose = loose;
    out.mount = mount;
    out.parent = parent;
    out.sub = sub;
    return out;
  }

  private pickVehiclePart(kitCat: KitCat, v: ModVehicle, mount: string): KitAim | null {
    const base = v.build.parts[mount];
    if (!base) return null;
    const baseCat = partDef(base.part).cat;
    if (kitCat === 'tire') {
      if (baseCat === 'tire') return this.setAim(base, 'tire', v, null, mount, null, null);
      const tSub = base.sub?.tire;
      if (tSub && partDef(tSub.part).cat === 'tire') return this.setAim(tSub, 'tire', v, null, mount, base, 'tire');
      return null;
    }
    if (kitCat === 'battery' || kitCat === 'batteryRepair') {
      return baseCat === 'battery' ? this.setAim(base, 'battery', v, null, mount, null, null) : null;
    }
    // Engine repair kit: engine, turbo (direct or sub-mounted on engine), gearbox; radiators are aimed only to show B8 rejection hint
    if (baseCat === 'engine') {
      const turbo = base.sub?.turbo;
      if (turbo && partDef(turbo.part).cat === 'turbo') {
        // Stay locked onto the turbo while already holding on it so micro-shake never slips onto the engine block
        if (this.holdT >= 0 && this.holdOn === turbo) {
          return this.setAim(turbo, 'turbo', v, null, mount, base, 'turbo');
        }
        const ctx = this.ctx;
        if (ctx?.core && typeof v.view?.targetCast === 'function') {
          const eye = ctx.player.eye;
          const dir = ctx.player.dir;
          const o = ctx.core.origin;
          this.aimRayO.set(eye.x - o.x, eye.y - o.y, eye.z - o.z);
          this.aimRayD.set(dir.x, dir.y, dir.z).normalize();
          const hit = v.view.targetCast(this.aimRayO, this.aimRayD, 3.6);
          if (hit && hit.owner === `m:${mount}+turbo`) {
            return this.setAim(turbo, 'turbo', v, null, mount, base, 'turbo');
          }
        }
        if (!this.canRepair('engine', base) && this.canRepair('engine', turbo)) {
          return this.setAim(turbo, 'turbo', v, null, mount, base, 'turbo');
        }
      }
      return this.setAim(base, 'engine', v, null, mount, null, null);
    }
    if (ENGINE_KIT_CATS.has(baseCat) || !isRepairablePart(baseCat)) return this.setAim(base, baseCat, v, null, mount, null, null);
    return null;
  }

  private pickLoosePart(kitCat: KitCat, loose: Loose): KitAim | null {
    const base = loose.part;
    if (!base) return null;
    const baseCat = partDef(base.part).cat;
    if (kitCat === 'tire') {
      if (baseCat === 'tire') return this.setAim(base, 'tire', null, loose, null, null, null);
      const tSub = base.sub?.tire;
      if (tSub && partDef(tSub.part).cat === 'tire') return this.setAim(tSub, 'tire', null, loose, null, base, 'tire');
      return null;
    }
    if (kitCat === 'battery' || kitCat === 'batteryRepair') {
      return baseCat === 'battery' ? this.setAim(base, 'battery', null, loose, null, null, null) : null;
    }
    if (baseCat === 'engine') {
      const turbo = base.sub?.turbo;
      if (turbo && partDef(turbo.part).cat === 'turbo') {
        if (this.holdT >= 0 && this.holdOn === turbo) {
          return this.setAim(turbo, 'turbo', null, loose, null, base, 'turbo');
        }
        if (!this.canRepair('engine', base) && this.canRepair('engine', turbo)) {
          return this.setAim(turbo, 'turbo', null, loose, null, base, 'turbo');
        }
      }
      return this.setAim(base, 'engine', null, loose, null, null, null);
    }
    if (ENGINE_KIT_CATS.has(baseCat) || !isRepairablePart(baseCat)) return this.setAim(base, baseCat, null, loose, null, null, null);
    return null;
  }

  /** what the mark is on that this kit mends, if anything (zero-allocation hot path) */
  private aim(kit: string): KitAim | null {
    const k = KITS[kit];
    const ctx = this.ctx;
    if (!k || !ctx) return null;
    const t = ctx.player.target;
    if (t?.kind === 'part') {
      const hit = this.pickVehiclePart(k.cat, t.v, t.mount.id);
      if (hit) return hit;
    }
    if (t?.kind === 'loose' && t.loose.part) {
      const hit = this.pickLoosePart(k.cat, t.loose);
      if (hit) return hit;
    }
    if (t?.kind === 'looseSub' && t.loose.part) {
      const subInst = t.loose.part.sub?.[t.sub];
      if (subInst) {
        const subCat = partDef(subInst.part).cat;
        if (this.matchesCat(k.cat, subCat)) {
          const subKey = t.sub === 'tire' ? 'tire' : t.sub === 'turbo' ? 'turbo' : null;
          return this.setAim(subInst, subCat, null, t.loose, null, t.loose.part, subKey);
        }
      }
    }
    // Never penetrate a closed hood/door/trunk panel the player is aiming to open first
    if (t?.kind === 'part' && t.v.view.hasPanel(t.mount.id) && t.v.view.panelOpen(t.mount.id) < 0.5) return null;

    const eye = ctx.player.eye;
    const dir = ctx.player.dir;

    // Fallback loose pick when both hotbar slots are full (player.ts only picks loose things when a slot is free)
    if (typeof ctx.loose?.pick === 'function') {
      const filter = k.cat === 'engine' ? this.looseFilterEngine : k.cat === 'tire' ? this.looseFilterTire : this.looseFilterBattery;
      const maxLooseD = t && 'dist' in t && typeof t.dist === 'number' ? Math.min(2.8, t.dist + 0.03) : 2.8;
      const r = ctx.loose.pick(eye, dir, maxLooseD, filter);
      if (r?.loose.part) {
        const hit = this.pickLoosePart(k.cat, r.loose);
        if (hit) return hit;
      }
    }

    // Generous open-hood / engine-bay cone assist: engine, turbo (sub on engine), gearbox, and battery
    if (k.cat !== 'engine' && k.cat !== 'battery' && k.cat !== 'batteryRepair') return null;
    const o = ctx.core.origin;
    const box = this.aimBox;
    const ctr = this.aimCtr;
    let bestScore = Infinity;
    let bestInst: PartInstance | null = null;
    let bestCat: Category = 'engine';
    let bestV: ModVehicle | null = null;
    let bestMount: string | null = null;
    let bestParent: PartInstance | null = null;
    let bestSub: 'tire' | 'turbo' | null = null;

    const vehicles = ctx.vehicles;
    for (let vi = 0; vi < vehicles.length; vi++) {
      const v = vehicles[vi];
      if ((v.sim.speed ?? 0) > 1.0) continue;
      if (Math.hypot(v.sim.px - eye.x, v.sim.pz - eye.z) > 6) continue;
      const mounts = v.view.frame.mounts;
      for (let mi = 0; mi < mounts.length; mi++) {
        const m = mounts[mi];
        if (!this.matchesCat(k.cat, m.cat)) continue;
        const inst = v.build.parts[m.id];
        if (!inst || v.view.shutOver(m.id)) continue;
        const hasBounds = !!v.view.boundsOf(m.id, box);
        if (hasBounds) {
          box.getCenter(ctr);
          const dx = ctr.x + o.x - eye.x;
          const dy = ctr.y + o.y - eye.y;
          const dz = ctr.z + o.z - eye.z;
          const d = Math.hypot(dx, dy, dz);
          if (d <= 2.5 && d >= 0.05) {
            const cos = (dx * dir.x + dy * dir.y + dz * dir.z) / d;
            if (cos >= 0.96) {
              const needs = this.canRepair(k.cat, inst);
              const holdBias = this.holdT >= 0 && this.holdOn === inst ? -0.35 : 0;
              const score = d * (2 - cos) + (needs ? 0 : 1.5) + holdBias;
              if (score < bestScore) {
                bestScore = score;
                bestInst = inst;
                bestCat = partDef(inst.part).cat;
                bestV = v;
                bestMount = m.id;
                bestParent = null;
                bestSub = null;
              }
            }
          }
        }
        // Sub-mounted turbo on a fitted engine under the open hood
        if (k.cat === 'engine' && inst.sub?.turbo && partDef(inst.sub.turbo.part).cat === 'turbo') {
          const turbo = inst.sub.turbo;
          const tNode = v.view.nodeOf(m.id)?.getObjectByName('M_turbo');
          let havePos = false;
          if (tNode) {
            tNode.updateWorldMatrix(true, false);
            tNode.getWorldPosition(ctr);
            havePos = true;
          } else if (hasBounds) {
            box.getCenter(ctr);
            havePos = true;
          }
          if (havePos) {
            const dx = ctr.x + o.x - eye.x;
            const dy = ctr.y + o.y - eye.y;
            const dz = ctr.z + o.z - eye.z;
            const d = Math.hypot(dx, dy, dz);
            if (d <= 2.5 && d >= 0.05) {
              const cos = (dx * dir.x + dy * dir.y + dz * dir.z) / d;
              if (cos >= 0.96) {
                const needs = this.canRepair(k.cat, turbo);
                const holdBias = this.holdT >= 0 && this.holdOn === turbo ? -0.35 : 0;
                const score = d * (2 - cos) + (needs ? 0 : 1.5) + holdBias;
                if (score < bestScore) {
                  bestScore = score;
                  bestInst = turbo;
                  bestCat = 'turbo';
                  bestV = v;
                  bestMount = m.id;
                  bestParent = inst;
                  bestSub = 'turbo';
                }
              }
            }
          }
        }
      }
    }
    return bestInst ? this.setAim(bestInst, bestCat, bestV, null, bestMount, bestParent, bestSub) : null;
  }

  /** how far along it is: a part's condition (the card's state line), a battery's charge (0 … 1) */
  private levelOf(cat: string, inst: PartInstance): number {
    if (cat === 'battery') return Number.isFinite(inst.fluids?.charge) ? inst.fluids!.charge! : 0;
    if (cat === 'batteryRepair') return Number.isFinite(inst.cond) ? inst.cond : 1;
    if (cat === 'tire') {
      if (inst.flat) return 0;
      const cond = Number.isFinite(inst.cond) ? inst.cond : 1;
      return Number.isFinite(inst.tread) ? Math.min(cond, inst.tread!) : cond;
    }
    return Number.isFinite(inst.cond) ? inst.cond : 1;
  }

  private stopHold(): void {
    this.holdT = -1;
    this.holdOn = null;
    this.offT = 0;
    this.cueIdx = 0;
    this.ctx?.setKitWork?.(false, 0);
  }

  /** resolve the world position of the repaired part into `out` for completion glint sparkles */
  private partWorldPos(
    ctx: GameContext,
    v: ModVehicle | null,
    loose: Loose | null,
    mount: string | null,
    sub: 'tire' | 'turbo' | null,
    out: THREE.Vector3,
  ): void {
    const o = ctx.core.origin;
    if (v && mount) {
      if (sub === 'turbo') {
        const tNode = v.view.nodeOf(mount)?.getObjectByName('M_turbo');
        if (tNode) {
          tNode.updateWorldMatrix(true, false);
          tNode.getWorldPosition(out);
          out.x += o.x;
          out.y += o.y;
          out.z += o.z;
          return;
        }
      }
      if (v.view.boundsOf(mount, this.aimBox)) {
        this.aimBox.getCenter(out);
        out.x += o.x;
        out.y += o.y;
        out.z += o.z;
        return;
      }
      const node = v.view.nodeOf(mount);
      if (node) {
        node.updateWorldMatrix(true, false);
        node.getWorldPosition(out);
        out.x += o.x;
        out.y += o.y;
        out.z += o.z;
        return;
      }
    }
    if (loose) {
      if (loose.obj) {
        loose.obj.updateWorldMatrix(true, false);
        loose.obj.getWorldPosition(out);
        out.x += o.x;
        out.y += (loose.mid ?? 0.15) + o.y;
        out.z += o.z;
        return;
      }
      out.set(loose.x, loose.y + (loose.mid ?? 0.15), loose.z);
      return;
    }
    const eye = ctx.player.eye;
    const dir = ctx.player.dir;
    out.set(eye.x + dir.x * 1.1, eye.y + dir.y * 1.1, eye.z + dir.z * 1.1);
  }

  /** flash the repaired part's look (plus the companion rim owner whenever a mounted or loose tyre is repaired) */
  private flashRepaired(ctx: GameContext, v: ModVehicle | null, loose: Loose | null, mount: string | null, sub: 'tire' | 'turbo' | null): void {
    if (!ctx.flashPart) return;
    if (v && mount) {
      if (sub === 'tire') {
        const h = hubsOf(v.view.frame);
        const idx = h.fl.id === mount ? 0 : h.fr.id === mount ? 1 : h.rl.id === mount ? 2 : h.rr.id === mount ? 3 : -1;
        if (idx >= 0) {
          ctx.flashPart(v, null, `w:${idx}+tire`);
          ctx.flashPart(v, null, `w:${idx}`);
        }
        return;
      }
      ctx.flashPart(v, null, sub === 'turbo' ? `m:${mount}+turbo` : `m:${mount}`);
      return;
    }
    if (loose) {
      if (sub === 'tire') {
        ctx.flashPart(null, loose, `l:${loose.uid}+tire`);
        ctx.flashPart(null, loose, `l:${loose.uid}`);
        return;
      }
      ctx.flashPart(null, loose, `l:${loose.uid}`);
    }
  }

  private kitStep(h: NonNullable<Held>, dt: number): void {
    const ctx = this.ctx!;
    if (this.holdT < 0 || h.kind !== 'item') return;
    if (ctx.menuOpen || ctx.isModalBlocked?.() || ctx.seated || ctx.isResting?.() || ctx.isUiOverlayOpen?.()) {
      this.down = false;
      this.stopHold();
      return;
    }
    // (its ring round the mark is its own: HandsUse.ring)
    const k = KITS[h.item.item];
    if (!k) return this.stopHold();
    // (let go: the hold is off; looked away from it longer than the mark's jitter, as Nomad Drive's grace of 0.2 s)
    if (!this.down) return this.stopHold();
    const a = this.aim(h.item.item);
    if (!a || a.inst !== this.holdOn) {
      this.offT += dt;
      if (this.offT > KIT_GRACE_S) this.stopHold();
      return;
    }
    this.offT = 0;
    this.holdT += dt;
    const progress = Math.min(1, this.holdT / KIT_S);
    if (this.holdT < KIT_S) {
      ctx.setKitWork?.(true, progress, k.kind);
      if (this.cueIdx < FOLEY_CUES.length && progress >= FOLEY_CUES[this.cueIdx]) {
        while (this.cueIdx < FOLEY_CUES.length && progress >= FOLEY_CUES[this.cueIdx]) this.cueIdx++;
        ctx.toolFoley?.(k.foley, 0.7);
        ctx.addToolFeedback?.(0.0012, 0.12, 0.25);
      }
      return;
    }

    // Snapshot aim target fields before stopHold() clears state
    const inst = a.inst;
    const partCat = a.cat;
    const v = a.v;
    const loose = a.loose;
    const mount = a.mount;
    const parent = a.parent;
    const sub = a.sub;

    // done: mended (charged) by its amount, up to full/cap; the kit used up
    this.stopHold();
    if (this.rejectReason(k.cat, inst, partCat, parent) !== null) return;
    const wasFlat = k.cat === 'tire' && !!inst.flat;
    const was = this.levelOf(k.cat, inst);
    inst.fluids ??= {};
    if (k.cat === 'batteryRepair') {
      applyBatteryRepairKit(inst, k.amount);
    } else {
      mendPart(inst, k.cat, k.amount);
    }
    // Companion rim refresh: tyre + parent rim become spotless together
    if (k.cat === 'tire' && parent) {
      refreshPartVisual(parent);
    }
    const now = this.levelOf(k.cat, inst);
    ctx.player.slots[ctx.player.sel] = null;
    // (the button still down is spent: held on, the empty hands must not take the part it mended off)
    ctx.player.spent = true;
    if (v) v.changed();
    if (loose) ctx.loose.touch(loose);

    // Brand-new shimmer flash, celebratory warm-white/gold glint sparkles, crisp chime + tactile foley
    this.flashRepaired(ctx, v, loose, mount, sub);
    this.partWorldPos(ctx, v, loose, mount, sub, this.aimCtr);
    ctx.emitSparks?.(this.aimCtr.x, this.aimCtr.y, this.aimCtr.z, 0, 0.8, 0, 1.4, 18, 'glint');
    blip('click', 1);
    ctx.sound(k.cat === 'battery' ? 'switch' : 'part_install', 0.6);
    ctx.toolFoley?.('clean_ding', 0.9);
    ctx.addToolFeedback?.(0.0015, 0.14, 0.3);

    const label = CAT_ZH[partCat] ?? k.what;
    const pct = (x: number): string => `${Math.round(x * 100)}%`;
    let msg: string;
    if (k.cat === 'battery') {
      const cap = batteryCapShare(inst.cond);
      if (cap < 0.99 && now >= cap - 0.005) {
        msg = `电瓶已充至耐久上限 ${pct(now)}（需电瓶维修包）`;
      } else {
        msg = now >= 0.995 ? '电瓶已充满' : `电瓶充电 ${pct(was)} → ${pct(now)}`;
      }
    } else if (k.cat === 'batteryRepair') {
      msg = now >= 0.995 ? (was < 0.99 ? '电瓶耐久已修满' : '电瓶焕然一新') : `电瓶耐久修复 ${pct(was)} → ${pct(now)}`;
    } else if (wasFlat) {
      msg = now >= 0.995 ? `${label}焕然一新（已补好）` : `${label}焕然一新（已补好 ${pct(now)}）`;
    } else {
      msg = now >= 0.995 ? `${label}焕然一新` : `${label}焕然一新 ${pct(was)} → ${pct(now)}`;
    }
    ctx.ui.say(msg, 2.2);
  }

  /** the one line, down the right and under the mark alike, for the kit on what it mends */
  private kitLine(kit: string, a: KitAim | null): Action {
    const k = KITS[kit];
    const verb = k.cat === 'battery' ? '充电' : '修理';
    if (!a) return { keys: ['LMB'], hold: true, text: verb, off: true, why: k.aimWhy };
    const label = CAT_ZH[a.cat] ?? k.what;
    const why = this.rejectReason(k.cat, a.inst, a.cat, a.parent);
    if (why) {
      // Surface explicit actionable rejections (B8 non-repairable radiator, B7 degraded battery durability cap) on hover too
      const showGuidance = !isRepairablePart(a.cat) || (k.cat === 'battery' && batteryCapShare(a.inst.cond) < 0.99);
      return showGuidance
        ? { keys: ['LMB'], text: why, off: true, showOff: true, why }
        : { keys: ['LMB'], hold: true, text: `${verb} <b>${label}</b>`, off: true, why };
    }
    return { keys: ['LMB'], hold: true, text: `${verb} <b>${label}</b>` };
  }

  private kitWords(h: NonNullable<Held>): Action[] {
    if (h.kind !== 'item') return [];
    return [this.kitLine(h.item.item, this.aim(h.item.item))];
  }

  private kitAims(h: NonNullable<Held>): Action[] | null {
    if (h.kind !== 'item') return null;
    const a = this.aim(h.item.item);
    return a ? [this.kitLine(h.item.item, a)] : null;
  }

  // ------------------------------------------------------------------ the compass

  private compassStep(dt: number): void {
    const ctx = this.ctx!;
    const model = ctx.heldThing.model;
    if (model !== this.compassModel) {
      this.compassModel = model;
      this.lidObj = model?.getObjectByName('LID') ?? null;
      this.needleObj = model?.getObjectByName('KNOB_needle') ?? null;
      if (this.lidObj) this.lidQ0.copy(this.lidObj.quaternion);
      if (this.needleObj) this.needleQ0.copy(this.needleObj.quaternion);
      this.lidT = 0;
    }
    if (!model) return;
    this.time += dt;
    // the lid flipping open
    this.lidT = Math.min(1, this.lidT + dt / LID_S);
    if (this.lidObj) {
      this.q.setFromAxisAngle(Z, LID_OPEN * outBounce(this.lidT));
      this.lidObj.quaternion.copy(this.lidQ0).multiply(this.q);
    }
    // the needle to the north: the north in the compass's own frame, the needle after it (Unity's SmoothDampAngle)
    model.updateWorldMatrix(true, false);
    const wq = model.getWorldQuaternion(this.q).invert();
    this.v.copy(NORTH).applyQuaternion(wq);
    const want = Math.atan2(-this.v.z, this.v.x);
    let d = want - this.needle;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    const target = this.needle + d;
    this.needle = smoothDamp(this.needle, target, this, NEEDLE_S, NEEDLE_MAX, dt);
    if (this.needleObj) {
      this.q.setFromAxisAngle(Y, this.needle);
      this.needleObj.quaternion.copy(this.needleQ0).multiply(this.q);
    }
  }

  /** the way one faces, in words */
  private heading(): string {
    const p = this.ctx?.player.dir;
    if (!p) return '';
    // (north −z, east +x)
    const deg = ((Math.atan2(p.x, -p.z) * 180) / Math.PI + 360) % 360;
    const names = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];
    return `${names[Math.round(deg / 45) % 8]} ${Math.round(deg)}°`;
  }

  readonly harness = {
    /** the compass in the hands: its lid, its needle, which way north is in its frame */
    compass: (): { lid: number; needle: number } => ({ lid: this.lidT, needle: this.needle }),
  };
}

/** Unity's SmoothDamp, its velocity kept on `s.needleV` */
function smoothDamp(current: number, target: number, s: { needleV: number }, smoothTime: number, maxSpeed: number, dt: number): number {
  const st = Math.max(0.0001, smoothTime);
  const omega = 2 / st;
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  let change = current - target;
  const maxChange = maxSpeed * st;
  change = Math.max(-maxChange, Math.min(maxChange, change));
  const tgt = current - change;
  const temp = (s.needleV + omega * change) * dt;
  s.needleV = (s.needleV - omega * temp) * exp;
  let out = tgt + (change + temp) * exp;
  if (target - current > 0 === out > target) {
    out = target;
    s.needleV = (out - target) / Math.max(dt, 1e-6);
  }
  return out;
}
