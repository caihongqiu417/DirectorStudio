# 星织并行研发核对

第一轮起点为 2026 年 12 月 13 日 01:31。第二轮核对了主线与全部 18 条子线，时间均为北京时间。先列修后结果，后文保留第一轮基线。两轮都未重录画面或重新评判听感。

## 工作台独立复验 · 03:06 构建

[组合验收线的记录与命令](../../SkillStudio/contrib/scenarios/DRAWING.md)确认，主工作台画大圈后第 32 帧有两人离地，直接重画小圈后同帧只有一人离地。再说“蓄力太久了”，等待从 0.78 秒降至 0.55 秒，小圈半径仍为 0.553 米。另一招的参数未变。撤销、重做、保存、建空工程和从磁盘重开均通过。[重开的可编辑工程](C:/Users/26349/Documents/SkillStudioDev/contrib/scenarios/public-build/0306-QzrqWd/field.skillproject)

该轮由旧文件内嵌的标准工程起步，再在工作台重画。直接打开旧 `.gesture.json` 仍报错。运行时没有请求模型。本轮没有验收任意凹形区域、剑尖编辑或同一帧两次接触的预览与录像声音。

## 视听独立复验

[验收线复跑原始量表](../../SkillStudio/contrib/avcheck/RESULT.md)及[逐项结果](C:/Users/26349/Documents/SkillStudioDev/contrib/avcheck/quality/cross/2026-12-12T19-01-33-794Z/players.json)确认 32 项机器检查从 28 项失败降到 0。口语调音从 2/10 提高到 10/10，指定保护声部的采样逐项相同。配乐从 17/18 组两版整轨相同降至 0/18，4 条续改都通过。此次复核的范围是 SDK，玩家听感和工作台里的完整声画仍需独立验收。

## 第二轮复核 · 02:19

**可复用的部分已经能单独复跑。** 同一笔输入能驱动两种不同编辑，技能工程可以保存后继续画，配乐和混音也各有跨模块实测。完整工作台还需验证这些结果能否一起保留。

| 时间与证据 | 修前观察 | 修后或本轮复测结果 |
| --- | --- | --- |
| 01:41 [视听基线](../../SkillStudio/contrib/avcheck/cross-baseline.json) → 01:47 [配乐](../../SkillStudio/contrib/music/RESULT.md) | 换风格、情绪或用途后，17/18 组整轨相同，4 条续改失败 3 条 | 02:12 逐项比对原始输入和[修后记录](C:/Users/26349/Documents/SkillStudioDev/contrib/music/cross/after/players.json)，种子 18473、16 kHz 均一致。整轨相同降至 **0/18**，续改失败降至 **0/4**。真人能否听出目标风格仍待盲听 |
| 01:44 [视听编辑](../../SkillStudio/contrib/avcheck/QUALITY.md) 与 01:53 [音效基线](C:/Users/26349/Documents/SkillStudioDev/contrib/soundfx/cross/before/players.json) | 原音效接口 2/10 同时改对声音并保护其他声部 | 视听页按钮 20/20、选区外保护 100/100，独立模型口语音效 14/18、配乐 5/8。三组题不同。音效解析与尾音已改，初测十句方向正确，重复缩尾和声部保护仍需按原量表核对 |
| 02:02 [同窗对照](C:/Users/26349/Documents/SkillStudioDev/contrib/mixlab/cross.json) | [旧工作台](../../SkillStudio/app/audio.ts) 同一帧仅排 1.001 秒，拆窗才有 1.025 秒 | [混音适配](../../SkillStudio/contrib/mixlab/events.ts) 收到第 48048、49200 个采样点。同发同刻的次级接触没有重复响，只有次级接触时仍保留一声。主入口需统一预览、导出与拖动时的规则 |
| 02:08 [手势第 12 帧](../../SkillStudio/contrib/gesture/frame12.ink.json) | 笔刷保存局部轮廓，意图工具修改整体尺寸 | 独立重跑同一份输入，轮廓误差约 1.08 × 10⁻¹⁵ 米，意图仅改倍率 1 → 1.37。半径 2.1 米、转速 3.5 弧度/秒和时窗保持原值。一次修改只能应用一次尺寸变化 |
| 02:09 [技能画面编辑](../../SkillStudio/tests/drawing.test.ts) 与 [Score](../../SkillStudio/contrib/score/regression.test.ts)，02:12 [意图](../../SkillStudio/contrib/intent/drawing.test.ts) | 最初只有分开的预览与追改函数 | 本次重跑画面编辑 **6/6**，包括缩圈后目标从 2、3 号变为仅 2 号、换位、重开继续画。Score 中断、脚底进出、蓄满取人 **3/3**。意图的边界、歧义、失效帧、选区和锁定断言通过 |
| 02:19 主线[连招工程](../../SkillStudio/examples/02-linked.skillproject) | 单用起势与收势相加会漏算连发保持时间 | 主线用 `actionDuration`、`buildSequence` 和 WASM 测得首招占用 2 秒。平地相距 3 米时 1.2701 秒首次接触并触发被动，相距 16 米时落空且无被动。坡地与对白的结果以桥接测试为准 |

### 主入口验收要复用的作品

- [三线混合作品](../../SkillStudio/contrib/scenarios/three-lines.gesture.json) 在[组合复测](../../SkillStudio/contrib/scenarios/DRAWING.md)中出现回读分歧。意图页把转速从 1.5 调到 2 圈/秒、可见倍率调到 1.42，半径保留 2.8 米。回到手势页第 18 帧，画面仍与改前相同。需用新主入口复验同一节点的轮廓、倍率、撤销与保存，避免两份数据各自生效。
- [真人草图复测](../../SkillStudio/contrib/intent/RESULT.md) 已验证整页选区和后续修改。224 张留出样本中识别出 10/32 张剑、30/32 张圈，160 张干扰图误触发 1 张。另一个实测足点在手绘轮廓内，却超出拟合圆加角色半径。用该边缘点、同队和免疫角色复核 [Score 轮廓](../../SkillStudio/contrib/score/world.ts) 与实际技能目标。
- 02:15 本机 `dist/main.js` 的 SHA-256 仍以 `fe2834694dff` 开头，与组合报告所测构建一致。[SDK](../../SkillStudio/sdk/index.ts) 已导出 `drawChange`，已有[画布组件](../../SkillStudio/app/sketch.tsx)，[桥接层](../index.mjs) 已支持传入 `actionDuration`。旧入口的失败只适用于当时构建，更新构建后需从空工程完成两轮追改、保存、重开和同帧复看。

以下命令在 `SkillStudio` 下运行，不启动服务、模型或浏览器。声音部分只读核对已有输入与结果文件。

```powershell
node --import tsx contrib/gesture/cross-replay.mjs
node --import tsx --test tests/drawing.test.ts
node --import tsx --test --test-name-pattern="蓄力时显示范围|中断只关闭|移动范围按脚底" contrib/score/regression.test.ts
node --import tsx contrib/intent/drawing.test.ts
```

## 第一轮基线 · 01:31

1. **连续追改共用一次预览。** [主画面](../../SkillStudio/app/blueprint.tsx) 已调用意图规划器。核对时仍未见主入口将 [追改函数](../../SkillStudio/sdk/followup.ts)、手势和笔刷串起来。完整工作台实测空工程画圈没有候选，蓄力生成普通晶翼，旋转草图未建招。由工作台维护选中节点、作品帧、会话版本和采用操作。手势提供坐标，笔刷保留轮廓，意图规划器返回一次修改。分别验证缩圈后刚被划到圈外的演员不再受影响，改道具大小后转速和作用范围不变，保存重开再改一次。
2. **同一作品使用同一套判定。** [编排样例](../../SkillStudio/contrib/score/sample/charge.score.json) 的 `include: "others"` 包含同队，[技能图](../../SkillStudio/sdk/kit.ts) 与 [位移](../../SkillStudio/sdk/movement.ts) 排除同队和免疫。笔刷按多边形，意图工具按圆形半径。显式区分目标规则与几何类型，用同队、免疫、边缘及蓄力期间进出范围的演员逐一比较实际编号。显示和命中都应读取同一份范围数据。
3. **共用动作时长和声音事件。** [技能 SDK](../../SkillStudio/sdk/document.ts) 的 `actionDuration` 包含连发保持或外部动画裁切、变速。桥接排镜和时长校验应共用它。另见 [工作台声音](../../SkillStudio/app/audio.ts) 的 `contacts.find`，同一窗口两个主接触只触发首声。预览、导出应共用实际事件和去重规则，避免逐帧音源与整轨重复播放。

## 子线证据

| 子线 | 已有证据 | 集成或验收缺口 |
| --- | --- | --- |
| [意图规划](../../SkillStudio/contrib/intent/drawing.ts) | 主蓝图已用 `plan`。独立画面编辑能改半径和旋转阶段尺寸 | 核对实际入口，避免与 `followup` 各建一张技能图。顶层 `spin` 用圈每秒，`form.spin` 用弧度每秒 |
| [画面手势](../../SkillStudio/contrib/gesture/RESULT.md) | 独立页验证点选、拖动、撤销、重开 | 复核提前接触时实际范围中心、主视口圈选和撤销 |
| [三维笔刷](../../SkillStudio/contrib/brush/RESULT.md) | 两种轮廓、三档质量各十次乱序采样。另有[重画页](../../SkillStudio/contrib/brush/draw.ts) | 完整配方另存，需验证工程重开后轮廓仍可改 |
| [组件检索](../../SkillStudio/contrib/catalog/RESULT.md) | 27 项检索与接口测试通过 | 索引能找到控件，尚需在主界面完成同一操作 |
| [组合回归](../../SkillStudio/contrib/scenarios/RESULT.md) | 旧报告三项失败在当前定向复测中已消除 | 完整入口仍需复验连续追改和中途打断后的分支清理 |
| [机制覆盖](../../SkillStudio/contrib/coverage/RESULT.md) | 26 项测试，532 个技能栏的分类资料 | 9 项缺资料，211 栏未匹配。机制统计不能代表整招通过率 |
| [角色原型](../../SkillStudio/contrib/motionlab/RESULT.md) | 两套独立角色、双腿 IK、四段可重开工程 | 分段关节、指节控制有限。跟主骨架共用演员接口 |
| [动作与持物](../../SkillStudio/contrib/performance/RESULT.md) | 主骨架已接 `enhancedMotion`，20 项回归通过 | 持物沿用掌心挂点。复测分段尺寸、手部接触与换手 |
| [位移](../../SkillStudio/contrib/movement/RESULT.md) | 主 SDK 已用 `sampleTravel`。折返第 36 帧到位，第 63 帧返回 | 冲刺前承重、骨骼接管和真实地面碰撞需联看 |
| [事件图](../../SkillStudio/contrib/score/README.md) | SDK 子入口可用。蓄力样例在第 24 帧按当前位置取目标 | 与主图共用一次目标选择，避免重复触发和不同步 |
| [场景光照](../../SkillStudio/contrib/stageart/index.ts) | 主视口已接庭院场景，有换位和落空工程 | 在同机位与多层特效一起复核角色轮廓和曝光 |
| [多层演出](../../SkillStudio/contrib/fxlab/README.md) | 主视口已接 `ArtLayers`。初测第 33 帧地纹亮区大于第 24 帧命中 | 降亮度后待同机位复拍，与特效 SDK 分清生成与绘制职责 |
| [特效 SDK](../../SkillStudio/contrib/effectkit/README.md) | 独立子入口输出绘制命令，已处理选区和挂点冲突 | 完整图层另存。光片尺寸与演员持物尺寸分开编辑 |
| [配乐](../../SkillStudio/contrib/music/RESULT.md) | 两首可重开乐谱，九组独立测试通过 | 模型提案用模拟输入。独立对照中 18 组有 17 组整轨相同，需复核风格区分 |
| [音效](../../SkillStudio/contrib/soundfx/RESULT.md) | 八种材质、十种事件，八组独立测试通过 | 详细配方另存，单独打开工程仍使用旧声音 |
| [自动混音](../../SkillStudio/contrib/mixlab/RESULT.md) | 从实际序列提取事件，已导出双声道命中和落空样例 | 主预览与影片导出待统一排程、声道及拖动后停止旧声源 |
| [声音交互调研](../../SkillStudio/contrib/listen/RESULT.md) | 七项参考修改通过，换位落空无确认音。发现同窗漏声 | 参考修改覆盖数与玩家听辨分开记录 |
| [视听契约](../../SkillStudio/contrib/avcheck/RESULT.md) | 检出 21 项注入故障。首轮四模块接口 51/62 通过，口语局部调音 2/10 | 按钮控制复测 20/20。语言跟随和发布包内配方重开仍需独立复测 |

## 定向复现

在 `SkillStudio` 目录使用现有依赖和 WASM，执行以下两条命令。

```powershell
node --import tsx --test tests/followup.test.ts
node --import tsx contrib/scenarios/repro.ts
```

追改 4/4 通过，包括连续修改、换位、撤销与重开。组合复现以 30 fps 的第 60 帧为准。`thaw` 的目标已到 4 米，第二次脉冲落空。`windup` 的目标停在 2 米，命中编号 7 并进入命中分支。`gap` 回拖时没有被未来动作阻止。以上结果只覆盖 SDK。
