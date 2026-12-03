/**
 * (world version 11) The gates between a journey's belts (core/earth/belts.ts): where the road leaves one country
 * for another a ridge lies across it, along the border of the two (the line of the border's own x: the countries
 * are laid by x, spine.ts), and the country changes within the ridge —
 *   tunnel  the road goes under it: a couple of hundred metres of dark, and the day comes back in another country
 *   pass    a lower ridge the road goes through in a cut, open to the sky: the next country seen through the notch
 *   bridge  between two green countries, where there is nothing to hide: no ridge, a ravine across the road just
 *           beyond the border and a viaduct over it (water.ts), the two countries blending as neighbours do
 * Either hides what the change of country was when it had no gate: two palettes side by side on one hillside, the
 * snow ending along a line in the grass.
 *
 * The ridge is land (terrain.ts adds it to the land's own height: the road's cut through it is the road's own
 * corridor), so it stands in the far ring as it does by the road, carries its countries' plants, and is the skyline
 * that keeps the next country out of sight until the road is through it. A tunnel's vault, its portals and the rock
 * over its cut are a gallery's (galleries.ts, scene/galleryBuild.ts): the road's furniture holds its walls, the eye
 * opens to its dark.
 *
 * Laid out from the spine and the journey alone: nothing here asks the land for a height, so the land may ask it.
 */
import { fbm2 } from '../math/noise';
import { hash2 } from '../math/rng';
import { smoothstep } from '../math/util';
import { LAND_SLOT } from './landform';
import { SpineSample } from './spine';
import type { World } from './terrain';

export type GateKind = 'tunnel' | 'pass' | 'bridge';

export interface Gate {
  /** the chapter it stands at the start of, and the stretch that begins there */
  chapter: number;
  slot: number;
  /** the arc length of its crest: the border of the two countries */
  s: number;
  /** its crest's point on the road: the ridge runs through it along z, the border of the two countries */
  x: number;
  z: number;
  kind: GateKind;
  /** how high its crest stands over the land it lies on (m), half the length of its top along the road and the length of each flank (m) */
  height: number;
  top: number;
  flank: number;
  /** a tunnel's portals along the road (a pass: both its crest) */
  s0: number;
  s1: number;
  seed: number;
  /** (a bridge) did the water lay its ravine? (asked of the water once; where it could not — a lake there, the sea, a bend — the gate is a pass) */
  bridged?: boolean;
}

/** how high the ridge stands over the road where the road goes under it: a tunnel's portals */
export const GATE_PORTAL = 13;
/** how far out along its line a ridge begins to sink into the country, and where it is gone (m from the road) */
const FAR_START = 3600;
const FAR_END = 6200;
/** the tightest bend a tunnel's vault follows (1/m) */
const BEND_MOST = 1 / 70;

const st = new SpineSample();

/** the height of a gate's ridge over the land at a point (m; 0 beyond it) */
export function ridgeAt(g: Gate, x: number, z: number): number {
  // (its crest keeps to the border's line, so that each of its flanks is one country's: what wanders is its height)
  const u = x - g.x;
  const au = u < 0 ? -u : u;
  if (au >= g.top + g.flank) return 0;
  const v = z - g.z;
  const av = v < 0 ? -v : v;
  if (av >= FAR_END) return 0;
  const along = 1 - smoothstep(g.top, g.top + g.flank, au);
  // (its crest rises and falls along it — knolls and saddles — as drawn where the road meets it)
  const crest = av > 50 ? 1 + 0.36 * fbm2(v / 430, 1.7, (g.seed >>> 4) & 0xffff, 2) * smoothstep(50, 360, av) : 1;
  const fade = av > FAR_START ? 1 - smoothstep(FAR_START, FAR_END, av) : 1;
  const rough = 1 + 0.09 * fbm2(x / 75, z / 75, (g.seed >>> 8) & 0xffff, 2);
  return g.height * along * crest * fade * rough;
}

export class GatePlan {
  private readonly list = new Map<number, Gate | null>();
  /** the chapter last asked about (the land asks point after point of one neighbourhood) */
  private hint = 0;

  constructor(private readonly world: World) {}

  private get on(): boolean {
    return this.world.rules.version >= 11 && this.world.earth !== null;
  }

  /** the gate at the start of chapter c (null: the country does not change there) */
  at(c: number): Gate | null {
    if (c < 1 || !this.on) return null;
    let g = this.list.get(c);
    if (g === undefined) {
      g = this.make(c);
      this.list.set(c, g);
    }
    return g;
  }

  /** the chapter arc length s lies in */
  private chapterAt(s: number): number {
    const plan = this.world.spine.plan;
    let c = this.hint;
    plan.biomeOf(c + 1);
    const starts = plan.starts;
    if (!(starts[c] <= s)) c = 0;
    while (c > 0 && starts[c] > s) c--;
    for (;;) {
      plan.biomeOf(c + 1);
      if (starts[c + 1] > s) break;
      c++;
    }
    this.hint = c;
    return c;
  }

  /** the gate whose ridge arc length s lies in, or within `margin` metres of (null: none) */
  near(s: number, margin = 0): Gate | null {
    if (!this.on || s < 0) return null;
    const c = this.chapterAt(s);
    for (const q of [c, c + 1]) {
      const g = this.at(q);
      if (g && Math.abs(s - g.s) <= g.top + g.flank + margin) return g;
    }
    return null;
  }

  /** the gate at the start of stretch k (null: none) */
  ofSlot(k: number): Gate | null {
    if (!this.on || k < 1) return null;
    const g = this.near(k * LAND_SLOT);
    return g && g.slot === k ? g : null;
  }

  /** is the gate at the start of stretch k one with a bridge: the water lays a ravine there (water.ts) */
  bridgeAt(k: number): boolean {
    const g = this.ofSlot(k);
    return !!g && g.kind === 'bridge';
  }

  /** a bridge gate's ravine: laid? (the water's own answer, asked once) */
  private bridged(g: Gate): boolean {
    if (g.bridged === undefined) {
      const f = this.world.water.feature(g.slot);
      g.bridged = !!f && f.kind === 'river' && f.s > g.s && f.s - g.s < 280;
    }
    return g.bridged;
  }

  /** is arc length s under a gate's tunnel: 1 between its portals, 0 outside */
  tunnelAt(s: number): number {
    const g = this.near(s);
    return g && g.kind === 'tunnel' && s > g.s0 && s < g.s1 ? 1 : 0;
  }

  /** the height the gates' ridges add to the land at a point whose road point of the same x is at arc length s0 (m) */
  heightAt(x: number, z: number, s0: number): number {
    if (!this.on) return 0;
    const c = this.chapterAt(s0 < 0 ? 0 : s0);
    let h = 0;
    for (const q of [c, c + 1]) {
      const g = this.at(q);
      // (a bridge's gate has no ridge — unless its ravine could not be laid: then it is a pass)
      if (g && !(g.kind === 'bridge' && this.bridged(g))) h += ridgeAt(g, x, z);
    }
    return h;
  }

  private make(c: number): Gate | null {
    const w = this.world;
    const sp = w.spine;
    const earth = w.earth!;
    earth.chapter(c);
    if (!earth.pieces[c]?.scene?.place.gate) return null;
    sp.plan.biomeOf(c);
    const s = sp.plan.starts[c];
    const slot = Math.round(s / LAND_SLOT);
    const r = (n: number): number => (hash2(c, n, w.seed + 0x6a7e) & 0xffffff) / 0x1000000;
    // (no tunnel in a switchback stack, nor round a bend its vault would not follow)
    let bend = 0;
    for (let q = s - 140; q <= s + 140; q += 10) {
      sp.at(q, st);
      const k = st.kappa < 0 ? -st.kappa : st.kappa;
      if (k > bend) bend = k;
    }
    const stack = sp.pinned(slot) || sp.pinned(slot - 1);
    // (between two green countries, more often than not, a bridge)
    let kind: GateKind = earth.pieces[c]!.scene!.place.soft && !stack && r(5) < 0.7 ? 'bridge' : !stack && bend < BEND_MOST && r(1) < 0.62 ? 'tunnel' : 'pass';
    sp.at(s, st);
    const g: Gate = {
      chapter: c,
      slot,
      s,
      x: st.x,
      z: st.z,
      kind,
      height: kind === 'tunnel' ? 62 + 30 * r(2) : 30 + 16 * r(2),
      top: kind === 'tunnel' ? 16 + 8 * r(3) : 16 + 8 * r(3),
      flank: kind === 'tunnel' ? 86 + 24 * r(4) : 80 + 30 * r(4),
      s0: s,
      s1: s,
      seed: hash2(c, 0x6a7f, w.seed),
    };
    if (kind === 'tunnel') {
      // its portals: where the ridge comes down to GATE_PORTAL over the road, either side of its crest
      const reach = g.top + g.flank;
      let a = s;
      let b = s;
      for (let q = s; q >= s - reach; q -= 2) {
        sp.at(q, st);
        if (ridgeAt(g, st.x, st.z) < GATE_PORTAL) break;
        a = q;
      }
      for (let q = s; q <= s + reach; q += 2) {
        sp.at(q, st);
        if (ridgeAt(g, st.x, st.z) < GATE_PORTAL) break;
        b = q;
      }
      if (b - a < 80) kind = g.kind = 'pass';
      else {
        g.s0 = a;
        g.s1 = b;
      }
    }
    return g;
  }
}
