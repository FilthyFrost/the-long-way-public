/**
 * Day clock (C4): 24h closed-loop sun/moon orbit (exact 00:00 === 24:00 continuity) and a smooth
 * 40-minute pacing curve where dawn, golden hour and blue hour linger (~150 s dawn transition)
 * and deep night passes smoothly without piecewise velocity snaps.
 */
import { clamp, smoothstep } from '../math/util';

const DEG = Math.PI / 180;

export const SUNRISE = 6.0;
export const SUNSET = 19.0;

/** cycle anchor hour: phase 0 === 05:30, phase 1 === 29:30 (5:30 next morning) */
const DAY_START = 5.5;
const CURVE_STEPS = 1440;
const NOON = (SUNRISE + SUNSET) / 2;
const HALF_DAY_PHI = (Math.PI * (SUNSET - SUNRISE)) / 24;
/** exact C∞ Fourier perturbation mapping [SUNRISE, SUNSET] -> [0, π] and [SUNSET, SUNRISE+24] -> [π, 2π] */
const ORBIT_PERTURB = (Math.PI / 2 - HALF_DAY_PHI) / Math.sin(HALF_DAY_PHI);

function dist24(a: number, b: number): number {
  let d = (((a - b) % 24) + 24) % 24;
  if (d > 12) d -= 24;
  return d;
}

/** Smooth periodic real-time pacing weight (relative real seconds per game hour). */
function paceWeight(h: number): number {
  const gauss = (c: number, s: number): number => {
    const u = dist24(h, c) / s;
    return Math.exp(-0.5 * u * u);
  };
  return 40 + 185 * gauss(5.85, 1.1) + 64 * gauss(12.5, 3.7) + 270 * gauss(18.7, 1.05);
}

/** Cumulative normalized phase table over [DAY_START, DAY_START + 24], 1 game minute per bin. */
const CUM_PHASE = (() => {
  const arr = new Float64Array(CURVE_STEPS + 1);
  const dh = 24 / CURVE_STEPS;
  let sum = 0;
  for (let i = 0; i < CURVE_STEPS; i++) {
    const h0 = DAY_START + i * dh;
    const h1 = h0 + dh;
    const hm = h0 + 0.5 * dh;
    // Simpson integration on each 1-minute bin
    sum += ((paceWeight(h0) + 4 * paceWeight(hm) + paceWeight(h1)) * dh) / 6;
    arr[i + 1] = sum;
  }
  const inv = 1 / sum;
  for (let i = 1; i < CURVE_STEPS; i++) arr[i] *= inv;
  arr[CURVE_STEPS] = 1;
  return arr;
})();

export class SkyState {
  /** hour of day, 0–24 */
  hour = 12;
  /** unit vector towards the sun / the moon */
  sunX = 0;
  sunY = 1;
  sunZ = 0;
  moonX = 0;
  moonY = -1;
  moonZ = 0;
  /** sun elevation (rad) */
  sunElev = 1;
  /** 0 night … 1 full day */
  daylight = 1;
  /** 1 deep night … 0 once the sky has brightened */
  night = 0;
  /** true while the sun is past its highest point */
  afternoon = false;
  /** C4 smooth morning tint weight: 0 → 1 over 01:00–04:00, 1 over 04:00–10:30, 1 → 0 over 10:30–14:30 */
  morningWeight = 0;
  /** the moon's phase: 0 new … 0.5 full … 1 (a month of MOON_DAYS days; V1, docs/V3/nodes/V1-light.md) */
  moonPhase = 0.5;
}

/** the days of the moon's month: some nights of a session moonlit, some dark enough for the Milky Way */
export const MOON_DAYS = 6;

export class DayClock {
  /** real seconds for one full day */
  dayLength = 2400;
  /** highest sun elevation (deg) */
  maxElevation = 58;
  /** the developer's moon (its phase 0 … 1), in place of the month's (null: the month's) */
  moonOverride: number | null = null;
  private offset: number;

  constructor(startHour = 8.5) {
    this.offset = DayClock.phaseOfHour(startHour);
  }

  /** fraction of the cycle at which the clock shows `hour` */
  static phaseOfHour(hour: number): number {
    let h = ((hour % 24) + 24) % 24;
    if (h < DAY_START) h += 24;
    const u = ((h - DAY_START) / 24) * CURVE_STEPS;
    const i = Math.min(CURVE_STEPS - 1, Math.max(0, Math.floor(u)));
    const f = u - i;
    return CUM_PHASE[i] + (CUM_PHASE[i + 1] - CUM_PHASE[i]) * f;
  }

  static hourOfPhase(phase: number): number {
    const p = phase - Math.floor(phase);
    let lo = 0;
    let hi = CURVE_STEPS - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (CUM_PHASE[mid] <= p) lo = mid;
      else hi = mid - 1;
    }
    const p0 = CUM_PHASE[lo];
    const p1 = CUM_PHASE[lo + 1];
    const f = p1 > p0 ? (p - p0) / (p1 - p0) : 0;
    const h = DAY_START + ((lo + f) / CURVE_STEPS) * 24;
    return h >= 24 ? h - 24 : h;
  }

  /** jump so that time `t` shows `hour` */
  setHour(hour: number, t = 0): void {
    this.offset = DayClock.phaseOfHour(hour) - t / this.dayLength;
  }

  /** move the clock on by this many seconds of the day's cycle (negative: back) without the time passing */
  advance(seconds: number): void {
    this.offset += seconds / this.dayLength;
  }

  /** a day of another length (real seconds), the hour at time `t` kept */
  setDayLength(seconds: number, t: number): void {
    const h = this.hourAt(t);
    this.dayLength = Math.max(10, seconds);
    this.setHour(h, t);
  }

  hourAt(t: number): number {
    return DayClock.hourOfPhase(t / this.dayLength + this.offset);
  }

  /** day number (0-based) at time t; days change at 5:30 */
  dayAt(t: number): number {
    return Math.floor(t / this.dayLength + this.offset);
  }

  state(t: number, out: SkyState): void {
    DayClock.skyAtHour(this.hourAt(t), this.maxElevation, out);
    // (the night belongs to the day it began on: after midnight the moon is the evening's)
    const day = this.dayAt(t);
    out.moonPhase = this.moonOverride ?? (((day + 2.6) / MOON_DAYS) % 1 + 1) % 1;
  }

  static skyAtHour(hour: number, maxElevation: number, out: SkyState): void {
    const h24 = ((hour % 24) + 24) % 24;
    out.hour = hour;
    // C4 closed-loop 24h orbit: daytime [SUNRISE, SUNSET] sweeps [0, π], night sweeps [π, 2π], exact 00:00 === 24:00 continuity
    const phi = (2 * Math.PI * (h24 - NOON)) / 24;
    const th = Math.PI / 2 + phi + ORBIT_PERTURB * Math.sin(phi);
    const me = maxElevation * DEG;
    // the sun travels a tilted circle: east (+x) at sunrise, high towards +z at noon, west at sunset
    const c = Math.cos(th);
    const s = Math.sin(th);
    out.sunX = c;
    out.sunY = s * Math.sin(me);
    out.sunZ = s * Math.cos(me);
    out.sunElev = Math.asin(clamp(out.sunY, -1, 1));
    // the moon rides roughly opposite on the same 24h closed loop (zero midnight jump)
    const tm = th + Math.PI * 0.94;
    const mm = 44 * DEG;
    out.moonX = Math.cos(tm) * 0.92;
    out.moonY = Math.sin(tm) * Math.sin(mm);
    out.moonZ = -Math.sin(tm) * Math.cos(mm) * 0.9 + 0.25;
    const ml = Math.hypot(out.moonX, out.moonY, out.moonZ);
    out.moonX /= ml;
    out.moonY /= ml;
    out.moonZ /= ml;
    out.daylight = smoothstep(-6 * DEG, 9 * DEG, out.sunElev);
    out.night = 1 - smoothstep(-13 * DEG, -3 * DEG, out.sunElev);
    out.afternoon = h24 > NOON && h24 < SUNSET + 3;
    out.morningWeight = smoothstep(1, 4, h24) * (1 - smoothstep(10.5, 14.5, h24));
  }
}
