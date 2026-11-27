// Actual native player target, normal game frames only. Setup is separately labelled.
export async function aimNativeBattery(page,phase=async()=>{}){await phase('aim-relocation');
 const initial=await page.evaluate(()=>{const g=window.__rt.game,l=g.loose.list.find(x=>x.part?.part==='bat_std');if(!l)throw Error('No current native battery');window.__nativeAim={uid:l.uid};g.player.walker.place(l.x+1.2,l.z,Math.PI);g.input.lookYaw=0;g.input.lookPitch=0;return{uid:l.uid,part:l.part.part};});
 await page.waitForTimeout(300);await page.waitForFunction(()=>{const g=window.__rt.game;if(g.worldView?.pending){window.__nativeAim.stable=0;return false;}return (window.__nativeAim.stable=(window.__nativeAim.stable??0)+1)>=6;},null,{timeout:15000,polling:'raf'});await phase('aim-acquisition');
 for(let attempt=0;attempt<8;attempt++){
  await page.evaluate(attempt=>{const g=window.__rt.game,l=g.loose.list.find(x=>x.uid===window.__nativeAim.uid),b=g.loose.snugBoxOf(l),o=g.core.origin;const heights=[.5,.25,.75,.1,.9,.4,.6,.3];l.obj.updateMatrixWorld(true);const p=l.obj.localToWorld(l.obj.position.clone().set((b.minX+b.maxX)/2,b.minY+(b.maxY-b.minY)*heights[attempt],(b.minZ+b.maxZ)/2));const look=g.player.walker.lookAt(p.x+o.x,p.y+o.y,p.z+o.z);g.input.lookYaw=look.yaw;g.input.lookPitch=look.pitch;},attempt);
  await page.waitForTimeout(80);
  const receipt=await page.evaluate(()=>{const g=window.__rt.game,t=g.player.target,l=t?.kind==='loose'?t.loose:t?.kind==='device'?t.device.loose:null,out=g.core.frame.outline;return{expected:window.__nativeAim.uid,actual:l?.uid??null,target:g.player.telemetry().target,outline:out?{root:out.root.name,partId:out.partId??null}:null,stats:g.core.frame.outlineBounds?.stats??null,camera:g.core.camera.position.toArray(),yaw:g.input.lookYaw,pitch:g.input.lookPitch};});
  if(receipt.actual===initial.uid&&receipt.outline)return{action:'actual-native-battery-aim',setupOnly:true,...initial,attempt,receipt};
 }
 throw Error('Failed to acquire actual battery target');
}
