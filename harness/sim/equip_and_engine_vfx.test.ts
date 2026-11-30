import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { newInstance } from '../../src/core/modcar/build';
import { newItem } from '../../src/core/modcar/items';
import { airLines, VITALS } from '../../src/core/modcar/vitals';
import { cardHtml, cardStructureKey } from '../../src/game/modcar/cards';
import { EngineVfx, ENGINE_VFX_MAX_PUFFS, type VehicleVfxInput } from '../../src/game/modcar/engineVfx';
import { partCard } from '../../src/game/modcar/itemInfo';

function makeVehicleInput(overrides: Partial<VehicleVfxInput> = {}): VehicleVfxInput {
  const model = new THREE.Group();
  model.position.set(10, 0.5, 20);
  model.updateMatrixWorld(true);
  return {
    key: {},
    model,
    vx: 0,
    vy: 0,
    vz: 0,
    speed: 0,
    engPos: { x: 1.3, y: 0.2, z: 0 },
    radPos: { x: 1.72, y: 0.4, z: 0 },
    hoodLocal: { y: 0.87, halfZ: 0.56 },
    exhaustPos: { x: -1.8, y: 0.25, z: 0.3 },
    hasEngine: true,
    hoodOpen: false,
    heat: 45,
    overheatLock: false,
    running: true,
    cranking: false,
    throttle: 0.2,
    cond: 0.9,
    isRearEngine: false,
    ...overrides,
  };
}

describe('EngineVfx — pure restrained mechanical black smoke', () => {
  it('removes embers/splash-steam/hood-burst paths and stays completely idle (0 puffs) when heat < 65', () => {
    const vfx = new EngineVfx({ x: 0, y: 0, z: 0 });
    expect('embersMesh' in vfx).toBe(false);
    expect('liveEmbers' in vfx).toBe(false);
    expect('emitSplashSteam' in vfx).toBe(false);
    expect('emitHoodOpenBurst' in vfx).toBe(false);

    const v = makeVehicleInput({ heat: 64, cond: 0.95 });
    for (let i = 0; i < 30; i++) {
      vfx.stepVehicle(1 / 30, v);
      vfx.update(1 / 30, { x: 1, z: 0 });
    }
    expect(vfx.livePuffs).toBe(0);
    expect(vfx.totalEmitted).toBe(0);
    expect(vfx.plumeMesh.visible).toBe(false);
  });

  it('escalates cleanly from 65..85 restrained grey-black smoke to 85..95 thicker pure black smoke', () => {
    const vfxWarn = new EngineVfx({ x: 0, y: 0, z: 0 });
    const vWarn = makeVehicleInput({ heat: 75, cond: 0.95 });
    for (let i = 0; i < 30; i++) {
      vfxWarn.stepVehicle(1 / 30, vWarn);
      vfxWarn.update(1 / 30, { x: 0, z: 0 });
    }
    const warnCount = vfxWarn.totalEmitted;
    // heat = 75 -> rate = 6 + 8 * 0.5 = 10 puffs/s
    expect(warnCount).toBeGreaterThanOrEqual(8);
    expect(warnCount).toBeLessThanOrEqual(13);
    expect(vfxWarn.plumeMesh.visible).toBe(true);
    const warnStyle = vfxWarn.plumeMesh.geometry.getAttribute('aStyle') as THREE.InstancedBufferAttribute;
    expect(warnStyle.getX(0)).toBeGreaterThanOrEqual(0.55);
    expect(warnStyle.getX(0)).toBeLessThan(0.85);
    expect(warnStyle.getY(0)).toBeGreaterThanOrEqual(0.3);
    expect(warnStyle.getY(0)).toBeLessThanOrEqual(0.51);

    const vfxHot = new EngineVfx({ x: 0, y: 0, z: 0 });
    const vHot = makeVehicleInput({ heat: 92, cond: 0.95 });
    for (let i = 0; i < 30; i++) {
      vfxHot.stepVehicle(1 / 30, vHot);
      vfxHot.update(1 / 30, { x: 0, z: 0 });
    }
    // heat = 92 -> rate = 14 + 10 * 0.7 = 21 puffs/s
    expect(vfxHot.totalEmitted).toBeGreaterThan(warnCount * 1.5);
    const hotStyle = vfxHot.plumeMesh.geometry.getAttribute('aStyle') as THREE.InstancedBufferAttribute;
    expect(hotStyle.getX(0)).toBeGreaterThanOrEqual(0.88);
    expect(hotStyle.getY(0)).toBeGreaterThanOrEqual(0.55);
  });

  it('fires a one-shot 8-puff black shutdown burst + gentle cab jolt on 95% lockout transition', () => {
    const jolts: number[] = [];
    const vfx = new EngineVfx(
      { x: 0, y: 0, z: 0 },
      { joltDriver: (_key, strength) => jolts.push(strength) },
    );
    const key = {};
    // Establish prior unlocked vehicle state below warning threshold
    vfx.stepVehicle(1 / 60, makeVehicleInput({ key, heat: 60, overheatLock: false, running: true }));
    expect(vfx.totalEmitted).toBe(0);
    expect(vfx.shutdownBurstCount).toBe(0);

    // Cross into 95% lockout -> triggers 8-puff shutdown burst + jolt (dt=1/60 keeps continuous smokeDue < 1)
    vfx.stepVehicle(1 / 60, makeVehicleInput({ key, heat: 95, overheatLock: true, running: false }));
    expect(vfx.shutdownBurstCount).toBe(1);
    expect(vfx.totalEmitted).toBe(8);
    expect(jolts).toEqual([0.012]);

    // Staying locked must NOT re-trigger shutdownBurstCount
    vfx.stepVehicle(1 / 60, makeVehicleInput({ key, heat: 95, overheatLock: true, running: false }));
    expect(vfx.shutdownBurstCount).toBe(1);
    expect(jolts.length).toBe(1);
  });

  it('emits worn-engine tailpipe smoke and loose ground smoke strictly above 55% (stopping immediately at <= 55%)', () => {
    const vfx = new EngineVfx({ x: 0, y: 0, z: 0 });
    const wornCar = makeVehicleInput({ heat: 40, cond: 0.22, throttle: 0.8 });
    for (let i = 0; i < 30; i++) {
      vfx.stepVehicle(1 / 30, wornCar);
      vfx.update(1 / 30, { x: 0, z: 0 });
    }
    expect(vfx.totalEmitted).toBeGreaterThan(4);

    // Detached loose engine on ground: emits smoke at heat > 55%
    const obj = new THREE.Group();
    const beforeHot = vfx.totalEmitted;
    for (let i = 0; i < 30; i++) {
      vfx.stepLooseEngine(1 / 30, obj, 0, 0.2, 0, 82, false);
      vfx.update(1 / 30, { x: 0, z: 0 });
    }
    expect(vfx.totalEmitted - beforeHot).toBeGreaterThanOrEqual(7);

    // At heat <= 55%, stops emitting immediately (0 new puffs)
    const beforeCool = vfx.totalEmitted;
    for (let i = 0; i < 30; i++) {
      vfx.stepLooseEngine(1 / 30, obj, 0, 0.2, 0, 55, true);
      vfx.stepLooseEngine(1 / 30, obj, 0, 0.2, 0, 40, false);
      vfx.update(1 / 30, { x: 0, z: 0 });
    }
    expect(vfx.totalEmitted - beforeCool).toBe(0);
  });

  it('remains bounded at MAX_PUFFS and preserves world-to-render offsets cleanly across floating origin rebases', () => {
    const origin = { x: 0, y: 0, z: 0 };
    const vfx = new EngineVfx(origin);
    for (let i = 0; i < ENGINE_VFX_MAX_PUFFS + 120; i++) {
      vfx.spawnPuff(1000, 1, 2000, 0, 0.5, 0, {
        life: 2.0,
        startSize: 0.12,
        endSize: 0.6,
        dark: 0.9,
        alpha: 0.6,
        rise: 1.0,
      });
    }
    expect(vfx.livePuffs).toBeLessThanOrEqual(ENGINE_VFX_MAX_PUFFS);

    vfx.update(1 / 60, { x: 0, z: 0 });
    const posAttr = vfx.plumeMesh.geometry.getAttribute('aPos') as THREE.InstancedBufferAttribute;
    const xBefore = posAttr.getX(0);
    // Shift floating origin by +1024 m along X
    origin.x = 1024;
    vfx.update(1 / 60, { x: 0, z: 0 });
    const xAfter = posAttr.getX(0);
    expect(Math.abs(xAfter - (xBefore - 1024))).toBeLessThan(1.5);
  });
});

describe('Pinned ND engine temperature bar (topBars & zero-flicker structure)', () => {
  it('renders topBars as the very first .sec inside .bd (above blurb, curve, and oil bar) in both full and compact modes', () => {
    const eng = newInstance('eng_i4', { cond: 0.85 });
    eng.heat = 78;
    const card = partCard(eng, { place: 'ground' });
    expect(card.topBars?.length).toBe(1);
    expect(card.topBars![0].label).toBe('引擎温度');
    expect(card.topBars![0].max).toBe(100);
    expect(card.topBars![0].text).toBe('78% · 地面降温中');
    expect(card.topBars![0].text).not.toContain('°C');
    expect(card.topBars![0].text).not.toContain('水温');
    expect(card.notes.some((n) => n.text.includes('°C') || n.text.includes('水温') || n.text.includes('过热'))).toBe(false);

    // Full mode: data-topbar="0" is the very first section in .bd, before blurb (.desc), curve (svg.cv), and oil bar (data-bar="0")
    const full = cardHtml(card, false);
    const fullBd = full.indexOf('<div class="bd">');
    const fullTopBar = full.indexOf('data-topbar="0"');
    const fullDesc = full.indexOf('class="desc"');
    const fullCurve = full.indexOf('class="cv"');
    const fullOil = full.indexOf('data-bar="0"');
    expect(fullBd).toBeGreaterThan(-1);
    expect(fullTopBar).toBeGreaterThan(fullBd);
    expect(fullTopBar).toBeLessThan(fullDesc);
    expect(fullTopBar).toBeLessThan(fullCurve);
    expect(fullTopBar).toBeLessThan(fullOil);

    // Compact mode: topBars still pinned as the first section inside .bd (ahead of oil bar)
    const compact = cardHtml(card, true);
    const compactBd = compact.indexOf('<div class="bd">');
    const compactTopBar = compact.indexOf('data-topbar="0"');
    const compactOil = compact.indexOf('data-bar="0"');
    expect(compactBd).toBeGreaterThan(-1);
    expect(compactTopBar).toBeGreaterThan(compactBd);
    expect(compactTopBar).toBeLessThan(compactOil);
  });

  it('keeps partCard().key and cardStructureKey() 100% invariant across 95 -> 89 -> 74 -> 49 -> 20 cooling while colours and contextual text update', () => {
    const eng = newInstance('eng_i4', { cond: 0.9 });
    const steps: { heat: number; lock: boolean; colour: string; groundText: string; mountedText: string }[] = [
      { heat: 95, lock: true, colour: '#ff6b5a', groundText: '95% · 地面降温中（≤55%解锁）', mountedText: '95% · 过热锁定（拆放地面散热）' },
      { heat: 89, lock: false, colour: '#f28b3c', groundText: '89% · 地面降温中', mountedText: '89% · 偏高' },
      { heat: 74, lock: false, colour: '#f0b43a', groundText: '74% · 地面降温中', mountedText: '74% · 偏高' },
      { heat: 49, lock: false, colour: '#55cf6a', groundText: '49% · 已冷却可启动', mountedText: '49% · 正常' },
      { heat: 20, lock: false, colour: '#55cf6a', groundText: '20% · 正常', mountedText: '20% · 正常' },
    ];

    const keys = new Set<string>();
    const structKeys = new Set<string>();
    for (const s of steps) {
      eng.heat = s.heat;
      if (s.lock) eng.overheatLock = true;
      else delete eng.overheatLock;

      const cGround = partCard(eng, { place: 'ground' });
      keys.add(cGround.key);
      structKeys.add(cardStructureKey(cGround));
      expect(cGround.topBars![0].colour).toBe(s.colour);
      expect(cGround.topBars![0].text).toBe(s.groundText);

      const cMounted = partCard(eng, { place: 'mounted' });
      expect(cMounted.key).toBe(cGround.key);
      expect(cMounted.topBars![0].colour).toBe(s.colour);
      expect(cMounted.topBars![0].text).toBe(s.mountedText);
    }

    // Zero DOM rebuild triggers across all 4 colour bands and status changes
    expect(keys.size).toBe(1);
    expect(structKeys.size).toBe(1);

    // Hand and cargo contexts report '散热中' while > 55%
    eng.heat = 74;
    delete eng.overheatLock;
    expect(partCard(eng, { place: 'hand' }).topBars![0].text).toBe('74% · 散热中');
    expect(partCard(eng, { place: 'cargo' }).topBars![0].text).toBe('74% · 散热中');
  });
});

describe('Equipment thermal delta preview coupling', () => {
  it('equipping winter down jacket shifts safe cold line lower while keeping heat-line penalty bounded', () => {
    const base = airLines(4, false, VITALS, -12);
    const down = newItem('wear_down');
    expect(down.item).toBe('wear_down');
    const dressed = airLines(4 + 10, false, VITALS, -12);
    expect(dressed.cold).toBeLessThan(base.cold);

    // Stripping heavy winter gear in desert raises heat safety line
    const hotDressed = airLines(24, false, VITALS, 35);
    const hotStripped = airLines(4, false, VITALS, 35);
    expect(hotStripped.hot).toBeGreaterThan(hotDressed.hot);
  });
});
