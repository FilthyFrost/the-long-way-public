/**
 * The item cards' contents (docs/MODCAR.md §5.5): what a part, a tool, a vehicle or a workshop machine is,
 * what it is for and how it stands — its grade, one line about it, its numbers (an engine's torque curve, a
 * tyre's grip on each ground), what is in it (fuel by kind, oil, water, charge) as bars, its condition and
 * weight, the vehicles it fits. Plain data; cards.ts draws it. The held thing's card and the card of what
 * the mark is on are both made here.
 *
 * A thing's card (itemCard) also says how many there are in a stack, how fresh a thing that goes off is,
 * its quality, and what a thing that holds things has in it; a system adds lines of its own to the cards of
 * its kinds through registerItemCardLines, without this file being edited. itemCardKept is the same card
 * for the words on screen that ask for it every frame: made again only when something on it changed.
 */
import { DEVICE_BLURB, FRAME_BLURB, PART_BLURB, SCRAPER_BLURB, SPRAY_BLURB, TOOL_BLURB } from '../../core/modcar/blurbs';
import { partSalvage, toolSalvage } from '../../core/modcar/crafting';
import { countOf, freshNow, freshStage, insideMass, isRawUnsafe, itemCat, itemDef, itemMass, itemName, itemVeil, MATERIALS, MATERIAL_IDS, rawUnsafeEffect, rawUnsafeFood, salvageOf, stackMax, type DrinkLiquid, type FreshStage, type ItemCat, type ItemDef, type ItemInstance, type WearSlot } from '../../core/modcar/items';
import { BRAKE_HEAT, heatKindOf } from '../../core/modcar/brakeHeat';
import { isRepairablePart, mountsFor } from '../../core/modcar/build';
import { boostedCurve } from '../../core/modcar/derive';
import { CAT_LABEL, FRAMES } from '../../core/modcar/frames';
import { PALETTE, paintHex } from '../../core/modcar/palette';
import { GUN_NOZZLE, nozzleOf, SPRAY_TIERS, sprayLeft, sprayTier } from '../../core/modcar/paint';
import { TYRE_STAGES, tyreStage } from '../../core/modcar/tyres';
import { COFFEE_QUENCH, MILK_FOOD, MILK_WATER } from '../../core/modcar/vitals';
import { BUFFS } from '../../core/v3/cooking/buffs';
import { formatTemp, formatTempDelta } from '../../core/modcar/units';
import { ND_BAT_REPAIR } from '../../core/v3/nd/items';
import { DECK, tapeOf } from '../../core/v3/nd/tapes';
import { BATTERY, chargeLeft } from '../../core/v3/nd/battery';
import { partDef, PARTS } from '../../core/modcar/parts';
import { crankProblems, driveProblems, runProblems, warnings } from '../../core/modcar/rules';
import type { StatLine } from '../../core/modcar/stats';
import { engineHeatOf, HEAT_SHUTDOWN, HEAT_UNLOCK } from '../../core/modcar/systems';
import { SCRAPERS, TOOL_INFO, toolCoolantRatio, toolName, type Tool } from '../../core/modcar/tools';
import { BAIT_MAX_USES, baitUsesLeft, SPOON_MAX_USES } from '../../core/v3/fishing/lite/items';
import { itemCoolantRatio } from '../../core/v3/nd/water';
import { batteryCapShare, CANONICAL_FUEL, LEGACY_FUELS, mergeLegacyFuel, type Category, type FuelType, type PartDef, type PartInstance, type Text } from '../../core/modcar/types';
import type { GarageDevice } from './garageStub';
import { itemNow } from './itemTime';
import { seatCushion } from './seatShake';
import type { ModVehicle } from './vehicle';

/** what a bar is filled with (its colour) */
export type Tone = FuelType | 'alcohol' | 'water' | 'oil' | 'charge' | 'good' | 'mid' | 'bad';

export interface CardBar {
  label: string;
  /** filled share 0…1 is value / max */
  value: number;
  max: number;
  /** optional effective ceiling in the same units as value/max (e.g. battery capacity share 0.1…1, B7) */
  cap?: number;
  /** the numbers beside it ("7.9 / 20 L") */
  text: string;
  tone: Tone;
  /** a bar of several liquids: each kind's share, with its own colour and line under the bar */
  parts?: { tone: Tone; value: number; text: string }[];
  /** its own colour (CSS) over the tone's (a spray can's paint) */
  colour?: string;
}

export interface CardRow {
  /** the number, first and bold ("44 kW") */
  value: string;
  label: string;
  tone?: 'good' | 'bad';
  /** what it was before (a part held up to a mount: before → after) */
  from?: string;
  /** drawn as so many stars out of five in place of the number (a thing's quality); `value` says the same in words */
  stars?: number;
}

/** a curve: x and y of its points, the ticks on each axis */
export interface CardCurve {
  label: string;
  points: [number, number][];
  xTicks: number[];
  yTicks: number[];
  /** a mark on it ("峰值") */
  peak?: [number, number];
}

/** bars side by side: a tyre's grip on each ground */
export interface CardColumns {
  label: string;
  items: { label: string; value: number }[];
  /** the value that fills a column */
  max: number;
}

export type CardIcon = 'engine' | 'wheel' | 'body' | 'cab' | 'electric' | 'tool' | 'car' | 'device' | 'food' | 'drink' | 'med' | 'wear' | 'pack' | 'box';

export interface ItemCard {
  /** what it is (a new key = drawn again; the same key = only its bars move) */
  key: string;
  icon: CardIcon;
  /** the line over the name ("动力 · 发动机") */
  cat: string;
  name: string;
  /** 0 = none shown */
  stars: number;
  /** a part's level as Nomad Drive's card shows it, one to three stars (drawn in place of `stars`, which other screens keep) */
  level?: number;
  /** a part's condition (0 … 1), said as Nomad Drive's card says it under the name: the state's word and the percentage */
  state?: number;
  badges: { text: string; tone: 'stock' | 'apoc' | 'meme' | 'note' | 'warn' }[];
  blurb: string;
  curve?: CardCurve;
  columns?: CardColumns;
  rows: CardRow[];
  /** bars pinned at the top of the card body (below state header, above blurb/curve/rows, kept in compact mode) */
  topBars?: CardBar[];
  bars: CardBar[];
  notes: { text: string; tone: 'warn' | 'ok' | 'info' }[];
  foot: { cond?: number; mass?: number; fits?: string };
  /**
   * what is still wanting of the set it belongs to ("还缺：咖啡壶、咖啡豆": docs/V3/plan/finish.md §二 3) — as things
   * stand now, on every form of the card (the held thing's cut-down one too); absent: of no set, or the set is whole
   */
  wanting?: string;
  /**
   * Made once and never changed after (itemCardKept): the same object shown again is the same card, and the
   * view does not look into it again. Whoever is handed such a card must not write into it.
   */
  kept?: true;
  /** true for foods, drinks, ingredients, cooked meals, fish & edible forage so holding them in hand still shows concrete stats/buffs/freshness */
  showStatsHeld?: true;
}

const GROUP: Partial<Record<Category, [string, CardIcon]>> = {
  engine: ['动力', 'engine'],
  turbo: ['动力', 'engine'],
  gearbox: ['动力', 'engine'],
  radiator: ['动力', 'engine'],
  fuelTank: ['动力', 'engine'],
  exhaust: ['动力', 'engine'],
  rim: ['车轮', 'wheel'],
  tire: ['车轮', 'wheel'],
  suspension: ['底盘', 'wheel'],
  brakes: ['底盘', 'wheel'],
  diff: ['底盘', 'wheel'],
  seat: ['驾驶舱', 'cab'],
  steering: ['驾驶舱', 'cab'],
  gearLever: ['驾驶舱', 'cab'],
  handbrake: ['驾驶舱', 'cab'],
  ignition: ['驾驶舱', 'cab'],
  battery: ['电气', 'electric'],
  headlight: ['电气', 'electric'],
  taillight: ['电气', 'electric'],
  horn: ['电气', 'electric'],
  radio: ['电气', 'electric'],
};

export const FUEL_ZH: Record<FuelType, string> = Object.fromEntries(LEGACY_FUELS.map((k) => [k, '汽油'])) as Record<FuelType, string>;
/** Unified petrol badge ([汽油]) for engines & fuel tanks (v10: 100% unified petrol) */
export const FUEL_BADGE: Record<FuelType, string> = Object.fromEntries(LEGACY_FUELS.map((k) => [k, '[汽油]'])) as Record<FuelType, string>;
const FUEL_BADGE_TONE: Record<FuelType, 'note'> = Object.fromEntries(LEGACY_FUELS.map((k) => [k, 'note'])) as Record<FuelType, 'note'>;

/** Tyre condition / tread percentage 0…100 (flat -> 0, else clamped tread/cond, B4). */
export function tyreCondPct(inst: PartInstance): number {
  if (inst.flat) return 0;
  const raw = inst.tread !== undefined && Number.isFinite(inst.tread) ? inst.tread : Number.isFinite(inst.cond) ? inst.cond : 1;
  return Math.round(Math.max(0, Math.min(1, raw)) * 100);
}

/** Concise Chinese tyre condition label ("69%" or "爆胎 (0%)", B4). */
export function tyreCondText(inst: PartInstance): string {
  return inst.flat ? '爆胎 (0%)' : `${tyreCondPct(inst)}%`;
}

/** Clean before -> after comparison row for tyre swaps (B4). */
export function tyreCompareRow(incoming: PartInstance, current: PartInstance | null): CardRow {
  const nextPct = tyreCondPct(incoming);
  const curPct = current ? tyreCondPct(current) : -1;
  const tone: CardRow['tone'] =
    incoming.flat && !current?.flat
      ? 'bad'
      : curPct < 0
        ? nextPct > 0
          ? 'good'
          : 'bad'
        : nextPct > curPct
          ? 'good'
          : nextPct < curPct
            ? 'bad'
            : undefined;
  return {
    label: '胎纹成色',
    from: current ? tyreCondText(current) : '无胎',
    value: tyreCondText(incoming),
    tone,
  };
}

/** Action prompt text for swapping a held tyre onto a mounted or loose rim ("换上 <b>公路胎</b> 69%（车上 45%）", B4). */
export function tyreSwapPrompt(incoming: PartInstance, current: PartInstance, where: 'car' | 'ground' = 'car'): string {
  const name = partDef(incoming.part).name.zh;
  const hostWord = where === 'car' ? '车上' : '钢圈上';
  return `换上 <b>${name}</b> ${tyreCondText(incoming)}（${hostWord} ${tyreCondText(current)}）`;
}

/** Completion toast text after swapping off a tyre ("换下 公路胎 45%", B4). */
export function tyreSwapDone(removed: PartInstance): string {
  return `换下 ${partDef(removed.part).name.zh} ${tyreCondText(removed)}`;
}

/** Human-readable torque tier label + peak N·m badge for engines (alerts heavy-vehicle swap limits) */
export function engineTorqueTier(peakNm: number): { tier: string; badge: string } {
  const nm = Math.round(peakNm);
  const tier = nm >= 380 ? '重型强扭' : nm >= 220 ? '高扭' : nm >= 130 ? '中扭' : nm >= 70 ? '轻型' : '微型';
  return { tier, badge: `${tier} · ${nm} N·m` };
}

const SURFACES_ZH = ['柏油', '砂石', '土路', '草地', '沙地', '雪地', '冰面'];

const L = (v: number): string => `${Math.max(0, v).toFixed(v >= 100 ? 0 : 1)}`;
/** an sRGB hex colour as CSS */
export const hexCss = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;
const pct = (v: number): string => `${Math.round(v * 100)}%`;
const signPct = (v: number): string => `${v >= 0 ? '+' : '−'}${Math.round(Math.abs(v) * 100)}%`;

/** the dry weight of a part with what is in it and on it (kg) */
export function instanceMass(inst: PartInstance): number {
  let kg = partDef(inst.part).mass;
  const f = inst.fluids;
  for (const l of Object.values(f.fuel ?? {})) kg += (l ?? 0) * 0.75;
  kg += (f.oilL ?? 0) * 0.9 + (f.coolantL ?? 0);
  for (const s of Object.values(inst.sub)) kg += instanceMass(s);
  return kg;
}

/** the weight of a tool with what is in it (kg) */
export function toolMass(t: Tool): number {
  if (t.kind === 'jerrycan') return 4 + (t.litres ?? 0) * 0.75;
  if (t.kind === 'bottle') return 0.3 + (t.litres ?? 0);
  if (t.kind === 'oilcan') return 0.4 + (t.litres ?? 0) * 0.9;
  return t.kind === 'spray' ? SPRAY_TIERS[sprayTier(t)].mass : 0.1;
}

function badgesOf(def: PartDef): ItemCard['badges'] {
  const out: ItemCard['badges'] = [];
  const stock = (def.tags ?? []).filter((t) => t.startsWith('stock:')).map((t) => FRAMES.find((f) => f.id === t.slice(6))?.name.zh ?? '');
  if (stock.length) out.push({ text: `原装 · ${stock.join('、')}`, tone: 'stock' });
  if (def.tags?.includes('apoc')) out.push({ text: '末日', tone: 'apoc' });
  if (def.tags?.includes('meme')) out.push({ text: '整活', tone: 'meme' });
  return out;
}

/** the vehicles a part goes on ("方糖、骡子"), or where it goes when it is not on a mount of its own */
function fitsOf(def: PartDef): string {
  if (def.cat === 'tire') return '要装在钢圈上';
  if (def.cat === 'turbo') {
    const engines = PARTS.filter((p) => p.engine?.turbo).map((p) => p.name.zh);
    return engines.length ? `装在 ${engines.join('、')} 上` : '';
  }
  const names = FRAMES.filter((f) => mountsFor(f, def).length).map((f) => f.name.zh);
  return names.length ? names.join('、') : '';
}

/** the fuel in a tank (or a jerrycan's) as a unified petrol bar (merges any legacy fuel fields losslessly) */
export function fuelBar(label: string, fuel: Partial<Record<FuelType, number>>, max: number): CardBar {
  const total = mergeLegacyFuel(fuel).petrol ?? 0;
  return {
    label,
    value: total,
    max,
    text: `${L(total)} / ${L(max)} L`,
    tone: CANONICAL_FUEL,
    parts: total > 0.005 ? [{ tone: CANONICAL_FUEL, value: total, text: `${L(total)} L ${FUEL_ZH[CANONICAL_FUEL]}` }] : [],
  };
}

function condTone(c: number): Tone {
  return c > 0.6 ? 'good' : c > 0.3 ? 'mid' : 'bad';
}

/** an engine's torque curve, sampled for the card (with the turbo on it, when one is) */
function torqueCurve(def: PartDef, turbo: PartDef | null): CardCurve {
  const e = def.engine!;
  const curve = turbo ? boostedCurve(def, null, turbo) : e.curve;
  // (the last point is past the redline at 0 N·m: the card stops at the redline)
  const pts = curve.filter(([r]) => r <= e.redline + 1);
  const at = (rpm: number): number => {
    if (rpm <= pts[0][0]) return pts[0][1];
    for (let i = 1; i < pts.length; i++) if (rpm <= pts[i][0]) return pts[i - 1][1] + ((pts[i][1] - pts[i - 1][1]) * (rpm - pts[i - 1][0])) / (pts[i][0] - pts[i - 1][0]);
    return pts.at(-1)![1];
  };
  const x0 = Math.max(0, Math.min(e.idle, pts[0][0]));
  const x1 = e.redline;
  const points: [number, number][] = [];
  for (let i = 0; i <= 32; i++) {
    const r = x0 + ((x1 - x0) * i) / 32;
    points.push([r, at(r)]);
  }
  let peak: [number, number] = points[0];
  for (const p of points) if (p[1] > peak[1]) peak = p;
  const top = niceCeil(peak[1] * 1.1);
  return { label: '扭矩曲线（牛·米 / 转速）', points, xTicks: ticks(x0, x1, 4).map(Math.round), yTicks: [0, top / 2, top].map((v) => Math.round(v)), peak };
}

function niceCeil(v: number): number {
  const p = 10 ** Math.floor(Math.log10(Math.max(1e-6, v)));
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

function ticks(a: number, b: number, n: number): number[] {
  return Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
}

/** peak power of a torque curve (kW) and where */
function peakPower(curve: [number, number][]): { kw: number; rpm: number } {
  let best = { kw: 0, rpm: 0 };
  for (let i = 0; i < curve.length - 1; i++) {
    for (let k = 0; k <= 8; k++) {
      const r = curve[i][0] + ((curve[i + 1][0] - curve[i][0]) * k) / 8;
      const nm = curve[i][1] + ((curve[i + 1][1] - curve[i][1]) * k) / 8;
      const kw = (r * nm * Math.PI) / 30 / 1000;
      if (kw > best.kw) best = { kw, rpm: r };
    }
  }
  return best;
}

// ------------------------------------------------------------------ parts

export interface PartContext {
  /** where it is fitted ("左前车轮"), when it is on a vehicle */
  mount?: string;
  /** where the part currently sits, for contextual status text (e.g. engine cooling bar) */
  place?: 'mounted' | 'ground' | 'cargo' | 'hand';
  /** fuel required by the vehicle's fitted engine (shown on fuel tanks & filler caps) */
  engineFuel?: FuelType;
}

/**
 * A part's grade (blurbs.ts: 1 a makeshift, 2 an ordinary factory part, 3 a good one, 4 a strong one, 5 the best of its
 * kind) as Nomad Drive's part levels, one to three stars: the makeshift and the factory's one, a good one two, the
 * strong and the best three. 0: no grade, no stars.
 */
export function partLevel(stars: number): number {
  return stars <= 0 ? 0 : stars <= 2 ? 1 : stars === 3 ? 2 : 3;
}

export function partCard(inst: PartInstance, ctx: PartContext = {}): ItemCard {
  const def = partDef(inst.part);
  const [group, icon] = GROUP[def.cat] ?? ['车身', 'body'];
  const blurb = PART_BLURB[def.id];
  const catLabel = CAT_LABEL[def.cat].zh;
  const subKind = def.rim ? '钢圈' : def.tire ? '轮胎' : '';
  const rawState = inst.sub.tire?.cond ?? inst.cond;
  const safeState = Number.isFinite(rawState) ? Math.max(0, Math.min(1, rawState)) : def.battery ? 1 : undefined;
  const card: ItemCard = {
    key: `part:${inst.uid}:${inst.part}:${inst.sub.tire?.part ?? ''}:${inst.sub.turbo?.part ?? ''}`,
    icon,
    cat: subKind ? `${group} · ${subKind}` : group === catLabel ? `${group}零件` : `${group} · ${catLabel}`,
    name: def.name.zh,
    stars: blurb?.stars ?? 0,
    level: partLevel(blurb?.stars ?? 0),
    // (a wheel's is its tyre's: what wears, and what a tyre repair kit mends)
    state: safeState,
    badges: badgesOf(def),
    blurb: blurb?.zh ?? '',
    rows: [],
    bars: [],
    notes: [],
    foot: { mass: instanceMass(inst), fits: fitsOf(def) },
  };
  if (ctx.mount) {
    card.badges.unshift({ text: `装在：${ctx.mount}`, tone: 'note' });
    // (on a vehicle already: where else it goes is beside the point)
    card.foot.fits = undefined;
  }
  const row = (value: string, label: string, tone?: CardRow['tone']): void => {
    card.rows.push({ value, label, tone });
  };
  if (def.engine) {
    const e = def.engine;
    const turbo = inst.sub.turbo ? partDef(inst.sub.turbo.part) : null;
    card.curve = torqueCurve(def, turbo);
    const p = peakPower(turbo ? boostedCurve(def, null, turbo) : e.curve);
    const peakNm = Math.round(card.curve.peak![1]);
    const tq = engineTorqueTier(peakNm);
    const insertAt = ctx.mount ? 1 : 0;
    card.badges.splice(
      insertAt,
      0,
      { text: FUEL_BADGE[CANONICAL_FUEL], tone: FUEL_BADGE_TONE[CANONICAL_FUEL] },
      { text: tq.badge, tone: peakNm >= 220 ? 'stock' : 'note' },
    );
    row(`${p.kw.toFixed(0)} kW`, '最大功率');
    row(`${peakNm} N·m（${tq.tier}）`, '峰值扭矩');
    row(FUEL_BADGE[CANONICAL_FUEL], '燃料');
    row(e.cooling === 'water' ? '水冷' : '风冷', e.cooling === 'water' ? '要装散热器、加水' : '不用水箱');
    if (e.turbo) card.badges.push({ text: turbo ? `已装涡轮：${turbo.name.zh}` : '能装涡轮', tone: 'note' });
    if (e.oilL > 0) card.bars.push({ label: '机油', value: inst.fluids.oilL ?? 0, max: e.oilL, text: `${L(inst.fluids.oilL ?? 0)} / ${L(e.oilL)} L`, tone: 'oil' });
    else card.notes.push({ text: '二冲程：不用加机油，直接加汽油即可', tone: 'info' });
    const heat = engineHeatOf(inst);
    const heatPct = Math.round(heat);
    const colour = heat < 50 ? '#55cf6a' : heat < 75 ? '#f0b43a' : heat < 90 ? '#f28b3c' : '#ff6b5a';
    const tone: Tone = heat < 50 ? 'good' : heat < 75 ? 'mid' : 'bad';
    let text: string;
    if (inst.overheatLock || heat >= HEAT_SHUTDOWN) {
      text = ctx.place === 'ground' ? `${heatPct}% · 地面降温中（≤55%解锁）` : `${heatPct}% · 过热锁定（拆放地面散热）`;
    } else if (heat > HEAT_UNLOCK) {
      text = ctx.place === 'ground' ? `${heatPct}% · 地面降温中` : ctx.place === 'hand' || ctx.place === 'cargo' ? `${heatPct}% · 散热中` : `${heatPct}% · 偏高`;
    } else if (heat >= 35) {
      text = ctx.place === 'ground' ? `${heatPct}% · 已冷却可启动` : `${heatPct}% · 正常`;
    } else {
      text = `${heatPct}% · 正常`;
    }
    card.topBars = [{ label: '引擎温度', value: heat, max: 100, text, tone, colour }];
  }
  if (def.gearbox) {
    const g = def.gearbox;
    row(`${g.ratios.length} 个`, '前进挡');
    row(g.ratios.map((r) => r.toFixed(2)).join(' · '), '各挡速比');
    row(g.reverse > 0 ? '有' : '没有', '倒挡');
    row(`${g.shiftTime.toFixed(2)} 秒`, '换挡用时');
    row(pct(g.efficiency), '传动效率');
  }
  if (def.radiator) {
    const r = def.radiator;
    if (!isRepairablePart(def)) {
      card.badges.push({ text: '不可修理', tone: 'warn' });
      row('不可修理，需更换', '维护方式', 'bad');
    }
    row(`${r.coolKw} kW`, '散热能力（车速快时）');
    const cL = inst.fluids.coolantL ?? 0;
    const cMix = cL > 0.01 ? Math.max(0, Math.min(1, inst.fluids.coolantMix ?? 0)) : 0;
    const cPct = Math.max(1, Math.min(100, Math.round(cMix * 100)));
    const cText = cMix > 1e-4 ? `${L(cL)} / ${L(r.coolantL)} L · 冷却液 ${cPct}%` : `${L(cL)} / ${L(r.coolantL)} L`;
    card.bars.push({ label: '冷却液', value: cL, max: r.coolantL, text: cText, tone: 'water' });
    if (!isRepairablePart(def)) {
      card.notes.push({ text: '不可修理，需更换；优先加冷却液可减少蒸发与老化', tone: 'warn' });
    }
    if (inst.cond <= 0.35) {
      card.notes.push({ text: '水箱已严重老化漏水：请尽快更换新水箱', tone: 'warn' });
    }
  }
  if (def.battery) {
    const cond = Number.isFinite(inst.cond) ? Math.max(0, Math.min(1, inst.cond)) : 1;
    const cap = batteryCapShare(cond);
    const rawCharge = Number.isFinite(inst.fluids.charge) ? inst.fluids.charge! : 0;
    const c = Math.max(0, Math.min(cap, rawCharge));
    const effKwh = def.battery.kWh * cap;
    if (def.battery.deepCycle) card.badges.push({ text: '深循环 · 损耗减半', tone: 'stock' });
    row(`${def.battery.kWh} kWh`, '额定容量');
    row(`${pct(cap)}（${effKwh.toFixed(2)} kWh）`, '有效电量上限', cap < 0.35 ? 'bad' : cap >= 0.7 ? 'good' : undefined);
    card.bars.push(
      { label: '电量', value: c, max: 1, cap, text: `${pct(c)} / 上限 ${pct(cap)}`, tone: c < 0.2 ? 'bad' : 'charge' },
      { label: '耐久上限', value: cond, max: 1, text: `${pct(cond)}（上限 ${pct(cap)}）`, tone: condTone(cond) },
    );
    if (cap <= 0.2) {
      card.notes.push({ text: `电瓶严重老化（上限仅 ${pct(cap)}）：需使用电瓶维修包或更换`, tone: 'warn' });
    } else if (cond < 0.6) {
      card.notes.push({ text: '耐久衰减限制充电上限：可用电瓶维修包恢复 +50%', tone: 'info' });
    }
  }
  if (def.fuelTank) {
    const fuel = inst.fluids.fuel ?? {};
    const insertAt = ctx.mount ? 1 : 0;
    card.badges.splice(insertAt, 0, { text: ctx.engineFuel ? `需加 ${FUEL_BADGE[CANONICAL_FUEL]}` : FUEL_BADGE[CANONICAL_FUEL], tone: FUEL_BADGE_TONE[CANONICAL_FUEL] });
    row(FUEL_BADGE[CANONICAL_FUEL], ctx.engineFuel ? '适配油品' : '适用油品');
    card.bars.push(fuelBar('油量', fuel, def.fuelTank.litres));
  }
  if (def.exhaust) {
    row(signPct(def.exhaust.torque - 1), '扭矩');
    row(`×${def.exhaust.loud}`, '音量');
  }
  if (def.turbo) {
    row(signPct(def.turbo.boost - 1), '高转扭矩');
    row(`${def.turbo.spoolRpm} 转`, '起压转速');
    row(`${def.turbo.lag} 秒`, '迟滞');
  }
  if (def.rim) {
    const r = def.rim;
    const t = inst.sub.tire;
    if (!r.tire) card.notes.push({ text: '这个轮子不用装胎', tone: 'info' });
    else if (t) {
      const td = partDef(t.part);
      card.badges.push({ text: td.name.zh, tone: 'note' });
      card.bars.push({ label: '胎纹', value: t.tread ?? 1, max: 1, text: `${pct(t.tread ?? 1)} · ${TYRE_STAGES[tyreStage(t.tread ?? 1)].zh}`, tone: condTone(t.tread ?? 1) });
      tyreAlerts(card, t);
    } else card.notes.push({ text: '只有钢圈，没装轮胎：又滑又吵', tone: 'warn' });
  }
  if (def.tire) {
    card.columns = { label: '各种路面的抓地', items: def.tire.grip.map((g, i) => ({ label: SURFACES_ZH[i], value: g })), max: 1.6 };
    card.bars.push({ label: '胎纹', value: inst.tread ?? 1, max: 1, text: `${pct(inst.tread ?? 1)} · ${TYRE_STAGES[tyreStage(inst.tread ?? 1)].zh}`, tone: condTone(inst.tread ?? 1) });
    tyreAlerts(card, inst);
  }
  if (def.steering) {
    const s = def.steering;
    row(s.bar ? '车把' : `${+s.ratio.toFixed(1)} : 1`, s.bar ? '转向' : '转向比（越小越灵）');
    row(`${s.playDeg}°`, '虚位（越小越跟手）');
  }
  if (def.seat) {
    row(pct(def.seat.comfort), '舒适');
    // (what of the road and the engine it passes on to the driver: seatShake.ts)
    const k = seatCushion(def.seat.comfort);
    row(k < 0.97 ? `少 ${Math.round((1 - k) * 100)}%` : k > 1.03 ? `多 ${Math.round((k - 1) * 100)}%` : '跟原厂一样', '开车颠簸');
    if (def.seat.swivel) row('能', '转圈');
  }
  if (def.radio) {
    const t = inst.tape ? tapeOf(inst.tape.item) : null;
    const vol = inst.vol !== undefined && Number.isFinite(inst.vol) ? Math.round(inst.vol) : DECK.start;
    row(t ? `《${t.title}》` : '空仓 · 需插入物理磁带', '磁带', t ? 'good' : undefined);
    row(`${vol} / ${DECK.steps}`, '音量');
    row(`${def.radio.watts} W`, '功率');
  }
  if (def.handbrake) row(`×${def.handbrake.strength}`, '刹住后轮的力气');
  if (def.suspension) {
    const s = def.suspension;
    row(signPct(s.spring - 1), '弹簧硬度');
    row(signPct(s.damping - 1), '减震力度');
    row(signPct(s.travel - 1), '行程');
    row(signPct(s.antiRoll - 1), '防倾杆');
    if (s.lift) row(`${s.lift > 0 ? '+' : '−'}${Math.round(Math.abs(s.lift) * 100)} 厘米`, '车身高度');
    card.notes.push({ text: '一套是一根轴的：左右两边一起换', tone: 'info' });
  }
  if (def.brakes) {
    row({ drum: '鼓刹', disc: '实心盘', vented: '通风盘', drilled: '打孔盘' }[def.brakes.kind], '形式');
    row(signPct(def.brakes.power - 1), '制动力');
    // (where it starts to fade: brakeHeat.ts, over a 20 °C day)
    row(formatTemp(Math.round((20 + BRAKE_HEAT[heatKindOf(def.id, def.brakes.kind)].fadeAt) / 10) * 10), '过热变软');
  }
  if (def.diff) {
    row({ open: '开放', lsd: '限滑', locked: '锁止' }[def.diff.kind], '形式');
    if (def.diff.kind === 'lsd') row(`${def.diff.bias} : 1`, '锁止比');
    card.notes.push({ text: def.diff.kind === 'open' ? '一边打滑，另一边也没劲' : def.diff.kind === 'lsd' ? '打滑的一边少分劲，抓地的一边多分' : '两边一起转：烂路最强，铺装路转弯发涩', tone: 'info' });
  }
  if (def.gearLever) row(def.gearLever.shift < 1 ? `快 ${Math.round((1 - def.gearLever.shift) * 100)}%` : '一般', '换挡');
  if (def.ignition) row(def.ignition.kind === 'key' ? '拧钥匙' : '按按钮', '点火方式');
  if (def.horn) row({ beep: '嘀嘀', trumpet: '一段曲子', air: '汽笛' }[def.horn.sound] ?? def.horn.sound, '声音');
  if (def.panel) {
    const p = def.panel;
    row(pct(p.armor), '防护');
    if (p.drag) row(`+${p.drag.toFixed(2)}`, '风阻');
    if (def.cat === 'door') row(p.window ? '有' : '没有', '车窗');
    if (p.cooling) row(signPct(p.cooling), '发动机散热', 'good');
  }
  if (def.bumper) {
    row(pct(def.bumper.ram), '撞击力');
    if (def.bumper.drag) row(`+${def.bumper.drag.toFixed(2)}`, '风阻');
    if (def.bumper.plow) row('能', '推雪');
  }
  if (def.lamp) {
    row(`×${def.lamp.light}`, '亮度');
    row(`×${def.lamp.reach}`, '照多远');
    row(`${def.lamp.watts} W`, '耗电');
  }
  if (def.mirror) row(`×${def.mirror.size}`, '镜面大小');
  if (def.roof) {
    const r = def.roof;
    row(`+${r.drag.toFixed(2)}`, '风阻');
    if (r.lightW) row(`${r.lightW} W`, '车顶灯');
    if (r.solarW) row(`${r.solarW} W`, '太阳能（停着也充电）', 'good');
    if (r.ram) row(pct(r.ram), '撞击力');
  }
  if (def.armor) {
    row(pct(def.armor.armor), '防护');
    row(`+${def.armor.drag.toFixed(2)}`, '风阻');
  }
  const s = salvageText(partSalvage(inst));
  if (s) row(s, '回收能得');
  if (inst.rust > 0.25) card.notes.push({ text: `锈 ${pct(inst.rust)}`, tone: 'info' });
  else if (inst.dirt > 0.4) card.notes.push({ text: '有点脏', tone: 'info' });
  return card;
}

/** Critical tyre wear & blowout alerts only (concise wheel/tire card). */
function tyreAlerts(card: ItemCard, t: PartInstance): void {
  const stage = tyreStage(t.tread ?? 1);
  if (t.flat) card.notes.push({ text: '爆胎了：装上去车身会塌偏', tone: 'warn' });
  else if (stage === 3) card.notes.push({ text: '胎纹磨穿：随时可能爆胎', tone: 'warn' });
  else if (stage === 2) card.notes.push({ text: '胎纹偏旧：雨天容易打滑', tone: 'info' });
}

// ------------------------------------------------------------------ tools

export function toolCard(t: Tool): ItemCard {
  const info = TOOL_INFO[t.kind];
  const blurb = t.kind === 'scraper' ? SCRAPER_BLURB[t.tier ?? 1] : t.kind === 'spray' ? SPRAY_BLURB[sprayTier(t)] : TOOL_BLURB[t.kind];
  const l = t.litres ?? 0;
  const cr = l > 0.01 ? toolCoolantRatio(t) : 0;
  const hasCoolant = cr > 1e-4;
  const crPct = hasCoolant ? Math.max(1, Math.min(100, Math.round(cr * 100))) : 0;
  const fullCoolant = cr >= 0.995;
  const card: ItemCard = {
    key: `tool:${t.uid}:${t.kind}:${t.fuel ?? ''}:${t.water ? 'w' : ''}:${hasCoolant ? `c${crPct}` : ''}:${t.colour ?? ''}:${t.tier ?? ''}`,
    icon: 'tool',
    cat: '工具',
    name:
      t.kind === 'jerrycan'
        ? l <= 0.01
          ? '油桶（空）'
          : t.water
            ? hasCoolant
              ? fullCoolant
                ? '油桶（冷却液）'
                : `油桶（冷却液 ${crPct}%）`
              : '油桶（清水）'
            : `油桶（${FUEL_ZH[CANONICAL_FUEL]}）`
        : t.kind === 'bottle' && hasCoolant && l > 0.01
          ? fullCoolant
            ? '冷却液壶'
            : `冷却液壶（${crPct}%）`
          : t.kind === 'scraper'
            ? SCRAPERS[t.tier ?? 1].name.zh
            : t.kind === 'spray'
              ? toolName(t)
              : info.name.zh,
    stars: blurb.stars,
    badges: [],
    blurb: blurb.zh,
    rows: [],
    bars: [],
    notes: [],
    foot: { mass: toolMass(t) },
  };
  if (t.kind === 'jerrycan') {
    if (l <= 0.01) {
      card.bars.push({ label: '液体含量', value: 0, max: info.capacity, text: `空的（0 / ${L(info.capacity)} L）`, tone: 'mid' });
      card.notes.push({ text: '空桶可加油，也能去水泵/水桶接水浇花', tone: 'info' });
    } else if (t.water) {
      if (hasCoolant) {
        const coolLabel = fullCoolant ? '冷却液' : `冷却液 ${crPct}%`;
        const coolL = l * cr;
        const waterL = l * (1 - cr);
        const parts: CardBar['parts'] = fullCoolant
          ? [{ tone: 'charge', value: l, text: `${L(l)} L 冷却液` }]
          : [
              { tone: 'charge', value: coolL, text: `${L(coolL)} L 冷却液 (${crPct}%)` },
              { tone: 'water', value: waterL, text: `${L(waterL)} L 水` },
            ];
        card.bars.push({ label: '液体含量', value: l, max: info.capacity, text: `${L(l)} / ${L(info.capacity)} L · ${coolLabel}`, tone: 'charge', parts });
        card.notes.push({ text: fullCoolant ? '含冷却液 · 不可饮用，只加散热器' : `含冷却液 · 不可饮用（${crPct}%），仅加散热器`, tone: 'warn' });
      } else {
        card.bars.push({ label: '液体含量', value: l, max: info.capacity, text: `${L(l)} / ${L(info.capacity)} L · 水`, tone: 'water', parts: [{ tone: 'water', value: l, text: `${L(l)} L 水` }] });
        card.notes.push({ text: '装的是清水：可浇花、倒水或给散热器加水', tone: 'ok' });
      }
    } else {
      card.bars.push(fuelBar('液体含量', { [CANONICAL_FUEL]: l }, info.capacity));
    }
    card.rows.push({ value: `${info.rate} L/秒`, label: '倒得多快' });
  } else if (t.kind === 'bottle') {
    if (l <= 0.01) {
      card.bars.push({ label: '液体含量', value: 0, max: info.capacity, text: `空的（0 / ${L(info.capacity)} L）`, tone: 'mid' });
    } else if (hasCoolant) {
      const coolLabel = fullCoolant ? '冷却液' : `冷却液 ${crPct}%`;
      const coolL = l * cr;
      const waterL = l * (1 - cr);
      const parts: CardBar['parts'] = fullCoolant
        ? [{ tone: 'charge', value: l, text: `${L(l)} L 冷却液` }]
        : [
            { tone: 'charge', value: coolL, text: `${L(coolL)} L 冷却液 (${crPct}%)` },
            { tone: 'water', value: waterL, text: `${L(waterL)} L 水` },
          ];
      card.bars.push({ label: '液体含量', value: l, max: info.capacity, text: `${L(l)} / ${L(info.capacity)} L · ${coolLabel}`, tone: 'charge', parts });
      card.notes.push({ text: fullCoolant ? '含冷却液 · 不可饮用，只加散热器' : `含冷却液 · 不可饮用（${crPct}%），仅加散热器`, tone: 'warn' });
    } else {
      card.bars.push({ label: '液体含量', value: l, max: info.capacity, text: `${L(l)} / ${L(info.capacity)} L · 水`, tone: 'water', parts: [{ tone: 'water', value: l, text: `${L(l)} L 水` }] });
    }
    card.rows.push({ value: `${info.rate} L/秒`, label: '倒得多快' });
  } else if (t.kind === 'oilcan') {
    card.bars.push({ label: '液体含量', value: l, max: info.capacity, text: `${L(l)} / ${L(info.capacity)} L`, tone: 'oil', parts: [{ tone: 'oil', value: l, text: `${L(l)} L 机油` }] });
    card.rows.push({ value: `${info.rate} L/秒`, label: '倒得多快' });
  } else if (t.kind === 'spray') {
    // (the paint left, in the can's colour; how long it sprays yet with the nozzle it is set to: coat.ts)
    const size = SPRAY_TIERS[sprayTier(t)];
    const left = sprayLeft(t);
    const nz = nozzleOf(t);
    card.bars.push({ label: '剩余漆量', value: left, max: size.capacity, text: `${Math.ceil(left - 1e-6)} / ${size.capacity}`, tone: 'good', colour: hexCss(paintHex(t.colour ?? 0)) });
    card.rows.push({ value: PALETTE[t.colour ?? 0]?.name.zh ?? '', label: '颜色' });
    card.rows.push({ value: nz.zh, label: (t.nozzle ?? 3) === GUN_NOZZLE ? '喷嘴（喷枪）' : '喷嘴' });
    card.rows.push({ value: left > 0 ? `约 ${Math.max(1, Math.round(left / nz.use))} 秒` : '0 秒', label: '还能喷' });
    if (left <= 0) card.notes.push({ text: '空了', tone: 'warn' });
    else {
    }
  } else if (t.kind === 'scraper') {
    card.rows.push({ value: `${Math.round(SCRAPERS[t.tier ?? 1].width * 100)} cm`, label: '刀口宽' });
  }
  const s = salvageText(toolSalvage(t));
  if (s) card.rows.push({ value: s, label: '回收能得' });
  return card;
}

// ------------------------------------------------------------------ items (food, drinks, clothes, junk …)

const ITEM_ICON: Record<ItemCat, CardIcon> = { food: 'food', drink: 'drink', med: 'med', wear: 'wear', pack: 'pack', lamp: 'electric', gear: 'tool', junk: 'box', crate: 'box' };
const SLOT_ZH: Record<WearSlot, string> = { hat: '戴在头上', jacket: '穿在身上', pants: '穿在腿上', shoes: '穿在脚上', gloves: '戴在手上' };
const DRINK_ZH: Record<DrinkLiquid, string> = {
  water: '水',
  soda: '橘子汽水',
  cola: '可乐',
  energy: '能量饮料',
  coffee: '热咖啡',
  milk: '牛奶',
  beer: '啤酒',
  spirit: '高粱烈酒',
  alcohol: '酒',
};

/** the colour of a drink's bar */
export function drinkTone(liquid: DrinkLiquid): Tone {
  return liquid === 'water' || liquid === 'milk' ? 'water' : liquid === 'beer' || liquid === 'spirit' || liquid === 'alcohol' ? 'alcohol' : liquid === 'coffee' || liquid === 'cola' ? 'oil' : liquid === 'soda' ? 'petrol' : 'charge';
}

/** what the recycler gives for it, in words ("10 废料 · 3 元件"), or '' for nothing */
export function salvageText(s: Partial<Record<string, number>>): string {
  return MATERIAL_IDS.filter((m) => (s[m] ?? 0) > 0)
    .map((m) => `${s[m]} ${MATERIALS[m].name.zh}`)
    .join(' · ');
}

/**
 * Counts every change in what things are called or what their cards say that cannot be seen in the things
 * themselves: the names and cards kept here are made again after it.
 */
let wordsVersion = 0;

/**
 * What things are called, or what their cards say, has changed for a reason that is not in the things (the
 * player has learnt what a kind is, a system's lines now read something else at once): the names and the
 * cards kept between frames are made again the next time they are asked for.
 */
export function itemWordsChanged(): void {
  wordsVersion++;
}

/** a name built for a stack or a drink, kept with what it was built for */
interface KeptLabel {
  item: string;
  n: number;
  litres: number;
  coolant: number;
  v: number;
  /** as itemName gives it; and without the count of a stack */
  text: string;
  plain: string;
}

const LABELS = new WeakMap<ItemInstance, KeptLabel>();

/** the name kept for a stack or a drink, made again when its kind, its count, its level or its coolant share changed */
function keptLabel(inst: ItemInstance, n: number): KeptLabel {
  const litres = inst.litres ?? 0;
  const cr = litres > 0.005 ? itemCoolantRatio(inst) : 0;
  const coolant = cr > 1e-4 ? Math.max(1, Math.min(100, Math.round(cr * 100))) : 0;
  let m = LABELS.get(inst);
  if (!m) {
    m = { item: '', n: 0, litres: 0, coolant: 0, v: -1, text: '', plain: '' };
    LABELS.set(inst, m);
  } else if (m.item === inst.item && m.n === n && m.litres === litres && m.coolant === coolant && m.v === wordsVersion) return m;
  m.item = inst.item;
  m.n = n;
  m.litres = litres;
  m.coolant = coolant;
  m.v = wordsVersion;
  if (coolant > 0 && itemDef(inst.item).drink) {
    const base = itemDef(inst.item).name.zh;
    const tag = cr >= 0.995 ? '冷却液' : `冷却液 ${coolant}%`;
    m.text = `${base}（${tag} ${litres.toFixed(2)} L）`;
    m.plain = m.text;
    return m;
  }
  m.text = itemName(inst);
  // (a stack's name ends in its count, " ×3": the name without it is what its slot is called)
  const cut = n > 1 ? m.text.lastIndexOf(' ×') : -1;
  m.plain = cut > 0 ? m.text.slice(0, cut) : m.text;
  return m;
}

/**
 * A thing's name as itemName gives it ("试验莓 ×3", "矿泉水（0.50 L）"), for the words on screen that ask for
 * it every frame: the string is built when the kind, the count or the level of the thing changes, and is the
 * same string until then. A plain thing's name is its kind's, and nothing is kept for it.
 */
export function itemLabel(inst: ItemInstance): string {
  const n = inst.n ?? 1;
  if (n <= 1 && !itemDef(inst.item).drink) return itemName(inst);
  return keptLabel(inst, n).text;
}

/** the same without a stack's count ("试验莓"): what a slot of the hotbar is called, the count being drawn in its corner */
export function itemLabelPlain(inst: ItemInstance): string {
  const n = inst.n ?? 1;
  if (n <= 1 && !itemDef(inst.item).drink) return itemName(inst);
  return keptLabel(inst, n).plain;
}

/** how fresh a thing that goes off is, in words (by freshStage: 0 fresh, 1 still good, 2 going off, 3 turned) */
export const FRESH_WORD: readonly Text[] = [
  { zh: '新鲜', en: 'Fresh' },
  { zh: '还行', en: 'Still good' },
  { zh: '快坏了', en: 'Going off' },
  { zh: '坏了', en: 'Turned' },
];
const FRESH_TONE: readonly Tone[] = ['good', 'mid', 'bad', 'bad'];

/** how long a thing still keeps where it is, in words ("约 14 小时"); the hours are the game's */
function keepsFor(hours: number): string {
  if (hours >= 48) return `约 ${Math.round(hours / 24)} 天`;
  if (hours >= 1) return `约 ${Math.round(hours)} 小时`;
  return '不到 1 小时';
}

/** a weight inside a thing ("0.15", "1.2", "12"): small things to the gram's hundred */
const kgOf = (kg: number): string => (kg >= 10 ? kg.toFixed(0) : kg >= 1 ? kg.toFixed(1) : kg.toFixed(2));

/** how full a thing that holds things is, 0 ... 1: by its slots or by the weight it bears, whichever is nearer its limit (the card's bar, and the bar under its slot on the hotbar) */
export function boxFullness(inst: ItemInstance, holds: NonNullable<ItemDef['holds']>): number {
  const used = inst.inside ? inst.inside.length : 0;
  return Math.max(used / holds.slots, holds.maxKg !== undefined ? insideMass(inst) / holds.maxKg : 0);
}

/** the most things in a basket a card names one by one (the rest are counted) */
const INSIDE_ROWS = 6;

// ---- lines other systems add to the cards of their own kinds

/**
 * What a system adds to the card of one of its kinds: it is handed the thing, the card as made so far (it
 * pushes rows, bars, notes or badges of its own, or changes what is there) and the world's time for freshNow.
 */
export type ItemCardLines = (inst: ItemInstance, card: ItemCard, nowS: number) => void;

const LINES_BY_ITEM = new Map<string, ItemCardLines[]>();
const LINES_BY_CAT = new Map<string, ItemCardLines[]>();

/**
 * A system's own lines on the cards of its kinds, without this file being edited: for one kind
 * ({ item: 'forage_basket' }) or for every kind of a category ({ cat: 'forage' }). Called once, as the
 * system's module is loaded. `add` runs each time such a card is made, after the lines made here, a
 * category's before a kind's, each in the order registered; a card on screen is made again when its thing's
 * kind, count, level, freshness or contents change and otherwise a few times a second (itemCardKept), so
 * `add` may read the thing's own `state` freely and need not be told when it changes (itemWordsChanged makes
 * every card again at once) — but it is never run per frame, and must not keep the card.
 */
export function registerItemCardLines(to: { readonly item: string } | { readonly cat: string }, add: ItemCardLines): void {
  const map = 'item' in to ? LINES_BY_ITEM : LINES_BY_CAT;
  const key = 'item' in to ? to.item : to.cat;
  const list = map.get(key);
  if (list) list.push(add);
  else map.set(key, [add]);
}

/** where a system's lines that threw are reported (null: written to the console, once for each message) */
let linesFault: ((where: string, error: unknown) => void) | null = null;
const faultsSaid = new Set<string>();

/** hand the faults of systems' card lines to the game's own report (the kernel's); null: back to the console */
export function setItemCardFault(report: ((where: string, error: unknown) => void) | null): void {
  linesFault = report;
}

/** a system's lines on one card: lines that throw are reported and passed over, the card is shown without them */
function addLines(list: ItemCardLines[] | undefined, of: string, inst: ItemInstance, card: ItemCard, nowS: number): void {
  if (!list) return;
  for (let i = 0; i < list.length; i++) {
    try {
      list[i](inst, card, nowS);
    } catch (e) {
      const where = `item card lines (${of})`;
      if (linesFault) linesFault(where, e);
      else if (!faultsSaid.has(`${where}: ${String(e)}`)) {
        faultsSaid.add(`${where}: ${String(e)}`);
        console.error(`${where}: ${String(e)}`);
      }
    }
  }
}

/**
 * The card of a thing: what its kind is and does, and how this one stands — how many in the stack, how fresh,
 * its quality, what is in it. nowS: the world clock's seconds (freshness is read against it).
 */
export function itemCard(inst: ItemInstance, nowS: number = itemNow()): ItemCard {
  const d = itemDef(inst.item);
  const n = countOf(inst);
  const stacks = stackMax(inst.item) > 1;
  const isConsumable =
    d.cat === 'food' ||
    d.cat === 'drink' ||
    d.cat === 'ingredient' ||
    d.cat === 'meal' ||
    d.cat === 'fish' ||
    (d.cat.startsWith('forage_') && !!d.eat) ||
    !!d.drink;
  const drinkCr = d.drink && (inst.litres ?? 0) > 0.005 ? itemCoolantRatio(inst) : 0;
  const drinkCoolPct = drinkCr > 1e-4 ? Math.max(1, Math.min(100, Math.round(drinkCr * 100))) : 0;
  const card: ItemCard = {
    key: drinkCoolPct > 0 ? `item:${inst.uid}:${inst.item}:c${drinkCoolPct}` : `item:${inst.uid}:${inst.item}`,
    icon: (ITEM_ICON as Partial<Record<string, CardIcon>>)[d.cat] ?? 'box',
    cat: itemCat(d.cat).name.zh,
    // (a stack's name says how many, as everywhere; a drink's is its kind's: what is in it is the card's first bar)
    name: d.drink ? d.name.zh : itemName(inst),
    stars: d.stars,
    badges: [],
    blurb: d.blurb,
    rows: [],
    bars: [],
    notes: [],
    foot: { mass: itemMass(inst) },
    ...(isConsumable ? { showStatsHeld: true as const } : {}),
  };
  // a kind that stacks: how many there are of how many a stack holds; what one of them does is said as one's
  const each = stacks ? '（每个）' : '';
  if (stacks) card.rows.push({ value: `${n} 个`, label: `一叠（最多 ${d.stack} 个）` });
  if (inst.q !== undefined) card.rows.push({ value: `${inst.q} 星`, label: '品质', stars: inst.q });
  if (d.eat && d.cat !== 'meal') {
    const rawUnsafe = isRawUnsafe(d);
    const effFood = rawUnsafe ? rawUnsafeFood(d.eat.food) : d.eat.food;
    const effHp = rawUnsafe ? Math.min(0, d.eat.hp) : d.eat.hp;
    const effEffect = rawUnsafe ? rawUnsafeEffect(d.eat.effect) : d.eat.effect;
    if (effFood > 0) {
      card.rows.push(
        rawUnsafe
          ? { value: `+${effFood}`, label: `生吃饱腹${each}（仅 30%）`, tone: 'bad' }
          : { value: `+${effFood}`, label: `饱腹${each}`, tone: 'good' },
      );
    }
    if (effHp > 0) card.rows.push({ value: `+${effHp}`, label: `生命${each}`, tone: 'good' });
    else if (effHp < 0) card.rows.push({ value: `${effHp}`, label: `生命${each}`, tone: 'bad' });
    if (!rawUnsafe && (effEffect === 'warm1' || effEffect === 'warm2')) {
      card.notes.push({ text: `吃完身上暖和一阵（${effEffect === 'warm2' ? '5' : '3'} 分钟）`, tone: 'ok' });
    }
    if (effEffect === 'sick2') {
      const warn =
        d.id === 'fly_agaric'
          ? '剧毒：生吃会重度闹肚子/中毒（慎食）'
          : d.id === 'ing_spoiled' || d.id === 'forage_spoiled'
            ? '已变质：食用会重度闹肚子'
            : rawUnsafe
              ? '生吃会重度闹肚子（仅 30% 饱腹）：煮熟后安全'
              : '食用会重度闹肚子';
      card.notes.push({ text: warn, tone: 'warn' });
    } else if (effEffect === 'sick1') {
      card.notes.push({
        text: rawUnsafe
          ? '生吃会闹肚子（3 分钟双倍口渴、半体力回复，仅 30% 饱腹）：煮熟后安全'
          : '食用会闹肚子（3 分钟双倍口渴、半体力回复）',
        tone: 'warn',
      });
    }
    if (d.eat.water) {
      if (d.eat.water > 0) card.rows.push({ value: `+${d.eat.water}`, label: `解渴${each}`, tone: 'good' });
      else card.rows.push({ value: `${d.eat.water}`, label: `口渴${each}`, tone: 'bad' });
    }
    if (!rawUnsafe && d.eat.temp) {
      card.rows.push({ value: formatTempDelta(d.eat.temp), label: '体温', tone: 'good' });
    }
    if (!rawUnsafe && d.eat.cure) card.notes.push({ text: '缓解闹肚子', tone: 'ok' });
    if (!rawUnsafe && d.eat.buffs?.length) {
      for (const bf of d.eat.buffs) {
        const def = BUFFS[bf.id];
        if (def) card.rows.push({ value: `${bf.sec}秒`, label: `超能力 · ${def.name.zh}`, tone: 'good' });
      }
    }
  }
  if (d.id === ND_BAT_REPAIR) {
    card.rows.push({ value: '+50%', label: '电瓶耐久上限', tone: 'good' });
    card.rows.push({ value: '一次性', label: '使用次数' });
    card.notes.push({ text: '对准电瓶长按使用：恢复 +50% 耐久上限并清理外壳脏锈', tone: 'ok' });
  } else if (d.id === 'nd_charger') {
    card.rows.push({ value: '+65%', label: '电瓶充电（不超上限）', tone: 'good' });
    card.notes.push({ text: '仅补充电量，不恢复耐久上限', tone: 'info' });
  }
  if (d.drink) {
    const l = inst.litres ?? 0;
    // (what is in it: its own where it can hold any — a bucket of rain, a mug of milk: core/v3/nd/water.ts)
    const q = inst.state?.liquid ?? d.drink.liquid;
    const hasLiquid = l > 0.005;
    const hasCoolant = drinkCoolPct > 0;
    const fullCoolant = drinkCr >= 0.995;
    const tone: Tone = !hasLiquid ? 'mid' : hasCoolant ? 'charge' : drinkTone(q);
    const liquidLabel = !hasLiquid ? '空的' : hasCoolant ? (fullCoolant ? '冷却液' : `冷却液 ${drinkCoolPct}%`) : DRINK_ZH[q];
    const barParts: CardBar['parts'] | undefined = !hasLiquid
      ? undefined
      : hasCoolant && !fullCoolant
        ? [
            { tone: 'charge', value: l * drinkCr, text: `${(l * drinkCr).toFixed(2)} L 冷却液 (${drinkCoolPct}%)` },
            { tone: 'water', value: l * (1 - drinkCr), text: `${(l * (1 - drinkCr)).toFixed(2)} L 水` },
          ]
        : [{ tone, value: l, text: `${l.toFixed(2)} L ${liquidLabel}` }];
    card.bars.push({
      label: '液体',
      value: l,
      max: d.drink.litres,
      text: hasLiquid ? `${l.toFixed(2)} / ${d.drink.litres} L · ${liquidLabel}` : `空的（0 / ${d.drink.litres} L）`,
      tone,
      ...(barParts ? { parts: barParts } : {}),
    });
    if (hasLiquid && hasCoolant) {
      card.notes.push({ text: fullCoolant ? '含冷却液 · 不可饮用，仅加散热器' : `含冷却液 · 不可饮用（${drinkCoolPct}%），仅加散热器`, tone: 'warn' });
    } else if (hasLiquid) {
      const perUnit = d.cat === 'drink' ? '（整瓶/罐）' : '（每 0.35 L）';
      if (q === 'water') {
        card.rows.push({ value: '+10', label: '解渴（每 0.1 L）', tone: 'good' });
      } else if (q === 'soda') {
        card.rows.push({ value: '+31', label: `解渴${perUnit}`, tone: 'good' });
        card.rows.push({ value: '25秒', label: '超能力 · 冰爽降温', tone: 'good' });
      } else if (q === 'cola') {
        card.rows.push({ value: '+30', label: `解渴${perUnit}`, tone: 'good' });
        card.rows.push({ value: '20秒', label: '超能力 · 疾风加速', tone: 'good' });
        card.rows.push({ value: '15秒', label: '超能力 · 冰爽降温', tone: 'good' });
      } else if (q === 'milk') {
        card.rows.push({ value: `+${MILK_FOOD}`, label: '饱腹（每升）', tone: 'good' });
        card.rows.push({ value: `+${MILK_WATER}`, label: '解渴（每升）', tone: 'good' });
        card.rows.push({ value: '25秒', label: '超能力 · 大力士', tone: 'good' });
        card.notes.push({ text: '直接治愈闹肚子', tone: 'ok' });
      } else if (q === 'beer') {
        card.rows.push({ value: '+11', label: `饱腹${perUnit}`, tone: 'good' });
        card.rows.push({ value: '+18', label: `解渴${perUnit}`, tone: 'good' });
        card.rows.push({ value: '25秒', label: '超能力 · 大力士', tone: 'good' });
        card.notes.push({ text: '轻微醉酒 15 秒', tone: 'warn' });
      } else if (q === 'spirit' || q === 'alcohol') {
        card.rows.push({ value: '-5', label: '口渴（每升）', tone: 'bad' });
        card.notes.push({ text: '重度醉酒 25 秒 · 寒冷中加快体温散失', tone: 'warn' });
      } else if (q === 'coffee') {
        card.rows.push({ value: `+${Math.round(COFFEE_QUENCH)}`, label: '解渴（每 0.1 L）', tone: 'good' });
        card.rows.push({ value: '35秒', label: '超能力 · 暖身抗寒', tone: 'good' });
        card.rows.push({ value: '30秒', label: '超能力 · 疾风提神', tone: 'good' });
      } else {
        card.rows.push({ value: '+9', label: `解渴${perUnit}`, tone: 'good' });
        card.rows.push({ value: '30秒', label: '超能力 · 超级疾风', tone: 'good' });
      }
    }
  }
  if (d.heal) {
    if (d.heal.hp > 0) card.rows.push({ value: `+${d.heal.hp}`, label: '生命（马上）', tone: 'good' });
    if (d.heal.warm) card.rows.push({ value: formatTempDelta(d.heal.warm), label: '体温', tone: 'good' });
    if (d.heal.cap) card.rows.push({ value: `+${d.heal.cap}`, label: '健康', tone: 'good' });
    if (d.heal.cure) card.notes.push({ text: '治吃坏的肚子', tone: 'ok' });
    if (d.heal.treat) card.notes.push({ text: '治受伤', tone: 'ok' });
  }
  if (d.revive) card.notes.push({ text: `倒下时自动用上 · 生命 ${d.revive.hp}`, tone: 'ok' });
  if (d.wear) {
    card.rows.push({ value: `+${d.wear.warmth}`, label: `保暖 · ${SLOT_ZH[d.wear.slot]}`, tone: 'good' });
    if (d.wear.waterproof && d.wear.waterproof > 0) card.rows.push({ value: pct(d.wear.waterproof), label: '防水抗湿', tone: 'good' });
  }
  if (d.pack) card.rows.push({ value: `+${d.pack.slots} 格`, label: '快捷栏', tone: 'good' });
  if (d.lamp) {
    const ch = chargeLeft(inst, BATTERY.charge);
    const chPct = Math.round((ch / BATTERY.charge) * 100);
    const isStd = inst.item === 'lamp_std';
    card.rows.push({ value: `${d.lamp.range} m`, label: '近距泛光' });
    card.rows.push({ value: isStd ? '0.20/秒 · 白光' : '0.24/秒 · 暖黄', label: '耗电与光色' });
    card.bars.push({ label: '电量', value: ch, max: BATTERY.charge, text: `${chPct}%`, tone: chPct > 25 ? 'charge' : 'bad' });
    card.notes.push(
      ch <= 0
        ? { text: '没电了：装入干电池后可用', tone: 'warn' }
        : { text: '装在头灯槽，按 L 开关（与手电共用干电池）', tone: 'info' },
    );
  }
  if (d.gear?.kind === 'hammer') card.bars.push({ label: '还能砸', value: inst.uses ?? 0, max: d.gear.uses ?? 1, text: `${inst.uses ?? 0} / ${d.gear.uses} 下`, tone: 'mid' });
  if (d.portions !== undefined) card.bars.push({ label: '还剩', value: inst.uses ?? 0, max: d.portions, text: `${inst.uses ?? 0} / ${d.portions} 份`, tone: 'mid' });
  // a thing that goes off: how fresh, in words, and how long it still keeps where it is
  if (d.perish) {
    const f = freshNow(inst, nowS);
    const st = freshStage(f);
    const rate = inst.fk ?? 1;
    const keeps = st === 3 ? '' : rate > 0 ? ` · 还能放${keepsFor((f * d.perish.hours) / rate)}` : ' · 放在这里不会坏';
    card.bars.push({ label: '新鲜程度', value: f, max: 1, text: `${FRESH_WORD[st].zh}${keeps}`, tone: FRESH_TONE[st] });
  }
  // a thing that holds things: how full, and what is in it
  // (one that is opened to be looked into — a nightstand's drawer: ItemDef.holds.shut — says nothing of it while shut)
  if (d.holds?.shut && !inst.state?.open?.length) card.notes.push({ text: '关着', tone: 'info' });
  else if (d.holds) {
    const h = d.holds;
    const ins = inst.inside;
    const used = ins ? ins.length : 0;
    const kg = insideMass(inst);
    const weight = h.maxKg !== undefined ? `${kgOf(kg)} / ${h.maxKg} kg` : `${kgOf(kg)} kg`;
    card.bars.push({ label: '装着', value: boxFullness(inst, h), max: 1, text: `${used} / ${h.slots} 格 · ${weight}`, tone: 'mid' });
    if (ins) {
      for (let i = 0; i < ins.length && i < INSIDE_ROWS; i++) {
        const x = ins[i];
        const xd = itemDef(x.item);
        const st: FreshStage = xd.perish ? freshStage(freshNow(x, nowS)) : 0;
        // (a kind the player does not know yet goes by the name it goes by everywhere: the veil of items.ts)
        const xn = (itemVeil(x.item) ?? xd.name).zh;
        const baitMax = BAIT_MAX_USES[x.item];
        const qtyVal =
          x.item === 'bait_spoon'
            ? `${x.state?.lureUses ?? SPOON_MAX_USES}/${SPOON_MAX_USES} 次`
            : baitMax
              ? `${baitUsesLeft(x)}/${baitMax} 次`
              : `×${countOf(x)}`;
        card.rows.push({ value: qtyVal, label: st >= 2 ? `${xn}（${FRESH_WORD[st].zh}）` : xn, ...(st >= 2 ? { tone: 'bad' as const } : {}) });
      }
      if (ins.length > INSIDE_ROWS) card.rows.push({ value: `+${ins.length - INSIDE_ROWS}`, label: '还有别的' });
    } else card.notes.push({ text: '空的', tone: 'info' });
    if (inst.state?.unpowered) card.notes.push({ text: '没电了：里面和外面坏得一样快', tone: 'warn' });
    else if (h.decay !== undefined && h.decay !== 1) card.notes.push({ text: h.decay <= 0 ? '里面不会坏' : `里面坏得${h.decay < 1 ? '慢' : '快'} · ${Math.round(h.decay * 100)}%`, tone: h.decay < 1 ? 'ok' : 'warn' });
  }
  const s = salvageText(salvageOf(inst));
  if (s) card.rows.push({ value: s, label: '回收能得' });
  // what systems add to the cards of their own kinds
  addLines(LINES_BY_CAT.get(d.cat), `category ${d.cat}`, inst, card, nowS);
  addLines(LINES_BY_ITEM.get(d.id), d.id, inst, card, nowS);
  return card;
}

/** how long a card made for the words on screen is kept at the most while nothing it was made for has changed (s) */
const CARD_KEEP_S = 0.25;

/** a card kept, with what of its thing it was made for */
interface KeptCard {
  card: ItemCard;
  item: string;
  n: number;
  litres: number;
  coolant: number;
  uses: number;
  q: number;
  /** freshness in fiftieths (−1: it does not go off) */
  fresh: number;
  /** how many stacks are in it, and how many things in all */
  inside: number;
  many: number;
  /** the words' version it was made at (itemWordsChanged) */
  v: number;
  /** when it was made, on the asker's clock */
  t: number;
}

const KEPT = new WeakMap<ItemInstance, KeptCard>();

/**
 * A thing's card for the words on screen, which ask for it every frame: the card made last time, the same
 * object, while nothing it says has changed — its kind, its count, its level, how fresh it is (in fiftieths),
 * what is in it (how many stacks, how many things) — and for CARD_KEEP_S at the most (what the things inside
 * are, how fresh they are and what a system's own lines read is not followed here). So a card costs nothing
 * in the frames between, and a count or a kind that changes shows at once. `t`: the asker's own clock in seconds (the player's).
 * The card is marked `kept`: do not write into it.
 */
export function itemCardKept(inst: ItemInstance, nowS: number, t: number): ItemCard {
  const d = itemDef(inst.item);
  const n = inst.n ?? 1;
  const litres = inst.litres ?? -1;
  const cr = d.drink && litres > 0.005 ? itemCoolantRatio(inst) : 0;
  const coolant = cr > 1e-4 ? Math.max(1, Math.min(100, Math.round(cr * 100))) : 0;
  const uses = d.lamp
    ? Math.round(chargeLeft(inst, BATTERY.charge))
    : (inst.uses ?? inst.state?.baitUses ?? inst.state?.lureUses ?? -1);
  const q = inst.q ?? 0;
  const fresh = d.perish ? Math.round(freshNow(inst, nowS) * 50) : -1;
  const ins = inst.inside;
  const inside = ins ? ins.length : 0;
  let many = 0;
  if (ins) for (let i = 0; i < ins.length; i++) many += ins[i].n ?? 1;
  let m = KEPT.get(inst);
  if (m && m.item === inst.item && m.n === n && m.litres === litres && m.coolant === coolant && m.uses === uses && m.q === q && m.fresh === fresh && m.inside === inside && m.many === many && m.v === wordsVersion && t >= m.t && t - m.t < CARD_KEEP_S) return m.card;
  const card = itemCard(inst, nowS);
  card.kept = true;
  if (!m) {
    m = { card, item: inst.item, n, litres, coolant, uses, q, fresh, inside, many, v: wordsVersion, t };
    KEPT.set(inst, m);
    return card;
  }
  m.card = card;
  m.item = inst.item;
  m.n = n;
  m.litres = litres;
  m.coolant = coolant;
  m.uses = uses;
  m.q = q;
  m.fresh = fresh;
  m.inside = inside;
  m.many = many;
  m.v = wordsVersion;
  m.t = t;
  return card;
}

// ------------------------------------------------------------------ vehicles

const KIND_ZH: Record<string, string> = { sedan: '轿车', pickup: '皮卡', moto: '摩托', rv: '房车', van: '面包车', offroad: '越野车', wagon: '旅行车', sports: '跑车', truck: '货车' };

export function vehicleCard(v: ModVehicle): ItemCard {
  const b = v.build;
  const frame = v.view.frame;
  const d = v.sys.derived;
  const card: ItemCard = {
    key: `vehicle:${b.uid}`,
    icon: 'car',
    cat: `车辆 · ${KIND_ZH[frame.kind] ?? ''}`,
    name: frame.name.zh,
    stars: 0,
    badges: [],
    blurb: FRAME_BLURB[frame.id] ?? '',
    rows: [],
    bars: [],
    notes: [],
    foot: { mass: d.mass, cond: b.cond },
  };
  if (d.engine) {
    card.badges.push({ text: FUEL_BADGE[CANONICAL_FUEL], tone: FUEL_BADGE_TONE[CANONICAL_FUEL] });
  }
  const at = (cat: Category): PartInstance | null => {
    const m = frame.mounts.find((mm) => mm.cat === cat && b.parts[mm.id]);
    return m ? b.parts[m.id] : null;
  };
  const tank = at('fuelTank');
  if (tank) card.bars.push(fuelBar('油箱', tank.fluids.fuel ?? {}, partDef(tank.part).fuelTank!.litres));
  const eng = at('engine');
  if (eng && partDef(eng.part).engine!.oilL > 0) {
    const max = partDef(eng.part).engine!.oilL;
    card.bars.push({ label: '机油', value: eng.fluids.oilL ?? 0, max, text: `${L(eng.fluids.oilL ?? 0)} / ${L(max)} L`, tone: 'oil' });
  }
  const rad = at('radiator');
  if (rad && eng && partDef(eng.part).engine!.cooling === 'water') {
    const max = partDef(rad.part).radiator!.coolantL;
    card.bars.push({ label: '冷却液', value: rad.fluids.coolantL ?? 0, max, text: `${L(rad.fluids.coolantL ?? 0)} / ${L(max)} L`, tone: 'water' });
  }
  const bat = at('battery');
  if (bat) {
    const cap = batteryCapShare(bat.cond);
    const ch = Math.max(0, Math.min(cap, Number.isFinite(bat.fluids.charge) ? bat.fluids.charge! : 0));
    card.bars.push({
      label: '电瓶',
      value: ch,
      max: 1,
      cap,
      text: cap < 0.995 ? `${pct(ch)} / 上限 ${pct(cap)}` : pct(ch),
      tone: ch < 0.2 ? 'bad' : 'charge',
    });
  }
  // what it still needs: the blocking problems first, then what it will suffer from
  const block = [...crankProblems(b), ...runProblems(b).filter((p) => p.severity === 'block'), ...driveProblems(b)];
  const warn = [...runProblems(b).filter((p) => p.severity === 'warn'), ...warnings(b)];
  for (const p of block.slice(0, 3)) card.notes.push({ text: p.text.zh, tone: 'warn' });
  if (block.length > 3) card.notes.push({ text: `还有 ${block.length - 3} 个问题`, tone: 'warn' });
  const isLimp = v.sys.limp || (!!eng && eng.cond <= 0);
  if (isLimp) card.notes.push({ text: '发动机磨损严重（跛行限速 26 km/h）', tone: 'warn' });
  if (!block.length && !isLimp) card.notes.push({ text: '能开', tone: 'ok' });
  const shownWarn = warn.slice(0, block.length ? 1 : 2);
  for (const p of shownWarn) card.notes.push({ text: p.text.zh, tone: 'info' });
  const noLever = v.sys.missingGearLever || warn.some((p) => p.code === 'no_gearlever');
  if (noLever && !shownWarn.some((p) => p.code === 'no_gearlever')) {
    const glWarn = warn.find((p) => p.code === 'no_gearlever');
    card.notes.push({ text: glWarn ? glWarn.text.zh : '没有挡杆：可自动前进换挡，无法倒车/驻车', tone: 'info' });
  }
  return card;
}

/**
 * A part held up to a mount: the vehicle as it is against the vehicle with the part on it (stats.ts
 * compare), and what would come off into the hands.
 */
export function fitCard(v: ModVehicle, mountLabel: string, inst: PartInstance, lines: StatLine[], current?: PartInstance | null): ItemCard {
  const frame = v.view.frame;
  const def = partDef(inst.part);
  const s = (x: StatLine['before']): string => (typeof x === 'string' ? x : x.zh);
  const rows: CardRow[] = lines
    .filter((l) => l.note || s(l.before) !== s(l.after))
    .map((l) => (l.note ? { value: s(l.after), label: l.label.zh } : { value: s(l.after), from: s(l.before), label: l.label.zh, tone: l.better > 0 ? 'good' : l.better < 0 ? 'bad' : undefined }));
  // B4: always display tyre condition/tread comparison even when swapping identical tyre models (or losing a tyre to a bare rim)
  if (def.cat === 'tire' || def.cat === 'rim') {
    const newTire = def.cat === 'tire' ? inst : (inst.sub.tire ?? null);
    let curTire: PartInstance | null = null;
    if (current !== undefined) {
      curTire = current ? (partDef(current.part).cat === 'tire' ? current : (current.sub.tire ?? null)) : null;
    } else {
      const m = frame.mounts.find((mm) => mm.id === mountLabel || mm.label.zh === mountLabel || mm.label.en === mountLabel);
      const onHub = m ? v.build.parts[m.id] : undefined;
      curTire = onHub ? (partDef(onHub.part).cat === 'tire' ? onHub : (onHub.sub.tire ?? null)) : null;
    }
    if (newTire) rows.unshift(tyreCompareRow(newTire, curTire));
    else if (curTire) rows.unshift({ label: '胎纹成色', from: tyreCondText(curTire), value: '无胎', tone: 'bad' });
  }
  const card: ItemCard = {
    key: `fit:${v.build.uid}:${mountLabel}:${inst.uid}`,
    icon: 'car',
    cat: `装上之后 · ${frame.name.zh}的${mountLabel}`,
    name: def.name.zh,
    stars: 0,
    badges: [],
    blurb: '',
    // (only what it changes)
    rows,
    bars: [],
    // (what stops it going on is said when the button is pressed, not here: docs/V3/plan/prompts.md §五)
    notes: [],
    foot: {},
  };
  if (!card.rows.length) card.notes.push({ text: '数值不变', tone: 'info' });
  return card;
}

// ------------------------------------------------------------------ the workshop's machines

export function deviceCard(dv: GarageDevice): ItemCard {
  if (dv.card) return dv.card;
  const info = DEVICE_BLURB[dv.id];
  const rawName = info?.name ?? dv.word.zh;
  const name = rawName.replace(/<[^>]+>/g, '');
  const cat = info ? '车库设备' : dv.id.startsWith('door:') || dv.id.startsWith('nd-build:') ? '建筑' : '设施';
  return {
    key: `device:${dv.id}`,
    icon: 'device',
    cat,
    name,
    stars: 0,
    badges: [],
    blurb: info?.zh ?? '',
    rows: [],
    bars: [],
    notes: dv.state ? [{ text: dv.state.zh.replace(/<[^>]+>/g, ''), tone: 'info' }] : [],
    foot: {},
  };
}

