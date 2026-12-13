# 制作记录与复现

[四人群戏《半块糖饼》](ferry.md) 包含逐镜意图、自动写词、四种声线、调度前后对照、界面改戏及复现步骤。

最新的[《钟响之后》原稿、改稿、放映与复测](cinema.md)包含人物迎步、落空、格挡、对白停顿和听者反应。另见[海港演员与《周五》](harbor.md)、[编剧对照](writer.md)、[技能换招](skill-audit.md)。下文为首版棋偶演员的历史数据。

2026 年 12 月 12 日在 Windows、RTX 5070 Ti Laptop GPU 12 GB、Node 24.13.0、Chrome 和 FFmpeg 9 的环境下验证。机器上还有其他模型和工程任务。保留单次读数，未把并行负载下的耗时当成稳定基准。

## 两种结果

- **模型直接演出**　从空白页给出回家的剧情，用“＋”加入工作台截图和第一轮录制，再取视频中三个时刻。Qwen3-VL-2B-Instruct Q4_K_M 配 Q8_0 投影器得到画面描述、台词和动作。模型识别了两位人物和蓝色魔法，把石桥看成了广场。制作耗时 11.899 秒加系统语音 1.307 秒，得到 507 帧、16.9 秒，台词未经手改。[原速视频](reference-auto.mp4) · [带参考图的作品](../examples/reference.take.json) · [模型原始观察和六镜](media.json)
- **人工改戏后配音**　原始[生成结果](../examples/moon.take.json)最后多出一道技能，反转也提前了。调整了设定约束和对白，先出[系统配音练习](../examples/letter.take.json)，再换成两名 Qwen3-TTS 预置声音。电影版有人工修词和排镜，不能代表 2B 模型一次生成的水平。[《回信》含字幕和配乐](Moonbridge.mp4) · [可编辑作品](../examples/moonlight.take.json)

《回信》共 437 帧、14.57 秒、30 fps。浏览器用真实画布逐帧导出 1280 × 720 的 VP9 和 Opus，再转 H.264 与 AAC 方便播放。机位练习为同一作品的实际 960 × 540 视口逐帧缓存。可用这些视频分别核对。

| 影片 | 复核点 |
|---|---|
| [固定全身](moonlight-wide.mp4) | 第 73 帧开始走近，第 165 帧转为惊讶，第 235 帧起势 |
| [反面全身](moonlight-reverse.mp4) | 同一时间表看两位演员的方向、步幅和施法前后的手臂 |
| [成片机位](moonlight-auto.mp4) | 第 251 至 261 帧附近的光效和对方迎招，第 283 帧转格挡，第 357 帧说出回信 |
| [初始横向间距增加 22%](moonlight-spacing.mp4) | 保持对白、动作和帧率，拉远全身机位容纳两人。不可直接据此推断命中 |

## 复看与修改

1. 第一轮连续播放时，第 15 帧附近开始出现头部偏转，之后演员会整圈转头。检查动画混合器发现，原轨道采样值不变时可能不再写回，附加转角累积到下一帧。现在先恢复上次基础四元数，再采样、叠加注视和说话姿势。回到第 0、15、78、120、180、251、305、405 帧，跳转前后逐通道比较，最大差 1/255。[检查记录](checks.json)
2. 全身景法师帽尖曾出框，拉远机位并上移构图。读取走路原片两脚的脚尖与踝轨道，改为承重时段近匀速移动。技能动作原片约第 9 帧手伸到最远，调整前后段速度，使推出时刻接近音效的 0.55 秒。实际接触、伤害、地形导航和布料未在预览里模拟。口形由声音能量驱动，未区分音素。
3. 直接 WebGL 回放的一次压力测试中，548 个作品帧只观察到 392 个画面更新。改成默认缓存成片后，两轮带声放映的浏览器统计分别丢 3 帧和 8 帧，均为 437 帧片段。导出的文件可解码出完整 437 帧。缓存去掉了推理与 WebGL 逐帧计算造成的播放等待，终端仍可能因解码、显示和并发负载掉帧。
4. 续演一度照搬前六句，另一次模型只安排一人表演。缩短旧对白、将新剧情放到最后，重复时去掉历史重试，单人独白时给未指定镜头重排轮次。复测追加到十二镜后，要求第十镜确认出发时间，模型写出“明天天亮时出发，能行吗？”。总时长减少 11 帧，另 11 镜声音逐字节一致。[续演记录](continued.json)。小模型仍可能忽略细节、重复语义或误读关系，重要结局建议直接改词。
5. Qwen3-TTS 0.6B CustomVoice 的 Vivian、Dylan 逐句生成，含加载和退出共 252.999 秒，加载约 20.4 秒，PyTorch 峰值预留 2238 MiB。整段可重复本地播放，无需再次合成。画面中的表演仍是风格化低多边形动画，技能有示意表现，距离成片级真人表演、音素口形与多场景自动调度还有差距。

## 复测命令

在 NpcSandbox 中运行 `npm.cmd ci`，再用 `npm.cmd start` 启动工作台。在第二个终端执行以下命令。复拍会更新本目录同名视频和测量记录。首次在空机器上做推理需要按 [README](../README.md) 配模型。

```powershell
npm.cmd test
node examples/engine.mjs
node review/ui.mjs --model
node review/continue.mjs
node review/check.mjs
node review/run.mjs examples/moonlight.take.json
node review/verify-film.mjs examples/moonlight.take.json
# 仅在浏览器没有直接导出 MP4 时执行
ffmpeg -i review/tmp/export.webm -c:v libx264 -crf 16 -pix_fmt yuv420p -c:a aac review/replay.mp4
node review/run.mjs examples/reference.take.json auto
```

`review/media.mjs` 使用 review/tmp/start.jpg 和 review/tmp/letter-auto.mp4。先执行 ui.mjs 得到第一张图，再设置 NPC_OUT 为 review/tmp 并执行 `node review/run.mjs examples/letter.take.json auto`。抽帧后在界面提交并回读实际结果。模型采样和运行负载会改变台词与耗时。

本机 17 项 Node 测试通过。存在同仓库的星织时可跑 `node review/catalog.mjs`，实测从空项目建立技能“明月”，读入并指定动作。另在 SkillStudio 下运行 `node --import tsx --test ../StudioBridge/stage.test.mts`，联调六项通过，包括换位、跨高差和未绑定技能拒绝。

[Unity 6.2](../adapters/Unity/README.md) 和 [Unity 技能桥](../adapters/SkillStudio/README.md) 在隔离工程实际播放过，真实服务单镜重配后保留其余五句，也验证了技能排入时间与保留手排记录。[UE 5.8.1](../adapters/Unreal/NpcStage/README.md) 在空工程编译，NullRHI、NoSound 下两项自动化通过。UE 还未在有声场景验收网络请求、音画延迟和角色表现。两个引擎的实际动画质量都取决于接入方的角色与动作。
