// Untimed exact resource allocation/mask oracle; no gameplay time advances.
export async function startupResourceParity(page) {
 return page.evaluate(async()=>{
  const g=window.__rt.game,r=g.core.renderer,f=g.core.frame,gl=r.getContext(),cache=g.core.uniformArrayCache;
  const saved={frame:g.frame,cache:cache?.enabled,dither:gl.isEnabled(gl.DITHER)},rows=[];
  const depthTarget=f.rtScene.clone();depthTarget.depthTexture?.dispose();depthTarget.depthTexture=null;depthTarget.depthBuffer=false;depthTarget.samples=0;depthTarget.texture.type=1015;
  const depthMat=new f.finalMat.constructor({vertexShader:f.finalMat.vertexShader,fragmentShader:'uniform sampler2D tDepth; varying vec2 vUv; void main(){gl_FragColor=vec4(texture2D(tDepth,vUv).r,0.,0.,1.);}',uniforms:{tDepth:{value:f.rtScene.depthTexture}},depthTest:false,depthWrite:false,blending:0});
  const word=new Float32Array(1),bits=new Uint32Array(word.buffer);
  const fingerprint=(object,material)=>{let hash=2166136261;const add=n=>{word[0]=n;hash=Math.imul(hash^bits[0],16777619)>>>0;};const walk=(value,level=0)=>{if(level>3||value==null)return;if(typeof value==='number'||typeof value==='boolean'){add(Number(value));return;}if(value.isTexture){add(value.id);add(value.version);return;}if(ArrayBuffer.isView(value)||Array.isArray(value)){for(const x of value)walk(x,level+1);return;}if(value.elements){walk(value.elements,level+1);return;}if(value.toArray){walk(value.toArray(),level+1);}};walk(object.matrixWorld.elements);for(const u of Object.values(material.uniforms??{}))walk(u.value);return hash;};
  const capture=()=>{const fn=r.renderBufferDirect,draws=[];r.renderBufferDirect=function(...args){if(r.getRenderTarget()===f.rtScene){const m=args[3],o=args[4];draws.push({object:o.id,name:o.name,material:m.id,hash:fingerprint(o,m)});}return fn.apply(this,args);};try{g.render();}finally{r.renderBufferDirect=fn;}const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight,ldr=new Uint8Array(w*h*4),hdr=new Uint16Array(w*h*4),pre=new Uint8Array(w*h*4),depth=new Float32Array(w*h*4);gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,ldr);r.readRenderTargetPixels(f.rtScene,0,0,w,h,hdr);r.readRenderTargetPixels(f.rtFinal,0,0,w,h,pre);const target=r.getRenderTarget(),quad=f.quad.material;try{f.pass(depthMat,depthTarget);r.readRenderTargetPixels(depthTarget,0,0,w,h,depth);}finally{f.quad.material=quad;r.setRenderTarget(target);}const dbits=new Uint32Array(depth.buffer),d=new Uint32Array(w*h);for(let i=0;i<d.length;i++)d[i]=dbits[i*4];return{hdr,ldr,pre,depth:d,draws,time:g.time,camera:g.core.camera.matrixWorld.toArray(),projection:g.core.camera.projectionMatrix.toArray()};};
  const diff=(a,b,channelsPerPixel=4)=>{let count=0,max=0;const examples=[];for(let i=0;i<a.length;i++)if(a[i]!==b[i]){count++;max=Math.max(max,Math.abs(a[i]-b[i]));if(examples.length<12){const p=Math.floor(i/channelsPerPixel);examples.push({x:p%gl.drawingBufferWidth,y:Math.floor(p/gl.drawingBufferWidth),channel:i%channelsPerPixel,a:a[i],b:b[i]});}}return{channels:count,maxRaw:max,examples,exact:count===0};};
  const compare=(a,b)=>({hdr:diff(a.hdr,b.hdr),preSmaa:diff(a.pre,b.pre),ldr:diff(a.ldr,b.ldr),depthBits:diff(a.depth,b.depth,1)});
  const cloud=g.env.clouds,originalTarget=cloud.target,oldFace=cloud.uniforms.uFace.value,clones=[];
  const targetState={target:r.getRenderTarget(),face:r.getActiveCubeFace(),mip:r.getActiveMipmapLevel(),viewport:r.getViewport(new (coreVector())()),scissor:r.getScissor(new (coreVector())()),scissorTest:r.getScissorTest()};
  function coreVector(){return f.rtScene.viewport.constructor;}
  try {
    g.frame=()=>{};const first=capture(),hot=capture();
    const {floraAtlas,floraCoverMask}=await import('/src/game/scene/flora/atlas.ts');
    const actual=floraCoverMask(),canvas=floraAtlas().image,pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data,side=actual.px,step=canvas.width/side,expected=new Uint8Array(side*side);
    for(let y=0;y<side;y++)for(let x=0;x<side;x++){let on=0;for(let j=0;j<step&&!on;j++)for(let i=0;i<step&&!on;i++)if(pixels[((y*step+j)*canvas.width+x*step+i)*4+1]>127)on=1;expected[(side-1-y)*side+x]=on;}
    let different=0;for(let i=0;i<expected.length;i++)if(expected[i]!==actual.mask[i])different++;
    const mask={bytes:actual.mask.byteLength,side,different,exact:different===0,cacheArrayIdentity:floraCoverMask().mask===actual.mask,reference:'Original atlas green>127 any-fine-texel coverage, exact vertical row flip, all bytes compared'};
    const faces=[0,1,2,4,5],cube=[];
    const prepared=originalTarget.clone(),lazy=originalTarget.clone();clones.push(prepared,lazy);
    cloud.target=prepared;const prepareMs=cloud.prepareTarget();
    for(const face of faces){cloud.target=prepared;cloud.draw(face,-1);const a=new Uint16Array(prepared.width*prepared.height*4);r.readRenderTargetPixels(prepared,0,0,prepared.width,prepared.height,a,face);cloud.target=lazy;cloud.draw(face,-1);const b=new Uint16Array(lazy.width*lazy.height*4);r.readRenderTargetPixels(lazy,0,0,lazy.width,lazy.height,b,face);let different=0,nonzero=0;for(let i=0;i<a.length;i++){if(a[i]!==b[i])different++;if(a[i]!==0)nonzero++;}cube.push({face,channels:a.length,different,nonzero,exact:different===0});}
    cloud.target=originalTarget;cloud.uniforms.uFace.value=oldFace;
    r.setRenderTarget(targetState.target,targetState.face,targetState.mip);r.setViewport(targetState.viewport);r.setScissor(targetState.scissor);r.setScissorTest(targetState.scissorTest);
    const after=capture(),afterHot=capture();const comparisons={originalRepeat:compare(first,hot),afterPreparation:compare(after,hot),afterPreparationHot:compare(afterHot,hot)};
    const error=gl.getError();return{action:'startup-resource-exact-original-parity',setupOnly:true,mask,cube,prepareMs,comparisons,glError:error,scope:'Actual current cloud scene/uniforms: fresh cloned cube prepared through original Clouds.prepareTarget vs fresh lazy cube through original Clouds.draw, actual five used faces HalfFloat bits; live target/layout unchanged and restored. Cached mask vs independently reconstructed original atlas bytes. Frozen live main HDR/depth/LDR before/after resource operation. This proves allocation semantics, not visual equality across different gameplay times.',passed:mask.exact&&mask.cacheArrayIdentity&&cube.every(x=>x.exact)&&Object.values(comparisons).every(x=>Object.values(x).every(d=>d.exact))&&!error};
  } finally {
    cloud.target=originalTarget;cloud.uniforms.uFace.value=oldFace;for(const target of clones)target.dispose();r.setRenderTarget(targetState.target,targetState.face,targetState.mip);r.setViewport(targetState.viewport);r.setScissor(targetState.scissor);r.setScissorTest(targetState.scissorTest);g.frame=saved.frame;depthTarget.dispose();depthMat.dispose();
  }
 });
}
