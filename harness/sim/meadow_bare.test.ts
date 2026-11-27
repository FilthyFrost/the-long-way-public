// Differential shader-coordinate and conservative rejection checks.
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { Meadow } from '../../src/game/scene/meadow';
import { meadowTileDead, type MeadowBareInput } from '../../src/game/scene/meadowBare';

const f = Math.fround;
const definitions = [
  { cell: 256 / 4096, tileSize: 3 }, { cell: 256 / 2560, tileSize: 6.4 },
  { cell: 256 / 1152, tileSize: 16 }, { cell: 256 / 300, tileSize: 40.96 },
];
const mod = (v: number, n: number) => ((v % n) + n) % n;
function fixture(extra: Partial<MeadowBareInput> = {}): MeadowBareInput {
  const a = new Float32Array(144 * 144 * 2);
  for (let k = 1; k < a.length; k += 2) a[k] = 16;
  return { a, n: 144, i0: -72, j0: -72, originX: 0, originZ: 0, tileX: 0, tileZ: 0, ...definitions[0], ...extra };
}
// Literal transcription of shader coordinate arithmetic, rounding each float32 operation.
function sampleAxis(tile: number, origin: number, cell: number, c: number, random: number): number {
  const lc = Math.floor(f(f(f(tile) / cell) + .5)) + c;
  const xz = f(f(f(lc) + random) * cell);
  return f(f(xz - f(origin)) * .5);
}
function sampledCorners(input: MeadowBareInput): Set<number> {
  const p = Math.round(input.tileSize / input.cell), cell = f(Number(input.cell.toFixed(4)));
  const xs = new Set<number>(), zs = new Set<number>();
  for (let c = 0; c < p; c++) for (const random of [0, .125, .5, .875, 1 - 2 ** -24]) {
    const x = sampleAxis(input.tileX, input.i0 * 2 - input.originX, cell, c, random);
    const z = sampleAxis(input.tileZ, input.j0 * 2 - input.originZ, cell, c, random);
    if (x >= 0 && x < 143) { xs.add(Math.floor(x)); xs.add(Math.floor(x) + 1); }
    if (z >= 0 && z < 143) { zs.add(Math.floor(z)); zs.add(Math.floor(z) + 1); }
  }
  const corners = new Set<number>();
  for (const x of xs) for (const z of zs) corners.add((z * 144 + x));
  return corners;
}

describe('whole meadow tile rejection without removing live blades', () => {
  it('bounds every cell, rounded CELL, both signs, rebases and all map edges', () => {
    for (const def of definitions) for (const origin of [-4096, -256, 0, 256, 8192]) {
      const i0 = Math.floor(origin / 2) - 72;
      for (const tile of [-146, -144, -143.99999, -72.37, -.00001, 0, .00001, 72.37, 141.99999, 143, 144]) {
        const input = fixture({ ...def, i0, j0: i0, originX: origin, originZ: origin, tileX: tile, tileZ: -tile });
        const result = meadowTileDead(input), corners = sampledCorners(input);
        if (result.reason === 'outside') { expect(corners.size).toBe(0); continue; }
        expect(result.reason).toBe('bare');
        const [x0, z0, x1, z1] = result.rect!;
        for (const corner of corners) {
          const x = corner % 144, z = Math.floor(corner / 144);
          expect(x >= x0 && x <= x1 && z >= z0 && z <= z1).toBe(true);
        }
      }
    }
  });

  it('requires every conservative queried corner to be bare, including toroidal wrap', () => {
    for (const i0 of [-145, -144, -143, -1, 0, 1, 143, 144]) {
      const input = fixture({ i0, j0: i0, originX: i0 * 2 + 144, originZ: i0 * 2 + 144 });
      const r = meadowTileDead(input); expect(r.dead).toBe(true);
      const [x0, z0, x1, z1] = r.rect!;
      for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
        const at = (mod(i0 + z, 144) * 144 + mod(i0 + x, 144)) * 2 + 1;
        input.a[at] = 15.499; expect(meadowTileDead(input).dead).toBe(false);
        input.a[at] = 15.5; expect(meadowTileDead(input).dead).toBe(true);
        input.a[at] = 16;
      }
    }
  });

  it('falls through on unknown map state, nonfinite data and unacknowledged writes', () => {
    for (const extra of [{ i0: -0x7fffffff }, { originX: Infinity }, { tileX: 40000 }, { cell: NaN }, { n: 143 }]) {
      expect(meadowTileDead(fixture(extra)).dead).toBe(false);
    }
    const input = fixture(), r = meadowTileDead(input), [x, z] = r.rect!;
    const at = (mod(input.j0 + z, 144) * 144 + mod(input.i0 + x, 144)) * 2 + 1;
    input.uploaded = input.a.slice();
    input.a[at] = 17; expect(meadowTileDead(input).reason).toBe('unknown');
    input.a[at] = NaN; expect(meadowTileDead(input).dead).toBe(false);
    input.a[at] = Infinity; expect(meadowTileDead(input).dead).toBe(false);
    input.a[at] = 16; expect(meadowTileDead(input).dead).toBe(true);
  });

  it('compacting whole tiles retains every surviving per-cell instance identity', () => {
    for (const def of definitions) {
      const p = Math.round(def.tileSize / def.cell), per = Math.floor(p * p * .71);
      const old = [{ id: 0 }, { id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }];
      const retained = old.filter(t => t.id !== 0 && t.id !== 2);
      for (let slot = 0; slot < retained.length; slot++) for (let c = 0; c < per; c++) {
        const oldInstance = retained[slot].id * per + c, newInstance = slot * per + c;
        const originalC = oldInstance - Math.floor(oldInstance / per) * per;
        const compactC = newInstance - Math.floor(newInstance / per) * per;
        expect(compactC).toBe(originalC);
        expect(retained[Math.floor(newInstance / per)]).toBe(old[Math.floor(oldInstance / per)]);
      }
    }
  });
});

it('uses current producer data only for acknowledged uploads and falls through on raw edits/schema changes', () => {
  vi.stubGlobal('location', { search: '?meadowbare=1' });
  let frame!: () => void;
  const camera = new THREE.PerspectiveCamera(65, 1, .1, 1000);
  camera.position.set(0, 2, 5); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
  const core = { scene: new THREE.Scene(), camera, origin: { x: 0, y: 0, z: 0 }, onFrame: (f: () => void) => { frame = f; return () => {}; } };
  const world = { seed: 7, spine: { lift: 0 }, shape: (_x: number, _z: number, p: { bed: number }) => { p.bed = 0; } };
  const meadow = new Meadow(core as unknown as ConstructorParameters<typeof Meadow>[0], world as unknown as ConstructorParameters<typeof Meadow>[1], 1);
  try {
    const m = meadow.map; m.i0 = m.j0 = -72;
    const write = (v: number) => { for (let k = 1; k < m.a.length; k += 2) m.a[k] = v; };
    write(0); m.dirty = true; frame();
    const baseline = meadow.bareStats.rings.near.tested;
    expect(baseline).toBeGreaterThan(0); expect(meadow.bareStats.rings.near.rejected).toBe(0);
    write(16); frame(); // GPU still has live data: unacknowledged raw edit cannot remove it.
    expect(meadow.bareStats.rings.near.rejected).toBe(0);
    m.dirty = true; frame(); // Upcoming upload and current origin are used in this frame.
    expect(m.dirty).toBe(false); expect(meadow.bareStats.rings.near.rejected).toBe(baseline);
    frame(); expect(meadow.bareStats.rings.near.rejected).toBe(baseline);
    const physical = m.a.slice(), version = m.texA.version;
    expect(meadow.setBarePruningEnabled(false).enabled).toBe(false);
    expect(meadow.setBarePruningEnabled(true).rings.near.rejected).toBe(baseline);
    expect(m.texA.version).toBe(version); expect(m.a).toEqual(physical);
    m.texA.needsUpdate = true; frame(); // Unknown publisher/version: fall through.
    expect(meadow.bareStats.rings.near.tested).toBe(0);
    m.dirty = true; frame(); expect(meadow.bareStats.rings.near.rejected).toBe(baseline);
    m.texA.flipY = true; frame(); expect(meadow.bareStats.rings.near.tested).toBe(0);
    m.texA.flipY = false; m.i0 = -0x7fffffff; frame(); expect(meadow.bareStats.rings.near.rejected).toBe(0);
  } finally { meadow.dispose(); vi.unstubAllGlobals(); }
});
