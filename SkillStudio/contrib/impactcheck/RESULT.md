# 表现参数独立验收

2026-12-13，Node v24.13.0，TypeScript 独立检查通过，CPU 上真实 WASM **32/32 项通过**。112 次表现参数对照共比较 11,816 个采样时刻，包含完整帧段、事件前后一微秒和逆序回拖。WASM SHA-256 以 `5e015cf0f08c` 开头，测试前后 11 个 SDK 与文件入口源码摘要一致。[机器可读结果](C:/Users/26349/Documents/SkillStudioDev/impact/impactcheck/run-cQHuYE/results.json)

| 实测 | 结果 |
| --- | --- |
| 旧工程与新默认 | 四份旧文件均无 `expression`，包含绽放开和关。八次回放与新增协议前的摘要完全一致。此次 `createSkill()` 的默认技能保留 `impact:true`，省略 `expression`。 |
| 力道、幅度、明暗各自修改 | 在两种角色内容上测试 0.4、1、1.8 和两种明暗。横扫、远程、迈步、挑起、护罩的施法时间、原范围、目标 ID、命中、状态、弹道和实体轨迹均一致。动作锁只拦力道与幅度，主体锁只拦明暗。越界值、非有限数和未知明暗共七例均被拒。 |
| 普攻接重击 | 同工程普攻使用墨色、力道 1.8、幅度 0.4，重击用亮色、力道 0.4、幅度 1.8。原段和修改后均在 0.49 秒接招，1 米处分别在 0.35、1.04 秒命中实体 9，9 米处两击均落空。[近位工程](C:/Users/26349/Documents/SkillStudioDev/impact/impactcheck/run-cQHuYE/astral-near-melee.skillproject) · [远位工程](C:/Users/26349/Documents/SkillStudioDev/impact/impactcheck/run-cQHuYE/astral-far-melee.skillproject) |
| 换槽、重复编排、撤销和重开 | 首次按“横扫、光束、横扫”复制七节点，仅修改第一份横扫幅度，另一份及原稿保持原值。把同一槽位换绑光束，再编排两份光束，已有七节点保留。实时输入中，修改表现保留待执行输入，真正换绑会废弃旧输入。四份组合工程均验证候选取消、采用、撤销、重做、文件重开和继续编辑。[可编辑组合工程](C:/Users/26349/Documents/SkillStudioDev/impact/impactcheck/run-cQHuYE/rogue-near-edited.skillproject) |

对照能检出真实机制变化。把原地横扫的出手由 0.50 延至 0.75 秒，接触延后 0.25 秒。只把范围缩至 0.2 米，同一目标由命中变为落空。[旧版基线及八段回放摘要](C:/Users/26349/Documents/SkillStudioDev/impact/impactcheck/baseline-k6KbqV/baseline.json)

公共接入点为 `Skill.expression`、`modify`、`Session.propose`、`bindSlot`、`composeSlots`、`createInputQueue` 和 `createRuntime(bytes)`。本线导出 `runImpactChecks(runtime, project, entry, node)`。CPU 证据覆盖指定挂点下的玩法与持久化。默认动作是否显得有力、改变幅度时真实手部挂点的轨迹、墨黑主体与有色边缘的画面占比，留给主线全身原速与带效果审片。[独立源码说明和复跑命令](./README.md)
