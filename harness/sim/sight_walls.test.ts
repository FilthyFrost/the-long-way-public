/**
 * What shuts off the line of sight (core/world/solids.ts shutsSight): a building's walls and shut doors do; a
 * place's furniture does not, however tall — the wardrobe and the kitchen cupboard that stood open and could
 * neither be shut nor emptied (the playtest of 2026-12-03) were taken for walls by their size alone.
 * And where the plan's finds go (core/modcar/loot.ts boxesOfFinds): from a world of version 10 on, no bulky part
 * of a car into a home's cupboard or wardrobe while the place has a crate or a barrel.
 */
import { describe, expect, it } from 'vitest';
import { boxesOfFinds, lootRules, planBoxes } from '../../src/core/modcar/loot';
import { shutsSight, Solid } from '../../src/core/world/solids';

const solid = (wide: number, deep: number, tall: number, tag: string, floor = false): Solid => new Solid().set(0, 0, wide / 2, deep / 2, 0, 0, tall, floor, tag);

describe('what shuts off the line of sight', () => {
  it('a house wall, a shut door and a prefab wall do', () => {
    expect(shutsSight(solid(8.6, 0.24, 3.2, 'site2p:building'))).toBe(true);
    expect(shutsSight(solid(1.4, 0.12, 2.1, 'site2p:door'))).toBe(true);
    expect(shutsSight(solid(2.4, 0.15, 2.82, 'site9p:prefab'))).toBe(true);
    expect(shutsSight(solid(6, 1.5, 3, 'site9p:wallrun'))).toBe(true);
  });

  it('a wardrobe and a kitchen cupboard do not, standing on a raised floor or not', () => {
    // (as measured in the game: the wardrobe 1.4 × 0.6 × 2.3 m, the cupboard 1.8 × 0.5 × 2.2 m, each with the 0.3 m its floor is raised by)
    expect(shutsSight(solid(1.4, 0.6, 2.3, 'site2p:wardrobe'))).toBe(false);
    expect(shutsSight(solid(1.8, 0.5, 2.2, 'site2p:cupboard'))).toBe(false);
    expect(shutsSight(solid(1.6, 0.5, 2.2, 'site41p:cupboard'))).toBe(false);
    expect(shutsSight(solid(2.4, 0.5, 2.1, 'site2q:shelf'))).toBe(false);
    expect(shutsSight(solid(0.9, 0.7, 2.0, 'site2q:icebox'))).toBe(false);
  });

  it('what is narrow, low, round or a floor never does, whatever it is', () => {
    expect(shutsSight(solid(1.2, 0.24, 3.2, 'site2p:building'))).toBe(false);
    expect(shutsSight(solid(8.6, 0.24, 1.9, 'site2p:building'))).toBe(false);
    expect(shutsSight(solid(8.6, 6.6, 3.2, 'site2p:building', true))).toBe(false);
    expect(shutsSight(new Solid().set(0, 0, 1.5, 0, 0, 0, 12, false, 'site7p:lighthouse'))).toBe(false);
  });

  it('a solid that is no place’s is judged by its size, as it was', () => {
    expect(shutsSight(solid(15, 0.3, 3.4, 'garage'))).toBe(true);
    expect(shutsSight(solid(30, 0.44, 2.2, 'road:wall'))).toBe(true);
    expect(shutsSight(solid(1.0, 0.3, 3.4, 'garage'))).toBe(false);
  });
});

describe('where a place’s planned car parts go', () => {
  const house = { s: 2725, kind: 'house', containers: [{ kind: 'cupboard', seed: 11 }, { kind: 'wardrobe', seed: 12 }, { kind: 'toolbox', seed: 13 }, { kind: 'barrel', seed: 14 }] } as const;
  const finds = [{ thing: { part: 'door_stock' } }, { thing: { part: 'hood_stock' } }, { thing: { part: 'trunk_stock' } }, { thing: { part: 'radio_tape' } }];
  const kindsOf = (version: number, site: typeof house | { s: number; kind: string; containers: readonly { kind: string; seed: number }[] }): string[] => {
    const boxes = planBoxes(site as never);
    return boxesOfFinds(site as never, finds, lootRules(version)).map((i) => (boxes[i] as { kind: string }).kind);
  };

  it('version 10: a door, a bonnet and a boot lid go to the barrel outside, not into the wardrobe', () => {
    const into = kindsOf(10, house);
    expect(into.slice(0, 3).every((k) => k !== 'wardrobe' && k !== 'cupboard' && k !== 'toolbox')).toBe(true);
    // (a small part may still be found in a cupboard)
    expect(['cupboard', 'wardrobe', 'barrel']).toContain(into[3]);
  });

  it('a home with nothing but its furniture keeps them (they are not lost)', () => {
    const bare = { s: 2725, kind: 'house', containers: [{ kind: 'cupboard', seed: 11 }, { kind: 'wardrobe', seed: 12 }] };
    const into = kindsOf(10, bare);
    expect(into).toHaveLength(4);
    expect(into.every((k) => k === 'cupboard' || k === 'wardrobe')).toBe(true);
  });

  it('worlds before version 10 deal as they always did', () => {
    const boxes = planBoxes(house as never);
    const v9 = boxesOfFinds(house as never, finds, lootRules(9)).map((i) => (boxes[i] as { kind: string }).kind);
    expect(v9.slice(0, 3).some((k) => k === 'wardrobe' || k === 'cupboard')).toBe(true);
  });
});
