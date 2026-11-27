/** The current terrain quadtree uses levels -4..3 and signed integer tile coordinates. */
export interface TerrainCell { level: number; ix: number; iz: number }
const MIN_LEVEL = -4;
const MAX_LEVEL = 3;
const cellKey = (level: number, ix: number, iz: number): string => `${level}/${ix}/${iz}`;
const supported = (c: TerrainCell): boolean => Number.isInteger(c.level) && c.level >= MIN_LEVEL && c.level <= MAX_LEVEL
  && (c.ix | 0) === c.ix && (c.iz | 0) === c.iz;

/** Same dyadic-overlap predicate as WorldView.pruneTerrain, including signed shifts. */
function overlaps(a: TerrainCell, b: TerrainCell): boolean {
  if (a.level >= b.level) {
    const shift = a.level - b.level;
    return (a.ix >> shift) === b.ix && (a.iz >> shift) === b.iz;
  }
  const shift = b.level - a.level;
  return (b.ix >> shift) === a.ix && (b.iz >> shift) === a.iz;
}

/**
 * Missing replacement leaves indexed by their ancestors.
 * Construction O(missing * depth), publication O(depth), coverage query O(depth).
 * Unsupported future coordinate/level domains retain the exact original scan.
 */
export class TerrainCoverage {
  private readonly missing = new Map<string, TerrainCell>();
  private readonly missingAt = new Map<string, number>();
  private readonly ancestors = new Map<string, number>();
  private indexed = true;

  constructor(wanted: Iterable<readonly [string, TerrainCell]>, present: { has(key: string): boolean }) {
    for (const [key, cell] of wanted) {
      if (present.has(key)) continue;
      this.missing.set(key, { ...cell });
      if (!supported(cell)) this.indexed = false;
    }
    if (this.indexed) for (const cell of this.missing.values()) this.adjust(cell, 1);
  }

  /** Called only after the new terrain slot is published. Duplicate/obsolete commits are harmless. */
  ready(key: string): void {
    const cell = this.missing.get(key);
    if (!cell) return;
    this.missing.delete(key);
    if (this.indexed) this.adjust(cell, -1);
  }

  covered(leaf: TerrainCell): boolean {
    if (!this.indexed || !supported(leaf)) {
      for (const missing of this.missing.values()) if (overlaps(missing, leaf)) return false;
      return true;
    }
    // A missing finer or same-level leaf is in this cell.
    if (this.ancestors.has(cellKey(leaf.level, leaf.ix, leaf.iz))) return false;
    // Or this leaf is inside a missing coarser replacement.
    for (let level = MIN_LEVEL; level < leaf.level; level++) {
      const shift = leaf.level - level;
      if (this.missingAt.has(cellKey(level, leaf.ix >> shift, leaf.iz >> shift))) return false;
    }
    return true;
  }

  private adjust(cell: TerrainCell, delta: number): void {
    this.count(this.missingAt, cellKey(cell.level, cell.ix, cell.iz), delta);
    for (let level = MIN_LEVEL; level <= cell.level; level++) {
      const shift = cell.level - level;
      this.count(this.ancestors, cellKey(level, cell.ix >> shift, cell.iz >> shift), delta);
    }
  }

  private count(map: Map<string, number>, key: string, delta: number): void {
    const count = (map.get(key) ?? 0) + delta;
    if (count > 0) map.set(key, count);
    else map.delete(key);
  }
}
