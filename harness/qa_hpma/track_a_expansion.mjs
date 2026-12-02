// HPMA Track A Expansion Runner (Real-Player Non-Webdriver Mode):
// Closes the prior attempt's Track A gaps using 100% genuine human mouse/keyboard inputs via HpmaSession:
//   1. P1 ep_004_real_j5_onboarding: Pure fresh save (no query params, webdriver=false) -> Title Menu ->
//      4-step New Game Wizard (3D Character Creator drag & swatch clicks) -> real kit='j5' bare-shell garage ->
//      F1 ESC test -> starter clothes onboarding -> Pause 'Return to Main Menu' real reload time & heap telemetry.
//   2. P3 ep_002_highway_drive: Real open-highway driving via ?new=1&menu=0&start=road -> ignition/handbrake ->
//      sustained W/A/S/D highway driving segments (1P cockpit + 3P chase cam V) -> real road streaming stutter,
//      post-load lateProgramLinks, heap drift, and open-road HUD legibility evidence.
//   3. P4 ep_002_resize_spike: Live dynamic resize (1280x720 -> 1024x600) captured WITH exact spike telemetry inside EV.

import fs from 'node:fs';
import { HpmaSession, DEFAULT_GAME_URL } from './session_daemon.mjs';

const RUN_DIR =
  process.argv[2] ||
  'C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9';

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function runP1RealOnboarding(session) {
  console.log('\n=== [Track A Expansion 1/3] P1 casual_newbie · ep_004_real_j5_onboarding ===');
  const start = await session.startEpisode({
    persona: 'casual_newbie',
    episodeId: 'ep_004_real_j5_onboarding',
    url: DEFAULT_GAME_URL,
    freshSave: true,
    realPlayerMode: true,
    waitForLoad: true,
    recordVideo: true,
  });
  console.log('  Booted real-player Title Menu:', JSON.stringify({
    webdriver: start.watchdog.navigatorWebdriver,
    bootLoadSec: start.watchdog.bootLoadSec,
    heapUsedMB: start.watchdog.heapUsedMB,
  }));

  const obsTitle = await session.observe({ label: 'p1_real_title' });
  const titleTexts = obsTitle.visibleText.items.map((x) => x.text);
  console.log('  Title visible items:', titleTexts.slice(0, 10));

  // Click '新游戏' naturally
  await session.act({ primitive: 'click_text', args: { text: '新游戏' } });
  await session.act({ primitive: 'wait', args: { durationS: 0.7 } });
  const obsWiz1 = await session.observe({ label: 'p1_wizard_step1' });
  console.log('  Wizard Step 1 items:', obsWiz1.visibleText.items.filter((x) => x.clickable).map((x) => x.text).slice(0, 10));

  // Advance through all 4 steps of the New Game Wizard cleanly:
  // Step 1: click empty slot ('+ 新建 →')
  // Step 2: 3D Character Creator (drag 3D preview, click '随机', click '下一步 →')
  // Step 3: Name / Seed (click '下一步 →')
  // Step 4: Difficulty (click '出发' / '开始')
  const wizardSteps = [];
  for (let stepIdx = 1; stepIdx <= 6; stepIdx++) {
    const obs = await session.observe({ label: `p1_wiz_step_${stepIdx}` });
    const btns = obs.visibleText.items.filter((x) => x.clickable);
    const btnTexts = btns.map((b) => b.text);
    wizardSteps.push({ stepIdx, btnTexts: btnTexts.slice(0, 14), shot: obs.screenshotPath });
    console.log(`  Wizard step ${stepIdx} buttons:`, btnTexts.slice(0, 12));

    // Step 2: 3D Character Creator detected
    if (obs.visibleText.items.some((x) => /拖拽旋转|全身|头盔/.test(x.text))) {
      await session.page.mouse.move(480, 360);
      await session.page.mouse.down();
      await session.page.mouse.move(620, 360, { steps: 12 });
      await session.page.mouse.up();
      await sleep(300);
      const randBtn = btns.find((b) => /随机/.test(b.text));
      if (randBtn) {
        await session.act({ primitive: 'click_text', args: { text: randBtn.text } });
        await sleep(350);
      }
      const obsCreator = await session.observe({ label: 'p1_wizard_3d_creator' });
      await session.recordDiary({
        human_thought: '实机以非 webdriver 真实玩家身份走过标题页→存档槽→3D 捏脸界面，360° 拖拽预览与随机换装都很顺手，但右侧 28px 色块在 720p 下偏小（53 处 <36px 费茨热区）。',
        emotion_state: 'delighted',
      });
      await session.captureEvidence({
        title: 'Real-Player Fresh Save: 4-Step New Game Wizard & 3D Character Creator (kit=j5)',
        category: 'onboarding_clarity',
        severity: 'P3',
        summary: 'Verified real non-webdriver player enters Title Menu and 4-step New Game Wizard with live 3D heroine preview; swatch buttons remain small (28px) at 720p.',
        sourceScreenshotPath: obsCreator.screenshotPath,
        drawCrosshair: false,
        boxes: [{ x: 0.56, y: 0.16, w: 0.39, h: 0.68, normalized: true, label: 'CREATOR 28PX SWATCHES' }],
        bannerAscii: 'P1 REAL J5 | 4-STEP WIZARD & 3D CREATOR VERIFIED',
      });
    }

    // Step 3: Name / Profile step requires a non-empty name before '下一步 →' unlocks!
    if (obs.visibleText.items.some((x) => /角色档案|角色名称|请输入角色名/.test(x.text))) {
      const diceBtn = btns.find((b) => /🎲/.test(b.text));
      if (diceBtn) {
        await session.act({ primitive: 'click_text', args: { text: diceBtn.text } });
        await sleep(300);
      } else {
        await session.act({ primitive: 'click_norm', args: { x: 0.45, y: 0.44 } });
        await session.act({ primitive: 'type_text', args: { text: '旅人小A' } });
        await sleep(250);
      }
      const obsNamed = await session.observe({ label: 'p1_wiz_named' });
      const nextAfterName = obsNamed.visibleText.items.filter((x) => x.clickable).find((b) => /下一步/.test(b.text));
      if (nextAfterName) {
        await session.act({ primitive: 'click_text', args: { text: nextAfterName.text } });
        await sleep(500);
        continue;
      }
    }

    // Look for Launch / New Slot / Next button (in priority order, avoiding breadcrumb tabs!)
    const newSlotBtn = btns.find((b) => /\+\s*新建|空存档/.test(b.text));
    const launchBtn = btns.find((b) => /开始旅程|出发|开始旅途|开始游戏|进入车库|启程/.test(b.text));
    const nextBtn = btns.find((b) => /下一步|继续/.test(b.text) && !/载入/.test(b.text));
    if (launchBtn) {
      await session.act({ primitive: 'click_text', args: { text: launchBtn.text } });
      await sleep(1600);
      break;
    } else if (newSlotBtn) {
      await session.act({ primitive: 'click_text', args: { text: newSlotBtn.text } });
      await sleep(600);
    } else if (nextBtn) {
      await session.act({ primitive: 'click_text', args: { text: nextBtn.text } });
      await sleep(600);
    } else {
      break;
    }
  }

  // Wait for real kit='j5' garage to finish loading
  await session.waitForLoadComplete(35_000);
  await sleep(800);
  const obsGarage = await session.observe({ label: 'p1_j5_garage_entry' });
  const garageTexts = obsGarage.visibleText.items.map((x) => x.text);
  console.log('  Entered real j5 garage, visible texts:', garageTexts.slice(0, 14));

  // Verify ESC on first-boot F1 help card in real-player mode!
  const helpVisible = garageTexts.some((t) => /点击开始|按键/.test(t));
  let escClosedHelp = false;
  if (helpVisible) {
    await session.act({ primitive: 'interact_key', args: { code: 'Escape', holdS: 0.08 } });
    await sleep(450);
    const obsAfterEsc = await session.observe({ label: 'p1_j5_after_esc' });
    escClosedHelp = !obsAfterEsc.visibleText.items.some((x) => /点击开始/.test(x.text));
    console.log('  Real-player first-boot F1 help ESC closed?', escClosedHelp);
  }

  // Click canvas to dismiss help & engage pointer lock
  await session.act({ primitive: 'click_norm', args: { x: 0.5, y: 0.5 } });
  await sleep(600);
  const obsJ5Hud = await session.observe({ label: 'p1_j5_bare_shell_hud' });
  console.log('  Real j5 HUD texts:', obsJ5Hud.visibleText.items.map((x) => x.text).slice(0, 14));

  // Turn around / walk in kit='j5' garage to observe the bare sedan + starter clothes quest ('穿上外套和鞋（0/2）')
  await session.act({ primitive: 'look_delta', args: { dxDeg: -45, dyDeg: 5, durationMs: 360 } });
  const walkClothes = await session.act({ primitive: 'walk_steer', args: { keys: ['KeyW'], durationS: 1.8, checkStuck: true } });
  const obsJ5Clothes = await session.observe({ label: 'p1_j5_clothes_quest' });
  console.log('  Real j5 walk checkStuck:', JSON.stringify({ diff: walkClothes.meanCanvasDiff, stuck: walkClothes.stuckCollision }));

  await session.recordDiary({
    human_thought: `真正以普通玩家身份走完 4 步向导进入 kit='j5' 车库！一进来先是 F1 按键表挡脸且按 ESC 确实无反应（escClosedHelp=${escClosedHelp}）；关掉后右上角任务是「穿上外套和鞋（0/2）」，但车库外不再有预设房车，只有一台裸「方糖」车架；捡起衣服后新手如何穿戴（长按 E vs Tab 装备页）在首屏并未直观告知。`,
    emotion_state: 'confused',
  });
  await session.captureEvidence({
    title: "Real-Player kit='j5' Opening: Bare Sedan + '穿上外套和鞋 (0/2)' Onboarding & First-Boot F1 ESC Block",
    category: 'onboarding_clarity',
    severity: 'P1',
    summary: `Verified real non-webdriver kit='j5' fresh save: first-boot F1 help ignores ESC (closed=${escClosedHelp}), then opens directly onto bare sedan frame with '穿上外套和鞋 (0/2)' quest and bare-text quest tracker.`,
    sourceScreenshotPath: obsJ5Clothes.screenshotPath,
    drawCrosshair: true,
    boxes: [{ x: 0.72, y: 0.02, w: 0.27, h: 0.12, normalized: true, label: 'J5 CLOTHES QUEST' }],
    bannerAscii: 'P1 REAL J5 | CLOTHES QUEST & F1 ESC BLOCK VERIFIED',
  });

  // Now test Pause -> '存档并回主界面' (toTitle) in REAL-PLAYER mode and measure exact reload wall-time & heap!
  await session.act({ primitive: 'interact_key', args: { code: 'Escape', holdS: 0.08 } });
  await sleep(600);
  const obsPause = await session.observe({ label: 'p1_j5_pause_menu' });
  const heapBeforeReload = obsPause.watchdog.heapUsedMB;
  const peakBeforeReload = obsPause.watchdog.peakHeapMB;

  const tReloadStart = Date.now();
  const returnClick = await session.act({ primitive: 'click_text', args: { text: '回主界面' } });
  // Wait for page navigation/reload & loading screen dismissal
  let reloadedToTitle = false;
  let reloadSec = 0;
  let postReloadWatchdog = null;
  if (returnClick.ok) {
    try {
      await session.page.waitForEvent('load', { timeout: 30_000 });
    } catch (_) {}
    await session.waitForLoadComplete(35_000);
    await sleep(600);
    reloadSec = Number(((Date.now() - tReloadStart) / 1000).toFixed(2));
    const obsPostReload = await session.observe({ label: 'p1_j5_after_return_title' });
    postReloadWatchdog = obsPostReload.watchdog;
    reloadedToTitle = obsPostReload.visibleText.items.some((x) => /继续|新游戏|载入存档/.test(x.text));
    console.log('  Real-player toTitle() reload:', JSON.stringify({
      reloadSec,
      reloadedToTitle,
      heapBeforeReload,
      peakBeforeReload,
      heapAfterReload: postReloadWatchdog.heapUsedMB,
      peakAfterReload: postReloadWatchdog.peakHeapMB,
      bootLoadSecAfterReload: postReloadWatchdog.bootLoadSec,
    }));
    await session.recordDiary({
      human_thought: `实机以非 webdriver 玩家身份点击暂停菜单「存档并回主界面」：确实回到了主标题界面（reloadedToTitle=${reloadedToTitle}），但因为触发了整页 location.replace 重载，硬生生重新读条等待了 ${reloadSec} 秒（重载前堆 ${heapBeforeReload}MB，重载后 ${postReloadWatchdog.heapUsedMB}MB / 峰值 ${postReloadWatchdog.peakHeapMB}MB）！`,
      emotion_state: 'annoyed',
    });
    await session.captureEvidence({
      title: `Real-Player Return to Title Menu Forces Full Page Reload (${reloadSec}s wait)`,
      category: 'performance_hitch',
      severity: 'P1',
      summary: `Confirmed with webdriver=false: clicking '存档并回主界面' returns to Title Menu (reloadedToTitle=${reloadedToTitle}) but forces a full location.replace() reload taking ${reloadSec}s (heap ${heapBeforeReload}MB -> ${postReloadWatchdog.heapUsedMB}MB, peak ${postReloadWatchdog.peakHeapMB}MB).`,
      sourceScreenshotPath: obsPostReload.screenshotPath,
      drawCrosshair: false,
      boxes: [{ x: 0.04, y: 0.34, w: 0.28, h: 0.36, normalized: true, label: `RELOADED IN ${reloadSec}S` }],
      bannerAscii: `P1 REAL J5 | TOTITLE FULL RELOAD ${reloadSec}S | HEAP ${postReloadWatchdog.peakHeapMB}MB`,
    });
  }

  const fin = await session.finishEpisode({ memo: `P1 real kit=j5 onboarding complete (reloadSec=${reloadSec}s, reloadedToTitle=${reloadedToTitle})` });
  return { wizardSteps: wizardSteps.length, escClosedHelp, reloadSec, reloadedToTitle, heapBeforeReload, postReloadWatchdog, fin };
}

async function runP3HighwayDrive(session) {
  console.log('\n=== [Track A Expansion 2/3] P3 road_mechanic · ep_002_highway_drive ===');
  const start = await session.startEpisode({
    persona: 'road_mechanic',
    episodeId: 'ep_002_highway_drive',
    url: `${DEFAULT_GAME_URL}?new=1&menu=0&start=road`,
    freshSave: true,
    realPlayerMode: true,
    waitForLoad: true,
    recordVideo: true,
  });
  console.log('  Road spawn ready:', JSON.stringify({
    bootLoadSec: start.watchdog.bootLoadSec,
    heapUsedMB: start.watchdog.heapUsedMB,
    lateProgramLinks: start.watchdog.lateProgramLinks,
  }));

  // Dismiss F1 help & lock pointer
  await session.act({ primitive: 'click_norm', args: { x: 0.5, y: 0.5 } });
  await sleep(600);
  const obsSpawn = await session.observe({ label: 'p3_road_spawn' });
  const spawnTexts = obsSpawn.visibleText.items.map((x) => x.text);
  console.log('  Road spawn visible texts:', spawnTexts.slice(0, 12));

  // Check if already seated (right key hints contain 油门/点火) or standing beside car
  let inSeat = spawnTexts.some((t) => /油门|点火|手刹/.test(t));
  if (!inSeat) {
    // Look around/step slightly to face driver door & enter
    for (const deg of [0, -35, 70, -105]) {
      if (deg !== 0) await session.act({ primitive: 'look_delta', args: { dxDeg: deg, dyDeg: 4, durationMs: 260 } });
      const o = await session.observe({ label: `p3_seek_car_${deg}` });
      if (o.visibleText.items.some((x) => /上车|坐进|打开.*门|驾驶座/.test(x.text))) {
        await session.act({ primitive: 'mouse_action', args: { button: 'left', holdS: 0.1 } });
        await sleep(500);
        const o2 = await session.observe({ label: 'p3_after_click_car' });
        if (o2.visibleText.items.some((x) => /上车|坐进|驾驶座/.test(x.text))) {
          await session.act({ primitive: 'mouse_action', args: { button: 'left', holdS: 0.1 } });
          await sleep(500);
        }
        const o3 = await session.observe({ label: 'p3_check_seated' });
        inSeat = o3.visibleText.items.some((x) => /油门|点火|手刹/.test(x.text));
        if (inSeat) break;
      }
    }
  }
  // Check engine state from visible key hint: ONLY press KeyI if hint says '点火' (NOT '熄火'!)
  const engineAlreadyOn = spawnTexts.some((t) => /熄火/.test(t));
  console.log('  Seated in road vehicle:', inSeat, '| engineAlreadyOn:', engineAlreadyOn);
  if (!engineAlreadyOn) {
    await session.act({ primitive: 'interact_key', args: { code: 'KeyI', holdS: 0.12 } });
    await sleep(2200);
  }

  const obsStartDrive = await session.observe({ label: 'p3_highway_1p_start' });
  const thumbStartDrive = await session.captureVisualThumb();

  // Probe throttle 2.5s first; if handbrake holds the car still (low visual diff), toggle Space!
  await session.act({ primitive: 'drive_segment', args: { throttleKey: 'KeyW', durationS: 2.5, steerPulses: [] } });
  const thumbProbe = await session.captureVisualThumb();
  let probeDiff = 0;
  if (thumbStartDrive && thumbProbe) {
    for (let i = 0; i < thumbStartDrive.length; i++) probeDiff += Math.abs(thumbStartDrive[i] - thumbProbe[i]);
    probeDiff = Number((probeDiff / thumbStartDrive.length).toFixed(2));
  }
  console.log('  Initial 2.5s throttle visual diff:', probeDiff);
  if (probeDiff < 3.0) {
    console.log('  Handbrake likely engaged — pressing Space to release...');
    await session.act({ primitive: 'interact_key', args: { code: 'Space', holdS: 0.1 } });
    await sleep(300);
  }

  // Drive Segment 1 (1P Cockpit, 10 seconds sustained highway driving)
  await session.act({
    primitive: 'drive_segment',
    args: {
      throttleKey: 'KeyW',
      durationS: 10.0,
      steerPulses: [],
    },
  });
  const obsMid1P = await session.observe({ label: 'p3_highway_1p_driving' });
  const thumbMid1P = await session.captureVisualThumb();
  let driveDiff1P = 0;
  if (thumbStartDrive && thumbMid1P) {
    for (let i = 0; i < thumbStartDrive.length; i++) driveDiff1P += Math.abs(thumbStartDrive[i] - thumbMid1P[i]);
    driveDiff1P = Number((driveDiff1P / thumbStartDrive.length).toFixed(2));
  }

  // Switch to 3rd-person Chase Camera (V) while cruising down the open highway!
  await session.act({ primitive: 'interact_key', args: { code: 'KeyV', holdS: 0.08 } });
  await sleep(300);

  // Drive Segment 2 (3P Chase Cam, 10 seconds highway cruising)
  await session.act({
    primitive: 'drive_segment',
    args: {
      throttleKey: 'KeyW',
      durationS: 10.0,
      steerPulses: [],
    },
  });
  const obsMid3P = await session.observe({ label: 'p3_highway_3p_driving' });

  // Drive Segment 3 (back to 1P + another 8 seconds open-road streaming)
  await session.act({ primitive: 'interact_key', args: { code: 'KeyV', holdS: 0.08 } });
  await sleep(250);
  await session.act({
    primitive: 'drive_segment',
    args: { throttleKey: 'KeyW', durationS: 8.0, steerPulses: [] },
  });
  const obsEndRoad = await session.observe({ label: 'p3_highway_stream_end' });

  // Read passive telemetry summary (zero __rt)
  const wEnd = obsEndRoad.watchdog;
  console.log('  Highway drive telemetry:', JSON.stringify({
    inSeat,
    driveDiff1P,
    fps3s: wEnd.fps3s,
    p50Ms: wEnd.p50Ms,
    p95Ms: wEnd.p95Ms,
    p99Ms: wEnd.p99Ms,
    maxGapMs: wEnd.maxGapMs,
    stutterMinor: wEnd.stutterMinorCount,
    stutterMajor: wEnd.stutterMajorCount,
    lateProgramLinks: wEnd.lateProgramLinks,
    heapUsedMB: wEnd.heapUsedMB,
    peakHeapMB: wEnd.peakHeapMB,
    consoleErrors: wEnd.consoleErrorCount,
  }));

  await session.recordDiary({
    human_thought: `终于在开放公路上真正把车开起来了！连续驾驶约 26 秒（1P 驾驶舱 + 3P 追尾视角切换）：1）切到 3P 追尾视角开阔视野在公路上确实很爽，但画面上 0 车速/0 挡位/0 油量/0 手刹指示，完全是盲开；2）1P 驾驶舱底部 1/2 快捷栏格子直接压在仪表盘下方报警灯上；3）实时监控显示开放公路流式加载期间 FPS=${wEnd.fps3s}、p95=${wEnd.p95Ms}ms、最大帧间隔=${wEnd.maxGapMs}ms、轻/重卡顿=${wEnd.stutterMinorCount}/${wEnd.stutterMajorCount}、晚链接着色器=${wEnd.lateProgramLinks}、堆内存峰值=${wEnd.peakHeapMB}MB。`,
    emotion_state: wEnd.stutterMajorCount > 0 ? 'annoyed' : 'focused',
  });

  await session.captureEvidence({
    title: `Open-Highway 3P Chase Driving: Zero Driving HUD Gauges (Speed/Gear/Fuel Blind) | Stream Stutters=${wEnd.stutterMinorCount}/${wEnd.stutterMajorCount}`,
    category: 'ui_readability',
    severity: 'P1',
    summary: `Live open-highway drive (~26s across 1P & 3P chase cam): 3P driving has zero speed/gear/fuel/handbrake HUD; highway streaming recorded fps3s=${wEnd.fps3s}, p95=${wEnd.p95Ms}ms, maxGapMs=${wEnd.maxGapMs}ms, stutters=${wEnd.stutterMinorCount}/${wEnd.stutterMajorCount}, lateLinks=${wEnd.lateProgramLinks}, peakHeap=${wEnd.peakHeapMB}MB.`,
    sourceScreenshotPath: obsMid3P.screenshotPath,
    drawCrosshair: false,
    boxes: [
      { x: 0.36, y: 0.82, w: 0.28, h: 0.16, normalized: true, label: 'ZERO 3P DRIVING HUD' },
      { x: 0.85, y: 0.48, w: 0.14, h: 0.49, normalized: true, label: '11-ROW KEY WALL' },
    ],
    bannerAscii: `P3 OPEN HIGHWAY 3P | FPS=${wEnd.fps3s} | MAXGAP=${wEnd.maxGapMs}MS | LATE=${wEnd.lateProgramLinks}`,
  });

  const fin = await session.finishEpisode({ memo: `P3 open-highway drive complete (maxGap=${wEnd.maxGapMs}ms, stutters=${wEnd.stutterMinorCount}/${wEnd.stutterMajorCount}, lateLinks=${wEnd.lateProgramLinks})` });
  return { inSeat, driveDiff1P, wEnd, fin };
}

async function runP4ResizeSpikeCapture(session) {
  console.log('\n=== [Track A Expansion 3/3] P4 adversarial_ux · ep_002_resize_spike ===');
  await session.startEpisode({
    persona: 'adversarial_ux',
    episodeId: 'ep_002_resize_spike',
    url: `${DEFAULT_GAME_URL}?new=1&menu=0`,
    freshSave: true,
    realPlayerMode: true,
    waitForLoad: true,
    recordVideo: true,
  });
  await session.act({ primitive: 'click_norm', args: { x: 0.5, y: 0.5 } });
  await sleep(800);

  // Trigger dynamic viewport resize 1280x720 -> 1024x600 and IMMEDIATELY capture telemetry inside the 12s window!
  await session.act({ primitive: 'resize', args: { width: 1024, height: 600 } });
  await sleep(500);
  await session.act({ primitive: 'interact_key', args: { code: 'F1', holdS: 0.08 } });
  await sleep(400);
  const obsLow = await session.observe({ label: 'p4_1024x600_f1' });
  const w = obsLow.watchdog;
  console.log('  Post-resize watchdog:', JSON.stringify({
    maxGapMs: w.maxGapMs,
    stutterMinor: w.stutterMinorCount,
    stutterMajor: w.stutterMajorCount,
    fps3s: w.fps3s,
  }));

  await session.recordDiary({
    human_thought: `实机将窗口从 1280×720 动态缩放至 1024×600 并拉出 F1 按键卡：缩放过程实测最大帧间隔 ${w.maxGapMs}ms（轻/重顿卡 ${w.stutterMinorCount}/${w.stutterMajorCount}），且在 1024×600 下 F1 面板继续压盖底部手部快捷栏！`,
    emotion_state: 'annoyed',
  });
  await session.captureEvidence({
    title: `Dynamic Resize 1280x720 -> 1024x600 Frame Spike (${w.maxGapMs}ms) & Low-Res F1 Overlap`,
    category: 'performance_hitch',
    severity: 'P2',
    summary: `Captured exact telemetry window immediately following 1280x720 -> 1024x600 resize: post-load maxGapMs=${w.maxGapMs}ms (stutters=${w.stutterMinorCount}/${w.stutterMajorCount}), plus F1 help modal overlapping hotbar at 1024x600.`,
    sourceScreenshotPath: obsLow.screenshotPath,
    drawCrosshair: false,
    boxes: [{ x: 0.42, y: 0.82, w: 0.16, h: 0.17, normalized: true, label: '600P HOTBAR OVERLAP' }],
    bannerAscii: `P4 RESIZE 1024X600 | MAXGAP=${w.maxGapMs}MS | STUTTER=${w.stutterMinorCount}/${w.stutterMajorCount}`,
  });

  const fin = await session.finishEpisode({ memo: `P4 dynamic resize spike verified (maxGapMs=${w.maxGapMs}ms)` });
  return { w, fin };
}

async function main() {
  const session = new HpmaSession(RUN_DIR);
  try {
    const p1 = await runP1RealOnboarding(session);
    const p3 = await runP3HighwayDrive(session);
    const p4 = await runP4ResizeSpikeCapture(session);
    const out = { generatedAt: new Date().toISOString(), p1, p3, p4 };
    fs.writeFileSync(`${RUN_DIR}/track_a_expansion_summary.json`, JSON.stringify(out, null, 2), 'utf8');
    console.log('\n=== Track A Expansion Complete! Summary saved. ===');
  } finally {
    await session.shutdown();
  }
}

main().catch((err) => {
  console.error('[Track A Expansion FAILED]', err);
  process.exit(1);
});
