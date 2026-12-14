# 移肘缓转与肩带跟随

双人交接左列是上一轮右列的移肘缓转版本 EX2，右列是给方肩带跟随版本 EX3。上方固定机位显示两人四条前臂、四只手与道具。下方跟随原腕位看袖边，红实线表示该机位未被所选网格挡住的交线，蓝虚线标出被挡住的位置。

**先看罗盘 F31，再看青釉杯 F32。** 青釉杯保留上轮指定的 F19，肩带要到 F28 才开始调整，F19 的两列应一致。每件另从实际改动帧中抽取正面可见交线变化量最大的时刻，作为补充解码图。

## 本机实测

工作区证据目录为 `project/collarview/film-b3ihjubv`。影片保留实采完整时段，1344 × 832，24 帧/秒，H.264 有限范围 BT.709。

|作品|实采区间|肩带改动|正面与反面|指定复核帧|
|---|---|---|---|---|
|罗盘|F14–37，1.000 秒|F28–31|`0-front.mp4`、`0-reverse.mp4`|`0-front-F31.png`、`0-reverse-F31.png`|
|青釉杯|F18–38，0.875 秒|F28–34|`1-front.mp4`、`1-reverse.mp4`|`1-front-F19.png`、`1-reverse-F19.png`|

下表按移肘缓转 → 肩带跟随排列。统计只针对给方右腕的袖边和手套，不包含同一手套跨腕缝的其他交叉。长度单位为毫米。

|作品帧|交叉三角面对|交线总长|正面可见|反面可见|
|---|---|---|---|---|
|罗盘 F29|53 → 55|132.04 → 132.32|39.47 → 42.56|0 → 0|
|罗盘 F30|47 → 49|124.80 → 125.83|24.64 → 25.67|4.88 → 5.04|
|罗盘 F31|49 → 49|120.14 → 126.01|58.04 → 49.45|8.48 → 6.57|
|杯 F19|55 → 55|129.74 → 129.74|58.30 → 58.30|0 → 0|
|杯 F28|48 → 50|120.99 → 121.16|28.82 → 29.08|0 → 0|
|杯 F30|41 → 43|105.65 → 106.51|7.39 → 8.21|3.69 → 3.74|
|杯 F32|39 → 31|95.52 → 85.24|48.11 → 37.87|0 → 0|

罗盘 F31 的总交线变长，但两个机位都露出得更少。青釉杯 F32 在正面露出的交线减少约 10.24 毫米。两件各有两帧多出 2 对交叉三角面。肩带跟随没有消除袖口穿插。可见长度按三维交线采样估计，不代表穿透深度或成片露出的像素面积。

## 复核和范围

* 对应 `sleeveview/film-6y0od99g` 的右列，核对工程、四手、道具、逐帧状态、指骨、世界姿态和前臂采集的 SHA-256。前臂流在新目录下多了一层 `parent/`，内容摘要完全相同。校验 EX2 与 EX3 的轨道类型及原件关联，复用前次选择的材质和帧号。
* `Columns.cs` 通过反射复用未修改的 [袖边光栅器](../sleeveview/Sleeve.cs)。正反上栏取景范围仍从 EX1 和 EX2 计算，下栏沿用 EX1 的逐帧腕位。对两份独立路径中的 EX2 前臂记录分别绘制，90 组未压缩 RGB 结果相同。`*.match.json` 记录每个机位、每帧的 RGB 摘要。旧右列与新左列 90 条 `*.views.json` 的测量逐项相同。原片存档静图和新图的四处上栏、四处下栏逐像素相同。没有要求两次有损编码后每个像素相等。
* `review-dc9sr77_/readback.json` 记录软件完整解码。四片共 90 帧，147,340 个交线样点均有对应表面。`watch01/report.json` 记录单个离线浏览器禁用 GPU 顺序播放，按 1 倍速全部播到结束，总长 3.750 秒，实耗 3.775 秒，未丢帧或漏回调，迟于一个帧间隔的次数为零。
* `compare-ei88ch5l/comparison.json` 包含各改动帧的面数与可见交线长度。同目录的 `1-front-F32.png` 和 `1-reverse-F32.png` 可查看青釉杯实际调整的帧。视图只含采回的前臂、手和道具，未测帧间连续碰撞、整身遮挡、透明材质或肩膀外形。简化着色用于区分演员和材质。

## 复现

在 `MapStudio/physics` 运行。将 `$core` 指向本机证据根目录。使用已有 Python 3.14、NumPy、SciPy、Pillow、微软雅黑、.NET 10 SDK、FFmpeg、Playwright 和浏览器。各过程顺序运行，无需重开 Unity。记录脚本会新建独立目录。

```powershell
$p = Join-Path $core 'project'
$tool = 'core/project/collarview'
$old = Join-Path $p 'sleeveview/film-6y0od99g'
$out = Join-Path $p 'collarview'
New-Item -ItemType Directory -Path $out -Force | Out-Null
$env:TEMP = $env:TMP = $env:MAP_DIST = $out
$env:PYTHONUTF8 = '1'
$env:UV_THREADPOOL_SIZE = $env:OMP_NUM_THREADS = $env:OPENBLAS_NUM_THREADS = '1'
$logs = python -B "$tool/record.py" "$p/swivel/host-gm4mfemp" "$p/clavicle/host-3ger8pzi" "$p/clavicle/verify-7ccfd35ca1" $out --anchor "$p/exchange/host-h1j4nwdn" --reference $old
if ($LASTEXITCODE -ne 0) { throw '录制未完成' }
$film = @($logs)[0]
python -B core/project/sleeveview/check.py $film
if ($LASTEXITCODE -ne 0) { throw '解码未通过' }
node --v8-pool-size=1 core/project/desk/play.mjs $film "$film/watch01"
if ($LASTEXITCODE -ne 0) { throw '放映未通过' }
python -B "$tool/compare.py" $old $film "$film/watch01"
```

已有影片时，设置 `$film = Join-Path $out 'film-b3ihjubv'`，只运行最后一行即可复核存档并生成新的对照子目录。
