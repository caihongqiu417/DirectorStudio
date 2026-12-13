# 三方验收记录 · 2026-12-13

本轮对照使用星织、月桥和造境的实际工程及 SDK。通过的范围是工程数据、音轨复用、事件与通行。下方的帧位由作品时钟逐帧推进，固定站位的出手点高于脚底 1 米。角色动作、镜头、材质和渲染性能需要另看各自的实机验收。

## 同一镜头的三方核对

月桥用[《回信》原作](../../NpcSandbox/examples/moonlight.take.json)第 4 镜替换一招。星织提供 [02-linked](../../SkillStudio/examples/02-linked.skillproject) 及真实 WASM。造境从空工程确认一张起伏 3 米的坡地，沿地表取两位演员脚点。近处和远处只改第二人的 X 坐标，保持其他条件一致。

| 观测项 | 近处 | 远处 |
| --- | --- | --- |
| 站位 XZ，单位为米 | (1, 2) 到 (4, 2) | (1, 2) 到 (17, 2) |
| 路线长度与试走最大误差 | 3.004 米，误差 0 | 16.012 米，误差 0 |
| 第 4 镜开始 / 首次出手 | 235 / 259 帧 | 235 / 259 帧 |
| 首次接触 / 被动开始 | 274 / 274 帧 | 全段落空，无被动 |

两版均为 30 fps，帧号从 0 开始。第 4 镜从 48 帧变为 60 帧，第 5、6 镜改在 295、369 帧开始。重开后 449 帧、六段 PCM 和对白与预期一致，重新生成用的指定动作也指向新招。星织独立平地对照和月桥工作台保存件分别支持这两项结论。

[本次可编辑月桥工程](C:/Users/26349/Documents/StudioBridgeReview/moonlight-ELVoog/moonlight.take.json) · [星织工程](C:/Users/26349/Documents/StudioBridgeReview/moonlight-ELVoog/linked.skillproject) · [造境地图](C:/Users/26349/Documents/StudioBridgeReview/moonlight-ELVoog/world.json) · [近处标记](C:/Users/26349/Documents/StudioBridgeReview/moonlight-ELVoog/near.navigation.json) · [远处标记](C:/Users/26349/Documents/StudioBridgeReview/moonlight-ELVoog/far.navigation.json) · [量测结果](C:/Users/26349/Documents/StudioBridgeReview/moonlight-ELVoog/report.json)

以上为本机副本。其他机器可以按[复测命令](../README.md#并行验证)从仓库示例生成。单独打开月桥会使用自己的舞台和效果，完整的近远判定见[联合用例](../joint.test.mts)。

## 分工与交接

| 接力方向 | 已核实 | 继续复核 |
| --- | --- | --- |
| [星织 → 月桥](sandbox.md) | 七份示例的 11 个技能逐一对齐。修前五处时长不同，修后导入和 SDK 一致。超过 15 秒明确拒绝。 | 新人物、动作和特效继续使用同一事件时间表，检查接触和落空后的反应。 |
| [星织子线 → 主工作台](skill.md) | 03:06 构建中，画圈、缩圈、缩短蓄力和保存重开通过。独立音频 SDK 的 32 项机器检查通过，[口语调音](../../SkillStudio/contrib/soundfx/RESULT.md)从 2/10 提高到 10/10。 | 旧笔迹文件直接导入、同帧多次接触的预览与录像声音、真人听感分别复核。 |
| [造境专项 → 公共入口](map.md) | 两份工程经实际界面重存，均保留 74 个对象和原配方。两个旧门洞工程恢复开口后，重复处理仍是 3 个碰撞盒，普通角色往返通过，2.62 米高的角色被拦住。 | 继续核对自动恢复、桥面与导出碰撞，以及多轮改图时是否误改其他物件。 |

## 复测规则

本轮在仓库根目录设置 `PACK_OUTPUT` 指向本机的 `C:\Users\26349\Documents\ZaojingReview\parts-20261212-arch01` 后运行 [check.mjs](../check.mjs)。三个模块的现有检查和测试均通过，另通过 8 项联调、造境 20 个子目录测试文件中的 159 项检查和 7 项素材包检查。结果对应本轮运行时的源码，各工作台后续改动需要重新验证。

修改所在模块保留原始失败输入、修复和最短复测命令。消费模块用同一工程和独立读取路径比对，不依赖截图判断配方与字段是否还在。跨模块变更运行 `node StudioBridge/check.mjs`，指定 `PACK_OUTPUT` 才覆盖真实素材包。独立实验页、真人体验、引擎和录屏分列，不计入这条命令的通过项。
