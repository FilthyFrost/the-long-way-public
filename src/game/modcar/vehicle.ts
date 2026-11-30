/**
 * One ModCar vehicle in the game: its build and systems, its simulation and its view, and the body as
 * a solid for whoever walks round it. A vehicle nobody drives sleeps (is not simulated) once it has
 * settled, and wakes when a part goes on or comes off, or when someone gets in.
 */
import * as THREE from 'three';
import type { RenderCore } from '../render/core';
import { ModSystems, type ModEnv } from '../../core/modcar/systems';
import type { Build } from '../../core/modcar/types';
import { VehicleSim, type VehicleInput } from '../../core/vehicle/sim';
import type { VehicleSpec } from '../../core/vehicle/spec';
import type { Ground } from '../../core/world/ground';
import { VehicleSolid } from '../../core/onfoot/vehicle';
import { VehicleWalkSolids } from '../../core/modcar/vehicleSolids';
import { CarView } from './carView';
import type { Carrier } from './loose';

const IDLE: VehicleInput = { steer: 0, throttle: 0, brake: 0, handbrake: 0 };

const DOWN = new THREE.Vector3(0, -1, 0);

/** a mesh one can put a thing on: shown, and no ghost (the hologram of a part to come) */
export function visibleUp(o: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) {
    if (!p.visible || p.name.startsWith('ghost:')) return false;
  }
  return true;
}

/** a vehicle: its systems, its simulation, its view, its body as a solid; things put on it ride with it */
export class ModVehicle implements Carrier {
  readonly sys: ModSystems;
  readonly sim: VehicleSim;
  readonly view: CarView;
  readonly solid: VehicleSolid;
  /** composite walkable solids for on-foot movement (hollow interiors, steps, pickup beds, always-solid roofs) */
  readonly walkSolids: VehicleWalkSolids;
  /** seconds it keeps being simulated with nobody at the wheel */
  awake = 3;
  /** assist: with a driver in, the brakes hold the car once it has stopped */
  assistHold = true;
  /** the radio part is switched on, and the station it is on (radio.ts SONGS) */
  radioOn = false;
  radioSong = 0;
  /** the vehicle's own cabin dome light switched on (U) */
  domeOn = false;
  /** how much further back (m) the chase view stands behind it: what it tows (the tow system's) */
  chaseBack = 0;
  /**
   * The vehicle it rides on (a motorcycle on another's rack: v3/moto-rack, J9e): posed by that system, never its own
   * physics, nobody gets on it; null: on its own wheels
   */
  carriedBy: ModVehicle | null = null;
  /** knocks against solids already heard */
  knocksHeard = 0;
  /** blow-outs already heard (its systems count them) */
  burstsHeard = 0;
  /** flat-tyre shreds to bare rim already handled (its systems count them) */
  shredsHeard = 0;
  /** cached local anchors for EngineVfx (zero per-frame alloc) */
  private vfxAnchorCache: {
    exhaustUid: string;
    exhaustMeasured: boolean;
    engPos: { x: number; y: number; z: number };
    radPos: { x: number; y: number; z: number };
    hoodLocal: { y: number; halfZ: number } | null;
    exhaustPos: { x: number; y: number; z: number } | null;
    isRearEngine: boolean;
  } | null = null;

  constructor(
    core: RenderCore,
    build: Build,
    x: number,
    groundY: number,
    z: number,
    yaw: number,
    ground?: Ground,
  ) {
    this.sys = new ModSystems(build);
    this.sim = new VehicleSim(this.sys.derived.spec as VehicleSpec);
    // (with the ground, the body box starts clear of it whatever the wheels)
    this.sim.reset(x, groundY, z, yaw, ground);
    this.sim.setParkBrake(true);
    this.sys.bind(this.sim);
    this.view = new CarView(build, this.sys.derived);
    core.scene.add(this.view.root);
    this.solid = new VehicleSolid(this.sim);
    this.walkSolids = new VehicleWalkSolids(this);
    this.origin = core.origin;
  }

  get solidTag(): string {
    return this.walkSolids.prefix;
  }

  // ------------------------------------------------------------------ things put on it

  private readonly origin: { x: number; y: number; z: number };
  private readonly rayFrom = new THREE.Vector3();

  get frame(): THREE.Object3D {
    return this.view.root;
  }

  /**
   * The highest surface of the vehicle at (x, z) (world) not above `fromY`: its bed's floor, a seat, the
   * roof, the bonnet; a wall or a side it passes (things slide off those). Null where none of it is under
   * the point. One ray straight down over its own shapes (CarView.castShown: about 0.1 ms on a motorhome, where
   * three's ray over every face took 11 — docs/V3/plan/prompts.md §一).
   */
  surfaceAt(x: number, z: number, fromY: number): number | null {
    const s = this.sim;
    if (Math.hypot(x - s.px, z - s.pz) > s.spec.body.halfLength + 0.6) return null;
    const o = this.origin;
    const h = this.view.castShown(this.rayFrom.set(x - o.x, fromY - o.y, z - o.z), DOWN, 5, 0.55);
    return h ? h.point.y + o.y : null;
  }

  get build(): Build {
    return this.sys.build;
  }

  /** a part went on or came off: derive again, redraw, and let it settle on its new wheels */
  changed(): void {
    this.sys.rebuild();
    this.view.refresh(this.sys.derived);
    this.awake = 3;
  }

  /** step the simulation and the systems (input = the driver's, or none) */
  step(dt: number, ground: Ground, env: ModEnv, input: VehicleInput | null): void {
    const driven = input !== null;
    // a driver keeps a car still with the pedal (the assist does it for them); nobody at the wheel, only the handbrake (or P) does
    // (a motorcycle left standing is on its side stand and in gear: it does not roll off)
    this.sim.autoHold = (driven && this.assistHold) || (!driven && !!this.view.frame.balance);
    this.sys.radioOn = this.radioOn;
    // (a trailer: posed behind what tows it, or standing on its jockey wheel — the tow system's, never its own physics;
    // a motorcycle on a rack: posed on it — the rack's)
    if (this.view.frame.towed || this.carriedBy) {
      this.sys.update(dt, env);
      return;
    }
    // (left with its lights, dome light or radio on, it stays awake: they run the battery down)
    const passiveSys = this.sys.heat > 0.5 || this.sys.overheatLock || env.ambientC < 0 || (env.sun > 0.05 && this.sys.hasPart('roof'));
    if (!driven && this.awake <= 0 && !this.sys.running && !this.radioOn && !this.sys.lightsOn && !this.domeOn) {
      if (passiveSys) this.sys.update(dt, env);
      return;
    }
    const n = this.sim.update(dt, input ?? IDLE, ground);
    this.sys.update(n * this.sim.h, env);
    if (driven || this.sys.running || this.sim.speed > 0.05) this.awake = Math.max(this.awake, 1.5);
    else this.awake -= dt;
  }

  /** Cached local engine/radiator/hood/exhaust anchors for EngineVfx (zero per-frame alloc). */
  vfxAnchors(): {
    engPos: { x: number; y: number; z: number };
    radPos: { x: number; y: number; z: number };
    hoodLocal: { y: number; halfZ: number } | null;
    exhaustPos: { x: number; y: number; z: number } | null;
    isRearEngine: boolean;
  } | null {
    const mounts = this.view.frame.mounts;
    const engMount = mounts.find((m) => m.cat === 'engine');
    if (!engMount) return null;
    const exhMount = mounts.find((m) => m.cat === 'exhaust');
    const exhInst = exhMount ? this.build.parts[exhMount.id] : undefined;
    const exhUid = exhInst?.uid ?? '';
    let c = this.vfxAnchorCache;
    if (!c) {
      const radMount = mounts.find((m) => m.cat === 'radiator');
      const hoodMount = mounts.find((m) => m.id === 'hood');
      const isRearEngine = engMount.pos.x < 0;
      const halfZ = hoodMount?.fit ? Math.max(0.42, Math.min(0.76, hoodMount.fit[1] * 0.44)) : 0.54;
      c = {
        exhaustUid: '',
        exhaustMeasured: false,
        engPos: { x: engMount.pos.x, y: engMount.pos.y, z: engMount.pos.z },
        radPos: radMount ? { x: radMount.pos.x, y: radMount.pos.y, z: radMount.pos.z } : { x: engMount.pos.x, y: engMount.pos.y + 0.14, z: engMount.pos.z },
        hoodLocal: hoodMount ? { y: hoodMount.pos.y, halfZ } : null,
        exhaustPos: null,
        isRearEngine,
      };
      this.vfxAnchorCache = c;
    }
    if (!exhMount || !exhInst) {
      c.exhaustUid = '';
      c.exhaustMeasured = false;
      c.exhaustPos = null;
      return c;
    }
    if (c.exhaustUid !== exhUid || !c.exhaustMeasured) {
      c.exhaustUid = exhUid;
      const node = this.view.nodeOf(exhMount.id);
      if (node && node.children.length > 0) {
        this.view.model.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(node);
        if (!box.isEmpty()) {
          const inv = new THREE.Matrix4().copy(this.view.model.matrixWorld).invert();
          box.applyMatrix4(inv);
          const tallStack = box.max.y - box.min.y > 1.1;
          c.exhaustPos = tallStack
            ? { x: (box.min.x + box.max.x) * 0.5, y: box.max.y + 0.04, z: (box.min.z + box.max.z) * 0.5 }
            : { x: box.min.x - 0.04, y: (box.min.y + box.max.y) * 0.5, z: (box.min.z + box.max.z) * 0.5 };
          c.exhaustMeasured = true;
        }
      }
      if (!c.exhaustMeasured) {
        c.exhaustPos = {
          x: exhMount.pos.x - (c.isRearEngine ? 0.2 : 1.2),
          y: exhMount.pos.y,
          z: exhMount.pos.z,
        };
      }
    }
    return c;
  }
}
