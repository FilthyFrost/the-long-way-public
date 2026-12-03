/**
 * The forage plants' second look ("as the garden's crops are drawn": the play-test of 2026-12-03) — three samples,
 * off until approved (src/game/modcar/v3/forage/view/gardenSlots.ts, gardenPlans.ts) — and the roadside band thinned.
 */
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { FORAGE_KINDS } from '../../src/core/v3/forage/kinds';
import { ROADSIDE_SHARE } from '../../src/core/world/floraForage';
import { evalFruitSlot, type FruitSlotPose } from '../../src/game/modcar/v3/forage/view/families';
import { gardenPlants } from '../../src/game/modcar/v3/forage/view/gardenPlans';
import { BRAMBLE_BERRIES, CHILI_PODS, DANDELION_HEADS, FORAGE_LOOK, GARDEN_PIECE, GARDEN_SAMPLE_KINDS, gardenScale, isGardenSample } from '../../src/game/modcar/v3/forage/view/gardenSlots';

const pose = (kindId: string, slot: number, size = 1, total = 4): FruitSlotPose => ({ kindId, layer: kindId === 'wild_berry' ? 'shrub' : 'ground', on: true, plantAcross: 1.2, plantUp: 0.9, size, total, slot, x: 0, y: 0, z: 0, cy: 0, yaw: 0, across: 0, up: 0 });

afterEach(() => {
  FORAGE_LOOK.garden = false;
});

describe('forage: the garden look (samples)', () => {
  it('is off until it is asked for: every kind drawn and aimed at as it was', () => {
    expect(FORAGE_LOOK.garden).toBe(false);
    for (const k of FORAGE_KINDS) expect(isGardenSample(k.id), k.id).toBe(false);
    const was = evalFruitSlot(pose('chili', 1));
    const [x, y, z, across] = [was.x, was.y, was.z, was.across];
    FORAGE_LOOK.garden = true;
    const now = evalFruitSlot(pose('chili', 1));
    expect([now.x, now.y, now.z, now.across]).not.toEqual([x, y, z, across]);
    FORAGE_LOOK.garden = false;
    const again = evalFruitSlot(pose('chili', 1));
    expect([again.x, again.y, again.z, again.across]).toEqual([x, y, z, across]);
  });

  it('on: three kinds have a sample; a piece is aimed at where its plan hangs it, scaled with its plant, near life size', () => {
    FORAGE_LOOK.garden = true;
    expect(FORAGE_KINDS.filter((k) => isGardenSample(k.id)).map((k) => k.id).sort()).toEqual([...GARDEN_SAMPLE_KINDS].sort());
    for (const [kind, slots] of [['dandelion', DANDELION_HEADS], ['chili', CHILI_PODS], ['wild_berry', BRAMBLE_BERRIES]] as const) {
      for (const size of [0.6, 1, 1.5]) {
        const sz = gardenScale(size);
        expect(sz).toBeGreaterThanOrEqual(0.85);
        expect(sz).toBeLessThanOrEqual(1.2);
        for (let s = 0; s < 4; s++) {
          const q = evalFruitSlot(pose(kind, s, size));
          expect(q.x).toBeCloseTo(slots[s].x * sz, 9);
          expect(q.y).toBeCloseTo(slots[s].y * sz, 9);
          expect(q.z).toBeCloseTo(slots[s].z * sz, 9);
          expect(q.across).toBeCloseTo(GARDEN_PIECE[kind] * sz, 9);
          // (within arm's reach of the plant's foot, and off the ground)
          expect(Math.hypot(q.x, q.z)).toBeLessThan(1);
          expect(q.y).toBeGreaterThan(0.15);
          expect(q.y).toBeLessThan(0.75);
        }
      }
    }
    // (a kind without a sample is where it was)
    const berry = evalFruitSlot(pose('rose_hip', 0));
    FORAGE_LOOK.garden = false;
    const berryOff = evalFruitSlot(pose('rose_hip', 0));
    expect([berry.x, berry.y, berry.z]).toEqual([berryOff.x, berryOff.y, berryOff.z]);
  });

  it('the samples are the toolkit\'s plants, within a shrub\'s budget, a little over life size', () => {
    const p = gardenPlants();
    const tris = (g: THREE.BufferGeometry): number => (g.index ? g.index.count : g.getAttribute('position').count) / 3;
    const box = (g: THREE.BufferGeometry): THREE.Vector3 => {
      g.computeBoundingBox();
      return g.boundingBox!.getSize(new THREE.Vector3());
    };
    for (const [name, plant, most, high, wide] of [
      ['dandelion', p.dandelion, 700, 0.62, 0.6],
      ['dandelion head', p.head, 80, 0.08, 0.16],
      ['chili', p.chili, 950, 0.7, 0.55],
      ['bramble', p.wild_berry, 1600, 1.4, 1.9],
    ] as const) {
      expect(tris(plant.geometry), name).toBeGreaterThan(20);
      expect(tris(plant.geometry), name).toBeLessThanOrEqual(most);
      const s = box(plant.geometry);
      expect(s.y, `${name} high`).toBeLessThanOrEqual(high);
      expect(Math.max(s.x, s.z), `${name} wide`).toBeLessThanOrEqual(wide);
      // (painted by the crowns' material: its attributes, the toolkit's)
      for (const a of ['position', 'normal', 'uv', 'aCrown', 'aPart']) expect(plant.geometry.getAttribute(a), `${name} ${a}`).toBeTruthy();
    }
  });

  it('the roadside band of a journey\'s places carries two fifths of the forage plants it did', () => {
    expect(ROADSIDE_SHARE).toBe(0.4);
  });
});
