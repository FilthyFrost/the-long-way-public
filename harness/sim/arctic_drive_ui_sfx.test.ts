/**
 * Arctic Drive UI Remake & 100% Real Studio UI SFX — Unit & Contract Tests
 *
 * Covers:
 *  - All 14 `ui_*` cues packed from real studio recordings (<110 KB total, zero synth oscillators,
 *    zero rejected electronic beeps / clipped source files).
 *  - `AudioEngine.uiBus` bypasses `pauseGate`, tracks SFX volume, and routes `playTestChime()`
 *    through the real studio `ui_chime` handler without creating any oscillator.
 *  - `UiAudio` pre-gesture passive-hover silence, active-click unlock, throttling, and null safety.
 *  - Arctic Drive workbench: all 39 blueprints have concise `CRAFT_BLURBS` + valid `craftCategoryOf`,
 *    Escape is rejected (does not close) while E (`useSecondary`) exits cleanly.
 *  - Locked user preferences: `equipUi.ts` keeps frosted-glass L-bracket look (SFX hooks only);
 *    `.mc-list` stays borderless transparent; `.mc-toast` moves bottom-center when `.mc-menu-on` is active.
 */
import { describe, it, expect, vi } from 'vitest';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { CUE_SPEC } from '../../src/core/audio/cueSpec';
import { RECIPES } from '../../src/core/modcar/crafting';
import { AudioEngine } from '../../src/game/audio';
import { UI_CUES, UiAudio, type UiCue } from '../../src/game/modcar/uiAudio';
import { CRAFT_BLURBS, CRAFT_TABS, craftCategoryOf } from '../../src/game/modcar/craftUi';

const ROOT = resolve(__dirname, '../..');
const ARCHIVE_DIR = resolve(ROOT, 'public/audio-archive');

describe('Arctic Drive Real Studio UI Audio Pack', () => {
  it('registers all 14 UI cues in CUE_SPEC and __cues.json with real MP3s (<110 KB total)', () => {
    expect(UI_CUES).toHaveLength(14);
    const cuesJsonPath = resolve(ARCHIVE_DIR, '__cues.json');
    expect(existsSync(cuesJsonPath)).toBe(true);
    const manifest = JSON.parse(readFileSync(cuesJsonPath, 'utf8')) as {
      cues: Record<string, Array<{ file: string; dur: number }>>;
      loud: Record<string, { rms: number; max: number; dur: number }>;
    };

    let totalBytes = 0;
    let totalFiles = 0;
    for (const cue of UI_CUES) {
      expect(CUE_SPEC[cue], `CUE_SPEC missing ${cue}`).toBeTruthy();
      expect(CUE_SPEC[cue].length).toBeGreaterThan(0);
      const files = manifest.cues[cue];
      expect(Array.isArray(files) && files.length > 0, `__cues.json missing ${cue}`).toBe(true);
      for (const item of files) {
        const rel = item.file;
        const abs = resolve(ARCHIVE_DIR, rel);
        expect(existsSync(abs), `Missing packed MP3 ${rel}`).toBe(true);
        const sz = statSync(abs).size;
        expect(sz).toBeGreaterThan(500);
        totalBytes += sz;
        totalFiles++;
        const m = manifest.loud[rel];
        expect(m, `Missing measured loudness for ${rel}`).toBeTruthy();
        expect(m.max).toBeLessThanOrEqual(0.96);
        expect(m.dur).toBeGreaterThan(0.03);
      }
    }
    expect(totalFiles).toBe(32);
    expect(totalBytes).toBeLessThan(110 * 1024);
  });

  it('rejects sci-fi scanner beeps and clipped UI2 in pack_ui.mjs and uses ZERO oscillators in uiAudio & playTestChime', () => {
    const packSrc = readFileSync(resolve(ROOT, 'tools/audio/pack_ui.mjs'), 'utf8');
    for (const bad of ['keycard_denied.wav', 'keyvard_accepted.wav', "'UI2.wav'", '"UI2.wav"']) {
      expect(packSrc).not.toContain(bad);
    }

    const uiAudioSrc = readFileSync(resolve(ROOT, 'src/game/modcar/uiAudio.ts'), 'utf8');
    expect(uiAudioSrc).not.toMatch(/createOscillator\s*\(/);

    const audioSrc = readFileSync(resolve(ROOT, 'src/game/audio.ts'), 'utf8');
    const chimeMatch = audioSrc.match(/playTestChime\s*\([^)]*\)\s*:\s*boolean\s*\{[\s\S]*?\n  \}/);
    expect(chimeMatch, 'playTestChime method not found').toBeTruthy();
    expect(chimeMatch![0]).not.toMatch(/createOscillator\s*\(/);
  });
});

describe('AudioEngine uiBus & UiAudio runtime behavior', () => {
  function makeMockAudioContext() {
    let oscCount = 0;
    let bufferSourceCount = 0;
    const makeParam = (init = 1) => {
      const p = {
        value: init,
        setValueAtTime: vi.fn((v: number) => {
          p.value = v;
        }),
        setTargetAtTime: vi.fn((v: number) => {
          p.value = v;
        }),
        linearRampToValueAtTime: vi.fn((v: number) => {
          p.value = v;
        }),
        exponentialRampToValueAtTime: vi.fn((v: number) => {
          p.value = v;
        }),
        cancelScheduledValues: vi.fn(),
      };
      return p;
    };
    const makeNode = (kind: string) => ({
      kind,
      gain: makeParam(1),
      playbackRate: makeParam(1),
      frequency: makeParam(440),
      detune: makeParam(0),
      Q: makeParam(1),
      threshold: makeParam(-12),
      knee: makeParam(12),
      ratio: makeParam(4),
      attack: makeParam(0.005),
      release: makeParam(0.1),
      pan: makeParam(0),
      connections: [] as unknown[],
      connect(target: unknown) {
        (this.connections as unknown[]).push(target);
        return target;
      },
      disconnect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    });
    const ctx = {
      state: 'running' as 'running' | 'suspended',
      currentTime: 1.0,
      sampleRate: 48000,
      destination: makeNode('destination'),
      resume: vi.fn(async () => {
        ctx.state = 'running';
      }),
      suspend: vi.fn(async () => {
        ctx.state = 'suspended';
      }),
      close: vi.fn(async () => {}),
      createGain: vi.fn(() => makeNode('gain')),
      createBiquadFilter: vi.fn(() => makeNode('biquad')),
      createDynamicsCompressor: vi.fn(() => makeNode('comp')),
      createAnalyser: vi.fn(() => ({
        ...makeNode('analyser'),
        fftSize: 2048,
        getFloatTimeDomainData: vi.fn(),
        getByteFrequencyData: vi.fn(),
      })),
      createStereoPanner: vi.fn(() => makeNode('panner')),
      createBuffer: vi.fn((ch: number, len: number, sr: number) => ({
        numberOfChannels: ch,
        length: len,
        sampleRate: sr,
        duration: len / sr,
        getChannelData: () => new Float32Array(len),
      })),
      createBufferSource: vi.fn(() => {
        bufferSourceCount++;
        return makeNode('bufferSource');
      }),
      createOscillator: vi.fn(() => {
        oscCount++;
        return makeNode('oscillator');
      }),
    };
    return {
      ctx,
      get oscCount() {
        return oscCount;
      },
      get bufferSourceCount() {
        return bufferSourceCount;
      },
    };
  }

  it('routes uiBus directly to master (bypassing pauseGate) and invokes studio chime handler on playTestChime', () => {
    const mock = makeMockAudioContext();
    const g = globalThis as unknown as { window?: Record<string, unknown> };
    const prevWin = g.window;
    g.window = {
      AudioContext: function () {
        return mock.ctx;
      },
    };
    try {
      const engine = new AudioEngine();
      const chimeSpy = vi.fn(() => true);
      engine.setUiChimeHandler(chimeSpy);
      expect(engine.wakeForUi(1200)).toBe(true);
      expect(engine.uiBus).toBeTruthy();

      // Holding (menu/pause) mutes pauseGate (world audio) while uiBus stays directly routed to master at sfx gain
      engine.hold(true);
      const nodes = (engine as unknown as { nodes: { uiBus: { connections: unknown[] }; pauseGate: { gain: { value: number } }; master: unknown } }).nodes;
      expect(nodes.uiBus.connections).toContain(nodes.master);
      expect(nodes.pauseGate.gain.value).toBe(0);
      const dbg = engine.debug() as { buses: { ui: number; sfx: number } };
      expect(dbg.buses.ui).toBeGreaterThan(0);

      // Volume change updates uiBus gain in sync with sfx
      engine.setMix({ sfx: 0.42 });
      expect((engine.debug() as { buses: { ui: number } }).buses.ui).toBeCloseTo(0.42, 2);

      // playTestChime invokes studio chime handler and NEVER spawns any extra oscillator
      const oscBefore = mock.oscCount;
      expect(engine.playTestChime()).toBe(true);
      expect(chimeSpy).toHaveBeenCalledTimes(1);
      expect(mock.oscCount).toBe(oscBefore);

      engine.hold(false);
    } finally {
      if (prevWin === undefined) delete g.window;
      else g.window = prevWin;
    }
  });

  it('keeps passive hover silent before first gesture, fires cleanly after unlock, and enforces throttling', () => {
    const mock = makeMockAudioContext();
    const fakeBuf = { duration: 0.12, numberOfChannels: 1, length: 5760, sampleRate: 48000 } as AudioBuffer;
    const fakeArchive = {
      live: true,
      files: (cue: string) => ((UI_CUES as readonly string[]).includes(cue) ? [{ file: `sfx/${cue}_01.mp3` }] : []),
      ready: () => fakeBuf,
      pick: (cue: string) =>
        (UI_CUES as readonly string[]).includes(cue) ? { file: `sfx/${cue}_01.mp3`, buf: fakeBuf, rms: 0.25 } : null,
      probe: vi.fn(async () => true),
      load: vi.fn(async () => fakeBuf),
    };
    const fakeUiBus = mock.ctx.createGain();
    const fakeEngine = {
      enabled: true,
      running: false,
      context: mock.ctx,
      uiBus: fakeUiBus,
      wakeForUi: vi.fn(() => true),
      setUiChimeHandler: vi.fn(),
    } as unknown as AudioEngine;

    const svc = new UiAudio();
    // Safe before attach
    expect(svc.play('ui_click')).toBe(false);

    svc.attach(fakeEngine, true);
    (svc as unknown as { archive: unknown }).archive = fakeArchive;

    // Pre-gesture passive hover MUST NOT fire or call wakeForUi
    expect(svc.play('ui_hover')).toBe(false);
    expect(svc.play('ui_hover_recipe')).toBe(false);
    expect(fakeEngine.wakeForUi).not.toHaveBeenCalled();

    // First active click unlocks and fires immediately
    expect(svc.play('ui_click')).toBe(true);
    expect(fakeEngine.wakeForUi).toHaveBeenCalled();
    expect(mock.bufferSourceCount).toBe(1);
    expect(mock.oscCount).toBe(0);

    // Immediate duplicate click within throttle window is suppressed
    expect(svc.play('ui_click')).toBe(false);
    expect(mock.bufferSourceCount).toBe(1);

    // Different cue fires immediately (independent per-cue throttle)
    expect(svc.play('ui_hover')).toBe(true);
    expect(mock.bufferSourceCount).toBe(2);

    const dbg = svc.debug();
    expect(dbg.unlocked).toBe(true);
    expect(dbg.cuesTotal).toBe(14);
    expect(dbg.cuesReady).toBe(14);
    expect(dbg.totalPlayed).toBe(2);
    expect(dbg.failures).toBe(0);
    expect(dbg.synthOscillators).toBe(0);

    // Verify every single one of the 14 cues plays cleanly with force=true
    for (const cue of UI_CUES as readonly UiCue[]) {
      expect(svc.play(cue, 1, true), `Failed to play ${cue}`).toBe(true);
    }
    expect(svc.debug().failures).toBe(0);
    expect(mock.oscCount).toBe(0);
  });
});

describe('Arctic Drive Workbench & Locked User Preference Contracts', () => {
  it('provides concise <=24-char Chinese & non-empty English blurbs and valid categories for all 40 blueprints (incl. bat_repair, zero diesel)', () => {
    expect(RECIPES).toHaveLength(40);
    expect(RECIPES.some((r) => r.id === 'bat_repair')).toBe(true);
    const validCats = new Set(CRAFT_TABS.map((t) => t.id).filter((id) => id !== 'all'));
    for (const r of RECIPES) {
      const cat = craftCategoryOf(r);
      expect(validCats.has(cat), `Invalid category ${cat} for ${r.id}`).toBe(true);
      const blurb = CRAFT_BLURBS[r.id];
      expect(blurb, `Missing CRAFT_BLURBS entry for ${r.id}`).toBeTruthy();
      expect(blurb.zh.length, `Blurb too long for ${r.id}: ${blurb.zh}`).toBeLessThanOrEqual(24);
      expect(blurb.zh.length).toBeGreaterThanOrEqual(6);
      expect(blurb.en.length).toBeGreaterThanOrEqual(8);
      expect(blurb.zh).not.toMatch(/柴油|混合油|混油/);
      expect(blurb.en).not.toMatch(/diesel|mix2t/i);
    }
  });

  it('enforces E-only workbench exit (Escape rejected) and preserves locked TAB Equipment & task-list styles', () => {
    const craftSrc = readFileSync(resolve(ROOT, 'src/game/modcar/craftUi.ts'), 'utf8');
    expect(craftSrc).toMatch(/if\s*\(\s*code\s*===\s*['"]Escape['"]\s*\)/);
    expect(craftSrc).toContain("playUiSfx('ui_error')");
    expect(craftSrc).toContain('onEscapeHint');

    // TAB Equipment keeps frosted-glass L-bracket look (SFX hooks only, zero Arctic Drive restyle)
    const equipSrc = readFileSync(resolve(ROOT, 'src/game/modcar/equipUi.ts'), 'utf8');
    expect(equipSrc).toContain('playUiSfx');
    expect(equipSrc).not.toContain('ad-panel');

    // Top-right task tracker (.mc-list) stays borderless transparent (NO box); .mc-toast moves bottom-center in menu
    const uiSrc = readFileSync(resolve(ROOT, 'src/game/modcar/ui.ts'), 'utf8');
    const listMatch = uiSrc.match(/\.mc-list\s*\{([^}]*)\}/);
    expect(listMatch, '.mc-list CSS rule missing').toBeTruthy();
    expect(listMatch![1]).not.toMatch(/background\s*:/);
    expect(listMatch![1]).not.toMatch(/border\s*:/);
    expect(uiSrc).toMatch(/\.mc-ui\.mc-menu-on\s+\.mc-toast\s*\{[^}]*top:\s*auto;\s*bottom:\s*\d+px;/);
  });

  it('removes ALL mouse-hover UI SFX bindings across modcar & uiAudio while keeping keyboard/wheel ticks & silent Settings hover tips', () => {
    const modcarDir = resolve(ROOT, 'src/game/modcar');
    const modcarFiles = readdirSync(modcarDir).filter((f) => f.endsWith('.ts'));
    expect(modcarFiles.length).toBeGreaterThan(20);
    for (const file of modcarFiles) {
      const src = readFileSync(resolve(modcarDir, file), 'utf8');
      expect(src, `src/game/modcar/${file} must NOT define or call bindUiHover`).not.toContain('bindUiHover');
      expect(src, `src/game/modcar/${file} must NOT define or call bindHover`).not.toContain('bindHover');
    }

    // Settings mouseover continues updating explanation pane silently (zero playUiSfx inside handleMouseOver)
    const settingsSrc = readFileSync(resolve(ROOT, 'src/game/modcar/menuSettings.ts'), 'utf8');
    const mouseOverMatch = settingsSrc.match(/handleMouseOver\s*\([^)]*\)\s*:\s*void\s*\{[\s\S]*?\n  \}/);
    expect(mouseOverMatch, 'MenuSettings.handleMouseOver missing').toBeTruthy();
    expect(mouseOverMatch![0]).not.toContain('playUiSfx');

    // Deliberate keyboard (↑↓ / W S) & scroll-wheel ticks stay wired (Option A), with silent mouseover kbd-sel clear
    const menuSrc = readFileSync(resolve(ROOT, 'src/game/modcar/menu.ts'), 'utf8');
    expect(menuSrc).toContain("e.code === 'ArrowDown'");
    expect(menuSrc).toContain("e.code === 'KeyS'");
    expect(menuSrc).toContain("playUiSfx('ui_hover')");
    expect(menuSrc).toMatch(/\.classList\.remove\('kbd-sel'\)/);
    expect(menuSrc).toMatch(/\.nm-seed-box input\s*\{[^}]*box-sizing:\s*border-box;/);

    // Workbench: deliberate keyboard/wheel ticks, deltaY===0 guard, and position:relative on .list for accurate offsetTop scroll
    const craftSrc = readFileSync(resolve(ROOT, 'src/game/modcar/craftUi.ts'), 'utf8');
    expect(craftSrc).toContain("playUiSfx('ui_hover_recipe')");
    expect(craftSrc).toContain('if (e.deltaY === 0) return;');
    expect(craftSrc).toMatch(/\.mc-craft \.list\s*\{[^}]*position:\s*relative;/s);

    // CargoList delegates wheel cleanly (zero unconditional double-fire; deltaY===0 guard); ModGame.moveListSel handles all CargoList ticks & ignores TAB 'self'
    const cargoSrc = readFileSync(resolve(ROOT, 'src/game/modcar/cargoList.ts'), 'utf8');
    expect(cargoSrc).toContain('e.deltaY === 0');
    expect(cargoSrc).not.toContain("playUiSfx('ui_hover_recipe')");

    const gameSrc = readFileSync(resolve(ROOT, 'src/game/modcar/ModGame.ts'), 'utf8');
    expect(gameSrc).toContain("playUiSfx('ui_hover_recipe', 0.72)");
    const moveListMatch = gameSrc.match(/private moveListSel\(d: number\): void \{[\s\S]*?\n  \}/);
    expect(moveListMatch, 'ModGame.moveListSel missing').toBeTruthy();
    expect(moveListMatch![0]).toContain("if (this.listV === 'self') return;");
    expect(moveListMatch![0]).toContain("playUiSfx('ui_hover_recipe', 0.8)");
    expect(moveListMatch![0]).not.toContain("this.sound('switch'");
  });

  it('enforces warm hand-drawn cel-ink UI aesthetic tokens across menu, workbench, and menu toast while preserving metrology', () => {
    const menuSrc = readFileSync(resolve(ROOT, 'src/game/modcar/menu.ts'), 'utf8');
    expect(menuSrc).toMatch(/\.ad-panel,\s*\.ad-page,\s*\.ad-modal\s*\{[^}]*border-radius:\s*14px;[^}]*border:\s*3px solid var\(--rim\);/s);
    expect(menuSrc).toContain('0 0 0 2.5px var(--ink)');
    expect(menuSrc).toContain('border-color: var(--gold)');
    expect(menuSrc).toContain('background: #f6f2ea');
    expect(menuSrc).toContain('rgba(233,193,74,0.58)');
    expect(menuSrc).toMatch(/\.kb-all\s*\{[^}]*height:\s*36px;[^}]*max-height:\s*36px;/s);
    expect(menuSrc).toMatch(/\.st-sec-h\s*\{[^}]*margin:\s*22px 0 4px;/s);

    const craftSrc = readFileSync(resolve(ROOT, 'src/game/modcar/craftUi.ts'), 'utf8');
    expect(craftSrc).toContain('border: 2.5px solid var(--rim)');
    expect(craftSrc).toContain('linear-gradient(180deg, #f3d77c');
    expect(craftSrc).toContain('rgba(233,193,74,0.58)');
    expect(craftSrc).toMatch(/\.mc-craft \.ft button\.leave b\s*\{[^}]*border-radius:\s*7px;[^}]*background:\s*#f6f2ea;/s);

    const uiSrc = readFileSync(resolve(ROOT, 'src/game/modcar/ui.ts'), 'utf8');
    expect(uiSrc).toMatch(/\.mc-ui\.mc-menu-on\s+\.mc-toast\s*\{[^}]*border-radius:\s*12px;[^}]*border:\s*2\.5px solid var\(--rim\);/);

    // Regression guard: menuCam owns pose & FOV BEFORE orbit/chase/seated/foot camera branches (zero per-frame FOV fight/jitter)
    const gameSrc = readFileSync(resolve(ROOT, 'src/game/modcar/ModGame.ts'), 'utf8');
    const menuCamBranchIdx = gameSrc.indexOf('// Seamless 3D Title / Character Creator / Enter-Play camera exclusively owns pose & FOV');
    const orbitBranchIdx = gameSrc.indexOf("} else if (this.viewMode === 'orbit' && f) {");
    expect(menuCamBranchIdx).toBeGreaterThan(0);
    expect(orbitBranchIdx).toBeGreaterThan(menuCamBranchIdx);
  });

  it('enforces A3 unified Settings+Keybinds (no duplicate data-act="keys" button or standalone keys page, show("keys") routes to Settings -> Keys)', () => {
    const menuSrc = readFileSync(resolve(ROOT, 'src/game/modcar/menu.ts'), 'utf8');
    expect(menuSrc).not.toContain('data-act="keys"');
    expect(menuSrc).not.toMatch(/this\.page\s*===\s*['"]keys['"]/);
    expect(menuSrc).toContain("if (page === 'keys')");
    expect(menuSrc).toContain("this.show('settings', 'keys')");
    expect(menuSrc).toContain('.col.kbd-nav');

    const keysSrc = readFileSync(resolve(ROOT, 'src/game/modcar/menuKeys.ts'), 'utf8');
    expect(keysSrc).not.toContain('mc-kb-card');

    const settingsSrc = readFileSync(resolve(ROOT, 'src/game/modcar/menuSettings.ts'), 'utf8');
    expect(settingsSrc).toContain('if (this.confirmModal) return true;');
    expect(settingsSrc).toContain('if (this.confirmModal || this.tab === tab) return;');
  });
});
