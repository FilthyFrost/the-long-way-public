/**
 * Comprehensive Wave 4C Playtest Regression Suite (A1–A5, B1–B10, C4, D1–D8, E1–E2 + 4 Lossless Save Migrations).
 * Exercises the real core/runtime modules directly in Node Vitest without weakening assertions.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';

// Register V3 item catalogues, kitchen recipes, forage kinds, fishing species & ND tools/items
import '../../src/core/v3/nd/cards';
import '../../src/game/modcar/v3/kitchen/index';
import '../../src/game/modcar/v3/forage/index';
import '../../src/game/modcar/v3/fishing/index';
import '../../src/game/modcar/v3/nd-home/index';
import '../../src/game/modcar/v3/nd-garden/index';
import '../../src/game/modcar/v3/nd-kit/index';
import '../../src/game/modcar/v3/nd-dig/index';

import { CUE_SPEC } from '../../src/core/audio/cueSpec';
import { DayClock, SkyState } from '../../src/core/env/time';
import { SaveSliceRegistry } from '../../src/core/kernel/slices';
import {
  BAT_REPAIR_COND,
  fitPart,
  fitSub,
  isRepairablePart,
  mendPart,
  newInstance,
  removePart,
  stockBuild,
} from '../../src/core/modcar/build';
import { derive } from '../../src/core/modcar/derive';
import { frameDef } from '../../src/core/modcar/frames';
import {
  accepts,
  isRawUnsafe,
  itemDef,
  newItem,
  putInside,
  RAW_EXEMPT_IDS,
  RAW_FOOD_RATIO,
  rawUnsafeEffect,
  rawUnsafeFood,
  type ItemInstance,
} from '../../src/core/modcar/items';
import { partDef } from '../../src/core/modcar/parts';
import {
  COOLANT_BURN_MIN,
  LIMP_KMH,
  ModSystems,
  OIL_BURN_NEW_MIN,
  OIL_BURN_WORN_MIN,
  RAD_AGE_COOLANT_H,
  RAD_AGE_WATER_H,
  WATER_BURN_MIN,
  type ModEnv,
} from '../../src/core/modcar/systems';
import { applyBatteryRepairKit, newTool } from '../../src/core/modcar/tools';
import { batteryCapShare, CANONICAL_FUEL, type Build, type PartInstance } from '../../src/core/modcar/types';
import {
  cure as cureVital,
  eat as eatVital,
  newVitals,
  SICK1_S,
  SICK_STAMINA_K,
  SICK_THIRST_MULT,
  stepVitals,
} from '../../src/core/modcar/vitals';
import { GARAGE_GENERATOR, newGenerator, ROADSIDE_GENERATOR } from '../../src/core/modcar/workshop';
import { WRECK_FRAME_MIN_M, wreckFrame } from '../../src/core/modcar/wrecks';
import { FISH, kgOf } from '../../src/core/v3/fishing/lite/fish';
import {
  CREEL,
  CREEL_DECAY,
  CREEL_FULL_HINT,
  CREEL_MAX_CARRY,
  CREEL_SLOTS,
  creelRejectReason,
  fishCarryOf,
  GIANT_FISH_CREEL_HINT,
  isLargeFish,
} from '../../src/core/v3/fishing/lite/items';
import { FORAGE_KINDS } from '../../src/core/v3/forage/kinds';
import {
  bonusStarChance,
  fruitCountAt,
  PERMANENT_DEPLETE_DAYS,
  pickResult,
  pickSpeedFactor,
  regrown,
  type PickBonus,
  type PickResult,
} from '../../src/core/v3/forage/rules';
import { ND_BAT_REPAIR } from '../../src/core/v3/nd/items';
import {
  boardOpen,
  boardsOf,
  CREEL_FLOOR,
  isAlwaysOpenBoard,
  isOpenStore,
  OPEN_BOX_CARDBOARD,
  OPEN_CRATE_PLASTIC,
  standing,
} from '../../src/core/v3/nd/store';
import { VehicleSim, type VehicleInput } from '../../src/core/vehicle/sim';
import type { VehicleSpec } from '../../src/core/vehicle/spec';
import { handRegions } from '../../src/core/world/biomes';
import { FlatGround, GroundSample, Surface } from '../../src/core/world/ground';
import { bearsAt, FRUIT_BEAR_SHARE, GROUND_FORAGE_SHARE, plantDef, PLANTS } from '../../src/core/world/plants';
import { NEWEST_WORLD, WORLD_REV } from '../../src/core/world/rules';
import { E2_MAX_DROP_4M, type Site } from '../../src/core/world/sites';
import { Solid, SolidSet, type SolidSource } from '../../src/core/world/solids';
import { SpineSample } from '../../src/core/world/spine';
import { TerrainPoint, type World } from '../../src/core/world/terrain';
import { KERB_AT, type River, type WaterFeature } from '../../src/core/world/water';
import {
  Cockpit,
  evalFootShifterAngle,
  evalHPatternPose,
  SHIFTER_LIMITS,
  shifterGatePose,
} from '../../src/game/modcar/cockpit';
import { FLOOR_STEP, FloorGround, INDOOR_FLOOR_STEP, isDriveFloor, overSolid } from '../../src/game/modcar/floorGround';
import { GhostLayer, REPLACE_HYSTERESIS_S } from '../../src/game/modcar/ghosts';
import { partLevel, toolMass, type ItemCard } from '../../src/game/modcar/itemInfo';
import { setItemClock } from '../../src/game/modcar/itemTime';
import { LooseThings } from '../../src/game/modcar/loose';
import { CarMaterials } from '../../src/game/modcar/materials';
import { MenuCamera } from '../../src/game/modcar/menuCamera';
import { MenuKeys } from '../../src/game/modcar/menuKeys';
import { MenuSettings } from '../../src/game/modcar/menuSettings';
import { ModGame } from '../../src/game/modcar/ModGame';
import {
  carriedMassOf,
  formatMissingParts,
  missingEssentialParts,
  ModPlayer,
  tireConditionText,
  TYRE_SWAP_HOLD_S,
  XFER_CARD_RESTORE_S,
} from '../../src/game/modcar/player';
import {
  loadedFromBackup,
  loadRefusal,
  loadSave,
  migrateSaveData,
  SAVE_VERSION,
  writeSave,
  type SaveV1,
} from '../../src/game/modcar/save';
import { modcarWorld } from '../../src/game/modcar/seamless';
import { DEFAULT_SETTINGS } from '../../src/game/modcar/settings';
import { Fishing } from '../../src/game/modcar/v3/fishing/system';
import { Forage } from '../../src/game/modcar/v3/forage/system';
import { NOT_PICKED, PERMANENT_DEPLETED, PickedTable } from '../../src/game/modcar/v3/forage/picked';
import { LIDDED } from '../../src/game/modcar/v3/lids/system';
import { KITS, NdKits } from '../../src/game/modcar/v3/nd-kit/system';
import { creelFitScale, NdStore, scaleBox } from '../../src/game/modcar/v3/nd-store/system';
import { ModVehicle } from '../../src/game/modcar/vehicle';
import {
  GENERATOR_ALERT_RADIUS_M,
  generatorAlertGain,
  isWithinGeneratorAlertRadius,
  Workshop,
  WORKSHOP_PLAN,
  type WorkshopHost,
} from '../../src/game/modcar/workshop';
import { indoorFloorAt, liftRestoredVehicle } from '../../src/game/modcar/worldSave';
import {
  canInstallDriverSeat,
  isWreckDrivable,
  MAX_OWNED_VEHICLES,
  missingDriveParts,
  pickExcessOwnedVehicle,
  Wrecks,
} from '../../src/game/modcar/wrecks';
import { lightAt, LightState, morningWeightAt, setMorningHourContext } from '../../src/game/render/style';
import { buildBridge } from '../../src/game/scene/waterBuild';

vi.mock('../../src/game/modcar/assets', async (original) => {
  const mod = await original<typeof import('../../src/game/modcar/assets')>();
  return {
    ...mod,
    itemGlb: async () => null,
    toolGlb: async () => null,
    machineGlb: async () => null,
    addonModel: async () => null,
    frameModel: async (_id: string, standIn: () => THREE.Group) => {
      const scene = standIn();
      const box = new THREE.Box3().setFromObject(scene);
      if (box.isEmpty()) box.set(new THREE.Vector3(-2, 0, -0.9), new THREE.Vector3(2, 1.5, 0.9));
      return { scene, box, standIn: true };
    },
    partModel: async (id: string) => {
      const scene = mod.standInPart(partDef(id));
      const box = new THREE.Box3().setFromObject(scene);
      if (box.isEmpty()) box.set(new THREE.Vector3(-0.3, 0, -0.3), new THREE.Vector3(0.3, 0.6, 0.3));
      return { scene, box, standIn: true };
    },
  };
});

const ROOT = path.resolve(__dirname, '../..');
const ENV_CALM: ModEnv = { ambientC: 20, dark: false, rain: 0, sun: 1 };

function stubStorage(): Map<string, string> {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
  });
  return store;
}

function makeRig(build: Build): { sys: ModSystems; sim: VehicleSim; ground: FlatGround } {
  const sys = new ModSystems(build);
  const sim = new VehicleSim(sys.derived.spec as VehicleSpec);
  sim.reset(0, 0, 0, 0);
  sys.bind(sim);
  return { sys, sim, ground: new FlatGround() };
}

function stepRig(r: ReturnType<typeof makeRig>, seconds: number, input: Partial<VehicleInput> = {}, env = ENV_CALM): void {
  const inp: VehicleInput = { steer: 0, throttle: 0, brake: 0, handbrake: 0, ...input };
  const n = Math.round(seconds * 120);
  for (let i = 0; i < n; i++) {
    r.sim.substep(inp, r.ground);
    if (i % 4 === 3) r.sys.update(4 / 120, env);
  }
}

function startRig(r: ReturnType<typeof makeRig>): void {
  r.sys.crank(true);
  stepRig(r, 1.5);
  r.sys.crank(false);
}

function minimalSave(over: Partial<SaveV1> = {}): SaveV1 {
  return {
    v: SAVE_VERSION,
    at: 1_795_000_000_000,
    place: 'garage',
    hour: 10.5,
    done: [],
    vehicles: [{ build: stockBuild('sedan', { fuel: 0.5 }), x: 1, z: 0, yaw: 0 }],
    loose: [],
    player: { x: -3.5, z: 0.5, heading: 0 },
    hands: [null, null],
    sel: 0,
    world: { seed: 20261202, version: NEWEST_WORLD, regionCount: handRegions(), rev: WORLD_REV },
    ...over,
  };
}

function emptyCard(): ItemCard {
  return { key: 'k', icon: 'tool', name: '', cat: '', stars: 0, blurb: '', badges: [], bars: [], rows: [], notes: [], foot: {} };
}

class BoxSource implements SolidSource {
  constructor(readonly list: Solid[]) {}
  solidsNear(x: number, z: number, r: number, out: Solid[]): void {
    for (const s of this.list) {
      if (Math.hypot(x - s.x, z - s.z) < r + Math.hypot(s.hx, s.hz) + 2) out.push(s);
    }
  }
}

function makeHeadlessVehicle(build: Build, x: number, y: number, z: number, yaw = 0, ground?: FloorGround): ModVehicle {
  const scene = new THREE.Scene();
  const core = {
    scene,
    origin: { x: 0, y: 0, z: 0 },
    place: (o: THREE.Object3D, wx: number, wy: number, wz: number) => o.position.set(wx, wy, wz),
  };
  return new ModVehicle(core as never, build, x, y, z, yaw, ground);
}

afterEach(() => {
  vi.unstubAllGlobals();
  setMorningHourContext(null);
});

// ============================================================================
// A1–A5: UI, Camera, Menu, Bench & Save Resilience
// ============================================================================

describe('A1–A5: Title FOV lock, pour-bar card hide, menu A3 cleanup, bench anti-teleport, save recovery', () => {
  it('A1: title FOV locks steady at 48° across 300 variable-dt frames & entering -> off cleanly restores play FOV', () => {
    const cam = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 1000);
    const menuCam = new MenuCamera();
    menuCam.setMode('title', true);

    const stubGame = Object.create(ModGame.prototype) as {
      menuCam: MenuCamera;
      menuCamFov: number | null;
      lastTitleFovDeg: number | null;
      params: { titleFov?: number };
      tune: { get: (k: string) => number };
      settings: { fov: number };
      titleFovDeg: () => number;
      applyMenuCamFov: (dt: number, cam: THREE.PerspectiveCamera, snap?: boolean) => void;
    };
    stubGame.menuCam = menuCam;
    stubGame.menuCamFov = null;
    stubGame.lastTitleFovDeg = null;
    stubGame.params = {};
    stubGame.tune = { get: () => 75 };
    stubGame.settings = { fov: 0 };

    stubGame.applyMenuCamFov(0, cam, true);
    expect(cam.fov).toBeCloseTo(48, 6);

    // 300 frames with erratic frame times (8ms / 16ms / 25ms / 500ms tab-switch spike)
    const dts = [0.008, 0.016, 0.025, 0.004, 0.5, 0.012, 0.033];
    const samples: number[] = [];
    for (let i = 0; i < 300; i++) {
      const dt = dts[i % dts.length];
      menuCam.apply(dt, cam, { x: 0, y: 0, z: 0 });
      stubGame.applyMenuCamFov(dt, cam, false);
      samples.push(cam.fov);
    }
    const maxDelta = samples.reduce((m, v, i) => (i === 0 ? 0 : Math.max(m, Math.abs(v - samples[i - 1]))), 0);
    expect(Math.min(...samples)).toBeCloseTo(48, 4);
    expect(Math.max(...samples)).toBeCloseTo(48, 4);
    expect(maxDelta).toBeLessThan(0.05);

    // Creator mode transitions smoothly to 42°
    menuCam.setMode('creator');
    for (let i = 0; i < 60; i++) stubGame.applyMenuCamFov(0.02, cam, false);
    expect(cam.fov).toBeCloseTo(42, 2);

    // entering -> off fly-in completion cleans up state & restores gameplay FOV (75°)
    let doneCalled = false;
    menuCam.enterPlay({ x: 0, y: 1.6, z: 0 }, { x: 1, y: 1.6, z: 0 }, () => {
      doneCalled = true;
    });
    expect(menuCam.mode).toBe('entering');
    for (let i = 0; i < 40; i++) {
      menuCam.apply(0.02, cam, { x: 0, y: 0, z: 0 });
      stubGame.applyMenuCamFov(0.02, cam, false);
    }
    expect(doneCalled).toBe(true);
    expect(menuCam.mode).toBe('off');
    expect(cam.fov).toBeCloseTo(75, 4);
    expect(stubGame.menuCamFov).toBeNull();
    expect(stubGame.lastTitleFovDeg).toBeNull();

    // Verify ModGame camera branches gate gameplay FOV writes behind `!menuCamOn`
    const mgSrc = fs.readFileSync(path.join(ROOT, 'src/game/modcar/ModGame.ts'), 'utf8');
    expect(mgSrc).toContain('const menuCamOn = !!this.menuCam?.active;');
    expect(mgSrc).toContain('if (!menuCamOn && Math.abs(cam.fov - footFov) > 0.01)');
  });

  it('A2: active liquid transfer bar hides bottom-right held card and restores 0.3 s after bar disappears (or immediately on slot swap)', () => {
    expect(XFER_CARD_RESTORE_S).toBeCloseTo(0.3, 6);

    const can1 = newTool('jerrycan', { fuel: CANONICAL_FUEL, litres: 5 });
    const can2 = newTool('oilcan', { litres: 1 });
    const cardLog: (unknown | null)[] = [];
    const xferLog: (unknown | null)[] = [];

    const stubPlayer = Object.create(ModPlayer.prototype) as Record<string, unknown> & {
      ui: () => void;
    };
    const port = {
      id: 'p1',
      name: '油箱',
      open: true,
      pump: false,
      tank: { capacity: 40, fuel: { [CANONICAL_FUEL]: 5 } },
      card: emptyCard(),
    };
    let flowActive = true;
    Object.assign(stubPlayer, {
      slots: [{ kind: 'tool', tool: can1 }, { kind: 'tool', tool: can2 }],
      sel: 0,
      cardsOn: true,
      dropT: 0,
      qCharge: 0,
      progress: 0,
      scrub: null,
      pin: null,
      worn: {},
      hands: [],
      frameDt: 0,
      xferHideT: 0,
      xferHideHeld: null,
      pourTargetKey: '',
      pourOut: false,
      huBusy: false,
      target: { kind: 'tank', port, dist: 1.2 },
      host: {
        ui: {
          lang: 'zh',
          prompt: () => {},
          gauges: () => {},
          items: {
            showActions: () => {},
            showCards: (heldCard: unknown) => void cardLog.push(heldCard),
            showKeys: () => {},
            showTransfer: (x: unknown) => void xferLog.push(x),
            showHotbar: () => {},
          },
        },
        iconOf: () => null,
      },
      heldUse: () => null,
      handsUse: () => null,
      partRingOf: () => -1,
      heldKeys: () => [],
      noteOffs: () => {},
      cardOf: (h: { kind: string }) => ({ ...emptyCard(), name: `card:${h.kind}` }),
    });
    Object.defineProperty(stubPlayer, 'flow', {
      get: () => (flowActive ? { port, dir: 'in' as const } : null),
      configurable: true,
    });

    // 1. Pouring active -> transfer bar visible, held card hidden
    stubPlayer.frameDt = 0.016;
    stubPlayer.ui();
    expect(xferLog.at(-1)).not.toBeNull();
    expect(cardLog.at(-1)).toBeNull();

    // 2. Pouring stops -> held card stays hidden during the 0.3 s hysteresis window
    flowActive = false;
    stubPlayer.frameDt = 0.12;
    stubPlayer.ui();
    expect(xferLog.at(-1)).toBeNull();
    expect(cardLog.at(-1)).toBeNull();

    stubPlayer.frameDt = 0.12;
    stubPlayer.ui();
    expect(cardLog.at(-1)).toBeNull();

    // 3. Passing 0.3 s total -> held card restores cleanly
    stubPlayer.frameDt = 0.08;
    stubPlayer.ui();
    expect((cardLog.at(-1) as ItemCard | null)?.name).toBe('card:tool');

    // 4. Switching hotbar slot while hidden restores immediately on the very next frame
    flowActive = true;
    stubPlayer.frameDt = 0.016;
    stubPlayer.ui();
    expect(cardLog.at(-1)).toBeNull();

    flowActive = false;
    stubPlayer.sel = 1;
    stubPlayer.frameDt = 0.016;
    stubPlayer.ui();
    expect((cardLog.at(-1) as ItemCard | null)?.name).toBe('card:tool');
  });

  it('A3: duplicate standalone keybinds entry removed & menu column CSS/HTML guarantees single gold border', () => {
    const keys = new MenuKeys(() => {});
    const keysHtml = keys.renderHtml('zh');
    expect(keysHtml).toContain('kb-embed');
    expect(keysHtml).not.toContain('mc-kb-card');

    const settings = new MenuSettings({
      settings: () => ({ ...DEFAULT_SETTINGS }),
      previewSettings: () => {},
      commitSettings: () => {},
      assists: () => [],
      toggleAssist: () => {},
      onClose: () => {},
      onRedraw: () => {},
    });
    settings.open('display');
    const stHtml = settings.renderHtml();
    expect(stHtml.match(/data-st-tab="keys"/g)?.length).toBe(1);
    settings.setTab('keys');
    expect(settings.tab).toBe('keys');
    expect(settings.renderHtml()).toContain('kb-embed');

    const menuSrc = fs.readFileSync(path.join(ROOT, 'src/game/modcar/menu.ts'), 'utf8');
    expect(menuSrc).not.toContain('data-act="keys"');
    expect(menuSrc).toContain("if (page === 'keys')");
    expect(menuSrc).toContain("this.show('settings', 'keys')");
    expect(menuSrc).toContain("const isMain = this.page === 'main';");
    expect(menuSrc).toContain('.mc-menu .col:not(.kbd-nav):has(.btn:hover) .btn.main:not(:hover)');
    expect(menuSrc).toContain('.mc-menu .col:not(.kbd-nav):has(.btn.sel) .btn.main:not(.sel):not(:hover)');
    expect(menuSrc).toContain('.mc-menu .col.kbd-nav .btn:not(.kbd-sel)');
  });

  it('A4: lastBenchWs locks bench camera retraction to the roadside workshop just closed (never snaps to 0 km garage)', () => {
    const garageWs = {
      id: 'garage',
      open: false,
      crafting: false,
      blowShake: 0,
      benchView: (eye: THREE.Vector3, at: THREE.Vector3) => {
        eye.set(6.5, 1.5, 3.2);
        at.set(6.5, 1.1, 3.8);
      },
    };
    const roadWs = {
      id: 'roadside_4500m',
      open: true,
      crafting: false,
      blowShake: 0,
      benchView: (eye: THREE.Vector3, at: THREE.Vector3) => {
        eye.set(4500, 1.5, 12);
        at.set(4500, 1.1, 12.6);
      },
    };
    let activeShops = [garageWs, roadWs];
    const stubGame = Object.create(ModGame.prototype) as {
      lastBenchWs: typeof garageWs | null;
      benchB: number;
      allWorkshops: () => (typeof garageWs)[];
      readonly benchWs: typeof garageWs | null;
    };
    stubGame.lastBenchWs = null;
    stubGame.benchB = 0.85;
    stubGame.allWorkshops = () => activeShops;

    // Opening roadside workshop records it as lastBenchWs
    expect(stubGame.benchWs).toBe(roadWs);
    expect(stubGame.lastBenchWs).toBe(roadWs);

    // Closing roadside workshop leaves benchWs === null, while retraction target camWs stays strictly on roadWs (4500 m)
    roadWs.open = false;
    const ws = stubGame.benchWs;
    expect(ws).toBeNull();
    const camWs = ws ?? (stubGame.lastBenchWs && stubGame.allWorkshops().includes(stubGame.lastBenchWs) ? stubGame.lastBenchWs : null);
    expect(camWs).toBe(roadWs);
    const eye = new THREE.Vector3();
    const at = new THREE.Vector3();
    camWs!.benchView(eye, at);
    expect(eye.x).toBe(4500);

    // If roadside workshop unloads mid-retract, camWs becomes null instead of snapping back to 0 km garage
    activeShops = [garageWs];
    const camWsAfterUnload = stubGame.benchWs ?? (stubGame.lastBenchWs && stubGame.allWorkshops().includes(stubGame.lastBenchWs) ? stubGame.lastBenchWs : null);
    expect(camWsAfterUnload).toBeNull();
  });

  it('A5: writeSave/readSave core-shape guard rejects corrupt snapshots & loadSave recovers cleanly from .bak1 after force-close', () => {
    const store = stubStorage();
    const KEY = 'modcar.save.v2';

    // Write valid save #1 (at x=10) then save #2 (at x=25) -> save #1 rotates into .bak1
    const s1 = minimalSave({ player: { x: 10, z: 2, heading: 0.4 }, hour: 9.5 });
    expect(writeSave(s1)).toBe(true);
    const s2 = minimalSave({ player: { x: 25, z: 4, heading: 0.8 }, hour: 11.25 });
    expect(writeSave(s2)).toBe(true);
    expect(store.has(`${KEY}.bak1`)).toBe(true);

    // Core-shape guard rejects malformed/teardown saves without clobbering primary storage
    const beforeRaw = store.get(KEY);
    expect(writeSave({ ...s2, v: 999 } as unknown as SaveV1)).toBe(false);
    expect(writeSave({ ...s2, vehicles: [] })).toBe(false);
    expect(writeSave({ ...s2, player: { x: Number.NaN, z: 0, heading: 0 } })).toBe(false);
    expect(writeSave({ ...s2, world: { seed: Number.POSITIVE_INFINITY, version: 10 } } as unknown as SaveV1)).toBe(false);
    expect(store.get(KEY)).toBe(beforeRaw);

    // Simulate force-close truncation/corruption of primary key -> automatic seamless fallback to .bak1
    store.set(KEY, '{"v":2,"vehicles":[{"x":1');
    const recovered = loadSave();
    expect(recovered).not.toBeNull();
    expect(loadedFromBackup()).toBe(1);
    expect(recovered!.player.x).toBe(10);
    expect(recovered!.hour).toBeCloseTo(9.5, 6);
    expect(store.get(`${KEY}.unread`)).toBe('{"v":2,"vehicles":[{"x":1');
  });
});

// ============================================================================
// B1–B10: Vehicles, Parts, Wear & Wrecks
// ============================================================================

describe('B1–B5: Hood discovery, replaceable-slot ghosts, tyre swap & sloped garage floor physics', () => {
  it('B1/B2: 3-star hood reveal matches cards (engine > battery > radiator tie-break) + real hood_open, loot_reveal 0..3 & tyre_swap cues', () => {
    expect(CUE_SPEC.hood_open.length).toBeGreaterThan(0);
    expect(CUE_SPEC.wreck_creak.length).toBeGreaterThan(0);
    expect(CUE_SPEC['loot_reveal:0'].length).toBeGreaterThan(0);
    expect(CUE_SPEC['loot_reveal:1'].length).toBeGreaterThan(0);
    expect(CUE_SPEC['loot_reveal:2'].length).toBeGreaterThan(0);
    expect(CUE_SPEC['loot_reveal:3'].length).toBeGreaterThan(0);
    expect(CUE_SPEC.tyre_swap.length).toBeGreaterThan(0);

    const runHood = (parts: Record<string, PartInstance>) => {
      const soundsPlayed: string[] = [];
      const reveals: number[] = [];
      const says: string[] = [];
      const build: Build = { uid: 'w1', frame: 'sedan', parts, dirt: 0, rust: 0, crust: 0, paint: 0x884433, paint2: 0x222222, cond: 1 };
      const hoodMount = frameDef('sedan').mounts.find((m) => m.cat === 'hood')!;
      const opened = new Set<string>();
      const fakeVeh = {
        build,
        view: {
          frame: frameDef('sedan'),
          under: () => ['engine', 'battery', 'radiator'],
        },
      };
      const stubGame = Object.create(ModGame.prototype) as Record<string, unknown> & {
        panelOpened: (v: unknown, mount: string, open: boolean) => void;
      };
      Object.assign(stubGame, {
        wrecks: { wreckOf: () => ({ opened }) },
        loose: { ridersOf: () => [] },
        audio: { context: null },
        lastLidOpenSoundAt: -1e9,
        lastRevealSoundAt: -1e9,
        sound: (name: string) => void soundsPlayed.push(name),
        sounds: () => ({ play: (_name: string, opts?: { tier?: number }) => void reveals.push(opts?.tier ?? -1) }),
        ui: { say: (msg: string) => void says.push(msg) },
        solidifyVehicleCargo: () => {},
      });
      stubGame.panelOpened(fakeVeh, hoodMount.id, true);
      // Re-opening same hood must not duplicate announcement
      stubGame.panelOpened(fakeVeh, hoodMount.id, true);
      return { soundsPlayed, reveals, says };
    };

    const emptyRes = runHood({});
    expect(emptyRes.soundsPlayed).toEqual(['hood_open']);
    expect(emptyRes.reveals).toEqual([0]);
    expect(emptyRes.says).toEqual(['引擎盖下面是空的']);

    expect(partLevel(2)).toBe(1);
    const batRes = runHood({ battery: newInstance('bat_std') });
    expect(batRes.reveals).toEqual([1]);
    expect(batRes.says[0]).toContain('★');
    expect(batRes.says[0]).not.toContain('★★');

    const tieRes = runHood({
      radiator: newInstance('rad_std'),
      battery: newInstance('bat_std'),
      engine: newInstance('eng_i4'),
    });
    expect(tieRes.says[0]).toContain(partDef('eng_i4').name.zh);

    const v8Res = runHood({ engine: newInstance('eng_v8') });
    expect(v8Res.reveals).toEqual([3]);
    expect(v8Res.says[0]).toContain('★★★');
  });

  it('B3: GhostLayer highlights nearest dim replaceable slot when no empty slot exists, with 0.15 s hysteresis', () => {
    expect(REPLACE_HYSTERESIS_S).toBeCloseTo(0.15, 6);
    const root = new THREE.Group();
    const nodeA = new THREE.Group();
    const nodeB = new THREE.Group();
    nodeA.position.set(0, 0, 0);
    nodeB.position.set(4, 0, 0);
    root.add(nodeA, nodeB);
    root.updateMatrixWorld(true);

    const ghosts = new GhostLayer();
    const makeMesh = () => new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2));

    // When an empty slot exists, dim replaceable fallback stays off
    ghosts.show([
      { key: 'slotA', node: nodeA, mount: null, partId: 'brakes_disc', kind: 'empty', make: makeMesh },
      { key: 'slotB', node: nodeB, mount: null, partId: 'brakes_disc', kind: 'replace', make: makeMesh },
    ]);
    ghosts.update(0.016, new THREE.Vector3(3.8, 0, 0));
    expect(ghosts.fallback).toBe('');
    expect(ghosts.visibleCount).toBe(1);

    // All slots occupied ('replace'): acquires nearest immediately
    ghosts.show([
      { key: 'slotA', node: nodeA, mount: null, partId: 'brakes_disc', kind: 'replace', make: makeMesh },
      { key: 'slotB', node: nodeB, mount: null, partId: 'brakes_disc', kind: 'replace', make: makeMesh },
    ]);
    ghosts.update(0.016, new THREE.Vector3(0.5, 0, 0));
    expect(ghosts.fallback).toBe('slotA');
    expect(ghosts.visibleCount).toBe(1);

    // Move viewer closer to slotB: must hold slotA across < 0.15 s frames, then switch at >= 0.15 s
    const nearB = new THREE.Vector3(3.5, 0, 0);
    ghosts.update(0.05, nearB);
    expect(ghosts.fallback).toBe('slotA');
    ghosts.update(0.05, nearB);
    expect(ghosts.fallback).toBe('slotA');
    ghosts.update(0.04, nearB);
    expect(ghosts.fallback).toBe('slotA');
    ghosts.update(0.02, nearB);
    expect(ghosts.fallback).toBe('slotB');
    expect(ghosts.visibleCount).toBe(1);
  });

  it('B4: 0.4 s tyre swap hold, tyre_swap sound, flat-tyre / bare-rim condition comparisons & empty-hub prompt', () => {
    expect(TYRE_SWAP_HOLD_S).toBeCloseTo(0.4, 6);

    const goodTire = newInstance('tire_road', { tread: 0.69 });
    const wornTire = newInstance('tire_road', { tread: 0.45 });
    const flatTire = newInstance('tire_road', { tread: 0.1 });
    flatTire.flat = true;
    expect(tireConditionText(goodTire, 'zh')).toBe('69%');
    expect(tireConditionText(wornTire, 'zh')).toBe('45%');
    expect(tireConditionText(flatTire, 'zh')).toBe('爆胎');
    expect(tireConditionText(flatTire, 'en')).toBe('Flat');

    const build = stockBuild('sedan');
    const hubFl = frameDef('sedan').mounts.find((m) => m.id === 'hub_FL')!;
    build.parts.hub_FL.sub.tire = wornTire;
    const fakeVeh = {
      build,
      sim: { speed: 0 },
      sys: { derived: derive(build) },
      view: {
        frame: frameDef('sedan'),
        shutOver: () => null,
      },
    };

    const actionsSeen: { text: string; why?: string; off?: boolean }[][] = [];
    const doneMsgs: string[] = [];
    const sounds: string[] = [];
    const workCalls: [boolean, number][] = [];

    const player = Object.create(ModPlayer.prototype) as Record<string, unknown> & {
      ui: () => void;
      act: (dt: number, dropKey: boolean) => void;
    };
    Object.assign(player, {
      slots: [{ kind: 'part', inst: goodTire }, null],
      sel: 0,
      cardsOn: true,
      dropT: 0,
      qCharge: 0,
      progress: 0,
      progressKey: '',
      primary: false,
      primaryEdge: false,
      secondary: false,
      secondaryWas: false,
      spent: false,
      pendingTap: null,
      scrub: null,
      pin: null,
      use: null,
      flow: null,
      huBusy: false,
      worn: {},
      hands: [],
      frameDt: 0.016,
      target: { kind: 'ghost', v: fakeVeh, mount: hubFl, sub: 'tire', replace: true, dist: 1.5 },
      host: {
        ui: {
          lang: 'zh',
          prompt: () => {},
          gauges: () => {},
          items: {
            showActions: (a: { text: string; why?: string; off?: boolean }[]) => void actionsSeen.push([...a]),
            showCards: () => {},
            showKeys: () => {},
            showTransfer: () => {},
            showHotbar: () => {},
            showDone: (m: string) => void doneMsgs.push(m),
          },
        },
        iconOf: () => null,
        sound: (n: string) => void sounds.push(n),
        onTyreSwapWork: (on: boolean, p: number) => void workCalls.push([on, p]),
        changed: () => {},
        loose: { addPart: () => {}, drop: () => {} },
      },
      heldUse: () => null,
      handsUse: () => null,
      partRingOf: () => -1,
      heldKeys: () => [],
      noteOffs: () => {},
      cardOf: () => emptyCard(),
      dropThing: () => {},
      receive: () => 0,
    });

    // 1. Mounted worn tyre prompt compares both conditions (69% vs 45%)
    player.ui();
    expect(actionsSeen.at(-1)?.[0]?.text).toContain('69%');
    expect(actionsSeen.at(-1)?.[0]?.text).toContain('45%');

    // 2. Mounted flat tyre prompt shows 爆胎
    build.parts.hub_FL.sub.tire = flatTire;
    player.ui();
    expect(actionsSeen.at(-1)?.[0]?.text).toContain('69%');
    expect(actionsSeen.at(-1)?.[0]?.text).toContain('爆胎');

    // 3. Rim-with-tyre replacing bare rim shows 车上 无胎
    delete build.parts.hub_FL.sub.tire;
    const heldWheel = newInstance(build.parts.hub_FL.part);
    fitSub(heldWheel, 'tire', goodTire);
    player.slots = [{ kind: 'part', inst: heldWheel }, null];
    player.target = { kind: 'ghost', v: fakeVeh, mount: hubFl, sub: null, replace: true, dist: 1.5 };
    player.ui();
    expect(actionsSeen.at(-1)?.[0]?.text).toContain('69%');
    expect(actionsSeen.at(-1)?.[0]?.text).toContain('车上 无胎');

    // 4. Holding bare tyre over empty hub prompts 先装钢圈
    player.slots = [{ kind: 'part', inst: goodTire }, null];
    player.target = { kind: 'emptyHub', v: fakeVeh, mount: hubFl, dist: 1.5 };
    player.ui();
    expect(actionsSeen.at(-1)?.[0]?.why).toBe('先装钢圈');

    // 5. Hold 0.4 s completes tyre swap (not yet at 0.2 s), plays tyre_swap, swaps old tyre into hands & shows toast
    build.parts.hub_FL.sub.tire = wornTire;
    player.target = { kind: 'ghost', v: fakeVeh, mount: hubFl, sub: 'tire', replace: true, dist: 1.5 };
    player.primary = true;
    player.act(0.2, false);
    expect(sounds).toContain('tyre_swap');
    expect(build.parts.hub_FL.sub.tire).toBe(wornTire);
    expect(workCalls.some(([on, p]) => on && p > 0.4 && p < 0.6)).toBe(true);

    player.act(0.21, false);
    expect(build.parts.hub_FL.sub.tire).toBe(goodTire);
    expect((player.slots as { kind: string; inst: PartInstance }[])[0].inst).toBe(wornTire);
    expect(doneMsgs.at(-1)).toContain('45%');
  });

  it('B5: sloped garage floor/apron/ramp physics never ejects car, indoorFloorAt has 0 shelf false positives & liftRestoredVehicle rescues sunk cars', () => {
    const garageSlab = new Solid().set(20, 10, 6, 4.5, 0, -1, 0.85, true, 'site1:building');
    const apronSlab = new Solid().set(20, 4.5, 3, 1.5, 0, -1, 0.72, true, 'site1:apron');
    const rampSlab = new Solid().set(20, 2.0, 3, 1.0, 0, -1, 0.45, true, 'site1:ramp');
    const prefabGarage = new Solid().set(50, 10, 4.0, 3.0, 0, 0.0, 0.4, true, 'site2:prefab');
    const prefabShelf = new Solid().set(50, 10, 0.4, 1.2, 0, 0.9, 0.95, true, 'site2:prefab');
    const porch = new Solid().set(-15, 0, 2.0, 1.5, 0, -1, 0.85, true, 'site1:porch');

    expect(isDriveFloor(garageSlab)).toBe(true);
    expect(isDriveFloor(apronSlab)).toBe(true);
    expect(isDriveFloor(rampSlab)).toBe(true);
    expect(isDriveFloor(prefabGarage)).toBe(true);
    expect(isDriveFloor(prefabShelf)).toBe(false);
    expect(isDriveFloor(porch)).toBe(false);

    const land = new FlatGround({ surface: Surface.Dirt });
    const solids = new SolidSet();
    solids.add(new BoxSource([garageSlab, apronSlab, rampSlab, porch]));
    const fg = new FloorGround(land, solids, () => 0);

    const out = new GroundSample();
    fg.sample(20, 10, out);
    expect(out.h).toBeCloseTo(0.85, 5);
    fg.sample(20, 4.5, out);
    expect(out.h).toBeCloseTo(0.72, 5);
    fg.sample(20, 2.0, out);
    expect(out.h).toBeCloseTo(0.45, 5);
    fg.sample(-15, 0, out);
    expect(out.h).toBeCloseTo(0, 5);

    // Vehicle spawned on sloped garage slab (0.85 m above raw terrain) stays inside when awakened & stepped
    const car = makeHeadlessVehicle(stockBuild('sedan', { fuel: 0.4 }), 20, 0.85, 10, 0, fg);
    car.sim.solids = solids;
    car.awake = 3;
    for (let i = 0; i < 180; i++) car.step(1 / 60, fg, ENV_CALM, null);
    expect(car.sim.exploded).toBe(false);
    expect(Math.hypot(car.sim.px - 20, car.sim.pz - 10)).toBeLessThan(0.25);
    expect(car.sim.py + car.sim.spec.body.bottom).toBeGreaterThanOrEqual(0.85 - 0.12);

    // Legacy sunk vehicle (chassis sunk 0.55 m into sloped slab) lifted vertically by liftRestoredVehicle with 0 sideways push
    const sunk = makeHeadlessVehicle(stockBuild('sedan', { fuel: 0.4 }), 20, 0.85, 10, 0, fg);
    sunk.sim.solids = solids;
    sunk.sim.py = 0.3;
    sunk.sim.ppy = 0.3;
    expect(liftRestoredVehicle(sunk, fg)).toBe(true);
    expect(sunk.sim.py + sunk.sim.spec.body.bottom).toBeGreaterThanOrEqual(0.85 - 0.02);
    expect(Math.hypot(sunk.sim.px - 20, sunk.sim.pz - 10)).toBeLessThan(0.01);
    for (let i = 0; i < 120; i++) sunk.step(1 / 60, fg, ENV_CALM, null);
    expect(Math.hypot(sunk.sim.px - 20, sunk.sim.pz - 10)).toBeLessThan(0.25);

    // Carried vehicle is never altered by liftRestoredVehicle
    const carrier = makeHeadlessVehicle(stockBuild('pickup'), 20, 0.85, 10, 0, fg);
    const moto = makeHeadlessVehicle(stockBuild('moto'), 20, 0.2, 10, 0, fg);
    moto.carriedBy = carrier;
    expect(liftRestoredVehicle(moto, 0.85)).toBe(false);

    // indoorFloorAt across real World v10 prefab sites has 0 shelf/bench/upper-storey false positives
    const world = modcarWorld(20261202, { worldVersion: 10 }).world;
    const sites: Site[] = [];
    world.sites.between(0, 25_000, sites);
    let shelfChecks = 0;
    let elevatedShelfChecks = 0;
    let indoorHits = 0;
    for (const site of sites) {
      const prefabObj = site.objects.find((o) => o.kind === 'prefab');
      if (!prefabObj) continue;
      for (const sd of site.solids) {
        if (!sd.floor || !sd.tag.endsWith(':prefab')) continue;
        const fy = indoorFloorAt(world, sd.x, sd.z);
        if (!isDriveFloor(sd)) {
          shelfChecks++;
          // Compute exact drivable floor height directly beneath this non-drive solid (if any)
          let expectedDriveY: number | null = null;
          for (const d of site.solids) {
            if (!d.tag.endsWith(':prefab') || !isDriveFloor(d)) continue;
            if (d.y1 < prefabObj.y - 0.5 || d.y1 > prefabObj.y + 1.15) continue;
            if (overSolid(d, sd.x, sd.z) && (expectedDriveY === null || d.y1 > expectedDriveY)) expectedDriveY = d.y1;
          }
          for (const o of site.objects) {
            if (o.kind !== 'building') continue;
            const c = Math.cos(o.yaw);
            const sn = Math.sin(o.yaw);
            const ox = sd.x - o.x;
            const oz = sd.z - o.z;
            if (Math.abs(ox * c + oz * sn) <= o.w / 2 && Math.abs(-ox * sn + oz * c) <= o.d / 2) {
              if (expectedDriveY === null || o.y > expectedDriveY) expectedDriveY = o.y;
            }
          }
          if (expectedDriveY === null) {
            expect(fy, `outdoor non-drive solid at ${site.kind} returned floor ${fy}`).toBeNull();
          } else {
            expect(fy).toBeCloseTo(expectedDriveY, 5);
            if (sd.y1 > expectedDriveY + 0.1) {
              elevatedShelfChecks++;
              expect(fy!).toBeLessThan(sd.y1 - 0.05);
            }
          }
        } else if (fy !== null) {
          indoorHits++;
        }
      }
    }
    expect(shelfChecks).toBeGreaterThan(0);
    expect(elevatedShelfChecks).toBeGreaterThan(0);
    expect(indoorHits).toBeGreaterThan(0);
    expect(INDOOR_FLOOR_STEP).toBeGreaterThan(FLOOR_STEP);
  });
});

describe('B6–B10: Oil sump % burn, battery permanent cap, coolant vs water, gearless auto-shift & B10 wrecks', () => {
  it('B6: engine oil burns by sump percentage (1.1–2.5%/min), scaling across small/large sumps, worn engine & idle', () => {
    expect(OIL_BURN_NEW_MIN).toBeCloseTo(0.011, 4);
    expect(OIL_BURN_WORN_MIN).toBeCloseTo(0.025, 4);

    const runOilBurnShare = (build: Build, cond: number, throttle: number, seconds: number) => {
      build.parts.engine.cond = cond;
      const r = makeRig(build);
      startRig(r);
      r.sim.setParkBrake(throttle <= 0);
      const oilMax = partDef(build.parts.engine.part).engine!.oilL;
      const oilBefore = build.parts.engine.fluids.oilL!;
      stepRig(r, seconds, { throttle });
      const oilAfter = build.parts.engine.fluids.oilL!;
      return (oilBefore - oilAfter) / oilMax;
    };

    const sedanNewCruise = runOilBurnShare(stockBuild('sedan', { fuel: 1 }), 1.0, 0.7, 60);
    const rvNewCruise = runOilBurnShare(stockBuild('rv', { fuel: 1 }), 1.0, 0.7, 60);
    const sedanWornCruise = runOilBurnShare(stockBuild('sedan', { fuel: 1 }), 0.15, 0.7, 60);
    const sedanNewIdle = runOilBurnShare(stockBuild('sedan', { fuel: 1 }), 1.0, 0, 60);

    expect(sedanNewCruise).toBeGreaterThan(0.008);
    expect(sedanNewCruise).toBeLessThan(0.022);
    expect(rvNewCruise).toBeGreaterThan(0.008);
    expect(rvNewCruise).toBeLessThan(0.022);
    expect(Math.abs(sedanNewCruise - rvNewCruise)).toBeLessThan(0.006);
    expect(sedanWornCruise).toBeGreaterThan(sedanNewCruise * 1.6);
    expect(sedanNewIdle).toBeLessThan(sedanNewCruise * 0.75);
  });

  it('B7: battery permanent cap max(0.10, cond), charger obeys cap, discharge/crank wears cond, nd_bat_repair restores +50% cond', () => {
    expect(batteryCapShare(1)).toBeCloseTo(1, 6);
    expect(batteryCapShare(0.45)).toBeCloseTo(0.45, 6);
    expect(batteryCapShare(0)).toBeCloseTo(0.1, 6);
    expect(KITS[ND_BAT_REPAIR]).toBeDefined();
    expect(KITS[ND_BAT_REPAIR].amount).toBeCloseTo(BAT_REPAIR_COND, 6);

    const bat = newInstance('bat_std', { cond: 0.45, charge: 0.1, dirt: 0.8, rust: 0.6 });
    expect(mendPart(bat, 'battery', 0.65)).toBe(true);
    expect(bat.fluids.charge).toBeCloseTo(0.45, 6);
    expect(bat.cond).toBeCloseTo(0.45, 6);

    expect(applyBatteryRepairKit(bat)).toBe(true);
    expect(bat.cond).toBeCloseTo(0.95, 6);
    expect(bat.dirt).toBe(0);
    expect(bat.rust).toBe(0);
    expect(mendPart(bat, 'battery', 0.65)).toBe(true);
    expect(bat.fluids.charge).toBeCloseTo(0.95, 6);

    const b = stockBuild('sedan', { fuel: 1 });
    b.parts.battery.cond = 0.6;
    b.parts.battery.fluids.charge = 0.6;
    const r = makeRig(b);
    startRig(r);
    expect(b.parts.battery.cond).toBeLessThan(0.6);
    expect(b.parts.battery.fluids.charge!).toBeLessThanOrEqual(batteryCapShare(b.parts.battery.cond) + 1e-6);
  });

  it('B8: plain water burns & ages radiator much faster than coolant (with hot-zone scaling), and radiator is strictly non-repairable', () => {
    expect(COOLANT_BURN_MIN).toBeCloseTo(0.014, 4);
    expect(WATER_BURN_MIN).toBeCloseTo(0.032, 4);
    expect(RAD_AGE_WATER_H).toBeGreaterThan(RAD_AGE_COOLANT_H * 2);

    const runRad = (coolantMix: number, ambientC: number) => {
      const b = stockBuild('sedan', { fuel: 1 });
      const cap = partDef(b.parts.radiator.part).radiator!.coolantL;
      b.parts.radiator.fluids.coolantL = cap;
      b.parts.radiator.fluids.coolantMix = coolantMix;
      const r = makeRig(b);
      startRig(r);
      r.sim.setParkBrake(false);
      stepRig(r, 90, { throttle: 0.75 }, { ambientC, dark: false, rain: 0, sun: 1 });
      return {
        burnedShare: (cap - (b.parts.radiator.fluids.coolantL ?? 0)) / cap,
        condLoss: 1 - b.parts.radiator.cond,
      };
    };

    const coolantMild = runRad(1.0, 20);
    const waterMild = runRad(0.0, 20);
    const waterHot = runRad(0.0, 42);
    expect(waterMild.burnedShare).toBeGreaterThan(coolantMild.burnedShare * 1.7);
    expect(waterHot.burnedShare).toBeGreaterThan(waterMild.burnedShare * 1.3);
    expect(waterMild.condLoss).toBeGreaterThan(coolantMild.condLoss * 2.0);

    expect(isRepairablePart('radiator')).toBe(false);
    expect(isRepairablePart('rad_std')).toBe(false);
    expect(isRepairablePart('engine')).toBe(true);
    const wornRad = newInstance('rad_std', { cond: 0.4 });
    expect(mendPart(wornRad, 'engine', 0.5)).toBe(false);
    expect(wornRad.cond).toBeCloseTo(0.4, 6);

    const kits = new NdKits();
    const rej = (kits as unknown as { rejectReason: (k: string, inst: PartInstance, cat: string) => string | null }).rejectReason('engine', wornRad, 'radiator');
    expect(rej).toBe('水箱无法修理，请更换');
  });

  it('B9: auto-shift works without gear lever (R/P blocked, 0 rollback grind, 2s diagnostic) + H-pattern gl_stock/gl_short vs 1-axis Z gl_foot', () => {
    const b = stockBuild('sedan', { fuel: 1 });
    removePart(b, 'gearLever');
    const r = makeRig(b);
    startRig(r);
    expect(r.sys.missingGearLever).toBe(true);
    expect(r.sim.autoReverse).toBe(false);
    expect(r.sys.setSelector('R')).toBe(false);
    expect(r.sys.setSelector('P')).toBe(false);
    expect(r.sim.selector).toBe('D');

    r.sim.setParkBrake(false);
    stepRig(r, 20, { throttle: 1 });
    expect(r.sim.gear).toBeGreaterThanOrEqual(2);
    expect(r.sim.kmh).toBeGreaterThan(75);

    // Rolling backwards > 1.4 m/s without gear lever drops cleanly to N with ZERO refused/grind count
    const bRoll = stockBuild('sedan', { fuel: 1 });
    removePart(bRoll, 'gearLever');
    const rRoll = makeRig(bRoll);
    rRoll.sim.shift('N');
    rRoll.sim.vx = -3.0;
    rRoll.sim.vForward = -3.0;
    const refusedBefore = rRoll.sim.refused;
    rRoll.sys.update(1 / 30, ENV_CALM);
    expect(rRoll.sim.refused).toBe(refusedBefore);
    expect(rRoll.sim.selector).toBe('N');

    // Holding brake at standstill for >= 2 s triggers missing-gear-lever diagnostic
    const bDiag = stockBuild('sedan', { fuel: 1 });
    removePart(bDiag, 'gearLever');
    const rDiag = makeRig(bDiag);
    startRig(rDiag);
    stepRig(rDiag, 2.3, { brake: 1 });
    expect(rDiag.sys.diagHint?.kind).toBe('no_gearlever');

    // Limp mode cap <= LIMP_KMH + 2s diagnostic (verify active during first 2 s, cleared afterwards)
    const bLimp = stockBuild('sedan', { fuel: 1 });
    bLimp.parts.engine.cond = 0;
    const rLimp = makeRig(bLimp);
    startRig(rLimp);
    rLimp.sim.setParkBrake(false);
    stepRig(rLimp, 0.5, { throttle: 1 });
    expect(rLimp.sys.diagHint?.kind).toBe('limp');
    stepRig(rLimp, 11.5, { throttle: 1 });
    expect(rLimp.sim.kmh).toBeLessThanOrEqual(LIMP_KMH + 3);
    expect(rLimp.sys.diagHint).toBeNull();

    // H-pattern dual-axis animation on gl_stock / gl_short vs 1-axis Z-only on gl_foot
    const g1 = shifterGatePose('D', 1);
    const g2 = shifterGatePose('D', 2);
    const g3 = shifterGatePose('D', 3);
    expect(g1.rx).toBeLessThan(0);
    expect(g1.rz).toBeLessThan(0);
    expect(g2.rx).toBe(g1.rx);
    expect(g2.rz).toBeGreaterThan(0);
    expect(g3.rx).toBe(0);
    expect(g3.rz).toBeLessThan(0);

    let hitNeutralCrossGate = false;
    for (let i = 0; i <= 20; i++) {
      const p = evalHPatternPose(g2.rx, g2.rz, g3.rx, g3.rz, i / 20);
      expect(Math.abs(p.rx)).toBeLessThanOrEqual(SHIFTER_LIMITS.maxRx + 1e-6);
      expect(Math.abs(p.rz)).toBeLessThanOrEqual(SHIFTER_LIMITS.maxRz + 1e-6);
      if (Math.abs(p.rz) < 1e-4 && p.rx > g2.rx && p.rx < g3.rx) hitNeutralCrossGate = true;
    }
    expect(hitNeutralCrossGate).toBe(true);

    const testShifterPart = (partId: 'gl_stock' | 'gl_short' | 'gl_foot') => {
      const cockpit = Object.create(Cockpit.prototype) as Record<string, unknown> & {
        poseShifter: (v: unknown, gl: { node: THREE.Object3D; id: string } | null, dt: number) => void;
      };
      Object.assign(cockpit, {
        shifter: null,
        shifterDebug: { rx: 0, rz: 0, mode: 'h', partId: '', selector: 'N', gear: 0, shifting: false, progress: 1 },
        hasShifterDebug: false,
        poseScratch: { rx: 0, rz: 0 },
      });
      const node = new THREE.Group();
      const lever = new THREE.Object3D();
      lever.name = 'LEVER';
      node.add(lever);
      const v = {
        view: { frame: { balance: partId === 'gl_foot' } },
        build: { uid: `veh_${partId}` },
        sim: { selector: 'D' as const, gear: 1 },
        sys: {
          shiftState: { selector: 'D' as const, fromSelector: 'D' as const, gear: 1, fromGear: 1, progress: 1, shifting: false, duration: 0.25, seq: 1 },
        },
      };
      cockpit.poseShifter(v, { node, id: partId }, 0.016);
      v.sim.gear = 3;
      v.sys.shiftState = { selector: 'D', fromSelector: 'D', gear: 3, fromGear: 1, progress: 0.3, shifting: true, duration: 0.25, seq: 2 };
      cockpit.poseShifter(v, { node, id: partId }, 0.08);
      return { rx: lever.rotation.x, ry: lever.rotation.y, rz: lever.rotation.z };
    };

    const stockPose = testShifterPart('gl_stock');
    const shortPose = testShifterPart('gl_short');
    const footPose = testShifterPart('gl_foot');
    expect(stockPose.rx).not.toBe(0);
    expect(shortPose.rx).not.toBe(0);
    expect(footPose.rx).toBe(0);
    expect(footPose.ry).toBe(0);
    expect(Math.abs(footPose.rz)).toBeGreaterThan(0.05);
    expect(evalFootShifterAngle(1, 0.28)).toBeGreaterThan(0.2);
    expect(evalFootShifterAngle(1, 1)).toBe(0);
  });

  it('B10: all wrecks drivable & takeable, 6-vehicle cap evicts rider-before-carrier with combined toast, and seatless wreck accepts driver seat', () => {
    expect(MAX_OWNED_VEHICLES).toBe(6);

    for (let i = 0; i < 60; i++) {
      const early = wreckFrame(3, i * 17 + 3, 2_000);
      expect(WRECK_FRAME_MIN_M[early] ?? 0).toBeLessThanOrEqual(2_000);
      expect(['rv', 'elephant', 'camel', 'turtle', 'snail']).not.toContain(early);
    }

    const seatless = stockBuild('sedan', { fuel: 0.5 });
    removePart(seatless, 'seat_driver');
    expect(canInstallDriverSeat(seatless)).toBe(true);
    expect(isWreckDrivable(seatless)).toBe(false);
    expect(missingDriveParts(seatless)).toEqual(['驾驶座']);
    expect(missingEssentialParts(seatless, 'zh')).toEqual(['驾驶座']);
    expect(formatMissingParts(['驾驶座', '发动机', '电瓶', '油箱'], 'zh', 3)).toBe('还缺：驾驶座、发动机、电瓶 等4样');

    fitPart(seatless, 'seat_driver', newInstance('seat_bucket'));
    expect(canInstallDriverSeat(seatless)).toBe(false);
    expect(isWreckDrivable(seatless)).toBe(true);

    const mkVeh = (name: string, px: number, carriedBy: ModVehicle | null = null): ModVehicle =>
      ({
        sim: { px, pz: 0 },
        view: { frame: { name: { zh: name, en: name } } },
        carriedBy,
        awake: 0,
      }) as unknown as ModVehicle;

    const v0 = mkVeh('方糖', 0);
    const v1 = mkVeh('皮卡', 20);
    const v2 = mkVeh('面包', 40);
    const v3 = mkVeh('蜗牛', 60);
    const v4 = mkVeh('海龟', 80);
    const farCarrier = mkVeh('大房车', 500);
    const farRider = mkVeh('燕子摩托', 500, farCarrier);
    const newlyClaimed = mkVeh('新废车', 5);

    const chosen = pickExcessOwnedVehicle([v0, v1, v2, v3, v4, farCarrier, farRider], new Set([v0]), 0, 0, MAX_OWNED_VEHICLES);
    expect(chosen).toBe(farRider);

    const ownedList = [v0, v1, v2, v3, v4, farCarrier, farRider, newlyClaimed];
    const removed: ModVehicle[] = [];
    const toasts: string[] = [];
    const wrecks = new Wrecks({
      world: null,
      core: {} as never,
      addVehicle: () => newlyClaimed,
      removeVehicle: (v) => {
        removed.push(v);
        const idx = ownedList.indexOf(v);
        if (idx >= 0) ownedList.splice(idx, 1);
      },
      stowLoot: async () => {},
      ridersOf: () => [],
      restoreRiders: () => {},
      restoreGrimeOf: () => {},
      vehicles: ownedList,
      protectedVehicles: () => new Set([v0]),
      playerPos: () => ({ x: 0, z: 0 }),
      say: (msg) => void toasts.push(msg),
    });

    const liveMap = (wrecks as unknown as { live: Map<string, unknown>; byVehicle: Map<ModVehicle, unknown> }).live;
    const byVeh = (wrecks as unknown as { byVehicle: Map<ModVehicle, unknown> }).byVehicle;
    const entry = { spot: { id: 'site2/w0', s: 1000, siteKind: 'roadside' }, v: newlyClaimed };
    liveMap.set('site2/w0', entry);
    byVeh.set(newlyClaimed, entry);
    expect(wrecks.takeable(newlyClaimed)).toBe(true);

    expect(wrecks.claim(newlyClaimed)).toBe(true);
    expect(removed).toEqual([farRider, farCarrier]);
    expect(ownedList.length).toBe(MAX_OWNED_VEHICLES);
    expect(toasts.at(-1)).toContain('2 辆');
  });
});

// ============================================================================
// C4: 24h Closed-Loop Sun/Moon, Dawn ~150 s & Smooth Morning Tint
// ============================================================================

describe('C4: 24h closed-loop sun/moon orbit, ~150 s dawn transition & smooth morning tint', () => {
  it('has exact 00:00 === 24:00 continuity (0° jump), smooth ~150 s dawn, and zero 12:30 / 22:00 tint discontinuity', () => {
    const s0 = new SkyState();
    const s24 = new SkyState();
    const sPre = new SkyState();
    const sPost = new SkyState();
    DayClock.skyAtHour(0, 58, s0);
    DayClock.skyAtHour(24, 58, s24);
    DayClock.skyAtHour(23.999, 58, sPre);
    DayClock.skyAtHour(0.001, 58, sPost);

    // Exact 00:00 === 24:00 sun & moon vectors (0° jump)
    expect(s0.sunElev).toBeCloseTo(s24.sunElev, 6);
    expect(Math.hypot(s0.sunX - s24.sunX, s0.sunY - s24.sunY, s0.sunZ - s24.sunZ)).toBeLessThan(1e-6);
    expect(Math.hypot(s0.moonX - s24.moonX, s0.moonY - s24.moonY, s0.moonZ - s24.moonZ)).toBeLessThan(1e-6);

    const moonDot = Math.min(1, Math.max(-1, sPre.moonX * sPost.moonX + sPre.moonY * sPost.moonY + sPre.moonZ * sPost.moonZ));
    const sunDot = Math.min(1, Math.max(-1, sPre.sunX * sPost.sunX + sPre.sunY * sPost.sunY + sPre.sunZ * sPost.sunZ));
    expect(Math.acos(moonDot) * (180 / Math.PI)).toBeLessThan(0.1);
    expect(Math.acos(sunDot) * (180 / Math.PI)).toBeLessThan(0.1);

    // Dawn transition ("全黑到鱼肚白", night 1 -> 0, sunElev -13° -> -3°) lasts ~150 s in a 40-min (2400 s) day
    const dayLengthS = 2400;
    const probe = new SkyState();
    let hDawnStart = -1;
    let hDawnEnd = -1;
    let hDuskStart = -1;
    let hDuskEnd = -1;
    for (let step = 0; step < 24 * 240; step++) {
      const h = step / 240;
      DayClock.skyAtHour(h, 58, probe);
      const deg = probe.sunElev * (180 / Math.PI);
      if (h < 12) {
        if (hDawnStart < 0 && deg >= -13) hDawnStart = h;
        if (hDawnEnd < 0 && deg >= -3) hDawnEnd = h;
      } else {
        if (hDuskStart < 0 && deg <= -3) hDuskStart = h;
        if (hDuskEnd < 0 && deg <= -13) hDuskEnd = h;
      }
    }
    const dawnSeconds = (((DayClock.phaseOfHour(hDawnEnd) - DayClock.phaseOfHour(hDawnStart)) + 1) % 1) * dayLengthS;
    const duskSeconds = (((DayClock.phaseOfHour(hDuskEnd) - DayClock.phaseOfHour(hDuskStart)) + 1) % 1) * dayLengthS;
    expect(dawnSeconds).toBeGreaterThan(120);
    expect(dawnSeconds).toBeLessThan(190);
    expect(duskSeconds).toBeGreaterThan(120);
    expect(duskSeconds).toBeLessThan(240);

    // Clock speed curve has no abrupt 4x piecewise snaps across all 24 hours
    let maxSpeedRatio = 1;
    let prevStep = 0;
    for (let i = 0; i < 240; i++) {
      const h0 = (i / 240) * 24;
      const h1 = ((i + 1) / 240) * 24;
      const dp = ((DayClock.phaseOfHour(h1) - DayClock.phaseOfHour(h0)) + 1) % 1;
      if (prevStep > 0) {
        const ratio = Math.max(dp / prevStep, prevStep / dp);
        if (ratio > maxSpeedRatio) maxSpeedRatio = ratio;
      }
      prevStep = dp;
    }
    expect(maxSpeedRatio).toBeLessThan(1.12);

    // Smooth morning tint across 01:00–04:00 fade-in & 10:30–14:30 fade-out, ZERO jump at 12:30 or 22:00
    expect(morningWeightAt(0.5)).toBe(0);
    expect(morningWeightAt(2.5)).toBeCloseTo(0.5, 2);
    expect(morningWeightAt(7.0)).toBe(1);
    expect(morningWeightAt(12.5)).toBeCloseTo(0.5, 2);
    expect(morningWeightAt(15.0)).toBe(0);

    const a = new LightState();
    const b = new LightState();
    for (const h of [12.49, 21.99, 23.99]) {
      const sA = new SkyState();
      const sB = new SkyState();
      DayClock.skyAtHour(h, 58, sA);
      DayClock.skyAtHour((h + 0.02) % 24, 58, sB);
      lightAt(sA.sunElev * (180 / Math.PI), sA.morningWeight, a);
      lightAt(sB.sunElev * (180 / Math.PI), sB.morningWeight, b);
      expect(Math.abs(a.horizon.r - b.horizon.r)).toBeLessThan(0.01);
      expect(Math.abs(a.horizon.b - b.horizon.b)).toBeLessThan(0.01);
    }
  });
});

// ============================================================================
// D1–D8: Forage, Raw Food, Open Crates, Static Merge Parity, Creel & Generator
// ============================================================================

describe('D1–D8: WYSIWYG forage, fruiting rates, raw food sick1/sick2, open crates, D6 merge parity, 5-slot creel & 25 m generator', () => {
  it('D1: 1-fruit WYSIWYG permanent depletion + PickedTable count/mask persistence', () => {
    const berry = FORAGE_KINDS.find((k) => k.id === 'wild_berry')!;
    const total = fruitCountAt(berry, 123456, 0.2, 1.0, 42);
    expect(total).toBeGreaterThanOrEqual(berry.yield[0]);
    expect(total).toBeLessThanOrEqual(berry.yield[1]);

    // Every single pick yields strictly n === 1 even with forage_double + luckyChance
    const perkBonus: PickBonus = { knife: true, trowel: true, sickle: true, level: 18, double: true, star: true, luckyChance: 0.5 };
    expect(pickSpeedFactor(perkBonus)).toBeCloseTo(1.35, 6);
    expect(bonusStarChance(perkBonus)).toBeGreaterThan(0.5);
    const out: PickResult = { n: 0, q: 0, xp: 0 };
    for (let i = 0; i < 30; i++) {
      const res = pickResult(berry, 77, 1000 + i, 1, 0.2, perkBonus, out, i);
      expect(res.n).toBe(1);
    }
    expect(regrown(berry, 1, 100)).toBe(false);

    // PickedTable partial pick, bitmask tracking, permanent depletion & save round-trip
    const pt = new PickedTable();
    const keyPartial = 500_001;
    const keyDepleted = 500_002;
    expect(pt.remaining(keyPartial, 4)).toBe(4);
    expect(pt.pickOne(keyPartial, 4, 1)).toBe(3);
    expect(pt.lastPickedSlot).toBe(1);
    expect(pt.pickOne(keyPartial, 4, 3)).toBe(2);
    expect(pt.pickedCount(keyPartial)).toBe(2);
    expect(pt.pickedMask(keyPartial)).toBe((1 << 1) | (1 << 3));
    expect(pt.get(keyPartial)).toBe(NOT_PICKED);

    expect(pt.pickOne(keyDepleted, 2, 0)).toBe(1);
    expect(pt.pickOne(keyDepleted, 2, 1)).toBe(0);
    expect(pt.remaining(keyDepleted, 2)).toBe(0);
    expect(pt.get(keyDepleted)).toBe(PERMANENT_DEPLETED);
    expect(pt.get(keyDepleted)).toBe(PERMANENT_DEPLETE_DAYS);
    expect(pt.pickOne(keyDepleted, 2)).toBe(-1);

    expect(pt.dropDue(10_000)).toBe(0);

    const restored = new PickedTable();
    restored.load(pt.flat(), pt.flatCounts(), pt.flatMasks());
    expect(restored.remaining(keyPartial, 4)).toBe(2);
    expect(restored.pickedCount(keyPartial)).toBe(2);
    expect(restored.pickedMask(keyPartial)).toBe((1 << 1) | (1 << 3));
    expect(restored.remaining(keyDepleted, 2)).toBe(0);
    expect(restored.get(keyDepleted)).toBe(PERMANENT_DEPLETED);
  });

  it('D2: fruiting share is 0.35 for fruit trees/berry shrubs and 0.40 for ground forage', () => {
    expect(FRUIT_BEAR_SHARE).toBeCloseTo(0.35, 6);
    expect(GROUND_FORAGE_SHARE).toBeCloseTo(0.4, 6);

    for (const id of ['apple_tree', 'persimmon_tree', 'walnut_tree', 'pepper_tree', 'berry_bush', 'rose_bush', 'grape_vine']) {
      expect(plantDef(id).bears?.share, id).toBeCloseTo(0.35, 6);
    }
    const groundPlants = PLANTS.filter((p) => p.layer === 'ground' && p.bears);
    expect(groundPlants.length).toBeGreaterThanOrEqual(20);
    for (const gp of groundPlants) {
      expect(gp.bears!.share, gp.id).toBeCloseTo(0.4, 6);
    }

    const apple = plantDef('apple_tree');
    const porcini = plantDef('porcini_plant');
    let appleBears = 0;
    let groundBears = 0;
    for (let i = 0; i < 1000; i++) {
      const v = (i + 0.5) / 1000;
      if (bearsAt(apple, v)) appleBears++;
      if (bearsAt(porcini, v)) groundBears++;
    }
    expect(appleBears / 1000).toBeCloseTo(0.35, 2);
    expect(groundBears / 1000).toBeCloseTo(0.4, 2);
  });

  it('D3: raw food gives 30% + sick1, fly_agaric/nd_mushroom NEVER downgrade sick2, exempt pantry & meal items stay safe', () => {
    expect(RAW_FOOD_RATIO).toBeCloseTo(0.3, 6);
    expect(rawUnsafeFood(20)).toBe(6);
    expect(rawUnsafeEffect(undefined)).toBe('sick1');
    expect(rawUnsafeEffect('sick1')).toBe('sick1');
    expect(rawUnsafeEffect('sick2')).toBe('sick2');
    expect(SICK1_S).toBe(180);
    expect(SICK_THIRST_MULT).toBe(2);
    expect(SICK_STAMINA_K).toBe(0.5);

    // Unsafe raw kinds (using registered item IDs: wild_apple -> ing_apple, porcini -> ing_porcini)
    for (const id of ['ing_potato', 'ing_apple', 'ing_porcini', 'fish_carp', 'wild_berry', 'persimmon', 'fly_agaric', 'nd_mushroom']) {
      expect(isRawUnsafe(id), id).toBe(true);
    }
    for (const id of RAW_EXEMPT_IDS) {
      expect(isRawUnsafe(id), id).toBe(false);
    }
    expect(isRawUnsafe('dish_steak')).toBe(false);
    expect(isRawUnsafe('food_fish_can')).toBe(false);

    setItemClock({ worldSeconds: 1000 });
    const runConsume = (id: string) => {
      const body = newVitals();
      body.food = 40;
      body.hp = 100;
      const buffsAdded: string[] = [];
      const says: string[] = [];
      const emitted: string[] = [];
      const stubGame = Object.create(ModGame.prototype) as Record<string, unknown> & {
        consume: (inst: ItemInstance) => void;
      };
      Object.assign(stubGame, {
        body,
        vitalsR: undefined,
        done: new Set<string>(),
        buffs: { add: (bid: string) => void buffsAdded.push(bid) },
        ui: { say: (m: string) => void says.push(m) },
        sound: () => {},
        vitHud: { sap: () => {} },
        onDeath: () => {},
        events: { emit: (ev: string) => void emitted.push(ev) },
      });
      stubGame.consume(newItem(id, { t0: 1000 }));
      return { body, buffsAdded, says, emitted };
    };

    const rawPotato = runConsume('ing_potato');
    const potatoGain = rawPotato.body.gains.reduce((sum, g) => sum + g.food, 0);
    expect(potatoGain).toBe(rawUnsafeFood(itemDef('ing_potato').eat!.food));
    expect(rawPotato.body.effects.sick1).toBe(SICK1_S);
    expect(rawPotato.body.effects.sick2).toBeUndefined();
    expect(rawPotato.buffsAdded).toEqual([]);
    expect(rawPotato.says).toContain('生的，煮熟再吃');
    // Verify food gain drains into body.food over gainOver (2.5 s)
    stepVitals(rawPotato.body, { dt: 2.6, sprinting: false, jumped: false, ambientC: 20, warmth: 0, rain: false, sheltered: true });
    expect(rawPotato.body.food).toBeGreaterThan(40 + potatoGain - 0.5);
    expect(rawPotato.body.food).toBeLessThanOrEqual(40 + potatoGain);

    // fly_agaric & nd_mushroom MUST keep sick2 — NEVER downgraded to sick1!
    const agaric = runConsume('fly_agaric');
    expect(agaric.body.effects.sick2).toBeGreaterThan(0);
    expect(agaric.body.effects.sick1).toBeUndefined();
    expect(agaric.body.hp).toBeLessThan(100);

    const ndMush = runConsume('nd_mushroom');
    expect(ndMush.body.effects.sick2).toBeGreaterThan(0);
    expect(ndMush.body.effects.sick1).toBeUndefined();

    // Exempt pantry item (ing_bread) gives full food & zero illness
    const bread = runConsume('ing_bread');
    const breadGain = bread.body.gains.reduce((sum, g) => sum + g.food, 0);
    expect(breadGain).toBe(itemDef('ing_bread').eat!.food);
    expect(bread.body.effects.sick1).toBeUndefined();
    expect(bread.body.effects.sick2).toBeUndefined();

    // Cooked meal (cat === 'meal') delegates cleanly to kitchen via body:ate with zero raw penalty
    const meal = runConsume('dish_steak');
    expect(meal.body.effects.sick1).toBeUndefined();
    expect(meal.emitted).toContain('body:ate');

    // sick1 doubles thirst burn, halves stamina regen, and nd_pills (cureVital) clears it
    const healthy = newVitals();
    healthy.stamina = 20;
    const ill = newVitals();
    ill.stamina = 20;
    eatVital(ill, 0, 0, 'sick1');
    const stepInp = { dt: 4, sprinting: false, jumped: false, ambientC: 20, warmth: 0, rain: false, sheltered: true };
    stepVitals(healthy, stepInp);
    stepVitals(ill, stepInp);
    expect(100 - ill.water).toBeCloseTo((100 - healthy.water) * 2, 2);
    expect(ill.stamina - 20).toBeCloseTo((healthy.stamina - 20) * 0.5, 2);
    cureVital(ill);
    expect(ill.effects.sick1).toBeUndefined();
  });

  it('D5: open crate carries oilcan (Tool), PartInstance & ItemInstance; 1-level empty nesting allowed, 2-level & large rejected; carriedMassOf sums nested mass', () => {
    expect(isOpenStore(OPEN_CRATE_PLASTIC)).toBe(true);
    expect(isOpenStore(OPEN_BOX_CARDBOARD)).toBe(true);
    const crateBoards = boardsOf(OPEN_CRATE_PLASTIC);
    expect(crateBoards.length).toBe(1);
    expect(isAlwaysOpenBoard(crateBoards[0])).toBe(true);
    expect(boardOpen(crateBoards[0], undefined)).toBe(true);

    const crate = newItem(OPEN_CRATE_PLASTIC);
    const emptyInnerBox = newItem(OPEN_BOX_CARDBOARD);
    const nonEmptyInnerBox = newItem(OPEN_BOX_CARDBOARD);
    putInside(nonEmptyInnerBox, newItem('food_chips'), 1000);
    const carriedNonEmptyBox = newItem(OPEN_BOX_CARDBOARD, {
      state: { carried: [{ tool: newTool('oilcan', { litres: 1 }), at: [0, 0.02, 0], yaw: 0 }] },
    });
    const largeBarrel = newItem('junk_barrel');

    expect(accepts(crate, emptyInnerBox)).toBe(true);
    expect(accepts(crate, nonEmptyInnerBox)).toBe(false);
    expect(accepts(crate, carriedNonEmptyBox)).toBe(false);
    expect(accepts(crate, largeBarrel)).toBe(false);

    const storeSys = new NdStore();
    const core = { scene: new THREE.Scene(), origin: { x: 0, y: 0, z: 0 }, place: () => {} };
    const loose = new LooseThings(core as never, new CarMaterials(), () => 0);
    const crateLoose = loose.addItem(crate, 0, 0, 0, 0);
    crateLoose.resting = true;

    let playerHeld:
      | { kind: 'tool'; tool: ReturnType<typeof newTool> }
      | { kind: 'part'; inst: PartInstance }
      | { kind: 'item'; item: ItemInstance }
      | null = null;
    const flashed: string[] = [];
    const ctx = {
      core,
      loose,
      vehicles: [],
      cargo: {
        weigh: () => {},
        boxOf: () => ({ minX: -0.06, maxX: 0.06, minY: 0, maxY: 0.14, minZ: -0.06, maxZ: 0.06 }),
      },
      player: {
        walker: { x: 0, y: 0, z: 1, heading: 0 },
        eye: { x: 0, y: 1.2, z: 1 },
        dir: { x: 0, y: -0.6, z: -0.8 },
        get held() {
          return playerHeld;
        },
        set held(v) {
          playerHeld = v;
        },
        shelver: null as { word: (t: unknown) => string | null; into: (t: unknown, h: unknown) => boolean } | null,
        flashWhy: (w: string) => void flashed.push(w),
        roomFor: () => 1,
        receive: () => 0,
      },
      sound: () => {},
    };
    storeSys.init(ctx as never);
    storeSys.lateUpdate(0.016, ctx as never);

    const oilcan = newTool('oilcan', { litres: 1.5 });
    const brakePart = newInstance('brakes_disc');
    const waterItem = newItem('drink_water');
    const largeEngine = newInstance('eng_v8');
    const target = { kind: 'loose', loose: crateLoose };

    playerHeld = { kind: 'tool', tool: oilcan };
    expect(ctx.player.shelver!.into(target, playerHeld)).toBe(true);
    expect(playerHeld).toBeNull();

    playerHeld = { kind: 'part', inst: brakePart };
    expect(ctx.player.shelver!.into(target, playerHeld)).toBe(true);
    expect(playerHeld).toBeNull();

    playerHeld = { kind: 'item', item: waterItem };
    expect(ctx.player.shelver!.into(target, playerHeld)).toBe(true);
    expect(playerHeld).toBeNull();

    // Large part & 2-level non-empty box rejected
    expect(partDef('eng_v8').carry).toBe('large');
    playerHeld = { kind: 'part', inst: largeEngine };
    expect(ctx.player.shelver!.into(target, playerHeld)).toBe(false);
    expect(playerHeld).not.toBeNull();

    playerHeld = { kind: 'item', item: nonEmptyInnerBox };
    expect(ctx.player.shelver!.into(target, playerHeld)).toBe(true);
    expect(flashed.at(-1)).toContain('不能把装着东西的容器套进去');
    expect(playerHeld).not.toBeNull();

    const carried = (crate.state as { carried?: { tool?: unknown; part?: unknown }[] })?.carried ?? [];
    expect(carried.some((c) => c.tool === oilcan)).toBe(true);
    expect(carried.some((c) => c.part === brakePart)).toBe(true);
    expect(crate.inside).toContain(waterItem);

    const nestedOilcan = newTool('oilcan', { litres: 1.0 });
    const outerWithNested = newItem(OPEN_CRATE_PLASTIC, {
      inside: [
        newItem(OPEN_BOX_CARDBOARD, {
          state: { carried: [{ tool: nestedOilcan, at: [0, 0, 0], yaw: 0 }] },
        }),
      ],
      state: { carried: [{ part: newInstance('brakes_disc'), at: [0, 0, 0], yaw: 0 }] },
    });
    expect(toolMass(nestedOilcan)).toBeGreaterThan(0.5);
    const expectedExtra = partDef('brakes_disc').mass + toolMass(nestedOilcan);
    expect(carriedMassOf(outerWithNested)).toBeCloseTo(expectedExtra, 4);
  });

  it('D6: poseStatic merged vs unmerged world bbox parity across items (incl. creel, crates, side-lie & distant highway coords)', async () => {
    const origin = { x: 45_000, y: 12, z: -320 };
    const core = { scene: new THREE.Scene(), origin, place: () => {} };
    const loose = new LooseThings(core as never, new CarMaterials(), () => 0);

    const specs: { id: string; x: number; y: number; z: number; yaw: number; lie?: 'x' | 'z' }[] = [
      { id: CREEL, x: 45_001.2, y: 12.0, z: -319.5, yaw: 0.73 },
      { id: OPEN_CRATE_PLASTIC, x: 45_003.4, y: 12.0, z: -321.1, yaw: 2.15 },
      { id: 'drink_water', x: 45_002.1, y: 12.4, z: -318.8, yaw: 1.1, lie: 'x' },
      { id: 'food_chips', x: 45_004.0, y: 12.2, z: -320.2, yaw: -0.9, lie: 'z' },
      { id: 'kit_cooler', x: 45_005.5, y: 12.0, z: -319.0, yaw: Math.PI / 3 },
    ];

    const items = specs.map((sp) => {
      const l = loose.addItem(newItem(sp.id), sp.x, sp.y, sp.z, sp.yaw);
      if (sp.lie) l.lie = sp.lie;
      l.resting = true;
      return l;
    });
    await loose.settled();

    const poseStatic = (loose as unknown as { poseStatic: (l: (typeof items)[number]) => void }).poseStatic.bind(loose);
    const unmergedBoxes = new Map<string, THREE.Box3>();
    for (const l of items) {
      poseStatic(l);
      l.obj.updateMatrixWorld(true);
      const box = new THREE.Box3();
      l.obj.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || /^(P_|LID)/.test(o.name)) return;
        m.geometry.computeBoundingBox();
        if (m.geometry.boundingBox) box.union(m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld));
      });
      unmergedBoxes.set(l.uid, box);
    }

    // Build synchronous merged batch via real LooseThings.flushMerge()
    loose.flushMerge();
    const internal = loose as unknown as {
      merged: { boxOf: (id: number) => THREE.Box3 | undefined } | null;
      mergeIds: Map<string, number>;
      matteMerges: Map<number, { merged: { boxOf: (id: number) => THREE.Box3 | undefined }; ids: Map<string, number> }>;
      mergeRoot: THREE.Group;
    };
    const anchor = internal.mergeRoot.position;

    for (const l of items) {
      const expected = unmergedBoxes.get(l.uid)!;
      expect(expected.isEmpty(), l.item?.item).toBe(false);
      let mergedLocal: THREE.Box3 | undefined;
      const stdId = internal.mergeIds.get(l.uid);
      if (stdId !== undefined && internal.merged) mergedLocal = internal.merged.boxOf(stdId);
      if (!mergedLocal) {
        for (const mm of internal.matteMerges.values()) {
          const id = mm.ids.get(l.uid);
          if (id !== undefined) {
            mergedLocal = mm.merged.boxOf(id);
            break;
          }
        }
      }
      expect(mergedLocal, `merged box missing for ${l.item?.item}`).toBeDefined();
      const mergedWorld = mergedLocal!.clone().translate(anchor);
      expect(mergedWorld.min.distanceTo(expected.min), `min mismatch for ${l.item?.item}`).toBeLessThan(1e-3);
      expect(mergedWorld.max.distanceTo(expected.max), `max mismatch for ${l.item?.item}`).toBeLessThan(1e-3);
    }
  });

  it('D7: 5-slot deep hinged creel fits long eels/pike (0 wall poke), rejects 6th & giant fish, Q on jetty throws giant fish without deleting, no popup list', () => {
    expect(CREEL_SLOTS).toBe(5);
    expect(CREEL_DECAY).toBeCloseTo(0.35, 6);
    expect(CREEL_MAX_CARRY).toBe('medium');
    expect(LIDDED.has(CREEL)).toBe(true);
    expect(boardsOf(CREEL)).toBe(CREEL_FLOOR);

    const board = CREEL_FLOOR[0];
    const longFishDefs = FISH.filter((f) => fishCarryOf(f) !== 'large' && f.cm[1] >= 55);
    expect(longFishDefs.length).toBeGreaterThanOrEqual(5);
    for (const f of longFishDefs.slice(0, 12)) {
      const lenM = f.cm[1] / 100;
      const rawBox = { minX: -lenM / 2, maxX: lenM / 2, minY: 0, maxY: 0.12, minZ: -0.07, maxZ: 0.07 };
      const k = creelFitScale(rawBox, board);
      const fit = scaleBox(rawBox, k);
      const st = standing(fit, { x: 0, z: 0, r: Math.PI / 2 });
      const c = Math.abs(Math.cos(st.rect.yaw));
      const s = Math.abs(Math.sin(st.rect.yaw));
      const ex = st.rect.hx * c + st.rect.hz * s;
      const ez = st.rect.hx * s + st.rect.hz * c;
      expect(st.rect.x - ex, f.id).toBeGreaterThanOrEqual(board.x[0] - 0.002);
      expect(st.rect.x + ex, f.id).toBeLessThanOrEqual(board.x[1] + 0.002);
      expect(st.rect.z - ez, f.id).toBeGreaterThanOrEqual(board.z[0] - 0.002);
      expect(st.rect.z + ez, f.id).toBeLessThanOrEqual(board.z[1] + 0.002);
      expect(st.h * 5, f.id).toBeLessThanOrEqual(board.clear + 0.01);
    }

    const smallFishDef = FISH.find((f) => fishCarryOf(f) === 'small')!;
    const giantFishDef = FISH.find((f) => fishCarryOf(f) === 'large')!;
    expect(isLargeFish(`fish_${giantFishDef.id}`)).toBe(true);

    const creel = newItem(CREEL);
    for (let i = 0; i < 5; i++) {
      const fish = newItem(`fish_${smallFishDef.id}`);
      expect(creelRejectReason(creel, fish)).toBeNull();
      expect(putInside(creel, fish, 1000)).toBe(0);
    }
    const sixth = newItem(`fish_${smallFishDef.id}`);
    expect(creelRejectReason(creel, sixth)).toBe('full');
    const giant = newItem(`fish_${giantFishDef.id}`, {
      state: { fish: { cm: giantFishDef.cm[1], kg: kgOf(giantFishDef, giantFishDef.cm[1]), q: 0.9, v: 0, m: 3 } },
    });
    expect(creelRejectReason(creel, giant)).toBe('too_large');

    const fishing = new Fishing();
    const said: string[] = [];
    const flashed: string[] = [];
    const slots: ({ kind: 'item'; item: ItemInstance } | null)[] = [{ kind: 'item', item: creel }, null, null];
    let sel = 0;
    const fakeCtx = {
      player: {
        walker: { x: 0, y: 1, z: 0, heading: 0 },
        eye: { x: 0, y: 2.5, z: 0 },
        dir: { x: 1, y: -0.2, z: 0 },
        slots,
        get sel() {
          return sel;
        },
        get held() {
          return slots[sel];
        },
        select: (i: number) => {
          sel = i;
        },
        roomFor: () => (slots.includes(null) ? 1 : 0),
        receive: (h: { kind: 'item'; item: ItemInstance }) => {
          const i = slots.indexOf(null);
          if (i < 0) return 1;
          slots[i] = h;
          return 0;
        },
        takeOne: (s: number) => {
          slots[s] = null;
        },
        flashWhy: (m: string) => void flashed.push(m),
        target: null,
        shelver: null,
      },
      loose: { list: [] },
      ui: { say: (m: string) => void said.push(m) },
      sound: () => {},
      core: { origin: { x: 0, y: 0, z: 0 } },
    };
    (fishing as unknown as { ctx: unknown; waterNear: () => boolean; waterAhead: () => THREE.Vector3 }).ctx = fakeCtx;
    (fishing as unknown as { waterNear: () => boolean }).waterNear = () => true;
    (fishing as unknown as { waterAhead: () => THREE.Vector3 }).waterAhead = () => new THREE.Vector3(2, 0, 0);

    const whereGiant = fishing.stowCaughtFish(fakeCtx as never, giant, null);
    expect(whereGiant).toBe('hand');
    expect(creel.inside?.length).toBe(5);
    expect(said.at(-1)).toContain(GIANT_FISH_CREEL_HINT);

    // On jetty facing water: giant fish MUST NOT be deleted/released by fishUse.takesQ / drop!
    expect(fishing.fishUse.takesQ!(giant, 1)).toBe(false);
    expect(fishing.fishUse.drop!(giant, 1)).toBe(false);
    expect(slots[1]?.item).toBe(giant);

    // Small fish facing water still releases cleanly via Q
    const smallFish = newItem(`fish_${smallFishDef.id}`);
    slots[2] = { kind: 'item', item: smallFish };
    expect(fishing.fishUse.takesQ!(smallFish, 2)).toBe(true);
    expect(fishing.fishUse.drop!(smallFish, 2)).toBe(true);
    expect(slots[2]).toBeNull();

    expect(CREEL_FULL_HINT).toContain('5');
    const modGameSrc = fs.readFileSync(path.join(ROOT, 'src/game/modcar/ModGame.ts'), 'utf8');
    expect(modGameSrc).not.toMatch(/openList.*fishing_creel|listUi.*fishing_creel/);
  });

  it('D8: 25 m generator alert boundary & silent > 25 m stall', () => {
    expect(GENERATOR_ALERT_RADIUS_M).toBe(25);
    expect(isWithinGeneratorAlertRadius(0, 0, 0, 0)).toBe(true);
    expect(isWithinGeneratorAlertRadius(24.99, 0, 0, 0)).toBe(true);
    expect(isWithinGeneratorAlertRadius(25.0, 0, 0, 0)).toBe(true);
    expect(isWithinGeneratorAlertRadius(25.01, 0, 0, 0)).toBe(false);
    expect(isWithinGeneratorAlertRadius(Number.NaN, 0, 0, 0)).toBe(false);

    expect(generatorAlertGain(0)).toBe(1);
    expect(generatorAlertGain(25)).toBeGreaterThan(0);
    expect(generatorAlertGain(25.01)).toBe(0);
    expect(generatorAlertGain(80)).toBe(0);

    const makeFakeEl = () => {
      const el = {
        id: '',
        className: '',
        textContent: '',
        innerHTML: '',
        style: {} as Record<string, string>,
        classList: { add: () => {}, remove: () => {}, toggle: () => {} },
        appendChild: (c: unknown) => c,
        addEventListener: () => {},
        querySelector: () => null,
        contains: () => false,
        remove: () => {},
      };
      return el;
    };
    const fakeDoc = {
      head: makeFakeEl(),
      getElementById: () => null,
      createElement: () => makeFakeEl(),
    };

    const runDryStallAtDist = (distM: number) => {
      vi.stubGlobal('document', fakeDoc);
      const says: string[] = [];
      const sounds: [string, number | undefined][] = [];
      const genSounds: unknown[] = [];
      const host: WorkshopHost = {
        root: new THREE.Group(),
        loose: { list: [], addItem: () => ({}), addPart: () => ({}), addTool: () => ({}), drop: () => {}, touch: () => {} } as never,
        ui: { root: makeFakeEl(), hudScale: 1, say: (m: string) => void says.push(m) } as never,
        stock: { scrap: 0, components: 0 },
        learned: new Set(),
        origin: { x: 0, y: 0, z: 0 },
        camera: new THREE.PerspectiveCamera(),
        groundAt: () => 0,
        addSolid: () => {},
        addSurface: () => {},
        sound: (n, g) => void sounds.push([n, g]),
        loop: () => {},
        stockChanged: () => {},
        benchMode: () => {},
        genSound: (s) => void genSounds.push(s),
        sparks: () => {},
        iconOf: () => null,
        cardOf: () => emptyCard(),
        crafted: () => {},
        flash: () => {},
      };
      const ws = new Workshop(host, {
        ...WORKSHOP_PLAN,
        spec: ROADSIDE_GENERATOR,
        initLitres: 0.0002,
      });
      ws.gen.on = true;
      const gx = WORKSHOP_PLAN.generator.x;
      const gz = WORKSHOP_PLAN.generator.z;
      ws.update(1.0, new THREE.Vector3(gx + distM, 1.6, gz));
      return { on: ws.gen.on, says, sounds, genSounds };
    };

    const near = runDryStallAtDist(10);
    expect(near.on).toBe(false);
    expect(near.says).toContain('发电机没油了，工坊已断电');
    expect(near.sounds.some(([n, g]) => n === 'gen_cough' && (g ?? 0) > 0)).toBe(true);
    expect(near.sounds.some(([n, g]) => n === 'power_off' && (g ?? 0) > 0)).toBe(true);
    expect(near.genSounds.some((s) => !!s && (s as { stalled?: boolean }).stalled === true)).toBe(true);

    const edgeIn = runDryStallAtDist(24.9);
    expect(edgeIn.on).toBe(false);
    expect(edgeIn.says).toContain('发电机没油了，工坊已断电');

    const edgeOut = runDryStallAtDist(25.1);
    expect(edgeOut.on).toBe(false);
    expect(edgeOut.says).toEqual([]);
    expect(edgeOut.sounds).toEqual([]);
    expect(edgeOut.genSounds.every((s) => s === null)).toBe(true);

    const far = runDryStallAtDist(30);
    expect(far.on).toBe(false);
    expect(far.says).toEqual([]);
    expect(far.sounds).toEqual([]);
    expect(far.genSounds.every((s) => s === null)).toBe(true);
  });
});

// ============================================================================
// E1–E2 & 4 Lossless Save Migrations + WORLD_REV = 28 + D1 Forage Round-Trip
// ============================================================================

describe('E1–E2 & 4 Lossless Save Migrations (WORLD_REV = 28)', () => {
  it('E1: 0 roadway-blocking faces within 3 m of bridge ends across World v10 bridges', () => {
    const bridges: { world: World; river: River }[] = [];
    const feats: WaterFeature[] = [];
    for (const seed of [20261202, 7777, 1337, 4242]) {
      const world = modcarWorld(seed, { worldVersion: 10 }).world;
      world.water.between(0, 60_000, feats);
      for (const f of feats) {
        if (f.kind === 'river' && f.span1 > f.span0) bridges.push({ world, river: f });
      }
    }
    expect(bridges.length).toBeGreaterThanOrEqual(4);

    const st = new SpineSample();
    let totalCheckedBridges = 0;
    let blockingTris = 0;

    for (const { world, river } of bridges.slice(0, 16)) {
      const mesh = buildBridge(world, river);
      totalCheckedBridges++;
      const s0 = river.span0 - 3;
      const s1 = river.span1 + 3;
      const geos = [mesh.geometry, mesh.stone, mesh.concrete].filter((g): g is THREE.BufferGeometry => !!g);

      for (const geo of geos) {
        const pos = geo.getAttribute('position');
        const idx = geo.getIndex();
        const triCount = idx ? idx.count / 3 : pos.count / 3;
        for (let t = 0; t < triCount; t++) {
          const i0 = idx ? idx.getX(t * 3) : t * 3;
          const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
          const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
          const cx = (pos.getX(i0) + pos.getX(i1) + pos.getX(i2)) / 3 + mesh.wx;
          const cy = (pos.getY(i0) + pos.getY(i1) + pos.getY(i2)) / 3 + mesh.wy;
          const cz = (pos.getZ(i0) + pos.getZ(i1) + pos.getZ(i2)) / 3 + mesh.wz;

          for (const endS of [s0, s1]) {
            world.spine.at(endS, st);
            const dx = cx - st.x;
            const dz = cz - st.z;
            const tx = Math.cos(st.phi);
            const tz = Math.sin(st.phi);
            const nx = -tz;
            const nz = tx;
            const along = dx * tx + dz * tz;
            if (Math.abs(along) > 3.0) continue;
            const d = dx * nx + dz * nz;
            const roadY = st.y + st.bank * d;
            const up = cy - roadY;
            if (Math.abs(d) < KERB_AT - 0.05 && up > 0.02 && up < 3.0) {
              blockingTris++;
            }
          }
        }
        geo.dispose();
      }
    }

    expect(totalCheckedBridges).toBeGreaterThanOrEqual(4);
    expect(blockingTris).toBe(0);
  });

  it('E2: 500+ World v10 site objects obey <= 0.6 m elevation drop over 4 m', () => {
    expect(E2_MAX_DROP_4M).toBeCloseTo(0.6, 6);
    const tp = new TerrainPoint();
    let checked = 0;
    let violations = 0;
    const worstSamples: string[] = [];

    for (const seed of [20261202, 7777, 1337, 9001, 5150, 31415, 27182, 8080]) {
      const world = modcarWorld(seed, { worldVersion: 10 }).world;
      const sites: Site[] = [];
      world.sites.between(0, 60_000, sites);
      for (const site of sites) {
        for (const o of site.objects) {
          if (o.kind !== 'stand' && o.kind !== 'wreck' && o.kind !== 'building' && o.kind !== 'prefab') continue;
          if (o.kind === 'wreck' && o.floorY !== undefined) continue;
          if (!(o.kind === 'stand' || (site.kind === 'roadside' && o.kind === 'wreck') || (site.depth > 0 && (o.kind === 'building' || o.kind === 'prefab')))) {
            continue;
          }
          world.shape(o.x, o.z, tp);
          const h0 = tp.h;
          let maxDrop = 0;
          for (let a = 0; a < 8; a++) {
            const ang = (a * Math.PI) / 4;
            world.shape(o.x + Math.cos(ang) * 4, o.z + Math.sin(ang) * 4, tp);
            const drop = Math.abs(tp.h - h0);
            if (drop > maxDrop) maxDrop = drop;
          }
          checked++;
          if (maxDrop > E2_MAX_DROP_4M + 0.02) {
            violations++;
            if (worstSamples.length < 5) {
              worstSamples.push(`seed=${seed} ${site.id}(${site.kind}) ${o.kind} drop4m=${maxDrop.toFixed(3)}`);
            }
          }
        }
      }
      if (checked >= 550) break;
    }

    expect(checked).toBeGreaterThanOrEqual(500);
    expect(violations, `E2 slope violations: ${worstSamples.join('; ')}`).toBe(0);
  });

  it('Lossless Save Migrations #1–#4: migrateUnifiedPetrol, migrateCreelOverflow (incl. nested & vehicle flank), migrateBatteries, WORLD_REV = 28 & D1 forage round-trip', () => {
    expect(WORLD_REV).toBe(28);
    expect(NEWEST_WORLD).toBe(11);

    const store = stubStorage();
    const smallFish = FISH.find((f) => fishCarryOf(f) === 'small')!;
    const giantFish = FISH.find((f) => fishCarryOf(f) === 'large')!;

    const sedan = stockBuild('sedan', { fuel: 0 });
    sedan.parts.fuelTank.fluids.fuel = { petrol: 5, diesel: 8, mix2t: 3 };
    sedan.parts.battery.cond = undefined as unknown as number;
    sedan.parts.battery.fluids.charge = 0.85;

    const degradedBat = newInstance('bat_std', { cond: 0.35 });
    // Simulate legacy pre-B7 save where stored charge exceeded permanent cap batteryCapShare(cond)
    degradedBat.fluids.charge = 0.92;
    const dieselCan = newTool('jerrycan', { litres: 12 });
    dieselCan.fuel = 'diesel';
    const nestedMixCan = newTool('jerrycan', { litres: 4 });
    nestedMixCan.fuel = 'mix2t';
    const crateWithNestedCan = newItem(OPEN_CRATE_PLASTIC, {
      state: { carried: [{ tool: nestedMixCan, at: [0, 0.02, 0], yaw: 0 }] },
    });

    const handCreel = newItem(CREEL);
    handCreel.inside = [
      newItem(`fish_${smallFish.id}`),
      newItem(`fish_${giantFish.id}`),
      newItem(`fish_${smallFish.id}`),
      newItem(`fish_${smallFish.id}`),
      newItem(`fish_${smallFish.id}`),
      newItem(`fish_${smallFish.id}`),
      newItem(`fish_${smallFish.id}`),
    ];

    const nestedCreel = newItem(CREEL);
    nestedCreel.inside = [
      newItem(`fish_${smallFish.id}`),
      newItem(`fish_${smallFish.id}`),
      newItem(`fish_${smallFish.id}`),
      newItem(`fish_${smallFish.id}`),
      newItem(`fish_${smallFish.id}`),
      newItem(`fish_${giantFish.id}`),
    ];
    const outerBoxOnCar = newItem(OPEN_CRATE_PLASTIC);
    outerBoxOnCar.inside = [nestedCreel];

    const genSave = newGenerator(GARAGE_GENERATOR, 0);
    genSave.tank.fuel = { petrol: 1, diesel: 2.5 };

    const legacySave = minimalSave({
      vehicles: [{ build: sedan, x: 100, z: 50, yaw: 0 }],
      player: { x: 100, z: 45, heading: 0 },
      hands: [{ item: handCreel }, { tool: dieselCan }],
      loose: [
        { part: degradedBat, x: 101, y: 0, z: 46, yaw: 0 },
        { item: crateWithNestedCan, x: 102, y: 0, z: 46, yaw: 0 },
        { item: outerBoxOnCar, x: 0, y: 0.4, z: 0, yaw: 0, on: 0 },
      ],
      places: {
        searched: [],
        open: [],
        left: {},
        pumps: { 'site1p/pump0': { petrol: 10, diesel: 7.5, touched: true } },
        taken: [],
      },
      workshop: { gen: genSave },
      finds: [{ s: 5000, kind: 'station', thing: { tool: 'jerrycan', fuel: 'diesel', litres: 8 } } as never],
    });

    const copy = JSON.parse(JSON.stringify(legacySave)) as SaveV1;
    const report1 = migrateSaveData(copy, 10_000);
    expect(report1.fuel.tanks).toBeGreaterThanOrEqual(1);
    expect(report1.fuel.tools).toBeGreaterThanOrEqual(2);
    expect(report1.fuel.pumps).toBe(1);
    expect(report1.fuel.generators).toBe(1);
    expect(report1.fuel.finds).toBe(1);
    expect(copy.vehicles[0].build.parts.fuelTank.fluids.fuel).toEqual({ petrol: 16 });
    expect(copy.places!.pumps['site1p/pump0']).toEqual({ petrol: 17.5, diesel: 0, touched: true });
    expect(copy.workshop!.gen.tank.fuel).toEqual({ petrol: 3.5 });
    expect(copy.hands![1]!.tool!.fuel).toBe(CANONICAL_FUEL);

    expect(report1.battery.defaultedCond).toBeGreaterThanOrEqual(1);
    expect(report1.battery.clampedCharge).toBeGreaterThanOrEqual(1);
    expect(copy.vehicles[0].build.parts.battery.cond).toBe(1);
    const migBat = copy.loose.find((l) => l.part?.part === 'bat_std')!.part!;
    expect(migBat.fluids.charge).toBeCloseTo(0.35, 6);

    expect(report1.creel.creels).toBe(2);
    expect(report1.creel.spilled).toBe(3);
    expect(report1.creel.spilledLarge).toBe(2);
    expect(report1.creel.spilledExcess).toBe(1);
    expect(copy.hands![0]!.item!.inside!.length).toBe(5);

    const sedanHalfW = frameDef('sedan').body.halfWidth;
    const spilledFish = copy.loose.filter((l) => l.item && l.item.item.startsWith('fish_'));
    expect(spilledFish.length).toBe(3);
    const flankFish = spilledFish.find((l) => Math.abs(l.z - 50) >= sedanHalfW + 0.5);
    expect(flankFish).toBeDefined();

    // Idempotent second pass
    const report2 = migrateSaveData(copy, 10_000);
    expect(report2.fuel).toEqual({ tanks: 0, tools: 0, pumps: 0, generators: 0, finds: 0 });
    expect(report2.creel).toEqual({ creels: 0, spilled: 0, spilledLarge: 0, spilledExcess: 0 });
    expect(report2.battery.defaultedCond).toBe(0);
    expect(report2.battery.clampedCharge).toBe(0);

    // Full localStorage loadSave() path + D1 forage slice round-trip at WORLD_REV = 28
    const forageA = new Forage();
    forageA.picked.pickOne(88001, 4, 2);
    forageA.picked.pickOne(88002, 1, 0);
    const regA = new SaveSliceRegistry();
    regA.register(forageA.slice);
    legacySave.slices = regA.snapshot();

    store.set('modcar.save.v2', JSON.stringify(legacySave));
    const loaded = loadSave();
    expect(loaded, `loadSave failed: refusal=${JSON.stringify(loadRefusal())} keys=${[...store.keys()].join(',')}`).not.toBeNull();
    expect(loaded!.world?.rev).toBe(WORLD_REV);
    expect(loaded!.vehicles[0].build.parts.fuelTank.fluids.fuel).toEqual({ petrol: 16 });
    expect(loaded!.vehicles[0].build.parts.battery.cond).toBe(1);
    const loadedOuterBox = loaded!.loose.find((l) => l.item?.item === OPEN_CRATE_PLASTIC && l.on === 0)?.item;
    const loadedNestedCreel = loadedOuterBox?.inside?.find((x) => x.item === CREEL);
    expect(loadedNestedCreel?.inside?.length).toBe(5);
    expect(loaded!.loose.filter((l) => l.item?.item.startsWith('fish_')).length).toBe(3);

    const forageB = new Forage();
    const regB = new SaveSliceRegistry();
    regB.register(forageB.slice);
    regB.restore(loaded!.slices);
    expect(forageB.picked.remaining(88001, 4)).toBe(3);
    expect(forageB.picked.pickedMask(88001)).toBe(1 << 2);
    expect(forageB.picked.remaining(88002, 1)).toBe(0);
    expect(forageB.picked.get(88002)).toBe(PERMANENT_DEPLETED);
  });
});
