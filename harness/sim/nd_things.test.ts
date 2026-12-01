// The ND things' rules (docs/ND/PLAN.md, core/v3/nd): their rows go into the catalogue whole; the camera's prints, the
// coffee machine's brew and pour, the plant pot's growth on its water and its harvest, the grinder's battery — at
// Nomad Drive's numbers.
import { describe, expect, it } from 'vitest';
import { itemCatalogueProblems, itemDef, newItem } from '../../src/core/modcar/items';
import { CAMERA, filmOf, loadFilm, useFilm, zoomAt, ejected, developed } from '../../src/core/v3/nd/camera';
import { coffeeLack, coffeeMissingList, coffeeOf, coffeeStep, ND_COFFEE, pourBag, putCup, startBrew, takeCup, takesBag } from '../../src/core/v3/nd/coffee';
import { biteAt, drainGrinder, GRINDER, grinderBroken, grinderDurability, maxRunSecOf, runLeft } from '../../src/core/v3/nd/grinder';
import { CROP_IDS, CROP_INFO, ND_CAMERA, ND_COFFEE_MACHINE, ND_FRIDGE, ND_FRUIT, ND_GRINDER, ND_MUG, ND_POT, ND_SEEDS, registerNdItems } from '../../src/core/v3/nd/items';
import { cropOfSeeds, CROPS, fruitsLeft, grownOf, growSOf, pick, POT, potOf, potStep, sow, stageOf, uproot, waitsFor, water } from '../../src/core/v3/nd/plants';
import { FOOD } from '../../src/core/v3/kitchen/pantry';

registerNdItems();

describe('ND things', () => {
  it('are in the catalogue, whole, once', () => {
    registerNdItems();
    expect(itemDef(ND_CAMERA).name.zh).toBe('拍立得相机');
    expect(itemDef(ND_FRIDGE).holds?.decay).toBe(0.12);
    expect(itemDef(ND_SEEDS.apple).model).toBe('nd_seed_packet');
    expect(itemCatalogueProblems()).toEqual([]);
  });

  it('a camera has ten prints, a box of film ten more; its zoom goes to four times', () => {
    const cam = newItem(ND_CAMERA);
    expect(filmOf(cam)).toBe(CAMERA.films);
    for (let i = 0; i < CAMERA.films; i++) expect(useFilm(cam)).toBe(true);
    expect(useFilm(cam)).toBe(false);
    expect(loadFilm(cam)).toBe(CAMERA.pack);
    expect(zoomAt(0)).toBe(1);
    expect(zoomAt(1)).toBe(4);
    expect(zoomAt(0.5)).toBeCloseTo(2, 6);
    expect(ejected(0)).toBe(0);
    expect(ejected(CAMERA.ejectS)).toBe(1);
    expect(developed(6)).toBeCloseTo(0.5, 6);
  });

  it('the coffee machine: a bag (no lid to work: it opens as one looks), a mug, the switch (waterless); 7.5 s, then it runs in at 0.5 L/s', () => {
    const m = newItem(ND_COFFEE_MACHINE);
    const mug = newItem(ND_MUG);
    expect(coffeeMissingList(m, false)).toEqual(['coffee', 'cup', 'power']);
    expect(coffeeLack(m)).toBe('coffee');
    expect(takesBag(m)).toBe(true);
    expect(pourBag(m)).toBe(true);
    expect(pourBag(m)).toBe(false); // (the hopper is full)
    expect(coffeeMissingList(m)).toEqual(['cup']);
    expect(coffeeLack(m)).toBe('cup');
    expect(putCup(m, mug)).toBe(true);
    expect(coffeeMissingList(m)).toEqual([]);
    expect(coffeeLack(m)).toBe('');
    expect(startBrew(m)).toBe(true);
    // takeCup() is strictly blocked during BOTH brew and pour phases
    expect(takeCup(m)).toBeNull();
    let t = 0;
    let done = false;
    let ranAt = -1;
    let checkedPourGuard = false;
    while (!done && t < 20) {
      const r = coffeeStep(m, 0.05);
      t += 0.05;
      if (r.ran > 0 && ranAt < 0) ranAt = t;
      if (coffeeOf(m).pour !== undefined) {
        expect(takeCup(m)).toBeNull();
        checkedPourGuard = true;
      }
      done = r.done;
    }
    expect(checkedPourGuard).toBe(true);
    expect(ranAt).toBeGreaterThan(ND_COFFEE.brewS - 0.06);
    expect(ranAt).toBeLessThan(ND_COFFEE.brewS + 0.11);
    // the mug full (0.35 L), 0.7 s of flow, the hopper still good for 0.65 L
    expect(mug.litres).toBeCloseTo(0.35, 4);
    expect(t).toBeCloseTo(ND_COFFEE.brewS + 0.35 / ND_COFFEE.flow, 1);
    expect(coffeeOf(m).fill).toBeCloseTo(0.65, 4);
    expect(coffeeMissingList(m)).toEqual(['full']);
    expect(coffeeLack(m)).toBe('full');
    expect(takeCup(m)).toBe(mug);
    expect(coffeeLack(m)).toBe('cup');
    // (a bag tops a hopper that is not full up to full again)
    expect(takesBag(m)).toBe(true);
    expect(pourBag(m)).toBe(true);
    expect(coffeeOf(m).fill).toBe(ND_COFFEE.bag);
  });

  it('the plant pot grows by day on its water at road-trip pace (3–6 min), waits dry and in the dark, bears, and bears again', () => {
    const p = newItem(ND_POT);
    expect(cropOfSeeds(ND_SEEDS.apple)).toBe('apple');
    expect(cropOfSeeds(ND_SEEDS.lemon)).toBe('lemon');
    expect(cropOfSeeds(ND_SEEDS.rice)).toBe('rice');
    expect(cropOfSeeds('nd_mug')).toBeNull();
    expect(stageOf(p)).toBe(-1);
    expect(sow(p, 'tomato')).toBe(true);
    // (something grows here: another crop only when it is sown over it — never the same one over itself)
    expect(sow(p, 'apple')).toBe(false);
    expect(sow(p, 'tomato', true)).toBe(false);
    // dry: nothing grows
    for (let i = 0; i < 100; i++) potStep(p, 1);
    expect(potOf(p).grown).toBe(0);
    expect(waitsFor(p)).toBe('water');
    // the soil's litre; in the dark nothing grows either
    expect(water(p, 5)).toBeCloseTo(1, 6);
    for (let i = 0; i < 100; i++) potStep(p, 1, 0);
    expect(potOf(p).grown).toBe(0);
    expect(waitsFor(p, 0)).toBe('sun');
    expect(waitsFor(p, 1)).toBeNull();
    // by day: quick crop (tomato) ripens in 1100s (M3 §6.6 25% compression) on a single watering (POT.lastsS = 1750s per L)
    let ripe = false;
    let t = 0;
    while (!ripe && t < 2000) {
      ripe = potStep(p, 1);
      t += 1;
    }
    expect(growSOf('tomato')).toBe(1100);
    expect(t).toBeCloseTo(1100, 0);
    expect(stageOf(p)).toBe(4);
    expect(waitsFor(p)).toBeNull();
    expect(fruitsLeft(p)).toEqual([0, 1, 2]);
    // (the kitchen's own tomato)
    expect(pick(p, 2)).toBe('ing_tomato');
    expect(pick(p, 2)).toBeNull();
    for (const i of [0, 1]) expect(pick(p, i)).toBe('ing_tomato');
    // Round 4 #1: single-harvest — picking the last fruit uproots the whole plant cleanly while preserving soil moisture
    expect(potOf(p).crop).toBeUndefined();
    expect(stageOf(p)).toBe(-1);
    expect(potOf(p).water).toBeGreaterThan(0);
    expect(fruitsLeft(p)).toEqual([]);
    // re-sowing another crop grows on half sun at half speed; pulling it up empties the pot while keeping soil water
    expect(sow(p, 'watermelon')).toBe(true);
    expect(potOf(p)).toMatchObject({ crop: 'watermelon', grown: 0 });
    expect(potOf(p).left).toBeUndefined();
    water(p, 5);
    potStep(p, 100, 0.5);
    expect(potOf(p).grown).toBeCloseTo(50, 6);
    expect(uproot(p)).toBe(true);
    expect(stageOf(p)).toBe(-1);
    expect(potOf(p).water).toBeGreaterThan(0.5);
    expect(uproot(p)).toBe(false);
  });

  it('the eleven golden crops align 100% with golden plant ingredients and grow cleanly', () => {
    expect(CROP_IDS.length).toBe(11);
    for (const id of ['tomato', 'potato', 'onion', 'cabbage', 'lettuce', 'garlic', 'chili', 'apple', 'watermelon', 'lemon', 'rice']) expect(CROP_IDS).toContain(id);
    for (const id of CROP_IDS) {
      const seeds = itemDef(ND_SEEDS[id]);
      expect(seeds.model, id).toBe('nd_seed_packet');
      expect(seeds.name.zh).toBe(`${CROP_INFO[id].zh}种子`);
      expect(seeds.stars).toBe(CROP_INFO[id].stars);
      expect(cropOfSeeds(ND_SEEDS[id])).toBe(id);
      expect(ND_FRUIT[id]).toBe(`ing_${id}`);
      expect(FOOD[id], id).toBeDefined();
      expect(CROPS[id].n).toBe(CROP_INFO[id].bears);
      expect(CROPS[id].n).toBeGreaterThanOrEqual(1);
      expect(CROPS[id].n).toBeLessThanOrEqual(4);
      expect(growSOf(id)).toBeGreaterThanOrEqual(1100);
      expect(growSOf(id)).toBeLessThanOrEqual(1600);
      const p = newItem(ND_POT);
      sow(p, id);
      for (let t = 0; t < 3000 && stageOf(p) < 4; t += 10) {
        water(p, 5);
        potStep(p, 10);
      }
      expect(fruitsLeft(p).length, id).toBe(CROP_INFO[id].bears);
    }
    expect(CROP_INFO.watermelon.stars).toBe(3);
  });

  it('grinder (220 s) and polisher (240 s) use pure non-rechargeable durability (M3 §6.4, no batteries) and break at 0', () => {
    const g = newItem(ND_GRINDER);
    const p = newItem('nd_polisher');
    expect(maxRunSecOf(g.item)).toBe(220);
    expect(maxRunSecOf(p.item)).toBe(240);
    expect(GRINDER.max).toBe(220);
    expect(grinderDurability(g)).toBe(1);
    expect(grinderBroken(g)).toBe(false);
    expect(runLeft(g)).toBeCloseTo(220, 4);
    expect(runLeft(p)).toBeCloseTo(240, 4);
    for (let i = 0; i < 220; i++) drainGrinder(g, 1);
    expect(grinderDurability(g)).toBe(0);
    expect(grinderBroken(g)).toBe(true);
    expect(runLeft(g)).toBe(0);
  });

  it('the grinder drains proportionally to run time (scaled by wearK) and bites hardest held still', () => {
    const g = newItem(ND_GRINDER);
    for (let i = 0; i < 110; i++) drainGrinder(g, 1);
    expect(grinderDurability(g)).toBeCloseTo(0.5, 4);
    expect(runLeft(g)).toBeCloseTo(110, 2);
    // (a sweep takes it all: whole up to a metre a second, a third of it waved at 2.5 — docs/V3/plan/hands.md §五)
    expect(biteAt(0)).toBe(1);
    expect(biteAt(0.75)).toBe(1);
    expect(biteAt(1.75)).toBeCloseTo(0.65, 6);
    expect(biteAt(3)).toBeCloseTo(0.3, 6);
  });
});

// (ND frying is the kitchen's since J4: docs/V3/plan/growth.md §三 — its tests are the kitchen's, harness/sim/k3_*, j4_*)
