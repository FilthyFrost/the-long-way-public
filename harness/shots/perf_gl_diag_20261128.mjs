// Diagnostic instrumentation only. Never use these timings/FPS as clean capacity.
export async function installGlDiagnostic(page){
 await page.addInitScript(()=>{
  const names=new WeakMap(),groups=new Map(),events=[];window.__glDiag={groups,events};
  const proto=WebGL2RenderingContext.prototype,loc=proto.getUniformLocation;
  proto.getUniformLocation=function(program,name){const v=loc.call(this,program,name);if(v)names.set(v,name);return v;};
  for(const name of ['uniform3fv','uniform4fv','uniform3f','uniform4f','uniformMatrix4fv','drawElements','drawArrays','drawElementsInstanced','drawArraysInstanced','bufferData','bufferSubData','texImage2D','texSubImage2D','getProgramParameter','getShaderParameter','compileShader','linkProgram','bindVertexArray','flush']){
   const original=proto[name];if(typeof original!=='function')continue;
   proto[name]=function(...args){const perf=window.__perf;if(!perf?.active)return original.apply(this,args);const at=performance.now();try{return original.apply(this,args);}finally{const ms=performance.now()-at,uniform=name.startsWith('uniform')?names.get(args[0])??'?':null,length=name.endsWith('fv')?(args[name==='uniformMatrix4fv'?2:1]?.length??null):null,key=JSON.stringify([perf.phase,name,uniform,length]);let g=groups.get(key);if(!g){g={phase:perf.phase,name,uniform,length,calls:0,ms:0,max:0,over1:0};groups.set(key,g);}g.calls++;g.ms+=ms;g.max=Math.max(g.max,ms);if(ms>1)g.over1++;if(ms>.5&&events.length<5000)events.push({at,ms,name,uniform,length,phase:perf.phase});}};
  }
 });
}
