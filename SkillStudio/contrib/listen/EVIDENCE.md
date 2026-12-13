# 星织声音设计证据手册

**普通玩家最值得先听的三个问题是“谁出手了”“接到了吗”“下一下从哪里开始”。** 同一招的出手声可以随角色改变。确认接触的声响需要跟着结果走。听六次连发时，上一下的尾音、下一下的起音和底下的音乐要放在一起审。以下“工坊试法”均为本项目的对照设计。

## 职业团队怎么做

| 来源与证据位置 | 团队公开说明的做法 | 工坊试法 |
|---|---|---|
| Riot，2020，*The Frequencies of Folklore*，小节 *Defining the Sound of Spirits* 与紧随其后的 Riven 案例 | 音效师从概念美术讨论共同质感，靠气声的混合、和声协和程度区分两组人物。一位音效师向熟练玩家学习连招，再把注意力放在声音前端，处理叠放时的清晰度。 | 固定出手和接触帧，把出手的音区和起音换成两种读法；用六连发复查。角色辨识度最终要请听众判断。[Riot 制作访谈与前后音例](https://www.leagueoflegends.com/en-us/news/dev/the-frequencies-of-folklore/) |
| Riot，2021，*Ask Riot: Let’s Talk Clarity*，关于重复施放太吵和语音过多的两个问答 | 音效负责人表示技能声音有主次，玩家反馈能发现引人分心的声音。语音负责人讲到根据局面调节句长，在动作密集时简短，剔除多余台词。 | 在相同输出音量下听六次，然后换位落空；记录最抢耳的是哪一次。语音的取舍启发了出手前留白这一题，155 ms 是本地样值。[Riot 音效与语音负责人问答](https://www.leagueoflegends.com/en-gb/news/dev/ask-riot-let-s-talk-clarity/) |
| 暴雪，Scott Lawlor、Tomas Neumann，GDC 2016，*Overwatch — The Elusive Goal: Play by Sound*，幻灯片 *A Clear Mix / Buckets*、*3rd Person Weapon Fire*、*Gameplay Information Through Sound* | 团队按相对重要性分组，展示了重要性到增益、优先级、高通和音高的映射。不同人物有自己的声景，声音随场面改变。 | 本题只模拟一个听者、一个前景事件。听有效接触后 90 ms，比较旁声的 RMS，再查确认轨和窗外声音。项目中的 12 dB、120 ms 与暴雪的参数相互独立。[演讲者与场次](https://www.gdcvault.com/play/1023317/Overwatch-The-Elusive-GoalPlay) · [团队幻灯片](https://media.gdcvault.com/gdc2016/Presentations/Lawlor_Neumann_Overwatch_Play_by_Sound.pdf) |
| 天美，杨颖，腾讯 2021 年访谈，关于音乐风格统一与多样性的问答 | 音乐团队在新版本前期参与创意，使音乐、美术、玩法一起设计，并谈到结合中西乐器维持共同风格。 | 先写玩家能听懂的动作和性格，再选发音方式。用相同音高比较敲击与拨弦，观察伴奏中能否认出角色。[腾讯对天美音频负责人的访谈](https://www.tencent.com/en-us/articles/2201153.html) |
| 天美，吴盛强，《声音设计与〈王者荣耀〉》，大会发言整理稿，技能标签和英雄主题曲两段 | 发言者说明技能和角色有听觉标签，用来区分相似武器。主题曲案例用木制打击表达傀儡的材质，并分别讨论人物和傀儡的配器。这里引用演讲者陈述，网页是媒体转载。 | 给音色记下“激励方式、音区、尾长、节奏功能”。同一组乐器也能做两种性格。让用户听成品选择，避免从肤色、造型或角色名直接指定声音。[吴盛强演讲整理稿](https://www.taptap.cn/moment/15223441737123329) |

## 交互音乐从哪里接入

| 系统 | 可以核对的机制 | 工坊可借鉴的边界 |
|---|---|---|
| Wwise | *The Wwise Project* 的 *Defining Interactive Music Transitions* 与 *Authoring Transitions* 给出环境段、动作段、来源与目的、可选过门和退出位置。可立刻退出，也可等到下一网格或小节。Soundcaster 可把多种模块及游戏同步设置存成试听场景。 | “下一句跟上拍子”交给伴奏的小节边界，“接到的那一下”交给实际接触事件。当前试听只有固定四音伴奏和事件让位。可在同一份输入上试下一小节接入的效果。[Wwise 转场矩阵](https://www.audiokinetic.com/download/documents/WwiseProjectAdventure_en.pdf#page=168) · [退出位置与前后余音](https://www.audiokinetic.com/download/documents/WwiseProjectAdventure_en.pdf#page=170) · [Soundcaster 定义](https://www.audiokinetic.com/files/?get=2015.1.9_5624%2FWwise_UserGuide_en.pdf#page=32) |
| FMOD Studio | 手册 *Working with Instruments* 介绍参数页上的触发区与 Multi Instrument 播放列表。后者默认 shuffle。术语表 *Quantization* 说明拍点和小节取决于时间线的速度标记。 | “每次拨法略有区别”与“下一段等到下一拍”是两个控制。实验固定微变顺序让两版可复现。手册里的 instrument 也能触发事件或快照，在玩家面板中用“声音段”更贴切。[FMOD 2.04 Instruments §5](https://www.fmod.com/docs/2.04/studio/working-with-instruments.html) · [Quantization §28.143](https://www.fmod.com/docs/2.04/studio/glossary.html#quantization) |
| MetaSounds | Epic 的 *Creating Procedural Music with MetaSounds* §1.2–1.4 用 BPM 换算周期、重复触发并计数，再从音阶中取音高，驱动振荡器。示例将换旋律做成单独输入，编辑器可直接播放。 | 把触发时刻、发音参数、每次微变和试听控制分开。作品帧转成采样位置，出手的帧不随耳感试验变化。当前合成在 CPU 生成 PCM。[Epic 程序音乐教程](https://dev.epicgames.com/documentation/unreal-engine/creating-procedural-music-with-metasounds) |

把第 31 帧接触映射到环境音乐有两种时刻可听。30 fps 时它发生在约 1.033 s。假设 120 BPM、四四拍、第 0 帧为小节线，下一拍在 1.500 s，下一小节在 2.000 s。确认音仍落在第 31 帧；过门或伴奏可以等到第 45 或 60 帧。这里的换算是本项目的接线举例，盲听题只测即时事件。

## 读过的开源实现和资源许可

| 资源 | 实际阅读和采用的范围 | 来源与许可 |
|---|---|---|
| Tone.js，提交 8a5f0c8 | 读过 PluckSynth 的噪声源、低通梳状滤波、按频率决定延迟、释放时减小共振。试听器借鉴拨弦的激励和有损延迟思路，自写固定种子环形缓冲及包络，未搬入库源码。 | MIT，复制软件或实质部分需保留版权及许可声明。[固定版本实现](https://github.com/Tonejs/Tone.js/blob/8a5f0c8db4a3c3bda1f6f5a483dbbb450d51c126/Tone/instrument/PluckSynth.ts) · [许可](https://github.com/Tonejs/Tone.js/blob/8a5f0c8db4a3c3bda1f6f5a483dbbb450d51c126/LICENSE.md) |
| GRAME Faust Libraries，提交 c0af057 | 读过 envelopes.lib 中 ar 的时间单位、从秒到样本的换算及自释放行为。试听器把起音、衰减和尾端淡出写成独立时间参数，用自己的线性起音与指数衰减。 | 该文件头标明 LGPL-2.1-or-later 加 Faust 编译输出例外，文件内另标函数作者。例外适用于所述编译输出。此次仅研读。[固定版本文件头与 ar 实现](https://github.com/grame-cncm/faustlibraries/blob/c0af057525166fea01a83c8b86e2079a450edee2/envelopes.lib#L19-L113) |
| Zod 4.3.6 | 使用主工程现有依赖校验音色、题目回答和工程。试听单页通过 esbuild 打包使用的校验逻辑，HTML 中保留本机包完整 MIT 声明。 | 原作者 Colin McDonnell，MIT。未修改上游源码。[Zod 仓库](https://github.com/colinhacks/zod) |
| 本次交付的试听音频、短动机、配方和听辨题 | 工坊研究线原创。敲击音使用衰减模态，拨弦使用合成激励，四音伴奏、两种读法及各变体均由可编辑参数生成。host 文件由现有 app/audio.ts 合成，沿用本工程声音实现。可在本项目内使用、修改、重新渲染。 | 音源见 index.ts、listening.json、fixture.ts 与宿主 app/audio.ts。第三方讲座、商业游戏声音、教程示例音频及模型权重未进入试听文件。 |

## 术语怎样落到一句玩家话里

| 玩家可能说的话 | 专业含义与控制对象 | 试听时要守住什么 |
|---|---|---|
| “这个人轻一点，手一扬就起来。” | 出手的音区、起音和发音质感。flow 上移出手音区并缩短起音。 | 用相同间距和接触声音确认动作时刻。 |
| “压住劲才放，碰到的时候照旧。” | 出手往低音区走，起音较慢。weight 的低音同样有清楚的音头。 | 技能出手、角色移动和目标位置相同。可测音区与起音峰值。 |
| “旁边让一下，我要听清落点。” | 前景优先级、短时让位和恢复。让位仅由实际主接触触发。 | 单独听确认轨，再听全混音，落空时旁声不该无故缩小。 |
| “头一下前空一口气。” | 预留无声区间，轻淡出入以免削出点击声。 | 先问想让伴奏停还是想让手晚出。breath 只改变伴奏，出手逐样本相同。 |
| “都是它的声音，六下别像复制的。” | 音高或音头的受限微变、播放列表选取、重复间隔。repeat 将变幅限制为 48 音分以内的单侧偏移。 | 核对是否能认作同一种音色；连续听数轮再记录疲劳。波形变化只说明多样性。 |
| “像手指勾一下，别把整个曲子升调。” | 激励方式、共振、阻尼、音高各有作用。string 只换敲击/拨弦合成方式。 | 同一音区、音量参考、同一事件。先听出手截段，再听完整组合。 |
| “就把出手拖的尾巴收掉。” | 声音尾长、停止后的释音与宿主总时长是不同参数。short 只缩短出手尾音。 | 拖动定位后手动重听。确认轨与伴奏逐样本比对。 |
| “底下再走一层，接下一句时别绊一下。” | 同时增减声部属于分层，换乐段需要入口、出口、过门与拍点。 | 先定 BPM、拍号与首拍，然后问是下拍还是下小节进入。此项用于接线讨论。 |
| “亮一点。” | 可能指更高的音区、更多高次分音、更清楚的瞬态，也可能指视觉亮度。 | 播两种单项候选，让玩家指选。不要默认抬总音量。 |

## 在编辑台如何复核

1. 先听原站位的原声整段，再听同一题的 A、B。首轮不显示答案，设备音量保持一致。第 17 帧出手，第 31 帧确认，在“首次碰响前后”里听同样的 0.85 s。遇到辨不清的题可记“听不出”。
2. 对角色读法，固定表演和事件，先听出手，再听与伴奏和确认轨的组合。两版单音按等长 RMS 对齐；不同音区和材质仍可能有不同主观响度。手机外放、耳机可各做一轮。
3. 对重复疲劳，每版整段连续听五遍，另记开始觉得抢耳的遍数和发次。“听不出”和“听出但厌烦”应分别记录。当前没有玩家样本，无法给出人群偏好率或舒适度。
4. 换位再听。第一位演员和技能编号不变，两个对手移出范围。出手六下，人物接触确认轨为零。实际宿主版另有 host-hit.wav 与 host-miss.wav，可以听到工作台的蓄力和玻璃质感。
5. 试改出手的音高、发音方式或尾长，听已采用版和候选，从相同起点重放。采用后可导出音色、刷新并导入为新候选。主工程里的声音修改仍需经过 Session.propose，独立音色侧车只在试听页生效。
