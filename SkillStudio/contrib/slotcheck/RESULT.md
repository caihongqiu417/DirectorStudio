# 槽位通用性验收

**主入口复核更新**　下文记录的是改动前的发现。光束与护盾并行时，`composeSlots` 现已沿光束继续接招，护盾独立播完。两条主动表演同时结束时仍会要求指定主线。[复测记录](C:/Users/26349/Documents/SkillStudioDev/loadout/slotcheck/run-dCFNpA/results.json) 与 [主入口验收](../../LOADOUT.md)。

2026-12-13，Node v24.13.0，独立 TypeScript 检查通过，真实 WASM 验收 16/16 通过。另有一个合法分支图可以绑定和单独复制，接到下一槽位时受限。测试前后核对的八个文件 SHA-256 一致，`loadout.ts` 摘要以 `5348b40ac8fc` 开头，WASM 以 `5e015cf0f08c` 开头。[逐项结果和完整摘要](C:/Users/26349/Documents/SkillStudioDev/loadout/slotcheck/run-SllQez/results.json)

| 操作 | 实测结果 |
| --- | --- |
| 两套角色内容 × 三种槽位 × 四个蓝图入口 | 24 个绑定的出招记录和 0.75 秒采样均与直接运行入口一致。两套普攻换绑同一远程入口，均在 1.2167 秒命中 7 米外的实体 9。改槽名、取消、采用、撤销和重做通过。 |
| 改名、改出手时间、换站位 | 目标在 1 米处被挑起 0.6 米，移至 9 米处后高度保持 0，护罩只给施法者 41。出手延后 0.25 秒，战士命中由 0.50 移至 0.75 秒，刺客由 0.95 移至 1.20 秒。 |
| 重复编排与编辑 | 同一槽位选两次、两个槽引用同一动作均产生两个独立节点。改单份裁剪、速度或出手时间保留原件与另一份副本。笔迹、锁定项跟随副本，共用一个动作附件。旧工程的单链复制后，换绑并解除原槽位仍能播放副本。 |
| 容量和持久化 | 16 槽满时换绑成功。工程组合至 16 段后实际播放 11 段副本。再追加一段被拒，原件和已有候选均保留。近位与远位各存 24、30、60 fps 工程。新 WASM 实例重开六份工程共核对 964 帧，逆序回拖的接触、位移、状态、当前动作和分层采样均一致。[30 fps 近位工程](C:/Users/26349/Documents/SkillStudioDev/loadout/slotcheck/run-SllQez/reopen-30-near.skillproject) · [30 fps 远位工程](C:/Users/26349/Documents/SkillStudioDev/loadout/slotcheck/run-SllQez/reopen-30-far.skillproject) |

**主线接力项**　入口 `arc` 有两条 `finish` 出边，分别指向普通光束 `dart` 和护罩行为 `glint`，两条边的 `passive` 均为 `false`。在 1.00 秒，运行器将光束判为主动、护罩判为被动。单独复制这棵子树成功，按顺序再接 `step` 时，`composeSlots` 报“有多条主动结束连线”。只把护罩边改为 `passive:true`，原蓝图播放记录完全相同，组合后能迈步。建议主线核对 `sdk/loadout.ts` 选择主动末端与 `sdk/kit.ts` 判定行为层的语义。[反例工程](C:/Users/26349/Documents/SkillStudioDev/loadout/slotcheck/run-SllQez/finish-fork.skillproject)

```ts
// p 为上面反例工程解析后的 Project，槽位按 arc、step 排列。
const [arc, step] = p.slots!
composeSlots(p, [arc.id])           // 成功
composeSlots(p, [arc.id, step.id])  // 报多条主动结束连线
```

独立入口为 `runSlotChecks(runtime)`，通过现有 `bindSlot`、`composeSlots`、`unbindSlot`、`buildSequence` 和 `openProject` 验收。源码、依赖与两条复跑命令见 [README](./README.md)。本轮证据覆盖 SDK、文件读取器及 WASM 帧，工作台槽位点击、骨骼贴合和视口画面仍需各自集成验收。
