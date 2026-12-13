# 星织创作与运行 SDK

## 决定一招里的哪一刻发生什么

图连线新增 `when: 'start'`。从上游实际开始的时刻加上 `wait` 秒，例如第 3 帧用 `3/project.fps`。第 0 帧是开始。已有 `skill.link` 五种条件原样保留，使用新增条件须传入 `graph.edges`。同刻的出手先采样，再执行该时刻才开始的位移。出手前已经移动的角色按新的位置绑定。行为并行，不占角色动作，主动近战仍等到可以接招。

在已选招式上调用 `cueEdit(project, '这招第6帧向前冲3米', id)`，再用 `cueEdit(candidate, '把突进挪到第12帧', id)`。未识别的文字返回 undefined，存在歧义时给出提示。口语的“一半”按修改当时的出手时长换算为秒，“早一点”默认提前 0.1 秒。示例 27、28 只差一条连线的时间，29 增加并行护盾。

`borrowSkill(target, {from, when:'contact'}, source, entry, {branch:true})` 返回 `{project,entry,mapping}`。把 project 交给 Session.propose，entry 是新入口，mapping 是原节点到新节点的 Map。branch 省略时仅借一招。按需复制动作附件、裁剪区间、行为、锁和结构化笔迹，源工程中的场景、配乐、角色和技能栏不会覆盖当前工程。宿主可传入 options.makeId 生成唯一且稳定的编号。示例 30 在命中后借入工程 02 的两段。

表现层按当前时间一次性采样 `sampleLift(sequence.casts, targetId, now, project.fps)`。把返回的 offsetY 米加到这一帧按逻辑位置摆好的显示骨架，pose.time 秒用于收腿，保持原落地时间。不要把偏移累积到逻辑坐标。连续挥击时 planSteps 可提供 transfer，其中 left 和 right 分别是两侧水平步幅倍率，load 从右脚承重 −1 过渡到左脚承重 +1 或相反，blend 是交接权重。未提供时使用原来单步的 stride。

## 从单招接出新分支

`graphOf(project)` 读取已有边。`attachNode(project, fromId, when, node, options?)` 能接入一个已有的入口 ID，或传入 `{skill, behavior?}` 创建并连接新段。触发条件沿用工程的 `release`、`finish`、`contact`、`miss`、`active`，可选的 `wait` 单位为秒，`passive` 决定是否与当前主动动作并行。返回完整候选，交给 `Session.propose`。本轮示例 23 与 24 只差一个范围值，25 由远程、位移与范围动作组成。

单招视图从技能字段和条件边生成。内部的组成关系保留在原字段中，只有实际触发条件存入图边。单个节点仅允许一个上游，循环和无效连接会被拒绝。编辑技能时应合并原有 `expression`，以保留未修改的步法和外观。

## 角色如何迈步

用 `const steps = planSteps(sequence.casts, project.fps)` 为本次主动表演计算步序。换绑、重新编排或修改工程后重新计算。每帧用 `steps(now)` 取得左右脚各自的迈步进度（0 为原位，1 为落点）和步幅倍率，`now` 使用序列秒数。混合两段姿势时，两段传同一帧的步序。脚抬起的高度与进度的正弦有关，步幅单独缩放水平落点，不能将缩短的步幅当成尚未落地的进度。没有可处理的动作时返回 `undefined`。示例 22 可以试指定左脚，示例 26 另有改变实体位置的移动节点。

内建近战挥击使用可选 `expression.step`，值为 `auto`、`stay`、`left`、`right`。默认从持物侧起步，连续动作优先轮换上次迈出的脚，被动触发不占步序。可选 `stride` 为 0.4 至 1.1 的无量纲倍率，默认 1。落空也走完步法。自带动画和旋转使用自身的腿部轨迹。真实根位置仍由运行时的 `motion` 提供。

## 表现与连招

工程 18 至 21 展示普攻接重击、突进接上挑、穿身回位和远程墨色。旧工程可以省略 `skill.expression`。动作幅度 `amplitude` 与力度 `weight` 都是无量纲倍率，默认 1，范围 0.4 至 1.8。明暗 `shade` 为 `light` 或 `ink`，默认 `light`。它们不改变目标、判定范围、接触时间或动作占用时长。

调用 `impactEdit(project, '这下再狠点', selectedId)` 取得候选的 `project` 和 `selectedId`。先播放，采用后再替换原工程。未识别的追改返回 `undefined`，锁定和指代不清等错误交由界面提示。可用“这一套动作幅度再大点，打得更重，特效改成黑紫色”修改同一连招中的招式。

宿主从 `buildSequence` 取真实施放记录。相邻位移和近战之间用 `leadTime(previous, cast)` 取可提前准备的秒数，从 `cast.start - lead` 起混入下一姿势。用 `gestureTime(cast, now, fps, lead)` 采动作的局部秒数，`now` 是相对序列开头的秒数，`fps` 是作品帧率。角色位移、运行时采样、声音和接触仍按序列时间走。落空与免疫不产生命中停顿。自带动画片段沿用其原时间。外部渲染器需自行处理姿势混合、材质和音画输出。

## 让玩家自己配招

可直接执行 `node examples/loadout.mjs`。该示例读取包内的 WASM，从空白用两段口语配招，交换普攻和大招，核对近处与远处的接触、位移和返回。示例 15 至 17 是工作台实际保存的可编辑工程。

- `slotEdit(project, text, selectedId?)` 返回候选 `{project, selectedId}`。没有识别出装配或排列指令时返回 `undefined`。同类入口有多个时，宿主展示名称让玩家点选。
- `bindSlot(project, entry, role, name?, replaceId?)` 用稳定的入口 ID 引用动作及后续分支。同一个动作可以在多个位置使用。类别为 `basic`、`skill`、`ultimate`，允许多项同类。换绑沿用原槽 ID，`unbindSlot(project, slotId)` 只解除引用。
- `composeSlots(project, slotIds)` 把顺序展开成新的动作和蓝图。允许重复使用，副本彼此独立。原稿与副本总计最多 16 段。只要独立连招时用 `projectSlots(project, slotIds)`。从 `previewEntry ?? skills[0]?.id` 开始试放，按稳定 ID 找节点。
- `createInputQueue(project, runtime, options?)` 供交互宿主使用。`enqueue({id,slotId,at})` 中 id 是本次按下的唯一编号。用同一单调秒钟调用 `advance(seconds)` 取得结果，`window(slotId)` 查接招时刻，`live()` 取仍在播放的片段。宿主提供输入映射。工作台的「生成连招」是预编排。
- 施法者排在 `actors[0]`。坐标采用右手系，Y 向上，距离为米。穿身按宿主提供的瞄准方向选取可达目标，接近战时预留下一段的表演空间。回位朝本次序列第 0 秒的脚点移动，均受位移上限约束。宿主负责导航、地形碰撞和动作渲染。

ES2022 模块和 TypeScript 声明，依赖 zod、fflate，使用宿主提供的 WebAssembly 和 Web Crypto。可单独运行，无需工作台、浏览器 DOM、Three.js 或其他工作区项目。npm 包包含单次施法内核、状态和联动求值、字段约束、创作事务、造型参数、打包读写、工程和命令行示例。宿主自行提供角色、动作挂点与渲染。

在 SkillStudio 目录运行以下命令。

```powershell
npm ci
npm run build:sdk
node dist/sdk-package/examples/sample.mjs
npm pack ./dist/sdk-package
```

在独立 Node 22.16+ 项目中安装生成的 tgz 后，运行 `node node_modules/@skillstudio/sdk/examples/sample.mjs`。可依次追加 .skillproject 或 .skillpack 路径、技能 ID、秒数。示例以身高估计手部挂点，仅展示接入逻辑。正式演出请提供动画实际挂点。

```js
import {readFile} from 'node:fs/promises'
import {createRuntime,projectSchema,timeline,actionDuration} from '@skillstudio/sdk'
const bytes = await readFile(new URL(import.meta.resolve('@skillstudio/sdk/runtime.wasm')))
const engine = await createRuntime(bytes)
export function sampleAt(data,id,frame,origin,origins) {
  const p = projectSchema.parse(data)
  const s = p.skills.find(item => item.id === id)
  if (!s) throw Error('技能不存在')
  return {
    state: engine.sample(s,p.actors,frame/p.fps,origin,p.aim,origins),
    occupiedSeconds: actionDuration(s),
    previewSeconds: timeline(s,p.actors,p.aim,origin).span
  }
}
```

## 时间与坐标

- 右手系，Y 向上，距离米，角度弧度，速度米/秒。实体数组首项为施法者，其他实体按释放规则选取。使用稳定的正整数实体编号、工程内唯一的字符串技能编号。飞行物编号从零开始。地面接触 target 为 -1。
- `time = 0` 表示起势，首发在 `skill.release` 秒。实体 pos 是首发时两脚间的地面坐标，origin 是首发时手部的世界坐标。可选第六参 origins 按发射顺序传每发实际挂点，已含演员移动。可随意跳帧，contacts 是本次施放至该时刻的累计事件。宿主按施放、shot 和 target 去重。
- `actionDuration(skill)` 表示主动动作占用，内置抬手和聚气含连发保持时段，外部动作按裁切时长和变速计算并覆盖首发时刻。冷却从起势起单独计算。`timeline(skill,entities,aim,origin?)` 返回末发行程估计 last 与包含收势、拖尾和状态的预览长度 span。传入真实起手点可覆盖高差。逐发不同挂点可再加上距离首发最大偏移除以速度，折返乘二。实际命中取 sample 返回的 contacts。不可用估计值替代命中事件。
- `buildSequence(engine,skills,firstId,entities,bind)` 中 bind 接收技能、全局起势秒数、首发实体快照、是否被动，返回 {origins,aim}。结果按全局秒数 sample，含 layers、statuses、contacts。循环预览只走一轮。跨次释放状态用 mark 在同一目标上合并。宿主可调用 actionState、checkCast 判定速度、冻结、沉默、冷却和动作占用。单次施放运动由 120 Hz 内核积分，联动预览针对计划好的快照，实时多人世界随时变向或碰撞需要宿主重新提供轨迹。
- `Session` 的 propose 创建候选，accept 才写入当前会话历史，cancel 放弃，undo 和 redo 回退或重做。使用 modify 检查锁定，异步结果传回请求时的 revision 可防止覆盖玩家后续修改。
- `exportPack(project,bytes)` 输出带 SHA-256 清单、project.json 和 runtime.wasm 的 ZIP。`readPack(bytes,trustedRuntime?)` 校验清单并只读出工程与元数据，兼容无摘要的旧版。摘要用于发现文件不一致，不能证明来源。应用只应加载宿主信任的内核。动作附件内嵌，外形 rig 由宿主映射。视觉、声音和运镜为参数，由宿主适配。
- 持续旋转的内置横扫会占用起势、实际旋转和收势三段时间。`sampleTurn(skill,time)` 接收这一招起势后的秒数，返回 `angle` 弧度、`weight` 转身混合权重与 `poseTime` 原动作采样秒数。导入的动捕使用原片时间。

## 近战连段

`createStrike(kind)` 可建立 basic、heavy、rising、empowered 和 sweep。它们共用动作、范围、声音和特效字段。普通和强化普攻、重击、上挑只对准前方最近的一个敌方实体，横扫作用于整个扇区。单体筛选由 TypeScript 运行时调用 WASM 前处理，直接使用 C ABI 的宿主需要自行按 aim、area 和碰撞半径筛选。接触用角色范围计算，光刃模型的长度不参与判定。

`fighterEdit(project,text,selectedId?)` 返回含候选工程和选中编号的对象，无法完整识别则返回 undefined。SDK 不更改演员站位。使用 `buildSequence(engine,p.skills,firstId,p.actors,bind,p.graph?.edges,p.graph?.behaviors)` 联动，bind 传出手时的挂点及朝向点。工作台用 `nearestOpponent(actors)?.pos` 为近战选取朝向。以突进接近战时停距按双方尺寸和作用范围计算，实际位移不超过节点上限。

`actionDuration(s)` 是完整独播时长。相邻主动段之间用 `chainTime(s,next)` 取得最早接招秒数，随后叠加 finish 连线上的 wait。接招不能早于末次出手。外部动捕、持续旋转和腾空保留完整时长。被动分支仍在各自事件上触发。“落地再接”连到击飞节点的结束，等待 0.02 秒。没有命中就没有这段击飞，自然不会接出后招。按帧宿主可以调用 `strikePoseTime(s,cast.start,localTime,fps)` 让出手动作分别对齐 24、30、60 fps 下首次可见的接触画格。事件仍使用原始秒数。

在独立包目录运行 `node examples/fighter.mjs` 对照三份工程。源码仓库中可运行 `node --import tsx --test tests/combat.test.ts tests/fighter-author.test.ts` 检查时间和命中分支。
