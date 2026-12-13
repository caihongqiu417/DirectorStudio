# 把 NPC 演出移到自己的项目

[接入与安装](Install.md) 列出 npm、纯 ESM、Unity 和 Unreal 的导入步骤与可运行示例。

## 先试一场四人战斗

从[《破阵》作品](../examples/eclipse.take.json)开始。它包含每镜的发起者、目标、动作、预演结果和对白音频。[《破阵》设定](../examples/eclipse.json)保留了出场表和分镜要求，可以换人、改招再制作。已生成的作品可离线播放。对照自由编排的《夺擂》时，使用同目录的 `eclipse-ai.take.json`。

在解压后的 NpcSandbox 目录用 Node.js 22.16 或更新版本运行以下命令。无需安装 npm 依赖。第一条在内存里逐帧推进，打印技能、结果与语音采样数。默认读取《破阵》，有《夺擂》时也会检查第二部作品。传入一个或多个作品路径可以改测自己的战斗。

```powershell
node review/check-standalone.mjs
node --test tests/formations.test.mjs tests/fight-plan.test.mjs
```

### 设定谁出手、谁护阵

| 设置 | 如何使用 |
|---|---|
| `genre: "fantasy"` | 开启两方战斗编排和 hero 预览。每段 6 至 12 镜。每个角色使用唯一的稳定 ID |
| `cast[].team` | 双方各至少一人，合计 2 至 8 人。省略时按演员顺序交替分配 dawn 和 void。建议全员显式填写，避免换序后改变阵营 |
| `cast[].wardBy` | 写在被保护者身上，填同阵营另一位演员的 ID。自动排演可将护阵期间的攻击改为格挡，护阵者被击中后解除。游戏里的实际护盾由宿主控制 |
| `skills`、`skillSeconds` | 可用的技能 ID 和各自的动作时长，单位秒。可选 `library[].release` 指定出手相对本镜起点的秒数 |
| `pins[]` | 镜号 `shot` 从 1 起，填发起者 `actor` 与对象 `target`。用技能时在 `action` 填技能 ID，选择敌方目标。`text: ""` 让这一镜保持无对白。所有镜头都锁定对象和原话后可跳过编剧模型 |
| `directions[]` | 按同一镜号指定技能预演，每镜最多一项。`result` 必填，`unknown` 未定、`miss` 落空、`block` 格挡、`hit` 命中。`leap` 表示尝试跃起，实际腾空时段受镜长和出手时间限制。`down` 只在命中时让目标倒下。`side` 取 1 或 −1，控制动作侧向 |

例如保留《破阵》第 2 镜双方和技能，改成贴地施放并落空。下列代码在项目根目录的 ES 模块里运行。它只重排分镜，不调用语音合成，也不会覆盖已有作品。

```js
import { readFile } from 'node:fs/promises'
import { plan } from './sdk/index.mjs'
const spec = JSON.parse(await readFile('examples/eclipse.json', 'utf8'))
const move = spec.directions.find(d => d.shot === 2)
Object.assign(move, { result: 'miss', leap: false, down: false, side: 1 })
const { beats } = await plan(spec, {})
console.log(beats[1])
```

### 绑定演员、动作和语音

1. 以 `cast[].id` 为键登记角色、骨架和声线。创作时用 `voiceIndex` 指定 0 至 3 的预置声线，或在传给 `prepare` 的合成器中绑定自己的音色。播放时把每镜 `cue.pcm` 放在 `cue.frame / take.fps` 秒开始的位置。单声道 24 kHz，每帧 800 个采样。对白可与动作同时开始，空台词也要调度动作。
2. 收到 `cue(cue, lateFrames)` 后，用 `cue.actor` 和 `cue.target` 找双方。普通动作按 `cue.action` 查动画。若 `cue.action === 'skill'`，按发起者与 `cue.skill` 查宿主已登记的技能和动画。迟到时从 `lateFrames / take.fps` 秒切入。整个动作已经错过时 Stage 会跳过。宿主若缺少绑定，保留对白并跳过施放，记录缺少的 ID，避免重复触发或误报命中。
3. 用 `choreograph(take, frame)` 读取站位和跳跃，`poses` 的顺序与演员表一致。预览采用右手系，Y 向上，单位米。技能请求只表达意图。把实际结果通过下文的 `bindReports` 回填副本，在接触帧开始反应。中断时处理 `stop`，正常结束时处理 `finish`，两处均清理持续动作、字幕和声音。

| 接入方 | 已提供 | 宿主需接入 |
|---|---|---|
| [Unity](../adapters/Unity/README.md) | `NpcPlayer.PlayJson` 调度 PCM、`CueStarted` 和 `SkillRequested`，`NpcAnimator` 映射普通动作，选装示例 [NpcSkillAnimator](../adapters/Unity/Samples~/FirstTake/NpcSkillAnimator.cs) 映射技能动画 | 配置演员、技能和待机状态，按 `cue.target` 选取目标并校验技能。原始扩展字段保留在 `LastJson`，按需另行读取 |
| [Unreal](../adapters/Unreal/NpcStage/README.md) | 组件提供 Play Json、Play Project Take、PCM 和 On Cue 等蓝图事件 | 读取 Actor Id、Target Id、Action 和 Skill，按 Current Frame 补偿动作时间，在蓝图或 C++ 调用自己的技能和 Montage |

**照着《破阵》接一遍。** 按演员 ID 建表，把 `a` 霜翎绑定到 `speak`、`tide-pulse`、`starfall`，`b` 烬罗绑定到 `approach`、`amber-arc`，`c` 星璃绑定到 `speak`、`tide-pulse`，`d` 玄烛绑定到 `violet-bolt`。Unity 把 `eclipse.take.json` 拖到 FirstTake 的 Take 槽，另加 NpcSkillAnimator，照[五行技能配置](../adapters/Unity/README.md#让破阵的技能请求播放角色动画)填入绑定。该示例用 `(player.Frame - cue.frame) / (float)player.Fps` 秒切入，镜头结束或打断时复位。UE 把文件放入 `Content/NPC`，用 Play Project Take 加载 `NPC/eclipse.take.json`，在 On Cue 中按 Actor Id 查角色，Action 为 `skill` 时用 Skill 查招式，向 Target Id 指向的角色发起请求。首镜应收到 `b` 对 `a` 的 `amber-arc`。两端会播放对白，角色模型、动作资源和命中判定须自行接入。

两个原生适配器均可播放 v1 作品。完整工作台中的编队、护阵连线、受击姿势、口型、粒子、配乐和摄影机需要在宿主中实现或另行烘焙。JavaScript 的 `choreograph` 与 `bindReports` 可以作为离线对照。轻包里的 `app/audio.mjs` 可用 `mix(take)` 生成 24 kHz 单声道 Float32 混音，若使用这条混音，请关闭重复播放的对白轨。

## 接口边界

`sdk/index.mjs` 在 Node 环境中制作作品。`sdk/stage.mjs` 可单独复制到浏览器、Node 或其他支持 ECMAScript 模块的宿主。文件里没有引擎 API、网络和模型。Unity 与 UE 都原生解析同一份 JSON，不依赖 JavaScript 运行时。

最短路径是生成一次，将作品放进游戏的资源目录。示例 [engine.mjs](../examples/engine.mjs) 逐帧模拟宿主调度，实际客户端传入自音轨首样本算起的已播放秒数。登记技能的回调只提交表演意图，是否允许施放、命中谁、实际结果都由游戏判定。

```js
import { prepare, Stage } from './sdk/index.mjs'
import { generate, shutdown } from './providers/model.mjs'
import { synthesize } from './providers/voice.mjs'
import { readFile, writeFile } from 'node:fs/promises'

const spec = JSON.parse(await readFile('examples/eclipse.json', 'utf8'))
try {
  const take = await prepare(spec, { generate, synthesize })
  await writeFile('my-take.json', JSON.stringify(take))
} finally {
  shutdown()
}
```

- `generate({messages,schema,signal})` 返回 `{value,model}`。value 是符合传入结构的对象。首轮有图像且没有用户校正的 reference 时，先单独生成画面描述。随后按可用演员、指定动作和技能表约束 6 至 12 镜。多演员以“发起者>对象”组合选取，防止自己面向自己。
- `synthesize(lines,{signal})` 接受含 text、从零起的 voice、action 的数组。返回等长 Buffer 数组。空台词对应空 Buffer。不要返回 WAV 文件头。
- `plan` 只生成意图。`compile(input,beats,providers)` 校验、配音、排帧。若已有手写对白，直接给 `prepare` 传 beats 会跳过模型。每项包含 actor、target、action、skill、text。skill 仅在 action 为 skill 时填写登记过的编号，其他动作填空字符串。动画占用和配音时长加五帧停顿取较大值。
- `await stage.replace(async signal => take)` 取消上一段，在加载成功后调用 start。过期请求即使返回也不启动。`stage.tick(seconds)` 用单调的音频时钟驱动。cue(cue,lateFrames) 每拍最多一次，晚到时按 lateFrames / fps 切入，已完全过期则跳过。整段结束调用 finish，主动 interrupt 调用 stop 并使旧请求失效。宿主在两处清理声音、字幕和持续动作。重播或向后跳转前重新载入，宿主必须自行管理不可重放的游戏事件。

## 本机 HTTP

服务只监听 127.0.0.1，默认端口 47972，可用 NPC_PORT 修改。使用 POST、UTF-8、application/json。一次只受理一个制作请求，忙时 409，输入错误 400，超过 20 MiB 为 413。断开请求会触发取消。推荐直接从宿主进程请求，网页使用同源地址。不要把此开发服务暴露给互联网。

| 路径 | 请求 | 返回 |
|---|---|---|
| /api/plan | 与 prepare 相同的场景信息，省略 beats | 未配音的 beats、模型名和画面描述 |
| /api/prepare | [示例](../examples/moon.json)，story、cast、skills、skillSeconds、pins，另可传 images、reference、voice、beats | 整段作品 |
| /api/revise | take、从 0 起的 index、完整 beat、camera，可选 instruction | 只替换一镜的作品 |
| /api/extend | take、接下来的 story、可选画面 reference | 尾部追加 6 至 12 镜的新作品 |
| /api/status | GET | busy、service、remote、neural |

图片为 JPEG、PNG、WebP 的 base64 data URL，最多四张，每张编码后不超过 750000 字符。浏览器把视频均匀抽成最多三张长边不超过 576 像素的 JPEG。SDK 入参不传视频路径。voice 可为 system 或 qwen。单镜修改沿用 take.voice。相同角色、动作和文字只换镜头时不重配。每条 pin 用从 1 起的 shot、actor 和 action，指定技能时把 **技能 ID** 写在 pin.action。作品里则拆为 action 等于 skill 和 skill 等于技能 ID。

## 多人演出

`shotCount` 每段 6 至 12 镜，省略时为 6。续演可另传镜数，完整作品最多 40 镜。Web 工作台显示 2 至 4 人。宿主使用自有演员时，数据层接受 2 至 8 位。普通群戏为 3 至 4 人提供专门的站位、视线权重和接戏机位。两方战斗的编队使用 `sdk/battle.mjs`。

1. 从 [四人示例](../examples/ferry.json) 开始。仅有故事和角色时可以省略 pins。传入 `preview: "hero"` 使用群戏表演，`weather: "rain"` 选择雨景。造型 look 的四个值为 azurite、cinnabar、harborWoman、harborMan。voiceIndex 0 至 3 绑定预置声线。宿主可直接按演员 id 换成自己的角色与音色。
2. 指定一镜时可在 `{shot,actor,action}` 上补充 `target`、`intent` 和 `text`。前两项分别指定听者和这句要完成的事。text 锁定原话，空字符串锁定无声，省略交给模型。整段每镜都有对象与意图或原话时，模型只需要填台词和语气。其他情况由模型安排缺失的人物和动作，可传 scriptReview 开启复核。
3. 一键制作沿用 prepare。只想先读稿，用 plan 获取 beats，改完交给 prepare，无需第二次写稿。修改固定原话时也同步修改对应 pin.text，以便下次重新排演。成片之后可继续用 revise。
4. `choreograph(take, frame, spread)` 来自 sdk/director.mjs。spread 是预览横向站距倍率，默认 1。poses 按 cast 顺序排列，根节点采用右手系，Y 轴向上，米制。look.weights 按演员顺序混合眼位目标，look.yaw 和 look.turn 以根节点为基准，单位弧度。手势和表情用 sdk/performance.mjs 的 performanceAt(take, frame, actorId)。宿主有自己的路径和动画时可以只消费目标和台词。Web 机位在 app/cinema.mjs，核心无需 Three.js。

## 作品 v1

| 字段 | 定义 |
|---|---|
| version、fps、frames | 1、30、作品总帧数。最多 7200 帧 |
| cast | 2 到 8 位，id、name、role。编号可用英文字母、数字、点、下划线、短横线，1 到 64 字符 |
| skills、skillSeconds | 技能允许列表和按 ID 查找的动作时长，单位秒，允许 0.2 至 15，缺省 1.5 |
| cues | 按时间顺序排列的 1 至 40 个主动作。frame 从零起，范围含起点、不含 frame + frames，不能重叠 |
| actor、target | 当前镜头两名不同演员的 ID。旁人倾听等伴随表演由宿主负责 |
| action | speak、listen、approach、retreat、guard、skill、react |
| camera | 可选 auto、wide、pair、close。引擎可将其映射到已有运镜 |
| text、pcm | 对白与 base64 原始声音。24 kHz，单声道，有符号 16 位小端，每帧 800 个采样。无语音时 pcm 为空 |
| story、images、reference、pins、chapters、timing | 创作信息，游戏按需忽略。发布到游戏前可删去私有剧情和参考图 |

场景和位置属于宿主。示例预览右手系、Y 向上、米，水平面为 XZ。核心协议只有 ID，不要求 UE 直接使用米制或 Unity 改变坐标系。跨模块位置变换在宿主完成。外部技能表采用稳定 ID，未知技能在生成和播放前拒绝，宿主还应复核自己登记过的集合。

`sdk/catalog.mjs` 的 `skillCatalog(doc)` 接受星织 skillstudio/project@1。带 animation 时占用秒数为 max(release, (end − start) / speed)。无 animation 时按 release + recovery，cast 或 gather 另加 (count − 1) × interval。超过 15 秒拒绝。0.8 + 0.9 秒按 51 帧处理。通过 `mergeSkillCatalog(take, catalog)` 保留现有镜头引用的旧技能。飞行和持续状态可能跨镜，使用可选 StudioBridge 的 createSkillTrack 与 SkillStudio 原有内核处理。Unity 的 SkillStudio 目录是面向 CinematicDirector 的另一种适配，调用其 SkillWorkbench.Place。

## 可选的表演层

下列函数在 `sdk/index.mjs` 导出，纯浏览器端也可以从各自模块导入。坐标为右手系、Y 向上，距离为米，角度为弧度，位置只作舞台走位预览。宿主负责地图、技能模拟和实际角色绑定。

- 在设定中指定 `preview: 'hero'`。调用 `prepare(input, {generate,synthesize,workshop:true,scriptReview:true})` 时先排六拍，再独立检查人物关系和结尾。可省略 scriptReview 以少跑一轮模型。工作台默认开启复核。传现成 beats 跳过编剧。直接调用 compile 也返回可交给 Stage 的技能表。扩写、换机位和重拍使用相同稳定 ID。
- `directions: [{shot:2,result:'miss'}]` 按 **1 起**镜号指定**预演**。结果可为 unknown、miss、block、hit。未确认时无命中反馈。旧作品用 `directTake(take)` 得到带 cue.director 的新副本。该对象的 release、arrival 是相对本镜起点的秒数。落空的 arrival 仅表示经过对方的预演时间。
- 用 `sdk/director.mjs` 的 `bindReports(take,reports)` 导入实际事件。index 从 **0 起**，releaseFrame、contactFrame 是整部作品的绝对帧，30 fps。hit、block 需要出手后或同帧且镜内的接触帧。miss、unknown 不得有接触帧。重复编号、演员或目标不匹配会报错。返回新作品，source 为 host。改了动作、演员或目标需重新结算，换机位保留记录。跨镜接触留给宿主事件系统。

```js
import {bindReports,choreograph} from './sdk/director.mjs'
import {performanceAt} from './sdk/performance.mjs'
const cue=take.cues[3]
const played=bindReports(take,[{
  index:3,actor:cue.actor,target:cue.target,skill:cue.skill,
  releaseFrame:259,contactFrame:274,result:'hit'
}])
const {poses,b}=choreograph(played,274)
const motion=poses[b].kinetics
const face=performanceAt(played,274,cue.target)
```

示例帧号仅适用于 [《回信》换招工程](../review/skill-audit.md)。在沙盒根目录运行 `node review/events.mjs` 可独立生成四种对照工程。角色按演员表次序采样，使用 `sdk/kinetics.mjs` 的 kineticsAt 计算身体姿势。参阅[重定向与量测](../review/kinetics.md)。

- `sdk/rhythm.mjs` 的 `pauseBefore(take,index,frames)` 设置说话前的绝对留白，0 至 60 帧。返回新作品。静音已写入本镜 PCM，旧播放器也能播。切勿再次延后音频。字幕开始于 frame + leadFrames，纯网页可用 subtitleAt。对话使用 `reaction:'stunned'` 可令听者怔住。改台词保留同一镜头的停顿。
- 浏览器的特效、衣装、运镜、面部和配乐是参考实现。Unity 和 UE 适配器按原格式播放 PCM 并抛出动作事件。接入方按需用自己的骨架、表情与场景做映射。
