/**
 * World-space restrained mechanical Engine Black Smoke VFX.
 *
 * Designed for 240 fps with zero per-frame heap allocations:
 *  - `plumeMesh`: single instanced mesh (MAX_PUFFS = 640) rendering cel-shaded mechanical smoke:
 *      1) Worn-engine tailpipe smoke (`cond < 0.55` or heavy throttle on worn engines)
 *      2) Restrained grey-black overheat smoke (`65 <= heat < 85`: 6..14 puffs/s, 0.10..0.56 m)
 *      3) Thick pure-black overheat smoke (`85 <= heat < 95`: 14..24 puffs/s, 0.12..0.76 m)
 *      4) Short 8-puff black shutdown burst on `>= 95%` auto-shutdown lockout + subtle cab jolt
 *      5) Soft grey-black ground cooling smoke (`heat > 55%`: 4..12 puffs/s, 0.32..0.50 m; stops <= 55%)
 *  - Vehicle-velocity slipstream inheritance keeps smoke streaming cleanly backward along the hood
 *    without blinding the cockpit, with `Float64Array` world positions for floating-origin safety.
 */
import * as THREE from 'three';
import { HEAT_HOT, HEAT_SHUTDOWN, HEAT_UNLOCK, HEAT_WARN } from '../../core/modcar/systems';
import { GLSL_COMMON, globals } from '../render/shaderlib';

export const ENGINE_VFX_MAX_PUFFS = 640;

export interface EngineVfxHooks {
  joltDriver?(vehicle: object, strength: number): void;
}

export interface VehicleVfxInput {
  readonly key: object;
  /** world transform matrix of `v.view.model` (or `v.view.root` + basis) — render space plus origin */
  readonly model: THREE.Object3D;
  /** vehicle world velocity (m/s) */
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
  readonly speed: number;
  /** engine bay anchor in vehicle local space */
  readonly engPos: { readonly x: number; readonly y: number; readonly z: number };
  /** radiator anchor in vehicle local space (falls back to engPos on air-cooled frames) */
  readonly radPos: { readonly x: number; readonly y: number; readonly z: number };
  /** hood height & half-width in vehicle local space (null when frame has no hood, e.g. moto) */
  readonly hoodLocal: { readonly y: number; readonly halfZ: number } | null;
  /** fitted exhaust tip in vehicle local space (null when no exhaust fitted) */
  readonly exhaustPos: { readonly x: number; readonly y: number; readonly z: number } | null;
  readonly hasEngine: boolean;
  readonly hoodOpen: boolean;
  /** authoritative engine thermal level (0..100) */
  readonly heat: number;
  readonly overheatLock: boolean;
  readonly running: boolean;
  readonly cranking?: boolean;
  readonly throttle: number;
  /** engine condition 0..1 */
  readonly cond: number;
  readonly isRearEngine: boolean;
}

interface VehicleVfxState {
  smokeDue: number;
  tailDue: number;
  wasLocked: boolean;
}

interface LooseVfxState {
  due: number;
}

function buildPlumeMaterial(): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({
    uniforms: { ...globals },
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute vec3 aPos;
      attribute vec4 aInfo;   // x: age01, y: startSize, z: endSize, w: rot
      attribute vec3 aStyle;  // x: dark 0..1, y: alpha, z: seed
      varying vec3 vPos;
      varying vec2 vUv;
      varying float vAge;
      varying float vDark;
      varying float vAlpha;
      varying float vSeed;
      varying float vNear;
      void main() {
        float age = aInfo.x;
        vAge = age;
        vDark = aStyle.x;
        vAlpha = aStyle.y;
        vSeed = aStyle.z;
        vUv = position.xy;
        // Smooth billow growth without explosive puff bloat
        float size = mix(aInfo.y, aInfo.z, 1.0 - pow(1.0 - age, 2.2));
        vec3 c = aPos;
        // Subtle rising swirl turbulence for clean mechanical smoke columns
        float curl = age * (0.08 + 0.18 * aInfo.z);
        c.x += sin(age * 6.0 + aStyle.z * 25.0) * curl;
        c.z += cos(age * 5.2 + aStyle.z * 19.0) * curl;
        vPos = c;
        vec4 mv = viewMatrix * vec4(c, 1.0);
        vNear = -mv.z;
        float ca = cos(aInfo.w);
        float sa = sin(aInfo.w);
        vec2 q = mat2(ca, -sa, sa, ca) * position.xy;
        mv.xy += q * size;
        gl_Position = projectionMatrix * mv;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      ${GLSL_COMMON}
      varying vec3 vPos;
      varying vec2 vUv;
      varying float vAge;
      varying float vDark;
      varying float vAlpha;
      varying float vSeed;
      varying float vNear;
      void main() {
        #include <logdepthbuf_fragment>
        float d = length(vUv);
        // Painterly cel-shaded smoke silhouette
        float n1 = rtNoiseAt(vUv * 0.72 + vec2(vSeed * 19.0, vAge * 0.35), 1.0).r;
        float n2 = rtNoiseAt(vUv * 1.65 - vec2(vAge * 0.45, vSeed * 11.0), 1.0).r;
        float edge = d + (n1 - 0.5) * 0.44 + (n2 - 0.5) * 0.18;
        float mask = 1.0 - smoothstep(0.44, 0.95, edge);
        // Near-camera fade so cockpit view stays readable while driving
        float nearFade = smoothstep(0.45, 1.35, vNear);
        // Hold cohesive mechanical smoke body through mid-rise, then dissolve smoothly near the top
        float lifeEnv = smoothstep(0.0, 0.04, vAge) * smoothstep(1.0, 0.22, vAge);
        float a = min(0.92, mask * lifeEnv * vAlpha * 1.35 * nearFade);
        if (a < 0.005) discard;

        // 2-band cel shading across each billow
        vec3 billowN = normalize(vec3(vUv.x * 0.85, vUv.y * 0.85 + 0.25, 0.65));
        float litRaw = clamp(dot(billowN, normalize(vec3(0.25, 0.75, 0.6))), 0.0, 1.0);
        float cel = smoothstep(0.26, 0.64, litRaw + (n1 - 0.5) * 0.22);

        // Pure mechanical smoke ramp: slate grey -> dark charcoal -> deep black soot (no white steam, no orange glow)
        vec3 greyTop = vec3(0.38, 0.38, 0.39);
        vec3 greyBot = vec3(0.15, 0.15, 0.16);
        vec3 charTop = vec3(0.22, 0.21, 0.22);
        vec3 charBot = vec3(0.075, 0.075, 0.080);
        vec3 blackTop = vec3(0.072, 0.070, 0.073);
        vec3 blackBot = vec3(0.018, 0.017, 0.019);

        float m1 = clamp(vDark * 2.0, 0.0, 1.0);
        float m2 = clamp((vDark - 0.5) * 2.0, 0.0, 1.0);
        vec3 topCol = mix(mix(greyTop, charTop, m1), blackTop, m2);
        vec3 botCol = mix(mix(greyBot, charBot, m1), blackBot, m2);
        topCol = mix(topCol, topCol + vec3(0.028), vAge * 0.5);
        vec3 base = mix(botCol, topCol, cel);
        vec3 light = uSkyColor * 0.68 + uSunColor * (0.14 + 0.16 * cel) + uBounceColor * 0.16;
        vec3 col = min(base * light, vec3(0.85));

        col = rtFog(col, vPos, cameraPosition);
        gl_FragColor = vec4(col, a);
      }`,
  });
  m.transparent = true;
  m.depthWrite = false;
  m.blending = THREE.CustomBlending;
  m.blendSrc = THREE.SrcAlphaFactor;
  m.blendDst = THREE.OneMinusSrcAlphaFactor;
  m.blendSrcAlpha = THREE.ZeroFactor;
  m.blendDstAlpha = THREE.OneFactor;
  return m;
}

export class EngineVfx {
  readonly plumeMesh: THREE.Mesh;
  livePuffs = 0;
  totalEmitted = 0;
  shutdownBurstCount = 0;

  // Plume particle storage (zero per-frame heap allocations)
  private readonly pGeo = new THREE.InstancedBufferGeometry();
  private readonly pWorld = new Float64Array(ENGINE_VFX_MAX_PUFFS * 3);
  private readonly pVel = new Float32Array(ENGINE_VFX_MAX_PUFFS * 3);
  private readonly pAge = new Float32Array(ENGINE_VFX_MAX_PUFFS);
  private readonly pLife = new Float32Array(ENGINE_VFX_MAX_PUFFS);
  private readonly pRise = new Float32Array(ENGINE_VFX_MAX_PUFFS);
  private readonly pDrag = new Float32Array(ENGINE_VFX_MAX_PUFFS);
  private readonly pSpin = new Float32Array(ENGINE_VFX_MAX_PUFFS);
  private readonly aPos = new Float32Array(ENGINE_VFX_MAX_PUFFS * 3);
  private readonly aInfo = new Float32Array(ENGINE_VFX_MAX_PUFFS * 4);
  private readonly aStyle = new Float32Array(ENGINE_VFX_MAX_PUFFS * 3);

  private readonly vehStates = new WeakMap<object, VehicleVfxState>();
  private readonly looseStates = new WeakMap<object, LooseVfxState>();
  private readonly tmpA = new THREE.Vector3();
  private readonly tmpB = new THREE.Vector3();
  private readonly tmpFwd = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3();

  constructor(
    private readonly origin: { x: number; y: number; z: number },
    private readonly hooks: EngineVfxHooks = {},
  ) {
    const pg = this.pGeo;
    pg.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    pg.setIndex([0, 1, 2, 0, 2, 3]);
    pg.setAttribute('aPos', new THREE.InstancedBufferAttribute(this.aPos, 3).setUsage(THREE.DynamicDrawUsage));
    pg.setAttribute('aInfo', new THREE.InstancedBufferAttribute(this.aInfo, 4).setUsage(THREE.DynamicDrawUsage));
    pg.setAttribute('aStyle', new THREE.InstancedBufferAttribute(this.aStyle, 3).setUsage(THREE.DynamicDrawUsage));
    pg.instanceCount = 0;
    this.plumeMesh = new THREE.Mesh(pg, buildPlumeMaterial());
    this.plumeMesh.name = 'modcar:engineVfxPlume';
    this.plumeMesh.frustumCulled = false;
    this.plumeMesh.renderOrder = 9;
    this.plumeMesh.visible = false;
  }

  /** Spawn one stylized mechanical smoke puff in world space. */
  spawnPuff(
    wx: number,
    wy: number,
    wz: number,
    vx: number,
    vy: number,
    vz: number,
    opts: { life: number; startSize: number; endSize: number; dark: number; alpha: number; rise: number; drag?: number },
  ): void {
    const i = this.livePuffs < ENGINE_VFX_MAX_PUFFS ? this.livePuffs++ : Math.floor(Math.random() * ENGINE_VFX_MAX_PUFFS);
    this.pWorld[i * 3] = wx;
    this.pWorld[i * 3 + 1] = wy;
    this.pWorld[i * 3 + 2] = wz;
    this.pVel[i * 3] = vx;
    this.pVel[i * 3 + 1] = vy;
    this.pVel[i * 3 + 2] = vz;
    this.pAge[i] = 0;
    this.pLife[i] = opts.life * (0.82 + 0.36 * Math.random());
    this.pRise[i] = opts.rise;
    this.pDrag[i] = opts.drag ?? 1.5;
    this.pSpin[i] = (Math.random() - 0.5) * 1.5;
    this.aInfo[i * 4] = 0;
    this.aInfo[i * 4 + 1] = opts.startSize * (0.88 + 0.24 * Math.random());
    this.aInfo[i * 4 + 2] = opts.endSize * (0.86 + 0.28 * Math.random());
    this.aInfo[i * 4 + 3] = Math.random() * Math.PI * 2;
    this.aStyle[i * 3] = opts.dark;
    this.aStyle[i * 3 + 1] = opts.alpha;
    this.aStyle[i * 3 + 2] = Math.random();
    this.totalEmitted++;
  }

  private localToWorld(model: THREE.Object3D, lx: number, ly: number, lz: number, out: THREE.Vector3): THREE.Vector3 {
    out.set(lx, ly, lz).applyMatrix4(model.matrixWorld);
    out.x += this.origin.x;
    out.y += this.origin.y;
    out.z += this.origin.z;
    return out;
  }

  private ensureVehicleState(v: VehicleVfxInput): VehicleVfxState {
    let st = this.vehStates.get(v.key);
    if (!st) {
      st = {
        smokeDue: 0,
        tailDue: 0,
        wasLocked: v.overheatLock,
      };
      this.vehStates.set(v.key, st);
    }
    return st;
  }

  /** Step one vehicle's worn-engine tailpipe smoke and restrained black overheat smoke. */
  stepVehicle(dt: number, v: VehicleVfxInput): void {
    if (dt <= 0) return;
    const st = this.ensureVehicleState(v);
    v.model.updateMatrixWorld();
    const e = v.model.matrixWorld.elements;
    // Frame model axes: +x forward, +y up, +z right
    this.tmpFwd.set(e[0], e[1], e[2]).normalize();
    this.tmpUp.set(e[4], e[5], e[6]).normalize();
    this.tmpRight.set(e[8], e[9], e[10]).normalize();

    const heat = Number.isFinite(v.heat) ? Math.max(0, Math.min(100, v.heat)) : 0;
    const locked = v.overheatLock;

    // ---- Edge transition: 95% auto-shutdown lockout -> short 8-puff black shutdown burst + gentle cab jolt
    if (locked && !st.wasLocked && v.hasEngine) {
      const p = this.localToWorld(v.model, v.engPos.x, v.engPos.y + 0.32, v.engPos.z, this.tmpA);
      this.emitShutdownBurst(v.key, p.x, p.y, p.z, v.vx, v.vz);
    }
    st.wasLocked = locked;

    // ---- Stage 0: Worn engine tailpipe smoke & hard-throttle soot (no sparks/embers)
    if (v.hasEngine && v.running && v.exhaustPos && (v.cond < 0.55 || (v.throttle > 0.72 && v.cond < 0.78))) {
      const wearK = Math.max(0, (0.55 - v.cond) / 0.55);
      const loadK = v.throttle * 0.65;
      const rate = (5 + 16 * wearK) * (0.45 + loadK);
      st.tailDue += rate * dt;
      const n = Math.min(4, Math.floor(st.tailDue));
      st.tailDue -= n;
      if (n > 0) {
        const ep = this.localToWorld(v.model, v.exhaustPos.x, v.exhaustPos.y, v.exhaustPos.z, this.tmpA);
        const dirSign = -1;
        for (let k = 0; k < n; k++) {
          const jet = 2.4 + 3.2 * v.throttle;
          this.spawnPuff(
            ep.x + (Math.random() - 0.5) * 0.06,
            ep.y + (Math.random() - 0.5) * 0.05,
            ep.z + (Math.random() - 0.5) * 0.06,
            v.vx * 0.35 + this.tmpFwd.x * dirSign * jet + (Math.random() - 0.5) * 0.5,
            0.35 + 0.45 * Math.random(),
            v.vz * 0.35 + this.tmpFwd.z * dirSign * jet + (Math.random() - 0.5) * 0.5,
            {
              life: 1.3 + 0.9 * wearK,
              startSize: 0.1,
              endSize: 0.48 + 0.34 * wearK,
              dark: 0.38 + 0.38 * Math.min(1, wearK + v.throttle * 0.4),
              alpha: 0.32 + 0.28 * wearK,
              rise: 0.55,
              drag: 2.2,
            },
          );
        }
      }
    } else {
      st.tailDue = 0;
    }

    // ---- Continuous overheat black smoke (heat < 65: 0 overheat puffs)
    if (!v.hasEngine || heat < HEAT_WARN) {
      st.smokeDue = 0;
      return;
    }

    const speedK = Math.min(1, v.speed / 22);
    // Inherit partial vehicle velocity and slipstream cleanly backward along the hood when driving
    const carryX = v.vx * 0.38;
    const carryZ = v.vz * 0.38;
    const closedHood = !v.hoodOpen && !!v.hoodLocal;
    const grilleSign = v.isRearEngine ? -1 : 1;

    const pickNozzle = (outPos: THREE.Vector3, outVel: THREE.Vector3): void => {
      if (closedHood && v.hoodLocal) {
        const pick = Math.random();
        if (pick < 0.35) {
          // Front grille vent rising cleanly over the nose
          this.localToWorld(
            v.model,
            v.radPos.x + grilleSign * 0.1,
            v.radPos.y + 0.3,
            v.radPos.z + (Math.random() - 0.5) * 0.38,
            outPos,
          );
          const outPush = 0.6 + 0.65 * Math.random();
          outVel.set(
            carryX + this.tmpFwd.x * (grilleSign * outPush - 1.2 * speedK) + (Math.random() - 0.5) * 0.35,
            1.45 + 0.9 * Math.random(),
            carryZ + this.tmpFwd.z * (grilleSign * outPush - 1.2 * speedK) + (Math.random() - 0.5) * 0.35,
          );
        } else {
          // Left/right bonnet seam curling clearly over the hood & roofline
          const side = pick < 0.675 ? 1 : -1;
          this.localToWorld(
            v.model,
            v.engPos.x + (Math.random() - 0.5) * 0.38,
            v.hoodLocal.y + 0.05,
            side * v.hoodLocal.halfZ * 0.82,
            outPos,
          );
          const sidePush = 0.55 + 0.55 * Math.random();
          outVel.set(
            carryX + this.tmpRight.x * side * sidePush - this.tmpFwd.x * (0.35 + 1.35 * speedK),
            1.65 + 0.95 * Math.random(),
            carryZ + this.tmpRight.z * side * sidePush - this.tmpFwd.z * (0.35 + 1.35 * speedK),
          );
        }
      } else {
        // Open hood / missing hood / motorcycle: rising cleanly off engine block
        this.localToWorld(
          v.model,
          v.engPos.x + (Math.random() - 0.5) * 0.24,
          v.engPos.y + 0.3,
          v.engPos.z + (Math.random() - 0.5) * 0.24,
          outPos,
        );
        outVel.set(
          carryX - this.tmpFwd.x * (0.2 + 0.9 * speedK) + (Math.random() - 0.5) * 0.4,
          1.2 + 0.9 * Math.random(),
          carryZ - this.tmpFwd.z * (0.2 + 0.9 * speedK) + (Math.random() - 0.5) * 0.4,
        );
      }
    };

    let smokeRate = 0;
    let startSize = 0.1;
    let endSize = 0.4;
    let dark = 0.65;
    let alpha = 0.35;
    let life = 1.8;
    let rise = 1.2;

    if (heat >= HEAT_HOT) {
      // 85 <= heat <= 100: thick pure black smoke (14 -> 24 puffs/s, 0.16 -> 0.96 m, alpha 0.58 -> 0.78)
      const k = Math.min(1, (heat - HEAT_HOT) / (HEAT_SHUTDOWN - HEAT_HOT));
      smokeRate = 14 + 10 * k;
      startSize = 0.16;
      endSize = 0.72 + 0.24 * k;
      dark = 0.9 + 0.1 * k;
      alpha = 0.58 + 0.2 * k;
      life = 2.3 + 0.55 * k;
      rise = 1.9 + 0.4 * k;
    } else {
      // 65 <= heat < 85: clearly readable grey-black smoke (6 -> 14 puffs/s, 0.13 -> 0.72 m, alpha 0.36 -> 0.50)
      const k = (heat - HEAT_WARN) / (HEAT_HOT - HEAT_WARN);
      smokeRate = 6 + 8 * k;
      startSize = 0.13;
      endSize = 0.48 + 0.24 * k;
      dark = 0.62 + 0.22 * k;
      alpha = 0.36 + 0.14 * k;
      life = 1.9 + 0.4 * k;
      rise = 1.6 + 0.3 * k;
    }

    st.smokeDue += smokeRate * dt;
    const ns = Math.min(6, Math.floor(st.smokeDue));
    st.smokeDue -= ns;
    for (let k = 0; k < ns; k++) {
      pickNozzle(this.tmpA, this.tmpB);
      this.spawnPuff(this.tmpA.x, this.tmpA.y, this.tmpA.z, this.tmpB.x, this.tmpB.y, this.tmpB.z, {
        life,
        startSize,
        endSize,
        dark,
        alpha,
        rise,
        drag: 1.45,
      });
    }
  }

  /** Short 8-puff black shutdown burst + gentle cab jolt when engine hits 95% auto-shutdown. */
  private emitShutdownBurst(vehicleKey: object, wx: number, wy: number, wz: number, vx = 0, vz = 0): void {
    this.shutdownBurstCount++;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + Math.random() * 0.45;
      const spread = 0.25 + Math.random() * 0.5;
      this.spawnPuff(
        wx + Math.cos(a) * 0.14,
        wy + 0.04,
        wz + Math.sin(a) * 0.14,
        vx * 0.35 + Math.cos(a) * spread,
        1.45 + Math.random() * 0.95,
        vz * 0.35 + Math.sin(a) * spread,
        {
          life: 2.5,
          startSize: 0.18,
          endSize: 0.96,
          dark: 0.98,
          alpha: 0.78,
          rise: 2.0,
          drag: 1.45,
        },
      );
    }
    this.hooks.joltDriver?.(vehicleKey, 0.012);
  }

  /** Soft grey-black cooling smoke for a detached hot engine lying on the ground (heat > 55%; stops immediately <= 55%). */
  stepLooseEngine(dt: number, obj: THREE.Object3D, wx: number, wy: number, wz: number, heat: number, wet: boolean): void {
    if (dt <= 0) return;
    let st = this.looseStates.get(obj);
    if (!Number.isFinite(heat) || heat <= HEAT_UNLOCK) {
      if (st) st.due = 0;
      return;
    }
    if (!st) {
      st = { due: 0 };
      this.looseStates.set(obj, st);
    }
    const baseK = Math.min(1, (heat - HEAT_UNLOCK) / (HEAT_SHUTDOWN - HEAT_UNLOCK));
    const k = Math.min(1, baseK * (wet ? 1.12 : 1.0));
    const rate = 4 + 8 * k; // 4 -> 12 puffs/s
    st.due += rate * dt;
    const n = Math.min(4, Math.floor(st.due));
    st.due -= n;
    for (let i = 0; i < n; i++) {
      this.spawnPuff(
        wx + (Math.random() - 0.5) * 0.18,
        wy + 0.24,
        wz + (Math.random() - 0.5) * 0.18,
        (Math.random() - 0.5) * 0.32,
        0.85 + 0.65 * Math.random(),
        (Math.random() - 0.5) * 0.32,
        {
          life: 1.75 + 0.55 * k,
          startSize: 0.12,
          endSize: 0.44 + 0.22 * k, // 0.44 -> 0.66 m
          dark: 0.58 + 0.28 * k,
          alpha: 0.48 + 0.22 * k,
          rise: 1.2 + 0.3 * k,
          drag: 1.6,
        },
      );
    }
  }

  /** Advance all live puffs (world-space physics + wind drift + floating-origin subtraction). */
  update(dt: number, wind: { x: number; z: number }): void {
    const o = this.origin;
    let i = 0;
    while (i < this.livePuffs) {
      this.pAge[i] += dt;
      if (this.pAge[i] >= this.pLife[i]) {
        this.killPuff(i);
        continue;
      }
      const drag = Math.exp(-dt * this.pDrag[i]);
      const lift = Math.exp(-dt * 2.0);
      this.pVel[i * 3] = wind.x + (this.pVel[i * 3] - wind.x) * drag;
      this.pVel[i * 3 + 2] = wind.z + (this.pVel[i * 3 + 2] - wind.z) * drag;
      this.pVel[i * 3 + 1] = this.pRise[i] + (this.pVel[i * 3 + 1] - this.pRise[i]) * lift;
      this.pWorld[i * 3] += this.pVel[i * 3] * dt;
      this.pWorld[i * 3 + 1] += this.pVel[i * 3 + 1] * dt;
      this.pWorld[i * 3 + 2] += this.pVel[i * 3 + 2] * dt;
      this.aPos[i * 3] = this.pWorld[i * 3] - o.x;
      this.aPos[i * 3 + 1] = this.pWorld[i * 3 + 1] - o.y;
      this.aPos[i * 3 + 2] = this.pWorld[i * 3 + 2] - o.z;
      this.aInfo[i * 4] = this.pAge[i] / this.pLife[i];
      this.aInfo[i * 4 + 3] += this.pSpin[i] * dt;
      i++;
    }
    this.pGeo.instanceCount = this.livePuffs;
    this.plumeMesh.visible = this.livePuffs > 0;
    if (this.livePuffs > 0) {
      for (const name of ['aPos', 'aInfo', 'aStyle']) {
        const a = this.pGeo.getAttribute(name) as THREE.InstancedBufferAttribute;
        a.clearUpdateRanges();
        a.addUpdateRange(0, this.livePuffs * a.itemSize);
        a.needsUpdate = true;
      }
    }
  }

  private killPuff(i: number): void {
    const j = --this.livePuffs;
    if (i === j) return;
    for (let c = 0; c < 3; c++) {
      this.pWorld[i * 3 + c] = this.pWorld[j * 3 + c];
      this.pVel[i * 3 + c] = this.pVel[j * 3 + c];
      this.aStyle[i * 3 + c] = this.aStyle[j * 3 + c];
    }
    this.pAge[i] = this.pAge[j];
    this.pLife[i] = this.pLife[j];
    this.pRise[i] = this.pRise[j];
    this.pDrag[i] = this.pDrag[j];
    this.pSpin[i] = this.pSpin[j];
    for (let c = 0; c < 4; c++) {
      this.aInfo[i * 4 + c] = this.aInfo[j * 4 + c];
    }
  }

  clear(): void {
    this.livePuffs = 0;
    this.pGeo.instanceCount = 0;
    this.plumeMesh.visible = false;
  }
}
