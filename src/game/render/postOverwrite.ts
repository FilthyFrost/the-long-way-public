import * as THREE from 'three';

export const POST_OVERWRITE_ENABLED = typeof location !== 'undefined' && new URLSearchParams(location.search).get('postoverwrite') !== '0';
const POSITIONS = [-1,-1,0,3,-1,0,-1,3,0] as const;
const MATERIAL_STATE = ['vertexShader','fragmentShader','glslVersion','precision','side','blending','transparent','opacity','depthTest','depthWrite','depthFunc','colorWrite','stencilWrite','alphaTest','alphaHash','alphaToCoverage','premultipliedAlpha','wireframe','clipping','clipIntersection','clipShadows','polygonOffset','toneMapped','dithering','fog','lights','onBeforeCompile','customProgramCacheKey','onBeforeRender','forceSinglePass'] as const;
type MaterialRecord = {values:unknown[]; defines:Record<string,unknown>; extensions:Record<string,unknown>};
const CANONICAL_VERTEX='varyingvec2vUv;voidmain(){vUv=position.xy*0.5+0.5;gl_Position=vec4(position.xy,0.0,1.0);}';
const sameRecord = (a:object|undefined, b:Record<string,unknown>):boolean => {
  if(!a)return Object.keys(b).length===0;
  const keys=Object.keys(a);return keys.length===Object.keys(b).length&&keys.every(k=>Object.prototype.hasOwnProperty.call(b,k)&&Object.is((a as Record<string,unknown>)[k],b[k]));
};
function identity(m:THREE.Matrix4):boolean {
  const a=m.elements;for(let i=0;i<16;i++)if(!Object.is(a[i],i%5===0?1:0))return false;return true;
}

/** Owned Frame fullscreen passes only. No shader, sample, format or pass-order changes.
 * The constructor receives the four original private Frame shader producers,
 * whose source writes every color channel on every fragment. This is not a
 * general GLSL coverage analyzer; snapshots detect later source/state edits.
 * Call begin immediately before the synchronous, callback-free bloom/final chain.
 * Its nine-float certificate is evaluated once per chain, never per pass.
 * Uncertified/mutated runtime state renders with the original automatic clear.
 */
export class PostOverwrite {
  enabled = true;
  readonly stats={frames:0,skipped:0,fallbacks:0};
  private valid=false;
  private readonly geometry:THREE.BufferGeometry;
  private readonly position:THREE.BufferAttribute;
  private readonly positionArray:ArrayLike<number>;
  private positionVersion=0;
  private readonly materials=new Map<THREE.ShaderMaterial,MaterialRecord>();
  private readonly viewport=new THREE.Vector4();
  constructor(private readonly scene:THREE.Scene,private readonly camera:THREE.Camera,private readonly quad:THREE.Mesh,materials:readonly THREE.ShaderMaterial[]) {
    this.geometry=quad.geometry;
    this.position=this.geometry.getAttribute('position') as THREE.BufferAttribute;
    this.positionArray=this.position.array;
    for(const m of materials){
      if(Object.getPrototypeOf(m)!==THREE.ShaderMaterial.prototype||m.vertexShader.replace(/\s/g,'')!==CANONICAL_VERTEX||/\bdiscard\b|#\s*include|gl_FragDepth/.test(m.fragmentShader)||
        Object.keys(m.defines).length!==0||m.glslVersion!==null||Object.values(m.extensions).some(Boolean)||
        m.onBeforeCompile!==THREE.Material.prototype.onBeforeCompile||m.onBeforeRender!==THREE.Material.prototype.onBeforeRender||m.customProgramCacheKey!==THREE.Material.prototype.customProgramCacheKey)continue;
      this.materials.set(m,{values:MATERIAL_STATE.map(k=>m[k]),defines:{...m.defines},extensions:{...m.extensions}});
    }
  }
  begin():void {
    this.stats.frames++;
    const g=this.geometry,p=this.position,s=this.scene,q=this.quad,c=this.camera;
    this.positionVersion=p.version;
    this.valid=this.enabled&&THREE.REVISION==='187'&&
      Object.getPrototypeOf(g)===THREE.BufferGeometry.prototype&&q.geometry===g&&g.getAttribute('position')===p&&
      Object.getPrototypeOf(p)===THREE.BufferAttribute.prototype&&p.array===this.positionArray&&p.array instanceof Float32Array&&
      p.itemSize===3&&p.count===3&&!p.normalized&&p.array.length===9&&POSITIONS.every((n,i)=>Object.is(p.array[i],n))&&
      g.index===null&&g.drawRange.start===0&&g.drawRange.count===Infinity&&g.groups.length===0&&Object.keys(g.morphAttributes).length===0&&
      Object.keys(g.attributes).length===1&&
      s.parent===null&&s.children.length===1&&s.children[0]===q&&q.parent===s&&q.children.length===0&&
      s.visible&&q.visible&&!q.frustumCulled&&s.overrideMaterial===null&&s.background===null&&s.fog===null&&
      s.onBeforeRender===THREE.Scene.prototype.onBeforeRender&&s.onAfterRender===THREE.Scene.prototype.onAfterRender&&
      q.onBeforeRender===THREE.Mesh.prototype.onBeforeRender&&q.onAfterRender===THREE.Mesh.prototype.onAfterRender&&
      c.parent===null&&c.layers.test(q.layers)&&
      [s,q,c].every(o=>o.position.x===0&&o.position.y===0&&o.position.z===0&&o.quaternion.x===0&&o.quaternion.y===0&&o.quaternion.z===0&&o.quaternion.w===1&&o.scale.x===1&&o.scale.y===1&&o.scale.z===1&&identity(o.matrix)&&identity(o.matrixWorld))&&
      identity(c.projectionMatrix)&&identity(c.matrixWorldInverse);
  }
  render(renderer:THREE.WebGLRenderer,material:THREE.ShaderMaterial,target:THREE.WebGLRenderTarget|null,ownedTarget:boolean):void {
    const auto=renderer.autoClear;
    if(!auto||!this.accepts(renderer,material,target,ownedTarget)){this.stats.fallbacks++;renderer.render(this.scene,this.camera);return;}
    renderer.autoClear=false;
    try{renderer.render(this.scene,this.camera);this.stats.skipped++;}
    finally{renderer.autoClear=auto;}
  }
  private accepts(r:THREE.WebGLRenderer,m:THREE.ShaderMaterial,t:THREE.WebGLRenderTarget|null,owned:boolean):boolean {
    if(!this.enabled||!this.valid||!owned||!t||r.getRenderTarget()!==t||r.getActiveMipmapLevel()!==0||r.getActiveCubeFace()!==0||r.xr.enabled||r.clippingPlanes.length||r.localClippingEnabled)return false;
    if(t.samples!==0||t.depthBuffer||t.stencilBuffer||t.depthTexture||t.textures.length!==1||t.scissorTest||t.texture.generateMipmaps||
      !Number.isSafeInteger(t.width)||!Number.isSafeInteger(t.height)||t.width<1||t.height<1||
      t.viewport.x!==0||t.viewport.y!==0||t.viewport.z!==t.width||t.viewport.w!==t.height)return false;
    r.getCurrentViewport(this.viewport);
    if(this.viewport.x!==0||this.viewport.y!==0||this.viewport.z!==t.width||this.viewport.w!==t.height)return false;
    const p=this.position,g=this.geometry,s=this.scene,q=this.quad;
    if(q.material!==m||q.geometry!==g||g.getAttribute('position')!==p||p.array!==this.positionArray||p.version!==this.positionVersion||
      g.index||g.drawRange.start!==0||g.drawRange.count!==Infinity||g.groups.length||
      !q.visible||!s.visible||s.children.length!==1||s.children[0]!==q||q.children.length||!this.camera.layers.test(q.layers)||
      s.overrideMaterial||s.background||s.fog||q.onBeforeRender!==THREE.Mesh.prototype.onBeforeRender||q.onAfterRender!==THREE.Mesh.prototype.onAfterRender||
      s.onBeforeRender!==THREE.Scene.prototype.onBeforeRender||s.onAfterRender!==THREE.Scene.prototype.onAfterRender)return false;
    const record=this.materials.get(m);
    if(!record||!m.visible||m.blending!==THREE.NoBlending||m.transparent||!m.colorWrite||m.depthTest||m.depthWrite||m.stencilWrite||m.alphaTest!==0||m.alphaHash||m.alphaToCoverage||m.wireframe||m.clippingPlanes?.length||
      !MATERIAL_STATE.every((k,i)=>Object.is(m[k],record.values[i]))||!sameRecord(m.defines,record.defines)||!sameRecord(m.extensions,record.extensions))return false;
    // Avoid framebuffer feedback if a caller changes a source binding.
    for(const u of Object.values(m.uniforms))if(u.value===t.texture)return false;
    return true;
  }
}
