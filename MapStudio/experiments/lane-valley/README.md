# 鸣金渡与风口货场

[离线验收页](C:/Users/26349/Documents/ZaojingReview/LaneValley-1213/index.html) · [主工程](C:/Users/26349/Documents/ZaojingReview/LaneValley-1213/scene.zaojing) · [小场](C:/Users/26349/Documents/ZaojingReview/LaneValley-1213/yard.zaojing) · [原速试走](C:/Users/26349/Documents/ZaojingReview/LaneValley-1213/play.mp4)

在公共工作台点「打开工程」，选择 scene.zaojing，确认修改。点「环境 → 视角 → 两岸全景」看三路，点「药站」看补给，点「桥头回望」看反面。进入「我的物件」搜索「鸣金桥」，点眼睛预览断路，点「原版」对照。返回预览并确认，保存副本。按 Ctrl + Z，再次确认可恢复。未确认时放弃不会改动当前版本。工程用当前工作台内置资源，在新会话重开没有旧会话的撤销栈。

## 接线

编排只依赖 SDK。plan.ts 接收米制场景数据、分批节点、机位和标记，生成独立 Session、待提交操作和 zaojing/navigation@1 数据。content.ts 只有两套原创内容。已有作品直接用它的 Session 提案。measure.ts 独立接收已确认世界或预览世界、导航数据、目标对和通行参数，内部使用 compileLandform 以包含桥梁栏杆。示例从 MapStudio 根目录导入，客户端自行绑定确认与放弃按钮。

```ts
import { compose, disconnect } from './experiments/lane-valley/plan.js'
import { valley } from './experiments/lane-valley/content.js'
import { survey } from './experiments/lane-valley/measure.js'

const { session, steps, navigation } = compose(valley, 1)
const { ops, label } = steps[0]
const candidate = session.propose(ops, label, session.revision)
// 并排展示 session.world 与 candidate.world。回调保留原提案 id。
const accept = () => session.approve(candidate.id)
const cancel = () => session.discard(candidate.id)
// 确认后按同样流程处理下一批。只保存 session.world。
```

接入已有主图时，使用已打开工程的 session 和同目录 scene-nav.json。道路变动后重新编译，标记跟随关系也要核对。导航是外置数据，直接在工作台保存不自动更新旁边的 JSON。

```ts
const trial = disconnect(session, 'cross')
const check = {
  spawns: ['west','east'] as [string,string],
  paired: [['west_n','east_n'],['west_s','east_s']] as [string,string][],
  neutral: ['npoint','spoint'], sights: [],
  crossing: [[-13,0],[13,0]] as [[number,number],[number,number]]
}
const before = survey(session.world, navigation, check)
const after = survey(trial.world, navigation, check)
// 展示 before.forward、after.forward 和 equalPairs 后再接确认事件。
// const onAccept = () => session.approve(trial.id)
// const onCancel = () => session.discard(trial.id)
// 撤销也先调用 session.undo() 获取预览，确认时传入对应 id。
```

- 坐标为右手系，Y 向上，XZ 表示平面，长度用米，角度用度。主图西为负 X，北为负 Z，人物半径 0.28 米，高 1.75 米，可上 0.48 米、下 1.15 米，不涉水。导航限坡 45 度，曲线路段采样间隔至多 0.24 米。
- k 为水平倍率。编排改变地块、路径宽度、平面控制点、固定物件底面与相机水平位置。保留海拔、人物和散布单株物理尺寸，密度随面积换算。用于本组独立摆放节点，未支持带支撑或路径挂接的源清单直接缩放。自动散布会按新区域重新排布。
- 玩法标记独立于工程，测试规则在 audit.mjs。道路按中心线长度找最短路，比较双方到同类目标的距离差，分别反向走、穿过渡口、撤销重测。资源可达口径是到达对应补给旁的道路标记。未实现拾取或比赛。
- build.mjs 是测试作者，在空白文档逐批提案并显式调用确认，使用 fflate 保存标准 world.json 压缩包。未写入自有媒体。studio.mjs 在 127.0.0.1:48244 启动一次性静态服务，用当前公共入口或独立采样页构建到 MAP_DIST，状态接口返回空对象，不接模型。ui.mjs 由 Playwright 触发工作台实际按钮和文件控件，非人工点击或自然语言生成。下载后逐字段核对原稿、隐藏一座桥、撤销后复原。
- capture.ts 在独立暂停视口使用 app/files.openProject 和 Viewport.renderAt。每帧调用 SDK walk，脚下位置累计，不传送纠正。每秒 7 米，视点 1.67 米，从 X = −20 到 +22 米，Z = 0。109 个实际样本，18 帧/秒，首尾相隔 6 秒，成片约 6.06 秒。SwiftShader 软件 WebGL2，逐帧离线缓存。视频关闭离屏多重采样，水面反射缓冲为 400 × 250，阴影只更新首帧。静帧采用公共视口默认质量。play.json 留有每帧相机、脚下坐标、采样时间、耗时及设备，可供其他预览后端对齐。未使用神经渲染。
- publish.mjs 用工作台相机和测得路线生成离线验收页。按钮切换只作用于本地对照，不写工程。场景图的路线叠加可以关闭。封路版由 SDK 删除桥，公共工作台试验则只隐藏桥。

## 本机复现

已使用 Node 24、项目现有依赖、Chrome、FFmpeg、PowerShell。无需安装包或启动公共服务。以下脚本每次在专属 C 盘目录下新建 rerun 子目录，设置 TEMP、TMP、MAP_DIST 和 LANE_OUT。请串行运行，避免占用同一个端口。默认仅重建工程并测量。完整模式另做截图、工作台存读、原速漫游、网页与视频检查。首轮旧版图仅在原验收目录，独立重跑缺旧图会略去历史对照。

```powershell
Set-Location -LiteralPath D:\Cdev\DirectorStudio\MapStudio
.\experiments\lane-valley\run.ps1
.\experiments\lane-valley\run.ps1 -Media
```

## 结果与边界

证据在 C:\Users\26349\Documents\ZaojingReview\LaneValley-1213。scene-0 至 scene-4 保留空白、河阶与三路、建筑、转运站和成景。scene-ui0 至 scene-ui6 是公共界面，yard 前缀为小场。sha256.json 可核对发布文件。内置模型、材质和天空的授权、作者、来源和文件哈希见 MapStudio/data/credits.json。树木来自工作台现有程序树库。没有新下载素材。

|场地与比例|通行 / 米|拆桥 / 米|撤销 / 米|
|---|---:|---:|---:|
|鸣金渡 78%|67.20|88.98|67.20|
|鸣金渡 100%|86.15|114.06|86.15|
|鸣金渡 124%|106.82|141.42|106.82|
|风口货场 100%|34.08|46.42|34.08|

道路 18 组结果见 roads.json，每组含双向、全部资源、拒绝原因、净宽净高、坡度、落脚面和视线。默认尺度主街最小净宽约 3.34 米，牌楼净高 4.365 米，绕行路最小净宽 2.95 米。双方到同类目标的道路距离差小于 0.01 米。测试还在内存打开 pattern-ui03/garden.zaojing，对其中一条已有路径预览、放弃、确认和撤销，外部文件前后 SHA-256 相同，见 external.json。

field.json 与 fine.json 为有限区域四向格复测，允许走到路外。主图 2 米格的出生点和药站落在两格之间，最近格心会偏边，双方最大差约 2.01 米，1 米格约 0.008 米。换成精格主图拆桥距离约 132.12 米，小场 0.5 米格拆桥距离约 38.03 米。方格折线受方向和分辨率影响，不能当自由导航网格最短路。路线对称没有覆盖多人组队、视野规则、技能、资源刷新、胜率或战斗节奏。视线使用地形和碰撞代理，未计算每片树叶的像素可见性。

起初巡山路被旗座挡住，桥中点的地面标记落到桥下。移开旗座，桥标改用 path 和 t。复拍中修正了直壁河口、货场薄岩和交叉路面斑点。两次 RenderDoc MCP 尝试连接独立软件浏览器均报 Failed to connect to target process，未取得绘制事件、深度状态或像素历史。作为替代，junctions.mjs 用公共 ribbon 生成实际三角面，垂直射线测得主图三处、货场两处旧路口间距为零。调整各级道路物理标高后间距为 2 至 4 厘米，最高可见面与实际落脚面相符，详见 junctions.json。低路中心线被高路覆盖时，原始轨迹与脚下高度最多差 4 厘米，因此另测水平漂移及脚底与真实支撑面的差值，阈值均为 0.1 毫米。

初轮主图工作台有一次 glBlitFramebuffer 反馈警告，未定位到具体调用。公共渲染器保持只读。河谷外坡纹理和檐部变化仍少，未做商业级资产、网络对战、跨引擎或实时神经增强验收。

## 调研依据

[Riot 地图调整回顾](https://www.leagueoflegends.com/en-au/news/dev/dev-season-2024-map-changes/) 提醒检查双方的侧路、河口暴露和支援代价。[Togelius 等的地图多目标研究](https://doi.org/10.1007/s10710-012-9174-5) 启发把资源成本、可达和绕行分别报告。[Recast Navigation](https://github.com/recastnavigation/recastnavigation) 用于比较导航方案，本试验直接复用现有 SDK，未引入这个库。作品地点、道具组合、尺度和路线均独立设计。
