/** Diagnostic ONLY. Never imported by the game. Native equality and cost gates required. */
import * as THREE from 'three';
import { surfaceMaterial } from '../../src/game/render/materials';
import { garageCelMaterial, garageFloorMaterial } from '../../src/game/modcar/garageLook';

export class GarageDepthProbe {
  enabled = true;
  readonly stats = { frames: 0, meshes: 0, triangles: 0, materials: 0 };
  private readonly scene = new THREE.Scene();
  private readonly pool: THREE.Mesh[] = [];
  private readonly materials = new Map<THREE.ShaderMaterial, {version:number; depth:THREE.ShaderMaterial}>();
  private readonly references = [surfaceMaterial(), garageCelMaterial({}), garageFloorMaterial()];
  private readonly defaultMesh = new THREE.Mesh();

  constructor(readonly cheapFragment = false) { this.scene.matrixWorldAutoUpdate = false; }

  /** Exact current surface/garage factories, ordinary opaque meshes and default callbacks only. */
  accepts(object:THREE.Object3D): object is THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
    const o = object as THREE.Mesh;
    if (!o.isMesh || (o as THREE.InstancedMesh).isInstancedMesh || (o as THREE.SkinnedMesh).isSkinnedMesh || (o as THREE.BatchedMesh).isBatchedMesh) return false;
    if ((o.geometry as THREE.InstancedBufferGeometry).isInstancedBufferGeometry || Object.keys(o.geometry.morphAttributes).length) return false;
    if (o.onBeforeRender !== this.defaultMesh.onBeforeRender || o.onAfterRender !== this.defaultMesh.onAfterRender) return false;
    const m = o.material as THREE.ShaderMaterial;
    return !Array.isArray(m) && m.isShaderMaterial && m.visible && !m.transparent && m.colorWrite && m.depthTest && m.depthWrite
      && m.depthFunc === THREE.LessEqualDepth && (m.blending === THREE.NormalBlending || m.blending === THREE.NoBlending)
      && !m.alphaTest && !m.alphaToCoverage && !m.stencilWrite && !m.clippingPlanes?.length
      && this.references.some(reference => m.onBeforeCompile === reference.onBeforeCompile
        && m.vertexShader === reference.vertexShader && m.fragmentShader === reference.fragmentShader);
  }

  draw(renderer:THREE.WebGLRenderer, source:THREE.Scene, camera:THREE.Camera):void {
    if (!this.enabled || !renderer.capabilities.reversedDepthBuffer || source.overrideMaterial || source.onBeforeRender !== THREE.Scene.prototype.onBeforeRender) return;
    // Match transforms that the original main render will use, including moving doors.
    if (source.matrixWorldAutoUpdate) source.updateMatrixWorld();
    let used = 0;
    source.traverseVisible(object => {
      if (!object.layers.test(camera.layers) || !this.accepts(object)) return;
      const original = object.material;
      let record = this.materials.get(original);
      if (!record || record.version !== original.version) {
        record?.depth.dispose();
        const depth = original.clone();
        depth.uniforms = original.uniforms;
        depth.colorWrite = false;
        depth.name = 'diagnostic-garage-depth';
        if (this.cheapFragment) depth.fragmentShader = 'void main() { gl_FragColor = vec4(0.0); }';
        record = {version:original.version, depth};
        this.materials.set(original, record);
      }
      let proxy = this.pool[used++];
      if (!proxy) {
        proxy = new THREE.Mesh();
        proxy.matrixAutoUpdate = false;
        proxy.matrixWorldAutoUpdate = false;
        this.pool.push(proxy);
        this.scene.add(proxy);
      }
      proxy.geometry = object.geometry;
      proxy.material = record.depth;
      proxy.matrixWorld.copy(object.matrixWorld);
      proxy.frustumCulled = object.frustumCulled;
      proxy.layers.mask = object.layers.mask;
      proxy.renderOrder = object.renderOrder;
      proxy.visible = true;
    });
    for (let i=used; i<this.pool.length; i++) this.pool[i].visible=false;
    const auto = renderer.autoClear;
    const calls = renderer.info.render.calls, triangles = renderer.info.render.triangles;
    renderer.autoClear = false;
    try { renderer.render(this.scene, camera); } finally { renderer.autoClear = auto; }
    this.stats.frames++;
    this.stats.meshes = renderer.info.render.calls - calls;
    this.stats.triangles = renderer.info.render.triangles - triangles;
    this.stats.materials = this.materials.size;
  }

  dispose():void {
    for (const record of this.materials.values()) record.depth.dispose();
    this.materials.clear();
    for (const reference of this.references) reference.dispose();
    this.scene.clear();
    this.pool.length = 0;
  }
}
