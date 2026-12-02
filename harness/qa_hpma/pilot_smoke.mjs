// HPMA Section 6.1 Pilot Smoke Test (Hardened):
// Verifies zero src/ edits, real-player non-webdriver boot (Title Menu appears), waitForLoadComplete,
// Virtual Pointer-Lock shim, 60Hz human_motor look/walk with REAL composited-frame stuck detection (canvasVisualDiff > 1.5),
// localStorage + IndexedDB checkpoint round-trip, ffmpeg MP4 evidence slicing, and pngjs annotation.

import fs from 'node:fs';
import { execSync } from 'node:child_process';
import { HpmaSession, DEFAULT_GAME_URL } from './session_daemon.mjs';

const SMOKE_RUN_DIR = 'C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/pilot_smoke_verify';

function checkZeroSrcEdits() {
  const out = execSync('git status --short', { cwd: 'D:/tlw-wt/food-garden-240fps', encoding: 'utf8' });
  const srcLines = out.split(/\r?\n/).filter((l) => /\bsrc[\\/]/.test(l));
  return { ok: srcLines.length === 0, srcLines, raw: out.trim() };
}

function meanAbsDiff(a, b) {
  if (!a || !b || a.length !== b.length || !a.length) return 0;
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
  return Number((sum / a.length).toFixed(2));
}

async function run() {
  fs.rmSync(SMOKE_RUN_DIR, { recursive: true, force: true });
  const srcCheck = checkZeroSrcEdits();
  console.log('[SMOKE 1/6] Zero src/ edits:', JSON.stringify(srcCheck));
  if (!srcCheck.ok) throw new Error('src/ has modifications!');

  const session = new HpmaSession(SMOKE_RUN_DIR);
  try {
    // Step 2: Verify real-player non-webdriver fresh boot actually lands on Title Menu
    console.log('[SMOKE 2/6] Verifying real-player (webdriver=false) Title Menu boot...');
    const titleStart = await session.startEpisode({
      persona: 'pilot_smoke',
      episodeId: 'smoke_title',
      url: DEFAULT_GAME_URL,
      freshSave: true,
      realPlayerMode: true,
      waitForLoad: true,
      recordVideo: false,
    });
    const titleObs = await session.observe({ label: 'title_boot' });
    const titleTexts = titleObs.visibleText.items.map((x) => x.text);
    const titleMenuVisible = titleTexts.some((t) => /新游戏|New Game/i.test(t));
    console.log('  Title boot watchdog:', JSON.stringify({
      webdriver: titleStart.watchdog.navigatorWebdriver,
      bootLoadSec: titleStart.watchdog.bootLoadSec,
      titleMenuVisible,
      sampleTexts: titleTexts.slice(0, 8),
    }));
    await session.finishEpisode({ memo: 'title boot verified', postTailSec: 0 });

    // Step 3: Live 3D Gameplay Motor + Real Visual Diff & Stuck Detection
    console.log('[SMOKE 3/6] Starting live 3D garage episode (waitForLoad=true, recordVideo=true)...');
    const ep1Start = await session.startEpisode({
      persona: 'pilot_smoke',
      episodeId: 'smoke_ep1',
      url: `${DEFAULT_GAME_URL}?new=1&menu=0`,
      freshSave: true,
      realPlayerMode: true,
      waitForLoad: true,
      recordVideo: true,
    });
    console.log('  Gameplay ready:', JSON.stringify({
      bootLoadSec: ep1Start.watchdog.bootLoadSec,
      lateProgramLinks: ep1Start.watchdog.lateProgramLinks,
      fps3s: ep1Start.watchdog.fps3s,
    }));

    // Dismiss initial F1 help & lock pointer via realistic center click
    await session.act({ primitive: 'click_norm', args: { x: 0.5, y: 0.5 } });
    await session.act({ primitive: 'wait', args: { durationS: 0.5 } });
    const obsPre = await session.observe({ label: 'in_garage' });
    const lockOk = obsPre.watchdog.pointerLocked === true;
    console.log('  Pointer lock after center click:', lockOk, 'visible texts:', obsPre.visibleText.items.map((x) => x.text).slice(0, 8));

    // Real 60Hz human_motor mouse look + WASD walk WITH checkStuck: true!
    const thumbBefore = await session.captureVisualThumb();
    const lookRes = await session.act({ primitive: 'look_delta', args: { dxDeg: 40, dyDeg: -5, durationMs: 360 } });
    const thumbAfterLook = await session.captureVisualThumb();
    const lookDiff = meanAbsDiff(thumbBefore, thumbAfterLook);

    const walkRes = await session.act({ primitive: 'walk_steer', args: { keys: ['KeyW'], durationS: 1.8, checkStuck: true } });
    const thumbAfterWalk = await session.captureVisualThumb();
    const walkDiff = meanAbsDiff(thumbAfterLook, thumbAfterWalk);
    const totalVisualDiff = meanAbsDiff(thumbBefore, thumbAfterWalk);
    console.log('[SMOKE 4/6] Motor + Real Stuck Detection:', JSON.stringify({
      lookDiff,
      walkDiff,
      totalVisualDiff,
      walkMeanDiff: walkRes.meanCanvasDiff,
      stuckCollision: Boolean(walkRes.stuckCollision),
      movedPx: lookRes.movedPx,
    }));

    // Write persistence markers to localStorage + IndexedDB
    await session.page.evaluate(async () => {
      localStorage.setItem('__qa_smoke_marker', 'hpma_v9_ok');
      await new Promise((resolve, reject) => {
        const req = indexedDB.open('__qa_smoke_idb', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('kv');
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('kv', 'readwrite');
          tx.objectStore('kv').put(new Uint8Array([7, 42, 99]), 'blob_key');
          tx.oncomplete = () => { db.close(); resolve(); };
          tx.onerror = () => reject(tx.error);
        };
        req.onerror = () => reject(req.error);
      });
    });

    // Capture Evidence package using exact sourceScreenshotPath + full +5s tail
    const obsEv = await session.observe({ label: 'ev_moment' });
    const ev = await session.captureEvidence({
      title: 'Pilot Smoke Hardened Capture',
      category: 'ux_friction',
      severity: 'P3',
      summary: 'Verifying exact-frame PNG annotation, right-edge label clamping, & glyph, MP4 ffmpeg slice, telemetry, and repro_save',
      sourceScreenshotPath: obsEv.screenshotPath,
      boxes: [
        { x: 0.35, y: 0.35, w: 0.3, h: 0.3, normalized: true, label: 'SMOKE ROI' },
        { x: 0.88, y: 0.55, w: 0.11, h: 0.2, normalized: true, label: 'RIGHT EDGE CLAMP TEST' },
      ],
      bannerAscii: 'PILOT SMOKE CHECK | D3D11 & WATCHDOG & FFMPEG',
    });
    console.log('[SMOKE 5/6] Evidence captured:', ev.id);

    const ep1Fin = await session.finishEpisode({ memo: 'pilot smoke ep1 complete' });
    console.log('  Episode 1 finished:', JSON.stringify({
      checkpointPath: ep1Fin.checkpointPath,
      videoExists: ep1Fin.videoPath ? fs.existsSync(ep1Fin.videoPath) : false,
      clipResults: ep1Fin.clipResults,
      fps3s: ep1Fin.finalWatchdog?.fps3s,
      p95Ms: ep1Fin.finalWatchdog?.p95Ms,
      lateProgramLinks: ep1Fin.finalWatchdog?.lateProgramLinks,
    }));

    // Step 6: Restore checkpoint into brand new context and verify localStorage + IndexedDB survived
    console.log('[SMOKE 6/6] Restoring checkpoint in fresh BrowserContext...');
    await session.startEpisode({
      persona: 'pilot_smoke',
      episodeId: 'smoke_ep2_resume',
      url: `${DEFAULT_GAME_URL}?menu=0`,
      checkpointPath: ep1Fin.checkpointPath,
      realPlayerMode: true,
      waitForLoad: true,
      recordVideo: false,
    });
    const restored = await session.page.evaluate(async () => {
      const lsMarker = localStorage.getItem('__qa_smoke_marker');
      const idbVal = await new Promise((resolve) => {
        const req = indexedDB.open('__qa_smoke_idb');
        req.onsuccess = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('kv')) return resolve(null);
          const tx = db.transaction('kv', 'readonly');
          const g = tx.objectStore('kv').get('blob_key');
          g.onsuccess = () => { db.close(); resolve(g.result ? Array.from(g.result) : null); };
          g.onerror = () => { db.close(); resolve(null); };
        };
        req.onerror = () => resolve(null);
      });
      return { lsMarker, idbVal, totalLsKeys: localStorage.length };
    });
    console.log('  Restored storage verification:', JSON.stringify(restored));
    await session.finishEpisode({ memo: 'pilot smoke ep2 resume verified', postTailSec: 0 });

    const checks = {
      zeroSrcEdits: srcCheck.ok,
      nonWebdriverTitleMenu: titleStart.watchdog.navigatorWebdriver === false && titleMenuVisible,
      pointerLockedInGame: lockOk,
      realVisualMotionDetected: lookDiff > 1.5 && totalVisualDiff > 1.5,
      stuckCheckNotFalsePositive: !walkRes.stuckCollision && (walkRes.meanCanvasDiff ?? 0) >= 1.8,
      mp4ClipGenerated: ep1Fin.clipResults.length === 1 && ep1Fin.clipResults[0].ok,
      annotatedPngExists: fs.existsSync(ev.frameAnnotatedPath),
      storageRoundTrip: restored.lsMarker === 'hpma_v9_ok' && JSON.stringify(restored.idbVal) === '[7,42,99]',
    };
    const allOk = Object.values(checks).every(Boolean);
    console.log('=== PILOT SMOKE CHECKS ===', JSON.stringify(checks, null, 2));
    console.log('=== PILOT SMOKE RESULT:', allOk ? 'PASS' : 'FAIL', '===');
    if (!allOk) process.exit(1);
  } finally {
    await session.shutdown();
  }
}

run().catch((err) => {
  console.error('[PILOT SMOKE ERROR]', err);
  process.exit(1);
});
