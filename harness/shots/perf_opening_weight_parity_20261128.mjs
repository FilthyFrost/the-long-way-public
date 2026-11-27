// Untimed original-source oracle. All readbacks and compilation are outside clean timing.
export async function openingWeightParity(page) {
  return page.evaluate(async () => {
    const g = window.__rt.game, core = g.core, r = core.renderer, f = core.frame, gl = r.getContext();
    const { originalOpeningWeightShader, openingWeightController } = await import('/src/game/render/openingWeightTable.ts');
    const control = openingWeightController(r);
    const { globals } = await import('/src/game/render/shaderlib.ts');
    if (!control?.enabled || !control.stats.ready) throw Error('Active prepared openingweights1 required');
    const saved = { frame: g.frame, hour: g.env.clock.hourAt(g.time), yaw: g.input.lookYaw, pitch: g.input.lookPitch,
      saveOff: g.saveOff, enabled: core.shadows.enabled, control: control.enabled, focus: core.shadowFocus.clone(),
      leaves: Object.fromEntries(Object.entries(g.garage?.leaf ?? {}).map(([k, v]) => [k, { t: v.t, target: v.target }])), doorMoving: g.garage?.doorMoving, lamps: g.garage?.lampsOn, generator: g.workshop?.gen ? structuredClone(g.workshop.gen) : null };
    const shaders = new Map(), rows = [];
    const collect = () => core.scene.traverse(o => {
      for (const m of Array.isArray(o.material) ? o.material : o.material ? [o.material] : []) {
        if (!shaders.has(m) && m.fragmentShader?.includes('RT_OPENING_WEIGHT_DECL')) {
          const candidate = m.fragmentShader, original = originalOpeningWeightShader(candidate);
          if (candidate === original || original.includes('RT_OPENING_WEIGHT')) throw Error('Exact original shader removal failed');
          shaders.set(m, { candidate, original });
        }
      }
    });
    const toggle = enabled => {
      control.enabled = enabled;
      for (const [m, s] of shaders) {
        const shader = enabled ? s.candidate : s.original;
        if (m.fragmentShader !== shader) { m.fragmentShader = shader; m.needsUpdate = true; }
      }
    };
    const depthTarget = f.rtScene.clone(); depthTarget.depthTexture?.dispose(); depthTarget.depthTexture = null;
    depthTarget.depthBuffer = false; depthTarget.samples = 0; depthTarget.texture.type = 1015;
    const depthMat = new f.finalMat.constructor({ vertexShader: f.finalMat.vertexShader,
      fragmentShader: 'uniform sampler2D tDepth; varying vec2 vUv; void main(){float d=texture2D(tDepth,vUv).r;gl_FragColor=vec4(d,0.,0.,1.);}',
      uniforms: { tDepth: { value: f.rtScene.depthTexture } }, depthTest: false, depthWrite: false, blending: 1 });
    const state = () => ({ time: g.time, uniformTime: globals.uTime.value, look: [g.input.lookYaw, g.input.lookPitch],
      camera: core.camera.matrixWorld.toArray(), projection: core.camera.projectionMatrix.toArray(),
      shadowFocus: core.shadowFocus.toArray(), near: globals.uShadowMat0.value.toArray(), far: globals.uShadowMat1.value.toArray(),
      shadowParams: globals.uShadowParams.value.toArray(), sunDir: globals.uSunDir.value.toArray(), sunColor: globals.uSunColor.value.toArray(),
      weather: globals.uWeather.value.toArray(), weightStats: { ...control.stats }, roomMin: globals.uRoomMin.value.toArray(), roomMax: globals.uRoomMax.value.toArray(), roomOpenL: Array.from(globals.uRoomOpenL.value), roomLampP: Array.from(globals.uRoomLampP.value),
      doorGap: g.garage?.doorGap(), leaves: Object.fromEntries(Object.entries(g.garage?.leaf ?? {}).map(([k, v]) => [k, { t: v.t, target: v.target }])),
      origin: { ...core.origin }, frameListeners: core.frameListeners.length, afterFrame: core.afterFrame.length });
    const capture = () => {
      const before = state(), draw = r.renderBufferDirect, draws = new Map();
      r.renderBufferDirect = function (...args) {
        const m = args[3];
        if (r.getRenderTarget() === f.rtScene && shaders.has(m)) {
          const d = draws.get(m.id) ?? { id: m.id, name: m.name, calls: 0, candidate: m.fragmentShader.includes('RT_OPENING_WEIGHT_DECL') };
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
      g.saveOff = true; g.frame = () => {}; pair('actual-current-day');
      if (globals.uRoomMin.value.w <= 0 || !Array.from(globals.uRoomOpenL.value).some(x => x > 0)) throw Error('Actual room opening lighting is not positive');
      g.input.lookYaw = saved.yaw + .5; await normal(300); pair('actual-side-day');
      if (g.garage) {
        g.garage.toggleDoors(); await normal(900); pair('actual-doors-moving');
        await normal(3100); pair('actual-doors-settled');
      }
      g.env.clock.setHour(22.5,g.time); if(g.garage)g.garage.lampsOn=false; await normal(300); pair('actual-night-room-lamps-off');
      if(g.garage) {
        if(g.workshop?.gen) { g.workshop.gen.tank.fuel={diesel:1}; const {pullCord}=await import('/src/core/modcar/workshop.ts'); pullCord(g.workshop.gen,0); }
        g.garage.lampsOn=true; await normal(650);
        if(!Array.from(globals.uRoomLampP.value).slice(0,32).some((x,i)=>i%4===3&&x>0))throw Error('Actual room lamps remained unpowered');
        pair('actual-powered-room-night');
      }
      g.env.clock.setHour(10,g.time); await normal(300); pair('actual-day-restored');
      if (gl.getError()) throw Error('Opening weight parity GL error');
      return { action: 'opening-weight-original-shader-parity', setupOnly: true, shaderMaterials: shaders.size, rows,
        reference: 'Same material identities/defines/geometry/camera/state. Exact originalOpeningWeightShader removes declarations and call, restores ORIGINAL_WEIGHT_SCALAR; table control disabled for original. Candidate first/hot/restored plus original-first/original-hot retained without warming away mismatches. HDR16/preSMAA/finalLDR/Float32depth exact.',
        coverage: 'Actual positive daytime room openings, side/night, moving/settled garage doors, genuinely powered room lights and day restored. No origin-rebase/context-loss coverage.',
        passed: rows.every(x => x.exact && x.depthNonzeroPixels > 0) && rows.some(x => x.candidate.draws.length > 0 && x.candidate.after.weightStats.draws > x.candidate.before.weightStats.draws) };
    } catch(error) { return { action: 'opening-weight-original-shader-parity', setupOnly: true, rows, passed: false, failure: String(error) }; }
    finally {
      toggle(true); control.enabled = saved.control; core.shadows.enabled = saved.enabled;
      core.shadowFocus.copy(saved.focus); g.input.lookYaw = saved.yaw; g.input.lookPitch = saved.pitch; g.env.clock.setHour(saved.hour,g.time);
      if (g.garage) { for (const [k,v] of Object.entries(saved.leaves)) Object.assign(g.garage.leaf[k],v); g.garage.placeLeaves(); g.garage.doorMoving = saved.doorMoving; g.garage.lampsOn=saved.lamps; }
      if(saved.generator)Object.assign(g.workshop.gen,saved.generator);
      g.saveOff = saved.saveOff; g.frame = saved.frame; depthMat.dispose(); depthTarget.dispose();
    }
  });
}
