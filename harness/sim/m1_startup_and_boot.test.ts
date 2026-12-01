import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { readParams } from '../../src/game/params';
import { cleanSettings } from '../../src/game/modcar/settings';
import { Clouds } from '../../src/game/env/clouds';
import { warmDrawStartupPrograms } from '../../src/game/render/programReady';
import { ExactDepthPrepass } from '../../src/game/render/exactDepthPrepass';
import { surfaceMaterial } from '../../src/game/render/materials';
import { shadowProgramDescriptors } from '../../src/game/render/shadowProgramProxies';
import { crownMaterial } from '../../src/game/render/crownMaterial';
import { buildStartupManifest } from '../../src/game/render/startupManifest';
import { MirrorPass } from '../../src/game/render/mirror';
import { CarMaterials } from '../../src/game/modcar/materials';
import { SONGS, renderSong } from '../../src/game/modcar/radio';
import { renderSongAsync } from '../../src/game/modcar/songRenderClient';
import { PartThumbs } from '../../src/game/modcar/thumbs';

it('preserves ?quality=ultra in readParams and removes tried from cleanSettings', () => {
  expect(readParams('?quality=ultra').quality).toBe('ultra');
  expect(readParams('?quality=med').quality).toBe('med');
  expect(readParams('').quality).toBe('high');
  const cleaned = cleanSettings({ quality: 'ultra', shadowQuality: 'med', renderScale: 0.85 } as Record<string, unknown>);
  expect(cleaned.quality).toBe('ultra');
  expect(cleaned.shadowQuality).toBe('med');
  expect(cleaned.renderScale).toBe(0.85);
  expect('tried' in (cleaned as unknown as Record<string, unknown>)).toBe(false);
});

it('warmDrawStartupPrograms renders across matching 4x4 targets and restores renderer state', async () => {
  const original = new THREE.WebGLRenderTarget(16, 16);
  const worldTarget = new THREE.WebGLRenderTarget(8, 8, { samples: 4 });
  const liveInit = new THREE.WebGLRenderTarget(8, 8);
  let active: THREE.WebGLRenderTarget | null = original;
  let face = 2;
  let mip = 1;
  let scissorTest = true;
  let autoClear = false;
  const viewport = new THREE.Vector4(1, 2, 10, 12);
  const scissor = new THREE.Vector4(3, 4, 8, 9);
  const clearColor = new THREE.Color(0.2, 0.3, 0.4);
  const drawnTargets: Array<{ w: number; h: number; samples: number; type: number; isCube: boolean }> = [];
  const initRenderTarget = vi.fn();
  const render = vi.fn((_scene: THREE.Scene, _cam: THREE.Camera) => {
    const rt = active as THREE.WebGLRenderTarget & { isWebGLCubeRenderTarget?: boolean };
    drawnTargets.push({
      w: rt.width,
      h: rt.height,
      samples: rt.samples ?? 0,
      type: rt.texture.type,
      isCube: !!rt.isWebGLCubeRenderTarget,
    });
  });
  const renderer = {
    capabilities: { reversedDepthBuffer: true },
    getRenderTarget: () => active,
    getActiveCubeFace: () => face,
    getActiveMipmapLevel: () => mip,
    getViewport: (v: THREE.Vector4) => v.copy(viewport),
    getScissor: (v: THREE.Vector4) => v.copy(scissor),
    getScissorTest: () => scissorTest,
    getClearColor: (c: THREE.Color) => c.copy(clearColor),
    getClearAlpha: () => 0.75,
    setRenderTarget: (t: THREE.WebGLRenderTarget | null, cf = 0, ml = 0) => {
      active = t;
      face = cf;
      mip = ml;
    },
    setViewport: (v: THREE.Vector4) => viewport.copy(v),
    setScissor: (v: THREE.Vector4) => scissor.copy(v),
    setScissorTest: (b: boolean) => {
      scissorTest = b;
    },
    setClearColor: vi.fn(),
    get autoClear() {
      return autoClear;
    },
    set autoClear(v: boolean) {
      autoClear = v;
    },
    initRenderTarget,
    render,
  } as unknown as THREE.WebGLRenderer;

  const cam = new THREE.PerspectiveCamera();
  const tri = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, -2, 3, -1, -2, -1, 3, -2], 3));
  const mat = new THREE.MeshBasicMaterial();
  const receipt = await warmDrawStartupPrograms(
    renderer,
    worldTarget,
    [
      { owner: 'w', targetKind: 'world', object: new THREE.Mesh(tri, mat), camera: cam },
      { owner: 'h', targetKind: 'hdrNonMsaa', object: new THREE.Mesh(tri, mat), camera: cam },
      { owner: 'b', targetKind: 'byte', object: new THREE.Mesh(tri, mat), camera: cam },
      { owner: 's', targetKind: 'shadow', object: new THREE.Mesh(tri, mat), camera: cam },
      { owner: 'c', targetKind: 'cube', object: new THREE.Scene(), camera: cam, face: 0 },
    ],
    { initTargets: [liveInit] },
  );

  expect(receipt.drawn).toBe(5);
  expect(receipt.failed).toBe(0);
  expect(initRenderTarget).toHaveBeenCalledWith(liveInit);
  expect(drawnTargets).toEqual([
    { w: 4, h: 4, samples: 4, type: THREE.HalfFloatType, isCube: false },
    { w: 4, h: 4, samples: 0, type: THREE.HalfFloatType, isCube: false },
    { w: 4, h: 4, samples: 0, type: THREE.UnsignedByteType, isCube: false },
    { w: 4, h: 4, samples: 0, type: THREE.UnsignedByteType, isCube: false },
    { w: 4, h: 4, samples: 0, type: THREE.HalfFloatType, isCube: true },
  ]);
  expect(active).toBe(original);
  expect(face).toBe(2);
  expect(mip).toBe(1);
  expect(scissorTest).toBe(true);
  expect(autoClear).toBe(false);

  tri.dispose();
  mat.dispose();
  original.dispose();
  worldTarget.dispose();
  liveInit.dispose();
});

it('slices initial cloud cubemap draw and defers synchronous drawAll when deferInitialDraw is active', () => {
  let renders = 0;
  const renderer = {
    getRenderTarget: () => null,
    setRenderTarget: vi.fn(),
    render: () => {
      renders++;
    },
  } as unknown as THREE.WebGLRenderer;
  const clouds = new Clouds(renderer, 7, { size: 32, steps: 8 });
  clouds.deferInitialDraw = true;
  clouds.update(10, 20, 0.3, 600);
  expect(renders).toBe(0);
  expect(Number.isNaN(clouds.centre.x)).toBe(true);

  const total = clouds.beginInitDraw(10, 20, 0.3);
  expect(total).toBe(80);
  expect(clouds.centre.x).toBe(10);
  let steps = 0;
  let done = false;
  while (!done && steps < 20) {
    const r = clouds.stepInitDraw(8, 100);
    done = r.done;
    steps++;
  }
  expect(done).toBe(true);
  expect(steps).toBe(10);
  expect(renders).toBe(80);
  expect(clouds.deferInitialDraw).toBe(false);
});

it('ExactDepthPrepass.prepare and shadowProgramDescriptors(includeHidden=true) traverse hidden meshes', async () => {
  const pass = new ExactDepthPrepass();
  const scene = new THREE.Scene();
  const hiddenGroup = new THREE.Group();
  hiddenGroup.visible = false;
  const mat = surfaceMaterial();
  const geo = new THREE.BoxGeometry();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.layers.set(1);
  hiddenGroup.add(mesh);
  scene.add(hiddenGroup);

  const cam = new THREE.PerspectiveCamera();
  cam.layers.enable(1);
  const target = new THREE.WebGLRenderTarget(8, 8, { depthBuffer: true });
  const renderer = {
    capabilities: { reversedDepthBuffer: true },
    xr: { enabled: false },
    clippingPlanes: [],
    info: { programs: [] },
    getRenderTarget: () => null,
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
    getViewport: (v: THREE.Vector4) => v.set(0, 0, 8, 8),
    getScissor: (v: THREE.Vector4) => v.set(0, 0, 8, 8),
    getScissorTest: () => false,
    setRenderTarget: vi.fn(),
    setViewport: vi.fn(),
    setScissor: vi.fn(),
    setScissorTest: vi.fn(),
    compileAsync: vi.fn(async () => undefined),
  } as unknown as THREE.WebGLRenderer;

  const receipt = await pass.prepare(renderer, scene, cam, target);
  expect(receipt.status).toBe('ready');
  expect(receipt.objects).toBe(1);

  const shadowMat = new THREE.MeshBasicMaterial();
  const defaultProxies = shadowProgramDescriptors(scene, [{ owner: 's', layer: 1, material: shadowMat, camera: cam, target }]);
  expect(defaultProxies.receipt.objects).toBe(0);
  defaultProxies.release();

  const hiddenProxies = shadowProgramDescriptors(scene, [{ owner: 's', layer: 1, material: shadowMat, camera: cam, target }], { includeHidden: true });
  expect(hiddenProxies.receipt.objects).toBe(1);
  hiddenProxies.release();

  pass.dispose();
  mat.dispose();
  shadowMat.dispose();
  geo.dispose();
  target.dispose();
});

it('renderSongAsync falls back cleanly to synchronous renderSong when Worker is unavailable', async () => {
  const asyncPcm = await renderSongAsync(SONGS[0], 11025);
  const syncPcm = renderSong(SONGS[0], 11025);
  expect(asyncPcm.length).toBe(syncPcm.length);
  expect(asyncPcm[100]).toBeCloseTo(syncPcm[100], 5);
});

it('streamedCrownPrograms sets non-zero _multiDrawCounts and uploaded variant texture, and BatchedMesh clone passes warmDrawStartupPrograms', async () => {
  vi.stubGlobal('location', { search: '' });
  vi.resetModules();
  const { streamedCrownPrograms } = await import('../../src/game/scene/crowns/streamedCrownPrograms');
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera();
  const target = new THREE.WebGLRenderTarget(8, 8);
  const baseMat = crownMaterial();
  const mockRenderer = {
    extensions: { has: (name: string) => name === 'WEBGL_multi_draw' },
  } as unknown as THREE.WebGLRenderer;

  try {
    const prep = streamedCrownPrograms(mockRenderer, scene, cam, target, baseMat);
    const crownMulti = prep.descriptors.find((d) => d.owner === 'crown-multi');
    expect(crownMulti).toBeDefined();
    const obj = crownMulti!.object as THREE.InstancedMesh & {
      isBatchedMesh?: boolean;
      _multiDrawStarts?: Int32Array;
      _multiDrawCounts?: Int32Array;
      _multiDrawCount?: number;
      _colorsTexture?: unknown;
      _matricesTexture?: unknown;
      _indirectTexture?: unknown;
    };
    expect(obj.isBatchedMesh).toBe(true);
    expect(obj._multiDrawStarts).toBeInstanceOf(Int32Array);
    expect(obj._multiDrawCounts).toBeInstanceOf(Int32Array);
    expect(obj._multiDrawCounts![0]).toBe(6);
    expect(obj._multiDrawCount).toBe(1);
    expect(obj._colorsTexture).toBeNull();
    expect(obj._matricesTexture).toBeNull();
    expect(obj._indirectTexture).toBeNull();

    const mat = obj.material as THREE.ShaderMaterial;
    const variantTex = mat.uniforms.tVariantRows?.value as THREE.Texture | undefined;
    expect(variantTex).toBeInstanceOf(THREE.DataTexture);
    expect(variantTex!.version).toBeGreaterThan(0);

    const worldTarget = new THREE.WebGLRenderTarget(8, 8, { samples: 4 });
    const warmRenderer = {
      capabilities: { reversedDepthBuffer: true },
      xr: { enabled: false },
      autoClear: true,
      getRenderTarget: () => null,
      getActiveCubeFace: () => 0,
      getActiveMipmapLevel: () => 0,
      getViewport: (v: THREE.Vector4) => v.set(0, 0, 8, 8),
      getScissor: (v: THREE.Vector4) => v.set(0, 0, 8, 8),
      getScissorTest: () => false,
      getClearColor: (c: THREE.Color) => c.set(0, 0, 0),
      getClearAlpha: () => 0,
      setClearColor: vi.fn(),
      setRenderTarget: vi.fn(),
      setViewport: vi.fn(),
      setScissor: vi.fn(),
      setScissorTest: vi.fn(),
      render: vi.fn((s: THREE.Scene) => {
        const m = s.children[0] as unknown as typeof obj;
        if (!m._multiDrawCounts || m._multiDrawCounts[0] <= 0) {
          throw new Error('multiDraw count must be > 0');
        }
      }),
    } as unknown as THREE.WebGLRenderer;

    const receipt = await warmDrawStartupPrograms(warmRenderer, worldTarget, [
      { owner: 'crown-multi', targetKind: 'world', object: obj, camera: cam, scene },
    ]);
    expect(receipt.failed).toBe(0);
    expect(receipt.drawn).toBe(1);

    prep.dispose();
    baseMat.dispose();
    target.dispose();
    worldTarget.dispose();
  } finally {
    vi.unstubAllGlobals();
  }
});

it('buildStartupManifest.dispose releases temp groups/geos while disposeRetained keeps owned materials alive until teardown', () => {
  const dummyCtx = new Proxy(
    {},
    {
      get: (_t, prop) => {
        if (prop === 'createImageData') return (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h });
        if (prop === 'getImageData') return (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h });
        if (prop === 'createRadialGradient' || prop === 'createLinearGradient') return () => ({ addColorStop: () => {} });
        if (prop === 'measureText') return () => ({ width: 0 });
        return () => {};
      },
    },
  );
  vi.stubGlobal('document', {
    createElement: () => ({ width: 256, height: 256, getContext: () => dummyCtx, style: {} }),
  });
  const heightMat = new THREE.ShaderMaterial();
  const stubGame = {
    core: {
      renderer: {} as THREE.WebGLRenderer,
      scene: new THREE.Scene(),
      camera: new THREE.PerspectiveCamera(),
      frame: { warmDrawDescriptors: () => [] },
      shadows: null,
      depthPrepass: null,
    },
    equipStudio: { scene: new THREE.Scene() },
    worldView: null,
    provingView: null,
    wonders: null,
    beacons: null,
    mats: new CarMaterials(),
    splashes: { warmMaterials: () => ({ worldInstanced: [], heightMat }) },
    offscreenWarmMaterials: () => [],
    env: { clouds: null },
  } as unknown as Parameters<typeof buildStartupManifest>[0];

  let manifest: ReturnType<typeof buildStartupManifest>;
  try {
    manifest = buildStartupManifest(stubGame);
  } catch (err) {
    vi.unstubAllGlobals();
    throw err;
  }
  const retainedMats = new Set<THREE.Material>();
  for (const d of manifest.warmDescriptors) {
    d.object.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      if (Array.isArray(m)) m.forEach((mm) => retainedMats.add(mm));
      else if (m) retainedMats.add(m);
    });
  }
  expect(retainedMats.size).toBeGreaterThan(10);

  let disposedMatCount = 0;
  let disposedGeoCount = 0;
  const trackedGeoDisposals = new WeakSet<THREE.BufferGeometry>();
  const origGeoDispose = THREE.BufferGeometry.prototype.dispose;
  const origMatDispose = THREE.Material.prototype.dispose;
  const geoSpy = vi.spyOn(THREE.BufferGeometry.prototype, 'dispose').mockImplementation(function (this: THREE.BufferGeometry) {
    if (!trackedGeoDisposals.has(this)) {
      trackedGeoDisposals.add(this);
      disposedGeoCount++;
    }
    return origGeoDispose.call(this);
  });
  const matSpy = vi.spyOn(THREE.Material.prototype, 'dispose').mockImplementation(function (this: THREE.Material) {
    if (retainedMats.has(this)) disposedMatCount++;
    return origMatDispose.call(this);
  });

  try {
    manifest.dispose();
    expect(disposedGeoCount).toBeGreaterThan(5);
    expect(disposedMatCount).toBe(0);

    manifest.disposeRetained();
    expect(disposedMatCount).toBeGreaterThan(10);
  } finally {
    vi.unstubAllGlobals();
    geoSpy.mockRestore();
    matSpy.mockRestore();
    heightMat.dispose();
    stubGame.mats.dispose();
  }
});

it('buildStartupManifest registers render/floraMaterial, spires:woods, biome:heroPeak, nd:coffeeLiquid, and exact biome geometry attributes', () => {
  const dummyCtx = new Proxy(
    {},
    {
      get: (_t, prop) => {
        if (prop === 'createImageData') return (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h });
        if (prop === 'getImageData') return (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h });
        if (prop === 'createRadialGradient' || prop === 'createLinearGradient') return () => ({ addColorStop: () => {} });
        if (prop === 'measureText') return () => ({ width: 0 });
        return () => {};
      },
    },
  );
  vi.stubGlobal('document', {
    createElement: () => ({ width: 256, height: 256, getContext: () => dummyCtx, style: {} }),
  });
  const heightMat = new THREE.ShaderMaterial();
  const stubGame = {
    core: {
      renderer: {} as THREE.WebGLRenderer,
      scene: new THREE.Scene(),
      camera: new THREE.PerspectiveCamera(),
      frame: { warmDrawDescriptors: () => [] },
      shadows: null,
      depthPrepass: null,
    },
    equipStudio: { scene: new THREE.Scene() },
    worldView: null,
    provingView: null,
    wonders: null,
    beacons: null,
    mats: new CarMaterials(),
    splashes: { warmMaterials: () => ({ worldInstanced: [], heightMat }) },
    offscreenWarmMaterials: () => [],
    env: { clouds: null },
  } as unknown as Parameters<typeof buildStartupManifest>[0];

  const manifest = buildStartupManifest(stubGame);
  try {
    const floraDesc = manifest.warmDescriptors.find((d) => d.owner === 'world:floraMat');
    expect(floraDesc).toBeDefined();
    const floraMesh = floraDesc!.object as THREE.Mesh;
    expect((floraMesh as THREE.InstancedMesh).isInstancedMesh).toBeFalsy();
    for (const attr of ['aPlace', 'aShape', 'aLook', 'aLie']) {
      const ba = floraMesh.geometry.getAttribute(attr) as THREE.InstancedBufferAttribute | undefined;
      expect(ba).toBeDefined();
      expect(ba!.isInstancedBufferAttribute).toBe(true);
    }
    expect(floraMesh.geometry.getAttribute('normal')).toBeUndefined();
    const floraMat = floraMesh.material as THREE.ShaderMaterial;
    expect(floraMat.vertexShader).toContain('rtPlantVertex');
    expect(floraMat.vertexShader).not.toContain('instanceMatrix');
    expect(floraMat.vertexShader).not.toContain('vBright');

    const spiresWoodsDesc = manifest.warmDescriptors.find((d) => d.owner === 'spires:woods');
    expect(spiresWoodsDesc).toBeDefined();
    const spiresWoodsMesh = spiresWoodsDesc!.object as THREE.Mesh;
    expect((spiresWoodsMesh as THREE.InstancedMesh).isInstancedMesh).toBeFalsy();
    expect(spiresWoodsMesh.geometry.getAttribute('aRoot')).toBeDefined();
    expect(spiresWoodsMesh.geometry.getAttribute('aInfo')).toBeDefined();
    expect((spiresWoodsMesh.material as THREE.ShaderMaterial).vertexShader).toContain('smoothstep(0.0, 1.0, dist)');

    const heroPeakDesc = manifest.warmDescriptors.find((d) => d.owner === 'biome:heroPeak');
    expect(heroPeakDesc).toBeDefined();
    const heroPeakMat = (heroPeakDesc!.object as THREE.Mesh).material as THREE.ShaderMaterial;
    expect(heroPeakMat.defines).toHaveProperty('RT_BRUSH');
    expect(heroPeakMat.defines).not.toHaveProperty('RT_SNOW');

    const coffeeLiqDesc = manifest.warmDescriptors.find((d) => d.owner === 'nd:coffeeLiquid');
    expect(coffeeLiqDesc).toBeDefined();
    const coffeeLiqMat = (coffeeLiqDesc!.object as THREE.Mesh).material as THREE.ShaderMaterial;
    expect(coffeeLiqMat.defines).toHaveProperty('RT_DOUBLE');
    expect(coffeeLiqMat.defines).toHaveProperty('RT_CABIN');

    const waterLiqDesc = manifest.warmDescriptors.find((d) => d.owner === 'nd:waterLiquid');
    expect(waterLiqDesc).toBeDefined();
    const waterLiqMat = (waterLiqDesc!.object as THREE.Mesh).material as THREE.ShaderMaterial;
    expect(waterLiqMat.defines).toHaveProperty('RT_DOUBLE');
    expect(waterLiqMat.defines).toHaveProperty('RT_CABIN_LIFT');

    const cabinPlainMat = (manifest.warmDescriptors.find((d) => d.owner === 'nd:cabinLiftPlain')?.object as THREE.Mesh | undefined)?.material as THREE.ShaderMaterial | undefined;
    expect(cabinPlainMat).toBeDefined();
    expect(cabinPlainMat!.defines).toHaveProperty('RT_CABIN_LIFT');
    expect(cabinPlainMat!.defines).not.toHaveProperty('RT_MAP');
    expect(cabinPlainMat!.defines).not.toHaveProperty('RT_DOUBLE');
    expect(cabinPlainMat!.defines).not.toHaveProperty('RT_BRUSH');
    expect(cabinPlainMat!.defines).not.toHaveProperty('RT_RIM');
    expect(cabinPlainMat!.transparent).toBe(false);

    const cabinMapMat = (manifest.warmDescriptors.find((d) => d.owner === 'nd:cabinLiftMap')?.object as THREE.Mesh | undefined)?.material as THREE.ShaderMaterial | undefined;
    expect(cabinMapMat).toBeDefined();
    expect(cabinMapMat!.defines).toHaveProperty('RT_MAP');
    expect(cabinMapMat!.defines).toHaveProperty('RT_CABIN_LIFT');
    expect(cabinMapMat!.defines).not.toHaveProperty('RT_DOUBLE');
    expect(cabinMapMat!.transparent).toBe(false);

    const cabinMapDoubleMat = (manifest.warmDescriptors.find((d) => d.owner === 'nd:cabinLiftMapDouble')?.object as THREE.Mesh | undefined)?.material as THREE.ShaderMaterial | undefined;
    expect(cabinMapDoubleMat).toBeDefined();
    expect(cabinMapDoubleMat!.defines).toHaveProperty('RT_MAP');
    expect(cabinMapDoubleMat!.defines).toHaveProperty('RT_DOUBLE');
    expect(cabinMapDoubleMat!.defines).toHaveProperty('RT_CABIN_LIFT');
    expect(cabinMapDoubleMat!.transparent).toBe(false);

    const gardenCaneMat = (manifest.warmDescriptors.find((d) => d.owner === 'nd:gardenCane')?.object as THREE.Mesh | undefined)?.material as THREE.ShaderMaterial | undefined;
    expect(gardenCaneMat).toBeDefined();
    expect(gardenCaneMat!.defines).toHaveProperty('RT_BRUSH');
    expect(gardenCaneMat!.defines).toHaveProperty('RT_CABIN_LIFT');
    expect(gardenCaneMat!.transparent).toBe(false);

    const bpMapTransMat = (manifest.warmDescriptors.find((d) => d.owner === 'held:blueprintMapTrans')?.object as THREE.Mesh | undefined)?.material as THREE.ShaderMaterial | undefined;
    expect(bpMapTransMat).toBeDefined();
    expect(bpMapTransMat!.defines).toHaveProperty('RT_MAP');
    expect(bpMapTransMat!.defines).toHaveProperty('RT_DOUBLE');
    expect(bpMapTransMat!.defines).toHaveProperty('RT_CABIN_LIFT');
    expect(bpMapTransMat!.transparent).toBe(true);

    const bpColorTransMat = (manifest.warmDescriptors.find((d) => d.owner === 'held:blueprintColorTrans')?.object as THREE.Mesh | undefined)?.material as THREE.ShaderMaterial | undefined;
    expect(bpColorTransMat).toBeDefined();
    expect(bpColorTransMat!.defines).toHaveProperty('RT_DOUBLE');
    expect(bpColorTransMat!.defines).toHaveProperty('RT_CABIN_LIFT');
    expect(bpColorTransMat!.defines).not.toHaveProperty('RT_MAP');
    expect(bpColorTransMat!.transparent).toBe(true);

    const gardenMoteDesc = manifest.warmDescriptors.find((d) => d.owner === 'nd:gardenMote');
    expect(gardenMoteDesc).toBeDefined();
    const gardenMotePoints = gardenMoteDesc!.object as THREE.Points;
    expect(gardenMotePoints.isPoints).toBe(true);
    expect(gardenMotePoints.geometry.getAttribute('position')?.itemSize).toBe(3);
    expect(gardenMotePoints.geometry.getAttribute('color')?.itemSize).toBe(3);
    const gardenMoteMat = gardenMotePoints.material as THREE.PointsMaterial;
    expect(gardenMoteMat).toBeInstanceOf(THREE.PointsMaterial);
    expect(gardenMoteMat.map).not.toBeNull();
    expect(gardenMoteMat.vertexColors).toBe(true);

    const placeGridDesc = manifest.warmDescriptors.find((d) => d.owner === 'nd:placeGrid');
    expect(placeGridDesc).toBeDefined();
    const placeGridMesh = placeGridDesc!.object as THREE.Mesh;
    expect(placeGridMesh.geometry.getAttribute('position')).toBeDefined();
    expect(placeGridMesh.geometry.index).not.toBeNull();
    expect(placeGridMesh.geometry.getAttribute('normal')).toBeUndefined();
    expect(manifest.depthWorldSources.length).toBeGreaterThan(0);

    const spireRockMesh = manifest.warmDescriptors.find((d) => d.owner === 'spires:rock')?.object as THREE.Mesh;
    expect(spireRockMesh?.geometry.getAttribute('aRock')).toBeDefined();
    expect(spireRockMesh?.geometry.index).not.toBeNull();
    const apronMesh = manifest.warmDescriptors.find((d) => d.owner === 'biome:apron')?.object as THREE.Mesh;
    expect(apronMesh?.geometry.getAttribute('aRad')).toBeDefined();
    const poolMesh = manifest.warmDescriptors.find((d) => d.owner === 'biome:fallPool')?.object as THREE.Mesh;
    expect(poolMesh?.geometry.getAttribute('aPool')).toBeDefined();
    const surfMesh = manifest.warmDescriptors.find((d) => d.owner === 'biome:surf')?.object as THREE.Mesh;
    expect(surfMesh?.geometry.getAttribute('aRing')).toBeDefined();
  } finally {
    manifest.dispose();
    manifest.disposeRetained();
    vi.unstubAllGlobals();
    heightMat.dispose();
    stubGame.mats.dispose();
  }
});

it('MirrorPass.render unconditionally hides wonder:pan and wonder:lake and restores visibility', () => {
  const pass = new MirrorPass(false);
  pass.plane = 0;
  const scene = new THREE.Scene();
  const pan = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
  pan.name = 'wonder:pan';
  const lake = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
  lake.name = 'wonder:lake';
  const car = new THREE.Group();
  car.name = 'modcar:v0';
  scene.add(pan, lake, car);

  const cam = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  let seenPanVisible = true;
  let seenLakeVisible = true;
  const renderer = {
    getDrawingBufferSize: (v: THREE.Vector2) => v.set(16, 16),
    setRenderTarget: vi.fn(),
    setClearColor: vi.fn(),
    clear: vi.fn(),
    render: vi.fn(() => {
      seenPanVisible = pan.visible;
      seenLakeVisible = lake.visible;
    }),
  } as unknown as THREE.WebGLRenderer;

  cam.position.set(0, 0.5, 0);
  cam.updateMatrixWorld(true);
  pass.render(renderer, scene, cam, 0);
  expect(seenPanVisible).toBe(false);
  expect(seenLakeVisible).toBe(false);
  expect(pan.visible).toBe(true);
  expect(lake.visible).toBe(true);
  expect(car.visible).toBe(true);

  cam.position.set(0, 50, 0);
  cam.updateMatrixWorld(true);
  pass.render(renderer, scene, cam, 0);
  expect(seenPanVisible).toBe(false);
  expect(seenLakeVisible).toBe(false);
  expect(pan.visible).toBe(true);
  expect(lake.visible).toBe(true);
  expect(car.visible).toBe(true);

  pan.geometry.dispose();
  (pan.material as THREE.Material).dispose();
  lake.geometry.dispose();
  (lake.material as THREE.Material).dispose();
});

it('CarMaterials.setFrameOf updates exact owner and owner+sub in O(1) without touching others', () => {
  const mats = new CarMaterials();
  const lMain = mats.look('loose:1', { paint: 0xff0000, paint2: 0xff0000 });
  const lSub = mats.look('loose:1+tire', { paint: 0x222222, paint2: 0x222222 });
  const lOther = mats.look('loose:2', { paint: 0x00ff00, paint2: 0x00ff00 });

  const spyMain = vi.spyOn(lMain, 'setCarFrame');
  const spySub = vi.spyOn(lSub, 'setCarFrame');
  const spyOther = vi.spyOn(lOther, 'setCarFrame');

  const m = new THREE.Matrix4().makeTranslation(10, 2, -5);
  mats.setFrameOf('loose:1', m);
  expect(spyMain).toHaveBeenCalledTimes(1);
  expect(spySub).toHaveBeenCalledTimes(1);
  expect(spyOther).toHaveBeenCalledTimes(0);

  mats.drop('loose:1+tire');
  mats.setFrameOf('loose:1', m);
  expect(spyMain).toHaveBeenCalledTimes(2);
  expect(spySub).toHaveBeenCalledTimes(1);
  expect(spyOther).toHaveBeenCalledTimes(0);

  mats.dispose();
});

it('shadowProgramDescriptors includes allowOverride=false meshes when includeAllowOverrideFalse is true', () => {
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera();
  cam.layers.enable(1);
  const target = new THREE.WebGLRenderTarget(8, 8);
  const overrideMat = new THREE.MeshBasicMaterial();
  const ownShadowMat = new THREE.MeshDepthMaterial();
  const meshMat = new THREE.MeshBasicMaterial();
  meshMat.allowOverride = false;
  const geo = new THREE.BoxGeometry();
  const mesh = new THREE.Mesh(geo, meshMat);
  mesh.name = 'player:body_shadow';
  mesh.layers.set(1);
  mesh.customDepthMaterial = ownShadowMat;
  scene.add(mesh);

  const defaultPrep = shadowProgramDescriptors(scene, [{ owner: 'near', layer: 1, material: overrideMat, camera: cam, target }]);
  expect(defaultPrep.receipt.unsupported.length).toBe(1);
  expect(defaultPrep.receipt.objects).toBe(0);
  defaultPrep.release();

  const optInPrep = shadowProgramDescriptors(scene, [{ owner: 'near', layer: 1, material: overrideMat, camera: cam, target }], {
    includeHidden: true,
    includeAllowOverrideFalse: true,
  });
  expect(optInPrep.receipt.unsupported.length).toBe(0);
  expect(optInPrep.receipt.objects).toBe(1);
  const proxyGroup = optInPrep.descriptors[0].object;
  const proxyMesh = proxyGroup.children[0] as THREE.Mesh;
  expect(proxyMesh.material).toBe(meshMat);
  optInPrep.release();

  overrideMat.dispose();
  ownShadowMat.dispose();
  meshMat.dispose();
  geo.dispose();
  target.dispose();
});

it('ExactDepthPrepass.prepare and warmDrawDescriptors include extraSources lazy surfaceMaterial entries and retain depth clones', async () => {
  const pass = new ExactDepthPrepass();
  const scene = new THREE.Scene();
  const extraGroup = new THREE.Group();
  const coffeeMat = surfaceMaterial({ color: 0x261208, spec: 0.12, side: THREE.DoubleSide, cabin: true });
  const geo = new THREE.BoxGeometry();
  const coffeeMesh = new THREE.Mesh(geo, coffeeMat);
  coffeeMesh.visible = false;
  extraGroup.add(coffeeMesh);

  const cam = new THREE.PerspectiveCamera();
  const target = new THREE.WebGLRenderTarget(8, 8, { depthBuffer: true });
  const renderer = {
    capabilities: { reversedDepthBuffer: true },
    xr: { enabled: false },
    clippingPlanes: [],
    info: { programs: [] },
    getRenderTarget: () => null,
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
    getViewport: (v: THREE.Vector4) => v.set(0, 0, 8, 8),
    getScissor: (v: THREE.Vector4) => v.set(0, 0, 8, 8),
    getScissorTest: () => false,
    setRenderTarget: vi.fn(),
    setViewport: vi.fn(),
    setScissor: vi.fn(),
    setScissorTest: vi.fn(),
    compileAsync: vi.fn(async () => undefined),
  } as unknown as THREE.WebGLRenderer;

  try {
    const descriptors = pass.warmDrawDescriptors(scene, cam, [extraGroup]);
    expect(descriptors).toHaveLength(1);
    expect(descriptors[0].owner).toBe('depth-prepass');
    const depthMat = (descriptors[0].object as THREE.Mesh).material as THREE.ShaderMaterial;
    expect(depthMat.fragmentShader).toBe('void main() { gl_FragColor = vec4(0.0); }');
    expect(depthMat.colorWrite).toBe(false);
    expect(depthMat.defines).toHaveProperty('RT_DOUBLE');
    expect(depthMat.defines).toHaveProperty('RT_CABIN');

    const receipt = await pass.prepare(renderer, scene, cam, target, [extraGroup]);
    expect(receipt.status).toBe('ready');
    expect(receipt.objects).toBe(1);
    expect(receipt.materials).toBe(1);
    expect(receipt.retained).toBe(1);

    // Clearing manifest compile group does not evict retained depth clones while coffeeMat is alive.
    extraGroup.clear();
    expect(pass.stats.materials).toBe(1);
    for (const d of descriptors) ((d.object as THREE.Mesh).geometry as THREE.BufferGeometry).dispose();
  } finally {
    pass.dispose();
    coffeeMat.dispose();
    geo.dispose();
    target.dispose();
  }
});

it('PartThumbs.prepare warms ownLook MeshToonMaterial variants and retains them until dispose()', async () => {
  const headlessThumbs = new PartThumbs();
  await headlessThumbs.prepare([]);
  expect(headlessThumbs.prepareStats.reason).toBe('no-context');
  headlessThumbs.dispose();

  const thumbs = new PartThumbs();
  const renderedMats: THREE.Material[] = [];
  const fakeRenderer = {
    getContext: () => ({}),
    render: vi.fn((scene: THREE.Scene) => {
      scene.traverse((o) => {
        const m = (o as THREE.Mesh).material;
        if (m instanceof THREE.MeshToonMaterial) renderedMats.push(m);
      });
    }),
    dispose: vi.fn(),
  } as unknown as THREE.WebGLRenderer;

  (thumbs as unknown as { renderer: THREE.WebGLRenderer }).renderer = fakeRenderer;
  const disposedMats = new Set<THREE.Material>();
  const origMatDispose = THREE.Material.prototype.dispose;
  const matSpy = vi.spyOn(THREE.Material.prototype, 'dispose').mockImplementation(function (this: THREE.Material) {
    disposedMats.add(this);
    return origMatDispose.call(this);
  });

  try {
    await thumbs.prepare([]);
    expect(thumbs.prepareStats.completed).toBe(true);
    expect(renderedMats).toHaveLength(3);
    expect(renderedMats.some((m) => m instanceof THREE.MeshToonMaterial && !!m.map && !m.vertexColors && m.side === THREE.DoubleSide)).toBe(true);
    expect(renderedMats.some((m) => m instanceof THREE.MeshToonMaterial && !m.map && m.vertexColors && m.side === THREE.DoubleSide)).toBe(true);
    expect(renderedMats.some((m) => m instanceof THREE.MeshToonMaterial && !m.map && !m.vertexColors && m.side === THREE.DoubleSide)).toBe(true);

    const warmOwned = (thumbs as unknown as { warmOwned: Set<THREE.Material> }).warmOwned;
    expect(warmOwned.size).toBe(3);
    for (const m of renderedMats) {
      expect(warmOwned.has(m)).toBe(true);
      expect(disposedMats.has(m)).toBe(false);
    }

    thumbs.dispose();
    for (const m of renderedMats) expect(disposedMats.has(m)).toBe(true);
    expect(warmOwned.size).toBe(0);
  } finally {
    matSpy.mockRestore();
    thumbs.dispose();
  }
});

it('BookUi shares ctx.thumbs without disposing it and falls back to its own PartThumbs when omitted', async () => {
  const [{ BookUi }, { PartThumbs: ActivePartThumbs }] = await Promise.all([
    import('../../src/game/modcar/v3/kitchen/bookUi'),
    import('../../src/game/modcar/thumbs'),
  ]);
  const makeEl = () => ({
    className: '',
    textContent: '',
    innerHTML: '',
    offsetWidth: 0,
    remove: vi.fn(),
    querySelector: () => null,
    classList: { toggle: vi.fn(), add: vi.fn(), remove: vi.fn() },
  });
  vi.stubGlobal('document', {
    head: { appendChild: vi.fn() },
    createElement: () => makeEl(),
  });
  vi.stubGlobal('window', { removeEventListener: vi.fn() });

  const shared = new ActivePartThumbs();
  const sharedDispose = vi.spyOn(shared, 'dispose');
  const sharedReq = vi.spyOn(shared, 'request').mockImplementation(() => {});
  const root = { appendChild: vi.fn() };
  try {
    const uiShared = new BookUi(
      { thumbs: shared, ui: { root } } as unknown as ConstructorParameters<typeof BookUi>[0],
      {} as unknown as ConstructorParameters<typeof BookUi>[1],
    );
    uiShared.reveal({ dish: 'tomato_egg', fail: null, zh: '番茄炒蛋', stars: 1, perfect: false, first: false, food: 20, more: false, reason: '' });
    expect(sharedReq).toHaveBeenCalledTimes(1);
    uiShared.dispose();
    expect(sharedDispose).not.toHaveBeenCalled();

    const protoDispose = vi.spyOn(ActivePartThumbs.prototype, 'dispose');
    const uiFallback = new BookUi(
      { ui: { root } } as unknown as ConstructorParameters<typeof BookUi>[0],
      {} as unknown as ConstructorParameters<typeof BookUi>[1],
    );
    uiFallback.dispose();
    expect(protoDispose).toHaveBeenCalledTimes(1);
    protoDispose.mockRestore();
  } finally {
    vi.unstubAllGlobals();
    sharedReq.mockRestore();
    sharedDispose.mockRestore();
    shared.dispose();
  }
});
