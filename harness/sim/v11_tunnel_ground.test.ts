/**
 * World version 11, a gate's tunnel (core/world/gates.ts; scene/galleryBuild.ts; scene/worldBuild.ts meadowSample):
 * nothing grows under it — the meadow's blades keep out as the plants do — and the ridge's ground over its cut is the
 * land's own ground: a mesh with the land's paint attributes, taken from the land either side of the cut, drawn with
 * the land's material. (It was two flat ground tones laid in squares: a chequered patch on the hillside.)
 */
import { describe, expect, it } from 'vitest';
// (a world of version 6 on lays Nomad Drive's buildings: their cards registered first)
import '../../src/core/v3/nd/cards';
import { SpineSample } from '../../src/core/world/spine';
import { World } from '../../src/core/world/terrain';
import { buildGallery } from '../../src/game/scene/galleryBuild';
import { MeadowSample, meadowSample } from '../../src/game/scene/worldBuild';

const SEEDS = [474652, 20261113, 777];
const KM = 60;

function laid(seed: number): World {
  const w = new World(seed, { worldVersion: 11 });
  const j = w.earth!;
  while ((j.pieces[j.pieces.length - 1]?.end ?? 0) < KM * 1000) j.chapter(j.chapters.length);
  return w;
}

function tunnels(w: World): ReturnType<World['gates']['at']>[] {
  const out = [];
  const ps = w.earth!.pieces;
  for (let c = 1; c < ps.length && ps[c].start <= KM * 1000; c++) {
    const g = w.gates.at(c);
    if (g && g.kind === 'tunnel') out.push(g);
  }
  return out;
}

describe('world version 11: the ground of a gate\'s tunnel', () => {
  it('no grass stands under a tunnel, from the road out past its walls; outside its mouths the meadow is the land\'s again', () => {
    const st = new SpineSample();
    const ms = new MeadowSample();
    let inside = 0;
    let grown = 0;
    for (const seed of SEEDS) {
      const w = laid(seed);
      for (const g of tunnels(w)) {
        for (const s of [g!.s0 + 6, (g!.s0 + g!.s) / 2, g!.s, (g!.s + g!.s1) / 2, g!.s1 - 6]) {
          w.spine.at(s, st);
          for (const d of [-30, -12, -6, 6, 12, 30]) {
            meadowSample(w, st.x - Math.sin(st.phi) * d, st.z + Math.cos(st.phi) * d, ms);
            expect(ms.bare, `seed ${seed} tunnel at ${Math.round(g!.s)}: s ${Math.round(s)} d ${d}`).toBe(1);
            inside++;
          }
        }
        // (outside the mouths nothing is forced: where the country has a meadow at all, it stands)
        for (const s of [g!.s0 - 40, g!.s1 + 40]) {
          w.spine.at(s, st);
          for (const d of [-20, 20]) {
            meadowSample(w, st.x - Math.sin(st.phi) * d, st.z + Math.cos(st.phi) * d, ms);
            if (!ms.bare) grown++;
          }
        }
      }
    }
    expect(inside).toBeGreaterThan(100);
    expect(grown).toBeGreaterThan(10);
  });

  it('the ridge over a tunnel is the land\'s own ground: its paint from the land either side, its faces to the sky', () => {
    let seen = 0;
    for (const seed of SEEDS) {
      const w = laid(seed);
      for (const g of tunnels(w)) {
        const gal = w.galleries.near(g!.s)!;
        const gm = buildGallery(w, gal);
        expect(gm.lid, `seed ${seed} tunnel at ${Math.round(g!.s)}`).not.toBeNull();
        const lid = gm.lid!;
        const pos = lid.getAttribute('position');
        const nrm = lid.getAttribute('normal');
        const bw = lid.getAttribute('aBiomeW');
        const gd = lid.getAttribute('aGround');
        const n = pos.count;
        for (const name of ['aLift', 'aCover', 'aAlt']) expect(lid.getAttribute(name)?.count, name).toBe(n);
        expect(n).toBeGreaterThan(200);
        for (let v = 0; v < n; v++) {
          // (a palette's share each, all of it; never the road's verge — the land beyond the cut; no number missing)
          expect(bw.getX(v) + bw.getY(v) + bw.getZ(v) + bw.getW(v)).toBeCloseTo(1, 4);
          expect(gd.getX(v)).toBeGreaterThan(40);
          expect(nrm.getY(v)).toBeGreaterThan(0);
          expect(Number.isFinite(pos.getY(v)) && Number.isFinite(gd.getY(v)) && Number.isFinite(gd.getZ(v))).toBe(true);
        }
        // (every face wound to the sky: the land's material draws one side)
        const idx = lid.getIndex()!;
        for (let k = 0; k < idx.count; k += 3) {
          const a = idx.getX(k);
          const b = idx.getX(k + 1);
          const c = idx.getX(k + 2);
          const ux = pos.getX(b) - pos.getX(a);
          const uz = pos.getZ(b) - pos.getZ(a);
          const vx = pos.getX(c) - pos.getX(a);
          const vz = pos.getZ(c) - pos.getZ(a);
          expect(uz * vx - ux * vz, `seed ${seed} tunnel at ${Math.round(g!.s)} face ${k / 3}`).toBeGreaterThan(0);
        }
        // (painted with the palettes of the chapters it lies in: the gate's own two)
        expect(gm.lidChapter).toBeGreaterThanOrEqual(g!.chapter - 2);
        expect(gm.lidChapter).toBeLessThanOrEqual(g!.chapter);
        seen++;
      }
    }
    expect(seen).toBeGreaterThan(6);
  });
});
