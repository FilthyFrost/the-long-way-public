// Sampled GPU stage queries only. Never mix this run's throughput with clean acceptance.
export async function installGpuDiagnostic(page){
 return page.evaluate(()=>{
  const g=window.__rt.game,r=g.core.renderer,f=g.core.frame,gl=r.getContext(),ext=gl.getExtension('EXT_disjoint_timer_query_webgl2');
  if(!ext)throw Error('Actual GPU timer extension unavailable');
  const d=window.__gpuDiag={rows:[],pending:[],disjoint:0,skipped:0,active:true};let inside=false;const wrappers=[];
  const drain=()=>{if(gl.getParameter(ext.GPU_DISJOINT_EXT)){d.disjoint++;for(const q of d.pending)gl.deleteQuery(q.q);d.pending.length=0;return;}while(d.pending.length&&gl.getQueryParameter(d.pending[0].q,gl.QUERY_RESULT_AVAILABLE)){const x=d.pending.shift();d.rows.push({...x,q:undefined,gpuMs:gl.getQueryParameter(x.q,gl.QUERY_RESULT)/1e6});gl.deleteQuery(x.q);}};
  const wrap=(obj,key,name)=>{if(!obj||typeof obj[key]!=='function')return;const original=obj[key],fn=function(...args){const p=window.__perf,frame=p.samples.length;if(!d.active||inside||!p.active||!p.phase.endsWith('-live')||frame%23!==0)return original.apply(this,args);if(d.pending.length>256){d.skipped++;return original.apply(this,args);}const q=gl.createQuery(),label=typeof name==='function'?name(...args):name,at=performance.now(),cloud=label==='cloud-cube-strip'?{unit:g.env.clouds.unit,face:g.env.clouds.uniforms.uFace.value,scissor:g.env.clouds.target.scissor.toArray()}:null;inside=true;gl.beginQuery(ext.TIME_ELAPSED_EXT,q);try{return original.apply(this,args);}finally{gl.endQuery(ext.TIME_ELAPSED_EXT);inside=false;d.pending.push({q,label,at,frame,cloud,phase:p.phase,cpuMs:performance.now()-at});}};obj[key]=fn;wrappers.push({obj,key,fn,original});};
  wrap(g.core.mirror,'render','water-mirror');wrap(f,'drawLayer','cockpit-overlay');wrap(f,'drawOutline','outline-mask');
  wrap(f,'pass',(mat,target)=>mat===f.finalMat?'final-paint-grade':mat===f.bloomFirst?'bloom-first-and-MSAA-resolve':mat===f.bloomDown?'bloom-down':mat===f.bloomUp?'bloom-up':'post-other');
  wrap(f.smaaPass,'render','SMAA');
  wrap(r,'render',(scene,camera)=>{if(scene===g.env.clouds.scene)return 'cloud-cube-strip';const target=r.getRenderTarget(),sh=g.core.shadows;if(sh&&target===sh.near.target)return 'shadow-near';if(sh&&target===sh.far.target)return camera.layers.mask===8?'shadow-far-flora':'shadow-far';return scene===g.core.scene?'scene-main':'render-other';});
  const timer=setInterval(drain,100);d.finish=()=>{d.active=false;drain();clearInterval(timer);for(const w of wrappers)if(w.obj[w.key]===w.fn)w.obj[w.key]=w.original;const pending=d.pending.length;for(const x of d.pending)gl.deleteQuery(x.q);d.pending.length=0;return{diagnosticOnly:true,sampling:'One normal frame out of23 (coprime to40 cloud strips); non-nested shadow/mirror/scene/overlay/outline/bloom/final/SMAA stages. Render target resolves belong to ensuing post stage.',rows:d.rows,disjoint:d.disjoint,skipped:d.skipped,pendingAtClose:pending};};
  return{enabled:true,extension:'EXT_disjoint_timer_query_webgl2'};
 });
}
