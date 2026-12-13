# 柔性粒子与球形道具的双向连接

浏览器 ESM，单路 CPU。两根绳共用一个刚体，手只驱动远端的固定点，球由绳端约束、惯性、重力和地面共同驱动。改道具质量可观察绳形、受力和球姿态一起变化。[实测和限制](STATUS.md)

## 接到现有求解器

在本目录按相对路径导入。演示从 F0 到 F161，30 fps。主线可替换 `createCoupling` 工厂，原配置省略 `coupling` 时不创建实例。

```js
import { createSystem } from '../index.mjs'
import { createCoupling } from './index.mjs'
import { demo } from './demo.mjs'

const {config,frames}=demo()
const solver=createSystem(config,{createCoupling})
const first=solver.step(frames[0])
const saved=JSON.parse(JSON.stringify(solver.snapshot()))
const preview=solver.step(frames[1])
solver.restore(saved)
const replay=solver.step(frames[1])
// preview.bodies 是球姿态，preview.channels.cloth.coupling 是挂点读数
```

右手系，Y 向上，长度 m，时间 s，质量 kg，世界旋转 xyzw。顶层 `gravity` 和 `groundY` 与柔性体共用。

- `coupling.bodies[]` 必填稳定字符串 `id`、初始世界质心 `position`、正 `mass`、正 `radius`。可选 `rotation`、世界 `velocity` (m/s)、世界 `angularVelocity` (rad/s)，默认单位姿态和零速。均质实心球的转动惯量为 2mr²/5。每个道具只交给一个求解器管理，避免与上游刚体共用 ID。
- `coupling.attachments[]` 的 `item` 为绳或布 ID，`index` 为零起点粒子索引，`body` 为球 ID。可选 `offset` 为刚体局部挂点，默认为质心。可选 `compliance` 为挂点柔度 m/N，默认 0。初始化时让粒子和挂点对齐。同一球可连接多个粒子，每个粒子仅接受一个连接且不能已被 `pins` 固定。
- `coupling.enabled` 默认 true。设为 false 时同时断开全部挂点，球继续自由运动，便于保持相同输入对照。修改配置后重新创建实例。球只处理无摩擦、无回弹水平地面，未实现球与球、绳面、布面、演员的接触或连续碰撞。

## 每步职责

`createCoupling(config,items)` 接收主线 `material` 构造的粒子实例。每帧 `begin(frame)` 清统计量。每个子步 `predict(h,gravity)` 积分质心与旋转并清空连接乘子。每一轮所有物件投影完结构和接触，调用一次 `project(h)`。主线在所有轮次结束后回写柔性速度，本模块 `finish(h)` 回写球的线速度、累积冲量和峰值力。仅在帧边界调用 `snapshot()` 或 `restore(state)`，粒子需要由宿主同步保存和恢复。不要用上一帧 `output()` 重置道具。

每次投影重算旋转后的世界力臂 r。三维约束要求粒子与球挂点重合。沿 r 的有效逆质量为两侧逆质量之和，垂直 r 的方向另加 |r|²/I。两个方向都加上柔度除以 h²，用子步累计的向量乘子求增量。粒子和球心同时接受方向相反、按各自逆质量缩放的修正。偏心力矩会立即旋转挂点，下一轮就使用更新后的姿态。离散位置投影存在角动量误差，尤其要留意较大步长与悬殊质量比。

`output()` 返回 `{bodies,metrics}`。每个球含初始配置中的物理字段与当前姿态、速度。每条 `metrics.attachments[]` 给出 `item,index,body`、帧末世界挂点 `anchor`、粒子到挂点距离 `gap` (m) 和本帧传给球的向量冲量 `impulse` (N·s)。`maxError` 仅统计激活连接的帧末最大间距，`peakForce` 为本帧各子步各挂点中最大的 |λ|/h² 估计值 (N)，受迭代预算影响。断开时二者均为零，仍可从 gap 读取实际分离距离。

## 复现

在仓库根目录用 PowerShell 运行。实测 Node 24.13。去掉 `--report` 只跑断言。带此选项时在指定审片目录更新四份 JSON。demo 是可编辑输入，track 是原版按帧返回的结果，results 记录三版读数和跳转帧，momentum 记录失重测试。角动量在世界原点测量，含所有粒子的轨道角动量、球质心轨道角动量和球的自转角动量。相对漂移为与初始向量之差的模除以初始模。

```powershell
$env:MAP_DIST="$HOME/Documents/ZaojingReview/CinePhysics-1213/cloth/v2/couple"
$env:TEMP=$env:MAP_DIST
$env:TMP=$env:MAP_DIST
$env:PYTHONDONTWRITEBYTECODE='1'
$env:UV_THREADPOOL_SIZE='1'
$env:NODE_DISABLE_COMPILE_CACHE='1'
New-Item -ItemType Directory -Force -Path $env:MAP_DIST
node --v8-pool-size=1 MapStudio/physics/cloth/couple/test.mjs --report
```

## 依据和许可

- Macklin、Müller、Chentanez 的 [XPBD，2016](https://mmacklin.com/xpbd.pdf) 用于累计乘子和柔度缩放。Müller 等人的 [Detailed Rigid Body Simulation with Extended Position Based Dynamics，2020，§3.3.1](https://doi.org/10.1111/cgf.14105) 用于广义逆质量与偏心修正。论文版权归相应作者及出版方。
- 对照 [PositionBasedDynamics 的关节矩阵及约束实现](https://github.com/InteractiveComputerGraphics/PositionBasedDynamics/blob/master/PositionBasedDynamics/PositionBasedRigidBodyDynamics.cpp) 的 `computeMatrixK` 和球铰。[MIT 许可](https://github.com/InteractiveComputerGraphics/PositionBasedDynamics/blob/master/LICENSE)，© 2015-present PositionBasedDynamics contributors。此处独立推导实心球的解析解，未复制或分发第三方代码。
- Unity 的 [Obi 动态连接](https://obi.virtualmethodstudio.com/manual/6.3/attachments.html) 用作引擎实践参考，特别是自由粒子与刚体的双向交换、质量比与碰撞冲突。未使用该插件。审片方法参考 [David Tart](https://content.animationmentor.com/pdfs/AnimationMentor_TipsTricks_EveryAnimator.pdf#page=45)、[Maya Playblast](https://help.autodesk.com/cloudhelp/2024/ENU/Maya-Animation/files/GUID-1C6EDC8D-DA67-490E-81F1-1205336DEBD9.htm) 与 [Epic 回放调试](https://dev.epicgames.com/documentation/en-us/unreal-engine/animation-rewind-debugger-in-unreal-engine)。文档版权归各自权利人，未随模块分发。
