/**
 * Milestone 1 comprehensive regression suite:
 *  1.1 Look-down pitch unlock (mouse + gamepad, freeLook vs seated, eye/collar clamp)
 *  1.2 Sedan trunk & backseat R-placement + Q-toss open-zone exemption + driving solidification
 *  1.3 Thermal sap audio silence (heat/cold silent across 240fps; discrete saps >= 1.5s cooldown)
 *  1.4 Jumpable roadside & site wooden fences from BOTH sides (vehicle hard barrier + airborne vault)
 *  1.5 Mandatory open-door exit + zero-softlock recovery + roof-teleport guard
 *  1.6 Pure cassette deck unification, power truth, save migration/bijection, seated VehicleList,
 *      NdTape Gesture G1 (seated + outside + aboard), partCard, and 6 cassette foley shots
 */
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decodeBuild, newInstance, stockBuild } from '../../src/core/modcar/build';
import { PART_BLURB } from '../../src/core/modcar/blurbs';
import { CARGO_ZONES, findSpot, restAt, type HeightGrid, type ThingBox } from '../../src/core/modcar/cargo';
import { CAT_LABEL, frameDef } from '../../src/core/modcar/frames';
import { newItem, type ItemInstance } from '../../src/core/modcar/items';
import { hasPart, normalizePartId, partDef, PARTS, RETIRED_PARTS } from '../../src/core/modcar/parts';
import { ModSystems, type ModEnv } from '../../src/core/modcar/systems';
import type { MountDef, PartInstance } from '../../src/core/modcar/types';
import { VehicleWalkSolids } from '../../src/core/modcar/vehicleSolids';
import { shouldPlaySapAudio } from '../../src/core/modcar/vitals';
import { FootWalker, ND_FOOT } from '../../src/core/onfoot/walker';
import type { Land } from '../../src/core/onfoot/land';
import { isLightSolid, VehicleSim } from '../../src/core/vehicle/sim';
import type { VehicleSpec } from '../../src/core/vehicle/spec';
import { registerNdItems } from '../../src/core/v3/nd/items';
import { DECK, tapeOf } from '../../src/core/v3/nd/tapes';
import { roadStyleAt } from '../../src/core/world/roadStyles';
import { Solid, type SolidSource } from '../../src/core/world/solids';
import { SpineSample } from '../../src/core/world/spine';
import { TerrainPoint, World } from '../../src/core/world/terrain';
import { HerInGame } from '../../src/game/character/inGame';
import { InputManager } from '../../src/game/input';
import { CargoBay, collectFloorMeshes, smoothSeatBackrestSpikes } from '../../src/game/modcar/cargo';
import { BUS_DOOR_REACH, Cockpit, cockpitReach, isBusSideDoor, ownDoor, SEAT_REACH, type CockpitHost } from '../../src/game/modcar/cockpit';
import { FOLEY_SHOTS, foleyLevel, recipe, type FoleyShot } from '../../src/game/modcar/foley';
import { partCard } from '../../src/game/modcar/itemInfo';
import { HandsList, vehicleSource, type ListHost } from '../../src/game/modcar/listSources';
import { ModGame } from '../../src/game/modcar/ModGame';
import { forEachSavedItem, loadLoss, loadSave, writeSave, type SaveV1 } from '../../src/game/modcar/save';
import { modcarWorld } from '../../src/game/modcar/seamless';
import { measure, Rng } from '../../src/game/modcar/synth';
import { ModVehicle } from '../../src/game/modcar/vehicle';
import { NdTape } from '../../src/game/modcar/v3/nd-tape/system';
import { chestDealers } from '../../src/game/modcar/nd/kit';
import { MergedCar } from '../../src/game/render/carMerge';
import { FakeGame } from './v3/fakeGame';
import '../../src/core/v3/nd/cards';

registerNdItems();

const RADIO_STOCK_FRAMES = [
  'sedan', 'pickup', 'van', 'turtle', 'goat', 'snail', 'camel', 'rv', 'wagon', 'fox', 'buffalo', 'rhino', 'elephant',
] as const;

const FLAT_LAND = (hFn: (x: number, z: number) => number = () => 0): Land => ({
  shape(x, z, out) {
    out.h = hFn(x, z);
    out.wl = -100;
    out.bed = out.h - 10;
    out.frozen = 0;
  },
});

const staticSolids = (list: readonly Solid[]): SolidSource => ({
  solidsNear(_x, _z, _r, out) {
    for (const s of list) out.push(s);
  },
});

function flatGrid(zone: { x: readonly [number, number]; z: readonly [number, number]; floor: number }, cell = 0.025): HeightGrid {
  const nx = Math.max(2, Math.ceil((zone.x[1] - zone.x[0]) / cell));
  const nz = Math.max(2, Math.ceil((zone.z[1] - zone.z[0]) / cell));
  const h = new Float32Array(nx * nz).fill(zone.floor);
  return { x0: zone.x[0], z0: zone.z[0], cell, nx, nz, h };
}

function makeFakeStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, String(v)),
    removeItem: (k) => void map.delete(k),
  };
}

function thingsByShape(node: unknown, path = '', out: { uid: string; path: string }[] = []): { uid: string; path: string }[] {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    node.forEach((x, i) => thingsByShape(x, `${path}[${i}]`, out));
    return out;
  }
  const o = node as Record<string, unknown>;
  if (typeof o.item === 'string' && typeof o.uid === 'string') out.push({ uid: o.uid, path });
  for (const [k, v] of Object.entries(o)) if (!(path === '' && k === 'slices')) thingsByShape(v, path ? `${path}.${k}` : k, out);
  return out;
}

/** minimal sedan mock wired to real ModVehicle cargo helpers & real VehicleWalkSolids */
function makeCargoSedan(panels: Record<string, number> = { trunk: 1, door_RL: 0, door_RR: 0, door_FR: 0, door_FL: 0 }): ModVehicle {
  const build = stockBuild('sedan');
  const sys = new ModSystems(build);
  const sim = new VehicleSim(sys.derived.spec as VehicleSpec);
  sim.reset(10, 0, 20, 0);
  sys.bind(sim);
  const frame = frameDef('sedan');
  const view = {
    frame,
    hasPanel: (id: string) => id in panels,
    panelOpen: (id: string) => panels[id] ?? 0,
    nodeOf: () => null,
  };
  const v = Object.create(ModVehicle.prototype) as ModVehicle;
  Object.assign(v, {
    sys,
    sim,
    view,
    carriedBy: null,
    radioOn: false,
    frameZones: CARGO_ZONES.sedan,
    scratchModel: { x: 0, y: 0, z: 0 },
    scratchBasis: new Float64Array(9),
    surfaceAt: () => null,
  });
  (v as unknown as { walkSolids: VehicleWalkSolids }).walkSolids = new VehicleWalkSolids(v as unknown as never);
  v.walkSolids.rebuild();
  return v;
}

// =========================================================================
// 1.1 Look-down pitch unlock
// =========================================================================

describe('M1 · 1.1 look-down pitch unlock', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function stubInputGlobals(gamepads: (Gamepad | null)[] = []): InputManager {
    const noop = () => {};
    vi.stubGlobal('window', { addEventListener: noop });
    vi.stubGlobal('document', { addEventListener: noop, pointerLockElement: null });
    vi.stubGlobal('navigator', { getGamepads: () => gamepads });
    const canvas = { addEventListener: noop, requestPointerLock: noop } as unknown as HTMLCanvasElement;
    return new InputManager(canvas);
  }

  it('InputManager.turn clamps freeLook to [-1.45, +1.35] and seated to [-1.30, +1.35]', () => {
    const input = stubInputGlobals();

    input.freeLook = true;
    input.turn(0, 5000);
    expect(input.lookPitch).toBeCloseTo(-1.45, 6);
    input.turn(0, -5000);
    expect(input.lookPitch).toBeCloseTo(1.35, 6);

    input.freeLook = false;
    input.turn(0, 5000);
    expect(input.lookPitch).toBeCloseTo(-1.3, 6);
    input.turn(0, -5000);
    expect(input.lookPitch).toBeCloseTo(1.35, 6);
  });

  it('InputManager.update gamepad right stick enforces the same freeLook/seated pitch bounds', () => {
    const stick = { y: 1 };
    const pad = {
      connected: true,
      axes: [0, 0, 0, 1],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
    } as unknown as Gamepad;
    const input = stubInputGlobals([pad]);

    input.freeLook = true;
    (pad.axes as number[])[3] = 1;
    for (let i = 0; i < 60; i++) input.update(0.05);
    expect(input.lookPitch).toBeCloseTo(-1.45, 6);

    (pad.axes as number[])[3] = -1;
    for (let i = 0; i < 60; i++) input.update(0.05);
    expect(input.lookPitch).toBeCloseTo(1.35, 6);

    input.freeLook = false;
    input.lookPitch = 0;
    (pad.axes as number[])[3] = stick.y;
    for (let i = 0; i < 60; i++) input.update(0.05);
    expect(input.lookPitch).toBeCloseTo(-1.3, 6);
  });

  it('FootWalker.eye and HerInGame.eyeShift clamp u to [-0.9, 1.1] at -1.45 rad without collar clipping', () => {
    const walker = new FootWalker(FLAT_LAND(), staticSolids([])).setProfile(ND_FOOT);
    walker.place(0, 0, 0);
    Object.assign(walker.view, HerInGame.FOOT_VIEW);

    walker.pitch = -1.1;
    const e110 = walker.eye();
    walker.pitch = -1.45;
    const e145 = walker.eye();
    expect(e145.x).toBeCloseTo(e110.x, 6);
    expect(e145.y).toBeCloseTo(e110.y, 6);
    expect(e145.z).toBeCloseTo(e110.z, 6);

    const s110 = HerInGame.eyeShift(0, -1.1, new THREE.Vector3());
    const s145 = HerInGame.eyeShift(0, -1.45, new THREE.Vector3());
    expect(s145.x).toBeCloseTo(s110.x, 6);
    expect(s145.y).toBeCloseTo(s110.y, 6);
    expect(s145.z).toBeCloseTo(s110.z, 6);
    expect(s145.x).toBeGreaterThan(HerInGame.EYE_AHEAD);

    const sUp90 = HerInGame.eyeShift(0, 0.9, new THREE.Vector3());
    const sUp135 = HerInGame.eyeShift(0, 1.35, new THREE.Vector3());
    expect(sUp135.x).toBeCloseTo(sUp90.x, 6);
    expect(sUp135.y).toBeCloseTo(sUp90.y, 6);
  });
});

// =========================================================================
// 1.2 Sedan trunk & backseat R-placement + Q-toss + 100% driving solidification
// =========================================================================

describe('M1 · 1.2 sedan cargo placement, open-zone Q-toss & driving solidification', () => {
  it('findSpot auto-lays tall bottle/jerrycan in sedan trunk and nudges edge aims cleanly into trunk & rear', () => {
    const trunk = CARGO_ZONES.sedan.find((z) => z.id === 'trunk')!;
    const rear = CARGO_ZONES.sedan.find((z) => z.id === 'rear')!;
    const pass = CARGO_ZONES.sedan.find((z) => z.id === 'pass')!;
    expect(trunk.top - trunk.floor).toBeCloseTo(0.49, 2);
    expect(rear.via).toEqual(['door_RL', 'door_RR']);
    expect(pass.via).toEqual(['door_FR']);

    // Tall bottle/jerrycan (height 0.56 m > trunk headroom 0.49 m) cannot stand upright, but fits on its side
    const tallCan: ThingBox = { minX: -0.14, maxX: 0.14, minY: 0, maxY: 0.56, minZ: -0.09, maxZ: 0.09 };
    const tg = flatGrid(trunk);
    expect(restAt(trunk, tg, tallCan, -1.7, 0, 0, [])).toBeNull();
    const lieSpot = findSpot(trunk, tg, tallCan, 0, { x: -1.7, z: 0 }, [], 0.03);
    expect(lieSpot).not.toBeNull();
    expect(lieSpot!.lie).toBeDefined();

    // Slightly overhanging aim near rear/trunk edge fails exact restAt, succeeds via findSpot nudge
    const box: ThingBox = { minX: -0.15, maxX: 0.15, minY: 0, maxY: 0.24, minZ: -0.12, maxZ: 0.12 };
    expect(restAt(trunk, tg, box, trunk.x[0] + 0.04, 0, 0, [])).toBeNull();
    const nudgedTrunk = findSpot(trunk, tg, box, 0, { x: trunk.x[0] + 0.04, z: 0 }, [], 0.03);
    expect(nudgedTrunk).not.toBeNull();
    expect(nudgedTrunk!.x).toBeGreaterThan(trunk.x[0] + 0.04);
    expect(restAt(trunk, tg, box, nudgedTrunk!.x, nudgedTrunk!.z, nudgedTrunk!.yaw, [])).not.toBeNull();

    const rg = flatGrid(rear);
    expect(restAt(rear, rg, box, rear.x[0] + 0.03, 0, 0, [])).toBeNull();
    const nudgedRear = findSpot(rear, rg, box, 0, { x: rear.x[0] + 0.03, z: 0 }, [], 0.03);
    expect(nudgedRear).not.toBeNull();
    expect(nudgedRear!.x).toBeGreaterThan(rear.x[0] + 0.03);
    expect(restAt(rear, rg, box, nudgedRear!.x, nudgedRear!.z, nudgedRear!.yaw, [])).not.toBeNull();
  });

  it('smoothSeatBackrestSpikes filters isolated backrest spikes so restAt succeeds on seat cushion', () => {
    const rear = CARGO_ZONES.sedan.find((z) => z.id === 'rear')!;
    const g = flatGrid(rear);
    const spikeIdx = Math.floor(g.nz / 2) * g.nx + Math.floor(g.nx / 2);
    // Simulate a backrest spike > floor + 0.25 poking into the cushion
    g.h[spikeIdx] = rear.floor + 0.45;
    const tallItem: ThingBox = { minX: -0.1, maxX: 0.1, minY: 0, maxY: 0.4, minZ: -0.1, maxZ: 0.1 };
    const cx = (rear.x[0] + rear.x[1]) * 0.5;
    const cz = (rear.z[0] + rear.z[1]) * 0.5;
    // Before smoothing: floor (0.92) + height (0.40) = 1.32 > rear.top (1.12) -> rejected
    expect(restAt(rear, g, tallItem, cx, cz, 0, [])).toBeNull();
    smoothSeatBackrestSpikes(g.h, g.nx, g.nz, rear.floor);
    expect(g.h[spikeIdx]).toBeCloseTo(rear.floor, 3);
    expect(restAt(rear, g, tallItem, cx, cz, 0, [])).not.toBeNull();
  });

  it('CargoBay.restIn falls back cleanly when an item GLB box is not yet cached (no spurious "放不下")', () => {
    const trunk = CARGO_ZONES.sedan.find((z) => z.id === 'trunk')!;
    const v = makeCargoSedan({ trunk: 1 });
    const g = flatGrid(trunk);
    const bay = Object.create(CargoBay.prototype) as CargoBay;
    Object.assign(bay, {
      boxes: new Map(),
      grids: new Map([[v, new Map([['trunk', g]])]]),
      loose: { objectFor: () => new Promise(() => {}) },
      placedIn: () => [],
    });
    const held = { kind: 'item' as const, item: newItem('nd_baked_beans') };
    const cx = (trunk.x[0] + trunk.x[1]) * 0.5;
    const cz = (trunk.z[0] + trunk.z[1]) * 0.5;
    const fallbackBox: ThingBox = { minX: -0.05, maxX: 0.05, minY: 0, maxY: 0.12, minZ: -0.05, maxZ: 0.05 };
    // Even while boxOf(held) returns null during first-time async GLB load, restIn must succeed
    expect(bay.boxOf(held)).toBeNull();
    expect(bay.restIn(v, trunk, held, cx, cz, 0, fallbackBox)).toBeCloseTo(trunk.floor, 3);
    expect(bay.restIn(v, trunk, held, cx, cz, 0)).toBeCloseTo(trunk.floor, 3);
  });

  it('VehicleWalkSolids emits tagBody for sedan and ModVehicle openCargoZoneAt respects open/closed panels', () => {
    const v = makeCargoSedan({ trunk: 1, door_RL: 0, door_RR: 0, door_FR: 0, door_FL: 0 });
    const solids: Solid[] = [];
    v.walkSolids.solidsNear(v.sim.px, v.sim.pz, 5, solids);
    expect(solids.some((s) => s.tag === v.walkSolids.tagBody)).toBe(true);

    // Point inside sedan trunk in world coords (cg.x/cg.y offset handled by worldToModel)
    const cg = v.sys.derived.cg;
    const trunkWx = v.sim.px + (-1.7 - cg.x);
    const trunkWy = v.sim.py + (0.55 - cg.y);
    const trunkWz = v.sim.pz + (0 - cg.z);
    expect(v.openCargoZoneAt(trunkWx, trunkWy, trunkWz, 0.08)?.id).toBe('trunk');

    // Point inside rear seat with both rear doors closed -> NOT open, but anyCargoZoneAt still finds it
    const rearWx = v.sim.px + (-0.9 - cg.x);
    const rearWy = v.sim.py + (0.65 - cg.y);
    const rearWz = v.sim.pz + (0 - cg.z);
    expect(v.openCargoZoneAt(rearWx, rearWy, rearWz, 0.08)).toBeNull();
    expect(v.anyCargoZoneAt(rearWx, rearWy, rearWz, 0.08)?.id).toBe('rear');
  });

  it('ModGame.solidifyVehicleCargo locks in-flight/unsettled loose items inside trunk and triggers weigh', () => {
    const v = makeCargoSedan({ trunk: 0 }); // even after trunk lid just closed!
    const cg = v.sys.derived.cg;
    const l = {
      x: v.sim.px + (-1.7 - cg.x),
      y: v.sim.py + (0.6 - cg.y),
      z: v.sim.pz + (0 - cg.z),
      vy: -1.2,
      fly: { vx: 0.5, vz: 0 },
      resting: false,
      shut: false,
      riding: null as { on: ModVehicle } | null,
      stow: undefined as string | undefined,
      radius: 0.12,
      mid: 0.1,
    };
    const ridden: unknown[] = [];
    const weighed: unknown[] = [];
    const host = {
      solidClamp: { x: 0, y: 0, z: 0 },
      loose: {
        list: [l],
        snugBoxOf: () => ({ minX: -0.1, maxX: 0.1, minY: 0, maxY: 0.2, minZ: -0.1, maxZ: 0.1 }),
        ride: (item: typeof l, on: ModVehicle) => {
          item.riding = { on };
          ridden.push(item);
        },
      },
      cargo: {
        weigh: (veh: ModVehicle) => weighed.push(veh),
      },
    };
    ModGame.prototype.solidifyVehicleCargo.call(host, v);
    expect(l.fly).toBeNull();
    expect(l.vy).toBe(0);
    expect(l.resting).toBe(true);
    expect(l.stow).toBe('trunk');
    expect(ridden).toEqual([l]);
    expect(weighed).toEqual([v]);
  });

  it('ModGame.solidifyVehicleCargo NEVER vacuums resting ground tires or under-axle bouncing parts into a closed sedan while driving', () => {
    // makeCargoSedan calls sim.reset(10, 0, 20, 0), so groundY = 0 and py === cg.y (model y = 0 sits on world road y = 0)
    const v = makeCargoSedan({ trunk: 0, door_RL: 0, door_RR: 0, door_FR: 0, door_FL: 0 });
    const cg = v.sys.derived.cg;
    const trunk = CARGO_ZONES.sedan.find((z) => z.id === 'trunk')!;
    const trunkWx = v.sim.px + (-1.7 - cg.x);
    const trunkWz = v.sim.pz + (0 - cg.z);
    expect(v.cargoZoneFloorAt(trunkWx, trunkWz, trunk)).toBeCloseTo(trunk.floor, 2);

    // Centered-origin tire_at (minY = -0.295) resting flat on road y = 0 directly under the closed trunk
    const tireBox = { minX: -0.295, maxX: 0.295, minY: -0.295, maxY: 0.295, minZ: -0.12, maxZ: 0.12 };
    const restingGroundTire = {
      x: trunkWx,
      y: 0.296, // bottom = 0.001 m on road, origin = 0.296 m (origin + 0.05 = 0.346 m >= trunk.floor - 0.1 = 0.26 m!)
      z: trunkWz,
      vy: 0,
      fly: null as { vx: number; vz: number } | null,
      resting: true,
      shut: false,
      riding: null as { on: ModVehicle } | null,
      stow: undefined as string | undefined,
      radius: 0.3,
      mid: 0.0,
    };
    // Confirm the legacy bug condition: querying with origin (l.y + 0.05) hits closed trunk even though tire sits on road y = 0
    expect(v.anyCargoZoneAt(restingGroundTire.x, restingGroundTire.y + 0.05, restingGroundTire.z, 0.08, true)?.id).toBe('trunk');

    // Bouncing/rolling tire under the axle (unsettled fly != null, bottom = 0.015 m << trunk.floor 0.36 m)
    const underAxleBouncingTire = {
      ...restingGroundTire,
      y: 0.31,
      fly: { vx: 0.4, vz: 0 },
      resting: false,
    };
    const ridden: unknown[] = [];
    const weighed: unknown[] = [];
    const host = {
      solidClamp: { x: 0, y: 0, z: 0 },
      loose: {
        list: [restingGroundTire, underAxleBouncingTire],
        snugBoxOf: () => tireBox,
        ride: (item: typeof restingGroundTire, on: ModVehicle) => {
          item.riding = { on };
          ridden.push(item);
        },
      },
      cargo: { weigh: (veh: ModVehicle) => weighed.push(veh) },
    };

    // Driving mode (allowClosed = false) AND enter/panel-close mode (allowClosed = true) must both leave road tires untouched
    ModGame.prototype.solidifyVehicleCargo.call(host, v, false);
    ModGame.prototype.solidifyVehicleCargo.call(host, v, true);
    expect(restingGroundTire.riding).toBeNull();
    expect(restingGroundTire.stow).toBeUndefined();
    expect(restingGroundTire.y).toBeCloseTo(0.296, 6);
    expect(underAxleBouncingTire.riding).toBeNull();
    expect(underAxleBouncingTire.stow).toBeUndefined();
    expect(ridden).toHaveLength(0);
    expect(weighed).toHaveLength(0);

    // By contrast, a centered-origin tire genuinely tossed INSIDE the open trunk (bottom at 0.40 >= floorY 0.36) IS captured
    const vOpen = makeCargoSedan({ trunk: 1, door_RL: 0, door_RR: 0, door_FR: 0, door_FL: 0 });
    const tossedInTrunk = {
      ...restingGroundTire,
      x: vOpen.sim.px + (-1.7 - vOpen.sys.derived.cg.x),
      y: 0.40 - tireBox.minY, // bottom = 0.40 m inside trunk
      z: vOpen.sim.pz + (0 - vOpen.sys.derived.cg.z),
      fly: { vx: 0.2, vz: 0 },
      resting: false,
    };
    host.loose.list = [tossedInTrunk];
    ModGame.prototype.solidifyVehicleCargo.call(host, vOpen, false);
    expect(tossedInTrunk.riding?.on).toBe(vOpen);
    expect(tossedInTrunk.stow).toBe('trunk');
    expect(tossedInTrunk.resting).toBe(true);
    expect(tossedInTrunk.fly).toBeNull();
    expect(weighed).toEqual([vOpen]);
  });

  it('collectFloorMeshes excludes parked MergedCar group, baked closed panels, shadow-hull and far-one while unhiding real full-detail source floors', () => {
    const root = new THREE.Group();
    const model = new THREE.Group();
    root.add(model);

    const frameObj = new THREE.Group();
    frameObj.name = 'frame';
    model.add(frameObj);

    const matFloor = new THREE.MeshStandardMaterial({ name: 'lino' });
    const matPaint = new THREE.MeshStandardMaterial({ name: 'paint' });
    const matGlass = new THREE.MeshStandardMaterial({ name: 'glass' });

    // Real full-detail cabin floor mesh (including per-part mergeRigid naming `merged:lino`)
    const floorMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 0.05, 1), matFloor);
    floorMesh.name = 'merged:lino';
    frameObj.add(floorMesh);

    // Real windshield glass mesh
    const glassMesh = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.02), matGlass);
    glassMesh.name = 'windshield_glass';
    frameObj.add(glassMesh);

    // Genuinely hidden non-merged mesh (e.g. uninstalled/disabled sub-object)
    const genuinelyHidden = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), matPaint);
    genuinelyHidden.name = 'disabled_trim';
    genuinelyHidden.visible = false;
    frameObj.add(genuinelyHidden);

    // Closed openable door & trunk pivots protruding into cabin/nook (like van/turtle wrecks)
    const pivotDoor = new THREE.Group();
    pivotDoor.name = 'pivot_door_side';
    const doorSkin = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.5, 0.1), matPaint);
    doorSkin.name = 'P_door_side';
    const doorGlass = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.5, 0.02), matGlass);
    doorGlass.name = 'PG_door_side';
    pivotDoor.add(doorSkin, doorGlass);
    frameObj.add(pivotDoor);

    const pivotTrunk = new THREE.Group();
    pivotTrunk.name = 'pivot_trunk';
    const trunkSkin = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.8, 1.2), matPaint);
    trunkSkin.name = 'P_trunk';
    pivotTrunk.add(trunkSkin);
    frameObj.add(pivotTrunk);

    // Installed rear seat mesh
    const seatHolder = new THREE.Group();
    seatHolder.name = 'part_seat_rear';
    const seatMesh = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.4, 1.0), matPaint);
    seatMesh.name = 'seat_cushion';
    seatHolder.add(seatMesh);
    model.add(seatHolder);

    // Ghost overlay must always be excluded
    const ghostMesh = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.3), matPaint);
    ghostMesh.name = 'ghost:seat';
    model.add(ghostMesh);

    // Build a real parked MergedCar (skip = ghost only, matching CarView.tryMerge when parked = true):
    // bakes closed P_door_side & P_trunk into merged.group and hides real source meshes!
    const merged = new MergedCar(
      model,
      [
        { id: 1, object: frameObj, look: { paint: 0xd8d4c8 } },
        { id: 2, object: seatHolder, look: { paint: 0x333333 } },
      ],
      (o) => o.name.startsWith('ghost:'),
    );
    // Also add shadow-hull and far-one meshes inside merged.group as parked far-LOD wrecks do
    const hull = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), matPaint);
    hull.name = 'merged:shadow-hull';
    const farOne = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), matPaint);
    farOne.name = 'merged:far-one';
    merged.group.add(hull, farOne);
    model.add(merged.group);

    // Confirm Parked MergedCar hid the real source meshes (including floorMesh, seatMesh, doorSkin, trunkSkin)
    expect(floorMesh.visible).toBe(false);
    expect(seatMesh.visible).toBe(false);
    expect(merged.hides(floorMesh)).toBe(true);
    expect(merged.hides(seatMesh)).toBe(true);
    expect(merged.hides(genuinelyHidden)).toBe(false);

    const { meshes, unhidden } = collectFloorMeshes(root, true, (o) => merged.hides(o), merged.group);

    // Must recover ONLY real unmerged full-detail panel-free floor/seat meshes
    expect(meshes).toContain(floorMesh);
    expect(meshes).toContain(seatMesh);
    expect(unhidden).toContain(floorMesh);
    expect(unhidden).toContain(seatMesh);

    // Must NEVER include merged.group children, shadow-hull, far-one, closed panels, glass, ghosts, or genuinely hidden meshes
    for (const c of merged.group.children) expect(meshes).not.toContain(c);
    expect(meshes).not.toContain(doorSkin);
    expect(meshes).not.toContain(doorGlass);
    expect(meshes).not.toContain(trunkSkin);
    expect(meshes).not.toContain(glassMesh);
    expect(meshes).not.toContain(ghostMesh);
    expect(meshes).not.toContain(genuinelyHidden);
    expect(unhidden).not.toContain(doorSkin);
    expect(unhidden).not.toContain(trunkSkin);
    expect(unhidden).not.toContain(genuinelyHidden);

    // Simulate drawFloor try/finally visibility toggle & restoration
    for (const o of unhidden) o.visible = true;
    expect(floorMesh.visible).toBe(true);
    expect(seatMesh.visible).toBe(true);
    for (const o of unhidden) o.visible = false;
    expect(floorMesh.visible).toBe(false);
    expect(seatMesh.visible).toBe(false);

    merged.dispose();
  });
});

// =========================================================================
// 1.3 Delete scary heatstroke audio, keep visual indicators only
// =========================================================================

describe('M1 · 1.3 thermal sap audio silence & discrete sap cooldown', () => {
  it('returns false for continuous heat and cold cap drains across 240 consecutive frames at 240 fps', () => {
    for (const why of ['heat', 'cold'] as const) {
      let played = 0;
      let lastAt = -Infinity;
      for (let f = 0; f < 480; f++) {
        const now = f / 240;
        if (shouldPlaySapAudio(why, now, lastAt)) {
          played++;
          lastAt = now;
        }
      }
      expect(played, `continuous ${why} drain must emit 0 audio cues`).toBe(0);
    }
  });

  it('throttles discrete non-thermal saps (sick / poison) to >= 1.5 s cooldown', () => {
    expect(shouldPlaySapAudio('sick', 10.0, -Infinity)).toBe(true);
    expect(shouldPlaySapAudio('sick', 10.5, 10.0)).toBe(false);
    expect(shouldPlaySapAudio('sick', 11.49, 10.0)).toBe(false);
    expect(shouldPlaySapAudio('sick', 11.5, 10.0)).toBe(true);
    expect(shouldPlaySapAudio('poison', 20.0, 18.4)).toBe(true);
    expect(shouldPlaySapAudio('poison', 20.0, 19.0)).toBe(false);
  });
});

// =========================================================================
// 1.4 Jumpable roadside & site wooden fences from BOTH sides
// =========================================================================

describe('M1 · 1.4 jumpable wooden fences from both sides', () => {
  it('isLightSolid keeps road:fence as a hard vehicle barrier while site :fence remains knockable', () => {
    expect(isLightSolid('road:fence')).toBe(false);
    expect(isLightSolid('road:rail')).toBe(false);
    expect(isLightSolid('road:board')).toBe(true);
    expect(isLightSolid('site3:fence')).toBe(true);
  });

  it('World.furniture emits road:fence (h + 0.56) on wooden fence segments and road:rail (h + 0.78) on steel/stone', () => {
    const st = new SpineSample();
    const tp = new TerrainPoint();
    let woodCount = 0;
    let railCount = 0;
    const solids: Solid[] = [];
    for (const [seed, biome] of [[3, 'plains'], [4, 'alpine'], [5, 'desert'], [6, 'forest']] as const) {
      const world = new World(seed, { startBiome: biome });
      for (let s = 100; s < 16000; s += 30) {
        world.spine.at(s, st);
        solids.length = 0;
        world.furniture.solidsNear(st.x, st.z, 20, solids);
        for (const sd of solids) {
          if (sd.tag !== 'road:fence' && sd.tag !== 'road:rail') continue;
          world.shape(sd.x, sd.z, tp);
          const kind = roadStyleAt(world, tp.s).rail;
          if (sd.tag === 'road:fence') {
            expect(kind === 'fence' || kind === 'wood').toBe(true);
            expect(sd.y1 - tp.h).toBeCloseTo(0.56, 2);
            woodCount++;
          } else {
            expect(sd.y1 - tp.h).toBeGreaterThanOrEqual(0.75);
            railCount++;
          }
        }
      }
    }
    expect(woodCount).toBeGreaterThan(0);
    expect(railCount).toBeGreaterThan(0);
  });

  it('World v8 caps site :fence solids to <= 0.62 m above ground (height <= 0.95 m)', () => {
    const world = modcarWorld(7, { worldVersion: 8 }).world;
    const sites = world.sites.between(0, 60_000, []);
    let fenceSolids = 0;
    for (const site of sites) {
      for (const sd of site.solids) {
        if (!sd.tag.endsWith(':fence')) continue;
        expect(sd.y1 - sd.y0).toBeLessThanOrEqual(0.95 + 1e-6);
        fenceSolids++;
      }
    }
    expect(fenceSolids).toBeGreaterThan(0);
  });

  it('FootWalker blocks grounded walking from both sides, jumps road:fence from both road & lower ditch, stays blocked on road:rail, and never freeAt-spawns inside fence', () => {
    // Fence line along z = 0, road side on z < 0 (y = 0), lower grassy ditch on z > 0 (y = -0.35)
    const ditchLand = FLAT_LAND((_x, z) => {
      if (z <= 0.25) return 0;
      if (z >= 1.25) return -0.35;
      return -0.35 * (z - 0.25);
    });
    const fence = new Solid().set(0, 0, 10, 0.09, 0, -0.3, 0.56, false, 'road:fence');
    const rail = new Solid().set(0, 0, 10, 0.09, 0, -0.3, 0.78, false, 'road:rail');

    // Grounded walking blocked from road side (z < 0 -> +z)
    const walkRoad = new FootWalker(ditchLand, staticSolids([fence])).setProfile(ND_FOOT);
    walkRoad.place(0, -1.2, Math.PI / 2);
    for (let i = 0; i < 120; i++) walkRoad.advance(1 / 60, { forward: 1, right: 0, run: false, jump: false, crouch: false });
    expect(walkRoad.z).toBeLessThan(0);

    // Grounded walking blocked from lower grassy ditch side (z > 0 -> -z)
    const walkDitch = new FootWalker(ditchLand, staticSolids([fence])).setProfile(ND_FOOT);
    walkDitch.place(0, 1.8, -Math.PI / 2);
    for (let i = 0; i < 120; i++) walkDitch.advance(1 / 60, { forward: 1, right: 0, run: false, jump: false, crouch: false });
    expect(walkDitch.z).toBeGreaterThan(0);

    // Jump over road:fence from road side (y = 0)
    const jumpRoad = new FootWalker(ditchLand, staticSolids([fence])).setProfile(ND_FOOT);
    jumpRoad.place(0, -1.0, Math.PI / 2);
    for (let i = 0; i < 90; i++) {
      jumpRoad.advance(1 / 60, { forward: 1, right: 0, run: false, jump: i >= 12 && i <= 18, crouch: false });
    }
    expect(jumpRoad.z).toBeGreaterThan(0.5);

    // Jump over road:fence from lower grassy ditch side (y = -0.35)
    const jumpDitch = new FootWalker(ditchLand, staticSolids([fence])).setProfile(ND_FOOT);
    jumpDitch.place(0, 1.6, -Math.PI / 2);
    for (let i = 0; i < 120; i++) {
      // Walk up near fence (still in lower ditch around z ~ 0.9, y ~ -0.23..-0.35), jump cleanly across
      const triggerJump = jumpDitch.z < 1.15 && jumpDitch.z > 0.45 && jumpDitch.grounded;
      jumpDitch.advance(1 / 60, { forward: 1, right: 0, run: false, jump: triggerJump, crouch: false });
    }
    expect(jumpDitch.z).toBeLessThan(-0.5);

    // road:rail (y1 = 0.78) gets NO airborne vault clearance (blocks at feet = 0.55 while fence clears at feet = 0.30)
    expect(jumpRoad.blocks(fence, 0.3, ND_FOOT.height, ND_FOOT.step, true)).toBe(false);
    expect(jumpRoad.blocks(rail, 0.55, ND_FOOT.height, ND_FOOT.step, true)).toBe(true);
    // From a lower ditch (y = -0.35 flat), jumping into road:rail cannot cross
    const lowRailLand = FLAT_LAND(() => -0.35);
    const jumpLowRail = new FootWalker(lowRailLand, staticSolids([rail])).setProfile(ND_FOOT);
    jumpLowRail.place(0, 1.0, -Math.PI / 2);
    for (let i = 0; i < 100; i++) {
      jumpLowRail.advance(1 / 60, { forward: 1, right: 0, run: false, jump: i === 15, crouch: false });
    }
    expect(jumpLowRail.z).toBeGreaterThan(0);

    // freeAt() while airborne mid-jump MUST still treat fence as solid (never spawn walker inside fence)
    const airborne = new FootWalker(FLAT_LAND(() => 0), staticSolids([fence])).setProfile(ND_FOOT);
    airborne.place(0, -1.0, Math.PI / 2);
    airborne.grounded = false;
    airborne.y = 0.4;
    expect(airborne.freeAt(0, 0)).toBe(false);
  });
});

// =========================================================================
// 1.5 Mandatory open-door exit + zero-softlock recovery
// =========================================================================

describe('M1 · 1.5 mandatory open-door exit & roof-teleport guard', () => {
  function makeExitVehicle(opts: {
    balance?: boolean;
    basisUp?: number;
    doorFL?: boolean;
    doorOpen?: number;
    hasPanel?: boolean;
    doorSideOpen?: number;
  } = {}): ModVehicle {
    const build = stockBuild('sedan');
    if (opts.doorFL === false) delete build.parts.door_FL;
    const frame = {
      ...frameDef('sedan'),
      balance: !!opts.balance,
      mounts: opts.doorSideOpen !== undefined
        ? [...frameDef('sedan').mounts, { id: 'door_side', cat: 'door', pos: { x: -0.5, y: 0.7, z: 0.9 } } as MountDef]
        : frameDef('sedan').mounts,
    };
    if (opts.doorSideOpen !== undefined) build.parts.door_side = newInstance('door_stock');
    return {
      build,
      sim: {
        basis: (out: Float64Array) => {
          out.set([1, 0, 0, 0, opts.basisUp ?? 1, 0, 0, 0, 1]);
        },
      },
      view: {
        frame,
        hasPanel: (id: string) => (id === 'door_FL' ? (opts.hasPanel ?? true) : id === 'door_side' && opts.doorSideOpen !== undefined),
        panelOpen: (id: string) => (id === 'door_side' ? (opts.doorSideOpen ?? 0) : (opts.doorOpen ?? 0)),
      },
    } as unknown as ModVehicle;
  }

  it('ownDoor matches seat side and camper door_side', () => {
    expect(ownDoor('door_FL', 'driver')).toBe(true);
    expect(ownDoor('door_FR', 'driver')).toBe(false);
    expect(ownDoor('door_FR', 'pass')).toBe(true);
    expect(ownDoor('door_FL', 'pass')).toBe(false);
    expect(ownDoor('door_side', 'driver')).toBe(true);
    expect(ownDoor('door_side', 'pass')).toBe(true);
  });

  it('canExitSeat enforces open door >= 0.45, allows missing door / motorcycle / overturned, and warns differently in chase view', () => {
    const host = { basis: new Float64Array(9), viewMode: 'cockpit' as 'cockpit' | 'chase' };

    // Closed driver door (0 and 0.44) blocked
    const closed = ModGame.prototype.canExitSeat.call(host, makeExitVehicle({ doorOpen: 0 }), 'driver');
    expect(closed.ok).toBe(false);
    expect(closed.why).toBe('先打开车门再下车');
    expect(ModGame.prototype.canExitSeat.call(host, makeExitVehicle({ doorOpen: 0.44 }), 'driver').ok).toBe(false);

    // Chase view hint prompts switching back with V
    host.viewMode = 'chase';
    const chaseBlocked = ModGame.prototype.canExitSeat.call(host, makeExitVehicle({ doorOpen: 0 }), 'driver');
    expect(chaseBlocked.ok).toBe(false);
    expect(chaseBlocked.why).toContain('V');
    host.viewMode = 'cockpit';

    // Open driver door (>= 0.45) allowed
    const open = ModGame.prototype.canExitSeat.call(host, makeExitVehicle({ doorOpen: 0.45 }), 'driver');
    expect(open).toEqual({ ok: true, why: '', doorId: 'door_FL' });

    // Closed door_FL but open camper door_side allowed
    const sideOpen = ModGame.prototype.canExitSeat.call(host, makeExitVehicle({ doorOpen: 0, doorSideOpen: 0.8 }), 'driver');
    expect(sideOpen).toEqual({ ok: true, why: '', doorId: 'door_side' });

    // Missing door, motorcycle, overturned all allowed (zero softlock)
    expect(ModGame.prototype.canExitSeat.call(host, makeExitVehicle({ doorFL: false }), 'driver').ok).toBe(true);
    expect(ModGame.prototype.canExitSeat.call(host, makeExitVehicle({ balance: true, doorOpen: 0 }), 'driver').ok).toBe(true);
    expect(ModGame.prototype.canExitSeat.call(host, makeExitVehicle({ basisUp: 0.1, doorOpen: 0 }), 'driver').ok).toBe(true);
  });

  it('walker.place with maxY = py + 0.65 never teleports exiting player onto a car roof', () => {
    const roofSolid = new Solid().set(0, 0, 2.2, 1.0, 0, 1.38, 1.45, true, 'veh:1:roof');
    const walker = new FootWalker(FLAT_LAND(() => 0), staticSolids([roofSolid])).setProfile(ND_FOOT);
    const py = 0.5;
    walker.place(0, 0, 0, 0.8, py + 0.65);
    expect(walker.y).toBeLessThanOrEqual(py + 0.65);
    expect(walker.y).toBeCloseTo(0, 3);
  });

  it('Camel bus driver seat reaches and opens closed door_side across the stairwell (zero exit softlock)', () => {
    const camelFrame = frameDef('camel');
    const camelBuild = stockBuild('camel');
    const doorSideMount = camelFrame.mounts.find((m) => m.id === 'door_side')!;
    expect(doorSideMount).toBeDefined();
    expect(camelFrame.mounts.some((m) => m.id === 'door_FL' || m.id === 'door_FR')).toBe(false);

    // Real Camel driver eye [1.92, 2.02, -0.58] -> center of P_door_side (~[2.37, 1.42, 1.19]) is ~1.92 m > SEAT_REACH (1.45 m)
    const eyePos = new THREE.Vector3(1.92, 2.02, -0.58);
    const doorTarget = new THREE.Vector3(2.37, 1.42, 1.19);
    const doorDist = eyePos.distanceTo(doorTarget);
    expect(doorDist).toBeGreaterThan(SEAT_REACH);
    expect(doorDist).toBeLessThan(BUS_DOOR_REACH);

    let doorOpen = 0;
    let occluderDist: number | null = null;
    const camelVeh = {
      build: camelBuild,
      sim: {
        basis: (out: Float64Array) => { out.set([1, 0, 0, 0, 1, 0, 0, 0, 1]); },
        parkBrake: 1,
      },
      sys: { running: false, crank: () => {}, stop: () => {}, setHorn: () => {} },
      view: {
        frame: camelFrame,
        hasPanel: (id: string) => id === 'door_side',
        panelOpen: (id: string) => (id === 'door_side' ? doorOpen : 0),
        setPanelOpen: (id: string, open: boolean) => { if (id === 'door_side') doorOpen = open ? 1 : 0; },
        boxCast: () => null,
        castOn: (id: string, _o: THREE.Vector3, _d: THREE.Vector3, far: number) =>
          id === 'door_side' && doorDist <= far ? doorDist : null,
        castShown: (_o: THREE.Vector3, _d: THREE.Vector3, far: number) => {
          const hit = occluderDist !== null ? occluderDist : doorDist;
          return hit <= far ? { owner: occluderDist !== null ? 'body' : 'p:door_side', dist: hit } : null;
        },
        nodeOf: () => null,
      },
    } as unknown as ModVehicle;

    expect(isBusSideDoor(camelVeh, doorSideMount)).toBe(true);
    expect(cockpitReach(camelVeh, doorSideMount)).toBe(BUS_DOOR_REACH);

    // Frames WITH front cab doors (e.g. rv) keep normal SEAT_REACH for door_side
    const rvFrame = frameDef('rv');
    const rvSide = rvFrame.mounts.find((m) => m.id === 'door_side')!;
    const rvVeh = { view: { frame: rvFrame } } as unknown as ModVehicle;
    expect(isBusSideDoor(rvVeh, rvSide)).toBe(false);
    expect(cockpitReach(rvVeh, rvSide)).toBe(SEAT_REACH);

    // 1. Closed door_side blocks voluntary exit
    const exitHost = { basis: new Float64Array(9), viewMode: 'cockpit' as const };
    expect(ModGame.prototype.canExitSeat.call(exitHost, camelVeh, 'driver').ok).toBe(false);

    // 2. Cockpit.pick from Camel driver eye aimed at P_door_side reaches door_side cleanly
    const cam = new THREE.PerspectiveCamera();
    cam.position.copy(eyePos);
    cam.lookAt(doorTarget);
    cam.updateMatrixWorld(true);

    const cockpitHost = {
      ui: { lang: 'zh', prompt: () => {}, items: { showActions: () => {} } },
      origin: { x: 0, y: 0, z: 0 },
      sound: () => {},
      getOut: () => {},
      seatAt: 'driver' as const,
      aftReady: () => false,
    } as unknown as CockpitHost;
    const cockpit = new Cockpit(cockpitHost);

    // Occluded by closer pillar/dashboard (0.9 m) -> NOT X-rayed through
    occluderDist = 0.9;
    expect(cockpit.pick(camelVeh, cam)).toBeNull();

    // Unobstructed across stairwell -> picks door_side and LMB opens it
    occluderDist = null;
    const picked = cockpit.pick(camelVeh, cam);
    expect(picked?.id).toBe('door_side');
    cockpit.aimed = picked;
    expect(cockpit.press(camelVeh, false)).toBe(true);
    expect(doorOpen).toBe(1);

    // 3. Once door_side is opened, driver exits cleanly without softlock
    expect(ModGame.prototype.canExitSeat.call(exitHost, camelVeh, 'driver')).toEqual({
      ok: true,
      why: '',
      doorId: 'door_side',
    });

    // 4. Bonus: RV/camper with door_FL removed (missing driver door) & door_side closed is NEVER softlocked
    expect(ModGame.prototype.canExitSeat.call(exitHost, makeExitVehicle({ doorFL: false, doorSideOpen: 0 }), 'driver').ok).toBe(true);
  });
});

// =========================================================================
// 1.6 Pure cassette deck unification, power truth, save migration, seated lists & NdTape G1
// =========================================================================

describe('M1 · 1.6 pure cassette deck unification & Gesture G1', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('retires radio_old cleanly onto radio_tape with 13 stock frames, 2 stars, PARTS/PART_BLURB parity, and unknown-ID throw', () => {
    expect(PARTS.some((p) => p.id === 'radio_old')).toBe(false);
    expect('radio_old' in PART_BLURB).toBe(false);
    expect(Object.keys(PART_BLURB).sort()).toEqual(PARTS.map((p) => p.id).sort());

    const deck = partDef('radio_tape');
    expect(PART_BLURB.radio_tape.stars).toBe(2);
    expect(CAT_LABEL.radio.zh).toBe('卡带机');
    for (const fid of RADIO_STOCK_FRAMES) {
      expect(deck.tags, `radio_tape missing stock:${fid}`).toContain(`stock:${fid}`);
      expect(stockBuild(fid).parts.radio?.part, `${fid} stock radio`).toBe('radio_tape');
    }

    expect(RETIRED_PARTS.radio_old).toBe('radio_tape');
    expect(normalizePartId('radio_old')).toBe('radio_tape');
    expect(partDef('radio_old').id).toBe('radio_tape');
    expect(hasPart('radio_old')).toBe(true);
    expect(newInstance('radio_old').part).toBe('radio_tape');
    expect(decodeBuild('sedan;radio=radio_old').parts.radio.part).toBe('radio_tape');

    expect(() => partDef('totally_unknown_part_xyz')).toThrow();
    expect(hasPart('totally_unknown_part_xyz')).toBe(false);
    expect(SEAT_REACH).toBe(1.45);
  });

  it('ModSystems draws 0 W when empty, vol === 0, or removed, and draws rated watts only when playing a loaded tape', () => {
    const ENV: ModEnv = { ambientC: 18, dark: false, rain: 0, sun: 1 };
    const b = stockBuild('sedan');
    const radioWatts = partDef('radio_tape').radio!.watts;
    expect(radioWatts).toBe(12);

    const runDrain = (setup: (sys: ModSystems) => void): { radioOn: boolean; loadW: number; chargeDelta: number } => {
      b.parts.battery.fluids.charge = 0.8;
      const sys = new ModSystems(b);
      const sim = new VehicleSim(sys.derived.spec as VehicleSpec);
      sim.reset(0, 0, 0, 0);
      sys.bind(sim);
      setup(sys);
      const before = b.parts.battery.fluids.charge!;
      sys.update(10, ENV);
      return { radioOn: sys.radioOn, loadW: sys.carLoadW, chargeDelta: before - b.parts.battery.fluids.charge! };
    };

    // Empty deck -> 0 W & forces radioOn = false
    delete b.parts.radio.tape;
    b.parts.radio.vol = 10;
    const emptyRes = runDrain((s) => { s.radioOn = true; });
    expect(emptyRes.radioOn).toBe(false);
    expect(emptyRes.loadW).toBe(0);
    expect(emptyRes.chargeDelta).toBe(0);

    // Loaded tape but vol === 0 -> 0 W & forces radioOn = false
    b.parts.radio.tape = newItem('nd_tape_01');
    b.parts.radio.vol = 0;
    const mutedRes = runDrain((s) => { s.radioOn = true; });
    expect(mutedRes.radioOn).toBe(false);
    expect(mutedRes.loadW).toBe(0);
    expect(mutedRes.chargeDelta).toBe(0);

    // Loaded tape, vol > 0, radioOn = true -> draws rated wattage
    b.parts.radio.vol = 10;
    const playingRes = runDrain((s) => { s.radioOn = true; });
    expect(playingRes.radioOn).toBe(true);
    expect(playingRes.loadW).toBeCloseTo(radioWatts, 4);
    expect(playingRes.chargeDelta).toBeGreaterThan(0);

    // Unmounted radio -> 0 W & forces radioOn = false
    delete b.parts.radio;
    const removedRes = runDrain((s) => { s.radioOn = true; });
    expect(removedRes.radioOn).toBe(false);
    expect(removedRes.loadW).toBe(0);
    expect(removedRes.chargeDelta).toBe(0);
  });

  it('save.ts migrates radio_old -> radio_tape, cleans PartInstance.tape, and preserves forEachSavedItem bijection', () => {
    const storage = makeFakeStorage();
    vi.stubGlobal('localStorage', storage);
    new FakeGame([]); // binds item clock

    const mountedTape = newItem('nd_tape_01');
    const looseTape = newItem('nd_tape_02');
    const legacyBuild = stockBuild('sedan');
    (legacyBuild.parts.radio as { part: string }).part = 'radio_old';
    legacyBuild.parts.radio.tape = mountedTape;
    legacyBuild.parts.radio.vol = 8;

    const looseDeck: PartInstance = { ...newInstance('radio_tape'), part: 'radio_old', tape: looseTape, vol: 12 };
    const badDeck: PartInstance = {
      ...newInstance('radio_tape'),
      tape: { uid: 'i_badtape', item: 'nonexistent_tape_kind' } as unknown as ItemInstance,
    };

    const save: SaveV1 = {
      v: 2,
      at: 1_794_000_000_000,
      place: 'garage',
      hour: 10,
      done: [],
      vehicles: [{ build: legacyBuild, x: 0, z: 0, yaw: 0, radioOn: true }],
      loose: [
        { part: looseDeck, x: 1, y: 0, z: 1, yaw: 0 },
        { part: badDeck, x: 2, y: 0, z: 1, yaw: 0 },
      ],
      player: { x: 0, z: 0, heading: 0 },
      hands: [{ part: { ...newInstance('radio_tape'), part: 'radio_old' } }, null],
    };

    expect(writeSave(save)).toBe(true);
    const back = loadSave()!;
    expect(back).not.toBeNull();
    expect(back.vehicles[0].build.parts.radio.part).toBe('radio_tape');
    expect(back.vehicles[0].build.parts.radio.tape?.item).toBe('nd_tape_01');
    expect(back.loose[0].part?.part).toBe('radio_tape');
    expect(back.loose[0].part?.tape?.item).toBe('nd_tape_02');
    // Unknown tape on badDeck stripped tolerantly and counted in loadLoss
    expect(back.loose[1].part?.tape).toBeUndefined();
    expect(loadLoss().unknown).toBeGreaterThanOrEqual(1);
    expect(back.hands?.[0]?.part?.part).toBe('radio_tape');

    // Exact bijection between forEachSavedItem and deep shape walk
    const walked: string[] = [];
    forEachSavedItem(back, (x) => walked.push(x.uid));
    const shaped = thingsByShape(back).map((x) => x.uid);
    expect(walked.sort()).toEqual(shaped.sort());
    expect(walked).toContain(mountedTape.uid);
    expect(walked).toContain(looseTape.uid);
  });

  it('VehicleList.near and HandsList.near stay valid while seated even with frozen walker 5 km away, and close for moving driver', () => {
    const v = makeCargoSedan();
    const state = {
      seated: v as ModVehicle | null,
      seatAt: 'driver' as 'driver' | 'pass',
      kmh: 0,
    };
    const veh = {
      ...v,
      sim: {
        px: 5000,
        pz: 5000,
        get kmh() { return state.kmh; },
      },
      view: { frame: frameDef('sedan') },
    } as unknown as ModVehicle;
    const host = {
      player: { walker: { x: 0, z: 0 }, slots: [null, null], sel: 0 },
      loose: { list: [], rev: 0 },
      cargo: {},
      vehicles: [veh],
      get seated() { return state.seated; },
      get seatAt() { return state.seatAt; },
      places: null,
      ui: { say: () => {} },
      iconOf: () => null,
      sound: () => {},
    } as unknown as ListHost;

    state.seated = veh;
    const vl = vehicleSource(host, veh);
    const hl = new HandsList(host);

    // Parked driver with walker frozen 5 km away -> near() is true
    state.seatAt = 'driver';
    state.kmh = 0.5;
    expect(vl.near()).toBe(true);
    expect(hl.near()).toBe(true);

    // Moving driver (> 1.5 km/h) -> near() is false
    state.kmh = 15;
    expect(vl.near()).toBe(false);
    expect(hl.near()).toBe(false);

    // Moving passenger (40 km/h) -> near() stays true
    state.seatAt = 'pass';
    state.kmh = 40;
    expect(vl.near()).toBe(true);
    expect(hl.near()).toBe(true);
  });

  describe('NdTape Gesture G1 state machine, outside/aboard PartUse, partCard & 6 foley shots', () => {
    let prevDealersLen = 0;

    beforeEach(() => {
      prevDealersLen = chestDealers.length;
    });

    afterEach(() => {
      chestDealers.length = prevDealersLen;
    });

    function setupDeckTest() {
      const sys = new NdTape();
      const game = new FakeGame([{ id: 'nd-tape-ut', systems: [sys], slices: [sys.slice] }]);
      const build = stockBuild('sedan');
      const radioMount = frameDef('sedan').mounts.find((m) => m.cat === 'radio')!;
      const radioInst = build.parts[radioMount.id];
      const v = {
        build,
        radioOn: false,
        sim: { px: 0, py: 0, pz: 0 },
        sys: { dash: { battery: 0.9 }, derived: { enclosed: 1 } },
        view: { frame: frameDef('sedan'), nodeOf: () => null },
      } as unknown as ModVehicle;

      const flash: string[] = [];
      const slots: ({ kind: 'item'; item: ItemInstance } | null)[] = [null, null, null, null];
      let sel = 0;
      let target: { kind: 'part'; v: ModVehicle; mount: MountDef } | null = null;
      Object.defineProperties(game.ctx.player, {
        slots: { value: slots, configurable: true },
        sel: { get: () => sel, set: (n: number) => { sel = n; }, configurable: true },
        held: { get: () => slots[sel] ?? null, configurable: true },
        target: { get: () => target, configurable: true },
        freeSlot: { value: () => slots.findIndex((s) => s === null), configurable: true },
        flashWhy: { value: (why: string) => void flash.push(why), configurable: true },
      });
      const player = game.ctx.player;
      (game.ctx.vehicles as ModVehicle[]).push(v);
      game.seated = v;
      (game.ctx.cockpit as { aimed: MountDef | null }).aimed = radioMount;
      const stowed: { v: ModVehicle; zone: string; item: ItemInstance }[] = [];
      (game.ctx.cargo as unknown as Record<string, unknown>).spotIn = (_veh: ModVehicle, zid: string) =>
        zid === 'dash' ? { zone: { id: 'dash' }, spot: { x: 0.4, y: 0.9, z: 0.2, yaw: 0 } } : null;
      (game.ctx.cargo as unknown as Record<string, unknown>).stow = (veh: ModVehicle, zone: { id: string }, _spot: unknown, held: { item: ItemInstance }) => {
        stowed.push({ v: veh, zone: zone.id, item: held.item });
        const l = { item: held.item, on: veh } as never;
        (game.ctx.loose.list as unknown[]).push(l);
        return l;
      };
      (game.ctx.loose as unknown as Record<string, unknown>).addItem = (item: ItemInstance) => {
        const l = { item, on: null } as never;
        (game.ctx.loose.list as unknown[]).push(l);
        return l;
      };
      (game.ctx.loose as unknown as Record<string, unknown>).ride = (l: { on: unknown }, veh: ModVehicle) => {
        l.on = veh;
      };
      return {
        sys,
        game,
        v,
        radioMount,
        radioInst,
        slots,
        flash,
        stowed,
        setSel: (n: number) => { sel = n; },
        setTarget: (t: typeof target) => { target = t; },
        player,
      };
    }

    it('empty deck: no tape shows opt-in showOff hint & clicks latch; with tape LMB tap inserts & plays', async () => {
      const env = setupDeckTest();
      await env.game.start();
      const { sys, game, v, radioMount, radioInst, slots, flash } = env;

      // Empty deck + no tape -> showOff action
      const acts = sys.use.actions(v, radioMount);
      expect(acts.some((a) => a.off && a.showOff)).toBe(true);
      expect(sys.use.press!(v, radioMount, false)).toBe(true);
      expect(game.sounds).toContain('latch');
      expect(flash).toContain('先手持一盘磁带');
      expect(v.radioOn).toBe(false);

      // Empty deck + held tape -> LMB tap inserts & plays immediately
      const tape1 = newItem('nd_tape_01');
      slots[0] = { kind: 'item', item: tape1 };
      game.sounds.length = 0;
      expect(sys.use.press!(v, radioMount, false)).toBe(true);
      sys.use.release!(v); // releasing after insert must NOT pause it
      expect(radioInst.tape).toBe(tape1);
      expect(slots[0]).toBeNull();
      expect(v.radioOn).toBe(true);
      expect(game.sounds).toContain('tape_insert');

      // Deck card & partCard show loaded tape & volume
      const deckCard = sys.use.card!(v, radioMount)!;
      expect(deckCard.name).toContain(tapeOf('nd_tape_01')!.title);
      expect(deckCard.rows.some((r) => r.label === '音量' && r.value === `${DECK.start} / ${DECK.steps}`)).toBe(true);
      const pCard = partCard(radioInst);
      expect(pCard.rows.some((r) => r.value.includes(tapeOf('nd_tape_01')!.title))).toBe(true);
      expect(pCard.rows.some((r) => r.value === `${DECK.start} / ${DECK.steps}`)).toBe(true);
    });

    it('loaded deck: tap play/pause, hold 0.4s ring/grace/heldUid-cancel/eject-to-cabin/swap, wheel auto-on/off, and outside PartUse', async () => {
      const env = setupDeckTest();
      await env.game.start();
      const { sys, game, v, radioMount, radioInst, slots, stowed, setSel, setTarget } = env;
      const tape1 = newItem('nd_tape_01');
      const tape2 = newItem('nd_tape_02');
      slots[0] = { kind: 'item', item: tape1 };
      sys.use.press!(v, radioMount, false);
      sys.use.release!(v);
      expect(v.radioOn).toBe(true);

      // Tap (<= 0.22s) pauses, tap again resumes
      game.sounds.length = 0;
      sys.use.press!(v, radioMount, false);
      game.frame(0.08);
      expect(sys.use.ring!(v, radioMount)).toBe(-1); // no ring before 0.15s
      sys.use.release!(v);
      expect(v.radioOn).toBe(false);
      expect(game.sounds).toContain('tape_power_off');

      game.sounds.length = 0;
      sys.use.press!(v, radioMount, false);
      game.frame(0.05);
      sys.use.release!(v);
      expect(v.radioOn).toBe(true);
      expect(game.sounds).toContain('tape_power_on');

      // Hold with ring > 0 after 0.15s + 0.2s hover-loss grace on empty space -> ejects directly into vehicle cabin (Round 4 #8)
      sys.use.press!(v, radioMount, false);
      game.frame(0.2);
      expect(sys.use.ring!(v, radioMount)).toBeGreaterThan(0);
      // Look at empty space briefly (0.12s <= 0.2s grace) -> hold survives!
      (game.ctx.cockpit as { aimed: MountDef | null }).aimed = null;
      game.frame(0.12);
      (game.ctx.cockpit as { aimed: MountDef | null }).aimed = radioMount;
      game.frame(0.22); // reaches >= 0.4s -> ejects into cabin!
      expect(radioInst.tape).toBeUndefined();
      expect(v.radioOn).toBe(false);
      expect(slots.some((s) => s?.item === tape1)).toBe(false);
      expect(stowed.some((s) => s.v === v && s.item === tape1)).toBe(true);
      expect(game.sounds).toContain('tape_eject');

      // Re-insert tape1, then test heldUid switch cancels hold cleanly
      slots[0] = { kind: 'item', item: tape1 };
      setSel(0);
      sys.use.press!(v, radioMount, false);
      sys.use.release!(v);
      slots[1] = { kind: 'item', item: tape2 };
      setSel(1);
      sys.use.press!(v, radioMount, false);
      game.frame(0.2);
      setSel(2); // switched away from held tape2 -> hold cancels!
      game.frame(0.3);
      expect(radioInst.tape).toBe(tape1);
      sys.use.release!(v);

      // Hold 0.4s while holding tape2 -> inserts tape2 and drops previous tape1 into cabin
      stowed.length = 0;
      setSel(1);
      game.sounds.length = 0;
      sys.use.press!(v, radioMount, false);
      game.frame(0.2);
      game.frame(0.25);
      expect(radioInst.tape).toBe(tape2);
      expect(slots[1]).toBeNull();
      expect(stowed.some((s) => s.v === v && s.item === tape1)).toBe(true);
      expect(game.sounds).toContain('tape_insert');
      sys.use.release!(v);

      // Full-hands eject (Round 4 #8): ALWAYS succeeds even when all 4 hand slots are occupied!
      stowed.length = 0;
      slots[0] = { kind: 'item', item: newItem('drink_water') };
      slots[1] = { kind: 'item', item: tape1 };
      slots[2] = { kind: 'item', item: newItem('drink_water') };
      slots[3] = { kind: 'item', item: newItem('drink_water') };
      setSel(0); // non-tape item -> intent is 'eject'
      sys.use.press!(v, radioMount, false);
      game.frame(0.45);
      expect(radioInst.tape).toBeUndefined();
      expect(v.radioOn).toBe(false);
      expect(stowed.some((s) => s.v === v && s.item === tape2)).toBe(true);
      sys.use.release!(v);

      // Re-insert tape1 so wheel volume auto-on/off can be tested cleanly
      setSel(1);
      sys.use.press!(v, radioMount, false);
      sys.use.release!(v);
      slots[0] = null;

      // Wheel volume: 1 -> 0 turns off, 0 -> 1 auto-turns on
      radioInst.vol = 1;
      game.frame(0.15);
      game.sounds.length = 0;
      sys.use.wheel!(v, radioMount, 100); // down -> 0
      expect(radioInst.vol).toBe(0);
      expect(v.radioOn).toBe(false);
      expect(game.sounds).toContain('tape_power_off');

      game.frame(0.15);
      game.sounds.length = 0;
      sys.use.wheel!(v, radioMount, -100); // up -> 1
      expect(radioInst.vol).toBe(1);
      expect(v.radioOn).toBe(true);
      expect(game.sounds).toContain('tape_power_on');

      // Outside / aboard PartUse shares the exact same controller & flags
      expect(game.ctx.player.partUses).toContain(sys.partUse);
      expect(sys.partUse.boxCast).toBe(true);
      expect(sys.partUse.allowMovingAboard).toBe(true);
      game.seated = null;
      (game.ctx.cockpit as { aimed: MountDef | null }).aimed = null;
      setTarget({ kind: 'part', v, mount: radioMount });
      setSel(0);
      expect(sys.partUse.press!(v, radioMount, null, false)).toBe(true);
      game.frame(0.05);
      sys.partUse.release!(v);
      expect(v.radioOn).toBe(false); // toggled off from outside!
    });

    it('all 6 new cassette foley shots synthesize valid finite PCM within loudness & duration bounds', () => {
      const cues: FoleyShot[] = ['tape_lid_open', 'tape_lid_close', 'tape_insert', 'tape_eject', 'tape_power_on', 'tape_power_off'];
      const sr = 48000;
      for (const cue of cues) {
        expect(FOLEY_SHOTS).toContain(cue);
        expect(foleyLevel(cue)).toBeGreaterThan(0);
        const buf = recipe(cue)(sr, new Rng(42));
        const dur = buf.length / sr;
        expect(dur, cue).toBeGreaterThan(0.05);
        expect(dur, cue).toBeLessThan(0.5);
        for (let i = 0; i < buf.length; i++) {
          expect(Number.isFinite(buf[i]), `${cue}[${i}]`).toBe(true);
        }
        const m = measure(buf, sr);
        expect(m.peak, cue).toBeLessThanOrEqual(0.95);
        expect(m.rms, cue).toBeGreaterThan(0.005);
      }
    });
  });
});
