// Real-GPU Playwright E2E verification & screenshot capture for all 6 phases:
//   SHOTS_GPU=1 node harness/shots/aaa_menu_verify.mjs
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, launchBrowser, startServer } from './lib.mjs';

const out = path.join(ROOT, 'loop/shots/aaa_menu');
fs.mkdirSync(out, { recursive: true });

const { server, url } = await startServer();
const browser = await launchBrowser();
let bad = 0;
const fail = (why) => {
  bad++;
  console.log('FAIL', why);
};
const ok = (cond, why) => (cond ? console.log('ok  ', why) : fail(why));

try {
  // ---- 0. Verify explicit ?quality=low URL override is NOT clobbered by default high settings
  {
    const qCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const qPage = await qCtx.newPage();
    await qPage.goto(`${url}/modcar.html?quality=low&shot=1&world=8`, { waitUntil: 'domcontentloaded' });
    await qPage.waitForFunction(() => window.__rt && window.__rt.ready === true, null, { timeout: 120_000 });
    const qSt = await qPage.evaluate(() => window.__rt.engineState());
    ok(
      qSt.shadowSize === 0 && qSt.smaa === false && qSt.paint === 0 && qSt.bloomEnabled === false && qSt.grassVisible === false,
      `Explicit ?quality=low URL override preserved cleanly (${JSON.stringify({ shadowSize: qSt.shadowSize, smaa: qSt.smaa, paint: qSt.paint, bloom: qSt.bloomEnabled, grass: qSt.grassVisible })})`,
    );
    await qCtx.close();
  }

  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
  });

  const shot = async (name) => {
    await page.screenshot({ path: path.join(out, name) });
    console.log('shot', name);
  };

  // ---- 1. Cold boot: verify ONLY #mc-load exists (zero #boot) & capture live loading screen
  await page.goto(`${url}/modcar.html?menu=1&world=8`, { waitUntil: 'domcontentloaded' });
  const bootState = await page.evaluate(() => ({
    hasBoot: !!document.getElementById('boot'),
    hasMcLoad: !!document.getElementById('mc-load'),
    loadVisible: (() => {
      const el = document.getElementById('mc-load');
      if (!el) return false;
      const cs = getComputedStyle(el);
      return cs.display !== 'none' && Number(cs.opacity) > 0.5;
    })(),
    loadText: document.getElementById('mc-load')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
  }));
  ok(
    !bootState.hasBoot && bootState.hasMcLoad && bootState.loadVisible && bootState.loadText.includes('驶向风的那头'),
    `Phase 1 single loading screen (#mc-load visible, zero #boot): ${JSON.stringify(bootState)}`,
  );
  await shot('01_loading.png');

  // Wait for game ready + loading screen fade out
  await page.waitForFunction(() => window.__rt && window.__rt.ready === true, null, { timeout: 180_000 });
  await page.waitForTimeout(900);

  const afterLoad = await page.evaluate(() => {
    const el = document.getElementById('mc-load');
    const st = window.__rt.engineState();
    return {
      hasBoot: !!document.getElementById('boot'),
      loadDisplay: el ? getComputedStyle(el).display : 'none',
      menuOpen: window.__rt.game.menu.isOpen,
      menuMode: window.__rt.game.menu.modeNow,
      herReady: st.herReady,
      camMode: st.menuCam.mode,
    };
  });
  ok(
    !afterLoad.hasBoot && afterLoad.loadDisplay === 'none' && afterLoad.menuOpen && afterLoad.menuMode === 'title' && afterLoad.herReady && afterLoad.camMode === 'title',
    `Title Menu live 3D garage showcase ready (${JSON.stringify(afterLoad)})`,
  );
  await shot('02_title.png');

  // Verify Title Menu keyboard navigation (ArrowDown + Enter works as advertised in bottom bar)
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  const enterNav = await page.evaluate(() => ({
    page: window.__rt.game.menu.pageNow,
    step: window.__rt.game.menu.creator.step,
  }));
  ok(enterNav.page === 'new' && enterNav.step === 1, `Title Menu Enter activates primary action (${JSON.stringify(enterNav)})`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);

  // ---- 2. 4-Step New Game Wizard & Live 3D Character Creator
  await page.click('.mc-menu [data-act="new"]');
  await page.waitForTimeout(250);
  const step1 = await page.evaluate(() => ({
    step: window.__rt.game.menu.creator.step,
    slots: document.querySelectorAll('[data-wiz-slot]').length,
  }));
  ok(step1.step === 1 && step1.slots === 4, `Wizard Step 01 shows 4 save slots (${JSON.stringify(step1)})`);
  await shot('03_wiz_step1_slots.png');

  // Pick Slot 0 -> Step 02 (3D Character Creator)
  await page.click('[data-wiz-pick="0"]');
  await page.waitForTimeout(600);
  const step2a = await page.evaluate(() => ({
    step: window.__rt.game.menu.creator.step,
    camMode: window.__rt.engineState().menuCam.mode,
    skins: document.querySelectorAll('[data-cr-skin]').length,
    helmets: document.querySelectorAll('[data-cr-helmet]').length,
    stripes: document.querySelectorAll('[data-cr-stripe]').length,
    styles: document.querySelectorAll('[data-cr-style]').length,
    visors: document.querySelectorAll('[data-cr-visor]').length,
    outfits: document.querySelectorAll('[data-cr-outfit]').length,
  }));
  ok(
    step2a.step === 2 &&
      step2a.camMode === 'creator' &&
      step2a.skins === 6 &&
      step2a.helmets === 8 &&
      step2a.stripes === 8 &&
      step2a.styles === 3 &&
      step2a.visors === 5 &&
      step2a.outfits === 5,
    `Wizard Step 02 live 3D Creator swatches & camera active (${JSON.stringify(step2a)})`,
  );
  await shot('04_wiz_step2_creator_default.png');

  // Customize appearance live + test orbit drag + camera preset + preview outfit
  await page.click('[data-cr-skin="3"]');
  await page.click('[data-cr-helmet="3"]');
  await page.click('[data-cr-stripe="4"]');
  await page.click('[data-cr-style="2"]');
  await page.click('[data-cr-visor="2"]');
  await page.click('[data-cr-outfit="2"]');
  await page.click('[data-cr-pose="look"]');
  await page.click('[data-cr-cam="helmet"]');
  await page.waitForTimeout(550);
  await shot('05_wiz_step2_creator_helmet.png');

  await page.click('[data-cr-cam="full"]');
  await page.click('[data-cr-wear="winter"]');
  await page.waitForTimeout(550);
  // Drag orbit slightly on the 3D stage
  await page.mouse.move(420, 360);
  await page.mouse.down();
  await page.mouse.move(520, 345, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(350);
  await shot('06_wiz_step2_creator_winter.png');

  // Switch back to base outfit & advance to Step 03 (Name & Seed)
  await page.click('[data-cr-wear="base"]');
  await page.click('[data-cr-act="next"]');
  await page.waitForTimeout(450);

  // Verify empty-name validation blocks advancing
  await page.click('[data-wiz-name-next]');
  await page.waitForTimeout(150);
  const nameVal = await page.evaluate(() => ({
    step: window.__rt.game.menu.creator.step,
    err: document.querySelector('[data-nm-err]')?.textContent?.trim() ?? '',
  }));
  ok(nameVal.step === 3 && nameVal.err.length > 0, `Wizard Step 03 blocks empty driver name (${JSON.stringify(nameVal)})`);

  await page.fill('[data-wiz-name]', '林岚');
  await page.waitForTimeout(350);
  await shot('07_wiz_step3_name.png');

  // Step 04 (3 Difficulties)
  await page.click('[data-wiz-name-next]');
  await page.waitForTimeout(350);
  const step4 = await page.evaluate(() => ({
    step: window.__rt.game.menu.creator.step,
    diffs: [...document.querySelectorAll('[data-wiz-diff]')].map((el) => el.getAttribute('data-wiz-diff')),
    selected: document.querySelector('.diff-card.on')?.getAttribute('data-wiz-diff'),
  }));
  ok(
    step4.step === 4 && step4.diffs.join(',') === 'relaxed,standard,hard' && step4.selected === 'standard',
    `Wizard Step 04 shows 3 real difficulties with standard default (${JSON.stringify(step4)})`,
  );
  await shot('08_wiz_step4_difficulty.png');

  // ---- 3. Settings (ALL 4 tabs + REAL live engine effects, ZERO page reloads)
  await page.click('[data-wiz-exit]');
  await page.waitForTimeout(350);
  await page.click('.mc-menu [data-act="settings"]');
  await page.waitForTimeout(300);
  await shot('09_settings_display.png');

  let navCount = 0;
  page.on('framenavigated', () => navCount++);

  // Mutate renderScale slider FIRST alone to verify live Quality Preset switches to 'custom' without DOM rebuild
  await page.locator('[data-st-range="renderScale"]').fill('80');
  await page.locator('[data-st-range="renderScale"]').dispatchEvent('input');
  await page.waitForTimeout(100);
  const sliderPreset = await page.evaluate(() => ({
    activePreset: document.querySelector('[data-st-seg="preset"].on')?.getAttribute('data-st-val'),
    hasCustom: !!document.querySelector('[data-st-seg="preset"][data-st-val="custom"]'),
    fpsCount: document.querySelectorAll('[data-st-seg="fpsCap"]').length,
  }));
  ok(
    sliderPreset.activePreset === 'custom' && sliderPreset.hasCustom && sliderPreset.fpsCount === 7,
    `RenderScale slider updates Quality Preset to Custom in-place & all 7 FPS caps exposed (${JSON.stringify(sliderPreset)})`,
  );

  // Mutate graphics live
  await page.click('[data-st-seg="shadowQuality"][data-st-val="off"]');
  await page.click('[data-st-tog="smaa"]');
  await page.click('[data-st-tog="bloom"]');
  await page.click('[data-st-seg="grassDensity"][data-st-val="0"]');
  await page.click('[data-st-seg="cloudQuality"][data-st-val="low"]');
  await page.click('[data-st-tog="waterMirror"]');
  await page.locator('[data-st-range="renderScale"]').fill('75');
  await page.locator('[data-st-range="renderScale"]').dispatchEvent('input');
  await page.waitForTimeout(250);

  const gfxLive = await page.evaluate(() => ({
    st: window.__rt.engineState(),
    applyText: document.querySelector('[data-st-act="apply"]')?.textContent?.trim() ?? '',
  }));
  ok(
    navCount === 0 &&
      gfxLive.st.shadowSize === 0 &&
      gfxLive.st.smaa === false &&
      gfxLive.st.bloomEnabled === false &&
      gfxLive.st.grassVisible === false &&
      gfxLive.st.cloudSteps === 80 &&
      gfxLive.st.mirrorEnabled === false &&
      Math.abs(gfxLive.st.renderScale - 0.75) < 0.01 &&
      gfxLive.applyText.includes('●'),
    `Display settings genuinely mutate live WebGL pipeline with ZERO page reload & dirty indicator (${JSON.stringify({ navCount, shadowSize: gfxLive.st.shadowSize, smaa: gfxLive.st.smaa, bloom: gfxLive.st.bloomEnabled, scale: gfxLive.st.renderScale, clouds: gfxLive.st.cloudSteps, mirror: gfxLive.st.mirrorEnabled, applyText: gfxLive.applyText })})`,
  );

  // Test unsaved-changes confirmation modal -> Discard restores live GPU state!
  await page.click('[data-st-act="back"]');
  await page.waitForTimeout(150);
  const hasModal = await page.evaluate(() => !!document.querySelector('.st-modal'));
  ok(hasModal, 'Back with dirty settings prompts unsaved-changes confirmation modal');
  await page.click('[data-st-modal="discard"]');
  await page.waitForTimeout(250);

  const gfxRestored = await page.evaluate(() => window.__rt.engineState());
  ok(
    gfxRestored.shadowSize === 2048 && gfxRestored.smaa === true && gfxRestored.bloomEnabled === true && gfxRestored.cloudSteps === 140 && Math.abs(gfxRestored.renderScale - 1.0) < 0.01,
    `Discard restores live GPU state cleanly (shadowSize=${gfxRestored.shadowSize}, smaa=${gfxRestored.smaa}, clouds=${gfxRestored.cloudSteps}, scale=${gfxRestored.renderScale})`,
  );

  // Audio 5-bus mixer test
  await page.click('.mc-menu [data-act="settings"]');
  await page.click('[data-st-tab="audio"]');
  await page.waitForTimeout(200);
  await page.click('[data-st-chime]');
  await page.locator('[data-st-range="volVehicle"]').fill('40');
  await page.locator('[data-st-range="volVehicle"]').dispatchEvent('input');
  await page.locator('[data-st-range="volSfx"]').fill('60');
  await page.locator('[data-st-range="volSfx"]').dispatchEvent('input');
  await page.locator('[data-st-range="volAmbience"]').fill('50');
  await page.locator('[data-st-range="volAmbience"]').dispatchEvent('input');
  await page.locator('[data-st-range="volMusic"]').fill('25');
  await page.locator('[data-st-range="volMusic"]').dispatchEvent('input');
  await page.waitForTimeout(200);
  await shot('10_settings_audio.png');

  const audioCheck = await page.evaluate(() => window.__rt.engineState().audio.buses);
  ok(
    audioCheck &&
      Math.abs(audioCheck.vehicle - 0.4) < 0.02 &&
      Math.abs(audioCheck.sfx - 0.6) < 0.02 &&
      Math.abs(audioCheck.ambience - 0.5) < 0.02 &&
      Math.abs(audioCheck.music - 0.25) < 0.02,
    `5-bus Web Audio GainNodes live-verified (${JSON.stringify(audioCheck)})`,
  );
  await page.click('[data-st-act="apply"]');

  // Controls & Gameplay + Bilingual EN / Units / Pad glyphs live test
  await page.click('[data-st-tab="controls"]');
  await page.waitForTimeout(200);
  await shot('11_settings_controls.png');

  await page.click('[data-st-seg="lang"][data-st-val="en"]');
  await page.click('[data-st-seg="speedUnit"][data-st-val="mph"]');
  await page.click('[data-st-seg="tempUnit"][data-st-val="f"]');
  await page.click('[data-st-seg="glyphMode"][data-st-val="pad"]');
  await page.waitForTimeout(200);
  const enCheck = await page.evaluate(() => {
    const body = document.querySelector('.st-body');
    const assists = [...document.querySelectorAll('[data-assist]')];
    const bodyRect = body?.getBoundingClientRect();
    const lastRect = assists[assists.length - 1]?.getBoundingClientRect();
    const qHintEls = [...document.querySelectorAll('.st-qhint')];
    const qHints = qHintEls.map((el) => el.textContent?.trim() ?? '');
    const qHintsNoClip = qHintEls.every((el) => el.scrollWidth <= el.clientWidth + 1);
    return {
      tabText: document.querySelector('[data-st-tab="display"]')?.textContent?.trim(),
      uiLang: window.__rt.game.ui.lang,
      assistCount: assists.length,
      fitsCleanly: !!(bodyRect && lastRect && lastRect.bottom <= bodyRect.bottom + 2),
      qHints,
      qHintsNoClip,
    };
  });
  ok(
    enCheck.tabText === 'Display' &&
      enCheck.uiLang === 'en' &&
      enCheck.assistCount === 10 &&
      enCheck.fitsCleanly &&
      enCheck.qHints.length === 2 &&
      enCheck.qHints[0] === 'LB' &&
      enCheck.qHints[1] === 'RB' &&
      enCheck.qHintsNoClip,
    `Live EN switch + Pad LB/RB tab hints + balanced 2-col Driving Assists fit cleanly without clipping (${JSON.stringify(enCheck)})`,
  );
  await shot('15_settings_en.png');

  // Verify Keybinds tab shows read-only gamepad glyph AND keeps keyboard keycaps even while glyphMode === 'pad'!
  await page.click('[data-st-tab="keys"]');
  await page.waitForTimeout(120);
  const padKeysCheck = await page.evaluate(() => ({
    padGlyphCount: document.querySelectorAll('.kb-pad').length,
    crouchCap: document.querySelector('[data-kb-bind="crouch"]')?.textContent?.trim(),
    jumpCap: document.querySelector('[data-kb-bind="jump"]')?.textContent?.trim(),
  }));
  ok(
    padKeysCheck.padGlyphCount === 27 && padKeysCheck.crouchCap === 'C' && padKeysCheck.jumpCap === 'SPACE',
    `Keybinds displays read-only gamepad glyphs (27) and preserves KBM keycaps in Pad mode (${JSON.stringify(padKeysCheck)})`,
  );

  // Restore ZH + metric + KBM & apply
  await page.click('[data-st-tab="controls"]');
  await page.click('[data-st-seg="lang"][data-st-val="zh"]');
  await page.click('[data-st-seg="speedUnit"][data-st-val="kmh"]');
  await page.click('[data-st-seg="tempUnit"][data-st-val="c"]');
  await page.click('[data-st-seg="glyphMode"][data-st-val="kbm"]');
  await page.click('[data-st-act="apply"]');

  // ---- 4. Keybinds E2E (27 actions, Escape lock, rebind, conflict auto-swap, live F1 help sync, reset)
  await page.click('[data-st-tab="keys"]');
  await page.waitForTimeout(200);
  await shot('12_settings_keys.png');

  const kbPanelCheck = await page.evaluate(() => ({
    count: document.querySelectorAll('[data-kb-bind]').length,
    qHints: [...document.querySelectorAll('.st-qhint')].map((el) => el.textContent?.trim() ?? ''),
  }));
  ok(
    kbPanelCheck.count === 27 && kbPanelCheck.qHints[0] === 'Q' && kbPanelCheck.qHints[1] === 'E',
    `Keybinds panel exposes all 27 actions & KBM Q/E tab hints restored (${JSON.stringify(kbPanelCheck)})`,
  );

  // Clicking locked Escape shows warning & stays Escape; footer Defaults clears warn class & listening state
  await page.click('[data-kb-bind="pauseMenu"]');
  await page.waitForTimeout(100);
  const lockCheck = await page.evaluate(() => ({
    code: window.__rt.engineState().keybinds.pauseMenu,
    toast: document.querySelector('.kb-toast')?.textContent?.trim() ?? '',
    warn: document.querySelector('.kb-toast')?.classList.contains('warn') ?? false,
  }));
  ok(lockCheck.code === 'Escape' && lockCheck.toast.includes('ESC') && lockCheck.warn, `pauseMenu Escape lock enforced (${JSON.stringify(lockCheck)})`);

  await page.click('[data-st-act="defaults"]');
  await page.waitForTimeout(60);
  const warnResetCls = await page.evaluate(() => document.querySelector('.kb-toast')?.className ?? '');
  await page.click('[data-kb-bind="moveForward"]');
  await page.waitForTimeout(60);
  await page.click('[data-st-act="defaults"]');
  await page.waitForTimeout(80);
  const defaultsResetCheck = await page.evaluate(() => ({
    isListening: window.__rt.game.menu.settingsPanel.keys.isListening,
    toastCls: document.querySelector('.kb-toast')?.className ?? '',
  }));
  ok(
    warnResetCls === 'kb-toast info' && !defaultsResetCheck.isListening && defaultsResetCheck.toastCls === 'kb-toast info',
    `Settings Defaults on Keybinds tab cancels active recording & resets warn toast to info (${JSON.stringify({ warnResetCls, ...defaultsResetCheck })})`,
  );

  // Cross-context fallback rebind in live DOM: moveForward (foot, KeyW shared with throttle) -> KeyE (useSecondary, shared)
  await page.click('[data-kb-bind="moveForward"]');
  await page.keyboard.press('KeyE');
  await page.waitForTimeout(120);
  const fallbackCheck = await page.evaluate(() => {
    const binds = window.__rt.engineState().keybinds;
    const toast = document.querySelector('.kb-toast')?.textContent?.trim() ?? '';
    const resetAllRect = document.querySelector('.kb-all')?.getBoundingClientRect();
    return {
      moveForward: binds.moveForward,
      throttle: binds.throttle,
      useSecondary: binds.useSecondary,
      toast,
      resetBtnSingleLine: !!(resetAllRect && resetAllRect.height <= 36),
    };
  });
  ok(
    fallbackCheck.moveForward === 'KeyE' &&
      fallbackCheck.throttle === 'KeyW' &&
      fallbackCheck.useSecondary !== 'KeyW' &&
      fallbackCheck.useSecondary !== 'KeyE' &&
      fallbackCheck.useSecondary !== 'Escape' &&
      !fallbackCheck.toast.includes('互换') &&
      fallbackCheck.toast.includes('→') &&
      fallbackCheck.resetBtnSingleLine,
    `Live DOM cross-context fallback rebind keeps throttle on KeyW, relocates useSecondary conflict-free, and shows accurate toast (${JSON.stringify(fallbackCheck)})`,
  );

  // Per-row reset button restores useSecondary and moveForward cleanly
  await page.click('[data-kb-reset="useSecondary"]');
  await page.waitForTimeout(100);
  await page.click('[data-kb-reset="moveForward"]');
  await page.waitForTimeout(100);
  const perRowReset = await page.evaluate(() => {
    const b = window.__rt.engineState().keybinds;
    return { moveForward: b.moveForward, throttle: b.throttle, useSecondary: b.useSecondary };
  });
  ok(
    perRowReset.moveForward === 'KeyW' && perRowReset.throttle === 'KeyW' && perRowReset.useSecondary === 'KeyE',
    `Per-row reset buttons restore defaults cleanly (${JSON.stringify(perRowReset)})`,
  );

  // Rebind crouch KeyC -> KeyX
  await page.click('[data-kb-bind="crouch"]');
  await page.keyboard.press('KeyX');
  await page.waitForTimeout(120);

  // Conflict auto-swap: useSecondary KeyE -> KeyR (swaps place -> KeyE)
  await page.click('[data-kb-bind="useSecondary"]');
  await page.keyboard.press('KeyR');
  await page.waitForTimeout(150);

  const kbAfter = await page.evaluate(() => ({
    binds: window.__rt.engineState().keybinds,
    toast: document.querySelector('.kb-toast')?.textContent?.trim() ?? '',
    helpHtml: document.querySelector('.mc-help')?.innerHTML ?? '',
  }));
  ok(
    kbAfter.binds.crouch === 'KeyX' &&
      kbAfter.binds.useSecondary === 'KeyR' &&
      kbAfter.binds.place === 'KeyE' &&
      kbAfter.toast.includes('互换') &&
      kbAfter.helpHtml.includes('<b>X</b>') &&
      kbAfter.helpHtml.includes('<b>R</b> / 长按 <b>R</b>'),
    `Keybind rebind + auto-swap + live F1 help sync verified (${JSON.stringify({ crouch: kbAfter.binds.crouch, use: kbAfter.binds.useSecondary, place: kbAfter.binds.place, toast: kbAfter.toast })})`,
  );

  // Reset all keybinds back to defaults
  await page.click('[data-kb-reset-all]');
  await page.waitForTimeout(120);
  const kbReset = await page.evaluate(() => window.__rt.engineState().keybinds);
  ok(kbReset.crouch === 'KeyC' && kbReset.useSecondary === 'KeyE' && kbReset.place === 'KeyR', 'Reset All restores default keybinds');

  // Rebind crouch -> KeyX AND bind drive horn -> KeyX (cross-context foot/drive sharing must NOT break crouch!)
  await page.click('[data-kb-bind="crouch"]');
  await page.keyboard.press('KeyX');
  await page.waitForTimeout(100);
  await page.click('[data-kb-bind="horn"]');
  await page.keyboard.press('KeyX');
  await page.waitForTimeout(120);
  const sharedCheck = await page.evaluate(() => {
    const b = window.__rt.engineState().keybinds;
    return { crouch: b.crouch, horn: b.horn };
  });
  ok(sharedCheck.crouch === 'KeyX' && sharedCheck.horn === 'KeyX', `Foot crouch & drive horn share KeyX without conflict (${JSON.stringify(sharedCheck)})`);

  await page.click('[data-st-act="back"]');
  await page.waitForTimeout(250);

  // ---- 5. Seamless 3D fly-in to Gameplay + Live Rebound Key Execution + Pause Menu
  await page.click('.mc-menu [data-act="new"]');
  await page.click('[data-wiz-pick="0"]');
  await page.click('[data-cr-helmet="3"]');
  await page.click('[data-cr-style="2"]');
  await page.click('[data-cr-act="next"]');
  await page.fill('[data-wiz-name]', '林岚');
  await page.click('[data-wiz-name-next]');
  await page.click('[data-wiz-diff="standard"]');
  await page.click('[data-act="begin"]');
  await page.waitForTimeout(1100);

  const inPlay = await page.evaluate(() => ({
    menuOpen: window.__rt.game.menu.isOpen,
    played: window.__rt.game.played,
    st: window.__rt.engineState(),
  }));
  ok(
    !inPlay.menuOpen &&
      inPlay.played &&
      inPlay.st.playerName === '林岚' &&
      inPlay.st.look.helmet === 3 &&
      inPlay.st.look.stripeStyle === 2 &&
      inPlay.st.menuCam.mode === 'off',
    `Seamless 0.6s fly-in entered gameplay with saved look & name (${JSON.stringify({ menuOpen: inPlay.menuOpen, played: inPlay.played, name: inPlay.st.playerName, look: inPlay.st.look })})`,
  );

  // Dismiss initial F1 help overlay if visible, then verify rebound KeyX triggers crouch while old KeyC does NOT
  await page.evaluate(() => {
    const help = document.querySelector('.mc-help');
    if (help && getComputedStyle(help).display !== 'none') window.__rt.game.ui.showHelp(false);
  });
  await page.waitForTimeout(150);
  await shot('13_gameplay_entered.png');

  await page.keyboard.press('KeyC');
  await page.waitForTimeout(120);
  const afterOldC = await page.evaluate(() => Boolean(window.__rt.game.crouch || window.__rt.game.player?.walker?.crouched));
  await page.keyboard.press('KeyX');
  await page.waitForTimeout(160);
  const afterNewX = await page.evaluate(() => ({
    crouch: Boolean(window.__rt.game.crouch),
    walkerCrouched: Boolean(window.__rt.game.player?.walker?.crouched),
    persisted: localStorage.getItem('modcar.keybinds') ?? '',
  }));
  ok(
    afterOldC === false && afterNewX.crouch === true && afterNewX.walkerCrouched === true && afterNewX.persisted.includes('"crouch":"KeyX"'),
    `Rebound crouch key genuinely works live in gameplay & persists to localStorage (afterOldC=${afterOldC}, crouch=${afterNewX.crouch}, walkerCrouched=${afterNewX.walkerCrouched})`,
  );
  // Restore crouch toggle cleanly, then verify Hold-mode crouch + blur release
  await page.keyboard.press('KeyX');
  await page.waitForTimeout(100);
  const holdRes = await page.evaluate(() => {
    const g = window.__rt.game;
    g.applySettings({ ...g.settings, crouchMode: 'hold', speedUnit: 'mph', tempUnit: 'f' }, false);
    return true;
  });
  await page.keyboard.down('KeyX');
  await page.waitForTimeout(120);
  const holdDown = await page.evaluate(() => ({
    crouch: Boolean(window.__rt.game.crouch),
    tempUnitText: document.querySelector('.mc-vit .t i')?.textContent?.trim() ?? '',
  }));
  await page.keyboard.up('KeyX');
  await page.waitForTimeout(120);
  const holdUp = await page.evaluate(() => Boolean(window.__rt.game.crouch));
  ok(
    holdRes && holdDown.crouch === true && holdUp === false && holdDown.tempUnitText.includes('°F'),
    `Hold crouch mode & live °F vitals HUD verified (${JSON.stringify({ holdDown, holdUp })})`,
  );
  // Restore toggle crouch & metric
  await page.evaluate(() => {
    const g = window.__rt.game;
    g.applySettings({ ...g.settings, crouchMode: 'toggle', speedUnit: 'kmh', tempUnit: 'c' }, false);
  });

  // Open Pause Menu & verify dirty-Settings guard when clicking Resume in sidebar
  await page.evaluate(() => window.__rt.menu('pause'));
  await page.waitForTimeout(250);
  const pauseCheck = await page.evaluate(() => ({
    mode: window.__rt.game.menu.modeNow,
    resume: !!document.querySelector('.mc-menu [data-act="resume"]'),
    title: !!document.querySelector('.mc-menu [data-act="title"]'),
    settings: !!document.querySelector('.mc-menu [data-act="settings"]'),
    keys: !!document.querySelector('.mc-menu [data-act="keys"]'),
  }));
  ok(
    pauseCheck.mode === 'pause' && pauseCheck.resume && pauseCheck.title && pauseCheck.settings && pauseCheck.keys,
    `Pause menu verified (${JSON.stringify(pauseCheck)})`,
  );
  await shot('14_pause.png');

  await page.click('.mc-menu [data-act="settings"]');
  await page.click('[data-st-tab="audio"]');
  await page.locator('[data-st-range="volMusic"]').fill('10');
  await page.locator('[data-st-range="volMusic"]').dispatchEvent('input');
  await page.click('.mc-menu [data-act="resume"]');
  await page.waitForTimeout(150);
  const dirtyResumeGuard = await page.evaluate(() => ({
    menuOpen: window.__rt.game.menu.isOpen,
    hasModal: !!document.querySelector('.st-modal'),
  }));
  ok(dirtyResumeGuard.menuOpen && dirtyResumeGuard.hasModal, `Clicking Resume with dirty Settings prompts unsaved modal (${JSON.stringify(dirtyResumeGuard)})`);
  await page.click('[data-st-modal="discard"]');
  await page.waitForTimeout(200);
  const afterDiscardResume = await page.evaluate(() => ({
    menuOpen: window.__rt.game.menu.isOpen,
    volMusic: window.__rt.game.settings.volMusic,
  }));
  ok(
    !afterDiscardResume.menuOpen && Math.abs(afterDiscardResume.volMusic - 0.25) < 0.02,
    `Discard from dirty-Resume rolls back settings and executes pending Resume (${JSON.stringify(afterDiscardResume)})`,
  );

  // ---- 6. Multi-slot Save & Title -> Hard Reload -> Verify Slot 2 Persistence & Thumbnail
  await page.evaluate(() => window.__rt.menu('pause'));
  await page.waitForTimeout(150);
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 120_000 }),
    page.click('.mc-menu [data-act="title"]'),
  ]);
  await page.waitForFunction(() => window.__rt && window.__rt.ready === true, null, { timeout: 180_000 });
  await page.waitForTimeout(800);
  await page.evaluate(() => window.__rt.menu('title'));
  await page.waitForTimeout(200);

  // Create a 2nd save in Slot 2 (index 1) with custom look, name, and 'hard' difficulty
  await page.click('.mc-menu [data-act="new"]');
  await page.click('[data-wiz-pick="1"]');
  await page.click('[data-cr-skin="4"]');
  await page.click('[data-cr-helmet="6"]');
  await page.click('[data-cr-stripe="5"]');
  await page.click('[data-cr-style="2"]');
  await page.click('[data-cr-visor="1"]');
  await page.click('[data-cr-outfit="3"]');
  await page.click('[data-cr-act="next"]');
  await page.fill('[data-wiz-name]', '陆远');
  await page.click('[data-wiz-name-next]');
  await page.click('[data-wiz-diff="hard"]');
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 120_000 }),
    page.click('[data-act="begin"]'),
  ]);
  await page.waitForFunction(() => window.__rt && window.__rt.ready === true, null, { timeout: 180_000 });
  await page.waitForTimeout(600);
  await page.evaluate(() => window.__rt.game.save());
  await page.waitForTimeout(400);

  // Hard reload to verify full persistence across browser reloads
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 120_000 });
  await page.waitForFunction(() => window.__rt && window.__rt.ready === true, null, { timeout: 180_000 });
  await page.waitForTimeout(700);
  await page.evaluate(() => window.__rt.menu('title', 'load'));
  await page.waitForTimeout(200);

  const persistCheck = await page.evaluate(() => {
    const st = window.__rt.engineState();
    const cards = [...document.querySelectorAll('.mc-menu .game')].map((g) => ({
      on: g.classList.contains('on'),
      txt: g.querySelector('.txt')?.textContent ?? '',
      hasPic: (g.querySelector('.pic')?.getAttribute('style') ?? '').includes('data:image'),
    }));
    return {
      difficulty: window.__rt.game.difficulty,
      name: st.playerName,
      look: st.look,
      crouch: st.keybinds.crouch,
      horn: st.keybinds.horn,
      volMusic: st.settings.volMusic,
      cards,
    };
  });
  ok(
    persistCheck.difficulty === 'hard' &&
      persistCheck.name === '陆远' &&
      persistCheck.look.skin === 4 &&
      persistCheck.look.helmet === 6 &&
      persistCheck.look.outfit === 3 &&
      persistCheck.crouch === 'KeyX' &&
      persistCheck.horn === 'KeyX' &&
      Math.abs(persistCheck.volMusic - 0.25) < 0.02 &&
      persistCheck.cards.length === 4 &&
      persistCheck.cards[0].hasPic &&
      persistCheck.cards[1].on &&
      persistCheck.cards[1].txt.includes('陆远'),
    `Cross-reload Slot 2 persistence (hard, look, name, keybinds, settings & Slot 1 thumbnail) verified (${JSON.stringify({ difficulty: persistCheck.difficulty, name: persistCheck.name, look: persistCheck.look, crouch: persistCheck.crouch, horn: persistCheck.horn, slot0Pic: persistCheck.cards[0]?.hasPic, slot1On: persistCheck.cards[1]?.on })})`,
  );

  await shot('16_load_slots.png');

  // ---- 7. Seated driving check: shared KeyX triggers horn while seated, mph analog cluster + steerSens update live
  await page.evaluate(() => {
    window.__rt.menu(null);
    window.__rt.fit(0, 'seat_driver', 'seat_bucket');
    window.__rt.fit(0, 'battery', 'bat_std');
    window.__rt.fit(0, 'horn', 'horn_beep');
    window.__rt.enter(0);
    const g = window.__rt.game;
    g.applySettings({ ...g.settings, speedUnit: 'mph', steerSens: 1.4, cloudQuality: 'low' }, false);
    window.__rt.simulate(0.1);
  });
  await page.keyboard.down('KeyX');
  await page.waitForTimeout(100);
  const driveCheck = await page.evaluate(() => {
    const g = window.__rt.game;
    const v = g.seated;
    return {
      seated: !!v,
      hornOn: Boolean(v?.sys.horn),
      crouchOn: Boolean(g.crouch),
      steerSens: v?.sim.steerSens ?? 0,
      clusterFaceKey: v?.view?.cluster?.faceKey ?? '',
    };
  });
  await page.keyboard.up('KeyX');
  await page.waitForTimeout(80);
  const hornReleased = await page.evaluate(() => Boolean(window.__rt.game.seated?.sys.horn));
  ok(
    driveCheck.seated &&
      driveCheck.hornOn === true &&
      hornReleased === false &&
      driveCheck.crouchOn === false &&
      Math.abs(driveCheck.steerSens - 1.4) < 0.01 &&
      driveCheck.clusterFaceKey.includes('|mph|'),
    `Drive-context shared KeyX triggers & releases horn (not crouch), live mph analog dial & steerSens verified (${JSON.stringify({ ...driveCheck, hornReleased })})`,
  );

  const lastError = await page.evaluate(() => window.__rt.lastError);
  ok(!lastError, `Zero runtime frame errors (lastError=${JSON.stringify(lastError)})`);
  const realErrors = errors.filter((e) => !/favicon|net::ERR_ABORTED/.test(e));
  ok(realErrors.length === 0, `Zero page/console errors (${realErrors.join(' | ')})`);
} catch (e) {
  fail(e.stack ?? e.message);
} finally {
  await browser.close();
  await server.close();
}

console.log(bad ? `aaa_menu_verify: ${bad} FAILED` : 'aaa_menu_verify: ALL PASSED');
process.exit(bad ? 1 : 0);
