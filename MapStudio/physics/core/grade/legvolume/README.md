# 检查大腿和小腿在箱内所占的空间

建议保留三种预览。若要尽量保持推力时刻，先看单段版。它只调整摆动右腿，F150.375 的右大腿穿入从 20.28 减到 12.89 毫米。双段版和双膝版同时缓和两处接触，代价是收势提前卸力。三版仍有穿入和离箱传力，均未达到自动替换原轨的条件。

## 调整方法

沿用 [上一轮单调推进版](../loadpulse/README.md)。角色为单人排练蒙皮，世界米制，Y 向上。每次从实测的单脚承重段开始，找同一侧大腿与小腿两者中最深的整面穿入点。要求有同侧物理冲量、明确的接近方向和足够行程。默认深度阈值 14 毫米。没有使用场景名称、演员编号、道具名称或写死的作品帧。

- `swing` 调整摆动腿。按受力峰前后的膝点方向提前接触并缓和后续速度。把膝点投回以髋点为球心、大腿骨长为半径的球面。膝、踝、脚尖同量位移，保留胫骨和鞋的方向。
- `transfer` 在一腿承重且另一腿也正穿入并受力时，让摆动腿提前分担负荷。基准峰来自承重腿，推进方向取摆动腿自身。
- `stance` 按 [loadpulse](../loadpulse/curve.mjs) 的支撑链方法固定脚印，按腿长反求膝点及骨盆高度。两者同时启用时，先解支撑侧，再按同步的髋点解另一侧。单独启用时需注意把推箱压力转移到另一条腿的风险。
- 振幅 `gain` 乘以原可见面穿入深度，`bias` 缩放提前接触的一侧，`spread` 是时间尺度，`lead` 是相对于最深时刻的提前秒数，`lateral` 控制沿水平横向的比例。参数来自本片试算。使用原有身体尺寸、代理、驱动、箱体动力学和真实三角网地表，不写入额外冲量或箱轨。

## 入箱体积的定义

`surface.mjs` 读回签名匹配的工程、骨架和逐子步箱轨。按原关节与鞋形生成排练 GLB。`volume.py` 复用独立复核器的局部四元数插值与蒙皮还原，核对 GLB 和箱体摘要。每个时刻分别取左右大腿和小腿的闭合网格，逐块与实际可见箱体求凸交。使用边与半空间的交点及内部顶点构造交集。对四块交集做容斥，扣除膝端和左右腿间重复部分，避免重复计量。鞋、手等仍参与原有整面穿深核验，不纳入这个体积。

仅支持现有单骨、闭合、近凸的四段腿网格。每条边须恰好出现两次。凸包与各段三角面围成的体积差上限为 0.001 立方厘米，本次最大约 0.000149。四版逐段局部顶点、索引摘要完全相同。对衣摆、开口网格和多骨混合权重需另用合适的实体算法。极小的接触数值会受浮点误差影响。这里给出的是几何重叠量，不代表身体的软组织形变。

每个物理时刻的联合体积单位为立方厘米，记作 cm³。将样本值相加除以 192 得到累计值 cm³·秒。某一时刻的总占积下降时，也要看另一条腿是否承受了更多负荷。整面穿入另按 [meshbounds](../meshbounds/README.md) 复核。时间积分、峰值和冲量分别记录，不能相互替代。

## 现场记录

相对于本地 `$core/grade` 的路径。所有工程均可从 `reverse-fixed.take.json` 继续编辑，使用 [bedmesh](../bedmesh/README.md) 后端。均为 24 fps、186 帧、192 Hz 物理，每版审核 F0 至 F185 共 1481 个时刻。第一列为原片，独立原速三栏使用前三件。第四件是另存的压力试验。

| 版本 | 工程 | 独立审核 | legvolume 内的体积文件 |
|---|---|---|---|
| 原片 | loadpulse/run-HZmFKY | loadpulse/review-86uea38b | original.json |
| 单段 | legvolume/run-JYhvN6 | legvolume/review-o21zz2sz | swing.json |
| 双段 | legvolume/run-EGsfPH | legvolume/review-sbl0bq5v | paired.json |
| 双膝 | legvolume/run-wnENQN | legvolume/review-bfp83292 | both.json |

独立核验另以闭合三角面分解四面体、裁切去重。四版依次位于 `legvolumeview/audit-x8ltjn22`、`legvolumeview/audit-7ow2v2fx`、`legvolumeview/audit-30g0lick`、`legvolumeview/audit-edlm5zno`，与凸交法逐步体积最大差小于 0.000005 cm³。前三版原速三栏正反面为 `legvolumeview/film-dqlxq4gc/front.mp4` 与 `reverse.mp4`。同目录 `inside.png` 是 F130、F150.375、F180 的实际占积截面，播放记录为 `watch01/report.json`。

| 指标 | 原片 | 单段 | 双段 | 双膝 |
|---|---:|---:|---:|---:|
| F129.5 右大腿穿入 mm | 14.453 | 14.453 | 14.431 | 13.722 |
| F129.5 右胫穿入 mm | 10.012 | 10.012 | 9.946 | 8.999 |
| F129.5 联合体积 cm³ | 26.745 | 26.745 | 26.609 | 23.093 |
| F130 联合体积峰值 cm³ | 44.427 | 44.427 | 43.447 | 37.909 |
| F123–134 左胫最深 mm | 12.446 | 12.446 | 12.803 | 13.549 |
| F123–134 累计体积 cm³·秒 | 5.171 | 5.171 | 4.793 | 4.674 |
| F123–134 合计冲量 N·s | 80.87 | 80.87 | 81.82 | 80.98 |
| F150.375 右大腿穿入 mm | 20.283 | 12.886 | 13.306 | 11.515 |
| F150.375 右胫净空 mm | −4.635 | 7.329 | 6.871 | 8.864 |
| F150.375 联合体积 cm³ | 35.746 | 11.421 | 12.805 | 9.518 |
| F146–169 全身最深 mm | 20.283 | 14.506 | 15.827 | 15.940 |
| F146–169 联合峰值 cm³ | 36.069 | 13.800 | 16.935 | 17.567 |
| F146–169 累计体积 cm³·秒 | 3.529 | 2.352 | 2.595 | 2.513 |
| F146–169 合计冲量 N·s | 64.56 | 65.91 | 68.43 | 68.22 |
| 全段累计体积 cm³·秒 | 16.174 | 15.345 | 12.114 | 11.494 |
| 全段全身最深 mm | 20.283 | 16.698 | 16.260 | 15.940 |
| 受力部位两端均离箱步数 | 28 | 23 | 34 | 30 |
| 两端均离箱的冲量 N·s | 1.654 | 1.350 | 1.544 | 2.043 |
| 箱心最大水平轨迹差 mm | 0 | 17.797 | 19.342 | 25.408 |
| 箱子末位水平差 mm | 0 | 7.505 | 7.318 | 4.752 |
| 箱子最大旋转差 ° | 0 | 2.10 | 1.41 | 1.82 |
| F174–185 收势累计体积 cm³·秒 | 5.269 | 5.617 | 2.559 | 2.141 |
| 收势合计冲量 N·s | 66.67 | 67.85 | 58.50 | 53.72 |
| 最后一次有效受力 | F184 | F184.125 | F183.5 | F183 |
| F185 全身离箱净空 mm | 4.469 | 3.411 | 8.332 | 9.956 |
| 双大腿有交线的时刻数 | 554 | 554 | 557 | 557 |

- 单段版保住推力，但 F174–185 累计占积增加。双段版 F130 右腿减少约 3.66 cm³，左腿增加约 2.68 cm³，只净减 0.98 cm³。双膝版在 F130 减少更多，收势却提早一帧结束推力，离箱传力也加重。
- F0 至首次受检承重段前，四版冲量均 94.50 N·s，累计占积均 2.164 cm³·秒，最深仍为 F75 右大腿 11.52 毫米。最后两版在 F123–134 内分别只持续到 F133.25、F133.125，原片到 F134 窗尾。有效受力按同一子步合计法向冲量约 0.05 N·s 判定。全片最长连续有效受力仍为 812.5 毫秒，严格联合 1 毫米窗口仍为 307.292 毫秒，严格零穿入时段仍为零。
- 支撑脚印和骨盆水平位置均未变。最低鞋底间隙 0.058 毫米，承重最高离地 0.979 毫米，滑移 0.215 毫米。右摆脚最多水平调整 24.155 毫米，后两版左摆脚还改了 7.130 毫米。膝屈曲变化最多 3.58 度。双膝版骨盆高度变化 1.195 毫米，箱底入地 1.942 毫米，其他三版箱底入地 1.932 毫米。双大腿之外未发现其他腿段配对交线。
- 反例 `run-ixXn0T` 以承重膝后收分散压力，F132 前后转移到左胫，F133.125 联合峰值 71.37 cm³。该记录 `trial2.json` 只用于初筛，未经过整面审核。

## 调用与复算

```js
import {legvolume,signature} from './core/grade/legvolume/index.mjs'
import {createSession} from './index.mjs'

const options={swing:{gain:.95,bias:1.3,spread:.068,lead:.04}}
const preview=await legvolume(take,raw,summary,rows,{
  signature:await signature(take),proof:await signature(raw),
  summary:await signature(summary),rows:await signature(rows),options
})
const session=createSession(take)
if(preview.project){
  const proposal=session.propose(preview.project)
  // 对照审核后由用户决定是否确认。确认用 session.approve(proposal.id)
  // 撤销用 session.approve(session.undo().id)
}
```

在 `MapStudio/physics` 下执行。需要原有 Node 依赖、Python、NumPy 和 SciPy。示例以双膝版为例。删除 `stance` 项为双段版，再删除 `transfer` 项为单段版。每次用新目录及新文件。输入复核的 `rows.json.gz` 为逐步整面数据。

```powershell
$g=Join-Path $core 'grade'
$out=Join-Path $g 'legvolume'
New-Item -ItemType Directory -Force $out | Out-Null
$env:TEMP=$out
$env:TMP=$out
$env:MAP_DIST=$out
$env:UV_THREADPOOL_SIZE='1'
$env:OPENBLAS_NUM_THREADS='1'
$env:OMP_NUM_THREADS='1'
$env:MKL_NUM_THREADS='1'
$env:PYTHONUTF8='1'
$base=Join-Path $g 'loadpulse/run-HZmFKY'
$old=Join-Path $g 'loadpulse/review-86uea38b'
$src='core/grade/legvolume'
$opts='{"swing":{"gain":0.95,"bias":1.3,"spread":0.068,"lead":0.04},"transfer":{"gain":0.35,"bias":1.1,"spread":0.066,"lead":0,"lateral":-0.55},"stance":{"gain":0.22,"bias":0,"spread":0.069,"lead":0.065,"lateral":0.1}}'
node --v8-pool-size=1 --test --test-concurrency=1 "$src/envelope.test.mjs"
python -B "$src/volume_test.py"
$made=node --v8-pool-size=1 "$src/run.mjs" $base $old $out reverse-fixed $opts
if ($LASTEXITCODE -ne 0) { throw '预览没有生成' }
$run=$made[0]
$result=python -B core/grade/meshbounds/inspect_box.py "$run/reverse-fixed.take.json" $out
if ($LASTEXITCODE -ne 0) { throw '整面复核失败' }
$audit=$result[0]
python -B "$src/volume.py" "$base/reverse-fixed.take.json" "$run/source.volume.json" $old
python -B "$src/volume.py" "$run/reverse-fixed.take.json" "$run/trial.volume.json" $audit
node --v8-pool-size=1 "$src/verify.mjs" $base $old $run $audit
$env:LEG_TIMES='129.5,130,150.375,185'
node --v8-pool-size=1 "$src/compare.mjs" reverse-fixed $base $old "$run/source.volume.json" $run $audit "$run/trial.volume.json"
```

`compare.mjs` 支持继续追加工程、审核目录和体积文件三元组。复核前先与原始签名、全部物理配置、各骨段局部点面、箱体几何与时间轴逐项对照。`guard.mjs` 给出处置理由，比较全段、两次受力窗口与收势的峰值及累计量、离箱冲量和提前卸力。仅给出预览，不批准替换。最终四版数字与筛查理由见 `legvolume/final.json`，重开、确认、撤销重做、全子步复算与回拖的临时会话记录为 `run-*.verified.txt`。
