import { expect, it } from 'vitest';
import { GLSL_COMMON } from '../../src/game/render/shaderlib';
import { CarLook } from '../../src/game/render/carMaterials';
import { garageCelMaterial, garageFloorMaterial } from '../../src/game/modcar/garageLook';
import { headlightZeroShader, headlightGlintZeroShader, roomLampZeroShader, garageShadowZeroShader, originalLightZeroShader,
  HEADLIGHT_ZERO_ENABLED, ROOM_LAMP_ZERO_ENABLED, GARAGE_SHADOW_ZERO_ENABLED } from '../../src/game/render/lightZeroShader';
const NL = String.fromCharCode(10);
const all = (source: string) => garageShadowZeroShader(headlightGlintZeroShader(roomLampZeroShader(headlightZeroShader(source))));

it('defaults OFF and restores the exact current shared shader including latest ellipse and portable lamps', () => {
  expect([HEADLIGHT_ZERO_ENABLED, ROOM_LAMP_ZERO_ENABLED, GARAGE_SHADOW_ZERO_ENABLED]).toEqual([false, false, false]);
  for (const transform of [headlightZeroShader, headlightGlintZeroShader, roomLampZeroShader, garageShadowZeroShader]) expect(transform(GLSL_COMMON, false)).toBe(GLSL_COMMON);
  const candidate = all(GLSL_COMMON);
  expect(candidate).toContain('RT_HEADLIGHT_ZERO'); expect(candidate).toContain('RT_LAMP_ZERO_ENTER');
  expect(candidate).toContain('uHeadShape'); expect(candidate).toContain('uLocalLampD');
  expect(originalLightZeroShader(candidate)).toBe(GLSL_COMMON); expect(all(candidate)).toBe(candidate);
});

it('restores exact current car shaders for paint/metal/matte/glass/cabin and dirty masked variants', () => {
  const look = new CarLook({ dirt: .8, rust: .7, crust: .6 });
  try {
    for (const name of ['paint', 'steel', 'rubber', 'glass', 'lining'] as const) for (const vmask of [false, true]) {
      const m = look.material(name, { ao: true, vpaint: false, vwear: true, vpart: true, vmask });
      const before = m.fragmentShader, candidate = all(before);
      expect(candidate).toContain('RT_HEADLIGHT_GLINT_ZERO');
      expect(originalLightZeroShader(candidate)).toBe(before); expect(m.fragmentShader).toBe(before);
    }
  } finally { look.dispose(); }
});

it('keeps garage cloud lookup at the original unconditional return after zero shadow work', () => {
  const materials = [garageCelMaterial({ brush: .6 }), garageFloorMaterial()];
  try {
    for (const m of materials) {
      const candidate = all(m.fragmentShader);
      expect(candidate).toContain('RT_GARAGE_ZERO_ENTER');
      expect(candidate).toContain('/*RT_GARAGE_ZERO_CLOSE*/ }' + NL + '    return s * rtCloudShade(pos);');
      expect(candidate.split('return s * rtCloudShade(pos);')).toHaveLength(2);
      expect(originalLightZeroShader(candidate)).toBe(m.fragmentShader);
    }
  } finally { materials.forEach(m => m.dispose()); }
});

it('only rejects exact-zero endpoint weights and retains local lamps and ordered positive arithmetic', () => {
  const candidate = roomLampZeroShader(GLSL_COMMON);
  expect(candidate).toContain('(inside == 0.0 && outside == 0.0) || (inside == 1.0 && outside == 1.0)');
  const start = GLSL_COMMON.indexOf('vec3 rtLocalLamps('), end = GLSL_COMMON.indexOf('vec3 rtRoomLamps(', start);
  expect(candidate.slice(candidate.indexOf('vec3 rtLocalLamps('), candidate.indexOf('vec3 rtRoomLamps('))).toBe(GLSL_COMMON.slice(start, end));
  expect(candidate).toContain('sum += c * (1.0 - outside) * smoothstep(0.15, 0.45, d);');
  expect(candidate).toContain('sumOut += c * outside;');
  expect(candidate).toContain('return local + sum * inside + sumOut * (1.0 - inside);');
  for (const inside of [Number.MIN_VALUE, .00001, .25, .5, .99999, 1 - Number.EPSILON]) for (const outside of [0, 1]) {
    expect((inside === 0 && outside === 0) || (inside === 1 && outside === 1)).toBe(false);
  }
});

it('atomically preserves unknown layouts instead of partially changing source', () => {
  expect(headlightZeroShader(GLSL_COMMON + GLSL_COMMON)).toBe(GLSL_COMMON + GLSL_COMMON);
  const missing = GLSL_COMMON.replace('  vec3 sumOut = vec3(0.0);', '  vec3 changed = vec3(0.0);');
  expect(roomLampZeroShader(missing)).toBe(missing);
  const duplicate = GLSL_COMMON.replace('  vec3 sumOut = vec3(0.0);', '  vec3 sumOut = vec3(0.0);' + NL + '  vec3 sumOut = vec3(0.0);');
  expect(roomLampZeroShader(duplicate)).toBe(duplicate);
  const m = garageFloorMaterial();
  try {
    const changed = m.fragmentShader.replace('    float s = garageSoft(pos, n, t1, t2, 0.035);', '    float s = 0.0;');
    expect(garageShadowZeroShader(changed)).toBe(changed);
  } finally { m.dispose(); }
});

it('rejects corrupted native-reference markers instead of accepting an invalid baseline', () => {
  const badHead = headlightZeroShader(GLSL_COMMON).replace('/*RT_HEADLIGHT_ZERO*/ if', '/*RT_HEADLIGHT_ZERO*/ changed');
  expect(() => originalLightZeroShader(badHead)).toThrow();
  expect(() => originalLightZeroShader(roomLampZeroShader(GLSL_COMMON).replace('RT_LAMP_ZERO_OUTSIDE_ORIGINAL', 'CHANGED'))).toThrow();
});
