// Untimed original-source oracle. All readbacks and compilation are outside clean timing.
export async function patternParity(page) {
  return page.evaluate(async () => {
    const g = window.__rt.game, core = g.core, r = core.renderer, f = core.frame, gl = r.getContext();
    const { carPatternController, registerCarPatternLiteral } = await import('/src/game/render/carPatternLiteral.ts'); const {CarLook}=await import('/src/game/render/carMaterials.ts'); const THREE=await import('/node_modules/three/build/three.module.js');
    const control = carPatternController(r);
    const { globals } = await import('/src/game/render/shaderlib.ts');
    if (!control?.enabled) throw Error('Active patternliteral1 required');
    const saved = { frame: g.frame, hour: g.env.clock.hourAt(g.time), yaw: g.input.lookYaw, pitch: g.input.lookPitch,
      saveOff: g.saveOff, enabled: core.shadows.enabled, control: control.enabled, focus: core.shadowFocus.clone(),
      leaves: Object.fromEntries(Object.entries(g.garage?.leaf ?? {}).map(([k, v]) => [k, { t: v.t, target: v.target }])), doorMoving: g.garage?.doorMoving, lamps: g.garage?.lampsOn, generator: g.workshop?.gen ? structuredClone(g.workshop.gen) : null };
    const shaders = new Map(), rows = [], fixtures=[], looks=[];
    let source=null;
    core.scene.traverse(o=>{ if(!source&&o.isMesh&&!o.isSkinnedMesh&&!o.isInstancedMesh&&o.geometry?.getAttribute('normal')&&o.geometry.getAttribute('uv')&&o.material?.uniforms?.uPattern&&o.material.defines?.RT_MATTE!==undefined)source=o; });
    if(!source)throw Error('No actual car MATTE mesh with normals/UV');
    const sourceReceipt={name:source.name,geometryId:source.geometry.id,vertices:source.geometry.getAttribute('position').count};
    const geometry=source.geometry.clone();geometry.computeBoundingBox();const center=geometry.boundingBox.getCenter(new THREE.Vector3()),size=geometry.boundingBox.getSize(new THREE.Vector3());
    geometry.translate(-center.x,-center.y,-center.z);geometry.scale(...Array(3).fill(.55/Math.max(size.x,size.y,size.z)));geometry.clearGroups();geometry.setAttribute('aMaskUv',geometry.getAttribute('uv'));
    const tex=new THREE.DataTexture(new Uint8Array([180,90,55,180,80,120,90,220,100,65,190,150,140,150,100,200]),2,2);tex.needsUpdate=true;
    const recipes=['trim','fabric','leather','wood','rubber','rust','plastic_int','lining'];
    for(let i=0;i<8;i++){
      const look=new CarLook({dirt:.45,rust:.25,wear:.6,crust:.2});looks.push(look);
      look.setCabin(new THREE.Box3(new THREE.Vector3(-10000,-10000,-10000),new THREE.Vector3(10000,10000,10000)));look.setCabinLamp(new THREE.Color(.25,.17,.09));
      let m=look.material(recipes[i],{ao:false,vpaint:false,vwear:false,vpart:false,vmask:true});
      if(i===0){const original=m;m=original.clone();m.uniforms={...original.uniforms,uPattern:{value:0}};if(!registerCarPatternLiteral(m))throw Error('Pattern0 registration failed');}
      if(m.uniforms.uPattern.value!==i)throw Error('Recipe pattern mismatch '+i);
      const mesh=source.clone(false);mesh.geometry=geometry;mesh.material=m;mesh.castShadow=false;mesh.receiveShadow=source.receiveShadow;mesh.frustumCulled=false;mesh.onBeforeRender=()=>{};mesh.onAfterRender=()=>{};
      mesh.position.set((i%4-1.5)*.7,(i<4?.45:-.45),-2.6).applyQuaternion(core.camera.quaternion).add(core.camera.position);mesh.quaternion.copy(core.camera.quaternion);mesh.scale.setScalar(1);mesh.updateMatrix();core.scene.add(mesh);fixtures.push(mesh);shaders.set(m,{});
    }
    const collect=()=>{};
    const toggle=enabled=>{control.enabled=enabled;};
    const depthTarget = f.rtScene.clone(); depthTarget.depthTexture?.dispose(); depthTarget.depthTexture = null;
    depthTarget.depthBuffer = false; depthTarget.samples = 0; depthTarget.texture.type = 1015;
    const depthMat = new f.finalMat.constructor({ vertexShader: f.finalMat.vertexShader,
      fragmentShader: 'uniform sampler2D tDepth; varying vec2 vUv; void main(){float d=texture2D(tDepth,vUv).r;gl_FragColor=vec4(d,0.,0.,1.);}',
      uniforms: { tDepth: { value: f.rtScene.depthTexture } }, depthTest: false, depthWrite: false, blending: 1 });
    const state = () => ({ time: g.time, uniformTime: globals.uTime.value, look: [g.input.lookYaw, g.input.lookPitch],
      camera: core.camera.matrixWorld.toArray(), projection: core.camera.projectionMatrix.toArray(),
      shadowFocus: core.shadowFocus.toArray(), near: globals.uShadowMat0.value.toArray(), far: globals.uShadowMat1.value.toArray(),
      shadowParams: globals.uShadowParams.value.toArray(), sunDir: globals.uSunDir.value.toArray(), sunColor: globals.uSunColor.value.toArray(),
      weather: globals.uWeather.value.toArray(), patternStats: { ...control.stats, patterns:[...control.stats.patterns] }, programs:r.info.programs.length, roomMin: globals.uRoomMin.value.toArray(), roomMax: globals.uRoomMax.value.toArray(), roomOpenL: Array.from(globals.uRoomOpenL.value), roomLampP: Array.from(globals.uRoomLampP.value),
      doorGap: g.garage?.doorGap(), leaves: Object.fromEntries(Object.entries(g.garage?.leaf ?? {}).map(([k, v]) => [k, { t: v.t, target: v.target }])),
      origin: { ...core.origin }, frameListeners: core.frameListeners.length, afterFrame: core.afterFrame.length });
    const capture = () => {
      const before = state(), draw = r.renderBufferDirect, draws = new Map();
      r.renderBufferDirect = function (...args) {
        const m = args[3];
        if (r.getRenderTarget() === f.rtScene && shaders.has(m)) {
          const d = draws.get(m.id) ?? { id: m.id, name: m.name, calls: 0, pattern:m.uniforms.uPattern.value,enabled:control.enabled };
          d.calls++; draws.set(m.id, d);
        }
        return draw.apply(this, args);
      };
      try { g.render(); } finally { r.renderBufferDirect = draw; }
      const after = state(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
      const ldr = new Uint8Array(w*h*4), hdr = new Uint16Array(w*h*4), pre = new Uint8Array(w*h*4), depth = new Float32Array(w*h*4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, ldr);
      r.readRenderTargetPixels(f.rtScene, 0, 0, w, h, hdr); r.readRenderTargetPixels(f.rtFinal, 0, 0, w, h, pre);
      const target = r.getRenderTarget(), quad = f.quad.material;
      try { f.pass(depthMat, depthTarget); r.readRenderTargetPixels(depthTarget, 0, 0, w, h, depth); }
      finally { f.quad.material = quad; r.setRenderTarget(target); }
      const bits = new Uint32Array(depth.buffer), depthBits = new Uint32Array(w*h); let nonzero = 0;
      for (let i=0; i<depthBits.length; i++) { depthBits[i] = bits[i*4]; if (depth[i*4] !== 0) nonzero++; }
      return { ldr, hdr, pre, depth: depthBits, before, after, draws: [...draws.values()], nonzero };
    };
    const diff = (a, b, channelsPerPixel = 4) => {
      let channels = 0, maxRaw = 0; const examples = [];
      for (let i=0; i<a.length; i++) if (a[i] !== b[i]) {
        channels++; maxRaw = Math.max(maxRaw, Math.abs(a[i]-b[i]));
        if (examples.length < 12) { const pixel = Math.floor(i/channelsPerPixel); examples.push({ x: pixel%gl.drawingBufferWidth, y: Math.floor(pixel/gl.drawingBufferWidth), channel: i%channelsPerPixel, candidate: a[i], reference: b[i] }); }
      }
      return { channels, maxRaw, exact: channels === 0, examples };
    };
    const compare = (a,b) => ({ hdr: diff(a.hdr,b.hdr), preSmaa: diff(a.pre,b.pre), ldr: diff(a.ldr,b.ldr), depthBits: diff(a.depth,b.depth,1) });
    const pair = name => {
      collect(); if (!shaders.size) throw Error('No actual opening-weight shader materials');
      const first = capture(), hot = capture(); toggle(false);
      const originalFirst = capture(), originalHot = capture(); toggle(true); const restored = capture();
      const row = { name, candidate: { before: first.before, after: first.after, hot: hot.after, draws: first.draws },
        original: { before: originalFirst.before, first: originalFirst.after, hot: originalHot.after, draws: originalFirst.draws },
        first: compare(first,originalHot), hot: compare(hot,originalHot), restored: compare(restored,originalHot),
        candidateRepeat: compare(first,hot), originalRepeat: compare(originalFirst,originalHot), depthNonzeroPixels: first.nonzero };
      row.exact = [row.first,row.hot,row.restored,row.originalRepeat].every(v => Object.values(v).every(d => d.exact));
      rows.push(row);
    };
    const normal = async ms => { g.frame = saved.frame; await new Promise(done => setTimeout(done,ms)); g.frame = () => {}; };
    try {
      g.saveOff = true; g.frame = () => {};pair('actual-geometry-all8-day-positivewear-cabin');
      const firstDeltas=rows[0].candidate.after.patternStats.patterns.map((v,i)=>v-rows[0].candidate.before.patternStats.patterns[i]);
      if(firstDeltas.some(x=>x<=0))throw Error('Missing actual candidate pattern draw');
      const visibleWitness=[];const full=capture();for(let i=0;i<fixtures.length;i++){fixtures[i].visible=false;const absent=capture();fixtures[i].visible=true;const pixels=diff(full.hdr,absent.hdr).channels;visibleWitness.push({pattern:i,changedHdrChannels:pixels});if(!pixels)throw Error('Pattern fixture not visibly contributing '+i);}
      for(const look of looks){look.setGrime({texture:tex,size:2});look.setGrimeWet(.7);}pair('actual-mask-shader-all8-wet');
      g.env.clock.setHour(22.5,g.time);await normal(300);pair('night-cabin-mask-wet');
      const mutated=fixtures[6].material;mutated.uniforms.uPattern.value=2;
      const fallbackBefore=control.stats.fallbacks;pair('live-pattern-uniform-mutation-fallback');
      if(control.stats.fallbacks<=fallbackBefore)throw Error('No fallback on pattern mutation');mutated.uniforms.uPattern.value=6;pair('pattern-restored');
      if(gl.getError())throw Error('Pattern parity GL error');
      return {action:'pattern-literal-actual-geometry-oracle',setupOnly:true,sourceReceipt,firstDeltas,visibleWitness,rows,
        reference:'Exact original scene materials bypass controller; same geometry/material IDs/uniforms. First/hot/restored + unchanged original repeat HDR16/preSMAA/LDR/Float32depth exact.',
        coverage:'Controlled diagnostic using existing actual car geometry scaled into eight visible slots and actual CarLook recipes. Pattern0 registered clone. UV alias mask fixture exercises actual RT_MASK shader, not player cleaning operation. Positive wear, cabin lamp, wet mask, night and live uniform mutation/fallback. Fixtures removed before clean timing.',
        passed:rows.every(x=>x.exact&&x.depthNonzeroPixels>0)};
    } catch(error) { return { action: 'pattern-literal-actual-geometry-oracle', setupOnly: true, rows, passed: false, failure: String(error) }; }
    finally {
      for(const mesh of fixtures)core.scene.remove(mesh);for(const look of looks)look.dispose();fixtures[0]?.material.dispose();geometry.dispose();tex.dispose();
      toggle(true); control.enabled = saved.control; core.shadows.enabled = saved.enabled;
      core.shadowFocus.copy(saved.focus); g.input.lookYaw = saved.yaw; g.input.lookPitch = saved.pitch; g.env.clock.setHour(saved.hour,g.time);
      if (g.garage) { for (const [k,v] of Object.entries(saved.leaves)) Object.assign(g.garage.leaf[k],v); g.garage.placeLeaves(); g.garage.doorMoving = saved.doorMoving; g.garage.lampsOn=saved.lamps; }
      if(saved.generator)Object.assign(g.workshop.gen,saved.generator);
      g.saveOff = saved.saveOff; g.frame = saved.frame; depthMat.dispose(); depthTarget.dispose();
    }
  });
}
