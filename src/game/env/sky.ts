/**
 * The sky dome (STYLE.md §7): a painted gradient — pale at the horizon, a mid band, deep
 * saturated blue overhead — the sun with its three glows and a disc bright enough for bloom,
 * the cumulus from their cube map, an overcast deck for grey days, and the night sky.
 * Alpha < 0.6 tells the paint finish the sky is painted already.
 */
import * as THREE from 'three';
import { GLSL_COMMON, globals } from '../render/shaderlib';

export const skyUniforms = {
  uZenith: { value: new THREE.Color(0.035, 0.25, 0.62) },
  uMid: { value: new THREE.Color(0.08, 0.39, 0.72) },
  uHorizon: { value: new THREE.Color(0.38, 0.7, 0.84) },
  uGlow: { value: new THREE.Color(0.5, 0.5, 0.45) },
  uDisc: { value: new THREE.Color(2.7, 2.55, 2.2) },
  uSunDisc: { value: new THREE.Vector3(0, 1, 0) },
  uMoonDir: { value: new THREE.Vector3(0, -1, 0) },
  uSunVis: { value: 1 },
  tClouds: { value: null as THREE.Texture | null },
  /** C1–C3 dual-texture relay cumulus cubemaps (premultiplied shading weights) & live sky-light palette */
  tCloudsA: { value: null as THREE.Texture | null },
  tCloudsB: { value: null as THREE.Texture | null },
  uCloudBlend: { value: 0 },
  uCloudShiftA: { value: new THREE.Vector2(0, 0) },
  uCloudShiftB: { value: new THREE.Vector2(0, 0) },
  uCloudHeight: { value: 2100 },
  uCloudLit: { value: new THREE.Color(1.24, 1.22, 1.16) },
  uCloudMid: { value: new THREE.Color(0.62, 0.74, 0.86) },
  uCloudShade: { value: new THREE.Color(0.37, 0.51, 0.7) },
  uCloudUnder: { value: new THREE.Color(0.3, 0.44, 0.64) },
  uCloudHaze: { value: new THREE.Color(0.4, 0.67, 0.85) },
  /** x: night cloud translucency/rim factor (0 day .. 1 clear night), y: moonLit (0 new .. 1 full) */
  uCloudNight: { value: new THREE.Vector2(0, 0.5) },
  uCloudsOn: { value: 0 },
  /** C5 high-res baked Makoto Shinkai Milky Way + star-cloud panorama (galactic equirectangular 4096x2048 / 2048x1024) */
  tNightSky: { value: null as THREE.Texture | null },
  uNightSkyOn: { value: 0 },
  /** x: overcast deck 0..1, y: deck darkness, zw: drift */
  uDeck: { value: new THREE.Vector4(0, 0, 0, 0) },
  uDeckLit: { value: new THREE.Color(0.7, 0.74, 0.8) },
  uDeckShade: { value: new THREE.Color(0.4, 0.44, 0.52) },
  uStars: { value: 0 },
  /**
   * the night sky (V1, docs/V3/nodes/V1-light.md): x how clear the air is (the stars' brightness: 1 a clear lowland
   * night, more in dry and high country), y meteors (0 none … 1 a shower), z the moon's phase (0 new … 0.5 full … 1),
   * w the stars' turn about the pole (rad)
   */
  uNight: { value: new THREE.Vector4(1, 0.15, 0.5, 0) },
  /** the night's dice: where its meteors come from (x, y: the radiant's azimuth and height), z its seed */
  uMeteor: { value: new THREE.Vector3(0.8, 0.7, 0) },
  uAurora: { value: 0 },
  /**
   * the layers above the heaps (V1b, docs/V3/nodes/V1b-clouds.md): x cirrus, y cirrocumulus, z altocumulus, w a veil
   * (altostratus) — how much of each, 0 … 1
   */
  uHigh: { value: new THREE.Vector4(0, 0, 0, 0) },
  /** how far the winds have carried them (m): xy the high layers', zw the middle ones' */
  uLayerDrift: { value: new THREE.Vector4(0, 0, 0, 0) },
  /** (C1) the place's own measure of its layers: x the flock's scale (1 small heaps … 2.6 a deck), y how thick and dark, z how ragged, w cirrus in feathers (1) or tails (0) */
  uSkyVar: { value: new THREE.Vector4(1, 0.5, 0.5, 0) },
  /** billows (V1b): x how much, y the direction they run across (rad), z their spacing (m), w 1 for a single long ribbon instead */
  uWaves: { value: new THREE.Vector4(0, 0, 900, 0) },
  /** the light on the high layers and on the middle ones (each lit by the sun as it stands for its height: after sunset the high ones glow), and their shade */
  uHighLit: { value: new THREE.Color(1.2, 1.2, 1.15) },
  uMidLit: { value: new THREE.Color(1.2, 1.2, 1.15) },
  uLayerShade: { value: new THREE.Color(0.5, 0.6, 0.75) },
  /** a lenticular stack over a peak: x its azimuth (rad, as atan(z, x)), y its elevation (rad), z its half width (rad), w how strong */
  uLens: { value: new THREE.Vector4(0, 0.1, 0.1, 0) },
  /** noctilucent clouds (polar summer twilight): how much */
  uNlc: { value: 0 },
  /** twilight (V1): the belt of Venus opposite a low sun — rgb its pink, w how strong; uRise: how high the earth's shadow under it has risen (sin of the angle) */
  uBelt: { value: new THREE.Vector4(0, 0, 0, 0) },
  uRise: { value: 0.02 },
  uRainbow: { value: 0 },
  uFlash: { value: 0 },
  /** the front: xy = unit vector (xz) towards where the weather stands, z = how far it has come over 0..1, w = rain hanging under it 0..1 */
  uStorm: { value: new THREE.Vector4(1, 0, 0, 0) },
  /** a lightning bolt: xy = unit vector (xz) towards it, z = its shape (a seed), w = brightness 0..1 */
  uBolt: { value: new THREE.Vector4(1, 0, 0, 0) },
  /** low cloud bank along the horizon: amount 0..1, lit and shaded colours */
  uBank: { value: 0.8 },
  uBankLit: { value: new THREE.Color(1.24, 1.22, 1.16) },
  uBankShade: { value: new THREE.Color(0.37, 0.51, 0.7) },
};

/** the uniforms a surface needs to mirror the sky (water, puddles): the dome's own, shared */
export function skyMirrorUniforms(): Record<string, THREE.IUniform> {
  const u = skyUniforms;
  return {
    uZenith: u.uZenith,
    uMid: u.uMid,
    uHorizon: u.uHorizon,
    uGlow: u.uGlow,
    uSunDisc: u.uSunDisc,
    uMoonDir: u.uMoonDir,
    uSunVis: u.uSunVis,
    tClouds: u.tClouds,
    tCloudsA: u.tCloudsA,
    tCloudsB: u.tCloudsB,
    uCloudBlend: u.uCloudBlend,
    uCloudShiftA: u.uCloudShiftA,
    uCloudShiftB: u.uCloudShiftB,
    uCloudHeight: u.uCloudHeight,
    uCloudLit: u.uCloudLit,
    uCloudMid: u.uCloudMid,
    uCloudShade: u.uCloudShade,
    uCloudUnder: u.uCloudUnder,
    uCloudHaze: u.uCloudHaze,
    uCloudNight: u.uCloudNight,
    uCloudsOn: u.uCloudsOn,
    tNightSky: u.tNightSky,
    uNightSkyOn: u.uNightSkyOn,
    uStars: u.uStars,
    uNight: u.uNight,
    uDeck: u.uDeck,
    uDeckLit: u.uDeckLit,
    uDeckShade: u.uDeckShade,
    uStorm: u.uStorm,
  };
}

/** Shared GLSL helpers for live-colored dual-texture relay clouds, galactic Milky Way sampling, and lunar sky scatter. */
const GLSL_SKY_SHARED = /* glsl */ `
  // (G1) how far along the eye's ray a layer H metres up is, over a round earth — finite even at the horizon
  float rtLayerT(vec3 d, float H) {
    const float R = 90000.0;
    float s = max(d.y, 0.0);
    return sqrt(R * R * s * s + 2.0 * R * H + H * H) - R * s;
  }
  vec3 rtCloudDir(vec3 d, vec2 shift, float cloudH) {
    float t = clamp(cloudH / max(d.y, 0.045), 3600.0, 24000.0);
    vec3 p = d * t;
    p.x += shift.x;
    p.z += shift.y;
    vec3 q = normalize(p);
    return vec3(q.x, max(q.y, 0.012), q.z);
  }
  vec4 rtColorCloud(vec4 raw, vec3 d, float sd) {
    float a = clamp(raw.a, 0.0, 1.0);
    if (a < 0.002) return vec4(0.0);
    float invA = 1.0 / max(a, 1e-4);
    float lit = clamp(raw.r * invA, 0.0, 1.0);
    float sh = clamp(raw.g * invA, 0.0, 1.0);
    float hz = clamp(raw.b * invA, 0.0, 1.0);
    vec3 shadeCol = sh < 0.35
      ? mix(uCloudUnder, uCloudShade, sh / 0.35)
      : mix(uCloudShade, uCloudMid, (sh - 0.35) / 0.65);
    vec3 col = mix(mix(shadeCol, uCloudLit, lit), uCloudHaze, hz);
    // C5: night clouds become translucent moon-rimmed wisps (lit on the moon-facing upper crown,
    // never hard opaque dark blobs or artificial full-perimeter sticker outlines) so stars shine through
    float nightK = uCloudNight.x;
    float moonLit = uCloudNight.y;
    if (nightK > 0.001) {
      float md = max(dot(d, uMoonDir), 0.0);
      float crown = smoothstep(0.32, 0.96, sh);
      float moonRim = lit * (0.35 + 0.65 * crown) + crown * pow(md, 10.0) * 0.85;
      vec3 nightBase = col * mix(0.45, 0.72, moonLit);
      vec3 rimCol = vec3(0.36, 0.48, 0.74) * (0.06 + 0.52 * moonLit) * moonRim;
      col = mix(col, nightBase + rimCol, nightK);
      float thin = mix(0.20 + 0.16 * moonLit, 0.34 + 0.24 * moonLit, lit * 0.65 + crown * 0.35);
      a *= mix(1.0, thin, nightK);
    }
    // towards the sun a cloud's edge is lit through
    col += uGlow * pow(sd, 40.0) * 0.5 * a * (1.0 - a) * 4.0 * uSunVis;
    return vec4(col * a, a);
  }
  vec4 rtSampleClouds(vec3 d, float sd) {
    vec3 dd = vec3(d.x, max(d.y, 0.015), d.z);
    vec4 raw = textureCube(tCloudsA, rtCloudDir(dd, uCloudShiftA, uCloudHeight));
    if (uCloudBlend > 0.001) {
      vec4 rawB = textureCube(tCloudsB, rtCloudDir(dd, uCloudShiftB, uCloudHeight));
      raw = mix(raw, rawB, uCloudBlend);
    }
    return rtColorCloud(raw, d, sd);
  }
  vec3 rtGalacticRot(vec3 d) {
    vec3 P = normalize(vec3(0.0, 0.643, -0.766));
    float ct = cos(uNight.w);
    float st = sin(uNight.w);
    return d * ct + cross(P, d) * st + P * dot(P, d) * (1.0 - ct);
  }
  // Distinct new / half / full moon atmospheric glow on the night sky dome & reflections
  vec3 rtMoonSkyScatter(vec3 d, float h) {
    float lit = 1.0 - abs(uNight.z * 2.0 - 1.0);
    float moonUp = smoothstep(-0.04, 0.22, uMoonDir.y);
    float amt = lit * moonUp * uStars * (1.0 - uDeck.x * 0.65);
    if (amt <= 0.002) return vec3(0.0);
    float md = max(dot(d, uMoonDir), 0.0);
    // Distinct 3-phase lunar ambiance:
    // new moon = 0 (deep velvety midnight), half moon = cool localized glow, full moon = luminous silver-indigo sky
    float curve = pow(lit, 1.35);
    float broad = (0.095 * curve + 0.125 * curve * pow(1.0 - h, 1.85)) * amt;
    float aureole = (0.20 * pow(md, 4.0) + 0.32 * pow(md, 20.0)) * amt;
    return vec3(0.10, 0.16, 0.29) * broad + vec3(0.14, 0.20, 0.34) * aureole;
  }
  // Sample the baked 4096x2048 Makoto Shinkai galactic panorama (or clean fallback) in rotated galactic coordinates
  vec3 rtNightSkySample(vec3 c, float dy, out float bandOut, out float moonWashOut) {
    vec3 e1 = normalize(vec3(0.93, 0.21, -0.29));
    vec3 G = normalize(cross(vec3(0.6, 0.0, -0.8), e1));
    vec3 e2 = cross(G, e1);
    float gb = clamp(dot(c, G), -1.0, 1.0);
    float gl = atan(dot(c, e2), dot(c, e1));
    float core = exp(-2.0 * (1.0 - cos(gl)) * 1.45);
    float wid = 0.15 + 0.13 * core;
    bandOut = exp(-gb * gb / (wid * wid));
    float lit = 1.0 - abs(uNight.z * 2.0 - 1.0);
    float moonUp = smoothstep(-0.04, 0.22, uMoonDir.y);
    // Distinct 3-phase modulation calibrated for exposure=1.7:
    // new moon = 0.90x (vivid non-clipping Shinkai Milky Way), half moon ~0.50x (balanced), full moon ~0.18x (ethereal veil)
    float wash = clamp(lit * moonUp, 0.0, 1.0);
    moonWashOut = mix(0.90, 0.18, pow(wash, 0.88));
    float up = smoothstep(-0.02, 0.20, dy);
    // Subtle horizon atmospheric reddening & dimming
    float lowAir = 1.0 - smoothstep(0.02, 0.28, dy);
    vec3 airTint = mix(vec3(1.0), vec3(1.10, 0.90, 0.72), lowAir * 0.45);
    if (uNightSkyOn > 0.5) {
      vec2 uv = vec2(gl * 0.15915494 + 0.5, asin(gb) * 0.31830989 + 0.5);
      vec3 baked = texture2D(tNightSky, uv).rgb;
      return baked * airTint * uStars * uNight.x * up * moonWashOut;
    }
    // Lightweight fallback if baked texture unavailable
    vec3 mw = mix(vec3(0.36, 0.52, 0.96), vec3(0.92, 0.72, 0.52), core * 0.8);
    return mw * bandOut * (0.10 + 0.18 * core) * airTint * uStars * uNight.x * up * moonWashOut;
  }
`;

/**
 * GLSL: the sky as the dome paints it, for a direction d — matching real-time dynamic clouds,
 * Makoto Shinkai Milky Way night sky, and lunar scatter so lake/puddle reflections agree with the dome.
 */
export const GLSL_SKY_MIRROR = /* glsl */ `
  uniform vec3 uZenith;
  uniform vec3 uMid;
  uniform vec3 uHorizon;
  uniform vec3 uGlow;
  uniform vec3 uSunDisc;
  uniform vec3 uMoonDir;
  uniform float uSunVis;
  uniform samplerCube tClouds;
  uniform samplerCube tCloudsA;
  uniform samplerCube tCloudsB;
  uniform float uCloudBlend;
  uniform vec2 uCloudShiftA;
  uniform vec2 uCloudShiftB;
  uniform float uCloudHeight;
  uniform vec3 uCloudLit;
  uniform vec3 uCloudMid;
  uniform vec3 uCloudShade;
  uniform vec3 uCloudUnder;
  uniform vec3 uCloudHaze;
  uniform vec2 uCloudNight;
  uniform float uCloudsOn;
  uniform sampler2D tNightSky;
  uniform float uNightSkyOn;
  uniform float uStars;
  uniform vec4 uNight;
  uniform vec4 uDeck;
  uniform vec3 uDeckLit;
  uniform vec3 uDeckShade;
  uniform vec4 uStorm;
  ${GLSL_SKY_SHARED}
  vec3 rtSkyMirror(vec3 d) {
    float h = max(d.y, 0.0);
    vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.3, pow(h, 0.8)));
    col = mix(col, uZenith, smoothstep(0.18, 0.85, h));
    if (uStars > 0.01 && d.y > -0.02) {
      col += rtMoonSkyScatter(d, h);
      float band, moonWash;
      vec3 c = rtGalacticRot(d);
      col += rtNightSkySample(c, d.y, band, moonWash) * 0.92;
    }
    float sd = max(dot(d, uSunDisc), 0.0);
    col += uGlow * (pow(sd, 6.0) * 0.05 + pow(sd, 90.0) * 0.3) * uSunVis;
    if (uCloudsOn > 0.5) {
      vec4 c = rtSampleClouds(d, sd);
      col = col * (1.0 - c.a) + c.rgb;
    }
    // the deck, and the front of a storm where it has come over
    float cover = uDeck.x;
    if (uStorm.z > 0.002) {
      float along = dot(d.xz / (max(d.y, 0.0) + 0.15), uStorm.xy);
      cover = max(cover, smoothstep(-0.4, 0.4, along - mix(7.6, -7.6, uStorm.z)));
    }
    col = mix(col, mix(uDeckLit, uDeckShade, 0.45 + 0.3 * uDeck.y), cover * 0.9);
    return col;
  }
`;

// ================================================================================================
// C5: Makoto Shinkai 4096x2048 Galactic Milky Way & Star-Cloud GPU Baker (runs once at startup)
// ================================================================================================

function nightRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 3D galactic noise + 2pi-periodic multi-layer dark dust rifts shared between nebula pass and stardust extinction. */
const NIGHT_NOISE_GLSL = /* glsl */ `
  float nh31(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.zyx + 31.32);
    return fract((p.x + p.y) * p.z);
  }
  float nval3(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float n000 = nh31(i);
    float n100 = nh31(i + vec3(1.0, 0.0, 0.0));
    float n010 = nh31(i + vec3(0.0, 1.0, 0.0));
    float n110 = nh31(i + vec3(1.0, 1.0, 0.0));
    float n001 = nh31(i + vec3(0.0, 0.0, 1.0));
    float n101 = nh31(i + vec3(1.0, 0.0, 1.0));
    float n011 = nh31(i + vec3(0.0, 1.0, 1.0));
    float n111 = nh31(i + vec3(1.0, 1.0, 1.0));
    float nx00 = mix(n000, n100, f.x);
    float nx10 = mix(n010, n110, f.x);
    float nx01 = mix(n001, n101, f.x);
    float nx11 = mix(n011, n111, f.x);
    return mix(mix(nx00, nx10, f.y), mix(nx01, nx11, f.y), f.z);
  }
  float nfbm3(vec3 p) {
    float s = 0.0;
    float a = 0.5;
    for (int i = 0; i < 5; i++) {
      s += a * nval3(p);
      p = mat3(0.80, -0.60, 0.0, 0.60, 0.80, 0.0, 0.0, 0.0, 1.0) * p * 2.04 + vec3(13.1, 7.7, 5.3);
      a *= 0.5;
    }
    return s;
  }
  float nfbm3Med(vec3 p) {
    float s = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      s += a * nval3(p);
      p = p * 2.07 + vec3(9.3, 4.1, 11.7);
      a *= 0.5;
    }
    return s;
  }
  float nfbm3Fast(vec3 p) {
    float s = 0.0;
    float a = 0.5;
    for (int i = 0; i < 3; i++) {
      s += a * nval3(p);
      p = p * 2.11 + vec3(7.3, 4.9, 10.1);
      a *= 0.5;
    }
    return s;
  }
  // Exact 2pi-periodic Great Rift dark dust transmittance (integer lon harmonics -> zero lon=+-pi seam)
  float galacticDustMaskW(vec3 g, float lon, float lat, float core, vec3 w) {
    if (abs(lat) > 0.34) return 1.0;
    float mainWave = 0.028 * sin(lon * 2.0 + 0.55) + 0.015 * cos(lon * 5.0 - 1.1) + w.x * 0.088;
    float riftA = exp(-pow((lat - mainWave) / (0.028 + 0.032 * core), 2.0));
    float riftB = exp(-pow((lat + 0.038 * sin(lon * 3.0 - 0.6) - 0.024 - w.y * 0.072) / (0.018 + 0.022 * core), 2.0));
    float clumpy = nfbm3Med(g * 6.5 + w * 1.65);
    float tendrils = nfbm3Med(g * 15.5 - w * 2.4);
    // Filamentous breakup so dust lanes read as organic torn cosmic clouds, never a uniform solid ribbon
    float laneA = riftA * smoothstep(0.30, 0.72, clumpy * 0.65 + tendrils * 0.35 + 0.14 * core);
    float laneB = riftB * smoothstep(0.36, 0.74, tendrils * 0.72 + clumpy * 0.28 + 0.10 * core) * 0.75;
    float dark = clamp(max(laneA, laneB) * (0.62 + 0.52 * tendrils), 0.0, 0.88);
    return 1.0 - dark * 0.84;
  }
  float galacticDustMask(vec3 g, float lon, float lat, float core) {
    if (abs(lat) > 0.34) return 1.0;
    vec3 w = vec3(
      nfbm3Fast(g * 2.9 + vec3(2.1, 4.7, 1.3)),
      nfbm3Fast(g * 2.9 + vec3(8.4, 1.9, 6.2)),
      nfbm3Fast(g * 2.9 + vec3(5.3, 9.2, 3.8))
    ) - 0.4375;
    return galacticDustMaskW(g, lon, lat, core, w);
  }
`;

const NIGHT_NEBULA_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const NIGHT_NEBULA_FRAG = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  ${NIGHT_NOISE_GLSL}
  void main() {
    float lon = (vUv.x - 0.5) * 6.283185307;
    float lat = (vUv.y - 0.5) * 3.141592654;
    // Fast skip for polar sky far outside the galactic halo (> 45 deg galactic latitude)
    if (abs(lat) > 0.78) {
      gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
      return;
    }
    float cl = cos(lat);
    vec3 g = vec3(cl * cos(lon), sin(lat), cl * sin(lon));

    // Exact 2pi-periodic galactic core & Cygnus/Carina star-cloud bulges (zero lon=+-pi seam)
    float core = exp(-2.0 * (1.0 - cos(lon)) * 1.45);
    float cygnus = exp(-2.0 * (1.0 - cos(lon - 1.25)) * 2.4) * 0.55;
    float carina = exp(-2.0 * (1.0 - cos(lon + 1.45)) * 2.1) * 0.45;
    float bulge = clamp(core + cygnus * 0.4 + carina * 0.35, 0.0, 1.2);

    // Single shared 3D domain warp reused across star-clouds & dark dust lanes
    vec3 warp = vec3(
      nfbm3Fast(g * 2.9 + vec3(2.1, 4.7, 1.3)),
      nfbm3Fast(g * 2.9 + vec3(8.4, 1.9, 6.2)),
      nfbm3Fast(g * 2.9 + vec3(5.3, 9.2, 3.8))
    ) - 0.4375;
    float broad = nfbm3(g * 3.6 + warp * 0.92);

    // Band envelopes: wide gossamer cerulean-cobalt halo + detailed bright star-cloud spine
    float haloWid = 0.24 + 0.14 * bulge;
    float haloBand = exp(-lat * lat / (haloWid * haloWid));
    float outerMask = haloBand * (0.35 + 0.75 * broad) * 0.52;
    vec3 colOuter = vec3(0.20, 0.36, 0.84);

    if (abs(lat) > 0.52) {
      vec3 outerRad = colOuter * outerMask * 0.072;
      gl_FragColor = vec4(max(outerRad, vec3(0.0)), 1.0);
      return;
    }

    float detail = nfbm3Med(g * 9.5 + warp * 1.42 + vec3(4.1, 2.3, 7.9));
    float micro = nfbm3Fast(g * 26.0 + warp * 1.85);
    float dustGrain = nval3(g * 88.0) * 0.6 + nval3(g * 168.0) * 0.4;

    float coreWid = 0.105 + 0.085 * core;
    float spineBand = exp(-lat * lat / (coreWid * coreWid));
    float cloudMask = spineBand * (0.40 + 0.95 * broad) * (0.64 + 0.68 * detail);

    // Branching Great Rift dark dust lanes (periodic & filamentous)
    float trans = galacticDustMaskW(g, lon, lat, core, warp);

    // Makoto Shinkai cosmic palette calibrated for exposure=1.7 (rich color saturation, zero white clipping):
    vec3 colArm = mix(vec3(0.32, 0.54, 1.04), vec3(0.56, 0.76, 1.14), smoothstep(0.38, 0.78, detail));
    vec3 colCore = mix(vec3(0.98, 0.68, 0.46), vec3(1.16, 0.90, 0.66), smoothstep(0.42, 0.80, broad));
    vec3 mw = mix(colArm, colCore, core * 0.82);

    // Emission nebulae (Lagoon/Trifid/Cygnus/Carina sakura-rose + violet pockets)
    float nebNoise = nfbm3Med(g * 6.4 + warp * 1.15 + vec3(11.0, 3.2, 8.6));
    float pinkNeb = smoothstep(0.54, 0.78, nebNoise) * spineBand * (0.40 + 0.60 * (cygnus + carina + core * 0.68));
    vec3 pinkCol = mix(vec3(0.92, 0.36, 0.72), vec3(1.08, 0.50, 0.80), micro);
    mw = mix(mw, pinkCol, clamp(pinkNeb * 0.58, 0.0, 0.58));

    // Delicate aquamarine-cyan reflection nebula highlights along arm ridges
    float cyanNeb = smoothstep(0.58, 0.82, detail * 0.6 + micro * 0.4) * spineBand * (1.0 - core * 0.55);
    mw = mix(mw, vec3(0.32, 0.82, 1.02), clamp(cyanNeb * 0.34, 0.0, 0.34));

    // Woven starlight dust grain modulation
    float grain = 0.76 + 0.36 * micro + 0.20 * smoothstep(0.54, 0.92, dustGrain);
    vec3 radiance = colOuter * outerMask * (0.42 + 0.58 * trans) * 0.072;
    radiance += mw * cloudMask * trans * grain * (0.095 + 0.165 * bulge);
    // Warm golden inner core gleam peeking through the Great Rift breaks
    float innerCore = exp(-2.0 * (1.0 - cos(lon)) * 5.2) * exp(-lat * lat / 0.0085) * smoothstep(0.36, 0.76, detail);
    radiance += vec3(1.14, 0.84, 0.58) * innerCore * trans * 0.16;
    // Soft rose-violet dust rim scattering along the dark rift borders
    float riftEdge = smoothstep(0.18, 0.52, trans) * (1.0 - smoothstep(0.52, 0.86, trans)) * spineBand;
    radiance += vec3(0.42, 0.20, 0.38) * riftEdge * (0.032 + 0.065 * core);

    gl_FragColor = vec4(max(radiance, vec3(0.0)), 1.0);
  }
`;

const NIGHT_STARS_VERT = /* glsl */ `
  attribute vec3 aColor;
  attribute vec4 aParams; // x: sizePx, y: haloKind (0 dust, 1 medium, 2 bright), z: cosLatInv, w: dustCoupling
  varying vec3 vColor;
  varying float vKind;
  varying float vCosInv;
  ${NIGHT_NOISE_GLSL}
  void main() {
    float lon = position.x * 3.141592654;
    float lat = position.y * 1.570796327;
    float cl = cos(lat);
    vec3 g = vec3(cl * cos(lon), sin(lat), cl * sin(lon));
    vec3 col = aColor;
    if (aParams.w > 0.01) {
      float core = exp(-2.0 * (1.0 - cos(lon)) * 1.45);
      float trans = galacticDustMask(g, lon, lat, core);
      float att = mix(1.0, trans, aParams.w);
      // Dust-attenuated galactic stars dim and slightly redden behind the Great Rift
      col *= mix(vec3(1.18, 0.86, 0.65), vec3(1.0), att) * att;
    }
    vColor = col;
    vKind = aParams.y;
    vCosInv = aParams.z;
    gl_Position = vec4(position.xy, 0.0, 1.0);
    gl_PointSize = min(64.0, aParams.x * aParams.z);
  }
`;

const NIGHT_STARS_FRAG = /* glsl */ `
  precision highp float;
  varying vec3 vColor;
  varying float vKind;
  varying float vCosInv;
  void main() {
    vec2 p = (gl_PointCoord - 0.5) * 2.0;
    // Compensate equirectangular longitude stretch so every star is perfectly round on the 3D sphere
    p.y *= vCosInv;
    float r2 = dot(p, p);
    if (r2 > 1.0) discard;
    float r = sqrt(r2);
    float edge = 1.0 - smoothstep(0.55, 1.0, r);
    float intensity;
    if (vKind < 0.5) {
      // Fine band-limited stardust pinpoint (zero shimmer on camera motion)
      intensity = exp(-r2 * 9.0) * edge;
    } else if (vKind < 1.5) {
      // Crisp field / constellation star with subtle tight aura
      intensity = (exp(-r2 * 18.0) * 0.90 + exp(-r * 6.0) * 0.14) * edge;
    } else {
      // Bright baked constellation anchor star (tight jewel core + soft vanish, no circular bubble edge;
      // razor-sharp 4-point diffraction cross spikes are added at native screen resolution in skyDomeMaterial)
      float core = exp(-r2 * 36.0);
      float halo = exp(-r * 6.8) * 0.20;
      intensity = (core + halo) * (1.0 - smoothstep(0.50, 0.98, r));
    }
    gl_FragColor = vec4(vColor * intensity, 1.0);
  }
`;

export interface NightSkyBakeInfo {
  baked: boolean;
  width: number;
  height: number;
  quality: 'high' | 'med' | 'low';
  starCount: number;
}

interface NightSkyCacheEntry {
  target: THREE.WebGLRenderTarget;
  width: number;
  height: number;
  quality: 'high' | 'med' | 'low';
  starCount: number;
}

const nightSkyCache = new WeakMap<THREE.WebGLRenderer, NightSkyCacheEntry>();
const nightSkyContextHooked = new WeakSet<THREE.WebGLRenderer>();

/** Pick realistic stellar color temperatures in linear RGB (O/B blue-white .. M soft coral-amber). */
function stellarColor(temp: number, warmBias = 0): [number, number, number] {
  const t = Math.min(1, Math.max(0, temp + warmBias));
  if (t < 0.16) return [0.68, 0.84, 1.32]; // O/B ice sapphire-white
  if (t < 0.38) return [0.88, 0.95, 1.18]; // B/A crisp blue-white
  if (t < 0.62) return [1.02, 1.00, 0.98]; // A/F pure diamond white
  if (t < 0.80) return [1.14, 1.02, 0.82]; // G warm ivory-gold
  if (t < 0.93) return [1.24, 0.86, 0.60]; // K golden amber
  return [1.28, 0.68, 0.56]; // M soft rose-coral
}

/** Build deterministic Makoto Shinkai starfield geometry in galactic equirectangular NDC coordinates. */
function buildNightStarGeometry(width: number): { geometry: THREE.BufferGeometry; count: number } {
  const rnd = nightRng(0x54a75c1);
  const scalePx = width / 4096;
  const positions: number[] = [];
  const colors: number[] = [];
  const params: number[] = [];

  const gauss = (): number => {
    const u1 = Math.max(1e-6, rnd());
    const u2 = rnd();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  };

  const pushStar = (
    lon: number,
    lat: number,
    r: number,
    g: number,
    b: number,
    sizePx: number,
    kind: number,
    dustCoupling: number,
  ): void => {
    if (lat < -1.52 || lat > 1.52) return;
    let u = lon / (Math.PI * 2) + 0.5;
    u = ((u % 1) + 1) % 1;
    const v = lat / Math.PI + 0.5;
    const cosInv = Math.min(4.8, 1 / Math.max(Math.cos(lat), 0.2));
    const sx = Math.max(1.4, sizePx * scalePx);
    const emit = (uu: number): void => {
      positions.push(uu * 2 - 1, v * 2 - 1, 0);
      colors.push(r, g, b);
      params.push(sx, kind, cosInv, dustCoupling);
    };
    emit(u);
    // Wrap sprites close to the +-pi seam so halos never clip at u = 0 or u = 1
    const margin = (sx * cosInv) / width + 0.002;
    if (u < margin) emit(u + 1);
    else if (u > 1 - margin) emit(u - 1);
  };

  // 1) 18,000 fine Milky Way stardust pinpoints woven through the galactic core & spiral arms
  for (let i = 0; i < 18000; i++) {
    const inCore = rnd() < 0.42;
    const lon = inCore ? gauss() * 0.72 : (rnd() * 2 - 1) * Math.PI;
    const wrappedLon = Math.atan2(Math.sin(lon), Math.cos(lon));
    const coreK = Math.exp(-2 * (1 - Math.cos(wrappedLon)) * 1.45);
    const latSigma = 0.085 + 0.095 * coreK + (rnd() < 0.25 ? 0.12 : 0);
    const lat = gauss() * latSigma;
    const m = rnd();
    const lum = (0.04 + 0.24 * Math.pow(m, 3.4)) * (0.72 + 0.55 * coreK);
    const [cr, cg, cb] = stellarColor(rnd(), coreK * 0.16);
    pushStar(wrappedLon, lat, cr * lum, cg * lum, cb * lum, 1.5 + 1.2 * m, 0, 0.92);
  }

  // 2) 22 open star clusters scattered across the sky (natural constellations & jewel boxes)
  for (let c = 0; c < 22; c++) {
    const cLon = (rnd() * 2 - 1) * Math.PI;
    const cLat = c < 14 ? gauss() * 0.24 : Math.asin(rnd() * 1.8 - 0.9);
    const spread = 0.014 + 0.032 * rnd();
    const members = 28 + Math.floor(rnd() * 44);
    const clusterTemp = rnd() * 0.35; // young open clusters lean jewel blue-white
    for (let k = 0; k < members; k++) {
      const dLon = (gauss() * spread) / Math.max(Math.cos(cLat), 0.25);
      const dLat = gauss() * spread;
      const m = rnd();
      const lum = 0.09 + 0.55 * Math.pow(m, 3.8);
      const [cr, cg, cb] = stellarColor(clusterTemp + rnd() * 0.45);
      pushStar(cLon + dLon, cLat + dLat, cr * lum, cg * lum, cb * lum, 1.7 + 1.8 * m, m > 0.78 ? 1 : 0, 0.55);
    }
  }

  // 3) 6,800 full-sky field stars + 200 binary/double star pairs (uniform spherical distribution)
  for (let i = 0; i < 6800; i++) {
    const lon = (rnd() * 2 - 1) * Math.PI;
    const lat = Math.asin(rnd() * 2 - 1);
    const m = rnd();
    const lum = 0.05 + 0.42 * Math.pow(m, 4.4);
    const [cr, cg, cb] = stellarColor(rnd());
    const sz = 1.6 + 1.8 * Math.pow(m, 1.8);
    pushStar(lon, lat, cr * lum, cg * lum, cb * lum, sz, m > 0.76 ? 1 : 0, 0.35);
    if (i < 200) {
      // Binary companion star right beside it with contrasting stellar temperature
      const ang = rnd() * Math.PI * 2;
      const sep = 0.0045 + 0.009 * rnd();
      const [br, bg, bb] = stellarColor(rnd());
      const bLum = lum * (0.45 + 0.45 * rnd());
      pushStar(lon + (Math.cos(ang) * sep) / Math.max(Math.cos(lat), 0.25), lat + Math.sin(ang) * sep, br * bLum, bg * bLum, bb * bLum, sz * 0.85, 1, 0.35);
    }
  }

  // 4) 1,900 medium bright constellation stars
  for (let i = 0; i < 1900; i++) {
    const lon = (rnd() * 2 - 1) * Math.PI;
    const lat = Math.asin(rnd() * 2 - 1);
    const m = rnd();
    const lum = 0.20 + 0.75 * Math.pow(m, 3.6);
    const [cr, cg, cb] = stellarColor(rnd());
    pushStar(lon, lat, cr * lum, cg * lum, cb * lum, 2.3 + 2.4 * m, 1, 0.25);
  }

  // 5) 130 bright constellation anchor stars (tight jewel points, no fat bubble borders)
  for (let i = 0; i < 130; i++) {
    const lon = (rnd() * 2 - 1) * Math.PI;
    const lat = Math.asin(rnd() * 1.92 - 0.96);
    const m = rnd();
    const lum = 0.55 + 1.05 * Math.pow(m, 2.4);
    const [cr, cg, cb] = stellarColor(rnd());
    pushStar(lon, lat, cr * lum, cg * lum, cb * lum, 3.6 + 3.2 * m, 2, 0.15);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('aColor', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('aParams', new THREE.Float32BufferAttribute(params, 4));
  return { geometry, count: positions.length / 3 };
}

/**
 * Bake the high-res 4096x2048 (or 2048x1024 on low quality) Makoto Shinkai Milky Way + star-cloud
 * equirectangular HDR texture once on the GPU. Safe no-op on headless/mock renderers.
 */
export function ensureNightSkyTexture(
  renderer: THREE.WebGLRenderer | null | undefined,
  quality: 'high' | 'med' | 'low' = 'high',
  forceRebake = false,
): NightSkyBakeInfo {
  const empty: NightSkyBakeInfo = { baked: false, width: 0, height: 0, quality, starCount: 0 };
  if (!renderer || typeof renderer.getContext !== 'function' || !renderer.capabilities?.maxTextureSize) {
    return empty;
  }
  const existing = nightSkyCache.get(renderer);
  if (existing && !forceRebake && existing.quality === quality) {
    skyUniforms.tNightSky.value = existing.target.texture;
    skyUniforms.uNightSkyOn.value = 1;
    return { baked: true, width: existing.width, height: existing.height, quality: existing.quality, starCount: existing.starCount };
  }

  const maxTex = Math.max(1024, renderer.capabilities.maxTextureSize);
  const wantW = quality === 'low' ? 2048 : 4096;
  const width = Math.min(wantW, maxTex);
  const height = Math.max(512, Math.floor(width / 2));

  // Save full renderer state before 1-time offscreen bake
  const prevTarget = renderer.getRenderTarget();
  const prevFace = renderer.getActiveCubeFace();
  const prevMip = renderer.getActiveMipmapLevel();
  const prevViewport = renderer.getViewport(new THREE.Vector4());
  const prevScissor = renderer.getScissor(new THREE.Vector4());
  const prevScissorTest = renderer.getScissorTest();
  const prevAutoClear = renderer.autoClear;
  const prevClearColor = renderer.getClearColor(new THREE.Color());
  const prevClearAlpha = renderer.getClearAlpha();

  const useHalfFloat =
    renderer.capabilities.isWebGL2 ||
    !!renderer.extensions?.has?.('EXT_color_buffer_half_float') ||
    !!renderer.extensions?.has?.('EXT_color_buffer_float');
  const target = new THREE.WebGLRenderTarget(width, height, {
    type: useHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    wrapS: THREE.RepeatWrapping,
    wrapT: THREE.ClampToEdgeWrapping,
    depthBuffer: false,
    stencilBuffer: false,
    generateMipmaps: false,
    colorSpace: THREE.NoColorSpace,
  });

  const cam = Object.assign(new THREE.Camera(), { _reversedDepth: true });
  const triGeo = new THREE.BufferGeometry();
  triGeo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const nebMat = new THREE.ShaderMaterial({
    vertexShader: NIGHT_NEBULA_VERT,
    fragmentShader: NIGHT_NEBULA_FRAG,
    depthTest: false,
    depthWrite: false,
  });
  const nebScene = new THREE.Scene();
  const nebMesh = new THREE.Mesh(triGeo, nebMat);
  nebMesh.frustumCulled = false;
  nebScene.add(nebMesh);

  const { geometry: starGeo, count: starCount } = buildNightStarGeometry(width);
  const starMat = new THREE.ShaderMaterial({
    vertexShader: NIGHT_STARS_VERT,
    fragmentShader: NIGHT_STARS_FRAG,
    depthTest: false,
    depthWrite: false,
    transparent: true,
    blending: THREE.AdditiveBlending,
  });
  const starScene = new THREE.Scene();
  const starPts = new THREE.Points(starGeo, starMat);
  starPts.frustumCulled = false;
  starScene.add(starPts);

  try {
    renderer.autoClear = false;
    renderer.setScissorTest(false);
    renderer.setRenderTarget(target);
    renderer.setViewport(0, 0, width, height);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, false, false);
    renderer.render(nebScene, cam);
    renderer.render(starScene, cam);
  } catch {
    target.dispose();
    return empty;
  } finally {
    triGeo.dispose();
    nebMat.dispose();
    starGeo.dispose();
    starMat.dispose();
    renderer.setRenderTarget(prevTarget, prevFace, prevMip);
    renderer.setViewport(prevViewport);
    renderer.setScissor(prevScissor);
    renderer.setScissorTest(prevScissorTest);
    renderer.setClearColor(prevClearColor, prevClearAlpha);
    renderer.autoClear = prevAutoClear;
  }

  if (existing) existing.target.dispose();
  nightSkyCache.set(renderer, { target, width, height, quality, starCount });
  skyUniforms.tNightSky.value = target.texture;
  skyUniforms.uNightSkyOn.value = 1;

  if (!nightSkyContextHooked.has(renderer)) {
    nightSkyContextHooked.add(renderer);
    const canvas = renderer.domElement;
    if (canvas && typeof canvas.addEventListener === 'function') {
      canvas.addEventListener('webglcontextrestored', () => {
        const cur = nightSkyCache.get(renderer);
        ensureNightSkyTexture(renderer, cur?.quality ?? quality, true);
      });
    }
  }
  return { baked: true, width, height, quality, starCount };
}

export function getNightSkyInfo(renderer: THREE.WebGLRenderer | null | undefined): NightSkyBakeInfo {
  const entry = renderer ? nightSkyCache.get(renderer) : undefined;
  if (!entry) return { baked: false, width: 0, height: 0, quality: 'high', starCount: 0 };
  return { baked: true, width: entry.width, height: entry.height, quality: entry.quality, starCount: entry.starCount };
}

export function skyDomeMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthTest: true,
    depthWrite: false,
    // Three.js r187 ReversedDepthFuncs maps LessEqualDepth -> gl.GEQUAL when reversedDepthBuffer is true
    // (and -> gl.LEQUAL when false). Using GreaterEqualDepth would invert the hardware depth test!
    depthFunc: THREE.LessEqualDepth,
    uniforms: { ...globals, ...skyUniforms },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        vec4 p = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.0);
        #ifdef USE_REVERSED_DEPTH_BUFFER
          gl_Position = vec4(p.xy, 0.0, p.w);
        #else
          gl_Position = p.xyww;
        #endif
      }`,
    fragmentShader: /* glsl */ `
      ${GLSL_COMMON}
      uniform vec3 uZenith;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      uniform vec3 uGlow;
      uniform vec3 uDisc;
      uniform vec3 uSunDisc;
      uniform vec3 uMoonDir;
      uniform float uSunVis;
      uniform samplerCube tClouds;
      uniform samplerCube tCloudsA;
      uniform samplerCube tCloudsB;
      uniform float uCloudBlend;
      uniform vec2 uCloudShiftA;
      uniform vec2 uCloudShiftB;
      uniform float uCloudHeight;
      uniform vec3 uCloudLit;
      uniform vec3 uCloudMid;
      uniform vec3 uCloudShade;
      uniform vec3 uCloudUnder;
      uniform vec3 uCloudHaze;
      uniform vec2 uCloudNight;
      uniform float uCloudsOn;
      uniform sampler2D tNightSky;
      uniform float uNightSkyOn;
      uniform vec4 uDeck;
      uniform vec3 uDeckLit;
      uniform vec3 uDeckShade;
      uniform float uStars;
      uniform vec4 uNight;
      uniform vec3 uMeteor;
      uniform float uAurora;
      uniform vec4 uBelt;
      uniform float uRise;
      uniform vec4 uHigh;
      uniform vec4 uLayerDrift;
      uniform vec4 uSkyVar;
      uniform vec4 uWaves;
      uniform vec3 uHighLit;
      uniform vec3 uMidLit;
      uniform vec3 uLayerShade;
      uniform vec4 uLens;
      uniform float uNlc;
      uniform float uRainbow;
      uniform float uFlash;
      uniform float uBank;
      uniform vec3 uBankLit;
      uniform vec3 uBankShade;
      uniform vec4 uStorm;
      uniform vec4 uBolt;
      varying vec3 vDir;
      ${GLSL_SKY_SHARED}

      float h21(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }
      float h31(vec3 p) {
        p = fract(p * 0.1031);
        p += dot(p, p.zyx + 31.32);
        return fract((p.x + p.y) * p.z);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      float fbm(vec2 p) {
        float a = 0.5;
        float s = 0.0;
        for (int i = 0; i < 4; i++) {
          s += a * vnoise(p);
          p = p * 2.03 + 11.7;
          a *= 0.5;
        }
        return s;
      }
      vec3 spectrum(float t) {
        return clamp(vec3(1.5 - abs(4.0 * t - 1.0), 1.5 - abs(4.0 * t - 2.0), 1.5 - abs(4.0 * t - 3.0)), 0.0, 1.0);
      }

      // rounded puffs on a sheet (V1b): one to a cell of sz metres where the cover lets it, as big as its cell says,
      // soft edged — x how much cloud, y how lit (its side toward the sun); from the cells' seeds (render/textures.ts)
      vec2 rtPuffs(vec2 P, float sz, float cover, vec2 sunH, float r0, float r1) {
        vec4 c = texture2D(tCells, P / (sz * 64.0));
        float d1 = c.a * 0.5;
        float r = mix(r0, r1, c.b);
        float p = (1.0 - smoothstep(r * 0.5, r, d1)) * step(c.g, cover);
        vec4 cs = texture2D(tCells, (P + sunH * sz * r * 0.45) / (sz * 64.0));
        float lit = smoothstep(-0.03, 0.05, cs.a * 0.5 - d1);
        return vec2(p, lit);
      }

      // Equal-angle cube projection for crisp screen-pixel star layers (independent rotated bases prevent grid alignment)
      void rtCubeProj(vec3 v, out vec2 fu, out float face) {
        vec3 a = abs(v);
        if (a.x >= a.y && a.x >= a.z) { fu = v.yz / a.x; face = v.x > 0.0 ? 0.0 : 1.0; }
        else if (a.y >= a.z) { fu = v.xz / a.y; face = v.y > 0.0 ? 2.0 : 3.0; }
        else { fu = v.xy / a.z; face = v.z > 0.0 ? 4.0 : 5.0; }
        fu = atan(fu) * 1.2732395;
      }
      vec3 rtStarTint(float temp, float lowExt) {
        vec3 tint = temp < 0.16 ? vec3(0.68, 0.84, 1.32)
          : temp < 0.38 ? vec3(0.88, 0.95, 1.18)
          : temp < 0.62 ? vec3(1.02, 1.00, 0.98)
          : temp < 0.80 ? vec3(1.14, 1.02, 0.82)
          : temp < 0.93 ? vec3(1.24, 0.86, 0.60)
          : vec3(1.28, 0.68, 0.56);
        return mix(tint, tint * vec3(1.18, 0.88, 0.66), lowExt * 0.55);
      }

      void main() {
        vec3 d = normalize(vDir);
        float h = max(d.y, 0.0);
        vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.3, pow(h, 0.8)));
        col = mix(col, uZenith, smoothstep(0.18, 0.85, h));
        // ---- twilight (V1): opposite a setting (or rising) sun the earth's own shadow, a band of blue grey along the
        // horizon rising as the sun goes down, and over it the pink belt of Venus
        if (uBelt.w > 0.01 && d.y > -0.02) {
          vec2 hz = normalize(d.xz + 1e-5);
          vec2 as = -normalize(uSunDisc.xz + 1e-5);
          float anti = smoothstep(-0.35, 0.85, dot(hz, as));
          float inShade = 1.0 - smoothstep(uRise - 0.012, uRise + 0.012, d.y);
          float belt = smoothstep(uRise - 0.004, uRise + 0.035, d.y) * (1.0 - smoothstep(uRise + 0.06, uRise + 0.24, d.y));
          vec3 shade = vec3(dot(col, vec3(0.333))) * vec3(0.7, 0.78, 1.05);
          col = mix(col, shade, inShade * anti * uBelt.w * 0.75);
          col = mix(col, uBelt.rgb, belt * anti * uBelt.w * 0.6);
        }

        // ---- night (C5): Makoto Shinkai anime night sky — 4096x2048 baked Milky Way + star clouds +
        // multi-tier screen-pixel crisp stars with 4-point diffraction spikes + distinct 3-phase lunar ambiance
        float pix = max(length(fwidth(d)), 4e-4);
        if (uStars > 0.01 && d.y > -0.03) {
          col += rtMoonSkyScatter(d, h);
          vec3 c = rtGalacticRot(d);
          float up = smoothstep(-0.02, 0.20, d.y);
          float lowExt = 1.0 - smoothstep(0.02, 0.32, d.y);
          float band, moonWash;
          col += rtNightSkySample(c, d.y, band, moonWash);

          // Screen-pixel-sharp animated star overlay (stays razor crisp at any resolution/zoom).
          // All star presence & magnitude rolls depend strictly on integer cell + face indices
          // (never per-pixel band/noise) so zero stars are sliced or striped across their halos/spikes.
          vec3 stars = vec3(0.0);
          float moonStarGain = mix(0.42, 0.95, clamp((moonWash - 0.18) / 0.72, 0.0, 1.0));
          // Orthogonal rotations for layers 1 & 2 so cell lattices never align across layers
          const mat3 R1 = mat3(
             0.788,  0.462, -0.407,
            -0.556,  0.808, -0.193,
             0.265,  0.365,  0.893
          );
          const mat3 R2 = mat3(
             0.614, -0.583,  0.532,
             0.732,  0.654, -0.190,
            -0.295,  0.484,  0.824
          );

          // Layer 0: curated 1st/2nd magnitude Makoto Shinkai hero stars with needle-crisp 4-point cross spikes
          {
            vec2 fu0;
            float face0;
            rtCubeProj(c, fu0, face0);
            float n0 = 18.0;
            vec2 g0 = (fu0 * 0.5 + 0.5) * n0;
            vec2 baseCell = floor(g0 - 0.5);
            for (int oy = 0; oy <= 1; oy++) {
              for (int ox = 0; ox <= 1; ox++) {
                vec2 cell = baseCell + vec2(float(ox), float(oy));
                // Strict cube-face bounds + inward margin so no cross spike or halo is ever sliced by a cube edge
                if (cell.x < 0.0 || cell.x >= n0 || cell.y < 0.0 || cell.y >= n0) continue;
                float hs = h21(cell + face0 * 517.0 + 17.3);
                if (hs > 0.052) continue;
                vec2 off = vec2(h21(cell + face0 * 13.7 + 3.1), h21(cell + face0 * 29.3 + 7.9)) * 0.56 + 0.22;
                vec2 dv = (g0 - cell - off) * (1.5708 / n0);
                float r = length(dv);
                if (r > 18.0 * pix) continue;
                // Strictly cell-constant magnitude, color temperature, and twinkle phase
                float m = h21(cell + face0 * 311.7 + 53.9);
                float temp = h21(cell + face0 * 73.1 + 19.4);
                float twSeed = h21(cell + face0 * 191.3 + 7.1);
                float bright = 1.65 * (0.30 + 1.85 * pow(m, 3.0));
                float rs = pix * (0.58 + 0.44 * m);
                float sig = max(rs, 0.68 * pix);
                float win = 1.0 - smoothstep(9.5 * pix, 17.5 * pix, r);
                float coreDot = bright * (rs * rs) / (sig * sig) * exp(-r * r / (2.0 * sig * sig));
                float halo = bright * 0.055 * exp(-r / (4.2 * pix)) * smoothstep(0.45, 1.0, m) * win;
                // Delicate rotated 4-point Makoto Shinkai diffraction cross spikes on the brightest hero stars
                vec2 rdv = vec2(dv.x * 0.94 - dv.y * 0.34, dv.x * 0.34 + dv.y * 0.94);
                float sp = exp(-abs(rdv.y) / (0.52 * pix)) * exp(-abs(rdv.x) / (9.0 * pix))
                         + exp(-abs(rdv.x) / (0.52 * pix)) * exp(-abs(rdv.y) / (9.0 * pix));
                float spikes = bright * 0.22 * sp * smoothstep(0.62, 1.0, m) * win;
                float tw = 1.0 + (0.14 + 0.38 * lowExt) * sin(uTime * (2.2 + 4.4 * twSeed) + hs * 60.0);
                stars += rtStarTint(temp, lowExt) * (coreDot + halo + spikes) * tw;
              }
            }
          }

          // Layers 1 & 2: clustered medium constellation stars & dense crisp sparkling pinpoints
          for (int L = 1; L <= 2; L++) {
            vec3 cv = L == 1 ? (R1 * c) : (R2 * c);
            vec2 fu;
            float face;
            rtCubeProj(cv, fu, face);
            float n = L == 1 ? 56.0 : 140.0;
            vec2 g = (fu * 0.5 + 0.5) * n;
            vec2 cell = floor(g);
            vec2 cellFu = ((cell + 0.5) / n) * 2.0 - 1.0;
            float clField = vnoise(cellFu * (L == 1 ? 4.2 : 6.8) + face * 19.1);
            float pr = L == 1
              ? (0.11 + 0.18 * smoothstep(0.35, 0.80, clField))
              : (0.08 + 0.20 * smoothstep(0.40, 0.85, clField));
            float hs = h21(cell + face * 517.0 + float(L) * 91.3);
            if (hs > pr) continue;
            vec2 off = vec2(h21(cell + face * 13.7 + 3.1 + float(L)), h21(cell + face * 29.3 + 7.9 + float(L))) * 0.72 + 0.14;
            float r = length(g - cell - off) * (1.5708 / n);
            float m = h21(cell + face * 311.7 + float(L) * 73.1);
            float temp = h21(cell + face * 89.3 + float(L) * 23.7);
            float twSeed = h21(cell + face * 173.9 + float(L) * 11.3);
            // Gently boost star brilliance inside the Milky Way band without altering cell presence
            float bandGain = L == 1 ? (0.85 + 0.35 * band) : (0.55 + 0.95 * band);
            float bright = (L == 1 ? 0.68 : 0.34) * (0.18 + 1.85 * pow(m, 4.4)) * bandGain;
            float rs = (L == 1 ? 0.52 : 0.42) * pix * (0.65 + 0.50 * m);
            float sig = max(rs, 0.68 * pix);
            float sh = bright * (rs * rs) / (sig * sig) * exp(-r * r / (2.0 * sig * sig));
            float tw = 1.0 + (0.12 + 0.38 * lowExt) * sin(uTime * (2.4 + 5.2 * twSeed) + hs * 60.0);
            stars += rtStarTint(temp, lowExt) * sh * tw;
          }

          col += stars * uStars * uNight.x * up * moonStarGain;
          // a faint airglow band low over the horizon, green-teal
          col += vec3(0.012, 0.03, 0.026) * exp(-pow((d.y - 0.07) / 0.07, 2.0)) * uStars * uNight.x;
          // ---- meteors: three slots, each now and then a streak away from the night's radiant
          if (uNight.y > 0.01) {
            vec3 R = normalize(vec3(cos(uMeteor.x) * cos(uMeteor.y), sin(uMeteor.y), sin(uMeteor.x) * cos(uMeteor.y)));
            for (int i = 0; i < 3; i++) {
              float period = mix(16.0, 3.2, uNight.y);
              float tt = uTime / period + float(i) * 0.371;
              float slot = floor(tt);
              float hm = h21(vec2(slot + uMeteor.z, float(i) * 7.13));
              if (hm > 0.35 + 0.6 * uNight.y) continue;
              float life = mix(0.45, 1.1, h21(vec2(slot * 1.71, float(i) + uMeteor.z)));
              float t0 = (slot + 0.1 + 0.6 * h21(vec2(slot, float(i) + 3.3 + uMeteor.z)) - float(i) * 0.371) * period;
              float t = (uTime - t0) / life;
              if (t < 0.0 || t > 1.0) continue;
              // where it starts: somewhere up the sky, moving away from the radiant
              float az = h21(vec2(slot * 3.1, float(i) + 11.0 + uMeteor.z)) * 6.2832;
              float el = mix(0.3, 1.05, h21(vec2(slot * 5.7, float(i) + 17.0 + uMeteor.z)));
              vec3 p0 = normalize(vec3(cos(az) * cos(el), sin(el), sin(az) * cos(el)));
              vec3 nrm = normalize(cross(R, p0));
              vec3 along = cross(nrm, p0);
              float len = mix(0.12, 0.38, h21(vec2(slot * 2.3, float(i) + 23.0 + uMeteor.z)));
              float ang = atan(dot(d, along), dot(d, p0));
              float off = abs(dot(d, nrm));
              float head = t * len;
              float tail = len * 0.4 * min(1.0, t * 2.5);
              float k = clamp((ang - head + tail) / max(tail, 1e-3), 0.0, 1.0) * step(ang, head) * step(0.0, dot(d, p0) + 0.5);
              float w = exp(-off * off / pow(0.9 * pix, 2.0)) + 0.12 * exp(-off / (3.0 * pix));
              float fade = smoothstep(0.0, 0.12, t) * (1.0 - smoothstep(0.65, 1.0, t));
              float b = mix(1.2, 3.5, h21(vec2(slot * 7.7, float(i) + 31.0 + uMeteor.z)));
              col += mix(vec3(0.5, 0.95, 0.85), vec3(1.4, 1.45, 1.5), k * k) * k * k * w * fade * b * uStars;
            }
          }
        }
        if (uAurora > 0.01 && d.y > 0.0) {
          // (curtains hung over the north: on a sheet high up, folded by a slow wave, their feet a sharp green edge,
          // their tops fading through to violet, rayed along their height)
          vec2 pl = d.xz / (d.y + 0.08);
          float fold = fbm(vec2(pl.x * 0.35 + uTime * 0.012, 1.3)) * 3.0 + fbm(vec2(pl.x * 1.1 - uTime * 0.02, 4.1)) * 0.8;
          float zc = -2.2 + fold + 0.6 * sin(pl.x * 0.6 + uTime * 0.05);
          float y = zc - pl.y;
          float foot = smoothstep(-0.05, 0.08, y);
          float height = exp(-max(y, 0.0) * 1.15);
          float rays = 0.55 + 0.45 * vnoise(vec2(pl.x * 9.0 + fold * 3.0, uTime * 0.25));
          float sheet = foot * height * rays * smoothstep(0.2, 0.9, fbm(vec2(pl.x * 0.5 + 9.0, uTime * 0.01)) + 0.35);
          vec3 ac = mix(vec3(0.1, 0.95, 0.42), vec3(0.55, 0.2, 0.9), smoothstep(0.15, 1.2, y));
          ac = mix(ac, vec3(0.9, 0.25, 0.45), smoothstep(1.6, 2.4, y) * 0.5);
          col += ac * sheet * uAurora * 0.32 * smoothstep(0.0, 0.25, d.y);
        }

        // ---- the sun: three glows and a disc bright enough to bloom
        float sd = max(dot(d, uSunDisc), 0.0);
        col += uGlow * (pow(sd, 6.0) * 0.05 + pow(sd, 90.0) * 0.3 + pow(sd, 1400.0) * 1.4) * uSunVis;
        col += uDisc * smoothstep(0.99988, 0.99996, sd) * 8.0 * uSunVis;
        // ---- the moon, in its phase: lit on the side toward the sun, earthshine on the rest, a halo as bright as it is full
        float md = max(dot(d, uMoonDir), 0.0);
        float lit = 1.0 - abs(uNight.z * 2.0 - 1.0);
        // (a new moon is not seen at all: it stands by the sun)
        float moon = smoothstep(0.99972, 0.99986, md) * smoothstep(-0.02, 0.04, uMoonDir.y) * smoothstep(0.03, 0.14, lit);
        if (moon > 0.0) {
          vec3 mx = normalize(cross(vec3(0.0, 1.0, 0.0), uMoonDir));
          vec3 my = cross(uMoonDir, mx);
          vec2 q = vec2(dot(d, mx), dot(d, my)) / 0.0176;
          float rim = sqrt(max(1.0 - dot(q, q), 0.0));
          float ph = uNight.z * 6.2831853;
          float term = cos(ph) * sqrt(max(1.0 - q.y * q.y, 0.0));
          float sideSun = uNight.z < 0.5 ? q.x - term : -q.x - term;
          float on = mix(smoothstep(-0.05, 0.05, sideSun), 1.0, smoothstep(0.90, 0.99, lit));
          float maria = 0.74 + 0.26 * smoothstep(0.35, 0.65, vnoise(q * 3.1 + 4.0) * 0.7 + vnoise(q * 7.3) * 0.3);
          vec3 face = vec3(1.0, 0.97, 0.9) * maria * (0.78 + 0.22 * rim) * 1.6;
          col = mix(col, face * on + (col * 0.55 + vec3(0.006, 0.008, 0.014)) * (1.0 - on), moon);
        }
        col += vec3(0.1, 0.13, 0.22) * (pow(md, 900.0) * 0.6 + pow(md, 90.0) * 0.5 + pow(md, 12.0) * 0.06) * lit * smoothstep(-0.05, 0.1, uMoonDir.y) * (1.0 - uSunVis * 0.8);

        // ---- rainbow, opposite the sun
        if (uRainbow > 0.01) {
          float ang = degrees(acos(clamp(dot(d, -uSunDisc), -1.0, 1.0)));
          float bandR = smoothstep(39.6, 40.4, ang) * (1.0 - smoothstep(42.0, 42.8, ang));
          col += spectrum(1.0 - (ang - 39.8) / 2.8) * bandR * uRainbow * 0.32 * smoothstep(0.0, 0.12, d.y);
        }

        // ---- the layers above the heaps (V1b): each a plane over the land at its own height, where the eye's ray
        // meets it, world-anchored (they pass overhead as one drives) and drifting with its wind; what is finer than a
        // pixel there runs together into the layer's mean, so nothing shimmers toward the horizon
        if (d.y > 0.0 && uHigh.x + uHigh.y + uHigh.z + uHigh.w + uWaves.x + uLens.w > 0.004) {
          vec2 camW = rtWorldXZ(cameraPosition);
          vec2 wdir = normalize(uWind.xy + vec2(1e-4, 0.0));
          vec2 wper = vec2(-wdir.y, wdir.x);
          vec2 sunH = normalize(uSunDisc.xz + vec2(1e-4, 0.0));
          float low = smoothstep(0.0, 0.09, d.y);
          float toSun = dot(normalize(d.xz + 1e-5), sunH) * 0.5 + 0.5;
          // (G1: each layer where the eye's ray meets it over a round earth, rtLayerT — the far sky's clouds low and small
          // over the horizon, not a fan of lines running to a point; each in its own patches and bands with clean sky
          // between, thin enough at its edges for the blue to show through)
          // ---- the veil: cirrostratus, a thin milk over a part of the sky, the sun's halo in its ice
          if (uHigh.w > 0.004) {
            float t = rtLayerT(d, 5500.0);
            vec2 Pv = camW + d.xz * t + uLayerDrift.zw;
            float vt = texture2D(tNoise, Pv / 41000.0).g * 0.7 + texture2D(tNoise, Pv / 9000.0).b * 0.3;
            float veil = uHigh.w * smoothstep(0.25, 0.7, vt + uHigh.w * 0.35) * low;
            col = mix(col, mix(uLayerShade, uMidLit, 0.62 + 0.25 * toSun), veil * 0.55);
            // (a pale ring 22° out from the sun, a little red on its inside)
            float ang = degrees(acos(clamp(dot(d, uSunDisc), -1.0, 1.0)));
            float ring = exp(-pow((ang - 22.3) / 1.1, 2.0));
            float inner = exp(-pow((ang - 21.2) / 0.8, 2.0));
            col += (uHighLit * 0.22 * ring + vec3(0.2, 0.08, 0.02) * inner * 0.3) * veil * uSunVis * 1.6;
          }
          // ---- cirrus: mares' tails — a hooked head of ice and the long hair the high wind combs out of it; a flight of
          // them here, another there, the blue between
          if (uHigh.x > 0.004) {
            float t = rtLayerT(d, 9000.0);
            vec2 P = camW + d.xz * t + uLayerDrift.xy;
            float mpp = t * pix / max(d.y + 0.2, 0.2);
            // (the wind's way turns slowly across the sky: the tails are combed along it)
            float turn = (texture2D(tNoise, P / 190000.0 + 0.7).r - 0.5) * 1.5;
            vec2 fd = wdir * cos(turn) + wper * sin(turn);
            vec2 q = vec2(dot(P, fd), dot(P, vec2(-fd.y, fd.x)));
            float flightN = texture2D(tNoise, q / vec2(110000.0, 60000.0) + vec2(uTime * 0.0003, 0.31)).b * 0.75 + texture2D(tNoise, q / 23000.0).g * 0.25;
            float flight = smoothstep(0.62 - 0.36 * uHigh.x, 0.8 - 0.3 * uHigh.x, flightN);
            float fine = 1.0 - smoothstep(40.0, 200.0, mpp);
            float dens = 0.0;
            // (uSkyVar.w: in broad feathers — plumes three times the size, thick with hair — instead of thin tails)
            float fea = uSkyVar.w;
            for (int k = 0; k < 2; k++) {
              vec2 cs = (k == 0 ? vec2(12500.0, 2900.0) : vec2(7400.0, 1800.0)) * mix(1.0, 2.8, fea);
              vec2 g = q / cs + float(k) * 13.7;
              g.x += floor(g.y) * 0.37;
              vec2 id = floor(g);
              vec2 f = fract(g);
              float h1 = rtHash(id + 3.1);
              float h2 = rtHash(id + 17.3);
              // (0 at its head … 1 at the end of its hair; the hair sags off to one side as it trails: the hook)
              float x = (f.x - 0.1) / 0.84;
              float cy = 0.5 + (h2 - 0.5) * 0.3 + 0.34 * x * x * (h1 - 0.45);
              float wd = mix(0.045, 0.17, clamp(x, 0.0, 1.0)) * mix(1.0, 1.9, fea);
              float prof = exp(-pow((f.y - cy) / wd, 2.0));
              float env = smoothstep(-0.02, 0.05, x) * pow(max(1.0 - x, 0.0), 1.4);
              float hair = texture2D(tNoise, vec2(q.x / 9000.0, q.y / 210.0) + h1).r * 0.6 + texture2D(tNoise, vec2(q.x / 3100.0, q.y / 75.0) + h2).g * 0.4;
              dens += prof * env * mix(0.7, 0.3 + 1.1 * hair, fine) * step(h1, 0.35 + 0.5 * uHigh.x) * mix(1.0, 1.7, fea);
            }
            float c = clamp(dens * 1.15, 0.0, 1.0) * mix(flight, max(flight, 0.55), fea) * low;
            col = mix(col, mix(uHighLit, uLayerShade, 0.12 * (1.0 - toSun)), c * 0.74);
          }
          // ---- cirrocumulus: a ripple of small grains high up, in a patch or two — rows across the wind breaking into
          // grains, thinning out at the patch's edge
          if (uHigh.y > 0.004) {
            float t = rtLayerT(d, 7200.0);
            vec2 P = camW + d.xz * t + uLayerDrift.xy * 0.85;
            float mpp = t * pix / max(d.y + 0.2, 0.2);
            vec2 q = vec2(dot(P, wdir), dot(P, wper));
            float patchC = texture2D(tNoise, P / 60000.0 + vec2(5.0, uTime * 0.0004)).a * 0.7 + texture2D(tNoise, P / 14000.0 + 2.0).r * 0.3;
            // (a patch or two, a third of the sky at most: how much of it there is thickens them, it does not spread them)
            float elevFade = smoothstep(0.03, 0.16, d.y);
            float cover = smoothstep(0.6, 0.78, patchC + 0.1 * (uHigh.y - 0.5)) * smoothstep(0.02, 0.12, d.y);
            vec2 wq = q + (texture2D(tNoise, P / 5200.0).rg - 0.5) * 900.0 + (texture2D(tNoise, P / 1700.0 + 0.4).rg - 0.5) * 260.0;
            // (the rows' spacing its own from one part of a patch to the next; the rows broken into grains, the grains uneven)
            float wide = 0.75 + 0.6 * texture2D(tNoise, P / 21000.0 + 7.0).g;
            vec2 cloudUV = wq / (62.0 * wide);
            float fw = length(fwidth(cloudUV));
            float sharp = min(1.0 - smoothstep(35.0, 140.0, mpp), 1.0 - smoothstep(0.65, 1.85, fw)) * elevFade;
            float rows = 0.5 + 0.5 * sin(cloudUV.x) * sharp;
            float grain = 0.5 + 0.5 * sin(wq.y / (95.0 * wide) + sin(wq.x / 310.0) * 2.0) * sharp;
            float g = smoothstep(0.42, 0.85, rows * (0.4 + 0.6 * grain) + (texture2D(tNoise, wq / 900.0).g - 0.5) * 0.7 * sharp);
            float amount = mix(0.34, g, sharp) * cover * low * (0.55 + 0.45 * uHigh.y);
            col = mix(col, mix(uLayerShade, uHighLit, 0.82), amount * 0.6);
          }
          // ---- altocumulus: the flock — a sheet of rounded heaps in a band or two across the sky; or, its heaps great and
          // low and thick (uSkyVar.x), a deck of stratocumulus with the blue in its breaks. Seen from under: a heap's middle
          // is its belly in shade, its rim thin and bright, its flank toward the sun lit (uSkyVar.y: how thick, how dark)
          if (uHigh.z > 0.004) {
            float sc = uSkyVar.x;
            float deck = smoothstep(1.5, 2.4, sc);
            float t = rtLayerT(d, mix(4300.0, 2400.0, deck));
            vec2 P = camW + d.xz * t + uLayerDrift.zw;
            float mpp = t * pix / max(d.y + 0.2, 0.2);
            vec2 q = vec2(dot(P, wdir), dot(P, wper));
            // (the bands lie across the wind, long; a deck is most of the sky with breaks in it)
            float bandN = texture2D(tNoise, vec2(q.x / (30000.0 * sc), q.y / (120000.0 * sc)) + vec2(uTime * 0.0006, 11.0)).g * 0.72 + texture2D(tNoise, P / (9000.0 * sc) + 3.0).r * 0.28;
            float cover = smoothstep(0.54 - 0.26 * deck, 0.74 - 0.3 * deck, bandN + 0.12 * (uHigh.z - 0.5));
            vec2 wp = P + (texture2D(tNoise, P / (6400.0 * sc) + 0.2).rg - 0.5) * 620.0 * sc;
            vec2 p1 = rtPuffs(wp, 560.0 * sc, 0.15 + 0.8 * cover, sunH, 0.3, 0.5 + 0.06 * deck);
            vec2 p2 = rtPuffs(wp + vec2(311.0, 97.0), 250.0 * sc, 0.3 + 0.6 * cover, sunH, 0.28, 0.44);
            float sharp = 1.0 - smoothstep(110.0 * sc, 460.0 * sc, mpp);
            float body = max(p1.x, p2.x * 0.7);
            float lit = mix(p1.y, p2.y, step(p1.x, p2.x * 0.7));
            // (ragged: a heap's outline pushed in and out, finer near enough to see)
            float soft = (texture2D(tNoise, wp / (420.0 * sc)).b - 0.5) * (0.4 + 0.5 * uSkyVar.z) + (texture2D(tNoise, wp / (130.0 * sc) + 0.37).g - 0.5) * 0.25 * uSkyVar.z * sharp;
            float thickK = clamp(body * (1.2 + 0.5 * deck) + soft * body * 1.6, 0.0, 1.0);
            thickK = thickK * thickK * (3.0 - 2.0 * thickK);
            float amount = mix(0.5 * cover, thickK * smoothstep(0.0, 0.3, cover), sharp) * (0.62 + 0.38 * uHigh.z);
            float belly = smoothstep(0.4, 1.0, thickK) * (0.45 + 0.55 * uSkyVar.y);
            float sunSide = lit * smoothstep(0.2, 0.8, thickK);
            vec3 under = mix(uLayerShade, uLayerShade * vec3(0.62, 0.66, 0.76), uSkyVar.y * (0.4 + 0.6 * deck));
            vec3 ac = mix(uMidLit, under, mix(0.4, belly * (1.0 - 0.7 * sunSide), sharp));
            col = mix(col, ac, amount * low * mix(0.86, 0.95, deck));
          }
          // ---- billows: rolls of cloud where the wind shears, rank on rank across the sky to the horizon — thick, each
          // with its belly in shade and its flank toward the sun lit, cauliflowered along its edges, broken here and
          // there along its length — or one long ribbon right across the sky
          if (uWaves.x > 0.004) {
            float t = rtLayerT(d, 3600.0);
            vec2 P = camW + d.xz * t + uLayerDrift.zw * 0.7;
            vec2 wd = vec2(cos(uWaves.y), sin(uWaves.y));
            float across = dot(P, wd);
            float along = dot(P, vec2(-wd.y, wd.x));
            float mpp = t * pix / max(d.y + 0.2, 0.2);
            float wob = texture2D(tNoise, vec2(along / 30000.0, across / 60000.0) + 0.4).r;
            float c;
            vec3 wc;
            if (uWaves.w > 0.5) {
              // (a ribbon a kilometre wide, tens of kilometres long, straight but for a slow wander, frayed at its edges)
              float off = across - 2400.0 + (wob - 0.5) * 1800.0;
              float fray = texture2D(tNoise, vec2(along / 2600.0, across / 900.0)).g;
              c = (1.0 - smoothstep(260.0, 640.0, abs(off) + (fray - 0.5) * 420.0)) * smoothstep(0.25, 0.5, texture2D(tNoise, vec2(along / 90000.0, 0.3)).b + 0.2);
              float lit = smoothstep(-300.0, 300.0, off * sign(dot(wd, sunH)));
              wc = mix(uLayerShade, uMidLit, 0.3 + 0.7 * lit);
            } else {
              float ph = across / uWaves.z + (wob - 0.5) * 3.0;
              float sharp = 1.0 - smoothstep(uWaves.z * 0.12, uWaves.z * 0.4, mpp);
              // (1 along a roll's middle; its edges pushed in and out at two sizes)
              float roll = 0.5 + 0.5 * cos(ph * 6.2832);
              float e1 = texture2D(tNoise, vec2(along / 1700.0, across / 900.0)).g - 0.5;
              float e2 = texture2D(tNoise, vec2(along / 430.0, across / 270.0)).b - 0.5;
              float body = roll + e1 * (0.3 + 0.5 * uSkyVar.z) + e2 * 0.24 * sharp;
              // (each roll broken along its length in its own places; the field of them thinning out at its edge)
              float gaps = smoothstep(0.2, 0.5, texture2D(tNoise, vec2(along / 7000.0, floor(ph) * 0.37)).b + 0.3 * uSkyVar.y);
              float env = smoothstep(0.36, 0.6, texture2D(tNoise, P / 70000.0 + vec2(21.0, uTime * 0.0004)).a + 0.2 * uWaves.x);
              float thickK = smoothstep(0.5 - 0.22 * uSkyVar.y, 0.86, body) * gaps;
              c = mix(0.42, thickK, sharp) * env;
              float flank = 0.5 + 0.5 * sin(ph * 6.2832) * sign(dot(wd, sunH));
              float belly = smoothstep(0.35, 1.0, thickK) * (0.5 + 0.5 * uSkyVar.y);
              vec3 under = mix(uLayerShade, uLayerShade * vec3(0.6, 0.64, 0.74), uSkyVar.y * 0.8);
              wc = mix(uMidLit, under, mix(0.45, belly * (1.0 - 0.75 * flank), sharp));
            }
            col = mix(col, wc, c * uWaves.x * low * 0.94);
          }
          // a lenticular stack over a peak: lenses one on another, smooth, the top of each lit, its rim catching the light
          if (uLens.w > 0.01) {
            float az = atan(d.z, d.x);
            float daz = atan(sin(az - uLens.x), cos(az - uLens.x));
            float el = asin(clamp(d.y, -1.0, 1.0));
            float lens = 0.0;
            float topLit = 0.0;
            // (three lenses stacked, each a flattened ellipse with a crisp upper rim and a softer belly, a thin gap of sky
            // between them; the upper side of each lit, the belly in shade; the stack a little shorter each lens up)
            for (int i = 0; i < 3; i++) {
              float fi = float(i);
              float wi = uLens.z * (1.0 - 0.2 * fi);
              float hi = uLens.z * 0.2 * (1.0 - 0.12 * fi);
              float yc = uLens.y + fi * hi * 1.7;
              float u = daz / wi;
              float v = (el - yc) / hi;
              // (flatter underneath: a lens rides on a level base)
              float vv = v < 0.0 ? v * 1.35 : v;
              float e = u * u + vv * vv;
              float l = (1.0 - smoothstep(v > 0.0 ? 0.9 : 0.7, 1.0, e)) * (1.0 - 0.1 * fi);
              if (l > lens) {
                lens = l;
                topLit = smoothstep(-0.55, 0.45, v) * (0.8 + 0.2 * (1.0 - abs(u)));
              }
            }
            vec3 lc = mix(uLayerShade, uMidLit, 0.22 + 0.78 * topLit * (0.55 + 0.45 * toSun));
            col = mix(col, lc, lens * uLens.w * 0.95);
          }
        }
        // ---- noctilucent clouds: in a cold country's summer twilight, an electric blue lacework low over the sun's
        // side of the sky, lit from below the horizon
        if (uNlc > 0.01 && d.y > 0.0) {
          vec2 sunH = normalize(uSunDisc.xz + vec2(1e-4, 0.0));
          float side = smoothstep(0.1, 0.8, dot(normalize(d.xz + 1e-5), sunH));
          vec2 pn = d.xz / (d.y + 0.05);
          // (fine bands, rippled, in patches: brightest low, gone a fifth of the way up)
          float bands = 0.5 + 0.5 * sin(pn.x * 13.0 + pn.y * 4.0 + texture2D(tNoise, pn * 0.7).r * 9.0 + uTime * 0.04);
          float lace = texture2D(tNoise, vec2(pn.x * 0.9 + uTime * 0.003, pn.y * 3.4)).g * 0.55 + bands * 0.45;
          float patchN = smoothstep(0.4, 0.62, texture2D(tNoise, pn * 0.18 + 0.3).b);
          float n = smoothstep(0.62, 0.86, lace) * patchN * side * smoothstep(0.02, 0.06, d.y) * (1.0 - smoothstep(0.1, 0.3, d.y));
          col += vec3(0.32, 0.64, 1.0) * n * uNlc * 0.55;
        }

        // ---- cumulus (C1–C3 dual-texture relay with real-time sky lighting & moon-rimmed night wisps)
        if (uCloudsOn > 0.5 && d.y > 0.0) {
          vec4 c = rtSampleClouds(d, sd);
          col = col * (1.0 - c.a) + c.rgb;
        }
        // ---- the bank: a row of low heaps far off, flat underneath, lumpy on top, lit where they face the sun
        if (uBank > 0.01 && d.y > -0.01 && d.y < 0.12) {
          float az = atan(d.z, d.x);
          float there = smoothstep(0.38, 0.62, fbm(vec2(az * 1.6 + 7.0, 2.3)));
          float lumps = fbm(vec2(az * 9.0, 0.7)) * 0.65 + fbm(vec2(az * 31.0, 5.1)) * 0.35;
          float top = (0.01 + 0.085 * there * lumps * 1.3) * uBank;
          float inBank = (1.0 - smoothstep(top - 0.0015, top + 0.0015, d.y)) * step(0.004, top);
          // Each heap is lit from above — its upper part white, more of it towards the sun, the line
          // between light and shade wandering with the heap's own lumps — over a body in the pale
          // blue shade and a deeper flat base. (A lit rim of even thickness read as a white outline
          // drawn along a far mountain range.) So far off, the air has taken a good part of it.
          float sunSide = dot(normalize(d.xz + 1e-4), normalize(uSunDisc.xz + 1e-4)) * 0.5 + 0.5;
          float up = d.y / max(top, 1e-4);
          float edge = mix(0.74, 0.4, sunSide) + 0.3 * (fbm(vec2(az * 23.0 + 1.7, 3.3)) - 0.5);
          float lit = smoothstep(edge - 0.03, edge + 0.03, up);
          vec3 bank = mix(uBankShade, uBankLit, lit);
          bank = mix(mix(uBankShade, uHorizon, 0.35), bank, smoothstep(0.0, 0.006, d.y));
          col = mix(col, mix(bank, uHorizon, 0.3), inBank);
        }
        // ---- an overcast deck: one soft sheet with darker bellies. Weather brings its own: a front that
        // comes on from where the storm stands, a ragged shelf with a pale lip, dark behind it, rain hanging under
        if ((uDeck.x > 0.01 || uStorm.z > 0.002) && d.y > -0.02) {
          vec2 pl = d.xz / (d.y + 0.15);
          vec2 uv = pl * 0.6 + uDeck.zw;
          float n = fbm(uv) * 0.7 + fbm(uv * 2.6 + 3.0) * 0.3;
          float belly = floor(smoothstep(0.35, 0.72, n) * 2.0 + 0.5) / 2.0;
          vec3 deck = mix(uDeckLit, uDeckShade, belly * 0.8 + uDeck.y * 0.3);
          float cover = smoothstep(0.0, 0.1, d.y + 0.02) * uDeck.x;
          float hazeAmt = smoothstep(0.25, 0.0, d.y) * 0.6;
          if (uStorm.z > 0.002) {
            float along = dot(pl, uStorm.xy);
            float edge = mix(7.6, -7.6, uStorm.z) + (n - 0.5) * 2.4 + (fbm(pl * 0.35 + 5.0) - 0.5) * 2.0;
            float inFront = smoothstep(edge - 0.35, edge + 0.3, along) * smoothstep(-0.01, 0.035, d.y);
            float deep = smoothstep(edge, edge + 4.5, along);
            vec3 body = mix(deck, uDeckShade * 0.58, deep * 0.85);
            body = mix(body, uDeckLit * 1.08, (1.0 - smoothstep(0.0, 0.8, along - edge)) * 0.55);
            // Far off the weather stands as a wall: a dark mass heaped on the horizon where it is coming
            // from, lumpy on top, its rim catching the light — long before the shelf reaches overhead
            vec2 hd = normalize(d.xz + 1e-5);
            float toward = dot(hd, uStorm.xy);
            float az = atan(d.z, d.x);
            float lump = fbm(vec2(az * 5.0 + 1.3, 0.7)) * 0.6 + fbm(vec2(az * 17.0, 4.1)) * 0.4;
            float yTop = (0.035 + 0.55 * uStorm.z) * smoothstep(-0.15, 0.6, toward) * (0.65 + 0.7 * lump);
            float inWall = (1.0 - smoothstep(yTop - 0.014, yTop + 0.004, d.y)) * step(0.006, yTop) * smoothstep(-0.02, 0.008, d.y);
            float upW = clamp(d.y / max(yTop, 1e-3), 0.0, 1.0);
            vec3 wall = mix(uDeckShade * 0.5, uDeckShade * 0.86, smoothstep(0.15, 0.9, upW));
            wall = mix(wall, uDeckLit * 1.1, smoothstep(0.84, 0.97, upW) * 0.75);
            body = mix(wall, body, inFront);
            float shelf = max(inFront, inWall);
            // rain hanging under the body of it: a dark curtain to the ground, a little paler in slanting streaks
            float streaks = smoothstep(0.46, 0.7, fbm(vec2(az * 13.0 + d.y * 9.0, 2.0 + uDeck.z)));
            float under = max(deep, inWall * smoothstep(0.1, 0.5, uStorm.z)) * (1.0 - smoothstep(0.02, 0.2, d.y)) * smoothstep(0.0, 0.5, toward + 0.2);
            body = mix(body, uDeckShade * (0.5 + 0.2 * streaks), under * (0.35 + 0.65 * uStorm.w));
            deck = mix(deck, body, shelf);
            cover = max(cover, shelf);
            // (the horizon's haze does not brighten the storm's own foot)
            hazeAmt *= 1.0 - 0.85 * shelf * smoothstep(-0.2, 0.3, toward);
          }
          col = mix(col, mix(deck, uHorizon, hazeAmt), cover);
        }
        // ---- lightning: a drawn bolt, a trunk that wanders down from the cloud and one branch
        if (uBolt.w > 0.01) {
          vec2 hd = normalize(d.xz + 1e-5);
          float facing = dot(hd, uBolt.xy);
          if (facing > 0.5) {
            float x = dot(hd, vec2(-uBolt.y, uBolt.x));
            float y = d.y;
            float top = 0.34 + 0.1 * fract(uBolt.z * 0.37);
            float pin = smoothstep(top, top - 0.12, y);
            float path = ((vnoise(vec2(y * 11.0, uBolt.z)) - 0.5) * 0.15 + (vnoise(vec2(y * 37.0, uBolt.z + 7.0)) - 0.5) * 0.045 + (vnoise(vec2(y * 110.0, uBolt.z + 3.0)) - 0.5) * 0.014) * pin;
            float dx = abs(x - path);
            float inSpan = step(y, top) * step(-0.01, y);
            float core = (1.0 - smoothstep(0.0009, 0.0026, dx)) * inSpan;
            // the branch leaves the trunk part of the way down and runs off to one side, thinner
            float y0 = top * (0.45 + 0.3 * fract(uBolt.z * 1.71));
            float sideways = fract(uBolt.z * 2.93) > 0.5 ? 1.0 : -1.0;
            float bpath = path + sideways * (y0 - y) * (0.5 + 0.4 * vnoise(vec2(y * 23.0, uBolt.z + 11.0)));
            float bcore = (1.0 - smoothstep(0.0006, 0.0018, abs(x - bpath))) * step(y, y0) * step(y0 - top * 0.3, y);
            float glow = exp(-dx * dx / 0.0035) * inSpan;
            col += vec3(0.82, 0.88, 1.0) * (core * 6.0 + bcore * 3.5 + glow * 0.5) * uBolt.w;
          }
        }
        col += vec3(0.6, 0.65, 0.8) * uFlash * 0.6;

        // below the horizon the air takes over: no hard edge
        col = mix(col, uFogColor, smoothstep(0.0, -0.08, d.y));
        gl_FragColor = vec4(col, 0.25);
      }`,
  });
}
