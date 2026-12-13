# 浅滩贴坡同机位对照

正式输入为 `C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/grade/run-ryJQ7q/`。正式输出为 `C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/placement/mixed/terrain/view/run-QoidwW/`。

打开 `original.mp4` 看原走位，打开 `moved.mp4` 看换位后。两段各 124 帧，1536 × 1056，24 帧每秒。上方为贴坡前，下方为贴坡后。两版使用相同的固定全身机位，右侧放大窗逐帧跟随双脚，前后位于相同的放大坐标。左侧肢体为橙色，右侧为青色。被地形遮住的骨骼保留半透明提示。

[run.mjs](./run.mjs) 用原造境工程和交换包核对地图版本，截取覆盖演员路径的 468 个真实地形三角面。[draw.py](./draw.py) 用 CPU 投影网格和世界关节，按三角面深度判断遮挡。足底距地面按脚跟、脚尖的球心垂直下方计算，半径分别为 45 和 20 毫米。白线标出正间隙，红线提示进入地形。地形网格着色仅供审查，没有渲染原材质、演员蒙皮及其他物件。没有修正输入动画。

[verify.mjs](./verify.mjs) 将贴坡前的 992 个足底采样与独立地形查询逐一比对。全部匹配，最大差异小于 0.001 毫米。每条轨按原支撑窗口各复核 194 个点。原走位第 122 帧右脚尖从离地 138.53 毫米降至不足 0.001 毫米，换位后第 80 帧右脚跟从 48.57 毫米降至不足 0.001 毫米。两段都已完整解码，无丢帧。见 `verification.json`、`*.gaps.json`、`original-122.png` 和 `moved-080.png`。此处的间隙是骨骼接触球到地形的竖直差，不能推断鞋面贴合、脚滑程度或实际受力。

## 复跑

从仓库根目录运行。依赖物理 SDK、Python 的 Pillow、NumPy、OpenCV、微软雅黑、ffmpeg 和 ffprobe。省略输入目录会用同一份长版骨架生成带试拍标记的静帧。

```powershell
$core="$HOME/Documents/ZaojingReview/CinePhysics-1213/core"
$root="$core/placement/mixed/terrain/view"
New-Item -ItemType Directory -Force -Path $root | Out-Null
$env:TEMP=$env:TMP=$root
node MapStudio/physics/core/placement/mixed/terrain/view/run.mjs "$core/grade/run-ryJQ7q"
if ($LASTEXITCODE) { throw '视频生成失败' }
$out=(Get-ChildItem $root -Directory -Filter 'run-*' | Sort-Object CreationTime -Descending | Select-Object -First 1).FullName
node MapStudio/physics/core/placement/mixed/terrain/view/verify.mjs "$out"
```
