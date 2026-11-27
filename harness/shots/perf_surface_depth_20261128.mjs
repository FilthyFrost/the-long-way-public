// Explicit diagnostic wrapper; no production import or quality mutation.
export async function installSurfaceDepthProbe(page,cheap=false){
 return page.evaluate(async cheap=>{
  const{SurfaceDepthProbe}=await import('/loop/optimization-20261128/surface-depth-probe.ts');
  const g=window.__rt.game,r=g.core.renderer,f=g.core.frame,probe=new SurfaceDepthProbe(cheap),render=r.render;
  let inside=false;const wrapper=function(scene,camera){
   if(inside||!probe.enabled||scene!==g.core.scene||this.getRenderTarget()!==f.rtScene)return render.call(this,scene,camera);
   inside=true;const auto=this.autoClear;this.autoClear=false;
   try{probe.draw(this,scene,camera);return render.call(this,scene,camera);}finally{this.autoClear=auto;inside=false;}
  };
  r.render=wrapper;window.__surfaceProbe={probe,cheap,dispose:()=>{if(r.render===wrapper)r.render=render;probe.dispose();}};
  return{diagnosticOnly:true,cheapFragment:cheap,reference:'Original current surface shader/material callbacks guarded by SurfaceDepthProbe; main shader/order unchanged; only certified opaque ordinary meshes prewrite depth.',reversedDepth:r.capabilities.reversedDepthBuffer};
 },cheap);
}
