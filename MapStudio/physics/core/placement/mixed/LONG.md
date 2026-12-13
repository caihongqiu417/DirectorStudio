# 挂布回落长版

工作台直接打开 `C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/placement/mixed/long-f5Cq7s/original.take.json`。将演员 `lead` 沿 Z 轴移开 0.75 米，转角 0，得到 `moved.take.json`。同目录保留 `undo.take.json`、三条逐帧轨迹、`report.json`、`studio.json` 和 `recovery.json`。独立复跑 `long-QNHjSR` 的三份工程逐字节一致，完整指标合在该目录的 `report.json` 内。

[extend.mjs](./extend.mjs) 从[短版](./README.md)继续。仓库 `82_08.bvh` 共 1699 个源帧，120 Hz。以第 1080 源帧为起点，每 5 帧采样一次，到 1695 结束。作品帧率 24，总长 124 帧。原版与换位版各自的前 48 帧输入完整保留。第 48 作品帧从第 1320 源帧接续，演员没有停帧或循环。支撑区间、水域和布带按完整时段重算，短片的模拟结果不直接拼接。

## 看哪些帧

- 原版第 13 帧推开挡板，第 25 帧首次碰到挂布，第 45 帧最后碰到，第 46 帧起不再接触。换位后挡板与挂布均无演员接触，第 8 帧起碰箱。撤销后的 124 帧摘要与原版一致。三版分别回拖至 48、47、123、0 帧核对。
- 以换位版自由下垂的布作同帧对照。下沿五点的平均位置在第 40 帧抬高 82.46 毫米，末帧残余高度差 0.005 毫米，实际竖直回落约 82.46 毫米。下沿中心最大水平偏移 298.08 毫米，末帧剩 0.59 毫米。
- 另量下沿五个对应点各自的三维距离，取每帧最大值。在第 47 帧达到 439.26 毫米，末帧剩 1.25 毫米，恢复约 99.72%。最后半秒最大残余仍有 5.58 毫米。末帧下沿中心速度 5.63 毫米每秒，五个点中最快 8.62 毫米每秒。速度取相邻作品帧位置差乘 24。仍有轻微摆动。
- 第 74 帧脚尖超出旧水域右界。沿 X 正方向增加 32 个原网格间距，共 1.910 米，水面由 68 × 68 变为 100 × 68。相同高度的局部平底同步扩大，原图网格不变。两版全部脚跟和脚尖中心到扩展区域边界的最小距离为 0.692 米。
- 这条平底是镜头用的水平代理。每 8 帧和末帧在两脚跟与脚尖四点的水平中心向下测原图地形。续段原版代理与坡底最大抽样高差 142.96 毫米，换位版为 50.44 毫米。此结果只用于验证演员走出后的布带回落。实际贴坡、全身蒙皮、水域外和布带反推人体尚未验证。工作台仍会跳过无碰撞代理的原场景道路。

## 复跑

从仓库根目录运行，需要短版输出、原造境工程、对应交换包及仓库动作。若短版在其他目录，传其绝对路径作为第一项参数。每次建立新的 `long-*` 子目录。

```powershell
$root="$HOME/Documents/ZaojingReview/CinePhysics-1213/core/placement/mixed"
$env:TEMP=$env:TMP=$root
node MapStudio/physics/core/placement/mixed/extend.mjs
if ($LASTEXITCODE) { throw '长版验证失败' }
$out=(Get-ChildItem $root -Directory -Filter 'long-*' | Sort-Object CreationTime -Descending | Select-Object -First 1).FullName
node MapStudio/physics/core/placement/mixed/studio.mjs "$out"
```
