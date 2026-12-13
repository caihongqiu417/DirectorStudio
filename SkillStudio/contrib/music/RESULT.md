# 互动配乐实测与交接

## 当前交付 · 2026-12-13 · 前奏与交互音轨

直接打开[双轨台](C:/Users/26349/Documents/SkillStudioDev/contrib/music/cross/studio.html)，或刷新原对照页。先点「连续听前奏」，再点「合听」或「＋ 命中」。[六种曲风连播](C:/Users/26349/Documents/SkillStudioDev/contrib/music/earcheck/six-intros.wav)每 5 秒换一种，依次为摇摆爵士、蓝调、指弹民谣、摇滚、电子和古典室内乐。[短片和乐谱](C:/Users/26349/Documents/SkillStudioDev/contrib/music/earcheck/listen.html)可按时间跳转。

### 原因和两次修正

1. 原始量表中 17/18 对整轨相同。离线文字解释漏掉风格、用途和多数情绪。首修让编配随输入改变，但把整轨波形不同视为够用，漏掉了前奏的音乐性。首修时六组风格都共用主旋律，六组情绪中有五组前三秒的六个声部起音和音高都相同。测试输入是空事件表，原网页也没有混入技能声。
2. 新增 [intro.ts](intro.ts) 手写六套起句、错位进场、内声、回答和跨段变奏。新建时按独奏乐器选调。新增电吉他、合成器音色，改写等待、探索、对话、追赶等情形的停顿和演奏位置。两首底稿原先都从 A 跳 D 且低音和打击乐同起，现《山下有雷》先用圆号下行 D–A–F–D，低鼓约 0.93 秒后跟进。《水上折光》保留木笛上行与竖琴。
3. 继续复核发现中间版第 08 组电吉他 29 个音仍全部同拍同高，第 17 组圆号前三音仍相同。[inflection.ts](inflection.ts) 保留闲适的手写主题，其他七种情绪按和声、乐句位置和已存在的节奏调整动机、停顿、音区及收尾。第 08 组整首同拍同高的主奏音降到 1 个，第 17 组降到 0 个。另修复转段时最高 28 个半音的突跳，36 首当前最大相邻跳进 19 个半音。修复中一次重复编排一致性测试失败，已让单独生成前奏和整曲编排都在各自最后一步衔接音区。

| 复听 | 前半 5 秒 | 后半 5 秒 | 前 3 秒时频余弦，首修至当前 |
| --- | --- | --- | --- |
| [08 摇滚，等候](C:/Users/26349/Documents/SkillStudioDev/contrib/music/earcheck/08-ab.wav) | 不安，约 1.57 秒电吉他开口，2.50 秒低鼓进入 | 舒缓，约 1.87 秒开口，前两小节无鼓 | 0.967 → 0.787 |
| [17 爵士，对话](C:/Users/26349/Documents/SkillStudioDev/contrib/music/earcheck/17-ab.wav) | 不安，圆号 G4 停顿后落到 F4 | 开心，降 A4、C5、F5 连续跳高 | 0.995 → 0.701 |

复用 [avcheck/players.ts](../avcheck/players.ts) 的 18 对原句及 4 条续改，种子 18473、演奏种子 10207，96 BPM、四拍、30 秒、16 kHz 双声道、空事件表。[原判定](C:/Users/26349/Documents/SkillStudioDev/contrib/music/cross/current/after/players.json)和[复渲比对](C:/Users/26349/Documents/SkillStudioDev/contrib/music/cross/current/comparison.json)显示 18 对均为 `pcm-change`，两条只调音量的续改保留旋律且降低 3.10 dB，另两条为 `pcm-change`。没有改变判定标准、添加噪声或按题号分支。

| 轴 | 前 3 秒 | 前 8 秒 | 全曲 |
| --- | --- | --- | --- |
| 风格 | 0.687 → 0.513 | 0.677 → 0.545 | 0.669 → 0.559 |
| 情绪 | 0.986 → 0.774 | 0.978 → 0.746 | 0.973 → 0.728 |
| 用途 | 0.936 → 0.651 | 0.922 → 0.754 | 0.900 → 0.796 |

表中是六对平均时频余弦，越接近 1 越像。用 128 ms Hann 窗和 50 ms 步长，双声道频带能量开方后归一对齐。[测量与每组明细](C:/Users/26349/Documents/SkillStudioDev/contrib/music/earcheck/comparison.json)中，36 条前三秒的主奏起音和音高组合由 6 种增至 33 种。03A 和 15B、05B 和 15A 各为原量表重复输入。07B 和 11A 同为期待的蓝调，任务不同，前三秒主旋律相同。最接近的前奏是第 14 组 0.812，整曲是第 03 组 0.834，建议下一次真人盲听优先复听这两组。尚无真人辨识率，以上只用于定位。

36 条重新用 48 kHz 双声道渲染。每条以常量增益配平至 −22 LUFS 目标，实测 −22.01 至 −21.99，最高 −5.31 dBTP。[记录及源码指纹](C:/Users/26349/Documents/SkillStudioDev/contrib/music/intro/final/levels.json)与各自的原始 WAV、24 位等响度 WAV 和可编辑曲谱同目录。短片只在头尾各做 5 ms 淡变。ffplay 原速播完三条短片与两首底稿，退出码均为 0。[播放记录](C:/Users/26349/Documents/SkillStudioDev/contrib/music/earcheck/listen-ffplay.json)。没有直接获得音频感知输入，不宣称完成主观听辨。

### 音轨、实际技能事件和验收

- [interactive.ts](interactive.ts) 新增 `auditionStems`、`auditionMix`、`triggerCues`、`cuesFor`。核心 [index.ts](index.ts) 的 `designMusic` 与 `renderMusic` 接口不变，双轨单独依赖现有 [soundfx](../soundfx/index.ts) 和 [mixlab](../mixlab/index.ts)。共用让位与限峰包络，左右声道同时间轴，音乐、音效、合听各有独立缓冲。分轨推子在共享动态处理后生效。现有底稿补上飞行事件。示范音色、声像和编配均在本地合成，无网络、外部采样或新增依赖。
- [21 秒直接对听](C:/Users/26349/Documents/SkillStudioDev/contrib/music/interactive/water-trio.wav)每 7 秒重放同一段，依次原曲、命中、落空。首秒逐样本一致，命中在 9.36 秒，落空在 16.36 秒。命中后 180 ms 内的[配乐轨](C:/Users/26349/Documents/SkillStudioDev/contrib/music/interactive/water-contact-bgm.wav)较原曲降 10.68 dB，加上[音效轨](C:/Users/26349/Documents/SkillStudioDev/contrib/music/interactive/water-contact-fx.wav)还原[完整混音](C:/Users/26349/Documents/SkillStudioDev/contrib/music/interactive/water-contact.wav)，16 位量化误差最多 1 个采样单位。[测量](C:/Users/26349/Documents/SkillStudioDev/contrib/music/interactive/water-preview.json)。
- [player.ts](player.ts)、[player.html](player.html)、[preview.mjs](preview.mjs) 接上原页。可切换 18 组、连播或同位切换，显示两条波形，按事件或六个音乐声部独听，拖动两个音量推子，点按加招，试听、对比、撤销、保存再重开。播放时先触发短音效，整曲由 [worker.ts](worker.ts) 计算后在同一位置淡入。正式配乐响应需等待合成，短促连续点击在合成期间受限。没有承诺固定设备延迟。[timeline.ts](timeline.ts) 补了跨循环长音和下一轮预读。浏览器双轨试听含预滚每声道上限 1200 万采样，音效总预算 2400 万采样。超限提示分段，独立核心接口不变。
- 浏览器实测曾发现选飞行仍播全音效，因下拉值已经变化导致误用旧缓冲，已修复。[最终回归](C:/Users/26349/Documents/SkillStudioDev/contrib/music/cross/ui/checks.json)中第 17B 组的飞行、命中、落空独听首个非零采样分别在 1.8624、2.3602、2.3612 秒。配乐与音效调零各自逐字节等于另一轨独听，采用 99% 音效后保存再开与采用时导出逐字节相同。验证两招追加、放弃、撤销、A/B 来回、乐段循环、390 px 窄屏和 49333 端口测试。[桌面](C:/Users/26349/Documents/SkillStudioDev/contrib/music/cross/ui/stage.png) · [窄屏](C:/Users/26349/Documents/SkillStudioDev/contrib/music/cross/ui/mobile.png)。
- [更新后的两首底稿](C:/Users/26349/Documents/SkillStudioDev/contrib/music/metrics.json)全曲峰值分别为 0.3390 和 0.5776。按主奏、拨弦、弦群、低音、鼓、应答顺序，《水上》各轨峰值为 0.1304、0.2147、0.1617、0.1554、0.1542、0.1908，《山下》为 0.1835、0.2838、0.2084、0.1658、0.4035、0.1473。两首左右声道连续两轮 RMS 差均低于 9×10⁻¹⁰。另用 24 秒曲在 20.5 秒放入 6 秒飞行，原实现回卷后会归零。修后连同下一轮 0.014 秒出手一起测，接缝前后 100 ms 与连续合成最大误差小于 0.00004。
- [host-track.mjs](host-track.mjs) 从空工程经 Session.propose、采用、取消、换位、重开，调用实际 WASM 和 [app/soundtrack.ts](../../app/soundtrack.ts)。两种气质分别在 2 米命中、6 米落空。第 32 帧无结果，第 33 帧 1.1 秒目标 ID 从 2 变为 −1，四份工程重开后每声道 84000 个采样完全一致，24 kHz、3.5 秒。[实测](C:/Users/26349/Documents/SkillStudioDev/contrib/music/interactive/host/metrics.json) · [命中工程](C:/Users/26349/Documents/SkillStudioDev/contrib/music/interactive/host/flow-contact.skillproject) · [落空工程](C:/Users/26349/Documents/SkillStudioDev/contrib/music/interactive/host/flow-miss.skillproject) · [命中混音](C:/Users/26349/Documents/SkillStudioDev/contrib/music/interactive/host/flow-contact-full.wav) · [落空混音](C:/Users/26349/Documents/SkillStudioDev/contrib/music/interactive/host/flow-miss-full.wav)。宿主关闭音效会改变音乐让位，所以另存全混减去音效的 `-music-post.wav`。此动作无单独飞行事件，独立页的飞行声为示范。
- 当前主工作台 [app/index.tsx](../../app/index.tsx) 组装界面的「声音」有技能声音、背景音乐、音量和留白，点「试听整段」产生候选。工程只保存三段文字和两个开关，录像源码对配乐工程使用双声道。独立页有自己的混音参数与示范音色，主工作台有独立的挥击声处理，部分动作会省略落空声。双轨编辑器、逐音符和事件表尚未内嵌到宿主，没有核验已发行版本。主线接力可复用本线页面和分轨，保持宿主的实际事件与专用音色。未改公共文件。

### 复跑和限制

[README](README.md) 有完整复跑命令及文件格式。新增独立测试为 `intro.test.ts`、`inflection.test.ts`、`interactive.test.ts`、`timeline.test.ts`、`duet.test.mjs`。TypeScript 与 23 项独立测试、原页面和双轨页浏览器回归均通过。新增交付脚本为 `deliver.mjs`、`earcheck.mjs`、`listen.mjs`、`audio-preview.mjs`、`host-track.mjs`。转位或伴奏极简时仍可能误判和弦。跨风格重编再改回可能改变三度，精确恢复请用撤销。以下记录保留首修和初版数据，当前源码、接线状态与本次数字以上文为准。

## 历史记录 · 首次交叉复测

[首次修正后的存档](C:/Users/26349/Documents/SkillStudioDev/contrib/music/cross/previous.html) · [修前原脚本输出](C:/Users/26349/Documents/SkillStudioDev/contrib/music/cross/before/players.json) · [修后原脚本输出](C:/Users/26349/Documents/SkillStudioDev/contrib/music/cross/after/players.json) · [逐组声部和源文件指纹](C:/Users/26349/Documents/SkillStudioDev/contrib/music/cross/comparison.json) · [响度读数](C:/Users/26349/Documents/SkillStudioDev/contrib/music/cross/levels.json)

**定位。** 按 [avcheck/players.ts](../avcheck/players.ts) 的 `runPlayerCases` 原样复跑，换到本线输出目录。首轮 18 对、4 条续改与 [avcheck/cross-baseline.json](../avcheck/cross-baseline.json) 逐项一致。36 条输入只生成 2 种曲谱。原 `planMusic` 在新建时只按厚重一类词挑两份总谱，舒缓也落在默认三拍曲。其余风格、用途及多种情绪未参与编配，第 14 组的“紧张”才切换到四拍曲。缓存键和整轨哈希均正确。

**改动。** [design.ts](design.ts) 将风格、情绪和用途分开解析，补上“小声”的音量指令，已有曲子的纯音量编辑保留音符。新 [arrange.ts](arrange.ts) 用原谱的低音和分解和声估计每小节的和弦。在相同四拍谱上生成摇摆爵士的行走低音与错拍和声、蓝调的长短拍与五六度交替、民谣的分解拨弦、古典的弦乐与内声、摇滚的五度重音或电子的反拍低音。情绪改变连断、重音、音区和层次，用途改变换气、乐句空位和低音推进。没有把验收句子或题号写进编曲器。保留了原有两首总谱、合成器、事件响应和渲染源码。没有对音频额外加噪、扰动种子或把输入哈希写入声音。

| 原判定 | 修前 | 修后 |
| --- | ---: | ---: |
| 只换风格，整轨相同 | 6/6 | 0/6 |
| 只换情绪，整轨相同 | 5/6 | 0/6 |
| 只换用途，整轨相同 | 6/6 | 0/6 |
| 续改，原脚本标成 fail | 3/4 | 0/4 |

种子 18473，强制演奏种子 10207，16 kHz 双声道，无事件，比较完整左右 Float32 PCM 的 SHA-256。18 组修后均为 `pcm-change`。各轨均为 96 BPM、30 秒，复渲的 36 份原始音频指纹与原判定器逐一相同。两条只改音量的续改均获 `pass`，旋律与拍速不变，左声道 RMS 各降低 3.10 dB。另两条获 `pcm-change`，蓝调续改降低 2.10 dB，往事加温暖降低 0.50 dB。没有调整邻线判定。TypeScript、10 组本线测试及离线浏览器保存重开回归通过。

**听觉证据。** 第 1 组[爵士](C:/Users/26349/Documents/SkillStudioDev/contrib/music/cross/matched/01a.wav)和[蓝调](C:/Users/26349/Documents/SkillStudioDev/contrib/music/cross/matched/01b.wav)各有 9 个主旋律音、25 个持续弦乐音。低音音符由 48 个变成 90 个，伴奏、鼓组和低音的起拍与演奏均可在谱面查看。18 对均有音符数据改变。另把两轨各自除以整体 RMS，差波的 RMS 范围为 0.188–1.408，纯增益变化在此量法下为零。这个辅助值不作为通过门槛。

按 [avcheck/quality.ts](../avcheck/quality.ts) 的恒定增益办法另导出 36 份试听副本，复读 −22.01 至 −21.99 LUFS，最高真峰 −5.44 dBTP，无压缩和变速。ffplay 完整原速播放第 1 对，另播第 2、3、17 对各自头 5 秒，8 次均正常结束。该对话没有主观听觉输入，未测真人识别率。**接力项** 为优先盲听归一后差异最小的第 17 组[不安](C:/Users/26349/Documents/SkillStudioDev/contrib/music/cross/matched/17a.wav)和[开心](C:/Users/26349/Documents/SkillStudioDev/contrib/music/cross/matched/17b.wav)。当前对话用途压低主旋律后，两种情绪可能较难分辨。编配只覆盖六类曲风，和弦估计按小节处理，转位和一小节多和弦可能误判。主线需在接入时保留 `arrange.ts`。本轮未改邻线页面、基线、服务和主工作台，邻线既有 `latest.json` 和盲听刺激仍是其生成时的版本，下一次邻线复核需重新导出。

**复跑。** 在 README 指定的 SkillStudio 根目录及 C 盘临时目录配置下执行以下命令。`baseline.json` 截取修前配乐量表，`cross.mjs` 先核对邻线基线与原句，再调用原函数，所有输出重定向至本线 C 盘 `cross/` 下。`match.mjs` 只制作额外试听副本和复听页。`player.test.mjs` 可另测原离线工作台。

```powershell
node node_modules/typescript/bin/tsc -p contrib/music/tsconfig.json
node --import tsx --test contrib/music/music.test.ts
node --import tsx contrib/music/cross.mjs
node contrib/music/match.mjs
node contrib/music/preview.mjs
node contrib/music/player.test.mjs
```

## 初版交接与底稿实测

2026-12-13 · Windows x64，AMD Ryzen 9 8945HX，Node 24.13.0。用 CPU 合成，浏览器自动化禁用 GPU。未启动游戏引擎、公共模型服务或另一个工作台。修改范围为 `SkillStudio/contrib/music/`，音频与预览在 [C 盘输出目录](C:/Users/26349/Documents/SkillStudioDev/contrib/music/)。

## 交付与复现

- [单文件试听页](C:/Users/26349/Documents/SkillStudioDev/contrib/music/index.html)可直接打开。[桌面](C:/Users/26349/Documents/SkillStudioDev/contrib/music/player.png)和[窄屏](C:/Users/26349/Documents/SkillStudioDev/contrib/music/phone.png)为实际页面。后台常驻启动被环境策略拒绝，已用前台测试验证回环端口 49333，测试后关闭。离线页可独立运行。
- [水上折光](C:/Users/26349/Documents/SkillStudioDev/contrib/music/water.wav)和[山下有雷](C:/Users/26349/Documents/SkillStudioDev/contrib/music/thunder.wav)各有[轻盈谱](C:/Users/26349/Documents/SkillStudioDev/contrib/music/water.music.json)和[沉稳谱](C:/Users/26349/Documents/SkillStudioDev/contrib/music/thunder.music.json)。原始音符、事件、修改语句和离线生成入口均随源码提供。
- [复现命令与接口样例](README.md)覆盖类型检查、独立测试、作品、分轨、联调与浏览器。核心入口为 `designMusic(text:string,base?:MusicRecipe):MusicRecipe` 和 `renderMusic(recipe:MusicRecipe,events:readonly MusicEvent[],duration:number,sampleRate:number):Stereo`，事件包含 `kind,time,duration,seed`。`Stereo` 的两声道为 Float32Array。
- 完整测量在 [metrics.json](C:/Users/26349/Documents/SkillStudioDev/contrib/music/metrics.json)。以 48 kHz、16 位、双声道 WAV 保存。FFmpeg 的 ebur128 滤镜检查综合响度与真峰，代码中的峰值取量化前双声道绝对值最大值。

```powershell
# 在 README 设置的 $out 下复核响度和原速播放，不改变系统音量
foreach ($name in 'water','thunder') {
  ffmpeg -hide_banner -nostats -i "$out/$name.wav" -filter:a ebur128=peak=true -f null -
  foreach ($cut in '','-solos','-seam','-compare') {
    ffplay -hide_banner -loglevel error -nostats -nodisp -autoexit -volume 14 "$out/$name$cut.wav"
  }
}
```

## 总谱与实测

先从文字创建，再对第二段与尾声单独改动。轻盈版把展开段的拨弦调到原有的 70%，尾段鼓组减半。沉稳版把展开段弦群调至 127%，尾段鼓组降至 70%。两首均 12 小节，起句、展开、回旋各 4 小节。谱面分别有 208、251 个音符，轻装饰音可按种子抽稀。

| 项目 | 水上折光 | 山下有雷 |
| --- | ---: | ---: |
| 每声道采样 / 时长 | 1,152,000 / 24 s | 1,440,000 / 30 s |
| 最后一次 demo 渲染 | 690 ms | 613 ms |
| 整曲峰值 | 0.3390 | 0.6383 |
| 综合响度 / 响度范围 | −22.4 LUFS / 2.9 LU | −20.9 LUFS / 4.1 LU |
| 真峰 | −9.4 dBTP | −3.9 dBTP |
| 主旋律峰值 | 0.1304 | 0.1835 |
| 拨弦峰值 | 0.2147 | 0.2865 |
| 弦群峰值 | 0.1617 | 0.2084 |
| 低音峰值 | 0.1554 | 0.1658 |
| 鼓组峰值 | 0.1542 | 0.4053 |
| 应答峰值 | 0.1908 | 0.1571 |
| 六轨重加与整曲最大绝对差 | 7.46 × 10⁻⁸ 以下 | 1.20 × 10⁻⁷ 以下 |
| 首尾跳变，左 / 右 | 0.000069 / 0.000378 | 0.000910 / 0.000687 |
| 曲内相邻差 RMS，左 / 右 | 0.00425 / 0.00442 | 0.00407 / 0.00416 |
| 两轮相同事件的最大声道 RMS 差 | 8.65 × 10⁻¹⁰ 以下 | 7.83 × 10⁻¹⁰ 以下 |

试听页和录音导出都调用同一个渲染器。循环从谱尾预演 3.8 秒并保留尚未释放的音符，预先建立空间尾音。单轮渲染和连续两轮的第一轮逐采样一致。无事件的非零循环起点另做了多轮回归。默认两个工程均未进入 0.7 以上的软限幅区，手调过载会触发软限幅，此时各轨独立渲染再相加可能不同。计时受同机负载影响，独立审计那一次用时 1.10 / 2.67 秒，不能当作实时回调预算。

### 同一时间的触发比较

蓄势让持续弦群和应答更明显，主旋律稍退。出手提前 74 ms 开始收音，接触提前 56 ms。命中后先留 160 ms，再找下一个八分音符安排回答。落空收起鼓和回答，留下持续音。只调各轨包络，谱面、动作时钟和 BPM 不变。并发事件取同类包络的最大值。

| 相对无事件版的双声道 RMS 变化 | 水上折光 | 山下有雷 |
| --- | --- | --- |
| 三处蓄势中后段 | +0.83、+0.77、+2.11 dB | +1.33、+0.96、+1.57 dB |
| 三处出手后 110 ms | −5.77、−4.81、−5.91 dB | −4.19、−5.44、−6.70 dB |
| 两处接触后 110 ms | −6.22、−6.38 dB | −9.01、−7.54 dB |
| 落空后 480 ms | −6.40 dB | −6.79 dB |
| 同位置替换第一处结果，后 0.3–1.5 s 命中相对落空 | +6.18 dB | +8.34 dB |

[轻盈对照](C:/Users/26349/Documents/SkillStudioDev/contrib/music/water-compare.wav)和[沉稳对照](C:/Users/26349/Documents/SkillStudioDev/contrib/music/thunder-compare.wav)各 9 秒。每 3 秒依次为无事件、命中、落空，事件位于各小段的 0.9 秒。片段边缘有 20 ms 淡入淡出。[轻盈独听](C:/Users/26349/Documents/SkillStudioDev/contrib/music/water-solos.wav)和[沉稳独听](C:/Users/26349/Documents/SkillStudioDev/contrib/music/thunder-solos.wav)按表格声部顺序，每轨 3 秒。完整分轨为 `曲名-lead/pluck/bow/bass/drum/answer.wav`。另外两条[轻盈接缝](C:/Users/26349/Documents/SkillStudioDev/contrib/music/water-seam.wav)和[沉稳接缝](C:/Users/26349/Documents/SkillStudioDev/contrib/music/thunder-seam.wav)直拼最后和最前 3 秒，接点没有淡化。

### 发现、修正与限制

- 初版《山下有雷》10.030 秒的鼓、低音与钢琴同时起奏，真峰 −2.9 dBTP，线性峰 0.7110。低鼓增益 0.390 调为 0.297，指拨低音 0.219 调为 0.212，沙声再经一阶滤波。用相同曲谱、事件表和采样率复测，峰值仍在同一位置，降为 0.6383。保留[初版对照](C:/Users/26349/Documents/SkillStudioDev/contrib/music/thunder-v1.wav)。慢速表情控制改为每毫秒插值，振荡器仍逐样本计算。
- 首轮选段测试误把其他段的指令应用到当前选段。把选段 ID 和文字分开传递，越界时保留原谱并报告。窄屏截图发现事件文字叠在一起，现按重要性分行排布。暂停时界面位置曾比实际位置迟一帧，现同步刷新。
- 两个最终 WAV、独听串、接缝和事件对照，均通过 ffplay 本机原速播放至结束，退出码均为 0。最终整曲进程分别耗时 26.50 和 30.52 秒，含启动及设备开销。当前对话的音频工具未返回可听内容，无法直接主观判断音色、情绪或爆音，音乐品质仍需听者复核。这里的数字仅证明时长、电平、触发差异和连续性。
- TypeScript 检查和 9 组独立测试通过。浏览器离线与端口 49333 测试通过，覆盖播放、暂停定位、取消、采用、分段修改、保存、切曲、重开、整曲与选段回卷、独听和 390 px 窄屏。重开的 [UI 乐谱](C:/Users/26349/Documents/SkillStudioDev/contrib/music/ui.music.json)再次导出 WAV 与首次逐字节相同。
- 模型路径用模拟提供方测了合法替换、越权、错误 JSON 结构和回退，未评估实际大模型理解率。离线规则支持常用中文短句与少量英文词，复杂指代和任意作曲需另接模型。给已有乐谱换气质主要改密度和配器，换完整曲式可说“重新作曲，沉稳蓄势”。`seed` 改变演奏、装饰音及音色细节，主体动机来自两份原创手写谱。乐器为合成近似，未使用真人采样。没有流式实时合成器。

## 初版联调与当时的接线建议，现以顶部交付记录为准

`host.mjs` 用 `Session(emptyProject())` 新建、提案、采用、提案静音并取消，再把目标从 2 m 改到 6 m。实际调用 `createRuntime(bytes)`、`buildSequence`、`eventsFromSequence`、`renderMusic`、`renderSfx`、`mixTimeline`。[近位工程](C:/Users/26349/Documents/SkillStudioDev/contrib/music/host-contact.skillproject)和[移远工程](C:/Users/26349/Documents/SkillStudioDev/contrib/music/host-miss.skillproject)重开后均在 1.1 s 出手，实际结果分别为接触、落空。两份 3.5 秒混音[近位](C:/Users/26349/Documents/SkillStudioDev/contrib/music/host-contact.wav)和[移远](C:/Users/26349/Documents/SkillStudioDev/contrib/music/host-miss.wav)的峰值为 0.2833、0.1525。事件可在同名前缀 `.music.json` 中查看。使用固定的测试挂点，未渲染角色。仅声音验收。

1. 保留现有 `Project`、`.skillproject`、`actors[0]` 和运行接口。本目录未改公共代码。当前宿主是严格校验，`.music.json` 先作为配套文件。若主会话决定内嵌，建议在 `sdk/document.ts` 的项目结构加可选 `music: musicSchema.optional()`，并让 SDK 打包包含类型与校验器。运行事件与 PCM 缓存不写回工程。
2. 在视听面板调用 `proposeMusic`，记住发起时的 `Session.revision`。宿主支持乐谱字段后再把新工程交给 `session.propose(next,revision)`，沿用对比、采用、取消和撤销。未支持前切勿向严格工程塞字段。`app/audio.ts` 按展开后绝对时间表预合成，播放与跳转复用同一 PCM，停止旧源时做短淡出。
3. `app/movie.ts` 当前导出单声道。接线时把编码配置和离线音频上下文设为双声道，令配乐采样长度与影片实际音频缓冲长度一致。用 `contrib/mixlab` 统一混入前景，避免各层重复加配乐。`eventsFromSequence` 目前略过关闭声音的技能，飞行无接触时未必产生明确落空事件。若业务需要，宿主应从实际结算补发，不用预定命中时刻代替。

## 研究、来源和文件清单

- 读了 PlatinumGames 音乐总监 Naoto Tanaka 的[互动配乐案例](https://www.audiokinetic.com/download/documents/customer_profiles/MGR_Wwise_BGM_en.pdf)中横向段落、同步播放和纵向层次的对照，以及 Audiokinetic [Adventures in Music](https://www.audiokinetic.com/download/documents/WwiseProjectAdventure_en.pdf#page=151)的引言。借用段落与并行分轨分开编排的思路。未使用其旋律、录音和 Wwise 库。
- 读了 Godot [AudioStreamInteractive 的 C++ 源码](https://github.com/godotengine/godot/blob/master/modules/interactive_music/audio_stream_interactive.cpp#L627-L647)中按拍计算等待和 [_mix_internal_state](https://github.com/godotengine/godot/blob/master/modules/interactive_music/audio_stream_interactive.cpp#L830-L887)的淡化处理。这里独立实现按绝对秒让位与半拍应答。参考 [STK FreeVerb.cpp](https://github.com/thestk/stk/blob/master/src/FreeVerb.cpp)中延时长度按采样率换算和反馈阻尼，实际采用四线正交反馈与高通发送。未复制两库代码或调音常量。
- 两套曲谱、合成音色、空间算法与试听页图形均为本次原创，可随本项目分发和修改。未导入第三方音频、旋律、模型或音色库。运行依赖为已有的 [Zod 4.3.6](https://github.com/colinhacks/zod)，保留原 MIT 许可和署名在离线 HTML 中，未改库。构建、测试沿用 esbuild、tsx、TypeScript、playwright-core 和本机 Chrome。FFmpeg 与 ffplay 仅作本机测量和播放，不随作品分发。
- `index.ts` 为公共出口。`types.ts`、`scores.ts`、`design.ts`、`proposals.ts` 负责数据、乐谱、离线修改和模型提案。`instruments.ts`、`render.ts`、`wav.ts` 为声源、混音、文件编码。`examples.ts`、`demo.ts`、`review.ts`、`host.mjs` 负责样例和联调。`player.html`、`player.ts`、`worker.ts`、`preview.mjs` 是独立试听。`music.test.ts`、`player.test.mjs` 和 `tsconfig.json` 为测试与检查。使用和结果见 `README.md`、`RESULT.md`。
