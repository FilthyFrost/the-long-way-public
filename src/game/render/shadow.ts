/**
 * Cast shadows from the key light (sun or moon), in two nested maps:
 *   near  a few metres around the vehicle — fine enough for the pillars to shadow the dash
 *   far   ~90 m around it — trees, poles and the vehicle itself on the road
 * Both follow the camera in whole-texel steps so shadows do not shimmer while driving.
 *
 * The plants of a world of version 2 (render/floraMaterial.ts) have no vertices of their own: they are drawn
 * into the wide map in a pass of their own, with a depth material that reads the plants' atlas as theirs does
 * (they stand on a layer of their own, LAYER_SHADOW_FLORA). Everything else is drawn as it always was.
 */
import { PACKED_SNOW } from './seasonalSnow';
import * as THREE from 'three';
import { FLORA_VERTEX, floraUniforms } from './floraMaterial';
import { GLSL_LEAF_COVER } from './materials';
import { globals } from './shaderlib';
import { sharedTextures } from './textures';
import { ShadowBounds, SHADOW_BOUNDS_ENABLED, shadowBoundsUniforms } from './shadowBounds';
import { shadowProgramDescriptors, type ShadowProgramDescriptors } from './shadowProgramProxies';

export const LAYER_SHADOW_FAR = 1;
export const LAYER_SHADOW_NEAR = 2;
/** the plants of a world of version 2 that throw a shadow into the wide map */
export const LAYER_SHADOW_FLORA = 3;

class Cascade {
  readonly target: THREE.WebGLRenderTarget;
  readonly camera: THREE.OrthographicCamera;
  readonly matrix = new THREE.Matrix4();
  constructor(
    readonly size: number,
    public radius: number,
    public depth: number,
    layer: number,
  ) {
    this.target = new THREE.WebGLRenderTarget(size, size, { depthBuffer: true, stencilBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false });
    const dt = new THREE.DepthTexture(size, size);
    dt.minFilter = THREE.NearestFilter;
    dt.magFilter = THREE.NearestFilter;
    this.target.depthTexture = dt;
    this.camera = new THREE.OrthographicCamera(-radius, radius, radius, -radius, 0.5, depth * 2);
    this.camera.layers.set(layer);
  }
}

const BIAS = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
/** with a reversed depth buffer (render/core.ts) the depth is already 0 … 1 (clip control zero to one): only x and y are moved */
const BIAS_REV = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 1, 0, 0, 0, 0, 1);
const tmp = new THREE.Vector3();
const up = new THREE.Vector3();
const lightPos = new THREE.Vector3();
const inv = new THREE.Matrix4();

export class ShadowPass {
  readonly size: number;
  readonly near: Cascade;
  readonly far: Cascade;
  private readonly depthMat: THREE.ShaderMaterial;
  private readonly floraDepthMat: THREE.ShaderMaterial;
  enabled = true;
  skipFlora = false;
  readonly bounds = SHADOW_BOUNDS_ENABLED ? new ShadowBounds() : null;

  /** the depth buffer is reversed (render/core.ts): the cascades' cameras are made for it from the start */
  private readonly bias: THREE.Matrix4;

  constructor(size: number, reversed = false) {
    this.size = size;
    this.near = new Cascade(size, 8.5, 60, LAYER_SHADOW_NEAR);
    this.far = new Cascade(size, 92, 320, LAYER_SHADOW_FAR);
    this.bias = reversed ? BIAS_REV : BIAS;
    if (reversed) {
      for (const c of [this.near, this.far]) {
        (c.camera as unknown as { _reversedDepth: boolean })._reversedDepth = true;
        c.camera.updateProjectionMatrix();
      }
    }
    this.depthMat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      colorWrite: false,
      uniforms: { uWeather: globals.uWeather, tLeaf: { value: sharedTextures().leaf } },
      vertexShader: /* glsl */ `
        // leaf cards cut their shadows out of the leaf texture (absent attribute = 0 = solid)
        attribute float aCard;
        #ifdef USE_INSTANCING
        attribute float aPart;
        attribute vec4 aLook;
        attribute vec4 aTree;
        // (a pack of a species' variants, scene/crowns/variantPack.ts: the tree's own variant only; 0 and 0 elsewhere)
        attribute float aVar;
        attribute float aPick;
        ${PACKED_SNOW}
        uniform vec4 uWeather;
        #endif
        varying float vCard;
        varying vec2 vUv;
        void main() {
          vCard = aCard;
          vUv = uv;
          mat4 m = modelMatrix;
          #ifdef USE_INSTANCING
          if (abs(aVar - aPick) > 0.5) {
            gl_Position = vec4(0.0, 0.0, 0.0, 1.0);
            return;
          }
          // Crown instances carry aTree (absent on other meshes). Bare boughs cast a bare shadow.
          if (aTree.w > 0.0 && aPart > 0.5 && aLook.y < 4.0 &&
              max(rtRootSnow(aLook.x), uWeather.y) > 0.5 + 0.18 * aTree.x) {
            gl_Position = vec4(0.0, 0.0, 0.0, 1.0);
            return;
          }
          m = modelMatrix * instanceMatrix;
          #endif
          gl_Position = projectionMatrix * viewMatrix * m * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tLeaf;
        varying float vCard;
        varying vec2 vUv;
        ${GLSL_LEAF_COVER}
        void main() {
          float tone;
          if (vCard > 0.5 && rtLeafCover(tLeaf, vUv, tone) < 0.5) discard;
          gl_FragColor = vec4(1.0);
        }`,
    });
    this.floraDepthMat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      colorWrite: false,
      uniforms: { uWeather: globals.uWeather, tLeaf: { value: sharedTextures().leaf }, ...floraUniforms },
      vertexShader: /* glsl */ `
        ${FLORA_VERTEX}
        varying float vCard;
        varying vec2 vUv;
        void main() {
          vec3 world;
          vec3 n;
          vec4 leaf;
          vec3 colour;
          float part;
          // (a shadow stands still in the wind: −0.12 is no wind at all to rtPlantVertex)
          if (!rtPlantVertex(modelMatrix, -0.12, 0.0, world, n, leaf, colour, part)) {
            vCard = 0.0;
            vUv = vec2(0.0);
            gl_Position = vec4(0.0, 0.0, 0.0, 1.0);
            return;
          }
          vCard = leaf.z;
          vUv = leaf.xy;
          gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tLeaf;
        varying float vCard;
        varying vec2 vUv;
        ${GLSL_LEAF_COVER}
        void main() {
          float tone;
          if (vCard > 0.5 && rtLeafCover(tLeaf, vUv, tone) < 0.5) discard;
          gl_FragColor = vec4(1.0);
        }`,
    });
    globals.uShadowMap0.value = this.near.target.depthTexture;
    globals.uShadowMap1.value = this.far.target.depthTexture;
  }

  /** Loading-only explicit override proxies. Never place cameras or render shadow maps. */
  programDescriptors(scene: THREE.Scene): ShadowProgramDescriptors {
    const passes = [
      {owner:'shadow-near',layer:LAYER_SHADOW_NEAR,material:this.depthMat,camera:this.near.camera,target:this.near.target},
      {owner:'shadow-far',layer:LAYER_SHADOW_FAR,material:this.depthMat,camera:this.far.camera,target:this.far.target},
    ];
    if (floraUniforms.tPlants.value) {
      const camera=this.far.camera.clone();
      Object.assign(camera,{_reversedDepth:this.far.camera.reversedDepth});
      camera.projectionMatrix.copy(this.far.camera.projectionMatrix);
      camera.projectionMatrixInverse.copy(this.far.camera.projectionMatrixInverse);
      camera.matrix.copy(this.far.camera.matrix);camera.matrixWorld.copy(this.far.camera.matrixWorld);
      camera.matrixWorldInverse.copy(this.far.camera.matrixWorldInverse);
      camera.matrixAutoUpdate=false;camera.layers.set(LAYER_SHADOW_FLORA);
      passes.push({owner:'shadow-flora',layer:LAYER_SHADOW_FLORA,material:this.floraDepthMat,camera,target:this.far.target});
    }
    return shadowProgramDescriptors(scene,passes,{includeHidden:true,includeAllowOverrideFalse:true});
  }

  private place(c: Cascade, focus: THREE.Vector3, dir: THREE.Vector3): void {
    const cam = c.camera;
    // a stable basis around the light direction
    up.set(0, 1, 0);
    if (Math.abs(dir.y) > 0.98) up.set(1, 0, 0);
    lightPos.copy(focus).addScaledVector(dir, c.depth);
    cam.position.copy(lightPos);
    cam.up.copy(up);
    cam.lookAt(focus);
    cam.updateMatrixWorld(true);
    // snap the focus to whole texels in light space
    inv.copy(cam.matrixWorld).invert();
    tmp.copy(focus).applyMatrix4(inv);
    const texel = (c.radius * 2) / c.size;
    const sx = tmp.x - Math.round(tmp.x / texel) * texel;
    const sy = tmp.y - Math.round(tmp.y / texel) * texel;
    tmp.set(sx, sy, 0).transformDirection(cam.matrixWorld).multiplyScalar(Math.hypot(sx, sy));
    cam.position.sub(tmp);
    cam.updateMatrixWorld(true);
    cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
    c.matrix.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).premultiply(this.bias);
  }

  /** the wide map held over one place (render space) at a reach of its own, instead of ahead of the camera; null = follow again */
  private farFixed: THREE.Vector3 | null = null;
  private farFixedReach = 92;
  fixFar(focus: THREE.Vector3 | null, reach = 92): void {
    this.farFixed = focus ? (this.farFixed ?? new THREE.Vector3()).copy(focus) : null;
    this.farFixedReach = focus ? reach : 92;
    const c = this.far;
    const r = focus ? reach : 92;
    const d = focus ? 80 : 320;
    if (c.radius === r && c.depth === d) return;
    c.radius = r;
    c.depth = d;
    c.camera.left = c.camera.bottom = -r;
    c.camera.right = c.camera.top = r;
    c.camera.far = d * 2;
    c.camera.updateProjectionMatrix();
  }

  /** Shift cached render-space fixed focus when RenderCore rebases the origin. */
  rebase(dx: number, dy: number, dz: number): void {
    if (this.farFixed) {
      this.farFixed.x -= dx;
      this.farFixed.y -= dy;
      this.farFixed.z -= dz;
    }
  }

  /** current fixed wide-map focus & reach so live shadow-quality rebuilds preserve garage shadows */
  farFixState(): { focus: THREE.Vector3 | null; reach: number } {
    return { focus: this.farFixed ? this.farFixed.clone() : null, reach: this.farFixedReach };
  }

  /** release GPU shadow targets and depth shaders when changing shadow quality live */
  dispose(): void {
    this.near.target.depthTexture?.dispose();
    this.near.target.dispose();
    this.far.target.depthTexture?.dispose();
    this.far.target.dispose();
    this.depthMat.dispose();
    this.floraDepthMat.dispose();
    globals.uShadowParams.value.x = 0;
    globals.uShadowMap0.value = null;
    globals.uShadowMap1.value = null;
  }

  /**
   * @param nearFocus centre of the fine map (the vehicle), render space
   * @param farFocus  centre of the wide map (a little ahead of the camera), render space
   */
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, nearFocus: THREE.Vector3, farFocus: THREE.Vector3): void {
    shadowBoundsUniforms.uGarageBoundsEnabled.value = 0;
    const p = globals.uShadowParams.value;
    const dir = globals.uSunDir.value;
    // no shadows when the key light is negligible or the pass is off
    const strength = this.enabled ? Math.min(1, globals.uSunColor.value.r + globals.uSunColor.value.g + globals.uSunColor.value.b) : 0;
    if (strength < 0.02) {
      p.x = 0;
      return;
    }
    this.place(this.near, nearFocus, dir);
    this.place(this.far, this.farFixed ?? farFocus, dir);
    globals.uShadowMat0.value.copy(this.near.matrix);
    globals.uShadowMat1.value.copy(this.far.matrix);
    p.set(1, (this.near.radius * 2) / this.near.size, (this.far.radius * 2) / this.far.size, 1 / this.near.size);
    const prev = scene.overrideMaterial;
    scene.overrideMaterial = this.depthMat;
    for (const c of [this.near, this.far]) {
      renderer.setRenderTarget(c.target);
      renderer.clear();
      renderer.render(scene, c.camera);
    }
    if (!this.skipFlora && floraUniforms.tPlants.value) {
      // the plants of a world of version 2, into the wide map on top of what is there
      const auto = renderer.autoClear;
      renderer.autoClear = false;
      scene.overrideMaterial = this.floraDepthMat;
      this.far.camera.layers.set(LAYER_SHADOW_FLORA);
      renderer.render(scene, this.far.camera);
      this.far.camera.layers.set(LAYER_SHADOW_FAR);
      renderer.autoClear = auto;
    }
    scene.overrideMaterial = prev;
    this.bounds?.render(renderer, this.near.target.depthTexture!, this.far.target.depthTexture!, this.near.size);
    renderer.setRenderTarget(null);
  }
}

/** mark an object (and its children) as a shadow caster */
export function castShadows(obj: THREE.Object3D, near = false): void {
  obj.traverse((o) => {
    o.layers.enable(LAYER_SHADOW_FAR);
    if (near) o.layers.enable(LAYER_SHADOW_NEAR);
  });
}
