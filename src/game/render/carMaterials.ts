/**
 * ModCar materials (docs/MODCAR.md §6, specs/art/CAR_LOOK.md): the anime-industrial car look inside our
 * cel / painterly world (STYLE.md: cars are "cel + ink" against the painted background).
 *
 * The GLB models carry no shading of their own: every material is recognised by its NAME and swapped
 * for one of ours (`applyCarMaterials`). One `CarLook` holds the materials of one car, shared by all of
 * its meshes: a car costs one draw call per mesh and material, never one material per part.
 *
 * Per-instance colour and wear come from uniforms (a part drawn on its own: a door, a part in the hand)
 * AND from vertex attributes (a merged mesh of many parts): `aPaint` (vec3, linear colour), `aWear`
 * (vec4: dirt, rust, faded paint, crust, added to the car's own) and `aPartId` (float, 1…: which part a vertex
 * belongs to, for the highlight of one part inside a merged mesh). See carMerge.ts.
 *
 * Wear comes in layers, from the top: dirt (dust and mud, the sponge's), crust (caked grime and scale, the
 * scraper's), rust (the wire brush's), and faded paint. A part being cleaned has a grime mask (setGrime,
 * src/game/modcar/grime.ts): what is left of the dirt, crust and rust at each texel of its MASK UVs (the
 * models' TEXCOORD_1, or 0 without another map: `aMaskUv`), and where it is wet; it stands in for the
 * look's own amounts there, so a scraper's stroke leaves a clean band. setGrimeShow lights up the dirt still
 * left; setGrimeFlash makes one of the look's units (a side of a body, its windscreen) flash as it comes clean.
 *
 * Shading families (one program each, the rest is uniforms):
 *   PAINT  paint, paint_b, ceramic  cel diffuse (lit tone, a separately tuned saturated shade tone, one clean
 *                                   terminator) + the world mirrored as hard bands + a crisp sun spot + rim
 *   METAL  chrome, steel, alu       the same bands, high contrast for chrome, soft over grey cel for the others
 *   MATTE  trim, rubber, rust, fabric, leather, wood, plastic_int (interior ones lit as a closed cabin)
 *   GLASS  glass, glass_dark        dark see-through tint, the bands, diagonal streaks; keeps the ink mask
 *   LENS   lens_head/_tail/_amber   clear coloured glass over the reflector when off, a glowing face when on
 *   GAUGE  gauge                    a dial painted from the UVs, lit at night
 *   EMIT   emit                     self-lit
 * Everything goes through the shared light of the world: rtShadow (cast shadows), rtHeadlight (beams),
 * rtFog, the cabin lamp, a room's light where there is one (the garage); and opaque parts write the alpha
 * ids the frame pass inks (frame.ts). The world's weather (uWeather) wets the outside of the car — beads
 * near the eye, a deeper colour and more gloss — and its snow settles on the roof; a room or setShelter()
 * keeps both off. The part one is looking at (setHighlight) gets a lit rim and a lit outline.
 */
import * as THREE from 'three';
import { skyUniforms } from '../env/sky';
import { GLSL_COMMON, GLSL_FRAGMENT_PARS, GLSL_VERTEX_MAIN, GLSL_VERTEX_PARS, globals } from './shaderlib';
import { LAYER_SHADOW_FAR, LAYER_SHADOW_NEAR } from './shadow';
import { headlightGlintZeroShader, HEADLIGHT_ZERO_ENABLED } from './lightZeroShader';
import { uniformWearColorShader, UNIFORM_WEAR_COLOR_ENABLED } from './zeroWearUniformShader';
import { PATTERN_LITERAL_ENABLED, registerCarPatternLiteral } from './carPatternLiteral';

/** the conventional material names (tools/blender/lib/modcar.py MAT_NAMES) */
export const CAR_MATERIAL_NAMES = [
  'paint',
  'paint_b',
  'trim',
  'chrome',
  'steel',
  'alu',
  'rubber',
  'glass',
  'glass_dark',
  'lens_head',
  'lens_tail',
  'lens_amber',
  'fabric',
  'leather',
  'wood',
  'plastic_int',
  // (a living space's own — docs/V3/plan/finish.md §十一 1: the lining of its walls and ceiling, the covering of its
  // floor; each vehicle's in its own colour, CarLookOptions.bases)
  'lining',
  'lino',
  'gauge',
  'ceramic',
  'rust',
  'emit',
  // (the fillers' caps, added in the game: src/game/modcar/fillers.ts)
  'cap_oil',
  'cap_water',
] as const;

export type CarMaterialName = (typeof CAR_MATERIAL_NAMES)[number];

/** a material's own colour (linear), for a far car drawn in one material (render/carMerge.ts, the far level) */
export function carMaterialBase(name: string): [number, number, number] {
  const n = carMaterialName(name);
  return n ? RECIPES[n].base : RECIPES.plastic_int.base;
}

const NAMES = new Set<string>(CAR_MATERIAL_NAMES);

/** 'paint.001' (Blender's duplicate) → 'paint'; anything that is not a conventional name → null */
export function carMaterialName(name: string): CarMaterialName | null {
  const n = name.trim().toLowerCase().replace(/\.\d+$/, '');
  return NAMES.has(n) ? (n as CarMaterialName) : null;
}

type Family = 'paint' | 'metal' | 'matte' | 'glass' | 'lens' | 'gauge' | 'emit';

/**
 * How each name is shaded. Colours are linear. look = (gloss, sun spot size as cos, rim, sheen);
 * pattern: 0 none, 1 cloth weave, 2 leather grain, 3 wood grain, 4 rubber, 5 rusty metal, 6 plastic pebble.
 * wear: how much dirt, rust and fading may show on it (0…1 each), and crust (the dirt's when not given). ink:
 * a seed that keeps the ids of neighbouring materials apart.
 */
interface Recipe {
  family: Family;
  base: [number, number, number];
  look: [number, number, number, number];
  pattern?: number;
  cabin?: boolean;
  wear?: [number, number, number] | [number, number, number, number];
  ink: number;
  /** glass: tint; lens: the lamp's light */
  tint?: [number, number, number];
  opacity?: number;
}

const RECIPES: Record<CarMaterialName, Recipe> = {
  paint: { family: 'paint', base: [0.5, 0.06, 0.035], look: [1.0, 0.9975, 0.55, 0], wear: [1, 1, 1], ink: 0.0 },
  paint_b: { family: 'paint', base: [0.78, 0.74, 0.66], look: [1.0, 0.9975, 0.55, 0], wear: [1, 1, 1], ink: 0.31 },
  ceramic: { family: 'paint', base: [0.86, 0.87, 0.85], look: [0.75, 0.996, 0.4, 0], wear: [0.6, 0, 0], ink: 0.62 },
  chrome: { family: 'metal', base: [0.92, 0.94, 0.97], look: [1.0, 0.9992, 0.35, 0], wear: [0.7, 0.4, 0], ink: 0.5 },
  steel: { family: 'metal', base: [0.36, 0.37, 0.39], look: [0.45, 0.994, 0.2, 0], wear: [1, 1, 0], ink: 0.81 },
  alu: { family: 'metal', base: [0.62, 0.63, 0.64], look: [0.45, 0.99, 0.25, 0], wear: [1, 0.3, 0], ink: 0.12 },
  trim: { family: 'matte', base: [0.028, 0.03, 0.034], look: [0.18, 0.99, 0.3, 0.0], pattern: 6, wear: [1, 0, 0.5], ink: 0.25 },
  rubber: { family: 'matte', base: [0.03, 0.03, 0.033], look: [0.06, 0.97, 0.45, 0.25], pattern: 4, wear: [1, 0, 0.6], ink: 0.75 },
  rust: { family: 'matte', base: [0.3, 0.1, 0.035], look: [0.0, 0.98, 0.15, 0.0], pattern: 5, wear: [1, 0, 0], ink: 0.43 },
  fabric: { family: 'matte', base: [0.2, 0.12, 0.085], look: [0.0, 0.98, 0.0, 0.5], pattern: 1, cabin: true, ink: 0.93 },
  leather: { family: 'matte', base: [0.2, 0.075, 0.035], look: [0.25, 0.985, 0.2, 0.15], pattern: 2, cabin: true, ink: 0.56 },
  wood: { family: 'matte', base: [0.36, 0.17, 0.07], look: [0.4, 0.993, 0.2, 0.0], pattern: 3, cabin: true, ink: 0.68 },
  plastic_int: { family: 'matte', base: [0.07, 0.068, 0.07], look: [0.1, 0.985, 0.15, 0.1], pattern: 6, cabin: true, ink: 0.37 },
  // (a painted board lining: cream unless the vehicle says otherwise; a rubber floor covering: grey)
  // (pattern 7: the fabric-textured cream of Nomad Drive's campers on the walls, a warm dark grey on the ceiling)
  lining: { family: 'matte', base: [0.72, 0.66, 0.54], look: [0.04, 0.985, 0.08, 0.1], pattern: 7, cabin: true, ink: 0.06 },
  lino: { family: 'matte', base: [0.27, 0.28, 0.29], look: [0.08, 0.985, 0.12, 0.1], pattern: 6, cabin: true, ink: 0.47 },
  // (a window takes crust whole: a barn find's are caked over until scraped)
  glass: { family: 'glass', base: [0.012, 0.018, 0.024], look: [1.0, 0.9992, 0.0, 0], tint: [0.05, 0.08, 0.1], opacity: 0.33, wear: [0.6, 0, 0, 1], ink: 0.0 },
  glass_dark: { family: 'glass', base: [0.004, 0.006, 0.008], look: [1.0, 0.9992, 0.0, 0], tint: [0.012, 0.016, 0.02], opacity: 0.86, wear: [0.6, 0, 0, 1], ink: 0.0 },
  lens_head: { family: 'lens', base: [0.8, 0.82, 0.84], look: [1.0, 0.9992, 0.3, 0], tint: [1.0, 0.86, 0.62], opacity: 0.18, wear: [0.6, 0, 0], ink: 0.0 },
  // (its light a deep red: what little green there is comes up a lot in sRGB, and a tail lamp reads orange)
  lens_tail: { family: 'lens', base: [0.5, 0.02, 0.012], look: [1.0, 0.9992, 0.3, 0], tint: [1.0, 0.035, 0.018], opacity: 0.72, wear: [0.6, 0, 0], ink: 0.0 },
  lens_amber: { family: 'lens', base: [0.75, 0.3, 0.02], look: [1.0, 0.9992, 0.3, 0], tint: [1.0, 0.45, 0.05], opacity: 0.66, wear: [0.6, 0, 0], ink: 0.0 },
  gauge: { family: 'gauge', base: [0.8, 0.77, 0.68], look: [0.3, 0.99, 0.0, 0], cabin: true, ink: 0.18 },
  emit: { family: 'emit', base: [1.0, 0.78, 0.45], look: [0, 0, 0, 0], ink: 0.87 },
  // an engine's oil filler cap and a radiator's, the colours they have in a real engine bay
  cap_oil: { family: 'matte', base: [0.82, 0.5, 0.03], look: [0.3, 0.99, 0.3, 0.0], pattern: 6, wear: [1, 0, 0.5], ink: 0.25 },
  cap_water: { family: 'matte', base: [0.06, 0.24, 0.62], look: [0.3, 0.99, 0.3, 0.0], pattern: 6, wear: [1, 0, 0.5], ink: 0.25 },
};

/**
 * Uniforms the whole scene shares with car materials: what the ground under the cars looks like in
 * their reflections (the game sets it from the road and the country; the viewer from its floor).
 */
export const carEnvUniforms = {
  uCarGround: { value: new THREE.Color(0.2, 0.21, 0.17) },
  /** debug views for modellers (viewer ?debug=): 0 off, 1 baked AO, 2 flat colour per material, 3 normals */
  uCarDebug: { value: 0 },
  /** the dirt still left on every car, lit up (the H key): 0…1 */
  uGrimeShow: { value: 0 },
  /** the grime measure's pass (grime.ts): 1 = the glass, 0 = the rest */
  uMeasureGlass: { value: 0 },
  /** a spray can's brush on a surface (docs/V3/plan/hands.md §六): on, its middle and normal (render space), radius, colour (linear), the rim's warning */
  uBrushOn: { value: 0 },
  uBrushC: { value: new THREE.Vector3() },
  uBrushN: { value: new THREE.Vector3(0, 1, 0) },
  uBrushR: { value: 0.18 },
  uBrushColor: { value: new THREE.Color(1, 1, 1) },
  uBrushWarn: { value: 0 },
};

export interface CarLookOptions {
  /** main paint (paint) and second paint (paint_b), sRGB hex or THREE.Color */
  paint?: THREE.ColorRepresentation;
  paint2?: THREE.ColorRepresentation;
  /** 0…1 for the whole car (merged meshes add their own per vertex) */
  dirt?: number;
  rust?: number;
  wear?: number;
  crust?: number;
  /** height of the painted body above its ground (m): where the mirrored horizon runs along its sides.
   *  Default: measured from the paint meshes at apply() (roof loads and antennas left out) */
  bodyHeight?: number;
  /**
   * A painted thing that is not a car (a building's plaster, a place's cupboards, its doors): its paint's gloss and
   * rim this share of a car's clear coat (default 1)
   */
  matte?: number;
  /** its own colour for a material that has one by the vehicle (a living space's lining and floor covering): sRGB hex by the material's name */
  bases?: Partial<Record<CarMaterialName, number>>;
}

export interface CarLights {
  /** 0 off, 1 low beam, 2 high beam */
  head?: number;
  /** tail lamps on (with the head lamps) */
  tail?: boolean;
  /** brake lamps 0…1 */
  brake?: number;
  turnLeft?: boolean;
  turnRight?: boolean;
  /** reversing lamps: the white lens_head segments at the back of the car */
  reverse?: boolean;
  /** instrument lighting 0…1; −1 = with the head lamps */
  dash?: number;
}

// ------------------------------------------------------------------------------------------ GLSL

const GLSL_CAR_VERTEX = /* glsl */ `
  ${GLSL_VERTEX_PARS}
  uniform mat4 uWorldToCar;
  varying vec3 vObj;    // object-space position: patterns stick to the part
  varying vec3 vObjN;   // object-space normal (triplanar patterns)
  varying vec3 vCar;    // position in the car's frame: height above its ground for dirt
  varying float vAO;    // baked ambient occlusion (vertex colour)
  varying float vShowGrime;
  varying vec2 vUv;
  #ifdef RT_VPAINT
  attribute vec3 aPaint;
  varying vec3 vPaint;
  #endif
  #ifdef RT_VWEAR
  attribute vec4 aWear;
  varying vec4 vWear;
  #endif
  #ifdef RT_VPART
  attribute float aPartId;
  varying float vPartId;
  #endif
  #ifdef RT_MASK
  attribute vec2 aMaskUv;
  varying vec2 vMaskUv;
  #endif
  void main() {
    vec3 transformed = position;
    vec3 objNormal = normal;
    vObj = position;
    vObjN = normal;
    vUv = uv;
    #if defined(USE_COLOR) || defined(USE_COLOR_ALPHA)
    vAO = color.r;
    #else
    vAO = 1.0;
    #endif
    #if defined(RT_VPART) && defined(USE_COLOR_ALPHA)
    vShowGrime = color.a;
    #else
    vShowGrime = 1.0;
    #endif
    #ifdef RT_VPAINT
    vPaint = aPaint;
    #endif
    #ifdef RT_VWEAR
    vWear = aWear;
    #endif
    #ifdef RT_VPART
    vPartId = aPartId;
    #endif
    #ifdef RT_MASK
    vMaskUv = aMaskUv;
    #endif
    ${GLSL_VERTEX_MAIN}
    vCar = (uWorldToCar * rtWorld).xyz;
  }
`;

const GLSL_CAR_FRAGMENT = uniformWearColorShader(headlightGlintZeroShader(/* glsl */ `
  ${GLSL_FRAGMENT_PARS}
  ${GLSL_COMMON}
  uniform vec3 uBase;
  uniform vec4 uLook;          // gloss, sun spot (cos of its radius), rim, sheen
  uniform vec4 uWearMax;       // how much dirt, rust, fading, crust this material shows
  uniform vec4 uWear;          // the car's dirt, rust, fading, crust
  uniform float uGrimeOn;      // 1: the look has a grime mask (tGrime) for the meshes with MASK UVs
  uniform sampler2D tGrime;    // what is left of dirt, crust, rust (rgb) and the wet (a; 0 = no surface)
  uniform float uCoatOn;       // 1: the look has a coat of paint sprayed on (coat.ts)
  uniform sampler2D tCoat;     // the coat that has set: premultiplied sRGB colour (rgb), how thick (a)
  uniform sampler2D tCoatWet;  // the coat still wet, the same way
  uniform float uCoatBleed;    // rust painted over without grinding, coming back through (0…1)
  uniform vec2 uGrimeSize;     // its texels
  uniform float uGrimeKind;    // how the look's surface splits into units: 0 a part (its paint, its glass), 1 a body
  uniform vec2 uGrimeFlash;    // a unit coming clean: x how bright (0…1), y which unit (−1 all)
  uniform float uGrimeWet;     // how much of the sponge's wet is still there (it dries over the whole part at once)
  uniform float uGrimeShow;    // the dirt still left lit up (H): 0…1
  uniform float uBrushOn;      // a spray can's brush on a surface: its shadow drawn (docs/V3/plan/hands.md §六)
  uniform vec3 uBrushC;
  uniform vec3 uBrushN;
  uniform float uBrushR;
  uniform vec3 uBrushColor;
  uniform float uBrushWarn;
  uniform float uMeasureGlass; // the grime measure: 1 on its glass pass
  uniform float uPattern;
  uniform float uInkSeed;
  uniform vec4 uHighlight;     // rgb, strength 0…1
  uniform vec4 uSeeThrough;    // seen through: x how far (0…1), y 1 within uSeeBox (0: about the middle of the view; 2: drawn alone into a layer — its alpha how much it covers), zw the frame's size in pixels
  uniform vec4 uSeeBox;        // a box on the screen it is seen through in (the instruments behind the wheel): its middle, its half size (px)
  uniform float uHighlightId;  // merged meshes: the part to light (aPartId); < 0 = the whole material
  uniform vec3 uTint;          // glass: tint; lens: the lamp's light
  uniform float uOpacity;
  uniform float uLamp;         // gauge / emit: how bright the light behind is (0 = off)
  uniform vec4 uLampQ;         // lenses, by where they sit on the car: front left, front right, rear left, rear right
  uniform vec3 uCarGround;
  uniform float uCarDebug;
  uniform float uBodyHeight;
  uniform vec3 uCabinMin;
  uniform vec3 uCabinMax;
  uniform vec3 uBootMin;       // the boot's box in the car frame (min > max: none): its faces show no dirt
  uniform vec3 uBootMax;
  uniform float uShowHere;     // 1: the dirt left lit on this look (the one looked at with a cleaning tool)
  uniform float uShelter;      // 1 = under a roof: no rain on it, no snow
  uniform vec4 uWipe;          // the wipers (setWipe): x their cycle (0…1), y seconds a cycle (0: parked), z seconds for the rain to bead again, w the dirt they took off their arcs
  uniform vec4 uWiperP0;       // each blade (setWipers): its pivot (car frame), w the inner end of its reach (m)
  uniform vec4 uWiperN0;       //   the axis it turns about, w the outer end of its reach (0: no wiper)
  uniform vec4 uWiperU0;       //   where it rests (unit), w its sweep about the axis (rad)
  uniform vec4 uWiperP1;
  uniform vec4 uWiperN1;
  uniform vec4 uWiperU1;
  uniform mat4 uWorldToCar;
  uniform vec3 uZenith;
  uniform vec3 uMid;
  uniform vec3 uHorizon;
  uniform vec3 uGlow;
  uniform float uSunVis;
  uniform samplerCube tClouds;
  uniform float uCloudsOn;
  varying vec3 vObj;
  varying vec3 vObjN;
  varying vec3 vCar;
  varying float vAO;
  varying float vShowGrime;
  varying vec2 vUv;
  #ifdef RT_VPAINT
  varying vec3 vPaint;
  #endif
  #ifdef RT_VWEAR
  varying vec4 vWear;
  #endif
  #ifdef RT_VPART
  varying float vPartId;
  #endif
  #ifdef RT_MASK
  varying vec2 vMaskUv;
  #endif

  float rtLuma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

  // a hard step one pixel soft, so painted band edges neither crawl nor blur
  float rtStep(float x, float soft) {
    float w = fwidth(x) * 0.8 + soft;
    return smoothstep(-w, w, x);
  }

  // a band [a, b] of a repeating coordinate t (period 1), antialiased by w from the caller's fwidth(t):
  // fract(t) jumps at its seam, and its own derivative there would draw a hairline of half-lit pixels
  float rtBand(float t, float a, float b, float w) {
    float f = fract(t);
    return smoothstep(a - w, a + w, f) * (1.0 - smoothstep(b - w, b + w, f));
  }

  // patterns in the part's own space, projected three ways (a part has no useful UVs of its own)
  vec4 rtTriNoise(vec3 p, vec3 n, float metres) {
    vec3 w = abs(n);
    w = w * w * w;
    w /= (w.x + w.y + w.z + 1e-4);
    float k = 1.0 / metres;
    return texture2D(tNoise, p.yz * k) * w.x + texture2D(tNoise, p.xz * k + 0.37) * w.y + texture2D(tNoise, p.xy * k + 0.71) * w.z;
  }
  float rtTriStroke(vec3 p, vec3 n, float metres) {
    vec3 w = abs(n);
    w = w * w * w;
    w /= (w.x + w.y + w.z + 1e-4);
    float k = 1.0 / metres;
    return texture2D(tStrokes, p.yz * k).r * w.x + texture2D(tStrokes, p.xz * k + 0.29).r * w.y + texture2D(tStrokes, p.xy * k + 0.53).r * w.z;
  }

  // ---- the world in a glossy body, as an anime painter lays it in: the sky in hard bands (palest just
  // over the horizon), the far land a dark band under it, then the ground. Masks and colours apart, so each
  // family puts them on its own way: paint lays them over its colour (most of a panel keeps it, the bands
  // run along the body and slide as the eye moves), chrome is nothing but them.
  struct CarEnv {
    vec3 bright;  // the band of sky just over the horizon
    vec3 upper;   // the open sky above it
    vec3 land;    // the far land, dark, under the horizon
    vec3 ground;  // the ground near the car
    float sky;    // 1 above the horizon
    float band;   // 1 in the bright band (with sky)
    float dark;   // 1 in the dark band (without sky)
    float line;   // a thin bright line on the horizon itself
    float cloud;  // a cloud in the sky part
  };
  // darkWidth: how far under the horizon the dark band reaches (paint: wide, the lower body reads darker;
  // chrome: a thin dark line, then the lit ground — a flat chrome mirror is not black)
  CarEnv rtCarEnv(vec3 R, float soft, float clouds, float darkWidth) {
    CarEnv e;
    float h = R.y;
    // the far land: rolling hills and over them a line of trees in rounded bumps, a painted silhouette that
    // stays put in the world — along a flank the horizon is a landscape sliding past, not a ruler line
    // (the bumps from the noise round a circle: one loop of the azimuth, no seam; blurred: crowns, not spikes)
    float az = atan(R.z, R.x);
    vec2 rs = normalize(R.xz + vec2(1e-5));
    float trees = clamp((texture2D(tNoise, rs * 0.6 + 0.5, 1.5).g - 0.42) * 0.24, 0.0, 0.075);
    // (where the body wraps round a corner the whole tree line is squeezed into a few pixels and would hang
    // off the horizon like drips: there it is a plain horizon)
    trees *= 1.0 - smoothstep(0.002, 0.008, length(fwidth(rs)));
    float hills = 0.007 * sin(az * 2.0 + 1.3) + 0.004 * sin(az * 5.0 + 0.4) - 0.012;
    float x = h - hills - trees;
    // (the band's top and the near ground's edge are the open sky and the plain: no trees on them)
    float xo = h - hills;
    // the sky is brightest round the sun: the band swells towards it and dims away from it, so it changes
    // along the body instead of running round it like a painted stripe
    vec2 ss = normalize(uSunDir.xz + vec2(1e-5));
    float toSun = dot(rs, ss) * 0.5 + 0.5;
    e.bright = (mix(uHorizon, vec3(rtLuma(uHorizon)), 0.2) * 1.15 + uGlow * 0.25 * uSunVis * toSun * toSun) * (0.78 + 0.34 * toSun);
    // at night the band is what is left of the sky's light along the horizon: lifted a little and cooled, so
    // a car keeps its shape under the moon instead of going flat
    float night = 1.0 - smoothstep(-0.12, 0.04, uSunDir.y);
    e.bright *= 1.0 + 0.3 * night;
    e.bright += vec3(0.012, 0.018, 0.034) * night;
    e.upper = mix(uMid, uZenith, smoothstep(0.42, 0.85, h));
    // the sky's own clouds, as the dome draws them (hard-edged already): a hood mirrors them
    e.cloud = 0.0;
    if (uCloudsOn > 0.5 && h > -0.02 && clouds > 0.01) {
      vec4 cl = textureCube(tClouds, vec3(R.x, max(h, 0.02), R.z));
      cl *= clouds;
      e.upper = e.upper * (1.0 - cl.a) + cl.rgb;
      e.bright = e.bright * (1.0 - cl.a * 0.6) + cl.rgb * 0.6;
      e.cloud = cl.a;
    }
    e.land = mix(uHereForest, uCarGround, 0.35) * (uSkyColor * 0.55 + uSunColor * 0.06);
    e.ground = uCarGround * (uSkyColor * 0.7 + uSunColor * 0.22 * smoothstep(-0.1, 0.3, uSunDir.y));
    e.sky = rtStep(x, soft);
    e.band = 1.0 - rtStep(xo - 0.3, soft);
    e.dark = 1.0 - rtStep(-xo - darkWidth, soft);
    e.line = e.sky * (1.0 - rtStep(x - 0.02, soft));
    // in a room (the starting garage) the gloss mirrors the room: its door and windows bright, the rest dim
    float room = rtInRoom(vPos);
    if (room > 0.0) {
      vec3 rm = rtRoomMirror(vPos, R);
      e.upper = mix(e.upper, rm, room);
      e.bright = mix(e.bright, rm, room);
      e.land = mix(e.land, rm * 0.7, room);
      e.ground = mix(e.ground, rm, room);
      e.cloud *= 1.0 - room;
    }
    return e;
  }

  // Inside the cabin a polished thing mirrors the room, not the open country: dark lining, the windows as a
  // band of daylight round it, the lamp overhead at night.
  vec3 rtCabinEnv(vec3 R) {
    float lum = dot(uSkyColor, vec3(0.333));
    vec3 room = uCabinAmb * lum * 0.35 + uCabinLamp * 0.15;
    float window = rtStep(R.y + 0.08, 0.002) * (1.0 - rtStep(R.y - 0.38, 0.002));
    vec3 c = mix(room, mix(uHorizon, uMid, 0.3) * 0.7, window);
    return c + uCabinLamp * 0.9 * rtStep(R.y - 0.6, 0.002);
  }

  // a crisp sun spot and a soft halo round it, as the clear coat mirrors them
  float rtSunSpot(vec3 R, float cosR) {
    float d = dot(R, uSunDir);
    return smoothstep(cosR, cosR + (1.0 - cosR) * 0.35, d) + 0.12 * smoothstep(1.0 - (1.0 - cosR) * 9.0, 1.0, d);
  }

  // ---- wear: hand-painted masks, not photographs of dirt
  // Dirt as a painter puts it on a car, in broad shapes with brushed edges (never a speckle):
  //   mud   splashed up from the wheels: a hem along the bottom with a ragged top, higher the dirtier
  //   dust  over the rest, thicker low down and in the crevices, in long runs where rain streaked it
  void rtDirtMasks(float amount, vec3 p, vec3 n, float height, float ao, out float dust, out float mud) {
    float brush = rtTriStroke(p, n, 0.9) - 0.5;
    float big = rtTriNoise(p, n, 2.4).r - 0.5;
    // Low-dirt showcase vehicles (0.05..0.15) stay free of heavy wheel-arch mud hems;
    // mud splash only forms once dirt exceeds light road film (> 0.16) and ramps up for wrecks.
    float mudOn = smoothstep(0.16, 0.42, amount);
    float hem = amount * 0.62 - 0.08 + (big * 0.26 + brush * 0.12) * mix(0.25, 1.0, mudOn);
    mud = rtStep(hem - height, 0.006) * step(0.16, amount);
    // rain runs: noise stretched down the side of the part (its own vertical), fine across, long down
    vec2 side = abs(n.x) > abs(n.z) ? p.zy : p.xy;
    float runs = texture2D(tNoise, side * vec2(1.6, 0.12)).g - 0.5;
    float low = 1.0 - smoothstep(0.05, 1.35, height);
    float d = amount * (0.42 + 0.5 * low) + (1.0 - ao) * 0.55 * amount + runs * 0.45 * amount * (1.0 - abs(n.y)) + brush * 0.25 * amount + big * 0.2 * amount;
    dust = rtStep(d - 0.52, 0.02) * 0.6 + rtStep(d - 0.75, 0.02) * 0.3;
    dust *= step(0.02, amount);
  }
  // Rust starts in the crevices, along the bottom of panels and round the arches, eats outwards in big
  // blotches, and lifts the paint round its edge (a pale blistered rim)
  float rtRust(float amount, vec3 p, vec3 n, float height, float ao, out float rim) {
    float patches = rtTriNoise(p, n, 2.2).g - 0.5;
    float ragged = rtTriStroke(p + 3.7, n, 0.7) - 0.5;
    float field = 0.48 * (1.0 - ao) + 0.32 * (1.0 - smoothstep(0.18, 0.8, height)) + patches * 0.62 + ragged * 0.16;
    // Clean showcase vehicles (rust <= 0.06) remain spotless; weathered wrecks break out boldly above 0.07.
    float thr = 0.94 - amount * 1.06;
    float rustOn = step(0.07, amount);
    rim = rtStep(field - thr + 0.045, 0.004) * rustOn;
    return rtStep(field - thr, 0.004) * rustOn;
  }
  // Crust: grime caked on over years (a barn find, a wreck): whole from 0.55 or so, a dusty coat over
  // everything; thinner (a scraper's first pass), it breaks into blotches with ragged edges that keep to the
  // crevices and the bottom; a darker rim just inside its edge reads as its thickness.
  float rtCrust(float amount, vec3 p, vec3 n, float height, float ao, out float rim) {
    float blot = rtTriNoise(p, n, 0.55).r - 0.5;
    float fine = rtTriStroke(p + 1.3, n, 0.22) - 0.5;
    float field = amount * 1.6 + blot * 0.45 + fine * 0.16 + (1.0 - ao) * 0.25 + (1.0 - smoothstep(0.2, 1.0, height)) * 0.12;
    float c = rtStep(field - 0.55, 0.006) * step(0.02, amount);
    rim = c * (1.0 - rtStep(field - 0.62, 0.006));
    return c;
  }
  // its colour: dried dirt in two browns, paler where dust settled on what faces up, dark cracks through it,
  // lit as dirt is
  vec3 rtCrustColor(vec3 p, vec3 n, vec3 light, float rim) {
    float t = rtTriNoise(p, n, 0.4).g;
    vec3 c = mix(vec3(0.15, 0.115, 0.08), vec3(0.25, 0.2, 0.14), rtStep(t - 0.45, 0.01));
    c = mix(c, vec3(0.37, 0.32, 0.25), smoothstep(0.25, 0.85, n.y) * 0.7);
    float crack = rtStep(rtTriStroke(p + 4.1, n, 0.12) - 0.72, 0.004);
    c = mix(c, c * 0.42, crack * 0.8);
    c *= 1.0 - 0.3 * rim;
    return c * light;
  }
  // a pane's crust where it is thin: a film (0…0.85) by how much of it there is
  float rtGlassFilm(float amount) {
    float a = clamp(amount * 1.7, 0.0, 1.0);
    return 0.85 * a * a * (3.0 - 2.0 * a);
  }
  // and how caked it is (the blotches' amount): only the upper half of the crust a pane can carry
  float rtGlassThick(float amount) {
    return clamp((amount * 1.7 - 0.5) * 2.0, 0.0, 1.0);
  }
  #ifdef RT_MASK
  // the grime mask at a point: a bilinear tap that leaves out the texels off every island (alpha 0), so the
  // islands' edges never take in what lies beside them (no seams). w < 0: no surface here, use the amounts
  vec4 rtGrimeTap(vec2 uv) {
    // (a piece without a mask merged with ones that have it: its UVs are −1)
    if (uv.x < -0.5) return vec4(-1.0);
    vec2 p = uv * uGrimeSize - 0.5;
    vec2 i = floor(p);
    vec2 f = p - i;
    vec2 t0 = (i + 0.5) / uGrimeSize;
    vec2 dx = vec2(1.0 / uGrimeSize.x, 0.0);
    vec2 dy = vec2(0.0, 1.0 / uGrimeSize.y);
    vec4 a = texture2D(tGrime, t0);
    vec4 b = texture2D(tGrime, t0 + dx);
    vec4 c = texture2D(tGrime, t0 + dy);
    vec4 d = texture2D(tGrime, t0 + dx + dy);
    float wa = (1.0 - f.x) * (1.0 - f.y) * step(0.002, a.a);
    float wb = f.x * (1.0 - f.y) * step(0.002, b.a);
    float wc = (1.0 - f.x) * f.y * step(0.002, c.a);
    float wd = f.x * f.y * step(0.002, d.a);
    float w = wa + wb + wc + wd;
    if (w < 1e-4) return vec4(-1.0);
    return (a * wa + b * wb + c * wc + d * wd) / w;
  }
  #endif
  // which unit of the look a point is in, by its normal in the car's frame (+x forward, +y up, +z right):
  // a part has its paint (0) and its glass (1); a body its front, back, left, right, top (0…4), its windscreen,
  // back window, left and right windows (5…8), and what faces down (9, no unit)
  float rtGrimeUnit(vec3 nc, float glass) {
    if (uGrimeKind < 0.5) return glass;
    if (glass > 0.5) {
      if (abs(nc.x) > 0.3) return nc.x > 0.0 ? 5.0 : 6.0;
      return nc.z < 0.0 ? 7.0 : 8.0;
    }
    vec3 a = abs(nc);
    if (a.y >= a.x && a.y >= a.z) return nc.y > 0.0 ? 4.0 : 9.0;
    if (a.x >= a.z) return nc.x > 0.0 ? 0.0 : 1.0;
    return nc.z < 0.0 ? 2.0 : 3.0;
  }

  // bare rusty iron in two painted tones (dark scale, orange bloom) and a few pits, lit as the rest
  vec3 rtRustColor(vec3 p, vec3 n, vec3 light, float ao) {
    float t = rtTriNoise(p, n, 0.9).b * 0.75 + (rtTriStroke(p, n, 0.35) - 0.5) * 0.5;
    vec3 c = mix(vec3(0.075, 0.028, 0.013), vec3(0.3, 0.1, 0.028), rtStep(t - 0.5, 0.01));
    c = mix(c, vec3(0.42, 0.17, 0.05), rtStep(t - 0.68, 0.01) * 0.7);
    return c * light * mix(0.6, 1.0, ao);
  }

  // ink: an id below the paint finish's 0.23, from the material and its colour: neighbouring parts of
  // different materials or colours get a line between them (frame.ts inkAt)
  // (0.04…0.19: above them 0.206…0.228 is the cabin's own band when it is seen from outside, see main)
  float rtCarInk(vec3 base) {
    return 0.04 + 0.15 * fract(uInkSeed + fract(dot(floor(base * 23.0 + 0.5), vec3(0.1031, 0.1137, 0.0973)) * 7.0) * 0.43);
  }

  // ---- the weather on the outside of a car
  // Rain as a painter dots it in: beads on the waxed coat, each a little lens — a drop of deeper colour, a
  // white fleck at its top where it mirrors the sky, the light it gathers glowing in its lower edge. Round
  // beads in a jittered grid on the face's own plane (the dominant axis of the part's normal: up on a side is
  // up in the grid, so every fleck sits at the top of its bead), two sizes. Only near: farther off they would
  // fizz, and the wet gloss says it on its own.
  // returns the bead's cover; light.x = the fleck, light.y = the glow in its lower edge
  float rtBeads(vec3 p, vec3 n, float amount, float dist, out vec2 light) {
    light = vec2(0.0);
    vec3 a = abs(n);
    vec2 q = a.y > max(a.x, a.z) ? p.xz : (a.x > a.z ? p.zy : p.xy);
    // (how much of the face one pixel spans, taken before any branch: a derivative needs the whole quad)
    float px = length(fwidth(q));
    float near = 1.0 - smoothstep(2.2, 4.5, dist);
    if (near <= 0.0) return 0.0;
    float cover = 0.0;
    for (int k = 0; k < 2; k++) {
      float cells = k == 0 ? 30.0 : 19.0;
      vec2 g = q * cells + float(k) * 17.31;
      vec4 h = rtHash4(floor(g));
      vec2 f = fract(g);
      // (fewer, bigger beads in the second grid; more of both the wetter it is)
      float here = step(h.z, amount * (k == 0 ? 0.42 : 0.28));
      vec2 c = 0.3 + 0.4 * h.xy;
      float r = mix(0.13, 0.27, h.w);
      vec2 o = (f - c) / r;
      float d = length(o);
      float pw = px * cells / r * 0.6;
      float b = (1.0 - smoothstep(0.97 - pw, 1.03 + pw, d)) * here;
      cover = max(cover, b);
      float fd = length(o - vec2(-0.3, 0.36)) / 0.26;
      float fw = pw / 0.26 + 0.03;
      light.x = max(light.x, (1.0 - smoothstep(1.0 - fw, 1.0 + fw, fd)) * here);
      light.y = max(light.y, b * smoothstep(0.45, 0.85, d) * smoothstep(0.1, 0.7, -o.y));
    }
    light *= near;
    return cover * near;
  }

  // how much of a point (car frame) lies in a wiper blade's arc (soft at its edges), and where in the sweep it
  // lies: 0 where the blade rests … 1 at the far end
  float rtWiperIn(vec3 p, vec4 P, vec4 N, vec4 U, out float at) {
    at = 0.0;
    if (N.w <= 0.0 || abs(U.w) < 1e-3) return 0.0;
    vec3 d = p - P.xyz;
    float h = dot(d, N.xyz);
    vec3 q = d - h * N.xyz;
    float r = length(q);
    if (r < 1e-4) return 0.0;
    at = atan(dot(q, cross(N.xyz, U.xyz)), dot(q, U.xyz)) / U.w;
    float soft = 0.012;
    float sa = soft / (max(r, 0.05) * abs(U.w));
    float along = smoothstep(-sa, sa, at) * (1.0 - smoothstep(1.0 - sa, 1.0 + sa, at));
    float across = smoothstep(P.w - soft, P.w + soft, r) * (1.0 - smoothstep(N.w - soft, N.w + soft, r));
    // (the glass the blade lies on, not what is behind it: a curved pane leaves its tangent plane a little)
    return along * across * (1.0 - smoothstep(0.07, 0.11, abs(h)));
  }
  // how much of the rain has beaded again where a blade's sweep is at: it goes over it twice a cycle, on its
  // way out (at half the cycle's share) and back
  float rtWipeRegrow(float at) {
    float a = clamp(at, 0.0, 1.0) * 0.5;
    float age = min(fract(uWipe.x - a), fract(uWipe.x - (1.0 - a))) * uWipe.y;
    return smoothstep(0.0, uWipe.z, age);
  }

  void main() {
    #include <logdepthbuf_fragment>
    vec3 n = normalize(vNormal);
    #ifdef RT_DOUBLE
    if (!gl_FrontFacing) n = -n;
    #endif
    vec3 toEye = cameraPosition - vPos;
    float dist = length(toEye);
    vec3 v = toEye / max(dist, 1e-4);
    float ndv = clamp(dot(n, v), 0.0, 1.0);
    vec3 R = reflect(-v, n);
    // how fast the normal turns across the screen (per pixel; taken here, outside every branch)
    float nTurn = length(fwidth(n));
    // what the coat mirrors is looked up as if a side were drawn with tumblehome (its upper half turned a
    // little up to the sky, its lower half down to the ground): even a flat door then carries the horizon
    // line along its shoulder, sliding as the eye moves — where an anime painter puts it
    // (on a side the drawn tilt replaces the real one, so a tight shoulder does not squeeze the bands to a hairline)
    float side = 1.0 - smoothstep(0.35, 0.75, abs(n.y));
    float bend = clamp((vCar.y / max(uBodyHeight, 0.3) - 0.35) * 1.35, -0.32, 0.32);
    vec3 nh = vec3(n.x, 0.0, n.z);
    float nl = length(nh);
    vec3 ne = nl > 1e-3 ? normalize(nh / nl + vec3(0.0, bend, 0.0)) : n;
    vec3 Re = reflect(-v, normalize(mix(n, ne, side)));
    float ao = clamp(vAO, 0.0, 1.0);
    float inCabin = step(uCabinMin.x, vCar.x) * step(vCar.x, uCabinMax.x) * step(uCabinMin.y, vCar.y) * step(vCar.y, uCabinMax.y) * step(uCabinMin.z, vCar.z) * step(vCar.z, uCabinMax.z);
    vec3 base = uBase;
    #ifdef RT_VPAINT
    base = vPaint;
    #endif
    vec4 wear = uWear;
    #ifdef RT_VWEAR
    wear += vWear;
    #endif
    // (the amounts as they are without a mask: what the grime measure compares the mask with)
    vec4 wearAll = clamp(wear, 0.0, 1.0) * uWearMax;
    float wetMask = 0.0;
    #ifdef RT_MASK
    if (uGrimeOn > 0.5) {
      vec4 gm = rtGrimeTap(vMaskUv);
      if (gm.a >= 0.0) {
        wear.x = gm.r;
        wear.w = gm.g;
        wear.y = gm.b;
        wetMask = clamp((gm.a * 255.0 - 1.0) / 254.0, 0.0, 1.0) * uGrimeWet;
      }
    }
    #endif
    // the wipers' arcs of the windscreen: the dust they took off them, and the rain beading there again since a
    // blade went by (each bead back at its own moment)
    float wipeKeep = 1.0;
    #ifdef RT_GLASS
    if (uWiperN0.w + uWiperN1.w > 0.0) {
      float at0;
      float at1;
      float in0 = rtWiperIn(vCar, uWiperP0, uWiperN0, uWiperU0, at0);
      float in1 = rtWiperIn(vCar, uWiperP1, uWiperN1, uWiperU1, at1);
      wear.x = max(0.0, wear.x - uWipe.w * max(in0, in1));
      if (uWipe.y > 0.0) wipeKeep = min(mix(1.0, rtWipeRegrow(at0), in0), mix(1.0, rtWipeRegrow(at1), in1));
    }
    #endif
    wear = clamp(wear, 0.0, 1.0) * uWearMax;
    float height = vCar.y;
    vec3 on = normalize(vObjN);
    float ndl = dot(n, uSunDir);
    // (where a surface stands to the cabin, in the car's frame, by its own normal: glass seen from the cabin is
    // still the outside of the car on its outside)
    vec3 nCar = mat3(uWorldToCar) * normalize(vNormal);
    vec2 fromCabin = vCar.xz - 0.5 * (uCabinMin.xz + uCabinMax.xz);
    vec2 fromCabinDir = fromCabin / max(length(fromCabin), 1e-3);
    float facesOut = smoothstep(0.0, 0.1, dot(nCar.xz, fromCabinDir));
    // Under the roof the cabin is in the shade of it: no sun, only the light of the sky that the windows let in.
    // The sun comes in low through the windows and skims the lining, the door frames and the roof rails, and
    // there both the shadow map (its texels as steps, its own surface as acne) and the cel terminator on their
    // facets (a saw edge where the light grazes them) break up: a calm room, lit alike all over. (Under the
    // roof: inside the cabin's box, or within its length and below the roof facing into the cabin or down —
    // the door's inner frame, the rail; never the windows themselves.)
    float underRoof = 0.0;
    #if !defined(RT_GLASS) && !defined(RT_LENS)
    if (uCabinMin.x < uCabinMax.x) {
      float inX = step(uCabinMin.x - 0.12, vCar.x) * step(vCar.x, uCabinMax.x + 0.12);
      float inY = step(uCabinMin.y - 0.1, vCar.y) * step(vCar.y, uBodyHeight - 0.03);
      float faceIn = (1.0 - smoothstep(-0.05, 0.05, dot(nCar.xz, fromCabinDir))) * step(0.3, length(nCar.xz));
      float faceDown = step(0.3, -nCar.y);
      // (and what faces up just beside the cabin's box — the door frames' sills and tops — unless it faces out)
      float wide = step(uCabinMin.z - 0.12, vCar.z) * step(vCar.z, uCabinMax.z + 0.12) * (1.0 - facesOut);
      // (the outside of the greenhouse — the pillars' skin, the frames' outer faces — stands inside the cabin's
      // box but faces out of it: it is in the open)
      underRoof = inX * inY * max(max(inCabin * (1.0 - facesOut), wide), max(faceIn, faceDown));
    }
    #endif
    float sh;
    if (underRoof > 0.5) sh = 0.0;
    else {
      // (a cabin's things out in the open — a seat on the floor, a saddle — the lookup pushed off the surface
      // the more the light grazes it: slope-scaled, on top of the shared offset)
      vec3 shPos = vPos;
      #ifdef RT_CABIN
      float c = clamp(ndl, 0.05, 1.0);
      shPos += n * uShadowParams.y * min(sqrt(1.0 - c * c) / c, 6.0) * 1.5;
      #endif
      sh = rtShadow(shPos, n);
      #ifdef RT_CABIN
      // without shadow maps nothing keeps the sun out of the cabin: let a third of it in
      sh *= mix(0.35, 1.0, uShadowParams.x);
      #endif
    }
    float lit = smoothstep(-0.015, 0.05, ndl) * sh;
    float full = smoothstep(0.4, 0.52, ndl) * sh;
    // (the open sky — or in a room what its openings let in — and a room's lamps: shaderlib.ts)
    vec3 sky = rtSkyLight(n, vPos) + rtRoomLamps(vPos, n);
    float openSky = 1.0 - 0.8 * rtInRoom(vPos);
    vec3 col = vec3(0.0);
    float alpha = 1.0;
    float gloss = uLook.x;
    vec3 inkBase = base;

    // ---------------------------------------------------------------- dirt, crust, rust (masks; applied per family)
    float dust = 0.0;
    float mud = 0.0;
    float rust = 0.0;
    float rustEdge = 0.0;
    float crust = 0.0;
    float crustRim = 0.0;
    #ifdef RT_WEAR
    // (a clean car skips the masks: the branch goes the same way over the whole car — on uniforms, as the masks
    // take derivatives; a merged mesh's amounts are its parts', the same over each)
    #ifdef RT_VWEAR
    bool anyWear = wear.x + wear.y + wear.w > 0.001;
    #else
    bool anyWear = uWear.x + uWear.y + uWear.w + uGrimeOn > 0.001;
    #endif
    if (anyWear) {
      rtDirtMasks(wear.x, vObj, on, height, ao, dust, mud);
      rust = rtRust(wear.y, vObj, on, height, ao, rustEdge);
      #ifdef RT_GLASS
      // (on a window: a film over the whole pane (rtGlassFilm) long before it is thick, its blotches only where
      // it is caked — a scraper's first pass takes those, the second the film)
      crust = rtCrust(rtGlassThick(wear.w), vObj, on, 0.6, 1.0, crustRim);
      #else
      crust = rtCrust(wear.w, vObj, on, height, ao, crustRim);
      #endif
    }
    // (inside the car nothing gets dirty: the cabin's faces under its roof, the boot's not turned out of it)
    float inBoot = step(uBootMin.x, vCar.x) * step(vCar.x, uBootMax.x) * step(uBootMin.y, vCar.y) * step(vCar.y, uBootMax.y) * step(uBootMin.z, vCar.z) * step(vCar.z, uBootMax.z) * (1.0 - facesOut);
    if (underRoof > 0.5 || inBoot > 0.5) {
      dust = 0.0;
      mud = 0.0;
      rust = 0.0;
      rustEdge = 0.0;
      crust = 0.0;
      crustRim = 0.0;
    }
    #endif

    // ---------------------------------------------------------------- rain and snow (the world's uWeather: x wet, y snow)
    // (within the cabin's box a face turned out of it is still the outside: the skin of a door, the glass)
    // (and a room — the garage — keeps the weather out by itself; setShelter for any other roof)
    float outside = (1.0 - uShelter) * (1.0 - rtInRoom(vPos)) * max(1.0 - inCabin, facesOut);
    #ifdef RT_CABIN
    outside = 0.0;
    #endif
    float wet = max(clamp(uWeather.x, 0.0, 1.0) * outside, wetMask * 0.85);
    float bead = 0.0;
    vec2 beadLight = vec2(0.0);
    // (fewer on a side: there the water runs off. Branches on uniforms only: the masks take derivatives)
    if (uWeather.x > 0.02) bead = rtBeads(vObj, on, wet * wipeKeep * mix(0.6, 1.0, smoothstep(0.3, 0.8, abs(n.y))), dist, beadLight);
    float fleck = beadLight.x;
    // snow settles on what faces up high: the roof and what rides on it (a warm hood melts it, driving blows
    // the lids clean), in one cap with a ragged edge
    float snow = 0.0;
    if (uWeather.y > 0.01) {
      float sn = rtTriNoise(vObj, on, 0.6).g - 0.5;
      float amt = clamp(uWeather.y, 0.0, 1.0) * outside * smoothstep(0.8, 0.92, height / max(uBodyHeight, 0.3));
      snow = rtStep(n.y + sn * 0.35 - mix(1.0, 0.6, amt), 0.01) * step(0.02, amt);
    }

    #if defined(RT_PAINT)
    // ---------------------------------------------------------------- car paint
    vec3 paint = base;
    // a coat sprayed on (coat.ts): where it is, its colour over the panel's own; still wet, glossier; rust painted
    // over without grinding comes back through it with the days (uCoatBleed)
    float coatA = 0.0;
    float coatWet = 0.0;
    // (how far the coat still hides the rust under it: the patches come back through it with the days)
    float coatHide = 0.0;
    #ifdef RT_MASK
    if (uCoatOn > 0.5 && vMaskUv.x > -0.5) {
      vec4 cd = texture2D(tCoat, vMaskUv);
      vec4 cw = texture2D(tCoatWet, vMaskUv);
      if (cd.a > 0.004) paint = mix(paint, pow(cd.rgb / cd.a, vec3(2.2)), cd.a);
      if (cw.a > 0.004) paint = mix(paint, pow(cw.rgb / cw.a, vec3(2.2)), cw.a);
      coatA = max(cd.a, cw.a);
      coatWet = cw.a;
      coatHide = max(cd.a * (1.0 - uCoatBleed), cw.a);
    }
    #endif
    // fading: sun-bleached, chalky, the gloss gone — more on top, in drifts (a fresh coat is not faded)
    float fade = 0.0;
    if (wear.z > 0.001) fade = wear.z * smoothstep(0.25, 0.75, rtTriNoise(vObj, on, 0.9).a * 0.7 + n.y * 0.4 + 0.15) * (1.0 - coatA);
    paint = mix(paint, mix(vec3(rtLuma(paint)), paint, 0.55) * 1.25 + 0.04, fade * 0.75);
    // Clean showcase vs weathered wreck finish separation (vehicle clearcoats only; matte buildings keep PLACE_GLOSS):
    // low-dirt/low-rust/zero-crust showcase vehicles (dirt 0.05..0.15, rust 0..0.06, crust 0, cond 0.78..0.92)
    // read as gleaming drivable finds, while derelict roadside wrecks go dull & chalky.
    float vehWear = fade * 0.45;
    #ifdef RT_WEAR
    vehWear += wear.x * 0.95 + wear.y * 1.45 + wear.w * 2.1;
    #endif
    float isVehGloss = smoothstep(0.35, 0.65, gloss);
    float cleanPolish = (1.0 - smoothstep(0.34, 0.65, vehWear)) * isVehGloss * (1.0 - underRoof);
    float wreckDull = smoothstep(0.62, 1.25, vehWear) * isVehGloss;
    if (cleanPolish > 0.001 || wreckDull > 0.001) {
      float lumP = rtLuma(paint);
      paint = mix(paint, max(vec3(0.0), mix(vec3(lumP), paint, 1.1)), cleanPolish * 0.75);
      paint = mix(paint, mix(vec3(lumP), paint, 0.76) * 0.88, wreckDull);
    }
    // the shade tone is tuned on its own: deeper and more saturated than the lit one, cooled by the sky
    float pk = max(max(paint.r, paint.g), max(paint.b, 1e-3));
    vec3 shadeTone = paint * mix(vec3(1.0), paint / pk, 0.45) * 0.86;
    // (a crevice the shadow maps cannot see into — a panel gap, under a trim strip — is kept from the sun by
    // the AO; only real crevices: the broad soft AO round a mirror or a bumper must not become a blurred shadow)
    float sunAO = smoothstep(0.1, 0.32, ao);
    vec3 diffuse = mix(shadeTone * sky * mix(0.55, 1.0, ao), paint * (sky * mix(0.7, 1.0, ao) + uSunColor * (0.3 + 0.08 * full) * sunAO), lit);
    // (under a roof — a living space's painted lining, a door's inner frame — it is lit as the room is, not by the open
    // sky: a ceiling's "sky" is the ground under the car, and a cream one went green over grass. docs/V3/plan/finish.md
    // §十一 1)
    diffuse = mix(diffuse, rtCabin(paint, n, 0.0) * mix(0.62, 1.0, ao) + paint * rtLocalLamps(vPos, n), underRoof);
    diffuse += paint * uCabinLamp * (0.78 + 0.22 * n.y) * (1.0 - underRoof) * mix(0.75, 1.0, ao);
    // (wet, the colour deepens under the film of water and the coat mirrors more)
    diffuse *= 1.0 - 0.12 * wet;
    col = diffuse;
    // the clear coat: light laid over the colour, never a wash of grey across it
    // (clouds only in what faces up — a hood, a roof: on a flank they read as smudges)
    CarEnv e = rtCarEnv(Re, 0.0015, 0.7 * (1.0 - side), 0.45);
    float f = 0.3 + 0.7 * pow(1.0 - ndv, 3.0);
    // (under the roof a painted door frame or dashboard mirrors little: the open country's bands, drawn on its
    // facets from inside, would break up into a patchwork)
    // (and nothing of the open country at all inside a living space's box: the horizon's band across a wall's lining)
    float coat = gloss * mix(0.3, 1.0, ao) * (1.0 - fade * 0.8) * mix(0.8, 1.0, lit) * (1.0 + 0.3 * wet + 0.7 * coatWet) * (1.0 - mix(0.8, 0.97, inCabin) * underRoof);
    coat *= mix(1.0, 1.24, cleanPolish) * (1.0 - 0.68 * wreckDull);
    // what the coat mirrors is tinted by the colour under it: the bands stay a light tone of the paint
    // (blue sky added to red reads salmon pink once it is in sRGB)
    vec3 hue = paint / pk;
    vec3 upperT = mix(e.upper, vec3(rtLuma(e.upper)) * hue, 0.7);
    // (looking into a low sun — within 30° of it — the coat mirrors a little more of its glow as it is; never
    // less than 70% the paint's own hue, or a teal car at dusk turns cream and reads as two-tone)
    vec2 rs = normalize(Re.xz + vec2(1e-5));
    vec2 ss = normalize(uSunDir.xz + vec2(1e-5));
    float glare = uSunVis * smoothstep(0.866, 0.97, dot(rs, ss)) * (1.0 - smoothstep(0.12, 0.5, uSunDir.y));
    vec3 brightT = mix(e.bright, vec3(rtLuma(e.bright)) * hue, mix(0.82, 0.7, glare));
    col += upperT * (0.05 + 0.18 * f) * e.sky * (1.0 - e.band) * coat;
    col += brightT * (0.46 + 0.4 * f) * e.band * e.sky * coat;
    col += e.bright * (0.3 + 0.16 * cleanPolish) * e.line * coat;
    // under the horizon everything the coat mirrors is darker than the sky: the far land in a dark band
    // that deepens the colour, the ground nearer a little less — the lower body reads darker than the upper
    float under = 1.0 - e.sky;
    // (darkened towards the shade tone, not greyed: a red side stays red in its dark band)
    vec3 deep = shadeTone * (sky * 0.8 + uSunColor * 0.1 * lit) + e.land * 0.25;
    col = mix(col, deep, e.dark * under * (0.6 + 0.3 * f) * coat);
    col = mix(col, col * 0.75 + e.ground * 0.2, (1.0 - e.dark) * under * (0.45 + 0.3 * f) * coat);
    // crisp light along creases and tight curves (where the normal turns fast across the screen), on the
    // sides that face the sky: the anime edge highlight that draws a body's lines
    float crease = smoothstep(0.35, 1.2, length(fwidth(n)) * 9.0) * smoothstep(-0.2, 0.6, n.y);
    col += (e.bright * 0.4 + uSunColor * 0.12 * lit) * crease * coat * (0.8 + 0.28 * cleanPolish);
    // Paint scatters the key light through the coat; its falloff stays soft on a flat bonnet.
    float sheen = pow(max(dot(R, uSunDir), 0.0), mix(5.0, 18.0, clamp(gloss, 0.0, 1.0)));
    vec3 sheenTint = mix(vec3(1.0), hue, 0.62);
    float sheenBoost = mix(1.0, 1.32, cleanPolish) * (1.0 - 0.72 * wreckDull);
    col += min(uSunColor, vec3(1.25)) * sheenTint * sheen * (0.035 + 0.17 * gloss) * sheenBoost * sh * ao * openSky * (1.0 - fade);
    // rim: the edge turned away catches the sky (less of it under a roof); on the side the sun is, a warm
    // edge of light (the line round a car seen against the light)
    float rimScale = mix(1.0, 1.22, cleanPolish) * (1.0 - 0.55 * wreckDull);
    col += (uSkyColor * 0.5 + uHorizon * 0.25) * uLook.z * rimScale * pow(1.0 - ndv, 5.0) * ao * openSky * (1.0 - 0.8 * underRoof);
    // (only on what faces sideways: a hood seen at a slant is not an edge)
    col += uSunColor * 0.35 * uLook.z * rimScale * pow(1.0 - ndv, 3.5) * smoothstep(0.0, 0.35, ndl) * (1.0 - smoothstep(0.45, 0.85, n.y)) * sh * ao;
    // rain: each bead a drop of the deeper colour, a fleck of sky on it, its lower edge alight with the paint
    col = mix(col, deep * 0.8, bead * 0.7);
    col += paint * (sky * 0.6 + uSunColor * 0.25 * lit) * beadLight.y * 0.8;
    col += (e.bright * 0.8 + uSkyColor * 0.3) * fleck * 0.8;
    #ifdef RT_WEAR
    // rust breaks through; the paint round it lifts and pales (a coat over it hides it, as far as the coat is whole)
    float rustC = rust * (1.0 - coatHide);
    col = mix(col, diffuse * 1.18 + 0.012, rustEdge * (1.0 - rustC) * 0.5 * (1.0 - coatHide));
    col = mix(col, rtRustColor(vObj, on, sky + uSunColor * 0.32 * lit, ao), rustC);
    #endif

    #elif defined(RT_METAL)
    // ---------------------------------------------------------------- chrome, steel, aluminium
    float contrast = gloss;
    // a flat mirror is not a bumper: the near-black band that draws round chrome would fill it. How fast the
    // normal turns per metre says which it is (a bumper's 5 cm radius: 20 per metre; a mirror's face: 0)
    float curv = length(fwidth(n)) / max(length(fwidth(vPos)), 1e-5);
    float flatness = 1.0 - smoothstep(4.0, 16.0, curv);
    // (satin metals blur the bands: aluminium is not chrome. Metal trim is small and round: its own
    // curvature shows the whole stack of sky, horizon and ground, so the true reflection, not the drawn tilt)
    CarEnv e = rtCarEnv(R, mix(0.12, 0.001, contrast * contrast), 1.0, mix(0.13, 0.07, flatness));
    vec3 diffuse = base * (sky * mix(0.6, 1.0, ao) + uSunColor * (0.3 * lit + 0.08 * full) * smoothstep(0.1, 0.32, ao));
    // chrome: nothing but the bands, pushed hard (bright sky, a white line on the horizon, a near black
    // band under it, warm ground); steel and aluminium: the same, softened over a grey cel tone; in a flat
    // mirror the far land as it lies, hazed
    vec3 skyc = mix(e.upper * 1.15, e.bright * 1.45, e.band);
    vec3 farLand = mix(e.land * mix(1.0, 0.25, contrast), mix(e.land, e.bright * 0.6, 0.5), flatness);
    vec3 under = mix(e.ground * 1.3, farLand, e.dark);
    vec3 env = mix(under, skyc, e.sky);
    env = mix(env, e.bright * 2.2 + 0.1, e.line * contrast);
    // thin round things — a grille's bars a few metres off — turn their normal through the whole stack of
    // sky and ground inside one pixel: there the bands would flicker from frame to frame, so they are averaged
    env = mix(env, (skyc + under) * 0.5, smoothstep(0.35, 1.1, nTurn));
    // and a flat mirror, which shows one piece of the world all over, gets the painter's two pale streaks
    // across it (as glass does) so it reads as a mirror and not a grey disc
    if (flatness > 0.01) {
      float ms = dot(vObj, normalize(vec3(-0.55, 1.0, 0.35))) * 7.0 + dot(v, vec3(0.0, 0.6, 0.35)) * 0.5;
      // (each fades before it is thinner than a pixel: a hairline would break into dashes, quad by quad)
      float mw = fwidth(ms);
      float mstreak = rtBand(ms, 0.3, 0.44, mw * 0.8 + 0.004) * (1.0 - smoothstep(0.04, 0.12, mw));
      mstreak += 0.6 * rtBand(ms, 0.52, 0.56, mw * 0.8 + 0.003) * (1.0 - smoothstep(0.01, 0.03, mw));
      env = mix(env, e.bright * 1.25 + 0.06, mstreak * flatness * contrast * 0.55);
    }
    env = mix(env, rtCabinEnv(R), inCabin);
    #ifndef RT_CABIN
    // (and is lit as the room is)
    diffuse = mix(diffuse, rtCabin(base, n, sh) + base * rtLocalLamps(vPos, n), inCabin);
    diffuse += base * uCabinLamp * (0.78 + 0.22 * n.y) * (1.0 - inCabin) * mix(0.75, 1.0, ao);
    #endif
    // a metal is what it mirrors (its gloss is how much): no white diffuse washing chrome flat
    float metalWear = 0.0;
    #ifdef RT_WEAR
    metalWear = wear.x * 0.8 + wear.y * 1.5 + wear.w * 2.0;
    #endif
    float metalClean = (1.0 - smoothstep(0.24, 0.55, metalWear)) * smoothstep(0.35, 0.7, gloss) * (1.0 - inCabin);
    float metalDull = smoothstep(0.45, 1.15, metalWear) * (1.0 - inCabin);
    float fres = mix(0.75, 1.0, pow(1.0 - ndv, 3.0));
    float reflMix = clamp(gloss * mix(fres, 1.0, contrast) * (1.0 - 0.55 * metalDull), 0.0, 1.0);
    col = mix(diffuse, env * base * mix(0.85, 1.2 + 0.12 * metalClean, contrast), reflMix) * mix(0.45, 1.0, ao);
    col += uSunColor * mix(0.5, 2.4, contrast) * mix(1.0, 1.25, metalClean) * (1.0 - 0.65 * metalDull) * rtSunSpot(R, uLook.y) * sh * mix(1.0, 0.5, inCabin);
    col += uSkyColor * uLook.z * (1.0 - 0.5 * metalDull) * pow(1.0 - ndv, 4.0) * ao * (1.0 - inCabin) * openSky;
    // rain: beads break the mirror into drops, each with its fleck of sky
    col = mix(col, col * 0.55, bead * 0.5);
    col += (e.bright + 0.15) * fleck * 0.8;
    #ifdef RT_WEAR
    col = mix(col, rtRustColor(vObj, on, sky + uSunColor * 0.3 * lit, ao), rust);
    #endif

    #elif defined(RT_MATTE)
    // ---------------------------------------------------------------- matte things: plastics, rubber, cloth, wood, rust
    vec3 albedo = base;
    int pat = int(uPattern + 0.5);
    float sheenMask = 1.0;
    float skySheen = 0.0;
    // (how dark the baked occlusion takes it in a cabin at the most)
    float aoMin = 0.45;
    if (pat == 1) {
      // cloth: a fine weave and a soft nap
      vec2 q = (abs(on.x) > 0.5 ? vObj.yz : abs(on.y) > 0.5 ? vObj.xz : vObj.xy) * 260.0;
      float weave = 0.5 + 0.25 * (sin(q.x) * sin(q.y));
      albedo *= 0.9 + 0.2 * weave * (1.0 - smoothstep(1.5, 4.0, dist));
      albedo *= 0.88 + 0.24 * rtTriNoise(vObj, on, 0.3).g;
    } else if (pat == 2) {
      // leather: soft grain, darker where it creases (AO)
      albedo *= 0.85 + 0.3 * rtTriNoise(vObj, on, 0.035).b;
      albedo *= mix(0.65, 1.0, ao);
    } else if (pat == 3) {
      // wood: straight grain along the part's length in two painted tones, gently wavering
      vec2 wq = abs(on.x) > 0.5 ? vObj.zy : vObj.xy;
      float wl = abs(vObj.x) > abs(vObj.z) ? wq.x : wq.y;
      float g = (abs(on.y) > 0.5 ? vObj.z : vObj.y) * 90.0 + sin(wl * 7.0 + (abs(on.y) > 0.5 ? vObj.z : vObj.y) * 30.0) * 0.8;
      float grain = rtStep(abs(fract(g) - 0.5) - 0.32, 0.02);
      albedo *= mix(1.0, 0.72, grain) * (0.92 + 0.16 * rtTriNoise(vObj, on, 1.5).a);
      // what lies flat facing up inside is laid in boards, as Nomad Drive's campers' floors are: 12 cm boards along the
      // vehicle, each a little apart in tone, their ends butted at staggered places
      if (nCar.y > 0.9 && inCabin > 0.5) {
        float bw = vCar.z / 0.12;
        float row = floor(bw);
        float along = vCar.x / 1.2 + fract(row * 0.618) ;
        float seam = max(1.0 - smoothstep(0.0, 0.012 / 0.12 + fwidth(bw), min(fract(bw), 1.0 - fract(bw))),
                         1.0 - smoothstep(0.0, 0.006 / 1.2 + fwidth(along), min(fract(along), 1.0 - fract(along))));
        albedo *= (0.9 + 0.2 * fract(sin(row * 12.9898) * 43758.5453)) * mix(1.0, 0.55, seam * (1.0 - smoothstep(2.5, 6.0, dist)));
      }
    } else if (pat == 4) {
      // rubber: matte, a touch lighter where worn; a tyre worn down (its look's wear is the tread gone, tyres.ts)
      // smoother and greyer on its running face (the axle is the model's z: the face is what does not face it)
      float tw = clamp(wear.z / 0.6, 0.0, 1.0) * (1.0 - smoothstep(0.4, 0.75, abs(on.z)));
      albedo *= mix(0.9 + 0.25 * rtTriNoise(vObj, on, 0.1).g, 1.02, tw * 0.8);
      albedo = mix(albedo, vec3(0.075, 0.074, 0.078), 0.45 * tw);
      // the bulge of a sidewall turned to the sky catches a soft sheen: the tyre reads as a shape, not a hole; a
      // bald running face shines like it (polished on the road)
      skySheen = smoothstep(-0.05, 0.45, R.y) + 0.9 * tw * smoothstep(-0.3, 0.5, R.y);
    } else if (pat == 5) {
      // rusty metal: brown with orange flakes and dark pits
      float f = rtTriNoise(vObj, on, 0.06).r;
      float p = rtTriNoise(vObj, on, 0.22).g;
      albedo = mix(vec3(0.06, 0.022, 0.01), vec3(0.4, 0.14, 0.04), smoothstep(0.25, 0.8, f * 0.7 + p * 0.5));
      sheenMask = 0.0;
    } else if (pat == 6) {
      // plastic: a faint pebble
      albedo *= 0.94 + 0.12 * rtTriNoise(vObj, on, 0.05).b;
    } else if (pat == 7) {
      // a living space's lining, as Nomad Drive's are: a cream covering with a fine fabric texture on the walls, the
      // ceiling over them a warm dark grey (what faces down); the baked occlusion only a soft deepening into the
      // corners (across its large facets it read as dark triangles fanning over the walls)
      vec2 q = (abs(on.x) > 0.5 ? vObj.yz : abs(on.y) > 0.5 ? vObj.xz : vObj.xy) * 190.0;
      float weave = 0.5 + 0.5 * sin(q.x) * sin(q.y);
      albedo *= 0.965 + 0.07 * weave * (1.0 - smoothstep(1.0, 3.0, dist));
      albedo *= 0.95 + 0.1 * rtTriNoise(vObj, on, 0.12).b;
      albedo *= mix(vec3(1.0), vec3(0.76, 0.74, 0.71), smoothstep(-0.45, -0.8, nCar.y));
      aoMin = 0.86;
    }
    #ifdef RT_CABIN
    col = rtCabin(albedo, n, sh) * mix(aoMin, 1.0, ao) + albedo * rtLocalLamps(vPos, n);
    #else
    col = albedo * (sky * mix(0.55, 1.0, ao) + uSunColor * (0.3 * lit + 0.1 * full) * smoothstep(0.1, 0.32, ao) + uCabinLamp * (0.78 + 0.22 * n.y) * mix(0.75, 1.0, ao));
    #endif
    // a broad soft highlight (shiny plastic, leather, lacquer) and a sheen at grazing angles (cloth, rubber)
    vec3 hv = normalize(v + uSunDir);
    float spec = smoothstep(uLook.y - 0.03, uLook.y, dot(n, hv)) * step(0.0, ndl) * sh;
    col += uSunColor * gloss * 0.25 * spec * sheenMask;
    col += (uSkyColor * 0.6 * openSky + uSunColor * 0.12 * lit) * uLook.w * pow(1.0 - ndv, 3.0) * ao * sheenMask;
    col += uSkyColor * 0.35 * uLook.z * pow(1.0 - ndv, 5.0) * ao * openSky;
    col += mix(uSkyColor, vec3(dot(uSkyColor, vec3(0.333))), 0.5) * 0.24 * skySheen * ao * openSky;
    // wet: rubber and plastic go darker, with a glossy sheen of sky at the edges and flecks on the beads
    col *= 1.0 - 0.25 * wet * sheenMask;
    col += (uSkyColor * 0.5 + uHorizon * 0.2) * 0.3 * wet * pow(1.0 - ndv, 2.0) * ao * sheenMask;
    col += (uSkyColor * 0.5 + uHorizon * 0.3) * fleck * 0.6;
    #ifdef RT_WEAR
    col = mix(col, rtRustColor(vObj, on, sky + uSunColor * 0.3 * lit, ao), rust);
    #endif

    #elif defined(RT_GLASS)
    // ---------------------------------------------------------------- glass: the sky in it, the cabin dim behind it
    // (CAR_LOOK §5: glass in a drawing mirrors more than glass does — seen at a slant it is mostly sky; seen
    // square-on a little over half of the cabin comes through, dimmed by the tint and veiled by the sky)
    CarEnv e = rtCarEnv(R, 0.002, 1.0, 0.25);
    // (the open sky in a windscreen is painted pale, half the bright band's: a windscreen seen from in front
    // mirrors the sky overhead, and a deep blue there would not read as glass)
    vec3 env = mix(mix(e.ground, e.land, e.dark), mix(e.upper, e.bright, max(e.band, 0.5)), e.sky);
    float ew = mix(mix(0.35, 0.6, e.dark), mix(0.75, 1.0, e.band), e.sky);
    float fres = 0.24 + 0.76 * pow(1.0 - ndv, 2.0);
    // what comes through: the tint, lit by the sky (premultiplied: the glass covers alpha of what is behind)
    vec3 through = uTint * (mix(uSkyColor * 0.9, sky, 1.0 - openSky) + uSunColor * 0.06) * uOpacity;
    vec3 refl = env * fres * ew * 1.2;
    // streaks: two diagonal bands across the glass, sliding a little with the eye
    vec3 sd = normalize(vec3(-0.55, 1.0, 0.0));
    float s = dot(vObj, sd) * 1.6 + dot(v, vec3(0.0, 0.6, 0.35)) * 0.5;
    float sw = fwidth(s) * 0.8;
    float streak = rtBand(s, 0.32, 0.44, sw + 0.004) + 0.7 * rtBand(s, 0.5, 0.535, sw + 0.003);
    streak *= 0.28 * (0.35 + 0.65 * smoothstep(0.0, 0.5, dot(uSkyColor, vec3(0.33)))) * (1.0 - smoothstep(25.0, 60.0, dist));
    // seen from inside (its back), glass is for looking out through: clear, a faint tint, no streaks
    float inside = gl_FrontFacing ? 0.0 : 1.0;
    streak *= 1.0 - inside;
    refl *= mix(1.0, 0.12, inside);
    col = through * mix(1.0, 0.35, inside) + refl + (uHorizon * 0.8 + 0.25) * streak;
    col += uSunColor * 3.0 * rtSunSpot(R, uLook.y) * sh * (1.0 - inside);
    // (glass: about 0.55 of the cabin through it square-on, little at a slant)
    alpha = clamp(mix(uOpacity, uOpacity * 0.3, inside) + fres * mix(0.55, 0.06, inside) + streak, 0.0, 0.97);
    // rain on the outside. From outside: beads pale against the tint (each a little lens with the sky upside
    // down in it, brightest low down), a fleck of sky on each. From the cabin the same beads against the bright
    // world: each a slightly darker disc with its flecks of light
    vec3 pale = uHorizon * 0.5 + uSkyColor * 0.4;
    col += pale * mix(bead * 0.3 + beadLight.y * 0.5 + fleck, beadLight.y * 0.35 + fleck * 0.7, inside);
    alpha = clamp(alpha + bead * mix(0.3, 0.22, inside), 0.0, 0.97);
    #ifdef RT_WEAR
    // dust on the glass: a pale film over the pane, thicker toward its foot (low on the body, where the road throws
    // it and the rain runs it down), lit by the day — from the cabin a veil the light through it catches
    // Clean showcase vehicles (dirt <= 0.15) keep crystal-clear glass; haze ramps cleanly for dusty/wrecked cars.
    float low = 1.0 - smoothstep(0.4, 0.95, height / max(uBodyHeight, 0.3));
    float glassDirt = smoothstep(0.15, 0.4, wear.x) * wear.x;
    float haze = glassDirt * (0.3 + 0.7 * low) * (0.55 + 0.45 * rtTriNoise(vObj, on, 1.2).r);
    float hz = min(0.85, haze * mix(1.0, 1.8, inside));
    col = mix(col, vec3(0.32, 0.28, 0.22) * (sky + uSunColor * mix(0.2, 0.35, inside)), hz);
    alpha = mix(alpha, 0.92, hz);
    // crust: caked grime over the pane, nothing of the cabin through it (from inside the light through it is
    // a dull brown glow); thinner, a smeary film the cabin shows dimly through (a scraper's first pass leaves it,
    // the second clears it); the band a scraper leaves is clear glass again
    float film = rtGlassFilm(wear.w);
    float cover = max(crust, film);
    vec3 crustCol = rtCrustColor(vObj, on, (sky + uSunColor * 0.25 * lit) * mix(1.0, 0.55, inside), crustRim * crust);
    if (cover > 0.0) {
      float op = smoothstep(0.08, 0.68, cover);
      col = mix(col, crustCol, op);
      alpha = mix(alpha, 1.0, op);
    }
    #ifdef RT_CRUSTCUT
    // (the window's opaque twin: where the crust is thick it is all one sees, nothing behind it)
    if (cover < 0.45) discard;
    col = crustCol;
    #endif
    #endif

    #if defined(RT_CRUSTCUT) && !defined(RT_WEAR)
    discard;
    #endif

    #elif defined(RT_LENS)
    // ---------------------------------------------------------------- lamp lenses
    CarEnv e = rtCarEnv(R, 0.002, 1.0, 0.25);
    vec3 env = mix(mix(e.ground, e.land, e.dark), mix(e.upper, e.bright, e.band), e.sky);
    float fres = 0.1 + 0.9 * pow(1.0 - ndv, 4.0);
    // the lens's own optics: fine rings round the lamp's centre (UV 0.5, 0.5), glinting as the eye moves
    vec2 c = vUv - 0.5;
    float r = length(c) * 2.0;
    float rings = abs(fract(r * 7.0 + dot(v, n) * 0.6) - 0.5) * 2.0;
    float glint = smoothstep(0.75, 0.95, rings) * (1.0 - smoothstep(0.85, 1.0, r));
    vec3 tinted = base * (uSkyColor * 0.55 + uSunColor * 0.12 * lit);
    col = tinted * uOpacity + env * fres * 0.8 + uSunColor * 2.4 * rtSunSpot(R, uLook.y) * sh;
    col += base * (uSkyColor * 0.3 + uSunColor * 0.1) * glint * 0.4;
    alpha = clamp(uOpacity + fres * 0.4 + glint * 0.12, 0.0, 0.95);
    // lit: the face glows, hottest over the bulb, and bloom spreads it
    float hot = 1.0 - smoothstep(0.0, 0.9, r);
    // which lamp this is follows from where it sits on the car: a white lens at the back is a reversing
    // lamp, an amber one on the left side blinks with the left indicator
    vec2 q = vec2(step(0.0, vCar.z), step(vCar.x, 0.0));
    float lamp = mix(mix(uLampQ.x, uLampQ.y, q.x), mix(uLampQ.z, uLampQ.w, q.x), q.y);
    vec3 glow = uTint * lamp * (0.55 + 0.75 * hot * hot) * (0.7 + 0.3 * ndv);
    float on01 = smoothstep(0.0, 0.25, lamp);
    col = mix(col, glow + env * fres * 0.25, on01);
    alpha = mix(alpha, 0.97, on01);

    #elif defined(RT_GAUGE)
    // ---------------------------------------------------------------- a dial from the UVs
    // (as laid out in Blender, seen from the front: u right, v up — glTF stores v the other way up)
    vec2 c = vec2(vUv.x - 0.5, 0.5 - vUv.y);
    float r = length(c) * 2.0;
    float a = atan(c.y, c.x);
    // 240° of scale, from bottom left (210°) round over the top to bottom right (−30°)
    float t = (3.66519 - a) / 4.18879;
    t = t > 1.25 ? t - 1.5 : t;
    float onScale = step(0.0, t) * step(t, 1.0);
    float major = 1.0 - smoothstep(0.02, 0.035, abs(fract(t * 8.0 + 0.5) - 0.5));
    float minor = 1.0 - smoothstep(0.06, 0.12, abs(fract(t * 40.0 + 0.5) - 0.5));
    float ticks = onScale * max(major * step(0.68, r), minor * step(0.8, r)) * step(r, 0.92);
    float red = onScale * step(0.82, t) * step(0.84, r) * step(r, 0.92);
    vec3 face = mix(base, vec3(0.04, 0.035, 0.03), ticks);
    face = mix(face, vec3(0.55, 0.05, 0.03), red);
    face = mix(face, vec3(0.06, 0.055, 0.05), step(0.96, r));
    col = rtCabin(face, n, sh) * mix(0.6, 1.0, ao);
    // instrument lighting: a warm glow through the face and brighter ticks
    col += face * vec3(1.0, 0.72, 0.42) * uLamp * 0.5 * (1.0 - ticks) + vec3(1.0, 0.6, 0.25) * uLamp * 0.4 * ticks;
    vec3 hv = normalize(v + uSunDir);
    col += uSunColor * 0.25 * smoothstep(0.985, 0.995, dot(n, hv)) * sh;

    #elif defined(RT_EMIT)
    // ---------------------------------------------------------------- self-lit
    col = base * uLamp;
    #endif

    #if !defined(RT_GLASS) && !defined(RT_LENS) && !defined(RT_EMIT)
    #ifdef RT_WEAR
    // dirt over everything: the crust caked on, pale dust, dark mud low down (all matte: they kill the gloss under them)
    vec3 dirtLight = sky * mix(0.55, 1.0, ao) + uSunColor * 0.3 * lit;
    col = mix(col, rtCrustColor(vObj, on, dirtLight, crustRim), crust);
    col = mix(col, vec3(0.3, 0.26, 0.205) * dirtLight, dust * (1.0 - mud));
    col = mix(col, mix(vec3(0.085, 0.065, 0.045), vec3(0.14, 0.11, 0.075), rtStep(rtTriStroke(vObj, on, 0.5) - 0.55, 0.01)) * dirtLight, mud);
    #endif
    // snow: the world's own white (materials.ts), lit as the rest
    col = mix(col, vec3(0.88, 0.92, 0.97) * (sky * mix(0.6, 1.0, ao) + uSunColor * (0.3 * lit + 0.1 * full)), snow);
    #endif

    #if !defined(RT_CABIN) && !defined(RT_EMIT)
    // the beams of a car's head lamps light it, and catch in a glossy surface
    vec3 lb = base;
    #if defined(RT_GLASS) || defined(RT_LENS)
    lb = vec3(0.08);
    #endif
    col += rtHeadlight(lb, n, vPos);
    {
      vec3 Lh = normalize(uHeadPos - vPos);
      float cone = smoothstep(uHeadCone.x, uHeadCone.y, dot(-Lh, uHeadDir));
      col += uHeadColor * cone * smoothstep(0.985, 0.995, dot(R, Lh)) * gloss * 0.8;
    }
    #endif

    // Aim highlight is drawn by Frame's 4.6 px solid white through-occluder silhouette outline
    // (render/frame.ts) with zero interior tint or wash; keep hlOn=0 so the part keeps its true paint.
    float hlOn = 0.0;

    // the dirt still left, lit up (H): orange over what a scrub would still take off, breathing
    #if defined(RT_GLASS)
    float glassHere = 1.0;
    #else
    float glassHere = 0.0;
    #endif
    float dirtHere = max(max(dust, mud), crust);
    #ifdef RT_GLASS
    dirtHere = max(max(crust, rtGlassFilm(wear.w)), smoothstep(0.08, 0.3, wear.x * (1.0 - smoothstep(0.55, 1.15, height))));
    #endif
    float leftHere = max(dirtHere, rust * (1.0 - crust));
    if (uGrimeShow > 0.0 && uShowHere > 0.5 && vShowGrime > 0.5) {
      float k = smoothstep(0.04, 0.3, leftHere) * uGrimeShow * (0.7 + 0.3 * sin(uTime * 6.0));
      col = mix(col, vec3(1.0, 0.42, 0.06) * 0.85, k * 0.5);
      #if defined(RT_GLASS) || defined(RT_LENS)
      alpha = mix(alpha, 0.9, k * 0.7);
      #endif
    }
    // a unit coming clean: a white flash over it, fading
    if (uGrimeFlash.x > 0.0) {
      float unit = rtGrimeUnit(nCar, glassHere);
      float inUnit = uGrimeFlash.y < 0.0 ? 1.0 : 1.0 - step(0.5, abs(unit - uGrimeFlash.y));
      col += vec3(1.0, 0.98, 0.9) * uGrimeFlash.x * inUnit * (0.35 + 0.65 * pow(1.0 - ndv, 2.0));
    }

    col = rtFog(col, vPos, cameraPosition);

    if (uCarDebug > 0.5) {
      // what a modeller needs to see: the AO as baked, which material is where, the normals
      if (uCarDebug < 1.5) col = vec3(ao * ao);
      else if (uCarDebug < 2.5) col = (0.15 + 0.85 * fract(vec3(0.17, 0.53, 0.89) + uInkSeed * vec3(3.1, 5.7, 7.3))) * (0.55 + 0.45 * max(dot(n, normalize(vec3(0.4, 0.8, 0.45))), 0.0));
      else if (uCarDebug < 3.5) col = (n * 0.5 + 0.5) * 0.8;
      else {
        // which part of the mirrored world each point looks up: open sky blue, the bright band white,
        // the horizon line yellow, the dark band red, the ground green
        CarEnv d = rtCarEnv(Re, 0.0015, 0.0, 0.45);
        col = mix(mix(vec3(0.1, 0.5, 0.1), vec3(0.6, 0.05, 0.05), d.dark), mix(vec3(0.1, 0.3, 0.9), vec3(1.0), d.band), d.sky);
        col = mix(col, vec3(1.0, 0.85, 0.0), d.line);
      }
      col *= 0.8;
    }

    #ifdef RT_MEASURE
    // ---------------------------------------------------------------- the grime measure (grime.ts)
    // what is left here (with the mask) beside what there is without it: dirt and crust in red and green, rust
    // (where no crust hides it) in blue and alpha; on the glass pass only the glass, the rest of the car black
    // (it still hides what is behind it)
    float dAll = 0.0;
    float rAll = 0.0;
    #ifdef RT_WEAR
    {
      float du;
      float mu;
      float rr;
      float cr;
      float cRim;
      rtDirtMasks(wearAll.x, vObj, on, height, ao, du, mu);
      float rAllRaw = rtRust(wearAll.y, vObj, on, height, ao, rr);
      #ifdef RT_GLASS
      cr = rtCrust(rtGlassThick(wearAll.w), vObj, on, 0.6, 1.0, cRim);
      dAll = max(max(cr, rtGlassFilm(wearAll.w)), smoothstep(0.08, 0.3, wearAll.x * (1.0 - smoothstep(0.55, 1.15, height))));
      #else
      cr = rtCrust(wearAll.w, vObj, on, height, ao, cRim);
      dAll = max(max(du, mu), cr);
      #endif
      rAll = rAllRaw * (1.0 - cr);
    }
    #endif
    float rHere = rust * (1.0 - crust);
    if (uMeasureGlass > 0.5) gl_FragColor = glassHere > 0.5 ? vec4(dirtHere, dAll, 0.0, 0.0) : vec4(0.0);
    else gl_FragColor = glassHere > 0.5 ? vec4(0.0) : vec4(dirtHere, dAll, rHere, rAll);
    #elif (defined(RT_GLASS) || defined(RT_LENS)) && !defined(RT_CRUSTCUT)
    gl_FragColor = vec4(col, alpha);
    #else
    #ifdef RT_CRUSTCUT
    // (caked on a window: its own lines, not the cabin's behind it)
    inkBase = vec3(0.15, 0.12, 0.09);
    #endif
    float ink = rtCarInk(inkBase);
    // the cabin seen from outside (through the glass): its own lines faint, about 40%, its outline — the window
    // frame, the edge of a door — as strong as ever. Its ids are packed into a band of their own above all the
    // car's others (0.206…0.228, scattered: ink between two of them is weak, between one of them and anything
    // else it is full). From the driver's seat the cabin keeps its ordinary ids.
    vec3 camCar = (uWorldToCar * vec4(cameraPosition, 1.0)).xyz;
    vec3 cabLo = uCabinMin - 0.15;
    vec3 cabHi = uCabinMax + 0.15;
    float camIn = step(cabLo.x, camCar.x) * step(camCar.x, cabHi.x) * step(cabLo.y, camCar.y) * step(camCar.y, cabHi.y) * step(cabLo.z, camCar.z) * step(camCar.z, cabHi.z);
    if (inCabin > 0.5 && camIn < 0.5) ink = 0.206 + 0.022 * fract(ink * 53.7);
    // (a part being looked at writes its ids in a band of their own under every other id, 0.006…0.032: the
    // frame draws its outline in light where it meets anything else — frame.ts inkAt)
    if (hlOn > 0.5) ink = 0.006 + 0.026 * fract(ink * 7.31);
    #if defined(RT_PAINT)
    // a spray can's brush on it: the paint's colour at 0.55 with the spray's own fall-off, a 4 mm rim (amber and
    // dashed over rust or dirt), thin paint within 0.8 m outside it flickering — docs/V3/plan/hands.md §六
    if (uBrushOn > 0.5) {
      vec3 bd = vPos - uBrushC;
      float bh = dot(bd, uBrushN);
      if (abs(bh) < max(0.05, uBrushR * 0.5) && dot(normalize(vNormal), uBrushN) > 0.1) {
        vec3 bp = bd - uBrushN * bh;
        float br = length(bp);
        float fill = (1.0 - smoothstep(uBrushR * 0.35, uBrushR, br)) * 0.55;
        col = mix(col, uBrushColor, fill);
        vec3 bt = normalize(abs(uBrushN.y) < 0.9 ? cross(uBrushN, vec3(0.0, 1.0, 0.0)) : cross(uBrushN, vec3(1.0, 0.0, 0.0)));
        float ang = atan(dot(bp, cross(uBrushN, bt)), dot(bp, bt));
        float dash = uBrushWarn > 0.5 ? step(0.5, fract(ang * 3.8197)) : 1.0;
        float rim = 1.0 - smoothstep(0.002, 0.0045, abs(br - uBrushR));
        col = mix(col, uBrushWarn > 0.5 ? vec3(1.0, 0.55, 0.08) : vec3(1.0), rim * dash * 0.9);
        #ifdef RT_MASK
        if (uCoatOn > 0.5 && vMaskUv.x > -0.5 && br > uBrushR && br < uBrushR + 0.8) {
          float ca = max(texture2D(tCoat, vMaskUv).a, texture2D(tCoatWet, vMaskUv).a);
          float thin = step(0.04, ca) * (1.0 - smoothstep(0.75, 0.9, ca));
          col = mix(col, uBrushColor, thin * (0.14 + 0.12 * sin(uTime * 5.0)));
        }
        #endif
      }
    }
    #endif
    gl_FragColor = vec4(col, ink);
    #endif
    // (held and over the middle of the view: seen through there — the alpha is its opacity now, blended over; drawn
    // alone into a layer that is laid over the frame — render/frame.ts SeeLayer — the alpha says where it is)
    #ifndef RT_MEASURE
    if (uSeeThrough.y > 1.5) {
      #if !((defined(RT_GLASS) || defined(RT_LENS)) && !defined(RT_CRUSTCUT))
      gl_FragColor.a = 1.0;
      #endif
    } else if (uSeeThrough.x > 0.0) {
      float see;
      if (uSeeThrough.y > 0.5) {
        // (in a box: to a quarter within it, back to whole a little way outside it)
        vec2 sd = abs(gl_FragCoord.xy - uSeeBox.xy) - uSeeBox.zw;
        see = 1.0 - uSeeThrough.x * 0.75 * (1.0 - smoothstep(0.0, 0.04, max(sd.x, sd.y) / max(1.0, uSeeThrough.w)));
      } else {
        float sr = length(gl_FragCoord.xy - 0.5 * uSeeThrough.zw) / max(1.0, uSeeThrough.w);
        see = 1.0 - uSeeThrough.x * 0.7 * (1.0 - smoothstep(0.12, 0.42, sr));
      }
      #if (defined(RT_GLASS) || defined(RT_LENS)) && !defined(RT_CRUSTCUT)
      gl_FragColor.a *= see;
      #else
      gl_FragColor.a = see;
      #endif
    }
    #endif
  }
`, HEADLIGHT_ZERO_ENABLED), UNIFORM_WEAR_COLOR_ENABLED);

// ------------------------------------------------------------------------------------------ materials

/** what a geometry carries, which picks the variant of a material */
export interface Variant {
  ao: boolean;
  vpaint: boolean;
  vwear: boolean;
  vpart: boolean;
  /** MASK UVs (aMaskUv): the look's grime mask applies */
  vmask?: boolean;
  /** the grime measure's twin (grime.ts): writes what dirt is left, not a colour */
  measure?: boolean;
  /** a window's opaque twin (drawn again over the same faces): the crust where it is thick, hiding what is
   *  behind it — the cabin, its lines — as glass drawn see-through cannot */
  crustCut?: boolean;
}

function variantOf(g: THREE.BufferGeometry, name: CarMaterialName): Variant {
  const paint = name === 'paint' || name === 'paint_b';
  return { ao: g.hasAttribute('color'), vpaint: paint && g.hasAttribute('aPaint'), vwear: g.hasAttribute('aWear'), vpart: g.hasAttribute('aPartId'), vmask: g.hasAttribute('aMaskUv') };
}

const variantKey = (name: string, v: Variant): string =>
  `${name}|${v.ao ? 'a' : ''}${v.vpaint ? 'p' : ''}${v.vwear ? 'w' : ''}${v.vpart ? 'i' : ''}${v.vmask ? 'm' : ''}${v.measure ? 'M' : ''}${v.crustCut ? 'C' : ''}`;

/** a 1 by 1 stand-in for a look without a grime mask (never sampled: uGrimeOn is 0) */
const NO_GRIME = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
NO_GRIME.needsUpdate = true;

/** a recipe's wear limits as four: dirt, rust, fading, crust (the crust as the dirt unless given) */
function wearMax(r: Recipe): [number, number, number, number] {
  const w = r.wear ?? [0, 0, 0];
  return [w[0], w[1], w[2], w[3] ?? w[0]];
}

/** the materials of one car */
export class CarLook {
  private readonly mats = new Map<string, THREE.ShaderMaterial>();
  private readonly lights: Required<CarLights> = { head: 0, tail: false, brake: 0, turnLeft: false, turnRight: false, reverse: false, dash: -1 };
  readonly paint = new THREE.Color();
  readonly paint2 = new THREE.Color();
  /** shared by every material of this car */
  private readonly shared = {
    uWear: { value: new THREE.Vector4() },
    /** the grime mask (grime.ts) over the meshes with MASK UVs, its size, and how the look splits into units */
    uGrimeOn: { value: 0 },
    tGrime: { value: NO_GRIME as THREE.Texture },
    /** a coat of paint sprayed on (coat.ts, setCoat): what has set, what is wet, rust coming back through it */
    uCoatOn: { value: 0 },
    tCoat: { value: NO_GRIME as THREE.Texture },
    tCoatWet: { value: NO_GRIME as THREE.Texture },
    uCoatBleed: { value: 0 },
    uGrimeSize: { value: new THREE.Vector2(1, 1) },
    uGrimeKind: { value: 0 },
    uGrimeFlash: { value: new THREE.Vector2(0, -1) },
    uGrimeWet: { value: 1 },
    uWorldToCar: { value: new THREE.Matrix4() },
    uHighlight: { value: new THREE.Vector4(0.55, 0.92, 1.0, 0) },
    uHighlightId: { value: -1 },
    /** the held thing seen through (setSeeThrough): x how far, zw the frame's size in pixels; 0 for all else */
    uSeeThrough: { value: new THREE.Vector4(0, 0, 1, 1) },
    uSeeBox: { value: new THREE.Vector4(0, 0, 1, 1) },
    /** height of the body (m, car frame): where on its side the mirrored horizon sits */
    uBodyHeight: { value: 1.4 },
    /** the cabin as a box in the car frame (min > max = none): inside it metals and glass mirror the room */
    uCabinMin: { value: new THREE.Vector3(1, 1, 1) },
    uCabinMax: { value: new THREE.Vector3(-1, -1, -1) },
    uBootMin: { value: new THREE.Vector3(1, 1, 1) },
    uBootMax: { value: new THREE.Vector3(-1, -1, -1) },
    uShowHere: { value: 0 },
    /** 1 = under a roof (a garage, a shed): the world's rain and snow do not reach it */
    uShelter: { value: 0 },
    /**
     * the light inside its cabin (linear RGB: the room's lamp, a lamp switched on in a motorhome, a television's
     * flicker), the look's own and not the world's (setCabinLamp: docs/V3/nodes/M2-rv.md)
     */
    uCabinLamp: { value: new THREE.Color(0, 0, 0) },
    /** the wipers (setWipers, setWipe): their arcs of the windscreen and where they are in their cycle */
    uWipe: { value: new THREE.Vector4(0, 0, 1.5, 0) },
    // (w 0: no wiper)
    uWiperP0: { value: new THREE.Vector4(0, 0, 0, 0) },
    uWiperN0: { value: new THREE.Vector4(0, 0, 0, 0) },
    uWiperU0: { value: new THREE.Vector4(0, 0, 0, 0) },
    uWiperP1: { value: new THREE.Vector4(0, 0, 0, 0) },
    uWiperN1: { value: new THREE.Vector4(0, 0, 0, 0) },
    uWiperU1: { value: new THREE.Vector4(0, 0, 0, 0) },
  };
  /** names met in apply() that are not conventional (drawn as plastic_int) */
  readonly unknown = new Set<string>();
  /** meshes whose material was swapped for a highlight, and what they had */
  private readonly lit = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();

  private fixedHeight: boolean;

  /** the paint's share of a car's gloss (CarLookOptions.matte) */
  private readonly gloss: number;
  private cleanable = true;
  private wantShowHere = false;
  private sheen = 0;

  constructor(opts: CarLookOptions = {}) {
    this.bases = opts.bases ?? {};
    this.gloss = opts.matte ?? 1;
    this.fixedHeight = opts.bodyHeight !== undefined;
    if (opts.bodyHeight !== undefined) this.shared.uBodyHeight.value = opts.bodyHeight;
    this.paint.set(opts.paint ?? 0x9e2f22);
    this.paint2.set(opts.paint2 ?? 0xe6dccb);
    this.shared.uWear.value.set(opts.dirt ?? 0, opts.rust ?? 0, opts.wear ?? 0, opts.crust ?? 0);
  }

  /** the vehicle's own colours for the materials that have one by the vehicle (CarLookOptions.bases) */
  private readonly bases: Partial<Record<CarMaterialName, number>>;

  /** the material for a conventional name (created on first use, then shared by every mesh like it) */
  material(name: CarMaterialName, v: Variant = { ao: true, vpaint: false, vwear: false, vpart: false, vmask: false }): THREE.ShaderMaterial {
    const key = variantKey(name, v);
    let m = this.mats.get(key);
    if (m) return m;
    m = this.build(name, v);
    this.mats.set(key, m);
    this.refresh();
    return m;
  }

  private build(name: CarMaterialName, v: Variant): THREE.ShaderMaterial {
    const r = RECIPES[name];
    const defines: Record<string, string> = { [`RT_${r.family.toUpperCase()}`]: '' };
    if (r.cabin) defines.RT_CABIN = '';
    if (r.wear && (r.wear[0] > 0 || r.wear[1] > 0 || r.wear[2] > 0 || (r.wear[3] ?? 0) > 0)) defines.RT_WEAR = '';
    if (v.vmask) defines.RT_MASK = '';
    if (v.measure) defines.RT_MEASURE = '';
    if (v.crustCut) defines.RT_CRUSTCUT = '';
    // only paint takes its colour from the vertices (a merged chrome mesh carries no paint of its own)
    if (v.vpaint && (name === 'paint' || name === 'paint_b')) defines.RT_VPAINT = '';
    if (v.vwear) defines.RT_VWEAR = '';
    if (v.vpart) defines.RT_VPART = '';
    const transparent = (r.family === 'glass' || r.family === 'lens') && !v.measure && !v.crustCut;
    if (r.family === 'glass' || r.family === 'lens') defines.RT_DOUBLE = '';
    const base = new THREE.Color(r.base[0], r.base[1], r.base[2]);
    if (name === 'paint') base.copy(this.paint);
    if (name === 'paint_b') base.copy(this.paint2);
    const own = this.bases[name];
    if (own !== undefined) base.set(own);
    const mat = new THREE.ShaderMaterial({
      defines,
      vertexColors: v.ao,
      side: r.family === 'glass' || r.family === 'lens' ? THREE.DoubleSide : THREE.FrontSide,
      uniforms: {
        ...globals,
        ...carEnvUniforms,
        uZenith: skyUniforms.uZenith,
        uMid: skyUniforms.uMid,
        uHorizon: skyUniforms.uHorizon,
        uGlow: skyUniforms.uGlow,
        uSunVis: skyUniforms.uSunVis,
        tClouds: skyUniforms.tClouds,
        uCloudsOn: skyUniforms.uCloudsOn,
        ...this.shared,
        uBase: { value: base },
        // (a painted thing that is not a car: its clear coat dulled)
        uLook: { value: r.family === 'paint' && this.gloss !== 1 ? new THREE.Vector4(r.look[0] * this.gloss, r.look[1], r.look[2] * this.gloss, r.look[3]) : new THREE.Vector4(...r.look) },
        uWearMax: { value: new THREE.Vector4(...wearMax(r)) },
        uPattern: { value: r.pattern ?? 0 },
        uInkSeed: { value: r.ink },
        uTint: { value: new THREE.Color(...(r.tint ?? [1, 1, 1])) },
        uOpacity: { value: r.opacity ?? 1 },
        uLamp: { value: name === 'emit' ? 2.2 : 0 },
        uLampQ: { value: new THREE.Vector4() },
      },
      vertexShader: GLSL_CAR_VERTEX,
      fragmentShader: GLSL_CAR_FRAGMENT,
    });
    if (v.measure) {
      mat.blending = THREE.NoBlending;
      mat.depthWrite = true;
    }
    if (transparent) {
      // premultiplied: the shader writes what the glass adds and alpha = how much of the back it hides;
      // the alpha channel (ink ids, paint mask) is kept as it is
      mat.transparent = true;
      mat.blending = THREE.CustomBlending;
      mat.blendSrc = THREE.OneFactor;
      mat.blendDst = THREE.OneMinusSrcAlphaFactor;
      mat.blendSrcAlpha = THREE.ZeroFactor;
      mat.blendDstAlpha = THREE.OneFactor;
      mat.depthWrite = false;
    }
    mat.name = `car:${name}`;
    mat.userData.carName = name;
    if (this.sheen > 0 && (name === 'paint' || name === 'paint_b')) this.applySheen(mat, name);
    if (v.crustCut) mat.userData.crustCut = true;
    if (PATTERN_LITERAL_ENABLED && r.family === 'matte') registerCarPatternLiteral(mat);
    return mat;
  }

  /** swap the materials of every mesh under root by their names; glass and lenses stay out of the shadow maps */
  apply(root: THREE.Object3D): this {
    // the painted body's height and the cabin, in the root's own frame (unless they were set)
    if (!this.fixedHeight || !this.fixedCabin) {
      const shape = measureCarShape(root);
      if (!this.fixedHeight) this.shared.uBodyHeight.value = shape.bodyHeight;
      if (!this.fixedCabin) this.putCabin(shape.cabin);
    }
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const swap = (m: THREE.Material): THREE.Material => {
        let n = carMaterialName(m.name);
        if (!n) {
          this.unknown.add(m.name || '(unnamed)');
          n = 'plastic_int';
        }
        return this.material(n, variantOf(mesh.geometry, n));
      };
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      if (mats.some((m) => m.transparent)) {
        mesh.renderOrder = 9;
        mesh.userData.carNoShadow = true;
      }
    });
    return this;
  }

  setPaint(c: THREE.ColorRepresentation): void {
    this.paint.set(c);
    this.refresh();
  }

  setPaint2(c: THREE.ColorRepresentation): void {
    this.paint2.set(c);
    this.refresh();
  }

  /** the cabin box in the car frame (null = none), as set by setCabin or measured */
  private putCabin(box: THREE.Box3 | null): void {
    if (box) {
      this.shared.uCabinMin.value.copy(box.min);
      this.shared.uCabinMax.value.copy(box.max);
    } else {
      this.shared.uCabinMin.value.set(1, 1, 1);
      this.shared.uCabinMax.value.set(-1, -1, -1);
    }
  }

  /**
   * The cabin as a box in the car frame: inside it metals mirror the room and glass is clear. null = no
   * cabin; undefined = measure it again at the next apply() (see measureCarShape).
   */
  /** the boot's box in the car frame (null: none): what is in it shows no dirt (docs/V3/plan/hands.md §五) */
  setBoot(box: THREE.Box3 | null): void {
    if (box) {
      this.shared.uBootMin.value.copy(box.min);
      this.shared.uBootMax.value.copy(box.max);
    } else {
      this.shared.uBootMin.value.set(1, 1, 1);
      this.shared.uBootMax.value.set(-1, -1, -1);
    }
  }

  /** the dirt left lit on this look (the vehicle or the part looked at with a cleaning tool in the hands) */
  setShowHere(on: boolean): void {
    this.wantShowHere = on;
    this.shared.uShowHere.value = on && this.cleanable ? 1 : 0;
  }

  /** whether this look may show the grime highlight (uGrimeShow / H); false suppresses it even when setShowHere(true) */
  setCleanable(on: boolean): void {
    this.cleanable = on;
    this.shared.uShowHere.value = this.wantShowHere && on ? 1 : 0;
  }

  /** boost gloss and rim specular on paint & paint_b materials without altering GLSL or mutating base recipes */
  setSheen(boost: number): void {
    const next = Number.isFinite(boost) ? Math.max(0, Math.min(2, boost)) : 0;
    if (next === this.sheen) return;
    this.sheen = next;
    for (const m of this.mats.values()) {
      const n = m.userData.carName as CarMaterialName | undefined;
      if (n === 'paint' || n === 'paint_b') this.applySheen(m, n);
    }
  }

  private applySheen(m: THREE.ShaderMaterial, n: 'paint' | 'paint_b'): void {
    const r = RECIPES[n];
    const u = m.uniforms.uLook.value as THREE.Vector4;
    const g = r.look[0] * this.gloss;
    const rim = r.look[2] * this.gloss;
    u.set(g * (1 + 0.35 * this.sheen), r.look[1], rim * (1 + 0.65 * this.sheen), r.look[3]);
  }

  setCabin(box: THREE.Box3 | null | undefined): void {
    this.fixedCabin = box !== undefined;
    if (box !== undefined) this.putCabin(box);
  }
  private fixedCabin = false;

  /**
   * Height of the painted body above its ground (m): where the mirrored horizon runs along the sides.
   * null = measure it at apply() (see measureCarShape). A part's look takes its car's.
   */
  setBodyHeight(h: number | null): void {
    this.fixedHeight = h !== null;
    if (h !== null) this.shared.uBodyHeight.value = Math.max(0.3, h);
  }

  /** wear of the whole car (merged meshes add their own per vertex): dirt, rust, faded paint, crust, 0…1 */
  setWear(w: { dirt?: number; rust?: number; wear?: number; crust?: number }): void {
    const u = this.shared.uWear.value;
    if (w.dirt !== undefined) u.x = w.dirt;
    if (w.rust !== undefined) u.y = w.rust;
    if (w.wear !== undefined) u.z = w.wear;
    if (w.crust !== undefined) u.w = w.crust;
  }

  /**
   * The look's grime mask (grime.ts): what is left of the dirt, crust and rust over its meshes' MASK UVs, in
   * place of the amounts setWear gives (null: none, the amounts as they are). kind: how its surface splits into
   * units for the flash (0 a part, 1 a body).
   */
  setGrime(mask: { texture: THREE.Texture; size: number } | null, kind: 0 | 1 = 0): void {
    this.shared.uGrimeOn.value = mask ? 1 : 0;
    this.shared.tGrime.value = mask?.texture ?? NO_GRIME;
    this.shared.uGrimeSize.value.set(mask?.size ?? 1, mask?.size ?? 1);
    this.shared.uGrimeKind.value = kind;
  }

  /** a coat of paint sprayed on (coat.ts: its set and its wet targets), null: none */
  setCoat(c: { dry: THREE.WebGLRenderTarget; wet: THREE.WebGLRenderTarget } | null): void {
    this.shared.uCoatOn.value = c ? 1 : 0;
    this.shared.tCoat.value = c?.dry.texture ?? NO_GRIME;
    this.shared.tCoatWet.value = c?.wet.texture ?? NO_GRIME;
  }

  /** how far rust painted over without grinding has come back through the coat (0…1) */
  setCoatBleed(k: number): void {
    this.shared.uCoatBleed.value = k;
  }

  /** has a coat of paint sprayed on */
  get hasCoat(): boolean {
    return this.shared.uCoatOn.value > 0.5;
  }

  /** has a grime mask */
  get hasGrime(): boolean {
    return this.shared.uGrimeOn.value > 0.5;
  }

  /** how much of the sponge's wet is left on the look (0…1: it dries all over at once) */
  setGrimeWet(k: number): void {
    this.shared.uGrimeWet.value = Math.min(1, Math.max(0, k));
  }

  /** a unit coming clean flashes (strength 0…1, fading in the caller's hands; unit −1 = the whole look) */
  setGrimeFlash(strength: number, unit = -1): void {
    this.shared.uGrimeFlash.value.set(Math.max(0, strength), unit);
  }

  /**
   * How far the car is out of the weather: 0 = in the open (default: the world's wetness beads on it and
   * its snow settles on the roof), 1 = under a roof. Between = a carport, an open barn. (A room of the
   * world's — uRoomMin/Max, the garage — keeps it out by itself.)
   */
  setShelter(s: number): void {
    this.shared.uShelter.value = Math.min(1, Math.max(0, s));
  }

  /** the light inside the cabin box (linear RGB; black: none) */
  setCabinLamp(c: THREE.Color): void {
    this.shared.uCabinLamp.value.copy(c);
  }

  /** the wipers' arcs of the windscreen (car frame; up to two; none: no wipers) */
  setWipers(arcs: readonly WiperArc[]): void {
    const s = this.shared;
    const slots = [
      [s.uWiperP0, s.uWiperN0, s.uWiperU0],
      [s.uWiperP1, s.uWiperN1, s.uWiperU1],
    ] as const;
    for (let i = 0; i < 2; i++) {
      const a = arcs[i];
      const [p, n, u] = slots[i];
      if (!a) {
        n.value.set(0, 0, 0, 0);
        continue;
      }
      p.value.set(a.pivot.x, a.pivot.y, a.pivot.z, a.r0);
      n.value.set(a.axis.x, a.axis.y, a.axis.z, a.r1);
      u.value.set(a.rest.x, a.rest.y, a.rest.z, a.sweep);
    }
  }

  /**
   * Where the wipers are in their cycle (0…1, as the weather's), the seconds a cycle takes (0: parked, the rain
   * beads all over), the seconds the rain takes to bead again where a blade went, and the dirt they took off
   * their arcs (the arcs show that much less of it)
   */
  setWipe(phase: number, period: number, regrow: number, wiped: number): void {
    this.shared.uWipe.value.set(phase, Math.max(0, period), Math.max(0.05, regrow), Math.max(0, wiped));
  }

  /** the car's frame (its root's world matrix): dirt is measured up from its ground */
  setCarFrame(matrixWorld: THREE.Matrix4): void {
    this.shared.uWorldToCar.value.copy(matrixWorld).invert();
  }

  setLights(l: CarLights): void {
    Object.assign(this.lights, l);
    this.refresh();
  }

  /**
   * Light up the part one is looking at: a mesh (or group) drawn on its own, or the part id of a merged
   * mesh (aPartId); null = none. The colour is the system's cyan-white unless given.
   */
  setHighlight(target: THREE.Object3D | number | null, color?: THREE.ColorRepresentation): void {
    for (const [mesh, m] of this.lit) mesh.material = m;
    this.lit.clear();
    const h = this.shared.uHighlight.value;
    if (color !== undefined) {
      const c = new THREE.Color(color);
      h.set(c.r, c.g, c.b, h.w);
    }
    this.shared.uHighlightId.value = typeof target === 'number' ? target : -1;
    h.w = typeof target === 'number' ? 1 : 0;
    if (target && typeof target !== 'number') {
      target.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        this.lit.set(mesh, mesh.material);
        const one = (m: THREE.Material): THREE.Material => this.highlighted(m as THREE.ShaderMaterial);
        mesh.material = Array.isArray(mesh.material) ? mesh.material.map(one) : one(mesh.material);
      });
    }
  }

  /** a material's twin that is lit up (same program: only uniforms differ) */
  private highlighted(m: THREE.ShaderMaterial): THREE.Material {
    const key = `hl|${m.uuid}`;
    let h = this.mats.get(key);
    if (!h) {
      h = m.clone();
      h.uniforms = { ...m.uniforms, uHighlight: { value: this.shared.uHighlight.value.clone().setW(1) }, uHighlightId: { value: -1 } };
      h.name = `${m.name}+hl`;
      h.userData.carName = m.userData.carName;
      this.mats.set(key, h);
    }
    return h;
  }

  /** push colours and lamps into the materials */
  private refresh(): void {
    const l = this.lights;
    const dash = l.dash >= 0 ? l.dash : l.head > 0 ? 1 : 0;
    for (const m of this.mats.values()) {
      const n = m.userData.carName as CarMaterialName | undefined;
      const u = m.uniforms;
      if (n === 'paint') u.uBase.value.copy(this.paint);
      else if (n === 'paint_b') u.uBase.value.copy(this.paint2);
      else if (n === 'lens_head') {
        const head = l.head > 0 ? (l.head > 1 ? 4.2 : 3.2) : 0;
        const rev = l.reverse ? 2.4 : 0;
        u.uLampQ.value.set(head, head, rev, rev);
      } else if (n === 'lens_tail') {
        // (kept under the tone curve's knee, a lit tail lamp stays red: brighter, it would go orange and white)
        const t = (l.tail ? 0.95 : 0) + l.brake * 2.2;
        u.uLampQ.value.set(t, t, t, t);
      } else if (n === 'lens_amber') {
        const left = l.turnLeft ? 3.0 : 0;
        const right = l.turnRight ? 3.0 : 0;
        u.uLampQ.value.set(left, right, left, right);
      } else if (n === 'gauge') u.uLamp.value = dash;
    }
  }

  /**
   * The held thing seen through where it stands over the middle of the view (docs/V3/plan/growth.md §1.7): how
   * far (0 not at all … 1 its middle at 0.3), and the size of the frame drawn into (px). Fading, its materials
   * are blended and keep the ink the world wrote under them; not, they are drawn as always.
   */
  setSeeThrough(k: number, w: number, h: number, box?: { x: number; y: number; hx: number; hy: number }): void {
    const u = this.shared.uSeeThrough.value;
    // (not before its blended programs are compiled: warmSeeThrough)
    const on = k > 0.002 && this.twinsReady;
    u.set(on ? k : 0, box ? 1 : 0, w, h);
    // (in a box on the screen and not about its middle: the wheel before the instruments — docs/V3/plan/finish.md §五)
    if (box) this.shared.uSeeBox.value.set(box.x, box.y, box.hx, box.hy);
    if (on === this.seeing) return;
    this.seeing = on;
    for (const m of this.mats.values()) {
      // (glass and lenses blend already, by their own opacity: left as they are)
      if (m.userData.ownBlend === undefined) m.userData.ownBlend = m.transparent;
      if (m.userData.ownBlend) continue;
      m.transparent = on;
      m.blending = on ? THREE.CustomBlending : THREE.NormalBlending;
      m.blendSrc = THREE.SrcAlphaFactor;
      m.blendDst = THREE.OneMinusSrcAlphaFactor;
      // (the alpha under it — the ink of what is behind — stays)
      m.blendSrcAlpha = THREE.ZeroFactor;
      m.blendDstAlpha = THREE.OneFactor;
      m.needsUpdate = true;
    }
  }

  private seeing = false;

  /**
   * Drawn alone into a layer of its own that is laid over the frame, seen through there (render/frame.ts SeeLayer: the
   * thing carried, as Nomad Drive does): its materials write how much of each pixel they cover in place of their ink,
   * and stay as they are otherwise — not blended, nothing to compile
   */
  drawnAlone(on: boolean): void {
    const u = this.shared.uSeeThrough.value;
    if (on) u.set(0, 2, u.z, u.w);
    else if (u.y > 1.5) u.set(0, 0, u.z, u.w);
  }

  /** the blended twins of the look's materials (warmSeeThrough), how many materials they were made for, and whether their programs are ready */
  private readonly twins: THREE.ShaderMaterial[] = [];
  private twinsOf = -1;
  private twinsReady = true;

  /**
   * The see-through programs compiled ahead (docs/V3/plan/finish.md F0). Seen through, a material is blended, and a
   * blended material's program is another than the opaque one's: it was compiled the moment the held thing first
   * stood over the mark, the view stopped for 0.7 s a material (a jerrycan's two: 1.4 s, measured). A twin of each of
   * the look's materials, blended as setSeeThrough blends them, is compiled in the background as the thing comes into
   * the hands; until the twins are ready the thing is not seen through. Asked every frame: nothing to do unless the
   * look has got new materials since.
   */
  warmSeeThrough(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): void {
    if (this.twinsOf === this.mats.size) return;
    this.twinsOf = this.mats.size;
    const have = new Set(this.twins.map((t) => t.userData.twinOf as THREE.Material));
    const fresh: THREE.ShaderMaterial[] = [];
    for (const m of this.mats.values()) {
      // (glass and lenses blend already, by their own opacity: no twin; one seen through now is its own twin)
      const own = m.userData.ownBlend === undefined ? m.transparent && !this.seeing : (m.userData.ownBlend as boolean);
      if (own || have.has(m)) continue;
      const t = m.clone();
      t.transparent = true;
      t.blending = THREE.CustomBlending;
      t.blendSrc = THREE.SrcAlphaFactor;
      t.blendDst = THREE.OneMinusSrcAlphaFactor;
      t.blendSrcAlpha = THREE.ZeroFactor;
      t.blendDstAlpha = THREE.OneFactor;
      t.userData = { twinOf: m };
      fresh.push(t);
    }
    if (!fresh.length) return;
    this.twins.push(...fresh);
    this.twinsReady = false;
    const group = new THREE.Group();
    group.name = 'warmup:seeThrough';
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0.001, 0, 0, 0, 0.001, 0], 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1], 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute([1, 1, 1, 1, 1, 1, 1, 1, 1], 3));
    for (const t of fresh) {
      const mesh = new THREE.Mesh(geo, t);
      mesh.frustumCulled = false;
      group.add(mesh);
    }
    group.position.copy(camera.position);
    scene.add(group);
    const made = this.twinsOf;
    const done = (): void => {
      scene.remove(group);
      geo.dispose();
      // (more materials came meanwhile: their twins are being compiled, and say so when they are ready)
      if (this.twinsOf === made) this.twinsReady = true;
    };
    renderer.compileAsync(group, camera, scene).then(done, done);
  }

  /** every material this car uses (for counting programs, disposing) */
  get materials(): THREE.ShaderMaterial[] {
    return [...this.mats.values()];
  }

  dispose(): void {
    for (const m of this.mats.values()) m.dispose();
    this.mats.clear();
  }
}

/** a wiper's arc of the windscreen as the glass takes it (car frame: the model's, metres) */
export interface WiperArc {
  pivot: THREE.Vector3;
  /** the axis it turns about (unit; its sweep turns about it right-handed) */
  axis: THREE.Vector3;
  /** the blade at rest (unit, square to the axis) */
  rest: THREE.Vector3;
  /** the blade's reach from the pivot: its inner and outer ends */
  r0: number;
  r1: number;
  /** how far it sweeps about the axis (rad, signed) */
  sweep: number;
}

/** the conventional name of a mesh's (first or i-th) material: the GLB's own, kept in userData.mat, or ours */
export function meshCarMaterialName(mesh: THREE.Mesh, i = 0): CarMaterialName | null {
  const kept = mesh.userData.mat as string[] | undefined;
  if (kept?.[i]) return carMaterialName(kept[i]);
  const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  const m = list[i] ?? list[0];
  if (!m) return null;
  const ours = m.userData?.carName as CarMaterialName | undefined;
  return ours ?? carMaterialName(m.name.replace(/^car:/, ''));
}

/**
 * The shape a car's look needs to know, in the frame of `root` (a car model with its fitted parts; origin on
 * the ground): the painted body's height (from the paint meshes; a load on the roof, an antenna is not the
 * body) and the cabin, a box round the seats, cloth and dials (a hand's width larger, kept under the roof
 * skin; null if the model has none). Works on loaded GLBs and on meshes already given car materials. The
 * same rules apply() uses; set the results on every look of the car with setBodyHeight / setCabin.
 */
export function measureCarShape(root: THREE.Object3D): { bodyHeight: number; cabin: THREE.Box3 | null } {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert();
  const painted = new THREE.Box3();
  const all = new THREE.Box3();
  const boxes: { box: THREE.Box3; names: (CarMaterialName | null)[] }[] = [];
  const paintMeshes: THREE.Mesh[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.visible) return;
    // (a part's geometry never changes: its box once, not every time the car is measured)
    if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
    const b = m.geometry.boundingBox!.clone().applyMatrix4(inv.clone().multiply(m.matrixWorld));
    const count = Array.isArray(m.material) ? m.material.length : 1;
    const names = Array.from({ length: count }, (_, i) => meshCarMaterialName(m, i));
    boxes.push({ box: b, names });
    all.union(b);
    if (names.some((n) => n === 'paint' || n === 'paint_b')) {
      painted.union(b);
      paintMeshes.push(m);
    }
  });
  const body = painted.isEmpty() ? all : painted;
  // (the top of the paint above the ground: the sides are banded by height above the ground)
  const bodyHeight = body.isEmpty() ? 1.4 : Math.max(0.3, body.max.y);
  const cabin = new THREE.Box3();
  for (const { box, names } of boxes) {
    if (!names.some((n) => n === 'fabric' || n === 'leather' || n === 'gauge')) continue;
    if (box.max.y > bodyHeight + 0.02) continue;
    cabin.union(box);
  }
  if (cabin.isEmpty()) return { bodyHeight, cabin: null };
  cabin.expandByScalar(0.05);
  cabin.max.y = Math.min(cabin.max.y + 0.12, bodyHeight - 0.05);
  // a cabin is the room under a roof: paint over it in at least three quarters of its floor plan (looked for
  // straight down from above). A bike's saddle and dials are out in the open: its tank stands over the front
  // of them, not over all of it
  const over = [false, false, false, false];
  const rc = new THREE.Raycaster();
  const down = new THREE.Vector3(0, -1, 0).transformDirection(root.matrixWorld);
  const sx = cabin.max.x - cabin.min.x;
  const sz = cabin.max.z - cabin.min.z;
  for (let q = 0; q < 4; q++) {
    const at = new THREE.Vector3(cabin.min.x + sx * (q & 1 ? 0.75 : 0.25), bodyHeight + 1, cabin.min.z + sz * (q & 2 ? 0.75 : 0.25)).applyMatrix4(root.matrixWorld);
    rc.set(at, down);
    const hit = rc.intersectObjects(paintMeshes, false)[0];
    if (hit && hit.point.clone().applyMatrix4(inv).y > cabin.max.y) over[q] = true;
  }
  if (over.filter(Boolean).length < 3) return { bodyHeight, cabin: null };
  return { bodyHeight, cabin };
}

/** swap a loaded model's materials for the car materials (see CarLook) */
export function applyCarMaterials(root: THREE.Object3D, opts: CarLookOptions = {}): CarLook {
  return new CarLook(opts).apply(root);
}

/** cast shadows from a car's opaque meshes (glass and lenses let the light through) */
export function carShadows(root: THREE.Object3D): void {
  root.traverse((o) => {
    if (!(o as THREE.Mesh).isMesh || o.userData.carNoShadow) return;
    o.layers.enable(LAYER_SHADOW_FAR);
    o.layers.enable(LAYER_SHADOW_NEAR);
  });
}

// ------------------------------------------------------------------------------------------ ghosts

export type GhostKind = 'empty' | 'replace' | 'blocked';

const ghosts = new Map<string, THREE.ShaderMaterial>();

/**
 * The hologram of a part that can be installed (Nomad Drive style): luminous light-green fill
 * (0.62, 1.00, 0.57) with an upward-sweeping light band and crisp white rim so every compatible
 * empty slot glows unmistakably from 15 m away. 'replace' uses cool aqua when aimed; 'blocked'
 * uses orange-red. The `xray` pass draws behind occluders (GreaterDepth + MaxEquation) at 20%
 * strength with a faint scrolling diagonal checker and white edge, keeping far-side slots gently
 * legible through the vehicle body without stacking.
 */
export function ghostMaterial(kind: GhostKind, focused = false, xray = false): THREE.ShaderMaterial {
  const key = `${kind}${focused ? '+' : ''}${xray ? 'x' : ''}`;
  let m = ghosts.get(key);
  if (m) return m;
  // sRGB (0.62, 1.00, 0.57) -> linear (0.34, 1.00, 0.29) so the ACES + sRGB pass renders crisp luminous light-green
  const color =
    kind === 'blocked'
      ? new THREE.Color(1.0, 0.14, 0.05)
      : kind === 'replace'
        ? new THREE.Color(0.18, 0.82, 1.0)
        : new THREE.Color(0.34, 1.0, 0.29);
  const dim = kind === 'replace' && !focused;
  // x: body fill, y: rim glow, z: sweep/pattern, w: emissive brightness (HDR-tuned so 15 m slots read clearly in daylight)
  const look = dim
    ? new THREE.Vector4(0.1, 1.0, 0.4, 0.9)
    : focused
      ? new THREE.Vector4(0.5, 2.2, 1.0, 1.95)
      : new THREE.Vector4(0.36, 1.65, 1.0, 1.55);
  // Behind occluders: 20% strength (Nomad Drive behindFactor = 0.2) with subtle scrolling checker and white rim.
  if (xray) look.w *= 0.2;
  m = new THREE.ShaderMaterial({
    uniforms: {
      ...globals,
      uGhostColor: { value: color },
      uGhost: { value: look },
      uGhostScan: { value: kind === 'replace' ? 38 : 22 },
      uGhostXray: { value: xray ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */ `
      ${GLSL_VERTEX_PARS}
      void main() {
        vec3 transformed = position;
        vec3 objNormal = normal;
        ${GLSL_VERTEX_MAIN}
      }`,
    fragmentShader: /* glsl */ `
      ${GLSL_FRAGMENT_PARS}
      ${GLSL_COMMON}
      uniform vec3 uGhostColor;
      uniform vec4 uGhost;
      uniform float uGhostScan;
      uniform float uGhostXray;
      void main() {
        #include <logdepthbuf_fragment>
        vec3 n = normalize(vNormal);
        if (!gl_FrontFacing) n = -n;
        vec3 v = normalize(cameraPosition - vPos);
        float ndv = abs(dot(n, v));
        float rim = pow(1.0 - ndv, 2.2);
        // edges of the model's own form: where the normal turns fast across the screen
        float crease = clamp(length(fwidth(n)) * 2.5, 0.0, 1.0);
        float y = vPos.y + uOriginOffset.y;
        // Upward-sweeping highlight band (speed 0.78, soft gaussian glow)
        float bandPhase = fract(y * 0.85 - uTime * 0.78);
        float sweep = exp(-pow((bandPhase - 0.5) / 0.14, 2.0));
        // Subtle scrolling diagonal checker for the see-through behind-body pass
        vec2 sc = gl_FragCoord.xy / 14.0 + vec2(uTime * 0.6, -uTime * 0.6);
        float chk = step(0.5, fract(sc.x)) * step(0.5, fract(sc.y)) + (1.0 - step(0.5, fract(sc.x))) * (1.0 - step(0.5, fract(sc.y)));
        float breathe = 0.9 + 0.1 * sin(uTime * 2.4);
        float k = uGhost.x + uGhost.y * rim + uGhost.y * 0.32 * crease + uGhost.z * 0.85 * sweep;
        if (uGhostXray > 0.5) k = 0.22 + 0.14 * chk + 1.45 * rim + 0.3 * crease;
        k *= breathe * uGhost.w;
        vec3 rimWhite = vec3(1.0) * pow(rim, 1.6) * (uGhostXray > 0.5 ? 0.95 : 0.7) * uGhost.w;
        vec3 c = uGhostColor * k + rimWhite;
        gl_FragColor = vec4(c, 0.8);
      }`,
    side: xray ? THREE.FrontSide : THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    depthFunc: xray ? THREE.GreaterDepth : THREE.LessEqualDepth,
    blending: THREE.CustomBlending,
    blendEquation: xray ? THREE.MaxEquation : THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendEquationAlpha: THREE.MinEquation,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneFactor,
  });
  m.name = `ghost:${key}`;
  ghosts.set(key, m);
  return m;
}

let ghostDepth: THREE.Material | null = null;

/**
 * Draw a whole model as a ghost of the given kind, out of the shadow maps. Each mesh gets a depth-only twin
 * drawn just before it, so the hologram is one skin (the surface nearest the eye), not every layer of the
 * part added up to white; and, when `xray` (default: focused or 'replace'), a third twin that hints what of
 * the ghost is hidden — a quarter as bright, never stacked — for a replacement sits inside the part it
 * would replace, and the ghost under the mark must always read. Two or three draw calls per mesh; ghosts are few. Calling it again on
 * the same model switches kind and state.
 */
/** every ghost program there is (kinds × focused × xray, and the depth pass), for the warm-up at the start */
export function ghostWarmMaterials(): THREE.Material[] {
  const out: THREE.Material[] = [];
  for (const k of ['empty', 'replace', 'blocked'] as GhostKind[]) for (const f of [false, true]) for (const x of [false, true]) out.push(ghostMaterial(k, f, x));
  const probe = new THREE.Mesh(new THREE.BufferGeometry());
  applyGhost(probe, 'empty');
  if (ghostDepth) out.push(ghostDepth);
  return out;
}

export function applyGhost(root: THREE.Object3D, kind: GhostKind, focused = false, xray = true): void {
  // (the depth drawn first by the ghost's own vertex code: three's own path rounds otherwise, and against the reversed
  // depth the ghost fought its own depth, patches of it there and gone frame to frame — docs/V3/plan/hands.md §〇.2)
  ghostDepth ??= new THREE.ShaderMaterial({
    uniforms: { ...globals },
    vertexShader: /* glsl */ `
      ${GLSL_VERTEX_PARS}
      void main() {
        vec3 transformed = position;
        vec3 objNormal = normal;
        ${GLSL_VERTEX_MAIN}
      }`,
    fragmentShader: /* glsl */ `
      ${GLSL_FRAGMENT_PARS}
      void main() {
        #include <logdepthbuf_fragment>
        gl_FragColor = vec4(0.0);
      }`,
    side: THREE.DoubleSide,
    transparent: true,
    colorWrite: false,
  });
  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh && !mesh.userData.ghostDepth && !mesh.userData.ghostXray) meshes.push(mesh);
  });
  for (const mesh of meshes) {
    mesh.material = ghostMaterial(kind, focused);
    mesh.layers.set(0);
    mesh.renderOrder = 21;
    if (!mesh.children.some((c) => c.userData.ghostDepth)) {
      const d = new THREE.Mesh(mesh.geometry, ghostDepth);
      d.userData.ghostDepth = true;
      d.renderOrder = 20;
      d.frustumCulled = mesh.frustumCulled;
      mesh.add(d);
    }
    let x = mesh.children.find((c) => c.userData.ghostXray) as THREE.Mesh | undefined;
    if (xray) {
      if (!x) {
        x = new THREE.Mesh(mesh.geometry);
        x.userData.ghostXray = true;
        x.renderOrder = 22;
        x.frustumCulled = mesh.frustumCulled;
        mesh.add(x);
      }
      x.material = ghostMaterial(kind, focused, true);
    } else if (x) mesh.remove(x);
  }
}
