// Explicitly altered-picture diagnostic. Never an optimization or acceptance result.
export async function opaqueShaderCost(page, phase, {family='car', duration=8000}={}) {
  if(!['car','garage'].includes(family))throw Error('Unknown opaque diagnostic family');
  const setup=await page.evaluate(async family=>{
    const {ExactDepthPrepass}=await import('/src/game/render/exactDepthPrepass.ts');
    const g=window.__rt.game,r=g.core.renderer,f=g.core.frame,gl=r.getContext(),ext=gl.getExtension('EXT_disjoint_timer_query_webgl2');
    if(!ext)throw Error('GPU timer extension unavailable');
    const certificate=new ExactDepthPrepass(true);
    if(typeof certificate.family!=='function')throw Error('Pinned depth certificate API changed');
    const cache=new Map(),rows=[],pending=[],phaseDraws={},programs=[],wrappers=[];
    const d=window.__opaqueCost={enabled:false,sampling:false,phase:'install',rows,phaseDraws,programs,disjoint:0,skipped:0};
    let frame=0,closed=false;
    const drain=()=>{if(gl.getParameter(ext.GPU_DISJOINT_EXT)){d.disjoint++;for(const p of pending)gl.deleteQuery(p.q);pending.length=0;return;}while(pending.length&&gl.getQueryParameter(pending[0].q,gl.QUERY_RESULT_AVAILABLE)){const p=pending.shift();rows.push({...p,q:undefined,gpuMs:gl.getQueryParameter(p.q,gl.QUERY_RESULT)/1e6,readyAt:performance.now(),lagFrames:frame-p.frame});gl.deleteQuery(p.q);}};
    const direct=r.renderBufferDirect;
    function draw(...args){
      const m=args[3],o=args[4],isMain=args[1]===g.core.scene&&r.getRenderTarget()===f.rtScene;
      if(!isMain||!certificate.accepts(o)||(certificate.family(m)===3)!==(family==='car'))return direct.apply(this,args);
      const stat=phaseDraws[d.phase]??={eligible:0,replaced:0,triangles:0,geometryIds:[],materialIds:[]};stat.eligible++;
      const state=[m.version,m.vertexShader,m.fragmentShader,m.side,m.depthFunc,m.depthTest,m.depthWrite,m.polygonOffset,m.polygonOffsetFactor,m.polygonOffsetUnits,m.colorWrite,m.vertexColors,m.fog,m.lights,m.precision,m.glslVersion,m.blending,m.blendSrc,m.blendDst,m.blendEquation,m.premultipliedAlpha,m.opacity,m.toneMapped,JSON.stringify(m.defines),JSON.stringify(m.extensions)];let rec=cache.get(m);
      if(!rec||state.some((v,i)=>!Object.is(v,rec.state[i]))){rec?.candidate.dispose();const template=Object.create(m);template.uniforms={};template.userData={};const candidate=new m.constructor().copy(template);candidate.fragmentShader='void main(){gl_FragColor=vec4(0.25,0.25,0.25,1.0);}';candidate.uniforms=m.uniforms;rec={candidate,state};cache.set(m,rec);}
      const geometry=args[2];
      if(!stat.geometryIds.includes(geometry.id))stat.geometryIds.push(geometry.id);
      if(!stat.materialIds.includes(m.id))stat.materialIds.push(m.id);
      if(d.enabled){rec.candidate.uniforms=m.uniforms;rec.candidate.defaultAttributeValues=m.defaultAttributeValues;rec.candidate.uniformsNeedUpdate=m.uniformsNeedUpdate;args[3]=rec.candidate;stat.replaced++;}
      const before=r.info.render.triangles;try{return direct.apply(this,args);}finally{stat.triangles+=r.info.render.triangles-before;if(d.enabled)m.uniformsNeedUpdate=rec.candidate.uniformsNeedUpdate;}
    }
    // renderBufferDirect signature is camera, scene, geometry, material, object, group.
    r.renderBufferDirect=draw;wrappers.push(()=>{if(r.renderBufferDirect===draw)r.renderBufferDirect=direct;});
    const originalRender=r.render;
    function render(scene,camera){
      if(scene!==g.core.scene||r.getRenderTarget()!==f.rtScene)return originalRender.apply(this,arguments);
      frame++;
      if(!d.sampling||frame%23!==0||pending.length>128)return originalRender.apply(this,arguments);
      if(gl.getQuery(gl.TIME_ELAPSED_EXT??ext.TIME_ELAPSED_EXT,gl.CURRENT_QUERY)){d.skipped++;return originalRender.apply(this,arguments);}
      const q=gl.createQuery(),at=performance.now(),before={calls:r.info.render.calls,triangles:r.info.render.triangles};gl.beginQuery(ext.TIME_ELAPSED_EXT,q);
      try{return originalRender.apply(this,arguments);}finally{gl.endQuery(ext.TIME_ELAPSED_EXT);pending.push({q,phase:d.phase,frame,at,cpuMs:performance.now()-at,calls:r.info.render.calls-before.calls,triangles:r.info.render.triangles-before.triangles});}
    }
    r.render=render;wrappers.push(()=>{if(r.render===render)r.render=originalRender;});
    const timer=setInterval(drain,100);
    d.set=(name,enabled,sampling)=>{d.phase=name;d.enabled=enabled;d.sampling=sampling;programs.push({phase:name,at:performance.now(),count:r.info.programs.length});};
    d.finish=()=>{if(closed)return;closed=true;d.enabled=false;d.sampling=false;clearInterval(timer);drain();for(const restore of wrappers.reverse())restore();for(const rec of cache.values())rec.candidate.dispose();certificate.dispose();const unready=pending.length;for(const p of pending)gl.deleteQuery(p.q);pending.length=0;return{diagnosticOnly:true,visuallyAltered:true,acceptanceBlocked:true,family,source:'Actual production ExactDepthPrepass certificate',limitation:'Shader-work upper bound: unused vertex varyings may be link-eliminated; downstream post input changes. Not pure fragment ALU cost or acceptance FPS.',rows,phaseDraws,programs,disjoint:d.disjoint,skipped:d.skipped,pendingAtClose:unready,restored:true};};
    return{diagnosticOnly:true,family,queryStride:23};
  },family);
  let result;
  try {
    for(const [name,enabled,sampling,ms] of [['original-before',false,true,duration],['cheap-warm',true,false,2500],['cheap',true,true,duration],['restored-settle',false,false,1000],['original-after',false,true,duration]]){
      await phase('opaque-'+name+'-diagnostic');await page.evaluate(({name,enabled,sampling})=>window.__opaqueCost.set(name,enabled,sampling),{name,enabled,sampling});await page.waitForTimeout(ms);
    }
    await page.evaluate(()=>window.__opaqueCost.set('drain',false,false));await page.waitForTimeout(500);
  } finally {result=await page.evaluate(()=>window.__opaqueCost.finish());}
  return{action:'opaque-shader-work-upper-bound',setup,...result};
}
