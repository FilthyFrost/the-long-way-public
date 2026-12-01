/**
 * Centralized Startup PSO Manifest (F1 / F2):
 * Collects every gameplay & offscreen ShaderMaterial / onBeforeCompile / builtin material variant
 * across live scene objects (including .visible = false and count = 0), lazy subsystems,
 * offscreen FBO passes, shadows, clouds, and streamed crowns with exact mesh wrapper fidelity
 * (Mesh, InstancedMesh, InstancedBufferGeometry, BatchedMesh, SkinnedMesh, Points, Line, LineSegments),
 * deduplicates by program identity + target format, and prepares both compileAsync groups and
 * 4x4 FBO single-triangle WarmDrawDescriptors.
 */
import * as THREE from 'three';
import { CAR_MATERIAL_NAMES, CarLook, ghostWarmMaterials, type Variant } from './carMaterials';
import { farWoodsMaterial, flowerMaterial, grassMaterial, surfaceMaterial } from './materials';
import { roadStripMaterial, terrainMaterial } from './terrainMaterials';
import { panMaterial } from './mirror';
import { waterMaterial } from './water';
import { meadowMaterial } from './meadowMaterial';
import { RINGS } from '../scene/meadow';
import { GRASS_FADE, GRASS_KEEP_FAR, WOODS_FADE } from '../scene/worldBuild';
import { rockMaterial } from './rockMaterial';
import { floraMaterial } from './floraMaterial';
import { crownMaterial } from './crownMaterial';
import { apronMaterial, steamMaterial } from '../scene/geothermal';
import { glacierMaterial } from '../scene/glaciers';
import { fallMaterial, poolMaterial as waterfallPoolMaterial } from '../scene/waterfalls';
import { surfMaterial } from '../scene/spires';
import { birdMaterial } from '../scene/skyFlocks';
import { fishMaterial } from '../scene/fishView';
import { clusterWarmMaterials } from '../modcar/cluster';
import { applianceWarmMaterials } from '../modcar/v3/appliances/looks';
import { fishWarmMaterials } from '../modcar/v3/fishing/fishModel';
import { kitchenWarmMaterials } from '../modcar/v3/kitchen/view';
import { forageMaterial } from '../modcar/v3/forage/view/material';
import { PlaceGrid } from '../modcar/v3/nd-place/grid';
import { pictureMaterial } from '../modcar/v3/nd-camera/store';
import type { ModGame } from '../modcar/ModGame';
import type { WarmDrawDescriptor, WarmDrawTargetKind } from './programReady';

type MeshKind = 'mesh' | 'instanced' | 'batched' | 'skinned' | 'points' | 'line' | 'lineSegments' | 'sprite';

export interface StartupManifest {
  compileGroups: Array<{ owner: string; targetKind: WarmDrawTargetKind; group: THREE.Group; scene: THREE.Scene; camera: THREE.Camera }>;
  depthWorldSources: THREE.Object3D[];
  warmDescriptors: WarmDrawDescriptor[];
  dedupedCount: number;
  dispose(): void;
  disposeRetained(): void;
}

const CAR_VARIANTS: readonly Variant[] = [
  { ao: true, vpaint: false, vwear: false, vpart: false },
  { ao: false, vpaint: false, vwear: false, vpart: false },
  { ao: true, vpaint: false, vwear: false, vpart: false, vmask: true },
  { ao: false, vpaint: false, vwear: false, vpart: false, vmask: true },
  { ao: true, vpaint: true, vwear: true, vpart: true },
  { ao: false, vpaint: true, vwear: true, vpart: true },
  { ao: true, vpaint: false, vwear: false, vpart: false, measure: true },
  { ao: false, vpaint: false, vwear: false, vpart: false, measure: true },
  { ao: true, vpaint: false, vwear: false, vpart: false, vmask: true, measure: true },
  { ao: false, vpaint: false, vwear: false, vpart: false, vmask: true, measure: true },
];

function makeBaseTriGeo(colorSize: 3 | 4 = 3, extra?: Record<string, number>): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, -2, 3, -1, -2, -1, 3, -2], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1], 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(3 * colorSize).fill(1), colorSize));
  g.setAttribute('aPaint', new THREE.Float32BufferAttribute([1, 1, 1, 1, 1, 1, 1, 1, 1], 3));
  g.setAttribute('aWear', new THREE.Float32BufferAttribute(new Float32Array(12), 4));
  g.setAttribute('aPartId', new THREE.Float32BufferAttribute([1, 1, 1], 1));
  g.setAttribute('aMaskUv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1], 2));
  g.setAttribute('aLamp', new THREE.Float32BufferAttribute([0, 0, 0], 1));
  g.setAttribute('aBiomeW', new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4));
  g.setAttribute('aGround', new THREE.Float32BufferAttribute(new Float32Array(12), 4));
  g.setAttribute('aLift', new THREE.Float32BufferAttribute(new Float32Array(3), 1));
  g.setAttribute('aCover', new THREE.Float32BufferAttribute(new Float32Array(6), 2));
  g.setAttribute('aAlt', new THREE.Float32BufferAttribute(new Float32Array(3), 1));
  g.setAttribute('aLoop', new THREE.Float32BufferAttribute(new Float32Array(12), 4));
  g.setAttribute('aWater', new THREE.Float32BufferAttribute([0.5, 0, 0, 0, 0.5, 0, 0, 0, 0.5, 0, 0, 0], 4));
  g.setAttribute('aFilm', new THREE.Float32BufferAttribute([0.1, 0.5, 0, 0.1, 0.5, 0, 0.1, 0.5, 0], 3));
  g.setAttribute('aIce', new THREE.Float32BufferAttribute(new Float32Array(12), 4));
  g.setAttribute('aFall', new THREE.Float32BufferAttribute(new Float32Array(12), 4));
  g.setAttribute('aTier', new THREE.Float32BufferAttribute([1, 1, 1], 1));
  g.setAttribute('aRing', new THREE.Float32BufferAttribute(new Float32Array(12), 4));
  g.setAttribute('aRad', new THREE.Float32BufferAttribute(new Float32Array(12), 4));
  g.setAttribute('aRock', new THREE.Float32BufferAttribute(new Float32Array(12), 4));
  g.setAttribute('aTip', new THREE.Float32BufferAttribute([0, 1, 0], 1));
  g.setAttribute('aCard', new THREE.Float32BufferAttribute([0, 0, 0], 1));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(12), 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4));
  if (extra) {
    for (const [k, sz] of Object.entries(extra)) {
      g.setAttribute(k, new THREE.Float32BufferAttribute(new Float32Array(3 * sz), sz));
    }
  }
  return g;
}

function makeProxyFromGeometry(srcGeo: THREE.BufferGeometry): THREE.BufferGeometry {
  const isInstGeo = (srcGeo as THREE.InstancedBufferGeometry).isInstancedBufferGeometry;
  const g = isInstGeo ? new THREE.InstancedBufferGeometry() : new THREE.BufferGeometry();
  const basePos = new Float32Array([-1, -1, -2, 3, -1, -2, -1, 3, -2]);
  for (const [name, attr] of Object.entries(srcGeo.attributes)) {
    const ba = attr as THREE.BufferAttribute;
    if ((ba as THREE.InstancedBufferAttribute).isInstancedBufferAttribute) {
      const data = new Float32Array(ba.itemSize);
      if (name === 'aInfo' || name === 'aLook' || name === 'aTree' || name === 'aFade' || name === 'iPos' || name === 'iDir' || name === 'iDat' || name === 'aVent' || name === 'aPuff' || name === 'aMore' || name === 'aWing' || name === 'aColor' || name === 'aAt' || name === 'aShape' || name === 'aTint') {
        data.fill(0.5);
        if (name === 'aPuff' && ba.itemSize >= 2) data[1] = 1;
      } else if (name === 'aSplash' && ba.itemSize >= 4) {
        data.fill(0.5);
        data[3] = -1;
      }
      g.setAttribute(name, new THREE.InstancedBufferAttribute(data, ba.itemSize));
    } else if (name === 'position') {
      g.setAttribute('position', new THREE.Float32BufferAttribute(basePos, 3));
    } else if (name === 'normal') {
      g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
    } else if (name === 'uv') {
      g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1], 2));
    } else if (name === 'color') {
      g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(3 * ba.itemSize).fill(1), ba.itemSize));
    } else if (name === 'skinIndex') {
      g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(12), 4));
    } else if (name === 'skinWeight') {
      g.setAttribute('skinWeight', new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4));
    } else {
      const data = new Float32Array(3 * ba.itemSize);
      if (name === 'aBiomeW') {
        for (let i = 0; i < 3; i++) data[i * ba.itemSize] = 1;
      }
      g.setAttribute(name, new THREE.Float32BufferAttribute(data, ba.itemSize));
    }
  }
  if (!g.getAttribute('position')) g.setAttribute('position', new THREE.Float32BufferAttribute(basePos, 3));
  if (srcGeo.index) g.setIndex([0, 1, 2]);
  if (isInstGeo) (g as THREE.InstancedBufferGeometry).instanceCount = 1;
  return g;
}

function makeMinimalGeo(opts: {
  indexed?: boolean;
  withNormal?: boolean;
  withUv?: boolean;
  colorSize?: 3 | 4;
  attrs?: Record<string, number>;
  instanced?: Record<string, number>;
} = {}): THREE.BufferGeometry {
  const isInst = !!opts.instanced;
  const g = isInst ? new THREE.InstancedBufferGeometry() : new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, -2, 3, -1, -2, -1, 3, -2], 3));
  if (opts.indexed) g.setIndex([0, 1, 2]);
  if (opts.withNormal) g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  if (opts.withUv) g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1], 2));
  if (opts.colorSize) {
    g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(3 * opts.colorSize).fill(1), opts.colorSize));
  }
  if (opts.attrs) {
    for (const [k, sz] of Object.entries(opts.attrs)) {
      g.setAttribute(k, new THREE.Float32BufferAttribute(new Float32Array(3 * sz), sz));
    }
  }
  if (opts.instanced) {
    for (const [k, sz] of Object.entries(opts.instanced)) {
      const arr = new Float32Array(sz).fill(0.5);
      if (k === 'aSplash' && sz >= 4) arr[3] = -1;
      if (k === 'aPuff' && sz >= 2) arr[1] = 1;
      g.setAttribute(k, new THREE.InstancedBufferAttribute(arr, sz));
    }
    (g as THREE.InstancedBufferGeometry).instanceCount = 1;
  }
  return g;
}

function makeInstancedDummyGeo(instAttrs: Record<string, number>, withColorSize?: 3 | 4): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, -2, 3, -1, -2, -1, 3, -2], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1], 2));
  if (withColorSize) {
    g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(3 * withColorSize).fill(1), withColorSize));
  }
  for (const [k, sz] of Object.entries(instAttrs)) {
    const arr = new Float32Array(sz);
    arr.fill(0.5);
    if (k === 'aSplash' && sz >= 4) arr[3] = -1;
    if (k === 'aPuff' && sz >= 2) arr[1] = 1;
    g.setAttribute(k, new THREE.InstancedBufferAttribute(arr, sz));
  }
  g.instanceCount = 1;
  return g;
}

function attrLayoutKey(geo: THREE.BufferGeometry | undefined): string {
  if (!geo) return '';
  return Object.entries(geo.attributes)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}:${(v as THREE.BufferAttribute).itemSize}:${(v as THREE.InstancedBufferAttribute).isInstancedBufferAttribute ? 1 : 0}`)
    .join('|');
}

function dedupKey(
  mat: THREE.Material,
  meshKind: MeshKind,
  targetKind: WarmDrawTargetKind,
  geo: THREE.BufferGeometry | undefined,
  useInstanceColor: boolean,
): string {
  const sm = mat as THREE.ShaderMaterial;
  const customKey = typeof mat.customProgramCacheKey === 'function' ? mat.customProgramCacheKey() : '';
  const hasMap = !!(mat as THREE.MeshBasicMaterial).map;
  if (sm.isShaderMaterial) {
    const defKeys = Object.keys(sm.defines ?? {}).sort().map((k) => `${k}=${sm.defines[k]}`).join(',');
    const extKeys = Object.keys(sm.extensions ?? {}).filter((k) => (sm.extensions as Record<string, boolean>)[k]).sort().join(',');
    return [
      targetKind,
      meshKind,
      useInstanceColor ? 1 : 0,
      sm.vertexShader,
      sm.fragmentShader,
      defKeys,
      extKeys,
      customKey,
      mat.side,
      mat.transparent ? 1 : 0,
      mat.depthTest ? 1 : 0,
      mat.depthWrite ? 1 : 0,
      mat.blending,
      mat.vertexColors ? 1 : 0,
      (mat as THREE.MeshBasicMaterial).fog ? 1 : 0,
      sm.lights ? 1 : 0,
      attrLayoutKey(geo),
    ].join('#');
  }
  return [
    targetKind,
    meshKind,
    useInstanceColor ? 1 : 0,
    mat.type,
    customKey,
    hasMap ? 1 : 0,
    mat.side,
    mat.transparent ? 1 : 0,
    mat.depthTest ? 1 : 0,
    mat.depthWrite ? 1 : 0,
    mat.blending,
    mat.vertexColors ? 1 : 0,
    (mat as THREE.MeshBasicMaterial).fog ? 1 : 0,
    mat.toneMapped ? 1 : 0,
    attrLayoutKey(geo),
  ].join('#');
}

export function buildStartupManifest(game: ModGame): StartupManifest {
  const core = game.core;
  const renderer = core.renderer;
  const worldCam = new THREE.PerspectiveCamera(60, 1, 0.1, 1000);
  worldCam.position.set(0, 0, 0);
  worldCam.lookAt(0, 0, -1);
  worldCam.updateMatrixWorld(true);

  const ownedGeos: THREE.BufferGeometry[] = [];
  const ownedMats: THREE.Material[] = [];
  const ownedTex: THREE.Texture[] = [];
  const retainedDisposers: Array<() => void> = [];
  const ownedSkeleton = new THREE.Skeleton([new THREE.Bone()]);
  const idMat4 = new THREE.Matrix4();

  const geoRgb = makeBaseTriGeo(3);
  const geoRgba = makeBaseTriGeo(4);
  const geoPlan2 = makeBaseTriGeo(3, { aPlan: 2 });
  const geoPlan3 = makeBaseTriGeo(3, { aPlan: 3 });
  const geoPoints = new THREE.BufferGeometry();
  geoPoints.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -2], 3));
  geoPoints.setAttribute('color', new THREE.Float32BufferAttribute([1, 1, 1], 3));
  const geoLine = new THREE.BufferGeometry();
  geoLine.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, -2, 0.5, 0, -2], 3));
  geoLine.setAttribute('lineDistance', new THREE.Float32BufferAttribute([0, 1], 1));
  ownedGeos.push(geoRgb, geoRgba, geoPlan2, geoPlan3, geoPoints, geoLine);

  const seen = new Set<string>();
  const warmDescriptors: WarmDrawDescriptor[] = [];
  const compileWorldGroup = new THREE.Group();
  compileWorldGroup.name = 'loading:manifest-world';
  const compileHdrGroup = new THREE.Group();
  compileHdrGroup.name = 'loading:manifest-hdr';
  const compileByteGroup = new THREE.Group();
  compileByteGroup.name = 'loading:manifest-byte';

  const makeObject = (
    mat: THREE.Material,
    meshKind: MeshKind,
    geo: THREE.BufferGeometry | undefined,
    useInstanceColor: boolean,
  ): THREE.Object3D => {
    const g = geo ?? geoRgb;
    if (meshKind === 'batched') {
      const bm = new THREE.BatchedMesh(1, Math.max(3, g.getAttribute('position')?.count ?? 3), Math.max(3, g.index?.count ?? 3), mat);
      const gid = bm.addGeometry(g);
      const iid = bm.addInstance(gid);
      bm.setMatrixAt(iid, idMat4);
      bm.frustumCulled = false;
      return bm;
    }
    if (meshKind === 'instanced') {
      const im = new THREE.InstancedMesh(g, mat, 1);
      im.setMatrixAt(0, idMat4);
      if (useInstanceColor) im.setColorAt(0, new THREE.Color(1, 1, 1));
      im.frustumCulled = false;
      return im;
    }
    if (meshKind === 'skinned') {
      const sm = new THREE.SkinnedMesh(g, mat);
      sm.bind(ownedSkeleton);
      sm.frustumCulled = false;
      return sm;
    }
    if (meshKind === 'points') {
      const p = new THREE.Points(g, mat);
      p.frustumCulled = false;
      return p;
    }
    if (meshKind === 'line') {
      const l = new THREE.Line(g, mat);
      l.frustumCulled = false;
      return l;
    }
    if (meshKind === 'lineSegments') {
      const ls = new THREE.LineSegments(g, mat);
      ls.frustumCulled = false;
      return ls;
    }
    if (meshKind === 'sprite') {
      const sp = new THREE.Sprite(mat as THREE.SpriteMaterial);
      sp.position.set(0, 0, -2);
      sp.frustumCulled = false;
      return sp;
    }
    const m = new THREE.Mesh(g, mat);
    m.frustumCulled = false;
    return m;
  };

  const register = (
    owner: string,
    mat: THREE.Material,
    opts: {
      meshKind?: MeshKind;
      targetKind?: WarmDrawTargetKind;
      geo?: THREE.BufferGeometry;
      useInstanceColor?: boolean;
      scene?: THREE.Scene;
      camera?: THREE.Camera;
      addToCompile?: boolean;
    } = {},
  ): void => {
    const meshKind = opts.meshKind ?? 'mesh';
    const targetKind = opts.targetKind ?? 'world';
    const useInstanceColor = !!opts.useInstanceColor;
    const key = dedupKey(mat, meshKind, targetKind, opts.geo, useInstanceColor);
    if (seen.has(key)) return;
    seen.add(key);

    const obj = makeObject(mat, meshKind, opts.geo, useInstanceColor);
    const scene = opts.scene ?? core.scene;
    const camera = opts.camera ?? worldCam;
    if (opts.addToCompile !== false) {
      if (targetKind === 'world') compileWorldGroup.add(makeObject(mat, meshKind, opts.geo, useInstanceColor));
      else if (targetKind === 'hdrNonMsaa') compileHdrGroup.add(makeObject(mat, meshKind, opts.geo, useInstanceColor));
      else if (targetKind === 'byte') compileByteGroup.add(makeObject(mat, meshKind, opts.geo, useInstanceColor));
    }
    warmDescriptors.push({ owner, targetKind, object: obj, camera, scene });
  };

  const registerRaw = (owner: string, targetKind: WarmDrawTargetKind, object: THREE.Object3D, camera: THREE.Camera, scene: THREE.Scene, face?: number): void => {
    warmDescriptors.push({ owner, targetKind, object, camera, scene, face });
  };

  // 1. Traverse live scenes (including .visible = false and count = 0)
  const visitScene = (scene: THREE.Scene, prefix: string): void => {
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if ((m as THREE.BatchedMesh).isBatchedMesh) {
        const bm = m as THREE.BatchedMesh;
        const mats = Array.isArray(bm.material) ? bm.material : [bm.material];
        for (const mat of mats) if (mat) register(`${prefix}:batched`, mat, { meshKind: 'batched', geo: geoRgb, scene });
        return;
      }
      if ((m as THREE.InstancedMesh).isInstancedMesh) {
        const im = m as THREE.InstancedMesh;
        const proxyGeo = makeProxyFromGeometry(im.geometry);
        ownedGeos.push(proxyGeo);
        const mats = Array.isArray(im.material) ? im.material : [im.material];
        for (const mat of mats) {
          if (mat) register(`${prefix}:instanced:${o.name || 'anon'}`, mat, { meshKind: 'instanced', geo: proxyGeo, useInstanceColor: !!im.instanceColor, scene });
        }
        return;
      }
      if ((m as THREE.SkinnedMesh).isSkinnedMesh) {
        const sm = m as THREE.SkinnedMesh;
        const proxyGeo = makeProxyFromGeometry(sm.geometry);
        ownedGeos.push(proxyGeo);
        const mats = Array.isArray(sm.material) ? sm.material : [sm.material];
        for (const mat of mats) if (mat) register(`${prefix}:skinned`, mat, { meshKind: 'skinned', geo: proxyGeo, scene });
        return;
      }
      if ((o as THREE.Points).isPoints) {
        const pts = o as THREE.Points;
        const mats = Array.isArray(pts.material) ? pts.material : [pts.material];
        for (const mat of mats) if (mat) register(`${prefix}:points`, mat, { meshKind: 'points', geo: geoPoints, scene });
        return;
      }
      if ((o as THREE.LineSegments).isLineSegments) {
        const ls = o as THREE.LineSegments;
        const mats = Array.isArray(ls.material) ? ls.material : [ls.material];
        for (const mat of mats) if (mat) register(`${prefix}:lineseg`, mat, { meshKind: 'lineSegments', geo: geoLine, scene });
        return;
      }
      if ((o as THREE.Line).isLine) {
        const l = o as THREE.Line;
        const mats = Array.isArray(l.material) ? l.material : [l.material];
        for (const mat of mats) if (mat) register(`${prefix}:line`, mat, { meshKind: 'line', geo: geoLine, scene });
        return;
      }
      if ((o as THREE.Sprite).isSprite) {
        const sp = o as THREE.Sprite;
        if (sp.material) register(`${prefix}:sprite`, sp.material, { meshKind: 'sprite', scene });
        return;
      }
      if (m.isMesh && m.geometry) {
        const proxyGeo = makeProxyFromGeometry(m.geometry);
        ownedGeos.push(proxyGeo);
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) if (mat) register(`${prefix}:mesh:${o.name || 'anon'}`, mat, { meshKind: 'mesh', geo: proxyGeo, scene });
      }
    });
  };
  visitScene(core.scene, 'scene');
  visitScene(game.equipStudio.scene, 'equipStudio');

  // 2. CarLook full variants (incl. measure: true on 'byte' and 'world', RGB + RGBA vertexColors, crustCut, ghosts)
  const carLook = new CarLook({});
  for (const name of CAR_MATERIAL_NAMES) {
    for (const v of CAR_VARIANTS) {
      const m = carLook.material(name, v);
      ownedMats.push(m);
      const targetKind: WarmDrawTargetKind = v.measure ? 'byte' : 'world';
      register(`car:${name}`, m, { targetKind, geo: geoRgb });
      if (m.vertexColors) register(`car:${name}:rgba`, m, { targetKind, geo: geoRgba });
      if (!v.measure && (name === 'glass' || name === 'glass_dark')) {
        const cut = carLook.material(name, { ...v, vpaint: false, crustCut: true });
        ownedMats.push(cut);
        register(`car:${name}:cut`, cut, { targetKind: 'world', geo: geoRgb });
        if (cut.vertexColors) register(`car:${name}:cut:rgba`, cut, { targetKind: 'world', geo: geoRgba });
      }
    }
  }
  for (const gm of ghostWarmMaterials()) register('car:ghost', gm, { geo: geoRgb });

  // 3. Cluster variants (LAMPS=6 motorcycle, LAMPS=12 sedan/truck/van, lens, face, needle)
  const clusterMats = clusterWarmMaterials();
  ownedMats.push(clusterMats.lamps6, clusterMats.lamps12, clusterMats.lens, clusterMats.face, clusterMats.needle);
  register('cluster:lamps6', clusterMats.lamps6, { geo: geoRgb });
  register('cluster:lamps12', clusterMats.lamps12, { geo: geoRgb });
  register('cluster:lens', clusterMats.lens, { geo: geoRgb });
  register('cluster:face', clusterMats.face, { geo: geoRgb });
  register('cluster:needle', clusterMats.needle, { geo: geoRgb });

  // 4. ProvingView lazy materials (asphalt, loop, hill, rocks, grass, cones, propPaint, pool)
  const pv = (game as unknown as { provingView?: { warmMaterials(): ReturnType<import('../modcar/provingView').ProvingView['warmMaterials']> } | null }).provingView;
  const pvRockGeo = makeMinimalGeo({ withNormal: true, colorSize: 3 });
  const pvGrassGeo = makeMinimalGeo({ attrs: { aTip: 1, aBlade: 1 }, instanced: { aRoot: 4, aInfo: 4 } });
  ownedGeos.push(pvRockGeo, pvGrassGeo);
  if (pv) {
    const pm = pv.warmMaterials();
    ownedMats.push(pm.pool);
    register('proving:asphalt', pm.asphalt, { geo: geoPlan2 });
    register('proving:loop', pm.loop, { geo: geoRgb });
    register('proving:hill', pm.hill, { geo: geoPlan3 });
    register('proving:rock', pm.rock, { meshKind: 'instanced', geo: pvRockGeo, useInstanceColor: true });
    register('proving:grass', pm.grass, { meshKind: 'mesh', geo: pvGrassGeo });
    register('proving:cone', pm.cone, { meshKind: 'instanced', geo: geoRgb });
    register('proving:propPaint', pm.propPaint, { geo: geoRgb });
    register('proving:pool', pm.pool, { geo: geoRgb });
  }

  // 5. WorldView + Biomes + Wonders + Terrain cover variants
  const shadowPlaneGeo = makeMinimalGeo({ withNormal: true, withUv: true });
  const waterGeo = makeMinimalGeo({ indexed: true, attrs: { aWater: 4 } });
  const woodsCardGeo = makeMinimalGeo({ withUv: true, instanced: { aRoot: 4, aInfo: 4 } });
  const grassGeo = makeMinimalGeo({ attrs: { aTip: 1, aBlade: 1 }, instanced: { aRoot: 4, aInfo: 4 } });
  const flowerGeo = makeMinimalGeo({ withUv: true, attrs: { aHead: 1 }, instanced: { aRoot: 4, aInfo: 4 } });
  const floraMeshGeo = makeMinimalGeo({ instanced: { aPlace: 4, aShape: 4, aLook: 4, aLie: 4 } });
  const wireLineGeo = makeMinimalGeo();
  const lampBoxGeo = makeMinimalGeo({ withNormal: true, colorSize: 3 });
  const rockGeo = makeMinimalGeo({ withNormal: true, colorSize: 3 });
  const spireRockGeo = makeMinimalGeo({ indexed: true, withNormal: true, attrs: { aRock: 4 } });
  ownedGeos.push(shadowPlaneGeo, waterGeo, woodsCardGeo, grassGeo, flowerGeo, floraMeshGeo, wireLineGeo, lampBoxGeo, rockGeo, spireRockGeo);
  if (game.worldView) {
    const wm = game.worldView.warmMaterials();
    for (const bm of wm.batched) register('world:batched', bm, { meshKind: 'batched', geo: geoRgb });
    for (const im of wm.instanced) register('world:instanced', im, { meshKind: 'instanced', geo: shadowPlaneGeo });
    for (const icm of wm.instancedColor) register('world:instancedColor', icm, { meshKind: 'instanced', geo: geoRgb, useInstanceColor: true });
    for (const mm of wm.meshes) register('world:mesh', mm, { geo: geoRgb });
    register('world:water', wm.water, { geo: waterGeo });
    register('world:woods', wm.woods, { meshKind: 'mesh', geo: woodsCardGeo });
    register('world:grass', wm.grass, { meshKind: 'mesh', geo: grassGeo });
    register('world:flower', wm.flower, { meshKind: 'mesh', geo: flowerGeo });
    if (wm.flora) register('world:flora', wm.flora, { meshKind: 'mesh', geo: floraMeshGeo });
    register('world:wire', wm.wire, { meshKind: 'lineSegments', geo: wireLineGeo });
    register('world:lamp', wm.lamp, { geo: lampBoxGeo });
  }
  const tCov = terrainMaterial(true);
  const sCov = roadStripMaterial(true);
  const rMat = rockMaterial({ lit: new THREE.Color(0.5, 0.5, 0.5), shade: new THREE.Color(0.3, 0.3, 0.35), moss: new THREE.Color(0.2, 0.35, 0.15), wood: new THREE.Color(0.35, 0.28, 0.2), sea: 0, beds: 0.5 });
  const fMat = floraMaterial();
  const cMat = crownMaterial();
  const gMat = grassMaterial(GRASS_FADE, GRASS_KEEP_FAR);
  const flMat = flowerMaterial(GRASS_FADE, GRASS_KEEP_FAR);
  const fwMat = farWoodsMaterial(WOODS_FADE);
  const spiresWoodsMat = farWoodsMaterial({ in: [0, 1], out: [5200, 6000] });
  const heroPeakMat = surfaceMaterial({ vertexColors: true, brush: 0.35 });
  const mMat6 = meadowMaterial({ ...RINGS[0], salt: 0 });
  const mMat8 = meadowMaterial({ ...RINGS[1], salt: 0 });
  ownedMats.push(tCov, sCov, rMat, fMat, cMat, gMat, flMat, fwMat, spiresWoodsMat, heroPeakMat, mMat6, mMat8);
  register('world:terrainCover', tCov, { meshKind: 'batched', geo: geoRgb });
  register('world:stripCover', sCov, { geo: geoRgb });
  register('world:rockMat', rMat, { meshKind: 'instanced', geo: rockGeo, useInstanceColor: true });
  register('spires:rock', rMat, { meshKind: 'mesh', geo: spireRockGeo });
  register('world:floraMat', fMat, { meshKind: 'mesh', geo: floraMeshGeo });
  register('world:crownMat', cMat, { meshKind: 'instanced', geo: geoRgb });
  register('world:grassTuft', gMat, { meshKind: 'mesh', geo: grassGeo });
  register('world:flowerTuft', flMat, { meshKind: 'mesh', geo: flowerGeo });
  register('world:farWoods', fwMat, { meshKind: 'mesh', geo: woodsCardGeo });
  register('spires:woods', spiresWoodsMat, { meshKind: 'mesh', geo: woodsCardGeo });
  register('biome:heroPeak', heroPeakMat, { geo: geoRgb });
  const meadowGeo = makeMinimalGeo({ indexed: true, instanced: { aBend: 1 } });
  ownedGeos.push(meadowGeo);
  register('world:meadow6', mMat6, { meshKind: 'mesh', geo: meadowGeo });
  register('world:meadow8', mMat8, { meshKind: 'mesh', geo: meadowGeo });

  // Wonders & biome specials
  const lakePlain = waterMaterial(false);
  const lakePlanar = waterMaterial(true);
  const panMat = panMaterial(0);
  const geoApron = apronMaterial();
  const geoSteam = steamMaterial();
  const glacMat = glacierMaterial();
  const wFallMat = fallMaterial();
  const wPoolMat = waterfallPoolMaterial();
  const spireSurf = surfMaterial();
  const flockMat = birdMaterial();
  const fViewMat = fishMaterial();
  ownedMats.push(lakePlain, lakePlanar, panMat, geoApron, geoSteam, glacMat, wFallMat, wPoolMat, spireSurf, flockMat, fViewMat);
  const panGeo = makeMinimalGeo({ indexed: true, attrs: { aFilm: 3 } });
  const apronGeo = makeMinimalGeo({ indexed: true, attrs: { aRad: 4 } });
  const steamGeo = makeMinimalGeo({ indexed: true, instanced: { aVent: 4, aPuff: 4, aMore: 4 } });
  const poolGeo = makeMinimalGeo({ indexed: true, attrs: { aPool: 4 } });
  const surfGeo = makeMinimalGeo({ indexed: true, attrs: { aRing: 4 } });
  const birdGeo = makeMinimalGeo({ attrs: { aTip: 1 }, instanced: { aBird: 4, aWing: 4, aColor: 4 } });
  const fishViewGeo = makeMinimalGeo({ indexed: true, instanced: { aAt: 4, aShape: 4, aTint: 4 } });
  const beamGeo = makeMinimalGeo({ colorSize: 3 });
  const glowGeo = makeMinimalGeo({ withNormal: true, withUv: true });
  ownedGeos.push(panGeo, apronGeo, steamGeo, poolGeo, surfGeo, birdGeo, fishViewGeo, beamGeo, glowGeo);
  register('wonders:lakePlain', lakePlain, { geo: waterGeo });
  register('wonders:lakePlanar', lakePlanar, { geo: waterGeo });
  register('wonders:pan', panMat, { geo: panGeo });
  if (game.wonders) {
    const wMats = game.wonders.warmMaterials();
    ownedMats.push(wMats.pan);
    register('wonders:viewLake', wMats.lake, { geo: waterGeo });
    register('wonders:viewPan', wMats.pan, { geo: panGeo });
  }
  register('biome:apron', geoApron, { geo: apronGeo });
  register('biome:steam', geoSteam, { meshKind: 'mesh', geo: steamGeo });
  register('biome:glacier', glacMat, { geo: geoRgb });
  register('biome:fall', wFallMat, { geo: geoRgb });
  register('biome:fallPool', wPoolMat, { geo: poolGeo });
  register('biome:surf', spireSurf, { geo: surfGeo });
  register('biome:flocks', flockMat, { meshKind: 'mesh', geo: birdGeo });
  register('biome:fishView', fViewMat, { meshKind: 'mesh', geo: fishViewGeo });
  if (game.beacons) {
    const bm = game.beacons.warmMaterials();
    register('biome:beaconBeam', bm.beam, { geo: beamGeo });
    register('biome:beaconGlow', bm.glow, { geo: glowGeo });
  } else {
    const bBeam = new THREE.MeshBasicMaterial({ color: 0xfff0c0, vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const bGlow = new THREE.MeshBasicMaterial({ color: 0xfff1b0, fog: false });
    ownedMats.push(bBeam, bGlow);
    register('biome:beaconBeam', bBeam, { geo: beamGeo });
    register('biome:beaconGlow', bGlow, { geo: glowGeo });
  }

  // 6. Appliances lazy overlays
  const appMats = applianceWarmMaterials();
  for (const ag of appMats.geometries) ownedGeos.push(ag);
  for (const am of appMats.meshes) {
    ownedMats.push(am.material);
    const pg = makeProxyFromGeometry(am.geometry);
    ownedGeos.push(pg);
    register('appliances:mesh', am.material, { geo: pg });
  }
  for (const sp of appMats.sprites) {
    ownedMats.push(sp);
    register('appliances:sprite', sp, { meshKind: 'sprite' });
  }

  // 7. Kitchen lazy cooking shaders
  const kMats = kitchenWarmMaterials(game.mats);
  for (const kg of kMats.geometries) ownedGeos.push(kg);
  for (const km of kMats.meshes) {
    ownedMats.push(km.material);
    const pg = makeProxyFromGeometry(km.geometry);
    ownedGeos.push(pg);
    register('kitchen:mesh', km.material, { geo: pg });
  }
  for (const kp of kMats.points) {
    ownedMats.push(kp);
    register('kitchen:points', kp, { meshKind: 'points', geo: geoPoints });
  }
  for (const ki of kMats.instanced) {
    ownedMats.push(ki.material);
    const pg = makeProxyFromGeometry(ki.geometry);
    ownedGeos.push(pg);
    register('kitchen:vapour', ki.material, { meshKind: 'mesh', geo: pg });
  }

  // 8. Forage lazy instanced material
  const fMatForage = forageMaterial();
  const forageGeo = makeInstancedDummyGeo({ iTintA: 3, iTintB: 3, iData: 4, iMore: 2 }, 3);
  forageGeo.setAttribute('aInfo', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0], 3));
  ownedMats.push(fMatForage);
  ownedGeos.push(forageGeo);
  register('forage:plants', fMatForage, { meshKind: 'instanced', geo: forageGeo });

  // 9. ND systems lazy materials (PlaceGrid, nd-camera, nd-build, nd-coffee, nd-garden, nd-water)
  const tmpScene = new THREE.Scene();
  const pg = new PlaceGrid(tmpScene, 0.1);
  const pgMat = pg.mesh.material as THREE.Material;
  pg.mesh.removeFromParent();
  pg.mesh.geometry.dispose();
  const placeGridGeo = makeMinimalGeo({ indexed: true });
  ownedGeos.push(placeGridGeo);
  ownedMats.push(pgMat);
  register('nd:placeGrid', pgMat, { geo: placeGridGeo });

  const dashedLineMat = new THREE.LineDashedMaterial({ color: 0xbfe9ff, dashSize: 0.06, gapSize: 0.05, transparent: true, opacity: 0.7, depthWrite: false });
  ownedMats.push(dashedLineMat);
  register('nd:placeDashed', dashedLineMat, { meshKind: 'line', geo: geoLine });

  const picNoMap = pictureMaterial();
  const picWithMap = pictureMaterial();
  const dummyTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat);
  dummyTex.needsUpdate = true;
  picWithMap.map = dummyTex;
  ownedTex.push(dummyTex);
  ownedMats.push(picNoMap, picWithMap);
  register('nd:cameraNoMap', picNoMap, { geo: geoRgb });
  register('nd:cameraMap', picWithMap, { geo: geoRgb });

  const ndBuildMat = new THREE.MeshBasicMaterial({ color: 0xfff1c8, toneMapped: false });
  const ndCoffeeSteam = new THREE.MeshBasicMaterial({ color: 0xfaf7f0, transparent: true, opacity: 0.5, depthWrite: false, fog: true });
  const ndCoffeeLiquid = surfaceMaterial({ color: 0x261208, spec: 0.12, side: THREE.DoubleSide, cabin: true });
  const ndGardenRice = surfaceMaterial({ color: 0xf2c63d, emissive: 0xffe066, emissiveIntensity: 0.13, rim: 0.6, spec: 0.22, cabinLift: true });
  const ndGardenMote = new THREE.PointsMaterial({ size: 0.032, sizeAttenuation: true, vertexColors: true, map: dummyTex, transparent: true, depthWrite: false, toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
  const ndWaterLiq = surfaceMaterial({ color: 0x3a9bd5, spec: 0.12, side: THREE.DoubleSide, cabinLift: true });
  const ndCabinLiftPlain = surfaceMaterial({ color: 0x8ad14b, spec: 0.12, cabinLift: true });
  const ndCabinLiftMap = surfaceMaterial({ map: dummyTex, spec: 0.25, cabinLift: true });
  const ndCabinLiftMapDouble = surfaceMaterial({ map: dummyTex, spec: 0.05, side: THREE.DoubleSide, cabinLift: true });
  const ndGardenCane = surfaceMaterial({ color: 0xb69358, brush: 0.45, cabinLift: true });
  const heldBlueprintMapTrans = surfaceMaterial({ map: dummyTex, spec: 0.05, side: THREE.DoubleSide, cabinLift: true, opacity: 0.999 });
  const heldBlueprintColorTrans = surfaceMaterial({ color: 0xffffff, spec: 0.05, side: THREE.DoubleSide, cabinLift: true, opacity: 0.999 });
  ownedMats.push(
    ndBuildMat,
    ndCoffeeSteam,
    ndCoffeeLiquid,
    ndGardenRice,
    ndGardenMote,
    ndWaterLiq,
    ndCabinLiftPlain,
    ndCabinLiftMap,
    ndCabinLiftMapDouble,
    ndGardenCane,
    heldBlueprintMapTrans,
    heldBlueprintColorTrans,
  );
  register('nd:buildGlow', ndBuildMat, { geo: geoRgb });
  register('nd:coffeeSteam', ndCoffeeSteam, { geo: geoRgb });
  register('nd:coffeeLiquid', ndCoffeeLiquid, { geo: geoRgb });
  register('nd:gardenRice', ndGardenRice, { geo: geoRgb });
  register('nd:gardenMote', ndGardenMote, { meshKind: 'points', geo: geoPoints });
  register('nd:waterLiquid', ndWaterLiq, { geo: geoRgb });
  register('nd:cabinLiftPlain', ndCabinLiftPlain, { geo: geoRgb });
  register('nd:cabinLiftMap', ndCabinLiftMap, { geo: geoRgb });
  register('nd:cabinLiftMapDouble', ndCabinLiftMapDouble, { geo: geoRgb });
  register('nd:gardenCane', ndGardenCane, { geo: geoRgb });
  register('held:blueprintMapTrans', heldBlueprintMapTrans, { geo: geoRgb });
  register('held:blueprintColorTrans', heldBlueprintColorTrans, { geo: geoRgb });

  // 10. Fishing FishModel lazy variants
  for (const fm of fishWarmMaterials()) {
    ownedMats.push(fm);
    register('fishing:fishModel', fm, { geo: geoRgb });
  }

  // 11. Splashes carMat & heightMat + Grime + Coats + CargoBay offscreen passes
  const spMats = game.splashes.warmMaterials();
  const splashGeo = makeInstancedDummyGeo({ aSplash: 4, aKind: 2 });
  ownedGeos.push(splashGeo);
  for (const sm of spMats.worldInstanced) register('splashes:world', sm, { meshKind: 'mesh', geo: splashGeo });
  register('splashes:height', spMats.heightMat, { targetKind: 'byte', geo: geoRgb });

  for (const om of game.offscreenWarmMaterials()) register('offscreen:pass', om, { targetKind: 'byte', geo: geoRgb });

  // 12. Frame post-process & outline descriptors
  for (const fd of core.frame.warmDrawDescriptors(core.camera)) {
    const geo = fd.hasPartId ? makeBaseTriGeo(3) : geoRgb;
    if (fd.hasPartId) ownedGeos.push(geo);
    const m = new THREE.Mesh(geo, fd.material);
    m.frustumCulled = false;
    registerRaw(fd.owner, fd.targetKind, m, fd.camera, core.scene);
  }

  // 13. Clouds cube & Shadows & Crowns descriptors
  if (game.env.clouds) {
    for (const cd of game.env.clouds.programDescriptors()) {
      registerRaw(cd.owner, 'cube', cd.object, cd.camera, cd.scene, cd.face ?? 0);
    }
  }
  const shadowPrep = core.shadows?.programDescriptors(core.scene);
  if (shadowPrep) {
    for (const sd of shadowPrep.descriptors) {
      const targetKind: WarmDrawTargetKind = sd.owner.startsWith('shadow-') ? 'shadow' : 'world';
      const warmGroup = new THREE.Group();
      sd.object.traverse((child) => {
        if ((child as THREE.InstancedMesh).isInstancedMesh) {
          const im = child as THREE.InstancedMesh;
          const proxyGeo = makeProxyFromGeometry(im.geometry);
          ownedGeos.push(proxyGeo);
          const clone = new THREE.InstancedMesh(proxyGeo, im.material, 1);
          clone.setMatrixAt(0, idMat4);
          clone.frustumCulled = false;
          warmGroup.add(clone);
        } else if ((child as THREE.SkinnedMesh).isSkinnedMesh) {
          const sm = child as THREE.SkinnedMesh;
          const proxyGeo = makeProxyFromGeometry(sm.geometry);
          ownedGeos.push(proxyGeo);
          const clone = new THREE.SkinnedMesh(proxyGeo, sm.material);
          clone.bind(ownedSkeleton);
          clone.frustumCulled = false;
          warmGroup.add(clone);
        } else if ((child as THREE.Mesh).isMesh) {
          const m = child as THREE.Mesh;
          const proxyGeo = makeProxyFromGeometry(m.geometry);
          ownedGeos.push(proxyGeo);
          const clone = new THREE.Mesh(proxyGeo, m.material);
          clone.frustumCulled = false;
          warmGroup.add(clone);
        }
      });
      if (warmGroup.children.length) {
        registerRaw(sd.owner, targetKind, warmGroup, worldCam, sd.scene, sd.face);
      }
    }
  }
  const crownPrep = game.worldView?.crowns?.programDescriptors();
  if (crownPrep) {
    for (const cd of crownPrep.descriptors) {
      // Ensure count >= 1 on dummy proxy clone for 4x4 warm-draw without mutating live descriptors
      if ((cd.object as THREE.InstancedMesh).isInstancedMesh) {
        const im = cd.object as THREE.InstancedMesh;
        const proxyGeo = makeProxyFromGeometry(im.geometry);
        ownedGeos.push(proxyGeo);
        const clone = new THREE.InstancedMesh(proxyGeo, im.material, 1);
        clone.setMatrixAt(0, idMat4);
        clone.frustumCulled = false;
        if ((im as unknown as { isBatchedMesh?: boolean }).isBatchedMesh) {
          const drawCount = proxyGeo.index ? proxyGeo.index.count : proxyGeo.getAttribute('position').count;
          Object.assign(clone, {
            isBatchedMesh: true,
            _multiDrawStarts: new Int32Array([0]),
            _multiDrawCounts: new Int32Array([drawCount]),
            _multiDrawCount: 1,
            _colorsTexture: null,
            _matricesTexture: null,
            _indirectTexture: null,
          });
        }
        registerRaw(cd.owner, 'world', clone, worldCam, cd.scene);
      } else {
        registerRaw(cd.owner, 'world', cd.object, worldCam, cd.scene);
      }
    }
  }

  // 14. ExactDepthPrepass clones (warm-drawn against world MSAA target using 0-light depth scene)
  const depthPass = core.depthPrepass;
  if (depthPass) {
    for (const dd of depthPass.warmDrawDescriptors(core.scene, worldCam, [compileWorldGroup])) {
      const mesh = dd.object as THREE.Mesh;
      if (mesh.geometry) ownedGeos.push(mesh.geometry);
      registerRaw(dd.owner, 'world', dd.object, dd.camera, dd.scene);
    }
  }

  const compileGroups: StartupManifest['compileGroups'] = [];
  if (compileWorldGroup.children.length) {
    compileGroups.push({ owner: 'manifest:world', targetKind: 'world', group: compileWorldGroup, scene: core.scene, camera: worldCam });
  }
  if (compileHdrGroup.children.length) {
    compileGroups.push({ owner: 'manifest:hdr', targetKind: 'hdrNonMsaa', group: compileHdrGroup, scene: core.scene, camera: worldCam });
  }
  if (compileByteGroup.children.length) {
    compileGroups.push({ owner: 'manifest:byte', targetKind: 'byte', group: compileByteGroup, scene: core.scene, camera: worldCam });
  }

  return {
    compileGroups,
    depthWorldSources: [compileWorldGroup],
    warmDescriptors,
    dedupedCount: seen.size,
    dispose() {
      compileWorldGroup.clear();
      compileHdrGroup.clear();
      compileByteGroup.clear();
      shadowPrep?.release();
      for (const g of ownedGeos) g.dispose();
      ownedGeos.length = 0;
    },
    disposeRetained() {
      for (const fn of retainedDisposers) fn();
      retainedDisposers.length = 0;
      for (const m of ownedMats) m.dispose();
      ownedMats.length = 0;
      for (const t of ownedTex) t.dispose();
      ownedTex.length = 0;
      carLook.dispose();
    },
  };
}

/** Compile all manifest groups concurrently on their respective target formats (never draws). */
export async function compileManifestGroups(
  renderer: THREE.WebGLRenderer,
  worldTarget: THREE.WebGLRenderTarget,
  groups: StartupManifest['compileGroups'],
): Promise<number> {
  if (!groups.length) return 0;
  const hdrTarget = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: true, generateMipmaps: false });
  const byteTarget = new THREE.WebGLRenderTarget(4, 4, { type: THREE.UnsignedByteType, format: THREE.RGBAFormat, depthBuffer: true, generateMipmaps: false });
  const prevTarget = renderer.getRenderTarget();
  const prevFace = renderer.getActiveCubeFace();
  const prevMip = renderer.getActiveMipmapLevel();
  const prevViewport = renderer.getViewport(new THREE.Vector4());
  const prevScissor = renderer.getScissor(new THREE.Vector4());
  const prevScissorTest = renderer.getScissorTest();
  const pending: Promise<unknown>[] = [];
  let submitted = 0;
  try {
    for (const g of groups) {
      const t = g.targetKind === 'world' ? worldTarget : g.targetKind === 'hdrNonMsaa' ? hdrTarget : byteTarget;
      renderer.setRenderTarget(t);
      pending.push(renderer.compileAsync(g.group, g.camera, g.scene));
      submitted += g.group.children.length;
    }
  } finally {
    renderer.setRenderTarget(prevTarget, prevFace, prevMip);
    renderer.setViewport(prevViewport);
    renderer.setScissor(prevScissor);
    renderer.setScissorTest(prevScissorTest);
  }
  await Promise.allSettled(pending);
  hdrTarget.dispose();
  byteTarget.dispose();
  return submitted;
}
