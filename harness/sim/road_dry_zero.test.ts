import { expect, it, vi } from 'vitest';
import { roadStripMaterial, terrainMaterial } from '../../src/game/render/terrainMaterials';
import { roadDryZeroShader, originalRoadDryZeroShader } from '../../src/game/render/roadDryZeroShader';

it.each(['', '?roaddryzero=0', '?roaddryzero=1'])('enables only the explicit opt-in query %s', async search=>{
  vi.resetModules();
  vi.stubGlobal('location', {search});
  try {
    const {roadStripMaterial: makeRoad, terrainMaterial: makeTerrain} = await import('../../src/game/render/terrainMaterials');
    const road=makeRoad(true),terrain=makeTerrain(true);
    expect(road.fragmentShader.includes('// RT_ROAD_DRY_ZERO_BEGIN')).toBe(search==='?roaddryzero=1');
    expect(terrain.fragmentShader.includes('// RT_ROAD_DRY_ZERO_BEGIN')).toBe(false);
    road.dispose();terrain.dispose();
  } finally {vi.unstubAllGlobals();vi.resetModules();}
});

it.each([false,true])('preserves exact road source, untouched prefix/suffix and positive-weather expressions cover=%s',cover=>{
  const material=roadStripMaterial(cover),source=originalRoadDryZeroShader(material.fragmentShader);
  const candidate=roadDryZeroShader(source,true);
  expect(candidate).not.toBe(source);
  expect(roadDryZeroShader(source,false)).toBe(source);
  expect(roadDryZeroShader(source)).toBe(source);
  expect(originalRoadDryZeroShader(candidate)).toBe(source);
  expect(roadDryZeroShader(candidate,true)).toBe(candidate);
  expect(candidate).toContain('if (uWeather.x != 0.0)');
  expect(candidate).not.toContain('if (wet > 0.0)');
  const anchor='        // ---- puddles: water gathers';
  const oldStart=source.indexOf(anchor),newStart=candidate.indexOf('// RT_ROAD_DRY_ZERO_BEGIN');
  expect(candidate.slice(0,newStart)).toBe(source.slice(0,oldStart));
  const suffix='        col += rtHeadlight(albedo, n, vPos) * (1.0 + 0.6 * wet);';
  expect(candidate.slice(candidate.indexOf(suffix))).toBe(source.slice(source.indexOf(suffix)));
  // No wet expression replacement/reassociation: stripping only wrapper/declaration produces old byte sequence.
  material.dispose();
});

it('does not transform terrain or a changed/duplicated road anchor',()=>{
  const terrain=terrainMaterial(true),road=roadStripMaterial(true);
  expect(roadDryZeroShader(terrain.fragmentShader,true)).toBe(terrain.fragmentShader);
  const original=originalRoadDryZeroShader(road.fragmentShader);
  const changed=original.replace('col += ringAmt * puddle * skyR * 0.5;','col += ringAmt * puddle * skyR * 0.51;');
  expect(roadDryZeroShader(changed,true)).toBe(changed);
  expect(roadDryZeroShader(original+original,true)).toBe(original+original);
  expect(originalRoadDryZeroShader(original)).toBe(original);
  terrain.dispose();road.dispose();
});

it('oracle rejects incomplete, duplicate or reordered markers and altered candidate body',()=>{
  const material=roadStripMaterial(false),original=originalRoadDryZeroShader(material.fragmentShader),candidate=roadDryZeroShader(original,true);
  for(const broken of [candidate.replace('// RT_ROAD_DRY_ZERO_END',''),candidate+candidate,
    candidate.replace('if (uWeather.x != 0.0)','if (uWeather.x > 0.01)'),
    candidate.replace('puddle = smoothstep(pe,','puddle = smoothstep(0.0,')]){
    expect(()=>originalRoadDryZeroShader(broken)).toThrow();
    expect(roadDryZeroShader(broken,true)).toBe(broken);
  }
  material.dispose();
});
