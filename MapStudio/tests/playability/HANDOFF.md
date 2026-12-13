# 造境 · 玩法与可走性

## 街区、地形与连接

[打开同机位对照](file:///C:/Users/26349/Documents/ZaojingReview/street-1213-player/after-wHQAsc/index.html) · [看街区](file:///C:/Users/26349/Documents/ZaojingReview/street-1213-player/after-wHQAsc/05-aerial.png) · [独立入口与复测记录](STREET.md)

左上指南针俯瞰街区，底部准星回到人物。尺笔展开后，门图标点房屋接街，山图标点空地起坡。省略号内勾选「只沿街道和小路找路」可看沿街绕行。两项编辑各自预览，确认前不能保存。七户已逐户试走，主街和后街依次封住后还有果园坡路可通。主工作台仍需接入这两个编辑动作和路线开关。下方保留历次复测。

## 玩家三维试走

独立入口默认进入实际三维场景。点地面放下人物，再点目的地，人物沿直线出发。停住时可点弯箭头绕过去，点立方体查看当前位置的碰撞边界，点四向箭头预览移开挡路物件。展开省略号查看测量及测试问题，左下角尺笔用于摆放障碍和资源。示例链接的 `?example=preview` 打开待确认的街景。实机图、作品、公共接线和验收结果见[三维试走交接](PLAYER.md)。

地形路线交叉复测使用了同一座低桥的正反建造输入。常人体型在正画公共网格下会碰头，公共试走可以穿过。实验截面在两种建造方向均拦住常人，矮人可以走完。正反画工程、48 条实测、四个 GLB 读回，以及待接的公共导出碰撞契约见[桥梁交叉复测](BRIDGE.md)。

## 俯视测量与规则矩阵

[离线索引](file:///C:/Users/26349/Documents/ZaojingReview/playability-1212-route/verified/index.html) 可点时间跳转，点截图看原图，点案例取工程和读数。[原速录像](file:///C:/Users/26349/Documents/ZaojingReview/playability-1212-route/verified/review-57VdIZ/session.mp4) · [测试日志](file:///C:/Users/26349/Documents/ZaojingReview/playability-1212-route/verified/tests.txt) · [矩阵汇总](file:///C:/Users/26349/Documents/ZaojingReview/playability-1212-route/verified/matrix/summary.json) · [重开复算](file:///C:/Users/26349/Documents/ZaojingReview/playability-1212-route/verified/reopen.txt)。

交付目录为 `C:\Users\26349\Documents\ZaojingReview\playability-1212-route\verified`。只看这个目录的版本。上级目录保留早期试录、失败复测和独立缓存。`review-57VdIZ` 有 18 张实机图、`actions.json`、`video.json`、原始录制帧和工程。`matrix/<案例名>/` 有独立的 `world.json`、`rules.json`、`result.json` 和 `.zaojing`。项目内仅新增 `sdk/playability/`、`app/playability/`、`tests/playability/`，未改共享入口或构建脚本。

在 MapStudio 目录用 `node tests/playability/serve.mjs` 启动独立入口，在打印出的本机地址后加 `?view=plan` 复现下列俯视操作。服务提供内存打包的页面、样式、Worker 和只读本地场景素材，系统分配空闲环回端口。

1. 点「打开工程」，选择 `review-57VdIZ/blocked.zaojing`，确认打开。点「载入规则复测」选同目录的 `blocked.json`，点准星聚焦。也可以直接在空工程点两端，在中间「放障碍物」，对照后确认。
2. 红叉表示沿直线第一次不满足通行条件的采样。绿色线为方格路线。点「能绕背吗」看紫线和背侧范围。点「两边差多少」默认比较去中点的成本，或「放资源点」再点一个位置。A、B、C 都属于测量输入。改变 C 不写地图。
3. 点「预览移开」，橙色虚线保留原始占地。点「对照原版」「返回预览」「放弃」。再点一次相同修复，确认修改。点「保存工程」并另存「下载规则与结果」，重开后载入同组 JSON。预览不能保存，对照原版时不能确认。切换工程必须再确认打开，已有文件作为独立 Session 读取。切换前请先保存要保留的工作。
4. 现存河湾工程用 `existing.zaojing`、`existing.json`，修改后用 `existing-repaired.zaojing` 与同名 JSON。测试矩阵的 SDK 规则覆盖更多网络类型，请用下文的 Node 入口复测。工作台的「载入规则复测」仅接受同世界的两点面板导出，会校验规则并重新算，忽略旧报告。

## 实测与复看

Windows 本机，AMD Ryzen 9 8945HX，Node 24.13.0，Chromium 158.0.8127.37，1440 × 900，禁用 GPU。Playwright 在独立无头浏览器通过真实控件操作，点击涟漪仅指示按下位置。CDP 采集 1008 帧，按绝对时间戳保留静止和操作耗时，FFmpeg CPU 编成 H.264、20 fps、973 帧、48.65 秒。20 fps 为交付视频帧率。未测 3D 视口性能。FFprobe 核验时长和帧数，FFmpeg 原速完整解码，抽帧复核及实机原图见同目录。页面错误、外部请求和模型请求均为 0。

| 录像时间约 | 实际操作与读数 |
|---|---|
| 0.58–9.91 秒 | 从空工程在 XZ 的 (−10,0)、(10,0) 选 A、B。中心放 3 × 6 米方块并确认。直走首次被挡约 (−1.67,0)，往返受影响。方格长 28 米，最窄 1 米，绕行 1.4 倍。B 面向 A，半径 2 米时从背后接近长 30 米。 |
| 12.59–15.09 秒 | 两边到 (0,−7) 成本为 17、17。移到 (−6,−7) 后为 11、23，相对差 70.59%。 |
| 18.52–26.11 秒 | 预览、对照原版、放弃、校验工程，再次预览并确认。方块平移约 3.28 米，只有位置改变。直走及方格均为 20 米，中心净宽 0.560002 米，恰好接近人物直径。资源偏差仍超过面板的 10% 阈值，保留警告。只修玩家点选的阻挡。 |
| 29.67–39.97 秒 | 重载页面，打开已确认工程并重新载入测量，逐项比较世界和报告。白点按计划里程每秒 3 米驱动 SDK walk，记录实际足点，最大偏差 0 米。 |
| 41.98–48.05 秒 | 已有河湾集市工程从 (14,−3) 到 (21,−7)，反向查看并只移动木料桩约 0.16 米。直走从受阻变为 8.062 米，回放最大偏差 0。方格仍为 11.186 米，最窄由 2.000 增至 2.165 米。 |

早期重开时仅重选了 A、B。C 原来扩大了搜索窗口，重开后格网顶点编号和等价最短路发生变化。现已支持还原同一组输入。第一次复看还发现斜向直路修通后方格里程没变，最后一版将直走和方格读数分列，同时显示尚未通过的资源检查。`blocked.zaojing` 与 `discarded.zaojing` 的 world 深比较相等，`approved.zaojing` 与 `reopened.zaojing` 的 world 和报告分别相等。独立 Node 进程再从 34 份矩阵与 5 份工作台压缩包复算，39 份完整报告都相同。

本线 23 项加既有导航 14 项共 37 项通过。34 个场景中 17 个正例、17 个预期反例全部符合断言。85 条有向主路线中 73 条可达并用 replayWalk 回放，终点误差最大 0 米，途中最大 0.015 米。其余 12 条无路线，没有虚构回放。计时只含 evaluatePlaySpace（含回放），单例约 2.18–587.74 毫秒，受并行负载影响。额外的直线、背侧试走与独立几何检查未计入 73 条。

| 内容 | 分开改变的一项及观察 |
|---|---|
| 聚落、野外 | 路网 48.18 米，换入口 42.18 米。堵近桥后 72.18 米，最窄从 4 降至 2 米，再堵远桥不可达。另做两倍、转 37°。向 walk 独立下达 48 米直走指令复核。山路 1248.61 米，坡度限 3° 失败。 |
| 多路及支路 | 原来双方到同一箱子都是 31，单边加障碍后 45 和 31，相对差 36.84%。单独移同 ID 的箱子得到 19/43 和 43/19。另一组正面 24 米，背侧 76 米，封背面后正面长度不变。 |
| 方格与六角 | 同一墙，方格 28 米、六角 22 米。禁区、盖仓库、增加区域成本分别复测，出现不可达或超过预算。放大 1.5 倍的六角格默认沿边 11 段，漏过最近中点。解析净宽 2.988457 米，默认报告 2.998806 米，高估 0.010349 米。resolution=0.125 米重测与解析一致，不假定其他几何也会精确。 |
| 室内解谜 | 绕柱经开关 18 米，关连接后无路。另以 walk 直接前进撞柱、分三次指定方向绕过，与图分开核验。展厅净高 2.045 米，身高 2.3 米拒绝。 |
| 竞速 | 顺序检查四段，长度合计与编译曲线一致。拦首段后仍能反向绕行，28.106 变 84.317 米，首段里程超限。另测水平 1.5 倍。未模拟车速、弯道半径或圈次裁判。 |

## SDK 及接线

`sdk/playability/evaluate.ts` 定义严格校验的 `playRulesSchema`、`PlayRules`、`PlayReport`。`approach.ts` 做背侧路径约束。`repair.ts` 只返回 `Op[]`。二者均不依赖 DOM、React、渲染器或宿主。`app/playability/probe.ts` 将面板输入变为规则，`worker.ts` 在独立线程重编译，`Map.tsx` 做俯视图、反向检查与足点播放，`Workbench.tsx` 持有确认、比较、放弃、打开与下载。按世界快照和规则隔离回复，重算时终止旧测量。工程继续使用 `zaojing/world@1` 加原有媒体，测量单独存放。标记遵循 `zaojing/navigation@1` 的世界编号、稳定 ID、曲线弧长比例及物件局部 offset。右手系、米、Y 向上，默认图右为 +X、下为 +Z，角度为度。

以下路径从 MapStudio 根目录引用。`tests/playability/contracts.test.ts`、`repair.test.ts`、`matrix.test.ts` 以及独立浏览器入口实际调用这些接口。主工作台应使用自己的 Session 和预览队列，不要在已有工作台内再创建一个工程会话。

```ts
import { compile, type Session } from './sdk/index.js'
import { evaluatePlaySpace, suggestRepair, type PlayRules } from './sdk/playability/index.js'

export function inspect(session: Session) {
  const base = session.revision
  const site = compile(session.world)
  const rules: PlayRules = {
    data: {
      worldId: site.world.id,
      markers: [{ id: 'a', at: [-10, 0] }, { id: 'b', at: [10, 0] }, { id: 'c', at: [0, -7] }],
      regions: [{ id: 'yard', area: [[-2,-9],[2,-9],[2,-5],[-2,-5]] }]
    },
    traversal: { mode: 'square', radius: 0.28, spacing: 1, window: [[-18,-15],[18,8]] },
    goals: [{ id: 'stand', marker: 'c', region: 'yard', minWidth: 1 }],
    routes: [{ id: 'out', from: 'a', to: 'b', direct: true, rear: { radius: 2 } }],
    zones: [{ id: 'entry', region: 'yard', from: 'a', targets: ['c'], minReachable: 1 }],
    resources: [{ id: 'share', left: 'a', right: 'b', targets: ['c'], maxRelative: 0.1 }]
  }
  const report = evaluatePlaySpace(site, rules)
  function previewChosen(routeId: string, blockerId: string) {
    if (session.preview || session.revision !== base) throw Error('请重新测量')
    const ops = suggestRepair(site, rules, routeId, blockerId)
    if (!ops.length) return
    const draft = session.propose(ops, '预览移开障碍', base)
    return { draft, after: evaluatePlaySpace(compile(draft.world), rules) }
  }
  return { report, previewChosen }
}
```

将 `report.routes[i].id` 和 `directFailure.blocker` 绑定到对应物件按钮。只在玩家点击后调用 `previewChosen`。同一视图切换 `session.world` 与 `draft.world`。确认按钮调用 `session.approve(draft.id)`，放弃按钮调用 `session.discard(draft.id)`。`session.preview` 存在时禁用工程保存。不要自动确认或用旧 revision 覆盖新预览。

| 规则和返回值 | 含义与边界 |
|---|---|
| `goals` | 在同一落点复制独立标记，建零距离连接以实际触发碰撞、边界、支撑、净高和禁区检查。零成本的自身寻路不能证明能站立。可选区域归属、最小中心净宽。 |
| `routes` | 每条有向，至少提供数组，可为空。`journey` 取主图最低成本路径。可限 `maxLength`、`maxCost`、`maxDetour`、`minWidth`，检查选出路线，未为每个阈值重搜。`visibility` 可为 `clear` 或 `hidden`，默认视点为身高九成或指定 `eyeHeight`。`sight` 返回代理首命中，非像素遮挡。 |
| `direct` | 指定 true 额外要求直走通过。每条路线都独立检查两端直线。`directLength`、`directFailure`、`directWalk` 和 `directImpacts` 不把关闭连接或无关格子的失败归罪给某件物品。它们只描述这条物理直线，主图仍遵守关闭连接及道路约束。 |
| `rear` | 假定目标面向起点，或传 `facing:[x,z]` 向量。以 XZ 的 `radius` 米及背向左右各 `halfAngle` 度（默认 60，至多 90）限定接近范围。把每段与圆盘相交的部分裁出，只有整段在凸扇区内才保留，再以同一有向图重搜。起点已在盘内不认作完整接近。`flank`、`flankWalk`、`extraCost` 分列。不保证全程隐蔽或与主路完全分离。 |
| `zones` | 统计指定目标在多边形内或边界上且在成本预算内能到的数量，按 `minReachable` 判定。未测区域可达面积占比。 |
| `resources` | `rows` 保留各目标左右成本、绝对差和相对差。以双方成本平均值作分母。两者都为零时相对差为零，任一侧不可达则为 null 并判失败。可加 `maxCost` 绝对上限。 |
| `ok` 与 `walk` | 规则逐项合取。`walk` 为同一 SDK 的实际位移累计，单列终点与最大偏差，不改写规则判定。跳跃明确跳过。图采样和步行内核仍可能不同。 |
| `suggestRepair` | 只对点选直线上第一个实体阻挡计算。按人物半径和要求净宽的一半取较大值，按旋转盒或圆体向两侧法线投影，优先较短位移。支持无依附、未锁的直立道具、盒和圆柱。经 relocate、临时 propose、重编译、边界与落地检查、散布及其他已过项比对、直走和主路回放后 discard。最多一条保留 ID 的 replace，不能安全修则返回空数组。不解锁、不删除、不保证全局最小，不替玩家改多个堵点或重排资源。 |

**主线程可选接线**。当前从独立路径导入即可。如需通过包入口公开，主线程可在 `sdk/index.ts` 增加 `export * from './playability/index.js'`，并复测声明和构建。UI 独立入口是 ESM 的 `app/playability/entry.tsx` 与同目录产物 `play-worker.js`，后者源为 `app/playability/worker.ts`。`serve.mjs` 有经过实测的 esbuild 配置。嵌入现有页可从 `./playability/probe.js` 引入 `twoPoints`，从 `./playability/Map.js` 引入 `PlayMap`，以现有工程驱动测量和提案。Worker 发送 `{world,rules}` 回 `{report}`，或发送 `{world,rules,fix:{route,blocker}}` 回 `{ops}`，错误回 `{error}`。现有公共构建、菜单、3D 叠线和 npm 顶层测试通配符均未接线。主线程需显式加入子目录测试。

## 复现

在 PowerShell 执行。已有依赖，实录需要本机 Chrome 或 Edge、ffmpeg、ffprobe。新运行创建独立目录。若原来的 `play-edit/town/blocked.zaojing` 不在，指定本次随附副本。`--quick` 可加到 review.mjs 仅测操作，不生成录像，不能用于生成完整索引。

```powershell
Set-Location -LiteralPath 'D:\Cdev\DirectorStudio\MapStudio'
$root = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'ZaojingReview'
$env:PLAY_REVIEW = Join-Path $root ('route-' + [guid]::NewGuid().ToString('N'))
$env:PLAY_OLD = Join-Path $root 'playability-1212-route\verified\review-57VdIZ\existing.zaojing'
$env:TEMP = Join-Path $env:PLAY_REVIEW 'cache'
$env:TMP = $env:TEMP
$env:TSX_DISABLE_CACHE = '1'
New-Item -ItemType Directory -Path $env:TEMP
node node_modules/typescript/bin/tsc --noEmit
node node_modules/typescript/bin/tsc -p tsconfig.sdk.json --emitDeclarationOnly --outDir "$env:PLAY_REVIEW\sdk"
node --import tsx --test --test-concurrency=1 tests/playability/*.test.ts tests/navigation.test.ts | Tee-Object -FilePath "$env:PLAY_REVIEW\tests.txt"
node tests/playability/review.mjs
node --import tsx tests/playability/reopen.mjs
node tests/playability/report.mjs
```

实测使用 PowerShell 的本机路径与现有依赖。`reopen.mjs` 和 `report.mjs` 在同目录有多次录制时需追加 `review-xxxxxx` 子目录名。请用新目录复现，避免覆盖原矩阵读数。

## 尚未通过或未覆盖

* 玩家仍需决定是否保留 70.59% 的资源成本差。默认最小修复只为直路腾出足够通行的中心宽度，不保证舒适余量。需要更宽时由规则传 `minWidth`。10% 和背侧范围均为独立面板的可解释测试选择，不代表任何玩法的标准。
* 格网最高表面、吸附和搜索框可能漏掉窄路及上下层。细小阻挡、透明材质和精确网格不在碰撞代理精度内。默认采样高估过净宽，关键验收应加密并做独立几何核验。没有更改共享导航内核。
* 路线长度与资源成本不能单独证明好玩。未测多人玩家偏好、主界面集成、GPU 渲染、主视口三维漫游、Unity、Unreal、模型或联网服务。录屏反向查看为俯视图旋转 180°，步行白点为 SDK 模拟。没有调用共享服务或付费 API。

## 方法依据

* [Togelius 等的地图多目标评估](https://julian.togelius.com/Togelius2010Multiobjective.pdf#page=5) 和 [Liapis 等的策略地图草图研究](https://www.um.edu.mt/library/oar/handle/123456789/29594) 将路线、资源和可玩性约束分开考虑。本线分别展示读数和反例，避免单一评分。
* [Riot 团队的地图改动复盘](https://www.leagueoflegends.com/en-au/news/dev/dev-season-2024-map-changes/) 讨论两侧进入路径、安全性和视野差异。本线分别比较支援成本、背侧接近与直线可见性。背侧扇区是本线的可测试定义。
* [Epic 的导航区域与特殊连接](https://dev.epicgames.com/documentation/en-us/unreal-engine/overview-of-how-to-modify-the-navigation-mesh-in-unreal-engine) 和 [Recast / Detour 开源实现](https://github.com/recastnavigation/recastnavigation) 给出几何构建、查询、区域代价和运行时移动的职责边界。保持现有 buildNavigation、NavigationGraph 与 walk 的分工，未引入额外库。
