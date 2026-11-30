/**
 * Sparks where metal drags on the road (docs/MODCAR.md §4: the physics reports `feel.scrape`, the speed
 * of the fastest scrape — an empty hub's drum or the body on the ground): short hot streaks thrown back
 * and up from the contact in bursts, white-yellow at the head and orange behind, cooling and falling
 * in half a second. One small pool of line segments for the game, added light that leaves the frame's
 * ink ids alone.
 */
import * as THREE from 'three';
import type { RenderCore } from '../render/core';

const N = 384;
/** how long a streak is: the distance it covers in this many seconds */
const TRAIL_S = 0.035;
const TRAIL_FLAKE_S = 0.016;
const TRAIL_GLINT_S = 0.025;

export type SparkKind = 'spark' | 'flake' | 'glint';

export class Sparks {
  private readonly geo = new THREE.BufferGeometry();
  /** two vertices per spark: head, tail */
  private readonly pos = new Float32Array(N * 6);
  /** encoded heat per vertex: (0,1] spark, (2,3] rust flake, (4,5] polish/repair glint; 0 dead */
  private readonly heat = new Float32Array(N * 2);
  private readonly life = new Float32Array(N);
  private readonly vel = new Float32Array(N * 3);
  /** world positions of the heads (the render positions are these minus the origin) */
  private readonly world = new Float64Array(N * 3);
  private readonly age = new Float32Array(N);
  /** 0 = spark, 1 = flake, 2 = glint */
  private readonly kind = new Uint8Array(N);
  private next = 0;
  private live = 0;
  readonly lines: THREE.LineSegments;

  constructor(private readonly core: RenderCore) {
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute('aHeat', new THREE.BufferAttribute(this.heat, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        attribute float aHeat;
        varying float vHeat;
        #include <common>
        #include <logdepthbuf_pars_vertex>
        void main() {
          vHeat = aHeat;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: /* glsl */ `
        varying float vHeat;
        #include <logdepthbuf_pars_fragment>
        void main() {
          #include <logdepthbuf_fragment>
          if (vHeat <= 0.0) discard;
          vec3 c;
          if (vHeat > 3.5) {
            // crisp warm-white / gold shimmer burst (polishing & repair kit completion)
            float h = clamp(vHeat - 4.0, 0.0, 1.0);
            c = mix(vec3(1.0, 0.78, 0.28), vec3(1.0, 0.98, 0.9), h) * (0.4 + 2.6 * h * h);
          } else if (vHeat > 1.5) {
            // warm-rust / amber ember-flakes
            float h = clamp(vHeat - 2.0, 0.0, 1.0);
            c = mix(vec3(0.55, 0.12, 0.02), vec3(1.0, 0.46, 0.08), h) * (0.35 + 1.55 * h);
          } else {
            // white-yellow where it is hottest (the head of a fresh spark), orange as it cools
            float h = clamp(vHeat, 0.0, 1.0);
            c = mix(vec3(1.0, 0.28, 0.03), vec3(1.0, 0.86, 0.5), h * h) * (0.5 + 2.4 * h);
          }
          gl_FragColor = vec4(c, 0.0);
        }`,
    });
    // light added on top; the alpha (the ink ids under it) stays
    mat.blending = THREE.CustomBlending;
    mat.blendSrc = THREE.OneFactor;
    mat.blendDst = THREE.OneFactor;
    mat.blendSrcAlpha = THREE.ZeroFactor;
    mat.blendDstAlpha = THREE.OneFactor;
    this.lines = new THREE.LineSegments(this.geo, mat);
    this.lines.name = 'modcar:sparks';
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 15;
    core.scene.add(this.lines);
  }

  /**
   * Throw a burst of `count` sparks from a world point: back along `back` (unit, world; the way the road
   * runs past the contact), at about `speed` m/s, spread up and sideways.
   */
  emit(x: number, y: number, z: number, back: { x: number; z: number }, speed: number, count: number): void {
    for (let k = 0; k < count; k++) {
      const i = this.next;
      this.next = (this.next + 1) % N;
      const s = speed * (0.35 + 0.65 * Math.random());
      const side = (Math.random() - 0.5) * 0.9;
      this.world[i * 3] = x;
      this.world[i * 3 + 1] = y + 0.02;
      this.world[i * 3 + 2] = z;
      this.vel[i * 3] = back.x * s - back.z * side * s;
      this.vel[i * 3 + 1] = (0.2 + Math.random() * 0.6) * s * 0.6;
      this.vel[i * 3 + 2] = back.z * s + back.x * side * s;
      this.age[i] = 0.2 + Math.random() * 0.35;
      this.life[i] = 1;
      this.kind[i] = 0;
    }
    this.live = N;
  }

  /**
   * Zero-alloc 3D directional burst from a world point along `(vx, vy, vz)` with isotropic 3D cone/velocity
   * spread `spread` (m/s), reusing the pre-allocated segment pool (`spark` = grinder streaks, `flake` = shorter
   * warm-rust/amber ember-flakes, `glint` = crisp warm-white/gold shimmer bursts).
   */
  emitDir(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    spread: number,
    count: number,
    kind: SparkKind = 'spark',
  ): void {
    if (count <= 0) return;
    const kCode = kind === 'flake' ? 1 : kind === 'glint' ? 2 : 0;
    for (let k = 0; k < count; k++) {
      const i = this.next;
      this.next = (this.next + 1) % N;
      const s = kCode === 1 ? 0.45 + 0.55 * Math.random() : kCode === 2 ? 0.5 + 0.6 * Math.random() : 0.55 + 0.65 * Math.random();
      const cz = Math.random() * 2 - 1;
      const sz = Math.sqrt(Math.max(0, 1 - cz * cz));
      const phi = Math.random() * 6.283185307179586;
      const r = spread * (0.25 + 0.75 * Math.random());
      const i3 = i * 3;
      this.world[i3] = x;
      this.world[i3 + 1] = y;
      this.world[i3 + 2] = z;
      this.vel[i3] = vx * s + sz * Math.cos(phi) * r;
      this.vel[i3 + 1] = vy * s + cz * r;
      this.vel[i3 + 2] = vz * s + sz * Math.sin(phi) * r;
      this.age[i] =
        kCode === 2 ? 0.14 + Math.random() * 0.18 : kCode === 1 ? 0.22 + Math.random() * 0.28 : 0.18 + Math.random() * 0.32;
      this.life[i] = 1;
      this.kind[i] = kCode;
    }
    this.live = N;
  }

  update(dt: number): void {
    if (!this.live) return;
    const o = this.core.origin;
    const dragSpark = Math.exp(-dt * 1.5);
    const dragFlake = Math.exp(-dt * 2.4);
    const dragGlint = Math.exp(-dt * 3.5);
    let any = 0;
    for (let i = 0; i < N; i++) {
      if (this.life[i] <= 0) {
        this.heat[i * 2] = this.heat[i * 2 + 1] = 0;
        continue;
      }
      this.life[i] = Math.max(0, this.life[i] - dt / this.age[i]);
      const kind = this.kind[i];
      const i3 = i * 3;
      if (kind === 2) {
        this.vel[i3 + 1] -= 1.8 * dt;
        this.vel[i3] *= dragGlint;
        this.vel[i3 + 1] *= dragGlint;
        this.vel[i3 + 2] *= dragGlint;
      } else {
        this.vel[i3 + 1] -= 9.81 * dt;
        const k = kind === 1 ? dragFlake : dragSpark;
        this.vel[i3] *= k;
        this.vel[i3 + 2] *= k;
      }
      const vx = this.vel[i3];
      const vy = this.vel[i3 + 1];
      const vz = this.vel[i3 + 2];
      this.world[i3] += vx * dt;
      this.world[i3 + 1] += vy * dt;
      this.world[i3 + 2] += vz * dt;
      const hx = this.world[i3] - o.x;
      const hy = this.world[i3 + 1] - o.y;
      const hz = this.world[i3 + 2] - o.z;
      const trail = kind === 1 ? TRAIL_FLAKE_S : kind === 2 ? TRAIL_GLINT_S : TRAIL_S;
      // the head where it is, the tail where it was a moment ago
      const i6 = i * 6;
      this.pos[i6] = hx;
      this.pos[i6 + 1] = hy;
      this.pos[i6 + 2] = hz;
      this.pos[i6 + 3] = hx - vx * trail;
      this.pos[i6 + 4] = hy - vy * trail;
      this.pos[i6 + 5] = hz - vz * trail;
      const h = this.life[i];
      if (h > 0) {
        const base = kind === 2 ? 4 : kind === 1 ? 2 : 0;
        const tailK = kind === 2 ? 0.45 : kind === 1 ? 0.4 : 0.35;
        this.heat[i * 2] = base + h;
        this.heat[i * 2 + 1] = base + h * tailK;
        any++;
      } else {
        this.heat[i * 2] = 0;
        this.heat[i * 2 + 1] = 0;
      }
    }
    this.live = any;
    (this.geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.getAttribute('aHeat') as THREE.BufferAttribute).needsUpdate = true;
  }
}
