# 挂布同帧审片

[本地导航](~/Documents/ZaojingReview/CinePhysics-1213/core/grade/drapeview/view-c4bxgzwt/index.html) · [作品、网格、审计与影片摘要](~/Documents/ZaojingReview/CinePhysics-1213/core/grade/drapeview/view-c4bxgzwt/navigation.json)

|走位|固定全身|接触近景|反面全身|
|---|---|---|---|
|一|[正面](~/Documents/ZaojingReview/CinePhysics-1213/core/grade/drapeview/view-c4bxgzwt/0-front.mp4)|[近景](~/Documents/ZaojingReview/CinePhysics-1213/core/grade/drapeview/view-c4bxgzwt/0-close.mp4)|[反面](~/Documents/ZaojingReview/CinePhysics-1213/core/grade/drapeview/view-c4bxgzwt/0-back.mp4)|
|二|[正面](~/Documents/ZaojingReview/CinePhysics-1213/core/grade/drapeview/view-c4bxgzwt/1-front.mp4)|[近景](~/Documents/ZaojingReview/CinePhysics-1213/core/grade/drapeview/view-c4bxgzwt/1-close.mp4)|[反面](~/Documents/ZaojingReview/CinePhysics-1213/core/grade/drapeview/view-c4bxgzwt/1-back.mp4)|

每条正放 F0–123，24 帧每秒，5.167 秒，1440 × 800，H.264 无音频。六条合计 4,829,067 字节。以实采演员顶点和逐帧模拟的布面三角形做 CPU 深度测试，三栏使用相同的演员、地形、光线和固定机位。右手系，单位为米，Y 轴向上。支架按原场景盒形代理绘制。只展示本次检查的几何，未绘制整座场景和其他道具。近景固定在接触位置，演员会离开画面。页面支持点帧、原速、半速、换位和同帧切换视角。

## 实测与判读

|走位及版本|首次模拟触碰|首次整帧穿面|最大偏摆|持续回落|未决|
|---|---|---|---|---|---|
|一，原版|无|无|0 mm|无|无|
|一，沿杆移 190 mm|F32|F34|222.3 mm，F41|F93|无|
|一，移动并按蒙皮拟合|F32|无|226.6 mm，F41|F93|无|
|二，原版|F25|F24|379.9 mm，F46|F100|无|
|二，沿杆反向移 25 mm|F25|F24|426.3 mm，F47|F101|F32→33 有 6 对|
|二，移动并按蒙皮拟合|F24|无|445.9 mm，F43|F98|无|

每个版本 124 个整帧、123 个帧间区间。原审计 flags 混合了穿面与未决。这里用相同的 Linear.cs 重算每一对，要求 checks、flags 和首个见证面逐帧匹配。事件中的 cross 和 unsure 对应当前整帧，between 和 pending 对应上一帧到当前帧。穿面只计严格穿过另一个三角形内部的情况。线性顶点扫掠无法判定时保留未决，不能当作安全。第二组只沿横杆移动的版本在 F32→33 同时存在穿面与 6 对未决。

模拟触碰读取求解器 hits。布粒子碰撞半径按现有 material.mjs 默认为 5 毫米。第三栏在最终蒙皮外拟合胶囊，envelope.mjs 另加 0.1 毫米余量。演员与布面三角形的最小间隙单独测量，两组第三栏整帧最近距离分别为 F34 左手 5.610 毫米、F31 右前臂 6.036 毫米。两组第三栏均未报告穿面或未决。该结论只覆盖本次演员与挂布的网格。

偏摆按所有布面顶点相对初始竖直平面法向距离的最大值计。回落采用本次审片口径，要求曾超过 10 毫米，之后所有顶点都回到平面 10 毫米内并保持至片尾。原实验报告 peak 比较移动版与平移后的原版，因此与视频的偏摆读数含义不同。

## 对接与复现

在 `navigation.json` 读取 `clips[index].views.front`、`close` 或 `back` 的 file、sha、bytes 和 camera。camera 是相机记录的 SHA-256。clips 中 study、report、source、actor、audit、auditReport 分别绑定实验目录、实验摘要、源工程、演员顶点、审计目录及审计报告摘要。variants 的 token、proof、audit 绑定三个模拟结果。每件 events 指向同目录逐帧 JSON，包含首次触碰、最近面、回落、穿面和未决见证。工程相对路径以本机 grade 目录为基准。导航不写工程，也不需要外部服务。

依赖本机 Python、NumPy、SciPy、Pillow、微软雅黑、.NET 10、FFmpeg、FFprobe 和 Node。仅在本机专属目录生成文件，不运行播放器或浏览器。下列命令从仓库根运行，首次执行 evidence.py 会打印新目录。

```powershell
$p='MapStudio/physics/core/grade/drapeview'
$root='~/Documents/ZaojingReview/CinePhysics-1213/core/grade'
$area="$root/drapeview"
$env:TEMP=$env:TMP=$env:DOTNET_CLI_HOME=$env:MAP_DIST=$area
$env:OPENBLAS_NUM_THREADS=$env:OMP_NUM_THREADS=$env:MKL_NUM_THREADS='1'
$env:PYTHONDONTWRITEBYTECODE='1'
python -B -X utf8 "$p/evidence.py" $root
$out=(Get-ChildItem $area -Directory -Filter 'view-*' | Sort-Object CreationTime -Descending | Select-Object -First 1).FullName
python -B -X utf8 "$p/movie.py" $root $out
python -B -X utf8 "$p/navigation.py" $root $out
python -B -X utf8 "$p/test_events.py" $root $out
node "$p/check.mjs" $out
```

已用 FFprobe 完整解码六条影片，并核对三栏的固定同帧试画。Python 测试检查整帧与区间归属、摘要、回落和未决数据。Node 以模拟界面对象执行可信本地脚本，检查换片、同帧切换、逐帧和事件跳转。未启动浏览器，未验证不同浏览器的本地媒体策略。
