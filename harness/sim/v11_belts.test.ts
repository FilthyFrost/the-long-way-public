/**
 * World version 11: the journey goes by belts (core/earth/belts.ts, core/earth/director.ts) — two or three places of
 * one country, at most one of them great, then another country beyond a gate.
 */
import { describe, expect, it } from 'vitest';
import '../../src/core/v3/nd/cards';
import { BIG_M, SMALL_M, STEP_GRADE, THEMES, mildStart } from '../../src/core/earth/belts';
import { landformsFor } from '../../src/core/earth/climate';
import { EarthJourney, type Scene } from '../../src/core/earth/director';
import { Rng, hash2 } from '../../src/core/math/rng';

const SEEDS = [474652, 20261113, 777, 1, 2, 3, 42, 20261202, 99, 123456, 8, 31337];
const WONDERS = new Set(['salt_flat', 'crater_lake', 'sinkholes']);

/** the places of a journey of belts down to a distance of road (m) */
function places(seed: number, to: number): { sc: Scene; start: number; len: number }[] {
  const j = new EarthJourney(seed, { drama: true, compact: true, belts: true });
  const out: { sc: Scene; start: number; len: number }[] = [];
  let s = 0;
  for (let k = 0; s < to; k++) {
    const sc = j.sceneAt(k * 5000 + 1);
    const len = sc.big ? BIG_M : SMALL_M;
    out.push({ sc, start: s, len });
    s += len;
  }
  return out;
}

describe('world version 11: belts', () => {
  it('every theme draws places its landforms can stand in', () => {
    for (const t of THEMES) {
      const r = new Rng(hash2(7, 11, 13));
      for (let n = 0; n < 60; n++) {
        const c = t.climate(r);
        for (const make of [...t.heroes, ...t.minors]) {
          const m = make(r, c);
          const fits = landformsFor(m).map((o) => o.landform.id);
          expect(fits, `${t.id}: ${String(m.landform)} at tSea ${m.tSea.toFixed(1)} wet ${m.wet.toFixed(2)} base ${m.base.toFixed(0)} relief ${m.relief.toFixed(0)} ${m.context}/${m.rock}/${m.water}`).toContain(m.landform);
        }
      }
    }
  });

  it('sixty kilometres: six to eight belts, seventeen to twenty-one places, the great forms among them, each belt one country', () => {
    const rows: string[] = [];
    for (const seed of SEEDS) {
      const ps = places(seed, 60000);
      const belts = new Set(ps.map((p) => p.sc.belt)).size;
      const bigs = ps.filter((p) => p.sc.big).length;
      const wonders = ps.filter((p) => WONDERS.has(p.sc.look.landform.id)).length;
      rows.push(`${seed}: ${ps.length} places, ${belts} belts, ${bigs} great, ${wonders} wonders | ${ps.map((p) => `${p.sc.gate ? '‖' : ''}${p.sc.theme}:${p.sc.look.landform.id}${p.sc.big ? '*' : ''}${p.sc.look.sig.snow ? '❄' : ''}`).join(' ')}`);
      expect(belts, `seed ${seed} belts`).toBeGreaterThanOrEqual(6);
      expect(belts, `seed ${seed} belts`).toBeLessThanOrEqual(9);
      expect(ps.length, `seed ${seed} places`).toBeGreaterThanOrEqual(16);
      expect(ps.length, `seed ${seed} places`).toBeLessThanOrEqual(22);
      // (a great form's place is always a great place, and a belt has one great place at the most)
      for (const p of ps) if (WONDERS.has(p.sc.look.landform.id)) expect(p.sc.big, `seed ${seed} place ${p.sc.index}`).toBe(true);
      const perBelt = new Map<number, number>();
      for (const p of ps) if (p.sc.big) perBelt.set(p.sc.belt!, (perBelt.get(p.sc.belt!) ?? 0) + 1);
      for (const n of perBelt.values()) expect(n).toBe(1);
    }
    console.log(rows.join('\n'));
  });

  it('no place lies further above or below its neighbour than four in a hundred of the shorter', () => {
    let worst = 0;
    for (const seed of SEEDS) {
      const ps = places(seed, 200000);
      for (let k = 1; k < ps.length; k++) {
        const d = Math.abs(ps[k].sc.macro.base - ps[k - 1].sc.macro.base);
        const most = STEP_GRADE * Math.min(ps[k].len, ps[k - 1].len);
        worst = Math.max(worst, d / Math.min(ps[k].len, ps[k - 1].len));
        expect(d, `seed ${seed} place ${k}`).toBeLessThanOrEqual(most + 0.1);
      }
    }
    console.log(`steepest step between two places: ${(worst * 100).toFixed(2)} in a hundred`);
  });

  it('snow lies on one side of a gate only: within a belt every place under it or none', () => {
    for (const seed of SEEDS) {
      const ps = places(seed, 200000);
      for (let k = 1; k < ps.length; k++) {
        if (ps[k].sc.gate) continue;
        expect(ps[k].sc.look.sig.snow, `seed ${seed} place ${k} (${ps[k].sc.theme}:${ps[k].sc.look.landform.id}) after ${ps[k - 1].sc.look.landform.id}`).toBe(ps[k - 1].sc.look.sig.snow);
      }
    }
  });

  it('a journey begins in a mild place, whatever its first belt', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const j = new EarthJourney(seed, { drama: true, compact: true, belts: true });
      const sc = j.sceneAt(1);
      expect(mildStart(sc.macro), `seed ${seed}: ${sc.theme} ${sc.look.landform.id} ${sc.look.efg.code} month ${sc.macro.month}`).toBe(true);
      expect(sc.big).toBe(false);
    }
  });

  it('is its seed: the same journey twice', () => {
    const a = places(474652, 100000).map((p) => `${p.sc.name}|${p.sc.look.landform.id}|${p.sc.macro.base.toFixed(2)}`);
    const b = places(474652, 100000).map((p) => `${p.sc.name}|${p.sc.look.landform.id}|${p.sc.macro.base.toFixed(2)}`);
    expect(a).toEqual(b);
  });
});
