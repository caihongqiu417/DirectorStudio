# 造境 · 地形与道路联动

## 2026-12-13　当前交接

[离线操作入口](C:/Users/26349/Documents/ZaojingReview/landform-source-1797094006029/山路试画.html) · [实机过程图](C:/Users/26349/Documents/ZaojingReview/landform-source-1797094006029/take/timeline.png) · [原速录像](C:/Users/26349/Documents/ZaojingReview/landform-source-1797094006029/take/replay.mp4) · [可编辑丘陵](C:/Users/26349/Documents/ZaojingReview/landform-source-1797094006029/take/reopened.zaojing) · [改线后重开的海岸](C:/Users/26349/Documents/ZaojingReview/landform-source-1797094006029/take/port-restored.zaojing)

代码只在 MapStudio 的三个 landform 目录。所有工程、媒体、缓存、构建和日志在 `C:/Users/26349/Documents/ZaojingReview/landform-source-1797094006029`。此节为当前接口、数据和风险，下方 12 月 12 日记录保留为旧版基线。右手系，米，Y 向上，水平 XZ。坡度是高差与水平距离的比值。未请求模型、未用 GPU 或 Unity。

### 可走性线直接复跑

[交叉清单](C:/Users/26349/Documents/ZaojingReview/landform-source-1797094006029/cross/manifest.json) · [只读复跑输出](C:/Users/26349/Documents/ZaojingReview/landform-source-1797094006029/replay-cross.txt) · [原始逐点对照汇总](C:/Users/26349/Documents/ZaojingReview/landform-source-1797094006029/bridge/summary.json)

在 PowerShell 运行下列命令。只读入口使用已有文件，不用启动服务或重建工程。它核对 world.json 的 SHA-256，把逆向桥的控制点反转回来后对整份工程做深比较，再调用 `evaluatePlaySpace` 的双向路线与步行重放。输出 false 是预期拒绝，任一断言失败进程才返回非零。

```powershell
Set-Location -LiteralPath 'D:\Cdev\DirectorStudio\MapStudio'
$env:LANDFORM_DIR = 'C:/Users/26349/Documents/ZaojingReview/landform-source-1797094006029'
$env:TEMP = $env:LANDFORM_DIR
$env:TMP = $env:LANDFORM_DIR
node --import tsx tests/landform/replay-cross.mjs "$env:LANDFORM_DIR/cross"
```

**请用 cross 目录的这三对工程。** 每对只反转 `upper.body.points` 的顺序。`lower` 道路、A、B、朝向、场地、种子和所有编号固定。`bridge` 子目录是另一次同位置网格对照，其中桥下道也随桥反向。两组数据分别保留，避免把建桥方向和行走方向混为一谈。cross 内每个名称都有 `.world.json`、`.zaojing`、`.rules.json`、`.mesh.json`。打包前由脚本对 Session.propose 的试验工程显式 approve，重新打开并检查内容。

|场景与工程|建造方向正、反的最低网格净高|导航和步行预期|实测|
|---|---|---|---|
|4° 斜桥 [正建](C:/Users/26349/Documents/ZaojingReview/landform-source-1797094006029/cross/rolled.zaojing) / [反建](C:/Users/26349/Documents/ZaojingReview/landform-source-1797094006029/cross/rolled-reverse.zaojing)|均 2.773997 m|双向通过|两次建造各往返通过，图上保守净高 2.748919 m|
|4° 低梁 [正建](C:/Users/26349/Documents/ZaojingReview/landform-source-1797094006029/cross/rolled-low.zaojing) / [反建](C:/Users/26349/Documents/ZaojingReview/landform-source-1797094006029/cross/rolled-low-reverse.zaojing)|均 1.693997 m|低于 1.75 m，双向拒绝|每份 12 个网格受阻点，往返步行都停在梁前|
|桥墩 [正建](C:/Users/26349/Documents/ZaojingReview/landform-source-1797094006029/cross/pier.zaojing) / [反建](C:/Users/26349/Documents/ZaojingReview/landform-source-1797094006029/cross/pier-reverse.zaojing)|身体与墩相交，净高不足以描述侧碰|双向拒绝|每份 12 个网格受阻点，往返步行都停在墩前|

- [规则](C:/Users/26349/Documents/ZaojingReview/landform-source-1797094006029/cross/rolled.rules.json) 为半径 0.28、高 1.75、步高 0.48、下落 1.15、涉水 0、分辨率 0.125，单位米。`lower` 的 t=0 到 1 以及 1 到 0。6 份工程 × 2 方向，4 次抵达、8 次应阻且阻。`manifest` 的 raw 直接传公共 compile，routes 传 compileLandform，stopped 用相同实际位移逐步调用 walk，meshM 来自三角形，与导航独立。
- 正向首个受阻目标 XYZ 在低梁为 (-2.8762, 0.055, -1.7083)，在桥墩为 (0.41, 0.055, -1.9048)。可走性直线检测采样不同，分别报 (-2.8741, 0.055, -1.6786) 和 (0.41, 0.055, -1.875)。碰撞编号均为 upper。桥墩按底部外接圆保守包围，网格首次受阻约 z=-1.7857，比路线采样晚约 0.12 米。没有用位移纠偏消除该差值。
- [同足点审计](C:/Users/26349/Documents/ZaojingReview/landform-source-1797094006029/bridge/summary.json) 覆盖 0.75、1、1.5 倍以及旋转和弯桥，9 组双向建造，共 4,044 点。原桥面最大差 22.4945 毫米，本线 0.3500 毫米。旧 4° 低梁正反建造净高 1.6933 / 1.7729 米，导致原网格一向挡住、另一向放行。新结构两向一致。独立重走 12 条通过，6 条在障碍前停止，累计 3,438 个实际足点，无超 30 毫米浮陷、缺板或已进入障碍的足点。网格边界有 24 次浮点容差命中，保存在 boundarySnaps。

### 公共接线与已验证的范围

|位置|当前状态|主线需做的事|
|---|---|---|
|`sdk/landform/index.ts`|已导出提案、截面、编译与通行核验|公共 `sdk/index.ts` 尚未重导出。独立入口已直接导入|
|`walk`、`buildNavigation`、`replayWalk`、`evaluatePlaySpace`|都已用本线编译结果实际调用|公共 compile 仍缺梁、墩等体积，直接调用时上述 8 个应拒绝方向全部误放行。主界面、试走和导出前检查要共享同一份编译结果|
|CPU 视图、Three 适配|独立界面和 `bridgeRibbon` 读取同一份三角形，已做 CPU 网格射线、身体扫测|公共 `renderer/routes.ts` 及其 GLB 导出仍沿用旧桥。未做主工作台、GLB 成品、宿主或 GPU 验收|

从 app 或 tests 下两级目录实际使用的导入和调用如下。保留已有工程格式和稳定 ID。下方首轮示例的 Session 确认、丢弃与版本校验仍适用。只保存无待决预览的已确认世界。

```ts
import { Session, buildNavigation, replayWalk } from '../../sdk/index.js'
import { compileLandform, proposeTerrainRoutes } from '../../sdk/landform/index.js'
import { evaluatePlaySpace, type PlayRules } from '../../sdk/playability/index.js'

function compare(session: Session) {
  const site = compileLandform(session.world)
  return proposeTerrainRoutes(site, {
    stroke: [[-22,0],[-3,-9],[25,0]], width: 2.4, preference: 'gentle',
    selection: [[-35,-22],[35,-22],[35,23],[-35,23]]
  }, {maxGrade: .15, allowBridge: true, soft: {ink: 2}})
}
function check(session: Session, rules: PlayRules) {
  const site = compileLandform(session.preview?.world ?? session.world)
  const trip = buildNavigation(site, rules.data, rules.traversal).route('a','b')
  return {play: evaluatePlaySpace(site, rules), walk: trip && replayWalk(site, trip, rules.traversal)}
}
```

公共包可在 `sdk/index.ts` 增加 `export { compileLandform, bridgeStructure, bridgeSection, proposeTerrainRoutes, type TerrainIntent, type TerrainConstraints, type TerrainRoute, type RouteResult } from './landform/index.js'`。主编辑器和检查器在 world 或 preview.world 改变后使用 `const site = compileLandform(world)`，已有快照可传 `compileLandform(compiled)`。同一快照重复传入不重复加障碍。若主线把体积生成下沉到公共 compile，请同时移除外层重复构造并分离旧版对照测试。禁止让 SDK 依赖 Three 或 app。

公共渲染入口可将 `app/landform/bridge-render.ts` 的材质适配移到 renderer 层，或用以下包装。将旧 ribbon 函数改名为 ribbonLegacy，分支移交后再清理旧桥代码。导出和视口要走同一分派。

```ts
import { bridgeRibbon } from '../app/landform/bridge-render.js'
export function ribbon(land: Ground, road: Road, pal: Palette): T.Object3D {
  return road.route.use === 'bridge' ? bridgeRibbon(land, road, pal) : ribbonLegacy(land, road, pal)
}
```

### 上游改动与验证

- [Galin 等的道路生成论文](https://perso.liris.cnrs.fr/egalin/Articles/2010-roads.pdf)讨论地形方向代价。`alignments.ts` 复用原六角格、NavigationGraph、选址与整平，贴地和整平分别检查整幅施工区。`corridor.ts` 供候选生成、选区、禁区、门前和宽度试算共用。改线先对临时隐藏旧路的预览求基面，立即 discard，再相对原工程试算恢复与挖填。原整平路恢复区也保护锁定笔刷。零偏离保留小弯原始控制点。
- `traverses.ts` 按真实高差、沿线起伏、坡限、路宽和可用横断面求直段与回头弯，沿上坡统一构造后恢复笔迹方向。最多 3 对弯，属于有限搜索。7 米高台 2% 且禁桥仍无候选。新增 263.41 米折返后，当前已校验的最小整百分比备选从 5% 降到 3%。[原条件](C:/Users/26349/Documents/ZaojingReview/landform-source-1797094006029/take/15-infeasible.png) · [单项预览](C:/Users/26349/Documents/ZaojingReview/landform-source-1797094006029/take/16-adjustment.png) · [数据](C:/Users/26349/Documents/ZaojingReview/landform-source-1797094006029/survey/grade-failure.json)。放弃后仍是 2%。测试断言实际坡度大于 2% 且不超过 3%，另以原 5% 限制独立求解验证全部候选。11% 下推荐线长 80.20 米、最大 9.27%，挖约 38.1、填约 748.5 立方米，最大填高 5.68 米。建议有预算时指定 maxFillM 或 maxEarthM3。
- [Recast 示例](https://github.com/recastnavigation/recastnavigation/blob/main/RecastDemo/Source/Sample_SoloMesh.cpp)和 [Epic 导航生成说明](https://dev.epicgames.com/documentation/en-us/unreal-engine/optimizing-navigation-mesh-generation-speed-in-unreal-engine)提供几何与通行体积的参考。`bridge.ts` 使用世界 Y 轴和水平侧向量构造梁，沿总长均分墩距，桥板接缝与板面齐平。统一输出三角形和带原路 ID 的碰撞体。`ribbon-check.ts` 对桥面四角先 horizontal 投影 XZ，单取 Y 做高度重叠，修复把高度当 Z 的漏判。2 厘米锁柱、窄墙及上方留空都做了正反验证。
- CPU 视图按地形边长取 `ceil(clamp(span / .42, 80, 336))` 格，使用道路真实切片和桥结构。原速录屏为 Chrome 无头、关闭 GPU，1540 × 980，25 帧/秒，5,281 帧、211.24 秒。按 580 个视口事件的真实时间戳保持静帧，尾帧多留 1 秒。保留求解等待时间，不能由输出帧率推断实时帧率。[操作时间点](C:/Users/26349/Documents/ZaojingReview/landform-source-1797094006029/take/trace.json) · [全程抽帧](C:/Users/26349/Documents/ZaojingReview/landform-source-1797094006029/take/overview.jpg)。第 41.8 秒可比较 4 条线。最长缓坡 82.77 米、8.88%、上升 2.243 米，挖 28.7、填 112.9 立方米。最短桥 52.1 米、11.56%、地形挖填为零。按 2.7 米/秒试走 30.7 秒，约 114.7 秒抵达。第 134 秒打开已有海岸并同 ID 二次改线、确认保存重开。界面三份工程往返共核对 3,166 点。文字仅匹配本地偏好，XYZ 来自地面拾取或宿主输入。
- [12 组保存重开](C:/Users/26349/Documents/ZaojingReview/landform-source-1797094006029/survey/summary.json)含丘陵、山脊、河谷、沙丘、平地、高台与既有海岸，64 / 96 / 112 / 120 / 160 米，丘陵和山脊各做反向，另有跨河、贴岸、桥下与二次改线。共 5,525 个前向足点，最大浮高 4.66、陷地 4.31 毫米，原 30 毫米标准下零报警、零缺板、零受阻。受阻用例坐标另见 [桥墩](C:/Users/26349/Documents/ZaojingReview/landform-source-1797094006029/survey/pier-failure.json) 和 cross。并行负载下单次脚本求解 2.63–33.80 秒，主线程等待明显，公共接入建议用 worker 和 revision 校验。网格与障碍均为有限采样，未证明全局最优或任意两采样间连续无碰撞。水中可设桥墩，未核验通船。
- 录屏完成后补充了零偏离保留小弯、原整平路恢复区保护锁区、按 routeCurve 统一构建改线曲线，并重新构建入口、跑回归。录像保留本轮实际操作，未另录这两个边界用例。最新 [npm run check](C:/Users/26349/Documents/ZaojingReview/landform-source-1797094006029/check-latest.txt) 和本线严格类型检查均返回 0。先前两次公共检查遇到的灯光和可走性文件类型错误在末次已消失，本线未修改这些文件。[定向 10/10](C:/Users/26349/Documents/ZaojingReview/landform-source-1797094006029/focus-latest.txt) 已计入 [含原导航、选线、路基的 70/70](C:/Users/26349/Documents/ZaojingReview/landform-source-1797094006029/tests.txt)。未跑无关模块的全仓测试。

### 从头复现本轮

在 MapStudio 的 PowerShell 运行，使用新的 C 盘目录。桥梁调查与交叉生成采用独占创建，已有数据用上方只读入口。

```powershell
$review = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'ZaojingReview'
$env:LANDFORM_DIR = Join-Path $review ('landform-source-' + (Get-Date -Format 'yyyyMMdd-HHmmss-fff'))
New-Item -ItemType Directory -Path $env:LANDFORM_DIR
$env:TEMP = $env:LANDFORM_DIR
$env:TMP = $env:LANDFORM_DIR
$env:npm_config_cache = Join-Path $env:LANDFORM_DIR 'npm'
$old = Join-Path $review 'hall-live-v2\port\reopened.zaojing'
npm.cmd run check
node node_modules/typescript/bin/tsc --noEmit --target ES2022 --lib ES2023,DOM,DOM.Iterable --module ESNext --moduleResolution Bundler --strict --skipLibCheck --types node --resolveJsonModule --isolatedModules (Get-ChildItem sdk/landform/*.ts,app/landform/*.ts,tests/landform/*.ts).FullName
node --import tsx --test tests/landform/ribbon-check.test.ts tests/landform/routes.test.ts
node --import tsx --test --test-concurrency=1 tests/landform/*.test.ts tests/navigation.test.ts tests/road-siting.test.ts tests/roadbed-kernel.test.ts tests/grading-edit.test.ts
node --import tsx tests/landform/bridge-survey.ts
node --import tsx tests/landform/cross-check.ts
node --import tsx tests/landform/replay-cross.mjs
node app/landform/build.mjs
node --import tsx tests/landform/survey.ts $old
node tests/landform/record.mjs $old take
node --import tsx tests/landform/review.ts take
node tests/landform/board.mjs take
node tests/landform/encode.mjs take
```

---

## 首轮存档　以下为 2026-12-12 的旧版数据和接线记录

2026-12-12，Windows 本机。代码仅在 `sdk/landform`、`app/landform`、`tests/landform`。没有改公共入口、依赖、工程格式、根项目、StudioBridge 或宿主。没有重启服务或请求模型。所有测试和构建复用已有 node_modules。

## 先看成果

[独立入口](C:/Users/26349/Documents/ZaojingReview/landform-1797085079202/山路试画.html) 可离线双击打开。[实机过程图](C:/Users/26349/Documents/ZaojingReview/landform-1797085079202/take2/timeline.png) 由实际浏览器截图排版。[原速录像](C:/Users/26349/Documents/ZaojingReview/landform-1797085079202/take2/replay.mp4) 导出为 1540 × 980、25 帧/秒、74.24 秒，含尾帧停留 1 秒。以此文件为准。CDP 采样 1015 帧，依据真实时间戳选取最近已发生帧，静止画面保持。全程时钟 73.225 秒，取样不代表持续渲染帧率。早期 editing.mp4 逐帧换算时长有累积误差，已用 encode.mjs 修正。录像由 Playwright 操作独立界面，保留输入、等待和试走时间。

- [丘陵工程](C:/Users/26349/Documents/ZaojingReview/landform-1797085079202/take2/reopened.zaojing) 和 [改线后的旧海岸工程](C:/Users/26349/Documents/ZaojingReview/landform-1797085079202/take2/port-restored.zaojing) 都是界面保存、重新打开并再次下载的版本。
- [高台折返工程](C:/Users/26349/Documents/ZaojingReview/landform-1797085079202/survey/switchback.zaojing)、[跨河工程](C:/Users/26349/Documents/ZaojingReview/landform-1797085079202/survey/span.zaojing) 和 [桥下工程](C:/Users/26349/Documents/ZaojingReview/landform-1797085079202/survey/lower.zaojing) 由脚本显式确认后导出。可在独立入口继续改线。
- [全量试走表](C:/Users/26349/Documents/ZaojingReview/landform-1797085079202/survey/summary.json)、[录像步骤与时间](C:/Users/26349/Documents/ZaojingReview/landform-1797085079202/take2/trace.json)、[测试日志](C:/Users/26349/Documents/ZaojingReview/landform-1797085079202/tests.txt)。同目录的 `*-walk.json`、`*-mesh.json` 保留逐点坐标、最坏偏差、浮陷与受阻点。测试工程不含附件，界面打开带附件的工程则沿用原有 openProject、saveProject 保存关联文件。

## 操作与复核

1. 打开空工程，选丘陵、边长 96 米、起伏 8 米，预览并确认。用宽度 4 米在下方画一道河并确认。用宽 2.4 米画一条从右到左的弯线，圈选周围施工范围。输入“从这里慢慢爬上去，别把河填了”，检查偏好为坡更缓，坡限 15%，允许架桥。
2. 比较四个方案。高程图横轴按平面距离，纵轴米。候选按同一地块、相机和光照绘制。选缓坡、原版对照、看侧面和背面、放弃、保存并核对只剩河。重新比较，切换桥与缓坡。试走使用真实 SDK walk，按 2.7 米/秒累计三维里程，蓝点表示足点。约第 29–49 秒抵达。确认、撤销确认、重做确认、保存重开。录像首轮 take1 发现画线方向为下坡，第二轮反向重画，新增起终点高差提示，未自动换向。
3. 约 57 秒打开现有 `hall-live-v2/port/reopened.zaojing`。选择记录地面高度，坡限 18%，另画西侧道路并确认。选择新增道路编号改线，保留两个仓库与原沥青路，确认、保存、重开。测试逐字段验证未改节点与编号。
4. [限坡失败](C:/Users/26349/Documents/ZaojingReview/landform-1797085079202/take2/15-infeasible.png) 与 [单独调整预览](C:/Users/26349/Documents/ZaojingReview/landform-1797085079202/take2/16-adjustment.png) 是另一次自动操作。7 米高台、52 米直线、禁桥、2% 上限，无合法候选。按钮在选择建议前不可确认。只将上限改至已验过的 5% 可另行预览，放弃仍为 2% 且禁桥。11% 时可见 [折返](C:/Users/26349/Documents/ZaojingReview/landform-1797085079202/take2/17-switchback.png)。改线路径的挖填均相对于当前已确认工程，故再次预览近似原曲线可能接近零。

## SDK 接线

独立入口实际从 `../../sdk/index.js` 和 `../../sdk/landform/index.js` 导入。坐标为右手系、米、Y 向上，XZ 为水平面，XYZ 是已经命中的世界坐标。二维屏幕点需由宿主先标定或投影。圈选是硬边界，可为凹多边形。3D 中间高度参与偏好和可选硬上限，端点错层超过步高直接报错。不会任意修改世界基底。贴地路沿用原高程，整平和折返写入同一个可编辑 path 的 gradeLimit，桥使用现有 bridge。改线传 replaceId，保留原节点变换、材质和身份。

```ts
import { blank, compile, Session } from '../../sdk/index.js'
import { proposeTerrainRoutes } from '../../sdk/landform/index.js'

const session = new Session(blank())
const base = session.revision
const result = proposeTerrainRoutes(compile(session.world), {
  stroke: [[-22,0], [-3,-9], [25,0]],
  selection: [[-35,-22],[35,-22],[35,23],[-35,23]],
  preference: 'gentle', width: 2.4
}, {maxGrade: .15, allowBridge: true, soft: {ink: 2}})
function preview(index: number) {
  if (session.preview) session.discard(session.preview.id)
  const route = result.candidates[index]
  return session.propose(route.ops, route.label, base)
}
// 分别绑定到“采用”“放弃”，传当前真正展示的预览编号。
const approve = (shown: string) => session.approve(shown)
const discard = (shown: string) => session.discard(shown)
```

- `RouteResult.candidates` 只含原约束通过的解。每项给出 ops、roadId、kind、label、badges、三维 points、lengthM、maxGrade、widthM、headroomM、earth、deviationM、heightErrorM、双向最大误差和 score。净高 null 表示未测到上界。坡度为升高除以水平距离，0.15 即 15%。earth 的 cutM3、fillM3 是估算方量，cutM、fillM 是最大垂直改动，areaM2 和 bounds 指高差至少 1 毫米的栅格。格距为路宽四分之一与 0.4 米中较小者。桥的零挖填只计高程场变化，造桥用料和视线影响另计。
- `issues` 给出分类、玩家提示、可定位时的 XYZ 和阻挡编号，含被淘汰候选。若无解，`adjustments` 给出只改单项且重新校验过的建议，intent 与 constraints 是增量。用户明确点击该建议后才可对 preview.ops 发起提案，采用仍需单独确认。比较的是本轮已检验路线中的最小单项变动。坡度拟合冲突沿用整百分比下限，采样超限建议向上取至 0.01 个百分点，收窄选区按 1 厘米搜索。无单项可行调整时不拼凑假操作，提示重新圈选、避障或换层。
- `constraints` 还接受 radius、height、step、drop、maxLengthM、maxCutM、maxFillM、maxEarthM3、maxAreaM2、maxDeviationM、maxHeightErrorM 和禁入多边形 avoid。偏好 short、gentle、preserve、stroke 以及 soft 的 distance、grade、earth、ink 非负权重只参与排序。默认身体半径 0.28 米，净高 1.75 米，步高 0.48 米，最大下落 1.15 米，禁止涉水。开车和无障碍通道标准尚未验证。
- 必需的公共接线由主线程做。若需从根包导入，在 `sdk/index.ts` 末尾加入 `export {proposeTerrainRoutes, type TerrainIntent, type TerrainConstraints, type TerrainRoute, type RouteResult} from './landform/index.js'`。宿主在已有 workspace 发起提案处保留起始 revision，以 `stroke.surface?.samples` 或 `stroke.points` 加上一条单独保留的闭环调用。稀疏 3D 采样数量不足时明确提示重画。预览编译 `proposal.world`，原版编译 `session.world`，保存只传没有待决预览的 session.world。建议把同步求解移到现有 worker，传 world 后在 worker 内 compile，回包核对 ID 和 revision。测试目录需另加 `tests/landform/*.test.ts`，现有顶层 glob 不递归。

## 研究依据与分工

- [Galin 等，Procedural Generation of Roads](https://perso.liris.cnrs.fr/egalin/Articles/2010-roads.pdf) 以坡度、水体和方向影响候选代价。alignments.ts 复用 buildNavigation 的六角格和 NavigationGraph，改变边代价并生成两侧折返控制点。只对新合成线用 siteLandRoads 固定端点验干地。没有另写寻路器或把自动选址强加给手绘线。
- [Epic Landscape Splines](https://dev.epicgames.com/documentation/unreal-engine/landscape-splines?application_version=4.27) 将中心线、宽度和边坡影响一起考虑。impact.ts 检查整条路肩、原路恢复区及邻接整平路。index.ts 经 Session.propose 调用既有 fitRoadbeds、fitProfile、roadImpact 并丢弃临时快照。ribbon-check.ts 检查全幅入水、锁定物件与墙体，含亚采样宽度的洼地笔刷。
- [Recast 的低净高过滤](https://github.com/recastnavigation/recastnavigation/blob/main/Recast/Source/RecastFilter.cpp) 区分上下层空间。passages.ts 在当前道路的实际导航边上往返，不准借其他路抄近道。按渲染器参数保守检查桥墩和边梁，再用 replayWalk 逐步累计误差。
- [three-mesh-bvh](https://github.com/gkjohnson/three-mesh-bvh) 是已有依赖。tests/landform/mesh.ts 直接调用正式 renderer 的 terrain 与 ribbon，Node 下跳过贴图加载，使用三角形竖直射线和圆柱体积复核。SDK 不依赖 Three、DOM 或宿主引擎。

## 实测

AMD Ryzen 9 8945HX，Node 24.13.0，Chrome 158.0.8127.37，Playwright 无头浏览器关闭 GPU。独立严格 TypeScript 检查通过。本线 13 项、旧导航和道路相关 41 项，共 54 项通过。下表来自 survey 的 12 次保存重开，共 5314 个前向足点，每个方案还在候选阶段反向重放。正向与反向笔迹两组保持同地形和选区。单次 CPU 求解约 0.14–1.79 秒，受并行负载影响。独立界面实测时间另见录像。

|地形或用例|边长 m|步行 m|最大坡度|足点数|最大绝对网格差 mm|
|---|---:|---:|---:|---:|---:|
|丘陵桥正、反|96|54.87|10.98%|465 × 2|22.64|
|山脊正、反|64|36.93|10.44%|311 × 2|2.59|
|河谷|160|86.77|8.02%|717|22.46|
|沙丘|112|64.68|10.44%|545|2.69|
|跨河|120|36.10|10.47%|304|22.69|
|贴岸|120|40.00|0%|339|约 0|
|桥下|120|20.00|0%|171|约 0|
|高台折返|120|96.33|8.38%|819|2.15|
|旧海岸加路、改线|120|52.05 / 51.51|18%|430 / 437|4.66 / 4.31|

独立入口的手绘路径另验。丘陵 55.395 米、净上升 2.243 米，最大坡度 8.70%，试走 20.5 秒，挖约 6.2、填约 157.9 立方米。短桥 52.1 米、11.56%，顺坡整平约 55 米、15%。浏览器保存的丘陵、海岸新增和海岸重排三份工程分别双向核对 465、430、430 点，共 2650 点。最大浮高 2.13、4.66、4.48 毫米，最大陷入 1.92、1.65、4.48 毫米。海岸界面第二次选了较短的 51.33 米线，与 survey 的贴笔迹排序不同。

## 问题、边界和后续公共改动

- 全部通过案例按本线设定的 30 毫米浮陷报警阈值未报警，无缺失路面、无网格受阻。该阈值是测试口径。**没有达到逐点零误差。** 跨河最深陷入在第 31 个索引、沿程 3.607 米、XYZ 约 (-14.412, 0.440, 0)，22.69 毫米来自桥板横条与连续桥面差异。旧海岸最大浮高在沿程 0.967 米、XYZ 约 (-48.844, 8.724, -24.048)。高台折返最大填高约 5.57 米，保持坡限需要约 1313 立方米填土，建议另设填高或方量预算。
- 旧导航在桥下只测到桥板。下路 X = -2.75 米时，原净高约 3.124 米，本线保守值 2.749 米，正式梁下网格约 2.774 米。换至 X = 0.41 米时旧导航仍可走，独立网格发现桥墩阻挡，新入口拒绝，首个诊断约 (0.41,0.055,-1.905)。[受阻数据](C:/Users/26349/Documents/ZaojingReview/landform-1797085079202/survey/pier-failure.json)。建议主线程将桥墩、横条与梁尺寸抽成 SDK 和 renderer 共享的截面，接入全局 walk 与 buildNavigation。这一轮公共导航没有修改。跨度使用现有整条拱桥，允许桥墩入水，保持河床和水位，不保证船舶净空或结构安全。
- 这是有预算的候选搜索。宽度、有限网格、折返半径、坡段、邻路和门前保守留白可导致漏解。直接接门、封闭环路、悬空旧桥重排、隧道与分段混合桥暂不支持。一般地形和通行按有限步长检测，不能推断采样间所有三角形、物件细节或地质可施工性。旧地形重叠范围可能被保守拒绝。密集路线在 UI 主线程求解时可短暂卡顿。
- 独立入口用 CPU 高程图和斜视图，地形 240 × 240 格、建筑等为碰撞代理和踏步，桥只画桥板。标记始终叠加。试走为 SDK 足点播放。3D 输入在这里由俯视笔迹拾取真实地高，SDK 同样接受宿主提供的 XYZ。文字只用本地词汇帮助选择可见偏好，否定、复合指令和自由语言理解未验。未做 GPU 画质、RenderDoc、模型、共享主界面、Unity 或 Unreal 验收。

## 复现

在 MapStudio 根目录的 PowerShell 运行。使用新的用户文档目录，录像子目录须不存在。旧工程路径为本机实测输入。新版源码没有自动启动服务或监听端口。

```powershell
Set-Location -LiteralPath 'D:\Cdev\DirectorStudio\MapStudio'
$review = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'ZaojingReview'
$env:LANDFORM_DIR = Join-Path $review ('landform-' + (Get-Date -Format 'yyyyMMdd-HHmmss-fff'))
New-Item -ItemType Directory -Path $env:LANDFORM_DIR
$env:TEMP = $env:LANDFORM_DIR
$env:TMP = $env:LANDFORM_DIR
$old = Join-Path $review 'hall-live-v2\port\reopened.zaojing'
node node_modules/typescript/bin/tsc --noEmit --target ES2022 --lib ES2023,DOM,DOM.Iterable --module ESNext --moduleResolution Bundler --strict --skipLibCheck --types node --resolveJsonModule --isolatedModules (Get-ChildItem sdk/landform/*.ts,app/landform/*.ts,tests/landform/*.ts).FullName
node --import tsx --test --test-concurrency=1 tests/landform/*.test.ts tests/navigation.test.ts tests/road-siting.test.ts tests/roadbed-kernel.test.ts tests/grading-edit.test.ts
node app/landform/build.mjs
node --import tsx tests/landform/survey.ts $old
node tests/landform/record.mjs $old take2
node tests/landform/encode.mjs take2
node --import tsx tests/landform/review.ts take2
node tests/landform/board.mjs take2
```
