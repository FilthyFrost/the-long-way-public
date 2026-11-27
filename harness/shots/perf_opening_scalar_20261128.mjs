// Untimed exhaustive Float32 oracle against the actual production GPU table.
export async function openingScalarParity(page) {
  return page.evaluate(async () => {
    const { openingWeightController, ORIGINAL_WEIGHT_SCALAR, WEIGHT_BASE, WEIGHT_COUNT } = await import('/src/game/render/openingWeightTable.ts');
    const g = window.__rt.game, r = g.core.renderer, f = g.core.frame, gl = r.getContext(), control = openingWeightController(r);
    if (!control?.stats.ready || control.target.width !== 1024 || control.target.height !== 1024) throw Error('Actual production opening table not ready');
    const target = f.rtScene.clone(); target.depthTexture?.dispose(); target.depthTexture = null; target.depthBuffer = false; target.samples = 0; target.texture.type = 1015; target.texture.colorSpace = ''; target.setSize(1024,1024);
    const material = new f.finalMat.constructor({
      vertexShader: f.finalMat.vertexShader, depthTest: false, depthWrite: false, blending: 0, toneMapped: false,
      uniforms: { tActualTable: { value: control.target.texture } },
      fragmentShader: `uniform highp sampler2D tActualTable;
float originalWeight(float x) {
${ORIGINAL_WEIGHT_SCALAR}
  return ts;
}
void main() {
  ivec2 pixel = ivec2(gl_FragCoord.xy);
  uint index = uint(pixel.y) * 1024u + uint(pixel.x);
  float x = uintBitsToFloat(0x3f700000u + index);
  vec2 table = texelFetch(tActualTable, pixel, 0).rg;
  gl_FragColor = vec4(originalWeight(x), originalWeight(-x), table.r, table.g);
}`
    });
    const saved = { frame: g.frame, target: r.getRenderTarget(), quad: f.quad.material, face: r.getActiveCubeFace(), mip: r.getActiveMipmapLevel() };
    const output = new Float32Array(WEIGHT_COUNT*4), differences = []; let positiveDifferent=0, negativeDifferent=0, invalid=0, maxAbs=0;
    try {
      g.frame=()=>{}; f.pass(material,target); r.readRenderTargetPixels(target,0,0,1024,1024,output);
      const bits=new Uint32Array(output.buffer);
      for(let i=0;i<WEIGHT_COUNT;i++) for(let sign=0;sign<2;sign++) {
        const at=i*4+sign, reference=output[at], actual=output[at+2];
        if(!Number.isFinite(reference)||!Number.isFinite(actual)||reference===0||actual===0)invalid++;
        if(bits[at]!==bits[at+2]) {
          if(sign)negativeDifferent++;else positiveDifferent++;
          maxAbs=Math.max(maxAbs,Math.abs(reference-actual));
          if(differences.length<24)differences.push({index:i,xBits:(WEIGHT_BASE+i+(sign?0x80000000:0))>>>0,sign:sign?-1:1,reference,actual,referenceBits:bits[at],actualBits:bits[at+2]});
        }
      }
      const error=gl.getError();
      return{action:'opening-weight-exhaustive-float32-table-parity',setupOnly:true,
        reference:'Actual production RG32F table sampled into RGBA32F output beside freshly evaluated ORIGINAL_WEIGHT_SCALAR. All 1,048,576 input bit patterns0x3f700000..0x3f7fffff and their negative counterparts compared bit-for-bit; no CPU floating-point oracle or RG readback assumptions.',
        inputsPerSign:WEIGHT_COUNT,totalCompared:WEIGHT_COUNT*2,positiveDifferent,negativeDifferent,invalid,maxAbs,differences,glError:error,
        table:{width:control.target.width,height:control.target.height,type:control.target.texture.type,format:control.target.texture.format,stats:{...control.stats}},
        passed:positiveDifferent===0&&negativeDifferent===0&&invalid===0&&error===0};
    } finally { f.quad.material=saved.quad;r.setRenderTarget(saved.target,saved.face,saved.mip);g.frame=saved.frame;material.dispose();target.dispose(); }
  });
}
