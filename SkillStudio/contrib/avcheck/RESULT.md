# 玩家级视听验收与两线交叉复测

## 两线修后独立复核

2026-12-13，在 SkillStudio 根运行 `node --import tsx contrib/avcheck/recheck.ts --gate`，返回 0。沿用种子 18473、16 kHz、冻结的 32 项原话和评分，评分源码与基线 SHA-256 均与上次相同。八个已跟踪核心文件中，soundfx/recipe.ts、soundfx/synth.ts、music/design.ts 的指纹已更新。

| 原量表 | 修前 → 修后 | 独立核对 |
|---|---|---|
| 音效口语 | 2/10 → 10/10 通过 | 六句整声 RMS、四句尾段／起音 RMS 比均按要求变化超过 1 dB，每句对应的保护声部 PCM 完全相同。10 个变化量与音效线记录逐值一致。 |
| 配乐单项换意图 | 整轨相同 17/18 → 0/18 对 | 风格、情绪、用途各 6 对均产生不同 PCM。36 份完整双声道指纹与配乐线记录逐一相同。 |
| 配乐续改 | 3/4 机器失败 → 0/4 机器失败 | 两句轻一点均下降 3.10 dB，保留音符与节拍。蓝调、温暖两句达到原量表的 PCM 变化条件。四条记录与配乐线一致。 |

原量表本次失败编号为空。真人能否辨认目标流派、情绪、场景用途，以及主观音效是否合意，仍待盲听。此次只复跑 SDK，模型成绩仍沿用上一轮。[本次固定版本与失败向量](C:/Users/26349/Documents/SkillStudioDev/contrib/avcheck/quality/cross/2026-12-12T19-01-33-794Z/comparison.json) · [32 项逐句实测](C:/Users/26349/Documents/SkillStudioDev/contrib/avcheck/quality/cross/2026-12-12T19-01-33-794Z/players.json)

## 两线修前的工作台与验收器


本轮交付可以当场试听、修改、取消和重开的配乐及音效。八份配乐参考覆盖四种编配、两组和弦。12 份整曲对照已配平响度，浏览器能随机呈现七道匿名题。真人流派和情绪识别率待测。[试听工作台](http://127.0.0.1:49336/) · [盲听入口](http://127.0.0.1:49336/blind) · [本轮接口、来源、作品、通过与失败清单](QUALITY.md)

| 本轮实测 | 结果 |
|---|---|
| 四个音效按钮 | 两种材质下 20/20 达到目标方向并保护其他声部。针对“前面那一下还挺好”，修复后两份起音前 120 ms 逐样本保留。 |
| 指选边界 | 100/100 次窗内产生变化，选区外和其余九种声音保持原样。 |
| 本机 CPU 模型 | 音效 14/18、配乐按原尺度加一组新和弦 5/8。初学者说“碰一下就收住”仍可能被理解成延长。“悠闲对话”的爵士和蓝调各有实际可听编配，两句都漏掉“悠闲”。 |
| 原验收器 | TypeScript 通过，8 个独立测试通过，正常矩阵 15/15，注入故障 21/21。完整门槛命令仍返回 2，保留失败与未测项。 |
| 两邻线原量表 | 种子 18473、16 kHz、同一批 32 项。配乐 17/18 对输出相同，续改 1/4 通过，音效 2/10 通过。本次独立复测未观察到八个已记录核心源码的变动。 |

配乐与音效后续交接使用一条命令。它直接加载两线实际目录，输出时间戳、源码路径与 SHA-256、原话、修前／当前失败向量，保留当次 WAV 和全量逐句测量。原有 32 项的阈值、采样率、种子与输入沿用首轮。文件夹内的量表、版本和本轮补充实验见 [QUALITY.md](QUALITY.md) 与 [最新交叉记录](C:/Users/26349/Documents/SkillStudioDev/contrib/avcheck/quality/cross/latest.json)。

```powershell
node --import tsx contrib/avcheck/recheck.ts --gate
```

下文保留首轮时间点的验收记录。本轮测得的 CPU 模型口语结果、试听刺激 LUFS 与真峰值，以及初学者局部编辑结果以上表和 QUALITY.md 为准。

## 首轮玩家说法与 SDK 输出

2026 年 12 月 13 日，本机种子 18473。首轮把工程参数当成了玩家提问，本轮改为让普通玩家描述场景、风格和感觉。当前离线配乐在 18 组单项改意图的对照中，有 17 组得到逐样本相同的完整音轨。可直接对照同一场悠闲对话提出的两种要求。[要求爵士的结果](C:/Users/26349/Documents/SkillStudioDev/contrib/avcheck/player-bgm-a.wav) · [要求蓝调的结果](C:/Users/26349/Documents/SkillStudioDev/contrib/avcheck/player-bgm-b.wav)

## 初学者的实际入口

打开 [听着改](http://127.0.0.1:49336/)。配乐可以用一句话生成候选，再听原版、听改后和采用。音效可以先挑脚步、接触、飞过或冲出，再在真实波形上圈出想改的一段。选“这段轻一点”能立即试听。选区也有键盘入口。

Chrome 实测完成了文字配乐候选、采用、保存，切换音效后通过键盘选开头、试听并放弃，再用鼠标圈选 0.048 至 0.416 秒、局部试听、采用和重新打开。键盘选区外的 PCM16 全部相同。打开已保存配方重新合成后，整份 WAV 与采用版逐字节相同。[浏览器实测](C:/Users/26349/Documents/SkillStudioDev/contrib/avcheck/player-visual.json) · [可继续编辑的音效配方](C:/Users/26349/Documents/SkillStudioDev/contrib/avcheck/player-edit-sfx.json)

## 玩家语言实测

| 实验 | 观察 |
|---|---|
| 配乐风格 | 6 组固定情绪与用途、只换风格，6 组输出相同。悠闲对话的爵士版与蓝调版均长 24 秒，16 kHz 双声道浮点 PCM 的 SHA-256 相同。 |
| 情绪 | 6 组中 5 组输出相同。第一次走进陌生地方、摇滚配乐的“充满期待”与“有点紧张”产生不同音轨。听众能否识别目标情绪尚未盲测。 |
| 用途 | 6 组固定风格和情绪、只换用途，6 组输出相同。素材覆盖聊天、关键回合、叙事、探索、等待和追赶。 |
| 配乐接着改 | 从同一已采用曲子继续提 4 种要求。“别换曲子，就是他们聊天的时候音乐有点盖住声音，轻一点”保留音符和节拍，整段 RMS 下降 3.10 dB。其余 3 句没有产生可听改动。 |
| 音效接着改 | 10 句中 2 句同时满足要求的变化和其他声部保留。“脚步再轻一点，别吵醒旁边的人”下降 4.20 dB，“飞过去的那声音轻一点”下降 2.90 dB。4 句改变了指定声音，也误改了另一个声部；4 句要求提早收住或延长尾巴，实测尾段占比没有变化。 |

播放器使用实际 SDK。语言验收逐条保留原话、随机搭配、音轨时长、指纹、未解析子句、声部保护与听感复核状态。仅对输出不同的配乐报告可听变化；风格正确性、情绪辨识率仍待玩家复听。[玩家结果](C:/Users/26349/Documents/SkillStudioDev/contrib/avcheck/players.json)

## 验收器与接口实测

| 范围 | 通过 | 失败 | 未测 |
|---|---:|---:|---:|
| 正常矩阵，5 种玩法条件 × 24、30、60 fps | 15 | 0 | 0 |
| 注入故障，要求命中指定探针 | 21 | 0 | 0 |
| 公共离线候选编辑器，24 段两轮对话 | 15 | 21 | 12 |
| soundfx 字段、局部 PCM、重复渲染等 | 9 | 5 | 0 |
| music 曲谱、整圈 PCM 与字段回归 | 19 | 0 | 0 |
| mixlab 事件、双声道、叠层、真实联播及字段回归 | 11 | 6 | 0 |
| effectkit 所选图层、实际指令时序与字段回归 | 12 | 0 | 0 |

公共编辑器的 12 个未测项需要音乐配方编辑入口。其他 21 个失败包括忽略指定变更、把否定解释成肯定，以及从已有状态继续修改时报没有变化。接口回归覆盖 32 组种子控制的多子句参数对照，技术数值只在这一层出现。四个模块执行了 62 项，51 项通过、11 项失败。全量机器结果包含复制测试时可核对的源码 SHA-256。[检测明细](C:/Users/26349/Documents/SkillStudioDev/contrib/avcheck/measured.json) · [公共候选测试输入](C:/Users/26349/Documents/SkillStudioDev/contrib/avcheck/dialogues.json)

固定条件下，演员 19 在 0.625 秒触及演员 42。30 fps 校准画面的首个活动帧为 19，音效第 15003 个零基样本越过检测阈值，画面比声音晚 8.21 ms。注入 90 ms 声音延后，同一帧变成画面先到 81.79 ms。同频遮蔽把前景频带余量降到 −6.02 dB。有限片段开头或结尾补一个零仍能抓到紧邻的截断跳变。交换演员站位后，仍以稳定演员 ID 和实际接触为准。目标移出场地，内核在原主拍返回目标 −1 的地面反馈。修正前错误放了接触音，修正后 24、30、60 fps 均无演员接触音。

联播实测串起真实 WASM、mixlab 的事件展开、soundfx 的局部 PCM、music 的立体声、mixlab 增益及让位后的声部、effectkit 的实际指令。相同主拍换轻盈和沉稳的配乐，单独保留了两种立体声版本。重新打开现有工程及独立旁车，重新展开事件、编译效果、合成声音，72,000 个样本／声道与 90 个活动度样本逐值相同。[轻盈配乐联播](C:/Users/26349/Documents/SkillStudioDev/contrib/avcheck/ensemble-flow.wav) · [沉稳配乐联播](C:/Users/26349/Documents/SkillStudioDev/contrib/avcheck/ensemble-weight.wav) · [联播工程](C:/Users/26349/Documents/SkillStudioDev/contrib/avcheck/ensemble-flow.skillproject) · [联播配方](C:/Users/26349/Documents/SkillStudioDev/contrib/avcheck/ensemble-flow.json)

## 帧率、延迟与限制

AMD Ryzen 9 8945HX，Node v24.13.0，Windows，Headless Chrome 158，禁用 GPU。纯 CPU 渲染三秒校准片段 24 次，本次 P95 4.94 ms，预算 100 ms。FFmpeg astats 对原版 24 kHz PCM16 WAV 独立复读，72,000 个采样，峰值 −7.995858 dBFS，整段 RMS −30.054686 dBFS。

首版每次解码并直接跟随跳动的输出时钟，三个 30 fps 对照分别缺 2、7、12 帧。改为预解码，启动时对齐音频输出时钟，期间逐帧记录时钟偏差。原版 24/30/60 fps 复测实际到达 72/90/180 帧，三项 30 fps 对照均到达 90 帧。最大时钟偏差 1.22 ms。首次点击到排程提交 170.7 ms、到第一帧 282.7 ms，超过本线的 100 ms 与 250 ms 预算。后五次提交 0 至 0.1 ms、到第一帧 114.3 至 127.3 ms。[改前到帧记录](C:/Users/26349/Documents/SkillStudioDev/contrib/avcheck/browser-before.json) · [改后到帧记录](C:/Users/26349/Documents/SkillStudioDev/contrib/avcheck/browser.json)

尚未实测通用模型的跨域意图分派、真实玩家的流派和情绪盲辨、扬声器到屏幕的物理延迟、LUFS／真峰值、主视口合成和遮挡后的像素，以及发布版将四类配方装入同一文件的往返。音效口语验收采用频带余量、整段响度方向、尾段／起音能量比例和保护声部，有歧义的听感保留给听众判断。作品帧活动度和浏览器绘制回调的观测层次分别列出。

## 交接与复现

| 文件 | 用途 |
|---|---|
| index.ts | inspectEdit、inspectTake、compareTakes、timingBudget，可接独立适配器 |
| players.ts、corpus.ts | 初学者配乐和音效的听感方向测试；公共候选两轮测试和答案 |
| neighbors.ts | 四个相邻 SDK 的只读适配、组合输入、磁盘重开 |
| fixture.ts、controls.ts、run.ts | 校准信号、故障注入、机器报告与试听导出 |
| check.test.ts、tsconfig.json | 独立测试、类型检查 |
| example.skillproject、example.score.json、audition.ts | 从空工程经候选采用得到的样例、原创伴奏参数、单独重开试听 |
| listen.html、player-api.ts、listen-test.mjs、waveform.ps1 | 初学者 A/B 试听、真实声音入口、点击与键盘实测、固定版本的波形组件安装 |
| preview.html、serve.mjs、browser.mjs | 本线 49336 端口和作品帧率、延迟对照 |
| README.md、RESULT.md | 来源、复用、授权、阈值和交接记录 |

复用现有 Node、tsx、zod、TypeScript、playwright-core、Chrome 与 WASM。WaveSurfer 仅展开至本线 C 盘目录，保留 BSD-3-Clause 原许可。所有 WAV、配方输出、缓存与原始量测位于 C:/Users/26349/Documents/SkillStudioDev/contrib/avcheck/。四模块实现、模型服务和工程公共协议由各自团队维护。

从 SkillStudio 根执行如下命令。类型检查和 8 个独立测试通过。最后一条在当前实现上正确返回 2，失败项保留在机器报告中。运行播放器的命令与组件来源见 [README.md](README.md)。

```powershell
$env:TSX_DISABLE_CACHE='1'
node_modules/.bin/tsc.cmd -p contrib/avcheck/tsconfig.json
node --import tsx --test contrib/avcheck/check.test.ts
node --import tsx contrib/avcheck/run.ts 18473
./contrib/avcheck/waveform.ps1
node --import tsx contrib/avcheck/listen-test.mjs
node contrib/avcheck/browser.mjs
node --import tsx contrib/avcheck/run.ts 18473 --gate
```

主入口接线建议沿用已存在的“说一句 → 可取消候选 → 采用”。将同种子、同场景的玩家原话交给实际规划器，用 players.ts 的整圈 PCM 对照与已收集的否定句做回归。对画面指选的一声传稳定 ID 和选区，使用 soundfx 的事件／区间编辑接口。在播放器接入当前工程的视听配方时，由公共 Session 统一管理采用和取消，再复跑存档重开。此轮候选 UI 保存的是可独立重开的声音配方。
