# 造境并行开发复核

## 修复复验 · 2026-12-13

**两份装配工程已通过公共工作台重存复测。** [实机下载审计](C:/Users/26349/Documents/ZaojingReview/Assembly-1212-7da1/public-roundtrip-4Jcsbk/audit.json)记录两份原件的哈希都未改变，副本的世界数据、74 个对象编号、配方文件字节、子件映射和拆件记录均与原件一致。用公共读写保存并由独立装配 SDK 重开也得到相同结果。实测使用本轮源码构建，旧版下载件若已丢配方仍要回到原件。

| 复验副本 | 保留结果 |
| --- | --- |
| [拆件与模型替换](C:/Users/26349/Documents/ZaojingReview/Assembly-1212-7da1/public-roundtrip-4Jcsbk/reopened-public.zaojing) | 1 份配方、37 个子件映射、36 条拆件接触记录和石雕模型编号 |
| [双组与单件换色](C:/Users/26349/Documents/ZaojingReview/Assembly-1212-7da1/public-roundtrip-4Jcsbk/pair-public.zaojing) | 2 份配方、74 个子件映射、单件朱红换色 |

**门洞不再重复切分。** 在花市和检修间分别测试旧包适配、旧包适配两次、补充开口后保存重开、重开后再次调用工坊适配。共 8 组，均为 3 个碰撞盒，过梁底高 2.48 米。普通角色正反向到达目标，身高 2.62 米的角色从两侧分别止于 Z 约 3.30 和 2.70 米。使用公共 [openingPreview](../../MapStudio/app/project-layers.ts) 和 [withOpenings](../../MapStudio/app/packs/core.ts) 的实际返回值。此处未验证引擎导出。

## 修复前的交叉验收 · 2026-12-13

本轮核对了公共工作台的实际下载包、各线操作记录和现有源码，并用两份旧工程在内存中对照门洞通行。原件未改，未重新运行全量测试。下方首轮基线仅供对比。

### 工程重存与通行

| 对象 | 本轮实际结果 | 主线复核条件 |
| --- | --- | --- |
| 装配配方 | **公共重存丢数据**。[原件](C:/Users/26349/Documents/ZaojingReview/Assembly-1212-7da1/run-1797089816035/reopened.zaojing)和[重存副本](C:/Users/26349/Documents/ZaojingReview/Assembly-1212-7da1/public-roundtrip-6pahIu/reopened-public.zaojing)的 74 个节点、编号和世界数据都相同，原件哈希未变。[往返审计](C:/Users/26349/Documents/ZaojingReview/Assembly-1212-7da1/public-roundtrip-6pahIu/audit.json)显示副本缺少 `assemblies.json`，1 份配方、37 个子件映射、36 条拆件接触记录全部丢失。 | 在[公共文件读写](../../MapStudio/app/files.ts)、自动恢复和历史中保留附加数据，配方失效时明确提示。用[往返脚本](../../MapStudio/tests/assembly/roundtrip.mjs)核对配方、替换模型、接触及重开续编。 |
| 双组换色 | **第二份工程也丢配方**。[pair 原件](C:/Users/26349/Documents/ZaojingReview/Assembly-1212-7da1/run-1797089816035/pair.zaojing)的[独立审计](C:/Users/26349/Documents/ZaojingReview/Assembly-1212-7da1/public-roundtrip-s1y8Ix/audit.json)确认重存后仍有 74 个节点，编号、分组和单件朱红材质均保留，但 2 份配方、74 个子件映射全部丢失。 | 两份原件均保持不变。修复前请保留原件，公共重存副本不可替代它们。修复后还需重建两组、改一组尺寸并核对另一组材质。 |
| 素材门洞 | **旧工程缺少开口参数**。[花市](C:/Users/26349/Documents/ZaojingReview/parts-20261212-arch01/release/market.zaojing)和[检修间](C:/Users/26349/Documents/ZaojingReview/parts-20261212-arch01/release/yard.zaojing)引用的模型能按哈希匹配[清单](C:/Users/26349/Documents/ZaojingReview/parts-20261212-arch01/manifest.json)，但工程资产没有 `portal`。公共编译两处都生成整盒，正向试走停在 Z ≈ 3.50 米。补齐参数后，两处都能往返。 | [SDK 编译](../../MapStudio/sdk/compiler.ts)已能拆分门洞。需验证[导入](../../MapStudio/app/packs/index.ts)、旧包迁移、保存重开、导航与导出均保留同一开口。两份旧工程的公共界面往返尚无通过证据。 |
| 门洞重复拆分 | **两种处理叠加会误放行**。公共 `compile` 已拆成 3 盒时再套[工坊 withOpenings](../../MapStudio/app/packs/core.ts)，每门变成 9 盒，门心梁底世界 Y 从 2.480 升至 3.017 米。高 2.62 米的探测体在两座门都能错误穿过。 | 旧包兼容和新包导入应只做一次开口转换。在[公共用例](../../MapStudio/tests/portal.test.ts)之外增加真实包的重复处理检查，核对门垛、过梁以及过高或过宽时的阻挡。 |

**门洞复现**　使用 `market_52` 与 `yard_43`。在已读入的世界副本中按 `asset.hash === part.sha256` 匹配，令 `portal.width = part.portal[0] / part.size[1]`、`portal.height = part.portal[1] / part.size[1]`。对照原包直接编译、原包编译后调用工坊适配、补齐参数后直接编译和补齐后再次调用工坊适配。默认 `walk` 从 `[0,0,6]` 沿 Z 走 −7.5 米，反向从 `[0,0.18,-1.5]` 走 7.5 米。再从正向起点以半径 0.15 米、步高 0.48 米、身高 2.62 米复测。独立适配与仅用公共开口都正确挡住了过高探测体。

### 公开题复跑与其他交叉验收

| 场景 | 已取得的证据 | 仍待验证 |
| --- | --- | --- |
| 公开题 03 | [同一构建](C:/Users/26349/Documents/ZaojingReview/PlayerStudy-Cross-1213-9c74/current/build.json)重放历史回复。[操作记录](C:/Users/26349/Documents/ZaojingReview/PlayerStudy-Cross-1213-9c74/current/03/events.json)显示山顶小屋请求触发地形澄清，首轮没有预览。[保存审计](C:/Users/26349/Documents/ZaojingReview/PlayerStudy-Cross-1213-9c74/current/03/audit.json)为 0 个节点、没有道路。 | 追问后的创作和撤销均未被验证。这次重放无法衡量新模型答复或速度。 |
| 公开题 07 | [事件记录](C:/Users/26349/Documents/ZaojingReview/PlayerStudy-Cross-1213-9c74/current/07/events.json)显示首轮已有草丛与宝箱候选，随后截图等待 45 秒超时。 | 此次采集中断。尚无追改、确认、撤销审计，不能由首轮候选推断目标达成，也不应把录制异常计作创作失败。 |
| 桥下净空 | [交叉样例](C:/Users/26349/Documents/ZaojingReview/landform-source-1797094006029/cross/manifest.json)中，原查询把低梁、桥墩两组正反向均判为可达。使用桥梁截面后 4 个方向均被拦住，正常桥正反向仍通过。[专项日志](C:/Users/26349/Documents/ZaojingReview/landform-source-1797094006029/focus.txt)有 9 项通过。 | 用公共视口和导出后的同一地图重测 6 种情况，确认绘制和导航共用结构。 |
| 局部灯光 | [72 帧对照](C:/Users/26349/Documents/ZaojingReview/LocalLighting-20261212/sightlines-gTjvF5/verification.json)中，背景高亮被灯架遮住的帧从 34 降到 0，主体从 19 降到 0。[画笔指令复拍](C:/Users/26349/Documents/ZaojingReview/LocalLighting-20261212/sightlines-gTjvF5/model-ink-result.json)实测 −0.45 EV，已有[确认后重开工程](C:/Users/26349/Documents/ZaojingReview/LocalLighting-20261212/sightlines-gTjvF5/model-ink-confirmed.zaojing)。 | [字段约束用例](../../MapStudio/tests/lookdev/local-light/planner.test.ts)已区分虚构编号和已绑定画笔多传字段。需核对联合检查及全局曝光与局部灯光的四组对照。 |

项目根目录的 [联合检查](../check.mjs)现已纳入地图深层测试。仅复测此组时运行 `node StudioBridge/check.mjs --nested`。设置 `PACK_OUTPUT` 指向上述清单与 GLB 所在目录可包含素材包测试，未设置则明确跳过。自动化检查不能替代重开续编和公共实机验收。

## 首轮基线 · 2026-12-13

下表保留首次核对时的状态。独立界面通过的项目仍需单独核对公共入口，后续变化见上方交叉验收。

| 方向 | 现有证据 | 公共接入与剩余工作 |
| --- | --- | --- |
| 多轮改图 | [专项记录](../../MapStudio/sdk/conversation/HANDOFF.md)有 25 项测试、48 轮受控对照和 4 轮本机实测。 | **部分接入**。[Ideas](../../MapStudio/app/ideas.ts) 调用 `proposeTurn`，由 [Workspace](../../MapStudio/app/workspace.ts) 管理候选与确认。带参考图、指定范围等情况仍走其他分支。需在同一构建复测追改、误改和放弃。 |
| 地形与道路 | [选线与试走](../../MapStudio/sdk/landform/HANDOFF.md)含丘陵、改线、跨河和桥下样例。[桥梁截面](../../MapStudio/sdk/landform/bridge.ts)仍在更新。 | **部分接入**。[比较走法](../../MapStudio/app/workbench.tsx) 已经由 [Worker](../../MapStudio/app/road-worker.ts) 求解，现有入口只传地面折线。公共绘制与编译尚未共用新桥梁截面。需正反绘制同一座桥，对照桥下净空、碰撞与可见结构。 |
| 玩法与通行 | [独立入口](../../MapStudio/tests/playability/HANDOFF.md)重开复算了 39 份报告。后续[导航与玩法测试日志](C:/Users/26349/Documents/ZaojingReview/playability-1212-route/final/tests.txt)记录 37 项通过。 | **独立验证**。人物绕障与视图仍在复测。公共工作台尚未接入该玩法面板和 Worker。规则与地图分开保存，修复提案沿用同一 Session。 |
| 组合造型 | [独立实测](../../MapStudio/sdk/assembly/HANDOFF.md)有 43 项测试，覆盖拆件、换材质、保存与重开。 | **独立验证**。[公共存档](../../MapStudio/app/files.ts)只保存地图和引用媒体，重存会丢失 `assemblies.json`。先打通打开、历史、自动保存和重存，再验证继续编辑与碰撞导出。 |
| 可拆素材 | [三组 36 件 GLB](../../MapStudio/tools/packs/HANDOFF.md)经几何检查，7 项测试通过。 | **独立验证**。门洞靠 `withOpenings` 适配。公共工程重开会恢复整盒阻挡。应按资产哈希保留经检验的局部碰撞数据，再与组合造型共用编译结果。 |
| 环境画面 | [18 组数据](C:/Users/26349/Documents/ZaojingReview/Lookdev-1212-d4b7/final/metrics.json)的 stable 和 reversible 全部为真，已有[移动对照](C:/Users/26349/Documents/ZaojingReview/Lookdev-1212-d4b7/motion/compare.mp4)。 | **独立验证**。[installLook](../../MapStudio/renderer/lookdev/index.ts) 尚未在公共视口启用。需与局部灯光在同一机位交叉开关，复测目标曝光和背景变化。 |
| 局部布灯 | [独立实测](../../MapStudio/tests/lookdev/local-light/HANDOFF.md)有 14 项回归，石像增亮 0.97 EV，旧仓库收发台增亮 0.94 EV。 | **独立验证**。公共视口需安装灯具适配器，区分旧灯实际世界光心与新灯安装点。当前读数取自原有 Film。 |
| 玩家盲测 | [自动化基线](../../MapStudio/docs/playtest/HANDOFF.md)在四个前端构建共做 12 题、36 轮，24 次出现预览，0 题同时通过首轮和最终验收。 | **公共工作台历史基线**。固定同一构建重跑已公开题，核对后续追改效果，保持保留题封存。旧数据不能用于评价当前构建。 |

### 首轮发现

1. 先保护工程可继续编辑。用带配方和带门洞的工程各做一次公共打开、放弃、确认、自动恢复和重存，再回独立入口核对配方、净空和稳定编号。
2. 地图编译统一提供实体和通行数据，步行、导航、导出及联调宿主读取同一份结果。避免在各自的渲染或测试入口重复生成碰撞。当前[公开 SDK 入口](../../MapStudio/sdk/index.ts)没有导出上述新增子模块，工作台内部导入不等于对外可用。
3. [地图默认测试命令](../../MapStudio/package.json)仅匹配顶层 `tests/*.test.ts`。首轮另有 20 个嵌套 TypeScript 测试文件和 1 个嵌套 MJS 测试文件，含两层目录的局部灯光测试。
