/**
 * The painted crowns (docs/V3/nodes/L-landscape.md, the sample stretch; scene/crowns/): trees grown as a
 * background painter paints them, and handed over by the scatter tiles to a view of their own.
 *
 *   the growers are pure: the same seed and shape grow the same tree, to the vertex; every level of a tree has
 *   the same frame (its clumps stand where the nearest level's do, fewer of them, with fewer and bigger sprays);
 *   every species stays within its budget of triangles at each level, and its leaves run the height of its
 *   crown with no gap (a tall crown is not a ball floating over a bare stem);
 *   a scatter tile asked to hand its crowns over draws none of those trees itself and loses none: what it hands
 *   over and what it still draws are, together, what it draws when no crowns are asked for; the far tiles keep
 *   their existing density mask;
 *   a tile set again under the same key is not taken back by the one it replaced.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LAYER_TREE } from '../../src/core/world/flora';
import { PLANTS } from '../../src/core/world/plants';
import { SpineSample } from '../../src/core/world/spine';
import { World } from '../../src/core/world/terrain';
import { CROWN_LEVELS, growBroadleaf, growConifer } from '../../src/game/scene/crowns/grow';
import { CROWN_STRIDE, type CrownLookup } from '../../src/game/scene/crowns/crownData';
import { bakeCrown } from '../../src/game/scene/crowns/crownAtlas';
import { paintedFamily, CROWN_PAINT } from '../../src/game/scene/crowns/palette';
import { ECO_TREE_FAMILIES } from '../../src/core/world/data/ecoProfiles';
import { FLORA } from '../../src/core/world/floraTables';
import { growSpeciesModel, crownBudget, crownSpecies, SPECIES } from '../../src/game/scene/crowns/species';
import { LOD_CLOSE, LOD_FAR, LOD_MID, LOD_NEAR, buildFloraScatter, type FloraLod } from '../../src/game/scene/floraScatter';
import { plantRegistry } from '../../src/game/scene/plantRegistry';
import * as THREE from 'three';
import { CROWN_MID, CROWN_NEAR, CrownView } from '../../src/game/scene/crowns/crownView';
import type { RenderCore } from '../../src/game/render/core';

/** the crowns as the scatter sees them, without a renderer */
function lookup(): CrownLookup {
  const species = [...crownSpecies().values()];
  const index = new Map(species.map((s, i) => [s.family, i]));
  return {
    speciesOf: (f) => index.get(f) ?? -1,
    measure: (i) => ({ height: species[i].height, radius: species[i].radius, small: species[i].def.small === true }),
    variants: (i) => species[i].models.length,
  };
}

describe('painted crowns · the growers', () => {
  it('grow the same tree from the same seed, to the vertex', () => {
    const shape = SPECIES.broadleaf.variants[0].grow;
    if (shape.kind !== 'broadleaf') throw new Error('broadleaf');
    const a = growBroadleaf(51, shape.shape, 0);
    const b = growBroadleaf(51, shape.shape, 0);
    expect(Array.from(a.geometry.getAttribute('position').array)).toEqual(Array.from(b.geometry.getAttribute('position').array));
    const c = SPECIES.conifer.variants[0].grow;
    if (c.kind !== 'conifer') throw new Error('conifer');
    expect(Array.from(growConifer(211, c.shape, 1).geometry.getAttribute('position').array)).toEqual(Array.from(growConifer(211, c.shape, 1).geometry.getAttribute('position').array));
  });

  it('bakes the same silhouette, surface normals, depth and paint from the same grown variant', () => {
    const variants = crownSpecies().get('broadleaf')!.models;
    const bake = (variant: number) => bakeCrown(variants[variant][2].geometry);
    const a = bake(0), b = bake(0);
    expect(Buffer.compare(a.normals, b.normals)).toBe(0);
    expect(Buffer.compare(a.paint, b.paint)).toBe(0);
    expect(Buffer.compare(a.normals, bake(1).normals)).not.toBe(0);
    for (let view = 0; view < 16; view++) {
      const side = a.width / 4;
      let area = 0;
      for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
        const i = (Math.floor(view / 4) * side + y) * a.width + (view % 4) * side + x;
        if (a.normals[i * 4 + 3]) area++;
      }
      expect(area).toBeGreaterThan(side);
      expect(area).toBeLessThan(side * side);
    }
  });

  it('keeps exposed branches behind snowy deciduous leaves and preserves solid part IDs', () => {
    const tree = bakeCrown(crownSpecies().get('broadleaf')!.models[0][2].geometry);
    expect(tree.height).toBe(tree.width * 2);
    const winter = tree.width * tree.width * 4;
    let branches = 0;
    for (let i = winter; i < tree.paint.length; i += 4) {
      if (!tree.normals[i + 3]) continue;
      branches++;
      expect(tree.paint[i + 2]).toBe(0);
    }
    expect(branches).toBeGreaterThan(0);
    const palm = bakeCrown(crownSpecies().get('coconut_palm')!.models[0][2].geometry);
    expect(palm.paint.some((v, i) => (i % 4 === 2) && v >= 3 * 32)).toBe(true);
  });

  it('grows two deterministic, budgeted variants for every tree named in a region', () => {
    for (const family of ECO_TREE_FAMILIES) expect(SPECIES[family], family).toBeDefined();
    for (const table of Object.values(FLORA)) for (const row of table.trees) {
      const plant = PLANTS.find(p => p.id === row.plant)!;
      expect(SPECIES[paintedFamily(plant.id, plant.model)], row.plant).toBeDefined();
    }
    for (const s of crownSpecies().values()) {
      expect(s.models.length).toBeGreaterThanOrEqual(2);
      const limits = [6500,1800,1100].map(n => n * (s.def.small ? 0.4 : 1));
      for (const [v, levels] of s.models.entries()) for (const [l, m] of levels.entries()) {
        const shape = s.def.variants[v];
        const again = growSpeciesModel(shape.grow,shape.seed,l);
        const positions = m.geometry.getAttribute('position').array;
        expect(Buffer.from(again.geometry.getAttribute('position').array.buffer).equals(Buffer.from(positions.buffer))).toBe(true);
        expect(m.triangles, s.family).toBeLessThanOrEqual(limits[l]);
        again.geometry.dispose();
        if (CROWN_PAINT[s.family]?.autumn !== undefined) {
          const bare = growSpeciesModel(shape.grow,shape.seed,l,true);
          expect(bare.geometry.getAttribute('aPart').array.every(part => part === 0),s.family).toBe(true);
          expect(bare.radius).toBeGreaterThan(0);
          expect(bare.triangles,s.family).toBeLessThanOrEqual(limits[l]);
          bare.geometry.dispose();
        }
      }
    }
  });

  it('keep every species within its budget at each level, the levels ever lighter', () => {
    const budget = crownBudget();
    // (triangles: the nearest level within some 70 m, the second to 200 m, the third beyond)
    const most = [6500, 1800, 1100];
    for (const [family, levels] of Object.entries(budget)) {
      for (let l = 0; l < CROWN_LEVELS.length; l++) expect(levels[l], `${family} level ${l}`).toBeLessThanOrEqual(most[l] * (SPECIES[family].small ? 0.4 : 1));
      expect(levels[1], family).toBeLessThan(levels[0] * 0.4);
      expect(levels[2], family).toBeLessThan(levels[1]);
    }
  });

  it('anchors each broadleaf mass to visible wood at the close level', () => {
    for (const s of crownSpecies().values()) {
      for (const [variant, models] of s.models.entries()) {
        const shape = s.def.variants[variant].grow;
        if (shape.kind !== 'broadleaf' || shape.shape.boughWood === false) continue;
        const geo = models[0].geometry;
        const p = geo.getAttribute('position');
        const part = geo.getAttribute('aPart');
        const wood: THREE.Vector3[] = [];
        for (let i=0; i<p.count; i++) {
          if (part.getX(i) === 0) wood.push(new THREE.Vector3().fromBufferAttribute(p,i));
          if (part.getX(i) !== 1) continue;
          const points: THREE.Vector3[] = [];
          while (i<p.count && part.getX(i) === 1) points.push(new THREE.Vector3().fromBufferAttribute(p,i++));
          const ball = new THREE.Sphere().setFromPoints(points);
          const distance = Math.min(...wood.map(v=>v.distanceTo(ball.center)));
          expect(distance, s.family).toBeLessThan(ball.radius*1.65+0.3);
        }
      }
    }
  });

  it('run the leaves of every crown up its whole height, with no gap a metre and more wide', () => {
    for (const s of crownSpecies().values()) {
      for (const [v, levels] of s.models.entries()) {
        for (const [l, m] of levels.entries()) {
          const pos = m.geometry.getAttribute('position');
          const part = m.geometry.getAttribute('aPart');
          let lo = Infinity;
          let hi = -Infinity;
          const ys: number[] = [];
          for (let i = 0; i < pos.count; i++) {
            if (part.getX(i) < 0.5) continue;
            const y = pos.getY(i);
            ys.push(y);
            lo = Math.min(lo, y);
            hi = Math.max(hi, y);
          }
          ys.sort((a, b) => a - b);
          let gap = 0;
          for (let i = 1; i < ys.length; i++) gap = Math.max(gap, ys[i] - ys[i - 1]);
          expect(gap, `${s.family} variant ${v} level ${l}: leaves ${lo.toFixed(1)}–${hi.toFixed(1)} m`).toBeLessThan(Math.max(1, (hi - lo) * 0.12));
          // (and the crown stands on the tree, not under the ground)
          expect(lo, `${s.family} ${v} ${l}`).toBeGreaterThan(-0.5);
        }
      }
    }
  });
});

describe('painted crowns · the scatter hands them over', () => {
  const world = new World(7, { worldVersion: 2, startBiome: 'forest' });
  const reg = plantRegistry();
  const crowns = lookup();

  /** the tiles of a stretch of road: a forest's and a plain's */
  const tiles: [number, number][] = [];
  for (const s of [2000, 4000, 6000]) {
    const st = new SpineSample();
    world.spine.at(s, st);
    const p = { x: st.x, z: st.z };
    for (const [dx, dz] of [
      [0, 0],
      [1, 0],
      [0, 1],
      [-1, 0],
    ]) tiles.push([Math.floor(p.x / 128) + dx, Math.floor(p.z / 128) + dz]);
  }

  const count = (b: { count: number }[]): number => b.reduce((a, x) => a + x.count, 0);

  for (const lod of [LOD_NEAR, LOD_CLOSE, LOD_MID, LOD_FAR] as FloraLod[]) {
    it(`at level ${lod}: what is handed over and what is still drawn are what is drawn without crowns`, () => {
      let handed = 0;
      for (const [tx, tz] of tiles) {
        const plain = buildFloraScatter(world, reg, tx, tz, lod, false, null);
        const n0 = count(plain.batches);
        const withCrowns = buildFloraScatter(world, reg, tx, tz, lod, false, crowns);
        const n1 = count(withCrowns.batches);
        expect(n1 + withCrowns.crownCount, `tile ${tx},${tz}`).toBe(n0);
        handed += withCrowns.crownCount;
        // The flora tile's per-plant variation is passed unchanged to both renderers.
        const identities = (s: typeof plain) => s.batches.flatMap(batch =>
          Array.from({ length: batch.count }, (_, i) => batch.lie[i * 4 + 2]));
        const actual = identities(withCrowns);
        for (let i = 0; i < withCrowns.crownCount; i++) actual.push(withCrowns.crowns![i * CROWN_STRIDE + 12]);
        expect(actual.sort((a, b) => a - b)).toEqual(identities(plain).sort((a, b) => a - b));
        // every crown handed over is of a species, in the tile, standing on the land
        const c = withCrowns.crowns;
        for (let i = 0; i < withCrowns.crownCount; i++) {
          const o = i * CROWN_STRIDE;
          expect(c![o + 6]).toBeGreaterThanOrEqual(0);
          expect(Math.floor(c![o] / 128)).toBe(tx);
          expect(Math.floor(c![o + 2] / 128)).toBe(tz);
          expect(c![o + 15]).toBeGreaterThan(0.5);
          expect(Number.isFinite(c![o + 1])).toBe(true);
        }
      }
      expect(handed).toBeGreaterThan(0);
    });
  }

  it('hands over every tree of a crowned family at the three nearer levels, and draws the rest', () => {
    const [tx, tz] = tiles[0];
    const t = world.flora!.tile(LAYER_TREE, tx, tz);
    let crowned = 0;
    for (let i = 0; i < t.n; i++) if (reg.draws[t.plant[i]].drawn && crowns.speciesOf(PLANTS[t.plant[i]].model) >= 0) crowned++;
    const s = buildFloraScatter(world, reg, tx, tz, LOD_MID, false, crowns);
    // (at the middle level the shrubs stay the atlas's: what is handed over is the crowned trees, all of them)
    expect(s.crownCount).toBe(crowned);
  });
});

describe('painted crowns · the view', () => {
  // (far pictures baked in the frame that wants them, as in the harness's stepped frames: these are about what is
  // drawn where; the bake in play, later and then shown, has a test of its own below)
  beforeEach(() => {
    CrownView.bakeAtOnce = true;
  });
  afterEach(() => {
    CrownView.bakeAtOnce = false;
  });
  it('keeps one logical tree and complementary draws across both fade bands', () => {
    const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 5000);
    const origin = { x: 0, y: 0, z: 0 };
    const view = new CrownView({ camera, origin } as unknown as RenderCore);
    const data = Float32Array.of(0, 0, 0, 0, 1, 1, 0, 0, 0, 0, -1, 0, 0.5, 0, 4, 10);
    view.setTile('a', data, 1);
    for (const [range, expected] of [[25, [0]], [CROWN_NEAR, [-CROWN_NEAR, CROWN_NEAR]], [100, [0]], [CROWN_MID, [-CROWN_MID, CROWN_MID]], [260, [0]]] as const) {
      camera.position.set(0, 4, range);
      view.update();
      const draws = view.group.children.filter(m => m.visible && m.layers.mask === 1) as THREE.InstancedMesh[];
      expect(draws.map(m => m.geometry.getAttribute('aFade').getX(0) || 0).sort((a, b) => a - b)).toEqual([...expected]);
      expect(view.drawn.levels.reduce((a, b) => a + b, 0)).toBe(1);
      if (range === 260) expect(view.drawn.triangles).toBe(2);
    }
    origin.x = 25;
    camera.position.x -= 25;
    view.update();
    const far = view.group.children.find(m => m.visible && m.layers.mask === 1) as THREE.InstancedMesh;
    expect(far.instanceMatrix.array[12]).toBe(-25);
    view.dispose();
  });

  it('in play grows a species and bakes its far pictures later, and draws its trees once they are in, never a tree without its picture', async () => {
    CrownView.bakeAtOnce = false;
    const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 5000);
    const view = new CrownView({ camera, origin: { x: 0, y: 0, z: 0 } } as unknown as RenderCore);
    view.setTile('a', Float32Array.of(0, 0, 0, 0, 1, 1, 0, 0, 0, 0, -1, 0, 0.5, 0, 4, 10), 1);
    camera.position.set(0, 4, 260);
    view.update();
    const far = (): THREE.InstancedMesh[] => view.group.children.filter((m) => m.visible && m.layers.mask === 1) as THREE.InstancedMesh[];
    // (its species not grown yet: nothing drawn, nothing baked — only its growing asked for)
    expect(far()).toHaveLength(0);
    expect(view.growStats.grown).toBe(0);
    expect(view.pendingBakes).toBe(1);
    // (no worker here: grown and baked between frames, a picture for each variant, the layers of one array; the
    // frames after draw the tree)
    const variants = view.variants(0);
    for (let i = 0; i < 300 && far().length === 0; i++) {
      await new Promise((go) => setTimeout(go, 10));
      view.update();
    }
    expect(view.growStats.grown).toBe(1);
    expect(view.atlasStats.bakes).toBeGreaterThanOrEqual(1);
    for (let i = 0; i < 300 && view.atlasStats.bakes < variants; i++) await new Promise((go) => setTimeout(go, 10));
    expect(view.atlasStats.bakes).toBe(variants);
    view.update();
    expect(far()).toHaveLength(1);
    expect(view.pendingBakes).toBe(0);
    view.dispose();
  });

  it('takes a tile back only with the token that set it: a tile set again under its key stays', () => {
    const core = { camera: new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 5000), origin: { x: 0, y: 0, z: 0 } } as unknown as RenderCore;
    const view = new CrownView(core);
    const one = new Float32Array(CROWN_STRIDE);
    one.set([10, 0, 10, 0, 1, 1, 0, 0, 0, 0, -1, 0, 0.5, 0, 4, 9]);
    const first = view.setTile('3,4', one, 1);
    const second = view.setTile('3,4', one, 1);
    view.dropTile('3,4', first);
    expect(view.trees).toBe(1);
    view.dropTile('3,4', second);
    expect(view.trees).toBe(0);
    // (and it draws what it holds where the camera looks)
    view.setTile('0,0', one, 1);
    core.camera.position.set(10, 2, 40);
    core.camera.lookAt(10, 3, 10);
    view.update();
    expect(view.drawn.levels.reduce((a, b) => a + b, 0)).toBe(1);
    expect(view.drawn.levels[0]).toBe(1);
    view.dispose();
  });
});
