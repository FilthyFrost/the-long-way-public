/**
 * Unified Workbench Crafting UI (used by both the garage/roadside workshop bench and the portable van workbench):
 * - 5 balanced category tabs (全部 / 工具 / 汽配 / 房车家居 / 垂钓) keeping every single category <= 1.6 screens
 * - Search filter + "仅看可做" craftable-only toggle
 * - Explicit header labels (废料 / 元件 + 已掌握 X/39 + optional power/battery badge)
 * - Category SVG placeholders while 3D thumbnails render (0 blank gray squares), warm dark-gold thin scrollbar
 * - Chinese left-label right-value stat rows, valid bold 800 16px primary Craft button
 * - Read-only browsing when unpowered (clear reason on disabled button)
 * - Both ESC and E cleanly exit without triggering pause menu
 */
import { RECIPES, shortOf, type Recipe, type Stock } from '../../core/modcar/crafting';
import { MATERIAL_IDS, MATERIALS } from '../../core/modcar/items';
import { getActiveKeybinds } from '../keybinds';
import { iconSvg } from './cards';
import type { ItemCard } from './itemInfo';

export type CraftCategory = 'all' | 'tool' | 'car' | 'home' | 'fish';

export interface CraftRow {
  recipe: Recipe;
  open: boolean;
  name: string;
  icon: string | null;
  card: ItemCard;
  hits: number;
}

export interface CraftHost {
  readonly title?: string;
  readonly portable?: boolean;
  rows(): CraftRow[];
  stock(): Stock;
  craft(id: string): void;
  close(): void;
  /** When non-null, allows read-only browsing and shows this message on the disabled Craft button. */
  powerWhy?(): string | null;
  /** Optional status pill shown in the header (e.g. van alternator / battery level). */
  statusBadge?(): string | null;
  /** Optional hint flashed when Escape is pressed inside the workbench (Round 4 #9: only E exits). */
  onEscapeHint?(): void;
}

export const CRAFT_TABS: readonly { id: CraftCategory; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'tool', label: '工具' },
  { id: 'car', label: '汽配' },
  { id: 'home', label: '房车家居' },
  { id: 'fish', label: '垂钓' },
];

const FISH_RECIPE_IDS = new Set(['creel', 'spoon', 'rod_swift', 'rod_rack', 'rod_pro', 'rod_sea', 'rod_heron']);
const HOME_RECIPE_IDS = new Set([
  'cot',
  'wall_shelf',
  'pegboard',
  'rain_bucket',
  'coffee_machine',
  'van_bench',
  'fridge',
  'planter',
  'van_recycler',
  'hob',
  'locker',
]);

/** Categorize any recipe into one of the 4 concrete crafting groups (tool / car / home / fish). */
export function craftCategoryOf(r: Recipe): Exclude<CraftCategory, 'all'> {
  if (FISH_RECIPE_IDS.has(r.id)) return 'fish';
  if (HOME_RECIPE_IDS.has(r.id)) return 'home';
  if (r.makes.kind === 'part') return 'car';
  return 'tool';
}

const CSS = `
.mc-craft { position: absolute; right: 24px; top: 34px; bottom: 34px; width: 656px; display: flex; flex-direction: column; padding: 14px 18px 12px; pointer-events: auto; z-index: 8; }
.mc-craft .hd { display: flex; align-items: center; gap: 10px; padding-bottom: 9px; border-bottom: 1px solid var(--rule); }
.mc-craft .hd h3 { margin: 0; font-size: 21px; font-weight: 800; display: flex; align-items: center; gap: 8px; flex: 1; min-width: 0; }
.mc-craft .hd .cnt { font-size: 12.5px; font-weight: 700; padding: 2px 9px; border-radius: 999px; background: rgba(239,230,211,0.12); border: 1px solid rgba(239,230,211,0.28); color: var(--rim); white-space: nowrap; }
.mc-craft .hd .pwr { font-size: 12px; font-weight: 700; padding: 2px 9px; border-radius: 999px; background: rgba(127,209,107,0.16); border: 1px solid rgba(127,209,107,0.45); color: #a6ea92; white-space: nowrap; }
.mc-craft .hd .pwr.off { background: rgba(255,107,90,0.18); border-color: rgba(255,107,90,0.5); color: #ffb19c; }
.mc-craft .stock { display: flex; gap: 10px; flex: none; }
.mc-craft .stock span, .mc-craft .cost span { display: inline-flex; align-items: center; gap: 5px; font-weight: 700; font-size: 14px; font-family: var(--key-font), "PingFang SC", "Microsoft YaHei", sans-serif; }
.mc-craft .stock span { padding: 3px 9px; border-radius: 999px; background: rgba(0,0,0,0.34); border: 1px solid rgba(239,230,211,0.22); }
.mc-craft .stock em { font-style: normal; font-size: 12px; color: var(--tx-2); font-weight: 600; font-family: "PingFang SC","Microsoft YaHei",sans-serif; }
.mc-craft .stock svg { width: 18px; height: 18px; flex: none; }
.mc-craft .tabs { display: flex; align-items: center; gap: 6px; margin: 9px 0 7px; flex-wrap: wrap; }
.mc-craft .tabs button { padding: 5px 11px; border-radius: 999px; border: 2px solid rgba(239,230,211,0.38); background: rgba(255,255,255,0.06); color: #ece9e3; font-weight: 700; font-size: 13px; line-height: 1.15; font-family: inherit; cursor: pointer; transition: all 0.1s; }
.mc-craft .tabs button:hover { background: rgba(255,255,255,0.12); border-color: var(--rim); }
.mc-craft .tabs button.on { background: #f6f2ea; color: var(--ink); border-color: var(--ink); box-shadow: 0 2px 0 var(--ink); }
.mc-craft .tabs button .tc { opacity: 0.72; font-size: 11.5px; margin-left: 3px; font-family: var(--key-font); }
.mc-craft .tabs button.craftable { margin-left: auto; border-color: rgba(143,224,122,0.45); color: #c7f2bc; }
.mc-craft .tabs button.craftable.on { background: #7fd16b; color: var(--ink); border-color: var(--ink); }
.mc-craft .filter { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
.mc-craft .search { flex: 1; padding: 6px 11px; border-radius: 9px; border: 1.5px solid rgba(239,230,211,0.32); background: rgba(0,0,0,0.38); color: #fff; font-weight: 600; font-size: 13px; font-family: inherit; outline: none; }
.mc-craft .search::placeholder { color: var(--tx-3); }
.mc-craft .search:focus { border-color: var(--gold); }
.mc-craft .body { flex: 1; display: flex; gap: 14px; min-height: 0; }
.mc-craft .list { width: 282px; overflow-y: auto; display: flex; flex-direction: column; gap: 5px; padding-right: 6px; scrollbar-width: thin; scrollbar-color: rgba(233,193,74,0.52) rgba(255,255,255,0.06); }
.mc-craft .list::-webkit-scrollbar { width: 6px; }
.mc-craft .list::-webkit-scrollbar-track { background: rgba(255,255,255,0.05); border-radius: 999px; }
.mc-craft .list::-webkit-scrollbar-thumb { background: rgba(233,193,74,0.52); border-radius: 999px; }
.mc-craft .list::-webkit-scrollbar-thumb:hover { background: rgba(233,193,74,0.78); }
.mc-craft .row { display: flex; align-items: center; gap: 10px; padding: 6px 8px; border-radius: 10px; cursor: pointer; border: 2px solid transparent; transition: background 0.08s; }
.mc-craft .row:hover { background: rgba(255,255,255,0.08); }
.mc-craft .row.sel { background: rgba(233,193,74,0.14); border-color: rgba(233,193,74,0.78); }
.mc-craft .row img, .mc-craft .row .ph { width: 44px; height: 44px; flex: none; border-radius: 9px; background: rgba(255,255,255,0.07); object-fit: contain; }
.mc-craft .row .ph, .mc-craft .det .top .ph { display: flex; align-items: center; justify-content: center; border: 1.5px solid rgba(239,230,211,0.2); background: linear-gradient(135deg, rgba(239,230,211,0.08), rgba(233,193,74,0.05)); }
.mc-craft .row .ph svg { width: 22px; height: 22px; opacity: 0.78; }
.mc-craft .det .top .ph svg { width: 42px; height: 42px; opacity: 0.78; }
.mc-craft .row .nm { flex: 1; min-width: 0; font-size: 14px; font-weight: 700; line-height: 1.28; color: #fff; }
.mc-craft .row .nm .sub { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-top: 2px; font-weight: 500; font-size: 13px; font-family: inherit; color: var(--tx-2); }
.mc-craft .row .oktag { color: #8fe07a; font-size: 12px; font-weight: 700; flex: none; }
.mc-craft .row .short { color: #ff9a8a; }
.mc-craft .list .empty { padding: 18px 10px; text-align: center; font-size: 13.5px; color: var(--tx-2); }
.mc-craft .list .more { margin-top: 8px; padding: 8px 9px; border-top: 1px dashed var(--rule); font-size: 13px; line-height: 1.5; color: var(--tx-2); }
.mc-craft .det { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.mc-craft .det .top { display: flex; gap: 12px; align-items: center; }
.mc-craft .det .top img, .mc-craft .det .top .ph { width: 96px; height: 96px; flex: none; border-radius: 12px; background: rgba(255,255,255,0.07); object-fit: contain; }
.mc-craft .det h4 { margin: 0; font-size: 20px; font-weight: 800; }
.mc-craft .det .cat { color: var(--tx-2); font-size: 13px; margin-bottom: 2px; }
.mc-craft .det .stars { color: var(--gold); letter-spacing: 2px; font-size: 13.5px; }
.mc-craft .det .stars i { font-style: normal; color: rgba(255,255,255,0.25); }
.mc-craft .det .blurb { margin: 10px 0 8px; font-size: 13.5px; line-height: 1.55; color: #ece9e3; }
.mc-craft .det .rows { font-size: 13.5px; color: var(--tx-2); display: flex; flex-direction: column; gap: 5px; padding: 8px 0; border-top: 1px solid var(--rule); }
.mc-craft .det .rows .kv { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
.mc-craft .det .rows .kv span { color: var(--tx-2); }
.mc-craft .det .rows .kv b { color: #fff; font-weight: 700; text-align: right; }
.mc-craft .det .need { margin-top: auto; padding-top: 10px; border-top: 1px solid var(--rule); }
.mc-craft .det .need .lbl { font-size: 13px; color: var(--tx-2); margin-bottom: 6px; }
.mc-craft .det .cost { display: flex; gap: 12px; flex-wrap: wrap; margin-bottom: 11px; }
.mc-craft .det .cost svg { width: 20px; height: 20px; }
.mc-craft .det .cost .have { font-weight: 500; font-size: 13px; font-family: inherit; color: var(--tx-2); margin-left: 3px; }
.mc-craft .det .cost span.short { color: #ff8f80; }
.mc-craft .det .cost span.ok { color: #a6ea92; }
.mc-craft .det button.go { width: 100%; padding: 11px 14px; border-radius: 12px; border: 3px solid var(--ink); background: #e9c14a; color: var(--ink); box-shadow: 0 4px 0 var(--ink); font-weight: 800; font-size: 16px; line-height: 1.2; font-family: inherit; cursor: pointer; transition: background 0.1s; }
.mc-craft .det button.go:hover:not(:disabled) { background: #f2d061; }
.mc-craft .det button.go:disabled { background: rgba(255,255,255,0.12); color: #cfcbc4; border-color: rgba(239,230,211,0.35); box-shadow: none; cursor: default; }
.mc-craft .ft { display: flex; align-items: center; justify-content: space-between; margin-top: 9px; padding-top: 8px; border-top: 1px solid var(--rule); font-size: 13px; color: var(--tx-2); }
.mc-craft .ft b { display: inline-flex; align-items: center; justify-content: center; min-width: 22px; height: 22px; margin: 0 2px; padding: 0 5px; border-radius: 6px; background: #f6f2ea; color: var(--ink); border: 2px solid var(--ink); font: 700 12px/1 var(--key-font); }
.mc-craft .ft button.leave { display: inline-flex; align-items: center; gap: 5px; padding: 5px 12px; border-radius: 9px; border: 2px solid var(--ink); background: #f6f2ea; color: var(--ink); box-shadow: 0 2px 0 var(--ink); font-weight: 700; font-size: 13px; line-height: 1.1; font-family: inherit; cursor: pointer; }
.mc-craft .ft button.leave:hover { background: #e9c14a; }
`;

/** the materials' little pictures: a cog for scrap, a chip with its legs for components (in their colours) */
export function materialIcon(m: (typeof MATERIAL_IDS)[number]): string {
  const c = `#${MATERIALS[m].hex.toString(16).padStart(6, '0')}`;
  if (m === 'scrap') return `<svg viewBox="0 0 24 24"><path fill="${c}" stroke="#17120f" stroke-width="1.6" d="M10.4 2h3.2l.5 2.6 1.9.8 2.2-1.5 2.3 2.3-1.5 2.2.8 1.9 2.6.5v3.2l-2.6.5-.8 1.9 1.5 2.2-2.3 2.3-2.2-1.5-1.9.8-.5 2.6h-3.2l-.5-2.6-1.9-.8-2.2 1.5-2.3-2.3 1.5-2.2-.8-1.9L2 13.6v-3.2l2.6-.5.8-1.9-1.5-2.2 2.3-2.3 2.2 1.5 1.9-.8z"/><circle cx="12" cy="12" r="3.2" fill="#17120f"/></svg>`;
  return `<svg viewBox="0 0 24 24"><path fill="${c}" stroke="#17120f" stroke-width="1.6" stroke-linejoin="round" d="M7 7h10v10H7z"/><path d="M10 7V3m4 4V3m-4 18v-4m4 4v-4M7 10H3m4 4H3m18-4h-4m4 4h-4" stroke="#17120f" stroke-width="1.6" stroke-linecap="round" fill="none"/><path d="M10 10h4v4h-4z" fill="#17120f" opacity="0.35"/></svg>`;
}

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

export class CraftUi {
  private readonly el: HTMLDivElement;
  private sel = '';
  private tab: CraftCategory = 'all';
  private onlyCraftable = false;
  private query = '';
  private shown = false;
  private key0 = '';
  private refreshT = 0;

  constructor(
    root: HTMLElement,
    private readonly host: CraftHost,
  ) {
    if (!document.getElementById('mc-craft-css')) {
      const st = document.createElement('style');
      st.id = 'mc-craft-css';
      st.textContent = CSS;
      document.head.appendChild(st);
    }
    this.el = document.createElement('div');
    this.el.className = 'mc-craft mc-frame';
    this.el.style.display = 'none';
    root.appendChild(this.el);
    this.el.addEventListener(
      'wheel',
      (e) => {
        const list = this.el.querySelector('.list') as HTMLElement | null;
        if (list && list.contains(e.target as Node)) return;
        e.preventDefault();
        this.move(e.deltaY > 0 ? 1 : -1);
      },
      { passive: false },
    );
  }

  get open(): boolean {
    return this.shown;
  }

  show(): void {
    this.shown = true;
    this.el.style.display = '';
    const rows = this.visible();
    if (!rows.some((r) => r.recipe.id === this.sel)) this.sel = rows[0]?.recipe.id ?? '';
    this.key0 = '';
    this.draw();
  }

  hide(): void {
    this.shown = false;
    this.el.style.display = 'none';
  }

  /** Refresh faster while visible thumbnails are still streaming in, then relax to 0.25 s. */
  update(dt: number): void {
    if (!this.shown) return;
    this.refreshT -= dt;
    if (this.refreshT > 0) return;
    const rows = this.visible();
    const pending = rows.some((r) => !r.icon);
    this.refreshT = pending ? 0.08 : 0.25;
    this.draw();
  }

  key(code: string): boolean {
    if (!this.shown) return false;
    const kb = getActiveKeybinds();
    // Strictly E (useSecondary) exits workbench (Round 4 #9); Escape is consumed without closing.
    if (code === 'Escape') {
      this.host.onEscapeHint?.();
      return true;
    }
    if (kb.matches(code, 'useSecondary')) {
      this.host.close();
      return true;
    }
    if (kb.matches(code, 'inventoryTab')) return true;
    if (kb.matches(code, 'moveForward') || code === 'ArrowUp') this.move(-1);
    else if (kb.matches(code, 'moveBack') || code === 'ArrowDown') this.move(1);
    else if (kb.matches(code, 'moveLeft') || code === 'ArrowLeft') this.stepTab(-1);
    else if (kb.matches(code, 'moveRight') || code === 'ArrowRight') this.stepTab(1);
    else if (code === 'Enter' || kb.matches(code, 'jump')) this.make();
    else return false;
    return true;
  }

  private allOpen(): CraftRow[] {
    return this.host.rows().filter((r) => r.open);
  }

  /** Filtered rows for active category tab, craftable-only toggle, and search query. */
  private visible(): CraftRow[] {
    const stock = this.host.stock();
    const q = this.query.trim().toLowerCase();
    return this.allOpen().filter((r) => {
      if (this.tab !== 'all' && craftCategoryOf(r.recipe) !== this.tab) return false;
      if (this.onlyCraftable && shortOf(stock, r.recipe.cost)) return false;
      if (q && !r.name.toLowerCase().includes(q) && !r.recipe.name.en.toLowerCase().includes(q) && !r.card.cat.toLowerCase().includes(q)) return false;
      return true;
    });
  }

  private stepTab(dir: -1 | 1): void {
    const idx = CRAFT_TABS.findIndex((t) => t.id === this.tab);
    this.tab = CRAFT_TABS[(idx + dir + CRAFT_TABS.length) % CRAFT_TABS.length].id;
    const rows = this.visible();
    if (!rows.some((r) => r.recipe.id === this.sel)) this.sel = rows[0]?.recipe.id ?? '';
    this.key0 = '';
    this.draw();
  }

  private move(d: number): void {
    const rows = this.visible();
    if (!rows.length) return;
    const i = Math.max(0, rows.findIndex((r) => r.recipe.id === this.sel));
    this.sel = rows[(i + d + rows.length) % rows.length].recipe.id;
    this.draw();
  }

  private make(): void {
    if (this.host.powerWhy?.()) return;
    const r = this.visible().find((x) => x.recipe.id === this.sel);
    if (!r || !r.open || shortOf(this.host.stock(), r.recipe.cost)) return;
    this.host.craft(r.recipe.id);
    this.key0 = '';
    this.draw();
  }

  private costHtml(cost: Recipe['cost'], stock: Stock, have = false): string {
    return MATERIAL_IDS.filter((m) => (cost[m] ?? 0) > 0)
      .map((m) => {
        const need = cost[m] ?? 0;
        const owned = stock[m] ?? 0;
        const cls = owned < need ? 'short' : 'ok';
        return `<span class="${cls}">${materialIcon(m)}${MATERIALS[m].name.zh} ${need}${have ? `<span class="have">/${owned} ${owned >= need ? '✓' : ''}</span>` : ''}</span>`;
      })
      .join('');
  }

  private draw(): void {
    const all = this.allOpen();
    const stock = this.host.stock();
    const powerWhy = this.host.powerWhy?.() ?? null;
    const badge = this.host.statusBadge?.() ?? (powerWhy ? '断电·只读浏览' : null);
    const rows = this.visible();
    const sel = rows.find((r) => r.recipe.id === this.sel) ?? rows[0] ?? null;
    if (sel && sel.recipe.id !== this.sel) this.sel = sel.recipe.id;
    const kb = getActiveKeybinds();
    const key = JSON.stringify([
      this.sel,
      this.tab,
      this.onlyCraftable,
      this.query,
      powerWhy,
      badge,
      stock,
      kb.revision,
      all.length,
      rows.map((r) => [r.recipe.id, !!r.icon]),
    ]);
    if (key === this.key0) return;
    this.key0 = key;
    const prevSearch = this.el.querySelector('input.search') as HTMLInputElement | null;
    const searchFocused = !!prevSearch && document.activeElement === prevSearch;
    const searchPos = prevSearch?.selectionStart ?? this.query.length;
    const listScroll = (this.el.querySelector('.list') as HTMLElement | null)?.scrollTop ?? 0;

    const counts: Record<CraftCategory, number> = { all: all.length, tool: 0, car: 0, home: 0, fish: 0 };
    for (const r of all) counts[craftCategoryOf(r.recipe)]++;

    const thumb = (r: CraftRow): string =>
      r.icon ? `<img src="${r.icon}" alt="">` : `<div class="ph" aria-hidden="true">${iconSvg(r.card.icon, '#efe6d3')}</div>`;
    const stars = (n: number): string => (n > 0 ? `<div class="stars">${'★'.repeat(n)}<i>${'★'.repeat(5 - n)}</i></div>` : '');
    const short = sel ? shortOf(stock, sel.recipe.cost) : null;
    const kW = esc(kb.labelOf('moveForward'));
    const kS = esc(kb.labelOf('moveBack'));
    const kA = esc(kb.labelOf('moveLeft'));
    const kD = esc(kb.labelOf('moveRight'));
    const kE = esc(kb.labelOf('useSecondary'));
    const title = this.host.title ?? '工作台';
    const goDisabled = !sel || !!powerWhy || !!short;
    const goLabel = !sel
      ? '无可制作项目'
      : powerWhy
        ? powerWhy
        : short
          ? `材料不够：还差 ${short.n} ${MATERIALS[short.mat].name.zh}`
          : this.host.portable
            ? '立即制作 (Enter)'
            : '制作 (Enter)';

    const tabsHtml =
      CRAFT_TABS.map(
        (t) =>
          `<button type="button" class="${this.tab === t.id ? 'on' : ''}" data-tab="${t.id}">${t.label}<span class="tc">${counts[t.id]}</span></button>`,
      ).join('') +
      `<button type="button" class="craftable ${this.onlyCraftable ? 'on' : ''}" data-craftable="1">${this.onlyCraftable ? '✓ 仅看可做' : '仅看可做'}</button>`;

    const detailRows = sel
      ? [
          ...sel.card.rows.slice(0, 4),
          ...(!this.host.portable ? [{ label: '锤击次数', value: `${sel.hits} 下` }] : []),
        ]
      : [];

    this.el.innerHTML = `
      <div class="hd">
        <h3>${esc(title)}<span class="cnt">已掌握 ${all.length}/${RECIPES.length}</span>${badge ? `<span class="pwr ${powerWhy ? 'off' : ''}">${esc(badge)}</span>` : ''}</h3>
        <div class="stock">${MATERIAL_IDS.map((m) => `<span title="${MATERIALS[m].name.zh}">${materialIcon(m)}<em>${MATERIALS[m].name.zh}</em>${stock[m] ?? 0}</span>`).join('')}</div>
      </div>
      <div class="tabs">${tabsHtml}</div>
      <div class="filter"><input type="text" class="search" placeholder="搜索蓝图名称或分类..." value="${esc(this.query)}" /></div>
      <div class="body">
        <div class="list">${
          rows.length
            ? rows
                .map((r) => {
                  const s = shortOf(stock, r.recipe.cost);
                  return `<div class="row ${r.recipe.id === sel?.recipe.id ? 'sel' : ''}" data-id="${r.recipe.id}">${thumb(r)}<div class="nm">${esc(r.name)}<div class="sub"><span class="${s ? 'short' : ''}">${this.costPlain(r.recipe.cost)}</span>${s ? '' : '<span class="oktag">✓ 可做</span>'}</div></div></div>`;
                })
                .join('')
            : `<div class="empty">${this.onlyCraftable ? '当前分类下没有材料足够的配方' : '没有匹配的蓝图'}</div>`
        }<div class="more">路上找到图纸，拿在手里按 ${kE} 学会，这里就多一样。</div></div>
        <div class="det">${
          sel
            ? `<div class="top">${thumb(sel)}<div><div class="cat">${esc(sel.card.cat)}</div><h4>${esc(sel.name)}</h4>${stars(sel.card.stars)}</div></div>
          <div class="blurb">${esc(sel.card.blurb)}</div>
          ${detailRows.length ? `<div class="rows">${detailRows.map((r) => `<div class="kv"><span>${esc(r.label)}</span><b>${esc(r.value)}</b></div>`).join('')}</div>` : ''}
          <div class="need"><div class="lbl">${this.host.portable ? '所需材料 · 车载直出（无需敲打）' : `所需材料 · 敲 ${sel.hits} 下完成`}</div><div class="cost">${this.costHtml(sel.recipe.cost, stock, true)}</div>
          <button type="button" class="go" ${goDisabled ? 'disabled' : ''}>${esc(goLabel)}</button></div>`
            : `<div class="blurb">请选择左侧蓝图查看详情。</div>`
        }</div>
      </div>
      <div class="ft"><span><b>${kW}</b><b>${kS}</b> 选 · <b>${kA}</b><b>${kD}</b> 切分类 · <b>${kE}</b> 离开</span><button type="button" class="leave">离开 (${kE})</button></div>`;

    const list = this.el.querySelector('.list') as HTMLElement;
    list.scrollTop = listScroll;
    const picked = list.querySelector('.row.sel') as HTMLElement | null;
    if (picked && (picked.offsetTop < list.scrollTop || picked.offsetTop + picked.offsetHeight > list.scrollTop + list.clientHeight)) {
      list.scrollTop = Math.max(0, picked.offsetTop - 44);
    }

    this.el.querySelectorAll<HTMLButtonElement>('.tabs button[data-tab]').forEach((b) =>
      b.addEventListener('click', () => {
        this.tab = (b.dataset.tab as CraftCategory) || 'all';
        const nextRows = this.visible();
        if (!nextRows.some((r) => r.recipe.id === this.sel)) this.sel = nextRows[0]?.recipe.id ?? '';
        this.key0 = '';
        this.draw();
      }),
    );
    this.el.querySelector<HTMLButtonElement>('.tabs button[data-craftable]')?.addEventListener('click', () => {
      this.onlyCraftable = !this.onlyCraftable;
      const nextRows = this.visible();
      if (!nextRows.some((r) => r.recipe.id === this.sel)) this.sel = nextRows[0]?.recipe.id ?? '';
      this.key0 = '';
      this.draw();
    });
    const search = this.el.querySelector<HTMLInputElement>('input.search');
    if (search) {
      if (searchFocused) {
        search.focus();
        try { search.setSelectionRange(searchPos, searchPos); } catch { /* ignore */ }
      }
      search.addEventListener('input', () => {
        this.query = search.value;
        this.key0 = '';
        this.draw();
      });
      search.addEventListener('keydown', (e) => {
        if (e.code === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          if (this.query) {
            this.query = '';
            this.key0 = '';
            this.draw();
          } else {
            search.blur();
          }
        }
      });
    }
    this.el.querySelectorAll('.row').forEach((b) =>
      b.addEventListener('click', () => {
        this.sel = (b as HTMLElement).dataset.id ?? '';
        this.draw();
      }),
    );
    this.el.querySelector('button.go')?.addEventListener('click', () => this.make());
    this.el.querySelector('button.leave')?.addEventListener('click', () => this.host.close());
  }

  private costPlain(cost: Recipe['cost']): string {
    return MATERIAL_IDS.filter((m) => (cost[m] ?? 0) > 0)
      .map((m) => `${cost[m]} ${MATERIALS[m].name.zh}`)
      .join(' · ');
  }

  dispose(): void {
    this.el.remove();
  }
}
