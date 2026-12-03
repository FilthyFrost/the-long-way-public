/**
 * The second weathering sample (`?weathering=v2`, src/game/scene/wallStains.ts): stains drawn on a kit building's
 * walls and floors in place of the first sample's boxes of paint — off until approved, as every sample is.
 */
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import '../../src/core/v3/nd/cards';
import type { Site, SiteObject } from '../../src/core/world/sites';
import { World } from '../../src/core/world/terrain';
import { BUILDING_WEATHERING, activeBuildingWeatheringMode, isWeatheringV2, setBuildingWeatheringMode, siteSlices } from '../../src/game/scene/siteBuild';
import { STAIN_BLOT, STAIN_DAMP, STAIN_LEAK, STAIN_STREAK, StainBuilder } from '../../src/game/scene/wallStains';

/** the first place of a kind with a building of the kit's, along a world's first kilometres */
function placeOf(w: World, kind: string): Site {
  for (let k = 1; k < 400; k++) {
    for (const s of w.sites.sitesOf(k)) if (s.kind === kind && !s.prefab && s.objects.some((o) => o.kind === 'building' && o.b)) return s;
  }
  throw new Error(`no ${kind} with a building in 500 km`);
}

/** a place's geometry as the scene builds it when the kit draws its buildings (they are skipped: only what is laid on them is made here) */
function built(w: World, site: Site): THREE.BufferGeometry {
  const skip = (o: SiteObject): boolean => o.kind === 'building';
  const it = siteSlices(site, skip, (x, z) => w.heightAt(x, z));
  for (;;) {
    const r = it.next();
    if (r.done) return r.value;
  }
}

const tris = (g: THREE.BufferGeometry): number => g.getAttribute('position').count / 3;

afterEach(() => {
  setBuildingWeatheringMode(null);
  BUILDING_WEATHERING.mode = 'off';
});

describe('weathering: the second sample (stains on the walls themselves)', () => {
  it('is off until asked for, as the first is: a place is built with nothing laid on its walls', () => {
    expect(activeBuildingWeatheringMode()).toBe('off');
    expect(isWeatheringV2()).toBe(false);
    const w = new World(474652, { worldVersion: 10 });
    for (const kind of ['house', 'garage']) {
      const g = built(w, placeOf(w, kind));
      expect(g.userData.stains, kind).toBeUndefined();
    }
  });

  it('on: a house and a garage carry stains of every kind and none of the first sample\'s boxes', () => {
    const w = new World(474652, { worldVersion: 10 });
    for (const kind of ['house', 'garage']) {
      const site = placeOf(w, kind);
      const bare = tris(built(w, site));
      setBuildingWeatheringMode('sample');
      const boxed = tris(built(w, site));
      setBuildingWeatheringMode('v2');
      expect(isWeatheringV2()).toBe(true);
      const g = built(w, site);
      const stains = g.userData.stains as THREE.BufferGeometry;
      setBuildingWeatheringMode(null);
      BUILDING_WEATHERING.mode = 'off';
      // (the first sample: some hundred boxes of twelve triangles each on a building; the second: its debris only)
      expect(boxed - bare, `${kind}: the first sample's boxes`).toBeGreaterThan(600);
      expect(tris(g) - bare, `${kind}: the second sample's things`).toBeLessThan((boxed - bare) * 0.45);
      expect(tris(g) - bare, `${kind}: the second sample's things`).toBeGreaterThan(40);
      expect(stains, kind).toBeTruthy();
      const st = stains.getAttribute('aStain');
      const box = stains.getAttribute('aBox');
      expect(st.count % 6).toBe(0);
      expect(st.count / 6, `${kind}: stains`).toBeGreaterThanOrEqual(10);
      const kinds = new Set<number>();
      for (let i = 0; i < st.count; i += 6) {
        kinds.add(st.getZ(i));
        // (a stain's rectangle: a hand to a wall's length wide, never a speck, its depth 0 … 1)
        expect(box.getX(i)).toBeGreaterThan(0.02);
        expect(box.getX(i)).toBeLessThan(30);
        expect(box.getY(i)).toBeGreaterThan(0.02);
        expect(box.getY(i)).toBeLessThan(8);
        expect(box.getZ(i)).toBeGreaterThan(0);
        expect(box.getZ(i)).toBeLessThanOrEqual(1);
      }
      expect(kinds.has(STAIN_DAMP), `${kind}: damp`).toBe(true);
      expect(kinds.has(STAIN_BLOT), `${kind}: a blot on its floor`).toBe(true);
      expect(kinds.has(STAIN_STREAK) || kinds.has(STAIN_LEAK), `${kind}: a streak or a leak`).toBe(true);
      // (every stain within the place: laid on its buildings, not flung about)
      stains.computeBoundingBox();
      const size = stains.boundingBox!.getSize(new THREE.Vector3());
      expect(Math.max(size.x, size.z)).toBeLessThan(80);
      expect(size.y).toBeLessThan(12);
    }
  });

  it('a stain is a rectangle on its surface, facing out of it, in the frame it is laid in', () => {
    const s = new StainBuilder();
    expect(s.empty).toBe(true);
    // on a wall's inner face (+z), then on a floor (+y), the second in a frame turned a quarter about y and moved
    s.quad(null, 1, 0.5, 0.12, 1, 0, 0, 0, 1, 0, 2, 0.8, STAIN_DAMP, 3, 0x808080, 0.9, 1);
    const m = new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(10, 2, -4);
    s.quad(m.toArray(), -1, 0.03, 1, 1, 0, 0, 0, 0, -1, 2, 2, STAIN_BLOT, 5, 0x404040, 0.5);
    s.quad(null, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0.001, 1, STAIN_LEAK, 0, 0xffffff, 1);
    expect(s.count).toBe(2);
    const g = s.build();
    const pos = g.getAttribute('position');
    const nrm = g.getAttribute('normal');
    expect(pos.count).toBe(12);
    expect([nrm.getX(0), nrm.getY(0), nrm.getZ(0)].map((v) => Math.round(v))).toEqual([0, 0, 1]);
    expect([nrm.getX(6), nrm.getY(6), nrm.getZ(6)].map((v) => Math.round(v))).toEqual([0, 1, 0]);
    // (the wall's: from (1, 0.5) to (3, 1.3) at z 0.12)
    g.computeBoundingBox();
    expect(pos.getX(0)).toBeCloseTo(1, 6);
    expect(pos.getY(2)).toBeCloseTo(1.3, 6);
    expect(pos.getZ(2)).toBeCloseTo(0.12, 6);
    // (the floor's, in its frame: flat at y 2.03)
    for (let i = 6; i < 12; i++) expect(pos.getY(i)).toBeCloseTo(2.03, 6);
  });
});
