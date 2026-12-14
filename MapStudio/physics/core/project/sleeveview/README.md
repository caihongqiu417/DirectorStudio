# 递出方袖边近景

用私有播放器事先采回的实际蒙皮重建双人交接，左边是第三版，右边是拧肘试拍。上方固定机位容纳两版四条前臂、四只手和物件在整段内的运动范围，下方两列同时跟随第三版的递出方手腕。反面沿水平相反方向观察，保持相同俯角。橙色和青色区别两人，浅黄色为选中的袖边。

**红实线表示从该机位能看到的袖边与手套交线，蓝虚线标出被所选网格遮住的位置。** 面数和线长分别描述三角面交叉和接缝延伸范围，均不能推算穿入深度。局部交叉可能在衣物里面。请结合正反面及交接前后观察。

## 实测片段

首轮取景在 `project/sleeveview/film-kk7k8q7r`，第二轮同帧复核在 `project/sleeveview/film-6y0od99g`。两列同步、无补帧，按作品 24 帧/秒输出 1344 × 832 H.264，颜色为 BT.709 有限范围。每件保留实采袖口的整个闭区间，未采集部分没有填帧。

|作品|作品帧与时长|正面|反面|首轮选出的复核帧|
|---|---|---|---|---|
|罗盘|F14–37，共 24 帧，1.000 秒|`0-front.mp4`|`0-reverse.mp4`|`0-front-F31.png`、`0-reverse-F31.png`|
|青釉杯|F18–38，共 21 帧，0.875 秒|`1-front.mp4`|`1-reverse.mp4`|`1-front-F19.png`、`1-reverse-F19.png`|

**建议先看罗盘 F30、F31、F32。** 两轮在 F31 的袖边与手套交叉面都从 44 对增至 49 对。第二轮相对第三版，正面可见交线缩短约 5.75 毫米，反面增加约 0.29 毫米。青釉杯第二轮全段没有按材质统计的交叉面对增加，仍按首轮选出的 F19 复核。两件在 F24 交接时，试拍的正面交线都有缩短，反面交线样点全被挡住。

下表的交线是空间线段的长度，单位毫米。可见值取无遮挡的样点所代表的长度之和，仅为采样估计。每格从左至右为第三版、首轮试拍、第二轮试拍。

|作品与帧|相交三角面对|总长|正面可见|反面可见|
|---|---|---|---|---|
|罗盘 F24|61 → 54 → 54|155.6 → 127.1 → 127.0|73.5 → 37.6 → 39.4|13.4 → 0 → 0|
|罗盘 F31|44 → 49 → 49|114.0 → 119.6 → 120.1|63.8 → 57.6 → 58.0|8.2 → 7.8 → 8.5|
|杯 F19|55 → 58 → 55|129.3 → 129.2 → 129.7|61.9 → 62.1 → 58.3|0 → 0 → 0|
|杯 F24|63 → 53 → 51|130.7 → 126.5 → 125.5|70.3 → 44.0 → 43.9|4.5 → 0 → 0|

## 重做

在 `MapStudio/physics` 中运行。先将 `$core` 设为包含本机 `project` 证据目录的路径。使用现有 Python 3.14、NumPy、SciPy、Pillow、微软雅黑、.NET 10 SDK 和 FFmpeg。需要前一轮 `armcover/run.ps1` 的 `verify-*` 原始逐帧记录。渲染、编码、解码顺序执行，单 CPU，不运行 Unity 或浏览器。每次新建输出目录，原始 RGB 帧留在内存中。

```powershell
$p = Join-Path $core 'project'
$tool = 'core/project/sleeveview'
$out = Join-Path $p 'sleeveview'
New-Item -ItemType Directory -Path $out -Force | Out-Null
$env:TEMP = $env:TMP = $env:MAP_DIST = $out
$env:PYTHONUTF8 = '1'
# 复核第二轮，沿用已存的首轮材质组合和帧号
$logs = python -B "$tool/film.py" "$p/exchange/host-h1j4nwdn" "$p/swivel/host-gm4mfemp" "$p/armcover/verify-f4a05b96b5" $out --reference "$out/film-kk7k8q7r"
$logs
if ($LASTEXITCODE -ne 0) { throw '生成失败' }
$dir = @($logs)[0]
python -B "$tool/check.py" $dir
if ($LASTEXITCODE -ne 0) { throw '解码复核失败' }
Get-ChildItem -LiteralPath $dir -File | Where-Object { $_.Name -match '\.(views\.json|record\.json|mp4|png)$' } | ForEach-Object {
    $original = Join-Path "$out/film-6y0od99g" $_.Name
    if ((Get-FileHash -LiteralPath $_.FullName).Hash -ne (Get-FileHash -LiteralPath $original).Hash) { throw $_.Name }
}
```

如需重做首轮，在上述环境下运行以下命令，将输出的 `film-*` 目录作为下一次的 `--reference` 参数。只重做一件可另加 `--keys 0` 或 `--keys 1`。

```powershell
python -B "$tool/film.py" "$p/exchange/host-h1j4nwdn" "$p/swivel/host-fxe6jutl" "$p/armcover/verify-82aa944b42" $out
```

## 复核结果与边界

用正式 `--reference` 命令重做的证据在 `project/sleeveview/film-2y5i9cbr`。与 `film-6y0od99g` 对比，罗盘 96 条、杯 84 条逐帧视图数据完全一致。`hashes.json` 记录 4 支 MP4、4 张 PNG、2 份视图和 2 份记录的 SHA-256，12 个文件逐一匹配。`review-5djix4y5/readback.json` 记录 90 帧软件解码和 151,172 个交线样点。上述字节一致性仅在同机、同字体和同编码工具版本下验证。

`reference-check.json` 记录选帧复测。两件原片均能重新自动选出原来的帧。对每件作品分别在内存中改错编号、源包摘要、帧率、起帧、末帧、交接帧、原峰值帧、给方手别、袖边材质、手套材质或原片相交对数，22 项均被拒绝。杯在第二轮未出现增量，无参照时按预期停止，指定参照后可复看 F19。

* `film.py` 核对两版工程、帧率、交接双方、四手和道具摘要以及 `.arms.gz` 与前次独验记录的绑定。默认在递出手同侧腕缝找不同材质相交对数逐帧增加量之和最大的一组，用其最大增量帧出静图。没有增加时自动选帧会停止。这两件都选中右腕袖边和手套。用于其他作品时请核对 `*.record.json` 中的 `rim` 和 `glove` 对应实际材质。
* `--reference` 读取指定目录内同编号的 `*.record.json`，要求同一份原片采集、相同手别与时间范围，且选中材质在原片出现过、逐帧相交数一致。只复用材质组合和复核帧。试拍的交线、遮挡与面数全部重新计算。画面显示“同帧复核”，输出记录中的 `focusFrom` 是输入记录的 SHA-256，`peak` 沿用复核帧号，不能据此声称新版在此帧增幅最大。请使用可信的先前记录，脚本不验证记录签名或重读先前的 MP4。
* `Sleeve.cs` 复用 `palmcheck` 的手部帧读取和 `sweep` 的严格相交判定，核对每 512 个手部三角面的首顶点和上一轮整帧相交对数。两面分别与对面平面相切割，取两条线段重叠部分。对交线每隔至多 0.12 毫米取子段中点。在双倍分辨率逐三角面双面正交光栅化时，同步在样点的精确投影位置求最前方深度，前后容差 0.01 毫米。标记绘制在成图上，线宽为便于观看而放大。没有以人工线条替换实际接缝。
* `*.views.json` 按帧、机位和版本记录面数与交线采样。正面 `side=1`，反面 `side=-1`，`trial=true` 为试拍。`check.py` 验证摘要、帧序、样点覆盖和每帧的相交对数，以软件方式完整解码，检查相邻成图有无重复、选定帧与原始静图的 RGB 误差，另存解码拼图与 `readback.json`。
* 只复现采回的前臂、手与道具，保留袖子和手套的实际三角形。躯干、头、未采集的服装和场景可能产生其他遮挡。简化着色和双面显示未模拟材质透明度、背面剔除或实际镜头效果。属于离线几何复核，不能代表引擎最终成片。
