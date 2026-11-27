// Explicit diagnostic wrapper; no production import or quality mutation.
export async function installGarageDepthProbe(page,cheap=false){
 return page.evaluate(async cheap=>{
  const{GarageDepthProbe}=await import('/harness/shots/garageDepthProbe20261128.ts');
  const g=window.__rt.game,r=g.core.renderer,f=g.core.frame,probe=new GarageDepthProbe(cheap),render=r.render;
  let inside=false;const wrapper=function(scene,camera){
   if(inside||!probe.enabled||scene!==g.core.scene||this.getRenderTarget()!==f.rtScene)return render.call(this,scene,camera);
   inside=true;const auto=this.autoClear;this.autoClear=false;
   try{probe.draw(this,scene,camera);return render.call(this,scene,camera);}finally{this.autoClear=auto;inside=false;}
  };
  r.render=wrapper;window.__surfaceProbe={probe,cheap,dispose:()=>{if(r.render===wrapper)r.render=render;probe.dispose();}};
  return{diagnosticOnly:true,cheapFragment:cheap,reference:'Exact current surface/garageCel/garageFloor factory shaders and default callbacks guarded by GarageDepthProbe; main shader/order unchanged; only certified opaque ordinary meshes prewrite depth.',reversedDepth:r.capabilities.reversedDepthBuffer};
 },cheap);
}
