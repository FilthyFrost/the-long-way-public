/** Native operation fixture; owns no browser/server and never advances the game itself.
 * Use on a disposable garage page with the existing active __perf recorder.
 * Setup changes are labeled separately. No captures/readbacks occur in action windows.
 * UNRUN staging: real-input target acquisition and assertions still need native validation.
 */
export async function worldOperationsPerfLive(page, phase, { vehicleIndex=0, mount='door_FL', cycles=2, timeout=8000 }={}) {
  const result={action:'world-operations-native',passed:false,rows:[],setup:[],failure:null,errors:[],
    coverage:{cases:['door-open','door-close','part-remove','part-mount','coolant-draw','coolant-pour'],cycles,
      nativeValidated:false,normalFramesOnly:true,capturesInTimedWindows:false,
      coldScope:'first-observed action after separately labeled fixture/aim setup; not untouched navigation-cold asset use',
      scope:'One current garage vehicle and radiator; no container, paint, driving or all-world claim'}};
  const need=(value,message)=>{if(!value)throw Error(message);};
  const error=e=>result.errors.push({kind:'pageerror',message:String(e)});
  const consoleError=m=>{if(m.type()==='error')result.errors.push({kind:'console',message:m.text()});};
  page.on('pageerror',error);page.on('console',consoleError);
  const frameWait=async n=>{
    const start=await page.evaluate(()=>window.__perf.samples.length);
    await page.waitForFunction(({start,n})=>window.__perf.samples.length>=start+n,{start,n},{timeout,polling:'raf'});
  };
  const snapshot=()=>page.evaluate(()=>window.__worldOperations.snapshot());
  const setup=async(name,work)=>{
    await phase('setup-world-'+name);
    const at=await page.evaluate(()=>performance.now());
    const data=await work();await frameWait(3);
    result.setup.push({name,at,end:await page.evaluate(()=>performance.now()),data:data??null,excludedFromActions:true});
    return data;
  };
  const tap=async()=>{await page.mouse.down();try{await frameWait(1);}finally{await page.mouse.up();}await frameWait(2);};
  const holdUntil=async(key,predicate,arg)=>{
    if(key==='mouse')await page.mouse.down();else await page.keyboard.down(key);
    try{await page.waitForFunction(predicate,arg,{timeout,polling:'raf'});}finally{if(key==='mouse')await page.mouse.up();else await page.keyboard.up(key);}
    await frameWait(2);
  };
  const stable=async()=>{
    await page.evaluate(()=>{window.__worldOperations.stable=null;});
    await page.waitForFunction(()=>{
      const a=window.__worldOperations,w=window.__rt.game.player.walker,p=a.stable,now=performance.now();
      if(!p||Math.hypot(w.x-p.x,w.y-p.y,w.z-p.z)>.002||Math.hypot(w.vx,w.vz)>.01){a.stable={x:w.x,y:w.y,z:w.z,at:now};return false;}
      return now-p.at>120;
    },null,{timeout,polling:'raf'});
  };
  // Direct geometry-based fixture aim follows entry.ts, but replaces all synthetic ticks with normal frames.
  const aim=async(kind,label)=>setup('aim-'+label,async()=>{
    for(const distance of [1.15,1.4,1.7]){
      const available=await page.evaluate(({kind,distance})=>{
        const a=window.__worldOperations,g=window.__rt.game,v=a.vehicle,P=g.core.camera.position.constructor;
        let point,angle;
        v.view.model.updateMatrixWorld(true);
        if(kind==='water'){
          point=new P();const normal=new P();if(!v.view.fillerMouth('water',point,normal))return false;
          angle=Math.hypot(normal.x,normal.z)<.3?Math.atan2(point.z+g.core.origin.z-v.sim.pz,point.x+g.core.origin.x-v.sim.px):Math.atan2(normal.z,normal.x);
        }else{
          const node=v.view.mountNode(a.mount);if(!node)return false;node.updateWorldMatrix(true,false);
          const ghost=g.player.held?.kind==='part'?g.player.ghosts.centerOf(v.build.uid+':'+a.mount+':'):null;
          point=ghost?.clone()??v.view.panelBox(a.mount)?.getCenter(new P())??node.getWorldPosition(new P());
          const definition=v.view.frame.mounts.find(m=>m.id===a.mount),b=new Float64Array(9);v.sim.basis(b);
          const side=definition?.side||-1;angle=Math.atan2(b[8]*side,b[6]*side);
        }
        point.add(new P(g.core.origin.x,g.core.origin.y,g.core.origin.z));
        a.aimPoint=point.toArray();g.player.walker.place(point.x+Math.cos(angle)*distance,point.z+Math.sin(angle)*distance,0,0);
        g.viewMode='cockpit';return true;
      },{kind,distance});
      need(available,'Missing actual aim geometry for '+kind);await stable();
      for(const [dx,dy]of [[0,0],[0,.08],[0,-.08],[.1,0],[-.1,0],[.2,.1],[-.2,.1],[0,.2],[0,-.2]]){
        await page.evaluate(({dx,dy})=>{
          const a=window.__worldOperations,g=window.__rt.game,p=a.aimPoint,w=g.player.walker;
          const heading=w.lookAt(...p).yaw;
          const look=w.lookAt(p[0]-Math.sin(heading)*dx,p[1]+dy,p[2]+Math.cos(heading)*dx);g.input.lookYaw=look.yaw;g.input.lookPitch=look.pitch;
        },{dx,dy});
        await frameWait(3);
        if(await page.evaluate(kind=>{const a=window.__worldOperations,t=window.__rt.game.player.target;return t?.v===a.vehicle&&(kind==='water'?t.kind==='filler'&&t.liquid==='water'&&t.open:(t.kind==='part'||t.kind==='ghost')&&t.mount.id===a.mount);},kind))return{kind,distance,offset:[dx,dy],target:(await snapshot()).target};
      }
    }
    throw Error('No verified real '+kind+' aim: '+JSON.stringify(await snapshot()));
  });
  const action=async(name,cycle,perform,verify)=>{
    const label='world-'+name+'-'+cycle;const before=await snapshot();
    await phase(label);const start=await page.evaluate(label=>{performance.mark(label+':start');return performance.now();},label);
    let failure=null;
    try{await perform();await frameWait(5);}catch(e){failure=String(e);}
    const end=await page.evaluate(label=>{performance.mark(label+':end');return performance.now();},label);
    await phase('setup-world-receipt-'+name+'-'+cycle);
    // Allow pending observer deliveries outside the measured interval.
    await frameWait(2);
    const after=await snapshot();
    if(!failure)try{verify(before,after);need(after.partConservation.count===1,'Part UID missing or duplicated');need(after.locked,'Pointer lock lost');}catch(e){failure=String(e);}
    const metrics=await page.evaluate(({label,start,end})=>{
      const p=window.__perf,a=window.__worldOperations;
      const samples=p.samples.filter(s=>s.phase===label&&s.at>=start&&s.at<=end);
      const inner=samples.filter(s=>s.gapFromPhase===label);
      const summarize=values=>{const v=values.filter(Number.isFinite).sort((a,b)=>a-b);return{n:v.length,p50:v.length?v[Math.ceil(v.length*.5)-1]:null,p95:v.length?v[Math.ceil(v.length*.95)-1]:null,p99:v.length?v[Math.ceil(v.length*.99)-1]:null,max:v.length?v.at(-1):null,over4_167:v.filter(x=>x>1000/240).length,over16_667:v.filter(x=>x>1000/60).length};};
      return{samples,cpuMs:summarize(samples.map(s=>s.cpu)),frameGapMs:summarize(inner.map(s=>s.gap)),
        boundaryGaps:samples.filter(s=>s.gapFromPhase!==label),longTasks:p.longTasks.filter(t=>t.at<end&&t.at+t.ms>start),
        events:a.events.filter(e=>e.at>=start&&e.at<=end),renderedFrames:samples.reduce((n,s)=>n+s.rendered,0)};
    },{label,start,end});
    if(!failure&&(!metrics.samples.length||!metrics.events.some(e=>e.trusted)))failure='No normal frame or trusted input evidence';
    const row={name,cycle,firstObserved:cycle===0,phase:label,start,end,before,after,...metrics,passed:!failure,failure};
    result.rows.push(row);if(failure)throw Error(name+': '+failure);return row;
  };
  try{
    need(Number.isInteger(cycles)&&cycles>=1&&cycles<=3,'Cycles must be 1..3');
    await phase('setup-world-preconditions');await page.bringToFront();await page.mouse.up();await page.keyboard.up('KeyE');
    await setup('complete-stock-vehicle',async()=>page.evaluate(async({mount})=>{const g=window.__rt.game;const suitable=v=>v.build.parts[mount]&&v.build.parts.radiator&&(v.build.parts.radiator.fluids.coolantL??0)>=.5;if(g.vehicles.some(suitable))return{created:false};const {stockBuild}=await import('/src/core/modcar/build.ts');const v=g.addVehicle(stockBuild('sedan',{fuel:.3}),15,0,0);await v.view.ready;return{created:true,canonicalFactory:'stockBuild + ModGame.addVehicle',vehicleUid:v.build.uid,frame:v.build.frame,setupOnly:true};},{mount}));
    await setup('vehicle-physical-settle',async()=>{await page.waitForFunction(mount=>window.__rt.game.vehicles.some(v=>v.build.parts[mount]&&v.build.parts.radiator&&!v.sys.running&&Math.abs(v.sim.kmh)<=.1),mount,{timeout:12000,polling:'raf'});});    result.fixture=await page.evaluate(({vehicleIndex,mount})=>{
      const g=window.__rt?.game,p=window.__perf;
      if(!g||!p?.active||g.params.shot||!g.input.locked||g.audio.context?.state!=='running'||g.seated||g.menu.isOpen)throw Error('Requires active normal garage loop, audio, pointer lock, on foot, no menu');
      if(window.__worldOperations)throw Error('World fixture already exists; use a fresh page');
      let vehicle=g.vehicles[vehicleIndex];const suitable=v=>!!v?.build.parts[mount]&&v.view.hasPanel(mount)&&!!v.build.parts.radiator&&!v.sys.running&&v.sys.coolantC<=100&&Math.abs(v.sim.kmh)<=.1&&(v.build.parts.radiator.fluids.coolantL??0)>=.5;if(!suitable(vehicle))vehicle=g.vehicles.find(suitable);if(!vehicle)throw Error('No existing suitable door/radiator vehicle: '+JSON.stringify(g.vehicles.map((v,i)=>({i,frame:v.build.frame,door:!!v.build.parts[mount],panel:v.view.hasPanel(mount),radiator:!!v.build.parts.radiator,coolant:v.build.parts.radiator?.fluids.coolantL,running:v.sys.running,speedKmh:v.sim.kmh,coolantC:v.sys.coolantC}))));vehicleIndex=g.vehicles.indexOf(vehicle);const part=vehicle.build.parts[mount];
      if(!part||!vehicle.view.hasPanel(mount)||!vehicle.build.parts.radiator)throw Error('Requires mounted functional door and radiator');
      if(vehicle.sys.running||vehicle.sys.coolantC>100||Math.abs(vehicle.sim.kmh)>.1)throw Error('Requires parked engine-off vehicle with non-boiling coolant for conservation');
      if(vehicle.view.panelOpen(mount)>.05)throw Error('Begin with closed fixture door');
      if((vehicle.build.parts.radiator.fluids.coolantL??0)<.5)throw Error('Radiator needs at least .5 L');
      const a=window.__worldOperations={vehicle,mount,partUid:part.uid,savedSlots:g.player.slots.slice(),savedSel:g.player.sel,
        savedHoodOpen:vehicle.view.panelOpen('hood'),events:[],stable:null,tool:null};
      a.uid=h=>h?.inst?.uid??h?.part?.uid??h?.item?.uid??h?.tool?.uid??null;
      a.snapshot=()=>{const t=g.player.target,partNow=vehicle.build.parts[mount];return{at:performance.now(),target:g.player.telemetry().target,
        targetKind:t?.kind??null,targetVehicle:t?.v?.build.uid??null,targetMount:t?.mount?.id??null,
        vehicleUid:vehicle.build.uid,frame:vehicle.build.frame,mount,partUid:partNow?.uid??null,doorAmount:vehicle.view.panelOpen(mount),
        held:{kind:g.player.held?.kind??null,uid:a.uid(g.player.held),tool:g.player.held?.tool?.kind??null,litres:g.player.held?.tool?.litres??null},
        coolantL:vehicle.build.parts.radiator?.fluids.coolantL??null,coolantC:vehicle.sys.coolantC,engineRunning:vehicle.sys.running,speedKmh:vehicle.sim.kmh,pourOut:g.player.pourOut,
        bottleUid:a.tool?.uid??null,bottleL:a.tool?.litres??null,flow:g.player.flow?{dir:g.player.flow.dir,liquid:g.player.flow.liquid,moved:g.player.flow.moved}:null,
        partConservation:{uid:a.partUid,count:g.vehicles.reduce((n,v)=>n+Object.values(v.build.parts).filter(x=>x?.uid===a.partUid).length,0)+g.loose.list.filter(l=>a.uid(l)===a.partUid).length+g.player.slots.filter(h=>a.uid(h)===a.partUid).length},
        viewState:{mergedGroup:vehicle.view.merged?.group?.id??null,mergedGeometry:vehicle.view.merged?.group?.children?.map(o=>o.geometry?.id??null)??[],merging:!!vehicle.view.merging,mergeDirty:vehicle.view.mergeDirty,shapeDirty:vehicle.view.shapeDirty,settling:vehicle.view.settling?.length??null},locked:g.input.locked,walker:{x:g.player.walker.x,y:g.player.walker.y,z:g.player.walker.z}};};
      a.event=e=>a.events.push({type:e.type,button:e.button??null,code:e.code??null,deltaY:e.deltaY??null,trusted:e.isTrusted,at:performance.now(),phase:p.phase});
      for(const name of ['mousedown','mouseup','keydown','keyup','wheel'])window.addEventListener(name,a.event,true);
      g.player.slots.fill(null);
      return{vehicleIndex,vehicleUid:vehicle.build.uid,frame:vehicle.build.frame,mount,partUid:part.uid,setupOnly:true,
        modifications:'Saved hotbar removed for fixture; original door is detached/remounted; radiator liquid drawn and returned; hood opened during coolant setup; page must be discarded after run'};
    },{vehicleIndex,mount});
    await frameWait(5);
    for(let cycle=0;cycle<cycles;cycle++){
      await aim('door','door-open-'+cycle);
      await action('door-open',cycle,async()=>{await tap();await page.waitForFunction(()=>{const a=window.__worldOperations;return a.vehicle.view.panelOpen(a.mount)>.9;},null,{timeout,polling:'raf'});},(b,a)=>need(b.doorAmount<.1&&a.doorAmount>.9,'Door did not visibly open'));
      await aim('door','door-close-'+cycle);
      await action('door-close',cycle,async()=>{await tap();await page.waitForFunction(()=>{const a=window.__worldOperations;return a.vehicle.view.panelOpen(a.mount)<.05;},null,{timeout,polling:'raf'});},(b,a)=>need(b.doorAmount>.9&&a.doorAmount<.05,'Door did not visibly close'));
      await aim('door','part-remove-'+cycle);
      await action('part-remove',cycle,()=>holdUntil('KeyE',()=>{const a=window.__worldOperations;return window.__rt.game.player.held?.inst?.uid===a.partUid&&!a.vehicle.build.parts[a.mount];}),
        (b,a)=>need(b.partUid===result.fixture.partUid&&a.partUid===null&&a.held.uid===result.fixture.partUid,'Original door UID not detached into hands'));
      await aim('door','part-mount-'+cycle);
      need((await snapshot()).targetKind==='ghost','Must acquire actual compatible ghost before mounting');
      await action('part-mount',cycle,()=>holdUntil('mouse',()=>{const a=window.__worldOperations;return a.vehicle.build.parts[a.mount]?.uid===a.partUid&&!window.__rt.game.player.held;}),
        (b,a)=>need(b.held.uid===result.fixture.partUid&&a.partUid===result.fixture.partUid&&!a.held.uid,'Original door UID not remounted'));
    }
    await setup('coolant-bottle-and-hood',async()=>page.evaluate(async()=>{
      const a=window.__worldOperations,g=window.__rt.game,{newTool}=await import('/src/core/modcar/tools.ts');
      a.tool=newTool('bottle',{litres:0});g.player.receive({kind:'tool',tool:a.tool});a.vehicle.view.setPanelOpen('hood',true);
      return{toolUid:a.tool.uid,litres:0,hoodOpenedByFixture:true};
    }));
    await page.waitForFunction(()=>window.__worldOperations.vehicle.view.panelOpen('hood')>.9,null,{timeout,polling:'raf'});
    await aim('water','coolant');
    for(let cycle=0;cycle<cycles;cycle++){
      if(!(await snapshot()).pourOut)await setup('coolant-direction-out-'+cycle,async()=>{await page.mouse.wheel(0,100);await frameWait(3);need((await snapshot()).pourOut,'Wheel did not select coolant extraction');});
      const start=(await snapshot()).bottleL;
      await action('coolant-draw',cycle,()=>holdUntil('mouse',start=>window.__worldOperations.tool.litres>=start+.2,start),(b,a)=>{
        const gained=a.bottleL-b.bottleL,lost=b.coolantL-a.coolantL;need(gained>=.19&&lost>0,'No actual coolant extraction');need(Math.abs(gained-lost)<1e-6,'Coolant quantity not conserved');need(a.held.uid===a.bottleUid,'Bottle UID changed');
      });
      await action('coolant-pour',cycle,async()=>{
        await page.mouse.wheel(0,100);await frameWait(3);need(!(await snapshot()).pourOut,'Wheel did not select coolant pouring');
        await holdUntil('mouse',()=>window.__worldOperations.tool.litres<=.001);
      },(b,a)=>{const used=b.bottleL-a.bottleL,gained=a.coolantL-b.coolantL;need(used>=.19&&gained>0,'No actual coolant pouring');need(Math.abs(used-gained)<1e-6,'Coolant quantity not conserved');need(a.held.uid===a.bottleUid,'Bottle UID changed');});
    }
    need(result.errors.length===0,'Browser errors retained in result');
    result.passed=true;result.coverage.nativeValidated=true;
  }catch(e){result.failure=String(e);try{result.failureState=await snapshot();}catch{}}
  finally{
    try{await phase('setup-world-cleanup');await page.mouse.up();await page.keyboard.up('KeyE');
      result.cleanup=await page.evaluate(()=>{
        const a=window.__worldOperations,g=window.__rt?.game;if(!a||!g)return{installed:false};
        const final=a.snapshot();for(const name of ['mousedown','mouseup','keydown','keyup','wheel'])window.removeEventListener(name,a.event,true);
        // Preserve failed-operation evidence: never erase a detached original part to restore the hotbar.
        const canRestore=final.partUid===a.partUid&&final.partConservation.count===1;
        if(canRestore){g.player.slots.splice(0,g.player.slots.length,...a.savedSlots);g.player.sel=a.savedSel;a.vehicle.view.setPanelOpen('hood',a.savedHoodOpen>.5);}
        return{installed:true,restoredHotbar:canRestore,final,events:a.events,discardPage:true,worldRollback:false};
      });
      if(result.cleanup?.installed&&!result.cleanup.restoredHotbar){result.passed=false;result.cleanupFailure='Original part still detached; preserved fixture state, discard this page';}
    }catch(e){result.cleanupFailure=String(e);result.passed=false;}
    page.off('pageerror',error);page.off('console',consoleError);
  }
  return result;
}
