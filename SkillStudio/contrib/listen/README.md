# 星织 · 声音意图听辨

打开[本机试听页](http://127.0.0.1:49331/)，选一题，听 A 和 B。两版共用同一段六连发，修改的是出手音色、旁声让位、留白、逐发变化、拨弦方式或尾音。可以换到首次出手或首次接触前后的同一帧段再听。顺序每次打开随机，也可以答“听不出”。

下半页可以实际改音高、尾音和发音方式，试听原版与候选，采用、放弃、保存或重开音色。换位后重听落空。所有操作可点选；Tab 定位，Enter/空格触发按钮，方向键调节选框和滑条。保存按钮通过浏览器下载 JSON。

设计师可先读[中文证据与玩家话语映射](./EVIDENCE.md)，接入与本轮数字见[实测报告](./RESULT.md)。可独立编辑的题目和音色在 [listening.json](./listening.json)，真正的工程创建过程在 [fixture.ts](./fixture.ts)。

## 在本机重跑

以下命令从 SkillStudio 根目录执行，沿用已安装的 node_modules 与 public/runtime.wasm。run 生成离线 HTML，两份能在工作台重开的 .skillproject 和 WAV。独立预览服务仅监听本机 49331；服务已运行时可直接刷新。

```powershell
Set-Location D:/Cdev/DirectorStudio/SkillStudio
node --import tsx contrib/listen/run.ts
node --import tsx --test contrib/listen/listen.test.ts
node node_modules/typescript/bin/tsc -p contrib/listen/tsconfig.json
node --import tsx contrib/listen/probe.mjs
node contrib/listen/serve.mjs
```

[离线试听页](C:/Users/26349/Documents/SkillStudioDev/contrib/listen/试听.html)可以直接双击打开。先听[原声](C:/Users/26349/Documents/SkillStudioDev/contrib/listen/reference.wav)，再听[轻盈](C:/Users/26349/Documents/SkillStudioDev/contrib/listen/flow.wav)、[沉稳](C:/Users/26349/Documents/SkillStudioDev/contrib/listen/weight.wav)和[换位落空](C:/Users/26349/Documents/SkillStudioDev/contrib/listen/relocated.wav)。宿主声音另存为[工作台原站位](C:/Users/26349/Documents/SkillStudioDev/contrib/listen/host-hit.wav)和[工作台换位](C:/Users/26349/Documents/SkillStudioDev/contrib/listen/host-miss.wav)。两套合成器各有自己的音色，比较修改时在同一套里选 A、B。

## 用一句话测候选生成器

把输出目录的 prompts.json 交给待测的人或生成器，附下表的字段说明。以题号为键交回 JSON，例如 `{"q01":{"registerHz":184,"attackMs":56}}`。漏答和多余题号单列。每题有一句要求，判分同时检查改动方向、声音分轨和越界修改。两种说法可以给出不同数值。评测不调用模型服务。

| 补丁字段 | 含义、单位和范围 |
|---|---|
| registerHz、attackMs、tailMs | 出手基频 75–1000 Hz，起音 2–100 ms，总发音时长 100–650 ms |
| instrument | mallet 为敲击模态，pluck 为拨弦激励 |
| gapMs | 首发前的伴奏空隙 0–220 ms |
| duckDb | 有效接触附近的伴奏和出手轨增益 −24 至 0 dB |
| variationCents | 逐发音高偏移幅度 0–48 音分 |
| bedLevel | 背景声部线性电平 0–0.15 |

```powershell
$listenDir='C:/Users/26349/Documents/SkillStudioDev/contrib/listen'
node --import tsx contrib/listen/grade.ts (Join-Path $listenDir 'reference-answers.json')
node --import tsx contrib/listen/grade.ts (Join-Path $listenDir 'evaluation-template.json')
```

第一条是已设计好的正控，第二条维持所有原声，预期以退出码 1 报告 0/14。实评时替换为待测回答的路径。submission-result.json 保存逐题的物理量、改动范围、结果或输入错误。
