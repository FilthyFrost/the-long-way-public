/**
 * World version 11 on its road (core/world/earth/road.ts, core/world/gates.ts): a belt's great place four stretches of
 * road, its lesser places two; a gate where the country changes — a ridge and its tunnel, a pass, or a bridge between
 * two green countries; the road no steeper than it was drawn; the first kilometres' warmth in bounds under the new
 * game's clear sky.
 */
import { describe, expect, it } from 'vitest';
// (a world of version 6 on lays Nomad Drive's buildings: their cards registered first)
import '../../src/core/v3/nd/cards';
import { THEME } from '../../src/core/earth/belts';
import { WeatherState, WeatherSystem } from '../../src/core/env/weather';
import { BIOMES } from '../../src/core/world/biomes';
import { GATE_BLEND_M, GATE_SOFT_M } from '../../src/core/world/earth/road';
import { GATE_PORTAL, ridgeAt } from '../../src/core/world/gates';
import { NEWEST_WORLD, rulesFor } from '../../src/core/world/rules';
import { SpineSample } from '../../src/core/world/spine';
import { World } from '../../src/core/world/terrain';

const SEEDS = [474652, 20261113, 777];
const KM = 60;

function laid(seed: number): World {
  const w = new World(seed, { worldVersion: 11 });
  const j = w.earth!;
  while ((j.pieces[j.pieces.length - 1]?.end ?? 0) < KM * 1000) j.chapter(j.chapters.length);
  return w;
}

describe('world version 11 on its road', () => {
  it('is the newest world, and version 10 is still the world it was', () => {
    expect(NEWEST_WORLD).toBe(11);
    expect(rulesFor(11).version).toBe(11);
    expect(rulesFor(10).version).toBe(10);
    expect(rulesFor(11).dealer).not.toBe(rulesFor(10).dealer);
    // (version 10's first places, as they were laid before version 11 was: 1.7 km each)
    const j = new World(474652, { worldVersion: 10 }).earth!;
    j.chapter(5);
    for (const p of j.pieces.slice(0, 6)) expect(p.end - p.start).toBe(1700);
  });

  it('every place a whole number of stretches: a great place 5 km, a lesser 2.5 km, each beginning on the grid', () => {
    for (const seed of SEEDS) {
      const w = laid(seed);
      const slot = w.rules.slot;
      for (const p of w.earth!.pieces) {
        if (p.start > KM * 1000) break;
        const big = p.scene?.place.big;
        expect(p.end - p.start, `seed ${seed} place ${p.index}`).toBe(big ? 4 * slot : 2 * slot);
        expect(p.start % slot, `seed ${seed} place ${p.index} start`).toBe(0);
        // (its kinds of country one to a stretch of its own)
        const region = BIOMES[p.region];
        expect(region.id.startsWith('earth11:'), region.id).toBe(true);
      }
    }
  });

  it('a gate at every change of belt and nowhere else; its border the gate\'s own length', () => {
    const kinds = new Map<string, number>();
    for (const seed of SEEDS) {
      const w = laid(seed);
      const ps = w.earth!.pieces;
      for (let c = 1; c < ps.length && ps[c].start <= KM * 1000; c++) {
        const here = ps[c].scene!.place;
        const before = ps[c - 1].scene!.place;
        const g = w.gates.at(c);
        const changes = here.belt !== before.belt || (here.belt === 0 && here.gate === true);
        expect(g !== null, `seed ${seed} chapter ${c}`).toBe(changes);
        if (!g) {
          expect(ps[c].border, `seed ${seed} chapter ${c} within its belt`).toBeGreaterThanOrEqual(800);
          continue;
        }
        expect(g.s).toBe(ps[c].start);
        const soft = THEME[here.theme!].kind === 'green' && THEME[before.theme!].kind === 'green' && here.belt !== before.belt;
        expect(!!here.soft, `seed ${seed} chapter ${c}`).toBe(soft);
        expect(ps[c].border).toBe(soft ? GATE_SOFT_M : GATE_BLEND_M);
        // (a bridge only between two green countries)
        if (g.kind === 'bridge') expect(soft).toBe(true);
        kinds.set(g.kind, (kinds.get(g.kind) ?? 0) + 1);
      }
    }
    console.log(`gates of ${SEEDS.length} journeys × ${KM} km: ${[...kinds].map(([k, n]) => `${k} ${n}`).join(', ')}`);
    expect(kinds.get('tunnel') ?? 0).toBeGreaterThan(0);
    expect(kinds.get('pass') ?? 0).toBeGreaterThan(0);
  });

  it('a tunnel\'s portals stand where its ridge is GATE_PORTAL over the road; the ridge is land, the road goes through at its own height', () => {
    const st = new SpineSample();
    let tunnels = 0;
    for (const seed of SEEDS) {
      const w = laid(seed);
      const ps = w.earth!.pieces;
      for (let c = 1; c < ps.length && ps[c].start <= KM * 1000; c++) {
        const g = w.gates.at(c);
        if (!g || g.kind !== 'tunnel') continue;
        tunnels++;
        expect(g.s1 - g.s0, `seed ${seed} gate ${c} length`).toBeGreaterThanOrEqual(80);
        expect(g.s1 - g.s0, `seed ${seed} gate ${c} length`).toBeLessThanOrEqual(330);
        expect(g.s0).toBeLessThan(g.s);
        expect(g.s1).toBeGreaterThan(g.s);
        // (between its portals the ridge stands over the road; a few metres outside either it does not)
        for (const s of [g.s0, g.s, g.s1]) {
          w.spine.at(s, st);
          expect(ridgeAt(g, st.x, st.z), `seed ${seed} gate ${c} at ${s}`).toBeGreaterThanOrEqual(GATE_PORTAL - 1e-6);
        }
        for (const s of [g.s0 - 4, g.s1 + 4]) {
          w.spine.at(s, st);
          expect(ridgeAt(g, st.x, st.z)).toBeLessThan(GATE_PORTAL + 3);
        }
        // (the gallery it is drawn and held as)
        const gal = w.galleries.near(g.s);
        expect(gal?.gate, `seed ${seed} gate ${c}`).toBe(g);
        expect(gal!.kind).toBe('tunnel');
        // (the road is the road's: at the crest the wheels are on it, the land beside it far above)
        w.spine.at(g.s, st);
        expect(Math.abs(w.heightAt(st.x, st.z) - st.y)).toBeLessThan(0.5);
        const sn = Math.sin(st.phi);
        const cs = Math.cos(st.phi);
        expect(w.heightAt(st.x - sn * 60, st.z + cs * 60) - st.y).toBeGreaterThan(20);
        // (… and under its vault the land keeps off the road as far as its walls stand)
        expect(w.heightAt(st.x - sn * 6, st.z + cs * 6) - st.y).toBeLessThan(1);
        // (nothing built on a gate's ridge)
        for (let k = g.slot - 1; k <= g.slot; k++) for (const site of w.sites.sitesOf(k)) expect(Math.abs(site.s - g.s), `seed ${seed} gate ${c} site`).toBeGreaterThan(g.top + g.flank);
      }
    }
    expect(tunnels).toBeGreaterThan(3);
  });

  it('the road as level as its places were drawn: half of it under two in a hundred, little of it over six', () => {
    const st = new SpineSample();
    for (const seed of SEEDS) {
      const w = laid(seed);
      let level = 0;
      let steep = 0;
      let n = 0;
      for (let s = 100; s <= KM * 1000; s += 100) {
        w.spine.at(s, st);
        const g = Math.abs(st.grade);
        if (g < 0.02) level++;
        if (g > 0.06) steep++;
        n++;
      }
      console.log(`seed ${seed}: level ${(100 * level / n).toFixed(0)}%, steeper than 6 in a hundred ${(100 * steep / n).toFixed(1)}%`);
      expect(level / n, `seed ${seed} level`).toBeGreaterThanOrEqual(0.5);
      expect(steep / n, `seed ${seed} steep`).toBeLessThanOrEqual(0.06);
    }
  });

  it('under the new game\'s clear sky the first kilometres\' warmth is in bounds, as under any weather', () => {
    const alpine = BIOMES.findIndex((b) => b.id === 'alpine');
    const out = new WeatherState();
    for (const version of [10, 11]) {
      const ws = new WeatherSystem(5, { slow: true, worldVersion: version });
      ws.force = 'clear';
      ws.targets(1000, 14, 1, alpine, alpine, 0, out, null, 1, 500);
      // (version 10 as it was: a held sky takes the country's own warmth; version 11: within the first 4 km no colder than 10 °C)
      if (version === 11) expect(out.temp).toBeGreaterThanOrEqual(10);
      else expect(out.temp).toBeLessThan(10);
      ws.targets(1000, 14, 1, alpine, alpine, 0, out, null, 1, 40000);
      expect(out.temp).toBeLessThan(10);
    }
  });
});
