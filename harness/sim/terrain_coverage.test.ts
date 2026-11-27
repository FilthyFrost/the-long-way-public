import { expect, it, vi } from 'vitest';
import { TerrainCoverage, type TerrainCell } from '../../src/game/scene/terrainCoverage';
import { WorldView } from '../../src/game/scene/worldView';

const key = (c: TerrainCell): string => `${c.level}/${c.ix}/${c.iz}`;
const cell = (level: number, ix: number, iz: number): TerrainCell => ({ level, ix, iz });
const wants = (...cells: TerrainCell[]): Map<string, TerrainCell> => new Map(cells.map(c => [key(c), c]));

// Independent copy of the original nested scan; no calls into the candidate helper.
function reference(leaf: TerrainCell, wanted: Map<string, TerrainCell>, present: Set<string>): boolean {
  for (const [wk, w] of wanted) {
    let overlap: boolean;
    if (w.level >= leaf.level) {
      const sh = w.level - leaf.level;
      overlap = w.ix >> sh === leaf.ix && w.iz >> sh === leaf.iz;
    } else {
      const sh = leaf.level - w.level;
      overlap = leaf.ix >> sh === w.ix && leaf.iz >> sh === w.iz;
    }
    if (overlap && !present.has(wk)) return false;
  }
  return true;
}

it('matches every supported level pair across positive, negative and zero tile boundaries', () => {
  for (let a = -4; a <= 3; a++) for (let b = -4; b <= 3; b++) {
    for (const ix of [-17, -8, -2, -1, 0, 1, 2, 7, 16]) for (const iz of [-3, -1, 0, 1, 3]) {
      const leaf = cell(a, ix, iz);
      const shift = Math.abs(a - b);
      const bx = a >= b ? ix >> shift : ix * 2 ** shift;
      const bz = a >= b ? iz >> shift : iz * 2 ** shift;
      for (const dx of [-1, 0, 1]) for (const dz of [-1, 0, 1]) {
        const wanted = wants(cell(b, bx + dx, bz + dz));
        const present = new Set<string>();
        const index = new TerrainCoverage(wanted, present);
        expect(index.covered(leaf)).toBe(reference(leaf, wanted, present));
      }
    }
  }
});

it('retains a coarse old leaf until every replacement child commits, including negative coordinates', () => {
  const leaf = cell(0, -1, -1);
  const wanted = wants(cell(1, -2, -2), cell(1, -2, -1), cell(1, -1, -2), cell(1, -1, -1));
  const present = new Set<string>();
  const index = new TerrainCoverage(wanted, present);
  const keys = [...wanted.keys()];
  for (let i = 0; i < keys.length; i++) {
    expect(index.covered(leaf)).toBe(false);
    present.add(keys[i]);
    index.ready(keys[i]);
    index.ready(keys[i]); // a duplicate must not remove another child
    expect(index.covered(leaf)).toBe(reference(leaf, wanted, present));
  }
  expect(index.covered(leaf)).toBe(true);
});

it('retains finer old leaves while a coarser replacement is missing and ignores a non-overlapping missing neighbour', () => {
  const parent = cell(-2, -1, 0), leaf = cell(3, -1, 0);
  const wanted = wants(parent, cell(-2, 0, 0));
  const present = new Set<string>();
  const index = new TerrainCoverage(wanted, present);
  expect(index.covered(leaf)).toBe(false);
  present.add(key(parent)); index.ready(key(parent));
  expect(index.covered(leaf)).toBe(true);
  expect(index.covered(cell(3, 0, 0))).toBe(false);
  index.ready('obsolete-plan-key');
  expect(index.covered(cell(3, 0, 0))).toBe(false);
});

it('matches reference through mixed-level ready publications and a replacement wanted plan', () => {
  let seed = 7319;
  const random = (n: number): number => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed % n; };
  for (let trial = 0; trial < 20; trial++) {
    const wanted = wants(...Array.from({ length: 40 }, () => cell(random(8) - 4, random(33) - 16, random(33) - 16)));
    const leaves = Array.from({ length: 60 }, () => cell(random(8) - 4, random(33) - 16, random(33) - 16));
    const present = new Set([...wanted.keys()].filter(() => random(4) === 0));
    let index = new TerrainCoverage(wanted, present);
    for (const k of wanted.keys()) {
      for (const leaf of leaves) expect(index.covered(leaf)).toBe(reference(leaf, wanted, present));
      present.add(k); index.ready(k);
    }
    wanted.set(key(cell(2, -1, -1)), cell(2, -1, -1));
    present.delete(key(cell(2, -1, -1)));
    index = new TerrainCoverage(wanted, present);
    for (const leaf of leaves) expect(index.covered(leaf)).toBe(reference(leaf, wanted, present));
    expect(index.covered(cell(0, -1, -1))).toBe(false);
  }
});

it('falls back to original semantics for future unsupported levels and coordinates', () => {
  for (const leaf of [cell(-6, -1, 0), cell(7, 1, -1), cell(0, 2 ** 32, 0), cell(0, 1.5, 0)]) {
    for (const wanted of [wants(cell(-5, -1, 0)), wants(cell(8, 1, 0)), wants(cell(1, 1, -1)), wants(cell(0, 2 ** 32, 0))]) {
      const present = new Set<string>();
      const index = new TerrainCoverage(wanted, present);
      expect(index.covered(leaf)).toBe(reference(leaf, wanted, present));
      for (const k of wanted.keys()) { present.add(k); index.ready(k); }
      expect(index.covered(leaf)).toBe(reference(leaf, wanted, present));
    }
  }
});

it('actual WorldView pruning keeps wanted leaves and frees identical old slots in identical order', () => {
  const parent = cell(0, -1, -1);
  const wanted = wants(cell(1, -2, -2), cell(1, -2, -1), cell(1, -1, -2), cell(1, -1, -1));
  function fixture(indexed: boolean) {
    const terrain = new Map<string, TerrainCell & { slot: string; own: { dispose: () => void }[] }>();
    const disposed: string[] = [], removed: string[] = [];
    for (const c of [parent, cell(0, 4, 4), cell(2, -4, -4)]) terrain.set(key(c), { ...c, slot: key(c), own: [{ dispose: () => disposed.push(key(c)) }] });
    const coverage = indexed ? new TerrainCoverage(wanted, terrain) : null;
    const view = { terrain, wantTerrain: wanted, terrainCoverage: coverage, terrainBatch: { remove: (slot: string) => removed.push(slot) } };
    const prune = () => (WorldView.prototype as unknown as { pruneTerrain(this: object): void }).pruneTerrain.call(view);
    return { view, prune, disposed, removed };
  }
  const a = fixture(false), b = fixture(true);
  for (const committed of [null, ...wanted.keys()]) {
    for (const f of [a, b]) {
      if (committed) {
        f.view.terrain.set(committed, { ...wanted.get(committed)!, slot: committed, own: [{ dispose: vi.fn() }] });
        f.view.terrainCoverage?.ready(committed);
      }
      f.prune();
    }
    expect([...b.view.terrain.keys()]).toEqual([...a.view.terrain.keys()]);
    expect(b.removed).toEqual(a.removed); expect(b.disposed).toEqual(a.disposed);
    for (const k of wanted.keys()) if (a.view.terrain.has(k)) expect(b.removed).not.toContain(k);
  }
  expect(b.view.terrain.has(key(parent))).toBe(false);
});
