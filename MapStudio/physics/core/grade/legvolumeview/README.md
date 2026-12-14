# 从箱内看双腿穿入的部分

先看本机 `grade/legvolumeview/film-dqlxq4gc/inside.png`。图上只保留箱内实际裁出的排练网格，浅蓝为左腿，橙红为右腿。每行三列使用同一箱内机位和比例尺。F130 能看到右腿收回时，左腿又多进了一点。F150.375 原片进入箱内的小腿部分在两项试拍中都消失了，大腿仍穿入。F180 双段版缩小得最明显。

同目录 `front.mp4` 和 `reverse.mp4` 是原速完整排练，三栏依次为原版、只调右腿摆动、先调左腿再调右腿。影片沿用上一轮配色，浅蓝和橙红分别标记右小腿和右大腿。上排固定全身，下排同轨近景。正面能看到 F130 右膝抵箱，反面看 F150 时支撑腿挡住了部分右腿。整帧数字和图表量取真实 SDK 排练网格，图表每列像素显示落在该处的所有物理子步中的最大体积。没有把物理子步当成作品帧播放。

**建议保留双段版继续试拍。** 它把整段累计穿入减了 25.1%，但 F130 的最严重一次只改善了 2.2%。右腿从 35.848 减到 32.193 立方厘米，左腿反而从 8.579 增到 11.254。双段版 F147–154 仍有 48 个时刻穿入，原版为 29 个。箱心末位水平变化约 7.32 毫米。第四组压力对照峰值又有所降低，但有效受力提前到 F183 结束，同一受力部位在子步两端离箱时的冲量也增加了，单列数字供排查。

| 指标 | 原版 | 单段 | 双段 | 压力对照 |
|---|---:|---:|---:|---:|
| 峰值，四件都在 F130，cm³ | 44.427 | 44.427 | 43.447 | 37.909 |
| F150.375，cm³ | 35.746 | 11.421 | 12.805 | 9.518 |
| F180，cm³ | 32.043 | 31.690 | 9.145 | 7.322 |
| 全片累计，cm³·秒 | 16.174 | 15.345 | 12.114 | 11.494 |
| 任意非零体积的采样数 | 445 | 475 | 447 | 439 |
| 超过 20 cm³ 的采样数 | 60 | 54 | 19 | 18 |
| 全片最深入箱，毫米 | 20.283 | 16.698 | 16.260 | 15.940 |
| 最后有效受力帧 | 184 | 184.125 | 183.5 | 183 |
| 同部位两端离箱的冲量合计，N·s | 1.654 | 1.350 | 1.544 | 2.043 |
| 其中大腿和小腿，N·s | 0.543 | 0.431 | 0.396 | 0.359 |

## 测量与范围

- 每件按 24 帧/秒重放 186 帧。通过 [witness.mjs](../loadpulseview/witness.mjs) 复算 192 Hz 物理子步，逐步核查箱体位姿、逐帧骨点和每段法向冲量。F0–185 共 1481 个可见时刻。将实际排练 GLB 按局部位移与四元数插值复原，按蒙皮权重分出双腿的大腿、小腿四个闭合网格。只测这四段的体积，排除鞋、衣服及其余身体。未启动 Unity，人物为 SDK 排练模型。
- [solid.mjs](solid.mjs) 逐边检查封口和方向，以网格顶点均值为内部点，检查它位于各面内侧。每个定向三角面与内部点形成四面体。按原 GLB 的六个箱面依次裁切，切口补面，求出留下的实体体积。再按四面体的边界平面裁切不同腿段的实体，容斥去重到四重交集。只适用于此类闭合、无自交、相对所取中心呈星形的单骨网格与刚体长方箱。不能直接用于任意服装、开口面或非星形道具。
- 计算中不使用凸包近似。将四件共 5924 个时刻的各腿段、重叠项和合计逐项对照 [legvolume 的凸包算法](../legvolume/volume.py)，最大差 0.00000418 cm³，容许值为 0.001 cm³。累计为各时刻体积求和除以 192。统计非零体积时忽略 0.00000001 cm³ 以下的数值残差，20 cm³ 仅用于比较高峰次数。体积、最深点和受力时刻分别计算。
- `audit-*/rows.json.gz` 保存每个时刻四段体积、重复部分、左右腿分别去重后的体积、再次合并去重的总体积、全身最小间隙和标量冲量和。`summary.json` 记录摘要、窗口与关键读数。窗口 `noVolumeNs` 计入四腿段体积同时为零时所有身体部位的冲量，包括脚部。零体积也可能恰好贴面。上表改用 [table.py](table.py) 逐部位核查子步起止的实际表面间隙，二者都为正才计为两端离箱。无法推断步内是否曾擦过。最后受力按整面审核的每子步 0.050071875 N·s 门槛。
- `film.json` 绑定机位、工程、实际轨迹、测量记录、原速片与样张。`inside.json` 绑定箱内图、机位和影片清单。离线禁用 GPU 与硬件解码，单浏览器正反面依次播到结束，各 7.75 秒，实耗 7.758 和 7.761 秒。共 372 个回调，丢帧、漏采和超过一帧的迟帧均为零，最大延后 11.433 毫秒。见 `watch01/report.json`。`pixels.json` 核对上轮右栏和本轮左栏 F129、130、150、185，正反共 16 个全身或近景未压缩区域逐像素相同。14 张 MP4 解码样本与对应原始 RGB 样张的平均绝对通道误差最大 1.869/255。

## 对照材料

相对本机 `$core/grade`，工程名都是 `reverse-fixed.take.json`。对照体积位于 `legvolume`，独立复核位于 `legvolumeview`。

| 组 | 工程 | 整面审核 | 对照体积 | 独立复核 |
|---|---|---|---|---|
| 原版 | loadpulse/run-HZmFKY | loadpulse/review-86uea38b | original.json | audit-x8ltjn22 |
| 单段 | legvolume/run-JYhvN6 | legvolume/review-o21zz2sz | swing.json | audit-7ow2v2fx |
| 双段 | legvolume/run-EGsfPH | legvolume/review-sbl0bq5v | paired.json | audit-30g0lick |
| 压力对照 | legvolume/run-wnENQN | legvolume/review-bfp83292 | both.json | audit-edlm5zno |

## 复现

从 `MapStudio/physics` 运行，先将 `$core` 设为证据根目录。需要项目内 Node 和 Rapier、Python、NumPy、Pillow、微软雅黑、FFmpeg、Playwright、Chromium。复用 [上一轮](../loadpulseview/README.md) 的机位、复核和离线播放脚本。单线程顺序运行。

```powershell
$g = Join-Path $core 'grade'
$out = Join-Path $g 'legvolumeview'
$n = Join-Path $g 'legvolume'
$b = Join-Path $g 'loadpulse'
$ref = Join-Path $g 'loadpulseview/film-l8q9ok30'
$src = 'core/grade/legvolumeview'
$file = 'reverse-fixed.take.json'
New-Item -ItemType Directory -Path $out -Force | Out-Null
$env:TEMP = $env:TMP = $env:MAP_DIST = $out
$env:PYTHONUTF8 = '1'
$env:UV_THREADPOOL_SIZE = $env:OPENBLAS_NUM_THREADS = $env:MKL_NUM_THREADS = $env:OMP_NUM_THREADS = '1'
$env:CUDA_VISIBLE_DEVICES = '-1'
$cases = @("$b/run-HZmFKY/$file","$b/review-86uea38b","$out/audit-x8ltjn22",
           "$n/run-JYhvN6/$file","$n/review-o21zz2sz","$out/audit-7ow2v2fx",
           "$n/run-EGsfPH/$file","$n/review-sbl0bq5v","$out/audit-30g0lick",
           "$n/run-wnENQN/$file","$n/review-bfp83292","$out/audit-edlm5zno")
$four = $cases[1,2,4,5,7,8,10,11]
$files = $cases[0..8]
node --v8-pool-size=1 "$src/test.mjs"
python -B "$src/table.py" @four
python -B "$src/watch.py" "$out/film-dqlxq4gc" $ref @files
```

整批重算在各自新的子目录写出。新建记录摘要与原批次不同，应按同批次复查。压力对照只做数值审核。

```powershell
$volumes = @('original','swing','paired','both')
foreach ($i in 0,1,2,3) {
    $j = 3 * $i
    $log = python -B "$src/audit.py" $cases[$j] $cases[$j+1] "$n/$($volumes[$i]).json" $out
    if ($LASTEXITCODE -ne 0) { throw '实体核查失败' }
    $cases[$j+2] = @($log)[0]
}
$four = $cases[1,2,4,5,7,8,10,11]
$files = $cases[0..8]
python -B "$src/table.py" @four
$log = python -B "$src/watch.py" $out $ref @files
if ($LASTEXITCODE -ne 0) { throw '出片失败' }
$film = @($log)[0]
python -B "$src/inside.py" $film @files
node --v8-pool-size=1 core/project/desk/play.mjs $film "$film/watch01"
python -B core/grade/loadpulseview/pixels.py $ref $film
python -B "$src/watch.py" $film $ref @files
```
