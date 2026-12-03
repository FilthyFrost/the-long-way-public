/**
 * ModGame: the game with the modular vehicles (docs/MODCAR.md §8). It starts in the workshop — build a
 * car out of what lies about, then drive out of the door onto the road — and reuses everything the
 * world already has: renderer, environment, terrain and roads, the first-person rig, input and sound.
 *
 * Places: 'garage' (the workshop stage) and 'road' (the world). Driving past the workshop's apron
 * fades out and puts the vehicle on the road with the same build.
 */
import * as THREE from 'three';
import { FirstPersonRig } from '../../core/camera/rig';
import { allInstances, decodeBuild, encodeBuild, missingMounts, newInstance, fitSub, stockBuild, stockTireFor } from '../../core/modcar/build';
import { frameDef } from '../../core/modcar/frames';
import { isManuallyCleanable, partDef, PARTS } from '../../core/modcar/parts';
import { ND_GRINDER } from '../../core/v3/nd/items';
import { cleanerOf, newTool, toolCoolantRatio, toolModelId } from '../../core/modcar/tools';
import { paintHex } from '../../core/modcar/palette';
import { nozzleOf, SPRAY_TIERS, sprayFound, sprayLeft, sprayTier, sprayUse, takesPaint, type SprayResult } from '../../core/modcar/paint';
import { COAT_WET_S, Coats, takesCoat, type Coat } from './coat';
import { itemNow } from './itemTime';
import { gradesOn, isRare, type WreckRoll } from '../../core/modcar/wrecks';
import { CANONICAL_FUEL, mergeLegacyFuel, type Build, type FuelType, type PartDef, type PartInstance, type Text } from '../../core/modcar/types';
import { GroundLand } from '../../core/onfoot/land';
import { SpineSample } from '../../core/world/spine';
import { BiomeBlend } from '../../core/world/spine';
import { groundField } from '../../core/world/groundField';
import { TerrainPoint, World } from '../../core/world/terrain';
import { GroundSample, Surface, SURFACES, type Ground } from '../../core/world/ground';
import { Push, pushOut, shutsSight, Solid } from '../../core/world/solids';
import { AudioEngine } from '../audio';
import { Environment } from '../env/environment';
import { Splashes, type SplashVehicle } from '../env/splash';
import { Hud } from '../hud';
import { hasSystemModifier, InputManager, isTextInputTarget } from '../input';
import type { Params } from '../params';
import { applyGhost, carEnvUniforms, type CarLook } from '../render/carMaterials';
import { RenderCore } from '../render/core';
import { prepareStartupResources, type StartupResourceReceipt } from '../render/startupResources';
import { meadowUniforms, PRESSED } from '../render/meadowMaterial';
import { pressUniforms } from '../render/press';
import { globals, LOCAL_LAMPS } from '../render/shaderlib';
import { STYLE } from '../render/style';
import { LandmarkView } from '../scene/landmarks';
import { GeothermalView } from '../scene/geothermal';
import { SpireView } from '../scene/spires';
import { WonderView } from '../scene/wonders';
import { SpireSolids } from '../../core/world/earth/spires';
import { WaterfallView } from '../scene/waterfalls';
import { SkyFlocks } from '../scene/skyFlocks';
import { FishView } from '../scene/fishView';
import { HeroPeakView } from '../scene/heroPeaks';
import { GlacierView } from '../scene/glaciers';
import { WorldView } from '../scene/worldView';
import { drawnHeight } from '../scene/worldBuild';
import { BeaconView } from '../scene/beacons';
import { cloneModel, frameModel, itemGlb, loadedThumbModels, panelPaint, partModel, preload, seatTyres, standInFrame, toolGlb } from './assets';
import { TONE_COLOUR } from './cards';
import type { Dock } from './held';
import type { Action } from './hudItems';
import { LiquidStream } from './stream';
import { PartThumbs } from './thumbs';
import { SaveShot } from './saveShot';
import { prepareFoleyReferences, type FoleyReferenceReceipt } from './foleyReferenceBank';
import { prepareFoleyPcm, type FoleyPcmReceipt } from './foleyPcmPrepare';
import { prepareEnginePcm, type EnginePcmReceipt } from './enginePcmPrepare';
import { DevPanel, type DevHost, type DevItem, type DevPoint } from './devPanel';
import { Tune } from './devTune';
import { DevWorld } from './devWorld';
import { buildGarage } from './garage';
import { buildGarageStub, type GarageContext, type GarageDevice, type GarageScene } from './garageStub';
import { EngineVoice, loadBank } from './engineAudio';
import { cueKeys, Foley, FOLEY_LOOPS, FOLEY_SHOTS, type FoleyLoop, type FoleyOpts, type FoleyShot, type PanelMaterial } from './foley';
import type { SurfaceId } from '../../core/world/ground';
import { openArchive } from './soundArchive';
import { playUiSfx, uiAudio } from './uiAudio';
import { Ambience, type AmbienceInputs } from './ambience';
import { footfallGain, footingOf, type Footing } from '../../core/audio/footing';
import { pickupOf } from '../../core/audio/cueSpec';
import { BIOMES } from '../../core/world/biomes';
import { GENERATOR_ALERT_RADIUS_M, isWithinGeneratorAlertRadius, salvageOfHeld, Workshop, WORKSHOP_PLAN, type WorkshopPlan, type WorkshopSave } from './workshop';
import { ROADSIDE_GENERATOR } from '../../core/modcar/workshop';
import type { BedPose, RestFx } from './kernel/context';
import { MaterialsHud } from './vitalsHud';
import { blueprintOf, CHAPTER_KM, chapterAtFor, newStock, recipeDef, recipeOfBlueprint, sheetAt, stockOf, type Cost, type Stock } from '../../core/modcar/crafting';
import type { PaintAim, ScrubHit, Scrub, TankPort } from './player';
import { SprayMist } from './sprayMist';
import { modcarWorld, SeamlessGround, SeamlessLand } from './seamless';
import { prefabsAsked } from '../../core/world/prefabs';
import { liftRestoredVehicle, PRUNE_BEHIND_M, pruneSaveBehind, rehome, savedWorldOf, stampWorld, stretchOf, WORLD_CHANGED, worldMoved } from './worldSave';
import { NEWEST_WORLD, type WorldVersion } from '../../core/world/rules';
import { ProvingGround } from '../../core/modcar/proving/layout';
import { ConeField, type ConeBody } from '../../core/modcar/proving/cones';
import { provingSolids } from '../../core/modcar/proving/props';
import { ProvingView } from './provingView';
import { ProvingSession, type SessionHost } from './provingSession';
import { ProvingHud } from './provingHud';
import { PlaceNames } from './placeNames';
import { notifyStartBiome, onPlot } from './garageOutdoors';
import { boxVisibleThroughPortal, computeIndoorPortalState, cullGroupByPortal, portalRectsCoverFullScreen, roofUnderGarage, sphereVisibleThroughPortal } from './garagePortal';
import { crankProblems, driveProblems, runProblems } from '../../core/modcar/rules';
import { SolidSet } from '../../core/world/solids';
import { Grime, unitAt, unitName, type GrimeMask, type GrimeOwner, type Stroke, type UnitLeft } from './grime';
import { FloorGround } from './floorGround';
import { Flakes } from './flakes';
import { triGrid } from '../render/triGrid';
import { forgetMasks, keepMask, keepOnly, keptMask } from './grimeStore';
import { ScrubHud } from './scrubHud';
import type { Cleaner, Tool } from '../../core/modcar/tools';
import { ASSIST_KEYS, ASSIST_LABELS, ASSIST_LABELS_EN, loadAssists, saveAssists, type Assists } from './assists';
import { MainMenu, type MenuHost, type MenuMode, type NewGame } from './menu';
import { GARAGE_SHOWCASE, MenuCamera } from './menuCamera';
import { dict } from './i18n';
import { applyPreset, loadSettings, saveSettings, type Settings } from './settings';
import { setActiveUnits } from '../../core/modcar/units';
import { getActiveKeybinds } from '../keybinds';
import { DIFFICULTY, difficultyOf, vitalsRules, type Difficulty } from '../../core/modcar/difficulty';
import { PLACES_KEEP, lootRules, stampWildFound } from '../../core/modcar/loot';
import { hash2, Rng } from '../../core/math/rng';
import type { PlannedFind, ScheduledThing } from '../../core/modcar/schedule';
import { climateAhead, climateAheadMFor, regionsAlong, type RoadRegion } from '../../core/modcar/lookahead';
import { rescueFinds, stockOf as stockOfFound, supplyFactors, type RescueState, type Stocks } from '../../core/modcar/needs';
import { FOOD } from '../../core/v3/kitchen/pantry';
import { kitBegun, kitHeld, kitOf, kitPicked, KITS, kitsPassed, kitWanting, thingKey, type KitsState, type PlacesAhead } from '../../core/modcar/kits';
import './scheduleCards';
import { HeldThing } from './held';
import { Radio, stationLabel } from './radio';
import { soundTab, type SoundStatus } from './soundTab';
import { clearSave, SAVE_VERSION, writeSave, type SaveV1, type SavedLoose } from './save';
import { freshNow, hasItem, isRawUnsafe, itemDef, itemMass, itemModelOf, itemPaint, newItem, perishEnv, rawUnsafeEffect, rawUnsafeFood, rebaseAllFresh, setPerishEnv, stepPerishBand, type PerishBand } from '../../core/modcar/items';
import { setItemClock } from './itemTime';
import { partLevel, setItemCardFault } from './itemInfo';
import { backInTheWorld } from './save';
import { Sparks, type SparkKind } from './sparks';
import { SeatShake, seatCushion, type ShakeEngine } from './seatShake';
import { ModPad, type PadHost } from './pad';
import { WheelDust } from './wheelDust';
import { tyreLoops } from './tyreSound';
import { itemStandIn, LooseThings, REST_GAP, toolLook, toolModel, type Loose } from './loose';
import { CargoBay, carryOf, massOf } from './cargo';
import { CargoList, type CargoRow } from './cargoList';
import { boxInHand, boxOnMark, boxSource, guardedSource, HandsList, Listing, placeSource, selfSource, setListDesk, vehicleSource, type ListSource } from './listSources';
import { canSprint, crashDamage, cure as cureVital, deathCapOf, drink as drinkVital, drinkBuffDuration, eat as eatVital, fallDamage, has as hasEffect, injure, medicate, mend as mendVital, newVitals, revive as reviveVital, shouldPlaySapAudio, sleep as sleepVitals, sleepHours, softRevive, speedFactor, stepVitals, treat as treatVital, VITALS, type Vitals, type VitalsEvents, type VitalsRules } from '../../core/modcar/vitals';
import { DayClock, SkyState } from '../../core/env/time';
import { buffBodyMods, Buffs, speedBuffFactor } from '../../core/v3/cooking/buffs';
import { airLines, newBodyMods, resetBodyMods } from '../../core/modcar/vitals';
import { bareShell, KEPT_LAMP, KIT_GROUPS, kitStepsOf, mountsFilled, ROAD_MOUNTS, START_FRAME, START_GARAGE_FUEL, START_GARAGE_OIL_L, START_GARAGE_PETROL_L, START_GARAGE_TAPE, START_GARAGE_WATER_L, START_JUNK, startParts, WATER_FULL, type KitGroup, type KitPart } from '../../core/modcar/startKit';
import { CarPage } from './carPage';
import { EquipStudio } from './equipStudio';
import { EquipUi, UnifiedTabBar, type EquipSnapshot, type EquipTabInfo } from './equipUi';
import { DeathCard, VitalsHud } from './vitalsHud';
import { agoText, clearRestores, pushRestore, restorePoints, useRestore } from './restore';
import { JournalBook } from './journal';
import type { NdCamera } from './v3/nd-camera/system';
import { activeSlot, clearSlot, exportSlot, importSlot, rotateBackups, setActiveSlot, slotHasSave, slotMeta, SLOTS, writeSlotMeta } from './slots';
import { cleanLook, DEFAULT_LOOK, type CharacterLook } from '../character/looks';
import type { DrinkLiquid, ItemInstance, ItemState, WearSlot } from '../../core/modcar/items';
import { zoneOf, type ZoneId } from '../../core/modcar/cargo';
import { formatMissingParts, heldName, heldOf, missingEssentialParts } from './player';
import { CarMaterials } from './materials';
import { ModPlayer, type Held, type PlayerHost } from './player';
import { ND_HOLD_S } from './arbiter';
import { glintsOf, WithoutWrecks, WreckGlints, Wrecks, type WreckHost } from './wrecks';
import { isContainer, Places, planPlaces, worldPlan, type PlaceContainer, type PlacesHost } from './places';
import { SiteArt } from './siteArt';
import { Doors } from './doors';
import { solidWithin, type SolidSource } from '../../core/world/solids';
import { SITE_SLOT, type Site, type SiteObject } from '../../core/world/sites';
import { Cockpit, ownDoor, passengerSeat, seatMount, type CockpitHost, type FrontSeat } from './cockpit';
import { DECK, tapeOf } from '../../core/v3/nd/tapes';
import { BATTERY, chargeLeft, ND_BATTERY } from '../../core/v3/nd/battery';
import { isCoolantContaminated } from '../../core/v3/nd/water';
import { applianceOf, appOf, toggle } from '../../core/v3/appliances/appliances';
import { electric, fireOf, setFire } from '../../core/v3/kitchen/kit';
import { abortBrew, working as coffeeWorking } from '../../core/v3/nd/coffee';
import { ND_COFFEE_MACHINE } from '../../core/v3/nd/items';
import { aboardOf, roomRev, type BoardDoor } from '../../core/modcar/aboard';
import { ModUI } from './ui';
import { liftAboveFloor, ModVehicle, visibleUp } from './vehicle';
import type { Appliances } from './v3/appliances/system';
import type { NdStore } from './v3/nd-store/system';
import type { Towing } from './v3/tow/system';
import { ambientHeatFloor, coolLooseEngine, engineHeatOf, HEAT_HOT, HEAT_UNLOCK, heatToCoolantC, type ModEnv } from '../../core/modcar/systems';
import { EngineVfx } from './engineVfx';
import { applyWheelMods } from '../../core/modcar/simlink';
import type { WorldTime } from '../../core/kernel/clock';
import type { GameContext, RadioSet, TabPage } from './kernel/context';
import type { HeldLook } from './kernel/heldUse';
import { Kernel } from './kernel/kernel';
import type { GameModule } from './kernel/modules';
import { HerInGame } from '../character/inGame';
import { ITEM_PATTERN } from '../../core/character/wardrobe';
import type { Wear } from '../character/wardrobeView';

/** converts the rig frame (+x forward, +z right) to a Three.js camera (−z forward, +x right) */
const QFIX = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2);

/** the sound archive's cues fetched as soon as it answers (the rest as they are first played): the car's body, things in the hands, the feet */
const ARCHIVE_WARM: readonly string[] = [
  'door_open', 'door_close', 'hood_open', 'hood_close', 'trunk_open', 'trunk_close', 'handbrake_pull', 'handbrake_release', 'switch',
  'part_pickup:light', 'part_pickup:medium', 'part_pickup:heavy', 'part_setdown:light', 'part_setdown:medium', 'part_setdown:heavy', 'part_install', 'part_remove',
  'step:dirt', 'step:gravel', 'step:concrete', 'step:wood', 'step:carpet', 'step:snow', 'jump', 'jump:dirt', 'land', 'land:dirt',
  'car_getin', 'car_getout', 'crash:small', 'crash:medium', 'gulp', 'eat', 'cap_open', 'pickup:can', 'pickup:bag', 'pickup:bottle', 'pickup:plastic',
  'container_open:wood', 'container_close:wood', 'container_open:crate', 'door_house_open', 'door_house_close',
  'breath_fast', 'breath_slow', 'breath_end', 'heartbeat',
  'skid_asphalt', 'roll_gravel', 'skid_gravel',
  'pour:water', 'pour:fuel',
];
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);

export type ViewMode = 'cockpit' | 'chase' | 'orbit';

export interface ModParams extends Params {
  /** garage (default) or road */
  start: 'garage' | 'road';
  /** a build in the text form of src/core/modcar/build.ts (the road start's vehicle) */
  build: string;
  /** the garage's first project: tutorial (default) or full (everything fitted) */
  project: 'tutorial' | 'full';
  /**
   * how the workshop is laid out for a new game: J5's (docs/V3/plan/growth.md §一 1–3: the Sugar Cube a bare shell, its
   * thirty parts about the room, nothing else but what the start needs) or the one before it (?kit=classic: the car
   * short of four parts, the fun parts on the shelves, the donor pickup, the motorcycle and the motorhome — the older
   * walkthroughs' garage)
   */
  kit: 'j5' | 'classic';
  /** a new game's difficulty (difficulty.ts): the menu's choice, or ?difficulty= (a save keeps its own) */
  difficulty: Difficulty;
  /** a new game's look of her (character/looks.ts): the menu's choice (a save keeps its own; absent: as she was made) */
  look?: CharacterLook;
  /** a new game's driver name (the menu's choice; a save keeps its own) */
  name?: string;
  /** which workshop: the real one (default) or the plain stand-in (?garage=stub) */
  garage: 'workshop' | 'stub';
  /** this is the player's game, kept in the browser (save.ts); not a test drive or the harness's run */
  keep: boolean;
  /**
   * Which version of the world's generator (core/world/rules.ts): the newest for a new game (NEWEST_WORLD: 11, version
   * 10's compact 0–60 km 3-hour arc on a road of belts — core/earth/belts.ts) — the address may ask for an older one
   * (?world=10, the 1.7 km tour; ?world=9, … ?world=1, the worlds before it) — and a save's own for a game gone on with
   */
  world: WorldVersion;
  /** how many regions of the registry the world knows: a save's own count, or the address's (?regions=); absent: the version's own — all there are now, for a new world of version 2 */
  regions?: number;
  /** optional A1 title-screen FOV override in degrees (?titleFov=<deg>, default 48) for wide-angle comparison captures */
  titleFov?: number;
  /** play the sound archive's recordings where it is there (docs/V3/nodes/M4-audio.md); ?archive=0: the game's own synthesized sounds only */
  archive: boolean;
  /**
   * A test lot of prefab buildings along the road (?nd=cabin,motel or ?nd=all: core/world/prefabs.ts, docs/ND/PLAN.md),
   * read from the address every time (a save does not keep it); null: none, the world as it is
   */
  nd: string | null;
}

/** is the page driven by a test harness (Playwright, Puppeteer: navigator.webdriver) */
export function automated(): boolean {
  return typeof navigator !== 'undefined' && navigator.webdriver === true;
}

export function readModParams(base: Params, search: string = window.location.search): ModParams {
  const q = new URLSearchParams(search);
  const start = q.get('start') === 'road' ? 'road' : 'garage';
  const regions = Number(q.get('regions') ?? NaN);
  const rawTitleFov = q.get('titleFov');
  const titleFov = rawTitleFov !== null && rawTitleFov.trim() !== '' ? Number(rawTitleFov) : NaN;
  const rawWorld = q.get('world');
  const world: WorldVersion =
    rawWorld === '1' ? 1
    : rawWorld === '2' ? 2
    : rawWorld === '3' ? 3
    : rawWorld === '4' ? 4
    : rawWorld === '5' ? 5
    : rawWorld === '6' ? 6
    : rawWorld === '7' ? 7
    : rawWorld === '8' ? 8
    : rawWorld === '9' ? 9
    : rawWorld === '10' ? 10
    : rawWorld === '11' ? 11
    : NEWEST_WORLD;
  return {
    ...base,
    start,
    build: q.get('build') ?? 'stock:sedan',
    project: q.get('project') === 'full' ? 'full' : 'tutorial',
    // (a browser driven by the harness — navigator.webdriver — gets the start its older walkthroughs were written for, unless it asks for J5's)
    kit: q.get('kit') === 'classic' || (q.get('kit') !== 'j5' && automated()) ? 'classic' : 'j5',
    difficulty: difficultyOf(q.get('difficulty')),
    garage: q.get('garage') === 'stub' ? 'stub' : 'workshop',
    keep: false,
    world,
    ...(Number.isInteger(regions) ? { regions } : {}),
    ...(Number.isFinite(titleFov) && titleFov >= 20 && titleFov <= 120 ? { titleFov } : {}),
    archive: q.get('archive') !== '0',
    nd: q.get('nd'),
    time: Number.isFinite(base.time) ? base.time : start === 'garage' ? 9.2 : base.time,
    weather: base.weather === 'auto' && start === 'garage' ? 'clear' : base.weather,
  };
}

/** a number 0…1 from a string (the same every time) */
/** where a new game's world seed waits for it (ModGame.newGame: a new world each new game) */
export const NEW_SEED_KEY = 'modcar.newSeed';
/**
 * The developer's keys — the parts bin (`), a new game at once (F9 twice), the numbers line (F3): on the developer's
 * own server and for the harness; in a build made to be played only when the address asks (?dev). docs/V3/plan/
 * finish.md §十四, the list before release.
 */
export const DEV_KEYS: boolean = (() => {
  try {
    if ((import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV) return true;
    return typeof location !== 'undefined' && new URLSearchParams(location.search).has('dev');
  } catch {
    return false;
  }
})();
/** … how she looks in it, the menu's choice (JSON of CharacterLook) */
export const NEW_LOOK_KEY = 'modcar.newLook';
/** … driver display name chosen in the New Game wizard */
export const NEW_NAME_KEY = 'modcar.newName';
/** … and a kept game gone on with from the menu's page of them: the page opened again goes straight on, no title */
export const GO_ON_KEY = 'modcar.goOn';
/** … and its difficulty, the menu's choice (its being there: the page opened again for the new game, no title) */
export const NEW_DIFFICULTY_KEY = 'modcar.newDifficulty';

/** a fire close by warms the air one feels no further than this (°C): a mild room's */
const FIRE_WARMS_TO = 22;
/** how long rust painted over without grinding takes to come all the way back through the coat (world s: three days) */
const COAT_BLEED_S = 3 * 86400;

/**
 * The look at the instruments (docs/V3/plan/finish.md §五): how long the mark rests on the plate before it counts
 * (s), how long off it before it is over, how long the wheel takes to fade and to come back, and how much bigger the
 * plate is then.
 */
const GAUGE_DWELL = 0.12;
const GAUGE_LEAVE = 0.3;
const GAUGE_IN = 0.15;
const GAUGE_OUT = 0.3;
const GAUGE_ZOOM = 1.4;
/**
 * The look at the instruments drawing the view in and fading the wheel: off, as the player chose in the UI restore of
 * 2026-11-26 (docs/V3/plan/finish.md §十八, 界面恢复) — the cab's instruments are read from where one sits, as in Nomad
 * Drive, the view as it is.
 */
const GAUGE_LOOK = false;

/** how long Q is held in a seat before one stands up (s; Nomad Drive's 0.35) */
const STAND_S = 0.35;
/** how long Q is held on foot before the thing in the hands is put out to be placed (a shorter press puts it down) */
const PLACE_HOLD_S = 0.3;
/** how strongly the dirt left shows while a cleaning tool is in the hands (the H pulse's full is 1) */
const GRIME_SHOW_HELD = 0.45;

function hash01(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10007) / 10007;
}

/** a build that has stood about: dust and rust on its body and every part, a little different each */
function weather(b: Build, dirt: number, rust: number, seed: number, crust = 0): void {
  b.dirt = dirt;
  b.rust = rust;
  b.crust = crust;
  for (const [mount, inst] of Object.entries(b.parts)) {
    const k = hash01(`${seed}:${mount}`);
    inst.dirt = Math.min(1, dirt * (0.7 + 0.6 * k));
    inst.rust = Math.min(1, rust * (0.5 + 1.0 * k));
    // (the crust where a barn's years settle: the panels, the bumpers, the lamps; not what was under the bonnet)
    const cat = partDef(inst.part).cat;
    const outside = ['door', 'hood', 'trunk', 'bumperFront', 'bumperRear', 'headlight', 'taillight', 'mirror', 'rim', 'roof'].includes(cat);
    if (crust > 0 && outside) inst.crust = Math.min(1, crust * (0.75 + 0.5 * k));
    for (const sub of Object.values(inst.sub)) {
      sub.dirt = inst.dirt;
      sub.rust = inst.rust * 0.5;
      if (inst.crust) sub.crust = inst.crust * 0.6;
    }
  }
}

/**
 * J5's workshop: where the Sugar Cube's parts that lie on the floor are (x, z, heading; the room's floor, the car
 * at 0.4, −0.25 with its nose to +x and the doors): the engine by its nose, the wheels by the tyre changer, the
 * seats along the shelves, the panels flat in the free end of the room by where one comes in, the bumpers in front
 * of the shelves. The rest go on the rack, the shelves and the charger (the garage's spots).
 */
const START_SPOTS: Record<string, [number, number, number]> = {
  engine: [2.6, -2.55, 0],
  radiator: [2.45, -1.55, 0.35],
  steering: [-1.55, 1.55, 0.4],
  hub_FL: [2.9, 2.35, 0],
  hub_FR: [4.4, 1.6, 0.4],
  hub_RL: [5.2, 3.3, -0.3],
  hub_RR: [5.3, 2.1, 0.2],
  // (the doors on the floor beside the car, each by where it goes)
  door_FL: [0.95, -2.2, 0],
  door_RL: [-0.3, -2.2, 0],
  door_FR: [0.95, 1.5, 3.14],
  door_RR: [-0.3, 1.5, 3.14],
  hood: [-3.3, -2.55, 1.57],
  trunk: [-2.85, -0.25, 1.57],
  seat_driver: [-1.95, 2.35, 2.0],
  seat_pass: [-0.75, 2.95, 1.6],
  seat_rear: [1.35, 3.0, -2.6],
  bumperFront: [-1.1, 3.75, 0],
  bumperRear: [0.6, 3.8, 0],
};

/** a step of the workshop's task board (the corner's list, the chalkboard): J5's with its group, its short word and how far it is */
export interface BoardStep {
  id: string;
  text: string;
  done: boolean;
  group?: KitGroup;
  /** the chalkboard's word for it */
  short?: string;
  /** so many of so many (the wheels 2/4) */
  n?: number;
  of?: number;
}

/** what keeps the cold out without any clothes on (the nightdress: docs/V3/plan/growth.md §四) */
const BASE_WARMTH = 4;

/** the old jacket and shoes one has on where a game does not begin in J5's workshop (and in a save from before J6) */
function oldClothes(): Partial<Record<WearSlot, ItemInstance>> {
  return { jacket: newItem('wear_jacket_torn'), shoes: newItem('wear_shoes_torn') };
}

/** Reserved uLocalLamp slot index for the worn headlamp near-camera flood (slots 0..3 stay for desk/solar lamps). */
export const HEADLAMP_SLOT = 4;

/** Unified dry-battery (100 charge) drain & near-camera flood parameters for worn headlamps (Milestone 3 §6.3). */
export const HEADLAMP_SPEC = {
  lamp_old: { drain: 0.24, range: 6, r: 1.0, g: 0.82, b: 0.50, gain: 2.6, cosOut: 0.42, cosIn: 0.82 },
  lamp_std: { drain: 0.20, range: 10, r: 0.94, g: 0.97, b: 1.0, gain: 4.2, cosOut: 0.48, cosIn: 0.86 },
} as const;

/** what the first project car is missing: the things the checklist asks for, in order */
export const TUTORIAL_MISSING = ['battery', 'hub_FL', 'hub_RR', 'engine'] as const;

/** do two boxes on the plan overlap (a round post taken as its square)? */
function boxesMeet(a: { x: number; z: number; hx: number; hz: number; yaw: number }, b: { x: number; z: number; hx: number; hz: number; yaw: number }): boolean {
  const ext = (o: typeof a, ux: number, uz: number): number => {
    const hz = o.hz === 0 ? o.hx : o.hz;
    const c = Math.cos(o.yaw);
    const s = Math.sin(o.yaw);
    return Math.abs(o.hx * (c * ux + s * uz)) + Math.abs(hz * (-s * ux + c * uz));
  };
  for (const ang of [a.yaw, a.yaw + Math.PI / 2, b.yaw, b.yaw + Math.PI / 2]) {
    const ux = Math.cos(ang);
    const uz = Math.sin(ang);
    if (Math.abs((b.x - a.x) * ux + (b.z - a.z) * uz) > ext(a, ux, uz) + ext(b, ux, uz)) return false;
  }
  return true;
}

/** the tyre the parts bin puts on a rim: its frame's factory tyre, else a road tyre (none on a wheel that is all rubber) */
function devTyreFor(def: PartDef): string | null {
  if (def.cat !== 'rim' || !def.rim?.tire) return null;
  const tag = def.tags?.find((t) => t.startsWith('stock:'));
  return (tag ? stockTireFor(frameDef(tag.slice(6))) : null) ?? 'tire_road';
}

/** something being cleaned (grime.ts): whose it is, its units as last measured, a unit's flash */
interface Cleaning {
  v: ModVehicle | null;
  /** a part lying about (and not on a vehicle) */
  loose: Loose | null;
  owner: string;
  key: string;
  label: string;
  kind: 0 | 1;
  units: UnitLeft[];
  measuredAt: number;
  dirty: boolean;
  flash: number;
  flashUnit: number;
}

/** what comes off as one cleans (linear colours): caked crust, crumbs of dust, rust, the sponge's foam */
const CRUST_BITS = new THREE.Color(0.12, 0.095, 0.07);
const GLASS_CRUST = new THREE.Color(0.16, 0.13, 0.1);
const DUST_BITS = new THREE.Color(0.32, 0.27, 0.21);
const RUST_BITS = new THREE.Color(0.38, 0.12, 0.035);
const FOAM = new THREE.Color(0.85, 0.88, 0.9);
/** how big a turbo is to the ear: 0 the small one … 1 the big one (by its boost) */
function turboSizeOf(partId: string): number {
  const boost = partDef(partId).turbo?.boost ?? 1.28;
  return Math.min(1, Math.max(0, (boost - 1.28) / (1.7 - 1.28)));
}

/** how fast the wipers take the dust off their arcs of the windscreen, sweeping the rain (the body's dirt figure a second) */
const WIPE_RATE = 0.15;

/** a few solids of the game's own (a roadside garage's machines) */
class SolidList implements SolidSource {
  readonly list: Solid[] = [];
  solidsNear(x: number, z: number, r: number, out: Solid[]): void {
    for (const sd of this.list) if (solidWithin(sd, x, z, r)) out.push(sd);
  }
}

export class ModGame implements PlayerHost, CockpitHost, DevHost, SessionHost, GameContext {
  readonly core: RenderCore;
  readonly env: Environment;
  readonly input: InputManager;
  readonly hud: Hud;
  readonly audio = new AudioEngine();
  readonly rig = new FirstPersonRig();
  /** the seat's shake on top of the head's sway: the road, the engine, the knocks (seatShake.ts) */
  readonly shake = new SeatShake();
  /** a gamepad's buttons for the hands, the lists, the bench and the seat (pad.ts; the sticks and the pedals are the shared input's) */
  readonly pad = new ModPad();
  private padHostObj: PadHost | null = null;
  private readonly felt: ShakeEngine = { running: false, rpm: 0, idle: 800, cylinders: 4, misfire: 0 };
  private readonly shakeTyres = [
    { flat: false, tread: 1 },
    { flat: false, tread: 1 },
    { flat: false, tread: 1 },
    { flat: false, tread: 1 },
  ];
  readonly ui = new ModUI();
  readonly mats = new CarMaterials();
  readonly vehicles: ModVehicle[] = [];
  readonly loose: LooseThings;
  /** the things stowed in the vehicles: their floors, where the held thing would go, what the load weighs */
  readonly cargo: CargoBay;
  readonly player: ModPlayer;
  /** the controls in the cab, worked with the mouse from the driver's seat */
  readonly cockpit = new Cockpit(this);
  /** what is in the hands, in first person */
  readonly heldThing: HeldThing;
  /** the player character (docs/V3/plan/character-pv.md): her body, drawn and posed from what the player does */
  readonly her: HerInGame;
  /** the right mouse button is down (take off; with a can, draw it back out) */
  rightButton = false;
  /** the left button, as it is now (in a seat: held on nothing of the cab's, sleep — docs/V3/plan/finish.md §十三) */
  leftButton = false;
  /** G held (by the harness; the keyboard's own is read from the input) */
  dropButton = false;
  /** the body (vitals.ts): life and health, stamina, food, water, energy, temperature */
  body: Vitals = newVitals();
  /** the materials (crafting.ts): shared counts the recycler gives and the bench takes */
  readonly stock: Stock = newStock();
  /** what one has learnt to make (recipe ids): from blueprints, learnt with the right button, kept for good and the same at every bench (docs/V3/plan/finish.md §六 2) */
  readonly learned = new Set<string>();
  /** the blueprint each of the plan's places has been found to have: its place's key → the recipe, and how far down the road it is (m) */
  private readonly sheets = new Map<string, { r: string; s: number }>();
  /** how the sets stand (core/modcar/kits.ts): which of each has been picked up, which step is out to be found */
  readonly kits: KitsState = {};
  /** the finds added to the plan as the game went (a set's steps): kept, and put back into the plan when the game is taken up */
  private readonly addedFinds: PlannedFind[] = [];
  /** what one is all but out of and has been promised at the next place (core/modcar/needs.ts) */
  private readonly rescue: RescueState = {};
  /** what one has of what one lives on, as last counted (stockNow) */
  private stockKept: { t: number; v: Stocks & { tankFrac: number; cansL: number; oilFrac: number; oilCansL: number } } | null = null;
  /** the things of the sets that have been in the hands already (each thing itself: another of its kind is another find) */
  private readonly kitSeen = new WeakSet<object>();
  private kitT = 0;
  /** the workshop's generator, recycler and bench (workshop.ts; in the garage) */
  workshop: Workshop | null = null;
  /** the workshop as last seen (kept through a trip down the road) */
  private workshopKept: WorkshopSave | undefined;
  private matHud: MaterialsHud | null = null;
  /** the grime masks of what is being cleaned (grime.ts) */
  private grime: Grime | null = null;
  /** the coats of paint sprayed on (coat.ts) */
  private coats: Coats | null = null;
  /** how much of each coated part is covered, as last measured, and when */
  private readonly coatCover = new Map<string, { dry: number; wet: number; at: number }>();
  /** the ring on the surface where the spray would land (the nozzle's size) */
  private sprayRing: THREE.Mesh | null = null;
  private readonly sprayColour = new THREE.Color();
  /** what is being cleaned: its units as last measured, when, a unit's flash as it comes clean */
  private readonly cleaning = new Map<string, Cleaning>();
  /** looks that came clean all over: their flash fading */
  private readonly lookFlashes: { look: CarLook; t: number }[] = [];
  /** H: the dirt still left lit up (s to go) */
  private grimeShowT = 0;
  /** the dirt's light now (0…GRIME_SHOW_HELD), when the left button was last down, whether it is down */
  private showK = 0;
  private showDownAt = -1e9;
  leftDown = false;
  private flakes: Flakes | null = null;
  private scrubHud: ScrubHud | null = null;
  private readonly gcV = new THREE.Vector3();
  private readonly gcM = new THREE.Matrix4();
  /** the scrub's sound: its loop (kept through a pause), its level smoothed, how long the tool has been still */
  private scrubLoop: FoleyLoop | '' = '';
  private scrubGain = 0;
  private scrubStill = 1;
  private flakeTickT = 0;
  private warmedScrub = false;
  /** active power-tool (grinder/polisher) surface state, feedback, foley loop watchdog & zero-alloc hot-loop scratch */
  private toolScrubHit: ScrubHit | null = null;
  private toolScrubActive = false;
  private toolScrubMode: 'grind' | 'polish' | null = null;
  private toolShake = 0;
  private toolShakeSmooth = 0;
  private toolRumbleLo = 0;
  private toolRumbleHi = 0;
  private toolFoleyKind: 'scrape_rust' | 'scrape_metal' | null = null;
  private toolFoleyGain = 0;
  private toolFoleyTimer = 0;
  private grinderFlakeAcc = 0;
  private readonly grimeLeftBuf = { dirt: 0, crust: 0, rust: 0 };
  private readonly toolLoopOpts: FoleyOpts = { gain: 0, rate: 1 };
  private readonly measureOnlyBuf: [number] = [0];
  private readonly strokeBuf: Stroke = {
    a: new THREE.Vector3(),
    b: new THREE.Vector3(),
    normal: new THREE.Vector3(),
    side: new THREE.Vector3(),
    half: 0.05,
    soft: 0.006,
    depth: 0.03,
    take: [0, 0, 0],
    wet: 0,
    round: false,
  };
  private readonly scrubHudProj = new THREE.Vector3();
  private readonly scrubHudAt = { x: 0, y: 0 };
  private readonly scrubHudCursor = { x: 0, y: 0 };
  private readonly scrubHudWhat = { key: '', name: '', clean: 0, done: false };
  /** the spray can's mist (sprayMist.ts) */
  private mist: SprayMist | null = null;
  /** sprayed last frame (the valve opened, the hiss is on) */
  private sprayWas = false;
  /** the spray can in the hands last frame, and when each can was last shaken */
  private heldCanUid = '';
  private readonly shookAt = new Map<string, number>();
  private warmedSpray = false;
  /** said once: out of the yard onto the road */
  private saidOnRoad = false;
  private readonly nozV = new THREE.Vector3();
  private readonly nozD = new THREE.Vector3();
  private readonly canUp = new THREE.Vector3();
  /** at the bench: how far the view has gone over to it (0 … 1) */
  private benchB = 0;
  /** A4: most recently opened/active workshop so the 0.25 s camera retract on exit never snaps to the 0 km starting garage */
  private lastBenchWs: Workshop | null = null;
  private readonly benchEye = new THREE.Vector3();
  private readonly benchAt = new THREE.Vector3();
  private readonly benchM = new THREE.Matrix4();
  private readonly benchQ = new THREE.Quaternion();
  private readonly wsEye = new THREE.Vector3();
  private devicesAll: GarageDevice[] | null = null;
  private vitHud: VitalsHud | null = null;
  private death: DeathCard | null = null;
  /** since one died (s; −1 alive); since the last restore point (s) */
  private deadT = -1;
  private restoreT = 0;
  /** sprinting now (blended for the view's widening) */
  private sprintB = 0;
  /** ND toggle sprint on foot (Left Shift toggles; clears when movement stops or stamina runs out) */
  private sprintToggle = false;
  private shiftWasDown = false;
  /** ND eye zoom on foot (Hold RMB: 75 deg -> 50 deg in 0.49 s) */
  private eyeZoomT = 0;
  /** Q hold on foot: tap = soft toss 4 m/s, hold = charge throw 4 -> 14 m/s (-1: not pressed) */
  private qHoldT = -1;
  /** manual wiper mode while seated ('auto' lets rain drive wipers; K cycles off -> slow -> fast -> off) */
  private manualWiper: 'auto' | 'off' | 'slow' | 'fast' = 'auto';
  /** ignition auto-crank latch started by tapping I */
  private autoCrank = false;
  /** whether the driving key hints column is shown while seated (F1 toggles) */
  private driveHintsOn = true;
  /** the view narrowed by the thing in the hands (kernel/heldUse.ts look().fov): how far in (eased 0 … 1), and to what */
  private heldZoomB = 0;
  private heldFov = 0;
  private jumpsSeen = 0;
  /** what is in a vehicle, as a list (Tab): the vehicle it is open on, the row picked */
  private cargoList: CargoList | null = null;
  /** Arctic Drive 3D character equipment screen (Tab -> 'self') + zero-teleport studio pass + shared Tab bar */
  readonly equipStudio: EquipStudio;
  private equipUi: EquipUi | null = null;
  private tabBar: UnifiedTabBar | null = null;
  /**
   * Beside a vehicle's list, what one has in the hands and the slots (docs/V3/nodes/M1-interact.md): its own
   * panel, its own row picked; `listSide` 0 when it is the one being worked (E puts the picked thing in), 1 the
   * vehicle's (E takes out)
   */
  private cargoListL: CargoList | null = null;
  private handsList: HandsList | null = null;
  private readonly listingL = new Listing();
  private listSelL = 0;
  private listSide: 0 | 1 = 1;
  private listV: ModVehicle | 'self' | PlaceContainer | ListSource | null = null;
  /** the Tab screen's pages beside the lists (GameContext.addTabPage: the recipes, the compendium), and the one open (−1: none) */
  private readonly tabPages: TabPage[] = [];
  private tabAt = -1;
  /** where the thing in the hands has the view look this frame (a rod with a fish on), or null (kernel/heldUse.ts look()) */
  private heldLookNow: HeldLook | null = null;
  private listSel = 0;
  /** the liquid going in from a can at a filler */
  readonly stream: LiquidStream;
  /** rain bursting on the ground and on the vehicles' tops */
  readonly splashes: Splashes;
  /** metal on the road */
  readonly sparks: Sparks;
  /** the dust the wheels throw up (wheelDust.ts) */
  readonly dust: WheelDust;
  /** world-space restrained mechanical engine black smoke & worn tailpipe VFX */
  readonly engineVfx: EngineVfx;
  /** the assists (F2) */
  readonly assists: Assists = loadAssists();
  private readonly sparkDue = new Map<ModVehicle, number>();
  /**
   * Where one is: in the workshop's yard ('garage') or out on the road. With the workshop a place in the world
   * (`seamless`, docs/MODCAR.md §17) it is only where one is, worked out every frame; with the stand-in garage
   * (?garage=stub) it is which of the two stages is loaded.
   */
  place: 'garage' | 'road';
  /** the workshop is a place in the world: one world, the road beginning at its gate, nothing faded or thrown away */
  readonly seamless: boolean;
  /** what the vehicles keep out of in the world: what stands by the road, and each other (not the garage's walls: keepIn) */
  private readonly vehicleSolids = new SolidSet();
  /** the wrecks by the road as vehicles one can take apart (wrecks.ts, docs/MODCAR.md §19); made with the world */
  wrecks: Wrecks | null = null;
  /** a rare part on a wreck catching the light */
  private glints: WreckGlints | null = null;
  /** the places by the road: their containers, pumps and things lying about (places.ts, docs/MODCAR.md §20) */
  places: Places | null = null;
  /** … and their things drawn as our models (siteArt.ts) */
  siteArt: SiteArt | null = null;
  /** … their buildings' doors (doors.ts) */
  doors: Doors | null = null;
  /** when the wrecks about were last looked over for a find close by (s), and the glint's level from it */
  private greetT = 0;
  private glintGain = 0;
  /** sounds to render before they are wanted, one a frame (a render can take tens of milliseconds) */
  private readonly warmQueue: [FoleyShot | FoleyLoop, FoleyOpts][] = [];
  private warmedTyres = false;
  /** the tyres' rolls rendered (the first time one sits in a vehicle) */
  private warmedRolls = false;
  /** how much of the shared road-noise bed the tyres' own sounds leave (tyreSound.ts), this frame */
  private roadLeft = 1;
  /** the tyres' loops this frame (tyreSound.ts) */
  private tyreNow: ReturnType<typeof tyreLoops> | null = null;
  private warmedWrecks = false;
  garage: GarageScene | null = null;
  /** baseline difficulty (difficulty.ts): single 'standard' baseline */
  difficulty: Difficulty = 'standard';
  /** how she looks (character/looks.ts): a save's own, else the new game's */
  look: CharacterLook = { ...DEFAULT_LOOK };
  /** driver display name chosen in the New Game wizard */
  playerName = '';
  /** seamless 3D Title / Character Creator / Enter-Play camera controller */
  readonly menuCam = new MenuCamera();
  /** A1: menu camera's own tracked FOV so walking FOV never overwrites it */
  private menuCamFov: number | null = null;
  private lastTitleFovDeg: number | null = null;
  /** B2: short debounce timestamps (ms) preventing stacked lid-open / loot_reveal audio on simultaneous opens */
  private lastLidOpenSoundAt = -1e9;
  private lastRevealSoundAt = -1e9;
  private creatorUsingStudio = false;
  private leavingToTitle = false;
  /** true once the player has entered play at least once in this page session (enables instant in-place resume from title) */
  private sessionPlayed = false;
  private resizeTimer: ReturnType<typeof setTimeout> | null = null;
  private lastUiDt = 1 / 60;
  /** seconds played (the menus and the nights slept through are none of it): kept with the game, shown on its card */
  playS = 0;
  /** the compendium's record beside the fish (journal.ts), and what the systems read of it (GameContext.journalBook) */
  readonly journal = new JournalBook();
  readonly journalBook = ((g: ModGame) => ({
    get rev(): number {
      return g.journal.rev;
    },
    sections: () => g.journal.sections(),
    picture: (key: string): Promise<string | null> => g.systems.get<NdCamera>('nd-camera')?.store.url(key) ?? Promise.resolve(null),
  }))(this);
  /** the card of the place the game is kept in is to be written again, with a picture of the next frame drawn */
  private cardDue = false;
  private cardShot: SaveShot | null = null;
  private cardShotVersion = 0;
  /** what a good meal or drink leaves behind for a while (core/v3/cooking/buffs.ts), and what it does to the body this step */
  readonly buffs = new Buffs();
  private readonly bodyMods = newBodyMods();
  /** the main menu (menu.ts): the title as the page opens, the pause in play */
  readonly menu: MainMenu;
  /** 100% real studio-recorded UI audio service (exposed for diagnostics & verification) */
  readonly uiAudio = uiAudio;
  /** the player's settings (settings.ts) */
  settings: Settings = loadSettings();
  /** the game is being played (false while the title stands over a game not yet begun or gone on with) */
  private played = true;
  /** the key card is owed: the very first start, shown once the game begins */
  private helpDue = false;
  /** the body's rules at it */
  private vitalsR: VitalsRules = VITALS;
  /** how the workshop was laid out when the game began (ModParams.kit; a save from before J5: the classic one) */
  kit: 'j5' | 'classic' = 'j5';
  world: World | null = null;
  worldView: WorldView | null = null;
  landmarks: LandmarkView | null = null;
  /** a geothermal place's springs, vents, geyser and steam (V5, scene/geothermal.ts) */
  geothermal: GeothermalView | null = null;
  /** a place's spires: a pillar mountain's pillars, a karst's towers, a coast's sea stacks (V5, scene/spires.ts) */
  spires: SpireView | null = null;
  /** (G8) the great forms' water: a salt pan's mirror, a caldera's lake (scene/wonders.ts) */
  wonders: WonderView | null = null;
  /** a place's waterfalls down its steep land: a gorge's, a fjord's, a table mountain's (V5, scene/waterfalls.ts) */
  waterfalls: WaterfallView | null = null;
  /** the flocks of the sky far off: murmurations, skeins of geese, gulls, swifts, egrets (V7, scene/skyFlocks.ts) */
  skyFlocks: SkyFlocks | null = null;
  /** the fish in the shallow water near the car, and their leaps (V7, scene/fishView.ts) */
  fish: FishView | null = null;
  /** a stratovolcano's or a horn's own peak far off ahead (V9, scene/heroPeaks.ts) */
  heroPeaks: HeroPeakView | null = null;
  /** a glacier place's tongues of ice down its mountains (V9, scene/glaciers.ts) */
  glaciers: GlacierView | null = null;
  beacons: BeaconView | null = null;
  ground: Ground;
  /** the vehicle the player sits in (null on foot) */
  seated: ModVehicle | null = null;
  /** which front seat of it (docs/V3/nodes/M1-interact.md): from the passenger's one drives nothing */
  seatAt: FrontSeat = 'driver';
  /** the eye on its way between the seats: 0 the driver's, 1 the passenger's */
  private seatSlide = 0;
  private seatedFrames = 0;
  private sapSoundAt = -Infinity;
  private readonly solidClamp = { x: 0, y: 0, z: 0 };
  private readonly seatEye = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
  /** the vehicle the camera and the sound follow (the one last sat in) */
  focus: ModVehicle | null = null;
  viewMode: ViewMode;
  /** crouching on foot (C): kept until C again, or a seat taken */
  crouch = false;
  readonly orbit = { yaw: 0.6, pitch: 0.25, dist: 7, target: 0.8 };
  time = 0;
  /** checklist progress for the garage's first build */
  readonly done = new Set<string>();
  private fadeT = -1;
  private garageCtx: GarageContext | null = null;
  private readonly gs = new GroundSample();
  private readonly bl = new BiomeBlend();
  /** the mix the sky and the weather take: over a wider band about a border than the ground's (docs/V3/plan/finish.md §十二 4) */
  private readonly blSky = new BiomeBlend();
  /** the scenic stretches' names on the screen as one drives into them (a world of version 3) */
  private readonly placeNames = new PlaceNames();
  private readonly pr = { s: 0, d: 0 };
  private readonly chasePos = new THREE.Vector3();
  private readonly chaseTarget = new THREE.Vector3();
  private chaseInit = false;
  /** a part just went on or came off: the view nods down a touch with its weight, then back (0-1) */
  private thunk = 0;
  private readonly basis = new Float64Array(9);
  private readonly qa = new THREE.Quaternion();
  private readonly qb = new THREE.Quaternion();
  private readonly eyeP = { x: 0, y: 0, z: 0 };
  /** pedals set by a script (the journey test, screenshots) instead of the keyboard */
  scripted: { steer: number; throttle: number; brake: number; handbrake: number } | null = null;
  private hbHeld = 0;
  private hbWasDown = false;
  private hbIgnore = false;
  readonly ready: Promise<void>;
  startupResources: StartupResourceReceipt | null = null;
  private readonly startupRetentions: Array<() => void> = [];
  private batchSubstep = false;
  private populated = false;
  private cloudsPrepared = false;
  private garagePortalCulled = false;
  private garageOutdoorsDirty = false;
  private garagePortalLayerCulled = false;
  private portalCacheKey = '';
  private readonly tmpVehicleCenter = new THREE.Vector3();

  /** the developer's dials (devTune.ts) and the world tools that apply them */
  readonly tune: Tune;
  readonly devTools: DevWorld;

  // ------------------------------------------------------------------ the V3 kernel (docs/V3/nodes/N0-foundation.md)
  // What a V3 system plugs into. The game itself is the context every system is handed (kernel/context.ts);
  // the kernel's six parts stand here under the names the context gives them.

  /** the kernel: its parts, and what is done with them at the game's fixed moments (kernel/kernel.ts) */
  readonly kernel = new Kernel({
    now: () => performance.now(),
    // (a fault set apart is said in a line, but not into a screenshot)
    say: (text, seconds) => {
      if (!this.params.shot) this.ui.say(text, seconds);
    },
  });
  /** what happened, said and heard: the systems' events and the game's own (kernel/context.ts lists those) */
  readonly events = this.kernel.events;
  /** the systems and their hooks in the frame (preStep, step, lateUpdate), each timed against its budget */
  readonly systems = this.kernel.systems;
  /** each system's part of the save */
  readonly slices = this.kernel.slices;
  /** the world's time: saved, never backwards; it follows the hour the environment shows */
  readonly clock: WorldTime = this.kernel.clock;
  /** (things that go off read the same clock: itemTime.ts) */
  private readonly itemClockSet = setItemClock(this.kernel.clock);
  /** (a system's lines on an item's card that throw are reported like its other faults: itemInfo.ts) */
  private readonly cardFaultSet = setItemCardFault((where, e) => this.kernel.report(where, e));
  /** things in the world the mark finds and E works, from the systems (the player's pick asks it) */
  readonly interact = this.kernel.interact;
  /** the systems' tabs of the developer's panel */
  readonly devTabs = this.kernel.devTabs;
  /** the payload of body:drank, used again every frame a drink flows */
  private readonly drankEvent: { liquid: DrinkLiquid; litres: number } = { liquid: 'water', litres: 0 };

  constructor(
    canvas: HTMLCanvasElement,
    readonly params: ModParams,
    /** a game in progress to go on with (save.ts), or null for a new one */
    private readonly restore: SaveV1 | null = null,
    tune?: Tune,
    /** the V3 modules to install (the page hands in the ones kernel/discovery.ts found; none: the game as it is without them) */
    modules: readonly GameModule[] = [],
  ) {
    if (tune) this.tune = tune;
    else {
      this.tune = new Tune();
      this.tune.applyAll();
    }
    // Honor explicit URL ?quality=low|med|high|ultra override in memory without clobbering saved localStorage settings
    if (typeof location !== 'undefined' && new URLSearchParams(location.search).has('quality')) {
      this.settings = applyPreset(this.settings, params.quality);
      if (params.shot) this.settings.renderScale = 1;
    }
    const st = this.settings;
    const shadowSize = st.shadowQuality === 'high' ? 2048 : st.shadowQuality === 'med' ? 1024 : st.shadowQuality === 'low' ? 512 : 0;
    const density = st.grassDensity === 0 ? 0 : st.grassDensity === 1 ? 0.45 : st.grassDensity === 2 ? 0.72 : 1.0;
    this.core = new RenderCore(canvas, params.quality, {
      renderScale: st.renderScale,
      shadowSize,
      paintRadius: st.paintStyle,
      smaa: st.smaa,
      viewScale: st.viewDistance,
      density,
      bloom: st.bloom,
      waterMirror: st.waterMirror,
    });
    this.menuCam.groundHeight = (x, z) => this.groundAt(x, z);
    this.core.usePost = params.post;
    this.viewMode = params.view === 'chase' ? 'chase' : params.view === 'orbit' ? 'orbit' : 'cockpit';
    // (ModUI shows this game's own key card; the numbers line only with ?hud=1, F3 toggles it)
    this.hud = new Hud(typeof location !== 'undefined' && new URLSearchParams(location.search).get('hud') === '1', '');
    this.input = new InputManager(canvas);
    this.input.lookScale = this.settings.look;
    this.audio.setVolume(this.settings.volume);
    this.menu = new MainMenu(this.ui.root, this.menuHost());
    this.input.freeLook = true;
    this.env = new Environment(this.core, params.seed, { hour: params.time, weather: params.weather, stage: params.wstage, slow: true, world: params.world });
    this.env.shotMode = params.shot;
    // (the graphics card's context lost — a driver restarted, the machine woken: the game is kept as it is and said so;
    // given back, the page is opened again on the kept game, which makes everything of the picture anew)
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.save();
      this.saveOff = true;
      this.ui.say('显卡的画面丢了，进度已经存好，正在恢复……', 30);
    });
    canvas.addEventListener('webglcontextrestored', () => {
      if (!this.params.shot) location.reload();
    });
    this.devTools = new DevWorld(this, this.tune);
    this.orbit.yaw = (params.orbit[0] * Math.PI) / 180;
    this.orbit.pitch = (params.orbit[1] * Math.PI) / 180;
    this.orbit.dist = params.orbit[2];
    this.orbit.target = params.orbit[3];
    this.place = params.start;
    this.kit = restore ? (restore.kit === 'j5' ? 'j5' : 'classic') : params.kit;
    this.setDifficulty(restore ? difficultyOf(restore.difficulty) : difficultyOf(params.difficulty));
    this.setLook(restore ? restore.look : params.look);
    this.playerName = (restore?.name ?? params.name ?? '').trim().slice(0, 18);
    this.playS = restore?.playS ?? 0;
    this.journal.load(restore?.journal);
    this.input.invertY = this.settings.invertY;
    this.seamless = params.start === 'garage' && params.garage !== 'stub';
    if (params.start === 'garage') {
      this.garage = params.garage === 'stub' ? buildGarageStub(this.core) : buildGarage(this.core);
      this.ground = this.garage.ground;
      // (J5: the doors open once the car can start and drive)
      this.garage.doorLock = () => (this.kitReady() ? null : { zh: '车还开不了', en: 'The car cannot drive yet' });
    } else {
      this.makeWorld();
      this.ground = this.floored(this.proving!);
    }
    // the workshop in the world: the world made with it, the garage's ground on its plot, the world's beyond
    if (this.seamless && this.garage) {
      this.makeWorld();
      this.ground = this.floored(new SeamlessGround(this.garage.ground, this.proving!));
    }
    // (out in the world a thing let fall lands on the ground as it is drawn, or on a floor/bench above it — a porch, a jetty's deck, a roadside bench)
    this.loose = new LooseThings(this.core, this.mats, (x, z, fromY) =>
      this.garage && (!this.seamless || onPlot(x, z))
        ? this.garage.surfaceAt(x, z, fromY)
        : Math.max(this.drawnGroundAt(x, z), this.looseFloors().floorTop(x, z, fromY), this.roadSurfaceTop(x, z, fromY)),
    );
    // (things put on a vehicle ride with it)
    this.loose.carriers = () => this.vehicles;
    // (what a thing let go may not come down in: the walls, the props, the vehicles' bodies — Nomad Drive's drop)
    this.loose.solidsNear = (x, z, r, out) => this.player?.walker.solids.solidsNear(x, z, r, out);
    this.cargo = new CargoBay(this.core, this.loose);
    this.heldThing = new HeldThing(this.core);
    this.her = new HerInGame(this.core);
    this.her.setLook(this.look);
    this.equipStudio = new EquipStudio(this.core, this.her);
    uiAudio.attach(this.audio, params.archive !== false);
    this.stream = new LiquidStream(this.core.scene);
    this.splashes = new Splashes(this.core.renderer, this.core.scene);
    this.sparks = new Sparks(this.core);
    this.dust = new WheelDust(this.core.origin);
    this.core.scene.add(this.dust.mesh);
    this.engineVfx = new EngineVfx(this.core.origin, {
      joltDriver: (veh, strength) => {
        if (this.seated === veh) this.shake.kick(strength, -1.7, 1.3);
      },
    });
    this.core.scene.add(this.engineVfx.plumeMesh);
    this.grime = new Grime(this.core.renderer);
    this.coats = new Coats(this.core.renderer);
    this.sprayRing = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 48), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, depthWrite: false, toneMapped: false }));
    this.sprayRing.visible = false;
    this.sprayRing.renderOrder = 5;
    this.core.scene.add(this.sprayRing);
    this.flakes = new Flakes(this.core.scene);
    this.mist = new SprayMist(this.core.scene);
    const land = this.garage ? this.garage.land : new GroundLand(this.world!);
    this.player = new ModPlayer(this.seamless && this.garage ? new SeamlessLand(this.garage.land, this.proving!) : (this.proving ?? land), this);
    // Nomad Drive on-foot physics (ND_FOOT) are configured by ModPlayer's constructor (walk 2.75, sprint 5.0, crouch 1.5/2.0).
    // Right-side item info cards stay enabled by default (do not let legacy pre-ignition KeyI localStorage '0' brick them).
    this.player.cardsOn = true;
    if (this.garage) this.player.addSolids(this.garage.solids);
    if (!this.garage || this.seamless) this.worldSolids();
    // the V3 kernel: its clock set (a journey begins at the hour the page starts at; a save with a clock goes on
    // from its own) and the modules installed before anything is stepped; their systems are set up once the
    // garage, the vehicles and the things lying about are there, and then the save's slices are read
    this.kernel.install(modules, this, this.env.clock.hourAt(0), this.restore);
    // ("这辆车": the first page of the Tab screen — what the vehicle one stands by still lacks)
    this.carPage = new CarPage({
      root: this.ui.root,
      car: () => {
        const v = this.carBy();
        if (!v) return null;
        // (the parts lying within thirty metres of it, not fitted: their sorts)
        const near = new Set<PartDef['cat']>();
        for (const l of this.loose.list) if (l.part && Math.hypot(l.x - v.sim.px, l.z - v.sim.pz) < 30) near.add(partDef(l.part.part).cat);
        return { name: v.view.frame.name.zh, build: v.build, near };
      },
      nextTitle: () => this.tabPages[this.tabAt + 1]?.title ?? '',
      turnTab: (dir) => this.turnTab(dir),
      closeTab: () => this.closeTab(),
    });
    this.ui.onAssistToggle = (i) => this.toggleAssistAt(i);
    this.devTabs.add(soundTab({ status: () => this.soundStatus(), test: (what) => this.soundTest(what), setArchive: (on) => this.setArchive(on) }));
    const soundReferencesReady = this.prepareSoundReferences();
    this.applySettingsLive(this.settings);
    this.ready = Promise.all([this.populate(), soundReferencesReady, this.her.readyPromise.catch(() => undefined)]).then(async () => {
      this.populated = true;
      this.applySettingsLive(this.settings);
      const resourceFlags = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
      if (typeof location !== 'undefined' && (resourceFlags.get('cloudprepare') !== '0' || resourceFlags.get('floraprepare') !== '0')) {
        this.startupResources = prepareStartupResources(this.env.clouds, { cloud: resourceFlags.get('cloudprepare') !== '0', flora: resourceFlags.get('floraprepare') !== '0' });
      }
      if (typeof location !== 'undefined' && resourceFlags.get('thumbprepare') !== '0') {
        if (this.thumbPreparationCancelled) return;
        this.icons ??= new PartThumbs();
        await this.icons.prepare(await loadedThumbModels());
        if (this.thumbPreparationCancelled) return;
      }
      if (this.params.keep && !this.params.shot && !this.saveOff) {
        this.cardShot ??= new SaveShot();
        const src = this.core.renderer.domElement;
        this.cardShot.prepare(this.core.renderer.getContext() as WebGL2RenderingContext, src.width, src.height);
      }
      return this.kernel.start(this);
    });
    this.bindInput(canvas);
    window.addEventListener('resize', () => {
      const w = Math.max(1, window.innerWidth);
      const h = Math.max(1, window.innerHeight);
      this.core.camera.aspect = w / h;
      this.core.camera.updateProjectionMatrix();
      if (this.resizeTimer !== null) clearTimeout(this.resizeTimer);
      this.resizeTimer = setTimeout(() => {
        this.resizeTimer = null;
        this.core.resize(Math.max(1, window.innerWidth), Math.max(1, window.innerHeight));
      }, 120);
    });
  }

  registerStartupRetention(fn: () => void): void {
    this.startupRetentions.push(fn);
  }

  /**
   * The V3 systems taken down, the last set up first (a new game: the page is about to go). The rest of the
   * game has no teardown of its own: it ends with its page.
   */
  dispose(): void {
    if (this.resizeTimer !== null) {
      clearTimeout(this.resizeTimer);
      this.resizeTimer = null;
    }
    this.cardShotVersion++;
    this.cardShot?.dispose();
    this.thumbPreparationCancelled = true;
    this.icons?.dispose();
    if (this.startupRetentions) {
      for (const fn of this.startupRetentions) fn();
      this.startupRetentions.length = 0;
    }
    this.worldView?.dispose();
    this.kernel.dispose();
    this.clearHeadlampUniform?.();
  }

  get origin(): { x: number; y: number; z: number } {
    return this.core.origin;
  }

  /** Offscreen grime, coat, and cargo height-grid shaders for startup PSO precompilation. */
  offscreenWarmMaterials(): THREE.ShaderMaterial[] {
    return [
      ...(this.grime?.warmMaterials() ?? []),
      ...(this.coats?.warmMaterials() ?? []),
      ...this.cargo.warmMaterials(),
    ];
  }

  /** how far down the road one is (m; on the road) */
  get roadS(): number {
    return this.pr.s;
  }

  private probeWorld: World | null = null;
  /** the proving ground in the world (core/modcar/proving): its ground, over the world's land; its cones, what stands there, its look */
  proving: ProvingGround | null = null;
  provingCones: ConeField | null = null;
  private provingProps: SolidSource | null = null;
  private provingView: ProvingView | null = null;
  private readonly coneBodies: ConeBody[] = [];
  /** driving there: the runs, the live curves, the robot, the comparisons (provingSession.ts); its panel */
  provingRun: ProvingSession | null = null;
  private provingPanel: ProvingHud | null = null;
  /** the road's world, or (in the stand-in garage) the same world to look for places in */
  devWorld(): World {
    const p = this.params;
    return this.world ?? (this.probeWorld ??= modcarWorld(p.seed, { chapterScale: p.chapter, startBiome: p.biome, worldVersion: p.world, regionCount: p.regions, prefabs: prefabsAsked(p.nd) ?? undefined }).world);
  }

  /** seconds left of building the world fast after a teleport (under a fade) */
  private devLoad = 0;

  /**
   * The developer's teleport: onto the road at arc length s (out of the garage first, when one is in it). The
   * vehicle one sits in comes along; on foot, with `bring`, the one last driven is parked on the verge ahead.
   */
  teleport(s: number, bring: boolean): void {
    if (this.benchWs?.open) this.benchWs.closeBench(true);
    this.lastBenchWs = null;
    this.benchB = 0;
    // (on foot: the one last driven, else the nearest one about)
    let v = this.seated ?? (bring ? this.focus : null);
    if (!v && bring) {
      const w = this.player.walker;
      let best = 15;
      for (const o of this.vehicles) {
        const d = Math.hypot(o.sim.px - w.x, o.sim.pz - w.z);
        if (d < best) {
          best = d;
          v = o;
        }
      }
    }
    if (this.place === 'garage' && !this.seamless) this.exitGarage(v);
    const w = this.world!;
    const st = new SpineSample();
    w.spine.at(s, st);
    const sn = Math.sin(st.phi);
    const cs = Math.cos(st.phi);
    if (v) {
      // in the lane, facing down the road; on foot, it waits a few metres ahead on the verge
      const ahead = this.seated ? 0 : 7;
      const lane = this.seated ? 1.6 : 2.6;
      const x = st.x + cs * ahead - sn * lane;
      const z = st.z + sn * ahead + cs * lane;
      w.sample(x, z, this.gs);
      v.sim.reset(x, this.gs.h + 0.05, z, -st.phi, this.ground);
      v.sys.bind(v.sim);
      v.awake = 3;
      this.focus = v;
    }
    if (!this.seated) {
      // on the verge, looking down the road
      const x = st.x - sn * 5.2;
      const z = st.z + cs * 5.2;
      this.player.walker.place(x, z, st.phi);
      this.input.lookYaw = st.phi;
      this.input.lookPitch = 0;
    }
    this.chaseInit = false;
    this.rig.reset();
    this.shake.reset();
    this.env.cloudsNow = true;
    this.devLoad = 4;
    // (screenshots go without the fade: the harness builds the world before it draws)
    if (!this.params.shot) this.ui.setFade(1);
  }

  /**
   * The developer's teleport to a place off the road (the proving ground's sections: proving/layout.ts): the vehicle
   * one sits in (on foot, with `bring`, the one last driven or the nearest) set down there at rest, heading `yaw`
   * (the sim's: 0 along +x); on foot one stands a few metres to its left, facing its way. The world round it is
   * built behind the fade.
   */
  teleportTo(x: number, z: number, yaw: number, bring: boolean): void {
    if (this.benchWs?.open) this.benchWs.closeBench(true);
    this.lastBenchWs = null;
    this.benchB = 0;
    let v = this.seated ?? (bring ? this.focus : null);
    if (!v && bring) {
      const w = this.player.walker;
      let best = 15;
      for (const o of this.vehicles) {
        const d = Math.hypot(o.sim.px - w.x, o.sim.pz - w.z);
        if (d < best) {
          best = d;
          v = o;
        }
      }
    }
    if (this.place === 'garage' && !this.seamless) this.exitGarage(v);
    // (the sim's heading: forward (cos yaw, −sin yaw); the walker's: its angle on the plan)
    const fx = Math.cos(yaw);
    const fz = -Math.sin(yaw);
    if (v) {
      this.ground.sample(x, z, this.gs);
      v.sim.reset(x, this.gs.h + 0.05, z, yaw, this.ground);
      v.sys.bind(v.sim);
      v.awake = 3;
      this.focus = v;
    }
    if (!this.seated) {
      // (to its left: −right, right being (−fz, fx))
      const off = v ? v.view.frame.body.halfWidth + 1.6 : 0;
      this.player.walker.place(x + fz * off, z - fx * off, Math.atan2(fz, fx));
      this.input.lookYaw = Math.atan2(fz, fx);
      this.input.lookPitch = 0;
    }
    this.chaseInit = false;
    this.rig.reset();
    this.shake.reset();
    this.env.cloudsNow = true;
    this.devLoad = 4;
    if (!this.params.shot) this.ui.setFade(1);
  }

  /** a build put on a vehicle in place of its own (the proving ground's comparisons): its parts swapped, its look and systems made again */
  swapBuild(v: ModVehicle, b: Build): void {
    if (b.frame !== v.build.frame) return;
    for (const k of Object.keys(v.build.parts)) delete v.build.parts[k];
    Object.assign(v.build.parts, b.parts);
    this.changed(v, 'build');
  }

  /** the proving ground's session and panel (the developer's tab) */
  provingSession(): ProvingSession | null {
    return this.provingRun;
  }

  provingHud(): ProvingHud | null {
    return this.provingPanel;
  }

  /** out of the garage onto the road's world: the garage, what lies in it and the other vehicles stay behind */
  private exitGarage(keep: ModVehicle | null): void {
    if (!this.garage) return;
    if (this.lastBenchWs && this.lastBenchWs === this.workshop) {
      this.lastBenchWs = null;
      this.benchB = 0;
    }
    this.garage.dispose();
    this.player.removeSolids(this.garage.solids);
    this.garage = null;
    // (but what is on board goes too)
    for (const l of [...this.loose.list]) if (!keep || l.riding?.on !== keep) this.loose.remove(l);
    for (const o of this.vehicles.filter((x) => x !== keep)) {
      o.view.dispose();
      this.player.removeSolids(o.solid);
    }
    this.vehicles.splice(0, this.vehicles.length, ...(keep ? [keep] : []));
    if (this.focus && this.focus !== keep) this.focus = null;
    this.makeWorld();
    this.ground = this.floored(this.proving!);
    this.player.walker.land = this.proving!;
    this.place = 'road';
    this.fadeT = -1;
  }

  /** every workshop there now: the starting one, and the roadside garages' about */
  private allWorkshops(): Workshop[] {
    const road = this.places?.workshops ?? [];
    return this.workshop ? [this.workshop, ...road] : road;
  }

  /** authoritative world generator version (falls back to params.world before world init) */
  private get worldVer(): number {
    return this.world?.rules.version ?? this.params.world;
  }

  /** the workshop whose bench is currently open or crafting (A4: never falls back to the 0 km starting garage) */
  private get benchWs(): Workshop | null {
    for (const w of this.allWorkshops()) {
      if (w.open || w.crafting) {
        this.lastBenchWs = w;
        return w;
      }
    }
    return null;
  }

  get devices(): readonly GarageDevice[] {
    const dd = this.doors?.devices ?? [];
    const pl = dd.length ? [...(this.places?.devices ?? []), ...dd] : (this.places?.devices ?? []);
    const base = this.workshop ? (this.devicesAll ??= [...(this.garage?.devices ?? []), ...this.workshop.devices]) : (this.garage?.devices ?? []);
    return pl.length ? [...base, ...pl] : base;
  }

  get tanks(): readonly TankPort[] {
    const pl = this.places?.ports ?? [];
    const w = this.workshop?.tanks ?? [];
    return pl.length ? [...w, ...pl] : w;
  }

  /** the workshop's machines, in the starting garage (its power, its recycler, its bench) */
  private makeWorkshop(): void {
    const g = this.garage;
    if (!g || this.params.garage !== 'workshop') return;
    const core = this.core;
    const game = this;
    this.workshop = new Workshop(
      {
        root: g.root,
        flash: (w) => this.player.flashWhy(w),
        loose: this.loose,
        ui: this.ui,
        stock: this.stock,
        learned: this.learned,
        get origin() {
          return core.origin;
        },
        camera: core.camera,
        groundAt: (x, z) => g.surfaceAt(x, z, 0.4),
        addSolid: (x, z, hx, hz, yaw, y0, y1) => {
          (g.solids as unknown as { add: (x: number, z: number, hx: number, hz: number, y0: number, y1: number, floor?: boolean, yaw?: number, tag?: string) => void }).add(x, z, hx, hz, y0, y1, false, yaw, 'garage:machine');
        },
        addSurface: (x0, x1, z0, z1, y) => g.addSurface?.(x0, x1, z0, z1, y),
        sound: (name, gain) => game.sound(name, gain),
        loop: (name, gain) => game.loopFor(name, gain),
        stockChanged: (d) => game.stockChanged(d),
        benchMode: (on) => game.benchMode(on, game.workshop),
        genSound: (s) => {
          if (game.workshop) game.genAsked.set(game.workshop, s);
        },
        sparks: (x, y, z, n) => game.sparks.emit(x, y, z, { x: 0, z: 0 }, 2.2, n),
        iconOf: (h) => game.iconOf(h),
        cardOf: (h) => game.player.cardOf(h),
        crafted: (id) => {
          if (id.startsWith('scraper_')) game.done.add('scraper');
        },
        // (J5's board counts the start's junk as it goes in: 0/3)
        recycled: (h) => {
          if (game.kit !== 'j5' || h.kind !== 'item' || !START_JUNK.includes(h.item.item)) return;
          let n = 1;
          while (game.done.has(`junk:${n}`)) n++;
          if (n <= START_JUNK.length) game.done.add(`junk:${n}`);
        },
        keep: (h) => game.neededPart(h),
        giveItem: (item) => game.player.receive({ kind: 'item', item }) <= 0,
        insideBuilding: (x, z) => x < WORKSHOP_PLAN.generator.x - 0.45 && Math.abs(z) < 5.1,
      },
      WORKSHOP_PLAN,
      this.restore?.workshop,
    );
    this.devicesAll = null;
  }

  /** the generators' sounds asked for this frame, by their workshop: the nearest running one is heard */
  private readonly genAsked = new Map<Workshop, Parameters<ModGame['genSound']>[0]>();

  /**
   * A roadside garage's or v9 outdoor workshop's machines (Arctic Drive's outposts; Milestone 3 §6.5):
   * - Gated garage building: working bench where its old one stood against the back wall, 100% recycler beside it,
   *   generator outside its front gate (or side wall), and cable along walls/floor.
   * - Outdoor station/works/lay-by workshop (`site.hasWorkshop` with no enclosing gated building): working bench at the
   *   outdoor anchor pose, 100% recycler beside it, generator nearby on clear level ground, and ground-hugging yellow cable.
   * Null when the site has no working bench.
   */
  private makeRoadWorkshop(site: Site, save?: WorkshopSave): Workshop | null {
    const bench = site.objects.find((o) => o.kind === 'workbench');
    if (!bench) return null;
    const shop = site.objects.find((o) => {
      if (o.kind !== 'building' || !o.b?.gate) return false;
      const oc = Math.cos(o.yaw);
      const os = Math.sin(o.yaw);
      const u = (bench.x - o.x) * oc + (bench.z - o.z) * os;
      const v = -(bench.x - o.x) * os + (bench.z - o.z) * oc;
      return Math.abs(u) <= o.w / 2 + 0.5 && Math.abs(v) <= o.d / 2 + 0.5;
    });
    if (!shop && !site.hasWorkshop) return null;

    let plan: WorkshopPlan;
    let inside: (x: number, z: number) => boolean;
    let floor = bench.y;

    if (shop) {
      const c = Math.cos(shop.yaw);
      const s = Math.sin(shop.yaw);
      // (the building's own frame: u along it, v across, its gate's wall at −v)
      const W = (u: number, v: number): { x: number; z: number } => ({ x: shop.x + c * u - s * v, z: shop.z + s * u + c * v });
      const bu = (bench.x - shop.x) * c + (bench.z - shop.z) * s;
      const bv = -(bench.x - shop.x) * s + (bench.z - shop.z) * c;
      const f = Math.sign(bu) || 1;
      const hw = shop.w / 2;
      const hd = shop.d / 2;
      const inward = Math.atan2(-c, s);
      const outward = (side: number): number => Math.atan2(s * side, c * side);
      floor = shop.y;
      const benchAt = W(bu, bv);
      // (a spot clear of everything else the place has: the lift, the car on it, the shelves, the crates and drums outside)
      const others = site.objects.filter((o) => o !== shop && o !== bench);
      const clear = (u: number, v: number, r: number): boolean => {
        const p = W(u, v);
        for (const o of others) {
          const oc = Math.cos(o.yaw);
          const os = Math.sin(o.yaw);
          const lu = (p.x - o.x) * oc + (p.z - o.z) * os;
          const lv = -(p.x - o.x) * os + (p.z - o.z) * oc;
          if (Math.abs(lu) < o.w / 2 + r && Math.abs(lv) < o.d / 2 + r) return false;
        }
        return true;
      };
      // the recycler along the back wall, beside the bench towards the middle
      let ru = bu - f * 2.4;
      for (let k = 0; k < 8 && !clear(ru, hd - 0.65, 0.65); k++) ru -= f * 0.5;
      const rec = W(ru, hd - 0.65);
      // Pillar 1: place roadside generator RIGHT OUTSIDE the front gate wall first (clearly visible upon arrival!),
      // falling back to front-most side wall (never hidden at the back corner).
      const doorAt = shop.b?.doorAt ?? 0;
      const doorW = shop.b?.doorW ?? 4.4;
      let gu = f * (hw + 0.95);
      let gv = -hd + 0.9;
      let atFront = false;
      frontSearch: for (const side of [f, -f]) {
        for (let k = 0; k < 5; k++) {
          const u = doorAt + side * (doorW / 2 + 1.05 + k * 0.45);
          const v = -hd - 0.95;
          if (Math.abs(u) > hw + 1.1) break;
          const gp = W(u, v);
          if (clear(u, v, 0.72) && Math.abs(this.groundAt(gp.x, gp.z) - floor) < 0.75) {
            gu = u;
            gv = v;
            atFront = true;
            break frontSearch;
          }
        }
      }
      if (!atFront) {
        sideSearch: for (const side of [f, -f]) {
          for (let k = 0; k < 10; k++) {
            const v = -hd + 0.9 + k * 0.6;
            if (v > hd - 1.0) break;
            if (clear(side * (hw + 0.95), v, 0.72)) {
              gu = side * (hw + 0.95);
              gv = v;
              break sideSearch;
            }
          }
        }
      }
      const gen = W(gu, gv);
      const gf = Math.sign(gu) || f;
      inside = (x: number, z: number): boolean => {
        const u = (x - shop.x) * c + (z - shop.z) * s;
        const v = -(x - shop.x) * s + (z - shop.z) * c;
        return Math.abs(u) < hw && Math.abs(v) < hd;
      };
      const P = (u: number, v: number, y: number): [number, number, number] => {
        const p = W(u, v);
        return [p.x, floor + y, p.z];
      };
      /** Ground-hugging point outside (groundAt + y), floor-relative inside (prevents cable burying into sloped aprons) */
      const PG = (u: number, v: number, y: number): [number, number, number] => {
        const p = W(u, v);
        return [p.x, (inside(p.x, p.z) ? floor : this.groundAt(p.x, p.z)) + y, p.z];
      };
      // inward = atan2(-c, s) points along -v (outward from front gate toward the arriving road player)
      const frontHeading = inward;
      const doorSide = gu >= doorAt ? 1 : -1;
      const edgeU = doorAt + doorSide * Math.max(0.2, doorW / 2 - 0.16);
      const cable = atFront
        ? {
            toBox: [PG(gu, gv + 0.35, 0.035), PG(edgeU, -hd - 0.35, 0.035), PG(edgeU, -hd + 0.16, 0.04), P(edgeU, -hd + 0.22, 1.1)],
            box: P(edgeU, -hd + 0.22, 1.28),
            toRecycler: [P(edgeU, -hd + 0.22, 0.04), P(edgeU, hd - 0.3, 0.035), P(ru + f * 0.45, hd - 0.3, 0.035)],
            toBench: [P(edgeU, -hd + 0.22, 1.6), P(gf * (hw - 0.2), -hd + 0.22, 1.6), P(gf * (hw - 0.2), hd - 0.18, 1.6), P(bu + f * 0.9, hd - 0.18, 1.6)],
          }
        : {
            toBox: [PG(gf * (hw + 0.55), gv, 0.035), PG(gf * (hw + 0.14), gv, 0.035), P(gf * (hw - 0.14), gv, 0.12), P(gf * (hw - 0.18), gv, 1.1)],
            box: P(gf * (hw - 0.17), gv, 1.28),
            toRecycler: [P(gf * (hw - 0.18), gv, 0.04), P(gf * (hw - 0.6), hd - 0.3, 0.035), P(ru + f * 0.45, hd - 0.3, 0.035)],
            toBench: [P(gf * (hw - 0.18), gv, 1.6), P(gf * (hw - 0.18), hd - 0.18, 1.6), P(bu + f * 0.9, hd - 0.18, 1.6)],
          };
      plan = {
        generator: { ...gen, heading: atFront ? frontHeading : outward(gf) },
        recycler: { ...rec, heading: inward },
        bench: { ...benchAt, heading: inward },
        spec: ROADSIDE_GENERATOR,
        initLitres: 0.5,
        cableColor: 0xe2b714,
        cable,
      };
    } else {
      // Outdoor v9 workshop (station 50%, works 65%, or overdue lay-by fallback) anchored on outdoor `workbench`
      const c = Math.cos(bench.yaw);
      const s = Math.sin(bench.yaw);
      const W = (u: number, v: number): { x: number; z: number } => ({ x: bench.x + c * u - s * v, z: bench.z + s * u + c * v });
      const facingRoad = Math.atan2(-c, s);
      const benchIdx = site.objects.indexOf(bench);
      const benchY = this.groundAt(bench.x, bench.z);
      floor = benchY;
      inside = () => false;
      const clear = (u: number, v: number, r: number): boolean => {
        const p = W(u, v);
        if (Math.abs(this.groundAt(p.x, p.z) - benchY) > 0.75) return false;
        for (let i = 0; i < site.solids.length; i++) {
          const sd = site.solids[i];
          if (sd.floor || sd.ref === benchIdx) continue;
          const sc = Math.cos(sd.yaw);
          const ss = Math.sin(sd.yaw);
          const lu = (p.x - sd.x) * sc + (p.z - sd.z) * ss;
          const lv = -(p.x - sd.x) * ss + (p.z - sd.z) * sc;
          if (Math.abs(lu) < sd.hx + r && Math.abs(lv) < sd.hz + r) return false;
        }
        for (let i = 0; i < site.objects.length; i++) {
          const o = site.objects[i];
          if (o === bench || o.kind === 'line' || o.kind === 'patch') continue;
          if (o.kind === 'prefab' || o.kind === 'building') continue; // covered by exact site.solids above
          const oc = Math.cos(o.yaw);
          const os = Math.sin(o.yaw);
          const lu = (p.x - o.x) * oc + (p.z - o.z) * os;
          const lv = -(p.x - o.x) * os + (p.z - o.z) * oc;
          if (Math.abs(lu) < o.w / 2 + r && Math.abs(lv) < o.d / 2 + r) return false;
        }
        for (let i = 0; i < site.containers.length; i++) {
          const cn = site.containers[i];
          const rad = Math.max(cn.hx, cn.hz) + r + 0.3;
          if ((p.x - cn.x) ** 2 + (p.z - cn.z) ** 2 < rad * rad) return false;
        }
        for (let i = 0; i < site.fuel.length; i++) {
          const fl = site.fuel[i];
          const rad = r + 1.15;
          if ((p.x - fl.x) ** 2 + (p.z - fl.z) ** 2 < rad * rad) return false;
        }
        return true;
      };
      // Place 100% recycler beside the bench along the pad width, falling back to adjacent clear spots
      const recCandidates: readonly [number, number][] = [
        [-2.15, 0],
        [2.15, 0],
        [-2.65, 0],
        [2.65, 0],
        [-2.15, -0.85],
        [2.15, -0.85],
        [-2.0, 0.95],
        [2.0, 0.95],
        [-3.2, 0],
        [3.2, 0],
        [0, -2.0],
        [-2.4, -1.6],
        [2.4, -1.6],
      ];
      let ru = -2.15;
      let rv = 0;
      for (const [cu, cv] of recCandidates) {
        if (clear(cu, cv, 0.72)) {
          ru = cu;
          rv = cv;
          break;
        }
      }
      const rec = W(ru, rv);
      const recSide = ru < 0 ? -1 : 1;
      // Place petrol generator nearby (opposite side of bench preferred, clear of bench & recycler)
      const genCandidates: readonly [number, number][] = [
        [-recSide * 2.1, -0.2],
        [-recSide * 2.6, -0.2],
        [recSide * 3.8, -0.2],
        [-recSide * 2.1, -1.35],
        [recSide * 2.1, -1.35],
        [0, -2.15],
        [-recSide * 1.95, 1.0],
        [recSide * 3.4, 0.85],
        [-recSide * 3.1, -0.6],
      ];
      let gu = -recSide * 2.1;
      let gv = -0.2;
      for (const [cu, cv] of genCandidates) {
        if (Math.hypot(cu, cv) < 1.6 || Math.hypot(cu - ru, cv - rv) < 1.65) continue;
        if (clear(cu, cv, 0.65)) {
          gu = cu;
          gv = cv;
          break;
        }
      }
      const gen = W(gu, gv);
      const PG = (u: number, v: number, y: number): [number, number, number] => {
        const p = W(u, v);
        return [p.x, this.groundAt(p.x, p.z) + y, p.z];
      };
      const boxV = 0.52;
      const cable = {
        toBox: [PG(gu, gv + 0.35, 0.035), PG(gu * 0.5, boxV, 0.035)],
        box: PG(0, boxV, 0.045),
        toRecycler: [PG(ru * 0.5, boxV, 0.035), PG(ru, rv + 0.42, 0.035)],
        toBench: [PG(0, 0.4, 0.14), PG(0, 0.32, 0.58)],
      };
      plan = {
        generator: { ...gen, heading: facingRoad },
        recycler: { ...rec, heading: facingRoad },
        bench: { x: bench.x, z: bench.z, heading: facingRoad },
        spec: ROADSIDE_GENERATOR,
        initLitres: 0.5,
        cableColor: 0xe2b714,
        cable,
      };
    }
    const root = new THREE.Group();
    root.name = `roadshop:${site.id}`;
    this.core.scene.add(root);
    this.core.place(root, 0, 0, 0);
    const solids = new SolidList();
    const surfaces: { x0: number; x1: number; z0: number; z1: number; y: number }[] = [];
    this.player.addSolids(solids);
    this.vehicleSolids.add(solids);
    const core = this.core;
    const game = this;
    let ws: Workshop | null = null;
    ws = new Workshop(
      {
        root,
        flash: (w) => this.player.flashWhy(w),
        loose: this.loose,
        ui: this.ui,
        stock: this.stock,
        learned: this.learned,
        get origin() {
          return core.origin;
        },
        camera: core.camera,
        groundAt: (x, z) => (inside(x, z) ? floor : game.groundAt(x, z)),
        addSolid: (x, z, hx, hz, yaw, y0, y1) => {
          const base = inside(x, z) ? floor : game.groundAt(x, z);
          solids.list.push(new Solid().set(x, z, hx, hz, yaw, base + y0, base + y1, false, `${site.id}:machine`));
        },
        addSurface: (x0, x1, z0, z1, y) => {
          surfaces.push({ x0: Math.min(x0, x1), x1: Math.max(x0, x1), z0: Math.min(z0, z1), z1: Math.max(z0, z1), y });
        },
        insideBuilding: inside,
        sound: (name, gain) => game.sound(name, gain),
        loop: (name, gain) => game.loopFor(name, gain),
        stockChanged: (d) => game.stockChanged(d),
        benchMode: (on) => game.benchMode(on, ws),
        genSound: (st) => {
          if (ws) game.genAsked.set(ws, st);
        },
        sparks: (x, y, z, n) => game.sparks.emit(x, y, z, { x: 0, z: 0 }, 2.2, n),
        iconOf: (h) => game.iconOf(h),
        cardOf: (h) => game.player.cardOf(h),
        giveItem: (item) => game.player.receive({ kind: 'item', item }) <= 0,
        crafted: () => undefined,
      },
      plan,
      save,
    );
    this.roadShops.set(ws, { root, solids, surfaces, genX: plan.generator.x, genZ: plan.generator.z });
    return ws;
  }

  /** the roadside garages' machines there now: their root, their solids, their bench surfaces, and generator world XZ */
  private readonly roadShops = new Map<Workshop, { root: THREE.Group; solids: SolidList; surfaces: { x0: number; x1: number; z0: number; z1: number; y: number }[]; genX: number; genZ: number }>();

  /** Highest roadside workbench surface at (x, z) below fromY (zero-alloc scan) */
  private roadSurfaceTop(x: number, z: number, fromY: number): number {
    let best = -Infinity;
    for (const r of this.roadShops.values()) {
      const list = r.surfaces;
      for (let i = 0; i < list.length; i++) {
        const s = list[i];
        if (x >= s.x0 && x <= s.x1 && z >= s.z0 && z <= s.z1 && s.y <= fromY + 0.15 && s.y > best) best = s.y;
      }
    }
    return best;
  }

  private dropRoadWorkshop(ws: Workshop): void {
    const r = this.roadShops.get(ws);
    if (ws.open) ws.closeBench(true);
    if (this.lastBenchWs === ws) {
      this.lastBenchWs = null;
      this.benchB = 0;
    }
    ws.dispose();
    this.genAsked.delete(ws);
    if (r) {
      r.root.removeFromParent();
      this.player.removeSolids(r.solids);
      this.vehicleSolids.remove(r.solids);
      this.roadShops.delete(ws);
    }
  }

  /** materials came in or went out: a few words over the vitals */
  stockChanged(d: Cost): void {
    this.matHud ??= new MaterialsHud(this.ui.root);
    this.matHud.show(d, this.stock);
  }

  /** active portable CraftUi (e.g. van workbench nd_workbench) */
  private portableBench: { readonly open: boolean; key(code: string): boolean; close(): void } | null = null;
  /** true when either a workshop bench or a portable van workbench is open */
  private get anyBenchOpen(): boolean {
    return !!this.benchWs?.open || !!this.portableBench?.open;
  }
  /** grace timestamp (ms) after closing workbench to let synchronous pointer-lock finish without flickering the pause prompt */
  private benchRelockUntil = 0;
  /** grace timestamp (ms) after ESC closes a secondary modal so pointerlockchange never triggers the pause menu */
  private escModalGuardUntil = 0;

  /** register/clear a portable CraftUi (GameContext.setPortableBench) */
  setPortableBench(bench: { readonly open: boolean; key(code: string): boolean; close(): void } | null): void {
    this.portableBench = bench;
    this.benchMode(!!bench?.open);
  }

  /** the bench has the view and the mouse; given back */
  private benchMode(on: boolean, ws?: Workshop | null): void {
    if (on && ws) this.lastBenchWs = ws;
    const canvas = this.core.renderer.domElement;
    this.player.aside = on;
    this.ui.root.classList.toggle('mc-bench-on', on);
    this.ui.items.setWorkbenchShift(on);
    if (on) {
      this.input.pendingRelock = false;
      this.benchRelockUntil = 0;
      if (document.pointerLockElement === canvas) document.exitPointerLock();
      this.input.lockable = false;
      this.ui.showHelp(false);
      this.ui.showAssists(null);
      if (this.tabAt >= 0 || this.listV) this.closeTab();
      this.player.use = null;
    } else {
      // Immediately recapture pointer lock synchronously on E / leave-button exit (Round 4 #9)
      this.input.lockable = true;
      this.benchRelockUntil = performance.now() + 450;
      this.restorePointerAfterTab(true);
    }
  }

  /** the save gone on with was written under another revision of the generator and has been made fit for this one (said once the game is up) */
  private movedWorld = false;

  private makeWorld(): void {
    const p = this.params;
    // (ModCar's world: the road begins at the workshop's gate, its yard a plot of the land, with the workshop there or
    // not; the proving ground behind it another, its ground what the wheels and the feet have there)
    // (and a test lot of prefab buildings along its road when the address asks for one: docs/ND/PLAN.md)
    const made = modcarWorld(p.seed, { chapterScale: p.chapter, startBiome: p.biome, worldVersion: p.world, regionCount: p.regions, prefabs: prefabsAsked(p.nd) ?? undefined });
    this.world = made.world;
    notifyStartBiome(BIOMES[this.world.spine.plan.biomeOf(0)] ?? null);
    // (a save written under another revision of the generator: its vehicles back on the road, what lies about
    // down on the land as it is now, before anything reads it — worldSave.ts)
    if (this.restore && worldMoved(this.restore)) {
      if (this.restore.world) rehome(this.restore, this.world);
      this.movedWorld = true;
    }
    this.proving = new ProvingGround(made.level, this.world);
    this.provingCones = new ConeField(this.proving);
    this.provingProps = provingSolids(this.proving);
    this.provingView?.dispose();
    this.provingView = new ProvingView(this.core, this.proving, this.provingCones);
    this.provingRun = new ProvingSession(this);
    this.worldView = new WorldView(this.core, this.world, this.core.quality);
    // (the wrecks by the road are vehicles of their own: wrecks.ts; the places' things our models where we have them)
    this.siteArt ??= new SiteArt(this.core, (id) => this.places?.isOpen(id) ?? false);
    const art = this.siteArt;
    this.doors ??= new Doors(
      {
        core: this.core,
        origin: this.core.origin,
        model: (name) => art.kitModel(name),
        play: (name) => {
          const f = this.sounds();
          if (f && (FOLEY_SHOTS as readonly string[]).includes(name)) f.play(name as FoleyShot, {});
        },
      },
      this.restore?.places?.doors,
    );
    art.doors = this.doors;
    this.worldView.skipObject = (o, site) => o.kind === 'wreck' || (o.kind === 'workbench' && (site.kind === 'garage' || !!site.hasWorkshop)) || art.draws(o, site);
    this.landmarks = new LandmarkView(this.core, this.world);
    this.geothermal = new GeothermalView(this.core, this.world);
    this.spires = new SpireView(this.core, this.world);
    this.wonders = new WonderView(this.core, this.world);
    this.waterfalls = new WaterfallView(this.core, this.world);
    this.skyFlocks = new SkyFlocks(this.core, this.world);
    this.fish = new FishView(this.core, this.world);
    this.heroPeaks = new HeroPeakView(this.core, this.world);
    this.glaciers = new GlacierView(this.core, this.world);
    this.beacons = new BeaconView(this.core, this.world);
    // (from the start on the road the walker comes after the world)
    if (this.player) this.worldSolids();
  }

  /** what stands by the road (walls, pumps, benches, signs, guard rails): the walker and the vehicles keep out of it */
  private worldSolids(): void {
    if (!this.world) return;
    // (not the wrecks' boxes: the wrecks are vehicles, solids of their own)
    const sites = new WithoutWrecks(this.world.sites);
    this.player.addSolids(sites);
    this.player.addSolids(this.world.furniture);
    if (this.world.rules.version >= 2) {
      const rocks = groundField(this.world);
      this.player.addSolids(rocks);
      this.vehicleSolids.add(rocks);
    }
    // (the spires: a pillar mountain's pillars, a karst's towers, the sea stacks, V5)
    if (this.world.earth) {
      const spires = new SpireSolids(this.world, new TerrainPoint(), new SpineSample());
      this.player.addSolids(spires);
      this.vehicleSolids.add(spires);
    }
    this.vehicleSolids.add(sites);
    this.vehicleSolids.add(this.world.furniture);
    // (the buildings' doors, while they are shut)
    if (this.doors) {
      this.player.addSolids(this.doors.solids);
      this.vehicleSolids.add(this.doors.solids);
    }
    // (the proving ground's tower, gantry, boards)
    if (this.provingProps) {
      this.player.addSolids(this.provingProps);
      this.vehicleSolids.add(this.provingProps);
    }
    for (const v of this.vehicles) this.roadSolids(v);
  }

  /** the proving ground's cones: the bodies of the vehicles on it knock them flying (cones.ts) */
  private stepCones(dt: number): void {
    const f = this.provingCones;
    const pg = this.proving;
    if (!f || !pg) return;
    const bodies = this.coneBodies;
    let n = 0;
    const b = this.basis;
    for (const v of this.vehicles) {
      const s = v.sim;
      if (!pg.near(s.px, s.pz)) continue;
      s.basis(b);
      const fl = Math.hypot(b[0], b[2]) || 1;
      const box = v.view.frame.body;
      const over = Math.max(0, s.py - s.spec.cgHeight - pg.heightAt(s.px, s.pz));
      const o = (bodies[n++] ??= { x: 0, z: 0, vx: 0, vz: 0, yawRate: 0, fx: 1, fz: 0, front: 0, rear: 0, halfWidth: 0, bottom: 0 });
      o.x = s.px;
      o.z = s.pz;
      o.vx = s.vx;
      o.vz = s.vz;
      o.yawRate = s.yawRate;
      o.fx = b[0] / fl;
      o.fz = b[2] / fl;
      o.front = box.front;
      o.rear = box.rear;
      o.halfWidth = box.halfWidth;
      o.bottom = box.bottom + over;
    }
    bodies.length = n;
    f.step(dt, bodies);
  }

  /** a vehicle on the road keeps out of what stands by it, and of the other vehicles (not of itself) */
  private roadSolids(v: ModVehicle): void {
    if (!this.world) return;
    // Vehicles always collide against vehicleSolids (never player.solids, which holds composite walkable vehicle interiors).
    v.sim.solids = this.vehicleSolids;
    v.sim.onKnock = (sd, vx, vz, speed) => {
      // a crate, a barrel, a bench shoved: the place moves it and is drawn again …
      const site = this.world?.sites.knock(sd, vx, vz, speed);
      if (site) {
        this.worldView?.redrawSite(site.id);
        return;
      }
      // … or a delineator or a chevron board at the road's edge: it lies where it fell
      const at = this.world ? this.world.furniture.knock(sd, vx, vz) : NaN;
      if (at === at) this.worldView?.redrawFurniture(at);
    };
  }

  private groundAt(x: number, z: number): number {
    this.ground.sample(x, z, this.gs);
    return this.gs.h;
  }

  /**
   * The ground as it is drawn at (x, z), what a thing lying about rests on (scene/worldBuild.ts drawnHeight: the road
   * strip and the terrain leaf at their finest, straight between their points — the wheels' ground is the land itself,
   * a few centimetres off it on a meadow: docs/V3/plan/finish.md §十九 step 6). The proving ground's own surfaces as the
   * wheels have them.
   */
  private drawnGroundAt(x: number, z: number): number {
    const w = this.world;
    if (!w || this.proving?.near(x, z)) return this.groundAt(x, z);
    return drawnHeight(w, x, z);
  }

  /** the places' floors for things let fall (made the first time asked: the solids are the vehicles' own set) */
  private looseFloor: FloorGround | null = null;
  private looseFloors(): FloorGround {
    return (this.looseFloor ??= new FloorGround(this.ground, this.vehicleSolids, () => this.time));
  }

  /** the wheels' ground with the places' floors on it: a building's plinth is driven onto, not into (floorGround.ts) */
  private floored(land: Ground): Ground {
    return new FloorGround(land, this.vehicleSolids, () => this.time);
  }

  // ------------------------------------------------------------------ setting up

  /** the vehicles and the things lying about at the start */
  private async populate(): Promise<void> {
    const p = this.params;
    // (a new game anywhere but J5's workshop: the old jacket and shoes on, as one always had them)
    if (!this.restore && (p.start !== 'garage' || this.kit === 'classic')) this.player.worn = oldClothes();
    // (the places' models in before any place is drawn: what is ours is never drawn twice)
    if (this.siteArt) await this.siteArt.ready;
    if (this.garage) {
      const g = this.garage;
      await Promise.all([preload(PARTS.map((x) => x.id)), g.ready]);
      this.takeKnown();
      this.makeWorkshop();
      if (this.restore) {
        this.restoreGarage(this.restore);
        await Promise.all([...this.vehicles.map((v) => v.view.settled()), this.loose.settled()]);
        await this.restoreGrime();
        await this.restoreCoats();
        this.loose.update(0);
        this.loose.flushMerge();
        if (this.worldView || this.provingView) await this.buildWorldAround();
        if (this.seated) this.input.lookPitch = this.seatPitch(this.seated);
        // (gone on with as it was: nothing said, unless something was moved — docs/V3/plan/prompts.md §五)
        const moved = this.movedWords();
        if (moved) this.ui.say(moved, 5);
        return;
      }
      const classic = this.kit === 'classic';
      // (J5: the Sugar Cube a bare shell, docs/V3/plan/growth.md §一 3 — the classic start's short of four parts)
      const project = p.project === 'full' ? stockBuild('sedan', { fuel: 0.05 }) : classic ? stockBuild('sedan', { fuel: 0, without: [...TUTORIAL_MISSING] }) : bareShell();
      // a car that stood in a barn for years: caked with grime (the windows too: nothing to be seen through
      // them until they are scraped), dust over it, rust at the edges (docs/MODCAR.md §15)
      weather(project, 0.5, 0.1, 1, p.project === 'tutorial' ? 0.9 : 0.32);
      const v = this.addVehicle(project, g.carSpot.x, g.carSpot.z, g.carSpot.yaw);
      this.focus = v;
      // the missing parts and the tools, round the bay; the fun parts on the shelves (not under the workshop's machines)
      const spots = g.spots.filter((s) => !this.workshop?.occupies(s.x, s.z));
      // a garage without a spot of some kind offers the nearest kind it has
      const instead: Record<string, string> = { charger: 'bench', rack: 'shelf', cans: 'floor' };
      const take = (where: string): (typeof spots)[number] => {
        let i = spots.findIndex((s) => s.where === where);
        if (i < 0 && instead[where]) i = spots.findIndex((s) => s.where === instead[where]);
        return spots.splice(i >= 0 ? i : 0, 1)[0];
      };
      const put = (id: string, where: string, withTyre = ''): void => {
        const s = take(where);
        const inst = newInstance(id, { charge: 0.85 });
        if (withTyre) fitSub(inst, 'tire', newInstance(withTyre));
        // things found round the farm: some dustier than others, the odd one rusty
        const k = hash01(`${id}:${spots.length}`);
        inst.dirt = 0.15 + 0.4 * k;
        inst.rust = id.startsWith('rim_') || id.startsWith('bf_') || id.startsWith('roof_') ? 0.2 + 0.4 * k : 0.05 * k;
        this.loose.addPart(inst, s.x, s.y + 0.4, s.z, s.yaw);
      };
      if (!classic) {
        // J5: what the start needs and nothing else (docs/V3/plan/growth.md §一 1–3); the old jacket and shoes on the
        // bench to put on (J6: the board's first step), the nightdress all one has on
        this.layStart(p.project === 'tutorial', take);
        for (const it of Object.values(oldClothes())) {
          const sp = take('bench');
          if (sp && it) this.loose.addItem(it, sp.x, sp.y + 0.3, sp.z, sp.yaw);
        }
        this.player.walker.place(g.spawn.x, g.spawn.z, g.spawn.heading);
        this.input.lookYaw = g.spawn.heading;
        await Promise.all([...this.vehicles.map((v) => v.view.settled()), this.loose.settled()]);
        this.loose.update(0);
        this.loose.flushMerge();
        if (this.worldView || this.provingView) await this.buildWorldAround();
        return;
      }
      // (one engine lies about, no more: several to choose from would only confuse - the tutorial's I4, or
      // a V8 to play with when the project car is whole)
      if (p.project === 'tutorial') {
        // the battery waits on the charger
        put('bat_std', 'charger');
        put('rim_steel13', 'floor', 'tire_road');
        put('rim_steel13', 'floor', 'tire_road');
        put('eng_i4', 'floor');
      } else put('eng_v8', 'rack');
      // the jerrycans stand by the drums, the rest of the tools lie on the bench
      // (the spray cans as Arctic Drive's starting garage has them: two small ones, part full; and, while there is
      // no world yet to find more in, a medium and a large one beside them)
      const can = (tier: 1 | 2 | 3, colour: number): ReturnType<typeof newTool> => newTool('spray', { tier, colour, paint: sprayFound(tier, hash01(`spray:${tier}:${colour}`)) });
      const tools = [newTool('jerrycan', { fuel: CANONICAL_FUEL, litres: 20 }), newTool('jerrycan', { fuel: CANONICAL_FUEL, litres: 20 }), newTool('bottle'), newTool('oilcan'), can(1, 13), can(1, 26), can(2, 3), can(3, 23), newTool('scraper', { tier: 1 })];
      for (const t of tools) {
        const s = take(t.kind === 'jerrycan' ? 'cans' : 'bench');
        this.loose.addTool(t, s.x, s.y + 0.3, s.z, s.yaw);
      }
      // junk to recycle (Arctic Drive's starting garage has its boxes of old components): enough scrap for the
      // plastic scraper and a little over, piled by the recycler, on the bench and the shelves
      if (this.workshop) {
        const pile: [string, number, number, number][] = [
          ['crate_parts', 3.85, -3.45, 0.3],
          ['crate_parts', 3.55, -2.72, -0.25],
          ['crate_junk', 2.95, -3.7, 0.1],
          ['junk_tv', 2.55, -3.95, -0.4],
          ['junk_bucket', 4.15, -4.15, 0],
          ['junk_chair_office', -5.2, -3.6, 2.2],
          ['junk_bag', -6.45, 2.45, 0.4],
          ['junk_bag', -6.35, 3.0, -0.6],
        ];
        for (const [id, x, z, yaw] of pile) this.loose.addItem(newItem(id), x, 0.3, z, yaw);
        for (const id of ['junk_fax']) {
          const s = take('bench');
          if (s) this.loose.addItem(newItem(id), s.x, s.y + 0.3, s.z, s.yaw);
        }
        const sh = take('shelf');
        if (sh) this.loose.addItem(newItem('crate_supps'), sh.x, sh.y + 0.3, sh.z, sh.yaw);
      }
      // the heavy fun on the steel rack, the light on the shelves
      for (const id of ['seat_toilet', 'seat_race', 'gb_5', 'exh_side', 'roof_spikes']) put(id, 'rack');
      for (const id of ['steer_ship', 'turbo_small', 'hl_spot', 'horn_trumpet', 'steer_sport', 'hb_drift']) put(id, 'shelf');
      for (const id of ['bf_ram', 'seat_armchair', 'tank_drum']) put(id, 'floor');
      put('rim_off16', 'floor', 'tire_tractor');
      put('rim_off16', 'floor', 'tire_tractor');
      put('rim_cart', 'floor');
      put('rim_cart', 'floor');
      // a second frame to take parts from
      const donor = stockBuild('pickup', { fuel: 0.3 });
      weather(donor, 0.6, 0.32, 2);
      this.addVehicle(donor, g.bay2.x, g.bay2.z, g.bay2.yaw);
      // and the others found round the place (the workshop's yard): a motorcycle on its stand by the door, a
      // motorhome by the pump with its tank dry (the spare petrol can is for it)
      if (p.garage === 'workshop') {
        const bike = stockBuild('moto', { fuel: 0.3 });
        weather(bike, 0.45, 0.18, 3);
        // (by the barn's front corner, out of the way of what drives out)
        this.addVehicle(bike, g.bay2.x - 2.9, g.bay2.z + 1.5, -1.25);
        const rv = stockBuild('rv', { fuel: 0 });
        weather(rv, 0.5, 0.22, 4);
        this.addVehicle(rv, g.bay2.x + 4.3, -3.7, 0.18);
      }
      this.player.walker.place(g.spawn.x, g.spawn.z, g.spawn.heading);
      this.input.lookYaw = g.spawn.heading;
    } else {
      this.takeKnown();
      this.workshopKept = this.restore?.workshop;
      const b = this.restore?.vehicles[0]?.build ?? decodeBuild(p.build, { fuel: 0.7 });
      const v = this.placeOnRoad(b, p.s);
      if (this.restore) {
        v.radioOn = !!this.restore.vehicles[0].radioOn && this.radioCanPlay(v);
        v.radioSong = this.restore.vehicles[0].radioSong ?? 0;
        if ((this.restore.vehicles[0].room ?? 0) < roomRev(v.build.frame)) this.roomOld.add(v);
        for (const d of this.restore.done) this.done.add(d);
        this.restoreLoose(this.restore.loose.filter((l) => l.on === 0));
        this.restoreHands(this.restore);
        const movedR = this.movedWords();
        if (movedR) this.ui.say(movedR, 5);
      }
      v.sys.startNow();
      this.seated = v;
      this.focus = v;
    }
    await Promise.all([...this.vehicles.map((v) => v.view.settled()), this.loose.settled()]);
    this.loose.update(0);
    this.loose.flushMerge();
    // (the world round the workshop built before the game shows: the country seen through its door, the road out)
    if (this.worldView || this.provingView) await this.buildWorldAround();
    // (once the model is in: where its clocks are)
    if (this.seated) this.input.lookPitch = this.seatPitch(this.seated);
  }

  /**
   * J5's workshop (docs/V3/plan/growth.md §一 1–3): the Sugar Cube's thirty parts about the room (the tutorial; a
   * whole car, ?project=full, has none to lay out), each where a mechanic would put it — the engine on the floor by
   * the car's nose, the gearbox, radiator and exhaust on the steel rack, the wheels by the tyre changer, the seats
   * along the shelves, the doors, the bonnet and the boot lid flat on the floor in the free end of the room, the
   * bumpers in front of the shelves, the small things on them, the battery on its charger; a can of petrol by the
   * drums; on the bench a water bottle for the radiator, motor oil, drinking water, and two packs of crackers;
   * by the recycler two boxes of old components and a dead television, the 50 scrap the plastic scraper costs
   * (the foraging knife and basket are the forage system's, at one's feet). No other vehicle.
   */
  private layStart(parts: boolean, take: (where: string) => { x: number; y: number; z: number; yaw: number } | undefined): void {
    const lay = (inst: KitPart['inst'], x: number, y: number, z: number, yaw: number): void => {
      const l = this.loose.addPart(inst, x, y, z, yaw);
      this.loose.seat(l, y, y <= 0.01, y > 0.01);
    };
    if (parts) {
      for (const k of startParts(this.rough)) {
        const at = START_SPOTS[k.mount];
        if (at) lay(k.inst, at[0], 0, at[1], at[2]);
        else {
          const sp = take(k.spot === 'charger' ? 'charger' : k.spot === 'rack' ? 'rack' : k.spot === 'shelf' ? 'shelf' : 'floor');
          if (sp) lay(k.inst, sp.x, sp.y, sp.z, sp.yaw);
        }
      }
    }
    // Pillar 3: 100% WYSIWYG Starter Garage — all baked fake props stripped; every visible object on the shelves,
    // bench, windowsills, and floor is seated cleanly on its exact shelf board / surface with horizontal centering.
    const putTool = (where: string, t: Tool): void => {
      const sp = take(where);
      if (!sp) return;
      const l = this.loose.addTool(t, sp.x, sp.y, sp.z, sp.yaw);
      this.loose.seat(l, sp.y, sp.y <= 0.01, sp.y > 0.01);
    };
    const putItem = (where: string, id: string, overrides?: Partial<ItemInstance>): void => {
      if (!hasItem(id)) return;
      const sp = take(where) ?? take('shelf') ?? take('bench') ?? take('floor');
      if (!sp) return;
      const l = this.loose.addItem(newItem(id, overrides), sp.x, sp.y, sp.z, sp.yaw);
      this.loose.seat(l, sp.y, sp.y <= 0.01, sp.y > 0.01);
    };
    // v10 0 km starter garage scarcity baseline: 8 L petrol, 0.6 L drinking water, 1.5 L half-can engine oil;
    // removed free spray cans, enamel mug, extra oilcan, turntable & all vinyls (keep 1 tape deck + 1 cassette)
    putTool('cans', newTool('jerrycan', { fuel: START_GARAGE_FUEL, litres: START_GARAGE_PETROL_L }));
    putItem('cans', 'junk_barrel');
    putItem('cans', 'junk_bucket_paint');
    // Bench essentials: radiator water bottle, 1.5 L half-can motor oil, 0.6 L drinking water, snacks, plate
    // (retired `sponge` removed — cleaning starts once the player crafts `scraper_1` on the J5 workbench)
    for (const t of [newTool('bottle'), newTool('oilcan', { litres: START_GARAGE_OIL_L })]) putTool('bench', t);
    putItem('bench', 'drink_water', { litres: START_GARAGE_WATER_L });
    for (const id of ['food_biscuits', 'food_biscuits', 'drink_soda', 'junk_plate']) putItem('bench', id);
    // E5: random 0 km starting biome climate aid (warm coat for cold starts, extra water bottle for hot starts)
    const startBiome = this.world ? BIOMES[this.world.spine.plan.biomeOf(0)] : undefined;
    if (startBiome) {
      if (startBiome.kin === 'alpine' || startBiome.tempDay <= 8) {
        putItem('bench', 'wear_padded');
      } else if (startBiome.kin === 'desert' || startBiome.tempDay >= 30) {
        putItem('bench', 'drink_water', { litres: 1 });
      }
    }
    // Sunny windowsills: decorative workshop items (FIX-7b: no free Ch.1 plant pots at 0 km)
    for (const id of ['junk_mug', 'junk_candle']) putItem('sill', id);
    // Wooden shelves: supplies crate, snacks, lamp, plastic crate (no extra oilcan)
    for (const id of ['crate_supps', 'food_chips', 'junk_box_food', 'junk_crate_plastic', 'junk_lamp']) putItem('shelf', id);
    // Floor corners: real drum, workshop stool, bucket & mop replacing baked fake drums/brooms/boxes
    for (const id of ['junk_barrel', 'junk_stool', 'junk_bucket', 'junk_mop']) putItem('floor', id);
    // the junk the scraper is made from (exact 50 scrap for J5), by the recycler; plus 1 tape deck + 1 starter cassette (no turntable/vinyls)
    if (this.workshop) {
      const pile: [number, number, number][] = [
        [3.85, -3.45, 0.3],
        [3.55, -2.72, -0.25],
        [2.95, -3.75, 0.1],
      ];
      START_JUNK.forEach((id, i) => {
        const l = this.loose.addItem(newItem(id), pile[i][0], 0, pile[i][1], pile[i][2]);
        this.loose.seat(l, 0, true, false);
      });
      putItem('shelf', START_GARAGE_TAPE);
      const deckSp = take('shelf') ?? take('bench') ?? take('floor');
      if (deckSp) {
        const l = this.loose.addPart(newInstance('radio_tape'), deckSp.x, deckSp.y, deckSp.z, deckSp.yaw);
        this.loose.seat(l, deckSp.y, deckSp.y <= 0.01, deckSp.y > 0.01);
      }
    }
  }

  /** the line for a save that was made fit for another revision of the generator (written out in English, as the kernel writes its own); null: it was not */
  private movedWords(): string | null {
    if (!this.movedWorld) return null;
    console.info(`[world] ${WORLD_CHANGED.en}`);
    // (this line stands: the one for being out on the road, which the first step would say over it, is not said)
    this.saidOnRoad = true;
    return WORLD_CHANGED.zh;
  }

  private focusWorldPos(): { x: number; y: number; z: number } {
    const sv = this.seated;
    if (sv) return { x: sv.sim.px, y: sv.sim.py, z: sv.sim.pz };
    return { x: this.player.walker.x, y: this.player.walker.y, z: this.player.walker.z };
  }

  private syncCameraAndEnvForBarrier(): void {
    const { x, y, z } = this.focusWorldPos();
    this.core.maybeRebase(x, y, z);
    const o = this.core.origin;
    const cam = this.core.camera;
    if (this.menuCam?.active) {
      this.menuCam.apply(0, cam, o);
      this.applyMenuCamFov(0, cam, true);
    } else if (this.seated) {
      this.rig.lookYaw = this.input.lookYaw;
      this.rig.lookPitch = this.input.lookPitch;
      this.rig.update(0, this.seated.sim, this.seated.view.pose);
      cam.position.set(this.rig.x - o.x, this.rig.y - o.y, this.rig.z - o.z);
      cam.quaternion.set(this.rig.qx, this.rig.qy, this.rig.qz, this.rig.qw).multiply(QFIX);
    } else {
      const w = this.player.walker;
      const e = w.eye(this.eyeP);
      cam.position.set(e.x - o.x, e.y - o.y, e.z - o.z);
      this.qa.setFromAxisAngle(Y, -w.heading);
      this.qb.setFromAxisAngle(Z, w.pitch);
      cam.quaternion.copy(this.qa).multiply(this.qb).multiply(QFIX);
    }
    cam.updateMatrixWorld();
    this.env.camX = cam.position.x + o.x;
    this.env.camZ = cam.position.z + o.z;
    if (this.world) {
      this.world.spine.project(x, z, NaN, this.pr);
      this.world.spine.biomeAt(this.pr.s, this.bl);
      this.world.spine.skyAt(this.pr.s, this.blSky);
    } else {
      this.bl.a = this.bl.b = 0;
      this.bl.t = 0;
      this.blSky.a = this.blSky.b = 0;
      this.blSky.t = 0;
    }
    this.env.update(0, this.time, this.blSky.a, this.blSky.b, this.blSky.t, this.world, 0, 0, 0, this.world ? this.roadS : undefined);
  }

  /** the world round where one is, built under the loading card (a few seconds at most) */
  private async buildWorldAround(): Promise<void> {
    const wv = this.worldView;
    const pv = this.provingView;
    if (!wv && !pv) return;
    if (!this.params.shot) this.env.deferInitialClouds(true);
    this.syncCameraAndEnvForBarrier();
    const { x, z } = this.focusWorldPos();
    const crowns = wv?.crowns ?? null;
    const t0 = performance.now();
    const yieldTick = (): Promise<void> =>
      new Promise((r) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => r()) : setTimeout(r, 0)));
    for (;;) {
      wv?.update(x, z, 40);
      pv?.update(0, x, z, 40);
      crowns?.update();
      const pending = (wv?.pending ?? 0) + (pv?.pending ?? 0) + (crowns?.pendingBakes ?? 0);
      if (pending === 0 || performance.now() - t0 >= 15000) break;
      await yieldTick();
    }
    crowns?.update();
  }

  /** Complete any post-menu world chunks + sliced initial cloud cubemap under #mc-load after shaders compile. */
  async prepareInitialCloudsSliced(onProgress?: (frac: number) => void): Promise<void> {
    this.syncCameraAndEnvForBarrier();
    if (this.worldView || this.provingView) {
      await this.buildWorldAround();
    }
    if (this.params.shot || !this.env.clouds) {
      this.env.deferInitialClouds(false);
      this.cloudsPrepared = true;
      onProgress?.(1);
      return;
    }
    this.env.deferInitialClouds(true);
    const yieldTick = (): Promise<void> =>
      new Promise((r) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => r()) : setTimeout(r, 0)));
    const t0 = performance.now();
    for (;;) {
      const res = this.env.stepInitialClouds(8, 10);
      onProgress?.(res.progress);
      if (res.done || performance.now() - t0 >= 8000) break;
      await yieldTick();
    }
    this.env.deferInitialClouds(false);
    this.cloudsPrepared = true;
  }

  private readonly pitchV = new THREE.Vector3();
  /**
   * How far down one looks on sitting in: enough that the clocks show above the bottom of the view (a
   * pickup's high seat over a low dash, a bike's bars), level when they already do.
   */
  private seatPitch(v: ModVehicle): number {
    const needle = Object.values(v.view.needles)[0];
    if (!needle) return v.view.frame.balance ? -0.15 : 0;
    v.view.model.updateMatrixWorld(true);
    const n = v.view.model.worldToLocal(needle.getWorldPosition(this.pitchV));
    const cg = v.sys.derived.cg;
    const e = v.sim.spec.eye;
    const below = Math.atan2(e.y + cg.y - n.y, Math.max(0.2, n.x - (e.x + cg.x)));
    // (the clocks some 22° under the middle of the view sit in its lower fifth)
    return -Math.max(0, Math.min(0.18, below - 0.38));
  }

  /**
   * The vehicles of a save whose living space was made anew since it was written (SavedVehicle.room under the frame's
   * roomRev): what rode in them is put in again where there is room now (restow) — and what there is to put in so,
   * by its vehicle.
   */
  private readonly roomOld = new Set<ModVehicle>();
  private readonly restowing = new Map<ModVehicle, NonNullable<Held>[]>();

  /** a saved thing that rode in a vehicle is to be put in anew: its place there is no more (or it never had one) */
  private restowed(l: SavedLoose, v: ModVehicle | undefined): boolean {
    if (!v || (l.pos && l.rot && !this.roomOld.has(v))) return false;
    const h: Held = l.part ? { kind: 'part', inst: l.part } : l.tool ? { kind: 'tool', tool: l.tool } : l.item ? { kind: 'item', item: backInTheWorld(l.item) } : null;
    if (!h) return true;
    let q = this.restowing.get(v);
    if (!q) {
      this.restowing.set(v, (q = []));
      void this.restow(v);
    }
    q.push(h);
    return true;
  }

  /**
   * What rode in a vehicle put in again, once its model is there: the big things first, each where the vehicle has
   * room for it (as the left button packs it in); what finds none is stood on the ground by its door. Said once.
   */
  private async restow(v: ModVehicle): Promise<void> {
    await v.view.settled();
    const q = this.restowing.get(v) ?? [];
    this.restowing.delete(v);
    this.roomOld.delete(v);
    if (!this.vehicles.includes(v)) return;
    const size = (h: NonNullable<Held>): number => (carryOf(h) === 'large' ? 2 : carryOf(h) === 'medium' ? 1 : 0);
    q.sort((a, b) => size(b) - size(a));
    let out = 0;
    for (const h of q) {
      if (!this.cargo.boxOf(h)) {
        await this.loose.objectFor(h);
        for (let i = 0; i < 20 && !this.cargo.boxOf(h); i++) await new Promise((r) => setTimeout(r, 0));
      }
      if (!this.vehicles.includes(v)) return;
      const at = this.cargo.packSpot(v, h);
      if (at) {
        this.cargo.stow(v, at.zone, at.spot, h);
        continue;
      }
      // (no room: on the ground beside it, to its right, one after another along it)
      v.sim.basis(this.overBasis);
      const b = this.overBasis;
      const side = v.view.frame.body.halfWidth + 0.9;
      const along = -1.5 + (out % 6) * 0.7;
      const x = v.sim.px + b[0] * along + b[6] * (side + Math.floor(out / 6) * 0.7);
      const z = v.sim.pz + b[2] * along + b[8] * (side + Math.floor(out / 6) * 0.7);
      this.ground.sample(x, z, this.gs);
      const y = this.gs.h + 0.05;
      const l = h.kind === 'part' ? this.loose.addPart(h.inst, x, y, z, 0) : h.kind === 'tool' ? this.loose.addTool(h.tool, x, y, z, 0) : this.loose.addItem(h.item, x, y, z, 0);
      this.loose.drop(l);
      out++;
    }
    this.cargo.weigh(v);
    if (q.length) this.ui.say(out ? `车厢重新隔过了：里面的东西重新摆了一遍，${out} 件放不下的在车旁边` : '车厢重新隔过了：里面的东西重新摆了一遍', 5);
  }

  /** the things of a save: on the floor where they lay, on board the vehicle they rode on */
  private restoreLoose(list: SavedLoose[]): void {
    for (const l of list) {
      if (l.on !== undefined && this.restowed(l, this.vehicles[l.on])) continue;
      const thing = l.part ? this.loose.addPart(l.part, l.x, l.y + 0.05, l.z, l.yaw) : l.tool ? this.loose.addTool(l.tool, l.x, l.y + 0.05, l.z, l.yaw) : l.item ? this.loose.addItem(backInTheWorld(l.item), l.x, l.y + 0.05, l.z, l.yaw) : null;
      const v = l.on !== undefined ? this.vehicles[l.on] : undefined;
      if (thing && v && l.pos && l.rot) {
        this.loose.ride(thing, v, { pos: new THREE.Vector3().fromArray(l.pos), rot: new THREE.Quaternion().fromArray(l.rot) });
        if (l.zone) thing.stow = l.zone;
        if (l.lie) thing.lie = l.lie;
      }
    }
    // (what rides in each vehicle weighs on it again)
    for (const v of this.vehicles) this.cargo.weigh(v);
  }

  cargoChanged(v: ModVehicle): void {
    this.cargo.weigh(v);
  }

  /** a list is open (Tab): G there puts the thing in the hands into the list, so the hands do not offer G for putting it down (player.ts) */
  get listOpen(): boolean {
    return !!this.listV;
  }

  // ------------------------------------------------------------------ the body (vitals.ts)

  /** is one under the workshop's roof (in a vehicle: is it) */
  /** what the one on foot stands under this frame (a building by the road, a canopy), worked out once a frame: shelterOf */
  private coverNow: SiteObject | null = null;
  private shelterNow = 0;

  /**
   * How shut in from the weather the one on foot is (docs/V3/nodes/M1-interact.md), 0 the open sky … 1 a closed
   * cab: inside the workshop (less with its doors open), inside a building by the road through its doorway, under
   * a canopy only a little. The rain is heard through it as from a cab, and does not fall on one.
   */
  private shelterOf(): number {
    this.coverNow = null;
    if (this.seated) return 0;
    // (inside a vehicle's living space: shut in as its cab, by its doors)
    const ab = this.player.aboard;
    if (ab) {
      // Tadpole trailer has frame.enclosed = 0 (engineless towed box) yet has a solid roof & rear door: stay dry in rain
      if (ab.v.view.frame.id === 'trailer' || ab.v.view.frame.towed) {
        const trunk = ab.v.build.parts['trunk'];
        const doorOpen = !trunk || ab.v.view.panelOpen('trunk') > 0.5;
        return doorOpen ? 0.65 : 0.90;
      }
      return 1 - this.cabinOpen(ab.v);
    }
    if (this.place === 'garage' && (!this.seamless || this.indoors())) return this.garage?.doorsOpen?.() ? 0.75 : 0.95;
    if (!this.world) return 0;
    const w = this.player.walker;
    const o = this.world.sites.coverAt(w.x, w.y + 1.5, w.z);
    this.coverNow = o;
    if (!o) return 0;
    // (a doorway lets a little of the outside in; a wide gate more; a canopy keeps only the rain off one)
    return o.kind === 'canopy' ? 0.3 : o.b?.gate ? 0.8 : 0.94;
  }

  private indoors(): boolean {
    const sv = this.seated;
    const w = this.player.walker;
    return !!this.garage?.indoors?.(sv ? sv.sim.px : w.x, sv ? sv.sim.pz : w.z);
  }

  /** true when seated inside a roofed vehicle frame (excludes roofless buggies & motorcycles) */
  private hasSeatRoof(sv: ModVehicle | null): boolean {
    return !!sv && sv.view.frame.enclosed > 0 && !sv.view.frame.balance;
  }

  /** true when seated inside a sealed roofed cabin (solid doors fitted and closed) */
  private hasSealedCab(sv: ModVehicle | null): boolean {
    return this.hasSeatRoof(sv) && sv!.sys.derived.enclosed > 0.5 && this.cabinOpen(sv!) < 0.25;
  }

  /**
   * The air round one (°C): the weather's, and what one has put between oneself and it (docs/V3/plan/finish.md §三.2).
   * A closed cab with its engine running is heated and cooled: 20 to 25. A room — a building by the road, a living
   * space, a closed cab standing, the workshop (never under 15) — is 8 °C nearer 20 than outside. A roof alone (a
   * canopy, a cab without its doors) keeps the sun off: a hot day is 6 °C cooler under it, never under 26.
   */
  bodyAirC(): number {
    const out = this.env.state.temp;
    const sv = this.seated;
    const acV = sv ?? this.player?.aboard?.v ?? null;
    const hasRoof = this.hasSeatRoof(acV);
    const sealedCab = this.hasSealedCab(acV);
    if (acV && acV.sys.running && sealedCab) return Math.min(25, Math.max(out, 20));
    const garage = this.place === 'garage' && (!this.seamless || this.indoors());
    // (how shut in: a seat's or standing camper's by its cab — a roof over one at least —, on foot by what is round one)
    const shut = sv ? (sealedCab ? 0.9 : hasRoof ? 0.4 : 0) : Math.max(this.shelterNow, sealedCab ? 0.9 : hasRoof ? 0.4 : 0);
    let c = out;
    if (garage || shut >= 0.75) c += Math.max(-8, Math.min(8, 20 - c));
    else if (shut >= 0.25 && c > 26) c = Math.max(26, c - 6);
    // (a fire close by — a lit stove: the systems' own, the warmest of them — warms the air one feels, as far as a mild room's and no further)
    if (c < FIRE_WARMS_TO && this.warmers.length) {
      const px = sv ? sv.sim.px : this.player.walker.x;
      const pz = sv ? sv.sim.pz : this.player.walker.z;
      let warm = 0;
      for (const f of this.warmers) warm = Math.max(warm, f(px, pz));
      if (warm > 0) c = Math.min(FIRE_WARMS_TO, c + warm);
    }
    return garage ? Math.max(c, 15) : c;
  }

  /** how one is dressed for the air outside, for the Tab's line over 我身上 */
  bodyAir(): { warmth: number; outC: number; feel: '' | 'cold' | 'hot' } {
    const outC = this.env.state.temp;
    return { warmth: this.warmth(), outC, feel: this.airFeel(outC) };
  }

  private lastTempRate = 0;
  private readonly thermalScratch = {
    airC: 20,
    sunLoadC: 0,
    windChillC: 0,
    effC: 20,
    inAcCab: false,
    hasFire: false,
    shelter: 0,
    sheltered: false,
  };

  /** Live outdoor solar load (+0..4.5 °C), wind chill (-0..6 °C), A/C cab, fire proximity, and shelter fraction (zero-alloc) */
  private bodyThermal(): { airC: number; sunLoadC: number; windChillC: number; effC: number; inAcCab: boolean; hasFire: boolean; shelter: number; sheltered: boolean } {
    const airC = this.bodyAirC();
    const sv = this.seated;
    const acV = sv ?? this.player?.aboard?.v ?? null;
    const hasRoof = this.hasSeatRoof(acV);
    const sealedCab = this.hasSealedCab(acV);
    const inAcCab = !!acV && acV.sys.running && sealedCab;
    const garage = this.place === 'garage' && (!this.seamless || this.indoors());
    const shelter = garage ? 0.95 : sv ? (sealedCab ? 0.95 : hasRoof ? 0.4 : 0) : Math.max(this.shelterNow, sealedCab ? 0.95 : hasRoof ? 0.4 : 0);
    const rain = this.env.state.rain;
    const cloud = this.env.state.cloud;
    const daylight = this.env.sky.daylight;
    const sunLoadC = !hasRoof && shelter < 0.25 && rain < 0.1 ? 4.5 * daylight * (1 - 0.7 * cloud) : 0;
    const windChillC = shelter < 0.5 && !sealedCab && airC < 12 ? Math.min(6.0, 0.4 * this.env.state.wind) : 0;
    let hasFire = false;
    if (this.warmers.length) {
      const px = sv ? sv.sim.px : this.player.walker.x;
      const pz = sv ? sv.sim.pz : this.player.walker.z;
      for (const f of this.warmers) {
        if (f(px, pz) > 0) {
          hasFire = true;
          break;
        }
      }
    }
    const out = this.thermalScratch;
    out.airC = airC;
    out.sunLoadC = sunLoadC;
    out.windChillC = windChillC;
    out.effC = airC + sunLoadC - windChillC;
    out.inAcCab = inAcCab;
    out.hasFire = hasFire;
    out.shelter = shelter;
    out.sheltered = hasRoof || shelter >= 0.25;
    return out;
  }

  /** GameContext hook for BedRest extreme-cold entry guard */
  envBodyAir(): { effC: number; coldLine: number; shelter: number } {
    const th = this.bodyThermal();
    const l = airLines(this.warmth(), hasEffect(this.body, 'wet'), this.vitalsR, th.effC, this.waterproof());
    const m = buffBodyMods(this.buffs, resetBodyMods(this.bodyMods));
    return { effC: th.effC, coldLine: l.cold - m.warmth - (hasEffect(this.body, 'rested') ? 3 : 0), shelter: th.shelter };
  }

  /** what the air round one will do to one as one is dressed (default: live effective thermal incl. sunLoadC/wetness/waterproof; explicit `c`: outside preview) */
  airFeel(c?: number): '' | 'cold' | 'hot' {
    const m = buffBodyMods(this.buffs, resetBodyMods(this.bodyMods));
    const wp = this.waterproof();
    if (c === undefined) {
      const th = this.bodyThermal();
      const wet = hasEffect(this.body, 'wet');
      const l = airLines(this.warmth(), wet, this.vitalsR, th.effC, wp);
      const coldLine = l.cold - m.warmth - (hasEffect(this.body, 'rested') ? 3 : 0);
      const hotLine = l.hot + m.heatLineBonus;
      return th.effC < coldLine ? 'cold' : th.effC > hotLine ? 'hot' : '';
    }
    const l = airLines(this.warmth(), false, this.vitalsR, c, wp);
    return c < l.cold - m.warmth ? 'cold' : c > l.hot + m.heatLineBonus ? 'hot' : '';
  }

  /** the body, every step: what one does to it, what it does to one */
  private stepBody(dt: number, shift: boolean): void {
    const b = this.body;
    this.vitHud ??= new VitalsHud(this.ui.root);
    const w = this.player.walker;
    const moving = !this.seated && Math.hypot(w.vx ?? 0, w.vz ?? 0) > 0.6;
    const sprinting = !this.seated && shift && moving && canSprint(b);
    const jumps = w.jumps - this.jumpsSeen;
    this.jumpsSeen = w.jumps;
    const th = this.bodyThermal();
    if (this.deadT < 0) {
      // Buffs always count down while alive, even when survival needs are toggled off
      this.buffs.step(dt);
      if (this.assists.needs) {
        // (sitting still in a seat or resting on a bed/cot: energy comes back slowly — docs/V3/plan/growth.md §四)
        const resting = (!!this.seated && Math.abs(this.seated.sim.kmh) < 1) || !!this.isResting?.();
        const mods = buffBodyMods(this.buffs, resetBodyMods(this.bodyMods));
        const wp = this.waterproof();
        const outdoorRain = !this.seated && (this.seamless ? !this.indoors() : this.place === 'road') && this.shelterNow < 0.25 && this.env.state.rain > 0.15;
        const seatedRain = !!this.seated && !this.hasSealedCab(this.seated) && !this.indoors() && this.env.state.rain > 0.15;
        const rainRaw = outdoorRain || seatedRain;
        const ev = stepVitals(
          b,
          {
            dt,
            sprinting,
            jumped: jumps > 0,
            ambientC: th.airC,
            sunLoadC: th.sunLoadC,
            windChillC: th.windChillC,
            inAcCab: th.inAcCab,
            hasFire: th.hasFire,
            sheltered: th.shelter >= 0.75,
            warmth: this.warmth(),
            waterproof: wp,
            rain: rainRaw && wp < 0.85,
            resting,
            mods,
          },
          this.vitalsR,
        );
        this.lastTempRate = ev.tempRate ?? 0;
        if (ev.hurt > 0) {
          this.vitHud.hurt();
          this.sound('hurt', Math.min(1, ev.hurt / 4));
        }
        if (ev.vomit) {
          this.vitHud.hurt();
          this.sound('hurt', 0.8);
          this.ui.say('吐了……', 2);
        }
        // (health going: the bar's grey end grows; thermal heat/cold drains stay visual-only — zero 240fps pain-audio spam)
        if (ev.sapped > 0) {
          this.vitHud.sap();
          if (shouldPlaySapAudio(b.capWhy, this.time, this.sapSoundAt)) {
            this.sapSoundAt = this.time;
            this.sound('hurt', 0.3);
          }
        }
        // a fall (from how fast one came down), a crash (the vehicle one sits in, how fast it hit)
        this.knocksOnBody();
        if (b.dead && !ev.died) this.onDeath(this.lastBlow);
        if (ev.died) this.onDeath(ev.why);
      } else {
        // (the needs off: only stamina, as one sprints)
        const keep = { food: b.food, water: b.water, temp: b.temp, hp: b.hp, cap: b.cap, deathCap: b.deathCap };
        stepVitals(b, { dt, sprinting, jumped: jumps > 0, ambientC: 20, warmth: 20, rain: false });
        Object.assign(b, keep);
        this.lastTempRate = 0;
      }
    } else this.stepDeath(dt);
    // on foot: slower frozen, heat-struck or hurt; faster under speed buff (energy drink / cola / hot coffee / honey meals)
    const spd = speedBuffFactor(this.buffs);
    const baseSpd = spd > 1 && hasEffect(b, 'energy') ? speedFactor(b) / 1.5 : speedFactor(b);
    w.speedScale = baseSpd * spd;
    this.sprintB += ((sprinting ? 1 : 0) - this.sprintB) * (1 - Math.exp(-dt * 6));
    this.vitHud.update(b, th.effC, dt, this.buffs.entries(), {
      tempRate: this.lastTempRate,
      sunLoadC: th.sunLoadC,
      inAcCab: th.inAcCab,
      sheltered: th.sheltered,
    });
    // breathing hard, the heart
    this.bodySounds(dt, b);
    // the restore points: every five minutes of play
    if (this.params.keep && this.deadT < 0 && (this.restoreT += dt) > 300) {
      this.restoreT = 0;
      const s = this.snapshot();
      if (s) pushRestore(s);
    }
  }

  /** the landings and the vehicle's knocks seen so far (a new one: a blow to the body), and what the last blow was */
  private landsSeen = -1;
  private hitsSeen = new WeakMap<ModVehicle, number>();
  private lastBlow: VitalsEvents['why'] = '';

  /**
   * What the world does to the body (docs/V3/plan/growth.md §四, Nomad Drive's numbers): a fall — from how fast one
   * came down, v²/2g — hurts from 6 m (5 to 100 by 25 m, the end beyond); a knock of the vehicle one sits in at 6 m/s
   * and more hurts 1 to 15 by 20 m/s. A blow of over 8: hurt for a while (a limp).
   */
  private knocksOnBody(): void {
    const b = this.body;
    const w = this.player.walker;
    if (this.landsSeen < 0) this.landsSeen = w.lands;
    if (w.lands !== this.landsSeen) {
      this.landsSeen = w.lands;
      const h = (w.landSpeed * w.landSpeed) / (2 * 9.81);
      const hp = Math.round(fallDamage(h) * this.hurtK());
      if (hp > 0 && !this.seated) this.blow(injure(b, hp, 'fall'), h >= 25 ? '' : '摔伤了');
    }
    const v = this.seated;
    if (v) {
      const was = this.hitsSeen.get(v);
      this.hitsSeen.set(v, v.sim.hits);
      if (was !== undefined && v.sim.hits !== was) {
        const hp = Math.round(crashDamage(v.sim.lastHitSpeed) * this.hurtK());
        if (hp > 0) this.blow(injure(b, hp, 'crash'), hp > 8 ? '撞伤了' : '');
      }
    }
  }

  /** strength of the sturdy superpower buff (PlayerHost hook for zero-penalty heavy furniture/engine carrying) */
  sturdyStrength(): number {
    return this.buffs.strength('sturdy');
  }

  /** how much a blow hurts at the difficulty (v8 5-tier hurt multiplier) */
  private hurtK(): number {
    return DIFFICULTY[this.difficulty].hurt;
  }

  private blow(ev: VitalsEvents, said: string): void {
    if (ev.hurt <= 0) return;
    this.lastBlow = ev.why;
    this.vitHud?.hurt();
    this.sound('hurt', Math.min(1, ev.hurt / 10));
    if (said && !ev.died) this.ui.say(said, 1.6);
    if (ev.died) this.onDeath(ev.why);
  }

  /** PlayerHost: mild burn when detaching a hot engine (> 70%) bare-handed */
  burnHand(hp: number): void {
    this.blow(injure(this.body, hp, 'thorn'), '');
  }

  /**
   * What keeps the cold out (docs/V3/plan/growth.md §四: clothes one wears): the nightdress one has on whatever happens
   * (4), and each piece of clothing worn its warmth.
   */
  warmth(): number {
    const worn = this.player.worn;
    let w = BASE_WARMTH;
    if (worn.hat) w += itemDef(worn.hat.item).wear?.warmth ?? 0;
    if (worn.jacket) w += itemDef(worn.jacket.item).wear?.warmth ?? 0;
    if (worn.gloves) w += itemDef(worn.gloves.item).wear?.warmth ?? 0;
    if (worn.pants) w += itemDef(worn.pants.item).wear?.warmth ?? 0;
    if (worn.shoes) w += itemDef(worn.shoes.item).wear?.warmth ?? 0;
    return w;
  }

  /** total waterproof rain resistance from worn gear (0..1; zero per-frame allocation) */
  waterproof(): number {
    const worn = this.player.worn;
    let wp = 0;
    if (worn.hat) wp += itemDef(worn.hat.item).wear?.waterproof ?? 0;
    if (worn.jacket) wp += itemDef(worn.jacket.item).wear?.waterproof ?? 0;
    if (worn.gloves) wp += itemDef(worn.gloves.item).wear?.waterproof ?? 0;
    if (worn.pants) wp += itemDef(worn.pants.item).wear?.waterproof ?? 0;
    if (worn.shoes) wp += itemDef(worn.shoes.item).wear?.waterproof ?? 0;
    return Math.max(0, Math.min(1, wp));
  }

  /** the body's sounds as they were last heard: out of breath (and the next breath due in), the next heartbeat due in */
  private readonly bodyS = { winded: false, breathT: 0, beatT: 0 };

  /**
   * The body's sounds, the archive's recordings of them: out of breath from when stamina runs low, a pant at a
   * time, fast and then slower as it comes back, and the breath got back at last; the heart when badly hurt, a beat
   * at a time, quicker the worse it is. Without the archive, the synthesized loops as before.
   */
  private bodySounds(dt: number, b: Vitals): void {
    const f = this.foley;
    const s = this.bodyS;
    const rec = !!f && f.has('breath_fast');
    if (!f || !rec) {
      if (!this.seated && b.stamina < 20 + (this.loopsOn.has('breath') ? 15 : 0)) this.loopsNow.set('breath', {});
      if (b.hp < 25 && this.deadT < 0) this.loopsNow.set('heart', {});
      return;
    }
    if (!this.seated && b.stamina < 20) s.winded = true;
    if (s.winded && (s.breathT -= dt) <= 0) {
      if (this.seated || b.stamina >= 45) {
        if (!this.seated) f.cue('breath_end', 1);
        s.winded = false;
        s.breathT = 0;
      } else {
        const fast = b.stamina < 25;
        f.cue(fast ? 'breath_fast' : 'breath_slow', 1);
        s.breathT = fast ? 0.8 : 1.15;
      }
    }
    if (b.hp < 25 && this.deadT < 0) {
      if ((s.beatT -= dt) <= 0) {
        f.cue('heartbeat', 0.8 + 0.4 * (1 - b.hp / 25));
        s.beatT = 0.62 + 0.5 * (b.hp / 25);
      }
    } else s.beatT = 0;
  }

  /** eaten or taken: meals delegate full nutrition & buffs to kitchen.ate() via body:ate; spoiled perishables cause sick2 with zero buffs (N3); unsafe raw items give single-pass 30% hunger + unified sick1 (never downgrading sick2) with zero free buffs (D3) */
  consume(item: ItemInstance): void {
    const d = itemDef(item.item);
    if (d.cat !== 'meal') {
      const rotten = !!d.perish && freshNow(item, itemNow()) <= 0.001;
      if (rotten) {
        const ev = eatVital(this.body, 4, 0, 'sick2', this.vitalsR);
        this.sound('yuck', 0.9);
        this.ui.say('放坏了……肚子一阵翻江倒海！', 2.4);
        if (ev.sapped > 0) {
          this.vitHud?.sap();
          this.sound('hurt', 0.6);
        }
        if (ev.died) this.onDeath('sick');
      } else if (d.eat) {
        const rawUnsafe = isRawUnsafe(d);
        const effFood = rawUnsafe ? rawUnsafeFood(d.eat.food) : d.eat.food;
        const effHp = rawUnsafe ? Math.min(0, d.eat.hp) : d.eat.hp;
        const effEffect = rawUnsafe ? rawUnsafeEffect(d.eat.effect) : d.eat.effect;
        const effTemp = rawUnsafe ? undefined : d.eat.temp;
        const effCure = rawUnsafe ? undefined : d.eat.cure;
        if (effFood !== 0 || effHp !== 0 || effEffect || d.eat.water || effTemp || effCure) {
          // (poison — a deadly mushroom's health off at once: the bar's grey end jumps)
          const ev = eatVital(this.body, effFood, effHp, effEffect, this.vitalsR, {
            water: d.eat.water,
            temp: effTemp,
            cure: effCure,
          });
          if (ev.sapped > 0) {
            this.vitHud?.sap();
            this.sound('hurt', 0.6);
          }
          if (ev.died) this.onDeath('sick');
        }
        if (rawUnsafe && !this.done.has('d3:raw_eat')) {
          this.done.add('d3:raw_eat');
          this.ui.say('生的，煮熟再吃', 3.2);
        }
        if (!rawUnsafe && d.eat.buffs?.length) {
          for (const bf of d.eat.buffs) {
            this.buffs.add(bf.id, bf.sec, bf.slot ?? 'other', bf.strength ?? 1);
          }
        }
      }
    }
    if (d.heal) {
      medicate(this.body, d.heal.hp, d.heal.warm ?? 0, this.vitalsR);
      if (d.heal.cap) mendVital(this.body, d.heal.cap, this.vitalsR);
      if (d.heal.cure) cureVital(this.body);
      if (d.heal.treat) treatVital(this.body, 0, this.vitalsR);
    }
    // (eaten: kitchen.ate() settles cooked & DevPanel meals; other systems may also listen)
    this.events.emit('body:ate', { item });
  }

  private grantDrinkBuff(liquid: DrinkLiquid, litres: number): void {
    if (!(litres > 0)) return;
    switch (liquid) {
      case 'soda':
        this.buffs.extend('cool', drinkBuffDuration('soda', 25, litres), 25, 'drink', 1.0);
        break;
      case 'cola':
        this.buffs.extend('speed', drinkBuffDuration('cola', 20, litres), 20, 'drink', 1.0);
        this.buffs.extend('cool', drinkBuffDuration('cola', 15, litres), 15, 'drink', 0.6);
        break;
      case 'energy':
        this.buffs.extend('speed', drinkBuffDuration('energy', 30, litres), 30, 'drink', 2.0);
        break;
      case 'coffee':
        this.buffs.extend('warm', drinkBuffDuration('coffee', 35, litres), 35, 'drink', 1.2);
        this.buffs.extend('speed', drinkBuffDuration('coffee', 30, litres), 30, 'drink', 1.2);
        break;
      case 'milk':
        this.buffs.extend('sturdy', drinkBuffDuration('milk', 25, litres), 25, 'drink', 1.0);
        break;
      case 'beer':
        this.buffs.extend('sturdy', drinkBuffDuration('beer', 25, litres), 25, 'drink', 1.0);
        break;
      case 'spirit':
      case 'alcohol':
        // Alcohol causes peripheral vasodilation (drunk cold loss), never real thermal warming
        break;
      default:
        break;
    }
  }

  drank(liquid: DrinkLiquid, litres: number, _finished = false): void {
    drinkVital(this.body, liquid, litres, this.vitalsR);
    if (litres > 0) this.grantDrinkBuff(liquid, litres);
    // (said every frame the drink flows: only when someone listens, and with the one payload)
    if (this.events.has('body:drank')) {
      const e = this.drankEvent;
      e.liquid = liquid;
      e.litres = litres;
      this.events.emit('body:drank', e);
    }
  }

  /** one died: a first-aid kit carried brings one up again; else the restore points */
  private onDeath(why: VitalsEvents['why']): void {
    if (this.deadT >= 0) return;
    if (this.benchWs?.open) this.benchWs.closeBench(true);
    this.lastBenchWs = null;
    this.benchB = 0;
    this.deadT = 0;
    this.buffs.clear();
    const WHY: Partial<Record<VitalsEvents['why'], string>> = { starve: '饿得撑不住了。', thirst: '渴得撑不住了。', cold: '冻得撑不住了。', heat: '热得撑不住了。', sick: '病得撑不住了。', fall: '摔得太重了。', crash: '撞得太重了。' };
    this.deathWhy = WHY[why] ?? '伤得太重了。';
    this.player.use = null;
    this.closeTab();
    this.clearHeldInputs();
  }

  private deathWhy = '';

  /** Place revived player safely on level ground beside active vehicle (or road shoulder) and halt vehicle roll */
  private placeSafelyAfterRevive(): void {
    const car = this.seated ?? this.focus ?? this.vehicles[0] ?? null;
    if (car) {
      car.sim.vx = 0;
      car.sim.vz = 0;
      car.sim.vy = 0;
      car.sim.yawRate = 0;
      car.sim.setParkBrake(true);
      car.sim.throttle = 0;
      car.sim.brake = 1;
    }
    if (this.seated) {
      this.getOut(true);
    }
    if (car && this.world) {
      const side = (car.view.frame.body.halfWidth ?? 1.0) + 1.45;
      const sx = car.sim.px - Math.sin(car.sim.yaw) * side;
      const sz = car.sim.pz + Math.cos(car.sim.yaw) * side;
      this.player.walker.place(sx, sz, this.player.walker.heading, 2.0);
    } else if (this.world) {
      const st = { x: 0, y: 0, z: 0, phi: 0, bank: 0, grade: 0, curvature: 0, tx: 1, tz: 0, rx: 0, rz: 1, s: 0 };
      this.world.spine.at(Math.max(0, this.roadS), st as never);
      const sx = st.x + st.rx * 4.5;
      const sz = st.z + st.rz * 4.5;
      this.player.walker.place(sx, sz, this.player.walker.heading, 2.0);
    }
  }

  private stepDeath(dt: number): void {
    this.deadT += dt;
    // Smooth 1.8 s blackout before revival or formal DeathCard
    const lid = Math.min(1, this.deadT / 0.55);
    if (!this.death?.open) this.vitHud?.setRestFx({ lid, dawn: 0, healing: false });
    if (this.deadT < 1.8) return;

    // Branch A: first-aid kit in hands or backpack -> immune to -20% deathCap penalty
    const slot = this.player.slots.findIndex((h) => h?.kind === 'item' && !!itemDef(h.item.item).revive);
    if (slot >= 0 && !this.death?.open) {
      const h = this.player.slots[slot] as { kind: 'item'; item: ItemInstance };
      const hp = itemDef(h.item.item).revive!.hp;
      this.player.slots[slot] = null;
      reviveVital(this.body, hp, this.vitalsR);
      this.placeSafelyAfterRevive();
      this.vitHud?.setRestFx({ lid: 0, dawn: 0, healing: false });
      this.deadT = -1;
      this.ui.showBanner?.('急救箱生效', '紧急抢救成功 · 免疫生命上限扣除', 'heal', 2.4);
      this.ui.say(`${itemDef(h.item.item).name.zh}救了你一命（当前上限 ${Math.round(deathCapOf(this.body, this.vitalsR))}%）。`, 3);
      return;
    }

    // Branch B: dual-track soft death revival (-20% deathCap at baseline difficulty)
    const penalty = DIFFICULTY[this.difficulty].deathCapLoss;
    if (!this.death?.open) {
      const res = softRevive(this.body, penalty, this.vitalsR);
      if (res.survived) {
        this.placeSafelyAfterRevive();
        this.vitHud?.setRestFx({ lid: 0, dawn: 0, healing: false });
        this.deadT = -1;
        this.ui.showBanner?.('死里逃生', `生命上限 -${penalty}%（剩余 ${Math.round(res.deathCap)}%）· 5 秒保护`, 'warn', 2.8);
        this.ui.say(`死里逃生 · 生命上限 -${penalty}%（剩余 ${Math.round(res.deathCap)}%）`, 3.5);
        return;
      }
    }

    // deathCap <= 0: non-kept test page revives cleanly; real run opens formal DeathCard
    if (!this.params.keep) {
      this.body.deathCap = 100;
      reviveVital(this.body, 50, this.vitalsR);
      this.placeSafelyAfterRevive();
      this.vitHud?.setRestFx({ lid: 0, dawn: 0, healing: false });
      this.deadT = -1;
      this.ui.say('（不存档的页面：已重置上限站起来了）', 2.5);
      return;
    }
    if (this.death?.open) return;
    this.vitHud?.setRestFx({ lid: 0, dawn: 0, healing: false });
    this.death ??= new DeathCard(this.ui.root);
    this.ui.showHelp(false);
    this.ui.showAssists(null);
    const canvas = this.core.renderer.domElement;
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    this.input.lockable = false;
    const pts = restorePoints();
    this.saveOff = true;
    this.death.show(
      `${this.deathWhy}（生命上限已耗尽）`,
      pts.map((p) => ({ label: p.place === 'road' ? '在路上' : '在车库', ago: agoText(p.at) })),
      (i) => {
        if (useRestore(i)) location.reload();
      },
      // (back to the title: the game as it was last kept stays; a new game, another kept game are there)
      () => this.reopen(),
    );
  }

  // ------------------------------------------------------------------ what is in a vehicle (Tab)
  //
  // The list shows a source (listSources.ts): what rides in a vehicle, what is in a place's container, what one
  // has on, what is in a thing that holds things, a system's own. `listV` is what it is open on: for the three
  // the game has always had, the vehicle, 'self' or the container itself; for any other, its source.

  /** the lists' desk (listSources.ts): a system opens a list of its own with openList(source), without knowing the game */
  private readonly listDeskSet = setListDesk(this);
  /**
   * The source of what the list is open on, and what that was when the source was made. It is asked through a
   * guard (listSources.ts guardedSource): what a source's code throws is reported, as the kernel reports a
   * system's device that throws, the source then says it is out of reach and the list shuts; the frame goes on.
   */
  private listSrc: ListSource | null = null;
  private listSrcOf: unknown = null;
  private readonly listFault = (title: string, asked: string, e: unknown): void => this.kernel.report(`list source ${title} (${asked})`, e);
  /**
   * What the list keeps while it is open and what its keys do (listSources.ts Listing: the rows as last built,
   * the row picked after a move or a take, the put, what the list draws): here it is only handed the source,
   * the row picked (`listSel`) and the hands.
   */
  private readonly listing = new Listing();

  /** true when the full-screen Arctic Drive 3D character equipment screen is active */
  get equipOpen(): boolean {
    return this.listV === 'self' && this.tabAt < 0;
  }

  /** nearest vehicle within 3.8 m (preferring the seated vehicle or the one aimed at), for switching to the 车里物资 tab */
  private nearCargoVehicle(): ModVehicle | null {
    if (this.seated) return this.seated;
    if (this.player.lookVehicle) return this.player.lookVehicle;
    const w = this.player.walker;
    let best: ModVehicle | null = null;
    let bd = 3.8;
    for (const c of this.vehicles) {
      const d = Math.hypot(c.sim.px - w.x, c.sim.pz - w.z) - c.sim.spec.body.halfLength;
      if (d < bd) {
        bd = d;
        best = c;
      }
    }
    return best;
  }

  private buildEquipTabs(_active: 'equip' | 'cargo' | 'car'): EquipTabInfo[] {
    // TAB opens purely the player's 3D equipment screen — no redundant vehicle tabbar
    return [];
  }

  private releasePointerForTab(): void {
    this.player.release('mouse');
    this.leftButton = false;
    this.leftDown = false;
    const canvas = this.core.renderer.domElement;
    if (document.pointerLockElement === canvas) {
      try {
        document.exitPointerLock();
      } catch {
        /* ignore */
      }
    }
  }

  private restorePointerAfterTab(armPending = false): void {
    if (this.params.shot || !this.played || !this.input.lockable || this.menu.isOpen || this.dev?.open || this.anyBenchOpen || this.deadT >= 0) return;
    const canvas = this.core.renderer.domElement;
    if (document.pointerLockElement === canvas) {
      this.input.pendingRelock = false;
      return;
    }
    if (armPending) this.input.pendingRelock = true;
    try {
      const p = canvas.requestPointerLock?.() as unknown as Promise<void> | undefined;
      p?.catch?.(() => {
        if (armPending && this.input.lockable && !this.menu.isOpen) this.input.pendingRelock = true;
      });
    } catch {
      if (armPending && this.input.lockable && !this.menu.isOpen) this.input.pendingRelock = true;
    }
  }

  private ensureEquipUi(): EquipUi {
    if (!this.equipUi) {
      this.equipUi = new EquipUi({
        root: this.ui.root,
        studio: this.equipStudio,
        snapshot: () => this.equipSnapshot(),
        selectTab: (id) => this.selectTabPage(id),
        unequipToHand: (slot) => {
          if (slot === 'pack') {
            if (!this.player.pack) return { ok: false };
            if (this.player.slots.slice(2).some(Boolean)) return { ok: false, reason: 'pack_occupied' };
            if (this.player.wearPack(null)) {
              this.sound('cloth');
              return { ok: true };
            }
            return { ok: false, reason: 'hands_full' };
          }
          if (slot === 'lamp') {
            if (!this.player.lamp) return { ok: false };
            if (this.player.wearLamp(null)) {
              this.sound('cloth');
              return { ok: true };
            }
            return { ok: false, reason: 'hands_full' };
          }
          if (!this.player.worn[slot]) return { ok: false };
          if (this.player.takeOff(slot)) {
            this.sound('cloth');
            return { ok: true };
          }
          return { ok: false, reason: 'hands_full' };
        },
        unequipToGround: (slot) => {
          const r = this.player.dropWornToGround(slot);
          return r === 'ok' ? { ok: true } : r === 'pack_occupied' ? { ok: false, reason: 'pack_occupied' } : { ok: false };
        },
        equipSlot: (index) => {
          const r = this.player.equipFromSlot(index);
          if (r === 'clothes' || r === 'pack' || r === 'lamp' || r === 'reload_lamp') return { ok: true, kind: r };
          if (r === 'blocked_pack') return { ok: false, reason: 'pack_occupied' };
          if (r === 'lamp_full') return { ok: false, reason: 'lamp_full' };
          return { ok: false };
        },
        dropSlot: (index) => this.player.dropSlotToGround(index),
        close: () => this.closeTab(),
        say: (text, sec) => this.ui.say(text, sec),
      });
    }
    return this.equipUi;
  }

  private equipSnapshot(): EquipSnapshot {
    const th = this.bodyThermal();
    const w = this.warmth();
    const wet = hasEffect(this.body, 'wet');
    const lines = airLines(w, wet, this.vitalsR, th.effC, this.waterproof());
    const m = buffBodyMods(this.buffs, resetBodyMods(this.bodyMods));
    const coldLine = lines.cold - m.warmth - (hasEffect(this.body, 'rested') ? 3 : 0);
    const hotLine = lines.hot + m.heatLineBonus;
    const feel: '' | 'cold' | 'hot' = th.effC < coldLine ? 'cold' : th.effC > hotLine ? 'hot' : '';
    return {
      tabs: this.buildEquipTabs('equip'),
      herReady: this.her.ready,
      worn: this.player.worn,
      pack: this.player.pack,
      lamp: this.player.lamp,
      lampOn: this.player.lampOn,
      slots: this.player.slots,
      selSlot: this.player.sel,
      bodyTempC: this.body.temp,
      outC: this.env.state.temp,
      effC: th.effC,
      sunLoadC: th.sunLoadC,
      windChillC: th.windChillC,
      inAcCab: th.inAcCab,
      sheltered: th.sheltered,
      wet,
      warmth: w,
      baseWarmth: BASE_WARMTH,
      coldLine,
      hotLine,
      feel,
      vitalsRate: this.vitalsR,
      buffWarmth: m.warmth + (hasEffect(this.body, 'rested') ? 3 : 0),
      buffHeatBonus: m.heatLineBonus,
      iconOf: (h) => this.iconOf(h),
    };
  }

  /** Switch directly between the unified Tab pages (人物装备 / 车里物资 / 这辆车). */
  selectTabPage(id: 'equip' | 'cargo' | 'car'): void {
    if (this.seated) {
      if (id === 'equip') return;
      if (this.seatAt === 'driver' && Math.abs(this.seated.sim.kmh) >= 1.5) return;
    }
    if (id === 'car') {
      if (!this.tabPages.length) return;
      this.closeCargoList(false);
      this.tabAt = 0;
      this.tabPages[0].show(true);
      this.syncTabChrome();
      this.sound('switch', 0.35);
      return;
    }
    if (this.tabAt >= 0) {
      this.tabPages[this.tabAt].show(false);
      this.tabAt = -1;
    }
    if (id === 'cargo') {
      const v = this.nearCargoVehicle();
      if (!v) return;
      this.equipStudio.close();
      this.equipUi?.setOpen(false);
      this.vitHud?.show(true);
      this.listV = v;
      this.listSel = 0;
      this.listSide = 1;
      this.sound('switch', 0.35);
      this.syncTabChrome();
      return;
    }
    // 'equip'
    this.cargoList?.show(null);
    this.cargoListL?.show(null);
    this.listV = 'self';
    this.listSel = 0;
    this.equipStudio.open();
    this.ensureEquipUi().setOpen(true);
    this.vitHud?.show(false);
    this.releasePointerForTab();
    this.sound('switch', 0.35);
    this.syncTabChrome();
  }

  private syncTabChrome(): void {
    // Top vehicle/cargo tabbar removed: TAB is purely the player's 3D equipment interface.
    this.tabBar?.show(null, () => {}, () => {});
  }

  /** Toggle an assist flag by row index (used by both F2 keyboard digits and F2 mouse row clicks). */
  private toggleAssistAt(n: number): void {
    const entry = ASSIST_LABELS[n];
    if (!entry) return;
    this.assists[entry[0]] = !this.assists[entry[0]];
    saveAssists(this.assists);
    playUiSfx(this.assists[entry[0]] ? 'ui_toggle_on' : 'ui_toggle_off');
    if (this.ui.assistsShown) this.ui.showAssists(this.assistItems());
  }

  private hideHudForOverlay(hideQuestList = false): void {
    this.ui.prompt(false, '', -1);
    this.ui.items.showCards(null, null, false);
    this.ui.items.showActions([]);
    this.ui.items.showKeys([]);
    this.ui.items.showHotbar(null, 0);
    this.ui.showMarker(null);
    if (hideQuestList) this.ui.showList(null, []);
  }

  /** Centralized F1 help modal toggle with strict mutual exclusion against F2, TAB, and R-placement. */
  private toggleHelpModal(force?: boolean): void {
    const next = force ?? !this.ui.helpShown;
    if (next) {
      if (this.anyBenchOpen) return;
      if (this.ui.assistsShown) this.ui.showAssists(null);
      if (this.listV || this.tabAt >= 0) this.closeTab();
      if (this.player.placer?.placing) this.player.placer.toggle();
      this.hideHudForOverlay(true);
    }
    this.ui.showHelp(next);
  }

  /** Centralized F2 assists modal toggle with strict mutual exclusion against F1 and TAB + pointer release for clicking. */
  private toggleAssistsModal(force?: boolean): void {
    const next = force ?? !this.ui.assistsShown;
    if (next) {
      if (this.anyBenchOpen) return;
      if (this.ui.helpShown) this.ui.showHelp(false);
      if (this.listV || this.tabAt >= 0) this.closeTab();
      if (this.player.placer?.placing) this.player.placer.toggle();
      this.escModalGuardUntil = performance.now() + 340;
      this.releasePointerForTab();
      this.hideHudForOverlay(true);
      this.ui.showAssists(this.assistItems());
    } else {
      this.ui.showAssists(null);
      this.restorePointerAfterTab();
    }
  }

  /**
   * Tab: immediately opens the pure 3D player equipment screen (no vehicle tabbar). Open: shut it.
   */
  toggleCargoList(): void {
    if (this.listV || this.tabAt >= 0) {
      this.closeTab();
      return;
    }
    if (this.seated) {
      this.player.flashWhy('下车后按 Tab 查看人物装备');
      return;
    }
    if (this.ui.helpShown) this.ui.showHelp(false);
    if (this.ui.assistsShown) this.ui.showAssists(null);
    if (this.player.placer?.placing) this.player.placer.toggle();
    // Pure 3D character equipment screen
    this.listV = 'self';
    this.listSel = 0;
    this.equipStudio.open();
    const ui = this.ensureEquipUi();
    ui.setOpen(true);
    ui.render(this.equipSnapshot());
    this.vitHud?.show(false);
    this.hideHudForOverlay(true);
    this.releasePointerForTab();
    this.syncTabChrome();
    playUiSfx('ui_open');
    this.sound('cloth', 0.45);
  }

  /** the list opened on a source (a thing that holds things, a system's own box: listSources.ts); false: one is at the wheel, where no list opens */
  openList(src: ListSource): boolean {
    if (this.seated) return false;
    this.player.release('mouse');
    this.leftButton = false;
    this.leftDown = false;
    this.equipStudio.close();
    this.equipUi?.setOpen(false);
    this.vitHud?.show(true);
    this.listV = src;
    this.listSel = 0;
    this.syncTabChrome();
    return true;
  }

  /** "这辆车" (carPage.ts) */
  private readonly carPage: CarPage;

  /** the vehicle one sits in or stands by — seated, looked at, else the nearest within thirty metres — else the one one had last, else one's first */
  private carBy(): ModVehicle | null {
    if (this.seated) return this.seated;
    const w = this.player.walker;
    let v: ModVehicle | null = this.player.lookVehicle;
    if (!v) {
      let bd = 30;
      for (const c of this.vehicles) {
        const d = Math.hypot(c.sim.px - w.x, c.sim.pz - w.z) - c.sim.spec.body.halfLength;
        if (d < bd) {
          bd = d;
          v = c;
        }
      }
    }
    return v ?? this.focus ?? this.vehicles[0] ?? null;
  }

  /** the start of a world of version 7 on: what makes the car "a car" is down the road (core/modcar/startKit.ts) */
  private get rough(): boolean {
    return this.kit === 'j5' && this.worldVer >= 7;
  }

  addTabPage(page: TabPage): () => void {
    this.tabPages.push(page);
    return () => {
      const i = this.tabPages.indexOf(page);
      if (i < 0) return;
      if (this.tabAt === i) this.closeTab();
      else if (this.tabAt > i) this.tabAt--;
      this.tabPages.splice(i, 1);
    };
  }

  /** a page of the Tab screen is open (the game stands still as with a list) */
  get tabPageOpen(): boolean {
    return this.tabAt >= 0;
  }

  /** the Tab screen: on to the next page (1) or back (−1) — cleanly bridges 人物装备 ↔ 车里物资 ↔ 这辆车 */
  turnTab(dir: -1 | 1): void {
    const n = this.tabPages.length;
    if (this.tabAt < 0) {
      if (dir < 0 || !n || (this.seated && this.seatAt === 'driver' && Math.abs(this.seated.sim.kmh) >= 1.5)) return;
      this.closeCargoList(false);
      this.tabAt = 0;
      this.tabPages[0].show(true);
      this.syncTabChrome();
      return;
    }
    const to = this.tabAt + dir;
    if (to >= n) return;
    this.tabPages[this.tabAt].show(false);
    this.tabAt = to;
    if (to < 0) {
      const nearV = this.nearCargoVehicle();
      if (nearV) this.selectTabPage('cargo');
      else if (!this.seated) this.selectTabPage('equip');
      else this.closeTab();
    } else {
      this.tabPages[to].show(true);
      this.syncTabChrome();
    }
  }

  openTab(id: string): void {
    const i = this.tabPages.findIndex((p) => p.id === id);
    if (i < 0 || i === this.tabAt || (this.seated && this.seatAt === 'driver' && Math.abs(this.seated.sim.kmh) >= 1.5)) return;
    this.player.release('mouse');
    this.leftButton = false;
    this.leftDown = false;
    if (this.tabAt >= 0) this.tabPages[this.tabAt].show(false);
    this.closeCargoList(false);
    this.tabAt = i;
    this.tabPages[i].show(true);
    this.syncTabChrome();
  }

  closeTab(): void {
    const hadAny = this.tabAt >= 0 || !!this.listV;
    if (this.tabAt >= 0) {
      const p = this.tabPages[this.tabAt];
      this.tabAt = -1;
      p.show(false);
    }
    if (this.listV) this.closeCargoList(false);
    this.tabBar?.show(null, () => {}, () => {});
    if (hadAny) {
      playUiSfx('ui_close');
      this.restorePointerAfterTab();
    }
  }

  closeCargoList(recapture = true): void {
    const had = !!this.listV;
    this.listV = null;
    this.listSrc = null;
    this.listSrcOf = null;
    this.listing.reset();
    this.cargoList?.show(null);
    this.listingL.reset();
    this.cargoListL?.show(null);
    this.equipStudio.close();
    this.equipUi?.setOpen(false);
    this.vitHud?.show(true);
    this.listSide = 1;
    this.listSelL = 0;
    this.syncTabChrome();
    if (recapture && had && this.tabAt < 0) this.restorePointerAfterTab();
  }

  /** a vehicle's list is open: the hands' beside it */
  private get pairedList(): boolean {
    return this.listV instanceof ModVehicle;
  }

  /** A or D in the two lists: the other one is worked */
  private switchListSide(to: 0 | 1): void {
    if (!this.pairedList || this.listSide === to) return;
    this.listSide = to;
    this.sound('switch', 0.25);
  }

  /** the source of what the list is open on (null: it is shut) */
  private listSource(): ListSource | null {
    const v = this.listV;
    if (!v) return null;
    if (this.listSrcOf !== v || !this.listSrc) {
      this.listSrcOf = v;
      this.listSrc = guardedSource(v === 'self' ? selfSource(this) : isContainer(v) ? placeSource(this, v) : v instanceof ModVehicle ? vehicleSource(this, v) : v, this.listFault);
    }
    return this.listSrc;
  }

  private moveListSel(d: number): void {
    if (this.listV === 'self') return;
    if (this.pairedList && this.listSide === 0 && this.handsList) {
      const sel = this.listingL.move(this.handsList, this.listSelL, d);
      if (sel < 0 || sel === this.listSelL) return;
      this.listSelL = sel;
      uiAudio.unlock();
      playUiSfx('ui_hover_recipe', 0.8);
      return;
    }
    const src = this.listSource();
    if (!src) return;
    const sel = this.listing.move(src, this.listSel, d);
    if (sel < 0 || sel === this.listSel) return;
    this.listSel = sel;
    uiAudio.unlock();
    playUiSfx('ui_hover_recipe', 0.8);
  }

  /** a container's list of what is in it (a place's cupboard, its crate, its shelves) */
  private openContainerList(pc: PlaceContainer): void {
    this.listV = pc;
    this.listSel = 0;
  }

  /** the picked thing out of what the list shows, into the hands (as much of it as they take); a take that empties a vehicle's or a container's list shuts it */
  takeFromList(): void {
    const src = this.listSource();
    if (!src) return;
    // (from the hands' list: the picked thing into the vehicle, where G held looking at it would pack it: player.ts packIn)
    if (this.pairedList && this.listSide === 0 && this.handsList) {
      const slot = this.handsList.slotOf[this.listSelL];
      if (slot === undefined || !(this.listV instanceof ModVehicle)) return;
      this.player.sel = slot;
      this.player.packIn(this.listV);
      return;
    }
    const sel = this.listing.take(src, this.listSel);
    if (sel < 0) this.closeCargoList();
    else this.listSel = sel;
  }

  /** G in a list: the thing in the hands into what the list shows, as much of it as goes (a source that takes things in) */
  putIntoList(): void {
    const src = this.listSource();
    if (src) this.listing.put(src, this.player);
  }

  /** the list as it stands (shut when one walked off, the vehicle drove away or the thing it shows is gone) */
  private showCargoList(): void {
    const src = this.listSource();
    if (!src) return;
    const sel = this.listing.frame(src, this.listSel, this.player.held);
    if (sel < 0) {
      this.closeCargoList();
      return;
    }
    this.listSel = sel;
    // 'self': render the Arctic Drive 3D Equipment Screen instead of the plain text CargoList
    // (while keeping this.listSrc + this.listing.view live for keyboard/test compatibility)
    if (this.listV === 'self') {
      this.cargoList?.show(null);
      this.cargoListL?.show(null);
      if (!this.equipStudio.isOpen) this.equipStudio.open();
      const ui = this.ensureEquipUi();
      if (!ui.open) ui.setOpen(true);
      this.vitHud?.show(false);
      ui.render(this.equipSnapshot());
      this.syncTabChrome();
      return;
    }
    if (!this.cargoList) {
      this.cargoList = new CargoList(this.ui.root);
      this.cargoList.onPick = (i) => {
        if (this.pairedList) this.listSide = 1;
        this.listSel = i;
        this.takeFromList();
      };
      this.cargoList.onWheel = (d) => {
        if (this.pairedList) this.listSide = 1;
        this.moveListSel(d);
      };
      this.cargoList.onClose = () => this.closeTab();
    }
    const paired = this.pairedList;
    this.listing.view.pair = paired;
    // (D from the last list goes on to the Tab screen's first page: said in its foot)
    this.listing.view.next = (!paired || this.listSide === 1) && this.tabPages.length ? this.tabPages[0].title : '';
    this.cargoList.side(paired ? 'r' : 'mid', !paired || this.listSide === 1);
    this.cargoList.show(this.listing.view);
    // beside a vehicle's list: the hands'
    if (paired) {
      this.handsList ??= new HandsList(this);
      if (!this.cargoListL) {
        this.cargoListL = new CargoList(this.ui.root);
        this.cargoListL.onPick = (i) => {
          this.listSide = 0;
          this.listSelL = i;
          this.takeFromList();
        };
        this.cargoListL.onWheel = (d) => {
          this.listSide = 0;
          this.moveListSel(d);
        };
        this.cargoListL.onClose = () => this.closeTab();
      }
      const selL = this.listingL.frame(this.handsList, this.listSelL, null);
      this.listSelL = Math.max(0, selL);
      this.listingL.view.pair = true;
      this.cargoListL.side('l', this.listSide === 0);
      this.cargoListL.show(this.listingL.view);
    } else this.cargoListL?.show(null);
    this.syncTabChrome();
  }

  /** the workshop as it was left: its vehicles, what lay about, the checklist, where one stood */
  private restoreGarage(s: SaveV1): void {
    for (const sv of s.vehicles) {
      const v = this.addVehicle(sv.build, sv.x, sv.z, sv.yaw);
      if (this.world) liftRestoredVehicle(v, this.world);
      v.radioOn = !!sv.radioOn && this.radioCanPlay(v);
      v.radioSong = sv.radioSong ?? 0;
      if ((sv.room ?? 0) < roomRev(sv.build.frame)) this.roomOld.add(v);
    }
    this.focus = this.vehicles[0] ?? null;
    this.restoreLoose(s.loose);
    for (const d of s.done) this.done.add(d);
    this.player.walker.place(s.player.x, s.player.z, s.player.heading);
    this.input.lookYaw = s.player.heading;
    this.restoreHands(s);
    // (the one world: back in the seat of the vehicle one sat in, down the road or in the yard)
    const sv = s.seat !== undefined ? this.vehicles[s.seat] : undefined;
    if (sv && this.seamless) {
      this.seated = sv;
      this.focus = sv;
      this.seatAt = s.seatAt === 'pass' && passengerSeat(sv) ? 'pass' : 'driver';
      this.seatSlide = this.seatAt === 'pass' ? 1 : 0;
      if (s.place === 'road') sv.sys.startNow();
    }
    // (inside a vehicle's living space: back where one stood in it using the free 3D walker)
    const av = s.aboard ? this.vehicles[s.aboard.v] : undefined;
    if (av && s.aboard && this.seamless && !this.seated) {
      const def = aboardOf(av.view.frame.id);
      if (def) {
        const area = def.areas.find((a) => s.aboard!.x >= a.x0 && s.aboard!.x <= a.x1 && s.aboard!.z >= a.z0 && s.aboard!.z <= a.z1) ?? def.areas[0];
        const fy = area?.floor ?? 0.6;
        av.view.model.updateMatrixWorld(true);
        const p = new THREE.Vector3(s.aboard.x, fy, s.aboard.z).applyMatrix4(av.view.model.matrixWorld);
        av.sim.basis(this.basis);
        const h = Math.atan2(this.basis[2], this.basis[0]) + s.aboard.yaw;
        const lowRoof = !!def.roof && av.view.roofT < 0.7;
        if (lowRoof) this.crouch = true;
        this.player.walker.placeAt(p.x + this.core.origin.x, p.y + this.core.origin.y, p.z + this.core.origin.z, h, lowRoof);
        this.player.attachVehicle(av, 0.5);
        this.player.refreshInside();
        this.input.lookYaw = h;
      }
    }
  }

  /** the hotbar as it was */
  private restoreHands(s: SaveV1): void {
    if (s.body && typeof s.body.hp === 'number') {
      this.body = { ...newVitals(), ...s.body };
      if (typeof s.sleptAt === 'number') this.sleptAt = s.sleptAt;
      if (this.body.dead || this.body.hp <= 0) {
        this.body.dead = true;
        this.onDeath('');
      }
    }
    // (a backpack on: its slots first)
    if (s.pack) {
      this.player.pack = backInTheWorld(s.pack);
      const n = 2 + (itemDef(s.pack.item).pack?.slots ?? 0);
      while (this.player.slots.length < n) this.player.slots.push(null);
    }
    (s.hands ?? []).forEach((h, i) => {
      const held: Held = h?.part ? { kind: 'part', inst: h.part } : h?.tool ? { kind: 'tool', tool: h.tool } : h?.item ? { kind: 'item', item: backInTheWorld(h.item) } : null;
      if (i < this.player.slots.length) this.player.slots[i] = held;
      // (a slot the hotbar has no more: the backpack that gave it is of a kind this build does not have and was
      // left out of the save as it was read, or it gives fewer slots now. What was in it is not lost.)
      else if (held) this.setDown(held);
    });
    this.player.sel = s.sel !== undefined && s.sel >= 0 && s.sel < this.player.slots.length ? s.sel : 0;
    this.buffs.restore(s.buffs);
    // (what one has on; a save from before there were clothes to wear: the old jacket and shoes, as one always had on)
    this.player.worn = {};
    const worn = s.worn ?? oldClothes();
    for (const [slot, it] of Object.entries(worn)) if (it) this.player.worn[slot as WearSlot] = backInTheWorld(it);
    this.player.lamp = s.lamp ? backInTheWorld(s.lamp) : null;
    this.player.lampOn = false;
  }

  /** a thing put down where one stands (what a save held in a slot the hotbar no longer has) */
  private setDown(h: NonNullable<Held>): void {
    const w = this.player.walker;
    const l = h.kind === 'part' ? this.loose.addPart(h.inst, w.x, w.y + 1, w.z, w.heading) : h.kind === 'item' ? this.loose.addItem(h.item, w.x, w.y + 1, w.z, w.heading) : this.loose.addTool(h.tool, w.x, w.y + 1, w.z, w.heading);
    this.loose.drop(l);
  }

  // ------------------------------------------------------------------ saving

  private saveT = 0;
  /** no more saving (a new game is about to begin) */
  private saveOff = false;
  private newGameAsked = -1;

  /** the game as it stands, for save.ts; null while it cannot be (screenshots, the fade to the road) */
  snapshot(): SaveV1 | null {
    if (this.params.shot || this.fadeT >= 0 || !this.vehicles.length) return null;
    const w = this.player.walker;
    // (the wrecks by the road are not one's own: they come back from the world, the touched ones as `wrecks` keeps them)
    const own = this.vehicles.filter((v) => !this.wrecks?.isWreck(v));
    const loose: SavedLoose[] = this.loose.list.filter((l) => !(l.riding && this.wrecks?.isWreck(l.riding.on as ModVehicle)) && !this.places?.owns(l)).map((l) => {
      const r = l.riding;
      const on = r ? own.indexOf(r.on as ModVehicle) : -1;
      return { part: l.part ?? undefined, tool: l.tool ?? undefined, item: l.item ?? undefined, x: l.x, y: l.y, z: l.z, yaw: l.yaw, ...(r && on >= 0 ? { on, pos: r.pos.toArray(), rot: r.rot.toArray(), ...(l.stow ? { zone: l.stow } : {}), ...(l.lie ? { lie: l.lie } : {}) } : {}) };
    });
    const s: SaveV1 = {
      v: SAVE_VERSION,
      at: Date.now(),
      place: this.place,
      hour: this.env.clock.hourAt(this.time),
      done: [...this.done],
      vehicles: own.map((v) => ({ build: v.build, x: v.sim.px, z: v.sim.pz, yaw: v.sim.yaw, radioOn: v.radioOn, radioSong: v.radioSong, ...(roomRev(v.build.frame) ? { room: roomRev(v.build.frame) } : {}) })),
      loose,
      player: { x: w.x, z: w.z, heading: w.heading },
      // (the two slots go on with the player, to the road too)
      hands: this.player.slots.map((h) => (h ? (h.kind === 'part' ? { part: h.inst } : h.kind === 'item' ? { item: h.item } : { tool: h.tool }) : null)),
      sel: this.player.sel,
      ...(this.player.pack ? { pack: this.player.pack } : {}),
      worn: { ...this.player.worn },
      ...(this.player.lamp ? { lamp: this.player.lamp } : {}),
      body: this.body,
      ...(this.sleptAt === this.sleptAt ? { sleptAt: this.sleptAt } : {}),
      ...(this.buffs.count ? { buffs: this.buffs.snapshot() } : {}),
      difficulty: this.difficulty,
      ...(this.playerName ? { name: this.playerName } : {}),
      look: { ...this.look },
      playS: Math.round(this.playS),
      ...(this.journal.save() ? { journal: this.journal.save() } : {}),
      kit: this.kit,
      stock: { ...this.stock },
      ...(this.learned.size ? { learned: [...this.learned] } : {}),
      ...(this.sheets.size ? { sheets: Object.fromEntries(this.sheets) } : {}),
      ...(Object.keys(this.kits).length ? { kits: JSON.parse(JSON.stringify(this.kits)) as KitsState } : {}),
      ...(this.addedFinds.length ? { finds: this.addedFinds.map((f) => ({ ...f })) } : {}),
      ...(Object.keys(this.rescue).length ? { rescue: { ...this.rescue } } : {}),
      ...(this.workshop ? { workshop: this.workshop.snapshot() } : this.workshopKept ? { workshop: this.workshopKept } : {}),
    };
    if (this.seamless && this.world) {
      // (one world: everything where it is, the world's seed and the generator it is of, the vehicle one sits in)
      s.world = savedWorldOf(this.world, this.params.seed);
      if (this.seated && own.includes(this.seated)) {
        s.seat = own.indexOf(this.seated);
        if (this.seatAt === 'pass') s.seatAt = 'pass';
      }
      const ab = this.player.aboard;
      if (ab && own.includes(ab.v)) s.aboard = { v: own.indexOf(ab.v), x: ab.w.x, z: ab.w.z, yaw: ab.w.yaw };
    } else if (this.place === 'road' && this.world) {
      // (on the road only the vehicle one drives goes on)
      const v = this.seated ?? this.focus ?? own[0];
      const vi = own.indexOf(v);
      s.vehicles = s.vehicles.filter((_, i) => i === vi);
      // (and what rides on it)
      s.loose = s.loose.filter((l) => l.on === vi).map((l) => ({ ...l, on: 0 }));
      s.road = { s: this.world.spine.sAtX(v.sim.px), ...savedWorldOf(this.world, this.params.seed) };
    }
    let playerS = 0;
    if (this.world) {
      const at = this.seated?.sim ?? null;
      this.world.spine.project(at ? at.px : w.x, at ? at.pz : w.z, NaN, this.pr);
      playerS = this.pr.s;
    }
    if (this.wrecks) s.wrecks = this.wrecks.snapshot(playerS);
    if (this.places) s.places = { ...this.places.snapshot(playerS), ...(this.doors ? { doors: this.doors.snapshot() } : {}) };
    // (a world of version 2: how far along the road everything is, and what kind each place remembered is, for
    // a later revision of the generator to put it back by — worldSave.ts)
    if (this.world) {
      stampWorld(s, this.world, this.restore?.world?.sites);
      const siteSOf = (siteId: string): number | null => {
        const fromPlaces = this.places?.sitePosition(siteId);
        if (fromPlaces !== undefined && fromPlaces !== null) return fromPlaces;
        const k = stretchOf(siteId);
        if (k < 0) return null;
        if (this.world!.sites.ready(k)) {
          const found = this.world!.sites.sitesOf(k).find((x) => x.id === siteId);
          return found ? found.s : null;
        }
        return (k + 1) * SITE_SLOT;
      };
      pruneSaveBehind(s, playerS, siteSOf, PRUNE_BEHIND_M, this.places?.touchedSiteSet());
    }
    // (the V3 systems' parts, where any has something to keep, and the world's clock)
    this.kernel.write(s);
    return s;
  }

  /** write the save now (also when the page goes out of sight) */
  save(): void {
    if (this.saveOff || !this.params.keep || this.deadT >= 0) return;
    // (what stands behind the title before a game is begun or gone on with is no game: nothing of it is kept — a
    // window let go of at the title left a save of a game never played)
    if (!this.played && !this.restore) return;
    const s = this.snapshot();
    if (s) {
      // (a save the browser will not keep was a silent thing; with the systems' parts in it, and six restore
      // points beside it, a full storage is nearer: said once, and it is the test hook's last error)
      if (!writeSave(s)) this.kernel.report('save', new Error('the browser would not keep the save (its storage is full or shut): the game goes on unsaved'), '存档没能写进去：浏览器的存储满了或者用不了，眼下的进度存不下来。');
      // (its place's card: written now as it stands, and again with a picture once the next frame is drawn)
      this.keepCard(false);
      this.cardDue = true;
      this.keepGrime();
    }
  }

  /**
   * The card of the place the game is kept in (slots.ts SlotMeta): the day, how far, the car, how hard, how long
   * played — and, when the frame just drawn can be had, a small picture of it (the picture before stays otherwise).
   */
  private keepCard(shot: boolean): void {
    if (!this.params.keep || this.params.shot) return;
    const i = activeSlot();
    const was = slotMeta(i);
    const version = ++this.cardShotVersion;
    const v = this.seated ?? this.focus ?? this.vehicles.find((x) => !this.wrecks?.isWreck(x)) ?? null;
    const day = ((this.clock as unknown as { day?: number }).day ?? 0) + 1;
    const driverName = (this.playerName || was?.name || '').trim().slice(0, 18);
    const meta = {
      day,
      km: Math.round(((this.place === 'road' ? this.roadS : (this.restore?.road?.s ?? 0)) / 1000) * 10) / 10,
      car: v ? v.view.frame.name.zh : '',
      difficulty: DIFFICULTY[this.difficulty].name[this.settings?.lang ?? 'zh'],
      minutes: Math.round(this.playS / 60),
      at: Date.now(),
      ...(driverName ? { name: driverName } : {}),
      ...(this.look ? { look: cleanLook(this.look) } : {}),
      shot: was?.shot,
    };
    writeSlotMeta(i, meta);
    if (shot) {
      const src = this.core.renderer.domElement;
      this.cardShot ??= new SaveShot();
      void this.cardShot.capture(this.core.renderer.getContext() as WebGL2RenderingContext, src.width, src.height).then((url) => {
        if (!url || this.saveOff || version !== this.cardShotVersion ||
            !slotHasSave(i) || slotMeta(i)?.at !== meta.at) return;
        writeSlotMeta(i, { ...meta, shot: url });
      });
    }
  }

  /** the three places for a game, as the menu's cards show them */
  private slotCards(): { i: number; active: boolean; has: boolean; meta: ReturnType<typeof slotMeta> }[] {
    const now = activeSlot();
    const out = [];
    for (let i = 0; i < SLOTS; i++) out.push({ i, active: i === now, has: slotHasSave(i), meta: slotMeta(i) });
    return out;
  }

  /** the page opened again as it is (the picture's quality kept), the game let go of first */
  private reopen(): void {
    const quality = new URLSearchParams(location.search).get('quality');
    this.saveOff = true;
    this.dispose();
    location.replace(`${location.pathname}${quality ? `?quality=${encodeURIComponent(quality)}` : ''}`);
  }

  /** go on with the game kept in a place: this one kept first, then the page opened again on that one, straight into it */
  private loadSlot(i: number): void {
    if (!slotHasSave(i)) return;
    if (i === activeSlot() && (this.played || this.restore)) return this.play();
    if (this.played || this.restore) this.save();
    setActiveSlot(i);
    try {
      localStorage.setItem(GO_ON_KEY, '1');
    } catch {
      /* storage unavailable: the title, one click more */
    }
    this.reopen();
  }

  /** a place emptied; the one the page goes on with: the page opened again on nothing (the title, a new game behind it) */
  private deleteSlot(i: number): void {
    const here = i === activeSlot();
    if (here) this.saveOff = true;
    clearSlot(i);
    void forgetMasks(i);
    if (here) this.reopen();
  }

  /** a place's game handed to the browser as a file (the game in play kept first, so that the file is of now) */
  private exportSlotFile(i: number): void {
    if (i === activeSlot()) this.save();
    const text = exportSlot(i);
    if (!text) return;
    try {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      a.download = `the-long-way-${i + 1}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } catch {
      /* the browser would not hand it over */
    }
  }

  /** a file's text put into a place; into the one the page goes on with: the page opened again on it */
  private importSlotText(i: number, text: string): string | null {
    const here = i === activeSlot();
    if (here) this.saveOff = true;
    const why = importSlot(i, text);
    if (why) {
      if (here) this.saveOff = false;
      return why;
    }
    const clearing = forgetMasks(i).catch(() => {});
    if (here) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      void Promise.race([
        clearing,
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, 300);
        }),
      ]).then(() => {
        if (timer !== undefined) clearTimeout(timer);
        this.reopen();
      });
    } else {
      void clearing;
    }
    return null;
  }

  /** the pause: save slot & thumbnail cleanly, then return to the title screen in-place (zero full page reload) */
  private toTitle(): void {
    if (this.leavingToTitle) return;
    this.leavingToTitle = true;
    this.save();
    this.ui.say(dict(this.settings.lang).savedToast, 1.8);
    const enterTitleInPlace = (): void => {
      if (this.portableBench?.open) this.portableBench.close();
      if (this.benchWs?.open) this.benchWs.closeBench();
      this.lastBenchWs = null;
      this.benchB = 0;
      if (this.dev?.open) this.toggleDev(false);
      if (this.player.placer?.placing) this.player.placer.toggle();
      this.ui.showHelp(false);
      this.ui.showAssists(null);
      this.openMenu('title');
      this.leavingToTitle = false;
    };
    if (this.params.shot || !this.params.keep) {
      enterTitleInPlace();
      return;
    }
    const i = activeSlot();
    const meta = slotMeta(i);
    const capture = (async () => {
      try {
        this.render();
        const src = this.core.renderer.domElement;
        this.cardShot ??= new SaveShot();
        const url = await this.cardShot.capture(this.core.renderer.getContext() as WebGL2RenderingContext, src.width, src.height);
        if (url && !this.saveOff && slotHasSave(i) && meta && slotMeta(i)?.at === meta.at) {
          writeSlotMeta(i, { ...meta, shot: url });
        }
      } catch {
        /* fallback to previous thumbnail if capture unavailable */
      }
    })();
    void Promise.race([capture, new Promise<void>((r) => setTimeout(r, 220))]).then(enterTitleInPlace);
  }

  /** her look chosen (a new game's): what the game keeps, and what she is drawn in */
  setLook(l: Partial<CharacterLook> | null | undefined): void {
    this.look = cleanLook(l);
    // (asked for as the game is made, before she is: she takes it as she is made — the constructor)
    (this.her as HerInGame | undefined)?.setLook(this.look);
  }

  /** the masks of what is being cleaned kept with the save (IndexedDB): the ones changed since; the rest forgotten */
  private keepGrime(): void {
    const g = this.grime;
    if (!g || this.player.scrub) return;
    const keys = new Set(g.keys);
    // (a mask still on its way back from the store after a reload is kept too)
    for (const v of this.vehicles) {
      if (v.build.grime) keys.add(`${v.build.uid}:body`);
      for (const inst of Object.values(v.build.parts)) {
        if (inst.grime) keys.add(inst.uid);
        for (const sub of Object.values(inst.sub)) if (sub.grime) keys.add(sub.uid);
      }
    }
    for (const l of this.loose.list) if (l.part?.grime) keys.add(l.part.uid);
    for (const k of this.wrecks?.keptGrimeKeys() ?? []) keys.add(k);
    // the coats of paint, the same way (their key: the mask's and ':coat')
    for (const v of this.vehicles) {
      if (v.build.coat) keys.add(`${v.build.uid}:body:coat`);
      for (const inst of Object.values(v.build.parts)) if (inst.coat) keys.add(`${inst.uid}:coat`);
    }
    for (const l of this.loose.list) if (l.part?.coat) keys.add(`${l.part.uid}:coat`);
    const cs = this.coats;
    if (cs) {
      for (const key of cs.keys) {
        keys.add(`${key}:coat`);
        const c = cs.get(key)!;
        if (!c.changed) continue;
        c.changed = false;
        void keepMask(`${key}:coat`, c.size, cs.read(c), { dirt: [], rust: [] });
      }
    }
    for (const key of g.keys) {
      const m = g.get(key)!;
      if (!m.changed) continue;
      m.changed = false;
      void keepMask(key, m.size, g.read(m), { dirt: [...m.doneDirt], rust: [...m.doneRust] });
    }
    void keepOnly(keys);
  }

  /** after a reload: the parts marked as being cleaned take their masks back from the store */
  private async restoreGrime(): Promise<void> {
    const g = this.grime;
    if (!g) return;
    for (const v of this.vehicles) await this.restoreGrimeOf(v);
    // (and the things lying about)
    for (const l of this.loose.list) {
      for (const p of this.loose.grimeParts(l)) {
        if (!p.inst.grime || g.get(p.inst.uid)) continue;
        const kept = await keptMask(p.inst.uid, p.size);
        const o = this.grimeOwnerOf(null, p.owner, l);
        if (!o) continue;
        if (!kept) {
          p.inst.grime = false;
          continue;
        }
        const m = g.open(o, kept.texels);
        for (const u of kept.doneDirt) m.doneDirt.add(u);
        for (const u of kept.doneRust) m.doneRust.add(u);
        m.changed = false;
        this.loose.setGrimeHeld(l.uid, true);
      }
    }
  }

  /** a vehicle's parts marked as being cleaned take their masks back from the store (after a reload; a kept wreck come back) */
  private async restoreGrimeOf(v: ModVehicle): Promise<void> {
    const g = this.grime;
    if (!g) return;
    for (const p of v.view.grimeParts()) {
      const marked = p.inst ? p.inst.grime : v.build.grime;
      if (!marked || g.get(p.key)) continue;
      const kept = await keptMask(p.key, p.size);
      const o = this.grimeOwnerOf(v, p.owner);
      if (!o || g.get(p.key)) continue;
      if (!kept) {
        // (the store lost it: the part as its figures show it)
        if (p.inst) p.inst.grime = false;
        else v.build.grime = false;
        continue;
      }
      const m = g.open(o, kept.texels);
      for (const u of kept.doneDirt) m.doneDirt.add(u);
      for (const u of kept.doneRust) m.doneRust.add(u);
      m.changed = false;
      v.view.setGrimeHeld(p.owner, true);
      this.cleaning.set(p.key, { v, loose: null, owner: p.owner, key: p.key, label: p.label, kind: p.kind, units: [], measuredAt: -1, dirty: true, flash: 0, flashUnit: -1 });
    }
  }

  // ------------------------------------------------------------------ the main menu

  /** is the menu up (or performing the 0.6s enter-play fly-in): the world sim stands still behind it */
  get menuOpen(): boolean {
    return this.menu.isOpen || this.menuCam.mode === 'entering';
  }

  /** true while pause/title menu, death overlay, workbench, or developer panel blocks gameplay hotkeys (GameContext.isModalBlocked) */
  isModalBlocked(): boolean {
    return this.menu.isOpen || !!this.death?.open || this.deadT >= 0 || this.anyBenchOpen || !!this.dev?.open;
  }

  /** true while a Tab inventory/equipment/cargo/vehicle overlay is open (GameContext.isUiOverlayOpen) */
  isUiOverlayOpen(): boolean {
    return Boolean(this.listV || this.tabAt >= 0);
  }

  /** release all held keyboard/mouse/drop/Q/vehicle inputs so keys never stick across menu open, blur, or tab switch */
  private clearHeldInputs(): void {
    this.input.clearHeld();
    this.leftButton = false;
    this.rightButton = false;
    this.dropButton = false;
    this.leftDown = false;
    this.standT = 0;
    this.qHoldT = -1;
    this.qT = -1;
    this.sprintToggle = false;
    this.shiftWasDown = false;
    this.autoCrank = false;
    this.player.qCharge = 0;
    this.seated?.sys.setHorn(false);
    this.seated?.sys.crank(false);
    this.player.release('mouse');
    this.player.release();
    if (this.seated) this.cockpit.release(this.seated);
  }

  /** the menu over the game: the title (a game not yet begun or gone on with), or the pause */
  openMenu(mode: MenuMode): void {
    this.closeTab();
    this.clearHeldInputs();
    if (mode === 'title') this.played = false;
    this.ui.setMenuOpen(true);
    this.menu.open(mode);
    if (mode === 'pause') playUiSfx('ui_open');
    this.audio.hold(true);
    this.input.lockable = false;
    const canvas = this.core.renderer.domElement;
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    this.ui.showHelp(false);
  }

  /** A1: resolve title-screen FOV (default 48°, overridable via window.__rtTitleFov or ?titleFov=<deg> for comparison captures). */
  private titleFovDeg(): number {
    if (typeof window !== 'undefined') {
      const rt = (window as unknown as { __rtTitleFov?: unknown }).__rtTitleFov;
      if (typeof rt === 'number' && Number.isFinite(rt) && rt >= 20 && rt <= 120) return rt;
    }
    const p = this.params.titleFov;
    return typeof p === 'number' && Number.isFinite(p) && p >= 20 && p <= 120 ? p : 48;
  }

  /**
   * A1: dedicated FOV controller for title / creator / enter-play menu camera.
   * Owns `cam.fov` exclusively while `menuCam.active`, holding title FOV rock-steady at 48°
   * (zero walking-FOV overwrite, zero frame-time jitter, clamped dt across tab switches).
   */
  private applyMenuCamFov(dt: number, cam: THREE.PerspectiveCamera, snap = false): void {
    const mode = this.menuCam.mode;
    if (mode === 'off') {
      const playFov = this.tune.get('look.fov') + this.settings.fov;
      if (Math.abs(cam.fov - playFov) > 1e-4) {
        cam.fov = playFov;
        cam.updateProjectionMatrix();
      }
      this.menuCamFov = null;
      this.lastTitleFovDeg = null;
      return;
    }
    const wantFov = mode === 'creator' ? 42 : mode === 'title' ? this.titleFovDeg() : this.tune.get('look.fov') + this.settings.fov;
    if (mode === 'title') {
      const overrideChanged = this.lastTitleFovDeg !== null && Math.abs(this.lastTitleFovDeg - wantFov) > 1e-4;
      this.lastTitleFovDeg = wantFov;
      if (snap || this.menuCamFov === null || overrideChanged) {
        this.menuCamFov = wantFov;
      } else {
        const fdt = Math.min(0.05, Math.max(0, dt));
        this.menuCamFov += (wantFov - this.menuCamFov) * (1 - Math.exp(-fdt * 10));
        if (Math.abs(wantFov - this.menuCamFov) <= 0.01) this.menuCamFov = wantFov;
      }
    } else if (snap || this.menuCamFov === null) {
      this.menuCamFov = wantFov;
    } else {
      const fdt = Math.min(0.05, Math.max(0, dt));
      this.menuCamFov += (wantFov - this.menuCamFov) * (1 - Math.exp(-fdt * 10));
      if (Math.abs(wantFov - this.menuCamFov) <= 0.01) this.menuCamFov = wantFov;
    }
    if (Math.abs(cam.fov - this.menuCamFov) > 1e-4) {
      cam.fov = this.menuCamFov;
      cam.updateProjectionMatrix();
    }
  }

  /** the game goes on (or begins): the menu shut, the voices let go, the key card if it is owed, the mouse taken */
  play(): void {
    this.played = true;
    this.sessionPlayed = true;
    this.closeCreatorShowcase();
    this.menuCam.setMode('off');
    this.menuCamFov = null;
    this.lastTitleFovDeg = null;
    if (this.menu.isOpen) this.menu.close();
    this.ui.setMenuOpen(false);
    this.audio.hold(false);
    this.input.lockable = true;
    if (this.helpDue) {
      // (the very first start: the key card until the first click, which takes the mouse)
      this.helpDue = false;
      this.ui.showHelp(true);
      return;
    }
    if (this.params.shot) return;
    const canvas = this.core.renderer.domElement;
    try {
      void (canvas.requestPointerLock?.() as unknown as Promise<void> | undefined)?.catch?.(() => {});
    } catch {
      /* a click will do */
    }
  }

  /** True when the player/scene is currently inside the starting sunlit garage. */
  private isInGarageShowcase(): boolean {
    return this.place === 'garage' && !!this.garage && (!this.seamless || this.indoors());
  }

  private closeCreatorShowcase(): void {
    if (this.creatorUsingStudio) {
      this.equipStudio.close();
      this.creatorUsingStudio = false;
    }
    this.her.setCreatorPreview({ active: false });
    this.her.setLook(this.look);
  }

  private syncMenuStage(info: { open: boolean; mode: MenuMode; page: string; wizardStep?: number }): void {
    if (!info.open) {
      if (this.menuCam.mode !== 'entering') {
        this.closeCreatorShowcase();
        this.menuCam.setMode('off');
        this.menuCamFov = null;
        this.lastTitleFovDeg = null;
      }
      return;
    }
    const inGarage = this.isInGarageShowcase();
    const isCreatorView = info.page === 'new' && (info.wizardStep === 2 || info.wizardStep === 3);
    const isShowcase = info.mode === 'title' || info.page === 'new';

    if (!isShowcase) {
      this.closeCreatorShowcase();
      this.menuCam.setMode('off');
      this.menuCamFov = null;
      this.lastTitleFovDeg = null;
      return;
    }

    const wasOff = this.menuCam.mode === 'off';
    if (inGarage) {
      if (this.creatorUsingStudio) {
        this.equipStudio.close();
        this.creatorUsingStudio = false;
      }
      this.menuCam.setAnchor(GARAGE_SHOWCASE.x, GARAGE_SHOWCASE.y, GARAGE_SHOWCASE.z, GARAGE_SHOWCASE.yaw, true);
      this.menuCam.setMode(isCreatorView ? 'creator' : 'title', wasOff);
      if (wasOff) this.applyMenuCamFov(0, this.core.camera, true);
      this.her.setCreatorPreview({
        active: true,
        x: GARAGE_SHOWCASE.x,
        y: GARAGE_SHOWCASE.y,
        z: GARAGE_SHOWCASE.z,
        yaw: GARAGE_SHOWCASE.yaw,
        ...(isCreatorView ? {} : { pose: 'idle', previewWear: 'base' }),
      });
    } else if (isCreatorView) {
      const w = this.player.walker;
      this.menuCam.setAnchor(w.x, w.y, w.z, w.heading, false);
      this.menuCam.setMode('creator', true);
      if (wasOff) this.applyMenuCamFov(0, this.core.camera, true);
      this.her.setCreatorPreview({ active: true, x: w.x, y: w.y, z: w.z, yaw: w.heading });
      if (!this.creatorUsingStudio) {
        this.equipStudio.open();
        this.creatorUsingStudio = true;
      }
    } else {
      if (this.creatorUsingStudio) {
        this.equipStudio.close();
        this.creatorUsingStudio = false;
      }
      const w = this.player.walker;
      this.menuCam.setAnchor(w.x, w.y, w.z, w.heading, false);
      this.menuCam.setMode('title', wasOff);
      if (wasOff) this.applyMenuCamFov(0, this.core.camera, true);
      this.her.setCreatorPreview({ active: true, x: w.x, y: w.y, z: w.z, yaw: w.heading, pose: 'idle', previewWear: 'base' });
    }
  }

  /** the line under 继续游戏: driver name (if set), day of journey, and location */
  private resumeLine(): string {
    const d = dict(this.settings.lang);
    const day = (this.clock as unknown as { day?: number }).day ?? 0;
    const where = this.place === 'garage' ? d.inGarage : d.onRoad;
    const prefix = this.playerName ? `${this.playerName} · ` : '';
    return `${prefix}${d.dayN(day + 1)} · ${where}`;
  }

  private menuHost(): MenuHost {
    return {
      canResume: () => !!this.restore || this.played || this.sessionPlayed,
      resumeLine: () => this.resumeLine(),
      resume: () => this.play(),
      begin: (d, o) => {
        // Fresh game already loaded in garage with empty/same slot and no custom seed: seamless 0.6s 3D fly-in!
        if (!this.restore && !this.played && !this.sessionPlayed && (!o || (o.seed === null && !slotHasSave(o.slot)))) {
          if (o && o.slot !== activeSlot()) setActiveSlot(o.slot);
          this.setDifficulty(d);
          if (o) {
            this.setLook(o);
            this.playerName = (o.name ?? '').trim().slice(0, 18);
          }
          if (this.params.shot || !this.menuCam.active) {
            this.play();
            this.save();
            return;
          }
          if (this.creatorUsingStudio) {
            this.equipStudio.close();
            this.creatorUsingStudio = false;
          }
          this.her.setCreatorPreview({ active: false });
          this.menu.close();
          this.ui.setMenuOpen(false);
          const w = this.player.walker;
          const eye = w.eye(this.eyeP);
          const dir = w.look({ x: 0, y: 0, z: 0 });
          this.menuCam.enterPlay(
            { x: eye.x, y: eye.y, z: eye.z },
            { x: eye.x + dir.x * 2, y: eye.y + dir.y * 2, z: eye.z + dir.z * 2 },
            () => {
              this.play();
              this.save();
            },
          );
        } else this.newGame(d, o);
      },
      slots: () => this.slotCards(),
      loadSlot: (i) => this.loadSlot(i),
      deleteSlot: (i) => this.deleteSlot(i),
      exportSlot: (i) => this.exportSlotFile(i),
      importSlot: (i, text) => this.importSlotText(i, text),
      toTitle: () => this.toTitle(),
      isFullscreen: () => !!document.fullscreenElement,
      toggleFullscreen: () => {
        try {
          if (document.fullscreenElement) void document.exitFullscreen();
          else void document.documentElement.requestFullscreen();
        } catch {
          /* the browser would not */
        }
      },
      endsGame: () => !!this.restore || this.played || this.sessionPlayed,
      settings: () => ({ ...this.settings }),
      setSettings: (st) => this.applySettings(st, true),
      previewSettings: (st) => this.applySettings(st, false),
      playTestChime: () => {
        this.audio.playTestChime();
      },
      assists: () => this.assistItems(),
      unstick: () => ({ car: this.vehicles.some((v) => !v.view.frame.towed), bed: false }),
      unstickCar: () => this.unstickCar(),
      backToBed: () => this.backToBed(),
      toggleAssist: (i) => {
        const e = ASSIST_LABELS[i];
        if (!e) return;
        this.assists[e[0]] = !this.assists[e[0]];
        saveAssists(this.assists);
      },
      currentLook: () => ({ ...this.look }),
      onMenuPageChange: (info) => this.syncMenuStage(info),
      onCreatorPreview: (opts) => {
        this.her.setLook(opts.look);
        this.her.setCreatorPreview({ active: true, pose: opts.pose, previewWear: opts.previewWear });
        this.menuCam.setPreset(opts.camPreset);
        if (this.creatorUsingStudio) {
          this.equipStudio.preset(opts.camPreset);
        }
      },
      onCreatorDrag: (dx, dy) => {
        if (this.creatorUsingStudio) this.equipStudio.drag(dx, dy);
        else this.menuCam.drag(dx, dy);
      },
      onCreatorZoom: (dy) => {
        if (this.creatorUsingStudio) this.equipStudio.zoom(dy);
        else this.menuCam.zoom(dy);
      },
    };
  }

  private effectiveLookScale(): number {
    return this.seated || this.eyeZoomT > 0.15 ? this.settings.lookDrive : this.settings.look;
  }

  private syncBlurMute(): void {
    const unfocused = typeof document !== 'undefined' && (document.hidden || (typeof document.hasFocus === 'function' && !document.hasFocus()));
    this.audio.setBlurMute(this.settings.muteOnBlur && unfocused);
  }

  /** Apply every setting genuinely to the live engine without reloading the page. */
  private applySettingsLive(st: Settings): void {
    setActiveUnits({ speed: st.speedUnit, temp: st.tempUnit });
    getActiveKeybinds().setDisplayMode(st.lang, st.glyphMode);
    this.ui.setLang(st.lang);
    this.ui.setReticleStyle(st.reticleStyle);
    this.ui.setHudScale(st.hudScale);
    this.audio.setMix({
      master: st.volume,
      vehicle: st.volVehicle,
      sfx: st.volSfx,
      ambience: st.volAmbience,
      music: st.volMusic,
      muted: st.muted,
    });
    this.syncBlurMute();
    this.input.lookScale = this.effectiveLookScale();
    this.input.invertY = st.invertY;
    for (const v of this.vehicles ?? []) v.sim.steerSens = st.steerSens;

    // Live GPU rendering pipeline settings (zero page reload!)
    this.core.setRenderScale(st.renderScale);
    this.core.setShadowQuality(st.shadowQuality);
    this.core.setSmaa(st.smaa);
    this.core.setPaintStyle(st.paintStyle);
    this.core.setBloom(st.bloom);
    this.core.setWaterMirror(st.waterMirror);

    this.worldView?.setGrassDensity(st.grassDensity);
    this.worldView?.setViewScale(st.viewDistance);

    const cloudSteps = STYLE.clouds.steps[st.cloudQuality] ?? 100;
    if (this.env.clouds && this.env.clouds.steps !== cloudSteps) {
      this.env.clouds.setSteps(cloudSteps);
      this.env.cloudsNow = true;
    }
    this.applyGaragePortalCulling();
  }

  /** Update active settings (optionally persisting to localStorage). */
  private applySettings(st: Settings, persist = true): void {
    this.settings = { ...st };
    if (persist) {
      saveSettings(this.settings);
    }
    this.applySettingsLive(this.settings);
  }

  /** the journey's baseline difficulty: body, wear & perish rules follow DIFFICULTY[this.difficulty] */
  setDifficulty(d: Difficulty): void {
    this.difficulty = difficultyOf(d);
    this.applyDifficultyTuning();
  }

  private applyDifficultyTuning(): void {
    const def = DIFFICULTY[this.difficulty];
    this.vitalsR = vitalsRules(this.difficulty, VITALS);
    for (const v of this.vehicles ?? []) v.sys.wearK = def.wear;
    if (this.player && this.loose && this.clock) {
      if (perishEnv().scale !== def.perish) this.rebaseLoadedFresh(def.perish);
    } else {
      setPerishEnv(this.perishBand, def.perish);
    }
  }

  /** F9 twice: the save cleared and a new game from the workshop */
  private askNewGame(): void {
    if (this.newGameAsked >= 0 && this.time - this.newGameAsked < 3) {
      this.newGame();
      return;
    }
    this.newGameAsked = this.time;
    this.ui.say('再按一次 F9：清除存档，从车库重新开始。', 3);
  }

  /**
   * The save cleared and a new game from the workshop, as on a first visit: nothing more written as the page
   * goes, and the page opened again at its plain address — what the address asked for of its own (the road, a
   * build, a seed, a version of the world's generator, the developer's panel open again after the world was made
   * again) dropped, the picture's quality kept. The restore points go with the save (a death in the new game
   * would offer the old game's), whichever way the new game was asked for: F9 twice, the developer's panel, the
   * death screen.
   */
  newGame(difficulty: Difficulty = this.difficulty, o?: NewGame): void {
    // (into another place than the game in play is kept in: that game is kept first, and stays)
    // (a game: one gone on with or begun — what stands behind the title before either is none, and is not kept)
    const slot = o?.slot ?? activeSlot();
    if (slot !== activeSlot()) {
      if (this.played || this.restore) this.save();
      setActiveSlot(slot);
    }
    this.saveOff = true;
    try {
      localStorage.setItem(NEW_DIFFICULTY_KEY, difficultyOf(difficulty));
      if (o) {
        localStorage.setItem(NEW_LOOK_KEY, JSON.stringify(cleanLook(o)));
        if (o.name && o.name.trim()) localStorage.setItem(NEW_NAME_KEY, o.name.trim().slice(0, 18));
        else localStorage.removeItem(NEW_NAME_KEY);
      } else {
        localStorage.removeItem(NEW_LOOK_KEY);
        localStorage.removeItem(NEW_NAME_KEY);
      }
    } catch {
      /* storage unavailable: the normal one */
    }
    clearSave();
    clearRestores();
    clearSlot(slot);
    // (grime masks are slot-namespaced in grimeStore.ts: forget only this slot's masks, leaving other slots intact)
    void forgetMasks(slot);
    // (the V3 systems' parts of the save and the world's clock: as a new game starts, and said)
    this.kernel.newGame(this.env.clock.hourAt(this.time));
    // (a new world each new game, Arctic Drive's: a seed of its own for it, kept with its save from then on)
    // (… or the journey's number asked for: the same number is the same road — docs/V3/plan/finish.md §十四)
    try {
      localStorage.setItem(NEW_SEED_KEY, String(o?.seed ?? 1 + Math.floor(Math.random() * 999_999)));
    } catch {
      /* storage unavailable: the first world again */
    }
    const quality = new URLSearchParams(location.search).get('quality');
    this.dispose();
    location.replace(`${location.pathname}${quality ? `?quality=${encodeURIComponent(quality)}` : ''}`);
  }

  addVehicle(build: Build, x: number, z: number, yaw: number, floorY?: number): ModVehicle {
    const hasFloor = floorY !== undefined && Number.isFinite(floorY);
    const gy = hasFloor ? Math.max(this.groundAt(x, z), floorY) : this.groundAt(x, z);
    // B5: indoor garage spawns start directly on the floor slab (bypassing terrain-only reset) and lift cleanly onto floorY
    const v = new ModVehicle(this.core, build, x, gy + 0.05, z, yaw, hasFloor ? undefined : this.ground);
    if (hasFloor) liftAboveFloor(v, floorY);
    // (it wears at the baseline difficulty's pace; steering sensitivity follows active settings)
    v.sys.wearK = DIFFICULTY[this.difficulty].wear;
    v.sim.steerSens = this.settings.steerSens;
    this.vehicles.push(v);
    this.player.addSolids(v.walkSolids);
    this.vehicleSolids.add(v.solid);
    this.roadSolids(v);
    return v;
  }

  /** a vehicle gone from the world (a wreck left far behind), with what rode in it */
  removeVehicle(v: ModVehicle): void {
    const i = this.vehicles.indexOf(v);
    if (i < 0) return;
    for (const l of this.loose.ridersOf(v)) this.loose.remove(l);
    this.vehicles.splice(i, 1);
    this.player.removeSolids(v.walkSolids);
    this.vehicleSolids.remove(v.solid);
    if (this.player.attachedVehicle === v) this.player.detachVehicle();
    this.cargo.forget(v);
    this.sparkDue.delete(v);
    // (what was being cleaned on it: its masks stay, taken up again if it comes back)
    for (const [key, c] of this.cleaning) if (c.v === v) this.cleaning.delete(key);
    if (this.lastGear.v === v) this.lastGear.v = null;
    if (this.lightsRemind?.v === v) this.lightsRemind = null;
    if (this.focus === v) this.focus = null;
    if (this.seated === v) this.seated = null;
    v.view.dispose();
  }

  /** what the places need of the game */
  private placesHost(): PlacesHost {
    const game = this;
    return {
      get world() {
        return game.world;
      },
      // (what turns up down the road: docs/V3/plan/growth.md §六 3 — the world's seed, the difficulty; 400 km of it)
      // (as far as anyone drives: the plan's first stretch is the same however far it is laid)
      // (a world of version 7: fitted to its places, with what the road ahead asks for — places.ts worldPlan)
      planned: () => (game.world ? worldPlan(game.world, game.params.seed, game.difficulty) : null),
      climate: (s) => (game.worldVer >= 7 && game.world ? climateAhead(game.regionsTo(s + 20_000), s, climateAheadMFor(game.worldVer)) : 'mild'),
      supply: () => game.supplyFactorsNow(),
      blueprintAt: (slot, chapter, s, want) => game.blueprintAt(slot, chapter, s, want),
      added: () => game.addedFinds,
      withheld: (key, version) => game.withheld(key, version),
      // (… while one still has it: lost or taken to pieces, the next one down the road is there again)
      begun: (key, version) => {
        const ver = version ?? game.worldVer;
        return ver >= 7 && kitBegun(game.kits, key, ver) && game.hasThing(key);
      },
      besideOf: (site) => game.wrecks?.besideAt(site) ?? [],
      keep: () => (game.world ? Math.min(1, PLACES_KEEP * game.supplyScale()) : 1),
      fuelType: () => game.fuelTypeNow(),
      get origin() {
        return game.core.origin;
      },
      loose: this.loose,
      get vehicles() {
        return game.vehicles;
      },
      play: (name, opts, delay) => {
        const f = this.sounds();
        const ctx = this.audio.context;
        if (f && ctx && (FOLEY_SHOTS as readonly string[]).includes(name)) f.play(name as FoleyShot, (opts ?? {}) as FoleyOpts, delay ? ctx.currentTime + delay : 0);
      },
      warm: (name, opts) => {
        if ((FOLEY_SHOTS as readonly string[]).includes(name) || (FOLEY_LOOPS as readonly string[]).includes(name)) this.warmQueue.push([name as FoleyShot, (opts ?? {}) as FoleyOpts]);
      },
      loop: (name, opts) => {
        if ((FOLEY_LOOPS as readonly string[]).includes(name)) this.loopsNow.set(name as FoleyLoop, (opts ?? {}) as FoleyOpts);
      },
      say: (text, seconds) => this.ui.say(text, seconds),
      openContainer: (pc) => this.openContainerList(pc),
      fuelled: (v) => {
        v.sys.rebuild();
        v.awake = 1;
      },
      makeWorkshop: (site, save) => this.makeRoadWorkshop(site, save),
      dropWorkshop: (ws) => this.dropRoadWorkshop(ws),
      opened: (id) => this.siteArt?.open(id),
      setOpen: (id, open) => this.siteArt?.setOpen(id, open),
      movesOf: (id, site) => this.siteArt?.movesOf(id, site) ?? null,
      slots: (id, site) => (this.siteArt ? this.siteArt.slotsOf(id, site) : []),
      measure: (h) => this.cargo.measured(h),
      lieInBed: (pose) => this.lieInBed?.(pose),
    };
  }

  /** B10: captures cap-retirement toast emitted inside wrecks.claim(v) so enter() combines rather than overwrites it */
  private claimCapNotice: string | null = null;

  /** what the wrecks need of the game */
  private wreckHost(): WreckHost {
    const game = this;
    return {
      get world() {
        return game.world;
      },
      core: this.core,
      addVehicle: (b, x, z, yaw, floorY) => this.addVehicle(b, x, z, yaw, floorY),
      removeVehicle: (v) => this.removeVehicle(v),
      stowLoot: (v, roll) => this.stowLoot(v, roll),
      stowFittings: (v) => this.stowFittings(v),
      ridersOf: (v) => this.ridersSaved(v),
      restoreRiders: (v, list, room) => this.restoreRiders(v, list, room),
      restoreGrimeOf: (v) => void v.view.settled().then(() => this.restoreGrimeOf(v)),
      get vehicles() {
        return game.vehicles;
      },
      protectedVehicles: () => {
        const keep = new Set<ModVehicle>();
        if (game.seated) keep.add(game.seated);
        if (game.focus) keep.add(game.focus);
        if (game.player.aboard?.v) keep.add(game.player.aboard.v);
        if (game.player.attachedVehicle) keep.add(game.player.attachedVehicle);
        const tow = game.systems.get<Towing>('tow');
        if (tow) {
          for (const v of game.vehicles) {
            const towedBy = tow.towOf(v);
            if (towedBy) {
              keep.add(v);
              keep.add(towedBy);
            }
          }
        }
        return keep;
      },
      playerPos: () => {
        const sv = game.seated;
        return sv ? { x: sv.sim.px, z: sv.sim.pz } : { x: game.player.walker.x, z: game.player.walker.z };
      },
      say: (text, seconds) => {
        game.claimCapNotice = text;
        game.ui.say(text, seconds);
      },
    };
  }

  /** what was left in a wreck, put in its boot or its bed (the first zone with room; what finds none is left out) */
  private async stowLoot(v: ModVehicle, roll: WreckRoll): Promise<void> {
    const ver = this.world?.rules.version ?? 0;
    const rules = lootRules(ver);
    const s = this.world ? this.world.spine.sAtX(v.sim.px) : 0;
    const baseSeed = hash2(this.world?.seed ?? 1, Math.round(v.sim.px * 10), 0x4b07);
    const things: NonNullable<Held>[] = [
      ...roll.items.map((id, i): NonNullable<Held> => {
        const stamped = ver >= 9 ? stampWildFound({ item: id }, new Rng(hash2(baseSeed, i, 0x7c1d)), s, rules) : { item: id };
        const st = 'item' in stamped && stamped.state ? { state: JSON.parse(JSON.stringify(stamped.state)) as ItemState } : undefined;
        return { kind: 'item', item: newItem(id, st) };
      }),
      ...roll.tools.map((t): NonNullable<Held> => ({ kind: 'tool', tool: t })),
    ];
    for (const h of things) {
      // (its own box once its model is in: packed by its real size)
      if (!this.cargo.boxOf(h)) {
        await this.loose.objectFor(h);
        await new Promise((r) => setTimeout(r, 0));
      }
      if (!this.vehicles.includes(v)) return;
      const at = this.cargo.packSpot(v, h);
      if (at) this.cargo.stow(v, at.zone, at.spot, h);
    }
  }

  /**
   * What a found vehicle's frame comes with, put in its places (FrameDef.fittings — none since the campers' living spaces
   * were emptied, docs/V3/plan/finish.md §十九 step 7: the Old Elephant's hobs and sofa went with its galley): each where
   * its place has room, packed by its real size once its model is in; what finds no room is left out
   */
  async stowFittings(v: ModVehicle): Promise<void> {
    for (const f of v.view.frame.fittings ?? []) {
      for (let k = 0; k < f.n; k++) {
        const h: NonNullable<Held> = { kind: 'item', item: newItem(f.item) };
        if (!this.cargo.boxOf(h)) {
          await this.loose.objectFor(h);
          for (let i = 0; i < 20 && !this.cargo.boxOf(h); i++) await new Promise((r) => setTimeout(r, 0));
        }
        if (!this.vehicles.includes(v)) return;
        // (spread evenly along its place, each turned as the frame has it — just there, off any grid; where that is taken,
        // as near as there is room)
        const zone = zoneOf(v.build.frame, f.zone as ZoneId);
        const near = f.at ? { x: f.at[0], z: f.at[1] } : zone ? { x: zone.x[0] + ((zone.x[1] - zone.x[0]) * (k + 0.5)) / f.n, z: (zone.z[0] + zone.z[1]) / 2 } : null;
        const at = this.cargo.spotIn(v, f.zone as ZoneId, h, near, f.yaw ?? 0, 0) ?? this.cargo.spotIn(v, f.zone as ZoneId, h);
        if (at) this.cargo.stow(v, at.zone, at.spot, h);
      }
    }
  }

  /** what rides in a vehicle, as a save has it (in its frame) */
  private ridersSaved(v: ModVehicle): SavedLoose[] {
    return this.loose.ridersOf(v).map((l) => ({
      part: l.part ?? undefined,
      tool: l.tool ?? undefined,
      item: l.item ?? undefined,
      x: l.x,
      y: l.y,
      z: l.z,
      yaw: l.yaw,
      pos: l.riding!.pos.toArray(),
      rot: l.riding!.rot.toArray(),
      ...(l.stow ? { zone: l.stow } : {}),
      ...(l.lie ? { lie: l.lie } : {}),
    }));
  }

  /** what rode in a vehicle, in it again where it was */
  private restoreRiders(v: ModVehicle, list: readonly SavedLoose[], room = 0): void {
    if (room < roomRev(v.build.frame) && list.length) this.roomOld.add(v);
    for (const l of list) {
      if (this.restowed(l, v)) continue;
      const thing = l.part ? this.loose.addPart(l.part, l.x, l.y + 0.05, l.z, l.yaw) : l.tool ? this.loose.addTool(l.tool, l.x, l.y + 0.05, l.z, l.yaw) : l.item ? this.loose.addItem(backInTheWorld(l.item), l.x, l.y + 0.05, l.z, l.yaw) : null;
      if (!thing || !l.pos || !l.rot) continue;
      this.loose.ride(thing, v, { pos: new THREE.Vector3().fromArray(l.pos), rot: new THREE.Quaternion().fromArray(l.rot) });
      if (l.zone) thing.stow = l.zone;
      if (l.lie) thing.lie = l.lie;
    }
    this.cargo.weigh(v);
  }

  private placeOnRoad(build: Build, s: number): ModVehicle {
    const w = this.world!;
    const st = new SpineSample();
    w.spine.at(s, st);
    const lane = 1.6;
    const x = st.x - Math.sin(st.phi) * lane;
    const z = st.z + Math.cos(st.phi) * lane;
    const v = this.addVehicle(build, x, z, -st.phi);
    return v;
  }

  // ------------------------------------------------------------------ the hotbar's pictures, the keys in the seat

  private icons: PartThumbs | null = null;
  get thumbs(): PartThumbs {
    return (this.icons ??= new PartThumbs());
  }
  private thumbPreparationCancelled = false;
  private readonly iconUrl = new Map<string, string | null>();
  private readonly dockMouth = new THREE.Vector3();
  private readonly dockOut = new THREE.Vector3();
  private readonly spoutV = new THREE.Vector3();

  /** the picture of a held thing for the hotbar (drawn once per kind; null while it is drawn) */
  iconOf(h: NonNullable<Held>): string | null {
    // (a thing a system draws with a model of its own — a golden carp — is pictured as that: itemModelOf)
    const own = h.kind === 'item' ? itemModelOf(h.item) : '';
    const key = h.kind === 'part' ? `part:${h.inst.part}:${h.inst.sub.tire?.part ?? ''}` : h.kind === 'item' ? `item:${h.item.item}:${h.item.tint ?? ''}:${own}` : `tool:${h.tool.kind}:${h.tool.kind === 'jerrycan' ? (h.tool.water ? 'water' : CANONICAL_FUEL) : ''}:${h.tool.kind === 'spray' ? (h.tool.colour ?? 0) : ''}:${h.tool.tier ?? ''}`;
    if (this.iconUrl.has(key)) return this.iconUrl.get(key) ?? null;
    this.iconUrl.set(key, null);
    this.icons ??= new PartThumbs();
    let item: DevItem;
    let paint: number | undefined;
    let paint2: number | undefined;
    if (h.kind === 'part') {
      item = { kind: 'part', id: h.inst.part };
      const def = partDef(h.inst.part);
      paint = def.panel ? panelPaint(def.panel.style, 0xa3472e) : undefined;
    } else if (h.kind === 'item') {
      item = { kind: 'item', id: h.item.item };
      ({ paint, paint2 } = itemPaint(h.item));
    } else {
      const t = h.tool;
      item = { kind: 'tool', tool: t.kind, fuel: t.kind === 'jerrycan' && !t.water ? CANONICAL_FUEL : undefined, tier: t.tier, colour: t.colour };
      ({ paint, paint2 } = toolLook(t));
    }
    const make = h.kind === 'item' && own !== itemDef(h.item.item).model ? () => itemGlb(own).then((m) => (m ? cloneModel(m) : itemStandIn(h.item))) : () => this.devModel(item);
    this.icons.request(key, make, (url) => this.iconUrl.set(key, url), paint, paint2);
    return null;
  }

  /** the colour of what a can holds (sRGB hex) */
  private liquidColour(h: Held): number {
    if (h?.kind !== 'tool') return 0xffffff;
    const tone = h.tool.kind === 'jerrycan' ? (h.tool.water ? 'water' : CANONICAL_FUEL) : h.tool.kind === 'bottle' ? 'water' : 'oil';
    return parseInt(TONE_COLOUR[tone].slice(1), 16);
  }

  /** what the keys do in the seat (down the right) */
  private driveKeys(v: ModVehicle): Action[] {
    if (!this.driveHintsOn) return [{ keys: ['F1'], text: '显示按键' }];
    const out: Action = { keys: ['Q'], hold: true, text: '下车' };
    const slotHint: Action = { keys: ['1-8'], text: '切换物品栏' };
    if (this.seatAt === 'pass') return [slotHint, { keys: ['V'], text: '换视角' }, out];
    return [
      { keys: ['W'], text: '油门' },
      { keys: ['S'], text: '刹车 / 倒车' },
      { keys: ['Space'], text: '手刹' },
      { keys: ['I'], text: v.sys.running ? '熄火' : '点火' },
      { keys: ['T'], text: '车灯' },
      { keys: ['K'], text: '雨刷' },
      { keys: ['U'], text: '车内灯' },
      { keys: ['H'], hold: true, text: '喇叭' },
      slotHint,
      { keys: ['V'], text: '换视角' },
      out,
    ];
  }

  /** BedRest hooks bound by v3/nd-home/system.ts during kernel init */
  lieInBed?: (pose: BedPose) => void;
  isResting?: () => boolean;

  /** Drive dual-eyelid / golden dawn overlay and daytime rapid-heal HUD shimmer (Pillar 5) */
  setRestFx(fx: RestFx): void {
    this.vitHud?.setRestFx(fx);
  }

  private readonly sleepSky = new SkyState();

  /** shed switchable appliances riding in a vehicle when its battery hits the 20% reserve during a sleep skip */
  private shedVehicleAppliances(v: ModVehicle): void {
    for (const l of this.loose.list) {
      if ((l.riding?.on as unknown) !== v || !l.item) continue;
      const it = l.item;
      if (applianceOf(it.item) && applianceOf(it.item) !== 'solar' && appOf(it).on) {
        toggle(it, false);
        this.loose.touch(l);
      } else if (electric(it) && fireOf(it) > 0) {
        setFire(it, 0);
        this.loose.touch(l);
      } else if (it.item === ND_COFFEE_MACHINE && coffeeWorking(it)) {
        if (abortBrew(it)) this.loose.touch(l);
      }
    }
  }

  /**
   * Unified world-clock time-skip helper called on sleep completion (BedRest dawn & seat/bed sleepNow).
   * Sub-steps in 15-minute slices to advance mounted+loose engine cooling, running idle fuel, vehicle battery/solar/loads,
   * home & roadside workshop generators, and subscribed systems (e.g. potted plant hydration & growth).
   */
  advanceWorldClock(hours: number, simSeconds?: number): void {
    if (!(hours > 0) || !Number.isFinite(hours)) return;
    const totalS =
      simSeconds !== undefined && Number.isFinite(simSeconds) && simSeconds > 0
        ? simSeconds
        : hours * (this.env.clock.dayLength / 24);
    if (!(totalS > 0)) return;
    const slices = Math.max(1, Math.ceil(hours * 4));
    const sliceDt = totalS / slices;
    const sliceH = hours / slices;
    const startHour = this.env.clock.hourAt(this.time);
    const maxElev = this.env.clock.maxElevation;
    const cloud = this.env.state.cloud ?? 0;
    const amb = this.env.state.temp;
    const wet = this.env.state.rain > 0.1 || this.env.state.snow > 0.1;
    const floor = ambientHeatFloor(amb);

    for (let k = 0; k < slices; k++) {
      const sliceHour = (((startHour + (k + 0.5) * sliceH) % 24) + 24) % 24;
      DayClock.skyAtHour(sliceHour, maxElev, this.sleepSky);
      const daylight = this.sleepSky.daylight;
      const sun = Math.max(0, daylight * (1 - 0.65 * cloud));

      for (const v of this.vehicles) {
        if (v.sys.running) {
          const tankM = v.view.frame.mounts.find((m) => m.cat === 'fuelTank');
          const ti = tankM ? v.build.parts[tankM.id] : undefined;
          const f = ti?.fluids.fuel;
          if (ti && f) {
            const total = mergeLegacyFuel(f).petrol ?? 0;
            const idleLph = v.sim.spec.fuel?.idleLph ?? 1.2;
            const fuelMod = v.sim.mods.fuel || 1;
            const burned = (idleLph / 3600) * sliceDt * fuelMod;
            if (total <= burned + 1e-4) {
              ti.fluids.fuel = {};
              v.sim.fuelL = 0;
              v.sys.dash.fuelL = 0;
              v.sys.dash.fuel = 0;
              v.sys.stop('no_fuel');
            } else if (burned > 0) {
              const rem = Math.max(0, total - burned);
              ti.fluids.fuel = rem > 1e-6 ? { [CANONICAL_FUEL]: rem } : {};
              v.sim.fuelL = rem;
              v.sys.dash.fuelL = rem;
            }
          } else {
            v.sys.stop('no_fuel');
          }
        }
        if (!v.sys.running) {
          const engM = v.view.frame.mounts.find((m) => m.cat === 'engine');
          const ei = engM ? v.build.parts[engM.id] : undefined;
          const radM = v.view.frame.mounts.find((m) => m.cat === 'radiator');
          const ri = radM ? v.build.parts[radM.id] : undefined;
          if (v.sys.heat > floor) {
            const hoodOpen = !v.build.parts.hood || v.view.panelOpen('hood') > 0.35;
            const dryRate = hoodOpen ? 0.9 : 0.55;
            let radFill = 0;
            let radEff = 0;
            if (ri) {
              const rs = partDef(ri.part).radiator;
              if (rs && rs.coolantL > 0) {
                radFill = Math.max(0, Math.min(1, (ri.fluids.coolantL ?? 0) / rs.coolantL));
                const mix = ri.fluids.coolantMix ?? 0;
                const cRad = Math.max(0, Math.min(1, ri.cond));
                radEff = radFill * (2 * cRad - cRad * cRad) * (1 + 0.3 * mix) * Math.pow(rs.coolKw / 75, 0.3);
              }
            }
            const wetRate = 1.8 + 0.6 * Math.max(0, Math.min(1, radEff));
            const coolRate = dryRate + (wetRate - dryRate) * radFill;
            v.sys.heat = Math.max(floor, v.sys.heat - coolRate * sliceDt);
            if (v.sys.heat - floor < 0.01) v.sys.heat = floor;
          }
          v.sys.coolantC = heatToCoolantC(v.sys.heat);
          v.sys.dash.coolantC = v.sys.coolantC;
          v.sys.dash.lamps.temp = v.sys.heat >= HEAT_HOT;
          if (ei) {
            ei.heat = v.sys.heat;
            if (ei.tempC !== undefined) delete ei.tempC;
            if (v.sys.heat <= floor + 0.01 && ei.refillAbsorbed !== undefined) delete ei.refillAbsorbed;
          }
          if (v.sys.overheatLock && v.sys.heat <= HEAT_UNLOCK) {
            v.sys.overheatLock = false;
            if (ei?.overheatLock) delete ei.overheatLock;
          }
        }
        const appW = v.sys.applianceW;
        const pEnv = this.powerEnvScratch;
        pEnv.ambientC = amb;
        pEnv.sun = sun;
        pEnv.domeOn = v.domeOn;
        const ok = v.sys.settlePower(sliceDt, pEnv, appW);
        if (!ok && appW > 0) this.shedVehicleAppliances(v);
      }

      for (const l of this.loose.list) {
        const p = l.part;
        if (!p || !partDef(p.part).engine) continue;
        if (engineHeatOf(p) > 0 || p.tempC !== undefined) {
          coolLooseEngine(p, sliceDt, !l.riding && wet, l.riding ? 'cargo' : 'ground', amb);
        }
      }
      for (const sl of this.player.slots) {
        if (sl?.kind !== 'part' || !partDef(sl.inst.part).engine) continue;
        if (engineHeatOf(sl.inst) > 0 || sl.inst.tempC !== undefined) {
          coolLooseEngine(sl.inst, sliceDt, false, 'hand', amb);
        }
      }

      this.workshop?.stepTimeSkip(sliceDt);
      this.places?.advanceGenerators(sliceDt);

      for (let i = 0; i < this.onTimeSkip.length; i++) {
        this.onTimeSkip[i](sliceDt, daylight, amb);
      }
    }
  }

  /** Advance world clock to 06:00 dawn after a completed 5-second night sleep, refresh clouds, and autosave */
  sleepToDawn(hours: number): void {
    const h = Math.max(0, Math.min(14, hours));
    if (h > 0) {
      const clock = this.env.clock;
      const now = clock.hourAt(this.time);
      const dp = (((DayClock.phaseOfHour(now + h) - DayClock.phaseOfHour(now)) % 1) + 1) % 1;
      const seconds = dp * clock.dayLength;
      this.advanceWorldClock(h, seconds);
      clock.advance(seconds);
      this.env.cloudsNow = true;
    }
    if (this.world) {
      const at = this.seated?.sim ?? null;
      const w = this.player.walker;
      this.world.spine.project(at ? at.px : w.x, at ? at.pz : w.z, NaN, this.pr);
      this.sleptAt = this.pr.s;
    }
    this.sleptSave = true;
    if (this.params.keep && !this.saveOff) {
      this.save();
      const snap = this.snapshot();
      if (snap) pushRestore(snap);
    }
  }

  /** True when the player can lie down on a bed or camp cot (Pillar 5: Minecraft-style sleep & daytime rapid-heal) */
  canSleep(): boolean {
    return !this.seated && !this.body.dead && !this.isResting?.();
  }

  /** the wheel as the hands hold it */
  private steerHeld = 0;

  /** the place by the road one is at (how far along the road it stands; null: none) — left behind, the game is kept */
  private atSite: number | null = null;
  private siteT = 0;
  private readonly siteList: Site[] = [];
  /** a night was slept through: once one is up again the game is kept and its older copies moved on */
  private sleptSave = false;
  /** the sleep under way (s into its fade; −1: none) */
  private sleepT = -1;
  /** the sleep under way is in a bed (rested sooner: vitals.ts sleepHours) */
  private sleepBed = false;

  /** Lie down on an RV/camper built-in bunk via BedRest (night 5s -> dawn, day rapid-heal) */
  sleepInBed(): { zh: string; en: string } | null {
    if (!this.canSleep()) return { zh: '现在不能躺下', en: 'Cannot lie down now' };
    const w = this.player.walker;
    this.lieInBed?.({
      x: w.x,
      y: w.y,
      z: w.z,
      yaw: w.heading,
      topY: w.y + 0.45,
      halfW: 0.45,
      halfL: 0.95,
    });
    return null;
  }

  /** the night gone by: the clock on, the body rested; how many hours */
  private sleepNow(): number {
    const hours = sleepHours(this.body, this.sleepBed);
    const clock = this.env.clock;
    const now = clock.hourAt(this.time);
    const dp = (((DayClock.phaseOfHour(now + hours) - DayClock.phaseOfHour(now)) % 1) + 1) % 1;
    const seconds = dp * clock.dayLength;
    sleepVitals(this.body, hours, this.vitalsR, seconds / hours, this.sleepBed);
    // (where: the pause menu's 回到上次睡觉的地方 goes back there)
    if (this.world) {
      const at = this.seated?.sim ?? null;
      const w = this.player.walker;
      this.world.spine.project(at ? at.px : w.x, at ? at.pz : w.z, NaN, this.pr);
      this.sleptAt = this.pr.s;
    }
    this.advanceWorldClock(hours, seconds);
    clock.advance(seconds);
    this.env.cloudsNow = true;
    // (a night gone by: the game kept, and its older copies moved on — the newer is of last night, the older of the
    // night before; docs/V3/plan/finish.md §十四)
    this.sleptSave = true;
    return hours;
  }

  /** times sat in a seat (the keys said the first two), and the vehicle last sat in */
  private seatCount = (() => {
    try {
      return Number(localStorage.getItem('modcar.hint.seat') ?? 0) || 0;
    } catch {
      return 0;
    }
  })();
  private seatSeen: ModVehicle | null = null;

  /** how long Q has been down on foot since it went down (s; −1: it is not) */
  private qT = -1;

  /** Q on foot: let go soon, the thing is put down; held, it is put out to be placed (Nomad Drive's placing) */
  private qHold(dt: number): void {
    if (this.qT < 0) return;
    if (this.input.isActionDown('dropExit')) {
      this.qT += dt;
      const p = this.player.placer;
      if (this.qT >= PLACE_HOLD_S && p && !p.placing && this.player.held) {
        p.toggle();
        this.qT = -1;
      }
      return;
    }
    this.qT = -1;
    this.player.drop();
  }

  /** how long Q has been held in a seat (s) */
  private standT = 0;
  /** how long throttle has been held while stationary in the driver's seat (s), and cooldown between framed hints (s) */
  private driveStallT = 0;
  private driveHintCd = 0;

  /** pending 5 s reminder when exiting a parked vehicle with exterior lights left on (Milestone 3 §8.3) */
  private lightsRemind: { v: ModVehicle; t: number } | null = null;

  /** tick the 5 s off-engine exterior-lights-on reminder; cancels on re-entry, engine start, or lights off/shed */
  private stepLightsRemind(dt: number): void {
    const lr = this.lightsRemind;
    if (!lr) return;
    if (this.seated === lr.v || !this.vehicles.includes(lr.v) || lr.v.sys.running || !lr.v.sys.lightsOn) {
      this.lightsRemind = null;
      return;
    }
    lr.t += dt;
    if (lr.t >= 5) {
      this.lightsRemind = null;
      this.ui.say('车灯还开着（20% 电量自动断电保护）', 4);
    }
  }

  /** Clear framed diagnosis when trying to crank or accelerate a vehicle that cannot move. */
  private startFailureHint(v: ModVehicle): string | null {
    const b = v.build;
    const probs = [...crankProblems(b), ...runProblems(b).filter((p) => p.severity === 'block')];
    if (!probs.length) return null;
    const fuelTag = v.sys.derived.engine?.engine ? '（需加 [汽油]）' : '';
    const first = probs[0].text.zh;
    if (first.includes('油箱') && first.includes('空')) return `${first}${fuelTag}`;
    return first;
  }

  /** Q held in a seat a third of a second: one gets up and out (auto-opens own door in 3P chase view when stopped) */
  private standUp(dt: number): void {
    if (!this.input.isActionDown('dropExit') || this.isModalBlocked() || this.listV || this.tabAt >= 0) {
      this.standT = 0;
      return;
    }
    this.standT += dt;
    if (this.standT >= STAND_S) {
      this.standT = -Infinity;
      const v = this.seated;
      if (!v) return;
      const chk = this.canExitSeat(v, this.seatAt);
      if (!chk.ok) {
        if (this.viewMode === 'chase' && Math.abs(v.sim.kmh) < 5 && chk.doorId) {
          v.view.setPanelOpen(chk.doorId, true);
          this.sound('door_open', 0.9);
          this.panelOpened(v, chk.doorId, true);
          this.getOut(false, chk.doorId);
          return;
        }
        this.sound('latch', 0.8);
        this.ui.say(chk.why, 3.2);
        return;
      }
      this.getOut(false);
    }
  }

  // ------------------------------------------------------------------ never stranded (docs/V3/plan/finish.md §四.2)

  /** where one last slept: how far along the road (m; NaN: nowhere yet) */
  private sleptAt = NaN;
  /** the clocks of what strands a vehicle (s): lying over, pushed against something (and from where), hung up, in the water; the dark of a tow lifting (−1: none) */
  private readonly stuck = { over: 0, push: 0, pushX: 0, pushZ: 0, hung: 0, wet: 0, fade: -1 };
  private readonly towSt = new SpineSample();
  private readonly towTp = new TerrainPoint();
  private readonly towV = new THREE.Vector3();
  private readonly overBasis = new Float64Array(9);

  /**
   * What strands the vehicle one drives — the one sat in, else the one last driven — and its way out, each frame:
   *  - through the ground, off the world's edge, blown up: back on the road at once;
   *  - on its roof or its side, all but still, five seconds: put on its wheels where it lies — with one in it at once;
   *    without, when one comes within ten metres of it or it is out of sight (not turned over before one's eyes from afar);
   *  - in the water over its axles two seconds; two wheels or more off the ground and all but still five; the
   *    throttle held with the engine pulling and not a metre and a half made in eight: the view goes dark and it is
   *    back on the road where that is nearest (车拖回了路上).
   * Not in the workshop (a car driven against its shut door is not stranded), nor one that is towed or carried.
   */
  private stepStranded(dt: number): void {
    const s = this.stuck;
    if (s.fade >= 0) {
      s.fade += dt;
      const k = (s.fade - 0.5) / 0.6;
      this.ui.setFade(k <= 0 ? 1 : k >= 1 ? 0 : 1 - k);
      if (k >= 1) s.fade = -1;
    }
    const v = this.seated ?? this.focus;
    if (!v || !this.vehicles.includes(v) || this.deadT >= 0 || this.sleepT >= 0 || this.fadeT >= 0 || v.carriedBy || v.view.frame.towed) {
      s.over = s.push = s.hung = s.wet = 0;
      return;
    }
    const sim = v.sim;
    this.ground.sample(sim.px, sim.pz, this.gs);
    if (sim.exploded || !(sim.py === sim.py) || sim.py < this.gs.h - 6) {
      if (!this.towToRoad(v)) this.resetUpright(v);
      return;
    }
    const seated = v === this.seated;
    const b = this.overBasis;
    sim.basis(b);
    // (the body's up against the world's: under cos 70° it lies over)
    const over = b[4] < Math.cos((70 * Math.PI) / 180) && sim.bodyKmh < 4;
    s.over = over ? s.over + dt : 0;
    if (s.over >= 5) {
      const w = this.player.walker;
      if (seated || Math.hypot(sim.px - w.x, sim.pz - w.z) < 10 || !this.inView(sim.px, sim.py, sim.pz)) {
        s.over = 0;
        this.resetUpright(v);
        this.ui.say('车扶正了', 2);
        return;
      }
    }
    if (!this.world || this.place === 'garage') {
      s.push = s.hung = s.wet = 0;
      return;
    }
    // in the water over its axles
    this.world.shape(sim.px, sim.pz, this.towTp);
    const axle = sim.wheels[0].radius + 0.12;
    // (the clocks of these two run back at twice the pace rather than start again: a body rocks on what it hangs on)
    s.wet = this.towTp.wl - this.gs.h > axle && sim.py - sim.spec.cgHeight < this.towTp.wl - axle + 0.3 ? s.wet + dt : Math.max(0, s.wet - 2 * dt);
    // hung up: two wheels or more in the air (a single-track vehicle's wheels are two rays each: all four)
    let off = 0;
    for (const w of sim.wheels) if (!w.contact) off++;
    s.hung = !over && off >= (v.view.frame.balance ? 4 : 2) && sim.bodyKmh < 5 ? s.hung + dt : Math.max(0, s.hung - 2 * dt);
    // pushed against something: the throttle held, the engine pulling, no way made (not held back by its own
    // handbrake or brake: that is the driver's doing, and the cab says so)
    if (seated && this.seatAt === 'driver' && v.sys.running && sim.engaged && sim.throttle > 0.5 && sim.parkBrake <= 0 && sim.brake < 0.2 && sim.handbrake === 0 && !this.scripted) {
      if (s.push === 0 || Math.hypot(sim.px - s.pushX, sim.pz - s.pushZ) > 1.5) {
        s.pushX = sim.px;
        s.pushZ = sim.pz;
        s.push = 0;
      }
      s.push += dt;
    } else s.push = 0;
    if (s.wet >= 2 || s.hung >= 5 || s.push >= 8) this.towToRoad(v);
  }

  /** is a point of the world in the picture now */
  private inView(x: number, y: number, z: number): boolean {
    const o = this.core.origin;
    const cam = this.core.camera;
    // (the camera as it stands now — its matrices are the last picture's otherwise — and the point seen from it:
    // ahead of it, and inside the picture's angles with a little to spare)
    cam.updateMatrixWorld();
    const p = this.towV.set(x - o.x, y - o.y, z - o.z).applyMatrix4(cam.matrixWorldInverse.copy(cam.matrixWorld).invert());
    const ahead = -p.z;
    if (ahead < 0.2) return false;
    const ty = Math.tan((cam.fov * Math.PI) / 360) * 1.08;
    return Math.abs(p.y) < ahead * ty && Math.abs(p.x) < ahead * ty * cam.aspect;
  }

  /**
   * A vehicle put back on the road where that is nearest to it (docs/V3/plan/finish.md §四.2): in its lane, facing
   * the way it was heading along it, at rest; the view dark for a moment, and a line that says so. False where there
   * is no road to put it on (the stand-in workshop).
   */
  towToRoad(v: ModVehicle, said = '车拖回了路上', near?: { x: number; z: number }): boolean {
    const w = this.world;
    if (!w || (this.place === 'garage' && !this.seamless)) return false;
    const sim = v.sim;
    const from = near ?? { x: sim.px, z: sim.pz };
    w.spine.project(from.x, from.z, NaN, this.pr);
    const st = this.towSt;
    w.spine.at(Math.max(2, this.pr.s), st);
    const sn = Math.sin(st.phi);
    const cs = Math.cos(st.phi);
    // (the way it was heading, as near as the road goes: the sim's forward is (cos yaw, −sin yaw))
    const yaw = sim.yaw;
    const dir = Math.cos(yaw) * cs - Math.sin(yaw) * sn >= 0 || !(yaw === yaw) ? 1 : -1;
    const lane = 1.6 * dir;
    const x = st.x - sn * lane;
    const z = st.z + cs * lane;
    w.sample(x, z, this.gs);
    sim.reset(x, this.gs.h + 0.05, z, dir > 0 ? -st.phi : Math.PI - st.phi, this.ground);
    v.sys.bind(sim);
    v.awake = 3;
    if (v === this.seated) {
      this.chaseInit = false;
      this.rig.reset();
      this.shake.reset();
    }
    const s = this.stuck;
    s.over = s.push = s.hung = s.wet = 0;
    if (!this.params.shot) {
      this.ui.setFade(1);
      s.fade = 0;
    }
    if (said) this.ui.say(said, 2.6);
    return true;
  }

  /** the pause menu's two ways out when nothing else is left: the car put on the road by one, and back to where one last slept */
  unstickCar(): void {
    const v = this.seated ?? this.focus ?? this.vehicles.find((x) => !x.view.frame.towed && !this.wrecks?.isWreck(x)) ?? null;
    if (!v) return;
    // (on foot: the road nearest to where one stands — it is the car that is lost, not oneself)
    const w = this.player.walker;
    if (!this.towToRoad(v, '车放回了路上', this.seated ? undefined : { x: w.x, z: w.z })) this.resetUpright(v);
  }

  canBackToBed(): boolean {
    return !!this.world && this.sleptAt === this.sleptAt;
  }

  backToBed(): void {
    if (!this.canBackToBed()) return;
    this.teleport(this.sleptAt, true);
    this.ui.say('回到了上次睡觉的地方', 2.6);
  }

  /** the vehicle whose lamps the dark turned on by themselves (the assist), and how long it has been dark, or light, at the wheel (s) */
  private autoLit: ModVehicle | null = null;
  private darkT = 0;

  /**
   * The headlamps by themselves (the assist 天黑自动开车灯, docs/V3/plan/finish.md §十三: L is no key one has to
   * know): at the wheel with the engine running, two seconds into the dark they come on, dipped; ten seconds into the
   * light again they go out — unless one has switched them oneself meanwhile: put out in the dark they stay out until
   * it has been light, and switched to main beam they are left alone.
   */
  private stepAutoLights(dt: number): void {
    const v = this.seated;
    if (!this.assists.autoLights || !v || this.seatAt === 'pass') {
      this.darkT = 0;
      return;
    }
    const dark = this.env.dark;
    this.darkT = dark === this.darkT > 0 ? this.darkT + (dark ? dt : -dt) : dark ? dt : -dt;
    if (dark && this.darkT > 2 && v.sys.running && v.sys.lights === 'off' && this.autoLit !== v) {
      v.sys.lights = 'low';
      this.autoLit = v;
      this.sound('switch');
    } else if (!dark && this.darkT < -10 && this.autoLit) {
      if (this.autoLit === v && v.sys.lights === 'low') {
        v.sys.lights = 'off';
        this.sound('switch');
      }
      this.autoLit = null;
    }
  }

  // ------------------------------------------------------------------ the developer's parts bin (`)

  private dev: DevPanel | null = null;
  private devGhost: { key: string; group: THREE.Group } | null = null;
  private readonly devRay = new THREE.Raycaster();
  private readonly devNdc = new THREE.Vector2();
  private readonly devNear: Solid[] = [];
  private readonly devPush = new Push();

  /** the parts bin, once it has been opened */
  get devPanel(): DevPanel | null {
    return this.dev;
  }

  /** open or shut the parts bin */
  toggleDev(open = !this.dev?.open): void {
    if (!open && !this.dev) return;
    this.dev ??= new DevPanel(this);
    this.dev.setOpen(open);
  }

  devOpened(open: boolean): void {
    const canvas = this.core.renderer.domElement;
    this.input.lockable = !open;
    if (open) {
      // the mouse let go, for the tiles
      if (document.pointerLockElement === canvas) document.exitPointerLock();
      this.ui.showHelp(false);
      return;
    }
    this.devPreview(null, null);
    // back to the game: the mouse taken again (a key press lets a page do it; else a click will)
    if (!this.params.shot) {
      try {
        void (canvas.requestPointerLock?.() as unknown as Promise<void> | undefined)?.catch?.(() => {});
      } catch {
        /* a click will do */
      }
    }
  }

  devModel(item: DevItem): Promise<THREE.Object3D | null> {
    if (item.kind === 'part') {
      const def = partDef(item.id);
      const tyre = devTyreFor(def);
      return partModel(item.id).then(async (m) => {
        const g = new THREE.Group();
        g.add(cloneModel(m));
        if (tyre && def.rim) g.add(seatTyres(m, await partModel(tyre, item.id), def.rim, partDef(tyre).tire!.sidewall, false));
        return g;
      });
    }
    if (item.kind === 'tool') {
      const kind = item.tool;
      return toolGlb(toolModelId({ kind, tier: item.tier })).then((m) => (m ? cloneModel(m) : toolModel({ uid: 'dev', kind, fuel: item.fuel, tier: item.tier, colour: item.colour })));
    }
    if (item.kind === 'item') {
      const it = newItem(item.id);
      return itemGlb(itemModelOf(it)).then((m) => (m ? cloneModel(m) : itemStandIn(it)));
    }
    const f = frameDef(item.frame);
    return frameModel(item.frame, () => standInFrame(f.body, f.kind)).then((m) => cloneModel(m));
  }

  /** is (x, y, z) inside a wall, a post, a bench's side (not a vehicle: those are met by their meshes) */
  private devInSolid(x: number, y: number, z: number): boolean {
    const near = this.devNear;
    near.length = 0;
    this.player.solids.solidsNear(x, z, 0.02, near);
    for (const s of near) {
      if (s.tag.startsWith('modcar:') || y < s.y0 || y > s.y1) continue;
      if (pushOut(s, x, z, 0.01, this.devPush)) return true;
    }
    return false;
  }

  devPick(clientX: number, clientY: number): DevPoint | null {
    const canvas = this.core.renderer.domElement;
    const r = canvas.getBoundingClientRect();
    if (clientX < r.left || clientX > r.right || clientY < r.top || clientY > r.bottom) return null;
    this.devNdc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.core.camera.updateMatrixWorld();
    this.devRay.setFromCamera(this.devNdc, this.core.camera);
    const o = this.core.origin;
    const ray = this.devRay.ray;
    // a vehicle under it: where the ray first meets its body (a roof, a bed, a bonnet, a seat)
    let far = 40;
    let onCar: DevPoint | null = null;
    for (const v of this.vehicles) {
      v.view.root.updateMatrixWorld(true);
      for (const h of this.devRay.intersectObject(v.view.root, true)) {
        if (h.distance >= far) break;
        if (!h.face || !visibleUp(h.object) || h.object.renderOrder >= 20) continue;
        far = h.distance;
        onCar = { x: h.point.x + o.x, y: h.point.y + o.y, z: h.point.z + o.z };
        break;
      }
    }
    // the floor and what stands on it (a bench, a shelf); a wall stops it short, on the floor before the wall
    const at = (t: number): DevPoint => ({ x: ray.origin.x + ray.direction.x * t + o.x, y: ray.origin.y + ray.direction.y * t + o.y, z: ray.origin.z + ray.direction.z * t + o.z });
    const under = (p: DevPoint): number => this.loose.surfaceAt(p.x, p.z, p.y + 0.15) ?? -Infinity;
    const step = 0.1;
    let prev = at(0);
    for (let t = step; t < far; t += step) {
      const p = at(t);
      if (p.y <= under(p)) {
        // back up to where it went under
        let a = t - step;
        let b = t;
        for (let k = 0; k < 6; k++) {
          const m = (a + b) / 2;
          const q = at(m);
          if (q.y <= under(q)) b = m;
          else a = m;
        }
        const q = at(b);
        return { x: q.x, y: under(q), z: q.z };
      }
      if (this.devInSolid(p.x, p.y, p.z)) return { x: prev.x, y: this.loose.surfaceAt(prev.x, prev.z, prev.y) ?? prev.y, z: prev.z };
      prev = p;
    }
    return onCar;
  }

  /** where a thing goes when its tile is only clicked: a step ahead of one's feet (from a seat: beside the vehicle) */
  private devFeet(ahead: number): DevPoint {
    const v = this.seated;
    if (v) {
      const b = this.basis;
      v.sim.basis(b);
      const side = (v.sim.spec.eye.z < 0 ? -1 : 1) * (v.sim.spec.body.halfWidth + 0.9 + ahead * 0.4);
      const x = v.sim.px + b[6] * side;
      const z = v.sim.pz + b[8] * side;
      return { x, y: this.loose.surfaceAt(x, z, v.sim.py + 1) ?? v.sim.py, z };
    }
    const w = this.player.walker;
    const x = w.x + Math.cos(w.heading) * ahead;
    const z = w.z + Math.sin(w.heading) * ahead;
    return { x, y: this.loose.surfaceAt(x, z, w.y + 1.2) ?? w.y, z };
  }

  devStock(): void {
    const d = { scrap: 100, components: 20 };
    this.stock.scrap += d.scrap;
    this.stock.components += d.components;
    this.stockChanged(d);
  }

  /** the kept game's materials (one kept before there were two: crafting.ts stockOf), what was learnt, what sheet each place had */
  private takeKnown(): void {
    const r = this.restore;
    if (!r) return;
    if (r.stock) Object.assign(this.stock, stockOf(r.stock as Partial<Record<string, number>>));
    for (const id of r.learned ?? []) this.learned.add(id);
    for (const [k, v] of Object.entries(r.sheets ?? {})) this.sheets.set(k, v);
    Object.assign(this.kits, r.kits ?? {});
    this.addedFinds.push(...(r.finds ?? []));
    Object.assign(this.rescue, r.rescue ?? {});
  }

  /** has one this thing (its key: an item's id, `part:` and a part's): in the hands, in or on a vehicle of one's own, inside crates/containers, fitted to one, or lying within twenty metres */
  private hasThing(key: string): boolean {
    const isIt = (h: Held | { item?: ItemInstance | null; part?: PartInstance | null }): boolean => {
      if (!h) return false;
      const item = 'kind' in h ? (h.kind === 'item' ? h.item : null) : (h.item ?? null);
      const part = 'kind' in h ? (h.kind === 'part' ? h.inst : null) : (h.part ?? null);
      if (item) {
        if (item.item === key || !!item.inside?.some((x) => x.item === key)) return true;
        const st = item.state;
        if (st?.kit?.on === key) return true;
        if (st?.burners?.some((b) => b.state?.kit?.on === key)) return true;
        if ((st as { ndCoffee?: { cup?: ItemInstance } } | undefined)?.ndCoffee?.cup?.item === key) return true;
        if ((st as { app?: { vinyl?: ItemInstance } } | undefined)?.app?.vinyl?.item === key) return true;
        const carried = st?.carried as readonly { item?: ItemInstance; part?: PartInstance }[] | undefined;
        if (carried) {
          for (let i = 0; i < carried.length; i++) {
            const c = carried[i];
            if (c && isIt(c)) return true;
          }
        }
        return false;
      }
      return !!part && `part:${part.part}` === key;
    };
    if (this.player.slots.some((h) => isIt(h))) return true;
    const sv = this.seated;
    const w = this.player.walker;
    const px = sv ? sv.sim.px : w.x;
    const pz = sv ? sv.sim.pz : w.z;
    for (const l of this.loose.list) {
      const ownRider = !!l.riding && !this.wrecks?.isWreck(l.riding.on as ModVehicle);
      if ((ownRider || Math.hypot(l.x - px, l.z - pz) < 20) && isIt(l)) return true;
    }
    if (key.startsWith('part:')) for (const v of this.vehicles) for (const inst of Object.values(v.build.parts)) if (inst && `part:${inst.part}` === key) return true;
    return false;
  }

  /** the regions of the world's road from its start, as far as they have been asked for (core/modcar/lookahead.ts) */
  private roadRegions: RoadRegion[] = [];
  private regionsTo(toM: number): readonly RoadRegion[] {
    if (!this.world) return [];
    const have = this.roadRegions.length ? this.roadRegions[this.roadRegions.length - 1].to : 0;
    // (asked for a little further than wanted: not made again for every place)
    if (have < toM) this.roadRegions = regionsAlong(this.world.spine.plan, toM + 40_000);
    return this.roadRegions;
  }

  /** is this thing kept back for now: a piece of a set whose earlier pieces have not been picked up yet (GameContext.withheld; forwards world version so v10-only kits like vinyl never affect v7-v9 worlds) */
  withheld(key: string, version?: number): boolean {
    const ver = version ?? this.worldVer;
    return ver >= 7 && kitHeld(this.kits, key, ver);
  }

  /** what is still wanting of the set a thing in the hands belongs to, for its card (PlayerHost.kitNote) */
  kitNote(h: NonNullable<Held>): string | null {
    const ver = this.worldVer;
    if (ver < 7) return null;
    const key = h.kind === 'item' ? h.item.item : h.kind === 'part' ? `part:${h.inst.part}` : '';
    const at = key ? kitOf(key) : null;
    if (!at || (at.kit.minVersion !== undefined && ver < at.kit.minVersion)) return null;
    // (looked into twice a second: what one has is looked for among everything lying about)
    const kept = this.kitNotes.get(key);
    if (kept && Math.abs(this.time - kept.t) < 0.5) return kept.text;
    const w = kitWanting(key, (k) => this.hasThing(k));
    const name = (k: string): string => (k.startsWith('part:') ? partDef(k.slice(5)).name.zh : hasItem(k) ? itemDef(k).name.zh : k);
    const text = w && w.wanting.length ? `还缺：${w.wanting.map(name).join('、')}` : null;
    this.kitNotes.set(key, { t: this.time, text });
    return text;
  }
  private readonly kitNotes = new Map<string, { t: number; text: string | null }>();

  /**
   * The sets (core/modcar/kits.ts, docs/V3/plan/finish.md §二 3; a world of version 7 on): what comes into the hands
   * for the first time moves its set on — its next step put out ahead (1.5–3 km in v10, 2–5 km in v7–v9) — and a
   * step driven past is put out again. Looked at twice a second.
   */
  private stepKits(dt: number): void {
    const ver = this.worldVer;
    if (ver < 7 || !this.world || !this.places) return;
    this.kitT -= dt;
    if (this.kitT > 0) return;
    this.kitT = 0.5;
    this.checkWhole();
    this.stepRoad();
    const s = this.roadS;
    const world = this.world;
    // (where a step may be put: the places ahead with a box of their own)
    const ahead: PlacesAhead = (from, to) => planPlaces(world, from, to).filter((p) => p.boxes > 0);
    const fresh: PlannedFind[] = [];
    for (const h of this.player.slots) {
      const key = !h ? '' : h.kind === 'item' ? h.item.item : h.kind === 'part' ? `part:${h.inst.part}` : '';
      const it = !h ? null : h.kind === 'item' ? h.item : h.kind === 'part' ? h.inst : null;
      const at = key ? kitOf(key) : null;
      if (!at || !it || this.kitSeen.has(it) || (at.kit.minVersion !== undefined && ver < at.kit.minVersion)) continue;
      this.kitSeen.add(it);
      fresh.push(...kitPicked(this.kits, key, s, this.params.seed, ahead, ver));
    }
    // (a step of things one has other uses for — a battery, a shovel, a bucket — when one has one already: taken at once)
    for (const kit of KITS) {
      if (kit.minVersion !== undefined && ver < kit.minVersion) continue;
      for (let guard = 0; guard < 4; guard++) {
        const k = this.kits[kit.id];
        const step = k && k.got >= 1 ? kit.steps[k.got - 1] : undefined;
        const have = step?.free ? step.things.map(thingKey).find((x) => this.hasThing(x)) : undefined;
        if (!have) break;
        fresh.push(...kitPicked(this.kits, have, s, this.params.seed, ahead, ver));
      }
    }
    // (a step driven past: the place that took it behind missedM, and it not picked up)
    const places = this.places;
    fresh.push(
      ...kitsPassed(
        this.kits,
        s,
        this.params.seed,
        (kit, step) => {
          const entry = `kit:${kit}:${step}`;
          for (let i = this.addedFinds.length - 1; i >= 0; i--) if (this.addedFinds[i].entry === entry) return places.laidAt(this.addedFinds[i]);
          return undefined;
        },
        ahead,
        ver,
      ),
    );
    // (a step put out and taken in the same breath — the battery one had already: its find is not wanted)
    const wanted = fresh.filter((f) => {
      const m = /^kit:(.+):(\d+)$/.exec(f.entry);
      return !m || this.kits[m[1]]?.out?.step === Number(m[2]);
    });
    if (!wanted.length) return;
    this.addedFinds.push(...places.addFinds(wanted));
  }

  /** unified canonical fuel type across all vehicles ('petrol') */
  fuelTypeNow(): FuelType {
    return CANONICAL_FUEL;
  }

  /** baseline supply multiplier */
  supplyScale(): number {
    return DIFFICULTY[this.difficulty].supply;
  }

  /** baseline garden/rain yield multiplier */
  gardenScale(): number {
    return 1;
  }

  /** live 8-dimension needs-based supply factors for places & buried chests */
  supplyFactorsNow(): Stocks | undefined {
    if (this.worldVer < 7 || !this.world) return undefined;
    const d = DIFFICULTY[this.difficulty];
    return supplyFactors(this.stockNow(), { lo: d.needsLo, hi: d.needsHi });
  }

  /** true when a running roadside petrol generator stands within `radius` m of (x, z) */
  generatorOnNear(x: number, z: number, radius = 12): boolean {
    const r2 = radius * radius;
    for (const ws of this.places?.workshops ?? []) {
      if (!ws.gen.on) continue;
      const g = ws.generatorPos;
      const dx = g.x - x;
      const dz = g.z - z;
      if (dx * dx + dz * dz <= r2) return true;
    }
    if (this.workshop?.gen.on) {
      const g = this.workshop.generatorPos;
      const dx = g.x - x;
      const dz = g.z - z;
      if (dx * dx + dz * dz <= r2) return true;
    }
    return false;
  }

  /**
   * What one has of what one lives on (core/modcar/needs.ts 8-dim Stocks): in the hands and the pack, riding in a
   * vehicle of one's own, lying within thirty metres — what is in a box/open crate among them too; unified petrol
   * (tank + cans), sump oil + oilcans, radiator + bottle coolant, all drinks, bottles, water cans & buckets.
   * Counted afresh every two seconds at most.
   */
  stockNow(): Stocks & { tankFrac: number; cansL: number; oilFrac: number; oilCansL: number } {
    if (this.stockKept && Math.abs(this.time - this.stockKept.t) < 2) return this.stockKept.v;
    const v = { food: 0, water: 0, petrol: 0, oil: 0, coolant: 0, tyres: 0, meds: 0, engines: 0, tankFrac: 1, cansL: 0, oilFrac: 1, oilCansL: 0 };
    const portion = (item: string): number => FOOD[item.slice(4)]?.food ?? 0;
    const toolCount = (t: Tool): void => {
      if (t.kind === 'jerrycan' && !t.water) {
        v.cansL += t.litres ?? 0;
      } else if (t.kind === 'jerrycan' && t.water) {
        if (toolCoolantRatio(t) > 1e-4) v.coolant += t.litres ?? 0;
        else v.water += (t.litres ?? 0) * 100;
      } else if (t.kind === 'bottle') {
        if (toolCoolantRatio(t) > 1e-4) v.coolant += t.litres ?? 0;
        else v.water += (t.litres ?? 0) * 100;
      } else if (t.kind === 'oilcan') {
        v.oilCansL += t.litres ?? 0;
      }
    };
    const item = (it: ItemInstance): void => {
      const got = stockOfFound({ item: it.item, n: it.n ?? 1, litres: it.litres, state: it.state }, portion, 1.6, CANONICAL_FUEL);
      const coolantBad = isCoolantContaminated(it);
      for (const k of ['food', 'water', 'oil', 'coolant', 'tyres', 'meds', 'engines'] as const) {
        if (k === 'water' && coolantBad) continue;
        v[k] += got[k] ?? 0;
      }
      for (const x of it.inside ?? []) item(x);
      const carried = it.state?.carried as readonly { item?: ItemInstance; tool?: Tool }[] | undefined;
      if (carried) {
        for (let i = 0; i < carried.length; i++) {
          const ci = carried[i];
          if (ci?.item) item(ci.item);
          else if (ci?.tool) toolCount(ci.tool);
        }
      }
    };
    const thing = (h: { item?: ItemInstance | null; tool?: Tool | null }): void => {
      if (h.item) item(h.item);
      else if (h.tool) toolCount(h.tool);
    };
    for (const h of this.player.slots) if (h) thing(h.kind === 'item' ? { item: h.item } : h.kind === 'tool' ? { tool: h.tool } : {});
    const sv = this.seated;
    const w = this.player.walker;
    const px = sv ? sv.sim.px : w.x;
    const pz = sv ? sv.sim.pz : w.z;
    for (const l of this.loose.list) {
      const ownRider = !!l.riding && !this.wrecks?.isWreck(l.riding.on as ModVehicle);
      if (ownRider || Math.hypot(l.x - px, l.z - pz) < 30) thing(l);
    }
    const car = this.seated ?? this.focus ?? this.vehicles[0];
    const tankL = car?.sys.dash.tankL ?? 0;
    const fuelL = car && tankL > 0 ? car.sys.dash.fuelL : 0;
    v.tankFrac = tankL > 0 ? fuelL / tankL : 1;
    v.petrol = fuelL + v.cansL;
    // Sump oil + spare oilcans for 8-dim needs director & oil rescue
    const engMount = car?.view.frame.mounts.find((m) => m.cat === 'engine');
    const engInst = engMount ? car!.build.parts[engMount.id] : undefined;
    const sumpCap = engInst ? (partDef(engInst.part).engine?.oilL ?? 0) : 0;
    const sumpL = engInst && sumpCap > 0 ? Math.max(0, engInst.fluids.oilL ?? 0) : 0;
    v.oilFrac = sumpCap > 0 ? Math.min(1, sumpL / sumpCap) : 1;
    v.oil += sumpL + v.oilCansL;
    // Radiator actual coolant share (coolantL * coolantMix, never counting plain water as coolant) + spare coolant bottles
    const radMount = car?.view.frame.mounts.find((m) => m.cat === 'radiator');
    const radInst = radMount ? car!.build.parts[radMount.id] : undefined;
    const radCap = radInst ? (partDef(radInst.part).radiator?.coolantL ?? 0) : 0;
    if (radInst && radCap > 0) {
      const radMix = Math.max(0, Math.min(1, radInst.fluids.coolantMix ?? 0));
      v.coolant += Math.max(0, radInst.fluids.coolantL ?? 0) * radMix;
    }
    // 8th dimension ('engines'): with 0 engine kits, cond < 25% triggers boost (0), else midpoint (1 = 1.0x)
    if (v.engines <= 0) {
      const engCond = engInst ? engInst.cond : 1;
      v.engines = engCond < 0.25 ? 0 : 1;
    }
    this.stockKept = { t: this.time, v };
    return v;
  }

  /**
   * Down the road (a world of version 7 on; twice a second): what one is all but out of is at the next place for
   * certain (core/modcar/needs.ts rescueFinds — petrol, food, water, sump oil; v10 12 km cooldown with no 50 km
   * cutoff), plus extreme climate transition tip (28 km in v10, 35 km in v9) and 50 km odometer milestones.
   */
  private stepRoad(): void {
    const s = this.roadS;
    if (this.place !== 'road' || !this.places) return;
    const now = this.stockNow();
    const ver = this.worldVer;
    const isV8 = ver >= 8;
    const isV9 = ver >= 9;
    const isV10 = ver >= 10;
    const presetCd = DIFFICULTY[this.difficulty].rescueCooldownKm;
    // Preserve Infinity (disabled rescue) instead of snapping to default cooldown; only default when undefined/NaN.
    const cooldownKm = presetCd === undefined || Number.isNaN(presetCd) ? (isV10 ? 12 : isV9 ? 20 : 25) : presetCd;
    const fresh = rescueFinds(
      this.rescue,
      s,
      now,
      isV8 ? { v8: true, v9: isV9, v10: isV10, cooldownKm, fuelType: CANONICAL_FUEL } : undefined,
    );
    if (fresh.length) this.addedFinds.push(...this.places.addFinds(fresh));
    const extremeAt = isV10 ? 28_000 : 35_000;
    if (isV9 && s >= extremeAt && !this.done.has('v9:climate35')) {
      this.done.add('v9:climate35');
      this.ui.say('前方进入极端气候带，注意准备防寒/防暑物资', 5);
    }
    const k = Math.floor(s / 50_000);
    if (k >= 1 && !this.done.has(`km:${k * 50}`)) {
      this.done.add(`km:${k * 50}`);
      // (the ones before it too: a game taken up further on says the one it is at, no more)
      for (let j = 1; j < k; j++) this.done.add(`km:${j * 50}`);
      this.ui.say(`第 ${k * 50} 公里`, 4);
    }
  }

  /**
   * The car one started with, whole at last (docs/V3/plan/finish.md §二 2: 装齐那一刻顶上说一句): every part that was down
   * the road is on it, and its one lamp — said once, the moment the last goes on.
   */
  private checkWhole(): void {
    if (!this.rough || this.done.has('whole')) return;
    const v = this.vehicles[0];
    if (!v || v.build.frame !== START_FRAME) return;
    if (!v.build.parts[KEPT_LAMP] || !ROAD_MOUNTS.every((m) => !!v.build.parts[m])) return;
    // (and everything else of it: a part taken off again to make room is still to go back)
    if (missingMounts(v.build).some((m) => m.cat !== 'radio')) return;
    this.done.add('whole');
    this.ui.say(`${v.view.frame.name.zh}装齐了`, 4);
  }

  /** a making learnt from its blueprint, for good (GameContext.learn): true when it is new */
  learn(recipe: string): boolean {
    if (this.learned.has(recipe)) return false;
    recipeDef(recipe);
    this.learned.add(recipe);
    return true;
  }

  /**
   * The sheet a place of the plan has for one who comes to it now (crafting.ts sheetAt: the next not learnt yet, not
   * one in the hands, not one a place just passed has). Nothing left to learn so far: a box of components.
   */
  blueprintAt(slot: string, chapter: number, s: number, want?: string): ScheduledThing {
    /** Recursively check whether an item (or its inside/carried contents) holds the given blueprint ID */
    const itemHasBp = (inst: ItemInstance, bpId: string): boolean => {
      if (inst.item === bpId) return true;
      if (inst.inside) {
        for (let i = 0; i < inst.inside.length; i++) if (itemHasBp(inst.inside[i], bpId)) return true;
      }
      const carried = inst.state?.carried as readonly { item?: ItemInstance }[] | undefined;
      if (carried) {
        for (let i = 0; i < carried.length; i++) {
          const ci = carried[i]?.item;
          if (ci && itemHasBp(ci, bpId)) return true;
        }
      }
      return false;
    };
    const ownsBp = (r: string): boolean => {
      const bpId = blueprintOf(r);
      for (let i = 0; i < this.player.slots.length; i++) {
        const h = this.player.slots[i];
        if (h?.kind === 'item' && itemHasBp(h.item, bpId)) return true;
      }
      const list = this.loose.list;
      for (let i = 0; i < list.length; i++) {
        const l = list[i];
        if (l.item && itemHasBp(l.item, bpId)) return true;
      }
      return false;
    };
    // (a place that has a sheet of its own — the motorcycle rack's, after the motorcycle: that one while it is still to be
    // learnt and not already held/carried, and no other place near has it then; learnt or owned already, the place has the next one as any other)
    const own = want ? recipeOfBlueprint(want) : null;
    if (own && !this.learned.has(own.id) && !ownsBp(own.id)) {
      this.sheets.set(slot, { r: own.id, s });
      return { item: blueprintOf(own.id) };
    }
    const next = sheetAt(slot, own ? chapterAtFor(s / 1000, this.worldVer) : chapter, s, this.learned, this.sheets, ownsBp);
    const fallback = this.worldVer >= 9 && hasItem('crate_parts_s') ? 'crate_parts_s' : 'crate_chem';
    return { item: next ? blueprintOf(next.id) : fallback };
  }

  devSpawn(item: DevItem, at: DevPoint | null): void {
    const yaw = this.player.walker.heading;
    if (item.kind === 'vehicle') {
      const p = at ?? this.devFeet(5);
      const b = stockBuild(item.frame, { fuel: 0.6 });
      if (!item.stock) b.parts = {};
      // facing the way one looks; where another vehicle, a wall or oneself already is, the nearest free place round it
      this.devRoom(this.addVehicle(b, p.x, p.z, -yaw));
      this.ui.say(`放下了：${frameDef(item.frame).name.zh}${item.stock ? '' : '（空车架）'}`, 1.8);
      return;
    }
    const p = at ?? this.devFeet(1.1);
    if (item.kind === 'part') {
      const def = partDef(item.id);
      const inst = newInstance(item.id, { charge: 0.9 });
      const tyre = devTyreFor(def);
      if (tyre) fitSub(inst, 'tire', newInstance(tyre));
      this.loose.addPart(inst, p.x, p.y + 0.3, p.z, yaw);
      this.sound('putdown', def.mass);
      this.ui.say(`放下了：${def.name.zh}`, 1.5);
      return;
    }
    if (item.kind === 'item') {
      const it = newItem(item.id);
      this.loose.addItem(it, p.x, p.y + 0.25, p.z, yaw);
      this.sound('putdown', itemMass(it));
      this.ui.say(`放下了：${itemDef(item.id).name.zh}`, 1.5);
      return;
    }
    const tool = item.tool === 'jerrycan' ? newTool('jerrycan', { fuel: item.fuel ?? 'petrol', litres: item.litres ?? 20 }) : item.tool === 'spray' ? newTool('spray', { tier: item.tier ?? 2, colour: item.colour ?? 13 }) : item.tool === 'scraper' ? newTool('scraper', { tier: item.tier ?? 1 }) : newTool(item.tool);
    this.loose.addTool(tool, p.x, p.y + 0.25, p.z, yaw);
    this.sound('putdown', 3);
  }

  /** a vehicle let go on top of another, in a wall or on oneself: moved to the nearest free place round there */
  private devRoom(v: ModVehicle): void {
    const own = v.solid.update();
    const dx = own.x - v.sim.px;
    const dz = own.z - v.sim.pz;
    const w = this.player.walker;
    const me = { x: 0, z: 0, hx: own.hx + 0.2, hz: own.hz + 0.2, yaw: own.yaw };
    const free = (x: number, z: number): boolean => {
      me.x = x + dx;
      me.z = z + dz;
      if (boxesMeet(me, { x: w.x, z: w.z, hx: 0.45, hz: 0.45, yaw: 0 })) return false;
      const near = this.devNear;
      near.length = 0;
      this.player.solids.solidsNear(me.x, me.z, Math.hypot(me.hx, me.hz), near);
      for (const s of near) {
        // (low things, a kerb or a mat, and what is overhead stay out of it)
        if (s === own || s.y1 - s.y0 < 0.3 || s.y0 > v.sim.py + 1) continue;
        if (boxesMeet(me, s)) return false;
      }
      return true;
    };
    const px = v.sim.px;
    const pz = v.sim.pz;
    for (let r = 0; r <= 9; r += 0.6) {
      const n = r === 0 ? 1 : Math.round(r * 7);
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2;
        const x = px + Math.cos(a) * r;
        const z = pz + Math.sin(a) * r;
        if (!free(x, z)) continue;
        if (r > 0) {
          v.sim.reset(x, this.groundAt(x, z) + 0.05, z, v.sim.yaw, this.ground);
          v.awake = 3;
        }
        return;
      }
    }
  }

  devPreview(item: DevItem | null, at: DevPoint | null): void {
    const key = item ? JSON.stringify(item) : '';
    if ((this.devGhost?.key ?? '') !== key) {
      this.devGhost?.group.removeFromParent();
      this.devGhost = null;
      if (item) {
        const group = new THREE.Group();
        group.name = 'ghost:dev';
        group.visible = false;
        this.core.scene.add(group);
        const g = { key, group };
        this.devGhost = g;
        void this.devModel(item).then((obj) => {
          if (this.devGhost !== g || !obj) return;
          // as it will lie: a wheel on its side
          const def = item.kind === 'part' ? partDef(item.id) : null;
          if (def && (def.cat === 'rim' || def.cat === 'tire')) {
            obj.rotation.x = Math.PI / 2;
            obj.position.y = (def.rim?.width ?? def.tire?.width ?? 0.15) / 2;
          }
          applyGhost(obj, 'empty', true);
          group.add(obj);
        });
      }
    }
    const g = this.devGhost;
    if (!g) return;
    g.group.visible = !!at;
    if (at) {
      this.core.place(g.group, at.x, at.y, at.z);
      g.group.rotation.set(0, -this.player.walker.heading, 0);
    }
  }

  devClear(): void {
    const n = this.loose.list.length;
    for (const l of [...this.loose.list]) this.loose.remove(l);
    this.ui.say(n ? `清掉了 ${n} 件。` : '地上本来就没有东西。', 2);
  }

  /** the vehicle the handling lab measures (devLab.ts): the one sat in, else the one in focus, else the nearest within 12 m */
  devLabVehicle(): { build: Build; name: string } | null {
    let v = this.seated ?? this.focus;
    if (!v) {
      const w = this.player.walker;
      let best = 12;
      for (const o of this.vehicles) {
        const d = Math.hypot(o.sim.px - w.x, o.sim.pz - w.z);
        if (d < best) {
          best = d;
          v = o;
        }
      }
    }
    return v ? { build: v.build, name: frameDef(v.build.frame).name.zh } : null;
  }

  devRepair(): void {
    for (const v of this.vehicles) {
      const b = v.build;
      b.cond = 1;
      b.dirt = 0;
      b.rust = 0;
      for (const { inst } of allInstances(b)) {
        const fresh = newInstance(inst.part, { charge: 1, fuelL: 1e6, fuelType: CANONICAL_FUEL });
        if (partDef(inst.part).radiator) fresh.fluids.coolantMix = 1;
        inst.cond = 1;
        inst.dirt = 0;
        inst.rust = 0;
        inst.flat = false;
        inst.fluids = fresh.fluids;
        if (fresh.tread !== undefined) inst.tread = fresh.tread;
      }
      v.changed();
    }
    this.ui.say('所有车都修好了：汽油、机油、冷却液、电瓶都加满了。', 2.5);
  }

  async devNewGame(resetDials: boolean): Promise<void> {
    this.ui.say('正在清空存档，回车库从头开始…', 8);
    if (resetDials && this.tune.changed().length) {
      // (the moved dials kept on the dev server first, loop/dev-tune-before-restart.json, so that none is lost)
      const { text, json } = this.tune.export(this.devTools.context());
      await Promise.race([this.devTools.saveTune(text, json, 'dev-tune-before-restart'), new Promise((r) => setTimeout(r, 1500))]);
      this.tune.resetAll();
    }
    this.newGame();
  }

  // ------------------------------------------------------------------ input

  /**
   * A mouse button down on the view (0 the left, 2 the right; the pointer locked): what it does where one is and with
   * what is in the hands. The harness's presses come this way too (entry.ts rt.press, holdFor …), so that a walkthrough
   * does what the player's hand does.
   */
  mouseDown(button: number): void {
    // (the bench's blows: a click anywhere on the view strikes the next one)
    if (this.benchWs?.crafting && button === 0 && !this.menu.isOpen) {
      this.benchWs.strike();
      return;
    }
    if (this.menu.isOpen || !!this.death?.open || this.deadT >= 0) return;
    this.audio.start();
    if (button === 0) this.leftButton = true;
    // (a page of the Tab screen: the left button is its own, the right one shuts it — every page the same way: docs/V3/plan/finish.md §十三)
    if (this.tabAt >= 0) {
      if (button === 0) this.tabPages[this.tabAt]?.press?.();
      else if (button === 2) this.closeTab();
      return;
    }
    if (this.listV) {
      if (button === 0) this.takeFromList();
      else if (button === 2) this.closeCargoList();
      return;
    }
    if (this.seated) {
      // (the right button held in a seat is sleep's — stepSleep, as on 11-24; it was never told the button, so only the
      // scripts, which set it, could sleep there)
      if (button === 2) this.rightButton = true;
      if (button === 0 && this.cockpit.aimedSeat && this.viewMode === 'cockpit') this.moveOver();
      else if (button === 0 && this.cockpit.aimedAft) this.goAft();
      else this.cockpit.press(this.seated, button === 2);
      return;
    }
    if (button === 0) this.player.press('mouse');
    if (button === 2) this.rightButton = true;
  }

  /** …and up again (wherever the pointer is) */
  mouseUp(button: number): void {
    if (this.seated && button === 0) this.cockpit.release(this.seated);
    if (button === 0) this.player.release('mouse');
    if (button === 0) this.leftButton = false;
    if (button === 2) this.rightButton = false;
  }

  private bindInput(canvas: HTMLCanvasElement): void {
    canvas.addEventListener('mousedown', (e) => {
      // (the bench's blows: a click anywhere on the view strikes the next one, the pointer locked or not)
      if (!(this.benchWs?.crafting && e.button === 0) && !this.input.locked) return;
      this.mouseDown(e.button);
    });
    // scrubbing: the mouse moves the tool over the surface (the view holds still)
    document.addEventListener('mousemove', (e) => {
      if (this.player.scrub && this.input.locked) this.player.scrubMove(e.movementX, e.movementY);
      // (the thing in the hands has the view — a rod with a fish on: kernel/heldUse.ts look() — the mouse pulls it over)
      else if (this.heldLookNow && this.input.locked) this.player.heldPointer(e.movementX);
    });
    window.addEventListener('mouseup', (e) => this.mouseUp(e.button));
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    // the parts bin open (the mouse free): a drag on the view turns it (either button: a trackpad has only the one)
    let turning = -1;
    canvas.addEventListener('pointerdown', (e) => {
      if (!this.dev?.open || (e.button !== 0 && e.button !== 2)) return;
      turning = e.pointerId;
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerId === turning) this.input.turn(e.movementX, e.movementY, 0.0045);
    });
    const stopTurning = (e: PointerEvent): void => {
      if (e.pointerId === turning) turning = -1;
    };
    canvas.addEventListener('pointerup', stopTurning);
    canvas.addEventListener('pointercancel', stopTurning);
    canvas.addEventListener('wheel', (e) => {
      if (this.isModalBlocked()) return;
      if (e.deltaY === 0) return;
      if (this.tabAt >= 0) this.tabPages[this.tabAt]?.wheel?.(e.deltaY > 0 ? 1 : -1);
      else if (this.listV) this.moveListSel(e.deltaY > 0 ? 1 : -1);
      else if (this.seated) {
        if (this.cockpit.wheel(this.seated, e.deltaY)) return;
        const prevSel = this.player.sel;
        this.player.selectWheel(e.deltaY);
        if (this.player.sel !== prevSel) {
          uiAudio.unlock();
          playUiSfx('ui_hover_recipe', 0.72);
        }
      } else {
        const prevSel = this.player.sel;
        this.player.wheel(e.deltaY);
        if (this.player.sel !== prevSel) {
          uiAudio.unlock();
          playUiSfx('ui_hover_recipe', 0.72);
        }
      }
    });
    window.addEventListener('keydown', () => this.audio.start(), { once: true });
    // the key card: at the very first start until the first click (docs/V3/plan/prompts.md 定案 4), and on F1 any time
    let seen = true;
    try {
      seen = localStorage.getItem('modcar.helpSeen') === '1';
      localStorage.setItem('modcar.helpSeen', '1');
    } catch {
      /* none */
    }
    this.helpDue = !this.params.shot && !seen;
    // Capture-phase unified modal & Escape guard:
    // Priority: workbench -> F1 help -> F2 assists -> TAB/list -> dev panel -> unlocked pause menu.
    // Prevents pointerlockchange from opening pause menu when ESC closes any secondary modal,
    // and guarantees first-screen F1 help always responds to ESC even before pointer lock.
    window.addEventListener(
      'keydown',
      (e) => {
        if (isTextInputTarget(e.target) || hasSystemModifier(e)) return;
        if (this.menu.isOpen) return;
        const kb = getActiveKeybinds();
        if (this.anyBenchOpen) {
          if (e.repeat) {
            if (e.code === 'Escape' || kb.matches(e.code, 'useSecondary') || kb.matches(e.code, 'inventoryTab')) {
              e.preventDefault();
              e.stopImmediatePropagation();
            }
            return;
          }
          const handled = this.portableBench?.open ? this.portableBench.key(e.code) : !!this.benchWs?.key(e.code);
          if (handled) {
            e.preventDefault();
            e.stopImmediatePropagation();
          }
          return;
        }
        if (e.code === 'Escape' && !e.repeat) {
          if (this.ui.helpShown) {
            this.escModalGuardUntil = performance.now() + 340;
            this.ui.showHelp(false);
            e.preventDefault();
            e.stopImmediatePropagation();
            return;
          }
          if (this.ui.assistsShown) {
            this.escModalGuardUntil = performance.now() + 340;
            this.toggleAssistsModal(false);
            e.preventDefault();
            e.stopImmediatePropagation();
            return;
          }
          if (this.listV || this.tabAt >= 0) {
            this.escModalGuardUntil = performance.now() + 340;
            this.closeTab();
            e.preventDefault();
            e.stopImmediatePropagation();
            return;
          }
          if (this.dev?.open) {
            this.escModalGuardUntil = performance.now() + 340;
            this.toggleDev(false);
            e.preventDefault();
            e.stopImmediatePropagation();
            return;
          }
          if (!this.params.shot && this.played && this.input.lockable && !this.input.locked && this.deadT < 0) {
            this.openMenu('pause');
            e.preventDefault();
            e.stopImmediatePropagation();
          }
        }
      },
      true,
    );
    window.addEventListener('keydown', (e) => {
      if (isTextInputTarget(e.target) || hasSystemModifier(e)) return;
      const kb = getActiveKeybinds();
      // at the bench: its list and its blows have the keys (fallback if dispatched directly)
      if (this.anyBenchOpen && !this.menu.isOpen && !e.repeat) {
        const handled = this.portableBench?.open ? this.portableBench.key(e.code) : !!this.benchWs?.key(e.code);
        if (handled) {
          e.preventDefault();
          return;
        }
      }
      // the key left of 1 (` on a US keyboard; § on a Mac's international one): the developer's parts bin — where
      // the developer's keys are (DEV_KEYS: not in a build made to be played, unless its address asks)
      if (DEV_KEYS && !this.menu.isOpen && (e.code === 'Backquote' || e.code === 'IntlBackslash' || e.key === '`' || e.key === '§')) {
        e.preventDefault();
        if (!e.repeat) this.toggleDev();
        return;
      }
      if (this.listV && !this.isModalBlocked() && (kb.matches(e.code, 'moveForward') || e.code === 'ArrowUp' || kb.matches(e.code, 'moveBack') || e.code === 'ArrowDown')) {
        this.moveListSel(kb.matches(e.code, 'moveForward') || e.code === 'ArrowUp' ? -1 : 1);
        return;
      }
      // (the two lists beside a vehicle: A the hands', D the vehicle's; pure equip screen stays on equip)
      if (this.listV && !this.isModalBlocked() && (kb.matches(e.code, 'moveLeft') || e.code === 'ArrowLeft' || kb.matches(e.code, 'moveRight') || e.code === 'ArrowRight')) {
        if (this.listV === 'self') return;
        const right = kb.matches(e.code, 'moveRight') || e.code === 'ArrowRight';
        if (right && !e.repeat && (!this.pairedList || this.listSide === 1) && this.tabPages.length) this.turnTab(1);
        else this.switchListSide(right ? 1 : 0);
        return;
      }
      // (a list that takes things in: Q puts the thing in the hands into it)
      if (this.listV && !this.isModalBlocked() && kb.matches(e.code, 'dropExit') && !e.repeat) {
        this.putIntoList();
        return;
      }
      if (e.key === 'Escape' && !this.menu.isOpen && (this.listV || this.tabAt >= 0)) {
        this.closeTab();
        return;
      }
      if (e.key === 'Escape' && !this.menu.isOpen && this.dev?.open) {
        this.toggleDev(false);
        return;
      }
      if (kb.matches(e.code, 'helpToggle')) {
        if (this.isModalBlocked()) return;
        e.preventDefault();
        if (this.seated) this.driveHintsOn = !this.driveHintsOn;
        else this.toggleHelpModal();
        return;
      }
      if (kb.matches(e.code, 'assistsToggle')) {
        if (this.isModalBlocked()) return;
        e.preventDefault();
        this.toggleAssistsModal();
        return;
      }
      if (kb.matches(e.code, 'headlamp') && !e.repeat) {
        if (this.isModalBlocked() || this.listV || this.tabAt >= 0 || this.deadT >= 0) return;
        e.preventDefault();
        this.toggleHeadlamp();
        return;
      }
      if (DEV_KEYS && !this.menu.isOpen && e.code === 'F9') {
        e.preventDefault();
        this.askNewGame();
        return;
      }
      // the number keys put the hotbar's slots in the hands (unless rebound to a custom action)
      const slotKey = /^Digit([1-8])$/.exec(e.code);
      if (
        slotKey &&
        !kb.isBoundCode(e.code) &&
        !this.ui.assistsShown &&
        !this.listV &&
        this.tabAt < 0 &&
        !this.isModalBlocked()
      ) {
        const prevSel = this.player.sel;
        this.player.select(Number(slotKey[1]) - 1);
        if (this.player.sel !== prevSel) playUiSfx('ui_hover_recipe', 0.72);
        return;
      }
      // the assists card open: the number keys switch them
      const n = ASSIST_KEYS.indexOf(e.code);
      if (n >= 0 && this.ui.assistsShown && !this.isModalBlocked()) {
        this.toggleAssistAt(n);
      }
    });
    document.addEventListener('pointerlockchange', () => {
      if (document.pointerLockElement === canvas) {
        this.ui.showHelp(false);
        this.ui.showAssists(null);
      }
      // (let go in play — Esc, or the window left: the pause; the bench, the panel, the Tab screens, secondary modals, and the death card let it go themselves)
      else if (
        !this.params.shot &&
        this.played &&
        this.input.lockable &&
        performance.now() >= this.escModalGuardUntil &&
        !this.menu.isOpen &&
        !this.dev?.open &&
        !this.anyBenchOpen &&
        !this.ui.assistsShown &&
        !this.listV &&
        this.tabAt < 0 &&
        this.deadT < 0
      ) {
        this.openMenu('pause');
      }
    });
    window.addEventListener('blur', () => this.clearHeldInputs());
    window.addEventListener('blur', () => this.syncBlurMute());
    window.addEventListener('focus', () => this.syncBlurMute());
    // unconditionally clear held keys/timers when hidden; also keep the save when persistence is enabled
    document.addEventListener('visibilitychange', () => {
      this.syncBlurMute();
      if (document.hidden) {
        this.clearHeldInputs();
        if (this.params.keep) this.save();
      }
    });
    if (this.params.keep) {
      window.addEventListener('pagehide', () => this.save());
    }
    this.input.onAction((a) => {
      if (this.isModalBlocked()) return;
      this.hud.dismissHint();
      if (a === 'pack') {
        // (Tab: the Tab screen — a page of it open: shut)
        if (this.tabAt >= 0) this.closeTab();
        else this.toggleCargoList();
        return;
      }
      // Block gameplay & seated vehicle action shortcuts while Tab cargo/car/equip list is open
      if (this.listV || this.tabAt >= 0) return;
      // Q on foot: tap = soft toss (4 m/s), hold = charge throw (4 -> 14 m/s); in placement mode = 90 deg left
      if (a === 'drop') {
        if (this.seated) return;
        const p = this.player.placer;
        if (p?.placing) p.turnStep(-1);
        else if (!this.player.heldDrop() && this.player.held) this.qHoldT = 0;
        return;
      }
      // R: placing — what is in the hands held out to be put down just so, or taken back
      if (a === 'place') {
        if (this.seated) return;
        const p = this.player.placer;
        if (p && (p.placing || this.player.held)) p.toggle();
        return;
      }
      // E: only while placing — a quarter round to the right, onto the grid (docs/V3/plan/prompts.md §四)
      if (a === 'turnRight') {
        if (this.player.placer?.placing) this.player.placer.turnStep(1);
        return;
      }
      if (a === 'crouch') {
        // (C crouches and stands again on foot in toggle mode; hold mode polls key state in step())
        if (!this.seated && this.settings.crouchMode === 'toggle') this.crouch = !this.crouch;
        return;
      }
      if (a === 'camera') {
        // (V, the view: in a seat the cab or behind the car; on foot her eyes or behind her)
        if (this.seated) {
          this.viewMode = this.viewMode === 'cockpit' ? 'chase' : 'cockpit';
          if (this.viewMode === 'chase') this.chaseInit = false;
        } else this.her.thirdPerson = !this.her.thirdPerson;
        return;
      }
      // (the numbers line: one of the developer's keys — DEV_KEYS)
      if (a === 'hud' && DEV_KEYS) this.hud.toggle();
      if (a === 'cabinLight') {
        if (!this.seated || this.seatAt !== 'driver') return;
        const cv = this.seated;
        cv.domeOn = !cv.domeOn;
        this.sound('switch');
        const hasPower = cv.sys.canLightDome(this.powerEnvOf(cv));
        if (cv.domeOn && !hasPower) this.player.flashWhy('没电了');
        return;
      }
      const v = this.seated;
      if (!v || this.seatAt === 'pass') return;
      if (a === 'key') {
        if (v.sys.running) {
          this.autoCrank = false;
          v.sys.stop('');
        } else if (v.sys.cranking) {
          this.autoCrank = false;
          v.sys.crank(false);
        } else if (!this.blockedStart(v)) {
          const failWhy = this.startFailureHint(v);
          this.autoCrank = true;
          v.sys.crank(true);
          if (failWhy) {
            this.ui.say(`无法点火：${failWhy}`, 3.2);
            this.driveHintCd = 3.2;
          }
        }
        this.sound('key');
      } else if (a === 'lights') {
        v.sys.cycleLights();
        this.sound('switch');
        if (v.sys.lights !== 'off' && !v.sys.lightsOn) {
          this.player.flashWhy(
            !v.sys.hasPart('headlight')
              ? '没有车灯'
              : !v.sys.running && (v.sys.dash.battery ?? 0) > 0.02
                ? '20% 打火保护（请启引擎开灯）'
                : '没电了',
          );
        }
      } else if (a === 'wipers') {
        if (!v.view.wipers.length) {
          this.player.flashWhy('没有雨刷');
        } else {
          if (this.manualWiper === 'auto') this.manualWiper = this.env.wipePeriod > 0 ? 'fast' : 'slow';
          else this.manualWiper = this.manualWiper === 'off' ? 'slow' : this.manualWiper === 'slow' ? 'fast' : 'off';
          this.sound('switch');
          if (this.manualWiper !== 'off' && (v.sys.dash.battery ?? 0) <= 0.02) this.player.flashWhy('没电了');
        }
      } else if (a === 'horn') v.sys.setHorn(true);
    });
    this.input.onRelease((a) => {
      const v = this.seated;
      if (!v) return;
      if (a === 'horn') v.sys.setHorn(false);
      else if (a === 'key' && !this.autoCrank) v.sys.crank(false);
    });
  }

  /** the item cards shown or hidden (I), kept for next time */
  private toggleCards(): void {
    this.player.cardsOn = !this.player.cardsOn;
    try {
      localStorage.setItem('modcar.ui.cards', this.player.cardsOn ? '1' : '0');
    } catch {
      /* kept for this page */
    }
  }

  /** what the gamepad's buttons do in the game (pad.ts): what the mouse buttons and the keys do */
  private padHost(): PadHost {
    if (this.padHostObj) return this.padHostObj;
    const g = this;
    const wake = (): boolean => {
      g.ui.showHelp(false);
      g.hud.dismissHint();
      g.audio.start();
      return g.deadT < 0;
    };
    this.padHostObj = {
      seated: () => !!g.seated,
      listing: () => !!g.listV,
      benchOpen: () => !!g.benchWs?.open,
      bench: (code) => !!g.benchWs?.key(code),
      primary: (down) => {
        g.leftDown = down;
        if (!down) {
          if (g.seated) g.cockpit.release(g.seated);
          g.player.release('mouse');
          return;
        }
        if (!wake()) return;
        if (g.tabAt >= 0) g.tabPages[g.tabAt]?.press?.();
        else if (g.listV) g.takeFromList();
        else if (g.seated) g.cockpit.press(g.seated, false);
        else g.player.press('mouse');
      },
      use: (down) => {
        if (!down) {
          if (!g.seated) g.player.release();
          return;
        }
        if (!wake()) return;
        if (g.listV) g.takeFromList();
        else if (g.tabAt >= 0) g.tabPages[g.tabAt]?.press?.();
        // (the mark on the other front seat: over to it; else out)
        else if (g.seated) {
          if (g.cockpit.aimedSeat && g.viewMode === 'cockpit') g.moveOver();
          else if (g.cockpit.aimedAft) g.goAft();
          else g.getOut(false);
        }
        else g.player.press();
      },
      pack: () => {
        if (!wake()) return;
        if (g.tabAt >= 0) g.closeTab();
        else g.toggleCargoList();
      },
      hotbar: (step) => (g.seated ? g.player.selectWheel(step) : g.player.wheel(step * 100)),
      listMove: (step) => g.moveListSel(step),
      listClose: () => g.closeTab(),
      cards: () => g.toggleCards(),
      help: () => g.toggleHelpModal(),
      highlight: () => {
        g.grimeShowT = 2.4;
        g.sound('highlight_ping', 0.7);
      },
      camera: () => {
        if (!g.seated) g.crouch = !g.crouch;
        else {
          g.viewMode = g.viewMode === 'cockpit' ? 'chase' : 'cockpit';
          if (g.viewMode === 'chase') g.chaseInit = false;
        }
      },
      horn: (down) => {
        if (!down || wake()) g.seated?.sys.setHorn(down);
      },
      hazard: () => {
        const v = g.seated;
        if (!v) return;
        v.view.hazard = !v.view.hazard;
        g.sound('switch');
      },
      upright: () => {
        if (g.seated) g.resetUpright(g.seated);
      },
      connected: (name) => {
        if (name) g.ui.say('手柄已连接', 2.5);
      },
    };
    return this.padHostObj;
  }

  private assistItems(): { label: string; on: boolean }[] {
    const en = this.settings.lang === 'en';
    return ASSIST_LABELS.map(([k, label]) => ({ label: en ? ASSIST_LABELS_EN[k] : label, on: this.assists[k] }));
  }

  /** the assists into the vehicles and the player, every step */
  private applyAssists(): void {
    const a = this.assists;
    // (the proving ground's robot never wants the brake to become reverse: it holds the brake at walking pace)
    const robot = this.provingRun?.pilot ? this.seated : null;
    for (const v of this.vehicles) {
      v.sim.autoRelease = a.autoRelease;
      v.sim.abs = a.abs;
      v.sim.esc = a.esc;
      v.assistHold = a.autoHold;
      v.sys.assistReverse = a.autoReverse && v !== robot;
    }
    this.player.showGhostsOn = a.ghosts;
    this.player.showCardOn = a.compare;
  }

  // ------------------------------------------------------------------ getting in and out

  /** B10: true when `v` is an unclaimed roadside wreck (may be boarded & claimed once essential parts are installed) */
  isWreck(v: ModVehicle): boolean {
    return !!this.wrecks?.isWreck(v);
  }

  /** B4: tactile held-view animation callback driven during the 0.4 s tyre/wheel swap hold */
  onTyreSwapWork(active: boolean, progress: number): void {
    this.heldThing.setKitWork(active, progress, 'tire');
  }

  /** D5: before picking up an open container (plastic crate / cardboard box), absorb loose items resting inside its cavity */
  beforeTakeLoose(l: Loose): boolean {
    const store = this.systems.get<NdStore>('nd-store');
    return store ? store.absorbLoose(l) : true;
  }

  /** CockpitHost: pick up a reachable small loose item inside the cab into the player's hands */
  takeLoose(l: Loose): boolean {
    return this.player.takeLoose(l);
  }

  /** true when a vehicle has a mounted radio with a physical tape loaded and non-zero volume */
  private radioCanPlay(v: ModVehicle): boolean {
    for (const m of v.view.frame.mounts) {
      if (m.cat !== 'radio') continue;
      const inst = v.build.parts[m.id];
      if (inst?.tape && (Number.isFinite(inst.vol) ? inst.vol! : DECK.start) > 0) return true;
    }
    return false;
  }

  /** Immediately settle & lock any in-flight/unsettled loose items inside cargo zones of `v` (zero alloc in steady state). */
  solidifyVehicleCargo(v: ModVehicle, allowClosed = true): void {
    if (v.carriedBy) return;
    const list = this.loose.list;
    const reach = v.sim.spec.body.halfLength + Math.abs(v.sim.spec.body.centerX) + 1.5;
    let captured = false;
    for (let i = 0; i < list.length; i++) {
      const l = list[i];
      // Skip shut items, items riding another vehicle, and already-settled items (riding v OR resting on world ground/shelves)
      if (l.shut || (l.riding && l.riding.on !== v) || (!l.fly && l.resting)) continue;
      if (Math.abs(l.x - v.sim.px) > reach || Math.abs(l.z - v.sim.pz) > reach) continue;
      const box = this.loose.snugBoxOf(l);
      const minY = box ? box.minY : 0;
      const bottomY = l.y + minY;
      const zone = v.anyCargoZoneAt(l.x, bottomY + 0.05, l.z, 0.08, allowClosed);
      if (!zone) continue;
      const floorY = v.cargoZoneFloorAt(l.x, l.z, zone);
      // Never vacuum rolling/bouncing items sitting under the vehicle's floorpan/axle
      if (bottomY < floorY - 0.06) continue;
      const hx = box ? (box.maxX - box.minX) * 0.5 : l.radius * 0.5;
      const hz = box ? (box.maxZ - box.minZ) * 0.5 : l.radius * 0.5;
      v.clampToCargoZone(l.x, Math.max(bottomY, floorY) + 0.02, l.z, zone, hx, hz, this.solidClamp);
      l.x = this.solidClamp.x;
      l.z = this.solidClamp.z;
      const clampedFloorY = v.cargoZoneFloorAt(l.x, l.z, zone);
      const surfY = v.surfaceAt(l.x, l.z, Math.max(bottomY + 0.08, clampedFloorY + 0.25));
      let landY = surfY !== null && surfY >= clampedFloorY - 0.05 ? surfY : clampedFloorY;
      for (let j = 0; j < list.length; j++) {
        const o = list[j];
        if (o === l || o.shut || !o.resting || o.fly || o.riding?.on !== v) continue;
        const dx = l.x - o.x;
        const dz = l.z - o.z;
        const r = Math.max(0.06, o.radius * 0.75);
        if (dx * dx + dz * dz <= r * r) {
          const ob = this.loose.snugBoxOf(o);
          const topY = o.y + (ob ? ob.maxY : o.mid * 2);
          if (topY > landY && topY <= bottomY + 0.12) landY = topY;
        }
      }
      l.y = landY + REST_GAP - minY;
      l.fly = null;
      l.vy = 0;
      l.resting = true;
      l.stow = zone.id;
      this.loose.ride(l, v);
      captured = true;
    }
    if (captured) this.cargo.weigh(v);
  }

  /** Whether the player may voluntarily exit `seatAt` of `v` (mandatory open exit door unless motorcycle, overturned, or doorless). */
  canExitSeat(v: ModVehicle, seatAt: FrontSeat): { ok: boolean; why: string; doorId?: string } {
    if (v.view.frame.balance) return { ok: true, why: '' };
    v.sim.basis(this.basis);
    if (this.basis[4] < 0.35) return { ok: true, why: '' };
    const sideSuffix = seatAt === 'pass' ? 'FR' : 'FL';
    let hasOwnSideMount = false;
    let ownSideInstalled = false;
    let hasDoor = false;
    let firstClosed: string | undefined;
    const mounts = v.view.frame.mounts;
    for (let i = 0; i < mounts.length; i++) {
      const m = mounts[i];
      if (m.cat !== 'door' || !ownDoor(m.id, seatAt)) continue;
      const isSideDoor = m.id.endsWith(sideSuffix);
      if (isSideDoor) hasOwnSideMount = true;
      if (!v.build.parts[m.id] || !v.view.hasPanel(m.id)) continue;
      if (isSideDoor) ownSideInstalled = true;
      hasDoor = true;
      if (v.view.panelOpen(m.id) >= 0.45) return { ok: true, why: '', doorId: m.id };
      if (!firstClosed) firstClosed = m.id;
    }
    // Missing side door (e.g. door_FL removed on an RV/sedan) leaves an open doorway directly beside the seat
    if (hasOwnSideMount && !ownSideInstalled) return { ok: true, why: '' };
    if (!hasDoor) return { ok: true, why: '' };
    return {
      ok: false,
      why: this.viewMode === 'chase' ? '先按 V 切回驾驶室并打开车门' : '先打开车门再下车',
      doorId: firstClosed,
    };
  }

  /** Place walker cleanly beside an open exit door using maxY ceiling (never teleports onto the roof). */
  private placeExitWalker(v: ModVehicle, seatAt: FrontSeat, openDoorId?: string): number {
    const b = this.basis;
    v.sim.basis(b);
    const e = this.eyeOf(v, seatAt);
    let side = e.z < 0 ? -1 : 1;
    let baseLx = e.x - 0.2;
    if (openDoorId) {
      const dm = v.view.frame.mounts.find((m) => m.id === openDoorId);
      if (dm && Math.abs(dm.pos.z) > 0.1) {
        side = dm.pos.z < 0 ? -1 : 1;
        baseLx = dm.pos.x;
      }
    }
    const out = v.sim.spec.body.halfWidth + 0.58;
    const maxY = v.sim.py + 0.65;
    const heading = Math.atan2(b[2], b[0]);
    const tries: readonly [number, number][] = [
      [baseLx, side * out],
      [baseLx + 0.55, side * (out + 0.12)],
      [baseLx - 0.65, side * (out + 0.12)],
      [baseLx, side * (out + 0.45)],
      [baseLx - 0.5, side * (out + 0.55)],
      [baseLx, -side * out],
      [baseLx, -side * (out + 0.45)],
      [v.view.frame.body.rear - 0.85, 0],
    ];
    let placed = false;
    for (let i = 0; i < tries.length; i++) {
      const lx = tries[i][0];
      const lz = tries[i][1];
      const wx = v.sim.px + b[0] * lx + b[6] * lz;
      const wz = v.sim.pz + b[2] * lx + b[8] * lz;
      if (this.player.walker.place(wx, wz, heading, 0.8, maxY)) {
        placed = true;
        break;
      }
    }
    if (!placed) {
      const wx = v.sim.px + b[0] * baseLx + b[6] * (side * out);
      const wz = v.sim.pz + b[2] * baseLx + b[8] * (side * out);
      this.player.walker.place(wx, wz, heading, 2.2, maxY);
    }
    return heading;
  }

  /** Per-frame fail-safe auto-healing stale seated/aside/onRoof/freeLook desync states (zero alloc). */
  private reconcileSeatState(): void {
    const v = this.seated;
    if (v) {
      this.seatedFrames++;
      const seat = seatMount(v, this.seatAt);
      if (!this.vehicles.includes(v) || !seat || !v.build.parts[seat.id]) {
        this.getOut(true);
      }
      return;
    }
    this.seatedFrames = 0;
    if (this.input && !this.input.freeLook && !this.menu?.isOpen) this.input.freeLook = true;
    if (
      this.player?.aside &&
      !this.player.placer?.placing &&
      !this.player.scrub &&
      !this.anyBenchOpen &&
      !this.listV &&
      this.tabAt < 0 &&
      !this.menu?.isOpen
    ) {
      this.player.aside = false;
    }
    const roofV = this.player?.onRoof;
    if (roofV && (!this.vehicles.includes(roofV) || this.player.walker.y < roofV.sim.py + 0.85)) {
      this.player.onRoof = null;
    }
  }

  enter(v: ModVehicle, at: FrontSeat = 'driver'): void {
    const seat = seatMount(v, at);
    if (!seat || !v.build.parts[seat.id]) {
      this.player.flashWhy('没有座椅');
      return;
    }
    // B10: any roadside wreck is drivable once all essential parts are installed (no legacy partsOnly block)
    if (this.isWreck(v)) {
      const missing = missingEssentialParts(v.build, this.ui.lang);
      if (missing.length > 0) {
        this.player.flashWhy(formatMissingParts(missing, this.ui.lang, 3));
        return;
      }
    }
    // (a motorcycle on another's rack is carried, not ridden: v3/moto-rack)
    if (v.carriedBy) {
      this.player.flashWhy('先从车架上卸下来');
      return;
    }
    this.lastBenchWs = null;
    this.benchB = 0;
    if (this.player.placer?.placing) this.player.placer.toggle();
    this.player.release('mouse');
    this.leftButton = false;
    this.leftDown = false;
    this.player.use = null;
    this.player.aside = false;
    this.player.pin = null;
    this.player.onRoof = null;
    this.closeTab();
    this.seatAt = at;
    this.seatSlide = at === 'pass' ? 1 : 0;
    this.seatedFrames = 0;
    this.manualWiper = 'auto';
    this.autoCrank = false;
    this.qHoldT = -1;
    this.player.qCharge = 0;
    this.eyeZoomT = 0;
    // (one sits down standing up)
    this.crouch = false;
    this.player.detachVehicle();
    // a wreck by the road one gets into is one's own from then on (it stays when one drives off, it is saved)
    this.claimCapNotice = null;
    if (this.wrecks?.claim(v)) {
      const capMsg = this.claimCapNotice;
      this.claimCapNotice = null;
      this.ui.say(capMsg ? `这辆${v.view.frame.name.zh}归你了 · ${capMsg}` : `这辆${v.view.frame.name.zh}归你了`, capMsg ? 4.2 : 2.6);
    }
    // (what is in the slots goes along; any unsettled cargo inside this vehicle is locked down immediately)
    this.solidifyVehicleCargo(v);
    this.player.ghosts.clear();
    this.player.clearHighlight();
    this.loose.highlight(null);
    this.cockpit.clearLoose();
    this.seated = v;
    if (this.lightsRemind?.v === v) this.lightsRemind = null;
    this.focus = v;
    v.awake = 3;
    this.input.freeLook = false;
    this.input.lookYaw = 0;
    // astride a bike one looks down the road over the clocks (level, they sit under the view's edge)
    this.input.lookPitch = this.seatPitch(v);
    this.rig.reset();
    this.shake.reset();
    // (no door on a motorcycle: the stand folds up)
    this.sound(v.view.frame.balance ? 'lever' : 'door_close', v.view.frame.balance ? 0.7 : 1);
    if (!v.view.frame.balance) this.foley?.cue('car_getin', 0.9);
    this.checkTutorial();
  }

  getOut(force = false, autoDoorId?: string): void {
    const v = this.seated;
    if (!v) return;
    let openDoorId: string | undefined = autoDoorId;
    if (!force && !autoDoorId) {
      const chk = this.canExitSeat(v, this.seatAt);
      if (!chk.ok) {
        this.sound('latch', 0.8);
        this.ui.say(chk.why, 3.2);
        return;
      }
      openDoorId = chk.doorId;
    }
    const exitSeat = this.seatAt;
    let heading = this.input.lookYaw;
    try {
      this.cockpit.release(v);
      this.player.detachVehicle();
      heading = this.placeExitWalker(v, exitSeat, openDoorId);
      // Exiting a moving vehicle imparts the vehicle's horizontal velocity (as Nomad Drive does).
      if (v.sim.speed > 0.2) {
        this.player.walker.vx = v.sim.vx;
        this.player.walker.vz = v.sim.vz;
      }
      // nothing holds it now but the handbrake (or P): say so when it is off
      if (!force && v.sim.parkBrake <= 0 && v.sim.selector !== 'P') {
        this.player.flashWhy(v.sys.hasPart('handbrake') ? '没拉手刹' : '没有手刹');
      }
    } finally {
      this.autoCrank = false;
      this.seated = null;
      this.seatedFrames = 0;
      this.seatAt = 'driver';
      this.seatSlide = 0;
      this.seatSeen = null;
      this.standT = 0;
      this.qHoldT = -1;
      this.player.qCharge = 0;
      if (this.player.placer?.placing) this.player.placer.toggle();
      this.player.aside = false;
      this.player.pin = null;
      this.player.onRoof = null;
      this.player.detachVehicle();
      this.player.refreshInside();
      this.closeTab();
      this.input.freeLook = true;
      this.input.lookYaw = heading;
      this.input.lookPitch = 0;
      v.view.setParked(false);
      v.view.highlight(null);
      this.loose.highlight(null);
      this.cockpit.clearLoose();
    }
    this.sound(v.view.frame.balance ? 'lever' : 'door_close', v.view.frame.balance ? 0.7 : 1);
    if (!v.view.frame.balance) this.foley?.cue('car_getout', 0.9);
    if (!force && !v.sys.running && v.sys.lightsOn) {
      this.lightsRemind = { v, t: 0 };
    }
  }

  /** living spaces are always freely walkable (even moving, or crouched under Turtle's lowered roof) */
  mayBoard(_v: ModVehicle): boolean {
    return true;
  }

  /** place the free 3D walker just inside a living-space doorway (used by harness & programmatic helpers) */
  board(v: ModVehicle, door: BoardDoor, lookYaw?: number): void {
    const def = aboardOf(v.view.frame.id);
    if (!def) return;
    const area = def.areas.find((a) => door.inside[0] >= a.x0 && door.inside[0] <= a.x1 && door.inside[1] >= a.z0 && door.inside[1] <= a.z1) ?? def.areas[0];
    const fy = area?.floor ?? 0.6;
    v.view.model.updateMatrixWorld(true);
    const wp = new THREE.Vector3(door.inside[0], fy, door.inside[1]).applyMatrix4(v.view.model.matrixWorld);
    v.sim.basis(this.basis);
    const heading = lookYaw ?? Math.atan2(this.basis[2], this.basis[0]) + door.inYaw;
    const lowRoof = !!def.roof && v.view.roofT < 0.7;
    if (lowRoof) this.crouch = true;
    this.player.walker.placeAt(wp.x + this.core.origin.x, wp.y + this.core.origin.y, wp.z + this.core.origin.z, heading, lowRoof);
    this.player.attachVehicle(v, 0.5);
    this.player.refreshInside();
    this.input.freeLook = true;
    this.input.lookYaw = heading;
    this.sound('cloth', 0.35);
  }

  /** place the free 3D walker outside a living-space doorway */
  alight(v: ModVehicle, door: BoardDoor): void {
    v.view.model.updateMatrixWorld(true);
    const wp = new THREE.Vector3(door.outside[0], 0, door.outside[1]).applyMatrix4(v.view.model.matrixWorld);
    v.sim.basis(this.basis);
    const heading = Math.atan2(this.basis[2], this.basis[0]) + door.inYaw + Math.PI;
    this.player.detachVehicle();
    this.player.walker.place(wp.x + this.core.origin.x, wp.z + this.core.origin.z, heading);
    this.player.refreshInside();
    this.input.lookYaw = heading;
    this.sound('cloth', 0.35);
  }

  /** from the driver's seat back into the living space behind it (works at any speed and any roof state) */
  goAft(): void {
    const v = this.seated;
    const def = v ? aboardOf(v.view.frame.id) : null;
    if (!v || !def || !def.aft) return;
    this.closeTab();
    this.seated = null;
    this.seatedFrames = 0;
    this.standT = 0;
    this.seatAt = 'driver';
    this.seatSlide = 0;
    this.seatSeen = null;
    v.view.highlight(null);
    this.loose.highlight(null);
    this.cockpit.clearLoose();
    const area = def.areas.find((a) => def.aft![0] >= a.x0 && def.aft![0] <= a.x1 && def.aft![1] >= a.z0 && def.aft![1] <= a.z1) ?? def.areas[0];
    const fy = area?.floor ?? 0.6;
    v.view.model.updateMatrixWorld(true);
    const wp = new THREE.Vector3(def.aft[0], fy, def.aft[1]).applyMatrix4(v.view.model.matrixWorld);
    v.sim.basis(this.basis);
    const heading = Math.atan2(this.basis[2], this.basis[0]) + Math.PI;
    const lowRoof = !!def.roof && v.view.roofT < 0.7;
    this.crouch = lowRoof;
    this.player.walker.placeAt(wp.x + this.core.origin.x, wp.y + this.core.origin.y, wp.z + this.core.origin.z, heading, lowRoof);
    this.player.attachVehicle(v, 0.5);
    this.player.refreshInside();
    this.input.freeLook = true;
    this.input.lookYaw = heading;
    this.input.lookPitch = 0;
    this.sound('cloth', 0.4);
    if (!v.sys.running && v.sys.lightsOn) {
      this.lightsRemind = { v, t: 0 };
    }
  }

  /** looking back from the seat into a living space behind it (available at any speed) */
  aftReady(v: ModVehicle): boolean {
    return !!aboardOf(v.view.frame.id)?.aft && Math.abs(this.input.lookYaw) > 1.9;
  }

  /**
   * Over to the other front seat (docs/V3/nodes/M1-interact.md): the vehicle stopped, a seat there; the eye goes
   * across (frame()'s seat eye), and from the passenger's seat one drives nothing until one moves back.
   */
  moveOver(): void {
    const v = this.seated;
    if (!v) return;
    const to: FrontSeat = this.seatAt === 'pass' ? 'driver' : 'pass';
    const seat = seatMount(v, to);
    if (!seat || !v.build.parts[seat.id]) {
      this.player.flashWhy('没有座椅');
      return;
    }
    if (v.sim.bodyKmh > 3) {
      this.player.flashWhy('先停车');
      return;
    }
    this.closeTab();
    this.loose.highlight(null);
    this.cockpit.clearLoose();
    this.seatAt = to;
    this.sound('cloth', 0.5);
  }

  /**
   * The eye of a front seat (body frame): the driver's is the vehicle's own (spec.eye); the passenger's is as far
   * across from it as the seats stand apart.
   */
  eyeOf(v: ModVehicle, at: FrontSeat): { x: number; y: number; z: number } {
    const e = v.sim.spec.eye;
    if (at === 'driver') return e;
    const d = seatMount(v, 'driver');
    const p = passengerSeat(v);
    if (!d || !p) return { x: e.x, y: e.y, z: -e.z };
    return { x: e.x + (p.pos.x - d.pos.x), y: e.y + (p.pos.y - d.pos.y), z: e.z + (p.pos.z - d.pos.z) };
  }

  private resetUpright(v: ModVehicle): void {
    const s = v.sim;
    this.ground.sample(s.px, s.pz, this.gs);
    s.reset(s.px, this.gs.h + 0.15, s.pz, s.yaw);
    v.sys.bind(s);
    this.rig.reset();
    this.shake.reset();
  }

  // ------------------------------------------------------------------ PlayerHost

  changed(v: ModVehicle, what: string): void {
    v.changed();
    // (a seat taken out or a part on the bed: its floors are drawn again)
    this.cargo.invalidate(v);
    // a wheel or a spec change keeps the per-wheel grip in force
    applyWheelMods(v.sim, v.sys.derived);
    if (what.startsWith('on:')) {
      const mountId = what.slice(3).split(':')[0];
      const node = v.view.mountNode(mountId);
      if (node) {
        node.updateWorldMatrix(true, false);
        node.getWorldPosition(this.spoutV);
        const o = this.core.origin;
        this.dust.attachPuff(this.spoutV.x + o.x, this.spoutV.y + o.y, this.spoutV.z + o.z);
      }
    }
    this.checkTutorial();
  }

  /**
   * A door or a lid opened or shut. On a wreck, the first look under its bonnet or into its boot: real hood/trunk
   * opening audio (B2, replacing legacy synth creak), unified 3-star discovery rating matching item cards (B1,
   * tie-breaking engine > battery > radiator), and tiered real-recording loot_reveal (0 empty, 1/2/3 stars).
   */
  panelOpened(v: ModVehicle, mount: string, open: boolean): void {
    // Closing any trunk/door/panel immediately locks unsettled cargo inside this vehicle's cargo zones
    if (!open) this.solidifyVehicleCargo(v);
    const w = this.wrecks?.wreckOf(v);
    if (!w || !open || w.opened.has(mount)) return;
    w.opened.add(mount);
    const m = v.view.frame.mounts.find((x) => x.id === mount);
    if (!m || (m.cat !== 'hood' && m.cat !== 'trunk')) return;
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (nowMs - (this.lastLidOpenSoundAt ?? -1e9) > 80) {
      this.sound(m.cat === 'hood' ? 'hood_open' : 'trunk_open', 1, mount);
    }
    const playReveal = (tier: 0 | 1 | 2 | 3): void => {
      if (nowMs - (this.lastRevealSoundAt ?? -1e9) <= 80) return;
      this.lastRevealSoundAt = nowMs;
      const ctx = this.audio?.context;
      if (ctx) this.sounds()?.play('loot_reveal', { tier }, ctx.currentTime + 0.16);
      else this.sounds()?.play('loot_reveal', { tier });
    };
    const lid = m.cat === 'hood' ? '引擎盖' : '后备箱';
    // B1: rank parts under the lid by unified 3-star level (engine > battery > radiator tie-break)
    const under = gradesOn(v.build, v.view.under(mount));
    const catRank = (partId: string): number => {
      const cat = partDef(partId).cat;
      return cat === 'engine' ? 3 : cat === 'battery' ? 2 : cat === 'radiator' ? 1 : 0;
    };
    under.sort((a, b) => partLevel(b.star) - partLevel(a.star) || catRank(b.part) - catRank(a.part) || b.star - a.star);
    const things = (this.loose?.ridersOf(v) ?? []).filter((l) => l.stow && zoneOf(v.build.frame, l.stow)?.via?.includes(mount));
    if (things.length) {
      const names = things.slice(0, 3).map((l) => (l.item ? itemDef(l.item.item).name.zh : l.tool ? heldName({ kind: 'tool', tool: l.tool }) : l.part ? partDef(l.part.part).name.zh : ''));
      playReveal(1);
      this.ui.say(`${lid}里：${names.join('、')}${things.length > 3 ? '……' : ''}`, 2.8);
    } else if (under.length) {
      const best = under[0];
      const stars3 = Math.max(1, Math.min(3, partLevel(best.star))) as 1 | 2 | 3;
      playReveal(stars3);
      const rare = under.filter((g) => isRare(v.build.frame, g.part) && g !== best);
      const more = rare.length ? `，还有${rare.slice(0, 2).map((g) => partDef(g.part).name.zh).join('、')}` : '';
      this.ui.say(`${lid}下面：${partDef(best.part).name.zh} ${'★'.repeat(stars3)}${more}`, 3.4);
    } else if (m.cat === 'hood') {
      playReveal(0);
      this.ui.say(`${lid}下面是空的`, 2);
    } else {
      playReveal(0);
    }
  }

  /** every frame: a find on a wreck catching the light; seen close to for the first time, heard */
  private stepGlints(dt: number): void {
    const wr = this.wrecks;
    if (!wr) return;
    this.glints ??= new WreckGlints(this.core.scene);
    const sky = this.env.sky as unknown as { daylight?: number };
    const light = Math.max(sky.daylight ?? 1, this.seated?.sys.lightsOn ? 0.45 : 0);
    const live = [...wr.live.values()];
    this.glints.update(dt, live, this.core.camera.position, light, this.time);
    // (a wreck about: real hood open, tiered 0..3 discovery reveal, and glint warmed ahead of first play)
    if (live.length && !this.warmedWrecks) {
      this.warmedWrecks = true;
      this.warmLater(['hood_open', 'rare_glint']);
      for (let tier = 0; tier <= 3; tier++) this.warmQueue.push(['loot_reveal', { tier }]);
    }
    if ((this.greetT -= dt) > 0) return;
    this.greetT = 0.2;
    // the glint heard within a few metres of the nearest find not under a shut lid (one loop, the nearest sets it)
    const eye = this.core.camera.position;
    const box = this.glintBox;
    let near = Infinity;
    for (const l of live) {
      if (!l.sig || l.v.view.root.position.distanceTo(eye) > 12) continue;
      for (const g of glintsOf(l.v)) {
        if (!l.v.view.boundsOf(g.mount, box)) continue;
        near = Math.min(near, box.distanceToPoint(eye));
      }
    }
    this.glintGain = light > 0.08 ? Math.max(0, Math.min(1, (4 - near) / 3.4)) : 0;
  }

  private readonly glintBox = new THREE.Box3();

  /** these rendered one a frame from now on */
  private warmLater(kinds: readonly (FoleyShot | FoleyLoop)[]): void {
    for (const k of kinds) this.warmQueue.push([k, {}]);
  }

  /** how far a vehicle is from where one hears from (the seat one is in, or one's feet) */
  private listenerDist(v: ModVehicle): number {
    const sv = this.seated;
    return Math.hypot(v.sim.px - (sv ? sv.sim.px : this.player.walker.x), v.sim.pz - (sv ? sv.sim.pz : this.player.walker.z));
  }

  /** the loops of the road (the tyres on what they roll on, a flat flapping, a bare rim grinding) and of a find close by, kept going this frame */
  private worldLoops(): void {
    this.roadLeft = 1;
    const v = this.focus;
    // the tyres on what they roll on (tyreSound.ts): from the seat through the cab (as open as its doors), or as one
    // stands by (worked out with the sound off too: the probes read it)
    this.tyreNow = null;
    if (v) {
      const near = this.seated === v ? 1 : Math.max(0, 1 - this.listenerDist(v) / 60);
      const inside = this.seated === v && this.viewMode === 'cockpit';
      this.tyreNow = tyreLoops(v.sim.wheels, { wet: this.env.state.wetness, near, cabin: inside ? this.cabinOpen(v) : null });
      this.roadLeft = this.tyreNow.road;
    }
    if (!this.foley) return;
    if (v) {
      const sim = v.sim;
      const near = this.seated === v ? 1 : Math.max(0, 1 - this.listenerDist(v) / 60);
      const flats = Object.values(v.build.parts).filter((p) => !!p.sub.tire?.flat).length;
      const sp = sim.speed;
      // (a slap a turn of the wheel: six a second at rate 1)
      if (flats > 0 && sp > 0.3 && near > 0) {
        const turns = sp / (2 * Math.PI * Math.max(0.15, sim.spec.wheelRadius));
        this.loopFor('flat_flap', near * Math.min(1, 0.8 + 0.2 * (flats - 1)) * Math.min(1, sp / 1.5), Math.max(0.25, Math.min(3.5, turns / 6)));
      }
      const rim = sim.feel.rim ?? 0;
      if (rim > 0.05 && near > 0) this.loopFor('rim_grind', near * Math.min(1, rim / 5), Math.max(0.25, Math.min(3.5, rim / 8.33)));
      for (const l of this.tyreNow?.loops ?? []) this.loopFor(l.name, l.gain, l.rate, l.cutoff);
      if (!this.warmedRolls && v === this.seated) {
        this.warmedRolls = true;
        this.warmLater(['roll_asphalt', 'roll_wet', 'skid_asphalt', 'roll_gravel']);
      }
      // (a tyre in its last stage: its blow-out and what follows rendered before they are wanted)
      if (!this.warmedTyres && v === this.seated && v.sys.dash.tyres.some((t) => t.tread >= 0 && t.tread <= 0.25)) {
        this.warmedTyres = true;
        this.warmLater(['tyre_burst', 'flat_flap', 'rim_grind']);
      }
    }
    if (this.glintGain > 0.01) this.loopFor('rare_glint', this.glintGain);
  }

  // ------------------------------------------------------------------ sound

  /** the engine voice and the mechanical sounds (docs/MODCAR_AUDIO.md), on the game's context once a gesture started it */
  private voice: EngineVoice | null = null;
  private foley: Foley | null = null;
  private foleyReferenceState: FoleyReferenceReceipt | null = null;

  private foleyPcmState: FoleyPcmReceipt | null = null;
  private enginePcmState: EnginePcmReceipt | null = null;
  private audioGraphState: { ready: boolean; ms: number } | null = null;

  /** Prepare exact audio banks on the actual device context during loading; explicit zero flags retain the lazy path. */
  private async prepareSoundReferences(): Promise<void> {
    if (typeof location === 'undefined') return;
    const query = new URLSearchParams(location.search);
    const loud = query.get('foleyloudbank') !== '0', pcm = query.get('foleypcmbank') !== '0';
    const enginePcm = query.get('enginepcmbank') !== '0';
    const graph = query.get('audiographprep') !== '0';
    if (!loud && !pcm && !enginePcm && !graph) return;
    const ctx = this.audio.prepareContext();
    if (!ctx) {
      if (loud) this.foleyReferenceState = { sampleRate: 0, status: 'fallback', count: 0, ms: 0, reason: 'Audio context unavailable' };
      if (pcm) this.foleyPcmState = { sampleRate: 0, status: 'fallback', keys: 0, buffers: 0, bytes: 0, ms: 0, reason: 'Audio context unavailable' };
      if (enginePcm) this.enginePcmState = { sampleRate: 0, status: 'fallback', buffers: 0, bytes: 0, ms: 0, reason: 'Audio context unavailable' };
      return;
    }
    const archive = openArchive(ctx, this.params.archive !== false);
    await Promise.all([
      loud ? prepareFoleyReferences(ctx.sampleRate).then(receipt => { this.foleyReferenceState = receipt; }) : undefined,
      pcm ? prepareFoleyPcm(ctx).then(receipt => { this.foleyPcmState = receipt; }) : undefined,
      enginePcm ? prepareEnginePcm(ctx).then(receipt => { this.enginePcmState = receipt; }) : undefined,
      uiAudio.warmAll(archive),
    ]);
    if (graph) {
      const began = performance.now();
      this.audioGraphState = { ready: this.audio.prepareGraph(), ms: performance.now() - began };
    }
  }
  /** loops asked for this frame (spray, sponge, pour, the wrench) and the ones playing */
  private readonly loopsNow = new Map<FoleyLoop, FoleyOpts>();
  private readonly loopsOn = new Set<FoleyLoop>();
  private hornOn: 'horn_beep' | 'horn_trumpet' | 'horn_air' | '' = '';
  /** the radio of the vehicle one is in or beside */
  private radio: Radio | null = null;
  private readonly lastGear: { v: ModVehicle | null; gear: number } = { v: null, gear: 0 };
  private wasBlinking = false;

  private sounds(): Foley | null {
    const ctx = this.audio.context;
    const out = this.audio.output;
    if (!ctx || !out) return null;
    if (!this.foley) {
      this.voice = new EngineVoice(ctx, this.audio.vehicleBus ?? out);
      this.foley = new Foley(ctx, this.audio.sfxBus ?? out, this.audio.vehicleBus ?? out);
      this.foley.warm(['door_open', 'door_close', 'part_pickup', 'part_setdown', 'part_install', 'key_turn', 'handbrake_pull', 'gear_shift', 'ratchet', 'latch']);
      // the sound archive's recordings in place of the synthesized sounds, once it answers (docs/V3/nodes/M4-audio.md)
      const archive = openArchive(ctx, this.params.archive !== false);
      this.foley.archive = archive;
      void archive.probe().then((ok) => {
        if (ok) this.foley?.warmCues(ARCHIVE_WARM);
      });
    }
    return this.foley;
  }

  /** what the sound archive is doing (the developer's tab 声音, the harness) */
  soundStatus(): SoundStatus {
    const a = this.foley?.archive;
    const d = a?.debug();
    const v = this.seated;
    return {
      live: !!a?.table,
      on: !!a?.inUse,
      cues: d?.cues ?? 0,
      decoded: d?.decoded ?? 0,
      failed: d?.failed ?? 0,
      played: d?.played ?? {},
      beds: this.ambience?.debug() ?? {},
      radio: this.radio?.debug() ?? null,
      station: this.radioStation(),
      seated: !!v,
      footing: this.footing(),
      thunders: this.ambience?.thunders ?? 0,
    };
  }

  /** the station of the radio heard now (the car's, the garage's set, a system's), as its dial says it */
  private radioStation(): string {
    const d = this.radio?.debug();
    return d && d.mode !== 'off' && d.station >= 0 ? stationLabel(d.station) : '';
  }

  /** a test sound of the developer's tab: a footfall where one stands, a car door, a thing picked up, thunder */
  soundTest(what: 'step' | 'door' | 'pickup' | 'thunder'): void {
    const f = this.sounds();
    if (!f) return;
    if (what === 'step') f.cue(`step:${this.footing()}`, 1);
    else if (what === 'door') f.play('door_close', {});
    else if (what === 'pickup') f.play('part_pickup', { mass: 5 });
    else if (!this.ambience?.thunder(1.5)) this.foley?.archive?.warm('thunder');
  }

  /** the archive's recordings in use, or the game's own synthesized sounds alone (to compare) */
  setArchive(on: boolean): void {
    const a = this.foley?.archive;
    if (a) a.inUse = on;
  }

  /** the footsteps' counts last heard (FootWalker.steps, lands, jumps), and the walk inside a living space */
  private readonly feet = { steps: 0, lands: 0, jumps: 0, walked: 0, x: NaN, z: NaN };
  private readonly footGs = new GroundSample();

  /** what the feet fall on now (core/audio/footing.ts) */
  footing(): Footing {
    const w = this.player.walker;
    const tag = w.floorTag;
    const colon = tag.indexOf(':');
    const siteKind = colon > 0 ? (this.places?.siteKind(tag.slice(0, colon)) ?? null) : null;
    let surface: number = Surface.Grass;
    if (!tag) {
      this.ground.sample(w.x, w.z, this.footGs);
      surface = this.footGs.surface;
    }
    return footingOf({ aboard: !!this.player.aboard, workshop: this.place === 'garage' && (!this.seamless || this.indoors()), floorTag: tag, siteKind, surface: surface as SurfaceId });
  }

  /** footfalls, jumps and landings on what is under the feet (the archive's recordings: none without it) */
  private updateFootsteps(): void {
    const f = this.foley;
    const w = this.player.walker;
    const k = this.feet;
    const fresh = w.steps !== k.steps;
    const jumped = w.jumps !== k.jumps;
    const landed = w.lands !== k.lands;
    k.steps = w.steps;
    k.jumps = w.jumps;
    k.lands = w.lands;
    if (!f || this.seated || !f.has('step:dirt')) {
      k.x = NaN;
      return;
    }
    const step = fresh && !w.swimming && w.depth < 0.3;
    k.x = NaN;
    if (!step && !jumped && !landed) return;
    const on = this.footing();
    if (landed) {
      const g = Math.min(1.4, 0.5 + w.landSpeed / 8);
      if (w.landSpeed > 7) f.cue('land:hard', g);
      if (!f.cue(`land:${on}`, g)) f.cue('land', g);
    } else if (jumped) {
      if (!f.cue(`jump:${on}`, 1)) f.cue('jump', 1);
    } else {
      const speed = Math.hypot(w.vx, w.vz);
      f.cue(`step:${on}`, footfallGain(on, speed, speed > 3), { vary: 0.12 });
    }
  }

  /** the country round one and its weather, recorded (ambience.ts); the synthesized rain, thunder and weather wind silent while it plays */
  private ambience: Ambience | null = null;
  private readonly ambIn: AmbienceInputs = { daylight: 1, green: 1, dry: 0, cold: 0, rain: 0, hail: 0, snow: 0, wind: 0, dust: 0, enclosed: 0, flash: 0 };
  private updateAmbience(dt: number): void {
    const a = this.foley?.archive;
    const ctx = this.audio.context;
    const bus = this.audio.outsideBus;
    const live = !!a && a.live && !!ctx && !!bus && a.has('bed:wind_light');
    this.audio.replaced.rain = live;
    this.audio.replaced.thunder = live;
    if (!live || !a || !ctx || !bus) {
      // (switched off: the beds fade out, the synthesized weather is back)
      this.ambience?.silence(dt);
      return;
    }
    this.ambience ??= new Ambience(ctx, a, bus);
    const i = this.ambIn;
    const w = this.env.state;
    i.daylight = this.env.sky.daylight;
    // the kind of country: its regions' kin, as one blends into the next along the road
    const bl = this.bl;
    i.green = i.dry = i.cold = 0;
    const kin = (id: number, share: number): void => {
      const k = BIOMES[id]?.kin ?? 'plains';
      if (k === 'desert') i.dry += share;
      else if (k === 'alpine') i.cold += share;
      else i.green += share;
    };
    kin(bl.a, 1 - bl.t);
    kin(bl.b, bl.t);
    i.rain = w.rain;
    i.hail = w.hail;
    i.snow = w.snow;
    i.wind = w.wind;
    i.dust = w.dust;
    i.enclosed = this.seated ? 1 - this.cabinOpen(this.seated) : this.shelterNow;
    i.flash = this.env.flash;
    this.ambience.update(i, dt);
  }

  /** the material a door makes its sound in, by the style of the part on it */
  private panelMaterial(v: ModVehicle | null | undefined, mount?: string): PanelMaterial {
    const inst = v && mount ? v.build.parts[mount] : undefined;
    const style = inst ? partDef(inst.part).panel?.style : undefined;
    return style === 'rusty' || style === 'armor' || style === 'cage' || style === 'fridge' ? style : 'metal';
  }

  /**
   * A sound by name, from the player, the cab and the garage: one-shots play at once; the names of things
   * that go on while a button is held (spray, scrub, pour) keep their loop going for this frame.
   * @param gain a mass (kg) for things picked up and put down, litres moved for a pour, else a level
   */
  sound(name: string, gain = 1, mount?: string): void {
    const f = this.sounds();
    if (!f) return;
    const held = this.player.held;
    const v = this.seated ?? this.focus;
    const panelV = (this.player?.target?.kind === 'part' ? this.player.target.v : null) ?? v;
    switch (name) {
      case 'bite':
        // (the archive's chewing is a whole meal's: played once, at the first bite)
        if (f.has('eat')) {
          if (this.player.biteCount <= 1) f.cue('eat');
          return;
        }
        break;
      case 'pickup': {
        const what = held?.kind === 'item' ? pickupOf(held.item.item) : held?.kind === 'tool' && held.tool.kind === 'jerrycan' ? 'gascan' : null;
        if (what && f.cue(`pickup:${what}`, 1)) return;
        break;
      }
      case 'spray':
        this.loopsNow.set('spray_hiss', {});
        return;
      case 'pump_run':
        this.loopFor('pump_run', 0.9);
        return;
      case 'scrub':
        this.loopsNow.set('sponge', {});
        return;
      case 'glug':
        this.loopsNow.set('glug', {});
        return;
      case 'pour': {
        const tgt = this.player.target;
        const liquid =
          tgt?.kind === 'filler'
            ? tgt.liquid
            : held?.kind === 'tool'
              ? held.tool.kind === 'bottle'
                ? 'water'
                : held.tool.kind === 'oilcan'
                  ? 'oil'
                  : 'fuel'
              : held?.kind === 'item'
                ? 'water'
                : 'fuel';
        this.loopsNow.set('pour', { liquid });
        return;
      }
      // (water poured from one vessel into another: docs/ND/PLAN.md, a water can, a bucket, a pump)
      case 'pour_water':
        this.loopsNow.set('pour', { liquid: 'water' });
        return;
    }
    if (name === 'ratchet_done' || name === 'remove_done') {
      const kg = name === 'remove_done' ? gain : held?.kind === 'part' ? partDef(held.inst.part).mass : 10;
      this.thunk = Math.min(1, 0.35 + kg / 250);
    }
    const shot: Partial<Record<string, [FoleyShot, FoleyOpts]>> = {
      ratchet_done: ['part_install', { mass: held?.kind === 'part' ? partDef(held.inst.part).mass : 10 }],
      remove_done: ['part_remove', { mass: gain }],
      pickup: ['part_pickup', { mass: gain }],
      putdown: ['part_setdown', { mass: gain }],
      door_open: [mount && /hood/.test(mount) ? 'hood_open' : mount && /trunk/.test(mount) ? 'trunk_open' : 'door_open', { material: this.panelMaterial(panelV, mount) }],
      door_close: [mount && /hood/.test(mount) ? 'hood_close' : mount && /trunk/.test(mount) ? 'trunk_close' : 'door_close', { material: this.panelMaterial(panelV, mount) }],
      hood_open: ['hood_open', { material: this.panelMaterial(panelV, mount) }],
      trunk_open: ['trunk_open', { material: this.panelMaterial(panelV, mount) }],
      key: ['key_turn', {}],
      ratchet: [v && v.sim.parkBrake > 0 ? 'handbrake_pull' : 'handbrake_release', {}],
      lever: ['lever', {}],
      crash: ['crash', { gain }],
      shift: ['gear_shift', { gain: 0.6 }],
      grind: ['gear_grind', { gain: Math.min(1, gain) }],
      latch: ['latch', {}],
      switch: ['switch', {}],
      // the body
      bite: ['bite', {}],
      wrapper: ['wrapper', {}],
      can_open: ['can_open', {}],
      cap_open: ['cap_open', {}],
      pills: ['pills', {}],
      gulp: ['gulp', {}],
      hurt: ['hurt', { gain }],
      cloth: ['cloth', {}],
      camera_shutter: ['camera_shutter', { gain }],
      camera_eject: ['camera_eject', { gain }],
    };
    const s = shot[name];
    if (s) {
      if (s[0] === 'hood_open' || s[0] === 'trunk_open') {
        const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
        if (nowMs - (this.lastLidOpenSoundAt ?? -1e9) <= 80) return;
        this.lastLidOpenSoundAt = nowMs;
      }
      f.play(s[0], s[1]);
      return;
    }
    // B4: tyre/wheel swap recording cue
    if (name === 'tyre_swap') {
      f.play('tyre_swap', { gain });
      return;
    }
    // a dish's or hood's reveal by its stars (the kitchen: 'loot_reveal_3'; empty hood: 'loot_reveal_0')
    const reveal = /^loot_reveal_([0-5])$/.exec(name);
    if (reveal) {
      f.play('loot_reveal', { gain, tier: Number(reveal[1]) });
      return;
    }
    // the workshop's (foley.ts names, a material after the last _ for the grinding and the hammer)
    const m = /^(shred|hammer_hit)_(\w+)$/.exec(name);
    const kind = m ? m[1] : name;
    if ((FOLEY_SHOTS as readonly string[]).includes(kind)) f.play(kind as FoleyShot, { gain, ...(m ? { grind: m[2] } : {}) } as FoleyOpts);
    // a recording of the archive's with no synthesized sound of its own (the kitchen's 'yuck'): heard when the archive is there
    else f.cue(name, gain);
  }

  /** a loop of the game's own kept going this frame (GameContext.loop) */
  loop(name: string, gain = 1): void {
    this.loopFor(name, gain);
  }

  /** a sound made ready ahead of its first play (GameContext.warmSound): rendered, its recording fetched */
  warmSound(name: string): void {
    if ((FOLEY_SHOTS as readonly string[]).includes(name) || (FOLEY_LOOPS as readonly string[]).includes(name)) this.warmQueue.push([name as FoleyShot, {}]);
    else this.sounds()?.warmCues([name]);
  }

  /** a loop of the workshop's (the recycler) kept going this frame */
  loopFor(name: string, gain = 1, rate?: number, cutoff?: number): void {
    if (!(FOLEY_LOOPS as readonly string[]).includes(name)) return;
    const o: FoleyOpts = { gain };
    if (rate !== undefined) o.rate = rate;
    if (cutoff !== undefined) o.cutoff = cutoff;
    this.loopsNow.set(name as FoleyLoop, o);
  }

  // ------------------------------------------------------------------ cleaning (grime.ts, docs/MODCAR.md §15)

  get camera(): THREE.Camera {
    return this.core.camera;
  }

  /** the point of something that can be cleaned a ray (render space) meets first, within far */
  grimeCast(origin: THREE.Vector3, dir: THREE.Vector3, far: number): ScrubHit | null {
    let best: ScrubHit | null = null;
    for (const v of this.vehicles) {
      v.view.root.getWorldPosition(this.gcV);
      if (this.gcV.distanceTo(origin) > far + 7) continue;
      const h = v.view.grimeCast(origin, dir, best ? best.dist : far);
      if (!h || (best && h.dist >= best.dist)) continue;
      // (inside the car and mechanical modules are never manually cleaned: seats, levers, powertrain, wheels & cabin faces)
      if ((h.part.inst && !isManuallyCleanable(h.part.inst.part)) || this.insideOf(v, h.point, h.normal, h.glass) || (h.part.owner.startsWith('p:') && v.view.panelFacesIn(h.part.owner.slice(2).split('+')[0], h.normal))) continue;
      best = { v, loose: null, key: h.part.key, owner: h.part.owner, inst: h.part.inst, kind: h.part.kind, label: h.part.label, point: h.point, normal: h.normal, dist: h.dist, glass: h.glass };
    }
    const lh = this.loose.grimeCast(origin, dir, best ? best.dist : far);
    if (lh && isManuallyCleanable(lh.part.inst.part) && (!best || lh.dist < best.dist)) best = { v: null, loose: lh.part.loose, key: lh.part.inst.uid, owner: lh.part.owner, inst: lh.part.inst, kind: 0, label: lh.part.label, point: lh.point, normal: lh.normal, dist: lh.dist, glass: lh.glass };
    if (best) best.label = unitName(best.kind, this.unitOfHit(best), best.label);
    return best;
  }

  /** a point of a vehicle (render space) on its inside — in its cabin's box or its boot's, on a face not turned out of it (docs/V3/plan/hands.md §五) */
  private insideOf(v: ModVehicle, p: THREE.Vector3, n: THREE.Vector3, glass = false): boolean {
    // (the windows are the outside: cleaned from without)
    if (glass) return false;
    const m = this.gcM.copy(v.view.model.matrixWorld).invert();
    const lp = this.gcV.copy(p).applyMatrix4(m);
    const ln = this.gcN.copy(n).transformDirection(m);
    for (const b of [v.view.mats.cabin, v.view.mats.boot]) {
      if (!b || !b.containsPoint(lp)) continue;
      // (a side's skin turned out of it — a pillar, a frame's outer face — is the outside; the rest is in)
      const cz = (b.min.z + b.max.z) / 2;
      const side = lp.z - cz;
      const out = Math.abs(side) > (b.max.z - b.min.z) * 0.35 && ln.z * Math.sign(side) > 0.3;
      if (!out) return true;
    }
    return false;
  }

  private readonly gcN = new THREE.Vector3();

  /** the unit of a part the point is in (by its normal in the vehicle's frame) */
  private unitOfHit(h: ScrubHit): number {
    if (!h.v) return h.glass ? 1 : 0;
    this.gcM.copy(h.v.view.model.matrixWorld).invert();
    const n = this.gcV.copy(h.normal).transformDirection(this.gcM);
    return unitAt(h.kind, n, h.glass);
  }

  /** a part as the masks see it (null: it is not on the vehicle any more, or not lying about) */
  private grimeOwnerOf(v: ModVehicle | null, owner: string, loose: Loose | null = null): GrimeOwner | null {
    if (loose) {
      const p = this.loose.grimeParts(loose).find((x) => x.owner === owner);
      const look = p ? this.loose.lookOfOwner(owner) : undefined;
      if (!p || !look) return null;
      return { key: p.inst.uid, meshes: p.meshes, look, size: p.size, kind: 0, frame: loose.obj, around: loose.obj, amounts: { dirt: p.inst.dirt, crust: p.inst.crust ?? 0, rust: p.inst.rust }, loose: true };
    }
    if (!v) return null;
    const p = v.view.grimeParts().find((x) => x.owner === owner);
    if (!p) return null;
    const b = v.build;
    const i = p.inst;
    return {
      key: p.key,
      meshes: p.meshes,
      look: p.look,
      size: p.size,
      kind: p.kind,
      frame: v.view.model,
      around: v.view.root,
      amounts: i ? { dirt: i.dirt, crust: i.crust ?? 0, rust: i.rust } : { dirt: b.dirt, crust: b.crust ?? 0, rust: b.rust },
    };
  }

  /** the mask of what is under the tool, opened the first time a tool goes over it */
  private openGrime(v: ModVehicle | null, owner: string, label: string, o: GrimeOwner, loose: Loose | null = null): GrimeMask | null {
    const g = this.grime;
    if (!g) return null;
    let m = g.get(o.key);
    const fresh = !m;
    m ??= g.open(o);
    if (v) v.view.setGrimeHeld(owner, true);
    if (loose) this.loose.setGrimeHeld(loose.uid, true);
    const p = v?.view.grimeParts().find((x) => x.owner === owner);
    const li = loose ? this.loose.grimeParts(loose).find((x) => x.owner === owner)?.inst : undefined;
    if (p?.inst) p.inst.grime = true;
    else if (li) li.grime = true;
    else if (v && owner === 'body') v.build.grime = true;
    if (!this.cleaning.has(o.key)) this.cleaning.set(o.key, { v, loose, owner, key: o.key, label, kind: o.kind, units: [], measuredAt: -1, dirty: true, flash: 0, flashUnit: -1 });
    if (fresh) this.measureClean(o.key, this.cleaning.get(o.key)!, o, m);
    return m;
  }

  /** a stroke of a cleaning tool, from a to b: the band it takes off, what comes off it */
  scrubStroke(hit: ScrubHit, a: THREE.Vector3, b: THREE.Vector3, side: THREE.Vector3, tool: Tool, c: Cleaner, dt: number): void {
    const g = this.grime;
    const o = this.grimeOwnerOf(hit.v, hit.owner, hit.loose);
    if (!g || !o) return;
    const base = hit.v?.view.grimeParts().find((x) => x.owner === hit.owner)?.label ?? (hit.loose ? this.loose.grimeParts(hit.loose).find((x) => x.owner === hit.owner)?.label : undefined) ?? hit.label;
    const m = this.openGrime(hit.v, hit.owner, base, o, hit.loose);
    if (!m) return;
    const round = !!(c as Cleaner & { round?: boolean }).round;
    const sb: Stroke = this.strokeBuf ?? { a, b, normal: hit.normal, side, half: 0, soft: 0.006, depth: 0, take: c.take, wet: 0, round };
    sb.a = a;
    sb.b = b;
    sb.normal = hit.normal;
    sb.side = side;
    sb.half = c.width / 2;
    sb.soft = 0.006;
    sb.depth = c.depth;
    sb.take = c.take;
    sb.wet = c.wet;
    sb.round = round;
    g.stroke(m, o, sb);
    // (a coat of paint under it: the sponge wipes off what is still wet, a scraper, the brush and the grinder
    // strip what has set — the harder the tool on rust, the more of it at a pass)
    const coat = this.coats?.get(o.key);
    if (coat) {
      const dry = c.wet > 0 ? 0 : (c.coat ?? Math.max(c.take[1] * 0.6, c.take[2]));
      const wet = c.wet > 0 ? 0.75 : Math.max(0.5, dry);
      this.coats!.strip(coat, o, sb, dry, wet);
      this.coatCover.delete(o.key);
    }
    const cl = this.cleaning.get(o.key);
    if (cl) cl.dirty = true;
    // what comes off: flakes of crust, crumbs of dirt, flecks of rust, the sponge's foam
    const len = a.distanceTo(b);
    const u = cl ? this.unitLeft(cl, this.unitOfHit(hit)) : null;
    const left = u ? (tool.kind === 'brush' ? Math.max(u.rust, u.dirt * 0.5) : u.dirt) : 1;
    if (this.flakes && left > 0.04) {
      let n = 0;
      if (round) {
        // Time-based accumulator so stationary or slow 240fps circular disc sweeps shed steady flakes
        const speed = dt > 1e-4 ? len / dt : 0;
        const rate = (22 + Math.min(28, speed * 18)) * Math.min(1, left * 2);
        this.grinderFlakeAcc = Math.min(4, this.grinderFlakeAcc + Math.max(0, dt) * rate);
        n = Math.floor(this.grinderFlakeAcc);
        if (n > 0) this.grinderFlakeAcc -= n;
      } else if (len > 0.002) {
        n = Math.min(4, Math.max(1, Math.round(len * 90 * Math.min(1, left * 2))));
      }
      if (n > 0) {
        const am = o.amounts;
        const col =
          tool.kind === 'sponge'
            ? FOAM
            : tool.kind === 'brush' && am.rust > 0.05
              ? RUST_BITS
              : am.crust > 0.15
                ? hit.glass
                  ? GLASS_CRUST
                  : CRUST_BITS
                : DUST_BITS;
        const push = len > 1e-5 ? this.gcV.subVectors(b, a).normalize() : this.gcV.copy(side);
        this.flakes.emit(b, hit.normal, push, col, n, tool.kind === 'sponge');
      }
    }
  }

  /** the scrubbing stopped: what it was on is measured at once */
  scrubEnd(last: ScrubHit | null, tool: Tool): void {
    void tool;
    this.grinderFlakeAcc = 0;
    if (!last) return;
    const c = this.cleaning.get(last.key);
    if (!c) return;
    const g = this.grime;
    const m = g?.get(last.key);
    const o = m && c.dirty ? this.grimeOwnerOf(c.v, c.owner, c.loose) : null;
    if (g && m && o && o.key === last.key) {
      this.measureClean(last.key, c, o, m);
    } else if (c.dirty) {
      c.measuredAt = -1;
    }
  }

  /** emit 3D directional tool sparks, rust flakes, or polish/repair glints in world space (GameContext.emitSparks) */
  emitSparks(x: number, y: number, z: number, vx: number, vy: number, vz: number, spread: number, count: number, kind?: SparkKind): void {
    this.sparks.emitDir(x, y, z, vx, vy, vz, spread, count, kind);
  }

  /** request micro camera shake and dual-motor gamepad rumble for active tools (GameContext.addToolFeedback) */
  addToolFeedback(shake: number, lo: number, hi: number): void {
    if (shake > this.toolShake) this.toolShake = shake;
    if (lo > this.toolRumbleLo) this.toolRumbleLo = lo;
    if (hi > this.toolRumbleHi) this.toolRumbleHi = hi;
  }

  /** report active grinder/polisher surface contact for scrub audio, flecks, and HUD feedback (GameContext.setToolScrubState) */
  setToolScrubState(hit: ScrubHit | null, active: boolean, mode?: 'grind' | 'polish'): void {
    if (this.toolScrubActive && !active) {
      this.toolFoleyTimer = 0;
      this.toolFoleyGain = 0;
      this.toolFoleyKind = null;
    }
    this.toolScrubHit = hit;
    this.toolScrubActive = active;
    this.toolScrubMode = active || hit ? (mode ?? null) : null;
  }

  /** zero-GPU-readback lookup of remaining grime figures at a surface hit (GameContext.grimeLeftAt) */
  grimeLeftAt(hit: ScrubHit): { dirt: number; crust: number; rust: number } | null {
    if (hit.inst && !isManuallyCleanable(hit.inst.part)) return null;
    let baseDirt = 0;
    let baseCrust = 0;
    let baseRust = 0;
    if (hit.inst) {
      baseDirt = hit.inst.dirt;
      baseCrust = hit.inst.crust ?? 0;
      baseRust = hit.inst.rust;
    } else if (hit.v) {
      baseDirt = hit.v.build.dirt;
      baseCrust = hit.v.build.crust ?? 0;
      baseRust = hit.v.build.rust;
    } else {
      return null;
    }
    const c = this.cleaning.get(hit.key);
    const m = this.grime?.get(hit.key);
    if (c || m) {
      const unit = this.unitOfHit(hit);
      const u = c ? this.unitLeft(c, unit) : null;
      const dirtK = m?.doneDirt.has(unit) ? 0 : u ? (u.dirtWas > 2.5 ? u.dirt : 0) : 1;
      const rustK = m?.doneRust.has(unit) ? 0 : u ? (u.rustWas > 2.5 ? u.rust : 0) : 1;
      this.grimeLeftBuf.dirt = baseDirt * dirtK;
      this.grimeLeftBuf.crust = baseCrust * dirtK;
      this.grimeLeftBuf.rust = baseRust * rustK;
    } else {
      this.grimeLeftBuf.dirt = baseDirt;
      this.grimeLeftBuf.crust = baseCrust;
      this.grimeLeftBuf.rust = baseRust;
    }
    return this.grimeLeftBuf;
  }

  /** play a tool-specific foley cue or sustain a continuous grinder surface scrape loop (GameContext.toolFoley) */
  toolFoley(kind: 'scrape_rust' | 'scrape_metal' | 'scrape_start' | 'clean_ding' | 'kit_tire' | 'kit_engine' | 'kit_charger', gain = 1): void {
    switch (kind) {
      case 'scrape_rust':
      case 'scrape_metal':
        this.toolFoleyKind = kind;
        if (gain > this.toolFoleyGain) this.toolFoleyGain = gain;
        this.toolFoleyTimer = 0.08;
        return;
      case 'scrape_start':
        this.sound('scrape_start', gain);
        return;
      case 'clean_ding':
        this.sound('clean_ding', gain);
        return;
      case 'kit_tire':
        this.sound('pump_click', gain * 0.7);
        return;
      case 'kit_engine':
        this.sound('ratchet', gain);
        return;
      case 'kit_charger':
        this.sound('switch', gain * 0.85);
        return;
    }
  }

  /** briefly flash a repaired or cleaned part's look for tactile completion feedback (GameContext.flashPart) */
  flashPart(v: ModVehicle | null, loose: Loose | null, owner: string): void {
    const push = (look: CarLook | undefined): void => {
      if (!look) return;
      look.setGrimeFlash(1, -1);
      for (let i = 0; i < this.lookFlashes.length; i++) {
        if (this.lookFlashes[i].look === look) {
          this.lookFlashes[i].t = 1;
          return;
        }
      }
      this.lookFlashes.push({ look, t: 1 });
    };
    if (v) {
      const own = v.view.mats.lookOf(owner) ?? v.view.mats.lookOf(`m:${owner}`) ?? v.view.mats.lookOf(`p:${owner}`);
      push(own);
      let isMerged = owner === 'body' || !own;
      if (!isMerged && (owner.startsWith('m:') || owner.startsWith('p:'))) {
        const mount = owner.slice(2).split('+')[0];
        isMerged = (v.view.outlineTarget(mount)?.partId ?? -1) > 0;
      }
      if (isMerged) push(v.view.mats.lookOf('merged'));
      return;
    }
    if (loose) {
      const key = owner || `l:${loose.uid}`;
      const own = this.loose.lookOfOwner(key) ?? this.loose.lookOfOwner(`l:${loose.uid}`);
      push(own);
    }
  }

  /** drive first-person repair kit work animation on heldThing (GameContext.setKitWork) */
  setKitWork(active: boolean, progress: number, kind?: 'tire' | 'engine' | 'charger'): void {
    this.heldThing.setKitWork(active, progress, kind);
  }

  /** how much is left of a unit of what is being cleaned (its last measure), or null */
  private unitLeft(c: Cleaning, unit: number): UnitLeft | null {
    return c.units.find((u) => u.unit === unit) ?? null;
  }

  /**
   * What is being cleaned measured again (only: just these units, the side being scrubbed — the rest when the
   * tool is lifted); units come clean (the ding, the flash), and the whole part
   */
  private measureClean(key: string, c: Cleaning, o: GrimeOwner, m: GrimeMask, only?: number[]): void {
    const g = this.grime;
    if (!g) return;
    const got = g.measure(o, only);
    if (only && c.units.length) {
      for (const u of got) {
        const i = c.units.findIndex((x) => x.unit === u.unit);
        if (i >= 0) c.units[i] = u;
        else c.units.push(u);
      }
    } else {
      c.units = got;
      c.dirty = false;
    }
    c.measuredAt = this.time;
    const MIN = 2.5;
    for (const u of c.units) {
      const name = unitName(c.kind, u.unit, c.label);
      if (u.dirtWas > MIN && !m.doneDirt.has(u.unit) && u.dirt <= 0.08) {
        m.doneDirt.add(u.unit);
        g.snap(m, o, u.unit, 'dirt');
        c.flash = 1;
        c.flashUnit = u.unit;
        this.sound('clean_ding', 0.9);
        const rusty = u.rustWas > MIN && u.rust > 0.08;
        if (!rusty) this.ui.say(`${name} · 干净了`, 1.6);
        if (/挡风玻璃/.test(name)) this.done.add('windscreen');
      }
      if (u.rustWas > MIN && !m.doneRust.has(u.unit) && u.rust <= 0.08 && (m.doneDirt.has(u.unit) || u.dirtWas <= MIN)) {
        m.doneRust.add(u.unit);
        g.snap(m, o, u.unit, 'rust');
        c.flash = 1;
        c.flashUnit = u.unit;
        this.sound('clean_rust_done', 0.9);
        this.ui.say(`${name} · 干净了`, 1.6);
      }
    }
    const left = c.units.some((u) => (u.dirtWas > MIN && !m.doneDirt.has(u.unit)) || (u.rustWas > MIN && !m.doneRust.has(u.unit)));
    if (!left && c.units.length) this.cleanDone(key, c, o);
  }

  /** a whole part came clean: its figures to nothing, its mask goes; the whole vehicle: its own fanfare */
  private cleanDone(key: string, c: Cleaning, o: GrimeOwner): void {
    const v = c.v;
    const p = v?.view.grimeParts().find((x) => x.owner === c.owner);
    const inst = p?.inst ?? (c.loose ? (this.loose.grimeParts(c.loose).find((x) => x.owner === c.owner)?.inst ?? null) : null);
    if (inst) {
      inst.dirt = 0;
      inst.crust = 0;
      inst.rust = 0;
      inst.grime = false;
    } else if (v) {
      v.build.dirt = 0;
      v.build.crust = 0;
      v.build.rust = 0;
      v.build.grime = false;
    }
    this.grime?.close(key, o.look);
    // (a coat of paint on it: still drawn on its own, for the coat)
    const coated = !!this.coats?.get(key);
    if (!coated) v?.view.setGrimeHeld(c.owner, false);
    if (c.loose && !coated && !this.loose.grimeParts(c.loose).some((x) => x.inst !== inst && (this.grime?.get(x.inst.uid) || this.coats?.get(x.inst.uid)))) this.loose.setGrimeHeld(c.loose.uid, false);
    this.cleaning.delete(key);
    o.look.setGrimeFlash(1, -1);
    this.lookFlashes.push({ look: o.look, t: 1 });
    if (v) {
      v.sys.rebuild();
      // the whole vehicle clean: its own sound
      const all = v.view.grimeParts().every((x) => {
        const f = x.inst ? x.inst.dirt + (x.inst.crust ?? 0) + x.inst.rust : v.build.dirt + (v.build.crust ?? 0) + v.build.rust;
        return f < 0.05 && !this.grime?.get(x.key);
      });
      if (all) {
        this.sound('clean_car_done', 1);
        this.ui.say(`${v.view.frame.name.zh} · 里里外外焕然一新！`, 3.2);
      }
    }
  }

  /** every frame: the masks follow what grew on their parts, dry, flash; what was scrubbed is measured again */
  private stepGrime(dt: number): void {
    const g = this.grime;
    if (!g) return;
    if (this.seated) {
      this.toolScrubHit = null;
      this.toolScrubActive = false;
      this.toolScrubMode = null;
    }
    this.grimeShowT = Math.max(0, this.grimeShowT - dt);
    // (a cleaning tool in the hands — the plastic scraper, the grinder, the polisher: where the dirt still is shows softly on what
    // one looks at; the button down, it goes within 0.15 s, so one sees the real surface; let go, it is back 0.3 s on —
    // docs/V3/plan/hands.md §五)
    const hh = this.seated ? null : this.player.held;
    const powerClean = hh?.kind === 'item' && (hh.item.item === ND_GRINDER || hh.item.item === 'nd_polisher');
    const cleaning = (hh?.kind === 'tool' && !!cleanerOf(hh.tool)) || powerClean;
    const down = this.leftDown || !!this.player.scrub || this.toolScrubActive;
    if (down) this.showDownAt = this.time;
    const want = cleaning && !down && this.time - this.showDownAt > 0.3 ? GRIME_SHOW_HELD : 0;
    this.showK = want > this.showK ? Math.min(want, this.showK + (dt / 0.25) * GRIME_SHOW_HELD) : Math.max(want, this.showK - (dt / 0.15) * GRIME_SHOW_HELD);
    carEnvUniforms.uGrimeShow.value = Math.max(this.grimeShowT > 0 ? Math.min(1, this.grimeShowT / 0.4, (2.4 - this.grimeShowT) / 0.2) : 0, this.showK);
    const lit = cleaning || this.grimeShowT > 0;
    const sa = this.player.scrubAim ?? this.toolScrubHit;
    const showV = lit ? (sa?.v ?? (sa?.loose ? null : this.player.lookVehicle)) : null;
    for (const v of this.vehicles) v.view.mats.setShowHere(v === showV);
    this.loose.setShowHere(lit ? (sa?.loose?.uid ?? null) : null);
    // a part with a mask fitted again (or loaded): its look takes the mask, it is drawn on its own
    for (const v of this.vehicles) {
      for (const p of v.view.grimeParts()) {
        if (!g.get(p.key)) continue;
        if (!p.look.hasGrime) g.bind(p.key, p.look);
        v.view.setGrimeHeld(p.owner, true);
        const c = this.cleaning.get(p.key);
        if (!c) this.cleaning.set(p.key, { v, loose: null, owner: p.owner, key: p.key, label: p.label, kind: p.kind, units: [], measuredAt: -1, dirty: true, flash: 0, flashUnit: -1 });
        else if (c.v !== v || c.owner !== p.owner) {
          c.v = v;
          c.loose = null;
          c.owner = p.owner;
          c.label = p.label;
        }
      }
    }
    for (const l of this.loose.list) {
      for (const p of this.loose.grimeParts(l)) {
        if (!g.get(p.inst.uid)) continue;
        const look = this.loose.lookOfOwner(p.owner);
        if (look && !look.hasGrime) g.bind(p.inst.uid, look);
        this.loose.setGrimeHeld(l.uid, true);
        const c = this.cleaning.get(p.inst.uid);
        if (!c) this.cleaning.set(p.inst.uid, { v: null, loose: l, owner: p.owner, key: p.inst.uid, label: p.label, kind: 0, units: [], measuredAt: -1, dirty: true, flash: 0, flashUnit: -1 });
        else if (c.loose !== l || c.owner !== p.owner) {
          c.v = null;
          c.loose = l;
          c.owner = p.owner;
          c.label = p.label;
        }
      }
    }
    // (a part with its mask in the hands shows it there too)
    const hp = this.player.held;
    const hl = hp?.kind === 'part' ? this.heldThing.look : undefined;
    if (hp?.kind === 'part' && hl && g.get(hp.inst.uid) && !hl.hasGrime) g.bind(hp.inst.uid, hl);
    const activeScrub = this.player.scrub?.hit ?? (this.toolScrubActive ? this.toolScrubHit : null);
    for (const [key, c] of this.cleaning) {
      const o = this.grimeOwnerOf(c.v, c.owner, c.loose);
      const m = g.get(key);
      if (!o || !m || o.key !== key) continue;
      g.grow(m, o);
      g.dry(m, o, dt);
      if (c.flash > 0) {
        c.flash = Math.max(0, c.flash - dt * 2.2);
        o.look.setGrimeFlash(c.flash, c.flashUnit);
      }
      const scrubbing = !!activeScrub && activeScrub.key === key;
      // (while a hand tool or grinder is on it: only the active unit at ~4.5 Hz; full settle once lifted / in scrubEnd)
      if (c.dirty && scrubbing && c.units.length) {
        if (this.time - c.measuredAt > 0.22) {
          this.measureOnlyBuf[0] = this.unitOfHit(activeScrub);
          this.measureClean(key, c, o, m, this.measureOnlyBuf);
        }
      } else if (c.dirty && !scrubbing && this.time - c.measuredAt > 0.05) {
        this.measureClean(key, c, o, m);
      }
    }
    this.stepCoats();
    this.stepSprayRing();
    for (let i = this.lookFlashes.length - 1; i >= 0; i--) {
      const f = this.lookFlashes[i];
      f.t = Math.max(0, f.t - dt * 1.6);
      f.look.setGrimeFlash(f.t, -1);
      if (f.t <= 0) this.lookFlashes.splice(i, 1);
    }
    // the bits that came off fall to the floor
    const floor = (this.garage && !this.seamless ? 0 : this.groundAt(this.player.walker.x, this.player.walker.z)) - this.core.origin.y;
    const landed = this.flakes?.update(dt, floor) ?? 0;
    this.flakeTickT -= dt;
    if (landed > 0 && this.flakeTickT <= 0) {
      this.sound('flake_drop', 0.6);
      this.flakeTickT = 0.25;
    }
    // the sound of the scrub, by what it is on and how fast it goes: its loop goes on (silent) while the tool
    // stands still, so the next stroke picks it up where it was; a stroke after a pause catches the surface
    const sc = this.player.scrub;
    const held = this.player.held;
    const f = this.foley;
    const cleaningTool = held?.kind === 'tool' && (held.tool.kind === 'sponge' || held.tool.kind === 'scraper' || held.tool.kind === 'brush');
    const powerTool = held?.kind === 'item' && (held.item.item === ND_GRINDER || held.item.item === 'nd_polisher');
    if ((cleaningTool || powerTool) && f && !this.warmedScrub) {
      this.warmedScrub = true;
      f.warm(['scrape_glass', 'scrape_metal', 'scrape_rust', 'scrape_mud', 'brush_wire', 'sponge_scrub'] as FoleyLoop[]);
      for (const surface of ['glass', 'metal', 'rust', 'mud'] as const) f.warm(['scrape_start' as FoleyShot], { surface } as FoleyOpts);
    }
    // a cleaning tool in the hands: the vehicles near got ready to be scrubbed, a little each frame (the rays'
    // grids over their meshes, the measure's programs), so the first stroke does not stall (a spray can aims by them too)
    if (cleaningTool || powerTool || (held?.kind === 'tool' && held.tool.kind === 'spray')) this.readyScrub();
    if (sc && held?.kind === 'tool') {
      const h = sc.hit;
      const c = h ? this.cleaning.get(h.key) : null;
      const u = c && h ? this.unitLeft(c, this.unitOfHit(h)) : null;
      const dirty = u ? (held.tool.kind === 'brush' ? Math.max(u.rust, u.dirt) : u.dirt) > 0.05 : true;
      const am = h ? this.grimeOwnerOf(h.v, h.owner, h.loose)?.amounts : undefined;
      const surface: 'glass' | 'metal' | 'rust' | 'mud' = h?.glass ? 'glass' : am && am.crust > 0.25 ? 'rust' : am && am.dirt > 0.35 ? 'mud' : 'metal';
      const name: FoleyLoop | '' = !h
        ? this.scrubLoop
        : ((held.tool.kind === 'sponge' ? 'sponge_scrub' : held.tool.kind === 'brush' ? 'brush_wire' : `scrape_${surface}`) as FoleyLoop);
      // (the level smoothed over a few frames: the mouse's jitter would make it flutter)
      const want = h ? Math.min(1, sc.speed / 0.7) * (dirty ? 1 : 0.4) : 0;
      this.scrubGain += (want - this.scrubGain) * (1 - Math.exp(-dt / 0.06));
      if (name) {
        this.scrubLoop = name;
        this.loopFor(name, this.scrubGain, 0.7 + Math.min(0.9, sc.speed * 0.6));
      }
      // the blade catching as a stroke begins
      if (sc.speed > 0.06 && this.scrubStill > 0.15 && h && held.tool.kind !== 'sponge' && f) f.play('scrape_start' as FoleyShot, { surface: held.tool.kind === 'brush' ? 'rust' : surface, gain: 0.8 } as FoleyOpts);
      this.scrubStill = sc.speed < 0.02 ? this.scrubStill + dt : 0;
    } else if (this.toolFoleyTimer > 0 && this.toolFoleyKind && !this.seated) {
      this.toolFoleyTimer = Math.max(0, this.toolFoleyTimer - dt);
      if (this.toolFoleyTimer > 0) {
        const want = Math.min(1, Math.max(0, this.toolFoleyGain));
        this.scrubGain += (want - this.scrubGain) * (1 - Math.exp(-dt / 0.035));
        this.scrubLoop = this.toolFoleyKind;
        if (this.scrubGain > 0.002) {
          this.toolLoopOpts.gain = this.scrubGain;
          this.toolLoopOpts.rate = this.toolFoleyKind === 'scrape_rust' ? 1.15 : 1.25;
          this.loopsNow.set(this.toolFoleyKind, this.toolLoopOpts);
        }
        this.toolFoleyGain *= Math.exp(-dt * 10);
      } else {
        this.toolFoleyKind = null;
        this.toolFoleyGain = 0;
        this.scrubLoop = '';
        this.scrubGain = 0;
      }
      this.scrubStill = 1;
    } else {
      this.scrubLoop = '';
      this.scrubGain = 0;
      this.scrubStill = 1;
      this.toolFoleyTimer = 0;
      this.toolFoleyGain = 0;
      this.toolFoleyKind = null;
    }
  }

  // ------------------------------------------------------------------ spray paint (paint.ts, docs/MODCAR.md §16)

  /** what a spray can held along the ray would paint: the thing the ray meets first (by its meshes), within far */
  paintCast(origin: THREE.Vector3, dir: THREE.Vector3, far: number): PaintAim | null {
    const h = this.grimeCast(origin, dir, far);
    if (!h) return null;
    if (h.v) {
      const t = h.v.view.paintTarget(h.owner);
      if (!t) return null;
      // (and only what has a painted skin: a bare steel bull bar takes no coat)
      const skin = t.paintable && takesCoat(h.v.view.grimeParts().find((x) => x.owner === h.owner)?.meshes ?? []);
      return { v: h.v, loose: null, inst: t.inst, mount: t.mount, owner: h.owner, label: t.label, point: h.point.clone(), normal: h.normal.clone(), dist: h.dist, paintable: skin };
    }
    if (!h.loose || !h.inst) return null;
    // (a tyre on a wheel lying about: the wheel's, and no paint)
    const own = h.owner === `l:${h.loose.uid}`;
    const skin = own && takesPaint(h.inst.part) && takesCoat(this.loose.grimeParts(h.loose).find((x) => x.owner === h.owner)?.meshes ?? []);
    return { v: null, loose: h.loose, inst: h.inst, mount: null, owner: h.owner, label: partDef(h.inst.part).name.zh, point: h.point.clone(), normal: h.normal.clone(), dist: h.dist, paintable: skin };
  }

  /**
   * The can sprayed at it for dt seconds (docs/V3/plan/growth.md §1.5, J3): a disc of the nozzle's size where it
   * lands, soft to its rim, over what is there; the can drawn on all the while. The ring: how much of the part the
   * coat covers (measured a few times a second).
   */
  spray(aim: PaintAim, can: Tool, dt: number): SprayResult {
    const left = sprayLeft(can);
    const o = this.grimeOwnerOf(aim.v, aim.owner, aim.loose);
    const cs = this.coats;
    if (!o || !cs || left <= 0) return { t: 0, used: 0, done: false, already: false, empty: left <= 0 };
    const coat = this.openCoat(aim.v, aim.owner, o, aim.loose);
    if (!coat) return { t: 0, used: 0, done: false, already: false, empty: false };
    const nz = nozzleOf(can);
    const hex = paintHex(can.colour ?? 0);
    this.sprayColour.setRGB(((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255, THREE.LinearSRGBColorSpace);
    // (painted over rust that was never ground off: noted, it comes back through with the days)
    const owned = this.coatOwnerOf(aim.v, aim.owner, aim.loose);
    if (owned && !owned.coatRust && o.amounts.rust > 0.15) owned.coatRust = [o.amounts.rust, itemNow()];
    cs.spray(coat, o, aim.point, aim.normal, nz.r, this.sprayColour, nz.rate * dt, this.time);
    const used = sprayUse(can, dt);
    const cov = this.coverOf(coat);
    if (sprayLeft(can) <= 1e-9 && used > 0) this.player.flashWhy('罐子空了');
    return { t: Math.min(1, cov.dry + cov.wet * (1 - cov.dry)), used, done: false, already: false, empty: sprayLeft(can) <= 1e-9 };
  }

  /** how much of what the can is aimed at a coat covers, and how much of it is wet (null: no coat on it) */
  coatOn(aim: PaintAim): { dry: number; wet: number } | null {
    const cs = this.coats;
    if (!cs) return null;
    const key = aim.loose ? this.loose.grimeParts(aim.loose).find((x) => x.owner === aim.owner)?.inst.uid : aim.v?.view.grimeParts().find((x) => x.owner === aim.owner)?.key;
    const c = key ? cs.get(key) : undefined;
    return c ? this.coverOf(c) : null;
  }

  /** how much of a coated part the coat covers, measured at most a few times a second */
  private coverOf(c: Coat): { dry: number; wet: number } {
    const m = this.coatCover.get(c.key);
    if (m && this.time - m.at < 0.35) return m;
    const r = this.coats!.measure(c);
    const out = { dry: r.dry, wet: r.wet, at: this.time };
    this.coatCover.set(c.key, out);
    return out;
  }

  /** the part (or the body) a coat belongs to, as the save has it: where its flags are kept */
  private coatOwnerOf(v: ModVehicle | null, owner: string, loose: Loose | null): { coat?: boolean; coatRust?: [number, number] } | null {
    if (loose) return this.loose.grimeParts(loose).find((x) => x.owner === owner)?.inst ?? null;
    if (!v) return null;
    const p = v.view.grimeParts().find((x) => x.owner === owner);
    return p?.inst ?? (owner === 'body' ? v.build : null);
  }

  /** the coat of what the can is on, made the first time it is sprayed: the part drawn on its own from then on */
  private openCoat(v: ModVehicle | null, owner: string, o: GrimeOwner, loose: Loose | null): Coat | null {
    const cs = this.coats;
    if (!cs) return null;
    const c = cs.open(o);
    if (v) v.view.setGrimeHeld(owner, true);
    if (loose) this.loose.setGrimeHeld(loose.uid, true);
    const p = this.coatOwnerOf(v, owner, loose);
    if (p) p.coat = true;
    return c;
  }

  /** how far rust painted over without grinding has come back through (the days since: three to all of it) */
  private coatBleed(p: { coatRust?: [number, number] } | null | undefined): number {
    const r = p?.coatRust;
    if (!r) return 0;
    return r[0] * Math.min(1, Math.max(0, (itemNow() - r[1]) / COAT_BLEED_S));
  }

  /** every frame: the coats on their looks (a part fitted again, a reload), set a minute after the last spray, rust coming back through */
  private stepCoats(): void {
    const cs = this.coats;
    if (!cs) return;
    for (const v of this.vehicles) {
      for (const p of v.view.grimeParts()) {
        const c = cs.get(p.key);
        if (!c) continue;
        if (!p.look.hasCoat) p.look.setCoat(c);
        v.view.setGrimeHeld(p.owner, true);
        p.look.setCoatBleed(this.coatBleed(p.inst ?? (p.owner === 'body' ? v.build : null)));
      }
    }
    for (const l of this.loose.list) {
      for (const p of this.loose.grimeParts(l)) {
        const c = cs.get(p.inst.uid);
        if (!c) continue;
        const look = this.loose.lookOfOwner(p.owner);
        if (look && !look.hasCoat) look.setCoat(c);
        this.loose.setGrimeHeld(l.uid, true);
        look?.setCoatBleed(this.coatBleed(p.inst));
      }
    }
    const hp = this.player.held;
    const hl = hp?.kind === 'part' ? this.heldThing.look : undefined;
    if (hp?.kind === 'part' && hl) {
      const c = cs.get(hp.inst.uid);
      if (c && !hl.hasCoat) hl.setCoat(c);
    }
    for (const key of cs.keys) {
      const c = cs.get(key)!;
      if (c.wetNow && this.time - c.sprayedAt > COAT_WET_S) {
        cs.set(c);
        this.coatCover.delete(key);
      }
    }
  }

  /** the ring on the surface where the spray would land (the nozzle's size): a can in the hands, aimed at what takes paint */
  private stepSprayRing(): void {
    const ring = this.sprayRing;
    if (ring) ring.visible = false;
    const held = this.seated ? null : this.player.held;
    const t = this.player.target;
    const u = carEnvUniforms;
    if (held?.kind !== 'tool' || held.tool.kind !== 'spray' || t?.kind !== 'paint' || sprayLeft(held.tool) <= 0) {
      u.uBrushOn.value = 0;
      this.heldThing.aimSpray(null);
      return;
    }
    // the brush's shadow where the paint goes (docs/V3/plan/hands.md §六): its size, the can's colour; its rim
    // warns when what it is on is rusty or dirty (the paint will not hide dirt; rust comes back through it)
    const a = t.aim;
    const p = a.inst ?? a.v?.build ?? null;
    u.uBrushOn.value = 1;
    u.uBrushC.value.copy(a.point);
    u.uBrushN.value.copy(a.normal);
    u.uBrushR.value = nozzleOf(held.tool).r;
    u.uBrushColor.value.setHex(paintHex(held.tool.colour ?? 0));
    u.uBrushWarn.value = p && (p.rust >= 0.3 || p.dirt >= 0.3 || (p.crust ?? 0) >= 0.3) ? 1 : 0;
    // the can held up to it: 0.37 m off, 0.30 m while spraying, the nozzle square to it (Nomad Drive's)
    this.heldThing.aimSpray(a.point, a.normal, !!this.player.spraying);
  }

  /** after a reload: the parts marked as painted take their coats back from the store */
  private async restoreCoats(): Promise<void> {
    const cs = this.coats;
    if (!cs) return;
    for (const v of this.vehicles) {
      for (const p of v.view.grimeParts()) {
        const own = p.inst ?? (p.owner === 'body' ? v.build : null);
        if (!own?.coat || cs.get(p.key)) continue;
        const size = Math.max(64, Math.floor(p.size / 2));
        const kept = await keptMask(`${p.key}:coat`, size);
        const o = this.grimeOwnerOf(v, p.owner);
        if (!o || cs.get(p.key)) continue;
        if (!kept) {
          own.coat = false;
          continue;
        }
        cs.open(o, kept.texels, size).changed = false;
        v.view.setGrimeHeld(p.owner, true);
      }
    }
    for (const l of this.loose.list) {
      for (const p of this.loose.grimeParts(l)) {
        if (!p.inst.coat || cs.get(p.inst.uid)) continue;
        const size = Math.max(64, Math.floor(p.size / 2));
        const kept = await keptMask(`${p.inst.uid}:coat`, size);
        const o = this.grimeOwnerOf(null, p.owner, l);
        if (!o) continue;
        if (!kept) {
          p.inst.coat = false;
          continue;
        }
        cs.open(o, kept.texels, size).changed = false;
        this.loose.setGrimeHeld(l.uid, true);
      }
    }
  }

  /** every frame: the mist out of the nozzle and over the surface, the hiss, the can shaken when it is taken up */
  private stepSpray(dt: number): void {
    const held = this.player.held;
    const can = held?.kind === 'tool' && held.tool.kind === 'spray' ? held.tool : null;
    const f = this.foley;
    if (can && f && !this.warmedSpray) {
      this.warmedSpray = true;
      f.warm(['spray_rattle', 'spray_start', 'spray_sputter', 'paint_done'] as FoleyShot[]);
      f.warm(['spray_hiss'] as FoleyLoop[]);
    }
    // a can taken up (with paint in it): shaken, the ball rattling, once in a while
    if ((can?.uid ?? '') !== this.heldCanUid) {
      this.heldCanUid = can?.uid ?? '';
      if (can && !this.seated && sprayLeft(can) > 0 && this.time - (this.shookAt.get(can.uid) ?? -1e9) > 30) {
        this.shookAt.set(can.uid, this.time);
        this.heldThing.shake();
        this.sound('spray_rattle', 0.9);
      }
    }
    const s = this.seated ? null : this.player.spraying;
    if (s && can) {
      if (!this.sprayWas) this.sound('spray_start', 1);
      // (the hiss a little lower as the can empties: the pressure falls)
      const fill = sprayLeft(can) / SPRAY_TIERS[sprayTier(can)].capacity;
      this.loopFor('spray_hiss', 1, 0.9 + 0.1 * fill);
      const noz = this.heldThing.nozzleWorld(this.nozV, this.nozD);
      if (noz && this.mist) {
        this.canUp.set(0, 1, 0).applyQuaternion(this.heldThing.root.quaternion);
        this.mist.emit(dt, noz, this.nozD, this.canUp, s.aim.point, s.aim.normal, paintHex(can.colour ?? 0), fill);
      }
      if (sprayLeft(can) <= 0) this.sound('spray_sputter', 1);
    } else if (this.player.sprayDry) this.sound('spray_sputter', 0.8);
    this.sprayWas = !!(s && can && sprayLeft(can) > 0);
    this.mist?.update(dt);
  }

  /** the vehicles made ready to scrub (their measure's programs compiled), and the meshes whose ray grids are still to build */
  private readonly scrubReady = new Set<ModVehicle>();
  private readonly gridQueue: THREE.Mesh[] = [];

  private readyScrub(): void {
    const g = this.grime;
    if (!g) return;
    const w = this.player.walker;
    for (const v of this.vehicles) {
      if (this.scrubReady.has(v) || Math.hypot(v.sim.px - w.x, v.sim.pz - w.z) > 8) continue;
      this.scrubReady.add(v);
      const parts = v.view.grimeParts();
      for (const p of parts) this.gridQueue.push(...p.meshes);
      // (the body and a panel between them have every material a measure draws)
      for (const p of [parts.find((x) => x.kind === 1), parts.find((x) => x.kind === 0 && x.owner.startsWith('p:'))]) {
        const o = p ? this.grimeOwnerOf(v, p.owner) : null;
        if (o) void g.prewarm(o);
      }
    }
    // two meshes' grids a frame
    for (let i = 0; i < 2 && this.gridQueue.length; i++) triGrid(this.gridQueue.shift()!.geometry);
  }

  /** where the scrubbing tool sits: its working face on the point, turned to the stroke and the surface */
  private scrubPose(sc: Scrub, cam: THREE.Camera): { pos: THREE.Vector3; q: THREE.Quaternion; at: THREE.Vector3 } | null {
    const h = sc.hit;
    const held = this.player.held;
    if (!h || held?.kind !== 'tool') return null;
    const n = h.normal.clone();
    const toEye = cam.position.clone().sub(h.point);
    if (n.dot(toEye) < 0) n.negate();
    const d = sc.dir.clone().addScaledVector(n, -sc.dir.dot(n));
    if (d.lengthSq() < 1e-6) d.set(0, 1, 0).cross(n);
    d.normalize();
    // (the handle towards the eye: the tool pushes away along the stroke's line, whichever way it goes)
    if (d.dot(toEye) > 0) d.negate();
    const x = new THREE.Vector3();
    const y = new THREE.Vector3();
    const z = new THREE.Vector3();
    let at: THREE.Vector3;
    const wiggle = 0.05 * Math.sin(this.time * 23) * Math.min(1, sc.speed);
    if (held.tool.kind === 'scraper') {
      // the blade's edge on the point, leaning into the surface (the models' +x the working end, +y up)
      const t = 0.5;
      x.copy(d).multiplyScalar(Math.cos(t)).addScaledVector(n, -Math.sin(t)).normalize();
      y.copy(n).multiplyScalar(Math.cos(t)).addScaledVector(d, Math.sin(t)).normalize();
      z.crossVectors(x, y);
      at = this.heldThing.marker('M_edge') ?? new THREE.Vector3(0.13, 0, 0);
    } else if (held.tool.kind === 'brush') {
      // the bristles on it, the block across the stroke
      y.copy(n);
      x.crossVectors(n, d).normalize();
      z.crossVectors(x, y);
      at = this.heldThing.marker('M_face') ?? new THREE.Vector3(0.08, 0, 0);
    } else {
      // the sponge flat on it
      y.copy(n);
      x.copy(d);
      z.crossVectors(x, y);
      at = new THREE.Vector3(0, 0, 0);
    }
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
    q.premultiply(new THREE.Quaternion().setFromAxisAngle(n, wiggle));
    return { pos: h.point.clone().addScaledVector(n, 0.0015), q, at };
  }

  /** the scrub's ring at the tool (how clean that piece is) and the mouse's point */
  private showScrub(cam: THREE.Camera): void {
    const hud = (this.scrubHud ??= new ScrubHud(this.ui.root));
    const sc = this.player.scrub;
    const held = this.player.held;
    const s = this.ui.hudScale;
    let at: { x: number; y: number } | null = null;
    let what: { key: string; name: string; clean: number; done: boolean } | null = null;
    let cursor: { x: number; y: number } | null = null;

    if (!this.seated && !this.listV && this.tabAt < 0 && !this.menuOpen && !this.isModalBlocked()) {
      if (sc && held?.kind === 'tool') {
        const h = sc.hit;
        if (h) {
          const c = this.cleaning.get(h.key);
          const unit = this.unitOfHit(h);
          const u = c ? this.unitLeft(c, unit) : null;
          const brush = held.tool.kind === 'brush';
          const left = u ? (brush ? (u.rustWas > 2.5 ? u.rust : u.dirt) : u.dirtWas > 2.5 ? u.dirt : 0) : 1;
          const m = this.grime?.get(h.key);
          const done = !!m && (brush ? m.doneRust.has(unit) : m.doneDirt.has(unit));
          this.scrubHudWhat.key = `${h.key}:${unit}`;
          this.scrubHudWhat.name = h.label;
          this.scrubHudWhat.clean = c || !m ? (u ? 1 - left : this.figuresClean(h) ? 1 : 0) : 0;
          this.scrubHudWhat.done = done || (u ? left <= 0.08 : this.figuresClean(h));
          what = this.scrubHudWhat;
          this.scrubHudProj.copy(h.point).project(cam);
          if (this.scrubHudProj.z <= 1) {
            this.scrubHudAt.x = (((this.scrubHudProj.x + 1) / 2) * window.innerWidth) / s;
            this.scrubHudAt.y = (((1 - this.scrubHudProj.y) / 2) * window.innerHeight) / s;
            at = this.scrubHudAt;
          }
        }
        this.scrubHudCursor.x = (((sc.cursor.x + 1) / 2) * window.innerWidth) / s;
        this.scrubHudCursor.y = (((1 - sc.cursor.y) / 2) * window.innerHeight) / s;
        cursor = this.scrubHudCursor;
      } else if (this.toolScrubHit) {
        const h = this.toolScrubHit;
        const mode = this.toolScrubMode ?? (held?.kind === 'item' && held.item.item === 'nd_polisher' ? 'polish' : 'grind');
        if (mode === 'polish') {
          const polish = Math.max(0, Math.min(1, h.inst ? (h.inst.polish ?? 0) : (h.v?.build.polish ?? 0)));
          this.scrubHudWhat.key = `${h.key}:polish`;
          this.scrubHudWhat.name = h.label;
          this.scrubHudWhat.clean = polish;
          this.scrubHudWhat.done = polish >= 0.99;
        } else {
          const c = this.cleaning.get(h.key);
          const unit = this.unitOfHit(h);
          const u = c ? this.unitLeft(c, unit) : null;
          const m = this.grime?.get(h.key);
          let clean: number;
          let done: boolean;
          if (u) {
            const hasDirt = u.dirtWas > 2.5;
            const hasRust = u.rustWas > 2.5;
            const dirtRem = hasDirt && !m?.doneDirt.has(unit) ? u.dirt : 0;
            const rustRem = hasRust && !m?.doneRust.has(unit) ? u.rust : 0;
            const left = Math.max(dirtRem, rustRem);
            done = (!hasDirt || !!m?.doneDirt.has(unit)) && (!hasRust || !!m?.doneRust.has(unit));
            clean = done ? 1 : 1 - left;
            if (!done && left <= 0.08) done = true;
          } else {
            const figClean = this.figuresClean(h);
            clean = c || !m ? (figClean ? 1 : 0) : 0;
            done = figClean;
          }
          this.scrubHudWhat.key = `${h.key}:${unit}`;
          this.scrubHudWhat.name = h.label;
          this.scrubHudWhat.clean = clean;
          this.scrubHudWhat.done = done;
        }
        what = this.scrubHudWhat;
        this.scrubHudProj.copy(h.point).project(cam);
        if (this.scrubHudProj.z <= 1) {
          this.scrubHudAt.x = (((this.scrubHudProj.x + 1) / 2) * window.innerWidth) / s;
          this.scrubHudAt.y = (((1 - this.scrubHudProj.y) / 2) * window.innerHeight) / s;
          at = this.scrubHudAt;
        }
      }
    }
    hud.show(at, what, cursor);
  }

  /** is what the tool is on clean by its figures (no mask) */
  private figuresClean(h: ScrubHit): boolean {
    const i = h.inst;
    const b = h.v?.build;
    const f = i ? i.dirt + (i.crust ?? 0) + i.rust : b ? b.dirt + (b.crust ?? 0) + b.rust : 0;
    return f < 0.05;
  }

  // ------------------------------------------------------------------ the generator's engine

  private genVoice: EngineVoice | null = null;
  /** the generator's own bank (gen_d1), or the mower's single while that is not there */
  private genBank = '';
  private readonly listenV = new THREE.Vector3();
  /** D8: last audible generator distance (m), world XZ, owning plan XZ & running state so >25 m silent stops never trigger EngineVoice shutdown oneshot */
  private lastGenDist = Infinity;
  private lastGenWorldX = NaN;
  private lastGenWorldZ = NaN;
  private lastGenPlanX = NaN;
  private lastGenPlanZ = NaN;
  private genWasRunning = false;
  private readonly genSpotTmp = { x: 0, z: 0 };

  private clearGenTracking(): void {
    this.genWasRunning = false;
    this.lastGenDist = Infinity;
    this.lastGenWorldX = NaN;
    this.lastGenWorldZ = NaN;
    this.lastGenPlanX = NaN;
    this.lastGenPlanZ = NaN;
  }

  genSound(
    s: { running: boolean; cranking: boolean; rpm: number; load: number; at: THREE.Vector3; stalled?: boolean } | null,
    planSpot?: { readonly x: number; readonly z: number } | null,
  ): void {
    const ctx = this.audio.context;
    const out = this.audio.output;
    if (!ctx || !out) return;
    if (!s) {
      if (!this.genVoice) {
        this.clearGenTracking();
        return;
      }
      // D8: measure live horizontal distance against owning generator center (matching workshop.ts isWithinGeneratorAlertRadius),
      // falling back to last exhaust marker world XZ when called directly without planSpot.
      const hasPlan = Number.isFinite(this.lastGenPlanX) && Number.isFinite(this.lastGenPlanZ);
      const gx = hasPlan ? this.lastGenPlanX : this.lastGenWorldX;
      const gz = hasPlan ? this.lastGenPlanZ : this.lastGenWorldZ;
      const withinAlert =
        Number.isFinite(gx) && Number.isFinite(gz)
          ? isWithinGeneratorAlertRadius(this.wsEye.x, this.wsEye.z, gx, gz)
          : this.lastGenDist <= GENERATOR_ALERT_RADIUS_M;
      if (!withinAlert || (!hasPlan && this.lastGenDist > GENERATOR_ALERT_RADIUS_M)) {
        this.genVoice.dispose();
        this.genVoice = null;
        this.clearGenTracking();
        return;
      }
      const liveDist = Number.isFinite(gx) && Number.isFinite(gz) ? Math.hypot(this.wsEye.x - gx, this.wsEye.z - gz) : this.lastGenDist;
      const dist = Math.max(1, Number.isFinite(this.lastGenDist) ? Math.max(this.lastGenDist, liveDist) : liveDist);
      this.genWasRunning = false;
      this.genVoice.update({ engineId: this.genBank, rpm: 0, load: 0, throttle: 0, running: false, cranking: false, inside: false, doorsOpen: 1, distance: dist, stalled: false });
      return;
    }
    const cam = this.core.camera.getWorldPosition(this.listenV);
    const d = Math.max(0.5, cam.distanceTo(s.at));
    const hasSpot = !!planSpot && Number.isFinite(planSpot.x) && Number.isFinite(planSpot.z);
    // D8: never emit a distant (> 25 m) generator stall/shutdown oneshot (strictly agrees with workshop.ts plan.generator check)
    const stallOutside = hasSpot
      ? !isWithinGeneratorAlertRadius(this.wsEye.x, this.wsEye.z, planSpot!.x, planSpot!.z)
      : d > GENERATOR_ALERT_RADIUS_M;
    if (s.stalled && !s.running && !s.cranking && stallOutside) {
      if (this.genVoice) {
        this.genVoice.dispose();
        this.genVoice = null;
      }
      this.clearGenTracking();
      return;
    }
    if (!this.genVoice) {
      this.genVoice = new EngineVoice(ctx, this.audio.vehicleBus ?? out);
      this.genBank = 'eng_mower';
      void loadBank(ctx, 'gen_d1').then(
        () => (this.genBank = 'gen_d1'),
        () => undefined,
      );
    }
    const o = this.core.origin;
    this.lastGenDist = d;
    this.lastGenWorldX = s.at.x + o.x;
    this.lastGenWorldZ = s.at.z + o.z;
    this.lastGenPlanX = hasSpot ? planSpot!.x : NaN;
    this.lastGenPlanZ = hasSpot ? planSpot!.z : NaN;
    this.genWasRunning = s.running;
    // (heard through the wall from inside, the doors shut: duller and quieter)
    const inside = this.place === 'garage' && (this.seamless ? this.indoors() : this.player.walker.x < 7) && !this.seated;
    const shut = inside && !(this.garage?.doorsOpen?.() ?? true);
    // (the rack follows the load: light running sounds light, the recycler's grinding loads it)
    this.genVoice.update({ engineId: this.genBank, rpm: s.rpm, load: s.load, throttle: s.running ? s.load : 0, running: s.running, cranking: s.cranking, inside: shut, doorsOpen: shut ? 0.25 : 1, distance: d + (shut ? 4 : 0), starterRate: 1, stalled: s.stalled ?? false });
  }

  /** start the loops asked for this frame, stop the rest; the horn of the vehicle in focus */
  private updateFoley(): void {
    const f = this.foley;
    if (!f) return;
    const w = this.warmQueue.shift();
    if (w) {
      f.warm([w[0]], w[1]);
      f.warmCues(cueKeys(w[0], w[1]));
    }
    // the wrench turns while a part goes on or comes off
    const t = this.player.target;
    if (!this.seated && this.player.progress > 0 && t && (t.kind === 'ghost' || t.kind === 'looseSub' || ((t.kind === 'part' || t.kind === 'loose') && this.player.secondary))) this.loopsNow.set('ratchet', {});
    for (const [k, o] of this.loopsNow) {
      // (one with a level of its own, a machine heard from further off or nearer, follows it every frame)
      if (!this.loopsOn.has(k) || o.gain !== undefined) {
        if (f.start(k, o)) this.loopsOn.add(k);
      }
    }
    for (const k of [...this.loopsOn]) {
      if (this.loopsNow.has(k)) continue;
      f.stop(k);
      this.loopsOn.delete(k);
    }
    this.loopsNow.clear();
    // the hazard relay ticks as the lamps go on and off (in the car one sits in)
    const sv = this.seated;
    const blinkNow = !!sv && sv.view.blinking;
    if (sv && blinkNow !== this.wasBlinking) f.play('switch', { gain: 0.35 });
    this.wasBlinking = blinkNow;
    const d = (this.seated ?? this.focus)?.sys.dash;
    const want = d?.horn ? (d.hornSound === 'trumpet' ? 'horn_trumpet' : d.hornSound === 'air' ? 'horn_air' : 'horn_beep') : '';
    if (want !== this.hornOn) {
      if (this.hornOn) f.horn(this.hornOn, false);
      if (want) f.horn(want, true);
      this.hornOn = want;
    }
  }

  /** how far a system zooms the view on foot (GameContext.lookZoom: 1 none) */
  lookZoom = 1;
  /** how far the view on foot stands where her eyes are crouched (0 standing … 1 crouched: HerInGame.CROUCH_VIEW) */
  private crouchView = 0;
  /** how much nearer her eyes the view on foot stands than it would (drawn back inside a living space), m */
  private aheadCut = 0;
  /** the view kept on a point while the kitchen crouches one to a stove or stands one up again: for how long still (s), the point, the pitch last set and what the mouse added since */
  private keepWas = false;
  private keepT = 0;
  private keepSet = 0;
  private keepUser = 0;
  private readonly keepAt = { x: 0, y: 0, z: 0 };
  private readonly keepEye = { x: 0, y: 0, z: 0 };
  private readonly keepDir = { x: 0, y: 0, z: 0 };
  private readonly keepLook = { yaw: 0, pitch: 0 };
  /** the view drawn in on what one stands working at, and crouched to it (GameContext.workZoom, workCrouch: the kitchen's) */
  workZoom = 1;
  workCrouch = false;
  /** the systems' fires (GameContext.warmers): what each adds to the air one feels where one is */
  readonly warmers: ((x: number, z: number) => number)[] = [];

  /** the systems' sets that play the radio's songs (GameContext.addRadios) */
  private readonly radioSets: (readonly RadioSet[])[] = [];

  addRadios(sets: readonly RadioSet[]): () => void {
    if (!this.radioSets.includes(sets)) this.radioSets.push(sets);
    return () => {
      const i = this.radioSets.indexOf(sets);
      if (i >= 0) this.radioSets.splice(i, 1);
    };
  }

  /** a system's solids: the walker and the vehicles keep out of them (GameContext.addSolids; docs/ND/PLAN.md, a prefab's doors) */
  addSolids(s: SolidSource): () => void {
    this.player.addSolids(s);
    this.vehicleSolids.add(s);
    return () => {
      this.player.removeSolids(s);
      this.vehicleSolids.remove(s);
    };
  }

  /** the garage's radio and appliance sets (vehicles strictly use physical cassette decks via v3/nd-tape) */
  private updateRadio(): void {
    const ctx = this.audio.context;
    const out = this.audio.output;
    if (!ctx || !out) return;
    this.radio ??= new Radio(ctx, this.audio.musicBus ?? out);
    let level = 0;
    let song = 0;
    // the garage's own set on the tool chest, heard round the workshop (and a little from a seat)
    const set = this.garage?.radio?.();
    if (set?.on) {
      const d = Math.hypot(this.player.walker.x - set.x, this.player.walker.z - set.z);
      const l = (this.seated ? 0.03 : 0.12) / (1 + (d * d) / 12);
      if (l > level) {
        level = l;
        song = set.song;
      }
    }
    // the systems' sets (a clock radio on the motorhome's table, a record player by the road): heard as loud as a
    // car radio's from a seat close by, through the walls of the vehicle they are in from outside it
    const here = this.seated ?? this.player.aboard?.v ?? null;
    const w = this.player.walker;
    for (const sets of this.radioSets) {
      for (const s of sets) {
        const d = this.seated ? Math.hypot(this.seated.sim.px - s.x, this.seated.sim.pz - s.z) * 0.5 : Math.hypot(w.x - s.x, w.y + 1.5 - s.y, w.z - s.z);
        const walls = s.inside && s.inside !== here ? 0.3 + 0.7 * this.cabinOpen(s.inside) : 1;
        const l = (0.12 * s.loud * walls) / (1 + (d * d) / 8);
        if (l > level) {
          level = l;
          song = s.song;
        }
      }
    }
    this.radio.update({ on: level > 0.01, song, level });
  }

  /** the engine of the vehicle in focus: heard from the seat, or from where one stands */
  private updateEngineVoice(): void {
    const voice = this.voice;
    const v = this.seated ?? this.focus;
    if (!voice || !v) return;
    const d = v.sys.dash;
    const sim = v.sim;
    const ex = v.view.frame.mounts.find((m) => m.cat === 'exhaust' && v.build.parts[m.id]);
    const eng = v.view.frame.mounts.find((m) => m.cat === 'engine' && v.build.parts[m.id]);
    const engInst = eng ? v.build.parts[eng.id] : undefined;
    const inGear = sim.selector === 'D' || sim.selector === 'R';
    // the cabin is as open as its missing and open doors (and a frame that has none) make it
    const open = this.cabinOpen(v);
    const inside = this.seated === v && this.viewMode === 'cockpit';
    const dx = this.player.walker.x - sim.px;
    const dz = this.player.walker.z - sim.pz;
    const dist = this.seated === v ? (this.viewMode === 'chase' ? v.view.frame.chase.dist : 3) : Math.hypot(dx, dz);
    // from where one stands: the speed it comes towards one at (Doppler)
    const approach = this.seated === v ? 0 : (sim.vx * dx + sim.vz * dz) / Math.max(0.5, dist);
    // a worn engine misfires, a worn-out one knocks; past the red it boils over
    const cond = engInst?.cond ?? 1;
    voice.update({
      engineId: engInst?.part ?? null,
      exhaustId: ex ? v.build.parts[ex.id].part : null,
      turbo: !!engInst?.sub.turbo,
      turboSize: engInst?.sub.turbo ? turboSizeOf(engInst.sub.turbo.part) : 0,
      rpm: d.rpm,
      load: d.running ? sim.throttle * (inGear ? 1 : 0.35) : 0,
      throttle: sim.throttle,
      running: d.running,
      cranking: d.cranking,
      inside,
      doorsOpen: open,
      starterRate: Math.min(1, d.battery * 1.6),
      boost: d.boost,
      distance: Math.max(1, dist),
      approach,
      misfire: Math.max(0, Math.min(1, (0.55 - cond) / 0.45)),
      knock: Math.max(0, Math.min(1, (0.3 - cond) / 0.3)),
      steam: 0,
    });
    // the box changing gear by itself (automatic or a sequential change) clunks
    if (this.lastGear.v === v && this.lastGear.gear !== sim.gear && d.running) this.sound('shift');
    this.lastGear.v = v;
    this.lastGear.gear = sim.gear;
  }

  // ------------------------------------------------------------------ the checklist

  tutorialSteps(): BoardStep[] {
    const v = this.vehicles[0];
    if (!v) return [];
    if (this.kit === 'j5') return this.kitSteps(v);
    const b = v.build;
    // (what is in the tank against what it holds: the gauge's needle keeps a reserve under its bottom)
    const fuel = v.sys.dash.tankL > 0 ? v.sys.dash.fuelL / v.sys.dash.tankL : 0;
    const hood = v.view.hasPanel('hood') && !!b.parts.hood;
    // (the workshop's, before the car: the power, the materials, a scraper made at the bench)
    const ws = this.workshop && this.params.project === 'tutorial' ? this.workshop : null;
    const made = this.done.has('scraper');
    const steps: { id: string; text: string; done: boolean }[] = [
      ...(ws
        ? [
            { id: 'power', text: '到门外拉发电机，车库来电', done: this.done.has('power') || ws.power },
            { id: 'scrap', text: '旧零件箱丢进回收台，攒 70 废料', done: made || this.stock.scrap >= 70 },
            { id: 'scraper', text: '在工作台做一把清理铲', done: made },
            { id: 'windscreen', text: '拿清理铲刮干净挡风玻璃', done: this.done.has('windscreen') || this.windscreenClean() },
          ]
        : []),
      ...(hood || this.done.has('hood') ? [{ id: 'hood', text: '打开引擎盖', done: this.done.has('hood') || (!!b.parts.battery && !!b.parts.engine) }] : []),
      { id: 'battery', text: '装上电瓶', done: !!b.parts.battery },
      { id: 'wheels', text: '装上两个车轮', done: !!b.parts.hub_FL && !!b.parts.hub_RR },
      { id: 'engine', text: '装上发动机', done: !!b.parts.engine },
      { id: 'fuel', text: '用油桶加油', done: fuel > 0.04 },
      // (what was opened is shut again before the road: an open bonnet fills the windscreen)
      ...(hood || this.done.has('hood') ? [{ id: 'shut', text: '关上引擎盖', done: this.done.has('shut') }] : []),
      // (a workshop with doors to open: the button beside them)
      ...(this.garage?.doorsOpen || this.done.has('door') ? [{ id: 'door', text: '按门边的按钮，打开大门', done: this.done.has('door') || !!this.garage?.doorsOpen?.() }] : []),
      { id: 'seat', text: '坐进驾驶座', done: this.seated === v || this.done.has('seat') },
      { id: 'start', text: '打火', done: v.sys.running || this.done.has('start') },
      { id: 'drive', text: '松手刹，开出车库', done: this.place === 'road' },
    ];
    // (a step once done stays done — a part taken off again, back in the workshop: the list does not go back, docs/V3/plan/prompts.md 定案 4)
    for (const s of steps) {
      if (s.done) this.done.add(`step:${s.id}`);
      else if (this.done.has(`step:${s.id}`)) s.done = true;
    }
    return steps;
  }

  /** how many of the start's junk have gone into the recycler (J5's board) */
  private junkIn(): number {
    let n = 0;
    while (this.done.has(`junk:${n + 1}`)) n++;
    return n;
  }

  /**
   * J5's board (core/modcar/startKit.ts): the workshop's four steps first (the power, the junk into the recycler,
   * the scraper made, the windscreen scraped), then the car's — to start, to drive — and the way out (the doors,
   * the seat, the key, the road); last, not in the way of the road, what makes it a car. Each car step done when
   * its mounts are filled (the wheels four of four), the water when the radiator holds 60 % of what it takes, the
   * fuel when the tank shows any; a step once done stays done (docs/V3/plan/prompts.md 定案 4).
   */
  private kitSteps(v: ModVehicle): BoardStep[] {
    const b = v.build;
    const ws = this.workshop && this.params.project === 'tutorial' ? this.workshop : null;
    const made = this.done.has('scraper');
    const steps: BoardStep[] = [];
    if (ws) {
      // (the old jacket and shoes on the bench: one wakes in the nightdress — Arctic Drive's 穿好衣服 first)
      const worn = (this.player.worn.jacket ? 1 : 0) + (this.player.worn.shoes ? 1 : 0);
      steps.push({ id: 'clothes', group: 'prep', text: `穿上外套和鞋（${worn}/2）`, short: '穿衣服', n: worn, of: 2, done: worn >= 2 });
      const n = Math.min(START_JUNK.length, this.junkIn());
      steps.push({ id: 'power', group: 'prep', text: '拉发电机，车库来电', short: '来电', done: this.done.has('power') || ws.power });
      steps.push({ id: 'scrap', group: 'prep', text: `两个零件箱和坏电视丢进回收台（${n}/${START_JUNK.length}）`, short: '回收', n, of: START_JUNK.length, done: made || n >= START_JUNK.length });
      steps.push({ id: 'scraper', group: 'prep', text: '在工作台做一把清理铲', short: '清理铲', done: made });
      steps.push({ id: 'windscreen', group: 'prep', text: '刮干净挡风玻璃', short: '挡风玻璃', done: this.done.has('windscreen') || this.windscreenClean() });
    }
    for (const k of kitStepsOf(this.rough)) {
      if (k.mounts) {
        const n = mountsFilled(b, k.mounts);
        const of = k.mounts.length;
        steps.push({ id: k.id, group: k.group, text: `装上${k.name.zh}${of > 1 ? `（${n}/${of}）` : ''}`, short: k.name.zh, n, of, done: n >= of });
      } else if (k.id === 'water') {
        const r = b.parts.radiator;
        const cap = r ? (partDef(r.part).radiator?.coolantL ?? 1) : 1;
        steps.push({ id: k.id, group: k.group, text: '水箱加水', short: '加水', done: !!r && (r.fluids.coolantL ?? 0) >= WATER_FULL * cap });
      } else steps.push({ id: k.id, group: k.group, text: '用油桶加油', short: '加油', done: (v.sys.dash.tankL > 0 ? v.sys.dash.fuelL / v.sys.dash.tankL : 0) > 0.04 });
    }
    steps.push({ id: 'door', group: 'go', text: '按门边的按钮，打开大门', short: '开大门', done: this.done.has('door') || !!this.garage?.doorsOpen?.() });
    steps.push({ id: 'seat', group: 'go', text: '坐进驾驶座', short: '上车', done: this.seated === v || this.done.has('seat') });
    steps.push({ id: 'start', group: 'go', text: '打火', short: '打火', done: v.sys.running || this.done.has('start') });
    steps.push({ id: 'drive', group: 'go', text: '松手刹，开出车库', short: '开出去', done: this.place === 'road' });
    // (the car's: last — on the board, not in the way of the road)
    const car = steps.filter((x) => x.group === 'car');
    const rest = steps.filter((x) => x.group !== 'car');
    const out = [...rest, ...car];
    for (const st of out) {
      if (st.done) this.done.add(`step:${st.id}`);
      else if (this.done.has(`step:${st.id}`)) st.done = true;
    }
    return out;
  }

  /** J5: the car can start and drive (the board's first two groups done, or once were): the doors open */
  private kitReady(): boolean {
    if (this.kit !== 'j5' || this.done.has('ready')) return true;
    const steps = this.tutorialSteps();
    const ok = steps.length > 0 && steps.every((st) => st.done || (st.group !== 'start' && st.group !== 'drive'));
    if (ok) this.done.add('ready');
    return ok;
  }

  /** why a thing must not go into the recycler: a part the project car still has an empty place for (J5's start) */
  neededPart(h: NonNullable<Held>): Text | null {
    if (this.kit !== 'j5' || h.kind !== 'part' || this.place !== 'garage') return null;
    const v = this.vehicles[0];
    if (!v) return null;
    const cat = partDef(h.inst.part).cat;
    const empty = v.view.frame.mounts.some((m) => m.cat === cat && !v.build.parts[m.id]);
    return empty ? { zh: '车上要用', en: 'The car needs it' } : null;
  }

  /** the board's heading in the corner: J5's group of the step now and how far it is (能发动 2/7); the classic one's name */
  private boardTitle(steps: BoardStep[], now: number): string {
    const st = steps[now];
    if (this.kit !== 'j5' || !st?.group || st.group === 'prep') return '让「方糖」跑起来';
    const g = KIT_GROUPS.find((x) => x.id === st.group);
    const of = steps.filter((x) => x.group === st.group);
    return `${g?.name.zh ?? ''} ${of.filter((x) => x.done).length}/${of.length}`;
  }

  private checkTutorial(): void {
    const v = this.vehicles[0];
    if (!v) return;
    if (this.garage?.doorsOpen?.()) this.done.add('door');
    if (this.workshop?.power) this.done.add('power');
    if (v.view.panelOpen('hood') > 0.6 || (v.view.hasPanel('hood') && !v.build.parts.hood)) this.done.add('hood');
    // shut once what goes under it is in (or there is no bonnet left to shut)
    const under = !!v.build.parts.battery && !!v.build.parts.engine;
    if (this.done.has('hood') && under && (v.view.panelOpen('hood') < 0.05 || !v.build.parts.hood)) this.done.add('shut');
    if (this.seated === v) this.done.add('seat');
    // sat behind an open bonnet: say why the road cannot be seen (once)
    if (this.seated === v && v.view.panelOpen('hood') > 0.5 && !this.done.has('hoodWarned')) {
      this.done.add('hoodWarned');
      this.ui.say('引擎盖还开着', 3);
    }
    if (v.sys.running) this.done.add('start');
  }

  // ------------------------------------------------------------------ the frame

  private readonly modEnvScratch: ModEnv = {
    ambientC: 15,
    dark: false,
    rain: 0,
    wet: 0,
    sun: 1,
    surface: undefined,
    hour: 12,
    hoodOpen: false,
    domeOn: false,
    deferPower: true,
  };
  private readonly powerEnvScratch = { ambientC: 15, sun: 1, domeOn: false };

  private solarFactor(): number {
    const sky = this.env.sky as unknown as { daylight?: number };
    const daylight = sky.daylight ?? 1;
    const cloud = this.env.state.cloud ?? 0;
    return Math.max(0, daylight * (1 - 0.65 * cloud));
  }

  modEnv(v: ModVehicle): ModEnv {
    const e = this.env;
    let surface: number | undefined;
    for (const w of v.sim.wheels) if (w.contact) surface = w.surface;
    const out = this.modEnvScratch;
    out.ambientC = e.state.temp;
    out.dark = e.dark;
    out.rain = e.state.rain;
    out.wet = e.state.wetness;
    out.sun = this.solarFactor();
    out.surface = surface;
    out.hour = e.clock.hourAt(this.time);
    out.hoodOpen = !v.build.parts.hood || v.view.panelOpen('hood') > 0.35;
    out.domeOn = v.domeOn;
    out.deferPower = true;
    return out;
  }

  /** live ambient/solar/dome-light environment for Power.step single-settlement ledger (zero-alloc) */
  powerEnvOf(v: ModVehicle): { ambientC: number; sun: number; domeOn: boolean } {
    const out = this.powerEnvScratch;
    out.ambientC = this.env.state.temp;
    out.sun = this.solarFactor();
    out.domeOn = v.domeOn;
    return out;
  }

  /** v8: 3-zone ambient perish band sampled every 10 s with 1.5°C hysteresis; zero per-frame alloc */
  private perishSampleT = 10;
  private perishBand: PerishBand = 'normal';

  /** Rebase freshness of all loaded items (hands, worn, loose & nested containers) before changing perish scale or temp band */
  rebaseLoadedFresh(nextScale?: number, nextBand: PerishBand = this.perishBand): void {
    const cur = perishEnv();
    const scale = nextScale ?? cur.scale;
    const nowS = this.clock.worldSeconds;
    const all: ItemInstance[] = [];
    for (const s of this.player.slots) if (s?.kind === 'item') all.push(s.item);
    for (const w of Object.values(this.player.worn)) if (w) all.push(w);
    if (this.player.pack) all.push(this.player.pack);
    if (this.player.lamp) all.push(this.player.lamp);
    for (const l of this.loose.list) if (l.item) all.push(l.item);
    setPerishEnv(nextBand, scale);
    this.perishBand = nextBand;
    rebaseAllFresh(all, nowS);
  }

  private stepPerishEnv(dt: number): void {
    this.perishSampleT += dt;
    if (this.perishSampleT < 10) return;
    this.perishSampleT = 0;
    const next = stepPerishBand(this.env.state.temp, this.perishBand);
    if (next !== this.perishBand) {
      this.rebaseLoadedFresh(undefined, next);
    }
  }

  /** Cool detached hot engines across ground (fast + smoke > 55%), vehicle cargo (slow, no smoke), and player hands (slow, no smoke) */
  private stepLooseEngines(dt: number): void {
    const wet = this.env.state.rain > 0.1 || this.env.state.snow > 0.1;
    const amb = this.env.state.temp;
    for (const l of this.loose.list) {
      const p = l.part;
      if (!p || !partDef(p.part).engine) continue;
      const h = engineHeatOf(p);
      if (!l.riding) {
        if (h > 0 || p.tempC !== undefined) coolLooseEngine(p, dt, wet, 'ground', amb);
        this.engineVfx.stepLooseEngine(dt, l.obj, l.x, l.y, l.z, engineHeatOf(p), wet);
      } else if (h > 0 || p.tempC !== undefined) {
        coolLooseEngine(p, dt, false, 'cargo', amb);
      }
    }
    for (const s of this.player.slots) {
      if (s?.kind !== 'part' || !partDef(s.inst.part).engine) continue;
      if (engineHeatOf(s.inst) > 0 || s.inst.tempC !== undefined) coolLooseEngine(s.inst, dt, false, 'hand', amb);
    }
  }

  private handbrakeKey(_dt: number, down: boolean, v: ModVehicle): number {
    if (down && !this.hbWasDown) {
      if (!v.sys.hasPart('handbrake')) {
        this.player.flashWhy('没有手刹');
      } else {
        v.sim.setParkBrake(v.sim.parkBrake <= 0);
        this.sound('ratchet');
      }
    }
    this.hbWasDown = down;
    return 0;
  }

  /** the render alpha of this frame (GameContext.renderAlpha) */
  renderAlpha = 1;

  /** what the systems do where a shovel went into bare ground (GameContext.dug) */
  readonly dug: ((x: number, y: number, z: number) => void)[] = [];
  /** the systems' rules against starting an engine (GameContext.startBlockers) */
  readonly startBlockers: ((v: ModVehicle) => { zh: string; en: string } | null)[] = [];
  /** what feeds the electric things riding in the vehicles (GameContext.powerAt: the power module's) */
  readonly powerAt: ((l: Loose) => 'on' | 'flat' | null | undefined)[] = [];
  /** systems hooked into sleep / world-clock skips (GameContext.onTimeSkip) */
  readonly onTimeSkip: ((seconds: number, daylightFrac: number, ambientC: number) => void)[] = [];

  /** why this vehicle's engine may not start now (a system's rule), or null */
  startWhy(v: ModVehicle): { zh: string; en: string } | null {
    for (const f of this.startBlockers) {
      const w = f(v);
      if (w) return w;
    }
    return null;
  }

  /** the key turned on a vehicle a rule keeps from starting: its why flashed, true (CockpitHost.blockedStart) */
  blockedStart(v: ModVehicle): boolean {
    const w = this.startWhy(v);
    if (w) this.player.flashWhy(w.zh);
    return !!w;
  }

  /** a vehicle of the world's made one's own (GameContext.claimVehicle: a trailer hitched) */
  claimVehicle(v: ModVehicle): void {
    this.wrecks?.claim(v);
  }

  step(dt: number, alpha?: number): void {
    this.renderAlpha = alpha ?? 1;
    this.reconcileSeatState?.();
    // (one world with the workshop in it: in its yard or out on the road is only where one is)
    if (this.seamless) {
      const sv = this.seated;
      const was = this.place;
      this.place = onPlot(sv ? sv.sim.px : this.player.walker.x, sv ? sv.sim.pz : this.player.walker.z) ? 'garage' : 'road';
      if (sv && was === 'garage' && this.place === 'road' && !this.saidOnRoad) {
        this.saidOnRoad = true;
        // (out on the road: nothing said — docs/V3/plan/prompts.md §五)
      }
    }
    this.input.update(dt);
    this.pad.update(this.padHost());
    this.padFeel(dt);
    this.applyAssists();
    this.time += dt;
    this.playS += dt;
    {
      // the compendium's record: what is driven and how far, what is in the hands
      const dv = this.seated;
      const h = this.player.held;
      this.journal.step(dt, dv ? dv.view.frame.id : null, dv ? Math.abs(dv.sim.speed) : 0, h?.kind === 'item' ? h.item : null, ((this.clock as unknown as { day?: number }).day ?? 0) + 1);
    }
    // and every half minute
    if (this.params.keep && (this.saveT += dt) > 30) {
      this.saveT = 0;
      this.save();
    }
    // … and as a place by the road is left behind (docs/V3/plan/finish.md §十四: 离开一个地点时)
    if (this.params.keep && this.world && this.place === 'road' && (this.siteT += dt) > 1) {
      this.siteT = 0;
      const s = this.roadS;
      if (this.atSite === null) {
        this.siteList.length = 0;
        for (const site of this.world.sites.between(s - 45, s + 45, this.siteList)) {
          // between() yields broad-phase slots, including places never reached.
          // Only an actual arrival may later trigger a departure autosave.
          if (Math.abs(site.s - s) > 45) continue;
          this.atSite = site.s;
          break;
        }
      } else if (Math.abs(s - this.atSite) > 120) {
        this.atSite = null;
        this.saveT = 0;
        this.save();
      }
    }
    // the V3 systems, before the body, the player and the vehicles are stepped
    this.systems.preStep(dt, this);
    // Sync active keybind context (foot vs drive) and sensitivity mode (on-foot vs cab/zoom)
    getActiveKeybinds().seatedContext = !!this.seated;
    this.input.lookScale = this.effectiveLookScale();
    // Sprint: toggle or hold per user settings
    const shiftDown = this.input.isActionDown('sprint');
    if (this.settings.sprintMode === 'hold') {
      this.sprintToggle = !this.seated && !this.listV && shiftDown && canSprint(this.body);
    } else {
      if (!this.seated && !this.listV && shiftDown && !this.shiftWasDown) this.sprintToggle = !this.sprintToggle;
      const moveIn = Math.hypot(this.input.walk.forward, this.input.walk.right) > 0.05;
      if (this.seated || (!moveIn && !shiftDown) || !canSprint(this.body)) this.sprintToggle = false;
    }
    this.shiftWasDown = shiftDown;
    const shift = this.sprintToggle || this.pad.run;
    this.stepBody(dt, shift);
    {
      // D8: pass live seated vehicle position (never stale walker eye) while driving away from a workshop generator
      const sv = this.seated;
      if (sv) {
        this.wsEye.set(sv.sim.px, sv.sim.py + 1.2, sv.sim.pz);
      } else {
        const e = this.player.walker.eye(this.eyeP);
        this.wsEye.set(e.x, e.y, e.z);
      }
      this.genAsked.clear();
      for (const [, r] of this.roadShops) this.core.place(r.root, 0, 0, 0);
      for (const w of this.allWorkshops()) w.update(dt, this.wsEye);
      if (this.workshop && this.garage) this.garage.power = this.workshop.power;
      // (the generators: the nearest one running is heard, else silent / nearby run-down; measured against wsEye & plan.generator for exact D8 25 m agreement)
      let best: Parameters<ModGame['genSound']>[0] = null;
      let hasBestSpot = false;
      let bd = Infinity;
      const o = this.core.origin;
      for (const [ws, st] of this.genAsked.entries()) {
        if (!st) continue;
        const rs = this.roadShops.get(ws);
        const gx = rs ? rs.genX : ws === this.workshop ? WORKSHOP_PLAN.generator.x : st.at.x + o.x;
        const gz = rs ? rs.genZ : ws === this.workshop ? WORKSHOP_PLAN.generator.z : st.at.z + o.z;
        const d = Math.hypot(this.wsEye.x - gx, this.wsEye.z - gz);
        if (d < bd) {
          bd = d;
          best = st;
          this.genSpotTmp.x = gx;
          this.genSpotTmp.z = gz;
          hasBestSpot = true;
        }
      }
      if (this.genAsked.size) this.genSound(best, hasBestSpot ? this.genSpotTmp : null);
      else if (this.genVoice) this.genSound(null);
    }
    this.stepGrime(dt);
    // the wrecks by the road: the ones within reach there, the ones far behind gone (kept as they were left)
    if (this.world) {
      this.wrecks ??= new Wrecks(this.wreckHost(), this.restore?.wrecks);
      const sv = this.seated;
      this.wrecks.update(dt, sv ? sv.sim.px : this.player.walker.x, sv ? sv.sim.pz : this.player.walker.z);
      // the places by the road: their containers, pumps and things lying about, while one is by them
      this.places ??= new Places(this.placesHost(), this.restore?.places);
      this.places.update(dt, sv ? sv.sim.px : this.player.walker.x, sv ? sv.sim.pz : this.player.walker.z);
      // (a pump filling a vehicle: its flap open, the nozzle out of its hook and in the filler)
      const noz = this.places.nozzle();
      let to: Parameters<SiteArt['pumpNozzle']>[0] = null;
      if (noz) {
        noz.v.view.capOpen = true;
        if (noz.v.view.fillerMouth('fuel', this.nozMouth, this.nozOut)) to = { site: noz.site, obj: noz.obj, mouth: this.nozMouth, out: this.nozOut };
      }
      this.siteArt?.pumpNozzle(to);
      this.siteArt?.update(dt, this.world, sv ? sv.sim.px : this.player.walker.x, sv ? sv.sim.pz : this.player.walker.z);
      this.doors?.update(dt);
    }
    // on foot: walk, look, use
    if (!this.seated) {
      const i = this.input;
      const down = this.deadT >= 0;
      const listing = !!this.listV || down || this.anyBenchOpen || this.tabAt >= 0;
      // the thing in the hands has the view (a rod with a fish on, kernel/heldUse.ts look()): it eases there, and the
      // mouse and the pad's right stick pull the thing over instead of turning it
      const hl = listing ? null : this.player.heldLook();
      this.heldLookNow = hl;
      if (hl) {
        const k = Math.min(1, dt * hl.k);
        const dy = Math.atan2(Math.sin(hl.yaw - i.lookYaw), Math.cos(hl.yaw - i.lookYaw));
        i.lookYaw += dy * k;
        i.lookPitch += (hl.pitch - i.lookPitch) * k;
        if (this.pad.rx !== 0) this.player.heldPointer(this.pad.rx * dt * 700);
      }
      // (the view on foot is from her eyes, and everything is aimed from there: Walker.view, HerInGame.FOOT_VIEW —
      // and, crouched, from where her eyes are as she squats: CROUCH_VIEW, eased over as she goes down and comes up)
      this.crouchView += ((this.player.walker.crouched ? 1 : 0) - this.crouchView) * (1 - Math.exp(-dt / 0.07));
      if (this.crouchView < 0.002) this.crouchView = 0;
      if (!this.her.ready) Object.assign(this.player.walker.view, HerInGame.NO_VIEW);
      else {
        const a = HerInGame.FOOT_VIEW;
        const b = HerInGame.CROUCH_VIEW;
        const k = this.crouchView;
        const v = this.player.walker.view;
        v.ahead = a.ahead + (b.ahead - a.ahead) * k;
        v.aheadDown = a.aheadDown + (b.aheadDown - a.aheadDown) * k;
        v.below = a.below + (b.below - a.below) * k;
        v.belowDown = a.belowDown + (b.belowDown - a.belowDown) * k;
        v.turn = a.turn + (b.turn - a.turn) * k;
        // (inside a living space the view stands no further out than its walk goes on ahead: its walls and its
        // furniture are where the walk ends, and a hand's breadth out from her eyes the view was in them — Nomad
        // Drive's view is drawn back so when it would be in something)
        const ab = this.player.aboard;
        const want = v.ahead;
        if (ab) v.ahead = Math.min(v.ahead, 0.04);
        this.aheadCut = want - v.ahead;
      }
      // (crouched to a stove by the kitchen — workCrouch — or stood up from it again, the view goes on looking at what
      // it looked at while the eye sinks or rises: the same pitch from half a metre lower looks 15 cm short of the stove,
      // the mark comes off the pan and a button held on it lets go. For as long as the eye moves; what the mouse adds
      // meanwhile is kept on top.)
      if (this.workCrouch !== this.keepWas) {
        this.keepWas = this.workCrouch;
        const t = this.player.target;
        this.keepT = 0;
        if (t?.kind === 'device') {
          const w = this.player.walker;
          const e = w.eye(this.keepEye);
          const d = w.look(this.keepDir);
          const along = Math.max(0.3, (t.device.x - e.x) * d.x + (t.device.y - e.y) * d.y + (t.device.z - e.z) * d.z);
          this.keepAt.x = e.x + d.x * along;
          this.keepAt.y = e.y + d.y * along;
          this.keepAt.z = e.z + d.z * along;
          this.keepT = 0.7;
          this.keepSet = i.lookPitch;
          this.keepUser = 0;
        }
      }
      if (this.keepT > 0) {
        this.keepT -= dt;
        this.keepUser += i.lookPitch - this.keepSet;
        const want = this.player.walker.lookAt(this.keepAt.x, this.keepAt.y, this.keepAt.z, this.keepLook).pitch;
        i.lookPitch = Math.max(-1.45, Math.min(1.45, want + this.keepUser));
        this.keepSet = i.lookPitch;
      }
      if (this.settings.crouchMode === 'hold') {
        this.crouch = !listing && i.isActionDown('crouch');
      }
      this.player.update(dt, i.lookYaw, i.lookPitch, {
        forward: listing ? 0 : i.walk.forward,
        right: listing ? 0 : i.walk.right,
        // (sprinting while there is stamina)
        run: shift && canSprint(this.body),
        jump: !listing && (i.isActionDown('jump') || this.pad.jump),
        crouch: this.crouch || this.workCrouch,
        drop: !listing && (this.dropButton || this.pad.drop),
        // ND secondary interaction & held-item use; empty liquid container; RMB reserved for eye zoom / free-rotate / viewfinder.
        take: !listing && (i.isActionDown('useSecondary') || this.pad.take),
        empty: !listing && i.isActionDown('emptyLiquid'),
        rmb: !listing && this.rightButton,
      } as never);
      // Q charge-to-throw on foot: tap (<0.18 s) = soft 4 m/s toss, hold = charge 4 -> 14 m/s over 1.2 s.
      if (this.qHoldT >= 0) {
        if (listing || !this.player.held || this.player.placer?.placing) {
          this.qHoldT = -1;
          this.player.qCharge = 0;
        } else if (i.isActionDown('dropExit')) {
          this.qHoldT += dt;
          this.player.qCharge = this.qHoldT > 0.18 ? Math.min(1, (this.qHoldT - 0.18) / ND_HOLD_S.throwMax) : 0;
        } else {
          const ch = this.qHoldT > 0.18 ? Math.min(1, (this.qHoldT - 0.18) / ND_HOLD_S.throwMax) : 0;
          this.qHoldT = -1;
          this.player.qCharge = 0;
          this.player.throwHeld(ch);
        }
      }
      // (Q is throw, placing is R; the thing in the hands may have the view: a rod with a fish on)
      this.input.lookHold = this.player.transferring || listing || !!this.player.scrub || !!hl;
      // (a pad's right stick moves the scrubbing tool as the mouse does)
      if (this.player.scrub && (this.pad.rx !== 0 || this.pad.ry !== 0)) this.player.scrubMove(this.pad.rx * dt * 700, this.pad.ry * dt * 700);
      this.showCargoList();
      // (a list open: its rows say what things are; 3D equipment, workbenches, F1 help, and F2 assists hide overlapping HUD cleanly)
      if (this.equipOpen || this.anyBenchOpen || this.ui.helpShown || this.ui.assistsShown) {
        this.ui.prompt(false, '', -1);
        this.ui.items.showCards(null, null, false);
        this.ui.items.showActions([]);
        this.ui.items.showKeys([]);
        this.ui.items.showHotbar(null, 0);
        this.ui.showMarker(null);
        if (this.equipOpen || this.anyBenchOpen) this.ui.showList(null, []);
      } else if (this.listV || this.tabAt >= 0) {
        this.ui.items.showCards(null, null, false);
      }
    } else {
      // seated: allow parked driver or passenger Tab cargo browsing; auto-close if driver starts rolling
      const listing = !!this.listV || this.tabAt >= 0;
      if (listing && this.seatAt === 'driver' && Math.abs(this.seated.sim.kmh) > 1.5) {
        this.closeTab();
      }
      const stillListing = !!this.listV || this.tabAt >= 0;
      const modalOverlay = stillListing || this.ui.helpShown || this.ui.assistsShown;
      this.input.lookHold = stillListing || this.ui.assistsShown;
      this.heldLookNow = null;
      this.qHoldT = -1;
      this.player.qCharge = 0;
      if (this.autoCrank && (this.seated.sys.running || !this.seated.sys.cranking)) this.autoCrank = false;
      this.showCargoList();
      const items = this.ui.items;
      if (modalOverlay) items.showCards(null, null, false);
      items.showTransfer(null);
      items.showKeys(modalOverlay ? [] : this.driveKeys(this.seated));
      items.showHotbar(this.ui.helpShown || this.ui.assistsShown ? null : this.player.slotViews(), this.player.sel);
      this.standUp(dt);
    }
    this.stepStranded(dt);
    this.stepLightsRemind(dt);
    this.stepHeadlamp(dt);
    this.stepKits(dt);
    // Capture attached vehicle pose before vehicles step so surface carry matches this frame's exact displacement.
    if (!this.seated) this.player.prepareCarry();
    // vehicles
    const tabPaused = !!this.listV || this.tabAt >= 0;
    for (const v of this.vehicles) {
      let input = null;
      if (v === this.seated && (this.seatAt === 'driver' || this.scripted)) {
        const d = this.input.drive;
        // (the proving ground's robot at the wheel, until the player takes it back with the pedals or the wheel)
        const pr = this.provingRun;
        if (pr?.pilot && !this.scripted && !tabPaused && (Math.abs(d.steer) > 0.35 || d.throttle > 0.35 || d.brake > 0.35)) {
          pr.stopAll();
          this.ui.say('你接过了方向盘', 1.6);
        }
        const robot = this.deadT >= 0 || this.scripted || tabPaused ? null : (pr?.input(dt, v) ?? null);
        this.steerHeld = tabPaused ? 0 : d.steer;
        input =
          this.deadT >= 0
            ? { steer: 0, throttle: 0, brake: 1, handbrake: 1 }
            : tabPaused
              ? { steer: 0, throttle: 0, brake: 1, handbrake: v.sim.parkBrake > 0 ? 1 : 0 }
              : (this.scripted ?? robot ?? { steer: this.steerHeld, throttle: d.throttle, brake: d.brake, handbrake: this.handbrakeKey(dt, d.handbrake > 0.5, v) });
        // Framed driving diagnostic when player holds throttle while stationary (empty fuel / ignition off / handbrake on / missing parts)
        if (this.driveHintCd > 0) this.driveHintCd = Math.max(0, this.driveHintCd - dt);
        if (!this.scripted && !robot && !tabPaused && this.deadT < 0 && d.throttle > 0.5 && Math.abs(v.sim.kmh) < 0.8) {
          this.driveStallT += dt;
          if (this.driveStallT >= 0.75 && this.driveHintCd <= 0) {
            this.driveStallT = 0;
            this.driveHintCd = 3.5;
            if (!v.sys.running) {
              const fail = this.startFailureHint(v);
              this.ui.say(fail ? `引擎未启动：${fail}` : '引擎未启动（按 I 点火）', 3.2);
            } else if (v.sim.parkBrake > 0) {
              this.ui.say('手刹拉着呢（按 空格 松开手刹）', 3.2);
            } else {
              const dp = driveProblems(v.build);
              if (dp.length) this.ui.say(`无法行驶：${dp[0].text.zh}`, 3.2);
            }
          }
        } else {
          this.driveStallT = 0;
        }
      }
      v.step(dt, this.ground, this.modEnv(v), input);
      if (v.sim.speed > 0.25) this.solidifyVehicleCargo(v, this.player.aboard?.v === v);
      // a knock against something hard, heard from the seat
      if (v.sim.hits !== v.knocksHeard) {
        v.knocksHeard = v.sim.hits;
        if (v === this.seated && v.sim.lastHitSpeed > 2.5) this.sound('crash', Math.min(1, 0.3 + v.sim.lastHitSpeed / 14));
      }
      // a tyre blew out (tyres.ts): the bang, instant non-wobbling flat squash, and cab jolt
      if (v.sys.bursts !== v.burstsHeard) {
        v.burstsHeard = v.sys.bursts;
        const gain = v === this.seated ? 1 : Math.max(0, 1 - this.listenerDist(v) / 150);
        if (gain > 0.02) this.sounds()?.play('tyre_burst', { gain });
        v.view.syncWheelSquash();
        if (v === this.seated) this.shake.kick(0.018, -0.8, (v.sys.burstWheel % 2 === 0 ? -1 : 1) * 1.4);
      }
      // a flat tyre shredded off to a bare rim (FLAT_SHRED_KM): refresh wheels cleanly and jolt cab
      if (v.sys.shreds !== v.shredsHeard) {
        v.shredsHeard = v.sys.shreds;
        v.view.refresh(v.sys.derived);
        if (v === this.seated) this.shake.kick(0.015, -0.6, (v.sys.shredWheel % 2 === 0 ? -1 : 1) * 1.1);
      }
    }
    // Per-frame vehicle surface attachment & carry for the on-foot walker (floors, pickup beds, roofs).
    if (!this.seated) this.player.stepVehicleCarry(dt, this.input);
    this.stepCones(dt);
    this.provingRun?.update(dt);
    this.loose.update(dt);
    this.stepLooseEngines(dt);
    this.stepPerishEnv(dt);
    // the V3 systems, after the vehicles and the loose things have moved and before any view
    this.systems.step(dt, this);
    this.throwSparks(dt);
    this.kickDust(dt);
    this.checkTutorial();
    if (this.garage) this.garage.update(dt, this.garageContext());
    this.leaveGarage(dt);
    this.updateViews(dt, alpha);
    // Post-updateViews cockpit camera desync guard (zero-alloc; heals only extreme > 2.5 m displacement from seat eye)
    if (this.seated && this.seatedFrames > 2 && this.viewMode === 'cockpit') {
      const o = this.core.origin;
      const camPos = this.core.camera.position;
      const dx = camPos.x + o.x - this.rig.x;
      const dy = camPos.y + o.y - this.rig.y;
      const dz = camPos.z + o.z - this.rig.z;
      if (dx * dx + dy * dy + dz * dz > 6.25) {
        this.viewMode = 'cockpit';
        this.rig.reset();
        this.rig.update(0, this.seated.sim, this.seated.view.pose);
        camPos.set(this.rig.x - o.x, this.rig.y - o.y, this.rig.z - o.z);
      }
    }
    this.loose.follow();
    // C6: lock vehicle/trailer roof & desk lamps + GLSL uLocalLamp* uniforms to exact same-frame vehicle pose
    this.systems.get<Appliances>('appliances')?.syncLamps(this);
    this.stepGlints(dt);
  }

  private garageContext(): GarageContext {
    if (!this.garageCtx) {
      const game = this;
      this.garageCtx = {
        get vehicles() {
          return game.vehicles;
        },
        loose: this.loose,
        player: this.player,
        ui: this.ui,
        get seated() {
          return game.seated;
        },
        get hour() {
          return game.env.sky.hour;
        },
        checklist: () => this.tutorialSteps(),
        changed: (v: ModVehicle, what: string) => this.changed(v, what),
        sound: (name: string, gain?: number) => this.sound(name, gain),
      };
    }
    return this.garageCtx;
  }

  /**
   * The dust the wheels throw up (wheelDust.ts): every vehicle near enough to be seen, on what it rolls on,
   * none off ground the weather has wet; then the puffs drifting on the wind.
   */
  private kickDust(dt: number): void {
    const c = this.core.camera.position;
    const o = this.core.origin;
    const wet = this.env.state.wetness;
    for (const v of this.vehicles) {
      if (Math.hypot(v.sim.px - c.x - o.x, v.sim.pz - c.z - o.z) > 180) continue;
      // (a motorcycle's two tracks are four contacts a hand apart: half each)
      this.dust.kick(dt, v, v.sim.wheels, wet, v.view.frame.balance ? 0.5 : 1);
      // a hot brake smokes from its hub, the more the more it has faded (brakeHeat.ts)
      for (let i = 0; i < 4; i++) {
        const fade = 1 - v.sys.dash.brakes[i].bite;
        if (fade < 0.02) continue;
        const key = v.sim.wheels[i];
        const due = (this.smokeDue.get(key) ?? 0) + dt * 14 * Math.min(1, fade * 4);
        const n = Math.floor(due);
        this.smokeDue.set(key, due - n);
        if (!n) continue;
        const b = this.sparkB;
        v.sim.basis(b);
        v.sim.wheelLocal(i, this.sparkL);
        const L = this.sparkL;
        this.dust.smoke(v.sim.px + b[0] * L.x + b[3] * L.y + b[6] * L.z, v.sim.py + b[1] * L.x + b[4] * L.y + b[7] * L.z, v.sim.pz + b[2] * L.x + b[5] * L.y + b[8] * L.z, v.sim.vx, v.sim.vz, n);
      }
    }
    const w = this.env.state;
    this.dustWind.x = Math.cos(w.windDir) * w.wind;
    this.dustWind.z = Math.sin(w.windDir) * w.wind;
    this.dust.update(dt, this.dustWind);
    // World-space restrained mechanical engine black smoke & worn tailpipe smoke
    const oVfx = this.core.origin;
    for (const v of this.vehicles) {
      const anc = v.vfxAnchors();
      if (!anc) continue;
      // Keep v.view.model matrix aligned with v.sim even during high-speed driving or multi-step simulate() batches
      const rp = v.view.root.position;
      if (Math.abs(rp.x + oVfx.x - v.sim.px) > 0.04 || Math.abs(rp.z + oVfx.z - v.sim.pz) > 0.04) {
        this.core.place(v.view.root, v.sim.px, v.sim.py, v.sim.pz);
        v.view.root.quaternion.set(v.sim.qx, v.sim.qy, v.sim.qz, v.sim.qw);
        v.view.root.updateMatrixWorld(true);
      }
      const engMount = v.view.frame.mounts.find((m) => m.cat === 'engine');
      const engInst = engMount ? v.build.parts[engMount.id] : undefined;
      const hoodOpen = !v.build.parts.hood || !v.view.hasPanel('hood') || v.view.panelOpen('hood') > 0.35;
      this.engineVfx.stepVehicle(dt, {
        key: v,
        model: v.view.model,
        vx: v.sim.vx,
        vy: v.sim.vy,
        vz: v.sim.vz,
        speed: v.sim.speed,
        engPos: anc.engPos,
        radPos: anc.radPos,
        hoodLocal: anc.hoodLocal,
        exhaustPos: anc.exhaustPos,
        hasEngine: !!engInst,
        hoodOpen,
        heat: v.sys.heat,
        overheatLock: v.sys.overheatLock,
        running: v.sys.running,
        cranking: v.sys.cranking,
        throttle: v.sim.throttle,
        cond: engInst?.cond ?? 1,
        isRearEngine: anc.isRearEngine,
      });
    }
    this.engineVfx.update(dt, this.dustWind);
  }

  private readonly dustWind = { x: 0, z: 0 };
  /** the filler a pump's nozzle goes into (render space) */
  private readonly nozMouth = new THREE.Vector3();
  private readonly nozOut = new THREE.Vector3();
  /** each hot brake's share of a smoke puff not given off yet */
  private readonly smokeDue = new WeakMap<object, number>();

  /** the engine as the seat feels it (seatShake.ts): running or not, its revs, its cylinders, how worn */
  private engineFelt(v: ModVehicle): ShakeEngine {
    const d = v.sys.dash;
    const eng = v.view.frame.mounts.find((m) => m.cat === 'engine' && v.build.parts[m.id]);
    const cond = eng ? v.build.parts[eng.id].cond : 1;
    const f = this.felt;
    f.running = d.running;
    f.rpm = d.rpm;
    f.idle = v.sim.spec.engine.idle;
    f.cylinders = v.sys.derived.engine?.engine?.cylinders ?? 4;
    const hotShudder = Math.max(0, Math.min(1, (v.sys.heat - 80) / 15));
    f.misfire = Math.min(1, Math.max(0, (0.55 - cond) / 0.45) + hotShudder);
    return f;
  }

  /** per-wheel tyre state copied into preallocated scratch array (zero per-frame heap alloc) */
  private tyresFelt(v: ModVehicle): readonly { flat: boolean; tread: number }[] {
    const src = v.sys.dash.tyres;
    const dst = this.shakeTyres;
    for (let i = 0; i < 4; i++) {
      dst[i].flat = src[i].flat;
      dst[i].tread = src[i].tread;
    }
    return dst;
  }

  /** the seat's shake was worked out with the eye this frame (in the cockpit); else the pad's motors work it out themselves */
  private shookFrame = false;

  /**
   * The pad's motors (pad.ts rumble), by what the seat feels, in any view: the knocks on the strong one; on the
   * weak one the road's buzz and the engine's, the limiter cutting in, wheels locked under the brake
   */
  private padFeel(dt: number): void {
    const v = this.seated;
    const k = this.tune.get('pad.rumble') * this.settings.rumble;
    const toolLo = this.toolRumbleLo;
    const toolHi = this.toolRumbleHi;
    this.toolRumbleLo = 0;
    this.toolRumbleHi = 0;
    if (!this.pad.name || k <= 0) {
      this.pad.rumble(0, 0, this.time);
      this.shookFrame = false;
      return;
    }
    if (!v) {
      if (toolLo > 0.001 || toolHi > 0.001) {
        this.pad.rumble(Math.min(1, toolLo) * k, Math.min(1, toolHi) * k, this.time);
      } else {
        this.pad.rumble(0, 0, this.time);
      }
      this.shookFrame = false;
      return;
    }
    const sh = this.shake;
    const sim = v.sim;
    if (!this.shookFrame) sh.update(dt, sim, this.engineFelt(v), this.tyresFelt(v));
    this.shookFrame = false;
    const r = sh.raw;
    const strong = Math.min(1, r.jolt / 0.012);
    let weak = Math.min(0.6, r.road / 0.006) + Math.min(0.3, r.engine / 0.004);
    // the limiter: held against it the engine buzzes in the hands (its cut, a dozen times a second)
    const d = v.sys.dash;
    if (d.running && sim.throttle > 0.5 && d.rpm > sim.spec.engine.redline * 0.985) weak += Math.sin(this.time * 2 * Math.PI * 12) > 0 ? 0.45 : 0.1;
    // wheels locked under the brake at speed: a judder
    if (sim.speed > 3 && sim.brake > 0.3) {
      const rad = sim.spec.wheelRadius;
      if (sim.wheels.some((w) => w.contact && Math.abs(w.omega * rad) < 0.2 * sim.speed)) weak += 0.35;
    }
    this.pad.rumble(strong * k, Math.min(1, weak) * k, this.time);
  }

  /** how stiff a vehicle's springs are against its frame's own (a sport strut passes more of the road on; none, it rides on its stops) */
  private stiffnessOf(v: ModVehicle): number {
    let sum = 0;
    let n = 0;
    for (const m of v.view.frame.mounts) {
      if (m.cat !== 'suspension') continue;
      const p = v.build.parts[m.id];
      sum += p ? (partDef(p.part).suspension?.spring ?? 1) : 3;
      n++;
    }
    return n ? sum / n : 1;
  }

  /** how much of the shake the driver's seat passes on (seatShake.ts: an armchair less, a crate more; none fitted, the bare frame) */
  private cushionOf(v: ModVehicle): number {
    const m = v.view.frame.mounts.find((x) => x.cat === 'seat' && x.driver);
    const inst = m ? v.build.parts[m.id] : undefined;
    return seatCushion(inst ? (partDef(inst.part).seat?.comfort ?? 0.6) : 0);
  }

  /** how open a vehicle's cabin is (0 shut … 1 open): a frame without doors, the doors missing, the ones standing open */
  private cabinOpen(v: ModVehicle): number {
    let open = 1 - v.sys.derived.enclosed;
    const extraDoors = aboardOf(v.build.frame)?.doors;
    for (const m of v.view.frame.mounts) {
      const isDoor = m.cat === 'door' || !!extraDoors?.some((d) => d.mount === m.id);
      if (!isDoor) continue;
      if (v.build.parts[m.id]) open += v.view.panelOpen(m.id) * 0.25;
      else if (m.cat !== 'door') open += 0.25;
    }
    return Math.min(1, Math.max(0, open));
  }

  private readonly sparkB = new Float64Array(9);
  private readonly sparkL = { x: 0, y: 0, z: 0 };
  /**
   * Sparks where a vehicle drags metal or grinds a bare rim on hard surfaces (the physics' feel.scrape & feel.rim):
   * from each empty hub's drum, each bare rim on asphalt/gravel, or else from the lowest corner of the body,
   * thrown back the way the road goes past.
   */
  private throwSparks(dt: number): void {
    for (const v of this.vehicles) {
      const sim = v.sim;
      const scrape = sim.feel.scrape ?? 0;
      const rim = sim.feel.rim ?? 0;
      const grind = Math.max(scrape, rim);
      if (grind < 1) continue;
      // in bursts, a dozen or so at a time, more often the faster it drags or grinds
      const due = (this.sparkDue.get(v) ?? 0) + dt * (4 + 10 * Math.min(1, grind / 8));
      const bursts = Math.floor(due);
      this.sparkDue.set(v, due - bursts);
      if (!bursts) continue;
      const n = bursts * (8 + Math.floor(Math.random() * 12));
      const sparkSpeed = Math.min(9, grind * 0.8);
      const b = this.sparkB;
      sim.basis(b);
      const sp = Math.hypot(sim.vx, sim.vz) || 1;
      const back = { x: -sim.vx / sp, z: -sim.vz / sp };
      const at = (lx: number, ly: number, lz: number): [number, number, number] => [sim.px + b[0] * lx + b[3] * ly + b[6] * lz, sim.py + b[1] * lx + b[4] * ly + b[7] * lz, sim.pz + b[2] * lx + b[5] * ly + b[8] * lz];
      let thrown = false;
      const hubR = sim.spec.emptyHubRadius ?? 0.45 * sim.spec.wheelRadius;
      for (let i = 0; i < 4; i++) {
        const w = sim.wheels[i];
        if (w.fit === 2) {
          sim.wheelLocal(i, this.sparkL);
          const [x, y, z] = at(this.sparkL.x, this.sparkL.y - hubR, this.sparkL.z);
          if (y - this.groundAt(x, z) > 0.12) continue;
          this.sparks.emit(x, y, z, back, sparkSpeed, Math.max(1, Math.round(n / 2)));
          thrown = true;
        } else if (w.fit === 1 && w.contact && (w.surface === Surface.Asphalt || w.surface === Surface.Gravel)) {
          sim.wheelLocal(i, this.sparkL);
          const [x, y, z] = at(this.sparkL.x, this.sparkL.y - w.radius, this.sparkL.z);
          this.sparks.emit(x, y, z, back, sparkSpeed, Math.max(1, Math.round(n / 2)));
          thrown = true;
        }
      }
      if (!thrown && scrape >= 1) {
        // the body: whichever bottom corner is nearest the ground
        const bd = sim.spec.body;
        let best: [number, number, number] | null = null;
        let gap = Infinity;
        for (const ex of [bd.centerX + bd.halfLength, bd.centerX - bd.halfLength]) {
          for (const ez of [-bd.halfWidth * 0.8, bd.halfWidth * 0.8]) {
            const p = at(ex, bd.bottom, ez);
            const g = p[1] - this.groundAt(p[0], p[2]);
            if (g < gap) {
              gap = g;
              best = p;
            }
          }
        }
        if (best && gap < 0.15) this.sparks.emit(best[0], best[1], best[2], back, Math.min(9, scrape * 0.8), n);
      }
    }
    this.sparks.update(dt);
  }

  /** drove out past the apron: fade out, onto the road, fade in */
  private leaveGarage(dt: number): void {
    if (this.place !== 'garage' || !this.garage || this.seamless) return;
    const v = this.seated;
    if (this.fadeT < 0) {
      if (v && v.sim.px > this.garage.exitX) {
        this.fadeT = 0;
        this.ui.setFade(1);
      }
      return;
    }
    this.fadeT += dt;
    if (this.fadeT > 0.7 && v) {
      const speed = v.sim.vForward;
      // the garage, what lies in it and the other vehicles stay behind
      this.exitGarage(v);
      const st = new SpineSample();
      this.world!.spine.at(this.params.s, st);
      const x = st.x - Math.sin(st.phi) * 1.6;
      const z = st.z + Math.cos(st.phi) * 1.6;
      this.world!.sample(x, z, this.gs);
      v.sim.reset(x, this.gs.h + 0.05, z, -st.phi);
      v.sys.bind(v.sim);
      // keep it rolling at the speed it left the garage with
      const b = this.basis;
      v.sim.basis(b);
      v.sim.vx = b[0] * speed;
      v.sim.vz = b[2] * speed;
      this.chaseInit = false;
      this.rig.reset();
      this.shake.reset();
      this.ui.setFade(0);
      this.ui.say('上路了。');
    }
  }

  private updateViews(dt: number, alpha?: number): void {
    const core = this.core;
    const cam = core.camera;
    const o = core.origin;
    // Wipers: automatic in rain by default; manual K cycles off -> slow -> fast -> off (needs battery).
    const sheltered = this.place === 'garage' && (!this.seamless || this.indoors());
    const hasWipers = !!this.seated?.view.wipers.length && (this.seated.sys.dash.battery ?? 0) > 0.02;
    this.env.wiperMode = !hasWipers ? 'off' : this.manualWiper === 'auto' ? (sheltered ? 'off' : 'auto') : this.manualWiper;
    const t = this.player.target;
    for (const v of this.vehicles) {
      v.view.wiperAngle = v === this.seated ? this.env.wiperAngle : 0;
      // the blades sweep the rain off their arcs of the windscreen, and the dust with it (not caked crust: that is
      // the scraper's); the dust that settles after shows on them again
      const wp = v.view.wipe;
      const wiping = v === this.seated && this.env.wipePeriod > 0 && v.view.wipers.length > 0;
      const b = v.build;
      if (wiping) b.wiped = Math.min(b.dirt, (b.wiped ?? 0) + dt * WIPE_RATE);
      else if ((b.wiped ?? 0) > b.dirt) b.wiped = b.dirt;
      wp.phase = wiping ? this.env.wipePhase : 0;
      wp.period = wiping ? this.env.wipePeriod : 0;
      wp.regrow = THREE.MathUtils.lerp(2.2, 0.55, Math.min(1, this.env.glassWet));
      wp.wiped = b.wiped ?? 0;
      // (a flap left open shuts itself once the vehicle drives off)
      if (v.view.capOpen && Math.abs(v.sim.kmh) > 3) v.view.capOpen = false;
      // (a motorcycle strapped on a rack has its stand up, as ridden)
      v.view.ridden = v === this.seated || !!v.carriedBy;
      // (the key on with someone at the wheel: its instruments lit by the battery with the engine stopped)
      v.view.atWheel = v === this.seated && this.seatAt === 'driver';
      // (standing away from the player, nobody in it: every part merged, a handful of draws — carView.ts setParked;
      // within 7 m again it is taken apart before anything of it can be reached)
      if (this.vehicles.length > 0) {
        const px = this.seated ? this.seated.sim.px : this.player.walker.x;
        const pz = this.seated ? this.seated.sim.pz : this.player.walker.z;
        const far = Math.hypot(v.sim.px - px, v.sim.pz - pz);
        // (merged from 9 m, taken apart within 7: a door or a part is reached from a metre or two, and a car merged at
        // 9 m costs its dozen draws, not its sixty)
        v.view.setParked(v !== this.seated && Math.abs(v.sim.kmh) < 0.5 && (v.view.isParked ? far > 7 : far > 9));
        // (and further off its reduced models: a third of its triangles from some twenty metres, a tenth from forty-five
        // with the cab's inside left out)
        const lv = v.view.detail;
        v.view.setDetail(!v.view.isParked ? 0 : far > (lv === 2 ? 36 : 45) ? 2 : far > (lv >= 1 ? 20 : 24) ? 1 : 0);
      }
      const exterior =
        v === this.seated &&
        this.viewMode === 'chase' &&
        !v.view.frame.balance &&
        !(v.view.anyDoorOpen?.() ?? false);
      v.view.setExteriorView?.(exterior);
      v.view.update(dt, v.sim, v.sys.dash, core, v === this.seated ? alpha : 1);
    }
    const f = this.seated ?? this.focus;
    // the floating origin follows whoever the camera is with
    const fx = this.seated ? this.seated.sim.px : this.player.walker.x;
    const fy = this.seated ? this.seated.sim.py : this.player.walker.y;
    const fz = this.seated ? this.seated.sim.pz : this.player.walker.z;
    const oldOx = o.x;
    const oldOy = o.y;
    const oldOz = o.z;
    if (core.maybeRebase(fx, fy, fz)) {
      if (this.chaseInit) {
        this.chasePos.x += oldOx - o.x;
        this.chasePos.y += oldOy - o.y;
        this.chasePos.z += oldOz - o.z;
      }
      for (const v of this.vehicles) v.view.update(0, v.sim, v.sys.dash, core, 1);
      if (this.garage) {
        core.place(this.garage.root, 0, 0, 0);
        this.garage.root.updateMatrixWorld(true);
      }
      // A4: re-place roadside workshop roots & refresh world matrices on rebase frames so benchView() never jumps by the origin offset
      if (this.roadShops) {
        for (const [, r] of this.roadShops) {
          core.place(r.root, 0, 0, 0);
          r.root.updateMatrixWorld(true);
        }
      }
    }
    // C6: sync riding cargo/lamps to current-frame vehicle pose before cockpit aim & V3 lateUpdate
    this.loose?.follow?.();
    // A1: while menuCam (title / creator / enter-play) is active, gameplay camera branches MUST NOT overwrite cam.fov
    const menuCamOn = !!this.menuCam?.active;
    if (menuCamOn) {
      // Seamless 3D Title / Character Creator / Enter-Play camera exclusively owns pose & FOV (never overwritten by gameplay camera branches)
      this.toolShake = 0;
      this.toolShakeSmooth = 0;
      this.menuCam.apply(this.lastUiDt, cam, o);
      this.applyMenuCamFov(this.lastUiDt, cam, false);
    } else if (this.viewMode === 'orbit' && f) {
      const sim = f.sim;
      const b = this.basis;
      sim.basis(b);
      let fx2 = b[0];
      let fz2 = b[2];
      const fl = Math.hypot(fx2, fz2) || 1;
      fx2 /= fl;
      fz2 /= fl;
      const rx = -fz2;
      const rz = fx2;
      const ob = this.orbit;
      const ch = Math.cos(ob.pitch);
      const dx = (fx2 * Math.cos(ob.yaw) + rx * Math.sin(ob.yaw)) * ch;
      const dz = (fz2 * Math.cos(ob.yaw) + rz * Math.sin(ob.yaw)) * ch;
      const ty = sim.py - sim.spec.cgHeight + ob.target;
      cam.position.set(sim.px + dx * ob.dist - o.x, ty + Math.sin(ob.pitch) * ob.dist - o.y, sim.pz + dz * ob.dist - o.z);
      cam.up.set(0, 1, 0);
      cam.lookAt(sim.px - o.x, ty - o.y, sim.pz - o.z);
      if (!menuCamOn && cam.fov !== 40) {
        cam.fov = 40;
        cam.updateProjectionMatrix();
      }
    } else if (this.seated && this.viewMode === 'chase') {
      const sim = this.seated.sim;
      const b = this.basis;
      sim.basis(b);
      let fx2 = b[0];
      let fz2 = b[2];
      const fl = Math.hypot(fx2, fz2) || 1;
      fx2 /= fl;
      fz2 /= fl;
      const ch = this.seated.view.frame.chase;
      const pose = this.seated.view.pose;
      // (further back and a little higher over what it tows)
      const back = this.seated.chaseBack;
      const ax = pose.x;
      const ay = pose.y + ch.look;
      const az = pose.z;
      const desiredX = pose.x - fx2 * (ch.dist + back);
      const desiredY = pose.y + ch.height + back * 0.3;
      const desiredZ = pose.z - fz2 * (ch.dist + back);
      this.clampChaseCam(ax, ay, az, desiredX, desiredY, desiredZ, this.seated, this.chaseTarget);
      const tmp = this.chaseTarget.set(this.chaseTarget.x - o.x, this.chaseTarget.y - o.y, this.chaseTarget.z - o.z);
      if (!this.chaseInit || dt === 0) {
        this.chasePos.copy(tmp);
        this.chaseInit = true;
      } else {
        // Pull inward aggressively to avoid even 1-frame wall/roof clipping; ease outward smoothly when unobstructed
        const curD2 = (this.chasePos.x - (ax - o.x)) ** 2 + (this.chasePos.y - (ay - o.y)) ** 2 + (this.chasePos.z - (az - o.z)) ** 2;
        const tgtD2 = (tmp.x - (ax - o.x)) ** 2 + (tmp.y - (ay - o.y)) ** 2 + (tmp.z - (az - o.z)) ** 2;
        const rate = tgtD2 < curD2 ? 18 : 5;
        this.chasePos.lerp(tmp, 1 - Math.exp(-dt * rate));
      }
      cam.position.copy(this.chasePos);
      cam.up.set(0, 1, 0);
      cam.lookAt(pose.x - o.x, pose.y + ch.look - o.y, pose.z - o.z);
      if (!menuCamOn && cam.fov !== 55) {
        cam.fov = 55;
        cam.updateProjectionMatrix();
      }
    } else if (this.seated) {
      const sim = this.seated.sim;
      this.rig.lookYaw = this.input.lookYaw;
      this.rig.lookPitch = this.input.lookPitch;
      // (moving over: the eye slides across the cab in about half a second)
      const want = this.seatAt === 'pass' ? 1 : 0;
      this.seatSlide += Math.sign(want - this.seatSlide) * Math.min(Math.abs(want - this.seatSlide), dt * 2.2);
      if (this.seatSlide > 1e-3) {
        const a = this.seatSlide * this.seatSlide * (3 - 2 * this.seatSlide);
        const d = sim.spec.eye;
        const p = this.eyeOf(this.seated, 'pass');
        const se = this.seatEye;
        se.x = d.x + (p.x - d.x) * a;
        // (a little lower half way: one ducks across)
        se.y = d.y + (p.y - d.y) * a - 0.12 * Math.sin(Math.PI * a);
        se.z = d.z + (p.z - d.z) * a;
        this.rig.seat = se;
      } else this.rig.seat = null;
      this.rig.update(dt, sim, this.seated.view.pose);
      cam.position.set(this.rig.x - o.x, this.rig.y - o.y, this.rig.z - o.z);
      // (the cab seen as Nomad Drive's are: the view back and up from her eyes by the frame's own cabView)
      const cv = this.seated.view.frame.cabView;
      if (cv) {
        const b = this.basis;
        sim.basis(b);
        cam.position.x += -b[0] * cv.back + b[3] * cv.up;
        cam.position.y += -b[1] * cv.back + b[4] * cv.up;
        cam.position.z += -b[2] * cv.back + b[5] * cv.up;
      }
      cam.quaternion.set(this.rig.qx, this.rig.qy, this.rig.qz, this.rig.qw).multiply(QFIX);
      // a motorcycle leans: the rider's eye goes round the line the tyres touch the road on, and the view rolls with it
      if (this.seated.view.frame.balance && sim.lean !== 0) {
        const b = this.basis;
        sim.basis(b);
        const pose = this.seated.view.pose;
        const py = sim.leanPivotY;
        const pv = this.leanP.set(pose.x + b[3] * py - o.x, pose.y + b[4] * py - o.y, pose.z + b[5] * py - o.z);
        this.qa.setFromAxisAngle(this.leanAxis.set(b[0], b[1], b[2]), sim.lean);
        cam.position.sub(pv).applyQuaternion(this.qa).add(pv);
        cam.quaternion.premultiply(this.qa);
      }
      // the seat's shake on top (seatShake.ts): the road through the tyres, the engine on its mounts, the knocks
      const sh = this.shake;
      sh.scale = this.tune.get('look.shake') * this.settings.shake;
      sh.stiffness = this.stiffnessOf(this.seated);
      sh.cushion = this.cushionOf(this.seated);
      sh.update(dt, sim, this.engineFelt(this.seated), this.tyresFelt(this.seated));
      this.shookFrame = true;
      if (sh.scale > 0) {
        const b = this.basis;
        sim.basis(b);
        cam.position.x += b[0] * sh.x + b[3] * sh.y + b[6] * sh.z;
        cam.position.y += b[1] * sh.x + b[4] * sh.y + b[7] * sh.z;
        cam.position.z += b[2] * sh.x + b[5] * sh.y + b[8] * sh.z;
        // (the camera's own axes: x to the right, y up, looking down −z)
        cam.rotateX(sh.pitch);
        cam.rotateZ(-sh.roll);
        cam.rotateY(sh.yaw);
      }
      // (looking at the instruments: the view drawn in — stepGauges; Hold RMB also zooms in cleanly inside the cab)
      // (the seat's view is the rig's, Nomad Drive's 75°, moved by as much as the dial and the player's setting move the view on foot)
      const wantCabZoom = !this.listV && this.tabAt < 0 && this.deadT < 0 && this.rightButton;
      this.eyeZoomT = Math.max(0, Math.min(1, this.eyeZoomT + (wantCabZoom ? 1 : -1) * (dt / 0.49)));
      const cabZoomK = this.eyeZoomT * this.eyeZoomT * (3 - 2 * this.eyeZoomT);
      const wide = this.rig.fov + this.tune.get('look.fov') - (this.tune.dial('look.fov')?.def ?? 75) + this.settings.fov;
      let seatFov = this.gauges.zoom > 1.001 ? (Math.atan(Math.tan((wide * Math.PI) / 360) / this.gauges.zoom) * 360) / Math.PI : wide;
      if (cabZoomK > 0) {
        const rmbFov = wide + (50 + this.settings.fov - wide) * cabZoomK;
        seatFov = Math.min(seatFov, rmbFov);
      }
      if (!menuCamOn && Math.abs(cam.fov - seatFov) > 0.01) {
        cam.fov = seatFov;
        cam.updateProjectionMatrix();
      }
      this.chaseInit = false;
      this.toolShake = 0;
      this.toolShakeSmooth = 0;
    } else if (this.her.thirdPerson && this.her.ready) {
      // on foot, from behind her (V): over her shoulder, the way the view looks
      this.her.placeFollowCamera(cam, this.player.walker, dt);
      this.toolShake = 0;
      this.toolShakeSmooth = 0;
      const footFov = this.tune.get('look.fov') + this.settings.fov;
      if (!menuCamOn && Math.abs(cam.fov - footFov) > 0.01) {
        cam.fov = footFov;
        cam.updateProjectionMatrix();
      }
    } else {
      // on foot, first person: the view's eye (the walker's, and where her eyes are from it by the look)
      const w = this.player.walker;
      const e = w.eye(this.eyeP);
      cam.position.set(e.x - o.x, e.y - o.y, e.z - o.z);
      this.qa.setFromAxisAngle(Y, -w.heading);
      // (the nod: down at once, back within a fifth of a second)
      this.thunk *= Math.exp(-dt * 13);
      this.qb.setFromAxisAngle(Z, w.pitch - 0.02 * this.thunk);
      cam.quaternion.copy(this.qa).multiply(this.qb).multiply(QFIX);
      // (sprinting widens the view by 2.2° as in Nomad Drive; hold RMB narrows 75° -> 50° in 0.49 s)
      const wantEyeZoom = !this.listV && this.tabAt < 0 && !this.anyBenchOpen && this.deadT < 0 && this.rightButton && !this.player.rmbClaimed;
      this.eyeZoomT = Math.max(0, Math.min(1, this.eyeZoomT + (wantEyeZoom ? 1 : -1) * (dt / 0.49)));
      const eyeZoomK = this.eyeZoomT * this.eyeZoomT * (3 - 2 * this.eyeZoomT);
      // (the thing in the hands may narrow it: a rod with a fish on, the fight drawn closer — eased in and out)
      const hf = this.heldLookNow?.fov;
      // (from one narrowing to another it eases too: a leap drawn in closer within the fight's own)
      if (hf) this.heldFov = this.heldZoomB < 0.01 ? hf : this.heldFov + (hf - this.heldFov) * (1 - Math.exp(-dt * 7));
      this.heldZoomB += ((hf ? 1 : 0) - this.heldZoomB) * (1 - Math.exp(-dt * 3.5));
      if (this.heldZoomB < 0.002) this.heldZoomB = 0;
      const baseFov = this.tune.get('look.fov') + this.settings.fov + 2.2 * this.sprintB;
      let footFov = this.heldZoomB > 0 ? baseFov + (this.heldFov - baseFov) * this.heldZoomB : baseFov;
      if (eyeZoomK > 0) footFov = footFov + (50 + this.settings.fov - footFov) * eyeZoomK;
      // (a system's zoom: a camera raised to the eye, GameContext.lookZoom)
      // (… and drawn in on what one stands working at: GameContext.workZoom)
      const zoom = this.lookZoom * this.workZoom;
      if (zoom > 1.0001) footFov = (2 * Math.atan(Math.tan((footFov * Math.PI) / 360) / zoom) * 180) / Math.PI;
      if (hasEffect(this.body, 'drunk')) {
        const t = this.time;
        this.qb.setFromAxisAngle(Z, w.pitch - 0.02 * this.thunk + 0.025 * Math.sin(t * 1.3));
        this.qa.setFromAxisAngle(Y, -w.heading + 0.035 * Math.sin(t * 0.9));
        cam.quaternion.copy(this.qa).multiply(this.qb).multiply(QFIX);
        cam.rotateZ(0.04 * Math.sin(t * 0.7));
      }
      // High-frequency tool micro-shake (grinder, polisher, repair kits), scaled by settings.shake
      if (this.menuOpen || this.isModalBlocked() || this.listV || this.tabAt >= 0) {
        this.toolShake = 0;
        this.toolShakeSmooth = 0;
      } else {
        const wantShake = Math.min(1, Math.max(0, this.toolShake));
        this.toolShake = 0;
        const shakeRate = wantShake > this.toolShakeSmooth ? 40 : 18;
        this.toolShakeSmooth += (wantShake - this.toolShakeSmooth) * (1 - Math.exp(-dt * shakeRate));
        if (this.toolShakeSmooth < 0.001) this.toolShakeSmooth = 0;
        if (this.toolShakeSmooth > 0 && this.settings.shake > 0) {
          const ms = this.toolShakeSmooth * this.settings.shake;
          const t = this.time;
          cam.rotateX(0.0032 * ms * Math.sin(t * 73.0 + 0.7));
          cam.rotateY(0.0028 * ms * Math.sin(t * 61.0 + 2.1));
          cam.rotateZ(0.0036 * ms * Math.sin(t * 89.0));
          cam.position.y += 0.0014 * ms * Math.sin(t * 83.0 + 1.3);
        }
      }
      if (!menuCamOn && Math.abs(cam.fov - footFov) > 0.01) {
        cam.fov = footFov;
        cam.updateProjectionMatrix();
      }
    }
    // A4: at the bench, retract strictly from lastBenchWs (the workshop just closed) — never snap back to 0 km garage
    const ws = this.benchWs;
    const camWs = ws ?? (this.lastBenchWs && this.allWorkshops().includes(this.lastBenchWs) ? this.lastBenchWs : null);
    this.benchB += ((ws?.open ? 1 : 0) - this.benchB) * Math.min(1, dt * 12);
    if (this.benchB < 0.002) {
      this.benchB = 0;
      if (!ws) this.lastBenchWs = null;
    }
    if (camWs && this.benchB > 0 && !this.seated && !menuCamOn) {
      camWs.benchView(this.benchEye, this.benchAt);
      const k = this.benchB * this.benchB * (3 - 2 * this.benchB);
      this.benchM.lookAt(this.benchEye, this.benchAt, Y);
      this.benchQ.setFromRotationMatrix(this.benchM);
      cam.position.lerp(this.benchEye, k);
      cam.quaternion.slerp(this.benchQ, k);
      cam.position.y -= 0.008 * camWs.blowShake;
    }
    if (!menuCamOn && this.menu?.isOpen && !this.played && !this.params.shot) {
      const tw = performance.now() / 1000;
      cam.rotateY(0.07 * Math.sin(tw * 0.11));
      cam.rotateX(0.015 * Math.sin(tw * 0.07 + 1.3));
    }
    // the thing in the hands, on foot in first person (a can held to an open filler goes to it)
    this.heldThing.set(this.player.held);
    this.heldThing.setUse(this.player.use);
    const pt = this.player.target;
    let dock: Dock | null = null;
    if (!this.seated && pt?.kind === 'filler' && pt.open && pt.v.view.fillerMouth(pt.liquid, this.dockMouth, this.dockOut)) dock = { mouth: this.dockMouth, out: this.dockOut, eye: cam.position, pour: this.player.flow ? 1 : 0 };
    else if (!this.seated && pt?.kind === 'tank' && pt.port.open && this.player.held?.kind === 'tool' && this.player.held.tool.kind === 'jerrycan' && pt.port.mouth(this.dockMouth, this.dockOut)) dock = { mouth: this.dockMouth, out: this.dockOut, eye: cam.position, pour: this.player.flow && !pt.port.pump ? 1 : 0 };
    const sc = this.player.scrub;
    this.heldThing.pin(!this.seated && sc?.hit ? this.scrubPose(sc, cam) : null);
    // (the can's pose: stepSprayRing, from the mark on the surface)
    // (at its own size: drawn back from a wall ahead, seen through in the middle of the frame it is drawn into)
    this.heldThing.room = this.seated ? Infinity : this.player.roomAhead(1.8, 0.45);
    this.heldThing.frameSize(this.core.frame.rtScene.width, this.core.frame.rtScene.height);
    // (what is in her hands is held from her eyes: the view on foot stands a hand's breadth ahead of them)
    const fw = this.player.walker;
    if (this.her.ready && !this.seated) {
      HerInGame.eyeShift(fw.heading, fw.pitch, this.heldThing.eyeShift);
      // (the view drawn back inside a living space: by as much less)
      this.heldThing.eyeShift.x -= Math.cos(fw.heading) * this.aheadCut;
      this.heldThing.eyeShift.z -= Math.sin(fw.heading) * this.aheadCut;
    } else this.heldThing.eyeShift.set(0, 0, 0);
    // (a thing a system draws in the hands itself — a rod on its line, kernel/heldUse.ts — is not drawn here as well)
    if (!this.seated) {
      this.heldThing.seatedMode = false;
      this.heldThing.update(dt, cam, !this.menuCam?.active && !this.equipOpen && this.viewMode !== 'orbit' && this.benchB < 0.05 && !this.her.thirdPerson && !this.player.heldDrawnElsewhere, this.player.walker.sway, 0, dock);
    }
    this.showScrub(cam);
    this.stepSpray(dt);
    for (const w of this.allWorkshops()) w.frame();
    // the liquid itself, from the spout into the mouth once the can is tipped over
    const flow = this.player.flow;
    const atPump = pt?.kind === 'tank' && !!pt.port.pump;
    const tip = flow && dock && this.player.lastMoved > 0 && (this.heldThing.pouring > 0.7 || atPump) ? this.heldThing.spoutWorld(this.spoutV) : null;
    this.stream.update(dt, tip, this.dockMouth, this.liquidColour(this.player.held), flow?.dir === 'out' ? -1 : 1);
    this.icons?.pump(this.anyBenchOpen ? 4 : 1);
    this.updateBeam();
    if (this.her?.creatorPreviewActive) {
      this.her.updateShowcase(this.lastUiDt, cam);
    } else {
      this.updateHer(dt, cam);
    }
    // Seated 1P held cassette runs strictly AFTER updateHer() so it aligns with the post-eyeToHers cockpit camera
    if (this.seated) {
      const h = this.player.held;
      const showSeatedHeld =
        this.viewMode === 'cockpit' &&
        !this.listV &&
        this.tabAt < 0 &&
        !this.menu.isOpen &&
        this.deadT < 0 &&
        h?.kind === 'item' &&
        !!tapeOf(h.item.item);
      this.heldThing.seatedMode = true;
      this.heldThing.update(dt, cam, showSeatedHeld, 0, 0, null);
    }
    if (this.equipOpen || this.creatorUsingStudio) {
      this.equipStudio.setClimateMood(this.airFeel());
      this.equipStudio.update(this.creatorUsingStudio ? this.lastUiDt : dt, this.player.walker.x, this.player.walker.y, this.player.walker.z);
    }
    // in the seat: the mark on the cab's controls (the one it is on lights up) — from the eye the view is drawn from,
    // her own as she sits posed (updateHer moves the camera there from the seat's eye point: looking down at the
    // handbrake 15 cm ahead, 16 lower and 12 across, and the mark from the old point fell beside what the middle of the
    // view was on; her hand reaches for what was marked the frame before)
    if (this.seated) {
      const listing = !!this.listV || this.tabAt >= 0 || this.deadT >= 0 || this.menu.isOpen;
      const cockpitActive = this.viewMode === 'cockpit' && !listing;
      this.cockpit.update(dt, this.seated, cam, cockpitActive);
      // Show clear hold-Q exit progress ring in both 1P cockpit and 3P chase views
      if (!listing && this.standT > 0) {
        const kb = getActiveKeybinds();
        const qKey = kb.label('dropExit', this.ui.lang);
        const exitWord = this.ui.lang === 'en' ? `Hold <b>${qKey}</b> Exit` : `长按 <b>${qKey}</b> 下车`;
        this.ui.prompt(true, exitWord, Math.min(1, this.standT / STAND_S));
      }
      // (a small control lights up under the mark; the wheel one looks through does not)
      const a = this.cockpit.aimed;
      const al = cockpitActive ? this.cockpit.aimedLoose : null;
      this.seated.view.highlight(cockpitActive && a && a.cat !== 'steering' && a.cat !== 'door' ? a.id : null);
      this.loose.highlight(al);
      this.core.frame.outline = cockpitActive
        ? a && a.cat !== 'steering'
          ? this.seated.view.outlineTarget(a.id, this.cockpit.aimedSeat ? 'cushion' : 'full')
          : al
            ? this.loose.outlineTarget(al)
            : null
        : null;
      this.ui.items.showCards(null, cockpitActive ? this.cockpit.aimCard : null, this.player.cardsOn);
    } else {
      this.core.frame.outline = !this.menuCam?.active && !this.menu?.isOpen && !this.listV && this.tabAt < 0 && !this.anyBenchOpen && this.deadT < 0 ? this.player.outlineTarget : null;
    }
    this.stepGauges(dt, cam);
    // shadows round the vehicle in focus (or the walker, or the 3D garage showcase)
    core.shadowFocus.set(fx - o.x, fy - o.y, fz - o.z);
    if (this.menuCam?.active && this.menuCam.inGarage) {
      core.shadowFocus.set(GARAGE_SHOWCASE.x - o.x, GARAGE_SHOWCASE.y - o.y, GARAGE_SHOWCASE.z - o.z);
    } else if (this.garage?.shadowFocus && !this.seated) {
      const w = this.player.walker;
      this.garage.shadowFocus(w.x, w.z, w.heading, core.shadowFocus);
      core.shadowFocus.x -= o.x;
      core.shadowFocus.z -= o.z;
      core.shadowFocus.y -= o.y;
    }
    this.applyGaragePortalCulling();
    if (!this.garagePortalCulled && this.worldView) {
      // after a teleport: the world round the new place built fast, behind the fade, until it is there
      if (this.devLoad > 0) {
        this.devLoad -= dt;
        this.worldView.update(fx, fz, 45);
        this.provingView?.update(dt, fx, fz, 30);
        if ((this.worldView.pending === 0 && !this.provingView?.pending) || this.devLoad <= 0) {
          this.devLoad = 0;
          this.ui.setFade(0);
        }
      } else if (!this.batchSubstep) {
        const vel = this.seated ? this.seated.sim : this.player.walker;
        this.worldView.update(fx, fz, 3.5, vel.vx, vel.vz);
        this.provingView?.update(dt, fx, fz, 2);
      }
    }
    // the proving ground's panel: the run, the live curves (provingHud.ts); the start gantry's lights by the
    // acceleration run: amber while a vehicle stands at the line, green from the moment it moves off, then off
    if (this.provingRun) {
      this.provingPanel ??= new ProvingHud(this.ui.root);
      this.provingPanel.update(this.provingRun, this.time, !!this.dev?.open);
      if (this.provingView) {
        const r = this.provingRun.runs.current;
        const accel = r?.section === 'accel' ? r : null;
        const shown = this.provingRun.shown;
        this.provingView.startLights = accel?.phase === 'running' ? 'go' : accel?.phase === 'ready' ? 'set' : shown?.section === 'accel' && this.time - shown.at < 6 ? 'ready' : 'off';
      }
    }
    // biome and light
    const bl = this.bl;
    if (this.world) {
      this.world.spine.project(fx, fz, NaN, this.pr);
      this.world.spine.biomeAt(this.pr.s, bl);
      this.world.spine.skyAt(this.pr.s, this.blSky);
      if (!this.garagePortalCulled) {
        this.landmarks?.update(this.pr.s, fx, fz);
        this.geothermal?.update(this.pr.s);
        this.spires?.update(this.pr.s);
        this.wonders?.update(this.pr.s, this.core.camera.position.x + this.core.origin.x, this.core.camera.position.y + this.core.origin.y, this.core.camera.position.z + this.core.origin.z);
        this.waterfalls?.update(this.pr.s);
        this.heroPeaks?.update(this.pr.s);
        this.glaciers?.update(this.pr.s);
        {
          const ws = this.env.state;
          this.skyFlocks?.update(dt, this.pr.s, this.env.clock.hourAt(this.time), Math.min(1, Math.max(ws.rain * 1.6, ws.snow * 1.6, ws.fog, (ws.wind - 12) / 10)));
          const here = this.world.earth?.pieces.find((q) => q.start <= this.pr.s && q.end > this.pr.s);
          this.fish?.update(dt, here?.scene?.place.macro.tSea ?? 15);
        }
      }
      const place = this.placeNames.update(this.world.journey, this.pr.s, this.time, dt);
      if (place) this.ui.showPlace(place.name, place.tag);
    } else {
      bl.a = bl.b = 0;
      bl.t = 0;
      this.blSky.a = this.blSky.b = 0;
      this.blSky.t = 0;
    }
    this.env.camX = cam.position.x + o.x;
    this.env.camZ = cam.position.z + o.z;
    const sim = f?.sim;
    this.keepRainOut();
    this.pressGrass();
    this.devTools.beforeEnv(dt);
    if (this.core.frame?.grade) this.core.frame.grade.ink *= this.settings?.inkStrength ?? 1;
    const prevSkipClouds = this.env.skipCloudsUpdate;
    if (this.batchSubstep || this.garagePortalCulled) this.env.skipCloudsUpdate = true;
    try {
      this.env.update(dt, this.time, this.blSky.a, this.blSky.b, this.blSky.t, this.world, sim?.vx ?? 0, sim?.vy ?? 0, sim?.vz ?? 0, this.world ? this.roadS : undefined);
    } finally {
      this.env.skipCloudsUpdate = prevSkipClouds;
    }
    this.devTools.afterEnv();
    this.updateSplashes(dt);
    // indoors the eye opens up, then apply user live brightness multiplier
    if (this.garage) core.exposure *= this.garage.exposureAt(cam.position.x + o.x, cam.position.y + o.y, cam.position.z + o.z);
    core.exposure *= this.settings?.brightness ?? 1;
    // the world's clock goes on to this frame's hour; then the V3 systems, the camera, the origin and the weather final
    this.kernel.tick(this.env.sky, this);
    this.systems.lateUpdate(dt, this);
    this.updateHeadlamp(cam);
    if (!this.batchSubstep) {
      this.ui.update(dt > 0 ? dt : this.lastUiDt);
      this.updateHudBits();
    }
    this.updateAudio(dt);
  }

  private readonly splashGs = new GroundSample();
  /** where the rain lands: the ground (not under the garage's roof), and the tops of the vehicles out in it */
  private updateSplashes(dt: number): void {
    const sp = this.splashes;
    const t = this.tune;
    sp.groundRate = t.get('splash.ground');
    sp.carRate = t.get('splash.car');
    sp.size = t.get('splash.size');
    const o = this.core.origin;
    const rm = globals.uRoomMin.value;
    const rx = globals.uRoomMax.value;
    const indoors = (x: number, z: number): boolean => rm.w > 0.5 && x - o.x > rm.x && x - o.x < rx.x && z - o.z > rm.z && z - o.z < rx.z;
    const vehicles: SplashVehicle[] = [];
    for (const v of this.vehicles) {
      if (indoors(v.sim.px, v.sim.pz)) continue;
      vehicles.push({
        model: v.view.model,
        get key() {
          return encodeBuild(v.build);
        },
        x: v.sim.px,
        z: v.sim.pz,
      });
    }
    const w = this.env.state;
    sp.update(dt, w.rain, w.wetness, this.time, this.core.camera, o, (x, z, out) => {
      if (indoors(x, z)) {
        out.h = NaN;
        return;
      }
      this.ground.sample(x, z, this.splashGs);
      out.h = this.splashGs.h;
      // (water stands on a road, a track, a bare floor; it soaks into grass, settles in snow)
      const sf = this.splashGs.surface;
      out.hard = sf === Surface.Asphalt || sf === Surface.Gravel || sf === Surface.Dirt || sf === Surface.Ice;
    }, vehicles);
  }

  /**
   * The grass under the vehicles near one is pressed flat (render/meadowMaterial.ts uPressA): the nearest few, each its
   * body's rectangle on the plan a hand's width in from its sides — a blade under a living space's floor came up
   * through it into the room. A motorcycle presses none.
   */
  private pressGrass(): void {
    const A = meadowUniforms.uPressA.value;
    const B = meadowUniforms.uPressB.value;
    const H = pressUniforms.uPressH.value;
    const at = this.seated?.sim ?? null;
    const w = this.player.walker;
    const ex = at ? at.px : w.x;
    const ez = at ? at.pz : w.z;
    this.pressed.length = 0;
    for (const v of this.vehicles) {
      const d = Math.hypot(v.sim.px - ex, v.sim.pz - ez);
      if (d < 45) this.pressed.push({ v, d });
    }
    this.pressed.sort((a, b) => a.d - b.d);
    for (let i = 0; i < PRESSED; i++) {
      const p = this.pressed[i];
      if (!p) {
        A[i].set(0, 0, 0, 0);
        continue;
      }
      const body = p.v.view.frame.body;
      const m = p.v.view.model;
      m.updateMatrixWorld();
      const e = m.matrixWorld.elements;
      // (the body's middle on its length, in render space; its length along the model's x — a hand's breadth more all
      // round, so that no blade beside a sill leans up through it: the player saw grass come up through the car)
      const mid = (body.front + body.rear) / 2;
      const fl = Math.hypot(e[0], e[2]) || 1;
      A[i].set(e[12] + e[0] * mid, e[14] + e[2] * mid, (body.front - body.rear) / 2 + 0.1, body.halfWidth + 0.1);
      B[i].set(e[0] / fl, e[2] / fl);
      // (only what is rooted below its floor: a plant in a pot in the living space is not pressed)
      H[i] = e[13] + body.bottom + 0.2;
    }
  }
  private readonly pressed: { v: ModVehicle; d: number }[] = [];

  private readonly cabInv = new THREE.Matrix4();
  /**
   * The rain, snow and dust stay out of the cabin of the vehicle one sits in (or stands by): a closed body
   * keeps the weather out. A motorcycle has none.
   */
  private readonly coverM = new THREE.Matrix4();
  private readonly coverLo = new THREE.Vector3();
  private readonly coverHi = new THREE.Vector3();
  private keepRainOut(): void {
    let v = this.seated;
    this.shelterNow = this.shelterOf();
    const cover = this.coverNow;
    if (!v && cover && cover.kind === 'building') {
      const o = this.core.origin;
      // (its frame: u along its long side is local x, v across it local z; from its floor up)
      this.coverM.makeRotationY(-cover.yaw).setPosition(cover.x - o.x, cover.y - o.y, cover.z - o.z);
      this.cabInv.copy(this.coverM).invert();
      this.coverLo.set(-cover.w / 2, -0.2, -cover.d / 2);
      this.coverHi.set(cover.w / 2, cover.h + 0.5, cover.d / 2);
      this.env.precip.setCabin(this.cabInv, this.coverLo, this.coverHi);
      return;
    }
    if (!v) {
      const w = this.player.walker;
      let best = 9;
      for (const o of this.vehicles) {
        const d = Math.hypot(o.sim.px - w.x, o.sim.pz - w.z);
        if (d < best) {
          best = d;
          v = o;
        }
      }
    }
    const cab = v?.view.mats.cabin;
    if (!v || !cab) {
      this.env.precip.setCabin(null);
      return;
    }
    v.view.model.updateMatrixWorld();
    this.cabInv.copy(v.view.model.matrixWorld).invert();
    this.env.precip.setCabin(this.cabInv, cab.min, cab.max);
  }

  private readonly headlampDir = new THREE.Vector3(1, 0, 0);

  /** Toggle the worn head lamp (default KeyL, formally rebindable 'headlamp' action). */
  toggleHeadlamp(): boolean {
    const lamp = this.player.lamp;
    if (!lamp) {
      this.player.flashWhy('未佩戴头灯');
      return false;
    }
    const ch = chargeLeft(lamp, BATTERY.charge);
    if (!this.player.lampOn && ch <= 0) {
      this.sound('switch', 0.45);
      const hasBat = this.player.slots.some((h) => h?.kind === 'item' && h.item.item === ND_BATTERY);
      this.player.flashWhy(hasBat ? '头灯没电了（手持干电池长按 E 或在装备栏换电）' : '头灯没电了（需要干电池）');
      return false;
    }
    this.player.lampOn = !this.player.lampOn;
    this.sound('switch', 0.55);
    return this.player.lampOn;
  }

  /** Drain the worn head lamp's unified dry battery while active (lamp_old: 0.24/s, lamp_std: 0.20/s out of 100). */
  private stepHeadlamp(dt: number): void {
    const lamp = this.player.lamp;
    if (!lamp || !this.player.lampOn) return;
    if (dt <= 0 || this.deadT >= 0 || !!this.listV || this.tabAt >= 0 || this.menu.isOpen) return;
    const spec = lamp.item === 'lamp_std' ? HEADLAMP_SPEC.lamp_std : HEADLAMP_SPEC.lamp_old;
    const next = Math.max(0, chargeLeft(lamp, BATTERY.charge) - spec.drain * dt);
    (lamp.state ??= {}).charge = next;
    if (next <= 0) {
      this.player.lampOn = false;
      this.sound('switch', 0.5);
      this.ui.say('头灯没电了（可用干电池更换）', 2.4);
    }
  }

  /** Zero reserved uLocalLamp slot 4 (offsets 16..19) without touching portable lamp slots 0..3 or uHeadPos. */
  private clearHeadlampUniform(): void {
    if (LOCAL_LAMPS <= HEADLAMP_SLOT) return;
    const k = HEADLAMP_SLOT * 4;
    const pArr = globals.uLocalLampP.value as Float32Array;
    const dArr = globals.uLocalLampD.value as Float32Array;
    const cArr = globals.uLocalLampC.value as Float32Array;
    pArr[k] = pArr[k + 1] = pArr[k + 2] = pArr[k + 3] = 0;
    dArr[k] = dArr[k + 1] = dArr[k + 2] = dArr[k + 3] = 0;
    cArr[k] = cArr[k + 1] = cArr[k + 2] = cArr[k + 3] = 0;
  }

  /**
   * Write the active worn head lamp's near-camera wide flood light into reserved uLocalLampP/D/C slot 4.
   * Never touches uHeadPos/uHeadDir/uHeadColor (car headlights & handheld flashlight) or slots 0..3 (desk/solar lamps).
   */
  private updateHeadlamp(cam: THREE.Camera): void {
    if (LOCAL_LAMPS <= HEADLAMP_SLOT) return;
    const lamp = this.player.lamp;
    const ch = lamp ? chargeLeft(lamp, BATTERY.charge) : 0;
    if (!lamp || !this.player.lampOn || ch <= 0 || this.deadT >= 0 || this.equipOpen) {
      this.clearHeadlampUniform();
      return;
    }
    const spec = lamp.item === 'lamp_std' ? HEADLAMP_SPEC.lamp_std : HEADLAMP_SPEC.lamp_old;
    const share = Math.max(0, Math.min(1, ch / BATTERY.charge));
    let bright = 0.35 + 0.65 * share;
    if (share < 0.15) {
      bright *= 0.78 + 0.22 * Math.sin(this.time * 27) * Math.cos(this.time * 13);
    }
    let px: number;
    let py: number;
    let pz: number;
    if (!this.seated && this.her?.thirdPerson) {
      const o = this.core.origin;
      px = this.player.eye.x - o.x;
      py = this.player.eye.y + 0.08 - o.y;
      pz = this.player.eye.z - o.z;
      this.headlampDir.set(this.player.dir.x, this.player.dir.y, this.player.dir.z).normalize();
    } else {
      px = cam.position.x;
      py = cam.position.y + 0.06;
      pz = cam.position.z;
      cam.getWorldDirection(this.headlampDir).normalize();
    }
    const k = HEADLAMP_SLOT * 4;
    const pArr = globals.uLocalLampP.value as Float32Array;
    const dArr = globals.uLocalLampD.value as Float32Array;
    const cArr = globals.uLocalLampC.value as Float32Array;
    pArr[k] = px;
    pArr[k + 1] = py;
    pArr[k + 2] = pz;
    pArr[k + 3] = spec.range;
    dArr[k] = this.headlampDir.x;
    dArr[k + 1] = this.headlampDir.y;
    dArr[k + 2] = this.headlampDir.z;
    dArr[k + 3] = spec.cosOut;
    const g = spec.gain * bright;
    cArr[k] = spec.r * g;
    cArr[k + 1] = spec.g * g;
    cArr[k + 2] = spec.b * g;
    cArr[k + 3] = spec.cosIn;
  }

  /**
   * The headlight beam that lights the road and everything else (one, like the old vehicles'): from
   * between the lamps that are fitted, as bright as they are, and only with the switch on and a battery.
   */
  private updateBeam(): void {
    const v = this.seated ?? this.focus;
    const o = this.core.origin;
    const u = globals;
    // the cars' reflections show the ground they stand on
    if (this.place === 'garage') carEnvUniforms.uCarGround.value.setRGB(0.3, 0.29, 0.27);
    else carEnvUniforms.uCarGround.value.setRGB(0.2, 0.21, 0.19);
    if (!v || !v.sys.dash.lightsOn) {
      u.uHeadColor.value.setRGB(0, 0, 0);
      return;
    }
    let light = 0;
    let n = 0;
    let lx = 0;
    let ly = 0;
    for (const m of v.view.frame.mounts) {
      if (m.cat !== 'headlight') continue;
      const inst = v.build.parts[m.id];
      if (!inst) continue;
      const def = partDef(inst.part);
      // (a lamp smashed in a crash gives no light; a worn one less; a dirty one dimmer, a caked one far dimmer —
      // as much as is left on it, a lamp being cleaned by its measure)
      const left = this.cleaning.get(inst.uid)?.units.find((x) => x.unit === 0)?.dirt ?? 1;
      const grime = Math.min(1, (inst.dirt * 0.6 + (inst.crust ?? 0) * 1.2) * left);
      const w = inst.cond < 0.15 ? 0 : (def.lamp?.light ?? 1) * Math.max(0.3, inst.cond) * (1 - 0.7 * grime);
      light += w;
      lx += m.pos.x * w;
      ly += m.pos.y * w;
      n += w;
    }
    // a light bar on the roof comes on with the high beam: more light, from higher up
    const roofM = v.view.frame.mounts.find((m) => m.cat === 'roof' && v.build.parts[m.id]);
    const roof = roofM ? partDef(v.build.parts[roofM.id].part).roof : undefined;
    if (roofM && roof?.lightW && v.sys.dash.lights === 'high') {
      const w = (roof.lightW / 100) * Math.max(0.3, v.build.parts[roofM.id].cond);
      light += w;
      lx += (roofM.pos.x + 0.5) * w;
      ly += (roofM.pos.y + 0.2) * w;
      n += w;
    }
    if (n <= 0) {
      u.uHeadColor.value.setRGB(0, 0, 0);
      return;
    }
    const sim = v.sim;
    const b = this.basis;
    sim.basis(b);
    // lamp positions are in the frame's model space (origin on the ground): to the body frame (centre of gravity)
    const cg = v.sys.derived.cg;
    const bx = lx / n - cg.x;
    const by = ly / n - cg.y;
    const high = v.sys.dash.lights === 'high';
    const pitch = high ? 0.028 : 0.20;
    const pose = v.view.pose;
    u.uHeadPos.value.set(pose.x + b[0] * bx + b[3] * by - o.x, pose.y + b[1] * bx + b[4] * by - o.y, pose.z + b[2] * bx + b[5] * by - o.z);
    u.uHeadDir.value.set(b[0] - b[3] * pitch, b[1] - b[4] * pitch, b[2] - b[5] * pitch).normalize();
    // Low beam: wide & near-field dipped pattern with crisp flat top cutoff; High beam: narrow & far-reaching highway pencil beam.
    const k = Math.min(3, light / 2) * Math.min(1, v.sys.dash.battery * 4 + (v.sys.running ? 1 : 0));
    if (high) {
      (u.uHeadCone.value as THREE.Vector4).set(0.955, 0.993, 0.80, 0.965);
      (u.uHeadShape.value as THREE.Vector2).set(1.05, 1.0);
      u.uHeadReach.value = 2800;
      u.uHeadColor.value.setRGB(1.0, 0.90, 0.72).multiplyScalar(4.2 * k);
    } else {
      (u.uHeadCone.value as THREE.Vector4).set(0.68, 0.90, 0.30, 0.75);
      (u.uHeadShape.value as THREE.Vector2).set(0.58, 2.1);
      u.uHeadReach.value = 130;
      u.uHeadColor.value.setRGB(1.0, 0.78, 0.48).multiplyScalar(2.5 * k);
    }
  }

  private updateHudBits(): void {
    const v = this.seated;
    // (what the vehicle reads is on its own instruments in the cab — cluster.ts: the readings in the corner of the screen
    // are gone, the player's ask of 2026-11-26)
    if (v?.sys.dash.message) this.ui.say(v.sys.dash.message.text.zh, 2);
    const hideHud = this.equipOpen || this.anyBenchOpen || this.ui.helpShown || this.ui.assistsShown;
    const steps = !hideHud && this.place === 'garage' && this.vehicles[0] && this.assists.guide ? this.tutorialSteps() : [];
    const now = steps.findIndex((s) => !s.done);
    // (all done: the list goes, and does not come back)
    if (now >= 0) this.ui.showList(this.boardTitle(steps, now), steps.map((s, i) => ({ text: s.text, done: s.done, now: i === now })));
    else this.ui.showList(null, []);
    const relockGrace = performance.now() < this.benchRelockUntil || performance.now() < this.escModalGuardUntil;
    this.ui.showPause(!this.params.shot && !this.input.locked && !relockGrace && !this.pad.name && !this.ui.helpShown && !this.ui.assistsShown && !this.dev?.open && !this.anyBenchOpen && !this.listV && this.tabAt < 0 && this.deadT < 0 && !this.menu.isOpen);
    if (hideHud) this.ui.showMarker(null);
    else this.updateMarker();
  }

  /** where the checklist's next step is (world coordinates) and what to call it; null = nowhere to point */
  objective(): { x: number; y: number; z: number; text: string } | null {
    if (!this.assists.guide) return null;
    const v = this.vehicles[0];
    if (this.place !== 'garage' || !v || !this.garage) return null;
    const step = this.tutorialSteps().find((st) => !st.done);
    if (!step) return null;
    const held = this.player.held;
    const holding = (id: string): boolean => (held?.kind === 'part' && held.inst.part === id) || (held?.kind === 'tool' && `tool:${held.tool.kind}` === id);
    const lying = (id: string, text: string): { x: number; y: number; z: number; text: string } | null => {
      const l = this.loose.list.find((x) => x.part?.part === id || (x.tool && `tool:${x.tool.kind}` === id && (x.tool.kind !== 'jerrycan' || x.tool.fuel === 'petrol')));
      return l ? { x: l.x, y: l.y + l.mid + l.radius + 0.25, z: l.z, text } : null;
    };
    const at = (mount: string, text: string, up = 0.35): { x: number; y: number; z: number; text: string } | null => {
      const n = v.view.mountNode(mount);
      if (!n) return null;
      n.updateWorldMatrix(true, false);
      const p = n.getWorldPosition(new THREE.Vector3());
      const o = this.core.origin;
      return { x: p.x + o.x, y: p.y + o.y + up, z: p.z + o.z, text };
    };
    const b = v.build.parts;
    const device = (id: string, text: string, up = 0.3): { x: number; y: number; z: number; text: string } | null => {
      const d = this.devices.find((x) => x.id === id);
      return d ? { x: d.x, y: d.y + up, z: d.z, text } : null;
    };
    // J5's board (startKit.ts): a step that fills places on the car points at the place for the part in the hands,
    // else at the nearest part lying about that goes onto one of them
    const kitStep = this.kit === 'j5' ? kitStepsOf(this.rough).find((x) => x.id === step.id) : undefined;
    if (kitStep?.mounts) {
      const frame = v.view.frame;
      const catOf = (id: string): string | undefined => frame.mounts.find((x) => x.id === id)?.cat;
      const missing = kitStep.mounts.filter((m) => !b[m]);
      if (held?.kind === 'part') {
        const cat = partDef(held.inst.part).cat;
        const m = missing.find((id) => catOf(id) === cat);
        if (m) return at(m, '装这里', cat === 'rim' ? 0.5 : cat === 'engine' ? 0.6 : 0.35);
      }
      const cats = new Set(missing.map(catOf));
      const w = this.player.walker;
      let best: { x: number; y: number; z: number; text: string } | null = null;
      let bd = Infinity;
      for (const l of this.loose.list) {
        if (!l.part || l.riding || !cats.has(partDef(l.part.part).cat)) continue;
        const d = Math.hypot(l.x - w.x, l.z - w.z);
        if (d < bd) {
          bd = d;
          best = { x: l.x, y: l.y + l.mid + l.radius + 0.25, z: l.z, text: partDef(l.part.part).name.zh };
        }
      }
      return best;
    }
    if (this.kit === 'j5' && step.id === 'clothes') {
      if (held?.kind === 'item' && itemDef(held.item.item).wear) return null;
      const l = this.loose.list.find((x) => x.item && itemDef(x.item.item).wear && !x.riding);
      return l ? { x: l.x, y: l.y + l.mid + l.radius + 0.25, z: l.z, text: itemDef(l.item!.item).name.zh } : null;
    }
    if (kitStep && step.id === 'water') {
      // the bottle, filled at the sink, poured into the radiator
      const bottle = held?.kind === 'tool' && held.tool.kind === 'bottle' ? held.tool : null;
      if (!bottle) {
        const l = this.loose.list.find((x) => x.tool?.kind === 'bottle');
        return l ? { x: l.x, y: l.y + l.mid + l.radius + 0.25, z: l.z, text: '水壶' } : null;
      }
      if ((bottle.litres ?? 0) < 0.5) return device('sink', '水池', 0.3);
      const mouth = new THREE.Vector3();
      if (v.view.fillerMouth('water', mouth, this.markerV)) {
        const o = this.core.origin;
        return { x: mouth.x + o.x, y: mouth.y + o.y + 0.25, z: mouth.z + o.z, text: '水箱口' };
      }
      return at('radiator', '水箱', 0.4);
    }
    switch (step.id) {
      case 'power':
        return device('gen_cord', '发电机');
      case 'scrap': {
        // something that gives scrap in the hands: to the recycler; else the nearest box of old components
        const w = this.player.walker;
        // (of the things, those made of something: whatever else there is gives the recycler's one scrap for anything, and
        // is not what the board means — one's biscuits)
        const solid = held ? (held.kind === 'item' ? (itemDef(held.item.item).salvage.scrap ?? 0) > 0 : (salvageOfHeld(held).scrap ?? 0) > 0) : false;
        if (held && solid && !this.neededPart(held)) return device('recycler', '回收台', 0.35);
        let best: { x: number; y: number; z: number; text: string } | null = null;
        let bd = Infinity;
        for (const l of this.loose.list) {
          if (!l.item || l.riding || !(itemDef(l.item.item).salvage.scrap ?? 0)) continue;
          const d = Math.hypot(l.x - w.x, l.z - w.z) - (itemDef(l.item.item).cat === 'crate' ? 3 : 0);
          if (d < bd) {
            bd = d;
            best = { x: l.x, y: l.y + l.mid + l.radius + 0.25, z: l.z, text: itemDef(l.item.item).name.zh };
          }
        }
        return best;
      }
      case 'scraper':
        return device('bench', '工作台', 0.25);
      case 'windscreen': {
        // the scraper in the hands: to the windscreen; else where the scraper lies
        if (!(held?.kind === 'tool' && held.tool.kind === 'scraper')) {
          const l = this.loose.list.find((x) => x.tool?.kind === 'scraper');
          if (l) return { x: l.x, y: l.y + l.mid + l.radius + 0.25, z: l.z, text: '拿起清理铲' };
        }
        const w = v.view.windscreenAt(new THREE.Vector3());
        if (!w) return null;
        const o = this.core.origin;
        return { x: w.x + o.x, y: w.y + o.y + 0.35, z: w.z + o.z, text: '挡风玻璃' };
      }
      case 'hood':
      case 'shut': {
        // (shut: on top towards its front edge; standing open: on its middle)
        const open = v.view.panelBox('hood');
        const p = v.view.panelOpen('hood') > 0.5 && open ? open.getCenter(this.markerV) : v.view.panelGrip('hood', this.markerV);
        const o = this.core.origin;
        const text = step.id === 'hood' ? '打开引擎盖' : '关上引擎盖';
        return p ? { x: p.x + o.x, y: p.y + o.y + 0.22, z: p.z + o.z, text } : at('hood', text, 0.25);
      }
      case 'battery':
        return holding('bat_std') ? at('battery', '电瓶装这里') : lying('bat_std', '电瓶');
      case 'wheels': {
        const hub = !b.hub_FL ? 'hub_FL' : 'hub_RR';
        return holding('rim_steel13') ? at(hub, '车轮装这里', 0.5) : lying('rim_steel13', '车轮');
      }
      case 'engine':
        return holding('eng_i4') ? at('engine', '发动机装这里', 0.6) : lying('eng_i4', '发动机');
      case 'fuel': {
        const can = held?.kind === 'tool' && held.tool.kind === 'jerrycan' && held.tool.fuel === 'petrol';
        const canSlot = this.player.slots.some((h) => h?.kind === 'tool' && h.tool.kind === 'jerrycan' && h.tool.fuel === 'petrol');
        if (can || canSlot) {
          // the filler (the flap on the body), not the tank behind the boot: its flap opened by hand first
          const c = v.view.capWorld(this.markerV);
          const o = this.core.origin;
          const text = !v.view.capOpen ? '加油口盖' : '加油口';
          void can;
          return c ? { x: c.x + o.x, y: c.y + o.y + 0.22, z: c.z + o.z, text } : at('fuelTank', '加油口', 0.5);
        }
        return lying('tool:jerrycan', '油桶（汽油）');
      }
      case 'door': {
        const d = this.devices.find((x) => x.id === 'door');
        return d ? { x: d.x, y: d.y + 0.3, z: d.z, text: '大门按钮' } : null;
      }
      case 'seat': {
        const seat = v.view.frame.mounts.find((m) => m.driver);
        return seat ? at(seat.id, '上车', 0.9) : null;
      }
      case 'start':
        return null;
      case 'drive': {
        const g = this.garage;
        return { x: g.exitX - 4, y: 1.6, z: g.carSpot.z, text: '开出去' };
      }
    }
    return null;
  }

  private readonly markerV = new THREE.Vector3();
  private readonly leanP = new THREE.Vector3();
  private readonly leanAxis = new THREE.Vector3();
  /** the objective's diamond on screen (at the edge on its side when it is off screen) */
  private updateMarker(): void {
    const t = this.objective();
    if (!t) {
      this.ui.showMarker(null);
      return;
    }
    const cam = this.core.camera;
    const o = this.core.origin;
    const w = window.innerWidth;
    const h = window.innerHeight;
    const s = this.ui.hudScale || 1;
    const p = this.markerV.set(t.x - o.x, t.y - o.y, t.z - o.z);
    cam.updateMatrixWorld();
    p.applyMatrix4(cam.matrixWorldInverse);
    const behind = p.z > -0.1;
    p.applyMatrix4(cam.projectionMatrix);
    let sx = (p.x * 0.5 + 0.5) * w;
    let sy = (-p.y * 0.5 + 0.5) * h;
    const padX = 96 * s;
    const padTop = 88 * s;
    const padBot = 28 * s;
    const edge = behind || sx < padX || sx > w - padX || sy < padTop || sy > h - padBot;
    if (behind) {
      // behind: at the side it is on, halfway up
      sx = p.x > 0 ? padX : w - padX;
      sy = h * 0.5;
    }
    if (edge) {
      sx = Math.min(w - padX, Math.max(padX, sx));
      sy = Math.min(h - padBot, Math.max(padTop, sy));
    }
    const dist = Math.hypot(t.x - this.player.walker.x, t.z - this.player.walker.z);
    // Keep marker visible until right on top of the target so shelves/parts are always easy to locate.
    const near = dist < 0.6 && !this.seated;
    const eye = cam.getWorldPosition(this.eyeV);
    this.markerHidden = this.blockedBetween(eye.x + o.x, eye.y + o.y, eye.z + o.z, t.x, t.y, t.z, this.markerHidden);
    const arrow = edge ? (sx <= padX + 2 * s ? '◀ ' : sx >= w - padX - 2 * s ? ' ▶' : sy <= padTop + 2 * s ? '▲ ' : ' ▼') : '';
    const distTag = dist >= 2 ? ` ${Math.round(dist)}m` : '';
    const wallTag = this.markerHidden && !edge ? ' · 墙外' : '';
    const label = arrow.endsWith(' ') ? `${arrow}${t.text}${distTag}${wallTag}` : `${t.text}${distTag}${wallTag}${arrow}`;
    this.ui.showMarker(near ? null : { x: sx, y: sy, text: label, edge, dim: this.markerHidden });
  }

  /** Zero-alloc ray segment [a -> b] intersection against an oriented upright Solid box; returns entry t in [0, 1] or -1. */
  private static rayHitSolidT(s: Solid, ax: number, ay: number, az: number, bx: number, by: number, bz: number): number {
    const c = Math.cos(s.yaw);
    const n = Math.sin(s.yaw);
    const hx = s.hx;
    const hz = s.round ? s.hx : s.hz;
    const a0 = (ax - s.x) * c + (az - s.z) * n;
    const a2 = -(ax - s.x) * n + (az - s.z) * c;
    const b0 = (bx - s.x) * c + (bz - s.z) * n;
    const b2 = -(bx - s.x) * n + (bz - s.z) * c;
    // Skip if origin is already inside the solid
    if (a0 >= -hx && a0 <= hx && ay >= s.y0 && ay <= s.y1 && a2 >= -hz && a2 <= hz) return -1;
    let t0 = 0;
    let t1 = 1;
    // X slab
    const dx = b0 - a0;
    if (Math.abs(dx) < 1e-9) {
      if (a0 < -hx || a0 > hx) return -1;
    } else {
      let u0 = (-hx - a0) / dx;
      let u1 = (hx - a0) / dx;
      if (u0 > u1) { const tmp = u0; u0 = u1; u1 = tmp; }
      if (u0 > t0) t0 = u0;
      if (u1 < t1) t1 = u1;
      if (t0 > t1) return -1;
    }
    // Y slab
    const dy = by - ay;
    if (Math.abs(dy) < 1e-9) {
      if (ay < s.y0 || ay > s.y1) return -1;
    } else {
      let u0 = (s.y0 - ay) / dy;
      let u1 = (s.y1 - ay) / dy;
      if (u0 > u1) { const tmp = u0; u0 = u1; u1 = tmp; }
      if (u0 > t0) t0 = u0;
      if (u1 < t1) t1 = u1;
      if (t0 > t1) return -1;
    }
    // Z slab
    const dz = b2 - a2;
    if (Math.abs(dz) < 1e-9) {
      if (a2 < -hz || a2 > hz) return -1;
    } else {
      let u0 = (-hz - a2) / dz;
      let u1 = (hz - a2) / dz;
      if (u0 > u1) { const tmp = u0; u0 = u1; u1 = tmp; }
      if (u0 > t0) t0 = u0;
      if (u1 < t1) t1 = u1;
      if (t0 > t1) return -1;
    }
    return t0 >= 0 && t0 <= 1 ? t0 : -1;
  }

  private readonly wallTmp: Solid[] = [];
  /** PlayerHost.wallBlocked: blocks clicking indoor switches or picking up items through solid building walls or closed doors. */
  wallBlocked(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
    const out = this.wallTmp;
    out.length = 0;
    const len = Math.hypot(bx - ax, bz - az);
    this.player.solids.solidsNear((ax + bx) * 0.5, (az + bz) * 0.5, len * 0.5 + 0.5, out);
    for (let i = 0; i < out.length; i++) {
      const s = out[i];
      // Only structural walls and shut doors (wide >= 1.3 m and tall >= 2.0 m): never a place's furniture however tall
      // (a wardrobe or a cupboard standing open must hide neither itself nor what is in it), benches, shelves or vehicles
      if (!shutsSight(s)) continue;
      let isVeh = false;
      for (let vi = 0; vi < this.vehicles.length; vi++) {
        if (this.vehicles[vi].solid.solid === s) { isVeh = true; break; }
      }
      if (isVeh) continue;
      // If target itself is inside the solid (e.g. a wall-mounted switch embedded in a wall), don't self-block unless ray enters strictly before target
      const t = ModGame.rayHitSolidT(s, ax, ay, az, bx, by, bz);
      if (t > 0.01 && t < 0.97) return true;
    }
    return false;
  }

  private readonly chaseTmp: Solid[] = [];
  /** Spring-arm anti-clipping for 3P chase camera: pulls in before hitting building walls, garage roof/eaves, props, or ground. */
  private clampChaseCam(
    ax: number,
    ay: number,
    az: number,
    tx: number,
    ty: number,
    tz: number,
    seated: ModVehicle,
    out: THREE.Vector3,
  ): void {
    const dx = tx - ax;
    const dy = ty - ay;
    const dz = tz - az;
    const segLen = Math.hypot(dx, dy, dz);
    if (segLen < 1e-4) {
      out.set(tx, ty, tz);
      return;
    }
    let minT = 1;
    const solids = this.chaseTmp ?? [];
    solids.length = 0;
    this.player?.solids?.solidsNear?.((ax + tx) * 0.5, (az + tz) * 0.5, segLen * 0.5 + 1.0, solids);
    for (let i = 0; i < solids.length; i++) {
      const s = solids[i];
      if (s.floor || s === seated.solid?.solid) continue;
      if (s.y1 - s.y0 < 0.6) continue;
      const t = ModGame.rayHitSolidT(s, ax, ay, az, tx, ty, tz);
      if (t > 0.04 && t < minT) minT = t;
    }
    // Check garage pitched roof & eaves volume (y between roofUnderGarage(z) - 0.35 and +0.65 across x ∈ [-7.65, 7.65], z ∈ [-5.65, 5.65])
    if (this.garage) {
      const steps = 20;
      const anchorInGarage = Math.abs(ax) <= 7.15 && Math.abs(az) <= 5.15 && ay < roofUnderGarage(Math.min(5.0, Math.abs(az)));
      for (let i = 1; i <= steps; i++) {
        const u = (i / steps) * minT;
        const px = ax + dx * u;
        const py = ay + dy * u;
        const pz = az + dz * u;
        if (Math.abs(px) <= 7.65 && Math.abs(pz) <= 5.65) {
          const roofY = roofUnderGarage(Math.min(5.65, Math.abs(pz)));
          if (anchorInGarage) {
            if (py >= roofY - 0.38) {
              minT = Math.min(minT, Math.max(0.18, (i - 1) / steps * minT));
              break;
            }
          } else if (py >= roofY - 0.35 && py <= roofY + 0.72) {
            minT = Math.min(minT, Math.max(0.18, ((i - 1) / steps) * minT));
            break;
          } else if (Math.abs(px) <= 7.35 && Math.abs(pz) <= 5.35 && py >= 3.8 && py <= roofY + 0.55) {
            minT = Math.min(minT, Math.max(0.18, ((i - 1) / steps) * minT));
            break;
          }
        }
      }
    }
    const pullT = minT < 1 ? Math.max(0.18, minT - 0.42 / segLen) : 1;
    const cx = ax + dx * pullT;
    let cy = ay + dy * pullT;
    const cz = az + dz * pullT;
    const groundY = this.ground ? this.groundAt(cx, cz) : NaN;
    if (Number.isFinite(groundY) && cy < groundY + 0.45) cy = groundY + 0.45;
    out.set(cx, cy, cz);
  }

  private markerHidden = false;
  private readonly eyeV = new THREE.Vector3();
  private markerAsk = 0;
  private readonly solidsTmp: Solid[] = [];
  /**
   * Whether the workshop's walls stand between two points (world); asked a few times a second, the last
   * answer kept in between. (The cars do not hide a mark: it is on them.)
   */
  private blockedBetween(ax: number, ay: number, az: number, bx: number, by: number, bz: number, was: boolean): boolean {
    if (!this.garage || --this.markerAsk > 0) return was;
    this.markerAsk = 6;
    const out = this.solidsTmp;
    out.length = 0;
    const len = Math.hypot(bx - ax, bz - az);
    this.garage.solids.solidsNear((ax + bx) / 2, (az + bz) / 2, len / 2 + 0.5, out);
    for (const s of out) {
      // into the box's own frame (along its heading, across it)
      const c = Math.cos(s.yaw);
      const n = Math.sin(s.yaw);
      const hx = s.hx;
      const hz = s.round ? s.hx : s.hz;
      const lx = (x: number, z: number): number => (x - s.x) * c + (z - s.z) * n;
      const lz = (x: number, z: number): number => -(x - s.x) * n + (z - s.z) * c;
      const a = [lx(ax, az), ay, lz(ax, az)];
      const b = [lx(bx, bz), by, lz(bx, bz)];
      const lo = [-hx, s.y0, -hz];
      const hi = [hx, s.y1, hz];
      // (the mark itself inside something, or the eye: no wall between)
      const inside = (p: number[]): boolean => p.every((v, i) => v >= lo[i] && v <= hi[i]);
      if (inside(a) || inside(b)) continue;
      let t0 = 0;
      let t1 = 1;
      let hit = true;
      for (let i = 0; i < 3 && hit; i++) {
        const d = b[i] - a[i];
        if (Math.abs(d) < 1e-9) {
          if (a[i] < lo[i] || a[i] > hi[i]) hit = false;
          continue;
        }
        let u0 = (lo[i] - a[i]) / d;
        let u1 = (hi[i] - a[i]) / d;
        if (u0 > u1) [u0, u1] = [u1, u0];
        t0 = Math.max(t0, u0);
        t1 = Math.min(t1, u1);
        if (t0 > t1) hit = false;
      }
      if (hit) return true;
    }
    return false;
  }

  private updateAudio(dt: number): void {
    this.sounds();
    this.worldLoops();
    this.updateFoley();
    this.updateEngineVoice();
    this.updateRadio();
    this.updateFootsteps();
    this.updateAmbience(dt);
    // (the weather's wind is the archive's beds while they play: the synthesized wind keeps only the car's own speed)
    const recorded = this.audio.replaced.rain;
    const v = this.focus;
    if (!v) return;
    const sim = v.sim;
    const d = v.sys.dash;
    // (the tyres' own rolls and slides are foley's, by surface (tyreSound.ts): the shared bed under them is asphalt's,
    // turned down, and its old skid hiss is kept for a hub or the body dragging on the road)
    let slip = 0;
    let rough = 0;
    for (const wh of sim.wheels) {
      if (wh.util > slip) slip = wh.util;
      if (wh.contact) rough = SURFACES[Surface.Asphalt].rough;
    }
    slip = Math.min(slip, 0.9);
    // a hub or the body dragging on the road screeches like a skid (a bare rim grinds: foley's rim_grind)
    const grind = Math.min(1, (sim.feel.scrape ?? 0) / 4);
    if (grind > slip) slip = grind;
    // (a flat tyre flaps: foley's flat_flap, in time with the wheel)
    const flat = false;
    const w = this.env.state;
    const eng = v.sys.derived.engine?.engine;
    this.audio.update(
      {
        rpm: d.rpm,
        idleRpm: sim.spec.engine.idle,
        redline: sim.spec.engine.redline,
        cylinders: eng?.cylinders ?? 4,
        throttle: sim.throttle,
        speed: sim.speed,
        slip,
        rough,
        rain: w.rain,
        hail: w.hail,
        snow: w.snow,
        dust: recorded ? 0 : w.dust,
        wind: recorded ? 0 : w.wind,
        // (the wind and the rain come in at a door standing open as at one that is not there; on foot, through
        // the walls and the roof one stands under)
        enclosed: this.seated ? 1 - this.cabinOpen(v) : this.shelterNow,
        // (the engine and its starter are the EngineVoice's)
        engineOn: false,
        cranking: false,
        starterRate: Math.min(1, d.battery * 2),
        shifting: sim.shiftTimer > 0 ? sim.shiftTimer / Math.max(0.05, sim.spec.gearbox.shiftTime) : 0,
        thump: sim.feel.thump,
        suspension: sim.feel.suspRms,
        buzz: sim.feel.buzz,
        // (the old mixer's road-noise bed and the rush of air the car's own speed makes: none, as the player asked —
        // heard as a hiss under everything; the weather's wind is the archive's beds)
        roadScale: 0,
        airScale: 0,
        flat,
        horn: false,
        hornDetune: false,
      },
      this.env.flash,
    );
  }

  /**
   * The look at the instruments (docs/V3/plan/finish.md §五). The mark come to rest on the plate for 0.12 s is taken
   * as wanting to read it: the wheel and her hands on it fade to a quarter where they stand before the plate (the rest
   * of them as always), and the view is drawn in until the plate is four tenths bigger — she leans a little towards
   * it, the lens does the rest. Off the plate for 0.3 s, it is over; in over 0.15 s, out over 0.3 s.
   */
  private readonly gauges = { on: 0, off: 0, want: false, k: 0, zoom: 1, car: null as ModVehicle['view'] | null, box: { x: 0, y: 0, hx: 1, hy: 1 } };
  private readonly gaugeEye = new THREE.Vector3();
  private readonly gaugeDir = new THREE.Vector3();
  /** how far the look at the instruments is in (0 … 1) */
  get gaugeLook(): number {
    return this.gauges.k;
  }
  private stepGauges(dt: number, cam: THREE.PerspectiveCamera): void {
    const g = this.gauges;
    const v = this.seated;
    const c = GAUGE_LOOK && v && this.viewMode === 'cockpit' && this.seatAt !== 'pass' ? v.view.cluster : null;
    const fw = this.core.frame.rtScene.width;
    const fh = this.core.frame.rtScene.height;
    // (another vehicle's wheel, or none: the one that was faded is whole again)
    if (g.car && g.car !== v?.view) {
      g.car.wheelSeeThrough(0, fw, fh, null, this.core.renderer, this.core.scene, cam);
      g.car = null;
    }
    if (!c || !v) {
      if (g.k > 0) this.her.seeThrough(0);
      g.on = g.off = g.k = 0;
      g.want = false;
      g.zoom = 1;
      return;
    }
    cam.updateMatrixWorld();
    // (the mark on one of the cab's controls — the key in the plate's bite, the radio beside it — is for that control;
    // the wheel is looked through)
    const ctl = this.cockpit.aimed;
    const busy = !!ctl && ctl.cat !== 'steering' && ctl.cat !== 'door';
    const aimed = !busy && c.aimed(cam.getWorldPosition(this.gaugeEye), cam.getWorldDirection(this.gaugeDir));
    if (aimed) {
      g.on += dt;
      g.off = 0;
      if (g.on >= GAUGE_DWELL) g.want = true;
    } else {
      g.off += dt;
      g.on = 0;
      if (g.off >= GAUGE_LEAVE) g.want = false;
    }
    g.k = Math.max(0, Math.min(1, g.k + (g.want ? dt / GAUGE_IN : -dt / GAUGE_OUT)));
    const e = g.k * g.k * (3 - 2 * g.k);
    // she leans towards the plate a little (a tenth of the way, 4 cm at most); the lens makes up the rest of the four tenths
    let lean = 0;
    let dist = 1;
    if (e > 0) {
      // (the plate where the vehicle is now: Cluster.aimed has brought its world matrix up to this frame)
      const d = this.gaugeDir.setFromMatrixPosition(c.group.matrixWorld).sub(cam.position);
      dist = Math.max(0.1, d.length());
      lean = Math.min(0.04, dist * 0.1) * e;
      cam.position.addScaledVector(d, lean / dist);
      cam.updateMatrixWorld();
    }
    g.zoom = (1 + (GAUGE_ZOOM - 1) * e) * ((dist - lean) / dist);
    g.car = v.view;
    const box = e > 0.002 && c.screenBox(cam, fw, fh, g.box) ? g.box : null;
    v.view.wheelSeeThrough(e, fw, fh, box, this.core.renderer, this.core.scene, cam);
    if (box) this.her.seeThrough(e, box.x, box.y, box.hx, box.hy, fh);
    else this.her.seeThrough(0);
  }

  /** Her body for the frame (character/inGame.ts): on foot under the walker, in the driver's seat at the wheel. */
  private readonly herSeat = { eye: new THREE.Vector3(), fwd: new THREE.Vector3(), up: new THREE.Vector3(), lookYaw: 0, lookPitch: 0, wheel: null as THREE.Object3D | null, wheelRadius: 0.19, wheelPart: 'steer_std', throttle: 0, brake: 0, cab: true, bar: null as THREE.Object3D | null, lean: 0, leanPivot: new THREE.Vector3() };
  private updateHer(dt: number, cam: THREE.Camera): void {
    const her = this.her;
    if (!her.ready) return;
    const v = this.seated;
    let seat: typeof this.herSeat | null = null;
    if (v) {
      if (this.viewMode !== 'cockpit') this.rig.update(dt, v.sim, v.view.pose);
      const b = this.basis;
      v.sim.basis(b);
      const hs = this.herSeat;
      hs.eye.set(this.rig.x, this.rig.y, this.rig.z);
      hs.fwd.set(b[0], b[1], b[2]);
      hs.up.set(b[3], b[4], b[5]);
      hs.lookYaw = this.input.lookYaw;
      hs.lookPitch = this.input.lookPitch;
      hs.wheel = this.seatAt === 'pass' ? null : v.view.nodeOf('steering');
      hs.wheelPart = v.build.parts.steering?.part ?? 'steer_std';
      hs.bar = null;
      if (hs.wheel && partDef(v.build.parts.steering?.part ?? 'steer_std').steering?.bar) {
        hs.bar = hs.wheel;
        hs.wheel = null;
      }
      hs.lean = v.view.frame.balance ? v.sim.lean : 0;
      // (the line the tyres meet the road on, the bike leans about it: as the view does)
      const pose = v.view.pose;
      const py = v.sim.leanPivotY;
      hs.leanPivot.set(pose.x + b[3] * py, pose.y + b[4] * py, pose.z + b[5] * py);
      hs.throttle = v.sim.throttle;
      hs.brake = (v.sim as unknown as { brake?: number }).brake ?? 0;
      hs.cab = !v.view.frame.balance;
      seat = hs;
    }
    const view = this.viewMode === 'orbit' || (v && this.viewMode !== 'cockpit') ? 'outside' : !v && her.thirdPerson ? 'third' : 'first';
    const h = this.heldThing;
    const held = !v && h.shown && h.model ? { frame: h.handFrame, size: h.size, twoHanded: h.twoHanded, kind: h.kind, grip: h.marker('M_grip')?.clone().sub(h.centre) ?? null } : null;
    // what she wears: the hotbar's clothes put on (ModPlayer.worn) and the pack on her back
    const wear: Wear[] = [];
    const p = this.player;
    for (const [slot, it] of Object.entries(p.worn)) {
      const pattern = it ? ITEM_PATTERN[it.item] : undefined;
      if (!it || !pattern) continue;
      const d = itemDef(it.item);
      wear.push({ slot: slot as Wear['slot'], pattern, paint: d.paint, paint2: d.paint2 ?? d.paint });
    }
    if (p.pack && ITEM_PATTERN[p.pack.item]) {
      const d = itemDef(p.pack.item);
      wear.push({ slot: 'pack', pattern: ITEM_PATTERN[p.pack.item], paint: d.paint, paint2: d.paint2 ?? d.paint });
    }
    this.reachOut(dt, cam);
    her.update(dt, this.player.walker, seat, cam, view, held, wear, this.equipOpen);
  }

  /** how far her hand is out (0 … 1), how long the button's press is kept (a click is seen), where it went */
  private reachK = 0;
  private reachKeep = 0;
  private reachWas = false;

  /**
   * Her right hand goes to what the left button works (docs/V3/plan/finish.md §十): on foot the point under the mark
   * (a thing lying about, a door, a part, a device), within an arm's length; in a seat the cab's control under the
   * mark (the key, the lever, the handbrake, the radio). Out quickly as the button goes down, kept there at least a
   * fifth of a second (a click is a touch, not nothing), back as it is let go.
   */
  private reachOut(dt: number, cam: THREE.Camera): void {
    const r = this.her.reach;
    const p = this.player;
    const o = this.core.origin;
    const down = (p.primary || this.leftButton) && this.deadT < 0 && !this.menu.isOpen && !this.listV;
    let at = false;
    let press = false;
    const v = this.seated;
    if (v) {
      const m = this.cockpit.aimed;
      if (m && down) {
        v.view.model.updateMatrixWorld();
        v.view.model.localToWorld(r.at.set(m.pos.x, m.pos.y, m.pos.z));
        at = true;
        press = m.cat === 'horn' || m.cat === 'radio';
      }
    } else {
      const t = p.target;
      if (t && down && t.dist < 1.15 && !p.held && !p.placer?.placing) {
        r.at.set(p.eye.x + p.dir.x * t.dist - o.x, p.eye.y + p.dir.y * t.dist - o.y, p.eye.z + p.dir.z * t.dist - o.z);
        at = true;
      }
    }
    void cam;
    if (at && !this.reachWas) this.reachKeep = 0.22;
    this.reachWas = at;
    this.reachKeep = Math.max(0, this.reachKeep - dt);
    const want = at || this.reachKeep > 0 ? 1 : 0;
    if (at) r.press = press;
    this.reachK += (want - this.reachK) * (1 - Math.exp(-dt * (want ? 18 : 8)));
    if (this.reachK < 0.005) this.reachK = 0;
    r.w = this.reachK * this.reachK * (3 - 2 * this.reachK);
  }

  private get portalCullingReady(): boolean {
    return this.populated && (this.cloudsPrepared || this.params.shot);
  }

  private isVehicleInsideGarageBounds(v: ModVehicle): boolean {
    const body = v.sim.spec.body;
    const rad = Math.hypot(body.halfLength, body.halfWidth);
    const dx = Math.max(-7.06 - v.sim.px, 0, v.sim.px - 7.06);
    const dz = Math.max(-5.06 - v.sim.pz, 0, v.sim.pz - 5.06);
    return Math.hypot(dx, dz) <= rad;
  }

  private restoreOutdoorVisibility(): void {
    this.garageOutdoorsDirty = false;
    this.garagePortalLayerCulled = false;
    this.portalCacheKey = '';
    const cam = this.core.camera;
    if (this.worldView) {
      this.worldView.group.visible = true;
      if (this.worldView.meadow) this.worldView.meadow.group.visible = this.settings.grassDensity > 0;
      this.worldView.setPortalFilter(null, null);
      cullGroupByPortal(this.worldView.group, null, cam, true);
    }
    if (this.provingView) {
      this.provingView.root.visible = this.provingView.inRange;
      cullGroupByPortal(this.provingView.root, null, cam, true);
    }
    for (const view of [this.landmarks, this.geothermal, this.spires, this.wonders, this.waterfalls, this.heroPeaks, this.glaciers, this.beacons, this.skyFlocks, this.fish]) {
      if (!view) continue;
      view.group.visible = true;
      cullGroupByPortal(view.group, null, cam, true);
    }
    if (this.siteArt) {
      this.siteArt.group.visible = true;
      cullGroupByPortal(this.siteArt.group, null, cam, true);
    }
    if (this.doors) this.doors.group.visible = true;
    if (this.glints) this.glints.group.visible = true;
    for (const v of this.vehicles) v.view.root.visible = true;
    this.garage?.setOutdoorsCulled?.(false, null, null);
    if (this.core.shadows) this.core.shadows.skipFlora = false;
  }

  private applyGaragePortalCulling(): void {
    if (!this.portalCullingReady) return;
    if (this.place !== 'garage' || !this.garage) {
      if (this.garageOutdoorsDirty || this.garagePortalCulled || this.garagePortalLayerCulled) {
        this.restoreOutdoorVisibility();
      }
      this.garagePortalCulled = false;
      return;
    }
    const g = this.garage;
    const leafT = g.doorLeafProgress ? g.doorLeafProgress() : { left: 1, right: 1 };
    const cam = this.core.camera;
    const o = this.core.origin;
    cam.updateMatrixWorld();
    const ce = cam.matrixWorld.elements;
    const wKids = this.worldView ? this.worldView.group.children.length : 0;
    const tLeaves = this.worldView ? this.worldView.terrainLeafCount : 0;
    const pKids = this.provingView ? this.provingView.root.children.length : 0;
    const cacheKey = `${ce[0].toFixed(4)}|${ce[2].toFixed(4)}|${ce[5].toFixed(4)}|${ce[8].toFixed(4)}|${ce[10].toFixed(4)}|${ce[12].toFixed(3)}|${ce[13].toFixed(3)}|${ce[14].toFixed(3)}|${o.x}|${o.y}|${o.z}|${leafT.left.toFixed(3)}|${leafT.right.toFixed(3)}|${wKids}|${tLeaves}|${pKids}|${this.vehicles.length}|${this.settings.grassDensity}`;
    if (cacheKey === this.portalCacheKey && !this.garageOutdoorsDirty) return;
    this.portalCacheKey = cacheKey;
    const gwX = g.root.position.x + o.x;
    const gwY = g.root.position.y + o.y;
    const gwZ = g.root.position.z + o.z;
    const state = computeIndoorPortalState(cam, o, leafT, { x: gwX, y: gwY, z: gwZ });
    const culled = state.indoorsCam && !state.portalVisible;
    this.garagePortalCulled = culled;

    if (culled) {
      this.garageOutdoorsDirty = true;
      this.garagePortalLayerCulled = false;
      if (this.worldView) {
        this.worldView.group.visible = false;
        this.worldView.setPortalFilter(null, null);
        if (this.worldView.meadow) this.worldView.meadow.group.visible = false;
      }
      if (this.provingView) this.provingView.root.visible = false;
      if (this.landmarks) this.landmarks.group.visible = false;
      if (this.geothermal) this.geothermal.group.visible = false;
      if (this.spires) this.spires.group.visible = false;
      if (this.wonders) this.wonders.group.visible = false;
      if (this.waterfalls) this.waterfalls.group.visible = false;
      if (this.heroPeaks) this.heroPeaks.group.visible = false;
      if (this.glaciers) this.glaciers.group.visible = false;
      if (this.beacons) this.beacons.group.visible = false;
      if (this.skyFlocks) this.skyFlocks.group.visible = false;
      if (this.fish) this.fish.group.visible = false;
      if (this.siteArt) this.siteArt.group.visible = false;
      if (this.doors) this.doors.group.visible = false;
      if (this.glints) this.glints.group.visible = false;
      for (const v of this.vehicles) {
        v.view.root.visible = this.isVehicleInsideGarageBounds(v);
      }
      g.setOutdoorsCulled?.(true, null, null);
      if (this.core.shadows) this.core.shadows.skipFlora = true;
      this.core.mirror.plane = null;
      return;
    }

    if (this.garageOutdoorsDirty) {
      this.restoreOutdoorVisibility();
      this.portalCacheKey = cacheKey;
    } else if (this.core.shadows) {
      this.core.shadows.skipFlora = false;
    }

    if (state.indoorsCam && state.portalVisible && state.portalRects.length > 0 && !portalRectsCoverFullScreen(state.portalRects)) {
      this.garagePortalLayerCulled = true;
      const rects = state.portalRects;
      g.setOutdoorsCulled?.(false, state.portalNdc, cam);
      if (this.worldView) {
        cullGroupByPortal(this.worldView.group, rects, cam);
        this.worldView.setPortalFilter(
          (box) => boxVisibleThroughPortal(box, cam, rects),
          { x0: gwX - 7.5, x1: gwX + 7.5, z0: gwZ - 5.5, z1: gwZ + 5.5 },
        );
      }
      if (this.provingView && this.provingView.inRange) cullGroupByPortal(this.provingView.root, rects, cam);
      if (this.landmarks) cullGroupByPortal(this.landmarks.group, rects, cam);
      if (this.geothermal) cullGroupByPortal(this.geothermal.group, rects, cam);
      if (this.spires) cullGroupByPortal(this.spires.group, rects, cam);
      if (this.wonders) cullGroupByPortal(this.wonders.group, rects, cam);
      if (this.waterfalls) cullGroupByPortal(this.waterfalls.group, rects, cam);
      if (this.heroPeaks) cullGroupByPortal(this.heroPeaks.group, rects, cam);
      if (this.glaciers) cullGroupByPortal(this.glaciers.group, rects, cam);
      if (this.beacons) cullGroupByPortal(this.beacons.group, rects, cam);
      if (this.siteArt) cullGroupByPortal(this.siteArt.group, rects, cam);
      for (const v of this.vehicles) {
        if (this.isVehicleInsideGarageBounds(v)) {
          v.view.root.visible = true;
        } else {
          const body = v.sim.spec.body;
          const rad = Math.hypot(body.halfLength, body.halfWidth) + 1.0;
          this.tmpVehicleCenter.set(v.sim.px - o.x, v.sim.py - o.y + 0.8, v.sim.pz - o.z);
          v.view.root.visible = sphereVisibleThroughPortal(this.tmpVehicleCenter, rad, cam, rects);
        }
      }
    } else if (this.garagePortalLayerCulled) {
      this.restoreOutdoorVisibility();
      this.portalCacheKey = cacheKey;
    } else {
      g.setOutdoorsCulled?.(false, null, null);
    }
  }

  render(): void {
    this.applyGaragePortalCulling();
    if (this.env.shotMode) this.env.prepareShot();
    this.core.render(this.time);
    // (the game was just kept: its place's card again, with this frame for its picture)
    if (this.cardDue && !this.menu.isOpen && !this.cardShot?.busy) {
      this.cardDue = false;
      this.keepCard(true);
    }
  }

  frame(dt: number, uiDt = dt): void {
    this.lastUiDt = uiDt > 0 ? uiDt : dt > 0 ? dt : 1 / 60;
    this.step(dt);
    this.render();
    this.hud.update(this.lastUiDt, () => {
      const st = this.core.stats;
      return `${this.place}  ${st.calls} 次绘制  ${(st.triangles / 1000).toFixed(0)}k 三角形`;
    });
  }

  /** fixed steps without drawing (the screenshot harness) */
  simulate(seconds: number): void {
    const n = Math.max(1, Math.round(seconds * 60));
    const dt = seconds / n;
    const prev = this.batchSubstep;
    try {
      for (let i = 0; i < n; i++) {
        this.batchSubstep = seconds === 0 ? true : i < n - 1;
        this.step(dt, 1);
      }
      if (seconds === 0) {
        this.batchSubstep = false;
        this.step(0, 1);
      }
    } finally {
      this.batchSubstep = prev;
    }
  }

  /** Run a scripted drive burst, deferring slow view/UI/cloud rebuilds until the final sub-step. */
  runScriptedDrive(seconds: number, throttle = 1, steer = 0, brake = 0): void {
    const dt = 1 / 60;
    this.scripted = { steer, throttle, brake, handbrake: 0 };
    const prev = this.batchSubstep;
    try {
      for (let t = 0; t < seconds; t += dt) {
        this.batchSubstep = t + dt < seconds;
        this.step(dt, 1);
      }
    } finally {
      this.batchSubstep = prev;
      this.scripted = null;
    }
  }

  /** is the project car's windscreen clean (its body has no crust or dirt left on it, or the unit is done) */
  private windscreenClean(): boolean {
    const v = this.vehicles[0];
    if (!v) return false;
    const key = `${v.build.uid}:body`;
    const m = this.grime?.get(key);
    if (m) return m.doneDirt.has(5);
    return (v.build.crust ?? 0) + v.build.dirt < 0.05;
  }

  /** what is being cleaned, unit by unit (the probes') */
  grimeTelemetry(): Record<string, unknown> {
    return {
      masks: this.grime?.keys ?? [],
      texels: this.grime?.texels ?? 0,
      cleaning: [...this.cleaning.values()].map((c) => {
        const m = this.grime?.get(c.key);
        return {
          key: c.key,
          owner: c.owner,
          label: c.label,
          units: c.units.map((u) => ({ unit: u.unit, name: unitName(c.kind, u.unit, c.label), dirt: +u.dirt.toFixed(3), dirtWas: +u.dirtWas.toFixed(1), rust: +u.rust.toFixed(3), rustWas: +u.rustWas.toFixed(1) })),
          doneDirt: m ? [...m.doneDirt] : [],
          doneRust: m ? [...m.doneRust] : [],
        };
      }),
      scrub: this.player.scrub ? { hit: this.player.scrub.hit?.label ?? '', speed: +this.player.scrub.speed.toFixed(2) } : null,
      aim: this.player.scrubAim?.label ?? '',
    };
  }

  /** the wrecks about: how many there, kept, taken; each one there, what it is and where (the probes') */
  wreckTelemetry(): Record<string, unknown> | null {
    const wr = this.wrecks;
    if (!wr) return null;
    const sv = this.seated;
    const x = sv ? sv.sim.px : this.player.walker.x;
    const z = sv ? sv.sim.pz : this.player.walker.z;
    return {
      live: wr.live.size,
      kept: wr.kept.size,
      gone: wr.gone.size,
      spawned: wr.spawned,
      despawned: wr.despawned,
      flares: this.glints?.flares ?? 0,
      list: [...wr.live.values()].map((l) => ({
        id: l.spot.id,
        frame: l.v.build.frame,
        index: this.vehicles.indexOf(l.v),
        parts: Object.keys(l.v.build.parts).length,
        dist: Math.round(Math.hypot(l.v.sim.px - x, l.v.sim.pz - z) * 10) / 10,
        x: l.v.sim.px,
        z: l.v.sim.pz,
        y: l.v.sim.py,
        ready: !!l.sig,
        touched: wr.touched(l),
        finds: l.roll?.finds.map((f) => f.part) ?? [],
        riders: this.loose.ridersOf(l.v).length,
      })),
    };
  }

  telemetry(): Record<string, unknown> {
    const st = this.core.stats;
    const v = this.seated ?? this.focus;
    return {
      place: this.place,
      seated: !!this.seated,
      calls: st.calls,
      triangles: st.triangles,
      programs: st.programs,
      kmh: v?.sim.kmh ?? 0,
      exploded: this.vehicles.some((x) => x.sim.exploded),
      vehicles: this.vehicles.map((x) => ({ frame: x.build.frame, parts: Object.keys(x.build.parts).length, running: x.sys.running, x: x.sim.px, z: x.sim.pz })),
      loose: this.loose.list.length,
      wrecks: this.wreckTelemetry(),
      places: this.places?.telemetry() ?? null,
      siteArt: this.siteArt?.telemetry() ?? null,
      shake: { ...this.shake.parts },
      rumble: { ...this.pad.rumbleNow },
      dust: { live: this.dust.live, thrown: this.dust.thrown },
      tyres: (this.tyreNow?.loops ?? []).map((l) => `${l.name}:${l.gain.toFixed(2)}${l.cutoff ? `@${Math.round(l.cutoff)}` : ''}`),
      wipers: v ? { ...v.view.wipe, dirt: v.build.dirt, crust: v.build.crust ?? 0, blades: v.view.wipers.length } : null,
      tutorial: this.tutorialSteps().map((s) => (s.done ? 1 : 0)).join(''),
      steps: this.tutorialSteps().filter((s) => s.done).map((s) => s.id),
      kernel: this.kernel.telemetry(),
      // (the brush's shadow a spray can casts: on, its colour, its rim's warning of rust or dirt under it)
      brush: { on: carEnvUniforms.uBrushOn.value, hex: carEnvUniforms.uBrushColor.value.getHex(), warn: carEnvUniforms.uBrushWarn.value },
      ...(this.garage?.telemetry() ?? {}),
      ...this.player.telemetry(),
    };
  }
}

export { partDef };
