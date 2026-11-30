/**
 * AAA 4-Tab Settings Panel (Phase 2 & 5):
 *  - Tabs: Display & Graphics | Audio (5-Bus) | Controls & Gameplay | Keybinds
 *  - Q / E tab switching (disabled while recording a keybind)
 *  - Real-time VRAM estimator bar (`estimateVramGb`) in top-right header
 *  - Instant live preview of every setting without page reload
 *  - Dirty state tracking (`✓ 应用设置` -> `● 应用设置`), Restore Defaults, and
 *    3-choice unsaved-changes confirmation modal (`取消` / `放弃更改` / `保存并返回`)
 */
import type { SpeedUnit, TempUnit } from '../../core/modcar/units';
import { getActiveKeybinds } from '../keybinds';
import { dict } from './i18n';
import { MenuKeys } from './menuKeys';
import {
  applyPreset,
  DEFAULT_SETTINGS,
  detectPreset,
  estimateVramGb,
  type CloudQuality,
  type FpsCap,
  type GlyphMode,
  type GrassDensity,
  type HoldToggle,
  type Lang,
  type PaintStyle,
  type QualityPreset,
  type ReticleStyle,
  type Settings,
  type ShadowQuality,
  type ViewDistance,
} from './settings';

export type SettingsTab = 'display' | 'audio' | 'controls' | 'keys';

const TABS: readonly SettingsTab[] = ['display', 'audio', 'controls', 'keys'];

export interface SettingsPanelHost {
  settings(): Settings;
  /** Apply settings live to the engine without persisting yet (preview). */
  previewSettings(s: Settings): void;
  /** Apply and persist settings to localStorage. */
  commitSettings(s: Settings): void;
  playTestChime?(): void;
  isFullscreen?(): boolean;
  toggleFullscreen?(): void;
  assists(): { label: string; on: boolean }[];
  toggleAssist(i: number): void;
  onClose(): void;
  onCancelModal?(): void;
  onRedraw(): void;
}

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

function sameSettings(a: Settings, b: Settings): boolean {
  const keys = Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[];
  for (const k of keys) {
    if (a[k] !== b[k]) return false;
  }
  return true;
}

export class MenuSettings {
  tab: SettingsTab = 'display';
  draft: Settings;
  private saved: Settings;
  confirmModal = false;
  private hoverTip = '';
  readonly keys: MenuKeys;

  constructor(private readonly host: SettingsPanelHost) {
    const cur = host.settings();
    this.saved = { ...cur };
    this.draft = { ...cur };
    this.keys = new MenuKeys(() => host.onRedraw(), getActiveKeybinds());
  }

  get isDirty(): boolean {
    return !sameSettings(this.draft, this.saved);
  }

  get isListeningKey(): boolean {
    return this.tab === 'keys' && this.keys.isListening;
  }

  open(initialTab: SettingsTab = 'display'): void {
    const cur = this.host.settings();
    this.saved = { ...cur };
    this.draft = { ...cur };
    this.tab = initialTab;
    this.confirmModal = false;
    this.hoverTip = '';
    this.keys.cancel();
    this.keys.clearToast();
  }

  /** Attempt to leave Settings; prompts confirmation modal if unsaved changes exist. */
  requestClose(): void {
    if (this.keys.isListening) {
      this.keys.cancel();
      return;
    }
    if (this.confirmModal) {
      this.confirmModal = false;
      this.host.onCancelModal?.();
      this.host.onRedraw();
      return;
    }
    if (this.isDirty) {
      this.confirmModal = true;
      this.host.onRedraw();
      return;
    }
    this.host.onClose();
  }

  private applyDraft(next: Settings, redraw = true): void {
    this.draft = next;
    this.host.previewSettings(this.draft);
    if (redraw) this.host.onRedraw();
  }

  private commit(): void {
    this.saved = { ...this.draft };
    this.confirmModal = false;
    this.host.commitSettings(this.draft);
    this.host.onRedraw();
  }

  private discardAndClose(): void {
    this.draft = { ...this.saved };
    this.confirmModal = false;
    this.host.previewSettings(this.saved);
    this.host.onClose();
  }

  private restoreDefaults(): void {
    if (this.tab === 'keys') {
      this.keys.resetAll(this.draft.lang);
      return;
    }
    // Preserve `tried` and `lang`? Restoring true engine defaults while keeping `tried`
    const next: Settings = { ...DEFAULT_SETTINGS, tried: this.draft.tried };
    this.applyDraft(next, true);
  }

  cycleTab(dir: -1 | 1): void {
    if (this.keys.isListening || this.confirmModal) return;
    const i = TABS.indexOf(this.tab);
    this.tab = TABS[(i + dir + TABS.length) % TABS.length];
    this.hoverTip = '';
    this.host.onRedraw();
  }

  renderHtml(): string {
    const s = this.draft;
    const d = dict(s.lang);
    const vram = estimateVramGb(s);
    const vramPct = Math.min(100, Math.round((vram / 3.2) * 100));
    const vramTone = vram >= 2.2 ? 'high' : vram >= 1.4 ? 'mid' : 'low';
    const dirty = this.isDirty;

    const tabLabels: Record<SettingsTab, string> = {
      display: d.tabDisplay,
      audio: d.tabAudio,
      controls: d.tabControls,
      keys: d.tabKeys,
    };

    const tabsHtml = TABS.map(
      (t) =>
        `<button type="button" class="st-tab${t === this.tab ? ' on' : ''}" data-st-tab="${t}">${esc(tabLabels[t])}</button>`,
    ).join('');

    const prevTabGlyph = s.glyphMode === 'pad' ? 'LB' : 'Q';
    const nextTabGlyph = s.glyphMode === 'pad' ? 'RB' : 'E';
    const header =
      `<div class="st-hd">` +
      `<div class="st-tabs"><span class="st-qhint">${prevTabGlyph}</span>${tabsHtml}<span class="st-qhint">${nextTabGlyph}</span></div>` +
      `<div class="st-vram" title="${esc(d.vramLabel)}">` +
      `<span class="st-vram-l">${esc(d.vramLabel)} <b data-vram-val>${vram.toFixed(2)} GB</b></span>` +
      `<span class="st-vram-bar"><i class="${vramTone}" data-vram-bar style="width:${vramPct}%"></i></span>` +
      `</div></div>`;

    let body = '';
    if (this.tab === 'display') body = this.renderDisplay(s);
    else if (this.tab === 'audio') body = this.renderAudio(s);
    else if (this.tab === 'controls') body = this.renderControls(s);
    else body = this.keys.renderHtml(s.lang, false);

    const footer =
      `<div class="st-ft">` +
      `<div class="st-tip" data-st-tip>${esc(this.hoverTip)}</div>` +
      `<div class="st-acts">` +
      `<button type="button" class="mc-pill ghost" data-st-act="defaults">${esc(d.restoreDefaults)}</button>` +
      `<button type="button" class="mc-pill primary${dirty ? ' dirty' : ''}" data-st-act="apply">${esc(dirty ? d.applySettingsDirty : d.applySettings)}</button>` +
      `<button type="button" class="mc-pill" data-st-act="back">${esc(d.back)}</button>` +
      `</div></div>`;

    const modal = this.confirmModal
      ? `<div class="st-modal-bg"><div class="st-modal mc-frame"><h4>${esc(d.unsavedTitle)}</h4><div class="st-modal-acts">` +
        `<button type="button" class="mc-pill ghost" data-st-modal="cancel">${esc(d.cancel)}</button>` +
        `<button type="button" class="mc-pill warn" data-st-modal="discard">${esc(d.unsavedDiscard)}</button>` +
        `<button type="button" class="mc-pill primary" data-st-modal="save">${esc(d.unsavedSave)}</button>` +
        `</div></div></div>`
      : '';

    return `<div class="mc-settings mc-frame">${header}<div class="st-body">${body}</div>${footer}${modal}</div>`;
  }

  private seg(field: string, opts: [string, string][], cur: string, tip: string, compact = false): string {
    return (
      `<div class="st-seg${compact ? ' compact' : ''}" data-st-seg-group="${field}" data-tip="${esc(tip)}">` +
      opts
        .map(
          ([val, lbl]) =>
            `<button type="button" class="${val === cur ? 'on' : ''}" data-st-seg="${field}" data-st-val="${val}">${esc(lbl)}</button>`,
        )
        .join('') +
      `</div>`
    );
  }

  private toggle(field: string, on: boolean, tip: string): string {
    const d = dict(this.draft.lang);
    return `<button type="button" class="st-tog${on ? ' on' : ''}" data-st-tog="${field}" data-tip="${esc(tip)}">${esc(on ? d.on : d.off)}</button>`;
  }

  private range(field: string, min: number, max: number, step: number, val: number, text: string, tip: string): string {
    return (
      `<div class="st-rng" data-tip="${esc(tip)}">` +
      `<input type="range" min="${min}" max="${max}" step="${step}" value="${val}" data-st-range="${field}">` +
      `<span class="st-val">${esc(text)}</span></div>`
    );
  }

  private row(label: string, ctrl: string, tip: string): string {
    return `<div class="st-row" data-tip="${esc(tip)}"><label>${esc(label)}</label>${ctrl}</div>`;
  }

  private renderDisplay(s: Settings): string {
    const d = dict(s.lang);
    const presetNow = detectPreset(s);
    const presetOpts: [string, string][] = [
      ['low', d.presetLow],
      ['med', d.presetMed],
      ['high', d.presetHigh],
      ['ultra', d.presetUltra],
    ];
    if (presetNow === 'custom') presetOpts.push(['custom', d.presetCustom]);

    const fsRow = this.host.toggleFullscreen
      ? this.row(d.setFullscreen, this.toggle('fullscreen', !!this.host.isFullscreen?.(), d.setFullscreen), d.setFullscreen)
      : '';

    return (
      `<div class="st-cols"><div class="st-col">` +
      this.row(d.setPreset, this.seg('preset', presetOpts, presetNow, d.tipPreset), d.tipPreset) +
      this.row(d.setRenderScale, this.range('renderScale', 50, 150, 5, Math.round(s.renderScale * 100), `${Math.round(s.renderScale * 100)}%`, d.tipRenderScale), d.tipRenderScale) +
      this.row(
        d.setFpsCap,
        this.seg(
          'fpsCap',
          [['0', d.fpsUnlimited], ['30', '30'], ['60', '60'], ['90', '90'], ['120', '120'], ['144', '144'], ['240', '240']],
          String(s.fpsCap),
          d.tipFpsCap,
          true,
        ),
        d.tipFpsCap,
      ) +
      fsRow +
      this.row(
        d.setShadow,
        this.seg('shadowQuality', [['off', d.shadowOff], ['low', d.shadowLow], ['med', d.shadowMed], ['high', d.shadowHigh]], s.shadowQuality, d.tipShadow),
        d.tipShadow,
      ) +
      this.row(d.setSmaa, this.toggle('smaa', s.smaa, d.tipSmaa), d.tipSmaa) +
      this.row(
        d.setPaint,
        this.seg('paintStyle', [['0', d.paintOff], ['1', d.paintSoft], ['2', d.paintRich]], String(s.paintStyle), d.tipPaint),
        d.tipPaint,
      ) +
      this.row(d.setInk, this.range('inkStrength', 0, 150, 5, Math.round(s.inkStrength * 100), `${Math.round(s.inkStrength * 100)}%`, d.tipInk), d.tipInk) +
      `</div><div class="st-col">` +
      this.row(d.setBloom, this.toggle('bloom', s.bloom, d.tipBloom), d.tipBloom) +
      this.row(
        d.setGrass,
        this.seg('grassDensity', [['0', d.grassOff], ['1', d.grassLow], ['2', d.grassMed], ['3', d.grassHigh]], String(s.grassDensity), d.tipGrass),
        d.tipGrass,
      ) +
      this.row(
        d.setViewDist,
        this.seg('viewDistance', [['0.6', d.distNear], ['0.85', d.distMed], ['1', d.distFar], ['1.25', d.distMax]], String(s.viewDistance), d.tipViewDist),
        d.tipViewDist,
      ) +
      this.row(
        d.setClouds,
        this.seg('cloudQuality', [['low', d.presetLow], ['med', d.presetMed], ['high', d.presetHigh]], s.cloudQuality, d.tipClouds),
        d.tipClouds,
      ) +
      this.row(d.setMirror, this.toggle('waterMirror', s.waterMirror, d.tipMirror), d.tipMirror) +
      this.row(d.setFov, this.range('fov', -10, 20, 1, Math.round(s.fov), `${75 + Math.round(s.fov)}°`, d.tipFov), d.tipFov) +
      this.row(d.setBrightness, this.range('brightness', 75, 125, 5, Math.round(s.brightness * 100), `${Math.round(s.brightness * 100)}%`, d.tipBrightness), d.tipBrightness) +
      `</div></div>`
    );
  }

  private renderAudio(s: Settings): string {
    const d = dict(s.lang);
    return (
      `<div class="st-single">` +
      this.row(d.setMasterVol, this.range('volume', 0, 100, 1, Math.round(s.volume * 100), `${Math.round(s.volume * 100)}%`, d.tipMasterVol), d.tipMasterVol) +
      this.row(d.setVehicleVol, this.range('volVehicle', 0, 100, 1, Math.round(s.volVehicle * 100), `${Math.round(s.volVehicle * 100)}%`, d.tipVehicleVol), d.tipVehicleVol) +
      this.row(d.setSfxVol, this.range('volSfx', 0, 100, 1, Math.round(s.volSfx * 100), `${Math.round(s.volSfx * 100)}%`, d.tipSfxVol), d.tipSfxVol) +
      this.row(d.setAmbienceVol, this.range('volAmbience', 0, 100, 1, Math.round(s.volAmbience * 100), `${Math.round(s.volAmbience * 100)}%`, d.tipAmbienceVol), d.tipAmbienceVol) +
      this.row(d.setMusicVol, this.range('volMusic', 0, 100, 1, Math.round(s.volMusic * 100), `${Math.round(s.volMusic * 100)}%`, d.tipMusicVol), d.tipMusicVol) +
      this.row(d.setMuted, this.toggle('muted', s.muted, d.setMuted), d.setMuted) +
      this.row(d.setMuteBlur, this.toggle('muteOnBlur', s.muteOnBlur, d.tipMuteBlur), d.tipMuteBlur) +
      `<div class="st-chime-row"><button type="button" class="mc-pill" data-st-chime="1">${esc(d.testChime)}</button></div>` +
      `</div>`
    );
  }

  private renderControls(s: Settings): string {
    const d = dict(s.lang);
    const assists = this.host
      .assists()
      .map(
        (a, i) =>
          `<div class="st-row st-assist-row"><label>${esc(a.label)}</label><button type="button" class="st-tog${a.on ? ' on' : ''}" data-assist="${i}">${esc(a.on ? d.on : d.off)}</button></div>`,
      )
      .join('');

    return (
      `<div class="st-controls"><div class="st-cols"><div class="st-col">` +
      this.row(d.setLang, this.seg('lang', [['zh', '中文'], ['en', 'EN']], s.lang, d.setLang), d.setLang) +
      this.row(d.setGlyph, this.seg('glyphMode', [['kbm', d.glyphKbm], ['pad', d.glyphPad]], s.glyphMode, d.setGlyph), d.setGlyph) +
      this.row(d.setLook, this.range('look', 40, 250, 5, Math.round(s.look * 100), `${Math.round(s.look * 100)}%`, d.setLook), d.setLook) +
      this.row(d.setLookDrive, this.range('lookDrive', 40, 150, 5, Math.round(s.lookDrive * 100), `${Math.round(s.lookDrive * 100)}%`, d.setLookDrive), d.setLookDrive) +
      this.row(d.setInvertY, this.toggle('invertY', s.invertY, d.setInvertY), d.setInvertY) +
      this.row(d.setShake, this.range('shake', 0, 150, 5, Math.round(s.shake * 100), `${Math.round(s.shake * 100)}%`, d.setShake), d.setShake) +
      this.row(d.setSprintMode, this.seg('sprintMode', [['toggle', d.modeToggle], ['hold', d.modeHold]], s.sprintMode, d.setSprintMode), d.setSprintMode) +
      `</div><div class="st-col">` +
      this.row(d.setSpeedUnit, this.seg('speedUnit', [['kmh', 'km/h'], ['mph', 'mph']], s.speedUnit, d.setSpeedUnit), d.setSpeedUnit) +
      this.row(d.setTempUnit, this.seg('tempUnit', [['c', '°C'], ['f', '°F']], s.tempUnit, d.setTempUnit), d.setTempUnit) +
      this.row(d.setReticle, this.seg('reticleStyle', [['dot', d.retDot], ['cross', d.retCross], ['off', d.retOff]], s.reticleStyle, d.setReticle), d.setReticle) +
      this.row(d.setHudScale, this.range('hudScale', 80, 125, 5, Math.round(s.hudScale * 100), `${Math.round(s.hudScale * 100)}%`, d.tipHudScale), d.tipHudScale) +
      this.row(d.setSteerSens, this.range('steerSens', 60, 150, 5, Math.round(s.steerSens * 100), `${Math.round(s.steerSens * 100)}%`, d.tipSteerSens), d.tipSteerSens) +
      this.row(d.setRumble, this.range('rumble', 0, 150, 5, Math.round(s.rumble * 100), `${Math.round(s.rumble * 100)}%`, d.setRumble), d.setRumble) +
      this.row(d.setCrouchMode, this.seg('crouchMode', [['toggle', d.modeToggle], ['hold', d.modeHold]], s.crouchMode, d.setCrouchMode), d.setCrouchMode) +
      `</div></div>` +
      `<div class="st-assists-sec"><div class="st-subh">${esc(d.secAssists)}</div><div class="st-assists-grid">${assists}</div></div></div>`
    );
  }

  handleMouseOver(target: HTMLElement, container: HTMLElement): void {
    const tipEl = target.closest('[data-tip]') as HTMLElement | null;
    const tip = tipEl?.dataset.tip ?? '';
    if (tip === this.hoverTip) return;
    this.hoverTip = tip;
    const out = container.querySelector('[data-st-tip]');
    if (out) out.textContent = tip;
  }

  handleClick(target: HTMLElement): boolean {
    const modalBtn = target.closest('[data-st-modal]') as HTMLElement | null;
    if (modalBtn) {
      const a = modalBtn.dataset.stModal;
      if (a === 'cancel') {
        this.confirmModal = false;
        this.host.onCancelModal?.();
        this.host.onRedraw();
      } else if (a === 'discard') {
        this.discardAndClose();
      } else if (a === 'save') {
        this.commit();
        this.host.onClose();
      }
      return true;
    }

    if (this.tab === 'keys' && this.keys.handleClick(target, this.draft.lang)) {
      return true;
    }

    const tabBtn = target.closest('[data-st-tab]') as HTMLElement | null;
    if (tabBtn) {
      this.keys.cancel();
      this.tab = tabBtn.dataset.stTab as SettingsTab;
      this.hoverTip = '';
      this.host.onRedraw();
      return true;
    }

    const actBtn = target.closest('[data-st-act]') as HTMLElement | null;
    if (actBtn) {
      const a = actBtn.dataset.stAct;
      if (a === 'defaults') this.restoreDefaults();
      else if (a === 'apply') this.commit();
      else if (a === 'back') this.requestClose();
      return true;
    }

    if (target.closest('[data-st-chime]')) {
      this.host.playTestChime?.();
      return true;
    }

    const assistBtn = target.closest('[data-assist]') as HTMLElement | null;
    if (assistBtn) {
      this.host.toggleAssist(Number(assistBtn.dataset.assist));
      this.host.onRedraw();
      return true;
    }

    const segBtn = target.closest('[data-st-seg]') as HTMLElement | null;
    if (segBtn) {
      const f = segBtn.dataset.stSeg!;
      const v = segBtn.dataset.stVal!;
      let next = { ...this.draft };
      if (f === 'preset' && v !== 'custom') next = applyPreset(next, v as QualityPreset);
      else if (f === 'fpsCap') next.fpsCap = Number(v) as FpsCap;
      else if (f === 'shadowQuality') next.shadowQuality = v as ShadowQuality;
      else if (f === 'paintStyle') next.paintStyle = Number(v) as PaintStyle;
      else if (f === 'grassDensity') next.grassDensity = Number(v) as GrassDensity;
      else if (f === 'viewDistance') next.viewDistance = Number(v) as ViewDistance;
      else if (f === 'cloudQuality') next.cloudQuality = v as CloudQuality;
      else if (f === 'lang') {
        next.lang = v as Lang;
        this.keys.clearToast();
      }
      else if (f === 'glyphMode') next.glyphMode = v as GlyphMode;
      else if (f === 'sprintMode') next.sprintMode = v as HoldToggle;
      else if (f === 'crouchMode') next.crouchMode = v as HoldToggle;
      else if (f === 'speedUnit') next.speedUnit = v as SpeedUnit;
      else if (f === 'tempUnit') next.tempUnit = v as TempUnit;
      else if (f === 'reticleStyle') next.reticleStyle = v as ReticleStyle;
      const detected = detectPreset(next);
      if (detected !== 'custom') next.quality = detected;
      this.applyDraft(next, true);
      return true;
    }

    const togBtn = target.closest('[data-st-tog]') as HTMLElement | null;
    if (togBtn) {
      const f = togBtn.dataset.stTog!;
      if (f === 'fullscreen') {
        this.host.toggleFullscreen?.();
        setTimeout(() => this.host.onRedraw(), 220);
        return true;
      }
      const next = { ...this.draft };
      if (f === 'smaa') next.smaa = !next.smaa;
      else if (f === 'bloom') next.bloom = !next.bloom;
      else if (f === 'waterMirror') next.waterMirror = !next.waterMirror;
      else if (f === 'muted') next.muted = !next.muted;
      else if (f === 'muteOnBlur') next.muteOnBlur = !next.muteOnBlur;
      else if (f === 'invertY') next.invertY = !next.invertY;
      const detected = detectPreset(next);
      if (detected !== 'custom') next.quality = detected;
      this.applyDraft(next, true);
      return true;
    }

    return false;
  }

  /** Handle range sliders live in-place (zero DOM rebuild so dragging stays 240fps smooth). */
  handleInput(input: HTMLInputElement, container: HTMLElement): boolean {
    const f = input.dataset.stRange;
    if (!f) return false;
    const raw = Number(input.value);
    const next = { ...this.draft };
    let text = '';
    if (f === 'fov') {
      next.fov = raw;
      text = `${75 + Math.round(raw)}°`;
    } else if (f === 'renderScale') {
      next.renderScale = raw / 100;
      text = `${Math.round(raw)}%`;
    } else if (f === 'inkStrength') {
      next.inkStrength = raw / 100;
      text = `${Math.round(raw)}%`;
    } else if (f === 'brightness') {
      next.brightness = raw / 100;
      text = `${Math.round(raw)}%`;
    } else if (f === 'volume') {
      next.volume = raw / 100;
      text = `${Math.round(raw)}%`;
    } else if (f === 'volVehicle') {
      next.volVehicle = raw / 100;
      text = `${Math.round(raw)}%`;
    } else if (f === 'volSfx') {
      next.volSfx = raw / 100;
      text = `${Math.round(raw)}%`;
    } else if (f === 'volAmbience') {
      next.volAmbience = raw / 100;
      text = `${Math.round(raw)}%`;
    } else if (f === 'volMusic') {
      next.volMusic = raw / 100;
      text = `${Math.round(raw)}%`;
    } else if (f === 'look') {
      next.look = raw / 100;
      text = `${Math.round(raw)}%`;
    } else if (f === 'lookDrive') {
      next.lookDrive = raw / 100;
      text = `${Math.round(raw)}%`;
    } else if (f === 'shake') {
      next.shake = raw / 100;
      text = `${Math.round(raw)}%`;
    } else if (f === 'hudScale') {
      next.hudScale = raw / 100;
      text = `${Math.round(raw)}%`;
    } else if (f === 'steerSens') {
      next.steerSens = raw / 100;
      text = `${Math.round(raw)}%`;
    } else if (f === 'rumble') {
      next.rumble = raw / 100;
      text = `${Math.round(raw)}%`;
    } else {
      return false;
    }

    const detected = detectPreset(next);
    if (detected !== 'custom') next.quality = detected;
    this.applyDraft(next, false);

    // Update live readouts in place
    const valEl = input.parentElement?.querySelector('.st-val');
    if (valEl) valEl.textContent = text;
    if (f === 'renderScale') {
      const presetGrp = container.querySelector('[data-st-seg-group="preset"]');
      if (presetGrp) {
        const d = dict(this.draft.lang);
        const presetOpts: [string, string][] = [
          ['low', d.presetLow],
          ['med', d.presetMed],
          ['high', d.presetHigh],
          ['ultra', d.presetUltra],
        ];
        if (detected === 'custom') presetOpts.push(['custom', d.presetCustom]);
        presetGrp.innerHTML = presetOpts
          .map(
            ([val, lbl]) =>
              `<button type="button" class="${val === detected ? 'on' : ''}" data-st-seg="preset" data-st-val="${val}">${esc(lbl)}</button>`,
          )
          .join('');
      }
    }
    const vram = estimateVramGb(this.draft);
    const vVal = container.querySelector('[data-vram-val]');
    if (vVal) vVal.textContent = `${vram.toFixed(2)} GB`;
    const vBar = container.querySelector('[data-vram-bar]') as HTMLElement | null;
    if (vBar) {
      vBar.style.width = `${Math.min(100, Math.round((vram / 3.2) * 100))}%`;
      vBar.className = vram >= 2.2 ? 'high' : vram >= 1.4 ? 'mid' : 'low';
    }
    const applyBtn = container.querySelector('[data-st-act="apply"]');
    if (applyBtn) {
      const d = dict(this.draft.lang);
      const dirty = this.isDirty;
      applyBtn.textContent = dirty ? d.applySettingsDirty : d.applySettings;
      applyBtn.classList.toggle('dirty', dirty);
    }
    return true;
  }

  handleKeyDown(e: KeyboardEvent): boolean {
    if (this.tab === 'keys' && this.keys.handleKeyDown(e, this.draft.lang)) return true;
    if (this.confirmModal) {
      if (e.code === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        this.confirmModal = false;
        this.host.onCancelModal?.();
        this.host.onRedraw();
        return true;
      }
      return false;
    }
    if (e.code === 'KeyQ' && !e.repeat) {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.cycleTab(-1);
      return true;
    }
    if (e.code === 'KeyE' && !e.repeat) {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.cycleTab(1);
      return true;
    }
    return false;
  }
}
