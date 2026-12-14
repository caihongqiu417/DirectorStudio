# 指根折叠与过渡的局部修正

输入来自同一名递出演员的两个镜头。每件 24 帧每秒，52 帧。继承 [双指握持](../fingertarget/README.md) 与 [五指协同](../glovefit/README.md)。所有候选为可移除的局部姿势预览。求解、复核和绘片仅使用既有私有采样，不启动播放器。

## 原生结果

[两件同机位原速正反面](~/Documents/ZaojingReview/CinePhysics-1213/core/project/glovelimit/native-ri0joi9c/preview.mp4) · [杯子 F14](~/Documents/ZaojingReview/CinePhysics-1213/core/project/glovelimit/native-ri0joi9c/1-F14.png) · [原生复核](~/Documents/ZaojingReview/CinePhysics-1213/core/project/glovelimit/native-ri0joi9c/summary.json)

杯 F13、14、15 的同材质相交从上一版 4、6、4 对降为 0。杯 F3–20 的 69 个整帧及四分之一帧采点均未检出同材质折叠，24 个采点比原来减少。两件这段的异指相交均为 0。两件 F0–23 共 186 个采点中，同材质、异指、掌缘、收口四种配对数均无增加。

|原生实采|罗盘|青釉杯|
|---|---|---|
|过渡异指配对数 F1、2、21、22|69、32、32、69 → 53、23、24、53|61、28、28、61 → 53、24、24、56|
|F14 递出手拇指、食指候选面距道具，毫米|2.403257、1.538377|2.295836、1.516906|
|F20 接收手掌垫、最近手面距道具，毫米|78.587561、4.945218|76.516346、5.468711|
|整段四手与物件最小间隙，毫米|0.355902|0.254641|
|实采与估算的最大顶点差，毫米|0.000731|0.000736|

两件是交接落空的动作。接收手面最接近道具的时刻均为 F20。与握持平移原版逐帧比较，四手掌垫以及其余三只手对道具的面距均无变化。F9–14 拇食指候选面距离与原五指实采相同。两件最大相邻增量变化 8.945 度，邻指最大局部增量 26.301 度。整段四手与道具的十组距离、帧间扫掠均无报警。

**仍需人工审片。** 罗盘 F0.25、F2.5、F2.75、F22.75 的异指交线累计值分别增加约 3.60、0.40、0.52、2.28 毫米。配对数改善不能保证交线缩短。罗盘持有段仍有最多 2 对同材质折叠，F14、15 掌缘仍有 8、3 对。两件过渡仍有异指相交，活动段同指收口与皮肤仍有约 353 对。F0 和 F23 均保留原有 148 对异指相交。正反面对照用两次原生实采三角面在 CPU 上绘出，粉圈指示同材质折叠的面片中心。放大图隐藏道具。

## 可复现输入

[手指键与失败对照](~/Documents/ZaojingReview/CinePhysics-1213/core/project/glovelimit/fit-9a3bsi5f) · [几何预测](~/Documents/ZaojingReview/CinePhysics-1213/core/project/glovelimit/check-0f0c1sgx/summary.json) · [播放器导出清单](~/Documents/ZaojingReview/CinePhysics-1213/core/project/glovehost/host-n41szhw0/receipt.json)

作品编号 0 对应罗盘，1 对应青釉杯。`limit.py` 使用 `holdhost/play-uqau3gyg` 的原始姿势、`fingerhost/host-ev_8nu2x` 的双指预览和 `glovehost/host-9gzz8fgl` 的五指预览。先对照上述三组数据里的作品摘要、局部姿势和原生几何，再生成同一协议的 `k.target.json`。计划文件 `k.plan.json` 保存目标与输入摘要、同手相交对照和失败候选。

`audit.py` 不传最后一个目录时检查几何估算。传宿主目录时核对清单、实际顶点与姿态。逐帧报告里的 `native` 用于区分二者。只有原生报告中的 `vertexErrorMm` 和 `localErrorDeg` 是实测误差。逐整帧四手与物件全部十组、51 个运动区间、F0–23 共 93 个同手采点都可在各自 `k.audit.json` 的 `rows` 和 `samples` 复核。`palms.py` 用 `holdmeasure` 的实际四手记录另核掌垫和未改手面。镜像换位采用姿势、网格与增量同步变换。倒序从原始姿势重建预测，撤销时还原原始手部顶点并检查全帧摘要。

## 杯子 F14 为什么折叠

双指原生版 F13、14、15 分别有 2、1、3 对同材质相交。五指原生版为 4、6、4 对。F14 的 6 对都在食指手套根部，主要涉及 3515、3570、3571 和 3897、3939、3940 号三角面。相交线段累计约 3.49 毫米，这个长度不能当作穿透深度。相交面顶点中，食指第一节权重约 50% 至 93%，中指第一节约 7% 至 50%。上次只按不同手指之间的距离选姿势，带动了同一根手指的相邻手套片。

求解器先对照双指和五指的原生网格。发现同材质折叠增加时，根据受影响顶点权重选出可以改的邻指第一节，保持双指原始键。沿局部外展、屈伸和轴转三个方向，依次试验转动较小的组合。合成角限制为 22 度，初选时对同指和邻指相关表面留 0.02 毫米余量。杯子选到 8、16、8 度。检测出的 F13–15 完整应用，向前后各用四帧平滑过渡。罗盘没有检测到同材质折叠增加，维持原有持有段。

过渡段的异指相交另算。原模型绑定姿势已有 80 对，原生持有时有 148 对。上一版每段只给三帧开合时长，邻指最大转动 26.30 度，不能在一帧内挪完。在原局部转动附近分别尝试正负 1.5、3 度，限制相邻增量小于 9 度。逐次检查相邻区间三个四分之一帧采点的五指全部材质。原动作起点、交接与释放段都不延长。

归类时排除共享顶点和重合接缝，分别计异指、掌缘与手指、同一区域不同材质的收口、同一区域同材质折叠。保留 [ContactOpt](https://arxiv.org/abs/2104.07267) 的手物表面约束思路，参考 [IPC](https://ipc-sim.github.io/) 与 [IPC Toolkit](https://github.com/ipc-sim/ipc-toolkit) 对自交和邻接的处理。本地工具用离散姿势候选和三角面复核，没有引入新的物理求解库。这里的角度与余量是本轮搜索设置，未经人体关节极限标定。

## 被排除的变体

- 把杯子持有段选出的中指角度沿原过渡比例直接套到两端，F1 和 F22 各有 76 对异指相交，原来各 61 对。F2 和 F21 同材质折叠从 7 对增至 9 对。记录在计划文件的 `adjustment.forcedRamp`。
- [提前保留双指姿势](~/Documents/ZaojingReview/CinePhysics-1213/core/project/glovelimit/check-3biop2ip/summary.json) 的来源为 `fit-f26_2zia`。杯 F1、2、21、22 降到 33、7、7、33 对，罗盘降到 30、5、5、30 对。两件在 F0.25 和 F22.75 都增加了同材质折叠，杯 F0.5 还增加了掌缘相交。
- [仅用手套筛选](~/Documents/ZaojingReview/CinePhysics-1213/core/project/glovelimit/check-6krh1jmw/summary.json) 的来源为 `fit-lvpa_9kb`。整帧、同指折叠和掌缘都没有增加。全材料复核发现罗盘 F0.25 的异指相交从 117 对变成 119 对，未入选。两项失败实验可分别在求解命令末尾加 `--failed-early-grip` 或 `--failed-glove-only` 复现。复核会写证据后拒绝通过。

## 接入与撤销

沿用 `cine/finger-target@1`。保留作品和几何来源摘要，每次播放前核对 `copy`、`source`、演员、手别、帧号与整组 `before`。原始局部坐标 XYZW。F1–2 和 F21–22 三键，F3–20 九键，其余帧无键。先还原上一帧预览，再求原始表演和持有平移，经 `FingerMap` 查询当前指骨，在同一帧整组写入 `localRotation = normalize(before * delta)`。关掉预览时还原原姿，不得累乘。申请持久化仍需要用户确认。原宿主入口见 [glovehost](../glovehost/README.md)。

本目录脚本适用于已有的采样和同一套蒙皮拓扑。多处折叠、无邻指权重、无法确定局部轴、过渡过短或无可行解时需另行复核。已验证的是手部子网格、道具、同一骨架变换与镜像。无法推断承重、用力、其它骨架及未采样的小数帧姿势。四手与物件使用相邻顶点线性扫掠，同手采用整帧与四分之一帧抽样。后者没有连续无相交保证。

## 复现命令

在仓库根目录运行，使用 Python 3.14、NumPy、SciPy、.NET 10 和已有本地采样与 Casting。绘片另需 Pillow、微软雅黑与 FFmpeg。建议用已有核验目录先运行回归测试。重新测量时每次会创建新目录，后两条命令只对新目录运行一次。重做求解可单独运行 `python -B -X utf8 "$p/limit.py" $r`，输出为新的 `fit-*`。复测既有原生回读须使用摘要相符的手指轨。

```powershell
$p='MapStudio/physics/core/project/glovelimit'
$r='~/Documents/ZaojingReview/CinePhysics-1213/core/project'
$o="$r/glovelimit"
$fit="$o/fit-9a3bsi5f"
$capture="$r/glovehost/host-n41szhw0"
$env:TEMP=$env:TMP=$env:MAP_DIST=$env:DOTNET_CLI_HOME=$o
$env:PYTHONDONTWRITEBYTECODE='1'
$env:OPENBLAS_NUM_THREADS=$env:OMP_NUM_THREADS='1'
python -B -X utf8 "$p/test_limit.py" $fit "$o/native-ri0joi9c"
python -B -X utf8 "$p/audit.py" $r $fit $capture
$new=(Get-ChildItem $o -Directory -Filter 'native-*' | Sort-Object CreationTime -Descending | Select-Object -First 1).FullName
python -B -X utf8 "$p/palms.py" $r $new
python -B -X utf8 "$p/film.py" $r $fit $new $capture
```
