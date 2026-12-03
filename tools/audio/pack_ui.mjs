#!/usr/bin/env node
/**
 * Pack 100% real studio-recorded UI SFX from the local WAV archive into
 * public/audio-archive/sfx/ui_*.mp3 and incrementally merge all 14 ui_* cue
 * groups into public/audio-archive/__cues.json (preserving all existing cues,
 * fishing SFX, ambient beds, and radio songs).
 *
 * ZERO synthesized waveforms, ZERO sci-fi scanner beeps (keycard_denied /
 * keyvard_accepted rejected), ZERO clipped UI2.
 * Measured lead-in silence is trimmed and >0 dBFS float WAVs are pre-attenuated
 * before loudness normalization.
 *
 * Run: node tools/audio/pack_ui.mjs [--src <wav-archive-dir>] [--ffmpeg <ffmpeg.exe>]
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT_DIR = path.join(ROOT, 'public/audio-archive');
const CUES_JSON = path.join(OUT_DIR, '__cues.json');

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const SRC = path.resolve(arg('--src', process.env.TLW_AUDIO_ARCHIVE ?? 'D:/公路游戏音频整理-20261118/最终可用音频'));
const FFMPEG_CANDIDATES = [
  arg('--ffmpeg', ''),
  'D:/modcar-scratch/showreel/bin/ffmpeg.exe',
  'C:/Users/XD/.cache/grapple-r04-media-python/imageio_ffmpeg/binaries/ffmpeg-win-x86_64-v7.1.exe',
].filter(Boolean);
const FFMPEG = FFMPEG_CANDIDATES.find((p) => fs.existsSync(p));

function srcFile(rel) {
  const abs = path.join(SRC, rel);
  if (!fs.existsSync(abs)) throw new Error(`Missing source WAV: ${abs}`);
  return abs;
}

function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    const p = spawn(FFMPEG, ['-y', '-loglevel', 'error', ...args], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const chunks = [];
    let err = '';
    p.stdout.on('data', (d) => chunks.push(d));
    p.stderr.on('data', (d) => (err += d.toString()));
    p.on('error', reject);
    p.on('close', (code) => {
      if (code === 0) resolve(Buffer.concat(chunks));
      else reject(new Error(`ffmpeg exited ${code}: ${err.trim()}`));
    });
  });
}

/** Measure exact duration, RMS, 400ms momentary max, true peak dBFS, and lead-in ms from encoded MP3. */
async function measureMp3(mp3Abs) {
  const sr = 24000;
  const raw = await runFfmpeg(['-i', mp3Abs, '-ac', '1', '-ar', String(sr), '-f', 'f32le', 'pipe:1']);
  const n = Math.floor(raw.byteLength / 4);
  const f = new Float32Array(raw.buffer, raw.byteOffset, n);
  let sumSq = 0;
  let peak = 0;
  for (let i = 0; i < n; i++) {
    const v = f[i];
    sumSq += v * v;
    const av = Math.abs(v);
    if (av > peak) peak = av;
  }
  const rms = n > 0 ? Math.sqrt(sumSq / n) : 0;
  const win = Math.max(1, Math.round(sr * 0.4));
  let max = rms;
  if (n > win) {
    let acc = 0;
    for (let i = 0; i < win; i++) acc += f[i] * f[i];
    max = Math.sqrt(acc / win);
    const step = Math.max(1, Math.round(sr * 0.05));
    for (let i = step; i + win <= n; i += step) {
      let s = 0;
      for (let j = i; j < i + win; j++) s += f[j] * f[j];
      const v = Math.sqrt(s / win);
      if (v > max) max = v;
    }
  }
  const thresh = Math.max(peak * 0.02, 0.002);
  let startIdx = 0;
  while (startIdx < n && Math.abs(f[startIdx]) < thresh) startIdx++;
  return {
    dur: Number((n / sr).toFixed(3)),
    rms: Number(rms.toFixed(6)),
    max: Number(max.toFixed(6)),
    peakDb: peak > 0 ? Number((20 * Math.log10(peak)).toFixed(2)) : -120,
    leadMs: Number(((startIdx / sr) * 1000).toFixed(1)),
  };
}

/**
 * All 14 curated real studio UI cue groups (32 recordings).
 * - >0 dBFS float WAVs (flashlight_switch_on +2.91dB, flashlight_switch_off +2.40dB, Handbrake-Click +2.10dB)
 *   are explicitly pre-attenuated by -6dB BEFORE loudnorm.
 * - Measured leading silence is trimmed with atrim + asetpts=PTS-STARTPTS.
 * - Hover clicks are high-passed at 180Hz to eliminate low-end rumble.
 */
const RECIPES = [
  // 1. ui_hover (4) — crisp subtle mechanical micro-ticks
  {
    cue: 'ui_hover',
    dst: 'sfx/ui_hover_01.mp3',
    input: 'A_lib/08_界面/界面与提示/ui_button_hover_1_01__w676616684.wav',
    af: 'highpass=f=180,atrim=0:0.065,asetpts=PTS-STARTPTS,afade=t=out:st=0.045:d=0.020,loudnorm=I=-20:TP=-2.0:LRA=7',
  },
  {
    cue: 'ui_hover',
    dst: 'sfx/ui_hover_02.mp3',
    input: 'A_lib/08_界面/界面与提示/ui_button_hover_1_02__w629153914.wav',
    af: 'highpass=f=180,atrim=0:0.065,asetpts=PTS-STARTPTS,afade=t=out:st=0.045:d=0.020,loudnorm=I=-20:TP=-2.0:LRA=7',
  },
  {
    cue: 'ui_hover',
    dst: 'sfx/ui_hover_03.mp3',
    input: 'A_lib/08_界面/界面与提示/ui_button_hover_1_03__w1073395592.wav',
    af: 'highpass=f=180,atrim=0:0.060,asetpts=PTS-STARTPTS,afade=t=out:st=0.040:d=0.020,loudnorm=I=-20:TP=-2.0:LRA=7',
  },
  {
    cue: 'ui_hover',
    dst: 'sfx/ui_hover_04.mp3',
    input: 'A_lib/08_界面/界面与提示/ui_button_hover_1_04__w759026215.wav',
    af: 'highpass=f=180,atrim=0:0.065,asetpts=PTS-STARTPTS,afade=t=out:st=0.045:d=0.020,loudnorm=I=-20:TP=-2.0:LRA=7',
  },

  // 2. ui_hover_recipe (2) — soft list / slot browse tick
  {
    cue: 'ui_hover_recipe',
    dst: 'sfx/ui_hover_recipe_01.mp3',
    input: 'A_lib/08_界面/界面与提示/button_hover_recipe_01__w952148976.wav',
    af: 'highpass=f=160,atrim=0:0.085,asetpts=PTS-STARTPTS,afade=t=out:st=0.060:d=0.025,loudnorm=I=-19:TP=-2.0:LRA=7',
  },
  {
    cue: 'ui_hover_recipe',
    dst: 'sfx/ui_hover_recipe_02.mp3',
    input: 'L_lib/08_界面/界面与提示/LDN_UI_Radial_Hover__u1183_resources.wav',
    af: 'highpass=f=160,atrim=0.011:0.095,asetpts=PTS-STARTPTS,afade=t=out:st=0.060:d=0.024,loudnorm=I=-19:TP=-2.0:LRA=7',
  },

  // 3. ui_click (4) — tactile physical button press
  {
    cue: 'ui_click',
    dst: 'sfx/ui_click_01.mp3',
    input: 'A_lib/08_界面/界面与提示/ui_button_click_1_01__w677741553.wav',
    af: 'highpass=f=100,atrim=0:0.120,asetpts=PTS-STARTPTS,afade=t=out:st=0.090:d=0.030,loudnorm=I=-17:TP=-1.5:LRA=8',
  },
  {
    cue: 'ui_click',
    dst: 'sfx/ui_click_02.mp3',
    input: 'A_lib/08_界面/界面与提示/ui_button_click_1_02__w376712108.wav',
    af: 'highpass=f=100,atrim=0:0.120,asetpts=PTS-STARTPTS,afade=t=out:st=0.090:d=0.030,loudnorm=I=-17:TP=-1.5:LRA=8',
  },
  {
    cue: 'ui_click',
    dst: 'sfx/ui_click_03.mp3',
    input: 'A_lib/08_界面/界面与提示/ui_button_click_1_03__w890358555.wav',
    af: 'highpass=f=100,atrim=0:0.115,asetpts=PTS-STARTPTS,afade=t=out:st=0.085:d=0.030,loudnorm=I=-17:TP=-1.5:LRA=8',
  },
  {
    cue: 'ui_click',
    dst: 'sfx/ui_click_04.mp3',
    input: 'A_lib/08_界面/界面与提示/ui_button_click_1_04__w886986151.wav',
    af: 'highpass=f=100,atrim=0:0.130,asetpts=PTS-STARTPTS,afade=t=out:st=0.095:d=0.035,loudnorm=I=-17:TP=-1.5:LRA=8',
  },

  // 4. ui_confirm (2) — authoritative mechanical lock-in
  {
    cue: 'ui_confirm',
    dst: 'sfx/ui_confirm_01.mp3',
    input: 'L_lib/08_界面/界面与提示/LDN_UI_Generic_Select__u1419_resources.wav',
    af: 'highpass=f=80,atrim=0.001:0.145,asetpts=PTS-STARTPTS,afade=t=out:st=0.110:d=0.034,loudnorm=I=-16:TP=-1.5:LRA=9',
  },
  {
    cue: 'ui_confirm',
    dst: 'sfx/ui_confirm_02.mp3',
    input: 'L_lib/08_界面/界面与提示/LDN_UI_Radial_Select__u1538_resources.wav',
    af: 'highpass=f=80,atrim=0:0.125,asetpts=PTS-STARTPTS,afade=t=out:st=0.095:d=0.030,loudnorm=I=-16:TP=-1.5:LRA=9',
  },

  // 5. ui_back (2) — subtle dismiss/cancel (32ms+ lead silence trimmed)
  {
    cue: 'ui_back',
    dst: 'sfx/ui_back_01.mp3',
    input: 'L_lib/08_界面/界面与提示/LDN_UI_Radial_Close__u1449_resources.wav',
    af: 'highpass=f=90,atrim=0.034:0.180,asetpts=PTS-STARTPTS,afade=t=out:st=0.112:d=0.034,loudnorm=I=-17:TP=-1.5:LRA=9',
  },
  {
    cue: 'ui_back',
    dst: 'sfx/ui_back_02.mp3',
    input: 'L_lib/08_界面/界面与提示/LDN_UI_Inventory_Close__u1299_resources.wav',
    af: 'highpass=f=90,atrim=0.013:0.170,asetpts=PTS-STARTPTS,afade=t=out:st=0.122:d=0.035,loudnorm=I=-17:TP=-1.5:LRA=9',
  },

  // 6. ui_tab (2) — clean mechanical detent switch (Handbrake-Click pre-attenuated from +2.10dBFS)
  {
    cue: 'ui_tab',
    dst: 'sfx/ui_tab_01.mp3',
    input: 'L_lib/08_界面/界面与提示/LDN_UI_Radial_Open__u1243_resources.wav',
    af: 'highpass=f=100,atrim=0.023:0.180,asetpts=PTS-STARTPTS,afade=t=out:st=0.122:d=0.035,loudnorm=I=-17:TP=-1.5:LRA=9',
  },
  {
    cue: 'ui_tab',
    dst: 'sfx/ui_tab_02.mp3',
    input: 'A_lib/01_车辆/车门与部件/Handbrake-Click__w790404687.wav',
    af: 'volume=-6dB,atrim=0.005:0.135,asetpts=PTS-STARTPTS,highpass=f=160,lowpass=f=5800,afade=t=out:st=0.090:d=0.040,loudnorm=I=-17:TP=-1.5:LRA=8',
  },

  // 7. ui_toggle_on (2) — physical toggle ON (flashlight_switch_on pre-attenuated from +2.91dBFS)
  {
    cue: 'ui_toggle_on',
    dst: 'sfx/ui_toggle_on_01.mp3',
    input: 'A_lib/02_人物/生存与动作/flashlight_switch_on__w223734772.wav',
    af: 'volume=-6dB,atrim=0.011:0.210,asetpts=PTS-STARTPTS,highpass=f=120,afade=t=out:st=0.155:d=0.044,loudnorm=I=-16:TP=-1.5:LRA=9',
  },
  {
    cue: 'ui_toggle_on',
    dst: 'sfx/ui_toggle_on_02.mp3',
    input: 'A_lib/01_车辆/车门与部件/Clock-Tic__w954102999.wav',
    af: 'highpass=f=220,atrim=0:0.088,asetpts=PTS-STARTPTS,afade=t=out:st=0.062:d=0.026,loudnorm=I=-17:TP=-1.5:LRA=8',
  },

  // 8. ui_toggle_off (2) — physical toggle OFF (flashlight_switch_off pre-attenuated from +2.40dBFS)
  {
    cue: 'ui_toggle_off',
    dst: 'sfx/ui_toggle_off_01.mp3',
    input: 'A_lib/02_人物/生存与动作/flashlight_switch_off__w361084190.wav',
    af: 'volume=-6dB,atrim=0.012:0.215,asetpts=PTS-STARTPTS,highpass=f=100,lowpass=f=5200,afade=t=out:st=0.158:d=0.045,loudnorm=I=-17:TP=-1.5:LRA=9',
  },
  {
    cue: 'ui_toggle_off',
    dst: 'sfx/ui_toggle_off_02.mp3',
    input: 'A_lib/01_车辆/车门与部件/Clock-Toc__w372782104.wav',
    af: 'highpass=f=120,lowpass=f=4800,atrim=0:0.105,asetpts=PTS-STARTPTS,afade=t=out:st=0.075:d=0.030,loudnorm=I=-17:TP=-1.5:LRA=8',
  },

  // 9. ui_slider (2) — delicate mechanical ratchet ticks
  {
    cue: 'ui_slider',
    dst: 'sfx/ui_slider_01.mp3',
    input: 'L_lib/08_界面/界面与提示/LDN_UI_Generic_Toggle__u1575_resources.wav',
    af: 'highpass=f=240,atrim=0:0.042,asetpts=PTS-STARTPTS,afade=t=out:st=0.026:d=0.016,loudnorm=I=-20:TP=-2.5:LRA=7',
  },
  {
    cue: 'ui_slider',
    dst: 'sfx/ui_slider_02.mp3',
    input: 'A_lib/01_车辆/车门与部件/Clock-Tic__w954102999.wav',
    af: 'highpass=f=500,atrim=0:0.052,asetpts=PTS-STARTPTS,afade=t=out:st=0.032:d=0.020,loudnorm=I=-20:TP=-2.5:LRA=7',
  },

  // 10. ui_error (3) — warm mechanical latch blocked / wooden bump (ZERO sci-fi beep!)
  {
    cue: 'ui_error',
    dst: 'sfx/ui_error_01.mp3',
    input: 'A_lib/05_物品与交互/门窗工具与场景物件/item_hinge_blocked_01__w128432179.wav',
    af: 'highpass=f=70,atrim=0:0.380,asetpts=PTS-STARTPTS,afade=t=out:st=0.250:d=0.130,loudnorm=I=-16:TP=-1.5:LRA=9',
  },
  {
    cue: 'ui_error',
    dst: 'sfx/ui_error_02.mp3',
    input: 'A_lib/05_物品与交互/门窗工具与场景物件/item_hinge_blocked_02__w60912821.wav',
    af: 'highpass=f=70,atrim=0:0.380,asetpts=PTS-STARTPTS,afade=t=out:st=0.250:d=0.130,loudnorm=I=-16:TP=-1.5:LRA=9',
  },
  {
    cue: 'ui_error',
    dst: 'sfx/ui_error_03.mp3',
    input: 'L_lib/05_物品与交互/门窗与电器/LDN_Door_Wooden_Barge_Fail_04__u1137_resources.wav',
    af: 'highpass=f=70,atrim=0.002:0.360,asetpts=PTS-STARTPTS,afade=t=out:st=0.230:d=0.128,loudnorm=I=-16:TP=-1.5:LRA=9',
  },

  // 11. ui_open (2) — panel open
  {
    cue: 'ui_open',
    dst: 'sfx/ui_open_01.mp3',
    input: 'L_lib/08_界面/界面与提示/LDN_UI_Inventory_Open__u1522_resources.wav',
    af: 'highpass=f=90,atrim=0.013:0.172,asetpts=PTS-STARTPTS,afade=t=out:st=0.124:d=0.035,loudnorm=I=-17:TP=-1.5:LRA=9',
  },
  {
    cue: 'ui_open',
    dst: 'sfx/ui_open_02.mp3',
    input: 'A_lib/08_界面/界面与提示/UI_objectivePopup_animate_in__w193434227.wav',
    af: 'highpass=f=90,atrim=0.011:0.340,asetpts=PTS-STARTPTS,afade=t=out:st=0.250:d=0.079,loudnorm=I=-17:TP=-1.5:LRA=9',
  },

  // 12. ui_close (2) — panel close
  {
    cue: 'ui_close',
    dst: 'sfx/ui_close_01.mp3',
    input: 'L_lib/08_界面/界面与提示/LDN_UI_Inventory_Close__u1299_resources.wav',
    af: 'highpass=f=90,atrim=0.013:0.172,asetpts=PTS-STARTPTS,afade=t=out:st=0.124:d=0.035,loudnorm=I=-17:TP=-1.5:LRA=9',
  },
  {
    cue: 'ui_close',
    dst: 'sfx/ui_close_02.mp3',
    input: 'L_lib/08_界面/界面与提示/LDN_UI_Radial_Close__u1449_resources.wav',
    af: 'highpass=f=90,atrim=0.034:0.180,asetpts=PTS-STARTPTS,afade=t=out:st=0.112:d=0.034,loudnorm=I=-17:TP=-1.5:LRA=9',
  },

  // 13. ui_blueprint (1) — real unrolling kraft blueprint paper (trim ~76ms leading silence)
  {
    cue: 'ui_blueprint',
    dst: 'sfx/ui_blueprint_01.mp3',
    input: 'A_lib/05_物品与交互/工具制作与烹饪/Research-Start-Unroll-Blueprint__w113413013.wav',
    af: 'highpass=f=90,atrim=0.076:0.780,asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.008,afade=t=out:st=0.560:d=0.144,loudnorm=I=-16:TP=-1.5:LRA=10',
  },

  // 14. ui_chime (2) — warm real acoustic chime (replaces legacy oscillator test chime!)
  {
    cue: 'ui_chime',
    dst: 'sfx/ui_chime_01.mp3',
    input: 'A_lib/08_界面/界面与提示/UI_objectiveComplete_small__w420968008.wav',
    af: 'highpass=f=80,atrim=0.018:0.590,asetpts=PTS-STARTPTS,afade=t=out:st=0.470:d=0.102,loudnorm=I=-15:TP=-1.5:LRA=10',
  },
  {
    cue: 'ui_chime',
    dst: 'sfx/ui_chime_02.mp3',
    input: 'A_lib/05_物品与交互/工具制作与烹饪/research_complete__w134941933.wav',
    af: 'highpass=f=80,atrim=0.018:1.150,asetpts=PTS-STARTPTS,afade=t=out:st=0.880:d=0.252,loudnorm=I=-15:TP=-1.5:LRA=10',
  },
];

async function main() {
  if (!FFMPEG) throw new Error(`ffmpeg not found in ${FFMPEG_CANDIDATES.join(', ')}`);
  if (!fs.existsSync(SRC)) throw new Error(`audio archive not found: ${SRC}`);
  if (!fs.existsSync(CUES_JSON)) throw new Error(`existing __cues.json not found: ${CUES_JSON}`);

  const table = JSON.parse(fs.readFileSync(CUES_JSON, 'utf8'));
  table.cues ??= {};
  table.loud ??= {};

  // Clear only ui_* entries before rebuilding cleanly
  for (const k of Object.keys(table.cues)) {
    if (k.startsWith('ui_')) delete table.cues[k];
  }
  for (const k of Object.keys(table.loud)) {
    if (k.startsWith('sfx/ui_')) delete table.loud[k];
  }

  console.log(`Packing ${RECIPES.length} real studio UI audio files using ${path.basename(FFMPEG)}...`);
  let totalBytes = 0;
  for (const r of RECIPES) {
    const dstAbs = path.join(OUT_DIR, r.dst);
    fs.mkdirSync(path.dirname(dstAbs), { recursive: true });
    const args = [
      '-i',
      srcFile(r.input),
      '-vn',
      '-af',
      `${r.af},alimiter=limit=0.80:attack=0.1:release=20:level=disabled,volume=-1.5dB`,
      '-ac',
      '1',
      '-ar',
      '48000',
      '-c:a',
      'libmp3lame',
      '-b:a',
      '96k',
      dstAbs,
    ];
    await runFfmpeg(args);
    const m = await measureMp3(dstAbs);
    const bytes = fs.statSync(dstAbs).size;
    totalBytes += bytes;
    if (m.peakDb > -0.5) {
      throw new Error(`Peak too hot (${m.peakDb} dBFS) in ${r.dst}`);
    }
    if (m.rms < 0.004) {
      throw new Error(`RMS too quiet (${m.rms}) in ${r.dst}`);
    }
    table.cues[r.cue] ??= [];
    table.cues[r.cue].push({ file: r.dst, dur: m.dur });
    table.loud[r.dst] = { rms: m.rms, max: m.max, dur: m.dur };
    console.log(
      `  [OK] ${r.cue.padEnd(16)} -> ${r.dst.padEnd(28)} dur=${m.dur.toFixed(3)}s  peak=${String(m.peakDb).padStart(6)}dB  lead=${String(m.leadMs).padStart(5)}ms  rms=${m.rms.toFixed(4)}  ${(bytes / 1024).toFixed(1)}KB`,
    );
  }

  fs.writeFileSync(CUES_JSON, JSON.stringify(table));
  const uiCues = Object.keys(table.cues).filter((k) => k.startsWith('ui_')).length;
  console.log(
    `\nMerged ${uiCues} ui_* cue groups (${RECIPES.length} MP3 files, total ${(totalBytes / 1024).toFixed(1)} KB) into ${CUES_JSON}`,
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
