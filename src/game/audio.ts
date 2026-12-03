/**
 * Procedural sound with the Web Audio API and a real 5-bus mixer architecture:
 *   vehicleBus   <- EngineVoice, generator, tires, horn, crash, handbrake, gear, synth engine/skid/flat/horn
 *   sfxBus       <- Footsteps, pickups, tools, cooking, fishing, UI test chime
 *   ambienceBus  <- Biome ambience beds, rain, roof rain, hail, thunder, wind
 *   musicBus     <- Car cassette deck, garage radio, vinyl turntable
 *   master       <- (0.55 × master × !muted × !blurMuted) -> Compressor -> Analyser -> Destination
 */
import { AudioMix, computeMix, type AudioInputs } from '../core/audio/mix';
import { preparedEnginePcm } from './modcar/enginePcmCache';

export interface AudioMixSettings {
  master: number;
  vehicle: number;
  sfx: number;
  ambience: number;
  music: number;
  muted: boolean;
}

const clamp01 = (v: number): number => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private readonly mix = new AudioMix();
  private nodes: {
    master: GainNode;
    pauseGate: GainNode;
    uiBus: GainNode;
    vehicleBus: GainNode;
    sfxBus: GainNode;
    ambienceBus: GainNode;
    musicBus: GainNode;
    outside: BiquadFilterNode;
    vehicleOutside: BiquadFilterNode;
    saw: OscillatorNode;
    saw2: OscillatorNode;
    sub: OscillatorNode;
    engFilter: BiquadFilterNode;
    engGain: GainNode;
    subGain: GainNode;
    windFilter: BiquadFilterNode;
    windGain: GainNode;
    roadFilter: BiquadFilterNode;
    roadGain: GainNode;
    skidGain: GainNode;
    rainGain: GainNode;
    roofGain: GainNode;
    hailGain: GainNode;
    thunderGain: GainNode;
    analyser: AnalyserNode;
    starterGain: GainNode;
    starterLfo: OscillatorNode;
    starterWhine: OscillatorNode;
    thumpGain: GainNode;
    rattleGain: GainNode;
    flatGain: GainNode;
    flatLfo: OscillatorNode;
    hornGain: GainNode;
    horn1: OscillatorNode;
    horn2: OscillatorNode;
    noise: AudioBuffer;
  } | null = null;
  private thunderAt = -1;
  enabled = true;
  /** live 5-bus mixer settings */
  private mixState: AudioMixSettings = { master: 0.8, vehicle: 1, sfx: 1, ambience: 1, music: 0.85, muted: false };
  /** muted automatically because window lost focus / tab hidden */
  private blurMuted = false;
  /** the menu holds every world voice where it is */
  private held = false;
  private uiWakeActive = false;
  private uiWakeTimer: ReturnType<typeof setTimeout> | null = null;
  private uiChimeHandler: (() => boolean) | null = null;
  private preparedGraph: { nodes: NonNullable<AudioEngine['nodes']>; sources: AudioScheduledSourceNode[] } | null = null;
  private preparingSources: AudioScheduledSourceNode[] | null = null;

  private syncBusGains(n: NonNullable<AudioEngine['nodes']> | null = this.nodes): void {
    if (!n) return;
    const s = this.mixState;
    n.master.gain.value = s.muted || this.blurMuted ? 0 : 0.55 * s.master;
    n.uiBus.gain.value = s.sfx;
    n.vehicleBus.gain.value = s.vehicle;
    n.sfxBus.gain.value = s.sfx;
    n.ambienceBus.gain.value = s.ambience;
    n.musicBus.gain.value = s.music;
    n.pauseGate.gain.value = this.held ? 0 : 1;
  }

  /** the whole mix at so much of its level (legacy master volume setter) */
  setVolume(v: number): void {
    this.mixState.master = clamp01(v);
    this.syncBusGains();
  }

  /** Update all 5 audio bus gains + mute state live. */
  setMix(m: Partial<AudioMixSettings>): void {
    if (m.master !== undefined) this.mixState.master = clamp01(m.master);
    if (m.vehicle !== undefined) this.mixState.vehicle = clamp01(m.vehicle);
    if (m.sfx !== undefined) this.mixState.sfx = clamp01(m.sfx);
    if (m.ambience !== undefined) this.mixState.ambience = clamp01(m.ambience);
    if (m.music !== undefined) this.mixState.music = clamp01(m.music);
    if (m.muted !== undefined) this.mixState.muted = !!m.muted;
    this.syncBusGains();
  }

  getMix(): Readonly<AudioMixSettings> {
    return { ...this.mixState };
  }

  /** Mute or unmute master output on window blur / tab hidden. */
  setBlurMute(on: boolean): void {
    if (this.blurMuted === on) return;
    this.blurMuted = on;
    this.syncBusGains();
  }

  /** every world voice held where it is (the menu open), or let go on */
  hold(on: boolean): void {
    this.held = on;
    this.syncBusGains();
    if (!this.ctx) return;
    if (on) {
      if (!this.uiWakeActive) void this.ctx.suspend();
    } else {
      if (this.uiWakeTimer !== null) {
        clearTimeout(this.uiWakeTimer);
        this.uiWakeTimer = null;
      }
      this.uiWakeActive = false;
      void this.ctx.resume();
    }
  }

  /** Register real studio-recorded chime callback (replaces legacy oscillator). */
  setUiChimeHandler(fn: (() => boolean) | null): void {
    this.uiChimeHandler = fn;
  }

  /**
   * Wake the AudioContext temporarily for crisp UI SFX on Title/Pause menus while world buses
   * remain completely silenced behind `pauseGate` (gain = 0). Automatically suspends again after `holdMs`.
   */
  wakeForUi(holdMs = 1500): boolean {
    if (!this.start()) return false;
    const ctx = this.ctx;
    if (!ctx || !this.nodes) return false;
    this.syncBusGains();
    if (this.uiWakeTimer !== null) {
      clearTimeout(this.uiWakeTimer);
      this.uiWakeTimer = null;
    }
    this.uiWakeActive = true;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    if (this.held) {
      this.uiWakeTimer = setTimeout(() => {
        this.uiWakeTimer = null;
        this.uiWakeActive = false;
        if (this.held && this.ctx && this.ctx.state === 'running') {
          void this.ctx.suspend().catch(() => {});
        }
      }, Math.max(250, holdMs));
    }
    return true;
  }

  /** Play the real studio UI test chime (zero synth oscillators; works while paused in Settings). */
  playTestChime(): boolean {
    if (!this.wakeForUi(1800)) return false;
    return this.uiChimeHandler ? this.uiChimeHandler() : true;
  }

  /** Call from a user gesture. Safe to call repeatedly. */
  start(): boolean {
    if (this.ctx && this.nodes) {
      this.syncBusGains();
      if (!this.held) void this.ctx.resume();
      return true;
    }
    if (this.ctx && this.preparedGraph) {
      const graph = this.preparedGraph;
      this.preparedGraph = null;
      if (!this.held && this.ctx.state === 'suspended') void this.ctx.resume();
      this.syncBusGains(graph.nodes);
      for (const source of graph.sources) source.start();
      this.nodes = graph.nodes;
      return true;
    }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return false;
    const ctx = this.ctx ?? new AC();
    this.ctx = ctx;
    if (!this.preparingSources && !this.held && ctx.state === 'suspended') void ctx.resume();
    // two seconds of white noise, looped, feeds every noise voice
    const prepared = preparedEnginePcm(ctx);
    const buf = prepared?.mixNoise ?? ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    if (!prepared) {
      const data = buf.getChannelData(0);
      let s = 22222;
      for (let i = 0; i < data.length; i++) {
        s = (Math.imul(s, 1664525) + 1013904223) | 0;
        data[i] = (s >>> 8) / 8388608 - 1;
      }
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    noise.loop = true;

    const master = ctx.createGain();
    const pauseGate = ctx.createGain();
    const uiBus = ctx.createGain();
    const vehicleBus = ctx.createGain();
    const sfxBus = ctx.createGain();
    const ambienceBus = ctx.createGain();
    const musicBus = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;

    uiBus.connect(master);
    vehicleBus.connect(pauseGate);
    sfxBus.connect(pauseGate);
    ambienceBus.connect(pauseGate);
    musicBus.connect(pauseGate);
    pauseGate.connect(master);
    master.connect(comp).connect(analyser).connect(ctx.destination);

    // synchronized low-pass filters for closed-cabin muffling (separate per bus so sliders stay 100% independent)
    const outside = ctx.createBiquadFilter();
    outside.type = 'lowpass';
    outside.frequency.value = 18000;
    outside.connect(ambienceBus);

    const vehicleOutside = ctx.createBiquadFilter();
    vehicleOutside.type = 'lowpass';
    vehicleOutside.frequency.value = 18000;
    vehicleOutside.connect(vehicleBus);

    const filt = (type: BiquadFilterType, f: number, q = 0.7): BiquadFilterNode => {
      const n = ctx.createBiquadFilter();
      n.type = type;
      n.frequency.value = f;
      n.Q.value = q;
      return n;
    };
    const gain = (g = 0): GainNode => {
      const n = ctx.createGain();
      n.gain.value = g;
      return n;
    };

    // engine -> vehicleBus
    const saw = ctx.createOscillator();
    saw.type = 'sawtooth';
    const saw2 = ctx.createOscillator();
    saw2.type = 'sawtooth';
    saw2.detune.value = 9;
    const sub = ctx.createOscillator();
    sub.type = 'triangle';
    const engFilter = filt('lowpass', 400, 1.2);
    const engGain = gain();
    const subGain = gain();
    saw.connect(engFilter);
    saw2.connect(engFilter);
    engFilter.connect(engGain).connect(vehicleBus);
    sub.connect(subGain).connect(vehicleBus);

    // wind / rain / roof / hail / thunder -> ambienceBus (outside LP for external wind/rain)
    const windFilter = filt('bandpass', 600, 0.5);
    const windGain = gain();
    noise.connect(windFilter).connect(windGain).connect(outside);
    const roadFilter = filt('lowpass', 500, 0.8);
    const roadGain = gain();
    noise.connect(roadFilter).connect(roadGain).connect(vehicleBus);
    const skidGain = gain();
    noise.connect(filt('bandpass', 950, 4)).connect(skidGain).connect(vehicleOutside);
    const rainGain = gain();
    noise.connect(filt('highpass', 1800, 0.6)).connect(rainGain).connect(outside);
    const roofGain = gain();
    noise.connect(filt('bandpass', 520, 1.1)).connect(roofGain).connect(ambienceBus);
    const hailGain = gain();
    noise.connect(filt('bandpass', 2600, 2.2)).connect(hailGain).connect(ambienceBus);
    const thunderGain = gain();
    noise.connect(filt('lowpass', 110, 0.9)).connect(thunderGain).connect(ambienceBus);

    // starter motor -> vehicleBus
    const starterWhine = ctx.createOscillator();
    starterWhine.type = 'square';
    starterWhine.frequency.value = 160;
    const starterGain = gain();
    const starterPulse = gain(0.5);
    const starterLfo = ctx.createOscillator();
    starterLfo.frequency.value = 9;
    const lfoDepth = gain(0.5);
    starterLfo.connect(lfoDepth).connect(starterPulse.gain);
    starterWhine.connect(filt('lowpass', 700, 1.5)).connect(starterPulse).connect(starterGain).connect(vehicleBus);
    noise.connect(filt('bandpass', 380, 1.2)).connect(starterPulse);

    // suspension & flat tire -> vehicleBus / vehicleOutside
    const thumpGain = gain();
    noise.connect(filt('lowpass', 95, 1.4)).connect(thumpGain).connect(vehicleBus);
    const rattleGain = gain();
    noise.connect(filt('bandpass', 1700, 3)).connect(rattleGain).connect(vehicleBus);
    const flatGain = gain();
    const flatMod = gain(0.5);
    const flatLfo = ctx.createOscillator();
    flatLfo.type = 'square';
    flatLfo.frequency.value = 1;
    flatLfo.connect(gain(0.5)).connect(flatMod.gain);
    noise.connect(filt('lowpass', 260, 1)).connect(flatMod).connect(flatGain).connect(vehicleOutside);

    // horn -> vehicleOutside
    const horn1 = ctx.createOscillator();
    horn1.type = 'square';
    const horn2 = ctx.createOscillator();
    horn2.type = 'square';
    const hornGain = gain();
    const hornF = filt('lowpass', 1600, 0.8);
    horn1.connect(hornF);
    horn2.connect(hornF);
    hornF.connect(hornGain).connect(vehicleOutside);

    const sources = [saw, saw2, sub, noise, starterWhine, starterLfo, flatLfo, horn1, horn2];
    if (this.preparingSources) this.preparingSources.push(...sources);
    else for (const source of sources) source.start();
    const built = {
      master,
      pauseGate,
      uiBus,
      vehicleBus,
      sfxBus,
      ambienceBus,
      musicBus,
      outside,
      vehicleOutside,
      saw,
      saw2,
      sub,
      engFilter,
      engGain,
      subGain,
      windFilter,
      windGain,
      roadFilter,
      roadGain,
      skidGain,
      rainGain,
      roofGain,
      hailGain,
      thunderGain,
      analyser,
      starterGain,
      starterLfo,
      starterWhine,
      thumpGain,
      rattleGain,
      flatGain,
      flatLfo,
      hornGain,
      horn1,
      horn2,
      noise: buf,
    };
    this.syncBusGains(built);
    this.nodes = built;
    return true;
  }

  /** Loading-only graph construction. No source starts, no resume and no output
   * becomes visible to gameplay until the original user gesture calls start(). */
  prepareGraph(): boolean {
    if (this.nodes || this.preparedGraph) return true;
    if (!this.prepareContext()) return false;
    const sources: AudioScheduledSourceNode[] = [];
    this.preparingSources = sources;
    try {
      if (!this.start() || !this.nodes) return false;
      this.preparedGraph = { nodes: this.nodes, sources };
      this.nodes = null;
      return true;
    } catch {
      this.nodes = null;
      this.preparedGraph = null;
      return false;
    } finally {
      this.preparingSources = null;
    }
  }

  /** Reserve the actual device sample rate without creating or playing any voices. */
  prepareContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    try {
      this.ctx = new AC();
      void this.ctx.suspend().catch(() => {});
      return this.ctx;
    } catch {
      return null;
    }
  }

  get running(): boolean {
    return !!this.ctx && this.ctx.state === 'running';
  }

  get context(): AudioContext | null {
    return this.ctx;
  }

  /** Master output GainNode (gain = 0.55 * master * !muted; world buses route through pauseGate -> master). */
  get output(): AudioNode | null {
    return this.nodes ? this.nodes.master : null;
  }

  get masterBus(): GainNode | null {
    return this.nodes ? this.nodes.master : null;
  }

  /** Dedicated UI SFX bus routed directly into master (bypasses pauseGate, tracks sfxBus volume). */
  get uiBus(): GainNode | null {
    return this.nodes ? this.nodes.uiBus : null;
  }

  get vehicleBus(): GainNode | null {
    return this.nodes ? this.nodes.vehicleBus : null;
  }

  get sfxBus(): GainNode | null {
    return this.nodes ? this.nodes.sfxBus : null;
  }

  get ambienceBus(): GainNode | null {
    return this.nodes ? this.nodes.ambienceBus : null;
  }

  get musicBus(): GainNode | null {
    return this.nodes ? this.nodes.musicBus : null;
  }

  /** where ambient sounds from outside join it: through the outside low-pass into ambienceBus */
  get outsideBus(): AudioNode | null {
    return this.nodes ? this.nodes.outside : null;
  }

  /** where vehicle sounds from outside join it: through the outside low-pass into vehicleBus */
  get vehicleOutsideBus(): AudioNode | null {
    return this.nodes ? this.nodes.vehicleOutside : null;
  }

  readonly replaced = { rain: false, thunder: false };

  get clock(): number {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  readonly weatherGain = { rain: 1, roof: 1, hail: 1, wind: 1, thunder: 1 };

  update(inp: AudioInputs, flash: number): void {
    const ctx = this.ctx;
    const n = this.nodes;
    if (!ctx || !n) return;
    const m = computeMix(inp, this.mix);
    const wg = this.weatherGain;
    const t = ctx.currentTime;
    const set = (p: AudioParam, v: number, tc = 0.06): void => {
      p.setTargetAtTime(v, t, tc);
    };
    const on = this.enabled ? 1 : 0;
    set(n.saw.frequency, m.engineHz);
    set(n.saw2.frequency, m.engineHz);
    set(n.sub.frequency, m.engineHz / 2);
    set(n.engFilter.frequency, m.engineCutoff);
    set(n.engGain.gain, m.engineGain * on);
    set(n.subGain.gain, m.subGain * on);
    set(n.windFilter.frequency, m.windCutoff, 0.2);
    set(n.windGain.gain, m.windGain * on * wg.wind, 0.2);
    set(n.roadFilter.frequency, m.roadCutoff, 0.15);
    set(n.roadGain.gain, m.roadGain * on, 0.1);
    set(n.skidGain.gain, m.skidGain * on, 0.04);
    set(n.rainGain.gain, m.rainGain * on * wg.rain * (this.replaced.rain ? 0 : 1), 0.4);
    set(n.roofGain.gain, m.roofGain * on * wg.roof, 0.4);
    set(n.hailGain.gain, m.hailGain * on * wg.hail, 0.2);
    set(n.outside.frequency, m.outsideCutoff, 0.3);
    set(n.vehicleOutside.frequency, m.outsideCutoff, 0.3);
    set(n.starterGain.gain, m.starterGain * on, 0.03);
    set(n.starterLfo.frequency, m.starterHz, 0.05);
    set(n.starterWhine.frequency, 120 + 6 * m.starterHz, 0.05);
    set(n.thumpGain.gain, m.thumpGain * on, 0.015);
    set(n.rattleGain.gain, m.rattleGain * on, 0.1);
    set(n.flatGain.gain, m.flatGain * on, 0.1);
    set(n.flatLfo.frequency, Math.max(0.5, m.flatHz), 0.1);
    set(n.hornGain.gain, m.hornGain * on, 0.015);
    set(n.horn1.frequency, m.hornHz, 0.01);
    set(n.horn2.frequency, m.hornHz * 1.26, 0.01);
    if (flash > 0.9 && this.thunderAt < t && !this.replaced.thunder) {
      const delay = 0.6 + 2.6 * Math.abs(Math.sin(t * 12.9898));
      this.thunderAt = t + delay + 4;
      n.thunderGain.gain.cancelScheduledValues(t);
      n.thunderGain.gain.setValueAtTime(0.0001, t + delay);
      n.thunderGain.gain.exponentialRampToValueAtTime(0.9 * on * wg.thunder + 0.0001, t + delay + 0.08);
      n.thunderGain.gain.exponentialRampToValueAtTime(0.0001, t + delay + 3.5);
    }
  }

  /** Short mechanical sounds routed to vehicleBus. */
  oneShot(kind: 'lever' | 'grind' | 'ratchet' | 'key' | 'shift'): void {
    const ctx = this.ctx;
    const n = this.nodes;
    if (!ctx || !n || !this.enabled) return;
    const t = ctx.currentTime;
    const spec = { lever: [900, 2, 0.05, 0.25], grind: [2400, 6, 0.35, 0.3], ratchet: [3200, 4, 0.025, 0.2], key: [1800, 3, 0.04, 0.2], shift: [500, 1.5, 0.08, 0.18] }[kind];
    const reps = kind === 'ratchet' ? 4 : 1;
    for (let r = 0; r < reps; r++) {
      const src = ctx.createBufferSource();
      src.buffer = n.noise;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = spec[0];
      f.Q.value = spec[1];
      const g = ctx.createGain();
      const t0 = t + r * 0.045;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(spec[3], t0 + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + spec[2]);
      src.connect(f).connect(g).connect(n.vehicleBus);
      src.start(t0, (r * 0.37) % 1.5);
      src.stop(t0 + spec[2] + 0.02);
    }
  }

  /** Mixer telemetry and live bus GainNode values (for diagnostics & Playwright verification). */
  debug(): Record<string, unknown> {
    const n = this.nodes;
    return {
      state: this.ctx?.state ?? 'none',
      time: this.ctx?.currentTime ?? 0,
      enabled: this.enabled,
      blurMuted: this.blurMuted,
      mix: { ...this.mix },
      mixSettings: { ...this.mixState },
      buses: n
        ? {
            master: n.master.gain.value,
            ui: n.uiBus.gain.value,
            vehicle: n.vehicleBus.gain.value,
            sfx: n.sfxBus.gain.value,
            ambience: n.ambienceBus.gain.value,
            music: n.musicBus.gain.value,
          }
        : null,
      gains: n
        ? {
            master: n.master.gain.value,
            engine: n.engGain.gain.value,
            wind: n.windGain.gain.value,
            road: n.roadGain.gain.value,
            outsideHz: n.outside.frequency.value,
            engineHz: n.engFilter.frequency.value,
          }
        : null,
    };
  }

  /** RMS of the output right now (for the test harness) */
  rms(): number {
    const n = this.nodes;
    if (!n) return 0;
    const buf = new Float32Array(n.analyser.fftSize);
    n.analyser.getFloatTimeDomainData(buf);
    let s = 0;
    for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
    return Math.sqrt(s / buf.length);
  }
}
