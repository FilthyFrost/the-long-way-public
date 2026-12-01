/**
 * The old radio (the car's radio part, the garage's set, a clock radio, a TV, a record player): five stations.
 * With the sound archive (docs/V3/nodes/M4-audio.md) they are its songs (core/audio/cueSpec.ts STATIONS), on air
 * round the clock — every set tuned to a station hears the same song at the same place in it — streamed from the
 * dev server and heard through a set's band, a hiss as the dial finds the station. Without it, five made-up
 * songs synthesized once each — a picked guitar, a bass, brushes, a whistled or harmonica tune — heard the way an
 * old AM set hears them: a narrow band, a little crackle. Loops of 8 bars.
 */
import { onAir, type CueFile, type StationTable } from '../../core/audio/cueTable';
import { archiveUrl, soundArchive } from './soundArchive';
import { Rng } from './synth';
import { SONGS, renderSong, type Song } from './songSynth';
import { renderSongAsync } from './songRenderClient';

export { SONGS, renderSong, type Song };

const wrap = (i: number): number => ((Math.round(i) % SONGS.length) + SONGS.length) % SONGS.length;

/** the archive's station a dial's place is (null: no archive, or none with songs there) */
function archiveStation(i: number): StationTable | null {
  const a = soundArchive();
  const st = a?.live ? a.table?.stations[wrap(i)] : undefined;
  return st && st.songs.length ? st : null;
}

/** the clock all the sets share (s): the stations are on air in real time */
export function airClock(): number {
  return Date.now() / 1000;
}

/** a song's title from its file's name: "ES_Sick Man's Blues - Peter Crosby", "country-rock-349183" → "Country Rock" */
export function songTitle(raw: string): string {
  let s = raw.replace(/^ES_/, '').replace(/^\d+_/, '').replace(/-\d{5,}$/, '');
  if (!/\s/.test(s)) s = s.replace(/[-_]+/g, ' ');
  if (s === s.toLowerCase()) s = s.replace(/\b[a-z]/g, (c) => c.toUpperCase());
  return s.trim();
}

/** what the dial says for a station: the archive's station's name, else the synthesized song's */
export function stationName(i: number): string {
  return archiveStation(i)?.name ?? SONGS[wrap(i)].name;
}

/** what is on a station now: the archive's song on air, else the synthesized song's name */
export function nowOn(i: number): string {
  const st = archiveStation(i);
  if (!st) return SONGS[wrap(i)].name;
  const at = onAir(st.songs, airClock());
  return at.song >= 0 ? songTitle(st.songs[at.song].title) : st.name;
}

/** a station as a set shows it: 「乡村之声 · American Heartland」, or the synthesized song 「晚风吹过加油站」 */
export function stationLabel(i: number): string {
  const st = archiveStation(i);
  return st ? `${st.name} · ${nowOn(i)}` : SONGS[wrap(i)].name;
}

/** each of the archive's songs is brought to this loudness (RMS) before a set's level: about the synthesized songs' */
const SONG_RMS = 0.2;

export interface RadioState {
  on: boolean;
  /** which station (SONGS) */
  song: number;
  /** how loud it reaches the listener, 0…1 (inside the car, standing beside the garage set, farther off) */
  level: number;
}

/** one radio set: a station's song and the hiss between stations */
export class Radio {
  private readonly out: GainNode;
  private readonly music: GainNode;
  private readonly hiss: GainNode;
  private src: AudioBufferSourceNode | null = null;
  private songNow = -1;
  private loadingSong = -1;
  private wasOn = false;
  private disposed = false;
  private static readonly cache = new Map<string, AudioBuffer>();
  private static readonly pending = new Map<string, Promise<AudioBuffer>>();
  /** the archive's songs: streamed through one element, its level, a set's band */
  private el: HTMLAudioElement | null = null;
  private songGain: GainNode | null = null;
  /** the song the element plays (its file), the station it is of */
  private songFile = '';
  private stationNow = -1;

  constructor(
    private readonly ctx: BaseAudioContext,
    output: AudioNode,
  ) {
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.out.connect(output);
    this.music = ctx.createGain();
    this.music.connect(this.out);
    this.hiss = ctx.createGain();
    this.hiss.gain.value = 0;
    // static: noise in the band the set hears
    const n = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 2), ctx.sampleRate);
    const d = n.getChannelData(0);
    const rng = new Rng(7);
    for (let i = 0; i < d.length; i++) d[i] = rng.range(-1, 1) * (rng.next() < 0.002 ? 3 : 1);
    const ns = ctx.createBufferSource();
    ns.buffer = n;
    ns.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1900;
    bp.Q.value = 0.6;
    ns.connect(bp).connect(this.hiss).connect(this.out);
    ns.start();
  }

  private bufferAsync(i: number): Promise<AudioBuffer> {
    const key = `${i}@${this.ctx.sampleRate}`;
    const b = Radio.cache.get(key);
    if (b) return Promise.resolve(b);
    let p = Radio.pending.get(key);
    if (!p) {
      p = renderSongAsync(SONGS[i], this.ctx.sampleRate).then((x) => {
        const buf = this.ctx.createBuffer(1, x.length, this.ctx.sampleRate);
        buf.getChannelData(0).set(x);
        Radio.cache.set(key, buf);
        Radio.pending.delete(key);
        return buf;
      });
      Radio.pending.set(key, p);
    }
    return p;
  }

  /** the element the archive's songs are streamed through, and its way into the set (a car radio's band) */
  private songPath(): HTMLAudioElement | null {
    if (this.el) return this.el;
    const ctx = this.ctx as AudioContext;
    if (typeof Audio === 'undefined' || typeof ctx.createMediaElementSource !== 'function') return null;
    const el = new Audio();
    el.preload = 'auto';
    const src = ctx.createMediaElementSource(el);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 110;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 7500;
    const mid = ctx.createBiquadFilter();
    mid.type = 'peaking';
    mid.frequency.value = 1400;
    mid.gain.value = 2;
    this.songGain = ctx.createGain();
    this.songGain.gain.value = 1;
    src.connect(hp).connect(lp).connect(mid).connect(this.songGain).connect(this.music);
    this.el = el;
    return el;
  }

  /** a song of the archive's, from a place in it (the element seeks there once it knows the file) */
  private playSong(s: CueFile & { title: string }, offset: number): void {
    const el = this.songPath();
    if (!el) return;
    this.songFile = s.file;
    const asked = performance.now();
    el.src = archiveUrl(s.file);
    el.addEventListener(
      'loadedmetadata',
      () => {
        if (this.songFile !== s.file) return;
        try {
          el.currentTime = Math.min(Math.max(0, el.duration - 0.2), offset + (performance.now() - asked) / 1000);
        } catch {
          /* (not seekable: from its start) */
        }
        void el.play().catch(() => undefined);
      },
      { once: true },
    );
    el.load();
    // (each song as loud as the others, once the dev server has measured it)
    const g = this.songGain!;
    g.gain.cancelScheduledValues(this.ctx.currentTime);
    g.gain.setValueAtTime(1, this.ctx.currentTime);
    void soundArchive()
      ?.loudness(s.file)
      .then((l) => {
        if (l && l.rms > 0 && this.songFile === s.file) g.gain.setTargetAtTime(Math.min(8, SONG_RMS / Math.max(0.01, l.rms)), this.ctx.currentTime, 0.2);
      });
  }

  /** the archive's song stopped (the set off, or the archive gone) */
  private stopSong(): void {
    if (!this.el) return;
    this.el.pause();
    this.songFile = '';
    this.stationNow = -1;
  }

  /** the dial finds a station: a burst of hiss, settling to `under` */
  private tuneHiss(t: number, under: number): void {
    this.hiss.gain.cancelScheduledValues(t);
    this.hiss.gain.setValueAtTime(0.22, t);
    this.hiss.gain.linearRampToValueAtTime(under, t + 0.7);
  }

  /** what is playing now, for the harness and the developer: the archive's song (its file, how far in) or the synthesized one */
  debug(): { mode: 'archive' | 'synth' | 'off'; station: number; song: string; at: number; paused: boolean } {
    if (this.songFile && this.el) return { mode: 'archive', station: this.stationNow, song: this.songFile.split('/').pop() ?? '', at: this.el.currentTime, paused: this.el.paused };
    if (this.src) return { mode: 'synth', station: this.songNow, song: SONGS[this.songNow]?.name ?? '', at: 0, paused: false };
    return { mode: 'off', station: -1, song: '', at: 0, paused: true };
  }

  update(st: RadioState): void {
    const t = this.ctx.currentTime;
    const song = wrap(st.song);
    const station = archiveStation(song);
    if (station && this.songPath()) {
      // the archive's songs: the synthesized one let go if it was playing (the archive came in since)
      if (this.src) {
        this.src.stop(t + 0.05);
        this.src = null;
        this.songNow = -1;
      }
      if (st.on) {
        const at = onAir(station.songs, airClock());
        const s = station.songs[at.song];
        if (s && (song !== this.stationNow || s.file !== this.songFile)) {
          if (song !== this.stationNow) this.tuneHiss(t, 0.006);
          this.stationNow = song;
          this.playSong(s, at.at);
        }
      } else this.stopSong();
    } else if (this.songFile) this.stopSong();
    if (!station && st.on && (song !== this.songNow || (!this.src && this.loadingSong !== song))) {
      if (song !== this.songNow) {
        this.src?.stop();
        this.src = null;
        this.songNow = song;
        // the dial finds the station: a burst of hiss under it
        this.hiss.gain.cancelScheduledValues(t);
        this.hiss.gain.setValueAtTime(0.22, t);
        this.hiss.gain.linearRampToValueAtTime(0.025, t + 0.7);
      }
      const key = `${song}@${this.ctx.sampleRate}`;
      const b = Radio.cache.get(key);
      if (b) {
        const src = this.ctx.createBufferSource();
        src.buffer = b;
        src.loop = true;
        src.connect(this.music);
        src.start(t + 0.35);
        this.src = src;
        this.loadingSong = -1;
      } else {
        this.loadingSong = song;
        void this.bufferAsync(song).then((buf) => {
          if (this.loadingSong === song) this.loadingSong = -1;
          if (this.disposed || !this.wasOn || this.songNow !== song || this.src || archiveStation(song)) return;
          const src = this.ctx.createBufferSource();
          src.buffer = buf;
          src.loop = true;
          src.connect(this.music);
          src.start(this.ctx.currentTime + 0.05);
          this.src = src;
        });
      }
    }
    if (!st.on && (this.src || this.songNow >= 0)) {
      this.src?.stop(t + 0.05);
      this.src = null;
      this.songNow = -1;
      this.loadingSong = -1;
    }
    if (st.on !== this.wasOn) {
      this.out.gain.cancelScheduledValues(t);
      this.out.gain.setTargetAtTime(st.on ? st.level : 0, t, 0.05);
      this.wasOn = st.on;
    } else if (st.on) this.out.gain.setTargetAtTime(st.level, t, 0.2);
  }

  dispose(): void {
    this.disposed = true;
    this.loadingSong = -1;
    this.src?.stop();
    this.el?.pause();
    this.out.disconnect();
  }
}
