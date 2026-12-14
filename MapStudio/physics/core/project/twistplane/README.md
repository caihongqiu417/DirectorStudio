# 减小交接时的前臂拧转

[两件逐帧方案](~/Documents/ZaojingReview/CinePhysics-1213/core/project/twistplane/twist-tcwtj5j7) · [腕缝预测表](~/Documents/ZaojingReview/CinePhysics-1213/core/project/twistplane/grid-v1279fw6) · [跨作品验证](~/Documents/ZaojingReview/CinePhysics-1213/core/project/twistplane/cross-l5ez2_n2)

接续 [移肘试拍](../armplane/README.md)。罗盘和青釉杯各 52 帧，每秒 24 帧，沿用作者正常交接。肩、肘和腕的世界目标点不再改变。新层只调整上臂和前臂绕各自骨轴的角度，保存腕世界旋转、手指动作、接收者和道具。第三版指 `exchange/host-h1j4nwdn`，移肘版指 `swivel/host-fxe6jutl`。单独关闭新层可回到移肘版。

## 新版播放器实测

[可重开作品与采集](~/Documents/ZaojingReview/CinePhysics-1213/core/project/swivel/host-gm4mfemp) · [原版、第三版和本轮姿势](~/Documents/ZaojingReview/CinePhysics-1213/core/project/twistplane/native-7lpqohyp) · [给方腕缝实面](~/Documents/ZaojingReview/CinePhysics-1213/core/project/twistplane/wrist-4ivrpmoj)

对 104 帧实际世界姿势和倒序检查记录复核后，前臂轴扭峰值降到 5.667、4.643 度。F24 腕弯为 76.30、64.52 度。与原有移肘版相比，肘折角变化不超过 0.00004 度，腕点变化低于 0.000253 毫米。按两层旋转重算世界目标后，肘位置误差低于 0.000199 毫米，臂旋转误差低于 0.000030 度，施加的轴扭与目标相差低于 0.000012 度。其余三手记录和道具位姿、归属一致。

|作品帧|前臂世界轴扭，度|腕相对前臂步角，度|前臂相对上臂步角，度|肘单帧位移，毫米|
|---|---:|---:|---:|---:|
|罗盘 F30|+5.67|9.83|12.18|23.71|
|罗盘 F31|−0.10|8.60|31.61|70.83|
|罗盘 F32|+1.45|5.46|8.88|14.96|
|杯 F30|+4.64|7.26|13.19|26.26|
|杯 F31|+3.32|13.20|10.95|10.02|
|杯 F32|−3.36|18.99|29.88|40.18|

独立重数罗盘 F14–37、杯 F18–38 的给方腕缝，45 帧每组材质的严格相交计数都与事前估算一致。下表按袖边对手套、手套两部分的顺序列出。与移肘版相比，没有同帧同材质计数增加。与第三版相比，罗盘 F16 仍多 1 对，F31 仍多 6 对。青釉杯清除了新增计数，但已有的几何交叉仍在。

|作品帧|第三版|移肘版|本轮实采|
|---|---|---|---|
|罗盘 F16|61、9|64、5|62、5|
|罗盘 F21|51、26|53、26|49、26|
|罗盘 F31|44、18|49、23|49、19|
|杯 F19|55、15|58、14|55、13|
|杯 F25|55、13|56、9|54、9|

检查口径为同一帧的给方前臂与手部交界，计数相同不能排除交线位置变化。没有推断全部服装、其他部位或连续小数帧都保持分离。F31 和 F32 的快速伸肘仍保留。

## 最小接口

`k.twist.json` 的 `copy` 是移肘版包的 SHA-256，`frames` 中逐帧给出 `tick`、`upperRadians`、`forearmRadians`。Unity 世界 xyz，四元数 xyzw。分别沿肩到肘、肘到腕，用正向叉乘的轴角左乘该帧移肘版的两段世界旋转。设置父节点后，仍单独写前臂世界旋转，最后恢复腕世界旋转。反射 X 到右手系时角度也取反。增量均相对原有移肘轨，逐帧读取，不累加。接入入口见 [swivel](../swivel/index.mjs) 的 `rehearse`。

仅使用原有肘角非零的帧。罗盘改动 7 帧，杯改动 12 帧。前臂角度网格为 −5 至 +5 度，步长 0.5 度。若在限制腕缝交叉的同时，肘相对转角增大，允许在邻近的可编辑帧小幅旋转上臂抵消。两件中仅罗盘 F30 需要这项调整，上臂 −2 度、前臂 −4 度。

## 预测与取舍

固定骨轴方向时，给每帧追加轴角 a，新的帧间有符号轴扭等于原值加上相邻两次 a 的差。这里使用最短弧摆动分离，两次角度相差都远小于 180 度。首尾追加量为零时，改动的有符号和必为零。相邻帧可以抵消原来的反向拧转，绝对扭转总量因此可以下降。实采骨架上的数值预估如下。

|给方|罗盘，移肘版到预测|杯，移肘版到预测|
|---|---|---|
|前臂世界轴扭峰值，度|9.667 到 5.667|8.143 到 4.643|
|前臂世界轴扭绝对值之和，度|69.122 到 66.029|72.195 到 66.195|
|腕相对前臂转角峰值，度|12.327 到 12.327|19.381 到 18.994|
|前臂相对上臂转角峰值，度|31.611 到 31.606|29.922 到 29.879|
|给方腕缝严格相交对总数|1370 到 1356|927 到 912|
|相对第三版逐帧逐材质新增面配对数|15 到 7|4 到 0|

罗盘 F30 前臂轴扭从 +9.667 度降到 +5.667 度。F31 由 −2.598 变为 −0.098，F32 由 −0.046 变为 +1.454 度。杯 F29 从 +0.381 增至 +1.881 度，F30 从 +8.143 降到 +4.643 度。全片腕、肘相对转角峰值未增，局部确有转移。两件的前臂相对上臂步角之和分别多 1.04 和 0.24 度。

**对照。** [先前试验](~/Documents/ZaojingReview/CinePhysics-1213/core/project/twistplane/trial-idvdic83) 只转前臂，尚未限制所有帧位于原有肘角内，不应直接接线。罗盘锁住相交数量时，严格限制全部转角峰值的方案未能改善 F31 腕缝。允许前臂世界转角峰值多 0.221 度后，F31 估计可从 72 对降至 68 对。另一方案允许多 1 度的肘相对转角上限，估算会多 0.254 度。因此引入小幅上臂补偿，并在最后一轮约束所有非零角只落在已有的肘位帧。

## 如何预测腕缝

读取 [armcover](../armcover/README.md) 的 `verify-82aa944b42/review-wlv3r1_9`、两版实际四手和前臂三角面。先复算每一帧的给方腕缝，按两侧材质统计严格穿过另一面内部的配对，90 个姿势与原记录一致。共边、未决、同组内部自交和小数帧不计入。相交面数不代表穿入深度，也不能据此推断镜头里实际能看到多少。

这里没有每个顶点完整的蒙皮权重。设旧、新前臂世界旋转为 R0 和 R1，在同帧腕点固定的条件下，用实际顶点变化拟合 `Δp ≈ (R1 − R0) b`。每个顶点独立求一个局部向量 b，再用额外轴扭后的旋转差预估它的位置。仅用于给方腕缝邻近区。其他部位最大残差超过 10 毫米，上臂和身体不能套用这个单骨近似。腕缝候选面奇偶帧交叉验证残差低于 0.00184 毫米。两件作品由同一演员出演，交换两作的拟合系数后，邻近区残差低于 0.00061 毫米，45 帧预测的逐材质严格相交计数均一致。不同演员、服装或骨架须重新采集。上臂补偿对混合权重的影响需要原生复核。

每个角度是一个候选节点。先排除比移肘版同帧同材质计数增加的节点，再按相邻帧的真实骨架旋转限制轴扭及腕、肘关节转角。动态规划在可行路径中降低残余交叉、角度改动和局部突变，最后用上臂补偿复核各项全片峰值。镜像换手、逆序播放后重新算角度，最大差低于 10⁻⁸ 度。

## 复现

从仓库根运行。复用项目 Python、NumPy 和 SciPy。每次生成新的证据目录，保存的实际包和计划按摘要绑定。以下命令只读已有采集。

```powershell
$p='MapStudio/physics/core/project/twistplane'
$r='~/Documents/ZaojingReview/CinePhysics-1213/core/project'
$o="$r/twistplane"
[void][System.IO.Directory]::CreateDirectory($o)
$env:TEMP=$env:TMP=$env:MAP_DIST=$o
$env:PYTHONDONTWRITEBYTECODE='1'
$env:OMP_NUM_THREADS=$env:OPENBLAS_NUM_THREADS='1'
$h="$r/exchangehost/host-i402lsz1"
$f="$r/farewell/fit-j356fd8b"
$a="$r/exchange/host-h1j4nwdn"
$b="$r/swivel/host-fxe6jutl"
$c="$r/armcover/verify-82aa944b42/review-wlv3r1_9"
$j="$r/armplane/pole-69jf4e8w"
$g="$o/grid-v1279fw6"
$t="$o/twist-tcwtj5j7"
$u="$r/swivel/host-gm4mfemp"
python -B -X utf8 "$p/seam.py" $r $a $b $c
python -B -X utf8 "$p/plan.py" $r $a $b $g
python -B -X utf8 "$p/finalize.py" $r $a $b $j $g
python -B -X utf8 "$p/test_twist.py" $r $a $b $c $t
python -B -X utf8 "$p/native_twist.py" $r $h $f $a $j $b $t $u
python -B -X utf8 "$p/confirm_seam.py" $r $u $t "$o/native-7lpqohyp"
```

重采后 `k.native.json` 沿用 `cine/armplane-check@1`。原件、第三版、本轮签收依次在 `original`、`prior`、`actual`，三组实测在 `data.original`、`data.third`、`data.native`。移肘角表摘要仍在 `candidate`，新增的 `calibration.axis` 和 `calibration.base` 分别为轴扭角表和原移肘包摘要。含两层修正的目标世界姿势在同目录 `k.expected.json`，由 `prediction` 绑定。腕缝结果 `k.wrist.json` 中的 `prior`、`actual`、`estimate`、`measured` 分别为第三版、移肘版、转角估算和本轮实际面配对数。
