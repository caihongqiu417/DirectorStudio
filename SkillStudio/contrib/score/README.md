# 星织 · 可寻帧的演出图

用一张图安排几条彼此独立的表演。例如抬手后飞出晶体，接触才在脚下留下光圈。留在圈中就积累星痕，按 Q 令星痕绽放三次，同时把余星收回掌中。按 X 可提前收束，错过时机则自然淡去。等待、条件、回收和余韵都可单独接线。无伤害、血量或执行脚本。

[入口](index.ts) · [类型及调度语义](TYPES.md) · [实测与限制](RESULT.md) · [可编辑工程](sample/echo.skillproject) · [图](sample/echo.score.json) · [录制输入](sample/echo.inputs.json)

## 最小接入

```ts
import { createRuntime } from '../../sdk/runtime.js'
import { fromProject, compileScore } from './index.js'

const runtime = await createRuntime(bytes)
const { score, options, sequence } = fromProject(project, runtime, { first: selectedId, bind })
const take = compileScore(score, options)
if (!take.ok) throw Error(take.diagnostics.map(d => d.message).join('\n'))
const { active } = take.sample(frame)
const once = take.between(previousFrame, frame)
const physical = sequence?.sample(frame / take.fps)
```

- 独立图直接调用 compileScore。主入口通过 `describePorts(node)` 获取可连出口和参数元数据。仅把图数据交给编译器，资源名映射和音画播放由宿主掌握。主 UI、工程协议和发行包均未修改。
- fromProject 先经 SDK 校验和 buildSequence，按第一个无入边节点或给定 first 展开一轮。graph 优先于旧 link，包括空边表。支持 graph.behaviors。保留 SDK 的占用、被动、免疫、延时、共享印记及未触发原因 sequence.reason。空工程返回空图和 undefined sequence。工程或挂点非法时沿用 SDK 异常。
- bind 签名同 buildSequence，按实际骨骼传每发世界挂点和 aim。省略时用身高的 68% 作估算。技能拆为可独立挂接的动作、蓄力、轨迹、主体、拖尾、反馈、状态和逐发音效轨，位移、等待和护盾独立展开。params.skill、cast、part 可找回原设置。轨迹与反馈轨是允许显示的时间窗，实际物体和状态从 physical.layers 取。按首次不早于事件的作品帧量化，collision 只发给非免疫实体，value 为发射序号。
- 展开结果代表指定站位下已触发的一轮。换位、改动作或挂点后重新 fromProject，再应用独立分支。需要改变条件本身时，直接接 wait、if 和 interrupt。不要把展开后的延时当作重新求解碰撞。给移动范围传 tracks，必要时显式 captureMotion。
- 工程编辑走 modify 与 Session.propose，确认后 accept。图与输入用两个独立 JSON 旁文件，草稿可重新编译并丢弃。普通 .skillproject 只包含 SDK 能表示的部分。本机复拍可直接重开样例三件套。没有更改主入口或依赖树。

## 本机复现

在 SkillStudio/contrib/score 下使用现有依赖。Node 22.16+。示例用内置 WASM，复拍另需 Chrome、FFmpeg、FFprobe。程序仅使用 Playwright 路由拦截 127.0.0.1:49231，无需外部服务。视频和日志写入用户文档下 SkillStudioDev/contrib/score，重复执行同名产物会更新。

```powershell
../../node_modules/.bin/tsc.cmd -p .
node --import tsx --test *.test.ts
node --import tsx measure.ts
node --import tsx demo.ts
node --import tsx record.mjs reopen
node --import tsx record.mjs
node playback.mjs
node cache.mjs
node --import tsx record.mjs readings
node cache.mjs readings
```

快速试改可在 sample/echo.inputs.json 把 Q 从第 56 帧移到第 72 帧，或在第 45 帧插入 X。运行 reopen 即可看超时或打断。改图时试把 three.count 调为 2。重开复拍宿主只实现该样例所需的图形，改变工程物理参数后要重新生成对应输入。

## 实际参考和复用

- 读了 Epic [Ability Tasks](https://dev.epicgames.com/documentation/en-us/unreal-engine/gameplay-ability-tasks-in-unreal-engine) 的异步执行出口、任务结束和取消规则。采用限时监听和局部子树清理。
- 读了 Rete [ControlFlow 源码](https://raw.githubusercontent.com/retejs/engine/main/src/control-flow.ts) 中的端口检查和按 sourceOutput 转发。这里用帧队列、汇合计数与固定预算独立实现，没有复制代码或安装 Rete。
- 根据[美术总监访谈](https://www.uisdc.com/king-glory-art-interview)和[Riot 角色设计案例](https://www.leagueoflegends.com/en-us/news/dev/champion-insights-lillia/)把两种气质落实到起手轮廓、松手时间、色彩和声音。根据[动画教学](https://www.riotgames.com/en/artedu/character-animation)和[可读性复盘](https://www.leagueoflegends.com/en-us/news/dev/clarity-in-league/)分开看关键姿势、接触和次要特效。两版对照为本项目的验证设计。
- 参考 [Maya Playblast](https://help.autodesk.com/cloudhelp/2024/ENU/Maya-Animation/files/GUID-1C6EDC8D-DA67-490E-81F1-1205336DEBD9.htm) 与 [Epic Rewind Debugger](https://dev.epicgames.com/documentation/en-us/unreal-engine/animation-rewind-debugger-in-unreal-engine)，保留逐帧日志、固定机位、反面和原速片段。
- 直接调用本工程 SDK、WASM 和 motion 的演员加载与姿态采样。复拍用工程已有成人比例 astral、ember，源自 Quaternius CC0，见[来源与许可](../../public/actors/README.md)。原件未改，未复制模型。夜景、舞台、几何星芒、样例编排与合成音由本目录代码生成。无外部素材下载。


## “我想蓄力的时候先看见圈，蓄满了再把圈里的人震起来一点”

打开 [蓄力图](sample/charge.score.json) 和[换位输入](sample/charge.inputs.json)。第 0 帧开始蓄力并画圈，前 24 帧没有腾空指令。第 24 帧只查一次此时圈里的其他人，给每人 12 帧、高度 0.35 米的腾空表现。范围含同队其他人。如需只选对手，把 include 改为 opponents。

如果玩家只说“这个击飞太多了”，且预览中人数和高度都可能是原因，可以问“想让他们飞低一点，还是少带起几个人？”确认先飞低一点后，测试只把 rise.params.height 降到 0.18 米。再说“蓄力时间太长了”，就在刚才的预览上把 body 和 preview 一起缩到 15 帧，保留高度和半径，按新时刻重新判断目标。输入中一人正走出、一人正走入，结果应从 91、4 变为 3、4。

这组回归检查图和事件。文字理解、追问和玩家界面由其他模块负责。显示尺寸与检测范围分属不同节点，调整旋转阶段的可见道具时只应改相应 vfx 的尺寸参数。

## 画面上圈改的独立实测

在本目录运行 `node ink-server.mjs`，浏览器打开 [圈出要亮的地方](http://127.0.0.1:49231/)。页面复用同项目的画笔、选区和保存格式，在内存中接入本目录的 Score 范围查询。无需启动正式工作台。

1. 写“蓄力的时候就亮这块，蓄完让里面的人飞一点”，在右侧画圈。在预览上直接把圈画小，拖到第 44 帧看谁离地。写“蓄力太久了”点“只预览文字”，比较同一帧的两版。
2. 选“画地面范围”，写“我想这么转”，围着施法者画一圈。可以调转速和作用半径，再选“点选或圈选对象”，圈住正在转的道具。画一个更长的轮廓，点取消再试一次。采用后保存，重开 .gesture.json。
3. 自动复测另用 `node --import tsx ink-check.mjs`，不与手工页并开。复核阵营和目标用 `node --import tsx --test targets.test.ts`。主线可复用 inkScore、mapTargets 与 releaseSnapshot。见 [交接表](RESULT.md)。
