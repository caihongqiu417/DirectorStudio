# 刚体、支撑与机械关节

独立 Node ESM，右手系，Y 向上，m、s、kg、rad，四元数 xyzw，世界坐标。用演员关节点驱动有质量的代理，物件和代理在同一 CPU 世界求解。演员姿态由上游提供，输出代理位置给宿主做姿态回解。模块不启动服务、不写用户工程。实测见 [STATUS.md](STATUS.md)。

## 运行

Node ≥22.16，已测 24.13。先用 [SDK 锁文件](../package-lock.json) 安装运行库。旧版独立安装仍支持通过 RIGID_HOME 指定查找路径。视频工具需要 Python 的 NumPy、OpenCV 和 PATH 中的 FFmpeg。以下均在仓库根目录的 PowerShell 执行。

```powershell
$env:RIGID_HOME = "$HOME/Documents/ZaojingReview/CinePhysics-1213/rigid"
$env:PYTHONDONTWRITEBYTECODE = "1"
$env:OPENBLAS_NUM_THREADS = $env:OMP_NUM_THREADS = $env:MKL_NUM_THREADS = "1"
$env:CUDA_VISIBLE_DEVICES = "-1"
npm.cmd ci --prefix MapStudio/physics
Set-Location MapStudio/physics/rigid
node --test --test-concurrency=1 rigid.test.mjs bridge.test.mjs
node demo.mjs
node audit.mjs
python -B review.py wide reverse move before
```

独立复制本目录时只跑 `rigid.test.mjs`。可选的 `bridge.test.mjs` 同时导入邻接的 scene 和 grasp。闭合手指自动触发，分别测命令与目标位姿两种接线。

`demo.mjs` 从无内容的工作台样本构造道具、机械约束、演员动作和握持指令。结果在 `$env:RIGID_HOME/review`，重跑会更新该目录的同名实验文件。原版 counter、cabinet，修改预览 shift、mass、clear，撤销 counterUndo、cabinetUndo，求解参数对照 tuningBefore。每版的 `*.project.json` 可继续编辑，`*.frames.json` 是逐帧缓存，`report.json` 记录碰撞、载荷、峰值、变化事件、求解耗时和全帧 SHA-256。两次撤销均用保存的原始配置重新求解并核对哈希。`audit.mjs` 独立计算盒体分离轴和示意手臂胶囊到盒面的最短距离，结果在 `geometry.json`。

另存一份工程 JSON，可改 `config.bodies` 的质量或位置、`config.joints` 的限位、`actors[].keys` 的 [帧号,x,y,z] 与 `events` 的时刻。运行下例可复算任意副本到 `custom.*`，输入文件保持只读。当前审片器只绘制样例的盒体和双人骨架，求解器还支持球和胶囊。

```powershell
node demo.mjs "$env:RIGID_HOME/review/cabinet.project.json"
python -B review.py custom
```

## 接线

```js
import {createSystem} from './MapStudio/physics/rigid/index.mjs'
const s=createSystem({
  bodies:[
    {id:'floor',mode:'fixed',position:[0,-.05,0],shape:{type:'box',size:[8,.1,8]}},
    {id:'box',mass:1,position:[0,.1,0],shape:{type:'box',size:[.2,.2,.2]}}
  ],
  proxies:[{id:'p',actor:'lead',joint:'RightHand',radius:.05}]
})
const start=s.snapshot()
try {
  for(let tick=0;tick<72;tick++) {
    const height=.25+Math.min(.2,Math.max(0,(tick-10)*.01))
    const events=tick===6?[{type:'rigid.grab',proxy:'p',body:'box'}]:
      tick===40?[{type:'rigid.release',body:'box'}]:[]
    const out=s.step({tick,time:tick/24,dt:1/24,bodies:[],events,
      actors:[{id:'lead',joints:{RightHand:[0,height,0]}}]})
    if (out.events.length) console.log(tick,out.events,out.channels.rigid.supports)
  }
  s.restore(start)
} finally {s.dispose()}
```

模块加载时等待一次 WASM 初始化。之后 `createSystem(config)` 和各实例方法同步。后端替换用 `createSystem({backend: otherFactory, ...config})`，工厂收到余下配置，须自行返回同接口实例。无默认后端时可继续使用替换工厂。默认后端禁止静默降级。

- `tick` 为严格递增整数，一次调用推进 `dt` 秒。须传完整连续帧。跳帧不自动补演。输入只读，命令仅传本帧。先按上一帧结束状态处理命令，再在子步内插到本帧目标。快退先 `restore(snapshot)`，编辑时从最早受影响帧之前的兼容快照重演。快照是同配置、同 Rapier 版本使用的可信 JSON，含整个世界、握持、约束、接触对和上一采样。用完调用 `dispose()`。
- 配置 `bodies[]` 只在创建时建模。每项有唯一非空字符串 id、position、rotation、mode、mass、velocity、angularVelocity、friction、restitution。默认动态 1 kg，mass 为 0 时默认固定。fixed / static 固定，kinematic 逐帧读取 frame.bodies 的世界位姿，dynamic 保持模拟结果，不被上游每帧重置。输出 bodies 是位姿、速度补丁，按 id 合并回宿主数据，保留原材质、锚点和握点。
- 单个 shape 或多个 shapes。box 的 size 是全长，也可传 halfExtents。sphere 用 radius。capsule 沿局部 Y，halfHeight 是两球心距离的一半。子形状 offset 与 rotation 都相对刚体，weight 分摊总质量，默认各 1 份。scene.rigidInputs(sample) 的 shapes 可直接使用。检查返回的 skipped，手动选择要放开的物体并改为 dynamic、设正质量。
- `proxies[]` 用 id、actor、joint、radius 绑定球，附加 end 时采用两关节间胶囊。胶囊长度采用首次追踪的骨段长度或显式 halfHeight。旋转从 actor.rotations[joint] 读入，未提供时球只跟踪平移。每个代理默认质量 1.5 kg，maxForce 300 N、maxTorque 20 N·m、recoveryRate 9 /s。同演员不自撞，不同演员互撞。丢失骨点时代理停用并松手。物理响应位置和原动作偏差在 `channels.rigid.proxies`。
- `joints:[{id:'s',type:'slider',parent:'frame',child:'panel',pivot:[0,1,0],axis:[0,0,1],limits:[0,.4]}]`。两端都是已配置的物体，子物体动态。初始世界 pivot、axis 转成两个局部约束系，初始位姿为零位。slider / prismatic 用 m，hinge / revolute 用 rad，限位须含零，铰链限位在开区间 (−π,π)。默认父子禁碰。驱动可设 stiffness、damping、maxForce，默认滑轨 90 N、铰链 35 N·m。子物体只有一个关节接受手拖。
- 可调 gravity、hz（子步频率下界，默认 120 Hz）、iterations（默认 8）、pgs（默认 1）、contactHz（接触固有频率，默认 300 Hz）、prediction（接触预测距离，默认 0.02 m）。样本用 240 Hz、0.008 m。每帧取 ceil(dt × hz) 个等长子步，最多 240 个。每步一次 CCD 并读取接触，避免内部再分步覆盖短暂冲量。

| frame.events 的 type | 其余字段和行为 |
|---|---|
| rigid.impulse | body、impulse 世界冲量 N·s，可选世界 point，偏心会转动 |
| rigid.drive | joint、target，越界的目标保留在诊断中，电机只驱动到行程内，null 撤去驱动 |
| rigid.grab | body、proxy，按真实代理表面间距检查 reach，默认 0.025 m。自由物体保持相对位姿，受 maxForce 150 N 和 maxTorque 12 N·m 限制，超出 breakDistance 0.12 m 时滑脱。机械物体按握点转角或轴向位移驱动 |
| rigid.release | body、可选 proxy，保留松手时线速度和角速度。交接同帧先 release 再 grab |

抓握识别的接入可选 `grasp.rigidCommands(events, proxyFor)`，或仅给 `frame.channels.grasp.constraints`。后一种取主手的 bodyTarget，限力跟踪自由物体，丢失目标即撤去驱动，误差在 `channels.rigid.grasp`。识别端负责接触意图。机械物体用前一种。两种接法应择一，同物体的命令和已有握持优先。主线若保留完整 channels 又用命令驱动，可设 `graspCommandsOnly:true` 关闭逐帧目标通路。将本帧结果和失败事件传给下帧识别，参见 [bridge.test.mjs](bridge.test.mjs)。

输出 events 含 rigid.contact、rigid.separate、rigid.grabbed、rigid.missed、rigid.released、joint.blocked、joint.clear、joint.limit。channels.rigid.contacts 按物体对合计法向冲量 N·s，normal 由 a 指向 b，firstSubstep 从 1 开始。atEnd 表示末子步表面仍在 0.2 mm 容差内，distance 为符号距离 m，负值相交，单纯冲量事件可能为 null。supports 按重力反方向、末端间距、相对法向速度和正冲量估算竖向承载 normalLoad（N），不含摩擦贡献。joints 提供 value、speed、drift、limit、blocked。blocked 是有相反接触冲量的阻挡物 ID，不等同于静止或到限位。holds.surfaceGap 是驱动手与物件碰撞体之间的间隙。

## 依据与许可

- [Rapier 源码与 Apache-2.0 许可](https://github.com/dimforge/rapier)、[铰链源码](https://github.com/dimforge/rapier/blob/master/src/dynamics/joint/revolute_joint.rs)、[JS 关节](https://rapier.rs/docs/user_guides/javascript/joints/)、[接触](https://rapier.rs/docs/user_guides/javascript/advanced_collision_detection/)、[快照](https://rapier.rs/docs/user_guides/javascript/serialization/)。运行依赖 @dimforge/rapier3d-compat 0.21.0，包内有 LICENSE，未将第三方源码或二进制拷入工程。分发依赖时保留对应许可和声明。
- [Baraff，SIGGRAPH 1994](https://www.cs.cmu.edu/~baraff/papers/sig94.pdf) 供区分非穿透接触和机械约束参考。[Catto，GDC 2006](https://box2d.org/files/ErinCatto_SequentialImpulses_GDC2006.pdf) 供累积冲量和堆叠复核参考。只作技术依据，论文版权归原作者或出版方。
- [David Tart 的审片方法](https://content.animationmentor.com/pdfs/AnimationMentor_TipsTricks_EveryAnimator.pdf#page=45)、[Maya Playblast](https://help.autodesk.com/cloudhelp/2024/ENU/Maya-Animation/files/GUID-1C6EDC8D-DA67-490E-81F1-1205336DEBD9.htm)、[Epic Rewind Debugger](https://dev.epicgames.com/documentation/en-us/unreal-engine/animation-rewind-debugger-in-unreal-engine) 供整段缓存、机位对比和按帧回查参考。项目内参考 Assets/Runtime/PropPhysics.cs 的整帧烘焙语义。视频工具只调用本机 NumPy、OpenCV 和 FFmpeg，不分发这些工具。
