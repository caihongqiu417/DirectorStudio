# mixlab 实测交接

独立源码在 SkillStudio/contrib/mixlab。实测输出在 [本机验收目录](C:/Users/26349/Documents/SkillStudioDev/contrib/mixlab/)。本轮未改公共文件、依赖树或工程协议。

## 与声音交互线的交叉复测

**旧工作台同一调用窗漏掉第二次主接触。mixlab 的事件适配与混音均保留两次。** 测量见 [cross.json](C:/Users/26349/Documents/SkillStudioDev/contrib/mixlab/cross.json) 和 [仅两次接触的 WAV](C:/Users/26349/Documents/SkillStudioDev/contrib/mixlab/cross-contacts.wav)。在 SkillStudio 下执行 `$env:TSX_DISABLE_CACHE='1'` 后运行 `node --import tsx contrib/mixlab/cross.mjs`。只读 listen 组现有 hit.skillproject、score.fromProject、工作台 app/audio.ts 和本机 WASM，使用无 GPU 的 Edge 159.0.4402.55。没有修改评分器或测试阈值。

1. 先重新打开 listen 实际六发工程。混音适配器读到的接触对应第 31、46、48、62、64、79 帧。另按 [listen/probe.mjs](../listen/probe.mjs) 的构造试验替换首层 contacts，使用同一 30 fps 窗 (1, 1+1/30] 秒及 1.015 秒分界。原探针给出两次主接触，未给第三条时间。此轮按内核扩散语义，给 1.001 秒、shot 0、target 2 的主接触增加同刻同发 target 3 的 secondary，第二次主接触为 1.025 秒、shot 1、target 2。密集输入仅用于对照，并非真实六发工程的物理结果。
2. 在旧 playCues 的 OfflineAudioContext 中记录每个接触的噪声源开始时刻。该窗无出手或蓄力。三条输入合窗只排 1.001 秒，拆窗排 1.001 和 1.025 秒，合窗与拆窗最大样本差 0.348319。只给第一条与合窗两条主接触的差约 2.98×10⁻⁸。原因是每窗 find 只取首个非次级接触。Sound.cue 同窗试验使用起始时间为 0 的离线上下文，得到一声排在当前时刻 0，stop 后 0 声。这里测的是调用调度，未测硬件延迟。
3. [cross.mjs](cross.mjs) 记录 mixTimeline 的 sfx 工厂实参。收到 contact(shot 0, target 2, 1.001 s, 48048) 与 contact(shot 1, target 2, 1.025 s, 49200)，相隔 1152 个采样点。去掉第二条，左声道最大差 0.138584。去掉同刻次级目标，最大差 0。整段与 1.015 秒切开再相接，最大差 0。此处只取同窗事件，未改它们的绝对时间。
4. 次级接触边界单测也保留在 cross.json。旧接口仅次级时不响。mixlab 对同一发同一时刻取首个有效目标，主目标有效时优先。仅给次级时会得到 target 3 的 contact。另将次级单独移到 1.012 秒，收到第三次 contact，采样 48576。地面 −1 无确认。这保留了主目标免疫而范围内确有有效目标的声音。若主线希望仅允许有效主接触，需要在事件适配层统一决定此项，再把同一份事件交配乐与混音。
5. 试听页原型在播放中拖动会续播，已改成拖动即暂停。Edge 真正按下鼠标前后拖动，随后在同一滑块定位 1.032、0.993、1.015、1.001、1.025、1.015 秒。实际计到一次 stop，拖动前后累计 start 均为 1。明确点播放才增加到 2，第二个播放源偏移为 48720。六个窗口各取 60 ms，双声道与整段切片最大差 0。1.015 秒处第一声的左声道尾音仍有 0.018287，没有重启音头。

**待主线接力**　app/index.tsx 的 seek 会 pause，播放时用 Sound.cue 逐窗取事件。app/movie.ts 使用单声道 playCues。两处均未调用本混音器。应从原始 casts 传入两次主接触，不能把旧 find 处理后的结果交给适配器。音效关闭、分支不发生、拖动暂停和两条声音路径互斥均需在主工作台接线后端到端复查。

## 可试听与重开

| 条件 | 原速立体声 WAV | 可编辑工程 |
|---|---|---|
| 轻盈流动 | [混音](C:/Users/26349/Documents/SkillStudioDev/contrib/mixlab/hit.wav) | [正面站位](C:/Users/26349/Documents/SkillStudioDev/contrib/mixlab/hit.skillproject) |
| 沉稳蓄势 | [混音](C:/Users/26349/Documents/SkillStudioDev/contrib/mixlab/hold.wav) | [同一招](C:/Users/26349/Documents/SkillStudioDev/contrib/mixlab/hold.skillproject) |
| 移到背面 | [两次空挥](C:/Users/26349/Documents/SkillStudioDev/contrib/mixlab/miss.wav) | [换位](C:/Users/26349/Documents/SkillStudioDev/contrib/mixlab/miss.skillproject) |

每个前缀都有 .events.json、.recipe.json、.review.json。配方单独存放以兼容严格校验的 project@1。-before 是同素材文字调音前，-unducked 只关本混音器让位，-music 与 -sfx 为本次混音中两条实际分轨。-contacts 是单听接触。hit-original 只将接触换回原音色。播放器按 1 倍速试听。音效、配乐来自本工作区 soundfx 和 music 组的程序化原创输出，使用它们的公开入口设置材质和风格。仅供项目验收，未添加第三方采样或引入新的外部分发授权。SDK 工程只引用内置角色 ID。

## 复现与依赖

在 SkillStudio 下使用现有 Node 24.13、TypeScript、tsx、SDK/WASM。合成试听依赖相邻 soundfx、music，工程校验依赖现有 zod。运行时混音模块只有类型引用 SDK，不调用引擎、DOM 或外部服务。

```powershell
$out='C:/Users/26349/Documents/SkillStudioDev/contrib/mixlab'
$env:TSX_DISABLE_CACHE='1'
node node_modules/typescript/bin/tsc -p contrib/mixlab
node --import tsx --test contrib/mixlab/mixlab.test.ts
node --import tsx contrib/mixlab/demo.ts $out
node --import tsx contrib/mixlab/preview.mjs --test
ffmpeg -hide_banner -i "$out/hit.wav" -filter:a "ebur128=peak=true" -f null -
```

## 结果与边界

- 从 Session(emptyProject()) 提交两招、采用、试静音、放弃、再采用背面站位，写出工程后重新读取，以 SDK buildSequence 和 public/runtime.wasm 生成事件。示例挂点用施法者身高的 63%，正式接入应传视口同一份 sequence。技能一的 0.625、1 秒两次脉冲触发一次被动，技能二在 0.775 秒起势，1.315 秒出手，1.705533174 秒接触。换位后只剩起势、两次出手和两次有空挥记录的 miss。没有第二招或 contact。
- 初版第 19、30 帧风声出手与同材质接触重叠，试听难区分。先只换接触音色，然后做文字候选“命中提高 2 dB，飞行小一点，命中时音乐让位 8 dB”。再次试听，前两次出现独立的短促响声，背面空挥仍只听到气流。相同互动配乐开关本级让位，三次接触起 90 ms 的伴奏 RMS 分别降低 7.92、7.92、7.93 dB。音乐组自己的互动包络保持相同。短促接触后配乐回到前景。主观判断仅为此次复听。
- 48 kHz 双声道 PCM16，轻盈、沉稳与落空的峰值依次为 0.29583、0.46147、0.19351。FFmpeg 测得综合响度 −25.3、−22.9、−26.8 LUFS，真峰值 −10.6、−6.7、−14.2 dBTP。片段 4.1 或 3.4 秒，不能据此推断长节目响度。限幅保证采样峰值，未实现过采样真峰值限制。
- 全段连续回放源重复混音 12 次逐样本相同，重编码 WAV 的 SHA-256 一致。7 片连续切片和整段逐样本相同。分轨相加最大误差小于 3×10⁻⁸，16 位量化误差不超过半个量化级。初测不含合成的混音中位数分别为 16.88、13.87、11.56 ms，最后同步重建时为 285.46、223.44、169.85 ms。未隔离机器负载，正式接入应在播放前缓存 PCM。
- 8 组独立测试通过，含 8、44.1、48、96 kHz 的 48 个随机窗口、32 个事件叠加、静音不触发让位、免疫与扩散、未达层数、行为计时、声像、文本隔离与无效输入。修正了“降低配乐但别动接触”被整句忽略、否定静音误改两个文本问题。

### 音画时刻

以轻盈版接触为例，按作品 fps 从帧 0 实际调用 sequence.sample，查找对应技能、发次、目标第一次出现在该层 contacts 的帧。单独渲染同一事件后从 PCM16 WAV 找到绝对幅度达到 0.009 的首个采样。正数表示画面事件在声音之后。计量的是 SDK 画面事件，未量显示器、系统音频硬件或视频编码延时。

| 事件秒 | 调度采样 | 排程误差 ms | 可听起音 ms 相对事件 | 30 fps 帧 | 画面减声音 ms |
|---:|---:|---:|---:|---:|---:|
| 0.625 | 30000 | 0 | 1.188 | 19 | +7.146 |
| 1 | 48000 | 0 | 1.188 | 30 | −1.188 |
| 1.705533174 | 81866 | +0.00849 | 1.092 | 52 | +26.708 |

24 fps 首帧为 15、24、41，60 fps 为 38、60、103。1.705533174 秒在第 51 与 52 帧之间，前一帧仍无接触，不向画面帧强制量化音频。其他数据见各自的 .review.json。

## 文件与接入

- [打开独立试听页](C:/Users/26349/Documents/SkillStudioDev/contrib/mixlab/index.html) 或运行 `node --import tsx contrib/mixlab/preview.mjs --serve` 访问 [49335](http://127.0.0.1:49335/)。[transport.ts](transport.ts) 适配 Web Audio，[player.ts](player.ts) 和 [player.html](player.html) 提供比较、调整、定位和导出。[preview.mjs](preview.mjs) 用现有 esbuild 构建缓存页面。[webcheck.mjs](webcheck.mjs) 通过 Playwright Core 实测，Chrome 禁用 GPU。--test 完成关闭服务。源组更新后先运行 demo，再构建页面，避免跨版比对。
- [playback.json](C:/Users/26349/Documents/SkillStudioDev/contrib/mixlab/playback.json) 记录 Chrome 159.0.8154.58 的实际 Web Audio 输出。一次未对齐起播时间的测试在偏移 81866 测得 5.68×10⁻¹⁴ 浮点差，已改为选择能换算回整数采样的起播时间，仍按严格零差验证。试过音效更新而旧 WAV 未重建导致字节比较失败，同源重建后 6 次 UI 导出与离线 WAV 逐字节相同。AudioWorklet 在输出设备前读取全段 196800 帧及偏移 62639、81866 的各 24000 帧，双声道最大样本差均为 0。测试涵盖 PCM 与 Web Audio，未包含主工作台封装编码、显示器或扬声器。

- [index.ts](index.ts) 导出 mixTimeline(options)、mixStems(options)、eventsFromSequence(sequence)、designMix、planMix、wav。[events.ts](events.ts) 适配实际 casts。[settings.ts](settings.ts) 解释分贝、静音、独听、让位和未知子句。[wav.ts](wav.ts) 导出双声道 PCM16。
- [example.ts](example.ts) 从空工程编辑。[sources.ts](sources.ts) 桥接外组声源。[demo.ts](demo.ts) 与 [review.ts](review.ts) 写出试听和量测。[mixlab.test.ts](mixlab.test.ts)、[tsconfig.json](tsconfig.json) 用于回归。[README.md](README.md) 给出调用示例。
- 建议 app/view.ts 在构建完 this.chain 后交只读 sequence，单招以同一批挂点和 actors 绑定。app/audio.ts 播放共用 PCM，seek 时使用绝对采样偏移并停止旧 source。app/movie.ts 的音轨和能力检测均改为 2 通道，以 (count+1)/fps 为时长，把两声道写进一个 AudioBuffer，移除该路径内逐帧 playCues。禁止两条路径叠放。工程字段仍用 modify 和 Session.propose，未入协议的 mix 设置由宿主预览后确认和保存。以上接线留给主会话。
- 音色包络长度采用 soundfx 推荐值。飞行音只覆盖已知从出手到首接触的区间，未提供终点的远程空发不推算落空声。等待、未绑定行为、无目标受动和免疫对象不补接触音。只对同一发同秒的多目标去重。独立配乐的鼓或弦乐开关应在 music 组的谱面中编辑，混音器收到整段双声道后无法无损拆乐器。
