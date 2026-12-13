# 组合验收实测结果

2026-12-13 03:06 公共构建已通过画圈、缩圈、缩短蓄力、撤销重做及标准工程保存重开。旧笔迹作品直接导入仍被拒绝。新构建与 01:49 三线验收基线分别记录在 [画面复测](DRAWING.md)。

2026-12-12，Windows、Node.js 24.13.0。14 个公开接口组合用例中 **11 项通过，3 项失败**。独立测试另含摘要与磁盘重开两项，共 16 项，13 项通过，3 项失败。TypeScript 检查和 ESM 构建通过。用构建产物重新运行后，失败编号与源码运行一致。[机器可读实测结果](measured.json)

## 影响作品的两个复现

以下帧号从零计。两个工程都是 30 fps。判定半径为法阵半径加目标半径，人物脚底在同一平面。两例的计算都能用同一作品时刻的 `sequence.sample(t).motion` 独立核对。

| 用例 | 第 60 帧的物理预期 | 实测输出 | 单项对照 |
|---|---|---|---|
| `thaw-between-pulses` | 目标离中心 4 米，有效半径 1.4 米，第二次脉冲应落空 | shot 33 仍报 target 7，接触点 x 为 1 米，目标实际 x 为 4 米 | 半径改为 4 米时命中符合预期。反向站位及速度重测，实际 x 为 −4 米，原半径仍误报 |
| `freeze-during-windup` | 凝光在第 30 帧将目标冻在 2 米处。延时光环第 60 帧释放，有效半径 2.4 米，应走命中连线 | 延时光环保存的首发目标 x 为 4 米，shot 32 报 target −1，接了「落空后发光」 | 仅关闭凝光的冻结，目标到达 4 米，走落空连线符合预期。镜像工程在 −2 米处同样漏判 |

**解冻后的第二发。** 目标以 4 米/秒向外走，第 15 帧在 x=1 米冻结，1.25 秒解冻。联动第二招第 30 帧首发时目标静止，第 60 帧再次释放。第二发时目标已走出 3 米，接触仍落在冻结位置。最少需要两招、一条连线和一名移动目标。[输入工程](thaw.skillproject) · [可执行断言](combinations.ts)

**起势期间改变了目标位置。** 首招在 0.50 秒触发长起势。另一条边在 0.75 秒开始凝光，1.00 秒冻结目标，效果持续至 3.00 秒。长起势在 2.00 秒释放。复现位置矛盾只需前三招，工程另外保留命中和落空两招，让玩家能直接看到选错的支路。[输入工程](windup.skillproject) · [可执行断言](combinations.ts)

**建议接线修正。** 在 `buildSequence` 排演并行招式时，按全局事件时刻求各次释放的位置，覆盖已经起势但尚未释放的招式。对持续连发，在期间出现的状态生效、续期或到期边界重新求目标运动，再据实际接触选择分支。两例都需同时核对分支、接触点和最终演员位置。单次施放的 Runtime 接口可继续接收首发快照。[组合求值](../../sdk/kit.ts)

## 回拖后的施放查询

`scrub-eligibility` 的第一招占用 [0, 1) 秒，第二招占用 [3, 4) 秒，第二招冷却 1 秒。把整个 `sequence.casts` 传给 `checkCast`，回拖到第 60 帧查询第二招得到 `cooldown`，查询新的第三招得到 `occupied`。此刻没有进行中的主动动作或控制状态。只传已经起势的施放记录，结果为 `undefined`。第 3.25 秒查询第二招得到 `cooldown`，第 4 秒恢复可用。这项影响使用完整计划查询的 SDK 宿主。本轮实测入口是公开函数。[输入工程](gap.skillproject) · [施放查询](../../sdk/kit.ts)

建议在 `checkCast` 的冷却和占用判断中同时验证 `c.start <= time`，保留现有结束边界。主会话可先用完整计划运行单例，再用当前宿主的历史列表调用方式复测。

## 最小复现代码

下段在 SkillStudio 根目录的 TypeScript 进程运行。构建序列使用公开的 `buildSequence`，只提供一个有效挂点就足以重现这三个法阵工程。现成脚本还会列出每招的首发快照和接触位置。[直接运行的版本](repro.ts)

```ts
import { readFile } from 'node:fs/promises'
import { graphOf } from './sdk/board.js'
import { projectSchema } from './sdk/document.js'
import { buildSequence, checkCast } from './sdk/kit.js'
import { createRuntime } from './sdk/runtime.js'

const runtime = await createRuntime(await readFile('public/runtime.wasm'))
for (const name of ['thaw', 'windup', 'gap']) {
  const p = projectSchema.parse(JSON.parse(await readFile('contrib/scenarios/' + name + '.skillproject', 'utf8')))
  const sequence = buildSequence(runtime, p.skills, p.skills[0].id, p.actors,
    () => ({ origins: [{ x: 0, y: 1, z: 0 }], aim: p.aim }), graphOf(p).edges)
  const frame = sequence.sample(60 / p.fps)
  console.log(name, frame.motion[1].pos.x, frame.contacts.at(-1)?.target,
    sequence.casts.at(-1)?.skill.id, checkCast(p.skills[1], p.actors[0].id, 2, sequence.casts, frame.statuses))
}
```

## 通过项

| 编号 | 检查结果 |
|---|---|
| `simultaneous`、`same-time-mark` | 同刻被动边保存顺序决定施放顺序。同刻两层共用印记由达标一侧触发子分支，交换出边后随之改变 |
| `locked-draft`、`frozen-caster` | 锁定出边时不能重排或删后继，允许独立改半径。取消、采用、撤销、重做和重开保留预期作品。冻结挡住主动接招，被动和解冻后的招式正常执行 |
| `area-branches`、`range-pick` | 换位、免疫和范围边界驱动预期分支。后段按移动后的距离选择目标，3 米改为 4 米再取消，选择随工程生效 |
| `sockets` | 三发主体在出手帧分别出现在左手、右手和道具尖端的指定世界坐标。部分挂点输入的缺项使用首挂点加演员位移 |
| `graph-limit`、`runtime-limit` | 16 招满图保留。第 17 招被拒且候选与已采用版本均完整。64 人、32 发返回 2,016 个唯一接触。65 人、第 33 发及第 33 个挂点各被拒，同一内核复采结果一致 |
| `fps-seek`、`legacy-save` | 24、30、60 fps 分别逐帧按解析轨迹核对，重开后从片尾倒采至起势。旧版 link 转图保存，接触和位置可复现 |

## 收取与复测

| 文件 | 接线或用途 |
|---|---|
| [index.ts](index.ts)、[run.ts](run.ts) | Node 验收进程导入 `runScenarios(bytes, ids?)`、`summarize(results)`、`scenarioIds`。CLI 打印摘要与每项结果，任一失败返回 1 |
| [fixtures.ts](fixtures.ts)、[combinations.ts](combinations.ts)、[replay.ts](replay.ts) | 空工程编辑、世界挂点、组合输入、逐帧预期和镜像对照 |
| [test.ts](test.ts)、[tsconfig.json](tsconfig.json) | 独立 node:test 入口，逐例断言及三件磁盘样例重开，独立严格类型检查 |
| [repro.ts](repro.ts)、[thaw.skillproject](thaw.skillproject)、[windup.skillproject](windup.skillproject)、[gap.skillproject](gap.skillproject) | 可重开的原始输入和公开输出探针 |
| [README.md](README.md)、[measured.json](measured.json)、本报告 | 依赖、研究来源、命令、基准与限制 |

依赖沿用项目的 SDK、Zod 4.3.6、TypeScript 5.9.3、tsx 4.21.0、esbuild 0.27.4 和 Node 内建测试模块。实测 `public/runtime.wasm` 的 SHA-256 为 `90ea2d712fc64f6645928d18632a37ff5d2a747f2951dadcff6e9e88124adee7`，`sdk/kit.ts` 为 `596b24e9cf3ac026ac72775936fc45d6caf9334d8c02e82ee4266f1fa8edd73d`。

```powershell
$env:TSX_DISABLE_CACHE = '1'
node node_modules/typescript/bin/tsc -p contrib/scenarios
node --import tsx --test contrib/scenarios/test.ts
node --import tsx contrib/scenarios/repro.ts
```

这是 CPU 上的确定性 SDK 验收。挂点使用已知坐标，轨迹来自工程中的速度和状态，证据覆盖事件、位置、事务、重开和回拖。角色蒙皮、实际手部骨骼、画面、引擎适配和真实多人输入属于其他验收范围。上述修正由主会话落在公共 SDK 后，可用同一输入和断言取得修正后读数。
