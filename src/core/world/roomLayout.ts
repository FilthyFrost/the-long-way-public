/**
 * Pure-math interior spatial layout and collision-avoidance solver (Pillar 2):
 * eliminates furniture clipping through walls, obstructing door thresholds or
 * door-leaf swing arcs, overlapping other furniture, or blocking entry walkways.
 *
 * Coordinate convention matches procedural buildings in `sites.ts`:
 *   - Room bounds: u ∈ [-roomW / 2, +roomW / 2] (width), v ∈ [-roomD / 2, +roomD / 2] (depth).
 *   - Front wall (with main entrance) is at v = -roomD / 2, facing -v.
 *   - Back wall is at v = +roomD / 2; left wall at u = -roomW / 2; right wall at u = +roomW / 2.
 *   - Furniture placed at (u, v, yaw) has local front facing -v when yaw = 0:
 *       back wall  -> yaw = 0        (front faces -v, into room)
 *       front wall -> yaw = Math.PI  (front faces +v, into room)
 *       left wall  -> yaw = +PI / 2  (front faces +u, into room)
 *       right wall -> yaw = -PI / 2  (front faces -u, into room)
 *
 * Pure data and maths: zero Three.js, zero DOM, zero src/game imports.
 */

export interface Aabb2 {
  minU: number;
  maxU: number;
  minV: number;
  maxV: number;
}

export type WallSide = 'back' | 'front' | 'left' | 'right';

export interface DoorZone {
  /** Threshold entry/exit clearance extending 1.10 m in/out of (doorW + 0.30 m). */
  passage: Aabb2;
  /** Swept bounding box of rotating door leaf/leaves from 0 to openRad + 0.10 m margin. */
  sweep: Aabb2;
  /** Optional wall side metadata used for straight-in walkway corridor validation. */
  wall?: WallSide;
  /** Door opening centre along the wall (u for front/back, v for left/right). */
  pos?: number;
}

export interface DoorSpec {
  wall: WallSide;
  /** Offset of doorway centre along the wall (u for front/back, v for left/right). */
  pos: number;
  /** Clear width of the doorway opening (m). */
  width: number;
  roomW: number;
  roomD: number;
  /** Wall thickness (m); defaults to buildingKit's 0.24 m. */
  wallT?: number;
  /** Maximum door swing angle (rad); defaults to doors.ts OPEN = 1.65 rad (~95 deg). Set 0 for roller gates. */
  openRad?: number;
  /** Single leaf hinge side (-1 or +1 along wall axis) or 'double' for paired leaves. */
  hinge?: -1 | 1 | 'double';
  /** Whether the leaf swings into the room (true, default) or outward (false). */
  swingIn?: boolean;
}

export interface PlacedPose {
  u: number;
  v: number;
  yaw: number;
}

export interface RoomPlannerOptions {
  /** Wall thickness (m); defaults to 0.24 m. */
  wallT?: number;
  /** Inner wall protective gap (m); defaults to 0.04 m. */
  wallPad?: number;
  /** Minimum separation between placed furniture AABBs (m); defaults to 0.12 m. */
  minGap?: number;
  /** Minimum walkway corridor width from each door into room interior (m); defaults to 0.80 m. */
  walkwayW?: number;
  /** Initial door keep-out zones. */
  doors?: readonly DoorZone[];
}

const DEFAULT_WALL_T = 0.24;
const DEFAULT_WALL_PAD = 0.04;
const DEFAULT_MIN_GAP = 0.12;
const DEFAULT_WALKWAY_W = 0.8;
const PASSAGE_DEPTH = 1.1;
const PASSAGE_WIDTH_PAD = 0.3;
const SWEEP_MARGIN = 0.1;
const SLIDE_STEP = 0.2;

/** Axis-aligned 2D box centred at (u, v) with half-extents (halfU, halfV). */
export function aabb2(u: number, v: number, halfU: number, halfV: number): Aabb2 {
  return { minU: u - halfU, maxU: u + halfU, minV: v - halfV, maxV: v + halfV };
}

/** Tight axis-aligned 2D bounding box of a (w × d) rectangle centred at (u, v) rotated by yaw. */
export function rotatedAabb2(u: number, v: number, yaw: number, w: number, d: number): Aabb2 {
  const c = Math.abs(Math.cos(yaw));
  const s = Math.abs(Math.sin(yaw));
  const hu = (c * w + s * d) * 0.5;
  const hv = (s * w + c * d) * 0.5;
  return { minU: u - hu, maxU: u + hu, minV: v - hv, maxV: v + hv };
}

/** True when boxes a and b overlap (with optional extra minimum separation gap > 0). */
export function aabbOverlap(a: Aabb2, b: Aabb2, gap = 0): boolean {
  return a.minU < b.maxU + gap - 1e-6 && a.maxU > b.minU - gap + 1e-6 && a.minV < b.maxV + gap - 1e-6 && a.maxV > b.minV - gap + 1e-6;
}

/** True when box `inner` lies wholly inside `outer`. */
export function aabbContains(outer: Aabb2, inner: Aabb2, eps = 1e-6): boolean {
  return inner.minU >= outer.minU - eps && inner.maxU <= outer.maxU + eps && inner.minV >= outer.minV - eps && inner.maxV <= outer.maxV + eps;
}

/** True if `box` overlaps any obstacle in `obstacles` (optionally inflated by `gap`). */
export function overlapsAny(box: Aabb2, obstacles: readonly Aabb2[], gap = 0): boolean {
  for (let i = 0; i < obstacles.length; i++) if (aabbOverlap(box, obstacles[i], gap)) return true;
  return false;
}

/**
 * Compute exact swept leaf AABB for a door opening along a wall.
 * Along-wall coordinate `a`, inward-normal coordinate `n` (wall mid-plane at `nWall`, room interior toward `inSign`).
 */
function sweptLeafBounds(
  pos: number,
  width: number,
  nWall: number,
  inSign: 1 | -1,
  openRad: number,
  hinge: -1 | 1 | 'double',
): { minA: number; maxA: number; minN: number; maxN: number } {
  const halfW = width * 0.5;
  const leafT = 0.03;
  let minA = pos - halfW;
  let maxA = pos + halfW;
  let minN = nWall - leafT;
  let maxN = nWall + leafT;

  const sweepOne = (hingeA: number, closedDirA: 1 | -1, len: number): void => {
    const samples = 16;
    const angles: number[] = [];
    for (let i = 0; i <= samples; i++) angles.push((openRad * i) / samples);
    if (openRad > Math.PI * 0.5) angles.push(Math.PI * 0.5);
    for (const ang of angles) {
      const a = hingeA + closedDirA * len * Math.cos(ang);
      const n = nWall + inSign * len * Math.sin(ang);
      if (a - leafT < minA) minA = a - leafT;
      if (a + leafT > maxA) maxA = a + leafT;
      if (n - leafT < minN) minN = n - leafT;
      if (n + leafT > maxN) maxN = n + leafT;
    }
  };

  if (openRad > 1e-4) {
    if (hinge === 'double') {
      sweepOne(pos - halfW, 1, halfW);
      sweepOne(pos + halfW, -1, halfW);
    } else {
      const hingeA = pos + hinge * halfW;
      const closedDirA: 1 | -1 = hinge < 0 ? 1 : -1;
      sweepOne(hingeA, closedDirA, width);
    }
  }

  return {
    minA: minA - SWEEP_MARGIN,
    maxA: maxA + SWEEP_MARGIN,
    minN: minN - SWEEP_MARGIN,
    maxN: maxN + SWEEP_MARGIN,
  };
}

/**
 * Compute a DoorZone containing:
 *   - `passage`: doorway threshold extending 1.10 m in/out of (doorW + 0.30 m)
 *   - `sweep`: exact rotated door-leaf sweep AABB + 0.10 m margin
 */
export function doorZoneHelper(spec: DoorSpec): DoorZone {
  const wallT = spec.wallT ?? DEFAULT_WALL_T;
  const openRad = spec.openRad ?? 1.65;
  const hinge = spec.hinge ?? -1;
  const swingIn = spec.swingIn ?? true;
  const halfPass = (spec.width + PASSAGE_WIDTH_PAD) * 0.5;
  const halfWall = wallT * 0.5;

  if (spec.wall === 'front' || spec.wall === 'back') {
    const isFront = spec.wall === 'front';
    const vWall = isFront ? -spec.roomD * 0.5 + halfWall : spec.roomD * 0.5 - halfWall;
    const inSign: 1 | -1 = (isFront ? 1 : -1) * (swingIn ? 1 : -1) as 1 | -1;
    const sw = sweptLeafBounds(spec.pos, spec.width, vWall, inSign, openRad, hinge);
    return {
      wall: spec.wall,
      pos: spec.pos,
      passage: {
        minU: spec.pos - halfPass,
        maxU: spec.pos + halfPass,
        minV: vWall - PASSAGE_DEPTH,
        maxV: vWall + PASSAGE_DEPTH,
      },
      sweep: { minU: sw.minA, maxU: sw.maxA, minV: sw.minN, maxV: sw.maxN },
    };
  }

  const isLeft = spec.wall === 'left';
  const uWall = isLeft ? -spec.roomW * 0.5 + halfWall : spec.roomW * 0.5 - halfWall;
  const inSign: 1 | -1 = (isLeft ? 1 : -1) * (swingIn ? 1 : -1) as 1 | -1;
  const sw = sweptLeafBounds(spec.pos, spec.width, uWall, inSign, openRad, hinge);
  return {
    wall: spec.wall,
    pos: spec.pos,
    passage: {
      minU: uWall - PASSAGE_DEPTH,
      maxU: uWall + PASSAGE_DEPTH,
      minV: spec.pos - halfPass,
      maxV: spec.pos + halfPass,
    },
    sweep: { minU: sw.minN, maxU: sw.maxN, minV: sw.minA, maxV: sw.maxA },
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Interior spatial layout solver for a rectangular room.
 * Enforces inner wall clamping, DoorZone keep-out (passage + swing sweep),
 * >= 0.12 m separation between objects, and >= 0.80 m entry walkway clearance.
 */
export class RoomPlanner {
  readonly roomW: number;
  readonly roomD: number;
  readonly wallT: number;
  readonly wallPad: number;
  readonly minGap: number;
  readonly walkwayW: number;
  /** Net usable interior rectangle after subtracting wallT + wallPad (default 0.04 m). */
  readonly inner: Aabb2;
  readonly doors: DoorZone[];
  readonly occupied: Aabb2[] = [];

  constructor(roomW: number, roomD: number, opts: RoomPlannerOptions = {}) {
    this.roomW = roomW;
    this.roomD = roomD;
    this.wallT = opts.wallT ?? DEFAULT_WALL_T;
    this.wallPad = opts.wallPad ?? DEFAULT_WALL_PAD;
    this.minGap = opts.minGap ?? DEFAULT_MIN_GAP;
    this.walkwayW = opts.walkwayW ?? DEFAULT_WALKWAY_W;
    const inset = this.wallT + this.wallPad;
    this.inner = {
      minU: -roomW * 0.5 + inset,
      maxU: roomW * 0.5 - inset,
      minV: -roomD * 0.5 + inset,
      maxV: roomD * 0.5 - inset,
    };
    this.doors = opts.doors ? [...opts.doors] : [];
  }

  /** Register an additional door keep-out zone. */
  addDoor(zone: DoorZone): void {
    this.doors.push(zone);
  }

  /** Reserve a fixed floor region (stairwell, car lift, machinery, etc.). */
  reserve(box: Aabb2): void {
    this.occupied.push({ ...box });
  }

  /** Entry walkway corridor (width >= walkwayW = 0.80 m) leading from a door toward room centre. */
  private doorCorridor(d: DoorZone): Aabb2 {
    const hw = this.walkwayW * 0.5;
    const midU = (this.inner.minU + this.inner.maxU) * 0.5;
    const midV = (this.inner.minV + this.inner.maxV) * 0.5;
    const p = d.passage;
    const cu = d.pos !== undefined && (d.wall === 'front' || d.wall === 'back') ? d.pos : (p.minU + p.maxU) * 0.5;
    const cv = d.pos !== undefined && (d.wall === 'left' || d.wall === 'right') ? d.pos : (p.minV + p.maxV) * 0.5;

    // Infer wall if caller constructed DoorZone manually without wall metadata
    let wall = d.wall;
    if (!wall) {
      const df = Math.abs((p.minV + p.maxV) * 0.5 - (-this.roomD * 0.5 + this.wallT * 0.5));
      const db = Math.abs((p.minV + p.maxV) * 0.5 - (this.roomD * 0.5 - this.wallT * 0.5));
      const dl = Math.abs((p.minU + p.maxU) * 0.5 - (-this.roomW * 0.5 + this.wallT * 0.5));
      const dr = Math.abs((p.minU + p.maxU) * 0.5 - (this.roomW * 0.5 - this.wallT * 0.5));
      const m = Math.min(df, db, dl, dr);
      wall = m === df ? 'front' : m === db ? 'back' : m === dl ? 'left' : 'right';
    }

    const reach = 1.65;
    if (wall === 'front') {
      const vEnd = Math.min(this.inner.minV + reach, midV);
      return { minU: cu - hw, maxU: cu + hw, minV: this.inner.minV, maxV: Math.max(this.inner.minV, vEnd) };
    }
    if (wall === 'back') {
      const vStart = Math.max(this.inner.maxV - reach, midV);
      return { minU: cu - hw, maxU: cu + hw, minV: Math.min(this.inner.maxV, vStart), maxV: this.inner.maxV };
    }
    if (wall === 'left') {
      const uEnd = Math.min(this.inner.minU + reach, midU);
      return { minU: this.inner.minU, maxU: Math.max(this.inner.minU, uEnd), minV: cv - hw, maxV: cv + hw };
    }
    const uStart = Math.max(this.inner.maxU - reach, midU);
    return { minU: Math.min(this.inner.maxU, uStart), maxU: this.inner.maxU, minV: cv - hw, maxV: cv + hw };
  }

  /** Validate whether `box` satisfies all containment, DoorZone, separation, and walkway invariants. */
  canPlace(box: Aabb2): boolean {
    if (!aabbContains(this.inner, box)) return false;
    for (let i = 0; i < this.doors.length; i++) {
      const d = this.doors[i];
      if (aabbOverlap(box, d.passage, 0)) return false;
      if (aabbOverlap(box, d.sweep, 0)) return false;
      if (aabbOverlap(box, this.doorCorridor(d), 0)) return false;
    }
    for (let i = 0; i < this.occupied.length; i++) {
      if (aabbOverlap(box, this.occupied[i], this.minGap)) return false;
    }
    return true;
  }

  /**
   * Place a piece of width `w` (along wall) and depth `d` (out from wall) against `wall`
   * near coordinate `along` (u for back/front, v for left/right).
   * Auto-clamps inside `inner`, checks DoorZones/separation/walkway, and tries alternating
   * +/-0.20 m wall-slide fallback along the same wall. Records AABB into `occupied` on success.
   */
  placeWall(wall: WallSide, along: number, w: number, d: number, pad = DEFAULT_WALL_PAD): PlacedPose | null {
    const extra = Math.max(0, pad - this.wallPad);
    const horizontal = wall === 'back' || wall === 'front';
    const lo = (horizontal ? this.inner.minU : this.inner.minV) + extra + w * 0.5;
    const hi = (horizontal ? this.inner.maxU : this.inner.maxV) - extra - w * 0.5;
    if (lo > hi + 1e-6) return null;

    const fixed =
      wall === 'back'
        ? this.inner.maxV - extra - d * 0.5
        : wall === 'front'
          ? this.inner.minV + extra + d * 0.5
          : wall === 'left'
            ? this.inner.minU + extra + d * 0.5
            : this.inner.maxU - extra - d * 0.5;

    const yaw = wall === 'back' ? 0 : wall === 'front' ? Math.PI : wall === 'left' ? Math.PI * 0.5 : -Math.PI * 0.5;
    const start = clamp(along, lo, hi);

    const tryPos = (a: number): PlacedPose | null => {
      if (a < lo - 1e-6 || a > hi + 1e-6) return null;
      const clamped = clamp(a, lo, hi);
      const u = horizontal ? clamped : fixed;
      const v = horizontal ? fixed : clamped;
      const box = horizontal ? aabb2(u, v, w * 0.5, d * 0.5) : aabb2(u, v, d * 0.5, w * 0.5);
      if (!this.canPlace(box)) return null;
      this.occupied.push(box);
      return { u, v, yaw };
    };

    const first = tryPos(start);
    if (first) return first;

    const maxSpan = Math.max(hi - start, start - lo);
    const steps = Math.ceil(maxSpan / SLIDE_STEP) + 1;
    for (let k = 1; k <= steps; k++) {
      const delta = k * SLIDE_STEP;
      const plus = tryPos(start + delta);
      if (plus) return plus;
      const minus = tryPos(start - delta);
      if (minus) return minus;
    }

    // Final exact endpoint probes in case lo/hi sit between 0.20 m grid increments
    return tryPos(hi) ?? tryPos(lo);
  }

  /**
   * Validate and place a free-standing object at (u, v, yaw) with footprint (w × d).
   * Records rotated AABB into `occupied` on success, or returns null without mutating state.
   */
  placeFree(u: number, v: number, yaw: number, w: number, d: number): PlacedPose | null {
    const box = rotatedAabb2(u, v, yaw, w, d);
    if (!this.canPlace(box)) return null;
    this.occupied.push(box);
    return { u, v, yaw };
  }
}
