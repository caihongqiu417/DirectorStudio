# listen 实测交接

**七项声音意图均可实际试听。** 参考修改通过 7/7，不做修改通过 0/7。每项给出两句玩家说法，独立命令行对照为 14/14 和 0/14。这里测的是指定修改产生的声音和改动范围。玩家听辨、长期疲劳和自由语言模型准确率尚无样本。

## 接口与接线

| 入口 | 数据与行为 |
|---|---|
| index.ts 的 auditionTake(project, engine, bind?) | 只读 Project，用 score.fromProject 间接调用 sdk/kit.ts 的 buildSequence。用 compileScore 的 audio 行取得出手帧。每次施放按 shot 取首次有效非次级实体接触，量化到首个包含它的作品帧。保留施放分组及实体编号。bind 可提供宿主实际出手挂点。 |
| render(take, voice) 与 pcmWav(samples) | 研究短段上限 60 s，返回单声道 48 kHz 的出手、确认、伴奏、合成轨及样本峰值。pcmWav 在 Node 写入有符号 16 位 PCM，超量程报错。对已编译的这段输入可确定性重放。 |
| assess(goal,take,base,candidate) 与 grade(trials,take,base,submission) | 评分读取分轨样本和参数范围，允许等效数值。未知字段、非法值、漏答和越界修改均可定位。当前七题使用带接触的六连发参考片，其他时序需为测量窗重新标注。 |
| player.ts 与 serve.mjs | 盲听、同窗 A/B、分段重听、试听编辑、采用与放弃、音色导入导出、听辨记录。只在本地工作，不收集身份信息。音色侧车与工程可分别重开。 |

主会话可将文档中的“玩家一句话／改哪一层／保持哪一层”用于声音积木。现有 `Skill.sound` 提供 glass、wind、pulse、off，`Skill.volume` 是整招音量。编辑这两项沿用 `modify` 与 `Session.propose`、确认/取消及组锁。音区、起音、乐器和让位参数目前属于研究配方，直接塞入 Skill 会违反 strictObject 校验。

实时入口是 app/index.tsx 调用 Sound.cue，成片入口是 app/movie.ts 逐帧调用 playCues，两者跳过 behavior 层。playCues 用释放间隔排每一发，通过音色、权重、噪声和振荡器构造起势、出手和碰响。实时入口以当前音频时钟调度，过时事件可能被夹到现在；录像使用 48 kHz 单声道 OfflineAudioContext。contrib/score 的 audio 行是单次出手，持续为零；collision 信号另记帧与目标。take.between(previous, frame) 适合前播通知，倒拖定位后应等明确试听才重发。行为层、免疫、次级接触、地面终点各需明确自己的声音语义。

**建议主工程补丁。** 在实时与录像共用的事件规划处先按施放、shot、实际结果与时间收集事件。需要省略密集确认声时，显式规定作品时间上的间隔、选取和权重，两条播放路径复用。若设计另要地面爆开声，给它独立事件。音频消费运行结果，工程编辑仍经 Session.propose。此次公共文件交接为建议。

## 从实际编辑到试听

1. 新建空 Session，提出一招、采用，然后编辑为六发直线、首发 0.55 s、间隔 0.275 s、音量 0.49。文件 hit.skillproject 通过 projectSchema 重新打开。首发挂点按 score 的默认身高估计，实拍宿主可传 bind。
2. 保持首位演员，两个对手移到范围外，预览候选并保存 miss.skillproject，再对原会话执行取消。原位 4.1 s，换位 4.2 s，作品 30 fps。出手帧均为 17、25、33、42、50、58。原位接触帧为 31、46、48、62、64、79，对应目标 2、3、2、3、2、3。换位后零次有效接触，出手仍有六次。
3. 在 Edge 从第 31 帧附近听 A，经键盘作答。改变发音方式并放弃，第二次采用，保存 edited.voice.json，刷新页面后导入为候选，再放弃。切换落空站位并播放全段。探针核验控件状态、试听启动、文件回读和浏览器异常。自动点击产生的答案不计入玩家成绩。

## 结果

| 题 | 测量口径 | 指定修改相对原版 |
|---|---|---|
| 沉稳 | 单独出手音第 52–129 ms 的正向过零频率代理；前 80 ms 内短窗 RMS 峰时刻 | 频率约 0.476 倍，峰晚 42 ms |
| 轻盈 | 相同音符、相同窗口 | 频率约 1.505 倍，峰早 6 ms |
| 让落点突出 | 第 31 帧起 90 ms 的出手与伴奏合轨 RMS，确认轨逐样本检查 | 旁声 −12.00 dB，确认轨未变 |
| 出手前呼吸 | 首发前 100 至 20 ms 的全混音 | 原版有声，修改后窗内样本为零；出手轨逐样本一致 |
| 六发略有区别 | 隔离六个出手的正向过零频率，在约 10 音分宽度上分组 | 六个不同组，最高到最低相差约 80.2 音分 |
| 敲击改拨弦 | 等长单音 RMS，起点至 130 ms 的归一化相关 | 能量差不足 0.001 dB，相关 0.0244，发音基频设定保持 |
| 只收尾音 | 只听出手后 195–275 ms | 窗内归零，确认和伴奏逐样本一致 |

report.json 记录每项检查、原声负控、文件 SHA-256 以及窗内数字。仪表将零振幅的对数显示封底为 −200 dB。这里的 RMS、过零率、起音峰和采样差都对应本试听器。不同乐器的谱形会影响过零率；准确认高和主观响度还要用相应模型与听众复核。

### 发现并修正的第 17 帧问题

初版同时打开“出手前留白”和“接触旁声让位”时，两者共享增益曲线，首发前伴奏恢复的 10 ms 衰减也乘到了第一发。run.ts 以旧公式复现相同错误；相对只开让位，出手头 10 ms RMS 降了 2.38 dB。修订后伴奏留白与接触让位各自生成曲线，测得出手差 0.00 dB。保留了完整的 [修正前](C:/Users/26349/Documents/SkillStudioDev/contrib/listen/gap-before.wav)和[修正后](C:/Users/26349/Documents/SkillStudioDev/contrib/listen/gap-after.wav)。独立回归还验证落空时打开让位对全混音无影响。

### 现有宿主的两项边界

- 将两次主接触放在 1.001 s 和 1.025 s，均落入 30 fps 第 31 帧的同一音频调用窗。单窗排两次与仅排第一次的最大样本差约 3×10⁻⁸。拆开两个调用窗后与原单窗的最大差约 0.3483（满刻度为 1）。源码的 find 每窗只消费首个非次级接触，相同事件列表的试听结果会受调用窗影响。此项是构造的密集事件试验，六发样例中的两次接触没有挤入同一帧。
- 单独注入同一时刻、相同位置的两个对照输入，target 为 −1 或 2 时，现有碰响的最大样本差约 10⁻⁸。公共实现没有按目标有效性区分这两种输入。本轮真实换位工程返回空 contacts，未出现伪确认声。host-report.json 保存两组测量，host-hit.wav 与 host-miss.wav 来自实际 WASM 结果和宿主合成器。

## 复现、文件与限制

环境为 Windows、Node 24.13.0、TypeScript 5.9.3、tsx 4.21.0、Zod 4.3.6、esbuild 0.27.4、Playwright Core 1.58.2、Edge 159.0.4402.55。使用项目自带 WASM 和 CPU 合成。探针使用独立无界面的 Edge、禁用 GPU，缓存写入指定 C 盘目录。ffprobe 复核拨弦 WAV 为 pcm_s16le、48000 Hz、单声道、4.100 s。命令见 [README](./README.md)。

| 文件 | 用途 |
|---|---|
| EVIDENCE.md、README.md、RESULT.md | 一手资料、许可、术语映射、运行方式及交接 |
| fixture.ts、listening.json | 可复现的候选工程编辑、可编辑原始音色和七组双说法 |
| index.ts、assess.ts、grade.ts | 事件采集、原创 CPU 音频渲染、PCM 写出、声学测量及文意评分 |
| run.ts、player.ts、player.html、serve.mjs | 音频及单页输出、试听编辑器和 49331 预览 |
| listen.test.ts、tsconfig.json、probe.mjs | 数据与编辑回归、独立类型检查、真实浏览器与宿主声音探针 |
| C 盘的 hit.skillproject、miss.skillproject、edited.voice.json、试听.html | 可重开工程、实际编辑过的音色和可离线操作的页面 |
| C 盘的 reference、flow、weight、focus、breath、repeat、string、short、relocated、gap-before、gap-after、host-hit、host-miss.wav | 十三段真实声音。研究配方、回归对照和工作台声音各自有明确来源 |
| C 盘的 report.json、host-report.json、prompts.json、evaluation-template.json、reference-answers.json、submission-result.json、unchanged-result.json | 逐题与宿主测量、语言输入与正负控制；最后一份为负控运行的留档 |

**已通过。** 六组独立测试，覆盖 24/30/60 fps、换位、免疫、静音、候选取消/采用、可重开、样本确定性、作用域、反向修改与多余题号。类型检查、实际浏览器操作和端口 HTTP 200 均通过。负控命令按预期返回退出码 1。首次独立启动评分器曾因循环加载挂起，移出共享输出路径后，正负控分别以 0 与 1 返回。

**验证边界。** 试听器是离线 PCM，可提供同窗重听与真实响声。当前设备上的主观听感没有人工评分。14 句是小型人工标注对照集，配方正控能验证接线和措辞覆盖；它不能量出模型对新用户的语言泛化。动态换音乐段、空间音频、多角色实时抢占优先级、长期疲劳和主工程导出编码后的听感仍待实评。
