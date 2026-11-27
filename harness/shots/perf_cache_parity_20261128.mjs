// Untimed native cache/reference gate. Normal frames prepare actual lamp states; captures freeze time.
export async function uniformCacheParity(page){
 return page.evaluate(async()=>{
  const g=window.__rt.game,core=g.core,r=core.renderer,f=core.frame,gl=r.getContext(),cache=core.uniformArrayCache;
  if(!cache||typeof cache.enabled!=='boolean')throw Error('Reversible uniformcache=1 required');
  const {globals}=await import('/src/game/render/shaderlib.ts'),{newItem}=await import('/src/core/modcar/items.ts'),{appState}=await import('/src/core/v3/appliances/appliances.ts');
  const frame=g.frame,enabled=cache.enabled,oldHour=g.env.clock.hourAt(g.time),oldGarage=g.garage?.lampsOn,v=g.seated??g.focus,oldLight=v?.sys.lights,oldSaveOff=g.saveOff;
  const fixtures=[],rows=[];g.saveOff=true;
  const pause=()=>{g.frame=()=>{};};
  const normal=async(ms=200)=>{g.frame=frame;await new Promise(done=>setTimeout(done,ms));pause();};
  const diff=(a,b)=>{let channels=0,maxRaw=0;for(let i=0;i<a.length;i++)if(a[i]!==b[i]){channels++;maxRaw=Math.max(maxRaw,Math.abs(a[i]-b[i]));}return{channels,maxRaw,exact:channels===0};};
  const capture=()=>{g.render();const ldr=new Uint8Array(gl.drawingBufferWidth*gl.drawingBufferHeight*4),hdr=new Uint16Array(f.rtScene.width*f.rtScene.height*4),pre=new Uint8Array(f.rtFinal.width*f.rtFinal.height*4);gl.readPixels(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight,gl.RGBA,gl.UNSIGNED_BYTE,ldr);r.readRenderTargetPixels(f.rtScene,0,0,f.rtScene.width,f.rtScene.height,hdr);r.readRenderTargetPixels(f.rtFinal,0,0,f.rtFinal.width,f.rtFinal.height,pre);return{ldr,hdr,pre};};
  const receipt=()=>({roomLampP:Array.from(globals.uRoomLampP.value),roomLampC:Array.from(globals.uRoomLampC.value),localP:Array.from(globals.uLocalLampP.value),localC:Array.from(globals.uLocalLampC.value),head:globals.uHeadColor.value.toArray(),origin:{...core.origin},stats:{...cache.stats},calls:core.stats.calls,triangles:core.stats.triangles});
  const pair=name=>{
   const before={...cache.stats},first=capture(),hot=capture(),state=receipt();cache.enabled=false;const native=capture();cache.enabled=true;const refreshed=capture();
   const compare=x=>({ldr:diff(native.ldr,x.ldr),hdr:diff(native.hdr,x.hdr),preSmaa:diff(native.pre,x.pre)});
   const row={name,state,first:compare(first),hot:compare(hot),refreshed:compare(refreshed),skipsDuringCandidate:state.stats.skipped-before.skipped};row.exact=[row.first,row.hot,row.refreshed].every(x=>x.ldr.exact&&x.hdr.exact&&x.preSmaa.exact);rows.push(row);
  };
  try{
   cache.enabled=true;pause();pair('actual-current-scene');
   // Real current-game lamp instances, not proxy materials. Their ordinary lateUpdate fills local arrays.
   g.frame=frame;const w=g.seated?{x:g.seated.sim.px,z:g.seated.sim.pz}:g.player.walker;
   for(const[id,dx]of [['junk_lamp',1.5],['junk_solar_lamp',2.5]]){const it=newItem(id),x=w.x+dx,z=w.z+1,surface=g.loose.surfaceAt(x,z,1e6);appState(it).on=false;g.loose.addItem(it,x,surface+.4,z);fixtures.push(it.uid);}
   await g.loose.settled();await normal(650);
   const items=()=>fixtures.map(uid=>g.loose.list.find(l=>l.item?.uid===uid));
   if(items().some(x=>!x))throw Error('Actual lamp fixture missing');
   g.env.clock.setHour(22.5,g.time);if(g.garage)g.garage.lampsOn=false;if(v)v.sys.lights='off';await normal(300);pair('night-room-local-head-off');
   for(const l of items())appState(l.item).on=true;await normal(450);
   if(!Array.from(globals.uLocalLampP.value).some((x,i)=>i%4===3&&x>0))throw Error('Actual portable lamps did not fill local light arrays');
   pair('actual-portable-lamps-night-on');
   if(g.garage)g.garage.lampsOn=true;await normal(300);pair('actual-room-lamps-on');
   if(v&&v.sys.hasPart('headlight')&&v.sys.hasPart('battery')){v.sys.lights='low';await normal(200);if(!globals.uHeadColor.value.toArray().some(x=>x>0))throw Error('Low-beam fixture remained dark');pair('actual-car-low-beam');v.sys.lights='high';await normal(200);if(!globals.uHeadColor.value.toArray().some(x=>x>0))throw Error('High-beam fixture remained dark');pair('actual-car-high-beam');}
   // Adversarial in-place array mutation: cache must detect contents, not only typed-array identity.
   const savedP=globals.uLocalLampP.value.slice(),savedC=globals.uLocalLampC.value.slice();
   globals.uLocalLampP.value[0]+=.125;globals.uLocalLampC.value[0]*=.731;pair('in-place-local-array-mutation');
   globals.uLocalLampP.value.set(savedP);globals.uLocalLampC.value.set(savedC);pair('in-place-local-array-restore');
   for(const l of items())appState(l.item).on=false;await normal(450);pair('actual-portable-lamps-off-again');
   const error=gl.getError();if(error)throw Error('Cache parity GL error '+error);
   return{action:'uniform-cache-native-reference-parity',setupOnly:true,reference:'Same material/program/geometry/state: cache.enabled=false calls original native setters; first/hot/re-enabled frames compared.',rows,passed:rows.every(x=>x.exact)&&rows.some(x=>x.skipsDuringCandidate>0),fixtures,coverage:'Actual room and portable lamps plus vehicle light states and mutable-array invalidation. Does not claim origin-rebase/context-loss coverage.'};
  }catch(error){return{action:'uniform-cache-native-reference-parity',setupOnly:true,passed:false,failure:String(error),rows,fixtures,state:receipt()};}
  finally{g.frame=frame;g.env.clock.setHour(oldHour,g.time);if(g.garage)g.garage.lampsOn=oldGarage;if(v)v.sys.lights=oldLight;for(const l of [...g.loose.list])if(fixtures.includes(l.item?.uid))g.loose.remove(l);g.saveOff=oldSaveOff;cache.enabled=enabled;}
 });
}
