# 作品帧采样

**完成**，2026-12-13。独立入口 [index.mjs](index.mjs)，只依赖本目录的 [parse.mjs](parse.mjs) 和既有 [math.mjs](../math.mjs)。未改共享入口、存档或求解器。采样测试 12/12 通过。另跑共享测试有一项旧存档差异，见下文。

## 接入

```js
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {readAcclaim,readBVH} from './MapStudio/physics/actors/sampling/index.mjs'

const read = path => readFileSync(path, 'utf8')
const home = process.env.ACTOR_HOME
const take = readAcclaim(read(join(home,'14.asf')), read(join(home,'14_31.amc')),
  24000/1001, 120, {startFrame:120, endFrame:600})
const jump = readBVH(read('Assets/StreamingAssets/Fight/Moves/run_leap.bvh'),
  48, .0254/.45, {startTime:.1, endTime:1.5, includeEnd:true})
const {samples, rotations, rootMotion, mapping} = take
const joints = samples[1] // 可直接给演员系统，tick 1 对应源索引 125.005
```

- `readAcclaim(asf, amc, fps=30, hz=120, options={})` 读取 CMU 格式文本。角度用度，根顺序 TX TY TZ RX RY RZ，轴 XYZ，按骨段 DOF 顺序解码，米制换算为 `.0254 / units.length`。AMC 须连续、逐帧完整，保留原文件首帧编号。
- `readBVH(text, fps=30, scale=.0254/.45, options={})` 读取项目单根 BVH 文本，单词骨名可带命名空间，每帧一行。scale 为米/源长度单位，厘米素材传 `.01`，米制素材传 `1`。局部位移通道与 OFFSET 相加，旋转按 CHANNELS 声明顺序连乘。
- `samples[tick]` 是右手 Y 向上的世界坐标表，米，骨名沿用 [motion.mjs](../motion.mjs)。`rotations[tick]` 给同名世界单位四元数 xyzw，相邻帧同半球。`rootMotion[tick]` 给源根的绝对 `{position,rotation}`。场景根下挂 Hips 时，Pelvis 来自 Hips。裁剪保留原始走位和高度。缺失骨点不补造。
- 在源帧间对每个局部旋转做最短弧 SLERP，显式平移通道线性插值，按原始层级和骨段偏移做正向运动学。保留未输出的中间骨对下游关节的影响。固定偏移保持长度，带子骨平移的素材允许长度随原通道变化。无去抖、滤波、贴地或重定向。
- 对所有源帧检查行宽和有限数值，缺帧、重号、骨名或通道重复、层级断链或环、非法比例或裁剪均报错。AMC 错误带文件帧号，BVH 帧序号从 0 开始。BVH 最多 512 个关节，输出按全层级最多 400 万个关节采样，长片可分段读取。

## 时基与端点

`fps` 接受正有限数，`sourceFrames` 是裁剪前总帧数，`stride=hz/fps` 允许小数。BVH 的 `fileHz` 为 Frame Time 的倒数。为兼容项目导出的 0.008333、0.0166666 等近似帧时，默认 `hz` 在相对整数误差不超过 0.021% 且帧时误差不超过末位精度时取整，末尾补零忽略。可传 `{hz:'file'}` 使用原文或 `{hz:60000/1001}` 指定精确时基。AMC 两项均为外部传入的源采样率。返回值含实际 `scale`。

`startFrame`、`endFrame` 用从 0 起的源索引，可含小数。默认闭区间为 [0, sourceFrames−1]。每端也可单独用 `startTime` 或 `endTime` 指定相对源首帧的秒数，同一端只能指定一种。作品从 tick 0 开始，源索引按 `startFrame + tick * stride` 计算。默认仅取区间内整作品帧。若 `includeEnd:true` 且末姿不在作品帧上，额外在下一作品帧取末姿，最后一步的源时间缩短。已对齐的末帧只取一次。单帧区间总有一帧。

`mapping[tick]` 保存作品 `tick`、作品秒数 `time`、源秒数 `sourceTime`、零基源索引 `sourceFrame`、文件编号 `sourceNumber`（BVH 从 0 开始，AMC 按实际首号平移），以及左、右源索引 `from`、`to` 和插值比例 `alpha`。整源帧上左右索引相同，比例为 0。14_31 默认 30 fps 的末帧 tick 523 对应 AMC 2093，补末帧后 tick 524 取 AMC 2094。

## 实测

下表列出默认端点规则下完整动作的作品帧数。

| 素材 | 源帧 / Hz | 24 | 25 | 30 | 48 | 60 | 24000/1001 |
|---|---|---:|---:|---:|---:|---:|---:|
| CMU 14_31 | 2094 / 120 | 419 | 437 | 524 | 838 | 1047 | 419 |
| 82_08 | 1699 / 120 | 340 | 354 | 425 | 680 | 850 | 340 |
| run_leap | 124 / 60 | 50 | 52 | 62 | 99 | 124 | 50 |

- [真实数据测试](real.test.mjs) 另按原采样率复测。独立用欧拉矩阵和相对旋转矩阵的轴角指数计算骨盆至左趾的链。三段全帧最大根位置差 2.90×10⁻¹⁵ m，链上位置差 7.57×10⁻¹⁵ m，旋转矩阵 Frobenius 差 2.58×10⁻¹⁴，四元数模长误差 4.45×10⁻¹⁶。脊柱至胸、胸至颈及左右大腿、小腿、脚至趾、上臂共十条固定段相对各段首帧的最大长度变化 8.89×10⁻¹⁶ m。均为数值对照，未测蒙皮精度。
- 30 fps 共 1011 帧与旧读取器逐坐标全等。按既有回放对 walk 整体上移 45 mm 后，三段均与 `final/{original,walk,jump}.json` 的 raw 全等。腾空第 45 帧无接触，较低鞋底仍高于 0.6 m。项目三个素材目录的 102 个 BVH 在 24000/1001 下均读通，共 8372 帧，此项只查格式和骨名。
- [边界测试](sampling.test.mjs) 覆盖欧拉跨界、上采样、场景根与骨盆分离、错误通道、漏帧、越界和端点。真实 25 fps 裁剪 17.10–17.14 s 与 17.14–17.18 s 曾因大数相减重复或漏掉末帧。改在源坐标上比较最近作品帧后均为两帧。48 fps 从源索引 2089 裁至片尾并补末姿，文件帧号为 2090、2092.5、2094。
- **共享回归差异**。单独运行 [actors.test.mjs](../actors.test.mjs) 配旧 `final` 报告为 6/7，失败位置为第 107 行高凳存档对照。该测试直接用 `high.json` 的 raw，未调用本目录。新旧采样器均与这 524 帧 raw 全等。当前求解器用新输入顺播，对照当前时间线用存档输入跳转 0、54、69、210、349、73、523、346、69，结果全等。当前求解输出与历史 actors 有 20 帧不同，首次第 48 帧，所列跳转首次第 73 帧，最大为第 75 帧左手 40.21 mm。保留原断言和存档，供总验收区分采样与求解。

## 复现

仓库根目录，PowerShell，Node 24.13.0，无新增依赖。日志在 `$out`，分别为 `sampling.txt`、`shared-check.txt`，另有本轮的 `high-diff.json`。复跑可更换日志名。

```powershell
$env:ACTOR_HOME='C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/actors'
$env:ACTOR_REPORTS="$env:ACTOR_HOME/final"
$out="$env:ACTOR_HOME/production/sampling"
New-Item -ItemType Directory -Path $out -Force | Out-Null
$env:TEMP=$env:TMP=$env:MAP_DIST=$out
$env:PYTHONDONTWRITEBYTECODE=$env:NODE_DISABLE_COMPILE_CACHE='1'
$env:UV_THREADPOOL_SIZE=$env:OMP_NUM_THREADS=$env:OPENBLAS_NUM_THREADS='1'
$a='MapStudio/physics/actors'
$flags='--single-threaded','--test','--test-isolation=none','--test-concurrency=1','--test-reporter=spec'
node @flags "$a/sampling/sampling.test.mjs" "$a/sampling/real.test.mjs" | Tee-Object -FilePath "$out/sampling.txt"
node @flags "$a/actors.test.mjs" | Tee-Object -FilePath "$out/shared-check.txt"
```

## 依据和许可

旋转插值依据 [Shoemake 1985](https://www.cs.cmu.edu/~kiranb/animation/p245-shoemake.pdf)。轴基和层级参考 Wisconsin 的 [ASF/AMC](https://research.cs.wisc.edu/graphics/Courses/cs-838-1999/Jeff/ASF-AMC.html) 与 [BVH](https://research.cs.wisc.edu/graphics/Courses/cs-838-1999/Jeff/BVH.html) 说明。论文与文档版权归原作者或出版方。对照 [Three.js 的 BVHLoader](https://github.com/mrdoob/three.js/blob/dev/examples/jsm/loaders/BVHLoader.js) 的通道顺序和局部旋转，项目采用 [MIT](https://github.com/mrdoob/three.js/blob/dev/LICENSE)。本实现独立编写，未引入第三方源码或依赖。

[CMU 换算](https://mocap.cs.cmu.edu/faqs.php) 和 [数据条款](https://mocap.cs.cmu.edu/) 允许研究和产品使用，禁止直接转售动作数据或其转换版本。The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217. 项目内 BVH 仅本地只读测试，未复制分发。来源分别见 [Locomotion](../../../../Assets/StreamingAssets/Locomotion/LICENSE.txt) 和 [Fight](../../../../Assets/StreamingAssets/Fight/来源与许可.md)，其中 InHAC 适用 GPLv3，Quaternius 适用 CC0。
