/** Optional exact decision short-circuit; shadow quality and sample order are unchanged. */
export const GARAGE_RING_EXIT_ENABLED = typeof location !== 'undefined' && new URLSearchParams(location.search).get('garageringexit') !== '0';

const MARKER = '/*RT_GARAGE_RING_EXACT_EXIT*/';
// This function certifies that every accumulated value is exactly zero or one.
const BINARY_SHADOW = `  float garageShadow1(vec3 pos, vec3 n) {
    if (uShadowParams.x < 0.5) return 1.0;
    if (dot(n, uSunDir) <= 0.0) return 1.0;
    vec4 c0 = uShadowMat0 * vec4(pos + n * uShadowParams.y * 2.0, 1.0);
    if (all(greaterThan(c0.xyz, vec3(0.03))) && all(lessThan(c0.xyz, vec3(0.97)))) {
      #ifdef USE_REVERSED_DEPTH_BUFFER
      return step(texture2D(uShadowMap0, c0.xy).r, c0.z + 0.0012);
      #else
      return step(c0.z - 0.0012, texture2D(uShadowMap0, c0.xy).r);
      #endif
    }
    vec4 c1 = uShadowMat1 * vec4(pos + n * uShadowParams.z * 1.6, 1.0);
    if (all(greaterThan(c1.xyz, vec3(0.0))) && all(lessThan(c1.xyz, vec3(1.0)))) {
      #ifdef USE_REVERSED_DEPTH_BUFFER
      return step(texture2D(uShadowMap1, c1.xy).r, c1.z + 0.0009);
      #else
      return step(c1.z - 0.0009, texture2D(uShadowMap1, c1.xy).r);
      #endif
    }
    return 1.0;
  }`;
const SAMPLE = '      ring += garageShadow1(pos + (t1 * cos(a) + t2 * sin(a)) * 0.1, n);';
const ORIGINAL = `    float ring = 0.0;
    for (int k = 0; k < 12; k++) {
      float a = float(k) * 0.5236;
${SAMPLE}
    }
    ring /= 12.0;
    float outline = (1.0 - smoothstep(0.5, 0.64, ring)) * step(0.02, max(ring, s));`;
const CANDIDATE = ORIGINAL.replace(SAMPLE, `${SAMPLE}
      ${MARKER} if (ring >= 8.0) break;`);

/** Eight comparison successes force outline=0 even if all remaining samples fail. */
export function garageRingExitShader(source: string, enabled = GARAGE_RING_EXIT_ENABLED): string {
  if (!enabled || source.includes(MARKER)) return source;
  if (source.split(BINARY_SHADOW).length !== 2 || source.split(ORIGINAL).length !== 2) return source;
  // A later ring consumer could require the full sum; unknown source keeps the original.
  const remainder = source.replace(ORIGINAL, '').split(String.fromCharCode(10)).map(line => line.split('//')[0]).join(' ');
  if (remainder.split(/[^a-zA-Z0-9_]+/).includes('ring')) return source;
  return source.replace(ORIGINAL, CANDIDATE);
}

/** Restore exact original text for native same-material pixel comparisons. */
export function originalGarageRingExitShader(source: string): string {
  if (!source.includes(MARKER)) return source;
  if (source.split(MARKER).length !== 2 || source.split(CANDIDATE).length !== 2) throw Error('Unknown garage ring exit source');
  return source.replace(CANDIDATE, ORIGINAL);
}
