// Frozen diagnostic only: the original complete shader vs ROI, never a synthetic FPS test.
export async function outlineParity(page){
  return page.evaluate(async()=>{
    const g=window.__rt.game,r=g.core.renderer,f=g.core.frame,c=g.core.camera,gl=r.getContext(),THREE=await import('/node_modules/three/build/three.module.js');
    if(!f.outlineBounds)throw Error('outlinebounds=1 required for parity gate');
    const material=f.finalMat,shader=material.fragmentShader;
    const condition='if (uOutline > 0.5 && all(greaterThanEqual(vUv, uOutlineRect.xy)) && all(lessThanEqual(vUv, uOutlineRect.zw)))';
    if(shader.split(condition).length!==2)throw Error('Unexpected outline candidate shader source');
    const declaration='      uniform vec4 uOutlineRect;     // conservative exact-zero sample rejection only';
    if(shader.split(declaration).length!==2)throw Error('Unexpected outline rect declaration');
    const original=shader.replace(condition,'if (uOutline > 0.5)').replace(declaration,'');
    const frame=g.frame,oldOutline=f.outline,position=c.position.clone(),quaternion=c.quaternion.clone(),projection=c.projectionMatrix.clone(),inverse=c.projectionMatrixInverse.clone();
    const battery=g.loose.list.find(l=>l.part?.part==='bat_std')??g.loose.list[0];if(!battery)throw Error('No actual loose outline subject');
    g.frame=()=>{};const rows=[];
    const compare=(a,b)=>{let channels=0,max=0;for(let i=0;i<a.length;i++)if(a[i]!==b[i]){channels++;max=Math.max(max,Math.abs(a[i]-b[i]));}return{channels,maxRaw:max,exact:channels===0};};
    const capture=()=>{g.render();const ldr=new Uint8Array(gl.drawingBufferWidth*gl.drawingBufferHeight*4),hdr=new Uint16Array(f.rtScene.width*f.rtScene.height*4),pre=new Uint8Array(f.rtFinal.width*f.rtFinal.height*4),mask=new Uint8Array(f.rtOutline.width*f.rtOutline.height*4);gl.readPixels(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight,gl.RGBA,gl.UNSIGNED_BYTE,ldr);r.readRenderTargetPixels(f.rtScene,0,0,f.rtScene.width,f.rtScene.height,hdr);r.readRenderTargetPixels(f.rtFinal,0,0,f.rtFinal.width,f.rtFinal.height,pre);r.readRenderTargetPixels(f.rtOutline,0,0,f.rtOutline.width,f.rtOutline.height,mask);let maskPixels=0;for(let i=0;i<mask.length;i+=4)if(mask[i])maskPixels++;return{ldr,hdr,pre,mask,maskPixels};};
    const switchShader=text=>{if(material.fragmentShader!==text){material.fragmentShader=text;material.needsUpdate=true;}};
    try{
      battery.obj.updateWorldMatrix(true,true);const box=new THREE.Box3().setFromObject(battery.obj),centre=box.getCenter(new THREE.Vector3()),radius=box.getSize(new THREE.Vector3()).length()/2;
      const meshes=[];battery.obj.traverse(o=>{if(o.isMesh)meshes.push(o);});
      let part=null;g.core.scene.traverse(o=>{if(!part&&o.isMesh&&o.geometry?.getAttribute('aPartId')?.count)part=o;});
      const actual={...g.loose.outlineTarget(battery)};
      const cases=[{name:'battery-centre',...actual,focus:battery.obj},{name:'battery-left-edge',...actual,focus:battery.obj,shift:.97},{name:'battery-right-edge',...actual,focus:battery.obj,shift:-.97},{name:'battery-explicit-meshes',root:battery.obj,meshes},{name:'battery-near-plane',...actual,focus:battery.obj,near:true}];
      if(part)cases.push({name:'actual-merged-part',root:part,partId:part.geometry.getAttribute('aPartId').getX(0)});
      for(const test of cases){
        const actualBox=new THREE.Box3().setFromObject(test.focus??test.root),at=actualBox.getCenter(new THREE.Vector3()),rad=actualBox.getSize(new THREE.Vector3()).length()/2;
        c.position.copy(at).add(new THREE.Vector3(.7,.5,1).normalize().multiplyScalar(test.near?rad*.9:Math.max(.6,rad*3)));c.lookAt(at);c.updateMatrixWorld(true);c.projectionMatrix.copy(projection);c.projectionMatrix.elements[8]+=test.shift??0;c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
        f.outline={root:test.root,...(test.meshes?{meshes:test.meshes}:{}),...(test.partId!==undefined?{partId:test.partId}:{}),...(test.extra?{extra:test.extra}:{})};switchShader(shader);
        // Let the original bounded geometry census finish without charging parity setup to live capacity.
        for(let i=0;i<256;i++){g.render();if(f.outlineBounds.stats.area<1||test.near)break;}
        const candidate=capture(),rect=f.finalMat.uniforms.uOutlineRect.value.toArray(),area=f.outlineBounds.stats.area;
        switchShader(original);const reference=capture();switchShader(shader);
        const row={name:test.name,object:test.root.name,partId:test.partId??null,rect,area,nonempty:candidate.maskPixels>0,maskPixels:candidate.maskPixels,ldr:compare(reference.ldr,candidate.ldr),hdr:compare(reference.hdr,candidate.hdr),preSmaa:compare(reference.pre,candidate.pre),mask:compare(reference.mask,candidate.mask)};
        rows.push(row);
      }
      const error=gl.getError();if(error)throw Error('Outline parity GL error '+error);
      return{action:'outline-original-shader-parity',setupOnly:true,originalReference:'Removed ONLY new ROI condition and declaration; same material identity/full-mask geometry/order/33 sample arithmetic',rows,passed:rows.every(x=>x.nonempty&&x.ldr.exact&&x.hdr.exact&&x.preSmaa.exact&&x.mask.exact),stats:{...f.outlineBounds.stats}};
    }finally{switchShader(shader);f.outline=oldOutline;c.position.copy(position);c.quaternion.copy(quaternion);c.projectionMatrix.copy(projection);c.projectionMatrixInverse.copy(inverse);c.updateMatrixWorld(true);g.frame=frame;}
  });
}
