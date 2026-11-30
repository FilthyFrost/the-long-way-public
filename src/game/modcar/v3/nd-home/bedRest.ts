/**
 * Minecraft-style sleep & daytime rapid-heal on carryable camp cots (`nd_cot`) and fixed building beds
 * (Pillar 5, sibling of `sit.ts`):
 *   - Night mode [19:00–05:30]: lying still for 5.0 s smoothly closes dual eyelids (with drowsy micro-blinks),
 *     advances the world clock to 06:00 dawn, restores HP to cap and warms body temp to 37.0 °C with a >= 15
 *     food/water safety floor, triggers autosave, and plays a 1.0 s golden dawn eye-opening fade + banner.
 *     Moving or pressing a wake key (post 0.25 s arm + entry key-up), taking damage, dying, losing the cot,
 *     or vehicle speed > 8 km/h cleanly cancels with a 0.35 s smooth reverse eyelid open and safe stand-up.
 *   - Daytime mode [05:30–19:00]: never skips to night; heals rapidly at +12 HP/s up to health cap with
 *     animated emerald HP bar shimmer & rising '+' ticks in VitalsHud (pausing if food/water < 15).
 *   - Safe 5-candidate stand-up solver validates walker collision & RV cabin bounds so standing up never
 *     clips into walls, adjacent rooms, or drops through RV floors.
 */
import * as THREE from 'three';
import {
  BED_REST,
  eyelidProgress,
  hoursUntilDawn,
  isNightHour,
  preCheckBedRest,
  settleNightRest,
  standCandidates,
  stepDayHeal,
} from '../../../../core/modcar/bedRest';
import { itemDef } from '../../../../core/modcar/items';
import { partDef } from '../../../../core/modcar/parts';
import { healthOf } from '../../../../core/modcar/vitals';
import { TerrainPoint } from '../../../../core/onfoot/land';
import { Push, pushOut, type Solid } from '../../../../core/world/solids';
import type { BedPose, GameContext, RestFx } from '../../kernel/context';
import type { Action } from '../../hudItems';
import type { Loose } from '../../loose';
import { hasSystemModifier, isTextInputTarget } from '../../../input';
import { getActiveKeybinds } from '../../../keybinds';

const ENTER_S = 0.45;
const ARM_S = 0.25;
const YAW_CLAMP_RAD = (65 * Math.PI) / 180;
const PITCH_TARGET = 0.26;
const EYE_OVER_TOP = 0.34;
const COT_TOP_Y = 0.38;
const COT_HALF_W = 0.35;
const COT_HALF_L = 0.95;
/** Pillow centre in nd_cot model frame (tools/blender/items/nd_home.py: Blender y = -0.71 -> glTF z = +0.71) */
const COT_PILLOW_Z = 0.52;

const wrapPi = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

type Phase = 'idle' | 'resting' | 'dawn' | 'cancel';
type Mode = 'night' | 'day';

export class BedRest {
  private phase: Phase = 'idle';
  private mode: Mode = 'night';
  private pose: BedPose | null = null;
  private t = 0;
  private stillT = 0;
  private fadeT = 0;
  private fadeDur = 0;
  private fadeLid0 = 0;
  private curLid = 0;
  private lastHp = 100;
  private wasFull = false;
  private hungryNotified = false;

  /** Camera entry interpolation state */
  private startX = 0;
  private startZ = 0;
  private startEyeY = 1.58;
  private startYaw = 0;
  private startPitch = 0;
  private bedYaw = 0;
  private pillowX = 0;
  private pillowZ = 0;
  private floorY = 0;
  private targetEyeY = 0.72;

  /** Wake input arming (never self-cancels on entry key press) */
  private entryEReleased = true;
  private wakeAsked = false;
  private eWakeAsked = false;

  /** Zero-allocation scratch objects */
  private readonly v0 = new THREE.Vector3();
  private readonly v1 = new THREE.Vector3();
  private readonly v2 = new THREE.Vector3();
  private readonly tp = new TerrainPoint();
  private readonly nearSolids: Solid[] = [];
  private readonly push = new Push();
  private readonly eyeTmp = { x: 0, y: 0, z: 0 };
  private readonly words: Action[] = [{ keys: ['Q'], text: '起身' }];
  private readonly pin = { x: 0, y: 0, z: 0, eye: 0.72, words: this.words as readonly Action[], ring: 0 };
  private readonly fx: RestFx = { lid: 0, dawn: 0, healing: false };
  private off: (() => void) | null = null;

  constructor(
    private readonly ctx: GameContext,
    private readonly beforeEnter?: () => void,
    private readonly isFurniture?: (id: string) => boolean,
  ) {
    if (typeof window === 'undefined') return;
    const down = (e: KeyboardEvent): void => {
      if (isTextInputTarget(e.target) || hasSystemModifier(e) || this.ctx.isModalBlocked?.() || this.ctx.menuOpen) return;
      if (this.phase !== 'resting' || e.repeat) return;
      const kb = getActiveKeybinds();
      if (kb.matches(e.code, 'useSecondary')) {
        if (this.t >= ARM_S && this.entryEReleased) this.eWakeAsked = true;
        return;
      }
      if (
        this.t >= ARM_S &&
        (kb.matches(e.code, 'dropExit') ||
          kb.matches(e.code, 'jump') ||
          kb.matches(e.code, 'moveForward') ||
          kb.matches(e.code, 'moveLeft') ||
          kb.matches(e.code, 'moveBack') ||
          kb.matches(e.code, 'moveRight'))
      ) {
        this.wakeAsked = true;
      }
    };
    const up = (e: KeyboardEvent): void => {
      if (isTextInputTarget(e.target) || this.ctx.isModalBlocked?.() || this.ctx.menuOpen) return;
      if (getActiveKeybinds().matches(e.code, 'useSecondary')) this.entryEReleased = true;
    };
    const blur = (): void => {
      this.wakeAsked = false;
      this.eWakeAsked = false;
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    this.off = () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }

  /** True while player is actively lying on a bed or camp cot */
  get active(): boolean {
    return this.phase === 'resting';
  }

  /** True when lying specifically on the given loose cot */
  liesOn(l: Loose): boolean {
    return this.phase === 'resting' && this.pose?.loose === l;
  }

  dispose(): void {
    this.off?.();
    this.off = null;
    if (this.phase === 'resting') this.ctx.player.pin = null;
    this.phase = 'idle';
    this.pose = null;
    this.curLid = 0;
    this.emitFx(0, 0, false);
  }

  /** Speed (km/h) of the carrier vehicle for a cot or attached floor */
  private kmhOf(l?: Loose): number {
    const on = l?.riding?.on as { sim?: { kmh: number } } | undefined;
    if (on?.sim) return Math.abs(on.sim.kmh);
    const att = this.ctx.player.attachedVehicle;
    return att?.sim ? Math.abs(att.sim.kmh) : 0;
  }

  /** Compute live world-space pose and tilt of a carryable nd_cot */
  private readCotPose(l: Loose, out: BedPose): { slopeDeg: number; facingYaw: number; px: number; pz: number } {
    const o = this.ctx.core.origin;
    l.obj.updateMatrixWorld(true);
    const m = l.obj.matrixWorld;
    // Base centre
    this.v0.set(0, 0, 0).applyMatrix4(m);
    out.x = this.v0.x + o.x;
    out.y = this.v0.y + o.y;
    out.z = this.v0.z + o.z;
    // Canvas top centre & pillow eye XY
    this.v1.set(0, COT_TOP_Y, COT_PILLOW_Z).applyMatrix4(m);
    out.topY = this.v1.y + o.y;
    const px = this.v1.x + o.x;
    const pz = this.v1.z + o.z;
    // Width axis (+X in cot local frame) -> yaw matching standCandidates basis
    this.v2.set(1, 0, 0).transformDirection(m);
    out.yaw = Math.atan2(this.v2.z, this.v2.x);
    out.halfW = COT_HALF_W;
    out.halfL = COT_HALF_L;
    out.loose = l;
    // Facing from pillow (+Z) towards foot (-Z)
    this.v2.set(0, 0, -1).transformDirection(m);
    const facingYaw = Math.atan2(this.v2.z, this.v2.x);
    // Tilt angle from vertical
    this.v2.set(0, 1, 0).transformDirection(m);
    const slopeDeg = (Math.acos(Math.max(-1, Math.min(1, this.v2.y))) * 180) / Math.PI;
    return { slopeDeg, facingYaw, px, pz };
  }

  /** Lie down on a placed carryable nd_cot */
  lieOnCot(l: Loose): boolean {
    if (!this.ctx.loose.list.includes(l)) return false;
    const pose: BedPose = { x: l.x, y: l.y, z: l.z, yaw: l.yaw, topY: l.y + COT_TOP_Y, halfW: COT_HALF_W, halfL: COT_HALF_L, loose: l };
    return this.lieAt(pose);
  }

  /** Lie down on either a carryable nd_cot (pose.loose) or a fixed building bed */
  lieAt(pose: BedPose): boolean {
    const ctx = this.ctx;
    if (ctx.body.dead || ctx.seated) return false;

    const live: BedPose = {
      x: pose.x,
      y: pose.y,
      z: pose.z,
      yaw: pose.yaw,
      topY: pose.topY,
      halfW: pose.halfW,
      halfL: pose.halfL,
      ...(pose.loose ? { loose: pose.loose } : {}),
    };

    let slopeDeg = 0;
    let facingYaw = live.yaw + Math.PI / 2;
    let px = live.x;
    let pz = live.z;
    if (live.loose) {
      const r = this.readCotPose(live.loose, live);
      slopeDeg = r.slopeDeg;
      facingYaw = r.facingYaw;
      px = r.px;
      pz = r.pz;
    }

    const w = ctx.player.walker;
    this.tp.wl = -Infinity;
    w.land?.shape?.(live.x, live.z, this.tp);
    const inWater = this.tp.wl > live.y + 0.15 || w.swimming || w.depth > 0.25;
    const held = ctx.player.held;
    const holdingLarge =
      (held?.kind === 'item' && (!!this.isFurniture?.(held.item.item) || itemDef(held.item.item).carry === 'large')) ||
      (held?.kind === 'part' && partDef(held.inst.part).carry === 'large');
    const isNight = isNightHour(ctx.clock.hour);
    const air = ctx.envBodyAir?.();
    const outdoorCold = !!air && air.shelter < 0.5 && air.effC < air.coldLine - 10;

    const check = preCheckBedRest({
      kmh: this.kmhOf(live.loose),
      slopeDeg,
      inWater,
      holdingLarge,
      isNight,
      food: ctx.body.food,
      water: ctx.body.water,
      outdoorCold,
    });
    if (!check.ok) {
      ctx.player.flashWhy(check.why[ctx.ui.lang ?? 'zh']);
      return false;
    }

    // Mutual exclusion with chair/sofa sitting: stand up from chair cleanly before lying down
    this.beforeEnter?.();

    w.eyeBase(this.eyeTmp);
    this.startX = w.x;
    this.startZ = w.z;
    this.startEyeY = this.eyeTmp.y;
    this.startYaw = ctx.input.lookYaw;
    this.startPitch = ctx.input.lookPitch;

    this.pose = live;
    this.pillowX = px;
    this.pillowZ = pz;
    this.floorY = live.y;
    this.targetEyeY = live.topY + EYE_OVER_TOP;
    this.bedYaw = facingYaw;

    this.phase = 'resting';
    this.mode = isNight ? 'night' : 'day';
    this.t = 0;
    this.stillT = 0;
    this.curLid = 0;
    this.lastHp = ctx.body.hp;
    this.entryEReleased = !(ctx.input.isActionDown?.('useSecondary') ?? ctx.input.isDown(getActiveKeybinds().codeOf('useSecondary')));
    this.wakeAsked = false;
    this.eWakeAsked = false;
    this.hungryNotified = false;

    const cap = healthOf(ctx.body);
    const full = ctx.body.hp >= cap - 1e-4;
    this.wasFull = full;

    ctx.sound('cloth', 0.5);
    if (this.mode === 'night') {
      this.emitFx(0, 0, false);
      ctx.ui.showBanner?.('准备入睡', '保持不动 5 秒睡到天亮', 'sleep', 1.3);
    } else {
      this.emitFx(0, 0, false);
      ctx.ui.showBanner?.('白天小憩', '躺下恢复冲刺体力（不回血）· 夜间可睡到天亮', 'info', 1.3);
    }

    // Apply initial pin immediately so frame 0 holds position
    this.applyPin(0);
    return true;
  }

  /** Stand up immediately (manual or forced); clears overlays cleanly */
  stand(force = false): boolean {
    if (this.phase !== 'resting') {
      if (force && this.phase !== 'idle') {
        this.phase = 'idle';
        this.curLid = 0;
        this.emitFx(0, 0, false);
      }
      return true;
    }
    this.cancel(!force);
    return true;
  }

  /** Per-frame update before FootWalker steps */
  preStep(dt: number): void {
    if (this.phase === 'idle') return;
    const ctx = this.ctx;

    // Post-wake smooth eyelid opening fades (1.0 s dawn / 0.35 s cancel)
    if (this.phase === 'dawn' || this.phase === 'cancel') {
      if (ctx.body.dead) {
        this.phase = 'idle';
        this.curLid = 0;
        this.emitFx(0, 0, false);
        return;
      }
      this.fadeT += dt;
      const u = this.fadeDur > 0 ? Math.min(1, this.fadeT / this.fadeDur) : 1;
      const easeOut = 1 - (1 - u) * (1 - u);
      const lid = Math.max(0, this.fadeLid0 * (1 - easeOut));
      const dawn = this.phase === 'dawn' ? Math.sin(u * Math.PI) * 0.72 : 0;
      this.curLid = lid;
      this.emitFx(lid, dawn, false);
      if (u >= 1) {
        this.phase = 'idle';
        this.curLid = 0;
        this.emitFx(0, 0, false);
      }
      return;
    }

    // Active resting state
    const pose = this.pose;
    if (!pose) {
      this.abort();
      return;
    }

    // Track entry E key release
    const downAct = (act: Parameters<NonNullable<typeof ctx.input.isActionDown>>[0]): boolean =>
      ctx.input.isActionDown?.(act) ?? ctx.input.isDown(getActiveKeybinds().codeOf(act));
    if (!downAct('useSecondary')) this.entryEReleased = true;

    // Immediate non-negotiable interrupts (damage, death, seated, cot removed, moving vehicle)
    if (ctx.body.dead || ctx.seated) {
      this.abort();
      return;
    }
    if (pose.loose && !ctx.loose.list.includes(pose.loose)) {
      this.cancel(false);
      return;
    }
    if (ctx.body.hp < this.lastHp - 0.05) {
      this.cancel(false);
      return;
    }
    if (this.kmhOf(pose.loose) > BED_REST.autoStandKmh) {
      this.cancel(false);
      ctx.player.flashWhy('车动起来了');
      return;
    }

    // Refresh live world pose for carryable cots
    if (pose.loose) {
      const r = this.readCotPose(pose.loose, pose);
      this.pillowX = r.px;
      this.pillowZ = r.pz;
      this.floorY = pose.y;
      this.targetEyeY = pose.topY + EYE_OVER_TOP;
      this.bedYaw = r.facingYaw;
    }

    this.t += dt;

    // Post-arm player wake inputs (W/A/S/D, Space, Q, or E after release)
    if (ctx.isModalBlocked?.() || ctx.menuOpen) {
      this.wakeAsked = false;
      this.eWakeAsked = false;
    } else if (this.t >= ARM_S) {
      const walkMoved = Math.abs(ctx.input.walk.forward) > 0.1 || Math.abs(ctx.input.walk.right) > 0.1;
      const keyCancel =
        this.wakeAsked ||
        downAct('moveForward') ||
        downAct('moveLeft') ||
        downAct('moveBack') ||
        downAct('moveRight') ||
        downAct('jump') ||
        downAct('dropExit') ||
        (this.entryEReleased && (downAct('useSecondary') || this.eWakeAsked));
      if (walkMoved || keyCancel) {
        this.cancel(true);
        return;
      }
    }

    // Camera transition to pillow height + yaw clamp
    this.applyPin(this.t);

    if (this.mode === 'night') {
      this.stillT += dt;
      const lid = eyelidProgress(this.stillT, BED_REST.sleepHoldS);
      this.curLid = lid;
      this.emitFx(lid, 0, false);
      if (this.stillT >= BED_REST.sleepHoldS) {
        this.finishNightSleep();
      }
    } else {
      const res = stepDayHeal(ctx.body, dt);
      this.lastHp = ctx.body.hp;
      if (BED_REST.dayHealPerS > 0) {
        if (res.hungry && !this.hungryNotified) {
          this.hungryNotified = true;
          ctx.ui.say('太饿或太渴了，先吃点东西再恢复。', 2.5);
        } else if (!res.hungry) {
          this.hungryNotified = false;
        }
        if (res.full && !this.wasFull) {
          this.wasFull = true;
          ctx.sound('clean_ding', 0.4);
          ctx.ui.showBanner?.('生命已恢复', '', 'heal', 1.1);
        }
        this.emitFx(0, 0, !res.full && !res.hungry);
      } else {
        this.emitFx(0, 0, false);
      }
    }
  }

  /** Complete 5-second night sleep: jump to 06:00 dawn, settle vitals safely, stand up, autosave, fade in golden morning */
  private finishNightSleep(): void {
    const ctx = this.ctx;
    const hrs = hoursUntilDawn(ctx.clock.hour, BED_REST.dawnHour);
    const portable = !!this.pose?.loose;
    const res = settleNightRest(ctx.body, hrs, undefined, { portable });
    this.lastHp = ctx.body.hp;

    // Stand up while eyelids are at lid = 1 (pitch black) BEFORE sleepToDawn autosaves so reloads wake standing cleanly
    this.standUpNow();
    this.pose = null;
    ctx.sleepToDawn?.(hrs);

    this.phase = 'dawn';
    this.fadeT = 0;
    this.fadeDur = BED_REST.dawnFadeS;
    this.fadeLid0 = 1;
    this.curLid = 1;
    this.emitFx(1, 0.15, false);

    ctx.sound('clean_ding', 0.45);
    const capDelta = Math.round(res.deathCapAfter - res.deathCapBefore);
    const sub = res.rested
      ? capDelta > 0
        ? `清晨 06:00 · 生命上限 +${capDelta} · 安眠精力`
        : '清晨 06:00 · 安眠精力生效'
      : hrs < BED_REST.minFullNightHours
        ? capDelta > 0
          ? `清晨 06:00 · 睡眠不足 ${BED_REST.minFullNightHours} 小时 · 生命上限 +${capDelta}`
          : `清晨 06:00 · 睡眠不足 ${BED_REST.minFullNightHours} 小时`
        : '清晨 06:00 · 带伤病或饥渴未能充分恢复';
    ctx.ui.showBanner?.('天亮了', sub, 'dawn', 1.8);
  }

  /** Cancel resting cleanly, stand up safely, and smoothly reverse-open eyelids if partially closed */
  private cancel(showToast: boolean): void {
    const ctx = this.ctx;
    const lid0 = this.curLid;
    this.standUpNow();
    this.pose = null;
    this.wakeAsked = false;
    this.eWakeAsked = false;

    if (lid0 > 0.01 && !ctx.body.dead) {
      this.phase = 'cancel';
      this.fadeT = 0;
      this.fadeDur = BED_REST.cancelFadeS;
      this.fadeLid0 = lid0;
      this.emitFx(lid0, 0, false);
    } else {
      this.phase = 'idle';
      this.curLid = 0;
      this.emitFx(0, 0, false);
    }

    ctx.sound('cloth', 0.35);
    if (showToast && !ctx.body.dead) {
      ctx.ui.showBanner?.('已起身', '', 'info', 0.9);
    }
  }

  /** Hard abort (death / seated): clear pin and all overlays immediately */
  private abort(): void {
    this.ctx.player.pin = null;
    this.pose = null;
    this.phase = 'idle';
    this.curLid = 0;
    this.wakeAsked = false;
    this.eWakeAsked = false;
    this.emitFx(0, 0, false);
  }

  /** Drive player.pin camera pose (smooth 0.45 s transition -> pillow eye height + +/-65 deg yaw clamp) */
  private applyPin(elapsed: number): void {
    const ctx = this.ctx;
    const inp = ctx.input;
    const k = Math.min(1, elapsed / ENTER_S);
    const e = k * k * (3 - 2 * k);

    if (elapsed < ENTER_S) {
      inp.lookYaw = this.startYaw + wrapPi(this.bedYaw - this.startYaw) * e;
      inp.lookPitch = this.startPitch + (PITCH_TARGET - this.startPitch) * e;
    } else {
      const d = wrapPi(inp.lookYaw - this.bedYaw);
      if (d > YAW_CLAMP_RAD) inp.lookYaw = this.bedYaw + YAW_CLAMP_RAD;
      else if (d < -YAW_CLAMP_RAD) inp.lookYaw = this.bedYaw - YAW_CLAMP_RAD;
      if (inp.lookPitch < -0.25) inp.lookPitch = -0.25;
      else if (inp.lookPitch > 1.15) inp.lookPitch = 1.15;
    }

    const pin = this.pin;
    pin.x = this.startX + (this.pillowX - this.startX) * e;
    pin.z = this.startZ + (this.pillowZ - this.startZ) * e;
    pin.y = this.floorY;
    const eyeY = this.startEyeY + (this.targetEyeY - this.startEyeY) * e;
    pin.eye = Math.max(0.28, eyeY - this.floorY);
    pin.ring = 0;
    ctx.player.pin = pin;
  }

  /**
   * 5-candidate collision-free stand-up solver:
   * Evaluates [+right, -right, +front, -front, center] against walker solids (plus midpoint thin-wall
   * check and RV cabin bounds when aboard), placing with `placeAt` aboard an RV and `place` on land/buildings.
   */
  private standUpNow(): void {
    const ctx = this.ctx;
    const pose = this.pose;
    ctx.player.pin = null;
    if (!pose) return;

    const w = ctx.player.walker;
    const cands = standCandidates(pose.x, pose.z, pose.yaw, pose.halfW, pose.halfL);
    const ridingVeh = pose.loose?.riding
      ? (ctx.vehicles.find((v) => (v as unknown) === pose.loose?.riding?.on) ?? null)
      : null;
    const abVeh = ctx.player.aboard?.v ?? (ridingVeh?.walkSolids?.insideLiving(pose.x, pose.y + 0.15, pose.z) ? ridingVeh : null);
    const maxY = pose.y + 0.55;

    if (abVeh) {
      let chosen = cands[4];
      for (let i = 0; i < 4; i++) {
        const c = cands[i];
        const mx = (pose.x + c.x) * 0.5;
        const mz = (pose.z + c.z) * 0.5;
        if (!abVeh.walkSolids.insideLiving(c.x, pose.y + 0.15, c.z)) continue;
        if (!w.freeAt(mx, mz, 0, maxY)) continue;
        if (!w.freeAt(c.x, c.z, 0.02, maxY)) continue;
        chosen = c;
        break;
      }
      w.placeAt(chosen.x, pose.y, chosen.z, w.heading);
      ctx.player.attachVehicle?.(abVeh, 0.5);
      ctx.player.refreshInside?.();
      return;
    }

    let chosen = cands[4];
    for (let i = 0; i < 4; i++) {
      const c = cands[i];
      const mx = (pose.x + c.x) * 0.5;
      const mz = (pose.z + c.z) * 0.5;
      if (!w.freeAt(mx, mz, 0, maxY)) continue;
      if (!w.freeAt(c.x, c.z, 0.02, maxY)) continue;
      // Ensure candidate has solid floor/ground within 0.65 m of bed floor (never step off a 2F balcony or stairwell)
      const supY = this.supportHeightAt(c.x, c.z, maxY);
      if (Math.abs(supY - pose.y) > 0.65) continue;
      chosen = c;
      break;
    }
    w.place(chosen.x, chosen.z, w.heading, 1.5, maxY);
  }

  /** Estimate standing support height (land or floor solid top <= maxY) at (x, z) without mutating walker state */
  private supportHeightAt(x: number, z: number, maxY: number): number {
    const w = this.ctx.player.walker;
    let s = w.landAt(x, z, maxY);
    const near = this.nearSolids;
    near.length = 0;
    w.solids.solidsNear(x, z, 0.6, near);
    for (let i = 0; i < near.length; i++) {
      const so = near[i];
      if (!so.floor || so.y1 > maxY + 1e-6 || so.y1 <= s) continue;
      if (pushOut(so, x, z, 0.12, this.push)) s = so.y1;
    }
    return s;
  }

  private emitFx(lid: number, dawn: number, healing: boolean): void {
    this.fx.lid = lid;
    this.fx.dawn = dawn;
    this.fx.healing = healing;
    this.ctx.setRestFx?.(this.fx);
  }

  telemetry(): { phase: Phase; mode: Mode; stillT: number; lid: number; cotUid: string | null } | null {
    if (this.phase === 'idle') return null;
    return {
      phase: this.phase,
      mode: this.mode,
      stillT: Math.round(this.stillT * 100) / 100,
      lid: Math.round(this.curLid * 1000) / 1000,
      cotUid: this.pose?.loose?.uid ?? null,
    };
  }
}
