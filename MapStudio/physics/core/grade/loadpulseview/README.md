# 推箱时的膝盖和箱沿

**先看半帧剖面。** 本机 `grade/loadpulseview/film-l8q9ok30/half.png` 从左到右是原排练、提前缓冲、提前缓冲并限制膝部后退。上排从同一世界位置看 F129.5，下排沿箱体上棱穿过原片最深点，按各自的箱坐标切开。棕色代表箱内，绿色是运动受阻后的球形碰撞体，浅蓝与橙红是右小腿与右大腿的实际排练网格。原片红点位于蓝线上，其他两列的最深处可以在剖面外。

同目录 `front.mp4` 与 `reverse.mp4` 显示完整 186 帧，24 帧/秒，各 7.75 秒。上排固定全身，下排沿用 [上一轮](../legmarginview/README.md) 的原轨迹近景。三列共用相同机位，没有把半帧塞进影片。正面能看清膝盖撞上箱沿，反面可见另一条腿先后挡住部分右膝。动态读数取画面所在的整帧。图表按 F123–134 的 89 个时刻等距画出，向上是所有演员与箱子接触的法向冲量标量之和，向下是全身进入箱内的最大深度。黄线标记 F129.5，白线只在图表时段内移动。

## 原因与取舍

原片 F129.5 位于 5.396 秒。右小腿第 5351 号三角形的最深点在 SDK 世界坐标 (−1.692658, 0.299958, 16.797021) 米，转到箱内为 (−13.409, 193.764, 303.764) 毫米。箱体半长为 (240, 220, 330) 毫米。该点距上面和侧面都深入约 26.236 毫米。原片在 F123–134 窗口内最先出现表面穿入的是 F126.875 的右大腿，实际有冲量从 F127.125 开始。F129.5 右鞋离可见地面约 0.74 毫米，右膝已经冲过箱沿。

原片右胫球组按动画目标会入箱 25.85 毫米。求解后球组离箱 0.13 毫米。刚体中心偏差仅 1.94 毫米，朝向相差 8.59°，靠膝盖的端点已偏离实际蒙皮骨点 28.47 毫米。右大腿膝端偏离 34.35 毫米，F127.625–131.375 连续 31 步线性驱动达到上限。球组受阻后，排练蒙皮仍按骨架推进。单看中心距离或求解器的贴合距离会漏掉这处穿入。驱动冲量来自步前、上一步结束时的速度差乘刚体质量，接触冲量另读 Rapier 接触点。两者用途不同。

| 量值 | 原排练 | 提前缓冲 | 再限制膝部后退 |
|---|---:|---:|---:|
| F129.5 右胫入箱，毫米 | 26.236 | 17.167 | 10.012 |
| 同刻右胫靠膝端偏离，毫米 | 28.472 | 17.178 | 9.084 |
| 同刻右胫转角差，度 | 8.59 | 4.05 | 3.16 |
| 同刻右大腿入箱，毫米 | 22.249 | 16.514 | 14.453 |
| 中段最深，毫米 | 26.236，F129.5 | 17.277，F129.875 | 16.698，F130.125 |
| 中段连续达阈值的步数 | 40 | 67 | 70 |
| 中段全部冲量，N·s | 55.230 | 80.038 | 80.867 |
| 全片最深，毫米 | 26.236，右胫 | 20.235，右大腿 | 20.283，右大腿 |
| 箱末位水平变化，毫米 | 0 | 15.988 | 28.087 |

**限制膝部后退的版本适合继续试拍。** 两个新版本的全片峰值都转到 F150.375，均需继续修正。连续受力按本片审查记录的每子步 0.050071875 N·s 门槛计算。右列 F125.375–136.75 共 92 步，其中 70 步位于原支撑窗内。右列左胫 F129.625 的冲量为 0.362 N·s，子步开始时和结束时仍分别距箱 6.94 和 0.41 毫米，提示受力部位与可见面有偏差。两个端点不足以判定步内是否擦过。另有一次回弹试验，F127 全身离箱约 3.54 毫米，达阈值的受力分成 13 步和 32 步，中断 11 步，留存测量但不列入影片。

## 实测记录

相对本机 `$core/grade`。所有工程名均为 `reverse-fixed.take.json`，同目录保留骨架证明文件和子步轨迹。

| 版本 | 工程 | 全片审核 | 本次半帧复算，位于 loadpulseview |
|---|---|---|---|
| 原排练 | legmargin/run-dG4XjT | legmargin/review-yv02l_bk | probe-g72es0ae |
| 未选回弹试验 | loadpulse/run-sEE6Ph | loadpulse/review-nhgmv7v_ | probe-lktq47jv |
| 提前缓冲 | loadpulse/run-gyRXFH | loadpulse/review-l597rls3 | probe-ttnwvnm0 |
| 限制后退 | loadpulse/run-HZmFKY | loadpulse/review-86uea38b | probe-kk1ym9_9 |

- `witness.mjs` 走已有三角地面后端，复核 186 组骨点和 1488 次真实箱位姿，包括 F0 之前 7 步。只采出指定窗口的受力腿、角度、球组位置和箱面接触点，保留每个接触点的冲量及局部坐标。
- `probe.py` 输出 `actors.json.gz`、`trace.json.gz` 与 `report.json`。通过排练 GLB 骨骼局部插值重建蒙皮。在刚体箱坐标里对每个三角面检查 13 组分离轴，用箱体各半长等量缩小至最后相交的距离量深度，再裁出见证点。该量表示表面点到最近箱面的最大内距。箱外间隙、鞋底和全片峰值取配套的 [整面审核](../meshbounds/README.md)。四份窗口的每一步都重新验证全身及双腿各段的正穿入深度，允许差 0.00001 毫米。接触锚点按子步结束的箱姿态还原，对相应腿段找最近三角面。此距离不能代替入箱深度。
- `shots.py` 重算整段，核对工程、骨架、轨迹、地面、物理配置和画面来源后渲染。物理 192 Hz，作品 24 帧/秒，共有 1481 个可见采样时刻。半帧骨架来自排练 GLB 插值，箱姿态和冲量来自实际求解子步。画面是排练网格的 CPU 深度光栅化，未使用 Unity 成片人物、材质及运镜。
- `film.json` 绑定相机、工程、材料、样张和影片摘要。`watch01/report.json` 与逐帧日志记录单个断网软件浏览器的两次 1 倍速播放。实际耗时 7.758 和 7.751 秒，回调 372/372，丢帧、漏回调和超过一帧的显示延迟均为零，最大延后 17.70 毫秒。
- `pixels.json` 比对上一轮右栏与本次左栏 F129、F130、F185 的全景和近景，正反共 12 个未压缩区域逐像素一致。两条 MP4 再各解码 6 张样本，与原始 RGB 样张之间平均绝对误差最大为 2.022，通道范围 0–255。用 `pixels.py` 重做时须指向新片目录，避免覆盖实测记录。4 项解析几何和时段测试均通过。

## 复现

在 `MapStudio/physics` 运行。先把 `$core` 设为本地证据根目录。需要本项目的 Node SDK 与 Rapier、Python、Pillow、NumPy、微软雅黑、FFmpeg、Playwright 和本机 Chromium 浏览器。沿用 [legmarginview](../legmarginview/record.py) 的机位和完播核查。

```powershell
$g = Join-Path $core 'grade'
$out = Join-Path $g 'loadpulseview'
$ref = Join-Path $g 'legmarginview/film-l_4ge3pc'
$src = 'core/grade/loadpulseview'
$m = Join-Path $g 'legmargin'
$n = Join-Path $g 'loadpulse'
$file = 'reverse-fixed.take.json'
New-Item -ItemType Directory -Path $out -Force | Out-Null
$env:TEMP = $env:TMP = $env:MAP_DIST = $out
$env:PYTHONUTF8 = '1'
$env:UV_THREADPOOL_SIZE = $env:OPENBLAS_NUM_THREADS = $env:MKL_NUM_THREADS = $env:OMP_NUM_THREADS = '1'
$env:CUDA_VISIBLE_DEVICES = '-1'
python -B "$src/test_probe.py"
$files = @("$m/run-dG4XjT/$file","$m/review-yv02l_bk","$out/probe-g72es0ae",
           "$n/run-gyRXFH/$file","$n/review-l597rls3","$out/probe-ttnwvnm0",
           "$n/run-HZmFKY/$file","$n/review-86uea38b","$out/probe-kk1ym9_9")
$film = Join-Path $out 'film-l8q9ok30'
python -B "$src/shots.py" $film $ref @files
```

重做则改用新的独立子目录。新采样文件的摘要会改变，应成套重建。以下命令会创建新片和新回放记录。

```powershell
foreach ($i in 0,3,6) {
    $logs = python -B "$src/probe.py" $files[$i] $files[$i+1] $out
    if ($LASTEXITCODE -ne 0) { throw '子步核对失败' }
    $files[$i+2] = @($logs)[0]
}
python -B "$src/probe.py" "$n/run-sEE6Ph/$file" "$n/review-nhgmv7v_" $out
$logs = python -B "$src/shots.py" $out $ref @files
if ($LASTEXITCODE -ne 0) { throw '出片失败' }
$film = @($logs)[0]
node --v8-pool-size=1 core/project/desk/play.mjs $film "$film/watch01"
if ($LASTEXITCODE -ne 0) { throw '重播失败' }
python -B "$src/shots.py" $film $ref @files
python -B "$src/pixels.py" $ref $film
```
