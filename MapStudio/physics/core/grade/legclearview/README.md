# 右腿承重推箱三列复看

两支等长原速片按同一作品时刻对照。左列为原动作，中列只处理持续承压，右列还在短促撞击时调整膝点。三列骨盆和双脚的水平路线未变，膝关节、髋高和实际箱轨允许改变。右列也改变了持续响应增益和末段过渡参数，无法把全部差异单独归因于短促撞击。

每支 1600×1000、24 fps、186 帧、7.750 秒。上排三列共用固定全身机位，下排共用平滑后的原动作右膝位置，近景不会跟着各版调整后的膝盖移走。浅蓝为右胫，橙红为右大腿。复用 SDK 重放的骨架、排练 GLB 蒙皮、造境地形三角面和实际刚体箱轨，CPU 绘制。颜色仅用于辨认部位。近景为检查膝盖而裁去部分鞋底或箱底。影片未做慢放或停格。

## 看片定位

下表为作品整帧右胫 / 右大腿到可见箱面的有符号间隙，单位为毫米，负数表示入箱。全段峰值则从 192 Hz 的物理子步中查找。

| 镜头 | 原动作 | 持续受阻时调整 | 同时调整短促撞击 |
|---|---:|---:|---:|
| F129 | −24.47 / −19.78 | −24.47 / −19.78 | −19.19 / −14.92 |
| F130 | −22.12 / −22.00 | −22.12 / −22.00 | −17.93 / −17.96 |
| F185 | −31.50 / −29.67 | +4.19 / −9.50 | −0.59 / −11.13 |
| 全身最深入箱 | 31.50，F185 | 26.24，F129.5 | 21.35，F129.375 |
| 箱子水平末位偏差 | 0 | 20.85 | 91.20 |
| 离箱冲量，N·s | 1.410 | 1.453 | 1.770 |
| 大腿交线采样次数 | 559 | 578 | 579 |

先从起步看到推箱与收势。主面近景 F129 右列已经调整，中列与原动作相同。F185 中列右胫露出间隙，右大腿仍在箱内。反面能看出右列箱角和位置变化，部分右膝被另一条腿挡住，宜配合主面及整面数据判断。交线次数按 1481 个时刻逐次计数，不能等同独立撞击次数。离箱冲量按受力部位在物理步两端均未贴箱计算。三版同时满足受力、接触、承重、无腿间交线和全身穿入不超 1 毫米的最长时段均为 307.29 毫秒。收紧到零穿入则均为零。全部仍属待改进预览。

## 工程与复现

在 `MapStudio/physics` 内运行，PowerShell 变量 `$core` 指向本地私有验收目录。依赖现有 SDK、Python、NumPy、Pillow、微软雅黑、FFmpeg 和浏览器环境。复用 [腿链调整](../legclear/README.md)、[可见箱面核验](../meshbounds/README.md) 和原有 SDK 重放入口。三份都从对应工程重算，校验子步箱轨、地面反馈与冲量摘要、场景及身体网格、输入与受力依据，再检查机位和片源摘要。

```powershell
$g=Join-Path $core 'grade'
$l=Join-Path $g 'legclear'
$out=Join-Path $g 'legclearview'
New-Item -ItemType Directory -Path $out -Force | Out-Null
$env:TEMP=$out
$env:TMP=$out
$env:MAP_DIST=$out
$env:PYTHONUTF8='1'
$leaf='reverse-fixed.take.json'
$pairs=@("$g/routebound/run-d5kUlJ/$leaf","$g/meshbounds/review-3ex80x4x",
         "$l/run-vyQBHU/$leaf","$l/review-q4olo27d",
         "$l/run-Bmu7ow/$leaf","$l/review-opri_juu")
$src='core/grade/legclearview/replay.py'
$film=Join-Path $out 'film-xwd57zui'
python -B $src $film @pairs
```

本次 `film-xwd57zui` 下有 `front.mp4`、`reverse.mp4`、对应 F129、130、185 的 PNG、`film.json` 机位与摘要及 `watch01/report.json`。浏览器禁用 GPU 和网络，按 1 倍速顺序播放，实际耗时 7.748 和 7.754 秒。两片共 372 个不同帧回调，掉帧、漏回调和超一帧迟帧均为零。重录时始终建立新目录。

```powershell
$run=python -B $src $out @pairs
if ($LASTEXITCODE -ne 0) { throw '未完成重录' }
$film=$run[0]
node --v8-pool-size=1 core/project/desk/play.mjs $film "$film/watch01"
python -B $src $film @pairs
```
