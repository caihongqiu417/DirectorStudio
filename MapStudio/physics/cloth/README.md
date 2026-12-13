# 演员与柔性道具

独立 CPU 参考后端，Node ESM，无外部运行依赖。右手系、Y 向上，世界空间，米、秒、千克，物体四元数 xyzw。只读输入，演员骨点驱动布片、绳和绑定。可选自碰撞、层间碰撞和球形道具双向受力。输出网格、绳折线、受约束物体的世界姿态和诊断。接入与实测状态见 [STATUS.md](STATUS.md)。

```js
import { createSystem } from './index.mjs'
const s = createSystem({
  items: [{
    id: 'cord', kind: 'rope',
    vertices: [[0,1,0],[0.1,1,0],[0.2,1,0]],
    pins: [{index:0}, {index:2,actor:'a',joint:'palm'}]
  }],
  colliders: [{id:'post',a:[0,0,0.2],b:[0,2,0.2],radius:0.06}]
})
const frame = {tick:0, time:0, dt:1/30, actors:[{id:'a',joints:{palm:[0.2,1,0]}}], bodies:[], events:[]}
const out = s.step(frame)
const state = s.snapshot()
s.restore(JSON.parse(JSON.stringify(state)))
```

## 接线

- 后端需要 `index.mjs`、`material.mjs`、`contact.mjs` 和 `self/`、`couple/` 的入口。在 [主线时钟](../core/index.mjs) 中传 `systems: {cloth:createSystem(config)}`。在演员和刚体之后，每作品帧顺序调用一次。碰撞体从当前采样的 `actors[].joints` 和 `bodies[]` 解析，未使用事件。缺关节、物体、坏索引、重复 ID 或非法步长会报错。宿主可保留源动画并记录原因。
- `config.items[]` 接收 `{id,kind,vertices,pins}`。初始世界位置 `vertices` 是三元组数组。`cloth` 需要单层、共用顶点的索引三角形 `triangles:[[i,j,k],...]`。UV 接缝由调用方焊接。`rope` 按给定点序相连，初始折线长度决定原长。初始化时请把网格对准起始锚点。
- 每个 `pin` 必填零起点 `index`。仅写索引固定到初始位置，也可加世界 `position`。动态锚用 `{body,offset}` 指定物体 ID 和局部偏移，或 `{actor,joint,offset}` 指定演员 ID、骨名和世界偏移。肩带可加 `jointB,blend` 在两骨点之间插值，权重取 0 到 1。
- `config.colliders[]` 由稳定 `id`、正 `radius` 和轴端点组成，省略第二端点即球。静态端点为世界 `a,b`。加 `body` 时两者是物体局部坐标。也可用 `actor,jointA,jointB`，此时 `a,b` 为可选世界偏移。每根骨段显式指定半径。选填 `groundY` 为水平地面高度，默认无地面。
- `gravity` 默认 [0,-9.81,0] m/s²。`hz` 是最低内部频率，默认 240 Hz。`iterations` 为每子步约束轮数，默认 4。依据上一帧速度、锚点和碰撞体位移、最小碰撞半径细分，封顶 `maxSteps` 默认 64。达到预算且仍需更多子步时输出 `limited=true`。快照仅恢复到完全相同配置，含世界顶点、速度、上帧碰撞轴。改拓扑、质量、绑定或时间步后宜从头重算。

| 材料参数 | 布 | 绳 | 含义 |
|---|---:|---:|---|
| density | 0.32 | 0.08 | 面密度 kg/m² 或线密度 kg/m |
| radius | 0.005 | 0.012 | 碰撞厚度余量或截面半径 m |
| compliance | 0.00005 | 0.00001 | 结构边柔度 m/N，0 为硬约束 |
| bendCompliance | 0.045 | 0.1 | 对顶点或隔点弦长柔度 m/N，null 关闭 |
| damping | 2.1 | 2.1 | 速度指数衰减率 1/s |
| friction | 0.35 | 0.35 | 接触切向位移与法向修正量的最大比值 |

`channels.cloth.items[]` 返回 `id,kind,radius,vertices,triangles,metrics`，绳的三角形数组为空。绘制布时用原索引更新顶点和法线，绳用相邻点生成圆管。`metrics.hits` 汇总本帧子步投影时碰到的代理，`touching` 是帧末带 0.1 mm 容差的代理接触。地面只计入穿入。两者都不能代替连续碰撞时间。最终 `penetration` 是碰撞半径和减最近距离后的最大正值，单位 m，`worst` 标出对应代理、面或绳段索引、重心权重和轴参数。若为地面则给顶点索引。

`pinError` 为最大锚点位置误差 m，`maxStretch/maxCompression` 为结构边相对原长的最大正向拉伸和压缩幅度。绳另给 `restLength/endDistance/pathLength/detour`，分别为原长、端点间距、当前折线长和后二者之差，单位 m。`strain` 为全绳相对伸长，`peakEdgeForce` 为末子步最大结构边拉力估计 N。有限迭代影响估计，不能作载荷依据。

## 三个可替换模块

- [自碰撞与层间碰撞](self/README.md) 通过 `config.selfCollision=true` 开启。每轮在所有物件完成结构约束与外部接触后处理整组。帧末 `channels.cloth.selfCollision` 分 `self` 和 `inter`，记录残余、接触对数、无可动权重的冲突以及最差面。过滤共点邻接，离散子步仍可能漏掉高速擦过。
- [双向受力](couple/README.md) 的 `config.coupling` 配置均质球及可动连接点。同一轮修正柔性粒子、球心和旋转，子步结束后统一恢复速度。看返回的 `bodies` 与 `channels.cloth.coupling`。该扩展独占所配置的物体 ID，不能再让另一个刚体系统推进同一物体。动态连接点要有逆质量，不能又作为固定 pin。关闭 enabled 只断开绳球连接，仍保留重力和水平地面。
- [蒙皮量测](skin/README.md) 独立导出 `skinActor`、`measureSkin` 与 `glovePin`。演员低模为本次原创，躯干与四肢按骨权重混合，手腕和手指由关节推定。装配见 [stage.mjs](stage.mjs)。绳用手套外侧系点与随动掌垫、袖口胶囊，重新排初始垂弧以保留总长，单段长度与初始手距会改变。测量到可见三角形的距离和交面，单列管壁内部的面，不能等同于抓握动作。
- `createSystem(config,{createContacts,createCoupling})` 允许替换两个工厂，不传时使用默认实现。工作台只在暂停时量两位演员的蒙皮，离线验证逐帧量。

## 复现

在仓库根目录运行。运行结果写入指定审片目录，同名测试输出会更新。Node ESM 运行时无外部包。录制需要 FFmpeg，本机浏览器回归另外使用已有 playwright-core 和 Chrome。

```powershell
$env:MAP_DIST = "$HOME/Documents/ZaojingReview/CinePhysics-1213/cloth/v2"
New-Item -ItemType Directory -Force -Path $env:MAP_DIST
$env:TEMP=$env:MAP_DIST
$env:TMP=$env:MAP_DIST
$env:PYTHONDONTWRITEBYTECODE='1'
$env:UV_THREADPOOL_SIZE='1'
Set-Location MapStudio/physics/cloth
node --test --test-concurrency=1 test.mjs self/test.mjs couple/test.mjs skin/test.mjs
node verify-stage.mjs
node playblast.mjs --stage
node standalone.mjs
node check-ui.mjs
```

用项目已有 esbuild 打包成可离线打开的 `workbench.html`。右侧是样本预览，确认后选择四场之一，调整手掌最远横坐标、牵绳最远半间距、横绳抬高或球体质量，再计算预览。后两场允许单独开关碰撞和连接。两视口共用帧号、机位和播放速度，撤销与重做都先预览。可另存 JSON 后再打开，原两场工程保留原绑定。重新烘焙副本用 `node verify-stage.mjs --project "$env:MAP_DIST/ui/reopened.json"`，再运行 `node playblast.mjs --stage custom`。旧版的 `record.mjs`、`check-core.mjs` 和不带 --stage 的录制命令仅用于重现第一轮两场代理基线，请使用单独输出目录。

## 方法与来源

- 先核对本仓 [Unity 烘焙器](../../../Assets/Runtime/ClothSolver.cs) 的三角面积分配质量、对顶点距离模拟抗弯和逐粒子碰撞。此处独立实现，不依赖 Unity 或用户资产。
- [Macklin、Müller、Chentanez，XPBD，2016](https://mmacklin.com/xpbd.pdf) 的累积乘子和柔度，[Small Steps in Physics Simulation，2019](https://mmacklin.com/smallsteps.pdf) 的子步策略。论文作为算法参考，版权归原作者与出版方。
- 对照 [PositionBasedDynamics 的 XPBD.cpp](https://github.com/InteractiveComputerGraphics/PositionBasedDynamics/blob/master/PositionBasedDynamics/XPBD.cpp) 距离约束式，项目采用 [MIT 许可](https://github.com/InteractiveComputerGraphics/PositionBasedDynamics/blob/master/LICENSE)，© 2015-present PositionBasedDynamics contributors。未复制或分发第三方代码。
- [NVIDIA Cloth 碰撞](https://nvidiagameworks.github.io/PhysX/3.4/PhysXGuide/Manual/Cloth.html) 的重心插值与 [Epic Cable](https://dev.epicgames.com/documentation/unreal-engine/cable-component?application_version=4.27) 的绳段、子步和摩擦。本文独立计算胶囊轴到整个三角形或绳段的最近点。技术文档仅作参考，版权归各自权利人。
- 复看参考 [David Tart 的审片记录方法](https://content.animationmentor.com/pdfs/AnimationMentor_TipsTricks_EveryAnimator.pdf#page=45)、[Maya Playblast](https://help.autodesk.com/cloudhelp/2024/ENU/Maya-Animation/files/GUID-1C6EDC8D-DA67-490E-81F1-1205336DEBD9.htm) 和 [Epic Rewind Debugger](https://dev.epicgames.com/documentation/en-us/unreal-engine/animation-rewind-debugger-in-unreal-engine)。按帧缓存，固定机位、反面和运动机位复用同一轨迹。
