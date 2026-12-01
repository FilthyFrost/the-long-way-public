import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  OcclusionQueryPass,
  expandConservativeBounds,
  shouldBypassOcclusion,
} from '../../src/game/render/occlusionQuery';
import { GRAPHICS_PRESETS, cleanSettings } from '../../src/game/modcar/settings';
import { boxVisibleThroughPortal, cullGroupByPortal } from '../../src/game/modcar/garagePortal';
import { TerrainBatch } from '../../src/game/scene/terrainBatch';
import { GLSL_COMMON } from '../../src/game/render/shaderlib';

const ROOT = resolve(__dirname, '../..');

function makeMockWebGL2(queryResultFn: () => boolean) {
  let nextQuery = 1;
  const activeQueries = new Set<number>();
  const gl = {
    VERTEX_SHADER: 0x8b31,
    FRAGMENT_SHADER: 0x8b30,
    COMPILE_STATUS: 0x8b81,
    LINK_STATUS: 0x8b82,
    ARRAY_BUFFER: 0x8892,
    ELEMENT_ARRAY_BUFFER: 0x8893,
    STATIC_DRAW: 0x88e4,
    FLOAT: 0x1406,
    UNSIGNED_SHORT: 0x1403,
    TRIANGLES: 0x0004,
    DEPTH_TEST: 0x0b71,
    CULL_FACE: 0x0b44,
    GEQUAL: 0x0206,
    LEQUAL: 0x0203,
    ANY_SAMPLES_PASSED_CONSERVATIVE: 0x8d6a,
    QUERY_RESULT_AVAILABLE: 0x8867,
    QUERY_RESULT: 0x8866,
    VERTEX_ARRAY_BINDING: 0x85b5,
    canvas: {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    },
    isContextLost: () => false,
    getParameter: () => null,
    createShader: () => ({}),
    shaderSource: vi.fn(),
    compileShader: vi.fn(),
    getShaderParameter: () => true,
    deleteShader: vi.fn(),
    createProgram: () => ({}),
    attachShader: vi.fn(),
    linkProgram: vi.fn(),
    getProgramParameter: () => true,
    deleteProgram: vi.fn(),
    createVertexArray: () => ({}),
    bindVertexArray: vi.fn(),
    deleteVertexArray: vi.fn(),
    createBuffer: () => ({}),
    bindBuffer: vi.fn(),
    bufferData: vi.fn(),
    deleteBuffer: vi.fn(),
    enableVertexAttribArray: vi.fn(),
    vertexAttribPointer: vi.fn(),
    getUniformLocation: (_p: unknown, name: string) => ({ name }),
    useProgram: vi.fn(),
    colorMask: vi.fn(),
    depthMask: vi.fn(),
    enable: vi.fn(),
    disable: vi.fn(),
    depthFunc: vi.fn(),
    uniformMatrix4fv: vi.fn(),
    uniform3f: vi.fn(),
    createQuery: () => {
      const q = nextQuery++;
      activeQueries.add(q);
      return q as unknown as WebGLQuery;
    },
    deleteQuery: (q: WebGLQuery) => {
      activeQueries.delete(q as unknown as number);
    },
    beginQuery: vi.fn(),
    endQuery: vi.fn(),
    drawElements: vi.fn(),
    getQueryParameter: (_q: WebGLQuery, pname: number) => {
      if (pname === 0x8867) return true;
      return queryResultFn() ? 1 : 0;
    },
  };
  return { gl: gl as unknown as WebGL2RenderingContext, activeQueries };
}

describe('M6 / Wave 6 — Hardware Occlusion Queries & Ultra Option A 200+ FPS Closure', () => {
  it('F21: conservative bounds expansion and minimum distance / fast-turn bypass prevent popping', () => {
    const outMin = new THREE.Vector3();
    const outMax = new THREE.Vector3();
    expandConservativeBounds(
      new THREE.Vector3(100, 10, -200),
      new THREE.Vector3(-5, 0, -5),
      new THREE.Vector3(5, 12, 5),
      2.0,
      outMin,
      outMax,
    );
    // pad = 4 + 2*4 = 12
    expect(outMin.x).toBe(100 - 5 - 12);
    expect(outMax.y).toBe(10 + 12 + 12);

    // Near objects (< 90 m) or fast camera turns bypass occlusion
    expect(shouldBypassOcclusion(new THREE.Vector3(100, 10, -140), outMin, outMax, 90, false)).toBe(true);
    expect(shouldBypassOcclusion(new THREE.Vector3(0, 10, 0), outMin, outMax, 90, true)).toBe(true);
    expect(shouldBypassOcclusion(new THREE.Vector3(0, 10, 0), outMin, outMax, 90, false)).toBe(false);
  });

  it('F21: 3-frame hide hysteresis, 0-frame immediate un-cull, and clean visibility restore in finally', () => {
    let queryPasses = false;
    const { gl, activeQueries } = makeMockWebGL2(() => queryPasses);
    const pass = new OcclusionQueryPass(gl, true, true);
    expect(pass.supported).toBe(true);
    expect(pass.enabled).toBe(true);

    const mockRenderer = {
      state: {
        useProgram: vi.fn(),
        setCullFace: vi.fn(),
        buffers: {
          color: { setMask: vi.fn() },
          depth: { setMask: vi.fn(), setTest: vi.fn(), setFunc: vi.fn() },
        },
        reset: vi.fn(),
      },
    } as unknown as THREE.WebGLRenderer;
    const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 2000);
    cam.position.set(0, 5, 0);
    cam.lookAt(0, 5, -200);
    cam.updateMatrixWorld(true);
    cam.matrixWorldInverse.copy(cam.matrixWorld).invert();

    const obj = new THREE.Object3D();
    obj.position.set(0, 5, -250);
    obj.visible = true;
    const unreg = pass.register('site:far1', obj, new THREE.Vector3(-8, -4, -8), new THREE.Vector3(8, 12, 8), 90);

    // Frame 0: initial frame sets prevCamPos (fastMoveOrTurn=true), no occlusion yet
    pass.applyVisibility(cam);
    expect(obj.visible).toBe(true);
    pass.issueQueries(mockRenderer, cam);
    pass.restoreVisibility();

    // Frames 1..3: three consecutive missed queries accumulate missStreak=3
    for (let f = 1; f <= 3; f++) {
      pass.applyVisibility(cam);
      expect(obj.visible).toBe(true); // Not hidden before 3 resolved misses
      pass.issueQueries(mockRenderer, cam);
      pass.restoreVisibility();
    }

    // Frame 4: 3rd query resolves as miss -> occluded ONLY during main pass, restored after!
    pass.applyVisibility(cam);
    expect(obj.visible).toBe(false);
    expect(pass.stats.occludedCount).toBe(1);
    // Still re-queries while hidden so it wakes up immediately when disoccluded
    queryPasses = true;
    pass.issueQueries(mockRenderer, cam);
    pass.restoreVisibility();
    expect(obj.visible).toBe(true);

    // Frame 5: single passing sample un-culls immediately (0-frame un-cull latency)
    pass.applyVisibility(cam);
    expect(obj.visible).toBe(true);
    expect(pass.stats.occludedCount).toBe(0);
    pass.restoreVisibility();

    // Must NEVER call renderer.state.reset() (which breaks reversedDepthBuffer & unbinds rtScene)
    expect((mockRenderer.state as unknown as { reset: ReturnType<typeof vi.fn> }).reset).not.toHaveBeenCalled();

    unreg();
    expect(activeQueries.size).toBe(0);
    pass.dispose();
  });

  it('F22: Ultra preset uses approved Option A (renderScale 1.0 native 1440p) while keeping full Ultra features and 0.5-1.5 slider', () => {
    expect(GRAPHICS_PRESETS.ultra.renderScale).toBe(1.0);
    expect(GRAPHICS_PRESETS.ultra.viewDistance).toBe(1.25);
    expect(GRAPHICS_PRESETS.ultra.shadowQuality).toBe('high');
    expect(GRAPHICS_PRESETS.ultra.smaa).toBe(true);
    expect(GRAPHICS_PRESETS.ultra.paintStyle).toBe(2);
    expect(GRAPHICS_PRESETS.ultra.bloom).toBe(true);
    expect(GRAPHICS_PRESETS.ultra.grassDensity).toBe(3);
    expect(GRAPHICS_PRESETS.ultra.cloudQuality).toBe('high');
    expect(GRAPHICS_PRESETS.ultra.waterMirror).toBe(true);

    // Independent manual supersampling slider remains functional up to 1.5
    const manual = cleanSettings({ quality: 'ultra', renderScale: 1.5 });
    expect(manual.renderScale).toBe(1.5);
  });

  it('F22: Frame post-process keeps bit-exact inkAt early-out and split r==1 Kuwahara loop', () => {
    const frameSrc = readFileSync(resolve(ROOT, 'src/game/render/frame.ts'), 'utf8');
    expect(frameSrc).toContain('if (min(a, min(min(r, l), min(u, d))) >= 0.23) return vec2(0.0);');
    expect(frameSrc).toContain('if (r == 1) {');
    expect(frameSrc).toContain('occ?.applyVisibility(camera);');
    expect(frameSrc).toContain('occ?.issueQueries(r, camera);');
    expect(frameSrc).toContain('occ?.restoreVisibility();');
  });

  it('F22: boxVisibleThroughPortal clips near-straddling AABBs accurately and TerrainBatch filters leaf slots cleanly', () => {
    const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 1000);
    cam.position.set(0, 1.5, 0);
    cam.lookAt(10, 1.5, 0);
    cam.updateMatrixWorld(true);
    cam.matrixWorldInverse.copy(cam.matrixWorld).invert();

    // Small doorway portal centered on +X (NDC x in [-0.2, 0.2], y in [-0.2, 0.3])
    const doorPortal = [{ minX: -0.2, maxX: 0.2, minY: -0.2, maxY: 0.3 }];
    // Box far to the left (-Z) even if straddling x = 0 should be culled!
    const leftWallBox = new THREE.Box3(new THREE.Vector3(-5, 0, -25), new THREE.Vector3(5, 3, -15));
    expect(boxVisibleThroughPortal(leftWallBox, cam, doorPortal, 0.04)).toBe(false);
    // Box straight ahead through the doorway is visible
    const throughDoorBox = new THREE.Box3(new THREE.Vector3(15, 0, -2), new THREE.Vector3(25, 3, 2));
    expect(boxVisibleThroughPortal(throughDoorBox, cam, doorPortal, 0.04)).toBe(true);

    // TerrainBatch tight AABB portal filter hides out-of-portal leaves and restores baseVisible cleanly
    const parent = new THREE.Group();
    const batch = new TerrainBatch({ origin: { x: 0, y: 0, z: 0 } }, parent, 'world:terrain', 24, 36, 4, 4);
    const mat = new THREE.MeshBasicMaterial();
    const g1 = new THREE.BoxGeometry(10, 2, 10);
    const g2 = new THREE.BoxGeometry(10, 2, 10);
    const s1 = batch.add(g1, mat, 20, 1, 0, true, true);
    const s2 = batch.add(g2, mat, 0, 1, -20, true, true);
    batch.setPortalBoxFilter((box) => boxVisibleThroughPortal(box, cam, doorPortal, 0.04));
    expect(s1.page.mesh.getVisibleAt(s1.page.inst[s1.i])).toBe(true);
    expect(s2.page.mesh.getVisibleAt(s2.page.inst[s2.i])).toBe(false);
    batch.setPortalBoxFilter(null);
    expect(s2.page.mesh.getVisibleAt(s2.page.inst[s2.i])).toBe(true);
    g1.dispose();
    g2.dispose();
    mat.dispose();

    // Headlight shader keeps bit-exact rear-hemisphere & distance early-out
    expect(GLSL_COMMON).toContain('if (fwdRaw <= 0.0 || d2 > uHeadReach * 80.0) return vec3(0.0);');

    // Regression: cullGroupByPortal must never call computeBoundingBox() on InstancedBufferGeometry
    const instGeo = new THREE.InstancedBufferGeometry();
    instGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.5, 0), 50);
    const computeSpy = vi.spyOn(instGeo, 'computeBoundingBox');
    const instMesh = new THREE.Mesh(instGeo, new THREE.MeshBasicMaterial());
    const root = new THREE.Group();
    root.add(instMesh);
    cullGroupByPortal(root, doorPortal, cam);
    expect(computeSpy).not.toHaveBeenCalled();
    expect(instMesh.layers.isEnabled(0)).toBe(true);
    instGeo.dispose();
    (instMesh.material as THREE.Material).dispose();
  });
});
