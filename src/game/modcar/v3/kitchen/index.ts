/**
 * The kitchen module (docs/V3/plan/cooking.md): sixty ingredients, cookware one carries and sets down, a cassette
 * stove that burns canisters of gas, and what comes out of the pot.
 *
 * As this file is loaded it brings its kinds into the catalogue (core/v3/kitchen/items.ts: the ingredients whole and
 * cut, the cookware, every dish) and puts the lines on their cards: a stove's gas, flame and what stands on it, a
 * vessel's contents and how far along they are, a board's, a serving's food and whether it came out perfect, the
 * dishes an ingredient is known to go into. Installed, it is the system "kitchen" (system.ts: the devices the mark
 * finds, the ghosts of the thing in the hands, the cooking), the recipe book in the save (the slice "kitchen"), and
 * the developer's tab 厨房 (devTab.ts). The rules are in core/v3/kitchen.
 */
import type { SaveSlice } from '../../../../core/kernel/slices';
import { DURABILITY_SPECS, durabilityOf, isBroken } from '../../../../core/modcar/durability';
import { hasItemCat, itemDef, registerItemCat, registerItems, retireItem, type ItemInstance } from '../../../../core/modcar/items';
import { KITCHEN_CAT } from '../../../../core/v3/appliances/items';
import { asksFor, cleanBook, knows, newBook, pinned, type BookData } from '../../../../core/v3/kitchen/book';
import { defaultDishBuffs, dishesWith, STAR_DEFAULT_FOOD } from '../../../../core/v3/kitchen/cook';
import { DISH, RETIRED_DISHES, WAYS } from '../../../../core/v3/kitchen/dishes';
import { dishItem, GAS, GAS_FULL, HOB, INGREDIENT_CAT, KITCHEN_ITEMS, MEAL_CAT, portionOf, RETIRED_COOKWARE, STOVE, STOVE2, VESSEL, WAY_OF } from '../../../../core/v3/kitchen/items';
import { burnersOf, fireOf, gasOf, hasCanister, phaseOf, potOf, POT_WATER_MAX, potWaterOf, SOUP_WATER_L, TOSSES, vesselOf } from '../../../../core/v3/kitchen/kit';
import { FOOD, FOODS, GARDEN_BED, LARDER_SHELF, LIKES, RETIRED_INGREDIENTS } from '../../../../core/v3/kitchen/pantry';
import { FOOD_LOOK } from '../../../../core/v3/kitchen/looks';
import { BUFFS } from '../../../../core/v3/cooking/buffs';
import { addLarder } from '../../../../core/modcar/loot';
import { registerItemCardLines, type ItemCard } from '../../itemInfo';
import type { GameContext } from '../../kernel/context';
import type { GameModule } from '../../kernel/modules';
import { kitchenTab } from './devTab';
import { Kitchen } from './system';
// (the cookware is listed with the appliances' kitchen things: their category is theirs to register, first)
import '../appliances';

// ------------------------------------------------------------------ content, as the module is loaded

// the doubles of Nomad Drive's kitchen (docs/V3/plan/growth.md §三): one in a save is read as the kitchen's own — its
// stoves are the cassette stove (what stood on them lost: its pans and its meat were its own), its pan and pot the
// kitchen's, its meat raw beef or chicken whatever it was cooked to, the foods of the same name the kitchen's
const plain = (into: string) => (r: Record<string, unknown>): void => {
  r.item = into;
  delete r.state;
};
for (const id of ['nd_stove_1', 'nd_stove_2', 'nd_stove_3']) retireItem(id, plain('kit_stove'));
retireItem('nd_pan', plain('kit_pan'));
retireItem('nd_cooking_pot', plain('kit_pot'));
for (const id of ['nd_steak', 'nd_steak_mid', 'nd_steak_well', 'nd_steak_burnt']) retireItem(id, plain('ing_beef'));
for (const id of ['nd_drumstick', 'nd_drumstick_mid', 'nd_drumstick_well', 'nd_drumstick_burnt']) retireItem(id, plain('ing_chicken'));
for (const id of ['apple', 'tomato', 'potato', 'watermelon']) retireItem(`nd_${id}`, `ing_${id}`);
retireItem('nd_banana', 'ing_apple');
retireItem('nd_orange', 'ing_lemon');
retireItem('nd_milk', 'ing_milk');
// Retire 32 non-golden ingredients (whole + cut), 4 legacy cookware vessels, and retired dishes into golden equivalents
for (const [oldId, nextId] of Object.entries(RETIRED_INGREDIENTS)) {
  retireItem(`ing_${oldId}`, `ing_${nextId}`);
  retireItem(`cut_${oldId}`, FOOD_LOOK[nextId]?.chop ? `cut_${nextId}` : `ing_${nextId}`);
}
for (const [oldKit, nextKit] of Object.entries(RETIRED_COOKWARE)) retireItem(oldKit, plain(nextKit));
retireItem('cook_jar', plain('kit_pot'));
retireItem('cook_cooler', plain('kit_cooler'));
for (const [oldDish, nextDish] of Object.entries(RETIRED_DISHES)) retireItem(dishItem(oldDish), dishItem(nextDish));

if (!hasItemCat(KITCHEN_CAT.id)) registerItemCat(KITCHEN_CAT);
registerItemCat(INGREDIENT_CAT);
registerItemCat(MEAL_CAT);
registerItems(KITCHEN_ITEMS);
// (what of the pantry the places by the road keep, and on which shelf: a world of version 7's cupboards, refrigerators
// and cool boxes hold it — docs/V3/plan/finish.md §二 4, §八 1)
addLarder(FOODS.filter((f) => LARDER_SHELF[f.id]).map((f) => ({ item: `ing_${f.id}`, star: f.star, shelf: LARDER_SHELF[f.id], ...(LIKES[f.id] ? { likes: LIKES[f.id] } : {}) })));
// Hunter gamebags also yield fresh prime beef in later chapters
addLarder([{ item: 'ing_beef', star: FOOD.beef.star, shelf: 'game', likes: 'cold' }]);
// (and what still comes up in a garden's bed behind a house: docs/V3/plan/finish.md §八 1)
addLarder(GARDEN_BED.map((id) => ({ item: `ing_${id}`, star: FOOD[id].star, shelf: 'bed' as const, ...(LIKES[id] ? { likes: LIKES[id] } : {}) })));

/** the game's one kitchen */
export const kitchen = new Kitchen();
let game: GameContext | null = null;

const PHASE_ZH = { raw: '还是生的', cooking: '快好了', right: '正好', over: '有点过了', burnt: '焦了' } as const;
const portionName = (id: string): string => FOOD[id]?.zh ?? itemDef(id).name.zh;

/** a gas bar: how full, and how long that burns on a high flame */
function gasBar(card: ItemCard, gas: number): void {
  const min = gas / 60;
  card.bars.push({
    label: '燃气',
    value: gas,
    max: GAS_FULL,
    text: gas <= 0 ? '空了' : `${Math.round((gas / GAS_FULL) * 100)}% · 大火约 ${min >= 1 ? `${Math.round(min)} 分钟` : `${Math.round(gas)} 秒`}`,
    tone: gas <= 0 ? 'bad' : gas < GAS_FULL * 0.15 ? 'mid' : 'good',
  });
}

const HOB_BROKEN_MSG = '电磁炉已报废停机（不可维修，可送入回收机返材）';

/** what is in a vessel, and how far along */
function potLines(card: ItemCard, inst: ItemInstance): void {
  const v = vesselOf(inst);
  if (!v) return;
  const way = WAY_OF[v];
  if (way === 'boil') {
    const w = potWaterOf(inst);
    card.bars.push({
      label: '水量',
      value: w,
      max: POT_WATER_MAX,
      text: `${w.toFixed(2)} / ${POT_WATER_MAX.toFixed(1)} L${w >= SOUP_WATER_L - 1e-4 ? ' · 可炖汤' : ` · 需 ≥ ${SOUP_WATER_L} L`}`,
      tone: w >= SOUP_WATER_L - 1e-4 ? 'water' : w > 0.01 ? 'mid' : 'bad',
    });
  }
  const pot = potOf(inst);
  if (!pot) {
    card.notes.push({ text: '空的', tone: 'info' });
    return;
  }
  card.rows.push({ value: `${pot.items.length} 样`, label: pot.items.map((p) => portionName(p.id)).join('、') });
  if (pot.out) card.notes.push({ text: '锅里还有一份', tone: 'ok' });
  else if (!WAYS[way].heats) card.notes.push({ text: (pot.toss ?? 0) >= 1 ? '拌好了' : `拌 ${Math.round((pot.toss ?? 0) * TOSSES)}/${TOSSES}`, tone: (pot.toss ?? 0) >= 1 ? 'ok' : 'info' });
  else {
    const ph = phaseOf(inst);
    card.notes.push({ text: `火候：${PHASE_ZH[ph]}`, tone: ph === 'right' ? 'ok' : ph === 'over' || ph === 'burnt' ? 'warn' : 'info' });
  }
}

registerItemCardLines({ item: STOVE }, (inst, card) => {
  if (hasCanister(inst)) gasBar(card, gasOf(inst));
  else card.notes.push({ text: '没有燃气罐', tone: 'warn' });
  const f = fireOf(inst);
  card.rows.push({ value: f === 2 ? '大火' : f === 1 ? '小火' : '关着', label: '火' });
  const v = vesselOf(inst);
  card.rows.push({ value: v ? itemDef(v).name.zh : '空着', label: '炉头上' });
  potLines(card, inst);
});
// (the two-burner stove: each burner's canister, flame and vessel)
registerItemCardLines({ item: STOVE2 }, (inst, card) => {
  burnersOf(inst).forEach((b, i) => {
    const side = i === 0 ? '左' : '右';
    const f = fireOf(b);
    const v = vesselOf(b);
    card.rows.push({ value: `${hasCanister(b) ? `气 ${Math.round((gasOf(b) / GAS_FULL) * 100)}%` : '没有燃气罐'} · ${f === 2 ? '大火' : f === 1 ? '小火' : '关着'} · ${v ? itemDef(v).name.zh : '空着'}`, label: `${side}边的炉头` });
  });
});
// (the hob: its durability, heat and what stands on it; the power it draws on is the power module's line)
registerItemCardLines({ item: HOB }, (inst, card) => {
  const broken = isBroken(inst);
  const dur = durabilityOf(inst);
  const leftMin = Math.ceil((dur * DURABILITY_SPECS.kit_hob.maxUnits) / 60 - 1e-6);
  card.bars.push({
    label: '耐久',
    value: dur,
    max: 1,
    text: broken ? '已报废停机' : `${Math.round(dur * 100)}%（高火约 ${Math.max(0, leftMin)} 分钟）`,
    tone: dur > 0.45 ? 'good' : dur > 0.2 ? 'mid' : 'bad',
  });
  if (broken) card.notes.push({ text: HOB_BROKEN_MSG, tone: 'warn' });
  const f = fireOf(inst);
  card.rows.push({ value: broken ? '已报废' : f === 2 ? '大火' : f === 1 ? '小火' : '关着', label: '电炉' });
  const v = vesselOf(inst);
  card.rows.push({ value: v ? itemDef(v).name.zh : '空着', label: '炉盘上' });
  potLines(card, inst);
});
registerItemCardLines({ item: GAS }, (inst, card) => gasBar(card, gasOf(inst)));
for (const id of Object.values(VESSEL)) registerItemCardLines({ item: id }, (inst, card) => potLines(card, inst));
registerItemCardLines({ cat: MEAL_CAT.id }, (inst, card) => {
  const meal = inst.state?.meal;
  const dishId = inst.item.startsWith('dish_') ? inst.item.slice(5) : '';
  const def = DISH[dishId];
  if (meal?.zh) card.name = meal.zh;
  if (meal?.stars) card.stars = meal.stars;
  const stars = meal?.stars ?? def?.stars ?? 0;
  const food = meal?.food ?? (def ? STAR_DEFAULT_FOOD[Math.max(1, Math.min(5, def.stars))] : itemDef(inst.item).eat?.food ?? 0);
  const water = meal?.water ?? (def ? WAYS[def.way].water : 0);
  const hp = def ? Math.round(stars * 2 * (meal?.perfect ? 1.5 : 1)) : 0;
  const buffs = meal?.buffs ?? (def ? defaultDishBuffs(def) : []);
  if (food > 0) card.rows.push({ value: `+${food}`, label: '饱腹', tone: 'good' });
  if (water > 0) card.rows.push({ value: `+${water}`, label: '解渴', tone: 'good' });
  if (hp > 0) card.rows.push({ value: `+${hp}`, label: '生命', tone: 'good' });
  if (def?.way === 'boil') card.rows.push({ value: '+1.5 °C', label: '热汤暖胃', tone: 'good' });
  for (const b of buffs) {
    const bd = BUFFS[b.id];
    if (bd) card.rows.push({ value: `${b.sec}秒`, label: `超能力 · ${bd.name.zh}`, tone: 'good' });
  }
  if (meal?.perfect) card.badges.push({ text: '完美', tone: 'note' });
  if (meal?.ware) card.notes.push({ text: '吃完返还餐具', tone: 'info' });
});
registerItemCardLines({ cat: INGREDIENT_CAT.id }, (inst, card) => {
  const p = portionOf(inst.item);
  if (!p) return;
  const catBuff = FOOD[p.id]?.catalyst;
  if (catBuff && BUFFS[catBuff]) {
    card.rows.push({ value: BUFFS[catBuff].name.zh, label: '入锅催化', tone: 'good' });
  }
  const b = kitchen.book;
  const { named } = dishesWith(p.id);
  const known = named.filter((d) => knows(b, d.id));
  if (known.length) card.notes.push({ text: `做过：${known.slice(0, 4).map((d) => d.zh).join('、')}${known.length > 4 ? '…' : ''}`, tone: 'info' });
  const pin = pinned(b);
  if (pin && asksFor(pin, p.id)) card.notes.push({ text: `钉住的「${pin.zh}」要它`, tone: 'ok' });
});

// ------------------------------------------------------------------ the recipe book in the save

const book: SaveSlice<BookData> = {
  id: 'kitchen',
  version: 1,
  snapshot: () => {
    const b = kitchen.book;
    return Object.keys(b.made).length || b.fails.length || b.pin || b.tips?.length ? b : undefined;
  },
  restore: (data) => {
    kitchen.book = cleanBook(data);
  },
  clear: () => {
    kitchen.book = newBook();
  },
};

// ------------------------------------------------------------------ the module

export default {
  id: 'kitchen',
  systems: [kitchen],
  slices: [book],
  interact: [kitchen],
  devTabs: [kitchenTab(kitchen, () => game)],
  setup: (ctx) => {
    game = ctx;
    // a meal eaten: what the serving feeds, and the plate back
    ctx.events.on('body:ate', (e) => kitchen.ate(ctx, e.item));
  },
} satisfies GameModule;
