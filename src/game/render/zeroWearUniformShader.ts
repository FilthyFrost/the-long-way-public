// Uniform-only proof; masked/vertex-wear/unknown variants retain original work.
export const UNIFORM_WEAR_COLOR_ENABLED = typeof location !== 'undefined' && new URLSearchParams(location.search).get('wearcolorzero') === '1';
const NL = String.fromCharCode(10);
const guard = [
  '/*RT_UNIFORM_WEAR_COLOR_BEGIN*/',
  'bool rtUniformWearColorZero(float base, float maximum) {',
  '  #if defined(RT_MASK) || defined(RT_VWEAR) || defined(RT_CABIN) || defined(RT_MEASURE) || defined(RT_GLASS) || defined(RT_LENS) || defined(RT_CRUSTCUT)',
  '  return false; // Unknown contribution or excluded variant: retain original texture work.',
  '  #else',
  '  if (isnan(base) || isinf(base) || isnan(maximum) || isinf(maximum)) return false;',
  '  return maximum == 0.0 || base <= 0.0;',
  '  #endif',
  '}',
  '/*RT_UNIFORM_WEAR_COLOR_END*/',
  '',
].join(NL);
const edits = [
  ['col = mix(col, rtRustColor(vObj, on, sky + uSunColor * 0.32 * lit, ao), rustC);', 'uWear.y, uWearMax.y', 1],
  ['col = mix(col, rtRustColor(vObj, on, sky + uSunColor * 0.3 * lit, ao), rust);', 'uWear.y, uWearMax.y', 2],
  ['col = mix(col, rtCrustColor(vObj, on, dirtLight, crustRim), crust);', 'uWear.w, uWearMax.w', 1],
  ['col = mix(col, mix(vec3(0.085, 0.065, 0.045), vec3(0.14, 0.11, 0.075), rtStep(rtTriStroke(vObj, on, 0.5) - 0.55, 0.01)) * dirtLight, mud);', 'uWear.x, uWearMax.x', 1],
] as const;
const wrapped = (i: number): string => '/*RT_UNIFORM_WEAR_COLOR_' + i + '*/ if (!rtUniformWearColorZero(' + edits[i][1] + ')) { ' + edits[i][0] + ' }';

/** Guards are dynamically uniform over the draw: never test interpolated
 * rust/crust/mud factors around implicit texture LOD/fwidth expressions. */
export function uniformWearColorShader(shader: string, enabled = true): string {
  if (!enabled || shader.includes('RT_UNIFORM_WEAR_COLOR_BEGIN')) return shader;
  if (shader.split('void main() {').length !== 2 || edits.some(([source, , count]) => shader.split(source).length !== count + 1)) return shader;
  for (let i = 0; i < edits.length; i++) shader = shader.split(edits[i][0]).join(wrapped(i));
  return shader.replace('void main() {', guard + 'void main() {');
}

export function originalUniformWearColorShader(shader: string): string {
  if (!shader.includes('RT_UNIFORM_WEAR_COLOR_BEGIN')) return shader;
  if (shader.split(guard).length !== 2 || edits.some(([, , count], i) => shader.split(wrapped(i)).length !== count + 1)) throw Error('Unrecognized uniform wear shader');
  shader = shader.replace(guard, '');
  for (let i = 0; i < edits.length; i++) shader = shader.split(wrapped(i)).join(edits[i][0]);
  return shader;
}
