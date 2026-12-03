/**
 * Stains on walls and floors, the second weathering sample (`?weathering=v2`; the play-test of 2026-12-03): what age
 * does to a wall drawn on the wall itself, not stuck on it — the damp risen from the ground, the lobes where a
 * roof leaked, the streak under a window's sill, the blot of oil on a floor.
 *
 * A stain is a rectangle laid a few millimetres off its surface and drawn by multiplying what is behind it: the
 * wall's own colour, its light and its shadows show through, darkened and tinted, so a stain is never a patch of
 * another paint. Its outline is not the rectangle's: inside it the shader finds the stain's own edge — a tide line
 * that wanders with a noise of metres and is torn by a noise of centimetres — and fills it in two or three flat
 * tones, deepest where the wet stood longest: hard, ragged, hand-drawn edges, as everything else here is painted.
 * It writes no ink id (the wall's is kept), so no outline is drawn round it.
 *
 * The first sample (siteBuild.ts wallWeatherOverlay) was boxes of flat paint 14 mm proud of the wall, each with its
 * own outline and shadow: squares stuck on. This one is off until it is approved, as that one now is.
 */
import * as THREE from 'three';
import { GLSL_COMMON, GLSL_FRAGMENT_PARS, GLSL_VERTEX_MAIN, GLSL_VERTEX_PARS, globals } from '../render/shaderlib';

/** the kinds of stain (the shader's own numbers) */
export const STAIN_DAMP = 0;
export const STAIN_LEAK = 1;
export const STAIN_STREAK = 2;
export const STAIN_BLOT = 3;

const tmpColor = new THREE.Color();

/** the stains of one place, gathered as its buildings are drawn */
export class StainBuilder {
  private readonly pos: number[] = [];
  private readonly nrm: number[] = [];
  private readonly st: number[] = [];
  private readonly box: number[] = [];
  private readonly tint: number[] = [];
  private n = 0;

  get empty(): boolean {
    return this.pos.length === 0;
  }

  get count(): number {
    return this.n;
  }

  /**
   * A stain: a rectangle `w` by `h` (m) with its lower left corner at (ox, oy, oz), its sides along the unit
   * vectors u and v (it faces u × v), in the frame `m` (a column-major 4×4, or null). `tint` is what it turns the
   * surface toward where it is deepest (multiplied in), `amount` 0 … 1 how deep; `along` where its left edge lies
   * along its wall (m), so that the stains of one wall share one drift of noise.
   */
  quad(m: readonly number[] | null, ox: number, oy: number, oz: number, ux: number, uy: number, uz: number, vx: number, vy: number, vz: number, w: number, h: number, kind: number, seed: number, tint: number, amount: number, along = 0): void {
    if (!(w > 0.02 && h > 0.02 && amount > 0)) return;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    if (m) {
      const tx = m[0] * nx + m[4] * ny + m[8] * nz;
      const ty = m[1] * nx + m[5] * ny + m[9] * nz;
      const tz = m[2] * nx + m[6] * ny + m[10] * nz;
      const l = Math.hypot(tx, ty, tz) || 1;
      nx = tx / l;
      ny = ty / l;
      nz = tz / l;
    }
    tmpColor.set(tint);
    for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]] as const) {
      const x = ox + ux * a * w + vx * b * h;
      const y = oy + uy * a * w + vy * b * h;
      const z = oz + uz * a * w + vz * b * h;
      if (m) this.pos.push(m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]);
      else this.pos.push(x, y, z);
      this.nrm.push(nx, ny, nz);
      this.st.push(a * w, b * h, kind, seed);
      this.box.push(w, h, amount, along);
      this.tint.push(tmpColor.r, tmpColor.g, tmpColor.b);
    }
    this.n++;
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.nrm), 3));
    g.setAttribute('aStain', new THREE.BufferAttribute(new Float32Array(this.st), 4));
    g.setAttribute('aBox', new THREE.BufferAttribute(new Float32Array(this.box), 4));
    g.setAttribute('aTint', new THREE.BufferAttribute(new Float32Array(this.tint), 3));
    return g;
  }
}

let material: THREE.ShaderMaterial | null = null;

/** the stains' material: one for every place's */
export function wallStainMaterial(): THREE.ShaderMaterial {
  if (material) return material;
  material = new THREE.ShaderMaterial({
    name: 'wall-stains',
    uniforms: { ...globals },
    transparent: true,
    depthWrite: false,
    // (multiplied into what is behind it; the ink id kept in the picture's alpha left as the wall wrote it)
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.DstColorFactor,
    blendDst: THREE.ZeroFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    vertexShader: /* glsl */ `
      ${GLSL_VERTEX_PARS}
      attribute vec4 aStain;
      attribute vec4 aBox;
      attribute vec3 aTint;
      varying vec4 vStain;
      varying vec4 vBox;
      varying vec3 vTint;
      void main() {
        vStain = aStain;
        vBox = aBox;
        vTint = aTint;
        vec3 transformed = position;
        vec3 objNormal = normal;
        ${GLSL_VERTEX_MAIN}
      }`,
    fragmentShader: /* glsl */ `
      ${GLSL_FRAGMENT_PARS}
      ${GLSL_COMMON}
      varying vec4 vStain;
      varying vec4 vBox;
      varying vec3 vTint;
      void main() {
        #include <logdepthbuf_fragment>
        vec2 p = vStain.xy;
        float kind = floor(vStain.z + 0.5);
        float seed = vStain.w;
        float w = vBox.x;
        float h = vBox.y;
        // (the noise the stains of one wall share: by where the point lies along the wall, not within its rectangle)
        vec2 q = vec2(p.x + vBox.w, p.y) + vec2(seed * 13.7, seed * 7.3);
        float big = rtNoiseAt(q, 1.6).r;
        float mid = rtNoiseAt(q + 3.1, 0.5).g;
        float fine = rtNoiseAt(q + 7.7, 0.13).b;
        // (toward either end of its rectangle a stain dies away: its ends are never the rectangle's)
        float ends = smoothstep(0.0, 0.3, min(p.x, w - p.x) + (mid - 0.5) * 0.25);
        float a = 0.0;
        if (kind < 0.5) {
          // the damp risen from the ground: its tide line between a third of its height and the whole, torn
          float tide = h * (0.34 + 0.66 * big) * ends + (mid - 0.5) * 0.12 + (fine - 0.5) * 0.045;
          float e = p.y / max(0.02, tide);
          a = (1.0 - step(1.0, e)) * 0.3 + (1.0 - step(0.62, e + (fine - 0.5) * 0.22)) * 0.2 + (1.0 - step(0.26, e + (mid - 0.5) * 0.2)) * 0.16;
          // (the line the wet dried at, a shade deeper)
          a += (step(0.88, e) - step(1.0, e)) * 0.1;
        } else if (kind < 1.5) {
          // a leak from above: lobes hanging from the top, long where the water ran
          float run = rtNoiseAt(vec2(q.x, seed * 3.1), 0.55).r;
          float reach = h * (0.22 + 0.78 * run) * ends + (fine - 0.5) * 0.05;
          float e = (h - p.y) / max(0.02, reach);
          a = (1.0 - step(1.0, e)) * 0.24 + (1.0 - step(0.55, e + (fine - 0.5) * 0.2)) * 0.18;
          a += (step(0.86, e) - step(1.0, e)) * 0.14;
        } else if (kind < 2.5) {
          // a streak under a sill, an eave: narrow, from the top down, wandering and thinning
          float down = (h - p.y) / h;
          float cx = (p.x - w * 0.5) / (w * 0.5) + (rtNoiseAt(vec2(seed * 5.0, p.y), 0.7).r - 0.5) * 0.7;
          float width = mix(0.8, 0.22, down) * (0.65 + 0.7 * mid);
          float e = abs(cx) / max(0.05, width);
          float len = 0.5 + 0.5 * big;
          float on = 1.0 - step(len, down + (fine - 0.5) * 0.14);
          a = (1.0 - step(1.0, e)) * on * (0.28 - 0.1 * down) + (1.0 - step(0.42, e)) * (1.0 - step(len * 0.6, down)) * 0.14;
        } else {
          // a blot: oil on a floor, a smudge in a corner — round and ragged
          vec2 d = (p - vec2(w, h) * 0.5) / (vec2(w, h) * 0.5);
          float e = length(d) + (big - 0.5) * 0.75 + (fine - 0.5) * 0.16;
          a = (1.0 - step(0.95, e)) * 0.3 + (1.0 - step(0.58, e)) * 0.24;
        }
        // (a stain is a thing of close quarters: from the road a wall is its colour)
        a *= vBox.z * (1.0 - smoothstep(45.0, 75.0, length(vPos - cameraPosition)));
        if (a <= 0.004) discard;
        gl_FragColor = vec4(mix(vec3(1.0), vTint, clamp(a, 0.0, 1.0)), 1.0);
      }`,
  });
  return material;
}
