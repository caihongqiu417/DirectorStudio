# 承重时按受力偏差调整膝点

建议复看 F174–185 的原版与 `run-vyQBHU`。末帧右胫从穿入 31.500 毫米变为正间隙 4.186 毫米，右大腿仍穿入 9.502 毫米并传力。全段仍有穿插，只导出独立预览，不替换原件。

## 接线

```js
import {legclear,signature} from './core/grade/legclear/index.mjs'
import {observe} from './core/grade/bedmesh/solve.mjs'

const {actor:id,crate:boxId}=source.metadata.port.extras
const options={id,boxId,floorId:source.metadata.grade.bedId}
const {raw}=await observe(source,options)
const proposal=await legclear(source,raw,{
  id,boxId,signature:await signature(source),proof:await signature(raw),gain:2,capMM:60
})
if(proposal.project){
  const replay=await observe(proposal.project,options)
  // 独立检查 replay 和可见网格。确认后再由会话保存另一版。
}
```

输入为已贴坡的单人 `cine/take@1`，世界米制 Y 向上。按每个支撑窗口累计有实际胫骨冲量且驱动偏差至少 4 毫米的作品帧。默认累计足 0.16 秒才处理，短冲击默认保留。按物理膝端减动画膝点的向量，使用提前 0.125 秒、释放 0.25 秒的余弦权重估计方向和峰值。gain 是放大倍率，capMM 限制投影前位移。shortGain 可单独调低短冲击响应，progress 将收尾仍持续承压的改变量部分分摊到前面几帧。

固定支撑脚跟、脚尖，把目标膝点投到以脚踝为心的小腿长度球面。按固定髋部水平坐标、大腿长度反解髋高，等量抬起躯干和摆动腿，重算大腿和胫骨朝向。双支撑、要求下沉或抬高达到 35 毫米时拒绝。没有改变时间、箱形、地形、刚体配置、鞋形或施力额度。重播时从原初态重新求解箱体。方法使用完整原片中的实际偏差，适用于离线预览，未验证实时交互、其他服装或角色。真实骨架需另验。

## 实测

本地验收根目录下 `grade/routebound/run-d5kUlJ` 为原版，复核 `grade/meshbounds/review-3ex80x4x`。下表新目录相对 `grade/legclear`，片名均为 `reverse-fixed.take.json`。汇总 `comparison.json`。每份作品 24 fps 共 186 帧，刚体 192 Hz，含起点 1481 个时刻。对照和三份新版均通过可见整面一致性复查。

| 版本及复核 | F185 胫 / 大腿间隙 mm | 全段最深 mm | 箱末位水平差 mm | 离箱受力步 / 冲量 N·s | 右膝屈曲 / 踝角改变量峰值 |
|---|---:|---:|---:|---:|---:|
| 原版 | −31.500 / −29.672 | 31.500 | 0 | 29 / 1.410 | 0 / 0 |
| run-Noeb3m，review-_5867luk | −6.505 / −14.649 | 26.236 | 17.32 | 29 / 1.410 | 6.97° / 4.32° |
| run-Bmu7ow，review-opri_juu | −0.593 / −11.130 | 21.348 | 91.20 | 37 / 1.770 | 8.76° / 6.00° |
| run-vyQBHU，review-q4olo27d | +4.186 / −9.502 | 26.236 | 20.85 | 30 / 1.453 | 8.10° / 5.78° |

- 推荐对照只改最后一次右脚支撑。F185 胫代理跟随偏差 31.831→0.0018 毫米，最后子步右大腿法向冲量 0.955 N·s。F174–185 整段标量冲量从 105.00 到 78.08 N·s。全段最长受力 812.50 毫秒，严格联合 1 毫米时长保持 307.29 毫秒，位于前段 F99.875–107.125。全身零穿入联合时长仍为零。离箱受力按同一部位在子步两端都已分离计。
- 该版骨盆和双脚水平偏移为零，承重脚骨点不动。骨盆与摆脚最大抬高 12.23 毫米，右膝最大水平改动 59.40 毫米，膝角额外帧间变化峰值 2.08°。鞋底最低余量 0.058 毫米，支撑最大离地 0.979、滑移 0.215 毫米。箱净移 1593.00→1573.81 毫米。大腿交线时刻从 559 增至 578。F129.5 仍穿入 26.236 毫米。兼顾短冲击的第二版虽改善此段，却显著改变箱子路线。
- 原版、第一和第三份预览已作同输入对照，第一及第三份额外验证保存、重开、撤销重做、回拖以及实际重算的所有冲量、箱轨、地面记录。单元测试另查换名换位、弱接触和双脚承重拒绝。

## 复现

在 `MapStudio/physics` 执行，`$core` 指向本地私有验收目录。

```powershell
$base=Join-Path $core 'grade/routebound/run-d5kUlJ'
$out=Join-Path $core 'grade/legclear'
New-Item -ItemType Directory -Force $out | Out-Null
$env:TEMP=$out
$env:TMP=$out
$env:MAP_DIST=$out
$env:PYTHONUTF8='1'
$src='core/grade/legclear'
node --v8-pool-size=1 --test --test-concurrency=1 "$src/legclear.test.mjs"
$created=node --v8-pool-size=1 "$src/run.mjs" $base $out reverse-fixed '{"gain":2,"capMM":60}'
$run=$created[0]
$result=python -B core/grade/meshbounds/inspect_box.py "$run/reverse-fixed.take.json" $out
if ($LASTEXITCODE -ne 0) { throw '受检几何不一致' }
$audit=$result[0]
node --v8-pool-size=1 "$src/verify.mjs" $base $run $audit
node --v8-pool-size=1 "$src/compare.mjs" reverse-fixed $base "$core/grade/meshbounds/review-3ex80x4x" $run $audit
```

第一份参数为 `{"gain":1.5}`，第二份为 `{"gain":1.9,"capMM":60,"progress":0.3,"shortGain":0.38}`。重算始终写入新目录。
