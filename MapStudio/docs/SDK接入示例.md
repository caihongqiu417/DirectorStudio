# 在空项目里接入造境 SDK

准备 Node.js 22.16 以上版本。在没有浏览器、图形引擎和模型服务的进程里，可以创建世界、预览修改、确认或放弃、检查锁定、试走并重新打开已确认的 JSON。示例使用 ESM，所有位置和距离以米计，右手系，Y 向上。道路控制点是局部 X/Z 对，脚底坐标是世界 X/Y/Z 三元组。

## 选择安装包

| 交付文件，位于 `ZaojingReview/sdk/` | 内容 |
|---|---|
| `core/director-studio-world-sdk-0.1.0-core.0.tgz` | 推荐给数据与玩法客户端。包含编译结果、类型声明、JSON Schema、SDK 源码与本示例，运行时依赖只有 `simplex-noise` 和 `zod`。 |
| `director-studio-world-sdk-0.1.0.tgz` | 另含导演片场、Unity、Unreal 接入源码及其余文档。沿用工作台的依赖声明，安装时会拉取 Three.js 和 React 等包。编辑器服务、工作台页面、私人素材、模型权重不在包内。 |

两包导入名均为 `@director-studio/world-sdk`，请选择其中一个安装。包中没有打入第三方依赖。首次安装需能访问 npm 仓库或已有对应版本的缓存。核心运行时无需 DOM。若 TypeScript 项目使用不含 DOM 的标准库，需通过 Node 类型定义等方式提供 `AbortSignal` 类型。

## 从空目录运行

在 PowerShell 中执行。示例复制到消费端项目根目录后再运行，确保导入的是已安装的包。

```powershell
$sdk = Join-Path $env:USERPROFILE 'Documents\ZaojingReview\sdk'
$demo = Join-Path $env:TEMP ('zaojing-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $demo | Out-Null
Set-Location -LiteralPath $demo
npm.cmd init -y
npm.cmd install --ignore-scripts --no-audit --no-fund "$sdk\core\director-studio-world-sdk-0.1.0-core.0.tgz"
Copy-Item 'node_modules/@director-studio/world-sdk/examples/preview*.mjs' .
node --test preview.test.mjs
node preview.mjs
```

每轮控制台会先打印变更清单、当前状态和候选结果。输入 `y` 并回车才确认，其他输入一律放弃。建议先依次输入 `y`、`n`、`y`、`n`。

1. 确认一条 12 米直路。预览先调用 `compile(proposal.world)`，用 `buildNavigation` 查询两端点，再用 `replayWalk` 把每段位移交给 SDK 步行器。
2. 路中拟放置的路障使中线不通，检查到的阻挡物编号是 `stone`。放弃后道路仍可试走。此处只测道路中线，没检查能否绕到草地另一侧。
3. 确认锁定步行道。试走仍能通过。锁定保护编辑，不改变碰撞。
4. 撤销本身也要预览。此次放弃撤销，已确认版本仍为 2，道路保持锁定。再次运行时可试 `y`、`y`、`n`、`y`，确认撤销路障后恢复通行。

## 替换为自己的审核界面

`examples/preview.mjs` 导出 `demo(review)`。回调收到的 `before` 与 `proposal.world` 分别供两侧视口显示，`current` 和 `next` 为试走结果。回调可异步等待用户决定，只有布尔值 `true` 会批准。实际项目应保留同一个 `Session`，将 UI 提交和取消绑定到本次展示的 `proposal.id`。

```js
import { blank, Session, compile } from '@director-studio/world-sdk'

const session = new Session(blank('新关卡'))
export async function edit(operations, label, showComparison) {
  const proposal = session.propose(operations, label)
  const confirmed = await showComparison({
    before: compile(session.world),
    after: compile(proposal.world),
    diff: proposal.diff,
  })
  if (confirmed === true) session.approve(proposal.id)
  else session.discard(proposal.id)
  return session.world
}
```

- 不要直接修改世界或在回调返回后重新查找“当前预览”来确认。旧 ID 会过期。外部规划器应保存请求发起时的 `session.revision`，提交结果时将其作为 `propose` 第三个参数，遇到过期错误重新预览。
- `session.undo()` 与 `session.redo()` 返回候选快照，仍需批准或放弃。锁定的节点需要单独解锁并确认，不能将解锁和删除合成一批。
- 只保存 `JSON.stringify(session.world)`，读取后用 `new Session(JSON.parse(text))` 重新校验。世界 JSON 不包含历史、待批方案或外部图片与 GLB 的二进制内容。含媒体的工程需另行保留按哈希引用的文件。
- 可通过 `import schema from '@director-studio/world-sdk/schema' with { type: 'json' }` 读取世界结构。跨对象引用、锁定与几何约束需由 SDK 继续验证。

## 从源码制作安装包

在具备最新 `dist/sdk` 构建结果的 `MapStudio` 根目录执行。以下路径每次新建，可避免覆盖上次产物。精简包在独立暂存目录中生成清单，不改根项目依赖。两个包均保留 `private: true`，命令只写本机。

```powershell
$out = Join-Path $env:TEMP ('zaojing-pack-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path "$out\core" | Out-Null
npm.cmd pack --pack-destination "$out"
node examples/stage-core.mjs "$out\stage"
Push-Location "$out\stage"
try { npm.cmd pack --pack-destination "$out\core" } finally { Pop-Location }
```

## 从已确认地图查询地表、脚底与路线

入口为 sdk/index.ts 的现有导出。使用 session.world 得到已确认世界。预览世界只用于对照，不能写回运行中的实例。每次确认后用新快照重新编译，挂接编号用 world.id 与 node.id，名称只用来显示。源数据为右手系，Y 向上，水平面 X 向东、Z 向南，位置及路宽用米、角度用度。函数返回的是世界标高，调用方无需再加基准高度。编辑区为以原点为中心、边长 terrain.span 的正方形。地表可在区外继续求值，供远景使用。区外返回的数值不代表可落脚。

```js
import {compile, buildNavigation, replayWalk, walker} from '@director-studio/world-sdk'

const site = compile(session.world)
const p = [x, z]
const margin = site.world.terrain.span / 2 - Math.max(Math.abs(x), Math.abs(z))
const inside = margin >= 0
const footprintInside = margin >= walker.radius
const terrainY = site.ground.height(p)
const waterY = site.ground.waterAt(p)
const space = site.ground.walkSpace(p, previousFootY, walker.step)
const footY = site.ground.floor(p, previousFootY, walker.step)
const graph = buildNavigation(site, navigation, rules)
const route = graph.route(startId, endId)
const replay = route && replayWalk(site, route, rules)
```

height 包括地形笔刷、河床和地基。waterAt 返回水面标高或 null，有水位时仍需与地表和脚底比较。floor 还考虑路面、桥面和入口台阶。省略上次脚高时从上方选取，桥下行走须传入上一帧脚高。walkSpace 的 ceiling 与 support 是叠层路面的上界和支撑信息，不包含所有墙体或障碍。最终移动用 walk，入参为当前脚底世界坐标和本次水平位移 dx、dz（米），速度需先乘经过的秒数。半径默认 0.28 米，净高 1.75 米，步高 0.48 米，最大下落 1.15 米。自定义角色时查询和回放使用同一组规则。路线标记按 worldId 绑定。跨宿主换算由适配方负责，核心无需宿主、界面或外部绑定模块。

从 MapStudio 目录执行 `node --import tsx --test tests/navigation.test.ts tests/corridors.test.ts tests/entrances.test.ts`，再按本页顶部方法安装核心包验证。

## 入口净空和静态道具

新增的 `portal` 构造共用原有建筑 ID。若 `n.body.kind === 'building'`，调用 `opening(n.body)` 获得局部门洞截面。实际宽度为 `clear * n.scale[0]`，实际净高为 `clearance * n.scale[1]`。先检查 `entry` 是否开放。净宽、净高只描述门洞，沿途其他障碍要在 `buildNavigation` 和 `walk` 中验证。路缘石和台阶可在 `ground.floor` 取到，`ground.height` 仍只查地表。新建空白地图默认整平外廊和台阶，历史工程中缺省 `terrain.gradeEntries` 保持原地基。要切换请走 `session.propose([{op:'terrain',values:{gradeEntries:true}}])`，先检查周围依附地形的物件高度，再决定是否确认。

`compile(session.world).obstacles` 以世界米制表示。静态扫描道具和新版导入件使用实际变体的有向盒，`half` 是旋转前的 X/Z 半宽，`yaw` 是绕 Y 的角度，`low` 和 `high` 是世界标高。旧自有资产无 `bounds` 时继续按半径处理，新资产记录未缩放局部尺寸除以支撑高度所得的比例。盒体不能描述镂空。用旧版严格解析器的宿主需先升级读取端。已交付的历史交换包带独立几何与碰撞数据，重编译和重导出后请配套更新宿主测量。

## 道路方向和实际边缘

在已确认的 `const site = compile(session.world)` 上，遍历 `site.ground.decks`，对 `deck.route.use === 'road'` 的普通可见路使用 `site.ground.streetMargin(deck)`。返回水平投影到编辑方块最近边界的有符号距离，单位米。按路面和外露路缘的实际三角面顶点计算。零表示接触，负数表示超界。该值与步行角色的中心线余量、世界外延地形都不同。脚底和身宽通行仍由原导航接口检查。SDK 不挪动保存下来的道路。编辑器在新建、修改道路或改变地图边长的预览里报告超界。

并排道路动作 `parallel.axis` 现在可以填「北到南」「南到北」「东到西」「西到东」。北为负 Z，东为正 X。只写「南北」「东西」的旧动作保持原来的起终次序。四个有向值不改变路线的横向排列、间距和编号。保存到 world 的仍是带稳定 ID、按先后排列控制点的独立道路。自有严格动作解析器请同步扩充枚举。已编译地图和 `buildNavigation` 的调用约定不变。

## 只整平选中的路

普通贴地道路的 `body.gradeLimit` 是垂直高差与水平距离之比。存档填 0.18，面板和规划操作 `gradePercent` 填 18，表示水平走 10 米最多升降 1.8 米。有效范围为 0.02 至 1。整平时还要检查路肩、弯道外侧和端头的 1 米过渡区。旧试验版含临水断差的整平中间稿会被拒绝读取，未整平原稿仍可读取。存档省略该字段保持原地形，编辑动作传入 0 请求关闭。已有 `compile`、`ground.height`、`ground.floor`、`ground.roadHeight`、`buildNavigation` 共同使用当前快照。编辑方块和远景边界语义不变。新工程用了可选字段时，接入端应同步更新严格 Schema。

```js
import {compile, RoadGradeAlternative} from '@director-studio/world-sdk'

// 在用户请求预览时调用。roadId 来自当前界面选择。
function previewGrade(session, roadId, percent) {
  const n = session.world.nodes.find(n => n.id === roadId)
  if (!n || n.body.kind !== 'path' || n.body.use !== 'road') throw Error('请选择普通道路')
  const body = {...n.body}
  if (percent === 0) delete body.gradeLimit
  else body.gradeLimit = percent / 100
  try {
    const review = session.propose([{op:'replace', node:{...n,body}}], '调整坡度')
    const report = compile(review.world).ground.roadbeds?.reports.get(roadId)
    return {review, report}
  } catch (e) {
    if (!(e instanceof RoadGradeAlternative)) throw e
    // 将说明和可选按钮交给调用方。此时没有生成新的待确认提案。
    return {message:e.message, percent:e.percent,
      tryOption: () => session.propose([e.op], '查看更陡的方案', e.base)}
  }
}
```

只在玩家单独请求时调用 `tryOption()`。会话切换时丢弃旧回调。无论哪个预览，都先展示 `review.world` 与 `session.world`，再由玩家选择 `session.approve(review.id)` 或 `session.discard(review.id)`。跨模块仍只读取 `compile(session.world)`。单路替换失败时才可能有备选，普通错误继续按原接口处理。SDK 不负责 UI 和引擎换算。

`reports` 按道路稳定 ID 索引。中心线的 `maxCut`、`maxFill` 和边缘的 `edgeCut`、`edgeFill` 用米。纵坡 `peakGrade`、半幅横坡 `peakCross`、路外边坡 `maxSideSlope` 用绝对比值。纵坡上限不保证路外可通行。请使用同一版地图和角色规则重新查路线。

## 跟随其他物件

工作台和接入方都通过 `sdk/index.ts` 使用 `Session`、`compile(session.world)`。新工程用可选字段 `node.rest` 指向下方物件的稳定 ID。物件的 `position` 为下方模型原始尺寸下、以其底部中心为原点的局部米数，Y 轴转角以度表示。上层物件的尺寸独立，位置和朝向跟随。上层 `snap='absolute'` 且不能同时 `anchor`。不要把局部位置直接交给角色或镜头。对已确认地图取 `site.byId.get(id)?.position`，即右手系世界米坐标。遮蔽整组时不可见的子物件不在编译结果里。导出包的 manifest 记录世界姿态，world.json 保留可继续编辑的层级。

`arrangeOn` 提案、`checkRest` 校验与 `side:'row'` 的例子见[台面布置](台面布置.md)。`supportSuggestions(site, node)` 只为已放稳的旧物件给出保持世界姿态的候选。调用方预览一个 replace，再由用户选择是否确认。不能自动升级旧工程里的关系。自有模型可用 `measureTops` 对底面中心归零、归一到单位高度的三角形测量，矩形写入 `Asset.tops`。请同步升级旧版严格格式的读取端。
