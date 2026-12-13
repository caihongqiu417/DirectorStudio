# 星织声音配方

将 [index.ts](index.ts) 导入主入口即可用。合成器纯 TypeScript，无运行依赖。工作台与录像可共用 PCM。[实测与听审记录](RESULT.md) 包括源码依据、时刻、限制和接入建议。

## 先听一遍

打开 [离线试听间](file:///C:/Users/26349/Documents/SkillStudioDev/contrib/soundfx/listen.html)。点「原声」听完整一招。按回车或点「试一下」听改后的 130 毫秒。点「原声」和「预览」来回切换。想保留时先点「采用预览」，再展开「声音配方与模型输入」导出 JSON。把内容粘回同一文本框并点「预览 JSON」即可重新打开。「放弃」恢复上一次采用的声音。试听页在内存里工作，不写工程。

完整一招包括脚步、蓄力、出手、飞行和接触。也可在「试听」单选其余事件。「变化种子」为原始种子的整数偏移量。「细调」中的范围决定旋钮修改全局还是某个事件。数字、下拉框和滑杆都能用 Tab、方向键和空格操作。波形只读。全局值可被事件值覆盖，指定秒段的优先级最高。

## 接口

```ts
import {designSfx, renderSfx, editSfx, sfxEditSchema} from './contrib/soundfx/index.js'
const a = designSfx('轻盈流动，水晶，尾音 590 毫秒')
const b = designSfx('只改命中，青铜，力度更重', a)
const pcm = renderSfx(b, {kind:'contact', time:1.33, duration:.86, seed:782}, 48000)
// 模型或界面可按 sfxEditSchema 生成同样的增量修改
const c = editSfx(b, {kind:'contact', range:{start:1.33,end:1.46}, patch:{gainDb:-5}})
```

从工程根目录 SkillStudio 运行。沿用现有 tsx 与 TypeScript，无需安装。

```powershell
$out='C:/Users/26349/Documents/SkillStudioDev/contrib/soundfx'
$env:TSX_DISABLE_CACHE='1'
node --import tsx --test contrib/soundfx/soundfx.test.ts
node --import tsx contrib/soundfx/demo.mjs $out
node contrib/soundfx/listen.mjs $out
Start-Process "$out/listen.html"
```

改 [example.json](example.json) 内的描述、秒数和种子后，重新运行 demo 与 listen 两条命令。此文件的时间轴按 2.6 秒一招编排。需要本机浏览器服务时，运行 `node contrib/soundfx/listen.mjs $out --serve`，访问 [49332](http://127.0.0.1:49332/)。只提供试听页，可按 Ctrl+C 退出。

事件为 charge、release、flight、contact（也识别 impact 和 hit）、miss、shatter、shield、dash、step、field。支持中文对应词。未知 kind 回退出手。time 是作品秒，duration 是含余音的总秒数，正值产生 round(duration × sampleRate) 个样本，最短 1 个。0 表示用事件默认时长并为长尾补时间。时长上限 120 秒，采样率为 8000～192000 Hz 整数，seed 使用整数低 32 位。第 0 个样本对准触发时刻，无前置填零。建议缓存 PCM，宿主按事件时刻播放，避免在绘制每帧时反复合成。

## 配方能改什么

| 字段 | 含义与范围 |
|---|---|
| material | glass 水晶、metal 金属、stone 石、wood 木、wind 风、water 水、pulse 脉冲、cloth 布 |
| strength、tension | 0～1。前者改变发力和电平，后者调节蓄力脉动和出手重量 |
| brightness、pitch | 亮度 0～1，音高 −24～24 半音 |
| distanceM | 0～100 米。模拟电平和高频随距离衰减，不改变触发时刻 |
| attackMs、tailMs | 起音淡入 0～500 毫秒，余振参考衰减 0～2500 毫秒。各材料阻尼不同，给定事件长度为硬上限 |
| transient、air、resonance、space | 0～1。短促敲击、气声、共鸣和反射量。只影响含有对应层的事件 |
| variation、gainDb | 变化量 0～1，设 0 锁定种子。增益 −80～6 dB，−80 静音 |
| events、windows | 事件覆盖表与最多 32 个时间编辑。相同区间合并字段，不同区间重叠时后者覆盖前者的声音。边界在区间内交叉淡化至多 5 毫秒 |

文本编辑支持「蓄力和出手用风声，命中换成木头」「只改接触开头 80 毫秒，瞬态 20%」「只把 1.33 到 1.46 秒的命中换成木头，压低 5 分贝」「距离 4 米，降 3 半音，尾音 320 毫秒」。逗号延续当前范围，句号、分号或「全局」重置。单时刻「第 1.33 秒」默认选择从该时刻起 100 毫秒。明确数值按绝对目标处理，口语增减响度和收尾按原配方相对调整。文字超界会限制到合法范围。空白或未识别的内容保留原值。

已指选声音时用 `planSfx(text, base, {kind:'contact', range:{start:.014,end:.147,relative:true}})`。range 可省略。返回 recipe、edits 和 unresolved。选区外、方向含混或尚未识别的内容可交给玩家复核。相对时间与作品时间混用且不能求交时保留原声。自然语言要求收短或留久时，默认保留最初至少 120 毫秒，再改余振时间和反射量。明确的选区或数值优先。试听页中「细调」选定事件后，文字操作也受该范围限制。

给模型的指令可用「只返回 SfxEdit 的 JSON。kind 选目标事件，不指定为全局。range 默认作品秒，relative 为 true 时从该事件起点算。patch 仅含本次明确要改的字段。音高用半音，距离用米，起音和尾音用毫秒」。将 sfxEditSchema 作为结构约束，将解析后的增量对象交给 editSfx。导入整份 JSON 用 validateSfx 校验。非法值会抛出异常，旧配方保持原样。离线试听只运行本地规则与手调，不主动请求模型。

## 主入口接线建议

建议在 app/audio.ts 的 playCues 中按原 schedule 时间启动 AudioBufferSourceNode，仍使用外层音量和并发衰减。app/movie.ts 已共用此入口。事件以 frame.contacts 实际时间为准。沿用 sound 枚举时可调 designSfx(s.sound)，off 直接跳过。当前工程严格校验，不可直接加字段。主入口应在 SDK 明确支持配方后将其纳入 stage 锁、比较、序列化与 Session.propose。此目录不会修改公共协议。

```ts
// 在宿主的事件调度点使用预先生成的单声道 PCM，at 为该事件的作品秒。
const buffer = a.createBuffer(1, pcm.length, a.sampleRate)
buffer.getChannelData(0).set(pcm)
const source = a.createBufferSource()
source.buffer = buffer
const level = a.createGain()
level.gain.value = s.volume * weight
source.connect(level).connect(b)
source.start(schedule(at))
```

缓存键包括采样率、配方、kind、duration、seed。有绝对时间编辑时还要包含 time。多发种子可从稳定的技能编号、发射序号和实体编号得到。不要逐绘制帧随机。实时和录像都应只播一次主要接触，不能把 target 为 −1 的地面点直接当成演员接触。运行时不写回工程。
