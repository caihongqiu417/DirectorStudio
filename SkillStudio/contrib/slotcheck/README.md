# 技能槽位独立验收

从空工程经 `Session.propose` 和采用生成两份测试内容。战士先横扫，刺客先迈步再横扫。每份工程都能把普攻、普通技能和大招换绑到横扫、远程光束、迈步或护罩。执行时使用槽位的入口节点 ID 和同一份 WASM。

依赖仓库现有的 Node.js 22.16+、TypeScript、tsx、SDK 及 `public/runtime.wasm`。在 SkillStudio 根目录执行以下 PowerShell 命令。

```powershell
node node_modules/typescript/bin/tsc -p contrib/slotcheck
$env:TSX_DISABLE_CACHE='1'
node --import tsx contrib/slotcheck/run.ts
```

命令行打印每项结果和本次输出路径。每次运行都会在 `C:/Users/26349/Documents/SkillStudioDev/loadout/slotcheck/` 下新建一个目录。打开其中任一 `reopen-*.skillproject` 可继续编辑。组合起点是技能数组下标 5，具体 ID 在 `results.json` 对应用例的 `evidence.entry`。反例工程名为 `finish-fork.skillproject`。

- `fixtures.ts` 创建工程、改变目标站位，并向 `buildSequence` 提供米制出手点。两位演员的实体 ID 为 41 和 9。出手点取施法者身高的 55%。
- `index.ts` 导出 `runSlotChecks(runtime)`，返回逐项 `id`、`passed` 和实测值或错误。另可调用 `observeFinishFork(runtime)` 查并行结束分支，调用 `replay(runtime, project, entry)` 做逐帧回拖对照。
- `run.ts` 负责实例化磁盘上的 WASM、写工程、用工作台的 `openProject(File)` 重开、比较新旧运行实例，以及记录源码摘要。`tsconfig.json` 用于独立类型检查。`RESULT.md` 给出实测记录。

参考了 Godot 官方 `PackedScene` 的保存子树与实例化示例，验收用例据此分别核对入口后代、保留的原件以及副本的可编辑性。MDN 的公开 WebAssembly 示例直接实例化模块并调用导出，本线通过项目已有的 `createRuntime(bytes)` 运行随工程提供的内核。两项均复用检验思路。工程、笔迹、分支和两帧 BVH 由本线为测试原创，可随本项目复跑。BVH 用于验证共用附件时分别修改裁剪与速度。[Godot 官方示例](https://docs.godotengine.org/en/stable/classes/class_packedscene.html) · [MDN 示例源码](https://github.com/mdn/webassembly-examples/blob/main/js-api-examples/instantiate-streaming.html)
