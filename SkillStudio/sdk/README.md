# 星织创作与运行 SDK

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
