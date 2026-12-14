# 交接时的肘位与腕弯

[主候选逐帧角度](~/Documents/ZaojingReview/CinePhysics-1213/core/project/armplane/pole-69jf4e8w) · [较小移肘量对照](~/Documents/ZaojingReview/CinePhysics-1213/core/project/armplane/pole-escc10rb) · [主候选复核](~/Documents/ZaojingReview/CinePhysics-1213/core/project/armplane/check-vlhfzpt0) · [正常交接第三版采集](~/Documents/ZaojingReview/CinePhysics-1213/core/project/exchange/host-h1j4nwdn)

读取原版和第三版的实际世界骨架。数字 0、1 分别对应罗盘、青釉杯，两件均为正常交接，各 52 帧、每秒 24 帧。只调整递出手的上臂和前臂，锁定肩点、原腕点和腕世界旋转，保留两段骨长。第三版的道具轨、交接时刻、接收者和手指局部动作均沿用。**下表前两列来自播放器采集，最后一列为独立离线求解。** 交接后的手指或袖口受混合蒙皮影响，需要播放器重新烘焙和检查实面。

## 结果

每格按罗盘、杯的顺序列出。步角取相邻整帧方向的最小转角。腕弯取肘到腕和腕到中指根的夹角。峰值覆盖 F0–51。

|项目|原版|第三版|主候选|
|---|---|---|---|
|F24 腕弯，度|97.71、79.14|97.71、79.14|76.30、64.52|
|腕弯峰值，度|97.71、79.14|97.71、79.14|76.38、65.10|
|F29→30 前臂世界步角，度|43.48、34.39|45.45、35.95|13.54、11.41|
|F29→30 腕相对前臂步角，度|42.06、33.09|44.00、34.65|11.63、8.90|
|上臂世界步角峰值，度|36.16、27.61|35.17、28.27|18.64、11.34|
|前臂世界步角峰值，度|43.48、34.39|45.45、35.95|13.83、19.98|
|腕相对前臂步角峰值，度|42.06、33.09|44.00、34.65|12.33、19.38|
|前臂相对上臂步角峰值，度|79.44、61.67|80.42、63.92|31.61、29.92|
|肘相邻位移峰值，毫米|158.65、121.08|153.84、123.99|70.83、40.18|
|肘位置二阶差分峰值，毫米每帧平方|249.53、131.97|250.89、136.25|66.93、40.15|

- 每帧腕弯均未增加，腕世界步角保持第三版。主候选相对第三版移肘最多 129.79、119.20 毫米，相对原版最多 142.41、119.20 毫米。上臂世界旋转最大改动 28.96、26.55 度，前臂为 27.60、25.31 度。对照将移肘限在较短臂段长度的 40%，两件均不超过 103.84 毫米，F24 腕弯为 78.92、64.73 度。对照的罗盘前臂世界步角峰值为 16.95 度。
- **仍有快速伸肘。** 在手腕、肩点和骨长固定时，肘弯由三边唯一确定。罗盘 F30→31 仍从 36.15 度伸到 4.66 度，杯 F31→32 仍从 36.58 度伸到 8.49 度。F24 的理论最小腕弯为 75.44、64.50 度。继续改善要改握面、走位或肩腕轨。
- 上表各项全片步长和二阶差分峰值均未增大，局部仍有取舍。杯 F31 腕相对前臂步角由 9.82 增至 13.20 度，F33 前臂世界步角增加 5.52 度。罗盘 F32 上臂世界步角增加 3.64 度。需在同机位原速复看 F22–33 和前后整段，再决定使用哪一版。

## 播放器重采

[原生重开两件作品](~/Documents/ZaojingReview/CinePhysics-1213/core/project/swivel/host-fxe6jutl) · [罗盘逐帧复核](~/Documents/ZaojingReview/CinePhysics-1213/core/project/armplane/native-rau8sdp3/0.native.json) · [青釉杯逐帧复核](~/Documents/ZaojingReview/CinePhysics-1213/core/project/armplane/native-rau8sdp3/1.native.json)

已核对主候选和完成双件签收的播放器回读。104 帧的肘位与预测相差不超过 0.000199 毫米，上臂和前臂世界方向相差不超过 0.000030 度，腕弯相差不超过 0.000128 度。递出腕点与第三版相差不到 0.0002 毫米，腕方向变化不到 0.000026 度。肩点、肩带方向、其余三手的姿势记录、道具姿态、持有人和接触标记一致。F30–32 预测肘位差低于 0.000138 毫米，臂旋转差低于 0.000011 度。此处只核对骨架和姿势记录，实面碰撞另由宿主检查。

实采 F24 腕弯为 76.30、64.52 度。下表各步从上一帧到当前帧，移肘量表示与第三版同帧之差。角度单位为度，距离单位为毫米。

|作品帧|腕相对前臂步角|前臂相对上臂步角|肘单帧位移|移肘量|上臂世界轴扭|上臂相对肩带轴扭|前臂世界轴扭|
|---|---:|---:|---:|---:|---:|---:|---:|
|罗盘 F30|11.63|13.40|23.71|121.05|+5.07|+4.90|+9.67|
|罗盘 F31|9.95|31.61|70.83|16.64|−4.66|−4.79|−2.60|
|罗盘 F32|6.25|8.77|14.96|0.00|−0.23|−0.28|−0.05|
|杯 F30|8.90|14.06|26.26|59.24|+3.61|+3.49|+8.14|
|杯 F31|13.20|10.95|10.02|80.44|−0.38|−0.59|+3.32|
|杯 F32|19.38|29.92|40.18|34.40|−2.23|−2.45|−4.36|

**轴向扭转需要单独看。** 与第三版同一帧相比，上臂、前臂的最短摆动之外附加的轴扭都小于 0.000012 度。相邻帧之间的实际拧转发生了变化。罗盘 F30、31 的上臂世界轴扭由 +0.79、−0.82 度变成 +5.07、−4.66 度。两件全片上臂世界轴扭峰值由 5.68、3.85 度降至 5.07、3.61 度，扣掉肩带运动后由 5.38、3.54 度降至 4.90、3.49 度。**前臂世界轴扭峰值由 5.73、4.91 度增至 9.67、8.14 度，均在 F30。** 仍建议保留第三版作为可切回的对照。

## 接入

每个作品提供 `k.pole.json`。字段 `copy` 是第三版输入包的 SHA-256。逐帧 `frames[t]` 只含 `tick`、`radians`，角度相对这一帧的第三版肘位。不可跨帧累加，也不可直接线性插入角度，原骨架的肘面方向本身可能翻转。撤销时移除该层，回到原来的第三版腕轨。

取 Unity 原始世界数值，A、B、C 依次是肩肘腕点。令 `n = normalize(C - A)`，`v = B - A`，`r = v - n * dot(n,v)`。目标肘位为 `B + (cos(a)-1)*r + sin(a)*cross(n,r)`，其中 `a = radians`，叉积顺序与 NumPy 相同。对上臂、前臂分别求从旧方向到新方向的最短弧并左乘到各自世界旋转。只对肘点使用绕轴旋转，整臂一起转会添加不必要的扭转。接右手系 SDK 时反射 X，角度同时取反。

```js
import {armSample} from '../exchange/solver.mjs'
import {swivel} from '../swivel/index.mjs'

// 读取同一帧，应用前先核对 package、receipt 与输入世界骨架摘要。
const arm = armSample(actor, cue.giverHand)
const adjusted = swivel(arm, -plan.frames[tick].radians)
```

实际构建独立副本使用 [rehearse](../swivel/index.mjs)。`k.analysis.json` 包含 Unity 世界米制肘位 `elbowMeters`、上臂和前臂世界四元数 `upperXYZW`、`forearmXYZW`，以及三版逐帧值和峰值。步长数组下标 i 表示 i 到 i+1，二阶差分数组下标 i 的中心帧为 i+1。

## 方法与复核

沿用 [先前的移肘实验](../wrist/README.md)、[已有握持采集](../../../grasp/skin/README.md) 和 [ozz 双骨求解](https://github.com/guillaumeblanc/ozz-animation/blob/master/src/animation/runtime/ik_two_bone_job.cc) 的关节方向约束思路。将肩腕固定后，肘只能沿圆运动。指向中指根的手腕方向投影到圆平面，取其反向得到最小腕弯点。把当帧的可行角限在腕弯不劣于原姿的区间，并施加移肘预算。以整段肘位、转角步长及二阶差分共同优化，直接评价最终动作。窗口由腕弯、角速度和肘位置二阶差分触发，向两端扩展四分之一秒。无唯一肘面、缺指根、缺逆序检验或包摘要不匹配时拒绝求解。

`bridge.mjs` 逐帧交叉比较独立 JS 与 Python 的两份候选，208 帧归一化后肘位误差小于 3×10⁻¹³ 毫米、旋转误差小于 7×10⁻¹⁴ 度。主候选换手反射、平移和倒序回放的姿势误差小于 10⁻⁶ 毫米。把变换后的骨架另行求解时，镜像最大位置差 0.0072 毫米，倒序最大位置差 0.297 毫米，窗口锚在相邻帧的结束端且数值优化有停机容差。此项只验证输入骨架变换。实际换演员或移动交接点仍需重采。

从仓库根运行。依赖沿用项目 Python、NumPy、SciPy、Node 和 three。每次求解与复核各建独立目录，旧证据只读。

```powershell
$p='MapStudio/physics/core/project/armplane'
$r='~/Documents/ZaojingReview/CinePhysics-1213/core/project'
$o="$r/armplane"
[void][System.IO.Directory]::CreateDirectory($o)
$env:TEMP=$env:TMP=$env:MAP_DIST=$o
$env:PYTHONDONTWRITEBYTECODE='1'
$env:OMP_NUM_THREADS=$env:OPENBLAS_NUM_THREADS='1'
$h="$r/exchangehost/host-i402lsz1"
$f="$r/farewell/fit-j356fd8b"
$a="$r/exchange/host-h1j4nwdn"
python -B -X utf8 "$p/test_armplane.py"
python -B -X utf8 "$p/fit.py" $r $h $f $a
python -B -X utf8 "$p/fit.py" $r $h $f $a .4
python -B -X utf8 "$p/check.py" $r $h $f $a "$o/pole-69jf4e8w" "$o/pole-escc10rb"
node --single-threaded "$p/bridge.mjs" $a "$o/pole-69jf4e8w"
node --single-threaded "$p/bridge.mjs" $a "$o/pole-escc10rb"
python -B -X utf8 "$p/native.py" $r $h $f $a "$o/pole-69jf4e8w" "$r/swivel/host-fxe6jutl"
```

`native.py` 需要完成两件采集、倒序检验并生成双件签收记录。它校验原包、第三版、肘角、重开副本和采集文件，数值比较以世界骨架为准。每件 `k.native.json` 的 `data` 存逐帧值，步长在结束帧记入，二阶差分记在中间帧，峰值另见 `peak`。

扭转的正方向沿肩指向肘。先以最短弧把旧骨轴转到新骨轴，再从完整相对旋转中去掉这次摆动，余下的旋转向量在新骨轴上取有符号分量。分三种比较。

- `change.upperTwistDeg` 比较同一帧的第三版与调整版，检查移肘时给上臂额外拧了多少。
- `native.upperWorldTwist` 比较相邻帧的实际上臂世界姿势。
- `native.upperShoulderTwist` 在各帧肩带坐标中比较相邻姿势，排除肩带随身体的转动。这三项都不能直接解释为人体相对自然站姿的绝对扭转。
