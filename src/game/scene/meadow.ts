/**
 * The meadow of a world of version 2, as Painted Valley grows its grass (lib/blades.js, MIT: THIRD-PARTY-NOTICES.md):
 * rings of instanced blades following the eye, near ones fine and dense, far ones wider and fewer, out to some
 * 120 m, every blade placed and shaped by the number of its world cell on the GPU (render/meadowMaterial.ts). What
 * the grass is where a blade stands comes from the meadow's map: a square of the land's 2 m samples
 * (worldBuild.ts meadowSample — the same a grass tile's tufts were read from) round the vehicle, held in textures
 * whose texels wrap round (a sample of world column i lies in texel column i mod N), so that as one goes only the
 * samples newly come into the square are taken, the nearest first, a few hundred a frame.
 *
 * The flowers stay the grass tiles' (worldBuild.ts grassSlices, `flowersOnly`); a world of version 1 keeps its tufts.
 */
import * as THREE from 'three';
import type { World } from '../../core/world/terrain';
import { TerrainPoint } from '../../core/world/terrain';
import type { RenderCore } from '../render/core';
import { MEADOW_MAP, MEADOW_SCALE, meadowMaterial, meadowRingGeometry, meadowUniforms } from '../render/meadowMaterial';
import { MeadowSample, meadowSample } from './worldBuild';
import { meadowTileDead } from './meadowBare';

/**
 * The rings: cell (m between blades), tile (m a side) × tiles a side the square of ground a ring covers round the eye,
 * rows of vertices up a blade, blades to a cell, fade (in from, to; out from, to: m), width against a near blade,
 * tops (how much a blade stands for many, of which one sees the tops). Painted Valley's rings, their cells made
 * whole parts of the 256 m the render origin moves by (render/core.ts maybeRebase): a blade's cell is counted from
 * the origin, and stays the same cell when the origin moves.
 */
export const RINGS = [
  // (the performance budget, docs/V3/perf-budget.json: grass and flowers 1.2 M triangles, the toolkit's ground plants
  // among them since milestone 2-B. A blade's rows are its bends: five near the eye, where a blade is a hand tall on the
  // screen; two beyond 3 m, where it is a few pixels and a bend or two is all it shows. The cells a little wider than Painted Valley's, each still a whole part of 256 m and of its tile.)
  { name: 'near', cell: 256 / 4096, tile: 3, tiles: 6, rows: 5, sub: 1, fade: [-2, -1, 2.8, 6], width: 1.12, tops: 0 },
  { name: 'mid', cell: 256 / 2560, tile: 6.4, tiles: 8, rows: 2, sub: 1, fade: [2.8, 6, 13, 21.6], width: 2.05, tops: 0.05 },
  { name: 'wide', cell: 256 / 1152, tile: 16, tiles: 8, rows: 2, sub: 1, fade: [13, 21.6, 34, 48], width: 4.9, tops: 0.22 },
  { name: 'far', cell: 256 / 300, tile: 40.96, tiles: 8, rows: 2, sub: 3, fade: [34, 48, 80, 96], width: 12.4, tops: 0.4 },
] as const;

/** the meadow reaches this far from the eye (m): the far ring's last blades */
export const MEADOW_REACH = 96;

const N = MEADOW_MAP.n;
const SP = MEADOW_MAP.spacing;
/** (no sample of the world has this column or row) */
const NONE = -0x7fffffff;

const byte = (v: number): number => (v <= 0 ? 0 : v >= 1 ? 255 : Math.round(v * 255));
const viewFrustum = new THREE.Frustum();
const viewProj = new THREE.Matrix4();
const tileSphere = new THREE.Sphere();
const mod = (a: number, n: number): number => ((a % n) + n) % n;

/**
 * The meadow's map: N × N samples of the land 2 m apart round a point, in three textures (render/meadowMaterial.ts
 * meadowUniforms). Texel (c, r) holds the sample of world column i and row j with i ≡ c, j ≡ r (mod N), for the
 * i0 ≤ i < i0 + N, j0 ≤ j < j0 + N of the square; a texel that does not hold its sample yet says bare.
 */
export class MeadowMap {
  /** per texel: the ground's height, and the palette pair + 0.98 × share (+ 16 where bare) */
  readonly a = new Float32Array(N * N * 2);
  /** per texel, 8 bits each: road distance, how much grows, how tall, how mown (MEADOW_SCALE) */
  readonly b = new Uint8Array(N * N * 4);
  /** per texel, 8 bits each: towards a shore, the old road's weeds, the woods */
  readonly c = new Uint8Array(N * N * 4);
  readonly texA: THREE.DataTexture;
  readonly texB: THREE.DataTexture;
  readonly texC: THREE.DataTexture;
  /** the world column and row of the square's first sample */
  i0 = NONE;
  j0 = NONE;
  /** which sample each texel holds (NONE: none yet) */
  private readonly hasI = new Int32Array(N * N).fill(NONE);
  private readonly hasJ = new Int32Array(N * N).fill(NONE);
  /** texels of the square not holding their sample yet */
  pending = 0;
  /** the ring (squares round the middle, 0 the middle's) the filling has got to */
  private ring = 0;
  /** something was written since the textures last went up */
  dirty = false;
  private readonly s = new MeadowSample();

  constructor(private readonly world: World) {
    for (let t = 0; t < N * N; t++) this.a[t * 2 + 1] = 16;
    const make = (data: Float32Array | Uint8Array, format: THREE.PixelFormat, type: THREE.TextureDataType, linear: boolean): THREE.DataTexture => {
      const tex = new THREE.DataTexture(data, N, N, format, type);
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.magFilter = tex.minFilter = linear ? THREE.LinearFilter : THREE.NearestFilter;
      tex.generateMipmaps = false;
      tex.needsUpdate = true;
      return tex;
    };
    this.texA = make(this.a, THREE.RGFormat, THREE.FloatType, false);
    this.texB = make(this.b, THREE.RGBAFormat, THREE.UnsignedByteType, true);
    this.texC = make(this.c, THREE.RGBAFormat, THREE.UnsignedByteType, true);
  }

  /** the square round world point (x, z): samples gone out of it are forgotten (bare) until their new ones are taken */
  follow(x: number, z: number): void {
    const i0 = Math.floor(x / SP) - N / 2;
    const j0 = Math.floor(z / SP) - N / 2;
    if (i0 === this.i0 && j0 === this.j0) return;
    this.i0 = i0;
    this.j0 = j0;
    this.ring = 0;
    let pending = 0;
    for (let r = 0; r < N; r++) {
      const j = j0 + mod(r - j0, N);
      for (let c = 0; c < N; c++) {
        const t = r * N + c;
        if (this.hasJ[t] === j && this.hasI[t] === i0 + mod(c - i0, N)) continue;
        pending++;
        if (this.a[t * 2 + 1] < 16) {
          this.a[t * 2 + 1] = 16;
          this.dirty = true;
        }
      }
    }
    this.pending = pending;
  }

  /** the sample at world column i, row j: is it in the texels yet */
  holds(i: number, j: number): boolean {
    const t = mod(j, N) * N + mod(i, N);
    return this.hasI[t] === i && this.hasJ[t] === j;
  }

  /** the ground's height there as the map holds it (NaN where it does not yet) */
  heightAt(i: number, j: number): number {
    return this.holds(i, j) ? this.a[(mod(j, N) * N + mod(i, N)) * 2] : NaN;
  }

  /** take the samples not yet held, the nearest the middle first, until `budgetMs` is spent; returns how many */
  fill(budgetMs: number): number {
    if (this.pending === 0 || this.i0 === NONE) return 0;
    const t0 = performance.now();
    const m = N / 2;
    let n = 0;
    for (let k = this.ring; k <= m; k++) {
      // the square ring k round the middle sample (m, m) of the square
      for (let v = m - k; v <= m + k; v++) {
        if (v < 0 || v >= N) continue;
        const edge = v === m - k || v === m + k;
        for (let u = m - k; u <= m + k; u += edge ? 1 : 2 * k) {
          if (u >= 0 && u < N && this.take(this.i0 + u, this.j0 + v)) {
            n++;
            if ((n & 15) === 0 && performance.now() - t0 > budgetMs) {
              this.ring = k;
              return n;
            }
          }
          if (k === 0) break;
        }
      }
      this.ring = k + 1;
    }
    return n;
  }

  /** take the sample of column i, row j if its texel does not hold it */
  private take(i: number, j: number): boolean {
    const t = mod(j, N) * N + mod(i, N);
    if (this.hasI[t] === i && this.hasJ[t] === j) return false;
    const s = meadowSample(this.world, i * SP, j * SP, this.s);
    this.a[t * 2] = s.y;
    this.a[t * 2 + 1] = s.pair + 0.98 * s.share + (s.bare > 0 ? 16 : 0);
    const S = MEADOW_SCALE;
    this.b[t * 4] = byte(s.ad / S.ad);
    this.b[t * 4 + 1] = byte(s.grow / S.grow);
    this.b[t * 4 + 2] = byte(s.tall / S.tall);
    this.b[t * 4 + 3] = byte(s.mow);
    this.c[t * 4] = byte(s.shore / S.shore);
    this.c[t * 4 + 1] = byte(s.lush);
    this.c[t * 4 + 2] = byte(s.canopy);
    this.hasI[t] = i;
    this.hasJ[t] = j;
    this.pending--;
    this.dirty = true;
    return true;
  }

  /** send what was written to the GPU */
  upload(): void {
    if (!this.dirty) return;
    this.dirty = false;
    this.texA.needsUpdate = true;
    this.texB.needsUpdate = true;
    this.texC.needsUpdate = true;
  }

  dispose(): void {
    this.texA.dispose();
    this.texB.dispose();
    this.texC.dispose();
  }
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Ring {
  readonly def: (typeof RINGS)[number];
  readonly geometry: THREE.InstancedBufferGeometry;
  readonly material: THREE.ShaderMaterial;
  readonly count: number;
  /** the blades drawn in a tile (its cells, or a share of them: the density) */
  readonly per: number;
  /** the ring's one mesh, drawn in one call */
  readonly mesh: THREE.Mesh;
  /** its tiles round the eye, and each one's ground height (world, m) where the ring was placed */
  readonly tiles: { i: number; j: number; y: number }[];
  /** tiles in view this frame */
  shown: number;
  /** the tile the eye is in (world), and the origin the tiles were placed for */
  at: [number, number];
  ox: number;
  oz: number;
}

/** The meadow: its map and its rings, in a group of the scene. */
export class Meadow {
  readonly group = new THREE.Group();
  readonly map: MeadowMap;
  private readonly rings: Ring[];
  private readonly tp = new TerrainPoint();
  private readonly eye = new THREE.Vector3();
  private readonly off: () => void;
  private readonly offRebase: () => void;
  private barePrune = typeof location !== 'undefined' && new URLSearchParams(location.search).get('meadowbare') !== '0';
  private bareUploaded: Float32Array | null = null;
  private bareVersion = -1;
  private readonly bareRings = new Map<string, { tested: number; rejected: number; triangles: number }>();

  constructor(
    private readonly core: RenderCore,
    private readonly world: World,
    density: number,
  ) {
    this.group.name = 'meadow';
    this.map = new MeadowMap(world);
    if (this.barePrune) { this.bareUploaded = this.map.a.slice(); this.bareVersion = this.map.texA.version; }
    meadowUniforms.tMeadowA.value = this.map.texA;
    meadowUniforms.tMeadowB.value = this.map.texB;
    meadowUniforms.tMeadowC.value = this.map.texC;
    meadowUniforms.uDensity.value = 1;
    meadowUniforms.uLift.value = world.spine.lift;
    const random = mulberry32(world.seed * 977 + 3);
    this.rings = RINGS.map((def, index) => {
      const { geometry, count } = meadowRingGeometry(def, random);
      const per = Math.max(1, Math.round(count * Math.min(1, Math.max(0.05, density))));
      const material = meadowMaterial({ cell: def.cell, rows: def.rows, fade: def.fade, width: def.width, tops: def.tops, salt: index * 101 + (world.seed & 0xffff), tile: def.tile, tiles: def.tiles });
      material.uniforms.uPer.value = per;
      // (one mesh a ring, drawn in one call: its tiles in view in the material's list — meadowMaterial.ts uTiles)
      const mesh = new THREE.Mesh(geometry, material);
      mesh.matrixAutoUpdate = false;
      mesh.frustumCulled = false;
      mesh.name = `meadow.${def.name}`;
      this.group.add(mesh);
      const tiles: Ring['tiles'] = [];
      for (let j = 0; j < def.tiles; j++) for (let i = 0; i < def.tiles; i++) tiles.push({ i: i - def.tiles / 2, j: j - def.tiles / 2, y: 0 });
      return { def, geometry, material, count, per, mesh, tiles, shown: 0, at: [NaN, NaN], ox: NaN, oz: NaN };
    });
    core.scene.add(this.group);
    this.off = core.onFrame(() => this.frame());
    this.offRebase = core.onRebase?.(() => this.onRebase()) ?? (() => {});
  }

  private onRebase(): void {
    const o = this.core.origin;
    for (const r of this.rings) {
      r.ox = o.x;
      r.oz = o.z;
      (r.material.uniforms.uOriginCell.value as THREE.Vector2).set(Math.round(o.x / r.def.cell), Math.round(o.z / r.def.cell));
    }
    const m = this.map;
    if (m.i0 !== NONE) {
      meadowUniforms.uMapOrigin.value.set(m.i0 * SP - o.x, m.j0 * SP - o.z);
      meadowUniforms.uMapBase.value.set(mod(m.i0, N), mod(m.j0, N));
    }
    meadowUniforms.uOriginY.value = o.y;
  }

  /** Optional indoor portal tile AABB filter & indoor slab exclusion (null outdoors). */
  portalBoxFilter: ((box: THREE.Box3) => boolean) | null = null;
  indoorExclude: { x0: number; x1: number; z0: number; z1: number } | null = null;
  private readonly portalTileBox = new THREE.Box3();

  /** samples of the map still to take (the world is not all there until they are) */
  get pending(): number {
    return this.map.pending;
  }

  /** the map round world point (x, z) (the vehicle, the walker), and as much of it taken as `budgetMs` allows */
  update(x: number, z: number, budgetMs: number): void {
    this.map.follow(x, z);
    this.map.fill(budgetMs);
  }

  /** every frame, before it is drawn: the rings under the eye, the map's place, what was taken sent up */
  private frame(): void {
    if (!this.group.visible) return;
    const o = this.core.origin;
    const cam = this.core.camera;
    cam.getWorldPosition(this.eye);
    const ex = this.eye.x + o.x;
    const ez = this.eye.z + o.z;
    cam.updateMatrixWorld();
    viewFrustum.setFromProjectionMatrix(viewProj.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    for (const r of this.rings) {
      const T = r.def.tile;
      const sx = Math.floor(ex / T);
      const sz = Math.floor(ez / T);
      const tileChanged = sx !== r.at[0] || sz !== r.at[1];
      const originChanged = r.ox !== o.x || r.oz !== o.z;
      if (tileChanged || originChanged) {
        r.at = [sx, sz];
        r.ox = o.x;
        r.oz = o.z;
        // (the origin moves in whole steps of 256 m, a whole number of the ring's cells)
        (r.material.uniforms.uOriginCell.value as THREE.Vector2).set(Math.round(o.x / r.def.cell), Math.round(o.z / r.def.cell));
        if (tileChanged) {
          for (const tile of r.tiles) {
            const wx = (sx + tile.i) * T;
            const wz = (sz + tile.j) * T;
            const ci = Math.floor((wx + T / 2) / MEADOW_MAP.spacing);
            const cj = Math.floor((wz + T / 2) / MEADOW_MAP.spacing);
            let y = this.map.heightAt(ci, cj);
            if (!(y === y)) {
              this.world.shape(wx + T / 2, wz + T / 2, this.tp);
              y = this.tp.bed;
            }
            tile.y = y;
          }
        }
      }
      this.cull(r, ex, ez, o);
    }
    const m = this.map;
    if (m.i0 !== NONE) {
      meadowUniforms.uMapOrigin.value.set(m.i0 * SP - o.x, m.j0 * SP - o.z);
      meadowUniforms.uMapBase.value.set(mod(m.i0, N), mod(m.j0, N));
    }
    meadowUniforms.uOriginY.value = o.y;
    const uploadDue = m.dirty;
    m.upload();
    if (this.bareUploaded && uploadDue) {
      if (this.bareTextureValid()) { this.bareUploaded.set(m.a); this.bareVersion = m.texA.version; }
      else this.bareVersion = -1;
    }
  }

  private bareTextureValid(): boolean {
    const m = this.map;
    return m.texA.image.data === m.a && m.texA.image.width === N && m.texA.image.height === N
      && m.texA.format === THREE.RGFormat && m.texA.type === THREE.FloatType
      && !m.texA.flipY && m.texA.colorSpace === THREE.NoColorSpace && meadowUniforms.tMeadowA.value === m.texA;
  }

  /**
   * The tiles of a ring drawn this frame, listed in its material (meadowMaterial.ts uTiles): only those in view that
   * reach into its band of the meadow — a tile wholly beyond where the ring's blades have all gone, or wholly within
   * where none of them has come yet, would run every one of its blades through the GPU to draw none (the eye's world
   * position ex, ez). The ring is drawn in one call, as many blades as the listed tiles hold.
   */
  private cull(r: Ring, ex: number, ez: number, o: { x: number; y: number; z: number }): void {
    const T = r.def.tile;
    const [inFrom, , , outTo] = r.def.fade;
    const sx = Math.floor(ex / T);
    const sz = Math.floor(ez / T);
    const list = r.material.uniforms.uTiles.value as THREE.Vector2[];
    const m = this.map;
    const bareAllowed = this.barePrune && this.bareUploaded !== null
      && this.bareTextureValid()
      && (m.dirty || m.texA.version === this.bareVersion);
    let tested = 0, rejected = 0;
    let k = 0;
    for (const tile of r.tiles) {
      const x0 = (sx + tile.i) * T;
      const z0 = (sz + tile.j) * T;
      const exBox = this.indoorExclude;
      if (exBox && x0 >= exBox.x0 && x0 + T <= exBox.x1 && z0 >= exBox.z0 && z0 + T <= exBox.z1) continue;
      const dx = ex < x0 ? x0 - ex : ex > x0 + T ? ex - x0 - T : 0;
      const dz = ez < z0 ? z0 - ez : ez > z0 + T ? ez - z0 - T : 0;
      const near = Math.hypot(dx, dz);
      const far = Math.hypot(Math.max(ex - x0, x0 + T - ex), Math.max(ez - z0, z0 + T - ez));
      if (!(near < outTo && far > inFrom)) continue;
      // (a tile's ground may rise and fall within it: the sphere it is tested against the view by is roomy)
      const ty = (tile.y === tile.y ? tile.y : o.y) - o.y;
      tileSphere.center.set(x0 + T / 2 - o.x, ty + 0.3, z0 + T / 2 - o.z);
      tileSphere.radius = T * 0.9 + 3;
      if (!viewFrustum.intersectsSphere(tileSphere)) continue;
      if (this.portalBoxFilter) {
        const yPad = Math.min(8, 2.5 + T * 0.12);
        this.portalTileBox.min.set(x0 - o.x, ty - yPad, z0 - o.z);
        this.portalTileBox.max.set(x0 + T - o.x, ty + yPad, z0 + T - o.z);
        if (!this.portalBoxFilter(this.portalTileBox)) continue;
      }
      if (bareAllowed) {
        tested++;
        const result = meadowTileDead({ a: m.a, n: N, i0: m.i0, j0: m.j0, originX: o.x, originZ: o.z,
          tileX: x0 - o.x, tileZ: z0 - o.z, cell: r.def.cell, tileSize: T,
          uploaded: m.dirty ? undefined : this.bareUploaded! });
        if (result.dead) { rejected++; continue; }
      }
      list[k++].set(x0 - o.x, z0 - o.z);
    }
    r.shown = k;
    r.geometry.instanceCount = k * r.per;
    r.mesh.visible = k > 0;
    if (this.barePrune) this.bareRings.set(r.def.name, { tested, rejected, triangles: rejected * r.per * (r.geometry.index?.count ?? 0) / 3 });
  }

  get bareStats(): { enabled: boolean; rings: Record<string, { tested: number; rejected: number; triangles: number }> } {
    return { enabled: this.barePrune, rings: Object.fromEntries(this.bareRings) };
  }

  /** Diagnostic same-state reference: rebuild the original tile list without advancing world simulation. */
  setBarePruningEnabled(enabled: boolean): Meadow['bareStats'] {
    this.barePrune = enabled;
    if (enabled && !this.bareUploaded) {
      this.bareUploaded = this.map.a.slice();
      // No certified earlier upload exists when enabled on an original-only instance.
      this.bareVersion = -1;
    }
    this.bareRings.clear();
    this.frame();
    return this.bareStats;
  }

  /** blades drawn this frame by ring (tiles in view × blades a tile): for the developer's figures */
  get blades(): number {
    if (!this.group.visible) return 0;
    let n = 0;
    for (const r of this.rings) n += r.shown * r.per * r.def.sub;
    return n;
  }

  /** Live grass density level (0=off, 1=low, 2=med, 3=high) from Display Settings. */
  setDensity(level: 0 | 1 | 2 | 3): void {
    if (level <= 0) {
      this.group.visible = false;
      meadowUniforms.uDensity.value = 0;
      return;
    }
    this.group.visible = true;
    meadowUniforms.uDensity.value = level === 1 ? 0.45 : level === 2 ? 0.72 : 1.0;
  }

  dispose(): void {
    this.off();
    this.offRebase();
    this.core.scene.remove(this.group);
    for (const r of this.rings) {
      r.geometry.dispose();
      r.material.dispose();
    }
    this.map.dispose();
  }
}

