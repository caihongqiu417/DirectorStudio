# 承重收势时让大腿离开箱沿

在 [legclear](../legclear/README.md) 保留水平路线的预览上，排练演员的右胫末帧已离箱，右大腿却还压入箱体 9.502 毫米。这里尝试保留先前的大部分推力，再提前结束施力。两份预览在片末都让全身离开了箱子。**接触过程仍有穿入，不能作为整段通过的修正。**

## 适用条件与调用

需要由 `bedmesh` 录下的单人贴坡步行、已知承重窗口、对应大腿刚体和 [meshbounds](../meshbounds/README.md) 全段可见几何复核。输入世界米制、Y 向上。只有最后一段单脚承重时大腿连续受力且可见表面入箱才试算。要求连续至少 hold 秒，默认 0.2 秒。收势反向取骨盆首尾水平位移的反向。若不朝离箱方向或无法确定则保留原轨。没有假定角色名、道具名、题材或接触帧号。

```js
import {legmargin,signature} from './core/grade/legmargin/index.mjs'
import {observe} from './core/grade/bedmesh/solve.mjs'

const preview=await legmargin(take,raw,summary,{
  signature:await signature(take),proof:await signature(raw),summary:await signature(summary),
  options:{pullMM:26,exponent:2}
})
if(preview.project){
  const trial=await observe(preview.project,{
    id:raw.id,boxId:raw.boxId,floorId:take.metadata.grade.bedId
  })
  // 对照 trial、原回放和独立整面核验，确认后再另存。
}
```

pullMM 指膝点投影前的最大回收目标，单位为毫米。exponent 是动作进度的指数，越大越晚回收。固定支撑脚跟、脚尖和双脚水平路线，调整膝点，按腿长反解骨盆高度并同量移动摆腿，重算受影响的关节朝向。沿用原有刚体形状、力矩与驱动力上限、质量和初态，箱子随实际受力重新求解。方法仅覆盖片末仍在受压的步行，不能推断后续落脚或保证其他骨架有净空。给出的是脱离接触的表演方案，若要求末帧仍受力则不宜采用。

## 实测结果

工作目录以下的路径相对 `$core/grade`。所有工程均为 `reverse-fixed.take.json`，24 fps 共 186 帧，物理 192 Hz，共 1481 个时刻。原始收势为 F174–185，F177 起右大腿连续穿入并施力，两版都只改变 F177–185。下表的角度与位置变化相对上轮 `legclear/run-vyQBHU`。

| 指标 | 上轮预览 | 回收 32 毫米 | 回收 26 毫米 |
|---|---:|---:|---:|
| F185 右大腿间隙 mm | −9.502 | +5.785 | +4.200 |
| F185 右胫间隙 mm | +4.186 | +20.462 | +19.294 |
| 最后一次有效受力 | F185 | F183.875 | F184 |
| 片末开始全身分离 | 未分离 | F184.25 | F184.5 |
| 收势最深穿入 mm | 14.273 | 11.154 | 12.638 |
| 收势法向冲量 N·s | 78.08 | 62.92 | 67.05 |
| 箱子末位水平偏差 mm | 0 | 8.249 | 5.195 |
| 支撑脚和骨盆水平调整 mm | 0 | 0 | 0 |
| 骨盆最大上移 mm | 0 | 6.622 | 5.703 |
| 右膝最大水平改动 mm | 0 | 30.822 | 24.931 |
| 膝屈曲 / 踝角最大改动 | 0 | 6.12° / 4.32° | 5.16° / 3.50° |
| 双大腿有交线的采样次数 | 578 | 580 | 580 |

建议导演优先复看 26 毫米版，片末仍有 4.2 毫米净空，保留更多推力。两个候选的离箱冲量均为 1.453 N·s，支撑最大间隙 0.979 毫米、最大滑移 0.215 毫米、鞋底最小余量 0.058 毫米，箱地仍穿入 1.932 毫米。全段最深穿箱仍为 F129.5 右胫 26.236 毫米。最长连续受力 812.5 毫秒，严格联合 1 毫米窗口保持 307.29 毫秒，零穿入窗口为零。沿用原有受力、同端可见接触、支撑和腿部自交核验。

| 工程目录 | 完整复核目录 | 参数 |
|---|---|---|
| legclear/run-vyQBHU | legclear/review-q4olo27d | 上轮输入 |
| legmargin/run-HnpRaJ | legmargin/review-isq0r74u | `{"pullMM":32,"exponent":1.35}` |
| legmargin/run-dG4XjT | legmargin/review-yv02l_bk | `{"pullMM":26,"exponent":2}` |

`legmargin/comparison.json` 为共用工具汇总，其中 move 相对更早的 `routebound/run-d5kUlJ` 原动作。两版原动作累计右膝水平峰差为 84.09、79.06 毫米，箱子末位偏差 29.09、25.94 毫米。直接比较上一轮工程请使用下方 verify 命令。复核目录的 `rows.json.gz` 给出每个物理时刻的整面间隙。

## 复现

在 `MapStudio/physics` 工作目录执行，`$core` 指向本地私有验收目录。重算始终写入新目录。两个候选均通过完整子步、重开、撤销重做及回拖复算，测试另查反向换位、无冲量、时间过短和双支撑。

```powershell
$g=Join-Path $core 'grade'
$out=Join-Path $g 'legmargin'
New-Item -ItemType Directory -Force $out | Out-Null
$env:TEMP=$out
$env:TMP=$out
$env:MAP_DIST=$out
$env:PYTHONUTF8='1'
$base=Join-Path $g 'legclear/run-vyQBHU'
$old=Join-Path $g 'legclear/review-q4olo27d'
$src='core/grade/legmargin'
node --v8-pool-size=1 --test --test-concurrency=1 "$src/release.test.mjs"
$created=node --v8-pool-size=1 "$src/run.mjs" $base $old $out reverse-fixed '{"pullMM":26,"exponent":2}'
if ($LASTEXITCODE -ne 0) { throw '未生成预览' }
$run=$created[0]
$measured=python -B core/grade/meshbounds/inspect_box.py "$run/reverse-fixed.take.json" $out
if ($LASTEXITCODE -ne 0) { throw '整面复核未通过' }
$audit=$measured[0]
node --v8-pool-size=1 "$src/verify.mjs" $base $old $run $audit
node --v8-pool-size=1 core/grade/legclear/compare.mjs reverse-fixed "$g/routebound/run-d5kUlJ" "$g/meshbounds/review-3ex80x4x" $base $old $run $audit
```
