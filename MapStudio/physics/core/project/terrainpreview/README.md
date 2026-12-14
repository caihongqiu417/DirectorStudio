# 侧移是否既能避开箱子又能保留表演

把 [侧移试算](../../grade/sidestep/README.md)、[演员与箱子的三角面检查](../boxcheck/README.md) 和 [帧间扫掠](../sweep/README.md) 接起来。系统先读原工程与工作台确认记录，检查重放、走位和整片物理结果，再用整面计算避免顶点漏判。未通过的版本保留为预览，不生成导演工程。

## 结论

同一段 124 帧的山道走位，作品每秒 24 帧，物理每秒 192 步。原版在 F69 至 F84 穿箱，箱心水平移动 607.392 毫米。改为向世界 X 方向侧移 80 毫米后仍有 F69 穿入，箱心水平移动 35.825 毫米。仅这两版取自 Unity 播放器。其余版本用相同蒙皮和关键帧在 CPU 重建，80 毫米对照与播放器实采的演员、箱子顶点最大误差分别为 0.002378、0.001051 毫米。

| 侧移毫米 | 整帧最近间隙毫米，负值表示穿入 | 线性扫掠相交的区间起帧 |
|---|---|---|
| 80 | −2.392 | 68、69 |
| 83 | −0.489 | 68、69 |
| 83.5 | −0.132 | 68、69 |
| 83.75 | 0.065 | 69 |
| 84 | 0.312 | 69 |
| 85 | 1.302 | 69 |
| 86 | 2.293 | 无 |
| 87、88、89 | 3.283、4.273、5.263 | 无 |
| 90、100 | 6.254、16.156 | 无 |

86 毫米是本轮已测预览中最小的整段无交叉位移。11 种新预览都失去了实际推箱接触，箱子在水和斜坡影响下自行移动 35.904 毫米。没有版本同时通过原动作跟随和推箱验收。不能把无穿插直接等同于表演完成。

线性扫掠按相邻采样帧之间同一顶点的线性运动检测，表中的区间是可能发生擦过的位置。旋转关节的真实弧线以及物理子步需另取样。当前脚本专门复查该工作台的成对实验，验收接口本身只使用编号、摘要、位移和网格。

## 调用

从 [decision.mjs](decision.mjs) 导入 `reviewTrial(candidate, measured, intervals)`。依次传入 SDK 的一份验收记录、同一候选的逐面最近距离和按帧序排列的区间报告。返回 whole、between、unknown、reasons，始终为预览。命令行 join.mjs 另检查输入摘要、几何和扫掠结果摘要。

在 MapStudio/physics 执行。需要 Node、Python、NumPy、SciPy 与 .NET 10。运行前将临时目录指向本机复核根。以下用一组预览示范。

~~~powershell
$root=Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'ZaojingReview/CinePhysics-1213/core'
$env:TEMP=$env:TMP=$env:MAP_DIST="$root/tmp"
$t="$root/project/terrainpreview"
$play="$root/project/terrain/play-2552dxtt"
$run="$root/grade/sidestep/run-Xd6ZmO"
node --test core/project/terrainpreview/decision.test.mjs
$job=node core/project/terrainpreview/capture.mjs $root $run
python -B core/project/terrainpreview/assess.py $job $play
$scan=(python -B core/project/terrainpreview/sweep.py $play trial-crate $job)[0]
node core/project/terrainpreview/join.mjs "$run/check-7ubaNq" $job $scan
~~~

证据都在本机。下表前两列相对 `grade/sidestep`，末列相对 `project/terrainpreview`。合并扫掠在 `sweep-lizuerg8/results.json`，逐面记录保留演员、三角面、最近点、帧号和原网格交线。

| 走位试算 | 物理复测 | 整面检查 |
|---|---|---|
| run-prn1bi | check-GBeAY0 | check-QMrzxi |
| run-u49oEb | check-3iqUp7 | check-efL6je |
| run-hkYCh4 | check-VpORx1 | check-peo7no |
| run-Xd6ZmO | check-7ubaNq | check-0xXred |
