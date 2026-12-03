/**
 * The appliances system (node M2, docs/V3/nodes/M2-rv.md): every appliance lying about or riding in a vehicle is a
 * device the mark finds — the left button switches it on and off, the wheel does its second thing (the next
 * station, channel or record), the left button held picks it up; a coffee pot lying about is drawn with the coffee in
 * it (the coffee machine is Nomad Drive's: nd-coffee). What it does is drawn over its model
 * (looks.ts), what plays is heard as a car radio is (GameContext.addRadios), and a lamp or a television on in a
 * vehicle lights its inside (the vehicle's own cabin lamp).
 *
 * Its state is the thing's own (ItemState.app: core/v3/appliances): nothing of it is kept here, so it has no
 * save slice. A thing that changes where a place had it lying is marked as touched, so the place lets it go and
 * it is saved as it is now (places.ts).
 */
import * as THREE from 'three';
import type { SaveSlice } from '../../../../core/kernel/slices';
import type { System } from '../../../../core/kernel/systems';
import { hash2 } from '../../../../core/math/rng';
import { DIFFICULTY, difficultyOf } from '../../../../core/modcar/difficulty';
import { DURABILITY_SPECS, drainDurability, durabilityOf, isBroken } from '../../../../core/modcar/durability';
import { itemDef, rebaseAllFresh, rebaseFresh, type ItemInstance } from '../../../../core/modcar/items';
import type { Text } from '../../../../core/modcar/types';
import { appOf, appState, applianceOf, channelOf, COFFEE_POT, nextChannel, recordVolOf, stepRecordVol, toggle, type ApplianceKind } from '../../../../core/v3/appliances/appliances';
import { chestVinylAllowed } from '../../../../core/v3/nd/dig';
import { ND_FRIDGE } from '../../../../core/v3/nd/items';
import { DECK, deckFalloff, nextOf } from '../../../../core/v3/nd/tapes';
import { vinylDeck, vinylOf, VINYLS, type Vinyl } from '../../../../core/v3/nd/vinyls';
import type { GarageDevice } from '../../garageStub';
import { itemCardKept, registerItemCardLines, type ItemCard } from '../../itemInfo';
import { itemNow } from '../../itemTime';
import { powerOf, type GameContext, type RadioSet } from '../../kernel/context';
import type { InteractSource, PlanPoint } from '../../kernel/interact';
import type { Loose } from '../../loose';
import { chestDealers, modelOf } from '../../nd/kit';
import { heldOf, type Held } from '../../player';
import { roomOf } from '../../../../core/modcar/aboard';
import type { ThingBox } from '../../../../core/modcar/cargo';
import { stationLabel, type Song } from '../../radio';
import { renderSongAsync } from '../../songRenderClient';
import { archiveUrl, soundArchive } from '../../soundArchive';
import type { ModVehicle } from '../../vehicle';
import { CABIN_GLOW, glowOf, makeLook, type ApplianceLook, type LookNow } from './looks';
import { globals, LOCAL_LAMPS } from '../../../render/shaderlib';
import { castMesh } from '../../../render/triGrid';

/** slots 0..3 are managed by portable desk/solar lamps; slot 4 is reserved exclusively for the worn headlamp flood light */
const MAX_PORTABLE_LAMPS = Math.min(4, LOCAL_LAMPS);

const FRIDGE_BROKEN_MSG = '冰箱已报废停机（保鲜失效，可清空后送入回收机返材）';
const FRIDGE_BROKEN_MSG_EN = 'Fridge broke down (cooling failed — empty and recycle for materials)';
/** minimum vehicle impact speed (m/s) counted as a hard crash against riding fridges (matches vitals crashDamage threshold) */
const FRIDGE_CRASH_SPEED = 6;
/** off-vehicle generator power radius (m) mirroring power/system.ts */
const FRIDGE_GEN_RADIUS = 12;

function wearKOf(ctx: GameContext | null): number {
  if (!ctx) return 1;
  const liveDiff = (ctx as { difficulty?: unknown }).difficulty;
  if (liveDiff !== undefined) return DIFFICULTY[difficultyOf(liveDiff)].wear;
  const v0 = ctx.vehicles?.[0]?.sys?.wearK;
  if (typeof v0 === 'number' && Number.isFinite(v0) && v0 > 0) return v0;
  if (ctx.params?.difficulty !== undefined) return DIFFICULTY[difficultyOf(ctx.params.difficulty)].wear;
  return 1;
}

let fridgeCardLinesRegistered = false;
function ensureFridgeCardLines(): void {
  if (fridgeCardLinesRegistered) return;
  fridgeCardLinesRegistered = true;
  registerItemCardLines({ item: ND_FRIDGE }, (inst, card) => {
    const dur = durabilityOf(inst);
    const broken = isBroken(inst);
    if (broken) {
      for (let i = card.bars.length - 1; i >= 0; i--) {
        if (card.bars[i].label === '电') card.bars.splice(i, 1);
      }
      for (let i = card.notes.length - 1; i >= 0; i--) {
        const txt = card.notes[i].text;
        if (txt.includes('通电') || txt.includes('发电机') || txt.includes('坏得') || txt.includes('没电了') || txt.includes('电量')) {
          card.notes.splice(i, 1);
        }
      }
      card.bars.push({ label: '耐久', value: 0, max: 1, text: '已报废停机', tone: 'bad' });
      card.notes.push({ text: FRIDGE_BROKEN_MSG, tone: 'warn' });
      return;
    }
    const daysLeft = (dur * DURABILITY_SPECS.nd_fridge.maxUnits) / 2400;
    card.bars.push({
      label: '耐久',
      value: dur,
      max: 1,
      text: `${Math.round(dur * 100)}%（约 ${daysLeft.toFixed(1)} 天）`,
      tone: dur > 0.45 ? 'good' : dur > 0.2 ? 'mid' : 'bad',
    });
  });
}

interface PowerSystemLike {
  step?(dt: number, ctx: GameContext): void;
  levelOf?: Map<string, number | null>;
  statusOf?: Map<string, { text: string; tone: 'ok' | 'info' | 'warn'; inVehicle: boolean; powered: boolean }>;
}

const FRIDGE_LED_DEAD_MAT = new THREE.MeshBasicMaterial({ color: 0x3a1414 });

/** what a vehicle's own cabin dome light (U) gives its interior when switched on (unified for cab and RV rear) */
const DOME_GLOW = new THREE.Color(1.0, 0.88, 0.72).multiplyScalar(0.95);
/** soft daylight window fill for living-space RVs and riding furniture so rear interiors stay bright and legible by day */
const DAY_FILL = new THREE.Color(1.0, 0.96, 0.9).multiplyScalar(0.2);
const LAMP_ZERO = new THREE.Color(0, 0, 0);
const DESK_BULB_LOCAL = new THREE.Vector3(0.26, 0.30, 0);
const DESK_DIR_LOCAL = new THREE.Vector3(0.55, -0.835, 0).normalize();
const SOLAR_BULB_LOCAL = new THREE.Vector3(0, 0.444, 0);
const LAMP_POS_TMP = new THREE.Vector3();
const LAMP_BULB_TMP = new THREE.Vector3();
const LAMP_DIR_TMP = new THREE.Vector3();
const LAMP_Q_TMP = new THREE.Quaternion();

/** a vinyl's procedural fallback song when the local archive is absent */
function madeUpVinyl(v: Vinyl): Song {
  const progs: [number, boolean][][] = [
    [[0, false], [5, false], [7, false], [0, false], [9, true], [5, false], [7, false], [0, false]],
    [[0, true], [8, false], [3, false], [10, false], [0, true], [5, true], [7, false], [0, true]],
    [[0, false], [9, true], [5, false], [7, false], [0, false], [9, true], [2, true], [7, false]],
  ];
  return { name: v.title, bpm: v.synth.bpm, beats: v.synth.style === 'waltz' ? 3 : 4, key: v.synth.key, bars: progs[v.synth.seed % progs.length], style: v.synth.style, lead: v.synth.lead, seed: v.synth.seed };
}

/** dedicated audio player for physical vinyl records spinning on a turntable (#28) */
class VinylVoice {
  private readonly out: GainNode;
  private el: HTMLAudioElement | null = null;
  private gain: GainNode | null = null;
  private src: AudioBufferSourceNode | null = null;
  private srcT0 = 0;
  private srcDur = 0;
  private gen = 0;
  vinyl = '';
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
    // warm turntable EQ (gentle vinyl warmth & rolled-off ultra highs)
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 65;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 9500;
    this.gain = this.ctx.createGain();
    src.connect(hp).connect(lp).connect(this.gain).connect(this.out);
    this.el = el;
    return el;
  }

  get at(): number {
    if (this.el && this.file) return this.el.currentTime;
    if (this.src && this.srcDur > 0) return (this.ctx.currentTime - this.srcT0) % this.srcDur;
    return 0;
  }

  play(v: Vinyl, file: string, at: number): void {
    this.stop();
    this.vinyl = v.id;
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
            /* ignore non-seekable */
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
          if (l && l.rms > 0 && this.file === file) g.gain.setTargetAtTime(Math.min(8, 0.2 / Math.max(0.01, l.rms)), this.ctx.currentTime, 0.2);
        });
      return;
    }
    const key = `${v.id}@${this.ctx.sampleRate}`;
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
    const cached = VinylVoice.made.get(key);
    if (cached) {
      startWithBuffer(cached, 0);
      return;
    }
    const gen = this.gen;
    const askedAt = this.ctx.currentTime;
    let p = VinylVoice.pending.get(key);
    if (!p) {
      p = renderSongAsync(madeUpVinyl(v), this.ctx.sampleRate).then((x) => {
        const b = this.ctx.createBuffer(1, x.length, this.ctx.sampleRate);
        b.getChannelData(0).set(x);
        VinylVoice.made.set(key, b);
        VinylVoice.pending.delete(key);
        return b;
      });
      VinylVoice.pending.set(key, p);
    }
    void p.then((b) => {
      if (this.gen !== gen || this.vinyl !== v.id || this.file !== file) return;
      startWithBuffer(b, Math.max(0, this.ctx.currentTime - askedAt));
    });
  }

  stop(): void {
    this.gen++;
    this.el?.pause();
    this.src?.stop();
    this.src = null;
    this.vinyl = '';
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

/** what each kind is called on the mark */
const NAME: Record<ApplianceKind, string> = { radio: '收音闹钟', record: '唱片机', tv: '电视', lamp: '台灯', solar: '太阳能灯' };
/** how loud each FM/TV set plays, against a car radio's 1 (record players use dedicated VinylVoice #28) */
const LOUD: Partial<Record<ApplianceKind, number>> = { radio: 0.7, tv: 0.8 };
/** the television's channels (looks.ts draws them in this order) */
export const TV_CHANNELS = ['风景台', '测试卡', '雪花', '卡通台', '新闻台'];

const T = (zh: string, en: string): Text => ({ zh, en });

/** a song's name on the radio's dial */
function songName(ch: number): string {
  return stationLabel(ch);
}

/** one appliance lying about or riding in a vehicle: the device the mark finds, and what is drawn of it */
class Unit implements GarageDevice {
  readonly id: string;
  look: ApplianceLook | null = null;
  /** how bright it is now, for a cabin's light (0 … 1) */
  glow = 0;
  private readonly ctr = new THREE.Vector3();
  private readonly sph = new THREE.Sphere();
  private readonly hitP = new THREE.Vector3();
  private readonly inv = new THREE.Matrix4();
  private readonly lray = new THREE.Ray();
  private readonly b3 = new THREE.Box3();

  constructor(
    private readonly sys: Appliances,
    readonly loose: Loose,
    /** a coffee pot on its own: drawn (the coffee in it), not a device */
    readonly potOnly: boolean,
  ) {
    this.id = `appliances:${loose.uid}`;
  }

  get item(): ItemInstance {
    return this.loose.item!;
  }

  get kind(): ApplianceKind {
    return applianceOf(this.item.item) ?? 'lamp';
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
  get radius(): number {
    return this.loose.radius;
  }

  /** what LMB does */
  get word(): Text {
    const it = this.item;
    const s = appOf(it);
    const name = NAME[this.kind];
    switch (this.kind) {
      case 'record': {
        const hv = this.sys.vinylInHands();
        if (hv) {
          const v = vinylOf(hv.item);
          return s.vinyl ? T(`换上唱片 <b>《${v?.title ?? ''}》</b>`, 'Swap vinyl') : T(`放上唱片 <b>《${v?.title ?? ''}》</b>`, 'Place vinyl');
        }
        const cur = s.vinyl ? vinylOf(s.vinyl.item) : null;
        if (!cur) return T('放黑胶唱片', 'Place a vinyl record');
        return s.on ? T(`暂停 <b>《${cur.title}》</b>`, 'Pause record') : T(`播放 <b>《${cur.title}》</b>`, 'Play record');
      }
      case 'lamp':
        return s.on ? T('关灯', 'Switch the lamp off') : T('开灯', 'Switch the lamp on');
      default:
        return s.on ? T(`关掉 <b>${name}</b>`, `Switch off`) : T(`打开 <b>${name}</b>`, `Switch on`);
    }
  }

  /** the left button held: the thing itself is picked up */
  grabbable(): NonNullable<Held> | null {
    return heldOf(this.loose);
  }

  grab(): boolean {
    const ctx = this.sys.context;
    if (!ctx) return false;
    return ctx.player.takeLoose(this.loose);
  }

  /** its second thing, on wheel while looked at (another station/channel; record player uses directional wheel volume + F eject) */
  get alt(): { word: Text; use(): void } | null {
    const it = this.item;
    const s = appOf(it);
    switch (this.kind) {
      case 'radio':
        return s.on ? { word: T('换台', 'Next station'), use: () => this.sys.next(this) } : null;
      case 'record':
        return null;
      case 'tv':
        return s.on ? { word: T('换台', 'Next channel'), use: () => this.sys.next(this) } : null;
      default:
        return null;
    }
  }

  /** directional wheel volume control for record player (0..100% in 15 steps) */
  get wheel(): { word: Text; step(delta: number): void } | null {
    if (this.kind !== 'record') return null;
    const pct = Math.round((recordVolOf(this.item) / DECK.steps) * 100);
    return {
      word: T(`音量 <b>${pct}%</b>`, `Volume <b>${pct}%</b>`),
      step: (delta: number) => this.sys.stepVolume(this, delta),
    };
  }

  /** dedicated F-key eject for vinyl record on turntable (zero conflict with wheel volume or Hold-E pickup) */
  get extraKey(): { word: Text; use(): void } | null {
    if (this.kind !== 'record') return null;
    const s = appOf(this.item);
    return s.vinyl ? { word: T('取出唱片', 'Eject vinyl'), use: () => this.sys.ejectVinyl(this) } : null;
  }

  get card(): ItemCard {
    return itemCardKept(this.item, itemNow(), this.sys.time);
  }

  use(): void {
    this.sys.press(this);
  }

  /** nothing goes into an appliance from the hands */
  take(_held: NonNullable<Held>): { ok: boolean; word: Text; keep?: boolean } | null {
    return null;
  }

  /**
   * Where the line of sight meets it: its model's box as it lies (a hand's breadth more all round), or until its
   * model is in the sphere a thing lying about is picked by. The box keeps a clock radio by a lamp its own. Riding in a
   * vehicle it is met where it is met, as a thing lying there is: the vehicle's own meshes in front of it hide it (it
   * was offered 1.2 m nearer than it stood, from when the vehicle's body was a box round it — a can in front of it
   * lost to it, and from outside it was marked through the wall).
   */
  hit(ray: THREE.Ray, reach: number): number | null {
    const l = this.loose;
    const box = this.sys.boxOf(l);
    let d: number;
    if (box) {
      this.inv.copy(l.obj.matrixWorld).invert();
      this.lray.copy(ray).applyMatrix4(this.inv);
      const m = 0.005;
      this.b3.min.set(box.minX - m, box.minY - m, box.minZ - m);
      this.b3.max.set(box.maxX + m, box.maxY + m, box.maxZ + m);
      const p = this.lray.intersectBox(this.b3, this.hitP);
      if (!p) return null;
      d = p.distanceTo(this.lray.origin);
      // Test the appliance's actual meshes so empty space around a tapered shade or stem never steals rays from items beside it.
      let hasMesh = false;
      let md = Infinity;
      l.obj.traverse((ob) => {
        const mesh = ob as THREE.Mesh;
        if (!mesh.isMesh) return;
        hasMesh = true;
        const h = castMesh(mesh, ray.origin, ray.direction, Math.min(reach, md));
        if (h && h.dist < md) md = h.dist;
      });
      if (hasMesh) {
        if (!Number.isFinite(md)) return null;
        d = md;
      }
    } else {
      const o = this.sys.origin();
      this.sph.center.set(l.x - o.x, l.y + l.mid - o.y, l.z - o.z);
      this.sph.radius = l.radius * 0.85;
      const p = ray.intersectSphere(this.sph, this.hitP);
      if (!p) return null;
      d = p.distanceTo(ray.origin);
    }
    return d > reach ? null : d;
  }

  /** where its middle is in render space (for the sounds' distance) */
  centre(): THREE.Vector3 {
    const o = this.sys.origin();
    return this.ctr.set(this.loose.x - o.x, this.loose.y + this.loose.mid - o.y, this.loose.z - o.z);
  }
}

interface LampCand {
  uid: string;
  d2: number;
  px: number;
  py: number;
  pz: number;
  dx: number;
  dy: number;
  dz: number;
  reach: number;
  cosOut: number;
  cosIn: number;
  r: number;
  g: number;
  b: number;
  assigned: boolean;
}

const LAMP_CAND_SORT = (a: LampCand, b: LampCand): number => a.d2 - b.d2;

export class Appliances implements System<GameContext>, InteractSource {
  readonly id = 'appliances';
  readonly budget = { cpuMs: 0.4 };
  /** the sets playing now (GameContext.addRadios: the game reads the list every frame) */
  readonly radios: RadioSet[] = [];
  private readonly pool: RadioSet[] = [];
  private ctx: GameContext | null = null;

  /** the game, for the devices (null before init) */
  get context(): GameContext | null {
    return this.ctx;
  }

  private readonly units = new Map<Loose, Unit>();
  private readonly list: Unit[] = [];
  private rev = -1;
  /** the system's own clock (s): the pictures, the cards kept */
  time = 0;
  /** what is drawn of them: only in a game that draws */
  private root: THREE.Group | null = null;
  private readonly now: LookNow = { on: false, ch: 0, hour: 12, coffee: -1, light: 1, exposure: 1, t: 0, dt: 0, onWall: false, vinyl: null, model: null };
  private readonly lamps = new Map<ModVehicle, THREE.Color>();
  /** stable per-UID slot assignment for portable lamps (slots 0..3) with distance hysteresis to prevent multi-lamp flicker */
  private readonly lampSlots: (string | null)[] = new Array(MAX_PORTABLE_LAMPS).fill(null);
  /** reusable zero-allocation scratch buffers for 240fps syncLocalLamps() */
  private readonly lampPool: LampCand[] = [];
  private readonly lampSlotted: (LampCand | null)[] = new Array(MAX_PORTABLE_LAMPS).fill(null);
  private readonly lampUnassigned: LampCand[] = [];
  private readonly sum = new THREE.Color();
  private vinylVoice: VinylVoice | null = null;
  private heardRecord: Unit | null = null;
  private vinylKeepT = 0;
  readonly dealtVinyls = new Set<string>();
  readonly foundVinyls = new Set<string>();
  private dealCursor = 0;
  private lastDealtVinyl = '';
  private vinylScanRev = -1;
  private readonly vehicleHitsSeen = new WeakMap<ModVehicle, number>();
  private readonly chestDealer = (_rare = false, chestS?: number): string[] => {
    const ctx = this.ctx;
    const ver = ctx?.world?.rules.version ?? 0;
    if (ver >= 10) {
      let sM = chestS;
      if (sM === undefined && ctx?.world) {
        const px = ctx.seated ? ctx.seated.sim.px : ctx.player?.walker?.x;
        sM = px !== undefined ? ctx.world.spine.sAtX(px) : 0;
      }
      if (!chestVinylAllowed(sM ?? 0, ver) || ctx?.withheld?.('nd_vinyl_01')) return [];
    }
    return [this.dealVinyl()];
  };
  private readonly powerGuard = (l: Loose): 'on' | 'flat' | null | undefined => (l.item?.item === ND_FRIDGE && isBroken(l.item) ? null : undefined);
  private readonly skipHandler = (seconds: number): void => {
    if (this.ctx && seconds > 0) this.stepFridges(seconds, this.ctx, false);
  };
  private wrappedPower: { sys: PowerSystemLike; orig: (dt: number, ctx: GameContext) => void } | null = null;

  /** Save slice persisting non-repeating 51-vinyl dealt/collected sets across saves */
  readonly slice: SaveSlice<{ dealt?: string[]; found?: string[]; cursor?: number }> = {
    id: 'appliances',
    version: 1,
    snapshot: () =>
      this.dealtVinyls.size || this.foundVinyls.size || this.dealCursor > 0
        ? {
            dealt: [...this.dealtVinyls].sort(),
            found: [...this.foundVinyls].sort(),
            ...(this.dealCursor > 0 ? { cursor: this.dealCursor } : {}),
          }
        : undefined,
    restore: (d) => {
      this.dealtVinyls.clear();
      this.foundVinyls.clear();
      for (const id of d.dealt ?? []) if (vinylOf(id)) this.dealtVinyls.add(id);
      for (const id of d.found ?? []) if (vinylOf(id)) this.foundVinyls.add(id);
      this.dealCursor = typeof d.cursor === 'number' && Number.isFinite(d.cursor) && d.cursor >= 0 ? Math.floor(d.cursor) : 0;
      this.lastDealtVinyl = '';
    },
    clear: () => {
      this.dealtVinyls.clear();
      this.foundVinyls.clear();
      this.dealCursor = 0;
      this.lastDealtVinyl = '';
    },
  };

  /**
   * Deal the next vinyl from the 51-track shuffled world pool:
   *  - Pass 1 (guaranteed zero duplicates): deals every un-dealt & uncollected vinyl in deterministic `vinylDeck(seed)` order.
   *  - Pass 2+ (after all 51 have spawned at least once): weights uncollected vinyls 4x vs collected vinyls (1x),
   *    avoiding immediate back-to-back repeats so players complete all 51 vinyls smoothly.
   */
  dealVinyl(): string {
    const ctx = this.ctx;
    const seed = ctx?.world?.seed ?? ctx?.params?.seed ?? 1;
    const deck = vinylDeck(seed);
    const gone = new Set<string>();
    for (const id of this.foundVinyls) gone.add(id);
    for (const id of this.dealtVinyls) gone.add(id);
    let id: string;
    if (gone.size < deck.length) {
      id = nextOf(deck, gone);
    } else {
      let totalW = 0;
      for (let i = 0; i < deck.length; i++) {
        const cand = deck[i];
        if (deck.length > 1 && cand === this.lastDealtVinyl) continue;
        totalW += this.foundVinyls.has(cand) ? 1 : 4;
      }
      const pick = (hash2(seed | 0, this.dealCursor++, 0x71a1) >>> 0) % Math.max(1, totalW);
      let acc = 0;
      id = deck[0];
      for (let i = 0; i < deck.length; i++) {
        const cand = deck[i];
        if (deck.length > 1 && cand === this.lastDealtVinyl) continue;
        acc += this.foundVinyls.has(cand) ? 1 : 4;
        if (pick < acc) {
          id = cand;
          break;
        }
      }
    }
    this.dealtVinyls.add(id);
    this.lastDealtVinyl = id;
    return id;
  }

  /** physical vinyl currently held in the player's hands, if any */
  vinylInHands(): ItemInstance | null {
    const h = this.ctx?.player.held;
    return h?.kind === 'item' && vinylOf(h.item.item) ? h.item : null;
  }

  init(ctx: GameContext): void {
    this.ctx = ctx;
    ensureFridgeCardLines();
    ctx.addRadios(this.radios);
    if (!chestDealers.includes(this.chestDealer)) chestDealers.push(this.chestDealer);
    if (ctx.slices && !ctx.slices.ids.includes(this.slice.id)) ctx.slices.register(this.slice);
    if (ctx.powerAt && !ctx.powerAt.includes(this.powerGuard)) ctx.powerAt.unshift(this.powerGuard);
    if (ctx.onTimeSkip && !ctx.onTimeSkip.includes(this.skipHandler)) ctx.onTimeSkip.push(this.skipHandler);
    this.installPowerFridgeGuard(ctx);
    if (ctx.core.scene && ctx.loose.root) {
      this.root = new THREE.Group();
      this.root.name = 'appliances';
      ctx.loose.root.add(this.root);
    }
  }

  /** Ensure broken nd_fridge items draw 0 W in Power.step, stay unpowered, keep LED dark, and show shutdown status */
  private installPowerFridgeGuard(ctx: GameContext): void {
    if (this.wrappedPower) return;
    const powerSys = ctx.systems?.get('power') as PowerSystemLike | undefined;
    if (!powerSys || typeof powerSys.step !== 'function') return;
    const orig = powerSys.step;
    const self = this;
    powerSys.step = function wrappedPowerStep(dt: number, stepCtx: GameContext): void {
      const list = stepCtx.loose?.list;
      if (!list || list.length === 0) {
        orig.call(powerSys, dt, stepCtx);
        return;
      }
      let hidden: { l: Loose; it: ItemInstance }[] | null = null;
      for (let i = 0; i < list.length; i++) {
        const l = list[i];
        const it = l.item;
        if (it && it.item === ND_FRIDGE && isBroken(it)) {
          (hidden ??= []).push({ l, it });
          (l as { item: ItemInstance | null | undefined }).item = undefined;
        }
      }
      if (!hidden) {
        orig.call(powerSys, dt, stepCtx);
        return;
      }
      try {
        orig.call(powerSys, dt, stepCtx);
      } finally {
        for (let i = 0; i < hidden.length; i++) {
          const { l, it } = hidden[i];
          (l as { item: ItemInstance | null | undefined }).item = it;
          (it.state ??= {}).unpowered = true;
          self.syncBrokenFridgeLed(l);
          powerSys.levelOf?.delete(it.uid);
          powerSys.statusOf?.set(it.uid, {
            text: FRIDGE_BROKEN_MSG,
            tone: 'warn',
            inVehicle: !!l.riding?.on,
            powered: false,
          });
        }
      }
    };
    this.wrappedPower = { sys: powerSys, orig };
  }

  private syncBrokenFridgeLed(l: Loose): void {
    const led = l.obj?.getObjectByName('power:fridge_led') as THREE.Mesh | undefined;
    if (led) {
      led.material = FRIDGE_LED_DEAD_MAT;
      led.visible = false;
    }
  }

  /** Scan ctx.loose.list (plus inside[] & carried[]) for un-dealt vinyls and stamp non-repeating IDs (mirroring nd-tape) */
  private scanAndDealVinyls(ctx: GameContext): void {
    if (ctx.loose.rev !== this.vinylScanRev) {
      this.vinylScanRev = ctx.loose.rev;
      const deal = (it: ItemInstance): boolean => {
        if (!vinylOf(it.item) || it.state?.dealt) return false;
        const prev = it.item;
        it.item = this.dealVinyl();
        (it.state ??= {}).dealt = true;
        return it.item !== prev;
      };
      for (const l of ctx.loose.list) {
        const it = l.item;
        if (!it) continue;
        if (deal(it)) ctx.loose.retype?.(l);
        if (it.inside) for (const x of it.inside) deal(x);
        const carried = it.state?.carried;
        if (carried) {
          for (const c of carried) {
            if (!c.item) continue;
            deal(c.item);
            if (c.item.inside) for (const y of c.item.inside) deal(y);
          }
        }
        // Preserve any vinyl already spinning/placed on a turntable platter and mark it collected
        const platter = appOf(it).vinyl;
        if (platter && vinylOf(platter.item)) {
          this.foundVinyls.add(platter.item);
          this.dealtVinyls.add(platter.item);
          (platter.state ??= {}).dealt = true;
        }
      }
    }
    const inHands = this.vinylInHands();
    if (inHands) {
      this.foundVinyls.add(inHands.item);
      (inHands.state ??= {}).dealt = true;
    }
  }

  /** True when an nd_fridge is intact and currently powered & running (vehicle power or generator within 12 m) */
  private isFridgeRunning(ctx: GameContext, l: Loose, it: ItemInstance): boolean {
    if (isBroken(it)) return false;
    const pwr = powerOf(ctx, l);
    if (pwr !== null) return pwr === 'on' && !it.state?.unpowered;
    if (it.state?.unpowered) return false;
    if (l.riding?.on) return true;
    return !!ctx.generatorOnNear?.(l.x, l.z, FRIDGE_GEN_RADIUS);
  }

  /**
   * Apply durability wear to an nd_fridge with CRITICAL freshness continuity on breakdown:
   * 1. Pre-rebase stored food while fridge is still powered (0.12x) BEFORE setting broken/unpowered.
   * 2. Set state.broken = true & state.unpowered = true (cutting 45 W draw via Power guard).
   * 3. Post-rebase stored food so its fk smoothly switches to 1.0x open-air rate from `now` with zero retroactive rot jump.
   */
  private applyFridgeWear(ctx: GameContext, l: Loose, it: ItemInstance, deltaFrac: number, wearK: number, now: number, notify: boolean): boolean {
    if (isBroken(it) || deltaFrac <= 0) return false;
    const stepFrac = deltaFrac * wearK;
    const cur = durabilityOf(it);
    const willBreak = cur - stepFrac <= 1e-7;
    if (willBreak && it.inside?.length) {
      // CRITICAL: lock in freshness at powered 0.12x rate BEFORE broken/unpowered flips effectiveDecayOf to 1.0x
      rebaseAllFresh(it.inside, now, it);
      for (let i = 0; i < it.inside.length; i++) rebaseFresh(it.inside[i], now);
    }
    const res = drainDurability(it, deltaFrac, wearK);
    if (!res.depletedNow) return false;

    const st = (it.state ??= {});
    st.durability = 0;
    st.broken = true;
    st.unpowered = true;
    if (it.inside?.length) {
      // Now that broken=true & unpowered=true, update fk smoothly to open-air 1.0x from t0 = now
      rebaseAllFresh(it.inside, now, it);
    }
    this.syncBrokenFridgeLed(l);
    ctx.loose.touch(l);

    if (notify) {
      ctx.emitSparks?.(l.x, l.y + 0.65, l.z, 0, 1.0, 0, 1.6, 12, 'spark');
      const v = l.riding?.on as ModVehicle | undefined;
      const w = ctx.player?.walker;
      const near = (!!v && (ctx.seated === v || ctx.player?.aboard?.v === v)) || !w || Math.hypot(l.x - w.x, l.z - w.z) < 12;
      if (near) {
        ctx.sound('power_off', 0.85);
        ctx.sound('tool_worn', 0.8);
        ctx.ui?.say?.(ctx.ui.lang === 'en' ? FRIDGE_BROKEN_MSG_EN : FRIDGE_BROKEN_MSG, 4.0);
      }
    }
    return true;
  }

  /** Step durability wear for all powered running nd_fridge items (6 game-days = 14,400 s at 100%, scaled by wearK) */
  private stepFridges(dt: number, ctx: GameContext, notify = true): void {
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    const list = ctx.loose?.list;
    if (!list || list.length === 0) return;
    const now = itemNow();
    const wearK = wearKOf(ctx);
    const maxSec = DURABILITY_SPECS.nd_fridge.maxUnits;
    for (let i = 0; i < list.length; i++) {
      const l = list[i];
      const it = l.item;
      if (!it || it.item !== ND_FRIDGE) continue;
      if (isBroken(it)) {
        if (!it.state?.unpowered) {
          (it.state ??= {}).unpowered = true;
          if (it.inside?.length) rebaseAllFresh(it.inside, now, it);
        }
        this.syncBrokenFridgeLed(l);
        continue;
      }
      if (safeDt <= 0 || !this.isFridgeRunning(ctx, l, it)) continue;
      this.applyFridgeWear(ctx, l, it, safeDt / maxSec, wearK, now, notify);
    }
  }

  /** Inflict hard-crash durability damage (-0.05) on all intact nd_fridge items riding in `vehicle` (or any vehicle when omitted) */
  crashDamage(vehicle?: ModVehicle | null, ctxOverride?: GameContext): number {
    const ctx = ctxOverride ?? this.ctx;
    const list = ctx?.loose?.list;
    if (!ctx || !list) return 0;
    const loss = DURABILITY_SPECS.nd_fridge.crashLoss ?? 0.05;
    const now = itemNow();
    let hitCount = 0;
    for (let i = 0; i < list.length; i++) {
      const l = list[i];
      const it = l.item;
      if (!it || it.item !== ND_FRIDGE || isBroken(it)) continue;
      const ridingOn = l.riding?.on as ModVehicle | undefined;
      if (!ridingOn) continue;
      if (vehicle && ridingOn !== vehicle) continue;
      this.applyFridgeWear(ctx, l, it, loss, 1, now, true);
      hitCount++;
    }
    return hitCount;
  }

  /** Detect hard vehicle collisions (v.sim.hits delta with lastHitSpeed >= 6 m/s) and apply fridge crash wear */
  private checkVehicleCrashes(ctx: GameContext): void {
    const vehicles = ctx.vehicles;
    if (!vehicles) return;
    for (let i = 0; i < vehicles.length; i++) {
      const v = vehicles[i];
      const hits = v.sim?.hits;
      if (typeof hits !== 'number') continue;
      const prev = this.vehicleHitsSeen.get(v);
      this.vehicleHitsSeen.set(v, hits);
      if (prev !== undefined && hits !== prev && (v.sim?.lastHitSpeed ?? 0) >= FRIDGE_CRASH_SPEED) {
        this.crashDamage(v, ctx);
      }
    }
  }

  origin(): { x: number; y: number; z: number } {
    return this.ctx?.core.origin ?? { x: 0, y: 0, z: 0 };
  }

  /** a thing's model's box in its own frame (null: its model not in yet) */
  boxOf(l: Loose): ThingBox | null {
    return this.ctx?.cargo.boxOf?.(heldOf(l)) ?? null;
  }

  /** the appliances lying about now, in the order they were found (the harness) */
  get all(): readonly Unit[] {
    return this.list;
  }

  /** the units brought up to date with the things lying about (only when they have changed) */
  private refresh(ctx: GameContext): void {
    const loose = ctx.loose;
    if (loose.rev === this.rev) return;
    this.rev = loose.rev;
    const seen = new Set<Loose>();
    for (const l of loose.list) {
      const it = l.item;
      if (!it) continue;
      const kind = applianceOf(it.item);
      // coffee_pot liquid column is rendered by nd-water (supporting coffee, water, milk without duplicate z-fighting)
      const pot = false;
      if (!kind && !pot) continue;
      seen.add(l);
      // (an appliance is found by the mark as its device: E works it, F held picks it up)
      if (!pot) l.device = true;
      let u = this.units.get(l);
      // (a pot become a machine or the other way round: made again)
      if (u && u.potOnly !== pot) {
        this.drop(u);
        u = undefined;
      }
      if (!u) {
        u = new Unit(this, l, pot);
        this.units.set(l, u);
        this.list.push(u);
      }
    }
    for (const u of [...this.list]) if (!seen.has(u.loose)) this.drop(u);
  }

  private drop(u: Unit): void {
    u.look?.dispose();
    u.look = null;
    this.units.delete(u.loose);
    const i = this.list.indexOf(u);
    if (i >= 0) this.list.splice(i, 1);
  }

  step(dt: number, ctx: GameContext): void {
    this.time += dt;
    this.refresh(ctx);
    this.scanAndDealVinyls(ctx);
    this.checkVehicleCrashes(ctx);
    this.stepFridges(dt, ctx, true);
  }

  lateUpdate(dt: number, ctx: GameContext): void {
    this.refresh(ctx);
    this.scanAndDealVinyls(ctx);
    const n = this.now;
    n.dt = dt;
    n.t = this.time;
    n.hour = ctx.clock.hour;
    n.exposure = ctx.core.exposure ?? 1;
    const sky = globals.uSkyColor.value as THREE.Color;
    const sun = globals.uSunColor.value as THREE.Color;
    // (the light the sky and the sun give a thing, about 1 at noon)
    n.light = Math.min(1, ((sky.r + sky.g + sky.b) / 3) * 1.4 + ((sun.r + sun.g + sun.b) / 3) * 0.35);
    const night = ctx.env.sky?.night ?? 0;
    // the sets playing, the lamps in vehicles
    let sets = 0;
    for (const c of this.lamps.values()) c.setRGB(0, 0, 0);
    for (const u of this.list) {
      const it = u.item;
      const s = appOf(it);
      const kind = u.potOnly ? null : u.kind;
      const on = !!s.on && !u.loose.shut && (kind !== 'solar' || night > 0.35);
      // what is drawn of it, where it lies
      if (this.root) {
        if (!u.look) {
          u.look = makeLook(u.potOnly ? 'pot' : u.kind);
          if (u.look) this.root.add(u.look.group);
        }
        const look = u.look;
        if (look) {
          const g = look.group;
          if (this.resolveRenderPose(u, ctx, LAMP_POS_TMP, LAMP_Q_TMP)) {
            const o = ctx.core.origin;
            g.position.set(LAMP_POS_TMP.x + (o?.x ?? 0), LAMP_POS_TMP.y + (o?.y ?? 0), LAMP_POS_TMP.z + (o?.z ?? 0));
            g.quaternion.copy(LAMP_Q_TMP);
          } else {
            g.position.copy(u.loose.obj.position);
            g.quaternion.copy(u.loose.obj.quaternion);
          }
          n.on = on;
          n.ch = channelOf(it);
          n.coffee = u.potOnly ? (it.litres ?? 0) / (itemDef(COFFEE_POT).drink?.litres ?? 1) : -1;
          n.onWall = u.loose.stow === 'wall';
          const vin = kind === 'record' && s.vinyl ? vinylOf(s.vinyl.item) : null;
          n.vinyl = vin ? { id: vin.id, label: vin.label, accent: vin.accent } : null;
          n.model = kind === 'record' ? modelOf(u.loose) : null;
          look.update(n);
          u.glow = glowOf(look);
        }
      } else u.glow = on ? 1 : 0;
      if (!kind) continue;
      // playing: heard where it stands
      const loud = LOUD[kind];
      if (loud && s.on) {
        const r = (this.pool[sets] ??= { x: 0, y: 0, z: 0, song: 0, loud: 0, inside: null });
        r.x = u.x;
        r.y = u.y;
        r.z = u.z;
        r.song = channelOf(it);
        r.loud = loud;
        r.inside = (u.loose.riding?.on as ModVehicle | undefined) ?? null;
        this.radios[sets++] = r;
      }
      // a lamp, a television on in a vehicle: its inside lit
      const glow = CABIN_GLOW[kind];
      const v = u.loose.riding?.on as ModVehicle | undefined;
      if (glow && v && u.glow > 0.01) {
        let c = this.lamps.get(v);
        if (!c) this.lamps.set(v, (c = new THREE.Color(0, 0, 0)));
        const flick = kind === 'tv' ? 0.8 + 0.2 * Math.sin(this.time * 7.1) * Math.sin(this.time * 2.3 + 1.1) : 1;
        c.r += glow.r * u.glow * flick;
        c.g += glow.g * u.glow * flick;
        c.b += glow.b * u.glow * flick;
      }
    }
    this.radios.length = sets;
    this.hearVinyls(dt, ctx);
    // Unified single vehicle interior dome light (strictly toggled by driver U via v.domeOn, never double-stacked)
    // plus soft daytime window fill for walkable RV interiors.
    const power = ctx.systems.get('power') as { ceilingOf?(v: ModVehicle): number } | undefined;
    const dayAmt = Math.max(0, 1 - night) * n.light;
    const domeScale = 0.28 + 0.72 * night;
    for (let i = 0; i < ctx.vehicles.length; i++) {
      const v = ctx.vehicles[i];
      if (dayAmt > 0.02 && roomOf(v.view.frame.id)) {
        let c = this.lamps.get(v);
        if (!c) this.lamps.set(v, (c = new THREE.Color(0, 0, 0)));
        c.r += DAY_FILL.r * dayAmt;
        c.g += DAY_FILL.g * dayAmt;
        c.b += DAY_FILL.b * dayAmt;
      }
      const dome = power?.ceilingOf ? power.ceilingOf(v) : v.domeOn && v.sys.canLightDome() ? 1 : 0;
      if (dome > 0.004) {
        let c = this.lamps.get(v);
        if (!c) this.lamps.set(v, (c = new THREE.Color(0, 0, 0)));
        c.r += DOME_GLOW.r * domeScale * dome;
        c.g += DOME_GLOW.g * domeScale * dome;
        c.b += DOME_GLOW.b * domeScale * dome;
      }
    }
    for (const [v, c] of this.lamps) {
      if (!ctx.vehicles.includes(v)) {
        this.lamps.delete(v);
        continue;
      }
      this.sum.copy(c);
      v.view.mats.setCabinLamp(this.sum);
      ctx.loose.setRidingCabinLamp(v, this.sum);
    }
    // Sync held items, R-mode placement previews, held stove pots, and item surfaceMaterials to the active cabin lamp
    const ndPlace = ctx.systems.get('nd-place') as { targetVehicle?(): ModVehicle | null } | undefined;
    const handV = ctx.seated ?? ctx.player.aboard?.v ?? ndPlace?.targetVehicle?.() ?? null;
    const handLamp = handV ? (this.lamps.get(handV) ?? LAMP_ZERO) : LAMP_ZERO;
    ctx.heldThing.setCabinLamp?.(handLamp);
    ctx.loose.mats?.lookOf?.('kitchen:held:pot')?.setCabinLamp(handLamp);
    (globals.uCabinLamp.value as THREE.Color).copy(handLamp);
    // Feed up to MAX_PORTABLE_LAMPS (4, slots 0..3) nearest lit portable desk/solar lamps; slot 4 is reserved for worn headlamp
    this.syncLocalLamps(ctx, night);
  }

  /**
   * Resolve an appliance's exact current-frame render-space pose (`outPos`, `outQuat`):
   * - For vehicle/carrier-riding appliances (`u.loose.riding`), transforms directly through `riding.on.frame.matrixWorld`
   *   so pose & spotlight uniforms match the vehicle on the EXACT same frame even before `loose.follow()` runs.
   * - For static appliances under `ctx.loose.root`, subtracts `ctx.core.origin` directly to avoid 1-frame jumps on rebase frames.
   * Returns `true` when resolved directly from a riding carrier frame.
   */
  private resolveRenderPose(u: Unit, ctx: GameContext, outPos: THREE.Vector3, outQuat: THREE.Quaternion): boolean {
    const l = u.loose;
    const r = l.riding;
    if (r && r.on?.frame) {
      r.on.frame.updateWorldMatrix(true, false);
      outPos.copy(r.pos).applyMatrix4(r.on.frame.matrixWorld);
      r.on.frame.getWorldQuaternion(outQuat).multiply(r.rot);
      return true;
    }
    const o = ctx.core.origin;
    if (l.obj.parent && l.obj.parent === ctx.loose?.root && o) {
      outPos.set(l.obj.position.x - o.x, l.obj.position.y - o.y, l.obj.position.z - o.z);
      outQuat.copy(l.obj.quaternion);
      return false;
    }
    l.obj.updateWorldMatrix(true, false);
    l.obj.getWorldPosition(outPos);
    l.obj.getWorldQuaternion(outQuat);
    return false;
  }

  /**
   * Post-vehicle-pose synchronization hook (C6): syncs all appliance overlay meshes (`u.look.group`) and GLSL
   * `uLocalLamp*` uniforms (slots 0..3) to the current frame's vehicle transforms.
   * Already invoked via direct `riding.on.frame` reads inside `lateUpdate()`, and safe for `ModGame.ts` to call
   * explicitly right after vehicle pose updates / `loose.follow()` with zero allocations.
   */
  syncLamps(ctxOverride?: GameContext): void {
    const ctx = ctxOverride ?? this.ctx;
    if (!ctx) return;
    this.refresh(ctx);
    if (this.root) {
      const o = ctx.core.origin;
      const ox = o?.x ?? 0;
      const oy = o?.y ?? 0;
      const oz = o?.z ?? 0;
      for (let i = 0; i < this.list.length; i++) {
        const u = this.list[i];
        const look = u.look;
        if (!look) continue;
        const g = look.group;
        if (this.resolveRenderPose(u, ctx, LAMP_POS_TMP, LAMP_Q_TMP)) {
          g.position.set(LAMP_POS_TMP.x + ox, LAMP_POS_TMP.y + oy, LAMP_POS_TMP.z + oz);
          g.quaternion.copy(LAMP_Q_TMP);
        } else {
          g.position.copy(u.loose.obj.position);
          g.quaternion.copy(u.loose.obj.quaternion);
        }
        g.updateMatrixWorld(true);
      }
    }
    const night = ctx.env.sky?.night ?? 0;
    this.syncLocalLamps(ctx, night);
  }

  /** push up to MAX_PORTABLE_LAMPS (slots 0..3) lit desk/solar lamps into shaderlib uLocalLamp* uniforms with stable slot hysteresis (zero allocations) */
  private syncLocalLamps(ctx: GameContext, night: number): void {
    const cam = ctx.core.camera?.position;
    const pArr = globals.uLocalLampP.value as Float32Array;
    const dArr = globals.uLocalLampD.value as Float32Array;
    const cArr = globals.uLocalLampC.value as Float32Array;
    let candCount = 0;
    for (let i = 0; i < this.list.length; i++) {
      const u = this.list[i];
      if (u.potOnly || u.loose.shut || u.glow <= 0.01) continue;
      if (u.kind !== 'lamp' && u.kind !== 'solar') continue;
      const isDesk = u.kind === 'lamp';
      this.resolveRenderPose(u, ctx, LAMP_POS_TMP, LAMP_Q_TMP);
      LAMP_BULB_TMP.copy(isDesk ? DESK_BULB_LOCAL : SOLAR_BULB_LOCAL).applyQuaternion(LAMP_Q_TMP).add(LAMP_POS_TMP);
      const d2 = cam ? LAMP_BULB_TMP.distanceToSquared(cam) : 0;
      const uid = u.loose.uid;
      let alreadySlotted = false;
      for (let s = 0; s < MAX_PORTABLE_LAMPS; s++) {
        if (this.lampSlots[s] === uid) {
          alreadySlotted = true;
          break;
        }
      }
      const maxD2 = alreadySlotted ? 961 : 900;
      if (d2 > maxD2) continue;
      let cand = this.lampPool[candCount];
      if (!cand) {
        cand = { uid: '', d2: 0, px: 0, py: 0, pz: 0, dx: 0, dy: -1, dz: 0, reach: 0, cosOut: 0, cosIn: 0, r: 0, g: 0, b: 0, assigned: false };
        this.lampPool.push(cand);
      }
      candCount++;
      cand.uid = uid;
      cand.d2 = d2;
      cand.px = LAMP_BULB_TMP.x;
      cand.py = LAMP_BULB_TMP.y;
      cand.pz = LAMP_BULB_TMP.z;
      cand.assigned = false;
      if (isDesk) {
        LAMP_DIR_TMP.copy(DESK_DIR_LOCAL).applyQuaternion(LAMP_Q_TMP).normalize();
        const gain = 1.4 * u.glow * (0.58 + 0.68 * night);
        cand.dx = LAMP_DIR_TMP.x;
        cand.dy = LAMP_DIR_TMP.y;
        cand.dz = LAMP_DIR_TMP.z;
        cand.reach = 5.0;
        cand.cosOut = 0.28;
        cand.cosIn = 0.78;
        cand.r = 1.0 * gain;
        cand.g = 0.76 * gain;
        cand.b = 0.44 * gain;
      } else {
        const gain = 0.9 * u.glow;
        cand.dx = 0;
        cand.dy = -1;
        cand.dz = 0;
        cand.reach = 3.8;
        cand.cosOut = -1.0;
        cand.cosIn = 0.0;
        cand.r = 1.0 * gain;
        cand.g = 0.86 * gain;
        cand.b = 0.58 * gain;
      }
    }
    // Step 1: retain already-assigned active lamps in their exact shader slot (prevents multi-lamp index swaps)
    const slotted = this.lampSlotted;
    for (let i = 0; i < MAX_PORTABLE_LAMPS; i++) {
      slotted[i] = null;
      const uid = this.lampSlots[i];
      if (uid === null) continue;
      let hit: LampCand | null = null;
      for (let ci = 0; ci < candCount; ci++) {
        const c = this.lampPool[ci];
        if (c.uid === uid && !c.assigned) {
          hit = c;
          break;
        }
      }
      if (hit) {
        slotted[i] = hit;
        hit.assigned = true;
      } else {
        this.lampSlots[i] = null;
      }
    }
    // Step 2: fill empty slots with nearest unassigned lamps, and only evict farthest slot with distance hysteresis
    const unassigned = this.lampUnassigned;
    unassigned.length = 0;
    for (let ci = 0; ci < candCount; ci++) {
      const c = this.lampPool[ci];
      if (!c.assigned) unassigned.push(c);
    }
    if (unassigned.length > 1) unassigned.sort(LAMP_CAND_SORT);
    for (let ui = 0; ui < unassigned.length; ui++) {
      const cand = unassigned[ui];
      let emptyIdx = -1;
      for (let i = 0; i < MAX_PORTABLE_LAMPS; i++) {
        if (slotted[i] === null) {
          emptyIdx = i;
          break;
        }
      }
      if (emptyIdx >= 0) {
        slotted[emptyIdx] = cand;
        this.lampSlots[emptyIdx] = cand.uid;
        cand.assigned = true;
        continue;
      }
      let worstIdx = -1;
      let worstD2 = -1;
      for (let i = 0; i < MAX_PORTABLE_LAMPS; i++) {
        const cur = slotted[i]!;
        if (cur.d2 > worstD2) {
          worstD2 = cur.d2;
          worstIdx = i;
        }
      }
      if (worstIdx >= 0 && cand.d2 < worstD2 * 0.85 - 0.5) {
        slotted[worstIdx] = cand;
        this.lampSlots[worstIdx] = cand.uid;
        cand.assigned = true;
      }
    }
    for (let i = 0; i < MAX_PORTABLE_LAMPS; i++) {
      const k = i * 4;
      const s = slotted[i];
      if (s) {
        pArr[k] = s.px;
        pArr[k + 1] = s.py;
        pArr[k + 2] = s.pz;
        pArr[k + 3] = s.reach;
        dArr[k] = s.dx;
        dArr[k + 1] = s.dy;
        dArr[k + 2] = s.dz;
        dArr[k + 3] = s.cosOut;
        cArr[k] = s.r;
        cArr[k + 1] = s.g;
        cArr[k + 2] = s.b;
        cArr[k + 3] = s.cosIn;
      } else {
        pArr[k] = pArr[k + 1] = pArr[k + 2] = pArr[k + 3] = 0;
        dArr[k] = dArr[k + 1] = dArr[k + 2] = dArr[k + 3] = 0;
        cArr[k] = cArr[k + 1] = cArr[k + 2] = cArr[k + 3] = 0;
      }
    }
  }

  near(at: PlanPoint, r: number, out: GarageDevice[]): void {
    for (let i = 0; i < this.list.length; i++) {
      const u = this.list[i];
      if (u.potOnly) continue;
      const l = u.loose;
      const dx = l.x - at.x;
      const dz = l.z - at.z;
      const rr = r + l.radius;
      if (dx * dx + dz * dz <= rr * rr) out.push(u);
    }
  }

  // ------------------------------------------------------------------ what the buttons do

  /** LMB press on an appliance */
  press(u: Unit): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const it = u.item;
    if (u.kind === 'record') {
      const heldV = this.vinylInHands();
      if (heldV) {
        this.placeVinyl(u, heldV);
        return;
      }
      const cur = appOf(it).vinyl;
      if (!cur || !vinylOf(cur.item)) {
        ctx.sound('switch', 0.45);
        ctx.player.flashWhy('先拿一张黑胶唱片放上去');
        return;
      }
      if (!appOf(it).on) {
        const pwr = powerOf(ctx, u.loose);
        if (pwr !== 'on') {
          ctx.sound('switch', 0.6);
          ctx.player.flashWhy(pwr === 'flat' ? '没电了' : '未通电');
          return;
        }
      }
      const on = toggle(it);
      ctx.sound('switch', 0.55);
      const v = vinylOf(cur.item)!;
      if (on) ctx.ui.say(`唱片机：《${v.title}》`, 2.2);
      ctx.loose.touch(u.loose);
      return;
    }
    // Non-solar appliances strictly require vehicle power or a running generator within 12 m
    if (!appOf(it).on && u.kind !== 'solar') {
      const pwr = powerOf(ctx, u.loose);
      if (pwr !== 'on') {
        ctx.sound('switch', 0.6);
        ctx.player.flashWhy(pwr === 'flat' ? '没电了' : '未通电');
        return;
      }
    }
    const on = toggle(it);
    if (u.kind === 'tv') ctx.sound(on ? 'power_on' : 'power_off', 0.5);
    else ctx.sound('switch', 0.6);
    if (on && u.kind === 'radio') ctx.ui.say(`${NAME[u.kind]}：「${songName(channelOf(it))}」`, 2.2);
    if (on && u.kind === 'tv') ctx.ui.say(`电视：${TV_CHANNELS[channelOf(it)]}`, 2);
    if (on && u.kind === 'solar' && (ctx.env.sky?.night ?? 0) <= 0.35) ctx.player.flashWhy('天黑了才亮');
    ctx.loose.touch(u.loose);
  }

  /** place or swap a physical vinyl from hands onto the turntable platter and begin spinning (#28) */
  placeVinyl(u: Unit, item: ItemInstance): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const pl = ctx.player;
    const slot = pl.slots.findIndex((h) => h?.kind === 'item' && h.item === item);
    if (slot < 0) return;
    const s = appState(u.item);
    const old = s.vinyl;
    pl.slots[slot] = old ? { kind: 'item', item: old } : null;
    s.vinyl = item;
    s.vinylAt = 0;
    this.foundVinyls.add(item.item);
    this.dealtVinyls.add(item.item);
    (item.state ??= {}).dealt = true;
    const pwr = powerOf(ctx, u.loose);
    if (pwr === 'on') s.on = true;
    else delete s.on;
    ctx.sound('container_open', 0.35);
    const v = vinylOf(item.item);
    if (v) ctx.ui.say(s.on ? `放上黑胶：《${v.title}》` : `已放上《${v.title}》（${pwr === 'flat' ? '没电' : '未通电'}）`, 2.4);
    ctx.loose.touch(u.loose);
  }

  /** lift the tonearm and take the physical vinyl off the turntable back into a free hand (#28) */
  ejectVinyl(u: Unit): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const s = appState(u.item);
    const cur = s.vinyl;
    if (!cur) return;
    const pl = ctx.player;
    const free = pl.freeSlot();
    if (free < 0) return void pl.flashWhy('手满了');
    pl.slots[free] = { kind: 'item', item: cur };
    pl.sel = free;
    delete s.vinyl;
    delete s.vinylAt;
    delete s.on;
    ctx.sound('container_open', 0.3);
    const v = vinylOf(cur.item);
    if (v) ctx.ui.say(`取出黑胶：《${v.title}》`, 2.0);
    ctx.loose.touch(u.loose);
  }

  /** adjust record player music volume smoothly via mouse wheel (0..100% in 15 steps, persisted on item) */
  stepVolume(u: Unit, delta: number): void {
    const ctx = this.ctx;
    if (!ctx || u.kind !== 'record') return;
    const prev = recordVolOf(u.item);
    const next = stepRecordVol(u.item, delta);
    if (next !== prev) {
      ctx.sound('switch', 0.35);
      ctx.loose.touch(u.loose);
    }
    const pct = Math.round((next / DECK.steps) * 100);
    ctx.player.flashWhy(next === 0 ? '唱片机：静音 (0%)' : `唱片机音量 ${pct}%`);
  }

  /** stream the loudest spinning turntable's exact vinyl song through VinylVoice */
  private hearVinyls(dt: number, ctx: GameContext): void {
    const au = ctx.audio;
    const dest = au?.musicBus ?? au?.output;
    if (!au?.context || !dest) return;
    const px = ctx.seated ? ctx.seated.sim.px : ctx.player.walker.x;
    const pz = ctx.seated ? ctx.seated.sim.pz : ctx.player.walker.z;
    let best: { u: Unit; v: Vinyl; l: number } | null = null;
    for (const u of this.list) {
      if (u.potOnly || u.kind !== 'record') continue;
      const s = appOf(u.item);
      if (!s.on || !s.vinyl) continue;
      const vin = vinylOf(s.vinyl.item);
      if (!vin) continue;
      const volFrac = recordVolOf(u.item) / DECK.steps;
      if (volFrac <= 0) continue;
      const d = Math.hypot(u.x - px, u.z - pz);
      const ride = u.loose.riding?.on as ModVehicle | undefined;
      const inSame = !!ride && (ctx.seated === ride || ctx.player.aboard?.v === ride);
      const base = inSame ? 0.24 : 0.24 * deckFalloff(d) * (ride ? 0.35 + 0.65 * (1 - ride.sys.derived.enclosed) : 1);
      const l = base * volFrac;
      if (l > 0.0005 && (!best || l > best.l)) best = { u, v: vin, l };
    }
    this.vinylVoice ??= new VinylVoice(au.context, dest);
    const voice = this.vinylVoice;
    if (!best) {
      if (this.heardRecord && voice.vinyl) appState(this.heardRecord.item).vinylAt = voice.at;
      if (voice.vinyl) voice.stop();
      voice.level(0);
      this.heardRecord = null;
      return;
    }
    if (this.heardRecord !== best.u || voice.vinyl !== best.v.id) {
      if (this.heardRecord && voice.vinyl) appState(this.heardRecord.item).vinylAt = voice.at;
      this.heardRecord = best.u;
      const a = soundArchive();
      const file = a?.live ? (a.table?.stations[best.v.station]?.songs.find((x) => x.title === best.v.song)?.file ?? '') : '';
      voice.play(best.v, file, appOf(best.u.item).vinylAt ?? 0);
      this.vinylKeepT = 0;
    }
    voice.level(best.l);
    this.vinylKeepT += dt;
    if (this.vinylKeepT >= 0.5) {
      this.vinylKeepT = 0;
      appState(best.u.item).vinylAt = voice.at;
    }
  }

  /** F let go at once: the next station or TV channel */
  next(u: Unit): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (u.kind === 'record') {
      this.ejectVinyl(u);
      return;
    }
    const ch = nextChannel(u.item);
    ctx.sound('switch', 0.4);
    if (u.kind === 'tv') ctx.ui.say(`电视：${TV_CHANNELS[ch]}`, 1.8);
    else ctx.ui.say(`${NAME[u.kind]}：「${songName(ch)}」`, 2);
    ctx.loose.touch(u.loose);
  }

  telemetry(): Record<string, unknown> {
    return {
      count: this.list.filter((u) => !u.potOnly).length,
      on: this.list.filter((u) => !u.potOnly && appOf(u.item).on).map((u) => u.item.item),
      playing: this.radios.map((r) => r.song),
      vinyl: this.vinylVoice?.vinyl ?? '',
      vinylCount: VINYLS.length,
      dealtVinyls: this.dealtVinyls.size,
      foundVinyls: this.foundVinyls.size,
    };
  }

  dispose(): void {
    const cdIdx = chestDealers.indexOf(this.chestDealer);
    if (cdIdx >= 0) chestDealers.splice(cdIdx, 1);
    if (this.ctx?.powerAt) {
      const pi = this.ctx.powerAt.indexOf(this.powerGuard);
      if (pi >= 0) this.ctx.powerAt.splice(pi, 1);
    }
    if (this.ctx?.onTimeSkip) {
      const si = this.ctx.onTimeSkip.indexOf(this.skipHandler);
      if (si >= 0) this.ctx.onTimeSkip.splice(si, 1);
    }
    if (this.wrappedPower) {
      this.wrappedPower.sys.step = this.wrappedPower.orig;
      this.wrappedPower = null;
    }
    this.vinylVoice?.dispose();
    this.vinylVoice = null;
    this.lampSlots.fill(null);
    this.lampSlotted.fill(null);
    this.lampUnassigned.length = 0;
    this.lampPool.length = 0;
    const pArr = globals.uLocalLampP.value as Float32Array;
    const dArr = globals.uLocalLampD.value as Float32Array;
    const cArr = globals.uLocalLampC.value as Float32Array;
    const end = MAX_PORTABLE_LAMPS * 4;
    pArr.fill(0, 0, end);
    dArr.fill(0, 0, end);
    cArr.fill(0, 0, end);
    (globals.uCabinLamp.value as THREE.Color).setRGB(0, 0, 0);
    for (const u of [...this.list]) this.drop(u);
    this.root?.removeFromParent();
    this.root = null;
  }
}

declare module '../../../../core/modcar/items' {
  interface ItemState {
    /** stamped once a physical tape or vinyl record has been dealt its unique world deck ID */
    dealt?: boolean;
  }
}
