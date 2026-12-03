/**
 * Comprehensive unit & integration suite for the 6-phase AAA Menu, Settings, Keybinds,
 * Single Loading Screen, 3D Character Creator Look, 4 Save Slots, Units, and 3-Tier Difficulty.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DIFFICULTIES, DIFFICULTY, difficultyOf, vitalsRules } from '../../src/core/modcar/difficulty';
import {
  convertDistance,
  convertSpeed,
  convertTemp,
  convertTempDelta,
  formatDistance,
  formatSpeed,
  formatTemp,
  formatTempDelta,
  KMH_TO_MPH,
  setActiveUnits,
} from '../../src/core/modcar/units';
import { VITALS } from '../../src/core/modcar/vitals';
import { cleanLook, DEFAULT_LOOK, HELMETS, OUTFITS, randomLook, SKINS, STRIPES, VISORS } from '../../src/game/character/looks';
import { BIND_SPECS, contextsConflict, KeybindManager } from '../../src/game/keybinds';
import { InputManager, MODCAR_KEYS, type Action } from '../../src/game/input';
import { dict, formatDifficultyBadge } from '../../src/game/modcar/i18n';
import { MenuCamera } from '../../src/game/modcar/menuCamera';
import { MenuKeys } from '../../src/game/modcar/menuKeys';
import { MenuSettings } from '../../src/game/modcar/menuSettings';
import * as THREE from 'three';
import {
  applyPreset,
  cleanSettings,
  DEFAULT_SETTINGS,
  detectPreset,
  estimateVramGb,
  GRAPHICS_PRESETS,
  loadSettings,
  renderQualityOf,
  saveSettings,
  type Settings,
} from '../../src/game/modcar/settings';
import { activeSlot, clearSlot, setActiveSlot, slotMeta, SLOTS, writeSlotMeta } from '../../src/game/modcar/slots';

function stubStorage() {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
  });
  return store;
}

afterEach(() => {
  vi.unstubAllGlobals();
  setActiveUnits({ speed: 'kmh', temp: 'c' });
});

describe('Phase 1: Unified Single Loading Screen HTML contract', () => {
  for (const file of ['modcar.html', 'index.html']) {
    it(`${file} keeps only the warm cel-ink #mc-load screen and has zero legacy #boot`, () => {
      const html = readFileSync(resolve(process.cwd(), file), 'utf8');
      expect(html).toContain('id="mc-load"');
      expect(html).toContain('驶向风的那头');
      expect(html).toContain('前方三百公里，再无修理厂');
      expect(html).toContain('正在把零件搬进车库……');
      expect(html).not.toContain('id="boot"');
      expect(html).not.toContain('#boot');
    });
  }
});

describe('Phase 2: Real Settings, Presets, VRAM Estimator & Units', () => {
  it('migrates legacy minimal settings cleanly and clamps out-of-range values', () => {
    const legacy = cleanSettings({ quality: 'low', volume: 0.45, look: 999, fov: -999, renderScale: 5 } as never);
    expect(legacy.quality).toBe('low');
    expect(legacy.shadowQuality).toBe(GRAPHICS_PRESETS.low.shadowQuality);
    expect(legacy.grassDensity).toBe(GRAPHICS_PRESETS.low.grassDensity);
    expect(legacy.smaa).toBe(false);
    expect(legacy.volume).toBeCloseTo(0.45, 4);
    expect(legacy.look).toBe(2.5);
    expect(legacy.fov).toBe(-10);
    expect(legacy.renderScale).toBe(1.5);
  });

  it('applies presets, detects custom deviations, and persists round-trip in localStorage', () => {
    stubStorage();
    for (const p of ['low', 'med', 'high', 'ultra'] as const) {
      const applied = applyPreset(DEFAULT_SETTINGS, p);
      expect(detectPreset(applied)).toBe(p);
    }
    const custom = { ...applyPreset(DEFAULT_SETTINGS, 'high'), bloom: false };
    expect(detectPreset(custom)).toBe('custom');
    expect(renderQualityOf('ultra')).toBe('high');
    expect(renderQualityOf('med')).toBe('med');
    expect(renderQualityOf('low')).toBe('low');

    saveSettings(custom);
    const loaded = loadSettings();
    expect(loaded.bloom).toBe(false);
    expect(loaded.volVehicle).toBe(DEFAULT_SETTINGS.volVehicle);
  });

  it('estimates VRAM monotonically across presets and individual GPU toggles', () => {
    const low = estimateVramGb(applyPreset(DEFAULT_SETTINGS, 'low'), 1920, 1080, 1);
    const med = estimateVramGb(applyPreset(DEFAULT_SETTINGS, 'med'), 1920, 1080, 1);
    const high = estimateVramGb(applyPreset(DEFAULT_SETTINGS, 'high'), 1920, 1080, 1);
    const ultra = estimateVramGb(applyPreset(DEFAULT_SETTINGS, 'ultra'), 1920, 1080, 1);
    expect(low).toBeLessThan(med);
    expect(med).toBeLessThan(high);
    expect(high).toBeLessThan(ultra);

    const noShadow = estimateVramGb({ ...DEFAULT_SETTINGS, shadowQuality: 'off' }, 1920, 1080, 1);
    expect(noShadow).toBeLessThan(high);
  });

  it('converts speed, distance, temperature, and temperature deltas accurately', () => {
    expect(convertSpeed(100, 'kmh')).toBe(100);
    expect(convertSpeed(100, 'mph')).toBeCloseTo(100 * KMH_TO_MPH, 4);
    expect(convertDistance(10, 'mph')).toBeCloseTo(10 * KMH_TO_MPH, 4);
    expect(convertTemp(0, 'f')).toBe(32);
    expect(convertTemp(37, 'f')).toBeCloseTo(98.6, 2);
    expect(convertTemp(100, 'f')).toBe(212);
    // Temperature deltas must NOT add +32
    expect(convertTempDelta(10, 'f')).toBeCloseTo(18, 4);
    expect(convertTempDelta(-5, 'f')).toBeCloseTo(-9, 4);

    setActiveUnits({ speed: 'mph', temp: 'f' });
    expect(formatSpeed(100)).toBe('62 mph');
    expect(formatDistance(10)).toBe('6.2 mi');
    expect(formatTemp(0)).toBe('32 °F');
    expect(formatTempDelta(5)).toBe('+9 °F');
  });
});

describe('Phase 3: AAA Context-Aware KeybindManager', () => {
  it('registers all 28 bindings with context-aware conflict rules and Escape lock', () => {
    stubStorage();
    expect(BIND_SPECS.length).toBe(28);
    expect(contextsConflict('foot', 'drive')).toBe(false);
    expect(contextsConflict('foot', 'foot')).toBe(true);
    expect(contextsConflict('shared', 'foot')).toBe(true);
    expect(contextsConflict('shared', 'drive')).toBe(true);
    expect(contextsConflict('ui', 'foot')).toBe(true);

    const kb = new KeybindManager(true);
    expect(kb.codeOf('pauseMenu')).toBe('Escape');
    expect(kb.rebind('pauseMenu', 'KeyP').ok).toBe(false);
    expect(kb.rebind('crouch', 'Escape').ok).toBe(false);
    expect(kb.codeOf('pauseMenu')).toBe('Escape');

    // Foot vs drive sharing same key is allowed without swapping
    const rShare = kb.rebind('throttle', 'KeyW');
    expect(rShare.ok).toBe(true);
    expect(kb.codeOf('moveForward')).toBe('KeyW');

    // Same-context or shared conflict auto-swaps cleanly
    const rSwap = kb.rebind('useSecondary', 'KeyR');
    expect(rSwap.ok).toBe(true);
    expect(rSwap.swapped?.length).toBe(1);
    expect(rSwap.swapped?.[0].id).toBe('place');
    expect(kb.codeOf('useSecondary')).toBe('KeyR');
    expect(kb.codeOf('place')).toBe('KeyE');

    // Persists across reload
    const kb2 = new KeybindManager(true);
    expect(kb2.codeOf('useSecondary')).toBe('KeyR');
    expect(kb2.codeOf('place')).toBe('KeyE');

    // Single reset & global reset + change notifications
    let changes = 0;
    kb2.onChange(() => changes++);
    kb2.resetOne('useSecondary');
    expect(kb2.codeOf('useSecondary')).toBe('KeyE');
    expect(kb2.codeOf('place')).toBe('KeyR');
    expect(changes).toBeGreaterThan(0);

    kb2.rebind('crouch', 'KeyX');
    expect(kb2.codeOf('crouch')).toBe('KeyX');
    kb2.resetAll();
    expect(kb2.codeOf('crouch')).toBe('KeyC');
  });

  it('formats labels across ZH/EN, KBM/Gamepad glyph modes, and seated vs on-foot contexts', () => {
    const kb = new KeybindManager(false);
    expect(kb.labelOf('jump', 'zh', 'kbm')).toBe('空格');
    expect(kb.labelOf('jump', 'en', 'kbm')).toBe('SPACE');
    expect(kb.labelOf('jump', 'zh', 'pad')).toBe('A');

    kb.rebind('useSecondary', 'KeyG');
    expect(kb.displayForToken('E', 'zh', 'kbm', false)).toBe('G');

    kb.rebind('throttle', 'ArrowUp');
    expect(kb.displayForToken('W', 'zh', 'kbm', false)).toBe('W');
    expect(kb.displayForToken('W', 'zh', 'kbm', true)).toBe('↑');
  });

  it('maintains conflict-free invariant on cross-context rebind, fallback relocation, resetOne, load, and fuzz sequences', () => {
    const store = stubStorage();
    const findConflicts = (mgr: KeybindManager) => {
      const bad: [string, string, string][] = [];
      for (let i = 0; i < BIND_SPECS.length; i++) {
        for (let j = i + 1; j < BIND_SPECS.length; j++) {
          const a = BIND_SPECS[i];
          const b = BIND_SPECS[j];
          const ca = mgr.codeOf(a.id);
          if (ca === mgr.codeOf(b.id) && contextsConflict(a.ctx, b.ctx)) {
            bad.push([a.id, b.id, ca]);
          }
        }
      }
      return bad;
    };

    // 1. Exact audit regression: moveForward (foot, KeyW shared with drive throttle) -> KeyE (useSecondary, shared)
    const kb = new KeybindManager(false);
    expect(findConflicts(kb)).toEqual([]);
    const res = kb.rebind('moveForward', 'KeyE');
    expect(res.ok).toBe(true);
    expect(kb.codeOf('moveForward')).toBe('KeyE');
    expect(kb.codeOf('throttle')).toBe('KeyW');
    const movedUse = kb.codeOf('useSecondary');
    expect(movedUse).not.toBe('KeyW');
    expect(movedUse).not.toBe('KeyE');
    expect(movedUse).not.toBe('Escape');
    expect(movedUse.length).toBeGreaterThan(0);
    expect(res.swapped).toEqual([{ id: 'useSecondary', prevCode: 'KeyE', nextCode: movedUse }]);
    expect(findConflicts(kb)).toEqual([]);

    // resetOne preserves conflict-free invariant
    expect(kb.resetOne('useSecondary').ok).toBe(true);
    expect(kb.codeOf('useSecondary')).toBe('KeyE');
    expect(findConflicts(kb)).toEqual([]);
    expect(kb.resetOne('moveForward').ok).toBe(true);
    expect(kb.codeOf('moveForward')).toBe('KeyW');
    expect(findConflicts(kb)).toEqual([]);

    // 2. Shared -> foot+drive shared key (KeyW) cleanly moves both twins to oldCode (KeyE)
    kb.resetAll();
    const resShared = kb.rebind('useSecondary', 'KeyW');
    expect(resShared.ok).toBe(true);
    expect(kb.codeOf('useSecondary')).toBe('KeyW');
    expect(kb.codeOf('moveForward')).toBe('KeyE');
    expect(kb.codeOf('throttle')).toBe('KeyE');
    expect(findConflicts(kb)).toEqual([]);

    // 2b. Fallback prefers other.def when free, and direct 2-way swap still works when oldCode is free
    kb.resetAll();
    expect(kb.rebind('useSecondary', 'KeyZ').ok).toBe(true);
    const resDefFallback = kb.rebind('moveForward', 'KeyZ');
    expect(resDefFallback.ok).toBe(true);
    expect(kb.codeOf('moveForward')).toBe('KeyZ');
    expect(kb.codeOf('throttle')).toBe('KeyW');
    expect(kb.codeOf('useSecondary')).toBe('KeyE'); // returned to other.def since KeyW is occupied by throttle
    expect(resDefFallback.swapped).toEqual([{ id: 'useSecondary', prevCode: 'KeyZ', nextCode: 'KeyE' }]);
    expect(findConflicts(kb)).toEqual([]);

    kb.resetAll();
    expect(kb.rebind('throttle', 'ArrowUp').ok).toBe(true); // vacates KeyW for drive
    const resDirectSwap = kb.rebind('moveForward', 'KeyE');
    expect(resDirectSwap.ok).toBe(true);
    expect(kb.codeOf('moveForward')).toBe('KeyE');
    expect(kb.codeOf('useSecondary')).toBe('KeyW'); // direct 2-way swap since KeyW is now free
    expect(resDirectSwap.swapped).toEqual([{ id: 'useSecondary', prevCode: 'KeyE', nextCode: 'KeyW' }]);
    expect(findConflicts(kb)).toEqual([]);

    // 2c. Rejects invalid/whitespace codes and invalid action IDs consistently
    expect(kb.rebind('moveForward', '')).toEqual({ ok: false, reason: 'invalid' });
    expect(kb.rebind('moveForward', '   ')).toEqual({ ok: false, reason: 'invalid' });
    expect(kb.rebind('moveForward', 'KeyW ')).toEqual({ ok: false, reason: 'invalid' });
    expect(kb.resetOne('nonexistent' as never)).toEqual({ ok: false, reason: 'invalid' });
    expect(kb.resetOne('pauseMenu')).toEqual({ ok: false, reason: 'locked' });

    // 3. Corrupted legacy localStorage with conflict/whitespace/partial keys is sanitized and healed on load()
    store.set('modcar.keybinds', JSON.stringify({ moveForward: 'KeyE', useSecondary: 'KeyW', crouch: '   ' }));
    const repaired = new KeybindManager(true);
    expect(repaired.codeOf('moveForward')).toBe('KeyE');
    expect(repaired.codeOf('throttle')).toBe('KeyW');
    expect(repaired.codeOf('crouch')).toBe('KeyC');
    expect(repaired.codeOf('useSecondary')).not.toBe('KeyW');
    expect(repaired.codeOf('useSecondary')).not.toBe('KeyE');
    expect(findConflicts(repaired)).toEqual([]);
    // Repaired bindings are persisted back to storage
    const savedRepaired = JSON.parse(store.get('modcar.keybinds') ?? '{}') as Record<string, string>;
    expect(savedRepaired.useSecondary).toBe(repaired.codeOf('useSecondary'));
    // Reloading partial storage on an already-mutated instance resets unspecified keys cleanly
    repaired.rebind('horn', 'KeyX');
    store.set('modcar.keybinds', JSON.stringify({ moveForward: 'KeyZ' }));
    repaired.load();
    expect(repaired.codeOf('moveForward')).toBe('KeyZ');
    expect(repaired.codeOf('horn')).toBe('KeyH');
    // JSON array storage is ignored safely
    store.set('modcar.keybinds', JSON.stringify(['KeyX']));
    repaired.load();
    expect(repaired.codeOf('moveForward')).toBe('KeyZ');
    expect(findConflicts(repaired)).toEqual([]);

    // 4. Exhaustive deterministic fuzz across all non-locked actions, fallbacks, and resetOne
    const fuzzKb = new KeybindManager(false);
    const nonLocked = BIND_SPECS.filter((s) => !s.locked).map((s) => s.id);
    const pool = [
      'KeyW', 'KeyS', 'KeyA', 'KeyD', 'Space', 'KeyE', 'KeyQ', 'KeyR', 'KeyF', 'KeyV',
      'KeyC', 'KeyH', 'KeyI', 'KeyG', 'KeyZ', 'KeyX', 'KeyB', 'KeyN', 'KeyM', 'KeyP',
      'KeyO', 'KeyL', 'Semicolon', 'BracketLeft', 'BracketRight', 'Minus', 'Equal', 'Backquote',
      'Escape',
    ];
    let seed = 0x5eed1234;
    const nextRand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed;
    };
    for (let step = 0; step < 250; step++) {
      const id = nonLocked[nextRand() % nonLocked.length];
      if (step % 7 === 0) {
        fuzzKb.resetOne(id);
      } else {
        const code = pool[nextRand() % pool.length];
        const r = fuzzKb.rebind(id, code);
        if (code === 'Escape') expect(r.ok).toBe(false);
      }
      expect(fuzzKb.codeOf('pauseMenu')).toBe('Escape');
      expect(findConflicts(fuzzKb)).toEqual([]);
    }
  });

  it('formats MenuKeys toast accurately for fallback reassignments vs direct 2-way swaps', () => {
    const kb = new KeybindManager(false);
    const mk = new MenuKeys(() => {}, kb);
    const fakeKey = (code: string) =>
      ({ code, repeat: false, preventDefault: () => {}, stopImmediatePropagation: () => {} }) as unknown as KeyboardEvent;

    // Fallback reassignment: moveForward (KeyW, shared with throttle) -> KeyE (displaces useSecondary to KeyG)
    mk.listening = 'moveForward';
    expect(mk.handleKeyDown(fakeKey('KeyE'), 'zh')).toBe(true);
    expect(mk.toast).toContain('前进');
    expect(mk.toast).toContain('E');
    expect(mk.toast).toContain('次要使用 / 互动');
    expect(mk.toast).toContain('G');
    expect(mk.toast).not.toContain('互换');

    // English fallback toast
    kb.resetAll();
    mk.listening = 'moveForward';
    expect(mk.handleKeyDown(fakeKey('KeyE'), 'en')).toBe(true);
    expect(mk.toast).toContain('Move Forward');
    expect(mk.toast).toContain('Use / Interact');
    expect(mk.toast).toContain('G');
    expect(mk.toast).not.toContain('Swapped');

    // Direct 2-way swap still reports Swapped / 互换
    kb.resetAll();
    mk.listening = 'useSecondary';
    expect(mk.handleKeyDown(fakeKey('KeyR'), 'zh')).toBe(true);
    expect(mk.toast).toContain('互换');
    expect(mk.toast).toContain('摆放物品');
  });

  it('switches Settings header tab glyphs dynamically between Q/E (kbm) and LB/RB (pad)', () => {
    let cur: Settings = { ...DEFAULT_SETTINGS, glyphMode: 'kbm' };
    const panel = new MenuSettings({
      settings: () => cur,
      previewSettings: (s) => {
        cur = s;
      },
      commitSettings: (s) => {
        cur = s;
      },
      assists: () => [],
      toggleAssist: () => {},
      onClose: () => {},
      onRedraw: () => {},
    });
    const kbmHtml = panel.renderHtml();
    expect(kbmHtml).toContain('<span class="st-qhint">Q</span>');
    expect(kbmHtml).toContain('<span class="st-qhint">E</span>');

    panel.draft = { ...panel.draft, glyphMode: 'pad' };
    const padHtml = panel.renderHtml();
    expect(padHtml).toContain('<span class="st-qhint">LB</span>');
    expect(padHtml).toContain('<span class="st-qhint">RB</span>');
    expect(padHtml).not.toContain('<span class="st-qhint">Q</span>');
    expect(padHtml).not.toContain('<span class="st-qhint">E</span>');
  });

  it('suppresses sprint ShiftRight mirror when a conflicting action is bound to ShiftRight', () => {
    const winListeners = new Map<string, ((e: unknown) => void)[]>();
    vi.stubGlobal('window', {
      addEventListener: (type: string, fn: (e: unknown) => void) => {
        const list = winListeners.get(type) ?? [];
        list.push(fn);
        winListeners.set(type, list);
      },
    });
    vi.stubGlobal('document', { addEventListener: () => {}, pointerLockElement: null });

    const kb = new KeybindManager(false);
    const fakeCanvas = { addEventListener: () => {} } as unknown as HTMLCanvasElement;
    const input = new InputManager(fakeCanvas, MODCAR_KEYS, kb);

    // Default: ShiftRight mirrors sprint (ShiftLeft)
    expect(kb.matches('ShiftRight', 'sprint')).toBe(true);
    for (const fn of winListeners.get('keydown') ?? []) fn({ code: 'ShiftRight', repeat: false, preventDefault: () => {} });
    expect(input.isActionDown('sprint')).toBe(true);

    // Non-conflicting drive action on ShiftRight still allows foot sprint mirror
    expect(kb.rebind('horn', 'ShiftRight').ok).toBe(true);
    expect(kb.matches('ShiftRight', 'sprint')).toBe(true);
    expect(input.isActionDown('sprint')).toBe(true);

    // Conflicting foot/shared action on ShiftRight suppresses sprint mirror (no dual-fire)
    expect(kb.rebind('crouch', 'ShiftRight').ok).toBe(true);
    expect(kb.matches('ShiftRight', 'crouch')).toBe(true);
    expect(kb.matches('ShiftRight', 'sprint')).toBe(false);
    expect(input.isActionDown('crouch')).toBe(true);
    expect(input.isActionDown('sprint')).toBe(false);
  });

  it('resets active listening and warn toast styling when Settings Defaults is triggered on Keybinds tab', () => {
    let cur: Settings = { ...DEFAULT_SETTINGS };
    const panel = new MenuSettings({
      settings: () => cur,
      previewSettings: (s) => {
        cur = s;
      },
      commitSettings: (s) => {
        cur = s;
      },
      assists: () => [],
      toggleAssist: () => {},
      onClose: () => {},
      onRedraw: () => {},
    });
    panel.open('keys');
    const makeEl = (attrs: Record<string, string>) =>
      ({
        dataset: attrs,
        closest(sel: string) {
          const m = /^\[data-([a-z-]+)\]$/.exec(sel);
          if (!m) return null;
          const camel = m[1].replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
          return camel in attrs ? this : null;
        },
      }) as unknown as HTMLElement;

    // Clicking locked pauseMenu sets warn toast
    expect(panel.handleClick(makeEl({ kbBind: 'pauseMenu', kbLocked: '1' }))).toBe(true);
    expect(panel.renderHtml()).toContain('class="kb-toast warn"');

    // Entering listening mode then clicking Settings footer Defaults cancels listening & resets toast to info
    panel.keys.listening = 'moveForward';
    expect(panel.handleClick(makeEl({ stAct: 'defaults' }))).toBe(true);
    expect(panel.keys.isListening).toBe(false);
    const html = panel.renderHtml();
    expect(html).toContain('class="kb-toast info"');
    expect(html).not.toContain('class="kb-toast warn"');
    expect(html).toContain(dict('zh').keysResetToast);

    // Switching language clears stale prior-language keybind toast
    expect(panel.handleClick(makeEl({ stSeg: 'lang', stVal: 'en' }))).toBe(true);
    expect(panel.keys.toast).toBe('');
  });
});

describe('Phase 4 & 5: Extended CharacterLook, 4 Save Slots, 3 Difficulties & Bilingual i18n', () => {
  it('supports 6 skins, 8 helmets, 8 stripes, 5 visors, 5 outfits and migrates legacy 2-field looks', () => {
    expect(SKINS.length).toBe(6);
    expect(HELMETS.length).toBe(8);
    expect(STRIPES.length).toBe(8);
    expect(VISORS.length).toBe(5);
    expect(OUTFITS.length).toBe(5);

    const legacy = cleanLook({ skin: 2, helmet: 4 });
    expect(legacy.skin).toBe(2);
    expect(legacy.helmet).toBe(4);
    expect(legacy.stripe).toBe(HELMETS[4].defaultStripe);
    expect(legacy.stripeStyle).toBe(1);
    expect(legacy.visor).toBe(0);
    expect(legacy.outfit).toBe(0);

    const clamped = cleanLook({ skin: -1, helmet: 99, stripe: 99, stripeStyle: 9, visor: -3, outfit: 42 });
    expect(clamped).toEqual(DEFAULT_LOOK);

    for (let i = 0; i < 20; i++) {
      const r = randomLook();
      expect(cleanLook(r)).toEqual(r);
    }
  });

  it('supports 4 save slots with driver name and full CharacterLook metadata', () => {
    stubStorage();
    expect(SLOTS).toBe(4);
    setActiveSlot(3);
    expect(activeSlot()).toBe(3);

    const look = { skin: 3, helmet: 6, stripe: 4, stripeStyle: 2 as const, visor: 2, outfit: 1 };
    writeSlotMeta(3, {
      day: 4,
      km: 82.5,
      car: '方糖',
      difficulty: '标准公路',
      minutes: 95,
      at: 1700000000000,
      name: '林岚',
      look,
    });
    const m = slotMeta(3);
    expect(m?.name).toBe('林岚');
    expect(m?.look).toEqual(look);
    clearSlot(3);
    expect(slotMeta(3)).toBeNull();
  });

  it('exposes 3 balanced difficulties preserving standard === VITALS and legacy coercion', () => {
    expect([...DIFFICULTIES]).toEqual(['relaxed', 'standard', 'hard']);
    expect(vitalsRules('standard')).toBe(VITALS);
    expect(DIFFICULTY.relaxed.supply).toBeGreaterThan(DIFFICULTY.standard.supply);
    expect(DIFFICULTY.standard.supply).toBeGreaterThan(DIFFICULTY.hard.supply);
    expect(DIFFICULTY.relaxed.hunger).toBeLessThan(DIFFICULTY.standard.hunger);
    expect(DIFFICULTY.standard.hunger).toBeLessThan(DIFFICULTY.hard.hunger);
    expect(DIFFICULTY.relaxed.deathCapLoss).toBe(0);
    expect(DIFFICULTY.standard.deathCapLoss).toBe(20);
    expect(DIFFICULTY.hard.deathCapLoss).toBe(25);
    expect(difficultyOf('easy')).toBe('relaxed');
    expect(difficultyOf('leisure')).toBe('relaxed');
    expect(difficultyOf('hardcore')).toBe('hard');
    expect(difficultyOf('unknown')).toBe('standard');
  });

  it('provides matching ZH and EN dictionary keys and translates difficulty badges dynamically', () => {
    const zh = dict('zh');
    const en = dict('en');
    expect(Object.keys(en).sort()).toEqual(Object.keys(zh).sort());
    expect(formatDifficultyBadge('标准公路', 'en')).toBe('Standard');
    expect(formatDifficultyBadge('荒野挑战', 'en')).toBe('Hardcore');
    expect(formatDifficultyBadge('轻松公路', 'en')).toBe('Relaxed');
    expect(formatDifficultyBadge('Hardcore', 'zh')).toBe('荒野挑战');
    expect(formatDifficultyBadge('relaxed', 'zh')).toBe('轻松公路');
  });

  it('dispatches context-shared foot/drive keybinds cleanly without collision and preserves release action', () => {
    const winListeners = new Map<string, ((e: unknown) => void)[]>();
    const addWin = (type: string, fn: (e: unknown) => void) => {
      const list = winListeners.get(type) ?? [];
      list.push(fn);
      winListeners.set(type, list);
    };
    const emitWin = (type: string, ev: unknown) => {
      for (const fn of winListeners.get(type) ?? []) fn(ev);
    };
    vi.stubGlobal('window', { addEventListener: addWin });
    vi.stubGlobal('document', { addEventListener: () => {}, pointerLockElement: null });

    const kb = new KeybindManager(false);
    // Legally bind drive horn to KeyC (shared with foot crouch)
    const r = kb.rebind('horn', 'KeyC');
    expect(r.ok).toBe(true);
    expect(kb.codeOf('crouch')).toBe('KeyC');
    expect(kb.codeOf('horn')).toBe('KeyC');
    expect(kb.isBoundCode('KeyC')).toBe(true);

    const fakeCanvas = { addEventListener: () => {} } as unknown as HTMLCanvasElement;
    const input = new InputManager(fakeCanvas, MODCAR_KEYS, kb);
    const pressed: Action[] = [];
    const released: Action[] = [];
    input.onAction((a) => pressed.push(a));
    input.onRelease((a) => released.push(a));

    // On foot: KeyC fires crouch
    kb.seatedContext = false;
    emitWin('keydown', { code: 'KeyC', repeat: false, preventDefault: () => {} });
    emitWin('keyup', { code: 'KeyC' });
    expect(pressed).toEqual(['crouch']);
    expect(released).toEqual(['crouch']);

    // Seated: KeyC fires horn, and releasing after context flips still releases horn
    kb.seatedContext = true;
    emitWin('keydown', { code: 'KeyC', repeat: false, preventDefault: () => {} });
    kb.seatedContext = false;
    emitWin('keyup', { code: 'KeyC' });
    expect(pressed).toEqual(['crouch', 'horn']);
    expect(released).toEqual(['crouch', 'horn']);
  });

  it('clamps outdoor MenuCamera above sloped terrain via groundHeight callback', () => {
    const mc = new MenuCamera();
    mc.groundHeight = () => 12.0;
    mc.setAnchor(100, 10, 50, 0, false);
    mc.setMode('creator', true);
    mc.drag(0, -500); // tilt low
    const cam = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 1000);
    for (let i = 0; i < 60; i++) mc.apply(1 / 60, cam, { x: 0, y: 0, z: 0 });
    expect(cam.position.y).toBeGreaterThanOrEqual(12.35);
  });
});
