// Generates the verified HPMA Comprehensive QA Report & Optimization Roadmap into qa_reports/
import fs from 'node:fs';
import path from 'node:path';

const ARTIFACT_DIR = 'C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b';
const REPORT_DIR = path.join(ARTIFACT_DIR, 'qa_reports');
fs.mkdirSync(REPORT_DIR, { recursive: true });

const comprehensiveReport = `# 《公路旅行》HPMA 综合 QA 内测深度体验报告

> **测试架构**：HPMA（Highly Persistent Multi-Agent）双轨架构 — Track A 纯新档认知隔离盲玩（含真实非 webdriver 新手全流程 + 开放公路实驶）+ Track B 14 套 UI 模块 × 多分辨率像素定向计量  
> **被测版本**：仓库 \`D:/tlw-wt/food-garden-240fps\` · 分支 \`feat/food-garden-buffs\` · Commit \`234ca31\`（**0 行 \`src/\` 源码改动**）  
> **运行档案库**：[\`run_20261202_hpma_v9\`](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/) · 缺陷总库：[\`issues.json\`](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/issues.json) · 计量原始数据：[\`metrology_all.json\`](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/ui_metrology/metrology_all.json)  
> **配套方案**：[《公路旅行》分层优化改造执行方案 (\`qa_optimization_roadmap.md\`)](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_reports/qa_optimization_roadmap.md)

---

## 一、执行摘要与 8 维体验雷达评分卡

### 1.1 核心测试覆盖与硬指标

| 指标类别 | 实测结果 | 说明与证据 |
| :--- | :--- | :--- |
| **Track A 纯新档盲玩** | **4 人类画像 · 9 局 · 24 组完整证据包** (\`EV-001\`~\`EV-024\`) | 含 3 局真实非 webdriver 实机（标题页→4 步新建向导→\`kit='j5'\` 车库开局、开放公路 1P/3P 实驶、\`1024×600\` 动态缩放压测）及跨会话 \`localStorage + IndexedDB\` 断点续玩验证 (\`ep_001 → ep_003\`) |
| **Track B UI 像素计量** | **14 套 UI 模块 (25 状态 × 3 分辨率 = 75/75) + 英文 \`en_720p\` + 低分 \`1024×600\`** | \`1280×720\` / \`1920×1080\` / \`2560×1440\` + 车库工作台 \`1 / 15 / 39\` 蓝图 + 车载便携工作台 (\`nd_workbench\`) + Alpha 合成真实 WCAG 采样 + Chrome \`getComputedStyle\` CSS 简写审计 |
| **去重缺陷总计** | **25 项**：**1 个 P0** · **10 个 P1** · **11 个 P2** · **3 个 P3** | 100% 通过 \`validate_run.mjs\` **No Evidence, No Issue** 自动化门禁，全部引用的 \`file:line\` 与证据路径均经程序化核验 |
| **运行时稳定性** | **0 JS 异常 (\`pageerror=0\`) · 0 \`console.error\` · 0 进场后晚链接着色器** | 无硬崩溃；但存在 1 条 P0 驾驶下车/空油软死锁链路、冷启动 16 条 HLSL 着色器警告 (\`X3595\`/\`X4000\`) 与 \`toTitle()\` 整页重载 10.28s |
| **真实 GPU 性能基线** | **720p：82.0~96.3 FPS** · **1080p：82.1~86.3 FPS** · **开放公路实驶：113.6 FPS** | 稳态帧时中位数 \`p50 = 8.3~8.4ms\`、\`p95 = 8.6~16.7ms\`；开放公路实驶 28 秒仅 1 次轻顿卡 (\`75ms\`)、**0 次重卡顿 (≥150ms)**、**0 次晚链接着色器** |

### 1.2 8 维度体验综合评分卡（满分 10 分）

| 体验维度 | 评分 | 核心结论 | 主要拖分问题 |
| :--- | :---: | :--- | :--- |
| **1. 音画与美术风格** | **8.6 / 10** | 车库体积光、赛璐珞手绘描边、蓝天草坪、3D 标题与 4 步捏脸舞台表现力极强 | 窗台高草穿模 (\`ISS-020\`)、装备页科幻直角框割裂 (\`ISS-015\`)、纯白原生滚动条 (\`ISS-017\`)、16 处无效 CSS \`font:...inherit\` 丢失手绘字体栈 (\`ISS-025\`) |
| **2. 稳定性与持久化** | **8.3 / 10** | 0 崩溃、0 JS 异常；跨会话存档与 IndexedDB 污渍掩码恢复无损 | 「存档并回主界面」整页重载 10.28s + 752.22MB 堆峰值 (\`ISS-011\`)、穿墙点开室内大门按钮 (\`ISS-013\`) |
| **3. 性能丝滑度** | **8.2 / 10** | 车库与开放公路流式均极丝滑（公路实驶 \`113.6 FPS\`、\`p95=8.6ms\`、0 晚编译着色器、0 重卡顿） | 首启加载 ~17.6–18.0s 含 16 条 HLSL 警告 (\`ISS-010\`)、回主界面整页重载 10.28s (\`ISS-011\`)、窗口动态缩放 116.7~124.9ms 顿卡 (\`ISS-020\`) |
| **4. 生存与成长节奏** | **6.8 / 10** | 发电机→回收台→工作台→装件闭环与 39 张 6 章蓝图层次完整 | 断电工作台禁览蓝图 (\`ISS-019\`)、39 蓝图无分类 4.80 屏 (\`ISS-002\`)、车载工作台复用 \`CargoList\` 全标 \`0.0 kg\` 且约滚 9 屏 (\`ISS-022\`) |
| **5. 新手引导清晰度** | **6.0 / 10** | 标题页→4 步向导流畅直观；车库顶部目标文案直白 | 实机首屏 F1 按键卡盖脸且 ESC 无效 (\`ISS-010\`)、穿墙信标误导 (\`ISS-014\`)、正午任务栏白字糊云 (\`ISS-004\`)、名词不统一 (\`旧零件箱\`/\`一箱破烂\`) |
| **6. 系统与信息清晰度** | **5.4 / 10** | 抓地力柱图、状态星级、VRAM 预估条设计用心；英文菜单/键位无溢出 | **全 16:9 分辨率（720p/1080p/1440p）长卡片均静默裁切「油箱是空的」(\`ISS-006\`)**、TAB「车辆」漏报缺油 (\`ISS-001\`)、属性键值倒置 (\`ISS-016\`)、\`[D]\` 键冲突 (\`ISS-009\`) |
| **7. 操控与驾驶手感** | **5.4 / 10** | 步行与开放公路转向流畅，刮污反馈直观 | **P0 第三人称无法下车 + 空油/手刹踩油门零提示软死锁链 (\`ISS-001\`)**、追尾相机穿屋顶且公路 0 行车 HUD (\`ISS-007\`)、工作台拒收 ESC (\`ISS-003\`)、F2 不可鼠点 (\`ISS-018\`) |
| **8. UI 视觉与布局工程** | **4.6 / 10** | 主标题、设置、捏脸与英文适配完成度高；\`ModUI scale(s)\` 跨分辨率字号占比恒定 | **工作台 5 层叠压 (\`ISS-002\`)**、16 处无效 CSS \`font:...inherit\` 致主按钮退化为 Arial (\`ISS-025\`)、缺全局模态互斥 (\`ISS-005\`)、四边信标全裁切 (\`ISS-012\`)、720p 44~57 处 \`<36px\` 热区 (\`ISS-017\`) |

> **科学透明声明（Harness 校准与覆盖边界）**：  
> 1. **首轮 6 局 vs 补测 3 局的 \`navigator.webdriver\` 差异**：首轮 6 局在 Playwright 默认 \`navigator.webdriver === true\` 下运行，触发 \`ModGame.ts:250\` (\`automated()\`) 跳过标题页并使用 \`kit='classic'\`。补测 3 局 (\`ep_004_real_j5_onboarding\`、\`ep_002_highway_drive\`、\`ep_002_resize_spike\`) 已开启 \`realPlayerMode: true\` (\`webdriver=false\`)，实证真实玩家会正常进入标题页→4 步向导→\`kit='j5'\` 裸车架开局，且 \`toTitle()\` 会正常返回主界面（但耗 10.28s 整页重载），同时复证首屏 F1 拒收 ESC 与开放公路 3P 无仪表 HUD 均为 100% 真实玩家缺陷。  
> 2. **Watchdog 加载期隔离校准**：核查发现首轮 \`EV-001\` 记录的「11 次晚链接着色器 / 6 次大卡顿」发生在 Vite 首次冷编译加载遮罩 (\`#mc-load\`) 期间（因旧看门狗硬编码 \`elapsedSec > 10s\`）；修复看门狗为加载遮罩消失后计时后，全部暖启与开放公路实驶均测得 **\`lateProgramLinks === 0\`**，本报告已剔除该误报，仅保留实证的 **16 条真实 HLSL 着色器警告** 与 **真实加载/重载/缩放耗时**。  
> 3. **未覆盖玩法边界**：尚未通过纯盲玩推进至数十公里跨群系长途探险、路边加油站/修车铺实战补给、实机明火烹饪倒水循环、钓鱼抛竿收线小游戏与手柄 (\`pad.ts\`) 实测。

---

## 二、4 大真实人类画像盲玩轨迹与情绪曲线（Track A \`[纯新档盲玩]\`）

### 2.1 P1 · 新手探索小白 (\`casual_newbie\`)
- **跨会话实测（4 局）**：\`ep_001\`（0%→启动发电机 7% 存盘）→ \`ep_002_menu\`（暂停菜单与设置）→ \`ep_003\`（无损恢复 \`ep_001_final.json\` 保留 7%→穿墙开门 14%→回收箱→TAB 遍历）→ **\`ep_004_real_j5_onboarding\`（真实非 webdriver 标题页→4 步向导 3D 捏脸→\`kit='j5'\` 裸车架与穿衣开局→暂停回主界面 10.28s 重载实测）**
- **情绪曲线**：\`delighted (标题页+3D捏脸舞台)\` → \`confused (首屏F1盖脸且ESC无效 + 穿墙发电机标扎在回收机上)\` → \`focused (正午任务栏糊云 + 冷机0.6s拉绳失败提示瞬消)\` → \`annoyed (回主界面重载10.28s/752MB + TAB [D]冲突与车辆页叠压回收台卡)\`
- **一手日记原声摘录**（[\`casual_newbie.jsonl\`](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/diaries/casual_newbie.jsonl)）：
  > *"实机以非 webdriver 真实玩家身份走过标题页→存档槽→3D 捏脸界面，360° 拖拽预览与随机换装都很顺手，但右侧 28px 色块在 720p 下偏小（53 处 <36px 费茨热区），且右下「下一步 →」箭头被裁切。进 kit='j5' 车库首屏 F1 依然无视 ESC！"* (\`ep_004_real_j5_onboarding\`)  
  > *"实机点击暂停菜单「存档并回主界面」：确实回到了主标题界面，但触发了整页重载，硬生生重新读条等待了 10.28 秒（堆内存峰值 752.22MB）！"* (\`ep_004_real_j5_onboarding\`)

### 2.2 P2 · 生存建造生活党 (\`survival_crafter\`)
- **测试路径**：\`ep_001\` 纯新档直奔未通电工作台 → 启动发电机 → 深度审查通电工作台 UI → ESC 退出测试 → 配合 Track B 1/15/39 蓝图及车载便携工作台 (\`nd_workbench\`) 全维度对比
- **情绪曲线**：\`curious (未通电工作台写两次没电且禁览)\` → \`frustrated (首开空白灰块 + 压盖5层HUD + 无标签材料图标 + 制作按钮字体退化)\` → \`annoyed (按ESC拒退且 .mc-done 提示被面板左缘腰斩)\`
- **一手日记原声摘录**（[\`survival_crafter.jsonl\`](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/diaries/survival_crafter.jsonl)）：
  > *"按 PC 玩家最顺手的 ESC 想关闭工作台，结果不仅关不掉，底部弹出的「按 E 离开工作台」右半截直接被工作台左边框截断压在 W 键后面了！"* (\`ep_001 step 15\`)

### 2.3 P3 · 长途公路老司机 (\`road_mechanic\`)
- **测试路径（2 局）**：\`ep_001\` 审查钢圈卡 → 登车进入室外空油房车「鲸鱼」→ 点火/油门/V 追尾穿屋顶/TAB 车况/长按 Q 下车软死锁链路；**\`ep_002_highway_drive\` 开放公路真实启车与 28 秒连续 1P/3P 公路巡航实驶**
- **情绪曲线**：\`frustrated (空油箱/拉手刹踩W均0提示 + 方向盘/快捷栏遮挡仪表)\` → \`stuck (V视角穿屋顶 + TAB说一件不缺却长按Q 2.6s下不去)\` → \`focused (开放公路实驶 113.6 FPS 极丝滑、0重卡顿、0晚编译，但 3P 全程 0 车速/油量/手刹 HUD 盲开)\`
- **一手日记原声摘录**（[\`road_mechanic.jsonl\`](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/diaries/road_mechanic.jsonl)）：
  > *"终于在开放公路上把车开起来了！连续驾驶 28 秒：切到 3P 追尾视角视野很开阔、帧率稳在 113.6 FPS (p95=8.6ms, 0 重卡顿, 0 晚编译)，但画面上 0 车速/0 挡位/0 油量/0 手刹指示，完全是盲开！"* (\`ep_002_highway_drive\`)

### 2.4 P4 · 魔鬼边界找茬手 (\`adversarial_ux\`)
- **测试路径（2 局）**：\`ep_001\` \`F2 + Tab\` 模态对撞 → 脱衣填满手部槽 → \`R\` 摆放 + \`F1\` 重叠；**\`ep_002_resize_spike\` 实机 \`1280×720 → 1024×600\` 动态缩放帧时精确取证**
- **情绪曲线**：\`focused (瞬间抓到 F2+Tab 叠层与不可鼠点)\` → \`annoyed (R+F1 与 600p 压盖快捷栏 + 缩放触发 116.7ms 单帧顿卡)\`
- **一手日记原声摘录**（[\`adversarial_ux.jsonl\`](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/diaries/adversarial_ux.jsonl)）：
  > *"实机将窗口从 1280×720 动态缩放至 1024×600 并拉出 F1 按键卡：缩放过程实测最大帧间隔 116.7ms，且在 1024×600 下 F1 面板继续压盖底部手部快捷栏！"* (\`ep_002_resize_spike\`)

---

## 三、分级去重缺陷目录（P0 → P3，共 25 项，全量实机证据 + 精确源码根因）

### 3.1 P0 致命级体验软死锁（1 项）

#### \`ISS-001\` \`[双轨交叉验证]\` 第三人称驾驶下车软死锁链路 + 空油/手刹踩油门零视觉提示 + 全 16:9 分辨率截断「油箱是空的」
- **触发画像**：\`P3_road_mechanic\`、\`Track B\`
- **多模态证据**：
  - 截图：[EV-014 驾驶舱踩油门无反馈](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/evidence/EV-014/frame_annotated.png) · [EV-016 驾驶舱软死锁与快捷栏压仪表](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/evidence/EV-016/frame_annotated.png) · [720p 鲸鱼卡截断](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/ui_metrology/screenshots/720p/06a_vitals_daylight.png) · [1440p 鲸鱼卡同样截断](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/ui_metrology/screenshots/1440p/06a_vitals_daylight.png)
  - 20s 录像：[EV-016 clip.mp4](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/evidence/EV-016/clip.mp4) · [EV-017 clip.mp4](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/evidence/EV-017/clip.mp4)
  - 复现存档：[EV-017 repro_save.json](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/evidence/EV-017/repro_save.json)
- **精确源码根因（4 环连锁反应）**：
  1. **油空告警全分辨率被裁**：[\`hudItems.ts:402-405\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/hudItems.ts#L402-L405) 截断卡片高度，因 \`.mc-ui\` 基于 \`1280×720\` 逻辑画布等比缩放，\`油箱是空的\` 在 **720p (\`y=733>720\`)、1080p (\`y=1099>1080\`)、1440p (\`y=1465>1440\`)** 全部落出视口底边，而 \`80.5 L 每百公里油耗\` 键值倒置导致玩家误判满油。
  2. **车况诊断页报喜不报忧**：[\`carPage.ts:124-131\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/carPage.ts#L124-L131) 仅遍历 \`missingMounts(build)\`，油箱 \`0.0 L\` 仍显示金色 \`装齐了，一件不缺\`。
  3. **空油/熄火/拉手刹踩油门零视觉提示**：[\`ModGame.ts:5904-5915\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/ModGame.ts#L5904-L5915) 按 \`I\` 点火空油箱无文字故障诊断；无论空油还是拉着手刹（\`ep_002_highway_drive\` 亦复现），踩 \`W\` 油门车不动且 0 提示。
  4. **第三人称下车陷阱与闪退提示**：[\`ModGame.ts:4469\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/ModGame.ts#L4469) 仅写 \`长按 [Q] 下车\`；但 [\`ModGame.ts:4785-4794\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/ModGame.ts#L4785-L4794) 与 [\`ModGame.ts:6156-6160\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/ModGame.ts#L6156-L6160) 拦截并经 [\`player.ts:3819\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/player.ts#L3819) 以仅 \`1.5s\` 无底衬 \`.mc-done\` 闪现 \`先按 V 切回驾驶室并打开车门\`，长按 2s 松手时屏幕已一片空白，陷入**既开不动又下不去的感知软死锁**。

---

### 3.2 P1 严重级功能 / 布局 / 体验缺陷（10 项）

| 编号 | 来源 | 缺陷概要 | 实测证据（图 / 视频 / 数据） | 源码根因定位 |
| :--- | :--- | :--- | :--- | :--- |
| **\`ISS-002\`** | 双轨验证 | **工作台 5 层 HUD 叠压 (\`70,082px²\`) + 39 蓝图无分类 4.80 屏长滚动 + 35/39 空白灰块 + 原生白滚动条 + 36% 右栏死区** | [EV-010 PNG (精确灰块帧)](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/evidence/EV-010/frame_annotated.png) · [EV-010 MP4](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/evidence/EV-010/clip.mp4) · [720p 39蓝图](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/ui_metrology/screenshots/720p/09c_craft_wb_39bp.png) · [1440p 39蓝图](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/ui_metrology/screenshots/1440p/09c_craft_wb_39bp.png) | [\`craftUi.ts:29-71\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/craftUi.ts#L29-L71); [\`ModGame.ts:8583-8593\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/ModGame.ts#L8583-L8593) |
| **\`ISS-003\`** | 盲玩 | **工作台内按 \`ESC\` 拒绝关闭，底部 \`.mc-done\` 提示「按 E 离开工作台」钻入面板左缘被腰斩截断** | [EV-011 PNG (精确截断帧)](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/evidence/EV-011/frame_annotated.png) · [EV-011 MP4](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/evidence/EV-011/clip.mp4) | [\`workshop.ts:1278-1299\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/workshop.ts#L1278-L1299); [\`ModGame.ts:1269\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/ModGame.ts#L1269); [\`hudItems.ts:69,92,348\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/hudItems.ts#L69) |
| **\`ISS-004\`** | 双轨验证 | **WCAG AA 对比度失格**：正午任务栏 \`2.10:1\` (最差 \`1.33:1\`)、擦洗部件名 \`1.80:1\` (最差 \`1.77:1\`)、装备页空位标签 Alpha 合成仅 \`3.46:1\` (最差 \`3.44:1\`) | [EV-004 PNG](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/evidence/EV-004/frame_annotated.png) · [720p 正午](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/ui_metrology/screenshots/720p/06a_vitals_daylight.png) · [720p 擦洗](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/ui_metrology/screenshots/720p/14_scrub_hud.png) · [720p 装备](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/ui_metrology/screenshots/720p/10_equip_ui.png) | [\`ui.ts:113-117\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/ui.ts#L113-L117); [\`scrubHud.ts:12\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/scrubHud.ts#L12); [\`equipUi.ts:135\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/equipUi.ts#L135) |
| **\`ISS-005\`** | 双轨验证 | **缺少全局模态互斥管理器**：\`F2+Tab\` 双弹窗穿插重叠；TAB「车辆」不隐藏世界物品卡；\`R\` 摆放与 \`1024×600\` 下 \`F1\` 覆盖手持胶囊与快捷栏 (\`3,538px²\`) | [EV-009 PNG](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/evidence/EV-009/frame_annotated.png) · [EV-018 PNG](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/evidence/EV-018/frame_annotated.png) · [EV-019 PNG](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/evidence/EV-019/frame_annotated.png) · [EV-024 600p](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/evidence/EV-024/frame_annotated.png) | [\`ModGame.ts:3849-3855\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/ModGame.ts#L3849-L3855), [\`5783-5795\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/ModGame.ts#L5783-L5795), [\`8591-8593\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/ModGame.ts#L8591-L8593) |
| **\`ISS-006\`** | 双轨验证 | **全 16:9 分辨率（720p/1080p/1440p）长属性卡静默截断底部关键字段**（钢圈 \`能装/15.0 kg\`、鲸鱼 \`油箱是空的/4045 kg\` 在 1080p \`y=1099>1080\`、1440p \`y=1465>1440\` 同样截断）且不可滚动 | [EV-012 PNG](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/evidence/EV-012/frame_annotated.png) · [720p 钢圈](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/ui_metrology/screenshots/720p/08a_item_info_wheel.png) · [1080p 鲸鱼](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/ui_metrology/screenshots/1080p/06a_vitals_daylight.png) | [\`hudItems.ts:399-406\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/hudItems.ts#L399-L406); [\`cards.ts:89\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/cards.ts#L89); [\`ui.ts:435-444\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/ui.ts#L435-L444) |
| **\`ISS-007\`** | 盲玩 | **第三人称追尾相机 (\`V\`) 无碰撞弹簧臂直接穿入车库屋顶，且开放公路实驶完全无行车仪表 HUD（车速/挡位/油量/手刹全盲）** | [EV-015 穿屋顶](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/evidence/EV-015/frame_annotated.png) · [EV-023 开放公路 3P 实驶 PNG](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/evidence/EV-023/frame_annotated.png) · [EV-023 MP4](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/evidence/EV-023/clip.mp4) | [\`ModGame.ts:9094-9122\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/ModGame.ts#L9094-L9122); [\`ui.ts:4-5\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/ui.ts#L4-L5) |
| **\`ISS-008\`** | 盲玩 | **第一人称驾驶舱底部快捷栏 \`1/2\` 直接压盖仪表盘下半部警示灯区 + 右侧 11 行无底衬按键墙且虚标 \`1-8 切换物品栏\`** | [EV-013 PNG](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/evidence/EV-013/frame_annotated.png) · [EV-016 PNG (快捷栏压仪表)](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/evidence/EV-016/frame_annotated.png) | [\`ModGame.ts:4467-4485\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/ModGame.ts#L4467-L4485), [\`8611\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/ModGame.ts#L8611), [\`10108-10125\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/ModGame.ts#L10108-L10125) |
| **\`ISS-009\`** | 盲玩 | **TAB「车载」页脚 \`[D]\` 键同时绑定两个冲突操作（\`[A][D] 换边\` + \`[D] 这辆车\`），切页发生暗幕消失与关闭 \`×\` 位置骤跳 (\`x=1224→719\`)** | [EV-008 PNG](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/evidence/EV-008/frame_annotated.png) · [EV-008 MP4](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/evidence/EV-008/clip.mp4) | [\`cargoList.ts:182\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/cargoList.ts#L182); [\`ModGame.ts:3052-3089\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/ModGame.ts#L3052-L3089); [\`equipUi.ts:81,109\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/equipUi.ts#L81) |
| **\`ISS-010\`** | 双轨验证 | **真实玩家新档首屏巨型 F1 按键卡压盖快捷栏且按 \`ESC\` 完全无响应 (\`escClosedHelp=false\`)；冷启动 ~18s 含 16 条真实 HLSL 着色器警告 (\`X3595\`/\`X4000\`)** | [EV-001 PNG](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/evidence/EV-001/frame_annotated.png) · [EV-021 真实j5开局](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/evidence/EV-021/frame_annotated.png) · [EV-001 Telemetry](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/evidence/EV-001/telemetry_window.json) | [\`ModGame.ts:5703-5710\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/ModGame.ts#L5703-L5710), [\`5830-5834\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/ModGame.ts#L5830-L5834); [\`ui.ts:120-132,229\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/ui.ts#L120-L132) |
| **\`ISS-011\`** | 盲玩 | **「存档并回主界面」强制整页重载（实测 \`10.28s\` 读条等待 + \`752.22MB\` 堆内存峰值，较重载前 +295.9MB）** | [EV-022 真实回主界面 PNG](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/evidence/EV-022/frame_annotated.png) · [EV-022 MP4](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/evidence/EV-022/clip.mp4) · [EV-022 Telemetry](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/evidence/EV-022/telemetry_window.json) | [\`ModGame.ts:3638-3643\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/ModGame.ts#L3638-L3643), [\`3714-3742\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/ModGame.ts#L3714-L3742) |

---

### 3.3 P2 中等级交互 / 视觉 / 布局缺陷（11 项）

| 编号 | 来源 | 缺陷概要 | 实测证据 | 源码根因定位 |
| :--- | :--- | :--- | :--- | :--- |
| **\`ISS-012\`** | 双轨验证 | **离屏贴边任务信标在上下左右 4 条边均裁出视口（全分辨率复现）**，并与右侧卡片重叠 \`7,216~22,143px²\` | [EV-003 PNG](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/evidence/EV-003/frame_annotated.png) · [EV-021 破外套左裁](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/evidence/EV-021/frame_annotated.png) · [08a 钢圈卡](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/ui_metrology/screenshots/720p/08a_item_info_wheel.png) | [\`ModGame.ts:9966-9976\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/ModGame.ts#L9966-L9976); [\`ui.ts:147\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/ui.ts#L147) |
| **\`ISS-013\`** | 盲玩 | **交互射线穿透车库实体木外墙**，室外直接瞄中并触发室内「大门按钮」（进度 7%→14%） | [EV-006 PNG](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/evidence/EV-006/frame_annotated.png) · [EV-006 MP4](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/evidence/EV-006/clip.mp4) | [\`player.ts:2106-2121\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/player.ts#L2106-L2121) |
| **\`ISS-014\`** | 盲玩 | **穿墙任务标视觉区分度不足**（\`dim\` 透明度 \`0.82\` 扎进室内回收机误导新手）+ 术语不统一（\`旧零件箱\` vs \`一箱破烂\`） | [EV-002 PNG](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/evidence/EV-002/frame_annotated.png) · [EV-002 MP4](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/evidence/EV-002/clip.mp4) | [\`ui.ts:152\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/ui.ts#L152); [\`ModGame.ts:9981\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/ModGame.ts#L9981) |
| **\`ISS-015\`** | 双轨验证 | **TAB 装备页 (\`equipUi.ts\`) 科幻直角框割裂、缺保暖总览与操作提示、空位标签对比度仅 \`3.46:1\`、\`10px\` 编号过小、720p Tab 仅 \`28px\` 高** | [EV-007 PNG](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/evidence/EV-007/frame_annotated.png) · [720p 装备页](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/ui_metrology/screenshots/720p/10_equip_ui.png) · [1440p 装备页](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/ui_metrology/screenshots/1440p/10_equip_ui.png) | [\`equipUi.ts:103-165\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/equipUi.ts#L103-L165) |
| **\`ISS-016\`** | 双轨验证 | **重复副标题 \`车轮 · 车轮\` + 全游戏属性行键值倒置**（数值左/标签右，如 \`80.5 L 每百公里油耗\`、\`10 cm 刀口宽\`） | [08a 钢圈卡](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/ui_metrology/screenshots/720p/08a_item_info_wheel.png) · [06a 鲸鱼卡](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/ui_metrology/screenshots/720p/06a_vitals_daylight.png) | [\`itemInfo.ts:133,301\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/itemInfo.ts#L133); [\`cards.ts:60,231\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/cards.ts#L60); [\`craftUi.ts:207\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/craftUi.ts#L207) |
| **\`ISS-017\`** | 双轨验证 | **720p 菜单/捏脸/设置/键位含 44~57 处 \`<36px\` 费茨小热区**、捏脸右下 \`下一步 →\` 箭头半裁**+ 纯白原生 OS 滚动条（中/英均现）** | [EV-020 捏脸](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/evidence/EV-020/frame_annotated.png) · [720p 设置](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/ui_metrology/screenshots/720p/03_menu_settings_display.png) · [英文键位](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/ui_metrology/screenshots/en_720p/en_04_menu_keys.png) | [\`menu.ts:189,226,280-289\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/menu.ts#L189); [\`craftUi.ts:40\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/craftUi.ts#L40) |
| **\`ISS-018\`** | 盲玩 | **F2 辅助面板不支持鼠标点击且高价值的「装件属性对比（旧值→新值）」默认关闭深藏其中** | [EV-018 PNG](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/evidence/EV-018/frame_annotated.png) | [\`ui.ts:621-640\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/ui.ts#L621-L640) |
| **\`ISS-019\`** | 盲玩 | **发电机冷机拉绳 (\`holdS=0.6s\`) 首拉 35% 概率失败仅 1.5s 短闪易被长按错过、启动后秒变单击易误关；断电工作台禁览蓝图** | [EV-004 MP4](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/evidence/EV-004/clip.mp4) · [EV-010 MP4](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/evidence/EV-010/clip.mp4) | [\`workshop.ts:633-644,793-810\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/workshop.ts#L633-L644); [\`core/modcar/workshop.ts:79-92\`](file:///D:/tlw-wt/food-garden-240fps/src/core/modcar/workshop.ts#L79-L92) |
| **\`ISS-020\`** | 双轨验证 | **动态缩放窗口至 \`1024×600\` 触发 \`116.7~124.9ms\` 单帧重建卡顿；室外高草穿模进车库左窗台木桌** | [EV-024 Telemetry](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/evidence/EV-024/telemetry_window.json) · [EV-005 PNG](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/evidence/EV-005/frame_annotated.png) | [\`ModGame.ts\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/ModGame.ts); [\`garageOutdoors.ts\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/garageOutdoors.ts) |
| **\`ISS-022\`** | 双轨验证 | **车载便携工作台 (\`nd_workbench\`) 复用 \`CargoList\` 导致每条配方误标 \`0.0 kg\`、无当前库存、无详情且 39 蓝图需滚约 9 屏** | [720p 车载工作台](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/ui_metrology/screenshots/720p/09d_van_bench_portable.png) · [1440p 车载工作台](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/ui_metrology/screenshots/1440p/09d_van_bench_portable.png) | [\`v3/nd-home/system.ts:727,993-1015\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/v3/nd-home/system.ts#L993-L1015); [\`cargoList.ts:176-182\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/cargoList.ts#L176-L182) |
| **\`ISS-025\`** | 像素计量 | **全站 16 处无效 CSS \`font: <weight> <size> inherit\` 简写被 Chrome 静默丢弃**：工作台「制作」主按钮 \`800 16px\` 退化为 \`400 13.3px Arial\`、耗材副标 \`12px\` 退化为 \`11.7px\`、11 类菜单按钮退化 | [metrology_all.json (\`cssFontAudit\`)](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/ui_metrology/metrology_all.json) · [720p 工作台](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/ui_metrology/screenshots/720p/09c_craft_wb_39bp.png) | [\`craftUi.ts:37,46,63,65,70\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/craftUi.ts#L65); [\`menu.ts:116,148,164,190,233,242,261,271,286,302,308\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/menu.ts#L190) |

---

### 3.4 P3 轻微级与架构卫生项（3 项）

- **\`ISS-021\` (\`[UI 像素定向计量]\`)**：已移除入口的旧食谱本 ([\`bookUi.ts:107-117\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/v3/kitchen/bookUi.ts#L107-L117)) 与图鉴 ([\`journalUi.ts:78-85\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/v3/fishing/journalUi.ts#L78-L85)) 仍每局常驻注入隐藏 DOM/CSS，若被重新开启会分别产生叠层（[11_book_ui.png](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/ui_metrology/screenshots/720p/11_book_ui.png)、[12_journal_fishing.png](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/ui_metrology/screenshots/720p/12_journal_fishing.png)）。
- **\`ISS-023\` (\`[双轨交叉验证]\`)**：主标题/暂停菜单打开子页时左侧同时高亮「新游戏/继续」（金底）与当前子页（金框+三角），中/英文均复现；标题页右下操作提示无底衬叠在亮地板上（[\`menu.ts:107-109,119-120\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/menu.ts#L107-L109)、[中文标题](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/ui_metrology/screenshots/720p/01_menu_title.png)、[英文标题](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/ui_metrology/screenshots/en_720p/en_01_menu_title.png)）。
- **\`ISS-024\` (\`[双轨交叉验证]\`)**：任务环中心 \`0%\` 字号仅 \`9.5px\` CSS（\`1024×600\` 下渲染仅 \`7.6px\`，[\`ui.ts:117\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/ui.ts#L117)）；\`.mc-ui\` 使用 \`transform: scale(s)\`，内部 [\`equipUi.ts:113-115\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/equipUi.ts#L113-L115) (\`22vw\`/\`4.8vh\`) 与 [\`hudItems.ts:69,75\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/hudItems.ts#L69) (\`36vw\`/\`28vw\`) 混用物理视口单位。

---

## 四、全游戏 14 套 UI 模块 × 3 分辨率（+ EN / 600p）像素计量总表 & 6 维美学评分

> **缩放机制说明**：[\`ui.ts:435-444\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/ui.ts#L435-L444) 以 \`1280×720\` 为逻辑画布，通过 \`.mc-ui { transform: scale(s) }\` 等比缩放（\`600p: s=0.8\`、\`720p: s=1.0\`、\`1080p: s=1.5\`、\`1440p: s=2.0\`）。所有 16:9 分辨率下字体占屏高 \`%vh\` 恒定，但**卡片截断 (\`ISS-006\`) 与信标裁切 (\`ISS-012\`) 在 720p/1080p/1440p 全分辨率等比复现**。

### 4.1 14 套 UI 模块像素计量主表（\`720p\` / \`1080p\` / \`1440p\`）

| # | UI 模块 (\`src/game/modcar/...\`) | 720p 字号 min/med/max (\`%vh\`) | 1080p 渲染字号 min/med | 1440p 渲染字号 min/med | 720p 图标 min/med | 720p / 1440p 热区 \`<36px\` | 叠层 (\`ovlp\`) | 裁切 (\`clip\`) | WCAG 实测（含 Alpha 合成与内衬采样） |
| :-: | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| 1 | **\`menu.ts\`** 主标题 / 暂停 / 英文 | \`11.5 / 14.5 / 50px\` (\`1.60%\`) | \`17.3 / 21.8px\` | \`23.0 / 29.0px\` | — | \`2\` / \`0\` | \`0\` | \`0\` | 标题 \`18.06:1\` / 副标 \`14.53:1\`；英文 \`0\` 溢出 |
| 2 | **\`menuCreator.ts\`** 3D 捏脸 / 难度 | \`12.0 / 13.3 / 14px\` (\`1.67%\`) | \`18.0 / 20.0px\` | \`24.0 / 26.7px\` | — | **\`53\`** / \`0\` | \`0\` | \`0\` | 拖拽提示 \`12.62:1\`；右下 \`下一步 →\` 箭头半裁 |
| 3 | **\`menuSettings.ts\`** 显示 / 操控 / 英文 | \`11.0 / 13.3 / 14px\` (\`1.53%\`) | \`16.5 / 20.0px\` | \`22.0 / 26.7px\` | — | **\`44\`** / \`4~6\` | \`0\` | \`0\` | 英文设置 \`0\` 溢出；\`13.3px\` 为 \`font:...inherit\` 退化 |
| 4 | **\`menuKeys.ts\`** 27项按键 / 英文 | \`10.5 / 12.5 / 21px\` (\`1.46%\`) | \`15.8 / 18.8px\` | \`21.0 / 25.0px\` | — | **\`57\`** / \`0\` | \`0\` | \`0\` | 英文键位 \`0\` 溢出；重置钮 \`0.22\` 透明度偏淡 |
| 5 | **\`ui.ts\`** HUD + F1/F2 + 车况/车载 | **\`9.5\`** \`/ 13.0 / 24px\` (\`1.32%\`) | \`14.3 / 19.5px\` | \`19.0 / 26.0px\` | \`13 / 24px\` | \`0\` / \`0\` | **\`3\` (F1) / \`1\`** | \`0\` | F1 页脚 \`7.87:1\`；\`600p\` 下 \`9.5px→7.6px\` 且 \`ovlp=5\` |
| 6 | **\`vitalsHud.ts\`** 生存环（正午 vs 午夜） | **\`9.5\`** \`/ 14.5 / 24px\` (\`1.32%\`) | \`14.3 / 21.8px\` | \`19.0 / 29.0px\` | \`13 / 24px\` | \`0\` / \`0\` | **\`1\`** | **\`5\` (全分辨率)** | 体温环 \`13.06:1\`；**任务栏正午 \`2.10:1\` (最差 \`1.33:1\` ❌)** / 午夜 \`11.02:1\` |
| 7 | **\`hudItems.ts\`** 背包快捷栏 + 键提示 | **\`9.5\`** \`/ 13.0 / 24px\` (\`1.32%\`) | \`14.3 / 19.5px\` | \`19.0 / 26.0px\` | \`13 / 24px\` | \`0\` / \`0\` | \`0\` | \`0\` | 右下键位提示 \`17.43:1\`（暗室） |
| 8 | **\`itemInfo.ts\`** 钢圈 / 手持罐头卡 | \`12.0 / 14.0 / 21px\` (\`1.67%\`) | \`18.0 / 21.0px\` | \`24.0 / 28.0px\` | \`15 / 17px\` | \`0\` / \`0\` | **\`1\`** (\`7,674px²\`) | **\`3\` (全分辨率)** | 卡片底对比佳，但底行在 720p/1080p/1440p 均裁切 |
| 9a | **\`craftUi.ts\`** 车库工作台 (\`1/15/39\`) | \`11.5 / 13.0 / 21px\` (\`1.60%\`) | \`17.3 / 19.5px\` | \`23.0 / 26.0px\` | \`20 / 38px\` | \`1\` (\`68×29\`) / \`0\` | **\`5\` (\`70,082px²\`)** | \`0\` | 制作钮内衬 \`10.79:1\` (AAA) / 耗材 \`5.89:1\`；**主钮字体退化为 400 13.3px Arial** |
| 9b | **\`nd-home\` 车载工作台 (\`nd_workbench\`)** | \`12.0 / 12.5 / 21px\` (\`1.67%\`) | \`18.0 / 18.8px\` | \`24.0 / 25.0px\` | \`34 / 34px\` | \`0\` / \`0\` | \`0\` | **\`5\` (全分辨率)** | 全标 \`0.0 kg\`、无库存、无详情、39 蓝图约滚 9 屏 |
| 10 | **\`equipUi.ts\`** TAB 7 格人物装备 3D | **\`10.0\`** \`/ 13.0 / 22px\` (\`1.39%\`) | \`15.0 / 19.5px\` | \`20.0 / 26.0px\` | \`44 / 44px\` | \`4\` (Tab \`28px\`) / \`0\` | \`0\` | \`0\` | 顶 Tab \`10.48:1\`；**空位字 Alpha 合成仅 \`3.46:1\` (最差 \`3.44:1\` ❌ 未过 AA)** |
| 11 | **\`v3/kitchen/bookUi.ts\`** 食谱本 *(入口移除)* | \`12.0 / 13.0 / 21px\` (\`1.67%\`) | \`18.0 / 19.5px\` | \`24.0 / 26.0px\` | — | \`0\` / \`0\` | **\`4\`** *(若启用)* | \`0\` | 仅 \`.kt-reveal\` 实机激活，\`.kt-book\` 为死 DOM |
| 12 | **\`v3/fishing/journalUi.ts\`** 钓鱼图鉴 *(移除)* | \`12.0 / 14.0 / 22px\` (\`1.67%\`) | \`18.0 / 21.0px\` | \`24.0 / 28.0px\` | — | \`0\` / \`0\` | \`0~1\` | \`0\` | TAB 入口已移除，仍常驻注入 DOM |
| 13 | **\`journal.ts\`** 旅行图鉴数据 *(经 #12 渲染)* | \`12.0 / 15.0 / 22px\` (\`1.67%\`) | \`18.0 / 22.5px\` | \`24.0 / 30.0px\` | — | \`0\` / \`0\` | \`0\` | \`0\` | 数据完整，UI 无入口 |
| 14 | **\`scrubHud.ts\`** 擦洗/刮污进度环 | \`12.0 / 15.0 / 15px\` (\`1.67%\`) | \`18.0 / 22.5px\` | \`24.0 / 30.0px\` | \`40 / 40px\` | \`0\` / \`0\` | \`0\` | \`0\` | **环旁部件名 \`1.80:1\`（最差 \`1.77:1\` ❌ 亮引擎盖）** |

### 4.2 6 维度美学与可用性 VLM 人工审阅评分（1~10 分，均基于实际审图）

| UI 模块 | 布局合理性 | 字体可读性 | ICON/图元 | 直观理解度 | 美观与一致性 | 交互效率 | 综合均分 |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **\`vitalsHud.ts\`** (左上生存环) | 9.0 | 8.2 | 9.0 | 8.8 | 9.2 | 9.0 | **8.9** |
| **\`menu.ts\`** (主标题/暂停/英文) | 9.0 | 8.5 | 8.5 | 9.0 | 8.8 | 8.0 | **8.6** |
| **\`menuCreator.ts\`** (3D 捏脸/难度) | 8.6 | 8.0 | 8.5 | 9.0 | 9.2 | 7.6 | **8.5** |
| **\`menuSettings.ts\`** (设置 4 标签) | 8.5 | 7.8 | 8.0 | 8.8 | 8.4 | 7.6 | **8.2** |
| **\`scrubHud.ts\`** (刮污进度环) | 8.5 | 5.5 | 8.8 | 9.0 | 8.2 | 8.5 | **8.1** |
| **\`menuKeys.ts\`** (键位绑定) | 8.0 | 7.5 | 7.5 | 8.5 | 7.2 | 7.4 | **7.7** |
| **\`hudItems.ts\`** (快捷栏/键位提示) | 6.5 | 7.5 | 8.0 | 7.0 | 8.0 | 7.2 | **7.4** |
| **\`itemInfo.ts\`** (汽配/物品卡片) | 5.5 | 7.2 | 8.2 | 6.5 | 8.5 | 6.5 | **7.1** |
| **\`equipUi.ts\`** (TAB 7 格装备) | 6.8 | 6.0 | 6.5 | 5.8 | 6.2 | 6.8 | **6.4** |
| **\`ui.ts\`** (任务栏/信标/F1/F2/车载/车况) | 5.0 | 5.2 | 6.5 | 5.5 | 6.8 | 5.2 | **5.7** |
| **\`craftUi.ts\` (车库工作台 · 重点深挖)** | **3.5** | **5.0** | **4.5** | **5.2** | **4.8** | **4.2** | **4.5** |
| **\`nd_workbench\` (车载便携工作台)** | **3.2** | **6.2** | **5.5** | **3.5** | **5.5** | **3.5** | **4.6** |

---

## 五、重点模块深度解剖：车库工作台 vs 车载工作台 + 装备页 + 物品卡

### 5.1 车库工作台 (\`craftUi.ts\`) 三阶段压测 + 车载工作台 (\`nd_workbench\`) 横向对比

| 计量维度 | 车库 Stage 1 (\`1\` 蓝图) | 车库 Stage 2 (\`15\` 蓝图) | 车库 Stage 3 (\`39\` 蓝图) | 车载工作台 (\`nd_workbench\` · 39 蓝图) |
| :--- | :---: | :---: | :---: | :---: |
| **实测配方行计数 (\`.row\`)** | \`1\` | \`15\` | \`39\` | \`39\`（每条强制带 \`0.0 kg\` 假重量！） |
| **列表滚动高度 / 屏数** | \`468px\` (**1.00 屏**) | \`903px\` (**1.93 屏**) | **\`2247px\` (4.80 屏)** | 单屏仅容 **4.5 条**（约 **~9 屏**） |
| **分类标签页渲染 (\`.tabs\`)** | \`false\` | \`false\` | **\`false\`** | \`false\`（把耗材滥用成 \`zone\` 分组头） |
| **未渲染缩略图灰块数** (1.0~1.5s 后) | \`0 / 1\` | **\`13 / 15\` (86.7%)** | **\`35 / 39\` (89.7%)** | 复用 \`CargoList\` 34px 缩略图 |
| **底层 HUD 叠压数与面积 (720p)** | **5 处 (\`70,082 px²\`)** | **5 处 (\`70,082 px²\`)** | **5 处 (\`70,082 px²\`)** | \`0\`（但右侧无详情卡、顶部无库存数） |
| **图标实测尺寸 (720p)** | 列表 \`38×38\` / 大图 \`92×92\` / 耗材 \`20×20\` | 同左 | 同左 | 列表 \`34×34\`，无预览大图 |
| **CSS \`font:...inherit\` 实测退化** | **主按钮 \`button.go\` 实际 \`400 13.3px Arial\`**（原定 \`800 16px\`）；\`.nm small\` 实际 \`700 11.7px\` | 同左 | 同左（**42 处微缩字**） | 按钮/退出范式异构（\`左键制作\` / \`Tab关\` vs 车库 \`Enter制作\` / \`E关\`） |

> 视觉实证对比：[Stage 1 (1蓝图)](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/ui_metrology/screenshots/720p/09a_craft_wb_01bp.png) → [Stage 2 (15蓝图)](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/ui_metrology/screenshots/720p/09b_craft_wb_15bp.png) → [Stage 3 (39蓝图)](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/ui_metrology/screenshots/720p/09c_craft_wb_39bp.png) vs [车载便携工作台 (09d)](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/ui_metrology/screenshots/720p/09d_van_bench_portable.png)

### 5.2 TAB 人物装备页 (\`equipUi.ts\`) 与物品卡片 (\`itemInfo.ts\`) 专项分析
- **TAB 装备页**（[720p](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/ui_metrology/screenshots/720p/10_equip_ui.png) / [1440p](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/ui_metrology/screenshots/1440p/10_equip_ui.png)）：
  - **优点**：3D 女主居中可 360° 拖拽预览，无底层 HUD 遮挡。
  - **短板**：\`EquipSnapshot\` 已传入 \`warmth / bodyTempC / outC / coldLine / hotLine\` 却未渲染；\`.mc-eq-lbl\` (\`rgba(235,240,248,0.44)\`) 经 Alpha 合成后实测对比度仅 **\`3.46:1\`**（未过 WCAG AA \`4.5:1\`）；未悬停前看不到穿脱操作提示；冷峻科幻直角框与暖色赛璐珞边框不搭；默认女主自带头盔但在空「帽子」槽旁无解释。
- **物品与车辆属性卡**（[钢圈 13 寸](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/ui_metrology/screenshots/720p/08a_item_info_wheel.png) / [1440p 鲸鱼](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/ui_metrology/screenshots/1440p/06a_vitals_daylight.png)）：
  - **优点**：多路面抓地力柱图与语义油液进度条视觉质感极佳。
  - **短板**：**720p/1080p/1440p 全分辨率均静默裁切最关键的底部告警（\`油箱是空的\`、\`能装车型\`、\`重量\`）**；全游戏数值居左、标签居右导致误读；\`车轮 · 车轮\` 重复副标。

---

## 六、性能与渲染监控总结（全部数据经原始 JSON 逐项核对）

| 场景 / 测试条件 | 分辨率 | 平均 FPS | mean / p50 / p95 / max 帧耗时 | ≥50ms / ≥150ms 顿卡 | 晚链接着色器 | 备注 |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| **Track B 纯净 GPU 基线（车库内）** | \`1280×720\` | **82.0 FPS** | \`12.20 / 8.4 / 16.7 / 16.9 ms\` | **0 / 0** | \`0\` | 无录屏开销，D3D11 ANGLE |
| **Track B 纯净 GPU 基线（车库外）** | \`1280×720\` | **96.3 FPS** | \`10.38 / 8.3 / 16.7 / 16.9 ms\` | **0 / 0** | \`0\` | 无录屏开销 |
| **Track B 纯净 GPU 基线（车库内）** | \`1920×1080\` | **82.1 FPS** | \`12.19 / 8.4 / 16.7 / 16.8 ms\` | **0 / 0** | \`0\` | 无录屏开销 |
| **Track B 纯净 GPU 基线（车库外）** | \`1920×1080\` | **86.3 FPS** | \`11.59 / 8.4 / 16.7 / 16.8 ms\` | **0 / 0** | \`0\` | 无录屏开销 |
| **Track A 开放公路实驶 28s (\`EV-023\`)** | \`1280×720\` | **113.6 FPS** | \`— / 8.3 / 8.6 / 75.0 ms\` | **1 / 0** | **\`0\`** | 含 VP8 录屏；堆峰值 \`532.61 MB\`，0 报错 |
| **Track A 首启冷加载 (\`EV-001\`, \`EV-020\`)** | \`1280×720\` | — | 首启总载入 **\`17.64~18.02 s\`**；二次暖启 \`7.32~8.35 s\` | — | \`0\` (加载后) | 加载期输出 16 条 HLSL 警告 (\`X3595\`/\`X4000\`) |
| **Track A 真实回主界面重载 (\`EV-022\`)** | \`1280×720\` | — | 整页重载总耗时 **\`10.28 s\`**，堆峰值 **\`752.22 MB\`** | — | \`0\` | 源于 \`toTitle()\` 调用 \`reopen()\` 整页刷新 |
| **动态窗口缩放 (\`EV-024\` / Track B)** | \`720p→600p\` | — | 单帧重建尖峰 **\`116.7 ms\`** (Track A) / **\`124.9 ms\`** (Track B) | 1 次轻顿卡 | \`0\` | 渲染目标重建阻塞主线程 |

**性能结论**：核心 3D 渲染与开放公路流式管线非常健康（实机开放公路 113.6 FPS、p95 仅 8.6ms、0 重卡顿、0 晚编译着色器），性能短板严格集中在**三处瞬态事件**：首启加载耗时与 16 条 HLSL 着色器警告、\`toTitle()\` 整页重载 10.28s / 752MB 堆峰值、以及动态窗口缩放 116.7~124.9ms 单帧尖峰。
`;

const roadmapReport = `# 《公路旅行》分层优化改造执行方案

> **依据来源**：[《公路旅行》HPMA 综合 QA 内测深度体验报告 (\`qa_comprehensive_report.md\`)](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_reports/qa_comprehensive_report.md) · 缺陷总库 [\`issues.json\`](file:///C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9/issues.json)  
> **目标范围**：面向 \`D:/tlw-wt/food-garden-240fps\` 的全量 UI/UX、交互手感与瞬态性能改造（当前 QA 阶段严格 **0 行 \`src/\` 修改**，本方案可直接拆 4 波交由 \`/ultracode\` 施工并用 HPMA 底座做自动化验收）。

---

## 一、投入 × 收益（Effort × Impact）优先级矩阵

| 象限 | 优化项（对应缺陷 ID） | 预计工作量 | 体验收益 | 目标文件 |
| :--- | :--- | :---: | :---: | :--- |
| **🔥 P0 立即止血**<br>*(高收益 · 低/中成本)* | **1. 驾驶下车/空油/手刹软死锁闭环修复** (\`ISS-001\`)：3P 长按 \`Q\` 自动开门下车 + 进度环；空油/熄火/拉手刹打火与踩 \`W\` 明确带框 Toast；TAB 车辆页显示油/电/机油/冷却液 | 0.5 天 | **极高** | \`ModGame.ts\`, \`carPage.ts\`, \`ui.ts\` |
| **⚡ Quick Wins**<br>*(极低成本 · 立刻见效)* | **2. 修复全站 16 处无效 CSS \`font:...inherit\` 简写** (\`ISS-025\`)：改写为 \`font-weight / font-size / font-family: inherit\`，立即恢复工作台「制作」主按钮 \`800 16px\` 与 11 类菜单按钮样式 | 1 小时 | **极高** | \`craftUi.ts\`, \`menu.ts\` |
| **⚡ Quick Wins** | **3. 正午 HUD 磨砂底衬 + 装备空位字提亮** (\`ISS-004\`)：\`.mc-list\`、\`.mc-scrub .nm\` 加暗底衬，\`.mc-eq-lbl\` 不透明度 \`0.44→0.72\`，全员过 WCAG AA \`>7:1\` | 2 小时 | **极高** | \`ui.ts\`, \`scrubHud.ts\`, \`equipUi.ts\` |
| **⚡ Quick Wins** | **4. 消歧与低级 Bug 速修**：四边信标动态安全边距 (\`ISS-012\`)、穿墙标降透/角标 (\`ISS-014\`)、去重 \`车轮 · 车轮\` (\`ISS-016\`)、修 \`[D]\` 冲突 (\`ISS-009\`)、\`tabAt>=0\` 隐藏物品卡 (\`ISS-005\`)、首屏 F1 支持 \`ESC\` (\`ISS-010\`)、室外墙体射线遮挡 (\`ISS-013\`)、F2 鼠点 + 默认开装件对比 (\`ISS-018\`) | 0.5 天 | **高** | \`ModGame.ts\`, \`player.ts\`, \`itemInfo.ts\`, \`cargoList.ts\`, \`ui.ts\`, \`assists.ts\` |
| **🏗️ UI 系统级重构**<br>*(高收益 · 中成本)* | **5. 车库工作台 (\`craftUi.ts\`) 全维度重构 + 车载便携工作台 (\`nd_workbench\`) 统一** (\`ISS-002\`, \`ISS-003\`, \`ISS-019\`, \`ISS-022\`)：隐藏 5 层 HUD、5 分类 Tab + 搜索/仅看可做、预热缩略图、暗色细滚动条、\`ESC\` 退出 + \`.mc-done\` 避让、断电只读浏览、冷机拉绳反馈优化 & 停机防误触、消灭车载工作台 \`0.0 kg\` | 1.5 天 | **极高** | \`craftUi.ts\`, \`workshop.ts\`, \`hudItems.ts\`, \`ModGame.ts\`, \`v3/nd-home/system.ts\` |
| **🏗️ UI 系统级重构** | **6. 全局 \`ModalManager\` + 全分辨率卡片防裁切 + 属性行中文顺排 + 费茨热区统一** (\`ISS-005\`, \`ISS-006\`, \`ISS-016\`, \`ISS-017\`, \`ISS-024\`) | 1.5 天 | **高** | \`ModGame.ts\`, \`ui.ts\`, \`hudItems.ts\`, \`cards.ts\`, \`menu.ts\` |
| **🚗 驾驶体验升级**<br>*(高收益 · 中成本)* | **7. 3P 追尾防穿模弹簧臂 + 3P 极简行车 HUD + 驾驶态快捷栏避让仪表盘 + 精简右侧按键栏** (\`ISS-007\`, \`ISS-008\`) | 1 天 | **高** | \`ModGame.ts\`, \`ui.ts\`, \`hudItems.ts\` |
| **🎨 视觉与性能打磨**<br>*(中收益 · 中成本)* | **8. TAB 装备页风格统一 + 保暖总览** (\`ISS-015\`)；**无重载回主界面** (\`ISS-011\`)；**修复 16 条 HLSL 着色器警告 & 缩放防抖 & 窗台草裁剪 & 清理死 DOM** (\`ISS-010\`, \`ISS-020\`, \`ISS-021\`, \`ISS-023\`) | 2 天 | **中~高** | \`equipUi.ts\`, \`ModGame.ts\`, \`garageOutdoors.ts\`, \`bookUi.ts\`, \`journalUi.ts\`, shader chunks |

---

## 二、P0 驾驶体验与下车软死锁根治方案（\`ISS-001\` / \`ISS-007\` / \`ISS-008\`）

### 2.1 彻底消除第三人称下车死锁 (\`ModGame.ts:4779-4796, 6156-6160\`)
- **长按 \`Q\` 中心进度环**：进入 \`standUp(dt)\` 蓄力时同步驱动 \`this.ui.prompt(true, '长按 Q 下车', this.standT / STAND_S)\`，让玩家明确感知按键响应。
- **第三人称自动开门下车（核心修复）**：\`viewMode === 'chase'\` 下玩家看不到门把手。当 \`standT >= STAND_S\` (\`0.35s\`) 且 \`|kmh| < 5\` 时，若唯一阻挡条件是车门关闭，**自动推开主驾门并执行 \`getOut(false)\`**，不再逼迫玩家猜出「按 V → 转头找把手 → 点开门 → 再长按 Q」。
- **真实阻挡告警持久化**：若车门被障碍物顶死无法下车，改用带 \`.mc-frame\` 深色底衬的 \`this.ui.say(chk.why, 3.2)\`，替代当前仅 1.5s 无底衬的 \`.mc-done\`。

### 2.2 发车自检与空油/手刹即时诊断 (\`ModGame.ts\` + \`carPage.ts\`)
- **按 \`I\` 打火自检**（\`ModGame.ts:5904-5915\`）：点火失败或空转 \`>0.6s\` 时，明确弹出诊断 Toast（\`油箱空了（需加柴油/汽油）\` / \`电瓶没电\` / \`缺少发动机\` / \`加错了油\`）。
- **踩 \`W\` 油门无反应提示**：当 \`throttle > 0.5\` 持续 \`>0.8s\` 且 \`|kmh| < 0.5\` 时，按优先级弹出：\`引擎未启动（按 I 点火）\` → \`手刹未松（按空格松手刹）\` → \`油箱已空\`（同时解决 \`start=road\` 实测踩油门被手刹锁住无提示问题）。
- **TAB「这辆车」(\`carPage.ts:124-131\`) 追加油液/电量状态胶囊**：在「装齐了，一件不缺」下方显示 \`油箱 0.0/90L [空]\`、\`电瓶\`、\`机油\`、\`冷却液\`，空油/低电时标红告警。

### 2.3 第三人称防穿模弹簧臂 + 3P 极简仪表 + 驾驶舱快捷栏避让 (\`ModGame.ts:8611, 9094-9122\`)
- **弹簧臂碰撞回拉**：从车辆锚点向 \`chaseTarget\` 发射射线检测建筑 \`solids\` 与地形高度，取 \`hitDist - 0.35m\` 回拉相机并钳制 \`cam.y >= groundH + 0.45m\`，根治穿入车库屋顶。
- **3P 极简行车 HUD（仅 \`chase\` 视角自动显示）**：中下紧凑胶囊 \`[ 64 km/h | D3 ] · [ 引擎 | 手刹(P) | 车灯 ] · [ 细油量条 ]\`（宽 \`240px\`，\`.mc-frame\` 底衬）。
- **1P 驾驶舱快捷栏避让仪表盘**（解决 \`EV-016\` 快捷栏 1/2 压盖下仪表警示灯）：在 \`seated && viewMode === 'cockpit'\` 下，将 \`.mc-hot\` 移至左下角（或仅在切格/手持非空时浮现），彻底露出完整模拟表盘与警示灯。
- **右侧驾驶键位精简**（\`ModGame.ts:4467-4485\`）：11 行裸白文字压缩为 **5 行核心常驻**（带淡暗底衬），次要键折叠进 \`F1\`，且快捷栏提示动态读取 \`slots.length\`（如 \`1-2\` 而非虚标 \`1-8\`）。

---

## 三、车库工作台 (\`craftUi.ts\`) 与车载工作台 (\`nd_workbench\`) 全维度重设计

### 3.1 修复全部 16 处无效 CSS \`font: ... inherit\` 简写（\`ISS-025\` 根因直修）
- **根因**：\`craftUi.ts:37,46,63,65,70\` 与 \`menu.ts:116,148,164,190,233,242,261,271,286,302,308\` 均使用了非法的 \`font: 800 16px inherit;\` 复合简写，Chrome 整条丢弃导致按钮退化为 \`400 13.3px Arial\`、耗材退化为 \`700 11.7px\`。
- **修复规范**：全站替换为合法写法 \`font-weight: 800; font-size: 16px; font-family: inherit;\`（或直接引用根变量 \`var(--ui-font)\`），并在 \`ui_metrology.mjs\` 中把 \`actBtnRect.computedFontPx >= 15 && computedFontWeight >= 700\` 设为硬门禁。

### 3.2 新版工作台 UI 线框图（基准 \`1280×720\`，\`.mc-ui\` 逻辑坐标）

> **底层防叠压与 \`.mc-done\` 纠偏铁律**：\`workshop.open === true\` 时，\`ModGame.ts\` 同步隐藏 \`.mc-list\`、\`.mc-hot\`、\`.mc-keys\`、\`.mc-ic\`、\`.mc-marker\`；同时将 **\`.mc-bot / .mc-done\`**（[\`hudItems.ts:69,92\`](file:///D:/tlw-wt/food-garden-240fps/src/game/modcar/hudItems.ts#L69)，即 \`host.flash()\` 真正渲染的节点，而非 \`.mc-toast\`！）在工作台打开时自动居中至左侧 3D 视区（\`left: 26%\`, \`z-index: 12\`），永不被右侧面板腰斩！

\`\`\`text
+---------------------------------------------------------------------------------------------------+
|  (左侧 44% 保留纯净 3D 铁砧 & 敲打视区)             +--------------------------------------------+ |
|                                                    | 工作台  已掌握 15/39   [⚙废料 240] [◈元件 18] | |
|                                                    +--------------------------------------------+ |
|                                                    | [全部 39] [工具] [汽配] [房车家居] [垂钓]  [✓仅可做] | |
|         +-------------------------+                +--------------------+-----------------------+ |
|         |   3D 铁砧 + 锤击气泡区   |                | [🔍 搜索蓝图...]    |  [ 96×96 3D预览图 ]   | |
|         |   (.mc-done 居中于此)   |                +--------------------+  塑料清理铲  ★☆☆☆☆     | |
|         |   (零底层 HUD 串扰)     |                | ▶[44px] 塑料清理铲  |  分类：清理工具        | |
|         +-------------------------+                |   ⚙ 50 废料   ✓可做 |-----------------------| |
|                                                    |  [44px] 撬棍        |  塑料清理铲，刀口十厘米 | |
|                                                    |   ⚙ 40 废料   ✓可做 |  灰、泥壳、锈、漆都刮得 | |
|                                                    |  [44px] 油桶（空）   |  掉，就是慢，还会用坏。 | |
|                                                    |   ⚙ 60 废料   ✓可做 |-----------------------| |
|                                                    |  [44px] 干电池      |  刀口宽         10 cm | |
|                                                    |   ⚙20 · ◈2   ✓可做  |  回收可得       3 废料 | |
|                                                    |  [44px] 车顶行李架   |  敲打次数       2 下  | |
|                                                    |   ⚙ 70 废料   ✓可做 |-----------------------| |
|                                                    | (6px 暖暗金细滚动条) |  所需材料：            | |
|                                                    |                    |  ⚙ 废料  50 / 240 ✓  | |
|                                                    |                    | [   🔨 制作 (Enter)  ] |
|                                                    +--------------------+-----------------------+ |
|                                                    | [W][S] 选 · [A][D] 切分类 · [ESC]/[E] 离开  | |
|                                                    +--------------------------------------------+ |
+---------------------------------------------------------------------------------------------------+
\`\`\`

### 3.3 工作台、车载工作台与发电机改造验收规格表

| 改造项 | 实测现状 | 改造目标规格（720p 基准逻辑 px） | 对应文件 |
| :--- | :--- | :--- | :--- |
| **定位与底层互斥** | 叠压 5 个 HUD（\`70,082 px²\`） | 打开时隐藏 5 个底层 HUD，**重叠面积 = \`0 px²\`**；\`.mc-bot / .mc-done\` 移至 \`left: 26%; z-index: 12\` | \`craftUi.ts\`, \`hudItems.ts\`, \`ModGame.ts:8583\` |
| **分类标签页 & 筛选** | 0 分类，39 蓝图滚 **4.80 屏** | 启用 5 分类胶囊 + \`仅看可做\` 开关，单类 **≤ 1.8 屏** | \`craftUi.ts\` |
| **缩略图加载体验** | 打开 1.5s 仍有 **35/39 灰块** | 优先批渲染可视区 8 行缩略图（每帧 4 张）；未就绪行显示分类 SVG + 柔和骨架屏 | \`craftUi.ts\`, \`thumbs.ts\` |
| **字号与合法 CSS** | \`button.go\` 退化 \`400 13.3px Arial\`、\`.nm small\` \`11.7px\` | 修复全部 \`font:...inherit\` 简写；正文/耗材/键帽 **\`>= 13px\`**，\`button.go\` **\`800 16px\`**，顶栏显式写明 \`废料 / 元件\`，列表图标 \`44×44px\` | \`craftUi.ts\` |
| **退出与断电预览** | \`ESC\` 拒退且 \`.mc-done\` 被腰斩；断电拒开 | **\`ESC\` 与 \`E\` 均无缝关闭**（延时 1 帧避开浏览器指针锁竞态触发暂停菜单）；断电允许只读浏览全部蓝图，按钮提示 \`需要供电：启动门外发电机\` | \`workshop.ts:1278-1299\`, \`ModGame.ts\` |
| **发电机冷机拉绳 & 误关** | \`holdS=0.6s\` 首拉 35% 失败仅 1.5s 闪字易错过；运行后 \`holdS=undefined\` 单击误关 | (1) 冷机拉绳失败时用持久化带底衬提示「冷机没着，松手再拉一次（已预热）」并抖动拉绳；(2) 启动后停机改为 \`holdS = 0.45\` 短按防误关 | \`workshop.ts:633-644,793-810\` |
| **车载便携工作台统一** | \`nd_workbench\` 复用 \`CargoList\` 全标 \`0.0 kg\`、无库存、滚 ~9 屏 | \`nd-home/system.ts:727\` 直接复用新版 \`CraftUi\`（便携直出模式，隐藏铁砧敲打步骤，显示车电余量与库存），彻底废除 \`mass: 0\` 列表 hack | \`v3/nd-home/system.ts:727,993-1015\` |

---

## 四、全局 UI 系统性工程改造规范

### 4.1 统一全局 \`ModalManager\`（根治 \`ISS-005\`, \`ISS-010\`, \`ISS-018\`）
建立唯一真值栈 \`activeOverlay: 'none' | 'menu' | 'help' | 'assist' | 'workbench' | 'tab_equip' | 'tab_cargo' | 'tab_car' | 'dev'\`：
1. **严格互斥**：开启任意 Overlay 前自动关闭前一个（\`F2\` 与 \`Tab\` 永不同屏；打开 \`F1\` 自动退出 \`R\` 摆放模式并隐藏快捷栏与手持卡）。
2. **统一 \`ESC\` 语义**：无论是否锁指针，按 \`ESC\` 均遵循「有二级弹窗先关弹窗（含首屏 F1 按键表）→ 无弹窗则打开暂停菜单」，彻底根治真实玩家首屏按 \`ESC\` 无响应 (\`EV-021\`)。
3. **统一隐藏策略 & 顶栏锚点**：\`tabAt >= 0\`（含「这辆车」）与 \`benchWs.open\` 均隐藏世界 \`.mc-ic\` 与准星；TAB 三页共享同一固定顶栏与右上 \`×\`（消除 \`x=1224→719\` 跳变），\`F2\` 辅助开关支持鼠标直接点击切换并默认开启「装件属性对比（旧值→新值）」。

### 4.2 全分辨率 WCAG 对比度底衬 & 卡片永不裁切规范（根治 \`ISS-004\`, \`ISS-006\`, \`ISS-012\`, \`ISS-016\`）
1. **右上任务卡 (\`.mc-list\`)**：增加暗色圆角磨砂底衬 \`background: rgba(18,16,14,0.74); backdrop-filter: blur(4px); border: 1.5px solid rgba(239,230,211,0.35); border-radius: 12px; padding: 10px 14px;\`，正午对比度自 \`1.33:1\` 升至 **\`> 10:1\`**；任务环数字自 \`9.5px\` 升至 **\`11.5px\` 粗体**（环径 \`36px\`）。
2. **擦洗进度环标签 (\`.mc-scrub .nm\`) & 装备空位标签 (\`.mc-eq-lbl\`)**：\`.mc-scrub .nm\` 加深色胶囊底衬（\`1.80:1 → > 11:1\`）；\`.mc-eq-lbl\` 颜色由 \`rgba(235,240,248,0.44)\` 提亮至 \`rgba(235,240,248,0.74)\`（Alpha 合成对比度自 \`3.46:1\` 升至 **\`> 7.5:1\`**）。
3. **四边任务信标安全钳制 (\`ModGame.ts:9966-9976\`)**：改用动态安全边距 \`padX = 96\`、\`padTop = 92\`、\`padBottom = 24\`；当右侧 \`.mc-ic\` 可见时右缘信标自动避让；穿墙态 \`.mc-marker.dim\` 降透至 \`0.55\` 并加虚线框/「墙外」角标。
4. **长物品/车辆属性卡全分辨率永不裁切 (\`hudItems.ts:399-406\`, \`cards.ts\`)**：
   - 将告警区（\`油箱是空的\`、\`已损坏\`、\`缺件\`）与关键底栏（\`适配车型\`、\`重量\`）改为 **sticky 置顶/置底区**，永不参与 \`.cut\` 裁切；中间参数/柱图区超限时自动压缩行距或启用内部细滚动条，保证 **720p/1080p/1440p 关键信息 100% 可见**；
   - \`cards.ts:60\` 与 \`craftUi.ts:207\` 属性行统一改为 **中文左标右值**（\`grid-template-columns: 1fr auto\`），\`itemInfo.ts:301\` 当 \`group === CAT_LABEL[cat].zh\` 时去重（\`车轮 · 车轮 → 车轮\`）。

### 4.3 跨分辨率排版、费茨热区与瞬态性能优化（根治 \`ISS-011\`, \`ISS-015\`, \`ISS-017\`, \`ISS-020\`, \`ISS-021\`, \`ISS-023\`, \`ISS-024\`）
- **消灭 \`.mc-ui\` 内混用 \`vw\`/\`vh\`**：将 \`equipUi.ts:113-115\` 与 \`hudItems.ts:69,75\` 全部改为逻辑容器 \`%\` / \`px\`。
- **720p 费茨最小热区 \`>= 36px\` & 视觉统一**：设置页帧率丸/开关/重置钮（\`menu.ts:189,226\`）升至 \`34~36px\` 高，重置钮默认透明度 \`0.22→0.55\`；捏脸右下按钮放宽内边距避免 \`下一步 →\` 箭头裁切；全站长列表替换 6px 暖暗金自定义滚动条；装备页补齐左下「当前保暖与体感温度卡」+ 底部操作提示行并统一暖色描边玻璃风。
- **瞬态性能 3 项收口**：
  1. \`toTitle()\`（\`ModGame.ts:3714-3742\`）改为**原地清理会话状态 + 重开标题舞台**（免 \`location.replace()\` 整页刷新），把 \`10.28s / 752MB\` 降至 \`< 1.5s\`；
  2. 为窗口 \`resize\` 渲染目标重建增加 \`120ms\` 防抖，消除拖拽缩放 \`116.7~124.9ms\` 阻塞；
  3. 清理 16 条 HLSL 着色器警告（初始化 \`f_crownTone__sRtPal_0\` / \`f_garageSun\` / \`f_picture\` 并用 \`textureGrad\` 替代变长循环梯度采样），裁剪车库左窗台室外穿模草，并懒加载或移除已下线 \`bookUi.ts\` / \`journalUi.ts\` 死 DOM。

---

## 五、分波次 \`/ultracode\` 落地排期与自动化验收门禁

| 波次 | 主题与包含缺陷 | 涉及源码文件（尽量互不冲突） | 自动化验收门禁（直接复跑 HPMA 校验） |
| :--- | :--- | :--- | :--- |
| **Wave 1**<br>*(P0 止血 + CSS 简写修复 + Quick Wins)* | \`ISS-001\`, \`ISS-004\`, \`ISS-012\`, \`ISS-013\`, \`ISS-014\`, \`ISS-016\`, \`ISS-018\`, \`ISS-025\` | \`ModGame.ts\` (standUp/driveToast/marker), \`carPage.ts\`, \`ui.ts\`, \`scrubHud.ts\`, \`equipUi.ts\` (lbl alpha), \`player.ts\`, \`itemInfo.ts\`, \`cargoList.ts\`, \`assists.ts\`, \`craftUi.ts\` & \`menu.ts\` (\`font:...inherit\`) | 1. 复现 \`EV-017\`：3P 长按 \`Q\` 0.5s 自动开门下车；空油/拉手刹按 \`I\` 或踩 \`W\` 明确告警；<br>2. 复跑 \`ui_metrology.mjs\`：\`quest_h4_day\` / \`scrub_name\` / \`equip_empty_lbl\` WCAG **≥ 7.0:1**；\`button.go\` 计算字号 **16px / 800**；信标 \`clippedCount === 0\`；<br>3. 室外无法隔墙选中室内大门按钮。 |
| **Wave 2**<br>*(车库 + 车载工作台彻底重构)* | \`ISS-002\`, \`ISS-003\`, \`ISS-019\`, \`ISS-022\` | \`craftUi.ts\`, \`workshop.ts\`, \`hudItems.ts\` (\`.mc-bot/.mc-done\` 避让), \`thumbs.ts\`, \`v3/nd-home/system.ts\` | 复跑 \`ui_metrology.mjs\` 工作台 1/15/39 + 车载工作台压测：<br>1. 车库工作台 \`overlapCount === 0\`；分类 Tab \`true\`，单类 **≤ 1.8 屏**；<br>2. 打开 0.5s 后 \`unloadedPlaceholders === 0\`；\`ESC\` 正常关闭且 \`.mc-done\` 不被遮挡；<br>3. \`09d_van_bench_portable\` 复用新版 \`CraftUi\`，无 \`0.0 kg\` 假数据。 |
| **Wave 3**<br>*(全局 Modal + 全分辨率卡片 + 驾驶 HUD)* | \`ISS-005\`, \`ISS-006\`, \`ISS-007\`, \`ISS-008\`, \`ISS-009\`, \`ISS-010\` (F1 ESC), \`ISS-015\`, \`ISS-017\`, \`ISS-024\` | \`ModGame.ts\` (ModalManager/chaseCam/driveKeys/hotbarSeat), \`hudItems.ts\`, \`cards.ts\`, \`equipUi.ts\`, \`menu.ts\` | 1. \`F2+Tab\`、\`R+F1\`、\`600p F1\`、TAB「车辆」实现 **0 叠压**；首屏 F1 按 \`ESC\` 生效；<br>2. **720p / 1080p / 1440p** 三档下 \`06a\`（鲸鱼）与 \`08a\`（钢圈）\`clippedCount === 0\`；<br>3. 车库旁 \`V\` 不穿屋顶，公路 3P 显示极简仪表，1P 快捷栏不遮挡仪表；<br>4. 720p 菜单/捏脸/设置/键位 \`<36px\` 热区下降 >85%，\`下一步 →\` 不裁切。 |
| **Wave 4**<br>*(瞬态性能与工程卫生)* | \`ISS-010\` (HLSL警告), \`ISS-011\`, \`ISS-020\`, \`ISS-021\`, \`ISS-023\` | \`ModGame.ts\` (\`toTitle\` 无重载重置 + resize 防抖), shader chunks (\`X3595\`/\`X4000\`), \`garageOutdoors.ts\`, \`bookUi.ts\`, \`journalUi.ts\`, \`menu.ts\` | 1. 复跑 \`ep_004\` 回主界面：耗时 **\`< 1.5s\`**、堆增量 \`< 50MB\`；<br>2. 启动日志 \`webglWarningCount === 0\`（清零 16 条 HLSL 警告）；<br>3. \`1280×720 → 1024×600\` 缩放单帧 \`< 50ms\`；移除死 DOM 注入与窗台穿模草。 |
`;

fs.writeFileSync(path.join(REPORT_DIR, 'qa_comprehensive_report.md'), comprehensiveReport, 'utf8');
fs.writeFileSync(path.join(REPORT_DIR, 'qa_optimization_roadmap.md'), roadmapReport, 'utf8');
console.log('Generated qa_comprehensive_report.md:', Buffer.byteLength(comprehensiveReport, 'utf8'), 'bytes');
console.log('Generated qa_optimization_roadmap.md:', Buffer.byteLength(roadmapReport, 'utf8'), 'bytes');
