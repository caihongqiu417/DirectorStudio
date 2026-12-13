# 角色入口的实时接招与冷却

独立、无伤害的 TypeScript SDK。交付 `index.ts`、`inputqueue.test.ts`、`tsconfig.json` 和本文。复用工程已有的 SDK 与运行时，无新增依赖。未改公共文件，未接主工作台、渲染或录屏。

## 接线

```ts
import {createInputQueue} from './contrib/inputqueue/index.js'
const q = createInputQueue(project, runtime, {bufferSeconds: 0.15})
// runtime 来自 await createRuntime(bytes)，每名施法者持有一条队列。
const slotId = project.slots![0].id
const accepted = q.enqueue({id: 'press-001', slotId, at: 0})
const decisions = q.advance(0)
const window = q.window(slotId)
const frames = q.live().map(p => ({
  id: p.id, foreground: p.foreground, frame: p.sequence.sample(p.time)
}))
```

- 每次按下给唯一编号，长按重传沿用原编号。按绝对秒入队，每帧单调 `advance(t)`。入队返回 queued、duplicate、late、unbound 或 full。待处理和存续表演各限 128 条，另记最近 2048 个编号。回放重建队列。
- `advance` 返回 buffered、started 或 rejected 及原因。按 `chainTime(前招,候选)` 开窗，到 `actionDuration` 后算新起手。默认可提前 150 ms，后来有效输入替换前一条，同秒先兑现到期输入。按下和兑现均检查控制。冷却中直接拒绝，仅成功起手开始计时。默认各槽独立，可设 `cooldownBy: 'entry'` 共享。沉默例外沿用 SDK 的动作属性，入口类别不参与求解。
- 从 `Project.slots[].entry` 交给 `buildSequence`。手动接招撤销未开始的主动后续，保留已触发的轨迹与被动层。只让 `foreground` 段提供角色姿态。缓存播放对象的宿主须按 `started.retained.id` 替换旧段，直接读 `live()` 则已更新。采用候选后调用 `q.setProject(next)`，换绑或解绑的旧输入返回 rebound，已起手段沿用原快照。同槽换绑保留槽冷却。
- 宿主可提供 `statesAt(t)`、`actorsAt(t)` 与 `bind`。时间均为全局秒，普通入口取首发时刻的实体，行为入口取起手时刻。缺省使用工程快照和身高估算挂点。跨段位移、状态叠加与挂点还需宿主提供，外部控制仅在手动输入与兑现时检查。换施法者编号须新建队列。

## 复跑与证据

从 SkillStudio 运行，已有 `public/runtime.wasm` 即可。

```powershell
$env:TSX_DISABLE_CACHE='1'
$env:INPUTQUEUE_EVIDENCE='1'
node node_modules/typescript/bin/tsc -p contrib/inputqueue
node --import tsx --test contrib/inputqueue/inputqueue.test.ts tests/loadout.test.ts tests/combat.test.ts
```

严格类型检查通过。独立 21 项，合并 37/37 通过，无跳过。24、30、60、120 fps 与一次推进 5 秒的输入结果相同。从空工程经 Session.propose 和采用，保存重开后 8 次按下的 9 条决策及接触目标一致，0.41 秒按下在 0.49 秒接招。更换角色、站位及入口后，从命中转到落空分支。修复两处复现问题，0.2 + 0.4 在 0.6 秒当次兑现，0.66 秒插入短招后到 2 秒仅剩旧余韵时可自由起手。

证据目录 `C:/Users/26349/Documents/SkillStudioDev/loadout/inputqueue/` 内有 `input.skillproject`、`trace.json` 与本轮日志 `tests.txt`。设置证据变量会重新生成前两项，工程与记录须配对使用。

参考 [Unity InputActionTrace 源码](https://raw.githubusercontent.com/Unity-Technologies/InputSystem/develop/Packages/com.unity.inputsystem/InputSystem/Runtime/Actions/InputActionTrace.cs) 的输入时间与绑定记录，以及 [Epic Ability Tasks](https://dev.epicgames.com/documentation/en-us/unreal-engine/gameplay-ability-tasks-in-unreal-engine) 的事件完成和取消方式。仅借鉴设计，无外部代码或资产引入。
