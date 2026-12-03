import { FOLEY_LOOPS, FOLEY_SHOTS, foleyKey, recipe, type FoleyLoop, type FoleyOpts, type FoleyShot } from './foley';
import { Rng } from './synth';
import { momentaryMax, rmsOf } from '../../core/audio/loudness';

/** Actual option families emitted by current gameplay; gain/rate/pan/cutoff do not alter recipes. */
export function* foleyReferenceEntries(): Generator<readonly [FoleyShot | FoleyLoop, FoleyOpts]> {
  for (const kind of [...FOLEY_SHOTS, ...FOLEY_LOOPS]) yield [kind, {}];
  for (const mass of [0.0625, 0.25, 1, 4, 16, 64, 256, 1024])
    for (const kind of ['part_pickup', 'part_setdown', 'part_install', 'part_remove'] as const) yield [kind, { mass }];
  for (const material of ['metal', 'rusty', 'armor', 'cage', 'fridge'] as const)
    for (const kind of ['door_open', 'door_close', 'hood_open', 'hood_close', 'trunk_open', 'trunk_close'] as const) yield [kind, { material }];
  for (const material of ['wood', 'crate', 'metal', 'cloth', 'card'] as const)
    for (const kind of ['container_open', 'container_close', 'container_empty', 'rummage'] as const) yield [kind, { material }];
  for (const liquid of ['fuel', 'water', 'oil'] as const) yield ['pour', { liquid }];
  for (const grind of ['metal', 'plastic', 'organic', 'cloth', 'wood'] as const)
    for (const kind of ['shred', 'hammer_hit'] as const) yield [kind, { grind }];
  for (const surface of ['glass', 'metal', 'rust', 'mud'] as const) yield ['scrape_start', { surface }];
  for (let tier = 0; tier <= 5; tier++) yield ['loot_reveal', { tier }];
}

export function renderFoleyReference(kind: FoleyShot | FoleyLoop, opts: FoleyOpts, sampleRate: number): number {
  const samples = recipe(kind, opts)(sampleRate, new Rng(7));
  return (FOLEY_LOOPS as readonly string[]).includes(kind) ? rmsOf(samples) : momentaryMax(samples, sampleRate);
}

export function buildFoleyReferences(sampleRate: number): Array<[string, number]> {
  const bank = new Map<string, number>();
  for (const [kind, opts] of foleyReferenceEntries()) {
    const key = foleyKey(kind, opts);
    if (!bank.has(key)) bank.set(key, renderFoleyReference(kind, opts, sampleRate));
  }
  return [...bank];
}
