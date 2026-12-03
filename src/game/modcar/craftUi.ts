/**
 * Warm Hand-Drawn Cel-Ink Full-Screen Open-Stage Workbench UI
 * (shared by garage/roadside workshop benches and portable van workbench):
 *  - Full-screen transparent showcase stage leaving the central 46% open for the real 3D item model
 *    with LMB drag rotation (`onPreviewDrag`) and live recipe preview selection (`onSelect`).
 *  - Warm hand-drawn cel-ink aesthetic: dark smoky charcoal-brown surfaces, 10-12px rounded corners,
 *    cream `#efe6d3` rim + `#17120f` ink outline + grounded cartoon drop shadow, warm honey-gold
 *    `#e9c14a` / parchment `#f6f2ea` highlights and tactile rounded keycaps.
 *  - Top-left floating breadcrumb + top-right large tabular stock counts.
 *  - Left borderless details: title + weight + divider + concise <=22-char 1-line blurb,
 *    anchored above centered iconized cost + full-width warm honey-gold primary CRAFT CTA.
 *  - Right catalog: rounded search + craftable-only checkbox + 5 tabs (linear SVG + 2-char label)
 *    + warm cel-ink list card with borderless 48x48 transparent 3D renders and iconized costs.
 *  - Strictly E (useSecondary) or clicking bottom-right `返回 [E]` exits; Escape triggers `ui_error` + hint.
 *  - Zero mouse-hover SFX; deliberate keyboard (↑↓ / W S) & wheel ticks play subtle `ui_hover_recipe`.
 */
import { RECIPES, shortOf, type Recipe, type Stock } from '../../core/modcar/crafting';
import { MATERIAL_IDS, MATERIALS } from '../../core/modcar/items';
import { getActiveKeybinds } from '../keybinds';
import { iconSvg } from './cards';
import type { ItemCard } from './itemInfo';
import { playUiSfx, uiAudio } from './uiAudio';

export type CraftCategory = 'all' | 'tool' | 'car' | 'home' | 'fish';

export interface CraftRow {
  recipe: Recipe;
  open: boolean;
  name: string;
  icon: string | null;
  card: ItemCard;
  hits: number;
  mass?: number;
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
  /** Optional status pill shown in the header breadcrumb (e.g. van alternator / battery level). */
  statusBadge?(): string | null;
  /** Optional hint flashed when Escape is pressed inside the workbench (strictly only E exits). */
  onEscapeHint?(): void;
  /** Notified whenever the selected blueprint changes (drives live 3D workbench preview model). */
  onSelect?(recipeId: string | null): void;
  /** Notified when the player drags LMB across the open center 3D stage to inspect the model. */
  onPreviewDrag?(dx: number, dy: number): void;
}

export const CRAFT_TABS: readonly { id: CraftCategory; label: string; en: string }[] = [
  { id: 'all', label: '全部', en: 'ALL' },
  { id: 'tool', label: '工具', en: 'TOOL' },
  { id: 'car', label: '汽配', en: 'CAR' },
  { id: 'home', label: '房车', en: 'RV' },
  { id: 'fish', label: '垂钓', en: 'FISH' },
];

const TAB_ICONS: Record<CraftCategory, string> = {
  all: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.4"/><rect x="14" y="3" width="7" height="7" rx="1.4"/><rect x="3" y="14" width="7" height="7" rx="1.4"/><rect x="14" y="14" width="7" height="7" rx="1.4"/></svg>',
  tool: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a4.5 4.5 0 0 0-6.2 6.2L3 18l3 3 5.5-5.5a4.5 4.5 0 0 0 6.2-6.2l-2.6 2.6-2.2-2.2 2.6-2.6z"/></svg>',
  car: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 13l2-5h14l2 5v5h-2v-2H5v2H3v-5z"/><circle cx="7.5" cy="14" r="1.4"/><circle cx="16.5" cy="14" r="1.4"/></svg>',
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M9.5 20v-6h5v6"/></svg>',
  fish: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12c3.2-4.2 8.2-5 13-1.6L21 7v10l-5-3.4C11.2 17 6.2 16.2 3 12z"/><circle cx="8" cy="11.2" r="1" fill="currentColor" stroke="none"/></svg>',
};

const WEIGHT_ICON =
  '<svg class="wt-ic" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 3a3.5 3.5 0 0 0-3.5 3.5c0 .7.2 1.35.56 1.9L6.4 9.5 4 20h16l-2.4-10.5-2.66-1.1c.36-.55.56-1.2.56-1.9A3.5 3.5 0 0 0 12 3zm0 2a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3z"/></svg>';

const SEARCH_ICON =
  '<svg class="srch-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/></svg>';

/** Concise <=24-char Chinese & crisp English 1-line workbench descriptions for all 40 blueprints. */
export const CRAFT_BLURBS: Readonly<Record<string, { readonly zh: string; readonly en: string }>> = {
  scraper_1: { zh: '轻便宽口塑料铲，刮除车身泥壳与积雪。', en: 'Wide plastic scraper for mud crust and snow.' },
  crowbar: { zh: '钢制撬棍，强行撬开锁闭木箱与生锈车门。', en: 'Steel crowbar to pry locked crates and jammed doors.' },
  jerrycan: { zh: '20升铁质备用油桶，随车储运汽油。', en: '20L steel jerrycan for carrying spare petrol.' },
  battery: { zh: '便携干电池，随时为头灯与小型电器补电。', en: 'Portable battery cell for headlamps and gadgets.' },
  roof_rack: { zh: '车顶拓展货架，稳固装载额外行李与工具。', en: 'Roof cargo rack to haul extra gear overhead.' },
  ladder: { zh: '车尾攀爬铁梯，轻松登顶取放车顶物资。', en: 'Rear steel ladder for easy roof rack access.' },
  grinder: { zh: '电动角磨机，高速去除车身顽固老锈与厚垢。', en: 'Power grinder that strips heavy rust and scale.' },
  polisher: { zh: '电动抛光机，令翻新后的车身漆面重现光泽。', en: 'Power polisher to restore clean glossy paint.' },
  bat_std: { zh: '12V 标准车载启动电瓶，稳定供电启车。', en: 'Standard 12V starter battery for reliable ignition.' },
  rad_std: { zh: '标准散热水箱，防止引擎长途爬坡过热。', en: 'Standard radiator to keep engine temps stable.' },
  cot: { zh: '便携行军折叠床，车内或营地随时躺下休整。', en: 'Folding camp cot to sleep and recover anywhere.' },
  wall_shelf: { zh: '车厢壁挂层板，井然有序摆放随手小件。', en: 'Wall-mounted cabin shelf for tidy small storage.' },
  pegboard: { zh: '金属洞洞挂板，将常用工具整齐挂上车壁。', en: 'Metal pegboard to hang everyday tools on cabin walls.' },
  tire_kit: { zh: '随车补胎工具包，路边迅速修补漏气轮胎。', en: 'Roadside tyre repair kit for quick puncture fixes.' },
  bat_repair: { zh: '修复老化电瓶永久上限，恢复一半储能容量。', en: 'Restores +50% permanent max capacity on aged batteries.' },
  rain_bucket: { zh: '户外接雨储水桶，雨天自动收集洁净淡水。', en: 'Outdoor bucket that collects fresh rain water.' },
  coffee_machine: { zh: '车载浓缩咖啡机，随时冲煮提神热咖啡。', en: 'Cabin espresso brewer for hot energy-boosting coffee.' },
  moto_rack: { zh: '车尾重型托架，随房车捎带一辆越野摩托。', en: 'Heavy rear carrier rack to haul a motorbike.' },
  van_bench: { zh: '车厢便携工作台，接通车电即可路上直接制作。', en: 'Portable van workbench powered by vehicle electricity.' },
  engine_kit: { zh: '引擎急救修理包，路边快速恢复受损发动机。', en: 'Field engine repair kit for roadside breakdowns.' },
  rad_big: { zh: '高效加大散热水箱，极端气候下稳压控温。', en: 'Oversized radiator built for heavy loads and heat.' },
  creel: { zh: '编织保鲜鱼篓，盛放钓获并大幅延缓变质。', en: 'Woven fishing creel that keeps catches fresh longer.' },
  spoon: { zh: '金属反光亮片拟饵，专攻大体型掠食鱼类。', en: 'Flashy metal spoon lure for aggressive predator fish.' },
  fridge: { zh: '复古车载电冰箱，通电冷藏食材持久保鲜。', en: 'Powered cabin fridge to chill food and drinks.' },
  bat_house: { zh: '大容量生活电瓶，支撑全车冰箱与电器运转。', en: 'Deep-cycle house battery for cabin appliances.' },
  hitch_ball: { zh: '车尾重型拖车球钩，用于挂接拖车与牵引。', en: 'Heavy tow hitch ball for hauling trailers.' },
  rod_swift: { zh: '轻量化碳素路亚竿，抛投更远、手感灵敏。', en: 'Lightweight carbon rod with long, crisp casts.' },
  planter: { zh: '车载三槽种植箱，旅途中持续培育新鲜作物。', en: 'Three-slot cabin planter to grow fresh crops on tour.' },
  charger: { zh: '便携电瓶充电机，为亏电蓄电池快速补能。', en: 'Portable battery charger to revive depleted cells.' },
  wheel_road: { zh: '钢圈搭配公路胎，立即可装的完整备用车轮。', en: 'Complete steel rim and road tyre ready to bolt on.' },
  van_recycler: { zh: '紧凑车载拆解机，路上随时将废品化为材料。', en: 'Compact van recycler turning junk into materials.' },
  roof_solar: { zh: '车顶光伏发电板，晴天持续为电瓶免费充电。', en: 'Roof solar panel recharging batteries in daylight.' },
  hob: { zh: '车厢电热电磁炉，无明火快速烹制暖身热餐。', en: 'Electric induction hob for hot meals inside your van.' },
  shovel: { zh: '锰钢挖掘铁锹，掘开土堆寻找埋藏物资箱。', en: 'Hardened shovel to dig up buried road caches.' },
  rod_rack: { zh: '车壁专属挂竿架，稳妥收纳多支长短钓竿。', en: 'Cabin wall rack neatly storing multiple fishing rods.' },
  rod_pro: { zh: '高韧碳纤维专业竿，轻松驾驭猛烈挣扎的大鱼。', en: 'Pro carbon rod engineered to tame strong fighters.' },
  metal_detector: { zh: '手持脉冲探测仪，声光指引地下隐藏金属宝箱。', en: 'Pulse metal detector pinpointing buried loot caches.' },
  locker: { zh: '车厢双门铁皮柜，大容量封闭收纳贵重物资。', en: 'Double-door cabin cupboard for high-capacity storage.' },
  rod_sea: { zh: '重型远投海钓竿，专为深水巨物与湖霸打造。', en: 'Heavy boat rod built for deep-water trophy giants.' },
  rod_heron: { zh: '珍稀荧光夜钓名竿，暗夜水域诱鱼率倍增。', en: 'Rare night-glow rod prized for after-dark trophy bites.' },
};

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
/* Warm Hand-Drawn Cel-Ink Full-Screen Open Stage Workbench */
.mc-craft {
  position: absolute;
  inset: 0;
  z-index: 8;
  display: flex;
  flex-direction: column;
  pointer-events: none;
  user-select: none;
  color: #fffbf2;
  background:
    linear-gradient(180deg, rgba(14,12,10,0.68) 0%, rgba(14,12,10,0.16) 15%, transparent 26%, transparent 82%, rgba(14,12,10,0.62) 100%),
    linear-gradient(90deg, rgba(14,12,10,0.78) 0%, rgba(14,12,10,0.42) 24%, transparent 36%, transparent 62%, rgba(14,12,10,0.44) 74%, rgba(14,12,10,0.82) 100%);
}
.mc-craft .stage {
  position: absolute;
  inset: 0;
  z-index: 1;
  pointer-events: auto;
  cursor: grab;
}
.mc-craft .stage.dragging { cursor: grabbing; }
.mc-craft .stage-hint {
  position: absolute;
  left: 50%;
  bottom: 22px;
  transform: translateX(-50%);
  padding: 6px 16px;
  font-size: 15px;
  font-weight: 600;
  letter-spacing: 0.08em;
  color: rgba(239,230,211,0.78);
  text-shadow: 0 1px 4px rgba(0,0,0,0.85);
  pointer-events: none;
}

/* Top Floating Breadcrumb & Stock Readout */
.mc-craft .hd {
  position: relative;
  z-index: 3;
  flex: none;
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  padding: 20px 32px 10px;
  pointer-events: none;
}
.mc-craft .hd-l {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}
.mc-craft .hd h3 {
  margin: 0;
  font-size: 29px;
  font-weight: 800;
  letter-spacing: 0.08em;
  line-height: 1.1;
  color: #ffffff;
  text-shadow: 0 2px 0 rgba(10,8,6,0.72), 0 3px 12px rgba(0,0,0,0.62);
  display: flex;
  align-items: baseline;
  gap: 10px;
}
.mc-craft .hd h3 .crumb-dim {
  font-weight: 600;
  color: rgba(239,230,211,0.62);
}
.mc-craft .hd h3 .crumb-sep {
  font-weight: 500;
  color: rgba(233,193,74,0.58);
}
.mc-craft .hd h3 .cnt {
  margin-left: 8px;
  font-size: 16px;
  font-weight: 700;
  letter-spacing: 0.04em;
  color: rgba(239,230,211,0.78);
  font-family: var(--key-font), "PingFang SC", "Microsoft YaHei", sans-serif;
}
.mc-craft .hd h3 .pwr {
  margin-left: 8px;
  padding: 3px 13px;
  border-radius: 999px;
  font-size: 15px;
  font-weight: 700;
  letter-spacing: 0.04em;
  border: 2px solid #8be39a;
  background: rgba(20,30,22,0.78);
  color: #c7f7ce;
  box-shadow: 0 2px 0 var(--ink);
}
.mc-craft .hd h3 .pwr.off {
  border-color: #ff8e7d;
  background: rgba(42,18,15,0.84);
  color: #ffc1b8;
}
.mc-craft .hd-rule {
  width: 344px;
  height: 3px;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--gold) 0%, rgba(239,230,211,0.34) 68%, transparent 100%);
}
.mc-craft .stock {
  display: flex;
  align-items: center;
  gap: 28px;
  pointer-events: auto;
}
.mc-craft .stock span {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-size: 30px;
  font-weight: 800;
  line-height: 1;
  color: #ffffff;
  font-family: var(--key-font), "PingFang SC", "Microsoft YaHei", sans-serif;
  font-variant-numeric: tabular-nums;
  text-shadow: 0 2px 0 rgba(10,8,6,0.75), 0 2px 8px rgba(0,0,0,0.75);
}
.mc-craft .stock em {
  font-style: normal;
  font-size: 16px;
  font-weight: 700;
  color: rgba(239,230,211,0.82);
  font-family: "PingFang SC", "Microsoft YaHei", sans-serif;
}
.mc-craft .stock svg {
  width: 30px;
  height: 30px;
  flex: none;
  filter: drop-shadow(0 2px 4px rgba(0,0,0,0.65));
}

/* Main 3-Zone Open Stage Body: Left Details | Center Open 3D Showcase | Right Catalog */
.mc-craft .body {
  position: relative;
  z-index: 3;
  flex: 1;
  min-height: 0;
  display: flex;
  align-items: stretch;
  justify-content: space-between;
  padding: 16px 32px 22px;
  pointer-events: none;
}

/* Left Borderless Details + Bottom Warm Honey-Gold CRAFT CTA */
.mc-craft .det {
  width: 344px;
  flex: none;
  display: flex;
  flex-direction: column;
  pointer-events: none;
  padding-top: 6px;
}
.mc-craft .det .top {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 12px;
  border-bottom: 2px solid rgba(239,230,211,0.36);
}
.mc-craft .det h4 {
  margin: 0;
  font-size: 29px;
  font-weight: 800;
  letter-spacing: 0.03em;
  color: #ffffff;
  text-shadow: 0 2px 0 rgba(10,8,6,0.75), 0 2px 10px rgba(0,0,0,0.75);
}
.mc-craft .det .wt {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: none;
  font-size: 18px;
  font-weight: 700;
  color: var(--rim);
  font-family: var(--key-font), "PingFang SC", "Microsoft YaHei", sans-serif;
  font-variant-numeric: tabular-nums;
  text-shadow: 0 1px 6px rgba(0,0,0,0.85);
}
.mc-craft .det .wt .wt-ic {
  width: 20px;
  height: 20px;
  color: var(--rim);
}
.mc-craft .det .blurb {
  margin: 14px 0 0;
  font-size: 17px;
  font-weight: 500;
  line-height: 1.65;
  color: #f6f0e4;
  text-shadow: 0 1px 6px rgba(0,0,0,0.9);
}
.mc-craft .det .need {
  margin-top: auto;
  pointer-events: auto;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 14px;
}
.mc-craft .det .cost {
  display: flex;
  align-items: center;
  justify-content: center;
  align-self: center;
  gap: 24px;
  min-height: 46px;
  padding: 7px 24px;
  border-radius: 999px;
  background: rgba(16,14,12,0.76);
  border: 2px solid rgba(239,230,211,0.38);
  box-shadow: 0 0 0 2px var(--ink), 0 4px 12px rgba(0,0,0,0.48);
}
.mc-craft .det .cost:empty {
  display: none;
}
.mc-craft .det .cost span {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-size: 30px;
  font-weight: 800;
  line-height: 1;
  font-family: var(--key-font), "PingFang SC", "Microsoft YaHei", sans-serif;
  font-variant-numeric: tabular-nums;
  text-shadow: 0 2px 0 rgba(10,8,6,0.85), 0 2px 8px rgba(0,0,0,0.85);
}
.mc-craft .det .cost svg {
  width: 34px;
  height: 34px;
  flex: none;
  filter: drop-shadow(0 2px 3px rgba(0,0,0,0.7));
}
.mc-craft .det .cost span.ok { color: #fffbf2; }
.mc-craft .det .cost span.short { color: #ff8878; }
.mc-craft .det .go-wrap {
  width: 100%;
}
.mc-craft .det button.go {
  width: 100%;
  min-height: 60px;
  padding: 14px 20px;
  border-radius: 12px;
  border: 2.5px solid var(--ink);
  background: linear-gradient(180deg, #f3d77c 0%, #e9c14a 54%, #d9a737 100%);
  color: var(--ink);
  font-weight: 800;
  font-size: 22px;
  letter-spacing: 0.24em;
  line-height: 1.2;
  font-family: inherit;
  cursor: pointer;
  box-shadow: 0 0 0 2px rgba(239,230,211,0.34), 0 4px 0 var(--ink), 0 8px 18px rgba(0,0,0,0.44);
  transition: transform 0.1s, background 0.12s, box-shadow 0.12s;
}
.mc-craft .det button.go:hover:not(:disabled) {
  background: linear-gradient(180deg, #ffe28c 0%, #f2cb58 55%, #e2b240 100%);
  transform: translateY(-1px);
  box-shadow: 0 0 0 2px rgba(243,215,124,0.58), 0 5px 0 var(--ink), 0 10px 22px rgba(0,0,0,0.5);
}
.mc-craft .det button.go:active:not(:disabled) {
  transform: translateY(2px);
  box-shadow: 0 0 0 2px rgba(239,230,211,0.34), 0 2px 0 var(--ink);
}
.mc-craft .det button.go:disabled {
  background: var(--grain), rgba(24,22,20,0.84);
  color: rgba(239,230,211,0.62);
  border: 2px solid rgba(239,230,211,0.34);
  box-shadow: 0 0 0 2px var(--ink), 0 3px 0 rgba(10,8,6,0.55);
  letter-spacing: 0.06em;
  font-size: 16.5px;
  cursor: not-allowed;
}

/* Right Catalog Column (Warm Hand-Drawn Cel-Ink Cards) */
.mc-craft .rhs {
  width: 396px;
  flex: none;
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-height: 0;
  pointer-events: auto;
}
.mc-craft .filter {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: none;
}
.mc-craft .search-box {
  position: relative;
  flex: 1;
  display: flex;
  align-items: center;
}
.mc-craft .search-box .srch-ic {
  position: absolute;
  left: 12px;
  width: 20px;
  height: 20px;
  color: rgba(239,230,211,0.68);
  pointer-events: none;
}
.mc-craft .search {
  width: 100%;
  height: 44px;
  box-sizing: border-box;
  padding: 0 14px 0 40px;
  border-radius: 10px;
  border: 2px solid rgba(239,230,211,0.56);
  background: var(--grain), rgba(22,20,18,0.88);
  box-shadow: 0 0 0 2px var(--ink), 0 3px 0 rgba(10,8,6,0.52);
  color: #ffffff;
  font-weight: 600;
  font-size: 16px;
  font-family: inherit;
  outline: none;
  transition: border-color 0.12s, background 0.12s;
}
.mc-craft .search::placeholder { color: rgba(239,230,211,0.52); }
.mc-craft .search:focus { border-color: var(--gold); background: rgba(28,25,21,0.94); }

.mc-craft button.craftable {
  appearance: none;
  flex: none;
  height: 44px;
  padding: 0 13px;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  border-radius: 10px;
  border: 2px solid rgba(239,230,211,0.52);
  background: rgba(22,20,18,0.86);
  box-shadow: 0 0 0 2px var(--ink), 0 3px 0 rgba(10,8,6,0.52);
  color: var(--rim);
  font-size: 15.5px;
  font-weight: 700;
  font-family: inherit;
  cursor: pointer;
  transition: border-color 0.12s, color 0.12s, background 0.12s;
}
.mc-craft button.craftable .chk {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border-radius: 5px;
  border: 2px solid rgba(239,230,211,0.58);
  background: rgba(14,12,10,0.65);
  color: var(--ink);
  font-size: 13px;
  font-weight: 900;
  line-height: 1;
}
.mc-craft button.craftable:hover {
  border-color: var(--gold);
  color: #ffffff;
}
.mc-craft button.craftable.on {
  border-color: var(--gold);
  color: #ffffff;
  background: rgba(54,44,24,0.92);
}
.mc-craft button.craftable.on .chk {
  background: var(--gold);
  border-color: var(--ink);
}

/* 5 Warm Hand-Drawn Category Tabs (Linear SVG + 2-Char Label + Parchment/Gold Active State) */
.mc-craft .tabs {
  flex: none;
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  border-radius: 12px;
  overflow: hidden;
  border: 2.5px solid var(--rim);
  background: var(--grain), var(--smoke), linear-gradient(180deg, rgba(24,22,20,0.92), rgba(30,28,25,0.88));
  box-shadow: 0 0 0 2.5px var(--ink), 0 4px 0 rgba(10,8,6,0.55);
}
.mc-craft .tabs button {
  appearance: none;
  position: relative;
  min-height: 60px;
  padding: 6px 4px 7px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  border: none;
  border-right: 1px solid rgba(239,230,211,0.14);
  border-bottom: 3px solid transparent;
  border-radius: 0;
  background: transparent;
  color: rgba(239,230,211,0.76);
  font-size: 15px;
  font-weight: 700;
  line-height: 1.1;
  letter-spacing: 0.04em;
  font-family: inherit;
  cursor: pointer;
  transition: color 0.12s, background 0.12s, border-color 0.12s;
}
.mc-craft .tabs button:last-child { border-right: none; }
.mc-craft .tabs button svg {
  width: 22px;
  height: 22px;
  flex: none;
}
.mc-craft .tabs button:hover {
  color: #ffffff;
  background: rgba(239,230,211,0.09);
}
.mc-craft .tabs button.on {
  color: var(--ink);
  background: #f6f2ea;
  border-bottom-color: var(--gold);
  font-weight: 800;
}

/* Warm Hand-Drawn Recipe List Card */
.mc-craft .list {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 0;
  border-radius: 12px;
  border: 2.5px solid var(--rim);
  background: var(--grain), var(--smoke), linear-gradient(180deg, rgba(22,21,20,0.91), rgba(29,27,25,0.88));
  box-shadow: 0 0 0 2.5px var(--ink), 0 6px 0 1px rgba(10,8,6,0.55);
  scrollbar-width: thin;
  scrollbar-color: rgba(233,193,74,0.58) rgba(18,16,14,0.36);
}
.mc-craft .list::-webkit-scrollbar { width: 8px; }
.mc-craft .list::-webkit-scrollbar-track { background: rgba(14,12,10,0.52); border-radius: 999px; }
.mc-craft .list::-webkit-scrollbar-thumb { background: rgba(233,193,74,0.74); border-radius: 999px; border: 1px solid rgba(23,18,15,0.55); }
.mc-craft .list::-webkit-scrollbar-thumb:hover { background: rgba(243,215,124,0.95); }

.mc-craft .row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 16px;
  min-height: 78px;
  padding: 11px 16px;
  box-sizing: border-box;
  border-radius: 0;
  border-left: 4px solid transparent;
  border-bottom: 1px solid rgba(239,230,211,0.12);
  background: transparent;
  cursor: pointer;
  transition: background 0.1s, border-color 0.1s;
}
.mc-craft .row:hover {
  background: rgba(239,230,211,0.07);
}
.mc-craft .row.sel {
  border-left-color: var(--gold);
  background: linear-gradient(90deg, rgba(233,193,74,0.18) 0%, rgba(233,193,74,0.09) 62%, rgba(233,193,74,0.03) 100%);
  box-shadow: inset 0 1px 0 rgba(233,193,74,0.38), inset 0 -1px 0 rgba(233,193,74,0.38);
}
/* Borderless 56x56 transparent 3D renders */
.mc-craft .row img, .mc-craft .row .ph {
  width: 56px;
  height: 56px;
  flex: none;
  border-radius: 0;
  background: transparent;
  object-fit: contain;
  filter: drop-shadow(0 3px 6px rgba(0,0,0,0.65));
}
.mc-craft .row .ph {
  display: flex;
  align-items: center;
  justify-content: center;
}
.mc-craft .row .ph svg {
  width: 30px;
  height: 30px;
  opacity: 0.78;
}
.mc-craft .row .nm {
  flex: 1;
  min-width: 0;
  font-size: 18px;
  font-weight: 700;
  letter-spacing: 0.03em;
  line-height: 1.25;
  color: #f8f4ec;
}
.mc-craft .row .nm small {
  display: flex;
  align-items: center;
  gap: 14px;
  margin-top: 6px;
  font-size: 16.5px;
  font-weight: 700;
  line-height: 1.2;
  font-family: var(--key-font), "PingFang SC", "Microsoft YaHei", sans-serif;
  font-variant-numeric: tabular-nums;
  color: #e2dbce;
}
.mc-craft .row .nm small .rc {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.mc-craft .row .nm small .rc.short { color: #ff8878; }
.mc-craft .row .nm small .rc svg {
  width: 22px;
  height: 22px;
  flex: none;
}
.mc-craft .list .empty {
  padding: 28px 16px;
  text-align: center;
  font-size: 16px;
  color: rgba(239,230,211,0.72);
}
.mc-craft .list .more {
  margin-top: auto;
  padding: 14px 16px;
  border-top: 1px dashed rgba(239,230,211,0.16);
  font-size: 14.5px;
  line-height: 1.55;
  color: rgba(239,230,211,0.68);
}

/* Bottom-Right Warm Cel-Ink Back [E] Button & Parchment Keycap */
.mc-craft .ft {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  padding-top: 6px;
}
.mc-craft .ft button.leave {
  appearance: none;
  display: inline-flex;
  align-items: center;
  gap: 11px;
  min-height: 46px;
  padding: 7px 12px 7px 18px;
  border-radius: 10px;
  border: 2px solid rgba(239,230,211,0.62);
  background: rgba(22,20,18,0.88);
  box-shadow: 0 0 0 2px var(--ink), 0 3px 0 rgba(10,8,6,0.62);
  color: var(--rim);
  font-weight: 700;
  font-size: 16.5px;
  letter-spacing: 0.08em;
  line-height: 1.1;
  font-family: inherit;
  cursor: pointer;
  text-shadow: 0 1px 4px rgba(0,0,0,0.8);
  transition: border-color 0.12s, background 0.12s, color 0.12s;
}
.mc-craft .ft button.leave:hover {
  border-color: var(--gold);
  background: rgba(40,34,24,0.94);
  color: #ffffff;
}
.mc-craft .ft button.leave b {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 32px;
  height: 32px;
  padding: 0 8px;
  box-sizing: border-box;
  border-radius: 7px;
  background: #f6f2ea;
  color: var(--ink);
  border: 2px solid var(--ink);
  box-shadow: 0 2px 0 var(--ink);
  font-weight: 800;
  font-size: 15px;
  line-height: 1;
  font-family: var(--key-font), "Arial", sans-serif;
  text-shadow: none;
}
`;

/** Crisp material icons: gear cog for scrap, IC chip for components (in their colours). */
export function materialIcon(m: (typeof MATERIAL_IDS)[number]): string {
  const c = `#${MATERIALS[m].hex.toString(16).padStart(6, '0')}`;
  if (m === 'scrap') {
    return `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="${c}" stroke="#121417" stroke-width="1.4" d="M10.4 2h3.2l.5 2.6 1.9.8 2.2-1.5 2.3 2.3-1.5 2.2.8 1.9 2.6.5v3.2l-2.6.5-.8 1.9 1.5 2.2-2.3 2.3-2.2-1.5-1.9.8-.5 2.6h-3.2l-.5-2.6-1.9-.8-2.2 1.5-2.3-2.3 1.5-2.2-.8-1.9L2 13.6v-3.2l2.6-.5.8-1.9-1.5-2.2 2.3-2.3 2.2 1.5 1.9-.8z"/><circle cx="12" cy="12" r="3.4" fill="#121417"/></svg>`;
  }
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="${c}" stroke="#121417" stroke-width="1.4" stroke-linejoin="round" d="M7 7h10v10H7z"/><path d="M10 7V3m4 4V3m-4 18v-4m4 4v-4M7 10H3m4 4H3m18-4h-4m4 4h-4" stroke="${c}" stroke-width="1.8" stroke-linecap="square" fill="none"/><path d="M10 10h4v4h-4z" fill="#121417" opacity="0.55"/></svg>`;
}

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

export class CraftUi {
  private readonly el: HTMLDivElement;
  private sel = '';
  private lastNotifiedSel: string | null = null;
  private tab: CraftCategory = 'all';
  private onlyCraftable = false;
  private query = '';
  private shown = false;
  private key0 = '';
  private refreshT = 0;
  private dragging: { id: number; x: number; y: number } | null = null;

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
    this.el.className = 'mc-craft';
    this.el.style.display = 'none';
    root.appendChild(this.el);

    this.el.addEventListener(
      'wheel',
      (e) => {
        const list = this.el.querySelector('.list') as HTMLElement | null;
        if (list && list.contains(e.target as Node)) return;
        if (e.deltaY === 0) return;
        e.preventDefault();
        this.move(e.deltaY > 0 ? 1 : -1);
      },
      { passive: false },
    );
  }

  get open(): boolean {
    return this.shown;
  }

  get selectedId(): string {
    return this.sel;
  }

  show(): void {
    const was = this.shown;
    this.shown = true;
    this.el.style.display = '';
    const rows = this.visible();
    if (!rows.some((r) => r.recipe.id === this.sel)) this.sel = rows[0]?.recipe.id ?? '';
    this.lastNotifiedSel = null;
    this.key0 = '';
    if (!was) playUiSfx('ui_blueprint');
    this.draw();
  }

  hide(): void {
    const was = this.shown;
    this.shown = false;
    this.dragging = null;
    this.el.style.display = 'none';
    this.lastNotifiedSel = null;
    this.host.onSelect?.(null);
    if (was) playUiSfx('ui_close');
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
    // Strictly E (useSecondary) exits workbench; Escape plays ui_error + hint without closing.
    if (code === 'Escape') {
      playUiSfx('ui_error');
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
    playUiSfx('ui_tab');
    const rows = this.visible();
    if (!rows.some((r) => r.recipe.id === this.sel)) this.sel = rows[0]?.recipe.id ?? '';
    this.key0 = '';
    this.draw();
  }

  private move(d: number): void {
    const rows = this.visible();
    if (!rows.length) return;
    const i = Math.max(0, rows.findIndex((r) => r.recipe.id === this.sel));
    const next = rows[(i + d + rows.length) % rows.length].recipe.id;
    if (next !== this.sel) {
      this.sel = next;
      uiAudio.unlock();
      playUiSfx('ui_hover_recipe');
      this.draw();
    }
  }

  private make(): void {
    const powerWhy = this.host.powerWhy?.();
    const r = this.visible().find((x) => x.recipe.id === this.sel);
    if (!r || !r.open || powerWhy || shortOf(this.host.stock(), r.recipe.cost)) {
      playUiSfx('ui_error');
      return;
    }
    playUiSfx('ui_confirm');
    this.host.craft(r.recipe.id);
    this.key0 = '';
    this.draw();
  }

  private costInlineHtml(cost: Recipe['cost'], stock: Stock): string {
    return MATERIAL_IDS.filter((m) => (cost[m] ?? 0) > 0)
      .map((m) => {
        const need = cost[m] ?? 0;
        const owned = stock[m] ?? 0;
        const cls = owned < need ? 'short' : 'ok';
        return `<span class="rc ${cls}">${materialIcon(m)}${need}</span>`;
      })
      .join('');
  }

  private costDetailHtml(cost: Recipe['cost'], stock: Stock): string {
    return MATERIAL_IDS.filter((m) => (cost[m] ?? 0) > 0)
      .map((m) => {
        const need = cost[m] ?? 0;
        const owned = stock[m] ?? 0;
        const cls = owned < need ? 'short' : 'ok';
        return `<span class="${cls}" title="${MATERIALS[m].name.zh} ${need}/${owned}">${materialIcon(m)}${need}</span>`;
      })
      .join('');
  }

  private blurbOf(row: CraftRow, en: boolean): string {
    const b = CRAFT_BLURBS[row.recipe.id];
    if (b) return en ? b.en : b.zh;
    return row.card.blurb.length > 26 ? `${row.card.blurb.slice(0, 24)}…` : row.card.blurb;
  }

  private massTextOf(row: CraftRow): string {
    const m = row.mass ?? row.card.foot.mass;
    if (m === undefined || !Number.isFinite(m) || m <= 0) return '';
    const v = m >= 10 ? m.toFixed(0) : m.toFixed(1).replace(/\.0$/, '');
    return `${v} kg`;
  }

  private bindStageDrag(): void {
    const stage = this.el.querySelector('.stage') as HTMLElement | null;
    if (!stage) return;
    stage.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      this.dragging = { id: e.pointerId, x: e.clientX, y: e.clientY };
      stage.classList.add('dragging');
      try {
        stage.setPointerCapture(e.pointerId);
      } catch {
        /* synthetic event */
      }
    });
    stage.addEventListener('pointermove', (e) => {
      if (!this.dragging || e.pointerId !== this.dragging.id) return;
      const dx = e.clientX - this.dragging.x;
      const dy = e.clientY - this.dragging.y;
      this.dragging.x = e.clientX;
      this.dragging.y = e.clientY;
      this.host.onPreviewDrag?.(dx, dy);
    });
    const end = (e: PointerEvent): void => {
      if (!this.dragging || e.pointerId !== this.dragging.id) return;
      this.dragging = null;
      stage.classList.remove('dragging');
    };
    stage.addEventListener('pointerup', end);
    stage.addEventListener('pointercancel', end);
  }

  private draw(): void {
    const all = this.allOpen();
    const stock = this.host.stock();
    const powerWhy = this.host.powerWhy?.() ?? null;
    const badge = this.host.statusBadge?.() ?? null;
    const rows = this.visible();
    const sel = rows.find((r) => r.recipe.id === this.sel) ?? rows[0] ?? null;
    if (sel && sel.recipe.id !== this.sel) this.sel = sel.recipe.id;
    const selId = sel?.recipe.id ?? null;
    if (selId !== this.lastNotifiedSel) {
      this.lastNotifiedSel = selId;
      this.host.onSelect?.(selId);
    }

    const kb = getActiveKeybinds();
    const en = kb.lang === 'en';
    const key = JSON.stringify([
      this.sel,
      this.tab,
      this.onlyCraftable,
      this.query,
      powerWhy,
      badge,
      stock,
      kb.revision,
      kb.lang,
      all.length,
      rows.map((r) => [r.recipe.id, !!r.icon]),
    ]);
    if (key === this.key0) return;
    this.key0 = key;

    const prevSearch = this.el.querySelector('input.search') as HTMLInputElement | null;
    const searchFocused = !!prevSearch && document.activeElement === prevSearch;
    const searchPos = prevSearch?.selectionStart ?? this.query.length;
    const listScroll = (this.el.querySelector('.list') as HTMLElement | null)?.scrollTop ?? 0;

    const thumb = (r: CraftRow): string =>
      r.icon ? `<img src="${r.icon}" alt="">` : `<div class="ph" aria-hidden="true">${iconSvg(r.card.icon, '#efe6d3')}</div>`;

    const short = sel ? shortOf(stock, sel.recipe.cost) : null;
    const kE = esc(kb.labelOf('useSecondary', kb.lang));
    const titleBase = this.host.title ?? (en ? 'WORKBENCH' : '工作台');
    const subCrumb = this.host.portable ? (badge ?? (en ? 'PORTABLE' : '制作')) : en ? 'CRAFTING' : '制作';
    const showStatusPill = !this.host.portable && !!powerWhy;
    const goDisabled = !sel || !!powerWhy || !!short;
    const goLabel = !sel
      ? en
        ? 'NO BLUEPRINT'
        : '无可制作项目'
      : powerWhy
        ? powerWhy
        : short
          ? en
            ? `NEED ${short.n} ${MATERIALS[short.mat].name.en.toUpperCase()}`
            : `材料不足 · 差 ${short.n} ${MATERIALS[short.mat].name.zh}`
          : en
            ? 'CRAFT'
            : '制 作';

    const tabsHtml = CRAFT_TABS.map(
      (t) =>
        `<button type="button" class="${this.tab === t.id ? 'on' : ''}" data-tab="${t.id}" title="${esc(en ? t.en : t.label)}">${TAB_ICONS[t.id]}<span>${esc(en ? t.en : t.label)}</span></button>`,
    ).join('');

    const selMass = sel ? this.massTextOf(sel) : '';
    const selName = sel ? (en ? sel.recipe.name.en : sel.name) : '';

    this.el.innerHTML = `
      <div class="stage" aria-hidden="true"><span class="stage-hint">${en ? 'Drag to rotate 3D preview' : '左键拖拽旋转 3D 实物'}</span></div>
      <div class="hd">
        <div class="hd-l">
          <h3>
            <span class="crumb-dim">${esc(titleBase)}</span>
            <span class="crumb-sep">/</span>
            <span>${esc(subCrumb)}</span>
            <span class="cnt">${all.length}/${RECIPES.length}</span>
            ${showStatusPill ? `<span class="pwr off">${esc(badge ?? '未通电')}</span>` : ''}
          </h3>
          <div class="hd-rule"></div>
        </div>
        <div class="stock">${MATERIAL_IDS.map((m) => `<span title="${MATERIALS[m].name.zh}">${materialIcon(m)}<em>${en ? MATERIALS[m].name.en : MATERIALS[m].name.zh}</em>${stock[m] ?? 0}</span>`).join('')}</div>
      </div>
      <div class="body">
        <div class="det">${
          sel
            ? `<div class="top"><h4>${esc(selName)}</h4>${selMass ? `<span class="wt">${esc(selMass)}${WEIGHT_ICON}</span>` : ''}</div>
               <div class="blurb">${esc(this.blurbOf(sel, en))}</div>
               <div class="need">
                 <div class="cost">${this.costDetailHtml(sel.recipe.cost, stock)}</div>
                 <div class="go-wrap"><button type="button" class="go" ${goDisabled ? 'disabled' : ''}>${esc(goLabel)}</button></div>
               </div>`
            : `<div class="blurb">${en ? 'Select a blueprint on the right.' : '请在右侧选择要制作的蓝图。'}</div>`
        }</div>
        <div class="rhs">
          <div class="filter">
            <div class="search-box">${SEARCH_ICON}<input type="text" class="search" placeholder="${en ? 'Search recipe...' : '搜索蓝图...'}" value="${esc(this.query)}" /></div>
            <button type="button" class="craftable${this.onlyCraftable ? ' on' : ''}" data-craftable="1"><span class="chk">${this.onlyCraftable ? '✓' : ''}</span><span>${en ? 'Craftable' : '仅可做'}</span></button>
          </div>
          <div class="tabs">${tabsHtml}</div>
          <div class="list">${
            rows.length
              ? rows
                  .map((r) => {
                    const rowName = en ? r.recipe.name.en : r.name;
                    return `<div class="row ${r.recipe.id === sel?.recipe.id ? 'sel' : ''}" data-id="${r.recipe.id}">${thumb(r)}<div class="nm">${esc(rowName)}<small>${this.costInlineHtml(r.recipe.cost, stock)}</small></div></div>`;
                  })
                  .join('')
              : `<div class="empty">${this.onlyCraftable ? (en ? 'No craftable recipes in this category' : '当前分类下没有材料足够的配方') : en ? 'No matching blueprints' : '没有匹配的蓝图'}</div>`
          }<div class="more">${en ? `Find road blueprints and press ${kE} to learn more.` : `路上找到图纸，拿在手里按 ${kE} 学会，这里就多一样。`}</div></div>
          <div class="ft"><button type="button" class="leave"><span>${en ? 'Back' : '返回'}</span><b>${kE}</b></button></div>
        </div>
      </div>`;

    this.bindStageDrag();

    const list = this.el.querySelector('.list') as HTMLElement;
    list.scrollTop = listScroll;
    const picked = list.querySelector('.row.sel') as HTMLElement | null;
    if (picked) {
      const top = picked.offsetTop;
      const bot = top + picked.offsetHeight;
      if (top < list.scrollTop) {
        list.scrollTop = Math.max(0, top - 8);
      } else if (bot > list.scrollTop + list.clientHeight) {
        list.scrollTop = bot - list.clientHeight + 8;
      }
    }

    this.el.querySelectorAll<HTMLButtonElement>('.tabs button[data-tab]').forEach((b) =>
      b.addEventListener('click', () => {
        const nextTab = (b.dataset.tab as CraftCategory) || 'all';
        if (nextTab !== this.tab) playUiSfx('ui_tab');
        this.tab = nextTab;
        const nextRows = this.visible();
        if (!nextRows.some((r) => r.recipe.id === this.sel)) this.sel = nextRows[0]?.recipe.id ?? '';
        this.key0 = '';
        this.draw();
      }),
    );
    this.el.querySelector<HTMLButtonElement>('button[data-craftable]')?.addEventListener('click', () => {
      this.onlyCraftable = !this.onlyCraftable;
      playUiSfx(this.onlyCraftable ? 'ui_toggle_on' : 'ui_toggle_off');
      const nextRows = this.visible();
      if (!nextRows.some((r) => r.recipe.id === this.sel)) this.sel = nextRows[0]?.recipe.id ?? '';
      this.key0 = '';
      this.draw();
    });
    const search = this.el.querySelector<HTMLInputElement>('input.search');
    if (search) {
      if (searchFocused) {
        search.focus();
        try {
          search.setSelectionRange(searchPos, searchPos);
        } catch {
          /* ignore */
        }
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
            playUiSfx('ui_back');
            this.draw();
          } else {
            search.blur();
          }
        }
      });
    }
    this.el.querySelectorAll('.row').forEach((b) =>
      b.addEventListener('click', () => {
        const id = (b as HTMLElement).dataset.id ?? '';
        if (id !== this.sel) {
          this.sel = id;
          playUiSfx('ui_click');
          this.draw();
        }
      }),
    );
    const goWrap = this.el.querySelector('.go-wrap');
    const goBtn = this.el.querySelector('button.go') as HTMLButtonElement | null;
    goWrap?.addEventListener('pointerdown', () => {
      if (goBtn?.disabled) playUiSfx('ui_error');
    });
    goBtn?.addEventListener('click', () => this.make());
    this.el.querySelector('button.leave')?.addEventListener('click', () => this.host.close());
  }

  dispose(): void {
    this.el.remove();
  }
}
