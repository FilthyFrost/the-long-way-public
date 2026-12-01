import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { computeIndoorPortalState, cullGroupByPortal, isCameraInsideGarage, roofUnderGarage, sphereVisibleThroughPortal } from '../../src/game/modcar/garagePortal';
import { buildWallShadowBacking } from '../../src/game/modcar/garage';
import { garageCelMaterial, garageFloorMaterial } from '../../src/game/modcar/garageLook';
import { garageRingExitShader, originalGarageRingExitShader } from '../../src/game/render/garageRingExit';
import { garageBoundsShader, originalGarageBoundsShader } from '../../src/game/render/shadowBounds';
import { garageShadowZeroShader, originalLightZeroShader } from '../../src/game/render/lightZeroShader';
import { ShadowPass } from '../../src/game/render/shadow';
import { skyDomeMaterial, skyUniforms } from '../../src/game/env/sky';
import { Environment } from '../../src/game/env/environment';
import { MirrorPass } from '../../src/game/render/mirror';
import { applyGhost } from '../../src/game/render/carMaterials';
import { Clouds } from '../../src/game/env/clouds';
import { floraUniforms } from '../../src/game/render/floraMaterial';

describe('M2 Wave 2 (F7, F8, F9, F10)', () => {
  it('F7: computeIndoorPortalState handles partial DOOR_R=0.62, rear wall culling, windows, skylights, round gable, and outdoor camera', () => {
    const cam = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 1000);
    const origin = { x: 0, y: 0, z: 0 };

    // Inside garage looking at rear-left solid corner (-X, -Z) with default DOOR_R=0.62: no portal in view
    cam.position.set(-3.5, 1.6, -2.0);
    cam.lookAt(-7.0, 1.6, -4.5);
    cam.updateMatrixWorld();
    const rearState = computeIndoorPortalState(cam, origin, { left: 0, right: 0.62 });
    expect(rearState.indoorsCam).toBe(true);
    expect(rearState.portalVisible).toBe(false);
    expect(rearState.portalNdc).toBeNull();

    // Looking toward +X (open DOOR_R=0.62, even though doorsOpen() is false): door portal is visible
    cam.lookAt(7.0, 1.6, 0.8);
    cam.updateMatrixWorld();
    const doorState = computeIndoorPortalState(cam, origin, { left: 0, right: 0.62 });
    expect(doorState.indoorsCam).toBe(true);
    expect(doorState.portalVisible).toBe(true);
    expect(doorState.portalNdc).not.toBeNull();

    // Doors completely shut, looking at rear-left corner: culled; looking at win_B+2.6 (-7, 1.9, 2.6): visible
    cam.position.set(-3.5, 1.7, -2.0);
    cam.lookAt(-7.0, 1.7, -4.5);
    cam.updateMatrixWorld();
    expect(computeIndoorPortalState(cam, origin, { left: 0, right: 0 }).portalVisible).toBe(false);

    cam.position.set(-1.0, 1.7, 0.0);
    cam.lookAt(-7.0, 1.9, 2.6);
    cam.updateMatrixWorld();
    expect(computeIndoorPortalState(cam, origin, { left: 0, right: 0 }).portalVisible).toBe(true);

    // Doors shut, looking straight up at sky_+1.8 skylight
    cam.position.set(2.35, 1.6, 2.4);
    cam.lookAt(2.35, 5.5, 2.4);
    cam.updateMatrixWorld();
    expect(computeIndoorPortalState(cam, origin, { left: 0, right: 0 }).portalVisible).toBe(true);

    // Doors shut, looking up at front gable round window (7.02, 4.92, 0)
    cam.position.set(0.0, 1.6, 0.0);
    cam.lookAt(7.02, 4.92, 0.0);
    cam.updateMatrixWorld();
    expect(computeIndoorPortalState(cam, origin, { left: 0, right: 0 }).portalVisible).toBe(true);

    // Camera outside garage (bay2 area)
    cam.position.set(10.0, 1.6, 2.0);
    cam.lookAt(20.0, 1.6, 2.0);
    cam.updateMatrixWorld();
    const outState = computeIndoorPortalState(cam, origin, { left: 0, right: 0 });
    expect(outState.indoorsCam).toBe(false);
    expect(outState.portalVisible).toBe(true);

    // Sloped roof boundary check
    expect(isCameraInsideGarage(0, roofUnderGarage(0) - 0.12, 0)).toBe(true);
    expect(isCameraInsideGarage(0, roofUnderGarage(0) + 0.05, 0)).toBe(false);
  });

  it('F7: cullGroupByPortal disables layer 0 outside portal NDC, preserves frustumCulled=false, and restores cleanly', () => {
    const cam = new THREE.PerspectiveCamera(60, 1, 0.1, 500);
    cam.position.set(0, 1.6, 0);
    cam.lookAt(7, 1.6, 1);
    cam.updateMatrixWorld();
    const state = computeIndoorPortalState(cam, { x: 0, y: 0, z: 0 }, { left: 0, right: 0.62 });
    expect(state.portalVisible).toBe(true);
    expect(state.portalNdc).not.toBeNull();

    const group = new THREE.Group();
    const frontGeo = new THREE.BoxGeometry(1, 1, 1);
    frontGeo.computeBoundingSphere();
    const frontMesh = new THREE.Mesh(frontGeo, new THREE.MeshBasicMaterial());
    frontMesh.position.set(20, 1.6, 2);

    const behindGeo = new THREE.BoxGeometry(1, 1, 1);
    behindGeo.computeBoundingSphere();
    const behindMesh = new THREE.Mesh(behindGeo, new THREE.MeshBasicMaterial());
    behindMesh.position.set(-20, 1.6, 0);

    const shaderMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial());
    shaderMesh.frustumCulled = false;
    shaderMesh.position.set(-20, 1.6, 0);

    group.add(frontMesh, behindMesh, shaderMesh);
    cullGroupByPortal(group, state.portalNdc, cam);

    expect(frontMesh.layers.isEnabled(0)).toBe(true);
    expect(behindMesh.layers.isEnabled(0)).toBe(false);
    expect(shaderMesh.layers.isEnabled(0)).toBe(true);
    expect(sphereVisibleThroughPortal(new THREE.Vector3(-20, 1.6, 0), 1, cam, state.portalNdc!)).toBe(false);

    cullGroupByPortal(group, null, cam, true);
    expect(behindMesh.layers.isEnabled(0)).toBe(true);

    frontGeo.dispose();
    behindGeo.dispose();
    shaderMesh.geometry.dispose();
    (frontMesh.material as THREE.Material).dispose();
    (behindMesh.material as THREE.Material).dispose();
    (shaderMesh.material as THREE.Material).dispose();
  });

  it('F8: garageLook Reversed-Z shaders, ShadowPass fixFar/skipFlora, and wall shadow backing geometry', () => {
    const floorMat = garageFloorMaterial();
    const celMat = garageCelMaterial({ brush: 0.6 });
    try {
      for (const m of [floorMat, celMat]) {
        expect(m.fragmentShader).toContain('#ifdef USE_REVERSED_DEPTH_BUFFER');
        expect(garageRingExitShader(m.fragmentShader, true)).toContain('/*RT_GARAGE_RING_EXACT_EXIT*/');
        expect(garageBoundsShader(m.fragmentShader, true)).toContain('/*RT_SHADOW_BOUNDS_DECL*/');
        expect(garageShadowZeroShader(m.fragmentShader, true)).toContain('/*RT_GARAGE_ZERO_ENTER*/');
      }
    } finally {
      floorMat.dispose();
      celMat.dispose();
    }

    const pass = new ShadowPass(512, true);
    try {
      expect(pass.far.depth).toBe(320);
      expect(pass.far.camera.far).toBe(640);
      pass.fixFar(new THREE.Vector3(1.5, 1.0, 0), 22);
      expect(pass.far.radius).toBe(22);
      expect(pass.far.depth).toBe(80);
      expect(pass.far.camera.far).toBe(160);
      pass.fixFar(null);
      expect(pass.far.radius).toBe(92);
      expect(pass.far.depth).toBe(320);
      expect(pass.far.camera.far).toBe(640);

      const prevFlora = floraUniforms.tPlants.value;
      floraUniforms.tPlants.value = new THREE.DataTexture(new Uint8Array(4), 1, 1);
      const renderedLayers: number[] = [];
      const mockRenderer = {
        setRenderTarget: vi.fn(),
        clear: vi.fn(),
        autoClear: true,
        render: vi.fn((_scene: THREE.Scene, cam: THREE.Camera) => {
          for (let l = 0; l < 4; l++) if (cam.layers.isEnabled(l)) renderedLayers.push(l);
        }),
      } as unknown as THREE.WebGLRenderer;
      const scene = new THREE.Scene();
      pass.skipFlora = true;
      pass.render(mockRenderer, scene, new THREE.Vector3(), new THREE.Vector3());
      expect(renderedLayers).toEqual([2, 1]);

      renderedLayers.length = 0;
      pass.skipFlora = false;
      pass.render(mockRenderer, scene, new THREE.Vector3(), new THREE.Vector3());
      expect(renderedLayers).toEqual([2, 1, 3]);
      floraUniforms.tPlants.value.dispose();
      floraUniforms.tPlants.value = prevFlora;
    } finally {
      pass.dispose();
    }

    const backing = buildWallShadowBacking();
    expect(backing).not.toBeNull();
    try {
      backing!.computeBoundingBox();
      const bb = backing!.boundingBox!;
      expect(bb.min.x).toBeCloseTo(-7.18, 4);
      expect(bb.max.x).toBeCloseTo(7.18, 4);
      expect(bb.min.z).toBeCloseTo(-5.18, 4);
      expect(bb.max.z).toBeCloseTo(5.18, 4);
      expect(bb.min.y).toBeCloseTo(-0.1, 4);

      const mesh = new THREE.Mesh(backing!, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
      const rc = new THREE.Raycaster();
      // Wall-floor seam along back wall & right wall must be blocked
      rc.set(new THREE.Vector3(0, 0.05, 0), new THREE.Vector3(-1, 0, 0));
      expect(rc.intersectObject(mesh).length).toBeGreaterThan(0);
      rc.set(new THREE.Vector3(0, 0.05, 0), new THREE.Vector3(0, 0, 1));
      expect(rc.intersectObject(mesh).length).toBeGreaterThan(0);
      // Below window sill (y=1.0 at x=-1.2) must be blocked (sill slit sealed)
      rc.set(new THREE.Vector3(-1.2, 1.0, 0), new THREE.Vector3(0, 0, 1));
      expect(rc.intersectObject(mesh).length).toBeGreaterThan(0);
      // Center of win_R-1.2, win_L-1.2, win_B+2.6, door, and front round window must pass unobstructed
      rc.set(new THREE.Vector3(-1.167, 2.0, 0), new THREE.Vector3(0, 0, 1));
      expect(rc.intersectObject(mesh).length).toBe(0);
      rc.set(new THREE.Vector3(-1.167, 1.8, 0), new THREE.Vector3(0, 0, -1));
      expect(rc.intersectObject(mesh).length).toBe(0);
      rc.set(new THREE.Vector3(0, 1.9, 2.6), new THREE.Vector3(-1, 0, 0));
      expect(rc.intersectObject(mesh).length).toBe(0);
      rc.set(new THREE.Vector3(0, 1.5, 0), new THREE.Vector3(1, 0, 0));
      expect(rc.intersectObject(mesh).length).toBe(0);
      rc.set(new THREE.Vector3(0, 4.92, 0), new THREE.Vector3(1, 0, 0));
      expect(rc.intersectObject(mesh).length).toBe(0);
      (mesh.material as THREE.Material).dispose();
    } finally {
      backing!.dispose();
    }
  });

  it('F9: skyDomeMaterial uses LessEqualDepth and ghostDepth uses transparent=true', () => {
    const skyMat = skyDomeMaterial();
    const partGeo = new THREE.BoxGeometry(1, 1, 1);
    const partMesh = new THREE.Mesh(partGeo, new THREE.MeshBasicMaterial());
    const root = new THREE.Group();
    root.add(partMesh);
    try {
      expect(skyMat.depthTest).toBe(true);
      expect(skyMat.depthWrite).toBe(false);
      expect(skyMat.depthFunc).toBe(THREE.LessEqualDepth);
      applyGhost(root, 'empty');
      const depthChild = partMesh.children.find((c) => c.userData.ghostDepth) as THREE.Mesh | undefined;
      expect(depthChild).toBeDefined();
      expect(depthChild!.renderOrder).toBe(20);
      const dMat = depthChild!.material as THREE.ShaderMaterial;
      expect(dMat.transparent).toBe(true);
      expect(dMat.colorWrite).toBe(false);
      expect(dMat.depthWrite).toBe(true);
    } finally {
      skyMat.dispose();
      partGeo.dispose();
    }
  });

  it('F10: Clouds throttles strips by >= 60 ms, honors recentre, and clamps storm uSteps while keeping clouds.steps', () => {
    let now = 1000;
    const nowSpy = vi.spyOn(performance, 'now').mockImplementation(() => now);
    let renders = 0;
    const drawnSteps: number[] = [];
    let cloudsRef: Clouds | null = null;
    const renderer = {
      getRenderTarget: () => null,
      setRenderTarget: vi.fn(),
      render: () => {
        renders++;
        const uSteps = (cloudsRef as unknown as { uniforms: { uSteps: { value: number } } }).uniforms.uSteps.value;
        drawnSteps.push(uSteps);
      },
    } as unknown as THREE.WebGLRenderer;

    const clouds = new Clouds(renderer, 42, { size: 32, steps: 140 });
    cloudsRef = clouds;
    try {
      clouds.drawAll(0, 0, 0.3);
      expect(renders).toBe(5); // 5 faces
      renders = 0;
      drawnSteps.length = 0;

      // Immediate updates within < 6000 ms and within recentre (600 m) do not trigger a new cycle
      now += 16;
      clouds.update(10, 0, 0.3, 600);
      now += 65;
      clouds.update(20, 0, 0.3, 600);
      expect(renders).toBe(0);

      // Moving >= recentre (600 m) starts a new cycle, throttled at 1 strip per >= 60 ms
      now += 65;
      clouds.update(650, 0, 0.3, 600);
      expect(renders).toBe(1);
      now += 20;
      clouds.update(650, 0, 0.3, 600);
      expect(renders).toBe(1);
      now += 65;
      clouds.setStormDeck(0.92);
      clouds.update(650, 0, 0.3, 600);
      expect(renders).toBe(2);
      expect(clouds.steps).toBe(140);
      expect(drawnSteps).toEqual([140, 64]);

      clouds.setStormDeck(0.4);
      now += 65;
      clouds.update(650, 0, 0.3, 600);
      expect(drawnSteps.at(-1)).toBe(140);
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('F10: Environment front storm clamps clouds.effectiveSteps and uSteps <= 64 while sky uDeck.x stays 0', () => {
    const renderer = {
      getRenderTarget: () => null,
      setRenderTarget: vi.fn(),
      render: vi.fn(),
    } as unknown as THREE.WebGLRenderer;
    const core = {
      renderer,
      scene: new THREE.Scene(),
      camera: new THREE.PerspectiveCamera(),
      quality: { msaa: 4, density: 1 },
      origin: new THREE.Vector3(),
      shaftColor: new THREE.Color(),
    } as unknown as ConstructorParameters<typeof Environment>[0];

    const prevDeck = skyUniforms.uDeck.value.clone();
    const env = new Environment(core, 42, { hour: 14, weather: 'storm' });
    try {
      env.deferInitialClouds(true);
      env.tune = (w) => {
        w.front = 1;
        w.overcast = 0.85;
        w.overcastCalm = 0;
        w.kind = 'storm';
      };
      env.update(0, 1000, 0, 0, 0, null, 0, 0, 0);
      expect(env.state.front).toBe(1);
      expect(env.state.overcastCalm).toBe(0);
      expect(skyUniforms.uDeck.value.x).toBe(0);
      expect(env.clouds!.steps).toBe(140);
      expect(env.clouds!.effectiveSteps()).toBe(64);
      const uSteps = (env.clouds as unknown as { uniforms: { uSteps: { value: number } } }).uniforms.uSteps.value;
      expect(uSteps).toBe(64);

      env.tune = (w) => {
        w.front = 0;
        w.overcast = 0;
        w.overcastCalm = 0;
        w.kind = 'clear';
      };
      env.update(0, 1001, 0, 0, 0, null, 0, 0, 0);
      expect(env.clouds!.effectiveSteps()).toBe(140);
      expect((env.clouds as unknown as { uniforms: { uSteps: { value: number } } }).uniforms.uSteps.value).toBe(140);
    } finally {
      skyUniforms.uDeck.value.copy(prevDeck);
    }
  });

  it('F10: Clouds interleaves all 5 faces per horizontal strip band across all 80 units', () => {
    let now = 2000;
    const nowSpy = vi.spyOn(performance, 'now').mockImplementation(() => now);
    const draws: Array<{ face: number; strip: number }> = [];
    let cloudsRef: Clouds | null = null;
    const renderer = {
      getRenderTarget: () => null,
      setRenderTarget: vi.fn(),
      render: () => {
        const c = cloudsRef as unknown as { uniforms: { uFace: { value: number } }; target: { scissor: THREE.Vector4 } };
        draws.push({ face: c.uniforms.uFace.value, strip: Math.round(c.target.scissor.y / (32 / 16)) });
      },
    } as unknown as THREE.WebGLRenderer;

    const clouds = new Clouds(renderer, 7, { size: 32, steps: 140 });
    cloudsRef = clouds;
    try {
      clouds.drawAll(0, 0, 0.3);
      draws.length = 0;

      for (let i = 0; i < 80; i++) {
        now += 65;
        clouds.update(650, 0, 0.3, 600);
      }
      expect(draws).toHaveLength(80);
      // First 5 units update all 5 faces at strip 0, next 5 update all 5 faces at strip 1
      expect(draws.slice(0, 5)).toEqual([
        { face: 0, strip: 0 },
        { face: 1, strip: 0 },
        { face: 2, strip: 0 },
        { face: 4, strip: 0 },
        { face: 5, strip: 0 },
      ]);
      expect(draws.slice(5, 10)).toEqual([
        { face: 0, strip: 1 },
        { face: 1, strip: 1 },
        { face: 2, strip: 1 },
        { face: 4, strip: 1 },
        { face: 5, strip: 1 },
      ]);
      // Every (face, strip) pair in 5x16 is visited exactly once
      const seen = new Set(draws.map((d) => `${d.face}:${d.strip}`));
      expect(seen.size).toBe(80);
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('F10: Clouds.update flushes drawAll on |cover - this.cover| > 0.10 even mid-cycle, while throttling <= 0.10 deltas', () => {
    let now = 3000;
    const nowSpy = vi.spyOn(performance, 'now').mockImplementation(() => now);
    const draws: Array<{ face: number; scissorTest: boolean }> = [];
    let cloudsRef: Clouds | null = null;
    const renderer = {
      getRenderTarget: () => null,
      setRenderTarget: vi.fn(),
      render: () => {
        const c = cloudsRef as unknown as { uniforms: { uFace: { value: number } }; target: { scissorTest: boolean } };
        draws.push({ face: c.uniforms.uFace.value, scissorTest: c.target.scissorTest });
      },
    } as unknown as THREE.WebGLRenderer;

    const clouds = new Clouds(renderer, 99, { size: 32, steps: 140 });
    cloudsRef = clouds;
    try {
      clouds.drawAll(0, 0, 0.8);
      expect(draws).toHaveLength(5);
      draws.length = 0;

      // Small cover delta (0.05 <= 0.10): triggers throttled single-strip cycle (>= 60 ms), not full drawAll
      now += 65;
      clouds.update(0, 0, 0.75, 600);
      expect(draws).toEqual([{ face: 0, scissorTest: true }]);
      draws.length = 0;

      // Within < 60 ms, steady recentre / small delta remains throttled
      now += 20;
      clouds.update(0, 0, 0.75, 600);
      expect(draws).toHaveLength(0);

      // Large cover jump (> 0.10) even mid-cycle and within < 60 ms flushes full 5-face drawAll immediately
      now += 5;
      clouds.update(0, 0, 0.25, 600);
      expect(draws).toHaveLength(5);
      expect(draws.every((d) => d.scissorTest === false)).toBe(true);
      expect(draws.map((d) => d.face)).toEqual([0, 1, 2, 4, 5]);
      draws.length = 0;

      // Subsequent steady update does not continue the old cycle
      now += 65;
      clouds.update(0, 0, 0.25, 600);
      expect(draws).toHaveLength(0);

      // Steady recentre (>= 600 m) still uses >= 60 ms single-strip throttling
      now += 65;
      clouds.update(650, 0, 0.25, 600);
      expect(draws).toEqual([{ face: 0, scissorTest: true }]);
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('F8: garageRingExit + garageShadowZero + garageBounds compose cleanly in both orders and restore', () => {
    const mats = [garageFloorMaterial(), garageCelMaterial({ brush: 0.6 })];
    try {
      for (const m of mats) {
        const base = m.fragmentShader;
        const orderA = garageRingExitShader(garageShadowZeroShader(garageBoundsShader(base, true), true), true);
        const orderB = garageRingExitShader(garageBoundsShader(garageShadowZeroShader(base, true), true), true);
        for (const out of [orderA, orderB]) {
          expect(out).toContain('/*RT_GARAGE_RING_EXACT_EXIT*/');
          expect(out).toContain('/*RT_GARAGE_ZERO_ENTER*/');
          expect(out).toContain('/*RT_SHADOW_BOUNDS_DECL*/');
          expect(out).toContain('/*RT_SHADOW_BOUNDS_BRANCH*/');
        }
        expect(originalGarageBoundsShader(originalLightZeroShader(originalGarageRingExitShader(orderA)))).toBe(base);
        expect(originalLightZeroShader(originalGarageBoundsShader(originalGarageRingExitShader(orderB)))).toBe(base);
      }
    } finally {
      mats.forEach((m) => m.dispose());
    }
  });

  it('F7/MirrorPass: hides wonder:pan/wonder:lake inside biome:wonders and siteArt at high altitude', () => {
    const pass = new MirrorPass(false);
    pass.plane = 0;
    const scene = new THREE.Scene();
    const wonders = new THREE.Group();
    wonders.name = 'biome:wonders';
    const pan = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
    pan.name = 'wonder:pan';
    const lake = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
    lake.name = 'wonder:lake';
    wonders.add(pan, lake);

    const siteArt = new THREE.Group();
    siteArt.name = 'siteArt';
    const hiddenSiteArt = new THREE.Group();
    hiddenSiteArt.name = 'siteArt';
    hiddenSiteArt.visible = false;
    const world = new THREE.Group();
    world.name = 'world';
    scene.add(wonders, siteArt, hiddenSiteArt, world);

    const cam = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
    let snap = { pan: true, lake: true, wonders: true, siteArt: true, hidden: false, world: true };
    const renderer = {
      getDrawingBufferSize: (v: THREE.Vector2) => v.set(16, 16),
      setRenderTarget: vi.fn(),
      setClearColor: vi.fn(),
      clear: vi.fn(),
      render: vi.fn(() => {
        snap = {
          pan: pan.visible,
          lake: lake.visible,
          wonders: wonders.visible,
          siteArt: siteArt.visible,
          hidden: hiddenSiteArt.visible,
          world: world.visible,
        };
      }),
    } as unknown as THREE.WebGLRenderer;

    try {
      cam.position.set(0, 5, 0);
      cam.updateMatrixWorld(true);
      pass.render(renderer, scene, cam, 0);
      expect(snap).toEqual({ pan: false, lake: false, wonders: true, siteArt: true, hidden: false, world: true });
      expect(pan.visible).toBe(true);
      expect(lake.visible).toBe(true);

      cam.position.set(0, 50, 0);
      cam.updateMatrixWorld(true);
      pass.render(renderer, scene, cam, 0);
      expect(snap).toEqual({ pan: false, lake: false, wonders: true, siteArt: false, hidden: false, world: true });
      expect(pan.visible).toBe(true);
      expect(lake.visible).toBe(true);
      expect(siteArt.visible).toBe(true);
      expect(hiddenSiteArt.visible).toBe(false);
    } finally {
      pan.geometry.dispose();
      (pan.material as THREE.Material).dispose();
      lake.geometry.dispose();
      (lake.material as THREE.Material).dispose();
    }
  });
});
