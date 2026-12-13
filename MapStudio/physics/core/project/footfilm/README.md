# 木箱接触原速审片

两位演员分别在同一机位、同一帧比较旧版关节球与修改后的 4 毫米表面采样点。作品帧 F0–71，每秒 24 帧。每位演员都保留正、反两个机位，四段各 3 秒，合计 12 秒。适合对照初次碰物、继续迈步、再次接近木箱和收势。

## 本轮证据

实测根为 `~/Documents/ZaojingReview/CinePhysics-1213/core/project/footfilm/`。

| 演员 | 正面 | 反面 | 检查位置 |
| --- | --- | --- | --- |
| Einar | `film-iz9aidiw/0-front.mp4` | `film-iz9aidiw/0-reverse.mp4` | 反面 F26 左靴和裤脚。原版相交 379 对，修改版间隙 3.06 毫米，帧内估算最近 0.43 毫米 |
| Sintel | `film-iz9aidiw/1-front.mp4` | `film-iz9aidiw/1-reverse.mp4` | F25 先看左脚接近，再到 F62 看箱子与鞋面，修改版 F62 间隙 3.20 毫米，帧内估算最近 3.15 毫米 |

`film-iz9aidiw/film.json` 记录视频参数、摘要及独立试拍轨与作品目标轨之间的偏差。`film-iz9aidiw/check/report.json` 记录单个离线浏览器、禁 GPU 与硬件解码、1× 串行播放至结尾的结果。288/288 编码帧全部得到回调，浏览器丢帧 0，预计显示迟超一帧 0，实际总播放时长 11.9979 秒。另从四支编码片抽看 F0、25、26、44、62、71，缩图在该次 check 目录中。播放测量只反映缓存影片。

## 画面与边界

上方为固定全身机位的骨架示意，使用从工程重开采到的关节位置。两版演员走位与骨架相同。影片按相同视角、尺寸绘制关节和木箱，隐去手指等细小骨节。下方为共同跟拍机位，两栏共用相同的移动中心与固定比例。木箱与近景中的演员来自各自实际重开的 Unity CPU 最终顶点，按深度缓冲重绘。颜色是检查色，地面网格与接触阴影用于阅读空间。近景的中心随左脚和两版木箱共同移动，远侧腿有时移出近景，可在上方全景检查。反面机位转到场景另一侧，播放方向不变。

- 本帧指标取自演员全身与木箱的[三角面逐帧核对](../skinwalk/README.md)。时间条中红色表示相交帧，近景中红色表示参与相交的整块三角面。部分面会被遮挡。相交面积和配对数不能表示穿入深度。
- 修改版的金色数字是[帧内估算](../skinwalk/sub/README.md)。每个作品帧检查 10 个实际求解步的末端位姿，木箱用刚体采样，演员双脚和小腿用相邻作品帧的线性顶点插值。没有直接采集帧间蒙皮，也未检查两个求解步之间的连续路径。修改版两段整数帧均未检测到相交，部分有冲量的子步仍存在毫米级表面间隙。
- 使用 `skinwalk/sample-zx334j1m`、`skinwalk/sample-mwdhd3gz` 及其各自的审核记录。独立骨架复开 `contact/sample-5q_q7ua5` 的 0 和 2 分别与两份 take 的所有关节逐帧对齐。渲染前检查两版足胫关节一致、修改版作品包摘要和采样一致。编码前检查 240 Hz 试拍各帧末端的位置、单位四元数、缩放与目标轨一致到浮点容差。

## 复现

从 `MapStudio/physics` 目录执行。使用现有 Python、NumPy、Pillow、微软雅黑、.NET SDK 8 以上、FFmpeg、ffprobe 和[离线播放核验工具](../desk/README.md)。只从先前采样读取，不需要启动播放器或服务。每个步骤输出新目录，后续命令替换相应名称。

```powershell
$p = Join-Path $HOME 'Documents/ZaojingReview/CinePhysics-1213/core/project'
$env:TEMP = $env:TMP = "$p/footfilm/tmp"
$env:MAP_DIST = "$p/footfilm/dist"
New-Item -ItemType Directory -Path $env:TEMP -Force | Out-Null
python -B core/project/footfilm/render.py audit-6gpjo5ii audit-y52xxbrr "$p/motionfit/library-nf9cYO" "$p/contact/sample-5q_q7ua5"
python -B core/project/footfilm/film.py views-e6lkiyn2 check-j45c0zgy
$film = "$p/footfilm/film-iz9aidiw"
node core/project/desk/play.mjs "$film" "$film/check"
```

只调机位时可以给渲染命令添加 `--still 26`，给编码命令添加 `--still`。正式导出要求各 72 个完整作品帧、24 fps、1544 × 1016、BT.709 电视范围。生成器专用于本轮两份试拍，要求每位演员在修改前后的表演和走位相同。两版木箱轨道独立读取。
