/** Diagnostic only. Benchmark owner calls BEFORE one ordinary page.goto; this starts no browser or GPU work. */
export async function beginColdProfile(page, { afterFirstFrameMs=4000, loadingDeadlineMs=20000, samplingUs=500 }={}) {
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval',{interval:samplingUs});
  const beforeMetrics=await cdp.send('Performance.getMetrics');
  await page.addInitScript(({afterFirstFrameMs,loadingDeadlineMs})=>{
    const state=window.__coldDiag={active:true,completed:false,reason:null,firstFrame:null,events:[],frames:[],programs:[],drawPrograms:[],initialGameplay:null,longTasks:[],totals:{},startPerf:performance.now(),timeOrigin:performance.timeOrigin,gpuQueries:false};
    const restores=[];let observer,warmRoot=null,firstFrameTimer=null,lastFrame=null,frameId=0;
    const event=(kind,extra={})=>{if(state.events.length<5000)state.events.push({kind,at:performance.now(),frameId,...extra});};
    const timed=(name,at,extra={})=>{const ms=performance.now()-at,t=state.totals[name]??={calls:0,totalMs:0,maxMs:0};t.calls++;t.totalMs+=ms;t.maxMs=Math.max(t.maxMs,ms);if(ms>=.25||name.startsWith('storage.')||name==='loading.hide')event(name,{start:at,ms,...extra});};
    const wrap=(owner,key,label,details)=>{
      if(!owner||typeof owner[key]!=='function')return;const original=owner[key];
      function wrapped(...args){if(!state.active)return original.apply(this,args);const at=performance.now();try{return original.apply(this,args);}finally{timed(label,at,details?details(args):{});}}
      owner[key]=wrapped;restores.push(()=>{if(owner[key]===wrapped)owner[key]=original;});
    };
    const finish=reason=>{
      if(!state.active)return;state.active=false;state.completed=true;state.reason=reason;state.endPerf=performance.now();
      clearTimeout(firstFrameTimer);clearTimeout(loadingTimer);observer?.disconnect();
      for(const restore of restores.reverse())restore();
    };
    state.stop=()=>finish('host-stop');
    const loadingTimer=setTimeout(()=>finish('loading-deadline'),loadingDeadlineMs);
    try{observer=new PerformanceObserver(list=>{for(const e of list.getEntries())if(state.longTasks.length<256)state.longTasks.push({at:e.startTime,ms:e.duration});});observer.observe({type:'longtask',buffered:true});}catch{}
    for(const method of ['getItem','setItem','removeItem'])wrap(Storage.prototype,method,'storage.'+method,args=>({key:typeof args[0]==='string'?args[0].slice(0,100):null,valueBytes:typeof args[1]==='string'?args[1].length:null}));
    wrap(HTMLCanvasElement.prototype,'getContext','canvas.getContext',args=>({type:args[0]}));
    for(const type of [window.WebGLRenderingContext,window.WebGL2RenderingContext])for(const method of ['compileShader','linkProgram','getProgramParameter','getShaderParameter','texImage2D','texStorage2D','bufferData'])wrap(type?.prototype,method,'gl.'+method);
    wrap(window.WebGL2RenderingContext?.prototype,'getExtension','gl.getExtension',args=>({name:args[0]}));
    wrap(window.AudioContext?.prototype,'resume','audio.resume');
    wrap(window.AudioBufferSourceNode?.prototype,'start','audio.bufferStart');
    const attach=rt=>{
      const g=rt?.game;if(!g||!state.active)return;event('rt.assigned',{ready:rt.ready});
      const renderer=g.core.renderer,seenPrograms=new Set();
      const collectPrograms=phase=>{for(const p of renderer.info.programs??[]){if(seenPrograms.has(p.id))continue;seenPrograms.add(p.id);state.programs.push({id:p.id,name:p.name,type:p.type,cacheKey:p.cacheKey,firstSeenPhase:phase,frameId,at:performance.now()});}};
      // Cold diagnostic only: attribute first actual draws without synchronous shader reads.
      const drawProgramSeen=new Set(),draw=renderer.renderBufferDirect;
      const hash=s=>{let h=2166136261;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619);}return(h>>>0).toString(16);};
      function drawProgram(...args){
        try{return draw.apply(this,args);}finally{
          if(state.active&&frameId<=30&&state.drawPrograms.length<512){
            const material=args[3],object=args[4],target=renderer.getRenderTarget(),program=renderer.properties.get(material).currentProgram;
            const context=target===g.core.frame.rtScene?'main-hdr':target===null?'screen':target.texture?.name||'offscreen';
            const key=program?.id+':'+context;if(program&&!drawProgramSeen.has(key)){drawProgramSeen.add(key);
              state.drawPrograms.push({id:program.id,at:performance.now(),frameId,context,target:{width:target?.width??null,height:target?.height??null,samples:target?.samples??null},material:{id:material.id,name:material.name,type:material.type,vertexHash:hash(material.vertexShader??''),fragmentHash:hash(material.fragmentShader??''),vertexLength:material.vertexShader?.length??0,fragmentLength:material.fragmentShader?.length??0,defines:material.defines??null},object:{name:object?.name,type:object?.type},scene:args[1]?.name??null,colorItemSize:args[2]?.getAttribute('color')?.itemSize??null});
            }
          }
        }
      }
      renderer.renderBufferDirect=drawProgram;restores.push(()=>{if(renderer.renderBufferDirect===drawProgram)renderer.renderBufferDirect=draw;});
      const compile=renderer.compileAsync;
      if(typeof compile==='function'){
        function wrappedCompile(...args){
          if(!state.active)return compile.apply(this,args);
          const at=performance.now(),root=args[0],label=root?.name??'';
          if(label==='warmup')warmRoot=root;
          event('compileAsync.begin',{label,children:root?.children?.length??0,detached:root?.parent==null,sourceIsOriginalScene:root===g.core.scene,targetIsOriginalScene:(args[2]??root)===g.core.scene,targetIsMainHdr:renderer.getRenderTarget()===g.core.frame.rtScene});
          const pending=compile.apply(this,args);timed('compileAsync.submit',at,{label});
          if(pending?.then)pending.then(()=>{if(state.active)event('compileAsync.resolved',{label,elapsed:performance.now()-at,parent:root?.parent?.name??null});},()=>{if(state.active)event('compileAsync.rejected',{label});});
          return pending;
        }
        renderer.compileAsync=wrappedCompile;restores.push(()=>{if(renderer.compileAsync===wrappedCompile)renderer.compileAsync=compile;});
      }
      for(const key of ['play','step','render','save','keepCard','sounds'])wrap(g,key,'game.'+key);
      wrap(g.audio,'start','audio.start');
      wrap(g.ui,'showLoading','loading.show',args=>({value:args[0]}));
      const show=g.ui.showLoading;
      function showLoading(...args){if(state.active&&args[0]===null)event('loading.hide');return show.apply(this,args);}
      g.ui.showLoading=showLoading;restores.push(()=>{if(g.ui.showLoading===showLoading)g.ui.showLoading=show;});
      g.ready.then(()=>{if(state.active)event('game.ready.resolved',{resources:g.startupResources??null,thumbPreparation:g.icons?.prepareStats??null,audio:g.audio.context?.state??null,audioOutput:!!g.audio.output});},()=>{if(state.active)event('game.ready.rejected');});
      const original=g.frame;
      function frame(dt){
        if(!state.active)return original.call(this,dt);
        const at=performance.now();frameId++;
        if(state.firstFrame===null){state.firstFrame=at;event('first.game.frame');firstFrameTimer=setTimeout(()=>finish('cold-window-complete'),afterFirstFrameMs);}
        const gap=lastFrame===null?null:at-lastFrame;lastFrame=at;
        collectPrograms('before-frame');
        if(frameId===1)state.initialGameplay={time:g.time,roadS:g.roadS,dt,walker:g.player?.walker?{x:g.player.walker.x,z:g.player.walker.z,heading:g.player.walker.heading}:null,seated:!!g.seated,look:[g.input.lookYaw,g.input.lookPitch],camera:g.core.camera.matrixWorld.toArray(),quality:{...g.core.quality},priorGameSteps:state.totals['game.step']?.calls??0,priorGameRenders:state.totals['game.render']?.calls??0,resources:g.startupResources??null,programPreparation:rt.programPreparation??null};
        const prePrograms=renderer.info.programs?.length??null;
        try{return original.call(this,dt);}
        finally{collectPrograms('after-frame');if(state.frames.length<3000)state.frames.push({id:frameId,at,gap,dt,cpu:performance.now()-at,ready:rt.ready,programsBefore:prePrograms,programsAfter:renderer.info.programs?.length??null,warmChildrenInScene:warmRoot?.parent===g.core.scene?warmRoot.children.length:0,calls:renderer.info.render.calls,triangles:renderer.info.render.triangles,pending:g.worldView?.pending??null,audio:g.audio.context?.state??null,audioOutput:!!g.audio.output,quality:{...g.core.quality}});}
      }
      g.frame=frame;restores.push(()=>{if(g.frame===frame)g.frame=original;});
    };
    Object.defineProperty(window,'__rt',{configurable:true,get(){return undefined;},set(rt){Object.defineProperty(window,'__rt',{value:rt,writable:true,configurable:true,enumerable:true});attach(rt);}});
    event('cold.init');
  },{afterFirstFrameMs,loadingDeadlineMs});
  await cdp.send('Profiler.start');
  let stopped=false;
  return {
    scope:'CPU diagnostic only; normal first navigation, no teleport or simulation shortcut, no GPU queries, not acceptance FPS',
    async stop(){
      if(stopped)throw Error('Cold profiler already stopped');stopped=true;
      const perfBefore=await page.evaluate(()=>({now:performance.now(),timeOrigin:performance.timeOrigin}));
      const afterMetrics=await cdp.send('Performance.getMetrics');
      const perfAfter=await page.evaluate(()=>{window.__coldDiag?.stop();return{now:performance.now(),timeOrigin:performance.timeOrigin,audit:window.__coldDiag?JSON.parse(JSON.stringify(window.__coldDiag)):null};});
      const {profile}=await cdp.send('Profiler.stop');
      await cdp.send('Profiler.disable');await cdp.send('Performance.disable');await cdp.detach();
      const metric=Object.fromEntries(afterMetrics.metrics.map(x=>[x.name,x.value]));
      return{profile,beforeMetrics,afterMetrics,perfBefore,perfAfter,samplingUs,clock:{profileDomain:'CDP monotonic microseconds',frameDomain:'navigation performance.now milliseconds',navigationStartMetricSeconds:metric.NavigationStart??null,timestampMetricSeconds:metric.Timestamp??null,offsetBracketMs:metric.Timestamp===undefined?null:[metric.Timestamp*1000-perfAfter.now,metric.Timestamp*1000-perfBefore.now],instruction:'Check NavigationStart / Timestamp agreement with the offset bracket before aligning profile samples; retain bracket uncertainty.'}};
    },
  };
}
