/**
 * Full AAA player settings (Display & Graphics, 5-Bus Audio, Controls & Gameplay),
 * persisted in localStorage['modcar.settings'] with full backward compatibility.
 */
import type { Quality } from '../render/core';
import type { SpeedUnit, TempUnit } from '../../core/modcar/units';

export type QualityPreset = 'low' | 'med' | 'high' | 'ultra';
export type FpsCap = 0 | 30 | 60 | 90 | 120 | 144 | 240;
export type ShadowQuality = 'off' | 'low' | 'med' | 'high';
export type PaintStyle = 0 | 1 | 2;
export type GrassDensity = 0 | 1 | 2 | 3;
export type ViewDistance = 0.6 | 0.85 | 1.0 | 1.25;
export type CloudQuality = 'low' | 'med' | 'high';
export type Lang = 'zh' | 'en';
export type GlyphMode = 'kbm' | 'pad';
export type HoldToggle = 'toggle' | 'hold';
export type ReticleStyle = 'dot' | 'cross' | 'off';

export interface Settings {
  // Display & Graphics
  quality: QualityPreset;
  renderScale: number;
  fpsCap: FpsCap;
  shadowQuality: ShadowQuality;
  smaa: boolean;
  paintStyle: PaintStyle;
  inkStrength: number;
  bloom: boolean;
  grassDensity: GrassDensity;
  viewDistance: ViewDistance;
  cloudQuality: CloudQuality;
  waterMirror: boolean;
  fov: number;
  brightness: number;

  // Audio (5 real Web Audio buses)
  volume: number;
  volVehicle: number;
  volSfx: number;
  volAmbience: number;
  volMusic: number;
  muted: boolean;
  muteOnBlur: boolean;

  // Controls & Gameplay
  lang: Lang;
  glyphMode: GlyphMode;
  look: number;
  lookDrive: number;
  invertY: boolean;
  shake: number;
  sprintMode: HoldToggle;
  crouchMode: HoldToggle;
  speedUnit: SpeedUnit;
  tempUnit: TempUnit;
  reticleStyle: ReticleStyle;
  hudScale: number;
  steerSens: number;
  rumble: number;

  /** first-visit GPU benchmark completed */
  tried?: boolean;
}

type GraphicsFields = Pick<
  Settings,
  'renderScale' | 'shadowQuality' | 'smaa' | 'paintStyle' | 'bloom' | 'grassDensity' | 'viewDistance' | 'cloudQuality' | 'waterMirror'
>;

export const GRAPHICS_PRESETS: Record<QualityPreset, GraphicsFields> = {
  low: {
    renderScale: 0.75,
    shadowQuality: 'off',
    smaa: false,
    paintStyle: 0,
    bloom: false,
    grassDensity: 0,
    viewDistance: 0.6,
    cloudQuality: 'low',
    waterMirror: false,
  },
  med: {
    renderScale: 0.9,
    shadowQuality: 'med',
    smaa: true,
    paintStyle: 1,
    bloom: true,
    grassDensity: 2,
    viewDistance: 0.85,
    cloudQuality: 'med',
    waterMirror: true,
  },
  high: {
    renderScale: 1.0,
    shadowQuality: 'high',
    smaa: true,
    paintStyle: 2,
    bloom: true,
    grassDensity: 3,
    viewDistance: 1.0,
    cloudQuality: 'high',
    waterMirror: true,
  },
  ultra: {
    renderScale: 1.25,
    shadowQuality: 'high',
    smaa: true,
    paintStyle: 2,
    bloom: true,
    grassDensity: 3,
    viewDistance: 1.25,
    cloudQuality: 'high',
    waterMirror: true,
  },
};

export const DEFAULT_SETTINGS: Settings = {
  quality: 'high',
  ...GRAPHICS_PRESETS.high,
  fpsCap: 0,
  inkStrength: 1.0,
  fov: 0,
  brightness: 1.0,

  volume: 0.8,
  volVehicle: 1.0,
  volSfx: 1.0,
  volAmbience: 1.0,
  volMusic: 0.85,
  muted: false,
  muteOnBlur: true,

  lang: 'zh',
  glyphMode: 'kbm',
  look: 1.0,
  lookDrive: 1.0,
  invertY: false,
  shake: 1.0,
  sprintMode: 'toggle',
  crouchMode: 'toggle',
  speedUnit: 'kmh',
  tempUnit: 'c',
  reticleStyle: 'dot',
  hudScale: 1.0,
  steerSens: 1.0,
  rumble: 1.0,
};

const KEY = 'modcar.settings';
const FPS_CAPS: readonly FpsCap[] = [0, 30, 60, 90, 120, 144, 240];
const VIEW_DISTS: readonly ViewDistance[] = [0.6, 0.85, 1.0, 1.25];

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const num = (v: unknown, def: number, lo: number, hi: number): number => {
  if (v === undefined || v === null || v === '') return def;
  const n = Number(v);
  return Number.isFinite(n) ? clamp(n, lo, hi) : def;
};

/** Map 4-tier quality preset to RenderCore's 3-tier initialization quality. */
export function renderQualityOf(q: QualityPreset): Quality {
  return q === 'low' || q === 'med' ? q : 'high';
}

export function applyPreset(st: Settings, preset: QualityPreset): Settings {
  return {
    ...st,
    quality: preset,
    ...GRAPHICS_PRESETS[preset],
  };
}

export function detectPreset(st: Settings): QualityPreset | 'custom' {
  for (const name of ['low', 'med', 'high', 'ultra'] as const) {
    const p = GRAPHICS_PRESETS[name];
    if (
      Math.abs(st.renderScale - p.renderScale) < 0.01 &&
      st.shadowQuality === p.shadowQuality &&
      st.smaa === p.smaa &&
      st.paintStyle === p.paintStyle &&
      st.bloom === p.bloom &&
      st.grassDensity === p.grassDensity &&
      Math.abs(st.viewDistance - p.viewDistance) < 0.01 &&
      st.cloudQuality === p.cloudQuality &&
      st.waterMirror === p.waterMirror
    ) {
      return name;
    }
  }
  return 'custom';
}

export function cleanSettings(raw?: Partial<Settings> | null): Settings {
  const r = raw ?? {};
  const q: QualityPreset = r.quality === 'low' || r.quality === 'med' || r.quality === 'high' || r.quality === 'ultra' ? r.quality : 'high';
  // If migrating from an older save lacking fine graphics fields, inherit them from the saved preset.
  const baseG = GRAPHICS_PRESETS[q];
  const fpsRaw = Number(r.fpsCap);
  const fpsCap: FpsCap = (FPS_CAPS as readonly number[]).includes(fpsRaw) ? (fpsRaw as FpsCap) : 0;
  const shRaw = r.shadowQuality;
  const shadowQuality: ShadowQuality =
    shRaw === 'off' || shRaw === 'low' || shRaw === 'med' || shRaw === 'high' ? shRaw : baseG.shadowQuality;
  const paintRaw = Number(r.paintStyle);
  const paintStyle: PaintStyle = paintRaw === 0 || paintRaw === 1 || paintRaw === 2 ? paintRaw : baseG.paintStyle;
  const grassRaw = Number(r.grassDensity);
  const grassDensity: GrassDensity =
    grassRaw === 0 || grassRaw === 1 || grassRaw === 2 || grassRaw === 3 ? grassRaw : baseG.grassDensity;
  const vdRaw = Number(r.viewDistance);
  const viewDistance: ViewDistance =
    (VIEW_DISTS as readonly number[]).includes(vdRaw) ? (vdRaw as ViewDistance) : baseG.viewDistance;
  const clRaw = r.cloudQuality;
  const cloudQuality: CloudQuality = clRaw === 'low' || clRaw === 'med' || clRaw === 'high' ? clRaw : baseG.cloudQuality;
  const retRaw = r.reticleStyle;
  const reticleStyle: ReticleStyle = retRaw === 'dot' || retRaw === 'cross' || retRaw === 'off' ? retRaw : 'dot';

  return {
    quality: q,
    renderScale: Math.round(num(r.renderScale, baseG.renderScale, 0.5, 1.5) * 20) / 20,
    fpsCap,
    shadowQuality,
    smaa: r.smaa === undefined ? baseG.smaa : !!r.smaa,
    paintStyle,
    inkStrength: Math.round(num(r.inkStrength, DEFAULT_SETTINGS.inkStrength, 0, 1.5) * 20) / 20,
    bloom: r.bloom === undefined ? baseG.bloom : !!r.bloom,
    grassDensity,
    viewDistance,
    cloudQuality,
    waterMirror: r.waterMirror === undefined ? baseG.waterMirror : !!r.waterMirror,
    fov: Math.round(num(r.fov, DEFAULT_SETTINGS.fov, -10, 20)),
    brightness: Math.round(num(r.brightness, DEFAULT_SETTINGS.brightness, 0.75, 1.25) * 20) / 20,

    volume: num(r.volume, DEFAULT_SETTINGS.volume, 0, 1),
    volVehicle: num(r.volVehicle, DEFAULT_SETTINGS.volVehicle, 0, 1),
    volSfx: num(r.volSfx, DEFAULT_SETTINGS.volSfx, 0, 1),
    volAmbience: num(r.volAmbience, DEFAULT_SETTINGS.volAmbience, 0, 1),
    volMusic: num(r.volMusic, DEFAULT_SETTINGS.volMusic, 0, 1),
    muted: !!r.muted,
    muteOnBlur: r.muteOnBlur === undefined ? DEFAULT_SETTINGS.muteOnBlur : !!r.muteOnBlur,

    lang: r.lang === 'en' ? 'en' : 'zh',
    glyphMode: r.glyphMode === 'pad' ? 'pad' : 'kbm',
    look: Math.round(num(r.look, DEFAULT_SETTINGS.look, 0.4, 2.5) * 20) / 20,
    lookDrive: Math.round(num(r.lookDrive, DEFAULT_SETTINGS.lookDrive, 0.4, 1.5) * 20) / 20,
    invertY: !!r.invertY,
    shake: Math.round(num(r.shake, DEFAULT_SETTINGS.shake, 0, 1.5) * 20) / 20,
    sprintMode: r.sprintMode === 'hold' ? 'hold' : 'toggle',
    crouchMode: r.crouchMode === 'hold' ? 'hold' : 'toggle',
    speedUnit: r.speedUnit === 'mph' ? 'mph' : 'kmh',
    tempUnit: r.tempUnit === 'f' ? 'f' : 'c',
    reticleStyle,
    hudScale: Math.round(num(r.hudScale, DEFAULT_SETTINGS.hudScale, 0.8, 1.25) * 20) / 20,
    steerSens: Math.round(num(r.steerSens, DEFAULT_SETTINGS.steerSens, 0.6, 1.5) * 20) / 20,
    rumble: Math.round(num(r.rumble, DEFAULT_SETTINGS.rumble, 0, 1.5) * 20) / 20,
    tried: !!r.tried,
  };
}

/**
 * Dynamic VRAM usage estimate in GB based on active framebuffer resolution, MSAA/HDR targets,
 * shadow cascade resolution, SMAA, bloom pyramid, volumetric cloud cube, mirror target, and world density.
 */
export function estimateVramGb(
  st: Settings,
  cssW = typeof window !== 'undefined' ? window.innerWidth : 1920,
  cssH = typeof window !== 'undefined' ? window.innerHeight : 1080,
  dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1,
): number {
  const px = Math.max(640, cssW) * Math.max(360, cssH) * dpr * dpr * st.renderScale * st.renderScale;
  const mbPerByte = 1 / (1024 * 1024);
  // Base models, textures, character rig, vehicle GLBs & terrain atlases (~420 MB)
  let mb = 420;
  // Main HDR HalfFloat RGBA (8B) + MSAA (4x) + Float32 Depth (4B) + backbuffer (4B)
  mb += px * (8 * 4 + 4 + 4) * mbPerByte;
  // Bloom pyramid (5 levels down + up HalfFloat RGBA)
  if (st.bloom) mb += px * 0.67 * 8 * mbPerByte;
  // SMAA targets (rtFinal + edges + blend + lookup textures)
  if (st.smaa) mb += px * 12 * mbPerByte + 18;
  // Shadow cascades (2 × size² × 4B depth + colour/bounds)
  const shSize = st.shadowQuality === 'high' ? 2048 : st.shadowQuality === 'med' ? 1024 : st.shadowQuality === 'low' ? 512 : 0;
  if (shSize > 0) mb += 2 * shSize * shSize * 8 * mbPerByte;
  // Volumetric cloud cubemap (6 faces × size² × 8B) + 3D billow LUT
  const clSize = st.cloudQuality === 'high' ? 1024 : st.cloudQuality === 'med' ? 512 : 384;
  mb += 6 * clSize * clSize * 8 * mbPerByte + 12;
  // Water planar mirror (half-res HalfFloat RGBA + depth)
  if (st.waterMirror) mb += px * 0.25 * 12 * mbPerByte;
  // World streaming buffers (terrain, crowns, flora, sites) & meadow grass buffers
  mb += 140 * st.viewDistance * st.viewDistance;
  mb += st.grassDensity * 38;
  return Math.round((mb / 1024) * 100) / 100;
}

export function loadSettings(): Settings {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
    if (raw) return cleanSettings(JSON.parse(raw) as Partial<Settings>);
  } catch {
    // broken storage entry: use defaults
  }
  return { ...DEFAULT_SETTINGS };
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable: session only */
  }
}
