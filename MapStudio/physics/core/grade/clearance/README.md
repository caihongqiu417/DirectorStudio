# 复核鞋尖受力与坡面拼缝

[上一轮持续推箱](../sustain/README.md)的 147 帧正向镜头中，F77.875 至 F95 这 138 个物理步原先只在 5 毫米容差下连续合格。本轮在 1 毫米容差下连续合格 718.75 毫秒，约 17.25 个作品帧。该时段鞋面进入箱体 0.089 至 0.916 毫米。F71 小腿仍穿箱 2.853 毫米，前段另有离箱受力。反向换位失败。

**19 厘米只用于这一份试拍。** 脚尖参数与拼缝位置相互影响，改动一厘米网格间距就可能使结果变差。此目录用于保留原方案、实测及定位原因，不提供默认自动替换。

## 力从哪里来

[observe.mjs](observe.mjs) 在既有 Rapier 求解器的每个子步之后读取箱子的接触流形，保存施力骨段、碰撞体序号、接触法向、法向冲量及对应球心。通过同帧 SDK 接触记录检查冲量总量。姿态与道具轨迹来自同一份重算。所有距离以世界米计算，报告换算为毫米。负间隙表示穿入。

- 原 147 帧的 165 个脚掌受力点都在脚尖第六球。F81.125 箱子撞上第 254 号倾斜盒的侧壁，法向约为 [0.005, 0.077, −0.997]。F81.5 脚尖受力球距箱 +0.072 毫米，目标脚尖沿受力方向比实际球心前伸 5.015 毫米。目标球间隙 −4.933 毫米，可见鞋面 −4.919 毫米。只加快跟随会使箱子在拼缝卡住更久。
- [index.mjs](index.mjs) 重用[坡面拟合](../live/index.mjs)，对原有完整范围的同一组可见三角面重新采样。间距上限 0.19 米，原有 14 × 26 盒变为 16 × 30 盒，实际水平间距 0.179375 和 0.185 米。厚度维持 0.08 米。各盒体积之和从 1.2836916 变为 1.2836471 立方米，重叠部分重复计入。地面可见几何与物件位置不动，**碰撞地板已变化**。
- 双脚恢复率从每秒 90 提到 800。再由 [sole.mjs](sole.mjs) 把两只脚尖的末球中心沿脚掌轴向各外移 0.30 毫米，半径不动。按轴向球列各截面取最大半径并分段积分，左右脚并集体积分别增加 0.373、0.364 立方厘米，即 0.07076% 和 0.06596%。碰撞体总质量和力矩预算不改，球心变化会改变局部质心和转动惯量。脚尖球外移后也会略超出实际鞋面。
- 正向演员 GLB 摘要与原片一致。全程保留原动作、支撑窗、箱形、初位、质量、摩擦、力与力矩上限、环境和 192 Hz 刚体设置。没有写入箱轨或附加推力。被保留的上身减速与前倾来自原预览的烘焙轨道，换地面后没有重新设计动作。

## 改一个条件的结果

证据在 `grade/clearance/compare-huWgB6`。下表为 147 帧正向，盒间距为采样上限。原片指未改本轮参数的正向输入。受力步为最长连续的正冲量步数，侧面步为受力时同时出现地板法向 Y 分量绝对值小于 0.5 的步数。脚尖目标峰值只在末球实际受力时，用作品帧间线性插值的脚尖中心与旋转后的箱子计算。这个快速筛选值不能作为全身整面验收值。

| 记录 | 地板 | 双脚恢复率 / 秒 | 外移 mm | 侧面步 | 连续受力步 | 脚尖目标穿入峰值 mm |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| original | 原片 | 90 | 0 | 7 | 182 | 4.933 |
| drive | 原片 | 480 | 0 | 16 | 58 | 22.239 |
| bed | 19 cm | 90 | 0 | 0 | 211 | 3.982 |
| sole | 原片 | 800 | 0.30 | 27 | 58 | 31.286 |
| faster | 19 cm | 800 | 0 | 0 | 210 | 2.736 |
| fitted | 19 cm | 800 | 0.30 | 0 | 210 | 2.396 |
| finer | 18 cm | 800 | 0.30 | 12 | 125 | 12.151 |
| coarser | 20 cm | 800 | 0.30 | 15 | 160 | 6.881 |

## 独立整面复核

按[持续受力核验方法](../../project/sustaincheck/README.md)重放箱体，重建单骨排练网格和原始地面三角面。每秒 24 个作品帧、192 个物理步。联合检查要求各步总法向力至少达到箱重的 10%，每个力点和对应可见骨段在同一端点到箱，且力点距同一骨段表面不超过 5 毫米。两端都要有承重脚、左右腿无交线、鞋不穿地，支撑间隙和滑移各不超过 1 毫米。表中 1 毫米和 5 毫米指该步两端全身可见网格穿箱上限。离箱按受力部位在前后两端均与箱分离计数。

| 输入与工程 | 证据目录 | 全身峰值 mm | 离箱步 | 联合 1 mm 最长 ms | 联合 5 mm 最长 ms |
| --- | --- | ---: | ---: | ---: | ---: |
| 原正向 147 帧 | project/sustainview/audit-1t268dcw | 4.919 | 10 | 0 | 718.75 |
| 未外移 run-wjWUWV 正向 | grade/clearance/audit-hu7xthr9 | 2.853 | 10 | 453.125 | 718.75 |
| 外移 run-8nZMiL 正向 | project/bedcheck/audit-ausx737n | 2.853 | 11 | 718.75 | 718.75 |
| 外移 run-8nZMiL 反向 | project/bedcheck/audit-60djgvad | 114.857 | 183 | 5.208 | 5.208 |
| 另一个节奏 run-QUC4Oo 正向 143 帧 | grade/clearance/audit-ydbjqlf2 | 2.853 | 11 | 593.75 | 593.75 |

- 147 帧正向 F70.25 至 F96.375 连续 210 步受力，共 52.822 N·s。合格段仅指 F77.875 至 F95 的 138 步，合计 31.433 N·s，包含第一步起点 F77.75 共 139 个采样点。合格段内力点至鞋面最大距离 0.785 毫米。全段箱心水平位移 231.637 毫米，关闭演员和箱子的配对后末帧相差 233.154 毫米。未恢复最初强推镜头的 607 毫米箱移。
- F75.875 右鞋仍穿箱 2.375 毫米。右胫 F70.25、F75.375 至 F76.25 以及右鞋 F75.5、F76.625 双端离箱。外移后多了 F76.625 一步。双大腿在 254 个时刻存在交线。可见双鞋最低净空 +0.158 毫米，承重最大离地 0.868 毫米、滑移 0.194 毫米。按实际物理代理球心垂直量至原地面时，另有最大 0.300 毫米的下穿。演员、箱子涉水 89、146 帧，波峰 13.84 毫米，门和布未触发。
- 143 帧同一动作不同重定时的合格区间为 F77.875 至 F92。反向 F129.5 右胫穿箱最深，箱心滑出 1712 毫米，仅 F85.625 一个步长符合。该走位不能使用。两个节奏并非两个不同演员。未运行 Unity，没有把离散采样作为连续无穿插证明。

## 接入与复现

在 `MapStudio/physics` 下调用，使用已有 Node、three 和 Rapier 0.21.0。传入单人贴坡的 `cine/take@1`、演员编号及未改原件摘要。参数分别可省略，省略项保持原值。仅适用于已按世界坐标采样的静态倾斜盒地面和连续脚掌球列。SDK 返回独立试算副本和体积记录，不会判定本次动作是否合格。

~~~js
import {clearance,signature} from './core/grade/clearance/index.mjs'
import {createSession,createTake} from './index.mjs'

const editor = createSession(source)
const result = await clearance(source, {
  id, signature:await signature(source), cell:.19, footRate:800, toeMM:.30
})
const draft = editor.propose(result.project)
const view = createTake(draft.project)
try {
  const frame = view.at(tick)
} finally {
  view.dispose()
}
// 保留原件作对照。仅由用户确认后调用 editor.approve(draft.id) 并另存。
// 预览作废时调用 editor.discard(draft.id)。撤销和重做各自先预览再确认。
~~~

设置 `CINE_CORE` 指向取证根目录中的 core。每次生成使用独立随机目录。前两参数为上轮原件目录和输出目录，随后按恢复率、采样间距、走位列表和脚尖外移毫米数传参。恢复率和间距可传 `-` 保留原值。每组 `.take.json` 可编辑，同名 `.json` 为骨架和箱轨，`.contact.json` 与 `.report.json` 为逐步受力和摘要。

~~~powershell
$core = $env:CINE_CORE
$out = "$core/grade/clearance"
$base = "$core/grade/sustain/run-5Ra6I6"
$short = "$core/grade/sustain/run-0gBjVw"
$tool = 'core/grade/clearance'
New-Item -ItemType Directory -Path $out -Force | Out-Null
$env:TEMP = $env:TMP = $out
$env:UV_THREADPOOL_SIZE = $env:OPENBLAS_NUM_THREADS = $env:OMP_NUM_THREADS = '1'
node --test --test-concurrency=1 "$tool/clearance.test.mjs"
node --v8-pool-size=1 "$tool/run.mjs" $base $out 800 .19 forward,reverse .3
node --v8-pool-size=1 "$tool/run.mjs" $base $out 800 .19 forward
node --v8-pool-size=1 "$tool/run.mjs" $short $out 800 .19 forward .3
node --v8-pool-size=1 "$tool/contrast.mjs" "$base/forward.take.json" $out
~~~

以下命令核验留存证据。重跑时换成新目录。验证器读回工程和逐步冲量，重建候选，并在内存中测试回拖、取消、确认、撤销与重做。最后一个独立核验目录可省略，此时只检查重放。需重新测量可见网格时另运行最后两行，使用 Python 3 和 NumPy。因刚体配置已改变，不能与旧版共用要求物理设置完全一致的 `--baseline`。

~~~powershell
node --v8-pool-size=1 "$tool/verify.mjs" $base "$out/run-8nZMiL" forward "$core/project/bedcheck/audit-ausx737n"
node --v8-pool-size=1 "$tool/verify.mjs" $base "$out/run-8nZMiL" reverse "$core/project/bedcheck/audit-60djgvad"
node --v8-pool-size=1 "$tool/verify.mjs" $short "$out/run-QUC4Oo" forward "$out/audit-ydbjqlf2"
python -B core/project/sustaincheck/sample.py "$out/run-8nZMiL/forward.take.json" $out
python -B core/project/sustaincheck/sample.py "$out/run-8nZMiL/reverse.take.json" $out
~~~
