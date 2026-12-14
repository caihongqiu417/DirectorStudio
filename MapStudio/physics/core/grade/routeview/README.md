# 保留原走位的三列试拍

从左到右依次为反向缓坡原版、只改变接触附近动作节奏、在同一慢节奏下增加膝部受力。三版同一固定全身机位、同一地面与初始箱子，右两列姿势完全相同。下排跟随各自的右脚。画面来自 SDK 逐帧重放的排练网格和箱轨。演员和箱子不是原材质成片。

[两份可编辑工程与完整量化](../routebound/README.md) 使用每秒 24 帧，物理每秒 192 步。片头三版同时开始，不拉伸原片。左列在 F146 结束，右两列多演 39 帧，各 7.750 秒。右两列的原动作帧号用于区分同一时刻与同一动作进度。上身沿用原来已采样的反应。

|指标|原版|改节奏|改节奏与膝部|
|---|---:|---:|---:|
|最深穿箱，毫米|38.18|13.96|9.24|
|最大穿入所在作品帧|69.375|184|150.25|
|受力部位两端均离箱的冲量占比|26.3%|68.3%|51.5%|
|联合 1 毫米连续通过，毫秒|182.3|255.2|229.2|

影片在整帧显示此前八个物理步的最深穿入和离箱冲量。定位第一处峰值请看 F70，再看反面 F151 和 F184。离箱冲量按受力部位与子步匹配，可能有同腿的其他部位仍在接触。两种改变都减少了最深穿箱，也延长动作并增加了离箱受力。保留为实验，不作为默认修正。

从 MapStudio/physics 执行。$root 是私有资料的 core 目录。两个机位在 grade/routeview/film-ipx3b8wf 下的 front.mp4 和 reverse.mp4。本次 watch01 离线原速回放共收到 372 帧回调，零浏览器丢帧和迟于单帧时间的回调。复核需工作台现有 Python、NumPy、Pillow、Node 和 SDK 依赖。重录另需 FFmpeg、微软雅黑和浏览器。

```powershell
$g="$root/grade"
$a="$g/routebound"
$leaf='reverse-fixed.take.json'
$pairs=@("$g/bedmesh/run-ByBZC0/$leaf","$g/deflect/review-mzwsoram","$a/run-nHk3zF/$leaf","$a/review-h_s4dk3r","$a/run-yRCDDp/$leaf","$a/review-oba0m7ds")
python -B core/grade/routeview/check.py "$g/routeview/film-ipx3b8wf" @pairs
python -B core/grade/routeview/render.py "$g/routeview" @pairs
# 将重录命令输出的全新目录赋给 $film
node core/project/desk/play.mjs $film "$film/watch01"
python -B core/grade/routeview/check.py $film @pairs
```
