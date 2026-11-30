/**
 * Seamless 3D Menu & Character Creator Camera Controller (Phase 4):
 *  - 'title'    : Cinematic angled garage framing showing Sugar Cube sedan + live 3D heroine
 *                 on the right 2/3, leaving the left 1/3 calm for the minimalist vertical title menu
 *  - 'creator'  : Smooth damped fly-in to sunlit garage showcase bay with 360° drag orbit,
 *                 scroll zoom, and 4 instant presets ('full' | 'bust' | 'helmet' | 'back')
 *                 offset slightly left-of-center so the right customization panel never overlaps her
 *  - 'entering' : 0.6s cubic ease-in-out directly into first-person gameplay eye (zero reload)
 *  - 'off'      : Inactive (zero overhead during gameplay)
 */
import * as THREE from 'three';

export type MenuCamMode = 'off' | 'title' | 'creator' | 'entering';
export type CreatorCamPreset = 'full' | 'bust' | 'helmet' | 'back';

/** Sunlit open garage showcase bay in front of the Sugar Cube sedan — 360° clear of drums, shelves & car. */
export const GARAGE_SHOWCASE = {
  x: 4.35,
  y: 0,
  z: 0.15,
  yaw: 0.58,
} as const;

interface OrbitState {
  yaw: number;
  pitch: number;
  dist: number;
  targetH: number;
  sideShift: number;
}

const PRESETS: Record<CreatorCamPreset, OrbitState> = {
  full: { yaw: 0.06, pitch: 0.05, dist: 2.38, targetH: 0.88, sideShift: 0.34 },
  bust: { yaw: 0.14, pitch: 0.04, dist: 1.32, targetH: 1.24, sideShift: 0.22 },
  helmet: { yaw: 0.24, pitch: 0.08, dist: 0.86, targetH: 1.46, sideShift: 0.14 },
  back: { yaw: Math.PI - 0.24, pitch: 0.09, dist: 2.02, targetH: 0.96, sideShift: 0.30 },
};

const MIN_DIST = 0.78;
const MAX_DIST = 3.35;
const MIN_PITCH = -0.22;
const MAX_PITCH = 0.42;
const ENTER_DURATION_S = 0.6;

export class MenuCamera {
  mode: MenuCamMode = 'off';
  preset: CreatorCamPreset = 'full';

  /** World-space showcase anchor (default GARAGE_SHOWCASE, updated if on-road). */
  readonly anchor = new THREE.Vector3(GARAGE_SHOWCASE.x, GARAGE_SHOWCASE.y, GARAGE_SHOWCASE.z);
  anchorYaw: number = GARAGE_SHOWCASE.yaw;
  inGarage = true;
  /** Optional outdoor terrain height sampler so the camera never clips into sloped roadsides. */
  groundHeight: ((x: number, z: number) => number) | null = null;

  // Current & target orbit parameters for creator mode
  private cur: OrbitState = { ...PRESETS.full };
  private tgt: OrbitState = { ...PRESETS.full };

  // Smooth world-space camera position & look-at for seamless mode transitions
  private readonly camPos = new THREE.Vector3(5.95, 1.44, 3.15);
  private readonly camLook = new THREE.Vector3(2.35, 0.98, -0.15);
  private readonly wantPos = new THREE.Vector3();
  private readonly wantLook = new THREE.Vector3();
  private readonly enterFromPos = new THREE.Vector3();
  private readonly enterFromLook = new THREE.Vector3();
  private readonly enterToPos = new THREE.Vector3();
  private readonly enterToLook = new THREE.Vector3();
  private enterT = 0;
  private onEnterDone: (() => void) | null = null;
  private breatheT = 0;
  private initialized = false;

  get active(): boolean {
    return this.mode !== 'off';
  }

  /** Set the 3D showcase anchor (world coordinates). */
  setAnchor(x: number, y: number, z: number, yaw: number, inGarage: boolean): void {
    this.anchor.set(x, y, z);
    this.anchorYaw = yaw;
    this.inGarage = inGarage;
  }

  /** Switch between 'title', 'creator', and 'off'. `snap = true` jumps immediately without transition lerp. */
  setMode(mode: 'off' | 'title' | 'creator', snap = false): void {
    if (mode === 'off') {
      this.mode = 'off';
      this.onEnterDone = null;
      return;
    }
    const wasOff = this.mode === 'off';
    this.mode = mode;
    this.onEnterDone = null;
    if (snap || wasOff || !this.initialized) {
      this.computeDesired(this.wantPos, this.wantLook);
      this.camPos.copy(this.wantPos);
      this.camLook.copy(this.wantLook);
      this.initialized = true;
    }
  }

  /** Switch Creator camera framing preset smoothly. */
  setPreset(p: CreatorCamPreset, snap = false): void {
    this.preset = p;
    const def = PRESETS[p];
    this.tgt.yaw = def.yaw;
    this.tgt.pitch = def.pitch;
    this.tgt.dist = def.dist;
    this.tgt.targetH = def.targetH;
    this.tgt.sideShift = def.sideShift;
    if (snap) {
      this.cur = { ...this.tgt };
    }
  }

  /** Left-drag 360° orbit in Creator mode. */
  drag(dx: number, dy: number): void {
    this.tgt.yaw -= dx * 0.0085;
    this.tgt.pitch = Math.max(MIN_PITCH, Math.min(MAX_PITCH, this.tgt.pitch + dy * 0.0052));
  }

  /** Scroll-wheel zoom in Creator mode (automatically lifts look-at toward bust/helmet as distance shrinks). */
  zoom(deltaY: number): void {
    const factor = Math.exp(deltaY * 0.0012);
    const nextDist = Math.max(MIN_DIST, Math.min(MAX_DIST, this.tgt.dist * factor));
    this.tgt.dist = nextDist;
    const closeFrac = 1 - Math.max(0, Math.min(1, (nextDist - MIN_DIST) / (PRESETS.full.dist - MIN_DIST)));
    this.tgt.targetH = PRESETS.full.targetH + closeFrac * (PRESETS.helmet.targetH - PRESETS.full.targetH);
    this.tgt.sideShift = PRESETS.full.sideShift * (0.4 + 0.6 * (1 - closeFrac));
  }

  /** Smooth 0.6s fly-in from current menu camera directly to first-person gameplay eye. */
  enterPlay(
    targetPos: { x: number; y: number; z: number },
    targetLook: { x: number; y: number; z: number },
    onDone: () => void,
  ): void {
    this.enterFromPos.copy(this.camPos);
    this.enterFromLook.copy(this.camLook);
    this.enterToPos.set(targetPos.x, targetPos.y, targetPos.z);
    this.enterToLook.set(targetLook.x, targetLook.y, targetLook.z);
    this.enterT = 0;
    this.onEnterDone = onDone;
    this.mode = 'entering';
  }

  private computeDesired(outPos: THREE.Vector3, outLook: THREE.Vector3): void {
    if (this.mode === 'title') {
      const swayX = Math.sin(this.breatheT * 0.42) * 0.045;
      const swayY = Math.sin(this.breatheT * 0.68) * 0.018;
      if (this.inGarage) {
        outPos.set(5.95 + swayX, 1.44 + swayY, 3.15);
        outLook.set(2.35, 0.98, -0.15);
      } else {
        // On-road fallback title shot framing the character & nearby area
        const az = this.anchorYaw + 0.35;
        outPos.set(
          this.anchor.x + Math.cos(az) * 3.1 + swayX,
          this.anchor.y + 1.48 + swayY,
          this.anchor.z + Math.sin(az) * 3.1,
        );
        if (this.groundHeight) {
          const gy = this.groundHeight(outPos.x, outPos.z);
          if (Number.isFinite(gy)) outPos.y = Math.max(outPos.y, gy + 0.42);
        }
        outLook.set(this.anchor.x - Math.sin(az) * 0.55, this.anchor.y + 0.96, this.anchor.z + Math.cos(az) * 0.55);
      }
      return;
    }

    // Creator mode orbital camera
    const az = this.anchorYaw + this.cur.yaw;
    const cp = Math.cos(this.cur.pitch);
    const sp = Math.sin(this.cur.pitch);
    // Right axis of camera looking from camPos toward anchor:
    // fwd = (-cos(az), 0, -sin(az)), fwd × up = (sin(az), 0, -cos(az))
    const rx = Math.sin(az);
    const rz = -Math.cos(az);
    const shift = this.cur.sideShift;

    const px = this.anchor.x + rx * shift;
    const py = this.anchor.y + this.cur.targetH;
    const pz = this.anchor.z + rz * shift;

    outLook.set(px, py, pz);
    outPos.set(
      px + Math.cos(az) * cp * this.cur.dist,
      py + sp * this.cur.dist,
      pz + Math.sin(az) * cp * this.cur.dist,
    );

    if (this.inGarage) {
      outPos.x = Math.max(-6.45, Math.min(6.55, outPos.x));
      outPos.z = Math.max(-4.25, Math.min(4.15, outPos.z));
      outPos.y = Math.max(0.32, Math.min(4.3, outPos.y));
    } else if (this.groundHeight) {
      const gy = this.groundHeight(outPos.x, outPos.z);
      if (Number.isFinite(gy)) outPos.y = Math.max(outPos.y, gy + 0.38);
    }
  }

  /** Advance damping and write camera position/orientation in render space (`world - origin`). */
  apply(dt: number, cam: THREE.PerspectiveCamera, origin: { x: number; y: number; z: number }): void {
    if (this.mode === 'off') return;
    const safeDt = Math.max(0, Math.min(0.05, dt));
    this.breatheT += safeDt;

    if (this.mode === 'entering') {
      this.enterT += safeDt;
      const u = Math.min(1, this.enterT / ENTER_DURATION_S);
      // Smooth cubic ease-in-out
      const e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
      this.camPos.lerpVectors(this.enterFromPos, this.enterToPos, e);
      this.camLook.lerpVectors(this.enterFromLook, this.enterToLook, e);
      cam.position.set(this.camPos.x - origin.x, this.camPos.y - origin.y, this.camPos.z - origin.z);
      cam.up.set(0, 1, 0);
      cam.lookAt(this.camLook.x - origin.x, this.camLook.y - origin.y, this.camLook.z - origin.z);
      cam.updateMatrixWorld(true);
      if (u >= 1) {
        const done = this.onEnterDone;
        this.mode = 'off';
        this.onEnterDone = null;
        done?.();
      }
      return;
    }

    // Damp orbit targets
    const ko = safeDt > 0 ? 1 - Math.exp(-safeDt * 13) : 1;
    this.cur.yaw += (this.tgt.yaw - this.cur.yaw) * ko;
    this.cur.pitch += (this.tgt.pitch - this.cur.pitch) * ko;
    this.cur.dist += (this.tgt.dist - this.cur.dist) * ko;
    this.cur.targetH += (this.tgt.targetH - this.cur.targetH) * ko;
    this.cur.sideShift += (this.tgt.sideShift - this.cur.sideShift) * ko;

    this.computeDesired(this.wantPos, this.wantLook);
    const kc = safeDt > 0 ? 1 - Math.exp(-safeDt * 9) : 1;
    this.camPos.lerp(this.wantPos, kc);
    this.camLook.lerp(this.wantLook, kc);

    cam.position.set(this.camPos.x - origin.x, this.camPos.y - origin.y, this.camPos.z - origin.z);
    cam.up.set(0, 1, 0);
    cam.lookAt(this.camLook.x - origin.x, this.camLook.y - origin.y, this.camLook.z - origin.z);
    cam.updateMatrixWorld(true);
  }
}
