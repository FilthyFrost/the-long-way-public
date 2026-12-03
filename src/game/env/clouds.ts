/**
 * Cumulus painted the way a background artist paints them (STYLE.md §7): a few big masses with
 * bright tops, a clean edge to their blue shade, and flat, deeper bases.
 *
 * Each cloud is a heap of spheres, smoothly merged; three sizes of round lumps push its skin
 * about and its base is cut level. A ray marcher draws them into a cube map around the player,
 * a strip at a time, so the sky itself is one lookup. Clouds stand on a world grid (same seed →
 * same sky) and drift with the wind; the cube is re-centred on the player every few hundred metres.
 */
import * as THREE from 'three';
import type { ProgramDescriptor } from '../render/nonmainPrograms';
import { hash2 } from '../../core/math/rng';
import { smoothstep } from '../../core/math/util';

export const MAX_CLOUDS = 20;
export const PER_CLOUD = 16;
const CELL = 5200;
const REACH = 26000;

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Tiling 3D texture of round lumps at three sizes (r, g, a) and a smooth field (b). */
function billowTexture(size = 32): THREE.Data3DTexture {
  const rnd = mulberry(90210);
  const grid = (f: number): Float32Array => {
    const p = new Float32Array(f * f * f * 3);
    for (let i = 0; i < p.length; i++) p[i] = rnd();
    return p;
  };
  const lumps = (pts: Float32Array, f: number, x: number, y: number, z: number): number => {
    const px = x * f;
    const py = y * f;
    const pz = z * f;
    const ix = Math.floor(px);
    const iy = Math.floor(py);
    const iz = Math.floor(pz);
    let best = 9;
    for (let dz = -1; dz <= 1; dz++) {
      const cz = (iz + dz + f) % f;
      for (let dy = -1; dy <= 1; dy++) {
        const cy = (iy + dy + f) % f;
        for (let dx = -1; dx <= 1; dx++) {
          const cx = (ix + dx + f) % f;
          const k = (cx + (cy + cz * f) * f) * 3;
          const ex = ix + dx + pts[k] - px;
          const ey = iy + dy + pts[k + 1] - py;
          const ez = iz + dz + pts[k + 2] - pz;
          const d = ex * ex + ey * ey + ez * ez;
          if (d < best) best = d;
        }
      }
    }
    return Math.sqrt(Math.max(0, 1 - best * 1.5));
  };
  const lat = (f: number): Float32Array => {
    const p = new Float32Array(f * f * f);
    for (let i = 0; i < p.length; i++) p[i] = rnd();
    return p;
  };
  const value = (l: Float32Array, f: number, x: number, y: number, z: number): number => {
    const px = x * f;
    const py = y * f;
    const pz = z * f;
    const ix = Math.floor(px);
    const iy = Math.floor(py);
    const iz = Math.floor(pz);
    const s = (t: number): number => t * t * (3 - 2 * t);
    const fx = s(px - ix);
    const fy = s(py - iy);
    const fz = s(pz - iz);
    const at = (i: number, j: number, k: number): number => l[((ix + i) % f) + (((iy + j) % f) + ((iz + k) % f) * f) * f];
    const x00 = at(0, 0, 0) + (at(1, 0, 0) - at(0, 0, 0)) * fx;
    const x10 = at(0, 1, 0) + (at(1, 1, 0) - at(0, 1, 0)) * fx;
    const x01 = at(0, 0, 1) + (at(1, 0, 1) - at(0, 0, 1)) * fx;
    const x11 = at(0, 1, 1) + (at(1, 1, 1) - at(0, 1, 1)) * fx;
    const y0 = x00 + (x10 - x00) * fy;
    const y1 = x01 + (x11 - x01) * fy;
    return y0 + (y1 - y0) * fz;
  };
  const w = [grid(3), grid(6), grid(12), grid(24)];
  const v = [lat(4), lat(8), lat(16)];
  const data = new Uint8Array(size * size * size * 4);
  let k = 0;
  for (let zi = 0; zi < size; zi++) {
    const z = (zi + 0.5) / size;
    for (let yi = 0; yi < size; yi++) {
      const y = (yi + 0.5) / size;
      for (let xi = 0; xi < size; xi++) {
        const x = (xi + 0.5) / size;
        const a = lumps(w[0], 3, x, y, z);
        const b = lumps(w[1], 6, x, y, z);
        const c = lumps(w[2], 12, x, y, z);
        const d = lumps(w[3], 24, x, y, z);
        data[k++] = Math.round(255 * Math.min(1, a * 0.6 + b * 0.28 + c * 0.12));
        data[k++] = Math.round(255 * Math.min(1, b * 0.55 + c * 0.3 + d * 0.15));
        data[k++] = Math.round(255 * (value(v[0], 4, x, y, z) * 0.57 + value(v[1], 8, x, y, z) * 0.29 + value(v[2], 16, x, y, z) * 0.14));
        data[k++] = Math.round(255 * Math.min(1, c * 0.6 + d * 0.4));
      }
    }
  }
  const t = new THREE.Data3DTexture(data, size, size, size);
  t.format = THREE.RGBAFormat;
  t.type = THREE.UnsignedByteType;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

export interface CloudDef {
  puffs: [number, number, number, number][];
  base: number;
  scale: number;
  opacity: number;
  width: number;
  tower: boolean;
}

/**
 * The clouds standing around (cx, cz), relative to it: from a grid of world cells so the same
 * place always has the same sky. `cover` 0..1 decides how many cells hold a cloud and how big.
 *
 * C1–C3: continuous birth/dissolve (0 → 1 → 0 with soft cover emergence bands and inner/outer
 * distance fades so no cloud ever pops). A cloud's coming and going is its size: it grows from nothing and
 * shrinks back to it, whole all the while but for its first and last moments, when it is a speck — the bake
 * (main() below) takes the opacity of the first cloud a ray meets for the whole pixel, so a big cloud standing half
 * see-through cut an oval hole in whatever stood behind it.
 *
 * Their size is the one they had before that (the playtest of 2026-12-03: "the picture has lost its awe" — the
 * fair sky's heaps had been cut to half their width and two thirds of their height, a fifth of the cloud in the
 * sky): as many cells hold a cloud as ever did, a heap is 2.8 to 7 km wide and more than half as tall, a thin
 * sky's are the small flat ones by the cover, and towers build as the sky fills (and whatever the cover where the
 * place has its own share of them). What stays of C3: a tower's cell is a heap of several heads all along — the size
 * of its neighbours in a thin sky, a tower as the sky fills — so no giant stands alone in an empty sky, and none
 * comes or goes at a stroke.
 */
export function cloudLayout(seed: number, cx: number, cz: number, cover: number, base0 = 1150, towers = 0, time = 0): CloudDef[] {
  const c = Math.max(0, Math.min(1, cover));
  if (c <= 0.004) return [];
  // (as many cells as ever: a cell's own number under 0.03 + 0.25 c + 0.95 c², the band of its coming 0.1 wide about
  // that; and none in a sky with hardly any cover — a heap or two that thin is a pale square in the sky, not a cloud)
  const thresh = (0.08 + 0.25 * c + 0.95 * c * c) * smoothstep(0.05, 0.13, c);
  // (towers where the sky has clouds for them to stand among: C3)
  const towerGate = smoothstep(0.2, 0.34, c);
  // (how much of a tower a tower's cell is: as the sky fills past half, and by the place's own share of towers —
  // the wet tropics' afternoons tower whatever the cover; a sixth of the cells are towers' cells)
  const towerRise = Math.min(1, (Math.max(0, c - 0.5) * 0.9 + towers * 0.45) / 0.16);
  const found: { d: number; vis: number; wx: number; wz: number; width: number; def: CloudDef }[] = [];
  const i0 = Math.floor((cx - REACH) / CELL);
  const i1 = Math.floor((cx + REACH) / CELL);
  const j0 = Math.floor((cz - REACH) / CELL);
  const j1 = Math.floor((cz + REACH) / CELL);
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const h = hash2(i, j, seed + 0xc10d);
      const p = (h & 0xffff) / 65536;
      // Continuous emergence band instead of a hard cover < 0.1 wipeout or binary cell threshold
      const coverVis = smoothstep(p, p + 0.1, thresh);
      if (coverVis <= 0.005) continue;
      const rnd = mulberry(h);
      // Continuous organic lifecycle: grows from 0 at birth, swells, and dissolves smoothly to 0
      const period = 420 + 420 * rnd();
      const phase = rnd();
      const cyc = (((time / period + phase) % 1) + 1) % 1;
      const life = Math.sin(Math.PI * cyc);
      const lifeVis = smoothstep(0.0, 0.30, life);
      const wx = (i + 0.15 + 0.7 * rnd()) * CELL - cx;
      const wz = (j + 0.15 + 0.7 * rnd()) * CELL - cz;
      const d = Math.hypot(wx, wz);
      // Consume per-cell shape rolls unconditionally so crossing cover/distance thresholds never reshuffles RNG
      const towerRoll = rnd();
      const kindRoll = rnd();
      const widthRoll = rnd();
      const heightRoll = rnd();
      const headRoll = rnd();
      const baseRoll = rnd();
      // Smooth inner/outer distance fade so clouds passing overhead or leaving the horizon dissolve gently
      if (d > REACH || d < 3400) continue;
      // Whether a cell is a tower's (a heap of several heads) is a fixed property of the cell, so a drifting cloud
      // never changes its build mid-air; how big it stands is eased: a tower's cell is a heap the size of its
      // neighbours in a thin sky and rises to a tower as the sky fills, and not close by (nothing that size overhead).
      const rankBias = 0.55 + 0.45 * Math.sin((i * 0.55 + j * 0.85) * 1.15);
      const tower = towerRoll < 0.30 * rankBias;
      const towerAmt = tower ? towerGate * towerRise * smoothstep(4500, 7500, d) : 0;
      const distVis = smoothstep(3400, 4900, d) * (1 - smoothstep(REACH * 0.9, REACH, d));
      const vis = coverVis * lifeVis * distVis;
      if (vis <= 0.004) continue;
      // their kinds by the cover (V1b): a thin sky's heaps small and flat (humilis), a fuller one's rounder and taller
      // (mediocris) — a cell turns from the one to the other as the cover passes its own number, eased over a tenth
      const humbleAmt = tower ? 0 : smoothstep(kindRoll - 0.05, kindRoll + 0.05, 0.8 - 1.3 * c);
      const plainW = 2800 + 4200 * widthRoll * (0.6 + c);
      const plainK = 0.6 + 0.3 * heightRoll;
      const heapW = plainW + (1500 + 2400 * widthRoll - plainW) * humbleAmt;
      const heapK = plainK + (0.32 + 0.22 * heightRoll - plainK) * humbleAmt;
      // nearer heaps are smaller: no single cloud should fill a quarter of the sky
      // (built whole here; how much of it there is yet, or still, is set at the end: grownOf)
      const width = (heapW + (6500 + 6000 * widthRoll - heapW) * towerAmt) * (0.62 + 0.38 * smoothstep(4000, 11000, d));
      const height = width * (heapK + (0.55 + 0.25 * heightRoll - heapK) * towerAmt);
      const heads = tower ? 2 + Math.floor(headRoll * 2) : headRoll < 0.4 ? 1 : 0;
      const base = base0 + 700 * (baseRoll - 0.35);
      const puffs: [number, number, number, number][] = [];
      const heap = (x: number, y: number, z: number, w: number, hh: number, n: number): void => {
        for (let k = 0; k < n; k++) {
          const a = rnd() * Math.PI * 2;
          const up = -0.15 + 1.15 * rnd();
          const out = Math.sqrt(Math.max(0, 1 - up * up)) * (0.35 + 0.65 * Math.sqrt(rnd()));
          // (each puff bubbling on a beat of its own: a minute or two)
          const beat = 0.9 + 0.1 * Math.sin(time / (60 + 70 * rnd()) + rnd() * 6.283);
          const r = Math.min(w * 0.3, hh * 0.62) * (0.72 + 0.5 * rnd()) * beat;
          puffs.push([x + Math.cos(a) * out * (w * 0.5 - r * 0.6), y + up * (hh - r * 0.7), z + Math.sin(a) * out * (w * 0.5 - r * 0.6) * 0.85, r]);
        }
      };
      const each = Math.max(4, Math.floor(PER_CLOUD / (heads + 1.6)));
      const first = heads ? height * 0.42 : height;
      heap(wx, base + first * 0.1, wz, width, first, Math.round(each * 1.6));
      const lean = rnd() * Math.PI * 2;
      let x = wx;
      let z = wz;
      let y = base + first * 0.55;
      let ww = width;
      for (let k = 0; k < heads; k++) {
        ww *= 0.66 + 0.12 * rnd();
        const ang = lean + (rnd() - 0.5) * 1.6;
        x += Math.cos(ang) * ww * 0.2;
        z += Math.sin(ang) * ww * 0.2;
        const hh = ((height - first * 0.55) / heads) * 1.25;
        heap(x, y, z, ww, hh, each);
        y += hh * 0.72;
      }
      found.push({ d, vis, wx, wz, width, def: { puffs: puffs.slice(0, PER_CLOUD), base, scale: Math.max(40, width * 0.07), opacity: 1, width, tower: towerAmt > 0.5 } });
    }
  }
  found.sort((a, b) => a.d - b.d);
  // Smoothly dissolve clouds approaching the MAX_CLOUDS outer distance budget so the boundary cloud
  // is already gone before any nearer cloud can push it past slot MAX_CLOUDS - 1.
  const keep = found.slice(0, MAX_CLOUDS);
  if (found.length >= MAX_CLOUDS) {
    const dCut = found[MAX_CLOUDS - 1].d;
    const fadeStart = Math.max(4200, dCut - 4500);
    for (const f of keep) if (f.d > fadeStart) f.vis *= 1 - smoothstep(fadeStart, dCut, f.d);
  }
  const out: CloudDef[] = [];
  for (const f of keep) {
    if (f.vis <= 0.004) continue;
    // how much of it there is: a speck at its coming and its going, whole from six tenths on; see-through only
    // while it is that speck (under a seventh of its width)
    const g = 0.08 + 0.92 * smoothstep(0, 0.6, f.vis);
    const def = f.def;
    for (const p of def.puffs) {
      p[0] = f.wx + (p[0] - f.wx) * g;
      p[1] = def.base + (p[1] - def.base) * g;
      p[2] = f.wz + (p[2] - f.wz) * g;
      p[3] *= g;
    }
    def.width = f.width * g;
    def.scale = Math.max(40, def.width * 0.07);
    def.opacity = smoothstep(0, 0.1, f.vis);
    out.push(def);
  }
  return out;
}

const vertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const fragment = /* glsl */ `
precision highp float;
precision highp sampler3D;
varying vec2 vUv;
uniform sampler3D tBillow;
// puffs of cloud c in row c (x, y, z, radius): a texture, not uniforms, so the shader stays well inside
// the 224 uniform vectors every WebGL2 device must offer
uniform highp sampler2D tPuffs;
uniform vec4 uClouds[${MAX_CLOUDS}];
uniform vec4 uCloudInfo[${MAX_CLOUDS}];
uniform int uCount;
uniform int uFace;
uniform vec3 uSunDir;
uniform vec3 uLit;
uniform vec3 uMid;
uniform vec3 uShade;
uniform vec3 uUnder;
uniform vec3 uHaze;
uniform int uSteps;
uniform float uTexel;

vec4 billow(vec3 q) {
  q = q * 32.0 + 0.5;
  vec3 i = floor(q);
  vec3 f = q - i;
  f = f * f * (3.0 - 2.0 * f);
  return texture(tBillow, (i + f - 0.5) / 32.0);
}
float smin(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}
// signed distance to the clouds, about; base, scale and continuous birth/dissolve opacity of the nearest one come back
float map(vec3 p, float fine, out float base, out float scale, out float opacity) {
  float d = 1e9;
  base = 1200.0;
  scale = 300.0;
  opacity = 1.0;
  for (int c = 0; c < ${MAX_CLOUDS}; c++) {
    if (c >= uCount) break;
    vec4 cl = uClouds[c];
    float db = length(p - cl.xyz) - cl.w;
    if (db > 0.0) {
      d = min(d, db + 150.0);
      continue;
    }
    vec4 info = uCloudInfo[c];
    int n = int(info.y);
    float dc = 1e9;
    for (int i = 0; i < ${PER_CLOUD}; i++) {
      if (i >= n) break;
      vec4 s = texelFetch(tPuffs, ivec2(i, c), 0);
      dc = smin(dc, length(p - s.xyz) - s.w, s.w * 0.55);
    }
    float sc = info.w;
    vec3 q = p / (sc * 7.5) + float(c) * 0.37;
    float lump = (0.55 - billow(q).r) * 2.4;
    if (fine > 0.0) lump += (0.55 - billow(q * 2.7 + 0.3).r) * 1.0 + (0.55 - billow(q * 7.3 + 0.7).r) * 0.36;
    dc += sc * lump;
    // a level base, gently uneven, rounded into the sides
    // (nearly flat: seen from below at a slant, ripples in the base read as stripes)
    float under = info.z - p.y + sc * (0.18 * sin(p.x / (sc * 2.3) + float(c)) * sin(p.z / (sc * 1.9) + 1.7) + 0.08 * sin(p.x / (sc * 0.9) + p.z / (sc * 1.2)));
    float kk = sc * 1.3;
    float hh = max(kk - abs(dc - under), 0.0) / kk;
    dc = max(dc, under) + hh * hh * kk * 0.25;
    if (dc < d) {
      d = dc;
      base = info.z;
      scale = sc;
      opacity = info.x;
    }
  }
  return d;
}
// C1: output lighting-independent shading weights (x = lit face mask, y = underside..mid shade tone)
// so sky.ts and water reflections apply real-time sunset/night/weather sky colors every single frame.
vec2 shadeWeights(vec3 p, float base, float scale) {
  float b2, s2, o2;
  const vec3 k1 = vec3(1.0, -1.0, -1.0);
  const vec3 k2 = vec3(-1.0, -1.0, 1.0);
  const vec3 k3 = vec3(-1.0, 1.0, -1.0);
  const vec3 k4 = vec3(1.0, 1.0, 1.0);
  float e = scale * 1.2;
  vec3 Ns = normalize(k1 * map(p + k1 * e, 0.0, b2, s2, o2) + k2 * map(p + k2 * e, 0.0, b2, s2, o2) + k3 * map(p + k3 * e, 0.0, b2, s2, o2) + k4 * map(p + k4 * e, 0.0, b2, s2, o2));
  e = scale * 0.65;
  vec3 Nf = normalize(k1 * map(p + k1 * e, 1.0, b2, s2, o2) + k2 * map(p + k2 * e, 1.0, b2, s2, o2) + k3 * map(p + k3 * e, 1.0, b2, s2, o2) + k4 * map(p + k4 * e, 1.0, b2, s2, o2));
  vec3 N = normalize(Ns * 0.8 + Nf);
  // a painter keeps a cloud mostly white: its light comes from the sun's side, raised, and turned towards the viewer
  vec3 L = normalize(uSunDir + vec3(0.0, 0.35, 0.0) - normalize(vec3(p.x, 0.0, p.z)) * 0.12);
  float shadow = clamp(-map(p + L * scale * 2.6, 0.0, b2, s2, o2) / (scale * 0.8), 0.0, 1.0) * 0.5;
  shadow += clamp(-map(p + L * scale * 6.5, 0.0, b2, s2, o2) / (scale * 1.4), 0.0, 1.0) * 0.7;
  float open = clamp(map(p + Nf * scale * 1.2, 1.0, b2, s2, o2) / (scale * 1.2), 0.0, 1.0);
  float up = smoothstep(0.0, scale * 7.0, p.y - base);
  // the painter's convention: the tops of the domes catch the light, the lower half is in the blue shade
  float light = (dot(N, L) * 0.5 + 0.5) * exp(-shadow * 1.4) + 0.2 * up - 0.07 + 0.04 * (open - 0.5) + 0.14 * N.y;
  float broad = (dot(Ns, L) * 0.5 + 0.5) * exp(-shadow) + 0.25 * up + 0.1 * Ns.y + 0.34 * (billow(p / (scale * 16.0) + 0.3).b - 0.5);
  float wMid = smoothstep(0.25, 0.85, broad);
  float crease = 1.0 - 0.07 * (1.0 - smoothstep(0.1, 0.18, open));
  float wLit = smoothstep(0.575, 0.605, light);
  float wBody = smoothstep(-0.05, 0.35, (p.y - base) / (scale * 2.2) + light * 0.6 + N.y * 0.15 + 0.15);
  float litW = clamp(wLit * wBody, 0.0, 1.0);
  float shadePos = clamp(mix(0.0, mix(0.35, 1.0, wMid) * crease, wBody), 0.0, 1.0);
  return vec2(litW, shadePos);
}
vec3 faceDir(vec2 st) {
  if (uFace == 0) return vec3(1.0, -st.y, -st.x);
  if (uFace == 1) return vec3(-1.0, -st.y, st.x);
  if (uFace == 2) return vec3(st.x, 1.0, st.y);
  if (uFace == 3) return vec3(st.x, -1.0, -st.y);
  if (uFace == 4) return vec3(st.x, -st.y, 1.0);
  return vec3(-st.x, -st.y, -1.0);
}
void main() {
  vec3 rd = normalize(faceDir(vUv));
  gl_FragColor = vec4(0.0);
  if (rd.y < 0.012) return;
  vec3 ro = vec3(0.0, 0.0, 0.0);
  float t = 520.0 / rd.y;
  float tEnd = min(14500.0 / rd.y, 56000.0);
  float base, scale, opacity;
  float before = t;
  float near = 1e9;
  float tNear = t;
  bool hit = false;
  for (int i = 0; i < 260; i++) {
    if (i >= uSteps || t > tEnd) break;
    float d = map(ro + rd * t, 1.0, base, scale, opacity);
    if (d <= 0.0) { hit = true; break; }
    if (d < near * t) { near = d / t; tNear = t; }
    before = t;
    t += max(d * 0.5, 30.0);
  }
  float alpha = 0.0;
  if (hit) {
    float lo = before;
    float hi = t;
    for (int k = 0; k < 9; k++) {
      float mid = 0.5 * (lo + hi);
      if (map(ro + rd * mid, 1.0, base, scale, opacity) > 0.0) lo = mid; else hi = mid;
    }
    t = hi;
    alpha = 1.0;
  } else if (near < uTexel) {
    t = tNear;
    alpha = 1.0 - near / uTexel;
  }
  if (alpha <= 0.0) return;
  vec3 p = ro + rd * t;
  map(p, 1.0, base, scale, opacity);
  alpha *= opacity;
  if (alpha <= 0.002) return;
  vec2 sw = shadeWeights(p, base, scale);
  // far clouds sink into the haze
  float haze = clamp((1.0 - exp(-t / 46000.0)) * mix(1.0, 0.45, smoothstep(0.03, 0.35, rd.y)), 0.0, 1.0);
  // Premultiplied (litWeight, shadePos, haze, alpha) so linear filtering across edges stays fringe-free
  gl_FragColor = vec4(sw.x * alpha, sw.y * alpha, haze * alpha, alpha);
}
`;

/**
 * Lightweight 64x64 color-resolved cubemap blit for carMaterials.ts (which samples premultiplied RGB+A
 * from skyUniforms.tClouds directly), keeping car paint/chrome cloud reflections live-colored & moving.
 */
const carReflFragment = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform samplerCube tCloudsA;
uniform samplerCube tCloudsB;
uniform float uCloudBlend;
uniform vec2 uCloudShiftA;
uniform vec2 uCloudShiftB;
uniform float uCloudHeight;
uniform vec3 uLit;
uniform vec3 uMid;
uniform vec3 uShade;
uniform vec3 uUnder;
uniform vec3 uHaze;
uniform vec2 uCloudNight;
uniform vec3 uMoonDir;
uniform int uFace;

vec3 faceDir(vec2 st) {
  if (uFace == 0) return vec3(1.0, -st.y, -st.x);
  if (uFace == 1) return vec3(-1.0, -st.y, st.x);
  if (uFace == 2) return vec3(st.x, 1.0, st.y);
  if (uFace == 3) return vec3(st.x, -1.0, -st.y);
  if (uFace == 4) return vec3(st.x, -st.y, 1.0);
  return vec3(-st.x, -st.y, -1.0);
}
vec3 shiftDir(vec3 d, vec2 shift, float H) {
  float t = clamp(H / max(d.y, 0.045), 3600.0, 24000.0);
  vec3 p = d * t;
  p.x += shift.x;
  p.z += shift.y;
  vec3 q = normalize(p);
  return vec3(q.x, max(q.y, 0.012), q.z);
}
void main() {
  vec3 d = normalize(faceDir(vUv));
  if (d.y < 0.005) { gl_FragColor = vec4(0.0); return; }
  vec4 rawA = textureCube(tCloudsA, shiftDir(d, uCloudShiftA, uCloudHeight));
  vec4 raw = rawA;
  if (uCloudBlend > 0.001) {
    vec4 rawB = textureCube(tCloudsB, shiftDir(d, uCloudShiftB, uCloudHeight));
    raw = mix(rawA, rawB, uCloudBlend);
  }
  float a = clamp(raw.a, 0.0, 1.0);
  if (a < 0.002) { gl_FragColor = vec4(0.0); return; }
  float invA = 1.0 / max(a, 1e-4);
  float lit = clamp(raw.r * invA, 0.0, 1.0);
  float sh = clamp(raw.g * invA, 0.0, 1.0);
  float hz = clamp(raw.b * invA, 0.0, 1.0);
  vec3 shadeCol = sh < 0.35 ? mix(uUnder, uShade, sh / 0.35) : mix(uShade, uMid, (sh - 0.35) / 0.65);
  vec3 col = mix(mix(shadeCol, uLit, lit), uHaze, hz);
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
  gl_FragColor = vec4(col * a, a);
}
`;

export interface CloudLight {
  sunDir: THREE.Vector3;
  lit: THREE.Color;
  mid: THREE.Color;
  shade: THREE.Color;
  under: THREE.Color;
  haze: THREE.Color;
}

export class Clouds {
  readonly texture: THREE.CubeTexture;
  /** world position (x, z) the cube was drawn around */
  readonly centre = new THREE.Vector2(NaN, NaN);
  private readonly targetA: THREE.WebGLCubeRenderTarget;
  private readonly targetB: THREE.WebGLCubeRenderTarget;
  /** active staging render target currently being drawn into */
  private target: THREE.WebGLCubeRenderTarget;
  /** dual-texture relay pair: frontTarget (complete previous) crossfading into nextTarget (complete next) */
  private frontTarget: THREE.WebGLCubeRenderTarget;
  private nextTarget: THREE.WebGLCubeRenderTarget;
  private readonly frontAnchor = new THREE.Vector2(0, 0);
  private readonly nextAnchor = new THREE.Vector2(0, 0);
  private readonly stagingAnchor = new THREE.Vector2(0, 0);
  private blend = 0;
  private fading = false;
  private relayDriven = false;
  private fadeDuration = 3.0;
  private readonly relayFadeS: number = 3.0;
  private hasDrawn = false;
  private readonly carReflTarget: THREE.WebGLCubeRenderTarget;
  private readonly carReflScene = new THREE.Scene();
  private readonly carReflUniforms: Record<string, THREE.IUniform>;
  private carReflFace = 0;
  private readonly uniforms: Record<string, THREE.IUniform>;
  private readonly scene = new THREE.Scene();
  // (a plain camera: marked as drawn for a reversed depth buffer already, it has no projection to update)
  private readonly camera = Object.assign(new THREE.Camera(), { _reversedDepth: true });
  private readonly mesh: THREE.Mesh;
  private unit = 0;
  private cover = -1;
  private base = 1150;
  private towers = 0;
  private baseSteps: number;
  private stormDeck = 0;
  private lastStripMs = -Infinity;
  private lastCycleMs = -Infinity;
  private readonly size: number;
  private static readonly FACES = [0, 1, 2, 4, 5];
  private static readonly STRIPS = 16;
  /** a full redraw of every face is pending (after a re-centre or a change of cover) */
  private cycle = false;
  deferInitialDraw = false;
  private initTotal = 0;
  private initDone = 0;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly seed: number,
    opts: { size: number; steps: number; relayFadeS?: number },
  ) {
    this.size = opts.size;
    this.baseSteps = Math.max(32, Math.min(260, Math.round(opts.steps)));
    if (opts.relayFadeS !== undefined && opts.relayFadeS > 0.1) this.relayFadeS = opts.relayFadeS;
    const rtOpts = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, generateMipmaps: false };
    this.targetA = new THREE.WebGLCubeRenderTarget(opts.size, rtOpts);
    this.targetA.texture.minFilter = this.targetA.texture.magFilter = THREE.LinearFilter;
    this.targetB = new THREE.WebGLCubeRenderTarget(opts.size, rtOpts);
    this.targetB.texture.minFilter = this.targetB.texture.magFilter = THREE.LinearFilter;
    this.target = this.targetA;
    this.frontTarget = this.targetA;
    this.nextTarget = this.targetA;
    this.texture = this.targetA.texture;
    const puffs = new THREE.DataTexture(new Float32Array(PER_CLOUD * MAX_CLOUDS * 4), PER_CLOUD, MAX_CLOUDS, THREE.RGBAFormat, THREE.FloatType);
    puffs.minFilter = puffs.magFilter = THREE.NearestFilter;
    puffs.generateMipmaps = false;
    puffs.needsUpdate = true;
    const spheres: THREE.Vector4[] = [];
    const info: THREE.Vector4[] = [];
    for (let i = 0; i < MAX_CLOUDS; i++) {
      spheres.push(new THREE.Vector4());
      info.push(new THREE.Vector4());
    }
    this.uniforms = {
      tBillow: { value: billowTexture() },
      tPuffs: { value: puffs },
      uClouds: { value: spheres },
      uCloudInfo: { value: info },
      uCount: { value: 0 },
      uFace: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uLit: { value: new THREE.Color(1.24, 1.22, 1.16) },
      uMid: { value: new THREE.Color(0.62, 0.74, 0.86) },
      uShade: { value: new THREE.Color(0.37, 0.51, 0.7) },
      uUnder: { value: new THREE.Color(0.3, 0.44, 0.64) },
      uHaze: { value: new THREE.Color(0.4, 0.67, 0.85) },
      uSteps: { value: opts.steps },
      uTexel: { value: 3 / opts.size },
    };
    const material = new THREE.ShaderMaterial({ vertexShader: vertex, fragmentShader: fragment, uniforms: this.uniforms, depthTest: false, depthWrite: false });
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.mesh = new THREE.Mesh(tri, material);
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);

    // 64x64 live-colored reflection cubemap for carMaterials.ts
    this.carReflTarget = new THREE.WebGLCubeRenderTarget(64, rtOpts);
    this.carReflTarget.texture.minFilter = this.carReflTarget.texture.magFilter = THREE.LinearFilter;
    this.carReflUniforms = {
      tCloudsA: { value: this.frontTarget.texture },
      tCloudsB: { value: this.nextTarget.texture },
      uCloudBlend: { value: 0 },
      uCloudShiftA: { value: new THREE.Vector2() },
      uCloudShiftB: { value: new THREE.Vector2() },
      uCloudHeight: { value: 2100 },
      uLit: this.uniforms.uLit,
      uMid: this.uniforms.uMid,
      uShade: this.uniforms.uShade,
      uUnder: this.uniforms.uUnder,
      uHaze: this.uniforms.uHaze,
      uCloudNight: { value: new THREE.Vector2(0, 0.5) },
      uMoonDir: { value: new THREE.Vector3(0, -1, 0) },
      uFace: { value: 0 },
    };
    const carMat = new THREE.ShaderMaterial({ vertexShader: vertex, fragmentShader: carReflFragment, uniforms: this.carReflUniforms, depthTest: false, depthWrite: false });
    const carMesh = new THREE.Mesh(tri, carMat);
    carMesh.frustumCulled = false;
    this.carReflScene.add(carMesh);
  }

  /** Current complete relay cubemap A (shading weights in RGBA). */
  get frontTexture(): THREE.CubeTexture {
    return this.frontTarget.texture;
  }

  /** Next complete relay cubemap B being crossfaded in (shading weights in RGBA). */
  get nextTexture(): THREE.CubeTexture {
    return this.nextTarget.texture;
  }

  /** Live-colored 64x64 premultiplied RGB+A cubemap for carMaterials.ts reflections. */
  get carTexture(): THREE.CubeTexture {
    return this.carReflTarget.texture;
  }

  /** Smoothstep crossfade weight 0..1 from frontTexture -> nextTexture. */
  get relayBlend(): number {
    const b = this.fading ? Math.max(0, Math.min(1, this.blend)) : 0;
    return b * b * (3 - 2 * b);
  }

  get isFading(): boolean {
    return this.fading;
  }

  /** True once at least one complete cloud cubemap has been rendered. */
  get isReady(): boolean {
    return this.hasDrawn;
  }

  /** World anchor (x - driftX, z - driftZ) at which frontTexture was baked. */
  get frontCentreAnchor(): Readonly<THREE.Vector2> {
    return this.frontAnchor;
  }

  /** World anchor (x - driftX, z - driftZ) at which nextTexture was baked. */
  get nextCentreAnchor(): Readonly<THREE.Vector2> {
    return this.nextAnchor;
  }

  /** Advance dual-texture crossfade progress once per frame. */
  advanceRelay(dt: number): void {
    if (dt > 0) this.relayDriven = true;
    if (!this.fading || dt <= 0) return;
    this.blend += dt / Math.max(0.05, this.fadeDuration);
    if (this.blend >= 1) this.finishFade();
  }

  private finishFade(): void {
    this.frontTarget = this.nextTarget;
    this.frontAnchor.copy(this.nextAnchor);
    this.blend = 0;
    this.fading = false;
  }

  /** Refresh 1 face (or all 5 faces) of the lightweight 64x64 live-colored car reflection cubemap. */
  stepCarReflection(
    shiftA: THREE.Vector2,
    shiftB: THREE.Vector2,
    cloudH: number,
    nightK: number,
    moonLit: number,
    moonDir: THREE.Vector3,
    allFaces = false,
  ): void {
    if (!this.hasDrawn) return;
    const r = this.renderer;
    const u = this.carReflUniforms;
    u.tCloudsA.value = this.frontTarget.texture;
    u.tCloudsB.value = this.nextTarget.texture;
    u.uCloudBlend.value = this.relayBlend;
    (u.uCloudShiftA.value as THREE.Vector2).copy(shiftA);
    (u.uCloudShiftB.value as THREE.Vector2).copy(shiftB);
    u.uCloudHeight.value = cloudH;
    (u.uCloudNight.value as THREE.Vector2).set(nightK, moonLit);
    (u.uMoonDir.value as THREE.Vector3).copy(moonDir);
    const prev = r.getRenderTarget();
    try {
      if (allFaces) {
        for (const f of Clouds.FACES) {
          u.uFace.value = f;
          r.setRenderTarget(this.carReflTarget, f);
          r.render(this.carReflScene, this.camera);
        }
      } else {
        const f = Clouds.FACES[this.carReflFace % Clouds.FACES.length];
        this.carReflFace = (this.carReflFace + 1) % Clouds.FACES.length;
        u.uFace.value = f;
        r.setRenderTarget(this.carReflTarget, f);
        r.render(this.carReflScene, this.camera);
      }
    } finally {
      r.setRenderTarget(prev);
    }
  }

  /** Original private program context only: no drawing, layout or uniform updates. */
  programDescriptors(): ProgramDescriptor[] {
    return [
      { owner: 'clouds', object: this.scene, camera: this.camera, scene: this.scene, target: this.target, face: 0 },
      { owner: 'clouds-car-refl', object: this.carReflScene, camera: this.camera, scene: this.carReflScene, target: this.carReflTarget, face: 0 },
    ];
  }

  /** Allocate the existing cube during loading; its first real draw keeps the original time/layout. */
  prepareTarget(): number {
    const started = performance.now(), r = this.renderer;
    const target = r.getRenderTarget(), face = r.getActiveCubeFace(), mip = r.getActiveMipmapLevel();
    const viewport = r.getViewport(new THREE.Vector4()), scissor = r.getScissor(new THREE.Vector4()), scissorTest = r.getScissorTest();
    try { r.initRenderTarget(this.target); }
    finally {
      r.setRenderTarget(target, face, mip);
      r.setViewport(viewport); r.setScissor(scissor); r.setScissorTest(scissorTest);
    }
    return performance.now() - started;
  }

  /** lay the clouds out around world (x, z) for a cover 0..1 (drift = how far the wind has carried them) */
  private relayout(x: number, z: number, cover: number, driftX: number, driftZ: number, base = 1150, towers = 0, time = 0): void {
    const defs = cloudLayout(this.seed, x - driftX, z - driftZ, cover, base, towers, time);
    this.base = base;
    this.towers = towers;
    const tex = this.uniforms.tPuffs.value as THREE.DataTexture;
    const data = tex.image.data as Float32Array;
    const spheres = this.uniforms.uClouds.value as THREE.Vector4[];
    const info = this.uniforms.uCloudInfo.value as THREE.Vector4[];
    defs.forEach((c, i) => {
      const box = new THREE.Box3();
      c.puffs.forEach((p, k) => {
        data.set(p, (i * PER_CLOUD + k) * 4);
        box.expandByPoint(new THREE.Vector3(p[0] - p[3], p[1] - p[3], p[2] - p[3]));
        box.expandByPoint(new THREE.Vector3(p[0] + p[3], p[1] + p[3], p[2] + p[3]));
      });
      const s = box.getBoundingSphere(new THREE.Sphere());
      spheres[i].set(s.center.x, s.center.y, s.center.z, s.radius + c.scale * 4);
      info[i].set(c.opacity, c.puffs.length, c.base, c.scale);
    });
    tex.needsUpdate = true;
    this.uniforms.uCount.value = defs.length;
    this.centre.set(x, z);
    this.cover = cover;
  }

  setLight(l: CloudLight): void {
    (this.uniforms.uSunDir.value as THREE.Vector3).copy(l.sunDir).normalize();
    (this.uniforms.uLit.value as THREE.Color).copy(l.lit);
    (this.uniforms.uMid.value as THREE.Color).copy(l.mid);
    (this.uniforms.uShade.value as THREE.Color).copy(l.shade);
    (this.uniforms.uUnder.value as THREE.Color).copy(l.under);
    (this.uniforms.uHaze.value as THREE.Color).copy(l.haze);
  }

  /** Live volumetric ray-marching step count adjustment from Display Settings. */
  setSteps(steps: number): void {
    this.baseSteps = Math.max(32, Math.min(260, Math.round(steps)));
    this.uniforms.uSteps.value = this.effectiveSteps();
  }

  get steps(): number {
    return this.baseSteps;
  }

  /** Storm deck fraction (0..1); clamps draw-time ray-march steps under heavy overcast without mutating user steps. */
  setStormDeck(deck: number): void {
    this.stormDeck = deck;
    this.uniforms.uSteps.value = this.effectiveSteps();
  }

  effectiveSteps(): number {
    return this.stormDeck > 0.85 ? Math.min(this.baseSteps, 64) : this.baseSteps;
  }

  private draw(face: number, strip: number): void {
    const r = this.renderer;
    const prev = r.getRenderTarget();
    const h = this.size / Clouds.STRIPS;
    this.target.scissorTest = strip >= 0;
    if (strip >= 0) this.target.scissor.set(0, strip * h, this.size, h);
    this.uniforms.uFace.value = face;
    this.uniforms.uSteps.value = this.effectiveSteps();
    r.setRenderTarget(this.target, face);
    r.render(this.scene, this.camera);
    this.target.scissorTest = false;
    r.setRenderTarget(prev);
  }

  /** every face now (start-up, screenshots, teleport/sleep fade-in) */
  drawAll(x: number, z: number, cover: number, driftX = 0, driftZ = 0, base = 1150, towers = 0, time = 0, instant = false): void {
    if (!this.hasDrawn || instant) {
      this.target = this.targetA;
      this.relayout(x, z, cover, driftX, driftZ, base, towers, time);
      for (const f of Clouds.FACES) this.draw(f, -1);
      this.frontTarget = this.targetA;
      this.nextTarget = this.targetA;
      this.frontAnchor.set(x - driftX, z - driftZ);
      this.nextAnchor.copy(this.frontAnchor);
      this.blend = 0;
      this.fading = false;
      this.hasDrawn = true;
    } else {
      // Preserve whichever relay texture is currently dominant on screen so an explicit
      // teleport/sleep redraw never overwrites the visible target and snaps backward.
      if (this.fading && this.blend >= 0.5) this.finishFade();
      const staging = this.frontTarget === this.targetA ? this.targetB : this.targetA;
      this.target = staging;
      this.relayout(x, z, cover, driftX, driftZ, base, towers, time);
      for (const f of Clouds.FACES) this.draw(f, -1);
      this.nextTarget = staging;
      this.nextAnchor.set(x - driftX, z - driftZ);
      this.blend = 0;
      this.fading = true;
      this.fadeDuration = 1.0;
    }
    this.unit = 0;
    this.cycle = false;
    const now = performance.now();
    this.lastStripMs = now;
    this.lastCycleMs = now;
  }

  /** Begin sliced initial cloud draw across multiple ticks under the loading screen. */
  beginInitDraw(x: number, z: number, cover: number, driftX = 0, driftZ = 0, base = 1150, towers = 0, time = 0): number {
    this.target = this.targetA;
    this.relayout(x, z, cover, driftX, driftZ, base, towers, time);
    this.stagingAnchor.set(x - driftX, z - driftZ);
    this.unit = 0;
    this.cycle = true;
    this.initTotal = Clouds.FACES.length * Clouds.STRIPS;
    this.initDone = 0;
    return this.initTotal;
  }

  /** Step sliced initial cloud draw within frame budget; returns done=true once all strips are drawn. */
  stepInitDraw(maxStrips = 4, budgetMs = 10): { done: boolean; progress: number } {
    if (this.initTotal <= 0) return { done: true, progress: 1 };
    const t0 = performance.now();
    let drawn = 0;
    const faces = Clouds.FACES.length;
    while (this.initDone < this.initTotal && drawn < maxStrips) {
      this.draw(Clouds.FACES[this.unit % faces], Math.floor(this.unit / faces));
      this.unit = (this.unit + 1) % this.initTotal;
      this.initDone++;
      drawn++;
      if (performance.now() - t0 >= budgetMs) break;
    }
    const done = this.initDone >= this.initTotal;
    if (done) {
      this.unit = 0;
      this.cycle = false;
      this.deferInitialDraw = false;
      this.frontTarget = this.targetA;
      this.nextTarget = this.targetA;
      this.frontAnchor.copy(this.stagingAnchor);
      this.nextAnchor.copy(this.stagingAnchor);
      this.blend = 0;
      this.fading = false;
      this.hasDrawn = true;
      const now = performance.now();
      this.lastStripMs = now;
      this.lastCycleMs = now;
    }
    return { done, progress: this.initDone / this.initTotal };
  }

  /**
   * Time-throttled dual-texture relay update (>= 60 ms between strips). Draws strips into the
   * inactive back cubemap so strip redraws are never visible on screen; once all 80 units complete,
   * crossfades smoothly from frontTarget -> nextTarget while both textures drift every frame.
   */
  update(
    x: number,
    z: number,
    cover: number,
    recentre: number,
    driftX = 0,
    driftZ = 0,
    base = 1150,
    towers = 0,
    time = 0,
    lookaheadDriftX = 0,
    lookaheadDriftZ = 0,
    lookaheadTime = 0,
    flushCoverJump = 0.10,
  ): void {
    if (Number.isNaN(this.centre.x)) {
      if (this.deferInitialDraw) return;
      this.drawAll(x, z, cover, driftX, driftZ, base, towers, time);
      return;
    }
    if (Math.abs(cover - this.cover) > flushCoverJump) {
      this.drawAll(x, z, cover, driftX, driftZ, base, towers, time);
      return;
    }
    const now = performance.now();
    if (!this.cycle) {
      const moved = Math.hypot(x - this.centre.x, z - this.centre.y);
      const coverDelta = Math.abs(cover - this.cover);
      const need =
        moved >= recentre ||
        coverDelta > 0.04 ||
        Math.abs(base - this.base) > 50 ||
        Math.abs(towers - this.towers) > 0.05 ||
        now - this.lastCycleMs >= 6000;
      if (!need) return;
      // Never abort an active crossfade mid-transition when advanceRelay(dt) is driving the relay;
      // tighten its remaining duration gently if urgent, and start the next staging cycle once finished.
      if (this.fading) {
        if (!this.relayDriven && (moved >= recentre || coverDelta > 0.04)) {
          this.finishFade();
        } else {
          if (moved >= recentre || coverDelta > 0.04) {
            this.fadeDuration = Math.min(this.fadeDuration, 1.8);
          }
          return;
        }
      }
      this.target = this.frontTarget === this.targetA ? this.targetB : this.targetA;
      const bakeDriftX = driftX + lookaheadDriftX;
      const bakeDriftZ = driftZ + lookaheadDriftZ;
      const bakeTime = time + lookaheadTime;
      this.relayout(x, z, cover, bakeDriftX, bakeDriftZ, base, towers, bakeTime);
      this.stagingAnchor.set(x - bakeDriftX, z - bakeDriftZ);
      this.cycle = true;
      this.unit = 0;
      this.lastCycleMs = now;
    }
    if (now - this.lastStripMs < 60) return;
    const faces = Clouds.FACES.length;
    const total = faces * Clouds.STRIPS;
    this.draw(Clouds.FACES[this.unit % faces], Math.floor(this.unit / faces));
    this.lastStripMs = now;
    this.unit = (this.unit + 1) % total;
    if (this.unit === 0) {
      this.cycle = false;
      this.nextTarget = this.target;
      this.nextAnchor.copy(this.stagingAnchor);
      this.blend = 0;
      this.fading = true;
      this.fadeDuration = this.relayFadeS;
      this.lastCycleMs = now;
    }
  }
}
