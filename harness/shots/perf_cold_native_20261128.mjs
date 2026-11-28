import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {chromium} from 'playwright-core';
import {beginColdProfile} from './perf_cold_profile_20261128.mjs';
import {originalRepeatDrift} from './perf_original_repeat_20261128.mjs';
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
if(process.env.SHOTS_GPU!=='1'||process.env.PERF_NATIVE_AUTHORIZED!=='1')throw Error('Explicit native GPU authorization required');
const label=(process.env.PERF_LABEL??'shortdiag-cold-original-repeat').replace(/[^a-zA-Z0-9_-]/g,'_'),out=path.join(ROOT,'loop/optimization-20261128',label);fs.mkdirSync(out,{recursive:true});
const report={diagnosticOnly:true,source:ROOT,sourceCommit:execFileSync('git',['rev-parse','HEAD'],{cwd:ROOT,encoding:'utf8'}).trim(),width:2560,height:1440,deviceScaleFactor:1,headless:false,angle:'vulkan',gpuQueries:false,errors:[],failure:null};
fs.writeFileSync(path.join(out,'source.diff'),execFileSync('git',['diff','--','src'],{cwd:ROOT,encoding:'utf8'}));
function audit(phase){const script=`$all=Get-CimInstance Win32_Process; $h=@($all|Where-Object {$_.Name -eq 'node.exe' -and $_.ProcessId -ne ${process.pid} -and $_.CommandLine -and $_.CommandLine.Replace([char]92,[char]47).Contains('harness/shots/')}|Select-Object ProcessId,CommandLine); $cpu=@($all|Where-Object {$_.Name -eq 'node.exe' -and $_.CommandLine -match 'vitest|tsc.js|vite.*build'}|Select-Object ProcessId,CommandLine); $gpu=& nvidia-smi --query-gpu=name,utilization.gpu,memory.used,clocks.current.graphics,power.draw,pstate --format=csv,noheader; @{at=(Get-Date -Format o);harness=$h;cpuJobs=$cpu;gpu=$gpu}|ConvertTo-Json -Depth 4 -Compress`;const result=JSON.parse(execFileSync('powershell',['-NoProfile','-Command',script],{encoding:'utf8',timeout:15000}));fs.writeFileSync(path.join(out,`process-${phase}.json`),JSON.stringify(result,null,2));if((result.harness?.length??0)||(result.cpuJobs?.length??0))throw Error('Concurrent harness/CPU work');return result;}
let server,browser,page,cold;
try{
 report.before=audit('before');server=await createServer({root:ROOT,configLoader:'runner',cacheDir:path.join(ROOT,'node_modules','.vite-perf-native-20261128'),logLevel:'error',server:{host:'127.0.0.1',port:5219,strictPort:false,hmr:false}});await server.listen();
 browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:false,args:['--no-sandbox','--use-angle=vulkan','--ignore-gpu-blocklist','--enable-webgl','--disable-gpu-vsync','--disable-frame-rate-limit','--hide-scrollbars','--autoplay-policy=no-user-gesture-required']});
 page=await browser.newPage({viewport:{width:2560,height:1440},deviceScaleFactor:1});page.setDefaultTimeout(40000);page.on('pageerror',e=>report.errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text());});
 const extra=new URLSearchParams(process.env.PERF_QUERY??'flushsubmit=1&uniformcache=1&foleyloudbank=1&foleypcmbank=1&enginepcmbank=1&audiographprep=1&thumbasync=1&thumbprepare=1&variantmulti=1&loosemergejobs=1&mergeleases=1&mergecapture=1&mergequiet=1');
 for(const key of ['quality','world','time','seed','shot','w','h','width','height','pixelRatio','dpr'])if(extra.has(key))throw Error('Cannot change original quality/startup contract');
 report.url=`http://127.0.0.1:${server.httpServer.address().port}/modcar.html?new=1&kit=j5&time=10&seed=7&world=7&quality=high&menu=0&${extra}`;
 cold=await beginColdProfile(page);const start=Date.now();await page.goto(report.url,{waitUntil:'load'});await page.waitForFunction(()=>window.__coldDiag?.completed,null,{timeout:25000});report.coldWallMs=Date.now()-start;
 const result=await cold.stop();cold=null;fs.writeFileSync(path.join(out,'cold.cpuprofile'),JSON.stringify(result.profile));delete result.profile;report.cold=result;console.log('COLD PROFILE COMPLETE');
 report.native=await page.evaluate(()=>{const g=window.__rt?.game;if(!g)return{missing:true};const r=g.core.renderer,gl=r.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info');return{renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):null,ready:window.__rt.ready,startupResources:g.startupResources??null,programPreparation:window.__rt.programPreparation??null,nonmainPreparation:window.__rt.nonmainPreparation??null,nonmainProxyReceipt:window.__rt.nonmainProxyReceipt??null,crownPreparation:window.__rt.crownPreparation??null,crownContracts:window.__rt.crownContracts??null,quality:{...g.core.quality},pixelRatio:r.getPixelRatio(),drawingBuffer:[gl.drawingBufferWidth,gl.drawingBufferHeight],lastError:window.__rt.lastError};});
 const q=report.native.quality;if(!/vulkan/i.test(report.native.renderer??'')||report.native.pixelRatio!==1||report.native.drawingBuffer?.join(',')!=='2560,1440'||q?.msaa!==4||!q?.smaa||q?.shadowSize!==2048||q?.density!==1||q?.viewScale!==1)throw Error('Native unchanged high-quality contract failed');
 if(!report.native.ready||!report.cold.perfAfter.audit?.firstFrame)throw Error('Cold profile did not capture first real frame');
 if(process.env.PERF_RESOURCE_PARITY==='1'){const {startupResourceParity}=await import('./perf_startup_resource_parity_20261128.mjs');report.resourceParity=await startupResourceParity(page);if(!report.resourceParity.passed)throw Error('Startup exact resource parity failed');}
 if(process.env.PERF_ORIGINAL_REPEAT!=='0'){report.originalRepeat=await originalRepeatDrift(page);console.log('ORIGINAL REPEAT COMPLETE');}
 if(report.errors.length||report.native.lastError)throw Error('Game/console errors retained');
}catch(error){report.failure=String(error);console.error(report.failure);}
finally{if(cold)try{const result=await cold.stop();fs.writeFileSync(path.join(out,'cold.cpuprofile'),JSON.stringify(result.profile));delete result.profile;report.cold=result;}catch(error){report.coldStopFailure=String(error);}if(browser)await browser.close();if(server)await server.close();try{report.after=audit('after');}catch(error){report.auditFailure=String(error);}fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({out,failure:report.failure,coldWallMs:report.coldWallMs}));}
if(report.failure)process.exitCode=1;
