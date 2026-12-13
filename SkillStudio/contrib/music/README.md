# 星织 · 配乐台

打开[配乐和音效双轨台](C:/Users/26349/Documents/SkillStudioDev/contrib/music/cross/studio.html)。选第 17 组，点「连续听前奏」，每首 5 秒。再点「合听」加入蓄势、出手、飞行、命中，或切到「全部落空」。绿轨是配乐，橙轨是音效。点「只听音效」可独听五类事件，切「只听配乐」保留出手时的让位。音量推子松开即试听，点「采用」后再保存。

可在播放位置点「＋ 命中」或「＋ 落空」。示范动作蓄势 0.82 秒，开始后 1.36 秒结算。尾部不足 2.6 秒时回到开头起招。试听模式只用于比较，保存仅写入已采用的乐谱、事件和两个推子。采用新招后，原有事件仍在。当前页面的 A/B 各自保留已采用的改动，关闭页面前请保存。若使用「全部命中」或「全部落空」试听空事件表，第一招从第 1 秒开始，此时追加技能会把示范动作一并放入候选。

[六种曲风各 5 秒](C:/Users/26349/Documents/SkillStudioDev/contrib/music/earcheck/listen.html) · [原曲、命中、落空各 7 秒](C:/Users/26349/Documents/SkillStudioDev/contrib/music/interactive/water-trio.wav) · [配乐轨](C:/Users/26349/Documents/SkillStudioDev/contrib/music/interactive/water-contact-bgm.wav) · [音效轨](C:/Users/26349/Documents/SkillStudioDev/contrib/music/interactive/water-contact-fx.wav) · [主工作台命中工程](C:/Users/26349/Documents/SkillStudioDev/contrib/music/interactive/host/flow-contact.skillproject) · [换位落空工程](C:/Users/26349/Documents/SkillStudioDev/contrib/music/interactive/host/flow-miss.skillproject)

[原创乐曲入口](C:/Users/26349/Documents/SkillStudioDev/contrib/music/index.html)默认按曲谱里的事件表合听。输入“重新作曲，悠闲一点的爵士，配合两个人聊天”，再说“配乐小声一点，还是刚才那首”。也可说“第二段改成蓝调”只改这一段的音符。曲风、情绪和用途的复核见 [RESULT.md](RESULT.md)。

| 作品 | 节奏与配器 | 可编辑文件 |
| --- | --- | --- |
| [水上折光 · 24 秒](C:/Users/26349/Documents/SkillStudioDev/contrib/music/water.wav) | 三拍，90 BPM。木笛从弱拍跳进，第二次换高度收回来。竖琴拆开和声，钢琴趁木笛换气时作答。 | [曲谱与事件](C:/Users/26349/Documents/SkillStudioDev/contrib/music/water.music.json) |
| [山下有雷 · 30 秒](C:/Users/26349/Documents/SkillStudioDev/contrib/music/thunder.wav) | 四拍，96 BPM。低音和鼓按 3+3+2 分组，圆号的上行四度在展开段继续抬升，最后两小节让出重拍。 | [曲谱与事件](C:/Users/26349/Documents/SkillStudioDev/contrib/music/thunder.music.json) |

## 从一句话开始

1. 在全曲范围输入“第二段鼓减半，尾声只留主旋律和拨弦”，点生成预览。把播放位置拖到第二段，点对比原版。回到候选可继续改，采用后再保存乐谱。
2. 点展开段并说“钢琴轻一点”。选段会限制可改范围，回到全曲可说“再接一段”或“主旋律换成圆号”。也能点轨道切换静音，用独听暂时只听某一轨。
3. 在全曲范围说“蓄力时弦乐加强，落空时低音减半，命中后应答突出”。在同一位置切换原曲、全部命中和全部落空。点听接缝从循环尾前 2.5 秒开始。“只循环第二段”保留前奏，播到第二段末尾后回到第二段开头。“全曲循环”恢复整曲。
4. 保存乐谱只写已采用的曲谱与原始事件表。打开乐谱可重开 `.music.json`。导出 WAV 使用当前试听版本、声部和互动选项，导出到循环终点，含前奏。Tab 可定位，Enter 或空格触发按钮，方向键调进度与下拉项。页面空白处按空格可播放或暂停。

## 在 SkillStudio 根目录重跑

使用现有依赖，不需要安装音源、启动模型或游戏引擎。以下命令将输出及临时缓存放在当前用户的 C 盘文档目录。

```powershell
Set-Location D:/Cdev/DirectorStudio/SkillStudio
$out = Join-Path $HOME 'Documents/SkillStudioDev/contrib/music'
New-Item -ItemType Directory -Force -Path $out | Out-Null
$env:TEMP=$out
$env:TMP=$out
$env:TSX_DISABLE_CACHE='1'
node node_modules/typescript/bin/tsc -p contrib/music/tsconfig.json
node --import tsx --test contrib/music/*.test.ts
node --import tsx contrib/music/demo.ts
node --import tsx contrib/music/review.ts
node --import tsx contrib/music/audio-preview.mjs
node --import tsx contrib/music/host-track.mjs
node --import tsx contrib/music/cross.mjs --current
node --import tsx contrib/music/earcheck.mjs --frozen
node --import tsx contrib/music/deliver.mjs
node contrib/music/listen.mjs --play
node contrib/music/preview.mjs --test
node contrib/music/duet.test.mjs
```

`preview.mjs` 单独运行即可离线使用。若尚未运行 `deliver.mjs`，对照使用未配平原曲。`--test` 在本机 49333 启动浏览器回归并在结束后关闭，`--serve` 前台提供[本机试听](http://127.0.0.1:49333/)。`cross.mjs --current` 在本线目录调用邻线判定，不覆盖历史版。`earcheck.mjs --frozen` 依赖本机封存的首修录音和乐谱 `$out/earcheck/baseline`。配平、复听需要本机 FFmpeg 和 ffplay，去掉 `--play` 可只生成短片。`host-track.mjs` 另需宿主 WASM。核心配乐入口不引入相邻模块，双轨页构建和交互测试使用现有 mixlab 和 soundfx。

## 接口与数据

```ts
import {designMusic, renderMusic, musicDuration, wave} from './contrib/music/index.js'

const first = designMusic('轻盈流动，木笛主奏，90 BPM')
const draft = designMusic('第二段不要鼓，尾声拨弦轻一点', first)
const events = [
  {kind:'charge', time:3.15, duration:1.1, seed:14},
  {kind:'release', time:4.25, duration:.48, seed:15},
  {kind:'contact', time:4.76, duration:.72, seed:16}
]
const pcm = renderMusic(draft, events, musicDuration(draft), 48000)
const wavBytes = wave(pcm, 48000)
```

需要真正的技能声和分轨时使用以下本地接口。传入宿主时间表时，沿用作品已有的绝对秒数。

```ts
import {auditionStems, triggerCues} from './contrib/music/interactive.js'
const cues = triggerCues('contact', 1, 2711)
const channels = auditionStems(draft, cues, 7, 48000)
const mixed = wave(channels, 48000)
const background = wave(channels.music, 48000)
const effects = wave(channels.sfx, 48000)
```

两个独听轨共享同一次混音的让位和峰值控制。试听页的推子在这之后调整线性增益。独立文件 `.music.json` 接受 `{recipe,events,musicDb?,trims?}`，`musicDb` 是配乐混入前的电平，`trims` 含 `music`、`sfx` 两个 0–100 的百分数。宿主的 `.skillproject` 使用自己的 `soundtrack` 字段。独立曲谱与预设音色不会自动写入宿主。

- `MusicRecipe` 是 `starweave/music@1`。`bpm` 按四分音符计，`beatsPerBar` 为 3 或 4。每段有稳定 ID、名称、小节数、增益、密度、轨道增益和分轨音符。`notes[part]` 内每个音符为 `[段内起拍, MIDI 音高, 持续拍数, 力度]`，从第 0 拍开始，可延入下一段。鼓轨低于 40 为低鼓，40–47 为手鼓，48–59 为边击，60 以上为沙声。
- `layers` 指定乐器、线性增益和声像，−1 为左，+1 为右。段增益和分轨增益相乘。`density` 在 0–1 内改变轻装饰音的保留率，`seed` 决定演奏细节，`humanize` 调整时值、力度与微小错拍，`room` 控制空间，`master` 控制输出，`response` 控制互动深度。`eventMix[kind][part]` 是该时段的额外倍数，0–2。命中只调后续回答。
- `loop` 的 `startBar` 包含起点，`endBar` 不含终点，均从零计。`musicDuration` 返回从开头到循环终点的秒数。渲染器可直接渲染多轮，事件沿绝对秒数触发一次，若要重复事件需重复提供相应时间。试听页会为选段循环多算稳定段，避免回卷时带入前奏尾音。
- `renderMusic` 是同步离线函数，返回 `left` 和 `right` 两个 Float32Array，各 `Math.round(duration * sampleRate)` 个采样。采样率 8000–192000 Hz，单次每声道上限 3200 万采样。未知事件忽略，不用帧号猜接触。大段放 Worker，寻帧读缓存。换走位后重新取实际事件。前景音效由混音器另混。
- `planMusic` 返回 `{recipe, unresolved}`，无模型即可用。`proposeMusic(text,base,provider?,sectionId?)` 允许宿主注入异步提供方。它收到文字、独立乐谱副本、JSON Schema 和选段，返回 `{changes,unresolved}`。`applyMusicProposal` 对整组改动做严格校验，选段时禁止全局或跨段修改。无效提案退回离线规则并附 `warning`。没有网络调用和密钥。用 `source` 区别模型与规则。
- `changes` 支持 `level`、`phrase`、`shape`、`voice`、`loop`、`bpm`、`mix` 和 `event`。例如 `{"changes":[{"op":"level","section":"s2","layer":"drum","gain":0.5}],"unresolved":[]}`。`phrase` 可替换整段某轨的音符。定义及范围见 [proposals.ts](proposals.ts) 和 [types.ts](types.ts)。

只在本目录提供独立候选。宿主项目仍严格校验，乐谱单独保存。接线建议、出处、测量条件和限制见 [RESULT.md](RESULT.md)。
