#!/usr/bin/env node
/**
 * Pack 3A real-recorded fishing SFX & seamless loops from the local studio WAV library into
 * public/audio-archive/sfx/fish_*.mp3 and incrementally merge their cue entries into
 * public/audio-archive/__cues.json (preserving all existing bundled cues, beds, and songs).
 *
 * ZERO synthesized waveforms — every output file is mastered directly from real WAV recordings.
 *
 * Run: node tools/audio/pack_fishing.mjs [--src <wav-archive-dir>] [--ffmpeg <ffmpeg.exe>]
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
  'C:/Users/XD/.cache/grapple-r04-media-python/imageio_ffmpeg/binaries/ffmpeg-win-x86_64-v7.1.exe',
  'D:/modcar-scratch/showreel/bin/ffmpeg.exe',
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

/** Measure exact duration, RMS, and 400ms momentary peak from the encoded MP3 via ffmpeg f32le decode. */
async function measureMp3(mp3Abs) {
  const sr = 24000;
  const raw = await runFfmpeg(['-i', mp3Abs, '-ac', '1', '-ar', String(sr), '-f', 'f32le', 'pipe:1']);
  const n = Math.floor(raw.byteLength / 4);
  const f = new Float32Array(raw.buffer, raw.byteOffset, n);
  let sumSq = 0;
  for (let i = 0; i < n; i++) sumSq += f[i] * f[i];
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
  return {
    dur: Number((n / sr).toFixed(3)),
    rms: Number(rms.toFixed(6)),
    max: Number(max.toFixed(6)),
  };
}

/**
 * Curated 3A studio WAV recipes.
 * Each entry builds a clean MP3 from real recordings with natural trims, fades, or seamless crossfades.
 */
const RECIPES = [
  // ---- Cast swish & line flight ----
  { cue: 'fish_cast', dst: 'sfx/fish_cast_01.mp3', inputs: ['L_lib/10_钓鱼与烹饪/钓鱼/LDN_Fishing_Line_Cast_01__u1163_resources.wav'], af: 'highpass=f=80,loudnorm=I=-16:TP=-1.5:LRA=11' },
  { cue: 'fish_cast', dst: 'sfx/fish_cast_02.mp3', inputs: ['L_lib/10_钓鱼与烹饪/钓鱼/LDN_Fishing_Line_Cast_02__u1199_resources.wav'], af: 'highpass=f=80,loudnorm=I=-16:TP=-1.5:LRA=11' },
  { cue: 'fish_cast', dst: 'sfx/fish_cast_03.mp3', inputs: ['L_lib/10_钓鱼与烹饪/钓鱼/LDN_Fishing_Line_Cast_03__u1155_resources.wav'], af: 'highpass=f=80,loudnorm=I=-16:TP=-1.5:LRA=11' },

  // ---- Float hitting water (plop) ----
  { cue: 'fish_plop', dst: 'sfx/fish_plop_01.mp3', inputs: ['A_lib/02_人物/生存与动作/Wet-modifier__w184536783.wav'], af: 'atrim=0:0.32,afade=t=out:st=0.22:d=0.10,loudnorm=I=-15:TP=-1.5:LRA=9' },
  { cue: 'fish_plop', dst: 'sfx/fish_plop_02.mp3', inputs: ['L_lib/04_环境/环境与场景/LDN_Water_Collect_Lake_01__u1218_resources.wav'], af: 'atrim=0.02:0.36,afade=t=in:st=0:d=0.01,afade=t=out:st=0.20:d=0.14,lowpass=f=4800,loudnorm=I=-16:TP=-1.5:LRA=9' },
  { cue: 'fish_plop', dst: 'sfx/fish_plop_03.mp3', inputs: ['L_lib/04_环境/环境与场景/LDN_Water_Collect_Lake_03__u1615_resources.wav'], af: 'atrim=0.02:0.34,afade=t=in:st=0:d=0.01,afade=t=out:st=0.18:d=0.14,lowpass=f=4600,loudnorm=I=-16:TP=-1.5:LRA=9' },

  // ---- Subtle bobber nibble taps ----
  { cue: 'fish_nibble', dst: 'sfx/fish_nibble_01.mp3', inputs: ['L_lib/10_钓鱼与烹饪/钓鱼/LDN_Fishing_Bite_01__u1487_resources.wav'], af: 'atrim=0.0:0.20,afade=t=out:st=0.10:d=0.10,highpass=f=220,loudnorm=I=-19:TP=-2:LRA=9' },
  { cue: 'fish_nibble', dst: 'sfx/fish_nibble_02.mp3', inputs: ['L_lib/10_钓鱼与烹饪/钓鱼/LDN_Fishing_Bite_02__u1604_resources.wav'], af: 'atrim=0.0:0.20,afade=t=out:st=0.10:d=0.10,highpass=f=220,loudnorm=I=-19:TP=-2:LRA=9' },
  { cue: 'fish_nibble', dst: 'sfx/fish_nibble_03.mp3', inputs: ['A_lib/02_人物/生存与动作/Wet-modifier__w184536783.wav'], af: 'atrim=0.0:0.18,afade=t=out:st=0.09:d=0.09,highpass=f=320,loudnorm=I=-19:TP=-2:LRA=9' },

  // ---- Full dramatic bobber submerge / bite ----
  { cue: 'fish_bite', dst: 'sfx/fish_bite_01.mp3', inputs: ['L_lib/10_钓鱼与烹饪/钓鱼/LDN_Fishing_Bite_01__u1487_resources.wav'], af: 'loudnorm=I=-14:TP=-1.2:LRA=11' },
  { cue: 'fish_bite', dst: 'sfx/fish_bite_02.mp3', inputs: ['L_lib/10_钓鱼与烹饪/钓鱼/LDN_Fishing_Bite_02__u1604_resources.wav'], af: 'loudnorm=I=-14:TP=-1.2:LRA=11' },
  { cue: 'fish_bite', dst: 'sfx/fish_bite_03.mp3', inputs: ['L_lib/10_钓鱼与烹饪/钓鱼/LDN_Fishing_Bite_03__u1223_resources.wav'], af: 'loudnorm=I=-14:TP=-1.2:LRA=11' },

  // ---- Rod hook-set whip (strike) ----
  { cue: 'fish_strike', dst: 'sfx/fish_strike_01.mp3', inputs: ['L_lib/09_武器与战斗/射击与近战/LDN_Weapon_Knife_Swing_01__u1530_resources.wav'], af: 'highpass=f=120,loudnorm=I=-15:TP=-1.5:LRA=10' },
  { cue: 'fish_strike', dst: 'sfx/fish_strike_02.mp3', inputs: ['L_lib/09_武器与战斗/射击与近战/LDN_Weapon_Knife_Swing_02__u1373_resources.wav'], af: 'highpass=f=120,loudnorm=I=-15:TP=-1.5:LRA=10' },
  { cue: 'fish_strike', dst: 'sfx/fish_strike_03.mp3', inputs: ['L_lib/09_武器与战斗/射击与近战/LDN_Weapon_Knife_Swing_03__u1178_resources.wav'], af: 'highpass=f=120,loudnorm=I=-15:TP=-1.5:LRA=10' },

  // ---- Fish surge telegraph (tell) ----
  { cue: 'fish_tell', dst: 'sfx/fish_tell_01.mp3', inputs: ['L_lib/09_武器与战斗/射击与近战/LDN_Weapon_Axe_Swing_01__u1586_resources.wav'], af: 'highpass=f=100,loudnorm=I=-16:TP=-1.5:LRA=10' },
  { cue: 'fish_tell', dst: 'sfx/fish_tell_02.mp3', inputs: ['L_lib/09_武器与战斗/射击与近战/LDN_Weapon_Axe_Swing_02__u1644_resources.wav'], af: 'highpass=f=100,loudnorm=I=-16:TP=-1.5:LRA=10' },

  // ---- Line snap under over-tension ----
  { cue: 'fish_snap', dst: 'sfx/fish_snap_01.mp3', inputs: ['A_lib/05_物品与交互/碰撞与拾取/Break-Ice-1__w1034426205.wav'], af: 'atrim=0:0.48,afade=t=out:st=0.34:d=0.14,highpass=f=240,loudnorm=I=-13:TP=-1.0:LRA=10' },
  { cue: 'fish_snap', dst: 'sfx/fish_snap_02.mp3', inputs: ['A_lib/05_物品与交互/碰撞与拾取/Break-Ice-2__w123673591.wav'], af: 'atrim=0:0.48,afade=t=out:st=0.34:d=0.14,highpass=f=240,loudnorm=I=-13:TP=-1.0:LRA=10' },
  { cue: 'fish_snap', dst: 'sfx/fish_snap_03.mp3', inputs: ['A_lib/02_人物/生存与动作/footsteps_land_impact_bonebreak_01__w836564963.wav'], af: 'atrim=0:0.44,afade=t=out:st=0.30:d=0.14,highpass=f=280,loudnorm=I=-13:TP=-1.0:LRA=10' },

  // ---- Water splash ----
  { cue: 'fish_splash', dst: 'sfx/fish_splash_01.mp3', inputs: ['L_lib/04_环境/环境与场景/LDN_Water_Collect_Lake_01__u1218_resources.wav'], af: 'loudnorm=I=-15:TP=-1.5:LRA=11' },
  { cue: 'fish_splash', dst: 'sfx/fish_splash_02.mp3', inputs: ['L_lib/04_环境/环境与场景/LDN_Water_Collect_Lake_02__u1563_resources.wav'], af: 'loudnorm=I=-15:TP=-1.5:LRA=11' },
  { cue: 'fish_splash', dst: 'sfx/fish_splash_03.mp3', inputs: ['L_lib/04_环境/环境与场景/LDN_Water_Collect_Lake_03__u1615_resources.wav'], af: 'loudnorm=I=-15:TP=-1.5:LRA=11' },

  // ---- Fish breaching & crashing back into water (jump) ----
  {
    cue: 'fish_jump',
    dst: 'sfx/fish_jump_01.mp3',
    inputs: [
      'L_lib/10_钓鱼与烹饪/钓鱼/LDN_Fishing_Line_Catch_01__u1482_resources.wav',
      'L_lib/04_环境/环境与场景/LDN_Water_Collect_Lake_02__u1563_resources.wav',
    ],
    complex: '[0:a]atrim=0:0.75,afade=t=out:st=0.55:d=0.20[a];[1:a]adelay=420|420,volume=0.95[b];[a][b]amix=inputs=2:duration=longest:normalize=0,loudnorm=I=-14:TP=-1.2:LRA=11[out]',
  },
  {
    cue: 'fish_jump',
    dst: 'sfx/fish_jump_02.mp3',
    inputs: [
      'L_lib/10_钓鱼与烹饪/钓鱼/LDN_Fishing_Line_Catch_02__u1497_resources.wav',
      'L_lib/04_环境/环境与场景/LDN_Water_Collect_Lake_01__u1218_resources.wav',
    ],
    complex: '[0:a]atrim=0:0.72,afade=t=out:st=0.52:d=0.20[a];[1:a]adelay=400|400,volume=0.95[b];[a][b]amix=inputs=2:duration=longest:normalize=0,loudnorm=I=-14:TP=-1.2:LRA=11[out]',
  },

  // ---- Surface thrash during fight ----
  { cue: 'fish_thrash', dst: 'sfx/fish_thrash_01.mp3', inputs: ['A_lib/05_物品与交互/容器与搜刮/pour_water_to_container_onshot__w231515604.wav'], af: 'atrim=0:0.55,afade=t=out:st=0.40:d=0.15,loudnorm=I=-15:TP=-1.5:LRA=10' },
  { cue: 'fish_thrash', dst: 'sfx/fish_thrash_02.mp3', inputs: ['L_lib/04_环境/环境与场景/LDN_Water_Collect_Lake_02__u1563_resources.wav'], af: 'atrim=0.12:0.68,afade=t=in:st=0:d=0.02,afade=t=out:st=0.40:d=0.16,loudnorm=I=-15:TP=-1.5:LRA=10' },
  { cue: 'fish_thrash', dst: 'sfx/fish_thrash_03.mp3', inputs: ['L_lib/04_环境/环境与场景/LDN_Water_Collect_Lake_03__u1615_resources.wav'], af: 'atrim=0.08:0.62,afade=t=in:st=0:d=0.02,afade=t=out:st=0.38:d=0.16,loudnorm=I=-15:TP=-1.5:LRA=10' },

  // ---- Catch lifted out of water ----
  { cue: 'fish_catch', dst: 'sfx/fish_catch_01.mp3', inputs: ['L_lib/10_钓鱼与烹饪/钓鱼/LDN_Fishing_Line_Catch_01__u1482_resources.wav'], af: 'loudnorm=I=-14:TP=-1.2:LRA=11' },
  { cue: 'fish_catch', dst: 'sfx/fish_catch_02.mp3', inputs: ['L_lib/10_钓鱼与烹饪/钓鱼/LDN_Fishing_Line_Catch_02__u1497_resources.wav'], af: 'loudnorm=I=-14:TP=-1.2:LRA=11' },
  { cue: 'fish_catch', dst: 'sfx/fish_catch_03.mp3', inputs: ['L_lib/10_钓鱼与烹饪/钓鱼/LDN_Fishing_Line_Catch_03__u1358_resources.wav'], af: 'loudnorm=I=-14:TP=-1.2:LRA=11' },

  // ---- Wet fish flopping / slapping in hand or on wood ----
  { cue: 'fish_slap', dst: 'sfx/fish_slap_01.mp3', inputs: ['A_lib/02_人物/生存与动作/footsteps_land_impact_gutspill_01__w870866401.wav'], af: 'atrim=0:0.28,afade=t=out:st=0.18:d=0.10,loudnorm=I=-15:TP=-1.5:LRA=9' },
  { cue: 'fish_slap', dst: 'sfx/fish_slap_02.mp3', inputs: ['A_lib/02_人物/生存与动作/footsteps_land_impact_gutspill_02__w695170383.wav'], af: 'atrim=0:0.28,afade=t=out:st=0.18:d=0.10,loudnorm=I=-15:TP=-1.5:LRA=9' },
  { cue: 'fish_slap', dst: 'sfx/fish_slap_03.mp3', inputs: ['A_lib/02_人物/生存与动作/footsteps_land_impact_gutspill_03__w483092200.wav'], af: 'atrim=0:0.28,afade=t=out:st=0.18:d=0.10,loudnorm=I=-15:TP=-1.5:LRA=9' },

  // ---- Electric shock / eel zap ----
  { cue: 'fish_zap', dst: 'sfx/fish_zap_01.mp3', inputs: ['L_lib/05_物品与交互/门窗与电器/mixkit-electric-welding-and-sparkles-2603__u1457_resources.wav'], af: 'atrim=0.25:1.05,afade=t=in:st=0:d=0.02,afade=t=out:st=0.62:d=0.18,loudnorm=I=-16:TP=-1.5:LRA=10' },

  // ---- Perfect strike / coin clink ----
  { cue: 'fish_coin', dst: 'sfx/fish_coin_01.mp3', inputs: ['A_lib/05_物品与交互/碰撞与拾取/MetalTrinketPickup01__w944285848.wav'], af: 'loudnorm=I=-15:TP=-1.5:LRA=9' },
  { cue: 'fish_coin', dst: 'sfx/fish_coin_02.mp3', inputs: ['A_lib/05_物品与交互/碰撞与拾取/MetalTrinketPickup02__w955815895.wav'], af: 'loudnorm=I=-15:TP=-1.5:LRA=9' },

  // ---- Tackle / reel bail mechanical click ----
  { cue: 'fish_click', dst: 'sfx/fish_click_01.mp3', inputs: ['A_lib/01_车辆/车门与部件/Handbrake-Click__w790404687.wav'], af: 'atrim=0:0.16,afade=t=out:st=0.10:d=0.06,loudnorm=I=-16:TP=-1.5:LRA=9' },
  { cue: 'fish_click', dst: 'sfx/fish_click_02.mp3', inputs: ['A_lib/08_界面/界面与提示/ui_button_click_1_01__w677741553.wav'], af: 'loudnorm=I=-16:TP=-1.5:LRA=9' },
  { cue: 'fish_click', dst: 'sfx/fish_click_03.mp3', inputs: ['A_lib/08_界面/界面与提示/ui_button_click_1_02__w376712108.wav'], af: 'loudnorm=I=-16:TP=-1.5:LRA=9' },

  // ---- Escaped / missed hook ----
  { cue: 'fish_miss', dst: 'sfx/fish_miss_01.mp3', inputs: ['L_lib/05_物品与交互/门窗与电器/LDN_Door_Wooden_Barge_Fail_01__u1167_resources.wav'], af: 'atrim=0:0.40,afade=t=out:st=0.25:d=0.15,loudnorm=I=-17:TP=-1.5:LRA=9' },
  { cue: 'fish_miss', dst: 'sfx/fish_miss_02.mp3', inputs: ['L_lib/05_物品与交互/门窗与电器/LDN_Door_Wooden_Barge_Fail_02__u1629_resources.wav'], af: 'atrim=0:0.40,afade=t=out:st=0.25:d=0.15,loudnorm=I=-17:TP=-1.5:LRA=9' },

  // ---- Hooked junk / tin can ----
  { cue: 'fish_junk', dst: 'sfx/fish_junk_01.mp3', inputs: ['A_lib/05_物品与交互/碰撞与拾取/Drop-Can-1__w51882719.wav'], af: 'loudnorm=I=-16:TP=-1.5:LRA=9' },
  { cue: 'fish_junk', dst: 'sfx/fish_junk_02.mp3', inputs: ['A_lib/05_物品与交互/碰撞与拾取/Drop-Can-2__w370364678.wav'], af: 'loudnorm=I=-16:TP=-1.5:LRA=9' },

  // ---- Rare sky / aurora fish shimmer (stereo) ----
  { cue: 'fish_sky', dst: 'sfx/fish_sky_01.mp3', stereo: true, inputs: ['L_lib/06_音乐与广播/过渡与音乐元素/Reverse_Production Element_Sigh-Piano-Guitar-Bells-003__u1416_resources.wav'], af: 'atrim=1.0:4.6,afade=t=in:st=0:d=0.25,afade=t=out:st=2.8:d=0.8,loudnorm=I=-16:TP=-1.5:LRA=11' },

  // ---- Landed chimes: common (tiers 0-2) & rare/epic/celestial (tiers 3-5) ----
  { cue: 'fish_landed_common', dst: 'sfx/fish_landed_common_01.mp3', stereo: true, inputs: ['A_lib/08_界面/界面与提示/UI_objectiveComplete_small__w420968008.wav'], af: 'loudnorm=I=-15:TP=-1.5:LRA=10' },
  { cue: 'fish_landed_common', dst: 'sfx/fish_landed_common_02.mp3', stereo: true, inputs: ['A_lib/10_钓鱼与烹饪/烹饪/Cooking_Complete__w192732951.wav'], af: 'atrim=0:1.6,afade=t=out:st=1.25:d=0.35,loudnorm=I=-15:TP=-1.5:LRA=10' },
  { cue: 'fish_landed_rare', dst: 'sfx/fish_landed_rare_01.mp3', stereo: true, inputs: ['L_lib/05_物品与交互/门窗与电器/short-success-sound-glockenspiel-treasure-video-game-6346__u1264_resources.wav'], af: 'loudnorm=I=-14:TP=-1.2:LRA=10' },
  { cue: 'fish_landed_rare', dst: 'sfx/fish_landed_rare_02.mp3', stereo: true, inputs: ['A_lib/08_界面/界面与提示/UI_objectiveComplete_big__w878939683.wav'], af: 'loudnorm=I=-14:TP=-1.2:LRA=10' },

  // ---- Seamless continuous loop 1: real studio fishing reel winding ----
  {
    cue: 'fish_reel_loop',
    dst: 'sfx/fish_reel_loop.mp3',
    inputs: ['L_lib/10_钓鱼与烹饪/钓鱼/LDN_Fishing_Line_Reel__u1205_resources.wav'],
    // Overlap-add tail [1.70..1.88] onto faded-in head [0.00..0.18] -> sample-exact 1.70s clickless loop
    complex:
      '[0:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=mono,atrim=0.04:1.94,asetpts=PTS-STARTPTS,asplit=2[a][b];' +
      '[a]atrim=0:1.70,asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.18[body];' +
      '[b]atrim=1.70:1.88,asetpts=PTS-STARTPTS,afade=t=out:st=0:d=0.18[tail];' +
      '[body][tail]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=8[out]',
  },

  // ---- Seamless continuous loop 2: real mechanical click ratchet loop (drag singing as fish pulls line) ----
  {
    cue: 'fish_drag_loop',
    dst: 'sfx/fish_drag_loop.mp3',
    inputs: [
      'A_lib/01_车辆/车门与部件/Clock-Tic__w954102999.wav',
      'A_lib/01_车辆/车门与部件/Clock-Toc__w372782104.wav',
      'A_lib/01_车辆/车门与部件/Handbrake-Click__w790404687.wav',
    ],
    // Tile crisp 52ms real mechanical clicks into a seamless 0.94s ~19-click/sec drag ratchet loop
    complex:
      '[0:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=mono,atrim=0.005:0.057,asetpts=PTS-STARTPTS,highpass=f=1200,afade=t=out:st=0.034:d=0.018,asplit=6[a1][a2][a3][a4][a5][a6];' +
      '[1:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=mono,atrim=0.005:0.057,asetpts=PTS-STARTPTS,highpass=f=1100,afade=t=out:st=0.034:d=0.018,asplit=6[b1][b2][b3][b4][b5][b6];' +
      '[2:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=mono,atrim=0.005:0.057,asetpts=PTS-STARTPTS,highpass=f=1400,volume=0.85,afade=t=out:st=0.034:d=0.018,asplit=6[c1][c2][c3][c4][c5][c6];' +
      '[a1][b1][c1][b2][a2][c2][b3][a3][c3][a4][b4][c4][b5][a5][c5][b6][a6][c6]concat=n=18:v=0:a=1,loudnorm=I=-16:TP=-1.5:LRA=7[out]',
  },

  // ---- Seamless continuous loop 3: real stressed fiberglass/wood rod creak under heavy tension ----
  {
    cue: 'fish_tension_loop',
    dst: 'sfx/fish_tension_loop.mp3',
    inputs: [
      'A_lib/04_环境/天气与环境/storm_oneshots_wood_stress_01__w647154391.wav',
      'A_lib/01_车辆/车门与部件/item_pickup_wood_big_creaky_01__w560006254.wav',
    ],
    complex:
      '[0:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=mono,atrim=0.20:2.75,asetpts=PTS-STARTPTS,highpass=f=180,lowpass=f=3600[w1];' +
      '[1:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=mono,atrim=0.05:0.60,asetpts=PTS-STARTPTS,adelay=650,volume=0.75[w2];' +
      '[w1][w2]amix=inputs=2:duration=first:normalize=0,asplit=2[s1][s2];' +
      '[s1]atrim=0:2.20,asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.25[body];' +
      '[s2]atrim=2.20:2.45,asetpts=PTS-STARTPTS,afade=t=out:st=0:d=0.25[tail];' +
      '[body][tail]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-18:TP=-1.5:LRA=9[out]',
  },
];

async function main() {
  if (!FFMPEG) throw new Error(`ffmpeg not found in ${FFMPEG_CANDIDATES.join(', ')}`);
  if (!fs.existsSync(SRC)) throw new Error(`audio archive not found: ${SRC}`);
  if (!fs.existsSync(CUES_JSON)) throw new Error(`existing __cues.json not found: ${CUES_JSON}`);

  const table = JSON.parse(fs.readFileSync(CUES_JSON, 'utf8'));
  table.cues ??= {};
  table.loud ??= {};

  // Clear only fish_* entries before rebuilding them cleanly
  for (const k of Object.keys(table.cues)) {
    if (k.startsWith('fish_')) delete table.cues[k];
  }

  console.log(`Packing ${RECIPES.length} 3A real-recorded fishing audio files using ${path.basename(FFMPEG)}...`);
  for (const r of RECIPES) {
    const dstAbs = path.join(OUT_DIR, r.dst);
    fs.mkdirSync(path.dirname(dstAbs), { recursive: true });
    const args = [];
    for (const rel of r.inputs) {
      args.push('-i', srcFile(rel));
    }
    args.push('-vn');
    if (r.complex) {
      args.push('-filter_complex', r.complex, '-map', '[out]');
    } else if (r.af) {
      args.push('-af', r.af);
    }
    args.push(
      '-ac',
      r.stereo ? '2' : '1',
      '-ar',
      '48000',
      '-c:a',
      'libmp3lame',
      '-b:a',
      r.stereo ? '160k' : '128k',
      dstAbs,
    );
    await runFfmpeg(args);
    const m = await measureMp3(dstAbs);
    table.cues[r.cue] ??= [];
    table.cues[r.cue].push({ file: r.dst, dur: m.dur });
    table.loud[r.dst] = { rms: m.rms, max: m.max, dur: m.dur };
    const kb = (fs.statSync(dstAbs).size / 1024).toFixed(1);
    console.log(`  [OK] ${r.cue.padEnd(20)} -> ${r.dst.padEnd(34)} ${m.dur.toFixed(2)}s  ${kb} KB  rms=${m.rms}`);
  }

  fs.writeFileSync(CUES_JSON, JSON.stringify(table));
  const fishCues = Object.keys(table.cues).filter((k) => k.startsWith('fish_')).length;
  console.log(`\nMerged ${fishCues} fish_* cue groups (${RECIPES.length} MP3 files) into ${CUES_JSON}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
