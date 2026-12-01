/**
 * F6 (docs/V3/plan/finish.md §二 4–5): the robot traveller down three hundred kilometres of worlds of version 7, and
 * the plan's guarantees held to it —
 *   - never more than eight kilometres without petrol to be had (a can, a pump, a wreck's tank), but where the road has
 *     no place at all for longer: there a can stands at the last place before;
 *   - what there is to eat at least twice what one eats, to drink 1.8 times what one drinks, band by band of fifty
 *     kilometres; of what there is to eat, less and less ready to eat;
 *   - every set whole within fifteen kilometres of its main thing (the steps of its own chapter);
 *   - each chapter's new things within its kilometres;
 *   - no flood of new things: so many at most in any twenty minutes of play.
 * ROBOT_SEEDS=200 for the full count (the default: 6, to keep the suite quick).
 */
import { describe, expect, it } from 'vitest';
import '../../src/core/v3/nd/cards';
import.meta.glob('../../src/game/modcar/v3/*/index.ts', { eager: true });
import { KITS } from '../../src/core/modcar/kits';
import { SCHEDULE_V8 } from '../../src/core/modcar/schedule';
import { BIG_ONLY, CHAPTER_KM_V8, EVERY, live7, PACE_KMH, PER_KM, travel8, type Journey7 } from './f6_journey';

const SEEDS = Array.from({ length: Number(process.env.ROBOT_SEEDS ?? 6) }, (_, k) => 1000 + k * 7919);
const KM = 300;
const BAND = 50;

const med = (a: number[]): number => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const low = (a: number[], q = 0.05): number => [...a].sort((x, y) => x - y)[Math.floor(a.length * q)];
const max = (a: number[]): number => a.reduce((x, y) => Math.max(x, y), -Infinity);
const f1 = (x: number): string => (Number.isFinite(x) ? x.toFixed(1) : '—');

// World v8 Dual-Track runs (single baseline 'standard' difficulty):
//   - Track A (pure scavenging, no rain/garden/fishing): checks resource decay envelope, petrol <= 8 km, zero early leaks
//   - Track B (selfSustain: true): checks full Ch.3 cooking + Ch.4 rain/pot + Ch.5 fishing survival on baseline 'standard'
let everyA: Journey7[] | null = null;
let evenA: Journey7[] | null = null;
let everyB: Journey7[] | null = null;
const journeysA = (): Journey7[] => (everyA ??= SEEDS.map((seed) => travel8(seed, KM, EVERY, true, { difficulty: 'standard', selfSustain: false })));
const evenlyA = (): Journey7[] => (evenA ??= SEEDS.map((seed) => travel8(seed, KM, EVERY, false, { difficulty: 'standard', selfSustain: false })));
const journeysB = (): Journey7[] => (everyB ??= SEEDS.map((seed) => travel8(seed, KM, EVERY, true, { difficulty: 'standard', selfSustain: true })));

describe('F6 (World v8 Dual-Track): the robot traveller down 300 km of World v8', () => {
  it('each chapter\'s new things within its kilometres, at the pace the plan sets', () => {
    const js = journeysA();
    const rows: string[] = [];
    for (const e of SCHEDULE_V8) {
      if (e.chapter === undefined) continue;
      const at = js.map((j) => j.firsts.get(e.id) ?? Infinity);
      rows.push(`${e.id} ${f1(med(at))} (${f1(Math.min(...at))}–${f1(max(at))})`);
      for (const [i, km] of at.entries()) {
        expect(km, `seed ${SEEDS[i]}: ${e.id}`).toBeGreaterThanOrEqual(CHAPTER_KM_V8[e.chapter]);
        expect(km, `seed ${SEEDS[i]}: ${e.id}`).toBeLessThanOrEqual(CHAPTER_KM_V8[e.chapter + 1]);
      }
    }
    // how many new things (the plan's, a set's steps) in any twenty minutes of play
    const window = (PACE_KMH * 20) / 60;
    const most = js.map((j) => {
      // (a set's main thing is the plan's new thing itself: counted once)
      const at = j.news.filter((n) => !/^kit:[a-z]+:0$/.test(n.what)).map((n) => n.km).sort((a, b) => a - b);
      let m = 0;
      for (let i = 0, k = 0; i < at.length; i++) {
        while (at[i] - at[k] > window) k++;
        m = Math.max(m, i - k + 1);
      }
      return m;
    });
    console.info([`World v8 traveller over ${SEEDS.length} seeds, ${KM} km — where each chapter's new thing is first found:`, `  ${rows.join(' · ')}`, `  new things in any twenty minutes of play (${window.toFixed(2)} km): ${med(most)} median, ${max(most)} max`].join('\n'));
    expect(max(most)).toBeLessThanOrEqual(5);
  }, 1_800_000);

  it('every set whole within fifteen kilometres of its main thing', () => {
    const js = journeysA();
    const rows: string[] = [];
    const checks: (() => void)[] = [];
    for (const kit of KITS) {
      const core = kit.steps.map((s, i) => ({ s, i })).filter((x) => x.s.fromKm === undefined);
      const whole = js.map((j) => {
        const r = j.kits[kit.id];
        return max(core.map((x) => r.steps[x.i])) - r.main;
      });
      const main = js.map((j) => j.kits[kit.id].main);
      rows.push(`${kit.name.zh}: 主件 ${f1(med(main))} km，凑齐用了 ${f1(med(whole))} km（最多 ${f1(max(whole))}）`);
      checks.push(() => {
        for (const [i, d] of whole.entries()) {
          expect(Number.isFinite(d), `seed ${SEEDS[i]}: ${kit.id} is whole by ${KM} km (its main thing at ${f1(main[i])} km)`).toBe(true);
          expect(d, `seed ${SEEDS[i]}: ${kit.id}`).toBeLessThanOrEqual(15);
        }
      });
    }
    console.info([`the sets (v8), over ${SEEDS.length} seeds:`, ...rows.map((r) => `  ${r}`)].join('\n'));
    for (const check of checks) check();
  }, 1_800_000);

  it('Track A (pure scavenging envelope) + Track B (self-sufficient survival on standard baseline)', () => {
    const js = evenlyA();
    const bands = Array.from({ length: KM / BAND }, (_, b) => b);
    const ratio = (j: Journey7, b: number, key: 'food' | 'water' | 'petrol'): number => {
      const xs = j.stops.filter((x) => x.s >= b * BAND * 1000 && x.s < (b + 1) * BAND * 1000);
      const got = xs.reduce((a, x) => a + (key === 'food' ? x.ready + x.raw : key === 'water' ? x.water : x.petrol), 0);
      return got / (PER_KM[key] * BAND);
    };
    const readyShare = (j: Journey7, b: number): number => {
      const xs = j.stops.filter((x) => x.s >= b * BAND * 1000 && x.s < (b + 1) * BAND * 1000);
      const ready = xs.reduce((a, x) => a + x.ready, 0);
      const raw = xs.reduce((a, x) => a + x.raw, 0);
      return ready / Math.max(1e-9, ready + raw);
    };
    const junk = (j: Journey7, key: 'scrap' | 'components'): number => j.stops.reduce((a, x) => a + x[key], 0) / (KM / 10);
    const lines: string[] = [];
    for (const b of bands) {
      const food = js.map((j) => ratio(j, b, 'food'));
      const water = js.map((j) => ratio(j, b, 'water'));
      const petrol = js.map((j) => ratio(j, b, 'petrol'));
      const share = js.map((j) => readyShare(j, b));
      lines.push(`  ${b * BAND}–${(b + 1) * BAND} km: food ${med(food).toFixed(2)}× (p5 ${low(food).toFixed(2)}×), ${(med(share) * 100).toFixed(0)}% ready; water ${med(water).toFixed(2)}× (${low(water).toFixed(2)}×); petrol ${med(petrol).toFixed(2)}×`);
    }
    const gaps = js.map((j) => {
      let prev = 0;
      let longest = 0;
      let uncovered = 0;
      for (const s of j.petrolAt) {
        const gap = s - prev;
        longest = Math.max(longest, gap);
        if (!j.cansBefore.some((c) => c >= prev - 3000 && c <= prev + 1) || gap > 14_000) uncovered = Math.max(uncovered, gap);
        prev = s;
      }
      return { longest: longest / 1000, uncovered: uncovered / 1000 };
    });

    const playedA = journeysA();
    const livesA = playedA.map((j) => live7(j));
    const bigA = SEEDS.map((seed) => travel8(seed, KM, BIG_ONLY, true, { difficulty: 'standard', selfSustain: false }));
    const bigB = SEEDS.map((seed) => travel8(seed, KM, BIG_ONLY, true, { difficulty: 'standard', selfSustain: true }));
    const playedB = journeysB();
    const livesB = playedB.map((j) => live7(j));
    const bigBLives = bigB.map((j) => live7(j));

    const bpPickupRate = bigA.map((j) => (j.sheets > 0 ? j.sheetsPicked / j.sheets : 1));
    const share = (list: ReturnType<typeof live7>[], key: 'starved' | 'parched' | 'dry'): number => list.filter((x) => x[key] < Infinity).length / list.length;

    console.info(
      [
        `World v8 Dual-Track over ${SEEDS.length} seeds, ${KM} km:`,
        ...lines,
        `  petrol: max gap ${max(gaps.map((g) => g.longest)).toFixed(1)} km (uncovered ${max(gaps.map((g) => g.uncovered)).toFixed(1)} km); dry EVERY=${share(livesA, 'dry')}, BIG_ONLY=${share(bigA.map(live7), 'dry')}`,
        `  v8 gates: earlyFridge=${js.reduce((a, j) => a + j.earlyFridge, 0)}, earlyCot=${js.reduce((a, j) => a + j.earlyCot, 0)}, earlySolar=${js.reduce((a, j) => a + j.earlySolar, 0)}, gasCans med=${med(js.map((j) => j.gasCans))}, BIG_ONLY bp pickup=${(med(bpPickupRate) * 100).toFixed(1)}%`,
        `  junk/10km: scrap=${med(js.map((j) => junk(j, 'scrap'))).toFixed(0)}, comp=${med(js.map((j) => junk(j, 'components'))).toFixed(1)}`,
        `  Track A (pure scavenge): starved=${share(livesA, 'starved').toFixed(2)}, parched=${share(livesA, 'parched').toFixed(2)}`,
        `  Track B (self-sustain standard): EVERY starved=${share(livesB, 'starved')}, parched=${share(livesB, 'parched')}, dry=${share(livesB, 'dry')} | BIG_ONLY starved=${share(bigBLives, 'starved')}, parched=${share(bigBLives, 'parched')}, dry=${share(bigBLives, 'dry')}`,
        `  Track B standard median min packFood=${med(playedB.map((j) => j.life.packFood)).toFixed(0)}, min packWater=${med(playedB.map((j) => j.life.packWater)).toFixed(0)}`,
      ].join('\n'),
    );

    // ---- Track A: World v8 scavenging decay & zero-leak hard gates ----
    // Early band (0-50 km) stays friendly; late band (200-300 km) decays cleanly below early band
    const foodEarly = med(js.map((j) => ratio(j, 0, 'food')));
    const foodLate = med(js.map((j) => (ratio(j, 4, 'food') + ratio(j, 5, 'food')) / 2));
    const waterEarly = med(js.map((j) => ratio(j, 0, 'water')));
    const waterLate = med(js.map((j) => (ratio(j, 4, 'water') + ratio(j, 5, 'water')) / 2));
    expect(foodEarly, 'early food generous').toBeGreaterThanOrEqual(1.3);
    expect(waterEarly, 'early water generous').toBeGreaterThanOrEqual(1.3);
    expect(foodLate, 'late pure scavenging food decays below 1.0x (forces self-sufficiency)').toBeLessThan(1.0);
    expect(waterLate, 'late pure scavenging water decays below 1.0x (forces rain catching)').toBeLessThan(1.0);
    // Ready-to-eat share shifts from early convenience to mid/late cooking ingredients
    expect(med(js.map((j) => readyShare(j, 0)))).toBeGreaterThan(0.65);
    expect(med(js.map((j) => readyShare(j, 3)))).toBeLessThan(0.35);
    expect(med(js.map((j) => readyShare(j, 5)))).toBeLessThan(0.15);
    // Petrol safety invariant preserved despite ~21% quiet stretches
    expect(max(gaps.map((g) => g.uncovered))).toBeLessThanOrEqual(8.0);
    expect(share(livesA, 'dry')).toBe(0);
    expect(share(bigA.map(live7), 'dry')).toBe(0);
    // Zero early progression leaks in World v8
    expect(js.reduce((a, j) => a + j.earlyFridge, 0), 'zero nd_fridge before 121.5 km').toBe(0);
    expect(js.reduce((a, j) => a + j.earlyCot, 0), 'zero nd_cot before 30 km').toBe(0);
    expect(js.reduce((a, j) => a + j.earlySolar, 0), 'zero roof_solar before 140 km').toBe(0);
    // Cooking gas canisters guaranteed across 300 km (>= 7 median, target 8-10)
    expect(med(js.map((j) => j.gasCans))).toBeGreaterThanOrEqual(7);
    // Blueprints never overflow to roadside -> BIG_ONLY acquires >= 95% of road blueprint slots
    expect(med(bpPickupRate)).toBeGreaterThanOrEqual(0.95);

    // ---- Track B: Self-sufficient survival on single baseline standard difficulty ----
    expect(share(livesB, 'starved') + share(livesB, 'parched') + share(livesB, 'dry')).toBe(0);
    expect(share(bigBLives, 'dry')).toBe(0);
    expect(share(bigBLives, 'starved')).toBeLessThanOrEqual(0.2);
    expect(share(bigBLives, 'parched')).toBeLessThanOrEqual(0.2);
    expect(med(playedB.map((j) => j.life.packFood + j.life.packWater))).toBeGreaterThan(0);
  }, 3_600_000);
});
