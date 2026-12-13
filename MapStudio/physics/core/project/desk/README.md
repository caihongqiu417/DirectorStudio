# 走位与松手离线审片包

`review.zip` 可拷贝到另一目录，完整解压后用 Chrome 或 Edge 打开 `review/index.html`。页面和工作台只读本地相对路径，无需服务。包内的 `README.md` 来自 `guide.md`。只看影片和打开已有工程不需要开发依赖。

## 复现

从 `MapStudio/physics` 运行。将 `$core` 设为本轮实测根目录，内含 `studio`、`project` 和 `grade`。使用支持 `import.meta.dirname` 的 Node、已有的 `fflate`、`playwright-core`、PATH 中的 `ffprobe` 和能解码 H.264 的本地浏览器。可用环境变量 `ZAOJING_BROWSER` 指定浏览器可执行文件。

```powershell
$desk = Join-Path $core 'project/desk'
New-Item -ItemType Directory -Force -Path "$desk/tmp" | Out-Null
$env:TEMP = $env:TMP = "$desk/tmp"
$env:MAP_DIST = "$desk/dist"
node core/project/desk/build.mjs "$core"
node core/project/desk/play.mjs "$desk/review/films" "$desk/videos"
node core/project/desk/check.mjs "$desk"
```

生成器针对这一轮的实测材料。它从 `studio/director02.html`、`project/review05`、`project/player/surface-926t7nsc` 和 `grade/live/film-9ydqQe` 读取作品、视频与测量。若副本摘要、片长对应的帧数、帧率或缓出后的问题帧与本轮记录不符，脚本会停止，避免沿用过期说明。每次生成会写入同一位置的 `review/`、`review.zip` 与 `build.json`。校验整包以当前 `build.json` 为准。

`play.mjs` 依次播放指定目录中的所有 MP4，浏览器处于离线状态，关闭 GPU 与硬件解码。用 `ffprobe` 统计编码帧，通过视频帧回调记录作品时间和预计显示时间。预计显示比按首帧推算的时刻晚超过一个帧间隔算迟帧。报告区分回调漏采、浏览器上报的丢帧和迟帧。成功播放到结尾时仍须查看这些读数。

`check.mjs` 把可信的本轮 ZIP 解压到新建的 `check-*/异地复看 01` 目录，校验清单并以文件方式打开页面。它核对链接、跨机位同帧、步进、倍速、窄屏、连播到结束、首份副本下载、六份作品重开，以及罗盘撤销版预览后放弃。报告和截图留在该次 `check-*` 目录。

## 本轮记录

以下路径相对于实测输出 `project/desk/`。时间采用北京时间。

| 记录 | 2026 年 12 月 14 日实测 |
| --- | --- |
| `build.json` | 04:13:36 生成，9,464,883 字节，23 个文件，含一份校验清单 |
| `videos/report.json` | 04:18:15 起，10 段均以 1× 播完，24 fps，观测到 688/688 编码帧，播放共 28.6925 秒，丢帧 0，迟超一帧 0 |
| `check-cFj0ne/report.json` | 04:36:13 起，换目录解压后 10 段连播结束，丢帧 0。六份工程成功打开，放弃预览后保持 V0。无外部请求和脚本错误 |
| `contact/report.json` | 03:46:54 起，另验 6 段接触片，每段 72 帧，24 fps，观测到 432/432 帧，丢帧 0，迟超一帧 0。未加入十段包 |

补充接触片可以独立复测。

```powershell
node core/project/desk/play.mjs "$core/project/contact/review02" "$desk/contact"
```

## 读片边界

- 蒙皮对照的手和道具由实采三角面在 CPU 重绘，全身是骨架。工作台和浅滩使用简化演员。半速片已逐帧重复，播放器 1× 才能看到预定半速。这次测量的是缓存影片播放，无法由此推算求解或引擎的实时帧率。
- 缓出版两次交接在 F35–42 未检出四手与道具三角面相交。罗盘 F3–8、青釉杯 F6–7 和 F20 仍有相交。手与手、衣袖、躯干及两帧之间未在此项内检查。相交面数量不能代表穿入深度。此包仅供复核，不代表成片验收通过。
