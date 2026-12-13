# 离线审片

在 `MapStudio/physics` 运行。页面通过本地文件打开，无需服务、引擎或远程脚本。工程、片段和截帧留在实测目录。生成工具只写指定的审片页和片段，不改镜头工程。

## 汇总已审过的镜头

```powershell
$core = "$HOME/Documents/ZaojingReview/CinePhysics-1213/core"
$env:TEMP = $env:TMP = "$core/gallery/tmp"
New-Item -ItemType Directory -Force $env:TEMP | Out-Null
$env:MAP_DIST = "$core/gallery/dist"
$env:CUDA_VISIBLE_DEVICES = "-1"
node core/screen/gallery.mjs "$core"
node core/screen/gallery-check.mjs "$core"
```

打开 [审片清单](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/index.html)。列表读自 `audit/manifest.json`，另附 `bench02` 两个机位及 [交接修正记录](../handoff/CONTACT.md) 中两份人工复核过的候选。新的交接测试不会自动替换这些候选。工作台入口固定指向 `studio/workbench.html`。换机位或修正版本时保留同一时间，空格控制播放，左右键逐帧，点片下的帧号跳转。交接片分两段各 52 帧，第二段青釉杯的作品 F20 对应视频 F72。

生成需要 Node、FFmpeg 和 ffprobe。缩略图嵌入页面，视频与工程沿用所在目录。跨盘代码入口指向本机源码。搬动页面时需要保留相对目录结构，源代码路径变更后更新清单再生成。自动复测使用已安装的 playwright-core 与 Chrome 或 Edge，可用环境变量 `ZAOJING_BROWSER` 指定浏览器。禁用联网、GPU 和硬件解码。复测逐段点击并检查时间推进、解码计数、本地文件是否存在、关键帧和窗口宽度。实测见 [播放记录](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/gallery/playback.json)、[正面镜头](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/gallery/index.png)、[杯子问题帧](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/gallery/handoff.png)。这项检查只覆盖播放入口与交互，无法判定整段表演质量。

## 给新镜头生成逐帧对照

```powershell
$shot = "$core/新镜头目录"
node core/screen/generate.mjs "$shot" --video
```

输入为同一帧率、相同长度的 `original.json`、`edited.json`、`undo.json`，每份包含 `fps`、`project` 和 `frames`。帧号 tick 从 0 连续递增。每帧读取演员关节、盒子和球体位姿、布料顶点和三角面、草地与脚印网格。坐标用米，Y 向上，四元数为 xyzw。骨架命名沿用演员接口。盒子和球体以外的形状在生成日志中列出。三维骨架用胶囊示意，深度缓冲在 CPU 上计算。最终手指和衣物蒙皮需要另行复核。

生成的 `review.html` 内嵌压缩帧，支持正反面、侧面、俯看、显示与隐藏布帘和地面反馈、切换修改与撤销对照。现代浏览器需支持 DecompressionStream。加 `--video` 后按作品帧率另存正反面 MP4，需 FFmpeg 支持 libx264、drawtext 和 Windows 微软雅黑字体。为保护已有片段，编码器拒绝覆盖已有文件。实测样本为 [bench02 逐帧对照](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/bench02/review.html)。针对这组 524 帧样本的浏览器检查可用 `node core/screen/check.mjs "$core/bench02" "$core/screen02"` 复现。
