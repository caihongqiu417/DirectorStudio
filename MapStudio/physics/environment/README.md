# 表演中的环境交互

独立 ES 模块，运行时零依赖。以右手 Y 向上世界坐标采样，长度 m、时间 s、质量 kg、旋转 xyzw。模块不改演员姿态，不接管刚体积分。工作进度见 [STATUS.md](./STATUS.md)。

```js
import { createSystem } from './MapStudio/physics/environment/index.mjs'
const system = createSystem({
  surfaces: [
    {id:'pool',kind:'water',bounds:[-2,-1,2,1],y:0,depth:0.5,cell:0.05},
    {id:'edge',kind:'grass',bounds:[2,-1,3,1],y:0,cell:0.05},
    {id:'trail',kind:'soil',bounds:[3,-1,4,1],y:0,cell:0.025}
  ],
  probes: [
    {id:'sole',actor:'lead',joint:'LeftFoot',toe:'LeftToes',radius:0.07,load:340},
    {id:'float',body:'prop',radius:0.11,mass:1.8}
  ]
})
const frame = {tick:0,dt:1/24,time:0,actors:[],events:[],channels:{},
  bodies:[{id:'prop',position:[0,0,0],rotation:[0,0,0,1]}]}
const output = system.step(frame)
const saved = system.snapshot()
system.restore(saved)
```

每个探头绑定一个稳定 ID。bounds 顺序为 xMin,zMin,xMax,zMax，y 是静水面或地面。仅传入有采样的身体和道具。快退用同一配置的快照，换素材、换位或重剪须从最近未受影响帧重放。输出位于 channels.environment，事件单独返回。

## 方法和许可

- 审片按 [David Tart 第 45 页](https://content.animationmentor.com/pdfs/AnimationMentor_TipsTricks_EveryAnimator.pdf#page=45)、[Maya Playblast](https://help.autodesk.com/cloudhelp/2024/ENU/Maya-Animation/files/GUID-1C6EDC8D-DA67-490E-81F1-1205336DEBD9.htm) 和 [Epic Rewind Debugger](https://dev.epicgames.com/documentation/en-us/unreal-engine/animation-rewind-debugger-in-unreal-engine) 的缓存、回看、定位和重放思路。
- 水面参考 [Kass 与 Miller，1990](https://ohiostate.pressbooks.pub/app/uploads/sites/45/2017/09/kass-miller.pdf) 的有限差分高度场思路。这里单独解线性阻尼波动方程，显式子步，固定矩形反射边界。浮力参考 [Epic Water Buoyancy](https://dev.epicgames.com/documentation/unreal-engine/water-buoyancy-component-in-unreal-engine?lang=en-US) 的球代理和 [Jolt SphereShape](https://github.com/jrouwe/JoltPhysics/blob/master/Jolt/Physics/Collision/Shape/SphereShape.cpp) 的解析体积思路。Jolt 源码为 [MIT](https://github.com/jrouwe/JoltPhysics/blob/master/LICENSE)，© Jorrit Rouwe。这里自行计算归一化球冠差。
- 草木响应参考 [Siegen 团队 GPU-based Responsive Grass](https://www.cg.informatik.uni-siegen.de/en/grass-dynamics) 的接触与恢复分离，以及 [Crytek 的主弯曲](https://developer.nvidia.com/gpugems/gpugems3/part-iii-rendering/chapter-16-vegetation-procedural-animation-and-shading-crysis) 的根部固定思路。现有 MapStudio/renderer/meadow.ts 的风摆与这里的接触偏移可独立叠加。
- 地表参考 [Gilardi、Watten 与 Newbury，2016](https://doi.org/10.2312/egsh.20161011) 的动态高度图和采样尺度问题。本模块采用有上限的压实与松弛近似，未复现漂移扩散求解器。
- 文档和论文按原作者或出版社版权，仅阅读与链接。运行时源码自行编写，无外部资产。另行联测使用相邻 rigid 模块和 [Rapier JS](https://github.com/dimforge/rapier.js) 0.21.0（Apache-2.0），仅在 C 盘审片目录放置本地依赖与随附 LICENSE。

## 公共时间线和数值约定

按 [core 约定](../core/README.md) 放在 cloth 之后。输入只读，输出只含新增事件及 channels.environment。每作品帧按递增 tick 调用一次，场内自适应细分。snapshot() 包括波面、波速、偏折、偏折速度、压痕、已接触集合、上一帧轨迹与配置签名。restore() 支持同配置的 JSON 往返。静态初始浸入会报告 enter 和浮力，初始帧不凭空激发涟漪。目标缺失会发出 exit 并清除轨迹记忆，恢复追踪时从当前位置开始。跳剪用新实例或合适检查点，跨切点不连线。

- 探头 radius 以米计。actor 的 joint 加世界偏移 offset，toe 可选，用于延长草地或土壤上的鞋底线段。水面取 joint 球体。body 探头 offset 在道具局部坐标，随四元数旋转。复杂道具可分配多个互不重叠的球。surfaces 可选表面 ID 数组。相交的水域和探头会重复排水，需按实际体积分配。无默认骨名猜测。
- load 是给定法向载荷 N，默认 0，不留压痕。mass 是单个浮球代理分担的刚体质量 kg，未填时尝试使用 frame.bodies 的 mass。多球需显式分摊以免重复计入整件质量。没有质量时只能按显式阻力估算，轻物体高速入水建议明确质量并检查时间步敏感性。gravity 默认 9.81 m/s²，取正值。
- contacts 是帧末接触，含 probe、surface、kind、actor 或 body、position。水中还有 fraction（排水体积分数）、immersion（静水面以下球径比例）、volume（m³）、buoyancy（N）与 force（含二次阻力的 N 向量）。草和土返回归一化 strength。事件 type 如 environment.water.enter、environment.soil.exit。alpha 是跨越前后两帧区间内首次观察到边界变化的子步比例。可在一帧内先入后出。使用线性插值和有限细分，未做连续碰撞求根。
- measuredImpulses 是已观测时间段内的积分，单位 N·s，含演员和道具，仅供观测当帧或细步宿主使用。**impulses 是 core 自动传递到下一帧的道具反馈**，只在帧末仍浸入时生成。使用末态浮力和按当前湿面积积分的阻力。质量已知时阻力冲量按 Δt·c / (1 + Δt·c / m) 乘反向速度，c 的单位为 kg/s。它可限制单探头阻力把速度瞬间反向。力点近似为探头中心。core 内不用再发事件。脱离 core 时可用 rigidImpulses(output.channels.environment) 产生下一帧的刚体命令。两条路径只能应用一次。演员反馈只观测，不回写关节。
- surfaces 默认给出每块网格的 id、kind、bounds、y、nx、nz、dx、dz、peak（绝对波高、偏移长度或凹陷深度，m）、peakXZ。配置 fields:true 或调用 system.readFields() 可读出与内部状态隔离的数组。索引 j*nx+i 对应世界点 (xMin+i*dx, zMin+j*dz)。每面最多 262144 顶点。cell 为期望最大网格间距 m，建议不大于最小探头半径的一半。超过 512 个运动或稳定性子步会抛错，应细分源轨迹或处理镜头切点。

| 类别 | 参数默认值 | 通道与边界 |
| --- | --- | --- |
| water | depth 0.35 m，density 1000 kg/m³，speed 默认 √(g·depth) m/s，damping 2.8 s⁻¹，drag 0.65 无量纲，coupling 0.7 m/s | height 为相对静水面的有符号波高。排水取静水面与池底球冠差，岸边另乘水平各向裁切比例。波源用体积变化和水平运动驱动，正负脉冲平衡。没有破碎浪、溅射、三维流体或波面反作用求解。 |
| grass | height 0.32 m，reach 0.11 m，response 0.075 s，recovery 0.17 s | bendX、bendZ 是草尖水平位移。草根固定，按最强接触目标解析更新临界阻尼弹簧。没有枝干自碰撞。 |
| soil | pressure 25000 Pa，maxDepth 0.035 m，tolerance 0.008 m，response 0.075 s，recovery 25 s | depression 是向下为正的压痕，渲染时用 y−depression。载荷除以鞋底胶囊投影面积决定饱和压实。恢复时间为 0 时保留形变。没有守恒土方、地面碰撞体回写或承重分配求解。 |

## 本地复现

以下命令使用独立输出目录，会重建同名测试片。要保留个人编辑版本，请改用新的 MAP_DIST。Node 直接运行，CPU 预览另外使用本机已有的 Python、NumPy、OpenCV 和 FFmpeg。运行时模块无需这些工具。

```powershell
$env:MAP_DIST="$HOME/Documents/ZaojingReview/CinePhysics-1213/environment"
$env:TEMP=$env:MAP_DIST
$env:TMP=$env:MAP_DIST
$env:PYTHONDONTWRITEBYTECODE='1'
$env:NODE_DISABLE_COMPILE_CACHE='1'
$env:OMP_NUM_THREADS='1'
$env:OPENBLAS_NUM_THREADS='1'
$env:MKL_NUM_THREADS='1'
$p='MapStudio/physics/environment'
New-Item -ItemType Directory -Force -Path $env:MAP_DIST | Out-Null
node --test --test-concurrency=1 "$p/environment.test.mjs"
node "$p/take.mjs" stage
node "$p/take.mjs" record original
node "$p/take.mjs" preview original bypass 1.12
node "$p/take.mjs" record bypass
node "$p/take.mjs" undo bypass undo
node "$p/take.mjs" record undo
node "$p/verify.mjs"
foreach ($take in @('original','bypass','undo')) { python -B "$p/review.py" $take fixed }
python -B "$p/review.py" original reverse
node "$p/coupling.mjs"
```

最后一项为可选联测，要求 ../rigid、../core 和 MAP_DIST/node_modules/@dimforge/rapier3d-compat 0.21.0。本机审片目录已备好依赖，未修改全局包或仓库包配置。若另建目录，只需复制同一依赖及其许可到该目录。

stage 从空工程建立两人、一球和三块地表。preview 只写新文件，走位 z 单位为米。undo 从 edit-log.json 读取原值，产生第三份工程。可用副本修改 cast 的节拍、停顿、路线和抛出时刻，props 的质量与初速度，system 的探头和地表，再执行 record 副本名。若改球半径，要同步修改对应探头。verify 针对这里提供的默认三份样本。

take.mjs 是独立样片宿主，作者编排的脚步、双骨姿态、手部运动与离手后的自由球逐步采样。每作品帧 6 个短步，短步用 measuredImpulses 更新球的平动，池底简化为 y=0 的支撑面。输出 ndjson 中 impulses 存的是 6 步观测和，不传回主线。没有借用原动捕、既有模型或用户工程。review.py 使用三维关节和网格，投影到 CPU 画面，按波面坡度和压痕变化着色。渲染无 GPU 深度缓冲，不作最终蒙皮与遮挡验收。coupling.mjs 则直接用 core.createTimeline 驱动真实 Rapier 刚体，在 24 fps 只调用一次环境模块，另用 144 Hz 作数值参考，两者各测 8 秒并回退重放。
