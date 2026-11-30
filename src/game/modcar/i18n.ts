/**
 * Unified bilingual dictionary (ZH / EN) for the Title Menu, 4-Step New Game Creator,
 * Save Slots, 4-Tab AAA Settings, Keybinds, Pause Menu, and Loading Screen.
 */
import type { Lang } from './settings';

export type Dict = typeof ZH;

const ZH = {
  // Loading
  title: '公路旅行',
  subtitle: '前方三百公里，再无修理厂',
  tagline: '从一副车架开始',
  loadAssets: '正在把零件搬进车库……',
  loadShaders: '正在预热车库光影……',

  // Title / Pause main menu
  paused: '暂停',
  continueGame: '继续游戏',
  resume: '继续',
  newGame: '新游戏',
  loadGame: '载入存档',
  settings: '设置',
  keybinds: '按键',
  credits: '制作人员',
  saveToTitle: '存档并回主界面',
  savedToast: '进度已存档',
  stuckPrompt: '走不了了？',
  unstickCar: '把车放回路上',
  back: '返回',
  cancel: '取消',
  confirm: '确认',
  soundOn: '音效',
  muted: '静音',
  hintNav: '选择',
  hintConfirm: '确认',
  hintBack: '返回',
  inGarage: '车库',
  onRoad: '路上',
  dayN: (d: number) => `第 ${d} 天`,

  // 4-Step New Game Wizard
  step01: '01 存档',
  step02: '02 捏人',
  step03: '03 起名',
  step04: '04 难度',
  slotTitle: (i: number) => `存档 ${String(i + 1).padStart(2, '0')}`,
  slotEmpty: '空存档',
  slotNewBtn: '+ 新建 →',
  slotOverwriteBtn: '覆盖 →',
  slotOverwriteWarn: '覆盖此槽位现有存档',
  slotActive: '当前',
  slotContinue: '继续',
  slotLoad: '读取',
  slotExport: '导出',
  slotImport: '导入',
  slotDelete: '删除',
  slotDeleteArm: '再点确认',
  slotNoShot: '无缩略图',
  slotExported: (i: number) => `存档 ${i + 1} 已导出`,
  slotCleared: (i: number) => `存档 ${i + 1} 已清空`,
  slotImported: (i: number) => `已导入至存档 ${i + 1}`,
  slotJustNow: '刚才',
  slotMinAgo: (m: number) => `${m} 分钟前`,
  slotHrAgo: (h: number) => `${h} 小时前`,
  slotDayAgo: (d: number) => `${d} 天前`,

  // Step 02 · 3D Creator
  camFull: '全身',
  camBust: '半身',
  camHelmet: '头盔',
  camBack: '背面',
  poseIdle: '待机',
  poseLook: '环顾',
  poseWalk: '漫步',
  wearBase: '轻装',
  wearJacket: '夹克',
  wearWinter: '冬装',
  skinLabel: '肤色',
  helmetLabel: '头盔',
  stripeColorLabel: '条纹色',
  stripeStyleLabel: '条纹款',
  stripeNone: '纯色',
  stripeSingle: '单条',
  stripeDouble: '双条',
  visorLabel: '护目镜',
  outfitLabel: '服装色',
  randomize: '随机',
  reset: '重置',
  nextStep: '下一步 →',
  prevStep: '← 上一步',
  dragHint: '拖拽旋转 · 滚轮缩放',

  // Step 03 · Name & Seed
  nameTitle: '角色档案',
  nameLabel: '角色名称',
  namePlaceholder: '输入名字……',
  nameEmptyErr: '请输入角色名',
  seedToggle: '旅程编号（可选）',
  seedPlaceholder: '留空随机',
  seedTip: '同编号生成相同公路',

  // Step 04 · Difficulty
  diffTitle: '选择难度',
  diffSupply: '补给',
  diffDrain: '消耗',
  diffWeather: '天气',
  diffRecommended: '推荐',
  startJourney: '开始旅程 →',

  // Settings Tabs & Chrome
  tabDisplay: '显示与画质',
  tabAudio: '音频',
  tabControls: '操控与玩法',
  tabKeys: '按键绑定',
  vramLabel: '预估显存',
  restoreDefaults: '恢复默认',
  applySettings: '✓ 应用设置',
  applySettingsDirty: '● 应用设置',
  unsavedTitle: '有未保存的设置更改',
  unsavedDiscard: '放弃更改',
  unsavedSave: '保存并返回',
  on: '开',
  off: '关',

  // Settings · Display & Graphics
  setPreset: '画质预设',
  presetLow: '低',
  presetMed: '中',
  presetHigh: '高',
  presetUltra: '极高',
  presetCustom: '自定义',
  setRenderScale: '渲染倍率',
  setFpsCap: '帧率上限',
  fpsUnlimited: '不限',
  setFullscreen: '全屏显示',
  setShadow: '阴影质量',
  shadowOff: '关',
  shadowLow: '低',
  shadowMed: '中',
  shadowHigh: '高',
  setSmaa: '抗锯齿 SMAA',
  setPaint: '油画笔触',
  paintOff: '关',
  paintSoft: '细腻',
  paintRich: '浓郁',
  setInk: '描边强度',
  setBloom: '泛光效果',
  setGrass: '草地密度',
  grassOff: '关',
  grassLow: '低',
  grassMed: '中',
  grassHigh: '高',
  setViewDist: '视野距离',
  distNear: '近',
  distMed: '中',
  distFar: '远',
  distMax: '极远',
  setClouds: '体积云质量',
  setMirror: '水面反射',
  setFov: '视野角度',
  setBrightness: '画面亮度',

  // Settings · Audio
  setMasterVol: '主音量',
  setVehicleVol: '车辆引擎与轮胎',
  setSfxVol: '交互与音效',
  setAmbienceVol: '环境与天气',
  setMusicVol: '电台与磁带音乐',
  setMuted: '全部静音',
  setMuteBlur: '后台自动静音',
  testChime: '试听音效 ♪',

  // Settings · Controls & Gameplay
  setLang: '界面语言',
  setGlyph: '按键图标',
  glyphKbm: '键鼠',
  glyphPad: '手柄',
  setLook: '步行灵敏度',
  setLookDrive: '车内 / 缩放灵敏度',
  setInvertY: '反转 Y 轴',
  setShake: '镜头晃动',
  setSprintMode: '冲刺方式',
  setCrouchMode: '下蹲方式',
  modeToggle: '切换',
  modeHold: '按住',
  setSpeedUnit: '速度单位',
  setTempUnit: '温度单位',
  setReticle: '准星样式',
  retDot: '圆点',
  retCross: '十字',
  retOff: '隐藏',
  setHudScale: 'HUD 缩放',
  setSteerSens: '转向灵敏度',
  setRumble: '手柄震动',
  secAssists: '驾驶辅助',

  // Keybinds screen
  keysGroupFoot: '步行移动',
  keysGroupDrive: '车辆驾驶',
  keysGroupShared: '交互与物品',
  keysGroupUi: '视角与界面',
  keysListen: '请按键…',
  keysLocked: '已锁定',
  keysResetAll: '重置全部键位',
  keysSwapped: (a: string, b: string) => `已自动互换「${a}」与「${b}」`,
  keysReassigned: (a: string, k: string, moved: string) => `「${a}」已绑定为 ${k}（${moved}）`,
  keysBound: (a: string, k: string) => `「${a}」已绑定为 ${k}`,
  keysLockedToast: 'ESC 为系统暂停键，无法解绑或覆盖',
  keysResetToast: '已恢复默认键位',

  // Hover tips (1 concise line max)
  tipPreset: '一键联动阴影、草地、视距与渲染倍率',
  tipRenderScale: '实时调节渲染分辨率倍率，直接影响清晰度与帧率',
  tipFpsCap: '限制最高帧率以控温降噪，设为不限则按显示器刷新率运行',
  tipShadow: '实时切换级联阴影贴图分辨率（无需刷新页面）',
  tipSmaa: '平滑赛璐璐描边与几何锯齿',
  tipPaint: '调节油画风格后处理笔触半径',
  tipInk: '实时调整赛璐璐轮廓描边深浅',
  tipBloom: '关闭可跳过多级泛光金字塔以提升帧率',
  tipGrass: '实时控制草地植被覆盖密度与显隐',
  tipViewDist: '调节地形、树木与建筑流式加载半径',
  tipClouds: '控制体积云光线步进精度',
  tipMirror: '控制盐沼与湖泊的实时倒影反射',
  tipFov: '在基准视野上增减可视角度',
  tipBrightness: '实时调节画面整体曝光亮度',
  tipMasterVol: '控制所有游戏音频的总输出音量',
  tipVehicleVol: '引擎声、发电机、轮胎、喇叭与碰撞声',
  tipSfxVol: '脚步、拾取、工具、烹饪与界面音效',
  tipAmbienceVol: '风声、雨声、雷暴与自然生态氛围',
  tipMusicVol: '车载磁带机、车库收音机与黑胶唱片',
  tipMuteBlur: '切出游戏窗口或标签页时自动静音',
  tipSteerSens: '调节方向盘转向响应速度',
  tipHudScale: '缩放游玩界面 HUD 元素尺寸',
  tipKeys: '点击右侧键框录入新键位，ESC 取消，同语境冲突自动互换',
};

const EN: Dict = {
  title: 'ROAD TRIP',
  subtitle: '300 km ahead, no garage in sight',
  tagline: 'Start from a bare chassis',
  loadAssets: 'Moving parts into the garage…',
  loadShaders: 'Warming up garage lighting…',

  paused: 'PAUSED',
  continueGame: 'Continue',
  resume: 'Resume',
  newGame: 'New Game',
  loadGame: 'Load Save',
  settings: 'Settings',
  keybinds: 'Keybinds',
  credits: 'Credits',
  saveToTitle: 'Save & Title',
  savedToast: 'Progress saved',
  stuckPrompt: 'Stuck?',
  unstickCar: 'Reset Car to Road',
  back: 'Back',
  cancel: 'Cancel',
  confirm: 'Confirm',
  soundOn: 'Sound',
  muted: 'Muted',
  hintNav: 'Navigate',
  hintConfirm: 'Confirm',
  hintBack: 'Back',
  inGarage: 'Garage',
  onRoad: 'On Road',
  dayN: (d: number) => `Day ${d}`,

  step01: '01 Slot',
  step02: '02 Look',
  step03: '03 Name',
  step04: '04 Mode',
  slotTitle: (i: number) => `Slot ${String(i + 1).padStart(2, '0')}`,
  slotEmpty: 'Empty',
  slotNewBtn: '+ New →',
  slotOverwriteBtn: 'Overwrite →',
  slotOverwriteWarn: 'Overwrites existing save in this slot',
  slotActive: 'Active',
  slotContinue: 'Resume',
  slotLoad: 'Load',
  slotExport: 'Export',
  slotImport: 'Import',
  slotDelete: 'Delete',
  slotDeleteArm: 'Confirm?',
  slotNoShot: 'No Preview',
  slotExported: (i: number) => `Slot ${i + 1} exported`,
  slotCleared: (i: number) => `Slot ${i + 1} cleared`,
  slotImported: (i: number) => `Imported into Slot ${i + 1}`,
  slotJustNow: 'Just now',
  slotMinAgo: (m: number) => `${m}m ago`,
  slotHrAgo: (h: number) => `${h}h ago`,
  slotDayAgo: (d: number) => `${d}d ago`,

  camFull: 'Full',
  camBust: 'Bust',
  camHelmet: 'Helmet',
  camBack: 'Back',
  poseIdle: 'Idle',
  poseLook: 'Look',
  poseWalk: 'Walk',
  wearBase: 'Light',
  wearJacket: 'Jacket',
  wearWinter: 'Winter',
  skinLabel: 'Skin',
  helmetLabel: 'Helmet',
  stripeColorLabel: 'Stripe',
  stripeStyleLabel: 'Pattern',
  stripeNone: 'Solid',
  stripeSingle: 'Single',
  stripeDouble: 'Twin',
  visorLabel: 'Visor',
  outfitLabel: 'Outfit',
  randomize: 'Random',
  reset: 'Reset',
  nextStep: 'Next →',
  prevStep: '← Back',
  dragHint: 'Drag to orbit · Scroll to zoom',

  nameTitle: 'Driver Profile',
  nameLabel: 'Driver Name',
  namePlaceholder: 'Enter name…',
  nameEmptyErr: 'Please enter a name',
  seedToggle: 'Road Seed (Optional)',
  seedPlaceholder: 'Random',
  seedTip: 'Same seed builds the same road',

  diffTitle: 'Difficulty',
  diffSupply: 'Supply',
  diffDrain: 'Drain',
  diffWeather: 'Climate',
  diffRecommended: 'Recommended',
  startJourney: 'Hit the Road →',

  tabDisplay: 'Display',
  tabAudio: 'Audio',
  tabControls: 'Gameplay',
  tabKeys: 'Keybinds',
  vramLabel: 'Est. VRAM',
  restoreDefaults: 'Defaults',
  applySettings: '✓ Apply',
  applySettingsDirty: '● Apply',
  unsavedTitle: 'Unsaved Settings',
  unsavedDiscard: 'Discard',
  unsavedSave: 'Save & Exit',
  on: 'On',
  off: 'Off',

  setPreset: 'Quality Preset',
  presetLow: 'Low',
  presetMed: 'Med',
  presetHigh: 'High',
  presetUltra: 'Ultra',
  presetCustom: 'Custom',
  setRenderScale: 'Render Scale',
  setFpsCap: 'FPS Limit',
  fpsUnlimited: 'Off',
  setFullscreen: 'Fullscreen',
  setShadow: 'Shadows',
  shadowOff: 'Off',
  shadowLow: 'Low',
  shadowMed: 'Med',
  shadowHigh: 'High',
  setSmaa: 'SMAA Anti-Aliasing',
  setPaint: 'Painterly Filter',
  paintOff: 'Off',
  paintSoft: 'Fine',
  paintRich: 'Rich',
  setInk: 'Ink Outlines',
  setBloom: 'Bloom',
  setGrass: 'Grass Density',
  grassOff: 'Off',
  grassLow: 'Low',
  grassMed: 'Med',
  grassHigh: 'High',
  setViewDist: 'View Distance',
  distNear: 'Near',
  distMed: 'Med',
  distFar: 'Far',
  distMax: 'Ultra',
  setClouds: 'Cloud Quality',
  setMirror: 'Water Reflections',
  setFov: 'Field of View',
  setBrightness: 'Brightness',

  setMasterVol: 'Master Volume',
  setVehicleVol: 'Vehicle & Tyres',
  setSfxVol: 'Effects & UI',
  setAmbienceVol: 'Ambience & Weather',
  setMusicVol: 'Radio & Music',
  setMuted: 'Mute All',
  setMuteBlur: 'Mute When Unfocused',
  testChime: 'Test Sound ♪',

  setLang: 'Language',
  setGlyph: 'Button Prompts',
  glyphKbm: 'KB+M',
  glyphPad: 'Pad',
  setLook: 'On-Foot Sensitivity',
  setLookDrive: 'Cab / Zoom Sensitivity',
  setInvertY: 'Invert Y-Axis',
  setShake: 'Camera Shake',
  setSprintMode: 'Sprint Mode',
  setCrouchMode: 'Crouch Mode',
  modeToggle: 'Toggle',
  modeHold: 'Hold',
  setSpeedUnit: 'Speed Unit',
  setTempUnit: 'Temp Unit',
  setReticle: 'Crosshair',
  retDot: 'Dot',
  retCross: 'Cross',
  retOff: 'Off',
  setHudScale: 'HUD Scale',
  setSteerSens: 'Steer Sensitivity',
  setRumble: 'Gamepad Rumble',
  secAssists: 'Driving Assists',

  keysGroupFoot: 'On Foot',
  keysGroupDrive: 'Driving',
  keysGroupShared: 'Interact & Items',
  keysGroupUi: 'Camera & UI',
  keysListen: 'Press key…',
  keysLocked: 'Locked',
  keysResetAll: 'Reset All Keys',
  keysSwapped: (a: string, b: string) => `Swapped "${a}" and "${b}"`,
  keysReassigned: (a: string, k: string, moved: string) => `"${a}" bound to ${k} (${moved})`,
  keysBound: (a: string, k: string) => `"${a}" bound to ${k}`,
  keysLockedToast: 'ESC is locked to Pause Menu',
  keysResetToast: 'Keybinds reset to defaults',

  tipPreset: 'Updates shadows, grass, draw distance and render scale together',
  tipRenderScale: 'Live internal resolution multiplier — trades sharpness for FPS',
  tipFpsCap: 'Caps render frame rate to save power and reduce heat',
  tipShadow: 'Rebuilds shadow cascades live without reloading the page',
  tipSmaa: 'Smooths cel ink outlines and jagged edges',
  tipPaint: 'Controls Kuwahara painterly brush radius',
  tipInk: 'Adjusts cel outline strength in real time',
  tipBloom: 'Disabling skips the multi-pass bloom pyramid for extra FPS',
  tipGrass: 'Controls procedural meadow density and visibility live',
  tipViewDist: 'Adjusts streaming radius for terrain, trees and sites',
  tipClouds: 'Sets volumetric cloud ray-marching step count',
  tipMirror: 'Toggles live planar water reflections on lakes and salt pans',
  tipFov: 'Adds or subtracts degrees from the base field of view',
  tipBrightness: 'Adjusts live scene exposure multiplier',
  tipMasterVol: 'Master output level across all audio buses',
  tipVehicleVol: 'Engine, generator, tyres, horn and crash audio',
  tipSfxVol: 'Footsteps, pickups, tools, cooking and UI audio',
  tipAmbienceVol: 'Wind, rain, thunder and biome soundscapes',
  tipMusicVol: 'Car cassette deck, garage radio and vinyl',
  tipMuteBlur: 'Automatically silences audio when the tab loses focus',
  tipSteerSens: 'Controls steering response speed',
  tipHudScale: 'Scales in-game HUD elements',
  tipKeys: 'Click a key box to rebind · ESC cancels · conflicts swap automatically',
};

export function dict(lang: Lang): Dict {
  return lang === 'en' ? EN : ZH;
}

/** Translate any stored difficulty id or localized label into the active display language. */
export function formatDifficultyBadge(raw: string | undefined, lang: Lang): string {
  if (!raw) return '';
  const norm = raw.trim().toLowerCase();
  if (norm === 'relaxed' || norm === 'easy' || norm === 'leisure' || norm === '轻松公路' || norm === '轻松') {
    return lang === 'en' ? 'Relaxed' : '轻松公路';
  }
  if (norm === 'hard' || norm === 'hardcore' || norm === '荒野挑战' || norm === '艰苦') {
    return lang === 'en' ? 'Hardcore' : '荒野挑战';
  }
  if (norm === 'standard' || norm === 'normal' || norm === '标准公路' || norm === '普通') {
    return lang === 'en' ? 'Standard' : '标准公路';
  }
  return raw;
}

/** Bilingual drink action label for a liquid kind on the HUD prompt. */
export function drinkLabel(liquid: string | undefined, lang: Lang): string {
  const en = lang === 'en';
  switch (liquid) {
    case 'coffee':
      return en ? 'Drink coffee' : '喝咖啡';
    case 'water':
      return en ? 'Drink water' : '喝水';
    case 'milk':
      return en ? 'Drink milk' : '喝牛奶';
    case 'soda':
    case 'cola':
      return en ? 'Drink soda' : '喝汽水';
    case 'beer':
    case 'spirit':
    case 'alcohol':
      return en ? 'Drink' : '喝酒';
    case 'energy':
      return en ? 'Drink' : '喝饮料';
    case 'juice':
      return en ? 'Drink juice' : '喝果汁';
    case 'tea':
      return en ? 'Drink tea' : '喝茶';
    default:
      return en ? 'Drink' : '喝';
  }
}

/** Bilingual action label for using a held medical item on the HUD prompt. */
export function medUseLabel(itemId: string, lang: Lang): string {
  const en = lang === 'en';
  if (itemId === 'nd_first_aid') return en ? 'Use medkit' : '使用医疗包';
  if (itemId === 'med_bandage') return en ? 'Bandage' : '包扎';
  return en ? 'Take meds' : '吃药';
}
