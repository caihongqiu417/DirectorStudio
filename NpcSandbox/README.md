# 月桥 · NPC 自演片场

已有项目请先看[接入与安装](docs/Install.md)。纯播放可以只复制一个 JS 模块和作品，Unity、Unreal 分别提供原生包。源码首次运行请在此目录执行 `npm ci`。

双击 **启动沙盒.cmd** 打开 [独立工作台](http://127.0.0.1:47972/)。需要 Node.js 22.16 以上和近期 Chrome 或 Edge。完整压缩包带播放依赖与成片，点 **看成片** 播放《破阵》。已有作品自带语音。要从空白创作，填剧情、阵营和人物目标，用 **＋ 补充信息** 加图片、视频或技能，点 **生成并开演**。生成新作品需要下文的模型配置。

**试改结局**　放映结束返回片场，选第 10 镜，把「命中」改为「落空」。后排阵师保住灵线，第 12 镜自动改成护阵格挡。点撤销可恢复。选《夺擂》再点 **填入示例**，能看到只给设定的另一场对决。要把《破阵》也交给模型，从 **填入示例** 进入 **放开分镜，让 AI 重新编排**。[分屏看两个结局](review/eclipse-branch.mp4) · [战斗编排与验收](review/eclipse.md)

切到《钟响之后》，先看第 2 镜金光从身旁擦过，再看第 4 镜的格挡。切换预演结果即可看对手如何改动作。第 5、6 镜可分别改开口前的停顿和听者反应。**原稿**使用本机模型按六个指定动作生成的对白。**改稿**另做了剧本编辑、配音和表演调整。[制作过程与原速复看](review/cinema.md)

| 版本 | 原速影片 | 可编辑作品 |
| --- | --- | --- |
| 《破阵》四人斗法 · 指定分镜与台词 | [26.57 秒](review/eclipse.mp4) | [797 帧](examples/eclipse.take.json) · [改成落空](review/eclipse-miss.npc.json) |
| 《夺擂》本机 9B 自动编排与审校 | [21.80 秒](review/eclipse-ai.mp4) | [654 帧](examples/eclipse-ai.take.json) · [设定](examples/eclipse-ai.json) |
| 《半块糖饼》四人编排稿 · 神经配音 | [44.37 秒](review/ferry.mp4) | [1331 帧](examples/ferry.take.json) · [只给意图，9B 写词](examples/ferry-ai.take.json) · [对照影片](review/ferry-ai.mp4) |
| 《钟响之后》改稿 · 神经配音 | [15.43 秒](review/storm.mp4) | [463 帧](examples/storm.take.json) |
| 《钟响之后》本机 9B 原稿 · 系统配音 | [10.87 秒](review/afterbell.mp4) | [326 帧](examples/afterbell.take.json) · [最初设定](examples/afterbell.json) |
| 《钟响之后》本机新稿 · AI 只改第 5 镜 | [13.2 秒](review/pickup.mp4) | [改前](examples/table.take.json) · [改后](examples/pickup.take.json) |
| 《备用钥匙》加分拍要求后由本地 9B 写出，未改词 | [16.8 秒](review/dinner.mp4) | [神经配音](examples/dinner.take.json) · [系统配音](examples/dialogue.take.json) |
| 《周五》人工改第 3、5、6 句和两处表演 | [17.17 秒](review/friday.mp4) | [神经配音](examples/friday.take.json) |
| 旧版《回信》动作和技能 | [14.57 秒](review/Moonbridge.mp4) | [回信工程](examples/moonlight.take.json) |

在“奇幻 · 山门”选择造型和声线，下一次整段生成时使用。两副基础骨架派生出四款角色，服饰、头发和脸型有差异。点镜头下的 **表演** 可立即试“欲言又止”“追问”等处理，不用等待配音。切回“旧版 · 棋偶”可看旧预览动作，新版港口背景仍保留。[表演复测和已知限制](review/harbor.md)

## 从空白开始

1. 写剧情，给演员起名、填性格和动机。也可以只给图片或视频。点 **＋ 补充信息** 增加角色、设定、关键动作、媒体或技能工程。工作台起始四人，每行可移除，至少两人。人物外形和场景使用舞台现有资产。
2. 可导入星织的 `.skillproject`，再从 **指定动作** 选择镜号、施法者和招式。玄幻战斗中，未锁定的镜头允许 AI 从招式表安排敌我交锋。剧情对话中，指定过技能后其余镜头只排普通动作。工作台读入名称、主色和出手时间，按动作裁切、变速或连发计算占用，超过 15 秒明确拒绝。预演使用舞台效果。宿主负责精确轨迹、选敌、命中与状态。
3. 点 **生成并开演**。也可用 **先看台词** 等剧本完成，逐句修改后按这版开演。每段可选 6 至 12 镜，按语音长度和动作时长排帧。勾选 **先缓存影片** 会等待逐帧渲染后播放。未勾选时直接用声音时钟驱动 WebGL。系统忙时选 **缓存放映**，能重复观看同一版或直接导出。
4. 点某一镜改演员、对手、台词、动作或机位。保留 AI 改写框为空时逐字采用输入，有改写要求时模型只改这句。点 **只重拍这一镜** 后试听。可撤销重做，切换全身、反面、半速、循环，时间条聚焦时用方向键逐帧走。修改机位复用声音，改词只重配这一镜，后续镜头按时长差整体平移。
5. **＋ 接着演** 保留前面全部镜头并追加一段，使用现有演员、声音和技能表。改左侧演员或总设定后，用 **重新生成整段** 应用。图片和视频共用四张参考位，每段视频均匀抽最多三帧，不读音轨。首次识别后可以修改画面描述，清空后再生成会重新识别。
6. **保存作品** 下载可继续编辑的 `.npc.json`，包含已经生成的镜头、台词、PCM、设定和参考缩略图。**打开作品** 恢复。未点重拍的草稿不会替换作品。**导出影片** 按当前机位以 1280 × 720、30 fps 输出带字幕、声音的影片。浏览器需支持 WebCodecs，优先 H.264 / AAC 的 MP4，其次 VP9 / Opus 的 WebM。若单独复制了源码，缺少的样片会按工程重新缓存。可通过环境变量 `NPC_REELS` 指向预渲染 MP4 所在目录。

## 复制到自己的项目

| 需求 | 最小入口 |
|---|---|
| Unity 播放 | 用 Package Manager 从磁盘装 [adapters/Unity](adapters/Unity/README.md)，把作品当 TextAsset，调用 `player.PlayJson(work.text)` |
| Unreal 播放 | 将 [adapters/Unreal/NpcStage](adapters/Unreal/NpcStage/README.md) 放进 Plugins，编译后给 Actor 添加 Npc Stage Component，调用 Play Project Take |
| CinematicDirector 0.2.2 技能编辑器 | 在 Unity 包之外安装 [adapters/SkillStudio](adapters/SkillStudio/README.md)。Preview 列出修改，确认后 Apply 才调用 SkillWorkbench.Place |
| 星织、造境和 NPC 组合运行 | 宿主侧可选用同仓库根目录的 StudioBridge。skillSchedule 提供技能时长，createSkillTrack 复用星织的 runtime.wasm。独立运行无需此目录 |
| 自有引擎或服务 | [协议及调用](docs/SDK.md)，执行 `node examples/engine.mjs` 可看完整宿主事件。纯播放只需 [sdk/stage.mjs](sdk/stage.mjs) |

游戏里只带本引擎的适配包、作品和自己的美术资源即可。示例 WebGL 的角色动画、镜头特效、音乐和环境声由预览客户端实现。两个引擎包提供对白音轨和动作事件，开发者把 ID 映射到自己游戏里的演员、动画、技能和摄影机。运行时不需要启动导演台、Node、Python 或 GPU 推理服务。

## 生成环境

当前配法用视觉模型读图，再用 [Qwen3.5-9B Q4_K_M](https://huggingface.co/unsloth/Qwen3.5-9B-GGUF) 编剧。运行 `python providers/get-writer.py --dir C:/models` 安装并校验约 5.68 GB 编剧权重。网络中断后可加 `--small` 重跑。填入示例配置的 writer.weights。只做文字创作时可以只配编剧模型和本机 llama-server。删除 writer 将回到单一模型模式。“配音前复核”会多调用一次编剧，按角色梳理事实和表演。配音前的审稿仍可能把人物说反，建议先用系统配音快速审稿。

- **本机配置** 在 `.local`，不进源码包。移植时将 [examples/model.json](examples/model.json) 复制为 `.local/model.json`，填入 [llama.cpp](https://github.com/ggml-org/llama.cpp/tree/master/tools/server)、[Qwen3-VL](https://github.com/QwenLM/Qwen3-VL) 的 GGUF 权重与匹配的投影器路径。独立推理端口默认 47973，空闲 180 秒退出。只用文字的模型可去掉 projector。也可设置 NPC_BASE_URL（含 /v1）、NPC_MODEL 和可选 NPC_KEY，接入支持 chat/completions、JSON Schema 和相应视觉输入的兼容服务。工作台会显示外部服务标记。外部服务将收到剧情和缩略图。
- **快速配音** 使用 Windows PowerShell 5.1 和已安装的中文 OneCore 音色。**神经配音** 可选，将 [examples/voice.json](examples/voice.json) 复制为 `.local/voice.json`，指定已安装 [Qwen3-TTS](https://github.com/QwenLM/Qwen3-TTS) 的 Python 和 0.6B CustomVoice 本地目录，重启服务。使用 Vivian、Dylan、Serena、Uncle_Fu 四个预置声音，无需参考声。本机验证 Python 3.10.12、torch 2.7.1+cu128、qwen-tts 0.1.1、transformers 4.57.3。已有样片自带声音。
- 本机服务一次生成一段。双人六镜使用系统配音时请求上限 900 秒，神经配音 1800 秒。三人以上或超过六镜的整段制作分别为 2700 和 5400 秒。引擎的 HTTP 超时需配合调整。系统声线跨机器可能不同。已有声音都内嵌在作品里。要在另一台设备上重配，需要相应的语音环境。兄妹样片不依赖本机神经配音安装。
- Node 版编排不依赖浏览器和引擎。使用自定义 generate 和 synthesize 时可完全替换模型、语音和操作系统。源码包不含模型权重，亦不含本机安装目录。

[开发记录、视频和复测](review/README.md) · [借鉴的实现与素材](docs/References.md)
