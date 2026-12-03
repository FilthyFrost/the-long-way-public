/**
 * Zero-Clipping 3D Workbench Preview Studio Pass for the Portable Van Workbench (`nd_workbench`).
 *
 * Mirrors `EquipStudio`'s proven `RenderCore.studio` architecture:
 *  - Captures the darkened, softly desaturated live van-interior scene from `rtScene` as backdrop.
 *  - Displays the selected recipe's real shaded 3D model dead-center with crisp 3-point Arctic Drive
 *    studio lighting, subtle ground contact shadow, slow showcase rotation, and LMB drag orbit.
 *  - Zero camera-through-roof clipping inside tight van cabins, zero extra WebGL contexts, and
 *    strictly 0 ms GPU cost when closed.
 */
import * as THREE from 'three';
import { itemPaint } from '../../core/modcar/items';
import { recipeDef } from '../../core/modcar/crafting';
import type { RenderCore, StudioPass } from '../render/core';
import { globals } from '../render/shaderlib';
import { LAYER_SHADOW_FAR, LAYER_SHADOW_NEAR } from '../render/shadow';
import { partLook, toolLook, type LooseThings } from './loose';
import { applyMaterials, CarMaterials } from './materials';
import type { Held } from './player';

const DEFAULT_YAW = 0.55;
const DEFAULT_PITCH = 0.24;
const MIN_PITCH = -0.35;
const MAX_PITCH = 0.85;
const AUTO_SPIN_RAD_S = 0.34;
const TARGET_DIAM = 0.58;

function buildBackdrop(): THREE.Mesh {
  const geo = new THREE.SphereGeometry(18, 24, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    uniforms: {
      tBackdrop: { value: null },
      uHasBackdrop: { value: 0 },
      uBackdropExp: { value: 1 },
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec4 vClip;
      void main() {
        vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        vClip = clip;
        gl_Position = clip;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform sampler2D tBackdrop;
      uniform float uHasBackdrop;
      uniform float uBackdropExp;
      varying vec4 vClip;
      void main() {
        #include <logdepthbuf_fragment>
        vec2 ndc = vClip.xy / max(vClip.w, 1e-5);
        vec3 col;
        if (uHasBackdrop > 0.5) {
          vec2 uv = clamp(ndc * 0.5 + 0.5, 0.002, 0.998);
          // 5-tap subtle softness + moody dark vignette matching Arctic Drive studio look
          vec2 px = vec2(0.0032, 0.0056);
          vec3 c0 = max(texture2D(tBackdrop, uv).rgb, vec3(0.0));
          vec3 c1 = max(texture2D(tBackdrop, clamp(uv + vec2(px.x, px.y), 0.002, 0.998)).rgb, vec3(0.0));
          vec3 c2 = max(texture2D(tBackdrop, clamp(uv + vec2(-px.x, px.y), 0.002, 0.998)).rgb, vec3(0.0));
          vec3 c3 = max(texture2D(tBackdrop, clamp(uv + vec2(px.x, -px.y), 0.002, 0.998)).rgb, vec3(0.0));
          vec3 c4 = max(texture2D(tBackdrop, clamp(uv + vec2(-px.x, -px.y), 0.002, 0.998)).rgb, vec3(0.0));
          col = (c0 * 0.36 + (c1 + c2 + c3 + c4) * 0.16) * uBackdropExp;
          col = col / (1.0 + col * 0.55);
          float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
          col = mix(col, vec3(luma), 0.34);
          col *= 0.28;
          float spot = exp(-dot(ndc * vec2(1.05, 1.15), ndc * vec2(1.05, 1.15)) * 1.65);
          col += vec3(0.055, 0.06, 0.068) * spot;
          float vig = 1.0 - smoothstep(0.35, 1.32, length(ndc * vec2(0.9, 1.0))) * 0.52;
          col *= vig;
        } else {
          float spot = exp(-dot(ndc * vec2(1.0, 1.1), ndc * vec2(1.0, 1.1)) * 1.8);
          col = vec3(0.025, 0.028, 0.033) + vec3(0.075, 0.08, 0.088) * spot;
        }
        float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
        col = max(vec3(0.0), col + grain * 0.004);
        gl_FragColor = vec4(col, 0.55);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'bench-studio:backdrop';
  mesh.frustumCulled = false;
  mesh.renderOrder = -100;
  return mesh;
}

function buildContactShadow(): THREE.Mesh {
  const geo = new THREE.CircleGeometry(0.62, 40);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.SrcAlphaFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendEquationAlpha: THREE.AddEquation,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec2 vXz;
      void main() {
        vXz = position.xz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      varying vec2 vXz;
      void main() {
        #include <logdepthbuf_fragment>
        float r = length(vXz) / 0.62;
        float soft = exp(-r * r * 4.5) * (1.0 - smoothstep(0.62, 1.0, r));
        gl_FragColor = vec4(0.005, 0.007, 0.01, soft * 0.52);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'bench-studio:shadow';
  mesh.position.set(0, -0.24, 0);
  mesh.frustumCulled = false;
  mesh.renderOrder = -50;
  return mesh;
}

export class BenchStudio {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(36, 16 / 9, 0.04, 35);
  private readonly backdrop: THREE.Mesh;
  private readonly shadowDisc: THREE.Mesh;
  private readonly turntable = new THREE.Group();
  private readonly mats = new CarMaterials();
  private readonly pass: StudioPass;
  private active = false;
  private currentId: string | null = null;
  private loadSeq = 0;
  private itemRoot: THREE.Object3D | null = null;
  private yaw = DEFAULT_YAW;
  private targetYaw = DEFAULT_YAW;
  private pitch = DEFAULT_PITCH;
  private targetPitch = DEFAULT_PITCH;
  private idleSinceDrag = 99;
  private camDist = 1.48;

  // Scratch vectors/colors for zero-allocation world uniform save/restore
  private readonly savedSunDir = new THREE.Vector3();
  private readonly savedSunCol = new THREE.Color();
  private readonly savedSkyCol = new THREE.Color();
  private readonly savedBounceCol = new THREE.Color();
  private readonly savedHeadCol = new THREE.Color();
  private readonly savedShadowParams = new THREE.Vector4();
  private readonly savedCloudShadow = new THREE.Vector4();
  private readonly savedRoomMin = new THREE.Vector4();
  private readonly savedMist = new THREE.Vector4();
  private readonly savedEarthShadow = new THREE.Vector2();
  private savedFogDensity = 0;

  constructor(private readonly core: RenderCore) {
    this.backdrop = buildBackdrop();
    this.shadowDisc = buildContactShadow();
    this.scene.add(this.backdrop, this.shadowDisc, this.turntable);
    this.pass = {
      scene: this.scene,
      camera: this.camera,
      before: () => this.beforeRender(),
      after: () => this.afterRender(),
    };
  }

  get isOpen(): boolean {
    return this.active;
  }

  get hasModel(): boolean {
    return !!this.itemRoot;
  }

  open(): void {
    if (this.active) return;
    const cap = this.core.captureStudioBackdrop();
    const u = (this.backdrop.material as THREE.ShaderMaterial).uniforms;
    if (cap) {
      u.tBackdrop.value = cap.texture;
      u.uHasBackdrop.value = 1;
      u.uBackdropExp.value = cap.exposure;
    } else {
      u.tBackdrop.value = null;
      u.uHasBackdrop.value = 0;
      u.uBackdropExp.value = 1;
    }
    this.active = true;
    this.yaw = this.targetYaw = DEFAULT_YAW;
    this.pitch = this.targetPitch = DEFAULT_PITCH;
    this.idleSinceDrag = 99;
    this.core.studio = this.pass;
    this.updateCamera(0);
  }

  close(): void {
    if (!this.active) return;
    this.active = false;
    if (this.core.studio === this.pass) this.core.studio = null;
    this.clearModel();
    this.currentId = null;
  }

  drag(dx: number, dy: number): void {
    this.idleSinceDrag = 0;
    this.targetYaw += dx * 0.009;
    this.targetPitch = Math.max(MIN_PITCH, Math.min(MAX_PITCH, this.targetPitch + dy * 0.006));
  }

  /** Load and frame the selected recipe's real shaded 3D model cleanly in the center showcase. */
  showRecipe(recipeId: string | null, loose: LooseThings, makeHeld: (id: string) => NonNullable<Held>): void {
    if (recipeId === this.currentId) return;
    this.currentId = recipeId;
    const seq = ++this.loadSeq;
    this.clearModel();
    if (!recipeId) return;
    // Validate recipe exists
    try {
      recipeDef(recipeId);
    } catch {
      return;
    }
    const h = makeHeld(recipeId);
    void loose.objectFor(h).then((obj) => {
      if (!this.active || seq !== this.loadSeq) {
        obj.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh) m.geometry?.dispose?.();
        });
        return;
      }
      const look = this.mats.look('bench-studio:item', h.kind === 'part' ? partLook(h.inst) : h.kind === 'tool' ? toolLook(h.tool) : itemPaint(h.item));
      applyMaterials(obj, look);
      obj.traverse((o) => {
        o.layers.disable(LAYER_SHADOW_FAR);
        o.layers.disable(LAYER_SHADOW_NEAR);
        o.frustumCulled = false;
      });
      obj.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(obj);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      const maxDim = Math.max(0.04, size.x, size.y * 1.12, size.z, Math.hypot(size.x, size.y, size.z) * 0.72);
      const scale = TARGET_DIAM / maxDim;
      const wrap = new THREE.Group();
      obj.scale.setScalar(scale);
      obj.position.set(-center.x * scale, -center.y * scale, -center.z * scale);
      wrap.add(obj);
      this.turntable.add(wrap);
      this.itemRoot = wrap;
      const scaledHalfY = (size.y * scale) * 0.5;
      this.shadowDisc.position.set(0, -scaledHalfY - 0.04, 0);
      this.camDist = 1.62;
      this.yaw = this.targetYaw = DEFAULT_YAW;
      this.pitch = this.targetPitch = DEFAULT_PITCH;
      this.idleSinceDrag = 2.0;
    });
  }

  private clearModel(): void {
    if (this.itemRoot) {
      this.itemRoot.removeFromParent();
      this.itemRoot.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) m.geometry?.dispose?.();
      });
      this.itemRoot = null;
    }
    this.mats.drop('bench-studio:item');
  }

  update(dt: number): void {
    if (!this.active) return;
    this.idleSinceDrag += dt;
    if (this.idleSinceDrag > 2.2) {
      this.targetYaw += AUTO_SPIN_RAD_S * dt;
    }
    this.updateCamera(dt);
  }

  private updateCamera(dt: number): void {
    const k = dt > 0 ? 1 - Math.exp(-dt * 14) : 1;
    this.yaw += (this.targetYaw - this.yaw) * k;
    this.pitch += (this.targetPitch - this.pitch) * k;

    const canvas = this.core.renderer.domElement;
    const aspect = (canvas.clientWidth || window.innerWidth) / Math.max(1, canvas.clientHeight || window.innerHeight);
    if (Math.abs(this.camera.aspect - aspect) > 1e-4) {
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
    }

    this.turntable.rotation.set(0, this.yaw, 0);
    const cp = Math.cos(this.pitch);
    const sp = Math.sin(this.pitch);
    this.camera.position.set(0, sp * this.camDist, cp * this.camDist);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(0, -0.02, 0);
    this.camera.updateMatrixWorld(true);
  }

  private beforeRender(): void {
    this.savedSunDir.copy(globals.uSunDir.value);
    this.savedSunCol.copy(globals.uSunColor.value);
    this.savedSkyCol.copy(globals.uSkyColor.value);
    this.savedBounceCol.copy(globals.uBounceColor.value);
    this.savedHeadCol.copy(globals.uHeadColor.value);
    this.savedShadowParams.copy(globals.uShadowParams.value);
    this.savedCloudShadow.copy(globals.uCloudShadow.value);
    this.savedRoomMin.copy(globals.uRoomMin.value);
    this.savedMist.copy(globals.uMist.value);
    this.savedEarthShadow.copy(globals.uEarthShadow.value);
    this.savedFogDensity = globals.uFogDensity.value;

    // Crisp moody overhead + key studio lighting matching Arctic Drive workbench mood
    globals.uSunDir.value.set(0.42, 0.78, 0.46).normalize();
    globals.uSunColor.value.setRGB(2.45, 2.34, 2.18);
    globals.uSkyColor.value.setRGB(0.46, 0.54, 0.66);
    globals.uBounceColor.value.setRGB(0.18, 0.16, 0.14);
    globals.uHeadColor.value.setRGB(0, 0, 0);
    globals.uShadowParams.value.x = 0;
    globals.uCloudShadow.value.w = 0;
    globals.uRoomMin.value.w = 0;
    globals.uFogDensity.value = 0;
    globals.uMist.value.z = 0;
    globals.uEarthShadow.value.y = 0;
  }

  private afterRender(): void {
    globals.uSunDir.value.copy(this.savedSunDir);
    globals.uSunColor.value.copy(this.savedSunCol);
    globals.uSkyColor.value.copy(this.savedSkyCol);
    globals.uBounceColor.value.copy(this.savedBounceCol);
    globals.uHeadColor.value.copy(this.savedHeadCol);
    globals.uShadowParams.value.copy(this.savedShadowParams);
    globals.uCloudShadow.value.copy(this.savedCloudShadow);
    globals.uRoomMin.value.copy(this.savedRoomMin);
    globals.uMist.value.copy(this.savedMist);
    globals.uEarthShadow.value.copy(this.savedEarthShadow);
    globals.uFogDensity.value = this.savedFogDensity;
  }

  dispose(): void {
    this.close();
    this.backdrop.geometry.dispose();
    (this.backdrop.material as THREE.Material).dispose();
    this.shadowDisc.geometry.dispose();
    (this.shadowDisc.material as THREE.Material).dispose();
  }
}
