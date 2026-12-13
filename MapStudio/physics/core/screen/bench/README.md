# 坐凳走位的三栏对照

在 `MapStudio/physics` 目录运行。使用本地 Node、playwright-core、Chrome 或 Edge、FFmpeg、ffprobe。第二个参数是独立目录，已有视频不会被覆盖。

```powershell
$core = "$HOME/Documents/ZaojingReview/CinePhysics-1213/core"
$shot = "$core/studio/ensemble.html"
$dest = "$core/raster2/bench-new"
node core/screen/bench/record.mjs "$shot" "$dest"
```

脚本先在统一工作台选择落座镜头，沿 X 轴只移动演员 100 厘米，逐帧缓存右侧预览的无损 PNG。放弃后，再试演演员与座具同步移动 100 厘米。两次均不确认、不写回工程。两次的原版画布逐帧比较 RGBA 的 SHA-256，只有原版完全一致时才进行三栏合成。按 30 帧每秒编码全部 524 帧，输出为有限范围 BT.709。浏览器禁网、禁 GPU，复核实际播放到结束，并把关键帧的 RGB 与源 PNG 对照。

已有 `source.json` 和 `frames` 时，可用 `--encode` 继续编码。已有视频时可加 `--verify-only` 重跑播放复核，复核会更新本次目录的报告与截帧。回调缺失与浏览器丢帧单独记录，播放计时覆盖缓存片段。

[本轮成片](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/raster2/bench-front01/bench-front.mp4) · [逐帧状态](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/raster2/bench-front01/source.json) · [播放报告](C:/Users/26349/Documents/ZaojingReview/CinePhysics-1213/core/raster2/bench-front01/playback.json)

画面使用工作台骨架与碰撞几何。中栏保留原动作并标记坐空，未自动合成失去支撑后的跌落动作。
