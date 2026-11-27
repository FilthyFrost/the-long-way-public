// Native capacity only: normal game loop, unchanged high quality, no synthetic render loop.
import fs from 'node:fs';
import path from 'node:path';
import {execFile,execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {chromium} from 'playwright-core';
import {saveShotParity,saveReloadReceipt} from './perf_save_parity_20261128.mjs';
import {outlineParity} from './perf_outline_parity_20261128.mjs';
import {installGlDiagnostic} from './perf_gl_diag_20261128.mjs';
import {uniformCacheParity} from './perf_cache_parity_20261128.mjs';
import {interactionPerfLive} from './perf_interaction_live_20261128.mjs';
import {aimNativeBattery} from './perf_aim_native_20261128.mjs';
import {installGpuDiagnostic} from './perf_gpu_diag_20261128.mjs';
import {installGpuDrawDiagnostic} from './perf_gpu_draw_diag_20261128.mjs';
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const mode=process.env.PERF_MODE??'garage',label=(process.env.PERF_LABEL??`baseline-${mode}`).replace(/[^a-zA-Z0-9_-]/g,'_');
if(!['garage','drive'].includes(mode))throw Error('PERF_MODE must be garage or drive');
if(process.env.SHOTS_GPU!=='1'||process.env.PERF_NATIVE_AUTHORIZED!=='1')throw Error('Explicit native GPU run authorization required');
const width=2560,height=1440,duration=Number(process.env.PERF_DURATION_MS??20000),angle=process.env.SHOTS_ANGLE??'vulkan';
const out=path.join(ROOT,'loop/optimization-20261128',label);fs.mkdirSync(out,{recursive:true});
const report={label,mode,source:ROOT,sourceCommit:execFileSync('git',['rev-parse','HEAD'],{cwd:ROOT,encoding:'utf8'}).trim(),width,height,deviceScaleFactor:1,headless:false,angle,duration,uncapped:true,gpuQueries:false,forcedFlush:false,profile:process.env.PERF_PROFILE==='1',results:[],errors:[],failure:null};
fs.writeFileSync(path.join(out,'source.diff'),execFileSync('git',['diff','--','src'],{cwd:ROOT,encoding:'utf8'}));
function processAudit(phase){
  const script=`$all=Get-CimInstance Win32_Process; $h=@($all|Where-Object {$_.Name -eq 'node.exe' -and $_.ProcessId -ne ${process.pid} -and $_.CommandLine -and $_.CommandLine.Replace([char]92,[char]47).Contains('harness/shots/')}|Select-Object ProcessId,ParentProcessId,CreationDate,CommandLine); $cpu=@($all|Where-Object {$_.Name -eq 'node.exe' -and $_.CommandLine -match 'vitest|tsc.js|vite.*build'}|Select-Object ProcessId,CommandLine); $gpu=& nvidia-smi --query-gpu=name,temperature.gpu,utilization.gpu,memory.used,clocks.current.graphics,power.draw,pstate --format=csv,noheader; @{at=(Get-Date -Format o);harness=$h;cpuJobs=$cpu;gpu=$gpu}|ConvertTo-Json -Depth 5 -Compress`;
  const receipt=JSON.parse(execFileSync('powershell',['-NoProfile','-Command',script],{encoding:'utf8',timeout:15000}));
  fs.writeFileSync(path.join(out,`process-${phase}.json`),JSON.stringify(receipt,null,2));
  if((receipt.harness?.length??0)||(receipt.cpuJobs?.length??0)){report.concurrentWork=true;if(phase==='before')throw Error('Concurrent game harness or CPU tests: refusing GPU contention');}
  return receipt;
}
const stats=a=>{const s=[...a].sort((a,b)=>a-b),p=q=>s[Math.max(0,Math.ceil(s.length*q)-1)]??null;return{n:s.length,mean:s.length?s.reduce((a,b)=>a+b,0)/s.length:null,p50:p(.5),p95:p(.95),p99:p(.99),max:p(1),over4_167:s.filter(v=>v>1000/240).length,over8_333:s.filter(v=>v>1000/120).length,over16_667:s.filter(v=>v>1000/60).length,over50:s.filter(v=>v>50).length};};
let server,browser,page,profile,profileActive=false,gpuMonitor;
try{
  report.before=processAudit('before');
  server=await createServer({root:ROOT,configLoader:'runner',cacheDir:path.join(ROOT,'node_modules','.vite-perf-native-20261128'),logLevel:'error',server:{host:'127.0.0.1',port:5219,strictPort:false,hmr:false}});await server.listen();
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH??'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:false,args:['--no-sandbox',`--use-angle=${angle}`,'--ignore-gpu-blocklist','--enable-webgl','--disable-gpu-vsync','--disable-frame-rate-limit','--hide-scrollbars','--autoplay-policy=no-user-gesture-required']});
  page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1});page.setDefaultTimeout(180000);
  await page.addInitScript(()=>performance.setResourceTimingBufferSize(10000));
  if(process.env.PERF_GL_DIAGNOSTIC==='1'){report.glInstrumented=true;await installGlDiagnostic(page);}
  page.on('pageerror',e=>report.errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text());});
  const fixture=mode==='drive'?'start=road&build=stock:sedan&s=3180&view=cockpit':'new=1&kit=j5';
  const extra=new URLSearchParams(process.env.PERF_QUERY??'');
  for(const key of ['quality','world','time','seed','shot','w','h','width','height','pixelRatio','dpr'])if(extra.has(key))throw Error('PERF_QUERY cannot override baseline quality/world/capture: '+key);
  report.extraQuery=extra.toString();
  report.url=`http://127.0.0.1:${server.httpServer.address().port}/modcar.html?${fixture}&time=10&seed=7&world=7&quality=high&menu=0${report.extraQuery?'&'+report.extraQuery:''}`;
  await page.goto(report.url,{waitUntil:'load'});await page.waitForFunction(()=>window.__rt?.ready===true);console.log('READY native '+mode);
  report.native=await page.evaluate(()=>{const g=window.__rt.game,r=g.core.renderer,gl=r.getContext(),debug=gl.getExtension('WEBGL_debug_renderer_info');return{renderer:debug?gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):window.__rt.info.renderer,quality:{...g.core.quality},pixelRatio:r.getPixelRatio(),drawingBuffer:[gl.drawingBufferWidth,gl.drawingBufferHeight],reversedDepth:g.core.reversedDepth,clipControl:!!gl.getExtension('EXT_clip_control'),colorBufferFloat:!!gl.getExtension('EXT_color_buffer_float'),sceneTarget:{type:g.core.frame.rtScene.texture.type,format:g.core.frame.rtScene.texture.format,samples:g.core.frame.rtScene.samples,depthType:g.core.frame.rtScene.depthTexture?.type,depthFormat:g.core.frame.rtScene.depthTexture?.format},glError:gl.getError(),visibility:document.visibilityState,query:location.search};});
  if(/swiftshader|llvmpipe|software|unknown/i.test(report.native.renderer)||!report.native.renderer)throw Error('Hardware renderer required');
  if(angle==='vulkan'&&!/vulkan/i.test(report.native.renderer))throw Error('Vulkan requested but not active');
  if(report.native.glError||report.native.drawingBuffer[0]!==width||report.native.drawingBuffer[1]!==height||report.native.pixelRatio!==1||report.native.quality.msaa!==4||!report.native.quality.smaa||report.native.quality.density!==1||report.native.quality.viewScale!==1||report.native.quality.shadowSize!==2048)throw Error('Native unchanged high quality contract failed');
  await page.evaluate(()=>{
    const g=window.__rt.game,original=g.frame,render=g.render;const s=window.__perf={phase:'cold',lastPhase:'cold',last:performance.now(),samples:[],longTasks:[],active:true,rendered:0,saveEvents:[]};
    g.render=function(...args){const result=render.apply(this,args);s.rendered++;return result;};
    g.frame=function(dt){if(!s.active)return original.call(this,dt);const at=performance.now(),gap=at-s.last,gapFromPhase=s.lastPhase,before=s.rendered;s.last=at;s.lastPhase=s.phase;const start=performance.now();s.beforeFrame?.();try{return original.call(this,dt);}finally{const cpu=performance.now()-start,k=g.core.stats;s.samples.push({at,cpu,gap,gapFromPhase,phase:s.phase,dt,rendered:s.rendered-before,roadS:g.roadS,audio:g.audio.context?.state??null,calls:k.calls,triangles:k.triangles,programs:k.programs,geometries:k.geometries,textures:k.textures,worldPending:g.worldView?.pending??0});}};
    for(const method of ['save','keepCard']){const fn=g[method];g[method]=function(...args){const at=performance.now();try{return fn.apply(this,args);}finally{s.saveEvents.push({method,at,ms:performance.now()-at,phase:s.phase,shot:args[0]??null});}};}
    try{new PerformanceObserver(list=>{for(const e of list.getEntries())s.longTasks.push({at:e.startTime,ms:e.duration,phase:s.phase});}).observe({type:'longtask',buffered:true});}catch{}
  });
  const phase=async name=>{console.log('PHASE '+name);await page.evaluate(name=>window.__perf.phase=name,name);};
  await page.waitForTimeout(3000);if(process.env.PERF_AUDIO_PROFILE==='1'){report.audioProfile=true;await page.evaluate(()=>{window.__audioCosts=[];const g=window.__rt.game;for(const[o,k]of[[g.audio,'start'],[g,'sounds']]){const fn=o[k];o[k]=function(...args){const at=performance.now();try{return fn.apply(this,args);}finally{const ms=performance.now()-at;if(ms>.1)window.__audioCosts.push({method:k,at,ms});}}}});profile=await page.context().newCDPSession(page);await profile.send('Profiler.enable');await profile.send('Profiler.setSamplingInterval',{interval:250});await profile.send('Profiler.start');profileActive=true;report.audioProfileStartPerf=await page.evaluate(()=>performance.now());}await phase('audio-setup');await page.mouse.click(width/2,height/2);await page.waitForTimeout(250);await page.mouse.click(width/2,height/2);
  await page.waitForFunction(()=>window.__rt.game.audio.context?.state==='running',null,{timeout:10000});
  await page.evaluate(()=>{const g=window.__rt.game;g.params.keep=true;g.saveT=0;});
  report.results.push({action:'audio-running',state:await page.evaluate(()=>window.__rt.game.audio.context.state)});
  if(report.audioProfile){report.audioProfileEndPerf=await page.evaluate(()=>performance.now());const p=await profile.send('Profiler.stop');profileActive=false;fs.writeFileSync(path.join(out,'audio.cpuprofile'),JSON.stringify(p.profile));report.audioCosts=await page.evaluate(()=>window.__audioCosts);}
  await phase('warm-idle');await page.waitForTimeout(3000);
  if(process.env.PERF_AIM==='1'&&report.profile){profile=await page.context().newCDPSession(page);await profile.send('Profiler.enable');await profile.send('Profiler.setSamplingInterval',{interval:500});await profile.send('Profiler.start');profileActive=true;}if(process.env.PERF_AIM==='1'){if(mode!=='garage')throw Error('Aim fixture requires garage');await phase('aim-setup');report.results.push(await aimNativeBattery(page,phase));}
  if(process.env.PERF_GPU_DIAGNOSTIC==='1'){report.gpuQueries=true;report.gpuDiagnosticSetup=await installGpuDiagnostic(page);report.gpuHardwareSamples=[];gpuMonitor=setInterval(()=>execFile('nvidia-smi',['--query-gpu=name,temperature.gpu,utilization.gpu,memory.used,clocks.current.graphics,power.draw,pstate','--format=csv,noheader'],{timeout:1500},(error,stdout)=>report.gpuHardwareSamples.push({at:new Date().toISOString(),error:error?String(error):null,csv:stdout.trim()})),2000);}
  if(process.env.PERF_GPU_DRAW_DIAGNOSTIC==='1'){if(report.gpuQueries)throw Error('Draw/stage query diagnostics must be separate');report.gpuQueries=true;report.gpuDrawSetup=await installGpuDrawDiagnostic(page);}
  if(report.profile&&!profileActive){profile=await page.context().newCDPSession(page);await profile.send('Profiler.enable');await profile.send('Profiler.setSamplingInterval',{interval:500});await profile.send('Profiler.start');profileActive=true;await phase('profiler-settle');await page.waitForTimeout(1000);}
  if(mode==='drive'){
    await phase('drive-setup');
    const initial=await page.evaluate(async()=>{const g=window.__rt.game,v=g.seated;if(!v)throw Error('Road fixture not seated');const{SpineSample}=await import('/src/core/world/spine.ts'),sample=new SpineSample(),projection={s:0,d:0},basis=new Float64Array(9),spine=g.world.spine;spine.project(v.sim.px,v.sim.pz,NaN,projection);const start=projection.s,lane=Math.max(1.2,Math.min(2.2,Math.abs(projection.d)))*(projection.d<0?-1:1);window.__perf.drive={start,end:start,maxSpeed:0,maxOffset:0};v.sim.setParkBrake(false);window.__perf.beforeFrame=()=>{spine.project(v.sim.px,v.sim.pz,projection.s,projection);spine.at(projection.s+14+Math.abs(v.sim.kmh)*.25,sample);const tx=sample.x-Math.sin(sample.phi)*lane,tz=sample.z+Math.cos(sample.phi)*lane;v.sim.basis(basis);let a=Math.atan2(tz-v.sim.pz,tx-v.sim.px)-Math.atan2(basis[2],basis[0]);while(a>Math.PI)a-=2*Math.PI;while(a< -Math.PI)a+=2*Math.PI;const speed=v.sim.kmh;g.scripted={steer:Math.max(-1,Math.min(1,a*2.2)),throttle:Math.max(0,Math.min(1,(80-speed)*.09+.15)),brake:speed>88?.35:0,handbrake:0};const d=window.__perf.drive;d.end=projection.s;d.maxSpeed=Math.max(d.maxSpeed,speed);d.maxOffset=Math.max(d.maxOffset,Math.abs(projection.d));};return{start,running:v.sys.running};});
    report.results.push({action:'scripted-native-loop-road-fixture',...initial});
    if(!initial.running){await page.keyboard.down('KeyK');try{await page.waitForFunction(()=>window.__rt.game.seated.sys.running,null,{timeout:10000});}finally{await page.keyboard.up('KeyK');}}
  }
  const measured=mode==='drive'?'drive-live':'garage-live';await phase(measured);await page.waitForTimeout(duration);
  if(profileActive){const p=await profile.send('Profiler.stop');profileActive=false;fs.writeFileSync(path.join(out,'live.cpuprofile'),JSON.stringify(p.profile));}
  if(process.env.PERF_INTERACTION==='1'){if(process.env.PERF_INTERACTION_PROFILE==='1'){report.interactionProfile=true;profile=await page.context().newCDPSession(page);await profile.send('Profiler.enable');await profile.send('Profiler.setSamplingInterval',{interval:500});await profile.send('Profiler.start');profileActive=true;}if(mode!=='garage')throw Error('Interaction fixture requires garage');const result=await interactionPerfLive(page,phase);report.results.push(result);if(!result.passed)report.interactionFailure=result.failure;if(profileActive){const p=await profile.send('Profiler.stop');profileActive=false;fs.writeFileSync(path.join(out,'interaction.cpuprofile'),JSON.stringify(p.profile));}}
  await phase('save');report.results.push(await page.evaluate(()=>{const g=window.__rt.game;delete window.__perf.beforeFrame;g.scripted=null;const at=performance.now();g.save();return{action:'real-save',ms:performance.now()-at,drive:window.__perf.drive??null,keep:g.params.keep};}));await page.waitForTimeout(1500);
  report.data=await page.evaluate(()=>{const s=window.__perf,g=window.__rt.game;s.active=false;return{samples:s.samples,longTasks:s.longTasks,saveEvents:s.saveEvents,lastError:window.__rt.lastError,storage:Object.keys(localStorage).map(key=>({key,bytes:localStorage.getItem(key)?.length??0,hasJpeg:localStorage.getItem(key)?.includes('data:image/jpeg')??false})),audio:g.audio.context?.state,audioResources:performance.getEntriesByType('resource').filter(x=>x.name.includes('/audio-archive/')||x.name.includes('/audio/modcar/engines/')).map(x=>({url:x.name,duration:x.duration,transferSize:x.transferSize,decodedBodySize:x.decodedBodySize})),quality:{...g.core.quality},flushSubmission:g.core.flushSubmission??null,outlineStats:g.core.frame.outlineBounds?.stats??null,outlineActive:!!g.core.frame.outline,target:g.player.telemetry().target};});
  report.summaries=[...new Set(report.data.samples.map(s=>s.phase))].map(phase=>{const rows=report.data.samples.filter(s=>s.phase===phase),gaps=rows.filter(s=>s.gapFromPhase===phase),elapsed=gaps.reduce((sum,s)=>sum+s.gap,0);return{phase,renderedFrames:rows.reduce((sum,s)=>sum+s.rendered,0),actualRenderedFps:elapsed?gaps.reduce((sum,s)=>sum+s.rendered,0)*1000/elapsed:null,elapsedMs:elapsed,simulationSeconds:rows.reduce((sum,s)=>sum+s.dt,0),cpu:stats(rows.map(s=>s.cpu)),gap:stats(gaps.map(s=>s.gap)),nonRenderedFrames:rows.filter(s=>s.rendered!==1).length};});
  report.data.archive=await page.evaluate(async()=>{const{soundArchive}=await import('/src/game/modcar/soundArchive.ts');return soundArchive()?.debug()??null;});
  report.data.candidates=await page.evaluate(()=>{const g=window.__rt.game;return{uniformCache:g.core.uniformArrayCache?{enabled:g.core.uniformArrayCache.enabled,...g.core.uniformArrayCache.stats}:null,shapeStamp:g.loose.shapeStamp?.stats??null,foleyReference:g.foleyReferenceState??null,foleyPcm:g.foleyPcmState??null,mergeStats:g.loose.mergeStats??null,audioSampleRate:g.audio.context?.sampleRate??null};});
  if(process.env.PERF_WEAR_INVENTORY==='1'){const {wearZeroInventory}=await import('../../loop/optimization-20261128/wear_zero_inventory_20261128.mjs');report.data.wearInventory=await wearZeroInventory(page);} if(report.glInstrumented)report.data.glDiagnostic=await page.evaluate(()=>({groups:[...window.__glDiag.groups.values()],events:window.__glDiag.events}));
  if(report.gpuDiagnosticSetup)report.data.gpuDiagnostic=await page.evaluate(()=>window.__gpuDiag.finish());
  if(report.gpuDrawSetup)report.data.gpuDrawDiagnostic=await page.evaluate(()=>window.__gpuDrawDiag.finish());
  if(report.data.lastError||report.errors.length)throw Error('Game/console errors retained in report');
  if(report.interactionFailure)throw Error('Actual interaction failed: '+report.interactionFailure);
  if(process.env.PERF_CACHE_PARITY==='1'){const result=await uniformCacheParity(page);report.results.push(result);if(!result.passed)throw Error('Uniform cache parity failed');}
  if(process.env.PERF_HEADLIGHT_PARITY==='1'){const result=await uniformCacheParity(page,{headlight:true});report.results.push(result);if(!result.passed)throw Error('Headlight original shader parity failed');}
  if(process.env.PERF_OUTLINE_PARITY==='1'){const result=await outlineParity(page);report.results.push(result);if(!result.passed)throw Error('Outline original shader parity failed');}
  if(process.env.PERF_SAVE_PARITY==='1'){const result=await saveShotParity(page);report.results.push(result);if(!result.bytesExact||!result.pixelsExact)throw Error('Save thumbnail original parity failed');report.results.push(await saveReloadReceipt(page));}
}catch(error){report.failure=String(error);console.error(report.failure);}finally{
  if(gpuMonitor)clearInterval(gpuMonitor);
  if(profileActive)try{const p=await profile.send('Profiler.stop');fs.writeFileSync(path.join(out,'live.cpuprofile'),JSON.stringify(p.profile));}catch{}
  if(page&&!report.data)try{report.partial=await page.evaluate(()=>({perf:window.__perf,lastError:window.__rt?.lastError}));}catch{}
  if(browser)await browser.close();if(server)await server.close();try{report.after=processAudit('after');}catch(e){report.auditFailure=String(e);}
  fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({out,failure:report.failure,concurrentWork:report.concurrentWork,summaries:report.summaries},null,2));
}
if(report.failure)process.exitCode=1;
