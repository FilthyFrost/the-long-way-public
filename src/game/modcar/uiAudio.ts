/**
 * 100% Real Studio-Recorded UI Audio Service (ZERO synthesized oscillators):
 *  - Routes every UI sound through `AudioEngine.uiBus` (bypasses pauseGate so Title/Pause/Settings
 *    stay crisp while world voices remain muted, and obeys Settings -> SFX + Master + Mute live).
 *  - Pre-decodes all 14 `ui_*` cues (32 real recordings, ~103 KB total) during the loading screen.
 *  - Unlocks Web Audio on the very first `pointerdown` / `keydown` capture event so the player's
 *    first click on the Title Menu fires with zero latency, while pre-gesture hovers stay silent
 *    and trigger zero browser autoplay warnings.
 */
import type { AudioEngine } from '../audio';
import { openArchive, soundArchive, type SoundArchive } from './soundArchive';

export const UI_CUES = [
  'ui_hover',
  'ui_hover_recipe',
  'ui_click',
  'ui_confirm',
  'ui_back',
  'ui_tab',
  'ui_toggle_on',
  'ui_toggle_off',
  'ui_slider',
  'ui_error',
  'ui_open',
  'ui_close',
  'ui_blueprint',
  'ui_chime',
] as const;

export type UiCue = (typeof UI_CUES)[number];

interface CueProfile {
  /** Linear playback gain into uiBus (balanced against mastered studio MP3s) */
  readonly gain: number;
  /** Minimum interval (ms) between consecutive plays of this cue */
  readonly throttleMs: number;
  /** Subtle playbackRate jitter (+/- fraction) for organic mechanical variety */
  readonly pitchVar: number;
  /** How long (ms) to keep AudioContext awake while paused/in menu */
  readonly holdMs: number;
  /** True for passive hover cues that must never trigger AudioContext unlock before first user gesture */
  readonly passive?: boolean;
}

const PROFILES: Readonly<Record<UiCue, CueProfile>> = {
  ui_hover: { gain: 0.32, throttleMs: 42, pitchVar: 0.03, holdMs: 900, passive: true },
  ui_hover_recipe: { gain: 0.36, throttleMs: 38, pitchVar: 0.025, holdMs: 900, passive: true },
  ui_click: { gain: 0.56, throttleMs: 22, pitchVar: 0.025, holdMs: 1200 },
  ui_confirm: { gain: 0.66, throttleMs: 40, pitchVar: 0.015, holdMs: 1400 },
  ui_back: { gain: 0.52, throttleMs: 40, pitchVar: 0.02, holdMs: 1200 },
  ui_tab: { gain: 0.56, throttleMs: 40, pitchVar: 0.02, holdMs: 1200 },
  ui_toggle_on: { gain: 0.62, throttleMs: 30, pitchVar: 0.02, holdMs: 1200 },
  ui_toggle_off: { gain: 0.58, throttleMs: 30, pitchVar: 0.02, holdMs: 1200 },
  ui_slider: { gain: 0.34, throttleMs: 48, pitchVar: 0.03, holdMs: 1000 },
  ui_error: { gain: 0.62, throttleMs: 110, pitchVar: 0.02, holdMs: 1400 },
  ui_open: { gain: 0.56, throttleMs: 60, pitchVar: 0.015, holdMs: 1400 },
  ui_close: { gain: 0.52, throttleMs: 60, pitchVar: 0.015, holdMs: 1200 },
  ui_blueprint: { gain: 0.72, throttleMs: 160, pitchVar: 0.0, holdMs: 1600 },
  ui_chime: { gain: 0.76, throttleMs: 120, pitchVar: 0.0, holdMs: 2200 },
};

export interface UiAudioDebug {
  readonly attached: boolean;
  readonly unlocked: boolean;
  readonly warmed: boolean;
  readonly cuesTotal: number;
  readonly cuesReady: number;
  readonly readyList: readonly UiCue[];
  readonly totalPlayed: number;
  readonly byCue: Readonly<Record<string, number>>;
  readonly lastCue: UiCue | null;
  readonly lastAt: number;
  readonly failures: number;
  readonly synthOscillators: 0;
}

export class UiAudio {
  private audio: AudioEngine | null = null;
  private archive: SoundArchive | null = null;
  private archiveEnabled = true;
  private unlocked = false;
  private warmed = false;
  private gestureBound = false;
  private readonly lastPlayAt = new Map<UiCue, number>();
  private readonly counts = new Map<UiCue, number>();
  private totalPlayed = 0;
  private lastCue: UiCue | null = null;
  private lastAt = 0;
  private failures = 0;
  private warmPromise: Promise<number> | null = null;

  /** Attach the game's AudioEngine once (safe to call again on hot re-init). */
  attach(audio: AudioEngine, archiveEnabled = true): void {
    this.audio = audio;
    this.archiveEnabled = archiveEnabled;
    audio.setUiChimeHandler(() => this.play('ui_chime', 1, true));
    this.bindFirstGesture();
    const existing = soundArchive();
    if (existing) this.archive = existing;
  }

  private bindFirstGesture(): void {
    if (this.gestureBound || typeof window === 'undefined') return;
    this.gestureBound = true;
    const onGesture = (): void => {
      this.unlock();
    };
    window.addEventListener('pointerdown', onGesture, { capture: true, passive: true });
    window.addEventListener('keydown', onGesture, { capture: true, passive: true });
  }

  /** Synchronously unlock Web Audio on the first real user gesture so the first click fires immediately. */
  unlock(): void {
    this.unlocked = true;
    if (!this.audio) return;
    this.audio.wakeForUi(1600);
    const ctx = this.audio.context;
    if (ctx && !this.archive) {
      this.archive = openArchive(ctx, this.archiveEnabled);
      void this.warmAll(this.archive);
    }
  }

  /** Eagerly fetch & decode all 14 UI studio cues (~103 KB total) during the loading screen. */
  warmAll(archive?: SoundArchive | null): Promise<number> {
    const a = archive ?? this.archive ?? soundArchive();
    if (!a) return Promise.resolve(0);
    this.archive = a;
    if (this.warmPromise) return this.warmPromise;
    this.warmPromise = a
      .probe()
      .then(async (ok) => {
        if (!ok) return 0;
        const loads: Promise<unknown>[] = [];
        for (const cue of UI_CUES) {
          for (const f of a.files(cue)) {
            loads.push(a.load(f.file, false, true));
          }
        }
        await Promise.all(loads);
        this.warmed = true;
        return this.readyCueCount();
      })
      .catch(() => 0);
    return this.warmPromise;
  }

  /** Count how many of the 14 UI cue groups have at least one decoded studio buffer ready. */
  readyCueCount(): number {
    const a = this.archive ?? soundArchive();
    if (!a) return 0;
    let n = 0;
    for (const cue of UI_CUES) {
      const files = a.files(cue);
      if (files.some((f) => !!a.ready(f.file))) n++;
    }
    return n;
  }

  /**
   * Play a real studio-recorded UI sound through `uiBus`.
   * Returns true if a decoded studio AudioBuffer was actually scheduled.
   */
  play(cue: UiCue, gainScale = 1, force = false): boolean {
    const audio = this.audio;
    if (!audio || !audio.enabled) return false;
    const prof = PROFILES[cue];
    if (!prof) return false;

    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (!force) {
      const prev = this.lastPlayAt.get(cue) ?? -1e9;
      if (now - prev < prof.throttleMs) return false;
    }

    // Passive hover cues must stay completely silent before first user gesture (zero autoplay warnings)
    if (prof.passive && !this.unlocked && !audio.running) return false;
    if (!prof.passive) this.unlocked = true;

    if (!audio.wakeForUi(prof.holdMs)) return false;
    const ctx = audio.context;
    const bus = audio.uiBus ?? audio.sfxBus ?? audio.output;
    if (!ctx || !bus) return false;

    let a = this.archive ?? soundArchive();
    if (!a) {
      a = openArchive(ctx, this.archiveEnabled);
      this.archive = a;
      void this.warmAll(a);
    }
    if (!a.live) return false;

    const rec = a.pick(cue, Math.random());
    if (!rec) {
      this.failures++;
      return false;
    }

    try {
      const src = ctx.createBufferSource();
      src.buffer = rec.buf;
      if (prof.pitchVar > 0) {
        src.playbackRate.value = 1 + (Math.random() * 2 - 1) * prof.pitchVar;
      }
      const g = ctx.createGain();
      g.gain.value = Math.max(0, Math.min(1.5, prof.gain * gainScale));
      src.connect(g).connect(bus);
      src.onended = () => {
        try {
          src.disconnect();
          g.disconnect();
        } catch {
          /* already disconnected */
        }
      };
      src.start(ctx.currentTime + 0.002);
      this.lastPlayAt.set(cue, now);
      this.totalPlayed++;
      this.counts.set(cue, (this.counts.get(cue) ?? 0) + 1);
      this.lastCue = cue;
      this.lastAt = now;
      return true;
    } catch {
      this.failures++;
      return false;
    }
  }

  /** Telemetry snapshot for automated real-browser audio verification. */
  debug(): UiAudioDebug {
    const a = this.archive ?? soundArchive();
    const readyList: UiCue[] = [];
    if (a) {
      for (const cue of UI_CUES) {
        if (a.files(cue).some((f) => !!a.ready(f.file))) readyList.push(cue);
      }
    }
    return {
      attached: !!this.audio,
      unlocked: this.unlocked,
      warmed: this.warmed,
      cuesTotal: UI_CUES.length,
      cuesReady: readyList.length,
      readyList,
      totalPlayed: this.totalPlayed,
      byCue: Object.fromEntries(this.counts),
      lastCue: this.lastCue,
      lastAt: this.lastAt,
      failures: this.failures,
      synthOscillators: 0,
    };
  }
}

export const uiAudio = new UiAudio();

export function playUiSfx(cue: UiCue, gainScale = 1): boolean {
  return uiAudio.play(cue, gainScale);
}
