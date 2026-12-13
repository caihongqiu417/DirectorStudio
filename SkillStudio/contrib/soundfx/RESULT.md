# 声音研发实测与交接

## 补测一轮 · avcheck 口语调音

本次以 [players.ts](../avcheck/players.ts) 的 runPlayerCases 原函数调用实际 SDK，输出只写本线 C 盘目录。修前 recipe.ts、synth.ts 与 avcheck 冻结哈希一致，按种子 18473 现场重跑为 **2/10**，与 cross-baseline.json 的逐句数值、保护结果和通过向量一致。旧 JSON 少了第八条后来补记的 preserveAttack 标记，本次也按 [quality.ts](../avcheck/quality.ts) 单独核了前 120 ms。

| 原验收路径 | 本次实测 |
|---|---|
| 16 kHz，0.8 秒，水晶，种子 201 | **10/10**。原句顺序的整声 RMS 变化为 −4.31、−5.97、−2.90、+2.96、+2.74、+2.92 dB。后四句尾段／起音比变化为 −4.24、−2.95、+1.34、+1.84 dB。保护声部 PCM 全部相同 |
| 1.2 秒，水晶 24 kHz / 201，木头 44.1 kHz / 1821 | 文字直调 **20/20**，经 avcheck 的 editSelection 绑定声部 **20/20**。其他九种声音逐样不变。两套接触提前 180 / 80 ms，出手提前 190 / 120 ms，法阵延长 170 / 180 ms，落空延长 200 / 320 ms。八种收尾对照的起音前 120 ms 不变 |
| avcheck 的 14～147 ms 圈选，24 kHz，两个种子 × 十事件 | 文字“响一点” **20/20** 窗内差值大于 1e−6，窗外逐样相同，其他九种 PCM 哈希一致。本次只复测文字操作 |
| 旧 model-sfx.json 中额外八句，指定事件后走本地解析，24 kHz / 609 | 8/8 达到声学目标并保护其他事件，含三句保留原样。沿用 10 ms RMS 窗相对峰值 −40 dB 的可听终点、至少 20 ms 移动和响度方向超过 1 dB 的原条件。这组只评声音，没有重新生成模型答案 |

旧 model-sfx-iteration2.json 把“结束得再利索些”判为 long，旧 model-sfx.json 为 keep。此次没有启动模型，原模型成绩仍为 14/18。新的本地解析识别出手结束阶段的收短意图，在事件内 120 ms 后将参考衰减从 460 改到 184 ms，反射量从 0.36 降到 0.216。实测木质出手提前 120 ms 停止，前 2880 个样本保持相同。原速听审时两次出手音头相同，第二次气声收得更快。[出手修改前后](file:///C:/Users/26349/Documents/SkillStudioDev/contrib/soundfx/cross/release-ab.wav) · [对应配方](file:///C:/Users/26349/Documents/SkillStudioDev/contrib/soundfx/cross/release.sfx.json) · [逐句结果及源码哈希](file:///C:/Users/26349/Documents/SkillStudioDev/contrib/soundfx/cross/results.json)

修正按动作指向、否定保留、现状评价和目标方向拆解。相同收尾意图不会重复缩短。飞行、法阵和护盾在固定长度内预留释放包络，给余音的伸缩留下空间。下方首轮 WAV 和性能表保留首测版本，本轮对照在 cross 目录。已有 `designSfx` 调用仍兼容。主线可用 `planSfx(text,base,{kind:'release',range:{start:.14,end:.32,relative:true}})`，只预览返回的 recipe，将 unresolved 原文给玩家复核。edits 可交给现有手调或模型补丁流程。试听页的细调范围也约束口语修改。新增两组独立回归后 10/10 通过。

Chrome 159.0.8154.58 的第一次回车预览超过测试的 4 秒等待时间。未改时限或断言，原命令重跑通过，含跨声部指令拒绝、无主语指令只改所选声音、放弃、保存、重开。未定位首次超时原因，实时响应仍需主线复核。

**待接力**　avcheck/assist.ts 的 localSound 直接把模型分类交给按钮逻辑，当前不会自动使用 planSfx。建议上层保留原模型答案与本地分析，方向冲突时显示两版供选择，不能把本地 8/8 计作模型通过。无法判定的修饰语会出现在 unresolved 中，包含一些仅用于交代场景的子句。调用端仍须提供选中事件、相同基准的时间窗及宿主时长，短于 120 ms 的声音没有可供默认保护起音后再修改的余音。主工作台接线与真人听审留给原主线。

在 SkillStudio 下复跑。cross-check.mjs 调用原量表，读取现有 avcheck/quality/model-sfx.json 的补充语料，按原指标测量，使用同目录 decay.ts、scoped-sfx.ts、fixture.ts。无需推理服务，不运行会写到邻线目录的 recheck.ts。只在本线归档声效结果。

```powershell
$out='C:/Users/26349/Documents/SkillStudioDev/contrib/soundfx'
$env:TSX_DISABLE_CACHE='1'
node --import tsx --test contrib/soundfx/soundfx.test.ts
node --import tsx contrib/soundfx/cross-check.mjs $out
node contrib/soundfx/listen.mjs $out
node contrib/soundfx/listen.test.mjs $out
```

## 首轮交付记录

2026-12-13，独立目录 `SkillStudio/contrib/soundfx`。可直接导入 [index.ts](index.ts)。公共源码、工程格式、依赖树和服务均未改动。

## 先听

输出根目录为 `C:/Users/26349/Documents/SkillStudioDev/contrib/soundfx/`。录音为 48 kHz、单声道、16 位 PCM WAV。可直接打开 [试听间](file:///C:/Users/26349/Documents/SkillStudioDev/contrib/soundfx/listen.html)。

| 录音 | 建议听法 |
|---|---|
| [AB-matched.wav](file:///C:/Users/26349/Documents/SkillStudioDev/contrib/soundfx/AB-matched.wav) | 前 2.6 秒轻盈水晶，后 2.6 秒沉稳青铜。两半分别实测 −28.5 LUFS |
| [AB.wav](file:///C:/Users/26349/Documents/SkillStudioDev/contrib/soundfx/AB.wav) | 保留力度差。A-flow 与 B-hold 原始响度分别为 −28.5 和 −24.6 LUFS |
| [edit-AB.wav](file:///C:/Users/26349/Documents/SkillStudioDev/contrib/soundfx/edit-AB.wav) | 第二遍只把接触相对整招 1.33～1.46 秒的部分换成木头，增益设为 −5 dB |
| [hit-miss.wav](file:///C:/Users/26349/Documents/SkillStudioDev/contrib/soundfx/hit-miss.wav) | 两次同一招，只换目标站位。接触声改为掠过声 |
| [layers.wav](file:///C:/Users/26349/Documents/SkillStudioDev/contrib/soundfx/layers.wav) | 主招叠法阵、位移、护盾与碎裂。主招增益 0.88，副层 0.33 |
| [events.wav](file:///C:/Users/26349/Documents/SkillStudioDev/contrib/soundfx/events.wav) | 每 1.4 秒开始一个事件，与下表顺序一致 |

## 方案依据和实际复用

- 阅读 Riot 声音设计师 Jayvon Rymer 在 [Thunder Roars](https://www.leagueoflegends.com/en-us/news/dev/dev-a-storm-is-brewing/) 对角色声音、节奏加重和出手与接触分层的说明。把两种性格落实到起势节拍、压力感、音高重心和余振。没有采样原作。
- 阅读 Riot [Clarity in League](https://www.leagueoflegends.com/en-us/news/dev/clarity-in-league/) 中的信息主次与减噪要求。本轮让飞行居后，接触以短促主拍标记，落空不加碰撞低鼓。叠层与换位作为复测。本文中的数值均为本项目实测。
- 阅读 Perry R. Cook 与 Gary P. Scavone 的公开 [STK Modal.cpp](https://github.com/thestk/stk/blob/master/src/Modal.cpp) 的频率比、阻尼、激励与混叠处理，以及 [Shakers.h](https://github.com/thestk/stk/blob/master/include/Shakers.h) 的随机碰撞、频率扰动和共振更新。复用建模思路，自写衰减模态、扫频带通、分簇碰撞和四路反馈反射。没有移植 STK 代码、系数表、波表、第三方音频或权重。
- 新增声音全部由本目录原创算法与参数从零合成，归此项目交接，无外部素材许可或二次修改项。只读复用本仓库 SDK、WASM 和已有开发依赖。未建立模型服务连接。

## 编辑和听审

1. 通过 Session 从空工程增加一个技能与两名演员。先提出静音再取消，验证保留原声。采用单发、直线、8 米每秒和 6 米范围，保存 `hit.skillproject`。再只将演员 2 的 z 从 0 调到 5 米并采用，另存 `moved.skillproject`。两次均重新解析后调用现有 createRuntime(bytes) 和 sample，原工程逐次比较保持不变。坐标右手系、Y 向上，固定演示挂点为 (−3.1, 1.1, 0) 米。
2. 在 30 fps 下两版第 24 帧出手。原位第 40 帧观察到主接触，内核实际时间 1.3315511075 秒，目标 ID 2。换位版没有演员接触，按第一次看不到上一帧飞行实体的第 46 帧即 1.533333 秒触发落空。这是按帧观测到的结束时间。单独保留 hit.wav 和 moved.wav。
3. 角色读法 A/B 另用 [example.json](example.json) 的受控时间轴，两版只改声音。脚步 0 秒、蓄力 0.09 秒、出手与飞行 0.81 秒、接触 1.33 秒，逐事件种子相同。首次两版蓄力听来都近似一阵风，碎裂在 events.wav 第 7 秒像连串音阶。初版留在输出的 v1 目录。重做后，A 的上行泛音听来较松，B 有短促递增的低频压力。B 降 3.9 dB 匹配试听响度后仍能区分。两版接触最大样本在 1.33573 与 1.33742 秒。
4. 二次复听发现飞行与落空轮廓过近。飞行增加间隔 109 毫秒的轻颤，落空保留单次下扫。碎裂改为早密晚疏的短脉冲，后半能听到细小散落。最终在叠层中接触仍是最大样本，位于 1.33573 秒。限定修改版的木质前段较钝，130 毫秒后恢复水晶余振。该处前后逐样比较通过。
5. 听审使用生成 WAV 的原速回放，工具内试听副本降采样至 24 kHz。响度、真峰值与样本比较均来自 48 kHz 原文件。没有做多人盲听或设备声压标定。

## 量测与通过项

Ryzen 9 8945HX，Node 24.13.0，FFmpeg 9.0.1 的 ebur128 真峰值，CPU 单线程生成。20 条 WAV 均通过格式、非静音和示例真峰值 ≤ −3 dBTP 检查，最高 −6.4 dBTP。完整数据及哈希见输出 review.json。下表每种事件按默认配方与默认时长生成，预热 3 次、换种子实测 20 次。耗时含整个缓冲区合成。

| 事件 | RMS dBFS | 真峰值 dBTP | P50 / P95 毫秒 |
|---|---:|---:|---:|
| charge 蓄力 | −28.81 | −14.0 | 15.52 / 16.77 |
| release 出手 | −27.20 | −10.4 | 4.50 / 6.06 |
| flight 飞行 | −35.06 | −21.7 | 5.27 / 7.95 |
| contact 接触 | −25.85 | −6.7 | 7.53 / 8.36 |
| miss 落空 | −31.46 | −16.4 | 2.72 / 3.01 |
| shatter 碎裂 | −33.13 | −11.7 | 8.67 / 10.55 |
| shield 护盾 | −27.07 | −11.4 | 7.46 / 10.05 |
| dash 位移 | −27.94 | −13.9 | 1.42 / 1.43 |
| step 脚步 | −31.32 | −14.6 | 2.25 / 2.86 |
| field 法阵 | −30.90 | −18.1 | 17.46 / 19.77 |

严格 TypeScript 检查通过。8 组自动测试全部通过，包括同长十事件、八种材质、六档采样率、参数极值、种子、静音、时间平移、参数补丁、窗口隔离、事件隔离、调节方向与错误输入。Chrome 158.0.8127.37 无 GPU 模式验证回车预览、对照、放弃、选择材质、键盘调值、采用、模型增量、错误提示、导出及重新读取、375 像素宽度。留有 listen.png。早期听审问题已按上文修改。最终执行的测试无失败项。

## 文件、接口和复现

- index.ts、recipe.ts、synth.ts 为纯 TS 运行部分。导出 `designSfx(text:string,base?:SfxRecipe):SfxRecipe`、`renderSfx(recipe:SfxRecipe,event:{kind:string,time:number,duration:number,seed:number},sampleRate:number):Float32Array`。另有 sfxEditSchema、editSfx、validateSfx。模型与本地编辑共用同一份增量参数。
- example.json、demo.mjs、project.mjs 生成实际工程、时间表、独立配方及试听音频。输出 flow.sfx.json、hold.sfx.json 和 revised.sfx.json 可在试听页继续编辑。
- listen.html、listen.ts、listen.mjs 为离线试听页源码与打包工具。soundfx.test.ts、listen.test.mjs、review.mjs 分别检查合成器、界面和 WAV。另有 README.md 和本文件。
- 从 SkillStudio 执行。Node 使用已有 tsx、typescript、esbuild、playwright-core。工程示例需已有 SDK、zod 和 public/runtime.wasm。浏览器测试需本机 Chrome，真峰值检查需 PATH 上的 FFmpeg。纯算法和已构建试听页均不用这些开发工具。

```powershell
$out='C:/Users/26349/Documents/SkillStudioDev/contrib/soundfx'
$env:TSX_DISABLE_CACHE='1'
node node_modules/typescript/bin/tsc --module NodeNext --target ES2022 --strict --skipLibCheck --resolveJsonModule --noEmit contrib/soundfx/listen.ts contrib/soundfx/soundfx.test.ts
node --import tsx --test contrib/soundfx/soundfx.test.ts
node --import tsx contrib/soundfx/demo.mjs $out
node --import tsx contrib/soundfx/review.mjs $out
node contrib/soundfx/listen.mjs $out
node contrib/soundfx/listen.test.mjs $out
```

## 交给主入口的部分与限制

- [接线示例](README.md) 指向 app/audio.ts 的 playCues 与 app/movie.ts 的离线调度。现有 sound 与 volume 可作回退。SDK 严格字段表暂不容纳配方，故 .skillproject 保留旧声音枚举，详细参数保存在旁边的 JSON。重开工程本身不会播放新合成器。建议主会话在 sdk/model.ts 与 sdk/document.ts 增加可选配方校验、stage 锁定和差异比较，经 Session.propose 预览，确认后保存。
- 试听页只管理独立配方。没有改动主程序、便携发布包或录像路径。这里的 WASM 示例使用固定挂点，未检查主视口骨骼和录像。纯声音线没有演员视频。
- 文字解析是本地规则，支持数值、常用中文描述和事件名。已用结构化输入测试模型接口，没有跑在线推理。任意长句、否定嵌套和未覆盖材质可能需要改用编辑器或模型补丁。时间编辑会重新合成目标声音再局部淡入，重叠时按后者覆盖，成本随窗口数增加。
- 单声道距离为声学近似。样本限幅不能代替宿主多声部混音控制。建议按事件预合成缓存，保留现有并发权重，录像共用同一份 PCM。未测主线程实时帧率。
