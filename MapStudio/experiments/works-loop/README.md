# 岚沟矿场 · 交班前

独立实验目录。没有改公共入口、工作台、SDK、渲染器、服务、全局依赖或引擎工程。使用 MapStudio 本地安装的 TypeScript、Three.js、Playwright 和 esbuild。交付文件位于 [WorksLoop-1213](C:/Users/26349/Documents/ZaojingReview/WorksLoop-1213/index.html)。

- [可编辑工程](C:/Users/26349/Documents/ZaojingReview/WorksLoop-1213/scene.zaojing) 含 155 个场景节点、11 个自制 GLB、6 个机位和连接数据。公共工作台可打开，先看预览再确认。内置植被、扫描件、地表和天空仍需同版本的 MapStudio/data。内置资源来源见 ../../data/credits.json，原创模型保留来源和 SHA-256。
- [原速界面与试送](C:/Users/26349/Documents/ZaojingReview/WorksLoop-1213/play.mp4)、[封面](C:/Users/26349/Documents/ZaojingReview/WorksLoop-1213/cover.jpg) 和 [公共工作台实拍](C:/Users/26349/Documents/ZaojingReview/WorksLoop-1213/public-open.jpg)。先在空场铺设地貌预设，再通过独立 UI 分别放两座工坊、拖接输送线、改中段、对照和确认。操作由 Playwright 驱动真实鼠标事件。地形和场地杂物由数据预设生成。没有使用外部生成服务或现成游戏地图。
- 运货演示使用本机 SwiftShader 软件 WebGL2，固定相机先由公共 buildView 和 Film 绘制颜色与深度，再用同一投影和缓存深度绘制三维货箱。1280×720 的 424 张缓存帧用时约 34.0 秒，约 12.5 帧/秒，含 JPEG 编码和本地传输。以 24 帧/秒按物理时间回放，另测了界面按实时时钟试送。没有测神经视频增强、硬件 GPU 性能或跨引擎帧率。

## 单独运行

从 MapStudio 打开 PowerShell。默认端口 48242 只监听本机，不连接现有模型或服务。隐私资料、下载、脚本输出与任何构建文件均在专属目录。run.mjs 只会向下方 MAP_DIST 构建，并只读地供应 data。

```powershell
$R = 'C:\Users\26349\Documents\ZaojingReview\WorksLoop-1213'
$env:TEMP = $env:TMP = Join-Path $R 'tmp'
$env:MAP_DIST = Join-Path $R 'dist'
New-Item -ItemType Directory -Force -Path $env:TEMP | Out-Null
node experiments/works-loop/run.mjs
```

打开 [独立输送线工台](http://127.0.0.1:48242/)。同一监听器的 [公共工作台](http://127.0.0.1:48242/index.html) 是按原入口另建的静态副本，供单机开存验证，没有推理服务。运行结束可用 Ctrl+C 停止本次启动的进程。

1. 点「铺设山谷场地」并确认。也可以直接打开 scene.zaojing 并确认，跳到第 3 步。
2. 选焙烧车间，点击虚线框中心 X −16、Z 6，确认。选精筛工坊，点击 X 15、Z −7，确认。从出货圆点拖至收货圆点。切换原版，返回预览并确认。
3. 将中段 ↔ 从 X −0.5 拖往 X −2。点三维换机位检查，确认后试送。已打开最终工程可反向拖动。也可移除整条带，保留两座车间，再接线。撤销和重做也有确认步骤。
4. 「保存工程」只保存确认版。公共工作台可移动建筑和单件，在本工具中联动编辑时请保留关联件。公共工作台保存的是在途货箱静态快照，试送由本工具执行。如果外部改动了关联件或造成既有线冲突，本工具会报错并保留当前工程。它不会自行猜测要保留哪段或覆盖外部修改。

## 移线前先看人能不能过

打开带有 `navigation.json` 的工程后，横拖输送线的中段。预览会提醒原来的步行路线是否还能走。红色感叹号标在检测到阻挡的地方。点「对照原版」可以看改动前的位置，返回预览再决定保留或放弃。二维和三维都能查看提示，工具不会自动改写路线。

[作品架工程](C:/Users/26349/Documents/ZaojingReview/作品架/factory.zaojing) 里，将中段从 X −2 米拖到 −1 米或 0 米，转向台下方就不够高。放弃后再拖到 −2.5 米，两侧仍可步行通过。[实录](C:/Users/26349/Documents/ZaojingReview/workshop-review02/final/reroute.mp4) · [对照图](C:/Users/26349/Documents/ZaojingReview/workshop-review02/final/compare.jpg) · [另存工程](C:/Users/26349/Documents/ZaojingReview/workshop-review02/final/ui-edited.zaojing)

`walking.ts` 的 `compareWalk(before, after, bytes, rules?)` 读取与公共工作台一致的首尾标记，分别查两个方向。显式连接优先，缺少连接时检查道路网络。没有有效标记对时不显示通过提示。损坏的附件会提示未能完成检查，保留原件。UI 使用 SDK 默认步行尺寸和采样间隔，调用方可传自己的通行规则。结果只覆盖该标记对和所用条件，较小的障碍仍要加密复测。布局、通行和绕行代价的职责见[公共路线说明](../../docs/路线与玩法.md)。

在 MapStudio 目录运行以下测试。重开时重新计算的变换允许机器舍入误差。已归档配方与当前场景仍严格对照，拒绝覆盖真实手改。

```powershell
node --import tsx --test experiments/works-loop/reopen.test.ts experiments/works-loop/walking.test.ts
```

## 最小接入

```ts
import {blank} from '../../sdk/model.js'
import {saveProject} from '../../app/files.js'
import {Editor} from './author.js'
import {example,location,rules,stockTime,stockCount} from './content.js'
import {workshopKit} from './models.js'
import {shipment} from './flow.js'

const e = new Editor({world:blank(),media:new Map()},await workshopKit(),rules,stockTime,stockCount)
const yard = e.stage(location(e.session.world),'铺设山谷')
// 把下列两个回调分别绑定到本轮预览的确认按钮，拒绝则调用 session.discard(id)。
function acceptYard(){
  e.session.approve(yard.id)
  const {p,test} = e.change(example(),'示例接线')
  return {preview:p.world,original:e.session.world,confirm:async()=>{
    e.session.approve(p.id)
    const {world,media,extensions} = e.project()
    return {file:await saveProject(world,media,extensions),
            positions:(t:number)=>shipment(test.routes[0],rules,t,stockCount)}
  },cancel:()=>e.session.discard(p.id)}
}
```

实际接入时用 app/files.openProject 返回的 Project 替换空白源，用用户给定的 Graph 替换 example()。已有作品不调用 location。将候选世界交给 buildView(compile(p.world), cache, e.media)，原版传 e.session.world。仅在确认后保存 e.project()。同一 Session 的 undo/redo 也需要按提案编号确认。单独做线路检查只需 flow.ts 的 audit(graph,rules,ground,obstacles)，不需要渲染器或 DOM。

| 文件 | 职责 |
| --- | --- |
| flow.ts | 右手米制，Y 向上，局部 +Z 为门外，绕 Y 角度用度。端口中心为建筑地面中心加半进深和带面高度。每条有向连接存 from、to、via 三维折点。转台水平，坡段按去除转台后的水平投影计算坡度。shipment 按秒和三维弧长返回箱的姿态及送达数。 |
| author.ts | 校验场地、生成独立节点、比较变更、绑定 SDK Session 与附件。压缩包内 transport.json 保存 version 为 transport/1 的 graph 和受管节点快照，公共工作台原样保留。世界对象和附件通过已确认世界的身份一起撤销。 |
| kit.ts、models.ts、content.ts | 自制 GLB 建模工具、具体模型和内容数据。规则单列，世界格式不含速度或测试断言。示例中的编号、坐标和题材只在内容、UI 与测试中使用。 |
| plan.ts、ui.ts、stage.ts | 米制平面编辑、用户操作和真实三维预览。公共对象与附件用原始 app/files 接口。 |
| run.mjs、browser.mjs | 本地构建和单浏览器软件测试。仅测试 URL 带 ?test，正常入口不暴露测试对象。 |

## 复现证据

以下命令与交互服务器分开使用，每次只启动一台独立浏览器。复跑会更新 WorksLoop-1213 中本实验的同名输出。保留上面的临时目录环境变量。在 MapStudio 运行。

```powershell
node experiments/works-loop/edit.mjs
node experiments/works-loop/public.mjs
node --import tsx experiments/works-loop/check.ts
node experiments/works-loop/film.mjs
node experiments/works-loop/movie.mjs
Copy-Item -LiteralPath 'experiments/works-loop/review.html' -Destination (Join-Path $R 'index.html')
node node_modules/typescript/bin/tsc --noEmit --strict --module ESNext --target ES2022 --moduleResolution Bundler --skipLibCheck --resolveJsonModule --types node experiments/works-loop/ui.ts experiments/works-loop/check.ts
```

- UI 路径见 edit-log.json 和 00-blank.jpg 至 13-delivery.jpg。before.zaojing 为首条线，scene.zaojing 为改线确认下载，kept.zaojing 为撤销、重做、拆线后放弃预览的另存。最后两者世界与配方一致。原始页面录屏时间见 ui/timing.json。operate.mp4 复现鼠标实际操作，delivery.mp4 为单独的三维试送。根部 transport.json 为逐帧试送日志，区别于压缩包中的同名配方。
- 公共工作台实测见 public-draft.jpg、public-open.jpg、public.zaojing、public-return.jpg 和 public-log.json。确认后保存再回读，世界等价，附件逐字节一致。公共入口原文件未修改。
- SDK 脚本见 check.ts 和 checks.json。空场镜像换位另存 mirror.zaojing；只读 pattern-ui03/road.zaojing 后增建并保留旧路，另存 road-added.zaojing。另用 workshop/mountain.zaojing 验证陡坡直放会拒绝。0.72 倍和 1.6 倍仅用于路径和净空的尺寸测试。
- 验收全长 36.605 米，高差 3.6 米，坡度 34.62%。带速每秒 3.8 米、箱距 5.6 米，首箱 9.633 秒、第六箱 17.001 秒抵达收货平面。每座门分别用 2370 条射线检查 GLB，宽 3.40 米、高 4 米，带边至门框 0.60 米，箱顶余量 1.35 米。测试窄门、低门、堵门、端口反接、同高交叉均拒绝。独立交叉样例抬升 2.4 米后上下包络相隔 0.86 米。主场景只接一条线。
- 早期 pilot.jpg 中前景树挡住出货，pilot2-dispatch.jpg 中门框饰条共面。调整了散布范围、道路、机位和饰条深度，见 cover.jpg、dispatch.jpg、receive.jpg。实际勘察使用软件 WebGL 和三维几何射线。未取得 RenderDoc 的 RDC、绘制事件或像素历史，不能据此认定所有驱动均已消除闪烁。

## 适用范围

本轮 UI 支持两栋对向单端口车间，水平转台连接三段带，横移中段或整条拆接。优先支持平整站点。包络测试按线段参数裁剪，水平按保守方形宽度，竖直按结构深度和箱高。带底沿中线与两边每隔最多 0.2 米抽样地形。场地障碍使用 SDK 编译的实体包围体。没有穷举三角面、支架与车行道碰撞或动态车辆净空。可通过的错层线路仅验证带体和物料净距。货箱沿路径匀速，转弯时插值旋转，计数到门面为止，没有积压、合流、物理动力、转盘传动和装卸仿真。缓存镜头中的物料不重新投射动态阴影。建筑按栋分件，屋面、墙板和门框仍在同一个 GLB 内。装饰件以顶点色和几何细节为主，近景磨损与环境融合仍可加强。

## 研究参考

[Wube 对连续输送带的处理](https://www.factorio.com/blog/post/fff-176) 提供了按连续路线管理物料的思路。[Mindustry 的 Conveyor 源码](https://github.com/Anuken/Mindustry/blob/master/core/src/mindustry/world/blocks/distribution/Conveyor.java) 用于对照物料位置与连接的职责划分。[Holodeck 2.0](https://arxiv.org/abs/2508.05899) 用于对照空间约束与可编辑场景的分离。实现和示例模型均在本实验独立编写，未引入第三方游戏代码或地图。
