// Automated Evidence Vault Packer:
// - Cuts [-15s, +5s] 20s MP4 clips via local ffmpeg.exe
// - Annotates PNG screenshots with red highlight boxes, center crosshair ring, and telemetry banner via pngjs
// - Writes standardized evidence/EV-<id>/ bundles (clip.mp4, frame_raw.png, frame_annotated.png, telemetry_window.json, repro_save.json, meta.json)

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { PNG } from 'pngjs';

export const FFMPEG_PATH = process.env.FFMPEG_PATH || 'D:/modcar-scratch/showreel/bin/ffmpeg.exe';

// Compact 5x7 ASCII bitmap font (uppercase + digits + basic symbols) for crisp zero-dep banner rendering
const FONT_5X7 = {
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['01110', '10000', '11110', '10001', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  'A': ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  'B': ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  'C': ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  'D': ['11100', '10010', '10001', '10001', '10001', '10010', '11100'],
  'E': ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  'F': ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  'G': ['01110', '10001', '10000', '10111', '10001', '10001', '01110'],
  'H': ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  'I': ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  'J': ['00111', '00010', '00010', '00010', '10010', '10010', '01100'],
  'K': ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  'L': ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  'M': ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  'N': ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  'O': ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  'P': ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  'Q': ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  'R': ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  'S': ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  'T': ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  'U': ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  'V': ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  'W': ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  'X': ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  'Y': ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  'Z': ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  '_': ['00000', '00000', '00000', '00000', '00000', '00000', '11111'],
  ':': ['00000', '00100', '00100', '00000', '00100', '00100', '00000'],
  '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
  '|': ['00100', '00100', '00100', '00100', '00100', '00100', '00100'],
  '=': ['00000', '00000', '11111', '00000', '11111', '00000', '00000'],
  '/': ['00001', '00010', '00100', '00100', '01000', '10000', '00000'],
  '(': ['00010', '00100', '01000', '01000', '01000', '00100', '00010'],
  ')': ['01000', '00100', '00010', '00010', '00010', '00100', '01000'],
  '[': ['01110', '01000', '01000', '01000', '01000', '01000', '01110'],
  ']': ['01110', '00010', '00010', '00010', '00010', '00010', '01110'],
  '+': ['00000', '00100', '00100', '11111', '00100', '00100', '00000'],
  '%': ['11001', '11010', '00100', '00100', '01011', '10011', '00000'],
  ',': ['00000', '00000', '00000', '00000', '00100', '00100', '01000'],
  '>': ['10000', '01000', '00100', '00010', '00100', '01000', '10000'],
  '<': ['00001', '00010', '00100', '01000', '00100', '00010', '00001'],
  '&': ['01100', '10010', '10100', '01000', '10101', '10010', '01101'],
  '!': ['00100', '00100', '00100', '00100', '00100', '00000', '00100'],
  '?': ['01110', '10001', '00001', '00110', '00100', '00000', '00100'],
  '*': ['00000', '00100', '10101', '01110', '10101', '00100', '00000'],
  '#': ['01010', '11111', '01010', '01010', '11111', '01010', '00000'],
  ';': ['00000', '00100', '00100', '00000', '00100', '00100', '01000'],
  "'": ['00100', '00100', '00000', '00000', '00000', '00000', '00000'],
};

function blendPixel(png, x, y, r, g, b, alpha = 1) {
  x = Math.round(x);
  y = Math.round(y);
  if (x < 0 || y < 0 || x >= png.width || y >= png.height) return;
  const idx = (png.width * y + x) << 2;
  if (alpha >= 0.999) {
    png.data[idx] = r;
    png.data[idx + 1] = g;
    png.data[idx + 2] = b;
    png.data[idx + 3] = 255;
  } else {
    const inv = 1 - alpha;
    png.data[idx] = Math.round(png.data[idx] * inv + r * alpha);
    png.data[idx + 1] = Math.round(png.data[idx + 1] * inv + g * alpha);
    png.data[idx + 2] = Math.round(png.data[idx + 2] * inv + b * alpha);
    png.data[idx + 3] = 255;
  }
}

function fillRect(png, x, y, w, h, r, g, b, alpha = 1) {
  const x0 = Math.max(0, Math.round(x));
  const y0 = Math.max(0, Math.round(y));
  const x1 = Math.min(png.width, Math.round(x + w));
  const y1 = Math.min(png.height, Math.round(y + h));
  for (let py = y0; py < y1; py++) {
    for (let px = x0; px < x1; px++) {
      blendPixel(png, px, py, r, g, b, alpha);
    }
  }
}

function strokeRect(png, x, y, w, h, thickness, r, g, b, alpha = 1) {
  fillRect(png, x, y, w, thickness, r, g, b, alpha);
  fillRect(png, x, y + h - thickness, w, thickness, r, g, b, alpha);
  fillRect(png, x, y, thickness, h, r, g, b, alpha);
  fillRect(png, x + w - thickness, y, thickness, h, r, g, b, alpha);
}

function drawCircle(png, cx, cy, radius, thickness, r, g, b, alpha = 0.9) {
  const rMin = (radius - thickness / 2) ** 2;
  const rMax = (radius + thickness / 2) ** 2;
  const x0 = Math.max(0, Math.floor(cx - radius - thickness));
  const x1 = Math.min(png.width - 1, Math.ceil(cx + radius + thickness));
  const y0 = Math.max(0, Math.floor(cy - radius - thickness));
  const y1 = Math.min(png.height - 1, Math.ceil(cy + radius + thickness));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const d2 = (x - cx) ** 2 + (y - cy) ** 2;
      if (d2 >= rMin && d2 <= rMax) {
        blendPixel(png, x, y, r, g, b, alpha);
      }
    }
  }
}

function drawText(png, text, x, y, scale = 2, r = 255, g = 255, b = 255) {
  const up = String(text || '').toUpperCase();
  let curX = Math.round(x);
  for (const ch of up) {
    const glyph = FONT_5X7[ch] || FONT_5X7[' '];
    for (let row = 0; row < 7; row++) {
      const bits = glyph[row];
      for (let col = 0; col < 5; col++) {
        if (bits[col] === '1') {
          fillRect(png, curX + col * scale, y + row * scale, scale, scale, r, g, b, 1);
        }
      }
    }
    curX += 6 * scale;
  }
}

/**
 * Generates frame_annotated.png from frame_raw.png.
 * boxes: Array of { x, y, w, h, label?, color? } in pixels OR normalized [0..1] if normalized: true.
 */
export function annotateScreenshot(rawPngPath, outPngPath, {
  bannerLine1 = 'HPMA QA EVIDENCE',
  bannerLine2 = '',
  boxes = [],
  drawCrosshair = true,
  severity = 'P2',
} = {}) {
  const buf = fs.readFileSync(rawPngPath);
  const png = PNG.sync.read(buf);

  // Severity accent color
  const accent = severity === 'P0' ? [239, 68, 68]
    : severity === 'P1' ? [249, 115, 22]
    : severity === 'P2' ? [234, 179, 8]
    : [56, 189, 248];

  // Top telemetry strip
  const bannerH = bannerLine2 ? 50 : 28;
  fillRect(png, 0, 0, png.width, bannerH, 16, 20, 28, 0.84);
  fillRect(png, 0, bannerH - 3, png.width, 3, accent[0], accent[1], accent[2], 0.95);
  drawText(png, bannerLine1, 12, 7, 2, 255, 255, 255);
  if (bannerLine2) {
    drawText(png, bannerLine2, 12, 27, 2, 210, 228, 255);
  }

  // Center crosshair ring (highlights FPS aim point)
  if (drawCrosshair) {
    const cx = Math.round(png.width / 2);
    const cy = Math.round(png.height / 2);
    drawCircle(png, cx, cy, 18, 2, 0, 229, 255, 0.82);
    fillRect(png, cx - 24, cy - 1, 8, 2, 0, 229, 255, 0.85);
    fillRect(png, cx + 16, cy - 1, 8, 2, 0, 229, 255, 0.85);
    fillRect(png, cx - 1, cy - 24, 2, 8, 0, 229, 255, 0.85);
    fillRect(png, cx - 1, cy + 16, 2, 8, 0, 229, 255, 0.85);
  }

  // Highlight boxes
  for (const box of boxes) {
    const bx = box.normalized ? Math.round(box.x * png.width) : Math.round(box.x);
    const by = box.normalized ? Math.round(box.y * png.height) : Math.round(box.y);
    const bw = box.normalized ? Math.round(box.w * png.width) : Math.round(box.w);
    const bh = box.normalized ? Math.round(box.h * png.height) : Math.round(box.h);
    const col = box.color || [255, 56, 56];
    strokeRect(png, bx, by, bw, bh, 3, col[0], col[1], col[2], 0.95);
    if (box.label) {
      const labelW = Math.min(png.width - 8, box.label.length * 12 + 12);
      const lx = Math.max(4, Math.min(bx, png.width - labelW - 4));
      const ly = Math.max(bannerH + 2, by - 22);
      fillRect(png, lx, ly, labelW, 20, col[0], col[1], col[2], 0.9);
      drawText(png, box.label, lx + 5, ly + 3, 2, 255, 255, 255);
    }
  }

  fs.mkdirSync(path.dirname(outPngPath), { recursive: true });
  fs.writeFileSync(outPngPath, PNG.sync.write(png));
  return outPngPath;
}

/**
 * Slices [tSec - preSec, tSec + postSec] from source webm/mp4 into H.264 MP4 using local ffmpeg.exe.
 */
export function sliceEvidenceVideo(sourceVideoPath, outMp4Path, tSec, { preSec = 15, postSec = 5 } = {}) {
  if (!sourceVideoPath || !fs.existsSync(sourceVideoPath)) {
    return { ok: false, reason: 'source_video_missing' };
  }
  if (!fs.existsSync(FFMPEG_PATH)) {
    return { ok: false, reason: `ffmpeg_missing:${FFMPEG_PATH}` };
  }
  const startSec = Math.max(0, Number(tSec || 0) - preSec);
  const durationSec = Math.max(2, (Number(tSec || 0) - startSec) + postSec);
  fs.mkdirSync(path.dirname(outMp4Path), { recursive: true });

  const args = [
    '-y',
    '-ss', startSec.toFixed(2),
    '-i', sourceVideoPath,
    '-t', durationSec.toFixed(2),
    '-c:v', 'libx264',
    '-preset', 'fast',
    '-crf', '23',
    '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart',
    '-an',
    outMp4Path,
  ];
  const res = spawnSync(FFMPEG_PATH, args, { encoding: 'utf8', timeout: 60_000 });
  if (res.status !== 0 || !fs.existsSync(outMp4Path) || fs.statSync(outMp4Path).size < 1024) {
    return {
      ok: false,
      reason: `ffmpeg_exit_${res.status}`,
      stderr: (res.stderr || '').slice(-400),
    };
  }
  return {
    ok: true,
    outMp4Path,
    startSec: Number(startSec.toFixed(2)),
    durationSec: Number(durationSec.toFixed(2)),
    bytes: fs.statSync(outMp4Path).size,
  };
}

/**
 * Finalizes all pending evidence entries belonging to an episode once its .webm video is flushed.
 */
export function finalizeEpisodeEvidence(evidenceDir, episodeVideoPath, { persona = null, episodeId = null } = {}) {
  if (!fs.existsSync(evidenceDir)) return [];
  const baseName = path.basename(episodeVideoPath);
  const results = [];
  for (const name of fs.readdirSync(evidenceDir)) {
    const dir = path.join(evidenceDir, name);
    const metaPath = path.join(dir, 'meta.json');
    if (!fs.existsSync(metaPath)) continue;
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    const exactMatch = (persona && episodeId)
      ? (meta.persona === persona && meta.episodeId === episodeId)
      : (meta.persona && meta.episodeId && baseName === `${meta.persona}_${meta.episodeId}.webm`);
    if (meta.episodeVideoPending && exactMatch) {
      const mp4Path = path.join(dir, 'clip.mp4');
      const sliceRes = sliceEvidenceVideo(episodeVideoPath, mp4Path, meta.tVideoSec ?? meta.tElapsedSec ?? 0);
      meta.episodeVideoPending = false;
      meta.clipOk = sliceRes.ok;
      meta.clipPath = sliceRes.ok ? mp4Path : null;
      meta.clipInfo = sliceRes;
      fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2), 'utf8');
      results.push({ id: meta.id, ...sliceRes });
    }
  }
  return results;
}
