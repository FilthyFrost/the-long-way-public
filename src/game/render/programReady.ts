// Loading-only preparation using the pinned Three r187 program API. No game stepping or rendering inside prepareStartupPrograms.
import * as THREE from 'three';

type Program = {
  program: unknown;
  isReady(): boolean;
  getUniforms(): unknown;
  getAttributes(): unknown;
  diagnostics?: { runnable?: boolean };
};

export interface ProgramReceipt {
  status: 'ready' | 'failed' | 'timeout' | 'cancelled';
  count: number;
  enumerated: number;
  waitMs: number;
  enumerateMs: number;
  elapsedMs: number;
  reason?: string;
}

const waitNextTick = (): Promise<void> =>
  new Promise<void>((resolve) => {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => resolve());
    else setTimeout(resolve, 10);
  });

/** Call after original synthetic + actual-scene compile submissions and their promises settle.
 * No new GL programs, render calls, debug changes, quality changes, or source scene mutations.
 * Timeout bounds polling; a single native introspection call cannot be preempted.
 */
export async function prepareProgramIntrospection(
  renderer: THREE.WebGLRenderer,
  timeoutMs = 30000,
  cancelled = () => false,
  onProgress?: (ready: number, total: number) => void,
): Promise<ProgramReceipt> {
  const start = performance.now();
  const result: ProgramReceipt = { status: 'failed', count: 0, enumerated: 0, waitMs: 0, enumerateMs: 0, elapsedMs: 0 };
  const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
  let lastYield = start;
  try {
    if (THREE.REVISION !== '187') throw Error('Unsupported Three program API revision');
    const raw = renderer.info.programs;
    if (!Array.isArray(raw)) throw Error('Missing renderer program inventory');
    const programs = raw.slice() as unknown as Program[];
    result.count = programs.length;
    for (const p of programs) {
      if (!p?.program || typeof p.isReady !== 'function' || typeof p.getUniforms !== 'function' || typeof p.getAttributes !== 'function') {
        throw Error('Unsupported program API shape');
      }
    }
    const handles = programs.map((p) => p.program);
    const stable = () => {
      const current = renderer.info.programs as unknown as Program[] | undefined;
      return !!current && current.length === programs.length && programs.every((p, i) => current.includes(p) && p.program === handles[i]);
    };
    const stop = () => {
      if (cancelled()) {
        result.status = 'cancelled';
        return true;
      }
      if (performance.now() - start >= timeoutMs) {
        result.status = 'timeout';
        return true;
      }
      if (!stable()) throw Error('Program inventory changed during loading');
      return false;
    };
    const pending = new Set(programs);
    while (pending.size) {
      if (stop()) return result;
      for (const p of pending) if (p.isReady()) pending.delete(p);
      onProgress?.(programs.length - pending.size, programs.length);
      if (pending.size) await waitNextTick();
    }
    result.waitMs = performance.now() - start;
    for (const p of programs) {
      if (stop()) return result;
      const at = performance.now();
      try {
        p.getUniforms();
        p.getAttributes();
      } finally {
        result.enumerateMs += performance.now() - at;
      }
      result.enumerated++;
      if (p.diagnostics?.runnable === false) throw Error('Shader diagnostics report a non-runnable program');
      // Give the existing loading card a chance to paint; game loop has not started.
      if (performance.now() - lastYield >= 8) {
        await pause();
        lastYield = performance.now();
      }
    }
    if (stop()) return result;
    result.status = 'ready';
  } catch (error) {
    result.status = 'failed';
    result.reason = String(error);
  } finally {
    result.elapsedMs = performance.now() - start;
  }
  return result;
}

export interface StartupProgramReceipt {
  status: ProgramReceipt['status'];
  submitMs: number;
  elapsedMs: number;
  programsBefore: number;
  programsAfter: number;
  introspection: ProgramReceipt | null;
  reason?: string;
}

/** Compile actual initial scene for the actual HDR target, alongside existing synthetic coverage.
 * The target is restored synchronously before any await. This never advances simulation or draws a frame.
 */
export async function prepareStartupPrograms(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  target: THREE.WebGLRenderTarget,
  synthetic: Promise<unknown>,
  timeoutMs = 30000,
  onProgress?: (ready: number, total: number) => void,
): Promise<StartupProgramReceipt> {
  const start = performance.now();
  const receipt: StartupProgramReceipt = {
    status: 'failed',
    submitMs: 0,
    elapsedMs: 0,
    programsBefore: renderer.info.programs?.length ?? 0,
    programsAfter: 0,
    introspection: null,
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Observe synthetic rejection even if submission of the actual scene throws before the joint wait.
  const observed = synthetic.then(
    () => ({ ok: true as const }),
    (error) => ({ ok: false as const, error }),
  );
  try {
    const previous = renderer.getRenderTarget();
    const face = renderer.getActiveCubeFace();
    const mip = renderer.getActiveMipmapLevel();
    const viewport = renderer.getViewport(new THREE.Vector4());
    const scissor = renderer.getScissor(new THREE.Vector4());
    const scissorTest = renderer.getScissorTest();
    let actual: Promise<unknown>;
    try {
      renderer.setRenderTarget(target);
      actual = renderer.compileAsync(scene, camera);
    } finally {
      renderer.setRenderTarget(previous, face, mip);
      renderer.setViewport(viewport);
      renderer.setScissor(scissor);
      renderer.setScissorTest(scissorTest);
      receipt.submitMs = performance.now() - start;
    }
    const remaining = Math.max(0, timeoutMs - (performance.now() - start));
    const finished = await Promise.race([
      Promise.all([observed, actual]).then(([result]) => {
        if (!result.ok) throw result.error;
        return true;
      }),
      new Promise<false>((resolve) => {
        timer = setTimeout(() => resolve(false), remaining);
      }),
    ]);
    if (!finished) {
      receipt.status = 'timeout';
      receipt.reason = 'Compilation readiness deadline exceeded';
      return receipt;
    }
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
    const introspection = await prepareProgramIntrospection(
      renderer,
      Math.max(0, timeoutMs - (performance.now() - start)),
      () => false,
      onProgress,
    );
    receipt.introspection = introspection;
    receipt.status = introspection.status;
    receipt.reason = introspection.reason;
  } catch (error) {
    receipt.status = 'failed';
    receipt.reason = String(error);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    receipt.elapsedMs = performance.now() - start;
    receipt.programsAfter = renderer.info.programs?.length ?? 0;
  }
  return receipt;
}

export type WarmDrawTargetKind = 'world' | 'hdrNonMsaa' | 'byte' | 'shadow' | 'cube';

export interface WarmDrawDescriptor {
  owner: string;
  targetKind: WarmDrawTargetKind;
  object: THREE.Object3D;
  camera: THREE.Camera;
  scene?: THREE.Scene;
  face?: number;
}

export interface WarmDrawReceipt {
  drawn: number;
  failed: number;
  elapsedMs: number;
  errors: string[];
}

/**
 * Execute 4x4 FBO single-triangle dummy warm-draws across matching MSAA/HDR/Byte/Shadow/Cube targets
 * so ANGLE D3D11/Vulkan finalizes backend PSOs during loading instead of on the first live frame.
 * Never monkey-patches `renderer.renderBufferDirect`.
 */
export async function warmDrawStartupPrograms(
  renderer: THREE.WebGLRenderer,
  worldTarget: THREE.WebGLRenderTarget,
  descriptors: readonly WarmDrawDescriptor[],
  options: { initTargets?: readonly THREE.WebGLRenderTarget[]; onProgress?: (done: number, total: number) => void } = {},
): Promise<WarmDrawReceipt> {
  const started = performance.now();
  const receipt: WarmDrawReceipt = { drawn: 0, failed: 0, elapsedMs: 0, errors: [] };
  if (typeof renderer.render !== 'function' || descriptors.length === 0) {
    receipt.elapsedMs = performance.now() - started;
    return receipt;
  }

  const prevTarget = renderer.getRenderTarget();
  const prevFace = renderer.getActiveCubeFace();
  const prevMip = renderer.getActiveMipmapLevel();
  const prevViewport = renderer.getViewport(new THREE.Vector4());
  const prevScissor = renderer.getScissor(new THREE.Vector4());
  const prevScissorTest = renderer.getScissorTest();
  const prevAutoClear = renderer.autoClear;
  const prevClearColor = new THREE.Color();
  const prevClearAlpha = typeof renderer.getClearAlpha === 'function' ? renderer.getClearAlpha() : 0;
  if (typeof renderer.getClearColor === 'function') renderer.getClearColor(prevClearColor);

  const reversed = !!renderer.capabilities?.reversedDepthBuffer;
  const depthType = reversed ? THREE.FloatType : THREE.UnsignedIntType;

  const worldDepth = new THREE.DepthTexture(4, 4, depthType);
  worldDepth.minFilter = worldDepth.magFilter = THREE.NearestFilter;
  const rtWorld4 = new THREE.WebGLRenderTarget(4, 4, {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    samples: worldTarget.samples ?? 0,
    depthBuffer: true,
    stencilBuffer: false,
    depthTexture: worldDepth,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    generateMipmaps: false,
    colorSpace: THREE.NoColorSpace,
  });

  const hdrDepth = new THREE.DepthTexture(4, 4, depthType);
  hdrDepth.minFilter = hdrDepth.magFilter = THREE.NearestFilter;
  const rtHdr4 = new THREE.WebGLRenderTarget(4, 4, {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    samples: 0,
    depthBuffer: true,
    stencilBuffer: false,
    depthTexture: hdrDepth,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    generateMipmaps: false,
    colorSpace: THREE.NoColorSpace,
  });

  const rtByte4 = new THREE.WebGLRenderTarget(4, 4, {
    type: THREE.UnsignedByteType,
    format: THREE.RGBAFormat,
    samples: 0,
    depthBuffer: true,
    stencilBuffer: false,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    generateMipmaps: false,
    colorSpace: THREE.NoColorSpace,
  });

  const shadowDepth = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
  shadowDepth.minFilter = shadowDepth.magFilter = THREE.NearestFilter;
  const rtShadow4 = new THREE.WebGLRenderTarget(4, 4, {
    depthBuffer: true,
    stencilBuffer: false,
    depthTexture: shadowDepth,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    generateMipmaps: false,
  });

  const rtCube4 = new THREE.WebGLCubeRenderTarget(4, {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    depthBuffer: false,
    generateMipmaps: false,
  });

  const warmScene = new THREE.Scene();
  warmScene.matrixWorldAutoUpdate = false;

  try {
    if (typeof renderer.initRenderTarget === 'function') {
      for (const live of options.initTargets ?? []) {
        try {
          renderer.initRenderTarget(live);
        } catch {
          /* ignore uninitialized mock targets */
        }
      }
      for (const scratch of [rtWorld4, rtHdr4, rtByte4, rtShadow4, rtCube4]) {
        try {
          renderer.initRenderTarget(scratch);
        } catch {
          /* ignore */
        }
      }
    }

    const targets: Record<WarmDrawTargetKind, THREE.WebGLRenderTarget> = {
      world: rtWorld4,
      hdrNonMsaa: rtHdr4,
      byte: rtByte4,
      shadow: rtShadow4,
      cube: rtCube4,
    };

    renderer.autoClear = true;
    renderer.setClearColor(0x000000, 0);

    let sliceStart = performance.now();
    for (let i = 0; i < descriptors.length; i++) {
      const d = descriptors[i];
      const rt = targets[d.targetKind];
      try {
        renderer.setRenderTarget(rt, d.face ?? 0, 0);
        if (d.object instanceof THREE.Scene) {
          renderer.render(d.object, d.camera);
        } else {
          warmScene.fog = d.scene?.fog ?? null;
          warmScene.environment = d.scene?.environment ?? null;
          warmScene.add(d.object);
          d.object.updateMatrixWorld(true);
          renderer.render(warmScene, d.camera);
          warmScene.remove(d.object);
        }
        receipt.drawn++;
      } catch (err) {
        warmScene.remove(d.object);
        receipt.failed++;
        if (receipt.errors.length < 16) receipt.errors.push(`${d.owner}: ${String(err)}`);
      }
      if (performance.now() - sliceStart >= 12) {
        renderer.setRenderTarget(prevTarget, prevFace, prevMip);
        options.onProgress?.(i + 1, descriptors.length);
        await waitNextTick();
        sliceStart = performance.now();
      }
    }
    options.onProgress?.(descriptors.length, descriptors.length);
  } finally {
    warmScene.clear();
    renderer.autoClear = prevAutoClear;
    if (typeof renderer.setClearColor === 'function') renderer.setClearColor(prevClearColor, prevClearAlpha);
    renderer.setRenderTarget(prevTarget, prevFace, prevMip);
    renderer.setViewport(prevViewport);
    renderer.setScissor(prevScissor);
    renderer.setScissorTest(prevScissorTest);
    rtWorld4.dispose();
    worldDepth.dispose();
    rtHdr4.dispose();
    hdrDepth.dispose();
    rtByte4.dispose();
    rtShadow4.dispose();
    shadowDepth.dispose();
    rtCube4.dispose();
    receipt.elapsedMs = performance.now() - started;
  }
  return receipt;
}
