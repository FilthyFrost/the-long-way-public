/**
 * The wheels' ground with the places' floors on it (docs/MODCAR.md §20, B5): a building stands on a level plinth a
 * hand above the land (core/world/sites.ts), and a vehicle in it — a wreck on a workshop's lift, a car driven in
 * through the gate — rolls on that floor, not on the land under it (the plinth's box would hold it out, and threw
 * a wreck laid on it out of the door). Where a wheel is over a floor whose top stands no more than a kerb above
 * the land (or above the vehicle's current supporting height, e.g. climbing a garage entrance ramp or resting on a
 * sloped garage floor), the floor is its ground; a higher outdoor platform (a porch, a jetty's deck over the water,
 * a tall loading dock approached from ground level) remains a wall to it.
 * The floors near are kept by the cell, asked for again now and then (the places come and go as one drives).
 */
import { Surface, type Ground, type GroundSample } from '../../core/world/ground';
import type { Solid, SolidSource } from '../../core/world/solids';

/** how far above the land (or above a vehicle's current support height) a floor's top may stand and still be stepped onto (m): a kerb's height */
export const FLOOR_STEP = 0.35;
/** B5: max elevation (m) above sloped raw terrain for drivable indoor garage floors, aprons, ramps, and wide prefab ground slabs */
export const INDOOR_FLOOR_STEP = 1.8;
/** the side of a cell the floors are kept by (m), and how long they are kept (s) */
const CELL = 8;
const KEEP_S = 1;

/**
 * True when `s` is a drivable building/garage floor slab, entrance apron, or stepped entrance ramp (`:building`,
 * `:apron`, `:ramp`, or wide ground-level `:prefab` room/garage slab) that must support vehicles even when raw
 * terrain slopes > `FLOOR_STEP` beneath it, without turning outdoor porches, jetties, watchtower decks, shelves,
 * benches, or upper storeys into vehicle ground.
 */
export function isDriveFloor(s: Solid): boolean {
  if (!s.floor) return false;
  const tag = s.tag;
  if (tag.endsWith(':building') || tag.endsWith(':apron') || tag.endsWith(':ramp')) return true;
  if (tag.endsWith(':prefab')) {
    const thick = s.y1 - s.y0;
    // Wide ground-level room/garage/container/walkway slabs (excludes narrow shelves, stairs, and benches)
    if (s.hx >= 1.0 && s.hz >= 1.0 && thick >= 0.25) return true;
    // Wide garage entrance threshold aprons (e.g. starter/factory2 `{hx: 2.1, hz: 0.25, thick: 0.42..0.67}`)
    const major = Math.max(s.hx, s.hz);
    const minor = Math.min(s.hx, s.hz);
    if (major >= 1.8 && minor >= 0.2 && thick >= 0.35 && thick <= 0.75) return true;
  }
  return false;
}

export class FloorGround implements Ground {
  private readonly cells = new Map<string, { at: number; floors: Solid[] }>();
  private readonly near: Solid[] = [];

  constructor(
    private readonly land: Ground,
    private readonly solids: SolidSource,
    /** the game's clock (s) */
    private readonly now: () => number,
  ) {}

  sample(x: number, z: number, out: GroundSample): void {
    this.sampleAt(x, z, out);
  }

  /**
   * Sample ground at `(x, z)` with optional vehicle-height context (`refY`: current wheel/support elevation;
   * `bodyBottom`: current chassis bottom elevation).
   * - Without `refY` (spawn / static queries): accepts floors `<= FLOOR_STEP` above raw terrain, plus drivable
   *   indoor garage/apron/ramp slabs (`isDriveFloor`) up to `INDOOR_FLOOR_STEP` above dipped terrain.
   * - With `refY` (live vehicle physics): allows stepping smoothly onto floors up to `max(landH, refY) + FLOOR_STEP`
   *   or already beneath the chassis (`bodyBottom + 0.08`), preserving outdoor step-up collision against high porches,
   *   docks, and side edges of elevated aprons while keeping sloped-garage and ramp-climbing vehicles fully supported.
   */
  sampleAt(x: number, z: number, out: GroundSample, refY?: number, bodyBottom = -Infinity): void {
    this.land.sample(x, z, out);
    const floors = this.floorsAt(x, z);
    if (!floors.length) return;
    const landH = out.h;
    let top = -Infinity;
    for (let i = 0; i < floors.length; i++) {
      const s = floors[i];
      if (s.y1 <= landH || s.y1 <= top || !overSolid(s, x, z)) continue;
      if (refY !== undefined) {
        if (s.tag.endsWith(':prefab') && s.y1 - s.y0 < 0.08) continue;
        const stepCap = Math.max(landH, refY) + FLOOR_STEP;
        const ceiling = isDriveFloor(s) ? Math.max(stepCap, bodyBottom + 0.25) : stepCap;
        if (s.y1 > ceiling) continue;
      } else {
        const step = s.y1 - landH;
        if (step > FLOOR_STEP && (!isDriveFloor(s) || step > INDOOR_FLOOR_STEP)) continue;
      }
      top = s.y1;
    }
    if (top === -Infinity) return;
    // a floor is level, and concrete
    out.h = top;
    out.nx = 0;
    out.ny = 1;
    out.nz = 0;
    out.surface = Surface.Asphalt;
    out.mu = 1;
    out.rr = 0.014;
  }

  /**
   * The top of the highest floor over (x, z) that is not above `fromY` (−∞: none): what a thing let fall from that
   * height comes to rest on (loose.ts: a fish swung onto a jetty's deck, docs/V3/plan/fishing.md) — a porch, a
   * jetty's deck over the water, however high above the land under it it stands.
   */
  floorTop(x: number, z: number, fromY: number): number {
    const floors = this.floorsAt(x, z);
    let top = -Infinity;
    for (const s of floors) if (s.y1 <= fromY + 0.05 && s.y1 > top && overSolid(s, x, z)) top = s.y1;
    return top;
  }

  /**
   * B5: Top of the highest drivable indoor/garage/apron/ramp floor slab over `(x, z)` not above `maxY` (−∞: none).
   */
  driveFloorTop(x: number, z: number, maxY = Infinity): number {
    const floors = this.floorsAt(x, z);
    let top = -Infinity;
    for (let i = 0; i < floors.length; i++) {
      const s = floors[i];
      if (!isDriveFloor(s) || s.y1 > maxY + 0.05 || s.y1 <= top || !overSolid(s, x, z)) continue;
      top = s.y1;
    }
    return top;
  }

  /** the floors in the cell (x, z) is in (asked for again after KEEP_S) */
  private floorsAt(x: number, z: number): Solid[] {
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    const key = `${cx},${cz}`;
    const t = this.now();
    const c = this.cells.get(key);
    if (c && t - c.at < KEEP_S && t >= c.at) return c.floors;
    if (this.cells.size > 64) for (const [k, v] of this.cells) if (t - v.at > KEEP_S * 4 || t < v.at) this.cells.delete(k);
    const n = this.near;
    n.length = 0;
    this.solids.solidsNear((cx + 0.5) * CELL, (cz + 0.5) * CELL, CELL * 0.75, n);
    const floors = n.filter((s) => s.floor);
    this.cells.set(key, { at: t, floors });
    return floors;
  }
}

/** is (x, z) over the solid's plan (a box along its heading, or a round post) */
export function overSolid(s: Solid, x: number, z: number): boolean {
  const dx = x - s.x;
  const dz = z - s.z;
  if (s.hz === 0) return dx * dx + dz * dz <= s.hx * s.hx;
  const c = Math.cos(s.yaw);
  const sn = Math.sin(s.yaw);
  const u = dx * c + dz * sn;
  const v = -dx * sn + dz * c;
  return Math.abs(u) <= s.hx && Math.abs(v) <= s.hz;
}
