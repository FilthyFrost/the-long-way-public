/**
 * Arctic Drive 3A 4-Step New Game Wizard & Live 3D Character Creator:
 *  - Step 01 · Slot Select (4 clean horizontal Arctic Drive rows, overwrite badge, 2-click delete)
 *  - Step 02 · Live 3D Character Creator (65%+ unobstructed 3D garage viewport, 360° drag orbit,
 *              wheel zoom, 4 camera presets, 3 poses, 3 preview outfits, 6 sharp >=36px swatch rows)
 *  - Step 03 · Driver Profile (live bust close-up backdrop, name input 0/18, random name, optional seed)
 *  - Step 04 · Difficulty Select (3 real difficulties: relaxed / standard / hard, crisp pip bars, Start!)
 *  - Wired with 100% real studio UI SFX (`ui_tab`, `ui_click`, `ui_confirm`, `ui_back`, `ui_error`, `ui_chime`)
 */
import { DIFFICULTIES, DIFFICULTY, type Difficulty } from '../../core/modcar/difficulty';
import { formatDistance } from '../../core/modcar/units';
import type { CreatorPose, PreviewWear } from '../character/inGame';
import {
  cleanLook,
  css,
  DEFAULT_LOOK,
  HELMETS,
  OUTFITS,
  randomLook,
  SKINS,
  STRIPE_STYLES,
  STRIPES,
  VISORS,
  type CharacterLook,
  type StripeStyle,
} from '../character/looks';
import { dict, formatDifficultyBadge } from './i18n';
import type { CreatorCamPreset } from './menuCamera';
import type { Lang } from './settings';
import type { SlotMeta } from './slots';
import { playUiSfx } from './uiAudio';

export type WizardStep = 1 | 2 | 3 | 4;

export interface WizardSlotCard {
  i: number;
  active: boolean;
  has: boolean;
  meta: SlotMeta | null;
}

export interface NewGameConfig {
  slot: number;
  skin: number;
  helmet: number;
  stripe: number;
  stripeStyle: StripeStyle;
  visor: number;
  outfit: number;
  name: string;
  difficulty: Difficulty;
  seed: number | null;
}

export interface CreatorHost {
  lang(): Lang;
  slots(): WizardSlotCard[];
  deleteSlot?(i: number): void;
  onSyncPreview(opts: {
    step: WizardStep;
    look: CharacterLook;
    camPreset: CreatorCamPreset;
    pose: CreatorPose;
    previewWear: PreviewWear;
  }): void;
  onOrbitDrag(dx: number, dy: number): void;
  onOrbitZoom(deltaY: number): void;
  onBegin(cfg: NewGameConfig): void;
  onCancel(): void;
  onRedraw(): void;
}

const NAMES_ZH = ['林岚', '陆远', '苏禾', '陈星', '白川', '顾野', '周南', '阿辰', '江临', '沈雾', '许青', '夏至'];
const NAMES_EN = ['Nova', 'Wren', 'Kai', 'Sora', 'Ash', 'Milo', 'Rhea', 'Juno', 'Sage', 'Lark', 'Cove', 'Finn'];

const DIFF_PIPS: Record<Difficulty, { supply: number; drain: number; weather: number }> = {
  relaxed: { supply: 5, drain: 2, weather: 2 },
  standard: { supply: 3, drain: 3, weather: 3 },
  hard: { supply: 2, drain: 5, weather: 5 },
};

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

function pipsHtml(n: number): string {
  let out = '<span class="wiz-pips">';
  for (let i = 1; i <= 5; i++) out += `<i class="${i <= n ? 'on' : ''}"></i>`;
  return `${out}</span>`;
}

export class MenuCreator {
  step: WizardStep = 1;
  maxStep: WizardStep = 1;
  slot = 0;
  look: CharacterLook = { ...DEFAULT_LOOK };
  camPreset: CreatorCamPreset = 'full';
  pose: CreatorPose = 'idle';
  previewWear: PreviewWear = 'base';
  driverName = '';
  nameErr = false;
  seedOpen = false;
  trip = '';
  difficulty: Difficulty = 'standard';
  private armedDel = -1;
  private dragging: { id: number; x: number; y: number } | null = null;

  constructor(private readonly host: CreatorHost) {}

  open(initialLook?: Partial<CharacterLook>): void {
    const all = this.host.slots();
    const firstEmpty = all.find((c) => !c.has);
    this.slot = (firstEmpty ?? all.find((c) => c.active) ?? { i: 0 }).i;
    this.look = initialLook ? cleanLook(initialLook) : { ...DEFAULT_LOOK };
    this.camPreset = 'full';
    this.pose = 'idle';
    this.previewWear = 'base';
    this.driverName = '';
    this.nameErr = false;
    this.seedOpen = false;
    this.trip = '';
    this.difficulty = 'standard';
    this.armedDel = -1;
    this.step = 1;
    this.maxStep = 1;
    this.sync();
  }

  /** Programmatic setter for automated harnesses (backward compatible with `menu.setNew`). */
  patch(o: Partial<NewGameConfig>): void {
    if (o.slot !== undefined) this.slot = o.slot;
    if (
      o.skin !== undefined ||
      o.helmet !== undefined ||
      o.stripe !== undefined ||
      o.stripeStyle !== undefined ||
      o.visor !== undefined ||
      o.outfit !== undefined
    ) {
      this.look = cleanLook({ ...this.look, ...o });
    }
    if (o.name !== undefined) {
      this.driverName = o.name.slice(0, 18);
      this.nameErr = false;
    }
    if (o.difficulty !== undefined) this.difficulty = o.difficulty;
    if (o.seed !== undefined) this.trip = o.seed ? String(o.seed) : '';
    this.sync();
    this.host.onRedraw();
  }

  goStep(s: WizardStep): void {
    const changed = this.step !== s;
    this.step = s;
    if (s > this.maxStep) this.maxStep = s;
    this.armedDel = -1;
    this.nameErr = false;
    if (s === 2) {
      this.camPreset = 'full';
    } else if (s === 3) {
      this.camPreset = 'bust';
    }
    if (changed) playUiSfx('ui_tab');
    this.sync();
    this.host.onRedraw();
  }

  private sync(): void {
    this.host.onSyncPreview({
      step: this.step,
      look: { ...this.look },
      camPreset: this.camPreset,
      pose: this.pose,
      previewWear: this.previewWear,
    });
  }

  /** Launch the new game with current wizard state. */
  submit(): void {
    playUiSfx('ui_chime');
    const lang = this.host.lang();
    const fallbackName = lang === 'en' ? 'Drifter' : '旅人';
    const cleanName = this.driverName.trim().slice(0, 18) || fallbackName;
    const n = Number(this.trip.replace(/\D/g, '').slice(0, 9));
    this.host.onBegin({
      slot: Math.max(0, this.slot),
      ...this.look,
      name: cleanName,
      difficulty: this.difficulty,
      seed: n > 0 ? n : null,
    });
  }

  private randomName(): string {
    const pool = this.host.lang() === 'en' ? NAMES_EN : NAMES_ZH;
    const choices = pool.filter((n) => n !== this.driverName);
    return choices[Math.floor(Math.random() * choices.length)] ?? pool[0];
  }

  renderHtml(): string {
    const lang = this.host.lang();
    const d = dict(lang);
    const steps: [WizardStep, string][] = [
      [1, d.step01],
      [2, d.step02],
      [3, d.step03],
      [4, d.step04],
    ];
    const stepper =
      `<div class="wiz-top">` +
      `<button type="button" class="ad-back wiz-exit" data-wiz-exit="1"><span>${esc(d.back)}</span><b>ESC</b></button>` +
      `<div class="wiz-steps ad-panel">` +
      steps
        .map(([n, lbl], idx) => {
          const done = n < this.step;
          const active = n === this.step;
          const clickable = n <= this.maxStep && !active;
          return (
            (idx > 0 ? '<span class="wiz-sep">/</span>' : '') +
            `<button type="button" class="wiz-step${active ? ' on' : ''}${done ? ' done' : ''}"${clickable ? ` data-wiz-step="${n}"` : ' disabled'}>${esc(lbl)}</button>`
          );
        })
        .join('') +
      `</div><div class="wiz-sp"></div></div>`;

    let body = '';
    if (this.step === 1) body = this.renderStep1(lang);
    else if (this.step === 2) body = this.renderStep2(lang);
    else if (this.step === 3) body = this.renderStep3(lang);
    else body = this.renderStep4(lang);

    return `<div class="mc-wiz step-${this.step}">${stepper}${body}</div>`;
  }

  private renderStep1(lang: Lang): string {
    const d = dict(lang);
    const all = this.host.slots();
    const cards = all
      .map((c) => {
        const m = c.meta;
        const shot = m?.shot
          ? `<div class="wslot-pic" style="background-image:url('${esc(m.shot)}')"></div>`
          : `<div class="wslot-pic empty">${esc(c.has ? d.slotNoShot : d.slotEmpty)}</div>`;
        const diffLbl = m?.difficulty ? formatDifficultyBadge(m.difficulty, lang) : '';
        const metaTxt =
          c.has && m
            ? `<div class="wslot-meta">` +
              `<div class="wslot-nm">${esc(m.name || d.slotTitle(c.i))}${diffLbl ? `<span class="wslot-badge">${esc(diffLbl)}</span>` : ''}</div>` +
              `<div class="wslot-sub">${esc(d.dayN(m.day))} · ${esc(formatDistance(m.km))}${m.car ? ` · ${esc(m.car)}` : ''}</div>` +
              `<div class="wslot-warn">${esc(d.slotOverwriteWarn)}</div>` +
              `</div>`
            : `<div class="wslot-meta"><div class="wslot-nm">${esc(d.slotTitle(c.i))}</div><div class="wslot-sub">${esc(d.slotEmpty)}</div></div>`;
        const delBtn =
          c.has && this.host.deleteSlot
            ? `<button type="button" class="wslot-del${this.armedDel === c.i ? ' arm' : ''}" data-wiz-del="${c.i}">${esc(this.armedDel === c.i ? d.slotDeleteArm : d.slotDelete)}</button>`
            : '';
        return (
          `<div class="wslot ad-panel${c.i === this.slot ? ' on' : ''}${c.has ? ' used' : ''}" data-wiz-slot="${c.i}">` +
          `<div class="wslot-id">${esc(d.slotTitle(c.i))}</div>` +
          shot +
          metaTxt +
          `<div class="wslot-acts">${delBtn}<button type="button" class="mc-pill primary" data-wiz-pick="${c.i}">${esc(c.has ? d.slotOverwriteBtn : d.slotNewBtn)}</button></div>` +
          `</div>`
        );
      })
      .join('');
    return `<div class="wiz-center"><div class="wslot-list">${cards}</div></div>`;
  }

  private renderStep2(lang: Lang): string {
    const d = dict(lang);
    const l = this.look;

    const camBtns: [CreatorCamPreset, string][] = [
      ['full', d.camFull],
      ['bust', d.camBust],
      ['helmet', d.camHelmet],
      ['back', d.camBack],
    ];
    const poseBtns: [CreatorPose, string][] = [
      ['idle', d.poseIdle],
      ['look', d.poseLook],
      ['walk', d.poseWalk],
    ];
    const wearBtns: [PreviewWear, string][] = [
      ['base', d.wearBase],
      ['jacket', d.wearJacket],
      ['winter', d.wearWinter],
    ];

    const skins = SKINS.map(
      (s, i) =>
        `<button type="button" class="cr-dot${i === l.skin ? ' on' : ''}" data-cr-skin="${i}" title="${esc(lang === 'en' ? s.en : s.name)}" style="background:${css(s.paint.lit)}"></button>`,
    ).join('');
    const helmets = HELMETS.map(
      (h, i) =>
        `<button type="button" class="cr-hel${i === l.helmet ? ' on' : ''}" data-cr-helmet="${i}" title="${esc(lang === 'en' ? h.en : h.name)}" style="background:${css(h.shellLit)}"></button>`,
    ).join('');
    const stripes = STRIPES.map(
      (st, i) =>
        `<button type="button" class="cr-dot${i === l.stripe ? ' on' : ''}" data-cr-stripe="${i}" title="${esc(lang === 'en' ? st.en : st.name)}" style="background:${css(st.color)}"></button>`,
    ).join('');
    const styles = STRIPE_STYLES.map(
      (st) =>
        `<button type="button" class="cr-seg${st.id === l.stripeStyle ? ' on' : ''}" data-cr-style="${st.id}">${esc(lang === 'en' ? st.en : st.name)}</button>`,
    ).join('');
    const visors = VISORS.map(
      (v, i) =>
        `<button type="button" class="cr-vis${i === l.visor ? ' on' : ''}" data-cr-visor="${i}" title="${esc(lang === 'en' ? v.en : v.name)}" style="background:${css(v.swatch)}"></button>`,
    ).join('');
    const outfits = OUTFITS.map(
      (o, i) =>
        `<button type="button" class="cr-dot${i === l.outfit ? ' on' : ''}" data-cr-outfit="${i}" title="${esc(lang === 'en' ? o.en : o.name)}" style="background:${css(o.paint.lit)}"></button>`,
    ).join('');

    const stage =
      `<div class="cr-stage" data-cr-stage="1">` +
      `<div class="cr-drag-hint">${esc(d.dragHint)}</div>` +
      `<div class="cr-dock">` +
      `<div class="cr-pills ad-panel">${camBtns.map(([id, lbl]) => `<button type="button" class="${id === this.camPreset ? 'on' : ''}" data-cr-cam="${id}">${esc(lbl)}</button>`).join('')}</div>` +
      `<div class="cr-pills ad-panel">${poseBtns.map(([id, lbl]) => `<button type="button" class="${id === this.pose ? 'on' : ''}" data-cr-pose="${id}">${esc(lbl)}</button>`).join('')}</div>` +
      `<div class="cr-pills ad-panel">${wearBtns.map(([id, lbl]) => `<button type="button" class="${id === this.previewWear ? 'on' : ''}" data-cr-wear="${id}">${esc(lbl)}</button>`).join('')}</div>` +
      `</div></div>`;

    const panel =
      `<div class="cr-panel ad-panel">` +
      `<div class="cr-sec"><label>${esc(d.skinLabel)}<em>${esc(lang === 'en' ? SKINS[l.skin].en : SKINS[l.skin].name)}</em></label><div class="cr-sw">${skins}</div></div>` +
      `<div class="cr-sec"><label>${esc(d.helmetLabel)}<em>${esc(lang === 'en' ? HELMETS[l.helmet].en : HELMETS[l.helmet].name)}</em></label><div class="cr-sw">${helmets}</div></div>` +
      `<div class="cr-sec"><label>${esc(d.stripeColorLabel)}<em>${esc(lang === 'en' ? STRIPES[l.stripe].en : STRIPES[l.stripe].name)}</em></label><div class="cr-sw">${stripes}</div></div>` +
      `<div class="cr-sec"><label>${esc(d.stripeStyleLabel)}</label><div class="cr-segs">${styles}</div></div>` +
      `<div class="cr-sec"><label>${esc(d.visorLabel)}<em>${esc(lang === 'en' ? VISORS[l.visor].en : VISORS[l.visor].name)}</em></label><div class="cr-sw">${visors}</div></div>` +
      `<div class="cr-sec"><label>${esc(d.outfitLabel)}<em>${esc(lang === 'en' ? OUTFITS[l.outfit].en : OUTFITS[l.outfit].name)}</em></label><div class="cr-sw">${outfits}</div></div>` +
      `<div class="cr-acts">` +
      `<button type="button" class="mc-pill ghost" data-cr-act="random">${esc(d.randomize)}</button>` +
      `<button type="button" class="mc-pill ghost" data-cr-act="reset">${esc(d.reset)}</button>` +
      `<button type="button" class="mc-pill primary" data-cr-act="next">${esc(d.nextStep)}</button>` +
      `</div></div>`;

    return `<div class="cr-wrap">${stage}${panel}</div>`;
  }

  private renderStep3(lang: Lang): string {
    const d = dict(lang);
    const l = this.look;
    const skinCss = css(SKINS[l.skin].paint.lit);
    const helCss = css(HELMETS[l.helmet].shellLit);
    const strCss = css(STRIPES[l.stripe].color);

    return (
      `<div class="cr-wrap">` +
      `<div class="cr-stage" data-cr-stage="1"></div>` +
      `<div class="cr-panel cr-name-panel ad-panel">` +
      `<div class="nm-hd"><h3>${esc(d.nameTitle)}</h3>` +
      `<div class="nm-chip"><span class="d" style="background:${skinCss}"></span><span class="h" style="background:${helCss}"><i style="background:${strCss}"></i></span></div></div>` +
      `<div class="nm-field">` +
      `<div class="nm-lbl"><span>${esc(d.nameLabel)}</span><em data-nm-count>${this.driverName.length}/18</em></div>` +
      `<div class="nm-inp-row">` +
      `<input type="text" class="nm-inp${this.nameErr ? ' err' : ''}" maxlength="18" placeholder="${esc(d.namePlaceholder)}" value="${esc(this.driverName)}" data-wiz-name="1" autocomplete="off">` +
      `<button type="button" class="nm-dice" data-wiz-randname="1" title="${esc(d.randomize)}">🎲</button>` +
      `</div>` +
      `<div class="nm-err" data-nm-err>${this.nameErr ? esc(d.nameEmptyErr) : ''}</div>` +
      `</div>` +
      `<div class="nm-seed">` +
      `<button type="button" class="nm-seed-tog" data-wiz-seedtog="1">${this.seedOpen ? '▾' : '▸'} ${esc(d.seedToggle)}</button>` +
      (this.seedOpen
        ? `<div class="nm-seed-box"><input type="text" inputmode="numeric" maxlength="9" placeholder="${esc(d.seedPlaceholder)}" value="${esc(this.trip)}" data-wiz-seed="1"><span>${esc(d.seedTip)}</span></div>`
        : '') +
      `</div>` +
      `<div class="cr-acts">` +
      `<button type="button" class="mc-pill ghost" data-wiz-step="2">${esc(d.prevStep)}</button>` +
      `<button type="button" class="mc-pill primary" data-wiz-name-next="1">${esc(d.nextStep)}</button>` +
      `</div></div></div>`
    );
  }

  private renderStep4(lang: Lang): string {
    const d = dict(lang);
    const cards = DIFFICULTIES.map((id) => {
      const spec = DIFFICULTY[id];
      const pips = DIFF_PIPS[id];
      const rec = id === 'standard' ? `<span class="diff-rec">${esc(d.diffRecommended)}</span>` : '';
      return (
        `<div class="diff-card ad-panel${id === this.difficulty ? ' on' : ''}" data-wiz-diff="${id}">` +
        `<div class="diff-hd"><h4>${esc(spec.name[lang])}</h4>${rec}</div>` +
        `<div class="diff-tag">${esc(spec.line[lang])}</div>` +
        `<div class="diff-bars">` +
        `<div class="diff-bar"><span>${esc(d.diffSupply)}</span>${pipsHtml(pips.supply)}</div>` +
        `<div class="diff-bar"><span>${esc(d.diffDrain)}</span>${pipsHtml(pips.drain)}</div>` +
        `<div class="diff-bar"><span>${esc(d.diffWeather)}</span>${pipsHtml(pips.weather)}</div>` +
        `</div></div>`
      );
    }).join('');

    return (
      `<div class="wiz-center"><div class="diff-wrap">` +
      `<div class="diff-grid">${cards}</div>` +
      `<div class="diff-ft">` +
      `<button type="button" class="mc-pill ghost" data-wiz-step="3">${esc(d.prevStep)}</button>` +
      `<button type="button" class="mc-pill primary big" data-act="begin">${esc(d.startJourney)}</button>` +
      `</div></div></div>`
    );
  }

  /** Bind direct pointer-drag orbit & wheel zoom listeners onto the active 3D stage element after render. */
  bindStage(container: HTMLElement): void {
    const stage = container.querySelector('[data-cr-stage]') as HTMLElement | null;
    if (!stage) return;
    stage.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement | null)?.closest('button')) return;
      if (e.button !== 0) return;
      this.dragging = { id: e.pointerId, x: e.clientX, y: e.clientY };
      stage.classList.add('dragging');
      try {
        stage.setPointerCapture(e.pointerId);
      } catch {
        /* jsdom / synthetic event */
      }
    });
    stage.addEventListener('pointermove', (e) => {
      if (!this.dragging || e.pointerId !== this.dragging.id) return;
      const dx = e.clientX - this.dragging.x;
      const dy = e.clientY - this.dragging.y;
      this.dragging.x = e.clientX;
      this.dragging.y = e.clientY;
      this.host.onOrbitDrag(dx, dy);
    });
    const end = (e: PointerEvent): void => {
      if (!this.dragging || e.pointerId !== this.dragging.id) return;
      this.dragging = null;
      stage.classList.remove('dragging');
    };
    stage.addEventListener('pointerup', end);
    stage.addEventListener('pointercancel', end);
    stage.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.host.onOrbitZoom(e.deltaY);
      },
      { passive: false },
    );

    if (this.step === 3) {
      const inp = container.querySelector<HTMLInputElement>('[data-wiz-name]');
      if (inp) {
        setTimeout(() => {
          inp.focus();
          inp.setSelectionRange(inp.value.length, inp.value.length);
        }, 0);
      }
    }
  }

  handleClick(target: HTMLElement): boolean {
    if (target.closest('[data-wiz-exit]')) {
      playUiSfx('ui_back');
      this.host.onCancel();
      return true;
    }

    const stepBtn = target.closest('[data-wiz-step]') as HTMLElement | null;
    if (stepBtn) {
      const n = Number(stepBtn.dataset.wizStep) as WizardStep;
      if (n === 4 && !this.driverName.trim()) {
        this.nameErr = true;
        this.step = 3;
        playUiSfx('ui_error');
        this.host.onRedraw();
        return true;
      }
      if (n >= 1 && n <= 4) this.goStep(n);
      return true;
    }

    const delBtn = target.closest('[data-wiz-del]') as HTMLElement | null;
    if (delBtn) {
      const i = Number(delBtn.dataset.wizDel);
      if (this.armedDel === i) {
        this.host.deleteSlot?.(i);
        this.armedDel = -1;
        playUiSfx('ui_back');
      } else {
        this.armedDel = i;
        playUiSfx('ui_click');
      }
      this.host.onRedraw();
      return true;
    }

    const pickBtn = target.closest('[data-wiz-pick]') as HTMLElement | null;
    if (pickBtn) {
      this.slot = Number(pickBtn.dataset.wizPick);
      playUiSfx('ui_confirm');
      this.goStep(2);
      return true;
    }

    const slotCard = target.closest('[data-wiz-slot]') as HTMLElement | null;
    if (slotCard) {
      this.slot = Number(slotCard.dataset.wizSlot);
      playUiSfx('ui_confirm');
      this.goStep(2);
      return true;
    }

    // Step 02 Creator controls
    const camBtn = target.closest('[data-cr-cam]') as HTMLElement | null;
    if (camBtn) {
      this.camPreset = camBtn.dataset.crCam as CreatorCamPreset;
      playUiSfx('ui_tab');
      this.sync();
      this.host.onRedraw();
      return true;
    }
    const poseBtn = target.closest('[data-cr-pose]') as HTMLElement | null;
    if (poseBtn) {
      this.pose = poseBtn.dataset.crPose as CreatorPose;
      playUiSfx('ui_click');
      this.sync();
      this.host.onRedraw();
      return true;
    }
    const wearBtn = target.closest('[data-cr-wear]') as HTMLElement | null;
    if (wearBtn) {
      this.previewWear = wearBtn.dataset.crWear as PreviewWear;
      playUiSfx('ui_click');
      this.sync();
      this.host.onRedraw();
      return true;
    }

    const skinBtn = target.closest('[data-cr-skin]') as HTMLElement | null;
    if (skinBtn) {
      this.look.skin = Number(skinBtn.dataset.crSkin);
      playUiSfx('ui_click');
      this.sync();
      this.host.onRedraw();
      return true;
    }
    const helBtn = target.closest('[data-cr-helmet]') as HTMLElement | null;
    if (helBtn) {
      this.look.helmet = Number(helBtn.dataset.crHelmet);
      playUiSfx('ui_click');
      this.sync();
      this.host.onRedraw();
      return true;
    }
    const strBtn = target.closest('[data-cr-stripe]') as HTMLElement | null;
    if (strBtn) {
      this.look.stripe = Number(strBtn.dataset.crStripe);
      if (this.look.stripeStyle === 0) this.look.stripeStyle = 1;
      playUiSfx('ui_click');
      this.sync();
      this.host.onRedraw();
      return true;
    }
    const styleBtn = target.closest('[data-cr-style]') as HTMLElement | null;
    if (styleBtn) {
      this.look.stripeStyle = Number(styleBtn.dataset.crStyle) as StripeStyle;
      playUiSfx('ui_click');
      this.sync();
      this.host.onRedraw();
      return true;
    }
    const visBtn = target.closest('[data-cr-visor]') as HTMLElement | null;
    if (visBtn) {
      this.look.visor = Number(visBtn.dataset.crVisor);
      playUiSfx('ui_click');
      this.sync();
      this.host.onRedraw();
      return true;
    }
    const outBtn = target.closest('[data-cr-outfit]') as HTMLElement | null;
    if (outBtn) {
      this.look.outfit = Number(outBtn.dataset.crOutfit);
      playUiSfx('ui_click');
      this.sync();
      this.host.onRedraw();
      return true;
    }

    const crAct = target.closest('[data-cr-act]') as HTMLElement | null;
    if (crAct) {
      const a = crAct.dataset.crAct;
      if (a === 'random') {
        this.look = randomLook();
        playUiSfx('ui_click');
        this.sync();
        this.host.onRedraw();
      } else if (a === 'reset') {
        this.look = { ...DEFAULT_LOOK };
        playUiSfx('ui_back');
        this.sync();
        this.host.onRedraw();
      } else if (a === 'next') {
        this.goStep(3);
      }
      return true;
    }

    // Step 03 Name & Seed
    if (target.closest('[data-wiz-randname]')) {
      this.driverName = this.randomName();
      this.nameErr = false;
      playUiSfx('ui_click');
      this.host.onRedraw();
      return true;
    }
    if (target.closest('[data-wiz-seedtog]')) {
      this.seedOpen = !this.seedOpen;
      playUiSfx(this.seedOpen ? 'ui_toggle_on' : 'ui_toggle_off');
      this.host.onRedraw();
      return true;
    }
    if (target.closest('[data-wiz-name-next]')) {
      if (!this.driverName.trim()) {
        this.nameErr = true;
        playUiSfx('ui_error');
        this.host.onRedraw();
        return true;
      }
      this.goStep(4);
      return true;
    }

    // Step 04 Difficulty
    const diffCard = target.closest('[data-wiz-diff]') as HTMLElement | null;
    if (diffCard) {
      this.difficulty = diffCard.dataset.wizDiff as Difficulty;
      playUiSfx('ui_click');
      this.host.onRedraw();
      return true;
    }

    return false;
  }

  handleInput(input: HTMLInputElement, container: HTMLElement): boolean {
    if (input.dataset.wizName === '1') {
      this.driverName = input.value.slice(0, 18);
      if (input.value !== this.driverName) input.value = this.driverName;
      this.nameErr = false;
      input.classList.remove('err');
      const cnt = container.querySelector('[data-nm-count]');
      if (cnt) cnt.textContent = `${this.driverName.length}/18`;
      const err = container.querySelector('[data-nm-err]');
      if (err) err.textContent = '';
      return true;
    }
    if (input.dataset.wizSeed === '1') {
      this.trip = input.value.replace(/\D/g, '').slice(0, 9);
      if (input.value !== this.trip) input.value = this.trip;
      return true;
    }
    return false;
  }

  handleBack(): void {
    if (this.step > 1) this.goStep((this.step - 1) as WizardStep);
    else {
      playUiSfx('ui_back');
      this.host.onCancel();
    }
  }

  handleEnter(): boolean {
    if (this.step === 2) {
      this.goStep(3);
      return true;
    }
    if (this.step === 3) {
      if (!this.driverName.trim()) {
        this.nameErr = true;
        playUiSfx('ui_error');
        this.host.onRedraw();
        return true;
      }
      this.goStep(4);
      return true;
    }
    if (this.step === 4) {
      this.submit();
      return true;
    }
    return false;
  }
}
