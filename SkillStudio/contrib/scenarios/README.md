# 星织 SDK 组合验收

从玩家的一次编辑开始，用真实 WASM 对播放计划、演员轨迹、接触、状态和工程事务做黑盒断言。完整运行和单例运行都输出 JSON，每条失败保留编号和实测差异。[本轮结果](RESULT.md)

## 运行

在已安装项目依赖的 SkillStudio 根目录用 PowerShell 执行。SDK 要求 Node.js 22.16 或更新版本。

```powershell
$env:TSX_DISABLE_CACHE = '1'
node node_modules/typescript/bin/tsc -p contrib/scenarios
node --import tsx contrib/scenarios/run.ts
node --import tsx --test contrib/scenarios/test.ts
```

指定一个或多个编号可缩小复现范围。全量或单例运行只要有断言失败就返回退出码 1。下面最后一行单独从磁盘读取三个工程，打印第 60 帧的实测位置、接触和分支供对照。

```powershell
node --import tsx contrib/scenarios/run.ts thaw-between-pulses
node --import tsx contrib/scenarios/run.ts freeze-during-windup scrub-eligibility
node --import tsx contrib/scenarios/repro.ts
```

如需从别的 Node 测试进程调用，可独立构建 ESM 入口。以下命令也生成可在 SkillStudio 根目录运行的 CLI。

```powershell
$out = 'C:/Users/26349/Documents/SkillStudioDev/contrib/scenarios'
node node_modules/esbuild/bin/esbuild contrib/scenarios/index.ts contrib/scenarios/run.ts --bundle --platform=node --target=node22 --format=esm --out-extension:.js=.mjs "--outdir=$out"
Copy-Item -LiteralPath node_modules/zod/LICENSE -Destination "$out/zod-LICENSE.txt"
node "$out/run.mjs" simultaneous sockets range-pick
```

## 接口

```ts
const { summary, results } = await runScenarios(bytes, ['simultaneous', 'sockets'])
// summary = { total: 2, passed: 2, failed: 0, failedIds: [] }
```

入口接收宿主提供的 ArrayBuffer 或 Uint8Array。省略第二参会按导出的 `scenarioIds` 运行全组。每项结果含 `id`、`title`、`passed`，失败时另含 `error`。`summarize(results)` 可合计多个结果。未知编号和 WASM 初始化失败会使 Promise 拒绝。[实现](index.ts)

## 可编辑输入

三个 project@1 文件都从空 Session 提案并采用后保存。工作台里打开工程并从第一招播放，或由脚本重开。复现测量固定使用程序给出的世界坐标挂点和工程内的瞄准点。演员数组首位 ID 31 为施法者，目标 ID 7，时间从起势计，单位为秒和米。

| 工程 | 可单独改变的一项 | 对照 |
|---|---|---|
| [thaw.skillproject](thaw.skillproject) | 把第二招法阵半径从 1 米改成 4 米 | 第 60 帧目标已解冻，离中心 4 米 |
| [windup.skillproject](windup.skillproject) | 把「凝光」的状态从冻结改为空 | 第 60 帧两版目标分别在 2 米和 4 米处 |
| [gap.skillproject](gap.skillproject) | 把采样秒数从 2 改成 3.25 | 后一时刻第二招已开始且处于冷却 |

## 在画面上连续追改

2026-12-13 已实际拖画、输入原话、采用、取消并重新打开作品。组合样例同时含手势线的范围、笔刷线的剑轮廓和意图线的旋转节点。完整工作台、独立页和 SDK 各自的结果见 [画面复测与接力问题](DRAWING.md)。

## 玩家原话与验收步骤

玩家侧的示例、输入提示和验收用玩家会说的话，先讲想做什么，看过预览再讲哪一点想改。“轻盈流动”“沉稳蓄势”等词留给制作和审片。验收从一句话新建开始，连续追改两次。每一轮都播放实际结果，并在同机位、同站位下与上一轮比较。“这个”和“转圈时候”的指向取自当前这招和刚看到的预览。

- **蓄力重击。** 玩家说“我想要一个重击蓄力的技能，蓄力的时候显示技能范围，蓄力完击飞一点范围内其他英雄。”首轮预览看蓄力期间是否显示范围、出手时圈内谁被抬起以及抬了多高。接着说“这个击飞太多了”，结合刚才画面判断要改的是高度还是人数。两种解释都说得通时才问一句“你是觉得飞得太高了，还是被击飞的人太多了？”重播看选中的那一点。再说“蓄力时间太长了”，从起势看到出手，核对等待已缩短，上一轮调好的击飞结果仍然看得见。
- **持剑转圈。** 玩家说“我想要一个类似亚瑟的转圈圈的技能”，英雄名用于理解持剑旋转的机制，成品使用原创角色、动作和视觉。看到预览后说“想要速度更快”，重播看转完一圈用了多久。再说“转圈时候剑更大点”，只调旋转阶段画面中的剑。用同一段回放核对剑的轮廓、转一圈的时间和边缘位置的命中结果，确认第二次预览的转速和作用范围都得到保留。

## 一手方案与复用

- 阅读 fast-check 的模型测试说明和 `ModelRunner.ts` 中的 `genericModelRun`、`internalModelRun`。采用独立预期模型的做法，用冻结区间、速度和半径手算位置与接触，用确定的编辑和回拖顺序重放。这里的输入、断言及循环在本目录编写。[模型测试说明](https://fast-check.dev/docs/advanced/model-based-testing/) · [公开源码](https://raw.githubusercontent.com/dubzzz/fast-check/main/packages/fast-check/src/check/model/ModelRunner.ts)
- 阅读 Node.js Test Runner 对同步异常、Promise 拒绝和失败退出码的定义。独立测试直接调用内建 `node:test` 和 `node:assert/strict`，按编号呈现结果。[Node.js Test Runner](https://nodejs.org/api/test.html#test-runner)

工程中的名称、参数、连线和坐标为本次编写。演员使用现有工坊 rig ID，输入文件只包含工程参数。[现有角色来源和许可](../../public/actors/README.md) 独立构建沿用项目已有的 Zod 4.3.6，源码由构建器打包，许可为 MIT。[Zod 源码和许可](https://github.com/colinhacks/zod)
