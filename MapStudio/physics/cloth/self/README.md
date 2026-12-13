# 布面、绳段与层间接触

浏览器 ESM，依赖 [母模块几何函数](../contact.mjs)。单位沿用片场世界坐标，长度为米，时间为秒，质量为千克。示例从 `cloth/self/` 运行。

```js
import { createContacts } from './index.mjs'
import { demo } from './demo.mjs'
import { createSystem } from '../index.mjs'

const {config,frames}=demo()
const system=createSystem(config,{createContacts})
for (const frame of frames) {
  const {cloth}=system.step(frame).channels
  console.log(frame.tick,cloth.selfCollision)
}
```

## 接口与计算

主求解器已默认导入本模块，可省略示例中的第二个参数。显式注入适合独立比较实现。

- `config.selfCollision=true` 同时启用自碰撞和不同物体的碰撞。设为 `false` 关闭。传对象可分别用 `{self:false}` 或 `{inter:false}` 关闭其中一类。样本帧按 30 fps、F0 至 F77 排列，兼容只读输入。关闭对照直接复用帧，另建求解器。
- `createContacts(config.items,options={})` 保存物体 ID 顺序与开关。各实例由 [material](../material.mjs) 创建。所有物体同步预测、更新锁点、求解结构与外部碰撞后，每轮调用 `project(items,h)` 修正 `x`。传入正的子步秒数 `h`，`old` 为本子步预测前的位置。速度交由主求解器在轮次结束后更新。无跨帧接触缓存，无需扩充快照。
- 每次投影按半径扩张预测前后的面或绳段包围盒，沿场景跨度最大的坐标轴排序扫描。共享顶点的同物体图元对直接跳过，异物体同编号顶点保留。再按面法线和边的面内垂线筛掉投影分离的对。排序并列时按输入次序。
- 绳段对用段段最近点，布绳对查段到整个三角形，布布对沿双方各三条边查对面，包含穿面和面内投影。每对每轮选最小距离。零距离优先采用子步前的材料点方向。若本来就相交，固定使用旧面法线或旧段叉积并以质心定侧，平行与坍缩时退到稳定垂线或固定轴。
- 法向最小间隙取两者 `radius` 之和。XPBD 接触为零柔度单边约束，正常分母为两侧 `Σ invᵢ wᵢ²`，其中 `wᵢ` 为最近点重心权重，`invᵢ` 为逆质量。此时柔度项为零，不需要保存乘子。锁点权重不参与位移。极小可动权重时统一增大分母，使单个点的修正倍率不超过 2。切向使用两侧较小的 `friction` 乘法向位移限幅。

## 帧末测量

`measure(items)` 只读当前坐标，重新检测并返回 JSON 可序列化对象。总量和 `self`、`inter` 两组均含下列字段。

| 字段 | 含义 |
|---|---|
| `penetration` | 半径和减几何距离的最大正值，单位 m。无正值为 0 |
| `worst` | 对应 `{a,b,distance,limit}`，没有正穿入时为 null。a、b 含 `{id,face,weights}`，face 为零起点面或绳段号。distance、limit 分别为几何距离及半径和，单位 m |
| `touching` | 距离不超过半径和加 0.1 mm 的图元对数，同一物理接触区可能含多对 |
| `locked` | 存在正穿入且最近点两侧均无可动权重的对数 |
| `candidates` | 拓扑、包围盒和方向筛选后进入精确距离计算的对数 |

读数只描述这一帧，无法还原帧间越过事件。越侧检测仅检查当前最近材料点沿直线相对运动时是否接近并换侧。高速横扫、深层嵌入、折叠中共享顶点的面和互相冲突的绑定仍可能漏检或残留。三角面已相交时距离为 0，此时穿入读数等于半径和，不能据此估算两片布越过多远。建议让直径小于相邻结构边的原长，按位移与半径选择子步。每轮重新建盒，同一轮修正新引入的候选对可能要到下一轮才会处理。

## 复现

在仓库根目录执行。测试脚本仅使用 Node 内置模块，覆盖同名审片记录。结果见 [STATUS.md](STATUS.md)。

```powershell
$env:MAP_DIST="$HOME/Documents/ZaojingReview/CinePhysics-1213/cloth/v2/self"
$env:TEMP=$env:MAP_DIST
$env:TMP=$env:MAP_DIST
$env:PYTHONDONTWRITEBYTECODE='1'
$env:NODE_DISABLE_COMPILE_CACHE='1'
$env:UV_THREADPOOL_SIZE='1'
New-Item -ItemType Directory -Force -Path $env:MAP_DIST | Out-Null
Set-Location MapStudio/physics/cloth/self
node --v8-pool-size=1 --test --test-concurrency=1 test.mjs | Tee-Object -FilePath (Join-Path $env:MAP_DIST 'tests.txt')
node --v8-pool-size=1 check.mjs
```

`check.mjs` 冻结输入，在原样本、X 镜像、同布折叠和双层布中分别烘焙开关两条轨迹。每个 JSON 的 `config,frames` 可用于重新编辑及求解，`on,off` 中的 `x` 按物体顺序存放帧末顶点，`measured` 为帧末复测。重放关闭轨迹时指定 `selfCollision:false`。恢复比较包含顶点和全部主线布料通道读数。计时仅覆盖第一次顺序执行的 `step`。

## 参考与许可

- [Bridson、Fedkiw、Anderson，2002](https://www.cs.ubc.ca/~rbridson/docs/cloth2002.pdf) 关于顶点与三角形、边与边的检测及连续求交。这里只做离散最近点和有限越侧处理。[Macklin、Müller、Chentanez，2016](https://mmacklin.com/xpbd.pdf) 给出 XPBD 的柔度及约束更新。论文仅作算法参考，版权归原作者与出版方。
- [Unity 6 Cloth 手册](https://docs.unity.com/en-us/engine/6000.0/manual/physics-section/physics-overview/class-cloth) 对自碰撞、层间碰撞、厚度与粒子间距的说明。文档版权归 Unity Technologies。
- 对照 [PositionBasedDynamics.cpp](https://github.com/InteractiveComputerGraphics/PositionBasedDynamics/blob/master/PositionBasedDynamics/PositionBasedDynamics.cpp) 的点面、边边约束权重。该库采用 [MIT 许可](https://github.com/InteractiveComputerGraphics/PositionBasedDynamics/blob/master/LICENSE)，© 2015-present PositionBasedDynamics contributors。未复制、引入或分发第三方实现。
