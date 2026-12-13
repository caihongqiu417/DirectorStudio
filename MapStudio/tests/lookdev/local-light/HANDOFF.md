# 造境局部灯光师

独立工作台可从空工程开始搭建展廊，也可打开现有的 `.zaojing`。输入画面中的物件名称，或将一笔落在可见面上，输入想要的明暗、冷暖或主次。工作台会预览真实三维灯具提供的变化，显示受光面、溢光和保护区的测量结果。候选可以继续修改，也可以看原版、放弃或确认。手动灯位、强度和光锥使用同一提案流程。

## 12 月 13 日交叉复测

**灯位与通行。** 上轮近机位的 508 / 6,089 个高亮远景像素被立杆挡住。旧候选检查了灯到受光面的路径、灯体到主体的视线，却漏掉了相机朝高亮远景看的视线。现在用原版的颜色、ID 和深度确定各机位的保护区域，按灯帽、法兰、杆和脚座的实体尺寸筛选承托面，同时检查第二盏灯与已选灯的联合遮挡和通行净空。旧灯、壁装、顶装和立灯均使用同一照明、溢光与可见面目标。[灯位测量与筛选](../../../renderer/lookdev/local-light/mounts.ts) · [组合求解](../../../renderer/lookdev/local-light/solver.ts)

同一工程、同一句「把刷过的位置调亮，偏暖」、同一笔迹和灯光条件下，原机位采用两盏顶灯，笔迹实测 +0.96 EV，选外平均亮度变化 0.30%。换到左侧重新落笔，选择了西墙和顶面的承托点，实测 +0.98 EV，选外变化 0.28%。两版各检查四个机位。旧版原图与本次原版在三个历史机位的 RGB 和可见面蒙版逐像素一致。[同机位实机图](C:/Users/26349/Documents/ZaojingReview/LocalLighting-20261212/sightlines-gTjvF5/sightlines.jpg) · [逐机位测量](C:/Users/26349/Documents/ZaojingReview/LocalLighting-20261212/sightlines-gTjvF5/sightline-comparison.json)

同一条 3 秒、24 fps 轨迹逐帧量 ID 和深度。上轮有 34 / 72 帧遮到亮背景，第 37 帧遮住 2,632 / 11,386 个亮背景像素。本轮 72 帧均没有新增主体或亮背景遮挡。改变机位、背景或尺寸后仍需重新测量。[上轮与本轮同轨迹视频](C:/Users/26349/Documents/ZaojingReview/LocalLighting-20261212/sightlines-gTjvF5/previous-to-revised.mp4) · [未布灯与本轮同轨迹视频](C:/Users/26349/Documents/ZaojingReview/LocalLighting-20261212/sightlines-gTjvF5/unlit-to-revised.mp4) · [逐帧量测](C:/Users/26349/Documents/ZaojingReview/LocalLighting-20261212/sightlines-gTjvF5/path-comparison.json)

这次另用 RenderDoc MCP 定点复播旧近机位的亮背景像素（画面左上原点，720,282）。两份 RDC 都录到了机位就绪前的绘制，分别为 16、65 个 draw，未获得该像素在目标帧的 GPU 绘制历史。本轮遮挡结论取自逐像素的真实视口 ID、深度和原版颜色，上一轮石像前灯杆的有效 GPU 像素历史保留在下文。

**语言规划。** 已圈出受光面时，模型只接收需要解释的灯光字段。能从指令和目录绑定的保护对象由宿主保留；保护描述尚需解析时，才提供对应原句与目录。未选物件时允许模型选取可见 ID。总联调报出的两个有效拒绝条件现已分别测试：已绑定时多报对象字段、按名称选择时返回虚构 ID。模拟 fetch 的 `path` 和 `opts` 有显式类型。作用域在生成前确定，服务响应仍经宿主校验。[规划器](../../../app/lookdev/local-light/planner.ts) · [专属回归](planner.test.ts) · [llama.cpp 输出文法](https://github.com/ggml-org/llama.cpp/blob/master/grammars/README.md)

保留原指令「让这一笔在画面里退后一些，光色像阴天的天光」。Qwen2.5-Coder-7B-Instruct 返回压暗 0.5 档、冷光。在新确认版石廊上实际落笔，实测 −0.45 EV、冷暖量 −0.08，选外平均变化 0.20%，32 个保护测点均无变化。只更新已有灯，明确确认后保存重开，完整工程一致。规则基线仍无法解释这句间接表达。[模型与规则同输入结果](C:/Users/26349/Documents/ZaojingReview/LocalLighting-20261212/sightlines-gTjvF5/model-scope-study.json) · [实际笔刷编辑记录](C:/Users/26349/Documents/ZaojingReview/LocalLighting-20261212/sightlines-gTjvF5/model-ink-result.json) · [本机模型确认版](C:/Users/26349/Documents/ZaojingReview/LocalLighting-20261212/sightlines-gTjvF5/model-ink-confirmed.zaojing)

### 交给环境画面线的组合曝光输入

JSON 内保留工程文件名及 SHA-256、实际画布比例下的四个静态机位、归一化笔刷输入、受光对象稳定 ID，以及 72 帧的完整相机轨迹。静态比对使用 `views[1]`、876 × 726、成景 pass；运动比对使用 832 × 468 并按 `frame / 24` 秒渲染。相同机位分别装载未布灯和局部灯确认工程，各自使用原 Film 和环境线的 `installLook(viewport)`，即可独立量局部灯、全局曝光及两者组合。局部灯两组都需先 `installLocalLights(viewport)`。组合曝光实测由环境画面线接力。[机位及输入](C:/Users/26349/Documents/ZaojingReview/LocalLighting-20261212/sightlines-gTjvF5/exposure-input.json) · [未布灯工程](C:/Users/26349/Documents/ZaojingReview/LocalLighting-20261212/sightlines-gTjvF5/gallery-before.zaojing) · [局部灯确认工程](C:/Users/26349/Documents/ZaojingReview/LocalLighting-20261212/sightlines-gTjvF5/gallery-lit.zaojing) · [左侧机位独立布光](C:/Users/26349/Documents/ZaojingReview/LocalLighting-20261212/sightlines-gTjvF5/opposite-lit.zaojing)

根联调指定的规划器回归 7/7 通过，专属全套 20/20 通过。专属配置和根 `npm.cmd run check` 最终均以 0 退出。以下命令从 MapStudio 运行。实拍复用文档目录下的上轮 `take-9G7Xcq`，在同级生成新的 `sightlines-...`。最后一条需要已驻留的本机模型，经过 47960 的串行队列。

```powershell
$env:TSX_DISABLE_CACHE = '1'
node --import tsx --test tests/lookdev/local-light/planner.test.ts
.\node_modules\.bin\tsc.cmd -p tests/lookdev/local-light/tsconfig.json
node --import tsx --test tests/lookdev/local-light/*.test.ts
node tests/lookdev/local-light/reshoot.mjs
node tests/lookdev/local-light/path-reshoot.mjs <新目录>
python tests/lookdev/local-light/sightlines.py <新目录>
node tests/lookdev/local-light/model-ink.mjs <新目录>
```

## 独立入口

从 `D:\Cdev\DirectorStudio\MapStudio` 运行以下 PowerShell 命令。使用工程已有的 Node 和依赖。

```powershell
$env:TSX_DISABLE_CACHE = '1'
node tests/lookdev/local-light/serve.mjs
```

打开终端打印的本机地址。首页从空白开始。「搭建测试展廊」是测试入口，第一次点击只创建预览。确认后可以点选石像、圈出一小块立面或沿台座刷一笔。「打开工程」读取现有 JSON 或含媒体的工程包。「保存工程」始终写出已确认世界及其附件。候选、临时测点和模型请求不会进入存档。

启动器在内存中构建，绑定随机可用的本机端口。资源优先复用已有的 47960 服务，也支持从本机 data 目录加载。默认使用本地规则。「本机语言模型」通过同源代理复用 47960 的串行队列，检查该网关报告本机推理。模型错误会显示给用户。

## 三维与数据契约

- 规划接口只接收文字、可见物件 ID 和名称、当前是否已选或已画。明确表达的亮暗方向约束模型的输出文法，模型补全幅度、冷暖、对象和保护区。由方向和非负档数换算成有符号 EV。保护对象须能关联到指令原文。模型和规则分别具名。[规划接口](../../../app/lookdev/local-light/planner.ts)
- 圈选和笔刷保存落笔机位、左上为原点的归一化 UV、原始 ID、深度和法线。笔刷半径以图高为单位，界面接受 CSS 像素。同一件物体未被画到的表面属于选外。多轮调整时会排除遮挡或身份变化的碎片。采样包含选内、边缘、远处、受保护的对象及高亮背景。[可见面采样](../../../renderer/lookdev/local-light/spatial.ts)
- 求解器在右手系、米、Y 向上、地面 XZ 的坐标中工作。传入真实光心、表面点、法线、承托候选、光路可见性与已有灯。直接光估算使用逆平方衰减、有限射程、半影和入射角。初次无灯的补光参考量为 4 lx。求解会迭代拟合残差，考虑选外和高光上界、可见灯体遮挡、已有灯与安装新灯的代价。压暗受制于已有可调局部灯的贡献。[求解器](../../../renderer/lookdev/local-light/solver.ts)
- 安装点来自网格相交。壁装和顶装检查法兰，立灯检查多点承托与支杆净空。镜头到主体的视线用于检查灯帽、杆身、脚座。宿主可传 `reviewViews`，省略时检查落笔机位及工程已存的相关机位。手动移动新灯时重新量安装点。[安装测量](../../../renderer/lookdev/local-light/mounts.ts)
- 工程直接使用 `zaojing/world@1` 的稳定 `light` 节点。强度是 cd，射程是米，`cone` 是全锥角（度），采用 YXZ 欧拉次序。聚光沿局部 −Y。新建灯的 `position` 表示发光中心，`snap` 为 absolute。备注中版本化的安装记录保存来源、表面法线或承托高度，普通世界格式可读。渲染器从节点生成可选、可编辑的灯具外形。[视口适配器](../../../renderer/lookdev/local-light/fixtures.ts)
- 世界坐标到实际灯心的约定必须由渲染适配器处理。共享装配器中的 Three.js SpotLight 有默认局部平移。适配器为本模块新建的灯将局部光心归零，对旧灯从渲染对象读取实际世界光心。开启局部灯阴影会使有遮挡的旧场景外观与未安装适配器时不同。外部宿主需要接入该约定才能复现光位和实体支架。[Three.js 聚光灯源码](https://github.com/mrdoob/three.js/blob/r183/src/lights/SpotLight.js)
- 最终候选须经同机位、同模拟时刻的实际视口测量。反馈统计来自线性化显示亮度，并将原几何与候选的深度和 ID 配对。目标 EV 为目标样点平均亮度比的 log2，带暗部数值下限。冷暖量是归一化红蓝差。选外和高光同时检查亮度与 RGB 变化。安装合理且方向正确但与请求仍有亮度差距时，界面标明部分达到目标。[提案控制器](../../../app/lookdev/local-light/director.ts)

## 接入既有工作台

以下示例假定宿主已有与显示世界对应的 `session`、`viewport` 和媒体映射 `media`。编辑动作与宿主其他操作串行。异步返回前会校验原修订和预览 ID。

```ts
import { installLocalLights } from './renderer/lookdev/local-light/spatial.js'
import { proposeLocalLight } from './app/lookdev/local-light/director.js'
import { localModelPlanner, rulePlanner } from './app/lookdev/local-light/planner.js'
import { saveProject } from './app/files.js'

const fixtures = installLocalLights(viewport) // 每个编辑视口安装一次
const view = viewport.view()
const selection = {
  mask: { trace, tool: 'brush' as const, radiusUV: brushPx / viewport.canvas.clientHeight,
    view, frame: viewport.measure(view) },
  reviewViews: cameraPathSamples,
}
const planner = useLocalModel ? localModelPlanner(location.origin) : rulePlanner
const result = await proposeLocalLight(session, viewport, media, selection, words, planner, signal)
const previewId = result.proposal.id

// 由原版/候选切换按钮分别调用，保持当前相机与模拟时刻。
const compare = (before: boolean) => viewport.show(
  before ? session.world : result.proposal.world, media, false, session.world)
const accept = () => session.approve(previewId) // 用户点击确认
const discard = () => session.discard(previewId) // 用户点击放弃
const undoPreview = () => session.undo() // 宿主显示返回的 preview，再请求确认
const saveConfirmed = () => saveProject(session.world, media)
// 宿主销毁视口前调用 fixtures.dispose()
```

已有工作台可以直接使用 `{ids:[stableId]}`。独立站封装为 `mountLocalStudio(root,{modelBase:location.origin})`，也可以注入实现 `LightPlanner.plan` 的提供方。无 DOM、Three.js 或模型的 SDK/引擎接入方可单独调用 `solveLocalLight(world,survey,intent)`，再将 `ops` 交给 `Session.propose`。全局光色层可由宿主另行安装，本次验收使用片场原有 Film。

## 研究依据

从所需表面效果反求灯具强度与位置，可以把作者意图与几何、照明响应分开。这里以可见面笔迹作为目标，在真实承托点之间搜索，再以同帧渲染评估候选。[Schoeneman 等，Painting with Light](https://graphics.cs.yale.edu/publications/painting-light) · [Pellacini 等，Lighting with Paint](https://gfx.cs.princeton.edu/gfx/pubs/Pellacini_2007_LWP/lighting_with_paint.pdf)

游戏里的主次和光源方向需要在角色接近、转身时仍可读。这里把安装出处和观察路径作为灯位输入，保留原工程机位及明暗对照。[Naughty Dog，In-Game and Cinematic Lighting of The Last of Us](https://www.gdcvault.com/play/1020475/In-Game-and-Cinematic-Lighting) · [GDC，Blockmesh and Lighting Tips](https://gdcvault.com/play/1025360/Level-Design-Workshop-Invisible-Intuition)

## 验证与复现

```powershell
$env:TSX_DISABLE_CACHE = '1'
.\node_modules\.bin\tsc.cmd -p tests/lookdev/local-light/tsconfig.json
node --import tsx --test tests/lookdev/local-light/*.test.ts
$env:LOCAL_LIGHT_TEST_MODEL = '1'
node tests/lookdev/local-light/review.mjs
# 将刚打印的 take-... 目录作为参数，缓存真实视口帧后编码对照视频
node tests/lookdev/local-light/tour.mjs <take目录>
node tests/lookdev/local-light/manual.mjs <take目录>
```

端到端脚本使用本机 Chrome、现有 playwright-core、FFmpeg、Python / Pillow / NumPy。旧工程默认取文档目录的 `ZaojingReview/dock-shift01/reopened.zaojing`，可用 `LOCAL_LIGHT_OLD` 指定本次保留的同结构输入包。算法全链路可在没有模型时运行，省略 `LOCAL_LIGHT_TEST_MODEL` 即可。模型实验用 `node --import tsx tests/lookdev/local-light/model-study.ts <结果.json>`，通过同一网关依次提交。

第一次石廊刷选没有改变石像亮度。两盏灯的可见灯头 Y 为 2.909、3.113 m，实际发光中心 Y 为 3.684、3.907 m，光路被屋顶遮住。用同一工程、机位、强度和 1,176 个表面像素复播，旧光心开阴影为 0 EV，仅关闭阴影为 +0.945 EV，光心归位并保留阴影为 +1.912 EV。该对照隔离了发光位置和遮挡的作用，随后才针对作者请求拟合灯强。[光心与阴影的四组对照](C:/Users/26349/Documents/ZaojingReview/LocalLighting-20261212/emitter-replay/feedback.json)

上轮模型在互换名称与 ID 的两次实验中均换到正确物件。间接表达「在画面里退后一些」时，规则未识别，7B 模型读出压暗和偏冷，但多报了一个保护对象，其依据没有出现在原句中，校验拒绝提案。本次修订及同输入复测见文首。[上轮模型和规则实测](C:/Users/26349/Documents/ZaojingReview/LocalLighting-20261212/model-direction-study.json)

## 上轮本机交付记录

最终录制在 Windows、AMD Ryzen 9 8945HX、Chrome 158、WebGL2 / ANGLE SwiftShader 上完成。编辑时实测画布为 876 × 726。模型通过已有本机 llama.cpp 队列串行运行。模块 TypeScript 检查及 14 项专属回归通过，浏览器端到端错误记录为空。交付前全库检查另报 `app/playability/Scene.tsx:213` 参数数量不符，属于并行玩法模块。公共入口留给主工作台组装。[设备](C:/Users/26349/Documents/ZaojingReview/LocalLighting-20261212/take-9G7Xcq/device.json) · [浏览器错误记录](C:/Users/26349/Documents/ZaojingReview/LocalLighting-20261212/take-9G7Xcq/errors.json)

| 实际编辑 | 请求及可见结果 | 工程与证据 |
|---|---|---|
| 从空白搭石廊 | 圈选请求 +0.45 EV，实测 +0.46。继续修改同一候选得到 −0.43 EV，整版放弃。重新刷选石像请求 +0.90 EV，64 个同面测点 +0.97 EV，再压暗得到 −0.46 EV。确认、撤销预览、采用撤销、保存及重开均由界面完成。 | [空白到成景实机过程图](C:/Users/26349/Documents/ZaojingReview/LocalLighting-20261212/take-9G7Xcq/process.jpg) · [操作原速片](C:/Users/26349/Documents/ZaojingReview/LocalLighting-20261212/take-9G7Xcq/gallery-edit.mp4) · [可编辑工程](C:/Users/26349/Documents/ZaojingReview/LocalLighting-20261212/take-9G7Xcq/gallery-lit.zaojing) |
| 打开既有仓库 | 原句「把收发台调亮，稍微偏冷」，Qwen2.5-Coder-7B-Instruct 给出正确 ID、增亮一档及冷光。确认版收发台全部 46,978 个共同可见像素平均 +0.940 EV，归一化红蓝差下降，新增灯体遮挡 0 像素。向外看的机位中 267 个门外高亮像素没有变化。 | [旧输入工程](C:/Users/26349/Documents/ZaojingReview/LocalLighting-20261212/take-9G7Xcq/dock-input.zaojing) · [操作原速片](C:/Users/26349/Documents/ZaojingReview/LocalLighting-20261212/take-9G7Xcq/dock-edit.mp4) · [确认版工程](C:/Users/26349/Documents/ZaojingReview/LocalLighting-20261212/take-9G7Xcq/dock-lit.zaojing) |

手动编辑入口实测了点选石像、选择立灯、修改光强、射程、灯色、锥角、X 位置和 Y 偏航。放弃后原工程一致，再次预览并确认后下载、重新打开，完整世界数据一致。[手动编辑记录](C:/Users/26349/Documents/ZaojingReview/LocalLighting-20261212/take-9G7Xcq/manual-edit.json) · [可继续编辑的手改版](C:/Users/26349/Documents/ZaojingReview/LocalLighting-20261212/take-9G7Xcq/gallery-manual.zaojing)

正面石像的灯体遮挡从首轮 1,418 / 32,032 像素降到 138 / 32,032，近机位从 3,650 / 82,465 降到 0。对照轨迹每 6 个作品帧读取一次 ID，最大实测遮挡出现在第 6 帧（0.25 秒），102 / 14,180 像素。侧转时灯杆仍能遮挡远背景。展廊近机位 6,089 个高亮远景像素中有 508 个被新增近物遮住，新增触顶为 0。几何覆盖、剩余可见背景的亮度变化与高光触顶分别统计。[整物件逐像素统计](C:/Users/26349/Documents/ZaojingReview/LocalLighting-20261212/take-9G7Xcq/pixel-report.json) · [每轮选区反馈和模型原始输出](C:/Users/26349/Documents/ZaojingReview/LocalLighting-20261212/take-9G7Xcq/feedback.json)

并排对照片左为原版、右为候选。在同一相机路径和作品时刻逐帧缓存后以 24 fps 播放，共 72 帧、3 秒，1664 × 468。软件渲染并读出每帧约 0.71 秒。交互录像保留实际等待时长，分别为 105.57 秒和 438.73 秒，30 fps 编码用重复帧保时长，录制的平均独立源帧率分别为 1.14 和 0.11 Hz，含静止等待。[原速走近转身对照](C:/Users/26349/Documents/ZaojingReview/LocalLighting-20261212/take-9G7Xcq/walk-compare.mp4) · [机位和逐帧耗时](C:/Users/26349/Documents/ZaojingReview/LocalLighting-20261212/take-9G7Xcq/walk-compare.json) · [媒体信息](C:/Users/26349/Documents/ZaojingReview/LocalLighting-20261212/take-9G7Xcq/media-report.json)

对首轮前景灯杆遮挡进行了 RenderDoc MCP 复播。SwiftShader 抓帧超时，改用 D3D11 WARP 获得多采样实景抓帧（317 个绘制），HDR 附件为 R16G16B16A16_FLOAT，深度为 D24S8。MCP 的像素历史不支持该多采样附件。保持工程、机位和几何，在单采样诊断帧检查 HDR 像素 (323,225)。石像实例绘制事件 224 通过，最终深度约 0.98630；事件 248 深度测试失败，颜色保留；灯杆事件 368 以更近的 0.98186 通过并写入颜色。实际遮挡来自前景三维几何。两份有效抓帧均无 HIGH 消息。[多采样实景帧](C:/Users/26349/Documents/ZaojingReview/LocalLighting-20261212/rdc/warp-frame_frame26.rdc) · [单采样诊断帧](C:/Users/26349/Documents/ZaojingReview/LocalLighting-20261212/rdc/settled_frame154.rdc) · [像素历史与管线](C:/Users/26349/Documents/ZaojingReview/LocalLighting-20261212/rdc/pixel-323-225.json)

## 未通过及未覆盖

当前输入支持相机可见的真实表面。文字规划接收可见物件目录，无法仅凭名称可靠区分多个相像的实例。灯具只能改变可照到的表面；主要由太阳或天空照亮的区域，如果没有可以衰减的局部灯，压暗可能不可达。输出会给出具体原因。

镜头侧表面采样使用 GPU 的 ID、深度、法线和 alpha 测试。CPU 光路使用保守三角形遮挡，对透空树叶、透明层和反射材质仍有误差。灯位筛选检查有限机位和样点，光照反馈也按样点统计。自由漫游中未经采样的路线、大量同时投影的灯、起伏地形和其他引擎渲染器尚未系统实测。
