// HPMA Layer 1: Persistent Playwright + Chrome D3D11 Session Controller & 60 Hz Human-Motor Executor.
// Supports both library import (HpmaSession) and local HTTP control daemon (--port 5188 --runDir <dir>).
// Zero game source intrusion; Track A strictly avoids reading window.__rt.

import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { chromium } from 'playwright-core';
import { PNG } from 'pngjs';
import { getWatchdogInitScript } from './watchdog_inject.mjs';
import { annotateScreenshot, finalizeEpisodeEvidence } from './evidence_packer.mjs';

export const DEFAULT_CHROME = process.platform === 'win32'
  ? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
  : '/usr/bin/google-chrome';

export const DEFAULT_GAME_URL = process.env.QA_GAME_URL || 'http://127.0.0.1:5175/modcar.html';

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function appendJsonl(filePath, obj) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.appendFileSync(filePath, JSON.stringify(obj) + '\n', 'utf8');
}

function meanAbsDiff(a, b) {
  if (!a || !b || a.length !== b.length || !a.length) return 999;
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
  return sum / a.length;
}

function pngBufferToGrayThumb(buf, tw = 64, th = 36) {
  const png = PNG.sync.read(buf);
  const { width, height, data } = png;
  const gray = new Uint8Array(tw * th);
  const sx = width / tw;
  const sy = height / th;
  for (let y = 0; y < th; y++) {
    const py = Math.min(height - 1, Math.floor((y + 0.5) * sy));
    for (let x = 0; x < tw; x++) {
      const px = Math.min(width - 1, Math.floor((x + 0.5) * sx));
      const idx = (py * width + px) << 2;
      gray[y * tw + x] = (data[idx] * 77 + data[idx + 1] * 150 + data[idx + 2] * 29) >> 8;
    }
  }
  return gray;
}

export class HpmaSession {
  constructor(runDir) {
    this.runDir = path.resolve(runDir);
    this.checkpointsDir = path.join(this.runDir, 'checkpoints');
    this.diariesDir = path.join(this.runDir, 'diaries');
    this.evidenceDir = path.join(this.runDir, 'evidence');
    this.videosDir = path.join(this.runDir, 'videos');
    this.shotsDir = path.join(this.runDir, 'screenshots');
    this.eventsPath = path.join(this.runDir, 'events.jsonl');
    this.statePath = path.join(this.runDir, 'run_state.json');

    for (const d of [this.runDir, this.checkpointsDir, this.diariesDir, this.evidenceDir, this.videosDir, this.shotsDir]) {
      fs.mkdirSync(d, { recursive: true });
    }

    this.browser = null;
    this.context = null;
    this.page = null;
    this.activeEpisode = null;
    this.stepCounter = 0;
    this.evidenceSeq = this._detectNextEvidenceSeq();
    this.pageErrors = [];
    this.consoleErrors = [];
  }

  _detectNextEvidenceSeq() {
    if (!fs.existsSync(this.evidenceDir)) return 1;
    let maxId = 0;
    for (const name of fs.readdirSync(this.evidenceDir)) {
      const m = /^EV-(\d+)$/.exec(name);
      if (m) maxId = Math.max(maxId, Number(m[1]));
    }
    return maxId + 1;
  }

  loadRunState() {
    if (fs.existsSync(this.statePath)) {
      return JSON.parse(fs.readFileSync(this.statePath, 'utf8'));
    }
    return {
      runDir: this.runDir,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      episodes: {},
      personas: {},
      evidenceCount: 0,
    };
  }

  saveRunState(mutator) {
    const state = this.loadRunState();
    mutator(state);
    state.updatedAt = new Date().toISOString();
    const tmp = this.statePath + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tmp, this.statePath);
    return state;
  }

  async ensureBrowser() {
    if (this.browser && this.browser.isConnected()) return this.browser;
    const useGpu = process.env.QA_NO_GPU !== '1';
    this.browser = await chromium.launch({
      executablePath: process.env.CHROME_PATH || DEFAULT_CHROME,
      headless: process.env.QA_HEADED === '1' ? false : true,
      args: [
        '--no-sandbox',
        ...(useGpu ? ['--use-angle=d3d11'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']),
        '--ignore-gpu-blocklist',
        '--enable-webgl',
        '--disable-gpu-vsync',
        '--hide-scrollbars',
        '--mute-audio',
        '--autoplay-policy=no-user-gesture-required',
        '--disable-background-timer-throttling',
        '--disable-renderer-backgrounding',
      ],
    });
    return this.browser;
  }

  async startEpisode({
    persona = 'casual_newbie',
    episodeId = 'ep_001',
    url = DEFAULT_GAME_URL,
    viewport = { width: 1280, height: 720 },
    checkpointPath = null,
    freshSave = false,
    recordVideo = true,
    realPlayerMode = true,
    waitForLoad = true,
  } = {}) {
    if (this.context) {
      await this.finishEpisode({ memo: 'auto_closed_before_new_episode' });
    }
    await this.ensureBrowser();

    const rawVideoTempDir = path.join(this.videosDir, '_tmp_' + persona + '_' + episodeId);
    fs.mkdirSync(rawVideoTempDir, { recursive: true });

    const ctxOpts = {
      viewport,
      deviceScaleFactor: 1,
      ...(recordVideo ? { recordVideo: { dir: rawVideoTempDir, size: viewport } } : {}),
    };
    this.context = await this.browser.newContext(ctxOpts);
    await this.context.addInitScript(getWatchdogInitScript({ spoofRealPlayer: realPlayerMode }));

    this.page = await this.context.newPage();
    this.page.setDefaultTimeout(60_000);
    this.page.setDefaultNavigationTimeout(90_000);

    const videoStartWallMs = Date.now();
    this.pageErrors = [];
    this.consoleErrors = [];
    this.page.on('pageerror', (err) => {
      this.pageErrors.push({ tSec: this._tVideoSec(), msg: String(err?.message || err) });
    });
    this.page.on('console', (m) => {
      if (m.type() === 'error') {
        this.consoleErrors.push({ tSec: this._tVideoSec(), msg: m.text().slice(0, 400) });
      }
    });

    const parsedUrl = new URL(url);
    const originInitUrl = `${parsedUrl.origin}/__qa_origin_init`;
    await this.page.route('**/__qa_origin_init', (route) => {
      route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: '<!doctype html><html><head><meta charset="utf-8"></head><body>QA Storage Bootstrap</body></html>',
      });
    });

    this.stepCounter = 0;
    this.activeEpisode = {
      persona,
      episodeId,
      url,
      viewport,
      rawVideoTempDir,
      videoStartWallMs,
      lastEvidenceWallMs: 0,
      recordVideo,
      realPlayerMode,
      startedAt: new Date().toISOString(),
      checkpointRestoredFrom: checkpointPath || null,
      freshSave,
    };

    // Prepare clean or checkpointed storage on exact game origin before booting game JS
    if (freshSave || checkpointPath) {
      await this.page.goto(originInitUrl, { waitUntil: 'domcontentloaded' });
      if (freshSave) {
        await this.page.evaluate(async () => {
          localStorage.clear();
          sessionStorage.clear();
          if (window.indexedDB && typeof window.indexedDB.databases === 'function') {
            const dbs = await window.indexedDB.databases();
            for (const d of dbs) {
              if (!d.name) continue;
              await new Promise((res) => {
                const req = indexedDB.deleteDatabase(d.name);
                req.onsuccess = req.onerror = req.onblocked = () => res();
              });
            }
          }
        });
      }
      if (checkpointPath) {
        const ck = JSON.parse(fs.readFileSync(checkpointPath, 'utf8'));
        await this.page.evaluate(async (storage) => {
          localStorage.clear();
          for (const [k, v] of Object.entries(storage.localStorage || {})) {
            localStorage.setItem(k, v);
          }
          if (storage.indexedDB && window.__qaWatchdog?.importIndexedDB) {
            await window.__qaWatchdog.importIndexedDB(storage.indexedDB);
          }
        }, ck.storage || {});
      }
    }

    await this.page.goto(url, { waitUntil: 'load' });
    if (waitForLoad) {
      await this.waitForLoadComplete(45_000);
    } else {
      await sleep(1400);
    }

    appendJsonl(this.eventsPath, {
      type: 'episode_start',
      ts: new Date().toISOString(),
      persona,
      episodeId,
      url,
      viewport,
      freshSave,
      realPlayerMode,
      checkpointPath,
    });

    return {
      ok: true,
      persona,
      episodeId,
      realPlayerMode,
      tVideoSec: this._tVideoSec(),
      watchdog: await this.page.evaluate(() => window.__qaWatchdog.getSummary()),
    };
  }

  async waitForLoadComplete(timeoutMs = 45_000) {
    if (!this.page) return false;
    const deadline = Date.now() + timeoutMs;
    let clearStreak = 0;
    while (Date.now() < deadline) {
      const state = await this.page.evaluate(() => ({
        hasCanvas: Boolean(document.querySelector('canvas')),
        loading: window.__qaWatchdog ? window.__qaWatchdog.isLoadOverlayVisible() : false,
      }));
      if (state.hasCanvas && !state.loading) {
        clearStreak++;
        if (clearStreak >= 4) {
          await this.page.evaluate(() => window.__qaWatchdog?.markGameplayStarted());
          await sleep(400);
          return true;
        }
      } else {
        clearStreak = 0;
      }
      await sleep(250);
    }
    return false;
  }

  /**
   * Captures the real composited GPU+DOM framebuffer via Playwright screenshot (works even when WebGL
   * preserveDrawingBuffer is false!) and downsamples to 64x36 grayscale for stuck/motion detection.
   */
  async captureVisualThumb() {
    if (!this.page) return null;
    try {
      const buf = await this.page.screenshot({ type: 'png' });
      return pngBufferToGrayThumb(buf, 64, 36);
    } catch {
      return null;
    }
  }

  _tVideoSec() {
    if (!this.activeEpisode) return 0;
    return Number(((Date.now() - this.activeEpisode.videoStartWallMs) / 1000).toFixed(3));
  }

  async observe({ label = '' } = {}) {
    if (!this.page || !this.activeEpisode) throw new Error('No active episode');
    this.stepCounter++;
    const stepStr = String(this.stepCounter).padStart(3, '0');
    const safeLabel = label ? '_' + label.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32) : '';
    const shotDir = path.join(this.shotsDir, this.activeEpisode.persona);
    fs.mkdirSync(shotDir, { recursive: true });
    const shotPath = path.join(shotDir, `${this.activeEpisode.episodeId}_s${stepStr}${safeLabel}.png`);

    await this.page.screenshot({ path: shotPath, type: 'png' });
    const snap = await this.page.evaluate(() => ({
      visibleText: window.__qaWatchdog.getVisibleTextSnapshot(),
      watchdog: window.__qaWatchdog.getSummary(),
    }));

    return {
      step: this.stepCounter,
      tVideoSec: this._tVideoSec(),
      screenshotPath: shotPath,
      visibleText: snap.visibleText,
      watchdog: snap.watchdog,
      pageErrors: this.pageErrors.slice(-5),
      consoleErrors: this.consoleErrors.slice(-5),
    };
  }

  async markGameplayStarted() {
    if (!this.page) return;
    await this.page.evaluate(() => window.__qaWatchdog?.markGameplayStarted());
  }

  /**
   * 60 Hz Human-Motor Controller (Layer 1 Cerebellum).
   * Translates high-level human intentions into genuine keyboard/mouse events with human timing & limits.
   */
  async act(action = {}) {
    if (!this.page || !this.activeEpisode) throw new Error('No active episode');
    const kind = action.primitive || action.kind || 'wait';
    const args = action.args || action;
    const t0 = Date.now();
    const result = { ok: true, kind, frictionSignals: [] };
    const vw = this.activeEpisode.viewport.width;
    const vh = this.activeEpisode.viewport.height;

    if (kind === 'click_norm') {
      const tx = Math.round((args.x ?? 0.5) * vw);
      const ty = Math.round((args.y ?? 0.5) * vh);
      const button = args.button || 'left';
      const holdMs = Math.max(25, Number(args.holdMs ?? 70));
      await this.page.mouse.move(tx, ty, { steps: 10 });
      await sleep(35);
      await this.page.mouse.down({ button });
      await sleep(holdMs);
      await this.page.mouse.up({ button });
      result.clicked = { x: tx, y: ty, button };
    } else if (kind === 'click_text') {
      const targetText = String(args.text || '').trim();
      const snap = await this.page.evaluate(() => window.__qaWatchdog.getVisibleTextSnapshot());
      const match = snap.items.find((it) => args.exact ? it.text === targetText : it.text.includes(targetText));
      if (!match) {
        result.ok = false;
        result.reason = `text_not_found:${targetText}`;
        result.frictionSignals.push({ type: 'missing_ui_target', targetText });
      } else {
        const tx = Math.round(match.rect.x + match.rect.w / 2);
        const ty = Math.round(match.rect.y + match.rect.h / 2);
        await this.page.mouse.move(tx, ty, { steps: 10 });
        await sleep(40);
        await this.page.mouse.down({ button: 'left' });
        await sleep(65);
        await this.page.mouse.up({ button: 'left' });
        result.clicked = { text: match.text, x: tx, y: ty, rect: match.rect };
      }
    } else if (kind === 'look_delta') {
      // Smooth 60Hz mouse movement with <= 360 deg/s human angular cap and subtle micro-jitter
      const dxDeg = Number(args.dxDeg ?? 0);
      const dyDeg = Number(args.dyDeg ?? 0);
      const pxPerDeg = Number(args.pxPerDeg ?? 4.2);
      const totalDeg = Math.hypot(dxDeg, dyDeg);
      const minMs = Math.max(120, Math.round((totalDeg / 360) * 1000));
      const durationMs = Math.max(minMs, Number(args.durationMs ?? Math.round(totalDeg * 4.5 + 140)));
      const steps = Math.max(6, Math.round(durationMs / 16.67));
      const totalDx = dxDeg * pxPerDeg;
      const totalDy = dyDeg * pxPerDeg;

      const wasLocked = await this.page.evaluate(() => window.__qaPointerLock.isLocked());
      if (!wasLocked && args.clickCanvasIfUnlocked !== false) {
        await this.page.mouse.click(Math.round(vw / 2), Math.round(vh / 2));
        await sleep(80);
      }

      const lockedNow = await this.page.evaluate(() => window.__qaPointerLock.isLocked());
      if (!lockedNow) {
        result.frictionSignals.push({ type: 'pointer_lock_not_engaged' });
      }

      // Smooth sine ease-in-out increments at ~60Hz
      let accX = 0;
      let accY = 0;
      for (let i = 1; i <= steps; i++) {
        const u = i / steps;
        const ease = 0.5 - 0.5 * Math.cos(Math.PI * u);
        const targetX = totalDx * ease;
        const targetY = totalDy * ease;
        const jitterX = (i < steps) ? (Math.sin(i * 1.9) * 0.35) : 0;
        const jitterY = (i < steps) ? (Math.cos(i * 2.3) * 0.25) : 0;
        const stepDx = Math.round((targetX - accX + jitterX) * 100) / 100;
        const stepDy = Math.round((targetY - accY + jitterY) * 100) / 100;
        accX += stepDx;
        accY += stepDy;
        await this.page.evaluate(({ dx, dy }) => window.__qaPointerLock.dispatchMoveDelta(dx, dy), { dx: stepDx, dy: stepDy });
        await sleep(16);
      }
      result.movedPx = { dx: Math.round(accX), dy: Math.round(accY), steps, pointerLocked: lockedNow };
    } else if (kind === 'walk_steer') {
      const keys = Array.isArray(args.keys) && args.keys.length ? args.keys : ['KeyW'];
      if (args.sprint && !keys.includes('ShiftLeft')) keys.push('ShiftLeft');
      if (args.crouch && !keys.includes('KeyC')) keys.push('KeyC');
      const durationMs = Math.max(100, Math.round(Number(args.durationS ?? 1.5) * 1000));
      const checkStuck = args.checkStuck !== false && durationMs >= 1600;

      for (const k of keys) await this.page.keyboard.down(k);
      let stuck = false;
      let meanDiff = null;

      if (checkStuck) {
        await sleep(250);
        const thumbStart = await this.captureVisualThumb();
        let elapsed = 250;
        let lowDiffStreak = 0;
        while (elapsed < durationMs) {
          const chunk = Math.min(450, durationMs - elapsed);
          await sleep(chunk);
          elapsed += chunk;
          const thumbNow = await this.captureVisualThumb();
          meanDiff = Number(meanAbsDiff(thumbStart, thumbNow).toFixed(2));
          if (meanDiff < 1.8) {
            lowDiffStreak += chunk;
            if (lowDiffStreak >= 1800) {
              stuck = true;
              break;
            }
          } else {
            lowDiffStreak = 0;
          }
        }
      } else {
        await sleep(durationMs);
      }

      for (const k of keys.slice().reverse()) await this.page.keyboard.up(k);
      result.keys = keys;
      result.actualMs = Date.now() - t0;
      result.meanCanvasDiff = meanDiff;
      if (stuck) {
        result.stuckCollision = true;
        result.frictionSignals.push({ type: 'stuck_collision', keys, meanCanvasDiff: meanDiff });
      }
    } else if (kind === 'interact_key') {
      const code = args.code || 'KeyE';
      const holdMs = Math.max(40, Math.round(Number(args.holdS ?? 0.08) * 1000));
      await this.page.keyboard.down(code);
      await sleep(holdMs);
      await this.page.keyboard.up(code);
      result.code = code;
      result.holdMs = holdMs;
    } else if (kind === 'key_sequence') {
      const seq = Array.isArray(args.keys) ? args.keys : [];
      const gapMs = Number(args.gapMs ?? 120);
      for (const item of seq) {
        const code = typeof item === 'string' ? item : item.code;
        const holdMs = typeof item === 'string' ? 60 : Math.round((item.holdS ?? 0.06) * 1000);
        await this.page.keyboard.down(code);
        await sleep(holdMs);
        await this.page.keyboard.up(code);
        await sleep(gapMs);
      }
      result.count = seq.length;
    } else if (kind === 'mouse_action') {
      const button = args.button || 'left';
      const holdMs = Math.max(50, Math.round(Number(args.holdS ?? 0.12) * 1000));
      const cx = Math.round((args.x ?? 0.5) * vw);
      const cy = Math.round((args.y ?? 0.5) * vh);
      await this.page.mouse.move(cx, cy);
      await this.page.mouse.down({ button });
      await sleep(holdMs);
      await this.page.mouse.up({ button });
      result.button = button;
      result.holdMs = holdMs;
    } else if (kind === 'wheel') {
      const steps = Math.max(1, Math.abs(Number(args.steps ?? 1)));
      const dir = Number(args.steps ?? 1) >= 0 ? 1 : -1;
      const stepDelta = Number(args.stepDelta ?? 120) * dir;
      if (args.x != null && args.y != null) {
        await this.page.mouse.move(Math.round(args.x * vw), Math.round(args.y * vh));
      }
      for (let i = 0; i < steps; i++) {
        await this.page.mouse.wheel(0, stepDelta);
        await sleep(75);
      }
      result.steps = steps * dir;
    } else if (kind === 'drive_segment') {
      // Real driving via keyboard throttle/brake/steer pulses (zero state manipulation!)
      const durationMs = Math.max(500, Math.round(Number(args.durationS ?? 5.0) * 1000));
      const throttleKey = args.throttleKey || 'KeyW';
      const steerSchedule = Array.isArray(args.steerPulses) ? args.steerPulses : [];
      if (throttleKey) await this.page.keyboard.down(throttleKey);
      const start = Date.now();
      let idx = 0;
      while (Date.now() - start < durationMs) {
        const elapsedS = (Date.now() - start) / 1000;
        while (idx < steerSchedule.length && elapsedS >= steerSchedule[idx].atS) {
          const p = steerSchedule[idx++];
          const k = p.key || 'KeyA';
          const ms = Math.round((p.holdS || 0.2) * 1000);
          await this.page.keyboard.down(k);
          await sleep(ms);
          await this.page.keyboard.up(k);
        }
        await sleep(80);
      }
      if (throttleKey) await this.page.keyboard.up(throttleKey);
      result.actualMs = Date.now() - t0;
    } else if (kind === 'type_text') {
      await this.page.keyboard.type(String(args.text || ''), { delay: 55 });
    } else if (kind === 'resize') {
      const w = Number(args.width || 1280);
      const h = Number(args.height || 720);
      await this.page.setViewportSize({ width: w, height: h });
      this.activeEpisode.viewport = { width: w, height: h };
      await sleep(300);
      result.viewport = { width: w, height: h };
    } else if (kind === 'wait') {
      await sleep(Math.max(50, Math.round(Number(args.durationS ?? 1.0) * 1000)));
    } else {
      result.ok = false;
      result.reason = `unknown_primitive:${kind}`;
    }

    await sleep(120);
    appendJsonl(this.eventsPath, {
      type: 'action',
      ts: new Date().toISOString(),
      persona: this.activeEpisode.persona,
      episodeId: this.activeEpisode.episodeId,
      step: this.stepCounter,
      tVideoSec: this._tVideoSec(),
      action: { kind, args },
      result,
    });
    return result;
  }

  async exportCheckpoint({ label = 'auto' } = {}) {
    if (!this.page || !this.activeEpisode) throw new Error('No active episode');
    const storage = await this.page.evaluate(async () => {
      const ls = {};
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        ls[k] = localStorage.getItem(k);
      }
      const idb = window.__qaWatchdog?.exportIndexedDB ? await window.__qaWatchdog.exportIndexedDB() : [];
      return { localStorage: ls, indexedDB: idb };
    });
    const watchdog = await this.page.evaluate(() => window.__qaWatchdog.getSummary());
    const pDir = path.join(this.checkpointsDir, this.activeEpisode.persona);
    fs.mkdirSync(pDir, { recursive: true });
    const safeLabel = String(label).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 32);
    const ckPath = path.join(pDir, `${this.activeEpisode.episodeId}_${safeLabel}.json`);
    const payload = {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      persona: this.activeEpisode.persona,
      episodeId: this.activeEpisode.episodeId,
      step: this.stepCounter,
      tVideoSec: this._tVideoSec(),
      localStorageKeys: Object.keys(storage.localStorage),
      indexedDbCount: storage.indexedDB.length,
      watchdog,
      storage,
    };
    fs.writeFileSync(ckPath, JSON.stringify(payload, null, 2), 'utf8');
    return {
      ok: true,
      checkpointPath: ckPath,
      localStorageKeys: payload.localStorageKeys,
      indexedDbCount: payload.indexedDbCount,
    };
  }

  async recordDiary(entry = {}) {
    if (!this.activeEpisode) throw new Error('No active episode');
    const record = {
      ts: new Date().toISOString(),
      persona: this.activeEpisode.persona,
      episodeId: this.activeEpisode.episodeId,
      step: this.stepCounter,
      tVideoSec: this._tVideoSec(),
      ...entry,
    };
    const diaryPath = path.join(this.diariesDir, `${this.activeEpisode.persona}.jsonl`);
    appendJsonl(diaryPath, record);
    appendJsonl(this.eventsPath, { type: 'diary', ...record });
    return { ok: true, diaryPath };
  }

  async captureEvidence({
    title = 'Friction Event',
    category = 'ux_friction',
    severity = 'P2',
    summary = '',
    boxes = [],
    drawCrosshair = true,
    source = 'persona_agent',
    bannerAscii = '',
    sourceScreenshotPath = null,
  } = {}) {
    if (!this.page || !this.activeEpisode) throw new Error('No active episode');
    const id = `EV-${String(this.evidenceSeq++).padStart(3, '0')}`;
    const evDir = path.join(this.evidenceDir, id);
    fs.mkdirSync(evDir, { recursive: true });

    const tVideoSec = this._tVideoSec();
    this.activeEpisode.lastEvidenceWallMs = Date.now();
    const rawPath = path.join(evDir, 'frame_raw.png');
    const annPath = path.join(evDir, 'frame_annotated.png');
    const telePath = path.join(evDir, 'telemetry_window.json');
    const savePath = path.join(evDir, 'repro_save.json');
    const metaPath = path.join(evDir, 'meta.json');

    if (sourceScreenshotPath && fs.existsSync(sourceScreenshotPath)) {
      fs.copyFileSync(sourceScreenshotPath, rawPath);
    } else {
      await this.page.screenshot({ path: rawPath, type: 'png' });
    }
    const tele = await this.page.evaluate(() => window.__qaWatchdog.getTelemetryWindow(12));
    const storage = await this.page.evaluate(async () => {
      const ls = {};
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        ls[k] = localStorage.getItem(k);
      }
      const idb = window.__qaWatchdog?.exportIndexedDB ? await window.__qaWatchdog.exportIndexedDB() : [];
      return { localStorage: ls, indexedDB: idb };
    });

    const s = tele.summary || {};
    const b1 = `${id} | ${this.activeEpisode.persona} | ${severity} | T=${tVideoSec.toFixed(1)}S`;
    const b2 = bannerAscii || `FPS=${s.fps3s ?? 0} | P99=${s.p99Ms ?? 0}MS | STUTTER=${s.stutterMinorCount ?? 0}/${s.stutterMajorCount ?? 0} | ${category}`;

    annotateScreenshot(rawPath, annPath, {
      bannerLine1: b1,
      bannerLine2: b2,
      boxes,
      drawCrosshair,
      severity,
    });

    fs.writeFileSync(telePath, JSON.stringify({
      ...tele,
      pageErrors: this.pageErrors.slice(-20),
      consoleErrors: this.consoleErrors.slice(-20),
    }, null, 2), 'utf8');

    fs.writeFileSync(savePath, JSON.stringify({
      exportedAt: new Date().toISOString(),
      persona: this.activeEpisode.persona,
      episodeId: this.activeEpisode.episodeId,
      tVideoSec,
      storage,
    }, null, 2), 'utf8');

    const meta = {
      id,
      capturedAt: new Date().toISOString(),
      persona: this.activeEpisode.persona,
      episodeId: this.activeEpisode.episodeId,
      step: this.stepCounter,
      tVideoSec,
      tElapsedSec: s.elapsedSec ?? tVideoSec,
      source,
      title,
      category,
      severity,
      summary,
      frameRawPath: rawPath,
      frameAnnotatedPath: annPath,
      telemetryPath: telePath,
      reproSavePath: savePath,
      episodeVideoPending: Boolean(this.activeEpisode.recordVideo),
      clipOk: false,
      clipPath: null,
    };
    fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2), 'utf8');

    appendJsonl(this.eventsPath, { type: 'evidence', ...meta });
    this.saveRunState((st) => { st.evidenceCount = (st.evidenceCount || 0) + 1; });

    return meta;
  }

  async finishEpisode({ memo = '', postTailSec = null } = {}) {
    if (!this.activeEpisode) return { ok: true, note: 'no_active_episode' };
    const ep = this.activeEpisode;
    let ck = null;
    let finalWatchdog = null;
    try {
      ck = await this.exportCheckpoint({ label: 'final' });
      finalWatchdog = await this.page.evaluate(() => window.__qaWatchdog.getSummary());
      if (memo) {
        await this.recordDiary({ type: 'episode_memo', memo, finalWatchdog });
      }
      if (ep.recordVideo) {
        // Guarantee full +5s post-incident video tail for any evidence captured near episode end
        const sinceLastEvSec = ep.lastEvidenceWallMs ? (Date.now() - ep.lastEvidenceWallMs) / 1000 : 999;
        const neededTail = ep.lastEvidenceWallMs ? Math.max(0, 5.4 - sinceLastEvSec) : 0;
        const waitSec = postTailSec !== null ? Math.max(postTailSec, neededTail) : Math.max(1.5, neededTail);
        if (waitSec > 0) await sleep(Math.round(waitSec * 1000));
      }
    } catch (_) {
      // Page may already be closed/crashed
    }

    let rawWebmPath = null;
    try {
      const vid = this.page ? this.page.video() : null;
      if (this.page) await this.page.close();
      if (vid) rawWebmPath = await vid.path();
    } catch (_) {}
    try {
      if (this.context) await this.context.close();
    } catch (_) {}

    this.page = null;
    this.context = null;
    this.activeEpisode = null;

    let finalVideoPath = null;
    let clipResults = [];
    if (rawWebmPath && fs.existsSync(rawWebmPath)) {
      finalVideoPath = path.join(this.videosDir, `${ep.persona}_${ep.episodeId}.webm`);
      fs.copyFileSync(rawWebmPath, finalVideoPath);
      try { fs.rmSync(ep.rawVideoTempDir, { recursive: true, force: true }); } catch (_) {}
      clipResults = finalizeEpisodeEvidence(this.evidenceDir, finalVideoPath, {
        persona: ep.persona,
        episodeId: ep.episodeId,
      });
    }

    this.saveRunState((st) => {
      st.episodes = st.episodes || {};
      st.personas = st.personas || {};
      const key = `${ep.persona}/${ep.episodeId}`;
      st.episodes[key] = {
        status: 'completed',
        finishedAt: new Date().toISOString(),
        checkpointPath: ck?.checkpointPath || null,
        videoPath: finalVideoPath,
        watchdog: finalWatchdog,
        clipsFinalized: clipResults.length,
      };
      st.personas[ep.persona] = {
        lastEpisodeId: ep.episodeId,
        lastCheckpointPath: ck?.checkpointPath || null,
        updatedAt: new Date().toISOString(),
      };
    });

    appendJsonl(this.eventsPath, {
      type: 'episode_finish',
      ts: new Date().toISOString(),
      persona: ep.persona,
      episodeId: ep.episodeId,
      checkpointPath: ck?.checkpointPath || null,
      videoPath: finalVideoPath,
      clipResults,
      finalWatchdog,
    });

    return {
      ok: true,
      persona: ep.persona,
      episodeId: ep.episodeId,
      checkpointPath: ck?.checkpointPath || null,
      videoPath: finalVideoPath,
      clipResults,
      finalWatchdog,
    };
  }

  async shutdown() {
    if (this.activeEpisode) await this.finishEpisode({ memo: 'daemon_shutdown', postTailSec: 0.5 });
    if (this.browser) {
      try { await this.browser.close(); } catch (_) {}
      this.browser = null;
    }
  }
}

// =============================================================================
// HTTP Control Daemon CLI Mode
// =============================================================================
async function startHttpDaemon(port, runDir) {
  const session = new HpmaSession(runDir);

  const readJson = (req) => new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      if (!body.trim()) return resolve({});
      try { resolve(JSON.parse(body)); } catch (e) { reject(e); }
    });
    req.on('error', reject);
  });

  const server = http.createServer(async (req, res) => {
    const send = (code, obj) => {
      res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(obj, null, 2));
    };
    try {
      const url = new URL(req.url, `http://127.0.0.1:${port}`);
      const p = url.pathname;
      const body = req.method === 'POST' ? await readJson(req) : {};

      if (p === '/health') {
        return send(200, {
          ok: true,
          runDir: session.runDir,
          activeEpisode: session.activeEpisode ? {
            persona: session.activeEpisode.persona,
            episodeId: session.activeEpisode.episodeId,
            step: session.stepCounter,
            tVideoSec: session._tVideoSec(),
          } : null,
        });
      }
      if (p === '/start_episode') return send(200, await session.startEpisode(body));
      if (p === '/observe') return send(200, await session.observe(body));
      if (p === '/mark_gameplay') { await session.markGameplayStarted(); return send(200, { ok: true }); }
      if (p === '/act') return send(200, await session.act(body));
      if (p === '/batch_act') {
        const actions = Array.isArray(body.actions) ? body.actions : [];
        const results = [];
        for (const a of actions) results.push(await session.act(a));
        return send(200, { ok: true, results });
      }
      if (p === '/diary') return send(200, await session.recordDiary(body));
      if (p === '/evidence') return send(200, await session.captureEvidence(body));
      if (p === '/checkpoint') return send(200, await session.exportCheckpoint(body));
      if (p === '/finish_episode') return send(200, await session.finishEpisode(body));
      if (p === '/state') return send(200, session.loadRunState());
      if (p === '/shutdown') {
        send(200, { ok: true, shuttingDown: true });
        await session.shutdown();
        server.close();
        process.exit(0);
      }
      return send(404, { ok: false, error: `unknown_route:${p}` });
    } catch (err) {
      return send(500, { ok: false, error: String(err?.message || err), stack: String(err?.stack || '').slice(0, 600) });
    }
  });

  server.listen(port, '127.0.0.1', () => {
    console.log(`[HPMA_DAEMON] Listening on http://127.0.0.1:${port} | runDir=${session.runDir}`);
  });
}

// CLI entry point
const isDirect = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
if (isDirect) {
  const args = process.argv.slice(2);
  const getArg = (flag, fallback) => {
    const i = args.indexOf(flag);
    return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
  };
  const port = Number(getArg('--port', '5188'));
  const runDir = getArg('--runDir', 'C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9');
  startHttpDaemon(port, runDir);
}
