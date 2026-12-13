# 在 UE5 蓝图里接入《破阵》

这段作品有 4 名演员、12 镜、9 次技能提示。先让蓝图输出每镜的演员和目标，确认走对角色，再接自己项目的动画或技能系统。只播放已有作品时可完全离线。

## 1　放入成片和组件

1. 按 [插件说明](../README.md) 编译后，把 [eclipse.take.json](../../../../examples/eclipse.take.json) 复制到项目的 `Content/NPC/eclipse.take.json`。文件名里带 `.take` 的是含分镜和配音的完整作品。`eclipse.json` 是创作设定，只用于重新生成。打包时在 **Additional Non-Asset Directories to Package** 添加 `NPC`。
2. 在关卡里放好四个 Character。创建 Actor 蓝图 `BP_StageDirector`，添加一个 **Npc Stage Component**，把导演蓝图放进关卡一次。
3. 在导演蓝图的组件面板选中该组件，从 Details 的 Events 添加 **On Cue**、**On Cue End**、**On Interrupted**、**On Finished**、**On Error**。把 **On Error** 的 `Reason` 接到 **Print String**。
4. 从 **Event BeginPlay** 调用组件的 **Play Project Take**，`Relative File` 填 `NPC/eclipse.take.json`。动态生成角色时，等四个引用都登记好再调用。已有完整 JSON 字符串也可直接交给 **Play Json**。

## 2　填写两张 Map

在 `BP_StageDirector` 创建两个 Map 变量，勾选 **Instance Editable** 后编译。选中关卡中的导演实例，在 Details 逐项添加。两张表的键都选 **String**，原样保留大小写、连字符和外部 ID。角色改名或调换站位时只换引用。

| 变量 | 键 | 值的类型 | 在关卡或内容浏览器选择的对象示例 |
|---|---|---|---|
| Characters | `a` | Character Object Reference | 霜翎 · BP_ShuangLing |
| Characters | `b` | Character Object Reference | 烬罗 · BP_JinLuo |
| Characters | `c` | Character Object Reference | 星璃 · BP_XingLi |
| Characters | `d` | Character Object Reference | 玄烛 · BP_XuanZhu |
| SkillMontages | `tide-pulse` | Anim Montage Object Reference | AM_TidePulse |
| SkillMontages | `amber-arc` | Anim Montage Object Reference | AM_AmberArc |
| SkillMontages | `violet-bolt` | Anim Montage Object Reference | AM_VioletBolt |
| SkillMontages | `starfall` | Anim Montage Object Reference | AM_Starfall |

[映射清单](eclipse.bindings.json)里的对象名供对照，插件不加载这份清单，也不附带同名资产。角色值用滴管选关卡实例。动作值选宿主自己的 Montage。霜翎和星璃都用 `tide-pulse`，若骨架不兼容，给每位角色分别配置自己的 `SkillMontages`，先查演员，再在该演员上查招式。角色的 Mesh 要指定动画蓝图，AnimGraph 里连接与 Montage 一致的 [Slot](https://dev.epicgames.com/documentation/en-us/unreal-engine/animation-montage-editor-in-unreal-engine)。

## 3　接 On Cue

1. 从 `On Cue` 的 `Cue` 结构体引脚拆分字段。先把 `Frame`、`Actor Id`、`Target Id`、`Action`、`Skill`、`Text` 用 **Format Text** 拼好，接到 **Print String**。用 `Text` 更新字幕，空串清除。所有动作都可能带台词，组件会自行播放整条语音。
2. 把 `Characters` 拖出两次，分别接 [Find](https://dev.epicgames.com/documentation/unreal-engine/API/Runtime/Engine/UBlueprintMapLibrary?application_version=5.8)。Key 各填 `Actor Id`、`Target Id`。用 **Branch** 检查两个查找结果，再对两个引用各做 **Is Valid**，记为出手者和目标。引用失效时打印缺失 ID，结束本次事件，保留字幕和音轨。
3. 对 `Action` 接 **Switch on String**。给 `approach` 和 `speak` 连接宿主的走近和对话逻辑，将两个角色引用分别作为执行者和对方。只有 `skill` 分支才用 `Skill` 查 `SkillMontages`。查不到或引用无效时记录 ID 并跳过动作，下一镜照常执行。
4. 读组件的 `Current Frame` 和 `Frames Per Second`，计算 `lateFrames = Max(0, Current Frame - Cue.Frame)`。先转浮点再除，得 `lateSeconds = float(lateFrames) / Frames Per Second`。镜头时长为 `float(Cue.Frames) / Frames Per Second` 秒。作品帧号从 0 起算。
5. 只做动画预演时，从出手者接 **Get Mesh → Get Anim Instance**。检查实例有效，接 [Montage Play](https://dev.epicgames.com/documentation/unreal-engine/API/Runtime/Engine/UAnimInstance?application_version=5.8)。`Montage to Play` 接查到的动作，`In Play Rate` 填 1，`In Time to Start Montage At` 填 `lateSeconds`，关闭 `Stop All Montages`。如果已超过本地动作时长就跳过。返回值大于 0 时保存该 Anim Instance、Montage 和 `Cue.Frame`，供结束时清理。

接已有技能系统时，将稳定 ID、出手者、目标和 `lateFrames` 一并传给宿主，由宿主检查技能注册、目标和有效期。若技能系统已经驱动动画，省去第 5 步。宿主不支持从中途恢复技能时，跳过迟到的技能请求，避免从头重复结算。命中、落空、被动和受击都以游戏实际事件为准。

[FNpcStageCue](../Source/NpcStage/Public/NpcStageComponent.h) 只提供上述分镜字段、`Frames` 和 `Camera`。工程中的阵营、护阵、`director.result`、腾空、击倒和 `skillSeconds` 没有对应的蓝图引脚。若要复现护阵，在宿主中把 `a`、`c` 登记为 `dawn`，`b`、`d` 登记为 `void`，由 `d` 为 `b` 护阵。接到技能提示时不能据此推断已经命中。

## 4　结束、打断和重播

在导演蓝图建一个可重复调用的清理函数。清掉字幕，取消本镜持有的技能句柄、计时器和特效。只有保存的 Anim Instance 和 Montage 都有效时才对该实例调用 **Montage Stop**，明确传入这一条 Montage，随后清空保存的引用。若有异步回调，用播放批次和镜头起帧核对归属，避免旧回调清掉新动作。

| 事件 | 接线和预期 |
|---|---|
| On Cue End | 正常到达镜尾，清理这一镜。跳帧时可能紧接着收到下一镜的 On Cue |
| On Interrupted | 主动调用 **Interrupt** 或在准备、播放中换片会触发。立即清理，旧段不会再发 On Cue End 或 On Finished |
| On Finished | 正常结束后清理剩余状态，可在此播放下一段 |
| On Error | 清理并显示 Reason。作品中的技能未被自身 `skills` 声明时，解析阶段即失败。宿主缺少某条 Montage 则按第 3 节单独跳过 |
| Event EndPlay | 宿主自行清理。组件退出世界时直接重置，不依赖 On Interrupted |

## 5　用作品帧核对接线

在插件目录可先用 Python 3 检查清单，不启动 UE。脚本列出每镜的起止帧、角色引用示例和动作名，遇到未声明或未映射的 ID 返回非零退出码。它只核对作品与清单，不检查实际关卡对象或骨架。

```powershell
python -X utf8 -B Examples/check_bindings.py ../../../examples/eclipse.take.json
```

本版共 797 帧、30 fps。区间包含起帧，不包含结束帧。以下是按[组件调度代码](../Source/NpcStage/Private/NpcStageComponent.cpp)推导的核对点。

| 条件 | 预期结果 |
|---|---|
| 从头播放 | 第 0 帧收到 `b → a` 的 `amber-arc`，第 55 帧切到 `a → b` 的 `tide-pulse` |
| 上一帧还在第 3 镜，下一次更新到第 175 帧 | 第 4 镜 `d → c` 的 `violet-bolt` 从 169 帧开始，迟 6 帧，按 0.2 秒接入 |
| 从第 168 帧直接跨到第 226 帧 | 完全错过第 4 镜，跳过它的开始和结束事件，直接进入第 5 镜 `c → a` 的对白 |
| 临时移除蓝图的 `violet-bolt` 映射后重播 | 第 4 镜仍能听见“退下！”，第 4、9 镜跳过该招。补回后两镜恢复 |
| 最后一镜 | 第 701 帧收到 `a → b` 的 `starfall`，持续 96 帧。正常到第 797 帧清理后完成。另播一次，在这镜调用 **Interrupt**，只走打断清理 |
