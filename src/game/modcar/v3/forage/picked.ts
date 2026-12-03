/**
 * The picked points of the forage system (node W3 + v10 D1 WYSIWYG single-fruit permanent depletion):
 * for each plant that has had one or more fruits picked, remembers:
 *   - `days`: PERMANENT_DEPLETE_DAYS once permanently depleted (or a legacy regrow day from older saves/tests),
 *             or NOT_PICKED (-1) while still partially bearing;
 *   - `pickedCounts`: exact number of fruits picked so far (or DEPLETED_COUNT = -1 for legacy whole-plant entries);
 *   - `pickedMasks`: bitmask of which specific fruit slots (0..29) were picked so visual fruit meshes match 1:1.
 *
 * A table of its own and not a Map: the look-out asks it about every candidate point, a hundred or more at a
 * time, several times a second, and a Map asked with a 42-bit pointKey allocates on the heap. Here keys and
 * fields lie in flat typed arrays and every read allocates nothing.
 */
import { PERMANENT_DEPLETE_DAYS } from '../../../../core/v3/forage/rules';

/** the day a point that is not depleted bears from: it bears now */
export const NOT_PICKED = -1;
/** sentinel count for a legacy whole-plant entry set via `set(key, day)` without an explicit fruit count */
export const DEPLETED_COUNT = -1;
/** canonical day marker written for D1 permanently depleted plants */
export const PERMANENT_DEPLETED = PERMANENT_DEPLETE_DAYS;

const EMPTY = -1;

function hashOf(key: number, mask: number): number {
  // (the key's low 32 bits and what is above them, mixed: neighbouring cells differ by 1 and by 2^21)
  const lo = key % 4294967296;
  const hi = (key - lo) / 4294967296;
  let h = (lo ^ Math.imul(hi | 0, 0x9e3779b1)) | 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h ^= h >>> 12;
  return h & mask;
}

/** fast popcount on lower 30 bits (zero-alloc) */
function popcount30(v: number): number {
  let x = v & 0x3fffffff;
  x -= (x >>> 1) & 0x55555555;
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return Math.imul((x + (x >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}

export class PickedTable {
  private keys = new Float64Array(64).fill(EMPTY);
  private days = new Int32Array(64);
  private counts = new Int32Array(64);
  private masks = new Int32Array(64);
  private mask = 63;
  private n = 0;
  /** exact fruit slot index removed by the most recent successful `pickOne` call (−1 if none) */
  lastPickedSlot = -1;

  /** how many points are remembered (partially picked + permanently depleted) */
  get size(): number {
    return this.n;
  }

  /** slot index of `key` in the open-addressed table, or −1 when absent. Allocates nothing. */
  private find(key: number): number {
    const keys = this.keys;
    const mask = this.mask;
    let i = hashOf(key, mask);
    for (;;) {
      const k = keys[i];
      if (k === key) return i;
      if (k === EMPTY) return -1;
      i = (i + 1) & mask;
    }
  }

  /**
   * The day from which the point bears again (`PERMANENT_DEPLETED` once permanently depleted under D1,
   * or a legacy regrow day); `NOT_PICKED` when untouched or still partially bearing. Allocates nothing.
   */
  get(key: number): number {
    const i = this.find(key);
    return i >= 0 ? this.days[i] : NOT_PICKED;
  }

  /** exact count of fruits picked from this point (0 when untouched; DEPLETED_COUNT for legacy whole-plant entries). Allocates nothing. */
  pickedCount(key: number): number {
    const i = this.find(key);
    return i >= 0 ? this.counts[i] : 0;
  }

  /** bitmask of specific fruit slots picked from this point (0 when untouched; −1 for legacy whole-plant depleted). Allocates nothing. */
  pickedMask(key: number): number {
    const i = this.find(key);
    return i >= 0 ? this.masks[i] : 0;
  }

  /**
   * D1 WYSIWYG remaining fruit count for `key` given its deterministic initial `totalFruits` (`ForagePoint.fruits`).
   * Returns 0 once depleted (either via D1 picks reaching 0 or via a legacy whole-plant entry). Allocates nothing.
   */
  remaining(key: number, totalFruits: number): number {
    const total = totalFruits > 1 ? totalFruits | 0 : 1;
    const i = this.find(key);
    if (i < 0) return total;
    const c = this.counts[i];
    if (c === DEPLETED_COUNT) return 0;
    if (this.days[i] >= PERMANENT_DEPLETED) return 0;
    const left = total - c;
    return left > 0 ? left : 0;
  }

  /**
   * Zero-alloc object-passing variant of `remaining` for hot loops (`sift()`): passing the point object
   * avoids V8 cross-module HeapNumber boxing of 42-bit `pointKey` doubles.
   */
  remainingOf(p: { readonly key: number; readonly fruits: number }): number {
    const total = p.fruits > 1 ? p.fruits | 0 : 1;
    if (this.n === 0) return total;
    const key = p.key;
    const keys = this.keys;
    const mask = this.mask;
    let i = hashOf(key, mask);
    for (;;) {
      const k = keys[i];
      if (k === key) {
        const c = this.counts[i];
        if (c === DEPLETED_COUNT || this.days[i] >= PERMANENT_DEPLETED) return 0;
        const left = total - c;
        return left > 0 ? left : 0;
      }
      if (k === EMPTY) return total;
      i = (i + 1) & mask;
    }
  }

  /**
   * Single-probe zero-alloc read of `(remaining, pickedCount, pickedMask)` for `p` into `out[0..2]`,
   * returning `remaining`. Avoids both HeapNumber boxing and repeated hash probes in `ForageView.write()`.
   */
  stateOf(p: { readonly key: number; readonly fruits: number }, out: Int32Array): number {
    const total = p.fruits > 1 ? p.fruits | 0 : 1;
    if (this.n === 0) {
      out[0] = total;
      out[1] = 0;
      out[2] = 0;
      return total;
    }
    const key = p.key;
    const keys = this.keys;
    const mask = this.mask;
    let i = hashOf(key, mask);
    for (;;) {
      const k = keys[i];
      if (k === key) {
        const c = this.counts[i];
        if (c === DEPLETED_COUNT || this.days[i] >= PERMANENT_DEPLETED) {
          out[0] = 0;
          out[1] = c;
          out[2] = -1;
          return 0;
        }
        const left = total - c;
        const rem = left > 0 ? left : 0;
        out[0] = rem;
        out[1] = c;
        out[2] = this.masks[i];
        return rem;
      }
      if (k === EMPTY) {
        out[0] = total;
        out[1] = 0;
        out[2] = 0;
        return total;
      }
      i = (i + 1) & mask;
    }
  }

  /** true when this point has 0 remaining fruits (permanently depleted). Allocates nothing. */
  isDepleted(key: number, totalFruits: number): boolean {
    return this.remaining(key, totalFruits) <= 0;
  }

  /** remember a point as whole-plant depleted until `day` (legacy / compatibility API) */
  set(key: number, day: number): void {
    if (!(key >= 0) || !Number.isSafeInteger(key)) return;
    if ((this.n + 1) * 2 > this.keys.length) this.grow(this.keys.length * 2);
    const d = Number.isFinite(day) && day >= 0 ? Math.floor(day) | 0 : PERMANENT_DEPLETED;
    this.put(key, d, DEPLETED_COUNT, -1);
  }

  /**
   * Set exact D1 partial/depleted pick state for `key` (used by save restore & tests).
   * When `depleted` is true, records `PERMANENT_DEPLETED` so legacy readers also treat it as depleted.
   * Reconciles `count` and `mask` so `popcount30(mask) === count` whenever a non-zero mask is kept.
   */
  setPicked(key: number, count: number, mask = 0, depleted = false): void {
    if (!(key >= 0) || !Number.isSafeInteger(key)) return;
    const c = count > 0 ? count | 0 : 0;
    const m = mask & 0x3fffffff;
    if (c === 0 && m === 0 && !depleted) return;
    if ((this.n + 1) * 2 > this.keys.length) this.grow(this.keys.length * 2);
    const pc = popcount30(m);
    const effectiveCount = Math.max(c, pc);
    // Keep bitmask only when its bit count matches effectiveCount; otherwise clear to 0 so deterministic top-slot fallback guarantees WYSIWYG parity.
    const effectiveMask = m > 0 && pc === effectiveCount ? m : 0;
    const day = depleted ? PERMANENT_DEPLETED : NOT_PICKED;
    this.put(key, day, depleted && effectiveCount === 0 ? DEPLETED_COUNT : effectiveCount, depleted ? -1 : effectiveMask);
  }

  /**
   * D1 single-fruit pick: decrements remaining fruit count by 1 and marks a specific fruit slot picked.
   * Returns remaining fruit count after the pick (`0` if the plant just became permanently depleted),
   * or `-1` if the plant was already depleted or `key` is invalid.
   * Sets `this.lastPickedSlot` to the exact fruit slot index that was removed.
   */
  pickOne(key: number, totalFruits: number, slotIndex = -1): number {
    this.lastPickedSlot = -1;
    if (!(key >= 0) || !Number.isSafeInteger(key)) return -1;
    const total = totalFruits > 1 ? totalFruits | 0 : 1;
    const existing = this.find(key);
    let curCount = 0;
    let curMask = 0;
    if (existing >= 0) {
      const c = this.counts[existing];
      if (c === DEPLETED_COUNT || this.days[existing] >= PERMANENT_DEPLETED || c >= total) return -1;
      curCount = c > 0 ? c : 0;
      curMask = this.masks[existing] & 0x3fffffff;
      // If restored from count-only data without a bitmask, derive a deterministic mask for already-picked top slots
      if (curMask === 0 && curCount > 0 && total <= 30) {
        for (let k = total - curCount; k < total; k++) curMask |= 1 << k;
      }
    }
    let chosen = -1;
    if (slotIndex >= 0 && slotIndex < total && (slotIndex >= 30 || (curMask & (1 << slotIndex)) === 0)) {
      chosen = slotIndex;
    } else {
      // Fallback: pick highest unpicked slot so remaining indices stay contiguous 0..rem-1
      for (let s = Math.min(total, 30) - 1; s >= 0; s--) {
        if ((curMask & (1 << s)) === 0) {
          chosen = s;
          break;
        }
      }
      if (chosen < 0) chosen = Math.max(0, total - 1 - curCount);
    }
    const nextMask = chosen >= 0 && chosen < 30 ? curMask | (1 << chosen) : curMask;
    const nextCount = curCount + 1;
    const remaining = nextCount >= total ? 0 : total - nextCount;
    const depleted = remaining <= 0;
    if (existing < 0 && (this.n + 1) * 2 > this.keys.length) this.grow(this.keys.length * 2);
    this.put(key, depleted ? PERMANENT_DEPLETED : NOT_PICKED, nextCount, depleted ? -1 : nextMask);
    this.lastPickedSlot = chosen;
    return remaining;
  }

  private put(key: number, day: number, count: number, maskBits: number): void {
    const keys = this.keys;
    const mask = this.mask;
    let i = hashOf(key, mask);
    while (keys[i] !== EMPTY && keys[i] !== key) i = (i + 1) & mask;
    if (keys[i] === EMPTY) this.n++;
    keys[i] = key;
    this.days[i] = day;
    this.counts[i] = count;
    this.masks[i] = maskBits;
  }

  private grow(size: number): void {
    const keys = this.keys;
    const days = this.days;
    const counts = this.counts;
    const masks = this.masks;
    this.keys = new Float64Array(size).fill(EMPTY);
    this.days = new Int32Array(size);
    this.counts = new Int32Array(size);
    this.masks = new Int32Array(size);
    this.mask = size - 1;
    this.n = 0;
    for (let i = 0; i < keys.length; i++) if (keys[i] !== EMPTY) this.put(keys[i], days[i], counts[i], masks[i]);
  }

  /**
   * Every legacy timed entry that bears again by `today` is forgotten; returns how many were.
   * Partially picked entries (`days === NOT_PICKED`) and D1 permanently depleted entries (`PERMANENT_DEPLETED`)
   * are preserved.
   */
  dropDue(today: number): number {
    const keys = this.keys;
    const days = this.days;
    const counts = this.counts;
    const masks = this.masks;
    let gone = 0;
    for (let i = 0; i < keys.length; i++) {
      if (keys[i] !== EMPTY && days[i] !== NOT_PICKED && days[i] <= today) gone++;
    }
    if (gone === 0) return 0;
    let size = 64;
    while ((this.n - gone) * 2 > size) size *= 2;
    this.keys = new Float64Array(size).fill(EMPTY);
    this.days = new Int32Array(size);
    this.counts = new Int32Array(size);
    this.masks = new Int32Array(size);
    this.mask = size - 1;
    this.n = 0;
    for (let i = 0; i < keys.length; i++) {
      if (keys[i] !== EMPTY && (days[i] === NOT_PICKED || days[i] > today)) {
        this.put(keys[i], days[i], counts[i], masks[i]);
      }
    }
    return gone;
  }

  clear(): void {
    if (this.keys.length !== 64) {
      this.keys = new Float64Array(64);
      this.days = new Int32Array(64);
      this.counts = new Int32Array(64);
      this.masks = new Int32Array(64);
      this.mask = 63;
    }
    this.keys.fill(EMPTY);
    this.days.fill(0);
    this.counts.fill(0);
    this.masks.fill(0);
    this.n = 0;
    this.lastPickedSlot = -1;
  }

  /**
   * For the save (`ForageSaved.p`): `key, day, key, day …` sorted by key for every depleted / timed entry
   * (D1 writes `PERMANENT_DEPLETED`; fully backward-compatible with legacy save format).
   */
  flat(): number[] {
    const at: number[] = [];
    for (let i = 0; i < this.keys.length; i++) {
      if (this.keys[i] !== EMPTY && this.days[i] !== NOT_PICKED) at.push(i);
    }
    at.sort((a, b) => this.keys[a] - this.keys[b]);
    const out: number[] = [];
    for (const i of at) out.push(this.keys[i], this.days[i]);
    return out;
  }

  /**
   * For the save (`ForageSaved.c`): `key, pickedCount, key, pickedCount …` sorted by key for every
   * partially-picked point (still bearing > 0 fruits). Compact and optional when none exist.
   */
  flatCounts(): number[] {
    const at: number[] = [];
    for (let i = 0; i < this.keys.length; i++) {
      if (this.keys[i] !== EMPTY && this.days[i] === NOT_PICKED && this.counts[i] > 0) at.push(i);
    }
    at.sort((a, b) => this.keys[a] - this.keys[b]);
    const out: number[] = [];
    for (const i of at) out.push(this.keys[i], this.counts[i]);
    return out;
  }

  /**
   * For the save (`ForageSaved.m`): `key, pickedMask, key, pickedMask …` sorted by key for every
   * partially-picked point whose specific fruit slots were recorded.
   */
  flatMasks(): number[] {
    const at: number[] = [];
    for (let i = 0; i < this.keys.length; i++) {
      if (this.keys[i] !== EMPTY && this.days[i] === NOT_PICKED && this.masks[i] > 0) at.push(i);
    }
    at.sort((a, b) => this.keys[a] - this.keys[b]);
    const out: number[] = [];
    for (const i of at) out.push(this.keys[i], this.masks[i]);
    return out;
  }

  /**
   * Restore from save: backward-compatible with legacy `p: [key, day | true, ...]` pairs plus optional
   * D1 `c: [key, pickedCount, ...]` and `m: [key, pickedMask, ...]` partial-harvest arrays.
   * Malformed pairs are safely skipped.
   */
  load(flat: unknown, counts?: unknown, masks?: unknown): void {
    this.clear();
    if (Array.isArray(flat)) {
      for (let i = 0; i + 1 < flat.length; i += 2) {
        const key = flat[i] as unknown;
        const day = flat[i + 1] as unknown;
        if (typeof key !== 'number' || !Number.isSafeInteger(key) || key < 0) continue;
        if (day === true) {
          this.set(key, PERMANENT_DEPLETED);
        } else if (typeof day === 'number' && Number.isFinite(day) && day >= 0) {
          this.set(key, Math.floor(day));
        }
      }
    }
    if (Array.isArray(counts)) {
      for (let i = 0; i + 1 < counts.length; i += 2) {
        const key = counts[i] as unknown;
        const count = counts[i + 1] as unknown;
        if (typeof key !== 'number' || !Number.isSafeInteger(key) || key < 0) continue;
        if (typeof count !== 'number' || !Number.isFinite(count)) continue;
        const c = Math.floor(count);
        if (c <= 0) continue;
        // Never downgrade a point already marked depleted in `p`
        if (this.find(key) >= 0) continue;
        this.setPicked(key, c, 0, false);
      }
    }
    if (Array.isArray(masks)) {
      for (let i = 0; i + 1 < masks.length; i += 2) {
        const key = masks[i] as unknown;
        const rawMask = masks[i + 1] as unknown;
        if (typeof key !== 'number' || !Number.isSafeInteger(key) || key < 0) continue;
        if (typeof rawMask !== 'number' || !Number.isFinite(rawMask)) continue;
        const m = Math.floor(rawMask) & 0x3fffffff;
        if (m <= 0) continue;
        const pc = popcount30(m);
        const idx = this.find(key);
        if (idx >= 0) {
          if (this.days[idx] === NOT_PICKED) {
            const cur = this.counts[idx];
            if (cur <= 0 || cur === pc) {
              this.counts[idx] = pc;
              this.masks[idx] = m;
            } else {
              // Reconcile corrupted count/mask mismatch so WYSIWYG remaining === rendered fruit count
              const next = Math.max(cur, pc);
              this.counts[idx] = next;
              this.masks[idx] = next === pc ? m : 0;
            }
          }
        } else {
          this.setPicked(key, pc, m, false);
        }
      }
    }
  }
}
