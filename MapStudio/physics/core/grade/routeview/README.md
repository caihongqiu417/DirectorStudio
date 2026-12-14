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

## 同一段姿势下只比较受力部位的形状与分配

后续补了[按实际可见箱面复核](../meshbounds/README.md)。本机 grade/routeview/profiles-osurerth 另有两支 186 帧原速片。profiles.py 会在录制前检查三版每帧动作、重建的演员顶点、场地、箱子和时间映射。三列共用摄影机。原来的三列节奏试拍仍可复核。

|同动作对照|碰撞近似与大腿分配|离箱冲量占比|最深穿箱，毫米|
|---|---|---:|---:|
|左列|膝部胶囊，65%|51.52%|9.24|
|中列|膝部轮廓，65%|0.41%|31.50|
|右列|整腿轮廓，50%|0.63%|32.67|

左中两列保持腿部总质量、驱动力、力矩和大腿分配。右列还变更了分配，不能把右列差异完全归因于形状。F130、F151 和 F185 可停帧核对三种近似的穿入峰值。中列在最后一帧达到最深穿入。轮廓模型降低离箱冲量，仍需处理真实轨迹与箱体的干涉。

从 MapStudio/physics 运行。指定已录目录时重算并核对影片和播放记录，指定新输出根目录时生成独立影片。给新影片做完原速播放并保留 watch01 后可再次复核。

~~~powershell
$g="$root/grade"
$a="$g/routebound"
$b="$g/meshbounds"
$leaf='reverse-fixed.take.json'
$versions=@("$a/run-yRCDDp/$leaf","$b/review-2kotd0fe","$a/run-d5kUlJ/$leaf","$b/review-3ex80x4x","$a/run-seh0H9/$leaf","$b/review-734ijvcq")
python -B core/grade/routeview/profiles.py "$g/routeview/profiles-osurerth" @versions
~~~
