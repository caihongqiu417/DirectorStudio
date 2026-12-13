# 星织混音器

在 SkillStudio 目录执行以下命令。使用现有 Node、tsx 和 SDK，输出放 C 盘。

```powershell
$out='C:/Users/26349/Documents/SkillStudioDev/contrib/mixlab'
$env:TSX_DISABLE_CACHE='1'
node --import tsx contrib/mixlab/demo.ts $out
node --import tsx contrib/mixlab/preview.mjs --test
Start-Process "$out/index.html"
```

可以直接打开[本机试听页](C:/Users/26349/Documents/SkillStudioDev/contrib/mixlab/index.html)。选择轻盈、沉稳或换位，点播放。按出手或命中按钮可定位。拖动会暂停，点播放才继续。按 Enter 预览文字修改，点“听原版”来回对比，采用或放弃。当前 WAV 按试听版本导出。试听设置在本页内存保存，刷新恢复初始值。要在 49335 端口预览，运行 `node --import tsx contrib/mixlab/preview.mjs --serve`。默认构建无服务，--test 和 --serve 使用本机回环地址。

## 接入

```ts
import {eventsFromSequence, mixTimeline} from './contrib/mixlab/index.js'
import {designSfx, renderSfx} from './contrib/soundfx/index.js'

const events = eventsFromSequence(sequence)
const sampleRate = 48000
const sfx = events.map(e => renderSfx(designSfx(e.sound), e, sampleRate))
const input = {events, sfx, sampleRate, music, duration: sequence.span}
const full = mixTimeline(input)
const preview = mixTimeline({...input, start: 0.7, length: 0.5})
```

- `sequence` 是 SDK 展开的 Sequence，也可传 `sequence.casts`。事件时间和局部时长均为秒，种子为稳定的无符号 32 位整数。附带来源技能 ID、声音材质、线性音量，发射有 shot，接触有 target。
- `music` 可省略。输入为整段 `{left,right}`，输出也是这两个 Float32Array。所有音源使用相同采样率。sfx 也接受 `(event,index)=>Float32Array|undefined`。若要频繁拖动，请缓存音源或整段结果。
- `mix` 接受 `{musicDb:-9,sfxDb:0,masterDb:0,ducking:true,duckDb:8,muted:[],gainsDb:{}}` 的部分字段。muted 可填 master、music、sfx 或单个事件种类。gainsDb 为事件种类到分贝的映射。
- 从任意位置试听时保持 duration 为整段时长。start 与 length 会按采样率四舍五入，超出末尾时返回余下部分。

## 文字候选、分轨与播放

```ts
import {planMix, mixStems, wav} from './contrib/mixlab/index.js'
import {timelineBuffer, transport} from './contrib/mixlab/transport.js'

const {mix, unresolved} = planMix('命中提高 2 dB，飞行小一点，命中时音乐让位 8 dB')
const previewMix = mixStems({...input, mix})
const file = wav(previewMix, sampleRate)
const player = transport(context, timelineBuffer(context, previewMix, sampleRate))
player.play(1.015)
player.pause()
```

调用方先展示 unresolved 里的未识别子句。用 `planMix(text,previous)` 返回的 mix 试听，取消时保留 previous。`designMix` 仅取候选。示例还支持“关闭飞行声”“只听音乐”“取消独听”“打开音效”“音乐设为 50%”“关闭音乐让位”。电平限 −96 至 +24 dB，百分比指线性振幅，未给调整量的增减为 3 dB。duckKinds 为空表示所有种类可触发，duckDb 是 0 至 36 dB 的正衰减量，fadeMs 只在作品首尾生效。音乐或音效静音不会启动本级让位。分轨 music、sfx 共用主控限幅，和独听时重新求值的结果可能不同。

浏览器可在用户点击后 resume AudioContext。播放器使用已缓存 PCM，传给 play 的首参为绝对作品秒，第二个可选参数为音频上下文的起播秒。position() 给出作品秒。每次重播先停止上一个播放源。声源、混音和上下文请使用同一采样率，避免重采样。声源工厂需是确定性函数，回拖时不要把每次解析 PCM 当成一个新的场景事件。

## 依据与复用

- 读了 Riot [技能信息层次](https://www.leagueoflegends.com/en-us/news/dev/clarity-in-league/) 和[音效负责人谈重复提示](https://www.leagueoflegends.com/en-gb/news/dev/ask-riot-let-s-talk-clarity/)。对应做法为同发同刻一次确认，接触比飞行有更高的让位优先级。不同发次即使只隔 24 ms 仍保留。
- 阅读 Godot 4.4 的 [AudioEffectCompressorInstance::process](https://github.com/godotengine/godot/blob/4.4-stable/servers/audio/effects/audio_effect_compressor.cpp#L32-L106) 和 [AudioEffectHardLimiterInstance::process](https://github.com/godotengine/godot/blob/4.4-stable/servers/audio/effects/audio_effect_hard_limiter.cpp#L32-L92)。借鉴侧链独立取样、左右声道共用峰值增益和前看保护。本实现独立编写，按约 1 ms 的绝对网格取峰，预读包络，无需复制引擎延迟线。让位的最大前看与恢复分别为 20 和 200 格，限幅为 5 和 80 格。每次读取向左多取 300 格、向右多取 40 格，覆盖两级包络和插值。数字为本项目试听参数。
- 阅读 Audiokinetic [Wwise Project Adventure 音乐章节](https://www.audiokinetic.com/download/documents/WwiseProjectAdventure_en.pdf#page=152) 的同拍分层、状态响应和过渡。将真实时间事件分别传入互动配乐与独立的后级混音。乐器、节拍与分层留在配乐模块，开关后级 ducking 时只改变同一份伴奏。没有复制上述项目代码、音频或角色。
