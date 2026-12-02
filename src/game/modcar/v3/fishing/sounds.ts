/**
 * 3A real-recorded fishing audio engine (ZERO synthesized oscillators, ZERO procedural white noise).
 *
 * Every one-shot event and continuous loop (`reel`, `drag`, `tension`) is decoded from studio-recorded
 * MP3 assets bundled in `public/audio-archive/sfx/fish_*.mp3` (registered in `__cues.json` and `cueSpec.ts`).
 * Played through the game's master SFX bus (`GameContext.audio`), respecting master/SFX volume and mute.
 */
import { ARCHIVE_URL, archiveUrl } from '../../soundArchive';

export type FishSound =
  | 'cast'
  | 'plop'
  | 'nibble'
  | 'bite'
  | 'strike'
  | 'tell'
  | 'snap'
  | 'splash'
  | 'jump'
  | 'coin'
  | 'click'
  | 'miss'
  | 'zap'
  | 'junk'
  | 'sky'
  | 'thrash'
  | 'slap'
  | 'catch';

export type FishCueId =
  | `fish_${FishSound}`
  | 'fish_landed_common'
  | 'fish_landed_rare'
  | 'fish_reel_loop'
  | 'fish_drag_loop'
  | 'fish_tension_loop';

/** Bundled fallback manifest matching `tools/audio/pack_fishing.mjs` and `public/audio-archive/__cues.json`. */
export const FISH_ARCHIVE_FILES: Readonly<Record<FishCueId, readonly string[]>> = {
  fish_cast: ['sfx/fish_cast_01.mp3', 'sfx/fish_cast_02.mp3', 'sfx/fish_cast_03.mp3'],
  fish_plop: ['sfx/fish_plop_01.mp3', 'sfx/fish_plop_02.mp3', 'sfx/fish_plop_03.mp3'],
  fish_nibble: ['sfx/fish_nibble_01.mp3', 'sfx/fish_nibble_02.mp3', 'sfx/fish_nibble_03.mp3'],
  fish_bite: ['sfx/fish_bite_01.mp3', 'sfx/fish_bite_02.mp3', 'sfx/fish_bite_03.mp3'],
  fish_strike: ['sfx/fish_strike_01.mp3', 'sfx/fish_strike_02.mp3', 'sfx/fish_strike_03.mp3'],
  fish_tell: ['sfx/fish_tell_01.mp3', 'sfx/fish_tell_02.mp3'],
  fish_snap: ['sfx/fish_snap_01.mp3', 'sfx/fish_snap_02.mp3', 'sfx/fish_snap_03.mp3'],
  fish_splash: ['sfx/fish_splash_01.mp3', 'sfx/fish_splash_02.mp3', 'sfx/fish_splash_03.mp3'],
  fish_jump: ['sfx/fish_jump_01.mp3', 'sfx/fish_jump_02.mp3'],
  fish_thrash: ['sfx/fish_thrash_01.mp3', 'sfx/fish_thrash_02.mp3', 'sfx/fish_thrash_03.mp3'],
  fish_catch: ['sfx/fish_catch_01.mp3', 'sfx/fish_catch_02.mp3', 'sfx/fish_catch_03.mp3'],
  fish_slap: ['sfx/fish_slap_01.mp3', 'sfx/fish_slap_02.mp3', 'sfx/fish_slap_03.mp3'],
  fish_zap: ['sfx/fish_zap_01.mp3'],
  fish_coin: ['sfx/fish_coin_01.mp3', 'sfx/fish_coin_02.mp3'],
  fish_click: ['sfx/fish_click_01.mp3', 'sfx/fish_click_02.mp3', 'sfx/fish_click_03.mp3'],
  fish_miss: ['sfx/fish_miss_01.mp3', 'sfx/fish_miss_02.mp3'],
  fish_junk: ['sfx/fish_junk_01.mp3', 'sfx/fish_junk_02.mp3'],
  fish_sky: ['sfx/fish_sky_01.mp3'],
  fish_landed_common: ['sfx/fish_landed_common_01.mp3', 'sfx/fish_landed_common_02.mp3'],
  fish_landed_rare: ['sfx/fish_landed_rare_01.mp3', 'sfx/fish_landed_rare_02.mp3'],
  fish_reel_loop: ['sfx/fish_reel_loop.mp3'],
  fish_drag_loop: ['sfx/fish_drag_loop.mp3'],
  fish_tension_loop: ['sfx/fish_tension_loop.mp3'],
};

interface LoopTrack {
  readonly cue: FishCueId;
  src: AudioBufferSourceNode | null;
  gain: GainNode | null;
  started: boolean;
  lastGain: number;
  lastRate: number;
}

const MAX_CONCURRENT_FETCH = 6;

export class FishAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private cueFiles: Record<string, readonly string[]> = { ...FISH_ARCHIVE_FILES };
  private readonly buffers = new Map<string, AudioBuffer | null>();
  private readonly inflight = new Map<string, Promise<AudioBuffer | null>>();
  private readonly lastPicked = new Map<string, string>();
  private readonly fetchQueue: Array<() => void> = [];
  private busyFetch = 0;
  private tableProbed = false;
  private warmed = false;

  private readonly loops: Record<'reel' | 'drag' | 'tension', LoopTrack> = {
    reel: { cue: 'fish_reel_loop', src: null, gain: null, started: false, lastGain: 0, lastRate: 1 },
    drag: { cue: 'fish_drag_loop', src: null, gain: null, started: false, lastGain: 0, lastRate: 1 },
    tension: { cue: 'fish_tension_loop', src: null, gain: null, started: false, lastGain: 0, lastRate: 1 },
  };

  /** Diagnostic counters for live verification & tests (decoded buffers, failed loads, cue play counts). */
  readonly played = new Map<string, number>();
  failed = 0;
  volume = 0.85;

  /** Attach to the game's AudioContext & SFX output bus and immediately begin warming all real recordings. */
  attach(ctx: AudioContext | null, out: AudioNode | null): void {
    if (this.ctx || !ctx || !out) return;
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(out);
    for (const track of Object.values(this.loops)) {
      const g = ctx.createGain();
      g.gain.value = 0;
      g.connect(this.master);
      track.gain = g;
    }
    this.warmAll();
  }

  /** Number of real fishing audio buffers currently decoded and ready in memory. */
  get decodedCount(): number {
    let n = 0;
    for (const v of this.buffers.values()) if (v) n++;
    return n;
  }

  /** Preload every fishing one-shot and loop sample asynchronously without blocking the main thread. */
  warmAll(): Promise<void> {
    if (!this.ctx || typeof fetch !== 'function') return Promise.resolve();
    const probe = this.probeCueTable();
    return probe.then(async () => {
      if (this.warmed) return;
      this.warmed = true;
      const seen = new Set<string>();
      const jobs: Promise<AudioBuffer | null>[] = [];
      for (const files of Object.values(this.cueFiles)) {
        for (const f of files) {
          if (seen.has(f)) continue;
          seen.add(f);
          jobs.push(this.loadFile(f));
        }
      }
      await Promise.all(jobs);
    });
  }

  private probeCueTable(): Promise<void> {
    if (this.tableProbed || typeof fetch !== 'function') return Promise.resolve();
    this.tableProbed = true;
    return fetch(`${ARCHIVE_URL}__cues.json`)
      .then((r) => (r.ok ? (r.json() as Promise<{ cues?: Record<string, Array<{ file: string }>> }>) : null))
      .then((t) => {
        if (!t?.cues) return;
        for (const key of Object.keys(FISH_ARCHIVE_FILES) as FishCueId[]) {
          const list = t.cues[key];
          if (Array.isArray(list) && list.length > 0) {
            this.cueFiles[key] = list.map((entry) => entry.file);
          }
        }
      })
      .catch(() => {
        /* keep bundled FISH_ARCHIVE_FILES fallback */
      });
  }

  private loadFile(file: string): Promise<AudioBuffer | null> {
    const ready = this.buffers.get(file);
    if (ready !== undefined) return Promise.resolve(ready);
    const existing = this.inflight.get(file);
    if (existing) return existing;
    const ctx = this.ctx;
    if (!ctx || typeof fetch !== 'function') return Promise.resolve(null);

    const p = new Promise<AudioBuffer | null>((resolve) => {
      const start = (): void => {
        this.busyFetch++;
        fetch(archiveUrl(file))
          .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`HTTP ${r.status}`))))
          .then((ab) => ctx.decodeAudioData(ab))
          .then((buf) => {
            this.buffers.set(file, buf);
            resolve(buf);
          })
          .catch(() => {
            this.failed++;
            this.buffers.set(file, null);
            resolve(null);
          })
          .finally(() => {
            this.busyFetch--;
            this.inflight.delete(file);
            if (this.fetchQueue.length > 0 && this.busyFetch < MAX_CONCURRENT_FETCH) {
              this.fetchQueue.shift()!();
            }
          });
      };
      if (this.busyFetch < MAX_CONCURRENT_FETCH) start();
      else this.fetchQueue.push(start);
    });
    this.inflight.set(file, p);
    return p;
  }

  setVolume(v: number): void {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

  /** Anti-repeat pick from all variants registered for a fishing cue. */
  private pickFile(cue: FishCueId): string | null {
    const files = this.cueFiles[cue];
    if (!files || files.length === 0) return null;
    if (files.length === 1) return files[0];
    const prev = this.lastPicked.get(cue);
    const ready = files.filter((f) => this.buffers.get(f) && f !== prev);
    const pool = ready.length > 0 ? ready : files.filter((f) => f !== prev);
    const picked = pool[Math.floor(Math.random() * pool.length)] ?? files[0];
    this.lastPicked.set(cue, picked);
    return picked;
  }

  /** Play a single real-recorded sample buffer with optional start delay, gain, and subtle pitch jitter. */
  private fireCue(cue: FishCueId, gain = 1, rate = 1, jitter = 0.045, delayS = 0): void {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master) return;
    const file = this.pickFile(cue);
    if (!file) return;

    const trigger = (buf: AudioBuffer): void => {
      if (!this.ctx || !this.master) return;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const j = jitter > 0 ? 1 + (Math.random() * 2 - 1) * jitter : 1;
      src.playbackRate.value = Math.max(0.5, Math.min(2.0, rate * j));
      const g = this.ctx.createGain();
      g.gain.value = Math.max(0.001, Math.min(1.5, gain));
      src.connect(g).connect(this.master);
      const t = this.ctx.currentTime + Math.max(0.004, delayS);
      src.start(t);
      this.played.set(cue, (this.played.get(cue) ?? 0) + 1);
    };

    const buf = this.buffers.get(file);
    if (buf) {
      trigger(buf);
      return;
    }
    // Not decoded yet (e.g. instant call right after attach): decode and trigger immediately once ready
    void this.loadFile(file).then((decoded) => {
      if (decoded) trigger(decoded);
    });
  }

  play(name: FishSound, k = 1): void {
    if (!this.ctx || !this.master) return;
    const s = Math.max(0.15, Math.min(1.4, k));
    switch (name) {
      case 'cast':
        this.fireCue('fish_cast', 0.72 * s, 0.96 + 0.08 * s, 0.04);
        break;
      case 'plop':
        this.fireCue('fish_plop', 0.68 * s, 1.0, 0.06);
        break;
      case 'nibble':
        this.fireCue('fish_nibble', 0.48 * s, 1.04, 0.08);
        break;
      case 'bite':
        this.fireCue('fish_bite', 0.92 * s, 1.0, 0.05);
        this.fireCue('fish_splash', 0.32 * s, 1.12, 0.06, 0.04);
        break;
      case 'strike':
        this.fireCue('fish_strike', 0.8 * s, 1.02, 0.05);
        this.fireCue('fish_click', 0.42 * s, 1.08, 0.04, 0.02);
        break;
      case 'tell':
        this.fireCue('fish_tell', 0.72 * s, 1.0, 0.05);
        break;
      case 'snap':
        this.fireCue('fish_snap', 0.95 * s, 1.0, 0.05);
        break;
      case 'splash':
        this.fireCue('fish_splash', 0.68 * s, 0.95 + 0.1 * (1 - Math.min(1, s)), 0.06);
        break;
      case 'jump':
        this.fireCue('fish_jump', 0.88 * s, 1.0, 0.04);
        break;
      case 'thrash':
        this.fireCue('fish_thrash', 0.76 * s, 1.0, 0.07);
        break;
      case 'catch':
        this.fireCue('fish_catch', 0.88 * s, 1.0, 0.04);
        this.fireCue('fish_splash', 0.36 * s, 1.06, 0.05, 0.06);
        break;
      case 'slap':
        this.fireCue('fish_slap', 0.65 * s, 1.0, 0.09);
        break;
      case 'zap':
        this.fireCue('fish_zap', 0.78 * s, 1.0, 0.04);
        break;
      case 'coin':
        this.fireCue('fish_coin', 0.65 * s, 1.02, 0.03);
        break;
      case 'click':
        this.fireCue('fish_click', 0.5 * s, 1.0, 0.06);
        break;
      case 'miss':
        this.fireCue('fish_miss', 0.62 * s, 1.0, 0.05);
        break;
      case 'junk':
        this.fireCue('fish_junk', 0.68 * s, 1.0, 0.06);
        break;
      case 'sky':
        this.fireCue('fish_sky', 0.82 * s, 1.0, 0.015);
        break;
    }
  }

  /** Tiered landing soundscape using authentic studio chimes/glockenspiel & water spray (0 common .. 5 celestial). */
  landed(tier: number, first: boolean): void {
    if (!this.ctx || !this.master) return;
    this.fireCue('fish_splash', 0.52, 1.02, 0.05);
    if (tier >= 3) {
      this.fireCue('fish_landed_rare', 0.76 + Math.min(0.18, (tier - 3) * 0.08), 1.0, 0.015, 0.08);
      if (tier >= 4 || first) {
        this.fireCue('fish_sky', tier >= 5 ? 0.58 : 0.36, 1.0, 0.01, 0.14);
      }
    } else {
      const rate = 0.96 + tier * 0.05 + (first ? 0.03 : 0);
      this.fireCue('fish_landed_common', 0.68 + tier * 0.06, rate, 0.02, 0.07);
    }
  }

  private ensureLoop(track: LoopTrack): boolean {
    if (track.started && track.src) return true;
    const ctx = this.ctx;
    if (!ctx || !track.gain) return false;
    const file = this.cueFiles[track.cue]?.[0];
    if (!file) return false;
    const buf = this.buffers.get(file);
    if (!buf) {
      void this.loadFile(file);
      return false;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.playbackRate.value = track.lastRate;
    src.connect(track.gain);
    src.start(ctx.currentTime + 0.005);
    track.src = src;
    track.started = true;
    this.played.set(track.cue, (this.played.get(track.cue) ?? 0) + 1);
    return true;
  }

  private updateLoop(track: LoopTrack, targetGain: number, targetRate: number): void {
    const ctx = this.ctx;
    if (!ctx || !track.gain) return;
    const t = ctx.currentTime;
    const clampedGain = Math.max(0, Math.min(1, targetGain));
    const clampedRate = Math.max(0.65, Math.min(1.75, targetRate));
    if (clampedGain > 0.004) {
      if (!this.ensureLoop(track)) return;
    } else if (!track.started) {
      return;
    }
    if (Math.abs(clampedGain - track.lastGain) > 0.002) {
      track.lastGain = clampedGain;
      track.gain.gain.setTargetAtTime(clampedGain, t, clampedGain > 0.004 ? 0.035 : 0.06);
    }
    if (track.src && Math.abs(clampedRate - track.lastRate) > 0.005) {
      track.lastRate = clampedRate;
      track.src.playbackRate.setTargetAtTime(clampedRate, t, 0.05);
    }
  }

  /**
   * Every frame: 3-track continuous real-recording mixer:
   *  - `reel`: studio fishing reel winding loop (`reeling`: 0..1)
   *  - `drag`: mechanical metallic ratchet loop as fish pulls line (`drag`: 0..1)
   *  - `tension`: stressed rod creaking loop rising sharply above 0.35 tension
   */
  update(_dt: number, tension: number, reeling: number, drag = 0): void {
    if (!this.ctx || !this.master) return;
    const r = Math.max(0, Math.min(1, reeling));
    const d = Math.max(0, Math.min(1, drag));
    const ten = Math.max(0, tension);

    const reelGain = r > 0.02 ? 0.14 + 0.34 * r : 0;
    const reelRate = 0.84 + 0.62 * r;
    this.updateLoop(this.loops.reel, reelGain, reelRate);

    const dragGain = d > 0.04 ? 0.16 + 0.38 * d : 0;
    const dragRate = 0.82 + 0.72 * d;
    this.updateLoop(this.loops.drag, dragGain, dragRate);

    const excess = Math.max(0, ten - 0.35);
    const tensionGain = excess > 0.01 ? Math.min(0.46, Math.pow(excess / 0.65, 1.35) * 0.44) : 0;
    const tensionRate = 0.92 + Math.min(0.38, ten * 0.28);
    this.updateLoop(this.loops.tension, tensionGain, tensionRate);
  }

  dispose(): void {
    for (const track of Object.values(this.loops)) {
      if (track.src) {
        try {
          track.src.stop();
          track.src.disconnect();
        } catch {
          /* ignore */
        }
        track.src = null;
      }
      if (track.gain) {
        try {
          track.gain.disconnect();
        } catch {
          /* ignore */
        }
        track.gain = null;
      }
      track.started = false;
      track.lastGain = 0;
    }
    if (this.master) {
      try {
        this.master.disconnect();
      } catch {
        /* ignore */
      }
      this.master = null;
    }
    this.ctx = null;
  }
}
