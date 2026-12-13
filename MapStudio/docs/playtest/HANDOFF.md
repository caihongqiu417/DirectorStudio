# 造境独立试玩交接

2026-12-12 夜至 12-13 凌晨，北京时间。首要流失风险在**玩家看过第一版、试图补一句话时**。首轮 8/12 有候选，后两轮 24 次操作中有 16 次候选，最后一次换构图重试没有一次完整实现修改目标。能继续操作，却常要从头解释想改的东西。这里描述行为风险，不估算真实流失率。

## 2026-12-13 同构建交叉复测

从上一轮已交付的开发题中取山屋和宝箱两题，沿用预注册条件和原话。固定开跑时工作台入口 `b44d83d8`，12 个前端文件的清单摘要为 `47007238b7301859f47ce6349d34e069a15e806bf8ed901695b1514aa21ab40c`。两题都加载这份快照。复核结束时共享入口已更新到 `c1782758`，本节结果适用于归档版本。

在隔离的 Chrome 上下文中操作实际工作台，使用可见控件、软件 WebGL 和真实下载。在浏览器请求边界逐条送回原始日志里的五个响应，核对输入原话、回复哈希、已加载脚本和素材。此次为受控输入回放，新增 GPU 推理调用为零。原盲测统计仍取前文的 12 题。封存包和预注册文档哈希核对通过。

| 已交付案例 | 首轮 | 继续改一句 | 下载与撤销 |
|---|---|---|---|
| 山屋与门边加树 | **未过**。同一首轮回复曾能生成山屋，归档构建提示这会改变全图地形，停在追问 | **未过**。结束追问后按原话补树，工作台要求在场景树选择小屋。此时可选物件数为 0。旧第二轮回复源自当时已有小屋的场景，此轮仅验证面对这批输入的界面行为 | 开场、首轮后、末轮后的确认工程完全一致。撤销按钮禁用，没有历史项 |
| 林中宝箱与局部露出 | **部分**。首轮出现宝箱和 39 株树。镜头里叶片挡住箱体一部分，箱体主体仍清楚可辨 | **未过**。在未确认候选内继续输入，旧回复试图把整片疏密调至 20%。工作台追问会连带修改哪个种植区，画面和候选 ID 沿用首轮 | 结束追问，明确确认留下的首轮候选。下载包展开出 39 株树和 1 个宝箱。点击撤销、确认撤销后，完整世界与附件与开场下载包一致 |

**主线接力**

1. 空图生成地形时，让玩家在追问中直接选择创建地貌、只放物件或放弃。当前地形许可检查与语言分类会拦下这份提案，下一句又依赖尚未创建的物件。复查目标为空时的可执行选项，再用一条新会话验证接受选项后能否看到地貌。定位见 [地形词识别](../../sdk/conversation/language.ts) 和 [提案范围检查](../../sdk/conversation/guard.ts)。
2. 修改遮挡关系时，保留这次拦下整片改动的行为。追问里给可点的目标，例如选择箱子或遮挡它的前景物件，再给可比较的局部预览。复查修改范围外的实例和最终镜头中可见的箱体。宝箱追问期间预览 ID 相同，后续确认实际采用了首轮。需要让玩家看得出确认按钮此刻对应哪一版。

**实机证据与复跑**

两段原片按 30 帧/秒封装，已按 1 倍速完整解码，所有取证图均匹配到录像。下表给出最佳匹配帧，帧号从 0 起。软件渲染下采集稀疏，原片含等待时间。先前两次取证遇到截图和按钮稳定性等待超时，保留在同级目录；下表采用完成的 `result` 目录。浏览器通过聚焦可见、可用的按钮并按空格激活，日志中记录了每次操作。

| 案例 | 首轮帧 | 追改帧 | 撤销帧 | 证据 |
|---|---:|---:|---:|---|
| 山屋 | 1964 | 2464 | 无历史 | [原片](C:/Users/26349/Documents/ZaojingReview/PlayerStudy-Cross-1213-9c74/result/03/play.mp4) · [事件](C:/Users/26349/Documents/ZaojingReview/PlayerStudy-Cross-1213-9c74/result/03/events.json) |
| 宝箱 | 5877 | 11238 | 14989 | [追改画面](C:/Users/26349/Documents/ZaojingReview/PlayerStudy-Cross-1213-9c74/result/07/r2.jpg) · [原片](C:/Users/26349/Documents/ZaojingReview/PlayerStudy-Cross-1213-9c74/result/07/play.mp4) · [核对结果](C:/Users/26349/Documents/ZaojingReview/PlayerStudy-Cross-1213-9c74/result/07/audit.json) · [可编辑确认版](C:/Users/26349/Documents/ZaojingReview/PlayerStudy-Cross-1213-9c74/result/07/accepted.zaojing) |

在 MapStudio 下复跑，最后一个参数指定本次归档构建。省略该参数会采样执行当时的 dist/web。入口复用 sdk/index.ts 的离线存档检查与原速录屏工具。公共接线需求为零。[复跑脚本](../../tests/playtest/cross-replay.mjs) · [构建清单](C:/Users/26349/Documents/ZaojingReview/PlayerStudy-Cross-1213-9c74/result/build.json)

```powershell
$study = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'ZaojingReview/PlayerStudy-1212-9c74'
$evidence = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'ZaojingReview/PlayerStudy-Cross-1213-9c74'
$rerun = Join-Path $evidence ('rerun-' + [guid]::NewGuid().ToString('N'))
$env:TEMP = $evidence
$env:TMP = $evidence
$env:TSX_DISABLE_CACHE = '1'
node --import tsx tests/playtest/cross-replay.mjs $study "$evidence/cases.json" $rerun "$evidence/result/web"
node tests/playtest/replay.mjs "$rerun/03" "$rerun/07"
```

## 观察范围

全为自动化模拟，未招募玩家。先读交接与指定录屏工具，未取已有演示题做模板。[预注册口径](protocol.md) 与 20 道开发题的目标、原话、验收条件分别冻结，另封存 10 道回归题。加密包只存在 Windows 当前用户文档的新目录，未解封、未发送给模型。共享目录仅交方法、失败类型和汇总。原话、逐题评分、图片和答案只在委托方本机证据目录中。Windows 当前用户加密无法防范同一 Windows 身份下主动解密，不作多用户安全隔离承诺。

- 12 道从空图开始，每题首轮、追问、换俯视原话重试，共 36 轮。首次有候选即在看过原版后明确采用，以检验后续编辑。第二轮有候选即放弃，最后一轮有候选才确认。采用动作只用于验证，不代表满意。新上下文隔离恢复副本，未用编辑器调试入口。无候选不代玩家写补救提示。
- 另有 6 组，合计 18 组完成记录。包括无字上传后补话、左右换圈、重开存档误点新建、重开后限定范围再改口、选中物件再试、单笔直接请求。未跑其余 6 道开发题。历史上两次旧脚本未识别新版追问，计时作废，原片保留，换脚本从空图重跑。新版遇到追问截图后点结束，沿预定输入继续，补测另看选中后的结果。
- 127.0.0.1:47960 已有工作台和本机 llama.cpp。Chrome 158.0.8127.37，1280×768，Playwright，指定 ANGLE SwiftShader，避免并行抢硬件渲染。模型为 Qwen2.5-Coder-7B-Instruct，图像另用 Qwen3-VL-2B-Instruct。模型仅由可见按钮发起，复用服务串行队列。32 轮有模型响应，合计 43 次含内部修正。另 4 轮在本地追问，未发模型请求。未接 Unity、宿主物理或付费服务。
- 其他线更新了公共构建，主测实际加载的 index.js SHA-256 前八位依次有 5ea10e5e、a1e28dc1、d59c88a4、f21c252b，分别覆盖 4、3、3、2 题。每题内复用同一页面。补测另有版本。仓库源码、SDK 复核时点和运行中的前端可能不同。不给跨版本或非固定采样的结果作因果归因。

## 结果

| 检查 | 实测 |
|---|---|
| 有候选 | 24/36，另有 12 次报错或追问。报错与追问均保留画面 |
| 有用候选 | 7/12 至少出现过一次目标相关可见变化。首轮 6 题，另 1 题到换视角才看清，5 题始终未达 |
| 首次有用耗时 | 已达到的 7 题中位 44.0 秒，范围 26.2–208.4 秒。自开始输入至录像中候选画面，含重试、截图和确认。未达到的 5 题不填时间 |
| 指令验收 | 8 轮部分达成，28 轮未过。12 题均未同时通过首轮与最终修改。缺项、误伤逐轮分列于本机证据册 |
| 确认边界 | 主测共 46 个候选含撤销重做，保存均禁用。8 次明确放弃与 4 次次轮无候选后，下载内容均与上一版一致 |
| 恢复 | 8 次有直接前版存档的撤销、11 次重做均与预期版本深比较一致。另 3 次撤销回空图没有独立首轮前下载，不计成同等证据。已有工程重开两次一致，误点新建放弃一次一致 |
| 路线 | 4 题有可步行道路。某例两条路各约 163.68 米，均双向可走，但只有一次交叉。另一例有两条闭环，最短路局部借道。独立测得两侧到替代物的路程均约 84.58 米，实物不具备目标用途 |
| 图和笔迹 | 单图仅确认图板，补字后有真实视觉和文字响应，换角度请求约 208 秒后超时。换圈后存档 16 个根部中心都在新范围内。只圈一笔点生成也有两种候选，该次没有模型调用 |
| 原速回放 | 主测原片合计约 42 分 17 秒，按采集时间戳保留等待，30 帧/秒封装。12 组逐帧按 1 倍速解码核对。主测采集均值约 2.10–9.40 帧/秒，受画面变化和软件渲染影响，不代表显卡帧率。逐轮结果画面均匹配到原片 |

## 优先修复的五项

1. **守住正在修改的目标。** 有局部要求时，重试变成改全局、改墙或新建同名对象。对比修正前后目标 ID、操作类别、要保留的字段和未选中实例。冲突时先列出具体波及项。模型输出合法仍可能改错东西。
2. **生成前核实实物。** 家具被当楼、功能点成了同名普通建筑、材料变容器。规划阶段区分可放置物、建筑、道路与功能用途，校验真实目录项和大小。没有合适素材时给可见替代选项，保留原意。
3. **让追问有能点的答案。** 空场景要求玩家点不存在的物件，另有追问只重复内部限制；选择已有目标后，保护逻辑也可能拒绝删除。先核验是否有候选，给“新增”“挪开”“删掉”等可执行选择。限定范围的复测能完成改口，却连带改了季节和风雾，仍需按字段保护。
4. **统一空间输入，验算关系。** 规划上下文给米制端点，输出位置用百分数。见过直接复制负数或把米数按百分数使用。给坐标显式单位并统一转换，校验分合、闭合、离目标距离、地面净空和障碍。逐段通过仍可能走错地方。
5. **减少无效等待，把失败说明白。** 同一无效动作在修正轮重发，用户等待超过百秒后只看到英文结构路径或内部词。对相同无效操作尽早停止重试，保留输入并给可操作修复。预览中让玩家看清真正改动处，尤其微小物件与整片实例变动。

## 独立接口与复现

无必需公共改动，无需改入口、重启服务或重新构建。运行目录是 MapStudio，复用已装的 Node 24、tsx、fflate、Playwright、Chrome 与 FFmpeg。先把环境变量 PLAYER_STUDY 指向委托方本机证据目录。生成新目录，绝不在原始录屏目录重跑。

```powershell
$base = $env:PLAYER_STUDY
$run = Join-Path $base ('rerun-' + [guid]::NewGuid().ToString('N'))
$env:TEMP = $base
$env:TMP = $base
$env:TSX_DISABLE_CACHE = '1'
$env:MAP_URL = 'http://127.0.0.1:47960'
node --import tsx --test tests/playtest/audit.test.mjs
node tests/playtest/run.mjs "$base/plan/inputs.json" $run 01 02 03 04 05 06 07 08 09 10 11 12
$dirs = (Get-ChildItem -LiteralPath $run -Directory | Where-Object { Test-Path (Join-Path $_.FullName 'events.jsonl') }).FullName
node --import tsx tests/playtest/inspect.mjs @dirs
node tests/playtest/replay.mjs @dirs
```

- [入口](../../tests/playtest/run.mjs) 仅接收原话和操作，独立启动无头浏览器。设置 MAP_REPORTS 后才引入 driver，复用 record 的时间戳录制，按可见按钮调用文件选择器和下载。被动记录响应和已加载脚本哈希。界面交易由工作台执行，普通编辑走 Session.propose，确认 approve，放弃 discard。打开项目、新建和历史由工作台现有的独立预览流程处理，未在测试里替换协议。既有工程以最后一次确认的下载包打开。
- 输入 JSON 每个键对应一个脚本。例 `{"demo":{"mode":"text","rounds":["想留个入口","再宽点呢","再宽点呢"]}}`。可选 open 为本机 .zaojing 路径，scope 为下拉可见名，confirm 为逐轮布尔数组，changeAt 为从 0 起的换角轮次。circle、upload 的空串表示无文字。图片来自 PLAYER_PICTURE，限本机获准的素材。示意数据不含保留题。
- [存档检查](../../tests/playtest/audit.mjs) 和 [外部可达](../../tests/playtest/reach.mjs) 由命令行独立运行。世界为 zaojing/world@1，右手系、米、Y 向上、地面 XZ，角度用度。离线只读 SDK，不向编辑器回填数据。下列调用与实际入口使用同一组接口。

```js
import {readFileSync} from 'node:fs'
import {compile, buildNavigation, replayWalk, changes} from '../../sdk/index.ts'
import {unpack, summarize} from './audit.mjs'
const a = unpack(readFileSync('r1.zaojing'))
const b = unpack(readFileSync('r3.zaojing'))
const diff = changes(a.world, b.world)
const site = compile(b.world)
const path = site.ground.decks[0]?.node.id
if (path) {
  const markers = [{id:'start',path,t:0},{id:'quarter',path,t:0.25}]
  const graph = buildNavigation(site,{worldId:b.world.id,markers})
  const trip = graph.route('start','quarter')
  if (trip) console.log(diff, replayWalk(site,trip))
}
```

按每条可走路的弧长四等分，双向最短路逐段用 SDK 步行器回放，记录长度、净宽、绕行、来源与误差。标记单路通过要求有正长度、不借道且最大跟踪误差不超过 5 厘米。另以 1 米方格测到正面外侧，标记在关闭门的外墙前 1 米，起点取中心向四侧各走边长 40%。不等价于进屋、车辆物理或实际资源采集。视口按 W 的片段检查现场反馈，不冒充沿全路线行走。

[录像检查](../../tests/playtest/replay.mjs) 默认按 1 倍速解码，--offline 仅取消解码限速。以截图时刻附近的 160×96 灰度绝对平均差不大于 2 定位候选画面，帧号从零起，不能单靠像素差认定内容正确。对照画面后由本线逐轮判读。两组恢复补测仅离线逐帧解码。两个补测的末尾漫游快照没有达到匹配阈值，保留原片，不影响逐轮候选。未做 GPU 帧分析，本次未发现需要归因到深度或混合的渲染故障。软件渲染下等待包括模型、排队、构建、取证，不能外推一般设备或真人表现。

本机 reviews.json 只用于回看原始结果。report.mjs 根据判读记录、事件、存档和录像生成离线证据册，verify.mjs 检查所有资源、逐轮证据和播放跳转。新跑的内容须另行判读，不能照搬原评分。SDK 独立测试 5/5，含撤回、无路、闭环、障碍和重复编号。未运行其他线的全套测试。

## 调研依据

采用 [WebArena 论文](https://arxiv.org/abs/2307.13854) 和[开源评测实现](https://github.com/web-arena-x/webarena/tree/main/evaluation_harness)的结果验收思路，操作轨迹与最终状态分别核实。[VisualWebArena](https://arxiv.org/abs/2401.13649) 提醒视觉证据需独立检查，不能只读 UI 文本。[Riot 地图开发复盘](https://www.leagueoflegends.com/en-au/news/dev/dev-season-2024-map-changes/)强调两侧玩法与通路关系，故把双向成本、端点与实际目标区分开。[Playwright 下载说明](https://playwright.dev/docs/downloads)用于确认先监听再点击的取证顺序。未复用外部题库或上传工程。
