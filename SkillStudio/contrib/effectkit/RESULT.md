# EffectKit 实测与接线记录

范围是 `SkillStudio/contrib/effectkit/` 和本机 `C:/Users/26349/Documents/SkillStudioDev/contrib/effectkit/`。本文用「输出」指后者。公共文件、npm 依赖、主入口、发行包均未改。下述点击和笔迹发生在两个独立页面，不能据此声称完整工作台已接入。

## 快速复现

在 SkillStudio 根目录运行。两个审片脚本会自行绑定 49334，手工服务与脚本分开运行。复测会更新本线同名输出。

```powershell
node --import tsx --test --test-concurrency=1 contrib/effectkit/*.test.ts
node node_modules/typescript/bin/tsc -p contrib/effectkit
node contrib/effectkit/build.mjs
node --import tsx contrib/effectkit/review.mjs
node contrib/effectkit/draw-review.mjs
node contrib/effectkit/replay.mjs
node contrib/effectkit/playback.mjs
node contrib/effectkit/server.mjs
```

手工打开 [分层预览](http://127.0.0.1:49334/) 或 [画线、圈选、导入草图](http://127.0.0.1:49334/draw)。[接口与逐步操作](README.md) 包含调用代码。两人试片直接打开 [轻盈](examples/light.fxscene.json) 或 [蓄势](examples/weight.fxscene.json)。三人试片打开 [A](examples/A.ink.json) 或 [B](examples/B.ink.json)。

## 给主入口的接线说明

1. 只导入 [index.ts](index.ts)。也可以使用输出里的 `sdk/index.mjs`。核心 TS 只依赖已有 Zod 4.3.6，构建出的单文件 ESM 内联校验器，不要求安装 three、加载 WASM 或打开浏览器。独立工具约定见 `sdk/revise-fx.schema.json`。纯 SDK 既不拥有命中逻辑，也不分配场景对象。
2. 按技能 ID 保管 FxDocument。调用 `reviseFx(当前副本,文字,选中层ID数组)`，把返回的 document 作为候选。新建时不传选区。外部模型可替换 planner，额外提供 `reviseFxAsync` 和 `applyFxPlan`。不把模型输出当脚本。异步模型仅用替身测过，未调用公网或本机大模型。
3. 文档修改后调用一次 `compileFx`，逐帧用 `sampleFx(program,局部秒*fps,castAnchors(...))`。已有 View.draw 可按每个 cast 提供 frame、aim、yaw 和手骨世界点。由接入层把 strip / facet / disc 映射为绘制，按 layerId 拾取。示例 display.ts 只演示消费指令，不是 fxlab、brush 的替代或新运行时依赖。
4. 公共 `sdk/drawing.ts` 已有 drawChange。可沿用其选中节点、投影和 Project.ink，只将 `skill.zone / area / release / duration / spin / propScale` 和局部轮廓交给 `inkFx`。若由本线处理重画，则将世界坐标笔迹、当前节点、帧和当帧 outline.points 交给 `reviseFxStroke`。返回 patch 通过 modify 和 Session.propose 预览。以节点 ID 和部件替换笔迹。保持原 `createRuntime(bytes)` 和 `buildSequence`。最终复拍直接用了公共 zone 和原 WASM，已移除早期查询适配。
5. 采用或放弃时同步处理工程和特效副本。两人页保存的 .skillproject 只映射通用色彩和动作字段。三人页的 .skillproject 含归一化笔迹、时间和宿主支持的几何参数。完整轮廓、轨道半径与方向见 .ink.json。图片输入只存提取的轮廓。不可将运行帧写回 Project。

## 复拍与验证

Windows，AMD Ryzen 9 8945HX，Node 24.13.0。Chrome 无头，WebGL 2 走 ANGLE SwiftShader 软件渲染。视口 960 × 540。作品 30 fps，帧号从 0 起。先用 Playwright 在真实页面操作，录制每个作品帧，FFmpeg 编码 H.264 MP4，再按 1 倍速解码。以下帧率是缓存视频条件。未测游戏引擎内实时帧率。

| 验证 | 实测 |
|---|---|
| 编译、静态检查与自动测试 | 14/14 通过。覆盖模块依赖、模型越界与保留、非数值和重复 ID 拒绝、关键曲线、种子、预算、任意跳帧、复用拆分、当前帧圈选与真实 WASM 范围判定 |
| 轻盈表现 | 7 层，F21 出手，F37 首次接触，峰值 32 条指令、239 点，F81 已清空 |
| 蓄势表现 | 8 层，F30 出手，F46 首次接触，峰值 38 条、142 点，F92 已清空 |
| 同机位与变化 | 两组各拍素排、正面、反面、交换站位、移出范围、单层、调色、换到左手。交换后接触帧不变，落空时无角色命中。每组整套重开后比较文档和指定帧 PNG SHA-256，均一致。调色对比可放弃，可重新采用 |
| 缓存播放 | 输出 `review/review.json` 记录 16 段共 1,400 帧，预加载后浏览器丢帧 0，预算略过 0。首轮修改前 4 段共丢 70 帧，见 `before/review.json` |
| 压力采样 | `build.mjs` 让所有挂点同时出现，每组预热 1,000 次，再跳帧 10,000 次。峰值 62 / 54 条。末次并行复拍期间两组 p50 为 1.006 / 0.668 ms，p95 为 4.093 / 2.799 ms，见 `sdk/bench.json`。不含绘制、绑定和编译，机器负载会明显影响数字 |

### A　圈地、缩小、再缩短蓄力

- 浏览器真实拖笔，输入「蓄力的时候就亮这块，蓄完让里面的人飞一点」。圈中心约为 (0.8, 0, 0) 米，施法者脚底在 (-1.55, 0, 0)。首轮半径 1.83 米，ID 2 和 3 都抬起 0.46 米。F0–44 亮，F45 释放，F46 开始看见上升。
- 在未采用的预览上只重画圈，半径变为 0.61 米。只有 ID 2 抬起，ID 3 的 91 帧最大高度 0。继续说「蓄力太久了」，逐字段断言仅 release 从 1.50 改到 1.05 秒。F31 仍亮，F32 熄灭且 ID 2 已上升。F41 正反面可见 ID 3 仍站地。离散帧峰值约 0.45858 米。另测完全落空与取消回滚。
- 预警边界取相同 area。宿主规则是目标脚底圆盘与作用圆相交，距离门槛包含目标半径。跨边界的圆盘可能生效。并未把角色中心当成唯一碰撞点。
- 原速片在输出 `ink/A-{off,wide,small,short,back}.mp4`。同名 JSON 含逐帧高度和目标 ID。可重新打开 [A.skillproject](examples/A.skillproject)。

### B　圈选旋转物、重画局部

- 输入「我想这么转」并围绕左边演员画圈，旋转轨道约 0.78 米，作用半径独立为 1.55 米。先把转速从 1 调到 1.5 圈/秒，采用。F25 圈住按当前帧采样的金色轮廓，再画长轮廓并说「这把再大点」。
- 局部倍率从 1 变成约 1.52。断言除 propScale 外技能参数完全相同，除 profile 外物件参数相同。自动测试逐指令比较范围、亮面及轨道均不变。原版对比、取消、重画、采用、重开和当前帧几何复核通过。F12 开始转动，F72 结束。
- 另用无文字折线重画，约 1.75 倍。导入浏览器现场绘制的黑白剪影得到 60 个以上轮廓点。独立冒烟测试从空白仅画线生成轮廓，也测了只圈演员生成旋转、先画空地再补文字让 ID 2 升起。
- 输出 `ink/B-{off,spin,large,back}.mp4`、`ink/sketch.png`、`ink/sketch-preview.png`，工程见 [B.skillproject](examples/B.skillproject)。
- A/B 共 9 段，每段 91 帧。录制后同一 Chrome 进程解码丢了 471 帧，见 `ink/review.json`。独立 FFmpeg 解码全 819 帧但部分片段未达实时。关试片进程后，用 `replay.mjs` 在独立浏览器禁用 GPU，按原速播放 960 × 540 视频，显示宽 320。每段墙钟 3.037–3.048 秒，媒体 3.033 秒，全部 819 帧解码，丢 0 帧，见 `ink/replay.json`。

## 问题帧与修正

轻盈 F12 金色光点偏白。用 RenderDoc MCP 抓 Chrome 单采样 D3D11 WARP，前后均为 130 个事件、63 次绘制，日志为空。修改前事件 395 在目标像素 (143,361) 有两个片元记录，其中一条带 depthTestFailed，最终读值白色。闭合棱体改用正面，晶片默认 alpha，聚拢包络前段降低。修改后对应粒子在 (145,339)，事件 403 单片元，RGB 为 (163,154,132)。另核 (191,344) 的人物深度与前景光弧，原事件 492、500 和新事件 508、516 均能通过，未禁用深度。混合与包络同时调整，不能只据此把色差归于单一改动。记录在 [renderdoc.json](renderdoc.json)。输出 `light12_frame201.rdc` 和 `fixed12_frame168.rdc` 保留原始抓帧。复查时启动独立服务，在 Chrome 使用隔离目录、`--headless --in-process-gpu --use-angle=d3d11-warp` 与 `http://127.0.0.1:49334/?capture=12`。捕获序号和作品帧不同。

F21 聚拢的光点原本沿默认高度曲线上移 0.25 米，出手时飘离掌心。改为聚拢默认高度 0，显式上升仍可覆盖。出手与接触从事件第一帧给可见主形，修复 F21 和 F37 交接偏暗。修改前后对照输出 `before/light-front.mp4`、`review/light-front.mp4` 和同名逐帧目录。蓄势同样复看 F30 和 F46。首轮仅有四条正面片段。修改后完成全组复拍。

## 文件、来源与限制

- SDK 源文件为 index、document、runtime、bindings、edit、intent、ink 七个 TS 文件。build.mjs 输出 SDK、JSON Schema、校验器许可和基准。preview.html、preview.ts、stage.ts、display.ts、samples.ts、draw.html、draw.ts、ink-host.ts、server.mjs 是独立试片宿主。测试与证据由三份 *.test.ts、tsconfig.json、review.mjs、draw-review.mjs、replay.mjs、playback.mjs、renderdoc.json 及 examples 中的 10 份 JSON 与工程组成。
- 依赖均来自项目原有安装。Zod 4.3.6 MIT，Three.js 0.183.2 MIT 仅用于试片，esbuild、tsx、TypeScript、playwright-core、Chrome、FFmpeg 用于开发。演员引用项目内 Quaternius 成人比例 CC0 模型和现有 motion，详见 [角色授权与修改](../../public/actors/README.md)。无新增模型、纹理或权重。程序特效、交互页、演示描述、剪影、笔迹及参数均为本线原创，可随项目使用、修改。没有复制下列参考实现的代码或素材。
- 实读 [Effekseer Instance.cpp](https://raw.githubusercontent.com/effekseer/Effekseer/master/Dev/Cpp/Effekseer/Effekseer/Effekseer.Instance.cpp) 的 WhenCreating 与 Always 分支，用于区分出生变换和跟随。[Unity Contexts](https://docs.unity3d.com/Packages/com.unity.visualeffectgraph@17.0/manual/Contexts.html) 及 [VFXBasicInitialize.cs](https://raw.githubusercontent.com/Unity-Technologies/Graphics/master/Packages/com.unity.visualeffectgraph/Editor/Models/Contexts/Implementations/VFXBasicInitialize.cs) 的容量错误检查启发了独立校验与预算。读 [Niagara 发射器复用](https://dev.epicgames.com/documentation/en-us/unreal-engine/key-concepts-in-niagara-effects-for-unreal-engine)、[轻量发射器](https://dev.epicgames.com/documentation/en-us/unreal-engine/niagara-lightweight-emitters-overview) 和 [实例接口](https://dev.epicgames.com/documentation/en-us/unreal-engine/API/Plugins/Niagara/FNiagaraEmitterInstance)，采用可复用发射器与绝对年龄采样。未读取受限引擎源码。[Godot CPUParticles3D](https://raw.githubusercontent.com/godotengine/godot/master/scene/3d/cpu_particles_3d.cpp) 的固定种子、粒子序号和周期用于对照确定性，本线用稳定实例 ID 混合种子。
- [W3C 指针事件](https://www.w3.org/TR/pointerevents3/#coalesced-events) 用于合并输入样本。[Riot 动画教学](https://www.riotgames.com/en/artedu/character-animation) 和 [可读性文章](https://www.leagueoflegends.com/en-us/news/dev/clarity-in-league/) 用于分开观察动作、主形与装饰。帧数、预算、指标均为本项目测试条件。
- 约束与缺口。分层页服务于本页两人单发样例，圈画页为三人单节点加一次接触分支。旋转物为独立绕身的发光轮廓，未做抓握或通用骨骼挂接。单个横向剪影保留外边缘，不还原内部孔洞或多物件语义。当前圈选用物件平面的采样点，未做逐像素遮挡拾取。局部轨道、轮廓以及任意附加发射器需要主入口额外保存。独立页未承担全工作台发布、Unity/Unreal 接入或 AI 模型服务。未改公共文件。
