/**
 * A hero peak (core/world/earth/heroPeaks.ts) is "too far to be reached": along all the road from which it is drawn —
 * 12 km before its place to 6 km past its end — its flank keeps HERO_CLEAR under the road. Found in the playtest of
 * 2026-12-03: seed 474652, world 10, the stratovolcano of 27.2 km stood 87 m over the road at 34.9 km and the van
 * was under it.
 */
import { describe, expect, it } from 'vitest';
// (a world of version 6 on lays Nomad Drive's buildings: their cards registered first)
import '../../src/core/v3/nd/cards';
import { HERO_CLEAR, HERO_SHOWN_AFTER, HERO_SHOWN_BEFORE, hasHeroPeak, heroFlankAt, heroPeakOf } from '../../src/core/world/earth/heroPeaks';
import { SpineSample } from '../../src/core/world/spine';
import { TerrainPoint, World } from '../../src/core/world/terrain';

interface Tally {
  places: number;
  peaks: number;
  none: number;
  /** the most any flank stands over (road − HERO_CLEAR), m: 0 or less is clear */
  worst: number;
  where: string;
}

function sweep(version: 5 | 9 | 10 | 11, seeds: readonly number[], km: number): Tally {
  const out: Tally = { places: 0, peaks: 0, none: 0, worst: -Infinity, where: '' };
  const tp = new TerrainPoint();
  const st = new SpineSample();
  for (const seed of seeds) {
    const w = new World(seed, { worldVersion: version });
    const j = w.earth!;
    while ((j.pieces[j.pieces.length - 1]?.end ?? 0) < km * 1000) j.chapter(j.chapters.length);
    for (const p of j.pieces) {
      if (p.start > km * 1000) break;
      if (!hasHeroPeak(p)) continue;
      out.places++;
      const pk = heroPeakOf(w, p, tp, st);
      if (!pk) {
        out.none++;
        continue;
      }
      out.peaks++;
      for (let s = Math.max(0, p.start - HERO_SHOWN_BEFORE); s <= p.end + HERO_SHOWN_AFTER; s += 100) {
        w.spine.at(s, st);
        const over = heroFlankAt(pk, Math.hypot(st.x - pk.x, st.z - pk.z)) - (st.y - HERO_CLEAR);
        if (over > out.worst) {
          out.worst = over;
          out.where = `seed ${seed}, the place at ${(p.start / 1000).toFixed(1)} km, the road at ${(s / 1000).toFixed(1)} km`;
        }
      }
    }
  }
  return out;
}

describe('a hero peak keeps under the road it is seen from', () => {
  it('the volcano of seed 474652 (world 10, 27.2 km) is there still, and under the road at 34.9 km', () => {
    const w = new World(474652, { worldVersion: 10 });
    const j = w.earth!;
    while ((j.pieces[j.pieces.length - 1]?.end ?? 0) < 60_000) j.chapter(j.chapters.length);
    const p = j.pieces.find((x) => x.start <= 27_300 && x.end > 27_300)!;
    expect(p.scene?.place.look.landform.id).toBe('stratovolcano');
    const st = new SpineSample();
    const pk = heroPeakOf(w, p, new TerrainPoint(), st)!;
    expect(pk).toBeTruthy();
    expect(pk.kind).toBe('volcano');
    // (still a mountain: its foot at least 1.7 of its height across, its summit where it was)
    expect(pk.r).toBeGreaterThanOrEqual((pk.top - pk.foot) * 1.7);
    expect(pk.top).toBeGreaterThan(2700);
    w.spine.at(34_900, st);
    expect(heroFlankAt(pk, Math.hypot(st.x - pk.x, st.z - pk.z))).toBeLessThanOrEqual(st.y - HERO_CLEAR + 0.5);
  });

  for (const [version, seeds, km] of [
    [11, [474652, 20261113, 777, 3, 19, 42, 1001, 5150], 300],
    [10, [474652, 20261113, 777, 3, 19, 42, 1001, 5150], 300],
    [9, [474652, 20261113, 777, 3, 19, 42, 1001, 5150], 600],
    [5, [3, 19, 42, 777], 600],
  ] as const) {
    it(`world ${version}: ${seeds.length} seeds, ${km} km each — no flank over the road while its peak is drawn`, () => {
      const t = sweep(version, seeds, km);
      console.log(`world ${version}, ${seeds.length} seeds × ${km} km: ${t.places} places with a hero peak, ${t.peaks} stand, ${t.none} have none for want of room; the nearest any flank comes to the road's level: ${t.peaks ? (-t.worst + HERO_CLEAR).toFixed(0) : '—'} m under it${t.where ? ` (${t.where})` : ''}`);
      expect(t.places).toBeGreaterThan(0);
      expect(t.worst).toBeLessThanOrEqual(0.5);
      // (and the fix does not simply take the peaks away: most places keep theirs)
      expect(t.peaks).toBeGreaterThanOrEqual(Math.ceil(t.places * 0.7));
    });
  }
});
