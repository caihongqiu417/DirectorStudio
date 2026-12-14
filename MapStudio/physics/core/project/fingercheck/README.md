# 逐帧复核双指预览

`verify.py` 只读取原生播放器导出的数据。它把同一作品在叠加前后的手面、手套、道具和局部关节与 [双指预览](../fingertarget/README.md) 逐帧对照。结果写入新建的 `native-*` 子目录，不启动播放器。

## 实际原生采样

2026 年 12 月 14 日，私有 CPU 采集 `fingerhost/host-ev_8nu2x`，输入目标 `fingertarget/taper-j445ixw2`。输出 [复核摘要](~/Documents/ZaojingReview/CinePhysics-1213/core/project/fingercheck/native-_qj67k5q/summary.json)、[正面原速](~/Documents/ZaojingReview/CinePhysics-1213/core/project/fingercheck/native-_qj67k5q/front.mp4)、[反面原速](~/Documents/ZaojingReview/CinePhysics-1213/core/project/fingercheck/native-_qj67k5q/back.mp4)。影片每条 24 帧每秒，依次展示罗盘和青釉杯，原生实采前后手面使用相同的 CPU 调试机位。全身图按实际骨架绘制。

|作品|F12 拇指、食指间隙 mm|F12 掌垫、整手最近面 mm|目标段最大指腹间隙 mm|顶点与预览最大差 mm|实测手套相交对数 F9 至 F14|
|---|---|---|---|---|---|
|罗盘|1.3190、1.1162|4.188、0.885|2.4033|0.000732|0、0、0、0、0、0|
|杯|1.3425、1.3108|11.969、1.311|2.2958|0.000668|24、24、22、22、32、24|

逐帧道具与其他三手的顶点全部保持一致，掌垫位移 0。每件 52 个整帧与 51 个相邻帧区间的十组配对均无报警，整帧最小间隙分别为 0.355902、0.254641 毫米。每件 18 个有键帧加 19 个相邻区间的三处加采共 75 次同手比较，露指均为 0 对。其余面相交总数与交线长度之和未超过同一时刻的输入，计数最高 33 对。**杯 F13 的 32 对相交全是不同面号，交线共 28.985 毫米，手套交叉仍需处理。** 没有把线长当作穿透深度，也没有将几何接近当作握力。

两包各 52 帧正反序核验，世界骨架各有 108 个调整指节采样，位置最大差 0.000251 毫米，朝向最大差 0.000037 度。其余每件 5040 个关节采样全等。原生指腹与预测差不超过 0.000569 毫米，局部转角与目标差不超过 0.000008 度。该结论限定本次两条动作和同一递出演员。

## 输入约定

对每件样本 k，原生采集目录要有相同的 `k.directorpack`、`k.target.json` 和 `k.digits.bin`。叠加完成后导出 `k.states.json` 和 `k.mesh.gz`。gzip 解压后依次存放全部作品帧的 Geometry 数据，帧内顺序是四只手和道具。帧首为小端整数 tick，不另加长度前缀。每帧的 SHA-256 必须等于同帧 states.geometry。底本和候选从独立只读目录取得。摘要、手别、顺序或拓扑不符时拒绝比较。

```powershell
$p='MapStudio/physics/core/project/fingercheck'
$r='~/Documents/ZaojingReview/CinePhysics-1213/core/project'
$out="$r/fingercheck"
$capture="$r/fingerhost/host-ev_8nu2x"
$target="$r/fingertarget/taper-j445ixw2"
$base="$r/holdhost/play-uqau3gyg"
$env:TEMP=$env:TMP=$env:MAP_DIST=$env:DOTNET_CLI_HOME=$out
$env:OPENBLAS_NUM_THREADS=$env:OMP_NUM_THREADS='1'
$env:PYTHONDONTWRITEBYTECODE='1'
python -B -X utf8 "$p/test_verify.py"
python -B -X utf8 "$p/verify.py" $capture $target $base $out
$trial=(Get-ChildItem $out -Directory -Filter 'native-*' | Sort-Object CreationTime -Descending | Select-Object -First 1).FullName
python -B -X utf8 "$p/world.py" $capture $base $target $trial
python -B -X utf8 "$p/review.py" $capture $base $trial
```

`$capture` 指向一次已结束的原生采集目录。若只检查一件，在 verify.py 和 world.py 命令末尾加编号 `0` 或 `1`。world.py 另校验 receipt.json 以及原生 k.world.json、k.fit.json、k.plan.json 等摘要。依赖与双指预览相同。只有双作品影片需要 FFmpeg 和 Pillow。测试里的短流只检验解码、截断、错误转序和交线长度计算，不能替代原生采样。

## 读数

- `k.native.json` 保留逐帧实际最近面、实物间隙、同手面号增减、碰撞或未决记录。摘要见 `summary.json`。前后道具及其他三手必须逐字节一致，目标手在无键段也必须一致。
- 用原始世界骨架重放后乘增量，比较每个最终蒙皮三角顶点、每个原生指关节以及整手与指腹距离。关节偏差阈值 0.001 度，几何预测误差阈值 0.01 毫米。指腹指末节屈曲侧的候选面，整手最近处可能在手套。
- 四只手与道具的 10 个配对做整帧测量和相邻帧线性顶点扫掠。同手单列拇指、食指与其余各指的七个组合，排除共享顶点和同位置接缝，按原始材质分露指和其余面。在变更段及两端每帧加查 1/4、1/2、3/4 三次线性采样，显示数值增加时拒绝通过。
- `before`、`after` 是相交面配对数量。`new` 和 `removed` 比较具体面号。总对数下降仍可能出现新的面号组合。`beforeLineMm` 和 `afterLineMm` 为各面交线的长度之和，不能解释为穿透深度。`missingLength` 标记未能量出有效线段的对数。该项不证明同手在任意连续时刻都无交叉。
