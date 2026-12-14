# 在导演播放器里复核两指握姿

本目录是私有排练播放器的临时叠加。每次寻帧恢复旧姿态，按原工程重算骨架、交接和持有位置，再应用拇指与食指的局部增量，最后从播放器读取最终蒙皮。结束后复原私有播放器的程序集。作品包只读。未接入发行版，未把指节修改写入工程。

## 最小接线

见 [采样代码](capture.py) 与 [指节应用](FingerProbe.cs)。使用已有的 ActorHandGrip 分部类、FingerMap、SampleLocals 和原始接触求解。私有宿主在载入时先核对作品、计划、骨链、蒙皮和关节标签的 SHA-256。以下是接线顺序。

```csharp
ResetFinger();
app.Seek(frame);
PreviewFit(frame,prop.id,root);
ShowFinger(cue,frame);
// 接着记录 SampleLocals、世界骨架及最终蒙皮
```

关节编号为手指序号和指节序号，拇指 0、食指 1，近、中、末节依次为 0、1、2。原生局部四元数以 XYZW 存放，先核验 before，整手检查通过后统一写入 normalized(before * delta)。每次按作品帧直接取值，不累计角度。空帧保持原样。预览使用同一套后乘规则，未验证通用骨骼重定向。

## 本机复现

从 MapStudio/physics 执行。使用 [持有实采](../holdhost/README.md) 的同一独立只读源和专用 CPU 测试机，使用期间不要并发启动该私有测试机。只有预先构建、程序集校验通过的副本可运行。保留 850 MB 临时空间。

```powershell
$p="$HOME/Documents/ZaojingReview/CinePhysics-1213/core/project"
$env:TEMP=$env:TMP=$env:MAP_DIST="$p/fingerhost"
python -B core/project/fingerhost/capture.py play-2552dxtt taper-j445ixw2
# 按本次输出替换以下两个目录。只复核旧记录时可直接使用这里的路径。
$capture="$p/fingerhost/host-ev_8nu2x"
python -B core/project/fingercheck/verify.py $capture "$p/fingertarget/taper-j445ixw2" "$p/holdhost/play-uqau3gyg" "$p/fingercheck"
$report="$p/fingercheck/native-_qj67k5q"
# 对新测量目录运行 world.py，原记录已有 worldcheck.json，避免重复写入。
python -B core/project/fingercheck/world.py $capture "$p/holdhost/play-uqau3gyg" "$p/fingertarget/taper-j445ixw2" $report
python -B core/project/fingerhost/proof.py $capture $report
```

## 实测

两件均为导演要求错过的版本，每件 52 帧、24 fps，按正反序实采。两个物件分别在 F3–20 调整各 6 节，F9–14 为主要接触段。每件共 108 处指节采样发生改变，其余 5040 处世界关节采样完全相同。另三只手、道具、掌垫没有位移。四手与物件共十组，104 个整帧及 102 个相邻帧线性扫掠未检出相交或未决项。帧间结果只覆盖线性顶点插值。

|作品|F12 拇指腹原始 → 候选 mm|F12 食指腹原始 → 候选 mm|最远目标指腹 mm|整手最小间隙 mm|
|---|---|---|---|---|
|罗盘|33.630 → 1.319|55.402 → 1.116|2.403|0.356|
|杯|12.396 → 1.342|18.361 → 1.311|2.296|0.255|

同手四分之一帧抽样每件 75 个时刻，露指交叉峰值降到 0。手套指根仍相交，最多会出现 14 对、33 对不同于原版的相交面。交线总长度没有增长，不能据此推断穿透深度。保留预览，暂不允许自动采用。读数和原版对照见 [独立复核](../fingercheck/README.md) 及本机报告。
