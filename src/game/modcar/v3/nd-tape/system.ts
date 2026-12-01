/**
 * The tapes played in a vehicle's tape deck (docs/ND/PLAN.md, ND4; the tapes and the deck's numbers:
 * core/v3/nd/tapes.ts). From a seat, the mark on the radio: a tape deck's lid opens; with a tape in the hands the
 * left button held 0.4 s puts it in (it slides in) and it plays from its start, over again when it ends; a click
 * stops it and starts it again where it was; the button held with the hands free takes it out into them (one in
 * the hands goes in in its place); the wheel is the volume, fifteen steps (ten at first), the knob turning with it,
 * for the stations too. A tape in a deck keeps its station quiet. What is in a deck, where in its song it is and its
 * volume ride on the deck itself (PartInstance.tape, .tapeAt, .vol), so they are saved with the vehicle and go with
 * the deck when it is taken out. The song is the sound archive's (streamed from the dev server, the radio's way);
 * without it, one made up for the tape. Heard full within 4 m of the deck, nothing past 25 m, through the body from
 * outside it as the radio is. Which tapes have been put in is kept (this module's save).
 */
import * as THREE from 'three';
import type { System } from '../../../../core/kernel/systems';
import type { SaveSlice } from '../../../../core/kernel/slices';
import type { ItemInstance } from '../../../../core/modcar/items';
import type { MountDef, PartInstance } from '../../../../core/modcar/types';
import { clock, DECK, deckFalloff, nextOf, STATION_GENRES, tapeDeck, tapeOf, TAPES, volumeStep, type Tape } from '../../../../core/v3/nd/tapes';
import { chestDealers } from '../../nd/kit';
import type { CockpitUse } from '../../cockpit';
import type { Action } from '../../hudItems';
import type { ItemCard } from '../../itemInfo';
import type { GameContext } from '../../kernel/context';
import type { Loose } from '../../loose';
import type { PartUse } from '../../player';
import { songTitle, type Song } from '../../radio';
import { renderSongAsync } from '../../songRenderClient';
import { archiveUrl, soundArchive } from '../../soundArchive';
import type { ModVehicle } from '../../vehicle';

declare module '../../../../core/modcar/items' {
  interface ItemState {
    /** a tape dealt from the world's deck (one lying where a place had a tape is dealt the next one not had yet) */
    dealt?: boolean;
  }
}

/** how loud a deck is at full volume from a seat in its vehicle (the radio's 0.14 at ten of fifteen) */
const SEAT_LEVEL = 0.21;
/** each archive song brought to this loudness (RMS), as the radio does */
const SONG_RMS = 0.2;

const volOf = (inst: PartInstance): number => (Number.isFinite(inst.vol) ? inst.vol! : DECK.start);

/** the radio of a vehicle: its mount, the part in it (null: none) */
function radioOf(v: ModVehicle): { m: MountDef; inst: PartInstance } | null {
  for (const m of v.view.frame.mounts) {
    if (m.cat !== 'radio') continue;
    const inst = v.build.parts[m.id];
    if (inst) return { m, inst };
  }
  return null;
}

/** a tape's song made up (no archive): its tempo, key and voices, eight bars from its seed */
function madeUp(t: Tape): Song {
  const progs: [number, boolean][][] = [
    [[0, false], [5, false], [7, false], [0, false], [9, true], [5, false], [7, false], [0, false]],
    [[0, true], [8, false], [3, false], [10, false], [0, true], [5, true], [7, false], [0, true]],
    [[0, false], [9, true], [5, false], [7, false], [0, false], [9, true], [2, true], [7, false]],
  ];
  return { name: t.title, bpm: t.synth.bpm, beats: t.synth.style === 'waltz' ? 3 : 4, key: t.synth.key, bars: progs[t.synth.seed % progs.length], style: t.synth.style, lead: t.synth.lead, seed: t.synth.seed };
}

/** the voice the tapes are heard through: the archive's song streamed through one element, or a made-up one */
class TapeVoice {
  private readonly out: GainNode;
  private el: HTMLAudioElement | null = null;
  private gain: GainNode | null = null;
  private src: AudioBufferSourceNode | null = null;
  private srcT0 = 0;
  private srcDur = 0;
  private gen = 0;
  /** what it plays: the tape's id ('' nothing) and the file ('' made up) */
  tape = '';
  file = '';
  private static readonly made = new Map<string, AudioBuffer>();
  private static readonly pending = new Map<string, Promise<AudioBuffer>>();

  constructor(
    private readonly ctx: AudioContext,
    output: AudioNode,
  ) {
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.out.connect(output);
  }

  private element(): HTMLAudioElement | null {
    if (this.el) return this.el;
    if (typeof Audio === 'undefined' || typeof this.ctx.createMediaElementSource !== 'function') return null;
    const el = new Audio();
    el.preload = 'auto';
    el.loop = true;
    const src = this.ctx.createMediaElementSource(el);
    // (a tape deck's sound: fuller than an AM set's, the top a little rolled off)
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 55;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 11000;
    this.gain = this.ctx.createGain();
    src.connect(hp).connect(lp).connect(this.gain).connect(this.out);
    this.el = el;
    return el;
  }

  /** where in its song it is now (s) */
  get at(): number {
    if (this.el && this.file) return this.el.currentTime;
    if (this.src && this.srcDur > 0) return (this.ctx.currentTime - this.srcT0) % this.srcDur;
    return 0;
  }

  /** how long its song is (s; 0 not known yet) */
  get dur(): number {
    if (this.el && this.file) return Number.isFinite(this.el.duration) ? this.el.duration : 0;
    return this.srcDur;
  }

  /** play a tape's song from `at` (s): the archive's file, else the made-up song */
  play(t: Tape, file: string, at: number): void {
    this.stop();
    this.tape = t.id;
    this.file = file;
    if (file) {
      const el = this.element();
      if (!el) return;
      el.src = archiveUrl(file);
      el.addEventListener(
        'loadedmetadata',
        () => {
          if (this.file !== file) return;
          try {
            el.currentTime = Math.min(Math.max(0, el.duration - 0.5), Math.max(0, at));
          } catch {
            /* (not seekable: from its start) */
          }
          void el.play().catch(() => undefined);
        },
        { once: true },
      );
      el.load();
      const g = this.gain!;
      g.gain.setValueAtTime(1, this.ctx.currentTime);
      void soundArchive()
        ?.loudness(file)
        .then((l) => {
          if (l && l.rms > 0 && this.file === file) g.gain.setTargetAtTime(Math.min(8, SONG_RMS / Math.max(0.01, l.rms)), this.ctx.currentTime, 0.2);
        });
      return;
    }
    // made up: rendered off main thread once, looped
    const key = `${t.id}@${this.ctx.sampleRate}`;
    const startWithBuffer = (b: AudioBuffer, elapsed: number): void => {
      const src = this.ctx.createBufferSource();
      src.buffer = b;
      src.loop = true;
      src.connect(this.out);
      const off = b.duration > 0 ? (((at + elapsed) % b.duration) + b.duration) % b.duration : 0;
      src.start(this.ctx.currentTime + 0.05, off);
      this.src = src;
      this.srcDur = b.duration;
      this.srcT0 = this.ctx.currentTime + 0.05 - off;
    };
    const cached = TapeVoice.made.get(key);
    if (cached) {
      startWithBuffer(cached, 0);
      return;
    }
    const gen = this.gen;
    const askedAt = this.ctx.currentTime;
    let p = TapeVoice.pending.get(key);
    if (!p) {
      p = renderSongAsync(madeUp(t), this.ctx.sampleRate).then((x) => {
        const b = this.ctx.createBuffer(1, x.length, this.ctx.sampleRate);
        b.getChannelData(0).set(x);
        TapeVoice.made.set(key, b);
        TapeVoice.pending.delete(key);
        return b;
      });
      TapeVoice.pending.set(key, p);
    }
    void p.then((b) => {
      if (this.gen !== gen || this.tape !== t.id || this.file !== file) return;
      startWithBuffer(b, Math.max(0, this.ctx.currentTime - askedAt));
    });
  }

  stop(): void {
    this.gen++;
    this.el?.pause();
    this.src?.stop();
    this.src = null;
    this.tape = '';
    this.file = '';
  }

  level(l: number): void {
    this.out.gain.setTargetAtTime(l, this.ctx.currentTime, 0.12);
  }

  dispose(): void {
    this.stop();
    this.out.disconnect();
  }
}

export class NdTape implements System<GameContext> {
  readonly id = 'nd-tape';
  readonly budget = { cpuMs: 0.2 };
  private ctx: GameContext | null = null;
  private voice: TapeVoice | null = null;
  /** the deck heard now (its part), the place kept last */
  private heard: PartInstance | null = null;
  private keptT = 0;
  /** the tapes ever put in (Nomad Drive's "Greatest Hits": all thirteen), ever in the hands, dealt to a place or a chest */
  readonly had = new Set<string>();
  readonly found = new Set<string>();
  readonly dealt = new Set<string>();
  private rev = -1;
  /** the left button held on a loaded deck (Gesture G1: tap <=0.22s play/pause, hold 0.4s eject/swap) */
  private hold: {
    v: ModVehicle;
    m: MountDef;
    mode: 'seated' | 'foot';
    intent: 'swap' | 'eject';
    heldUid: string;
    t: number;
    graceT: number;
    done: boolean;
  } | null = null;
  /** the last step of the volume (s, its own clock) */
  private volT = -1;
  private time = 0;
  /** each deck's lid, its tape's slide (0 out … 1 in), and lid foley state, by the part */
  private readonly lids = new WeakMap<PartInstance, { lid: number; slide: number; wasLook: boolean; lidSoundAt: number }>();

  readonly slice: SaveSlice<{ had?: string[]; found?: string[]; dealt?: string[] }> = {
    id: 'nd-tape',
    version: 1,
    snapshot: () => (this.had.size || this.found.size || this.dealt.size ? { had: [...this.had].sort(), found: [...this.found].sort(), dealt: [...this.dealt].sort() } : undefined),
    restore: (d) => {
      for (const [set, ids] of [[this.had, d.had], [this.found, d.found], [this.dealt, d.dealt]] as const) {
        set.clear();
        for (const id of ids ?? []) if (tapeOf(id)) set.add(id);
      }
    },
    clear: () => {
      this.had.clear();
      this.found.clear();
      this.dealt.clear();
    },
  };

  /** the next tape the world deals (one not found or dealt yet; once all are, any of the deck in turn) */
  dealTape(): string {
    const ctx = this.ctx;
    const deck = tapeDeck(ctx?.world?.seed ?? ctx?.params.seed ?? 1);
    const gone = new Set([...this.found, ...this.dealt]);
    const id = gone.size >= deck.length ? deck[(this.dealt.size + this.found.size) % deck.length] : nextOf(deck, gone);
    this.dealt.add(id);
    return id;
  }

  init(ctx: GameContext): void {
    this.ctx = ctx;
    ctx.cockpit.uses.push(this.use);
    ctx.player.partUses?.push(this.partUse);
    // a buried chest's second keepsake: a tape not had yet
    chestDealers.push(() => [this.dealTape()]);
  }

  dispose(): void {
    this.voice?.dispose();
    this.voice = null;
  }

  // ------------------------------------------------------------------ unified deck controller (seated + outside/aboard/pinned)

  private tapeInHands(): ItemInstance | null {
    const h = this.ctx?.player.held;
    return h?.kind === 'item' && tapeOf(h.item.item) ? h.item : null;
  }

  readonly use: CockpitUse = {
    claims: (v, m) => m.cat === 'radio' && !!v.build.parts[m.id],
    actions: (v, m) => this.actionsDeck(v, m),
    card: (v, m) => this.cardDeck(v, m),
    press: (v, m, right) => this.pressDeck(v, m, right, 'seated'),
    release: (v) => this.releaseDeck(v),
    wheel: (v, m, delta) => this.wheelDeck(v, m, delta),
    ring: (v, m) => this.ringDeck(v, m),
  };

  readonly partUse: PartUse = {
    id: 'nd-tape',
    claims: (v, m) => m.cat === 'radio' && !!v.build.parts[m.id],
    boxCast: true,
    allowMovingAboard: true,
    actions: (v, m) => this.actionsDeck(v, m),
    card: (v, m) => this.cardDeck(v, m),
    press: (v, m, _held, right) => this.pressDeck(v, m, right, 'foot'),
    release: (v) => this.releaseDeck(v),
    wheel: (v, m, delta) => this.wheelDeck(v, m, delta),
    ring: (v, m) => this.ringDeck(v, m),
  };

  private pressDeck(v: ModVehicle, m: MountDef, right: boolean, mode: 'seated' | 'foot'): boolean {
    if (right) return false;
    const inst = v.build.parts[m.id];
    if (!inst) return false;
    const inHands = this.tapeInHands();
    if (!inst.tape) {
      if (inHands) {
        this.insert(v, inst, inHands);
        return true;
      }
      v.radioOn = false;
      this.ctx?.sound('latch', 0.45);
      this.ctx?.player.flashWhy('先手持一盘磁带');
      return true;
    }
    this.hold = {
      v,
      m,
      mode,
      intent: inHands ? 'swap' : 'eject',
      heldUid: inHands?.uid ?? '',
      t: 0,
      graceT: 0,
      done: false,
    };
    return true;
  }

  private releaseDeck(v: ModVehicle | null): void {
    const h = this.hold;
    this.hold = null;
    if (!h || h.done || (v && h.v !== v)) return;
    const targetV = v ?? h.v;
    const inst = targetV.build.parts[h.m.id];
    if (!inst || !inst.tape) return;
    if (h.t <= 0.22) {
      if (!targetV.radioOn) {
        if (targetV.sys.dash.battery <= 0.02) {
          targetV.radioOn = false;
          this.ctx?.sound('no_power', 0.5);
          this.ctx?.player.flashWhy('电瓶没电');
          return;
        }
        if (volOf(inst) <= 0) {
          inst.vol = DECK.start;
          targetV.radioOn = true;
          this.ctx?.sound('tape_power_on', 0.6);
        } else {
          targetV.radioOn = true;
          this.ctx?.sound('tape_power_on', 0.5);
        }
      } else {
        targetV.radioOn = false;
        this.ctx?.sound('tape_power_off', 0.5);
      }
    }
  }

  private wheelDeck(v: ModVehicle, m: MountDef, delta: number): boolean {
    const inst = v.build.parts[m.id];
    if (!inst) return false;
    const prev = volOf(inst);
    const next = volumeStep(prev, delta < 0 ? 1 : -1, this.time, this.volT);
    if (next !== null) {
      this.volT = this.time;
      inst.vol = next;
      if (next !== prev) {
        if (next === 0 && prev > 0) {
          v.radioOn = false;
          this.ctx?.sound('tape_power_off', 0.55);
        } else if (prev === 0 && next > 0) {
          if (inst.tape) {
            if (v.sys.dash.battery > 0.02) {
              v.radioOn = true;
              this.ctx?.sound('tape_power_on', 0.55);
            } else {
              v.radioOn = false;
              this.ctx?.sound('switch', 0.3);
              this.ctx?.player.flashWhy('电瓶没电');
            }
          } else {
            v.radioOn = false;
            this.ctx?.sound('switch', 0.3);
          }
        } else {
          this.ctx?.sound('switch', 0.3);
        }
      }
    }
    return true;
  }

  private ringDeck(v: ModVehicle, m: MountDef): number {
    const h = this.hold;
    if (!h || h.done || h.v !== v || h.m !== m || h.t <= 0.15) return -1;
    return Math.min(1, (h.t - 0.15) / (DECK.holdS - 0.15));
  }

  private actionsDeck(v: ModVehicle, m: MountDef): Action[] {
    const inst = v.build.parts[m.id];
    if (!inst) return [];
    const inHands = this.tapeInHands();
    const ht = inHands ? tapeOf(inHands.item) : null;
    const vol = `音量 ${Math.round((volOf(inst) / DECK.steps) * 100)}%`;
    const acts: Action[] = [];
    const t = inst.tape ? tapeOf(inst.tape.item) : null;
    if (t) {
      acts.push({ keys: ['LMB'], text: v.radioOn ? `暂停《${t.title}》` : `播放《${t.title}》` });
      acts.push({ keys: ['LMB'], hold: true, text: inHands ? `换带《${ht?.title ?? ''}》` : '退出磁带' });
    } else if (inHands) {
      acts.push({ keys: ['LMB'], text: `插入磁带 <b>《${ht?.title ?? ''}》</b>` });
    } else {
      acts.push({ keys: ['LMB'], text: '先手持一盘磁带', off: true, showOff: true, why: '先手持一盘磁带' });
    }
    acts.push({ keys: ['Wheel'], text: vol });
    if (t && v.sys.dash.battery <= 0.02) acts.push({ keys: ['LMB'], text: '播放', off: true, why: '电瓶没电' });
    return acts;
  }

  private cardDeck(v: ModVehicle, m: MountDef): ItemCard | null {
    const inst = v.build.parts[m.id];
    if (!inst) return null;
    const t = inst.tape ? tapeOf(inst.tape.item) : null;
    const vol = volOf(inst);
    const hasPower = v.sys.dash.battery > 0.02;
    const playing = !!t && v.radioOn && hasPower && vol > 0;
    const active = playing && this.heard === inst && this.voice?.tape === t.id;
    const at = active ? this.voice!.at : (inst.tapeAt ?? 0);
    const dur = active ? this.voice!.dur : 0;
    const status = !t ? '空仓' : !hasPower ? '电瓶没电' : playing ? '播放中' : '已暂停';
    const statusTone: 'good' | 'bad' | undefined = !t ? undefined : !hasPower ? 'bad' : playing ? 'good' : undefined;
    const rows = [
      { label: '磁带', value: t ? `《${t.title}》` : '空仓 · 需插入物理磁带', ...(t ? { tone: 'good' as const } : {}) },
      { label: '状态', value: status, ...(statusTone ? { tone: statusTone } : {}) },
      { label: '音量', value: `${vol} / ${DECK.steps}` },
    ];
    const bars = t
      ? [
          {
            label: '播放进度',
            value: dur > 0 ? Math.min(dur, Math.max(0, at)) : 0,
            max: Math.max(1, dur),
            text: dur > 0 ? `${clock(at)} / ${clock(dur)}` : clock(at),
            tone: 'good' as const,
          },
        ]
      : [];
    return {
      key: `deck:${inst.uid}:${t?.id ?? ''}:${status}:${vol}`,
      icon: 'electric',
      cat: t ? `车载卡带机 · 《${t.title}》` : '车载卡带机 · 空仓',
      name: t ? `《${t.title}》` : '车载卡带机',
      stars: 2,
      badges: [{ text: status, tone: !hasPower && t ? 'warn' : playing ? 'stock' : 'note' }],
      blurb: t ? '左键点击播放/暂停，长按退带或换带，滚轮调音量。' : '手持物理磁带左键点击即可插入并播放。',
      rows,
      bars,
      notes: !hasPower && t ? [{ text: '电瓶电量不足，无法播放。', tone: 'warn' }] : [],
      foot: { cond: inst.cond, mass: 2 },
    };
  }

  /**
   * Drop an ejected or swapped cassette directly inside the vehicle cabin (Round 4 #8):
   * Priority: interior zones only ('dash' -> 'pass' -> 'cabin' -> 'rear' -> 'nook') -> safe interior riding fallback.
   * Never drops into exterior pickup beds or closed trunks, never requires a free hand slot, and always binds `riding` onto `v`.
   */
  dropTapeIntoVehicle(v: ModVehicle, _inst: PartInstance, item: ItemInstance): Loose {
    const ctx = this.ctx!;
    const held = { kind: 'item' as const, item };
    const radio = radioOf(v);
    const mpos = radio?.m.pos;
    const near = mpos ? { x: mpos.x, z: mpos.z } : null;
    for (const zid of ['dash', 'pass', 'cabin', 'rear', 'nook'] as const) {
      const hit = ctx.cargo.spotIn?.(v, zid, held, near);
      if (hit) return ctx.cargo.stow(v, hit.zone, hit.spot, held);
    }
    // Extreme full-cabin fallback: ride safely inside cab ahead of passenger/dash (rhino overhead radio y=2.476 drops to ~1.25 m)
    const fx = (mpos ? mpos.x : 0.4) - 0.16;
    const fy = mpos ? (mpos.y > 1.8 ? 1.25 : Math.max(0.55, mpos.y - 0.12)) : 0.85;
    const fz = mpos ? mpos.z + (Math.abs(mpos.z) < 0.15 ? 0.22 : -Math.sign(mpos.z) * 0.12) : 0.22;
    const pos = new THREE.Vector3(fx, fy, fz);
    const rot = new THREE.Quaternion();
    let wx = v.sim.px + fx;
    let wy = v.sim.py + fy;
    let wz = v.sim.pz + fz;
    const model = v.view?.model;
    const root = v.view?.root;
    if (model && root) {
      model.updateMatrixWorld(true);
      root.updateMatrixWorld(true);
      model.updateMatrix();
      const localMat = new THREE.Matrix4().makeTranslation(fx, fy, fz);
      const inRoot = new THREE.Matrix4().multiplyMatrices(model.matrix, localMat);
      inRoot.decompose(pos, rot, new THREE.Vector3());
      const w = new THREE.Vector3().copy(pos).applyMatrix4(root.matrixWorld);
      const o = ctx.core.origin;
      wx = w.x + o.x;
      wy = w.y + o.y;
      wz = w.z + o.z;
    }
    const l = ctx.loose.addItem(item, wx, wy, wz);
    ctx.loose.ride?.(l, v, { pos, rot });
    ctx.cargo.weigh?.(v);
    return l;
  }

  /** a tape from the hands into the deck (any previous tape drops cleanly inside the vehicle cabin) */
  private insert(v: ModVehicle, inst: PartInstance, item: ItemInstance): void {
    const ctx = this.ctx!;
    const pl = ctx.player;
    const i = pl.slots.findIndex((h) => h?.kind === 'item' && h.item === item);
    if (i < 0) return;
    const old = inst.tape;
    pl.slots[i] = null;
    inst.tape = item;
    inst.tapeAt = 0;
    if (volOf(inst) <= 0) inst.vol = DECK.start;
    const hasPower = v.sys.dash.battery > 0.02;
    v.radioOn = hasPower;
    const st = this.lids.get(inst);
    if (st) st.slide = 0;
    if (old) this.dropTapeIntoVehicle(v, inst, old);
    ctx.sound('tape_insert', 0.7);
    const t = tapeOf(item.item)!;
    const first = !this.had.has(t.id);
    this.had.add(t.id);
    if (!hasPower) {
      ctx.ui.say(`已插入《${t.title}》（电瓶没电）`, 2.4);
    } else {
      ctx.ui.say(first ? `《${t.title}》· ${this.had.size} / ${TAPES.length}` : `《${t.title}》`, 2.4);
    }
  }

  /** the tape out of the deck directly into the vehicle interior (works even with completely full hands) */
  private eject(v: ModVehicle, inst: PartInstance): void {
    const ctx = this.ctx!;
    const item = inst.tape;
    if (!item) return;
    delete inst.tape;
    delete inst.tapeAt;
    v.radioOn = false;
    const st = this.lids.get(inst);
    if (st) st.slide = 1;
    this.dropTapeIntoVehicle(v, inst, item);
    ctx.sound('tape_eject', 0.7);
    const title = tapeOf(item.item)?.title;
    ctx.ui.say(title ? `已退带《${title}》至车内` : '已退带至车内', 1.8);
  }

  // ------------------------------------------------------------------ every frame

  lateUpdate(dt: number, ctx: GameContext): void {
    this.time += dt;
    // a tape lying where a place had one: dealt the world's next (once); one in the hands: found
    if (ctx.loose.rev !== this.rev) {
      this.rev = ctx.loose.rev;
      // (and one in a thing lying there that holds things — a motel's nightstand, its drawer)
      const deal = (it: ItemInstance): void => {
        if (!tapeOf(it.item) || it.state?.dealt) return;
        it.item = this.dealTape();
        (it.state ??= {}).dealt = true;
      };
      for (const l of ctx.loose.list) {
        const it = l.item;
        if (!it) continue;
        deal(it);
        if (it.inside) for (const x of it.inside) deal(x);
      }
    }
    const inHands = this.tapeInHands();
    if (inHands) {
      this.found.add(inHands.item);
      (inHands.state ??= {}).dealt = true;
    }
    // left button held on a loaded deck (both seated and outside/aboard/pinned)
    const h = this.hold;
    if (h && !h.done) {
      const inst = h.v.build.parts[h.m.id];
      const curUid = inHands?.uid ?? '';
      const modeOk = h.mode === 'seated' ? ctx.seated === h.v : !ctx.seated;
      if (!inst || !inst.tape || !modeOk || curUid !== h.heldUid) {
        this.hold = null;
      } else {
        const pt = ctx.player.target;
        const onSelf =
          h.mode === 'seated'
            ? ctx.cockpit.aimed === h.m
            : pt?.kind === 'part' && pt.v === h.v && pt.mount === h.m;
        const onOther =
          h.mode === 'seated'
            ? (ctx.cockpit.aimed !== null && ctx.cockpit.aimed !== h.m) || !!ctx.cockpit.aimedLoose
            : pt !== null && !(pt.kind === 'part' && pt.v === h.v && pt.mount === h.m);
        if (onSelf) {
          h.graceT = 0;
          h.t += dt;
          if (h.t >= DECK.holdS) {
            h.done = true;
            if (h.intent === 'swap') {
              if (inHands && inHands.uid === h.heldUid) this.insert(h.v, inst, inHands);
            } else {
              this.eject(h.v, inst);
            }
          }
        } else if (!onOther) {
          h.graceT += dt;
          if (h.graceT > 0.2) this.hold = null;
        } else {
          this.hold = null;
        }
      }
    }
    this.hear(dt, ctx);
    this.pose(dt, ctx);
  }

  /** the deck heard: the loudest one playing a tape, its place in the song kept on it */
  private hear(dt: number, ctx: GameContext): void {
    let best: { v: ModVehicle; inst: PartInstance; l: number } | null = null;
    const w = ctx.player.walker;
    for (const v of ctx.vehicles) {
      const r = radioOf(v);
      if (!r) {
        if (v.radioOn) v.radioOn = false;
        continue;
      }
      const vStep = volOf(r.inst);
      if (v.radioOn && (!r.inst.tape || vStep <= 0)) {
        v.radioOn = false;
        continue;
      }
      if (!r.inst.tape || !v.radioOn || v.sys.dash.battery <= 0.02 || vStep <= 0) continue;
      const vol = vStep / DECK.steps;
      let l: number;
      if (ctx.seated === v || ctx.player.aboard?.v === v) l = SEAT_LEVEL * vol;
      else {
        const d = ctx.seated ? Math.hypot(ctx.seated.sim.px - v.sim.px, ctx.seated.sim.pz - v.sim.pz) : Math.hypot(w.x - v.sim.px, w.z - v.sim.pz);
        // (a closed body keeps most of it in, as the radio's)
        l = SEAT_LEVEL * vol * deckFalloff(d) * (0.35 + 0.65 * (1 - v.sys.derived.enclosed));
      }
      if (l > 0.0005 && (!best || l > best.l)) best = { v, inst: r.inst, l };
    }
    const au = ctx.audio;
    const dest = au?.musicBus ?? au?.output;
    if (!au?.context || !dest) return;
    this.voice ??= new TapeVoice(au.context, dest);
    const voice = this.voice;
    if (!best) {
      if (this.heard && voice.tape) this.heard.tapeAt = voice.at;
      if (voice.tape) voice.stop();
      voice.level(0);
      this.heard = null;
      return;
    }
    const tape = tapeOf(best.inst.tape!.item)!;
    if (this.heard !== best.inst || voice.tape !== tape.id) {
      if (this.heard && voice.tape) this.heard.tapeAt = voice.at;
      this.heard = best.inst;
      voice.play(tape, this.fileOf(tape), best.inst.tapeAt ?? 0);
      this.keptT = 0;
    }
    voice.level(best.l);
    this.keptT += dt;
    if (this.keptT >= DECK.keepS) {
      this.keptT = 0;
      best.inst.tapeAt = voice.at;
    }
  }

  /** a tape's song in the archive (its file under the archive's folder; '' not there: made up) */
  private fileOf(t: Tape): string {
    const a = soundArchive();
    if (!a?.live) return '';
    const s = a.table?.stations[t.station]?.songs.find((x) => x.title === t.song);
    return s?.file ?? '';
  }

  /** the decks' lids open while looked at (seated or outside), their tapes slid in, their volume knobs turned */
  private pose(dt: number, ctx: GameContext): void {
    const sv = ctx.seated;
    const pt = ctx.player.target;
    for (const v of ctx.vehicles) {
      const r = radioOf(v);
      if (!r) continue;
      if (sv !== v && Math.hypot(v.sim.px - ctx.player.walker.x, v.sim.pz - ctx.player.walker.z) > 30) continue;
      const node = v.view.nodeOf(r.m.id);
      if (!node) continue;
      let st = this.lids.get(r.inst);
      if (!st) {
        st = { lid: 0, slide: r.inst.tape ? 1 : 0, wasLook: false, lidSoundAt: -1 };
        this.lids.set(r.inst, st);
      }
      const look = (sv === v && ctx.cockpit.aimed === r.m) || (!sv && pt?.kind === 'part' && pt.v === v && pt.mount === r.m) ? 1 : 0;
      const nowLook = look > 0;
      if (nowLook !== st.wasLook) {
        st.wasLook = nowLook;
        if (this.time - st.lidSoundAt >= 0.25) {
          st.lidSoundAt = this.time;
          ctx.sound(nowLook ? 'tape_lid_open' : 'tape_lid_close', 0.45);
        }
      }
      st.lid = look ? Math.min(1, st.lid + dt / DECK.lidOpenS) : Math.max(0, st.lid - dt / DECK.lidShutS);
      st.slide = r.inst.tape ? Math.min(1, st.slide + dt / DECK.slideS) : Math.max(0, st.slide - dt / DECK.slideS);
      const door = node.getObjectByName('TAPE_DOOR');
      if (door) {
        const k = st.lid * st.lid * (3 - 2 * st.lid);
        door.rotation.z = (DECK.lidDeg * Math.PI * k) / 180;
      }
      const cas = node.getObjectByName('N_cassette');
      if (cas) {
        cas.userData.restX ??= cas.position.x;
        cas.visible = !!r.inst.tape || st.slide > 0.001;
        const k = st.slide * st.slide * (3 - 2 * st.slide);
        cas.position.x = (cas.userData.restX as number) - 0.03 * (1 - k);
      }
      const knob = node.getObjectByName('KNOB_L');
      if (knob) knob.rotation.x = v.radioOn && r.inst.tape ? (DECK.knobDeg * Math.PI * (volOf(r.inst) / DECK.steps)) / 180 : 0;
    }
  }

  telemetry(): Record<string, unknown> {
    return { playing: this.voice?.tape ?? '', file: this.voice?.file ? (this.voice.file.split('/').pop() ?? '') : '', at: +(this.voice?.at ?? 0).toFixed(1), had: this.had.size };
  }

  readonly harness = {
    /** a deck's state: the tape in it, its place, its volume, whether it plays */
    deck: (vi = 0): { tape: string | null; at: number; vol: number; on: boolean; deck: boolean } | null => {
      const v = this.ctx?.vehicles[vi];
      const r = v ? radioOf(v) : null;
      if (!v || !r) return null;
      return { tape: r.inst.tape?.item ?? null, at: r.inst.tapeAt ?? 0, vol: volOf(r.inst), on: v.radioOn, deck: true };
    },
    /** what is heard now */
    heard: (): { tape: string; file: string; at: number; dur: number } => ({ tape: this.voice?.tape ?? '', file: this.voice?.file ?? '', at: this.voice?.at ?? 0, dur: this.voice?.dur ?? 0 }),
    /** the tape in the hands put into the seated vehicle's deck at once, or the one in it taken out */
    insert: (): boolean => {
      const v = this.ctx?.seated;
      const r = v ? radioOf(v) : null;
      const item = this.tapeInHands();
      if (!v || !r || !item) return false;
      this.insert(v, r.inst, item);
      return true;
    },
    eject: (): boolean => {
      const v = this.ctx?.seated;
      const r = v ? radioOf(v) : null;
      if (!v || !r?.inst.tape) return false;
      this.eject(v, r.inst);
      return !r.inst.tape;
    },
    volume: (n: number): number => {
      const v = this.ctx?.seated;
      const r = v ? radioOf(v) : null;
      if (!v || !r) return -1;
      r.inst.vol = Math.max(0, Math.min(DECK.steps, n));
      if (r.inst.vol <= 0) v.radioOn = false;
      return r.inst.vol;
    },
    had: (): string[] => [...this.had],
    /** the tapes' song titles as the archive has them (where it has them) */
    songs: (): { id: string; title: string; file: string }[] => TAPES.map((t) => ({ id: t.id, title: songTitle(t.song), file: this.fileOf(t) })),
    stations: (): number => STATION_GENRES.length,
  };
}

