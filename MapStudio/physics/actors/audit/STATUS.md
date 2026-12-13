# 演员关节独立验收

**完成**，2026-12-13。只读验收归档 `actors/final` 的 12 份数据，共 5,266 帧。9 项测试通过。工具和报告已经交付，以下问题留给求解器与审片环节。结果仅适用于本次归档，未评估并行开发中的新解算结果。

## 优先复看

30 fps、作品零基帧。速度取上一帧到当前帧，加速度取当前帧中心二阶差分的模。箭头左为同帧 raw，右为 actors。数值用于定位，不能单独证明动作失真。

|优先复看|原始 → 调整后|
|---|---|
|**back 宽靠背，优先修第 349 帧骨盆连接**|Pelvis 到 LeftThigh 从 142.31 变 152.39 mm，RightThigh 从 137.27 变 125.99 mm，分别拉长 10.08、缩短 11.28 mm。两侧各有 117、121 帧变化超过 1 mm，分布于 82–440。原 10 段四肢骨长检查漏掉这两段。建议检查靠背俯仰绕双髋中点旋转 Pelvis 时是否保留了两侧股骨根的位置关系。pad 同项最大 0.45 mm。|
|moved 换位后双掌解除锁定|右手 70→71 从静止跳到 1.12 m/s（原 0.45），71 帧加速度 3.23 → 35.29 m/s²。左手 72→73 从静止跳到 1.25 m/s（原 0.53），72 帧加速度 7.99 → 37.61 m/s²。两手此时仍贴着凳面，均到 74 帧才离盒超过 3 mm。优先检查锁定结束后贴面滑动的速度。|
|high、original、moved 收尾左膝 515–521|high 第 516 帧 6.64 → 32.86 m/s²，517 帧速度 0.64 → 1.53 m/s。左足开始支撑的 520 帧 5.45 → 21.96 m/s²。|
|high 右肘 72–74|第 73 帧 2.10 → 21.84 m/s²。右掌虽于 71 帧解除锁定，73 帧仍贴有限盒边缘，74 帧才离盒超过 3 mm。左掌 73 帧解除锁定，75 帧离盒超过 3 mm。|
|back 左肘 443–445|第 444 帧 2.59 → 25.80 m/s²，445 帧速度 0.41 → 1.66 m/s。|
|walk 左膝 329–331|第 330 帧 25.52 → 46.94 m/s²，原动捕自身已有快速变化。|
|**pass 160→161 帧移动球，需检查调整后的连续路径**|源轨迹在 160 帧进入胸部探头，下一间隔的 65.97%–77.75% 擦过右肩。调整后两个整帧胸部间隙为 +27.37 和 +26.12 mm，直线插值下 5.05%–95.18% 与胸部探头相交，最小球面间隙 −229.71 mm，74.42%–91.24% 与右肩探头相交。事件表示输入轨迹触发，仍需核对输出运动。|
|back 左肩对靠背|337→338、438→439、439→440、440→441 两端均分离，直线插值时最小间隙依次为 −0.36、−0.33、−0.54、−0.87 mm，均小于 1 mm 告警尺度。|

## 存档与量测

根目录为 `C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/actors`。结果见 [汇总和哈希](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/actors/production/audit/baseline/summary.json)、[测试](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/actors/production/audit/baseline/test.txt) 和同目录下每版的 `<名称>.audit.json`。归档采样元数据来自同名 `.report.json`，原始关节取对应 JSON 的 raw，已包含走位、转向和基线调整。未重新解码原动捕。

|样本与一基源帧|腿长 m|水平髋路径 m|折合腿长|实测|
|---|---:|---:|---:|---|
|high，120 Hz，1–2093 每 4 帧|0.8476|4.2043 → 4.2033|4.960 → 4.959|830 个单足支撑帧。抬跟最高 52.24 mm，跟垫整窗漂移 38.22 mm，贴地时跟、趾滑动均小于 0.01 mm。73 帧右掌中心横向超出座边 12.17 mm，半径 35 mm 的掌垫仍接触圆角距离边界。|
|moved，同上|0.8476|4.2043 → 4.1358|4.960 → 4.879|源走位平移 [0.075,0,−0.035] m，绕 Y 转 0.14 rad。第 452 帧水平偏差最大 76.30 mm。|
|walk，约 120 Hz，1–1697 每 4 帧|0.8032|4.1585 → 4.1567|5.178 → 5.175|原片支撑整窗跟垫漂移 17.35 mm、趾垫 16.75 mm，处理后均小于 0.01 mm。|
|jump，约 60 Hz，1–123 每 2 帧|0.8423|5.0017 → 5.0017|5.938 → 5.938|调整后第 40–52 帧双足均离地超过 40 mm，第 45 帧较低鞋底离地 632.29 mm。|
|avoid、pass，同 walk|0.8032|4.1585 → 4.1670、4.2887|5.178 → 5.188、5.340|固定球最近间隙 −3.32 → +9.88 mm。移动球帧间结果见上表。|

original、low、raised、high、moved、back、undo 同源区间，pad 截至源帧 1041。全部 94,280 个整帧有限盒间隙与存档通道相差至多 3.16 × 10⁻¹² m。original 和 undo 独立报告 SHA-256 一致。所有调整后版本均未触发 1 mm 穿地、5 mm 贴地滑动或 3 mm 支撑悬空筛查。未测蒙皮、手指、实际载荷、遮挡或主观观感，未生成视频。

## 接入

```js
import {readFileSync} from 'node:fs'
import {auditTake} from './MapStudio/physics/actors/audit/index.mjs'
const take=JSON.parse(readFileSync('C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/actors/final/high.json','utf8'))
const report=auditTake(take,{limits:{acceleration:20}})
console.log(report.issues,report.boxes[0].supports)
```

[index.mjs](index.mjs) 同步返回可 JSON 序列化的对象。只读单演员、连续零基时序、世界 XYZ 米制 Y 向上、xyzw 四元数。使用同帧 raw 与 actors[i].joints 的 19 个关节，配置与实际道具按 id 合并。无包依赖、求解器调用或文件操作。范围含首尾。缺少导数样本时返回 null。非法帧率、关节或越界时窗会抛错。

- `motion` 每个关节给出速度和加速度峰值，`delta` 先做向量差再取模，附同帧两版模长。加速度单位 m/s²。膝为 Shin，肘为 Forearm。`bends` 测弯曲角每帧变化，伸直为零，单位 rad。`bones` 覆盖 18 段，记录相对各版首帧的变化和同帧两版长度差、超限区间与帧数。Neck 到 Head 可能跨越省略的颈椎，保留源漂移值，只对同帧改动报警。
- `hip` 取双股骨根中点，在 XZ 平面累加路程、净位移与两版偏差。腿长取 raw 首帧两侧大腿和小腿总长的平均。`windows` 按计划接触变化分段，跨界一步计入后一段。
- `ground.raw/solved` 的 `minima` 分开量 Foot 与 Toes 减垫半径及地面高。`airborne` 取两脚四垫均高于阈值的连续帧。`plants` 复用原计划的同一支撑窗，`drift` 为距窗首的最大水平位移，`slip` 仅看各垫连续贴地段，离地重置，没贴地则为 null。未提供计划时没有支撑窗，仍测地面和腾空。floor 为 null 时 ground 为 null。
- `boxes` 分别在同一实际盒姿态下评估两版的 20 个球或胶囊。局部坐标下二分距离平方的导数求最近点，中心线入盒时负值饱和于负半径，不能当穿透深度。`nearEdge` 取接近至少两条轴向边界的最小间隙。`supports` 独立核对坐、靠、手撑目标，手撑结束后记录首帧间隙、速度、事件与首次超过 contact 的帧。球形关节点与趾端用相对线段检查帧间穿越，仅覆盖固定朝向和半尺寸的盒，跳过数见 `skippedSweepIntervals`。胶囊只测整帧。
- `spheres` 用相对球心轨迹的二次方程解首次进入。每个记录的 tick 表示区间右端，fraction 从前一帧起算，恒定半径时附最小间隙和帧间退出时刻。每物体每帧按最大法向进入速度核对原始事件，保留所有探头结果。若有坐撑可能改变避让前探头，或未提供事件，`compared` 为 false。帧间检查限于直线插值。
- `issues` 按帧排列，提示复核。阈值为本次筛查选择，可覆盖 `options.limits`。以米计，bone、ground、overlap 各 0.001，contact 0.003，slip、target 各 0.005，edge 0.01，air 0.04，hip 0.1。速度向量变化 speed 为 1 m/s，加速度向量变化 acceleration 为 20 m/s²，弯曲角步长差 bend 为 0.2 rad。快速反应也可能越限。通道间隙对照容差为 10⁻⁶ m。

## 复现

在仓库根运行 PowerShell 7，Node 24.13.0 单线程。复跑会新建独立目录。批处理只读已归档的 12 份输入和相应参考报告，校验关节输入未改、JSON 往返、采样数量、脚和髋指标、加速度差、盒间隙、球事件、撤销一致性。直接接入新版本只需上面的 API。

```powershell
$root='C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/actors'
$src='MapStudio/physics/actors/audit'
$env:AUDIT_SOURCE="$root/final"
$env:MAP_DIST="$root/production/audit/repeat-$([guid]::NewGuid().ToString('N'))"
New-Item -ItemType Directory -Path $env:MAP_DIST -ErrorAction Stop | Out-Null
$env:TEMP=$env:TMP=$env:MAP_DIST
$env:PYTHONDONTWRITEBYTECODE='1'
$env:UV_THREADPOOL_SIZE=$env:OMP_NUM_THREADS=$env:OPENBLAS_NUM_THREADS=$env:MKL_NUM_THREADS='1'
$env:NODE_OPTIONS='--v8-pool-size=1'
node --single-threaded --test --test-isolation=none --test-concurrency=1 "$src/audit.test.mjs" | Tee-Object -FilePath "$env:MAP_DIST/test.txt"
if ($LASTEXITCODE) { throw 'Tests failed' }
node --single-threaded "$src/baseline.mjs" $env:AUDIT_SOURCE | Tee-Object -FilePath "$env:MAP_DIST/review.txt"
if ($LASTEXITCODE) { throw 'Baseline failed' }
```

8 项合成测试覆盖静止、短片、无效输入、滑脚、穿地、浮脚、抬跟、膝肘突变、骨长、走位、旋转盒边缘、伪造通道、球体漏报与近失。设置 AUDIT_SOURCE 后第 9 项在内存改 high 第 100 帧右趾 50 mm、第 60 帧右手 30 mm，移除 pass 第 161 帧事件，均定位到注入帧。

## 依据与许可

- [Kovar、Gleicher、Schreiner，Footskate Cleanup for Motion Capture Editing](https://research.cs.wisc.edu/graphics/Papers/Gleicher/Mocap/cleanup.pdf) 区分足跟和前掌支撑。此处按数据可用性使用趾关节代理。论文版权归作者及出版方。
- [David Tart 的审片方法，第 45 页](https://content.animationmentor.com/pdfs/AnimationMentor_TipsTricks_EveryAnimator.pdf#page=45)、[Maya Playblast](https://help.autodesk.com/cloudhelp/2024/ENU/Maya-Animation/files/GUID-1C6EDC8D-DA67-490E-81F1-1205336DEBD9.htm)、[Epic Rewind Debugger](https://dev.epicgames.com/documentation/en-us/unreal-engine/animation-rewind-debugger-in-unreal-engine) 用于约定作品帧率、标帧与回看区间。仅参考方法，材料版权归各作者或厂商。
- [three.js Box3.intersectsSphere](https://github.com/mrdoob/three.js/blob/dev/src/math/Box3.js#L427-L438) 的最近点判据，代码使用 [MIT 许可](https://github.com/mrdoob/three.js/blob/dev/LICENSE)。所有检查独立编写，未引入第三方源码。
- [CMU 数据条款](https://mocap.cs.cmu.edu/) 允许研究与随商业产品使用，禁止直接转售数据及转换版。The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217. BVH 来源与授权沿用[演员模块记录](../README.md)。报告仅保存测量结果与哈希。
