// Untimed image and real-navigation persistence gates; not a capacity measurement.
export async function saveShotParity(page){
  return page.evaluate(async()=>{
    const g=window.__rt.game,r=g.core.renderer,gl=r.getContext(),frame=g.frame;
    const {SaveShot}=await import('/src/game/modcar/saveShot.ts');
    const shot=new SaveShot();g.frame=()=>{};
    try{
      shot.prepare(gl,gl.drawingBufferWidth,gl.drawingBufferHeight);g.render();
      const canvas=document.createElement('canvas');canvas.width=256;canvas.height=144;const context=canvas.getContext('2d');context.drawImage(r.domElement,0,0,256,144);const original=canvas.toDataURL('image/jpeg',.62);
      const at=performance.now(),pending=shot.capture(gl,gl.drawingBufferWidth,gl.drawingBufferHeight),syncMs=performance.now()-at,candidate=await pending;
      if(!candidate)throw Error('SaveShot returned no snapshot');
      const pixels=async url=>{const bitmap=await createImageBitmap(await(await fetch(url)).blob());const c=new OffscreenCanvas(256,144),ctx=c.getContext('2d');ctx.drawImage(bitmap,0,0);bitmap.close();return ctx.getImageData(0,0,256,144).data;};
      const a=await pixels(original),b=await pixels(candidate);let channels=0,max=0;for(let i=0;i<a.length;i++){const d=Math.abs(a[i]-b[i]);if(d)channels++;max=Math.max(max,d);}
      const hash=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)))).map(x=>x.toString(16).padStart(2,'0')).join('');
      return{action:'save-shot-original-canvas-vs-worker',setupOnly:true,originalBytes:original.length,candidateBytes:candidate.length,bytesExact:original===candidate,pixelChannels:channels,pixelMax:max,pixelsExact:channels===0,syncCaptureMs:syncMs,originalHash:await hash(original),candidateHash:await hash(candidate),native:[gl.drawingBufferWidth,gl.drawingBufferHeight]};
    }finally{shot.dispose();g.frame=frame;}
  });
}
export async function saveReloadReceipt(page){
  const before=await page.evaluate(async()=>{const g=window.__rt.game;await new Promise(resolve=>{const check=()=>g.cardShot?.busy?setTimeout(check,10):resolve();check();});const {activeSlot,slotMeta}=await import('/src/game/modcar/slots.ts');const slot=activeSlot(),key=slot===0?'modcar.save.v1':`modcar.save.v1.s${slot+1}`,raw=localStorage.getItem(key);if(!raw||!slotMeta(slot)?.shot)throw Error('No actual saved game/JPEG to reload');const s=JSON.parse(raw);g.saveOff=true;g.frame=()=>{};return{key,raw,slot,meta:slotMeta(slot),sourceState:{place:s.place,road:s.road,vehicleUids:(s.vehicles??[]).map(x=>x.build.uid)},preserveInspectedRecordDuringNavigation:true};});
  const url=new URL(page.url());for(const key of ['new','kit','start','build','s','view','seed'])url.searchParams.delete(key);
  await page.goto(url.href,{waitUntil:'load'});await page.waitForFunction(()=>window.__rt?.ready===true);
  const after=await page.evaluate(async before=>{const g=window.__rt.game,{slotMeta}=await import('/src/game/modcar/slots.ts');const raw=localStorage.getItem(before.key),meta=slotMeta(before.slot);return{restored:!!g.restore,place:g.place,roadS:g.roadS,vehicleUids:g.vehicles.map(v=>v.build.uid),saveUnchanged:raw===before.raw,jpegUnchanged:meta?.shot===before.meta.shot,lastError:window.__rt.lastError};},before);
  if(!after.restored||!after.saveUnchanged||!after.jpegUnchanged||after.lastError)throw Error('Actual save navigation receipt failed '+JSON.stringify(after));
  return{action:'actual-navigation-restore',setupOnly:true,before:{slot:before.slot,saveBytes:before.raw.length,jpegBytes:before.meta.shot.length,sourceState:before.sourceState},after};
}
