# 表演与场景

[连续看六段原速片](./movies/index.html) · [打开四个可编辑镜头](./studio/ensemble.html)

[坐起三栏](./movies/bench-front.mp4) · [原走位贴坡](./movies/grade-original.mp4) · [换位贴坡](./movies/grade-moved.mp4)

坐起片中间保留原动捕并标出失去支撑的时段，未生成倒地动作。两段贴坡片上方沿用原动作，下方上下调整骨盆并解算膝踝。使用造境原地图内的 468 个三角面作为复现区域。支撑期的脚跟与脚尖按球底垂直间隙估算。两组各 194 点，平均绝对间隙从 66.40 和 27.63 毫米降至 0.001 毫米内。不能据此判断最终鞋面和接触力。

`grade/` 的四份镜头可导入工作台，仅保留骨架。贴坡只在两段独立步行测试中启用。编辑路径后，应以包含完整场景的源镜头重新运行 [walkingPreview](./physics/core/grade/preview.mjs)。在包根目录运行 `node inspect.mjs` 会从平底走位、接触轨和随包的局部三角面重新计算，并与保存的骨架逐帧比较。

解压后直接用桌面 Chrome 或 Edge 打开 [工作台](./studio/ensemble.html)。不用联网、安装引擎或启动服务。页面内置四个可编辑镜头，可以直接另存为 `.take.json`。左侧保留打开时的工程，右侧显示新版本。确认、撤销和重做都先显示预览。切换镜头或关闭页面前请另存。打开保存文件时会从第一帧重新计算。

## 可以试的三种改动

- 浅滩通行。选择“走位 · 演员”，在 Z 填 75 厘米。看第 13 帧挡板、第 25 帧挂布和第 8 帧起箱子的变化。片长 124 帧，每秒 24 帧。[正面](./movies/dock-front.mp4) · [反面](./movies/dock-reverse.mp4)
- 两人递物。选择“走位 · 接收者”，在 Z 填 20 厘米。两件原本都在第 24 帧交接，接手方移开后会抓空。作者轨道保持到最后一只手松开，之后道具在重力下运动。罗盘第 26 帧松手，第 38 帧测到撞地冲量。杯子分别是第 27、39 帧。[罗盘正面](./movies/0-front.mp4) · [罗盘反面](./movies/0-reverse.mp4) · [杯子正面](./movies/1-front.mp4) · [杯子反面](./movies/1-reverse.mp4)
- 坐起。选择“走位 · 演员”，X 填 100 厘米，检查第 69 帧开始的[坐空提示](./movies/bench-edit.png)。放弃后选“带座具走位 · 演员”，再移动相同距离，比较[同时移动的结果](./movies/bench-linked.png)。座具通过已声明的面板和支柱关系一起调整，只移动演员时不会擅自移动其他物件。

工程在 `takes/` 下。original 为原版，moved 为换位，undo 为撤销。坐凳的 actor 和 linked 分别是单独移动演员与连同座具移动。影片由实际工作台的双栏画布按作品帧率编码。输出分辨率 1152 × 516。

## 接到自己的场景

[示例](./inspect.mjs) 载入本地工程并实际求解、换位、回拖与撤销。在解压目录用 Node.js 22.16 或更新版本运行 `node inspect.mjs`。已附 JS 运行依赖和 CPU 版 Rapier WASM。引擎可以按帧取回世界关节、物件位置与旋转、布料顶点、环境和事件。切换相机不影响仿真。坐标约定为右手系、Y 向上、长度米、质量千克、时间秒、角度弧度。旋转四元数按 xyzw 排列。

```js
import {readFile} from 'node:fs/promises'
import {createTake,createSession} from './physics/index.mjs'
import {reblock} from './physics/core/placement/index.mjs'
const source=JSON.parse(await readFile('takes/dock.original.take.json','utf8'))
const session=createSession(source)
const id=source.frames[0].actors[0].id
const {project,diagnostics}=reblock(source,{id,offset:[0,0,.75],yaw:0})
const preview=session.propose(project)
const timeline=createTake(preview.project)
try {
  console.log(diagnostics,timeline.at(30).channels.rigid.joints)
  console.log(timeline.at(7).channels.environment.contacts)
} finally { timeline.dispose() }
// 确认按钮调用 session.approve(preview.id)，另存 session.project
// 放弃按钮调用 session.discard(preview.id)
```

- [场景绑定](./physics/core/bind/index.mjs) 的 `bindTake({scene,tracks,floor,bindings,surfaces})` 接收编译场景和按作品帧率采样的关节轨，返回 `{take,diagnostics}`。从 `physics/index.mjs` 导入 `scene` 对象，调用 `scene.loadScene(path)` 可读导演工程包和造境交换包。读取原始造境工程还需调用方提供地图 SDK。通用视口直接打开镜头 JSON。
- [时间线](./physics/core/index.mjs) 依次调度场景、演员、握持、刚体、布绳、环境，事件以从 0 起的作品帧号记录。每次编辑新建独立时间线。可为 `createTake` 传第二个参数替换同名工厂，返回有同步 step、snapshot、restore 和可选 dispose 的对象。
- [磁盘缓存](./physics/core/cache/index.mjs) 由 Node 宿主选择启用。给 `writeCache(options,createTake)` 传入可信绝对目录 directory、工程 source、后端版本 backendVersion 和后端代码 SHA-256 sourceFingerprint。将返回的校验串独立保管，重开用 `openCache(options,seal)`。已存在的缓存不会被覆盖。浏览器只使用当前会话的内存缓存。
- 已附 [视口源码](./physics/core/studio/app.mjs)。要重新构建，在输出目录安装 esbuild 0.27.4、@noble/hashes 1.8.0 和 buffer 6.0.3。运行 `node physics/core/studio/build.mjs takes/dock.original.take.json 新输出目录/editor.html takes/0.original.take.json takes/1.original.take.json takes/bench.original.take.json`。仅打开成品时无需这些工具。

## 适用范围与素材

造境案例取船坞局部水域。沿走位延长的平底与原坡底抽样高差最大约 14.3 厘米，未贴合原地形。一条道路没有可用的碰撞代理。手和身体按关节显示，布面由顶点求解，未检验所有层间碰撞。座具关联调整需要预先定义支柱，不能直接接管动画轨和机械组件。交接使用导演工程里的道具三角网格、手部采样和递出意图。仍可能有手套穿插。落地使用独立的单个动态物件和固定地面，按工程默认质量 1 千克试算。碰撞代理先收到冲量时，三角网格可能仍离地数毫米。不可将这些预演当作最终蒙皮和引擎实时性能验收。

本地研发资料。导演工程、造境工程和动作保持原授权，对外使用前请核对具体授权。动作源包括 [CMU Motion Capture Database](https://mocap.cs.cmu.edu/) 的 14_31 和本仓库的 82_08.bvh。The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217. 运行库的许可随各自的本地包提供，额外浏览器依赖的许可在 notices/。物理接口参考 [Rapier 刚体速度](https://rapier.rs/docs/user_guides/javascript/rigid_body_velocity/) 和 [OpenUSD 物理场景](https://openusd.org/release/api/usd_physics_page_front.html)。
