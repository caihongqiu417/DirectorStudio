# 片场抓握与交接

本目录是独立 Node ESM 组件。接入面为 `index.mjs` 的 `createSystem(config)`，实例提供 `step(frame)`、`snapshot()`、`restore(state)`。世界右手系，Y 向上，米、秒、弧度，四元数 xyzw。约束通过 `channels.grasp` 输出，动力学由刚体后端处理。进展见 [STATUS.md](STATUS.md)。

## 接线

```js
import {createSystem} from './MapStudio/physics/grasp/index.mjs'
const grasp = createSystem({grips:{
  box:[{id:'left-pad',position:[-.05,0,0]},{id:'right-pad',position:[.05,0,0]}]
}})
const before = grasp.snapshot()
for (let tick=0; tick<4; ++tick) {
  const frame={tick,dt:1/24,time:tick/24,
    bodies:[{id:'box',position:[0,1,0],rotation:[0,0,0,1]}],
    actors:[{id:'lead',joints:{RightHand:[-.10,1,0]},
      hands:{right:{palm:[-.05,1,0],closure:.83}}}],
    events:[],channels:{}}
  const {events,channels}=grasp.step(frame)
  console.log(events, channels.grasp.owners)
}
grasp.restore(before)
```

- 每个镜头新建一个实例。tick 从 0 开始，严格递增，dt 为秒。系统只读输入，单独保存每只手的历史、已锁定的握点、计时和重抓状态。快照可经 JSON 序列化，表示帧末，供相同配置复算。切相机不重置。配置的普通数据按 structuredClone 隔离，solve 是调用方提供的同步纯函数。
- 握点优先使用 body.grips，再读 config.grips[bodyId]。两者均未提供时，自动从 scene 的 body.anchors 和 frame.channels.scene.interactions 提取握点。也可显式调用 `sceneGrips(body,interactions)`。只有 grip 或交接引用的接点参与，忽略其他连接点。scene 局部坐标乘一次缩放，法向使用逆缩放。直接传入的 position 已是缩放后的刚体局部米。Unity 读数转换为 [-x,y,z]、[qx,-qy,-qz,qw]。
- 单个握点 `{id,position,normal?,side?,pose?,closedSpan?,maxAperture?,fingers?}`。normal 朝物外。side 是 left 或 right。pose 是握姿标签，例如 pinch 或 wrap，与手上提供的标签匹配。maxAperture 限制拇食指末端的最大距离。fingers 以 thumb、index、middle、ring、little 为键，值为相对刚体的 `{position,normal}`。同一个点只能锁定一只手，多手共持请设置不同握点。
- 演员用 `hands.left/right`。palm 表示世界掌垫点或一个稳定的掌部参考点。提供 `pads[gripId]` 时以实测表面点判接触，palm 用来跟踪相对滑移。rotation 为手腕世界四元数。normal 从手心指向物体。fingers 的每根手指是由根到指尖的世界点数组。radii[digit] 是指垫半径，glove.palm 和 glove[digit] 为该处厚度，露指填 0。已经测到外表面的 pads 不重复扣除手套厚度。无手部字段时可读 joints.LeftHand、LeftForearm、LeftPalm、LeftMiddleProximal、LeftIndexTip 等，右侧同理，旋转可从 actor.rotations 读取。只有腕点时需补充意图或 closure，接触位置仅为代理。
- closure 为 0–1 的闭合量。手中有目标时可额外给 targetBody、targetGrip 和 intent。grab / receive 请求尝试，offer 表示接稳即可给出，release 主动放手，miss 安排落空，ignore 排除这只手。抓取请求仍需满足距离、方向、稳定时长和无遮挡。镜头遮住手不改变持有人。跟踪丢失用 tracked=false，已握住的手暂留状态，期间不发驱动。挡手物要明确给 body.graspBlocker=true 及本地 halfExtents，检查腕或掌到握点线段与旋转盒的交集。不可从屏幕像素判定实物阻挡。

### 默认判据

| 参数 | 默认值 | 用途 |
| --- | ---: | --- |
| capture / breakDistance | 0.012 / 0.045 m | 进入与脱离分别设阈值 |
| dwell / maxSlip | 0.08 s / 0.14 m/s | 近距持续时间和相对物体的掌部速度上限 |
| closing / opening | 0.012 / 0.018 m | 拇食指在观察窗内收拢，或从持有最小间距张开 |
| gestureWindow | 0.35 s | 保留指间距的时窗 |
| trackingGrace / missAfter | 0.12 / 0.42 s | 失跟宽限及尝试超时 |
| settle / maxHands | 0.10 s / 2 | 手指目标渐入及单件物体最大持有手数 |

近距和低滑移之外，需闭合量至少 0.65、手势收拢、明确请求或窄指距随物运动之一。随动要求握点移动速度大于 0.045 m/s 且拇食指间距不超过 closedSpan（默认 0.046 m）。闭合量降至 0.22 或拇食指显著张开可触发放手。短暂擦碰不抓取。上述数值为可调整的排练起点。缺少动作变化和意图时，静止的贴手片段可能一直待确认。

### 输出与替换

- `channels.grasp.owners` 给出主手及 support。每只手最多抓一物。constraints 中 role 为 primary 或 support，bodyTarget 是期望世界位姿，只有主手驱动物体，接手时从实测位姿重新绑定。handTarget 给出掌腕及手指目标。指链用保段长的前后迭代，固定指根，报告到渐入目标的 error 与最终 target。无指链只给目标。该求解未加指关节生理限位。传 `solve(constraint)` 可以替换发往下游的描述。
- contacts 逐手列出握点间距、滑移速度、持续时间和拒绝原因。wrists 给出肘腕到中指根的弯折、相邻帧世界和相对前臂转角，缺数据为 null。diagnostics 包括无效场景握点、代理未映射及空手轨与持有冲突。事件有 grasp.acquire、join、transfer、leave、release、miss，均带 grasp. 前缀。transfer 包含 from。主手留在物上时，支持手离开只报 leave。
- 默认让 rigid 读取 channels.grasp.constraints。机械关节可传 `proxyMap:{A:{right:'a'},B:{left:'b'}}`，此时 bodyTarget 为空，自动追加 rigid.release / rigid.grab 指令。也可在外部用 `rigidCommands(events,proxyFor)` 和刚体的 graspCommandsOnly 模式。两种驱动选一种。下一帧回传刚体拒绝或非命令滑脱事件。不要把上次的手部修正当成下一帧源动作。
- 可选 `freeHandOffsets:[{tick,actorId,side,offset}]` 是世界米制避让轨。只在手空闲时发到 freeHandTargets，供宿主反解肩肘腕。不会回写骨架。若编辑了动作、持有人、道具或缩放，应重算此轨。

## 复现

从仓库根目录运行。主模块只需 Node，本机为 v24.13。复核用现有 Python、NumPy、SciPy、Pillow、微软雅黑及 FFmpeg，集成测试复用相邻的 scene、core 和 rigid。所有文件输出到 MAP_DIST，下列脚本会重写该实验目录内的同名生成文件。修改样本前另存副本。

```powershell
$env:MAP_DIST = "$HOME/Documents/ZaojingReview/CinePhysics-1213/grasp"
New-Item -ItemType Directory -Force -Path $env:MAP_DIST | Out-Null
$env:TEMP = $env:TMP = $env:MAP_DIST
$env:PYTHONDONTWRITEBYTECODE = "1"
$env:OMP_NUM_THREADS = $env:OPENBLAS_NUM_THREADS = $env:MKL_NUM_THREADS = "1"
$env:CUDA_VISIBLE_DEVICES = "-1"
$g = "MapStudio/physics/grasp"
node --test --test-concurrency=1 "$g/test.mjs" MapStudio/physics/rigid/bridge.test.mjs
python -B -X utf8 "$g/readback.py"
node "$g/replay.mjs"
node "$g/integration.mjs"
python -B -X utf8 "$g/clearance.py"
python -B -X utf8 "$g/film.py"
python -B -X utf8 "$g/avoid.py"
node "$g/timeline.mjs"
python -B -X utf8 "$g/compare.py"
node "$g/replay.mjs" "$env:MAP_DIST/avoid.grasp.json"
```

空白样本 empty.grasp.json 追加两段存档读数后为 original.grasp.json。edited 只给给方加整段递出意图，undo 和 redo 分别还原及重做。reach 与 moved 仅接方世界位置不同。centroid 单独比较固定掌心，candidate 读取旧淘汰版。avoid.grasp.json 可逐帧改空手目标。复制一个工程，修改 shots[].edits 的 actor、side、hand 或 offset。start 含首帧，end 不含末帧。最后一条命令可换成副本路径，仅生成 preview.json。该工程是独立的数值回放源，引用实验目录中的逐帧数据，不能直接作为 .director 打开。

readback 读取旧 Player 的四手最终蒙皮，把主导骨权重为掌腕的三角面到握点的最近点作为掌垫代理。各指节由相应区域的顶点质心估算，掌部旋转来自相对首帧的刚性配准。手指质心、掌垫最近点并非骨骼枢轴。识别不读取原片持有人或交接帧。已有姿态受旧交接求解影响，不能据此推算未约束动捕的准确率。clearance 在 F17–32 复核两手最近三角面，考虑面内投影与边对边极小值，并与存档 CGAL 相交对数核对。相交数量不表示深度。

avoid 只为未锁定的手选择分离方向，按位移、速度和加速度平滑，并逐帧复查平移后的手与手、手与道具。离线预演使用完整时间线。compare 显示蒙皮采样点，不带身体、衣袖或臂长约束。手臂反解与重蒙皮后仍须复检。视频用 CPU 编码，未启动客户端或 GPU 捕获。

## 研究参考与许可

- [David Tart 第 45 页](https://content.animationmentor.com/pdfs/AnimationMentor_TipsTricks_EveryAnimator.pdf#page=45)、[Maya Playblast](https://help.autodesk.com/cloudhelp/2024/ENU/Maya-Animation/files/GUID-1C6EDC8D-DA67-490E-81F1-1205336DEBD9.htm)、[Epic Rewind Debugger](https://dev.epicgames.com/documentation/en-us/unreal-engine/animation-rewind-debugger-in-unreal-engine) 供整段回看、逐帧缓存和复查状态参考。各自保留版权。
- [ContactOpt 原论文](https://openaccess.thecvf.com/content/CVPR2021/papers/Grady_ContactOpt_Optimizing_Contact_To_Improve_Grasps_CVPR_2021_paper.pdf) 和 [diffcontact.py](https://github.com/facebookresearch/ContactOpt/blob/main/contactopt/diffcontact.py)（代码 MIT）供接触几何与姿态分离参考。
- [HandoverSim 原论文](https://arxiv.org/abs/2205.09747) 和 [仓库](https://github.com/NVlabs/handover-sim)（代码 BSD-3-Clause）供交接和失败分项检查参考。本模块独立编写，不引入外部代码、数据集或模型。
- [Aristidou 与 Lasenby 的 FABRIK 论文](https://andreasaristidou.com/publications/papers/FABRIK.pdf) 供指链保长迭代参考。论文版权归原作者或出版方。刚体集成使用相邻模块的 Rapier（Apache-2.0），场景集成复用 Three.js（MIT）。未复制依赖。
- 仓内数据由 [PropRecast 复核](../../../Tools/Verification/PropRecast/README.md) 和 [手部选区](../../../Tools/Verification/SurfaceGrip/README.md) 追溯。角色、署名与改编按片库及原工程包条款，杯子按片场记录为 CC0。视频复用本地历史镜头，仅供本地审片，不随本目录源码分发。
