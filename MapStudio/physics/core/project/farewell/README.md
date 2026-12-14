# 正常交接后，递出手离物

[追加预览](~/Documents/ZaojingReview/CinePhysics-1213/core/project/farewell/fit-j356fd8b) · [预估十组扫掠](~/Documents/ZaojingReview/CinePhysics-1213/core/project/farewell/check-8pak7cvu) · [上轮原生实测](~/Documents/ZaojingReview/CinePhysics-1213/core/project/exchangefit/native-91h4_l3g) · [失败对照](~/Documents/ZaojingReview/CinePhysics-1213/core/project/farewell/check-kwy29cp3/1.scan.json)

接续 [正常交接](../exchangefit/README.md)。保留正常换手、接方、道具和早段持有。按同一帧手部最终蒙皮与实物三角面的最近距离，把 1.5 毫米以内记为靠近。这个阈值用于审片，无法证明夹持力或触觉。F24 为两件作品的作者交接帧。程序从作品读时刻和交接双方，排除刻意落空。只改递出手首次离开后又靠近的短段。

## 播放器实测

[罗盘逐帧对照](~/Documents/ZaojingReview/CinePhysics-1213/core/project/farewell/native-5f2a7l4g/0.comparison.json) · [杯逐帧对照](~/Documents/ZaojingReview/CinePhysics-1213/core/project/farewell/native-5f2a7l4g/1.comparison.json) · [十组复核](~/Documents/ZaojingReview/CinePhysics-1213/core/project/farewell/native-5f2a7l4g/summary.json) · [可编辑副本及实采](~/Documents/ZaojingReview/CinePhysics-1213/core/project/exchange/host-h1j4nwdn)

以 `exchangefit/refine-ro7nft3c` 实采为前，`farewell/fit-j356fd8b` 实采为后。两件各 52 帧，24 帧每秒。每件播放器倒序检查 52 帧。四手相互六组、手对物四组，共 1040 组整帧、1020 组帧间，均未检测到穿入或未决。每作另外检查整段手腕到目标的误差，最大为 0.000258 毫米。改动范围之外各帧记录和几何摘要相同，三个未改手的状态、掌垫及持有人实面距离逐帧不变。

|实测项目|罗盘|青釉杯|
|---|---|---|
|F24 递出与接收手面距物，毫米|0.497、0.444|0.491、0.480|
|F24 对应掌垫距物，毫米|1.530、4.326|1.332、6.850|
|原来靠回的帧，毫米|F28 由 0.820 至 2.109|F29 由 0.444 至 2.099，F30 由 0.409 至 2.100|
|F25–51 递出手面离物整帧最小值，毫米|2.100|1.582|
|持有人手面距物全片最大值，毫米|1.055|1.420|
|改动帧腕弯减小范围，度|0.025 至 0.203|0.107 至 0.425|
|肘部单帧位移峰值，毫米|153.845 至 153.837|123.991 至 123.989|
|F30 前臂世界转角，度|45.457 至 45.455|35.953 至 35.951|
|F30 腕相对前臂转角，度|44.008 至 44.003|34.659 至 34.648|
|肘部位置二阶差分峰值，毫米每帧平方|250.901 至 250.889|135.003 至 136.251|

**仅消除整帧回靠。** 帧间穿入按顶点直线插值检查，另在 F25–36 每隔 1/16 帧抽查递出手面距物，不能替代播放器在小数帧重新解算。罗盘 F30.375 仍靠到 0.721 毫米，上一版 0.782 毫米。F31.5 仍为 0.393 毫米。杯 F30.875 从 0.278 毫米拉开至 0.662 毫米。逐段抽查最小值、三角面索引与基于相对顶点速度的保守下界在 `interpolatedAfter`。未算同手指间、袖口和上身。

**肘部存在取舍。** 表中运动峰值取 F24–36。腕弯用肘至腕和腕至中指根的夹角，F24 原有较大弯折仍保留。肘部最大步长未增加，两件在 F28 的局部步长分别增加 0.541 和 0.683 毫米。杯在 F30 的肘位置二阶差分峰值增加 0.92%。建议同机位原速复看再决定。此项预览不会自动批准为无瑕交接。

## 做法和取舍

1. 校验原包、最后一次正常交接腕轨、原生回读、测量摘要和逐帧网格。用 [已有十组检查](../holdmeasure/AllPairs.cs) 取四手与物件的实面距离，单列掌垫。
2. 从交接后半秒内的靠近区间向前后各延两帧。对递出手与物体的局部三角面计算最近点方向，在每四分之一帧取样，再次计算移动后的最近面。用带约束的最小化同时控制位移、一阶与二阶差分。主动段目标 2.1 毫米，追加位移上限 5 毫米。沿用 [两骨手臂求解器](../exchange/solver.mjs) 的肩腕方向和肘平面，保留手腕世界旋转。每个改动帧的腕弯不能更大，退手窗口内的肘腕位移、相邻变化、上臂与前臂世界转角、腕相对前臂转角峰值不得增加。
3. 按 [连续分离轴检查](../sweep/Linear.cs) 复核递出手对物、递出手对接收手。分别检查追加量的 98%、100%、102%。若遇穿入或无法排除的区间，逐步提前结束追加修正。最后另测全片四只手和道具全部十组。方法沿用 [分离轴方法](https://www.geometrictools.com/Documentation/MethodOfSeparatingAxes.pdf) 以及 [交接测评 HandoverSim](https://arxiv.org/abs/2205.09747) 的分阶段检查思路。
4. 失败版本 `fit-6azdpphv` 的杯子虽然整帧拉开了，F31→32 仍有两手相交 441 对三角面。退手延到 F31 的尝试也触发同一区间。两者均排除。通过的候选 `fit-j356fd8b` 改罗盘 F26–30、杯 F27–30，自 F31 起回到上一版。相对上一版最大新增腕位移分别 1.30、4.95 毫米。

## 调用

仍用 `k.target.json`，其中 `copy` 为原件 SHA-256，`frames` 每帧含 `tick`、`giverDelta`、`receiverDelta`。三维数组为 Unity 世界米，均相对未加修正的原腕位姿。替换上次的轨，重复叠加会让改动翻倍。用 [exchange](../exchange/index.mjs) 的 `rehearse` 构建独立预览。退回上一版用上一份目标重建，或用宿主撤销。只给导演预览，不写原件。

从仓库根运行。依赖沿用项目 Python 3.14、NumPy、SciPy、.NET 10、Node 和 three。原生再采集由宿主执行。以下命令只读已有采集，每次检查新建证据目录。运行新生成的轨须匹配相同计划 SHA-256 的回读，拒绝把旧作品当新实测。

```powershell
$p='MapStudio/physics/core/project/farewell'
$r='~/Documents/ZaojingReview/CinePhysics-1213/core/project'
$o="$r/farewell"
[void][System.IO.Directory]::CreateDirectory($o)
$env:TEMP=$env:TMP=$env:MAP_DIST=$env:DOTNET_CLI_HOME=$o
$env:PYTHONDONTWRITEBYTECODE='1'
$env:OMP_NUM_THREADS=$env:OPENBLAS_NUM_THREADS='1'
$h="$r/exchangehost/host-i402lsz1"
$f="$r/exchangefit/refine-ro7nft3c"
$v="$r/exchangefit/native-91h4_l3g"
$a="$r/exchange/host-ul1osfbh"
$b="$r/exchange/host-h1j4nwdn"
$j="$o/fit-j356fd8b"
python -B -X utf8 "$p/test_farewell.py"
python -B -X utf8 "$p/clearance_fit.py" $r $h $f $a $v
python -B -X utf8 "$p/recheck.py" $r $h $j
python -B -X utf8 "$p/recheck.py" $r $h $j $f $v $a $b
python -B -X utf8 "$p/test_farewell.py" $r $h $f $j "$o/native-5f2a7l4g" $b $a
```
