# 岬湾 · 三渡之约

[验收页](C:/Users/26349/Documents/ZaojingReview/FrontierGrid-1213/index.html)　[离线工坊](C:/Users/26349/Documents/ZaojingReview/shelf-audit02/release/editor.html)　[可编辑工程](C:/Users/26349/Documents/ZaojingReview/FrontierGrid-1213/scene.zaojing)　[全景](C:/Users/26349/Documents/ZaojingReview/FrontierGrid-1213/cover.jpg)　[原速过程](C:/Users/26349/Documents/ZaojingReview/FrontierGrid-1213/play.mp4)

工程存放在 C:/Users/26349/Documents/ZaojingReview/FrontierGrid-1213。用 Chrome 直接打开上面的离线工坊，点「打开工程」选择 .zaojing 文件。新版工坊独立存放在 shelf-audit02/release，兼容浏览器与 Node 之间的微小浮点差异，无需本机服务或模型。原验收页中保留了当时录制的旧版工坊。源码只在 MapStudio/experiments/frontier-grid。

## 怎样改

1. 打开工坊，从空白按住左键拖画草甸。点「麦田村落」摆一片，再用「秋林」换一格。每次看清预览再确认，可以放弃、撤销、重做。first-stroke.zaojing 是这一步单独保存的试摆。
2. 点「摆入群岛」确认，或选「打开工程」载入 scene.zaojing。也可以从空白逐次点「分层摆入」，经历两岸、山脊、林带、城镇、驿道和通道六次预览。布局来自手写地块数据。
3. 打开「显示范围」，选水面点第 13 列第 9 行的中桥。切换「看原版」和「返回预览」，队伍会从南桥绕行。再拆第 13 列第 14 行的南桥，走第 13 列第 5 行北隘。将北隘换成雪峰即断路。
4. 也能在中桥画「青方控桥」，点「换边」核对谁能直达。「横桥」恢复双向，控桥笔刷也能直接摆新桥。仅支持桥和山隘横向通行。赤城和青城各放一座，再点别处即迁移。右键旋转，中键平移，滚轮缩放。Esc 退出净画面。
5. 公共工作台点「打开工程」选 scene.zaojing，再「确认修改」。从「环境」切到「视角」选过桥、反面、鸟瞰或全景。可以单独选中一棵树、一幢农舍、一段驿道或一座桥。保留 .zaojing 格式才能带回格网层。

## 最小接线

给已有提案界面接入时先构造 Editor，渲染 proposal.world 与 ed.blobs。将 approve 和 discard 分开绑定到确认、放弃按钮。撤销与重做同样返回须确认的预览，实际审阅期间禁用第二个写入入口。工程打开也要先比较候选 Editor，确认后才替换活动 Editor。

```ts
import {Editor} from './build.js'
import {makeKit} from './models.js'
import {index,stamp,endpoints,reach} from './grid.js'
import {defaultProfile,rules} from './rules.js'
import {openProject,saveProject} from '../../app/files.js'

const kit = await makeKit()
const project = await openProject(file)
const ed = await Editor.open(kit, project)
const next = stamp(ed.grid, [index(ed.grid, 12, 8)], ['_'])
const proposal = ed.preview(next, '拆桥')
const [from,to] = endpoints(ed.draft, rules)
const report = reach(ed.draft, rules, from, to, defaultProfile)
const accept = () => ed.session.approve(proposal.id)
const reject = () => ed.session.discard(proposal.id)
async function saveConfirmed() {
  const p = ed.project()
  return saveProject(p.world, p.media, p.extensions)
}
```

新建从 new Editor(kit, blankLike(example(), '_')) 开始。blankLike 在 grid.ts，example 在 content.ts。只接规则时只需 grid.ts 和一张 GridRules 表，不依赖 DOM、Three、场景名或引擎。Board 是 kind、metres、rows 三个字段。rows 为等长字符串数组，单字符表示一格。方格四邻接，尖顶六角用奇数行向右偏半格。数组从 0 开始，界面从 1 开始。point 返回相对中心的 X/Z，乘 metres 得到米制世界位置，Y 向上，右手系，旋转为度。格心间距可在界面选 4、6、9 米，规则读取 2 至 12 米。尺寸上限 36 列、28 行。此作品 25 × 17。

- grid.ts 负责投影、邻接、拖线、盖章、净宽、所有权和加权最短路。rules.ts 独立提供通行成本。每步用两端成本均值，0 表示阻断。横桥、山隘的设计净宽依次为中心距的 26% 和 22%。行动点按格收取，路径长度为实际跨格数乘格心距。先最小化点数，等价路径依邻接顺序取首条。显示范围计起点，金线显示整条最低成本路线。
- content.ts 是原创布局、画笔、色板和分步素材。recipe.ts 决定每格放哪些实例，models.ts 和 mesh.ts 生成静态 GLB，原始数据来自本地原创几何。所有实际模型按 SHA-256 打包为工程媒体，主工程 29 种。房、树、路段可以单选，城堡内的小塔和护栏等保留为同一资产。
- build.ts 将每格的部件固定到行列和槽位，比较前后生成节点，再与当前文档核对。若公共工作台改过的物件将被重写，拒绝该次提案。无关物件、外部附件保留。格网随世界快照进出撤销历史。保存只取 Session.world，扩展成员为 frontier-grid/board-v1.json。公共入口和依赖均未改动。
- slot-identity.ts 允许格网坐标在不同 JavaScript 引擎间存在双精度舍入差。旧模型仅在本地生成器指定的法线区间规整近零分量，重新核对整份 GLB 摘要后才复用原附件和 ID。加载已存工程时请先用 openProject 校验附件，再用 Editor.open 读取格网。不同版本的实际造型变化会保留冲突提示。
- stage.ts 使用 SDK compile、公共 Models 与 instanceGroups 渲染同一批资产，按需绘制，使用独立灯光和投影格网。ui.ts 用公共 openProject / saveProject 处理工程。亮度、阴影与公共工作台的 HDR 和后处理有所不同。

## 实测记录

所有文件名相对上述 C 盘目录。默认行动力 19、队宽 1.2 米、格距 6 米，赤城出发。

|格网及方案|可到达格数|资源点|最低行动点|该路长度|
|---|---:|---:|---:|---:|
|六角通桥|211|9|16|96 米|
|六角断中桥|169|8|22|126 米|
|六角仅北隘|144|6|23|120 米|
|方格通桥|196|9|16|96 米|
|方格断中桥|149|7|25|144 米|
|方格仅北隘|134|6|25|144 米|

- **界面实录**。Playwright 从空白驱动实际按钮、指针和下载。scene.zaojing、square.zaojing、detour.zaojing 由工坊保存。events.json 有 21 处状态记录和逐帧时间，play.mp4 为 1600 × 1000、28.375 秒，按 Chrome 原时间戳封装 24 fps，固定画面保留停留时间。共 86 个浏览器变化帧，不能当成实时 24 fps 证明。cover.jpg 是重开主工程后 2400 × 1440 的独立三维视口。10-range.jpg 和 11-detour.jpg 供同机位比较，17-rear.jpg、18-near.jpg 和 20-top.jpg 看反面、桥头和鸟瞰。视频里在空白试笔后清空，再六次确认分层素材，末段撤销、换边、方格复查。桥权为后续迭代，另见 21-claimed.jpg 至 28-cancelled.jpg、claimed.zaojing 和 claims.json。
- **公共工作台**。从未改动的 app/index.tsx 在独立输出构建公共页，离线状态接口禁用模型。实际选择文件、确认并另存。public.jpg、public-preview.jpg、public-saved.zaojing、public.json 和 roundtrip.json 记录结果。主工程的 world.json 与格网解码后相等，通过工坊再拆桥得到 roundtrip-cut.zaojing，世界数据同 detour.zaojing。Chrome 159.0.8154.58、ANGLE SwiftShader 软件渲染，公共工作台另存流程一次用约 107 秒，含浏览器等待，曾因 60 秒超时失败。独立视口采用按需渲染。trial-preview.jpg 是较早版本，当时北隘受遮挡、岔路成三角，后续降低前方山体，调整连接与海岸，并进一步验证。
- **SDK 单独建造**。verify.ts 输出 sdk-hex.zaojing、sdk-square.zaojing、metrics.json。6 米与 9 米、正反方向、上下镜像、桥权对调、断路、队宽超限、物件冲突、撤销重做均有断言。9 米时直达为 144 米。上下镜像各项误差为零，实际两城资源有差异。六角反向可达 211 格、10 点资源，方格反向为 192 格、9 点资源。青方控中桥时，青方仍为 16 点，赤方分别需 22 和 25 点。

## 复现

从 MapStudio 运行，使用现有依赖、Chrome、FFmpeg。建议用单独的输出目录，以免覆盖上面的验收记录。复现脚本会新建一个仅监听 127.0.0.1:48245 的临时静态服务，结束自动关闭。若单独执行 serve.mjs 持续提供页面，请先关闭该实例再启动测试。

```powershell
$base = 'C:/Users/26349/Documents/ZaojingReview/FrontierGrid-1213/replay'
$env:TEMP = "$base/tmp"
$env:TMP = $env:TEMP
$env:MAP_DIST = "$base/dist"
New-Item -ItemType Directory -Force -Path $env:TEMP,$env:MAP_DIST
node node_modules/typescript/bin/tsc -p experiments/frontier-grid
node --import tsx experiments/frontier-grid/verify.ts
node --import tsx experiments/frontier-grid/cross-runtime.ts
node experiments/frontier-grid/record.mjs
node experiments/frontier-grid/claim.mjs
Copy-Item -LiteralPath experiments/frontier-grid/index.html -Destination "$base/index.html"
```

单独构建运行 node experiments/frontier-grid/serve.mjs --build。record.mjs ui 和 record.mjs public 可拆开跑。trial.mjs 是最小手工按钮流程的自动化复现。验证端口独占，未调用外部资产、模型或收费服务。

### 浏览器与 Node 交接

cross-runtime.ts 在 CPU 上重建两种格网的历史浮点差异，检查换格距时预览、放弃、确认、撤销与重做，再用真实移动、锁定、同名换色和改顶点检查保护。命令末尾可追加本机信任的 .zaojing 文件，复测已保存的格网工程。6 米会试调到 9 米，9 米会试调到 6 米，输入文件保持不变。

用新版离线工坊在 Chrome 159 的 SwiftShader 软件渲染下，分别打开旧工作台和新 SDK 各自生成的六角与方格工程。四份都能调到 9 米并拆中桥，另存、重开、换边和再次保存的世界与格网一致。原始工程还检查了对照和放弃。实际走格长度从 96 米变为 144 米，拆桥后六角 189 米、方格 216 米。14 份下载结果在 Node 24.13.0 继续编辑通过。录屏保留加载和等待时间，113 个变化帧按时间戳封装，24 fps 为视频播放帧率。

[新版操作实录](C:/Users/26349/Documents/ZaojingReview/shelf-audit02/release/run1/realtime.mp4) · [过程图](C:/Users/26349/Documents/ZaojingReview/shelf-audit02/release/run1/review.jpg) · [操作记录](C:/Users/26349/Documents/ZaojingReview/shelf-audit02/release/run1/release-log.json) · [浏览器交回 Node](C:/Users/26349/Documents/ZaojingReview/shelf-audit02/release/browser-to-node.txt)

## 适用范围

面向微缩策略地图。按格权重、通行权与设计净宽计算，没有三角网碰撞实测、人物步行导航、联机或占领回合模拟。林地可走但成本高，普通地面可以抄近，路口会略去多余的斜向铺装。格网编辑器只识别带格网附件的工程，只画静态 prop，其他类型请在公共工作台查看。公共工作台手工移树不会改格子成本，手工移桥也不会自动改通路。近距离或低角度点选以投影地块为准，拥挤处建议俯看。当前为风格化低多边形作品，未做写实大世界、自然语言生成或神经视频增强。

[多目标策略地图论文](https://www.um.edu.mt/library/oar/handle/123456789/81279) 用于拆分路径与资源指标。[Red Blob 六角格](https://www.redblobgames.com/grids/hexagons/) 和 [react-hexgrid 仓库](https://github.com/Hellenic/react-hexgrid) 用于比较坐标和交互方案。[Riot 地图复盘](https://www.leagueoflegends.com/en-au/news/dev/dev-season-2024-map-changes/) 用于确定双方换位检查。布局、建模与实现均独立完成。
