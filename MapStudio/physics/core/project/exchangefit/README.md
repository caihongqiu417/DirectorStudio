# 正常交接的接近与退手

[两份腕部候选](~/Documents/ZaojingReview/CinePhysics-1213/core/project/exchangefit/refine-ro7nft3c) · [原生实测](~/Documents/ZaojingReview/CinePhysics-1213/core/project/exchangefit/native-91h4_l3g/summary.json) · [可编辑排练包](~/Documents/ZaojingReview/CinePhysics-1213/core/project/exchange/build-q0GtyS) · [镜像换手与倒序](~/Documents/ZaojingReview/CinePhysics-1213/core/project/exchangefit/mirror-ae2_82o4)

保留原编排里 F24 的正常换手。两个演员与道具、作品帧率、时长、握点、手腕世界朝向和归属都不改。只将两只参与手的世界位移交给 [两骨求解器](../exchange/solver.mjs)。实际宿主、保存和历史由 [exchange](../exchange/) 管理，本目录工具只读旧采集，不启动引擎。刻意落空的作品不能用此修正。

## 证据

以文档目录中的 `ZaojingReview/CinePhysics-1213/core/project` 为根。正常对照取自 `holdtrack/host-4c36_65q/plain-{0,1}.directorpack`，与 `player/surface-926t7nsc/{0,1}-author.directorpack` 分别字节相同。正反手部状态也相同。两件采用同一对演员，各 24 帧每秒、52 帧。原版新采集为 `exchangehost/host-i402lsz1`，最终重采为 `exchange/host-ul1osfbh`。全片以同一帧的四只手最终蒙皮和可见道具三角面为准。每帧测四组手对物、六组手对手。帧间检验相同顶点直线运动，不能证明实际小数帧重求动作后的曲线。

|原生实测|罗盘|青釉杯|
|---|---|---|
|原片有穿入的整帧、区间|12、17|7、14|
|候选有穿入的整帧、区间及未决|0、0、0|0、0、0|
|十组最近距离，毫米|0.221186|0.228299|
|当前持有人手面最远距离，毫米|1.054653|1.419581|
|F24 递出手、接收手面距物，毫米|0.497、0.444|0.491、0.480|
|F24 两手掌垫距物，毫米|1.530、4.326|1.332、6.850|
|F24 两手最近距离，毫米|13.208|1.820|
|递出、接收腕最大修正，毫米|57.56、24.00|19.83、20.00|
|递出上臂、前臂最大世界补偿角，度|6.53、6.04|3.19、3.22|
|接收上臂、前臂最大世界补偿角，度|8.16、3.92|3.51、3.50|

两件共 1040 组整帧检查、102 个区间各十组。实采手腕与目标最大偏差 0.000292 毫米，手腕世界转角变化小于 0.000032 度，肘位置偏差小于 0.000261 毫米，臂段长度变化小于 0.000235 毫米。另对估算网格交换两人左右手槽位、反射、平移、逆序并复测，距离差不超过 0.000188 毫米，未发现穿入或未决。对两骨求解器用变换后的关节、换侧骨名与位移再求一次，姿势差小于 0.000004 度。没有换骨架重采。

**仍需审片。** 阈值取 1.5 毫米时两件 F25 的递出手都已离物，罗盘 F28 又到 0.821 毫米，杯 F29、30 又到 0.444、0.409 毫米。F17 接收腕单帧位移峰值由 93.36、123.79 毫米变为 97.11、126.75 毫米。递出人 F30 前臂世界角突变从 43.48、34.39 度增至 45.46、35.95 度。接近不等于手指夹紧或传力。无交叉只覆盖四手之间与物件，未检查同手指间、袖口、上身和其它场景几何。

## 方法与失败对照

先看 [HandoverSim](https://arxiv.org/abs/2205.09747)、[交接评测仓库](https://github.com/NVlabs/handover-sim)、[分离轴方法](https://www.geometrictools.com/Documentation/MethodOfSeparatingAxes.pdf) 和 [IPC Toolkit](https://github.com/ipc-sim/ipc-toolkit) 的背景，复用本地 [手物投影](../../handoff/project_contact.py)、[连续扫掠](../sweep/Linear.cs) 和 [十组最近面](../holdmeasure/AllPairs.cs)。不需要外部模型或新依赖。

- `baseline-wcl2yhh9` 存原片交叉。每行从 tick 到下一帧，双数字键按四手槽位 0 至 3、物件 4 编号，值依次为起点穿入、帧间穿入、帧间未决的面配对数。罗盘接收手 F17→18、杯 F16→19 存在仅比较整帧会漏掉的穿物。罗盘 F31 两手相交 997 对。纯物件平移无法改变手手距离。
- `fit-dicpn20q` 对应首版，预测 `check-ts6otyyl`，原生 `exchange/host-f0xlalo6`，复测 `native-awd60dy8`。持有手接近伸直，先在肩腕球面的切平面找近似接近或退出方向，再投影回球面。接收和退手用一组平滑位移曲线，先由临近交叉区间缩小搜索，再逐候选复测每段。首版扫掠通过，罗盘退手肘部偏移 85.92 毫米，相邻修正变化达 89.73 毫米。杯分别为 42.36、49.20 毫米。
- `fit-du6oez6g` 对应固定肩腕距离的退手，预测 `check-2yd44_hw`。两件手腕位移达到 71.51、63.63 毫米，罗盘修正相邻变化 34.46 毫米。仅作对照。
- `refine-ro7nft3c` 保留两份对照，预测 `check-8ql_sx2r`，实采复核 `native-91h4_l3g`。以腕目标在切平面的两维坐标、肘三角形高度为变量，固定随机种子，在不相交的整段曲线中减小腕肘位移及一阶、二阶差分。增量缩放到 98%、102% 再复测。罗盘和杯的递出肘最大偏移为 29.59、14.45 毫米，修正相邻变化为 14.25、9.49 毫米。最后使用真实 IK 导出后的四手和物件独立复查。

## 接入和复现

每作 `k.target.json` 包含原包 SHA-256 的 `copy`，以及逐帧 `frames[tick]` 的 `tick`、`giverDelta`、`receiverDelta`。位移为 Unity 世界 xyz 米制数组。用 [build.mjs](../exchange/build.mjs) 校验原件及原采集，调用 `rehearse` 构建排练副本。关掉修正恢复原时刻的动画，不跨帧累加。换人、走位变化、非正常交接或多件道具须重采重验。

以下从仓库根运行。沿用 Python 3.14、NumPy、SciPy、.NET 10、Node 与项目的 three。每次新建目录。新一轮求解时将两个生成的 fit 目录传给 refine。核对既有原生采样必须使用摘要完全匹配的候选。

```powershell
$p='MapStudio/physics/core/project/exchangefit'
$r='~/Documents/ZaojingReview/CinePhysics-1213/core/project'
$o="$r/exchangefit"
$h="$r/exchangehost/host-i402lsz1"
$a="$r/exchange/host-ul1osfbh"
$f="$o/refine-ro7nft3c"
$env:TEMP=$env:TMP=$env:MAP_DIST=$env:DOTNET_CLI_HOME=$o
$env:PYTHONDONTWRITEBYTECODE='1'
$env:OMP_NUM_THREADS=$env:OPENBLAS_NUM_THREADS='1'
python -B -X utf8 "$p/test_exchange.py" $r $f "$o/native-91h4_l3g" "$o/mirror-ae2_82o4" $a
python -B -X utf8 "$p/baseline.py" $r
python -B -X utf8 "$p/solve.py" $r $h --raw
python -B -X utf8 "$p/solve.py" $r $h
python -B -X utf8 "$p/refine.py" $r $h "$o/fit-dicpn20q" "$o/fit-du6oez6g"
python -B -X utf8 "$p/review.py" $r $h $f
python -B -X utf8 "$p/review.py" $r $h $f $a
python -B -X utf8 "$p/reflect.py" $r $h $f "$o/check-8ql_sx2r"
```
