// Loading-only preparation using the pinned Three r187 program API. No game stepping or rendering.
import * as THREE from 'three';
type Program = {program: unknown; isReady(): boolean; getUniforms(): unknown; getAttributes(): unknown; diagnostics?: {runnable?: boolean}};
export interface ProgramReceipt {status:'ready'|'failed'|'timeout'|'cancelled'; count:number; enumerated:number; waitMs:number; enumerateMs:number; elapsedMs:number; reason?:string}

/** Call after original synthetic + actual-scene compile submissions and their promises settle.
 * No new GL programs, render calls, debug changes, quality changes, or source scene mutations.
 * Timeout bounds polling; a single native introspection call cannot be preempted.
 */
export async function prepareProgramIntrospection(renderer: THREE.WebGLRenderer, timeoutMs=30000, cancelled=()=>false): Promise<ProgramReceipt> {
  const start=performance.now();
  const result:ProgramReceipt={status:'failed',count:0,enumerated:0,waitMs:0,enumerateMs:0,elapsedMs:0};
  const pause=()=>new Promise<void>(resolve=>setTimeout(resolve,0));
  let lastYield=start;
  try {
    if(THREE.REVISION!=='187')throw Error('Unsupported Three program API revision');
    const raw=renderer.info.programs;
    if(!Array.isArray(raw))throw Error('Missing renderer program inventory');
    const programs=raw.slice() as unknown as Program[];
    result.count=programs.length;
    for(const p of programs)if(!p?.program||typeof p.isReady!=='function'||typeof p.getUniforms!=='function'||typeof p.getAttributes!=='function')throw Error('Unsupported program API shape');
    const handles=programs.map(p=>p.program);
    const stable=()=>{const current=renderer.info.programs as unknown as Program[]|undefined;return !!current&&current.length===programs.length&&programs.every((p,i)=>current.includes(p)&&p.program===handles[i]);};
    const stop=()=>{
      if(cancelled()){result.status='cancelled';return true;}
      if(performance.now()-start>=timeoutMs){result.status='timeout';return true;}
      if(!stable())throw Error('Program inventory changed during loading');
      return false;
    };
    const pending=new Set(programs);
    while(pending.size){
      if(stop())return result;
      for(const p of pending)if(p.isReady())pending.delete(p);
      if(pending.size)await new Promise<void>(resolve=>setTimeout(resolve,10));
    }
    result.waitMs=performance.now()-start;
    for(const p of programs){
      if(stop())return result;
      const at=performance.now();
      try {p.getUniforms();p.getAttributes();}finally{result.enumerateMs+=performance.now()-at;}
      result.enumerated++;
      if(p.diagnostics?.runnable===false)throw Error('Shader diagnostics report a non-runnable program');
      // Give the existing loading card a chance to paint; game loop has not started.
      if(performance.now()-lastYield>=8){await pause();lastYield=performance.now();}
    }
    if(stop())return result;
    result.status='ready';
  } catch(error) {result.status='failed';result.reason=String(error);}
  finally {result.elapsedMs=performance.now()-start;}
  return result;
}

export interface StartupProgramReceipt {status:ProgramReceipt['status']; submitMs:number; elapsedMs:number; programsBefore:number; programsAfter:number; introspection:ProgramReceipt|null; reason?:string}
/** Compile actual initial scene for the actual HDR target, alongside existing synthetic coverage.
 * The target is restored synchronously before any await. This never advances simulation or draws a frame.
 * It does not claim to warm future dynamic objects, shadow variants or Vulkan raster pipelines.
 */
export async function prepareStartupPrograms(renderer:THREE.WebGLRenderer,scene:THREE.Scene,camera:THREE.Camera,target:THREE.WebGLRenderTarget,synthetic:Promise<unknown>,timeoutMs=30000):Promise<StartupProgramReceipt>{
  const start=performance.now();
  const receipt:StartupProgramReceipt={status:'failed',submitMs:0,elapsedMs:0,programsBefore:renderer.info.programs?.length??0,programsAfter:0,introspection:null};
  let timer:ReturnType<typeof setTimeout>|undefined;
  // Observe synthetic rejection even if submission of the actual scene throws before the joint wait.
  const observed=synthetic.then(()=>({ok:true as const}),error=>({ok:false as const,error}));
  try {
    const previous=renderer.getRenderTarget(),face=renderer.getActiveCubeFace(),mip=renderer.getActiveMipmapLevel();
    const viewport=renderer.getViewport(new THREE.Vector4()),scissor=renderer.getScissor(new THREE.Vector4()),scissorTest=renderer.getScissorTest();
    let actual:Promise<unknown>;
    try {renderer.setRenderTarget(target);actual=renderer.compileAsync(scene,camera);}
    finally {renderer.setRenderTarget(previous,face,mip);renderer.setViewport(viewport);renderer.setScissor(scissor);renderer.setScissorTest(scissorTest);receipt.submitMs=performance.now()-start;}
    const remaining=Math.max(0,timeoutMs-(performance.now()-start));
    const finished=await Promise.race([Promise.all([observed,actual]).then(([result])=>{if(!result.ok)throw result.error;return true;}),new Promise<false>(resolve=>{timer=setTimeout(()=>resolve(false),remaining);})]);
    if(!finished){receipt.status='timeout';receipt.reason='Compilation readiness deadline exceeded';return receipt;}
    if(timer!==undefined){clearTimeout(timer);timer=undefined;}
    const introspection=await prepareProgramIntrospection(renderer,Math.max(0,timeoutMs-(performance.now()-start)));
    receipt.introspection=introspection;receipt.status=introspection.status;receipt.reason=introspection.reason;
  }catch(error){receipt.status='failed';receipt.reason=String(error);}
  finally {if(timer!==undefined)clearTimeout(timer);receipt.elapsedMs=performance.now()-start;receipt.programsAfter=renderer.info.programs?.length??0;}
  return receipt;
}
