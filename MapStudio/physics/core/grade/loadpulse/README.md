# 从受力膝点调整推箱节奏

原作沿用 [legmargin](../legmargin/README.md) 的 26 毫米收势版。右脚承重的中段，F129 动画膝点与实际受力膝端相隔 26.54 毫米，F129.5 右胫的可见表面已进入箱内 26.24 毫米。这里先修正腿的推进速度和受力方向，再从初态重算整个镜头。

**建议将单调版用于对照试拍。** 它保留原有脚印、片长和收势，F129.5 右胫穿入减到 10.01 毫米。中段推力变大，箱子末位偏离原片 28.09 毫米，另有 F150.375 的右大腿穿入 20.28 毫米。三版均未达到全片无穿插，均为独立预览。

## 方法与边界

- 从原作的单脚承重段选择可见胫面已经入箱、有实际冲量、受力膝点水平偏差最大的时刻。原片命中右腿 F129，向前回溯得到首次胫部受力的作品帧 F128。阈值默认 14 毫米，检测依据为整帧求解记录。评价另取全部物理子步。
- 取膝点在受阻前后的水平前进方向。在实测受力开始附近施加一条高斯函数的导数形状的**动作偏移曲线**，先略向前触物，再缓和靠近速度。可附加与前进方向正交的横移分量。幅度来自实际膝点偏差，时间单位秒。只在这次支撑内改动中间姿势。
- `minAdvance` 选项在原膝沿此方向单调推进时生效。先减去应保留的原推进分量，用相邻逆序点合并法求最小二乘单调序列，再加回保留分量，固定两端及踝点，按小腿骨长还原膝高。输入本就后退时跳过。这个约束只覆盖作品帧沿指定方向的膝坐标。
- 从固定踝点和脚尖、调整后膝点及原大腿长度反推骨盆高度，同量升降摆动腿与上身，保留骨盆和双脚的水平路线。重算受影响骨段的世界旋转。每帧要求单人、仅一侧承重，骨盆升降限制在 20 毫米内。摆腿可能接触地面，务必再验。
- 仅改变演员骨架。箱形、质量、初态、刚体驱动、碰撞代理、重力和三角地面全部保留。由 [bedmesh](../bedmesh/README.md) 重算接触，不写入箱位或额外冲量。参数来自本片有限试算，不会对其他演员自动保证更好结果。脚印固定没有约束箱子的终点。

## 全段复核

相对本地 `$core/grade` 的目录。各版都能从 `reverse-fixed.take.json` 修改后再次求解，须使用三角地面后端。全部 186 帧，24 fps，物理 192 Hz。F0 至 F185 共 1481 个可见时刻。采用 [meshbounds](../meshbounds/README.md) 统一实际可见箱面，使用排练演员蒙皮、实际物理子步箱轨和插值骨架。每版另有片首之前的 7 个物理子步。演员 GLB 包含动画，各版摘要单列。

| 版本 | 工程 | 独立审核 |
|---|---|---|
| 收势原作 | legmargin/run-dG4XjT | legmargin/review-yv02l_bk |
| 回弹反例 | loadpulse/run-sEE6Ph | loadpulse/review-nhgmv7v_ |
| 连续缓冲 | loadpulse/run-gyRXFH | loadpulse/review-l597rls3 |
| 单调推进 | loadpulse/run-HZmFKY | loadpulse/review-86uea38b |

表中穿入深度用正数。间隙为正表示分开。中段按原支撑窗 F123 至 F134 统计。有效受力沿用独立审核的法向冲量阈值，约 0.05 N·s 每子步。冲量合计包含小于阈值的接触点，单位 N·s。

| 指标 | 原作 | 回弹 | 连续 | 单调 |
|---|---:|---:|---:|---:|
| F129.5 右胫穿入 mm | 26.236 | 18.064 | 17.167 | 10.012 |
| 中段右胫最深 mm | 26.236 | 19.170 | 17.167 | 12.143 |
| 中段右大腿最深 mm | 22.462 | 20.266 | 17.277 | 16.698 |
| 中段左胫最深 mm | 11.896 | 10.601 | 12.694 | 12.446 |
| 中段左大腿最深 mm | 8.297 | 7.398 | 7.987 | 7.854 |
| 中段有效受力子步数 | 40 | 45，分两段 | 67 | 70 |
| 中段合计冲量 | 55.230 | 54.705 | 80.038 | 80.867 |
| 中段受力部位两端离箱冲量 | 0.029 | 0.062 | 0.170 | 0.362 |
| 中段右膝每帧最小推进 mm | 4.94 | −21.83 | −1.54 | 1.62 |
| 中段右膝驱动最大偏差 mm | 26.54 | 18.55 | 13.92 | 12.18 |
| 右膝最大水平改动 mm | 0 | 27.40 | 21.73 | 22.68 |
| 骨盆最大升降 mm | 0 | 15.32 | 11.80 | 11.92 |
| 膝屈曲最大变化 ° | 0 | 8.07 | 6.38 | 6.44 |
| 踝夹角最大变化 ° | 0 | 3.89 | 3.08 | 3.09 |
| 中段之后至收势前右大腿最深 mm | 20.154 | 20.146 | 20.235 | 20.283 |
| 全片受力部位两端离箱步数 | 30 | 28 | 32 | 28 |
| 全片受力部位两端离箱冲量 | 1.453 | 1.218 | 1.763 | 1.654 |
| 箱心最大水平轨迹差 mm | 0 | 8.178 | 30.173 | 43.550 |
| 箱心水平轨迹均方根差 mm | 0 | 1.478 | 10.771 | 17.796 |
| 箱子最大旋转差 ° | 0 | 0.813 | 2.958 | 3.700 |
| 箱子末位水平偏差 mm | 0 | 2.512 | 15.988 | 28.087 |
| 最后一次有效受力 | F184 | F184 | F184.125 | F184 |
| 收势 F174–185 合计冲量 | 67.045 | 67.298 | 68.576 | 66.668 |
| 末帧全身最小间隙 mm | 4.200 | 4.287 | 4.729 | 4.469 |
| 最低鞋底余量 mm | 0.058 | −0.408 | 0.058 | 0.058 |
| 承重最大滑移 mm | 0.215 | 0.241 | 0.215 | 0.215 |
| 双大腿有交线的采样数 | 580 | 581 | 578 | 554 |

回弹版 F125.125–126.625 提前碰箱，随后失去推力，F128.125–132 再推，且鞋底短暂入地。连续版 F125.375–133.625 无中断。单调版 F125.375 起直到 F136.75 持续有压力，其中 F134 以内 70 个子步。单调版在 F126 提前出现右胫峰值，在 F130.125 转为右大腿峰值。完整轨迹见 `loadpulse/comparison.json` 对应的 `samples` 数量、`peakBox`、`turn`、`end` 和每个工程的 `.steps.json`。左右大腿仍有交线，其他腿部配对未出现交线。受力部位离箱统计按同一代理对应的可见部位，步数减少并不保证离箱冲量下降。

单调版 F129.625 左胫与箱体在该子步开始、结束的最小间隙分别为 6.941、0.414 毫米，代理却已传递 0.362 N·s 冲量。这个子步存在同部位视觉与受力不一致，依据为 `summary.json` 的 `impulses.directSeparations`。两端测量未覆盖子步内任意时刻。

四版承重最高间隙均为 0.979 毫米。原有箱体与地面最深入地 1.932 毫米。全片最长连续有效受力 812.5 毫秒，严格联合 1 毫米时段仍为 307.29 毫秒，无穿入的严格时段均为零。这段严格窗口位于本次修正前的 F99.875–107.125，不能当作中段已经合格。

## 调用

输入世界米、Y 向上。已有整面审核记录时可在 Node 或浏览器中生成独立预览，旧工程保留。服务端示例 `run.mjs` 还会核对实际箱面与原始三角形交线的一致性。应先看独立审核结果与画面，再由用户明确确认后另存。

```js
import {loadpulse,signature} from './core/grade/loadpulse/index.mjs'
import {createSession} from './index.mjs'

const options={gain:.68,bias:1.44,spread:.075,lead:-.012,lateral:-.55,minAdvance:.12}
const result=await loadpulse(take,raw,summary,{
  signature:await signature(take),proof:await signature(raw),summary:await signature(summary),options
})
const session=createSession(take)
if(result.project){
  const preview=session.propose(result.project)
  // 确认时 session.approve(preview.id)
  // 撤销时 session.approve(session.undo().id)
}
```

`gain` 是相对实测水平偏差的幅度，`bias` 缩放提前触物的一侧，`spread` 为曲线时间尺度，`lead` 为中心相对胫部首次受力作品帧的提前秒数，负数表示滞后。`lateral` 是相对幅度的横向系数，正方向为行进方向与世界竖轴构成的水平右侧。`minAdvance` 是每步最低保留的原推进比例，不传则不作单调约束。单调版只改本片 F124–133，原支撑与双脚水平位置均保留。

## 复现

在 `MapStudio/physics` 执行。输出写新目录。修改参数可复现其余两组。回弹版为 `{"gain":0.6,"bias":2,"spread":0.05,"lead":0.041666666666666664}`。连续版为 `{"gain":0.65,"bias":1.44,"spread":0.08,"lead":-0.008}`。

```powershell
$g=Join-Path $core 'grade'
$out=Join-Path $g 'loadpulse'
New-Item -ItemType Directory -Force $out | Out-Null
$env:TEMP=$out
$env:TMP=$out
$env:MAP_DIST=$out
$env:UV_THREADPOOL_SIZE='1'
$env:OPENBLAS_NUM_THREADS='1'
$env:OMP_NUM_THREADS='1'
$env:MKL_NUM_THREADS='1'
$env:PYTHONUTF8='1'
$base=Join-Path $g 'legmargin/run-dG4XjT'
$old=Join-Path $g 'legmargin/review-yv02l_bk'
$src='core/grade/loadpulse'
$opts='{"gain":0.68,"bias":1.44,"spread":0.075,"lead":-0.012,"lateral":-0.55,"minAdvance":0.12}'
node --v8-pool-size=1 --test --test-concurrency=1 "$src/curve.test.mjs"
$made=node --v8-pool-size=1 "$src/run.mjs" $base $old $out reverse-fixed $opts
if ($LASTEXITCODE -ne 0) { throw '预览没有生成' }
$run=$made[0]
$result=python -B core/grade/meshbounds/inspect_box.py "$run/reverse-fixed.take.json" $out
if ($LASTEXITCODE -ne 0) { throw '整面复核失败' }
$audit=$result[0]
python -B core/project/sustaincheck/catalog.py $old $audit
node --v8-pool-size=1 "$src/verify.mjs" $base $old $run $audit
node --v8-pool-size=1 "$src/compare.mjs" reverse-fixed $base $old $run $audit
```

`verify.mjs` 在临时内存会话验证确认、撤销、重做、重开、回拖与整段骨架及物理子步重算，不代表用户已批准。这三份记录保存在 `loadpulse/run-*.replay.txt`。`compare.mjs` 可继续追加工程目录、审核目录对，一次比较三版。
