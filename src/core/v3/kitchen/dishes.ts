/**
 * Two-layer emergent dish definitions across the 3 core cookware vessels:
 *   fry  -> kit_pan  (Frying pan)
 *   boil -> kit_pot  (Soup pot)
 *   mix  -> kit_bowl (Mixing bowl — no heat)
 *
 * Layer 1 (`named` & `feast`): ~42 iconic signature dishes (including pan-seared steak!)
 *   which tolerate ANY extra normal ingredients without ever turning into dubious mess.
 * Layer 2 (`home`): 100%-coverage emergent fallback templates (every combination of 1–5 normal
 *   ingredients produces a real named dish with real hunger, water, and burst buffs).
 *
 * Pure data; cook.ts reads it.
 */
export type Way = 'fry' | 'boil' | 'mix';

export const WAYS: Readonly<Record<Way, { zh: string; en: string; cookware: string; heats: boolean; gain: number; water: number }>> = {
  fry: { zh: '煎炒', en: 'Fry', cookware: 'pan', heats: true, gain: 1.8, water: 0 },
  boil: { zh: '煮炖', en: 'Boil', cookware: 'pot', heats: true, gain: 1.9, water: 26 },
  mix: { zh: '凉拌', en: 'Toss', cookware: 'bowl', heats: false, gain: 1.7, water: 30 },
};

export type Layer = 'home' | 'named' | 'feast';

export interface DishDef {
  readonly id: string;
  readonly zh: string;
  readonly en: string;
  readonly way: Way;
  readonly stars: number;
  readonly layer: Layer;
  /** core required tokens (id or '@tag'); Layer 1 dishes allow any extra compatible ingredients! */
  readonly need: readonly string[];
  /** optional extra tokens (retained for recipe hints / book display; matcher is tolerant of all normal ingredients) */
  readonly extra: readonly string[];
  /** true = safe in unheated bowl (raw fish sashimi / tartare / chilled salad) */
  readonly raw: boolean;
  /** true = emergent fallback template whose display name is synthesized dynamically from the pot contents */
  readonly emergent?: boolean;
}

type Row = readonly [id: string, zh: string, en: string, way: Way, stars: number, need: string, extra?: string, flags?: string];

function defs(layer: Layer, list: readonly Row[]): DishDef[] {
  return list.map(([id, zh, en, way, stars, need, extra = '', flags = '']) => {
    const out: string[] = [];
    for (const tok of need.split(' ').filter(Boolean)) {
      const m = /^(.+?)x(\d)$/.exec(tok);
      if (m) for (let i = 0; i < Number(m[2]); i++) out.push(m[1]);
      else out.push(tok);
    }
    return {
      id,
      zh,
      en,
      way,
      stars,
      layer,
      need: out,
      extra: extra.split(' ').filter(Boolean),
      raw: flags.includes('raw'),
      ...(flags.includes('em') ? { emergent: true } : {}),
    };
  });
}

export const DISHES: readonly DishDef[] = [
  // ------------------------------------------------------------------ Layer 2: Emergent dish templates (always catch-all)
  ...defs('home', [
    ['em_fry_meat', '香煎硬菜', 'Pan-seared feast', 'fry', 2, '@meat', '', 'em'],
    ['em_fry_seafood', '香煎海鲜', 'Seared seafood', 'fry', 2, '@seafood', '', 'em'],
    ['em_fry_rice', '招牌炒饭', 'House fried rice', 'fry', 2, 'rice', '', 'em'],
    ['em_fry_noodle', '香炒面条', 'Stir-fried noodles', 'fry', 2, 'noodle', '', 'em'],
    ['em_fry_veg', '家常小炒', 'Home stir-fry', 'fry', 1, '@veg', '', 'em'],
    ['em_boil_meat', '慢火炖肉锅', 'Hearty meat stew', 'boil', 2, '@meat', '', 'em'],
    ['em_boil_seafood', '鲜美海鲜汤', 'Seafood broth', 'boil', 2, '@seafood', '', 'em'],
    ['em_boil_noodle', '热腾腾汤面', 'Hot noodle soup', 'boil', 1, 'noodle', '', 'em'],
    ['em_boil_rice', '热乎烩粥', 'Warm porridge', 'boil', 1, 'rice', '', 'em'],
    ['em_boil_soup', '家常暖身汤', 'Home soup', 'boil', 1, '@veg', '', 'em'],
    ['em_mix_salad', '冰爽拌菜碗', 'Chilled salad bowl', 'mix', 1, '@veg', '', 'raw em'],
    ['em_mix_drink', '冰镇鲜果饮', 'Chilled fruit drink', 'mix', 1, '@fruit', '', 'raw em'],
  ]),

  // ------------------------------------------------------------------ Layer 1: Iconic signature dishes (pan / fry)
  ...defs('named', [
    ['steak', '香煎牛排', 'Pan-seared steak', 'fry', 3, 'beef'],
    ['butter_steak', '黄油蒜香牛排', 'Garlic butter steak', 'fry', 4, 'beef butter', 'garlic'],
    ['porcini_beef', '牛肝菌煎牛排', 'Porcini beef steak', 'fry', 4, 'beef porcini'],
    ['onion_beef', '洋葱爆炒牛肉', 'Beef with onion', 'fry', 3, 'beef onion'],
    ['chili_beef', '香辣铁板牛肉', 'Spicy sizzling beef', 'fry', 3, 'beef chili'],
    ['salmon_steak', '香煎三文鱼排', 'Pan-seared salmon', 'fry', 3, 'salmon'],
    ['garlic_shrimp', '蒜蓉爆炒大虾', 'Garlic seared shrimp', 'fry', 3, 'shrimp garlic'],
    ['butter_chanterelle', '黄油煎鸡油菌', 'Butter chanterelles', 'fry', 4, 'chanterelle butter'],
    ['tomato_egg', '番茄炒蛋', 'Tomato and eggs', 'fry', 2, 'tomato egg'],
    ['veg_egg', '时蔬炒蛋', 'Veggie scrambled eggs', 'fry', 2, 'egg @veg'],
    ['bacon_egg', '培根煎蛋', 'Bacon and eggs', 'fry', 2, 'bacon egg'],
    ['fried_egg', '溏心煎蛋', 'Sunny fried egg', 'fry', 1, 'egg'],
    ['cheese_omelette', '芝士厚蛋烧', 'Cheese omelette', 'fry', 3, 'cheese egg'],
    ['cheese_toast', '熔岩芝士烤吐司', 'Melted cheese toast', 'fry', 3, 'bread cheese'],
    ['french_toast', '蜂蜜法式吐司', 'Honey French toast', 'fry', 2, 'bread egg', 'honey'],
    ['egg_fried_rice', '黄金蛋炒饭', 'Golden egg fried rice', 'fry', 2, 'rice egg'],
    ['bacon_fried_rice', '培根炒饭', 'Bacon fried rice', 'fry', 2, 'rice bacon'],
    ['fried_noodle', '铁板炒面', 'Sizzling fried noodles', 'fry', 2, 'noodle @veg'],
    ['cabbage_bacon', '手撕包菜炒培根', 'Cabbage and bacon', 'fry', 2, 'cabbage bacon'],
    ['potato_hash', '香煎焦脆土豆块', 'Crispy pan potatoes', 'fry', 1, 'potato'],
    ['pork_belly', '香煎焦香五花肉', 'Crispy seared pork', 'fry', 2, 'pork'],
    ['honey_chicken', '蜜汁香煎鸡排', 'Honey glazed chicken', 'fry', 3, 'chicken honey'],
    ['pan_dumplings', '金黄脆底锅贴', 'Crispy pan dumplings', 'fry', 3, '@dumpling'],
    ['crispy_nuggets', '香酥热鸡块', 'Hot crispy nuggets', 'fry', 3, '@nugget'],

    // ---------------------------------------------------------------- Layer 1: Iconic signature dishes (pot / boil)
    ['potato_beef', '土豆炖牛腩', 'Braised beef and potato', 'boil', 3, 'beef potato'],
    ['potato_stew', '浓香炖土豆', 'Hearty potato stew', 'boil', 2, 'potato @veg'],
    ['pork_stew', '秘制红烧肉', 'Braised pork stew', 'boil', 3, 'pork'],
    ['tomato_beef', '番茄炖牛腩', 'Tomato beef stew', 'boil', 3, 'beef tomato'],
    ['beef_noodle', '红烧牛肉面', 'Braised beef noodles', 'boil', 3, 'beef noodle'],
    ['mushroom_chicken', '山珍菌菇炖鸡汤', 'Wild mushroom chicken soup', 'boil', 4, 'chicken @mushroom'],
    ['cream_mushroom', '奶油菌菇浓汤', 'Cream of mushroom soup', 'boil', 3, 'milk @mushroom'],
    ['mushroom_soup', '山珍鲜菌汤', 'Wild mushroom soup', 'boil', 3, '@mushroom'],
    ['chili_stew', '川香麻辣炖肉锅', 'Spicy warming meat pot', 'boil', 3, '@meat chili'],
    ['salmon_soup', '鲜美三文鱼浓汤', 'Rich salmon soup', 'boil', 3, 'salmon'],
    ['shrimp_congee', '鲜虾海鲜粥', 'Shrimp rice congee', 'boil', 3, 'rice shrimp'],
    ['tomato_egg_noodle', '番茄鸡蛋汤面', 'Tomato egg noodle soup', 'boil', 3, 'tomato egg noodle'],
    ['egg_drop', '番茄蛋花汤', 'Tomato egg-drop soup', 'boil', 2, 'tomato egg'],
    ['hot_dumplings', '热腾腾鲜汤水饺', 'Hot boiled dumplings', 'boil', 3, '@dumpling'],
    ['honey_lemon_tea', '热蜂蜜柠檬茶', 'Hot honey lemon tea', 'boil', 2, 'lemon honey'],

    // ---------------------------------------------------------------- Layer 1: Iconic signature dishes (bowl / mix)
    ['salmon_sashimi', '冰爽三文鱼刺身', 'Chilled salmon sashimi', 'mix', 3, 'salmon', 'lemon', 'raw'],
    ['beef_tartare', '法式牛肉鞑靼', 'Beef tartare', 'mix', 3, 'beef', 'egg onion', 'raw'],
    ['blt_sandwich', '招牌培根三明治', 'Signature BLT sandwich', 'mix', 3, 'bread bacon', 'lettuce tomato', 'raw'],
    ['cheese_sandwich', '芝士鲜蔬三明治', 'Cheese veggie sandwich', 'mix', 3, 'bread cheese', 'lettuce tomato', 'raw'],
    ['caesar_salad', '凯撒芝士沙拉', 'Caesar cheese salad', 'mix', 3, 'lettuce cheese', 'egg bacon', 'raw'],
    ['watermelon_juice', '冰镇西瓜汁', 'Iced watermelon juice', 'mix', 3, 'watermelon', 'lemon honey', 'raw'],
    ['iced_lemon_honey', '冰爽蜂蜜柠檬饮', 'Iced honey lemonade', 'mix', 2, 'lemon honey', '', 'raw'],
    ['fruit_milk', '冰爽鲜果奶昔', 'Chilled fruit milkshake', 'mix', 2, 'milk @fruit', 'honey', 'raw'],
    ['fruit_salad', '缤纷鲜果沙拉', 'Fresh fruit salad', 'mix', 2, '@fruit @fruit', 'honey', 'raw'],
  ]),

  // ------------------------------------------------------------------ Layer 1: ★5 Road-Trip Michelin Feasts
  ...defs('feast', [
    ['butter_lobster', '黄油蒜香煎龙虾', 'Garlic butter lobster', 'fry', 5, 'lobster butter', 'garlic'],
    ['pan_lobster', '香煎波士顿龙虾', 'Pan-seared lobster', 'fry', 5, 'lobster'],
    ['surf_turf', '海陆双尊牛排盛宴', 'Surf and turf steak', 'fry', 5, 'beef lobster'],
    ['lobster_bisque', '法式龙虾皇浓汤', 'Royal lobster bisque', 'boil', 5, 'lobster', 'milk butter'],
    ['seafood_pot', '海皇豪华什锦锅', 'Grand seafood hotpot', 'boil', 5, 'crab shrimp', 'salmon lobster'],
    ['crab_noodle', '蟹黄海鲜御膳面', 'Crab seafood noodles', 'boil', 4, 'crab noodle'],
    ['lobster_salad', '冰镇龙虾鲜果沙拉', 'Chilled lobster salad', 'mix', 5, 'lobster', 'lemon lettuce', 'raw'],
  ]),
];

export const DISH: Readonly<Record<string, DishDef>> = Object.fromEntries(DISHES.map((d) => [d.id, d]));

/** retired dish ids from old 162-dish catalog -> nearest golden dish id for save compatibility */
export const RETIRED_DISHES: Readonly<Record<string, string>> = {
  stir_veg: 'em_fry_veg',
  fried_mushroom: 'butter_chanterelle',
  pan_meat: 'steak',
  pan_fish: 'salmon_steak',
  meat_veg: 'em_fry_meat',
  mushroom_meat: 'porcini_beef',
  toast: 'cheese_toast',
  shell_stir: 'em_fry_seafood',
  fried_tofu: 'em_fry_veg',
  veg_soup: 'em_boil_soup',
  meat_stew: 'em_boil_meat',
  fish_soup: 'salmon_soup',
  congee: 'em_boil_rice',
  noodle_soup: 'em_boil_noodle',
  boiled_egg: 'egg_drop',
  bean_soup: 'em_boil_soup',
  shell_boil: 'em_boil_seafood',
  compote: 'honey_lemon_tea',
  mixed_pot: 'em_boil_meat',
  tofu_soup: 'em_boil_soup',
  salad: 'em_mix_salad',
  veg_sandwich: 'cheese_sandwich',
  skewer: 'em_fry_meat',
  grilled_fish: 'salmon_steak',
  grilled_veg: 'em_fry_veg',
  grilled_mushroom: 'butter_chanterelle',
  grilled_shell: 'em_fry_seafood',
  steamed_fish: 'salmon_soup',
  steamed_egg: 'egg_drop',
  steamed_veg: 'em_boil_soup',
  steamed_shell: 'em_boil_seafood',
  roast_meat: 'steak',
  fruit_tea: 'honey_lemon_tea',
  herb_tea: 'honey_lemon_tea',
  blt: 'blt_sandwich',
  shiitake_chicken: 'mushroom_chicken',
  matsutake_chicken: 'mushroom_chicken',
  lemon_honey: 'honey_lemon_tea',
  honey_milk: 'fruit_milk',
  ginger_tea: 'honey_lemon_tea',
  // Complete legacy f6c0d4a dish migrations (zero save data loss)
  potato_shreds: 'potato_hash',
  garlic_broccoli: 'em_fry_veg',
  pepper_pork: 'pork_belly',
  yuxiang_eggplant: 'em_fry_veg',
  kungpao: 'honey_chicken',
  mapo: 'chili_stew',
  scallion_egg: 'veg_egg',
  shrimp_egg: 'em_fry_seafood',
  bamboo_pork: 'pork_belly',
  pancake: 'french_toast',
  lamb_chop: 'steak',
  orange_duck: 'honey_chicken',
  corn_fritter: 'potato_hash',
  shepherds_egg: 'veg_egg',
  oyster_egg: 'em_fry_seafood',
  berry_toast: 'french_toast',
  wild_frittata: 'veg_egg',
  fried_brookfish: 'salmon_steak',
  cucumber_egg: 'veg_egg',
  broccoli_shrimp: 'garlic_shrimp',
  pumpkin_soup: 'potato_stew',
  corn_pork: 'pork_stew',
  borscht: 'tomato_beef',
  clam_pasta: 'crab_noodle',
  chicken_congee: 'em_boil_rice',
  lamb_stew: 'em_boil_meat',
  venison_stew: 'em_boil_meat',
  fish_tofu: 'salmon_soup',
  chicken_curry: 'em_boil_meat',
  bean_bacon: 'pork_stew',
  duck_bamboo: 'mushroom_chicken',
  crab_congee: 'shrimp_congee',
  mac_cheese: 'crab_noodle',
  bean_rice: 'em_boil_rice',
  oyster_pork_soup: 'em_boil_seafood',
  carbonara: 'em_fry_noodle',
  brookfish_soup: 'salmon_soup',
  caesar: 'caesar_salad',
  smashed_cucumber: 'em_mix_salad',
  tuna_salad: 'em_mix_salad',
  berry_shake: 'fruit_milk',
  banana_milk: 'fruit_milk',
  honey_fruit: 'fruit_salad',
  cold_tofu: 'em_mix_salad',
  watermelon_cheese: 'fruit_salad',
  grilled_corn: 'em_fry_veg',
  lamb_skewer: 'steak',
  garlic_eggplant: 'em_fry_veg',
  grilled_matsutake: 'butter_chanterelle',
  lemon_trout: 'salmon_steak',
  steamed_trout: 'salmon_soup',
  garlic_clam: 'garlic_shrimp',
  steamed_crab: 'seafood_pot',
  shrimp_custard: 'shrimp_congee',
  honey_pumpkin: 'em_boil_soup',
  dumpling: 'hot_dumplings',
  shepherds_dumpling: 'hot_dumplings',
  stuffed_pepper: 'em_fry_meat',
  egg_pudding: 'fruit_milk',
  apple_pie: 'french_toast',
  baked_potato: 'potato_hash',
  pizza: 'cheese_toast',
  berry_tart: 'french_toast',
  banana_bread: 'french_toast',
  roast_chicken: 'honey_chicken',
  cheesecake: 'cheese_toast',
  walnut_cookie: 'french_toast',
  strawberry_cake: 'fruit_salad',
  garlic_bread: 'cheese_toast',
  baked_apple: 'fruit_salad',
  mint_lemon: 'iced_lemon_honey',
  paella: 'shrimp_congee',
  truffle_pasta: 'crab_noodle',
  sashimi_platter: 'salmon_sashimi',
  herb_lamb_rack: 'butter_steak',
  wellington: 'butter_steak',
  truffle_steak: 'porcini_beef',
  bouillabaisse: 'seafood_pot',
  orange_roast_duck: 'honey_chicken',
  roast_venison: 'butter_steak',
  mushroom_risotto: 'em_boil_rice',
  farm_breakfast: 'bacon_egg',
  fruit_layer_cake: 'fruit_salad',
  tuna_bowl: 'salmon_sashimi',
  harvest_stew: 'potato_stew',
};
