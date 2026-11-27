/** Current-source interaction diagnostics. Owns no browser/server and NEVER ticks the game.
 * Invoke on the garage native page while __perf.active, before its final sample extraction.
 * Fixture/teleport/aim operations are setup phases; measured actions use trusted mouse/keys.
 */
export async function interactionPerfLive(page, phase, { origin = [15, 0], timeout = 12000 } = {}) {
  const result = { action: 'interaction-native-current-source', passed: false, rows: [], failure: null };
  const require = (ok, why) => { if (!ok) throw Error(why); };
  const frames = async n => {
    const before = await page.evaluate(() => window.__perf.samples.length);
    await page.waitForFunction(({before,n}) => window.__perf.samples.length >= before+n, {before,n}, {timeout:3000,polling:'raf'});
  };
  const stable = async () => {
    await page.evaluate(() => { window.__interactionPerf.stable = null; });
    await page.waitForFunction(() => {
      const a=window.__interactionPerf,g=window.__rt.game,w=g.player.walker,p=a.stable,now=performance.now();
      if(g.seated || !p || Math.hypot(w.x-p.x,w.y-p.y,w.z-p.z)>.002 || Math.hypot(w.vx,w.vz)>.01){a.stable={x:w.x,y:w.y,z:w.z,at:now};return false;}
      return now-p.at>120;
    },null,{timeout:4000,polling:'raf'});
  };
  const snap = () => page.evaluate(() => window.__interactionPerf.snapshot());
  const start = async name => { await phase(name); await frames(3); };
  const nativeTap = async () => {
    await page.mouse.down();
    try { await frames(1); } finally { await page.mouse.up(); }
    await frames(2);
  };
  const keyTap = async code => {
    await page.keyboard.down(code);
    try { await frames(1); } finally { await page.keyboard.up(code); }
    await frames(2);
  };
  const settled = async uid => {
    await page.waitForFunction(uid => {const a=window.__interactionPerf,l=a.find(uid);return !!l&&l.resting&&!l.fly&&l.fresh===undefined;},uid,{timeout,polling:'raf'});
    await frames(3);
  };
  const receipt = async (action,name,before,uid) => {
    await frames(3);
    const row=await page.evaluate(({action,name,before,uid})=>{
      const a=window.__interactionPerf,p=window.__perf,s=p.samples.filter(x=>x.phase===name),gaps=s.filter(x=>x.gapFromPhase===name);
      return {action,phase:name,uid,before,after:a.snapshot(),frameSamples:s.length,
        maxCpuMs:s.length?Math.max(...s.map(x=>x.cpu)):null,maxFrameGapMs:gaps.length?Math.max(...gaps.map(x=>x.gap)):null,
        over4_167:gaps.filter(x=>x.gap>1000/240).length,over16_667:gaps.filter(x=>x.gap>1000/60).length,
        events:a.events.filter(x=>x.phase===name),methodCosts:a.costs.filter(x=>x.phase===name),
        outlines:a.outlines.filter(x=>x.phase===name),placementFrames:a.placementFrames.filter(x=>x.phase===name),setupTransitionsExcluded:true};
    },{action,name,before,uid});
    require(row.after.conservation.every(x=>x.count===1),'Fixture UID lost or duplicated: '+JSON.stringify(row.after.conservation));
    result.rows.push(row);
    return row;
  };
  const aim = async (uid,label,{edge=false}={}) => {
    await phase('setup-interaction-aim-'+label);
    await settled(uid);
    await page.evaluate(uid=>{
      const a=window.__interactionPerf,g=window.__rt.game,l=a.find(uid),b=g.loose.snugBoxOf(l);
      if(!l||!b)throw Error('No real loose model to aim');
      const distance=Math.max(1.1,(b.maxX-b.minX)/2+.8);
      g.player.walker.place(l.x+distance,l.z,Math.PI);g.viewMode='cockpit';
    },uid);
    await stable();
    for(let attempt=0;attempt<8;attempt++){
      await page.evaluate(({uid,attempt,edge})=>{
        const a=window.__interactionPerf,g=window.__rt.game,l=a.find(uid),b=g.loose.snugBoxOf(l),o=g.core.origin;
        l.obj.updateMatrixWorld(true);
        const ys=[.5,.25,.75,.15,.9,.4,.6,.3],x=edge?b.maxX*.75:(b.minX+b.maxX)/2;
        const point=l.obj.localToWorld(l.obj.position.clone().set(x,b.minY+(b.maxY-b.minY)*ys[attempt],(b.minZ+b.maxZ)/2));
        point.x+=o.x;point.y+=o.y;point.z+=o.z;
        const look=g.player.walker.lookAt(point.x,point.y,point.z);g.input.lookYaw=look.yaw;g.input.lookPitch=look.pitch;
        a.aims.push({uid,attempt,point:point.toArray(),walker:{x:g.player.walker.x,y:g.player.walker.y,z:g.player.walker.z}});
      },{uid,attempt,edge});
      await frames(3);
      if(await page.evaluate(uid=>window.__interactionPerf.targetUid()===uid,uid))return;
    }
    throw Error('No verified real aim at '+uid+': '+JSON.stringify(await snap()));
  };
  const pickup = async (uid,label,edge=false) => {
    await aim(uid,label,{edge});
    const mode=await page.evaluate(()=>{const g=window.__rt.game,t=g.player.target;if(t.kind==='loose'||(!t.device.holdS&&t.device.word?.zh?.startsWith('拿起')))return 'tap';if(t.device.holdS)return 'primary';return g.player.deviceHasPrimary(t.device,g.player.held)?'secondary':'primary';});
    const before=await snap(),name='interaction-pickup-'+label;await start(name);
    if(mode==='tap')await nativeTap();
    else {
      if(mode==='secondary')await page.keyboard.down('KeyE');else await page.mouse.down();
      try{await page.waitForFunction(uid=>(window.__rt.game.player.held?.item??window.__rt.game.player.held?.inst)?.uid===uid,uid,{timeout:3000,polling:'raf'});}
      finally{if(mode==='secondary')await page.keyboard.up('KeyE');else await page.mouse.up();}
    }
    await page.waitForFunction(uid=>(window.__rt.game.player.held?.item??window.__rt.game.player.held?.inst)?.uid===uid,uid,{timeout:3000,polling:'raf'});
    const row=await receipt('pickup-'+mode,name,before,uid);if(process.env.PERF_HELD_DEPTH_PARITY==='1'&&!result.heldDepthParity){await phase('held-depth-parity-untimed');const {variantParity}=await import('./perf_variant_parity_20261128.mjs');result.heldDepthParity=await variantParity(page,{mode:process.env.PERF_DEPTH_MODE??'depth'});result.heldDepthState=await snap();}return row;
  };
  const place = async (uid,label) => {
    await phase('setup-interaction-place-'+label);
    await stable();
    await page.evaluate(()=>{const g=window.__rt.game;g.input.lookYaw=0;g.input.lookPitch=-.65;});await frames(3);
    const before=await snap(),name='interaction-placement-'+label;await start(name);
    await keyTap('KeyR');
    await page.waitForFunction(()=>window.__rt.game.player.placer?.placing,null,{timeout:3000,polling:'raf'});
    await page.waitForFunction(()=>window.__rt.game.systems.harness('nd-place','aim')?.ok,null,{timeout:4000,polling:'raf'});
    await nativeTap();
    await page.waitForFunction(uid=>!window.__rt.game.player.held&&!!window.__interactionPerf.find(uid),uid,{timeout:4000,polling:'raf'});
    await settled(uid);
    return receipt('R-then-LMB-placement-and-fresh-settle',name,before,uid);
  };
  try {
    await phase('setup-interaction-fixtures');
    await page.mouse.up();for(const k of ['KeyW','KeyA','KeyS','KeyD','KeyQ','KeyE','KeyR','Space'])await page.keyboard.up(k);
    const vp=page.viewportSize();require(vp,'Native viewport required');
    if(!await page.evaluate(()=>window.__rt.game.input.locked)){await page.mouse.click(vp.width/2,vp.height/2);await page.waitForFunction(()=>window.__rt.game.input.locked,null,{timeout:3000});}
    result.fixture=await page.evaluate(async origin=>{
      const g=window.__rt.game,p=window.__perf;
      if(!p?.active||g.audio.context?.state!=='running'||g.seated||g.menu.isOpen)throw Error('Requires active native garage loop, audio and on-foot play');
      if(window.__interactionPerf)throw Error('Interaction helper already installed');
      const {PartThumbs}=await import('/src/game/modcar/thumbs.ts');const {newItem,itemDef}=await import('/src/core/modcar/items.ts');const {newInstance}=await import('/src/core/modcar/build.ts');const {partDef}=await import('/src/core/modcar/parts.ts');
      const a=window.__interactionPerf={uids:[],events:[],costs:[],outlines:[],aims:[],placementFrames:[],savedSlots:g.player.slots.slice(),savedSel:g.player.sel,wrappers:[],originalFrame:g.frame};
      a.uid=l=>(l?.item??l?.part??l?.inst)?.uid;a.find=uid=>g.loose.list.find(l=>a.uid(l)===uid);
      a.targetUid=()=>{const t=g.player.target;return a.uid(t?.kind==='loose'?t.loose:t?.kind==='device'?(t.device.loose??t.device.unit):null)??null;};
      a.snapshot=()=>({at:performance.now(),frame:p.samples.length,target:g.player.telemetry().target,targetUid:a.targetUid(),
        held:g.player.held?{uid:a.uid(g.player.held),kind:g.player.held.kind,id:g.player.held.item?.item??g.player.held.inst?.part}:null,thumbStats:g.icons?.snapshotStats??null,iconCache:g.iconUrl?Array.from(g.iconUrl,([key,url])=>({key,ready:!!url,bytes:url?.length??0})):null,mergeStats:{...g.loose.mergeStats},mergePending:g.loose.mergeJobs?.length??0,pendingOriginalVisibility:(g.loose.mergeJobs??[]).map(j=>j.entries.map(e=>({uid:e.uid,visible:e.object.visible,meshVisible:(()=>{let yes=0,no=0;e.object.traverse(o=>{if(o.isMesh){if(o.visible)yes++;else no++;}});return{yes,no};})()}))),
        placing:!!g.player.placer?.placing,placement:g.systems.harness('nd-place','aim'),
        fixtures:a.uids.map(uid=>{const l=a.find(uid);return l?{uid,looseUid:l.uid,item:l.item?.item??l.part?.part,scale:l.obj.scale.toArray(),visible:l.obj.visible,placementAnimating:g.loose.placementAnimating?.has(l)??false,x:l.x,y:l.y,z:l.z,resting:l.resting,fresh:l.fresh??null,fly:l.fly?{...l.fly}:null,under:a.uid(l.under)??null}:null;}),
        conservation:a.uids.map(uid=>({uid,count:g.loose.list.filter(l=>a.uid(l)===uid).length+g.player.slots.filter(h=>a.uid(h)===uid).length})),
        walker:{x:g.player.walker.x,y:g.player.walker.y,z:g.player.walker.z},locked:g.input.locked});
      for(const [owner,key]of [[g.player,'takeLoose'],[g.player,'throwHeld'],[g.loose,'addItem'],[g.loose,'remove'],[g.loose,'fling'],[g.loose,'tryMerge'],[g.loose,'stepMerge'],[g.loose,'unmerge'],[g.loose,'dropAbove'],[g.heldThing,'set'],[g.heldThing,'fit'],[g.player,'press'],[g,'mouseDown'],[PartThumbs.prototype,'ensure'],[PartThumbs.prototype,'draw'],[PartThumbs.prototype,'shoot'],[HTMLCanvasElement.prototype,'toDataURL']]){
        const original=owner?.[key];if(typeof original!=='function')continue;const wrapper=function(...args){const at=performance.now();try{return original.apply(this,args);}finally{const ms=performance.now()-at;if(!['tryMerge','stepMerge','set','fit'].includes(key)||ms>.1)a.costs.push({method:key,at,ms,phase:p.phase,frame:p.samples.length,canvas:key==='toDataURL'?{width:this.width,height:this.height,type:args[0]??null}:undefined});}};owner[key]=wrapper;a.wrappers.push({owner,key,original,wrapper});
      }
      a.event=e=>a.events.push({type:e.type,button:e.button??null,code:e.code??null,trusted:e.isTrusted,at:performance.now(),phase:p.phase,frame:p.samples.length,targetUid:a.targetUid()});
      for(const name of ['mousedown','mouseup','keydown','keyup'])window.addEventListener(name,a.event,true);
      a.frame=function(...args){try{return a.originalFrame.apply(this,args);}finally{if(p.phase.startsWith('interaction-placement-'))for(const uid of a.uids){const l=a.find(uid);if(l)a.placementFrames.push({phase:p.phase,at:performance.now(),frame:p.samples.length,uid,scale:l.obj.scale.toArray(),visible:l.obj.visible,placementAnimating:g.loose.placementAnimating?.has(l)??false,mergePending:g.loose.mergeJobs?.length??0});}const o=g.core.frame.outline,key=o?String(o.root?.uuid)+':'+String(o.partId):null;if(key!==a.lastOutline||p.phase!==a.lastOutlinePhase){a.outlines.push({phase:p.phase,at:performance.now(),frame:p.samples.length,key,targetUid:a.targetUid()});a.lastOutline=key;a.lastOutlinePhase=p.phase;}}};g.frame=a.frame;
      for(let i=0;i<g.player.slots.length;i++)g.player.slots[i]=null;
      g.player.walker.place(origin[0]+2,origin[1],Math.PI);g.viewMode='cockpit';g.input.lookYaw=Math.PI;g.input.lookPitch=-.4;
      const ids=['nd_mug','junk_camera','junk_barrel','eng_i6'];
      for(let i=0;i<ids.length;i++){const isPart=ids[i]==='eng_i6',it=isPart?newInstance(ids[i]):newItem(ids[i]),x=origin[0],z=origin[1]+i*5;const surface=g.loose.surfaceAt(x,z,1e6);if(!Number.isFinite(surface))throw Error('No fixture ground at '+x+','+z);if(isPart)g.loose.addPart(it,x,surface+1,z);else g.loose.addItem(it,x,surface+1,z);a.uids.push(it.uid);a[ids[i]]=it.uid;}
      await g.loose.settled();
      a.models=a.uids.map(uid=>{const l=a.find(uid);let vertices=0,triangles=0,meshes=0;l.obj.traverse(o=>{if(o.isMesh){meshes++;const p=o.geometry.getAttribute('position');vertices+=p?.count??0;triangles+=(o.geometry.index?.count??p?.count??0)/3;}});return{uid,item:l.item?.item??l.part?.part,kind:l.item?'item':'part',mass:l.item?itemDef(l.item.item).mass:partDef(l.part.part).mass,meshes,vertices,triangles};});
      a.heavy=a.models.filter(x=>x.item==='eng_i6'||x.item==='junk_camera').sort((x,y)=>y.vertices-x.vertices)[0].uid;
      return{uids:a.uids,models:a.models,highVertexUid:a.heavy,origin,setupOnly:true};
    },origin);
    for(const uid of result.fixture.uids)await settled(uid);await stable();
    const ids=await page.evaluate(()=>{const a=window.__interactionPerf;return{small:a.nd_mug,high:a.heavy,camera:a.junk_camera,table:a.junk_barrel};});
    for(const [kind,uid]of [['small',ids.small],['camera',ids.camera],['high-vertex',ids.high]])for(let cycle=0;cycle<2;cycle++){await pickup(uid,kind+'-'+cycle);await place(uid,kind+'-'+cycle);}
    await pickup(ids.small,'throw');
    await phase('setup-interaction-throw');await page.evaluate(()=>{const g=window.__rt.game;g.input.lookYaw=0;g.input.lookPitch=-.12;});await frames(3);
    let before=await snap(),name='interaction-charged-throw';await start(name);
    await page.keyboard.down('KeyQ');try{await page.waitForTimeout(450);}finally{await page.keyboard.up('KeyQ');}
    await page.waitForFunction(uid=>!!window.__interactionPerf.find(uid)?.fly,ids.small,{timeout:2000,polling:'raf'});
    result.throwLaunch=await snap();await settled(ids.small);await receipt('Q-charged-throw-through-physical-settle',name,before,ids.small);
    // Construct only the initial stack in SETUP; the support removal and falling run through real input/frames.
    await phase('setup-interaction-stack');
    await page.evaluate(({small,table})=>{const g=window.__rt.game,a=window.__interactionPerf,l=a.find(small),support=a.find(table),b=g.loose.snugBoxOf(support);g.loose.drop(l);l.x=support.x;l.z=support.z;l.y=support.y+b.maxY+.45;l.vy=0;},ids);
    await settled(ids.small);
    require(await page.evaluate(({small,table})=>window.__interactionPerf.find(small)?.under===window.__interactionPerf.find(table),ids),'Fixture failed to establish actual stack support');
    const supportRow=await pickup(ids.table,'stack-support',true);
    before=supportRow.before;name=supportRow.phase;await settled(ids.small);
    await receipt('support-removal-and-dependent-physical-fall',name,before,ids.table);
    require(await page.evaluate(uid=>!window.__interactionPerf.find(uid)?.under,ids.small),'Stack kept stale removed support');
    if(result.heldDepthParity&&!result.heldDepthParity.passed)throw Error('Held-overlay production depth parity failed after actual pickup; all action receipts retained');result.passed=true;result.coverage={firstAndRepeatPickup:true,firstAndRepeatPlacement:true,chargedThrow:true,supportRemoval:true,normalFramesOnly:true,highVertexModels:result.fixture.models,scope:'Diagnostic scripted fixtures with real input; not sustained capacity or all-world acceptance'};
  } catch(error) { result.failure=String(error);try{result.failureState=await snap();}catch{} }
  finally {
    await phase('setup-interaction-cleanup');
    await page.mouse.up();for(const k of ['KeyQ','KeyE','KeyR'])await page.keyboard.up(k);
    try{result.audit=await page.evaluate(()=>{const g=window.__rt.game,a=window.__interactionPerf;if(!a)return null;
      const audit={events:a.events,aims:a.aims,outlines:a.outlines,costs:a.costs,final:a.snapshot()};
      if(g.frame===a.frame)g.frame=a.originalFrame;for(const w of a.wrappers)if(w.owner[w.key]===w.wrapper)w.owner[w.key]=w.original;
      for(const name of ['mousedown','mouseup','keydown','keyup'])window.removeEventListener(name,a.event,true);
      if(g.player.placer?.placing)g.player.placer.toggle();
      for(const l of [...g.loose.list])if(a.uids.includes(a.uid(l)))g.loose.remove(l);
      g.player.slots.splice(0,g.player.slots.length,...a.savedSlots);g.player.sel=a.savedSel;return audit;
    });}catch(e){result.cleanupFailure=String(e);result.passed=false;}
  }
  return result;
}
