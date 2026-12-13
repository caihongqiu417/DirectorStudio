# 玩家口语、选区和盲听实测

2026 年 12 月 13 日，本机 Windows、Ryzen 9 8945HX、纯 CPU。玩家现在可以听着爵士或蓝调的可编辑伴奏继续改，也可以圈出波形里的一声，只试听圈内的改动。配乐口语在“悠闲对话”上仍会漏掉情绪。真人识别率尚无记录。[听着改](http://127.0.0.1:49336/) · [匿名盲听](http://127.0.0.1:49336/blind)

## 配乐怎样才算听起来不同

同一套和弦、速度、时长、渲染器和种子，各做摇摆爵士、蓝调、波萨诺瓦、蓝草。八小节组长 19.2 秒，十二小节组长 24.83 秒。八小节摇摆爵士的低音有 32 个音，其中 12 个起音距整数拍超过 0.15 拍。蓝调的低音有 28 个音，全部落在这一容差内。两份鼓声部分别有 147 和 51 个音。这里测量的是这两份样谱的实际编配差异，听众怎样识别风格仍需盲听。[摇摆爵士](C:/Users/26349/Documents/SkillStudioDev/contrib/avcheck/quality/swing-room.blind.wav) · [蓝调](C:/Users/26349/Documents/SkillStudioDev/contrib/avcheck/quality/blues-room.blind.wav) · [编配与采样证据](C:/Users/26349/Documents/SkillStudioDev/contrib/avcheck/quality/quality.json)

- 八份和弦文件由 MMA 生成 MIDI，用 Mido 转为 SDK 可编辑谱。八份 MIDI 和八份配方第二次构建逐字节相同。48 kHz 整段双声道重开重渲也相同。[重复构建指纹](C:/Users/26349/Documents/SkillStudioDev/contrib/avcheck/quality/rebuild.json) · [音符映射与调整计数](C:/Users/26349/Documents/SkillStudioDev/contrib/avcheck/quality/import.json) · [十二小节蓝调配方](C:/Users/26349/Documents/SkillStudioDev/contrib/avcheck/quality/blues-road.listen.json)
- 12 份盲听刺激用常量增益匹配响度，包括八份参考、两份直接 SDK 输出、两份真实本机模型候选。FFmpeg 复读综合响度 −22.00 至 −21.99 LUFS，最大真峰值 −3.42 dBTP。七道题包含同曲重复、同场景换风格和另一组和弦。模型为两个“悠闲对话”选择了不同编配，也降低伴奏音量，均漏掉放松节奏的要求。[模型选出的爵士](C:/Users/26349/Documents/SkillStudioDev/contrib/avcheck/quality/model-jazz.blind.wav) · [模型选出的蓝调](C:/Users/26349/Documents/SkillStudioDev/contrib/avcheck/quality/model-blues.blind.wav) · [可编辑候选](C:/Users/26349/Documents/SkillStudioDev/contrib/avcheck/quality/model-blues.listen.json)
- Chrome 完整播放匿名 A、B，测试了试听时长限制和逐题导出入口，脚本逐题选择“拿不准”。文件标记自动观察者。真人记录为零，流派、情绪、叙事与战斗适配、音色质感、长听疲劳均待听众评价。[浏览器协议记录](C:/Users/26349/Documents/SkillStudioDev/contrib/avcheck/quality/blind-ui-probe.json)

## 音效改哪里，实际哪里变

| 输入和路径 | 实测结果 |
|---|---|
| 两套材质、两种采样率，各跑十句原话 | 音效 SDK 直接理解通过 4/20，八次波及其他声部。绑定所指声部后沿用 SDK 原解析，通过 12/20，八次收尾要求没有落实。 |
| 对同一目标按轻、响、收快、留久按钮 | 20/20 满足目标变化和其他九种声音的逐样本保护。响度判定要求方向正确且变化超过 1 dB。结束判定用 10 ms RMS 窗，距峰值 −40 dB 的终点至少移动 20 ms。原尾段／起音能量比例也逐条保留。 |
| 两个种子、十种声音、五种局部操作 | 100/100 在选区内产生变化，窗外采样及其余九种声音全部相同。鼠标圈选、键盘选开头、局部试听、放弃、采用、保存与重开均经 Chrome 实测。 |
| “甩出去以后快点安静下来，前面那一下还挺好” | 初版整段改尾音时，两套材质的起音都改变了。改用相对于事件的尾段窗口后，开头 120 ms 均逐样本相同。结束点分别提早 160、70 ms。 |

可以直接听改前、改后，也可在播放器重新打开同一配方。对于整段持续声，SDK 的合成包络还受事件长度影响，两份场地持续音的起音未逐样本保留。局部选区测试保持原事件长度。[收尾原版](C:/Users/26349/Documents/SkillStudioDev/contrib/avcheck/quality/release-original.wav) · [收短以后](C:/Users/26349/Documents/SkillStudioDev/contrib/avcheck/quality/release-shorter.wav) · [可编辑音效](C:/Users/26349/Documents/SkillStudioDev/contrib/avcheck/quality/release-shorter.listen.json) · [修前量测](C:/Users/26349/Documents/SkillStudioDev/contrib/avcheck/quality/quality-before-attack.json) · [修后量测](C:/Users/26349/Documents/SkillStudioDev/contrib/avcheck/quality/quality.json)

浏览器在 0.048 至 0.416 秒拖选了碰到的声音，支持键盘选择整段、开头、中间或收尾。打开同一份已采用音效、整声延长配方、十二小节参考伴奏，WAV 与采用版一致。[真实鼠标编辑原版](C:/Users/26349/Documents/SkillStudioDev/contrib/avcheck/player-pointed-original.wav) · [圈选轻一些](C:/Users/26349/Documents/SkillStudioDev/contrib/avcheck/player-pointed-softer.wav) · [浏览器实测](C:/Users/26349/Documents/SkillStudioDev/contrib/avcheck/player-visual.json)

## 本机模型与原 SDK

本机已有 Qwen2.5-Coder-7B-Instruct Q4_K_M 通过 llama.cpp b10887、四线程、温度 0 运行。模型读玩家原话与选中声部或配乐状态，按受约束的编号给出编辑意图。实际谱、声音和候选由 SDK 生成。26 次短进程调用含加载，耗时 6.20 至 10.56 秒，中位 7.85 秒、P95 10.13 秒。试听操作保留候选供比较和取消。[音效逐句决策](C:/Users/26349/Documents/SkillStudioDev/contrib/avcheck/quality/model-sfx.json) · [配乐逐句决策](C:/Users/26349/Documents/SkillStudioDev/contrib/avcheck/quality/model-music.json)

| 模型用例 | 通过 | 仍失败 |
|---|---:|---|
| 十句既有音效要求和八句补充要求 | 14/18 | “碰一下就收住”被延长，“擦过去以后还想听见一点尾巴”被加响，“经过门口时脚下放轻点”和“结束得再利索些”被保留原样。18 句均保住其他声部。 |
| 七句原配乐量表，加一组换和弦测试 | 5/8 | 爵士和蓝调两句均漏掉“悠闲”；波萨诺瓦对话句按原量表应退到背景，实际保持音量。保留了原量表的这一上下文期望。 |
| 在另一套已采用参考上说“节奏就照原来的，想改听蓝调” | 1/1，计入上一行 | 保留 116 BPM 与十二小节的和弦组，重开渲染逐样本一致。自定义曲子的和弦推断、任意长度再编配和超出库的风格待接入。 |

模型提示与编号方案迭代过，前两轮输出留在 C 盘。最后新增的两句音效是“碎开以后我还想听它慢慢散掉”和“这步刚刚好，别再调了”，两句均通过。样本量较小，而且大部分句子在迭代时已经见过。以原量表重判了记录在案的模型回答。[前轮音效](C:/Users/26349/Documents/SkillStudioDev/contrib/avcheck/quality/model-sfx-iteration2.json) · [前轮配乐](C:/Users/26349/Documents/SkillStudioDev/contrib/avcheck/quality/model-music-iteration2.json)

原配乐 SDK 的独立单项换意图实验，两个随机种子各 18 组，34/36 组整轨逐样本相同。风格 12/12、用途 12/12 相同，情绪 10/12 相同。另外两组只记录 PCM 有差异。软件峰值、信号结尾、场内声部变化的通过项不能给出真人识别率。

## 相邻两线的原量表复跑

沿用原种子 18473、16 kHz、配乐渲染种子 10207、音效种子 201、音效事件长 0.8 秒。直接加载 SkillStudio/contrib/music/index.ts、soundfx/index.ts 与 mixlab/index.ts。输入、指标和阈值取 [players.ts](players.ts)。[cross-baseline.json](cross-baseline.json) 冻结上轮 32 项的原话、指纹和失败状态；[cross-versions.json](cross-versions.json) 是本轮开始比较前实际观察到的八个源码文件指纹。

从 SkillStudio 根运行。每次执行都会用新 Node 进程读真实源码，保存时间戳目录和可试听 WAV。输出列出实际加载目录的绝对路径、源码 SHA-256、原始失败向量、现状和逐项变化。文件在测量期间变化会要求复跑。加入 `--gate` 后存在原量表失败即返回 2。

```powershell
node --import tsx contrib/avcheck/recheck.ts --gate
```

本次与上次观察的八个源码指纹相同。配乐原 18 对仍有 17 对 PCM 相同，4 句续改中 1 句通过，10 句音效中 2 句通过。第 14 项有采样差异，题材／情绪听辨仍未测。原 32 项的失败编号为 1–13、15–19、21–22、24、26–32。请配乐线复核单换风格／用途无变化与对白让位，音效线复核保留句波及其他声部与短尾、长尾均未生效。源文件后续更新时按上述命令复测。[实际源路径、版本与逐句失败向量](C:/Users/26349/Documents/SkillStudioDev/contrib/avcheck/quality/cross/latest.json)

## 来源、接口和接线

- 实际运行 Bob van der Poel 的 MMA Python 公开实现及其标准库 swing、blues、bossanova、bluegrass。阅读作者对和弦输入、groove 库与 MIDI 输出的说明。源码及库使用分发包附带的 GPL v2 文本，原文件完整保留于 C 盘缓存。固定提交 c52943c31aa1e64fa9b5313620d5065f91c22773。和弦输入、本次映射和验收语句由本线编写。[作者手册与许可](https://www.mellowood.ca/mma/online-docs/html/ref/node1.html) · [固定源码](https://github.com/infojunkie/mma/tree/c52943c31aa1e64fa9b5313620d5065f91c22773)
- 实际使用 Mido 1.3.3 的 MidiFile、音符开关事件、MIDI 通道与每拍 tick。原包 MIT 许可，作者 Ole Martin Bjørndalen。根据原音轨 GM 乐器映射至 SDK 六个声部，保留起点与力度，按 SDK 音域和时值范围转换。八份谱各有 51 至 293 个时值被限幅，原始 MIDI 可查。听到的是项目合成器的音色。[Mido 文件与时基接口](https://mido.readthedocs.io/en/latest/api.html)
- 阅读 BeaqleJS 对随机文件映射、题序及浏览器听辨记录的处理，借用匿名呈现和本地收集的做法。此处实施双刺激、四选一的流派问题。本次盲听代码是本线实现。响度与真峰值采用本机 FFmpeg loudnorm 测量，盲听文件只施加常量增益。[BeaqleJS](https://github.com/HSU-ANT/beaqlejs) · [FFmpeg loudnorm](https://ffmpeg.org/ffmpeg-filters.html#loudnorm)
- 口语推断直接复用 llama.cpp completion 与 GBNF。Windows 本机调用发行包中 completion 实现的入口，配置通过环境变量传入。llama.cpp 使用 MIT，Qwen 官方模型标注 Apache-2.0，本线交付适配源码，模型和运行库来自本机已有安装。[llama.cpp completion](https://github.com/ggml-org/llama.cpp/tree/master/tools/completion) · [GBNF](https://github.com/ggml-org/llama.cpp/blob/master/grammars/README.md) · [Qwen 模型卡](https://huggingface.co/Qwen/Qwen2.5-Coder-7B-Instruct)

| 本轮文件 | 接口与用途 |
|---|---|
| references.json、reference_build.py、reference-catalog.ts | 和弦及编配数据，固定源码构建，catalog、referenceDoc(id) |
| scoped-sfx.ts、decay.ts | editSelection、eventLength、audibleEnd；选区与事件长度用秒 |
| assist.ts、local_completion.py、assist-review.ts | CPU 意图选择、受限编辑及实际音轨复测 |
| player-api.ts、listen.html、listen-test.mjs | audition(request) 返回配方、真实 WAV、时长与未解要求；原版、候选、采用、取消和重开 |
| quality.ts、blind.mjs、blind.html、blind-test.mjs、serve.mjs | 整圈渲染、响度、音效指标、匿名计划、播放、收集与浏览器验证 |
| recheck.ts、cross-baseline.json、cross-versions.json | 两线原量表复跑、原输入和观察到的版本 |
| index.ts、check.test.ts、run.ts、neighbors.ts | 原验收 SDK、21 种故障、四邻线实测和公共工程往返 |

预览独占回环端口 49336。保存采用版使用 avcheck/listen@1，内含原 SDK 配方，参考和弦组 study 和整声音效长度 eventSeconds 可选。当前试听隔离指定声音种类和时间选区。主工作台如需只修改同类事件的一次发生，应传入稳定实体／事件 ID，在 Session.propose 边界制作候选，并复测同种事件多次触发。主视口像素、扬声器与屏幕物理时差、多人设备听感及发布版单文件往返仍未测。所有复现命令和通用接口见 [README.md](README.md)。
