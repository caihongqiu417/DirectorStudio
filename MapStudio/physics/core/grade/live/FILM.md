# 浅滩通行原速对照

[合并录像](~/Documents/ZaojingReview/CinePhysics-1213/core/grade/live/film-9ydqQe/live.mp4)为工作台离线画面，1600 × 860，24 帧/秒，124 帧共 5.167 秒。机位由两版的可见范围合算。上方俯视图用现场世界坐标画出骨盆轨迹、箱子及挡板占地投影、布条下缘。灰线为起始轮廓。色条按演员与道具间的实测信号逐帧绘制，刚体冲量阈值为 10⁻⁷ 牛顿秒，挂布按布料求解器接触记录。

| 帧号从 0 起，含两端 | 左侧原走位 | 右侧沿 Z 轴横移 75 厘米 |
| --- | --- | --- |
| 推挡板 | 13 至 15 | 无 |
| 碰挂布 | 25 至 45 | 无 |
| 碰箱子 | 无 | 9 至 26、31 至 40 |
| 最后挡板角度 | 91.8° | 0.0° |
| 最后箱子水平净位移 | 6.6 厘米 | 60.0 厘米 |
| 水面最大起伏 | 20.17 毫米 | 18.18 毫米 |

箱子开场从已有布置位置下落，两版都有重力、坡面和水的影响。位移从第 0 帧起算，包含自然沉降。换位版布条仍会自然下垂。水面起伏量为各格点相对静水面的最大绝对偏移。画面使用物理代理和原地图局部三角面，保留了原镜头第 25 帧碰箱时脚跟代理的偏差，详见 [README](README.md)。

## 复拍

从 `MapStudio/physics` 目录运行 PowerShell。需要本机 Node、Pillow、微软雅黑字体以及 FFmpeg 和 FFprobe。使用相同版本的场景、求解器与工作台。节点先完成全部画面缓存，字幕、压制、解码依次运行。每次在输入同级新建目录，约需 430 MB。

```powershell
$root = '~/Documents/ZaojingReview/CinePhysics-1213/core/grade/live'
$env:TEMP = $env:TMP = $root
$log = node core/grade/live/film.mjs "$root/run-mSQ33f"
if ($LASTEXITCODE) { throw 'viewport' }
$folder = $log | Select-Object -First 1
& ./core/grade/live/render.ps1 -Folder $folder
```

本次输出在 `~/Documents/ZaojingReview/CinePhysics-1213/core/grade/live/film-9ydqQe/`。录前逐帧对齐地形标识、三角面数量、布条顶点数和末端位置、箱心、挡板角度、水格数量及峰值。缓存详情见 `camera.json`，两版连续接触区间见 `shots.json`。复核使用 `realtime.txt` 及 `framehash.txt`，按视频帧时间戳以 1 倍速度解码 124 帧，丢帧和重复帧均为 0。早期 `playback.txt` 与 `review.txt` 仅限制读取速度，含解码预读。复核图 `check.png` 来自压制后的第 0、13、25、40、69、123 帧。视频规格见 `stream.json`，文件摘要见 `sha256.json`。离线回放速度不能用来推断工作台实时求解帧率。
