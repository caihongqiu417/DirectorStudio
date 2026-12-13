# 导演片场 SDK 能力与验收索引

从这 55 项工作中选择接口、定位源码或复现测试。需要先跑通一份离线样例时，安装统一包，执行 `node node_modules/@director-studio/sdk/examples/rehearsal.mjs`。它在内存中创建和重开四份工程，比较近处命中、远处落空及物理倒带结果。需要操作画面时，从[套件入口](README.md)打开工作台。

## 先分清交付位置

| 标记 | 可使用的内容 |
| --- | --- |
| 工作台 | 套件内可操作的编辑、预览或回放。部分例子需要先载入作品。 |
| SDK | npm 包内的函数或数据类型。表内子路径省略 `@director-studio/sdk/`，例如 `map/minisets` 可通过 `import * as sets from '@director-studio/sdk/map/minisets'` 使用。 |
| 工具 | 独立页面、制作脚本或宿主适配器。运行环境和所需资产见对应源码。 |
| 实验 | 可复现的研究或特定作品制作流程。可单独导入的部分会明确列出。 |
| 验收 | 测试、审片、测量或对照资料。列出复核入口，不代表全部环境和外部服务都已验过。 |

[SDK 接入与限制](sdk/README.md) 说明如何构建、安装和注入依赖。[构建脚本](sdk/build.mjs) 生成包内的 `ENTRIES.md` 和 `package.json` 导出表。Node 根入口提供 `map`、`npc`、`physics`、`skill`、`bridge`。浏览器可单独加载 `project` 或 `play-runtime.js`，后者需能读取 `runtime.wasm`。

源码列和验收列中的文件名相对于各节注明的目录。表内链接指向仓库中的文件或目录。测试草案、审片报告及示例的结论适用于给定输入。遇到脚本要求提供模型、录制数据或输出目录时，请按对应 README 配置。

## 地图

源码根目录为 [MapStudio](../MapStudio/)。工作台打开 `.zaojing` 工程。调整地形、路网或对象前，先检查候选差异再确认。浏览器渲染依赖 Three.js 和配套资源。

| 序号 | 工作与交付位置 | 源码及可调用入口 | 建议复核 |
| --- | --- | --- | --- |
| 01 | 通用地图设计 · 接入文档 | [设计与接入](../MapStudio/docs/设计与接入.md) 与 [SDK 示例](../MapStudio/docs/SDK接入示例.md)。约定工程、提案、坐标和宿主责任 | 对照 `tests/sdk.test.ts`、`tests/exchange.test.ts` 检查编译和交换。 |
| 02 | 场景编辑和成组布置 · 工作台、SDK | [sdk](../MapStudio/sdk/)、[app/sets](../MapStudio/app/sets/)。`map` 的 `Session`、`compile` 与 `map/app/files` | 打开[山路来信](showcase/mountain.zaojing)，移动桌子，检查承托物的跟随和撤销。参见 `tests/arrange.test.ts`。 |
| 03 | 街道、门前空间与可玩性 · SDK | [sdk/playability](../MapStudio/sdk/playability/)、`sdk/streets.ts`。`map/playability` 的 `evaluatePlaySpace`、`suggestRepair` | `tests/playability/matrix.test.ts`、`tests/street-cuts.test.ts`、`tests/street-root.test.ts` 分别复核规则矩阵和街道切分。 |
| 04 | 指代、追改和含糊指令 · SDK、工具 | [sdk/conversation](../MapStudio/sdk/conversation/)。`map/conversation` 的 `proposeTurn` 接收宿主提供的推理函数和取消信号 | `tests/conversation/turn.test.ts`、`tests/conversation/opening.test.ts`。真实模型输出需另配服务。 |
| 05 | 地形与道路联动 · SDK | [sdk/landform](../MapStudio/sdk/landform/)。`map/landform` 可提议路线、编译地貌并调用 `verifyPassage` | `tests/landform/routes.test.ts`、`tests/landform/traverses.test.ts` 对照山路、桥面及通行。 |
| 06 | 组合造型与拆件 · SDK、工具 | [sdk/assembly](../MapStudio/sdk/assembly/)、`sdk/assembly-query.ts`。`map/assembly` 提供结构查询，`map/renderer/assembly` 需要 DOM | `tests/assembly/physics.test.ts` 与 `tests/assembly/roundtrip.mjs` 检查碰撞和公共工作台重存后的子件身份。 |
| 07 | 小景作品卡 · 工作台、SDK、工具 | [sdk/minisets](../MapStudio/sdk/minisets/) 对应 `map/minisets`。独立[小景工坊](../MapStudio/experiments/minisets/)的 `map/experiments/minisets/sdk` 使用更严格的导入规则 | `tests/minisets.test.ts`、`experiments/minisets/sdk.test.ts`。跨工程试放、转向，再拆开其中一组。 |
| 08 | 画线搭建、屋顶与楼梯 · 实验、SDK | [experiments/sketch-blocks](../MapStudio/experiments/sketch-blocks/)。`map/experiments/sketch-blocks` 导出几何构造和通行检查 | `verify.ts`、`roundtrip.ts`、`stair-walk.ts` 位于该实验目录。用专用页面检查续搭和楼层。 |
| 09 | 局部上色与擦除 · 实验、SDK | [experiments/surface-play](../MapStudio/experiments/surface-play/)。`map/experiments/surface-play` 包含图层、接收面、笔刷和发布逻辑 | 在实验目录运行 `layers.test.ts`，再用 `smoke.mjs` 检查换面和重开。画布操作需要浏览器。 |
| 10 | 海湾小屋与茶桌 · 工作台作品、实验 | [experiments/bay-home](../MapStudio/experiments/bay-home/)，`map/experiments/bay-home/edit` | [听潮湾](gallery/bay.zaojing)可逐件移动。`experiments/bay-home/verify.mjs` 用于专用场景检查。 |
| 11 | 山径、驿站与植被 · 工作台作品、实验 | [experiments/ridge-village](../MapStudio/experiments/ridge-village/)，`map/experiments/ridge-village` | 从[雁回岭](gallery/ridge.zaojing)检查山路和远近机位。实验目录有 `verify.ts`、`measure.mjs`。 |
| 12 | 河谷多路线与路口 · 工作台作品、实验 | [experiments/lane-valley](../MapStudio/experiments/lane-valley/)，`map/experiments/lane-valley/plan`、`map/experiments/lane-valley/measure` | 在[鸣金渡](gallery/lane.zaojing)试走三条路，使用实验目录的 `audit.mjs` 检查路线指标。 |
| 13 | 矿场运输和站点 · 工作台作品、实验 | [experiments/works-loop](../MapStudio/experiments/works-loop/)，`map/experiments/works-loop` 提供站点、流程和步行检查 | [岚沟矿场](gallery/factory.zaojing)保留导航和运输附件。实验目录的 `walking.test.ts`、`reopen.test.ts` 检查可达和重开。 |
| 14 | 方格与六角格 · 工作台作品、实验 | [experiments/frontier-grid](../MapStudio/experiments/frontier-grid/)，`map/experiments/frontier-grid` 提供格网、规则、配方和槽位映射 | 比较[方格](gallery/square.zaojing)与[六角格](gallery/hex.zaojing)。实验目录的 `verify.ts`、`cross-runtime.ts` 检查重建一致性。 |
| 15 | 光照图层与天空量测 · SDK、工具 | [renderer/lookdev](../MapStudio/renderer/lookdev/)，`map/lookdev` 与 `map/lookdev/sky` | `tests/lookdev/render.test.ts`、`tests/lookdev/scenes.test.ts`。同一机位开关图层再比较。 |
| 16 | 局部灯光与安装面 · SDK、工具 | [renderer/lookdev/local-light](../MapStudio/renderer/lookdev/local-light/)，`map/lookdev/local-light/solver` 提议参数，`map/lookdev/local-light/spatial` 依赖 DOM | [局部光复核](../MapStudio/tests/lookdev/local-light/)的 `solver.test.ts`、`planner.test.ts` 检查目标面和受保护区域。 |
| 17 | 建筑部件和纹理制作 · 工具 | [tools/packs](../MapStudio/tools/packs/)、`app/packs`、`data/packs`。制作脚本需要单独运行，纹理生成另需 Python | [交接记录](../MapStudio/tools/packs/HANDOFF.md)、`tests/packs/pack.test.ts`、`tests/packs/door-cross.ts`。检查门洞、摆放和通行。 |
| 18 | 独立试玩与盲测 · 验收 | [试玩协议](../MapStudio/docs/playtest/protocol.md)、[问题交接](../MapStudio/docs/playtest/HANDOFF.md) | `tests/playtest/audit.test.mjs` 检查记录，`tests/playtest/cross-replay.mjs` 用于跨场景回放。样本不可外推为留存率。 |
| 19 | 时序视频预览初试 · 实验 | [neural/stream](../MapStudio/neural/stream/) 的 `train.py`、`worker.py`、`preview.mjs`。需准备训练或推理数据、Python 环境和模型 | `evaluate.py` 与 `playback.mjs` 比较材质稿、白模和回看误差。地形贴步与物理镜头另见下文。 |
| 20 | 近景恢复与回看 · 离线实验 | [neural/detail](../MapStudio/neural/detail/) 用 CPU 执行，包含训练、几何提取、消融及评分脚本 | 用 `ablation.py`、`checks.py` 和 `score.py` 复核同段前后帧。需提供相应视口数据。 |
| 21 | 时序预览加速 · 实验 | [neural/fast](../MapStudio/neural/fast/) 的 `fuse.cpp`、`pipe.py`、`service.py`。需原生编译工具、Python 和匹配的模型参数 | `bench.mjs`、`verify.py` 分别检查响应与结果。特定模型和机位的吞吐量不代表主工作台帧率。 |
| 22 | 几何重投影 · SDK、实验 | [neural/reprojection](../MapStudio/neural/reprojection/)，`map/neural/reprojection/history` 的 `createHistory` 维护预览历史 | `history.test.ts` 和 `verify.py` 检查遮挡再显露及编辑后失配。融合只影响预览像素。 |

[作品架说明](gallery/README.md) 列出六份地图及其附件。地图工作台可编辑普通节点并保留扩展数据。重算格网配方或修改矿场运输网络需回到对应实验工具。神经模型的训练、推理服务和模型参数不随 npm 包交付。

## 技能

源码根目录为 [SkillStudio](../SkillStudio/)。`skill` 提供可编辑工程和内核接口。`contrib` 的入口可独立导入，图形界面、试听页、测试数据和录制工具各自运行。把 `.skillproject` 传给 `projectSchema.parse` 校验后再加载技能。浏览器或 Node 可用 `loadSkillRuntime()` 获取采样内核。

| 序号 | 工作与交付位置 | 源码及可调用入口 | 建议复核 |
| --- | --- | --- | --- |
| 23 | 技能蓝图、槽位与步法 · 工作台、SDK | [sdk](../SkillStudio/sdk/) 中的 `board.ts`、`graph.ts`、`steps.ts`、`performance.ts`。`skill` 的 `buildSequence` 与 `planSteps` | `tests/board.test.ts`、`tests/graph.test.ts`、`tests/free-steps.test.ts`。对照[命中](showcase/impact.skillproject)与[换位落空](showcase/miss.skillproject)。 |
| 24 | 表演与近身衔接 · SDK、验收 | [contrib/performance](../SkillStudio/contrib/performance/) 对应 `skill/performance`，`skill/sdk/performance` 提供动作时序 | `tests/performance.test.ts` 和 `tests/melee-motion.test.ts`。实装角色检查需配套模型和动作。 |
| 25 | 双人动作与受击反应 · 实验、SDK | [contrib/motionlab](../SkillStudio/contrib/motionlab/) 对应 `skill/motionlab`。受击函数单独见源码 [motion/response.ts](../SkillStudio/motion/response.ts) | `contrib/motionlab/test.ts`、`tests/response.test.ts`。录制动作对照另需浏览器与 FFmpeg。 |
| 26 | 位移、穿越与转身 · SDK | [contrib/movement](../SkillStudio/contrib/movement/)、[contrib/traverse](../SkillStudio/contrib/traverse/)。`skill/movement`、`skill/traverse`、`skill/facing` | `tests/movement.test.ts`、`contrib/traverse/traverse.test.ts`、`contrib/facing/facing.test.ts` 检查穿过、停距和回位。 |
| 27 | 按帧编排与输入队列 · SDK | [contrib/score](../SkillStudio/contrib/score/) 的 `skill/score` 负责可寻帧编排。`skill/inputqueue` 对应 [输入队列](../SkillStudio/contrib/inputqueue/) | `contrib/score/regression.test.ts`、`contrib/inputqueue/inputqueue.test.ts`。核对连招窗口、冷却和延迟。 |
| 28 | 中文追改与槽位意图 · SDK、工具 | [contrib/intent](../SkillStudio/contrib/intent/)、[contrib/slotintent](../SkillStudio/contrib/slotintent/)。`skill/intent` 的 `plan` 返回候选，`skill/slotintent` 解析槽位 | `contrib/intent/cross.test.ts`、`contrib/slotintent/sdk.test.ts`。外部规划器由宿主注入。 |
| 29 | 技能积木检索 · SDK | [contrib/catalog](../SkillStudio/contrib/catalog/)，`skill/catalog` 的 `createCatalog`、`findNodes` | `contrib/catalog/catalog.test.ts`、`contrib/catalog/sdk.test.ts`。检查查询上下文和目录编号。 |
| 30 | 画面手势与落点 · SDK、工具 | [contrib/gesture](../SkillStudio/contrib/gesture/)，`skill/gesture`、`skill/gesture/ink-author`、`skill/gesture/ink-playback` | `contrib/gesture/coordinate.test.ts` 核对投影。`serve.mjs` 启动该目录的独立演示。 |
| 31 | 笔刷轮廓与三维线 · SDK、工具 | [contrib/brush](../SkillStudio/contrib/brush/)，`skill/brush` 和 `skill/brush/contours` | `contrib/brush/contours.test.ts`、`contrib/brush/brush.test.ts`。复核重画边界与影响范围。 |
| 32 | 特效绘制试验 · 实验、SDK | [contrib/fxlab](../SkillStudio/contrib/fxlab/)，`skill/fxlab` 的 `ArtLayers` | `contrib/fxlab/fxlab.test.ts`。独立预览服务见 `contrib/fxlab/studio.mjs`，实际绘制需 WebGL。 |
| 33 | 独立特效文档 · SDK | [contrib/effectkit](../SkillStudio/contrib/effectkit/)，`skill/effectkit` 负责修改、编译与按帧采样。`skill/effectkit/display` 另接 Three.js | `contrib/effectkit/effectkit.test.ts`、`contrib/effectkit/validation.test.ts`。比较绘制命令与宿主画面。 |
| 34 | 练习场布景 · SDK、工具 | [contrib/stageart](../SkillStudio/contrib/stageart/)，`skill/stageart` 的 `createStage(scene)` 生成练习场 | `contrib/stageart/stage.test.ts`。宿主负责 Three.js 场景、光照和画面更新。 |
| 35 | 配乐与音频编排 · SDK | [contrib/music](../SkillStudio/contrib/music/)、`app/soundtrack.ts`。`skill/music` 从描述生成乐谱和 PCM，`skill/app/soundtrack` 组合音轨 | `contrib/music/music.test.ts`、`contrib/music/timeline.test.ts`。核对节拍、采样率与作品时长。 |
| 36 | 单事件音效 · SDK | [contrib/soundfx](../SkillStudio/contrib/soundfx/)，`skill/soundfx` 的 `designSfx`、`renderSfx`，另有 `skill/app/impactSound` | `contrib/soundfx/soundfx.test.ts`、`tests/impactSound.test.ts`。分别检查起势、出手和接触时刻。 |
| 37 | 分轨混音与 WAV · SDK、工具 | [contrib/mixlab](../SkillStudio/contrib/mixlab/)，`skill/mixlab` 的 `eventsFromSequence`、`mixTimeline`、`wav` | `contrib/mixlab/mixlab.test.ts`。保留音乐和音效分轨，检查总线峰值和事件对齐。 |
| 38 | 技能组合回归 · 验收 | [contrib/scenarios](../SkillStudio/contrib/scenarios/)，`skill/scenarios` 的 `runScenarios` 接收 WASM 字节 | `contrib/scenarios/test.ts`。按用例编号重跑，比较状态、接触、轨迹和工程事务。 |
| 39 | 声画时序与故障对照 · 验收 | [contrib/avcheck](../SkillStudio/contrib/avcheck/)，`skill/avcheck` 接收观测的 PCM 与视觉活动数据 | `contrib/avcheck/check.test.ts` 与 `QUALITY.md`。校准样本和实机输出需分开记录。 |
| 40 | 声音意图听辨 · 验收 | [contrib/listen](../SkillStudio/contrib/listen/)，`skill/listen` 提供试听编排、测量和音频输出 | `contrib/listen/listen.test.ts` 检查合成逻辑。主观听辨需播放同一事件的两版音频。 |
| 41 | 技能表现覆盖矩阵 · 验收 | [contrib/coverage](../SkillStudio/contrib/coverage/)，`skill/coverage` 用于枚举检查项。原始矩阵与浏览页在源码目录 | `contrib/coverage/coverage.test.ts`。矩阵记录需求和证据等级，不能用行数推断已实现技能数量。 |

## 场景物理

源码根目录为 [MapStudio/physics](../MapStudio/physics/)。用 `physics.createTake` 载入 `cine/take@1`，使用 `at(tick)` 取帧，结束后调用 `dispose()`。地图地形的步态适配在 [core/grade](../MapStudio/physics/core/grade/) 和 `physics/core/grade`，`fitWalking` 根据宿主给出的表面采样调整步态。用 `core/grade/grade.test.mjs` 复核。地图的神经预览不会替换地表采样结果。

[镜头工作台](../MapStudio/physics/core/studio/) 可编辑通用时间轴。`physics/core/studio/edit` 和 `physics/core/studio/bake` 供宿主编辑或生成回放数据。`physics/core/bind`、`physics/core/placement`、`physics/core/cache` 分别处理场景绑定、换位和本地帧缓存。可用 `npm --prefix MapStudio/physics run build:studio` 构建示例页。单独的布料场次工程见第 49 项。

| 序号 | 工作与交付位置 | 源码及可调用入口 | 建议复核 |
| --- | --- | --- | --- |
| 42 | 场景导入与标注 · SDK | [scene](../MapStudio/physics/scene/)，`physics/scene` 的 `loadScene`、`makeLayer`、`sampleScene` 与 `rigidInputs` | `scene/scene.test.mjs`、`sdk.test.mjs`。重开原始地图或交换包，检查锚点、碰撞体和覆盖层。 |
| 43 | 演员姿态和支撑接触 · SDK、工具 | [actors](../MapStudio/physics/actors/)，`physics/actors` 处理关节轨、支撑和手部接触。独立页面见 `actors/workbench` | `actors/actors.test.mjs`、`actors/hands.test.mjs`。量脚部承重和手掌间距，真实动捕需另备。 |
| 44 | 动捕重采样 · SDK | [actors/sampling](../MapStudio/physics/actors/sampling/)，`physics/actors/sampling` 的 `readAcclaim`、`readBVH` | `actors/sampling/sampling.test.mjs`。另用自备 ASF、AMC 或 BVH 复核采样率、单位和裁剪区间。 |
| 45 | 关节轨独立审计 · 验收、SDK | [actors/audit](../MapStudio/physics/actors/audit/)，`physics/actors/audit` 的 `auditTake` | `actors/audit/audit.test.mjs`。关节和几何代理的间距需与最终角色蒙皮分开检查。 |
| 46 | 演员 BVH 导出 · SDK | [actors/export](../MapStudio/physics/actors/export/)，`physics/actors/export` 的 `exportBVH` | `actors/export/export.test.mjs`。导回后对照根运动、关节方向、长度单位及帧率。 |
| 47 | 抓握、交接与蒙皮修正 · SDK、离线实验 | [grasp](../MapStudio/physics/grasp/)，`physics/grasp` 与 `physics/grasp/bridge` 负责约束和刚体指令。[grasp/skin](../MapStudio/physics/grasp/skin/) 另含 Python、C# 离线工具 | `grasp/test.mjs`。四手交接表面检查需自备角色和镜头，见 `grasp/skin/README.md`。修正结果不会自动写回工程。 |
| 48 | 刚体、支撑及关节 · SDK | [rigid](../MapStudio/physics/rigid/)，`physics/rigid` 通过 CPU 版 Rapier 计算冲量、碰撞和关节响应 | `rigid/rigid.test.mjs`、`rigid/bridge.test.mjs`。改质量后重算，再对比倒带末帧。 |
| 49 | 布料和绳索排练 · 工作台、SDK | [cloth](../MapStudio/physics/cloth/)，`physics/cloth` 与 `physics/cloth/stage`。`project()` 创建四场参数，`validate` 兼容旧版两场 | [两场排练](showcase/reopened.json)和[通用物理镜头](showcase/physics.take.json)使用不同格式。`cloth/test.mjs` 检查解算。 |
| 50 | 布料自碰撞与层间接触 · SDK | [cloth/self](../MapStudio/physics/cloth/self/)，`physics/cloth/self` 的 `createContacts` | `cloth/self/test.mjs`。检查绳段、布面和层间距离，比较接触开启与关闭。 |
| 51 | 柔性道具双向耦合 · SDK | [cloth/couple](../MapStudio/physics/cloth/couple/)，`physics/cloth/couple` 的 `createCoupling` | `cloth/couple/test.mjs`。改变提物质量，观察绳形和球体姿态一起变化。 |
| 52 | 手套、蒙皮与绳管测量 · SDK、验收 | [cloth/skin](../MapStudio/physics/cloth/skin/)，`physics/cloth/skin` 的 `skinActor`、`measureSkin` | `cloth/skin/test.mjs`。该目录用程序生成的低模代理，其他角色需重新核对网格和握点。 |
| 53 | 环境与物件反作用 · SDK | [environment](../MapStudio/physics/environment/)，`physics/environment` 采样环境响应，`rigidImpulses` 提供刚体回传数据 | `environment/environment.test.mjs`、`environment/spray.test.mjs` 和 `environment/transfer.test.mjs`。对照入水、喷溅和冲量传递。 |

## NPC 演出

源码根目录为 [NpcSandbox](../NpcSandbox/)。[安装说明](../NpcSandbox/docs/Install.md) 和 [宿主协议](../NpcSandbox/docs/SDK.md) 说明输入、声音和播放时钟。

| 序号 | 工作与交付位置 | 源码及可调用入口 | 建议复核 |
| --- | --- | --- | --- |
| 54 | 剧作、排戏、站位与播放 · 工作台、SDK、可选服务 | [sdk](../NpcSandbox/sdk/) 的 `npc` 提供 `plan`、`compile`、`prepare`、`validate`、`Stage`。`npc/director`、`npc/blocking`、`npc/performance`、`npc/rhythm` 分别处理调度、站位、表演和节拍 | 打开[含原声的演出](showcase/performance.npc.json)，跳转、暂停、重播和调整动作。`tests/core.test.mjs`、`tests/director.test.mjs`、`tests/performance.test.mjs` 可分别复核。 |

- 多人编排可从 `npc/group`、`npc/fight-plan`、`npc/action`、`npc/battle` 和 `npc/kinetics` 接入。对白检查与技能目录见 `npc/writing` 和 `npc/catalog`。渲染、声音与表情辅助模块位于 `npc/render/` 下，宿主负责具体角色、场景、播放设备和绘制。
- [providers](../NpcSandbox/providers/) 中的本机模型和语音进程单独配置。已有演出保留的声音可以直接回放。新写对白和重新配音要提供 `generate`、`synthesize` 等服务。手工编排无对白动作可使用空 PCM。
- `tests/writer.test.mjs`、`tests/voice.test.mjs` 和 [review](../NpcSandbox/review/) 用于独立检查。先区分固定输入回放、服务模拟与真实模型运行，再比较结果。

## 联调与宿主

| 序号 | 工作与交付位置 | 源码及可调用入口 | 建议复核 |
| --- | --- | --- | --- |
| 55 | 地图站位、NPC 排戏、技能判定与物理响应 · SDK、示例、验收 | [StudioBridge](../StudioBridge/) 对应 `bridge`。`navigationMarkers`、`bindActors`、`skillSchedule` 与 `createSkillTrack` 按 ID 和时钟绑定。四模块接线见 [rehearsal.mjs](sdk/rehearsal.mjs) | [stage.test.mts](../StudioBridge/stage.test.mts) 覆盖换位和跳帧，[joint.test.mts](../StudioBridge/joint.test.mts) 复核多模块回放。实时交互用 [play.test.mjs](sdk/play.test.mjs) 检查阻挡、命中、位移和连线。 |

[统一工程](sdk/project.mjs) 通过 `project` 子路径读写 `.directorproject`。地图、演出、技能和布料场次各占一槽，`timeline` 另存通用物理镜头。`play` 的 `createPlayRuntime` 提供按帧采样、遮挡回调和连招查询。游戏端的输入、摄像机、地图视线与胜负反馈由[玩家页面](player.js)负责。SDK 只在宿主提供 `canMove` 和 `canHit` 时执行对应的地图约束。

[驿站示例](example/README.md) 展示从可通行站位到 NPC 握点和绳索解算。[Unity 示例](UnityProject/README.md) 面向 Unity 2022.3.62f3c1，使用示例布局与预先导出的物理帧。修改轨迹后应重新导出。其他宿主可参考 [MapStudio 跨引擎接入](../MapStudio/docs/跨引擎.md) 和 [SkillStudio 原生接口](../SkillStudio/native/README.md)，另行安装引擎依赖。

## 从源码复核

在仓库根目录执行。首次安装需要 npm 软件源或依赖缓存。`--browser` 需要可启动的 Chrome，可在 `STUDIO_BROWSER` 指定可执行文件。

```sh
node StudioKit/launch.mjs --setup --build-only
node --test StudioKit/sdk/play.test.mjs
node StudioKit/sdk/verify.mjs --browser
```

单独检查某一行时，在相应模块中运行对应测试。例如从仓库根目录执行下列命令。分目录实验和专用验收脚本有各自输入，常规测试命令不会自动运行所有实验。

```sh
npm --prefix MapStudio test
npm --prefix SkillStudio test
npm --prefix MapStudio/physics test
npm --prefix NpcSandbox test
```
