/**
 * The forage plants' second look — "as the garden's crops are drawn" (the play-test of 2026-12-03): three samples
 * for review, off until they are approved. This file is the part of it everything may read (no three.js, no DOM):
 * whether the look is on, which kinds have a sample, and where on a sample plant each of its pickable pieces sits —
 * the view draws them there (gardenSamples.ts) and the forager's aim tests them there (families.ts evalFruitSlot),
 * so what is seen is what is picked.
 *
 * On with `?forageLook=garden` in the address (or `FORAGE_LOOK.garden = true` before the game starts); off, nothing
 * of it is made and the plants are drawn as they were.
 */
export const FORAGE_LOOK: { garden: boolean } = {
  garden: typeof location !== 'undefined' && typeof URLSearchParams !== 'undefined' && new URLSearchParams(location.search).get('forageLook') === 'garden',
};

/** the kinds that have a sample of the garden's look */
export const GARDEN_SAMPLE_KINDS: readonly string[] = ['dandelion', 'chili', 'wild_berry'];

export function isGardenSample(kindId: string): boolean {
  return FORAGE_LOOK.garden && (kindId === 'dandelion' || kindId === 'chili' || kindId === 'wild_berry');
}

/** how big a sample plant is drawn against its plan (its cell's own size, kept near life) */
export function gardenScale(size: number): number {
  return size < 0.85 ? 0.85 : size > 1.2 ? 1.2 : size;
}

/** a pickable piece of a sample plant in the plant's own frame at scale 1 (m): where it hangs, and which way it turns */
export interface GardenSlot {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

const TAU = Math.PI * 2;

/**
 * A dandelion's flower heads on their stalks: up to four, round its rosette's heart — on the long stalks a dandelion
 * grows in tall grass (a meadow stands knee high: a head a hand above the ground would never be seen in it)
 */
export const DANDELION_HEADS: readonly GardenSlot[] = [0, 1, 2, 3].map((k) => {
  const a = 0.5 + k * 1.9;
  const r = 0.05 + 0.03 * k;
  return { x: Math.cos(a) * r, y: 0.4 + 0.05 * ((k * 2) % 3), z: Math.sin(a) * r, yaw: a };
});

/** a wild chili's pods under its outer branch tips: up to four, a quarter turn apart */
export const CHILI_PODS: readonly GardenSlot[] = [0, 1, 2, 3].map((k) => {
  const a = Math.PI / 4 + k * (TAU / 4);
  return { x: Math.cos(a) * 0.165, y: 0.3 + 0.045 * (k % 3), z: Math.sin(a) * 0.165, yaw: a };
});

/** a bramble's canes: where each arches out to, and where its berries hang just under its tip (up to six) */
export const BRAMBLE_CANES: readonly { a: number; reach: number; top: number; tipY: number }[] = [0, 1, 2, 3, 4, 5].map((k) => ({
  a: 0.4 + k * (TAU / 6) + 0.12 * ((k * 3) % 2),
  reach: 0.62 + 0.1 * (k % 2),
  top: 0.78 + 0.1 * ((k * 2) % 3),
  tipY: 0.46 + 0.07 * ((k * 5) % 3),
}));
export const BRAMBLE_BERRIES: readonly GardenSlot[] = BRAMBLE_CANES.map((c) => ({ x: Math.cos(c.a) * (c.reach + 0.03), y: c.tipY - 0.07, z: Math.sin(c.a) * (c.reach + 0.03), yaw: c.a }));

/** how big each kind's pickable piece is drawn (its item's model, at this scale) */
export const GARDEN_PIECE: Readonly<Record<string, number>> = { dandelion: 1, chili: 0.5, wild_berry: 1.15 };

/** the slots of a sample kind */
export function gardenSlotsOf(kindId: string): readonly GardenSlot[] {
  return kindId === 'dandelion' ? DANDELION_HEADS : kindId === 'chili' ? CHILI_PODS : BRAMBLE_BERRIES;
}
