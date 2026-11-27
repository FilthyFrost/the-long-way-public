// Hidden main-pass diagnosis only. Never change game quality or present these private targets.
export async function mainScalingProbe(page){
 return page.evaluate(async()=>{
  const {globals}=await import('/src/game/render/shaderlib.ts');
  const g=window.__rt.game,core=g.core,r=core.renderer,f=core.frame,gl=r.getContext(),ext=gl.getExtension('EXT_disjoint_timer_query_webgl2');
  if(!ext)throw Error('GPU timer unavailable');
  const frame=g.frame,target=r.getRenderTarget(),clear=r.getClearColor(globals.uHeadColor.value.clone()).clone(),alpha=r.getClearAlpha(),viewport=r.getViewport(f.rtScene.viewport.clone()).clone(),scissor=r.getScissor(f.rtScene.viewport.clone()).clone(),scissorTest=r.getScissorTest();
  const ov=f.overlay,lay=ov&&ov.weight>0&&ov.root.visible?ov:null,quality={...core.quality},buffer=[gl.drawingBufferWidth,gl.drawingBufferHeight],queries=[],rows=[],targets=[];
  g.frame=()=>{};
  const pause=()=>new Promise(done=>setTimeout(done,0));
  const drain=()=>{if(gl.getParameter(ext.GPU_DISJOINT_EXT))throw Error('Disjoint GPU clock');for(let i=queries.length-1;i>=0;i--){const q=queries[i];if(gl.getQueryParameter(q.query,gl.QUERY_RESULT_AVAILABLE)){rows.push({...q,query:undefined,gpuMs:gl.getQueryParameter(q.query,gl.QUERY_RESULT)/1e6,queryLatencyMs:performance.now()-q.at});gl.deleteQuery(q.query);queries.splice(i,1);}}};
  try{
   if(lay)lay.root.visible=false;
   for(const[w,h]of [[2560,1440],[1280,720]]){const t=f.rtScene.clone();if(t.texture===f.rtScene.texture||t.depthTexture===f.rtScene.depthTexture)throw Error('Render target clone shared original attachments');t.setSize(w,h);targets.push(t);}
   const nextFrame=()=>new Promise(done=>requestAnimationFrame(done));
   const render=(t,round,query)=>{const bindAt=performance.now();r.setRenderTarget(t);const bindMs=performance.now()-bindAt;r.setClearColor(0x000000,0);const clearAt=performance.now();r.clear();const clearMs=performance.now()-clearAt;const before={...r.info.render},q=query?gl.createQuery():null;const at=performance.now();if(q)gl.beginQuery(ext.TIME_ELAPSED_EXT,q);const cpuAt=performance.now();try{r.render(core.scene,core.camera);}finally{if(q)gl.endQuery(ext.TIME_ELAPSED_EXT);}const cpuMs=performance.now()-cpuAt;const after={...r.info.render};r.setRenderTarget(target);const flushAt=performance.now();gl.flush();const flushMs=performance.now()-flushAt;if(q)queries.push({query:q,round,width:t.width,height:t.height,at,cpuMs,bindMs,clearMs,flushMs,calls:after.calls-before.calls,triangles:after.triangles-before.triangles,points:after.points-before.points,lines:after.lines-before.lines});};
   for(let round=0;round<6;round++)for(const t of targets){await nextFrame();render(t,round,false);gl.finish();}
   for(let round=0;round<24;round++)for(const t of round%2?targets.slice().reverse():targets){await nextFrame();render(t,round,true);const end=performance.now()+5000;while(queries.length&&performance.now()<end){await new Promise(done=>setTimeout(done,2));drain();}if(queries.length)throw Error('Unresolved timer query; pacing gate');}
   const summaries=targets.map(t=>{const a=rows.filter(x=>x.width===t.width).map(x=>x.gpuMs).sort((a,b)=>a-b);return{width:t.width,height:t.height,n:a.length,mean:a.reduce((x,y)=>x+y,0)/a.length,p50:a[Math.floor(a.length*.5)],p95:a[Math.ceil(a.length*.95)-1],max:a.at(-1)};});
   if(gl.getError())throw Error('Offscreen probe GL error');
   return{action:'hidden-private-main-scaling',diagnosticOnly:true,notAnFpsOrQualityResult:true,method:'24 GPU-time queries per private size after6 GPU-completed warmups each; order alternates. Exactly one query per rAF and await completion before next; diagnostic gl.flush submits and warm-only gl.finish prevents queue buildup. Same frozen scene/camera/aspect/materials/light/shadows and complete geometry. Only main r.render measured, excludes target clearing/resolves/post/overlay. No final presentation; real canvas stays2560x1440.',quality,buffer,privateSamples:targets.map(t=>t.samples),privateDepthTypes:targets.map(t=>t.depthTexture.type),summaries,rows};
  }finally{
   for(const q of queries)gl.deleteQuery(q.query);if(lay)lay.root.visible=true;r.setRenderTarget(target);r.setClearColor(clear,alpha);r.setViewport(viewport);r.setScissor(scissor);r.setScissorTest(scissorTest);for(const t of targets)t.dispose();g.frame=frame;
   if(gl.drawingBufferWidth!==buffer[0]||gl.drawingBufferHeight!==buffer[1]||JSON.stringify(core.quality)!==JSON.stringify(quality))throw Error('Probe failed to preserve native quality');
  }
 });
}
