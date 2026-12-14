# 反向缓坡推箱的走位限制试验

导演希望保留演员和箱子的行进路线。这里在已烘入姿势的单人步行上试算，每次从原箱初态和造境三角地面重新解算。工程、受力采样和输出分开，默认仅预览。所有版本仍然存在穿箱和离箱受力，不能自动替换原片。

## 接线

```js
import {routebound,signature} from './core/grade/routebound/index.mjs'
import {observe} from './core/grade/bedmesh/solve.mjs'

const {actor:id,crate:boxId}=take.metadata.port.extras
const {raw}=await observe(take,{id,boxId,floorId:take.metadata.grade.bedId})
const proposal=await routebound(take,raw,{
  id,boxId,signature:await signature(take),proof:await signature(raw),
  shiftMM:0,axis:[1,0,0],clock:{first:3,stretch:2}
})
if(proposal.project){
  const replay=await observe(proposal.project,{id,boxId,floorId:take.metadata.grade.bedId})
  // 对比 replay 和 raw。确认后再由会话提交另一个版本。
}
```

- 输入为世界米制 Y 向上、有原始双脚承重窗口的单人贴坡 `cine/take@1`。不接手部交互、导演手排事件、额外逐帧轨道或二次偏移。需要经过 `bedmesh` 的实际三角形刚体后端。目标箱为单一长方体。本例只用 SDK 离线回放。
- `shiftMM` 是沿水平轴的有符号毫米数，限制在 ±60。沿用 `contactPlan`，给定轴以首次承力时箱子朝向演员的一侧为正，不给轴时取行进垂线。双脚依承重期换步，支撑期间保持原脚印或其新落点。上限约束骨盆，不自动担保膝端。选配 `depthMM` 在第一次受力的对侧支撑期降低骨盆，再随下一次落脚回升，单次不超过 40 毫米。承重脚不动，摆脚下沉受鞋跟、鞋尖地面余量限制，重解两骨及世界朝向。
- `clock` 取箱子与演员每帧实测接触冲量之和。峰值的 70% 以上作为重碰，合并前 3 后 2 帧的相邻窗口，边缘另做 2 帧斜坡。窗口宽度以 24 fps 为基准换算。首段持续时间倍率为 first，其余为 stretch。重采整段严格递增的时钟，不停格、不循环，允许延长。上游已经烘入的上身反应随动作重采，不能作为重新求出的上身受力。本轮时钟参考原受力，未迭代至新接触也落在相同相位。
- 不给 `mannequin` 时全套求解配置不变。只对 `core/project/terrain/geometry.mjs` 的排练人偶，可指定 `{share:.65,knee:true}`，用末端衣物半径和大腿方向增加膝端胶囊。每侧原小腿的总质量、最大驱动力、最大转矩分别按 share 和余量分配，大腿与胫骨共享原有额度。惯性分布、参与接触的体积与受力点发生变化。膝端近似向下超出实际锥面，大腿近髋端未覆盖。不要套用到不同体型或服装。
- `limbs.mjs` 还提供轴向轮廓切球与环形采样。全腿和膝端密铺两种试算都未通过整面算法一致性核验，不能据此宣称几何吻合。箱子初态、形状、质量、摩擦和动作鞋底均未改动，没有强制移动箱子或直接注入冲量。

## 复现

在 `MapStudio/physics` 内执行。PowerShell 变量 `$core` 指向本地私有验收根目录，已有输入不随源码分发。每次运行产生全新 `run-*` 和 `review-*` 目录。每份 run 下有可继续修改的 `reverse-fixed.take.json`、姿态、子步箱轨、地面反馈、受力和摘要。

```powershell
$base = Join-Path $core 'grade/bedmesh/run-ByBZC0'
$out = Join-Path $core 'grade/routebound'
$src = 'core/grade/routebound'
New-Item -ItemType Directory -Force $out | Out-Null
$env:TEMP=$out
$env:TMP=$out
$env:MAP_DIST=$out
$env:OMP_NUM_THREADS='1'
$env:OPENBLAS_NUM_THREADS='1'
$env:PYTHONUTF8='1'
node --v8-pool-size=1 --test --test-concurrency=1 "$src/routebound.test.mjs"
$created=node --v8-pool-size=1 "$src/run.mjs" $base $out reverse-fixed 0 3 2 .7 3 2 2 .65 knee
$run=$created[0]
$result=python -B core/project/bedcheck/run.py "$run/reverse-fixed.take.json" $out
if ($LASTEXITCODE -ne 0) { throw '几何核验未通过' }
$audit=$result[0]
node --v8-pool-size=1 "$src/verify.mjs" $base $run $audit
python -B core/project/sustaincheck/catalog.py $audit
node --v8-pool-size=1 "$src/report.mjs" $base reverse-fixed $run $audit
```

`verify.mjs` 在独立会话中模拟确认、撤销和重做，校验重开后的所有受力记录、箱轨、地面记录、骨长和时间线回拖。该测试没有替用户批准任何镜头。 `report.mjs` 可继续追加多对版本和复核目录，分别用相同行进相位与相同时刻量路线误差。若另换箱子、走位、地形或三角面模式，需要重新求出原始碰撞，重新签名和审查。

## 反向镜头的复验结果

相同 24 fps 作品与 192 Hz 刚体，原地形三角面启用内部边修复。原版和旧横移各核对 1169 个时刻，两个延长版各核对 1481 个。原版的 4 段重碰窗口由输入算出，为 F66–71、95–100、110–115、121–130。延长版总计多 39 帧，即 1.625 秒。

| 版本 | 实际受力期骨盆横移峰值 mm | 箱净移 / 末位差 mm | 全身最深入箱 mm | 对应部位离箱受力 / 总步 | 离箱冲量占比 | 连续受力 / 严格 1 mm 时长 ms |
|---|---:|---:|---:|---:|---:|---:|
| 原版 147 | 0 | 1623.61 / 0 | 38.177 右大腿 F69.375 | 78 / 232 | 26.3% | 338.54 / 182.29 |
| 旧横移 147 | 205.4 | 437.67 / 1187.34 | 3.539 右胫 F71 | 5 / 215 | 0.8% | 1015.63 / 770.83 |
| 只改节奏 186 | 0 | 1588.58 / 201.88 | 13.956 右大腿 F184 | 510 / 724 | 68.3% | 687.50 / 255.21 |
| 改节奏加膝端 186 | 0 | 1611.78 / 173.62 | 9.236 右大腿 F150.25 | 504 / 806 | 51.5% | 812.50 / 229.17 |

- 横移按同一源动作相位比较，受力指作品帧有演员与箱子的非零冲量。旧横移首次推箱时已移约 195 毫米，全程最大 295 毫米。两个新版本骨盆和双脚相位对齐后水平偏差为零，左膝、右膝在受力时最大横差为 3.84、0.41 毫米。最大腿段长度变化小于 0.00001 毫米。箱心按同相位的水平峰差为 201.88、189.05 毫米，按相同播放时间对齐的峰差达 812.49、807.57 毫米，动作变慢会改变戏点。
- 对应部位离箱按部位与子步组合计数，同一代理在子步前后均有正间隙仍产生冲量。若放宽为同侧腿，四版还有 8、3、301、442 次。连续受力要求每步总法向冲量达到 0.1 倍箱重乘步长。严格时长还要求所有施力点同端对应面到箱且力点距该面不超过 5 毫米，两端有承重并满足鞋无穿地、支撑间隙和滑移不超过 1 毫米、腿无交线、全身穿箱不超过表中限值。四版改为零穿箱限制后连续通过均为零。
- 两个延长版鞋地最小正间隙 0.121 毫米，支撑最大离地 0.979、最大滑移 0.166 毫米。双大腿造型交线原版 404 个时刻，延长版各 559 个时刻，无异侧大小腿、双鞋交线。箱地仍分别入地 1.992 和 2.199 毫米。关掉演员与箱子的接触配对后，同一时长箱体仍在坡上漂移 21.23 毫米。
- 减慢脚步可减小峰值，但增加了膝端离箱受力。原版同部位离箱时的冲量总和 35.95 N·s，新版 152.15、122.74 N·s。加膝端后的最长受力变长，严格时长反而短 26.04 毫秒。两份新版均只宜做对照。下一步应在真实膝端斜面接近箱顶时修正腿链与接触面，避免把已离开的膝部当成仍在推箱。

## 证据索引

相对 `$core/grade`，统一片名为 `reverse-fixed`。汇总 `routebound/comparison.json`，详细依据为各复核目录的 `summary.json`、`strict.json`、`sustain.json`、`bed.json` 和压缩的逐步记录。

| 对照 | 工程目录 | 完整复核目录 | run.mjs 片名之后的参数 |
|---|---|---|---|
| 原版 | bedmesh/run-ByBZC0 | deflect/review-mzwsoram | 原始输入 |
| 旧横移 | deflect/run-ql1jwA | deflect/review-9qz9qpap | 既有对照 |
| 改节奏 | routebound/run-nHk3zF | routebound/review-h_s4dk3r | `0 3 2` |
| 加膝端 | routebound/run-yRCDDp | routebound/review-oba0m7ds | `0 3 2 .7 3 2 2 .65 knee` |

另外三份仅有工程与地面证据，`bedcheck/run.py` 在两种面级算法一致性检查报错，未生成有效整面报告。参数、原始输出和复算命令保留，均排除。下表路径相对 `$out`。

| 试验 | 工程 / 未完成复核 | 片名之后的参数 |
|---|---|---|
| 全腿轮廓切球 | run-seh0H9 / review-rsme7adv | `0 3 2 .7 3 2 2 .5 .03` |
| 膝端轮廓切球 | run-d5kUlJ / review-2o2slm8y | `0 3 2 .7 3 2 2 .65 joint` |
| 横移 −35 毫米、下沉 25 毫米 | run-syfnQC / review-9p7v9lrs | `-35 3 2 .7 3 2 2 .65 knee 25` |
