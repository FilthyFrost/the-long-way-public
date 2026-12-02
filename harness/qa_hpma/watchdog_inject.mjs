// Zero-intrusion passive watchdog + Virtual Pointer-Lock shim + IndexedDB checkpoint helper.
// Injected via Playwright context.addInitScript(). NEVER touches game source or window.__rt.

export function getWatchdogInitScript({ spoofRealPlayer = true } = {}) {
  return `(() => {
    if (window.__qaWatchdogInstalled) return;
    window.__qaWatchdogInstalled = true;

    const SPOOF_REAL_PLAYER = ${Boolean(spoofRealPlayer)};
    if (SPOOF_REAL_PLAYER) {
      try {
        Object.defineProperty(navigator, 'webdriver', {
          configurable: true,
          get: () => false,
        });
      } catch (_) {}
    }

    const bootWallMs = Date.now();
    const bootPerfMs = performance.now();

    // =========================================================================
    // 1. Virtual Pointer-Lock Shim (headless/automated Chrome faithful behavior)
    // =========================================================================
    let lockedEl = null;
    let lastClientX = Math.round((window.innerWidth || 1280) / 2);
    let lastClientY = Math.round((window.innerHeight || 720) / 2);

    const firePointerLockChange = () => {
      try {
        document.dispatchEvent(new Event('pointerlockchange'));
      } catch (_) {}
    };

    try {
      Object.defineProperty(Document.prototype, 'pointerLockElement', {
        configurable: true,
        get() { return lockedEl; },
      });
    } catch (_) {
      try {
        Object.defineProperty(document, 'pointerLockElement', {
          configurable: true,
          get() { return lockedEl; },
        });
      } catch (_) {}
    }

    Element.prototype.requestPointerLock = function () {
      lockedEl = this;
      Promise.resolve().then(() => firePointerLockChange());
      return Promise.resolve();
    };

    const origExit = Document.prototype.exitPointerLock;
    Document.prototype.exitPointerLock = function () {
      if (lockedEl !== null) {
        lockedEl = null;
        Promise.resolve().then(() => firePointerLockChange());
      }
      if (typeof origExit === 'function') {
        try { origExit.call(this); } catch (_) {}
      }
    };

    // Real Chrome exits pointer lock on Escape press
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && lockedEl !== null) {
        lockedEl = null;
        setTimeout(firePointerLockChange, 0);
      }
    }, true);

    window.__qaPointerLock = {
      isLocked: () => lockedEl !== null,
      getLockedTag: () => (lockedEl ? lockedEl.tagName : null),
      forceLockCanvas: () => {
        const c = document.querySelector('canvas');
        if (c && lockedEl !== c) {
          lockedEl = c;
          firePointerLockChange();
        }
        return lockedEl !== null;
      },
      forceUnlock: () => {
        if (lockedEl !== null) {
          lockedEl = null;
          firePointerLockChange();
        }
      },
      dispatchMoveDelta: (dx, dy) => {
        const target = lockedEl || document.querySelector('canvas') || document.body;
        if (!target) return false;
        const ev = new MouseEvent('mousemove', {
          bubbles: true,
          cancelable: true,
          view: window,
          clientX: lastClientX,
          clientY: lastClientY,
          movementX: dx,
          movementY: dy,
        });
        if (ev.movementX !== dx) {
          try { Object.defineProperty(ev, 'movementX', { value: dx }); } catch (_) {}
        }
        if (ev.movementY !== dy) {
          try { Object.defineProperty(ev, 'movementY', { value: dy }); } catch (_) {}
        }
        target.dispatchEvent(ev);
        return true;
      },
    };

    // =========================================================================
    // 2. Passive Telemetry Watchdog (Boot vs Post-Load Gameplay Separated!)
    // =========================================================================
    const MAX_FRAMES = 4800;
    const frames = []; // { tMs, dtMs, postLoad }
    const anomalies = []; // { id, type, tSec, wallMs, postLoad, detail }
    const consoleErrors = [];
    const webglWarnings = [];
    const inputLog = [];
    const heapSamples = [];

    let anomalySeq = 0;
    let lastRafMs = 0;
    let totalLinkPrograms = 0;
    let bootLinkPrograms = 0;
    let lateProgramLinks = 0;
    let bootStutterMinorCount = 0;
    let bootStutterMajorCount = 0;
    let bootMaxGapMs = 0;
    let stutterMinorCount = 0;
    let stutterMajorCount = 0;
    let maxGapMs = 0;
    let lastFpsDropAnomalyMs = 0;
    let sawLoadOverlay = false;
    let loadClearSinceMs = null;
    let gameplayStartedMs = null;
    let bootLoadSec = null;
    let peakHeapMB = 0;

    const isLoadOverlayVisible = () => {
      const el = document.querySelector('.mc-load, #mc-load');
      if (!el) return false;
      const cs = getComputedStyle(el);
      return cs.display !== 'none' && cs.visibility !== 'hidden' && parseFloat(cs.opacity || '1') > 0.05;
    };

    const isPostLoadActive = (nowMs) => {
      return gameplayStartedMs !== null && (nowMs - gameplayStartedMs) > 600;
    };

    const pushAnomaly = (type, detail, postLoad = isPostLoadActive(performance.now())) => {
      if (anomalies.length >= 800) anomalies.shift();
      const now = performance.now();
      anomalies.push({
        id: ++anomalySeq,
        type,
        tSec: Number(((now - bootPerfMs) / 1000).toFixed(3)),
        wallMs: Date.now(),
        postLoad,
        detail,
      });
    };

    const origRaf = window.requestAnimationFrame.bind(window);
    let rafPulseScheduled = false;
    const sampleFrame = (ts) => {
      rafPulseScheduled = false;

      // Auto-detect when the initial loading overlay finishes dismissing
      if (gameplayStartedMs === null) {
        const loadingNow = isLoadOverlayVisible();
        const hasCanvas = Boolean(document.querySelector('canvas'));
        if (loadingNow) {
          sawLoadOverlay = true;
          loadClearSinceMs = null;
        } else if (hasCanvas && (sawLoadOverlay || (ts - bootPerfMs) > 2500)) {
          if (loadClearSinceMs === null) loadClearSinceMs = ts;
          else if ((ts - loadClearSinceMs) >= 600) {
            gameplayStartedMs = ts;
            bootLoadSec = Number(((ts - bootPerfMs) / 1000).toFixed(2));
          }
        }
      }

      if (lastRafMs > 0) {
        const dt = ts - lastRafMs;
        const postLoad = isPostLoadActive(ts);
        if (frames.length >= MAX_FRAMES) frames.shift();
        frames.push({ tMs: ts - bootPerfMs, dtMs: dt, postLoad });

        if (!postLoad) {
          if (dt > bootMaxGapMs) bootMaxGapMs = dt;
          if ((ts - bootPerfMs) > 1500) {
            if (dt >= 150) bootStutterMajorCount++;
            else if (dt >= 50) bootStutterMinorCount++;
          }
        } else {
          if (dt > maxGapMs) maxGapMs = dt;
          if (dt >= 150) {
            stutterMajorCount++;
            pushAnomaly('stutter_major', { dtMs: Number(dt.toFixed(2)) }, true);
          } else if (dt >= 50) {
            stutterMinorCount++;
            pushAnomaly('stutter_minor', { dtMs: Number(dt.toFixed(2)) }, true);
          }

          // Sustained FPS drop check (3s rolling window < 85 FPS after gameplay starts)
          if ((ts - gameplayStartedMs) > 5000 && (ts - lastFpsDropAnomalyMs) > 8000) {
            const cutoff = (ts - bootPerfMs) - 3000;
            let cnt = 0;
            for (let i = frames.length - 1; i >= 0; i--) {
              if (frames[i].tMs < cutoff) break;
              cnt++;
            }
            const fps3s = cnt / 3.0;
            if (cnt > 10 && fps3s < 85) {
              lastFpsDropAnomalyMs = ts;
              pushAnomaly('fps_drop', { fps3s: Number(fps3s.toFixed(1)) }, true);
            }
          }
        }
      }
      lastRafMs = ts;
      if (!rafPulseScheduled) {
        rafPulseScheduled = true;
        origRaf(sampleFrame);
      }
    };
    rafPulseScheduled = true;
    origRaf(sampleFrame);

    // WebGL linkProgram passive hook (only counts late links AFTER loading finishes!)
    const hookLinkProgram = (Proto) => {
      if (!Proto || typeof Proto.linkProgram !== 'function') return;
      const orig = Proto.linkProgram;
      Proto.linkProgram = function (...args) {
        totalLinkPrograms++;
        const now = performance.now();
        const postLoad = isPostLoadActive(now);
        const t0 = performance.now();
        const res = orig.apply(this, args);
        const dur = performance.now() - t0;
        if (!postLoad) {
          bootLinkPrograms++;
        } else {
          lateProgramLinks++;
          pushAnomaly('late_program_link', { total: totalLinkPrograms, late: lateProgramLinks, durMs: Number(dur.toFixed(2)) }, true);
        }
        return res;
      };
    };
    hookLinkProgram(window.WebGLRenderingContext && window.WebGLRenderingContext.prototype);
    hookLinkProgram(window.WebGL2RenderingContext && window.WebGL2RenderingContext.prototype);

    // Console & error capture
    const origErr = console.error.bind(console);
    console.error = (...args) => {
      const msg = args.map((a) => {
        try { return typeof a === 'string' ? a : JSON.stringify(a); } catch { return String(a); }
      }).join(' ').slice(0, 500);
      if (consoleErrors.length < 200) consoleErrors.push({ tSec: Number(((performance.now() - bootPerfMs) / 1000).toFixed(3)), msg });
      pushAnomaly('console_error', { msg });
      return origErr(...args);
    };
    const origWarn = console.warn.bind(console);
    console.warn = (...args) => {
      const msg = args.map((a) => String(a)).join(' ').slice(0, 400);
      if (/webgl|gl_|shader|program|context lost|three/i.test(msg)) {
        if (webglWarnings.length < 200) webglWarnings.push({ tSec: Number(((performance.now() - bootPerfMs) / 1000).toFixed(3)), msg });
        pushAnomaly('webgl_warning', { msg });
      }
      return origWarn(...args);
    };
    window.addEventListener('error', (e) => {
      const msg = (e && e.message) ? String(e.message) : 'window.error';
      consoleErrors.push({ tSec: Number(((performance.now() - bootPerfMs) / 1000).toFixed(3)), msg: 'PAGEERROR: ' + msg });
      pushAnomaly('pageerror', { msg, filename: e.filename || '', lineno: e.lineno || 0 });
    });
    window.addEventListener('unhandledrejection', (e) => {
      const msg = e && e.reason ? String(e.reason) : 'unhandledrejection';
      consoleErrors.push({ tSec: Number(((performance.now() - bootPerfMs) / 1000).toFixed(3)), msg: 'REJECTION: ' + msg });
      pushAnomaly('unhandledrejection', { msg });
    });

    // Input log (last 60 events)
    const logInput = (type, detail) => {
      if (inputLog.length >= 60) inputLog.shift();
      inputLog.push({
        tSec: Number(((performance.now() - bootPerfMs) / 1000).toFixed(3)),
        type,
        ...detail,
      });
    };
    window.addEventListener('keydown', (e) => { if (!e.repeat) logInput('keydown', { code: e.code, key: e.key }); }, true);
    window.addEventListener('keyup', (e) => { logInput('keyup', { code: e.code }); }, true);
    window.addEventListener('mousedown', (e) => { logInput('mousedown', { button: e.button, x: Math.round(e.clientX), y: Math.round(e.clientY) }); }, true);
    window.addEventListener('mouseup', (e) => { logInput('mouseup', { button: e.button }); }, true);
    window.addEventListener('wheel', (e) => { logInput('wheel', { dy: Math.round(e.deltaY) }); }, true);

    // Heap sampling every 1s (tracks continuous peakHeapMB)
    setInterval(() => {
      const m = performance && performance.memory;
      if (!m) return;
      const usedMB = Number((m.usedJSHeapSize / (1024 * 1024)).toFixed(2));
      if (usedMB > peakHeapMB) peakHeapMB = usedMB;
      if (heapSamples.length >= 900) heapSamples.shift();
      heapSamples.push({
        tSec: Number(((performance.now() - bootPerfMs) / 1000).toFixed(1)),
        usedMB,
        totalMB: Number((m.totalJSHeapSize / (1024 * 1024)).toFixed(2)),
      });
    }, 1000);

    // =========================================================================
    // 3. Visible-Text-Only DOM Reader (100% Cognitive Isolation Safe!)
    // =========================================================================
    const isActuallyVisible = (el) => {
      if (!el || el.nodeType !== 1) return false;
      const tag = el.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'TEMPLATE') return false;
      let cur = el;
      while (cur && cur.nodeType === 1) {
        const cs = getComputedStyle(cur);
        if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.05) return false;
        cur = cur.parentElement;
      }
      const r = el.getBoundingClientRect();
      return r.width >= 2 && r.height >= 2 && r.bottom >= 0 && r.right >= 0 && r.top <= window.innerHeight && r.left <= window.innerWidth;
    };

    const getVisibleTextSnapshot = () => {
      const vw = window.innerWidth || 1280;
      const vh = window.innerHeight || 720;
      const items = [];
      const seen = new Set();

      const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_ELEMENT);
      let node;
      while ((node = walker.nextNode())) {
        if (!isActuallyVisible(node)) continue;
        const tag = node.tagName;
        const cs = getComputedStyle(node);
        const isInteractive = tag === 'BUTTON' || tag === 'A' || tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || cs.cursor === 'pointer' || node.getAttribute('role') === 'button';

        let text = '';
        if (isInteractive) {
          text = (node.innerText || node.getAttribute('aria-label') || node.getAttribute('title') || node.value || '').trim();
        } else {
          let direct = '';
          for (const ch of node.childNodes) {
            if (ch.nodeType === 3) direct += ch.textContent;
          }
          text = direct.trim();
        }
        if (!text) continue;
        text = text.replace(/\\s+/g, ' ').slice(0, 180);

        const r = node.getBoundingClientRect();
        const key = text + '@' + Math.round(r.left / 4) + ',' + Math.round(r.top / 4);
        if (seen.has(key)) continue;
        seen.add(key);

        items.push({
          text,
          tag: tag.toLowerCase(),
          clickable: isInteractive,
          fontSizePx: Number(parseFloat(cs.fontSize).toFixed(1)),
          rect: {
            x: Math.round(r.left),
            y: Math.round(r.top),
            w: Math.round(r.width),
            h: Math.round(r.height),
          },
          normCenter: [
            Number(((r.left + r.width / 2) / vw).toFixed(3)),
            Number(((r.top + r.height / 2) / vh).toFixed(3)),
          ],
        });
      }
      return {
        viewport: { w: vw, h: vh },
        loadingVisible: isLoadOverlayVisible(),
        pointerLocked: lockedEl !== null,
        count: items.length,
        items: items.slice(0, 120),
      };
    };

    // =========================================================================
    // 4. IndexedDB Serialization Helpers for Checkpoint Store
    // =========================================================================
    const encodeValue = async (val) => {
      if (val instanceof Blob) {
        const buf = await val.arrayBuffer();
        const bytes = new Uint8Array(buf);
        let bin = '';
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        return { __qaType: 'Blob', type: val.type, b64: btoa(bin) };
      }
      if (val instanceof ArrayBuffer) {
        const bytes = new Uint8Array(val);
        let bin = '';
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        return { __qaType: 'ArrayBuffer', b64: btoa(bin) };
      }
      if (ArrayBuffer.isView(val)) {
        const bytes = new Uint8Array(val.buffer, val.byteOffset, val.byteLength);
        let bin = '';
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        return { __qaType: 'TypedArray', ctor: val.constructor.name, b64: btoa(bin) };
      }
      if (val && typeof val === 'object' && !Array.isArray(val)) {
        const out = {};
        for (const [k, v] of Object.entries(val)) out[k] = await encodeValue(v);
        return out;
      }
      if (Array.isArray(val)) {
        return Promise.all(val.map(encodeValue));
      }
      return val;
    };

    const decodeValue = (val) => {
      if (!val || typeof val !== 'object') return val;
      if (val.__qaType === 'Blob') {
        const bin = atob(val.b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return new Blob([bytes], { type: val.type || '' });
      }
      if (val.__qaType === 'ArrayBuffer') {
        const bin = atob(val.b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return bytes.buffer;
      }
      if (val.__qaType === 'TypedArray') {
        const bin = atob(val.b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const Ctor = window[val.ctor] || Uint8Array;
        return new Ctor(bytes.buffer);
      }
      if (Array.isArray(val)) return val.map(decodeValue);
      const out = {};
      for (const [k, v] of Object.entries(val)) out[k] = decodeValue(v);
      return out;
    };

    const exportIndexedDB = async () => {
      if (!window.indexedDB || typeof window.indexedDB.databases !== 'function') return [];
      const dbs = await window.indexedDB.databases();
      const result = [];
      for (const info of dbs) {
        if (!info.name) continue;
        const db = await new Promise((resolve, reject) => {
          const req = indexedDB.open(info.name);
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
        const stores = [];
        for (const storeName of Array.from(db.objectStoreNames)) {
          const tx = db.transaction(storeName, 'readonly');
          const store = tx.objectStore(storeName);
          const meta = {
            name: storeName,
            keyPath: store.keyPath,
            autoIncrement: store.autoIncrement,
            entries: [],
          };
          const rows = await new Promise((resolve, reject) => {
            const out = [];
            const curReq = store.openCursor();
            curReq.onsuccess = () => {
              const cur = curReq.result;
              if (!cur) return resolve(out);
              out.push({ key: cur.key, value: cur.value });
              cur.continue();
            };
            curReq.onerror = () => reject(curReq.error);
          });
          for (const row of rows) {
            meta.entries.push({
              key: row.key,
              value: await encodeValue(row.value),
            });
          }
          stores.push(meta);
        }
        result.push({ name: info.name, version: db.version, stores });
        db.close();
      }
      return result;
    };

    const importIndexedDB = async (dump) => {
      if (!Array.isArray(dump) || !window.indexedDB) return 0;
      let restored = 0;
      for (const dbDump of dump) {
        await new Promise((resolve) => {
          const del = indexedDB.deleteDatabase(dbDump.name);
          del.onsuccess = del.onerror = del.onblocked = () => resolve();
        });
        const db = await new Promise((resolve, reject) => {
          const req = indexedDB.open(dbDump.name, dbDump.version || 1);
          req.onupgradeneeded = () => {
            const d = req.result;
            for (const s of dbDump.stores) {
              if (!d.objectStoreNames.contains(s.name)) {
                d.createObjectStore(s.name, { keyPath: s.keyPath ?? undefined, autoIncrement: !!s.autoIncrement });
              }
            }
          };
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
        for (const s of dbDump.stores) {
          if (!db.objectStoreNames.contains(s.name)) continue;
          const tx = db.transaction(s.name, 'readwrite');
          const store = tx.objectStore(s.name);
          for (const row of s.entries) {
            const val = decodeValue(row.value);
            if (s.keyPath != null) store.put(val);
            else store.put(val, row.key);
            restored++;
          }
          await new Promise((resolve, reject) => {
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
          });
        }
        db.close();
      }
      return restored;
    };

    // =========================================================================
    // 5. Telemetry Readout API
    // =========================================================================
    const percentile = (arr, p) => {
      if (!arr.length) return 0;
      const s = arr.slice().sort((a, b) => a - b);
      return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
    };

    window.__qaWatchdog = {
      markGameplayStarted: () => {
        if (!gameplayStartedMs) {
          gameplayStartedMs = performance.now();
          bootLoadSec = Number(((gameplayStartedMs - bootPerfMs) / 1000).toFixed(2));
        }
      },
      isLoadOverlayVisible,
      isGameplayReady: () => gameplayStartedMs !== null,
      getElapsedSec: () => Number(((performance.now() - bootPerfMs) / 1000).toFixed(3)),
      getVisibleTextSnapshot,
      exportIndexedDB,
      importIndexedDB,
      getSummary: () => {
        const nowRel = performance.now() - bootPerfMs;
        const win3s = frames.filter((f) => f.tMs >= nowRel - 3000);
        const win10s = frames.filter((f) => f.tMs >= nowRel - 10000);
        const dts10 = win10s.map((f) => f.dtMs);
        const fps3s = win3s.length > 1 ? win3s.length / Math.max(0.5, (win3s[win3s.length - 1].tMs - win3s[0].tMs) / 1000) : 0;
        const heap = performance && performance.memory ? Number((performance.memory.usedJSHeapSize / (1024 * 1024)).toFixed(2)) : null;
        if (heap !== null && heap > peakHeapMB) peakHeapMB = heap;
        return {
          elapsedSec: Number((nowRel / 1000).toFixed(3)),
          wallMs: Date.now(),
          bootWallMs,
          navigatorWebdriver: Boolean(navigator.webdriver),
          gameplayReady: gameplayStartedMs !== null,
          bootLoadSec,
          fps3s: Number(fps3s.toFixed(1)),
          p50Ms: Number(percentile(dts10, 50).toFixed(2)),
          p95Ms: Number(percentile(dts10, 95).toFixed(2)),
          p99Ms: Number(percentile(dts10, 99).toFixed(2)),
          maxGapMs: Number(maxGapMs.toFixed(2)),
          bootMaxGapMs: Number(bootMaxGapMs.toFixed(2)),
          stutterMinorCount,
          stutterMajorCount,
          bootStutterMinorCount,
          bootStutterMajorCount,
          totalLinkPrograms,
          bootLinkPrograms,
          lateProgramLinks,
          consoleErrorCount: consoleErrors.length,
          webglWarningCount: webglWarnings.length,
          heapUsedMB: heap,
          peakHeapMB: Number(peakHeapMB.toFixed(2)),
          pointerLocked: lockedEl !== null,
          recentAnomalies: anomalies.slice(-10),
        };
      },
      getTelemetryWindow: (windowSec = 10) => {
        const nowRel = performance.now() - bootPerfMs;
        const cutoff = nowRel - windowSec * 1000;
        const recentFrames = frames.filter((f) => f.tMs >= cutoff).map((f) => ({
          tSec: Number((f.tMs / 1000).toFixed(3)),
          dtMs: Number(f.dtMs.toFixed(2)),
          postLoad: f.postLoad,
        }));
        return {
          summary: window.__qaWatchdog.getSummary(),
          frames: recentFrames,
          anomalies: anomalies.filter((a) => a.tSec >= cutoff / 1000),
          consoleErrors: consoleErrors.slice(-30),
          webglWarnings: webglWarnings.slice(-30),
          inputLog: inputLog.slice(-30),
          heapSamples: heapSamples.slice(-30),
        };
      },
    };
  })();`;
}
