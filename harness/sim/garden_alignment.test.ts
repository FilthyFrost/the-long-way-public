/**
 * 11-Crop Growing System Alignment, 4-stage lifecycle, seed-saving loop, and legacy save migration test
 * (cooking_and_buffs_plan.md §4.4).
 */
import { describe, expect, it } from 'vitest';
import '../../src/game/modcar/v3/kitchen/index';
import '../../src/game/modcar/v3/nd-garden/index';
import { cleanItem, itemDef, itemModelOf, newItem } from '../../src/core/modcar/items';
import { BOARD } from '../../src/core/v3/kitchen/items';
import { boardLack, boardPut } from '../../src/core/v3/kitchen/kit';
import { FOOD_LOOK } from '../../src/core/v3/kitchen/looks';
import { FOOD } from '../../src/core/v3/kitchen/pantry';
import { CROP_IDS, CROP_INFO, ND_FRUIT, ND_PLANTER, ND_POT, ND_SEEDS, RETIRED_CROPS } from '../../src/core/v3/nd/items';
import { cropOfFruit, cropOfSeeds, fruitsLeft, growSOf, pick, POT, potOf, potStep, sow, stageOf, water } from '../../src/core/v3/nd/plants';

describe('11-crop garden alignment & lifecycle', () => {
  it('aligns 100% with all 11 plant-based golden ingredients including new lemon & rice', () => {
    expect(CROP_IDS).toEqual(['tomato', 'potato', 'onion', 'cabbage', 'lettuce', 'garlic', 'chili', 'apple', 'watermelon', 'lemon', 'rice']);
    for (const id of CROP_IDS) {
      expect(FOOD[id], `golden ingredient ${id}`).toBeDefined();
      expect(itemDef(ND_SEEDS[id]).cat).toBe('garden');
      expect(itemDef(ND_FRUIT[id]).cat).toBe('ingredient');
      expect(cropOfSeeds(ND_SEEDS[id])).toBe(id);
      expect(cropOfFruit(ND_FRUIT[id])).toBe(id);
      // Every seed packet resolves to its own custom illustrated virtual model
      expect(itemModelOf(newItem(ND_SEEDS[id]))).toBe(`seed_pkt:${id}`);
    }
  });

  it('grows all 11 crops cleanly through Stage 0 -> 4 at v8 FIX-7b pace (1500-2100 s, regrow 25%, all 11 strictly net water negative)', () => {
    for (const id of CROP_IDS) {
      const pot = newItem(ND_POT);
      expect(sow(pot, id)).toBe(true);
      expect(stageOf(pot)).toBe(0);
      water(pot, POT.holds);
      const total = growSOf(id);
      expect(total).toBeGreaterThanOrEqual(1500);
      expect(total).toBeLessThanOrEqual(2100);

      // Step through all stages
      const stages = new Set<number>([stageOf(pot)]);
      for (let t = 0; t <= total + 60 && stageOf(pot) < 4; t += 60) {
        water(pot, POT.holds);
        potStep(pot, 60, 1);
        stages.add(stageOf(pot));
      }
      expect(stages.has(0)).toBe(true);
      expect(stages.has(2)).toBe(true);
      expect(stages.has(4)).toBe(true);
      expect(fruitsLeft(pot).length).toBe(CROP_INFO[id].bears);

      // Verify strict net water negativity on re-harvest (1 L soil = 100 player water)
      const reharvestWaterCost = ((1 - POT.again) * total / POT.lastsS) * 100;
      const harvestWaterGain = CROP_INFO[id].bears * (itemDef(ND_FRUIT[id]).eat?.water ?? 0);
      expect(harvestWaterGain, `crop ${id} must be strictly net water negative`).toBeLessThan(reharvestWaterCost);

      // Round 4 (#1): single-harvest crop — picking the last fruit uproots the plant cleanly while retaining soil water
      const waterBefore = potOf(pot).water ?? 0;
      for (const idx of [...fruitsLeft(pot)]) {
        expect(pick(pot, idx)).toBe(ND_FRUIT[id]);
      }
      expect(potOf(pot).crop).toBeUndefined();
      expect(potOf(pot).water).toBeCloseTo(waterBefore, 4);
      expect(stageOf(pot)).toBe(-1);
    }
  });

  it('board accepts choppable golden crops only (no seed-saving extraction on non-choppable rice — Round 4 #1)', () => {
    for (const id of CROP_IDS) {
      const board = newItem(BOARD);
      if (FOOD_LOOK[id]?.chop) {
        expect(boardLack(board, { id }), id).toBeNull();
        expect(boardPut(board, { id }), id).toBe(true);
      } else {
        expect(boardLack(board, { id }), id).toBe('nocut');
        expect(boardPut(board, { id }), id).toBe(false);
      }
    }
  });

  it('cleanly migrates all 8 retired legacy seed packets and planted pots from old saves', () => {
    expect(Object.keys(RETIRED_CROPS).length).toBe(8);
    for (const [oldCrop, targetCrop] of Object.entries(RETIRED_CROPS)) {
      const migratedSeed = cleanItem({ uid: `s_${oldCrop}`, item: `nd_seeds_${oldCrop}` }, { unknown: 0 });
      expect(migratedSeed?.item, oldCrop).toBe(`nd_seeds_${targetCrop}`);

      const oldPot = newItem(ND_POT, { state: { pot: { crop: oldCrop as never, grown: 100, water: 0.5 } } });
      expect(potOf(oldPot).crop).toBe(targetCrop);
      expect(stageOf(oldPot)).toBeGreaterThanOrEqual(0);
    }

    // Also test 3-bed planter with retired crops
    const planter = newItem(ND_PLANTER, {
      state: {
        pot: { crop: 'strawberry' as never, grown: 180 },
        beds: [
          { crop: 'carrot' as never, grown: 90 },
          { crop: 'cucumber' as never, grown: 90 },
        ],
      },
    });
    expect(potOf(planter, 0).crop).toBe('apple');
    expect(potOf(planter, 1).crop).toBe('potato');
    expect(potOf(planter, 2).crop).toBe('lettuce');
  });
});
