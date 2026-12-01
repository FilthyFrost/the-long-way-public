/**
 * The ND grinder & polisher in the game (Milestone 3 §3.3, §6.4; rules: core/v3/nd/grinder.ts).
 * Both tools run purely on non-repairable durability (nd_grinder: 220 s; nd_polisher: 240 s; scaled by
 * difficulty wearK) with ZERO batteries or reloading. In the hands, holding LMB spins up the disc/pad in
 * 0.32 s (engaging at 0.12, coasting down in 1.5 s) and drains durability while running. Aiming within 2.5 m
 * of a vehicle's body or part shows a circular footprint ring and compact diegetic durability gauge. When
 * durability reaches 0, the tool shatters with 3D debris shards, spark/flake particles, breakage SFX, and a
 * toast, and disappears from the hand.
 */
import * as THREE from 'three';
import type { System } from '../../../../core/kernel/systems';
import { DIFFICULTY, difficultyOf } from '../../../../core/modcar/difficulty';
import type { ItemInstance } from '../../../../core/modcar/items';
import type { Cleaner, Tool } from '../../../../core/modcar/tools';
import { biteAt, drainGrinder, GRINDER, grinderBroken, grinderDurability, maxRunSecOf, spinStep } from '../../../../core/v3/nd/grinder';
import { ND_GRINDER } from '../../../../core/v3/nd/items';
import type { Text } from '../../../../core/modcar/types';
import type { GarageDevice } from '../../garageStub';
import type { InteractSource, PlanPoint } from '../../kernel/interact';
import type { Loose } from '../../loose';
import { itemCardKept, registerItemCardLines, type ItemCard } from '../../itemInfo';
import { itemNow } from '../../itemTime';
import type { Action } from '../../hudItems';
import type { GameContext } from '../../kernel/context';
import type { HandsUse, Held, ScrubHit } from '../../player';
import { markerOf, Whine } from '../../nd/kit';

function wearKOf(ctx: GameContext | null): number {
  if (!ctx) return 1;
  const liveDiff = (ctx as { difficulty?: unknown }).difficulty;
  if (liveDiff !== undefined) return DIFFICULTY[difficultyOf(liveDiff)].wear;
  const v0 = ctx.vehicles?.[0]?.sys?.wearK;
  if (typeof v0 === 'number' && Number.isFinite(v0) && v0 > 0) return v0;
  if (ctx.params?.difficulty !== undefined) return DIFFICULTY[difficultyOf(ctx.params.difficulty)].wear;
  return 1;
}

let grinderCardLinesRegistered = false;
export function ensureGrinderCardLines(): void {
  if (grinderCardLinesRegistered) return;
  grinderCardLinesRegistered = true;
  for (const item of [GRINDER_CFG.item, POLISHER_CFG.item]) {
    registerItemCardLines({ item }, (inst, card) => {
      const dur = grinderDurability(inst);
      const leftSec = Math.round(dur * maxRunSecOf(inst.item));
      card.bars.push({
        label: '耐久',
        value: dur,
        max: 1,
        text: dur > 0 ? `${Math.round(dur * 100)}%（约 ${leftSec} 秒）` : '已报废',
        tone: dur > 0.45 ? 'good' : dur > 0.2 ? 'mid' : 'bad',
      });
    });
  }
}

interface ShatterShard {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rot: THREE.Vector3;
  age: number;
  life: number;
}

/** the one tool or the other: what it is, its working face and the child that spins, what it does to the surface */
export interface SurfaceToolCfg {
  readonly id: string;
  readonly item: string;
  readonly name: string;
  readonly marker: string;
  readonly spinner: string;
  readonly at: readonly [number, number, number];
  readonly work: 'grind' | 'polish';
}

export const GRINDER_CFG: SurfaceToolCfg = { id: 'nd-grinder', item: ND_GRINDER, name: '打磨机', marker: 'M_disc', spinner: 'KNOB_disc', at: [0.145, 0.013, 0], work: 'grind' };
export const POLISHER_CFG: SurfaceToolCfg = { id: 'nd-polisher', item: 'nd_polisher', name: '抛光机', marker: 'M_pad', spinner: 'KNOB_pad', at: [0.15, 0.019, 0], work: 'polish' };

/** the polisher's bite: 0.7 held still, down to 0.3 by 2 m/s (Nomad Drive's) */
function polishBite(speed: number): number {
  return 0.7 - 0.4 * Math.min(1, Math.max(0, speed / 2));
}
/** how much clearcoat polish a second at full bite adds to a part, and to a whole body (5x boosted for responsive feel) */
const POLISH_PART = 0.6;
const POLISH_BODY = 0.1;

/** how far it reaches a surface (m): comfortably reaches RV cabover roofs and tall panels */
const REACH = 2.5;
/** spin threshold at which the disc/pad actively engages the surface (paired with GRINDER.upS = 0.32 s) */
const SPIN_ENGAGE = 0.12;
/** disc-center lift off the contact point along hit.normal (m): clears the 11 mm disc nut & rear guard cleanly */
const DISC_OFFSET = 0.015;
/** footprint preview ring lift along hit.normal (m) */
const RING_OFFSET = 0.008;
/** preview ring radii (m): 0.28 m diameter for grinder, 0.22 m diameter for polisher */
const GRINDER_RING_R = GRINDER.width * 0.5;
const POLISHER_RING_R = 0.11;
/** working bevel tilt (rad around tool local +Z): tilts rear handle/guard up away from the panel, front cutting rim into work */
const BEVEL_GRIND = -18 * (Math.PI / 180);
const BEVEL_POLISH = -10 * (Math.PI / 180);
/** compact world-space diegetic battery bar dimensions (m) & charge thresholds */
const BAR_W = 0.092;
const BAR_H = 0.017;
const BAR_INNER_W = 0.084;
const BAR_INNER_H = 0.01;
const BAR_COL_HIGH = 0x4ade80;
const BAR_COL_MID = 0xfbbf24;
const BAR_COL_LOW = 0xef4444;
/** what a full-strength stroke takes of dirt, crust, rust (the game's masks: core/modcar/tools.ts CLEANERS for scale) */
const TAKE: [number, number, number] = [1, 1, 1];
/** what a full-strength stroke takes of a coat of paint that has set */
const COAT_TAKE = 1;
/** the disc's turns at full speed (rad/s, drawn) */
const DISC_W = 70;
/** the stroke's own tool for the game's flecks (rust bits) */
const AS_TOOL = { kind: 'brush', life: 1 } as unknown as Tool;

const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);
const T = (zh: string, en: string): Text => ({ zh, en });
const clamp01 = (v: number): number => (Number.isFinite(v) ? (v < 0 ? 0 : v > 1 ? 1 : v) : 0);

/** pre-allocated prompt action tuples (Gate P4 compliant, zero per-frame allocations) */
const ACT_EMPTY: Action[] = [{ keys: ['LMB'], hold: true, text: '开机', off: true, why: '已报废' }];
const ACT_IDLE: Action[] = [{ keys: ['LMB'], hold: true, text: '开机' }];
const ACT_GRIND: Action[] = [{ keys: ['LMB'], hold: true, text: '打磨' }];
const ACT_POLISH: Action[] = [{ keys: ['LMB'], hold: true, text: '抛光' }];

/** Cleaner extension carrying the circular capsule SDF stroke flag for the rotary grinder */
type RoundCleaner = Cleaner & { round: boolean };

/** a grinder or polisher lying about: E picks it up (no battery insertion; pure durability tool) */
class GrinderThing implements GarageDevice {
  readonly id: string;
  readonly radius = 0.2;
  constructor(
    readonly sys: NdGrinder,
    readonly loose: Loose,
  ) {
    this.id = `${sys.cfg.id}:${loose.uid}`;
  }
  get x(): number {
    return this.loose.x;
  }
  get y(): number {
    return this.loose.y + this.loose.mid;
  }
  get z(): number {
    return this.loose.z;
  }
  private get item(): ItemInstance {
    return this.loose.item!;
  }
  get word(): Text {
    const name = this.sys.cfg.name;
    return T(`拿起 <b>${name}</b>`, 'Pick it up');
  }
  readonly holdS: number | undefined = undefined;
  get card(): ItemCard {
    return itemCardKept(this.item, itemNow(), this.sys.time);
  }
  readonly alt = null;
  use(): void {
    this.sys.pickUp(this.loose);
  }
}

export class NdGrinder implements System<GameContext>, InteractSource {
  readonly id: string;
  private readonly ringRadius: number;
  constructor(readonly cfg: SurfaceToolCfg = GRINDER_CFG) {
    this.id = cfg.id;
    this.ringRadius = cfg.work === 'grind' ? GRINDER_RING_R : POLISHER_RING_R;
    this.atDisc.set(cfg.at[0], cfg.at[1], cfg.at[2]);
    this.bevelQ.setFromAxisAngle(Z, cfg.work === 'grind' ? BEVEL_GRIND : BEVEL_POLISH);
    this.pinSpec = { pos: this.pinP, q: this.pinQ, at: this.atDisc };
    this.hands = this.makeHands();
  }
  readonly budget = { cpuMs: 0.2 };
  private ctx: GameContext | null = null;
  /** the button held, the disc's speed (0 … 1) */
  private on = false;
  spin = 0;
  /** aimed cleanable surface (even before pressing LMB) and active pinned surface contact (render space) */
  private hoverHit: ScrubHit | null = null;
  private hit: ScrubHit | null = null;
  private last = new THREE.Vector3();
  private lastKey = '';
  /** instance-owned flags preventing cross-tool clobbering between ndGrinder & ndPolisher */
  private inHand = false;
  private pinned = false;
  private ownsScrubState = false;
  private wasTouching = false;
  private overlayVisible = false;
  /** continuous micro-chatter phase & framerate-independent particle accumulators */
  private chatterPhase = 0;
  private sparkAcc = 0;
  private flakeAcc = 0;
  private glintAcc = 0;
  private readonly whine = new Whine();
  /** zero-allocation hot-loop scratch math objects */
  private readonly o = new THREE.Vector3();
  private readonly d = new THREE.Vector3();
  private readonly t = new THREE.Vector3();
  private readonly zAxis = new THREE.Vector3();
  private readonly side = new THREE.Vector3();
  private readonly m = new THREE.Matrix4();
  private readonly ringM = new THREE.Matrix4();
  private readonly pinQ = new THREE.Quaternion();
  private readonly bevelQ = new THREE.Quaternion();
  private readonly chatterQ = new THREE.Quaternion();
  private readonly pinP = new THREE.Vector3();
  private readonly spinQ = new THREE.Quaternion();
  private readonly sa = new THREE.Vector3();
  private readonly sb = new THREE.Vector3();
  private readonly sd = new THREE.Vector3();
  private readonly discAxis = new THREE.Vector3();
  private readonly sparkTan = new THREE.Vector3();
  private readonly sparkVel = new THREE.Vector3();
  private readonly barUp = new THREE.Vector3();
  private readonly atDisc = new THREE.Vector3(0.145, 0.013, 0);
  private readonly pinSpec: { pos: THREE.Vector3; q: THREE.Quaternion; at: THREE.Vector3 };
  private readonly cleaner: RoundCleaner = {
    width: GRINDER.width,
    take: [0, 0, 0],
    depth: 0.03,
    wet: 0,
    lasts: 1e9,
    word: { zh: '打磨', en: 'Grind' },
    coat: 0,
    round: true,
  };
  private atModel: THREE.Object3D | null = null;
  private disc: { obj: THREE.Object3D; q0: THREE.Quaternion; model: THREE.Object3D; a: number } | null = null;
  /** pooled 3D footprint preview ring + compact diegetic world-space durability gauge */
  private overlayScene: THREE.Scene | null = null;
  private ringGroup: THREE.Group | null = null;
  private ringGeo: THREE.RingGeometry | null = null;
  private ringInkGeo: THREE.RingGeometry | null = null;
  private ringMat: THREE.MeshBasicMaterial | null = null;
  private ringInkMat: THREE.MeshBasicMaterial | null = null;
  private barGroup: THREE.Group | null = null;
  private barBgGeo: THREE.PlaneGeometry | null = null;
  private barTrackGeo: THREE.PlaneGeometry | null = null;
  private barFillGeo: THREE.PlaneGeometry | null = null;
  private barBgMat: THREE.MeshBasicMaterial | null = null;
  private barTrackMat: THREE.MeshBasicMaterial | null = null;
  private barFillMat: THREE.MeshBasicMaterial | null = null;
  private barFillMesh: THREE.Mesh | null = null;
  /** transient 3D debris shards spawned when the tool shatters at 0 durability */
  private shardGeo: THREE.BoxGeometry | null = null;
  private readonly shards: ShatterShard[] = [];
  /** the grinders lying about, as devices */
  private readonly lying = new Map<Loose, GrinderThing>();
  private rev = -1;
  /** its own clock (s): the cards kept */
  time = 0;
  /** ground (or polished) so far (the harness): strokes, metres, the fading taken off */
  strokes = 0;
  metres = 0;
  polished = 0;

  readonly hands: HandsUse;

  private makeHands(): HandsUse {
    return {
      id: this.cfg.id,
      claims: (h) => h.kind === 'item' && h.item.item === this.cfg.item,
      press: (h, from) => {
        if (from !== 'mouse' || h.kind !== 'item') return false;
        const ctx = this.ctx;
        if (ctx && (ctx.seated || ctx.menuOpen || ctx.isModalBlocked?.() || ctx.isResting?.() || ctx.isUiOverlayOpen?.())) {
          return false;
        }
        if (grinderBroken(h.item) || grinderDurability(h.item) <= 0) {
          if (ctx) this.shatterHeld(ctx, h.item, null);
          return true;
        }
        this.on = true;
        return true;
      },
      release: (_h, from) => {
        if (from !== 'mouse') return false;
        this.on = false;
        const ctx = this.ctx;
        if (ctx) {
          if (this.hit) {
            ctx.scrubEnd(this.hit, AS_TOOL);
            this.hit = null;
          }
          this.lastKey = '';
          if (this.pinned) {
            ctx.heldThing?.pinFor(null);
            this.pinned = false;
          }
          if (this.wasTouching) {
            ctx.addToolFeedback?.(0, 0, 0);
            this.wasTouching = false;
          }
          this.sparkAcc = 0;
          this.flakeAcc = 0;
          this.glintAcc = 0;
          if (this.ownsScrubState) {
            if (this.hoverHit) ctx.setToolScrubState?.(this.hoverHit, false, this.cfg.work);
            else {
              ctx.setToolScrubState?.(null, false);
              this.ownsScrubState = false;
            }
          }
        }
        return true;
      },
      step: (h, dt) => this.handStep(h, dt),
      words: (h) => this.words(h),
      gone: () => this.stop(),
    };
  }

  init(ctx: GameContext): void {
    this.ctx = ctx;
    ensureGrinderCardLines();
    ctx.player.hands?.push(this.hands);
  }

  private words(h: NonNullable<Held>): Action[] {
    if (h.kind !== 'item') return [];
    if (grinderBroken(h.item) || grinderDurability(h.item) <= 0) return ACT_EMPTY;
    if (!(this.hit ?? this.hoverHit)) return ACT_IDLE;
    return this.cfg.work === 'grind' ? ACT_GRIND : ACT_POLISH;
  }

  private handStep(h: NonNullable<Held>, dt: number): void {
    const ctx = this.ctx!;
    if (h.kind !== 'item') return;
    if (ctx.seated || ctx.menuOpen || ctx.isModalBlocked?.() || ctx.isResting?.() || ctx.isUiOverlayOpen?.()) {
      this.stop();
      return;
    }
    this.inHand = true;
    const it = h.item;
    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
    const isPolisher = this.cfg.work === 'polish';

    const hadDur = grinderDurability(it) > 0 && !grinderBroken(it);
    let depletedNow = false;
    if (this.on && hadDur && safeDt > 0) {
      depletedNow = drainGrinder(it, safeDt, wearKOf(ctx)).depletedNow;
    }
    const dur = grinderDurability(it);
    const emptyNow = dur <= 0 || grinderBroken(it);
    if (depletedNow || (this.on && emptyNow)) {
      this.shatterHeld(ctx, it, this.hit ?? this.hoverHit);
      return;
    }
    const activeRun = this.on && !emptyNow;
    this.spin = emptyNow ? 0 : spinStep(this.spin, activeRun, safeDt);
    // the disc turning on the model in the hands
    this.turnDisc(safeDt);

    // Always raycast up to REACH (2.5 m) while holding an intact tool so hover preview ring & ScrubHud work before LMB
    const p = ctx.player;
    const org = ctx.core.origin;
    this.o.set(p.eye.x - org.x, p.eye.y - org.y, p.eye.z - org.z);
    this.d.set(p.dir.x, p.dir.y, p.dir.z);
    if (this.d.lengthSq() > 1e-8) this.d.normalize();
    else this.d.set(0, 0, -1);

    const hover = !emptyNow ? ctx.grimeCast(this.o, this.d, REACH) : null;
    this.hoverHit = hover;

    const pinning = !!(hover && activeRun);
    const engaged = !!(pinning && this.spin > SPIN_ENGAGE);

    let load = 0;
    let effDirt = 0;
    let effCrust = 0;
    let effRust = 0;
    let heavyGrime = 0;
    let hasRust = false;

    if (hover) {
      // Build orthonormal right-handed surface frame (t along surface up/look, n outward normal, zAxis = t x n)
      const n = hover.normal;
      this.t.copy(Y).addScaledVector(n, -Y.dot(n));
      if (this.t.lengthSq() < 1e-4) this.t.copy(this.d).addScaledVector(n, -n.dot(this.d));
      if (this.t.lengthSq() < 1e-4) this.t.set(1, 0, 0).addScaledVector(n, -n.x);
      this.t.normalize();
      this.zAxis.crossVectors(this.t, n).normalize();

      if (engaged) {
        if (!isPolisher) {
          // Query actual remaining surface grime (never hardcode load = 1 on clean glass or bare steel)
          const left = ctx.grimeLeftAt?.(hover) ?? null;
          if (left) {
            effDirt = clamp01(left.dirt);
            effCrust = clamp01(left.crust);
            effRust = hover.glass ? 0 : clamp01(left.rust);
          } else if (hover.inst) {
            effDirt = clamp01(hover.inst.dirt);
            effCrust = clamp01(hover.inst.crust ?? 0);
            effRust = hover.glass ? 0 : clamp01(hover.inst.rust);
          } else if (hover.v) {
            effDirt = clamp01(hover.v.build.dirt);
            effCrust = clamp01(hover.v.build.crust ?? 0);
            effRust = hover.glass ? 0 : clamp01(hover.v.build.rust);
          }
          heavyGrime = effRust > effCrust ? effRust : effCrust;
          hasRust = effRust > 0.08 || effCrust > 0.12;
          if (heavyGrime > 0.08) load = 0.8 + 0.2 * heavyGrime;
          else if (effDirt > 0.06) load = 0.45 + 0.2 * effDirt;
          else load = hover.glass ? 0.18 : 0.24;
        } else {
          load = 0.35 + 0.25 * (1 - this.shineOf(hover));
        }
        this.chatterPhase = (this.chatterPhase + safeDt) % 628.3185307179586;
      }

      if (pinning) {
        // Working pose: disc lifted +15 mm along hit.normal, pitched to ergonomic bevel, + high-freq tangential micro-chatter
        this.m.makeBasis(this.t, n, this.zAxis);
        this.pinQ.setFromRotationMatrix(this.m).multiply(this.bevelQ);
        this.pinP.copy(hover.point).addScaledVector(n, DISC_OFFSET);
        if (engaged) {
          if (!isPolisher) {
            const amp = (0.0013 + 0.0012 * load) * this.spin;
            const cT = Math.sin(this.chatterPhase * 271.0);
            const cZ = Math.cos(this.chatterPhase * 423.0);
            this.pinP.addScaledVector(this.t, cT * amp).addScaledVector(this.zAxis, cZ * amp);
            this.chatterQ.setFromAxisAngle(Z, cZ * 0.007 * load * this.spin);
            this.pinQ.multiply(this.chatterQ);
          } else {
            const amp = (0.0005 + 0.0005 * load) * this.spin;
            this.pinP
              .addScaledVector(this.t, Math.sin(this.chatterPhase * 176.0) * amp)
              .addScaledVector(this.zAxis, Math.cos(this.chatterPhase * 176.0) * amp);
          }
        }
        // Cache marker position once per held model instance (zero per-frame allocations)
        const model = ctx.heldThing.model;
        if (model !== this.atModel) {
          this.atModel = model;
          this.atDisc.set(this.cfg.at[0], this.cfg.at[1], this.cfg.at[2]);
          if (model) this.atDisc.copy(markerOf(model, this.cfg.marker, this.atDisc));
        }
        ctx.heldThing.pinFor(this.pinSpec);
        this.pinned = true;

        if (engaged) {
          if (isPolisher) {
            const same = this.lastKey === hover.key && this.hit !== null;
            const len = same ? this.last.distanceTo(hover.point) : 0;
            const speed = safeDt > 0 ? len / safeDt : 0;
            const k = polishBite(speed) * this.spin * safeDt;
            const prevShine = this.shineOf(hover);
            if (hover.inst) hover.inst.polish = Math.min(1, (hover.inst.polish ?? 0) + POLISH_PART * k);
            else if (hover.v) hover.v.build.polish = Math.min(1, (hover.v.build.polish ?? 0) + POLISH_BODY * k);
            const nextShine = this.shineOf(hover);
            this.polished += k;
            this.metres += len;
            this.emitPolishGlints(ctx, hover, org, nextShine, prevShine < 0.999 && nextShine >= 0.999, safeDt);
            ctx.addToolFeedback?.(0.14 * load * this.spin, 0.08 * load * this.spin, 0.22 * load * this.spin);
          } else {
            // Grinder strips clearcoat polish along with grime/rust
            if (hover.inst) hover.inst.polish = 0;
            else if (hover.v) hover.v.build.polish = 0;
            const same = this.lastKey === hover.key && this.hit !== null;
            if (same) this.sa.copy(this.last);
            else this.sa.copy(hover.point);
            const len = this.sa.distanceTo(hover.point);
            const speed = safeDt > 0 ? len / safeDt : 0;
            const k = biteAt(speed) * this.spin;
            // Circular capsule SDF stroke (width 0.28 m, round: true) — zero vertical-slit artifacts at 240fps
            this.cleaner.width = GRINDER.width;
            this.cleaner.take[0] = TAKE[0] * k;
            this.cleaner.take[1] = TAKE[1] * k;
            this.cleaner.take[2] = TAKE[2] * k;
            this.cleaner.coat = COAT_TAKE * k;
            this.cleaner.round = true;
            if (len < 0.002) this.sb.copy(hover.point).addScaledVector(this.t, 0.003);
            else this.sb.copy(hover.point);
            this.sd.subVectors(this.sb, this.sa);
            if (this.sd.lengthSq() > 1e-10) this.sd.normalize();
            else this.sd.copy(this.t);
            this.side.crossVectors(n, this.sd);
            if (this.side.lengthSq() > 1e-10) this.side.normalize();
            else this.side.copy(this.zAxis);
            ctx.scrubStroke(hover, this.sa, this.sb, this.side, AS_TOOL, this.cleaner, safeDt);
            this.strokes++;
            this.metres += len;

            this.emitGrindParticles(ctx, hover, org, load, effDirt, effCrust, effRust, heavyGrime, safeDt);
            if (!this.wasTouching) ctx.toolFoley?.('scrape_start', 0.85);
            ctx.toolFoley?.(hasRust ? 'scrape_rust' : 'scrape_metal', (0.3 + 0.7 * load) * this.spin);
            ctx.addToolFeedback?.((0.2 + 0.65 * load) * this.spin, (0.12 + 0.48 * load) * this.spin, (0.25 + 0.6 * load) * this.spin);
          }
        }

        if (this.lastKey && this.lastKey !== hover.key && this.hit) ctx.scrubEnd(this.hit, AS_TOOL);
        this.hit = hover;
        this.lastKey = hover.key;
        this.last.copy(hover.point);
      } else {
        if (this.hit) {
          ctx.scrubEnd(this.hit, AS_TOOL);
          this.hit = null;
        }
        this.lastKey = '';
        if (this.pinned) {
          ctx.heldThing.pinFor(null);
          this.pinned = false;
        }
      }

      // Footprint preview ring, diegetic world-space durability bar & live ScrubHud reporting
      this.updateOverlay(ctx, hover, dur, engaged);
      ctx.setToolScrubState?.(hover, engaged, this.cfg.work);
      this.ownsScrubState = true;
    } else {
      if (this.hit) {
        ctx.scrubEnd(this.hit, AS_TOOL);
        this.hit = null;
      }
      this.lastKey = '';
      if (this.pinned) {
        ctx.heldThing.pinFor(null);
        this.pinned = false;
      }
      this.hideOverlay();
      if (this.ownsScrubState) {
        ctx.setToolScrubState?.(null, false);
        this.ownsScrubState = false;
      }
    }

    if (!engaged) {
      if (this.wasTouching) ctx.addToolFeedback?.(0, 0, 0);
      this.sparkAcc = 0;
      this.flakeAcc = 0;
      this.glintAcc = 0;
    }
    this.wasTouching = engaged;

    if (emptyNow) this.whine.stop();
    else this.whine.set(this.spin, load, isPolisher);
  }

  private emitGrindParticles(
    ctx: GameContext,
    hit: ScrubHit,
    org: { x: number; y: number; z: number },
    load: number,
    effDirt: number,
    effCrust: number,
    effRust: number,
    heavyGrime: number,
    dt: number,
  ): void {
    if (!ctx.emitSparks || dt <= 0) return;
    const n = hit.normal;
    // Disc spin axis (+Y in tool local frame after 18° bevel tilt) -> tangential ejection cross(normal, discAxis)
    this.discAxis.set(0, 1, 0).applyQuaternion(this.pinQ);
    this.sparkTan.crossVectors(n, this.discAxis);
    if (this.sparkTan.lengthSq() > 1e-6) this.sparkTan.normalize();
    else this.sparkTan.copy(this.zAxis).negate();

    // World-space spawn point (+12 mm off panel along hit.normal)
    const wx = hit.point.x + n.x * 0.012 + org.x;
    const wy = hit.point.y + n.y * 0.012 + org.y;
    const wz = hit.point.z + n.z * 0.012 + org.z;

    // 1. Explosive tangential orange-gold spark waterfalls on metal (suppressed on glass)
    if (!hit.glass) {
      const sparkRate =
        heavyGrime > 0.08
          ? (70 + 40 * heavyGrime) * this.spin
          : effDirt > 0.06
            ? (38 + 24 * effDirt) * this.spin
            : 20 * this.spin;
      this.sparkAcc = Math.min(12, this.sparkAcc + sparkRate * dt);
      const sCount = Math.floor(this.sparkAcc);
      if (sCount > 0) {
        this.sparkAcc -= sCount;
        const speed = 4.0 + 4.5 * load;
        this.sparkVel
          .copy(this.sparkTan)
          .addScaledVector(n, 0.24)
          .addScaledVector(Y, 0.14)
          .normalize()
          .multiplyScalar(speed);
        const spread = 1.05 + 1.45 * load;
        ctx.emitSparks(wx, wy, wz, this.sparkVel.x, this.sparkVel.y, this.sparkVel.z, spread, sCount, 'spark');
      }
    }

    // 2. Flying dark rust/crust flakes whenever rust or crust is actively being removed
    if (effRust > 0.06 || effCrust > 0.08) {
      const flakeRate = (26 + 34 * heavyGrime) * this.spin;
      this.flakeAcc = Math.min(8, this.flakeAcc + flakeRate * dt);
      const fCount = Math.floor(this.flakeAcc);
      if (fCount > 0) {
        this.flakeAcc -= fCount;
        const fSpeed = 2.2 + 2.0 * heavyGrime;
        this.sparkVel
          .copy(this.sparkTan)
          .multiplyScalar(0.75)
          .addScaledVector(n, 0.55)
          .addScaledVector(Y, 0.25)
          .normalize()
          .multiplyScalar(fSpeed);
        ctx.emitSparks(wx, wy, wz, this.sparkVel.x, this.sparkVel.y, this.sparkVel.z, 1.6, fCount, 'flake');
      }
    }
  }

  private emitPolishGlints(
    ctx: GameContext,
    hit: ScrubHit,
    org: { x: number; y: number; z: number },
    shine: number,
    justFinished: boolean,
    dt: number,
  ): void {
    const n = hit.normal;
    const wx = hit.point.x + n.x * 0.014 + org.x;
    const wy = hit.point.y + n.y * 0.014 + org.y;
    const wz = hit.point.z + n.z * 0.014 + org.z;

    if (justFinished) {
      ctx.emitSparks?.(wx, wy, wz, n.x * 1.1, n.y * 1.1 + 0.4, n.z * 1.1, 1.35, 14, 'glint');
      ctx.toolFoley?.('clean_ding', 0.75);
      ctx.flashPart?.(hit.v, hit.loose, hit.owner);
    }

    if (!ctx.emitSparks || dt <= 0) return;
    const burstRate = (4.5 + 3.5 * shine) * this.spin;
    this.glintAcc = Math.min(3, this.glintAcc + burstRate * dt);
    const bursts = Math.floor(this.glintAcc);
    if (bursts > 0) {
      this.glintAcc -= bursts;
      const sideSign = Math.sin(this.chatterPhase * 13) >= 0 ? 1 : -1;
      this.sparkVel
        .copy(n)
        .multiplyScalar(0.75)
        .addScaledVector(this.zAxis, sideSign * 0.35)
        .addScaledVector(Y, 0.25)
        .normalize()
        .multiplyScalar(0.85 + 0.45 * shine);
      ctx.emitSparks(wx, wy, wz, this.sparkVel.x, this.sparkVel.y, this.sparkVel.z, 0.9, bursts * 4, 'glint');
    }
  }

  private ensureOverlay(ctx: GameContext): boolean {
    const scene = ctx.core?.scene;
    if (!scene) return false;
    if (this.ringGroup && this.barGroup) {
      if (this.overlayScene !== scene) {
        this.ringGroup.removeFromParent();
        this.barGroup.removeFromParent();
        scene.add(this.ringGroup);
        scene.add(this.barGroup);
        this.overlayScene = scene;
      }
      return true;
    }

    // 1. Pooled crisp white cel preview ring (+ subtle dark ink halo for contrast on bright RV panels)
    const r = this.ringRadius;
    this.ringInkGeo = new THREE.RingGeometry(r, r + 0.004, 48);
    this.ringInkMat = new THREE.MeshBasicMaterial({
      color: 0x111418,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const inkMesh = new THREE.Mesh(this.ringInkGeo, this.ringInkMat);
    inkMesh.renderOrder = 5;
    inkMesh.frustumCulled = false;

    this.ringGeo = new THREE.RingGeometry(r - 0.01, r, 48);
    this.ringMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const ringMesh = new THREE.Mesh(this.ringGeo, this.ringMat);
    ringMesh.renderOrder = 6;
    ringMesh.frustumCulled = false;

    this.ringGroup = new THREE.Group();
    this.ringGroup.name = `${this.cfg.id}:ring`;
    this.ringGroup.visible = false;
    this.ringGroup.frustumCulled = false;
    this.ringGroup.add(inkMesh, ringMesh);
    scene.add(this.ringGroup);

    // 2. Compact pooled world-space diegetic durability bar (sleek cel frame + track + left-anchored fill, no battery nub)
    this.barBgGeo = new THREE.PlaneGeometry(BAR_W, BAR_H);
    this.barBgMat = new THREE.MeshBasicMaterial({
      color: 0x16191f,
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
      toneMapped: false,
    });
    const bgMesh = new THREE.Mesh(this.barBgGeo, this.barBgMat);
    bgMesh.renderOrder = 7;
    bgMesh.frustumCulled = false;

    this.barTrackGeo = new THREE.PlaneGeometry(BAR_INNER_W, BAR_INNER_H);
    this.barTrackMat = new THREE.MeshBasicMaterial({
      color: 0x2b303a,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      toneMapped: false,
    });
    const trackMesh = new THREE.Mesh(this.barTrackGeo, this.barTrackMat);
    trackMesh.position.set(0, 0, 0.0005);
    trackMesh.renderOrder = 8;
    trackMesh.frustumCulled = false;

    this.barFillGeo = new THREE.PlaneGeometry(1, 1);
    this.barFillGeo.translate(0.5, 0, 0);
    this.barFillMat = new THREE.MeshBasicMaterial({
      color: BAR_COL_HIGH,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      toneMapped: false,
    });
    this.barFillMesh = new THREE.Mesh(this.barFillGeo, this.barFillMat);
    this.barFillMesh.position.set(-BAR_INNER_W * 0.5, 0, 0.001);
    this.barFillMesh.renderOrder = 9;
    this.barFillMesh.frustumCulled = false;

    this.barGroup = new THREE.Group();
    this.barGroup.name = `${this.cfg.id}:batteryBar`;
    this.barGroup.visible = false;
    this.barGroup.frustumCulled = false;
    this.barGroup.add(bgMesh, trackMesh, this.barFillMesh);
    scene.add(this.barGroup);

    this.overlayScene = scene;
    return true;
  }

  private updateOverlay(ctx: GameContext, hit: ScrubHit, chargeFrac: number, active: boolean): void {
    if (!this.ensureOverlay(ctx)) return;
    const n = hit.normal;
    const ring = this.ringGroup!;
    const bar = this.barGroup!;

    // Align ring flat on the surface (+Z = hit.normal, right-handed basis zAxis x t = +n)
    this.ringM.makeBasis(this.zAxis, this.t, n);
    ring.quaternion.setFromRotationMatrix(this.ringM);
    ring.position.copy(hit.point).addScaledVector(n, RING_OFFSET);
    if (active) {
      this.ringMat!.opacity = 0.94;
      this.ringInkMat!.opacity = 0.62;
      const pulse = this.cfg.work === 'grind' ? 1 + 0.015 * Math.sin(this.chatterPhase * 42) : 1 + 0.01 * Math.sin(this.chatterPhase * 18);
      ring.scale.setScalar(pulse);
    } else {
      this.ringMat!.opacity = 0.72;
      this.ringInkMat!.opacity = 0.45;
      ring.scale.setScalar(1);
    }
    ring.visible = true;

    // Position compact diegetic battery bar neatly above the ring rim, slightly toward eye to prevent curved-panel clip
    const cam = ctx.core?.camera;
    if (cam) this.barUp.set(0, 1, 0).applyQuaternion(cam.quaternion);
    else this.barUp.copy(Y);
    const distScale = Math.max(0.75, Math.min(1.45, hit.dist * 0.85));
    const lift = this.ringRadius + 0.036 * distScale;
    bar.position
      .copy(hit.point)
      .addScaledVector(n, 0.028)
      .addScaledVector(this.d, -0.04)
      .addScaledVector(this.barUp, lift);
    bar.scale.setScalar(distScale);
    if (cam) bar.quaternion.copy(cam.quaternion);
    else bar.quaternion.copy(ring.quaternion);

    const frac = clamp01(chargeFrac);
    const fill = this.barFillMesh!;
    fill.visible = frac > 0.002;
    fill.scale.set(BAR_INNER_W * frac, BAR_INNER_H, 1);
    if (frac > 0.45) {
      this.barFillMat!.color.setHex(BAR_COL_HIGH);
      this.barFillMat!.opacity = 0.95;
    } else if (frac > 0.2) {
      this.barFillMat!.color.setHex(BAR_COL_MID);
      this.barFillMat!.opacity = 0.95;
    } else {
      this.barFillMat!.color.setHex(BAR_COL_LOW);
      this.barFillMat!.opacity = 0.72 + 0.28 * Math.sin(this.time * 12);
    }
    bar.visible = true;
    this.overlayVisible = true;
  }

  private hideOverlay(): void {
    if (this.ringGroup) this.ringGroup.visible = false;
    if (this.barGroup) this.barGroup.visible = false;
    this.overlayVisible = false;
  }

  private disposeOverlay(): void {
    this.hideOverlay();
    this.ringGroup?.removeFromParent();
    this.barGroup?.removeFromParent();
    this.ringGeo?.dispose();
    this.ringInkGeo?.dispose();
    this.ringMat?.dispose();
    this.ringInkMat?.dispose();
    this.barBgGeo?.dispose();
    this.barTrackGeo?.dispose();
    this.barFillGeo?.dispose();
    this.barBgMat?.dispose();
    this.barTrackMat?.dispose();
    this.barFillMat?.dispose();
    this.overlayScene = null;
    this.ringGroup = null;
    this.ringGeo = null;
    this.ringInkGeo = null;
    this.ringMat = null;
    this.ringInkMat = null;
    this.barGroup = null;
    this.barBgGeo = null;
    this.barTrackGeo = null;
    this.barFillGeo = null;
    this.barBgMat = null;
    this.barTrackMat = null;
    this.barFillMat = null;
    this.barFillMesh = null;
  }

  /** Shatter held grinder/polisher on hitting 0 durability: particles + 3D debris shards + SFX + toast + slot removal */
  private shatterHeld(ctx: GameContext, it: ItemInstance, hit: ScrubHit | null): void {
    const isPolisher = this.cfg.work === 'polish';
    const org = ctx.core?.origin ?? { x: 0, y: 0, z: 0 };
    const p = ctx.player;
    const rx = hit ? hit.point.x : p.eye.x - org.x + p.dir.x * 0.55;
    const ry = hit ? hit.point.y : p.eye.y - org.y + p.dir.y * 0.55 - 0.08;
    const rz = hit ? hit.point.z : p.eye.z - org.z + p.dir.z * 0.55;
    const wx = rx + org.x;
    const wy = ry + org.y;
    const wz = rz + org.z;

    ctx.emitSparks?.(wx, wy, wz, 0, 1.4, 0, 3.2, 22, 'spark');
    ctx.emitSparks?.(wx, wy, wz, 0, 1.1, 0, 2.6, 16, 'flake');
    this.spawnShatterShards(ctx, rx, ry, rz, isPolisher ? 0x3e7fb0 : 0xe0a23a);
    ctx.sound('tool_worn', 1.0);
    ctx.sound('shred', 0.5);
    ctx.addToolFeedback?.(0.75, 0.55, 0.75);

    const msg = isPolisher ? '抛光机已报废碎裂' : '打磨机已报废碎裂';
    ctx.ui?.say?.(msg, 2.8);
    p.flashWhy?.(msg);

    this.stop();
    const sel = p.sel;
    if (p.slots[sel]?.kind === 'item' && (p.slots[sel] as { kind: 'item'; item: ItemInstance }).item === it) {
      p.slots[sel] = null;
    } else {
      const idx = p.slots.findIndex((s) => s?.kind === 'item' && s.item === it);
      if (idx >= 0) p.slots[idx] = null;
    }
  }

  private spawnShatterShards(ctx: GameContext, rx: number, ry: number, rz: number, primaryHex: number): void {
    const scene = ctx.core?.scene;
    if (!scene) return;
    this.shardGeo ??= new THREE.BoxGeometry(0.032, 0.018, 0.024);
    for (let i = 0; i < 10; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 3 === 0 ? 0x2f3236 : primaryHex,
        transparent: true,
        opacity: 0.95,
      });
      const mesh = new THREE.Mesh(this.shardGeo, mat);
      mesh.name = `${this.cfg.id}:shard`;
      mesh.position.set(rx, ry, rz);
      mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      scene.add(mesh);
      const a = (i / 10) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
      const spd = 1.4 + Math.random() * 1.8;
      this.shards.push({
        mesh,
        vel: new THREE.Vector3(Math.cos(a) * spd, 1.1 + Math.random() * 1.6, Math.sin(a) * spd),
        rot: new THREE.Vector3((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14),
        age: 0,
        life: 0.55 + Math.random() * 0.25,
      });
    }
  }

  private stepShards(dt: number): void {
    if (!this.shards.length || dt <= 0) return;
    for (let i = this.shards.length - 1; i >= 0; i--) {
      const s = this.shards[i];
      s.age += dt;
      if (s.age >= s.life) {
        s.mesh.removeFromParent();
        (s.mesh.material as THREE.Material).dispose();
        this.shards.splice(i, 1);
        continue;
      }
      s.vel.y -= 9.5 * dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      s.mesh.rotation.x += s.rot.x * dt;
      s.mesh.rotation.y += s.rot.y * dt;
      s.mesh.rotation.z += s.rot.z * dt;
      const k = 1 - s.age / s.life;
      s.mesh.scale.setScalar(Math.max(0.15, k));
      (s.mesh.material as THREE.MeshBasicMaterial).opacity = k;
    }
  }

  private clearShards(): void {
    for (const s of this.shards) {
      s.mesh.removeFromParent();
      (s.mesh.material as THREE.Material).dispose();
    }
    this.shards.length = 0;
    this.shardGeo?.dispose();
    this.shardGeo = null;
  }

  private turnDisc(dt: number): void {
    const model = this.ctx!.heldThing.model;
    if (!model) return;
    if (!this.disc || this.disc.model !== model) {
      const obj = model.getObjectByName(this.cfg.spinner);
      this.disc = obj ? { obj, q0: obj.quaternion.clone(), model, a: 0 } : null;
    }
    if (!this.disc) return;
    this.disc.a = (this.disc.a + this.spin * DISC_W * dt) % (Math.PI * 2);
    this.spinQ.setFromAxisAngle(Y, this.disc.a);
    this.disc.obj.quaternion.copy(this.disc.q0).multiply(this.spinQ);
  }

  private stop(): void {
    const ctx = this.ctx;
    this.inHand = false;
    this.on = false;
    this.spin = 0;
    this.sparkAcc = 0;
    this.flakeAcc = 0;
    this.glintAcc = 0;
    if (ctx) {
      if (this.hit) ctx.scrubEnd(this.hit, AS_TOOL);
      if (this.pinned) ctx.heldThing?.pinFor(null);
      if (this.wasTouching) ctx.addToolFeedback?.(0, 0, 0);
      if (this.ownsScrubState) ctx.setToolScrubState?.(null, false);
    }
    this.hit = null;
    this.hoverHit = null;
    this.lastKey = '';
    this.pinned = false;
    this.wasTouching = false;
    this.ownsScrubState = false;
    this.hideOverlay();
    this.whine.stop();
  }

  // ------------------------------------------------------------------ lying about

  pickUp(l: Loose): void {
    const ctx = this.ctx!;
    if (!ctx.player.takeLoose(l)) ctx.player.flashWhy('手满了');
  }

  private guardActiveContext(ctx: GameContext): void {
    const blocked = !!ctx.seated || !!ctx.menuOpen || !!ctx.isModalBlocked?.() || !!ctx.isResting?.() || !!ctx.isUiOverlayOpen?.();
    const held = ctx.player?.held;
    const holdingMe = held?.kind === 'item' && held.item.item === this.cfg.item;
    if ((blocked || !holdingMe) && (this.inHand || this.on || this.spin > 0 || this.ownsScrubState || this.pinned || this.overlayVisible)) {
      this.stop();
    }
  }

  step(dt: number, ctx: GameContext): void {
    this.time += dt;
    this.guardActiveContext(ctx);
    const loose = ctx.loose;
    if (loose.rev === this.rev) return;
    this.rev = loose.rev;
    const seen = new Set<Loose>();
    for (const l of loose.list) {
      if (l.item?.item !== this.cfg.item) continue;
      seen.add(l);
      l.device = true;
      if (!this.lying.has(l)) this.lying.set(l, new GrinderThing(this, l));
    }
    for (const l of [...this.lying.keys()]) if (!seen.has(l)) this.lying.delete(l);
  }

  lateUpdate(dt: number, ctx: GameContext): void {
    this.guardActiveContext(ctx);
    this.stepShards(dt);
    if (this.barGroup && this.barGroup.visible && ctx.core?.camera) {
      this.barGroup.quaternion.copy(ctx.core.camera.quaternion);
    }
  }

  near(at: PlanPoint, r: number, out: GarageDevice[]): void {
    for (const t of this.lying.values()) {
      const dx = t.loose.x - at.x;
      const dz = t.loose.z - at.z;
      if (dx * dx + dz * dz <= (r + 0.3) ** 2) out.push(t);
    }
  }

  telemetry(): Record<string, unknown> {
    return { on: this.on, spin: this.spin, on_surface: !!this.hit, strokes: this.strokes, metres: this.metres };
  }

  readonly harness = {
    /** the button held (or let go), as the left button */
    run: (on: boolean): boolean => {
      const h = this.ctx?.player.held;
      if (h?.kind !== 'item' || h.item.item !== this.cfg.item) return false;
      this.on = on && grinderDurability(h.item) > 0;
      return this.on;
    },
    /** a grinder lying about: uid, where, its durability */
    lying: (): { uid: string; x: number; y: number; z: number; durability: number }[] =>
      [...this.lying.keys()].map((l) => ({ uid: l.uid, x: l.x, y: l.y, z: l.z, durability: grinderDurability(l.item!) })),
    /** a grinder lying about worn to 0 durability */
    spend: (uid: string): boolean => {
      const l = [...this.lying.keys()].find((x) => x.uid === uid);
      if (!l) return false;
      l.item!.state = { ...(l.item!.state ?? {}), durability: 0 };
      return true;
    },
    durability: (): number => {
      const h = this.ctx?.player.held;
      return h?.kind === 'item' && h.item.item === this.cfg.item ? grinderDurability(h.item as ItemInstance) : -1;
    },
    /** the shine on what it is on now (0 … 1), and polished so far */
    shine: (): { on: number; polished: number } => ({ on: this.hit ? this.shineOf(this.hit) : -1, polished: this.polished }),
  };

  /** how much of its fading is off what a stroke is on */
  private shineOf(hit: ScrubHit): number {
    return hit.inst ? (hit.inst.polish ?? 0) : (hit.v?.build.polish ?? 0);
  }

  dispose(): void {
    this.stop();
    this.atModel = null;
    this.disc = null;
    this.disposeOverlay();
    this.clearShards();
  }
}
