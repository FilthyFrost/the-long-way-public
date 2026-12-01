import { expect, it } from 'vitest';
import { GARAGE_RING_EXIT_ENABLED, garageRingExitShader, originalGarageRingExitShader } from '../../src/game/render/garageRingExit';
import { garageCelMaterial, garageFloorMaterial } from '../../src/game/modcar/garageLook';

it('keeps the default original and changes only the certified ring loop, reversibly', () => {
  expect(GARAGE_RING_EXIT_ENABLED).toBe(false);
  const materials = [garageFloorMaterial(), garageCelMaterial({brush:.6}), garageCelMaterial({ink:true,spec:.9,double:true})];
  try { for (const material of materials) {
    const original = material.fragmentShader;
    const candidate = garageRingExitShader(original, true);
    expect(garageRingExitShader(original)).toBe(original);
    expect(candidate).not.toBe(original);
    expect(candidate).toContain('/*RT_GARAGE_RING_EXACT_EXIT*/ if (ring >= 8.0) break;');
    expect(originalGarageRingExitShader(candidate)).toBe(original);
    expect(garageRingExitShader(candidate, true)).toBe(candidate);
    const added = '      /*RT_GARAGE_RING_EXACT_EXIT*/ if (ring >= 8.0) break;' + String.fromCharCode(10);
    expect(candidate.replace(added, '')).toBe(original);
    // Cloud derivatives and painted-edge work stay after the loop, not inside a new branch/return.
    const tail = original.slice(original.indexOf('    ring /= 12.0;'));
    expect(candidate.endsWith(tail)).toBe(true);
    expect(material.fragmentShader).toBe(original);
  } } finally { materials.forEach(m=>m.dispose()); }
});

it('fails closed for changed binary samples, thresholds, bounds or another sum consumer', () => {
  const material=garageFloorMaterial();
  try {
    const source=material.fragmentShader;
    const unknown=[
      source.replace('return step(texture2D(uShadowMap0, c0.xy).r, c0.z + 0.0012);', 'return 0.75;'),
      source.replace('return step(c0.z - 0.0012, texture2D(uShadowMap0, c0.xy).r);', 'return 0.75;'),
      source.replace('k < 12', 'k < 16'),
      source.replace('smoothstep(0.5, 0.64, ring)', 'smoothstep(0.5, 0.7, ring)'),
      source.replace('return s * rtCloudShade(pos);', 'return (s + ring) * rtCloudShade(pos);'),
      source + source,
    ];
    expect(source).toContain('#ifdef USE_REVERSED_DEPTH_BUFFER');
    expect(source).toContain('return step(texture2D(uShadowMap0, c0.xy).r, c0.z + 0.0012);');
    expect(source).toContain('return step(texture2D(uShadowMap1, c1.xy).r, c1.z + 0.0009);');
    for(const changed of unknown)expect(garageRingExitShader(changed,true)).toBe(changed);
    const candidate=garageRingExitShader(source,true);
    expect(()=>originalGarageRingExitShader(candidate.replace('ring >= 8.0','ring >= 7.0'))).toThrow();
    expect(()=>originalGarageRingExitShader(candidate+candidate)).toThrow();
    expect(originalGarageRingExitShader(source)).toBe(source);
  } finally {material.dispose();}
});

const f=Math.fround;
function outline(sum:number,soft:number):number {
  const ring=f(sum/12), low=f(.5), high=f(.64);
  const t=f(Math.max(0,Math.min(1,f(f(ring-low)/f(high-low)))));
  const smooth=f(f(t*t)*f(3-f(2*t)));
  return f(f(1-smooth)*(Math.max(ring,soft)<f(.02)?0:1));
}
function neighbors(value:number):number[] {
  const floats=new Float32Array([value]),bits=new Uint32Array(floats.buffer),word=bits[0];
  return [word-1,word,word+1].map(b=>{bits[0]=b;return floats[0];}).filter(Number.isFinite);
}

it('proves all 4096 binary masks preserve Float32 outline and retain each executed sample in order', () => {
  const softValues=[-0,0,...neighbors(0),...neighbors(.02),...neighbors(.5),...neighbors(.64),...neighbors(1)];
  let shortened=0,maximumSaved=0;
  for(let mask=0;mask<4096;mask++){
    const full=Array.from({length:12},(_,i)=>(mask>>>i)&1);
    const fullSum=full.reduce((a,b)=>a+b,0);
    // Locate the eighth success independently of the shader loop's accumulator.
    const hits=full.flatMap((value,i)=>value?[i]:[]);
    const count=hits.length>=8?hits[7]+1:12;
    const prefix=full.slice(0,count);
    const partial=prefix.reduce((a,b)=>f(a+b),0);
    if(count<12)shortened++;
    maximumSaved=Math.max(maximumSaved,12-count);
    if(count<8||count>12||partial!==Math.trunc(partial))throw Error('Invalid sample count or integer proof');
    if(count<12&&(partial!==8||fullSum<8))throw Error('Invalid saturation proof');
    for(const soft of softValues){
      if(!Object.is(outline(fullSum,soft),outline(partial,soft)))throw Error(`Outline mismatch mask=${mask} soft=${soft}`);
    }
  }
  expect(shortened).toBeGreaterThan(0);
  expect(maximumSaved).toBe(4);
  expect(outline(8,0)).toBe(0);
  expect(outline(7,0)).toBeGreaterThan(0);
});
