/**
 * Arctic Drive 3A Full-Width 4-Tab Settings Panel (Option A):
 *  - Full-width layout with top breadcrumb + Q/E (LB/RB) tab bar + live VRAM bar
 *  - 2-pane body on Display / Audio / Controls: spacious settings rows on the left + dedicated
 *    Arctic Drive right-hand Context Explanation pane (`.st-aside`) showing live hovered option details
 *  - Custom flat Arctic Drive sliders (`--pct` white fill track + sharp vertical thumb)
 *  - All 7 FPS cap options fit comfortably on one line; Controls 14 rows + 10 Driving Assists fit
 *    cleanly inside `.st-body` at 1280x720 with zero clipping and >=36px hitboxes
 *  - 100% real studio UI SFX (`ui_tab`, `ui_click`, `ui_toggle_on/off`, `ui_slider`, `ui_chime`, `ui_back`)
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
import { playUiSfx } from './uiAudio';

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

function sliderPct(val: number, min: number, max: number): string {
  const span = Math.max(1e-6, max - min);
  const p = Math.max(0, Math.min(100, ((val - min) / span) * 100));
  return `${p.toFixed(1)}%`;
}

export class MenuSettings {
  tab: SettingsTab = 'display';
  draft: Settings;
  private saved: Settings;
  confirmModal = false;
  private hoverTitle = '';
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
    this.hoverTitle = '';
    this.hoverTip = '';
    this.keys.cancel();
    this.keys.clearToast();
  }

  /** Attempt to leave Settings; prompts confirmation modal if unsaved changes exist. */
  requestClose(): void {
    if (this.keys.isListening) {
      this.keys.cancel();
      playUiSfx('ui_back');
      return;
    }
    if (this.confirmModal) {
      this.confirmModal = false;
      playUiSfx('ui_back');
      this.host.onCancelModal?.();
      this.host.onRedraw();
      return;
    }
    if (this.isDirty) {
      this.confirmModal = true;
      playUiSfx('ui_open');
      this.host.onRedraw();
      return;
    }
    playUiSfx('ui_back');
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
    playUiSfx('ui_chime');
    this.host.onRedraw();
  }

  private discardAndClose(): void {
    this.draft = { ...this.saved };
    this.confirmModal = false;
    this.host.previewSettings(this.saved);
    playUiSfx('ui_back');
    this.host.onClose();
  }

  private restoreDefaults(): void {
    if (this.tab === 'keys') {
      this.keys.resetAll(this.draft.lang);
      return;
    }
    const next: Settings = { ...DEFAULT_SETTINGS };
    playUiSfx('ui_click');
    this.applyDraft(next, true);
  }

  cycleTab(dir: -1 | 1): void {
    if (this.keys.isListening || this.confirmModal) return;
    const i = TABS.indexOf(this.tab);
    this.tab = TABS[(i + dir + TABS.length) % TABS.length];
    this.hoverTitle = '';
    this.hoverTip = '';
    playUiSfx('ui_tab');
    this.host.onRedraw();
  }

  /** Switch active Settings tab without discarding unsaved draft changes. */
  setTab(tab: SettingsTab): void {
    if (this.confirmModal || this.tab === tab) return;
    this.keys.cancel();
    this.tab = tab;
    this.hoverTitle = '';
    this.hoverTip = '';
    playUiSfx('ui_tab');
    this.host.onRedraw();
  }

  renderHtml(showPauseResume = false): string {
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
    const resumeBtn = showPauseResume
      ? `<button type="button" class="mc-pill ghost st-resume" data-act="resume">${esc(d.continueGame)}</button>`
      : '';

    const header =
      `<div class="st-hd">` +
      `<div class="st-hd-top">` +
      `<div class="ad-crumb"><span class="dim">${esc(d.settings)}</span><span class="sep">/</span><h3>${esc(tabLabels[this.tab])}</h3></div>` +
      `<div class="st-hd-right">${resumeBtn}` +
      `<div class="st-vram" title="${esc(d.vramLabel)}">` +
      `<span class="st-vram-l">${esc(d.vramLabel)} <b data-vram-val>${vram.toFixed(2)} GB</b></span>` +
      `<span class="st-vram-bar"><i class="${vramTone}" data-vram-bar style="width:${vramPct}%"></i></span>` +
      `</div></div></div>` +
      `<div class="st-tabs"><span class="st-qhint">${prevTabGlyph}</span>${tabsHtml}<span class="st-qhint">${nextTabGlyph}</span></div>` +
      `</div>`;

    const explainPane =
      `<aside class="st-aside">` +
      `<div class="st-aside-k">${esc(d.explainHeading)}</div>` +
      `<div class="st-aside-t" data-st-tip-title>${esc(this.hoverTitle || tabLabels[this.tab])}</div>` +
      `<div class="st-tip" data-st-tip>${esc(this.hoverTip || d.explainEmpty)}</div>` +
      `</aside>`;

    let body = '';
    if (this.tab === 'display') body = `<div class="st-split"><div class="st-main">${this.renderDisplay(s)}</div>${explainPane}</div>`;
    else if (this.tab === 'audio') body = `<div class="st-split"><div class="st-main">${this.renderAudio(s)}</div>${explainPane}</div>`;
    else if (this.tab === 'controls') body = `<div class="st-split"><div class="st-main">${this.renderControls(s)}</div>${explainPane}</div>`;
    else body = this.keys.renderHtml(s.lang);

    const footer =
      `<div class="st-ft">` +
      `<div class="st-acts">` +
      `<button type="button" class="mc-pill ghost" data-st-act="defaults">${esc(d.restoreDefaults)}</button>` +
      `<button type="button" class="mc-pill primary${dirty ? ' dirty' : ''}" data-st-act="apply">${esc(dirty ? d.applySettingsDirty : d.applySettings)}</button>` +
      `</div>` +
      `<button type="button" class="ad-back" data-st-act="back"><span>${esc(d.back)}</span><b>ESC</b></button>` +
      `</div>`;

    const modal = this.confirmModal
      ? `<div class="st-modal-bg"><div class="st-modal ad-modal"><h4>${esc(d.unsavedTitle)}</h4><div class="st-modal-acts">` +
        `<button type="button" class="mc-pill ghost" data-st-modal="cancel">${esc(d.cancel)}</button>` +
        `<button type="button" class="mc-pill warn" data-st-modal="discard">${esc(d.unsavedDiscard)}</button>` +
        `<button type="button" class="mc-pill primary" data-st-modal="save">${esc(d.unsavedSave)}</button>` +
        `</div></div></div>`
      : '';

    return `<div class="mc-settings ad-page">${header}<div class="st-body">${body}</div>${footer}${modal}</div>`;
  }

  private seg(field: string, opts: [string, string][], cur: string, tip: string, title: string, compact = false): string {
    return (
      `<div class="st-seg${compact ? ' compact' : ''}" data-st-seg-group="${field}" data-tip-title="${esc(title)}" data-tip="${esc(tip)}">` +
      opts
        .map(
          ([val, lbl]) =>
            `<button type="button" class="${val === cur ? 'on' : ''}" data-st-seg="${field}" data-st-val="${val}">${esc(lbl)}</button>`,
        )
        .join('') +
      `</div>`
    );
  }

  private toggle(field: string, on: boolean, tip: string, title: string): string {
    const d = dict(this.draft.lang);
    return `<button type="button" class="st-tog${on ? ' on' : ''}" data-st-tog="${field}" data-tip-title="${esc(title)}" data-tip="${esc(tip)}">${esc(on ? d.on : d.off)}</button>`;
  }

  private range(field: string, min: number, max: number, step: number, val: number, text: string, tip: string, title: string): string {
    const pct = sliderPct(val, min, max);
    return (
      `<div class="st-rng" data-tip-title="${esc(title)}" data-tip="${esc(tip)}">` +
      `<input type="range" min="${min}" max="${max}" step="${step}" value="${val}" style="--pct:${pct}" data-st-range="${field}">` +
      `<span class="st-val">${esc(text)}</span></div>`
    );
  }

  private row(label: string, ctrl: string, tip: string): string {
    return `<div class="st-row" data-tip-title="${esc(label)}" data-tip="${esc(tip)}"><label>${esc(label)}</label>${ctrl}</div>`;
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

    const fsTip =
      s.lang === 'en'
        ? 'Toggle full-screen display mode for distraction-free driving.'
        : '切换全屏显示模式，获得更沉浸的无边框驾驶视野。';
    const fsRow = this.host.toggleFullscreen
      ? this.row(d.setFullscreen, this.toggle('fullscreen', !!this.host.isFullscreen?.(), fsTip, d.setFullscreen), fsTip)
      : '';

    return (
      `<div class="st-list">` +
      `<div class="st-sec-h">${esc(d.secQuality)}</div>` +
      this.row(d.setPreset, this.seg('preset', presetOpts, presetNow, d.tipPreset, d.setPreset), d.tipPreset) +
      this.row(d.setRenderScale, this.range('renderScale', 50, 150, 5, Math.round(s.renderScale * 100), `${Math.round(s.renderScale * 100)}%`, d.tipRenderScale, d.setRenderScale), d.tipRenderScale) +
      this.row(
        d.setFpsCap,
        this.seg(
          'fpsCap',
          [['0', d.fpsUnlimited], ['30', '30'], ['60', '60'], ['90', '90'], ['120', '120'], ['144', '144'], ['240', '240']],
          String(s.fpsCap),
          d.tipFpsCap,
          d.setFpsCap,
          true,
        ),
        d.tipFpsCap,
      ) +
      fsRow +
      this.row(
        d.setShadow,
        this.seg('shadowQuality', [['off', d.shadowOff], ['low', d.shadowLow], ['med', d.shadowMed], ['high', d.shadowHigh]], s.shadowQuality, d.tipShadow, d.setShadow),
        d.tipShadow,
      ) +
      this.row(d.setSmaa, this.toggle('smaa', s.smaa, d.tipSmaa, d.setSmaa), d.tipSmaa) +
      `<div class="st-sec-h">${esc(d.secStyle)}</div>` +
      this.row(
        d.setPaint,
        this.seg('paintStyle', [['0', d.paintOff], ['1', d.paintSoft], ['2', d.paintRich]], String(s.paintStyle), d.tipPaint, d.setPaint),
        d.tipPaint,
      ) +
      this.row(d.setInk, this.range('inkStrength', 0, 150, 5, Math.round(s.inkStrength * 100), `${Math.round(s.inkStrength * 100)}%`, d.tipInk, d.setInk), d.tipInk) +
      this.row(d.setBloom, this.toggle('bloom', s.bloom, d.tipBloom, d.setBloom), d.tipBloom) +
      `<div class="st-sec-h">${esc(d.secWorld)}</div>` +
      this.row(
        d.setGrass,
        this.seg('grassDensity', [['0', d.grassOff], ['1', d.grassLow], ['2', d.grassMed], ['3', d.grassHigh]], String(s.grassDensity), d.tipGrass, d.setGrass),
        d.tipGrass,
      ) +
      this.row(
        d.setViewDist,
        this.seg('viewDistance', [['0.6', d.distNear], ['0.85', d.distMed], ['1', d.distFar], ['1.25', d.distMax]], String(s.viewDistance), d.tipViewDist, d.setViewDist),
        d.tipViewDist,
      ) +
      this.row(
        d.setClouds,
        this.seg('cloudQuality', [['low', d.presetLow], ['med', d.presetMed], ['high', d.presetHigh]], s.cloudQuality, d.tipClouds, d.setClouds),
        d.tipClouds,
      ) +
      this.row(d.setMirror, this.toggle('waterMirror', s.waterMirror, d.tipMirror, d.setMirror), d.tipMirror) +
      this.row(d.setFov, this.range('fov', -10, 20, 1, Math.round(s.fov), `${75 + Math.round(s.fov)}°`, d.tipFov, d.setFov), d.tipFov) +
      this.row(d.setBrightness, this.range('brightness', 75, 125, 5, Math.round(s.brightness * 100), `${Math.round(s.brightness * 100)}%`, d.tipBrightness, d.setBrightness), d.tipBrightness) +
      `</div>`
    );
  }

  private renderAudio(s: Settings): string {
    const d = dict(s.lang);
    const muteTip =
      s.lang === 'en'
        ? 'Immediately silence all audio channels including engine, UI, weather, and radio.'
        : '一键静音游戏内的全部声道（引擎、界面音效、环境天气与电台音乐）。';
    return (
      `<div class="st-list">` +
      `<div class="st-sec-h">${esc(d.secAudioMix)}</div>` +
      this.row(d.setMasterVol, this.range('volume', 0, 100, 1, Math.round(s.volume * 100), `${Math.round(s.volume * 100)}%`, d.tipMasterVol, d.setMasterVol), d.tipMasterVol) +
      this.row(d.setVehicleVol, this.range('volVehicle', 0, 100, 1, Math.round(s.volVehicle * 100), `${Math.round(s.volVehicle * 100)}%`, d.tipVehicleVol, d.setVehicleVol), d.tipVehicleVol) +
      this.row(d.setSfxVol, this.range('volSfx', 0, 100, 1, Math.round(s.volSfx * 100), `${Math.round(s.volSfx * 100)}%`, d.tipSfxVol, d.setSfxVol), d.tipSfxVol) +
      this.row(d.setAmbienceVol, this.range('volAmbience', 0, 100, 1, Math.round(s.volAmbience * 100), `${Math.round(s.volAmbience * 100)}%`, d.tipAmbienceVol, d.setAmbienceVol), d.tipAmbienceVol) +
      this.row(d.setMusicVol, this.range('volMusic', 0, 100, 1, Math.round(s.volMusic * 100), `${Math.round(s.volMusic * 100)}%`, d.tipMusicVol, d.setMusicVol), d.tipMusicVol) +
      `<div class="st-sec-h">${esc(d.secAudioSys)}</div>` +
      this.row(d.setMuted, this.toggle('muted', s.muted, muteTip, d.setMuted), muteTip) +
      this.row(d.setMuteBlur, this.toggle('muteOnBlur', s.muteOnBlur, d.tipMuteBlur, d.setMuteBlur), d.tipMuteBlur) +
      `<div class="st-chime-row"><button type="button" class="mc-pill primary" data-st-chime="1">${esc(d.testChime)}</button></div>` +
      `</div>`
    );
  }

  private renderControls(s: Settings): string {
    const d = dict(s.lang);
    const en = s.lang === 'en';
    const ct = {
      lang: en ? 'Switch all menus, HUD labels, and prompts between Chinese and English live.' : '实时切换菜单、HUD 界面与交互提示的显示语言（无需刷新页面）。',
      glyph: en ? 'Choose whether HUD and menu prompts display Keyboard/Mouse keys or Gamepad icons.' : '切换画面中按键提示的图标样式为键鼠按键或手柄按键图标。',
      look: en ? 'Mouse look speed while walking around the garage, roadside stops, and camps.' : '调整步行探索车库、路边营地与拆装零件时的鼠标转向灵敏度。',
      lookDrive: en ? 'Camera look speed inside the cab and when zoomed in for precise work.' : '调整车内环顾视角及缩放观察零件时的视角旋转灵敏度。',
      invertY: en ? 'Reverse vertical pitch input when looking up and down.' : '反转上下看时的视角俯仰方向（适用于习惯飞行摇杆式视角的玩家）。',
      shake: en ? 'Intensity of camera vibration from rough gravel roads, engine idle, and collisions.' : '控制颠簸碎石路、引擎震动与车辆碰撞时的镜头晃动幅度。',
      sprint: en ? 'Toggle sprint with one press or require holding the sprint key continuously.' : '设置步行冲刺为“按一次切换”或“按住期间持续冲刺”。',
      speed: en ? 'Display speedometer, distance, and road signs in km/h or mph.' : '切换仪表盘车速、行驶里程与路标提示的计量单位（km/h 或 mph）。',
      temp: en ? 'Display ambient weather and body warmth readouts in Celsius (°C) or Fahrenheit (°F).' : '切换环境气温与体感保暖读数的温度单位（摄氏 °C 或华氏 °F）。',
      reticle: en ? 'Switch center interaction reticle between minimalist dot, crosshair, or hidden.' : '切换屏幕中心交互准星样式为极简圆点、十字准星或完全隐藏。',
      rumble: en ? 'Strength of gamepad vibration feedback for road bumps, gear shifts, and crafting.' : '调整手柄在颠簸路面、换挡与锻造敲击时的震动反馈强度。',
      crouch: en ? 'Toggle crouch with one press or stay crouched only while holding the key.' : '设置下蹲为“按一次切换”或“按住期间保持蹲姿”。',
      assist: en ? 'Toggle this driving & survival assist live; applies immediately when saved.' : '实时开关此项驾驶或生存辅助功能，保存后立即在旅途中生效。',
    };
    const assists = this.host
      .assists()
      .map(
        (a, i) =>
          `<div class="st-row st-assist-row" data-tip-title="${esc(a.label)}" data-tip="${esc(ct.assist)}"><label>${esc(a.label)}</label><button type="button" class="st-tog${a.on ? ' on' : ''}" data-assist="${i}">${esc(a.on ? d.on : d.off)}</button></div>`,
      )
      .join('');

    return (
      `<div class="st-list">` +
      `<div class="st-sec-h">${esc(d.secCtrlInterface)}</div>` +
      this.row(d.setLang, this.seg('lang', [['zh', '中文'], ['en', 'EN']], s.lang, ct.lang, d.setLang), ct.lang) +
      this.row(d.setGlyph, this.seg('glyphMode', [['kbm', d.glyphKbm], ['pad', d.glyphPad]], s.glyphMode, ct.glyph, d.setGlyph), ct.glyph) +
      this.row(d.setSpeedUnit, this.seg('speedUnit', [['kmh', 'km/h'], ['mph', 'mph']], s.speedUnit, ct.speed, d.setSpeedUnit), ct.speed) +
      this.row(d.setTempUnit, this.seg('tempUnit', [['c', '°C'], ['f', '°F']], s.tempUnit, ct.temp, d.setTempUnit), ct.temp) +
      this.row(d.setReticle, this.seg('reticleStyle', [['dot', d.retDot], ['cross', d.retCross], ['off', d.retOff]], s.reticleStyle, ct.reticle, d.setReticle), ct.reticle) +
      this.row(d.setHudScale, this.range('hudScale', 80, 125, 5, Math.round(s.hudScale * 100), `${Math.round(s.hudScale * 100)}%`, d.tipHudScale, d.setHudScale), d.tipHudScale) +
      `<div class="st-sec-h">${esc(d.secCtrlCamera)}</div>` +
      this.row(d.setLook, this.range('look', 40, 250, 5, Math.round(s.look * 100), `${Math.round(s.look * 100)}%`, ct.look, d.setLook), ct.look) +
      this.row(d.setLookDrive, this.range('lookDrive', 40, 150, 5, Math.round(s.lookDrive * 100), `${Math.round(s.lookDrive * 100)}%`, ct.lookDrive, d.setLookDrive), ct.lookDrive) +
      this.row(d.setInvertY, this.toggle('invertY', s.invertY, ct.invertY, d.setInvertY), ct.invertY) +
      this.row(d.setShake, this.range('shake', 0, 150, 5, Math.round(s.shake * 100), `${Math.round(s.shake * 100)}%`, ct.shake, d.setShake), ct.shake) +
      this.row(d.setSteerSens, this.range('steerSens', 60, 150, 5, Math.round(s.steerSens * 100), `${Math.round(s.steerSens * 100)}%`, d.tipSteerSens, d.setSteerSens), d.tipSteerSens) +
      this.row(d.setSprintMode, this.seg('sprintMode', [['toggle', d.modeToggle], ['hold', d.modeHold]], s.sprintMode, ct.sprint, d.setSprintMode), ct.sprint) +
      this.row(d.setCrouchMode, this.seg('crouchMode', [['toggle', d.modeToggle], ['hold', d.modeHold]], s.crouchMode, ct.crouch, d.setCrouchMode), ct.crouch) +
      this.row(d.setRumble, this.range('rumble', 0, 150, 5, Math.round(s.rumble * 100), `${Math.round(s.rumble * 100)}%`, ct.rumble, d.setRumble), ct.rumble) +
      `<div class="st-sec-h">${esc(d.secAssists)}</div>` +
      assists +
      `</div>`
    );
  }

  handleMouseOver(target: HTMLElement, container: HTMLElement): void {
    const tipEl = target.closest('[data-tip]') as HTMLElement | null;
    const tip = tipEl?.dataset.tip ?? '';
    const title = tipEl?.dataset.tipTitle ?? '';
    if (tip === this.hoverTip && title === this.hoverTitle) return;
    this.hoverTip = tip;
    this.hoverTitle = title;
    const d = dict(this.draft.lang);
    const out = container.querySelector('[data-st-tip]');
    if (out) out.textContent = tip || d.explainEmpty;
    const tOut = container.querySelector('[data-st-tip-title]');
    if (tOut) {
      const tabLabels: Record<SettingsTab, string> = {
        display: d.tabDisplay,
        audio: d.tabAudio,
        controls: d.tabControls,
        keys: d.tabKeys,
      };
      tOut.textContent = title || tabLabels[this.tab];
    }
  }

  handleClick(target: HTMLElement): boolean {
    const modalBtn = target.closest('[data-st-modal]') as HTMLElement | null;
    if (modalBtn) {
      const a = modalBtn.dataset.stModal;
      if (a === 'cancel') {
        this.confirmModal = false;
        playUiSfx('ui_back');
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

    if (this.confirmModal) return true;

    if (this.tab === 'keys' && this.keys.handleClick(target, this.draft.lang)) {
      return true;
    }

    const tabBtn = target.closest('[data-st-tab]') as HTMLElement | null;
    if (tabBtn) {
      const nextTab = tabBtn.dataset.stTab as SettingsTab;
      this.keys.cancel();
      if (nextTab !== this.tab) playUiSfx('ui_tab');
      this.tab = nextTab;
      this.hoverTitle = '';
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
      const idx = Number(assistBtn.dataset.assist);
      const before = this.host.assists()[idx]?.on ?? false;
      this.host.toggleAssist(idx);
      playUiSfx(!before ? 'ui_toggle_on' : 'ui_toggle_off');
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
      } else if (f === 'glyphMode') next.glyphMode = v as GlyphMode;
      else if (f === 'sprintMode') next.sprintMode = v as HoldToggle;
      else if (f === 'crouchMode') next.crouchMode = v as HoldToggle;
      else if (f === 'speedUnit') next.speedUnit = v as SpeedUnit;
      else if (f === 'tempUnit') next.tempUnit = v as TempUnit;
      else if (f === 'reticleStyle') next.reticleStyle = v as ReticleStyle;
      const detected = detectPreset(next);
      if (detected !== 'custom') next.quality = detected;
      playUiSfx('ui_click');
      this.applyDraft(next, true);
      return true;
    }

    const togBtn = target.closest('[data-st-tog]') as HTMLElement | null;
    if (togBtn) {
      const f = togBtn.dataset.stTog!;
      if (f === 'fullscreen') {
        const nextFs = !this.host.isFullscreen?.();
        playUiSfx(nextFs ? 'ui_toggle_on' : 'ui_toggle_off');
        this.host.toggleFullscreen?.();
        setTimeout(() => this.host.onRedraw(), 220);
        return true;
      }
      const next = { ...this.draft };
      let turnedOn = true;
      if (f === 'smaa') turnedOn = next.smaa = !next.smaa;
      else if (f === 'bloom') turnedOn = next.bloom = !next.bloom;
      else if (f === 'waterMirror') turnedOn = next.waterMirror = !next.waterMirror;
      else if (f === 'muted') turnedOn = next.muted = !next.muted;
      else if (f === 'muteOnBlur') turnedOn = next.muteOnBlur = !next.muteOnBlur;
      else if (f === 'invertY') turnedOn = next.invertY = !next.invertY;
      const detected = detectPreset(next);
      if (detected !== 'custom') next.quality = detected;
      playUiSfx(turnedOn ? 'ui_toggle_on' : 'ui_toggle_off');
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
    const min = Number(input.min || '0');
    const max = Number(input.max || '100');
    input.style.setProperty('--pct', sliderPct(raw, min, max));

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
    playUiSfx('ui_slider');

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
        playUiSfx('ui_back');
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
