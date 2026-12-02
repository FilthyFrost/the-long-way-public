/** Optional exact-zero work elimination.
 * Positive contribution arithmetic and accumulation order remain unchanged. */
const NL = String.fromCharCode(10);
const hasLocation = typeof location !== 'undefined';
const options = hasLocation ? new URLSearchParams(location.search) : new URLSearchParams();
export const HEADLIGHT_ZERO_ENABLED = hasLocation && options.get('headlightzero') !== '0';
export const ROOM_LAMP_ZERO_ENABLED = hasLocation && options.get('roomlampzero') !== '0';
export const GARAGE_SHADOW_ZERO_ENABLED = hasLocation && options.get('garagesunzero') !== '0';
const headEnter = 'vec3 rtHeadlight(vec3 albedo, vec3 n, vec3 pos) {';
const headGuard = NL + '  /*RT_HEADLIGHT_ZERO*/ if (all(equal(uHeadColor, vec3(0.0)))) return vec3(0.0);';
const glintEnter = '    {' + NL + '      vec3 Lh = normalize(uHeadPos - vPos);';
const glintGuard = '    /*RT_HEADLIGHT_GLINT_ZERO*/ if (any(notEqual(uHeadColor, vec3(0.0)))) {' + NL + '      vec3 Lh = normalize(uHeadPos - vPos);';
const roomInside = '  float inside = rtInRoom(pos);';
const roomOutside = '    float outside = step(1.5, uRoomLampC[i].w);';
const roomEnter = NL + '  /*RT_LAMP_ZERO_ENTER*/ float inside = rtInRoom(pos);';
const roomGuard = '    /*RT_LAMP_ZERO_GUARD*/ float outside = step(1.5, uRoomLampC[i].w);' + NL +
  '    if ((inside == 0.0 && outside == 0.0) || (inside == 1.0 && outside == 1.0)) continue;' + NL;
const outsideMarker = '    /*RT_LAMP_ZERO_OUTSIDE_ORIGINAL*/';
const insideMarker = '  /*RT_LAMP_ZERO_INSIDE_ORIGINAL*/';
const garageEnter = NL + '    /*RT_GARAGE_ZERO_ENTER*/ float s = 1.0; if (!(uShadowParams.x < 0.5 || dot(n, uSunDir) <= 0.0)) {';
const garageClose = '    /*RT_GARAGE_ZERO_CLOSE*/ }' + NL;
const garageS = '    float s = garageSoft(pos, n, t1, t2, 0.035);';
const garageSM = '    /*RT_GARAGE_ZERO_S*/ s = garageSoft(pos, n, t1, t2, 0.035);';
const once = (text: string, token: string): boolean => text.split(token).length === 2;

export function headlightZeroShader(shader: string, enabled = true): string {
  if (!enabled || shader.includes('RT_HEADLIGHT_ZERO') || !once(shader, headEnter)) return shader;
  return shader.replace(headEnter, headEnter + headGuard);
}
export function headlightGlintZeroShader(shader: string, enabled = true): string {
  if (!enabled || shader.includes('RT_HEADLIGHT_GLINT_ZERO') || !once(shader, glintEnter)) return shader;
  return shader.replace(glintEnter, glintGuard);
}

/** Keep the original local lamps, all active room-light math and ordered adds.
 * Only skip a light whose FINAL room/outdoor weight is exactly zero. There are
 * no derivatives/texture lookups in this function; soft-edge pixels run both. */
export function roomLampZeroShader(shader: string, enabled = true): string {
  if (!enabled || shader.includes('RT_LAMP_ZERO_ENTER')) return shader;
  const start = shader.indexOf('vec3 rtRoomLamps(vec3 pos, vec3 N) {');
  const end = shader.indexOf('// What a mirror', start);
  if (start < 0 || end <= start) return shader;
  const body = shader.slice(start, end), sum = '  vec3 sumOut = vec3(0.0);', L = '    vec3 L = lp.xyz - pos;';
  if (![sum, L, roomOutside, roomInside].every(token => once(body, token))) return shader;
  const changed = body.replace(sum, sum + roomEnter).replace(L, roomGuard + L)
    .replace(roomOutside, outsideMarker).replace(roomInside, insideMarker);
  return shader.slice(0, start) + changed + shader.slice(end);
}

/** Original shadow helpers return1 when disabled/backfacing: soft=1, ring=1,
 * outline=0. Avoid their repeated basis/filter calls but KEEP rtCloudShade at
 * its original unconditional end position so texture derivatives stay valid. */
export function garageShadowZeroShader(shader: string, enabled = true): string {
  if (!enabled || shader.includes('RT_GARAGE_ZERO_ENTER')) return shader;
  const start = shader.indexOf('  float garageSun(vec3 pos, vec3 n, out vec3 sunCol) {');
  const end = shader.indexOf('  vec3 garageSeen', start);
  if (start < 0 || end <= start) return shader;
  const body = shader.slice(start, end);
  const enter = body.includes('    if (inside < 0.5) {\n      return rtShadow(pos, n);\n    } else {')
    ? '    if (inside < 0.5) {\n      return rtShadow(pos, n);\n    } else {'
    : '    if (inside < 0.5) return rtShadow(pos, n);';
  const ret = '    return s * rtCloudShade(pos);';
  if (![enter, garageS, ret].every(token => once(body, token))) return shader;
  const changed = body.replace(enter, enter + garageEnter).replace(garageS, garageSM).replace(ret, garageClose + ret);
  return shader.slice(0, start) + changed + shader.slice(end);
}

/** Native same-material diagnostics restore exact source text, not a lookalike. */
export function originalLightZeroShader(shader: string): string {
  if (shader.includes('RT_HEADLIGHT_ZERO')) {
    if (!once(shader, headGuard)) throw Error('Unrecognized headlight zero shader');
    shader = shader.replace(headGuard, '');
  }
  if (shader.includes('RT_HEADLIGHT_GLINT_ZERO')) {
    if (!once(shader, glintGuard)) throw Error('Unrecognized headlight glint shader');
    shader = shader.replace(glintGuard, glintEnter);
  }
  if (shader.includes('RT_LAMP_ZERO_ENTER')) {
    for (const token of [roomEnter, roomGuard, outsideMarker, insideMarker]) if (!once(shader, token)) throw Error('Unrecognized room-light zero shader');
    shader = shader.replace(roomEnter, '').replace(roomGuard, '').replace(outsideMarker, roomOutside).replace(insideMarker, roomInside);
  }
  if (shader.includes('RT_GARAGE_ZERO_ENTER')) {
    for (const token of [garageEnter, garageClose, garageSM]) if (!once(shader, token)) throw Error('Unrecognized garage-shadow zero shader');
    shader = shader.replace(garageEnter, '').replace(garageClose, '').replace(garageSM, garageS);
  }
  return shader;
}
