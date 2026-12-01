/**
 * What is drawn of the kitchen over the things' own models (docs/V3/plan/cooking.md §4, §5): the canister in the
 * stove's bay and the vessel on its burner, what is in a vessel (each portion as its own lightweight node — smooth
 * per-frame browning with zero merge-rebuild stutter, sizzling micro-jitter, hot-oil sheen, simmering soup bubbles,
 * and an exaggerated 4-phase cartoon big wok-toss synced to the 0.31 s grate knock), what lies on the board, the
 * flame/coil kept strictly below the pan bottom, a flat horizontal burner glow disc on the pressed tray, a clean
 * Option-A cartoon progress gauge +16 cm above the rim with a bouncing "翻炒!" badge and perfect-doneness sparkles,
 * and non-xray ghosts when aiming at a vessel.
 */
import * as THREE from 'three';
import { itemDef, itemPaint, newItem } from '../../../../core/modcar/items';
import { WAYS, type Way } from '../../../../core/v3/kitchen/dishes';
import { GAS, WAY_OF, type Portion } from '../../../../core/v3/kitchen/items';
import { asksStir, bandsOf, electric, fireOf, gasOf, GAS_LOW, hasCanister, kitOf, phaseOf, potOf, underOf, vesselOf } from '../../../../core/v3/kitchen/kit';
import { FOOD_LOOK } from '../../../../core/v3/kitchen/looks';
import { FOOD } from '../../../../core/v3/kitchen/pantry';
import { applyGhost } from '../../../render/carMaterials';
import { globals } from '../../../render/shaderlib';
import { cloneModel, itemGlb } from '../../assets';
import type { GameContext } from '../../kernel/context';
import { applyMaterials, type CarMaterials, type LookOf } from '../../materials';
import { KitDevice, STEAMER_LIFT, type GhostAt, type Kitchen, type Unit } from './system';
import { addLight, alphaBlend, Glow, spot, Vapour } from './vapour';

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const ease = (x: number): number => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};
/** towards a target, quicker the further off */
const approach = (v: number, to: number, dt: number, k: number): number => to + (v - to) * Math.exp(-dt * k);

/** food's gloss (core/v3/kitchen/items.ts gives the ingredients the same) */
const FOOD_GLOSS = 0.22;
/** how a vessel stands on the burner: turned about its upright so that a handle or a spout points to the cook's left */
const ON_STOVE_YAW: Readonly<Record<string, number>> = { kit_pan: -0.6 };
/**
 * Compact interior packing per cooking way: fry uses r = 0.052 so even large remodeled ingredients stay cleanly inside
 * the pan's 0.102 m flat bottom with zero wall clipping.
 */
const ROOM: Readonly<Record<Way, { r: number; cell: number; lift: number; liquid: number; liquidR: number }>> = {
  fry: { r: 0.052, cell: 0.118, lift: 0.002, liquid: 0, liquidR: 0 },
  boil: { r: 0.048, cell: 0.11, lift: 0.048, liquid: 0.072, liquidR: 0.104 },
  mix: { r: 0.054, cell: 0.118, lift: 0.005, liquid: 0, liquidR: 0 },
};
/** vessel rim heights (m) used to place the +16 cm floating cartoon progress gauge cleanly clear of handles and food */
const VESSEL_RIM_Y: Readonly<Record<string, number>> = {
  kit_pan: 0.047,
  kit_pot: 0.131,
  kit_bowl: 0.091,
};
/** the stove's knob against its model (4 cm across there), and its Cel indicator dot's colours */
const KNOB_SCALE = 1.6;
const KNOB_OFF = 0x3b4048;
const KNOB_LOW = 0xf5b83d;
const KNOB_HIGH = 0xff4726;

/** the doneness the gauge runs to */
const RING_MAX = 1.8;
/** total duration (s) of the 4-phase exaggerated cartoon big wok-toss (synced to the 0.31 s pan-on-grate strike) */
const TOSS_DUR = 0.58;
/** grate knock instant (s) matching foley.ts toss() average slide duration */
const TOSS_HIT_T = 0.31;
/** max food portions in one vessel (matches POT_MAX) */
const MAX_FOOD_SLOTS = 5;

// ------------------------------------------------------------------ colours

const cA = new THREE.Color();
const cB = new THREE.Color();
function mix(a: number, b: number, t: number): number {
  cA.setHex(a);
  cB.setHex(b);
  return cA.lerp(cB, clamp01(t)).getHex();
}

/**
 * An ingredient's colour as far along as the pot is: meat and fish go from raw to done (browned in a pan, pale in a
 * pot), everything else takes a little colour over a dry heat; past "a little over" it all goes to char.
 */
function cooked(hex: number, id: string, way: Way, done: number, over: number, burnt: number): number {
  const f = FOOD[id];
  const dry = way === 'fry';
  const t = clamp01(done);
  let c = hex;
  if (WAYS[way].heats) {
    const flesh = f ? f.group === 'meat' || f.tags.includes('fish') : false;
    if (flesh) c = mix(c, dry ? 0x8a4a22 : 0xb08868, 0.72 * t);
    else if (f?.tags.includes('shell')) c = mix(c, 0xe8502a, 0.55 * t);
    else if (f?.group === 'egg') c = mix(c, 0xf6c838, 0.25 * t);
    else c = mix(c, dry ? 0x9a7436 : 0xd8c890, (dry ? 0.28 : 0.1) * t);
    if (done > over) c = mix(c, 0x1c1814, 0.9 * clamp01((done - over) / Math.max(0.05, burnt - over)));
  }
  return c;
}

// ------------------------------------------------------------------ shared cartoon canvas textures (created once)

let starTex: THREE.CanvasTexture | null = null;
function starSpot(): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  if (starTex) return starTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, 64, 64);
  g.translate(32, 32);
  g.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const r = i % 2 === 0 ? 27 : 9;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.closePath();
  g.fillStyle = '#fff5a8';
  g.fill();
  g.lineWidth = 3.5;
  g.strokeStyle = '#ffae1a';
  g.stroke();
  starTex = new THREE.CanvasTexture(c);
  starTex.colorSpace = THREE.SRGBColorSpace;
  return starTex;
}

const badgeCache = new Map<string, THREE.CanvasTexture>();
function stirBadgeTex(label: string): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const cached = badgeCache.get(label);
  if (cached) return cached;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 112;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, c.width, c.height);
  // speech pill with little bottom pointer triangle & bold black Cel outline
  const rx = 28;
  const x0 = 14;
  const y0 = 10;
  const w = 228;
  const h = 76;
  const cx = c.width / 2;
  g.beginPath();
  g.moveTo(x0 + rx, y0);
  g.lineTo(x0 + w - rx, y0);
  g.quadraticCurveTo(x0 + w, y0, x0 + w, y0 + rx);
  g.lineTo(x0 + w, y0 + h - rx);
  g.quadraticCurveTo(x0 + w, y0 + h, x0 + w - rx, y0 + h);
  g.lineTo(cx + 15, y0 + h);
  g.lineTo(cx, y0 + h + 18);
  g.lineTo(cx - 15, y0 + h);
  g.lineTo(x0 + rx, y0 + h);
  g.quadraticCurveTo(x0, y0 + h, x0, y0 + h - rx);
  g.lineTo(x0, y0 + rx);
  g.quadraticCurveTo(x0, y0, x0 + rx, y0);
  g.closePath();
  g.fillStyle = '#ffe04a';
  g.fill();
  // subtle cream highlight strip along top
  g.save();
  g.clip();
  g.fillStyle = 'rgba(255, 255, 255, 0.42)';
  g.fillRect(x0, y0, w, 24);
  g.restore();
  g.lineWidth = 8;
  g.lineJoin = 'round';
  g.strokeStyle = '#1b1612';
  g.stroke();
  // crisp bold Chinese label
  g.fillStyle = '#1b1612';
  g.font = '900 44px "Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(label, cx, y0 + h * 0.52);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  badgeCache.set(label, tex);
  return tex;
}

// ------------------------------------------------------------------ a model in its colours

/** an item's model painted two colours, there as soon as its file is in */
class Model {
  readonly obj = new THREE.Group();
  ready = false;
  private gone = false;

  constructor(
    private readonly mats: CarMaterials,
    readonly owner: string,
    readonly model: string,
    look: LookOf,
    then?: (m: Model) => void,
  ) {
    const l = mats.look(owner, look);
    void itemGlb(model).then((m) => {
      if (this.gone || !m) return;
      const real = cloneModel(m);
      applyMaterials(real, l);
      this.obj.add(real);
      this.ready = true;
      then?.(this);
    });
  }

  node(name: string): THREE.Object3D | null {
    return this.obj.getObjectByName(name) ?? null;
  }

  frame(): void {
    this.mats.setFrameOf(this.owner, this.obj.matrixWorld);
  }

  dispose(): void {
    this.gone = true;
    this.obj.removeFromParent();
    this.mats.drop(this.owner);
  }
}

// ------------------------------------------------------------------ what is in a vessel

/** how far a lid reaches from its middle (its own frame) */
function lidRadius(lid: THREE.Object3D): number {
  let r = 0.02;
  lid.traverse((o) => {
    const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
    if (!g) return;
    if (!g.boundingBox) g.computeBoundingBox();
    if (g.boundingBox) r = Math.max(r, g.boundingBox.max.x, -g.boundingBox.min.x);
  });
  return r;
}

/** where the k-th of n portions lies about the middle of a vessel */
function slotOf(k: number, n: number, r: number, out: THREE.Vector3): THREE.Vector3 {
  if (n <= 1) return out.set(0, 0, 0);
  if (n === 2) return out.set((k === 0 ? -1 : 1) * r * 0.62, 0, 0);
  if (n === 5 && k === 4) return out.set(0, 0, 0);
  const m = n === 5 ? 4 : n;
  const a = (Math.PI * 2 * k) / m + (m === 4 ? Math.PI / 4 : Math.PI / 2);
  return out.set(Math.cos(a) * r, 0, Math.sin(a) * r);
}

/** the model and the two colours of a portion as it lies in a pot or on a board */
function portionLook(p: Portion): { model: string; paint: number; paint2: number } {
  const look = FOOD_LOOK[p.id];
  if (!look) {
    const d = itemDef(p.id);
    return { model: d.model, paint: d.paint, paint2: d.paint2 };
  }
  // cut, or never cut at all (poured, cracked): its prepared shape; whole otherwise (a shrimp has none: it is itself)
  if (look.prep && (p.cut || !look.chop)) return { model: `prep_${look.prep}`, paint: look.flesh, paint2: look.skin };
  return { model: `food_${p.id}`, paint: look.paint, paint2: look.paint2 };
}

interface FoodSlot {
  readonly root: THREE.Group;
  readonly owner: string;
  model: THREE.Object3D | null;
  itemKey: string;
  loadSeq: number;
  id: string;
  basePaint: number;
  basePaint2: number;
  lastPaint: number;
  lastPaint2: number;
  readonly basePos: THREE.Vector3;
  baseYaw: number;
  baseScale: number;
  /** half height (m) so rotating 180° flips cleanly in place on the pan bottom */
  halfH: number;
  /** cumulative flipped orientation retained across tosses (rad) */
  flipZ: number;
  /** half-turns added on the active toss (1 = 180°, 2 = 360°) */
  tossTurns: number;
  readonly seed: number;
  active: boolean;
}

export interface TossPose {
  dx: number;
  dy: number;
  rz: number;
}

const discGeo = new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2);
const bubbleGeo = new THREE.RingGeometry(0.58, 1, 14).rotateX(-Math.PI / 2);

/**
 * Lightweight individual food-piece container inside a vessel:
 * - 1–5 independent transform nodes (zero MergedCar async rebuild stutter)
 * - Continuous smooth Maillard/searing uniform updates every frame
 * - Full 4-phase 0.58 s cartoon big wok-toss with staggered 15–22 cm launch, 180°–360° flips, squash & stretch,
 *   and retained flipped orientation after landing
 * - Subtle high-frequency sizzling micro-jitter & glossy hot-oil film while frying
 * - Liquid broth disc + cartoon simmering bubbles when boiling
 */
class Contents {
  readonly group = new THREE.Group();
  private readonly slots: FoodSlot[] = [];
  private readonly size = new THREE.Vector3();
  private readonly posBuf = new THREE.Vector3();
  private activeCount = 0;
  private way: Way | null = null;
  private lastTossCommitted = 0;
  // hot-oil sheen disc (frying pan)
  private readonly oilMesh: THREE.Mesh;
  private readonly oilMat: THREE.ShaderMaterial;
  // soup broth surface + cartoon simmering bubbles (soup pot)
  private readonly liquidMesh: THREE.Mesh;
  private readonly liquidMat: THREE.ShaderMaterial;
  private readonly bubblesGroup = new THREE.Group();
  private readonly bubbles: THREE.Mesh[] = [];
  private readonly bubbleMat: THREE.MeshBasicMaterial;
  private readonly tmpCol = new THREE.Color();

  constructor(
    private readonly mats: CarMaterials,
    private readonly owner: string,
  ) {
    this.group.name = 'kitchen:contents';
    for (let k = 0; k < MAX_FOOD_SLOTS; k++) {
      const root = new THREE.Group();
      root.visible = false;
      this.group.add(root);
      this.slots.push({
        root,
        owner: `${owner}:i${k}`,
        model: null,
        itemKey: '',
        loadSeq: 0,
        id: '',
        basePaint: 0xffffff,
        basePaint2: 0xffffff,
        lastPaint: -1,
        lastPaint2: -1,
        basePos: new THREE.Vector3(),
        baseYaw: k * 2.1 + 0.4,
        baseScale: 1,
        halfH: 0.015,
        flipZ: 0,
        tossTurns: k % 2 === 0 ? 1 : 2,
        seed: (k + 1) * 1.6180339,
        active: false,
      });
    }
    // hot-oil glossy sheen disc inside the frying pan bottom
    this.oilMat = alphaBlend(
      new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uHeat: { value: 0 } },
        toneMapped: false,
        vertexShader: /* glsl */ `
          #include <common>
          #include <logdepthbuf_pars_vertex>
          varying vec2 vP;
          void main() {
            vP = position.xz;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            #include <logdepthbuf_vertex>
          }`,
        fragmentShader: /* glsl */ `
          #include <common>
          #include <logdepthbuf_pars_fragment>
          varying vec2 vP;
          uniform float uTime;
          uniform float uHeat;
          void main() {
            #include <logdepthbuf_fragment>
            float r = length(vP);
            float edge = 1.0 - smoothstep(0.68, 1.0, r);
            float rip = 0.5 + 0.5 * sin(r * 26.0 - uTime * 7.5 + sin(atan(vP.y, vP.x) * 3.0 + uTime * 2.4));
            float spec = smoothstep(0.74, 0.96, rip) * uHeat;
            vec3 col = mix(vec3(0.85, 0.56, 0.14), vec3(1.0, 0.95, 0.72), spec * 0.75);
            float a = edge * (0.24 + 0.22 * uHeat + 0.28 * spec);
            if (a < 0.01) discard;
            gl_FragColor = vec4(col, a);
          }`,
      }),
    );
    this.oilMesh = new THREE.Mesh(discGeo, this.oilMat);
    this.oilMesh.name = 'kitchen:oil';
    this.oilMesh.position.y = 0.0018;
    this.oilMesh.scale.setScalar(0.088);
    this.oilMesh.renderOrder = 4;
    this.oilMesh.visible = false;
    this.group.add(this.oilMesh);

    // soup broth surface disc
    this.liquidMat = alphaBlend(
      new THREE.ShaderMaterial({
        uniforms: { uColor: { value: new THREE.Color(0xd9c9a0) }, uTime: { value: 0 }, uBoil: { value: 0 } },
        vertexShader: /* glsl */ `
          #include <common>
          #include <logdepthbuf_pars_vertex>
          varying vec2 vP;
          void main() {
            vP = position.xz;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            #include <logdepthbuf_vertex>
          }`,
        fragmentShader: /* glsl */ `
          #include <common>
          #include <logdepthbuf_pars_fragment>
          varying vec2 vP;
          uniform vec3 uColor;
          uniform float uTime;
          uniform float uBoil;
          void main() {
            #include <logdepthbuf_fragment>
            float r = length(vP);
            float rim = smoothstep(0.75, 0.98, r);
            float wave = 0.5 + 0.5 * sin(r * 18.0 - uTime * (2.5 + 5.0 * uBoil));
            vec3 col = uColor * (0.94 + 0.08 * wave) + vec3(0.16, 0.14, 0.11) * rim;
            gl_FragColor = vec4(col, 0.94);
          }`,
      }),
    );
    this.liquidMesh = new THREE.Mesh(discGeo, this.liquidMat);
    this.liquidMesh.name = 'kitchen:liquid';
    this.liquidMesh.renderOrder = 4;
    this.liquidMesh.visible = false;
    this.group.add(this.liquidMesh);

    // 10 lightweight cartoon simmering bubbles on the soup surface
    this.bubbleMat = alphaBlend(new THREE.MeshBasicMaterial({ color: 0xfff8e6, toneMapped: false, side: THREE.DoubleSide }));
    this.bubblesGroup.name = 'kitchen:bubbles';
    this.bubblesGroup.visible = false;
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(bubbleGeo, this.bubbleMat);
      m.renderOrder = 5;
      this.bubblesGroup.add(m);
      this.bubbles.push(m);
    }
    this.group.add(this.bubblesGroup);
  }

  /** sync slot models & smooth per-frame Maillard/searing colours (zero merge rebuild, zero heap alloc on steady frames) */
  set(way: Way | null, items: readonly Portion[] | null, done: number, bands: readonly number[], lit: boolean, t: number): void {
    const room = way ? ROOM[way] : null;
    if (!way || !room || !items || !items.length || room.cell === 0) {
      if (this.activeCount > 0 || this.way !== null) this.clear();
      return;
    }
    this.way = way;
    const n = Math.min(MAX_FOOD_SLOTS, items.length);
    this.activeCount = n;
    let sum = 0;
    let liquidHex = 0xd9c9a0;
    const over = bands[2] ?? 1.15;
    const burnt = bands[3] ?? 1.4;
    for (let k = 0; k < MAX_FOOD_SLOTS; k++) {
      const s = this.slots[k];
      if (k >= n) {
        if (s.active) this.clearSlot(s);
        continue;
      }
      const p = items[k];
      const look = portionLook(p);
      const key = `${way}|${p.id}${p.cut ? '*' : ''}|${n}`;
      slotOf(k, n, room.r, this.posBuf);
      s.basePos.set(this.posBuf.x, room.lift, this.posBuf.z);
      s.id = p.id;
      s.basePaint = look.paint;
      s.basePaint2 = look.paint2;
      s.active = true;
      const paint = cooked(look.paint, p.id, way, done, over, burnt);
      const paint2 = cooked(look.paint2, p.id, way, done, over, burnt);
      liquidHex = mix(liquidHex, paint, 1 / (++sum + 1.5));

      if (key !== s.itemKey) {
        s.itemKey = key;
        s.loadSeq++;
        const seq = s.loadSeq;
        if (s.model) {
          s.model.removeFromParent();
          s.model = null;
        }
        s.lastPaint = paint;
        s.lastPaint2 = paint2;
        const carLook = this.mats.look(s.owner, { paint, paint2, matte: FOOD_GLOSS });
        void itemGlb(look.model).then((m) => {
          if (!m || s.loadSeq !== seq || !s.active) return;
          const o = cloneModel(m);
          m.box.getSize(this.size);
          const sc = Math.min(1, room.cell / Math.max(0.01, this.size.x, this.size.z), (room.cell * 0.88) / Math.max(0.01, this.size.y));
          s.baseScale = sc;
          s.halfH = Math.max(0.008, this.size.y * 0.5 * sc);
          o.scale.setScalar(sc);
          // center on its own 3D bbox so 180°/360° flips rotate cleanly around body centre without sinking through pan bottom
          const cx = (m.box.min.x + m.box.max.x) * 0.5;
          const cy = (m.box.min.y + m.box.max.y) * 0.5;
          const cz = (m.box.min.z + m.box.max.z) * 0.5;
          o.position.set(-cx * sc, -cy * sc, -cz * sc);
          applyMaterials(o, carLook);
          s.root.add(o);
          s.model = o;
          s.root.visible = true;
        });
      } else if (paint !== s.lastPaint || paint2 !== s.lastPaint2) {
        s.lastPaint = paint;
        s.lastPaint2 = paint2;
        this.mats.set(s.owner, { paint, paint2, matte: FOOD_GLOSS });
      }
      s.root.visible = !!s.model;
    }

    // hot-oil glossy sheen in frying pan
    const showOil = way === 'fry' && n > 0 && (lit || done > 0.04);
    this.oilMesh.visible = showOil;
    if (showOil) {
      this.oilMat.uniforms.uTime.value = t;
      this.oilMat.uniforms.uHeat.value = lit ? 1 : 0.3;
    }

    // soup broth surface & simmering bubbles in boiling pot
    const showLiq = room.liquid > 0 && n > 0;
    this.liquidMesh.visible = showLiq;
    if (showLiq) {
      this.liquidMesh.position.y = room.liquid;
      this.liquidMesh.scale.setScalar(room.liquidR);
      this.tmpCol.setHex(cooked(liquidHex, '', way, done * 0.35, over, burnt));
      this.liquidMat.uniforms.uColor.value.copy(this.tmpCol);
      this.liquidMat.uniforms.uTime.value = t;
      this.liquidMat.uniforms.uBoil.value = lit ? clamp01(0.35 + done * 0.7) : 0;
    }
    const showBubbles = showLiq && lit && done > 0.05;
    this.bubblesGroup.visible = showBubbles;
    if (showBubbles) {
      const rate = 1.2 + 1.4 * clamp01(done);
      for (let i = 0; i < this.bubbles.length; i++) {
        const b = this.bubbles[i];
        const age = ((t * rate * (0.75 + 0.08 * (i % 4)) + i * 0.37) % 1 + 1) % 1;
        const a = i * 2.39996 + Math.floor(t * rate + i) * 0.7;
        const rr = room.liquidR * 0.72 * Math.sqrt(((i * 0.618 + 0.13) % 1));
        b.position.set(Math.cos(a) * rr, room.liquid + 0.002 + age * 0.006, Math.sin(a) * rr);
        const sc = 0.005 + 0.013 * Math.sin(age * Math.PI);
        b.scale.setScalar(sc);
        b.visible = age < 0.92;
      }
    }
  }

  /**
   * Animate pan & individual food nodes:
   * - Fry stir -> 4-phase 0.58 s exaggerated cartoon big wok-toss synced to 0.31 s grate strike
   * - Boil stir -> smooth swirling broth vortex
   * - Mix stir -> lively salad toss hop
   * - Active frying -> subtle high-frequency sizzling micro-jitter
   */
  animate(way: Way | null, lit: boolean, stirT: number, addT: number, t: number, tossCount: number, outPan: TossPose): void {
    outPan.dx = 0;
    outPan.dy = 0;
    outPan.rz = 0;
    // commit flipped orientation as soon as a fry toss finishes (or when a new toss supersedes)
    if (tossCount > this.lastTossCommitted && (stirT >= TOSS_DUR || way !== 'fry')) {
      if (way === 'fry') {
        for (let k = 0; k < this.activeCount; k++) {
          const s = this.slots[k];
          s.flipZ = (s.flipZ + s.tossTurns * Math.PI) % (Math.PI * 2);
          s.tossTurns = ((k + tossCount) % 2 === 0) ? 1 : 2;
        }
      }
      this.lastTossCommitted = tossCount;
    }

    const n = this.activeCount;
    if (n === 0 || !way) return;

    const dropBounce = addT < 0.28 ? Math.sin((addT / 0.28) * Math.PI) : 0;

    if (way === 'fry' && stirT < TOSS_DUR) {
      // ---- 4-phase exaggerated cartoon big wok-toss (pan handle at +X, far lip at -X) ----
      if (stirT < 0.10) {
        // Phase 1 (0.00–0.10 s): anticipation pull-back (-2.5 cm forward = +0.025 X) & nose dip (-6° = +0.105 rz)
        const u = ease(stirT / 0.10);
        outPan.dx = 0.025 * u;
        outPan.dy = -0.006 * u;
        outPan.rz = 0.105 * u;
      } else if (stirT < 0.22) {
        // Phase 2a (0.10–0.22 s): rapid whip forward (+4.5 cm = -0.045 X), lift +3.4 cm, pitch nose UP +22° (-0.384 rz)
        const u = ease((stirT - 0.10) / 0.12);
        outPan.dx = 0.025 + (-0.045 - 0.025) * u;
        outPan.dy = -0.006 + (0.034 + 0.006) * u;
        outPan.rz = 0.105 + (-0.384 - 0.105) * u;
      } else if (stirT < TOSS_HIT_T) {
        // Phase 2b -> Catch slam (0.22–0.31 s): pan snaps cleanly onto burner grate at EXACTLY 0.31 s
        const u = ease((stirT - 0.22) / (TOSS_HIT_T - 0.22));
        outPan.dx = -0.045 * (1 - u);
        outPan.dy = 0.034 * (1 - u);
        outPan.rz = -0.384 * (1 - u);
      } else {
        // Phase 4 (0.31–0.58 s): damped bounce on grate (-4° -> +2° -> 0°)
        const dtHit = stirT - TOSS_HIT_T;
        const decay = Math.exp(-dtHit * 13.5);
        outPan.rz = decay * Math.sin(dtHit * 36.0) * 0.072;
        outPan.dy = Math.abs(Math.sin(dtHit * 36.0)) * 0.004 * decay;
      }

      // Per-ingredient staggered high ballistic launch (15–22 cm = 3.5–5× pan wall!) + 180°–360° flip
      for (let k = 0; k < n; k++) {
        const s = this.slots[k];
        const t0 = 0.115 + k * 0.015;
        const dur = 0.275 + (k % 3) * 0.022;
        const peakH = 0.155 + (k % 3) * 0.032; // 15.5 cm, 18.7 cm, 21.9 cm!
        const landEnd = t0 + dur + 0.105;

        const restY = s.basePos.y + s.halfH;
        if (stirT < t0) {
          // Anticipation squash (1.14, 0.80, 1.14)
          const u = ease(stirT / Math.max(0.01, t0));
          const sy = 1 - 0.20 * u;
          s.root.position.set(s.basePos.x, s.basePos.y + s.halfH * sy, s.basePos.z);
          s.root.rotation.set(0, s.baseYaw, s.flipZ);
          s.root.scale.set(1 + 0.14 * u, sy, 1 + 0.14 * u);
        } else if (stirT < t0 + dur) {
          // Airborne high somersault + vertical stretch (0.84, 1.26, 0.84)
          const u = (stirT - t0) / dur;
          const arc = 4 * u * (1 - u);
          const spread = 1 + 0.22 * Math.sin(u * Math.PI);
          const scoopX = -0.026 * Math.sin(u * Math.PI);
          s.root.position.set(s.basePos.x * spread + scoopX, restY + arc * peakH, s.basePos.z * spread);
          const spin = ease(u) * s.tossTurns * Math.PI;
          const wobble = 0.45 * Math.sin(u * Math.PI) * (k % 2 === 0 ? 1 : -1);
          s.root.rotation.set(wobble, s.baseYaw + 0.4 * u, s.flipZ + spin);
          const stretch = Math.abs(1 - 2 * u);
          s.root.scale.set(1 - 0.16 * stretch, 1 + 0.26 * stretch, 1 - 0.16 * stretch);
        } else if (stirT < landEnd) {
          // Snappy landing squash & rebound retaining flipped orientation
          const lu = (stirT - (t0 + dur)) / 0.105;
          const sq = Math.sin(lu * Math.PI) * Math.exp(-lu * 2.0);
          const sy = 1 - 0.24 * sq;
          const hop = lu > 0.48 ? Math.sin(((lu - 0.48) / 0.52) * Math.PI) * 0.008 : 0;
          s.root.position.set(s.basePos.x, s.basePos.y + s.halfH * sy + hop, s.basePos.z);
          s.root.rotation.set(0, s.baseYaw + 0.4, s.flipZ + s.tossTurns * Math.PI);
          s.root.scale.set(1 + 0.18 * sq, sy, 1 + 0.18 * sq);
        } else {
          s.root.position.set(s.basePos.x, restY, s.basePos.z);
          s.root.rotation.set(0, s.baseYaw + 0.4, s.flipZ + s.tossTurns * Math.PI);
          s.root.scale.set(1, 1, 1);
        }
      }
      return;
    }

    if (way === 'boil' && stirT < 0.55) {
      const u = ease(stirT / 0.55);
      const ang = u * Math.PI * 1.15;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const bob = Math.sin(u * Math.PI) * 0.012;
      for (let k = 0; k < n; k++) {
        const s = this.slots[k];
        const bx = s.basePos.x;
        const bz = s.basePos.z;
        s.root.position.set(bx * ca - bz * sa, s.basePos.y + s.halfH + bob * (0.7 + 0.3 * (k % 2)), bx * sa + bz * ca);
        s.root.rotation.set(0.14 * Math.sin(u * Math.PI), s.baseYaw + ang, s.flipZ);
        s.root.scale.set(1, 1, 1);
      }
      return;
    }

    if (way === 'mix' && stirT < 0.45) {
      const u = stirT / 0.45;
      const arc = 4 * u * (1 - u);
      for (let k = 0; k < n; k++) {
        const s = this.slots[k];
        s.root.position.set(s.basePos.x, s.basePos.y + s.halfH + arc * (0.065 + 0.015 * (k % 2)), s.basePos.z);
        s.root.rotation.set(0.5 * Math.sin(u * Math.PI), s.baseYaw + u * 1.4, s.flipZ + u * Math.PI);
        s.root.scale.set(1, 1, 1);
      }
      return;
    }

    // Idle / active heating: subtle high-frequency sizzling micro-jitter when frying, gentle float when boiling
    for (let k = 0; k < n; k++) {
      const s = this.slots[k];
      let jx = 0;
      let jy = 0;
      let jz = 0;
      let jrx = 0;
      if (lit && way === 'fry') {
        const wave = Math.sin(t * 29.0 + s.seed * 17.0) * Math.sin(t * 17.3 + s.seed * 9.0);
        jy = Math.max(0, wave) * 0.0024;
        jx = Math.sin(t * 23.0 + s.seed * 11.0) * 0.0008;
        jz = Math.cos(t * 21.0 + s.seed * 13.0) * 0.0008;
        jrx = wave * 0.032;
      } else if (lit && way === 'boil') {
        jy = Math.sin(t * 4.5 + s.seed * 5.0) * 0.003;
        jrx = Math.sin(t * 3.1 + s.seed * 7.0) * 0.04;
      }
      const scXZ = 1 + 0.07 * dropBounce;
      const scY = 1 - 0.10 * dropBounce;
      s.root.position.set(s.basePos.x + jx, s.basePos.y + s.halfH * scY + jy + 0.014 * dropBounce, s.basePos.z + jz);
      s.root.rotation.set(jrx, s.baseYaw, s.flipZ);
      s.root.scale.set(scXZ, scY, scXZ);
    }
  }

  frame(): void {
    for (let k = 0; k < this.activeCount; k++) {
      const s = this.slots[k];
      if (s.active && s.model) this.mats.setFrameOf(s.owner, s.root.matrixWorld);
    }
  }

  private clearSlot(s: FoodSlot): void {
    s.active = false;
    s.itemKey = '';
    s.loadSeq++;
    s.lastPaint = -1;
    s.lastPaint2 = -1;
    s.flipZ = 0;
    s.root.visible = false;
    if (s.model) {
      s.model.removeFromParent();
      s.model = null;
    }
    this.mats.drop(s.owner);
  }

  private clear(): void {
    for (const s of this.slots) this.clearSlot(s);
    this.activeCount = 0;
    this.way = null;
    this.oilMesh.visible = false;
    this.liquidMesh.visible = false;
    this.bubblesGroup.visible = false;
  }

  dispose(): void {
    this.clear();
    this.oilMesh.removeFromParent();
    this.oilMat.dispose();
    this.liquidMesh.removeFromParent();
    this.liquidMat.dispose();
    this.bubblesGroup.removeFromParent();
    this.bubbleMat.dispose();
    this.group.removeFromParent();
  }
}

// ------------------------------------------------------------------ Option A: Clean floating cartoon progress gauge

const quadGeo = new THREE.PlaneGeometry(1, 1);

/**
 * Option A: Clean bold-black-outlined cartoon capsule progress bar floating +16 cm above the vessel rim.
 * - Warm cream track + highlighted golden-green sweet-spot (right) band + smooth single-color progress fill
 * - Cheerful bouncing cartoon "翻炒!" / "搅一搅!" speech badge popping above the bar when asksStir is true
 * - Warm golden aura + rising 4-point cartoon golden sparkles when in the perfect (right) zone
 * - Zero pan-handle intersection, zero strobing full ring, preserves frame ink alpha & log depth!
 */
class CookGauge {
  readonly group = new THREE.Group();
  private readonly barMesh: THREE.Mesh;
  private readonly barMat: THREE.ShaderMaterial;
  private readonly badgeMesh: THREE.Mesh;
  private readonly badgeMat: THREE.ShaderMaterial;
  private readonly sparkles: THREE.Points;
  private readonly sparkleMat: THREE.PointsMaterial;
  private badgeLabel = '';
  private readonly uBar = {
    uDone: { value: 0 },
    uBands: { value: new THREE.Vector4(0.6, 0.85, 1.15, 1.4) },
    uGain: { value: 1 },
    uRight: { value: 0 },
    uTime: { value: 0 },
    uSize: { value: new THREE.Vector2(0.24, 0.046) },
  };
  private readonly uBadge = {
    uMap: { value: null as THREE.Texture | null },
    uGain: { value: 1 },
    uSize: { value: new THREE.Vector2(0.155, 0.068) },
    uOffsetY: { value: 0.056 },
    uTilt: { value: 0 },
    uSquash: { value: new THREE.Vector2(1, 1) },
  };

  constructor() {
    this.group.name = 'kitchen:gauge';
    this.group.visible = false;

    // 1. Clean camera-facing capsule progress bar with bold Cel black outline
    this.barMat = alphaBlend(
      new THREE.ShaderMaterial({
        uniforms: this.uBar,
        side: THREE.DoubleSide,
        toneMapped: false,
        vertexShader: /* glsl */ `
          #include <common>
          #include <logdepthbuf_pars_vertex>
          uniform vec2 uSize;
          varying vec2 vUv;
          void main() {
            vUv = uv;
            vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
            mv.xy += position.xy * uSize;
            gl_Position = projectionMatrix * mv;
            #include <logdepthbuf_vertex>
          }`,
        fragmentShader: /* glsl */ `
          #include <common>
          #include <logdepthbuf_pars_fragment>
          varying vec2 vUv;
          uniform float uDone;
          uniform vec4 uBands;
          uniform float uGain;
          uniform float uRight;
          uniform float uTime;
          void main() {
            #include <logdepthbuf_fragment>
            // capsule SDF in aspect-corrected space (aspect = 0.24 / 0.046 ≈ 5.2)
            float aspect = 5.2;
            vec2 p = vec2((vUv.x - 0.5) * aspect, vUv.y - 0.5);
            float halfL = aspect * 0.5 - 0.5;
            vec2 q = vec2(max(abs(p.x) - halfL, 0.0), p.y);
            float dist = length(q);

            // outer golden glow when in the sweet spot (right)
            float outer = 0.44;
            float border = 0.34;
            if (dist > 0.50) discard;
            if (dist > outer) {
              float g = (1.0 - smoothstep(outer, 0.50, dist)) * uRight * (0.65 + 0.35 * sin(uTime * 6.0));
              if (g < 0.02) discard;
              gl_FragColor = vec4(vec3(1.0, 0.86, 0.28) * uGain, g * 0.85);
              return;
            }
            // bold black Cel outline
            if (dist > border) {
              vec3 ink = mix(vec3(0.09, 0.08, 0.07), vec3(0.32, 0.20, 0.03), uRight * 0.35);
              gl_FragColor = vec4(ink * uGain, 1.0);
              return;
            }

            // normalized progress along track [0..1]
            float fx = clamp((vUv.x - 0.06) / 0.88, 0.0, 1.0);
            float maxD = ${RING_MAX.toFixed(2)};
            float prog = clamp(uDone / maxD, 0.0, 1.0);
            float bNear = uBands.y / maxD;
            float bOver = uBands.z / maxD;

            // warm cream base track + golden-green sweet-spot highlight band
            vec3 track = vec3(0.95, 0.91, 0.82);
            float inSweet = step(bNear, fx) * step(fx, bOver);
            track = mix(track, vec3(0.76, 0.95, 0.62), inSweet * 0.82);

            // single clean fill color keyed to current doneness phase
            vec3 fillCol = uDone < uBands.x ? vec3(0.95, 0.76, 0.32)
                         : uDone < uBands.y ? vec3(0.98, 0.60, 0.20)
                         : uDone < uBands.z ? vec3(0.26, 0.86, 0.42)
                         : uDone < uBands.w ? vec3(0.95, 0.38, 0.14)
                         : vec3(0.76, 0.14, 0.12);
            float filled = smoothstep(prog + 0.008, prog - 0.008, fx);
            vec3 col = mix(track, fillCol, filled);

            // crisp Cel glossy top band inside track
            float shine = smoothstep(0.12, 0.24, vUv.y - 0.5) * (1.0 - smoothstep(0.24, 0.32, vUv.y - 0.5));
            col += vec3(0.18) * shine;

            // clean sweet-spot boundary ticks
            float tickL = 1.0 - smoothstep(0.004, 0.011, abs(fx - bNear));
            float tickR = 1.0 - smoothstep(0.004, 0.011, abs(fx - bOver));
            col = mix(col, vec3(0.16, 0.32, 0.12), max(tickL, tickR) * 0.72);

            // crisp white-bordered pointer at current progress
            float ptr = 1.0 - smoothstep(0.012, 0.022, abs(fx - prog));
            col = mix(col, vec3(1.0, 0.99, 0.95), ptr * 0.92);

            gl_FragColor = vec4(col * uGain, 1.0);
          }`,
      }),
    );
    this.barMesh = new THREE.Mesh(quadGeo, this.barMat);
    this.barMesh.name = 'kitchen:gauge-bar';
    this.barMesh.frustumCulled = false;
    this.barMesh.renderOrder = 14;
    this.group.add(this.barMesh);

    // 2. Cheerful bouncing cartoon "翻炒!" speech pill above the gauge
    this.badgeMat = alphaBlend(
      new THREE.ShaderMaterial({
        uniforms: this.uBadge,
        side: THREE.DoubleSide,
        toneMapped: false,
        vertexShader: /* glsl */ `
          #include <common>
          #include <logdepthbuf_pars_vertex>
          uniform vec2 uSize;
          uniform float uOffsetY;
          uniform float uTilt;
          uniform vec2 uSquash;
          varying vec2 vUv;
          void main() {
            vUv = uv;
            vec2 lp = position.xy * uSize * uSquash;
            float c = cos(uTilt);
            float s = sin(uTilt);
            vec2 rp = vec2(lp.x * c - lp.y * s, lp.x * s + lp.y * c);
            vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
            mv.xy += rp + vec2(0.0, uOffsetY);
            gl_Position = projectionMatrix * mv;
            #include <logdepthbuf_vertex>
          }`,
        fragmentShader: /* glsl */ `
          #include <common>
          #include <logdepthbuf_pars_fragment>
          varying vec2 vUv;
          uniform sampler2D uMap;
          uniform float uGain;
          void main() {
            #include <logdepthbuf_fragment>
            vec4 tex = texture2D(uMap, vUv);
            if (tex.a < 0.04) discard;
            gl_FragColor = vec4(tex.rgb * uGain, tex.a);
          }`,
      }),
    );
    this.badgeMesh = new THREE.Mesh(quadGeo, this.badgeMat);
    this.badgeMesh.name = 'kitchen:stir-badge';
    this.badgeMesh.frustumCulled = false;
    this.badgeMesh.renderOrder = 15;
    this.badgeMesh.visible = false;
    this.group.add(this.badgeMesh);

    // 3. Rising cartoon golden sparkles when food enters the perfect (right) zone
    const count = 8;
    const pos = new Float32Array(count * 3);
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.sparkleMat = addLight(
      new THREE.PointsMaterial({
        size: 0.036,
        sizeAttenuation: true,
        color: 0xffe46b,
        toneMapped: false,
        map: starSpot(),
        alphaTest: 0.05,
      }),
    );
    this.sparkles = new THREE.Points(sg, this.sparkleMat);
    this.sparkles.name = 'kitchen:right-sparkles';
    this.sparkles.frustumCulled = false;
    this.sparkles.renderOrder = 15;
    this.sparkles.visible = false;
    this.group.add(this.sparkles);
  }

  set(done: number, bands: readonly number[], ask: boolean, right: boolean, way: Way, gain: number, t: number): void {
    this.uBar.uDone.value = Math.min(done, RING_MAX);
    this.uBar.uBands.value.set(bands[0], bands[1], bands[2], bands[3]);
    this.uBar.uGain.value = gain;
    this.uBar.uRight.value = right ? 1 : 0;
    this.uBar.uTime.value = t;

    // bouncing "翻炒!" / "搅一搅!" badge
    if (ask) {
      const label = way === 'boil' ? '搅一搅!' : '翻炒!';
      if (label !== this.badgeLabel) {
        this.badgeLabel = label;
        this.uBadge.uMap.value = stirBadgeTex(label);
      }
      this.badgeMesh.visible = !!this.uBadge.uMap.value;
      if (this.badgeMesh.visible) {
        const hop = Math.abs(Math.sin(t * 6.8));
        const sq = 1 - Math.exp(-hop * 4.5);
        this.uBadge.uOffsetY.value = 0.054 + hop * 0.028;
        this.uBadge.uTilt.value = Math.sin(t * 6.8) * 0.11;
        this.uBadge.uSquash.value.set(1.12 - 0.18 * sq, 0.88 + 0.18 * sq);
        this.uBadge.uGain.value = gain;
      }
    } else {
      this.badgeMesh.visible = false;
    }

    // rising golden sparkles in sweet spot
    this.sparkles.visible = right;
    if (right) {
      const a = this.sparkles.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < a.count; i++) {
        const age = ((t * 0.85 + i / a.count) % 1 + 1) % 1;
        const ang = i * 2.39996 + t * 0.8;
        const rad = 0.065 + 0.065 * Math.sin(age * Math.PI + i);
        a.setXYZ(i, Math.cos(ang) * rad, -0.07 + age * 0.17, Math.sin(ang) * rad);
      }
      a.needsUpdate = true;
      this.sparkleMat.opacity = Math.min(1, 0.9 * gain);
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    this.barMat.dispose();
    this.badgeMat.dispose();
    this.sparkles.geometry.dispose();
    this.sparkleMat.dispose();
  }
}

// ------------------------------------------------------------------ Wok-toss cartoon FX (rim flare, oil sparks, steam ring)

/** 0.22 s stylized Cel orange-gold rim flare leaping from the pan's far (-X) lip on wok-toss */
class WokFlare {
  readonly mesh: THREE.Mesh;
  private readonly mat: THREE.MeshBasicMaterial;
  private t = -1;

  constructor() {
    const tongues = 9;
    const pos: number[] = [];
    const col: number[] = [];
    for (let i = 0; i < tongues; i++) {
      // fan around the pan's far lip (-X: angle π ± 0.44π)
      const u = i / (tongues - 1) - 0.5;
      const a = Math.PI + u * Math.PI * 0.88;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const r0 = 0.108;
      const r1 = 0.148 + 0.022 * Math.cos(u * Math.PI);
      const h = 0.105 + 0.042 * Math.cos(u * Math.PI * 1.4);
      const w = 0.024;
      const bx = ca * r0;
      const bz = sa * r0;
      // outer orange-gold Cel flame lick
      pos.push(bx - sa * w, 0.036, bz + ca * w, bx + sa * w, 0.036, bz - ca * w, ca * r1, 0.04 + h, sa * r1);
      col.push(1.0, 0.88, 0.35, 1.0, 0.88, 0.35, 1.0, 0.32, 0.04);
      // bright creamy-yellow inner tongue
      const w2 = 0.013;
      const r2 = 0.126;
      pos.push(bx - sa * w2, 0.038, bz + ca * w2, bx + sa * w2, 0.038, bz - ca * w2, ca * r2, 0.04 + h * 0.58, sa * r2);
      col.push(1.0, 0.98, 0.82, 1.0, 0.98, 0.82, 1.0, 0.72, 0.14);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.mat = addLight(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false }));
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.name = 'kitchen:wok-flare';
    this.mesh.renderOrder = 12;
    this.mesh.visible = false;
  }

  fire(): void {
    this.t = 0;
  }

  update(dt: number, gain: number): void {
    if (this.t < 0) return;
    this.t += dt;
    const life = 0.22;
    if (this.t >= life) {
      this.t = -1;
      this.mesh.visible = false;
      return;
    }
    this.mesh.visible = true;
    const k = this.t / life;
    const env = k < 0.28 ? ease(k / 0.28) : 1 - ease((k - 0.28) / 0.72);
    this.mesh.scale.set(0.82 + 0.32 * env, 0.35 + 0.95 * env, 0.82 + 0.32 * env);
    this.mat.opacity = env * Math.min(1.4, gain);
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}

/** 14 bright cartoon golden oil sparks/droplets + fluffy expanding white steam ring on wok-toss */
class TossFX {
  readonly group = new THREE.Group();
  private readonly sparks: THREE.Points;
  private readonly sparkMat: THREE.PointsMaterial;
  private readonly steam: THREE.Points;
  private readonly steamMat: THREE.PointsMaterial;
  private readonly sparkDirs: number[] = [];
  private readonly steamAngles: number[] = [];
  private t = -1;

  constructor() {
    this.group.name = 'kitchen:toss-fx';
    const ns = 14;
    const sPos = new Float32Array(ns * 3);
    for (let i = 0; i < ns; i++) {
      const a = (Math.PI * 2 * i) / ns + 0.27 * ((i * 5) % 3);
      const spd = 0.28 + 0.18 * ((i * 7) % 5) / 4;
      this.sparkDirs.push(Math.cos(a) * spd, 0.55 + 0.42 * ((i * 3) % 4) / 3, Math.sin(a) * spd);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
    this.sparkMat = addLight(new THREE.PointsMaterial({ size: 0.028, sizeAttenuation: true, color: 0xffd242, toneMapped: false, map: spot(), alphaTest: 0.02 }));
    this.sparks = new THREE.Points(sg, this.sparkMat);
    this.sparks.frustumCulled = false;
    this.sparks.renderOrder = 13;
    this.group.add(this.sparks);

    const nr = 12;
    const rPos = new Float32Array(nr * 3);
    for (let i = 0; i < nr; i++) this.steamAngles.push((Math.PI * 2 * i) / nr);
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(rPos, 3));
    this.steamMat = alphaBlend(new THREE.PointsMaterial({ size: 0.075, sizeAttenuation: true, color: 0xfffcf5, toneMapped: false, map: spot(), alphaTest: 0.02 }));
    this.steam = new THREE.Points(rg, this.steamMat);
    this.steam.frustumCulled = false;
    this.steam.renderOrder = 11;
    this.group.add(this.steam);

    this.group.visible = false;
  }

  fire(): void {
    this.t = 0;
  }

  update(dt: number, gain: number): void {
    if (this.t < 0) return;
    this.t += dt;
    const life = 0.45;
    if (this.t >= life) {
      this.t = -1;
      this.group.visible = false;
      return;
    }
    this.group.visible = true;
    const sLife = 0.40;
    const sk = clamp01(this.t / sLife);
    this.sparks.visible = this.t < sLife;
    if (this.sparks.visible) {
      const a = this.sparks.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < a.count; i++) {
        const vx = this.sparkDirs[i * 3];
        const vy = this.sparkDirs[i * 3 + 1];
        const vz = this.sparkDirs[i * 3 + 2];
        const tt = this.t;
        a.setXYZ(i, vx * tt - 0.02 * sk, 0.03 + vy * tt - 1.55 * tt * tt, vz * tt);
      }
      a.needsUpdate = true;
      this.sparkMat.opacity = (1 - sk * sk) * Math.min(1.2, gain);
    }

    const rk = this.t / life;
    const ra = this.steam.geometry.getAttribute('position') as THREE.BufferAttribute;
    const rad = 0.088 + 0.105 * ease(rk);
    const y = 0.045 + 0.165 * Math.pow(rk, 0.72);
    for (let i = 0; i < ra.count; i++) {
      const ang = this.steamAngles[i] + rk * 0.4;
      ra.setXYZ(i, Math.cos(ang) * rad, y + 0.012 * Math.sin(i * 2.1 + rk * 6.0), Math.sin(ang) * rad);
    }
    ra.needsUpdate = true;
    this.steamMat.size = 0.058 + 0.068 * rk;
    this.steamMat.opacity = Math.sin(Math.min(1, rk * 1.4) * Math.PI * 0.5) * (1 - rk) * 0.62;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.sparks.geometry.dispose();
    this.sparkMat.dispose();
    this.steam.geometry.dispose();
    this.steamMat.dispose();
  }
}

// ------------------------------------------------------------------ burner flames & coils (strictly beneath pan bottom)

/** a ring of little blue flames at the burner ports (0.110 m): tips stay strictly < 0.119 m below pan bottom (0.121 m) */
class Flame {
  readonly mesh: THREE.Mesh;
  private readonly mat: THREE.MeshBasicMaterial;
  private level = 0;
  /** the flicker of the moment (the glow follows it) */
  flick = 1;

  constructor() {
    const n = 14;
    const pos: number[] = [];
    const col: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = (Math.PI * 2 * i) / n;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const r0 = 0.028;
      // tongue flares outward from burner port at y=0 (0.110 m world) to tip y=0.0072 (<= 0.1185 m < 0.121 m pan bottom!)
      const bx = ca * r0;
      const bz = sa * r0;
      const w = 0.007;
      pos.push(bx - sa * w, 0, bz + ca * w, bx + sa * w, 0, bz - ca * w, ca * 0.068, 0.0072, sa * 0.068);
      col.push(0.55, 0.9, 1.0, 0.55, 0.9, 1.0, 0.1, 0.24, 0.98);
      // bright inner cone
      const w2 = 0.0038;
      pos.push(bx - sa * w2, 0.0006, bz + ca * w2, bx + sa * w2, 0.0006, bz - ca * w2, ca * 0.044, 0.0042, sa * 0.044);
      col.push(0.85, 0.97, 1.0, 0.85, 0.97, 1.0, 0.35, 0.65, 1.0);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.mat = addLight(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false }));
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.name = 'kitchen:flame';
    this.mesh.renderOrder = 7;
    this.mesh.visible = false;
  }

  get lit(): number {
    return this.level;
  }

  /** covered: a vessel on the burner (tongues hug under pan bottom < 0.119 m; uncovered they stand taller) */
  set(fire: number, low: boolean, gain: number, t: number, dt: number, covered: boolean): void {
    this.level = approach(this.level, fire === 2 ? 1 : fire === 1 ? 0.55 : 0, dt, 9);
    this.mesh.visible = this.level > 0.03;
    this.flick = 0.88 + 0.12 * Math.sin(t * 31) * Math.sin(t * 17.3 + 1.3) + (low ? 0.24 * Math.sin(t * 6.1) * Math.sin(t * 2.7) : 0);
    if (!this.mesh.visible) return;
    const xz = (covered ? 1.0 : 0.66) * (0.78 + 0.22 * this.level);
    const sy = covered ? Math.min(1.06, this.level * Math.max(0.35, this.flick)) : this.level * Math.max(0.4, this.flick) * 2.6;
    this.mesh.scale.set(xz, sy, xz);
    this.mesh.rotation.y = t * 0.7;
    this.mat.color.setRGB(gain * (low ? 1.55 : 1.15), gain * (low ? 1.08 : 1.15), gain * (low ? 0.48 : 1.15));
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}

/** a hob's plate heating: its three rings glowing red, with no aggressive polygonOffset bleeding through pans */
class Coil {
  readonly mesh: THREE.Mesh;
  private readonly mat: THREE.MeshBasicMaterial;
  private level = 0;
  readonly flick = 1;

  constructor() {
    const pos: number[] = [];
    const idx: number[] = [];
    const seg = 40;
    for (const [r0, r1] of [
      [0.019, 0.031],
      [0.039, 0.051],
      [0.059, 0.071],
    ]) {
      const b = pos.length / 3;
      for (let i = 0; i <= seg; i++) {
        const a = (Math.PI * 2 * i) / seg;
        pos.push(Math.cos(a) * r0, 0, Math.sin(a) * r0, Math.cos(a) * r1, 0, Math.sin(a) * r1);
      }
      for (let i = 0; i < seg; i++) {
        const k = b + i * 2;
        idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    this.mat = addLight(new THREE.MeshBasicMaterial({ color: 0xff4a12, side: THREE.DoubleSide, toneMapped: false }));
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.name = 'kitchen:coil';
    this.mesh.renderOrder = 7;
    this.mesh.visible = false;
  }

  get lit(): number {
    return this.level;
  }

  set(fire: number, _low: boolean, gain: number, _t: number, dt: number): void {
    const want = fire === 2 ? 1 : fire === 1 ? 0.6 : 0;
    this.level = approach(this.level, want, dt, want > this.level ? 0.9 : 0.45);
    this.mesh.visible = this.level > 0.03;
    if (!this.mesh.visible) return;
    this.mat.opacity = Math.min(1, this.level * 1.4);
    this.mat.color.setRGB(1.6 * gain * this.level, 0.32 * gain * this.level * this.level, 0.06 * gain * this.level);
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}

/** a burst of sparks when a dish comes out: gold for a perfect one, pale for the rest, grey for a failure */
class Burst {
  readonly points: THREE.Points;
  private readonly mat: THREE.PointsMaterial;
  private t = -1;
  private readonly dirs: number[] = [];

  constructor() {
    const n = 30;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = (Math.PI * 2 * i) / n + 0.4 * (((i * 5) % 7) / 7);
      const r = 0.7 + 0.3 * (((i * 3) % 4) / 3);
      this.dirs.push(Math.cos(a) * r, 0.6 + 0.6 * ((i * 7) % 5) * 0.2, Math.sin(a) * r);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.mat = addLight(new THREE.PointsMaterial({ size: 0.02, sizeAttenuation: true, toneMapped: false, map: spot(), alphaTest: 0.01 }));
    this.points = new THREE.Points(g, this.mat);
    this.points.name = 'kitchen:burst';
    this.points.frustumCulled = false;
    this.points.renderOrder = 13;
    this.points.visible = false;
  }

  fire(kind: 'perfect' | 'good' | 'fail'): void {
    this.t = 0;
    this.mat.color.setHex(kind === 'perfect' ? 0xffd04a : kind === 'good' ? 0xfff4d8 : 0x8a8a8a);
    this.mat.size = kind === 'perfect' ? 0.07 : kind === 'good' ? 0.05 : 0.04;
  }

  update(dt: number, gain: number): void {
    if (this.t < 0) return;
    this.t += dt;
    const life = 1.1;
    if (this.t > life) {
      this.t = -1;
      this.points.visible = false;
      return;
    }
    this.points.visible = true;
    const k = this.t / life;
    const a = this.points.geometry.getAttribute('position') as THREE.BufferAttribute;
    const reach = 0.24 * (1 - (1 - k) * (1 - k));
    for (let i = 0; i < a.count; i++) a.setXYZ(i, this.dirs[i * 3] * reach, 0.05 + this.dirs[i * 3 + 1] * 0.3 * k - 0.16 * k * k, this.dirs[i * 3 + 2] * reach);
    a.needsUpdate = true;
    this.mat.opacity = (1 - k) * Math.min(1, gain);
  }

  dispose(): void {
    this.points.removeFromParent();
    this.points.geometry.dispose();
    this.mat.dispose();
  }
}

// ------------------------------------------------------------------ Cel-styled stove knob indicator dot

const dotRimGeo = new THREE.CircleGeometry(0.0082, 18).rotateY(Math.PI / 2);
const dotFillGeo = new THREE.CircleGeometry(0.0058, 18).rotateY(Math.PI / 2);
const dotRimMat = new THREE.MeshBasicMaterial({ color: 0x181512, toneMapped: false });

class KnobDot {
  readonly group = new THREE.Group();
  private readonly fillMat: THREE.MeshBasicMaterial;

  constructor() {
    this.group.name = 'kitchen:knob-dot';
    const rim = new THREE.Mesh(dotRimGeo, dotRimMat);
    this.fillMat = new THREE.MeshBasicMaterial({ color: KNOB_OFF, toneMapped: false });
    const fill = new THREE.Mesh(dotFillGeo, this.fillMat);
    fill.position.x = 0.0008;
    this.group.add(rim, fill);
  }

  set(fire: number): void {
    this.fillMat.color.setHex(fire === 2 ? KNOB_HIGH : fire === 1 ? KNOB_LOW : KNOB_OFF);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.fillMat.dispose();
  }
}

// ------------------------------------------------------------------ one thing's additions

class UnitView {
  readonly group = new THREE.Group();
  private own: THREE.Object3D | null = null;
  private cover: THREE.Object3D | null = null;
  private lever: THREE.Object3D | null = null;
  private knob: THREE.Object3D | null = null;
  private knobDot: KnobDot | null = null;
  private ownLid: THREE.Object3D | null = null;
  private knife: THREE.Object3D | null = null;
  private readonly knifeRest = new THREE.Vector3();
  private readonly lidRest = new THREE.Vector3();
  private lidR = 0.1;
  private vesselLidR = 0.1;
  private readonly mPot = new THREE.Vector3(0, 0.121, 0.068);
  private readonly mFlame = new THREE.Vector3(0, 0.110, 0.068);
  private readonly mCan = new THREE.Vector3(-0.012, 0.056, -0.122);
  private readonly mFood = new THREE.Vector3(0, 0.01, 0);
  // what is added
  private can: Model | null = null;
  private vessel: Model | null = null;
  private vesselKind = '';
  private base: Model | null = null;
  private baseKind = '';
  private vesselLid: THREE.Object3D | null = null;
  private readonly vesselLidRest = new THREE.Vector3();
  /** the vessel's own frame: on a stove, on the burner and turned; a vessel by itself, the thing's */
  private readonly holder = new THREE.Group();
  /** inner pivot for wok-toss pan tilt/offset so gauge & vapour stay steady on the burner frame */
  private readonly panPivot = new THREE.Group();
  private readonly contents: Contents;
  private gauge: CookGauge | null = null;
  private wokFlare: WokFlare | null = null;
  private tossFx: TossFX | null = null;
  private tossFxFired = false;
  private flame: Flame | Coil | null = null;
  private glow: Glow | null = null;
  private burst: Burst | null = null;
  private vapour: Vapour | null = null;
  private vapAmt = 0;
  private vapDark = 0;
  private vapSteam = 1;
  private boardFood: Model | null = null;
  private boardKey = '';
  // movements
  private swapT = -1;
  private swapOld = false;
  private swapPut = false;
  private leverUp = 0;
  private knobA = 0;
  private lidUp = 0;
  private touchT = 9;
  private stirT = 9;
  private addT = 9;
  private chopT = 9;
  private knifeAt = 0;
  private seen = { chopped: 0, stirred: 0, added: 0 };
  private said = 0;
  private readonly tossPose: TossPose = { dx: 0, dy: 0, rz: 0 };

  constructor(
    private readonly view: KitchenView,
    readonly unit: Unit,
  ) {
    this.group.name = `kitchen:${unit.key}`;
    this.group.add(this.holder);
    this.holder.add(this.panPivot);
    this.contents = new Contents(view.mats, `kitchen:${unit.key}:pot`);
    this.panPivot.add(this.contents.group);
    this.seen.chopped = unit.chopped;
    this.seen.stirred = unit.stirred;
    this.seen.added = unit.added;
  }

  /** standalone vessel subtree for Frame silhouette outline (prevents stove outline slicing through the pan) */
  get vesselObj(): THREE.Object3D | undefined {
    return this.vessel?.obj;
  }

  /** stove knob mover subtree for clean knob-only outline */
  get knobObj(): THREE.Object3D | undefined {
    return this.knob ?? undefined;
  }

  private resolve(): void {
    const obj = this.unit.loose.obj;
    const own = obj.children[0] ?? null;
    if (own === this.own) return;
    this.own = own;
    const sx = this.unit.burner > 0 ? '_B' : '';
    this.cover = obj.getObjectByName(`COVER${sx}`) ?? null;
    this.lever = obj.getObjectByName(`LEVER${sx}`) ?? null;
    this.knob = obj.getObjectByName(`KNOB_fire${sx}`) ?? null;
    if (this.knob) {
      this.knob.scale.setScalar(KNOB_SCALE);
      this.knobDot?.dispose();
      this.knobDot = new KnobDot();
      // flush Cel indicator dot cleanly on the flat vertical front panel beside the knob (below 0.070 top bevel on all stoves & hob)
      this.knobDot.group.position.set(0.1362, this.knob.position.y + 0.012, this.knob.position.z + 0.034);
      this.knob.parent?.add(this.knobDot.group);
    }
    this.ownLid = obj.getObjectByName('LID') ?? null;
    this.knife = obj.getObjectByName('P_knife') ?? null;
    if (this.ownLid) {
      this.lidRest.copy(this.ownLid.position);
      this.lidR = lidRadius(this.ownLid);
    }
    if (this.knife) this.knifeRest.copy(this.knife.position);
    const at = (name: string, into: THREE.Vector3): void => {
      const n = obj.getObjectByName(name);
      if (n) into.copy(n.position);
    };
    at(`M_pot${sx}`, this.mPot);
    at(`M_flame${sx}`, this.mFlame);
    at(`M_can${sx}`, this.mCan);
    at('M_food', this.mFood);
  }

  update(dt: number, t: number, gain: number, marked: boolean, ghosted: boolean): void {
    const u = this.unit;
    const l = u.loose;
    const it = u.item;
    const mats = this.view.mats;
    this.group.position.copy(l.obj.position);
    this.group.quaternion.copy(l.obj.quaternion);
    this.group.visible = !l.shut;
    this.resolve();
    // what just happened
    if (u.chopped !== this.seen.chopped) {
      this.seen.chopped = u.chopped;
      this.chopT = 0;
    }
    if (u.stirred !== this.seen.stirred) {
      this.seen.stirred = u.stirred;
      this.stirT = 0;
      this.tossFxFired = false;
      this.touchT = 0;
    }
    if (u.added !== this.seen.added) {
      this.seen.added = u.added;
      this.addT = 0;
      this.touchT = 0;
    }
    this.touchT += dt;
    this.stirT += dt;
    this.addT += dt;
    this.chopT += dt;

    if (u.kind === 'stove') this.stove(dt, t, gain);
    if (u.kind === 'board') this.board(dt);

    // the vessel: a stove's is a model set on its burner; a vessel by itself is the thing
    const v = vesselOf(it);
    let lid: THREE.Object3D | null = null;
    let lidRest = this.lidRest;
    let lidR = this.lidR;
    if (u.kind === 'stove') {
      if (v !== this.vesselKind) {
        this.vessel?.dispose();
        this.vessel = null;
        this.vesselLid = null;
        this.vesselKind = v ?? '';
        if (v) {
          const p = itemPaint(newItem(v));
          // use u.key (not l.uid) so kit_stove2's left & right burners never collide material owners!
          this.vessel = new Model(mats, `kitchen:${u.key}:vessel`, itemDef(v).model, p, (m) => {
            this.vesselLid = m.node('LID');
            if (this.vesselLid) {
              this.vesselLidRest.copy(this.vesselLid.position);
              this.vesselLidR = lidRadius(this.vesselLid);
            }
            const f = m.node('M_food');
            if (f) this.contents.group.position.copy(f.position);
          });
          this.panPivot.add(this.vessel.obj);
        }
      }
      // (the steamer on the pot of water it stands on)
      const under = underOf(it) ?? '';
      if (under !== this.baseKind) {
        this.base?.dispose();
        this.base = null;
        this.baseKind = under;
        if (under) {
          this.base = new Model(mats, `kitchen:${u.key}:base`, itemDef(under).model, itemPaint(newItem(under)), (m) => {
            const baseLid = m.node('LID');
            if (baseLid) baseLid.visible = false;
          });
          this.group.add(this.base.obj);
        }
      }
      if (this.base) {
        this.base.obj.position.copy(this.mPot);
        this.base.frame();
      }
      this.holder.position.copy(this.mPot);
      if (under) this.holder.position.y += STEAMER_LIFT;
      this.holder.rotation.y = v ? (kitOf(it).onYaw ?? ON_STOVE_YAW[v] ?? 0) : 0;
      lid = this.vesselLid;
      lidRest = this.vesselLidRest;
      lidR = this.vesselLidR;
    } else if (u.kind === 'vessel') {
      this.holder.position.set(0, 0, 0);
      this.holder.rotation.set(0, 0, 0);
      this.contents.group.position.copy(this.mFood);
      lid = this.ownLid;
    }

    if (u.kind === 'stove' || u.kind === 'vessel') {
      const way = v ? WAY_OF[v] : null;
      const pot = potOf(it);
      const bands = bandsOf(it);
      const done = pot?.done ?? 0;
      const lit = u.kind === 'stove' && fireOf(it) > 0;
      const baseY = u.kind === 'stove' ? (this.vessel?.node('M_food')?.position.y ?? 0.008) : this.mFood.y;
      this.contents.group.position.y = baseY;
      this.contents.set(way, pot?.items ?? null, done, bands, lit, t);
      this.contents.animate(way, lit, this.stirT, this.addT, t, this.seen.stirred, this.tossPose);

      // apply 4-phase big wok-toss motion to the pan (stove vessel pivot)
      if (u.kind === 'stove') {
        this.panPivot.position.set(this.tossPose.dx, this.tossPose.dy, 0);
        this.panPivot.rotation.set(0, 0, this.tossPose.rz);
        this.vessel?.frame();
      } else {
        this.panPivot.position.set(0, 0, 0);
        this.panPivot.rotation.set(0, 0, 0);
      }
      this.contents.frame();

      // Phase 3 wok-toss cartoon FX: Cel rim flare + golden oil sparks + fluffy white steam ring at launch (t >= 0.12 s)
      if (way === 'fry' && this.stirT >= 0.115 && this.stirT < 0.25 && !this.tossFxFired) {
        this.tossFxFired = true;
        if (lit) {
          if (!this.wokFlare) {
            this.wokFlare = new WokFlare();
            this.holder.add(this.wokFlare.mesh);
          }
          this.wokFlare.fire();
        }
        if (!this.tossFx) {
          this.tossFx = new TossFX();
          this.holder.add(this.tossFx.group);
        }
        this.tossFx.fire();
      }
      this.wokFlare?.update(dt, gain);
      this.tossFx?.update(dt, gain);

      // the lid lifted while one looks in, or puts something in
      const open = !!lid && !!way && (marked || ghosted || this.touchT < 1.4);
      this.lidUp = approach(this.lidUp, open ? 1 : 0, dt, 9);
      if (lid) {
        const a = 1.05 * this.lidUp;
        lid.position.set(lidRest.x - lidR * (1 - Math.cos(a)), lidRest.y + lidR * Math.sin(a), lidRest.z);
        lid.rotation.z = a;
      }

      // Option A: clean cartoon floating progress gauge +16 cm above vessel rim
      const heats = !!way && WAYS[way].heats;
      const showGauge = heats && !!pot && pot.items.length > 0 && !pot.out && (done > 0 || lit);
      if (showGauge && !this.gauge) {
        this.gauge = new CookGauge();
        this.holder.add(this.gauge.group);
      }
      if (this.gauge) {
        this.gauge.group.visible = showGauge;
        if (showGauge && v && way) {
          const rimY = VESSEL_RIM_Y[v] ?? 0.09;
          this.gauge.group.position.set(0, rimY + 0.16, 0);
          const ph = phaseOf(it);
          this.gauge.set(done, bands, asksStir(it), ph === 'right', way, gain, t);
        }
      }

      // steam off a pot of water; a frying pan's haze, greying as it goes over, black when it burns; dying down off the flame
      let want = 0;
      if (heats && pot && pot.items.length > 0 && !pot.out) {
        const ph = phaseOf(it);
        if (way === 'fry') {
          if (lit) {
            want = ph === 'raw' ? 0.12 : ph === 'cooking' ? 0.3 : ph === 'right' ? 0.42 : ph === 'over' ? 0.72 : 1;
            this.vapSteam = 0.3;
            this.vapDark = ph === 'over' ? 0.4 : ph === 'burnt' ? 1 : 0;
          }
        } else if (lit) {
          want = 0.15 + 0.85 * clamp01((done - 0.12) / 0.5);
          this.vapSteam = 1;
          this.vapDark = 0;
        }
      }
      const water = way !== 'fry';
      this.vapAmt = !v ? 0 : want > this.vapAmt ? Math.min(want, this.vapAmt + dt * 1.2) : Math.max(want, this.vapAmt - dt * (water ? 0.06 : 0.5));
      if (this.vapAmt > 0.02 && !this.vapour) {
        this.vapour = new Vapour();
        this.holder.add(this.vapour.mesh);
      }
      if (this.vapour) {
        this.vapour.mesh.position.set(0, baseY + 0.035, 0);
        this.vapour.set(this.vapAmt, this.vapDark, this.vapSteam, l.riding ? 0 : 1);
      }
      // a dish came out
      if (u.served) {
        if (!this.burst) {
          this.burst = new Burst();
          this.holder.add(this.burst.points);
        }
        this.burst.fire(u.served.fail ? 'fail' : u.served.perfect ? 'perfect' : 'good');
        u.served = null;
        this.touchT = 0;
      }
      this.burst?.update(dt, gain);
    }
  }

  private stove(dt: number, t: number, gain: number): void {
    const u = this.unit;
    const it = u.item;
    const mats = this.view.mats;
    const has = hasCanister(it);
    if (u.swap) {
      this.swapT = 0;
      this.swapOld = u.swap.old;
      this.swapPut = u.swap.put;
      this.said = 0;
      u.swap = null;
    }
    let cover = 0;
    let lever = has ? 0 : 1;
    let show = has;
    let out = 0;
    if (this.swapT >= 0) {
      const s = this.swapT;
      this.swapT += dt;
      const cue = (bit: number, at: number, name: string, g = 1): void => {
        if (s < at || this.said & bit) return;
        this.said |= bit;
        this.view.ctx.sound(name, g);
      };
      cue(1, 0, 'stove_cover_open');
      let a = 0.5;
      cover = ease(s / 0.3);
      lever = ease((s - 0.3) / 0.2);
      cue(2, 0.3, 'lever', 0.5);
      show = false;
      if (this.swapOld) {
        cue(4, a, 'canister_out');
        if (s < a + 0.45) {
          show = true;
          out = ease((s - a) / 0.45);
        }
        a += 0.45;
      }
      if (this.swapPut) {
        cue(8, a + 0.25, 'canister_in');
        if (s >= a) {
          show = true;
          out = 1 - ease((s - a) / 0.5);
        }
        a += 0.5;
        lever = Math.min(lever, 1 - ease((s - a) / 0.2));
        cue(16, a, 'latch', 0.8);
        a += 0.2;
      }
      cover = Math.min(cover, 1 - ease((s - a) / 0.3));
      if (s >= a + 0.3) {
        cue(32, a + 0.3, 'stove_cover_close');
        this.swapT = -1;
      }
    }
    this.leverUp = approach(this.leverUp, lever, dt, 22);
    if (this.cover) this.cover.rotation.z = cover * 1.75;
    if (this.lever) this.lever.rotation.z = -0.35 + 1.1 * this.leverUp;
    const fire = fireOf(it);
    this.knobA = approach(this.knobA, fire === 2 ? -2.0 : fire === 1 ? -1.0 : 0, dt, 14);
    if (this.knob) this.knob.rotation.x = this.knobA;
    this.knobDot?.set(fire);
    // the canister lying in the bay, its valve to the front
    if (show && !this.can) {
      this.can = new Model(mats, `kitchen:${u.key}:can`, itemDef(GAS).model, itemPaint(newItem(GAS)));
      this.group.add(this.can.obj);
    }
    if (this.can) {
      this.can.obj.visible = show;
      if (show) {
        this.can.obj.position.set(this.mCan.x - 0.095 - 0.02 * out, this.mCan.y + 0.15 * out, this.mCan.z);
        this.can.obj.rotation.z = -Math.PI / 2 + 0.6 * out;
        this.can.frame();
      }
    }
    // the flame / electric coil: placed at exact nozzle/element height strictly below pan bottom (0.121 m)
    const hob = electric(it);
    if (fire && !this.flame) {
      this.flame = hob ? new Coil() : new Flame();
      this.group.add(this.flame.mesh);
    }
    if (this.flame) {
      const low = hob || gasOf(it) < GAS_LOW;
      this.flame.mesh.position.set(this.mFlame.x, this.mFlame.y, this.mFlame.z);
      this.flame.set(fire, low, gain, t, dt, !!vesselOf(it));
      // horizontal burner glow disc flat on pressed tray at y = 0.096 m (2.5 cm below pan bottom!)
      if (!this.glow) {
        this.glow = new Glow();
        this.group.add(this.glow.halo, this.glow.pool);
      }
      this.glow.halo.position.set(this.mFlame.x, hob ? this.mFlame.y - 0.001 : 0.096, this.mFlame.z);
      this.glow.halo.scale.setScalar(0.26);
      this.glow.pool.position.set(this.mFlame.x, 0.003, this.mFlame.z);
      this.glow.pool.scale.setScalar(1.0);
      this.glow.set(this.flame.lit * (hob ? 0.45 : 1), globals.uWeather.value.w, this.view.exposure, low, this.flame.flick);
    }
  }

  private board(dt: number): void {
    const u = this.unit;
    const f = kitOf(u.item).food;
    const key = f ? `${f.id}${f.cut ? '*' : ''}` : '';
    if (key !== this.boardKey) {
      this.boardKey = key;
      this.boardFood?.dispose();
      this.boardFood = null;
      if (f) {
        const pl = portionLook(f);
        this.boardFood = new Model(this.view.mats, `kitchen:${u.key}:food`, pl.model, { paint: pl.paint, paint2: pl.paint2, matte: FOOD_GLOSS });
        this.group.add(this.boardFood.obj);
      }
    }
    const stroke = this.chopT < 0.26 ? Math.sin((this.chopT / 0.26) * Math.PI) : 0;
    if (this.boardFood) {
      this.boardFood.obj.position.copy(this.mFood);
      this.boardFood.obj.scale.set(1 + 0.08 * stroke, 1 - 0.14 * stroke, 1 + 0.08 * stroke);
      this.boardFood.frame();
    }
    const work = !!f && !f.cut;
    this.knifeAt = approach(this.knifeAt, work || this.chopT < 0.4 ? 1 : 0, dt, 11);
    if (this.knife) {
      const k = this.knifeAt;
      const r = this.knifeRest;
      this.knife.position.set(r.x + (this.mFood.x + 0.03 - r.x) * k, r.y + (0.021 + 0.075 - 0.07 * stroke) * k, r.z + (this.mFood.z - r.z) * k);
      this.knife.rotation.x = (Math.PI / 2) * k;
    }
  }

  /** where the thing in the hands would go on this, in this thing's own frame */
  place(slot: GhostAt['slot'], obj: THREE.Object3D, item: string): void {
    const u = this.unit;
    obj.rotation.set(0, 0, 0);
    obj.scale.setScalar(1);
    if (slot === 'can') {
      obj.position.set(this.mCan.x - 0.095, this.mCan.y, this.mCan.z);
      obj.rotation.z = -Math.PI / 2;
    } else if (slot === 'pot') {
      obj.position.copy(this.mPot);
      obj.rotation.y = ON_STOVE_YAW[item] ?? 0;
    } else if (u.kind === 'board') obj.position.copy(this.mFood);
    else {
      const v = vesselOf(u.item);
      const room = v ? ROOM[WAY_OF[v]] : ROOM.fry;
      const c = this.contents.group;
      obj.position.copy(c.position).applyQuaternion(this.holder.quaternion).add(this.holder.position);
      obj.position.y += 0.05 + room.liquid;
      obj.scale.setScalar(Math.min(1, (room.cell || 0.08) / Math.max(0.02, this.view.sizeOf(item))));
    }
  }

  dispose(): void {
    if (this.cover) this.cover.rotation.z = 0;
    if (this.knob) this.knob.rotation.x = 0;
    if (this.lever) this.lever.rotation.z = 0;
    if (this.ownLid) {
      this.ownLid.position.copy(this.lidRest);
      this.ownLid.rotation.z = 0;
    }
    if (this.knife) {
      this.knife.position.copy(this.knifeRest);
      this.knife.rotation.x = 0;
    }
    this.knobDot?.dispose();
    this.can?.dispose();
    this.vessel?.dispose();
    this.base?.dispose();
    this.boardFood?.dispose();
    this.contents.dispose();
    this.gauge?.dispose();
    this.wokFlare?.dispose();
    this.tossFx?.dispose();
    this.flame?.dispose();
    this.glow?.dispose();
    this.burst?.dispose();
    this.vapour?.dispose();
    this.group.removeFromParent();
  }
}

// ------------------------------------------------------------------ the whole of it

interface GhostObj {
  obj: THREE.Group;
  model: THREE.Object3D | null;
  focused: boolean;
  kind: 'empty' | 'replace';
}

export class KitchenView {
  readonly root = new THREE.Group();
  readonly mats: CarMaterials;
  private readonly views = new Map<Unit, UnitView>();
  private readonly ghosts = new Map<string, GhostObj>();
  private readonly keep = new Set<string>();
  private readonly sizes = new Map<string, number>();
  private readonly v3 = new THREE.Vector3();
  private readonly heldPose: TossPose = { dx: 0, dy: 0, rz: 0 };
  private t = 0;
  private heldPot: Contents | null = null;
  private heldHung = false;

  constructor(
    readonly ctx: GameContext,
    private readonly sys: Kitchen,
  ) {
    this.root.name = 'kitchen';
    this.mats = ctx.loose.mats;
    ctx.loose.root.add(this.root);
  }

  /**
   * Outline only the specific target piece: aiming at a pan/pot on a stove outlines ONLY vessel.obj so the stove's
   * white silhouette never slices through the pan; aiming at the knob outlines ONLY the knob.
   */
  outlineOf(d: KitDevice): THREE.Object3D | undefined {
    const uv = this.views.get(d.unit);
    if (!uv) return undefined;
    if (d.part === 'top' && vesselOf(d.unit.item)) return uv.vesselObj;
    if (d.part === 'knob') return uv.knobObj;
    return undefined;
  }

  /** how big an item's model is across (m; a guess until its file is in) */
  sizeOf(item: string): number {
    const model = itemDef(item).model;
    const s = this.sizes.get(model);
    if (s !== undefined) return s;
    this.sizes.set(model, 0.1);
    void itemGlb(model).then((m) => {
      if (!m) return;
      m.box.getSize(this.v3);
      this.sizes.set(model, Math.max(this.v3.x, this.v3.z, this.v3.y));
    });
    return 0.1;
  }

  exposure = 1;

  update(dt: number): void {
    const ctx = this.ctx;
    this.t += dt;
    this.exposure = ctx.core.exposure ?? 1;
    const gain = 1 / Math.max(0.05, this.exposure);
    const target = ctx.player.target;
    const on = target?.kind === 'device' && target.device instanceof KitDevice ? target.device.unit : null;
    const list = this.sys.list;
    for (const [u, v] of this.views) {
      if (list.includes(u)) continue;
      v.dispose();
      this.views.delete(u);
    }
    const gs = this.sys.ghosts;
    for (let i = 0; i < list.length; i++) {
      const u = list[i];
      let v = this.views.get(u);
      if (!v) {
        v = new UnitView(this, u);
        this.views.set(u, v);
        this.root.add(v.group);
      }
      let ghosted = false;
      for (let k = 0; k < gs.length; k++) if (gs[k].unit === u && gs[k].slot === 'food') ghosted = true;
      v.update(dt, this.t, gain, on === u, ghosted);
    }
    this.drawGhosts(gs);
    this.heldContents();
  }

  /** a vessel with food in it in the hands: its food with it, where it sits in the vessel (its M_food) */
  private heldContents(): void {
    const ctx = this.ctx;
    const h = ctx.seated ? null : ctx.player.held;
    const v = h?.kind === 'item' ? vesselOf(h.item) : null;
    const pot = v && h?.kind === 'item' ? potOf(h.item) : undefined;
    const model = ctx.heldThing.model;
    if (h?.kind === 'item' && v && pot && pot.items.length && model) {
      const c = (this.heldPot ??= new Contents(this.mats, 'kitchen:held:pot'));
      if (!this.heldHung || c.group.parent !== model) {
        const at = model.getObjectByName('M_food');
        c.group.position.copy(at ? at.position : this.v3.set(0, 0.006, 0));
        ctx.heldThing.hang(c.group);
        this.heldHung = true;
      }
      c.set(WAY_OF[v], pot.items, pot.done ?? 0, bandsOf(h.item), false, this.t);
      c.animate(WAY_OF[v], false, 9, 9, this.t, 0, this.heldPose);
      c.frame();
    } else if (this.heldHung && this.heldPot) {
      ctx.heldThing.hang(null);
      this.heldHung = false;
      this.heldPot.set(null, null, 0, [], false, this.t);
    }
  }

  private drawGhosts(list: readonly GhostAt[]): void {
    this.keep.clear();
    for (let i = 0; i < list.length; i++) {
      const g = list[i];
      const key = `${g.unit ? g.unit.key : 'world'}:${g.slot}:${g.item}`;
      this.keep.add(key);
      let o = this.ghosts.get(key);
      const kind: GhostObj['kind'] = g.slot === 'can' && g.unit && hasCanister(g.unit.item) ? 'replace' : 'empty';
      if (!o) {
        const made: GhostObj = { obj: new THREE.Group(), model: null, focused: g.focused, kind };
        made.obj.name = `kitchen:ghost:${key}`;
        o = made;
        this.ghosts.set(key, made);
        void itemGlb(itemDef(g.item).model).then((m) => {
          if (!m || this.ghosts.get(key) !== made) return;
          const c = cloneModel(m);
          // disable xray pass so cooking placement ghosts never bleed through pan/stove walls
          applyGhost(c, made.kind, made.focused, false);
          made.model = c;
          made.obj.add(c);
        });
      }
      if (o.model && (o.focused !== g.focused || o.kind !== kind)) applyGhost(o.model, kind, g.focused, false);
      o.focused = g.focused;
      o.kind = kind;
      const uv = g.unit ? this.views.get(g.unit) : null;
      if (uv) {
        if (o.obj.parent !== uv.group) uv.group.add(o.obj);
        uv.place(g.slot, o.obj, g.item);
      } else if (g.at) {
        if (o.obj.parent !== this.root) this.root.add(o.obj);
        o.obj.position.set(g.at.x, g.at.y, g.at.z);
        o.obj.rotation.set(0, -g.at.yaw, 0);
        o.obj.scale.setScalar(1);
      }
    }
    for (const [key, o] of this.ghosts) {
      if (this.keep.has(key)) continue;
      o.obj.removeFromParent();
      this.ghosts.delete(key);
    }
  }

  dispose(): void {
    for (const v of this.views.values()) v.dispose();
    this.views.clear();
    if (this.heldHung) this.ctx.heldThing.hang(null);
    this.heldPot?.dispose();
    this.heldPot = null;
    for (const o of this.ghosts.values()) o.obj.removeFromParent();
    this.ghosts.clear();
    this.root.removeFromParent();
  }
}

/** Lazy kitchen cooking shaders (oil, liquid, gauge, badge, flare, flames, coils, sparks, steam, vapour) for startup PSO precompilation. */
export function kitchenWarmMaterials(mats: CarMaterials): {
  meshes: Array<{ material: THREE.Material; geometry: THREE.BufferGeometry }>;
  points: THREE.PointsMaterial[];
  instanced: Array<{ material: THREE.ShaderMaterial; geometry: THREE.BufferGeometry }>;
  geometries: THREE.BufferGeometry[];
} {
  const contents = new Contents(mats, 'warm');
  const gauge = new CookGauge();
  const flare = new WokFlare();
  const toss = new TossFX();
  const flame = new Flame();
  const coil = new Coil();
  const burst = new Burst();
  const knobDot = new KnobDot();
  const glow = new Glow();
  const vapour = new Vapour(4);
  const sharedGeos = new Set<THREE.BufferGeometry>([quadGeo, dotRimGeo, dotFillGeo]);
  const sharedMats = new Set<THREE.Material>([dotRimMat]);
  const meshes: Array<{ material: THREE.Material; geometry: THREE.BufferGeometry }> = [];
  const points: THREE.PointsMaterial[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  for (const g of [contents.group, gauge.group, flare.mesh, toss.group, flame.mesh, coil.mesh, burst.points, knobDot.group, glow.halo, glow.pool] as THREE.Object3D[]) {
    g.traverse((o: THREE.Object3D) => {
      if (o instanceof THREE.Points) {
        if (o.geometry && !sharedGeos.has(o.geometry)) geometries.push(o.geometry);
        if (o.material instanceof THREE.PointsMaterial) points.push(o.material);
      } else if (o instanceof THREE.Mesh) {
        if (o.geometry && !sharedGeos.has(o.geometry)) geometries.push(o.geometry);
        const m = o.material;
        if (m instanceof THREE.Material && o.geometry && !sharedMats.has(m)) {
          meshes.push({ material: m, geometry: o.geometry });
        }
      }
    });
  }
  return {
    meshes,
    points,
    instanced: [{ material: vapour.mesh.material as THREE.ShaderMaterial, geometry: vapour.mesh.geometry }],
    geometries,
  };
}
