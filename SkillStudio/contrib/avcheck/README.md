# 星织视听验收集

从空工程做一段场地反馈，给接触声换材质，再用相同走位核对改前、采用后和存档重开的声音。独立校准集含三秒的可听 WAV、固定帧的接触指示、两圈伴奏，以及每次只注入一种故障的对照。四个相邻 SDK 可用时，另跑它们的真实源码。逐项结果见 [RESULT.md](RESULT.md)。


## 本轮玩家验收

直接打开[听着改](http://127.0.0.1:49336/)。配乐可以先说用途、风格和感受，也可以先选一份可编辑伴奏。音效可以挑十种声音中的一声，拖选波形，试听轻一些、响一些、早点收住或多留一会儿。点击和键盘均可比较、取消、采用和重开。配置了本机语言模型时，同一个“试听一个改法”按钮会使用 CPU 理解口语，页面显示它实际选择了什么改法。

[配乐盲听](http://127.0.0.1:49336/blind)每轮随机交换 A/B 和题序。两版各播满三秒后可选 A、B、相同或拿不准。答完才能查看与保存本次记录。本地浏览器自动走通了七组试听。真人流派、情绪、场景辨识率待测。[本轮实测与待测清单](QUALITY.md)

### 生成实际伴奏和盲听素材

从 SkillStudio 根运行。Python 3 遇到首次构建会取固定版本的 MMA 与 Mido。FFmpeg 须在 PATH 中。本线下载、音频、缓存与 JSON 均保存在 C 盘本任务目录。播放器还使用现有 Node、tsx、Chrome、Playwright 及 WaveSurfer。节点依赖沿用父工程。

```powershell
$env:TSX_DISABLE_CACHE='1'
./contrib/avcheck/waveform.ps1
python -B contrib/avcheck/reference_build.py
node --import tsx contrib/avcheck/quality.ts
node --import tsx contrib/avcheck/listen-test.mjs
node --import tsx contrib/avcheck/blind-test.mjs
node --import tsx contrib/avcheck/serve.mjs
```

如需复测模型，在另一个 PowerShell 中将下列路径设为本机已有的 llama.cpp 工具目录和 Qwen2.5-Coder-7B-Instruct Q4_K_M GGUF 文件。模型执行使用四个 CPU 线程。生成模型候选后重新运行质量脚本，可将这些候选加入同响度盲听。启动试听页的终端需使用相同环境变量才能从主按钮调用模型。

```powershell
$env:AVCHECK_LLAMA_DIR='<本机 llama.cpp 工具目录>'
$env:AVCHECK_MODEL='<本机 GGUF 文件的绝对路径>'
$env:TSX_DISABLE_CACHE='1'
node --import tsx contrib/avcheck/assist-review.ts
node --import tsx contrib/avcheck/quality.ts
node --import tsx contrib/avcheck/listen-test.mjs
node --import tsx contrib/avcheck/blind-test.mjs
```

八份参考编配的和弦可在 [references.json](references.json) 修改。重建后输出 .mma、标准 MIDI、六声部试听配方和整曲 WAV。运行页的“打开配方”接受 .listen.json。选择参考编配、采用后换口语流派，候选沿用该参考的和弦组。自定义曲子的换风格候选使用默认参考和弦组。

## 玩家试听

在 [听着改](http://127.0.0.1:49336/) 选配乐，可以说“两个人在聊天，来点悠闲的爵士”，听过再说“还是刚才那首，轻一点”。选音效，先听脚步、飞过、碰到或冲出的声音，拖住波形圈出一段，点“这段轻一点”或“这段收快一点”。键盘可以选开头、中间、收尾或整段。候选能比较、放弃或采用。保存的是已采用的配方，重新打开可以接着改。

[player-api.ts](player-api.ts) 调用相邻 SDK 的实际语言与渲染入口。波形、播放指针、区域拖选与缩放使用 WaveSurfer Regions。相同 PCM 会在页面直接提示。多人听辨前，页内“爵士”“蓝调”只代表玩家的要求。当前离线配乐对其中一批要求产生相同音轨，详见报告。

[players.ts](players.ts) 将风格、情绪和用途独立换位。对一次只换一个意思的两句话，在相同种子下实际渲染一整圈，比较双声道浮点采样。还从已采用的曲子继续改，核对音量、曲调保留和实际听得见的变化。音效用声部和时段给“轻一些”“响一点”“碰一下就收住”做方向测试。另一声部需逐样本保留。毫秒和分贝语料保存在单独的接口回归里。

## 本机复现

从 SkillStudio 目录运行。沿用工程里的 Node 22.16+、tsx、zod、TypeScript、public/runtime.wasm。浏览器复核另用已有的 playwright-core 和本机 Chrome。输出位置固定为 C:/Users/26349/Documents/SkillStudioDev/contrib/avcheck/。

```powershell
$env:TSX_DISABLE_CACHE='1'
node_modules/.bin/tsc.cmd -p contrib/avcheck/tsconfig.json
node --import tsx --test contrib/avcheck/check.test.ts
node --import tsx contrib/avcheck/run.ts 18473
node --import tsx contrib/avcheck/audition.ts
node contrib/avcheck/browser.mjs
./contrib/avcheck/waveform.ps1
node --import tsx contrib/avcheck/listen-test.mjs
```

`run.ts` 生成玩家用例 players.json、量测 measured.json、可复放对话 dialogues.json、音频和工程。换一个 uint32 种子可生成另一组措辞、初始音色、起势时间和伴奏响度。默认模式在校准失败时以非零退出。加 `--gate` 将候选实现的失败或未测也计入退出码 2。机器有变化时保留 JSON 对照。浏览器脚本自启临时回环端口，退出时关闭。人工复听用以下命令单独启动试听页。

```powershell
node --import tsx contrib/avcheck/serve.mjs
```

打开 [接触音故障对照](http://127.0.0.1:49336/checks)。下拉选择原版、采用、晚响或遮蔽，再播放。Tab、方向键和 Enter 可以完成相同操作。页面按真实 Web Audio 播放时钟显示缓存的接触指示。单独打开 [example.skillproject](example.skillproject) 可在工坊改第一招。试听用的原创伴奏参数在 [example.score.json](example.score.json)，gain 是线性增益，notes 以 Hz 表示。保存后用两个路径作为 audition.ts 参数复听。此校准渲染器只取前三秒和首段的演员接触，第二段用于检查误改。

## 接口与判定

- [index.ts](index.ts) 的 `inspectEdit(before, expected, candidate)` 检查整个 JSON 文档，包括其他演员、技能、锁和旁车配方。返回 requested-values 与 preserved-values 及 JSON Pointer 差异路径。
- [corpus.ts](corpus.ts) 的 `evaluateLanguage(conversations(seed), edit, supportsMusic)` 只把玩家原话、当前状态副本和技能 ID 交给 edit。每段对话有两轮。第二轮从已正确采用的上一轮开始，单独定位后续错误。答案独立保存在测试侧。包含“现在才换”“别换”“换回”“只改这一段”和念到另一个声部却要求保留的情况。
- `inspectTake(take, expected)` 接收等长的 Float32 混音、实际后增益前景与背景声部、采样率、作品 fps 和逐帧活动度。expected 单列期望时长、声音和画面时刻，可选循环起止。立体声两个声道分别验收。每个 Verdict 提供 id、pass 和带单位的明细。缺失接口由调用者记录 untested。
- `compareTakes` 按声部、总线和逐帧活动度逐值判等。`timingBudget` 给出中位数、最近秩 P95、最大值、样本数与预算。公共 SDK 的演员顺序、稳定 ID、秒和 frame/fps 直接沿用。
- [neighbors.ts](neighbors.ts) 只读导入四个团队目录。跨模块一次处理实际接触事件，分别合成提示音与音乐，再取混音后的真实声部和效果指令的不透明度。磁盘重开时使用新 WASM 实例从工程重新展开事件。 [run.ts](run.ts)
- 参考接线位置是宿主生成候选之后、采用之前的 `Session.propose` 边界，以及导出层取得 PCM 和实际作品帧的位置。把新适配函数传给验收集即可重用对话。音频、配方和指标独立存档，工程使用现有严格 schema。

## 量测条件

| 观察量 | 本验收集采用的条件 |
|---|---|
| 声画时序 | 以演员接触为参考。PCM 首次超过 0.009 FS，静音至少 25 ms 后计为下一次起音。画面活动度大于 0.05。快起音允许 ±12 ms，画面允许在事件后一个作品帧内出现。另比对事件数量及音画起点差。 |
| 声部遮蔽 | 从每次接触开始分析 90 ms，256 点 Hann 窗、50% 重叠。取覆盖提示声 90% 频谱能量的频点，比较提示声和伴奏在同一批频点的能量，预算至少 +3 dB。 |
| 峰值与边界 | 混音采样峰值 ≤0.98 FS。有限片段首尾样本 ≤0.012 FS，首尾各 1 ms 内最大相邻样本跳变 ≤0.04 FS。连续配乐片段的任意裁点单列，循环使用拼缝检查。 |
| 循环 | 取两个实际生成的完整周期，逐样本 RMS 差 ≤0.001 FS。拼缝电平跳变、两侧斜率差与附近 4 ms 的自然变化比较，门限取 0.025 FS 和局部 P95 差值三倍中的较大者。 |
| 帧率与延迟 | 24/30/60 fps 检查完整时间轴。在 CPU 计时之外，Chrome 按墙钟播放三秒并记录实际到达的作品帧、缺失数、点击至提交和点击至首帧时间。预算分别为无漏帧、100 ms 和 250 ms。完整离线校准片段 P95 预算 100 ms。 |

这些阈值专用于快起的主拍、线性 Float32 声部与本机预览。长渐入、紧连发或非周期变奏，需要给相应案例设定不同的期望。单通道频谱余量只能提示遮蔽风险。设备声压、听感偏好、硬件真峰值与主视口像素由各自测量环境补验。

## 研究、资源与授权

- Google MusicFX DJ 让玩家组合风格、乐器和情绪，再边听边改相对权重。参考它把玩家原话和可听结果配对的方式，并用对话、叙事、战斗等用途检验同一风格。Lyria 服务未接入此次本机测量。[Google DeepMind 产品与设计文章](https://deepmind.google/blog/new-generative-ai-tools-open-the-doors-of-music-creation/)
- MTG-Jamendo 的公开代码与标注集分别处理流派、乐器及情绪／主题。借用多维度的测试设计，把一次只换一种要求的对照扩展到多种场景。验收语句原创，未下载训练音轨。[MTG 数据集与评估实现](https://github.com/MTG/mtg-jamendo-dataset)
- 阅读 jsfxr 的网页实现及 preset、mutate、play 工作方式。音效试听按玩家听得见的一声选入口，再比较局部变化。声音由项目的 soundfx SDK 合成。[jsfxr 仓库](https://github.com/chr15m/jsfxr) · [网页实现](https://github.com/chr15m/jsfxr/blob/master/index.html)
- 直接复用 WaveSurfer.js 7.9.9 的发行代码和 Regions 插件，绘制实际解码波形、拖选、调整选区并单独试听。安装脚本只向本线 C 盘输出目录展开原包的两个 ESM 文件、许可证和包说明，核验 npm tarball 的 SHA-512。原代码无修改，采用 BSD-3-Clause，署名 katspaugh and contributors。试听页可打开原许可，运行时只访问本机。[WaveSurfer 开源仓库](https://github.com/katspaugh/wavesurfer.js) · [官方交互示例](https://wavesurfer.xyz/examples/?regions.js)


- 阅读了 FFmpeg 的 astats 指标说明与 af_astats.c 对绝对峰值、平方和及相邻样本差的处理。独立实现浮点探针，并实际调用本机 FFmpeg 对校准 WAV 交叉校读。没有嵌入 FFmpeg 源码或二进制。[FFmpeg astats](https://ffmpeg.org/ffmpeg-filters.html#astats-1) · [af_astats.c](https://github.com/FFmpeg/FFmpeg/blob/master/libavfilter/af_astats.c)
- 阅读了 W3C 对离线缓冲、AudioContext 基础延迟、输出延迟和 getOutputTimestamp 的定义。试听页使用实际浏览器实现，将离线合成时间、排程提交、画面到达和输出时钟偏差各自记录。[Web Audio API](https://www.w3.org/TR/webaudio-1.0/)
- 按 Riot 对主次信息、技能声音和视觉可读性的讨论，选择“同一主拍换伴奏”“抹掉击中声”“落空仍误响”作对比。本项目设定频带与毫秒预算。[Clarity in League](https://www.leagueoflegends.com/en-us/news/dev/clarity-in-league/)
- 校准音符、包络、合成器、测试语料、指示灯和工程均为本线新作，可随项目维护与分发。示例只引用工程已有演员 ID。联播音频由邻线本地源码合成，保留其来源：soundfx 的配方与合成器、music 的原创两份曲谱、mixlab 的增益与 WAV 编码、effectkit 的几何指令。未引入第三方音轨、游戏角色或模型权重。
