// Untimed reference readback ONLY. Timed gameplay never calls this oracle.
export async function thumbnailParity(page,{opening=false}={}){
 return page.evaluate(async opening=>{
  const g=window.__rt.game,{PartThumbs}=await import('/src/game/modcar/thumbs.ts');
  const originalOpening=opening?(await import('/src/game/render/openingWeightTable.ts')).originalOpeningWeightShader:null;
  const thumbs=new PartThumbs(),frame=g.frame,rows=[];g.frame=()=>{};
  const originalShoot=thumbs.shoot;let reference=null,drawReceipt=null,shaderReference=null,shaderRestored=null,shaderMaterials=0;
  thumbs.shoot=function(renderer,...args){
   const render=renderer.render;
   renderer.render=function(...renderArgs){const result=render.apply(this,renderArgs);reference=this.domElement.toDataURL('image/png');drawReceipt={width:this.domElement.width,height:this.domElement.height,pixelRatio:this.getPixelRatio(),calls:this.info.render.calls,triangles:this.info.render.triangles};
    if(opening){const states=new Map();renderArgs[0].traverse(o=>{for(const m of Array.isArray(o.material)?o.material:o.material?[o.material]:[])if(m.fragmentShader?.includes('RT_OPENING_WEIGHT_DECL')&&!states.has(m)){if(m.uniforms.uOpeningWeightEnabled.value!==0)throw Error('Foreign thumbnail context sees active main table');states.set(m,m.fragmentShader);}});shaderMaterials=states.size;drawReceipt.materialTypes=[...new Set((()=>{const out=[];renderArgs[0].traverse(o=>{for(const m of Array.isArray(o.material)?o.material:o.material?[o.material]:[])out.push(m.type);});return out;})())];if(!shaderMaterials){shaderReference=reference;shaderRestored=reference;}else{try{for(const[m,source]of states){m.fragmentShader=originalOpening(source);m.needsUpdate=true;}render.apply(this,renderArgs);shaderReference=this.domElement.toDataURL('image/png');}finally{for(const[m,source]of states){m.fragmentShader=source;m.needsUpdate=true;}}render.apply(this,renderArgs);shaderRestored=this.domElement.toDataURL('image/png');}}
    return result;};
   try{return originalShoot.call(this,renderer,...args);}finally{renderer.render=render;}
  };
  const decode=async url=>{const response=await fetch(url),blob=await response.blob(),image=await createImageBitmap(blob);try{const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(image,0,0);return{width:image.width,height:image.height,data:ctx.getImageData(0,0,image.width,image.height).data,bytes:blob.size};}finally{image.close();}};
  const cases=[{id:'nd_mug'},{id:'junk_camera'},{id:'junk_barrel'},{id:'eng_i6',kind:'part'},{id:'nd_flashlight'},{id:'nd_mug',paint:0xc02030,paint2:0x2050c0},{id:'junk_camera',paint:0x60b030,paint2:0xc0a020}];
  try{
   for(let i=0;i<cases.length;i++){
    const c=cases[i],obj=await g.devModel({kind:c.kind??'item',id:c.id});if(!obj)throw Error('Missing actual thumbnail model '+c.id);
    reference=null;drawReceipt=null;shaderReference=null;shaderRestored=null;shaderMaterials=0;
    const candidate=await new Promise((resolve,reject)=>{const timeout=setTimeout(()=>reject(Error('Thumbnail completion timed out: '+c.id)),20000);thumbs.request('parity:'+i,async()=>obj,url=>{clearTimeout(timeout);resolve(url);},c.paint,c.paint2);thumbs.pump();});
    if(!candidate||!reference)throw Error('Missing candidate/reference PNG '+c.id);
    const a=await decode(reference),b=await decode(candidate);if(a.width!==176||a.height!==132||b.width!==a.width||b.height!==a.height)throw Error('Thumbnail dimensions changed');
    let channels=0,max=0,transparent=0,partialAlpha=0,opaque=0;for(let k=0;k<a.data.length;k++){if(a.data[k]!==b.data[k]){channels++;max=Math.max(max,Math.abs(a.data[k]-b.data[k]));}if(k%4===3){if(a.data[k]===0)transparent++;else if(a.data[k]===255)opaque++;else partialAlpha++;}}
    let originalShader=null;if(opening){const original=await decode(shaderReference),restored=await decode(shaderRestored);let firstChannels=0,restoredChannels=0,maxByte=0;for(let k=0;k<a.data.length;k++){if(a.data[k]!==original.data[k])firstChannels++;if(restored.data[k]!==original.data[k])restoredChannels++;maxByte=Math.max(maxByte,Math.abs(a.data[k]-original.data[k]),Math.abs(restored.data[k]-original.data[k]));}originalShader={affected:shaderMaterials>0,materials:shaderMaterials,firstChannels,restoredChannels,maxByte,encodedFirstExact:reference===shaderReference,encodedRestoredExact:shaderRestored===shaderReference,exact:firstChannels===0&&restoredChannels===0};}
    rows.push({...c,draw:drawReceipt,originalShader,exact:channels===0,differentChannels:channels,maxByteDifference:max,transparent,partialAlpha,opaque,referenceBytes:a.bytes,candidateBytes:b.bytes,encodedBytesExact:reference===candidate});
   }
   return{action:'actual-thumbnail-original-PNG-pixel-parity',setupOnly:true,reference:opening?'Same actual thumbnail scene/material IDs: first candidate, exact originalOpeningWeightShader, restored candidate; all outside-main-context enable uniforms must be0. Async PNG compared with first browser PNG; shader pixels and restoration separately exact.':'Original browser canvas.toDataURL(image/png), immediately after the SAME actual PartThumbs renderer draw, before candidate encoder captures. No second render/material/model/camera approximation. Synchronous oracle is excluded from all timed interaction runs.',rows,passed:rows.every(x=>x.exact&&(!opening||x.originalShader?.exact))&&rows.some(x=>x.partialAlpha>0),stats:thumbs.snapshotStats??thumbs.png?.stats??null};
  }catch(error){return{action:'actual-thumbnail-original-PNG-pixel-parity',setupOnly:true,rows,passed:false,failure:String(error)};}
  finally{thumbs.shoot=originalShoot;thumbs.dispose?.();g.frame=frame;}
 },opening);
}
