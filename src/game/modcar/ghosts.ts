/**
 * Ghosts (docs/MODCAR.md §5.2): while a part is in the hands, every mount within reach that takes it
 * shows the part as a hologram where it would go (render/carMaterials.ts ghostMaterial: cyan-white,
 * rim-lit, scanlines, breathing); a mount that already has a part shows it fainter ("replace"), a
 * vehicle that is moving shows orange-red ("blocked"); the one the mark is on glows brighter.
 * Placement follows the part's: mirrored on right-hand mounts, stretched on stretch mounts.
 */
import * as THREE from 'three';
import { partDef } from '../../core/modcar/parts';
import type { MountDef } from '../../core/modcar/types';
import { applyGhost, type GhostKind } from '../render/carMaterials';
import { cloneModel, partModel, stretchFit } from './assets';

export type { GhostKind };

interface Ghost {
  key: string;
  obj: THREE.Group;
  kind: GhostKind;
  /** half axle spacing for paired axle parts (brakes / suspension), undefined when single */
  pair?: number;
  /** the model is in (it loads on first use) */
  model: THREE.Object3D | null;
  /** drawn as the one aimed at */
  focused: boolean;
}

/** Hysteresis window (s) before the dim replaceable-slot highlight switches to a newly nearer occupied slot (B3). */
export const REPLACE_HYSTERESIS_S = 0.15;

export interface GhostSpec {
  /** where it hangs: a mount's scene node (CarView.mountNode) or a loose rim's object */
  node: THREE.Object3D;
  mount: MountDef | null;
  partId: string;
  /** the model's variant (a tyre's rim: <tyre>@<rim>.glb) */
  variant?: string;
  kind: GhostKind;
  /** a key that stays the same while the ghost should stay */
  key: string;
  /** the ghost's own shape, in place of the part's model (a panel: the frame's own skin) */
  make?: () => THREE.Object3D;
}

/** an axle's part's ghost: at both ends of its axle, the right one mirrored */
function pairOf(c: THREE.Object3D, pair: number): THREE.Group {
  const g = new THREE.Group();
  const r = c.clone(true);
  c.position.z -= pair;
  r.position.z += pair;
  r.scale.z *= -1;
  g.add(c, r);
  return g;
}

const ORIGIN_VEC = new THREE.Vector3(0, 0, 0);

export class GhostLayer {
  private ghosts = new Map<string, Ghost>();
  selected = '';
  /** the one ghost drawn (docs/V3/plan/hands.md §三: only one at a time); '': none */
  only = '';
  /** B3: dim replaceable-slot fallback key shown when no empty matching slot exists nearby ('' when none) */
  private fallbackKey = '';
  private pendingFallbackKey = '';
  private pendingFallbackT = 0;
  /** true once `fallbackKey` was acquired using a calibrated viewer position (or explicit aim); allows instant re-snap on first real viewer pos */
  private fallbackCalibrated = false;
  /** latest viewer eye position in render space (updated via setViewer / update / castShown / cast) */
  private readonly viewerPos = new THREE.Vector3();
  private hasViewerPos = false;

  /** the currently active dim replaceable-slot fallback key ('' when empty slots exist or none nearby) */
  get fallback(): string {
    return this.fallbackKey;
  }

  /** update viewer reference point in render space for nearest occupied-slot selection */
  setViewer(pos: THREE.Vector3): void {
    this.viewerPos.copy(pos);
    this.hasViewerPos = true;
  }

  /** the ghost a ray (render space) meets first, by its own meshes, drawn or not, within far */
  cast(origin: THREE.Vector3, dir: THREE.Vector3, far: number): { key: string; dist: number } | null {
    this.viewerPos.copy(origin);
    this.hasViewerPos = true;
    let best: { key: string; dist: number } | null = null;
    const rc = this.rc;
    rc.set(origin, dir);
    rc.far = far;
    for (const [key, g] of this.ghosts) {
      if (!g.model) continue;
      g.model.updateWorldMatrix(true, true);
      const meshes: THREE.Object3D[] = [];
      g.model.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh && !mesh.userData.ghostDepth && !mesh.userData.ghostXray) meshes.push(mesh);
      });
      const h = rc.intersectObjects(meshes, false)[0];
      if (h && (!best || h.distance < best.dist)) best = { key, dist: h.distance };
    }
    return best;
  }

  private readonly rc = new THREE.Raycaster();

  /** test one object's expanded box against `this.ray` */
  private hitBox(obj: THREE.Object3D, origin: THREE.Vector3, far: number, pad: number): { dist: number; mid: number } | null {
    const box = this.box.setFromObject(obj, true);
    if (box.isEmpty()) return null;
    box.expandByScalar(pad);
    const at = this.ray.intersectBox(box, this.hit);
    if (!at) return null;
    const dist = at.distanceTo(origin);
    if (dist > far) return null;
    const mid = box.getCenter(this.hit).sub(origin).dot(this.ray.direction);
    return { dist, mid };
  }

  /**
   * The nearest visible ghost met by its box grown by `pad` (m): every compatible empty slot within 15 m is shown at
   * once (as in Nomad Drive), so any shown hologram can be aimed at directly without waiting for a single-ghost lock.
   * Paired axle ghosts (brakes / suspension) test their left and right ends individually so aiming at either wheel
   * hits cleanly without creating a giant car-spanning box across the centerline.
   */
  castShown(origin: THREE.Vector3, dir: THREE.Vector3, far: number, pad: number): { key: string; dist: number; mid: number } | null {
    this.viewerPos.copy(origin);
    this.hasViewerPos = true;
    let best: { key: string; dist: number; mid: number } | null = null;
    const ray = this.ray.set(origin, dir);
    for (const g of this.ghosts.values()) {
      if (!g.obj.visible || !g.model) continue;
      g.obj.updateWorldMatrix(true, true);
      if (g.pair !== undefined && g.model.children.length === 2) {
        for (let i = 0; i < 2; i++) {
          const h = this.hitBox(g.model.children[i], origin, far, pad);
          if (h && (!best || h.dist < best.dist)) best = { key: g.key, dist: h.dist, mid: h.mid };
        }
      } else {
        const h = this.hitBox(g.model, origin, far, pad);
        if (h && (!best || h.dist < best.dist)) best = { key: g.key, dist: h.dist, mid: h.mid };
      }
    }
    void ray;
    return best;
  }

  private readonly box = new THREE.Box3();
  private readonly ray = new THREE.Ray();
  private readonly hit = new THREE.Vector3();
  private readonly probeA = new THREE.Vector3();
  private readonly probeB = new THREE.Vector3();

  /** squared distance in render space from `viewer` to ghost `g` (min of both ends for paired axle slots) */
  private distSqTo(g: Ghost, viewer: THREE.Vector3): number {
    g.obj.updateWorldMatrix(true, false);
    if (g.pair !== undefined) {
      this.probeA.set(0, 0, -g.pair).applyMatrix4(g.obj.matrixWorld);
      this.probeB.set(0, 0, g.pair).applyMatrix4(g.obj.matrixWorld);
      return Math.min(this.probeA.distanceToSquared(viewer), this.probeB.distanceToSquared(viewer));
    }
    g.obj.getWorldPosition(this.probeA);
    return this.probeA.distanceToSquared(viewer);
  }

  private clearFallback(): void {
    this.fallbackKey = '';
    this.pendingFallbackKey = '';
    this.pendingFallbackT = 0;
    this.fallbackCalibrated = false;
  }

  private isVisible(k: string, g: Ghost): boolean {
    return (
      g.kind === 'empty' ||
      k === this.selected ||
      (this.only !== '' && k === this.only) ||
      (this.only === '' && k === this.fallbackKey)
    );
  }

  /** show exactly these ghosts (others go away) */
  show(list: GhostSpec[]): void {
    const keep = new Set(list.map((g) => g.key));
    for (const [k, g] of this.ghosts) {
      if (keep.has(k)) continue;
      g.obj.removeFromParent();
      this.ghosts.delete(k);
    }
    if (list.length === 0) {
      this.clearFallback();
      this.hasViewerPos = false;
      return;
    }
    if (this.fallbackKey !== '' && !keep.has(this.fallbackKey)) {
      this.fallbackKey = '';
      this.fallbackCalibrated = false;
    }
    if (this.pendingFallbackKey !== '' && !keep.has(this.pendingFallbackKey)) {
      this.pendingFallbackKey = '';
      this.pendingFallbackT = 0;
    }
    for (const s of list) {
      const was = this.ghosts.get(s.key);
      if (was) {
        // a vehicle that starts or stops moving turns its ghosts blocked and back
        if (was.kind !== s.kind) {
          was.kind = s.kind;
          if (was.model) applyGhost(was.model, was.kind, was.focused);
        }
        was.pair = s.mount?.pair;
        continue;
      }
      const obj = new THREE.Group();
      obj.name = `ghost:${s.key}`;
      const g: Ghost = { key: s.key, obj, kind: s.kind, pair: s.mount?.pair, model: null, focused: false };
      obj.visible = this.isVisible(s.key, g);
      s.node.add(obj);
      this.ghosts.set(s.key, g);
      if (s.make) {
        const c = s.make();
        g.focused = s.key === this.selected;
        applyGhost(c, g.kind, g.focused);
        g.model = c;
        obj.add(c);
        continue;
      }
      const def = partDef(s.partId);
      void partModel(s.partId, s.variant ?? '').then((model) => {
        if (this.ghosts.get(s.key) !== g) return;
        let c: THREE.Object3D = cloneModel(model);
        const m = s.mount;
        if (m && m.side > 0) c.scale.z = -1;
        // (placed as the part itself would be)
        if (def.stretch && m?.fit) {
          const st = stretchFit(model, m.fit);
          c.scale.multiply(st.scale);
          c.position.add(st.shift.multiply(new THREE.Vector3(1, 1, Math.sign(c.scale.z))));
        }
        if (m?.pair !== undefined) c = pairOf(c, m.pair);
        g.focused = s.key === this.selected;
        applyGhost(c, g.kind, g.focused);
        g.model = c;
        obj.add(c);
      });
    }
  }

  clear(): void {
    this.show([]);
  }

  /** the middle of the first ghost whose key starts so (render space), drawn or not; null: none in yet */
  centerOf(prefix: string): THREE.Vector3 | null {
    for (const [k, g] of this.ghosts) {
      if (!k.startsWith(prefix) || !g.model) continue;
      const b = new THREE.Box3().setFromObject(g.obj, true);
      if (!b.isEmpty()) return b.getCenter(new THREE.Vector3());
    }
    return null;
  }

  /** world pose of a ghost node by key (for R-placement magnetic slot snapping) */
  poseOf(key: string, pos: THREE.Vector3, quat: THREE.Quaternion): boolean {
    const g = this.ghosts.get(key);
    if (!g) return false;
    g.obj.updateWorldMatrix(true, false);
    g.obj.getWorldPosition(pos);
    g.obj.getWorldQuaternion(quat);
    return true;
  }

  /** count of currently visible ghosts (telemetry/tests) */
  get visibleCount(): number {
    let n = 0;
    for (const g of this.ghosts.values()) if (g.obj.visible) n++;
    return n;
  }

  /**
   * Step ghost visibility and focus state.
   * Keeps all `'empty'` slots lit simultaneously; when NO `'empty'` slot exists in `this.ghosts` (and `this.only === ''`),
   * selects the nearest occupied (`'replace'` / `'blocked'`) slot as a dim fallback highlight with `REPLACE_HYSTERESIS_S`
   * (0.15 s) anti-flicker hysteresis.
   */
  update(dt: number, viewer?: THREE.Vector3): void {
    if (viewer) {
      this.viewerPos.copy(viewer);
      this.hasViewerPos = true;
    }
    const stepDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    let hasEmpty = false;
    for (const g of this.ghosts.values()) {
      if (g.kind === 'empty') {
        hasEmpty = true;
        break;
      }
    }
    if (hasEmpty || this.only !== '' || this.ghosts.size === 0) {
      this.clearFallback();
    } else if (this.selected !== '' && this.ghosts.has(this.selected)) {
      this.fallbackKey = this.selected;
      this.fallbackCalibrated = true;
      this.pendingFallbackKey = '';
      this.pendingFallbackT = 0;
    } else {
      const eye = this.hasViewerPos ? this.viewerPos : ORIGIN_VEC;
      let nearestKey = '';
      let nearestD2 = Infinity;
      for (const [k, g] of this.ghosts) {
        if (g.kind !== 'replace' && g.kind !== 'blocked') continue;
        const d2 = this.distSqTo(g, eye);
        if (d2 < nearestD2) {
          nearestD2 = d2;
          nearestKey = k;
        }
      }
      if (nearestKey === '') {
        this.clearFallback();
      } else if (
        this.fallbackKey === '' ||
        !this.ghosts.has(this.fallbackKey) ||
        (this.hasViewerPos && !this.fallbackCalibrated)
      ) {
        // Immediate acquisition when no fallback is currently shown, prior slot vanished, or first calibrated viewer pos arrives
        this.fallbackKey = nearestKey;
        this.fallbackCalibrated = this.hasViewerPos;
        this.pendingFallbackKey = '';
        this.pendingFallbackT = 0;
      } else if (nearestKey === this.fallbackKey) {
        this.pendingFallbackKey = '';
        this.pendingFallbackT = 0;
      } else {
        if (nearestKey === this.pendingFallbackKey) {
          this.pendingFallbackT += stepDt;
        } else {
          this.pendingFallbackKey = nearestKey;
          this.pendingFallbackT = stepDt;
        }
        if (this.pendingFallbackT >= REPLACE_HYSTERESIS_S - 1e-9) {
          this.fallbackKey = nearestKey;
          this.fallbackCalibrated = this.hasViewerPos;
          this.pendingFallbackKey = '';
          this.pendingFallbackT = 0;
        }
      }
    }
    for (const [k, g] of this.ghosts) {
      g.obj.visible = this.isVisible(k, g);
      const focused = k === this.selected;
      if (focused === g.focused || !g.model) continue;
      g.focused = focused;
      applyGhost(g.model, g.kind, focused);
    }
  }
}
