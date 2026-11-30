/**
 * Zero-teleport 3D Character Studio Pass for the TAB Equipment Management Screen.
 *
 * Reuses the already-loaded `HerInGame` (`HerRig` + `DressView` + `WardrobeView`) in place on the
 * main `WebGLRenderer`, orbiting a portrait camera around her live render-space position with
 * studio key/fill lighting and full cel + ink + SMAA output — zero extra WebGL contexts, zero
 * duplicate `her.bin` loads, zero Verlet cloth teleport stretch, and 0 ms cost when closed.
 */
import * as THREE from 'three';
import type { HerInGame } from '../character/inGame';
import type { RenderCore, StudioPass } from '../render/core';
import { globals } from '../render/shaderlib';

const DEFAULT_YAW = 0.06; // subtle near-front hero angle
const DEFAULT_PITCH = 0.08;
const DEFAULT_DIST = 3.45;
const MIN_DIST = 1.65;
const MAX_DIST = 4.75;
const MIN_PITCH = -0.22;
const MAX_PITCH = 0.36;

function buildBackdrop(): THREE.Mesh {
  const geo = new THREE.SphereGeometry(22, 24, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    uniforms: {
      uTone: { value: new THREE.Vector3(0.06, 0.055, 0.05) },
      uSpot: { value: new THREE.Vector3(0.16, 0.14, 0.115) },
      tBackdrop: { value: null },
      uHasBackdrop: { value: 0 },
      uBackdropExp: { value: 1 },
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec3 vDir;
      varying vec4 vClip;
      void main() {
        vDir = normalize(position);
        vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        vClip = clip;
        gl_Position = clip;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform vec3 uTone;
      uniform vec3 uSpot;
      uniform sampler2D tBackdrop;
      uniform float uHasBackdrop;
      uniform float uBackdropExp;
      varying vec3 vDir;
      varying vec4 vClip;
      void main() {
        #include <logdepthbuf_fragment>
        vec2 ndc = vClip.xy / max(vClip.w, 1e-5);
        vec3 col;
        if (uHasBackdrop > 0.5) {
          // Darkened, softly blurred live-world backdrop captured from linear HDR rtScene
          vec2 uv = clamp(ndc * 0.5 + 0.5, 0.002, 0.998);
          col = max(texture2D(tBackdrop, uv).rgb, vec3(0.0)) * uBackdropExp;
          col = col / (1.0 + col * 0.5);
          float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
          col = mix(col, vec3(luma), 0.25);
          col *= 0.30;
          float vig = 1.0 - smoothstep(0.35, 1.35, length(ndc * vec2(0.85, 1.0))) * 0.42;
          col *= vig;
        } else {
          // Fallback dark studio gradient before the first world frame
          vec2 p = vec2(ndc.x * 0.92, (ndc.y - 0.06) * 1.08);
          float r = length(p);
          float spot = exp(-r * r * 2.15);
          float rim = smoothstep(-0.35, 0.55, vDir.y);
          col = mix(uTone * 0.52, uTone, rim);
          col += uSpot * spot * 0.85;
          float floorBand = exp(-pow((ndc.y + 0.58) * 3.4, 2.0)) * exp(-ndc.x * ndc.x * 1.6);
          col += uSpot * floorBand * 0.24;
        }
        // Subtle dithering to prevent dark gradient banding; alpha 0.55 skips ink & Kuwahara paint
        float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
        col = max(vec3(0.0), col + grain * 0.004);
        gl_FragColor = vec4(col, 0.55);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'equip:backdrop';
  mesh.frustumCulled = false;
  mesh.renderOrder = -100;
  return mesh;
}

function buildPedestal(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'equip:pedestal';

  // Ultra-subtle transparent radial foot-contact shadow at y = 0.002 (no stone turntable, no ink outline)
  const discGeo = new THREE.CircleGeometry(0.68, 40);
  discGeo.rotateX(-Math.PI / 2);
  const discMat = new THREE.ShaderMaterial({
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
        float r = length(vXz) / 0.68;
        float soft = exp(-r * r * 5.2) * (1.0 - smoothstep(0.65, 1.0, r));
        // Darkens backdrop under boots while CustomBlending alpha preserves backdrop alpha = 0.55
        gl_FragColor = vec4(0.01, 0.012, 0.016, soft * 0.46);
      }`,
  });
  const disc = new THREE.Mesh(discGeo, discMat);
  disc.name = 'equip:foot-shadow';
  disc.frustumCulled = false;
  disc.renderOrder = -50;
  group.add(disc);
  return group;
}

export class EquipStudio {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.08, 45);
  private readonly backdrop: THREE.Mesh;
  private readonly pedestal: THREE.Group;
  private active = false;
  private userTurned = false;

  // Smooth orbital camera state (relative to character's forward bodyYaw)
  yaw = DEFAULT_YAW;
  targetYaw = DEFAULT_YAW;
  pitch = DEFAULT_PITCH;
  targetPitch = DEFAULT_PITCH;
  dist = DEFAULT_DIST;
  targetDist = DEFAULT_DIST;

  // Scratch vectors/colors for zero-allocation uniform save/restore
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

  private readonly anchor = new THREE.Vector3();
  private readonly lookAtP = new THREE.Vector3();
  private readonly pass: StudioPass;
  private herParent: THREE.Object3D | null = null;
  private dressParent: THREE.Object3D | null = null;

  constructor(
    private readonly core: RenderCore,
    private readonly her: HerInGame,
  ) {
    this.backdrop = buildBackdrop();
    this.pedestal = buildPedestal();
    this.scene.add(this.backdrop, this.pedestal);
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
    this.userTurned = false;
    this.yaw = this.targetYaw = DEFAULT_YAW;
    this.pitch = this.targetPitch = DEFAULT_PITCH;
    this.dist = this.targetDist = DEFAULT_DIST;
    this.core.studio = this.pass;
  }

  close(): void {
    if (!this.active) return;
    this.active = false;
    if (this.core.studio === this.pass) this.core.studio = null;
  }

  /** Drag delta (px) on the 3D stage to spin & tilt around the character. */
  drag(dx: number, dy: number): void {
    this.userTurned = true;
    this.targetYaw += dx * 0.0085;
    this.targetPitch = Math.max(MIN_PITCH, Math.min(MAX_PITCH, this.targetPitch + dy * 0.005));
  }

  /** Wheel delta on the 3D stage to zoom between full-body and upper-body close-up. */
  zoom(deltaY: number): void {
    const factor = Math.exp(deltaY * 0.0012);
    this.targetDist = Math.max(MIN_DIST, Math.min(MAX_DIST, this.targetDist * factor));
  }

  /** Quick camera presets (TAB Equipment + outdoor Character Creator fallback). */
  preset(which: 'front' | 'back' | 'reset' | 'full' | 'bust' | 'helmet'): void {
    if (which === 'front' || which === 'full') {
      this.targetYaw = DEFAULT_YAW;
      this.targetPitch = DEFAULT_PITCH;
      this.targetDist = DEFAULT_DIST;
      this.userTurned = true;
    } else if (which === 'bust') {
      this.targetYaw = 0.14;
      this.targetPitch = 0.05;
      this.targetDist = 2.05;
      this.userTurned = true;
    } else if (which === 'helmet') {
      this.targetYaw = 0.24;
      this.targetPitch = 0.08;
      this.targetDist = MIN_DIST;
      this.userTurned = true;
    } else if (which === 'back') {
      this.targetYaw = Math.PI - 0.34;
      this.targetPitch = 0.09;
      this.targetDist = 2.95;
      this.userTurned = true;
    } else {
      this.targetYaw = DEFAULT_YAW;
      this.targetPitch = DEFAULT_PITCH;
      this.targetDist = DEFAULT_DIST;
      this.userTurned = false;
    }
  }

  /** Gentle auto-turn to 3/4 rear when equipping a backpack (only if player hasn't manually spun). */
  peekBack(): void {
    if (this.userTurned) return;
    this.targetYaw = Math.PI - 0.52;
    this.targetPitch = 0.09;
  }

  /** Subtle backdrop mood tint matching outdoor thermal feel. */
  setClimateMood(feel: '' | 'cold' | 'hot'): void {
    const u = (this.backdrop.material as THREE.ShaderMaterial).uniforms;
    const tone = u.uTone.value as THREE.Vector3;
    const spot = u.uSpot.value as THREE.Vector3;
    if (feel === 'cold') {
      tone.set(0.048, 0.06, 0.075);
      spot.set(0.11, 0.145, 0.185);
    } else if (feel === 'hot') {
      tone.set(0.075, 0.056, 0.042);
      spot.set(0.195, 0.145, 0.10);
    } else {
      tone.set(0.06, 0.056, 0.052);
      spot.set(0.16, 0.142, 0.118);
    }
  }

  /** Advance smooth camera damping & sync camera/pedestal with the heroine's render-space position. */
  update(dt: number, footX: number, footY: number, footZ: number): void {
    if (!this.active) return;
    const k = dt > 0 ? 1 - Math.exp(-dt * 14) : 1;
    this.yaw += (this.targetYaw - this.yaw) * k;
    this.pitch += (this.targetPitch - this.pitch) * k;
    this.dist += (this.targetDist - this.dist) * k;

    const canvas = this.core.renderer.domElement;
    const aspect = (canvas.clientWidth || window.innerWidth) / Math.max(1, canvas.clientHeight || window.innerHeight);
    if (Math.abs(this.camera.aspect - aspect) > 1e-4) {
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
    }

    const o = this.core.origin;
    const rx = footX - o.x;
    const ry = footY - o.y;
    const rz = footZ - o.z;
    this.anchor.set(rx, ry, rz);
    this.pedestal.position.set(rx, ry + 0.002, rz);
    this.backdrop.position.set(rx, ry + 0.9, rz);

    const bodyYaw = this.her.anim?.bodyYaw ?? 0;
    const az = bodyYaw + this.yaw;
    const cp = Math.cos(this.pitch);
    // Zooming in smoothly raises look-at target from full-body showcase (0.84m) toward chest/head (1.22m)
    const zoomFrac = 1 - Math.max(0, Math.min(1, (this.dist - MIN_DIST) / (DEFAULT_DIST - MIN_DIST)));
    const targetH = 0.84 + zoomFrac * 0.38;
    this.lookAtP.set(rx, ry + targetH, rz);
    this.camera.position.set(
      rx + Math.cos(az) * cp * this.dist,
      ry + targetH + Math.sin(this.pitch) * this.dist,
      rz + Math.sin(az) * cp * this.dist,
    );
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.lookAtP);
    this.camera.updateMatrixWorld(true);
  }

  private beforeRender(): void {
    // Save world lighting uniforms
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

    // Clean 3-point cel studio lighting tracking gently with orbit so back/backpack stays clearly lit
    const bodyYaw = this.her.anim?.bodyYaw ?? 0;
    const lightAz = bodyYaw + this.yaw - 0.58;
    globals.uSunDir.value.set(Math.cos(lightAz) * 0.74, 0.67, Math.sin(lightAz) * 0.74).normalize();
    globals.uSunColor.value.setRGB(2.42, 2.28, 2.06);
    globals.uSkyColor.value.setRGB(0.5, 0.56, 0.68);
    globals.uBounceColor.value.setRGB(0.2, 0.17, 0.14);
    globals.uHeadColor.value.setRGB(0, 0, 0);
    globals.uShadowParams.value.x = 0;
    globals.uCloudShadow.value.w = 0;
    globals.uRoomMin.value.w = 0;
    globals.uFogDensity.value = 0;
    globals.uMist.value.z = 0;
    globals.uEarthShadow.value.y = 0;

    // Temporarily move live HerRig + DressView into studioScene with ZERO coordinate change
    const rig = this.her.rig;
    const dress = this.her.dress;
    if (rig) {
      this.herParent = rig.root.parent;
      this.scene.add(rig.root);
    }
    if (dress) {
      this.dressParent = dress.group.parent;
      this.scene.add(dress.group);
    }
  }

  private afterRender(): void {
    // Restore live HerRig + DressView back to world scene
    const rig = this.her.rig;
    const dress = this.her.dress;
    if (rig && this.herParent) this.herParent.add(rig.root);
    if (dress && this.dressParent) this.dressParent.add(dress.group);
    this.herParent = null;
    this.dressParent = null;

    // Restore world lighting uniforms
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
    this.pedestal.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      if (m.material) (m.material as THREE.Material).dispose();
    });
  }
}
